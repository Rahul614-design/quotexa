-- Phase 4: atomic quotation writes.
--
-- The application computes prices with its pricing engine (from catalogue
-- prices and rules it loads itself), checks permissions, and then calls these
-- functions with the service role. Each call is one transaction, so a
-- quotation, its lines, its charges, its number and its version history are
-- always written together or not at all.
--
-- Browser roles cannot execute these functions.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Full snapshot of a quotation (row, lines, charges) for version history.
create or replace function private.quotation_snapshot(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'quotation', to_jsonb(q),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position) from public.quotation_items i where i.quotation_id = q.id), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(to_jsonb(c) order by c.position) from public.quotation_charges c where c.quotation_id = q.id), '[]'::jsonb)
  )
  from public.quotations q
  where q.id = p_id;
$$;

-- Formats a quotation number. Tokens: {prefix} {fy} {yyyy} {mm} {seq}.
create or replace function private.format_quotation_number(p_format text, p_prefix text, p_date date, p_seq int, p_padding int)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_start int := case when extract(month from p_date) >= 4 then extract(year from p_date)::int else extract(year from p_date)::int - 1 end;
  v_fy text := v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');
  v_seq text := case when length(p_seq::text) >= p_padding then p_seq::text else lpad(p_seq::text, p_padding, '0') end;
  v_out text;
begin
  v_out := replace(p_format, '{prefix}', coalesce(p_prefix, ''));
  v_out := replace(v_out, '{fy}', v_fy);
  v_out := replace(v_out, '{yyyy}', to_char(p_date, 'YYYY'));
  v_out := replace(v_out, '{mm}', to_char(p_date, 'MM'));
  v_out := replace(v_out, '{seq}', v_seq);
  -- A format starting with an empty prefix should not start with a separator.
  return nullif(btrim(v_out, '/- '), '');
end;
$$;

