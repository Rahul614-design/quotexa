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
