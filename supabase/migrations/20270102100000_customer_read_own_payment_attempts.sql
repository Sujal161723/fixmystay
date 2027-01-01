create policy "Customers can view own payment attempts"
on public.payment_attempts
for select
to authenticated
using (customer_user_id = (select auth.uid()));
