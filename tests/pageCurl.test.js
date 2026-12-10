import { describe, it, expect } from 'vitest';
import {
  curlIntent, cornerPoint, shouldFlip, flipTarget, clipRect, foldGeometry, polygonCss, easeOut, CURL_FLIP_AT,
} from '../src/lib/pageCurl.js';

const W = 300;
const H = 50;

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
const apply = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f];

describe('めくるか、スクロールか', () => {
  it('少ししか動いていなければ、まだ決めない', () => {
    expect(curlIntent(-4, 3)).toBe(null);
  });
  it('左へ横向きに動いたらめくる', () => {
    expect(curlIntent(-20, 5)).toBe('curl');
  });
  it('縦向き・右向きはめくらない（縦のスクロールを邪魔しない）', () => {
    expect(curlIntent(-6, 30)).toBe('none');
    expect(curlIntent(25, 2)).toBe('none');
    expect(curlIntent(-14, 14)).toBe('none');
  });
});

describe('角の位置', () => {
  it('動かしていなければ右下の角のまま', () => {
    expect(cornerPoint(W, H, 0, 0)).toEqual({ x: W, y: H });
  });
  it('左へ引くほど角が斜めに持ち上がる（上限は行の高さの1.1倍）', () => {
    const a = cornerPoint(W, H, -40, 0);
    const b = cornerPoint(W, H, -100, 0);
    expect(a.x).toBeCloseTo(W - 46);
    expect(a.y).toBeCloseTo(H - 14);
    expect(b.y).toBeLessThan(a.y);
    expect(cornerPoint(W, H, -1000, 0).y).toBeCloseTo(H - H * 1.1);
  });
  it('右へ動かしても角は右下から先へは行かない', () => {
    expect(cornerPoint(W, H, 50, 0)).toEqual({ x: W, y: H });
  });
  it('縦の動きも角の位置に入る。下へは行の下端まで', () => {
    expect(cornerPoint(W, H, -40, -10).y).toBeCloseTo(H - 24);
    expect(cornerPoint(W, H, -40, 100).y).toBe(H);
  });
});

describe('離したとき', () => {
  it('行の幅の45%ほど引いたらめくり切る。手前なら戻す', () => {
    expect(shouldFlip(W, { x: W * (CURL_FLIP_AT - 0.01), y: 0 })).toBe(true);
    expect(shouldFlip(W, { x: W * (CURL_FLIP_AT + 0.01), y: 0 })).toBe(false);
  });
  it('めくり切る先は行の左の外', () => {
    const t = flipTarget(W, H);
    expect(t.x).toBeLessThan(0);
    expect(t.y).toBeLessThan(0);
  });
});

describe('折り目', () => {
  it('角が動いていなければ折り目はない', () => {
    expect(foldGeometry(W, H, { x: W, y: H })).toBe(null);
  });
  it('表に残る紙と、めくれる紙で、行をちょうど分ける', () => {
    const geo = foldGeometry(W, H, cornerPoint(W, H, -80, 0));
    expect(area(geo.keep) + area(geo.flap)).toBeCloseTo(W * H);
    expect(area(geo.flap)).toBeGreaterThan(0);
    expect(area(geo.keep)).toBeGreaterThan(area(geo.flap));
  });
  it('裏返すと、元の右下の角が指の位置へ来る', () => {
    const P = cornerPoint(W, H, -120, -5);
    const geo = foldGeometry(W, H, P);
    const [x, y] = apply(geo.matrix, [W, H]);
    expect(x).toBeCloseTo(P.x);
    expect(y).toBeCloseTo(P.y);
  });
  it('折り目の上の点は、裏返しても動かない', () => {
    const geo = foldGeometry(W, H, cornerPoint(W, H, -90, 0));
    const [x, y] = apply(geo.matrix, [geo.m.x, geo.m.y]);
    expect(x).toBeCloseTo(geo.m.x);
    expect(y).toBeCloseTo(geo.m.y);
  });
  it('めくり切った先では、表に残る紙はない', () => {
    const geo = foldGeometry(W, H, flipTarget(W, H));
    expect(area(geo.keep)).toBeCloseTo(0);
  });
});

describe('四角の切り分け', () => {
  it('縦の線で左右に分ける', () => {
    expect(area(clipRect(100, 10, 1, 0, 40, 'keep'))).toBeCloseTo(400);
    expect(area(clipRect(100, 10, 1, 0, 40, 'flap'))).toBeCloseTo(600);
  });
  it('線が四角の外なら片側は空', () => {
    expect(clipRect(100, 10, 1, 0, 200, 'flap')).toEqual([]);
    expect(area(clipRect(100, 10, 1, 0, 200, 'keep'))).toBeCloseTo(1000);
  });
});

describe('その他', () => {
  it('clip-path の文字にする', () => {
    expect(polygonCss([[0, 0], [10.123, 0], [10, 5]])).toBe('polygon(0px 0px, 10.12px 0px, 10px 5px)');
    expect(polygonCss([])).toBe('polygon(0 0, 0 0, 0 0)');
  });
  it('動きのゆるみ', () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(2)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
  });
});
