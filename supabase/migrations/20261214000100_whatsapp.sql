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
