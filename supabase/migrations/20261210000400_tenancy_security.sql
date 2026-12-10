-- Row Level Security and controlled write paths for tenancy tables.
--
-- Rule of thumb:
--   * Reads are granted to members of the same organization.
--   * Simple writes are allowed through RLS where the role check is enough.
--   * Writes that must keep invariants (creating an org, accepting an invite,
--     changing roles) go through SECURITY DEFINER functions that check everything.

-- Start from zero: Supabase grants broad table privileges to anon/authenticated by default.
revoke all on public.subscription_plans, public.organizations, public.organization_settings,
  public.profiles, public.platform_admins, public.branches, public.teams,
  public.organization_members, public.invitations, public.organization_subscriptions,
  public.subscription_usage, public.platform_announcements
from anon, authenticated;

alter table public.subscription_plans enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.branches enable row level security;
alter table public.teams enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations enable row level security;
alter table public.organization_subscriptions enable row level security;
alter table public.subscription_usage enable row level security;
alter table public.platform_announcements enable row level security;

-- ---------------------------------------------------------------------------
-- subscription_plans: public catalogue of plans; only platform admins edit.
-- ---------------------------------------------------------------------------
grant select on public.subscription_plans to anon, authenticated;
grant insert, update, delete on public.subscription_plans to authenticated;

create policy "plans: anyone reads public plans" on public.subscription_plans
  for select to anon, authenticated
  using (is_public and archived_at is null);
create policy "plans: members read their own plan" on public.subscription_plans
  for select to authenticated
  using (id in (select s.plan_id from public.organization_subscriptions s where s.organization_id in (select public.my_org_ids())));
create policy "plans: platform admins manage" on public.subscription_plans
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- organizations
-- ---------------------------------------------------------------------------
grant select on public.organizations to authenticated;
grant update (
  name, legal_name, logo_path, email, phone, website,
  address_line1, address_line2, city, state, state_code, postal_code,
  gstin, pan, timezone, business_category, onboarding_step, onboarding_completed_at
) on public.organizations to authenticated;

create policy "organizations: members read" on public.organizations
  for select to authenticated
  using ((select public.is_org_member(id)) or (select public.is_platform_admin()));
create policy "organizations: owner and admin update" on public.organizations
  for update to authenticated
  using ((select public.has_org_role(id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- organization_settings
-- ---------------------------------------------------------------------------
grant select on public.organization_settings to authenticated;
grant update (
  quotation_prefix, quotation_number_format, quotation_seq_padding, allow_manual_numbering,
  default_validity_days, default_terms, default_payment_terms, prices_include_tax,
  round_off_total, default_tax_rate, minimum_margin_percent, brand_color, pdf_template, signature_label
) on public.organization_settings to authenticated;

create policy "settings: members read" on public.organization_settings
  for select to authenticated
  using ((select public.is_org_member(organization_id)));
create policy "settings: owner and admin update" on public.organization_settings
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- profiles: own profile, plus colleagues' names in shared organizations.
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_path, default_organization_id) on public.profiles to authenticated;

create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));
create policy "profiles: read colleagues" on public.profiles
  for select to authenticated
  using (exists (
    select 1 from public.organization_members m
    where m.user_id = profiles.id and m.organization_id in (select public.my_org_ids())
  ));
create policy "profiles: platform admins read" on public.profiles
  for select to authenticated
  using ((select public.is_platform_admin()));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (
    id = (select auth.uid())
    and (default_organization_id is null or (select public.is_org_member(default_organization_id)))
  );

-- ---------------------------------------------------------------------------
-- platform_admins: a user may only see whether they themselves are one.
-- ---------------------------------------------------------------------------
grant select on public.platform_admins to authenticated;
create policy "platform_admins: read self" on public.platform_admins
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- branches and teams (Business plan feature)
-- ---------------------------------------------------------------------------
grant select, insert, update on public.branches, public.teams to authenticated;

create policy "branches: members read" on public.branches
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "branches: admins insert" on public.branches
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'branches'))
  );
create policy "branches: admins update" on public.branches
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

create policy "teams: members read" on public.teams
  for select to authenticated using ((select public.is_org_member(organization_id)));
create policy "teams: admins insert" on public.teams
  for insert to authenticated
  with check (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    and (select public.org_has_feature(organization_id, 'teams'))
  );
create policy "teams: admins update" on public.teams
  for update to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])))
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

