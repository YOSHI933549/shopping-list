import { describe, it, expect } from 'vitest';
import * as S from '../src/state/store.js';
import * as N from '../src/state/notes.js';

const at = (s) => new Date(s);
const base = () => S.initialState();

describe('やること', () => {
  it('追加・空は無視・区分と期日を整える', () => {
    const r = N.addTodo(base(), { text: ' 年賀状を出す ', bucket: 'week', due: '2026-12-20' }, at('2026-12-10T10:00:00'));
    expect(r.todo).toMatchObject({ text: '年賀状を出す', bucket: 'week', due: '2026-12-20', doneAt: null });
    expect(N.addTodo(r.state, { text: '  ' }).todo).toBeNull();
    const odd = N.addTodo(base(), { text: 'a', bucket: 'zzz', due: '12/20' }).todo;
    expect(odd.bucket).toBe('week');
    expect(odd.due).toBeNull();
  });

  it('済み → 済んだこと、戻す', () => {
    const { state, todo } = N.addTodo(base(), { text: '散髪' });
    const done = N.checkTodo(state, todo.id, at('2026-12-10T21:00:00'));
    expect(N.todoGroups(done).week).toHaveLength(0);
    expect(N.todoGroups(done).done[0]).toMatchObject({ id: todo.id, doneDate: '2026-12-10' });
    const back = N.undoTodo(done, todo.id);
    expect(N.todoGroups(back).week).toHaveLength(1);
    expect(back.todos[0].doneAt).toBeNull();
    expect(N.checkTodo(done, todo.id)).toBe(done);
  });

  it('直す: 空の内容は受け付けない', () => {
    const { state, todo } = N.addTodo(base(), { text: 'a' });
    const s2 = N.updateTodo(state, todo.id, { text: 'b', bucket: 'someday', due: '2027-01-05', memo: ' 駅前 ' });
    expect(s2.todos[0]).toMatchObject({ text: 'b', bucket: 'someday', due: '2027-01-05', memo: '駅前' });
    expect(N.updateTodo(s2, todo.id, { text: '  ' })).toBe(s2);
    expect(N.updateTodo(s2, todo.id, { due: null }).todos[0].due).toBeNull();
  });

  it('消す・元の位置へ戻す・済んだことを片づける', () => {
    let s = base();
    for (const t of ['a', 'b', 'c']) s = N.addTodo(s, { text: t }).state;
    const b = s.todos[1];
    const gone = N.removeTodo(s, b.id);
    expect(gone.todos.map((t) => t.text)).toEqual(['a', 'c']);
    expect(N.insertTodo(gone, b, 1).todos.map((t) => t.text)).toEqual(['a', 'b', 'c']);
    expect(N.insertTodo(s, b, 0)).toBe(s);
    const d = N.checkTodo(s, s.todos[0].id);
    expect(N.clearDoneTodos(d).todos.map((t) => t.text)).toEqual(['b', 'c']);
    expect(N.clearDoneTodos(s)).toBe(s);
  });

  it('並び: 期日の近い順、期日なしは後ろ', () => {
    let s = base();
    s = N.addTodo(s, { text: '期日なし' }, at('2026-12-01T00:00:00')).state;
    s = N.addTodo(s, { text: '20日', due: '2026-12-20' }).state;
    s = N.addTodo(s, { text: '12日', due: '2026-12-12' }).state;
    s = N.addTodo(s, { text: 'いつか', bucket: 'someday' }).state;
    const g = N.todoGroups(s);
    expect(g.week.map((t) => t.text)).toEqual(['12日', '20日', '期日なし']);
    expect(g.someday.map((t) => t.text)).toEqual(['いつか']);
  });

  it('期日の表示', () => {
    const now = at('2026-12-10T09:00:00');
    expect(N.dueLabel('2026-12-08', now)).toEqual({ text: '12/8まで（過ぎています）', tone: 'late' });
    expect(N.dueLabel('2026-12-10', now)).toEqual({ text: '今日まで（12/10）', tone: 'soon' });
    expect(N.dueLabel('2026-12-11', now)).toEqual({ text: '明日まで（12/11）', tone: 'soon' });
    expect(N.dueLabel('2026-12-13', now)).toEqual({ text: '12/13まで（あと3日）', tone: 'soon' });
    expect(N.dueLabel('2026-12-24', now)).toEqual({ text: '12/24まで', tone: '' });
    expect(N.dueLabel(null, now)).toBeNull();
    expect(N.daysUntil('2027-01-01', at('2026-12-31T23:59:00'))).toBe(1);
  });
});

