import { jsPDF } from 'jspdf';
import { supabase } from './supabase';

export type PageSize = 'A4' | 'A5' | 'LETTER' | 'THERMAL80' | 'THERMAL58' | 'CUSTOM';

export interface BillConfig {
  // page
  pageSize: PageSize; orientation: 'portrait' | 'landscape'; customW: number; customH: number;
  margin: number; fontSize: number; accent: string;
  // logo
  showLogo: boolean; logoAlign: 'left' | 'center' | 'right'; logoHeight: number;
  // header
  headerAlign: 'left' | 'center' | 'right';
  companyName: string; tagline: string; address: string; phones: string; email: string; extraHeader: string;
  // labels
  titleInvoice: string; titleDelivery: string; titleReceipt: string; copyLabel: string;
  // show / hide
  showAgencyName: boolean; showShopAddress: boolean; showShopPhone: boolean; showShopBr: boolean;
  showRep: boolean; showPayment: boolean; showItemNo: boolean; showSignatures: boolean;
  signatureLeft: string; signatureRight: string;
  // footer
  footerText: string; thankYouText: string;
}

export const DEFAULT_CONFIG: BillConfig = {
  pageSize: 'A4', orientation: 'portrait', customW: 100, customH: 150, margin: 12, fontSize: 10, accent: '#0f2744',
  showLogo: true, logoAlign: 'left', logoHeight: 18,
  headerAlign: 'left',
  companyName: '', tagline: '', address: '', phones: '', email: '', extraHeader: '',
  titleInvoice: 'INVOICE', titleDelivery: 'DELIVERY BILL', titleReceipt: 'PAYMENT RECEIPT', copyLabel: '',
  showAgencyName: true, showShopAddress: true, showShopPhone: true, showShopBr: true,
  showRep: true, showPayment: true, showItemNo: false, showSignatures: true,
  signatureLeft: 'Delivered by', signatureRight: 'Received by',
  footerText: '', thankYouText: 'Thank you for your business!',
};

export const PAGE_LABELS: Record<PageSize, string> = {
  A4: 'A4 (210 × 297 mm)', A5: 'A5 (148 × 210 mm)', LETTER: 'Letter (8.5 × 11 in)',
  THERMAL80: 'Thermal roll 80 mm', THERMAL58: 'Thermal roll 58 mm', CUSTOM: 'Custom size',
};

export interface BillData {
  kind: 'INVOICE' | 'DELIVERY' | 'RECEIPT';
  number: string; date: string; agencyName?: string;
  shop?: { name?: string; address?: string; address_line2?: string; area?: string; phone?: string; land_numbers?: string[] | null; br_number?: string } | null;
  repName?: string; payment?: string;
  items: { name: string; qty: number; price: number; total: number; free?: boolean }[];
  subTotal?: number; discount?: number; vatLabel?: string; tax?: number;
  net: number; totalLabel?: string; note?: string;
  extraRows?: { label: string; value: number }[];
}

export interface LoadedTemplate { cfg: BillConfig; logo: string | null }

/** Agency template → company default → built-in default. Never throws (bills must always print). */
export async function loadBillTemplate(agencyId?: string | null): Promise<LoadedTemplate> {
  const fallback: LoadedTemplate = { cfg: { ...DEFAULT_CONFIG }, logo: null };
  if (!agencyId) return fallback;
  try {
    const { data: ag } = await supabase.from('agencies').select('company_id').eq('id', agencyId).maybeSingle();
    const cid = (ag as any)?.company_id as string | undefined;
    const filter = cid ? `agency_id.eq.${agencyId},and(company_id.eq.${cid},agency_id.is.null)` : `agency_id.eq.${agencyId}`;
    const { data } = await supabase.from('bill_templates').select('*').or(filter);
    const rows = (data as any[]) || [];
    const row = rows.find(r => r.agency_id === agencyId) || rows.find(r => !r.agency_id);
    if (!row) return fallback;
    return { cfg: { ...DEFAULT_CONFIG, ...(row.config || {}) }, logo: row.logo_data || null };
  } catch { return fallback; }
}

