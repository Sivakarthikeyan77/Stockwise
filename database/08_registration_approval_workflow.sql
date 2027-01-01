-- StockWise registration, verified-email and approval workflow.
-- Apply after migrations 01 through 07. Never expose a Supabase service-role key in the browser.

alter table public.user_roles
  add column if not exists requested_role text check (requested_role in ('owner','manager','restocking_employee','billing_employee')),
  add column if not exists approval_status text not null default 'approved' check (approval_status in ('pending_email','pending_approval','approved','rejected','suspended')),
  add column if not exists approved_by uuid references auth.users(id),
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text;

-- Preserve existing trusted accounts, but new registrations are never auto-approved.
update public.user_roles set requested_role = role where requested_role is null;
update public.user_roles set approval_status = 'approved', approved_at = coalesce(approved_at, now())
where approval_status is null or approval_status = 'pending_email';

create or replace function public.current_stockwise_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.user_roles
  where user_id = auth.uid() and approval_status = 'approved'
    and exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null)
  limit 1;
$$;

create or replace function public.stockwise_register_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_requested text;
begin
  v_requested := coalesce(new.raw_user_meta_data->>'requested_role', 'billing_employee');
  if v_requested not in ('manager','restocking_employee','billing_employee') then v_requested := 'billing_employee'; end if;
  insert into public.admins(id, full_name, email)
  values (new.id, nullif(trim(new.raw_user_meta_data->>'full_name'), ''), new.email)
  on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;
  insert into public.user_roles(user_id, role, requested_role, approval_status, assigned_by, approved_by, approved_at)
  values (new.id, v_requested, v_requested, case when new.email_confirmed_at is null then 'pending_email' else 'pending_approval' end, null, null, null)
  on conflict (user_id) do update set requested_role = excluded.requested_role,
    role = excluded.role, approval_status = excluded.approval_status, approved_by = null, approved_at = null;
  return new;
end $$;

drop trigger if exists stockwise_default_role_after_signup on auth.users;
drop trigger if exists stockwise_registration_profile_after_signup on auth.users;
create trigger stockwise_registration_profile_after_signup after insert on auth.users
for each row execute function public.stockwise_register_profile();

create or replace function public.stockwise_sync_email_verification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.user_roles set approval_status = 'pending_approval'
    where user_id = new.id and approval_status = 'pending_email';
  end if;
  return new;
end $$;
drop trigger if exists stockwise_email_verified on auth.users;
create trigger stockwise_email_verified after update of email_confirmed_at on auth.users
for each row execute function public.stockwise_sync_email_verification();

