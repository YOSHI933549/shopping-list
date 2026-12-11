// 行を左へドラッグして消す動きの計算（純粋関数）。タッチと見た目は src/ui/swipeDelete.js。

/** これだけ動いたら、横に引くのか縦にスクロールするのかを決める。 */
export const SWIPE_START_PX = 10;
/** 行の幅のこの割合より左まで引いて離したら消す。 */
export const SWIPE_REMOVE_AT = 0.4;
/** ドラッグ中に浮かせる大きさ（拡大率と、上へずらす px）。 */
export const LIFT_SCALE = 1.03;
export const LIFT_Y = -3;

/**
 * 指の動きから、横に引くか・縦にスクロールするか・まだ決めないかを返す。
 * 左へ横向きに動いたときだけ引く。右向きや縦向きは今までどおり。
 */
export function swipeIntent(dx, dy, threshold = SWIPE_START_PX) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < threshold && ay < threshold) return null;
  if (dx < 0 && ax > ay * 1.2) return 'swipe';
  return 'none';
}

/** 行をずらす量。右へは動かさない（少しだけ引っぱれる手ごたえを残す）。 */
export function swipeOffset(dx) {
  return dx < 0 ? dx : dx * 0.15;
}

/** 離したとき消すか。幅の40%以上、または素早く左へはらったら消す。 */
export function shouldRemove(W, offset, velocity = 0, at = SWIPE_REMOVE_AT) {
  if (offset <= -W * at) return true;
  return offset < -24 && velocity < -0.6; // px/ms
}

/** 引いた量に合わせた浮き具合（0〜1）。少し引いたらすぐ浮ききる。 */
export function liftAmount(offset) {
  return Math.min(1, Math.abs(Math.min(0, offset)) / 24);
}

/** 行の見た目（transform）。浮くほど少し大きく、少し上へ。 */
export function rowTransform(offset, lift) {
  const s = 1 + (LIFT_SCALE - 1) * lift;
  const y = LIFT_Y * lift;
  return `translate3d(${Math.round(offset * 10) / 10}px, ${Math.round(y * 10) / 10}px, 0) scale(${Math.round(s * 1000) / 1000})`;
}
