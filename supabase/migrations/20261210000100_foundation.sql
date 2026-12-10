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
