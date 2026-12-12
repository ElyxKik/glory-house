begin;

create or replace function public.update_student_fee_payment(
  p_transaction_id uuid,
  p_amount numeric,
  p_label text,
  p_updated_by uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_student_id uuid;
  pupil record;
  payment record;
  plan record;
  payment_status text;
  payment_currency text;
  due numeric[];
  paid numeric[];
  remaining numeric;
  installment_remaining numeric;
  allocation numeric;
  installment integer;
  total_paid numeric;
begin
  if public.current_role() is distinct from 'finance' or auth.uid() is distinct from p_updated_by then
    raise exception 'Permission refusée.' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'Le montant doit être supérieur à zéro.' using errcode = '22023';
  end if;
  if p_label is null or char_length(trim(p_label)) = 0 or char_length(p_label) > 200 then
    raise exception 'Renseignez un libellé valide.' using errcode = '22023';
  end if;

  select t.student_id into v_student_id
    from public.financial_transactions t
    where t.id = p_transaction_id and t.category = 'Paiement élève' and t.kind = 'income';
  if not found or v_student_id is null then
    raise exception 'Paiement introuvable ou non modifiable.' using errcode = 'P0002';
  end if;

  select s.id, s.full_name, c.level as class_level
    into pupil
    from public.students s join public.classes c on c.id = s.class_id
    where s.id = v_student_id for update of s;
  if not found then raise exception 'Élève ou classe introuvable.' using errcode = 'P0002'; end if;

  select status::text, currency::text into payment_status, payment_currency
    from public.financial_transactions
    where id = p_transaction_id and financial_transactions.student_id = v_student_id and category = 'Paiement élève' and kind = 'income'
    for update;
  if not found or payment_status <> 'approved' or payment_currency <> 'USD' then
    raise exception 'Paiement introuvable ou non modifiable.' using errcode = 'P0002';
  end if;

  select * into plan
    from public.student_fee_level_schedules
    where level = case when pupil.class_level = 'Crèche' then 'Maternelle' else pupil.class_level end
    for share;
  if not found then raise exception 'Échéancier des frais scolaires indisponible pour ce degré.' using errcode = 'P0002'; end if;
  due := array[plan.installment_1_amount, plan.installment_2_amount, plan.installment_3_amount];

  update public.financial_transactions
    set amount = p_amount,
        label = pupil.full_name || ' [' || pupil.id || '] — ' || trim(p_label)
    where id = p_transaction_id;

  select coalesce(sum(amount), 0) into total_paid
    from public.financial_transactions
    where student_id = pupil.id and category = 'Paiement élève' and kind = 'income' and status = 'approved' and currency = 'USD';
  if total_paid > due[1] + due[2] + due[3] then
    raise exception 'Le paiement dépasse le solde restant des frais scolaires.' using errcode = '22023';
  end if;

  delete from public.student_fee_payment_allocations where student_id = pupil.id;
  paid := array[0::numeric, 0::numeric, 0::numeric];
  for payment in
    select id, amount from public.financial_transactions
    where student_id = pupil.id and category = 'Paiement élève'
      and kind = 'income' and status = 'approved' and currency = 'USD'
    order by created_at, id
  loop
    remaining := payment.amount;
    for installment in 1..3 loop
      installment_remaining := greatest(due[installment] - paid[installment], 0);
      allocation := least(remaining, installment_remaining);
      if allocation > 0 then
        insert into public.student_fee_payment_allocations(transaction_id, student_id, installment_no, amount)
        values (payment.id, pupil.id, installment, allocation);
        paid[installment] := paid[installment] + allocation;
        remaining := remaining - allocation;
      end if;
      exit when remaining <= 0;
    end loop;
  end loop;
end;
$$;

revoke all on function public.update_student_fee_payment(uuid, numeric, text, uuid) from public, anon;
grant execute on function public.update_student_fee_payment(uuid, numeric, text, uuid) to authenticated;

commit;
