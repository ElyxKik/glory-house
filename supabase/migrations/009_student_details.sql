begin;

alter table public.students drop constraint students_status_check;
alter table public.students add constraint students_status_check
  check (status in ('Actif', 'Inactif', 'Partant', 'Abandon'));

alter table public.financial_transactions
  add column student_id uuid references public.students(id) on delete set null;

update public.financial_transactions as payment
set student_id = student.id
from public.students as student
where payment.category = 'Paiement élève'
  and payment.kind = 'income'
  and student.id::text = substring(payment.label from '^.+? \[([0-9a-f-]{36})\] — ');

create index financial_transactions_student_id_idx on public.financial_transactions(student_id)
where student_id is not null;

commit;
