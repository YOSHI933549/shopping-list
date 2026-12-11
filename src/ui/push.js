import { esc } from './util.js';
import { supportText } from '../lib/push.js';

/** 通知の今の様子を一行で。 */
export function pushStatusText(cfg, { permission = 'default', support = { ok: true } } = {}) {
  if (!cfg?.enabled) return 'この端末では、まだ受け取っていません';
  if (permission === 'denied') return '通知が止められています。iPhoneの「設定 → 通知 → 買い物リスト」で許可してください';
  if (!support.ok) return supportText(support.reason);
  return 'この端末で受け取ります（毎朝7時ごろ・毎晩20時ごろ）';
}

/** マイページの「スマホに通知」。 */
export function pushSection(cfg, { syncOn = false, support = { ok: true }, permission = 'default', busy = false } = {}) {
  const bad = cfg?.enabled && (permission === 'denied' || !support.ok);
  const status = `<p class="sync-status${bad ? ' bad' : ''}" data-testid="push-status">${esc(pushStatusText(cfg, { permission, support }))}</p>`;
  const head = '<h2>スマホに通知<small>期日のあるやること</small></h2>';
  const what = '<p class="note">朝7時ごろに「今日が期日のもの・過ぎたもの」、夜20時ごろに「明日が期日のもの」を知らせます。該当がない日は届きません。</p>';
  if (cfg?.enabled) {
    return `<section class="sec" id="push-sec" data-testid="push-sec">${head}${status}${what}
<div class="btnrow"><button type="button" class="btn" data-action="push-test"${busy ? ' disabled' : ''}>ためしに送る</button><button type="button" class="btn" data-action="push-stop"${busy ? ' disabled' : ''}>通知をやめる</button></div></section>`;
  }
  if (!syncOn) {
    return `<section class="sec" id="push-sec" data-testid="push-sec">${head}${what}
<p class="note">通知は、あなたのスプレッドシートの Apps Script から送ります。先に上の「スプレッドシートに保存」をつないでください。</p></section>`;
  }
  if (!support.ok) {
    return `<section class="sec" id="push-sec" data-testid="push-sec">${head}${what}
<p class="sync-status bad" data-testid="push-status">${esc(supportText(support.reason))}</p></section>`;
  }
  const fb = cfg?.firebase ? `const firebaseConfig = ${JSON.stringify(cfg.firebase, null, 2)};` : '';
  return `<section class="sec" id="push-sec" data-testid="push-sec">${head}${status}${what}
<p class="note">つなぎ方は README の「スマホに通知」にあります（Firebase の登録はパソコンで）。</p>
<ol class="steps">
<li>Firebase の「プロジェクトの設定」の「マイアプリ」にある <b>firebaseConfig</b> を、まるごとコピーして下に貼る。</li>
<li>「Cloud Messaging」の「ウェブプッシュ証明書」の<b>鍵ペア</b>を下に貼る。</li>
<li>「通知をオンにする」を押し、出てきた確認で「許可」を選ぶ。</li>
</ol>
<form class="form" data-form="push" style="margin-top:8px">
<textarea class="field" id="push-firebase" name="firebase" autocomplete="off" spellcheck="false" placeholder="const firebaseConfig = { apiKey: …, projectId: …, … };" aria-label="Firebaseの設定">${esc(fb)}</textarea>
<input class="field" id="push-vapid" name="vapid" autocomplete="off" spellcheck="false" placeholder="ウェブプッシュ証明書の鍵ペア（Bで始まる）" value="${esc(cfg?.vapidKey || '')}" aria-label="ウェブプッシュ証明書の鍵ペア">
<div class="btnrow" style="margin-top:0"><button class="btn red" type="submit"${busy ? ' disabled' : ''}>通知をオンにする</button></div></form>
<p class="note">ここに貼る値は、この端末の中だけに置きます。データの書き出し（JSON）には入りません。</p></section>`;
}
