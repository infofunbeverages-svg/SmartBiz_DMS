import React, { useCallback, useEffect, useState } from 'react';
import { ListChecks, Plus, Trash2, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

interface Q { id: string; company_id: string | null; question: string; answer_type: string; choices: string[] | null; sort_order: number; active: boolean }
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

const SurveyQuestions: React.FC = () => {
  const { user } = useAuthStore();
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [rows, setRows] = useState<Q[]>([]);
  const [f, setF] = useState({ question: '', type: 'YESNO', choices: '' });
  const [err, setErr] = useState('');

  useEffect(() => {
    supabase.from('companies').select('id, name').order('name').then(({ data }) => { setCompanies((data as any[]) || []); if (data?.length) setCompanyId((user as any)?.companyId || data[0].id); });
  }, [user]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('survey_questions').select('*').order('sort_order');
    if (error) setErr(error.message);
    setRows(((data as Q[]) || []).filter(q => q.company_id === null || q.company_id === companyId));
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!f.question.trim()) return;
    const { error } = await supabase.from('survey_questions').insert([{ company_id: companyId, question: f.question.trim(), answer_type: f.type, choices: f.type === 'CHOICE' ? f.choices.split(',').map(s => s.trim()).filter(Boolean) : [], sort_order: 200 }]);
    if (error) return setErr(error.message);
    setF({ question: '', type: 'YESNO', choices: '' }); load();
  };
  const toggle = async (q: Q) => { const { error } = await supabase.from('survey_questions').update({ active: !q.active }).eq('id', q.id); if (error) setErr(error.message); load(); };
  const del = async (q: Q) => { if (!window.confirm('Delete this question?')) return; const { error } = await supabase.from('survey_questions').delete().eq('id', q.id); if (error) setErr(error.message); load(); };

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><ListChecks size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Survey questions</h1><p className="text-sm text-slate-500">Questions reps answer in the shop. Grey ones are the defaults for everyone.</p></div>
      </div>
      {companies.length > 1 && <select className={inputCls} value={companyId} onChange={e => setCompanyId(e.target.value)}>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      {err && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {err}</div>}
      <form onSubmit={add} className="card p-3 space-y-2">
        <input className={inputCls} placeholder="New question" value={f.question} onChange={e => setF({ ...f, question: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <select className={inputCls} value={f.type} onChange={e => setF({ ...f, type: e.target.value })}><option value="YESNO">Yes / No</option><option value="TEXT">Text</option><option value="NUMBER">Number</option><option value="CHOICE">Choice</option></select>
          {f.type === 'CHOICE' && <input className={inputCls} placeholder="Choices, comma separated" value={f.choices} onChange={e => setF({ ...f, choices: e.target.value })} />}
        </div>
        <button className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={16} /> Add question</button>
      </form>
      <div className="space-y-2">
        {rows.map(q => (
          <div key={q.id} className={`card p-3 flex items-center justify-between gap-3 ${q.company_id === null ? 'bg-slate-50' : ''}`}>
            <div className="min-w-0"><div className={`text-sm font-medium ${q.active ? 'text-slate-900' : 'text-slate-400 line-through'}`}>{q.question}</div><div className="text-xs text-slate-400">{q.answer_type}{q.company_id === null ? ' · default' : ''}</div></div>
            {q.company_id !== null && (
              <div className="flex gap-2 shrink-0">
                <button onClick={() => toggle(q)} className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700">{q.active ? 'Disable' : 'Enable'}</button>
                <button onClick={() => del(q)} className="h-9 w-9 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center"><Trash2 size={14} /></button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default SurveyQuestions;
