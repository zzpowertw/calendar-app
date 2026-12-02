// 小葉子日曆：畫面與操作
import * as auth from './auth.js';
import { LS } from './auth.js';
import {
  store, subscribe, setMode, loadCache, clearAll, refreshCalendars, syncAll, ensureRange,
  eventsBetween, eventsOnDay, calById, visibleCalendars, defaultCalendar, setCalendarVisible,
  createEvent, updateEvent, deleteEvent, markChangesSeen,
} from './store.js';
import {
  WD, pad, startOfDay, addDays, addMinutes, startOfMonth, addMonths, startOfWeek, daysInMonth,
  sameDay, dayDiff, ymd, hm, parseYmd, combine, toRFC3339, md, mdw, timeZone, firstDayOf, lastDayOf,
  isMultiDay, relTime,
} from './dates.js';
import { COLORS, COLOR_ORDER, colorLabel, setColorLabels, styleOf } from './categories.js';

const APP_VERSION = '1.1.1';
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
  view: ['month', 'week', 'day'].includes(LS.get(VIEW_KEY)) ? LS.get(VIEW_KEY) : 'month',
  cursor: startOfDay(new Date()),
  selected: startOfDay(new Date()),
  tgScroll: null,
  loginError: '',
  busy: false,
};

const displayName = () => LS.get(NAME_KEY) || '葉董';

// ---------- 小圖示 ----------
const svg = (d, size = 22, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  chevDown: svg('<path d="M6 9l6 6 6-6"/>', 16, 2.4),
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
const plainOn = (day) => eventsOnDay(day).filter((e) => !e.sticker);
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
  } else {
    el.innerHTML = '';
  }
}

