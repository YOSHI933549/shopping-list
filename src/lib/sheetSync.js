// スプレッドシートへの同期。アプリ → シートの一方向。
// localStorage が正で、オフラインでもそのまま使える。変更があると少し待ってから、
// 本人の Apps Script（ウェブアプリ）へ「今の やること・メモ・買い物リスト」を丸ごと送り、シートを書き直す。
// 送り先と合言葉は別キー（SYNC_KEY）に置き、データの書き出し（JSON）には入れない。

import { storeName } from '../state/store.js';

export const SYNC_KEY = 'kaimono-sync-v1';
export const PAYLOAD_VERSION = 1;
export const KEY_MIN_LENGTH = 32;
export const DEBOUNCE_MS = 2000;
export const RETRY_MS = [30000, 120000, 600000];

/** 送り先は Apps Script のウェブアプリの URL だけ。ほかへは送らない。 */
export function checkSyncUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: 'URLを貼ってください' };
  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: 'URLとして読めません' };
  }
  if (u.protocol !== 'https:' || u.hostname !== 'script.google.com' || u.username || u.password || u.port) {
    return { ok: false, error: 'script.google.com のURLだけ使えます' };
  }
  if (!/^\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(u.pathname)) {
    return { ok: false, error: '「…/exec」で終わるウェブアプリのURLを貼ってください' };
  }
  return { ok: true, url: `https://script.google.com${u.pathname}` };
}

export function checkSyncKey(raw) {
  const key = String(raw ?? '').trim();
  if (key.length < KEY_MIN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(key)) {
    return { ok: false, error: `合言葉は英数字${KEY_MIN_LENGTH}文字以上にしてください` };
  }
  return { ok: true, key };
}

