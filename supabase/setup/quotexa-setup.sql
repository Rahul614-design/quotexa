-- Quotexa: complete database setup in one file, for pasting into the Supabase SQL Editor.

-- ===== supabase/migrations/20261210000100_foundation.sql =====
-- Quotexa foundation: shared types, trigger helpers and the private schema.
--
-- Conventions used by every later migration:
--   * UUID primary keys (gen_random_uuid()).
--   * created_at / updated_at on every table, updated_at maintained by trigger.
--   * Money is numeric(14,2), quantities numeric(14,3), rates numeric(6,3).
--   * Every organization-owned table has organization_id NOT NULL and RLS enabled.
--   * Append-only tables use public.prevent_mutation() to block UPDATE/DELETE.

create schema if not exists private;
revoke all on schema private from public;
comment on schema private is 'Internal helpers that must never be exposed through the Supabase Data API.';

-- ---------------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------------
create type public.org_role as enum ('owner', 'admin', 'manager', 'sales_executive');
create type public.member_status as enum ('active', 'disabled');
create type public.org_status as enum ('active', 'suspended');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'expired');
create type public.billing_cycle as enum ('monthly', 'yearly');
create type public.customer_type as enum ('individual', 'business');
create type public.record_status as enum ('active', 'inactive');
create type public.product_kind as enum ('product', 'service', 'charge');
create type public.discount_type as enum ('percent', 'fixed');
create type public.quotation_status as enum (
  'draft', 'pending_approval', 'approved', 'sent', 'viewed', 'accepted', 'rejected', 'expired', 'cancelled'
);
create type public.approval_state as enum ('not_required', 'pending', 'approved', 'rejected');
create type public.approval_status as enum ('pending', 'approved', 'rejected', 'superseded');
create type public.approval_mode as enum ('sequential', 'parallel');
create type public.follow_up_status as enum ('pending', 'done', 'cancelled');
create type public.payment_mode as enum ('cash', 'upi', 'bank_transfer', 'cheque', 'card', 'razorpay', 'other');
create type public.payment_status as enum ('pending', 'captured', 'failed', 'refunded', 'void');
create type public.charge_kind as enum ('shipping', 'installation', 'packaging', 'other');

-- ---------------------------------------------------------------------------
-- Trigger helpers
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Table % is append-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- Returns NULL instead of raising when text is not a UUID (used by storage policies).
create or replace function private.try_uuid(p text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

-- Indian GSTIN: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity number, 'Z', checksum.
create or replace function private.is_valid_gstin(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is null or p ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
$$;

-- Indian GST state codes (01-38, plus 97 other territory and 99 centre jurisdiction).
create or replace function private.is_valid_state_code(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is null or (p ~ '^[0-9]{2}$' and ((p::int between 1 and 38) or p in ('97', '99')))
$$;

grant usage on schema private to authenticated, service_role;
grant execute on function private.try_uuid(text) to authenticated, service_role;
grant execute on function private.is_valid_gstin(text) to authenticated, service_role, anon;
grant execute on function private.is_valid_state_code(text) to authenticated, service_role, anon;

-- ===== supabase/migrations/20261210000200_tenancy.sql =====
-- Tenancy: organizations, members, profiles, invitations, platform admins,
-- subscription plans, and the helper functions every RLS policy relies on.

-- ---------------------------------------------------------------------------
-- Subscription plans (defined here because organizations reference them)
-- ---------------------------------------------------------------------------
create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text,
  currency char(3) not null default 'INR',
  price_monthly numeric(12,2) not null default 0 check (price_monthly >= 0),
  price_yearly numeric(12,2) not null default 0 check (price_yearly >= 0),
  trial_days int not null default 0 check (trial_days between 0 and 365),
  -- Numeric limits. A missing key or null value means "unlimited".
  limits jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object'),
  -- Feature switches, e.g. {"approvals": true, "customer_portal": true}.
  features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  razorpay_plan_id_monthly text,
  razorpay_plan_id_yearly text,
  is_public boolean not null default true,
  is_default_trial boolean not null default false,
  sort_order int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index subscription_plans_one_default_trial on public.subscription_plans ((true)) where is_default_trial;
create trigger set_updated_at before update on public.subscription_plans
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$'),
  legal_name text check (char_length(legal_name) <= 160),
  logo_path text check (char_length(logo_path) <= 300),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  website text check (char_length(website) <= 200),
  address_line1 text check (char_length(address_line1) <= 200),
  address_line2 text check (char_length(address_line2) <= 200),
  city text check (char_length(city) <= 80),
  state text check (char_length(state) <= 80),
  state_code text check (private.is_valid_state_code(state_code)),
  postal_code text check (postal_code is null or postal_code ~ '^[0-9]{6}$'),
  country char(2) not null default 'IN',
  gstin text check (private.is_valid_gstin(gstin)),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  currency char(3) not null default 'INR',
  timezone text not null default 'Asia/Kolkata',
  business_category text check (char_length(business_category) <= 60),
  status public.org_status not null default 'active',
  suspended_reason text,
  onboarding_step smallint not null default 1 check (onboarding_step between 1 and 7),
  onboarding_completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- GSTIN's first two digits are the state code; they must agree when both are given.
  constraint organizations_gstin_matches_state check (
    gstin is null or state_code is null or left(gstin, 2) = state_code
  )
);
create index organizations_status_idx on public.organizations (status) where deleted_at is null;
create trigger set_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();

create table public.organization_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  quotation_prefix text not null default 'QT' check (quotation_prefix ~ '^[A-Za-z0-9/-]{0,12}$'),
  -- Tokens: {prefix} {fy} {yyyy} {mm} {seq}. Example output: QT/2026-27/0001
  quotation_number_format text not null default '{prefix}/{fy}/{seq}' check (char_length(quotation_number_format) <= 60 and quotation_number_format like '%{seq}%'),
  quotation_seq_padding smallint not null default 4 check (quotation_seq_padding between 1 and 8),
  next_quotation_number int not null default 1 check (next_quotation_number > 0),
  allow_manual_numbering boolean not null default false,
  default_validity_days smallint not null default 15 check (default_validity_days between 1 and 365),
  default_terms text check (char_length(default_terms) <= 5000),
  default_payment_terms text check (char_length(default_payment_terms) <= 2000),
  prices_include_tax boolean not null default false,
  round_off_total boolean not null default true,
  default_tax_rate numeric(6,3) not null default 18 check (default_tax_rate between 0 and 100),
  minimum_margin_percent numeric(6,3) check (minimum_margin_percent between -100 and 100),
  brand_color text not null default '#2563EB' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  pdf_template text not null default 'classic' check (pdf_template in ('classic', 'modern', 'compact')),
  signature_label text not null default 'Authorised Signatory' check (char_length(signature_label) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.organization_settings
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  -- Copied from auth.users by trigger so colleagues can see it; not editable here.
  email text,
  phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  avatar_path text check (char_length(avatar_path) <= 300),
  default_organization_id uuid references public.organizations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- Platform staff. Rows are added directly in the database by Quotexa staff only.
create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  state_code text check (private.is_valid_state_code(state_code)),
  address jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index branches_org_idx on public.branches (organization_id);
create trigger set_updated_at before update on public.branches
  for each row execute function private.set_updated_at();

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index teams_org_idx on public.teams (organization_id);
create trigger set_updated_at before update on public.teams
  for each row execute function private.set_updated_at();

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.org_role not null,
  status public.member_status not null default 'active',
  branch_id uuid,
  team_id uuid,
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id),
  -- Second link to profiles so the API can join member names in one query.
  constraint organization_members_user_id_profiles_fkey foreign key (user_id) references public.profiles(id) on delete cascade,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete set null (branch_id),
  foreign key (organization_id, team_id) references public.teams (organization_id, id) on delete set null (team_id)
);
create index organization_members_user_idx on public.organization_members (user_id) where status = 'active';
-- Exactly one owner per organization.
create unique index organization_members_one_owner on public.organization_members (organization_id) where role = 'owner';
create trigger set_updated_at before update on public.organization_members
  for each row execute function private.set_updated_at();

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and email = lower(email)),
  role public.org_role not null check (role <> 'owner'),
  -- SHA-256 (hex) of the token sent by email. The raw token is never stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invitations_org_idx on public.invitations (organization_id);
-- One open invitation per email per organization.
create unique index invitations_one_pending on public.invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;
create trigger set_updated_at before update on public.invitations
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so policies can read membership
-- without recursing into organization_members' own RLS.
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

create or replace function public.current_org_role(p_org uuid)
returns public.org_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = p_org
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.status = 'active'
    and o.deleted_at is null;
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_org_role(p_org) is not null;
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_org_role(p_org) = any (p_roles), false);
$$;

-- Organizations where the current user is an active member (used in policies on shared rows).
create or replace function public.my_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and o.status = 'active' and o.deleted_at is null;
$$;

revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.current_org_role(uuid) from public, anon;
revoke all on function public.is_org_member(uuid) from public, anon;
revoke all on function public.has_org_role(uuid, public.org_role[]) from public, anon;
revoke all on function public.my_org_ids() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;
grant execute on function public.current_org_role(uuid) to authenticated, service_role;
grant execute on function public.is_org_member(uuid) to authenticated, service_role;
grant execute on function public.has_org_role(uuid, public.org_role[]) to authenticated, service_role;
grant execute on function public.my_org_ids() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- New auth user -> profile
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), lower(new.email))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

-- ===== supabase/migrations/20261210000300_subscriptions.sql =====
-- Subscriptions, usage counters and platform announcements.
-- Plans, prices, limits and features are data, edited from the super admin panel.

create table public.organization_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  plan_id uuid not null references public.subscription_plans(id),
  status public.subscription_status not null,
  billing_cycle public.billing_cycle not null default 'monthly',
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  razorpay_subscription_id text unique,
  razorpay_customer_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organization_subscriptions_plan_idx on public.organization_subscriptions (plan_id);
create trigger set_updated_at before update on public.organization_subscriptions
  for each row execute function private.set_updated_at();

create table public.subscription_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  period_start date not null,
  quotations_created int not null default 0 check (quotations_created >= 0),
  emails_sent int not null default 0 check (emails_sent >= 0),
  whatsapp_sent int not null default 0 check (whatsapp_sent >= 0),
  storage_bytes bigint not null default 0 check (storage_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, period_start)
);
create trigger set_updated_at before update on public.subscription_usage
  for each row execute function private.set_updated_at();

create table public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) <= 4000),
  level text not null default 'info' check (level in ('info', 'warning', 'critical')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create trigger set_updated_at before update on public.platform_announcements
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Plan limit helpers
-- ---------------------------------------------------------------------------

-- Returns the numeric limit for a key, or NULL when the plan sets no limit.
create or replace function public.org_plan_limit(p_org uuid, p_key text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when jsonb_typeof(p.limits -> p_key) = 'number' then (p.limits ->> p_key)::bigint
    else null
  end
  from public.organization_subscriptions s
  join public.subscription_plans p on p.id = s.plan_id
  where s.organization_id = p_org;
$$;

create or replace function public.org_has_feature(p_org uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select (p.features ->> p_feature)::boolean
    from public.organization_subscriptions s
    join public.subscription_plans p on p.id = s.plan_id
    where s.organization_id = p_org
      and s.status in ('trialing', 'active', 'past_due')
      and (s.status <> 'trialing' or s.trial_ends_at is null or s.trial_ends_at > now())
  ), false);
$$;

revoke all on function public.org_plan_limit(uuid, text) from public, anon;
revoke all on function public.org_has_feature(uuid, text) from public, anon;
grant execute on function public.org_plan_limit(uuid, text) to authenticated, service_role;
grant execute on function public.org_has_feature(uuid, text) to authenticated, service_role;

-- Seats in use = active members + open invitations.
create or replace function private.enforce_user_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit bigint := public.org_plan_limit(new.organization_id, 'max_users');
  v_used bigint;
  v_self_member uuid;
  v_self_invite uuid;
begin
  if v_limit is null then
    return new;
  end if;

  -- plpgsql does not short-circuit, so table-specific fields are read in separate branches.
  if tg_table_name = 'organization_members' then
    if new.status <> 'active' then
      return new;
    end if;
    if tg_op = 'UPDATE' then
      if old.status = 'active' then
        return new; -- not a new seat
      end if;
    end if;
    v_self_member := new.id;
  else
    v_self_invite := new.id;
  end if;

  -- accept_invitation() marks the invitation accepted before inserting the
  -- member, so the reserved seat is released and not counted twice.
  select
    (select count(*) from public.organization_members m
      where m.organization_id = new.organization_id and m.status = 'active' and m.id is distinct from v_self_member)
    + (select count(*) from public.invitations i
      where i.organization_id = new.organization_id and i.accepted_at is null and i.revoked_at is null
        and i.expires_at > now() and i.id is distinct from v_self_invite)
  into v_used;

  if v_used + 1 > v_limit then
    raise exception 'Your plan allows % users. Upgrade your plan to add more.', v_limit
      using errcode = 'check_violation', hint = 'plan_limit:max_users';
  end if;
  return new;
end;
$$;

-- ===== supabase/migrations/20261210000400_tenancy_security.sql =====
-- Row Level Security and controlled write paths for tenancy tables.
--
-- Rule of thumb:
--   * Reads are granted to members of the same organization.
--   * Simple writes are allowed through RLS where the role check is enough.
--   * Writes that must keep invariants (creating an org, accepting an invite,
--     changing roles) go through SECURITY DEFINER functions that check everything.

-- Start from zero: Supabase grants broad table privileges to anon/authenticated by default.
revoke all on public.subscription_plans, public.organizations, public.organization_settings,
  public.profiles, public.platform_admins, public.branches, public.teams,
  public.organization_members, public.invitations, public.organization_subscriptions,
  public.subscription_usage, public.platform_announcements
from anon, authenticated;

alter table public.subscription_plans enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.branches enable row level security;
alter table public.teams enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations enable row level security;
alter table public.organization_subscriptions enable row level security;
alter table public.subscription_usage enable row level security;
alter table public.platform_announcements enable row level security;

-- ---------------------------------------------------------------------------
-- subscription_plans: public catalogue of plans; only platform admins edit.
-- ---------------------------------------------------------------------------
grant select on public.subscription_plans to anon, authenticated;
grant insert, update, delete on public.subscription_plans to authenticated;

create policy "plans: anyone reads public plans" on public.subscription_plans
  for select to anon, authenticated
  using (is_public and archived_at is null);
create policy "plans: members read their own plan" on public.subscription_plans
  for select to authenticated
  using (id in (select s.plan_id from public.organization_subscriptions s where s.organization_id in (select public.my_org_ids())));
create policy "plans: platform admins manage" on public.subscription_plans
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------------
grant select on public.organizations to authenticated;
grant update (
  name, legal_name, logo_path, email, phone, website,
  address_line1, address_line2, city, state, state_code, postal_code,
  gstin, pan, timezone, business_category, onboarding_step, onboarding_completed_at
) on public.organizations to authenticated;

create policy "organizations: members read" on public.organizations
  for select to authenticated
  using ((select public.is_org_member(id)) or (select public.is_platform_admin()));
create policy "organizations: owner and admin update" on public.organizations
  for update to authenticated
  using ((select public.has_org_role(id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- organization_settings
-- ---------------------------------------------------------------------------
grant select on public.organization_settings to authenticated;
grant update (
  quotation_prefix, quotation_number_format, quotation_seq_padding, allow_manual_numbering,
  default_validity_days, default_terms, default_payment_terms, prices_include_tax,
  round_off_total, default_tax_rate, minimum_margin_percent, brand_color, pdf_template, signature_label
) on public.organization_settings to authenticated;

create policy "settings: members read" on public.organization_settings
  for select to authenticated
  using ((select public.is_org_member(organization_id)));
create policy "settings: owner and admin update" on public.organization_settings
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- profiles: own profile, plus colleagues' names in shared organizations.
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_path, default_organization_id) on public.profiles to authenticated;

create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));
create policy "profiles: read colleagues" on public.profiles
  for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.user_id = profiles.id and m.organization_id in (select public.my_org_ids())
  ));
