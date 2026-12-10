import { esc } from './util.js';
import { syncErrorText } from '../lib/sheetSync.js';

function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function syncStatusText(cfg) {
  if (!cfg || !cfg.enabled) return 'まだつないでいません';
  if (cfg.lastError) return `送れていません：${syncErrorText(cfg.lastError)}`;
  if (cfg.dirty) return cfg.lastOkAt ? `まだ送っていない変更があります（前回 ${when(cfg.lastOkAt)}）` : 'これから送ります';
  return cfg.lastOkAt ? `${when(cfg.lastOkAt)} に送りました` : 'これから送ります';
}

/** マイページの「スプレッドシートに保存」。 */
export function syncSection(cfg, ui) {
  const status = `<p class="sync-status${cfg?.lastError ? ' bad' : ''}" data-testid="sync-status">${esc(syncStatusText(cfg))}</p>`;
  if (cfg?.enabled) {
    return `<section class="sec" id="sync-sec" data-testid="sync-sec"><h2>スプレッドシートに保存<small>つないでいます</small></h2>${status}
<p class="note">やること・メモ・買い物リストを、変更のたびに自分のスプレッドシートへ送ります。電波がないときは、つながったときにまとめて送ります。シートで直してもアプリには戻りません。</p>
<div class="btnrow"><button type="button" class="btn" data-action="sync-now">今すぐ送る</button><button type="button" class="btn" data-action="sync-stop">つなぐのをやめる</button></div></section>`;
  }
  const key = ui.syncKeyDraft || '';
  return `<section class="sec" id="sync-sec" data-testid="sync-sec"><h2>スプレッドシートに保存<small>自分のGoogleドライブへ</small></h2>${status}
<p class="note">やること・メモ・買い物リストを、自分のGoogleスプレッドシートにも保存できます。つなぎ方は README の「スプレッドシートに保存」にあります。</p>
<ol class="steps">
<li>「合言葉を作る」を押して、出た合言葉をコピーする。</li>
<li>Apps Script のスクリプト プロパティに <b>SYNC_KEY</b> として貼る。</li>
<li>ウェブアプリとしてデプロイし、出たURL（…/exec）を下に貼る。</li>
</ol>
<div class="btnrow" style="margin-top:0"><button type="button" class="btn" data-action="sync-make-key">合言葉を作る</button>${key ? '<button type="button" class="btn" data-action="sync-copy-key">合言葉をコピー</button>' : ''}</div>
<form class="form" data-form="sync" style="margin-top:8px">
<input class="field" id="sync-key" name="key" autocomplete="off" spellcheck="false" placeholder="合言葉" value="${esc(key)}" aria-label="合言葉">
<input class="field" id="sync-url" name="url" type="url" autocomplete="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" aria-label="ウェブアプリのURL">
<div class="btnrow" style="margin-top:0"><button class="btn red" type="submit">保存してためす</button></div></form>
<p class="note">Apps Script の画面は、パソコンのブラウザで開きます（スマホのスプレッドシートアプリにはメニューがありません）。合言葉はこの端末とApps Scriptだけに置きます。忘れたときは、Apps Script の「プロジェクトの設定」のスクリプト プロパティで見られます。データの書き出し（JSON）には入りません。</p></section>`;
}
