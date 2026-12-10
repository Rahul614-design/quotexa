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