create policy "profiles: platform admins read" on public.profiles
  for select to authenticated
  using ((select public.is_platform_admin()));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (
    id = (select auth.uid())
    and (default_organization_id is null or (select public.is_org_member(default_organization_id)))
  );

-- ---------------------------------------------------------------------------
-- platform_admins: a user may only see whether they themselves are one.
-- ---------------------------------------------------------------------------
grant select on public.platform_admins to authenticated;
create policy "platform_admins: read self" on public.platform_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- branches and teams (Business plan feature)
-- ---------------------------------------------------------------------------
grant select, insert, update on public.branches, public.teams to authenticated;

create policy "branches: members read" on public.branches
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "branches: admins insert" on public.branches
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'branches'))
  );
create policy "branches: admins update" on public.branches
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

create policy "teams: members read" on public.teams
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "teams: admins insert" on public.teams
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'teams'))
  );
create policy "teams: admins update" on public.teams
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- organization_members: readable by colleagues; changed only via functions below.
-- ---------------------------------------------------------------------------
grant select on public.organization_members to authenticated;
create policy "members: colleagues read" on public.organization_members
  for select to authenticated
  using (organization_id in (select public.my_org_ids()) or (select public.is_platform_admin()));
-- A user can always see their own memberships (to list organizations they belong to, even disabled ones).
create policy "members: read own memberships" on public.organization_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create trigger enforce_user_limit before insert or update of status on public.organization_members
  for each row execute function private.enforce_user_limit();

-- ---------------------------------------------------------------------------
-- invitations: owners and admins manage; admins cannot invite admins.
-- ---------------------------------------------------------------------------
grant select, insert on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;

create policy "invitations: admins read" on public.invitations
  for select to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));
create policy "invitations: admins create" on public.invitations
  for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and accepted_at is null and accepted_by is null and revoked_at is null
    and expires_at <= now() + interval '30 days'
    and (
      (select public.has_org_role(organization_id, array['owner']::public.org_role[]))
      or ((select public.has_org_role(organization_id, array['admin']::public.org_role[])) and role in ('manager', 'sales_executive'))
    )
  );
create policy "invitations: admins revoke" on public.invitations
  for update to authenticated
  using (
    accepted_at is null
    and (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
  )
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

create trigger enforce_user_limit before insert on public.invitations
  for each row execute function private.enforce_user_limit();

-- ---------------------------------------------------------------------------
-- Subscriptions, usage, announcements: read-only for organizations.
-- Changes come from the server (Razorpay webhooks) or platform admins.
-- ---------------------------------------------------------------------------
grant select on public.organization_subscriptions, public.subscription_usage, public.platform_announcements to authenticated;
grant insert, update, delete on public.organization_subscriptions, public.platform_announcements to authenticated;

create policy "subscriptions: members read" on public.organization_subscriptions
  for select to authenticated
  using ((select public.is_org_member(organization_id)));
create policy "subscriptions: platform admins manage" on public.organization_subscriptions
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

create policy "usage: owners and admins read" on public.subscription_usage
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    or (select public.is_platform_admin())
  );

create policy "announcements: signed-in users read live" on public.platform_announcements
  for select to authenticated
  using (starts_at <= now() and (ends_at is null or ends_at > now()));
create policy "announcements: platform admins manage" on public.platform_announcements
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- Controlled write functions
-- ---------------------------------------------------------------------------

-- Creates an organization with its settings, owner membership and trial subscription.
create or replace function public.create_organization(p_name text, p_business_category text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org_id uuid;
  v_plan public.subscription_plans;
  v_base text;
  v_slug text;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_uid is null then
    raise exception 'You must be signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'Please verify your email address first' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Business name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if (select count(*) from public.organization_members m where m.user_id = v_uid and m.role = 'owner') >= 5 then
    raise exception 'You can own at most 5 organizations' using errcode = '42501';
  end if;

  select * into v_plan from public.subscription_plans
  where is_default_trial and archived_at is null limit 1;
  if v_plan.id is null then
    raise exception 'No trial plan is configured. Contact support.' using errcode = 'P0001';
  end if;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  v_base := left(case when char_length(v_base) < 2 then 'org' else v_base end, 48);
  v_slug := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  insert into public.organizations (name, slug, business_category, created_by, email)
  values (v_name, trim(both '-' from v_slug), nullif(btrim(coalesce(p_business_category, '')), ''), v_uid,
          (select lower(u.email) from auth.users u where u.id = v_uid))
  returning id into v_org_id;

  insert into public.organization_settings (organization_id) values (v_org_id);

  insert into public.organization_subscriptions (organization_id, plan_id, status, trial_ends_at, current_period_start, current_period_end)
  values (v_org_id, v_plan.id, 'trialing', now() + make_interval(days => v_plan.trial_days), now(), now() + make_interval(days => v_plan.trial_days));

  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_org_id, v_uid, 'owner', 'active');

  update public.profiles set default_organization_id = v_org_id where id = v_uid;

  return v_org_id;
end;
$$;

-- What an invitation link shows before the person signs in. Reveals nothing without the token.
create or replace function public.get_invitation_preview(p_token text)
returns table (organization_name text, email text, role public.org_role, expires_at timestamptz, state text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, i.email, i.role, i.expires_at,
    case
      when i.revoked_at is not null then 'revoked'
      when i.accepted_at is not null then 'accepted'
      when i.expires_at <= now() then 'expired'
      when o.status <> 'active' or o.deleted_at is not null then 'unavailable'
      else 'pending'
    end
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  where p_token is not null
    and char_length(p_token) between 32 and 128
    and i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations;
begin
  if v_uid is null then
    raise exception 'You must be signed in' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Please verify your email address first' using errcode = '42501';
  end if;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  for update;

  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'This invitation is invalid or has expired' using errcode = 'P0002';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used' using errcode = 'P0002';
  end if;
  if v_inv.email <> v_email then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations o where o.id = v_inv.organization_id and o.status = 'active' and o.deleted_at is null) then
    raise exception 'This organization is not available' using errcode = '42501';
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;

  insert into public.organization_members (organization_id, user_id, role, status, invited_by)
  values (v_inv.organization_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  on conflict (organization_id, user_id) do update
    set status = 'active', role = case when public.organization_members.role = 'owner' then 'owner'::public.org_role else excluded.role end;

  update public.profiles set default_organization_id = coalesce(default_organization_id, v_inv.organization_id) where id = v_uid;

  return v_inv.organization_id;
end;
$$;

-- Owners can change anyone else's role (except to owner). Admins can change
-- managers and sales executives, and only between those two roles.
create or replace function public.change_member_role(p_member_id uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
  v_actor_role public.org_role;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  v_actor_role := public.current_org_role(v_target.organization_id);

  if p_role = 'owner' then
    raise exception 'Use ownership transfer to make someone the owner' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    raise exception 'You cannot change your own role' using errcode = '42501';
  end if;
  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'You do not have permission to change roles' using errcode = '42501';
  end if;
  if v_target.role = 'owner' then
    raise exception 'The owner''s role cannot be changed' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and (v_target.role = 'admin' or p_role = 'admin') then
    raise exception 'Only the owner can manage admins' using errcode = '42501';
  end if;

  update public.organization_members set role = p_role where id = p_member_id;
end;
$$;

create or replace function public.set_member_status(p_member_id uuid, p_status public.member_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
  v_actor_role public.org_role;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  v_actor_role := public.current_org_role(v_target.organization_id);

  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'You do not have permission to manage members' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  if v_target.role = 'owner' then
    raise exception 'The owner cannot be disabled' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and v_target.role = 'admin' then
    raise exception 'Only the owner can manage admins' using errcode = '42501';
  end if;

  update public.organization_members set status = p_status where id = p_member_id;
end;
$$;

create or replace function public.transfer_ownership(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null or v_target.status <> 'active' then
    raise exception 'Member not found or not active' using errcode = 'P0002';
  end if;
  if public.current_org_role(v_target.organization_id) is distinct from 'owner' then
    raise exception 'Only the owner can transfer ownership' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    return;
  end if;
  update public.organization_members set role = 'admin'
    where organization_id = v_target.organization_id and user_id = v_uid;
  update public.organization_members set role = 'owner' where id = p_member_id;
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon;
revoke all on function public.accept_invitation(text) from public, anon;
revoke all on function public.change_member_role(uuid, public.org_role) from public, anon;
revoke all on function public.set_member_status(uuid, public.member_status) from public, anon;
revoke all on function public.transfer_ownership(uuid) from public, anon;
revoke all on function public.get_invitation_preview(text) from public;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.change_member_role(uuid, public.org_role) to authenticated;
grant execute on function public.set_member_status(uuid, public.member_status) to authenticated;
grant execute on function public.transfer_ownership(uuid) to authenticated;
grant execute on function public.get_invitation_preview(text) to anon, authenticated;

-- Trigger functions must never be callable directly.
revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.handle_user_email_change() from public, anon, authenticated;
revoke all on function private.enforce_user_limit() from public, anon, authenticated;

-- ===== supabase/migrations/20261210000500_sales_data.sql =====
-- Customers, catalogue and pricing rules.
-- Composite foreign keys (organization_id, id) guarantee that a row can only
-- reference rows that belong to the same organization.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  type public.customer_type not null default 'business',
  name text not null check (char_length(btrim(name)) between 1 and 160),
  company_name text check (char_length(company_name) <= 160),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  billing_address jsonb not null default '{}'::jsonb check (jsonb_typeof(billing_address) = 'object'),
  shipping_address jsonb not null default '{}'::jsonb check (jsonb_typeof(shipping_address) = 'object'),
  gstin text check (private.is_valid_gstin(gstin)),
  state_code text check (private.is_valid_state_code(state_code)),
  notes text check (char_length(notes) <= 5000),
  assigned_to uuid,
  status public.record_status not null default 'active',
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, assigned_to) references public.organization_members (organization_id, user_id) on delete set null (assigned_to)
);
create index customers_org_name_idx on public.customers (organization_id, name) where deleted_at is null;
create index customers_assigned_idx on public.customers (organization_id, assigned_to);
create trigger set_updated_at before update on public.customers
  for each row execute function private.set_updated_at();

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  sort_order int not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.product_categories (organization_id, id) on delete set null (parent_id),
  check (parent_id is null or parent_id <> id)
);
create index product_categories_org_idx on public.product_categories (organization_id, parent_id);
create trigger set_updated_at before update on public.product_categories
  for each row execute function private.set_updated_at();

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category_id uuid,
  kind public.product_kind not null default 'product',
  sku text check (char_length(sku) <= 60),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  unit text not null default 'nos' check (char_length(unit) between 1 and 20),
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  cost_price numeric(14,2) not null default 0 check (cost_price >= 0),
  selling_price numeric(14,2) not null default 0 check (selling_price >= 0),
  tax_rate numeric(6,3) not null default 18 check (tax_rate between 0 and 100),
  is_active boolean not null default true,
  is_optional boolean not null default false,
  image_paths text[] not null default '{}' check (cardinality(image_paths) <= 10),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id) on delete set null (category_id)
);
create unique index products_org_sku_unique on public.products (organization_id, lower(sku)) where sku is not null and deleted_at is null;
create index products_org_name_idx on public.products (organization_id, name) where deleted_at is null;
create index products_category_idx on public.products (organization_id, category_id);
create trigger set_updated_at before update on public.products
  for each row execute function private.set_updated_at();

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  sku text check (char_length(sku) <= 60),
  attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  cost_price numeric(14,2) check (cost_price >= 0),
  selling_price numeric(14,2) check (selling_price >= 0),
  is_active boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id) on delete cascade
);
create index product_variants_product_idx on public.product_variants (organization_id, product_id);
create trigger set_updated_at before update on public.product_variants
  for each row execute function private.set_updated_at();

create table public.pricing_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  scope text not null check (scope in ('all', 'category', 'product', 'customer')),
  category_id uuid,
  product_id uuid,
  customer_id uuid,
  min_quantity numeric(14,3) check (min_quantity > 0),
  discount_type public.discount_type not null,
  discount_value numeric(14,3) not null check (discount_value >= 0),
  priority int not null default 100,
  stackable boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (
    (scope = 'all' and category_id is null and product_id is null and customer_id is null)
    or (scope = 'category' and category_id is not null)
    or (scope = 'product' and product_id is not null)
    or (scope = 'customer' and customer_id is not null)
  ),
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id) on delete cascade,
  foreign key (organization_id, product_id) references public.products (organization_id, id) on delete cascade,
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete cascade
);
create index pricing_rules_org_idx on public.pricing_rules (organization_id) where is_active;
create trigger set_updated_at before update on public.pricing_rules
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
revoke all on public.customers, public.product_categories, public.products,
  public.product_variants, public.pricing_rules from anon, authenticated;

alter table public.customers enable row level security;
alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.pricing_rules enable row level security;

-- Customers: managers and above see all; sales executives see customers they created or are assigned.
grant select, insert, update on public.customers to authenticated;

create policy "customers: read" on public.customers
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and (assigned_to = (select auth.uid()) or created_by = (select auth.uid())))
  );
create policy "customers: insert" on public.customers
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
      or ((select public.is_org_member(organization_id)) and (assigned_to is null or assigned_to = (select auth.uid())))
    )
  );
create policy "customers: update" on public.customers
  for update to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and (assigned_to = (select auth.uid()) or created_by = (select auth.uid())))
  )
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and assigned_to is not distinct from (select auth.uid()))
  );

-- Catalogue: everyone in the org reads; managers and above write.
grant select, insert, update on public.product_categories, public.products, public.product_variants to authenticated;

create policy "categories: read" on public.product_categories
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "categories: write" on public.product_categories
  for insert to authenticated
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));
create policy "categories: update" on public.product_categories
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));

create policy "products: read" on public.products
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "products: write" on public.products
  for insert to authenticated
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));
create policy "products: update" on public.products
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));

create policy "variants: read" on public.product_variants
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "variants: write" on public.product_variants
  for insert to authenticated
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));
create policy "variants: update" on public.product_variants
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[])));

-- Pricing rules: everyone reads (the builder explains discounts); owners and admins write.
grant select, insert, update, delete on public.pricing_rules to authenticated;

create policy "pricing_rules: read" on public.pricing_rules
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "pricing_rules: insert" on public.pricing_rules
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'advanced_pricing'))
  );
create policy "pricing_rules: update" on public.pricing_rules
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));
create policy "pricing_rules: delete" on public.pricing_rules
  for delete to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- ===== supabase/migrations/20261210000600_quotations_workflow.sql =====
