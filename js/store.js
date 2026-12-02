// 資料中心：日曆清單、行程快取、與 Google 同步（syncToken 增量同步）
import * as api from './api.js';
import * as demo from './demo.js';
import { LS } from './auth.js';
import { addMonths, startOfMonth, parseYmd, addDays, toRFC3339, firstDayOf, lastDayOf } from './dates.js';

const CACHE_KEY = 'leafcal.cache.v1';
const PREF_KEY = 'leafcal.calPrefs';
const MIN_SYNC_GAP_MS = 3000;
const WINDOW_BACK_MONTHS = 6;
const WINDOW_AHEAD_MONTHS = 18;
const MAX_CHANGES = 60;

export const store = {
  mode: null, // 'google' | 'demo'
  calendars: [],
  events: new Map(), // key: calId|eventId
  sync: {}, // calId → { token, min, max }
  lastSyncAt: null,
  syncing: false,
  authExpired: false,
  netError: null,
  changes: [], // 別處（Google 日曆、其他裝置）做的變動
  unseen: 0,
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } }

const backend = () => (store.mode === 'demo' ? demo : api);

// ---------- 行程資料整理 ----------

function slim(g) {
  const { id, summary, start, end, colorId, location, description, updated, htmlLink, recurringEventId, status, reminders } = g;
  const shared = g.extendedProperties && g.extendedProperties.shared;
  const out = { id, summary, start, end, colorId, location, description, updated, htmlLink, recurringEventId, status };
  if (reminders) out.reminders = reminders;
  if (shared && Object.keys(shared).length) out.extendedProperties = { shared: { ...shared } };
  return out;
}

// 行程留言：存在 extendedProperties.shared 的 lc_xxx 欄位（共用日曆的人都看得到）
function parseComments(shared) {
  const out = [];
  for (const [k, v] of Object.entries(shared || {})) {
    if (!/^lc_/.test(k)) continue;
    try { const o = JSON.parse(v); out.push({ key: k, name: String(o.n || ''), text: String(o.t || ''), at: Number(o.a) || 0 }); } catch { /* 格式不對就略過 */ }
  }
  return out.sort((a, b) => (a.at - b.at) || (a.key < b.key ? -1 : 1));
}

function normalize(calId, g) {
  if (!g || !g.id || !g.start) return null;
  const shared = (g.extendedProperties && g.extendedProperties.shared) || {};
  const allDay = !!g.start.date;
  let start, end;
  if (allDay) {
    start = parseYmd(g.start.date);
    end = g.end && g.end.date ? parseYmd(g.end.date) : addDays(start, 1);
  } else {
    start = new Date(g.start.dateTime);
    end = g.end && g.end.dateTime ? new Date(g.end.dateTime) : start;
  }
  if (isNaN(start)) return null;
  if (!(end >= start)) end = start;
  return {
    key: calId + '|' + g.id,
    calId,
    id: g.id,
    title: (g.summary || '').trim() || '（無標題）',
    allDay,
    start,
    end,
    colorId: g.colorId || null,
    location: g.location || '',
    description: g.description || '',
    updated: g.updated || '',
    htmlLink: g.htmlLink || '',
    recurring: !!g.recurringEventId,
    recurringEventId: g.recurringEventId || null,
    // 提醒：null＝用日曆預設；[]＝不提醒；[分鐘, ...]＝自訂
    reminders: !g.reminders || g.reminders.useDefault ? null
      : (g.reminders.overrides || []).map((r) => Number(r.minutes)).filter((n) => n >= 0).sort((a, b) => a - b),
    // 使用者自己訂閱的「節日」日曆：當成假日顯示，不畫成行程
    holiday: /#holiday@/.test(calId),
    pinned: shared.leafcalPin === '1',
    // 備忘錄：放在 2000/1/1 的全天活動＋leafcalMemo 標記，不顯示在行事曆上
    memo: shared.leafcalMemo === '1',
    comments: parseComments(shared),
    // 貼圖：一個全天行程，extendedProperties 裡標記 leafcalSticker（存在 Google，所以會跨裝置同步）
    sticker: (g.extendedProperties && g.extendedProperties.shared && g.extendedProperties.shared.leafcalSticker) || null,
    g: slim(g),
  };
}

function upsert(calId, g) {
  const ev = normalize(calId, g);
  if (ev) store.events.set(ev.key, ev);
  return ev;
}

