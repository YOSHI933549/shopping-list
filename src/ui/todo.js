import { icon } from '../lib/icons.js';
import { BUCKETS, todoGroups, dueLabel, shortDate } from '../state/notes.js';
import { esc } from './util.js';

function dueHtml(todo, now) {
  const d = dueLabel(todo.due, now);
  return d ? `<span class="due${d.tone ? ' ' + d.tone : ''}">${esc(d.text)}</span>` : '';
}

function row(todo, now, armId) {
  const memo = todo.memo ? `<span class="memo">メモ：${esc(todo.memo)}</span>` : '';
  const armed = armId === todo.id;
  const del = `<button type="button" class="row-del${armed ? ' arm' : ''}" data-action="delete-todo" data-id="${esc(todo.id)}" aria-label="${esc(todo.text)}を${armed ? '消しますか' : '消す'}">${armed ? '消す？' : '消す'}</button>`;
  return `<div class="row todo" data-row="${esc(todo.id)}" data-swipe="todo"><div class="nm" data-action="edit-todo" data-id="${esc(todo.id)}">${esc(todo.text)}${dueHtml(todo, now)}${memo}</div>` +
    `${del}<button class="ck" data-action="check-todo" data-id="${esc(todo.id)}" aria-label="${esc(todo.text)}を済んだことにする"></button></div>`;
}

function card(title, testid, list, now, armId, emptyText) {
  const body = list.length ? list.map((t) => row(t, now, armId)).join('') : `<div class="hint">${esc(emptyText)}</div>`;
  return `<section class="card" data-testid="${testid}"><div class="store">${esc(title)}<small>${list.length}件</small></div>${body}</section>`;
}

export function renderTodo(state, ui, now = new Date()) {
  const g = todoGroups(state);
  const arm = ui.armDelete || null;
  const late = g.week.concat(g.someday).filter((t) => dueLabel(t.due, now)?.tone === 'late').length;
  const lateNote = late ? `<p class="nudge" data-testid="late-note">期日を過ぎたものが ${late}件あります。</p>` : '';
  const empty = !g.week.length && !g.someday.length;
  const main = empty
    ? `<div class="empty">${icon('todo', 56)}<b>やることはありません</b><p>右下の赤いペンのボタンで、<br>今週やることを書いてみよう。</p></div>`
    : `${lateNote}${card('今週やること', 'todo-week', g.week, now, arm, '今週のぶんはありません')}${card('いつかやること', 'todo-someday', g.someday, now, arm, 'まだありません')}`;
  const bar = g.done.length ? `<button class="done-bar" data-action="open-done" data-testid="done-bar"><span>済んだこと</span><span>${g.done.length}件 ›</span></button>` : '';
  return `<header><h1>やること</h1></header>
<main data-scroll>${main}</main>
<div class="dock">${bar}<div class="fabs"><button class="fab red" data-action="open-todo-add" aria-label="やることを書く">${icon('pencil', 26)}</button></div></div>`;
}

export function bucketPills(selected) {
  return BUCKETS.map((b) => `<button class="pill${b.id === selected ? ' on' : ''}" data-action="pick-bucket" data-id="${b.id}">${b.name}</button>`).join('');
}

export function todoRecent(state, ids) {
  const list = ids.map((id) => (state.todos || []).find((t) => t.id === id)).filter(Boolean).slice(-3).reverse();
  if (!list.length) return '<div class="hint">書いたものがここに出ます</div>';
  return list.map((t) => `<div class="rc">${icon(t.bucket === 'someday' ? 'note' : 'calendar', 24, '')}<span class="n">${esc(t.text)}</span><span class="st">${t.bucket === 'someday' ? 'いつか' : '今週'}${t.due ? '・' + esc(shortDate(t.due)) + 'まで' : ''}</span>` +
    `<button class="undo" data-action="undo-todo-add" data-id="${esc(t.id)}">取り消す</button></div>`).join('');
}

export function todoAddSheetHtml() {
  return `<div class="dim" data-action="close-sheet"></div>
<div class="sheet" role="dialog" aria-label="やることを書く"><div class="grab"></div>
<div class="sh-head"><h2>やることを書く</h2><button class="btn-ghost" data-action="close-sheet">閉じる</button></div>
<div class="count" data-testid="todo-count"></div>
<div class="recent" data-testid="todo-recent"></div>
<div class="label">いつやる？</div>
<div class="spills" data-testid="bucket-pills"></div>
<div class="input"><input id="todo-input" type="text" enterkeyhint="done" autocomplete="off" placeholder="今週やること"></div>
<div class="input due-in"><span class="yen">期日</span><input id="todo-due" type="date" aria-label="期日"><button type="button" class="undo" data-action="clear-due" data-id="todo-due">なし</button></div>
<div class="input memo hidden" id="todo-memo-wrap"><input id="todo-memo" type="text" autocomplete="off" placeholder="メモ（次に書くものにつきます）"></div>
<div class="acts"><button class="memo-b" data-action="toggle-todo-memo">＋メモ</button><button class="add-b" data-action="add-todo">追加</button></div></div>`;
}

export function todoEditSheetHtml(todo) {
  return `<div class="dim" data-action="close-sheet"></div>
<div class="sheet" role="dialog" aria-label="やることを直す"><div class="grab"></div>
<div class="sh-head"><h2>やることを直す</h2><button class="btn-ghost" data-action="close-sheet">閉じる</button></div>
<div class="input"><input id="todo-edit-text" type="text" autocomplete="off" value="${esc(todo.text)}" aria-label="内容"></div>
<div class="label">いつやる？</div>
<div class="spills" data-testid="bucket-pills">${bucketPills(todo.bucket)}</div>
<div class="input due-in"><span class="yen">期日</span><input id="todo-edit-due" type="date" value="${esc(todo.due || '')}" aria-label="期日"><button type="button" class="undo" data-action="clear-due" data-id="todo-edit-due">なし</button></div>
<div class="input memo"><input id="todo-edit-memo" type="text" autocomplete="off" value="${esc(todo.memo || '')}" placeholder="メモ（任意）"></div>
<div class="acts"><button class="add-b" data-action="save-todo" data-id="${esc(todo.id)}">保存</button></div></div>`;
}

export function doneSheetHtml(list) {
  const wipe = list.length
    ? `<div class="btnrow"><button type="button" class="btn sm" data-action="ask-clear-done" data-testid="clear-done">済んだこと ${list.length}件を片づける</button></div>`
    : '';
  const body = list.length
    ? `<div class="list-in-sheet">${list.map((t) => `<div class="brow"><div class="nm">${esc(t.text)}<small>${esc(shortDate(t.doneDate))}に済み${t.due ? '・期日 ' + esc(shortDate(t.due)) : ''}</small></div><button class="btn sm" data-action="undo-todo" data-id="${esc(t.id)}">戻す</button></div>`).join('')}</div>`
    : '<div class="hint">済んだことはまだありません</div>';
  return `<div class="dim" data-action="close-sheet"></div>
<div class="sheet" role="dialog" aria-label="済んだこと"><div class="grab"></div>
<div class="sh-head"><h2>済んだこと</h2><button class="btn-ghost" data-action="close-sheet">閉じる</button></div>
<div class="count"><b>${list.length}件</b> 済みました</div>${wipe}${body}</div>`;
}
