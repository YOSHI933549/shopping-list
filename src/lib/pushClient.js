// ブラウザの中だけで動く部分（通知の許可・service worker・Firebase の読み込み）。
// Firebase の部品は、通知を使うときだけ Google の配布元（gstatic）から読み込む。ふだんの起動は重くしない。
import { FIREBASE_CDN } from './push.js';

const APP_NAME = 'kaimono-push';

async function firebaseParts() {
  const appUrl = `${FIREBASE_CDN}/firebase-app.js`;
  const msgUrl = `${FIREBASE_CDN}/firebase-messaging.js`;
  const [app, messaging] = await Promise.all([import(/* @vite-ignore */ appUrl), import(/* @vite-ignore */ msgUrl)]);
  return { ...app, ...messaging };
}

async function messagingFor(firebase) {
  const fb = await firebaseParts();
  if (!(await fb.isSupported())) throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
  let app = fb.getApps().find((a) => a.name === APP_NAME);
  if (app && app.options.projectId !== firebase.projectId) {
    await fb.deleteApp(app);
    app = null;
  }
  if (!app) app = fb.initializeApp(firebase, APP_NAME);
  return { fb, messaging: fb.getMessaging(app) };
}

export async function registerWorker() {
  const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
  await navigator.serviceWorker.ready;
  return reg;
}

/** 通知用の番号を作る（すでに許可されていること）。 */
export async function fetchToken(firebase, vapidKey) {
  const reg = await registerWorker();
  const { fb, messaging } = await messagingFor(firebase);
  const token = await fb.getToken(messaging, { vapidKey, serviceWorkerRegistration: reg });
  if (!token) throw Object.assign(new Error('no token'), { code: 'no-token' });
  return token;
}

/**
 * ボタンから呼ぶ。iPhone では許可の確認をボタンを押した流れの中で出す決まりなので、
 * ほかの待ちより先に requestPermission を呼ぶ。
 */
export async function enablePush(firebase, vapidKey) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, error: 'denied' };
  try {
    return { ok: true, token: await fetchToken(firebase, vapidKey) };
  } catch (e) {
    return { ok: false, error: 'firebase', detail: String(e?.code || e?.name || 'error').slice(0, 80) };
  }
}

/** 番号を Firebase から外す。失敗しても、こちらの印は消す。 */
export async function disablePush(firebase) {
  try {
    const { fb, messaging } = await messagingFor(firebase);
    await fb.deleteToken(messaging);
  } catch { /* 電波がないときなど。Apps Script 側からも外すので気にしない */ }
}

export function permissionNow() {
  return globalThis.Notification ? globalThis.Notification.permission : 'default';
}