// ---------------------------------------------------------------- rendering
const clean = (s: any) => String(s ?? '').replace(/[^\u0000-\u00ff]/g, '');   // jsPDF default font = Latin only
const hex = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0x0f2744;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const fmt = (n: number) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function pageDims(cfg: BillConfig): { w: number; h: number } {   // h = 0 → auto height (thermal)
  if (cfg.pageSize === 'THERMAL80') return { w: 80, h: 0 };
  if (cfg.pageSize === 'THERMAL58') return { w: 58, h: 0 };
  let w = 210, h = 297;
  if (cfg.pageSize === 'A5') { w = 148; h = 210; }
  else if (cfg.pageSize === 'LETTER') { w = 215.9; h = 279.4; }
  else if (cfg.pageSize === 'CUSTOM') { w = Math.max(40, cfg.customW || 100); h = Math.max(60, cfg.customH || 150); }
  if (cfg.orientation === 'landscape' && cfg.pageSize !== 'CUSTOM') return { w: h, h: w };
  return { w, h };
}

interface Ctx { draw: boolean; W: number; H: number; addPage: () => void }

function drawBill(doc: jsPDF, d: BillData, cfg: BillConfig, logo: string | null, o: Ctx): number {
  const { draw, W, H } = o;
  const m = Math.max(3, cfg.margin), R = W - m, inner = W - 2 * m;
  const fs = Math.max(6, cfg.fontSize), lh = fs * 0.3528 * 1.45;
  const narrow = W < 100;
  const accent = hex(cfg.accent);
  let y = m;

  const font = (style: 'normal' | 'bold' | 'italic', size: number) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const T = (s: string, x: number, yy: number, opt?: any) => { if (draw) doc.text(clean(s), x, yy, opt); };
  const line = (x1: number, y1: number, x2: number, y2: number, wdt = 0.2, col: [number, number, number] = [150, 150, 150]) => {
    if (!draw) return; doc.setLineWidth(wdt); doc.setDrawColor(col[0], col[1], col[2]); doc.line(x1, y1, x2, y2);
  };
  const ensure = (need: number) => { if (y + need > H - m) { o.addPage(); y = m; } };
  const wrap = (s: string, width: number): string[] => (doc.splitTextToSize(clean(s), width) as string[]);
  const ax = (a: 'left' | 'center' | 'right') => (a === 'center' ? W / 2 : a === 'right' ? R : m);
  const paragraph = (s: string, a: 'left' | 'center' | 'right', style: 'normal' | 'bold' | 'italic', size: number, color = 40) => {
    if (!s || !s.trim()) return;
    font(style, size); if (draw) doc.setTextColor(color);
    s.split('\n').forEach(raw => wrap(raw, inner).forEach(l => { ensure(lh); T(l, ax(a), y + lh * 0.75, { align: a }); y += lh; }));
  };

  // ---- logo
  if (cfg.showLogo && logo) {
    try {
      const p = doc.getImageProperties(logo);
      let h = Math.max(5, cfg.logoHeight); let w = (h * p.width) / p.height;
      if (w > inner) { w = inner; h = (w * p.height) / p.width; }
      const x = cfg.logoAlign === 'center' ? (W - w) / 2 : cfg.logoAlign === 'right' ? R - w : m;
      if (draw) doc.addImage(logo, p.fileType, x, y, w, h);
      y += h + 2;
    } catch { /* bad image – skip */ }
  }

  // ---- header block
  const hName = cfg.companyName || (cfg.showAgencyName ? d.agencyName || '' : '');
  paragraph(hName, cfg.headerAlign, 'bold', fs + 5, 15);
  paragraph(cfg.tagline, cfg.headerAlign, 'italic', fs - 1, 90);
  paragraph(cfg.address, cfg.headerAlign, 'normal', fs - 1, 70);
  if (cfg.phones) paragraph(`Tel: ${cfg.phones}`, cfg.headerAlign, 'normal', fs - 1, 70);
  paragraph(cfg.email, cfg.headerAlign, 'normal', fs - 1, 70);
  paragraph(cfg.extraHeader, cfg.headerAlign, 'normal', fs - 1, 70);
  y += 1.5; line(m, y, R, y, 0.6, accent); y += 3;

  // ---- title + number
  const isReceipt = d.kind === 'RECEIPT';
  const title = d.kind === 'INVOICE' ? cfg.titleInvoice : isReceipt ? (cfg.titleReceipt || 'PAYMENT RECEIPT') : cfg.titleDelivery;
  font('bold', fs + 3); if (draw) doc.setTextColor(accent[0], accent[1], accent[2]);
  ensure(lh * 2); T(title, m, y + lh * 0.8); 
  if (cfg.copyLabel) { font('italic', fs - 1); if (draw) doc.setTextColor(110); T(cfg.copyLabel, R, y + lh * 0.8, { align: 'right' }); }
  y += lh * 1.4;

  const kv = (k: string, v: string, bold = false) => {
    if (!v) return;
    font(bold ? 'bold' : 'normal', fs); if (draw) doc.setTextColor(30);
    wrap(`${k}${v}`, inner).forEach(l => { ensure(lh); T(l, m, y + lh * 0.75); y += lh; });
  };
  if (narrow) { kv('No: ', d.number, true); kv('Date: ', d.date); }
  else {
    font('normal', fs); if (draw) doc.setTextColor(30);
    ensure(lh); T(`No: ${d.number}`, m, y + lh * 0.75); T(`Date: ${d.date}`, R, y + lh * 0.75, { align: 'right' }); y += lh;
  }
  if (cfg.showAgencyName && d.agencyName && cfg.companyName) kv('Agency: ', d.agencyName);
  const sh = d.shop;
  kv('Customer: ', sh?.name || '-', true);
  if (sh && cfg.showShopAddress) {
    const addr = [sh.address, sh.address_line2, sh.area].filter(Boolean).join(', ');
    if (addr) kv('', addr);
  }
  if (sh && cfg.showShopPhone) {
    const ph = [sh.phone, ...(sh.land_numbers || [])].filter(Boolean).join(' / ');
    if (ph) kv('Tel: ', ph);
  }
  if (sh && cfg.showShopBr && sh.br_number) kv('BR No: ', sh.br_number);
  if ((cfg.showRep || isReceipt) && d.repName) kv(isReceipt ? 'Collected by: ' : 'Sales rep: ', d.repName);
  if ((cfg.showPayment || isReceipt) && d.payment) kv('Payment: ', d.payment);
  y += 2;

  // ---- items
  const wTot = Math.max(24, W * 0.16), wPrice = Math.max(22, W * 0.14), wQty = Math.max(12, W * 0.09);
  const totR = R, priceR = R - wTot, qtyR = priceR - wPrice;
  const noW = cfg.showItemNo ? 7 : 0;
  const nameX = m + noW, nameW = qtyR - wQty - nameX - 1;

  if (!narrow) {
    ensure(lh * 2);
    if (draw) { doc.setFillColor(accent[0], accent[1], accent[2]); doc.rect(m, y, inner, lh + 0.8, 'F'); doc.setTextColor(255); }
    font('bold', fs - 0.5);
    if (cfg.showItemNo) T('#', m + 1, y + lh * 0.8);
    T(isReceipt ? 'Invoice' : 'Item', nameX + 1, y + lh * 0.8);
    if (!isReceipt) { T('Qty', qtyR, y + lh * 0.8, { align: 'right' }); T('Price', priceR, y + lh * 0.8, { align: 'right' }); }
    T(isReceipt ? 'Amount' : 'Total', totR - 1, y + lh * 0.8, { align: 'right' });
    y += lh + 2;
  } else { line(m, y, R, y, 0.3); y += 1.5; }

  d.items.forEach((it, i) => {
    const nm = `${it.name}${it.free ? ' (FREE)' : ''}`;
    if (draw) doc.setTextColor(25);
    font('normal', fs);
    if (!narrow) {
      const nl = wrap(nm, nameW);
      ensure(lh * nl.length + 1);
      if (cfg.showItemNo) T(String(i + 1), m + 1, y + lh * 0.75);
      nl.forEach((l, k) => T(l, nameX + 1, y + lh * 0.75 + k * lh));
      if (!isReceipt) { T(String(it.qty), qtyR, y + lh * 0.75, { align: 'right' }); T(fmt(it.price), priceR, y + lh * 0.75, { align: 'right' }); }
      T(fmt(it.total), totR - 1, y + lh * 0.75, { align: 'right' });
      y += lh * nl.length;
      line(m, y + 0.4, R, y + 0.4, 0.1, [220, 220, 220]); y += 1;
    } else {
      const nl = wrap(`${cfg.showItemNo ? `${i + 1}. ` : ''}${nm}`, inner);
      ensure(lh * (nl.length + 1) + 1);
      nl.forEach(l => { T(l, m, y + lh * 0.75); y += lh; });
      if (isReceipt) { T(fmt(it.total), R, y - lh * 0.25, { align: 'right' }); }
      else { T(`${it.qty} x ${fmt(it.price)}`, m + 2, y + lh * 0.75); T(fmt(it.total), R, y + lh * 0.75, { align: 'right' }); y += lh; }
    }
  });
  y += 1; line(m, y, R, y, 0.4, accent); y += 2;

  // ---- totals
  const totalsTop = y;
  const tx = narrow ? m : qtyR - wQty - 6;
  const row = (k: string, v: string, bold = false) => {
    ensure(lh); font(bold ? 'bold' : 'normal', bold ? fs + 1 : fs); if (draw) doc.setTextColor(25);
    T(k, tx, y + lh * 0.8); T(v, R - 1, y + lh * 0.8, { align: 'right' }); y += lh * (bold ? 1.25 : 1);
  };
  if (d.kind === 'INVOICE') {
    row('Sub total', fmt(d.subTotal ?? d.net));
    if (Number(d.discount) > 0) row('Discount', `-${fmt(d.discount!)}`);
    if (d.vatLabel) row(d.vatLabel, fmt(d.tax || 0));
    row(d.totalLabel || 'NET TOTAL', fmt(d.net), true);
  } else if (isReceipt) {
    row(d.totalLabel || 'AMOUNT RECEIVED', fmt(d.net), true);
    (d.extraRows || []).forEach(r => row(r.label, fmt(r.value)));
  } else row(d.totalLabel || 'ORDER TOTAL', fmt(d.net), true);

  // ---- note / signatures / footer
  if (d.note) {
    if (narrow) { y += 2; paragraph(`Note: ${d.note}`, 'left', 'italic', fs - 3, 110); }
    else {
      // wide bill: small note in the empty space on the left, beside the totals
      const nw = Math.max(20, tx - m - 4);
      font('italic', fs - 3); if (draw) doc.setTextColor(110);
      let ny = totalsTop;
      wrap(`Note: ${d.note}`, nw).forEach(l => { T(l, m, ny + lh * 0.7); ny += lh * 0.85; });
      if (ny > y) y = ny;
    }
  }
  if (cfg.showSignatures) {
    y += lh * 2.2; ensure(lh * 3);
    font('normal', fs - 0.5); if (draw) doc.setTextColor(60);
    if (narrow) {
      T(`${cfg.signatureLeft}: ____________`, m, y); y += lh * 1.6; T(`${cfg.signatureRight}: ____________`, m, y); y += lh;
    } else {
      const half = inner / 2 - 4;
      line(m, y, m + half, y, 0.2, [90, 90, 90]); line(R - half, y, R, y, 0.2, [90, 90, 90]);
      T(cfg.signatureLeft, m, y + lh * 0.9); T(cfg.signatureRight, R - half, y + lh * 0.9); y += lh * 1.4;
    }
  }
  if (cfg.footerText || cfg.thankYouText) y += 3;
  paragraph(cfg.footerText, 'center', 'normal', fs - 1.5, 90);
  paragraph(cfg.thankYouText, 'center', 'bold', fs - 0.5, 50);
  return y;
}

