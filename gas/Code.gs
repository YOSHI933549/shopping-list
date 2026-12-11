/** @OnlyCurrentDoc */
/**
 * 買い物リストアプリ → スプレッドシート の受け口（Google Apps Script）。
 *
 * このファイルの中身を、スプレッドシートの「拡張機能 → Apps Script」に貼って使います。
 * 合言葉はここに書かず、Apps Script の「プロジェクトの設定 → スクリプト プロパティ」に
 * SYNC_KEY という名前で入れます（アプリのマイページで作った合言葉）。
 *
 * 守り方:
 * - 1行目の @OnlyCurrentDoc で、このスプレッドシート以外には触れない権限にしています。
 * - 合言葉（43文字の乱数）が合わない送信は、シートに触れずに断ります。
 * - GET では何も返しません（中身を読み出す口はありません）。
 * - 1回に受け付ける量と1マスの文字数に上限があります。
 * - 「=」「+」「-」「@」で始まる文字は、式として動かないよう先頭に ' を付けます。
 * - 古い送信（savedAt が前回より前）は書き込みません。
 *
 * カレンダー（使うときだけ）:
 * - エディタで setupCalendar を1回実行すると、Googleカレンダーに「やること」カレンダーを作り、
 *   以後の同期のたびに、期日のある未完了のやることを終日の予定として入れます（前日の朝9時に通知）。
 * - 触るのは自分で作った「やること」カレンダーの、アプリが入れた予定だけです（印 todoId で見分けます）。
 * - 済んだ・消した・期日を外したやることの予定は消し、名前や期日が変われば直します。
 * - やめるときは stopCalendar を実行します（カレンダーと予定は残るので、要らなければカレンダー側で消します）。
 * - カレンダーで失敗しても、シートへの保存は成功のままにします。
 *
 * スマホへの通知（使うときだけ。Firebase Cloud Messaging で送ります）:
 * - Firebase のサービスアカウントの鍵（JSON）を、スクリプト プロパティに FCM_SERVICE_ACCOUNT として入れ、
 *   エディタで setupPush を1回実行すると、毎朝7時ごろと毎晩20時ごろに期日を確かめて送るようになります。
 *   朝: 今日が期日のもの・期日を過ぎたもの。夜: 明日が期日のもの。該当がなければ送りません。
 * - 送り先（端末の通知用の番号）は、アプリが同期のときに一緒に送り、PUSH_TOKENS に5台分まで残します。
 * - sendTestPush で、つないだ端末へためしに1通送れます。やめるときは stopPush を実行します。
 * - 鍵はここに書きません。送る先は Google の oauth2 と fcm の入り口だけです。
 */

var MAX_BODY = 2000000;
var MAX_ROWS = 3000;
var MAX_CELL = 2000;

var CALENDAR_NAME = 'やること';
var CALENDAR_REMIND_MIN = 15 * 60; // 終日の予定は0時始まりなので、15時間前 = 前日の朝9時
var CALENDAR_MAX = 300;
var CALENDAR_TAG = 'todoId';

var SHEETS = [
  {
    field: 'todos',
    name: 'やること',
    head: ['id', '内容', '区分', '期日', '状態', '済んだ日', 'メモ', '追加日時'],
    keys: ['id', 'text', 'bucket', 'due', 'status', 'doneDate', 'memo', 'addedAt'],
  },
  {
    field: 'memos',
    name: 'メモ',
    head: ['id', '日付', '内容', '状態', '書いた日時'],
    keys: ['id', 'date', 'text', 'status', 'at'],
  },
  {
    field: 'items',
    name: '買い物',
    head: ['id', '品名', 'お店', 'メモ', '値段', '追加日時'],
    keys: ['id', 'name', 'store', 'memo', 'price', 'addedAt'],
  },
];

