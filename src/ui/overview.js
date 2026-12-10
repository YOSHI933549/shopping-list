import { icon } from '../lib/icons.js';
import { overviewData, longDate } from '../state/overview.js';
import { shortDate } from '../state/notes.js';
import { esc } from './util.js';

function todoLine(t) {
  const due = t.label ? `<span class="due${t.label.tone ? ' ' + t.label.tone : ''}">${esc(t.label.text)}</span>` : '';
  const where = t.bucket === 'someday' ? '<span class="ov-tag">いつか</span>' : '';
  return `<li class="ov-line"><span class="ov-text">${esc(t.text)}</span>${where}${due}</li>`;
}

function card({ title, count, tab, testid, body, cls = '' }) {
  return `<section class="card ov-card${cls}" data-testid="${testid}">` +
    `<button type="button" class="store ov-head" data-action="tab" data-id="${tab}">${esc(title)}<small>${count}件 ›</small></button>${body}</section>`;
}

function list(items, empty) {
  return items.length ? `<ul class="ov-list">${items.join('')}</ul>` : `<p class="hint">${esc(empty)}</p>`;
}

/** すべての項目を一目で見るページ。見出しを押すと、そのタブへ移る。 */
export function renderOverview(state, now = new Date()) {
  const d = overviewData(state, now);
  const parts = [];
  if (d.urgent.length) {
    parts.push(card({
      title: d.lateCount ? '期日が近い・過ぎたやること' : '期日が近いやること',
      count: d.urgent.length, tab: 'todo', testid: 'ov-urgent', cls: ' ov-urgent',
      body: list(d.urgent.map(todoLine), ''),
    }));
  }
  parts.push(card({
    title: '今週やること', count: d.week.length, tab: 'todo', testid: 'ov-week',
    body: list(d.week.map(todoLine), d.urgent.length ? 'ほかにはありません' : 'ありません'),
  }));
  if (d.someday.length) {
    parts.push(card({ title: 'いつかやること', count: d.someday.length, tab: 'todo', testid: 'ov-someday', body: list(d.someday.map(todoLine), '') }));
  }
  const shop = d.shopping.map((s) => `<li class="ov-line ov-shop"><b>${esc(s.name)}</b><span class="ov-text">${s.items.map(esc).join('、')}</span></li>`);
  parts.push(card({
    title: '買い物リスト', count: d.shoppingCount, tab: 'list', testid: 'ov-shopping',
    body: list(shop, d.boughtToday ? `今日は${d.boughtToday}品買いました。残りはありません` : '買うものはありません'),
  }));
  const memoLines = d.memos.map((m) => `<li class="ov-line"><span class="ov-date">${esc(shortDate(m.date))}</span><span class="ov-text">${esc(String(m.text).split('\n')[0])}</span></li>`);
  if (d.memoCount > d.memos.length) memoLines.push(`<li class="ov-more">ほか ${d.memoCount - d.memos.length}件</li>`);
  parts.push(card({ title: '未整理のメモ', count: d.memoCount, tab: 'memo', testid: 'ov-memo', body: list(memoLines, '未整理のメモはありません') }));
  if (d.regulars.length) {
    parts.push(card({
      title: '定期購入品', count: d.regulars.length, tab: 'regular', testid: 'ov-regular',
      body: `<p class="ov-text ov-wrap">${d.regulars.map(esc).join('、')}</p>`,
    }));
  }
  const nothing = !d.urgent.length && !d.week.length && !d.someday.length && !d.shoppingCount && !d.memoCount;
  const head = nothing
    ? `<div class="empty">${icon('list', 56)}<b>いまは何もありません</b><p>やること・買い物・メモを書くと、<br>ここにまとめて出ます。</p></div>`
    : '';
  const done = d.doneToday ? `<p class="ov-done">今日済んだやること ${d.doneToday}件</p>` : '';
  return `<header><h1>一覧</h1><p class="ov-date-head" data-testid="ov-date">${esc(longDate(now))}</p></header>
<main class="plain" data-scroll>${head}${parts.join('')}${done}</main>`;
}
