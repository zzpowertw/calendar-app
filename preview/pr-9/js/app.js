// 小葉子日曆：畫面與操作
import * as auth from './auth.js';
import { LS } from './auth.js';
import {
  store, subscribe, setMode, loadCache, clearAll, refreshCalendars, syncAll, ensureRange,
  eventsBetween, eventsOnDay, calById, visibleCalendars, defaultCalendar, setCalendarVisible,
  createEvent, updateEvent, deleteEvent, markChangesSeen, updateSeries, deleteSeries,
  searchLocal, searchRemote, holidaysOn, holidaysEnabled, setHolidaysEnabled, loadHolidays,
  getDefaultCalId, setDefaultCalId, addComment, deleteComment, setPinned, loadMemos, createMemo, updateMemo, deleteMemo, memoByKey,
} from './store.js';
import {
  WD, pad, startOfDay, addDays, addMinutes, startOfMonth, addMonths, startOfWeek, daysInMonth,
  sameDay, dayDiff, ymd, hm, parseYmd, combine, toRFC3339, md, mdw, timeZone, firstDayOf, lastDayOf,
  isMultiDay, relTime, weekOrder, getWeekStart, setWeekStart,
} from './dates.js';
import { COLORS, COLOR_ORDER, colorLabel, setColorLabels, styleOf } from './categories.js';

const APP_VERSION = '1.6.0';
const CFG = window.APP_CONFIG || {};
const SYNC_MS = Math.max(10000, Number(CFG.SYNC_INTERVAL_MS) || 30000);
const MODE_KEY = 'leafcal.mode';
const VIEW_KEY = 'leafcal.view';
const NAME_KEY = 'leafcal.displayName';

const $app = document.getElementById('app');
const $sheetRoot = document.getElementById('sheet-root');
const $toast = document.getElementById('toast');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wide = window.matchMedia('(min-width: 900px)');

const ui = {
  screen: 'login', // 'login' | 'app'
  tab: 'calendar',
  view: ['month', 'week', 'day', 'list'].includes(LS.get(VIEW_KEY)) ? LS.get(VIEW_KEY) : 'month',
  cursor: startOfDay(new Date()),
  selected: startOfDay(new Date()),
  tgScroll: null,
  loginError: '',
  busy: false,
};

// PR 預覽版（網址在 /preview/pr-N/ 底下）：顯示提示、不註冊 Service Worker
const PREVIEW = (/\/preview\/pr-(\d+)\//.exec(location.pathname) || [])[1] || null;

// ---------- 月曆精簡模式：格子只顯示點點（存在這台裝置，預設開啟） ----------
const DOTS_KEY = 'leafcal.monthDots';
function monthDotsPref() { try { return localStorage.getItem(DOTS_KEY) !== '0'; } catch { return true; } }
// 電腦寬螢幕右邊本來就有清單，空間夠，所以點點模式只用在手機
function monthDots() { return monthDotsPref() && !wide.matches; }
function setMonthDots(on) { try { localStorage.setItem(DOTS_KEY, on ? '1' : '0'); } catch { /* 無痕模式 */ } }

// ---------- 主題顏色（存在這台裝置） ----------
const THEME_KEY = 'leafcal.theme';
const THEMES = [
  { id: 'warm', name: '奶油珊瑚', dots: ['#FFF7EE', '#F6E6D6', '#C2533F'], bar: '#FFF7EE' },
  { id: 'purple', name: '莫蘭迪紫', dots: ['#F5F2F6', '#DED3E3', '#82708F'], bar: '#F5F2F6' },
  { id: 'blue', name: '莫蘭迪灰藍', dots: ['#F2F4F6', '#D2DCE4', '#647D8F'], bar: '#F2F4F6' },
  { id: 'dark', name: '深色', dots: ['#222B3A', '#E8829A', '#7DB8E0'], bar: '#222B3A' },
];
function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  if (t.id === 'warm') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t.id;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t.bar);
  return t.id;
}
let currentTheme = applyTheme(LS.get(THEME_KEY));

const displayName = () => LS.get(NAME_KEY) || '葉董';

// ---------- 小圖示 ----------
const svg = (d, size = 22, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  chevDown: svg('<path d="M6 9l6 6 6-6"/>', 16, 2.4),
  triUp: svg('<path d="M6 15.5l6-7 6 7z" fill="currentColor" stroke-linejoin="round"/>', 16, 1.6),
  triDown: svg('<path d="M6 8.5l6 7 6-7z" fill="currentColor" stroke-linejoin="round"/>', 16, 1.6),
  chevL: svg('<path d="M15 6l-6 6 6 6"/>', 20, 2.4),
  chevR: svg('<path d="M9 6l6 6-6 6"/>', 20, 2.4),
  arrow: svg('<path d="M9 6l6 6-6 6"/>', 16, 2.4),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  sync: svg('<path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4"/>'),
  cal: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  bell: svg('<path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 26, 2.6),
  memo: svg('<path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 18),
  pin: svg('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>', 18),
  book: svg('<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M4 9h16"/>', 18),
  text: svg('<path d="M5 6h14M5 12h14M5 18h9"/>', 18),
  newI: svg('<path d="M12 5v14M5 12h14"/>', 18, 2.4),
  editI: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 18),
  trashI: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 18),
  copyI: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>', 18),
  repeat: svg('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 01-4 4H4"/>', 18),
  bell18: svg('<path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0"/>', 18),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', 18),
};

// ---------- 提示 ----------
let toastTimer;
function toast(msg) {
  $toast.textContent = msg;
  $toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove('show'), 2600);
}

// ---------- 行程樣式 ----------
function evStyle(ev) {
  return styleOf(ev, calById(ev.calId));
}
// 一天裡的「行程」與「貼圖」分開
const plainOn = (day) => eventsOnDay(day).filter((e) => !e.sticker && !e.holiday);
const stickersOn = (day) => eventsOnDay(day).filter((e) => e.sticker);

// iPhone 瀏海／底部橫條的安全區高度
let safeProbe = null;
function safeInsets() {
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(safeProbe);
  }
  const cs = getComputedStyle(safeProbe);
  return { t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0 };
}
// 月曆每一列的高度：手機上壓縮到讓下面的清單一打開就看得到
function monthRowHeight(weeks) {
  const s = safeInsets();
  const isWide = wide.matches;
  if (monthDots()) return 44;
  const reserve = isWide ? 250 : 380;
  const avail = window.innerHeight - s.t - s.b - reserve;
  const [min, max] = isWide ? [72, 118] : [56, 96];
  return Math.round(Math.max(min, Math.min(max, avail / weeks)));
}
function timeLabel(ev, day) {
  if (ev.allDay) return '全天';
  const f = firstDayOf(ev), l = lastDayOf(ev);
  if (dayDiff(f, l) > 0) {
    if (sameDay(day, f)) return hm(ev.start) + ' 起';
    if (sameDay(day, l)) return '到 ' + hm(ev.end);
    return '全天';
  }
  return hm(ev.start);
}
function whenText(ev) {
  const f = firstDayOf(ev), l = lastDayOf(ev);
  if (ev.allDay) return dayDiff(f, l) > 0 ? `${mdw(f)} – ${mdw(l)}（全天）` : `${mdw(f)} 全天`;
  if (sameDay(ev.start, ev.end) || dayDiff(f, l) === 0) return `${mdw(ev.start)} ${hm(ev.start)} – ${hm(ev.end)}`;
  return `${mdw(ev.start)} ${hm(ev.start)} – ${mdw(ev.end)} ${hm(ev.end)}`;
}

// ============================================================
// 登入畫面
// ============================================================
function renderLogin() {
  ui.screen = 'login';
  document.body.classList.remove('app-mode');
  const cid = auth.getClientId();
  const valid = auth.isValidClientId(cid);
  $app.innerHTML = `
  <main class="login">
    <section class="card login-card">
      <img class="login-logo" src="icons/icon-192.png" alt="">
      <h1>小葉子日曆</h1>
      <p>直接讀寫您的 Google 日曆，<br>換上自己喜歡的可愛介面。</p>
      ${valid ? '' : `
        <div class="note" style="text-align:left">還沒設定 Google 用戶端 ID。請貼上在 Google Cloud Console 建立的「OAuth 用戶端 ID」，或先用示範模式看看。</div>
        <label class="field">Google 用戶端 ID
          <input id="cid-input" inputmode="url" autocomplete="off" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com" value="${esc(cid)}">
        </label>`}
      <button class="btn google-btn block" data-action="login">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.6 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
        用 Google 帳號登入
      </button>
      <button class="btn ghost block" data-action="demo">先看看示範模式</button>
      <p class="form-error" role="alert">${esc(ui.loginError)}</p>
    </section>
  </main>`;
  if (valid && !auth.useRedirectFlow()) auth.preloadGis().catch(() => {});
}

async function doLogin() {
  const input = document.getElementById('cid-input');
  if (input) {
    const v = input.value.trim();
    if (!auth.isValidClientId(v)) {
      ui.loginError = '用戶端 ID 格式看起來不對，結尾應該是 .apps.googleusercontent.com';
      renderLogin();
      return;
    }
    auth.setClientId(v);
  }
  ui.loginError = '';
  try {
    await auth.signIn();
    await enterGoogleMode();
  } catch (e) {
    ui.loginError = e.message || String(e);
    if (ui.screen === 'login') renderLogin(); else toast(ui.loginError);
  }
}

async function enterGoogleMode() {
  LS.set(MODE_KEY, 'google');
  setMode('google');
  store.authExpired = false;
  renderApp();
  await syncAll({ force: true, calendars: true });
}

async function enterDemoMode() {
  LS.set(MODE_KEY, 'demo');
  setMode('demo');
  renderApp();
  await syncAll({ force: true, calendars: true });
  toast('目前是示範模式，資料不會存到 Google');
}

async function logout() {
  auth.signOut();
  LS.del(MODE_KEY);
  clearAll();
  store.mode = null;
  closeSheet();
  ui.tab = 'calendar';
  renderLogin();
}

// ============================================================
// 主畫面
// ============================================================
function renderApp() {
  ui.screen = 'app';
  document.body.classList.add('app-mode');
  $app.innerHTML = `
  <div class="shell">
    <header class="topbar" id="topbar"></header>
    <div id="banner"></div>
    <main id="main"></main>
  </div>
  <div class="statusbar-shield" aria-hidden="true"></div>
  <div class="tabbar-fade" aria-hidden="true"></div>
  <nav class="tabbar" id="tabbar" aria-label="主要分頁"></nav>`;
  update();
}

function update() {
  if (ui.screen !== 'app') return;
  renderTopbar();
  renderBanner();
  renderMain();
  renderTabbar();
}

function renderTopbar() {
  const name = displayName();
  const title = ui.tab === 'calendar' ? `${ui.cursor.getFullYear()} 年 ${ui.cursor.getMonth() + 1} 月`
    : { activity: '動態', memo: '備忘錄', settings: '設定' }[ui.tab];
  document.getElementById('topbar').innerHTML = `
    <button class="who" data-action="open-switcher" aria-label="切換月份與日曆">
      <span class="avatar" aria-hidden="true">${esc(name.slice(0, 1))}</span>
      <span class="who-text">
        <span class="who-sub">${esc(name)}的行事曆${store.mode === 'demo' ? '（示範）' : ''}</span>
        <span class="who-title">${esc(title)}${ui.tab === 'calendar' ? I.chevDown : ''}</span>
      </span>
    </button>
    <div class="top-actions">
      <button class="icon-btn" data-action="sync" aria-label="立即同步" title="${store.lastSyncAt ? '上次同步 ' + hm(new Date(store.lastSyncAt)) : '同步'}">
        <span class="${store.syncing ? 'spin' : ''}" style="display:flex">${I.sync}</span>
      </button>
      <button class="icon-btn" data-action="search" aria-label="搜尋行程">${I.search}</button>
    </div>`;
}

function renderBanner() {
  const el = document.getElementById('banner');
  if (store.mode === 'google' && store.authExpired) {
    el.innerHTML = `<div class="banner" role="status"><span>Google 連線過期了，畫面先顯示上次的資料。</span><button class="btn small primary" data-action="reconnect">重新連線</button></div>`;
  } else if (store.netError && !navigator.onLine) {
    el.innerHTML = `<div class="banner" role="status"><span>目前離線，連上網路後會自動同步。</span></div>`;
  } else if (PREVIEW) {
    el.innerHTML = `<div class="banner preview" role="status"><span>這是 PR #${esc(PREVIEW)} 的預覽版，資料一樣是真的 Google 日曆喔。</span><a class="btn small ghost" href="../../">回正式版</a></div>`;
  } else {
    el.innerHTML = '';
  }
}