-- Quotations, line items, versions, approvals, follow-ups and the customer portal.
--
-- Money columns on quotations are computed by the server-side pricing engine.
-- Browser-facing roles can READ these tables through RLS but cannot write them:
-- every write goes through server code that re-checks permissions and
-- recomputes prices (Phase 4/5). This prevents tampered totals.

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  number text not null check (char_length(number) between 1 and 60),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  customer_id uuid not null,
  owner_id uuid not null,
  branch_id uuid,
  status public.quotation_status not null default 'draft',
  approval_state public.approval_state not null default 'not_required',
  version int not null default 1 check (version > 0),
  -- Optimistic locking: incremented on every save; a stale save is rejected.
  lock_version int not null default 0,
  quote_date date not null default current_date,
  valid_until date not null,
  place_of_supply_state text check (private.is_valid_state_code(place_of_supply_state)),
  is_inter_state boolean not null default false,
  prices_include_tax boolean not null default false,
  discount_type public.discount_type,
  discount_value numeric(14,3) not null default 0 check (discount_value >= 0),
  subtotal numeric(14,2) not null default 0,
  discount_total numeric(14,2) not null default 0,
  charges_total numeric(14,2) not null default 0,
  taxable_total numeric(14,2) not null default 0,
  cgst_total numeric(14,2) not null default 0,
  sgst_total numeric(14,2) not null default 0,
  igst_total numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  round_off numeric(6,2) not null default 0,
  grand_total numeric(14,2) not null default 0 check (grand_total >= 0),
  cost_total numeric(14,2) not null default 0,
  gross_profit numeric(14,2) not null default 0,
  margin_percent numeric(7,3),
  effective_discount_percent numeric(7,3) not null default 0,
  terms text check (char_length(terms) <= 10000),
  payment_terms text check (char_length(payment_terms) <= 4000),
  notes text check (char_length(notes) <= 4000),
  internal_notes text check (char_length(internal_notes) <= 4000),
  submitted_at timestamptz,
  approved_at timestamptz,
  sent_at timestamptz,
  first_viewed_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  rejection_reason text,
  cancelled_at timestamptz,
  duplicated_from uuid,
  created_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  check (valid_until >= quote_date),
  check (discount_type is distinct from 'percent' or discount_value <= 100),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id),
  foreign key (organization_id, owner_id) references public.organization_members (organization_id, user_id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete set null (branch_id),
  foreign key (organization_id, duplicated_from) references public.quotations (organization_id, id) on delete set null (duplicated_from)
);
create index quotations_org_status_idx on public.quotations (organization_id, status) where deleted_at is null;
create index quotations_org_date_idx on public.quotations (organization_id, quote_date desc);
create index quotations_customer_idx on public.quotations (organization_id, customer_id);
create index quotations_owner_idx on public.quotations (organization_id, owner_id);
create index quotations_valid_until_idx on public.quotations (valid_until) where status in ('sent', 'viewed', 'approved');
create trigger set_updated_at before update on public.quotations
  for each row execute function private.set_updated_at();

create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  position int not null check (position >= 0),
  product_id uuid,
  variant_id uuid,
  -- Snapshot of the catalogue at the time of quoting. Never updated from the catalogue.
  name text not null check (char_length(name) between 1 and 200),
  description text check (char_length(description) <= 5000),
  sku text,
  unit text not null default 'nos',
  hsn_sac text,
  is_optional boolean not null default false,
  quantity numeric(14,3) not null check (quantity > 0),
  list_price numeric(14,2) not null check (list_price >= 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  cost_price numeric(14,2) not null default 0 check (cost_price >= 0),
  discount_type public.discount_type,
  discount_value numeric(14,3) not null default 0 check (discount_value >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  quote_discount_share numeric(14,2) not null default 0 check (quote_discount_share >= 0),
  applied_rules jsonb not null default '[]'::jsonb check (jsonb_typeof(applied_rules) = 'array'),
  taxable_amount numeric(14,2) not null default 0,
  tax_rate numeric(6,3) not null default 0 check (tax_rate between 0 and 100),
  cgst_amount numeric(14,2) not null default 0,
  sgst_amount numeric(14,2) not null default 0,
  igst_amount numeric(14,2) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  line_total numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade,
  foreign key (organization_id, product_id) references public.products (organization_id, id) on delete set null (product_id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete set null (variant_id)
);
create index quotation_items_quotation_idx on public.quotation_items (organization_id, quotation_id, position);
create index quotation_items_product_idx on public.quotation_items (organization_id, product_id);
create trigger set_updated_at before update on public.quotation_items
  for each row execute function private.set_updated_at();

create table public.quotation_charges (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  kind public.charge_kind not null,
  label text not null check (char_length(label) between 1 and 120),
  amount numeric(14,2) not null check (amount >= 0),
  tax_rate numeric(6,3) not null default 0 check (tax_rate between 0 and 100),
  tax_amount numeric(14,2) not null default 0,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade
);
create index quotation_charges_quotation_idx on public.quotation_charges (organization_id, quotation_id);
create trigger set_updated_at before update on public.quotation_charges
  for each row execute function private.set_updated_at();

create table public.quotation_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  version int not null check (version > 0),
  snapshot jsonb not null,
  reason text check (char_length(reason) <= 500),
  pdf_path text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (quotation_id, version),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade
);
create trigger append_only before update or delete on public.quotation_versions
  for each row when (pg_trigger_depth() < 1) execute function private.prevent_mutation();

-- ---------------------------------------------------------------------------
-- Approvals
-- ---------------------------------------------------------------------------
create table public.approval_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  condition_type text not null check (condition_type in ('discount_percent_above', 'margin_percent_below', 'grand_total_above', 'line_discount_percent_above')),
  threshold numeric(14,3) not null,
  level smallint not null default 1 check (level between 1 and 10),
  approver_role public.org_role not null check (approver_role <> 'sales_executive'),
  mode public.approval_mode not null default 'sequential',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index approval_rules_org_idx on public.approval_rules (organization_id) where is_active;
create trigger set_updated_at before update on public.approval_rules
  for each row execute function private.set_updated_at();

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  quotation_version int not null,
  rule_id uuid,
  rule_snapshot jsonb not null,
  level smallint not null,
  approver_role public.org_role not null,
  status public.approval_status not null default 'pending',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  comment text check (char_length(comment) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade,
  foreign key (organization_id, rule_id) references public.approval_rules (organization_id, id) on delete set null (rule_id)
);
create index approval_requests_pending_idx on public.approval_requests (organization_id, approver_role) where status = 'pending';
create index approval_requests_quotation_idx on public.approval_requests (organization_id, quotation_id);
create trigger set_updated_at before update on public.approval_requests
  for each row execute function private.set_updated_at();

create table public.approval_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  approval_request_id uuid,
  quotation_id uuid not null,
  action text not null check (action in ('requested', 'approved', 'rejected', 'superseded', 'reset')),
  actor_id uuid references auth.users(id) on delete set null,
  comment text check (char_length(comment) <= 2000),
  created_at timestamptz not null default now(),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade,
  foreign key (organization_id, approval_request_id) references public.approval_requests (organization_id, id) on delete set null (approval_request_id)
);
create index approval_history_quotation_idx on public.approval_history (organization_id, quotation_id, created_at);
create trigger append_only before update or delete on public.approval_history
  for each row when (pg_trigger_depth() < 1) execute function private.prevent_mutation();

-- ---------------------------------------------------------------------------
-- Follow-ups
-- ---------------------------------------------------------------------------
create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid,
  customer_id uuid,
  assigned_to uuid not null,
  type text not null default 'call' check (type in ('call', 'email', 'whatsapp', 'meeting', 'site_visit', 'other')),
  due_at timestamptz not null,
  notes text check (char_length(notes) <= 4000),
  status public.follow_up_status not null default 'pending',
  completed_at timestamptz,
  outcome text check (char_length(outcome) <= 2000),
  reminder_sent_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (quotation_id is not null or customer_id is not null),
  check ((status = 'done') = (completed_at is not null)),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade,
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete cascade,
  foreign key (organization_id, assigned_to) references public.organization_members (organization_id, user_id)
);
create index follow_ups_due_idx on public.follow_ups (organization_id, assigned_to, due_at) where status = 'pending';
create trigger set_updated_at before update on public.follow_ups
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Customer portal
-- ---------------------------------------------------------------------------
create table public.customer_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  view_count int not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade
);
create index customer_portal_tokens_quotation_idx on public.customer_portal_tokens (organization_id, quotation_id);
create trigger set_updated_at before update on public.customer_portal_tokens
  for each row execute function private.set_updated_at();

create table public.portal_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid not null,
  token_id uuid,
  quotation_version int not null,
  action text not null check (action in ('viewed', 'downloaded', 'accepted', 'rejected', 'comment', 'change_request')),
  message text check (char_length(message) <= 4000),
  signer_name text check (char_length(signer_name) <= 120),
  ip inet,
  user_agent text check (char_length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id) on delete cascade,
  foreign key (organization_id, token_id) references public.customer_portal_tokens (organization_id, id) on delete set null (token_id)
);
create index portal_responses_quotation_idx on public.portal_responses (organization_id, quotation_id, created_at);
create trigger append_only before update or delete on public.portal_responses
  for each row when (pg_trigger_depth() < 1) execute function private.prevent_mutation();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
revoke all on public.quotations, public.quotation_items, public.quotation_charges,
  public.quotation_versions, public.approval_rules, public.approval_requests,
  public.approval_history, public.follow_ups, public.customer_portal_tokens,
  public.portal_responses from anon, authenticated;

alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;
alter table public.quotation_charges enable row level security;
alter table public.quotation_versions enable row level security;
alter table public.approval_rules enable row level security;
alter table public.approval_requests enable row level security;
alter table public.approval_history enable row level security;
alter table public.follow_ups enable row level security;
alter table public.customer_portal_tokens enable row level security;
alter table public.portal_responses enable row level security;

-- Read-only for signed-in members; writes happen on the server.
grant select on public.quotations, public.quotation_items, public.quotation_charges,
  public.quotation_versions, public.approval_requests, public.approval_history,
  public.customer_portal_tokens, public.portal_responses to authenticated;

-- Managers and above see every quotation; sales executives see their own.
create policy "quotations: read" on public.quotations
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and owner_id = (select auth.uid()))
  );

-- Child rows are visible exactly when the parent quotation is visible.
create policy "quotation_items: read" on public.quotation_items
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = quotation_items.organization_id));
create policy "quotation_charges: read" on public.quotation_charges
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = quotation_charges.organization_id));
create policy "quotation_versions: read" on public.quotation_versions
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = quotation_versions.organization_id));
create policy "approval_requests: read" on public.approval_requests
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = approval_requests.organization_id));
create policy "approval_history: read" on public.approval_history
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = approval_history.organization_id));
create policy "portal_tokens: read" on public.customer_portal_tokens
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = customer_portal_tokens.organization_id));
create policy "portal_responses: read" on public.portal_responses
  for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = portal_responses.organization_id));

-- Approval rules: everyone reads; owners and admins configure (Professional and above).
grant select, insert, update, delete on public.approval_rules to authenticated;
create policy "approval_rules: read" on public.approval_rules
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "approval_rules: insert" on public.approval_rules
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'approvals'))
  );
create policy "approval_rules: update" on public.approval_rules
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));
create policy "approval_rules: delete" on public.approval_rules
  for delete to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- Follow-ups: managers and above manage all; sales executives manage their own.
grant select, insert, update on public.follow_ups to authenticated;
create policy "follow_ups: read" on public.follow_ups
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and (assigned_to = (select auth.uid()) or created_by = (select auth.uid())))
  );
create policy "follow_ups: insert" on public.follow_ups
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
      or ((select public.is_org_member(organization_id)) and assigned_to = (select auth.uid()))
    )
  );
create policy "follow_ups: update" on public.follow_ups
  for update to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and assigned_to = (select auth.uid()))
  )
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or ((select public.is_org_member(organization_id)) and assigned_to = (select auth.uid()))
  );

-- ===== supabase/migrations/20261210000700_payments_audit_storage.sql =====
-- Payments, notifications, audit log, webhook idempotency, rate limiting and storage.

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid,
  customer_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  currency char(3) not null default 'INR',
  paid_at timestamptz not null default now(),
  mode public.payment_mode not null,
  reference text check (char_length(reference) <= 120),
  status public.payment_status not null default 'captured',
  is_advance boolean not null default false,
  receipt_number text,
  notes text check (char_length(notes) <= 2000),
  razorpay_payment_link_id text unique,
  razorpay_payment_id text unique,
  recorded_by uuid references auth.users(id) on delete set null,
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, receipt_number),
  foreign key (organization_id, quotation_id) references public.quotations (organization_id, id),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id)
);
create index payments_org_date_idx on public.payments (organization_id, paid_at desc);
create index payments_quotation_idx on public.payments (organization_id, quotation_id) where status = 'captured';
create index payments_customer_idx on public.payments (organization_id, customer_id);
create trigger set_updated_at before update on public.payments
  for each row execute function private.set_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (char_length(type) <= 60),
  title text not null check (char_length(title) <= 200),
  body text check (char_length(body) <= 2000),
  link text check (link is null or link ~ '^/[^/]'),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, organization_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_type text not null default 'user' check (actor_type in ('user', 'customer', 'system', 'platform_admin')),
  entity_type text not null check (char_length(entity_type) <= 40),
  entity_id uuid,
  action text not null check (char_length(action) <= 60),
  metadata jsonb not null default '{}'::jsonb,
  ip inet,
  created_at timestamptz not null default now()
);
create index activity_logs_org_idx on public.activity_logs (organization_id, created_at desc);
create index activity_logs_entity_idx on public.activity_logs (organization_id, entity_type, entity_id, created_at desc);
create trigger append_only before update or delete on public.activity_logs
  for each row when (pg_trigger_depth() < 1) execute function private.prevent_mutation();

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('razorpay', 'resend', 'whatsapp')),
  event_id text not null,
  event_type text,
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
revoke all on public.payments, public.notifications, public.activity_logs,
  public.webhook_events, public.rate_limits from anon, authenticated;

alter table public.payments enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_logs enable row level security;
alter table public.webhook_events enable row level security;
alter table public.rate_limits enable row level security;
-- webhook_events and rate_limits: no policies, so only the server's service role can use them.

grant select on public.payments to authenticated;
create policy "payments: read" on public.payments
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
    or (
      (select public.is_org_member(organization_id))
      and quotation_id is not null
      and exists (select 1 from public.quotations q where q.id = quotation_id and q.organization_id = payments.organization_id)
    )
  );

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy "notifications: read own" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_org_member(organization_id)));
create policy "notifications: mark own read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select on public.activity_logs to authenticated;
create policy "activity: managers read org" on public.activity_logs
  for select to authenticated
  using (
    organization_id is not null
    and (select public.has_org_role(organization_id, array['owner', 'admin', 'manager']::public.org_role[]))
  );
create policy "activity: read own actions" on public.activity_logs
  for select to authenticated
  using (actor_id = (select auth.uid()) and organization_id is not null and (select public.is_org_member(organization_id)));

-- ---------------------------------------------------------------------------
-- Rate limiting (fixed window). Called only by the server with the service role.
-- Returns true when the request is allowed.
-- ---------------------------------------------------------------------------
create or replace function public.check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count int;
begin
  insert into public.rate_limits (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;

  -- Opportunistic cleanup of old windows.
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_limit;
end;
$$;
revoke all on function public.check_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, int, int) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private buckets. Object paths start with the organization id:
--   org-assets/<org_id>/logo/<file>       org-assets/<org_id>/products/<file>
--   documents/<org_id>/quotations/<file>  (written by the server only)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('org-assets', 'org-assets', false, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('documents', 'documents', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

create policy "org-assets: members read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'org-assets'
    and (select public.is_org_member(private.try_uuid((storage.foldername(name))[1])))
  );
create policy "org-assets: logo upload by owner/admin" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'org-assets'
    and (storage.foldername(name))[2] = 'logo'
    and (select public.has_org_role(private.try_uuid((storage.foldername(name))[1]), array['owner', 'admin']::public.org_role[]))
  );
create policy "org-assets: product images by managers" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'org-assets'
    and (storage.foldername(name))[2] = 'products'
    and (select public.has_org_role(private.try_uuid((storage.foldername(name))[1]), array['owner', 'admin', 'manager']::public.org_role[]))
  );
create policy "org-assets: update by managers" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'org-assets'
    and (select public.has_org_role(private.try_uuid((storage.foldername(name))[1]), array['owner', 'admin', 'manager']::public.org_role[]))
  );
create policy "org-assets: delete by managers" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'org-assets'
    and (select public.has_org_role(private.try_uuid((storage.foldername(name))[1]), array['owner', 'admin', 'manager']::public.org_role[]))
  );
create policy "documents: members read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (select public.is_org_member(private.try_uuid((storage.foldername(name))[1])))
  );

-- ---------------------------------------------------------------------------
-- Safety net: fail the migration if any public table lacks RLS.
-- ---------------------------------------------------------------------------
do $$
declare
  v_missing text;
