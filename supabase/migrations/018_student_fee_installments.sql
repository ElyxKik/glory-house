begin;

create table public.student_fee_schedules (
  student_id uuid primary key references public.students(id) on delete cascade,
  installment_1_amount numeric(12,2) not null check (installment_1_amount >= 0),
  installment_2_amount numeric(12,2) not null check (installment_2_amount >= 0),
  installment_3_amount numeric(12,2) not null check (installment_3_amount >= 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (installment_1_amount + installment_2_amount + installment_3_amount > 0)
);

create table public.student_fee_payment_allocations (
  transaction_id uuid not null references public.financial_transactions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  installment_no smallint not null check (installment_no between 1 and 3),
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  primary key (transaction_id, installment_no)
);

create index student_fee_payment_allocations_student_idx
  on public.student_fee_payment_allocations(student_id, installment_no);

alter table public.student_fee_schedules enable row level security;
alter table public.student_fee_payment_allocations enable row level security;

revoke all on public.student_fee_schedules from public, anon, authenticated;
grant select, update on public.student_fee_schedules to authenticated;
create policy "Finance and admins read student fee schedules" on public.student_fee_schedules
  for select to authenticated using (public.current_role() in ('finance', 'principal_admin'));
create policy "Finance updates student fee schedules" on public.student_fee_schedules
  for update to authenticated using (public.current_role() = 'finance')
  with check (public.current_role() = 'finance');

revoke all on public.student_fee_payment_allocations from public, anon, authenticated;
grant select on public.student_fee_payment_allocations to authenticated;
create policy "Finance and admins read fee allocations" on public.student_fee_payment_allocations
  for select to authenticated using (public.current_role() in ('finance', 'principal_admin'));

create or replace function public.create_student_fee_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  class_level text;
begin
  select level into class_level from public.classes where id = new.class_id;
  if class_level in ('Crèche', 'Maternelle', 'Primaire') then
    insert into public.student_fee_schedules(student_id, installment_1_amount, installment_2_amount, installment_3_amount)
    values (new.id, 300, 200, 100);
  elsif class_level = 'Humanité' then
    insert into public.student_fee_schedules(student_id, installment_1_amount, installment_2_amount, installment_3_amount)
    values (new.id, 350, 200, 100);
  end if;
  return new;
end;
$$;

create trigger create_student_fee_schedule
after insert on public.students
for each row execute function public.create_student_fee_schedule();

-- Initialize plans for pupils already enrolled when this migration is applied.
insert into public.student_fee_schedules(student_id, installment_1_amount, installment_2_amount, installment_3_amount)
select s.id,
  case when c.level = 'Humanité' then 350 else 300 end,
  200,
  100
from public.students s
join public.classes c on c.id = s.class_id
on conflict (student_id) do nothing;

-- Attribute previously recorded USD tuition payments to installments in order.
do $$
declare
  pupil record;
  payment record;
  due numeric[];
  paid numeric[];
  remaining numeric;
  installment_remaining numeric;
  allocation numeric;
  installment integer;
begin
  for pupil in select student_id from public.student_fee_schedules loop
    select array[installment_1_amount, installment_2_amount, installment_3_amount]
      into due from public.student_fee_schedules where student_id = pupil.student_id;
    paid := array[0::numeric, 0::numeric, 0::numeric];
    for payment in
      select id, amount from public.financial_transactions
      where student_id = pupil.student_id and category = 'Paiement élève'
        and kind = 'income' and status = 'approved' and currency = 'USD'
      order by created_at, id
    loop
      remaining := payment.amount;
      for installment in 1..3 loop
        installment_remaining := greatest(due[installment] - paid[installment], 0);
        allocation := least(remaining, installment_remaining);
        if allocation > 0 then
          insert into public.student_fee_payment_allocations(transaction_id, student_id, installment_no, amount)
          values (payment.id, pupil.student_id, installment, allocation);
          paid[installment] := paid[installment] + allocation;
          remaining := remaining - allocation;
        end if;
        exit when remaining <= 0;
      end loop;
    end loop;
  end loop;
end;
$$;

create or replace function public.record_student_fee_payment(
  p_student_id uuid,
  p_amount numeric,
  p_label text,
  p_created_by uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pupil record;
  schedule record;
  payment_id uuid;
  due numeric[];
  paid numeric[];
  remaining numeric;
  installment_remaining numeric;
  allocation numeric;
  installment integer;
begin
  if public.current_role() <> 'finance' or auth.uid() is distinct from p_created_by then
    raise exception 'Permission refusée.' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Le montant du paiement doit être supérieur à zéro.' using errcode = '22023';
  end if;
  if p_label is null or char_length(trim(p_label)) = 0 or char_length(p_label) > 200 then
    raise exception 'Renseignez un libellé valide.' using errcode = '22023';
  end if;

  select s.id, s.full_name, c.name as class_name
    into pupil
    from public.students s join public.classes c on c.id = s.class_id
    where s.id = p_student_id for update of s;
  if not found then raise exception 'Élève ou classe introuvable.' using errcode = 'P0002'; end if;

  select * into schedule from public.student_fee_schedules where student_id = p_student_id for update;
  if not found then raise exception 'Échéancier des frais scolaires indisponible pour ce degré.' using errcode = 'P0002'; end if;
  due := array[schedule.installment_1_amount, schedule.installment_2_amount, schedule.installment_3_amount];

  select array[
    coalesce(sum(amount) filter (where installment_no = 1), 0),
    coalesce(sum(amount) filter (where installment_no = 2), 0),
    coalesce(sum(amount) filter (where installment_no = 3), 0)
  ] into paid from public.student_fee_payment_allocations where student_id = p_student_id;

  if p_amount > due[1] + due[2] + due[3] - paid[1] - paid[2] - paid[3] then
    raise exception 'Le paiement dépasse le solde restant des frais scolaires.' using errcode = '22023';
  end if;

  insert into public.financial_transactions(label, category, student_id, amount, currency, kind, status, created_by)
  values (pupil.full_name || ' [' || pupil.id || '] — ' || trim(p_label), 'Paiement élève', pupil.id, p_amount, 'USD', 'income', 'approved', p_created_by)
  returning id into payment_id;

  remaining := p_amount;
  for installment in 1..3 loop
    installment_remaining := greatest(due[installment] - paid[installment], 0);
    allocation := least(remaining, installment_remaining);
    if allocation > 0 then
      insert into public.student_fee_payment_allocations(transaction_id, student_id, installment_no, amount)
      values (payment_id, p_student_id, installment, allocation);
      remaining := remaining - allocation;
    end if;
    exit when remaining <= 0;
  end loop;

  return payment_id;
end;
$$;

revoke all on function public.record_student_fee_payment(uuid, numeric, text, uuid) from public, anon;
grant execute on function public.record_student_fee_payment(uuid, numeric, text, uuid) to authenticated;

commit;