function logChange(kind, title, at) {
  store.changes.unshift({ kind, title, at: at || new Date().toISOString() });
  if (store.changes.length > MAX_CHANGES) store.changes.length = MAX_CHANGES;
  store.unseen++;
}

// ---------- 本機快取 ----------

let persistTimer = null;
function persist() {
  if (store.mode !== 'google') return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const data = {
      v: 1,
      calendars: store.calendars,
      sync: store.sync,
      lastSyncAt: store.lastSyncAt,
      changes: store.changes,
      unseen: store.unseen,
      events: Array.from(store.events.values(), (e) => [e.calId, e.g]),
      memos: (store.memos || []).map((m) => [m.calId, m.g]),
    };
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {
      // 空間不夠：只存日曆清單，行程下次重抓
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 1, calendars: store.calendars, sync: {}, events: [] })); } catch { /* ignore */ }
    }
  }, 400);
}

export function loadCache() {
  try {
    const data = JSON.parse(LS.get(CACHE_KEY) || 'null');
    if (!data || data.v !== 1) return false;
    store.calendars = Array.isArray(data.calendars) ? data.calendars : [];
    store.sync = data.sync && typeof data.sync === 'object' ? data.sync : {};
    store.lastSyncAt = data.lastSyncAt || null;
    store.changes = Array.isArray(data.changes) ? data.changes : [];
    store.unseen = Number(data.unseen) || 0;
    store.events.clear();
    for (const [calId, g] of data.events || []) upsert(calId, g);
    store.memos = (data.memos || []).map(([calId, g]) => normalize(calId, g)).filter(Boolean);
    return store.calendars.length > 0;
  } catch {
    return false;
  }
}

export function clearAll() {
  store.calendars = [];
  store.events.clear();
  store.sync = {};
  store.lastSyncAt = null;
  store.changes = [];
  store.unseen = 0;
  store.memos = [];
  store.memosLoaded = false;
  store.authExpired = false;
  store.netError = null;
  LS.del(CACHE_KEY);
  emit();
}

// ---------- 日曆清單 ----------

function prefs() {
  try { return JSON.parse(LS.get(PREF_KEY) || '{}') || {}; } catch { return {}; }
}

export async function refreshCalendars() {
  const items = await backend().listCalendars();
  const p = prefs();
  store.calendars = items
    .filter((c) => !c.deleted)
    .map((c) => ({
      id: c.id,
      name: c.summaryOverride || c.summary || c.id,
      color: c.backgroundColor || '#4285F4',
      primary: !!c.primary,
      writable: c.accessRole === 'owner' || c.accessRole === 'writer',
      visible: p[c.id] !== undefined ? !!p[c.id] : !!(c.selected || c.primary),
    }))
    .sort((a, b) => (b.primary - a.primary) || a.name.localeCompare(b.name, 'zh-Hant'));
  // 移除已經不存在的日曆的資料
  const ids = new Set(store.calendars.map((c) => c.id));
  for (const [k, ev] of store.events) if (!ids.has(ev.calId)) store.events.delete(k);
  for (const id of Object.keys(store.sync)) if (!ids.has(id)) delete store.sync[id];
  persist();
  emit();
}

export const calById = (id) => store.calendars.find((c) => c.id === id);
export const visibleCalendars = () => store.calendars.filter((c) => c.visible);
// 新增行程／貼圖／備忘錄時預設放的日曆（設定頁可選，存在這台裝置）
const DEF_CAL_KEY = 'leafcal.defaultCal';
export const getDefaultCalId = () => LS.get(DEF_CAL_KEY) || '';
export function setDefaultCalId(id) { if (id) LS.set(DEF_CAL_KEY, id); else LS.del(DEF_CAL_KEY); emit(); }
export function defaultCalendar() {
  const w = store.calendars.filter((c) => c.writable);
  const pick = getDefaultCalId() && w.find((c) => c.id === getDefaultCalId());
  return pick || w.find((c) => c.primary && c.visible) || w.find((c) => c.visible) || w[0] || null;
}

export async function setCalendarVisible(id, visible) {
  const c = calById(id);
  if (!c) return;
  c.visible = visible;
  const p = prefs();
  p[id] = visible;
  LS.set(PREF_KEY, JSON.stringify(p));
  persist();
  emit();
  if (visible && !(store.sync[id] && store.sync[id].min)) {
    try { await syncCalendar(c, false); persist(); emit(); } catch (e) { handleError(e); }
  }
}

