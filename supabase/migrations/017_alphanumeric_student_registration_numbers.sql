begin;

create or replace function public.generate_student_registration_number() returns text
language plpgsql security definer set search_path = public as $$
declare
  candidate text;
begin
  loop
    candidate := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    if candidate ~ '[A-F]'
      and candidate ~ '[0-9]'
      and not exists (
        select 1 from public.students where registration_number = candidate
      ) then
      return candidate;
    end if;
  end loop;
end;
$$;

-- Convert existing numeric matricules before requiring the new format.
do $$
declare
  student_id uuid;
begin
  for student_id in
    select id from public.students
    where registration_number is null
      or registration_number !~ '^[A-F0-9]{8}$'
      or registration_number !~ '[A-F]'
      or registration_number !~ '[0-9]'
  loop
    update public.students
    set registration_number = public.generate_student_registration_number()
    where id = student_id;
  end loop;
end;
$$;

alter table public.students drop constraint if exists students_registration_number_check;
alter table public.students add constraint students_registration_number_check
  check (registration_number ~ '^[A-F0-9]{8}$' and registration_number ~ '[A-F]' and registration_number ~ '[0-9]');
alter table public.students alter column registration_number set not null;

create or replace function public.assign_student_registration_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.registration_number := public.generate_student_registration_number();
  return new;
end;
$$;

commit;
