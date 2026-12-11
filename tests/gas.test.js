// gas/Code.gs を Node の中で、Google のサービスの代わりを入れて動かす。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const code = fs.readFileSync(path.resolve(__dirname, '../gas/Code.gs'), 'utf8');
const KEY = 'k'.repeat(43);

function load({ key = KEY, lock = true, calendar = null } = {}) {
  const props = new Map(key ? [['SYNC_KEY', key]] : []);
  const sheets = new Map();
  const makeSheet = (name) => {
    const sh = {
      name, values: [], format: null, frozen: 0,
      clearContents() { sh.values = []; },
      getRange(r, c, nr, nc) {
        return {
          setNumberFormat(f) { sh.format = f; return this; },
          setValues(v) { expect(v.length).toBe(nr); v.forEach((row) => expect(row.length).toBe(nc)); sh.values = v; return this; },
        };
      },
      setFrozenRows(n) { sh.frozen = n; },
      getDataRange() { return { getValues: () => sh.values.map((r) => r.slice()) }; },
    };
    sheets.set(name, sh);
    return sh;
  };
  const ctx = {
    ContentService: {
      MimeType: { JSON: 'json', TEXT: 'text' },
      createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => lock, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) || null, insertSheet: makeSheet }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
    ...(calendar ? calendar.services : {}),
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  return { ctx, post, sheets, props };
}

const payload = (extra = {}) => ({
  v: 1, key: KEY, savedAt: '2026-12-10T13:00:00.000Z',
  todos: [{ id: 't1', text: '年賀状', bucket: '今週', due: '2026-12-20', status: '未完了', doneDate: '', memo: '', addedAt: '2026-12-10T10:00:00.000Z' }],
  memos: [{ id: 'm1', date: '2026-12-10', text: '=HYPERLINK("x")', status: '未整理', at: '2026-12-10T08:00:00.000Z' }],
  items: [{ id: 'i1', name: '牛乳', store: 'イオン', memo: '', price: 198, addedAt: '' }],
  ...extra,
});

describe('Apps Script の受け口', () => {
  it('合言葉が合えば、3枚のシートと同期シートを書き直す', () => {
    const g = load();
    expect(g.post(payload())).toEqual({ ok: true });
    expect(g.sheets.get('やること').values).toEqual([
      ['id', '内容', '区分', '期日', '状態', '済んだ日', 'メモ', '追加日時'],
      ['t1', '年賀状', '今週', '2026-12-20', '未完了', '', '', '2026-12-10T10:00:00.000Z'],
    ]);
    expect(g.sheets.get('やること').format).toBe('@');
    expect(g.sheets.get('やること').frozen).toBe(1);
    expect(g.sheets.get('買い物').values[1]).toEqual(['i1', '牛乳', 'イオン', '', '198', '']);
    expect(g.sheets.get('同期').values[1]).toEqual(['最終同期', '2026-12-10T13:00:00.000Z']);
    expect(g.props.get('LAST_SAVED_AT')).toBe('2026-12-10T13:00:00.000Z');
  });

  it('式として動かないよう先頭に \' を付ける', () => {
    const g = load();
    g.post(payload());
    expect(g.sheets.get('メモ').values[1][2]).toBe('\'=HYPERLINK("x")');
  });

  it('合言葉が違う・無い・未設定なら、シートに触れない', () => {
    const g = load();
    expect(g.post(payload({ key: 'x'.repeat(43) }))).toEqual({ ok: false, error: 'key' });
    expect(g.post(payload({ key: KEY + 'x' }))).toEqual({ ok: false, error: 'key' });
    expect(g.post(payload({ key: undefined }))).toEqual({ ok: false, error: 'key' });
    expect(g.sheets.size).toBe(0);
    const none = load({ key: null });
    expect(none.post(payload())).toEqual({ ok: false, error: 'setup' });
    const weak = load({ key: 'short' });
    expect(weak.post(payload({ key: 'short' }))).toEqual({ ok: false, error: 'setup' });
  });

  it('形の違う中身・大きすぎる中身は断る', () => {
    const g = load();
    expect(g.post('not json')).toEqual({ ok: false, error: 'json' });
    expect(g.post(payload({ v: 2 }))).toEqual({ ok: false, error: 'shape' });
    expect(g.post(payload({ todos: 'x' }))).toEqual({ ok: false, error: 'shape' });
    expect(g.post(payload({ items: new Array(3001).fill({}) }))).toEqual({ ok: false, error: 'shape' });
    expect(JSON.parse(g.ctx.doPost({ postData: { contents: 'x'.repeat(2000001) } }).text)).toEqual({ ok: false, error: 'size' });
    expect(JSON.parse(g.ctx.doPost({}).text)).toEqual({ ok: false, error: 'size' });
    expect(g.sheets.size).toBe(0);
  });

  it('前回より古い送信は書き込まない', () => {
    const g = load();
    g.post(payload());
    const r = g.post(payload({ savedAt: '2026-12-10T12:00:00.000Z', items: [] }));
    expect(r).toEqual({ ok: true, skipped: true });
    expect(g.sheets.get('買い物').values).toHaveLength(2);
  });

  it('混み合っているときは busy', () => {
    expect(load({ lock: false }).post(payload())).toEqual({ ok: false, error: 'busy' });
  });

  it('長すぎる文字は切る。数字以外の型は空にする', () => {
    const g = load();
    g.post(payload({ memos: [{ id: 'm', text: 'あ'.repeat(5000), date: { x: 1 }, status: '未整理', at: null }] }));
    const row = g.sheets.get('メモ').values[1];
    expect(row[2]).toHaveLength(2000);
    expect(row[1]).toBe('');
    expect(row[4]).toBe('');
  });

  it('GET では中身を返さない', () => {
    const g = load();
    g.post(payload());
    expect(g.ctx.doGet().text).not.toContain('年賀状');
  });
});