// ---------- 同步 ----------

function windowRange() {
  const now = new Date();
  return { min: addMonths(startOfMonth(now), -WINDOW_BACK_MONTHS), max: addMonths(startOfMonth(now), WINDOW_AHEAD_MONTHS) };
}

async function fullSync(cal, countChanges) {
  const { min, max } = windowRange();
  const { items, nextSyncToken } = await backend().listEvents(cal.id, { timeMin: toRFC3339(min), timeMax: toRFC3339(max) });
  const before = new Map();
  for (const [k, ev] of store.events) {
    // 只換掉同步範圍內的；範圍外（翻到很久以前的月份時額外抓的）保留
    if (ev.calId === cal.id && ev.start < max && ev.end >= min) { before.set(k, ev); store.events.delete(k); }
  }
  for (const g of items) {
    if (g.status === 'cancelled') continue;
    const ev = upsert(cal.id, g);
    if (!ev || !countChanges) continue;
    const old = before.get(ev.key);
    if (!old) logChange('new', ev.title, ev.updated);
    else if (old.updated !== ev.updated) logChange('edit', ev.title, ev.updated);
  }
  if (countChanges) {
    for (const [k, old] of before) {
      // 只有在同步範圍內消失的才算被刪除
      if (!store.events.has(k) && old.start >= min && old.start < max) logChange('delete', old.title);
    }
  }
  // 有拿到 nextSyncToken 就之後走增量；沒有的話每次都重抓這段範圍（備用方案）
  store.sync[cal.id] = { token: nextSyncToken || null, min: min.getTime(), max: max.getTime() };
}

async function incrementalSync(cal) {
  const s = store.sync[cal.id];
  const { items, nextSyncToken } = await backend().listEvents(cal.id, { syncToken: s.token });
  for (const g of items) {
    const key = cal.id + '|' + g.id;
    const old = store.events.get(key);
    if (g.status === 'cancelled') {
      if (old) { store.events.delete(key); if (old.memo) memoDirty = true; else logChange('delete', old.title); }
      continue;
    }
    const ev = upsert(cal.id, g);
    if (!ev) continue;
    if (ev.memo) { memoDirty = true; continue; }
    if (!old) logChange('new', ev.title, ev.updated);
    else if (old.updated !== ev.updated) logChange('edit', ev.title, ev.updated);
  }
  if (nextSyncToken) s.token = nextSyncToken;
}

async function syncCalendar(cal, countChanges) {
  const s = store.sync[cal.id];
  if (s && s.token) {
    try {
      await incrementalSync(cal);
      return;
    } catch (e) {
      if (!(e instanceof api.GoneError)) throw e;
      // 410：同步記號失效 → 完整重抓
    }
  }
  await fullSync(cal, countChanges && !!(s && s.min));
}

function handleError(e) {
  if (e instanceof api.AuthError) {
    store.authExpired = true;
  } else {
    store.netError = e && e.message ? e.message : String(e);
    console.warn(e);
  }
}

let syncPromise = null;
let lastSyncStart = 0;

/** 同步所有顯示中的日曆。force：忽略 3 秒節流。 */
export function syncAll({ force = false, calendars = false } = {}) {
  if (!store.mode) return Promise.resolve();
  if (syncPromise) return syncPromise;
  if (!force && Date.now() - lastSyncStart < MIN_SYNC_GAP_MS) return Promise.resolve();
  lastSyncStart = Date.now();
  store.syncing = true;
  emit();
  syncPromise = (async () => {
    try {
      if (calendars || store.calendars.length === 0) await refreshCalendars();
      const cals = visibleCalendars();
      const results = await Promise.allSettled(cals.map((c) => syncCalendar(c, true)));
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
      store.lastSyncAt = new Date().toISOString();
      store.authExpired = false;
      loadHolidays();
      if (memoDirty || calendars) loadMemos();
      store.netError = null;
    } catch (e) {
      handleError(e);
    } finally {
      store.syncing = false;
      syncPromise = null;
      persist();
      emit();
    }
  })();
  return syncPromise;
}