function renderTabbar() {
  const tab = (id, icon, label, badge = false) =>
    `<button class="tab" data-action="tab" data-tab="${id}" ${ui.tab === id ? 'aria-current="page"' : ''}>${icon}${label}${badge ? '<span class="badge" aria-label="有新動態"></span>' : ''}</button>`;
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
    : ui.view === 'week' ? timeGridHTML(Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(ui.cursor), i)))
      : timeGridHTML([ui.cursor]);
  const showList = ui.view === 'month' || wide.matches;
  return `<div class="cal-tab">
    <div class="toolbar">
      <div class="seg" role="group" aria-label="檢視方式">${seg('month', '月')}${seg('week', '週')}${seg('day', '日')}</div>
      <div class="pager">
        <button class="icon-btn" data-action="prev" aria-label="上一頁">${I.chevL}</button>
        <button class="today-btn" data-action="today">今天</button>
        <button class="icon-btn" data-action="next" aria-label="下一頁">${I.chevR}</button>
      </div>
    </div>
    <div class="cal-layout">
      <section class="card ${ui.view === 'month' ? 'month' : 'tg'} ${ui.view === 'day' ? 'days-1' : ''}" id="cal-surface" aria-label="行事曆">${body}</section>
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
  segs.sort((a, b) => (a.col - b.col) || (b.span - a.span) || (b.ev.allDay - a.ev.allDay) || (a.ev.start - b.ev.start));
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

function monthHTML() {
  const ms = startOfMonth(ui.cursor);
  const gs = startOfWeek(ms);
  const weeks = Math.ceil((dayDiff(gs, ms) + daysInMonth(ms)) / 7);
  const ge = addDays(gs, weeks * 7);
  ensureRange(gs, ge);
  const all = eventsBetween(gs, ge);
  const evs = all.filter((e) => !e.sticker);
  const today = startOfDay(new Date());
  const rowH = monthRowHeight(weeks);
  const barTop = wide.matches ? 34 : 29;
  const barGap = wide.matches ? 22 : 19;
  const maxLanes = Math.max(1, Math.floor((rowH - barTop - 2) / barGap));
  let html = `<div class="mv-head" aria-hidden="true">${WD.map((w, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</span>`).join('')}</div>`;
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(gs, w * 7);
    const { shown, hidden } = layoutBars(ws, 7, evs, maxLanes);
    html += `<div class="mv-week" style="height:${rowH}px"><div class="mv-days">`;
    for (let c = 0; c < 7; c++) {
      const d = addDays(ws, c);
      const other = d.getMonth() !== ms.getMonth();
      const cls = ['mv-cell', other && 'is-other', sameDay(d, today) && 'is-today', sameDay(d, ui.selected) && 'is-selected'].filter(Boolean).join(' ');
      const n = plainOn(d).length;
      const st = stickersOn(d).map((e) => e.sticker);
      html += `<button class="${cls}" data-action="pick-day" data-date="${ymd(d)}" aria-label="${d.getMonth() + 1} 月 ${d.getDate()} 日，${n ? n + ' 件行程' : '沒有行程'}" ${sameDay(d, ui.selected) ? 'aria-current="date"' : ''}>
        <span class="mv-num ${c === 0 ? 'sun' : c === 6 ? 'sat' : ''}">${d.getDate()}</span>
        ${st.length ? `<span class="mv-sticker" aria-hidden="true">${esc(st.slice(0, 2).join(''))}</span>` : ''}
        ${hidden[c] ? `<span class="mv-more" aria-hidden="true">+${hidden[c]}</span>` : ''}
      </button>`;
    }
    html += '</div>';
    for (const sg of shown) {
      const st = evStyle(sg.ev);
      const past = lastDayOf(sg.ev) < today;
      const cls = ['mv-bar', sg.openL && 'open-l', sg.openR && 'open-r', past && 'is-past'].filter(Boolean).join(' ');
      html += `<span class="${cls}" aria-hidden="true" style="left:calc(${(sg.col * 100) / 7}% + 2px);width:calc(${(sg.span * 100) / 7}% - 4px);top:${barTop + sg.lane * barGap}px;background:${st.bg};color:${st.fg}">${esc(sg.ev.title)}</span>`;
    }
    html += '</div>';
  }
  return html;
}

function dayListHTML(day) {
  const evs = plainOn(day);
  const stickers = stickersOn(day);
  const isToday = sameDay(day, new Date());
  const head = `${isToday ? '今天 ' : ''}${mdw(day)}${evs.length ? ` 有 ${evs.length} 件事` : ''}`;
  let html = `<h2><span>${head}</span><span class="dl-actions">
    <button class="link-btn" data-action="sticker-picker" data-date="${ymd(day)}" aria-label="幫這天加貼圖">＋貼圖</button>
    ${ui.view === 'month' ? `<button class="link-btn" data-action="open-day" data-date="${ymd(day)}">時間軸</button>` : ''}</span></h2>`;
  if (stickers.length) {
    html += `<div class="sticker-row">${stickers.map((s) => `<button class="sticker-chip" data-action="open-event" data-key="${esc(s.key)}" aria-label="貼圖 ${esc(s.sticker)}，點一下可以刪除">${esc(s.sticker)}</button>`).join('')}</div>`;
  }
  if (!evs.length) {
    html += `<div class="empty">這天沒有行程，好好休息 (⁠◍⁠•⁠ᴗ⁠•⁠◍⁠)<br><button class="btn small primary" data-action="new" data-date="${ymd(day)}">${I.newI}新增行程</button></div>`;
    return html;
  }
  for (const ev of evs) {
    const st = evStyle(ev);
    html += `<button class="ev-row" data-action="open-event" data-key="${esc(ev.key)}" style="background:${st.bg};color:${st.fg}">
      <span class="ev-time">${esc(timeLabel(ev, day))}</span>
      <span class="ev-title">${esc(ev.title)}</span>
      ${I.arrow}
    </button>`;
  }
  return html;
}

function timeGridHTML(days) {
  const n = days.length;
  const start = days[0], end = addDays(days[n - 1], 1);
  ensureRange(start, end);
  const allEvs = eventsBetween(start, end);
  const evs = allEvs.filter((e) => !e.sticker);
  const today = startOfDay(new Date());
  const now = new Date();
  const hourH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour-h')) || 48;

  // 表頭
  let html = `<div class="tg-head" style="--n:${n}"><div></div>`;
  for (const d of days) {
    const c = d.getDay();
    html += `<button class="tg-dh ${sameDay(d, today) ? 'is-today' : ''}" data-action="open-day" data-date="${ymd(d)}" aria-label="${mdw(d)}">
      <span class="${c === 0 ? 'sun' : c === 6 ? 'sat' : ''}">${WD[c]}</span><b>${d.getDate()}</b>${(() => { const st = stickersOn(d); return st.length ? `<i class="tg-sticker" aria-hidden="true">${esc(st.slice(0, 2).map((e) => e.sticker).join(''))}</i>` : ''; })()}</button>`;
  }
  html += '</div>';

  // 全天 / 跨天
  const top = evs.filter(isMultiDay);
  const { shown, hidden, laneCount } = layoutBars(start, n, top, 3);
  const moreTotal = hidden.reduce((a, b) => a + b, 0);
  html += `<div class="tg-allday" style="--n:${n}"><div class="tg-allday-label">全天</div>
    <div class="tg-allday-lanes" style="height:${Math.max(1, laneCount) * 23 + 3 + (moreTotal ? 14 : 0)}px">`;
  for (const sg of shown) {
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
  const recent = Array.from(store.events.values()).filter((e) => e.updated).sort((a, b) => (a.updated < b.updated ? 1 : -1)).slice(0, 10);
  if (recent.length) {
    html += '<section class="card section"><h2>最近更新的行程</h2><div class="list">';
    for (const ev of recent) {
      const st = evStyle(ev);
      html += `<button class="list-item" style="width:100%;text-align:left" data-action="open-event" data-key="${esc(ev.key)}">
        <span class="dot" style="background:${st.fg}"></span><span style="flex:1">${esc(ev.title)}<br><span class="muted" style="font-size:12px">${esc(whenText(ev))}</span></span>
        <span class="muted" style="font-size:12px">${esc(relTime(ev.updated))}</span></button>`;
    }
    html += '</div></section>';
  }
  return html + '</div>';
}

function memoHTML() {
  return `<div class="page"><section class="card section" style="text-align:center;padding:36px 20px">
    <div style="font-size:40px;color:var(--coral)" aria-hidden="true">${svg('<path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/>', 48, 1.8)}</div>
    <h2>備忘錄還在準備中</h2>
    <p class="muted">這個分頁會在之後的版本加入，敬請期待 (⁠≧⁠▽⁠≦⁠)</p></section></div>`;
}

function settingsHTML() {
  const mode = store.mode === 'demo' ? '示範模式（資料不會存到 Google）' : 'Google 日曆';
  const cals = store.calendars.map((c) => `
    <label class="list-item" style="cursor:pointer">
      <span class="dot" style="background:${esc(c.color)}"></span>
      <span style="flex:1">${esc(c.name)}${c.primary ? ' <span class="muted">（主要）</span>' : ''}${c.writable ? '' : ' <span class="muted">（唯讀）</span>'}</span>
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
    <section class="card section"><h2>Google 連線設定</h2>
      <label class="field">Google 用戶端 ID
        <input id="cid-setting" autocomplete="off" spellcheck="false" placeholder="xxxx.apps.googleusercontent.com" value="${esc(auth.getClientId())}">
      </label>
      <p class="muted" style="font-size:13px">在 Google Cloud Console 建立用戶端 ID 時，要登記這兩個網址：</p>
      <div class="kv">
        <span class="muted">JavaScript 來源</span><code>${esc(auth.jsOrigin())}</code>
        <span class="muted">重新導向 URI</span><code>${esc(auth.redirectUri())}</code>
      </div>
      <div class="sheet-actions"><button class="btn ghost" data-action="save-cid">儲存用戶端 ID</button></div>
    </section>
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
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="sheet-handle" aria-hidden="true"></div>${html}</div></div>`;
  const prevFocus = document.activeElement;
  const sheet = $sheetRoot.querySelector('.sheet');
  const onKey = (e) => { if (e.key === 'Escape') closeSheet(); };
  sheet.addEventListener('keydown', onKey);
  const first = sheet.querySelector('input:not([type=hidden]), button, select, textarea');
  if (first && wide.matches) first.focus();
  sheetCleanup = () => { if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ } };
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
      <div class="sticker-big" aria-hidden="true">${esc(ev.sticker)}</div>
      <h2 style="margin:0">${esc(mdw(firstDayOf(ev)))} 的貼圖</h2>
      ${cal ? `<p class="muted" style="margin:0">放在「${esc(cal.name)}」</p>` : ''}
      ${canEdit ? `<div class="sheet-actions" style="width:100%"><button class="btn ghost" data-action="close-sheet">留著</button>
        <button class="btn danger" data-action="delete-event" data-key="${esc(ev.key)}">${I.trashI}拿掉貼圖</button></div>` : ''}
    </div>`, '貼圖');
  }
  const st = evStyle(ev);
  const writable = cal ? cal.writable : true;
  const desc = htmlToText(ev.description);
  const sheet = openSheet(`
    <div class="sheet-body">
      <span class="detail-chip" style="background:${st.bg};color:${st.fg}">${esc(st.label)}</span>
      <h2 class="detail-title">${esc(ev.title)}</h2>
      <div class="detail-row">${I.clock}<span>${esc(whenText(ev))}</span></div>
      ${cal ? `<div class="detail-row">${I.book}<span>${esc(cal.name)}</span></div>` : ''}
      ${ev.location ? `<div class="detail-row">${I.pin}<span>${esc(ev.location)}</span></div>` : ''}
      ${desc ? `<div class="detail-row">${I.text}<span class="detail-desc">${esc(desc)}</span></div>` : ''}
      ${ev.recurring ? '<div class="note">這是重複行程中的「其中一次」，在這裡修改或刪除只會影響這一次。</div>' : ''}
      ${writable ? `<div class="sheet-actions">
        <button class="btn danger" data-action="delete-event" data-key="${esc(ev.key)}">${I.trashI}刪除</button>
        <button class="btn primary" data-action="edit-event" data-key="${esc(ev.key)}">${I.editI}編輯</button>
      </div>` : '<div class="note">這個日曆是唯讀的，只能查看。</div>'}
      ${store.mode === 'google' && ev.htmlLink ? `<a href="${esc(ev.htmlLink)}" target="_blank" rel="noopener" style="text-align:center;font-size:14px">在 Google 日曆開啟</a>` : ''}
    </div>`, '行程詳情');
  return sheet;
}

async function onDeleteClick(btn) {
  const ev = store.events.get(btn.dataset.key);
  if (!ev) return closeSheet();
  if (!btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.innerHTML = '再點一次確認刪除';
    setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.innerHTML = I.trashI + '刪除'; } }, 4000);
    return;
  }
  btn.disabled = true;
  btn.textContent = '刪除中…';
  try {
    await deleteEvent(ev);
    closeSheet();
    toast(`已刪除「${ev.title}」`);
  } catch (e) {
    handleActionError(e);
    btn.disabled = false;
    btn.classList.remove('armed');
    btn.innerHTML = I.trashI + '刪除';
  }
}

// ---------- 新增 / 編輯 ----------
function openEditor(ev, preset = {}) {
  const isNew = !ev;
  const writableCals = store.calendars.filter((c) => c.writable);
  if (isNew && !writableCals.length) { toast('沒有可以寫入的日曆'); return; }
  let start, end, allDay;
  if (ev) {
    allDay = ev.allDay;
    start = ev.start;
    end = ev.allDay ? lastDayOf(ev) : ev.end;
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
  const defCal = defaultCalendar();
  const color0 = ev && ev.colorId && COLORS[ev.colorId] ? ev.colorId : '';
  const baseCal = ev ? calById(ev.calId) : defCal;
  const calStyle = styleOf({ colorId: null }, baseCal);
  const desc0 = ev ? htmlToText(ev.description) : '';
  const sheet = openSheet(`
    <form class="sheet-body" id="editor" novalidate>
      <h2>${isNew ? '新增行程' : '編輯行程'}</h2>
      <label class="field">標題
        <input name="title" maxlength="200" required placeholder="要做什麼呢？" value="${esc(ev ? (ev.title === '（無標題）' ? '' : ev.title) : '')}" autocomplete="off">
      </label>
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
      <fieldset class="cats"><legend>顏色</legend>
        <label class="cat-chip" style="color:${calStyle.fg}"><input type="radio" name="cat" value="" ${color0 === '' ? 'checked' : ''}><span style="background:${calStyle.bg}">日曆預設</span></label>
        ${COLOR_ORDER.map((id) => `<label class="cat-chip" style="color:${COLORS[id].fg}"><input type="radio" name="cat" value="${id}" ${id === color0 ? 'checked' : ''}><span style="background:${COLORS[id].bg}">${esc(colorLabel(id))}</span></label>`).join('')}
      </fieldset>
      ${isNew && writableCals.length > 1 ? `<label class="field">放在哪個日曆
        <select name="cal">${writableCals.map((c) => `<option value="${esc(c.id)}" ${defCal && c.id === defCal.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </label>` : ''}
      <label class="field">地點<input name="location" maxlength="300" value="${esc(ev ? ev.location : '')}" autocomplete="off"></label>
      <label class="field">備註<textarea name="description" rows="3" maxlength="4000">${esc(desc0)}</textarea></label>
      ${ev && ev.recurring ? '<div class="note">這是重複行程中的「其中一次」，修改只會影響這一次。</div>' : ''}
      <p class="form-error" role="alert" id="editor-error"></p>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" data-action="close-sheet">取消</button>
        <button type="submit" class="btn primary">儲存</button>
      </div>
    </form>`, isNew ? '新增行程' : '編輯行程');

  const f = sheet.querySelector('#editor');
  const el = (n) => f.elements.namedItem(n);
  if (isNew) setTimeout(() => el('title').focus(), 250);

  // 全天切換
  el('allDay').addEventListener('change', () => {
    const on = el('allDay').checked;
    for (const n of ['st', 'et']) el(n).hidden = on;
    f.querySelectorAll('.field-row').forEach((r) => r.classList.toggle('all-day', on));
  });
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
    const title = el('title').value.trim();
    if (!title) { err.textContent = '請輸入標題'; el('title').focus(); return; }
    const isAllDay = el('allDay').checked;
    const color = (f.querySelector('input[name=cat]:checked') || {}).value || '';
    const body = { summary: title, location: el('location').value.trim() };
    if (isAllDay) {
      const sd = parseYmd(el('sd').value), ed = parseYmd(el('ed').value);
      if (isNaN(sd) || isNaN(ed)) { err.textContent = '日期格式不正確'; return; }
      if (ed < sd) { err.textContent = '結束日期不能早於開始日期'; return; }
      body.start = { date: ymd(sd), dateTime: null, timeZone: null };
      body.end = { date: ymd(addDays(ed, 1)), dateTime: null, timeZone: null };
    } else {
      const s = combine(el('sd').value, el('st').value), en = combine(el('ed').value, el('et').value);
      if (isNaN(s) || isNaN(en)) { err.textContent = '日期或時間格式不正確'; return; }
      if (en < s) { err.textContent = '結束時間不能早於開始時間'; return; }
      const tz = timeZone();
      body.start = { dateTime: toRFC3339(s), timeZone: tz, date: null };
      body.end = { dateTime: toRFC3339(en), timeZone: tz, date: null };
    }
    if (isNew ? color : color !== color0) body.colorId = color || null; // null = 改回日曆預設色
    const desc = el('description').value;
    if (isNew ? desc.trim() : desc !== desc0) body.description = desc;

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
        saved = await createEvent(calId, body);
        const cal = calById(calId);
        if (cal && !cal.visible) await setCalendarVisible(calId, true);
      } else {
        saved = await updateEvent(ev, body);
      }
      closeSheet();
      if (saved) {
        ui.selected = firstDayOf(saved);
        ui.cursor = ui.selected;
      }
      update();
      toast(isNew ? '已新增，Google 日曆也同步了 (•̀ᴗ•́)و' : '已儲存變更');
    } catch (e2) {
      err.textContent = actionErrorText(e2);
      btn.disabled = false;
      btn.textContent = '儲存';
      if (e2 && e2.name === 'AuthError') onAuthExpired();
    }
  });
}