// カレンダーの代わり。予定は終日で、日付は 'YYYY-MM-DD' の文字で持つ。
function fakeCalendar({ throws = false } = {}) {
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let cal = null;
  const events = [];
  const makeEvent = (title, day, description = '', tags = {}) => {
    const ev = {
      title, day, description, tags: { ...tags }, reminders: [10], deleted: false,
      getTag: (k) => ev.tags[k] ?? null, setTag: (k, v) => { ev.tags[k] = v; },
      getTitle: () => ev.title, setTitle: (t) => { ev.title = t; },
      getDescription: () => ev.description, setDescription: (t) => { ev.description = t; },
      isAllDayEvent: () => true, getAllDayStartDate: () => { const [y, m, d] = ev.day.split('-').map(Number); return new Date(y, m - 1, d); },
      setAllDayDate: (d) => { ev.day = ymd(d); },
      deleteEvent: () => { ev.deleted = true; events.splice(events.indexOf(ev), 1); },
      removeAllReminders: () => { ev.reminders = []; }, addPopupReminder: (m) => { ev.reminders.push(m); },
    };
    events.push(ev);
    return ev;
  };
  const services = {
    CalendarApp: {
      getDefaultCalendar: () => ({ getTimeZone: () => 'Asia/Tokyo' }),
      createCalendar: (name, opt) => { cal = { id: 'cal1', tz: opt.timeZone, getId: () => 'cal1', getName: () => name,
        getTimeZone: () => cal.tz, setTimeZone: (z) => { cal.tz = z; },
        getEvents: () => { if (throws) throw new Error('quota'); return [...events]; },
        createAllDayEvent: (t, d, o) => makeEvent(t, ymd(d), o.description) }; return cal; },
      getCalendarById: (id) => (cal && id === 'cal1' ? cal : null),
    },
    Session: { getScriptTimeZone: () => 'Asia/Tokyo' },
    Utilities: { formatDate: (d) => ymd(d) },
  };
  return { services, events, makeEvent, cal: () => cal };
}

const todo = (o) => ({ id: 't', text: 'x', bucket: '今週', due: '', status: '未完了', doneDate: '', memo: '', addedAt: '', ...o });