-- Replaces a quotation's lines and charges from the JSON arrays.
create or replace function private.replace_quotation_lines(p_org uuid, p_id uuid, p_items jsonb, p_charges jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.quotation_items where quotation_id = p_id and organization_id = p_org;
  delete from public.quotation_charges where quotation_id = p_id and organization_id = p_org;

  insert into public.quotation_items (
    organization_id, quotation_id, position, product_id, variant_id, name, description, sku, unit, hsn_sac,
    is_optional, quantity, list_price, unit_price, cost_price, discount_type, discount_value, discount_amount,
    quote_discount_share, applied_rules, taxable_amount, tax_rate, cgst_amount, sgst_amount, igst_amount,
    tax_amount, line_total
  )
  select p_org, p_id, x.position, x.product_id, x.variant_id, x.name, x.description, x.sku, x.unit, x.hsn_sac,
    coalesce(x.is_optional, false), x.quantity, x.list_price, x.unit_price, coalesce(x.cost_price, 0), x.discount_type,
    coalesce(x.discount_value, 0), coalesce(x.discount_amount, 0), coalesce(x.quote_discount_share, 0),
    coalesce(x.applied_rules, '[]'::jsonb), x.taxable_amount, x.tax_rate, x.cgst_amount, x.sgst_amount,
    x.igst_amount, x.tax_amount, x.line_total
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    position int, product_id uuid, variant_id uuid, name text, description text, sku text, unit text, hsn_sac text,
    is_optional boolean, quantity numeric, list_price numeric, unit_price numeric, cost_price numeric,
    discount_type public.discount_type, discount_value numeric, discount_amount numeric, quote_discount_share numeric,
    applied_rules jsonb, taxable_amount numeric, tax_rate numeric, cgst_amount numeric, sgst_amount numeric,
    igst_amount numeric, tax_amount numeric, line_total numeric
  );

  insert into public.quotation_charges (organization_id, quotation_id, kind, label, amount, tax_rate, tax_amount, position)
  select p_org, p_id, x.kind, x.label, x.amount, x.tax_rate, x.tax_amount, x.position
  from jsonb_to_recordset(coalesce(p_charges, '[]'::jsonb)) as x(
    kind public.charge_kind, label text, amount numeric, tax_rate numeric, tax_amount numeric, position int
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- save_quotation: create or update, with numbering, usage limits and versions
-- ---------------------------------------------------------------------------
create or replace function public.save_quotation(p_org uuid, p_actor uuid, p jsonb)
returns table (id uuid, number text, lock_version int, version int, status public.quotation_status)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_settings public.organization_settings;
  v_existing public.quotations;
  v_number text := nullif(btrim(coalesce(p ->> 'manual_number', '')), '');
  v_seq int;
  v_limit bigint;
  v_used int;
  v_period date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
  v_quote_date date := coalesce(nullif(p ->> 'quote_date', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_tries int := 0;
  t jsonb := p -> 'totals';
begin
  if v_id is null then
    -- Plan limit on quotations created per calendar month (India time).
    v_limit := public.org_plan_limit(p_org, 'max_quotations_per_month');
    if v_limit is not null then
      select coalesce(u.quotations_created, 0) into v_used
      from public.subscription_usage u where u.organization_id = p_org and u.period_start = v_period;
      if coalesce(v_used, 0) + 1 > v_limit then
        raise exception 'Your plan allows % quotations a month. Upgrade your plan to create more.', v_limit
          using errcode = 'check_violation', hint = 'plan_limit:max_quotations_per_month';
      end if;
    end if;

    -- Lock the settings row: numbers are handed out one at a time.
    select * into v_settings from public.organization_settings s where s.organization_id = p_org for update;
    if not found then
      raise exception 'Organization settings are missing' using errcode = 'P0002';
    end if;
    if v_number is not null and not v_settings.allow_manual_numbering then
      raise exception 'Manual quotation numbers are turned off in settings' using errcode = '22023';
    end if;
    if v_number is not null and exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number) then
      raise exception 'Quotation number % is already used', v_number using errcode = '22023';
    end if;

    if v_number is null then
      v_seq := v_settings.next_quotation_number;
      loop
        v_number := private.format_quotation_number(v_settings.quotation_number_format, v_settings.quotation_prefix, v_quote_date, v_seq, v_settings.quotation_seq_padding);
        exit when not exists (select 1 from public.quotations q where q.organization_id = p_org and q.number = v_number);
        v_seq := v_seq + 1;
        v_tries := v_tries + 1;
        if v_tries > 1000 then
          raise exception 'Could not find a free quotation number' using errcode = 'P0001';
        end if;
      end loop;
      update public.organization_settings s set next_quotation_number = v_seq + 1 where s.organization_id = p_org;
    end if;

    insert into public.quotations (
      organization_id, number, title, customer_id, owner_id, quote_date, valid_until, place_of_supply_state,
      is_inter_state, prices_include_tax, discount_type, discount_value, subtotal, discount_total, charges_total,
      taxable_total, cgst_total, sgst_total, igst_total, tax_total, round_off, grand_total, cost_total,
      gross_profit, margin_percent, effective_discount_percent, terms, payment_terms, notes, internal_notes,
      duplicated_from, created_by
    ) values (
      p_org, v_number, p ->> 'title', (p ->> 'customer_id')::uuid, (p ->> 'owner_id')::uuid, v_quote_date,
      (p ->> 'valid_until')::date, nullif(p ->> 'place_of_supply_state', ''), coalesce((p ->> 'is_inter_state')::boolean, false),
      coalesce((p ->> 'prices_include_tax')::boolean, false), nullif(p ->> 'discount_type', '')::public.discount_type,
      coalesce((p ->> 'discount_value')::numeric, 0), (t ->> 'subtotal')::numeric, (t ->> 'discount_total')::numeric,
      (t ->> 'charges_total')::numeric, (t ->> 'taxable_total')::numeric, (t ->> 'cgst_total')::numeric,
      (t ->> 'sgst_total')::numeric, (t ->> 'igst_total')::numeric, (t ->> 'tax_total')::numeric,
      (t ->> 'round_off')::numeric, (t ->> 'grand_total')::numeric, (t ->> 'cost_total')::numeric,
      (t ->> 'gross_profit')::numeric, nullif(t ->> 'margin_percent', '')::numeric,
      (t ->> 'effective_discount_percent')::numeric, p ->> 'terms', p ->> 'payment_terms', p ->> 'notes',
      p ->> 'internal_notes', nullif(p ->> 'duplicated_from', '')::uuid, p_actor
    )
    returning quotations.id into v_id;

    insert into public.subscription_usage as u (organization_id, period_start, quotations_created)
    values (p_org, v_period, 1)
    on conflict (organization_id, period_start) do update set quotations_created = u.quotations_created + 1;
  else
    select * into v_existing from public.quotations q where q.id = v_id and q.organization_id = p_org and q.deleted_at is null for update;
    if not found then
      raise exception 'Quotation not found' using errcode = 'P0002';
    end if;
    if v_existing.status in ('accepted', 'rejected', 'expired', 'cancelled') then
      raise exception 'This quotation is % and can no longer be edited. Duplicate it to make a new one.', replace(v_existing.status::text, '_', ' ')
        using errcode = '22023';
    end if;
    if v_existing.lock_version <> coalesce((p ->> 'lock_version')::int, -1) then
      raise exception 'Someone else changed this quotation while you were editing. Reload to see their changes.'
        using errcode = '22023', hint = 'conflict';
    end if;

    -- Editing a quotation that has left draft keeps the old one as a version
    -- and starts a new version in draft, which must be approved/sent again.
    if v_existing.status <> 'draft' then
      insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
      values (p_org, v_id, v_existing.version, private.quotation_snapshot(v_id), coalesce(nullif(p ->> 'version_reason', ''), 'Edited after ' || replace(v_existing.status::text, '_', ' ')), p_actor)
      on conflict (quotation_id, version) do nothing;
    end if;

    update public.quotations q set
      title = p ->> 'title',
      customer_id = (p ->> 'customer_id')::uuid,
      owner_id = (p ->> 'owner_id')::uuid,
      quote_date = v_quote_date,
      valid_until = (p ->> 'valid_until')::date,
      place_of_supply_state = nullif(p ->> 'place_of_supply_state', ''),
      is_inter_state = coalesce((p ->> 'is_inter_state')::boolean, false),
      prices_include_tax = coalesce((p ->> 'prices_include_tax')::boolean, false),
      discount_type = nullif(p ->> 'discount_type', '')::public.discount_type,
      discount_value = coalesce((p ->> 'discount_value')::numeric, 0),
      subtotal = (t ->> 'subtotal')::numeric,
      discount_total = (t ->> 'discount_total')::numeric,
      charges_total = (t ->> 'charges_total')::numeric,
      taxable_total = (t ->> 'taxable_total')::numeric,
      cgst_total = (t ->> 'cgst_total')::numeric,
      sgst_total = (t ->> 'sgst_total')::numeric,
      igst_total = (t ->> 'igst_total')::numeric,
      tax_total = (t ->> 'tax_total')::numeric,
      round_off = (t ->> 'round_off')::numeric,
      grand_total = (t ->> 'grand_total')::numeric,
      cost_total = (t ->> 'cost_total')::numeric,
      gross_profit = (t ->> 'gross_profit')::numeric,
      margin_percent = nullif(t ->> 'margin_percent', '')::numeric,
      effective_discount_percent = (t ->> 'effective_discount_percent')::numeric,
      terms = p ->> 'terms',
      payment_terms = p ->> 'payment_terms',
      notes = p ->> 'notes',
      internal_notes = p ->> 'internal_notes',
      lock_version = q.lock_version + 1,
      version = case when v_existing.status <> 'draft' then q.version + 1 else q.version end,
      status = 'draft',
      submitted_at = case when v_existing.status <> 'draft' then null else q.submitted_at end,
      approved_at = case when v_existing.status <> 'draft' then null else q.approved_at end
    where q.id = v_id;
  end if;

  perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');

  return query select q.id, q.number, q.lock_version, q.version, q.status from public.quotations q where q.id = v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- transition_quotation: status changes that do not involve approvals
-- ---------------------------------------------------------------------------
create or replace function public.transition_quotation(p_org uuid, p_id uuid, p_actor uuid, p_to public.quotation_status, p_reason text default null)
returns public.quotation_status
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  v_ok boolean;
begin
  select * into v_q from public.quotations q where q.id = p_id and q.organization_id = p_org and q.deleted_at is null for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status = p_to then
    return v_q.status;
  end if;

  v_ok := case p_to
    when 'sent' then v_q.status in ('draft', 'approved') and v_q.approval_state in ('not_required', 'approved')
    when 'viewed' then v_q.status = 'sent'
    when 'accepted' then v_q.status in ('sent', 'viewed', 'approved')
    when 'rejected' then v_q.status in ('sent', 'viewed', 'approved')
    when 'expired' then v_q.status in ('sent', 'viewed', 'approved')
    when 'cancelled' then v_q.status in ('draft', 'pending_approval', 'approved', 'sent', 'viewed')
    else false
  end;
  if not v_ok then
    raise exception 'A % quotation cannot be marked as %', replace(v_q.status::text, '_', ' '), replace(p_to::text, '_', ' ')
      using errcode = '22023';
  end if;
  if p_to = 'sent' and v_q.approval_state = 'pending' then
    raise exception 'This quotation is waiting for approval' using errcode = '22023';
  end if;

  update public.quotations q set
    status = p_to,
    sent_at = case when p_to = 'sent' then coalesce(q.sent_at, now()) else q.sent_at end,
    first_viewed_at = case when p_to = 'viewed' then coalesce(q.first_viewed_at, now()) else q.first_viewed_at end,
    accepted_at = case when p_to = 'accepted' then now() else q.accepted_at end,
    rejected_at = case when p_to = 'rejected' then now() else q.rejected_at end,
    rejection_reason = case when p_to = 'rejected' then p_reason else q.rejection_reason end,
    cancelled_at = case when p_to = 'cancelled' then now() else q.cancelled_at end,
    lock_version = q.lock_version + 1
  where q.id = p_id;

  -- Keep a copy of exactly what the customer received.
  if p_to = 'sent' then
    insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
    values (p_org, p_id, v_q.version, private.quotation_snapshot(p_id), 'Sent to customer', p_actor)
    on conflict (quotation_id, version) do nothing;
  end if;
  return p_to;
end;
$$;

revoke all on function private.quotation_snapshot(uuid) from public;
revoke all on function private.format_quotation_number(text, text, date, int, int) from public;
revoke all on function private.replace_quotation_lines(uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.save_quotation(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.quotation_snapshot(uuid) to service_role;
grant execute on function private.format_quotation_number(text, text, date, int, int) to service_role;
grant execute on function private.replace_quotation_lines(uuid, uuid, jsonb, jsonb) to service_role;
grant execute on function public.save_quotation(uuid, uuid, jsonb) to service_role;
grant execute on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) to service_role;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';