-- ---------------------------------------------------------------------------
-- organization_members: readable by colleagues; changed only via functions below.
-- ---------------------------------------------------------------------------
grant select on public.organization_members to authenticated;
create policy "members: colleagues read" on public.organization_members
  for select to authenticated
  using (organization_id in (select public.my_org_ids()) or (select public.is_platform_admin()));
-- A user can always see their own memberships (to list organizations they belong to, even disabled ones).
create policy "members: read own memberships" on public.organization_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create trigger enforce_user_limit before insert or update of status on public.organization_members
  for each row execute function private.enforce_user_limit();

-- ---------------------------------------------------------------------------
-- invitations: owners and admins manage; admins cannot invite admins.
-- ---------------------------------------------------------------------------
grant select, insert on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;

create policy "invitations: admins read" on public.invitations
  for select to authenticated
  using ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));
create policy "invitations: admins create" on public.invitations
  for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and accepted_at is null and accepted_by is null and revoked_at is null
    and expires_at <= now() + interval '30 days'
    and (
      (select public.has_org_role(organization_id, array['owner']::public.org_role[]))
      or ((select public.has_org_role(organization_id, array['admin']::public.org_role[])) and role in ('manager', 'sales_executive'))
    )
  );
create policy "invitations: admins revoke" on public.invitations
  for update to authenticated
  using (
    accepted_at is null
    and (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
  )
  with check ((select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])));

create trigger enforce_user_limit before insert on public.invitations
  for each row execute function private.enforce_user_limit();

-- ---------------------------------------------------------------------------
-- Subscriptions, usage, announcements: read-only for organizations.
-- Changes come from the server (Razorpay webhooks) or platform admins.
-- ---------------------------------------------------------------------------
grant select on public.organization_subscriptions, public.subscription_usage, public.platform_announcements to authenticated;
grant insert, update, delete on public.organization_subscriptions, public.platform_announcements to authenticated;

create policy "subscriptions: members read" on public.organization_subscriptions
  for select to authenticated
  using ((select public.is_org_member(organization_id)));
create policy "subscriptions: platform admins manage" on public.organization_subscriptions
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

