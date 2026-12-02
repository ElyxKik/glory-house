alter table public.students add column guardian_email text
  check (guardian_email is null or char_length(guardian_email) <= 254);
