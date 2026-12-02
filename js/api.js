// Google Calendar API v3（直接用 fetch 呼叫，不需要額外函式庫）
import { getToken, clearToken } from './auth.js';

const BASE = 'https://www.googleapis.com/calendar/v3';

export class AuthError extends Error {
  constructor(msg = 'Google 連線過期了') { super(msg); this.name = 'AuthError'; }
}
export class GoneError extends Error {
  constructor() { super('同步記號過期，需要完整重新同步'); this.name = 'GoneError'; }
}
export class ApiError extends Error {
  constructor(status, msg) { super(msg); this.name = 'ApiError'; this.status = status; }
}

async function call(path, { method = 'GET', query, body } = {}) {
  const token = getToken();
  if (!token) throw new AuthError();
  let url = BASE + path;
  if (query) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) q.set(k, String(v));
    const s = q.toString();
    if (s) url += '?' + s;
  }
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new ApiError(0, '網路連不上，稍後會自動再試');
  }
  if (res.status === 401) { clearToken(); throw new AuthError(); }
  if (res.status === 410) throw new GoneError();
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* 沒有內容 */ }
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Google 回應錯誤（${res.status}）`;
    if (res.status === 403 && /insufficient|scope/i.test(msg)) { clearToken(); throw new AuthError('權限不足，請重新登入並勾選日曆權限'); }
    throw new ApiError(res.status, msg);
  }
  return data;
}

const enc = encodeURIComponent;

export async function listCalendars() {
  const items = [];
  let pageToken;
  do {
    const r = await call('/users/me/calendarList', { query: { maxResults: 250, pageToken } });
    items.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return items;
}

/**
 * 列出行程（自動翻頁）。
 * params 可以是 { syncToken } 做增量同步，或 { timeMin, timeMax } 做完整抓取。
 * 回傳 { items, nextSyncToken }
 */
export async function listEvents(calId, params) {
  const items = [];
  let pageToken, nextSyncToken = null;
  const base = params.syncToken
    ? { syncToken: params.syncToken, singleEvents: true, maxResults: 2500 }
    : { timeMin: params.timeMin, timeMax: params.timeMax, singleEvents: true, maxResults: 2500, q: params.q, sharedExtendedProperty: params.sharedExtendedProperty };
  let guard = 0;
  do {
    const r = await call(`/calendars/${enc(calId)}/events`, { query: { ...base, pageToken } });
    items.push(...(r.items || []));
    pageToken = r.nextPageToken;
    if (r.nextSyncToken) nextSyncToken = r.nextSyncToken;
  } while (pageToken && ++guard < 40);
  return { items, nextSyncToken };
}

export const getEvent = (calId, eventId) =>
  call(`/calendars/${enc(calId)}/events/${enc(eventId)}`);

export const insertEvent = (calId, body) =>
  call(`/calendars/${enc(calId)}/events`, { method: 'POST', body });

// 整筆覆蓋（改 extendedProperties 時用，確保刪掉的欄位真的被刪掉）
export const putEvent = (calId, eventId, body) =>
  call(`/calendars/${enc(calId)}/events/${enc(eventId)}`, { method: 'PUT', body });

export const patchEvent = (calId, eventId, body) =>
  call(`/calendars/${enc(calId)}/events/${enc(eventId)}`, { method: 'PATCH', body });

export async function deleteEvent(calId, eventId) {
  try {
    await call(`/calendars/${enc(calId)}/events/${enc(eventId)}`, { method: 'DELETE' });
  } catch (e) {
    if (e instanceof GoneError) return; // 已經被刪掉了，當作成功
    if (e instanceof ApiError && e.status === 404) return;
    throw e;
  }
}