begin
  select string_agg(c.relname, ', ') into v_missing
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v_missing is not null then
    raise exception 'RLS is not enabled on: %', v_missing;
  end if;
end $$;

-- ===== supabase/migrations/20261211000100_quotation_functions.sql =====
-- Phase 4: atomic quotation writes.
--
-- The application computes prices with its pricing engine (from catalogue
-- prices and rules it loads itself), checks permissions, and then calls these
-- functions with the service role. Each call is one transaction, so a
-- quotation, its lines, its charges, its number and its version history are
-- always written together or not at all.
--
-- Browser roles cannot execute these functions.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Full snapshot of a quotation (row, lines, charges) for version history.
create or replace function private.quotation_snapshot(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'quotation', to_jsonb(q),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from public.quotation_items i where i.quotation_id = q.id), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(to_jsonb(c) order by c.position) from public.quotation_charges c where c.quotation_id = q.id), '[]'::jsonb)
  )
  from public.quotations q
  where q.id = p_id;
$$;

-- Formats a quotation number. Tokens: {prefix} {fy} {yyyy} {mm} {seq}.
create or replace function private.format_quotation_number(p_format text, p_prefix text, p_date date, p_seq int, p_padding int)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_start int := case when extract(month from p_date) >= 4 then extract(year from p_date)::int else extract(year from p_date)::int - 1 end;
  v_fy text := v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');
  v_seq text := case when length(p_seq::text) >= p_padding then p_seq::text else lpad(p_seq::text, p_padding, '0') end;
  v_out text;
begin
  v_out := replace(p_format, '{prefix}', coalesce(p_prefix, ''));
  v_out := replace(v_out, '{fy}', v_fy);
  v_out := replace(v_out, '{yyyy}', to_char(p_date, 'YYYY'));
  v_out := replace(v_out, '{mm}', to_char(p_date, 'MM'));
  v_out := replace(v_out, '{seq}', v_seq);
  -- A format starting with an empty prefix should not start with a separator.
  return nullif(btrim(v_out, '/- '), '');
end;
$$;