describe('カレンダーへの書き込み', () => {
  it('setupCalendar をしていなければ、カレンダーに触れず今までと同じ答え', () => {
    const c = fakeCalendar();
    const g = load({ calendar: c });
    expect(g.post(payload())).toEqual({ ok: true });
    expect(c.events).toHaveLength(0);
  });

  it('期日のある未完了だけを、前日の朝9時に通知する終日の予定にする', () => {
    const c = fakeCalendar();
    const g = load({ calendar: c });
    expect(g.ctx.setupCalendar()).toContain('やること');
    expect(g.props.get('CALENDAR_ID')).toBe('cal1');
    expect(c.cal().tz).toBe('Asia/Tokyo');
    c.cal().tz = 'UTC';
    g.ctx.setupCalendar();
    expect(c.cal().tz).toBe('Asia/Tokyo');
    const r = g.post(payload({ todos: [
      todo({ id: 'a', text: '年賀状  を出す', due: '2026-12-20', memo: '50枚' }),
      todo({ id: 'b', text: '済んだ', due: '2026-12-11', status: '済み' }),
      todo({ id: 'c', text: '期日なし' }),
      todo({ id: 'd', text: '変な期日', due: '12/20' }),
    ] }));
    expect(r).toEqual({ ok: true, calendar: 'ok' });
    expect(c.events).toHaveLength(1);
    expect(c.events[0]).toMatchObject({ title: '年賀状 を出す', day: '2026-12-20', reminders: [900], tags: { todoId: 'a' } });
    expect(c.events[0].description).toContain('50枚');
  });

  it('名前・期日の変更は直し、済んだ・消したものは消す。自分で足した予定はそのまま', () => {
    const c = fakeCalendar();
    const g = load({ calendar: c });
    g.ctx.setupCalendar();
    g.post(payload({ savedAt: '2026-12-10T13:00:00.000Z', todos: [todo({ id: 'a', text: '歯医者', due: '2026-12-15' }), todo({ id: 'b', text: '年賀状', due: '2026-12-20' })] }));
    const mine = c.makeEvent('自分の予定', '2026-12-15');
    c.makeEvent('二重', '2026-12-01', '', { todoId: 'a' });
    g.post(payload({ savedAt: '2026-12-10T14:00:00.000Z', todos: [todo({ id: 'a', text: '歯医者に行く', due: '2026-12-16' }), todo({ id: 'b', text: '年賀状', due: '2026-12-20', status: '済み' })] }));
    const mineLeft = c.events.filter((e) => !e.tags.todoId);
    const app = c.events.filter((e) => e.tags.todoId);
    expect(mineLeft).toEqual([mine]);
    expect(app).toHaveLength(1);
    expect(app[0]).toMatchObject({ title: '歯医者に行く', day: '2026-12-16', tags: { todoId: 'a' } });
  });

  it('カレンダーで失敗しても、シートへの保存は成功のまま', () => {
    const c = fakeCalendar({ throws: true });
    const g = load({ calendar: c });
    g.ctx.setupCalendar();
    expect(g.post(payload())).toEqual({ ok: true, calendar: 'error' });
    expect(g.sheets.get('やること').values).toHaveLength(2);
  });

  it('カレンダーが消されていれば missing。stopCalendar でやめられる', () => {
    const c = fakeCalendar();
    const g = load({ calendar: c });
    g.props.set('CALENDAR_ID', 'gone');
    expect(g.post(payload())).toEqual({ ok: true, calendar: 'missing' });
    g.ctx.stopCalendar();
    expect(g.props.has('CALENDAR_ID')).toBe(false);
    expect(g.post(payload({ savedAt: '2026-12-10T15:00:00.000Z' }))).toEqual({ ok: true });
  });
});

describe('Code.gs の権限', () => {
  it('このスプレッドシートだけに触れる印が1行目にある', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8');
    expect(src.split('\n')[0].trim()).toBe('/** @OnlyCurrentDoc */');
  });
});

// ---- スマホへの通知 ----
const SA = JSON.stringify({ client_email: 'push@kaimono-12345.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n', project_id: 'kaimono-12345' });
const TOKEN = 'fcmTok_' + 'a'.repeat(150);

