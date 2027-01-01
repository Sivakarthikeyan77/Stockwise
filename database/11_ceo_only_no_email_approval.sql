-- StockWise: CEO-only registration approval; email verification is not part of access approval.
-- Apply AFTER database/08_registration_approval_workflow.sql.
-- This migration preserves existing approved accounts and does not reset business data.

-- Existing trusted accounts stay approved. Only legacy pending-email requests are moved
-- into the CEO approval queue; no existing approved role is changed.
update public.user_roles
set approval_status = 'pending_approval', updated_at = now()
where approval_status = 'pending_email' and role <> 'owner';

-- Portal access depends only on CEO approval, not email_confirmed_at.
create or replace function public.current_stockwise_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.user_roles
  where user_id = auth.uid()
    and approval_status = 'approved'
  limit 1;
$$;

-- Every self-registration enters the CEO queue immediately.
create or replace function public.stockwise_register_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requested text;
begin
  v_requested := coalesce(new.raw_user_meta_data->>'requested_role', 'billing_employee');
  if v_requested not in ('manager', 'restocking_employee', 'billing_employee') then
    v_requested := 'billing_employee';
  end if;

  insert into public.admins(id, full_name, email)
  values (new.id, nullif(trim(new.raw_user_meta_data->>'full_name'), ''), new.email)
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email;

  insert into public.user_roles(user_id, role, requested_role, approval_status, assigned_by, approved_by, approved_at)
  values (new.id, v_requested, v_requested, 'pending_approval', null, null, null)
  on conflict (user_id) do update
    set requested_role = excluded.requested_role,
        role = excluded.role,
        approval_status = 'pending_approval',
        approved_by = null,
        approved_at = null,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists stockwise_default_role_after_signup on auth.users;
drop trigger if exists stockwise_registration_profile_after_signup on auth.users;
create trigger stockwise_registration_profile_after_signup
after insert on auth.users
for each row execute function public.stockwise_register_profile();

-- Email confirmation updates are deliberately not used to move or approve registrations.
drop trigger if exists stockwise_email_verified on auth.users;

-- Only the CEO/Owner can read other users' role and approval records.
drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read
on public.user_roles
for select to authenticated
using (user_id = auth.uid() or public.current_stockwise_role() = 'owner');

-- Approval RPC: CEO only, no email verification check.
create or replace function public.stockwise_approve_registration(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_requested text;
begin
  v_actor := public.current_stockwise_role();
  if coalesce(v_actor, '') <> 'owner' then
    raise exception 'Only the CEO/Owner can approve registrations';
  end if;

  select requested_role
    into v_requested
  from public.user_roles
  where user_id = p_user_id
    and approval_status = 'pending_approval';

  if v_requested is null then
    raise exception 'No pending registration was found';
  end if;
  if v_requested not in ('manager', 'restocking_employee', 'billing_employee') then
    raise exception 'Invalid requested portal role';
  end if;

  update public.user_roles
  set role = v_requested,
      approval_status = 'approved',
      approved_by = auth.uid(),
      approved_at = now(),
      rejection_reason = null,
      assigned_by = auth.uid(),
      updated_at = now()
  where user_id = p_user_id;

  insert into public.activity_logs(action, entity, details)
  values ('registration_approved', 'employee', p_user_id::text || ' approved as ' || v_requested);
end;
$$;

-- Rejection RPC: CEO only.
create or replace function public.stockwise_reject_registration(p_user_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_requested text;
begin
  v_actor := public.current_stockwise_role();
  if coalesce(v_actor, '') <> 'owner' then
    raise exception 'Only the CEO/Owner can reject registrations';
  end if;

  select requested_role
    into v_requested
  from public.user_roles
  where user_id = p_user_id
    and approval_status = 'pending_approval';

  if v_requested is null then
    raise exception 'No pending registration was found';
  end if;

  update public.user_roles
  set approval_status = 'rejected',
      rejection_reason = left(coalesce(p_reason, 'Not approved by CEO'), 500),
      updated_at = now()
  where user_id = p_user_id;

  insert into public.activity_logs(action, entity, details)
  values ('registration_rejected', 'employee', p_user_id::text || ' registration rejected');
end;
$$;

-- Employee role changes and suspension are also restricted to the CEO.
create or replace function public.stockwise_set_employee_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_target text;
  v_status text;
begin
  v_actor := public.current_stockwise_role();
  if coalesce(v_actor, '') <> 'owner' then
    raise exception 'Only the CEO/Owner can change employee access';
  end if;

  select role, approval_status into v_target, v_status
  from public.user_roles
  where user_id = p_user_id;

  if v_target is null or v_target = 'owner' then
    raise exception 'Cannot change this account';
  end if;
  if v_status not in ('approved', 'suspended') then
    raise exception 'Only an already-approved employee can have access restored';
  end if;

  update public.user_roles
  set approval_status = case when p_active then 'approved' else 'suspended' end,
      updated_at = now()
  where user_id = p_user_id;
end;
$$;

create or replace function public.assign_stockwise_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
begin
  v_actor := public.current_stockwise_role();
  if coalesce(v_actor, '') <> 'owner' then
    raise exception 'Only the CEO/Owner can change employee portal roles';
  end if;
  if p_role not in ('owner', 'manager', 'restocking_employee', 'billing_employee') then
    raise exception 'Invalid portal role';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You cannot change your own portal authority';
  end if;
  if not exists (select 1 from public.user_roles where user_id = p_user_id and approval_status in ('approved', 'suspended')) then
    raise exception 'Only an existing employee account can be reassigned';
  end if;
  if p_role = 'owner' and exists (
    select 1 from public.user_roles
    where role = 'owner' and user_id <> p_user_id and approval_status = 'approved'
  ) then
    raise exception 'StockWise supports one active CEO account';
  end if;

  update public.user_roles
  set role = p_role,
      requested_role = p_role,
      approval_status = 'approved',
      approved_by = auth.uid(),
      approved_at = now(),
      assigned_by = auth.uid(),
      updated_at = now()
  where user_id = p_user_id;

  insert into public.activity_logs(action, entity, details)
  values ('role_changed', 'employee', p_user_id::text || ' assigned ' || p_role);
end;
$$;

revoke execute on function public.stockwise_approve_registration(uuid) from public, anon;
revoke execute on function public.stockwise_reject_registration(uuid, text) from public, anon;
revoke execute on function public.stockwise_set_employee_active(uuid, boolean) from public, anon;
revoke execute on function public.assign_stockwise_role(uuid, text) from public, anon;
grant execute on function public.stockwise_approve_registration(uuid) to authenticated;
grant execute on function public.stockwise_reject_registration(uuid, text) to authenticated;
grant execute on function public.stockwise_set_employee_active(uuid, boolean) to authenticated;
grant execute on function public.assign_stockwise_role(uuid, text) to authenticated;

-- Keep role lookup available to the authenticated application.
grant execute on function public.current_stockwise_role() to authenticated;
