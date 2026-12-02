begin;

create sequence public.student_registration_number_seq as integer
  minvalue 1 maxvalue 99999999 no cycle;

alter table public.students add column registration_number text unique
  check (registration_number ~ '^[0-9]{8}$');

alter sequence public.student_registration_number_seq
  owned by public.students.registration_number;

revoke all on sequence public.student_registration_number_seq from public, anon, authenticated;
grant usage on sequence public.student_registration_number_seq to authenticated, service_role;

create function public.assign_student_registration_number() returns trigger
language plpgsql set search_path = public as $$
begin
  new.registration_number := lpad(nextval('public.student_registration_number_seq')::text, 8, '0');
  return new;
end;
$$;

create trigger assign_student_registration_number
before insert on public.students
for each row execute function public.assign_student_registration_number();

commit;
