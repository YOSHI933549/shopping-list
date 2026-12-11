// やることのカレンダー表示（月）。純粋な計算だけ。日付は端末の日付（YYYY-MM-DD）。
import { ymd, daysUntil } from './notes.js';

const WD = '日月火水木金土';
const isYmd = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00`));
const isYm = (v) => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);

function parse(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 「2026-12-11」→「2026-12」 */
export function ymOf(date) {
  return isYmd(date) ? date.slice(0, 7) : ymd().slice(0, 7);
}

/** 月を n か月ずらす。「2026-12」と1 →「2027-01」 */
export function addMonths(ym, n) {
  const base = isYm(ym) ? ym : ymOf(ymd());
  const [y, m] = base.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return ymd(d).slice(0, 7);
}

/** 「12/11(金)」 */
export function dayLabel(date) {
  if (!isYmd(date)) return '';
  const d = parse(date);
  return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`;
}

/** その日が期日の、まだ済んでいないやること（書いた順）。 */
export function todosOn(state, date) {
  return (state.todos || []).filter((t) => !t.doneAt && t.due === date)
    .sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
}

/**
 * 月の表。日曜はじまり。前後の空きは null。
 * 各日: { date, day, count, late, today, selected }
 */
export function monthGrid(state, ym, selected, now = new Date()) {
  const month = isYm(ym) ? ym : ymOf(ymd(now));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const last = new Date(y, m, 0).getDate();
  const today = ymd(now);
  const open = (state.todos || []).filter((t) => !t.doneAt && t.due && t.due.startsWith(month + '-'));
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let day = 1; day <= last; day++) {
    const date = ymd(new Date(y, m - 1, day));
    const its = open.filter((t) => t.due === date);
    cells.push({
      date,
      day,
      count: its.length,
      late: its.length > 0 && daysUntil(date, now) < 0,
      today: date === today,
      selected: date === selected,
    });
  }
  while (cells.length % 7) cells.push(null);
  return { ym: month, label: `${y}年${m}月`, cells };
}
