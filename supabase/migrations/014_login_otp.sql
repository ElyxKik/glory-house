begin;

create table public.login_otp_challenges (
  email text primary key check (char_length(email) <= 254),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now()
);

create table public.password_recovery_otp_challenges (
  email text primary key check (char_length(email) <= 254),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now()
);

alter table public.login_otp_challenges enable row level security;
alter table public.password_recovery_otp_challenges enable row level security;
revoke all on public.login_otp_challenges from public, anon, authenticated;
revoke all on public.password_recovery_otp_challenges from public, anon, authenticated;
grant select, insert, update, delete on public.login_otp_challenges to service_role;
grant select, insert, update, delete on public.password_recovery_otp_challenges to service_role;

commit;
