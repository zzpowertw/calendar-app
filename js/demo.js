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
    mk('demo-primary', '牙醫回診', at(1, 10), at(1, 11), '4'),
    mk('demo-primary', '和客戶吃飯', at(3, 12), at(3, 13, 30), null),
    mk('demo-family', '🎂', day(8), day(9), null, { transparency: 'transparent', extendedProperties: { shared: { leafcalSticker: '🎂' } } }),
    mk('demo-family', '❤️', day(0), day(1), null, { transparency: 'transparent', extendedProperties: { shared: { leafcalSticker: '❤️' } } }),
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
export async function listEvents(calId, params) {
  if (!events) seed();
  if (params.syncToken) return { items: [], nextSyncToken: 'demo' };
  return { items: clone(events.filter((e) => e.calId === calId)), nextSyncToken: 'demo' };
}
export async function insertEvent(calId, body) {
  if (!events) seed();
  const e = { ...clone(body), start: stripNulls(body.start), end: stripNulls(body.end), id: 'demo' + seq++, calId, status: 'confirmed', updated: new Date().toISOString() };
  events.push(e);
  return clone(e);
}
export async function patchEvent(calId, id, body) {
  const e = events.find((x) => x.calId === calId && x.id === id);
  if (!e) throw new Error('找不到這個行程');
  for (const [k, v] of Object.entries(body)) e[k] = k === 'start' || k === 'end' ? stripNulls(v) : v;
  e.updated = new Date().toISOString();
  return clone(e);
}
export async function deleteEvent(calId, id) {
  events = events.filter((x) => !(x.calId === calId && x.id === id));
}
