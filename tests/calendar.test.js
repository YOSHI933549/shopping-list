import { describe, it, expect } from 'vitest';
import { monthGrid, addMonths, ymOf, dayLabel, todosOn } from '../src/state/calendar.js';
import { renderTodo } from '../src/ui/todo.js';
import { initialState } from '../src/state/store.js';
import { addTodo, checkTodo } from '../src/state/notes.js';

const NOW = new Date('2026-12-11T09:00:00+09:00');

function base() {
  return typeof initialState === 'function' ? initialState() : structuredClone(initialState);
}

function sample() {
  let s = base();
  s = addTodo(s, { text: '粗大ゴミの申し込み', bucket: 'week', due: '2026-12-09' }, NOW).state;
  s = addTodo(s, { text: '車の点検を予約', bucket: 'week', due: '2026-12-15' }, NOW).state;
  s = addTodo(s, { text: '灯油を買う', bucket: 'week', due: '2026-12-15' }, NOW).state;
  s = addTodo(s, { text: '<b>年賀状</b>', bucket: 'someday', due: '2026-12-20' }, NOW).state;
  s = addTodo(s, { text: '本棚を片づける', bucket: 'someday' }, NOW).state;
  s = addTodo(s, { text: '済んだもの', bucket: 'week', due: '2026-12-15' }, NOW).state;
  return checkTodo(s, s.todos.find((t) => t.text === '済んだもの').id, NOW);
}

describe('カレンダーの計算', () => {
  it('月をまたいで動かせる', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 0)).toBe('2026-12');
    expect(ymOf('2026-12-11')).toBe('2026-12');
  });

  it('日付に曜日をつける', () => {
    expect(dayLabel('2026-12-11')).toBe('12/11(金)');
    expect(dayLabel('2027-01-03')).toBe('1/3(日)');
    expect(dayLabel('だめ')).toBe('');
  });

  it('日曜はじまりで、前後の空きを埋めて7の倍数にする', () => {
    const g = monthGrid(sample(), '2026-12', '2026-12-11', NOW);
    expect(g.label).toBe('2026年12月');
    // 2026/12/1 は火曜なので、前に2つ空き
    expect(g.cells[0]).toBeNull();
    expect(g.cells[1]).toBeNull();
    expect(g.cells[2]).toMatchObject({ date: '2026-12-01', day: 1 });
    expect(g.cells.length % 7).toBe(0);
    expect(g.cells.filter(Boolean)).toHaveLength(31);
  });

  it('期日の件数・過ぎた日・今日・選んだ日がわかる（済んだものは数えない）', () => {
    const g = monthGrid(sample(), '2026-12', '2026-12-15', NOW);
    const at = (d) => g.cells.find((c) => c && c.date === d);
    expect(at('2026-12-15')).toMatchObject({ count: 2, late: false, selected: true, today: false });
    expect(at('2026-12-09')).toMatchObject({ count: 1, late: true });
    expect(at('2026-12-11')).toMatchObject({ count: 0, today: true, selected: false });
    expect(at('2026-12-20').count).toBe(1);
  });

  it('ほかの月の期日は数えない', () => {
    const g = monthGrid(sample(), '2027-01', null, NOW);
    expect(g.cells.filter((c) => c && c.count)).toHaveLength(0);
  });

  it('その日が期日のまだ済んでいないものを返す', () => {
    expect(todosOn(sample(), '2026-12-15').map((t) => t.text)).toEqual(['車の点検を予約', '灯油を買う']);
    expect(todosOn(sample(), '2026-12-16')).toHaveLength(0);
  });
});

describe('やることタブのカレンダー表示', () => {
  it('リストでは期日の文字がカレンダーへのボタンになる', () => {
    const html = renderTodo(sample(), {}, NOW);
    expect(html).toContain('data-testid="todo-view"');
    expect(html).toContain('data-action="todo-due-jump" data-id="2026-12-15"');
    expect(html).not.toContain('data-testid="todo-cal"');
  });

  it('カレンダーでは月の表と、選んだ日のやることが出る', () => {
    const html = renderTodo(sample(), { todoView: 'cal', calDay: '2026-12-15' }, NOW);
    expect(html).toContain('data-testid="todo-cal"');
    expect(html).toContain('2026年12月');
    expect(html).toContain('12/15(火)');
    expect(html).toContain('車の点検を予約');
    expect(html).toContain('灯油を買う');
    expect(html).not.toContain('済んだもの</div>');
    expect(html).toContain('data-action="open-todo-add-on" data-id="2026-12-15"');
    expect(html).toContain('data-action="cal-today"');
    expect(html).toContain('data-testid="late-note"');
  });

  it('何も選んでいなければ今日を出し、空なら案内を出す', () => {
    const html = renderTodo(sample(), { todoView: 'cal' }, NOW);
    expect(html).toContain('12/11(金) 今日');
    expect(html).toContain('この日が期日のやることはありません');
    expect(html).not.toContain('data-action="cal-today"');
  });

  it('文字は逃がす', () => {
    const html = renderTodo(sample(), { todoView: 'cal', calDay: '2026-12-20' }, NOW);
    expect(html).toContain('&lt;b&gt;年賀状&lt;/b&gt;');
    expect(html).not.toContain('<b>年賀状');
  });

  it('やることが空でもカレンダーは出る', () => {
    const html = renderTodo(base(), { todoView: 'cal' }, NOW);
    expect(html).toContain('data-testid="todo-cal"');
    expect(html).not.toContain('やることはありません</b>');
  });
});