/** Renders one PDF containing every bill (one page each, extra pages if a bill is long). */
export function renderBills(bills: BillData[], cfg: BillConfig, logo: string | null): jsPDF {
  const dims = pageDims(cfg);
  const scratch = new jsPDF({ unit: 'mm', format: [dims.w, 300] });
  let doc: jsPDF | null = null;
  bills.forEach(b => {
    let H = dims.h;
    if (!H) {
      const y = drawBill(scratch, b, cfg, logo, { draw: false, W: dims.w, H: 100000, addPage: () => {} });
      H = Math.max(60, Math.ceil(y + cfg.margin));
    }
    const size: [number, number] = [dims.w, H];
    const orient = dims.w > H ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ unit: 'mm', format: size, orientation: orient });
    else doc.addPage(size, orient);
    const d = doc;
    drawBill(d, b, cfg, logo, { draw: true, W: dims.w, H, addPage: () => d.addPage(size, orient) });
  });
  return doc || new jsPDF();
}

export const SAMPLE_BILL: BillData = {
  kind: 'INVOICE', number: 'INV-000123', date: new Date().toISOString().slice(0, 10), agencyName: 'Sample Agency',
  shop: { name: 'Sunil Stores', address: 'No 12, Main Street', address_line2: 'Near the bus stand', area: 'Kandy', phone: '0771234567', land_numbers: ['0812223344'], br_number: 'PV 12345' },
  repName: 'Nuwan Perera', payment: 'CASH (PAID)',
  items: [
    { name: 'Cola 1L', qty: 5, price: 250, total: 1250 },
    { name: 'Orange Juice 500ml', qty: 2, price: 180, total: 360 },
    { name: 'Water 1.5L (promo)', qty: 1, price: 0, total: 0, free: true },
  ],
  subTotal: 1610, discount: 125, vatLabel: 'VAT 18%', tax: 267.3, net: 1752.3,
};
