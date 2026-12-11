import './styles.css';
import { version } from '../package.json';
import * as S from './state/store.js';
import { renderList } from './ui/list.js';
import { renderRegular } from './ui/regular.js';
import { renderMypage } from './ui/mypage.js';
import { renderPurchases } from './ui/purchase.js';
import { addSheetHtml, boughtSheetHtml, editSheetHtml, storePills, recentCards, confirmHtml } from './ui/sheets.js';
import { goodsSheetHtml } from './ui/goods.js';
import { confirmSheetHtml, pasteSheetHtml, totalsHtml } from './ui/receipt.js';
import { scanStatusHtml } from './ui/receiptScan.js';
import { runReceiptScan } from './ocr/runScan.js';
import { icon } from './lib/icons.js';
import { parsePrice } from './lib/price.js';
import { parseReceipt } from './lib/receipt.js';
import { buildReceiptDraft, editLine, exportNudge, keyboardInset, namesForStore } from './lib/receiptDraft.js';
import {
  backupFilename, canShareBackupFile, describeHistoryMerge, historyBackupJSON, historyBackupNudge,
  historyImportSummary, parseHistoryBackup, stateWithHistory,
} from './lib/historyBackup.js';
import { parseSpoken, speechSupported, listen } from './lib/speech.js';
import { itemSuggestions } from './lib/suggest.js';
import { esc } from './ui/util.js';
import * as N from './state/notes.js';
import * as C from './state/calendar.js';
import { renderTodo, todoAddSheetHtml, todoEditSheetHtml, doneSheetHtml, bucketPills, todoRecent } from './ui/todo.js';
import { renderMemo } from './ui/memo.js';
import { renderOverview } from './ui/overview.js';
import { shouldReturnHome, showRegularTab, tabBadges, badgeText } from './state/overview.js';
import { attachSwipeDelete } from './ui/swipeDelete.js';
import { syncStatusText } from './ui/sync.js';
import { createSyncer, makeSyncKey, syncErrorText } from './lib/sheetSync.js';
import {
  checkVapidKey, needsRefresh, parseFirebaseConfig, pushPayload, pushResultText, pushSupport, readPushConfig, writePushConfig,
} from './lib/push.js';
import { disablePush, enablePush, fetchToken, permissionNow } from './lib/pushClient.js';

const opened = S.load();
let state = opened.problem?.scope === 'list' ? opened.state : S.pruneBought(opened.state);
let loadProblem = opened.problem;
const openingNudge = loadProblem ? null : historyBackupNudge(state);
const ui = {
  tab: 'home', filter: 'all', sheet: null, sheetStore: null, sheetAdded: [], memoOpen: false, exportText: '',
  receipt: null, nudge: openingNudge?.message || '', nudgeAction: openingNudge ? 'open-history-export' : 'open-export',
  goodsPick: null, historyPreview: null,
  todoBucket: 'week', todoAdded: [], todoView: 'list', calMonth: null, calDay: null, todoMemoOpen: false, editBucket: 'week', memoShowSorted: false, syncKeyDraft: '', syncCfg: null,
  pushCfg: null, pushSupport: { ok: true }, pushPermission: 'default', pushBusy: false,
  armDelete: null, undo: null, purchaseOpen: false, purchaseItem: null, purchasePeriod: 'all', purchaseStore: 'all', purchaseQuery: '',
};
const pending = new Set();
const speech = speechSupported();
let stopListen = null;
let scanToken = 0;

const app = document.getElementById('app');
app.innerHTML = '<div id="view"></div><nav class="tabs"></nav>';
const view = app.querySelector('#view');
const tabs = app.querySelector('.tabs');
const overlay = document.createElement('div');
overlay.id = 'overlay';
document.body.appendChild(overlay);
const confirmHost = document.createElement('div');
confirmHost.id = 'confirm';
document.body.appendChild(confirmHost);
const undoHost = document.createElement('div');
undoHost.id = 'undo-bar';
undoHost.className = 'undo-bar';
undoHost.setAttribute('data-testid', 'undo-bar');
undoHost.hidden = true;
document.body.appendChild(undoHost);
const UNDO_MS = 5000;
let confirmAction = null;
let undoTimer = null;

const TABS = [['home', 'home', '一覧'], ['regular', 'repeat', '定期購入品'], ['list', 'list', '買い物'], ['todo', 'todo', 'やること'], ['memo', 'note', 'メモ'], ['mypage', 'person', 'マイページ']];
// 定期購入品のタブはマイページで出したときだけ（データは残している）
const visibleTabs = (st) => TABS.filter(([k]) => k !== 'regular' || showRegularTab(st));
const DELETE_ACTIONS = new Set(['delete-item', 'delete-todo', 'delete-memo']);

// スプレッドシートへの同期（つないでいるときだけ動く）。保存はこれまでどおり端末の中が先。
const syncer = createSyncer({
  getState: () => state,
  // 通知をつないでいれば、端末の通知用の番号も一緒に送る（Apps Script がそこへ送る）
  getExtra: () => {
    const p = pushPayload(readPushConfig(localStorage));
    return p ? { push: p } : null;
  },
  onChange: (cfg) => {
    const wasOn = !!ui.syncCfg?.enabled;
    ui.syncCfg = cfg;
    if (ui.tab !== 'mypage' || ui.purchaseOpen) return;
    // つなぐ・やめるで画面の形が変わるときだけ描き直す。送った結果は状態の行だけ直す。
    if (wasOn !== !!cfg?.enabled) { render(); return; }
    const el = view.querySelector('[data-testid="sync-status"]');
    if (el) {
      el.textContent = syncStatusText(cfg);
      el.classList.toggle('bad', !!cfg?.lastError);
    }
  },
});
function saveState() {
  S.save(state);
  syncer.touch();
}

function listBlocked() {
  return loadProblem?.scope === 'list';
}

function commit(next) {
  if (listBlocked()) {
    toast('読めなかったデータが残っています。先に知らせを確認してください');
    return;
  }
  state = next;
  saveState();
  render();
}

function loadNoticeHtml(problem) {
  const historyOnly = problem.scope === 'history';
  const text = historyOnly
    ? '購入の履歴データを読めませんでした。元の文字は消さずに、この端末の中へ控えとして残しています。リストはこれまでどおり開いています。'
    : '保存データを読めませんでした。元のデータは消さずに、この端末の中へ控えとして残しています。空のリストで始めると、保存場所は新しいデータで上書きされます。';
  const buttons = historyOnly
    ? '<button class="btn sm" data-action="ack-load">わかった</button>'
    : `<button class="btn sm" data-action="copy-unreadable"${problem.raw ? '' : ' disabled'}>控えをコピー</button><button class="btn sm" data-action="ack-load">空のリストで始める</button>`;
  return `<div class="load-note" role="alert" data-testid="load-note"><p>${text}</p><div class="btnrow">${buttons}</div></div>`;
}

