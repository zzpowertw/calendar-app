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
  const { id, summary, start, end, colorId, location, description, updated, htmlLink, recurringEventId, status } = g;
  const sticker = g.extendedProperties && g.extendedProperties.shared && g.extendedProperties.shared.leafcalSticker;
  const out = { id, summary, start, end, colorId, location, description, updated, htmlLink, recurringEventId, status };
  if (sticker) out.extendedProperties = { shared: { leafcalSticker: sticker } };
  return out;
}

function normalize(calId, g) {
  if (!g || !g.id || !g.start) return null;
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
export function defaultCalendar() {
  const w = store.calendars.filter((c) => c.writable);
  return w.find((c) => c.primary && c.visible) || w.find((c) => c.visible) || w[0] || null;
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
      if (old) { store.events.delete(key); logChange('delete', old.title); }
      continue;
    }
    const ev = upsert(cal.id, g);
    if (!ev) continue;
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
    if (!vis.has(ev.calId)) continue;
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

export async function createEvent(calId, body) {
  const g = await backend().insertEvent(calId, body);
  const ev = upsert(calId, g);
  persist();
  emit();
  return ev;
}

export async function updateEvent(ev, body) {
  const g = await backend().patchEvent(ev.calId, ev.id, body);
  const nev = upsert(ev.calId, g);
  persist();
  emit();
  return nev;
}

export async function deleteEvent(ev) {
  await backend().deleteEvent(ev.calId, ev.id);
  store.events.delete(ev.key);
  persist();
  emit();
}

export function setMode(mode) {
  store.mode = mode;
  if (mode !== 'google') return;
  loadCache();
}