function doGet() {
  return ContentService.createTextOutput('買い物リストアプリの同期用です。').setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var out;
  try {
    out = handle_(e && e.postData ? e.postData.contents : '');
  } catch (err) {
    out = { ok: false, error: 'server' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(text) {
  if (typeof text !== 'string' || !text || text.length > MAX_BODY) return { ok: false, error: 'size' };
  var body;
  try {
    body = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: 'json' };
  }
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('SYNC_KEY');
  if (!key || key.length < 32) return { ok: false, error: 'setup' };
  if (!body || typeof body.key !== 'string' || !sameText_(body.key, key)) return { ok: false, error: 'key' };
  if (body.v !== 1 || typeof body.savedAt !== 'string') return { ok: false, error: 'shape' };
  for (var i = 0; i < SHEETS.length; i++) {
    var list = body[SHEETS[i].field];
    if (!Array.isArray(list) || list.length > MAX_ROWS) return { ok: false, error: 'shape' };
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'busy' };
  try {
    var pushToken = savePushToken_(props, body.push, body.savedAt);
    var last = props.getProperty('LAST_SAVED_AT');
    if (last && body.savedAt < last) return withPushTest_({ ok: true, skipped: true }, body.push, pushToken);
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var counts = {};
    for (var j = 0; j < SHEETS.length; j++) {
      var spec = SHEETS[j];
      var rows = body[spec.field].map(function (r) { return toRow_(r, spec.keys); });
      writeSheet_(book, spec.name, spec.head, rows);
      counts[spec.field] = rows.length;
    }
    writeSheet_(book, '同期', ['項目', '値'], [
      ['最終同期', cell_(body.savedAt)],
      ['やること', String(counts.todos)],
      ['メモ', String(counts.memos)],
      ['買い物', String(counts.items)],
      ['説明', 'このシートはアプリが丸ごと書き直します。ここで直してもアプリには戻りません。'],
    ]);
    props.setProperty('LAST_SAVED_AT', body.savedAt);
    var cal = syncCalendar_(body.todos);
    return withPushTest_(cal ? { ok: true, calendar: cal } : { ok: true }, body.push, pushToken);
  } finally {
    lock.releaseLock();
  }
}

/** 長さが違えば false。同じ長さなら全部の文字を見てから答える。 */
function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cell_(v) {
  if (v === null || v === undefined) return '';
  var s = typeof v === 'number' && isFinite(v) ? String(v) : (typeof v === 'string' ? v : '');
  if (s.length > MAX_CELL) s = s.slice(0, MAX_CELL);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function toRow_(r, keys) {
  var obj = r && typeof r === 'object' ? r : {};
  return keys.map(function (k) { return cell_(obj[k]); });
}

function writeSheet_(book, name, head, rows) {
  var sheet = book.getSheetByName(name) || book.insertSheet(name);
  sheet.clearContents();
  var all = [head].concat(rows);
  var range = sheet.getRange(1, 1, all.length, head.length);
  range.setNumberFormat('@');
  range.setValues(all);
  sheet.setFrozenRows(1);
}

// ---- カレンダー ----

/** エディタで1回実行する。カレンダーの許可を求められたら、自分のアカウントで許可する。 */
function setupCalendar() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CALENDAR_ID');
  var cal = id ? CalendarApp.getCalendarById(id) : null;
  // 新しく作ったカレンダーは UTC になることがあるので、いつものカレンダーと同じ時間帯にそろえる（通知の時刻がずれないように）
  var tz = CalendarApp.getDefaultCalendar().getTimeZone();
  if (!cal) {
    cal = CalendarApp.createCalendar(CALENDAR_NAME, { summary: '買い物リストアプリのやること（期日のあるもの）。アプリが自動で書き直します。', timeZone: tz });
    props.setProperty('CALENDAR_ID', cal.getId());
  }
  if (tz && cal.getTimeZone() !== tz) cal.setTimeZone(tz);
  return '「' + cal.getName() + '」カレンダーにつなぎました。次にアプリで何か変えると、期日のあるやることが入ります。';
}

/** カレンダーへの書き込みをやめる。カレンダーと予定はそのまま残る。 */
function stopCalendar() {
  PropertiesService.getScriptProperties().deleteProperty('CALENDAR_ID');
  return 'カレンダーへの書き込みをやめました。';
}

/** やることの期日を予定にそろえる。使っていなければ null、それ以外は 'ok' / 'missing' / 'error'。 */
function syncCalendar_(todos) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CALENDAR_ID');
  if (!id) return null;
  try {
    var cal = CalendarApp.getCalendarById(id);
    if (!cal) return 'missing';
    var tz = Session.getScriptTimeZone();
    var want = {};
    var count = 0;
    for (var i = 0; i < todos.length && count < CALENDAR_MAX; i++) {
      var t = todos[i];
      if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || want[t.id]) continue;
      if (t.status === '済み' || typeof t.due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.due)) continue;
      var title = typeof t.text === 'string' ? t.text.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (!title) continue;
      want[t.id] = { due: t.due, title: title, memo: typeof t.memo === 'string' ? t.memo.slice(0, MAX_CELL) : '' };
      count++;
    }
    var events = cal.getEvents(new Date(2000, 0, 1), new Date(2100, 0, 1));
    var seen = {};
    for (var j = 0; j < events.length; j++) {
      var ev = events[j];
      var tid = ev.getTag(CALENDAR_TAG);
      if (!tid) continue; // 自分で足した予定には触れない
      var w = want[tid];
      if (!w || seen[tid]) { ev.deleteEvent(); continue; }
      seen[tid] = true;
      if (ev.getTitle() !== w.title) ev.setTitle(w.title);
      if (ev.getDescription() !== describe_(w)) ev.setDescription(describe_(w));
      var day = ev.isAllDayEvent() ? Utilities.formatDate(ev.getAllDayStartDate(), tz, 'yyyy-MM-dd') : '';
      if (day !== w.due) ev.setAllDayDate(toDate_(w.due));
    }
    for (var k in want) {
      if (!Object.prototype.hasOwnProperty.call(want, k) || seen[k]) continue;
      var made = cal.createAllDayEvent(want[k].title, toDate_(want[k].due), { description: describe_(want[k]) });
      made.setTag(CALENDAR_TAG, k);
      made.removeAllReminders();
      made.addPopupReminder(CALENDAR_REMIND_MIN);
    }
    return 'ok';
  } catch (err) {
    return 'error';
  }
}

