-- Phase 5: approval engine, customer portal responses, expiry.
--
-- Like save_quotation(), these functions are called by the server with the
-- service role after it has checked who the caller is. Each is one
-- transaction. Browser roles cannot execute them.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function private.role_rank(p_role public.org_role)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p_role when 'owner' then 4 when 'admin' then 3 when 'manager' then 2 else 1 end;
$$;

-- The numbers approval rules look at. These are the only things that can
-- change whether approval is needed, so edits that leave them unchanged
-- (title, dates, terms, notes) keep an existing approval.
create or replace function private.quotation_metrics(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'discount_percent', q.effective_discount_percent,
    'margin_percent', q.margin_percent,
    'grand_total', q.grand_total,
    'max_line_discount_percent', coalesce((
      select max(case when i.list_price * i.quantity > 0
                      then round((i.list_price * i.quantity - i.taxable_amount) / (i.list_price * i.quantity) * 100, 3)
                      else 0 end)
      from public.quotation_items i where i.quotation_id = q.id and not i.is_optional
    ), 0)
  )
  from public.quotations q where q.id = p_id;
$$;

create or replace function private.matching_approval_rules(p_org uuid, p_id uuid)
returns setof public.approval_rules
language sql
stable
set search_path = ''
as $$
  with m as (select private.quotation_metrics(p_id) as v)
  select r.*
  from public.approval_rules r, m
  where r.organization_id = p_org
    and r.is_active
    and public.org_has_feature(p_org, 'approvals')
    and case r.condition_type
      when 'discount_percent_above' then (m.v ->> 'discount_percent')::numeric > r.threshold
      when 'margin_percent_below' then (m.v ->> 'margin_percent') is not null and (m.v ->> 'margin_percent')::numeric < r.threshold
      when 'grand_total_above' then (m.v ->> 'grand_total')::numeric > r.threshold
      when 'line_discount_percent_above' then (m.v ->> 'max_line_discount_percent')::numeric > r.threshold
      else false
    end;
$$;

