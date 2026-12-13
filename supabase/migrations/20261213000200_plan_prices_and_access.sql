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