function describe_(w) {
  return '買い物リストアプリのやること（期日 ' + w.due + '）' + (w.memo ? '\n' + w.memo : '');
}

function toDate_(ymd) {
  var p = ymd.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

// ---- スマホへの通知（Firebase Cloud Messaging） ----

var PUSH_TZ = 'Asia/Tokyo';
var PUSH_HOURS = [7, 20];
var PUSH_HANDLER = 'pushDue';
var PUSH_MAX_TOKENS = 5;
var PUSH_MAX_NAMES = 3;
var PUSH_TOKEN_RE = /^[A-Za-z0-9_:\-]{20,4096}$/;

/** エディタで「実行」したときは戻り値が出ないので、実行ログにも書く。 */
function say_(msg) {
  if (typeof console !== 'undefined' && console.log) console.log(msg);
  return msg;
}

/** エディタで1回実行する。鍵を確かめ、毎朝・毎晩の時刻に pushDue が動くようにする。 */
function setupPush() {
  var sa = serviceAccount_();
  if (!sa) return say_('スクリプト プロパティに FCM_SERVICE_ACCOUNT（サービスアカウントの鍵のJSON）を入れてください。');
  removePushTriggers_();
  for (var i = 0; i < PUSH_HOURS.length; i++) {
    ScriptApp.newTrigger(PUSH_HANDLER).timeBased().atHour(PUSH_HOURS[i]).everyDays(1).inTimezone(PUSH_TZ).create();
  }
  return say_('毎日 ' + PUSH_HOURS.join('時ごろと ') + '時ごろに、期日を確かめて通知します（Firebase: ' + sa.project_id + '）。');
}

/** 時刻で送るのをやめる。端末の登録と鍵は残すので、setupPush でまた始められる。 */
function stopPush() {
  removePushTriggers_();
  return say_('時刻での通知をやめました。');
}

/** つないだ端末へ、ためしに1通送る。 */
function sendTestPush() {
  var tokens = pushTokens_(PropertiesService.getScriptProperties());
  if (!tokens.length) return say_('まだ端末がつながっていません。アプリのマイページで通知をオンにし、ウェブアプリを新しいバージョンでデプロイしたか確かめてください。');
  var r = sendPushAll_({ title: '通知のテスト', body: 'アプリからの通知が届きました。' });
  return say_('送った: ' + r.sent + ' 台、失敗: ' + r.failed + ' 台' + (r.error ? '（' + r.error + '）' : ''));
}

/** 時刻の仕掛けから呼ばれる。 */
function pushDue() {
  var now = new Date();
  var hour = Number(Utilities.formatDate(now, PUSH_TZ, 'H'));
  var today = Utilities.formatDate(now, PUSH_TZ, 'yyyy-MM-dd');
  var tomorrow = Utilities.formatDate(new Date(now.getTime() + 24 * 3600 * 1000), PUSH_TZ, 'yyyy-MM-dd');
  var msg = dueMessage_(readTodoRows_(), today, tomorrow, hour < 12 ? 'morning' : 'evening');
  if (!msg) return 'none';
  return sendPushAll_(msg);
}

/** シート「やること」から、未完了で期日のあるものを読む。 */
function readTodoRows_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('やること');
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var due = r[3] instanceof Date ? Utilities.formatDate(r[3], PUSH_TZ, 'yyyy-MM-dd') : String(r[3] || '');
    out.push({ text: String(r[1] || ''), due: due, status: String(r[4] || '') });
  }
  return out;
}

