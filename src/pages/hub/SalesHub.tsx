import React, { useState } from 'react';
import BookingDashboard from '../bookings/Dashboard';
import Deliveries from '../billing/Deliveries';
import Billing from '../billing/Billing';
import DaySummary from '../transport/DaySummary';

import LoadingSheet from '../transport/LoadingSheet';

const TABS: [string, React.ComponentType][] = [['Bookings', BookingDashboard], ['Loading sheet', LoadingSheet], ['Deliver', Deliveries], ['Bills', Billing], ['Day summary', DaySummary]];

const SalesHub: React.FC = () => {
  const [tab, setTab] = useState(0);
  const Page = TABS[tab][1];
  return (
    <div>
      <div className="flex gap-1 overflow-x-auto pb-2">
        {TABS.map(([label], i) => <button key={label} onClick={() => setTab(i)} className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${i === tab ? 'bg-slate-900 text-white' : 'bg-white border'}`}>{i + 1}. {label}</button>)}
      </div>
      <Page />
    </div>
  );
};

export default SalesHub;
