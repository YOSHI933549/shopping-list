import { icon } from '../lib/icons.js';
import { BUCKETS, todoGroups, dueLabel, shortDate, ymd } from '../state/notes.js';
import { monthGrid, todosOn, dayLabel, ymOf } from '../state/calendar.js';
import { esc } from './util.js';

// 期日の文字はボタン。押すとカレンダーでその日が開く。
function dueHtml(todo, now) {
  const d = dueLabel(todo.due, now);
  return d ? `<button type="button" class="due${d.tone ? ' ' + d.tone : ''}" data-action="todo-due-jump" data-id="${esc(todo.due)}" aria-label="${esc(d.text)}。カレンダーでこの日を開く">${esc(d.text)}</button>` : '';
}

function row(todo, now, armId, opts = {}) {
  const memo = todo.memo ? `<span class="memo">メモ：${esc(todo.memo)}</span>` : '';
  const armed = armId === todo.id;
  const del = `<button type="button" class="row-del${armed ? ' arm' : ''}" data-action="delete-todo" data-id="${esc(todo.id)}" aria-label="${esc(todo.text)}を${armed ? '消しますか' : '消す'}">${armed ? '消す？' : '消す'}</button>`;
  return `<div class="row todo" data-row="${esc(todo.id)}" data-swipe="todo"><div class="nm" data-action="edit-todo" data-id="${esc(todo.id)}">${esc(todo.text)}${opts.noDue ? '' : dueHtml(todo, now)}${memo}</div>` +
    `${del}<button class="ck" data-action="check-todo" data-id="${esc(todo.id)}" aria-label="${esc(todo.text)}を済んだことにする"></button></div>`;
}

function card(title, testid, list, now, armId, emptyText) {
  const body = list.length ? list.map((t) => row(t, now, armId)).join('') : `<div class="hint">${esc(emptyText)}</div>`;
  return `<section class="card" data-testid="${testid}"><div class="store">${esc(title)}<small>${list.length}件</small></div>${body}</section>`;
}

function viewSwitch(view) {
  const b = (id, label) => `<button type="button" class="pill${view === id ? ' on' : ''}" data-action="todo-view" data-id="${id}" aria-pressed="${view === id}">${label}</button>`;
  return `<div class="vsw" role="group" aria-label="見かた" data-testid="todo-view">${b('list', 'リスト')}${b('cal', 'カレンダー')}</div>`;
}

function calendarHtml(state, ui, now, arm) {
  const today = ymd(now);
  const sel = ui.calDay || today;
  const g = monthGrid(state, ui.calMonth || ymOf(sel), sel, now);
  const cells = g.cells.map((c) => {
    if (!c) return '<span class="cal-x"></span>';
    const cls = `cal-d${c.today ? ' today' : ''}${c.selected ? ' sel' : ''}${c.late ? ' late' : ''}`;
    const dots = '<i></i>'.repeat(Math.min(c.count, 3));
    return `<button type="button" class="${cls}" data-action="cal-day" data-id="${c.date}" aria-label="${esc(dayLabel(c.date))}${c.today ? ' 今日' : ''} ${c.count}件" aria-pressed="${c.selected}"><span>${c.day}</span><span class="cal-dots">${dots}</span></button>`;
  }).join('');
  const back = g.ym !== ymOf(today) || sel !== today
    ? '<button type="button" class="btn-ghost" data-action="cal-today">今日</button>' : '<span class="cal-sp"></span>';
  const list = todosOn(state, sel);
  const rows = list.length ? list.map((t) => row(t, now, arm, { noDue: true })).join('') : '<div class="hint">この日が期日のやることはありません</div>';
  return `<section class="cal" data-testid="todo-cal"><div class="cal-head"><button type="button" class="cal-nav" data-action="cal-prev" aria-label="前の月">‹</button><b>${esc(g.label)}</b><button type="button" class="cal-nav" data-action="cal-next" aria-label="次の月">›</button>${back}</div>
<div class="cal-grid cal-wd" aria-hidden="true"><span>日</span><span>月</span><span>火</span><span>水</span><span>木</span><span>金</span><span>土</span></div>
<div class="cal-grid">${cells}</div></section>
<section class="card" data-testid="cal-day"><div class="store">${esc(dayLabel(sel))}${sel === today ? ' 今日' : ''}<small>${list.length}件</small></div>${rows}
<button type="button" class="cal-add" data-action="open-todo-add-on" data-id="${esc(sel)}">＋ この日が期日のやることを書く</button></section>`;
}

export function renderTodo(state, ui, now = new Date()) {
  const g = todoGroups(state);
  const arm = ui.armDelete || null;
  const view = ui.todoView === 'cal' ? 'cal' : 'list';
  const late = g.week.concat(g.someday).filter((t) => dueLabel(t.due, now)?.tone === 'late').length;
  const lateNote = late ? `<p class="nudge" data-testid="late-note">期日を過ぎたものが ${late}件あります。</p>` : '';
  const empty = !g.week.length && !g.someday.length;
  let main;
  if (view === 'cal') main = `${lateNote}${calendarHtml(state, ui, now, arm)}`;
  else if (empty) main = `<div class="empty">${icon('todo', 56)}<b>やることはありません</b><p>右下の赤いペンのボタンで、<br>今週やることを書いてみよう。</p></div>`;
  else main = `${lateNote}${card('今週やること', 'todo-week', g.week, now, arm, '今週のぶんはありません')}${card('いつかやること', 'todo-someday', g.someday, now, arm, 'まだありません')}`;
  const bar = g.done.length ? `<button class="done-bar" data-action="open-done" data-testid="done-bar"><span>済んだこと</span><span>${g.done.length}件 ›</span></button>` : '';
  return `<header class="todo-head"><h1>やること</h1>${viewSwitch(view)}</header>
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
