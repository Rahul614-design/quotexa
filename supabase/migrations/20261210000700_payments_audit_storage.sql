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