function fakePush({ fcmCodes = [], tokenOk = true } = {}) {
  const fetched = [];
  const triggers = [];
  const cache = new Map();
  const services = {
    UrlFetchApp: {
      fetch: (url, opt) => {
        fetched.push({ url, opt });
        if (url.startsWith('https://oauth2.googleapis.com/')) {
          return { getResponseCode: () => (tokenOk ? 200 : 400), getContentText: () => JSON.stringify({ access_token: 'ya29.x' }) };
        }
        const code = fcmCodes.length ? fcmCodes.shift() : 200;
        return { getResponseCode: () => code, getContentText: () => (code === 404 ? '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}' : '{}') };
      },
    },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => {
        const t = { fn, getHandlerFunction: () => fn };
        const b = { timeBased: () => b, atHour: (h) => { t.hour = h; return b; }, everyDays: () => b, inTimezone: (z) => { t.tz = z; return b; }, create: () => { triggers.push(t); return t; } };
        return b;
      },
    },
    Utilities: {
      Charset: { UTF_8: 'utf8' },
      base64EncodeWebSafe: (v) => Buffer.from(typeof v === 'string' ? v : Uint8Array.from(v)).toString('base64url') + '=',
      computeRsaSha256Signature: () => [1, 2, 3],
      formatDate: (d, tz, f) => {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' }).formatToParts(d);
        const g = (t) => p.find((x) => x.type === t).value;
        return f === 'H' ? String(Number(g('hour'))) : `${g('year')}-${g('month')}-${g('day')}`;
      },
    },
  };
  const sends = () => fetched.filter((f) => f.url.startsWith('https://fcm.googleapis.com/')).map((f) => JSON.parse(f.opt.payload).message);
  return { services, fetched, triggers, sends };
}

function loadPush(opts) {
  const p = fakePush(opts);
  const g = load({ calendar: { services: p.services } });
  g.props.set('FCM_SERVICE_ACCOUNT', SA);
  return { ...g, p };
}

