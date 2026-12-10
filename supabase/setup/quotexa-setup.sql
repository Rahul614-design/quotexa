-- Quotexa: complete database setup in one file, for pasting into the Supabase SQL Editor.
-- Generated from supabase/migrations/*.sql and supabase/seed.sql. Run it ONCE on a new, empty project.
-- Developers should use 'supabase db push' instead. Regenerate with: npm run db:bundle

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

-- ===== supabase/seed.sql =====
-- Seed data for local development and new environments.
-- Plan prices here are PLACEHOLDERS (0). Real commercial prices are set from
-- the super admin panel (Phase 7) or by editing these rows; no code change needed.

insert into public.subscription_plans
  (code, name, description, price_monthly, price_yearly, trial_days, is_public, is_default_trial, sort_order, limits, features)
values
  ('starter', 'Starter', 'For small teams getting started with professional quotations.',
   0, 0, 0, true, false, 10,
   '{"max_users": 3, "max_quotations_per_month": 50, "max_products": 200, "max_storage_mb": 500}',
   '{"pdf_download": true, "customer_portal": false, "advanced_pricing": false, "approvals": false,
     "follow_up_reminders": false, "custom_branding": false, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": false, "priority_support": false}'),
  ('professional', 'Professional', 'For growing sales teams that need pricing control and approvals.',
   0, 0, 14, true, true, 20,
   '{"max_users": 10, "max_quotations_per_month": 500, "max_products": 2000, "max_storage_mb": 5000}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": false, "branches": false,
     "advanced_analytics": false, "custom_roles": false, "api_access": false, "whatsapp": true, "priority_support": false}'),
  ('business', 'Business', 'For multi-team and multi-branch businesses.',
   0, 0, 14, true, false, 30,
   '{"max_users": 50, "max_quotations_per_month": null, "max_products": null, "max_storage_mb": 50000}',
   '{"pdf_download": true, "customer_portal": true, "advanced_pricing": true, "approvals": true,
     "follow_up_reminders": true, "custom_branding": true, "teams": true, "branches": true,
     "advanced_analytics": true, "custom_roles": true, "api_access": true, "whatsapp": true, "priority_support": true}')
on conflict (code) do nothing;
