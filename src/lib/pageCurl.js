// 項目の右下の角をつまんで、本のページのようにめくる動きの計算（純粋関数）。
// 描画とタッチの扱いは src/ui/pageCurl.js。座標は行の左上を原点にした px。

/** これだけ動いたら、めくるかスクロールかを決める。 */
export const CURL_START_PX = 10;
/** 行の幅のこの割合より左まで角を持っていって離したら、めくり切って消す。 */
export const CURL_FLIP_AT = 0.55;

/**
 * 指の動きから、めくるか・縦にスクロールするか・まだ決めないかを返す。
 * 左へ横向きに動いたときだけめくる。右向きや縦向きは今までどおり。
 */
export function curlIntent(dx, dy, threshold = CURL_START_PX) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < threshold && ay < threshold) return null;
  if (dx < 0 && ax > ay * 1.2) return 'curl';
  return 'none';
}

/**
 * 指の動き(dx, dy)から、持ち上がった角の位置 P を出す。
 * 左へ引くほど角が斜めに持ち上がる（lift = min(H*1.1, -dx*0.35)）。縦の動きもそのまま足す。
 */
export function cornerPoint(W, H, dx, dy) {
  const x = Math.min(0, dx);
  const lift = Math.min(H * 1.1, -x * 0.35);
  return { x: W + x * 1.15, y: Math.min(H, H + dy - lift) };
}

/** 離した位置で、めくり切るか（true）元に戻すか（false）。 */
export function shouldFlip(W, P, at = CURL_FLIP_AT) {
  return P.x < W * at;
}

/** めくり切ったときに角を運ぶ先。 */
export function flipTarget(W, H) {
  return { x: -W * 1.05, y: -H * 0.2 };
}

/**
 * 四角形 (0,0)-(W,H) を、直線 nx*x + ny*y = c で切った片側の多角形。
 * side が 'keep' なら nx*x+ny*y <= c の側、'flap' なら >= c の側。
 */
export function clipRect(W, H, nx, ny, c, side) {
  const sgn = side === 'flap' ? -1 : 1;
  const f = (p) => sgn * (c - (nx * p[0] + ny * p[1]));
  const pts = [[0, 0], [W, 0], [W, H], [0, H]];
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const fa = f(a);
    const fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * 角が P にあるときの折り目。元の右下の角 C=(W,H) と P の垂直二等分線が折り目。
 * - keep: 表のまま残る紙の形（行の中の座標）
 * - flap: めくれる部分の形（折り返す前の座標）。matrix で折り目に対して裏返すと、紙の裏として見える位置になる
 * - matrix: [a, b, c, d, e, f]（canvas の transform / CSS の matrix と同じ並び）
 * - n: 折り目から角の側を向く単位ベクトル、m: 折り目の中点、len: C から P までの長さ
 * 角がほとんど動いていなければ null。
 */
export function foldGeometry(W, H, P) {
  const vx = W - P.x;
  const vy = H - P.y;
  const len = Math.hypot(vx, vy);
  if (len < 0.5) return null;
  const nx = vx / len;
  const ny = vy / len;
  const mx = (W + P.x) / 2;
  const my = (H + P.y) / 2;
  const d = mx * nx + my * ny;
  return {
    n: { x: nx, y: ny },
    m: { x: mx, y: my },
    len,
    keep: clipRect(W, H, nx, ny, d, 'keep'),
    flap: clipRect(W, H, nx, ny, d, 'flap'),
    matrix: [1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * d * nx, 2 * d * ny],
  };
}

/** 多角形を CSS の clip-path: polygon(...) の文字にする。 */
export function polygonCss(pts) {
  if (!pts.length) return 'polygon(0 0, 0 0, 0 0)';
  return `polygon(${pts.map(([x, y]) => `${round(x)}px ${round(y)}px`).join(', ')})`;
}

function round(v) {
  return Math.round(v * 100) / 100;
}

/** 0〜1 を、はじめ速く終わりゆっくりにする。 */
export function easeOut(k) {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
}
