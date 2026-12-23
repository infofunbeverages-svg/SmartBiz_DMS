import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const box = 'border rounded px-2 py-1 bg-white w-full';

const SmsSettings: React.FC = () => {
  const [s, setS] = useState<any>(null);
  const [key, setKey] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState('');
  const [cos, setCos] = useState<any[]>([]);
  const [co, setCo] = useState('');
  useEffect(() => { supabase.from('companies').select('id, name').order('name').then(({ data }) => { setCos(data || []); setCo(data?.[0]?.id || ''); }); }, []);

  const load = useCallback(async () => {
    if (!co) return;
    const { data, error } = await supabase.rpc('sms_get', { p_company: co });
    if (error) setMsg(error.message); else setS(data);
  }, [co]);
  useEffect(() => { setS(null); setKey(''); setMsg(''); load(); }, [load]);
  if (!s) return <p className="p-4">{msg || 'Loading…'}</p>;

  const set = (k: string, v: any) => setS({ ...s, [k]: v });
  const save = async () => {
    const { error } = await supabase.rpc('sms_save', { p_company: co, p_push_on: s.push_on, p_url: s.url.trim(), p_key: key, p_sender: s.sender, p_method: s.method, p_enabled: s.enabled, p_on_bill: s.on_bill });
    setMsg(error?.message || 'Saved'); if (!error) { setKey(''); load(); }
  };
  const test = async () => {
    const { error } = await supabase.rpc('sms_test', { p_company: co, p_phone: phone });
    setMsg(error?.message || 'Queued. Press Refresh in a few seconds.');
  };

  return (
    <div className="p-4 space-y-3 max-w-xl">
      <h1 className="text-xl font-bold">SMS & Notifications</h1>
      <label className="block text-sm">Company<select className={box} value={co} onChange={e => setCo(e.target.value)}>{cos.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="flex gap-2"><input type="checkbox" checked={s.push_on} onChange={e => set('push_on', e.target.checked)} />App push notifications on</label>
      <label className="block text-sm">Gateway URL<input className={box} value={s.url} onChange={e => set('url', e.target.value)} placeholder="https://provider.example/send?api_key={key}&sender={sender}&to={phone}&msg={message}" /></label>
      <p className="text-xs text-gray-500">Copy the URL from your provider and put {'{key} {sender} {phone} {message}'} in the value places.</p>
      <label className="block text-sm">API key<input type="password" autoComplete="new-password" className={box} value={key} onChange={e => setKey(e.target.value)} placeholder={s.has_key ? 'Saved. Leave empty to keep it.' : 'Paste the key'} /></label>
      <label className="block text-sm">Sender ID<input className={box} value={s.sender} onChange={e => set('sender', e.target.value)} /></label>
      <label className="block text-sm">Method<select className={box} value={s.method} onChange={e => set('method', e.target.value)}><option>GET</option><option>POST</option></select></label>
      <label className="flex gap-2"><input type="checkbox" checked={s.enabled} onChange={e => set('enabled', e.target.checked)} />SMS on</label>
      <label className="flex gap-2"><input type="checkbox" checked={s.on_bill} onChange={e => set('on_bill', e.target.checked)} />Send SMS to the shop for each new bill</label>
      <button className="border rounded px-4 py-1 bg-white" onClick={save}>Save</button>
      <div className="flex gap-2"><input className={box} value={phone} onChange={e => setPhone(e.target.value)} placeholder="07XXXXXXXX" /><button className="border rounded px-3 bg-white whitespace-nowrap" onClick={test}>Send test</button></div>
      {msg && <p>{msg}</p>}
      <button className="text-sm underline" onClick={load}>Refresh</button>
      {s.log.map((l: any, i: number) => <p key={i} className="text-sm">{new Date(l.created_at).toLocaleString()} · {l.phone} · {l.result || 'waiting'}</p>)}
    </div>
  );
};

export default SmsSettings;