describe('スマホへの通知', () => {
  it('同期に添えた番号を覚え、on:false で外す。形の悪い番号は無視', () => {
    const g = loadPush();
    expect(g.post(payload({ push: { token: TOKEN, on: true } }))).toEqual({ ok: true });
    expect(JSON.parse(g.props.get('PUSH_TOKENS')).map((x) => x.t)).toEqual([TOKEN]);
    g.post(payload({ savedAt: '2026-12-10T14:00:00.000Z', push: { token: 'bad token!', on: true } }));
    expect(JSON.parse(g.props.get('PUSH_TOKENS'))).toHaveLength(1);
    g.post(payload({ savedAt: '2026-12-10T15:00:00.000Z', push: { token: TOKEN, on: false } }));
    expect(JSON.parse(g.props.get('PUSH_TOKENS'))).toEqual([]);
  });

  it('合言葉が違えば番号も覚えない', () => {
    const g = loadPush();
    g.post(payload({ key: 'x'.repeat(43), push: { token: TOKEN, on: true } }));
    expect(g.props.has('PUSH_TOKENS')).toBe(false);
  });

  it('test を頼まれたら、その端末へ1通送って結果を返す', () => {
    const g = loadPush();
    expect(g.post(payload({ push: { token: TOKEN, on: true, test: true } }))).toEqual({ ok: true, push: 'sent' });
    const m = g.p.sends();
    expect(m).toHaveLength(1);
    expect(m[0].token).toBe(TOKEN);
    expect(m[0].webpush.notification.title).toBe('通知のテスト');
    expect(g.p.fetched[1].url).toBe('https://fcm.googleapis.com/v1/projects/kaimono-12345/messages:send');
    expect(g.p.fetched[1].opt.headers.Authorization).toBe('Bearer ya29.x');
  });

  it('鍵が無い・入れないときは setup / auth を返す（保存は成功のまま）', () => {
    const g = loadPush({ tokenOk: false });
    expect(g.post(payload({ push: { token: TOKEN, on: true, test: true } }))).toEqual({ ok: true, push: 'auth' });
    g.props.delete('FCM_SERVICE_ACCOUNT');
    expect(g.post(payload({ savedAt: '2026-12-10T14:00:00.000Z', push: { token: TOKEN, on: true, test: true } }))).toEqual({ ok: true, push: 'setup' });
    expect(g.ctx.setupPush()).toContain('FCM_SERVICE_ACCOUNT');
  });

  it('朝は今日と過ぎたもの、夜は明日のものだけ。済み・期日なしは入れない', () => {
    const g = loadPush();
    const rows = [
      { text: 'ゴミ出し', due: '2026-12-11', status: '未完了' },
      { text: '年賀状', due: '2026-12-10', status: '未完了' },
      { text: '済んだ', due: '2026-12-11', status: '済み' },
      { text: '歯医者', due: '2026-12-12', status: '未完了' },
      { text: '期日なし', due: '', status: '未完了' },
    ];
    expect(g.ctx.dueMessage_(rows, '2026-12-11', '2026-12-12', 'morning')).toEqual({ title: '今日が期日のやること 1件', body: 'ゴミ出し\n期日を過ぎたもの: 年賀状' });
    expect(g.ctx.dueMessage_(rows, '2026-12-11', '2026-12-12', 'evening')).toEqual({ title: '明日が期日のやること 1件', body: '歯医者' });
    expect(g.ctx.dueMessage_(rows.slice(2), '2026-12-11', '2026-12-13', 'evening')).toBeNull();
    const many = ['a', 'b', 'c', 'd', 'e'].map((t) => ({ text: t, due: '2026-12-12', status: '未完了' }));
    expect(g.ctx.dueMessage_(many, '2026-12-11', '2026-12-12', 'evening').body).toBe('a、b、c ほか2件');
  });

  it('pushDue はシートを読んで全部の端末へ送り、使えない番号は外す', () => {
    const g = loadPush({ fcmCodes: [200, 404] });
    const other = 'other_' + 'b'.repeat(150);
    g.props.set('PUSH_TOKENS', JSON.stringify([{ t: TOKEN }, { t: other }]));
    g.post(payload({ todos: [todo({ id: 'a', text: '年賀状', due: '2026-12-10' })] }));
    g.ctx.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [Date.parse('2026-12-10T22:30:00Z')])); } static now() { return Date.parse('2026-12-10T22:30:00Z'); } };
    vmRun(g.ctx, 'var __r = pushDue();');
    expect(g.ctx.__r).toEqual({ sent: 1, failed: 1, error: null });
    expect(g.p.sends().map((m) => m.webpush.notification.title)).toEqual(['期日を過ぎたやること 1件', '期日を過ぎたやること 1件']);
    expect(JSON.parse(g.props.get('PUSH_TOKENS')).map((x) => x.t)).toEqual([TOKEN]);
  });

  it('setupPush は朝7時と夜20時（東京）の仕掛けを作り直し、stopPush で外す', () => {
    const g = loadPush();
    expect(g.ctx.setupPush()).toContain('kaimono-12345');
    g.ctx.setupPush();
    expect(g.p.triggers.map((t) => [t.fn, t.hour, t.tz])).toEqual([['pushDue', 7, 'Asia/Tokyo'], ['pushDue', 20, 'Asia/Tokyo']]);
    g.ctx.stopPush();
    expect(g.p.triggers).toHaveLength(0);
  });

  it('エディタで実行したときの結果は実行ログにも出す（戻り値は画面に出ないため）', () => {
    const g = loadPush();
    const logs = [];
    g.ctx.console = { log: (m) => logs.push(m) };
    const msg = g.ctx.sendTestPush();
    expect(msg).toContain('新しいバージョンでデプロイ');
    g.ctx.setupPush();
    expect(logs[0]).toBe(msg);
    expect(logs[1]).toContain('毎日 7時ごろと 20時ごろに');
  });
});

function vmRun(ctx, src) {
  vm.runInContext(src, ctx);
}
