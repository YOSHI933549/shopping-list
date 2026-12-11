import { describe, it, expect } from 'vitest';
import * as S from '../src/state/store.js';
import * as N from '../src/state/notes.js';
import {
  SYNC_KEY, DEBOUNCE_MS, checkSyncUrl, checkSyncKey, makeSyncKey, buildPayload, readSyncConfig, createSyncer, readAnswer, syncErrorText,
} from '../src/lib/sheetSync.js';

const URL_OK = 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec';
const KEY_OK = 'a'.repeat(20) + 'B_-'.repeat(5) + 'z'.repeat(4);

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

function fakeTimers() {
  const list = [];
  return {
    setTimer: (fn, ms) => { const t = { fn, ms }; list.push(t); return t; },
    clearTimer: (t) => { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); },
    async runAll() { while (list.length) { const t = list.shift(); await t.fn(); await Promise.resolve(); } },
    list,
  };
}

const answer = (obj, ok = true) => ({ ok, text: async () => (typeof obj === 'string' ? obj : JSON.stringify(obj)) });

describe('送り先と合言葉', () => {
  it('Apps Script のウェブアプリの URL だけ受け付ける', () => {
    expect(checkSyncUrl(URL_OK)).toEqual({ ok: true, url: URL_OK });
    expect(checkSyncUrl(` ${URL_OK}?x=1#y `).url).toBe(URL_OK);
    for (const bad of [
      '', 'http://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec',
      'https://script.google.com.evil.example/macros/s/AKfycbx1234567890abcdefghijklmnop/exec',
      'https://evil.example/macros/s/AKfycbx1234567890abcdefghijklmnop/exec',
      'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/dev',
      'https://user:pw@script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec',
      'https://script.google.com:8443/macros/s/AKfycbx1234567890abcdefghijklmnop/exec',
      'javascript:alert(1)',
    ]) expect(checkSyncUrl(bad).ok, bad).toBe(false);
  });

  it('合言葉は英数字32文字以上', () => {
    expect(checkSyncKey(KEY_OK).ok).toBe(true);
    expect(checkSyncKey('short').ok).toBe(false);
    expect(checkSyncKey('あ'.repeat(40)).ok).toBe(false);
  });

  it('作った合言葉は43文字で、毎回ちがう', () => {
    const a = makeSyncKey();
    const b = makeSyncKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(checkSyncKey(a).ok).toBe(true);
  });
});

describe('送る中身', () => {
  it('やること・メモ・買い物を日本語の値の行にする', () => {
    let s = S.initialState();
    s = N.addTodo(s, { text: '年賀状', due: '2026-12-20' }, new Date('2026-12-10T10:00:00Z')).state;
    const st = N.addTodo(s, { text: '電球', bucket: 'someday' });
    s = N.checkTodo(st.state, st.todo.id, new Date('2026-12-10T12:00:00'));
    s = N.addMemo(s, 'ゴミの日', new Date('2026-12-10T08:00:00')).state;
    s = N.setMemoSorted(s, s.memos[0].id, true);
    s = S.addItem(s, { name: '牛乳', storeId: 'aeon', price: 198 }).state;
    const p = buildPayload(s, KEY_OK, new Date('2026-12-10T13:00:00Z'));
    expect(p).toMatchObject({ v: 1, key: KEY_OK, savedAt: '2026-12-10T13:00:00.000Z' });
    expect(p.todos[0]).toMatchObject({ text: '年賀状', bucket: '今週', due: '2026-12-20', status: '未完了', doneDate: '' });
    expect(p.todos[1]).toMatchObject({ text: '電球', bucket: 'いつか', due: '', status: '済み', doneDate: '2026-12-10' });
    expect(p.memos[0]).toMatchObject({ text: 'ゴミの日', date: '2026-12-10', status: '整理済み' });
    expect(p.items[0]).toMatchObject({ name: '牛乳', store: 'イオン', price: 198 });
  });
});

describe('通知の番号を添える', () => {
  it('extra に push があるときだけ payload に入る', () => {
    const s = S.initialState();
    expect(buildPayload(s, KEY_OK, new Date('2026-12-10T13:00:00Z'))).not.toHaveProperty('push');
    expect(buildPayload(s, KEY_OK, new Date('2026-12-10T13:00:00Z'), { push: { token: 't', on: true } }).push).toEqual({ token: 't', on: true });
  });

  it('返事の push を読み、pushNow の1回だけの中身も送る', async () => {
    expect(await readAnswer(answer({ ok: true, push: 'sent' }))).toEqual({ ok: true, push: 'sent' });
    const storage = memStorage();
    const bodies = [];
    const syncer = createSyncer({
      storage, getState: () => S.initialState(), getExtra: () => ({ push: { token: 'abc', on: true } }),
      fetchImpl: async (url, opts) => { bodies.push(JSON.parse(opts.body)); return answer({ ok: true }); },
    });
    syncer.setup(URL_OK, KEY_OK);
    await syncer.pushNow({ push: { token: 'abc', on: true, test: true } });
    await syncer.pushNow();
    expect(bodies[0].push).toEqual({ token: 'abc', on: true, test: true });
    expect(bodies[1].push).toEqual({ token: 'abc', on: true });
  });
});

