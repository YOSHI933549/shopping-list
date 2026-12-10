// 一覧ページ用のまとめ（純粋関数）。描画は src/ui/overview.js。
import { todoGroups, dueLabel, memoGroups, ymd } from './notes.js';
import { localDate } from './store.js';

export const MEMO_PREVIEW = 5;

/** 期日が過ぎた・3日以内のやることを「気をつける」にまとめ、残りを今週・いつかに分ける。 */
export function overviewData(state, now = new Date()) {
  const g = todoGroups(state);
  const tag = (t) => ({ ...t, label: dueLabel(t.due, now) });
  const all = g.week.concat(g.someday).map(tag);
  const urgent = all
    .filter((t) => t.label && (t.label.tone === 'late' || t.label.tone === 'soon'))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const urgentIds = new Set(urgent.map((t) => t.id));
  const week = all.filter((t) => t.bucket !== 'someday' && !urgentIds.has(t.id));
  const someday = all.filter((t) => t.bucket === 'someday' && !urgentIds.has(t.id));

  const stores = state.stores || [];
  const shopping = [];
  for (const s of stores) {
    const names = (state.items || []).filter((i) => i.storeId === s.id).map((i) => i.name);
    if (names.length) shopping.push({ id: s.id, name: s.name, items: names });
  }
  const known = new Set(stores.map((s) => s.id));
  const stray = (state.items || []).filter((i) => !known.has(i.storeId)).map((i) => i.name);
  if (stray.length) shopping.push({ id: '', name: '未設定', items: stray });

  const memos = memoGroups(state).open;
  const today = localDate(now);
  return {
    today,
    urgent,
    week,
    someday,
    lateCount: urgent.filter((t) => t.label.tone === 'late').length,
    shopping,
    shoppingCount: (state.items || []).length,
    boughtToday: (state.bought || []).filter((b) => b.boughtDate === today).length,
    memos: memos.slice(0, MEMO_PREVIEW),
    memoCount: memos.length,
    doneToday: (state.todos || []).filter((t) => t.doneDate === ymd(now)).length,
  };
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
/** 「12月10日（木）」 */
export function longDate(now = new Date()) {
  return `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAYS[now.getDay()]}）`;
}

/** しばらく閉じていたあとに開き直したら、一覧へ戻す。買い物の途中の画面ロック程度では戻さない。 */
export const RETURN_HOME_MS = 30 * 60 * 1000;

export function shouldReturnHome(hiddenAt, now) {
  return Number.isFinite(hiddenAt) && Number.isFinite(now) && now - hiddenAt >= RETURN_HOME_MS;
}

/** 下のタブに定期購入品を出すか。既定は出さない（本人の希望で外した。データは残す）。 */
export function showRegularTab(state) {
  return state?.settings?.showRegularTab === true;
}

/**
 * 下のタブのアイコン右上に出す件数。まだ済んでいないものだけを数える。
 * - 買い物: リストに残っている品（チェックして買ったものは入れない）
 * - やること: 今週・いつかのやること（済んだことは入れない）
 * - メモ: 未整理のメモ
 * 0件のタブは書かない。
 */
export function tabBadges(state) {
  const g = todoGroups(state);
  const out = {
    list: (state?.items || []).length,
    todo: g.week.length + g.someday.length,
    memo: memoGroups(state).open.length,
  };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

/** バッジの文字。100件以上は「99+」。 */
export function badgeText(n) {
  return n > 99 ? '99+' : String(n);
}
