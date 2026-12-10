// 行を左へドラッグすると消せる。引いている間は行が少し浮く。
// 計算は src/lib/swipe.js。ここはタッチの扱いと見た目だけ。
// 行には data-swipe を付けておく（縦のスクロールはそのまま、左への横向きの動きだけ受け取る）。
import { icon } from '../lib/icons.js';
import { swipeIntent, swipeOffset, shouldRemove, liftAmount, rowTransform } from '../lib/swipe.js';

const BACK_MS = 220;
const OUT_MS = 200;
const COLLAPSE_MS = 250;

function shadow(lift) {
  const k = Math.round(lift * 100) / 100;
  return k ? `0 ${6 * k}px ${16 * k}px rgba(43,39,36,${0.2 * k}), 0 1px 2px rgba(43,39,36,${0.12 * k})` : '';
}

/**
 * root の中の [data-swipe] の行を、左へドラッグして消せるようにする。
 * canStart(row) が false の行は動かさない。消すところまで引いて離すと onRemove(row) を呼ぶ。
 */
export function attachSwipeDelete(root, { canStart = () => true, onRemove }) {
  let g = null;
  let swallowUntil = 0;

  // 引いたあとの指を離した「クリック」で、品名の編集や済みの丸が動かないようにする
  window.addEventListener('click', (e) => {
    if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  root.addEventListener('pointerdown', (e) => {
    if (g || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const row = e.target.closest?.('[data-swipe]');
    if (!row || !root.contains(row) || e.target.closest('input,textarea,select')) return;
    if (!canStart(row)) return;
    g = { row, id: e.pointerId, sx: e.clientX, sy: e.clientY, mode: 'wait', offset: 0, lastX: e.clientX, lastT: performance.now(), v: 0 };
  });

  // 引いている間は、指が縦にずれても画面をスクロールさせない（iPhone の Safari 向け）
  root.addEventListener('touchmove', (e) => {
    if (g && g.mode === 'drag') e.preventDefault();
  }, { passive: false });

  window.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id || g.mode === 'anim') return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (g.mode === 'wait') {
      const intent = swipeIntent(dx, dy);
      if (!intent) return;
      if (intent !== 'swipe') { g = null; return; }
      begin(e);
    }
    e.preventDefault();
    const now = performance.now();
    if (now > g.lastT) g.v = (e.clientX - g.lastX) / (now - g.lastT);
    g.lastX = e.clientX;
    g.lastT = now;
    g.offset = swipeOffset(dx);
    paint(g.offset);
  }, { passive: false });

  const finish = (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.mode === 'wait') { g = null; return; }
    if (g.mode !== 'drag') return;
    swallowUntil = performance.now() + 400;
    if (e.type !== 'pointercancel' && shouldRemove(g.W, g.offset, g.v)) slideOut();
    else slideBack();
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function begin(e) {
    const { row } = g;
    const host = row.parentElement;
    host.classList.add('swipe-host');
    row.classList.add('swiping');
    document.body.classList.add('swipe-active');
    try { row.setPointerCapture?.(e.pointerId); } catch { /* 取れなくても window で受ける */ }
    const W = row.offsetWidth;
    const H = row.offsetHeight;
    const under = document.createElement('div');
    under.className = 'swipe-under';
    under.setAttribute('aria-hidden', 'true');
    under.innerHTML = `${icon('trash', 18)}<span>消す</span>`;
    Object.assign(under.style, { left: `${row.offsetLeft}px`, top: `${row.offsetTop}px`, width: `${W}px`, height: `${H}px` });
    host.insertBefore(under, row); // 行の前に入れる（後ろだと :last-child の線の消え方が変わる）
    Object.assign(g, { mode: 'drag', W, H, under });
  }

  function paint(offset, liftOverride) {
    const lift = liftOverride ?? liftAmount(offset);
    g.row.style.transform = rowTransform(offset, lift);
    g.row.style.boxShadow = shadow(lift);
    g.under.classList.toggle('ready', shouldRemove(g.W, offset));
  }

  function slideBack() {
    g.mode = 'anim';
    g.row.style.transition = `transform ${BACK_MS}ms ease, box-shadow ${BACK_MS}ms ease`;
    paint(0, 0);
    setTimeout(() => { cleanup(); g = null; }, BACK_MS);
  }

  // 左の外まで滑らせてから、行の高さを縮めて消す
  function slideOut() {
    g.mode = 'anim';
    const { row, under, W, H } = g;
    row.style.transition = `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in`;
    row.style.transform = rowTransform(-W * 1.1, 1);
    row.style.opacity = '0';
    setTimeout(() => {
      if (!g) return;
      const shrink = `height ${COLLAPSE_MS}ms ease, padding ${COLLAPSE_MS}ms ease, opacity ${COLLAPSE_MS}ms ease, border-color ${COLLAPSE_MS}ms ease`;
      row.style.transition = 'none';
      row.style.height = `${H}px`;
      row.style.maxHeight = 'none';
      row.getBoundingClientRect();
      row.style.transition = shrink;
      under.style.transition = shrink;
      row.style.height = '0px';
      row.style.paddingTop = '0px';
      row.style.paddingBottom = '0px';
      row.style.borderBottomColor = 'transparent';
      under.style.height = '0px';
      under.style.opacity = '0';
      setTimeout(() => {
        const done = g;
        cleanup();
        g = null;
        if (done) onRemove(done.row);
      }, COLLAPSE_MS);
    }, OUT_MS);
  }

  function cleanup() {
    if (!g) return;
    const { row, under } = g;
    under?.remove();
    row.classList.remove('swiping');
    row.parentElement?.classList.remove('swipe-host');
    document.body.classList.remove('swipe-active');
    for (const k of ['transform', 'boxShadow', 'transition', 'opacity', 'height', 'maxHeight', 'paddingTop', 'paddingBottom', 'borderBottomColor']) row.style[k] = '';
  }
}