-- Notifies every active member whose role is at least p_min_role.
create or replace function private.notify_role(p_org uuid, p_min_role public.org_role, p_except uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (organization_id, user_id, type, title, body, link)
  select p_org, m.user_id, p_type, left(p_title, 200), left(p_body, 2000), p_link
  from public.organization_members m
  where m.organization_id = p_org and m.status = 'active'
    and private.role_rank(m.role) >= private.role_rank(p_min_role)
    and m.user_id is distinct from p_except;
$$;

create or replace function private.notify_user(p_org uuid, p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (organization_id, user_id, type, title, body, link)
  select p_org, p_user, p_type, left(p_title, 200), left(p_body, 2000), p_link
  where p_user is not null
    and exists (select 1 from public.organization_members m where m.organization_id = p_org and m.user_id = p_user and m.status = 'active');
$$;

-- Clears any approval in progress (used when an edit changes the numbers).
create or replace function private.reset_approval(p_org uuid, p_id uuid, p_actor uuid, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  r record;
begin
  for r in select id from public.approval_requests where quotation_id = p_id and organization_id = p_org and status = 'pending' loop
    update public.approval_requests set status = 'superseded' where id = r.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, r.id, p_id, 'superseded', p_actor, p_reason);
  end loop;
  update public.quotations set approval_state = 'not_required', approved_at = null, submitted_at = null where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- request_approval
-- ---------------------------------------------------------------------------
create or replace function public.request_approval(p_org uuid, p_id uuid, p_actor uuid)
returns public.approval_state
language plpgsql
set search_path = ''
as $$
declare
  v_q public.quotations;
  r public.approval_rules;
  v_req uuid;
  v_count int := 0;
  v_min_level int;
  v_role record;
begin
  select * into v_q from public.quotations where id = p_id and organization_id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'Quotation not found' using errcode = 'P0002';
  end if;
  if v_q.status <> 'draft' then
    raise exception 'Only drafts can be submitted for approval' using errcode = '22023';
  end if;

  for r in select * from private.matching_approval_rules(p_org, p_id) order by level, approver_role loop
    insert into public.approval_requests (organization_id, quotation_id, quotation_version, rule_id, rule_snapshot, level, approver_role)
    values (p_org, p_id, v_q.version, r.id,
            jsonb_build_object('name', r.name, 'condition_type', r.condition_type, 'threshold', r.threshold, 'mode', r.mode, 'metrics', private.quotation_metrics(p_id)),
            r.level, r.approver_role)
    returning id into v_req;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, v_req, p_id, 'requested', p_actor, r.name);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    update public.quotations set approval_state = 'not_required', lock_version = lock_version + 1 where id = p_id;
    return 'not_required';
  end if;

  update public.quotations
  set status = 'pending_approval', approval_state = 'pending', submitted_at = now(), approved_at = null, lock_version = lock_version + 1
  where id = p_id;

  -- Tell whoever can act first.
  select min(level) into v_min_level from public.approval_requests where quotation_id = p_id and status = 'pending';
  for v_role in
    select distinct ar.approver_role
    from public.approval_requests ar
    where ar.quotation_id = p_id and ar.status = 'pending'
      and (ar.level = v_min_level or coalesce(ar.rule_snapshot ->> 'mode', 'sequential') = 'parallel')
  loop
    perform private.notify_role(p_org, v_role.approver_role, p_actor, 'approval_requested',
      'Approval needed: ' || v_q.number, v_q.title, '/approvals');
  end loop;
  return 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- decide_approval
-- ---------------------------------------------------------------------------
create or replace function public.decide_approval(p_org uuid, p_request_id uuid, p_actor uuid, p_approve boolean, p_comment text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_req public.approval_requests;
  v_q public.quotations;
  v_role public.org_role;
  v_mode public.approval_mode;
  v_left int;
  v_next_level int;
  r record;
begin
  select * into v_req from public.approval_requests where id = p_request_id and organization_id = p_org for update;
  if not found then
    raise exception 'Approval request not found' using errcode = 'P0002';
  end if;
  select * into v_q from public.quotations where id = v_req.quotation_id and organization_id = p_org for update;
  if v_req.status <> 'pending' or v_q.status <> 'pending_approval' then
    raise exception 'This approval has already been decided' using errcode = '22023';
  end if;

  select m.role into v_role from public.organization_members m where m.organization_id = p_org and m.user_id = p_actor and m.status = 'active';
  if v_role is null or private.role_rank(v_role) < private.role_rank(v_req.approver_role) then
    raise exception 'This approval needs a % or above', replace(v_req.approver_role::text, '_', ' ') using errcode = '42501';
  end if;
  if v_q.owner_id = p_actor and v_role <> 'owner' then
    raise exception 'You cannot approve your own quotation' using errcode = '42501';
  end if;

  v_mode := coalesce((v_req.rule_snapshot ->> 'mode')::public.approval_mode, 'sequential');
  if v_mode = 'sequential' and exists (
    select 1 from public.approval_requests x
    where x.quotation_id = v_q.id and x.status = 'pending' and x.level < v_req.level
  ) then
    raise exception 'Earlier approval levels must be completed first' using errcode = '22023';
  end if;

  if p_approve then
    update public.approval_requests set status = 'approved', decided_by = p_actor, decided_at = now(), comment = p_comment where id = v_req.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, v_req.id, v_q.id, 'approved', p_actor, p_comment);

    select count(*) into v_left from public.approval_requests where quotation_id = v_q.id and status = 'pending';
    if v_left = 0 then
      update public.quotations set status = 'approved', approval_state = 'approved', approved_at = now(), lock_version = lock_version + 1 where id = v_q.id;
      perform private.notify_user(p_org, v_q.owner_id, 'approval_approved', 'Approved: ' || v_q.number, 'Your quotation is approved and ready to send.', '/quotations/' || v_q.id);
      return jsonb_build_object('status', 'approved', 'approval_state', 'approved');
    end if;

    -- Notify the next level if this completed a level.
    select min(level) into v_next_level from public.approval_requests where quotation_id = v_q.id and status = 'pending';
    if v_next_level > v_req.level then
      for r in select distinct approver_role from public.approval_requests where quotation_id = v_q.id and status = 'pending' and level = v_next_level loop
        perform private.notify_role(p_org, r.approver_role, p_actor, 'approval_requested', 'Approval needed: ' || v_q.number, v_q.title, '/approvals');
      end loop;
    end if;
    update public.quotations set lock_version = lock_version + 1 where id = v_q.id;
    return jsonb_build_object('status', 'pending_approval', 'approval_state', 'pending');
  end if;

  if coalesce(btrim(p_comment), '') = '' then
    raise exception 'Please give a reason for rejecting' using errcode = '22023';
  end if;
  update public.approval_requests set status = 'rejected', decided_by = p_actor, decided_at = now(), comment = p_comment where id = v_req.id;
  insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
  values (p_org, v_req.id, v_q.id, 'rejected', p_actor, p_comment);
  for r in select id from public.approval_requests where quotation_id = v_q.id and status = 'pending' loop
    update public.approval_requests set status = 'superseded' where id = r.id;
    insert into public.approval_history (organization_id, approval_request_id, quotation_id, action, actor_id, comment)
    values (p_org, r.id, v_q.id, 'superseded', p_actor, 'Another approver rejected');
  end loop;
  update public.quotations set status = 'draft', approval_state = 'rejected', submitted_at = null, lock_version = lock_version + 1 where id = v_q.id;
  perform private.notify_user(p_org, v_q.owner_id, 'approval_rejected', 'Changes needed: ' || v_q.number, p_comment, '/quotations/' || v_q.id);
  return jsonb_build_object('status', 'draft', 'approval_state', 'rejected');
end;
$$;

-- ---------------------------------------------------------------------------
-- save_quotation, v2: keeps an approval when only text fields change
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
  v_snapshot jsonb;
  v_before jsonb;
  v_new_version boolean;
  t jsonb := p -> 'totals';
begin
  if v_id is null then
    v_limit := public.org_plan_limit(p_org, 'max_quotations_per_month');
    if v_limit is not null then
      select coalesce(u.quotations_created, 0) into v_used
      from public.subscription_usage u where u.organization_id = p_org and u.period_start = v_period;
      if coalesce(v_used, 0) + 1 > v_limit then
        raise exception 'Your plan allows % quotations a month. Upgrade your plan to create more.', v_limit
          using errcode = 'check_violation', hint = 'plan_limit:max_quotations_per_month';
      end if;
    end if;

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

    perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');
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
    if v_existing.status <> 'draft' then
      v_snapshot := private.quotation_snapshot(v_id);
    end if;
    v_before := private.quotation_metrics(v_id);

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
      lock_version = q.lock_version + 1
    where q.id = v_id;
    perform private.replace_quotation_lines(p_org, v_id, p -> 'items', p -> 'charges');

    -- A sent quotation always gets a new version. An approved or pending one
    -- only loses its approval if the numbers approvals look at changed.
    v_new_version := v_existing.status in ('sent', 'viewed')
      or (v_existing.status in ('approved', 'pending_approval') and private.quotation_metrics(v_id) is distinct from v_before);

    if v_new_version then
      insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
      values (p_org, v_id, v_existing.version, v_snapshot, coalesce(nullif(p ->> 'version_reason', ''), 'Edited after ' || replace(v_existing.status::text, '_', ' ')), p_actor)
      on conflict on constraint quotation_versions_quotation_id_version_key do nothing;
      if v_existing.approval_state in ('pending', 'approved') then
        perform private.reset_approval(p_org, v_id, p_actor, 'Quotation changed');
      end if;
      update public.quotations q set status = 'draft', version = q.version + 1 where q.id = v_id;
    end if;
  end if;

  return query select q.id, q.number, q.lock_version, q.version, q.status from public.quotations q where q.id = v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- transition_quotation, v2: sending respects approval rules; customers can act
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
    when 'sent' then v_q.status in ('draft', 'approved')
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
  if p_to = 'sent' and v_q.status = 'draft' and exists (select 1 from private.matching_approval_rules(p_org, p_id)) then
    raise exception 'This quotation needs approval before it can be sent. Submit it for approval first.' using errcode = '22023';
  end if;
  if p_to = 'cancelled' and v_q.approval_state = 'pending' then
    perform private.reset_approval(p_org, p_id, p_actor, 'Quotation cancelled');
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

  if p_to = 'sent' then
    insert into public.quotation_versions (organization_id, quotation_id, version, snapshot, reason, created_by)
    values (p_org, p_id, v_q.version, private.quotation_snapshot(p_id), 'Sent to customer', p_actor)
    on conflict on constraint quotation_versions_quotation_id_version_key do nothing;
  end if;
  return p_to;
end;
$$;

-- ---------------------------------------------------------------------------
-- Customer portal
-- ---------------------------------------------------------------------------
-- Resolves a portal token. Returns nothing for unknown, revoked or expired tokens.
create or replace function public.portal_lookup(p_token_hash text)
returns table (token_id uuid, organization_id uuid, quotation_id uuid)
language sql
stable
set search_path = ''
as $$
  select t.id, t.organization_id, t.quotation_id
  from public.customer_portal_tokens t
  join public.quotations q on q.id = t.quotation_id and q.organization_id = t.organization_id
  join public.organizations o on o.id = t.organization_id
  where t.token_hash = p_token_hash
    and t.revoked_at is null
    and t.expires_at > now()
    and q.deleted_at is null
    and q.status in ('sent', 'viewed', 'accepted', 'rejected', 'expired')
    and o.status = 'active';
$$;

-- Records a customer's action through the portal.
create or replace function public.portal_respond(p_token_hash text, p_action text, p_message text, p_signer text, p_ip inet, p_user_agent text)
returns public.quotation_status
language plpgsql
set search_path = ''
as $$
declare
  v_tok record;
  v_q public.quotations;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_label text;
  v_status public.quotation_status;
begin
  select * into v_tok from public.portal_lookup(p_token_hash);
  if v_tok.token_id is null then
    raise exception 'This link is no longer valid' using errcode = 'P0002';
  end if;
  select * into v_q from public.quotations where id = v_tok.quotation_id for update;

  if p_action in ('accepted', 'rejected') then
    if v_q.status not in ('sent', 'viewed') then
      raise exception 'This quotation is already %', v_q.status using errcode = '22023';
    end if;
    if v_q.valid_until < v_today then
      raise exception 'This quotation expired on %. Please ask for an updated quotation.', to_char(v_q.valid_until, 'DD Mon YYYY') using errcode = '22023';
    end if;
    if p_action = 'accepted' and coalesce(btrim(p_signer), '') = '' then
      raise exception 'Please type your name to accept' using errcode = '22023';
    end if;
  elsif p_action in ('comment', 'change_request') then
    if coalesce(btrim(p_message), '') = '' then
      raise exception 'Please write a message' using errcode = '22023';
    end if;
  elsif p_action not in ('viewed', 'downloaded') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;

  insert into public.portal_responses (organization_id, quotation_id, token_id, quotation_version, action, message, signer_name, ip, user_agent)
  values (v_tok.organization_id, v_q.id, v_tok.token_id, v_q.version, p_action, left(p_message, 4000), left(p_signer, 120), p_ip, left(p_user_agent, 500));

  if p_action = 'viewed' then
    update public.customer_portal_tokens set view_count = view_count + 1, last_viewed_at = now() where id = v_tok.token_id;
    if v_q.status = 'sent' then
      perform public.transition_quotation(v_tok.organization_id, v_q.id, null, 'viewed');
      perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_viewed', 'Viewed by customer: ' || v_q.number, v_q.title, '/quotations/' || v_q.id);
    end if;
  elsif p_action in ('accepted', 'rejected') then
    perform public.transition_quotation(v_tok.organization_id, v_q.id, null, p_action::public.quotation_status, p_message);
    perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_' || p_action,
      (case when p_action = 'accepted' then 'Accepted: ' else 'Rejected: ' end) || v_q.number,
      coalesce(p_message, v_q.title), '/quotations/' || v_q.id);
  elsif p_action in ('comment', 'change_request') then
    v_label := case when p_action = 'comment' then 'New comment: ' else 'Changes requested: ' end;
    perform private.notify_user(v_tok.organization_id, v_q.owner_id, 'quotation_' || p_action, v_label || v_q.number, p_message, '/quotations/' || v_q.id);
  end if;

  select q.status into v_status from public.quotations q where q.id = v_q.id;
  return v_status;
