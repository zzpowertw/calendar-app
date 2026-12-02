// 示範模式：不用登入，資料只存在記憶體裡（重新整理就會還原）
import { addDays, startOfDay, ymd, toRFC3339 } from './dates.js';

const cals = [
  { id: 'demo-primary', summary: '葉董的行事曆', backgroundColor: '#4285F4', primary: true, accessRole: 'owner', selected: true },
  { id: 'demo-family', summary: '家人', backgroundColor: '#E67C73', accessRole: 'owner', selected: true },
];
let events = null;
let seq = 1;
const clone = (o) => JSON.parse(JSON.stringify(o));

function seed() {
  const t = startOfDay(new Date());
  const at = (dd, h, m = 0) => { const d = addDays(t, dd); d.setHours(h, m, 0, 0); return { dateTime: toRFC3339(d) }; };
  const day = (dd) => ({ date: ymd(addDays(t, dd)) });
  const mk = (calId, summary, start, end, colorId, extra = {}) => ({
    id: 'demo' + seq++, calId, summary, start, end, colorId, status: 'confirmed',
    updated: new Date(Date.now() - seq * 5400e3).toISOString(), ...extra,
  });
  events = [
    mk('demo-primary', '專案進度會議', at(0, 10), at(0, 11), '9', { location: '台北辦公室 3F' }),
    mk('demo-primary', '結構計算書送審', at(0, 14), at(0, 15), '6', { description: '記得帶大小章' }),
    mk('demo-family', '接小孩', at(0, 17, 30), at(0, 18), '4'),
    mk('demo-primary', '健身', at(2, 19), at(2, 20), '10'),
    mk('demo-family', '家庭聚餐', at(4, 18), at(4, 20), '4', { location: '鼎泰豐' }),
    mk('demo-primary', '台中出差', day(5), day(7), '9'),
    mk('demo-primary', '業主簡報', at(7, 15), at(7, 16, 30), '9'),
    mk('demo-primary', '公會講習', at(9, 9), at(9, 12), '3'),
    mk('demo-family', '南部旅行', day(11), day(15), '7'),
    mk('demo-primary', '郊山健行', day(-3), day(-2), '10'),
    mk('demo-primary', '尾牙', at(16, 18), at(16, 21), '6'),
    mk('demo-primary', '週會', at(1, 9, 30), at(1, 10, 30), '9'),
    mk('demo-primary', '牙醫回診', at(1, 10), at(1, 11), '4', { extendedProperties: { shared: { leafcalPin: '1', lc_demo1: JSON.stringify({ n: '小安', t: '記得帶健保卡喔！' }) } } }),
    mk('demo-primary', '和客戶吃飯', at(3, 12), at(3, 13, 30), null),
    mk('demo-family', '🎂', day(8), day(9), null, { transparency: 'transparent', extendedProperties: { shared: { leafcalSticker: '🎂' } } }),
    mk('demo-family', '❤️', day(0), day(1), null, { transparency: 'transparent', extendedProperties: { shared: { leafcalSticker: '❤️' } } }),
    mk('demo-family', '週末採買', { date: '2000-01-01' }, { date: '2000-01-02' }, null, { transparency: 'transparent', description: '☐ 牛奶\n☑ 雞蛋\n☐ 衛生紙', extendedProperties: { shared: { leafcalMemo: '1' } } }),
    mk('demo-primary', '想去的餐廳', { date: '2000-01-01' }, { date: '2000-01-02' }, null, { transparency: 'transparent', description: '朋友推薦的那間拉麵\n☐ 鼎泰豐信義店\n☐ 一蘭拉麵', extendedProperties: { shared: { leafcalMemo: '1' } } }),
  ];
}

function stripNulls(o) {
  if (!o || typeof o !== 'object') return o;
  const r = {};
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined) r[k] = v;
  return r;
}

export async function listCalendars() {
  return clone(cals);
}
// 示範用的幾個節日
function demoHolidays() {
  const y = new Date().getFullYear();
  const h = (m, d, summary, off = true) => ({ id: `h${y}${m}${d}`, summary, description: off ? '國定假日' : '紀念日', status: 'confirmed',
    start: { date: ymd(new Date(y, m - 1, d)) }, end: { date: ymd(new Date(y, m - 1, d + 1)) } });
  return [h(1, 1, '中華民國開國紀念日'), h(2, 28, '和平紀念日'), h(4, 4, '兒童節'), h(5, 1, '勞動節'),
    h(10, 10, '國慶日'), h(12, 25, '行憲紀念日'), h(12, 24, '平安夜', false), h(2, 14, '情人節', false)];
}

