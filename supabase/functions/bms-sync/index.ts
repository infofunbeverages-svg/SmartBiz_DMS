import { createClient } from 'npm:@supabase/supabase-js@2';

// Reads BMS (never writes to it). Super Admin only.
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const env = (k: string) => Deno.env.get(k)!;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const me = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: role } = await me.rpc('get_my_role');
    if (role !== 'SUPER_ADMIN') return reply({ error: 'Super Admin only' }, 403);

    const bms = createClient(env('BMS_URL'), env('BMS_SERVICE_KEY'));
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
    const { action, company, since, invoiceId } = await req.json();
    const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as any; };

    if (action === 'companies') return reply({ companies: must(await bms.from('companies').select('*')) });

    const cfg = must(await db.from('bms_config').select('bms_company_id').eq('company_id', company).single());
    let q = bms.from('invoices').select('id, invoice_no, customer_id, created_at').eq('company_id', cfg.bms_company_id);
    q = action === 'import' ? q.eq('id', invoiceId) : q.gte('created_at', since).order('created_at', { ascending: false }).limit(100);
    const invoices = must(await q);
    const ids = invoices.map((i: any) => i.id);
    const items = ids.length ? must(await bms.from('invoice_items').select('invoice_id, inventory_id, quantity, qty_bottles').in('invoice_id', ids).limit(5000)) : [];
    const stock = items.length ? must(await bms.from('inventory').select('id, name, bottles_per_case').in('id', [...new Set(items.map((i: any) => i.inventory_id))])) : [];
    const customers = ids.length ? must(await bms.from('customers').select('id, full_name').in('id', [...new Set(invoices.map((i: any) => i.customer_id))])) : [];
    const bottles = (i: any) => Number(i.quantity || 0) * Number(stock.find((s: any) => s.id === i.inventory_id)?.bottles_per_case || 12) + Number(i.qty_bottles || 0);

    if (action === 'import') {
      const inv = invoices[0];
      if (!inv) return reply({ error: 'Invoice not found' }, 404);
      must(await db.rpc('bms_import', { p_company: company, p_ref: String(inv.id), p_order_no: inv.invoice_no, p_customer: String(inv.customer_id),
        p_items: items.map((i: any) => ({ id: String(i.inventory_id), bottles: bottles(i) })) }));
      return reply({ ok: true });
    }
    return reply({ invoices, customers, stock, items: items.map((i: any) => ({ ...i, bottles: bottles(i) })) });
  } catch (e) {
    return reply({ error: (e as Error).message }, 400);
  }
});
