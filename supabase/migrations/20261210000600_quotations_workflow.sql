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
