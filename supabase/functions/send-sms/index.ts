import { createClient } from 'npm:@supabase/supabase-js@2';

// Sends queued SMS through the gateway set in SMS Settings. The request body is ignored.
Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const since = new Date(Date.now() - 3600000).toISOString();
  const { data: rows } = await db.from('sms_queue').update({ sent_at: new Date().toISOString() }).is('sent_at', null).gte('created_at', since).select();
  for (const m of rows ?? []) {
    const { data: s } = await db.from('company_sms').select('*').eq('company_id', m.company_id).maybeSingle();
    if (!s?.enabled) continue;
    const values: Record<string, string> = { key: s.api_key, sender: s.sender, phone: m.phone, message: m.message };
    const [base, query = ''] = s.url.split('?');
    const params = new URLSearchParams(query);
    for (const [k, v] of [...params]) params.set(k, v.replace(/\{(key|sender|phone|message)\}/g, (_, n) => values[n]));
    let result: string;
    try {
      const res = s.method === 'POST'
        ? await fetch(base, { method: 'POST', body: params })
        : await fetch(`${base}?${params}`);
      result = `HTTP ${res.status}`;
    } catch {
      result = 'Network error';
    }
    await db.from('sms_queue').update({ result }).eq('id', m.id);
  }
  return new Response('ok');
});