describe('メモ', () => {
  it('追加すると日付がつき、新しい順に出る', () => {
    let s = N.addMemo(base(), '電球が切れそう', at('2026-12-09T08:00:00')).state;
    s = N.addMemo(s, '  \n  ', at('2026-12-10T08:00:00')).state;
    s = N.addMemo(s, '保育園の\n持ち物', at('2026-12-10T08:00:00')).state;
    const g = N.memoGroups(s);
    expect(g.open.map((m) => m.text)).toEqual(['保育園の\n持ち物', '電球が切れそう']);
    expect(g.open[0].date).toBe('2026-12-10');
    expect(N.shortDate(g.open[0].date)).toBe('12/10');
  });

  it('整理済み・未整理へ・消す・戻す', () => {
    const { state, memo } = N.addMemo(base(), 'a');
    const sorted = N.setMemoSorted(state, memo.id, true);
    expect(N.memoGroups(sorted)).toMatchObject({ open: [], sorted: [{ id: memo.id }] });
    expect(N.memoGroups(N.setMemoSorted(sorted, memo.id, false)).open).toHaveLength(1);
    const gone = N.removeMemo(sorted, memo.id);
    expect(gone.memos).toHaveLength(0);
    expect(N.insertMemo(gone, sorted.memos[0], 0).memos).toHaveLength(1);
  });

  it('やることへ: 1行目が内容、いつかに入り、メモは整理済み', () => {
    const { state, memo } = N.addMemo(base(), '網戸を直す\nホームセンターで部品');
    const r = N.memoToTodo(state, memo.id);
    expect(r.todo).toMatchObject({ text: '網戸を直す', bucket: 'someday', memo: 'メモより：網戸を直す\nホームセンターで部品' });
    expect(r.state.memos[0].sorted).toBe(true);
    const one = N.addMemo(base(), '電話する');
    expect(N.memoToTodo(one.state, one.memo.id).todo.memo).toBe('');
    expect(N.memoToTodo(base(), 'nope').todo).toBeNull();
  });
});

describe('保存データ（todos / memos）', () => {
  it('初期状態は空', () => {
    expect(base().todos).toEqual([]);
    expect(base().memos).toEqual([]);
  });

  it('古いデータ（todos / memos なし）も読め、買い物のデータは変わらない', () => {
    const old = { version: 1, stores: S.DEFAULT_STORES, items: [{ id: 'i1', name: '牛乳', storeId: 'aeon', memo: '' }], bought: [], regulars: [], settings: {} };
    const r = S.importJSON(JSON.stringify(old));
    expect(r.ok).toBe(true);
    expect(r.state.todos).toEqual([]);
    expect(r.state.memos).toEqual([]);
    expect(r.state.items[0]).toMatchObject({ id: 'i1', name: '牛乳', storeId: 'aeon' });
    expect(r.state.version).toBe(S.VERSION);
  });

  it('書き出し → 取り込みで残る', () => {
    let s = N.addTodo(base(), { text: '年末の掃除', due: '2026-12-28' }).state;
    s = N.addMemo(s, 'ゴミの日を確認').state;
    const added = N.addTodo(s, { text: '済んだ' });
    s = N.checkTodo(added.state, added.todo.id);
    const r = S.importJSON(S.exportJSON(s));
    expect(r.ok).toBe(true);
    expect(r.state.todos).toEqual(s.todos);
    expect(r.state.memos[0].text).toBe('ゴミの日を確認');
  });

  it('壊れた行は落とし、変な値は直す', () => {
    const data = {
      ...base(),
      todos: [
        { id: 't1', text: 'ok', bucket: 'nope', due: 'bad', doneAt: '2026-12-10T12:00:00.000Z' },
        { id: 't1', text: 'dup' }, { id: 't2', text: '   ' }, { text: 'no id' }, 'x', null,
      ],
      memos: [{ id: 'm1', text: 'a', at: '2026-12-10T01:00:00.000Z', sorted: 1 }, { id: 'm2' }],
    };
    const r = S.importJSON(JSON.stringify(data));
    expect(r.ok).toBe(true);
    expect(r.state.todos).toHaveLength(1);
    expect(r.state.todos[0]).toMatchObject({ id: 't1', bucket: 'week', due: null, memo: '' });
    expect(r.state.todos[0].doneDate).toMatch(/^2026-12-1[01]$/);
    expect(r.state.memos).toHaveLength(1);
    expect(r.state.memos[0]).toMatchObject({ id: 'm1', sorted: true });
    expect(r.state.memos[0].date).toMatch(/^2026-12-10$/);
  });

  it('todos が配列でなくても全体は読める', () => {
    const r = S.importJSON(JSON.stringify({ ...base(), todos: 'x', memos: { a: 1 } }));
    expect(r.ok).toBe(true);
    expect(r.state.todos).toEqual([]);
    expect(r.state.memos).toEqual([]);
  });

  it('保存と読み込み（localStorage 相当）', () => {
    const mem = new Map();
    const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    let s = N.addTodo(base(), { text: 'a' }).state;
    s = N.addMemo(s, 'b').state;
    expect(S.save(s, storage)).toBe(true);
    const loaded = S.load(storage);
    expect(loaded.problem).toBeNull();
    expect(loaded.state.todos[0].text).toBe('a');
    expect(loaded.state.memos[0].text).toBe('b');
  });
});
