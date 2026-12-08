export type ColType = 'text' | 'int' | 'money' | 'date' | 'datetime' | 'pct' | 'bool';
export interface Col { key: string; label: string; type?: ColType; sum?: boolean }
export interface ByOption { value: string; label: string }

export interface ReportDef {
  key: string; title: string; desc: string; group: string;
  rpc: string;
  range?: boolean;            // needs From / To
  agency?: boolean;           // agency filter (company roles)
  by?: ByOption[];            // "group by" switch -> p_by
  columns: (by: string) => Col[];
}

export const GROUPS = ['Sales', 'Money', 'Stock & orders', 'Field force'];

export const REPORTS: ReportDef[] = [
  {
    key: 'sales-by', title: 'Sales analysis', desc: 'Sales by product, shop or rep (agency sales shown separately)', group: 'Sales',
    rpc: 'report_sales_by', range: true, agency: true,
    by: [{ value: 'product', label: 'Product-wise' }, { value: 'shop', label: 'Shop-wise' }, { value: 'rep', label: 'Rep-wise' }],
    columns: by => by === 'product'
      ? [{ key: 'name', label: 'Product' }, { key: 'bills', label: 'Bills', type: 'int' }, { key: 'qty', label: 'Qty', type: 'int', sum: true }, { key: 'free_qty', label: 'Free qty', type: 'int', sum: true }, { key: 'sales', label: 'Sales', type: 'money', sum: true }]
      : [{ key: 'name', label: by === 'shop' ? 'Shop' : 'Rep' }, { key: 'bills', label: 'Bills', type: 'int', sum: true }, { key: 'cash', label: 'Cash', type: 'money', sum: true }, { key: 'credit', label: 'Credit', type: 'money', sum: true }, { key: 'net_sales', label: 'Net sales', type: 'money', sum: true }],
  },
  {
    key: 'free-issue', title: 'Free issues', desc: 'Free items given, at selling value and at cost', group: 'Sales',
    rpc: 'report_free_issue', range: true, agency: true,
    by: [{ value: 'product', label: 'Product-wise' }, { value: 'shop', label: 'Shop-wise' }],
    columns: by => [{ key: 'name', label: by === 'shop' ? 'Shop' : 'Product' }, { key: 'qty', label: 'Qty', type: 'int', sum: true }, { key: 'value', label: 'Selling value', type: 'money', sum: true }, { key: 'cost', label: 'Cost', type: 'money', sum: true }],
  },
  {
    key: 'debtors', title: 'Debtors & credit ageing', desc: 'Shop outstanding with 0-30 / 31-60 / 61-90 / 90+ days ageing', group: 'Money',
    rpc: 'report_debtors', agency: true,
    columns: () => [{ key: 'name', label: 'Shop' }, { key: 'area', label: 'Area' }, { key: 'outstanding', label: 'Outstanding', type: 'money', sum: true }, { key: 'credit_limit', label: 'Credit limit', type: 'money' }, { key: 'over_limit', label: 'Over limit', type: 'bool' },
      { key: 'b1', label: '0-30', type: 'money', sum: true }, { key: 'b2', label: '31-60', type: 'money', sum: true }, { key: 'b3', label: '61-90', type: 'money', sum: true }, { key: 'b4', label: '90+', type: 'money', sum: true }],
  },
  {
    key: 'collections', title: 'Collections', desc: 'Payments received from shops (cash, cheque, bank)', group: 'Money',
    rpc: 'report_collections', range: true, agency: true,
    columns: () => [{ key: 'date', label: 'Date', type: 'date' }, { key: 'receipt', label: 'Receipt' }, { key: 'shop', label: 'Shop' }, { key: 'method', label: 'Method' }, { key: 'cheque', label: 'Cheque' }, { key: 'status', label: 'Status' }, { key: 'collector', label: 'Collected by' }, { key: 'amount', label: 'Amount', type: 'money', sum: true }],
  },
  {
    key: 'stock', title: 'Stock', desc: 'Agency stock: on hand, reserved, available and value', group: 'Stock & orders',
    rpc: 'report_stock', agency: true,
    columns: () => [{ key: 'agency', label: 'Agency' }, { key: 'product', label: 'Product' }, { key: 'on_hand', label: 'On hand', type: 'int', sum: true }, { key: 'reserved', label: 'Reserved', type: 'int', sum: true }, { key: 'available', label: 'Available', type: 'int', sum: true }, { key: 'cost_value', label: 'Cost value', type: 'money', sum: true }, { key: 'sell_value', label: 'Selling value', type: 'money', sum: true }],
  },
  {
    key: 'pending-orders', title: 'Pending orders', desc: 'Booked orders not yet billed, SKU-wise or order-wise', group: 'Stock & orders',
    rpc: 'report_pending_orders', agency: true,
    by: [{ value: 'sku', label: 'SKU-wise' }, { value: 'order', label: 'Order-wise' }],
    columns: by => by === 'order'
      ? [{ key: 'date', label: 'Date', type: 'date' }, { key: 'booking', label: 'Booking' }, { key: 'shop', label: 'Shop' }, { key: 'rep', label: 'Rep' }, { key: 'total', label: 'Total', type: 'money', sum: true }, { key: 'printed', label: 'Printed', type: 'bool' }]
      : [{ key: 'name', label: 'Product' }, { key: 'orders', label: 'Orders', type: 'int' }, { key: 'qty', label: 'Qty pending', type: 'int', sum: true }],
  },
  {
    key: 'audits', title: 'Shop audits', desc: 'Surveys, stock taking and competitor checks done by reps', group: 'Field force',
    rpc: 'report_audits', range: true, agency: true,
    by: [{ value: 'ALL', label: 'All' }, { value: 'SURVEY', label: 'Survey' }, { value: 'STOCK_TAKE', label: 'Stock take' }, { value: 'COMPETITOR', label: 'Competitor' }, { value: 'MERCHANDISING', label: 'Merchandising' }, { value: 'IMAGES', label: 'Images' }],
    columns: () => [{ key: 'date', label: 'Date', type: 'date' }, { key: 'rep', label: 'Rep' }, { key: 'shop', label: 'Shop' }, { key: 'kind', label: 'Type' }, { key: 'summary', label: 'Summary' }, { key: 'photos', label: 'Photos', type: 'int' }, { key: 'notes', label: 'Notes' }],
  },
  {
    key: 'complaints', title: 'Complaints summary', desc: 'Complaints by type and status', group: 'Stock & orders',
    rpc: 'report_complaints', range: true, agency: true,
    columns: () => [{ key: 'type', label: 'Type' }, { key: 'total', label: 'Total', type: 'int', sum: true }, { key: 'open', label: 'Open', type: 'int', sum: true }, { key: 'in_review', label: 'In review', type: 'int', sum: true }, { key: 'resolved', label: 'Resolved', type: 'int', sum: true }, { key: 'rejected', label: 'Rejected', type: 'int', sum: true }],
  },
  {
    key: 'visits', title: 'Daily visit summary', desc: 'Visits, productive calls and lost calls per rep per day', group: 'Field force',
    rpc: 'report_visits', range: true, agency: true,
    columns: () => [{ key: 'date', label: 'Date', type: 'date' }, { key: 'rep', label: 'Rep' }, { key: 'visits', label: 'Visits', type: 'int', sum: true }, { key: 'productive', label: 'Productive', type: 'int', sum: true }, { key: 'lost', label: 'Lost calls', type: 'int', sum: true }, { key: 'productive_pct', label: 'Productive %', type: 'pct' }],
  },
  {
    key: 'attendance', title: 'Rep attendance', desc: 'Duty on / off times and odometer per rep per day', group: 'Field force',
    rpc: 'report_attendance', range: true, agency: true,
    columns: () => [{ key: 'date', label: 'Date', type: 'date' }, { key: 'rep', label: 'Rep' }, { key: 'on_time', label: 'Duty on', type: 'datetime' }, { key: 'off_time', label: 'Duty off', type: 'datetime' }, { key: 'start_odo', label: 'Start km', type: 'int' }, { key: 'end_odo', label: 'End km', type: 'int' }],
  },
];

export const LINKS: { title: string; desc: string; to: string; group: string }[] = [
  { title: 'Profit & Loss', desc: 'Sales, cost, expenses and net profit', to: '/profit-loss', group: 'Money' },
  { title: 'Sales summary & bills', desc: 'Net sales, discounts, VAT, returns, bill list, lost calls', to: '/sales-reports', group: 'Sales' },
  { title: 'Cheque register', desc: 'Pending, cleared and returned shop cheques', to: '/collections', group: 'Money' },
  { title: 'Expenses', desc: 'Expense, salary and wage entries', to: '/expense', group: 'Money' },
];