-- Replaces a quotation's lines and charges from the JSON arrays.
create or replace function private.replace_quotation_lines(p_org uuid, p_id uuid, p_items jsonb, p_charges jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.quotation_items where quotation_id = p_id and organization_id = p_org;
  delete from public.quotation_charges where quotation_id = p_id and organization_id = p_org;

  insert into public.quotation_items (
    organization_id, quotation_id, position, product_id, variant_id, name, description, sku, unit, hsn_sac,
    is_optional, quantity, list_price, unit_price, cost_price, discount_type, discount_value, discount_amount,
    quote_discount_share, applied_rules, taxable_amount, tax_rate, cgst_amount, sgst_amount, igst_amount,
    tax_amount, line_total
  )
  select p_org, p_id, x.position, x.product_id, x.variant_id, x.name, x.description, x.sku, x.unit, x.hsn_sac,
    coalesce(x.is_optional, false), x.quantity, x.list_price, x.unit_price, coalesce(x.cost_price, 0), x.discount_type,
    coalesce(x.discount_value, 0), coalesce(x.discount_amount, 0), coalesce(x.quote_discount_share, 0),
    coalesce(x.applied_rules, '[]'::jsonb), x.taxable_amount, x.tax_rate, x.cgst_amount, x.sgst_amount,
    x.igst_amount, x.tax_amount, x.line_total
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    position int, product_id uuid, variant_id uuid, name text, description text, sku text, unit text, hsn_sac text,
    is_optional boolean, quantity numeric, list_price numeric, unit_price numeric, cost_price numeric,
    discount_type public.discount_type, discount_value numeric, discount_amount numeric, quote_discount_share numeric,
    applied_rules jsonb, taxable_amount numeric, tax_rate numeric, cgst_amount numeric, sgst_amount numeric,
    igst_amount numeric, tax_amount numeric, line_total numeric
  );

  insert into public.quotation_charges (organization_id, quotation_id, kind, label, amount, tax_rate, tax_amount, position)
  select p_org, p_id, x.kind, x.label, x.amount, x.tax_rate, x.tax_amount, x.position
  from jsonb_to_recordset(coalesce(p_charges, '[]'::jsonb)) as x(
    kind public.charge_kind, label text, amount numeric, tax_rate numeric, tax_amount numeric, position int
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- save_quotation: create or update, with numbering, usage limits and versions
-- ---------------------------------------------------------------------------
create or replace function public.save_quotation(p_org uuid, p_actor uuid, p jsonb)
returns table (id uuid, number text, lock_version int, version int, status public.quotation_status)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_settings public.organization_settings;
  v_existing public.quotations;
  v_number text := nullif(btrim(coalesce(p ->> 'manual_number', '')), '');
  v_seq int;
  v_limit bigint;
  v_used int;
  v_period date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
  v_quote_date date := coalesce(nullif(p ->> 'quote_date', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_tries int := 0;
  t jsonb := p -> 'totals';
begin
  if v_id is null then
    -- Plan limit on quotations created per calendar month (India time).
    v_limit := public.org_plan_limit(p_org, 'max_quotations_per_month');
    if v_limit is not null then
      select coalesce(u.quotations_created, 0) into v_used
      from public.subscription_usage u where u.organization_id = p_org and u.period_start = v_period;
      if coalesce(v_used, 0) + 1 > v_limit then
        raise exception 'Your plan allows % quotations a month. Upgrade your plan to create more.', v_limit
          using errcode = 'check_violation', hint = 'plan_limit:max_quotations_per_month';
      end if;
    end if;

    -- Lock the settings row: numbers are handed out one at a time.
    select * into v_settings from public.organization_settings s where s.organization_id = p_org for update;
    if not found then
      raise exception 'Organization settings are missing' using errcode = 'P0002';
    end if;
    if v_number is not null and not v_settings.allow_manual_numbering then
      raise exception 'Manual quotation numbers are turned off in settings' using errcode = '22023';
    end if;
    if v_number is not null and exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number) then
      raise exception 'Quotation number % is already used', v_number using errcode = '22023';
    end if;

    if v_number is null then
      v_seq := v_settings.next_quotation_number;
      loop
        v_number := private.format_quotation_number(v_settings.quotation_number_format, v_settings.quotation_prefix, v_quote_date, v_seq, v_settings.quotation_seq_padding);
        exit when not exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number);
        v_seq := v_seq + 1;
        v_tries := v_tries + 1;
        if v_tries > 1000 then
          raise exception 'Could not find a free quotation number' using errcode = 'P0001';
        end if;
      end loop;
      update public.organization_settings s set next_quotation_number = v_seq + 1 where s.organization_id = p_org;
    end if;

    insert into public.quotations (
      organization_id, number, title, customer_id, owner_id, quote_date, valid_until, place_of_supply_state,
      is_inter_state, prices_include_tax, discount_type, discount_value, subtotal, discount_total, charges_total,
      taxable_total, cgst_total, sgst_total, igst_total, tax_total, round_off, grand_total, cost_total,
      gross_profit, margin_percent, effective_discount_percent, terms, payment_terms, notes, internal_notes,
      duplicated_from, created_by
    ) values (
      p_org, v_number, p ->> 'title', (p ->> 'customer_id')::uuid, (p ->> 'owner_id')::uuid, v_quote_date,
      (p ->> 'valid_until')::date, nullif(p ->> 'place_of_supply_state', ''), coalesce((p ->> 'is_inter_state')::boolean, false),
      coalesce((p ->> 'prices_include_tax')::boolean, false), nullif(p ->> 'discount_type', '')::public.discount_type,
      coalesce((p ->> 'discount_value')::numeric, 0), (t ->> 'subtotal')::numeric, (t ->> 'discount_total')::numeric,
      (t ->> 'charges_total')::numeric, (t ->> 'taxable_total')::numeric, (t ->> 'cgst_total')::numeric,
      (t ->> 'sgst_total')::numeric, (t ->> 'igst_total')::numeric, (t ->> 'tax_total')::numeric,
      (t ->> 'round_off')::numeric, (t ->> 'grand_total')::numeric, (t ->> 'cost_total')::numeric,
      (t ->> 'gross_profit')::numeric, nullif(t ->> 'margin_percent', '')::numeric,
      (t ->> 'effective_discount_percent')::numeric, p ->> 'terms', p ->> 'payment_terms', p ->> 'notes',
      p ->> 'internal_notes', nullif(p ->> 'duplicated_from', '')::uuid, p_actor
    )
    returning quotations.id into v_id;

    insert into public.subscription_usage as u (organization_id, period_start, quotations_created)
    values (p_org, v_period, 1)
    on conflict (organization_id, period_start) do update set quotations_created = u.quotations_created + 1;
  else
    select * into v_existing from public.quotations q where q.id = v_id and q.organization_id = p_org and q.deleted_at is null for update;
    if not found then
      raise exception 'Quotation not found' using errcode = 'P0002';
    end if;
    if v_existing.status in ('accepted', 'rejected', 'expired', 'cancelled') then
      raise exception 'This quotation is % and can no longer be edited. Duplicate it to make a new one.', replace(v_existing.status::text, '_', ' ')
        using errcode = '22023';
    end if;
    if v_existing.lock_version <> coalesce((p ->> 'lock_version')::int, -1) then
      raise exception 'Someone else changed this quotation while you were editing. Reload to see their changes.'
        using errcode = '22023', hint = 'conflict';
    end if;

    -- Editing a quotation that has left draft keeps the old one as a version
    -- and starts a new version in draft, which must be approved/sent again.
    if v_existing.status <> 'draft' then
      insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
      values (p_org, v_id, v_existing.version, private.quotation_snapshot(v_id), coalesce(nullif(p ->> 'version_reason', ''), 'Edited after ' || replace(v_existing.status::text, '_', ' ')), p_actor)
      on conflict (quotation_id, version) do nothing;
    end if;

    update public.quotations q set
      title = p ->> 'title',
      customer_id = (p ->> 'customer_id')::uuid,
      owner_id = (p ->> 'owner_id')::uuid,
      quote_date = v_quote_date,
      valid_until = (p ->> 'valid_until')::date,
      place_of_supply_state = nullif(p ->> 'place_of_supply_state', ''),
      is_inter_state = coalesce((p ->> 'is_inter_state')::boolean, false),
      prices_include_tax = coalesce((p ->> 'prices_include_tax')::boolean, false),
      discount_type = nullif(p ->> 'discount_type', '')::public.discount_type,
      discount_value = coalesce((p ->> 'discount_value')::numeric, 0),
      subtotal = (t ->> 'subtotal')::numeric,
      discount_total = (t ->> 'discount_total')::numeric,
      charges_total = (t ->> 'charges_total')::numeric,
      taxable_total = (t ->> 'taxable_total')::numeric,
      cgst_total = (t ->> 'cgst_total')::numeric,
      sgst_total = (t ->> 'sgst_total')::numeric,
      igst_total = (t ->> 'igst_total')::numeric,
      tax_total = (t ->> 'tax_total')::numeric,
      round_off = (t ->> 'round_off')::numeric,
      grand_total = (t ->> 'grand_total')::numeric,
      cost_total = (t ->> 'cost_total')::numeric,
      gross_profit = (t ->> 'gross_profit')::numeric,
      margin_percent = nullif(t ->> 'margin_percent', '')::numeric,
      effective_discount_percent = (t ->> 'effective_discount_percent')::numeric,
      terms = p ->> 'terms',
      payment_terms = p ->> 'payment_terms',
      notes = p ->> 'notes',
      internal_notes = p ->> 'internal_notes',
      lock_version = q.lock_version + 1,
      version = case when v_existing.status <> 'draft' then q.version + 1 else q.version end,
      status = 'draft',
      submitted_at = case when v_existing.status <> 'draft' then null else q.submitted_at end,
      approved_at = case when v_existing.status <> 'draft' then null else q.approved_at end
    where q.id = v_id;
  end if;

  perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');

  return query select q.id, q.number, q.lock_version, q.version, q.status from public.quotations q where q.id = v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- transition_quotation: status changes that do not involve approvals
-- ---------------------------------------------------------------------------
create or replace function public.transition_quotation(p_org uuid, p_id uuid, p_actor uuid, p_to public.quotation_status, p_reason text default null)
returns public.quotation_status
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_ok boolean;
begin
  select * into v_q from public.quotations q where q.id = p_id and q.organization_id = p_org and q.deleted_at is null for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status = p_to then
    return v_q.status;
  end if;

  v_ok := case p_to
    when 'sent' then v_q.status in ('draft', 'approved') and v_q.approval_state in ('not_required', 'approved')
    when 'viewed' then v_q.status = 'sent'
    when 'accepted' then v_q.status in ('sent', 'viewed', 'approved')
    when 'rejected' then v_q.status in ('sent', 'viewed', 'approved')
    when 'expired' then v_q.status in ('sent', 'viewed', 'approved')
    when 'cancelled' then v_q.status in ('draft', 'pending_approval', 'approved', 'sent', 'viewed')
    else false
  end;
  if not v_ok then
    raise exception 'A % quotation cannot be marked as %', replace(v_q.status::text, '_', ' '), replace(p_to::text, '_', ' ')
      using errcode = '22023';
  end if;
  if p_to = 'sent' and v_q.approval_state = 'pending' then
    raise exception 'This quotation is waiting for approval' using errcode = '22023';
  end if;

  update public.quotations q set
    status = p_to,
    sent_at = case when p_to = 'sent' then coalesce(q.sent_at, now()) else q.sent_at end,
    first_viewed_at = case when p_to = 'viewed' then coalesce(q.first_viewed_at, now()) else q.first_viewed_at end,
    accepted_at = case when p_to = 'accepted' then now() else q.accepted_at end,
    rejected_at = case when p_to = 'rejected' then now() else q.rejected_at end,
    rejection_reason = case when p_to = 'rejected' then p_reason else q.rejection_reason end,
    cancelled_at = case when p_to = 'cancelled' then now() else q.cancelled_at end,
    lock_version = q.lock_version + 1
  where q.id = p_id;

  -- Keep a copy of exactly what the customer received.
  if p_to = 'sent' then
    insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
    values (p_org, p_id, v_q.version, private.quotation_snapshot(p_id), 'Sent to customer', p_actor)
    on conflict (quotation_id, version) do nothing;
  end if;
  return p_to;
end;
$$;

revoke all on function private.quotation_snapshot(uuid) from public;
revoke all on function private.format_quotation_number(text, text, date, int, int) from public;
revoke all on function private.replace_quotation_lines(uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.save_quotation(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.quotation_snapshot(uuid) to service_role;
grant execute on function private.format_quotation_number(text, text, date, int, int) to service_role;
grant execute on function private.replace_quotation_lines(uuid, uuid, jsonb, jsonb) to service_role;
grant execute on function public.save_quotation(uuid, uuid, jsonb) to service_role;
grant execute on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) to service_role;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261211000200_approvals_portal.sql =====
-- Phase 5: approval engine, customer portal responses, expiry.
--
-- Like save_quotation(), these functions are called by the server with the
-- service role after it has checked who the caller is. Each is one
-- transaction. Browser roles cannot execute them.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.role_rank(p_role public.org_role)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p_role when 'owner' then 4 when 'admin' then 3 when 'manager' then 2 else 1 end;
$$;

-- The numbers approval rules look at. These are the only things that can
-- change whether approval is needed, so edits that leave them unchanged
-- (title, dates, terms, notes) keep an existing approval.
create or replace function private.quotation_metrics(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'discount_percent', q.effective_discount_percent,
    'margin_percent', q.margin_percent,
    'grand_total', q.grand_total,
    'max_line_discount_percent', coalesce((
      select max(case when i.list_price * i.quantity > 0
                      then round((i.list_price * i.quantity - i.taxable_amount) / (i.list_price * i.quantity) * 100, 3)
                      else 0 end)
      from public.quotation_items i where i.quotation_id = q.id and not i.is_optional
    ), 0)
  )
  from public.quotations q where q.id = p_id;
$$;

create or replace function private.matching_approval_rules(p_org uuid, p_id uuid)
returns setof public.approval_rules
language sql
stable
set search_path = ''
as $$
  with m as (select private.quotation_metrics(p_id) as v)
  select r.*
  from public.approval_rules r, m
  where r.organization_id = p_org
    and r.is_active
    and public.org_has_feature(p_org, 'approvals')
    and case r.condition_type
      when 'discount_percent_above' then (m.v ->> 'discount_percent')::numeric > r.threshold
      when 'margin_percent_below' then (m.v ->> 'margin_percent') is not null and (m.v ->> 'margin_percent')::numeric < r.threshold
      when 'grand_total_above' then (m.v ->> 'grand_total')::numeric > r.threshold
      when 'line_discount_percent_above' then (m.v ->> 'max_line_discount_percent')::numeric > r.threshold
      else false
    end;
$$;

-- Notifies every active member whose role is at least p_min_role.
create or replace function private.notify_role(p_org uuid, p_min_role public.org_role, p_except uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (organization_id, user_id, type, title, body, link)
  select p_org, m.user_id, p_type, left(p_title, 200), left(p_body, 2000), p_link
  from public.organization_members m
  where m.organization_id = p_org and m.status = 'active'
    and private.role_rank(m.role) >= private.role_rank(p_min_role)
    and m.user_id is distinct from p_except;
$$;

create or replace function private.notify_user(p_org uuid, p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (organization_id, user_id, type, title, body, link)
  select p_org, p_user, p_type, left(p_title, 200), left(p_body, 2000), p_link
  where p_user is not null
    and exists (select 1 from public.organization_members m where m.organization_id = p_org and m.user_id = p_user and m.status = 'active');
$$;

-- Clears any approval in progress (used when an edit changes the numbers).
create or replace function private.reset_approval(p_org uuid, p_id uuid, p_actor uuid, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  r record;
begin
  for r in select id from public.approval_requests where quotation_id = p_id and organization_id = p_org and status = 'pending' loop
    update public.approval_requests set status = 'superseded' where id = r.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, r.id, p_id, 'superseded', p_actor, p_reason);
  end loop;
  update public.quotations set approval_state = 'not_required', approved_at = null, submitted_at = null where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- request_approval
-- ---------------------------------------------------------------------------
create or replace function public.request_approval(p_org uuid, p_id uuid, p_actor uuid)
returns public.approval_state
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  r public.approval_rules;
  v_req uuid;
  v_count int := 0;
  v_min_level int;
  v_role record;
begin
  select * into v_q from public.quotations where id = p_id and organization_id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status <> 'draft' then
    raise exception 'Only drafts can be submitted for approval' using errcode = '22023';
  end if;

  for r in select * from private.matching_approval_rules(p_org, p_id) order by level, approver_role loop
    insert into public.approval_requests (organization_id, quotation_id, quotation_version, rule_id, rule_snapshot, level, approver_role)
    values (p_org, p_id, v_q.version, r.id,
            jsonb_build_object('name', r.name, 'condition_type', r.condition_type, 'threshold', r.threshold, 'mode', r.mode, 'metrics', private.quotation_metrics(p_id)),
            r.level, r.approver_role)
    returning id into v_req;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, v_req, p_id, 'requested', p_actor, r.name);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    update public.quotations set approval_state = 'not_required', lock_version = lock_version + 1 where id = p_id;
    return 'not_required';
  end if;

  update public.quotations
  set status = 'pending_approval', approval_state = 'pending', submitted_at = now(), approved_at = null, lock_version = lock_version + 1
  where id = p_id;

  -- Tell whoever can act first.
  select min(level) into v_min_level from public.approval_requests where quotation_id = p_id and status = 'pending';
  for v_role in
    select distinct ar.approver_role
    from public.approval_requests ar
    where ar.quotation_id = p_id and ar.status = 'pending'
      and (ar.level = v_min_level or coalesce(ar.rule_snapshot ->> 'mode', 'sequential') = 'parallel')
  loop
    perform private.notify_role(p_org, v_role.approver_role, p_actor, 'approval_requested',
      'Approval needed: ' || v_q.number, v_q.title, '/approvals');
  end loop;
  return 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- decide_approval
-- ---------------------------------------------------------------------------
create or replace function public.decide_approval(p_org uuid, p_request_id uuid, p_actor uuid, p_approve boolean, p_comment text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_req public.approval_requests;
  v_q public.quotations;
  v_role public.org_role;
  v_mode public.approval_mode;
  v_left int;
  v_next_level int;
  r record;
begin
  select * into v_req from public.approval_requests where id = p_request_id and organization_id = p_org for update;
  if not found then
    raise exception 'Approval request not found' using errcode = 'P0002';
  end if;
  select * into v_q from public.quotations where id = v_req.quotation_id and organization_id = p_org for update;
  if v_req.status <> 'pending' or v_q.status <> 'pending_approval' then
    raise exception 'This approval has already been decided' using errcode = '22023';
  end if;

  select m.role into v_role from public.organization_members m where m.organization_id = p_org and m.user_id = p_actor and m.status = 'active';
  if v_role is null or private.role_rank(v_role) < private.role_rank(v_req.approver_role) then
    raise exception 'This approval needs a % or above', replace(v_req.approver_role::text, '_', ' ') using errcode = '42501';
  end if;
  if v_q.owner_id = p_actor and v_role <> 'owner' then
    raise exception 'You cannot approve your own quotation' using errcode = '42501';
  end if;

  v_mode := coalesce((v_req.rule_snapshot ->> 'mode')::public.approval_mode, 'sequential');
  if v_mode = 'sequential' and exists (
    select 1 from public.approval_requests x
    where x.quotation_id = v_q.id and x.status = 'pending' and x.level < v_req.level
  ) then
    raise exception 'Earlier approval levels must be completed first' using errcode = '22023';
  end if;

  if p_approve then
    update public.approval_requests set status = 'approved', decided_by = p_actor, decided_at = now(), comment = p_comment where id = v_req.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, v_req.id, v_q.id, 'approved', p_actor, p_comment);

    select count(*) into v_left from public.approval_requests where quotation_id = v_q.id and status = 'pending';
    if v_left = 0 then
      update public.quotations set status = 'approved', approval_state = 'approved', approved_at = now(), lock_version = lock_version + 1 where id = v_q.id;
      perform private.notify_user(p_org, v_q.owner_id, 'approval_approved', 'Approved: ' || v_q.number, 'Your quotation is approved and ready to send.', '/quotations/' || v_q.id);
      return jsonb_build_object('status', 'approved', 'approval_state', 'approved');
    end if;

    -- Notify the next level if this completed a level.
    select min(level) into v_next_level from public.approval_requests where quotation_id = v_q.id and status = 'pending';
    if v_next_level > v_req.level then
      for r in select distinct approver_role from public.approval_requests where quotation_id = v_q.id and status = 'pending' and level = v_next_level loop
        perform private.notify_role(p_org, r.approver_role, p_actor, 'approval_requested', 'Approval needed: ' || v_q.number, v_q.title, '/approvals');
      end loop;
    end if;
    update public.quotations set lock_version = lock_version + 1 where id = v_q.id;
    return jsonb_build_object('status', 'pending_approval', 'approval_state', 'pending');
  end if;

  if coalesce(btrim(p_comment), '') = '' then
    raise exception 'Please give a reason for rejecting' using errcode = '22023';
  end if;
  update public.approval_requests set status = 'rejected', decided_by = p_actor, decided_at = now(), comment = p_comment where id = v_req.id;
  insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
  values (p_org, v_req.id, v_q.id, 'rejected', p_actor, p_comment);
  for r in select id from public.approval_requests where quotation_id = v_q.id and status = 'pending' loop
    update public.approval_requests set status = 'superseded' where id = r.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, r.id, v_q.id, 'superseded', p_actor, 'Another approver rejected');
  end loop;
  update public.quotations set status = 'draft', approval_state = 'rejected', submitted_at = null, lock_version = lock_version + 1 where id = v_q.id;
  perform private.notify_user(p_org, v_q.owner_id, 'approval_rejected', 'Changes needed: ' || v_q.number, p_comment, '/quotations/' || v_q.id);
  return jsonb_build_object('status', 'draft', 'approval_state', 'rejected');
end;
$$;

-- ---------------------------------------------------------------------------
-- save_quotation, v2: keeps an approval when only text fields change
-- ---------------------------------------------------------------------------
create or replace function public.save_quotation(p_org uuid, p_actor uuid, p jsonb)
returns table (id uuid, number text, lock_version int, version int, status public.quotation_status)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_settings public.organization_settings;
  v_existing public.quotations;
  v_number text := nullif(btrim(coalesce(p ->> 'manual_number', '')), '');
  v_seq int;
  v_limit bigint;
  v_used int;
  v_period date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
  v_quote_date date := coalesce(nullif(p ->> 'quote_date', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_tries int := 0;
  v_snapshot jsonb;
  v_before jsonb;
  v_new_version boolean;
  t jsonb := p -> 'totals';
begin
  if v_id is null then
    v_limit := public.org_plan_limit(p_org, 'max_quotations_per_month');
    if v_limit is not null then
      select coalesce(u.quotations_created, 0) into v_used
      from public.subscription_usage u where u.organization_id = p_org and u.period_start = v_period;
      if coalesce(v_used, 0) + 1 > v_limit then
        raise exception 'Your plan allows % quotations a month. Upgrade your plan to create more.', v_limit
          using errcode = 'check_violation', hint = 'plan_limit:max_quotations_per_month';
      end if;
    end if;

    select * into v_settings from public.organization_settings s where s.organization_id = p_org for update;
    if not found then
      raise exception 'Organization settings are missing' using errcode = 'P0002';
    end if;
    if v_number is not null and not v_settings.allow_manual_numbering then
      raise exception 'Manual quotation numbers are turned off in settings' using errcode = '22023';
    end if;
    if v_number is not null and exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number) then
      raise exception 'Quotation number % is already used', v_number using errcode = '22023';
    end if;

    if v_number is null then
      v_seq := v_settings.next_quotation_number;
      loop
        v_number := private.format_quotation_number(v_settings.quotation_number_format, v_settings.quotation_prefix, v_quote_date, v_seq, v_settings.quotation_seq_padding);
        exit when not exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number);
        v_seq := v_seq + 1;
        v_tries := v_tries + 1;
        if v_tries > 1000 then
          raise exception 'Could not find a free quotation number' using errcode = 'P0001';
        end if;
      end loop;
      update public.organization_settings s set next_quotation_number = v_seq + 1 where s.organization_id = p_org;
    end if;

    insert into public.quotations (
      organization_id, number, title, customer_id, owner_id, quote_date, valid_until, place_of_supply_state,
      is_inter_state, prices_include_tax, discount_type, discount_value, subtotal, discount_total, charges_total,
      taxable_total, cgst_total, sgst_total, igst_total, tax_total, round_off, grand_total, cost_total,
      gross_profit, margin_percent, effective_discount_percent, terms, payment_terms, notes, internal_notes,
      duplicated_from, created_by
    ) values (
      p_org, v_number, p ->> 'title', (p ->> 'customer_id')::uuid, (p ->> 'owner_id')::uuid, v_quote_date,
      (p ->> 'valid_until')::date, nullif(p ->> 'place_of_supply_state', ''), coalesce((p ->> 'is_inter_state')::boolean, false),
      coalesce((p ->> 'prices_include_tax')::boolean, false), nullif(p ->> 'discount_type', '')::public.discount_type,
      coalesce((p ->> 'discount_value')::numeric, 0), (t ->> 'subtotal')::numeric, (t ->> 'discount_total')::numeric,
      (t ->> 'charges_total')::numeric, (t ->> 'taxable_total')::numeric, (t ->> 'cgst_total')::numeric,
      (t ->> 'sgst_total')::numeric, (t ->> 'igst_total')::numeric, (t ->> 'tax_total')::numeric,
      (t ->> 'round_off')::numeric, (t ->> 'grand_total')::numeric, (t ->> 'cost_total')::numeric,
      (t ->> 'gross_profit')::numeric, nullif(t ->> 'margin_percent', '')::numeric,
      (t ->> 'effective_discount_percent')::numeric, p ->> 'terms', p ->> 'payment_terms', p ->> 'notes',
      p ->> 'internal_notes', nullif(p ->> 'duplicated_from', '')::uuid, p_actor
    )
    returning quotations.id into v_id;

    insert into public.subscription_usage as u (organization_id, period_start, quotations_created)
    values (p_org, v_period, 1)
    on conflict (organization_id, period_start) do update set quotations_created = u.quotations_created + 1;

    perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');
  else
    select * into v_existing from public.quotations q where q.id = v_id and q.organization_id = p_org and q.deleted_at is null for update;
    if not found then
      raise exception 'Quotation not found' using errcode = 'P0002';
    end if;
    if v_existing.status in ('accepted', 'rejected', 'expired', 'cancelled') then
      raise exception 'This quotation is % and can no longer be edited. Duplicate it to make a new one.', replace(v_existing.status::text, '_', ' ')
        using errcode = '22023';
    end if;
    if v_existing.lock_version <> coalesce((p ->> 'lock_version')::int, -1) then
      raise exception 'Someone else changed this quotation while you were editing. Reload to see their changes.'
        using errcode = '22023', hint = 'conflict';
    end if;
    if v_existing.status <> 'draft' then
      v_snapshot := private.quotation_snapshot(v_id);
    end if;
    v_before := private.quotation_metrics(v_id);

    update public.quotations q set
      title = p ->> 'title',
      customer_id = (p ->> 'customer_id')::uuid,
      owner_id = (p ->> 'owner_id')::uuid,
      quote_date = v_quote_date,
      valid_until = (p ->> 'valid_until')::date,
      place_of_supply_state = nullif(p ->> 'place_of_supply_state', ''),
      is_inter_state = coalesce((p ->> 'is_inter_state')::boolean, false),
      prices_include_tax = coalesce((p ->> 'prices_include_tax')::boolean, false),
      discount_type = nullif(p ->> 'discount_type', '')::public.discount_type,
      discount_value = coalesce((p ->> 'discount_value')::numeric, 0),
      subtotal = (t ->> 'subtotal')::numeric,
      discount_total = (t ->> 'discount_total')::numeric,
      charges_total = (t ->> 'charges_total')::numeric,
      taxable_total = (t ->> 'taxable_total')::numeric,
      cgst_total = (t ->> 'cgst_total')::numeric,
      sgst_total = (t ->> 'sgst_total')::numeric,
      igst_total = (t ->> 'igst_total')::numeric,
      tax_total = (t ->> 'tax_total')::numeric,
      round_off = (t ->> 'round_off')::numeric,
      grand_total = (t ->> 'grand_total')::numeric,
      cost_total = (t ->> 'cost_total')::numeric,
      gross_profit = (t ->> 'gross_profit')::numeric,
      margin_percent = nullif(t ->> 'margin_percent', '')::numeric,
      effective_discount_percent = (t ->> 'effective_discount_percent')::numeric,
      terms = p ->> 'terms',
      payment_terms = p ->> 'payment_terms',
      notes = p ->> 'notes',
      internal_notes = p ->> 'internal_notes',
      lock_version = q.lock_version + 1
    where q.id = v_id;
    perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');

    -- A sent quotation always gets a new version. An approved or pending one
    -- only loses its approval if the numbers approvals look at changed.
    v_new_version := v_existing.status in ('sent', 'viewed')
      or (v_existing.status in ('approved', 'pending_approval') and private.quotation_metrics(v_id) is distinct from v_before);

    if v_new_version then
      insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
      values (p_org, v_id, v_existing.version, v_snapshot, coalesce(nullif(p ->> 'version_reason', ''), 'Edited after ' || replace(v_existing.status::text, '_', ' ')), p_actor)
      on conflict on constraint quotation_versions_quotation_id_version_key do nothing;
      if v_existing.approval_state in ('pending', 'approved') then
        perform private.reset_approval(p_org, v_id, p_actor, 'Quotation changed');
      end if;
      update public.quotations q set status = 'draft', version = q.version + 1 where q.id = v_id;
    end if;
  end if;

  return query select q.id, q.number, q.lock_version, q.version, q.status from public.quotations q where q.id = v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- transition_quotation, v2: sending respects approval rules; customers can act
-- ---------------------------------------------------------------------------
create or replace function public.transition_quotation(p_org uuid, p_id uuid, p_actor uuid, p_to public.quotation_status, p_reason text default null)
returns public.quotation_status
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_ok boolean;
begin
  select * into v_q from public.quotations q where q.id = p_id and q.organization_id = p_org and q.deleted_at is null for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status = p_to then
    return v_q.status;
  end if;

  v_ok := case p_to
    when 'sent' then v_q.status in ('draft', 'approved')
    when 'viewed' then v_q.status = 'sent'
    when 'accepted' then v_q.status in ('sent', 'viewed', 'approved')
    when 'rejected' then v_q.status in ('sent', 'viewed', 'approved')
    when 'expired' then v_q.status in ('sent', 'viewed', 'approved')
    when 'cancelled' then v_q.status in ('draft', 'pending_approval', 'approved', 'sent', 'viewed')
    else false
  end;
  if not v_ok then
    raise exception 'A % quotation cannot be marked as %', replace(v_q.status::text, '_', ' '), replace(p_to::text, '_', ' ')
      using errcode = '22023';
  end if;
  if p_to = 'sent' and v_q.status = 'draft' and exists (select 1 from private.matching_approval_rules(p_org, p_id)) then
    raise exception 'This quotation needs approval before it can be sent. Submit it for approval first.' using errcode = '22023';
  end if;
  if p_to = 'cancelled' and v_q.approval_state = 'pending' then
    perform private.reset_approval(p_org, p_id, p_actor, 'Quotation cancelled');
  end if;

  update public.quotations q set
    status = p_to,
    sent_at = case when p_to = 'sent' then coalesce(q.sent_at, now()) else q.sent_at end,
    first_viewed_at = case when p_to = 'viewed' then coalesce(q.first_viewed_at, now()) else q.first_viewed_at end,
    accepted_at = case when p_to = 'accepted' then now() else q.accepted_at end,
    rejected_at = case when p_to = 'rejected' then now() else q.rejected_at end,
    rejection_reason = case when p_to = 'rejected' then p_reason else q.rejection_reason end,
    cancelled_at = case when p_to = 'cancelled' then now() else q.cancelled_at end,
    lock_version = q.lock_version + 1
  where q.id = p_id;

  if p_to = 'sent' then
    insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
    values (p_org, p_id, v_q.version, private.quotation_snapshot(p_id), 'Sent to customer', p_actor)
    on conflict on constraint quotation_versions_quotation_id_version_key do nothing;
  end if;
  return p_to;
end;
$$;

-- ---------------------------------------------------------------------------
-- Customer portal
-- ---------------------------------------------------------------------------
-- Resolves a portal token. Returns nothing for unknown, revoked or expired tokens.
create or replace function public.portal_lookup(p_token_hash text)
returns table (token_id uuid, organization_id uuid, quotation_id uuid)
language sql
stable
set search_path = ''
as $$
  select t.id, t.organization_id, t.quotation_id
  from public.customer_portal_tokens t
  join public.quotations q on q.id = t.quotation_id and q.organization_id = t.organization_id
  join public.organizations o on o.id = t.organization_id
  where t.token_hash = p_token_hash
    and t.revoked_at is null
    and t.expires_at > now()
    and q.deleted_at is null
    and q.status in ('sent', 'viewed', 'accepted', 'rejected', 'expired')
    and o.status = 'active';
$$;

-- Records a customer's action through the portal.
create or replace function public.portal_respond(p_token_hash text, p_action text, p_message text, p_signer text, p_ip inet, p_user_agent text)
returns public.quotation_status
language plpgsql
set search_path = ''
as $$
declare
  v_tok record;
  v_q public.quotations;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_label text;
  v_status public.quotation_status;
begin
  select * into v_tok from public.portal_lookup(p_token_hash);
  if v_tok.token_id is null then
    raise exception 'This link is no longer valid' using errcode = 'P0002';
  end if;
  select * into v_q from public.quotations where id = v_tok.quotation_id for update;

  if p_action in ('accepted', 'rejected') then
    if v_q.status not in ('sent', 'viewed') then
      raise exception 'This quotation is already %', v_q.status using errcode = '22023';
    end if;
    if v_q.valid_until < v_today then
      raise exception 'This quotation expired on %. Please ask for an updated quotation.', to_char(v_q.valid_until, 'DD Mon YYYY') using errcode = '22023';
    end if;
    if p_action = 'accepted' and coalesce(btrim(p_signer), '') = '' then
      raise exception 'Please type your name to accept' using errcode = '22023';
    end if;
  elsif p_action in ('comment', 'change_request') then
    if coalesce(btrim(p_message), '') = '' then
      raise exception 'Please write a message' using errcode = '22023';
    end if;
  elsif p_action not in ('viewed', 'downloaded') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  insert into public.portal_responses (organization_id, quotation_id, token_id, quotation_version, action, message, signer_name, ip, user_agent)
  values (v_tok.organization_id, v_q.id, v_tok.token_id, v_q.version, p_action, left(p_message, 4000), left(p_signer, 120), p_ip, left(p_user_agent, 500));

  if p_action = 'viewed' then
    update public.customer_portal_tokens set view_count = view_count + 1, last_viewed_at = now() where id = v_tok.token_id;
    if v_q.status = 'sent' then
      perform public.transition_quotation(v_tok.organization_id, v_q.id, null, 'viewed');
      perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_viewed', 'Viewed by customer: ' || v_q.number, v_q.title, '/quotations/' || v_q.id);
    end if;
  elsif p_action in ('accepted', 'rejected') then
    perform public.transition_quotation(v_tok.organization_id, v_q.id, null, p_action::public.quotation_status, p_message);
    perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_' || p_action,
      (case when p_action = 'accepted' then 'Accepted: ' else 'Rejected: ' end) || v_q.number,
      coalesce(p_message, v_q.title), '/quotations/' || v_q.id);
  elsif p_action in ('comment', 'change_request') then
    v_label := case when p_action = 'comment' then 'New comment: ' else 'Changes requested: ' end;
    perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_' || p_action, v_label || v_q.number, p_message, '/quotations/' || v_q.id);
  end if;

  select q.status into v_status from public.quotations q where q.id = v_q.id;
  return v_status;
end;
$$;

-- Marks open quotations past their validity date as expired. Run daily.
create or replace function public.expire_quotations()
returns int
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select id, organization_id, owner_id, number from public.quotations
    where deleted_at is null and status in ('sent', 'viewed', 'approved')
      and valid_until < (now() at time zone 'Asia/Kolkata')::date
    for update skip locked
  loop
    perform public.transition_quotation(r.organization_id, r.id, null, 'expired');
    perform private.notify_user(r.organization_id, r.owner_id, 'quotation_expired', 'Expired: ' || r.number, 'The validity date has passed.', '/quotations/' || r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function private.role_rank(public.org_role) from public;
revoke all on function private.quotation_metrics(uuid) from public;
revoke all on function private.matching_approval_rules(uuid, uuid) from public;
revoke all on function private.notify_role(uuid, public.org_role, uuid, text, text, text, text) from public;
revoke all on function private.notify_user(uuid, uuid, text, text, text, text) from public;
revoke all on function private.reset_approval(uuid, uuid, uuid, text) from public;
revoke all on function public.request_approval(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.decide_approval(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.portal_lookup(text) from public, anon, authenticated;
revoke all on function public.portal_respond(text, text, text, text, inet, text) from public, anon, authenticated;
revoke all on function public.expire_quotations() from public, anon, authenticated;
revoke all on function public.save_quotation(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) from public, anon, authenticated;

grant execute on function private.role_rank(public.org_role) to service_role;
grant execute on function private.quotation_metrics(uuid) to service_role;
grant execute on function private.matching_approval_rules(uuid, uuid) to service_role;
grant execute on function private.notify_role(uuid, public.org_role, uuid, text, text, text, text) to service_role;
grant execute on function private.notify_user(uuid, uuid, text, text, text, text) to service_role;
grant execute on function private.reset_approval(uuid, uuid, uuid, text) to service_role;
grant execute on function public.request_approval(uuid, uuid, uuid) to service_role;
grant execute on function public.decide_approval(uuid, uuid, uuid, boolean, text) to service_role;
grant execute on function public.portal_lookup(text) to service_role;
grant execute on function public.portal_respond(text, text, text, text, inet, text) to service_role;
grant execute on function public.expire_quotations() to service_role;
grant execute on function public.save_quotation(uuid, uuid, jsonb) to service_role;
grant execute on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) to service_role;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261212000100_payments_reports.sql =====
-- Phase 6: payments (manual and Razorpay payment links), receipts and reports.
-- All writes run through service-role-only functions, called by the server
-- after it has checked the caller's role. Amounts are always checked here
-- against the quotation, never trusted from the browser.

alter table public.organization_settings
  add column receipt_prefix text not null default 'RCPT' check (receipt_prefix ~ '^[A-Za-z0-9/-]{0,12}$'),
  add column next_receipt_number int not null default 1 check (next_receipt_number > 0);

alter table public.payments
  add column razorpay_payment_link_url text check (razorpay_payment_link_url is null or razorpay_payment_link_url ~ '^https://');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Captured amount against a quotation.
create or replace function private.quotation_paid(p_org uuid, p_quotation uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from public.payments
  where organization_id = p_org and quotation_id = p_quotation and status = 'captured';
$$;

-- Pending Razorpay links still open against a quotation (they reserve the amount).
create or replace function private.quotation_pending_links(p_org uuid, p_quotation uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from public.payments
  where organization_id = p_org and quotation_id = p_quotation and status = 'pending';
$$;

-- Next receipt number, e.g. RCPT/2026-27/0001. Locks the settings row.
create or replace function private.next_receipt_number(p_org uuid, p_date date)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_prefix text;
  v_seq int;
  v_start int := case when extract(month from p_date) >= 4 then extract(year from p_date)::int else extract(year from p_date)::int - 1 end;
begin
  update public.organization_settings
     set next_receipt_number = next_receipt_number + 1
   where organization_id = p_org
  returning receipt_prefix, next_receipt_number - 1 into v_prefix, v_seq;
  if v_seq is null then
    raise exception 'Organization settings missing' using errcode = 'P0002';
  end if;
  return concat_ws('/', nullif(v_prefix, ''), v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0'), lpad(v_seq::text, 4, '0'));
end;
$$;

-- Locks a quotation that can take payments and returns it.
create or replace function private.lock_payable_quotation(p_org uuid, p_quotation uuid)
returns public.quotations
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
begin
  select * into v_q from public.quotations
   where organization_id = p_org and id = p_quotation and deleted_at is null
   for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status not in ('approved', 'sent', 'viewed', 'accepted') then
    raise exception 'Payments can only be recorded against approved, sent or accepted quotations' using errcode = '22023', hint = 'status';
  end if;
  return v_q;
end;
$$;

-- ---------------------------------------------------------------------------
-- Manual payment
-- ---------------------------------------------------------------------------
-- p: { quotation_id, amount, paid_at (date), mode, reference, notes }
create or replace function public.record_payment(p_org uuid, p_actor uuid, p jsonb)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_amount numeric(14,2);
  v_balance numeric;
  v_mode public.payment_mode := (p->>'mode')::public.payment_mode;
  v_paid date := coalesce((p->>'paid_at')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_row public.payments;
begin
  v_q := private.lock_payable_quotation(p_org, (p->>'quotation_id')::uuid);
  v_amount := round((p->>'amount')::numeric, 2);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Amount must be more than zero' using errcode = '22023', hint = 'amount';
  end if;
  if v_mode = 'razorpay' then
    raise exception 'Razorpay payments are recorded automatically' using errcode = '22023', hint = 'mode';
  end if;
  if v_paid > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Payment date cannot be in the future' using errcode = '22023', hint = 'paid_at';
  end if;
  v_balance := v_q.grand_total - private.quotation_paid(p_org, v_q.id);
  if v_amount > v_balance then
    raise exception 'Amount is more than the balance due (%)', to_char(v_balance, 'FM99999999990.00') using errcode = '22023', hint = 'amount';
  end if;

  insert into public.payments (organization_id, quotation_id, customer_id, amount, paid_at, mode, reference, notes, status, is_advance, receipt_number, recorded_by)
  values (p_org, v_q.id, v_q.customer_id, v_amount, (v_paid::text || ' 12:00:00+05:30')::timestamptz, v_mode,
          nullif(btrim(p->>'reference'), ''), nullif(btrim(p->>'notes'), ''), 'captured', v_q.status <> 'accepted',
          private.next_receipt_number(p_org, v_paid), p_actor)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.void_payment(p_org uuid, p_actor uuid, p_id uuid, p_reason text)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'Give a reason for voiding the payment' using errcode = '22023', hint = 'reason';
  end if;
  select * into v_row from public.payments where organization_id = p_org and id = p_id for update;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'pending' and v_row.mode = 'razorpay' then
    -- An unpaid payment link: cancelling it releases the amount.
    update public.payments set status = 'void', voided_at = now(), void_reason = btrim(p_reason) where id = p_id returning * into v_row;
    return v_row;
  end if;
  if v_row.status <> 'captured' then
    raise exception 'Only received payments can be voided' using errcode = '22023';
  end if;
  if v_row.mode = 'razorpay' then
    raise exception 'Online payments must be refunded in Razorpay' using errcode = '22023';
  end if;
  update public.payments set status = 'void', voided_at = now(), void_reason = btrim(p_reason)
   where id = p_id returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Razorpay payment links
-- ---------------------------------------------------------------------------

-- Checks the amount a new payment link may ask for. Returns the quotation.
create or replace function public.check_link_amount(p_org uuid, p_quotation uuid, p_amount numeric)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_open numeric;
begin
  v_q := private.lock_payable_quotation(p_org, p_quotation);
  v_open := v_q.grand_total - private.quotation_paid(p_org, p_quotation) - private.quotation_pending_links(p_org, p_quotation);
  if p_amount is null or round(p_amount, 2) <= 0 then
    raise exception 'Amount must be more than zero' using errcode = '22023', hint = 'amount';
  end if;
  if round(p_amount, 2) > v_open then
    raise exception 'Amount is more than the balance due after open links (%)', to_char(greatest(v_open, 0), 'FM99999999990.00') using errcode = '22023', hint = 'amount';
  end if;
  return jsonb_build_object('number', v_q.number, 'customer_id', v_q.customer_id, 'balance', v_open);
end;
$$;

-- Saves a payment link created at Razorpay as a pending payment.
create or replace function public.add_payment_link(p_org uuid, p_actor uuid, p_quotation uuid, p_amount numeric, p_link_id text, p_url text)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
  v_check jsonb;
begin
  v_check := public.check_link_amount(p_org, p_quotation, p_amount);
  insert into public.payments (organization_id, quotation_id, customer_id, amount, mode, status, razorpay_payment_link_id, razorpay_payment_link_url, recorded_by, notes)
  values (p_org, p_quotation, (v_check->>'customer_id')::uuid, round(p_amount, 2), 'razorpay', 'pending', p_link_id, p_url, p_actor, 'Razorpay payment link')
  returning * into v_row;
  return v_row;
end;
$$;

-- Called by the verified Razorpay webhook. Idempotent: a repeat returns the row unchanged.
create or replace function public.capture_link_payment(p_link_id text, p_payment_id text, p_amount_paise bigint, p_paid_at timestamptz)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
  v_q public.quotations;
begin
  select * into v_row from public.payments where razorpay_payment_link_id = p_link_id for update;
  if not found then
    raise exception 'Unknown payment link %', p_link_id using errcode = 'P0002';
  end if;
  if v_row.status = 'captured' then
    return v_row;
  end if;
  if round(v_row.amount * 100)::bigint <> p_amount_paise then
    raise exception 'Paid amount % paise does not match link amount', p_amount_paise using errcode = '22023';
  end if;
  select * into v_q from public.quotations where organization_id = v_row.organization_id and id = v_row.quotation_id;
  update public.payments
     set status = 'captured',
         razorpay_payment_id = p_payment_id,
         paid_at = coalesce(p_paid_at, now()),
         is_advance = v_q.status <> 'accepted',
         receipt_number = private.next_receipt_number(v_row.organization_id, (coalesce(p_paid_at, now()) at time zone 'Asia/Kolkata')::date),
         voided_at = null, void_reason = null
   where id = v_row.id
  returning * into v_row;
  perform private.notify_user(v_row.organization_id, v_q.owner_id, 'payment_received',
    'Payment received: ' || v_q.number,
    'Rs ' || to_char(v_row.amount, 'FM99,99,99,99,990.00') || ' paid online through Razorpay.',
    '/quotations/' || v_q.id);
  return v_row;
end;
$$;

-- Marks a link as failed or expired (Razorpay payment_link.expired / cancelled).
create or replace function public.close_payment_link(p_link_id text, p_status text)
returns void
language sql
set search_path = ''
as $$
  update public.payments set status = 'failed', void_reason = p_status
   where razorpay_payment_link_id = p_link_id and status = 'pending';
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
-- One call returns every report section for a date range. p_owner limits to one
-- salesperson (the server forces it for sales executives).
create or replace function public.sales_report(p_org uuid, p_from date, p_to date, p_owner uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
with q as (
  select qq.*, (qq.accepted_at at time zone 'Asia/Kolkata')::date as accepted_on,
         coalesce((select sum(p.amount) from public.payments p where p.organization_id = qq.organization_id and p.quotation_id = qq.id and p.status = 'captured'), 0) as paid
  from public.quotations qq
  where qq.organization_id = p_org and qq.deleted_at is null and (p_owner is null or qq.owner_id = p_owner)
),
created as (select * from q where quote_date between p_from and p_to),
won as (select * from q where status = 'accepted' and accepted_on between p_from and p_to),
pay as (
  select p.* from public.payments p
  join q on q.id = p.quotation_id
  where p.organization_id = p_org and p.status = 'captured'
    and (p.paid_at at time zone 'Asia/Kolkata')::date between p_from and p_to
),
months as (
  select to_char(m, 'YYYY-MM') as month
  from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
),
members as (
  select m.user_id, coalesce(nullif(pr.full_name, ''), pr.email, 'Former member') as name
  from public.organization_members m
  left join public.profiles pr on pr.id = m.user_id
  where m.organization_id = p_org
)
select jsonb_build_object(
  'summary', (select jsonb_build_object(
      'created_count', (select count(*) from created),
      'created_value', (select coalesce(sum(grand_total), 0) from created),
      'accepted_count', (select count(*) from won),
      'accepted_value', (select coalesce(sum(grand_total), 0) from won),
      'gross_profit', (select coalesce(sum(gross_profit), 0) from won),
      'cost_total', (select coalesce(sum(cost_total), 0) from won),
      'taxable_value', (select coalesce(sum(taxable_total), 0) from won),
      'cohort_accepted', (select count(*) from created where status = 'accepted'),
      'cohort_rejected', (select count(*) from created where status = 'rejected'),
      'cohort_expired', (select count(*) from created where status = 'expired'),
      'cohort_open', (select count(*) from created where status in ('draft', 'pending_approval', 'approved', 'sent', 'viewed')),
      'discount_total', (select coalesce(sum(discount_total), 0) from created),
      'subtotal', (select coalesce(sum(subtotal), 0) from created),
      'collected', (select coalesce(sum(amount), 0) from pay),
      'outstanding', (select coalesce(sum(grand_total - paid), 0) from q where status = 'accepted' and grand_total > paid)
  )),
  'monthly', (select coalesce(jsonb_agg(jsonb_build_object(
      'month', mo.month,
      'created_count', (select count(*) from created c where to_char(c.quote_date, 'YYYY-MM') = mo.month),
      'created_value', (select coalesce(sum(grand_total), 0) from created c where to_char(c.quote_date, 'YYYY-MM') = mo.month),
      'accepted_value', (select coalesce(sum(grand_total), 0) from won w where to_char(w.accepted_on, 'YYYY-MM') = mo.month),
      'collected', (select coalesce(sum(amount), 0) from pay p where to_char(p.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM') = mo.month)
    ) order by mo.month), '[]'::jsonb) from months mo),
  'by_customer', (select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', c.id, 'name', coalesce(nullif(c.company_name, ''), c.name), 'count', count(*), 'value', sum(w.grand_total), 'paid', sum(w.paid), 'profit', sum(w.gross_profit)) as x
      from won w join public.customers c on c.organization_id = w.organization_id and c.id = w.customer_id
      group by c.id order by sum(w.grand_total) desc limit 25) s),
  'by_product', (select coalesce(jsonb_agg(x order by (x->>'revenue')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', i.product_id, 'name', coalesce(pr.name, min(i.name)), 'quantity', sum(i.quantity), 'revenue', sum(i.taxable_amount), 'cost', sum(i.cost_price * i.quantity), 'profit', sum(i.taxable_amount - i.cost_price * i.quantity)) as x
      from won w join public.quotation_items i on i.organization_id = w.organization_id and i.quotation_id = w.id and not i.is_optional
      left join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
      group by i.product_id, pr.name, case when i.product_id is null then i.name end
      order by sum(i.taxable_amount) desc limit 25) s),
  'by_owner', (select coalesce(jsonb_agg(x order by (x->>'accepted_value')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', m.user_id, 'name', m.name,
        'created_count', (select count(*) from created c where c.owner_id = m.user_id),
        'created_value', (select coalesce(sum(grand_total), 0) from created c where c.owner_id = m.user_id),
        'accepted_count', (select count(*) from won w where w.owner_id = m.user_id),
        'accepted_value', (select coalesce(sum(grand_total), 0) from won w where w.owner_id = m.user_id),
        'cohort_accepted', (select count(*) from created c where c.owner_id = m.user_id and c.status = 'accepted'),
        'cohort_closed', (select count(*) from created c where c.owner_id = m.user_id and c.status in ('accepted', 'rejected', 'expired')),
        'avg_discount', (select coalesce(round(sum(discount_total) * 100 / nullif(sum(subtotal), 0), 2), 0) from created c where c.owner_id = m.user_id),
        'profit', (select coalesce(sum(gross_profit), 0) from won w where w.owner_id = m.user_id)) as x
      from members m
      where exists (select 1 from created c where c.owner_id = m.user_id) or exists (select 1 from won w where w.owner_id = m.user_id)) s),
  'discount_bands', (select coalesce(jsonb_agg(jsonb_build_object('band', b.label, 'count', b.n, 'value', b.v) order by b.ord), '[]'::jsonb) from (
      select bands.ord, bands.label, count(c.id) as n, coalesce(sum(c.grand_total), 0) as v
      from (values (1, 'No discount', -1::numeric, 0::numeric), (2, 'Up to 5%', 0, 5), (3, '5 to 10%', 5, 10), (4, '10 to 20%', 10, 20), (5, 'Over 20%', 20, 1000)) as bands(ord, label, lo, hi)
      left join created c on c.effective_discount_percent > bands.lo and c.effective_discount_percent <= bands.hi
      group by bands.ord, bands.label) b),
  'pending', (select coalesce(jsonb_agg(x order by x->>'valid_until'), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'status', q.status, 'grand_total', q.grand_total, 'valid_until', q.valid_until, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status in ('pending_approval', 'approved', 'sent', 'viewed')
      order by q.valid_until limit 100) s),
  'expired', (select coalesce(jsonb_agg(x order by x->>'valid_until' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'grand_total', q.grand_total, 'valid_until', q.valid_until, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status = 'expired' and q.valid_until between p_from - 1 and p_to
      order by q.valid_until desc limit 100) s),
  'outstanding', (select coalesce(jsonb_agg(x order by (x->>'balance')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'customer_id', c.id, 'grand_total', q.grand_total, 'paid', q.paid, 'balance', q.grand_total - q.paid, 'accepted_on', q.accepted_on, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status = 'accepted' and q.grand_total > q.paid
      order by q.grand_total - q.paid desc limit 200) s)
);
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function private.quotation_paid(uuid, uuid) from public;
revoke all on function private.quotation_pending_links(uuid, uuid) from public;
revoke all on function private.next_receipt_number(uuid, date) from public;
revoke all on function private.lock_payable_quotation(uuid, uuid) from public;
revoke all on function public.record_payment(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.void_payment(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.check_link_amount(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.add_payment_link(uuid, uuid, uuid, numeric, text, text) from public, anon, authenticated;
revoke all on function public.capture_link_payment(text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.close_payment_link(text, text) from public, anon, authenticated;
revoke all on function public.sales_report(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function private.quotation_paid(uuid, uuid) to service_role;
grant execute on function private.quotation_pending_links(uuid, uuid) to service_role;
grant execute on function private.next_receipt_number(uuid, date) to service_role;
grant execute on function private.lock_payable_quotation(uuid, uuid) to service_role;
grant execute on function public.record_payment(uuid, uuid, jsonb) to service_role;
grant execute on function public.void_payment(uuid, uuid, uuid, text) to service_role;
grant execute on function public.check_link_amount(uuid, uuid, numeric) to service_role;
grant execute on function public.add_payment_link(uuid, uuid, uuid, numeric, text, text) to service_role;
grant execute on function public.capture_link_payment(text, text, bigint, timestamptz) to service_role;
grant execute on function public.close_payment_link(text, text) to service_role;
grant execute on function public.sales_report(uuid, date, date, uuid) to service_role;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261212000200_billing_admin.sql =====
-- Phase 7: subscription billing (Razorpay Subscriptions, behind config),
-- plan usage, and helpers for the super admin panel.

alter table public.organization_subscriptions
  add column pending_plan_id uuid references public.subscription_plans(id),
  add column pending_billing_cycle public.billing_cycle,
  add column razorpay_subscription_url text check (razorpay_subscription_url is null or razorpay_subscription_url ~ '^https://');

-- ---------------------------------------------------------------------------
-- Usage against plan limits
-- ---------------------------------------------------------------------------
create or replace function public.org_usage(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'users', (select count(*) from public.organization_members m where m.organization_id = p_org and m.status = 'active')
           + (select count(*) from public.invitations i where i.organization_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()),
    'quotations_this_month', coalesce((select u.quotations_created from public.subscription_usage u
        where u.organization_id = p_org and u.period_start = date_trunc('month', now() at time zone 'Asia/Kolkata')::date), 0),
    'products', (select count(*) from public.products p where p.organization_id = p_org and p.deleted_at is null),
    'storage_mb', round(coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
        where o.bucket_id in ('org-assets', 'documents') and (storage.foldername(o.name))[1] = p_org::text), 0) / 1048576.0, 1)
  )
  where public.is_org_member(p_org) or public.is_platform_admin() or coalesce(auth.role(), '') = 'service_role';
$$;
revoke all on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated, service_role;

-- Checks that an organization's current usage fits a plan before switching to it.
create or replace function private.assert_fits_plan(p_org uuid, p_plan public.subscription_plans)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_usage jsonb := public.org_usage(p_org);
  v_key text;
  v_used numeric;
begin
  foreach v_key in array array['max_users:users:users', 'max_products:products:products'] loop
    if jsonb_typeof(p_plan.limits -> split_part(v_key, ':', 1)) = 'number' then
      v_used := (v_usage ->> split_part(v_key, ':', 2))::numeric;
      if v_used > (p_plan.limits ->> split_part(v_key, ':', 1))::numeric then
        raise exception 'You have % %, but the % plan allows %. Remove some first.', v_used, split_part(v_key, ':', 3), p_plan.name, p_plan.limits ->> split_part(v_key, ':', 1)
          using errcode = '22023', hint = 'plan_limit:' || split_part(v_key, ':', 1);
      end if;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Choosing a plan
-- ---------------------------------------------------------------------------
-- Free plans (price 0 for the chosen cycle) switch at once.
create or replace function public.choose_free_plan(p_org uuid, p_actor uuid, p_plan uuid, p_cycle public.billing_cycle)
returns public.organization_subscriptions
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.subscription_plans;
  v_row public.organization_subscriptions;
begin
  select * into v_plan from public.subscription_plans where id = p_plan and is_public and archived_at is null;
  if not found then
    raise exception 'Plan not available' using errcode = 'P0002';
  end if;
  if (case when p_cycle = 'yearly' then v_plan.price_yearly else v_plan.price_monthly end) > 0 then
    raise exception 'This plan needs a payment' using errcode = '22023';
  end if;
  perform private.assert_fits_plan(p_org, v_plan);
  update public.organization_subscriptions
     set plan_id = v_plan.id, billing_cycle = p_cycle, status = 'active', trial_ends_at = null,
         current_period_start = now(), current_period_end = null, cancel_at_period_end = false,
         pending_plan_id = null, pending_billing_cycle = null, razorpay_subscription_id = null, razorpay_subscription_url = null
   where organization_id = p_org
  returning * into v_row;
  if not found then
    raise exception 'Subscription not found' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- Paid plans: the server created a Razorpay subscription; remember it until Razorpay confirms payment.
create or replace function public.start_paid_plan(p_org uuid, p_plan uuid, p_cycle public.billing_cycle, p_subscription_id text, p_url text)
returns public.organization_subscriptions
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.subscription_plans;
  v_row public.organization_subscriptions;
begin
  select * into v_plan from public.subscription_plans where id = p_plan and is_public and archived_at is null;
  if not found then
    raise exception 'Plan not available' using errcode = 'P0002';
  end if;
  perform private.assert_fits_plan(p_org, v_plan);
  update public.organization_subscriptions
     set pending_plan_id = v_plan.id, pending_billing_cycle = p_cycle,
         razorpay_subscription_id = p_subscription_id, razorpay_subscription_url = p_url
   where organization_id = p_org
  returning * into v_row;
  return v_row;
end;
$$;

-- Applies a verified Razorpay subscription webhook. Returns the organization id, or null if unknown.
create or replace function public.apply_subscription_event(p_subscription_id text, p_event text, p_period_start timestamptz, p_period_end timestamptz)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_row public.organization_subscriptions;
  v_plan_name text;
begin
  select * into v_row from public.organization_subscriptions where razorpay_subscription_id = p_subscription_id for update;
  if not found then
    return null;
  end if;
  case p_event
    when 'subscription.activated', 'subscription.charged', 'subscription.resumed' then
      update public.organization_subscriptions
         set plan_id = coalesce(pending_plan_id, plan_id), billing_cycle = coalesce(pending_billing_cycle, billing_cycle),
             pending_plan_id = null, pending_billing_cycle = null,
             status = 'active', trial_ends_at = null,
             current_period_start = coalesce(p_period_start, current_period_start),
             current_period_end = coalesce(p_period_end, current_period_end)
       where id = v_row.id;
    when 'subscription.pending', 'subscription.halted' then
      update public.organization_subscriptions set status = 'past_due' where id = v_row.id and status = 'active';
    when 'subscription.cancelled' then
      update public.organization_subscriptions set status = 'cancelled', cancel_at_period_end = false where id = v_row.id;
    when 'subscription.completed' then
      update public.organization_subscriptions set status = 'expired' where id = v_row.id;
    else
      return v_row.organization_id;
  end case;
  select p.name into v_plan_name from public.organization_subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.id = v_row.id;
  perform private.notify_role(v_row.organization_id, 'owner', null, 'billing',
    case p_event
      when 'subscription.activated' then 'Subscription active: ' || v_plan_name
      when 'subscription.charged' then 'Subscription renewed: ' || v_plan_name
      when 'subscription.resumed' then 'Subscription resumed: ' || v_plan_name
      when 'subscription.cancelled' then 'Subscription cancelled'
      when 'subscription.completed' then 'Subscription ended'
      else 'Payment problem with your subscription' end,
    case when p_event in ('subscription.pending', 'subscription.halted') then 'Razorpay could not charge your payment method. Update it to keep your plan.' else null end,
    '/settings/billing');
  return v_row.organization_id;
end;
$$;

-- Trials that ended without a paid plan move to "expired" (features off until a plan is chosen).
create or replace function public.expire_trials()
returns int
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    update public.organization_subscriptions
       set status = 'expired'
     where status = 'trialing' and trial_ends_at is not null and trial_ends_at <= now()
    returning organization_id
  loop
    perform private.notify_role(r.organization_id, 'owner', null, 'billing', 'Your free trial has ended',
      'Choose a plan to keep using approvals, the customer portal and other features.', '/settings/billing');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform statistics for the super admin panel
-- ---------------------------------------------------------------------------
create or replace function public.platform_stats()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'organizations', (select count(*) from public.organizations where deleted_at is null),
    'organizations_30d', (select count(*) from public.organizations where deleted_at is null and created_at > now() - interval '30 days'),
    'suspended', (select count(*) from public.organizations where deleted_at is null and status = 'suspended'),
    'users', (select count(*) from public.profiles),
    'users_30d', (select count(*) from public.profiles where created_at > now() - interval '30 days'),
    'quotations', (select count(*) from public.quotations where deleted_at is null),
    'quotations_30d', (select count(*) from public.quotations where deleted_at is null and created_at > now() - interval '30 days'),
    'payments_value_30d', (select coalesce(sum(amount), 0) from public.payments where status = 'captured' and paid_at > now() - interval '30 days'),
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.organization_subscriptions group by status) s),
    'by_plan', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'count', (select count(*) from public.organization_subscriptions s where s.plan_id = p.id and s.status in ('trialing', 'active', 'past_due'))) order by p.sort_order), '[]'::jsonb) from public.subscription_plans p where p.archived_at is null),
    'mrr', (select coalesce(sum(case when s.billing_cycle = 'yearly' then p.price_yearly / 12 else p.price_monthly end), 0)
            from public.organization_subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.status in ('active', 'past_due')),
    'webhook_errors_7d', (select count(*) from public.webhook_events where error is not null and processed_at is null and created_at > now() - interval '7 days'),
    'webhooks_7d', (select count(*) from public.webhook_events where created_at > now() - interval '7 days')
  );
$$;

revoke all on function private.assert_fits_plan(uuid, public.subscription_plans) from public;
revoke all on function public.choose_free_plan(uuid, uuid, uuid, public.billing_cycle) from public, anon, authenticated;
revoke all on function public.start_paid_plan(uuid, uuid, public.billing_cycle, text, text) from public, anon, authenticated;
revoke all on function public.apply_subscription_event(text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.expire_trials() from public, anon, authenticated;
revoke all on function public.platform_stats() from public, anon, authenticated;
grant execute on function private.assert_fits_plan(uuid, public.subscription_plans) to service_role;
grant execute on function public.choose_free_plan(uuid, uuid, uuid, public.billing_cycle) to service_role;
grant execute on function public.start_paid_plan(uuid, uuid, public.billing_cycle, text, text) to service_role;
grant execute on function public.apply_subscription_event(text, text, timestamptz, timestamptz) to service_role;
grant execute on function public.expire_trials() to service_role;
grant execute on function public.platform_stats() to service_role;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261213000100_service_role_grants.sql =====
-- Supabase stopped granting table privileges on new public tables by default
-- (new projects from May 2026, all projects from 30 Oct 2026). Our earlier
-- migrations granted anon/authenticated explicitly, but relied on the old
-- default for service_role, so every server-side write through the secret key
-- (saving quotations, payments, the customer portal, webhooks, the daily job
-- and the admin panel) failed with "permission denied".
--
-- service_role is only used on the server, after our own permission checks,
-- and already bypasses RLS, so it gets full access to the public schema.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;

-- Tables and sequences created by later migrations get the same grants.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select, update on sequences to service_role;

-- ===== supabase/migrations/20261213000200_plan_prices_and_access.sql =====
-- Plan prices and "pay to keep using Quotexa".
--
-- 1. Real prices for the three plans (yearly = 10 months, so 2 months free).
--    Prices include GST, if any. They can still be changed in /admin/plans;
--    the matching Razorpay plans are created automatically at checkout.
-- 2. Once a trial ends, or a paid plan is cancelled or stops being paid,
--    the business can still sign in and see everything, but cannot create
--    new quotations or send quotations until it picks a plan.
-- 3. A subscription that Razorpay halts (all payment retries failed) pauses
--    the plan instead of staying "payment due" for ever.

update public.subscription_plans set price_monthly = 499,  price_yearly = 4990,  trial_days = 0  where code = 'starter';
update public.subscription_plans set price_monthly = 1499, price_yearly = 14990, trial_days = 14 where code = 'professional';
update public.subscription_plans set price_monthly = 3999, price_yearly = 39990, trial_days = 14 where code = 'business';

-- True while the organization may create and send quotations:
-- a running trial, a paid plan, or a paid plan whose latest payment is being retried.
create or replace function public.org_subscription_live(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.status in ('active', 'past_due')
        or (s.status = 'trialing' and (s.trial_ends_at is null or s.trial_ends_at > now()))
    from public.organization_subscriptions s
    where s.organization_id = p_org
  ), false);
$$;
revoke all on function public.org_subscription_live(uuid) from public, anon;
grant execute on function public.org_subscription_live(uuid) to authenticated, service_role;

create or replace function private.require_live_subscription()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not (new.status = 'sent' and old.status is distinct from 'sent') then
    return new;
  end if;
  if not public.org_subscription_live(new.organization_id) then
    raise exception 'Your free trial or plan has ended. Choose a plan in Settings > Plan and billing to keep creating and sending quotations.'
      using errcode = 'check_violation', hint = 'plan_limit:inactive';
  end if;
  return new;
end;
$$;
revoke all on function private.require_live_subscription() from public, anon, authenticated;

create trigger quotations_require_live_subscription
  before insert or update of status on public.quotations
  for each row execute function private.require_live_subscription();

-- Applies a verified Razorpay subscription webhook. Returns the organization id, or null if unknown.
create or replace function public.apply_subscription_event(p_subscription_id text, p_event text, p_period_start timestamptz, p_period_end timestamptz)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_row public.organization_subscriptions;
  v_plan_name text;
begin
  select * into v_row from public.organization_subscriptions where razorpay_subscription_id = p_subscription_id for update;
  if not found then
    return null;
  end if;
  case p_event
    when 'subscription.activated', 'subscription.charged', 'subscription.resumed' then
      update public.organization_subscriptions
         set plan_id = coalesce(pending_plan_id, plan_id), billing_cycle = coalesce(pending_billing_cycle, billing_cycle),
             pending_plan_id = null, pending_billing_cycle = null,
             status = 'active', trial_ends_at = null,
             current_period_start = coalesce(p_period_start, current_period_start),
             current_period_end = coalesce(p_period_end, current_period_end)
       where id = v_row.id;
    when 'subscription.pending' then
      update public.organization_subscriptions set status = 'past_due' where id = v_row.id and status = 'active';
    when 'subscription.halted' then
      -- Razorpay gave up retrying. Pause the plan; paying again sends subscription.resumed.
      update public.organization_subscriptions set status = 'expired' where id = v_row.id and status in ('active', 'past_due');
    when 'subscription.cancelled' then
      update public.organization_subscriptions set status = 'cancelled', cancel_at_period_end = false where id = v_row.id;
    when 'subscription.completed' then
      update public.organization_subscriptions set status = 'expired' where id = v_row.id;
    else
      return v_row.organization_id;
  end case;
  select p.name into v_plan_name from public.organization_subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.id = v_row.id;
  perform private.notify_role(v_row.organization_id, 'owner', null, 'billing',
    case p_event
      when 'subscription.activated' then 'Subscription active: ' || v_plan_name
      when 'subscription.charged' then 'Subscription renewed: ' || v_plan_name
      when 'subscription.resumed' then 'Subscription resumed: ' || v_plan_name
      when 'subscription.cancelled' then 'Subscription cancelled'
      when 'subscription.completed' then 'Subscription ended'
      else 'Payment problem with your subscription' end,
    case p_event
      when 'subscription.pending' then 'Razorpay could not charge your payment method. Update it to keep your plan.'
      when 'subscription.halted' then 'Razorpay could not charge your payment method, so creating and sending quotations is paused. Pay from the Razorpay link or choose a plan again.'
      else null end,
    '/settings/billing');
  return v_row.organization_id;
end;
$$;

notify pgrst, 'reload schema';

-- ===== supabase/migrations/20261213000300_founder_platform_admin.sql =====
-- Makes the founder's Quotexa login a platform admin, so /admin opens for it.
-- Does nothing if that account does not exist yet or is already an admin.
insert into public.platform_admins (user_id, note)
select id, 'founder' from auth.users where lower(email) = 'rahulpareek535@gmail.com'
on conflict (user_id) do nothing;

-- ===== supabase/migrations/20261214000100_whatsapp.sql =====
-- Phase 8: WhatsApp Cloud API sending.
--
-- Quotexa sends approved WhatsApp templates (quotation link, payment link,
-- reminder) from one Quotexa WhatsApp Business number. Every message is
-- recorded here so Meta's delivery updates (sent, delivered, read, failed)
-- and customer replies can be matched back to the quotation and the person
-- who sent it.

create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_id uuid references public.quotations(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  sent_by uuid references auth.users(id) on delete set null,
  to_phone text not null check (to_phone ~ '^[0-9]{8,15}$'),
  template text not null check (char_length(template) between 1 and 80),
  wa_message_id text unique check (char_length(wa_message_id) <= 200),
  status text not null default 'accepted' check (status in ('accepted', 'sent', 'delivered', 'read', 'failed')),
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index whatsapp_messages_quotation_idx on public.whatsapp_messages (organization_id, quotation_id, created_at desc);
create index whatsapp_messages_phone_idx on public.whatsapp_messages (to_phone, created_at desc);
create trigger set_updated_at before update on public.whatsapp_messages
  for each row execute function private.set_updated_at();

-- Server only: the app reads and writes this table after its own permission checks.
revoke all on public.whatsapp_messages from anon, authenticated;
alter table public.whatsapp_messages enable row level security;
grant select, insert, update, delete on public.whatsapp_messages to service_role;

-- Counts a WhatsApp message against the plan's monthly allowance, in one step
-- so two sends at the same moment can't both slip past the limit.
-- Returns the new count, or raises a plan_limit error.
create or replace function public.use_whatsapp_quota(p_org uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
  v_limit bigint := public.org_plan_limit(p_org, 'max_whatsapp_per_month');
  v_used int;
begin
  if not public.org_subscription_live(p_org) then
    raise exception 'Your plan has ended. Choose a plan to send quotations again.'
      using errcode = 'check_violation', hint = 'plan_limit:subscription';
  end if;
  if not public.org_has_feature(p_org, 'whatsapp') then
    raise exception 'Sending on WhatsApp from Quotexa is part of the Professional plan.'
      using errcode = 'check_violation', hint = 'plan_limit:whatsapp';
  end if;
  insert into public.subscription_usage as u (organization_id, period_start, whatsapp_sent)
  values (p_org, v_period, 1)
  on conflict (organization_id, period_start) do update set whatsapp_sent = u.whatsapp_sent + 1
  returning u.whatsapp_sent into v_used;
  if v_limit is not null and v_used > v_limit then
    raise exception 'Your plan includes % WhatsApp messages a month. Upgrade your plan or share the link yourself.', v_limit
      using errcode = 'check_violation', hint = 'plan_limit:max_whatsapp_per_month';
  end if;
  return v_used;
end;
$$;
revoke all on function public.use_whatsapp_quota(uuid) from public, anon, authenticated;
grant execute on function public.use_whatsapp_quota(uuid) to service_role;

-- Gives back a message that Meta refused at once (nothing was sent).
create or replace function public.refund_whatsapp_quota(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.subscription_usage u set whatsapp_sent = greatest(u.whatsapp_sent - 1, 0)
  where u.organization_id = p_org and u.period_start = date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
$$;
revoke all on function public.refund_whatsapp_quota(uuid) from public, anon, authenticated;
grant execute on function public.refund_whatsapp_quota(uuid) to service_role;

-- Usage now includes WhatsApp messages this month.
create or replace function public.org_usage(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'users', (select count(*) from public.organization_members m where m.organization_id = p_org and m.status = 'active')
           + (select count(*) from public.invitations i where i.organization_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()),
    'quotations_this_month', coalesce((select u.quotations_created from public.subscription_usage u
        where u.organization_id = p_org and u.period_start = date_trunc('month', now() at time zone 'Asia/Kolkata')::date), 0),
    'whatsapp_this_month', coalesce((select u.whatsapp_sent from public.subscription_usage u
        where u.organization_id = p_org and u.period_start = date_trunc('month', now() at time zone 'Asia/Kolkata')::date), 0),
    'products', (select count(*) from public.products p where p.organization_id = p_org and p.deleted_at is null),
    'storage_mb', round(coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
        where o.bucket_id in ('org-assets', 'documents') and (storage.foldername(o.name))[1] = p_org::text), 0) / 1048576.0, 1)
  )
  where public.is_org_member(p_org) or public.is_platform_admin() or coalesce(auth.role(), '') = 'service_role';
$$;
revoke all on function public.org_usage(uuid) from public, anon;
grant execute on function public.org_usage(uuid) to authenticated, service_role;

-- Monthly WhatsApp allowance per plan (Meta charges Quotexa for each message).
-- Only fills the limit where a plan doesn't have one yet, so prices or limits
-- changed in /admin/plans are kept.
update public.subscription_plans
set limits = limits || jsonb_build_object('max_whatsapp_per_month',
  case code when 'starter' then 0 when 'professional' then 300 when 'business' then 2000 else 0 end)
where not (limits ? 'max_whatsapp_per_month');

-- ===== supabase/seed.sql =====
-- Seed data for local development and new environments.
-- Plan prices here are PLACEHOLDERS (0). Real commercial prices are set from
-- the super admin panel (Phase 7) or by editing these rows; no code change needed.

insert into public.subscription_plans
  (code, name, description, price_monthly, price_yearly, trial_days, is_public, is_default_trial, sort_order, limits, features)
values
  ('starter', 'Starter', 'For small teams getting started with professional quotations.',
   499, 4990, 0, true, false, 10,
   '{"max_users": 3, "max_quotations_per_month": 50, "max_products": 200, "max_storage_mb": 500, "max_whatsapp_per_month": 0}',
   '{"pdf_download": true, "customer_portal": false, "advanced_pricing": false, "approvals": false,
     "follow_up_reminders": false, "custom_branding": false, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": false, "priority_support": false}'),
  ('professional', 'Professional', 'For growing sales teams that need pricing control and approvals.',
   1499, 14990, 14, true, true, 20,
   '{"max_users": 10, "max_quotations_per_month": 500, "max_products": 2000, "max_storage_mb": 5000, "max_whatsapp_per_month": 300}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": true, "priority_support": false}'),
  ('business', 'Business', 'For multi-team and multi-branch businesses.',
   3999, 39990, 14, true, false, 30,
   '{"max_users": 50, "max_quotations_per_month": null, "max_products": null, "max_storage_mb": 50000, "max_whatsapp_per_month": 2000}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": true, "branches": true,
     "advanced_analytics": true, "custom_roles": true, "api_access": true, "whatsapp": true, "priority_support": true}')
on conflict (code) do nothing;