/** 端末の中で合言葉を作る（32バイトの乱数、base64url で43文字）。 */
export function makeSyncKey(cryptoImpl = globalThis.crypto) {
  const bytes = new Uint8Array(32);
  cryptoImpl.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---- 送る中身 ----

const BUCKET_NAME = { week: '今週', someday: 'いつか' };

/** シートの列と同じ順の行にする。読み手（Claude）が見やすいよう日本語の値にする。 */
export function buildPayload(state, key, now = new Date(), extra = null) {
  const todos = (state.todos || []).map((t) => ({
    id: t.id,
    text: t.text,
    bucket: BUCKET_NAME[t.bucket] || '今週',
    due: t.due || '',
    status: t.doneAt ? '済み' : '未完了',
    doneDate: t.doneDate || '',
    memo: t.memo || '',
    addedAt: t.addedAt || '',
  }));
  const memos = (state.memos || []).map((m) => ({
    id: m.id,
    date: m.date || '',
    text: m.text,
    status: m.sorted ? '整理済み' : '未整理',
    at: m.at || '',
  }));
  const items = (state.items || []).map((i) => ({
    id: i.id,
    name: i.name,
    store: storeName(state, i.storeId),
    memo: i.memo || '',
    price: Number.isInteger(i.price) ? i.price : '',
    addedAt: i.addedAt || '',
  }));
  const out = { v: PAYLOAD_VERSION, key, savedAt: now.toISOString(), todos, memos, items };
  // 通知をつないでいるときだけ、端末の通知用の番号を添える
  if (extra?.push) out.push = extra.push;
  return out;
}

// ---- 設定と状態（別キー） ----

export function readSyncConfig(storage) {
  try {
    const raw = storage?.getItem(SYNC_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (!c || typeof c !== 'object') return null;
    const url = checkSyncUrl(c.url);
    const key = checkSyncKey(c.key);
    return {
      url: url.ok ? url.url : '',
      key: key.ok ? key.key : '',
      enabled: !!c.enabled && url.ok && key.ok,
      dirty: !!c.dirty,
      lastOkAt: typeof c.lastOkAt === 'string' ? c.lastOkAt : null,
      lastError: typeof c.lastError === 'string' ? c.lastError : null,
    };
  } catch {
    return null;
  }
}

export function writeSyncConfig(storage, config) {
  try {
    if (!config) storage.removeItem(SYNC_KEY);
    else storage.setItem(SYNC_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

const ERRORS = {
  key: '合言葉が合いません。Apps Script の SYNC_KEY とアプリの合言葉を同じにしてください',
  setup: 'Apps Script に SYNC_KEY がまだありません',
  busy: 'シートが混み合っていました。少しあとでもう一度送ります',
  size: '送る量が多すぎました',
  json: '送った中身を読めませんでした',
  shape: '送った中身の形が違いました',
  network: 'つながりませんでした。電波のよいところで、また送ります',
  answer: 'シートから思った返事が来ませんでした。URLとデプロイの設定を確かめてください',
  reach: 'シートの入り口に入れませんでした。URLをブラウザで開いて「同期用です」と出るか確かめてください。ログイン画面が出るときは、デプロイの「アクセスできるユーザー」を「全員」にして新バージョンで出し直してください',
};
export function syncErrorText(code) {
  return ERRORS[code] || ERRORS.answer;
}

/** 返事を読む。Apps Script は JSON を返す。 */
export async function readAnswer(res) {
  if (!res || !res.ok) return { ok: false, error: 'answer' };
  let text;
  try {
    text = await res.text();
  } catch {
    return { ok: false, error: 'answer' };
  }
  try {
    const j = JSON.parse(text);
    if (j && j.ok === true) return typeof j.push === 'string' ? { ok: true, push: j.push } : { ok: true };
    if (j && typeof j.error === 'string') return { ok: false, error: j.error };
  } catch { /* HTML のログイン画面などは JSON でない */ }
  return { ok: false, error: 'answer' };
}

/**
 * 同期係。依存はすべて差し替えられる（テスト用）。
 * touch(): 変更の印。少し待って送る。
 * pushNow(): すぐ送る（設定の確認用）。
 */
export function createSyncer({
  storage = globalThis.localStorage,
  getState,
  getExtra = () => null,
  fetchImpl = (...a) => globalThis.fetch(...a),
  now = () => new Date(),
  isOnline = () => globalThis.navigator?.onLine !== false,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
  onChange = () => {},
} = {}) {
  let timer = null;
  let sending = false;
  let again = false;
  let failures = 0;

  const config = () => readSyncConfig(storage);
  const update = (patch) => {
    const cur = config();
    if (!cur) return null;
    const next = { ...cur, ...patch };
    writeSyncConfig(storage, next);
    onChange(next);
    return next;
  };
  const schedule = (ms) => {
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; send(); }, ms);
  };

  async function send(once = null) {
    const c = config();
    if (!c || !c.enabled) return { ok: false, error: 'off' };
    if (!isOnline()) return { ok: false, error: 'network' };
    if (sending) { again = true; return { ok: false, error: 'busy' }; }
    sending = true;
    let result;
    try {
      const extra = { ...(getExtra() || {}), ...(once || {}) };
      const body = JSON.stringify(buildPayload(getState(), c.key, now(), extra));
      // text/plain にすると、ブラウザの事前確認（preflight）なしで Apps Script に届く。
      const res = await fetchImpl(c.url, {
        method: 'POST', body, redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      });
      result = await readAnswer(res);
    } catch {
      result = { ok: false, error: 'network' };
    }
    sending = false;
    if (result.ok) {
      failures = 0;
      // 送っている間に変更があれば、印を残してもう一度送る
      update({ dirty: again, lastOkAt: now().toISOString(), lastError: null });
      if (again) { again = false; schedule(DEBOUNCE_MS); }
    } else {
      update({ dirty: true, lastError: result.error });
      again = false;
      // 合言葉や設定の誤りは、直すまで送り直さない
      if (result.error === 'network' || result.error === 'busy') {
        schedule(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
        failures += 1;
      }
    }
    return result;
  }

  return {
    config,
    touch() {
      const c = config();
      if (!c || !c.enabled) return;
      if (!c.dirty) update({ dirty: true });
      if (sending) { again = true; return; }
      schedule(DEBOUNCE_MS);
    },
    /** once: この1回だけ添える中身（通知のためし送りなど）。 */
    pushNow(once = null) {
      if (timer) { clearTimer(timer); timer = null; }
      return send(once);
    },
    /** 開いたとき・電波が戻ったとき。未送信があれば送る。 */
    resume() {
      const c = config();
      if (c?.enabled && (c.dirty || !c.lastOkAt)) return send();
      return Promise.resolve({ ok: true, skipped: true });
    },
    setup(url, key) {
      const u = checkSyncUrl(url);
      if (!u.ok) return u;
      const k = checkSyncKey(key);
      if (!k.ok) return k;
      const next = { url: u.url, key: k.key, enabled: true, dirty: true, lastOkAt: null, lastError: null };
      writeSyncConfig(storage, next);
      onChange(next);
      return { ok: true };
    },
    stop() {
      if (timer) { clearTimer(timer); timer = null; }
      writeSyncConfig(storage, null);
      onChange(null);
    },
  };
}
