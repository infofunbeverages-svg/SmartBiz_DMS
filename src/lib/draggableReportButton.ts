/**
 * Makes the floating "Report a problem" button (injected by an external script) draggable,
 * so it never covers a button the user needs (Save, "+", etc.). The position is remembered.
 * Works with the button inside normal DOM or an open shadow root.
 */
const KEY = 'sb_report_btn_pos';
const MATCH = /report a problem/i;

type Pos = { x: number; y: number };

const loadPos = (): Pos | null => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v.x === 'number' ? v : null; } catch { return null; }
};
const savePos = (p: Pos) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ } };

const hasMatchingChild = (el: Element) => Array.from(el.children).some(c => MATCH.test(c.textContent || ''));

const climbToFixed = (el: HTMLElement): HTMLElement => {
  let cur: HTMLElement | null = el;
  while (cur) {
    if (getComputedStyle(cur).position === 'fixed') return cur;
    cur = cur.parentElement;
  }
  return el.closest('button') || el;
};

const findButton = (root: ParentNode): HTMLElement | null => {
  const all = Array.from(root.querySelectorAll<HTMLElement>('*'));
  for (const el of all) {
    if (el.shadowRoot) { const r = findButton(el.shadowRoot); if (r) return r; }
  }
  for (const el of all) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'HTML' || el.tagName === 'BODY') continue;
    if (!MATCH.test(el.textContent || '') || hasMatchingChild(el)) continue;
    const fixed = climbToFixed(el);
    if (fixed && fixed !== document.body && fixed !== document.documentElement) return fixed;
  }
  return null;
};

const place = (el: HTMLElement, p: Pos) => {
  const w = el.offsetWidth || 150, h = el.offsetHeight || 44;
  const x = Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth - w));
  const y = Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - h));
  el.style.setProperty('position', 'fixed', 'important');
  el.style.setProperty('left', `${x}px`, 'important');
  el.style.setProperty('top', `${y}px`, 'important');
  el.style.setProperty('right', 'auto', 'important');
  el.style.setProperty('bottom', 'auto', 'important');
  el.style.setProperty('touch-action', 'none', 'important');
};

const attach = (el: HTMLElement) => {
  if (el.dataset.sbDrag === '1') return;
  el.dataset.sbDrag = '1';
  el.style.setProperty('touch-action', 'none', 'important');
  const saved = loadPos();
  if (saved) place(el, saved);

  let startX = 0, startY = 0, offX = 0, offY = 0, moved = false, active = false;

  el.addEventListener('pointerdown', e => {
    active = true; moved = false;
    const r = el.getBoundingClientRect();
    startX = e.clientX; startY = e.clientY; offX = e.clientX - r.left; offY = e.clientY - r.top;
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  el.addEventListener('pointermove', e => {
    if (!active) return;
    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
    moved = true;
    e.preventDefault();
    place(el, { x: e.clientX - offX, y: e.clientY - offY });
  });
  const end = () => {
    if (!active) return;
    active = false;
    if (moved) {
      const r = el.getBoundingClientRect();
      savePos({ x: r.left, y: r.top });
      // a drag must not count as a click (it would open the report form)
      const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      el.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', stop, true), 400);
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => { const p = loadPos(); if (p) place(el, p); });
};

export const enableDraggableReportButton = () => {
  let timer: number | undefined;
  const scan = () => {
    const el = findButton(document);
    if (el) attach(el);
  };
  const obs = new MutationObserver(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(scan, 400);
  });
  const start = () => { scan(); obs.observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else window.addEventListener('DOMContentLoaded', start);
};
