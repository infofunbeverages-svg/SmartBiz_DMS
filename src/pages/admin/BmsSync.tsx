import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const box = 'border rounded px-2 py-1 bg-white text-sm';
const call = async (body: object) => {
  const { data, error } = await supabase.functions.invoke('bms-sync', { body });
  if (error) throw new Error((await (error as any).context?.json?.().catch(() => null))?.error || error.message);
  return data;
};

const BmsSync: React.FC = () => {
  const [cos, setCos] = useState<any[]>([]);
  const [co, setCo] = useState('');
  const [bmsCos, setBmsCos] = useState<any[]>([]);
  const [bmsCo, setBmsCo] = useState('');
  const [since, setSince] = useState(new Date().toLocaleDateString('en-CA'));
  const [data, setData] = useState<any>(null);
  const [maps, setMaps] = useState<{ a: any[]; p: any[]; done: any[] }>({ a: [], p: [], done: [] });
  const [agencies, setAgencies] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    supabase.from('companies').select('id, name').order('name').then(({ data }) => { setCos(data || []); setCo(data?.[0]?.id || ''); });
    supabase.from('products').select('id, name').order('name').limit(5000).then(({ data }) => setProducts(data || []));
    call({ action: 'companies' }).then(d => setBmsCos(d.companies)).catch(e => setMsg(e.message));
  }, []);
  const loadMaps = useCallback(async () => {
    if (!co) return;
    const [a, p, done] = await Promise.all([
      supabase.from('bms_agency_map').select('*').eq('company_id', co),
      supabase.from('bms_product_map').select('*').eq('company_id', co),
      supabase.from('company_orders').select('external_ref').eq('company_id', co).not('external_ref', 'is', null).limit(5000),
    ]);
    setMaps({ a: a.data || [], p: p.data || [], done: done.data || [] });
  }, [co]);
  useEffect(() => {
    setData(null); setBmsCo(''); loadMaps();
    if (!co) return;
    supabase.from('bms_config').select('bms_company_id').eq('company_id', co).maybeSingle().then(({ data }) => setBmsCo(data?.bms_company_id || ''));
    supabase.from('agencies').select('id, name').eq('company_id', co).order('name').then(({ data }) => setAgencies(data || []));
  }, [co, loadMaps]);

  const save = async (table: string, row: object) => {
    const { error } = await supabase.from(table).upsert({ company_id: co, ...row });
    setMsg(error?.message || ''); loadMaps();
  };
  const run = async (f: () => Promise<void>) => { setMsg('Please wait…'); try { await f(); setMsg(''); } catch (e: any) { setMsg(e.message); } };
  const fetchList = () => run(async () => setData(await call({ action: 'list', company: co, since })));

  return (
    <div className="p-4 space-y-3">
      <h1 className="text-xl font-bold">BMS Integration</h1>
      <div className="flex flex-wrap gap-2 items-center">
        <select className={box} value={co} onChange={e => setCo(e.target.value)}>{cos.map(c => <option key={c.id} value={c.id}>DMS: {c.name}</option>)}</select>
        <select className={box} value={bmsCo} onChange={e => { setBmsCo(e.target.value); setData(null); save('bms_config', { bms_company_id: e.target.value }); }}>
          <option value="" disabled>Select BMS company</option>{bmsCos.map(c => <option key={c.id} value={c.id}>BMS: {c.name || c.company_name || c.id}</option>)}</select>
        <label className="text-sm">Invoices from <input type="date" className={box} value={since} onChange={e => setSince(e.target.value)} /></label>
        <button className={box} disabled={!bmsCo} onClick={fetchList}>Show invoices</button>
      </div>
      {msg && <p>{msg}</p>}
      {data && !data.invoices.length && <p>No invoices.</p>}
      {data?.invoices.map((inv: any) => {
        const items = data.items.filter((i: any) => i.invoice_id === inv.id);
        const agency = maps.a.find(m => m.bms_id === String(inv.customer_id));
        const done = maps.done.some(d => d.external_ref === String(inv.id));
        const ready = agency && items.length > 0 && items.every((i: any) => maps.p.some(m => m.bms_id === String(i.inventory_id)));
        return (
          <div key={inv.id} className="border rounded bg-white p-3 space-y-2 text-sm">
            <div className="flex flex-wrap gap-2 items-center">
              <b>{inv.invoice_no}</b><span>{inv.created_at.slice(0, 10)}</span><span className="mr-auto">{data.customers.find((c: any) => c.id === inv.customer_id)?.full_name}</span>
              {done ? <span className="text-green-700">Imported</span> : <>
                <select className={box} value={agency?.agency_id || ''} onChange={e => save('bms_agency_map', { bms_id: String(inv.customer_id), agency_id: e.target.value })}>
                  <option value="" disabled>Link agency</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                <button className={box} disabled={!ready} onClick={() => run(async () => { await call({ action: 'import', company: co, invoiceId: inv.id }); await loadMaps(); })}>Send to agency</button>
              </>}
            </div>
            {!done && items.map((i: any, n: number) => {
              const s = data.stock.find((x: any) => x.id === i.inventory_id);
              const m = maps.p.find(x => x.bms_id === String(i.inventory_id));
              const link = (patch: object) => save('bms_product_map', { bms_id: String(i.inventory_id), product_id: m?.product_id, per_unit: m?.per_unit || s?.bottles_per_case || 12, ...patch });
              return (
                <div key={n} className="flex flex-wrap gap-2 items-center">
                  <span className="mr-auto">{s?.name}: {i.bottles} btl{m ? ` = ${+(i.bottles / m.per_unit).toFixed(3)} units` : ''}</span>
                  <select className={box} value={m?.product_id || ''} onChange={e => link({ product_id: e.target.value })}>
                    <option value="" disabled>Link product</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  {m && <label>btl per unit <input type="number" min="1" className={`${box} w-20`} key={m.per_unit} defaultValue={m.per_unit} onBlur={e => Number(e.target.value) > 0 && link({ per_unit: Number(e.target.value) })} /></label>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

export default BmsSync;