create or replace function public.stockwise_approve_registration(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor text; v_requested text; v_verified boolean;
begin
  v_actor := public.current_stockwise_role();
  if v_actor not in ('owner','manager') then raise exception 'Only the CEO/Owner or an approved Manager can approve registrations'; end if;
  select requested_role, exists(select 1 from auth.users where id = p_user_id and email_confirmed_at is not null)
    into v_requested, v_verified from public.user_roles where user_id = p_user_id and approval_status in ('pending_approval','pending_email');
  if v_requested is null then raise exception 'No pending registration was found'; end if;
  if not v_verified then raise exception 'The applicant must verify their email before approval'; end if;
  if v_actor = 'manager' and v_requested not in ('billing_employee','restocking_employee') then
    raise exception 'Managers may approve only Billing and Restocking Employee accounts';
  end if;
  update public.user_roles set role = v_requested, approval_status = 'approved', approved_by = auth.uid(), approved_at = now(), rejection_reason = null, assigned_by = auth.uid(), updated_at = now()
    where user_id = p_user_id;
  insert into public.activity_logs(action, entity, details) values ('registration_approved','employee',p_user_id::text || ' approved as ' || v_requested);
end $$;

create or replace function public.stockwise_reject_registration(p_user_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor text; v_requested text;
begin
  v_actor := public.current_stockwise_role();
  if v_actor not in ('owner','manager') then raise exception 'Not authorised to reject registrations'; end if;
  select requested_role into v_requested from public.user_roles where user_id = p_user_id and approval_status = 'pending_approval';
  if v_requested is null then raise exception 'No verified pending registration was found'; end if;
  if v_actor = 'manager' and v_requested not in ('billing_employee','restocking_employee') then raise exception 'Managers cannot reject manager registrations'; end if;
  update public.user_roles set approval_status = 'rejected', rejection_reason = left(coalesce(p_reason,'Not approved'),500), updated_at = now() where user_id = p_user_id;
end $$;

create or replace function public.stockwise_set_employee_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor text; v_target text;
begin
  v_actor := public.current_stockwise_role();
  select role into v_target from public.user_roles where user_id = p_user_id;
  if v_actor not in ('owner','manager') then raise exception 'Not authorised to manage employees'; end if;
  if v_target is null or v_target = 'owner' then raise exception 'Cannot change this account'; end if;
  if v_actor = 'manager' and v_target not in ('billing_employee','restocking_employee') then raise exception 'Managers may manage only Billing and Restocking Employees'; end if;
  update public.user_roles set approval_status = case when p_active then 'approved' else 'suspended' end, updated_at = now() where user_id = p_user_id;
end $$;

-- Only approved actors can see pending requests. No direct client writes to role/approval state.
alter table public.user_roles enable row level security;
drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read on public.user_roles for select to authenticated
using (user_id = auth.uid() or public.current_stockwise_role() in ('owner','manager'));
drop policy if exists user_roles_owner_write on public.user_roles;
create policy user_roles_owner_write on public.user_roles for all to authenticated
using (public.current_stockwise_role() = 'owner') with check (public.current_stockwise_role() = 'owner');
revoke insert, update, delete on public.user_roles from authenticated, anon;
grant select on public.user_roles to authenticated;
revoke execute on function public.stockwise_approve_registration(uuid) from public, anon;
revoke execute on function public.stockwise_reject_registration(uuid,text) from public, anon;
revoke execute on function public.stockwise_set_employee_active(uuid,boolean) from public, anon;
grant execute on function public.stockwise_approve_registration(uuid) to authenticated;
grant execute on function public.stockwise_reject_registration(uuid,text) to authenticated;
grant execute on function public.stockwise_set_employee_active(uuid,boolean) to authenticated;

-- Reissue the existing role assignment RPC with explicit verified-email and hierarchy checks.
create or replace function public.assign_stockwise_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor text; v_target text; v_verified boolean;
begin
  v_actor := public.current_stockwise_role();
  if v_actor not in ('owner','manager') then raise exception 'Not authorised to manage portal roles'; end if;
  if p_role not in ('owner','manager','restocking_employee','billing_employee') then raise exception 'Invalid portal role'; end if;
  select role into v_target from public.user_roles where user_id = p_user_id;
  select exists(select 1 from auth.users where id = p_user_id and email_confirmed_at is not null) into v_verified;
  if not v_verified then raise exception 'The employee must verify their email before portal access is assigned'; end if;
  if v_actor = 'manager' and p_role not in ('restocking_employee','billing_employee') then raise exception 'Managers may assign only Billing and Restocking Employee roles'; end if;
  if v_actor = 'manager' and v_target not in ('restocking_employee','billing_employee') then raise exception 'Managers cannot change owner or manager accounts'; end if;
  if p_role = 'owner' and v_actor <> 'owner' then raise exception 'Only the CEO/Owner can grant CEO authority'; end if;
  if p_role = 'owner' and exists(select 1 from public.user_roles where role = 'owner' and user_id <> p_user_id and approval_status = 'approved') then raise exception 'StockWise supports one active CEO account'; end if;
  if p_user_id = auth.uid() then raise exception 'You cannot change your own portal authority'; end if;
  update public.user_roles set role = p_role, requested_role = p_role, approval_status = 'approved', approved_by = auth.uid(), approved_at = now(), assigned_by = auth.uid(), updated_at = now()
    where user_id = p_user_id;
  if not found then raise exception 'Account not found'; end if;
  insert into public.activity_logs(action, entity, details) values ('role_changed','employee',p_user_id::text || ' assigned ' || p_role);
end $$;
revoke execute on function public.assign_stockwise_role(uuid,text) from public, anon;
grant execute on function public.assign_stockwise_role(uuid,text) to authenticated;
