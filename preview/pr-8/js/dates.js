// 日期工具：一律使用裝置的當地時區

export const WD = ['日', '一', '二', '三', '四', '五', '六'];
export const pad = (n) => String(n).padStart(2, '0');

export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d, n) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());
export const addMinutes = (d, n) => new Date(d.getTime() + n * 60000);
export const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
// 一週從星期幾開始：0＝星期日、1＝星期一（設定頁可改，存在這台裝置）
let weekStart = 0;
try { weekStart = localStorage.getItem('leafcal.weekStart') === '1' ? 1 : 0; } catch { /* ignore */ }
export const getWeekStart = () => weekStart;
export function setWeekStart(n) {
  weekStart = n === 1 ? 1 : 0;
  try { localStorage.setItem('leafcal.weekStart', String(weekStart)); } catch { /* ignore */ }
}
export const startOfWeek = (d) => addDays(startOfDay(d), -((d.getDay() - weekStart + 7) % 7));
/** 依一週開始日排好的星期索引，例如 [1,2,3,4,5,6,0] */
export const weekOrder = () => Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
export const daysInMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

export const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dayDiff = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 864e5);

export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

// 'YYYY-MM-DD' + 'HH:MM' → Date（當地時間）
export function combine(dateStr, timeStr) {
  const d = parseYmd(dateStr);
  const m = /^(\d{1,2}):(\d{2})/.exec(timeStr || '');
  if (isNaN(d) || !m) return new Date(NaN);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

// Date → 含時區位移的 RFC3339，例如 2026-12-02T10:00:00+08:00
export function toRFC3339(d) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${ymd(d)}T${hm(d)}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
export const mdw = (d) => `${md(d)}（${WD[d.getDay()]}）`;

export function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';
  } catch {
    return 'Asia/Taipei';
  }
}

// 行程「顯示在哪幾天」：第一天與最後一天（都是當天 00:00）
export const firstDayOf = (ev) => startOfDay(ev.start);
export function lastDayOf(ev) {
  const first = startOfDay(ev.start);
  let last;
  if (ev.allDay) {
    last = addDays(startOfDay(ev.end), -1); // Google 的全天結束日是「隔天」
  } else {
    const ed = startOfDay(ev.end);
    // 結束剛好在午夜 → 算前一天
    last = ev.end > ev.start && ev.end.getTime() === ed.getTime() ? addDays(ed, -1) : ed;
  }
  return last < first ? first : last;
}
export const isMultiDay = (ev) => ev.allDay || dayDiff(firstDayOf(ev), lastDayOf(ev)) > 0;

export function relTime(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return '剛剛';
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} 天前`;
  return mdw(new Date(t));
}
