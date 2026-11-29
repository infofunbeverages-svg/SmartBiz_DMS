# SmartBiz — Billing test guide

## 0. Before you start
Run these SQL files in Supabase → SQL Editor, in this order (skip any you already ran):
`step2_duty` → `step3_shop_visits` → `step4_route_plans` → `step5b_receipts` → `step6_billing` → `step7_returns` → `step8_complaints_lostcalls` → `step9_reports_stock`
Then run `test_seed.sql` (creates TEST products, TEST shops and 100 units of stock).
Log in as your Super Admin. Open **Agency Stock**: you should see the TEST products with stock 100 (rice 20).

## How to check numbers at any time (SQL Editor)
```sql
select p.name, s.qty_on_hand, s.qty_reserved from agency_stock s join products p on p.id = s.product_id where p.code like 'TEST-%' order by p.name;
select invoice_no, total_amount, discount, tax, net_amount, payment_method, payment_status, status from invoices order by created_at desc limit 10;
select name, outstanding, credit_limit from shops where name like 'TEST %';
```

## Test 1 — Direct delivery bill (cash)
1. Agency Management → set your agency to **DIRECT_DELIVERY** (Billing screen shows "Direct delivery").
2. Billing → New bill → pick **TEST Shop 3** → add **5 × TEST Cola 1L** and **2 × TEST Juice 1L**.
3. On Cola set discount **10 %** (tap Rs./% button). Tick **Add VAT** (18 %). Payment **Cash**. Create bill.
- Expect: bill created, PDF downloads. Cola line = 5×250 = 1250 − 125 = 1125; Juice 640; sub total 1765; VAT 317.70; **net 2082.70**.
- Stock: Cola 95, Juice 98. Shop 3 outstanding stays 0 (cash).

## Test 2 — Free issue + bill discount
1. New bill → TEST Shop 1 → 10 × TEST Water 1L, then add **2 × TEST Water 1L** again and tick **Free issue** on that 2nd line (or add another product as free).
2. Bill discount **100 Rs**. Payment **Credit**. No VAT.
- Expect: free line shows Rs. 0, total = 900 − 100 = 800. Stock Water −12 (free also deducts). Shop 1 outstanding +800.

## Test 3 — Credit limit
1. New bill → **TEST Shop 2** (limit 5,000) → 5 × TEST Rice 5kg (6,375) → payment **Credit**.
- Expect: red warning "Credit limit exceeded", cannot create. Switch to **Cash** → works.

## Test 4 — Stock check (blocked vs allowed)
1. New bill → any shop → 500 × TEST Cola 500ml, Cash.
- Expect: refused ("Insufficient stock…").
2. Agency Stock → "Bill / book items out of stock" → **Allowed**. Repeat → bill is created and stock goes negative.
3. Switch it back to **Blocked**; Agency Stock → set Cola 500ml back to 100.

## Test 5 — Booking → bill (edit on delivery)
1. Agency Management → set agency to **BOOKING**. (Bookings are created by a user linked to the agency — see note below.)
2. Bookings → new booking for TEST Shop 1: 10 × TEST Cola 1L + 5 × TEST Juice 1L.
- Expect: Agency Stock → Cola **reserved 10**, Juice **reserved 5**; on-hand unchanged.
3. Billing → New bill → select that booking → change Cola to **8**, **remove** the Juice → Create.
- Expect: Cola on-hand −8, reserved back to 0; Juice reserved back to 0 and on-hand unchanged (stock returned).

## Test 6 — Return
1. Returns → New return → TEST Shop 1 → choose the bill from Test 2 → return **2 × Water**, category **Goods**, deduction **10 %**.
- Expect: return price = bill price − 10 %; Water stock **+2**; Shop 1 outstanding reduced; bill list shows "Returned".
2. Make a second return: category **Expired**, 1 unit → stock does **not** change. Returns → Report tab shows Goods / Expired separately.

## Test 7 — Cancel a bill
1. Billing → pick a test bill → **Cancel bill**.
- Expect: stock comes back, credit bill reduces the shop's outstanding, status CANCELLED.

## Test 8 — Reports
Sales Reports → This month → Summary (gross, discounts, free issue, returns, losses), Bill list (search + CSV).

## If something fails
Send me: (1) which test number, (2) a screenshot of the red error message, (3) what the 3 check queries above show.

**Note:** Super Admin has no agency of its own, so for Test 5 (and for reps) create a test user in User Management with role Sales Rep or Agency Clerk and the same agency, and log in as that user.

When finished: run `test_cleanup.sql` to delete all TEST data.
