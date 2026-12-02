begin;

create table public.class_attendance (
  class_id uuid not null references public.classes(id) on delete cascade,
  attendance_date date not null,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null check (status in ('present', 'absent', 'sick')),
  primary key (class_id, attendance_date, student_id)
);

alter table public.class_attendance enable row level security;

create policy "Direction reads attendance" on public.class_attendance
for select to authenticated using (public.current_role() in ('direction', 'principal_admin'));

create policy "Direction records attendance" on public.class_attendance
for insert to authenticated with check (public.current_role() in ('direction', 'principal_admin'));

create policy "Direction corrects attendance" on public.class_attendance
for update to authenticated using (public.current_role() in ('direction', 'principal_admin'))
with check (public.current_role() in ('direction', 'principal_admin'));

-- An existing register remains editable after a pupil leaves or moves class.
create function public.check_attendance_enrollment() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (
    select 1 from public.students
    where id = new.student_id and class_id = new.class_id and status = 'Actif' and enrolled_at <= new.attendance_date
  ) then
    raise exception 'Élève non actif dans cette classe.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_attendance_enrollment
after insert on public.class_attendance
for each row execute function public.check_attendance_enrollment();

-- Supabase projects may give table privileges through default grants.
revoke all on public.class_attendance from public, anon, authenticated;
grant select, insert on public.class_attendance to authenticated;
grant update (status, class_id, attendance_date, student_id) on public.class_attendance to authenticated;

create function public.keep_attendance_identity() returns trigger
language plpgsql set search_path = public as $$
begin
  if row(new.class_id, new.attendance_date, new.student_id)
    is distinct from row(old.class_id, old.attendance_date, old.student_id) then
    raise exception 'La classe, la date et l’élève d’un relevé sont fixes.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger keep_attendance_identity
before update on public.class_attendance
for each row execute function public.keep_attendance_identity();

commit;
