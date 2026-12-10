-- Phase 6: payments (manual and Razorpay payment links), receipts and reports.
-- All writes run through service-role-only functions, called by the server
-- after it has checked the caller's role. Amounts are always checked here
-- against the quotation, never trusted from the browser.

alter table public.organization_settings
  add column receipt_prefix text not null default 'RCPT' check (receipt_prefix ~ '^[A-Za-z0-9/-]{0,12}$'),
  add column next_receipt_number int not null default 1 check (next_receipt_number > 0);

alter table public.payments
  add column razorpay_payment_link_url text check (razorpay_payment_link_url is null or razorpay_payment_link_url ~ '^https://');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Captured amount against a quotation.
create or replace function private.quotation_paid(p_org uuid, p_quotation uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from public.payments
  where organization_id = p_org and quotation_id = p_quotation and status = 'captured';
$$;

-- Pending Razorpay links still open against a quotation (they reserve the amount).
create or replace function private.quotation_pending_links(p_org uuid, p_quotation uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(amount), 0) from public.payments
  where organization_id = p_org and quotation_id = p_quotation and status = 'pending';
$$;

-- Next receipt number, e.g. RCPT/2026-27/0001. Locks the settings row.
create or replace function private.next_receipt_number(p_org uuid, p_date date)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_prefix text;
  v_seq int;
  v_start int := case when extract(month from p_date) >= 4 then extract(year from p_date)::int else extract(year from p_date)::int - 1 end;
begin
  update public.organization_settings
     set next_receipt_number = next_receipt_number + 1
   where organization_id = p_org
  returning receipt_prefix, next_receipt_number - 1 into v_prefix, v_seq;
  if v_seq is null then
    raise exception 'Organization settings missing' using errcode = 'P0002';
  end if;
  return concat_ws('/', nullif(v_prefix, ''), v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0'), lpad(v_seq::text, 4, '0'));
end;
$$;

-- Locks a quotation that can take payments and returns it.
create or replace function private.lock_payable_quotation(p_org uuid, p_quotation uuid)
returns public.quotations
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
begin
  select * into v_q from public.quotations
   where organization_id = p_org and id = p_quotation and deleted_at is null
   for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status not in ('approved', 'sent', 'viewed', 'accepted') then
    raise exception 'Payments can only be recorded against approved, sent or accepted quotations' using errcode = '22023', hint = 'status';
  end if;
  return v_q;
end;
$$;

-- ---------------------------------------------------------------------------
-- Manual payment
-- ---------------------------------------------------------------------------
-- p: { quotation_id, amount, paid_at (date), mode, reference, notes }
create or replace function public.record_payment(p_org uuid, p_actor uuid, p jsonb)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_amount numeric(14,2);
  v_balance numeric;
  v_mode public.payment_mode := (p->>'mode')::public.payment_mode;
  v_paid date := coalesce((p->>'paid_at')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_row public.payments;
begin
  v_q := private.lock_payable_quotation(p_org, (p->>'quotation_id')::uuid);
  v_amount := round((p->>'amount')::numeric, 2);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Amount must be more than zero' using errcode = '22023', hint = 'amount';
  end if;
  if v_mode = 'razorpay' then
    raise exception 'Razorpay payments are recorded automatically' using errcode = '22023', hint = 'mode';
  end if;
  if v_paid > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Payment date cannot be in the future' using errcode = '22023', hint = 'paid_at';
  end if;
  v_balance := v_q.grand_total - private.quotation_paid(p_org, v_q.id);
  if v_amount > v_balance then
    raise exception 'Amount is more than the balance due (%)', to_char(v_balance, 'FM99999999990.00') using errcode = '22023', hint = 'amount';
  end if;

  insert into public.payments (organization_id, quotation_id, customer_id, amount, paid_at, mode, reference, notes, status, is_advance, receipt_number, recorded_by)
  values (p_org, v_q.id, v_q.customer_id, v_amount, (v_paid::text || ' 12:00:00+05:30')::timestamptz, v_mode,
          nullif(btrim(p->>'reference'), ''), nullif(btrim(p->>'notes'), ''), 'captured', v_q.status <> 'accepted',
          private.next_receipt_number(p_org, v_paid), p_actor)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.void_payment(p_org uuid, p_actor uuid, p_id uuid, p_reason text)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'Give a reason for voiding the payment' using errcode = '22023', hint = 'reason';
  end if;
  select * into v_row from public.payments where organization_id = p_org and id = p_id for update;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'pending' and v_row.mode = 'razorpay' then
    -- An unpaid payment link: cancelling it releases the amount.
    update public.payments set status = 'void', voided_at = now(), void_reason = btrim(p_reason) where id = p_id returning * into v_row;
    return v_row;
  end if;
  if v_row.status <> 'captured' then
    raise exception 'Only received payments can be voided' using errcode = '22023';
  end if;
  if v_row.mode = 'razorpay' then
    raise exception 'Online payments must be refunded in Razorpay' using errcode = '22023';
  end if;
  update public.payments set status = 'void', voided_at = now(), void_reason = btrim(p_reason)
   where id = p_id returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Razorpay payment links
-- ---------------------------------------------------------------------------

-- Checks the amount a new payment link may ask for. Returns the quotation.
create or replace function public.check_link_amount(p_org uuid, p_quotation uuid, p_amount numeric)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_open numeric;
begin
  v_q := private.lock_payable_quotation(p_org, p_quotation);
  v_open := v_q.grand_total - private.quotation_paid(p_org, p_quotation) - private.quotation_pending_links(p_org, p_quotation);
  if p_amount is null or round(p_amount, 2) <= 0 then
    raise exception 'Amount must be more than zero' using errcode = '22023', hint = 'amount';
  end if;
  if round(p_amount, 2) > v_open then
    raise exception 'Amount is more than the balance due after open links (%)', to_char(greatest(v_open, 0), 'FM99999999990.00') using errcode = '22023', hint = 'amount';
  end if;
  return jsonb_build_object('number', v_q.number, 'customer_id', v_q.customer_id, 'balance', v_open);
end;
$$;

-- Saves a payment link created at Razorpay as a pending payment.
create or replace function public.add_payment_link(p_org uuid, p_actor uuid, p_quotation uuid, p_amount numeric, p_link_id text, p_url text)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
  v_check jsonb;
begin
  v_check := public.check_link_amount(p_org, p_quotation, p_amount);
  insert into public.payments (organization_id, quotation_id, customer_id, amount, mode, status, razorpay_payment_link_id, razorpay_payment_link_url, recorded_by, notes)
  values (p_org, p_quotation, (v_check->>'customer_id')::uuid, round(p_amount, 2), 'razorpay', 'pending', p_link_id, p_url, p_actor, 'Razorpay payment link')
  returning * into v_row;
  return v_row;
end;
$$;

-- Called by the verified Razorpay webhook. Idempotent: a repeat returns the row unchanged.
create or replace function public.capture_link_payment(p_link_id text, p_payment_id text, p_amount_paise bigint, p_paid_at timestamptz)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.payments;
  v_q public.quotations;
begin
  select * into v_row from public.payments where razorpay_payment_link_id = p_link_id for update;
  if not found then
    raise exception 'Unknown payment link %', p_link_id using errcode = 'P0002';
  end if;
  if v_row.status = 'captured' then
    return v_row;
  end if;
  if round(v_row.amount * 100)::bigint <> p_amount_paise then
    raise exception 'Paid amount % paise does not match link amount', p_amount_paise using errcode = '22023';
  end if;
  select * into v_q from public.quotations where organization_id = v_row.organization_id and id = v_row.quotation_id;
  update public.payments
     set status = 'captured',
         razorpay_payment_id = p_payment_id,
         paid_at = coalesce(p_paid_at, now()),
         is_advance = v_q.status <> 'accepted',
         receipt_number = private.next_receipt_number(v_row.organization_id, (coalesce(p_paid_at, now()) at time zone 'Asia/Kolkata')::date),
         voided_at = null, void_reason = null
   where id = v_row.id
  returning * into v_row;
  perform private.notify_user(v_row.organization_id, v_q.owner_id, 'payment_received',
    'Payment received: ' || v_q.number,
    'Rs ' || to_char(v_row.amount, 'FM99,99,99,99,990.00') || ' paid online through Razorpay.',
    '/quotations/' || v_q.id);
  return v_row;
end;
$$;

-- Marks a link as failed or expired (Razorpay payment_link.expired / cancelled).
create or replace function public.close_payment_link(p_link_id text, p_status text)
returns void
language sql
set search_path = ''
as $$
  update public.payments set status = 'failed', void_reason = p_status
   where razorpay_payment_link_id = p_link_id and status = 'pending';
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
-- One call returns every report section for a date range. p_owner limits to one
-- salesperson (the server forces it for sales executives).
create or replace function public.sales_report(p_org uuid, p_from date, p_to date, p_owner uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
with q as (
  select qq.*, (qq.accepted_at at time zone 'Asia/Kolkata')::date as accepted_on,
         coalesce((select sum(p.amount) from public.payments p where p.organization_id = qq.organization_id and p.quotation_id = qq.id and p.status = 'captured'), 0) as paid
  from public.quotations qq
  where qq.organization_id = p_org and qq.deleted_at is null and (p_owner is null or qq.owner_id = p_owner)
),
created as (select * from q where quote_date between p_from and p_to),
won as (select * from q where status = 'accepted' and accepted_on between p_from and p_to),
pay as (
  select p.* from public.payments p
  join q on q.id = p.quotation_id
  where p.organization_id = p_org and p.status = 'captured'
    and (p.paid_at at time zone 'Asia/Kolkata')::date between p_from and p_to
),
months as (
  select to_char(m, 'YYYY-MM') as month
  from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
),
members as (
  select m.user_id, coalesce(nullif(pr.full_name, ''), pr.email, 'Former member') as name
  from public.organization_members m
  left join public.profiles pr on pr.id = m.user_id
  where m.organization_id = p_org
)
select jsonb_build_object(
  'summary', (select jsonb_build_object(
      'created_count', (select count(*) from created),
      'created_value', (select coalesce(sum(grand_total), 0) from created),
      'accepted_count', (select count(*) from won),
      'accepted_value', (select coalesce(sum(grand_total), 0) from won),
      'gross_profit', (select coalesce(sum(gross_profit), 0) from won),
      'cost_total', (select coalesce(sum(cost_total), 0) from won),
      'taxable_value', (select coalesce(sum(taxable_total), 0) from won),
      'cohort_accepted', (select count(*) from created where status = 'accepted'),
      'cohort_rejected', (select count(*) from created where status = 'rejected'),
      'cohort_expired', (select count(*) from created where status = 'expired'),
      'cohort_open', (select count(*) from created where status in ('draft', 'pending_approval', 'approved', 'sent', 'viewed')),
      'discount_total', (select coalesce(sum(discount_total), 0) from created),
      'subtotal', (select coalesce(sum(subtotal), 0) from created),
      'collected', (select coalesce(sum(amount), 0) from pay),
      'outstanding', (select coalesce(sum(grand_total - paid), 0) from q where status = 'accepted' and grand_total > paid)
  )),
  'monthly', (select coalesce(jsonb_agg(jsonb_build_object(
      'month', mo.month,
      'created_count', (select count(*) from created c where to_char(c.quote_date, 'YYYY-MM') = mo.month),
      'created_value', (select coalesce(sum(grand_total), 0) from created c where to_char(c.quote_date, 'YYYY-MM') = mo.month),
      'accepted_value', (select coalesce(sum(grand_total), 0) from won w where to_char(w.accepted_on, 'YYYY-MM') = mo.month),
      'collected', (select coalesce(sum(amount), 0) from pay p where to_char(p.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM') = mo.month)
    ) order by mo.month), '[]'::jsonb) from months mo),
  'by_customer', (select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', c.id, 'name', coalesce(nullif(c.company_name, ''), c.name), 'count', count(*), 'value', sum(w.grand_total), 'paid', sum(w.paid), 'profit', sum(w.gross_profit)) as x
      from won w join public.customers c on c.organization_id = w.organization_id and c.id = w.customer_id
      group by c.id order by sum(w.grand_total) desc limit 25) s),
  'by_product', (select coalesce(jsonb_agg(x order by (x->>'revenue')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', i.product_id, 'name', coalesce(pr.name, min(i.name)), 'quantity', sum(i.quantity), 'revenue', sum(i.taxable_amount), 'cost', sum(i.cost_price * i.quantity), 'profit', sum(i.taxable_amount - i.cost_price * i.quantity)) as x
      from won w join public.quotation_items i on i.organization_id = w.organization_id and i.quotation_id = w.id and not i.is_optional
      left join public.products pr on pr.organization_id = i.organization_id and pr.id = i.product_id
      group by i.product_id, pr.name, case when i.product_id is null then i.name end
      order by sum(i.taxable_amount) desc limit 25) s),
  'by_owner', (select coalesce(jsonb_agg(x order by (x->>'accepted_value')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', m.user_id, 'name', m.name,
        'created_count', (select count(*) from created c where c.owner_id = m.user_id),
        'created_value', (select coalesce(sum(grand_total), 0) from created c where c.owner_id = m.user_id),
        'accepted_count', (select count(*) from won w where w.owner_id = m.user_id),
        'accepted_value', (select coalesce(sum(grand_total), 0) from won w where w.owner_id = m.user_id),
        'cohort_accepted', (select count(*) from created c where c.owner_id = m.user_id and c.status = 'accepted'),
        'cohort_closed', (select count(*) from created c where c.owner_id = m.user_id and c.status in ('accepted', 'rejected', 'expired')),
        'avg_discount', (select coalesce(round(sum(discount_total) * 100 / nullif(sum(subtotal), 0), 2), 0) from created c where c.owner_id = m.user_id),
        'profit', (select coalesce(sum(gross_profit), 0) from won w where w.owner_id = m.user_id)) as x
      from members m
      where exists (select 1 from created c where c.owner_id = m.user_id) or exists (select 1 from won w where w.owner_id = m.user_id)) s),
  'discount_bands', (select coalesce(jsonb_agg(jsonb_build_object('band', b.label, 'count', b.n, 'value', b.v) order by b.ord), '[]'::jsonb) from (
      select bands.ord, bands.label, count(c.id) as n, coalesce(sum(c.grand_total), 0) as v
      from (values (1, 'No discount', -1::numeric, 0::numeric), (2, 'Up to 5%', 0, 5), (3, '5 to 10%', 5, 10), (4, '10 to 20%', 10, 20), (5, 'Over 20%', 20, 1000)) as bands(ord, label, lo, hi)
      left join created c on c.effective_discount_percent > bands.lo and c.effective_discount_percent <= bands.hi
      group by bands.ord, bands.label) b),
  'pending', (select coalesce(jsonb_agg(x order by x->>'valid_until'), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'status', q.status, 'grand_total', q.grand_total, 'valid_until', q.valid_until, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status in ('pending_approval', 'approved', 'sent', 'viewed')
      order by q.valid_until limit 100) s),
  'expired', (select coalesce(jsonb_agg(x order by x->>'valid_until' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'grand_total', q.grand_total, 'valid_until', q.valid_until, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status = 'expired' and q.valid_until between p_from - 1 and p_to
      order by q.valid_until desc limit 100) s),
  'outstanding', (select coalesce(jsonb_agg(x order by (x->>'balance')::numeric desc), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'number', q.number, 'customer', coalesce(nullif(c.company_name, ''), c.name), 'customer_id', c.id, 'grand_total', q.grand_total, 'paid', q.paid, 'balance', q.grand_total - q.paid, 'accepted_on', q.accepted_on, 'owner', m.name) as x
      from q join public.customers c on c.organization_id = q.organization_id and c.id = q.customer_id
      left join members m on m.user_id = q.owner_id
      where q.status = 'accepted' and q.grand_total > q.paid
      order by q.grand_total - q.paid desc limit 200) s)
);
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function private.quotation_paid(uuid, uuid) from public;
revoke all on function private.quotation_pending_links(uuid, uuid) from public;
revoke all on function private.next_receipt_number(uuid, date) from public;
revoke all on function private.lock_payable_quotation(uuid, uuid) from public;
revoke all on function public.record_payment(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.void_payment(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.check_link_amount(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.add_payment_link(uuid, uuid, uuid, numeric, text, text) from public, anon, authenticated;
revoke all on function public.capture_link_payment(text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.close_payment_link(text, text) from public, anon, authenticated;
revoke all on function public.sales_report(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function private.quotation_paid(uuid, uuid) to service_role;
grant execute on function private.quotation_pending_links(uuid, uuid) to service_role;
grant execute on function private.next_receipt_number(uuid, date) to service_role;
grant execute on function private.lock_payable_quotation(uuid, uuid) to service_role;
grant execute on function public.record_payment(uuid, uuid, jsonb) to service_role;
grant execute on function public.void_payment(uuid, uuid, uuid, text) to service_role;
grant execute on function public.check_link_amount(uuid, uuid, numeric) to service_role;
grant execute on function public.add_payment_link(uuid, uuid, uuid, numeric, text, text) to service_role;
grant execute on function public.capture_link_payment(text, text, bigint, timestamptz) to service_role;
grant execute on function public.close_payment_link(text, text) to service_role;
grant execute on function public.sales_report(uuid, date, date, uuid) to service_role;

notify pgrst, 'reload schema';