/** 看到同步範圍以外的月份時，額外抓那一段 */
const extraFetched = new Map();
export async function ensureRange(start, end) {
  if (!store.mode) return;
  const { min, max } = windowRange();
  if (start >= min && end <= max) return;
  const key = start.getTime() + '_' + end.getTime();
  if (Date.now() - (extraFetched.get(key) || 0) < 5 * 60000) return;
  extraFetched.set(key, Date.now());
  try {
    for (const cal of visibleCalendars()) {
      const { items } = await backend().listEvents(cal.id, { timeMin: toRFC3339(start), timeMax: toRFC3339(end) });
      for (const g of items) if (g.status !== 'cancelled') upsert(cal.id, g);
    }
    persist();
    emit();
  } catch (e) {
    extraFetched.delete(key);
    handleError(e);
    emit();
  }
}

// ---------- 查詢 ----------

export function eventsBetween(a, b) {
  const vis = new Set(visibleCalendars().map((c) => c.id));
  const out = [];
  for (const ev of store.events.values()) {
    if (!vis.has(ev.calId) || ev.memo) continue;
    const end = ev.end > ev.start ? ev.end : new Date(ev.start.getTime() + 1);
    if (ev.start < b && end > a) out.push(ev);
  }
  return out;
}

export function eventsOnDay(day) {
  const out = eventsBetween(day, addDays(day, 1)).filter((ev) => firstDayOf(ev) <= day && lastDayOf(ev) >= day);
  return out.sort((x, y) => (y.allDay - x.allDay) || (x.start - y.start) || x.title.localeCompare(y.title, 'zh-Hant'));
}

export function markChangesSeen() {
  if (store.unseen) { store.unseen = 0; persist(); emit(); }
}

// ---------- 新增 / 修改 / 刪除 ----------

// 重複行程：Google 回傳的是「母行程」，畫面要顯示的是展開後的每一次，所以存完重新同步一次
async function resyncCalendar(calId) {
  const cal = calById(calId);
  if (!cal) return;
  try { await syncCalendar(cal, false); } catch (e) { handleError(e); }
  persist();
  emit();
}

export async function createEvent(calId, body) {
  const g = await backend().insertEvent(calId, body);
  if (g && g.recurrence && g.recurrence.length) {
    await resyncCalendar(calId);
    return normalize(calId, g);
  }
  const ev = upsert(calId, g);
  persist();
  emit();
  return ev;
}

export async function updateEvent(ev, body) {
  const g = await backend().patchEvent(ev.calId, ev.id, body);
  if (g && g.recurrence && g.recurrence.length) {
    store.events.delete(ev.key);
    await resyncCalendar(ev.calId);
    return normalize(ev.calId, g);
  }
  const nev = upsert(ev.calId, g);
  persist();
  emit();
  return nev;
}

/**
 * 改重複行程的「全部」：改母行程，再重新同步。
 * shift：開始／結束要各自平移多少。有時間的行程用 { startMs, endMs }，全天的用 { startDays, endDays }。
 */
export async function updateSeries(ev, body, shift) {
  if (!ev.recurringEventId) return updateEvent(ev, body);
  const b = { ...body };
  if (shift) {
    const m = await backend().getEvent(ev.calId, ev.recurringEventId);
    const mv = (t, ms, days) => {
      if (t.date) return { date: ymdLocal(addDays(parseYmd(t.date), days || 0)) };
      const o = { dateTime: toRFC3339(new Date(new Date(t.dateTime).getTime() + (ms || 0))) };
      if (t.timeZone) o.timeZone = t.timeZone;
      return o;
    };
    b.start = mv(m.start, shift.startMs, shift.startDays);
    b.end = mv(m.end, shift.endMs, shift.endDays);
  }
  await backend().patchEvent(ev.calId, ev.recurringEventId, b);
  await resyncCalendar(ev.calId);
  return store.events.get(ev.key) || ev;
}

export async function deleteEvent(ev) {
  await backend().deleteEvent(ev.calId, ev.id);
  store.events.delete(ev.key);
  persist();
  emit();
}

/** 刪除整串重複行程 */
export async function deleteSeries(ev) {
  if (!ev.recurringEventId) return deleteEvent(ev);
  await backend().deleteEvent(ev.calId, ev.recurringEventId);
  for (const [k, e] of store.events) if (e.calId === ev.calId && e.recurringEventId === ev.recurringEventId) store.events.delete(k);
  persist();
  emit();
}

// ---------- 搜尋 ----------

