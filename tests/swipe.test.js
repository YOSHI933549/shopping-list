import { describe, it, expect } from 'vitest';
import { swipeIntent, swipeOffset, shouldRemove, liftAmount, rowTransform } from '../src/lib/swipe.js';

describe('横に引くか、スクロールか', () => {
  it('少ししか動いていなければ、まだ決めない', () => {
    expect(swipeIntent(-4, 3)).toBe(null);
  });
  it('左へ横向きに動いたら引く', () => {
    expect(swipeIntent(-20, 5)).toBe('swipe');
  });
  it('縦向き・右向きは引かない（縦のスクロールを邪魔しない）', () => {
    expect(swipeIntent(-6, 30)).toBe('none');
    expect(swipeIntent(25, 2)).toBe('none');
    expect(swipeIntent(-14, 14)).toBe('none');
  });
});

describe('ずらす量と離したとき', () => {
  it('左へはそのまま、右へはほとんど動かない', () => {
    expect(swipeOffset(-80)).toBe(-80);
    expect(swipeOffset(40)).toBeCloseTo(6);
  });
  it('幅の40%以上引いたら消す。手前なら戻す', () => {
    expect(shouldRemove(300, -121)).toBe(true);
    expect(shouldRemove(300, -100)).toBe(false);
  });
  it('素早く左へはらったら、短くても消す', () => {
    expect(shouldRemove(300, -40, -1)).toBe(true);
    expect(shouldRemove(300, -10, -1)).toBe(false);
    expect(shouldRemove(300, -40, -0.2)).toBe(false);
  });
});

describe('浮き具合', () => {
  it('引き始めで浮ききり、引いていなければ浮かない', () => {
    expect(liftAmount(0)).toBe(0);
    expect(liftAmount(-12)).toBeCloseTo(0.5);
    expect(liftAmount(-100)).toBe(1);
    expect(liftAmount(20)).toBe(0);
  });
  it('浮くと少し大きく、少し上へ', () => {
    expect(rowTransform(-50, 1)).toBe('translate3d(-50px, -3px, 0) scale(1.03)');
    expect(rowTransform(0, 0)).toBe('translate3d(0px, 0px, 0) scale(1)');
  });
});