end;
$$;

-- Marks open quotations past their validity date as expired. Run daily.
create or replace function public.expire_quotations()
returns int
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select id, organization_id, owner_id, number from public.quotations
    where deleted_at is null and status in ('sent', 'viewed', 'approved')
      and valid_until < (now() at time zone 'Asia/Kolkata')::date
    for update skip locked
  loop
    perform public.transition_quotation(r.organization_id, r.id, null, 'expired');
    perform private.notify_user(r.organization_id, r.owner_id, 'quotation_expired', 'Expired: ' || r.number, 'The validity date has passed.', '/quotations/' || r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function private.role_rank(public.org_role) from public;
revoke all on function private.quotation_metrics(uuid) from public;
revoke all on function private.matching_approval_rules(uuid, uuid) from public;
revoke all on function private.notify_role(uuid, public.org_role, uuid, text, text, text, text) from public;
revoke all on function private.notify_user(uuid, uuid, text, text, text, text) from public;
revoke all on function private.reset_approval(uuid, uuid, uuid, text) from public;
revoke all on function public.request_approval(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.decide_approval(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.portal_lookup(text) from public, anon, authenticated;
revoke all on function public.portal_respond(text, text, text, text, inet, text) from public, anon, authenticated;
revoke all on function public.expire_quotations() from public, anon, authenticated;
revoke all on function public.save_quotation(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) from public, anon, authenticated;

grant execute on function private.role_rank(public.org_role) to service_role;
grant execute on function private.quotation_metrics(uuid) to service_role;
grant execute on function private.matching_approval_rules(uuid, uuid) to service_role;
grant execute on function private.notify_role(uuid, public.org_role, uuid, text, text, text, text) to service_role;
grant execute on function private.notify_user(uuid, uuid, text, text, text, text) to service_role;
grant execute on function private.reset_approval(uuid, uuid, uuid, text) to service_role;
grant execute on function public.request_approval(uuid, uuid, uuid) to service_role;
grant execute on function public.decide_approval(uuid, uuid, uuid, boolean, text) to service_role;
grant execute on function public.portal_lookup(text) to service_role;
grant execute on function public.portal_respond(text, text, text, text, inet, text) to service_role;
grant execute on function public.expire_quotations() to service_role;
grant execute on function public.save_quotation(uuid, uuid, jsonb) to service_role;
grant execute on function public.transition_quotation(uuid, uuid, uuid, public.quotation_status, text) to service_role;

notify pgrst, 'reload schema';