function renderTabbar() {
  const tab = (id, icon, label, badge = false) =>
    `<button class="tab" data-action="tab" data-tab="${id}" aria-label="${label}" title="${label}" ${ui.tab === id ? 'aria-current="page"' : ''}>${icon}<span class="tab-label">${label}</span>${badge ? '<span class="badge" aria-label="有新動態"></span>' : ''}</button>`;
  document.getElementById('tabbar').innerHTML =
    tab('calendar', I.cal, '行事曆') +
    tab('activity', I.bell, '動態', store.unseen > 0 && ui.tab !== 'activity') +
    `<button class="tab-add" data-action="new" aria-label="新增行程">${I.plus}</button>` +
    tab('memo', I.memo, '備忘錄') +
    tab('settings', I.gear, '設定');
}

function renderMain() {
  const main = document.getElementById('main');
  // 保留時間軸的捲動位置
  const sc = main.querySelector('.tg-scroll');
  if (sc) ui.tgScroll = sc.scrollTop;
  const oag = main.querySelector('.agenda-scroll');
  if (oag) ui.agScroll = oag.scrollTop; else ui.agKey = null;
  const odl = main.querySelector('.day-list');
  if (odl) ui.dayListScroll = odl.scrollTop;
  if (ui.tab === 'calendar') main.innerHTML = calendarTabHTML();
  else {
    const prev = main.querySelector('.page-scroll');
    const top = prev ? prev.scrollTop : 0;
    const html = ui.tab === 'activity' ? activityHTML() : ui.tab === 'memo' ? memoHTML() : settingsHTML();
    main.innerHTML = `<div class="page-scroll">${html}</div>`;
    if (prev && ui.lastTab === ui.tab) main.querySelector('.page-scroll').scrollTop = top;
  }
  const dl = main.querySelector('.day-list');
  if (dl && ui.lastTab === ui.tab && ui.dayListKey === ymd(ui.selected)) dl.scrollTop = ui.dayListScroll || 0;
  if (dl) {
    ui.dayListKey = ymd(ui.selected);
    dl.addEventListener('scroll', () => { ui.dayListScroll = dl.scrollTop; }, { passive: true });
  }
  // 清單檢視：換月份時捲到今天
  const ag = main.querySelector('.agenda-scroll');
  if (ag) {
    const k = ymd(startOfMonth(ui.cursor));
    if (ui.agKey !== k) { ui.agKey = k; const t = ag.querySelector('#ag-today'); ag.scrollTop = t ? t.offsetTop - 8 : 0; }
    else ag.scrollTop = ui.agScroll || 0;
    ag.addEventListener('scroll', () => { ui.agScroll = ag.scrollTop; }, { passive: true });
  }
  ui.lastTab = ui.tab;
  const nsc = main.querySelector('.tg-scroll');
  if (nsc) {
    if (ui.tgScroll == null) {
      const now = new Date();
      const h = ui.view !== 'month' ? Math.max(0, Math.min(now.getHours() - 1, 7)) : 7;
      ui.tgScroll = h * parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour-h') || 48);
    }
    nsc.scrollTop = ui.tgScroll;
    nsc.addEventListener('scroll', () => { ui.tgScroll = nsc.scrollTop; }, { passive: true });
  }
}

// ---------- 行事曆分頁 ----------
function calendarTabHTML() {
  const seg = (v, label) => `<button data-action="view" data-view="${v}" aria-pressed="${ui.view === v}">${label}</button>`;
  const body = ui.view === 'month' ? monthHTML()
    : ui.view === 'list' ? listViewHTML()
    : ui.view === 'week' ? timeGridHTML(Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(ui.cursor), i)))
      : timeGridHTML([ui.cursor]);
  const showList = ui.view === 'month' || (wide.matches && ui.view !== 'list');
  return `<div class="cal-tab">
    <div class="toolbar">
      <div class="seg" role="group" aria-label="檢視方式">${seg('month', '月')}${seg('week', '週')}${seg('day', '日')}${seg('list', '清單')}</div>
      <div class="pager">
        ${ui.view === 'month' && !wide.matches ? `<button class="icon-btn fold-btn" data-action="toggle-dots" aria-label="${monthDots() ? '展開月曆，顯示行程名稱' : '收合月曆，只顯示點點'}" title="${monthDots() ? '展開月曆' : '收合月曆'}">${monthDots() ? I.triDown : I.triUp}</button>` : ''}
        <button class="icon-btn" data-action="prev" aria-label="上一頁">${I.chevL}</button>
        <button class="today-btn" data-action="today">今天</button>
        <button class="icon-btn" data-action="next" aria-label="下一頁">${I.chevR}</button>
      </div>
    </div>
    <div class="cal-layout">
      <section class="card ${ui.view === 'month' ? 'month' : ui.view === 'list' ? 'agenda' : 'tg'} ${ui.view === 'day' ? 'days-1' : ''}" id="cal-surface" aria-label="行事曆">${body}</section>
      ${showList ? `<aside class="day-list" aria-live="polite">${dayListHTML(ui.selected)}</aside>` : ''}
    </div></div>`;
}

/** 把行程排進一週（或 N 天）的橫條車道 */
function layoutBars(rangeStart, nDays, events, maxLanes) {
  const rangeEnd = addDays(rangeStart, nDays);
  const segs = [];
  for (const ev of events) {
    const f = firstDayOf(ev), l = lastDayOf(ev);
    if (l < rangeStart || f >= rangeEnd) continue;
    const s = Math.max(0, dayDiff(rangeStart, f));
    const e = Math.min(nDays - 1, dayDiff(rangeStart, l));
    segs.push({ ev, col: s, span: e - s + 1, openL: f < rangeStart, openR: l >= rangeEnd });
  }
  // 節日先排（固定在最上面那一條），再排行程
  segs.sort((a, b) => (!!b.ev.hol - !!a.ev.hol) || (a.col - b.col) || (b.span - a.span) || (b.ev.allDay - a.ev.allDay) || (a.ev.start - b.ev.start));
  const lanes = [];
  const hidden = new Array(nDays).fill(0);
  const shown = [];
  for (const sg of segs) {
    let lane = lanes.findIndex((occ) => !occ.slice(sg.col, sg.col + sg.span).some(Boolean));
    if (lane < 0) { lane = lanes.length; lanes.push(new Array(nDays).fill(false)); }
    for (let c = sg.col; c < sg.col + sg.span; c++) lanes[lane][c] = true;
    sg.lane = lane;
    if (lane < maxLanes) shown.push(sg);
    else for (let c = sg.col; c < sg.col + sg.span; c++) hidden[c]++;
  }
  return { shown, hidden, laneCount: Math.min(lanes.length, maxLanes) };
}

// ---------- 直式清單檢視：整個月一天一天往下排 ----------
function listViewHTML() {
  const ms = startOfMonth(ui.cursor);
  const n = daysInMonth(ms);
  ensureRange(ms, addDays(ms, n));
  const today = startOfDay(new Date());
  let html = '<div class="agenda-scroll">';
  let any = false;
  for (let i = 0; i < n; i++) {
    const d = addDays(ms, i);
    const evs = sortPinned(plainOn(d));
    const st = stickersOn(d);
    const hols = holidaysOn(d);
    const isToday = sameDay(d, today);
    if (!evs.length && !st.length && !hols.length && !isToday) continue;
    any = true;
    const c = d.getDay();
    const off = hols.some((h) => h.off);
    html += `<div class="ag-day ${isToday ? 'is-today' : ''} ${d < today ? 'is-past' : ''}" ${isToday ? 'id="ag-today"' : ''}>
      <button class="ag-date" data-action="open-day" data-date="${ymd(d)}" aria-label="${mdw(d)}，看時間軸">
        <b class="${c === 0 || off ? 'sun' : c === 6 ? 'sat' : ''}">${d.getDate()}</b><span class="${c === 0 || off ? 'sun' : c === 6 ? 'sat' : ''}">${WD[c]}</span>
        ${st.length ? `<i aria-hidden="true">${st.slice(0, 2).map((e) => stickerHTML(e.sticker)).join('')}</i>` : ''}
      </button>
      <div class="ag-list">
        ${hols.map((h) => `<span class="hol-chip ${h.off ? 'off' : ''}">${I.flag}${esc(h.name)}</span>`).join('')}
        ${evs.map((ev) => evRowHTML(ev, d)).join('')}
        ${!evs.length && isToday ? '<p class="muted" style="margin:6px 0;font-size:14px">今天沒有行程 (⁠◍⁠•⁠ᴗ⁠•⁠◍⁠)</p>' : ''}
      </div></div>`;
  }
  if (!any) html += '<p class="empty">這個月還沒有行程</p>';
  return html + '</div>';
}

/** 釘選的行程排最前面 */
function sortPinned(evs) {
  return evs.slice().sort((a, b) => (b.pinned - a.pinned));
}
function evRowHTML(ev, day) {
  const st = evStyle(ev);
  return `<button class="ev-row" data-action="open-event" data-key="${esc(ev.key)}" style="background:${st.bg};color:${st.fg}">
      <span class="ev-time">${esc(timeLabel(ev, day))}</span>
      <span class="ev-title">${ev.pinned ? '<span aria-label="已釘選">📌</span> ' : ''}${esc(ev.title)}${ev.comments && ev.comments.length ? ` <span class="ev-badge" aria-label="${ev.comments.length} 則留言">💬${ev.comments.length}</span>` : ''}</span>
      ${I.arrow}
    </button>`;
}

/** 節日當成「假的全天行程」排進彩條（只顯示文字，點不下去） */
function holidayBars(from, nDays) {
  const out = [];
  for (let i = 0; i < nDays; i++) {
    const d = addDays(from, i);
    for (const h of holidaysOn(d)) {
      out.push({ hol: true, off: h.off, title: h.name, allDay: true, start: d, end: addDays(d, 1), key: 'hol|' + ymd(d) + h.name });
    }
  }
  return out;
}

