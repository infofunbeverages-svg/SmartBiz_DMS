-- Removes ALL test data created by test_seed.sql, including any bills / bookings / returns you made for TEST shops.
-- Run it only when you are finished testing.
do $$
declare shop_ids uuid[]; prod_ids uuid[];
begin
  select array_agg(id) into shop_ids from public.shops where name like 'TEST %';
  select array_agg(id) into prod_ids from public.products where code like 'TEST-%';

  delete from public.sales_return_items where return_id in (select id from public.sales_returns where shop_id = any(shop_ids));
  delete from public.sales_returns where shop_id = any(shop_ids);
  delete from public.invoice_items where invoice_id in (select id from public.invoices where customer_id = any(shop_ids));
  delete from public.invoices where customer_id = any(shop_ids);
  delete from public.booking_items where booking_id in (select id from public.bookings where shop_id = any(shop_ids));
  delete from public.bookings where shop_id = any(shop_ids);
  delete from public.sfa_visits where shop_id = any(shop_ids);
  delete from public.agency_stock_movements where product_id = any(prod_ids);
  delete from public.agency_stock where product_id = any(prod_ids);
  delete from public.shops where id = any(shop_ids);
  delete from public.products where id = any(prod_ids);
end $$;
