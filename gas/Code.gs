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
    var last = props.getProperty('LAST_SAVED_AT');
    if (last && body.savedAt < last) return { ok: true, skipped: true };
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
    return cal ? { ok: true, calendar: cal } : { ok: true };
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