/** 送る文を作る。朝は今日まで（過ぎたものも）、夜は明日の分。なければ null。 */
function dueMessage_(todos, today, tomorrow, when) {
  var todayList = [];
  var lateList = [];
  var tomorrowList = [];
  for (var i = 0; i < todos.length; i++) {
    var t = todos[i];
    if (!t || t.status === '済み' || !/^\d{4}-\d{2}-\d{2}$/.test(t.due)) continue;
    var name = String(t.text || '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    if (t.due === today) todayList.push(name);
    else if (t.due < today) lateList.push(name);
    else if (t.due === tomorrow) tomorrowList.push(name);
  }
  if (when === 'evening') {
    if (!tomorrowList.length) return null;
    return { title: '明日が期日のやること ' + tomorrowList.length + '件', body: names_(tomorrowList) };
  }
  if (!todayList.length && !lateList.length) return null;
  var parts = [];
  if (todayList.length) parts.push(names_(todayList));
  if (lateList.length) parts.push('期日を過ぎたもの: ' + names_(lateList));
  var title = todayList.length ? '今日が期日のやること ' + todayList.length + '件' : '期日を過ぎたやること ' + lateList.length + '件';
  return { title: title, body: parts.join('\n') };
}

function names_(list) {
  var shown = list.slice(0, PUSH_MAX_NAMES).join('、');
  return list.length > PUSH_MAX_NAMES ? shown + ' ほか' + (list.length - PUSH_MAX_NAMES) + '件' : shown;
}

function pushTokens_(props) {
  try {
    var list = JSON.parse(props.getProperty('PUSH_TOKENS') || '[]');
    return Array.isArray(list) ? list.filter(function (x) { return x && typeof x.t === 'string' && PUSH_TOKEN_RE.test(x.t); }) : [];
  } catch (err) {
    return [];
  }
}

/** アプリから届いた端末の番号を覚える（on: false なら外す）。覚えた番号を返す。 */
function savePushToken_(props, push, at) {
  if (!push || typeof push !== 'object' || typeof push.token !== 'string' || !PUSH_TOKEN_RE.test(push.token)) return null;
  var list = pushTokens_(props).filter(function (x) { return x.t !== push.token; });
  if (push.on === false) {
    props.setProperty('PUSH_TOKENS', JSON.stringify(list));
    return null;
  }
  list.unshift({ t: push.token, at: typeof at === 'string' ? at.slice(0, 40) : '' });
  props.setProperty('PUSH_TOKENS', JSON.stringify(list.slice(0, PUSH_MAX_TOKENS)));
  return push.token;
}

/** アプリが「ためしに送る」を頼んだときだけ、その端末へ1通送る。 */
function withPushTest_(out, push, token) {
  if (!push || push.test !== true || !token) return out;
  try {
    var r = sendPush_([token], { title: '通知のテスト', body: 'アプリからの通知が届きました。' });
    out.push = r.error ? r.error : (r.sent ? 'sent' : 'error');
  } catch (err) {
    out.push = 'error';
  }
  return out;
}

function sendPushAll_(msg) {
  return sendPush_(pushTokens_(PropertiesService.getScriptProperties()).map(function (x) { return x.t; }), msg);
}

/** FCM HTTP v1 で送る。もう使えない番号（UNREGISTERED）は外す。 */
function sendPush_(tokens, msg) {
  var result = { sent: 0, failed: 0, error: null };
  if (!tokens.length) return result;
  var sa = serviceAccount_();
  if (!sa) { result.error = 'setup'; return result; }
  var access = accessToken_(sa);
  if (!access) { result.error = 'auth'; return result; }
  var url = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send';
  var gone = {};
  for (var i = 0; i < tokens.length; i++) {
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + access },
      muteHttpExceptions: true,
      payload: JSON.stringify({ message: {
        token: tokens[i],
        webpush: {
          headers: { Urgency: 'high', TTL: '43200' },
          notification: { title: msg.title, body: msg.body, tag: 'kaimono-due' },
        },
      } }),
    });
    var code = res.getResponseCode();
    if (code === 200) { result.sent++; continue; }
    result.failed++;
    if (code === 404 || /UNREGISTERED/.test(res.getContentText())) gone[tokens[i]] = true;
  }
  var props = PropertiesService.getScriptProperties();
  var left = pushTokens_(props).filter(function (x) { return !gone[x.t]; });
  if (Object.keys(gone).length) props.setProperty('PUSH_TOKENS', JSON.stringify(left));
  return result;
}