let purchaseComposing = false;

function render() {
  const sc = view.querySelector('[data-scroll]')?.scrollTop ?? 0;
  const queryFocused = document.activeElement?.id === 'history-query';
  const sel = queryFocused ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  const boughtCount = S.boughtToday(state).length;
  ui.syncCfg = syncer.config();
  ui.pushCfg = readPushConfig(localStorage);
  ui.pushSupport = pushSupport();
  ui.pushPermission = permissionNow();
  if (ui.tab === 'list') view.innerHTML = renderList(state, ui, { speech, boughtCount, nudge: ui.nudge, nudgeAction: ui.nudgeAction }).html;
  else if (ui.tab === 'regular' && showRegularTab(state)) view.innerHTML = renderRegular(state, ui);
  else if (ui.tab === 'todo') view.innerHTML = renderTodo(state, ui);
  else if (ui.tab === 'memo') view.innerHTML = renderMemo(state, ui);
  else if (ui.tab === 'home') view.innerHTML = renderOverview(state);
  else if (ui.purchaseOpen) view.innerHTML = renderPurchases(state, ui);
  else view.innerHTML = renderMypage(state, ui, version);
  const mainEl = view.querySelector('main');
  if (loadProblem && mainEl) mainEl.insertAdjacentHTML('afterbegin', loadNoticeHtml(loadProblem));
  const m = view.querySelector('[data-scroll]');
  if (m) m.scrollTop = sc;
  const badges = tabBadges(state);
  tabs.innerHTML = visibleTabs(state).map(([k, ic, label]) => {
    const n = badges[k] || 0;
    const badge = n ? `<span class="badge" data-testid="badge-${k}">${badgeText(n)}</span>` : '';
    const aria = n ? ` aria-label="${label} ${n}件"` : '';
    return `<button class="tab${ui.tab === k ? ' on' : ''}" data-action="tab" data-id="${k}"${aria}><span class="tab-ic">${icon(ic, 26)}${badge}</span>${label}</button>`;
  }).join('');
  if (queryFocused) {
    const next = view.querySelector('#history-query');
    if (next) {
      next.focus();
      try { next.setSelectionRange(sel[0], sel[1]); } catch { /* 入力の途中で選択が取れないことがある */ }
    }
  }
}

let toastTimer;
function paintUndo() {
  if (!ui.undo) {
    undoHost.hidden = true;
    undoHost.innerHTML = '';
    return;
  }
  undoHost.hidden = false;
  const label = String(ui.undo.item.name ?? ui.undo.item.text ?? '').split('\n')[0];
  const short = label.length > 18 ? `${label.slice(0, 18)}…` : label;
  undoHost.innerHTML = `<span>「${esc(short)}」を消しました</span><button type="button" data-action="undo-delete">元に戻す</button>`;
}
function dismissUndo() {
  ui.undo = null;
  clearTimeout(undoTimer);
  paintUndo();
}
function showUndo(item, index, kind = 'item') {
  ui.undo = { item, index, kind };
  paintUndo();
  clearTimeout(undoTimer);
  undoTimer = setTimeout(dismissUndo, UNDO_MS);
}
function closeConfirm() {
  confirmAction = null;
  confirmHost.innerHTML = '';
}
function openConfirm({ title, body, okLabel, danger = false, testid, run }) {
  confirmAction = run;
  confirmHost.innerHTML = confirmHtml({ title, body, okLabel, danger, testid });
  confirmHost.querySelector('button[data-action="confirm-cancel"]')?.focus();
}
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (ui.sheet ? ' over' : '');
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2200);
}

// ---- シート ----
function selectedStore() {
  const id = ui.sheetStore ?? state.settings.lastStoreId;
  return state.stores.some((s) => s.id === id) ? id : S.UNSET_ID;
}
function refreshAddSheet() {
  const sel = selectedStore();
  const q = (t) => overlay.querySelector(`[data-testid="${t}"]`);
  const n = ui.sheetAdded.filter((id) => state.items.some((i) => i.id === id)).length;
  q('count').innerHTML = `<b>${n}品</b> 入れました`;
  q('recent').innerHTML = recentCards(state, ui.sheetAdded);
  q('store-pills').innerHTML = storePills(state, sel);
  overlay.querySelector('#add-input').placeholder = `${S.storeName(state, sel)}に入れる品`;
  overlay.querySelector('#memo-wrap').classList.toggle('hidden', !ui.memoOpen);
}
function openAddSheet() {
  ui.sheet = 'add';
  ui.sheetStore = null;
  ui.sheetAdded = [];
  ui.memoOpen = false;
  overlay.innerHTML = addSheetHtml(state, selectedStore(), speech);
  refreshAddSheet();
  overlay.querySelector('#add-input').focus();
}
function openBoughtSheet() {
  ui.sheet = 'bought';
  overlay.innerHTML = boughtSheetHtml(state, S.boughtToday(state));
}
function openEditSheet(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  ui.sheet = 'edit';
  overlay.innerHTML = editSheetHtml(state, item);
  overlay.querySelector('#edit-price').focus();
}
function saveEdit(id) {
  const p = parsePrice(overlay.querySelector('#edit-price').value);
  if (!p.ok) { toast('値段は0以上の数字で入れてください'); return; }
  commit(S.setItemPrice(state, id, p.value));
  closeSheet();
}
function closeSheet() {
  stopListen?.();
  scanToken += 1;
  ui.sheet = null;
  ui.receipt = null;
  ui.goodsPick = null;
  overlay.innerHTML = '';
}

function showGoods() {
  ui.sheet = 'goods';
  overlay.innerHTML = goodsSheetHtml(state, { picking: ui.goodsPick });
}

function openReceiptPaste() {
  scanToken += 1;
  ui.sheet = 'receipt-paste';
  ui.receipt = null;
  overlay.innerHTML = pasteSheetHtml();
  overlay.querySelector('#receipt-text').focus();
}

function showScan(view) {
  const el = overlay.querySelector('#scan-status');
  if (!el || ui.sheet !== 'receipt-paste') return;
  el.innerHTML = scanStatusHtml(view);
  overlay.querySelector('.scan-entry')?.classList.toggle('is-busy', view?.phase === 'reading');
}

