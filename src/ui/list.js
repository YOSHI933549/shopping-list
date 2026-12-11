import { icon, itemIcon } from '../lib/icons.js';
import { categorize, aisleIndex } from '../lib/categorize.js';
import { formatYen } from '../lib/price.js';
import { lastBoughtDate, formatLastBought } from '../lib/history.js';
import { lastPrice } from '../state/store.js';
import { esc } from './util.js';

/** 表示用に「お店ごと」へまとめる（空のお店は出さない）。 */
export function groupByStore(state, filter = 'all') {
  const out = [];
  for (const s of state.stores) {
    if (filter !== 'all' && filter !== s.id) continue;
    const items = state.items.filter((i) => i.storeId === s.id);
    if (items.length) out.push({ store: s, items });
  }
  return out;
}

/** 売り場順に並べて [{aisle, items}] へ。 */
export function groupByAisle(items) {
  const map = new Map();
  for (const it of items) {
    const a = categorize(it.name);
    if (!map.has(a)) map.set(a, []);
    map.get(a).push(it);
  }
  return [...map.entries()].sort((a, b) => aisleIndex(a[0]) - aisleIndex(b[0])).map(([aisle, items]) => ({ aisle, items }));
}

export function storesWithItems(state) {
  return state.stores.filter((s) => state.items.some((i) => i.storeId === s.id));
}

function priceLine(state, it) {
  const prev = lastPrice(state, it.storeId, it.name);
  const cur = Number.isInteger(it.price) ? `<span class="cur">${formatYen(it.price)}</span>` : '';
  const old = prev != null ? `<span class="prev">前回${formatYen(prev)}</span>` : '';
  return cur || old ? `<span class="price">${cur}${old}</span>` : '';
}

function lastBoughtLine(state, it, now) {
  const label = formatLastBought(lastBoughtDate(state.history?.lines, it.storeId, it.name), now);
  return label ? `<span class="last">${esc(label)}</span>` : '';
}

function row(state, it, now, armId) {
  const memo = it.memo ? `<span class="memo">メモ：${esc(it.memo)}</span>` : '';
  const armed = armId === it.id;
  const del = `<button type="button" class="row-del${armed ? ' arm' : ''}" data-action="delete-item" data-id="${esc(it.id)}" aria-label="${esc(it.name)}を${armed ? '消しますか' : '消す'}">${armed ? '消す？' : '消す'}</button>`;
  return `<div class="row" data-row="${esc(it.id)}" data-swipe="item">${itemIcon(it.name)}<div class="nm" data-action="edit-item" data-id="${esc(it.id)}">${esc(it.name)}${memo}${priceLine(state, it)}${lastBoughtLine(state, it, now)}</div>` +
    `${del}<button class="ck" data-action="check" data-id="${esc(it.id)}" aria-label="${esc(it.name)}を買った"></button></div>`;
}

function listActions(itemCount, boughtCount) {
  const checked = boughtCount > 0
    ? `<button type="button" class="btn sm" data-action="ask-clear-checked" data-testid="clear-checked">チェック済み ${boughtCount}件を削除</button>`
    : '';
  return `<div class="list-acts">${checked}<button type="button" class="btn sm" data-action="ask-clear-list" data-testid="clear-list"${itemCount ? '' : ' disabled'}>リストを空にする</button></div>`;
}

export function renderList(state, ui, { speech, boughtCount, now = new Date(), nudge = '', nudgeAction = 'open-export' }) {
  const stores = storesWithItems(state);
  const filter = stores.some((s) => s.id === ui.filter) ? ui.filter : 'all';
  const aisle = !!state.settings.aisleOrder;
  const pills = [{ id: 'all', name: 'すべて' }, ...stores]
    .map((s) => `<button class="pill${s.id === filter ? ' on' : ''}" data-action="filter" data-id="${esc(s.id)}">${esc(s.name)}</button>`).join('');
  const groups = groupByStore(state, filter);
  const arm = ui.armDelete || null;
  const cards = groups.map(({ store, items }) => {
    const body = aisle
      ? groupByAisle(items).map((g) => `<div class="aisle">${esc(g.aisle)}</div>${g.items.map((it) => row(state, it, now, arm)).join('')}`).join('')
      : items.map((it) => row(state, it, now, arm)).join('');
    return `<section class="card" data-store="${esc(store.id)}"><div class="store">${esc(store.name)}<small>${items.length}品</small></div>${body}</section>`;
  }).join('');
  const empty = `<div class="empty">${icon('list', 56)}<b>リストは空っぽです</b><p>右下の赤いペンのボタンを押して、<br>買いたいものを書き足してみよう。</p></div>`;
  const nudgeHtml = nudge ? `<p class="nudge" data-testid="export-nudge">${esc(nudge)} <button type="button" class="nudge-go" data-action="${esc(nudgeAction)}">書き出し</button></p>` : '';
  return { filter, html: `
<header><h1>買い物リスト</h1>
<div class="toolbar"><div class="pills" data-testid="pills">${pills}</div>
<button class="toggle" data-action="aisle" role="switch" aria-checked="${aisle}">売り場順<span class="sw${aisle ? ' on' : ''}"></span></button></div>
<button type="button" class="receipt-open" data-action="open-receipt">レシートを読む</button>
${listActions(state.items.length, boughtCount)}</header>
<main data-scroll>${nudgeHtml}${cards || empty}</main>${dock(state, speech, boughtCount)}` };
}

export function dock(state, speech, boughtCount = null) {
  const n = boughtCount ?? 0;
  const bar = n > 0 ? `<button class="done-bar" data-action="open-bought"><span>今日買ったもの</span><span>${n}件 ›</span></button>` : '';
  const mic = speech ? `<button class="fab" data-action="mic" aria-label="話して追加">${icon('mic', 26)}</button>` : '';
  return `<div class="dock">${bar}<div class="fabs">${mic}<button class="fab red" data-action="open-add" aria-label="入力して追加">${icon('pencil', 26)}</button></div></div>`;
}