function serviceAccount_() {
  try {
    var sa = JSON.parse(PropertiesService.getScriptProperties().getProperty('FCM_SERVICE_ACCOUNT') || 'null');
    if (!sa || typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string' || typeof sa.project_id !== 'string') return null;
    if (!/^[a-z0-9-]{4,40}$/.test(sa.project_id)) return null;
    return sa;
  } catch (err) {
    return null;
  }
}

/** サービスアカウントの鍵で1時間の通行証を作る（50分ためておく）。 */
function accessToken_(sa) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('FCM_ACCESS');
  if (hit) return hit;
  var now = Math.floor(Date.now() / 1000);
  var head = b64url_(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  var claim = b64url_(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head + '.' + claim, sa.private_key)).replace(/=+$/, '');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig },
  });
  if (res.getResponseCode() !== 200) return null;
  var token = JSON.parse(res.getContentText()).access_token;
  if (typeof token !== 'string' || !token) return null;
  cache.put('FCM_ACCESS', token, 3000);
  return token;
}

function b64url_(text) {
  return Utilities.base64EncodeWebSafe(text, Utilities.Charset.UTF_8).replace(/=+$/, '');
}

function removePushTriggers_() {
  var all = ScriptApp.getProjectTriggers();
  for (var i = 0; i < all.length; i++) {
    if (all[i].getHandlerFunction() === PUSH_HANDLER) ScriptApp.deleteTrigger(all[i]);
  }
}
