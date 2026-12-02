begin;

create or replace function public.assign_student_registration_number() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  candidate text;
begin
  if new.registration_number is not null then
    return new;
  end if;

  loop
    candidate := lpad(floor(random() * 100000000)::bigint::text, 8, '0');
    exit when not exists (
      select 1 from public.students where registration_number = candidate
    );
    perform pg_sleep(0.001);
  end loop;

  new.registration_number := candidate;
  return new;
end;
$$;

commit;
