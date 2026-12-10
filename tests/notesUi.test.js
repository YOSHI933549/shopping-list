import { describe, it, expect } from 'vitest';
import { renderTodo, todoAddSheetHtml, todoEditSheetHtml, doneSheetHtml } from '../src/ui/todo.js';
import { renderMemo } from '../src/ui/memo.js';
import { syncSection, syncStatusText } from '../src/ui/sync.js';
import { initialState } from '../src/state/store.js';
import { addTodo, checkTodo, addMemo, setMemoSorted } from '../src/state/notes.js';

const NOW = new Date('2026-12-10T09:00:00+09:00');

function base() {
  return typeof initialState === 'function' ? initialState() : structuredClone(initialState);
}

describe('やることタブの描画', () => {
  it('空のときは案内を出す', () => {
    const html = renderTodo(base(), {}, NOW);
    expect(html).toContain('やることはありません');
    expect(html).toContain('data-action="open-todo-add"');
    expect(html).not.toContain('done-bar');
  });

  it('今週・いつか・済んだことを分けて出し、文字は逃がす', () => {
    let s = base();
    s = addTodo(s, { text: '<b>役所</b>', bucket: 'week', due: '2026-12-08' }, NOW).state;
    s = addTodo(s, { text: '本を返す', bucket: 'someday' }, NOW).state;
    s = addTodo(s, { text: '済んだもの', bucket: 'week' }, NOW).state;
    const doneId = s.todos.find((t) => t.text === '済んだもの').id;
    s = checkTodo(s, doneId, NOW);
    const html = renderTodo(s, {}, NOW);
    expect(html).toContain('data-testid="todo-week"');
    expect(html).toContain('data-testid="todo-someday"');
    expect(html).toContain('&lt;b&gt;役所&lt;/b&gt;');
    expect(html).not.toContain('<b>役所');
    expect(html).toContain('過ぎています');
    expect(html).toContain('data-testid="late-note"');
    expect(html).toContain('済んだこと');
    expect(doneSheetHtml(s.todos.filter((t) => t.doneAt))).toContain('data-action="undo-todo"');
  });

  it('追加と編集のシートに入力欄がある', () => {
    expect(todoAddSheetHtml()).toContain('id="todo-input"');
    expect(todoAddSheetHtml()).toContain('id="todo-due"');
    const html = todoEditSheetHtml({ id: 't1', text: 'a"b', bucket: 'week', due: null, memo: '' });
    expect(html).toContain('id="todo-edit-text"');
    expect(html).not.toContain('a"b');
  });
});

describe('メモタブの描画', () => {
  it('未整理と整理済みを分ける', () => {
    let s = base();
    s = addMemo(s, '思いつき', NOW).state;
    s = addMemo(s, '片づいた', NOW).state;
    const id = s.memos.find((m) => m.text === '片づいた').id;
    s = setMemoSorted(s, id, true);
    const closed = renderMemo(s, {});
    expect(closed).toContain('data-testid="memo-open"');
    expect(closed).toContain('整理済み 1件を見る');
    expect(closed).not.toContain('data-testid="memo-sorted"');
    const opened = renderMemo(s, { memoShowSorted: true });
    expect(opened).toContain('data-testid="memo-sorted"');
    expect(opened).toContain('未整理へ');
  });
});

describe('スプレッドシートの欄', () => {
  it('つないでいないときは手順と入力欄を出す', () => {
    const html = syncSection(null, {});
    expect(html).toContain('id="sync-url"');
    expect(html).toContain('data-action="sync-make-key"');
    expect(syncStatusText(null)).toBe('まだつないでいません');
  });
  it('つないでいるときは送るボタンを出し、合言葉は出さない', () => {
    const key = 'k'.repeat(43);
    const html = syncSection({ enabled: true, url: 'https://script.google.com/macros/s/abcdefghijklmnopqrstu/exec', key, dirty: false, lastOkAt: NOW.toISOString(), lastError: null }, {});
    expect(html).toContain('data-action="sync-now"');
    expect(html).not.toContain(key);
  });
});
