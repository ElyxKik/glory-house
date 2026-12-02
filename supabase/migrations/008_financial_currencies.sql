begin;

alter table public.financial_transactions
  add column currency text check (currency in ('USD', 'CDF'));

alter table public.school_requests
  add column currency text check (currency in ('USD', 'CDF'));

-- Keep legacy amounts unclassified. In particular, do not infer a currency
-- from the currency label that happened to be displayed at the time.
create function public.require_transaction_currency() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.currency is null and (tg_op = 'INSERT' or new.status = 'approved') then
    raise exception 'Écriture historique : devise à renseigner.';
  end if;
  return new;
end;
$$;

create trigger financial_transaction_currency_guard
before insert or update of status on public.financial_transactions
for each row execute function public.require_transaction_currency();

create or replace function public.create_expense_for_approved_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status is distinct from 'approved' and new.status = 'approved' and new.amount is not null and new.amount > 0 then
    insert into public.financial_transactions(label, category, amount, currency, kind, status, created_by, source_request_id)
    values ('Demande approuvée — ' || new.subject, coalesce(new.category, 'Demande approuvée'), new.amount, new.currency, 'expense', 'pending', new.requested_by, new.id)
    on conflict (source_request_id) where source_request_id is not null do nothing;
  end if;
  return new;
end;
$$;
create or replace function public.enforce_request_amount_within_balance() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  available numeric(14,2);
begin
  if new.amount is null or new.amount <= 0 then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending_admin' then return new; end if;
  elsif not (new.status = 'pending_admin' or (new.status = 'approved' and old.status is distinct from 'approved')) then
    return new;
  end if;

  if new.currency is null then
    raise exception 'Écriture historique : devise à renseigner.';
  end if;

  -- Serialize request creation and approval checks so simultaneous submissions
  -- cannot both reserve the same remaining balance.
  perform pg_advisory_xact_lock(hashtext('glory_house_available_balance_' || new.currency));
  select coalesce(sum(case when kind = 'income' then amount else -amount end), 0)
    into available
    from public.financial_transactions
    where currency = new.currency and status in ('approved','pending');
  available := available - coalesce((
    select sum(amount) from public.school_requests
    where currency = new.currency and status = 'pending_admin' and amount is not null
      and (tg_op = 'INSERT' or id <> new.id)
  ), 0);

  if new.amount > available then
    raise exception 'Le montant demandé dépasse le solde disponible (solde : %).', available;
  end if;
  return new;
end;
$$;
commit;
