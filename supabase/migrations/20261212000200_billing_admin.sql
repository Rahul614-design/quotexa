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
