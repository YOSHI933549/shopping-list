import { icon } from '../lib/icons.js';
import { memoGroups, shortDate } from '../state/notes.js';
import { esc } from './util.js';

function row(memo, armId) {
  const armed = armId === memo.id;
  const del = `<button type="button" class="row-del${armed ? ' arm' : ''}" data-action="delete-memo" data-id="${esc(memo.id)}" aria-label="このメモを${armed ? '消しますか' : '消す'}">${armed ? '消す？' : '消す'}</button>`;
  const acts = memo.sorted
    ? `<button type="button" class="btn sm" data-action="memo-unsort" data-id="${esc(memo.id)}">未整理へ</button>${del}`
    : `<button type="button" class="btn sm" data-action="memo-to-todo" data-id="${esc(memo.id)}">やることへ</button><button type="button" class="btn sm" data-action="memo-sort" data-id="${esc(memo.id)}">整理済みへ</button>${del}`;
  return `<div class="mrow" data-row="${esc(memo.id)}" data-swipe="memo"><div class="mdate">${esc(shortDate(memo.date))}</div><div class="mtext">${esc(memo.text)}</div><div class="macts">${acts}</div></div>`;
}

export function renderMemo(state, ui) {
  const g = memoGroups(state);
  const arm = ui.armDelete || null;
  const open = g.open.length
    ? `<section class="card" data-testid="memo-open"><div class="store">未整理のメモ<small>${g.open.length}件</small></div>${g.open.map((m) => row(m, arm)).join('')}</section>`
    : `<div class="empty">${icon('note', 56)}<b>未整理のメモはありません</b><p>思いついたことを、上の欄に<br>そのまま書いておけます。</p></div>`;
  let sorted = '';
  if (g.sorted.length) {
    sorted = ui.memoShowSorted
      ? `<section class="card sorted" data-testid="memo-sorted"><div class="store">整理済み<small>${g.sorted.length}件</small></div>${g.sorted.map((m) => row(m, arm)).join('')}</section><div class="btnrow"><button type="button" class="btn sm" data-action="memo-toggle-sorted">整理済みをたたむ</button></div>`
      : `<div class="btnrow"><button type="button" class="btn sm" data-action="memo-toggle-sorted" data-testid="memo-show-sorted">整理済み ${g.sorted.length}件を見る</button></div>`;
  }
  return `<header><h1>メモ</h1>
<form class="memo-form" data-form="memo"><textarea id="memo-text" class="memo-text" rows="2" enterkeyhint="done" placeholder="思いついたことを書く" aria-label="メモ"></textarea><button class="btn red" type="submit">書く</button></form></header>
<main class="plain" data-scroll>${open}${sorted}</main>`;
}