// 把重複行程（RRULE 的 FREQ / INTERVAL / UNTIL / COUNT）展開成每一次
function expand(e) {
  const rule = (e.recurrence || []).find((r) => /^RRULE:/.test(r));
  if (!rule) return [e];
  const p = Object.fromEntries(rule.slice(6).split(';').map((kv) => kv.split('=')));
  const interval = Math.max(1, Number(p.INTERVAL) || 1);
  const count = Number(p.COUNT) || 0;
  const allDay = !!e.start.date;
  const s0 = allDay ? new Date(e.start.date + 'T00:00:00') : new Date(e.start.dateTime);
  const e0 = allDay ? new Date(e.end.date + 'T00:00:00') : new Date(e.end.dateTime);
  const len = e0 - s0;
  let until = new Date(s0.getFullYear() + 2, s0.getMonth(), s0.getDate());
  if (p.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(p.UNTIL);
    if (m) until = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  }
  const out = [];
  for (let i = 0; i < 800; i++) {
    const n = i * interval;
    const s = new Date(s0);
    if (p.FREQ === 'MONTHLY' && p.BYDAY && /^-?\d/.test(p.BYDAY)) {
      const m = /^(-?\d)(\w\w)$/.exec(p.BYDAY);
      const wd = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(m[2]);
      const first = new Date(s0.getFullYear(), s0.getMonth() + n, 1, s0.getHours(), s0.getMinutes());
      const days = [];
      for (let x = new Date(first); x.getMonth() === first.getMonth(); x.setDate(x.getDate() + 1)) if (x.getDay() === wd) days.push(new Date(x));
      const pickd = Number(m[1]) > 0 ? days[Number(m[1]) - 1] : days[days.length - 1];
      if (!pickd) continue;
      s.setTime(pickd.getTime());
    } else if (p.BYDAY) {
      s.setDate(s.getDate() + i);
      const wd = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][s.getDay()];
      if (!p.BYDAY.split(',').includes(wd)) { if (s > until) break; continue; }
    } else if (p.FREQ === 'DAILY') s.setDate(s.getDate() + n);
    else if (p.FREQ === 'WEEKLY') s.setDate(s.getDate() + n * 7);
    else if (p.FREQ === 'MONTHLY') { s.setMonth(s.getMonth() + n); if (s.getDate() !== s0.getDate()) continue; }
    else if (p.FREQ === 'YEARLY') { s.setFullYear(s.getFullYear() + n); if (s.getDate() !== s0.getDate()) continue; }
    else break;
    if (s > until || (count && out.length >= count)) break;
    if ((e.exdates || []).includes(ymd(s))) continue;
    const en = new Date(s.getTime() + len);
    const { recurrence, exdates, ...rest } = e;
    out.push({ ...rest, id: `${e.id}_${ymd(s)}`, recurringEventId: e.id,
      start: allDay ? { date: ymd(s) } : { dateTime: toRFC3339(s) },
      end: allDay ? { date: ymd(en) } : { dateTime: toRFC3339(en) } });
  }
  return out;
}

export async function listEvents(calId, params) {
  if (/#holiday@/.test(calId)) return { items: demoHolidays(), nextSyncToken: null };
  if (!events) seed();
  let items = events.filter((e) => e.calId === calId).flatMap(expand);
  if (params.sharedExtendedProperty) {
    const [k, v] = params.sharedExtendedProperty.split('=');
    items = items.filter((e) => e.extendedProperties && e.extendedProperties.shared && e.extendedProperties.shared[k] === v);
  }
  if (params.q) {
    const k = params.q.toLowerCase();
    items = items.filter((e) => [e.summary, e.location, e.description].some((v) => String(v || '').toLowerCase().includes(k)));
  }
  return { items: clone(items), nextSyncToken: 'demo' };
}
export async function insertEvent(calId, body) {
  if (!events) seed();
  const e = { ...clone(body), start: stripNulls(body.start), end: stripNulls(body.end), id: 'demo' + seq++, calId, status: 'confirmed', updated: new Date().toISOString() };
  events.push(e);
  return clone(e);
}
export async function patchEvent(calId, id, body) {
  let e = events.find((x) => x.calId === calId && x.id === id);
  if (!e) {
    // 改重複行程裡的「其中一次」：拆成獨立的一筆
    const m = /^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(id);
    const master = m && events.find((x) => x.calId === calId && x.id === m[1]);
    const inst = master && expand(master).find((x) => x.id === id);
    if (!inst) throw new Error('找不到這個行程');
    master.exdates = [...(master.exdates || []), m[2]];
    e = { ...clone(inst), id: 'demo' + seq++, recurringEventId: undefined };
    events.push(e);
  }
  for (const [k, v] of Object.entries(body)) e[k] = k === 'start' || k === 'end' ? stripNulls(v) : v;
  e.updated = new Date().toISOString();
  return clone(e);
}
export async function deleteEvent(calId, id) {
  const m = /^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(id);
  const master = m && events.find((x) => x.calId === calId && x.id === m[1]);
  if (master) { master.exdates = [...(master.exdates || []), m[2]]; return; }
  events = events.filter((x) => !(x.calId === calId && x.id === id));
}

export async function getEvent(calId, id) {
  const e = (events || []).find((x) => x.calId === calId && x.id === id);
  if (!e) throw new Error('找不到這個行程');
  return clone(e);
}

export async function putEvent(calId, id, body) {
  const i = events.findIndex((x) => x.calId === calId && x.id === id);
  if (i < 0) return patchEvent(calId, id, body); // 重複行程的其中一次
  events[i] = { ...clone(body), id, calId, status: 'confirmed', updated: new Date().toISOString() };
  return clone(events[i]);
}