function monthHTML() {
  const ms = startOfMonth(ui.cursor);
  const gs = startOfWeek(ms);
  // 比照 Moze：每個月固定顯示 6 排，換月時月曆高度不會跳動
  const weeks = 6;
  const ge = addDays(gs, weeks * 7);
  ensureRange(gs, ge);
  const all = eventsBetween(gs, ge);
  const evs = all.filter((e) => !e.sticker && !e.holiday).concat(holidayBars(gs, weeks * 7));
  const today = startOfDay(new Date());
  const rowH = monthRowHeight(weeks);
  const barTop = wide.matches ? 34 : 29;
  const barGap = wide.matches ? 22 : 19;
  const maxLanes = Math.max(1, Math.floor((rowH - barTop - 2) / barGap));
  const dots = monthDots();
  let html = `<div class="mv-head" aria-hidden="true">${weekOrder().map((i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${WD[i]}</span>`).join('')}</div>`;
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(gs, w * 7);
    const { shown, hidden } = dots ? { shown: [], hidden: [] } : layoutBars(ws, 7, evs, maxLanes);
    html += `<div class="mv-week${dots ? ' is-dots' : ''}" style="height:${rowH}px"><div class="mv-days">`;
    for (let c = 0; c < 7; c++) {
      const d = addDays(ws, c);
      const other = d.getMonth() !== ms.getMonth();
      const cls = ['mv-cell', other && 'is-other', sameDay(d, today) && 'is-today', sameDay(d, ui.selected) && 'is-selected'].filter(Boolean).join(' ');
      const n = plainOn(d).length;
      const st = stickersOn(d).map((e) => e.sticker);
      const off = holidaysOn(d).some((h) => h.off);
      const dow = d.getDay();
      html += `<button class="${cls}" data-action="pick-day" data-date="${ymd(d)}" aria-label="${d.getMonth() + 1} 月 ${d.getDate()} 日，${n ? n + ' 件行程' : '沒有行程'}" ${sameDay(d, ui.selected) ? 'aria-current="date"' : ''}>
        <span class="mv-num ${dow === 0 || off ? 'sun' : dow === 6 ? 'sat' : ''}">${d.getDate()}</span>
        ${st.length ? `<span class="mv-sticker" aria-hidden="true">${st.slice(0, 2).map(stickerHTML).join('')}</span>` : ''}
        ${hidden[c] ? `<span class="mv-more" aria-hidden="true">+${hidden[c]}</span>` : ''}
        ${dots ? dotsHTML(d) : ''}
      </button>`;
    }
    html += '</div>';
    for (const sg of shown) {
      const st = sg.ev.hol ? { bg: 'transparent', fg: sg.ev.off ? 'var(--sun)' : 'var(--muted)' } : evStyle(sg.ev);
      const past = !sg.ev.hol && lastDayOf(sg.ev) < today;
      const cls = ['mv-bar', sg.ev.hol && 'is-hol', sg.openL && 'open-l', sg.openR && 'open-r', past && 'is-past'].filter(Boolean).join(' ');
      html += `<span class="${cls}" aria-hidden="true" style="left:calc(${(sg.col * 100) / 7}% + 2px);width:calc(${(sg.span * 100) / 7}% - 4px);top:${barTop + sg.lane * barGap}px;background:${st.bg};color:${st.fg}">${sg.ev.pinned ? '📌' : ''}${esc(sg.ev.title)}</span>`;
    }
    html += '</div>';
  }
  return html;
}

// 精簡模式：每天最多 4 顆行程顏色點點，超過的不顯示（清單裡看得到）
function dotsHTML(d) {
  const evs = plainOn(d);
  if (!evs.length) return '';
  return `<span class="mv-dots" aria-hidden="true">${evs.slice(0, 4).map((e) => { const st = evStyle(e); return `<i style="--dot:${st.fg};--dot-dark:${st.bg}"></i>`; }).join('')}</span>`;
}

function dayListHTML(day) {
  const evs = plainOn(day);
  const stickers = stickersOn(day);
  const isToday = sameDay(day, new Date());
  const head = `${isToday ? '今天 ' : ''}${mdw(day)}${evs.length ? ` 有 ${evs.length} 件事` : ''}`;
  const hols = holidaysOn(day);
  let html = `<h2><span>${head}</span><span class="dl-actions">
    <button class="link-btn" data-action="sticker-picker" data-date="${ymd(day)}" aria-label="幫這天加貼圖">＋貼圖</button></span></h2>`;
  if (hols.length) {
    html += `<div class="hol-row">${hols.map((h) => `<span class="hol-chip ${h.off ? 'off' : ''}">${I.flag}${esc(h.name)}${h.off ? '（放假）' : ''}</span>`).join('')}</div>`;
  }
  if (stickers.length) {
    html += `<div class="sticker-row">${stickers.map((s) => `<button class="sticker-chip" data-action="open-event" data-key="${esc(s.key)}" aria-label="貼圖 ${esc(s.sticker)}，點一下可以刪除">${stickerHTML(s.sticker)}</button>`).join('')}</div>`;
  }
  if (!evs.length) {
    html += `<div class="empty">這天沒有行程，好好休息 (⁠◍⁠•⁠ᴗ⁠•⁠◍⁠)<br><button class="btn small primary" data-action="new" data-date="${ymd(day)}">${I.newI}新增行程</button></div>`;
    return html;
  }
  for (const ev of sortPinned(evs)) html += evRowHTML(ev, day);
  return html;
}

function timeGridHTML(days) {
  const n = days.length;
  const start = days[0], end = addDays(days[n - 1], 1);
  ensureRange(start, end);
  const allEvs = eventsBetween(start, end);
  const evs = allEvs.filter((e) => !e.sticker && !e.holiday);
  const today = startOfDay(new Date());
  const now = new Date();
  const hourH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour-h')) || 48;

  // 表頭
  let html = `<div class="tg-head" style="--n:${n}"><div></div>`;
  for (const d of days) {
    const c = d.getDay();
    const hols = holidaysOn(d);
    const off = hols.some((h) => h.off);
    html += `<button class="tg-dh ${sameDay(d, today) ? 'is-today' : ''} ${off ? 'is-off' : ''}" data-action="open-day" data-date="${ymd(d)}" aria-label="${mdw(d)}${hols.length ? '，' + esc(hols.map((h) => h.name).join('、')) : ''}" title="${esc(hols.map((h) => h.name).join('、'))}">
      <span class="${c === 0 || off ? 'sun' : c === 6 ? 'sat' : ''}">${WD[c]}</span><b>${d.getDate()}</b>${(() => { const st = stickersOn(d); return st.length ? `<i class="tg-sticker" aria-hidden="true">${st.slice(0, 2).map((e) => stickerHTML(e.sticker)).join('')}</i>` : ''; })()}</button>`;
  }
  html += '</div>';

  // 全天 / 跨天
  const top = evs.filter(isMultiDay).concat(holidayBars(start, n));
  const { shown, hidden, laneCount } = layoutBars(start, n, top, 3);
  const moreTotal = hidden.reduce((a, b) => a + b, 0);
  html += `<div class="tg-allday" style="--n:${n}"><div class="tg-allday-label">全天</div>
    <div class="tg-allday-lanes" style="height:${Math.max(1, laneCount) * 23 + 3 + (moreTotal ? 14 : 0)}px">`;
  for (const sg of shown) {
    if (sg.ev.hol) {
      html += `<span class="ad-bar is-hol ${sg.ev.off ? 'off' : ''}" style="left:calc(${(sg.col * 100) / n}% + 2px);width:calc(${(sg.span * 100) / n}% - 4px);top:${3 + sg.lane * 23}px">${esc(sg.ev.title)}</span>`;
      continue;
    }
    const st = evStyle(sg.ev);
    const cls = ['ad-bar', sg.openL && 'open-l', sg.openR && 'open-r'].filter(Boolean).join(' ');
    html += `<button class="${cls}" data-action="open-event" data-key="${esc(sg.ev.key)}" style="left:calc(${(sg.col * 100) / n}% + 2px);width:calc(${(sg.span * 100) / n}% - 4px);top:${3 + sg.lane * 23}px;background:${st.bg};color:${st.fg}">${esc(sg.ev.title)}</button>`;
  }
  if (moreTotal) html += `<span style="position:absolute;left:4px;bottom:0;font-size:10px;color:var(--muted)">還有 ${moreTotal} 件，切到月檢視查看</span>`;
  html += '</div></div>';

  // 時間軸
  html += `<div class="tg-scroll"><div class="tg-body" style="--n:${n}"><div class="tg-hours" aria-hidden="true">`;
  for (let h = 1; h < 24; h++) html += `<span style="top:${h * hourH}px">${pad(h)}:00</span>`;
  html += '</div>';
  for (const d of days) {
    const dayStart = d.getTime();
    const items = evs
      .filter((ev) => !isMultiDay(ev) && sameDay(firstDayOf(ev), d))
      .map((ev) => {
        const s = Math.max(0, (ev.start - dayStart) / 60000);
        const e = Math.min(1440, Math.max(s + 25, (ev.end - dayStart) / 60000));
        return { ev, s, e };
      });
    layoutColumns(items);
    html += `<div class="tg-col ${sameDay(d, today) ? 'is-today' : ''}" data-action="slot" data-date="${ymd(d)}" aria-label="${mdw(d)}，點空白處新增">`;
    for (const it of items) {
      const st = evStyle(it.ev);
      const w = 100 / it.ncol;
      const hpx = ((it.e - it.s) / 60) * hourH;
      html += `<button class="tg-ev" data-action="open-event" data-key="${esc(it.ev.key)}" style="top:${(it.s / 60) * hourH}px;height:${Math.max(20, hpx - 1)}px;left:calc(${it.col * w}% + 1px);width:calc(${w}% - 2px);background:${st.bg};color:${st.fg}">
        <b>${esc(it.ev.title)}</b>${hpx > 34 ? `<small>${hm(it.ev.start)} – ${hm(it.ev.end)}</small>` : ''}</button>`;
    }
    if (sameDay(d, now)) html += `<div class="tg-now" style="top:${((now.getHours() * 60 + now.getMinutes()) / 60) * hourH}px"></div>`;
    html += '</div>';
  }
  html += '</div></div>';
  return html;
}

/** 同一天重疊的行程分欄並排 */
function layoutColumns(items) {
  items.sort((a, b) => (a.s - b.s) || (b.e - a.e));
  const clusters = [];
  let cur = [], curEnd = -1;
  for (const it of items) {
    if (cur.length && it.s >= curEnd) { clusters.push(cur); cur = []; curEnd = -1; }
    cur.push(it);
    curEnd = Math.max(curEnd, it.e);
  }
  if (cur.length) clusters.push(cur);
  for (const cl of clusters) {
    const cols = [];
    for (const it of cl) {
      let c = cols.findIndex((endT) => endT <= it.s);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = it.e;
      it.col = c;
    }
    for (const it of cl) it.ncol = cols.length;
  }
}

// ---------- 動態分頁 ----------
function activityHTML() {
  const kinds = {
    new: { t: '新增了', bg: '#D9F2DF', fg: '#1E6B35', icon: I.newI },
    edit: { t: '更新了', bg: '#DCEBFF', fg: '#1F4E8C', icon: I.editI },
    delete: { t: '刪除了', bg: '#FFDDE6', fg: '#93244A', icon: I.trashI },
  };
  let html = '<div class="page"><section class="card section"><h2>別處的變動</h2>';
  if (!store.changes.length) {
    html += '<p class="muted">在 Google 日曆或其他裝置上新增、修改、刪除行程，同步後會出現在這裡。</p>';
  } else {
    html += '<div class="list">';
    for (const c of store.changes.slice(0, 40)) {
      const k = kinds[c.kind] || kinds.edit;
      html += `<div class="list-item"><span class="feed-icon" style="background:${k.bg};color:${k.fg}">${k.icon}</span>
        <span style="flex:1">${k.t}「${esc(c.title)}」</span><span class="muted" style="font-size:12px">${esc(relTime(c.at))}</span></div>`;
    }
    html += '</div>';
  }
  html += '</section>';
  const recent = Array.from(store.events.values()).filter((e) => e.updated && !e.memo && !e.holiday).sort((a, b) => (a.updated < b.updated ? 1 : -1)).slice(0, 30);
  if (recent.length) {
    html += '<section class="card section"><h2>最近更新的行程</h2><div class="list">';
    for (const ev of recent) {
      const st = evStyle(ev);
      html += `<button class="list-item" style="width:100%;text-align:left" data-action="open-event" data-key="${esc(ev.key)}">
        <span class="dot" style="background:${st.fg}"></span><span class="li-main"><span class="li-title">${esc(ev.title)}</span><span class="li-sub">${firstDayOf(ev).getFullYear() !== new Date().getFullYear() ? firstDayOf(ev).getFullYear() + '/' : ''}${esc(whenText(ev))}</span></span>
        <span class="muted" style="font-size:12px">${esc(relTime(ev.updated))}</span></button>`;
    }
    html += '</div></section>';
  }
  return html + '</div>';
}

// ---------- 備忘錄分頁 ----------
// 內容格式：一般文字＋「☐ 項目」「☑ 項目」勾選清單
function parseMemo(desc) {
  const items = [], note = [];
  for (const line of htmlToText(desc).split('\n')) {
    const m = /^\s*([☐☑✅□■]|\[( |x|X)\])\s*(.*)$/.exec(line);
    if (m) items.push({ done: m[1] === '☑' || m[1] === '✅' || m[1] === '■' || /x/i.test(m[2] || ''), text: m[3] });
    else note.push(line);
  }
  return { items, note: note.join('\n').trim() };
}
function buildMemo(note, items) {
  const lines = [];
  if (note.trim()) lines.push(note.trim());
  for (const it of items) if (it.text.trim()) lines.push(`${it.done ? '☑' : '☐'} ${it.text.trim()}`);
  return lines.join('\n');
}

function memoHTML() {
  if (!store.memosLoaded && !store.memos.length) loadMemos();
  const writable = store.calendars.filter((c) => c.writable && c.visible);
  let html = `<div class="page">
    <form class="card section memo-quick" id="memo-quick">
      <label class="sr-only" for="memo-quick-input">新增備忘錄</label>
      <input id="memo-quick-input" maxlength="200" placeholder="快速記一筆，按 Enter 新增" autocomplete="off" enterkeyhint="done">
      <button type="submit" class="btn primary small">${I.newI}新增</button>
      <button type="button" class="btn ghost small" data-action="memo-new">清單</button>
    </form>`;
  if (!store.memos.length) {
    html += `<section class="card section" style="text-align:center;padding:30px 20px">
      <div style="color:var(--coral)" aria-hidden="true">${svg('<path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/>', 44, 1.8)}</div>
      <h2>${store.memosLoaded ? '還沒有備忘錄' : '讀取中…'}</h2>
      <p class="muted">購物清單、想去的地方、還沒決定日期的事，都可以先記在這裡 (⁠◍⁠•⁠ᴗ⁠•⁠◍⁠)<br>日期確定後按「排進行事曆」就會變成行程。</p></section>`;
  }
  for (const m of store.memos) {
    const cal = calById(m.calId);
    const { items, note } = parseMemo(m.description);
    const done = items.filter((i) => i.done).length;
    const canEdit = cal ? cal.writable : false;
    html += `<section class="card section memo-card">
      <div class="memo-head">
        <h2>${m.pinned ? '📌 ' : ''}${esc(m.title)}</h2>
        ${cal ? `<span class="memo-cal"><span class="dot" style="background:${esc(cal.color)}"></span>${esc(cal.name)}</span>` : ''}
      </div>
      ${note ? `<p class="memo-note">${linkify(note)}</p>` : ''}
      ${items.length ? `<div class="memo-items">${items.map((it, i) => `<label class="memo-item ${it.done ? 'done' : ''}">
        <input type="checkbox" data-action="memo-check" data-key="${esc(m.key)}" data-i="${i}" ${it.done ? 'checked' : ''} ${canEdit ? '' : 'disabled'}>
        <span>${esc(it.text)}</span></label>`).join('')}</div>
        <p class="muted memo-count">完成 ${done} / ${items.length}</p>` : ''}
      ${m.comments.length ? `<p class="muted memo-count">💬 ${m.comments.length} 則留言</p>` : ''}
      <div class="memo-actions">
        <button class="link-btn" data-action="memo-edit" data-key="${esc(m.key)}">${canEdit ? '編輯' : '查看'}</button>
        ${canEdit ? `<button class="link-btn" data-action="memo-schedule" data-key="${esc(m.key)}">排進行事曆</button>` : ''}
      </div>
    </section>`;
  }
  if (!writable.length && store.calendars.length) html += '<p class="muted" style="text-align:center">沒有可以寫入的日曆，只能查看。</p>';
  return html + '<p class="muted" style="text-align:center;font-size:12px">備忘錄存在 Google 日曆裡（2000/1/1 那天），共用日曆的人也看得到。</p></div>';
}

function openMemoEditor(m) {
  const isNew = !m;
  const writable = store.calendars.filter((c) => c.writable);
  if (isNew && !writable.length) { toast('沒有可以寫入的日曆'); return; }
  const cal = m && calById(m.calId);
  const canEdit = isNew || (cal ? cal.writable : false);
  const { items, note } = m ? parseMemo(m.description) : { items: [], note: '' };
  const def = defaultCalendar();
  const sheet = openSheet(`<form class="sheet-body" id="memo-editor" novalidate>
    <h2>${isNew ? '新增備忘錄' : canEdit ? '編輯備忘錄' : '備忘錄'}</h2>
    <label class="field">標題<input name="title" maxlength="200" required value="${esc(m ? m.title : '')}" placeholder="例如：週末採買" ${canEdit ? '' : 'readonly'}></label>
    <label class="field">勾選清單（一行一項）<textarea name="items" rows="5" placeholder="牛奶\n雞蛋\n衛生紙" ${canEdit ? '' : 'readonly'}>${esc(items.map((i) => i.text).join('\n'))}</textarea></label>
    <label class="field">備註<textarea name="note" rows="2" ${canEdit ? '' : 'readonly'}>${esc(note)}</textarea></label>
    ${isNew && writable.length > 1 ? `<label class="field">放在哪個日曆（共用日曆的話對方也看得到）
      <select name="cal">${writable.map((c) => `<option value="${esc(c.id)}" ${def && c.id === def.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    ${m ? commentsHTML(m, canEdit) : ''}
    <p class="form-error" role="alert" id="memo-error"></p>
    ${canEdit ? `<div class="sheet-actions sticky-foot">
      ${m ? `<button type="button" class="btn danger" data-action="memo-delete" data-key="${esc(m.key)}">${I.trashI}刪除</button>
        <button type="button" class="btn ghost" data-action="memo-pin" data-key="${esc(m.key)}">${m.pinned ? '取消釘選' : '📌 釘選'}</button>` : '<button type="button" class="btn ghost" data-action="close-sheet">取消</button>'}
      <button type="submit" class="btn primary">儲存</button>
    </div>` : ''}
  </form>`, isNew ? '新增備忘錄' : '備忘錄');
  const f = sheet.querySelector('#memo-editor');
  if (isNew) setTimeout(() => f.elements.namedItem('title').focus(), 250);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canEdit) return;
    const err = sheet.querySelector('#memo-error');
    const title = f.elements.namedItem('title').value.trim();
    if (!title) { err.textContent = '請輸入標題'; return; }
    // 保留原本已勾選的項目
    const doneSet = new Set(items.filter((i) => i.done).map((i) => i.text.trim()));
    const newItems = f.elements.namedItem('items').value.split('\n').map((t) => t.replace(/^\s*[-*•☐☑]\s*/, '').trim()).filter(Boolean)
      .map((t) => ({ text: t, done: doneSet.has(t) }));
    const desc = buildMemo(f.elements.namedItem('note').value, newItems);
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (isNew) {
        const sel = f.elements.namedItem('cal');
        await createMemo(sel ? sel.value : def.id, title, desc);
      } else {
        await updateMemo(m, { summary: title, description: desc });
      }
      closeSheet();
      toast(isNew ? '記下來了 (⁠≧⁠▽⁠≦⁠)' : '已儲存');
    } catch (e2) {
      err.textContent = actionErrorText(e2);
      btn.disabled = false;
      if (e2 && e2.name === 'AuthError') onAuthExpired();
    }
  });
}

async function quickMemo(input) {
  const title = input.value.trim();
  if (!title) return;
  const def = defaultCalendar();
  if (!def) return toast('沒有可以寫入的日曆');
  input.disabled = true;
  try {
    await createMemo(def.id, title, '');
    toast('記下來了 (⁠≧⁠▽⁠≦⁠)');
    renderMain(); // 輸入框有焦點時不會自動重畫，這裡手動重畫
    const ni = document.getElementById('memo-quick-input');
    if (ni) ni.focus();
    return;
  } catch (e) { handleActionError(e); }
  input.disabled = false;
  input.focus();
}

async function toggleMemoItem(cb) {
  const m = memoByKey(cb.dataset.key);
  if (!m) return;
  const { items, note } = parseMemo(m.description);
  const i = Number(cb.dataset.i);
  if (!items[i]) return;
  items[i].done = cb.checked;
  cb.closest('.memo-item').classList.toggle('done', cb.checked);
  try { await updateMemo(m, { description: buildMemo(note, items) }); }
  catch (e) { cb.checked = !cb.checked; handleActionError(e); }
}

// 排進行事曆：打開新增行程（內容帶入），存好後把備忘錄刪掉
function scheduleMemo(m) {
  const { items, note } = parseMemo(m.description);
  const desc = buildMemo(note, items);
  openEditor(null, {
    copyFrom: { title: m.title, description: desc, location: '', colorId: null, calId: m.calId, allDay: false, reminders: null,
      start: (() => { const d = new Date(ui.selected); d.setHours(9, 0, 0, 0); return d; })(),
      end: (() => { const d = new Date(ui.selected); d.setHours(10, 0, 0, 0); return d; })() },
    heading: '排進行事曆',
    onSaved: async () => { try { await deleteMemo(m); } catch (e) { handleActionError(e); } },
  });
}

// ---------- 留言 ----------
function commentsHTML(ev, canWrite) {
  const me = displayName();
  return `<div class="comments" data-key="${esc(ev.key)}">
    <h3>💬 留言${ev.comments.length ? `（${ev.comments.length}）` : ''}</h3>
    ${ev.comments.map((c) => `<div class="comment">
      <span class="avatar sm" aria-hidden="true">${esc((c.name || '?').slice(0, 1))}</span>
      <div class="comment-body"><b>${esc(c.name || '某人')}</b><span class="muted">${c.at ? esc(relTime(new Date(c.at).toISOString())) : ''}</span>
        <p>${linkify(c.text)}</p>
        ${canWrite && c.name === me ? `<button type="button" class="link-btn" data-action="comment-del" data-key="${esc(ev.key)}" data-ckey="${esc(c.key)}">刪除</button>` : ''}
      </div></div>`).join('')}
    ${canWrite ? `<div class="comment-new">
      <input class="comment-input" maxlength="280" placeholder="留言給一起看這個日曆的人…" aria-label="留言內容" enterkeyhint="send">
      <button type="button" class="btn primary small" data-action="comment-add" data-key="${esc(ev.key)}">送出</button>
    </div>` : ''}
  </div>`;
}

// 留言／釘選改完後，原地更新面板
function findAny(key) { return store.events.get(key) || memoByKey(key); }
function refreshDetail(key) {
  if (memoByKey(key)) return openMemoEditor(memoByKey(key));
  const ev = store.events.get(key);
  if (ev) openEvent(key);
}
async function addCommentFrom(btn) {
  const ev = findAny(btn.dataset.key);
  const input = btn.closest('.comment-new').querySelector('.comment-input');
  const text = input.value.trim();
  if (!ev || !text) return;
  btn.disabled = true; input.disabled = true;
  try {
    const nev = await addComment(ev, displayName(), text);
    refreshDetail(nev ? nev.key : ev.key);
    setTimeout(() => { const c = document.querySelector('.sheet .comments'); if (c) c.scrollIntoView({ block: 'end' }); }, 50);
  } catch (e) { btn.disabled = false; input.disabled = false; handleActionError(e); }
}

function settingsHTML() {
  const mode = store.mode === 'demo' ? '示範模式（資料不會存到 Google）' : 'Google 日曆';
  const cals = store.calendars.map((c) => `
    <label class="list-item" style="cursor:pointer">
      <span class="dot" style="background:${esc(c.color)}"></span>
      <span style="flex:1">${esc(c.name)}${c.primary ? ' <span class="muted">（Google 主要）</span>' : ''}${defaultCalendar() && defaultCalendar().id === c.id ? ' <span class="def-tag">預設</span>' : ''}${c.writable ? '' : ' <span class="muted">（唯讀）</span>'}</span>
      <input type="checkbox" class="switch" data-action="toggle-cal" data-cal="${esc(c.id)}" ${c.visible ? 'checked' : ''} aria-label="顯示 ${esc(c.name)}">
    </label>`).join('');
  return `<div class="page">
    <section class="card section"><h2>帳號與同步</h2>
      <div class="kv">
        <span class="muted">資料來源</span><span>${mode}</span>
        <span class="muted">上次同步</span><span>${store.lastSyncAt ? esc(mdw(new Date(store.lastSyncAt)) + ' ' + hm(new Date(store.lastSyncAt)) + ':' + pad(new Date(store.lastSyncAt).getSeconds())) : '還沒同步'}</span>
        <span class="muted">自動同步</span><span>切回 App 時立即同步，開著時每 ${Math.round(SYNC_MS / 1000)} 秒一次</span>
      </div>
      ${store.netError ? `<p class="form-error">上次同步失敗：${esc(store.netError)}</p>` : ''}
      <div class="sheet-actions">
        <button class="btn ghost" data-action="sync">立即同步</button>
        <button class="btn danger" data-action="logout">${store.mode === 'demo' ? '離開示範' : '登出'}</button>
      </div>
    </section>
    <section class="card section"><h2>要顯示的日曆</h2>
      <div class="list">${cals || '<p class="muted">同步後會列出您的 Google 日曆</p>'}</div>
      ${store.calendars.filter((c) => c.writable).length > 1 ? `<label class="field" style="margin-top:8px">新增行程、貼圖、備忘錄時預設放在
        <select data-action="set-default-cal">${store.calendars.filter((c) => c.writable).map((c) => `<option value="${esc(c.id)}" ${defaultCalendar() && defaultCalendar().id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </label>` : ''}
    </section>
    <section class="card section"><h2>主題顏色</h2>
      <div class="theme-pick" role="group" aria-label="主題顏色">${THEMES.map((t) => `<button data-action="set-theme" data-theme="${t.id}" aria-pressed="${currentTheme === t.id}">
        <span class="theme-dots" aria-hidden="true">${t.dots.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${esc(t.name)}</button>`).join('')}</div>
    </section>
    <section class="card section"><h2>顯示設定</h2>
      <label class="switch-row">一週從星期一開始<input type="checkbox" class="switch" data-action="week-start" ${getWeekStart() === 1 ? 'checked' : ''}></label>
      <label class="switch-row">手機月曆只顯示點點（下方清單看更多）<input type="checkbox" class="switch" data-action="month-dots" ${monthDotsPref() ? 'checked' : ''}></label>
      <label class="switch-row">顯示台灣國定假日與節日<input type="checkbox" class="switch" data-action="toggle-holidays" ${holidaysEnabled() ? 'checked' : ''}></label>
      <p class="muted" style="font-size:13px">假日資料來自 Google 公開的「台灣節日」日曆，放假的日子日期會變紅色。</p>
    </section>
    <section class="card section"><h2>顏色名稱</h2>
      <p class="muted" style="font-size:13px">顏色跟 Google 日曆的「活動顏色」一模一樣，在 Google 日曆上色的行程，這裡也會顯示同一種顏色。可以幫每個顏色取名字（例如 藍莓＝工作）。</p>
      <div class="color-labels">${COLOR_ORDER.map((id) => `<label class="color-label">
        <span class="color-swatch" style="background:${COLORS[id].bg};color:${COLORS[id].fg}">${COLORS[id].google}</span>
        <input data-color-id="${id}" maxlength="8" value="${esc(colorLabel(id))}" aria-label="${COLORS[id].google} 的名稱"></label>`).join('')}</div>
      <p class="muted" style="font-size:13px">沒上色的行程會用所屬日曆的顏色；日曆顏色在 Google 日曆裡改，同步後這裡也會變。</p>
      <div class="sheet-actions"><button class="btn ghost" data-action="save-colors">儲存顏色名稱</button></div>
    </section>
    <section class="card section"><h2>個人化</h2>
      <label class="field">顯示名稱（左上角頭像與標題）
        <input id="name-input" maxlength="12" value="${esc(displayName())}">
      </label>
      <div class="sheet-actions"><button class="btn ghost" data-action="save-name">儲存名稱</button></div>
    </section>
    <details class="card section advanced" ${ui.advOpen ? 'open' : ''}><summary>進階：Google 連線設定</summary>
      <p class="muted" style="font-size:13px">一般不需要動這裡，只有換新的 Google 用戶端 ID 時才會用到。</p>
      <label class="field">Google 用戶端 ID
        <input id="cid-setting" autocomplete="off" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com" value="${esc(auth.getClientId())}">
      </label>
      <p class="muted" style="font-size:13px">在 Google Cloud Console 建立用戶端 ID 時，要登記這兩個網址：</p>
      <div class="kv">
        <span class="muted">JavaScript 來源</span><code>${esc(auth.jsOrigin())}</code>
        <span class="muted">重新導向 URI</span><code>${esc(auth.redirectUri())}</code>
      </div>
      <div class="sheet-actions"><button class="btn ghost" data-action="save-cid">儲存用戶端 ID</button></div>
    </details>
    <p class="muted" style="text-align:center;font-size:12px">小葉子日曆 v${APP_VERSION}</p>
  </div>`;
}

// ============================================================
// 彈出面板
// ============================================================
let sheetCleanup = null;
function openSheet(html, label) {
  closeSheet();
  $sheetRoot.innerHTML = `<div class="sheet-backdrop" data-action="backdrop">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="sheet-scroll"><div class="sheet-handle" aria-hidden="true"></div>${html}</div></div></div>`;
  const prevFocus = document.activeElement;
  const sheet = $sheetRoot.querySelector('.sheet');
  const onKey = (e) => { if (e.key === 'Escape') closeSheet(); };
  document.addEventListener('keydown', onKey);
  const first = sheet.querySelector('input:not([type=hidden]), button, select, textarea');
  if (first && wide.matches) first.focus();
  sheetCleanup = () => { document.removeEventListener('keydown', onKey); if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ } };
  return sheet;
}
function closeSheet() {
  if (!$sheetRoot.innerHTML) return;
  $sheetRoot.innerHTML = '';
  if (sheetCleanup) { const f = sheetCleanup; sheetCleanup = null; f(); }
}

// ---------- 行程詳情 ----------
function htmlToText(s) {
  if (!s || !/[<&]/.test(s)) return s || '';
  const doc = new DOMParser().parseFromString(s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n'), 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

function openEvent(key) {
  const ev = store.events.get(key);
  if (!ev) { toast('找不到這個行程，可能已經被刪除'); return; }
  const cal = calById(ev.calId);
  if (ev.sticker) {
    const canEdit = cal ? cal.writable : true;
    return openSheet(`<div class="sheet-body" style="align-items:center;text-align:center">
      <div class="sticker-big" aria-hidden="true">${stickerHTML(ev.sticker)}</div>
      <h2 style="margin:0">${esc(mdw(firstDayOf(ev)))} 的貼圖</h2>
      ${cal ? `<p class="muted" style="margin:0">放在「${esc(cal.name)}」</p>` : ''}
      ${canEdit ? `<div class="sheet-actions" style="width:100%"><button class="btn ghost" data-action="close-sheet">留著</button>
        <button class="btn danger" data-action="delete-event" data-key="${esc(ev.key)}">${I.trashI}拿掉貼圖</button></div>` : ''}
    </div>`, '貼圖');
  }
  const st = evStyle(ev);
  const writable = cal ? cal.writable : true;
  const desc = htmlToText(ev.description);
  const rem = reminderText(ev);
  const sheet = openSheet(`
    <div class="sheet-body">
      <div class="detail-top"><span class="detail-chip" style="background:${st.bg};color:${st.fg}">${esc(st.label)}</span>
        ${writable ? `<button class="pin-btn ${ev.pinned ? 'on' : ''}" data-action="pin-event" data-key="${esc(ev.key)}" aria-pressed="${ev.pinned}">📌 ${ev.pinned ? '已釘選' : '釘選'}</button>` : ''}</div>
      <h2 class="detail-title">${esc(ev.title)}</h2>
      <div class="detail-row">${I.clock}<span>${esc(whenText(ev))}</span></div>
      ${ev.recurring ? `<div class="detail-row">${I.repeat}<span>重複行程</span></div>` : ''}
      ${rem ? `<div class="detail-row">${I.bell18}<span>${esc(rem)}</span></div>` : ''}
      ${cal ? `<div class="detail-row">${I.book}<span>${esc(cal.name)}</span></div>` : ''}
      ${ev.location ? `<div class="detail-row">${I.pin}<span>${esc(ev.location)} <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.location)}" target="_blank" rel="noopener">地圖</a></span></div>` : ''}
      ${desc ? `<div class="detail-row">${I.text}<span class="detail-desc">${linkify(desc)}</span></div>` : ''}
      ${writable ? `<div class="sheet-actions">
        <button class="btn danger" data-action="delete-event" data-key="${esc(ev.key)}">${I.trashI}刪除</button>
        <button class="btn ghost" data-action="copy-event" data-key="${esc(ev.key)}">${I.copyI}複製</button>
        <button class="btn primary" data-action="edit-event" data-key="${esc(ev.key)}">${I.editI}編輯</button>
      </div>` : `<div class="note">這個日曆是唯讀的，只能查看。</div>
        <div class="sheet-actions"><button class="btn ghost" data-action="copy-event" data-key="${esc(ev.key)}">${I.copyI}複製到我的日曆</button></div>`}
      ${commentsHTML(ev, writable)}
      ${store.mode === 'google' && ev.htmlLink ? `<a href="${esc(ev.htmlLink)}" target="_blank" rel="noopener" style="text-align:center;font-size:14px">在 Google 日曆開啟</a>` : ''}
    </div>`, '行程詳情');
  return sheet;
}

// 備註裡的網址變成可以點的連結
function linkify(text) {
  return esc(text).replace(/https?:\/\/[^\s<>"']+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
}

async function onDeleteClick(btn) {
  const ev = store.events.get(btn.dataset.key);
  if (!ev) return closeSheet();
  // 重複行程：先問要刪這一次還是全部
  if (ev.recurring && !btn.dataset.scope) {
    const box = btn.closest('.sheet-body');
    if (box.querySelector('.scope-choice')) return;
    box.insertAdjacentHTML('beforeend', `<div class="scope-choice note">這是重複行程，要刪除哪些？
      <div class="sheet-actions">
        <button class="btn danger small" data-action="delete-event" data-scope="one" data-key="${esc(ev.key)}">只刪這一次</button>
        <button class="btn danger small" data-action="delete-event" data-scope="all" data-key="${esc(ev.key)}">刪除全部</button>
      </div></div>`);
    box.querySelector('.scope-choice').scrollIntoView({ block: 'nearest' });
    return;
  }
  const label = btn.innerHTML;
  if (!btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.innerHTML = '再點一次確認';
    setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.innerHTML = label; } }, 4000);
    return;
  }
  btn.disabled = true;
  btn.textContent = '刪除中…';
  try {
    if (btn.dataset.scope === 'all') await deleteSeries(ev); else await deleteEvent(ev);
    closeSheet();
    toast(btn.dataset.scope === 'all' ? `已刪除整串「${ev.title}」` : `已刪除「${ev.title}」`);
  } catch (e) {
    handleActionError(e);
    btn.disabled = false;
    btn.classList.remove('armed');
    btn.innerHTML = btn.dataset.scope === 'all' ? '刪除全部' : btn.dataset.scope === 'one' ? '只刪這一次' : I.trashI + '刪除';
  }
}

// ---------- 提醒與重複 ----------
const REMIND_TIMED = [[0, '準時'], [5, '5 分鐘前'], [10, '10 分鐘前'], [15, '15 分鐘前'], [30, '30 分鐘前'], [60, '1 小時前'], [120, '2 小時前'], [1440, '1 天前'], [2880, '2 天前'], [10080, '1 週前']];
const REMIND_ALLDAY = [[-540, '當天早上 9 點'], [900, '前一天早上 9 點'], [180, '前一天晚上 9 點'], [2340, '2 天前早上 9 點'], [9540, '1 週前早上 9 點']];
function minutesText(m, allDay) {
  const hit = (allDay ? REMIND_ALLDAY : REMIND_TIMED).find(([v]) => v === m);
  if (hit) return hit[1];
  if (m % 1440 === 0) return `${m / 1440} 天前`;
  if (m % 60 === 0) return `${m / 60} 小時前`;
  return `${m} 分鐘前`;
}
function reminderText(ev) {
  if (ev.reminders === null || ev.reminders === undefined) return '';
  if (!ev.reminders.length) return '不提醒';
  return '提醒：' + ev.reminders.map((m) => minutesText(m, ev.allDay)).join('、');
}
function remindRowHTML(allDay, v, removable) {
  return `<div class="remind-row"><select name="remind" aria-label="提醒時間">${removable ? reminderOptions(allDay, v).replace(/<option value="(none)?"[^>]*>[^<]*<\/option>/g, '') : reminderOptions(allDay, v)}</select>
    ${removable ? '<button type="button" class="icon-btn small-x" data-action="del-remind" aria-label="移除這個提醒">✕</button>' : ''}</div>`;
}
// 第一個提醒選了「時間」才能再加，最多 3 個
function syncRemindAdd(root) {
  const rows = root.querySelectorAll('select[name=remind]');
  const btn = root.querySelector('.add-remind');
  if (btn) btn.hidden = rows.length >= 3 || !/^\d+$/.test(rows[0].value);
}
function reminderOptions(allDay, current) {
  // current：'' = 日曆預設、'none' = 不提醒、數字字串 = 分鐘
  const list = (allDay ? REMIND_ALLDAY : REMIND_TIMED).filter(([v]) => v >= 0);
  const opts = [['', '日曆預設'], ['none', '不提醒'], ...list.map(([v, t]) => [String(v), t])];
  if (current && !opts.some(([v]) => v === current)) opts.push([current, minutesText(Number(current), allDay)]);
  return opts.map(([v, t]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${esc(t)}</option>`).join('');
}
// 重複選項跟著開始日期變，例如「每週三」「每月第 1 個星期三」「每月 2 日」
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function nthOfMonth(d) {
  const n = Math.ceil(d.getDate() / 7);
  const isLast = addDays(d, 7).getMonth() !== d.getMonth();
  return { n, isLast };
}
function repeatOptions(d, current) {
  if (isNaN(d)) d = startOfDay(new Date());
  const w = WD[d.getDay()];
  const { n, isLast } = nthOfMonth(d);
  const opts = [['', '不重複'], ['DAILY', '每天'], ['WEEKLY', `每週${w}`], ['BIWEEKLY', `每兩週的週${w}`], ['WEEKDAYS', '每個平日（一～五）'],
    ['MONTHLY', `每月 ${d.getDate()} 日`], ['MONTHLY_NTH', `每月第 ${n} 個星期${w}`]];
  if (isLast) opts.push(['MONTHLY_LAST', `每月最後一個星期${w}`]);
  opts.push(['YEARLY', `每年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`]);
  if (current === 'MONTHLY_LAST' && !isLast) current = 'MONTHLY_NTH';
  return opts.map(([v, t]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${esc(t)}</option>`).join('');
}
function buildRRule(kind, untilStr, allDay, startDay) {
  if (!kind) return null;
  const d = startDay && !isNaN(startDay) ? startDay : startOfDay(new Date());
  const bd = BYDAY[d.getDay()];
  let r = {
    DAILY: 'FREQ=DAILY', WEEKDAYS: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', WEEKLY: 'FREQ=WEEKLY', BIWEEKLY: 'FREQ=WEEKLY;INTERVAL=2',
    MONTHLY: 'FREQ=MONTHLY', MONTHLY_NTH: `FREQ=MONTHLY;BYDAY=${nthOfMonth(d).n}${bd}`, MONTHLY_LAST: `FREQ=MONTHLY;BYDAY=-1${bd}`, YEARLY: 'FREQ=YEARLY',
  }[kind];
  if (!r) return null;
  const u = parseYmd(untilStr);
  if (!isNaN(u)) {
    if (allDay) r += `;UNTIL=${ymd(u).replace(/-/g, '')}`;
    else {
      const end = new Date(u.getFullYear(), u.getMonth(), u.getDate(), 23, 59, 59);
      r += `;UNTIL=${end.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
    }
  }
  return ['RRULE:' + r];
}

// ---------- 新增 / 編輯 / 複製 ----------
function openEditor(ev, preset = {}) {
  const isNew = !ev;
  const src = ev || preset.copyFrom || null; // 複製：用原本的內容當底稿
  const isCopy = isNew && !!preset.copyFrom;
  const writableCals = store.calendars.filter((c) => c.writable);
  if (isNew && !writableCals.length) { toast('沒有可以寫入的日曆'); return; }
  let start, end, allDay;
  if (src) {
    allDay = src.allDay;
    start = src.start;
    end = src.allDay ? lastDayOf(src) : src.end;
  } else {
    allDay = !!preset.allDay;
    const base = preset.date || ui.selected || startOfDay(new Date());
    if (preset.start) start = preset.start;
    else {
      const now = new Date();
      start = new Date(base);
      start.setHours(sameDay(base, now) ? Math.min(23, now.getHours() + 1) : 9, 0, 0, 0);
    }
    end = allDay ? startOfDay(start) : addMinutes(start, 60);
  }
  const srcCal = src && calById(src.calId);
  const defCal = isCopy && srcCal && srcCal.writable ? srcCal : defaultCalendar();
  const color0 = src && src.colorId && COLORS[src.colorId] ? src.colorId : '';
  const baseCal = ev ? calById(ev.calId) : defCal;
  const calStyle = styleOf({ colorId: null }, baseCal);
  const desc0 = src ? htmlToText(src.description) : '';
  // 提醒可以有好幾個：初始值 [''] = 日曆預設、['none'] = 不提醒、['10','1440'] = 自訂
  const rems0 = !src || src.reminders === null || src.reminders === undefined ? [''] : src.reminders.length ? src.reminders.map(String) : ['none'];
  const isSeries = !!(ev && ev.recurring);
  const title = preset.heading || (isCopy ? '複製行程' : isNew ? '新增行程' : '編輯行程');
  const sheet = openSheet(`
    <form class="sheet-body" id="editor" novalidate>
      <h2>${title}</h2>
      <label class="field">標題
        <input name="title" maxlength="200" required placeholder="要做什麼呢？" value="${esc(src ? (src.title === '（無標題）' ? '' : src.title) : '')}" autocomplete="off">
      </label>
      ${isSeries ? `<fieldset class="cats scope"><legend>這是重複行程，要修改哪些？</legend>
        <label class="cat-chip"><input type="radio" name="scope" value="one" checked><span>只改這一次</span></label>
        <label class="cat-chip"><input type="radio" name="scope" value="all"><span>全部一起改</span></label>
      </fieldset>` : ''}
      <label class="switch-row">全天<input type="checkbox" class="switch" name="allDay" ${allDay ? 'checked' : ''}></label>
      <div class="field">開始
        <div class="field-row ${allDay ? 'all-day' : ''}">
          <input type="date" name="sd" value="${ymd(start)}" aria-label="開始日期" required>
          <input type="time" name="st" value="${hm(start)}" aria-label="開始時間" step="300" ${allDay ? 'hidden' : ''}>
        </div>
      </div>
      <div class="field">結束
        <div class="field-row ${allDay ? 'all-day' : ''}">
          <input type="date" name="ed" value="${ymd(end)}" aria-label="結束日期" required>
          <input type="time" name="et" value="${hm(end)}" aria-label="結束時間" step="300" ${allDay ? 'hidden' : ''}>
        </div>
      </div>
      ${isSeries ? '' : `<div class="field-row two">
        <label class="field">重複<select name="repeat">${repeatOptions(start, '')}</select></label>
        <label class="field" id="until-field" hidden>重複到（可不填）<input type="date" name="until" aria-label="重複到哪一天"></label>
      </div>`}
      <div class="field">提醒
        <div class="remind-list" id="remind-list">${rems0.map((v, i) => remindRowHTML(allDay, v, i > 0)).join('')}</div>
        <button type="button" class="link-btn add-remind" data-action="add-remind" ${rems0.length >= 3 || !/^\d+$/.test(rems0[0]) ? 'hidden' : ''}>＋再加一個提醒</button>
      </div>
      <fieldset class="cats"><legend>顏色</legend>
        <label class="cat-chip" style="color:${calStyle.fg}"><input type="radio" name="cat" value="" ${color0 === '' ? 'checked' : ''}><span style="background:${calStyle.bg}">日曆預設</span></label>
        ${COLOR_ORDER.map((id) => `<label class="cat-chip" style="color:${COLORS[id].fg}"><input type="radio" name="cat" value="${id}" ${id === color0 ? 'checked' : ''}><span style="background:${COLORS[id].bg}">${esc(colorLabel(id))}</span></label>`).join('')}
      </fieldset>
      ${isNew && writableCals.length > 1 ? `<label class="field">放在哪個日曆
        <select name="cal">${writableCals.map((c) => `<option value="${esc(c.id)}" ${defCal && c.id === defCal.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </label>` : ''}
      <label class="field">地點<input name="location" maxlength="300" value="${esc(src ? src.location : '')}" autocomplete="off"></label>
      <label class="field">備註<textarea name="description" rows="3" maxlength="4000">${esc(desc0)}</textarea></label>
      <p class="muted" style="font-size:12px;margin:0">提醒會由手機上的 Google 日曆 App 跳通知。</p>
      <p class="form-error" role="alert" id="editor-error"></p>
      <div class="sheet-actions sticky-foot">
        <button type="button" class="btn ghost" data-action="close-sheet">取消</button>
        <button type="submit" class="btn primary">儲存</button>
      </div>
    </form>`, title);

  const f = sheet.querySelector('#editor');
  const el = (n) => f.elements.namedItem(n);
  if (isNew && !isCopy) setTimeout(() => el('title').focus(), 250);

  // 全天切換（提醒選項也跟著換）
  el('allDay').addEventListener('change', () => {
    const on = el('allDay').checked;
    for (const n of ['st', 'et']) el(n).hidden = on;
    f.querySelectorAll('.field-row:not(.two)').forEach((r) => r.classList.toggle('all-day', on));
    const rows = sheet.querySelectorAll('select[name=remind]');
    rows.forEach((sel, i) => { if (i > 0) sel.closest('.remind-row').remove(); });
    const cur = rows[0].value;
    rows[0].innerHTML = reminderOptions(on, cur === '' || cur === 'none' ? cur : '');
    syncRemindAdd(sheet);
  });
  // 多個提醒：加一個、移除、第一個改成「預設／不提醒」時把其他的拿掉
  sheet.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action=add-remind], [data-action=del-remind]');
    if (!a) return;
    e.stopPropagation();
    if (a.dataset.action === 'del-remind') a.closest('.remind-row').remove();
    else {
      const on = el('allDay').checked;
      const used = new Set([...sheet.querySelectorAll('select[name=remind]')].map((x) => x.value));
      const pick = ((on ? REMIND_ALLDAY : REMIND_TIMED).map(([v]) => String(v)).filter((v) => Number(v) >= 0 && !used.has(v)).reverse()[0]) || '60';
      sheet.querySelector('#remind-list').insertAdjacentHTML('beforeend', remindRowHTML(on, pick, true));
    }
    syncRemindAdd(sheet);
  });
  sheet.addEventListener('change', (e) => {
    if (e.target.name !== 'remind') return;
    const rows = sheet.querySelectorAll('select[name=remind]');
    if (e.target === rows[0] && !/^\d+$/.test(rows[0].value)) rows.forEach((x, i) => { if (i > 0) x.closest('.remind-row').remove(); });
    syncRemindAdd(sheet);
  });
  if (el('repeat')) {
    el('repeat').addEventListener('change', () => { sheet.querySelector('#until-field').hidden = !el('repeat').value; });
    el('sd').addEventListener('change', () => { el('repeat').innerHTML = repeatOptions(parseYmd(el('sd').value), el('repeat').value); });
  }
  // 改開始時間時，結束時間跟著平移（保持原本長度）
  let prevStart = el('allDay').checked ? parseYmd(el('sd').value) : combine(el('sd').value, el('st').value);
  const shiftEnd = () => {
    const on = el('allDay').checked;
    const ns = on ? parseYmd(el('sd').value) : combine(el('sd').value, el('st').value);
    const oe = on ? parseYmd(el('ed').value) : combine(el('ed').value, el('et').value);
    if (isNaN(ns) || isNaN(prevStart) || isNaN(oe)) { prevStart = ns; return; }
    const ne = new Date(oe.getTime() + (ns - prevStart));
    el('ed').value = ymd(ne);
    if (!on) el('et').value = hm(ne);
    prevStart = ns;
  };
  el('sd').addEventListener('change', shiftEnd);
  el('st').addEventListener('change', shiftEnd);

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = sheet.querySelector('#editor-error');
    err.textContent = '';
    const title2 = el('title').value.trim();
    if (!title2) { err.textContent = '請輸入標題'; el('title').focus(); return; }
    const isAllDay = el('allDay').checked;
    const scopeAll = isSeries && (f.querySelector('input[name=scope]:checked') || {}).value === 'all';
    const color = (f.querySelector('input[name=cat]:checked') || {}).value || '';
    const body = { summary: title2, location: el('location').value.trim() };
    let ns, ne; // 新的開始、結束（全天的話是第一天、最後一天）
    if (isAllDay) {
      ns = parseYmd(el('sd').value); ne = parseYmd(el('ed').value);
      if (isNaN(ns) || isNaN(ne)) { err.textContent = '日期格式不正確'; return; }
      if (ne < ns) { err.textContent = '結束日期不能早於開始日期'; return; }
      body.start = { date: ymd(ns), dateTime: null, timeZone: null };
      body.end = { date: ymd(addDays(ne, 1)), dateTime: null, timeZone: null };
    } else {
      ns = combine(el('sd').value, el('st').value); ne = combine(el('ed').value, el('et').value);
      if (isNaN(ns) || isNaN(ne)) { err.textContent = '日期或時間格式不正確'; return; }
      if (ne < ns) { err.textContent = '結束時間不能早於開始時間'; return; }
      const tz = timeZone();
      body.start = { dateTime: toRFC3339(ns), timeZone: tz, date: null };
      body.end = { dateTime: toRFC3339(ne), timeZone: tz, date: null };
    }
    if (isNew ? color : color !== color0) body.colorId = color || null; // null = 改回日曆預設色
    const desc = el('description').value;
    if (isNew ? desc.trim() : desc !== desc0) body.description = desc;
    const remVals = [...sheet.querySelectorAll('select[name=remind]')].map((x) => x.value);
    const mins = [...new Set(remVals.filter((v) => /^\d+$/.test(v)).map(Number))].sort((a, b) => a - b).slice(0, 5);
    const remKey = mins.length ? mins.join(',') : remVals[0] === 'none' ? 'none' : '';
    const remKey0 = /^\d+$/.test(rems0[0]) ? rems0.map(Number).sort((a, b) => a - b).join(',') : rems0[0];
    if (remKey !== remKey0) {
      body.reminders = mins.length ? { useDefault: false, overrides: mins.map((m) => ({ method: 'popup', minutes: m })) }
        : remKey === 'none' ? { useDefault: false, overrides: [] } : { useDefault: true };
    }
    const rrule = el('repeat') ? buildRRule(el('repeat').value, el('until') && el('until').value, isAllDay, startOfDay(ns)) : null;
    if (rrule) body.recurrence = rrule;

    // 「全部一起改」：日期時間改成「平移多少」，套到母行程上
    let shift = null;
    if (scopeAll) {
      delete body.start; delete body.end;
      if (isAllDay !== ev.allDay) { err.textContent = '一起改全部時，不能切換「全天」，請改成只改這一次'; return; }
      if (isAllDay) {
        const sd = dayDiff(firstDayOf(ev), ns), edd = dayDiff(lastDayOf(ev), ne);
        if (sd || edd) shift = { startDays: sd, endDays: edd };
      } else {
        const sm = ns - ev.start, em = ne - ev.end;
        if (sm || em) shift = { startMs: sm, endMs: em };
      }
    }

    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = '儲存中…';
    try {
      let saved;
      if (isNew) {
        const calId = el('cal') ? el('cal').value : (defCal && defCal.id);
        // 新增時不送 null 欄位
        body.start = Object.fromEntries(Object.entries(body.start).filter(([, v]) => v !== null));
        body.end = Object.fromEntries(Object.entries(body.end).filter(([, v]) => v !== null));
        if (isCopy && src.sticker) body.extendedProperties = { shared: { leafcalSticker: src.sticker } };
        saved = await createEvent(calId, body);
        const cal = calById(calId);
        if (cal && !cal.visible) await setCalendarVisible(calId, true);
      } else if (scopeAll) {
        saved = await updateSeries(ev, body, shift);
      } else {
        saved = await updateEvent(ev, body);
      }
      closeSheet();
      if (preset.onSaved) await preset.onSaved(saved);
      if (saved && !scopeAll) {
        ui.selected = firstDayOf(saved);
        ui.cursor = ui.selected;
      }
      update();
      toast(preset.heading ? '排進行事曆了 (•̀ᴗ•́)و' : isCopy ? '已複製一份 (⁠≧⁠▽⁠≦⁠)' : isNew ? (rrule ? '已新增重複行程 (•̀ᴗ•́)و' : '已新增，Google 日曆也同步了 (•̀ᴗ•́)و') : scopeAll ? '整串重複行程都改好了' : '已儲存變更');
    } catch (e2) {
      err.textContent = actionErrorText(e2);
      btn.disabled = false;
      btn.textContent = '儲存';
      if (e2 && e2.name === 'AuthError') onAuthExpired();
    }
  });
}

// ---------- 貼圖 ----------
// 貼圖圖案：Microsoft Fluent Emoji 扁平版（MIT 授權，見 assets/stickers/LICENSE-fluentui-emoji.txt）
// Google 日曆裡仍然存 emoji 字元（leafcalSticker），只是畫面上換成圖片，所以舊貼圖會自動變好看
const STICKER_LIST = [
  ['🎂', 'birthday_cake'],
  ['❤️', 'red_heart'],
  ['🎉', 'party_popper'],
  ['🎁', 'wrapped_gift'],
  ['💍', 'ring'],
  ['👶', 'baby'],
  ['✈️', 'airplane'],
  ['🏖️', 'beach_with_umbrella'],
  ['⛰️', 'mountain'],
  ['🏕️', 'camping'],
  ['🚗', 'automobile'],
  ['🚄', 'high-speed_train'],
  ['🍻', 'clinking_beer_mugs'],
  ['🍰', 'shortcake'],
  ['🍜', 'steaming_bowl'],
  ['☕', 'hot_beverage'],
  ['🍱', 'bento_box'],
  ['🍣', 'sushi'],
  ['💼', 'briefcase'],
  ['📌', 'pushpin'],
  ['📝', 'memo'],
  ['💰', 'money_bag'],
  ['📚', 'books'],
  ['🎓', 'graduation_cap'],
  ['🏥', 'hospital'],
  ['💊', 'pill'],
  ['🦷', 'tooth'],
  ['💇', 'person_getting_haircut'],
  ['🏃', 'person_running'],
  ['⚽', 'soccer_ball'],
  ['🎵', 'musical_note'],
  ['🎬', 'clapper_board'],
  ['🎮', 'video_game'],
  ['🛍️', 'shopping_bags'],
  ['🐶', 'dog_face'],
  ['🐱', 'cat_face'],
  ['🌸', 'cherry_blossom'],
  ['🎄', 'christmas_tree'],
  ['🎆', 'fireworks'],
  ['⭐', 'star'],
  ['🌙', 'crescent_moon'],
  ['☀️', 'sun'],
  ['🌧️', 'cloud_with_rain'],
  ['🔥', 'fire'],
  ['😴', 'sleeping_face'],
  ['🥳', 'partying_face'],
  ['💕', 'two_hearts'],
  ['🍀', 'four_leaf_clover'],
];
const STICKERS = STICKER_LIST.map((x) => x[0]);
const stripVS = (t) => String(t || '').replace(/\uFE0F/g, '');
const STICKER_FILE = new Map(STICKER_LIST.map(([e, f]) => [stripVS(e), f]));
/** 把貼圖 emoji 畫成圖片；沒有對應圖片的（例如舊版或別台裝置貼的）就照原樣顯示 emoji */
function stickerHTML(emoji) {
  const f = STICKER_FILE.get(stripVS(emoji));
  return f ? `<img class="stk" src="assets/stickers/${f}.svg" alt="${esc(emoji)}" draggable="false">` : `<span class="stk-t">${esc(emoji)}</span>`;
}

function openStickerPicker(dateStr) {
  const day = parseYmd(dateStr);
  const writable = store.calendars.filter((c) => c.writable);
  if (!writable.length) { toast('沒有可以寫入的日曆'); return; }
  const def = defaultCalendar();
  openSheet(`<div class="sheet-body">
    <h2>幫 ${esc(mdw(day))} 加貼圖</h2>
    ${writable.length > 1 ? `<label class="field">放在哪個日曆（共用日曆的話，對方也看得到）
      <select id="sticker-cal">${writable.map((c) => `<option value="${esc(c.id)}" ${def && c.id === def.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    <div class="sticker-grid">${STICKERS.map((e) => `<button data-action="add-sticker" data-emoji="${esc(e)}" data-date="${esc(dateStr)}" aria-label="貼上 ${esc(e)}">${stickerHTML(e)}</button>`).join('')}</div>
    <p class="muted" style="font-size:12px;margin:0">貼圖會存成 Google 日曆裡的一個全天活動，換手機或在電腦上也看得到。</p>
  </div>`, '選擇貼圖');
}

async function addSticker(btn) {
  const emoji = btn.dataset.emoji;
  const day = parseYmd(btn.dataset.date);
  const sel = document.getElementById('sticker-cal');
  const calId = sel ? sel.value : (defaultCalendar() || {}).id;
  if (!calId || isNaN(day)) return;
  btn.disabled = true;
  try {
    await createEvent(calId, {
      summary: emoji,
      start: { date: ymd(day) },
      end: { date: ymd(addDays(day, 1)) },
      transparency: 'transparent', // 不影響「忙碌／有空」
      extendedProperties: { shared: { leafcalSticker: emoji } },
    });
    const cal = calById(calId);
    if (cal && !cal.visible) await setCalendarVisible(calId, true);
    closeSheet();
    toast(`貼上 ${emoji} 了 (⁠≧⁠▽⁠≦⁠)`);
  } catch (e) {
    btn.disabled = false;
    handleActionError(e);
  }
}

// ---------- 搜尋 ----------
function searchResultsHTML(list, q, loading) {
  if (!q.trim()) return '<p class="muted" style="text-align:center">輸入標題、地點或備註裡的字就能找 (⁠◍⁠•⁠ᴗ⁠•⁠◍⁠)</p>';
  if (!list.length) return `<p class="muted" style="text-align:center">${loading ? '搜尋中…' : '找不到符合的行程'}</p>`;
  const today = startOfDay(new Date());
  // 未來的在前面（由近到遠），過去的放後面（由近到遠）
  const future = list.filter((e) => lastDayOf(e) >= today);
  const past = list.filter((e) => lastDayOf(e) < today).reverse();
  const row = (ev) => {
    const st = evStyle(ev);
    return `<button class="ev-row ${lastDayOf(ev) < today ? 'is-past' : ''}" data-action="search-hit" data-key="${esc(ev.key)}" data-date="${ymd(firstDayOf(ev))}" style="background:${st.bg};color:${st.fg}">
      <span class="ev-time">${esc(firstDayOf(ev).getFullYear() !== today.getFullYear() ? firstDayOf(ev).getFullYear() + '/' + md(firstDayOf(ev)) : md(firstDayOf(ev)))}<br><small>${esc(ev.allDay ? '全天' : hm(ev.start))}</small></span>
      <span class="ev-title">${ev.sticker ? stickerHTML(ev.sticker) + ' 貼圖' : esc(ev.title)}${ev.location ? `<small class="ev-sub">${esc(ev.location)}</small>` : ''}</span>${I.arrow}</button>`;
  };
  let html = `<p class="muted" style="margin:0;font-size:13px">找到 ${list.length} 件${loading ? '，還在找更早／更晚的…' : ''}</p>`;
  if (future.length) html += `<h3 class="sr-head">接下來</h3>${future.slice(0, 100).map(row).join('')}`;
  if (past.length) html += `<h3 class="sr-head">以前</h3>${past.slice(0, 100).map(row).join('')}`;
  return html;
}

let searchSeq = 0;
function openSearch() {
  const sheet = openSheet(`<div class="sheet-body search-sheet">
    <h2>搜尋行程</h2>
    <label class="field"><span class="sr-only">關鍵字</span>
      <input id="search-q" type="search" enterkeyhint="search" placeholder="例如：牙醫、台中、生日" autocomplete="off" value="${esc(ui.searchQ || '')}">
    </label>
    <div id="search-results" class="search-results" aria-live="polite"></div>
  </div>`, '搜尋行程');
  const input = sheet.querySelector('#search-q');
  const box = sheet.querySelector('#search-results');
  let timer;
  const run = (remote) => {
    const q = input.value;
    ui.searchQ = q;
    const my = ++searchSeq;
    box.innerHTML = searchResultsHTML(searchLocal(q), q, remote && store.mode === 'google' && q.trim());
    if (!remote || store.mode !== 'google' || !q.trim()) return;
    searchRemote(q).then((list) => {
      if (my === searchSeq && box.isConnected) box.innerHTML = searchResultsHTML(list, q, false);
    }).catch((e) => {
      if (my === searchSeq && box.isConnected) box.innerHTML = searchResultsHTML(searchLocal(q), q, false);
      if (e && e.name === 'AuthError') onAuthExpired();
    });
  };
  input.addEventListener('input', () => { run(false); clearTimeout(timer); timer = setTimeout(() => run(true), 600); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(true); input.blur(); } });
  run(!!(ui.searchQ && ui.searchQ.trim()));
  setTimeout(() => input.focus(), 200);
}

// ---------- 切換月份與日曆 ----------
function openSwitcher() {
  let year = ui.cursor.getFullYear();
  const render = () => {
    const sheet = openSheet(`
      <div class="sheet-body">
        <h2>跳到哪個月？</h2>
        <div class="year-row">
          <button class="icon-btn" data-action="sw-year" data-d="-1" aria-label="前一年">${I.chevL}</button>
          <span>${year} 年</span>
          <button class="icon-btn" data-action="sw-year" data-d="1" aria-label="後一年">${I.chevR}</button>
        </div>
        <div class="month-picker">
          ${Array.from({ length: 12 }, (_, m) => `<button data-action="sw-month" data-y="${year}" data-m="${m}" aria-current="${year === ui.cursor.getFullYear() && m === ui.cursor.getMonth()}">${m + 1} 月</button>`).join('')}
        </div>
        <button class="btn ghost block" data-action="today">回到今天</button>
        ${store.calendars.length > 1 ? `<h2 style="margin-top:8px">要顯示的日曆</h2><div class="list card" style="padding:4px 14px">${store.calendars.map((c) => `
          <label class="list-item" style="cursor:pointer"><span class="dot" style="background:${esc(c.color)}"></span><span style="flex:1">${esc(c.name)}</span>
          <input type="checkbox" class="switch" data-action="toggle-cal" data-cal="${esc(c.id)}" ${c.visible ? 'checked' : ''} aria-label="顯示 ${esc(c.name)}"></label>`).join('')}</div>` : ''}
      </div>`, '切換月份與日曆');
    sheet.querySelectorAll('[data-action="sw-year"]').forEach((b) =>
      b.addEventListener('click', (e) => { e.stopPropagation(); year += Number(b.dataset.d); render(); }));
  };
  render();
}

// ============================================================
// 操作
// ============================================================
function actionErrorText(e) {
  if (e && e.name === 'AuthError') return 'Google 連線過期了，請重新連線後再試一次';
  return (e && e.message) || '發生錯誤，請再試一次';
}
function handleActionError(e) {
  toast(actionErrorText(e));
  if (e && e.name === 'AuthError') onAuthExpired();
}

function onAuthExpired() {
  store.authExpired = true;
  if (auth.trySilentRenew()) return; // iPhone App 模式：自動導向 Google 換新權杖
  update();
}

function move(dir) {
  if (ui.view === 'month' || ui.view === 'list') {
    ui.cursor = addMonths(ui.cursor, dir);
    const today = new Date();
    ui.selected = sameDay(startOfMonth(today), ui.cursor) ? startOfDay(today) : ui.cursor;
  } else {
    ui.cursor = addDays(ui.cursor, dir * (ui.view === 'week' ? 7 : 1));
    ui.selected = ui.cursor;
  }
  renderMain();
  renderTopbar();
}

function goToday() {
  ui.cursor = startOfDay(new Date());
  ui.selected = ui.cursor;
  ui.tgScroll = null;
  ui.tab = 'calendar';
  closeSheet();
  update();
}

function setView(v) {
  ui.view = v;
  LS.set(VIEW_KEY, v);
  ui.cursor = ui.selected;
  ui.tgScroll = null;
  renderMain();
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;
  switch (a) {
    case 'login': return doLogin();
    case 'demo': return enterDemoMode();
    case 'reconnect':
      try { await auth.signIn(); store.authExpired = false; update(); await syncAll({ force: true }); }
      catch (err) { toast(err.message || String(err)); }
      return;
    case 'tab':
      ui.tab = t.dataset.tab;
      if (ui.tab === 'activity') markChangesSeen();
      if (ui.tab === 'memo') loadMemos();
      window.scrollTo(0, 0);
      return update();
    case 'new': {
      const date = t.dataset.date ? parseYmd(t.dataset.date) : undefined;
      return openEditor(null, { date });
    }
    case 'view': return setView(t.dataset.view);
    case 'prev': return move(-1);
    case 'next': return move(1);
    case 'today': return goToday();
    case 'toggle-dots': { setMonthDots(!monthDotsPref()); return renderMain(); }
    case 'pick-day': {
      const d = parseYmd(t.dataset.date);
      if (sameDay(d, ui.selected) && !wide.matches) { ui.cursor = d; return setView('day'); }
      ui.selected = d;
      if (d.getMonth() !== ui.cursor.getMonth()) ui.cursor = startOfMonth(d);
      renderMain();
      renderTopbar();
      return;
    }
    case 'open-day': {
      ui.selected = parseYmd(t.dataset.date);
      ui.cursor = ui.selected;
      return setView('day');
    }
    case 'slot': {
      if (e.target !== t) return;
      const rect = t.getBoundingClientRect();
      const hourH = rect.height / 24;
      const mins = Math.floor(((e.clientY - rect.top) / hourH) * 2) * 30;
      const start = parseYmd(t.dataset.date);
      start.setHours(0, Math.max(0, Math.min(23 * 60 + 30, mins)), 0, 0);
      ui.selected = startOfDay(start);
      return openEditor(null, { start });
    }
    case 'open-event': return openEvent(t.dataset.key);
    case 'edit-event': {
      const ev = store.events.get(t.dataset.key);
      if (ev) openEditor(ev);
      return;
    }
    case 'delete-event': return onDeleteClick(t);
    case 'close-sheet': return closeSheet();
    case 'backdrop': if (e.target === t) closeSheet(); return;
    case 'open-switcher': return ui.tab === 'calendar' ? openSwitcher() : undefined;
    case 'sw-month':
      ui.cursor = new Date(Number(t.dataset.y), Number(t.dataset.m), 1);
      ui.selected = ui.cursor;
      closeSheet();
      return update();
    case 'sync':
      await syncAll({ force: true, calendars: true });
      if (store.authExpired) onAuthExpired();
      else toast(store.netError ? '同步失敗：' + store.netError : '已同步到最新');
      return;
    case 'search': return openSearch();
    case 'set-theme':
      currentTheme = applyTheme(t.dataset.theme);
      LS.set(THEME_KEY, currentTheme);
      return update();
    case 'pin-event': {
      const ev = store.events.get(t.dataset.key);
      if (!ev) return;
      t.disabled = true;
      try { await setPinned(ev, !ev.pinned); toast(ev.pinned ? '取消釘選' : '釘選了，會排在當天最上面 📌'); refreshDetail(ev.key); }
      catch (err) { t.disabled = false; handleActionError(err); }
      return;
    }
    case 'comment-add': return addCommentFrom(t);
    case 'comment-del': {
      const ev = findAny(t.dataset.key);
      if (!ev) return;
      if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = '確定刪除？'; return; }
      t.disabled = true;
      try { await deleteComment(ev, t.dataset.ckey); refreshDetail(ev.key); } catch (err) { handleActionError(err); }
      return;
    }
    case 'memo-new': return openMemoEditor(null);
    case 'memo-edit': { const m = memoByKey(t.dataset.key); if (m) openMemoEditor(m); return; }
    case 'memo-schedule': { const m = memoByKey(t.dataset.key); if (m) scheduleMemo(m); return; }
    case 'memo-pin': {
      const m = memoByKey(t.dataset.key);
      if (!m) return;
      t.disabled = true;
      try { await setPinned(m, !m.pinned); refreshDetail(m.key); } catch (err) { t.disabled = false; handleActionError(err); }
      return;
    }
    case 'memo-delete': {
      const m = memoByKey(t.dataset.key);
      if (!m) return;
      if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = '再點一次確認'; return; }
      t.disabled = true;
      try { await deleteMemo(m); closeSheet(); toast('已刪除備忘錄'); } catch (err) { t.disabled = false; handleActionError(err); }
      return;
    }
    case 'copy-event': {
      const ev = store.events.get(t.dataset.key);
      if (ev) openEditor(null, { copyFrom: ev });
      return;
    }
    case 'search-hit': {
      const d = parseYmd(t.dataset.date);
      ui.tab = 'calendar';
      ui.selected = d; ui.cursor = d;
      closeSheet();
      update();
      return openEvent(t.dataset.key);
    }
    case 'sticker-picker': return openStickerPicker(t.dataset.date);
    case 'add-sticker': return addSticker(t);
    case 'save-colors': {
      const map = {};
      document.querySelectorAll('[data-color-id]').forEach((i) => { map[i.dataset.colorId] = i.value; });
      setColorLabels(map);
      toast('顏色名稱已儲存');
      return update();
    }
    case 'logout': return logout();
    case 'save-name': {
      const v = (document.getElementById('name-input').value || '').trim();
      if (v) LS.set(NAME_KEY, v); else LS.del(NAME_KEY);
      toast('名稱已儲存');
      return update();
    }
    case 'save-cid': {
      const v = document.getElementById('cid-setting').value.trim();
      if (v && !auth.isValidClientId(v)) return toast('格式不對，結尾應該是 .apps.googleusercontent.com');
      auth.setClientId(v);
      return toast(v ? '已儲存，下次登入就會使用' : '已清除，改用 config.js 的設定');
    }
    default:
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (!t.dataset) return;
  if (t.dataset.action === 'toggle-cal') setCalendarVisible(t.dataset.cal, t.checked);
  if (t.dataset.action === 'week-start') { setWeekStart(t.checked ? 1 : 0); toast(t.checked ? '一週從星期一開始' : '一週從星期日開始'); }
  if (t.dataset.action === 'toggle-holidays') setHolidaysEnabled(t.checked);
  if (t.dataset.action === 'month-dots') { setMonthDots(t.checked); toast(t.checked ? '月曆改成點點模式' : '月曆改回顯示行程名稱'); }
  if (t.dataset.action === 'memo-check') toggleMemoItem(t);
  if (t.dataset.action === 'set-default-cal') { setDefaultCalId(t.value); toast('之後新增會預設放在「' + ((calById(t.value) || {}).name || '') + '」'); }
});

// 記住「進階」有沒有打開（自動同步重畫時不會被收起來）
document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('advanced')) ui.advOpen = e.target.open; }, true);
document.addEventListener('submit', (e) => {
  if (e.target.id === 'memo-quick') { e.preventDefault(); quickMemo(document.getElementById('memo-quick-input')); }
});
// 留言輸入框按 Enter 就送出
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && e.target.classList && e.target.classList.contains('comment-input')) {
    e.preventDefault();
    const btn = e.target.closest('.comment-new').querySelector('[data-action=comment-add]');
    if (btn) addCommentFrom(btn);
  }
});

// 左右滑動換頁（手機）
let touch = null;
document.addEventListener('touchstart', (e) => {
  const s = e.target.closest('#cal-surface');
  if (!s || e.touches.length !== 1) { touch = null; return; }
  touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x;
  const dy = e.changedTouches[0].clientY - touch.y;
  const dt = Date.now() - touch.t;
  touch = null;
  if (Math.abs(dx) > 60 && Math.abs(dy) < 45 && dt < 600) move(dx < 0 ? 1 : -1);
}, { passive: true });

wide.addEventListener('change', () => update());
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (ui.screen === 'app' && ui.tab === 'calendar') renderMain(); }, 150);
});

// ============================================================
// 自動同步：切回 App 立即同步 + 開著時每 30 秒
// ============================================================
function autoSync() {
  if (ui.screen !== 'app' || !store.mode) return;
  if (store.mode === 'google' && !auth.getToken()) {
    if (!store.authExpired) onAuthExpired();
    return;
  }
  syncAll().then(() => { if (store.authExpired) onAuthExpired(); });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
window.addEventListener('focus', autoSync);
window.addEventListener('online', autoSync);
window.addEventListener('pageshow', (e) => { if (e.persisted) autoSync(); });
setInterval(() => { if (document.visibilityState === 'visible') autoSync(); }, SYNC_MS);

// 跨午夜時刷新「今天」
let lastDay = ymd(new Date());
setInterval(() => {
  const d = ymd(new Date());
  if (d !== lastDay) { lastDay = d; update(); }
}, 60000);

// 資料一有變動就重畫（編輯面板開著時不打斷）
let rafPending = false;
subscribe(() => {
  if (ui.screen !== 'app' || rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderTopbar();
    renderBanner();
    renderTabbar();
    const active = document.activeElement;
    const typing = active && document.getElementById('main').contains(active) && /INPUT|TEXTAREA|SELECT/.test(active.tagName);
    if (!typing) renderMain();
  });
});

// ============================================================
// 啟動
// ============================================================
function boot() {
  const r = auth.consumeRedirect();
  const mode = LS.get(MODE_KEY);
  if (r && r.ok) {
    enterGoogleMode();
  } else if (mode === 'demo') {
    enterDemoMode();
  } else if (mode === 'google' || (r && r.error)) {
    if (r && r.error && !(mode === 'google' && loadCache())) {
      ui.loginError = r.error === 'access_denied' ? '您取消了 Google 授權' : r.error === 'scope_missing' ? '需要勾選日曆權限才能使用喔' : '登入沒有完成，請再試一次';
      renderLogin();
    } else {
      setMode('google');
      renderApp();
      if (auth.getToken()) syncAll({ force: true, calendars: true }).then(() => { if (store.authExpired) onAuthExpired(); });
      else onAuthExpired();
    }
  } else {
    renderLogin();
  }

  if (!PREVIEW && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // 有新版時自動換成新版：新的 Service Worker 接手後重新整理一次
    // 第一次安裝（原本沒有 Service Worker）時不用重新整理；之後換版才重新整理
    let hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }
      if (reloaded) return;
      reloaded = true;
      // 編輯面板開著時不打斷，關掉後再更新
      const tryReload = () => { if (!$sheetRoot.innerHTML) location.reload(); else setTimeout(tryReload, 2000); };
      tryReload();
    });
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      // 每次切回 App 都檢查有沒有新版
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch((e) => console.warn('SW 註冊失敗', e));
  }
}

boot();
