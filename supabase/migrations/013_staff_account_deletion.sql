begin;

alter table public.profiles
  add column if not exists archived_at timestamptz,
  add column if not exists auth_removed_at timestamptz;

create or replace function public.current_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and archived_at is null
$$;

alter policy "Authenticated staff can read profiles" on public.profiles
  using (public.current_role() is not null);
alter policy "Staff read finance" on public.financial_transactions
  using (public.current_role() is not null);
alter policy "Staff read school requests" on public.school_requests
  using (public.current_role() is not null);
alter policy "Users read own notifications" on public.notifications
  using (user_id = auth.uid() and public.current_role() is not null);
alter policy "Users mark own notifications read" on public.notifications
  using (user_id = auth.uid() and public.current_role() is not null)
  with check (user_id = auth.uid() and public.current_role() is not null);

alter policy "Principal admins create staff" on public.profiles
  with check (public.is_principal_admin() and archived_at is null and auth_removed_at is null);
alter policy "Principal admins update staff" on public.profiles
  using (public.is_principal_admin() and archived_at is null)
  with check (public.is_principal_admin() and archived_at is null and auth_removed_at is null);

create or replace function public.archive_staff_account(target_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  actor_id uuid := auth.uid();
  target_removed_at timestamptz;
begin
  -- Serialize deletions and recheck the actor after acquiring the lock.
  perform pg_advisory_xact_lock(hashtext('glory_house_archive_staff_account'));
  if not exists (
    select 1 from public.profiles where id = actor_id
      and role = 'principal_admin' and archived_at is null
  ) or actor_id = target_id then
    raise insufficient_privilege using message = 'Suppression de compte non autorisée.';
  end if;

  select auth_removed_at into target_removed_at from public.profiles where id = target_id;
  if not found then return false; end if;
  if target_removed_at is not null then return false; end if;

  update public.profiles set archived_at = now()
    where id = target_id and archived_at is null;
  return true;
end;
$$;

revoke all on function public.archive_staff_account(uuid) from public, anon, authenticated;
grant execute on function public.archive_staff_account(uuid) to authenticated;

commit;
