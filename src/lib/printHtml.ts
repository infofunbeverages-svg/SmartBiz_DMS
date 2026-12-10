/** Opens a small print window with the given HTML body (works on phones and desktops). */
export const printHtml = (title: string, body: string) => {
  const w = window.open('', '_blank');
  if (!w) { alert('Allow pop-ups to print'); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:16px;font-size:12px}
  h1{font-size:18px;margin:0 0 2px} h2{font-size:14px;margin:14px 0 4px} .muted{color:#555}
  table{width:100%;border-collapse:collapse;margin:6px 0} th,td{border:1px solid #999;padding:4px 6px;text-align:left}
  th{background:#eee} td.n,th.n{text-align:right} .bad{color:#b00020;font-weight:bold} .ok{color:#0a7a2f;font-weight:bold}
  .sign{display:flex;justify-content:space-between;margin-top:40px} .sign div{width:30%;border-top:1px solid #000;padding-top:4px;text-align:center}
  @media print{button{display:none}}
</style></head><body>${body}<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
};

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
export const fmt = (n: number | string | null | undefined) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const qty = (n: number | string | null | undefined) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