create policy "usage: owners and admins read" on public.subscription_usage
  for select to authenticated
  using (
    (select public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
    or (select public.is_platform_admin())
  );

create policy "announcements: signed-in users read live" on public.platform_announcements
  for select to authenticated
  using (starts_at <= now() and (ends_at is null or ends_at > now()));
create policy "announcements: platform admins manage" on public.platform_announcements
  for all to authenticated
  using ((select public.is_platform_admin()))
  with check ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- Controlled write functions
-- ---------------------------------------------------------------------------

-- Creates an organization with its settings, owner membership and trial subscription.
create or replace function public.create_organization(p_name text, p_business_category text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org_id uuid;
  v_plan public.subscription_plans;
  v_base text;
  v_slug text;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_uid is null then
    raise exception 'You must be signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'Please verify your email address first' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Business name must be between 2 and 120 characters' using errcode = '22023';
  end if;
  if (select count(*) from public.organization_members m where m.user_id = v_uid and m.role = 'owner') >= 5 then
    raise exception 'You can own at most 5 organizations' using errcode = '42501';
  end if;

  select * into v_plan from public.subscription_plans
  where is_default_trial and archived_at is null limit 1;
  if v_plan.id is null then
    raise exception 'No trial plan is configured. Contact support.' using errcode = 'P0001';
  end if;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  v_base := left(case when char_length(v_base) < 2 then 'org' else v_base end, 48);
  v_slug := v_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  insert into public.organizations (name, slug, business_category, created_by, email)
  values (v_name, trim(both '-' from v_slug), nullif(btrim(coalesce(p_business_category, '')), ''), v_uid,
          (select lower(u.email) from auth.users u where u.id = v_uid))
  returning id into v_org_id;

  insert into public.organization_settings (organization_id) values (v_org_id);

  insert into public.organization_subscriptions (organization_id, plan_id, status, trial_ends_at, current_period_start, current_period_end)
  values (v_org_id, v_plan.id, 'trialing', now() + make_interval(days => v_plan.trial_days), now(), now() + make_interval(days => v_plan.trial_days));

  insert into public.organization_members (organization_id, user_id, role, status)
  values (v_org_id, v_uid, 'owner', 'active');

  update public.profiles set default_organization_id = v_org_id where id = v_uid;

  return v_org_id;
end;
$$;

-- What an invitation link shows before the person signs in. Reveals nothing without the token.
create or replace function public.get_invitation_preview(p_token text)
returns table (organization_name text, email text, role public.org_role, expires_at timestamptz, state text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, i.email, i.role, i.expires_at,
    case
      when i.revoked_at is not null then 'revoked'
      when i.accepted_at is not null then 'accepted'
      when i.expires_at <= now() then 'expired'
      when o.status <> 'active' or o.deleted_at is not null then 'unavailable'
      else 'pending'
    end
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  where p_token is not null
    and char_length(p_token) between 32 and 128
    and i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations;
begin
  if v_uid is null then
    raise exception 'You must be signed in' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'Please verify your email address first' using errcode = '42501';
  end if;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  for update;

  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.expires_at <= now() then
    raise exception 'This invitation is invalid or has expired' using errcode = 'P0002';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used' using errcode = 'P0002';
  end if;
  if v_inv.email <> v_email then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organizations o where o.id = v_inv.organization_id and o.status = 'active' and o.deleted_at is null) then
    raise exception 'This organization is not available' using errcode = '42501';
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;

  insert into public.organization_members (organization_id, user_id, role, status, invited_by)
  values (v_inv.organization_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  on conflict (organization_id, user_id) do update
    set status = 'active', role = case when public.organization_members.role = 'owner' then 'owner'::public.org_role else excluded.role end;

  update public.profiles set default_organization_id = coalesce(default_organization_id, v_inv.organization_id) where id = v_uid;

  return v_inv.organization_id;
end;
$$;

-- Owners can change anyone else's role (except to owner). Admins can change
-- managers and sales executives, and only between those two roles.
create or replace function public.change_member_role(p_member_id uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
  v_actor_role public.org_role;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  v_actor_role := public.current_org_role(v_target.organization_id);

  if p_role = 'owner' then
    raise exception 'Use ownership transfer to make someone the owner' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    raise exception 'You cannot change your own role' using errcode = '42501';
  end if;
  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'You do not have permission to change roles' using errcode = '42501';
  end if;
  if v_target.role = 'owner' then
    raise exception 'The owner''s role cannot be changed' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and (v_target.role = 'admin' or p_role = 'admin') then
    raise exception 'Only the owner can manage admins' using errcode = '42501';
  end if;

  update public.organization_members set role = p_role where id = p_member_id;
end;
$$;

create or replace function public.set_member_status(p_member_id uuid, p_status public.member_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
  v_actor_role public.org_role;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  v_actor_role := public.current_org_role(v_target.organization_id);

  if v_actor_role is null or v_actor_role not in ('owner', 'admin') then
    raise exception 'You do not have permission to manage members' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  if v_target.role = 'owner' then
    raise exception 'The owner cannot be disabled' using errcode = '42501';
  end if;
  if v_actor_role = 'admin' and v_target.role = 'admin' then
    raise exception 'Only the owner can manage admins' using errcode = '42501';
  end if;

  update public.organization_members set status = p_status where id = p_member_id;
end;
$$;

create or replace function public.transfer_ownership(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.organization_members;
begin
  select * into v_target from public.organization_members where id = p_member_id for update;
  if v_target.id is null or v_target.status <> 'active' then
    raise exception 'Member not found or not active' using errcode = 'P0002';
  end if;
  if public.current_org_role(v_target.organization_id) is distinct from 'owner' then
    raise exception 'Only the owner can transfer ownership' using errcode = '42501';
  end if;
  if v_target.user_id = v_uid then
    return;
  end if;
  update public.organization_members set role = 'admin'
    where organization_id = v_target.organization_id and user_id = v_uid;
  update public.organization_members set role = 'owner' where id = p_member_id;
end;
$$;

revoke all on function public.create_organization(text, text) from public, anon;
revoke all on function public.accept_invitation(text) from public, anon;
revoke all on function public.change_member_role(uuid, public.org_role) from public, anon;
revoke all on function public.set_member_status(uuid, public.member_status) from public, anon;
revoke all on function public.transfer_ownership(uuid) from public, anon;
revoke all on function public.get_invitation_preview(text) from public;
grant execute on function public.create_organization(text, text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.change_member_role(uuid, public.org_role) to authenticated;
grant execute on function public.set_member_status(uuid, public.member_status) to authenticated;
grant execute on function public.transfer_ownership(uuid) to authenticated;
grant execute on function public.get_invitation_preview(text) to anon, authenticated;

-- Trigger functions must never be callable directly.
revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.handle_user_email_change() from public, anon, authenticated;
revoke all on function private.enforce_user_limit() from public, anon, authenticated;
