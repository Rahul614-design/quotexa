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
