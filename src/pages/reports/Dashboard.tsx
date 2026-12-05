import React from 'react';
import { Link, Routes, Route } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import ReportViewer from './ReportViewer';
import { GROUPS, LINKS, REPORTS } from './reportDefs';

const Hub: React.FC = () => (
  <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6">
    <div>
      <h1 className="text-2xl font-bold text-slate-900">Reports</h1>
      <p className="text-sm text-slate-500">Choose a report. You only see data you are allowed to see.</p>
    </div>
    {GROUPS.map(g => {
      const items = [
        ...LINKS.filter(l => l.group === g).map(l => ({ key: l.to, title: l.title, desc: l.desc, to: l.to })),
        ...REPORTS.filter(r => r.group === g).map(r => ({ key: r.key, title: r.title, desc: r.desc, to: `/reports/r/${r.key}` })),
      ];
      return (
        <div key={g} className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">{g}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {items.map(i => (
              <Link key={i.key} to={i.to} className="card p-4 flex items-center justify-between gap-3 hover:shadow-md transition-shadow">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">{i.title}</div>
                  <div className="text-sm text-slate-500">{i.desc}</div>
                </div>
                <ChevronRight size={18} className="text-slate-400 shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

const ReportsDashboard: React.FC = () => (
  <Routes>
    <Route path="/" element={<Hub />} />
    <Route path="/r/:key" element={<ReportViewer />} />
  </Routes>
);

export default ReportsDashboard;