describe('同期係', () => {
  const setup = (fetchImpl, { online = true } = {}) => {
    const storage = memStorage();
    const timers = fakeTimers();
    let state = S.initialState();
    const calls = [];
    const syncer = createSyncer({
      storage, getState: () => state, isOnline: () => online, setTimer: timers.setTimer, clearTimer: timers.clearTimer,
      fetchImpl: async (url, opts) => { calls.push({ url, opts }); return fetchImpl(url, opts); },
      now: () => new Date('2026-12-10T13:00:00Z'),
    });
    return { storage, timers, syncer, calls, setState: (s) => { state = s; } };
  };

  it('つないでいないと何もしない', async () => {
    const t = setup(() => answer({ ok: true }));
    t.syncer.touch();
    expect(t.timers.list).toHaveLength(0);
    expect((await t.syncer.pushNow()).error).toBe('off');
    expect(t.calls).toHaveLength(0);
  });

  it('設定を確かめてから保存する。合言葉はデータのキーとは別', () => {
    const t = setup(() => answer({ ok: true }));
    expect(t.syncer.setup('https://evil.example/x', KEY_OK).ok).toBe(false);
    expect(t.syncer.setup(URL_OK, 'short').ok).toBe(false);
    expect(t.storage.getItem(SYNC_KEY)).toBeNull();
    expect(t.syncer.setup(URL_OK, KEY_OK).ok).toBe(true);
    expect(readSyncConfig(t.storage)).toMatchObject({ url: URL_OK, key: KEY_OK, enabled: true, dirty: true });
    expect(t.storage.getItem(S.STORAGE_KEY)).toBeNull();
  });

  it('変更は少し待ってから1回だけ送る。text/plain で POST', async () => {
    const t = setup(() => answer({ ok: true }));
    t.syncer.setup(URL_OK, KEY_OK);
    t.syncer.touch();
    t.syncer.touch();
    t.syncer.touch();
    expect(t.timers.list).toHaveLength(1);
    expect(t.timers.list[0].ms).toBe(DEBOUNCE_MS);
    await t.timers.runAll();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].url).toBe(URL_OK);
    expect(t.calls[0].opts.method).toBe('POST');
    expect(t.calls[0].opts.headers['Content-Type']).toMatch(/^text\/plain/);
    expect(JSON.parse(t.calls[0].opts.body).key).toBe(KEY_OK);
    expect(readSyncConfig(t.storage)).toMatchObject({ dirty: false, lastOkAt: '2026-12-10T13:00:00.000Z', lastError: null });
  });

  it('電波がないときは印を残し、戻ったら送る', async () => {
    let online = false;
    const storage = memStorage();
    const timers = fakeTimers();
    const calls = [];
    const syncer = createSyncer({
      storage, getState: () => S.initialState(), isOnline: () => online, setTimer: timers.setTimer, clearTimer: timers.clearTimer,
      fetchImpl: async () => { calls.push(1); return answer({ ok: true }); },
    });
    syncer.setup(URL_OK, KEY_OK);
    syncer.touch();
    await timers.runAll();
    expect(calls).toHaveLength(0);
    expect(readSyncConfig(storage).dirty).toBe(true);
    online = true;
    await syncer.resume();
    expect(calls).toHaveLength(1);
    expect(readSyncConfig(storage).dirty).toBe(false);
    expect((await syncer.resume()).skipped).toBe(true);
  });

  it('つながらないときは間をあけて送り直す', async () => {
    let n = 0;
    const t = setup(() => { n += 1; if (n === 1) throw new Error('offline'); return answer({ ok: true }); });
    t.syncer.setup(URL_OK, KEY_OK);
    const r = await t.syncer.pushNow();
    expect(r).toEqual({ ok: false, error: 'network' });
    expect(readSyncConfig(t.storage)).toMatchObject({ dirty: true, lastError: 'network' });
    expect(t.timers.list[0].ms).toBe(30000);
    await t.timers.runAll();
    expect(n).toBe(2);
    expect(readSyncConfig(t.storage)).toMatchObject({ dirty: false, lastError: null });
  });

  it('合言葉が違うときは送り直さず、理由を残す', async () => {
    const t = setup(() => answer({ ok: false, error: 'key' }));
    t.syncer.setup(URL_OK, KEY_OK);
    expect(await t.syncer.pushNow()).toEqual({ ok: false, error: 'key' });
    expect(t.timers.list).toHaveLength(0);
    expect(readSyncConfig(t.storage).lastError).toBe('key');
  });

  it('ログイン画面（HTML）が返ってきたら失敗にする', async () => {
    expect(await readAnswer(answer('<html>sign in</html>'))).toEqual({ ok: false, error: 'answer' });
    expect(await readAnswer(answer({ ok: true }, false))).toEqual({ ok: false, error: 'answer' });
    expect(await readAnswer(answer({ ok: true, skipped: true }))).toEqual({ ok: true });
  });

  it('やめると設定を消す', () => {
    const t = setup(() => answer({ ok: true }));
    t.syncer.setup(URL_OK, KEY_OK);
    t.syncer.stop();
    expect(t.storage.getItem(SYNC_KEY)).toBeNull();
    expect(t.syncer.config()).toBeNull();
  });

  it('データの書き出し（JSON）に合言葉は入らない', () => {
    const t = setup(() => answer({ ok: true }));
    t.syncer.setup(URL_OK, KEY_OK);
    expect(S.exportJSON(S.initialState())).not.toContain(KEY_OK);
  });
});

describe('設定の案内', () => {
  it('入り口に入れないときは、アクセスの設定を案内する', () => {
    expect(syncErrorText('reach')).toContain('全員');
    expect(syncErrorText('reach')).toContain('同期用です');
  });
});
