begin;

-- Finance can see class names on student records without gaining class management rights.
create policy "Finance reads classes for student records" on public.classes
  for select to authenticated using (public.current_role() = 'finance');

-- Finance can manage student records from the student directory.
create policy "Finance reads students" on public.students
  for select to authenticated using (public.current_role() = 'finance');
create policy "Finance creates students" on public.students
  for insert to authenticated with check (public.current_role() = 'finance');
create policy "Finance updates students" on public.students
  for update to authenticated using (public.current_role() = 'finance')
  with check (public.current_role() = 'finance');

commit;
