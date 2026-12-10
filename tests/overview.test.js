import { describe, it, expect } from 'vitest';
import { overviewData, longDate, shouldReturnHome, RETURN_HOME_MS, showRegularTab, tabBadges, badgeText } from '../src/state/overview.js';
import { renderOverview } from '../src/ui/overview.js';
import { initialState, addItem, addRegular } from '../src/state/store.js';
import { addTodo, checkTodo, addMemo, setMemoSorted } from '../src/state/notes.js';

const NOW = new Date('2026-12-10T20:00:00+09:00');

function sample() {
  let s = initialState();
  s = addTodo(s, { text: '役所に書類', bucket: 'week', due: '2026-12-08' }, NOW).state;
  s = addTodo(s, { text: '振込', bucket: 'someday', due: '2026-12-11' }, NOW).state;
  s = addTodo(s, { text: '部屋の片づけ', bucket: 'week' }, NOW).state;
  s = addTodo(s, { text: '年賀状', bucket: 'week', due: '2026-12-25' }, NOW).state;
  s = addTodo(s, { text: '本を返す', bucket: 'someday' }, NOW).state;
  s = addTodo(s, { text: '済んだもの', bucket: 'week' }, NOW).state;
  s = checkTodo(s, s.todos.find((t) => t.text === '済んだもの').id, NOW);
  s = addItem(s, { name: '牛乳', storeId: s.stores[0].id }, NOW).state;
  s = addItem(s, { name: '卵', storeId: s.stores[0].id }, NOW).state;
  s = addItem(s, { name: 'シャンプー', storeId: s.stores[1].id }, NOW).state;
  s = addMemo(s, '旅行の候補\n箱根か伊豆', NOW).state;
  s = addMemo(s, '片づいた', NOW).state;
  s = setMemoSorted(s, s.memos.find((m) => m.text === '片づいた').id, true);
  s = addRegular(s, { name: 'お米', storeId: s.stores[0].id }).state;
  return s;
}

describe('一覧のまとめ', () => {
  it('期日が過ぎた・近いやることを先にまとめ、ほかは今週といつかに分ける', () => {
    const d = overviewData(sample(), NOW);
    expect(d.urgent.map((t) => t.text)).toEqual(['役所に書類', '振込']);
    expect(d.lateCount).toBe(1);
    expect(d.week.map((t) => t.text)).toEqual(['年賀状', '部屋の片づけ']);
    expect(d.someday.map((t) => t.text)).toEqual(['本を返す']);
    expect(d.doneToday).toBe(1);
  });

  it('買い物はお店ごと、メモは未整理だけ、定期購入品は名前', () => {
    const s = sample();
    const d = overviewData(s, NOW);
    expect(d.shoppingCount).toBe(3);
    expect(d.shopping[0]).toMatchObject({ name: s.stores[0].name, items: ['牛乳', '卵'] });
    expect(d.memoCount).toBe(1);
    expect(d).not.toHaveProperty('regulars');
  });

  it('メモは5件まで出し、残りは件数にする', () => {
    let s = initialState();
    for (let i = 0; i < 7; i++) s = addMemo(s, `メモ${i}`, new Date(NOW.getTime() + i * 1000)).state;
    const d = overviewData(s, NOW);
    expect(d.memos).toHaveLength(5);
    expect(d.memoCount).toBe(7);
    expect(renderOverview(s, NOW)).toContain('ほか 2件');
  });

  it('日付は曜日つき', () => {
    expect(longDate(NOW)).toBe('12月10日（木）');
  });
});

describe('一覧の描画', () => {
  it('見出しから各タブへ移れ、文字は逃がす', () => {
    let s = sample();
    s = addTodo(s, { text: '<i>x</i>', bucket: 'week' }, NOW).state;
    const html = renderOverview(s, NOW);
    for (const id of ['todo', 'list', 'memo']) expect(html).toContain(`data-action="tab" data-id="${id}"`);
    expect(html).not.toContain('ov-regular');
    expect(html).toContain('data-testid="ov-urgent"');
    expect(html).toContain('過ぎています');
    expect(html).toContain('旅行の候補');
    expect(html).not.toContain('箱根か伊豆');
    expect(html).toContain('&lt;i&gt;x&lt;/i&gt;');
    expect(html).toContain('今日済んだやること 1件');
  });

  it('何もないときは案内だけ', () => {
    const html = renderOverview(initialState(), NOW);
    expect(html).toContain('いまは何もありません');
    expect(html).not.toContain('ov-urgent');
  });
});

describe('開き直したときに一覧へ戻すか', () => {
  it('30分以上たっていれば戻す。それより短い・記録が無いときは戻さない', () => {
    const t = 1_000_000_000;
    expect(shouldReturnHome(t, t + RETURN_HOME_MS)).toBe(true);
    expect(shouldReturnHome(t, t + RETURN_HOME_MS - 1)).toBe(false);
    expect(shouldReturnHome(null, t)).toBe(false);
  });
});

describe('定期購入品のタブ', () => {
  it('ふだんは出さず、設定で出したときだけ出す。登録した品は消さない', () => {
    const base = initialState();
    const s = addRegular(base, { name: 'お米', storeId: base.stores[0].id }).state;
    expect(showRegularTab(s)).toBe(false);
    expect(showRegularTab({ ...s, settings: { ...s.settings, showRegularTab: true } })).toBe(true);
    expect(showRegularTab(null)).toBe(false);
    expect(s.regulars).toHaveLength(1);
  });
});

describe('下のタブの件数', () => {
  it('まだ済んでいないものだけ数える。0件のタブは出さない', () => {
    // 買い物3品、やること5件（済んだ1件は数えない）、未整理のメモ1件（整理済みは数えない）
    expect(tabBadges(sample())).toEqual({ list: 3, todo: 5, memo: 1 });
    expect(tabBadges(initialState())).toEqual({});
    expect(badgeText(2)).toBe('2');
    expect(badgeText(120)).toBe('99+');
  });
});
