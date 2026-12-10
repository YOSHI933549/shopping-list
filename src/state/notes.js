// やること・メモの純粋な操作。どれも新しい state を返す（元は変更しない）。
// 保存データ（kaimono-list-v1）の todos / memos に入る。版（version）は据え置き。

export const BUCKETS = [
  { id: 'week', name: '今週' },
  { id: 'someday', name: 'いつか' },
];

let seq = 0;
function nid() {
  seq += 1;
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + seq.toString(36);
}

/** ローカル日付 YYYY-MM-DD */
export function ymd(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const isStr = (v) => typeof v === 'string';
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isYmd = (v) => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00`));
const bucketOf = (v) => (v === 'someday' ? 'someday' : 'week');
const dueOf = (v) => (isYmd(v) ? v : null);

// ---- 検証（取り込み・読み込み） ----

/** 壊れた行は落とし、足りない項目は補う。知らない項目は残す。 */
export function sanitizeTodos(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const t of list) {
    if (!isObj(t) || !isStr(t.id) || !t.id || seen.has(t.id) || !isStr(t.text) || !t.text.trim()) continue;
    seen.add(t.id);
    const doneAt = isStr(t.doneAt) && t.doneAt ? t.doneAt : null;
    out.push({
      ...t,
      text: t.text,
      bucket: bucketOf(t.bucket),
      due: dueOf(t.due),
      memo: isStr(t.memo) ? t.memo : '',
      addedAt: isStr(t.addedAt) ? t.addedAt : '',
      doneAt,
      doneDate: doneAt ? (isYmd(t.doneDate) ? t.doneDate : ymd(new Date(doneAt))) : null,
    });
  }
  return out;
}

export function sanitizeMemos(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const m of list) {
    if (!isObj(m) || !isStr(m.id) || !m.id || seen.has(m.id) || !isStr(m.text) || !m.text.trim()) continue;
    seen.add(m.id);
    const at = isStr(m.at) ? m.at : '';
    out.push({
      ...m,
      text: m.text,
      at,
      date: isYmd(m.date) ? m.date : (at && !Number.isNaN(Date.parse(at)) ? ymd(new Date(at)) : ymd(new Date(0))),
      sorted: !!m.sorted,
    });
  }
  return out;
}

// ---- やること ----

export function addTodo(state, { text, bucket = 'week', due = null, memo = '' }, now = new Date()) {
  const t = String(text ?? '').trim();
  if (!t) return { state, todo: null };
  const todo = {
    id: nid(), text: t, bucket: bucketOf(bucket), due: dueOf(due), memo: String(memo ?? '').trim(),
    addedAt: now.toISOString(), doneAt: null, doneDate: null,
  };
  return { state: { ...state, todos: [...(state.todos || []), todo] }, todo };
}

/** 内容・区分・期日・メモを直す。空の内容は受け付けない。 */
export function updateTodo(state, id, patch) {
  const list = state.todos || [];
  const cur = list.find((t) => t.id === id);
  if (!cur) return state;
  const next = { ...cur };
  if ('text' in patch) {
    const t = String(patch.text ?? '').trim();
    if (!t) return state;
    next.text = t;
  }
  if ('bucket' in patch) next.bucket = bucketOf(patch.bucket);
  if ('due' in patch) next.due = dueOf(patch.due);
  if ('memo' in patch) next.memo = String(patch.memo ?? '').trim();
  return { ...state, todos: list.map((t) => (t.id === id ? next : t)) };
}

/** 済んだ印をつける。「済んだこと」へ移る。 */
export function checkTodo(state, id, now = new Date()) {
  const list = state.todos || [];
  if (!list.some((t) => t.id === id && !t.doneAt)) return state;
  return { ...state, todos: list.map((t) => (t.id === id ? { ...t, doneAt: now.toISOString(), doneDate: ymd(now) } : t)) };
}

/** 済んだことから戻す。 */
export function undoTodo(state, id) {
  const list = state.todos || [];
  if (!list.some((t) => t.id === id && t.doneAt)) return state;
  return { ...state, todos: list.map((t) => (t.id === id ? { ...t, doneAt: null, doneDate: null } : t)) };
}

export function removeTodo(state, id) {
  return { ...state, todos: (state.todos || []).filter((t) => t.id !== id) };
}

/** 消したやることを元の位置へ戻す。同じ id が既にあれば何もしない。 */
export function insertTodo(state, todo, index) {
  const list = (state.todos || []).slice();
  if (!todo || !isStr(todo.id) || list.some((t) => t.id === todo.id)) return state;
  const at = Number.isInteger(index) ? Math.max(0, Math.min(index, list.length)) : list.length;
  list.splice(at, 0, todo);
  return { ...state, todos: list };
}

/** 済んだことをすべて外す。 */
export function clearDoneTodos(state) {
  const list = state.todos || [];
  const left = list.filter((t) => !t.doneAt);
  if (left.length === list.length) return state;
  return { ...state, todos: left };
}

/** 期日の差（日）。今日=0、明日=1、昨日=-1。 */
export function daysUntil(due, now = new Date()) {
  if (!isYmd(due)) return null;
  const a = new Date(`${due}T00:00:00`);
  const b = new Date(`${ymd(now)}T00:00:00`);
  return Math.round((a - b) / 86400000);
}

/** 「12/10まで」「今日まで」「明日まで」「12/8まで（過ぎています）」。 */
export function dueLabel(due, now = new Date()) {
  const d = daysUntil(due, now);
  if (d == null) return null;
  const [, m, day] = due.split('-').map(Number);
  const md = `${m}/${day}`;
  if (d < 0) return { text: `${md}まで（過ぎています）`, tone: 'late' };
  if (d === 0) return { text: `今日まで（${md}）`, tone: 'soon' };
  if (d === 1) return { text: `明日まで（${md}）`, tone: 'soon' };
  if (d <= 3) return { text: `${md}まで（あと${d}日）`, tone: 'soon' };
  return { text: `${md}まで`, tone: '' };
}

function byDueThenAdded(a, b) {
  if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
  if (a.due && !b.due) return -1;
  if (!a.due && b.due) return 1;
  return String(a.addedAt).localeCompare(String(b.addedAt));
}

/** 表示用: 今週（期日の近い順）・いつか（期日の近い順、次に書いた順）・済んだこと（新しい順）。 */
export function todoGroups(state) {
  const list = state.todos || [];
  const open = list.filter((t) => !t.doneAt);
  return {
    week: open.filter((t) => t.bucket !== 'someday').sort(byDueThenAdded),
    someday: open.filter((t) => t.bucket === 'someday').sort(byDueThenAdded),
    done: list.filter((t) => t.doneAt).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))),
  };
}

// ---- メモ ----

export function addMemo(state, text, now = new Date()) {
  const t = String(text ?? '').replace(/\s+$/u, '').replace(/^\s+/u, '');
  if (!t) return { state, memo: null };
  const memo = { id: nid(), text: t, date: ymd(now), at: now.toISOString(), sorted: false };
  return { state: { ...state, memos: [...(state.memos || []), memo] }, memo };
}

/** 整理済みにする（true）／未整理へ戻す（false）。 */
export function setMemoSorted(state, id, sorted) {
  const list = state.memos || [];
  if (!list.some((m) => m.id === id)) return state;
  return { ...state, memos: list.map((m) => (m.id === id ? { ...m, sorted: !!sorted } : m)) };
}

export function removeMemo(state, id) {
  return { ...state, memos: (state.memos || []).filter((m) => m.id !== id) };
}

export function insertMemo(state, memo, index) {
  const list = (state.memos || []).slice();
  if (!memo || !isStr(memo.id) || list.some((m) => m.id === memo.id)) return state;
  const at = Number.isInteger(index) ? Math.max(0, Math.min(index, list.length)) : list.length;
  list.splice(at, 0, memo);
  return { ...state, memos: list };
}

/** メモから「いつかやること」を作り、メモは整理済みにする。 */
export function memoToTodo(state, id, now = new Date()) {
  const memo = (state.memos || []).find((m) => m.id === id);
  if (!memo) return { state, todo: null };
  const firstLine = memo.text.split('\n').map((s) => s.trim()).find(Boolean) || memo.text.trim();
  const rest = memo.text.trim() === firstLine ? '' : memo.text.trim();
  const r = addTodo(state, { text: firstLine, bucket: 'someday', memo: rest ? `メモより：${rest}` : '' }, now);
  if (!r.todo) return { state, todo: null };
  return { state: setMemoSorted(r.state, id, true), todo: r.todo };
}

/** 表示用: 未整理・整理済みとも新しい順。 */
export function memoGroups(state) {
  const list = (state.memos || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { open: list.filter((m) => !m.sorted), sorted: list.filter((m) => m.sorted) };
}

/** 「12/10」 */
export function shortDate(date) {
  if (!isYmd(date)) return '';
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}`;
}
