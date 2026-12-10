// gas/Code.gs を Node の中で、Google のサービスの代わりを入れて動かす。
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const code = fs.readFileSync(path.resolve(__dirname, '../gas/Code.gs'), 'utf8');
const KEY = 'k'.repeat(43);

function load({ key = KEY, lock = true } = {}) {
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
    };
    sheets.set(name, sh);
    return sh;
  };
  const ctx = {
    ContentService: {
      MimeType: { JSON: 'json', TEXT: 'text' },
      createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => lock, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) || null, insertSheet: makeSheet }) },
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

describe('Code.gs の権限', () => {
  it('このスプレッドシートだけに触れる印が1行目にある', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../gas/Code.gs', import.meta.url), 'utf8');
    expect(src.split('\n')[0].trim()).toBe('/** @OnlyCurrentDoc */');
  });
});