function startReceiptScan(file) {
  const token = ++scanToken;
  const current = () => token === scanToken && ui.sheet === 'receipt-paste';
  return runReceiptScan(file, {
    isCurrent: current,
    onProgress: (view) => { if (current()) showScan(view); },
  }).then((text) => {
    if (!current()) return;
    if (text == null || !String(text).trim()) {
      showScan({ phase: 'failed' });
      return;
    }
    const area = overlay.querySelector('#receipt-text');
    if (area) area.value = text;
    readReceiptText();
  }).catch(() => {
    if (current()) showScan({ phase: 'failed' });
  });
}

function fitName(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function showReceiptConfirm() {
  ui.sheet = 'receipt-confirm';
  const sc = overlay.querySelector('.rbody')?.scrollTop ?? overlay.querySelector('.sheet')?.scrollTop ?? 0;
  overlay.innerHTML = confirmSheetHtml(state, ui.receipt);
  overlay.querySelectorAll('.rname').forEach(fitName);
  const body = overlay.querySelector('.rbody');
  const sheet = overlay.querySelector('.sheet');
  if (body) body.scrollTop = sc;
  else if (sheet) sheet.scrollTop = sc;
}

function readReceiptText() {
  const text = overlay.querySelector('#receipt-text')?.value ?? '';
  if (!text.trim()) { toast('文字を貼ってください'); return; }
  ui.receipt = buildReceiptDraft(parseReceipt(text), state, S.localDate());
  showReceiptConfirm();
}

function syncReceiptFromDom() {
  if (ui.sheet !== 'receipt-confirm' || !ui.receipt) return;
  const date = overlay.querySelector('#receipt-date');
  if (date) ui.receipt.date = date.value;
  for (const line of ui.receipt.lines) {
    const row = overlay.querySelector(`[data-line="${CSS.escape(line.key)}"]`);
    if (!row || line.kind !== 'item') continue;
    const take = (sel) => row.querySelector(sel)?.value;
    let next = line;
    const name = take('.rname');
    const qty = take('.rqty');
    const unit = take('.runit');
    const amount = take('.ramount');
    const disc = take('.rdisc');
    if (name != null && name !== line.name) next = editLine(next, 'name', name);
    if (qty != null && String(qty) !== String(line.quantity ?? '')) next = editLine(next, 'quantity', qty);
    if (unit != null && String(unit) !== String(line.unitPrice ?? '')) next = editLine(next, 'unitPrice', unit);
    if (disc != null && String(disc) !== String(line.discount ?? '')) next = editLine(next, 'discount', disc);
    if (amount != null && String(amount) !== String(next.amount ?? '')) next = editLine(next, 'amount', amount);
    Object.assign(line, next);
  }
}

function refreshReceiptTotals() {
  const el = overlay.querySelector('[data-testid="receipt-totals"]');
  if (el && ui.receipt) el.innerHTML = totalsHtml(ui.receipt);
}

function saveReceiptFromSheet() {
  if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
  syncReceiptFromDom();
  const result = S.saveReceipt(state, ui.receipt);
  if (!result.saved) {
    toast(result.reason === 'store' ? 'お店を選んでください' : '数量と金額を確認してください');
    return;
  }
  const nudge = exportNudge(result.state);
  ui.nudge = nudge ? nudge.message : '';
  ui.nudgeAction = 'open-export';
  closeSheet();
  commit(result.state);
}

function rememberExport() {
  state = S.markExported(state);
  saveState();
  ui.nudge = '';
}

function addFromSheet() {
  if (listBlocked()) {
    toast('読めなかったデータが残っています。先に知らせを確認してください');
    return;
  }
  const input = overlay.querySelector('#add-input');
  const memoInput = overlay.querySelector('#memo-input');
  const priceInput = overlay.querySelector('#price-input');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const price = parsePrice(priceInput.value);
  if (!price.ok) { toast('値段は0以上の数字で入れてください'); priceInput.focus(); return; }
  const r = S.addItem(state, { name, storeId: selectedStore(), memo: ui.memoOpen ? memoInput.value : '', price: price.value });
  state = S.setSetting(r.state, 'lastStoreId', selectedStore());
  saveState();
  ui.sheetAdded.push(r.item.id);
  input.value = '';
  memoInput.value = '';
  priceInput.value = '';
  ui.memoOpen = false;
  render();
  refreshAddSheet();
  refreshSuggestions();
  input.focus();
}

function refreshSuggestions() {
  const input = overlay.querySelector('#add-input');
  const box = overlay.querySelector('#suggests');
  if (!input || !box) return;
  const items = itemSuggestions(state.history, input.value);
  box.innerHTML = items.map((item) => `<button type="button" class="cand" data-action="pick-suggest" data-name="${esc(item.name)}">${esc(item.name)}</button>`).join('');
  box.classList.toggle('hidden', items.length === 0);
}

// ---- 音声 ----
function startMic(btn) {
  if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
  if (!speech) { toast('この端末では音声入力が使えません'); return; }
  if (stopListen) { stopListen(); return; }
  btn.classList.add('rec');
  let got = false;
  stopListen = listen({
    onResult(text) {
      got = true;
      const names = parseSpoken(text);
      const storeId = selectedStore();
      let st = state;
      const ids = [];
      for (const name of names) {
        const r = S.addItem(st, { name, storeId });
        st = r.state;
        if (r.item) ids.push(r.item.id);
      }
      if (!ids.length) { toast('聞き取れませんでした'); return; }
      ui.sheetAdded.push(...ids);
      commit(S.setSetting(st, 'lastStoreId', storeId));
      if (ui.sheet === 'add') refreshAddSheet();
      toast(`${ids.length}品 追加しました：${names.join('、')}`);
    },
    onEnd(err) {
      stopListen = null;
      document.querySelectorAll('.rec').forEach((e) => e.classList.remove('rec'));
      if (!got) toast(err === 'not-allowed' || err === 'service-not-allowed' ? 'マイクの使用が許可されていません' : '聞き取れませんでした');
    },
  });
}

// ---- 操作 ----
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showHistoryPreview(text, { restore = false } = {}) {
  if (listBlocked()) {
    toast('読めなかったデータが残っています。先に知らせを確認してください');
    return;
  }
  const raw = String(text ?? '');
  const trimmed = raw.trim();
  if (!trimmed) {
    toast('テキストを貼るか、ファイルを選んでください');
    return;
  }
  const parsed = parseHistoryBackup(trimmed);
  if (!parsed.ok) {
    ui.historyPreview = null;
    toast(`取り込めません：${parsed.error}`);
    render();
    if (restore) {
      const box = document.getElementById('history-import-text');
      if (box) box.value = raw;
    }
    return;
  }
  ui.historyPreview = { history: parsed.history, summary: historyImportSummary(describeHistoryMerge(state.history, parsed.history)) };
  ui.tab = 'mypage';
  render();
  if (restore) {
    const box = document.getElementById('history-import-text');
    if (box) box.value = raw;
  }
  view.querySelector('[data-testid="history-import-preview"]')?.scrollIntoView({ block: 'nearest' });
}

async function exportHistoryFile() {
  if (listBlocked()) {
    toast('読めなかったデータが残っています。先に知らせを確認してください');
    return;
  }
  const text = historyBackupJSON(state.history, new Date().toISOString());
  const name = backupFilename(S.localDate());
  const file = new File([text], name, { type: 'application/json' });
  if (canShareBackupFile(navigator, file)) {
    try {
      await navigator.share({ files: [file], title: '購入履歴' });
      rememberExport();
      toast('書き出しました');
      render();
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  download(name, text);
  rememberExport();
  toast('ファイルを保存しました');
  render();
}

function doImport(text) {
  if (listBlocked()) {
    toast('読めなかったデータが残っています。先に知らせを確認してください');
    return;
  }
  const r = S.importJSON(text);
  if (!r.ok) { toast(`取り込めません：${r.error}`); return; }
  const hist = r.state.history?.lines?.length ?? 0;
  const msg = `今のデータを上書きして取り込みます。\nリスト ${r.state.items.length}品 / 定期購入品 ${r.state.regulars.length}件 / やること ${r.state.todos.length}件 / メモ ${r.state.memos.length}件 / お店 ${r.state.stores.length}件 / 購入の記録 ${hist}件\nよろしいですか？`;
  if (!window.confirm(msg)) return;
  ui.filter = 'all';
  commit(r.state);
  toast('取り込みました');
}

function checkRow(id) {
  if (pending.has(id)) return;
  const row = view.querySelector(`[data-row="${CSS.escape(id)}"]`);
  if (!row) return;
  pending.add(id);
  row.classList.add('done');
  row.querySelector('.ck').classList.add('on');
  row.querySelector('.ck').innerHTML = icon('check', 18);
  setTimeout(() => row.classList.add('leaving'), 350);
  setTimeout(() => { pending.delete(id); commit(S.checkItem(state, id)); }, 650);
}

function ackLoad() {
  if (!loadProblem) return;
  if (loadProblem.scope === 'list') {
    if (!window.confirm('空のリストで始めます。\n読めなかったデータは、この端末の中の控えに残ります。')) return;
    loadProblem = null;
    saveState();
    render();
    return;
  }
  loadProblem = null;
  saveState();
  render();
}

// ---- やること ----
function refreshTodoSheet() {
  if (ui.sheet !== 'todo-add') return;
  const q = (t) => overlay.querySelector(`[data-testid="${t}"]`);
  const n = ui.todoAdded.filter((id) => (state.todos || []).some((t) => t.id === id)).length;
  q('todo-count').innerHTML = `<b>${n}件</b> 書きました`;
  q('todo-recent').innerHTML = todoRecent(state, ui.todoAdded);
  q('bucket-pills').innerHTML = bucketPills(ui.todoBucket);
  overlay.querySelector('#todo-input').placeholder = ui.todoBucket === 'someday' ? 'いつかやること' : '今週やること';
  overlay.querySelector('#todo-memo-wrap').classList.toggle('hidden', !ui.todoMemoOpen);
}
function openTodoAdd(dueFor = '') {
  ui.sheet = 'todo-add';
  ui.todoAdded = [];
  ui.todoMemoOpen = false;
  ui.todoDuePreset = typeof dueFor === 'string' ? dueFor : '';
  overlay.innerHTML = todoAddSheetHtml();
  overlay.querySelector('#todo-due').value = ui.todoDuePreset;
  refreshTodoSheet();
  overlay.querySelector('#todo-input').focus();
}
function addTodoFromSheet() {
  if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
  const input = overlay.querySelector('#todo-input');
  const due = overlay.querySelector('#todo-due');
  const memo = overlay.querySelector('#todo-memo');
  if (!input) return;
  const text = input.value.trim();
  if (!text) { input.focus(); return; }
  const r = N.addTodo(state, { text, bucket: ui.todoBucket, due: due.value || null, memo: ui.todoMemoOpen ? memo.value : '' });
  state = r.state;
  saveState();
  ui.todoAdded.push(r.todo.id);
  input.value = '';
  due.value = ui.todoDuePreset || '';
  memo.value = '';
  ui.todoMemoOpen = false;
  render();
  refreshTodoSheet();
  input.focus();
}
function openTodoEdit(id) {
  const todo = (state.todos || []).find((t) => t.id === id);
  if (!todo) return;
  ui.sheet = 'todo-edit';
  ui.editBucket = todo.bucket;
  overlay.innerHTML = todoEditSheetHtml(todo);
  overlay.querySelector('#todo-edit-text').focus();
}
function saveTodoEdit(id) {
  const text = overlay.querySelector('#todo-edit-text')?.value ?? '';
  if (!text.trim()) { toast('内容を書いてください'); return; }
  commit(N.updateTodo(state, id, {
    text,
    bucket: ui.editBucket,
    due: overlay.querySelector('#todo-edit-due').value || null,
    memo: overlay.querySelector('#todo-edit-memo').value,
  }));
  closeSheet();
}
function openDoneSheet() {
  ui.sheet = 'done';
  overlay.innerHTML = doneSheetHtml(N.todoGroups(state).done);
}
function checkTodoRow(id) {
  if (pending.has(id) || listBlocked()) return;
  const row = view.querySelector(`[data-row="${CSS.escape(id)}"]`);
  if (!row) return;
  pending.add(id);
  row.classList.add('done');
  row.querySelector('.ck').classList.add('on');
  row.querySelector('.ck').innerHTML = icon('check', 18);
  setTimeout(() => row.classList.add('leaving'), 350);
  setTimeout(() => { pending.delete(id); commit(N.checkTodo(state, id)); }, 650);
}
function armOrDelete(id, kind) {
  if (listBlocked()) return;
  if (ui.armDelete !== id) {
    ui.armDelete = id;
    render();
    return;
  }
  deleteNow(kind, id);
}
// 消す（「消す」を2回押したとき、または左へドラッグして離したとき）。5秒「元に戻す」を出す。
const DELETE_KINDS = {
  item: { list: () => state.items, remove: S.removeItem },
  todo: { list: () => state.todos || [], remove: N.removeTodo },
  memo: { list: () => state.memos || [], remove: N.removeMemo },
};
function deleteNow(kind, id) {
  const k = DELETE_KINDS[kind];
  ui.armDelete = null;
  if (!k || listBlocked()) { render(); return; }
  const list = k.list();
  const index = list.findIndex((x) => x.id === id);
  if (index < 0) { render(); return; }
  const item = list[index];
  commit(k.remove(state, id));
  showUndo(item, index, kind);
}
// 月を動かしたら、今月なら今日を、ほかの月なら1日を選ぶ
function moveCalMonth(n) {
  const today = N.ymd();
  ui.calMonth = C.addMonths(ui.calMonth || C.ymOf(ui.calDay || today), n);
  ui.calDay = ui.calMonth === C.ymOf(today) ? today : `${ui.calMonth}-01`;
  render();
}
function todoActions() {
  return {
    'open-todo-add': openTodoAdd,
    'add-todo': addTodoFromSheet,
    'pick-bucket': (id) => {
      if (ui.sheet === 'todo-edit') {
        ui.editBucket = id === 'someday' ? 'someday' : 'week';
        const box = overlay.querySelector('[data-testid="bucket-pills"]');
        if (box) box.innerHTML = bucketPills(ui.editBucket);
        return;
      }
      ui.todoBucket = id === 'someday' ? 'someday' : 'week';
      refreshTodoSheet();
      overlay.querySelector('#todo-input')?.focus();
    },
    'toggle-todo-memo': () => {
      ui.todoMemoOpen = !ui.todoMemoOpen;
      refreshTodoSheet();
      overlay.querySelector(ui.todoMemoOpen ? '#todo-memo' : '#todo-input').focus();
    },
    'clear-due': (id) => { const el = overlay.querySelector(`#${CSS.escape(id || '')}`); if (el) el.value = ''; },
    'undo-todo-add': (id) => {
      ui.todoAdded = ui.todoAdded.filter((x) => x !== id);
      commit(N.removeTodo(state, id));
      refreshTodoSheet();
      overlay.querySelector('#todo-input')?.focus();
    },
    // リスト／カレンダーの切り替えと、カレンダーの操作
    'todo-view': (id) => {
      ui.todoView = id === 'cal' ? 'cal' : 'list';
      render();
      view.querySelector('[data-scroll]')?.scrollTo(0, 0);
    },
    'todo-due-jump': (id) => {
      ui.todoView = 'cal';
      ui.calDay = id;
      ui.calMonth = C.ymOf(id);
      render();
      view.querySelector('[data-scroll]')?.scrollTo(0, 0);
    },
    'cal-day': (id) => { ui.calDay = id; render(); },
    'cal-prev': () => moveCalMonth(-1),
    'cal-next': () => moveCalMonth(1),
    'cal-today': () => { ui.calDay = N.ymd(); ui.calMonth = C.ymOf(ui.calDay); render(); },
    'open-todo-add-on': (id) => openTodoAdd(id || ''),
    'check-todo': checkTodoRow,
    'edit-todo': openTodoEdit,
    'save-todo': saveTodoEdit,
    'delete-todo': (id) => armOrDelete(id, 'todo'),
    'open-done': openDoneSheet,
    'undo-todo': (id) => {
      commit(N.undoTodo(state, id));
      if (N.todoGroups(state).done.length) openDoneSheet(); else closeSheet();
    },
    'ask-clear-done': () => {
      const n = N.todoGroups(state).done.length;
      if (!n) return;
      openConfirm({
        title: '済んだことを片づけますか',
        body: `済んだこと ${n}件を消します。やることには戻りません。`,
        okLabel: `${n}件を片づける`,
        testid: 'confirm-clear-done',
        run: () => { commit(N.clearDoneTodos(state)); if (ui.sheet === 'done') closeSheet(); },
      });
    },
  };
}

// ---- メモ ----
function addMemoFromForm() {
  if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
  const box = view.querySelector('#memo-text');
  if (!box) return;
  const r = N.addMemo(state, box.value);
  if (!r.memo) { box.focus(); return; }
  commit(r.state);
  const next = view.querySelector('#memo-text');
  if (next) { next.value = ''; next.focus(); }
}
function memoActions() {
  return {
    'memo-sort': (id) => commit(N.setMemoSorted(state, id, true)),
    'memo-unsort': (id) => commit(N.setMemoSorted(state, id, false)),
    'memo-to-todo': (id) => {
      const r = N.memoToTodo(state, id);
      if (!r.todo) return;
      commit(r.state);
      toast(`「いつかやること」に入れました`);
    },
    'memo-toggle-sorted': () => { ui.memoShowSorted = !ui.memoShowSorted; render(); },
    'delete-memo': (id) => armOrDelete(id, 'memo'),
  };
}

// ---- スプレッドシート ----
async function setupSync(url, key) {
  if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
  const r = syncer.setup(url, key);
  if (!r.ok) { toast(r.error); return; }
  ui.syncKeyDraft = '';
  render();
  toast('送っています…');
  const res = await syncer.pushNow();
  toast(res.ok ? 'スプレッドシートに送りました' : syncErrorText(setupError(res.error)));
}
/** 手で送ったときに電波があるのに届かないなら、たいていデプロイの設定。そちらを案内する。 */
function setupError(code) {
  return code === 'network' && navigator.onLine !== false ? 'reach' : code;
}
function syncActions() {
  return {
    'sync-make-key': () => {
      ui.syncKeyDraft = makeSyncKey();
      const url = view.querySelector('#sync-url')?.value || '';
      render();
      const u = view.querySelector('#sync-url');
      if (u) u.value = url;
    },
    'sync-copy-key': async () => {
      const box = view.querySelector('#sync-key');
      if (!box?.value) return;
      try { await navigator.clipboard.writeText(box.value); toast('合言葉をコピーしました'); }
      catch { box.select(); toast('選択しました。コピーしてください'); }
    },
    'sync-now': async () => {
      const res = await syncer.pushNow();
      toast(res.ok ? 'スプレッドシートに送りました' : syncErrorText(setupError(res.error)));
    },
    'sync-stop': () => {
      openConfirm({
        title: 'スプレッドシートとのつなぎをやめますか',
        body: 'この端末から送るのをやめ、合言葉とURLをこの端末から消します。スプレッドシートの中身はそのまま残ります。',
        okLabel: 'やめる',
        testid: 'confirm-sync-stop',
        run: () => { syncer.stop(); render(); toast('つなぐのをやめました'); },
      });
    },
  };
}

// ---- スマホに通知 ----
const PUSH_ERRORS = {
  denied: '通知が許可されませんでした。iPhoneの「設定 → 通知 → 買い物リスト」で許可してから、もう一度押してください',
};
async function setupPush(firebaseText, vapidText) {
  const fb = parseFirebaseConfig(firebaseText);
  if (!fb.ok) { toast(fb.error); return; }
  const vapid = checkVapidKey(vapidText);
  if (!vapid.ok) { toast(vapid.error); return; }
  if (!syncer.config()?.enabled) { toast('先にスプレッドシートとつないでください'); return; }
  // 貼った値は、うまくいかなくても残す（貼り直さなくてよいように）
  writePushConfig(localStorage, { firebase: fb.config, vapidKey: vapid.key, enabled: false });
  ui.pushBusy = true;
  const asking = enablePush(fb.config, vapid.key); // 許可の確認はボタンの流れのまま出す
  render();
  const r = await asking;
  ui.pushBusy = false;
  if (!r.ok) {
    render();
    toast(PUSH_ERRORS[r.error] || `Firebaseにつなげませんでした（${r.detail}）。設定と鍵ペアを確かめてください`);
    return;
  }
  writePushConfig(localStorage, { firebase: fb.config, vapidKey: vapid.key, token: r.token, tokenAt: new Date().toISOString(), enabled: true });
  render();
  toast('通知をオンにしました。ためしに送っています…');
  await sendPushTest();
}
async function sendPushTest() {
  const p = pushPayload(readPushConfig(localStorage), { test: true });
  if (!p) return;
  const res = await syncer.pushNow({ push: p });
  toast(res.ok ? pushResultText(res.push) : syncErrorText(setupError(res.error)));
}
/** 開いたとき、1日に1回、通知用の番号が変わっていないか確かめる。 */
async function refreshPushToken() {
  const cfg = readPushConfig(localStorage);
  if (!needsRefresh(cfg) || permissionNow() !== 'granted' || !pushSupport().ok) return;
  try {
    const token = await fetchToken(cfg.firebase, cfg.vapidKey);
    const cur = readPushConfig(localStorage);
    if (!cur?.enabled) return;
    writePushConfig(localStorage, { firebase: cur.firebase, vapidKey: cur.vapidKey, token, tokenAt: new Date().toISOString(), enabled: true });
    if (token !== cur.token) syncer.touch();
  } catch { /* 電波がないときなど。次に開いたときにまた確かめる */ }
}
function pushActions() {
  return {
    'push-test': () => sendPushTest(),
    'push-stop': () => {
      openConfirm({
        title: 'この端末への通知をやめますか',
        body: 'この端末で通知を受け取るのをやめます。Firebase の設定はこの端末に残すので、あとでまたオンにできます。',
        okLabel: 'やめる',
        testid: 'confirm-push-stop',
        run: async () => {
          const cur = readPushConfig(localStorage);
          if (!cur) return;
          writePushConfig(localStorage, { firebase: cur.firebase, vapidKey: cur.vapidKey, enabled: false, dropToken: cur.token });
          render();
          disablePush(cur.firebase);
          const res = await syncer.pushNow();
          toast(res.ok ? '通知をやめました' : '通知をやめました。スプレッドシートへは、つながったときに伝えます');
        },
      });
    },
  };
}

const actions = {
  tab: (id) => { ui.tab = id; ui.exportText = ''; ui.nudge = ''; render(); },
  'ack-load': () => ackLoad(),
  'copy-unreadable': async () => {
    const raw = loadProblem?.raw;
    if (!raw) { toast('控えが見つかりません'); return; }
    try { await navigator.clipboard.writeText(raw); toast('控えをコピーしました'); }
    catch { toast('コピーできませんでした'); }
  },
  filter: (id) => { ui.filter = id; render(); },
  aisle: () => commit(S.setSetting(state, 'aisleOrder', !state.settings.aisleOrder)),
  'regular-tab': () => { commit(S.setSetting(state, 'showRegularTab', !showRegularTab(state))); },
  check: checkRow,
  'delete-item': (id) => armOrDelete(id, 'item'),
  'undo-delete': () => {
    if (!ui.undo) return;
    const { item, index, kind } = ui.undo;
    dismissUndo();
    if (kind === 'todo') commit(N.insertTodo(state, item, index));
    else if (kind === 'memo') commit(N.insertMemo(state, item, index));
    else commit(S.insertItem(state, item, index));
  },
  ...todoActions(),
  ...memoActions(),
  ...syncActions(),
  ...pushActions(),
  'ask-clear-checked': () => {
    const items = S.boughtToday(state);
    if (!items.length) return;
    openConfirm({
      title: 'チェック済みを削除',
      body: `今日チェックした ${items.length}件を消します。リストには戻りません。購入履歴は残ります。`,
      okLabel: `${items.length}件を削除`,
      testid: 'confirm-clear-checked',
      run: () => {
        commit(S.clearBoughtToday(state));
        if (ui.sheet === 'bought') closeSheet();
      },
    });
  },
  'ask-clear-list': () => {
    const n = state.items.length;
    if (!n) return;
    openConfirm({
      title: 'リストを空にしますか',
      body: `リストの ${n}件をすべて消します。チェック済み・購入履歴・品名のまとめは残ります。`,
      okLabel: `${n}件を消す`,
      testid: 'confirm-clear-list',
      run: () => {
        dismissUndo();
        ui.armDelete = null;
        commit(S.clearItems(state));
      },
    });
  },
  'delete-history': (id) => {
    const line = (state.history?.lines || []).find((l) => l.id === id);
    if (!line) return;
    const name = line.name || '（名前なし）';
    openConfirm({
      title: 'この購入履歴を消しますか',
      body: `「${name}」の1件を消します。品名のまとめは残ります。`,
      okLabel: 'この1件を削除',
      testid: 'confirm-history-one',
      run: () => commit(S.removePurchase(state, id)),
    });
  },
  'ask-clear-history': () => {
    const n = state.history?.lines?.length || 0;
    if (!n) return;
    openConfirm({
      title: '購入履歴をすべて消しますか',
      body: `購入履歴 ${n}件を消します。元に戻せません。品名のまとめ（別名・名前の学習）は残ります。`,
      okLabel: `${n}件を削除`,
      danger: true,
      testid: 'confirm-history-all',
      run: () => commit(S.clearPurchases(state)),
    });
  },
  'confirm-cancel': () => closeConfirm(),
  'confirm-ok': () => {
    const run = confirmAction;
    closeConfirm();
    run?.();
  },
  'open-add': openAddSheet,
  'open-receipt': openReceiptPaste,
  'receipt-read': readReceiptText,
  'receipt-scan-again': () => {
    if (ui.sheet !== 'receipt-paste') return;
    const input = overlay.querySelector('#receipt-camera');
    if (!input) return;
    input.value = '';
    input.click();
  },
  'receipt-scan-paste': () => {
    if (ui.sheet !== 'receipt-paste') return;
    showScan(null);
    overlay.querySelector('#receipt-text')?.focus();
  },
  'pick-receipt-store': (id) => {
    if (!ui.receipt) return;
    syncReceiptFromDom();
    ui.receipt = namesForStore(ui.receipt, state, id);
    showReceiptConfirm();
  },
  'receipt-drop': (id) => {
    if (!ui.receipt) return;
    syncReceiptFromDom();
    ui.receipt.lines = ui.receipt.lines.filter((line) => line.key !== id);
    showReceiptConfirm();
  },
  'receipt-save': saveReceiptFromSheet,
  'pick-candidate': (id, btn) => {
    if (!ui.receipt) return;
    syncReceiptFromDom();
    const line = ui.receipt.lines.find((l) => l.key === id);
    if (!line) return;
    Object.assign(line, editLine(line, 'name', btn.dataset.name || ''));
    if (btn.dataset.goods) line.goodsId = btn.dataset.goods;
    line.chosen = true;
    showReceiptConfirm();
  },
  'open-goods': () => {
    if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
    ui.goodsPick = null;
    showGoods();
  },
  'goods-merge': (id) => { ui.goodsPick = id; showGoods(); },
  'goods-back': () => { ui.goodsPick = null; showGoods(); },
  'goods-into': (id) => {
    if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
    if (!ui.goodsPick) return;
    state = S.mergeProducts(state, ui.goodsPick, id);
    ui.goodsPick = null;
    saveState();
    render();
    showGoods();
    toast('まとめました');
  },
  'goods-split': (id) => {
    if (listBlocked()) { toast('読めなかったデータが残っています。先に知らせを確認してください'); return; }
    state = S.splitProducts(state, id);
    saveState();
    render();
    showGoods();
    toast('分けました');
  },
  'open-history': () => {
    ui.tab = 'mypage';
    ui.purchaseOpen = true;
    ui.purchaseItem = null;
    render();
  },
  'close-history': () => {
    if (ui.purchaseItem) {
      ui.purchaseItem = null;
      render();
      return;
    }
    ui.purchaseOpen = false;
    render();
  },
  'hist-period': (id) => {
    ui.purchasePeriod = id === 'month' || id === 'last' ? id : 'all';
    render();
    const main = view.querySelector('[data-scroll]');
    if (main) main.scrollTop = 0;
  },
  'hist-store': (id) => {
    ui.purchaseStore = id || 'all';
    render();
    const main = view.querySelector('[data-scroll]');
    if (main) main.scrollTop = 0;
  },
  'hist-reset': () => {
    ui.purchasePeriod = 'all';
    ui.purchaseStore = 'all';
    ui.purchaseQuery = '';
    render();
  },
  'open-purchase': (id) => {
    if (!id) return;
    ui.purchaseItem = id;
    render();
  },
  'open-export': () => {
    ui.tab = 'mypage';
    ui.purchaseOpen = false;
    ui.purchaseItem = null;
    ui.nudge = '';
    render();
    view.querySelector('#export-sec')?.scrollIntoView({ block: 'start' });
  },
  'open-history-export': () => {
    ui.tab = 'mypage';
    ui.nudge = '';
    render();
    view.querySelector('#history-export-sec')?.scrollIntoView({ block: 'start' });
  },
  'open-bought': openBoughtSheet,
  'close-sheet': closeSheet,
  'edit-item': openEditSheet,
  'save-edit': saveEdit,
  'pick-store': (id) => { ui.sheetStore = id; refreshAddSheet(); overlay.querySelector('#add-input').focus(); },
  add: addFromSheet,
  'pick-suggest': (_, btn) => {
    const input = overlay.querySelector('#add-input');
    if (!input) return;
    input.value = btn.dataset.name || '';
    input.focus();
    const box = overlay.querySelector('#suggests');
    if (box) {
      box.innerHTML = '';
      box.classList.add('hidden');
    }
  },
  'toggle-memo': () => { ui.memoOpen = !ui.memoOpen; refreshAddSheet(); overlay.querySelector(ui.memoOpen ? '#memo-input' : '#add-input').focus(); },
  'undo-add': (id) => { ui.sheetAdded = ui.sheetAdded.filter((x) => x !== id); commit(S.removeItem(state, id)); refreshAddSheet(); overlay.querySelector('#add-input').focus(); },
  'undo-bought': (id) => { commit(S.undoBought(state, id)); const left = S.boughtToday(state); if (left.length) openBoughtSheet(); else closeSheet(); },
  mic: (_, btn) => startMic(btn),
  'reg-to-list': (id) => {
    const r = S.regularToList(state, id);
    const reg = state.regulars.find((x) => x.id === id);
    if (r.status === 'added') { commit(r.state); toast(`「${reg.name}」をリストに入れました`); }
    else if (r.status === 'exists') toast(`「${reg.name}」はもうリストにあります`);
  },
  'reg-delete': (id) => commit(S.removeRegular(state, id)),
  'store-up': (id) => commit(S.moveStore(state, id, -1)),
  'store-down': (id) => commit(S.moveStore(state, id, 1)),
  'store-rename': (id) => {
    const cur = S.storeName(state, id);
    const n = window.prompt('新しい名前', cur);
    if (n == null) return;
    const next = S.renameStore(state, id, n);
    if (next === state) toast('その名前は使えません'); else commit(next);
  },
  'store-delete': (id) => {
    const n = state.items.filter((i) => i.storeId === id).length;
    if (!window.confirm(`「${S.storeName(state, id)}」を削除しますか？${n ? `\nリストの ${n}品は「未設定」に移ります。` : ''}`)) return;
    commit(S.deleteStore(state, id));
  },
  'store-restore': () => { commit(S.restoreDefaultStores(state)); toast('初期のお店を戻しました'); },
  'export-file': () => { rememberExport(); download(`kaimono-list-${S.localDate()}.json`, S.exportJSON(state)); render(); },
  'export-show': () => { rememberExport(); ui.exportText = S.exportJSON(state); render(); },
  'export-copy': async () => {
    const ta = document.getElementById('export-text');
    try { await navigator.clipboard.writeText(ta.value); toast('コピーしました'); } catch { ta.select(); toast('選択しました。コピーしてください'); }
    rememberExport();
    render();
  },
  'import-run': () => {
    const t = document.getElementById('import-text').value.trim();
    if (!t) { toast('テキストを貼るか、ファイルを選んでください'); return; }
    doImport(t);
  },
  'history-export': () => { exportHistoryFile(); },
  'history-import-preview': () => showHistoryPreview(document.getElementById('history-import-text')?.value, { restore: true }),
  'history-import-apply': () => {
    if (!ui.historyPreview) return;
    if (listBlocked()) {
      toast('読めなかったデータが残っています。先に知らせを確認してください');
      return;
    }
    const next = stateWithHistory(state, ui.historyPreview.history);
    ui.historyPreview = null;
    commit(next);
    toast('購入履歴を足しました');
  },
  'history-import-cancel': () => {
    ui.historyPreview = null;
    render();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (ui.armDelete && !DELETE_ACTIONS.has(el?.dataset.action)) {
    ui.armDelete = null;
    render();
  }
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el.dataset.id, el);
});

document.addEventListener('input', (e) => {
  if (e.target?.id === 'add-input') {
    refreshSuggestions();
    return;
  }
  if (e.target?.id === 'history-query') {
    ui.purchaseQuery = e.target.value;
    if (!purchaseComposing) {
      render();
      const main = view.querySelector('[data-scroll]');
      if (main) main.scrollTop = 0;
    }
    return;
  }
  if (ui.sheet !== 'receipt-confirm' || !ui.receipt) return;
  const row = e.target.closest?.('[data-line]');
  if (!row) return;
  const line = ui.receipt.lines.find((l) => l.key === row.dataset.line);
  if (!line || line.kind !== 'item') return;
  const field = e.target.classList.contains('rname') ? 'name'
    : e.target.classList.contains('rqty') ? 'quantity'
    : e.target.classList.contains('runit') ? 'unitPrice'
    : e.target.classList.contains('ramount') ? 'amount'
    : e.target.classList.contains('rdisc') ? 'discount' : '';
  if (!field) return;
  const next = editLine(line, field, e.target.value);
  Object.assign(line, next);
  if (field === 'name') fitName(e.target);
  if (field !== 'name' && field !== 'amount' && !line.amountTouched) {
    const amount = row.querySelector('.ramount');
    if (amount && String(amount.value) !== String(line.amount ?? '')) amount.value = line.amount ?? '';
  }
  refreshReceiptTotals();
});

document.addEventListener('compositionstart', (e) => {
  if (e.target?.id === 'history-query') purchaseComposing = true;
});
document.addEventListener('compositionend', (e) => {
  if (e.target?.id !== 'history-query') return;
  purchaseComposing = false;
  ui.purchaseQuery = e.target.value;
  render();
  const main = view.querySelector('[data-scroll]');
  if (main) main.scrollTop = 0;
});

document.addEventListener('focusin', (e) => {
  if (!ui.sheet || !overlay.contains(e.target)) return;
  setTimeout(() => e.target.scrollIntoView?.({ block: 'nearest' }), 80);
});

function bindKeyboardInset() {
  const apply = () => {
    const vv = window.visualViewport;
    const inset = vv ? keyboardInset(window.innerHeight, vv.height, vv.offsetTop) : 0;
    document.documentElement.style.setProperty('--kb', `${inset}px`);
  };
  apply();
  window.visualViewport?.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
}
bindKeyboardInset();

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && e.target.matches('#add-input, #memo-input, #price-input')) { e.preventDefault(); addFromSheet(); }
  if (e.key === 'Enter' && !e.isComposing && e.target.classList?.contains('rname')) e.preventDefault();
  if (e.key === 'Enter' && !e.isComposing && e.target.id === 'edit-price') { e.preventDefault(); saveEdit(overlay.querySelector('[data-action="save-edit"]').dataset.id); }
  if (e.key === 'Enter' && !e.isComposing && e.target.matches('#todo-input, #todo-memo, #todo-due')) { e.preventDefault(); addTodoFromSheet(); }
  if (e.key === 'Enter' && !e.isComposing && e.target.matches('#todo-edit-text, #todo-edit-memo, #todo-edit-due')) { e.preventDefault(); saveTodoEdit(overlay.querySelector('[data-action="save-todo"]').dataset.id); }
  if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && e.target.id === 'memo-text') { e.preventDefault(); addMemoFromForm(); }
  if (e.key === 'Escape' && confirmAction) { closeConfirm(); return; }
  if (e.key === 'Escape' && ui.sheet) closeSheet();
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target;
  const d = new FormData(f);
  if (f.dataset.form === 'regular') {
    const r = S.addRegular(state, { name: d.get('name'), storeId: d.get('store'), memo: d.get('memo') });
    if (!r.regular) return;
    commit(S.setSetting(r.state, 'lastStoreId', d.get('store')));
    view.querySelector('[name="name"]')?.focus();
  } else if (f.dataset.form === 'memo') {
    addMemoFromForm();
  } else if (f.dataset.form === 'sync') {
    setupSync(String(d.get('url') ?? ''), String(d.get('key') ?? ''));
  } else if (f.dataset.form === 'push') {
    setupPush(String(d.get('firebase') ?? ''), String(d.get('vapid') ?? ''));
  } else if (f.dataset.form === 'store') {
    const r = S.addStore(state, d.get('name'));
    if (!r.store) { toast('名前が空か、同じ名前のお店があります'); return; }
    commit(r.state);
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'receipt-date' && ui.receipt) ui.receipt.date = e.target.value;
  if ((e.target.id === 'receipt-camera' || e.target.id === 'receipt-photo') && e.target.files?.[0]) {
    const file = e.target.files[0];
    e.target.value = '';
    startReceiptScan(file);
    return;
  }
  if (e.target.id === 'import-file' && e.target.files[0]) {
    const text = await e.target.files[0].text();
    e.target.value = '';
    doImport(text);
  }
  if (e.target.id === 'history-import-file' && e.target.files[0]) {
    const text = await e.target.files[0].text();
    e.target.value = '';
    showHistoryPreview(text);
  }
});

// 行を左へドラッグすると消える。引いている間は少し浮く（買い物・やること・メモ）
attachSwipeDelete(view, {
  canStart: (row) => !listBlocked() && !ui.sheet && !pending.has(row.dataset.row) && !!DELETE_KINDS[row.dataset.swipe],
  onRemove: (row) => deleteNow(row.dataset.swipe, row.dataset.row),
});

render();
syncer.resume();
setTimeout(refreshPushToken, 3000);
window.addEventListener('online', () => { syncer.resume(); });
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  syncer.resume();
  refreshPushToken();
  // ホーム画面のアプリは閉じても裏で残るので、30分以上たって開き直したら一覧から始める
  if (shouldReturnHome(hiddenAt, Date.now()) && ui.tab !== 'home' && !ui.sheet) { ui.tab = 'home'; ui.exportText = ''; ui.nudge = ''; render(); }
  hiddenAt = null;
});