// ---------- 貼圖 ----------
const STICKERS = ['🎂', '❤️', '🎉', '🎁', '💍', '👶', '✈️', '🏖️', '⛰️', '🏕️', '🚗', '🚄',
  '🍻', '🍰', '🍜', '☕', '🍱', '🍣', '💼', '📌', '📝', '💰', '📚', '🎓',
  '🏥', '💊', '🦷', '💇', '🏃', '⚽', '🎵', '🎬', '🎮', '🛍️', '🐶', '🐱',
  '🌸', '🎄', '🎆', '⭐', '🌙', '☀️', '🌧️', '🔥', '😴', '🥳', '💕', '🍀'];

function openStickerPicker(dateStr) {
  const day = parseYmd(dateStr);
  const writable = store.calendars.filter((c) => c.writable);
  if (!writable.length) { toast('沒有可以寫入的日曆'); return; }
  const def = defaultCalendar();
  openSheet(`<div class="sheet-body">
    <h2>幫 ${esc(mdw(day))} 加貼圖</h2>
    ${writable.length > 1 ? `<label class="field">放在哪個日曆（共用日曆的話，對方也看得到）
      <select id="sticker-cal">${writable.map((c) => `<option value="${esc(c.id)}" ${def && c.id === def.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    <div class="sticker-grid">${STICKERS.map((e) => `<button data-action="add-sticker" data-emoji="${esc(e)}" data-date="${esc(dateStr)}" aria-label="貼上 ${esc(e)}">${esc(e)}</button>`).join('')}</div>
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
  if (ui.view === 'month') {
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
    case 'search': return toast('搜尋功能會在第二版加入喔');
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
  if (t.dataset && t.dataset.action === 'toggle-cal') setCalendarVisible(t.dataset.cal, t.checked);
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

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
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
