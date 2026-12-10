begin;

-- Tuition amounts are configured once per school level and shared by every pupil.
create table public.student_fee_level_schedules (
  level text primary key check (level in ('Maternelle', 'Primaire', 'Secondaire', 'Humanité')),
  installment_1_amount numeric(12,2) not null check (installment_1_amount >= 0),
  installment_2_amount numeric(12,2) not null check (installment_2_amount >= 0),
  installment_3_amount numeric(12,2) not null check (installment_3_amount >= 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (installment_1_amount + installment_2_amount + installment_3_amount > 0)
);

insert into public.student_fee_level_schedules(level, installment_1_amount, installment_2_amount, installment_3_amount)
values
  ('Maternelle', 300, 200, 100),
  ('Primaire', 300, 200, 100),
  ('Secondaire', 350, 200, 100),
  ('Humanité', 350, 200, 100)
on conflict (level) do nothing;

alter table public.student_fee_level_schedules enable row level security;
revoke all on public.student_fee_level_schedules from public, anon, authenticated;
grant select, update on public.student_fee_level_schedules to authenticated;
create policy "Finance and admins read fee levels" on public.student_fee_level_schedules
  for select to authenticated using (public.current_role() in ('finance', 'principal_admin'));
create policy "Finance updates fee levels" on public.student_fee_level_schedules
  for update to authenticated using (public.current_role() = 'finance')
  with check (public.current_role() = 'finance');

create or replace function public.create_student_fee_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  class_level text;
  fee_level text;
  plan record;
begin
  select level into class_level from public.classes where id = new.class_id;
  fee_level := case when class_level = 'Crèche' then 'Maternelle' else class_level end;
  select * into plan from public.student_fee_level_schedules where level = fee_level;
  if found then
    insert into public.student_fee_schedules(student_id, installment_1_amount, installment_2_amount, installment_3_amount)
    values (new.id, plan.installment_1_amount, plan.installment_2_amount, plan.installment_3_amount)
    on conflict (student_id) do update set
      installment_1_amount = excluded.installment_1_amount,
      installment_2_amount = excluded.installment_2_amount,
      installment_3_amount = excluded.installment_3_amount;
  end if;
  return new;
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
  plan record;
  payment_id uuid;
  due numeric[];
  paid numeric[];
  remaining numeric;
  installment_remaining numeric;
  allocation numeric;
  installment integer;
  fee_level text;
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

  select s.id, s.full_name, c.name as class_name, c.level as class_level
    into pupil
    from public.students s join public.classes c on c.id = s.class_id
    where s.id = p_student_id for update of s;
  if not found then raise exception 'Élève ou classe introuvable.' using errcode = 'P0002'; end if;

  fee_level := case when pupil.class_level = 'Crèche' then 'Maternelle' else pupil.class_level end;
  select * into plan from public.student_fee_level_schedules where level = fee_level for share;
  if not found then raise exception 'Échéancier des frais scolaires indisponible pour ce degré.' using errcode = 'P0002'; end if;
  due := array[plan.installment_1_amount, plan.installment_2_amount, plan.installment_3_amount];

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
