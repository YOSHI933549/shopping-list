// スマホへの通知（Firebase Cloud Messaging）。
// 端末の通知用の番号（token）を作るのはこの端末、送るのは本人の Apps Script（毎朝・毎晩、期日を見て送る）。
// Firebase の設定と鍵は、同期の設定と同じく別キーに置き、データの書き出し（JSON）には入れない。

export const PUSH_KEY = 'kaimono-push-v1';
export const FIREBASE_VERSION = '13.5.0';
export const FIREBASE_CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
export const REFRESH_MS = 24 * 3600 * 1000;

const FIELDS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
const NEEDED = ['apiKey', 'projectId', 'messagingSenderId', 'appId'];

/**
 * Firebase の画面に出る「const firebaseConfig = { … };」をそのまま貼ってもらい、要る値だけ抜き出す。
 * JSON でも、JS の書き方（キーに引用符なし・末尾のカンマ）でも読む。式としては動かさない。
 */
export function parseFirebaseConfig(raw) {
  const text = String(raw ?? '');
  if (!text.trim()) return { ok: false, error: 'Firebaseの設定を貼ってください' };
  const config = {};
  for (const f of FIELDS) {
    const m = text.match(new RegExp(`["']?${f}["']?\\s*:\\s*["']([^"'\\n]{1,200})["']`));
    if (m) config[f] = m[1].trim();
  }
  const missing = NEEDED.filter((f) => !config[f]);
  if (missing.length) return { ok: false, error: `設定に ${missing.join('・')} が見つかりません` };
  if (!/^[A-Za-z0-9_-]{20,60}$/.test(config.apiKey)) return { ok: false, error: 'apiKey の形が違います' };
  if (!/^[a-z0-9-]{4,40}$/.test(config.projectId)) return { ok: false, error: 'projectId の形が違います' };
  if (!/^\d{5,20}$/.test(config.messagingSenderId)) return { ok: false, error: 'messagingSenderId の形が違います' };
  if (!/^1:\d{5,20}:web:[0-9a-f]{6,40}$/.test(config.appId)) return { ok: false, error: 'appId がウェブアプリのものではありません' };
  return { ok: true, config };
}

/** 「ウェブプッシュ証明書」の鍵ペア（公開鍵）。base64url の87文字ほど。 */
export function checkVapidKey(raw) {
  const key = String(raw ?? '').trim();
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(key)) return { ok: false, error: 'ウェブプッシュ証明書の鍵（Bで始まる長い英数字）を貼ってください' };
  return { ok: true, key };
}

export function readPushConfig(storage) {
  try {
    const raw = storage?.getItem(PUSH_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (!c || typeof c !== 'object') return null;
    const fb = parseFirebaseConfig(JSON.stringify(c.firebase || {}));
    const vapid = checkVapidKey(c.vapidKey);
    const token = typeof c.token === 'string' && /^[A-Za-z0-9_:-]{20,4096}$/.test(c.token) ? c.token : '';
    return {
      firebase: fb.ok ? fb.config : null,
      vapidKey: vapid.ok ? vapid.key : '',
      token,
      enabled: !!c.enabled && fb.ok && vapid.ok && !!token,
      tokenAt: typeof c.tokenAt === 'string' ? c.tokenAt : null,
      // 外したことを Apps Script に伝えるまで残す番号
      dropToken: typeof c.dropToken === 'string' && /^[A-Za-z0-9_:-]{20,4096}$/.test(c.dropToken) ? c.dropToken : '',
    };
  } catch {
    return null;
  }
}

export function writePushConfig(storage, config) {
  try {
    if (!config) storage.removeItem(PUSH_KEY);
    else storage.setItem(PUSH_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

/** 同期で一緒に送る中身。オンなら番号を、やめたばかりなら外す印を送る。 */
export function pushPayload(cfg, { test = false } = {}) {
  if (cfg?.enabled && cfg.token) return test ? { token: cfg.token, on: true, test: true } : { token: cfg.token, on: true };
  if (cfg?.dropToken) return { token: cfg.dropToken, on: false };
  return null;
}

/** 番号は1日に1回まで作り直して確かめる（Firebase のすすめ）。 */
export function needsRefresh(cfg, now = Date.now()) {
  if (!cfg?.enabled) return false;
  const t = cfg.tokenAt ? Date.parse(cfg.tokenAt) : NaN;
  return Number.isNaN(t) || now - t >= REFRESH_MS;
}

/**
 * この端末で通知を受け取れるか。iPhone ではホーム画面に追加したアプリの中だけ。
 * env は差し替えられる（テスト用）。
 */
export function pushSupport(env = globalThis) {
  const nav = env.navigator || {};
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const standalone = nav.standalone === true || !!env.matchMedia?.('(display-mode: standalone)').matches;
  if (ios && !standalone) return { ok: false, reason: 'home' };
  if (!('serviceWorker' in nav) || !env.PushManager || !env.Notification) return { ok: false, reason: ios ? 'ios' : 'browser' };
  return { ok: true };
}

const SUPPORT_TEXT = {
  home: 'iPhoneでは、ホーム画面に追加したアプリから開いたときだけ通知を受け取れます。Safariの共有ボタン →「ホーム画面に追加」で追加し、そこから開いてください',
  ios: 'このiPhoneでは通知が使えません。iOS 16.4以上に更新してください',
  browser: 'このブラウザでは通知が使えません',
};
export function supportText(reason) {
  return SUPPORT_TEXT[reason] || SUPPORT_TEXT.browser;
}

const RESULT_TEXT = {
  sent: 'ためしの通知を送りました。数秒で届きます',
  setup: 'Apps Script に FCM_SERVICE_ACCOUNT がまだありません。README の手順を確かめてください',
  auth: 'Apps Script が Firebase に入れませんでした。サービスアカウントの鍵を確かめてください',
  error: 'ためしの通知を送れませんでした。Apps Script を新しいバージョンでデプロイし直したか確かめてください',
};
/** 同期の返事の push の値を言葉にする。Apps Script が古いと返事に push が無い。 */
export function pushResultText(code) {
  return RESULT_TEXT[code] || 'Apps Script から通知の返事がありませんでした。新しい Code.gs を貼って、新しいバージョンでデプロイし直してください';
}
