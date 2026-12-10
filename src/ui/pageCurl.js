// 行の右下の角をつまんで左へ引くと、本のページのようにめくれる。
// 計算は src/lib/pageCurl.js。ここはタッチの扱いと描画だけ。
// 行には data-curl を付けておく（縦のスクロールはそのまま、左への横向きの動きだけ受け取る）。
import { icon } from '../lib/icons.js';
import {
  curlIntent, cornerPoint, shouldFlip, flipTarget, foldGeometry, polygonCss, easeOut,
} from '../lib/pageCurl.js';

const COLORS = {
  back: '#efe7d8', // 紙の裏
  edge: 'rgba(43,39,36,.35)',
};
const BACK_MS = 260;
const FLIP_MS = 480;
const COLLAPSE_MS = 250;

/**
 * root の中の [data-curl] の行に、角をつまんでめくる動きをつける。
 * canStart(row) が false の行は動かさない。めくり切って離すと onFlip(row) を呼ぶ（そこで消す）。
 */
export function attachPageCurl(root, { canStart = () => true, onFlip }) {
  let g = null;
  let swallowUntil = 0;

  // めくったあとの指を離した「クリック」で、品名の編集や済みのボタンが動かないようにする
  window.addEventListener('click', (e) => {
    if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  root.addEventListener('pointerdown', (e) => {
    if (g || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const row = e.target.closest?.('[data-curl]');
    if (!row || !root.contains(row) || e.target.closest('input,textarea,select')) return;
    if (!canStart(row)) return;
    g = { row, id: e.pointerId, sx: e.clientX, sy: e.clientY, mode: 'wait' };
  });

  // めくっている間は、指が縦にずれても画面をスクロールさせない（iPhone の Safari 向け）
  root.addEventListener('touchmove', (e) => {
    if (g && g.mode !== 'wait') e.preventDefault();
  }, { passive: false });

  window.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id || g.mode === 'anim') return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (g.mode === 'wait') {
      const intent = curlIntent(dx, dy);
      if (!intent) return;
      if (intent !== 'curl') { g = null; return; }
      begin(e);
    }
    e.preventDefault();
    g.P = cornerPoint(g.W, g.H, dx, dy);
    draw();
  }, { passive: false });

  const finish = (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.mode === 'wait') { g = null; return; }
    if (g.mode !== 'drag') return;
    swallowUntil = performance.now() + 400;
    const cancelled = e.type === 'pointercancel';
    if (!cancelled && shouldFlip(g.W, g.P)) {
      animate(flipTarget(g.W, g.H), FLIP_MS, collapse);
    } else {
      animate({ x: g.W, y: g.H }, BACK_MS, () => { cleanup(); g = null; });
    }
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function begin(e) {
    const { row } = g;
    const host = row.parentElement;
    host.classList.add('curl-host');
    row.classList.add('curling');
    document.body.classList.add('curl-active');
    try { row.setPointerCapture?.(e.pointerId); } catch { /* 取れなくても window で受ける */ }
    const W = row.offsetWidth;
    const H = row.offsetHeight;
    const pad = Math.min(H, 40); // 角が行より上へ持ち上がったぶんも描けるように
    const under = document.createElement('div');
    under.className = 'curl-under';
    under.setAttribute('aria-hidden', 'true');
    under.innerHTML = `${icon('trash', 18)}<span>消す</span>`;
    Object.assign(under.style, { left: `${row.offsetLeft}px`, top: `${row.offsetTop}px`, width: `${W}px`, height: `${H}px` });
    const canvas = document.createElement('canvas');
    canvas.className = 'curl-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round((H + pad) * dpr);
    Object.assign(canvas.style, { left: `${row.offsetLeft}px`, top: `${row.offsetTop - pad}px`, width: `${W}px`, height: `${H + pad}px` });
    // 行の前に入れる（後ろに入れると :last-child の線の消し方が変わる）。重なりは z-index で決める
    host.insertBefore(under, row);
    host.insertBefore(canvas, row);
    Object.assign(g, { mode: 'drag', W, H, pad, dpr, under, canvas, ctx: canvas.getContext('2d'), P: { x: W, y: H } });
  }

  function poly(ctx, pts) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function draw() {
    const { ctx, W, H, pad, dpr, P, row } = g;
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H + pad);
    ctx.translate(0, pad);
    const geo = foldGeometry(W, H, P);
    if (!geo) { row.style.clipPath = ''; return; }
    // 表の紙：めくれた部分を切り取る
    row.style.clipPath = polygonCss(geo.keep);
    row.style.webkitClipPath = row.style.clipPath;
    const { n, m, len } = geo;
    // 折り目のきわに落ちる影
    if (geo.keep.length) {
      ctx.save();
      poly(ctx, geo.keep);
      ctx.clip();
      const reach = Math.min(28, len);
      const sh = ctx.createLinearGradient(m.x, m.y, m.x - n.x * reach, m.y - n.y * reach);
      sh.addColorStop(0, 'rgba(43,39,36,.22)');
      sh.addColorStop(1, 'rgba(43,39,36,0)');
      ctx.fillStyle = sh;
      ctx.fillRect(-W, -H - pad, W * 3, H * 3 + pad * 2);
      ctx.restore();
    }
    // めくれた紙の裏：折り目で裏返して描く
    if (geo.flap.length) {
      ctx.save();
      ctx.transform(...geo.matrix);
      poly(ctx, geo.flap);
      ctx.clip();
      ctx.fillStyle = COLORS.back;
      ctx.fillRect(0, 0, W, H);
      const span = Math.max(10, len / 2);
      const gr = ctx.createLinearGradient(m.x, m.y, m.x + n.x * span, m.y + n.y * span);
      gr.addColorStop(0, 'rgba(43,39,36,.16)');
      gr.addColorStop(0.35, 'rgba(255,255,255,.5)');
      gr.addColorStop(1, 'rgba(43,39,36,.06)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = COLORS.edge;
      ctx.lineWidth = 0.9;
      poly(ctx, geo.flap);
      ctx.stroke();
      ctx.restore();
    }
  }

  function animate(to, dur, done) {
    g.mode = 'anim';
    const from = { ...g.P };
    const t0 = performance.now();
    const step = (now) => {
      if (!g) return;
      const e = easeOut((now - t0) / dur);
      g.P = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      draw();
      if (e < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  }

  // めくり切ったら、行の高さを縮めてから消す
  function collapse() {
    const { row, under, canvas } = g;
    canvas.remove();
    const shrink = `height ${COLLAPSE_MS}ms ease, padding ${COLLAPSE_MS}ms ease, opacity ${COLLAPSE_MS}ms ease, border-color ${COLLAPSE_MS}ms ease`;
    row.style.height = `${g.H}px`;
    row.style.maxHeight = 'none';
    under.style.transition = shrink;
    row.getBoundingClientRect();
    row.style.transition = shrink;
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
      onFlip(done.row);
    }, COLLAPSE_MS);
  }

  function cleanup() {
    if (!g) return;
    const { row, under, canvas } = g;
    under?.remove();
    canvas?.remove();
    row.classList.remove('curling');
    row.parentElement?.classList.remove('curl-host');
    document.body.classList.remove('curl-active');
    for (const k of ['clipPath', 'webkitClipPath', 'height', 'maxHeight', 'transition', 'paddingTop', 'paddingBottom', 'borderBottomColor']) row.style[k] = '';
  }
}