const norm = (s) => String(s || '').toLowerCase();
/** 先搜手機裡已同步的行程（很快），回傳依日期排序 */
export function searchLocal(q) {
  const k = norm(q).trim();
  if (!k) return [];
  const vis = new Set(visibleCalendars().map((c) => c.id));
  const out = [];
  for (const ev of store.events.values()) {
    if (!vis.has(ev.calId) || ev.holiday || ev.memo) continue;
    if (norm(ev.title).includes(k) || norm(ev.location).includes(k) || norm(ev.description).includes(k) || (ev.sticker && ev.sticker.includes(q.trim()))) out.push(ev);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 再請 Google 搜尋更久以前／以後的行程（前後 5 年），結果併進快取 */
export async function searchRemote(q) {
  const k = String(q || '').trim();
  if (!k || store.mode !== 'google') return searchLocal(k);
  const now = new Date();
  const timeMin = toRFC3339(addMonths(startOfMonth(now), -60));
  const timeMax = toRFC3339(addMonths(startOfMonth(now), 60));
  await Promise.all(visibleCalendars().filter((c) => !/#holiday@/.test(c.id)).map(async (cal) => {
    const { items } = await api.listEvents(cal.id, { q: k, timeMin, timeMax });
    for (const g of items) if (g.status !== 'cancelled') upsert(cal.id, g);
  }));
  persist();
  emit();
  return searchLocal(k);
}

// ---------- 國定假日（讀 Google 公開的台灣節日日曆） ----------

const HOLIDAY_CAL = 'zh-tw.taiwan#holiday@group.v.calendar.google.com';
const HOLIDAY_KEY = 'leafcal.holidays.v1';
const HOLIDAY_ON_KEY = 'leafcal.showHolidays';
store.holidays = {}; // 'YYYY-MM-DD' → [{ name, off }]

export const holidaysEnabled = () => LS.get(HOLIDAY_ON_KEY) !== '0';
export function setHolidaysEnabled(on) {
  LS.set(HOLIDAY_ON_KEY, on ? '1' : '0');
  if (on) loadHolidays(true);
  emit();
}

// 放假的日子顯示紅字；紀念日、補班只顯示名稱
export function holidayIsOff(name, desc) {
  if (/補班|上班/.test(name)) return false;
  if (/public holiday|國定假日|公眾假期/i.test(desc || '')) return true;
  return /放假|補假|元旦|除夕|春節|和平紀念|兒童節|清明|勞動節|端午|中秋|國慶|行憲|光復/.test(name);
}

function setHolidays(items) {
  const map = {};
  for (const g of items) {
    if (!g || g.status === 'cancelled' || !g.start || !g.start.date) continue;
    const name = (g.summary || '').trim();
    if (!name) continue;
    const s = parseYmd(g.start.date);
    const e = g.end && g.end.date ? parseYmd(g.end.date) : addDays(s, 1);
    for (let d = s; d < e; d = addDays(d, 1)) {
      const k = ymdLocal(d);
      (map[k] = map[k] || []).push({ name, off: holidayIsOff(name, g.description) });
    }
  }
  store.holidays = map;
}
const ymdLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let holidayLoading = false;
export async function loadHolidays(force = false) {
  if (!store.mode || holidayLoading || !holidaysEnabled()) return;
  let cached = null;
  try { cached = JSON.parse(LS.get(HOLIDAY_KEY) || 'null'); } catch { /* ignore */ }
  if (cached && cached.mode === store.mode && Array.isArray(cached.items)) {
    setHolidays(cached.items);
    if (!force && Date.now() - cached.at < 3 * 864e5) { emit(); return; }
  }
  holidayLoading = true;
  try {
    const now = new Date();
    const { items } = await backend().listEvents(HOLIDAY_CAL, {
      timeMin: toRFC3339(new Date(now.getFullYear() - 1, 0, 1)),
      timeMax: toRFC3339(new Date(now.getFullYear() + 2, 0, 1)),
    });
    const slimItems = items.map((g) => ({ summary: g.summary, description: g.description, start: g.start, end: g.end, status: g.status }));
    setHolidays(slimItems);
    try { LS.set(HOLIDAY_KEY, JSON.stringify({ at: Date.now(), mode: store.mode, items: slimItems })); } catch { /* ignore */ }
  } catch (e) {
    console.warn('讀取國定假日失敗', e);
  } finally {
    holidayLoading = false;
    emit();
  }
}

/** 某一天的節日（Google 台灣節日日曆＋使用者自己訂閱的節日日曆） */
export function holidaysOn(day) {
  if (!holidaysEnabled()) return [];
  const out = [...(store.holidays[ymdLocal(day)] || [])];
  for (const ev of eventsOnDay(day)) {
    if (ev.holiday && !out.some((h) => h.name === ev.title)) out.push({ name: ev.title, off: holidayIsOff(ev.title, ev.description) });
  }
  return out;
}

export function setMode(mode) {
  store.mode = mode;
  if (mode !== 'google') return;
  loadCache();
}

// ---------- 行程的共用欄位（釘選、留言） ----------

/** 讀最新的完整行程，改 extendedProperties.shared 後整筆寫回（changes 裡值為 null 代表刪除） */
export async function setSharedProps(ev, changes) {
  const full = await backend().getEvent(ev.calId, ev.id);
  const shared = { ...((full.extendedProperties && full.extendedProperties.shared) || {}) };
  for (const [k, v] of Object.entries(changes)) { if (v === null) delete shared[k]; else shared[k] = String(v); }
  full.extendedProperties = { ...(full.extendedProperties || {}), shared };
  const g = await backend().putEvent(ev.calId, ev.id, full);
  const nev = upsert(ev.calId, g);
  if (nev && nev.memo) replaceMemo(nev);
  persist();
  emit();
  return nev;
}

export function addComment(ev, name, text) {
  const t = String(text || '').trim().slice(0, 280);
  if (!t) return Promise.resolve(ev);
  const key = 'lc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  return setSharedProps(ev, { [key]: JSON.stringify({ n: String(name || '').slice(0, 20), t, a: Date.now() }) });
}
export const deleteComment = (ev, key) => setSharedProps(ev, { [key]: null });
export const setPinned = (ev, on) => setSharedProps(ev, { leafcalPin: on ? '1' : null });

// ---------- 備忘錄 ----------
// 每則備忘錄＝Google 日曆裡一個 2000/1/1 的全天活動（不佔忙碌時間），
// summary＝標題、description＝內容（「☐ 項目」「☑ 項目」是勾選清單），所以在 Google 日曆裡也看得懂。

export const MEMO_DATE = '2000-01-01';
store.memos = [];
store.memosLoaded = false;
let memoDirty = false;

function replaceMemo(m) {
  const i = store.memos.findIndex((x) => x.key === m.key);
  if (i >= 0) store.memos[i] = m; else store.memos.unshift(m);
}
const sortMemos = () => store.memos.sort((a, b) => (b.pinned - a.pinned) || (a.updated < b.updated ? 1 : -1));

let memoPromise = null;
export function loadMemos() {
  if (!store.mode) return Promise.resolve();
  if (memoPromise) return memoPromise;
  memoDirty = false;
  memoPromise = (async () => {
    try {
      const cals = visibleCalendars().filter((c) => !/#holiday@|#contacts@/.test(c.id));
      const lists = await Promise.all(cals.map(async (cal) => {
        const { items } = await backend().listEvents(cal.id, { sharedExtendedProperty: 'leafcalMemo=1' });
        return items.filter((g) => g.status !== 'cancelled').map((g) => normalize(cal.id, g)).filter(Boolean);
      }));
      store.memos = lists.flat();
      sortMemos();
      store.memosLoaded = true;
      persist();
    } catch (e) {
      handleError(e);
    } finally {
      memoPromise = null;
      emit();
    }
  })();
  return memoPromise;
}

export async function createMemo(calId, title, description) {
  const g = await backend().insertEvent(calId, {
    summary: title,
    description,
    start: { date: MEMO_DATE },
    end: { date: '2000-01-02' },
    transparency: 'transparent',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { shared: { leafcalMemo: '1' } },
  });
  const m = normalize(calId, g);
  if (m) { replaceMemo(m); sortMemos(); }
  persist();
  emit();
  return m;
}

export async function updateMemo(m, fields) {
  const g = await backend().patchEvent(m.calId, m.id, fields);
  const nm = normalize(m.calId, g);
  if (nm) { replaceMemo(nm); sortMemos(); }
  persist();
  emit();
  return nm;
}

export async function deleteMemo(m) {
  await backend().deleteEvent(m.calId, m.id);
  store.memos = store.memos.filter((x) => x.key !== m.key);
  store.events.delete(m.key);
  persist();
  emit();
}

export const memoByKey = (k) => store.memos.find((m) => m.key === k);
