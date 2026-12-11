import { describe, it, expect } from 'vitest';
import {
  PUSH_KEY, checkVapidKey, needsRefresh, parseFirebaseConfig, pushPayload, pushResultText, pushSupport, readPushConfig, writePushConfig,
} from '../src/lib/push.js';
import { pushSection, pushStatusText } from '../src/ui/push.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

const SNIPPET = `// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
const firebaseConfig = {
  apiKey: "AIzaSyA1234567890abcdefghijklmnopqrstu",
  authDomain: "kaimono-12345.firebaseapp.com",
  projectId: "kaimono-12345",
  storageBucket: "kaimono-12345.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef1234567890",
};`;
const VAPID = 'B' + 'x'.repeat(86);
const TOKEN = 'fcmToken_' + 'a'.repeat(140);

describe('Firebase の設定を読む', () => {
  it('画面からコピーした JS をそのまま読み、要る値だけ抜き出す', () => {
    const r = parseFirebaseConfig(SNIPPET);
    expect(r.ok).toBe(true);
    expect(r.config).toEqual({
      apiKey: 'AIzaSyA1234567890abcdefghijklmnopqrstu',
      authDomain: 'kaimono-12345.firebaseapp.com',
      projectId: 'kaimono-12345',
      storageBucket: 'kaimono-12345.firebasestorage.app',
      messagingSenderId: '123456789012',
      appId: '1:123456789012:web:abcdef1234567890',
    });
  });

  it('JSON でも読める。足りない・形が違うときは言葉で返す', () => {
    expect(parseFirebaseConfig(JSON.stringify(parseFirebaseConfig(SNIPPET).config)).ok).toBe(true);
    expect(parseFirebaseConfig('').ok).toBe(false);
    expect(parseFirebaseConfig(SNIPPET.replace(/appId.*\n/, '')).error).toContain('appId');
    expect(parseFirebaseConfig(SNIPPET.replace('web', 'ios')).ok).toBe(false);
    expect(parseFirebaseConfig(SNIPPET.replace('kaimono-12345"', 'Kaimono 12345"')).ok).toBe(false);
  });

  it('鍵ペアは英数字の長い文字だけ', () => {
    expect(checkVapidKey(` ${VAPID} `)).toEqual({ ok: true, key: VAPID });
    expect(checkVapidKey('short').ok).toBe(false);
    expect(checkVapidKey(VAPID.slice(0, 40) + '/' + VAPID.slice(41)).ok).toBe(false);
  });
});

describe('通知の設定（別キー）', () => {
  const cfg = () => ({ firebase: parseFirebaseConfig(SNIPPET).config, vapidKey: VAPID, token: TOKEN, tokenAt: '2026-12-11T10:00:00.000Z', enabled: true });

  it('書いて読める。番号がなければオンにならない', () => {
    const st = memStorage();
    writePushConfig(st, cfg());
    expect(readPushConfig(st)).toMatchObject({ enabled: true, token: TOKEN, vapidKey: VAPID });
    writePushConfig(st, { ...cfg(), token: '' });
    expect(readPushConfig(st).enabled).toBe(false);
    st.setItem(PUSH_KEY, '{oops');
    expect(readPushConfig(st)).toBeNull();
    writePushConfig(st, null);
    expect(st.getItem(PUSH_KEY)).toBeNull();
  });

  it('同期に添える中身: オンなら番号、やめたら外す印、ためしは test', () => {
    const st = memStorage();
    expect(pushPayload(null)).toBeNull();
    writePushConfig(st, cfg());
    expect(pushPayload(readPushConfig(st))).toEqual({ token: TOKEN, on: true });
    expect(pushPayload(readPushConfig(st), { test: true })).toEqual({ token: TOKEN, on: true, test: true });
    writePushConfig(st, { ...cfg(), token: '', enabled: false, dropToken: TOKEN });
    expect(pushPayload(readPushConfig(st))).toEqual({ token: TOKEN, on: false });
  });

  it('番号の作り直しは1日に1回', () => {
    const c = { enabled: true, tokenAt: '2026-12-11T10:00:00.000Z' };
    expect(needsRefresh(c, Date.parse('2026-12-11T20:00:00Z'))).toBe(false);
    expect(needsRefresh(c, Date.parse('2026-12-12T10:00:00Z'))).toBe(true);
    expect(needsRefresh({ enabled: true }, 0)).toBe(true);
    expect(needsRefresh({ enabled: false, tokenAt: null }, 0)).toBe(false);
  });
});

describe('この端末で使えるか', () => {
  const env = (o = {}) => ({
    navigator: { userAgent: o.ua || 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', standalone: o.standalone ?? true, ...(o.sw === false ? {} : { serviceWorker: {} }) },
    PushManager: o.push === false ? undefined : function PushManager() {},
    Notification: o.push === false ? undefined : function Notification() {},
    matchMedia: () => ({ matches: false }),
  });
  it('iPhone はホーム画面のアプリの中だけ', () => {
    expect(pushSupport(env())).toEqual({ ok: true });
    expect(pushSupport(env({ standalone: false }))).toEqual({ ok: false, reason: 'home' });
    expect(pushSupport(env({ push: false }))).toEqual({ ok: false, reason: 'ios' });
    expect(pushSupport(env({ ua: 'Mozilla/5.0 (Windows NT 10.0)', standalone: false }))).toEqual({ ok: true });
  });
});

describe('マイページの「スマホに通知」', () => {
  it('同期をつないでいなければ、先につなぐよう案内するだけ', () => {
    const html = pushSection(null, { syncOn: false });
    expect(html).toContain('スプレッドシートに保存');
    expect(html).not.toContain('data-form="push"');
  });
  it('ホーム画面から開いていなければ、追加の仕方を出す', () => {
    expect(pushSection(null, { syncOn: true, support: { ok: false, reason: 'home' } })).toContain('ホーム画面に追加');
  });
  it('つなぐ前は貼る欄、つないだあとは ためし・やめる', () => {
    expect(pushSection(null, { syncOn: true })).toContain('data-form="push"');
    const on = pushSection({ enabled: true, token: TOKEN }, { syncOn: true, permission: 'granted' });
    expect(on).toContain('data-action="push-test"');
    expect(on).toContain('data-action="push-stop"');
    expect(pushStatusText({ enabled: true }, { permission: 'denied' })).toContain('設定');
  });
  it('貼った値は画面に戻すとき文字として扱う', () => {
    const html = pushSection({ enabled: false, firebase: { apiKey: '<script>' }, vapidKey: '"><x>' }, { syncOn: true });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><x>');
  });
  it('Apps Script の返事を言葉にする（古い Code.gs は返事が無い）', () => {
    expect(pushResultText('sent')).toContain('送りました');
    expect(pushResultText(undefined)).toContain('デプロイし直して');
  });
});
