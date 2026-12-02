// 行程顏色：直接對應 Google 日曆的 11 種「活動顏色」(colorId)。
// 在 Google 日曆幫行程上色，這裡就顯示同一種顏色（換成 H 版的粉嫩底＋深色字）。
// 每種顏色的「名稱」可以在設定頁自訂（例如 藍莓 → 工作），只存在這台裝置。
import { LS } from './auth.js';

const LABEL_KEY = 'leafcal.colorLabels';

// google：Google 日曆的原色；bg / fg：App 裡的粉嫩底色與文字色
export const COLORS = {
  9: { google: '藍莓', def: '工作', hex: '#3F51B5', bg: '#DCEBFF', fg: '#1F4E8C' },
  6: { google: '橘子', def: '截止', hex: '#F4511E', bg: '#FFE2CC', fg: '#8C3B12' },
  10: { google: '羅勒', def: '戶外', hex: '#0B8043', bg: '#D9F2DF', fg: '#1E6B35' },
  4: { google: '紅鶴', def: '家庭', hex: '#E67C73', bg: '#FFDDE6', fg: '#93244A' },
  3: { google: '葡萄', def: '專業', hex: '#8E24AA', bg: '#E9E0FF', fg: '#4E2E9E' },
  7: { google: '孔雀', def: '旅行', hex: '#039BE5', bg: '#D3F0EE', fg: '#155E5A' },
  11: { google: '番茄', def: '番茄', hex: '#D50000', bg: '#FFD9D6', fg: '#9B1C14' },
  5: { google: '香蕉', def: '香蕉', hex: '#F6BF26', bg: '#FFF1C2', fg: '#6E5200' },
  2: { google: '鼠尾草', def: '鼠尾草', hex: '#33B679', bg: '#DDF3EA', fg: '#22654A' },
  1: { google: '薰衣草', def: '薰衣草', hex: '#7986CB', bg: '#E3E7FA', fg: '#36468C' },
  8: { google: '石墨', def: '石墨', hex: '#616161', bg: '#ECE7E3', fg: '#4A433E' },
};
export const COLOR_ORDER = ['9', '6', '10', '4', '3', '7', '11', '5', '2', '1', '8'];

function labels() {
  try { return JSON.parse(LS.get(LABEL_KEY) || '{}') || {}; } catch { return {}; }
}
export function colorLabel(id) {
  const c = COLORS[id];
  if (!c) return '';
  const l = labels()[id];
  return (typeof l === 'string' && l.trim()) || c.def;
}
export function setColorLabels(map) {
  const out = {};
  for (const id of COLOR_ORDER) {
    const v = (map[id] || '').trim().slice(0, 8);
    if (v && v !== COLORS[id].def) out[id] = v;
  }
  LS.set(LABEL_KEY, JSON.stringify(out));
}

// ---------- 由任意顏色產生「粉嫩底＋深色字」 ----------
function rgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [66, 133, 244];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function lum(c) {
  const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const pastelCache = new Map();
export function pastel(hex) {
  if (pastelCache.has(hex)) return pastelCache.get(hex);
  const base = rgb(hex);
  const bg = mix(base, [255, 255, 255], 0.8);
  let t = 0.3, fg = mix(base, [0, 0, 0], t);
  while (contrast(fg, bg) < 5 && t < 0.9) { t += 0.05; fg = mix(base, [0, 0, 0], t); }
  const r = { bg: toHex(bg), fg: toHex(fg) };
  pastelCache.set(hex, r);
  return r;
}

/** 行程要用的顏色：有活動顏色就用它，沒有就用所屬日曆的顏色 */
export function styleOf(ev, cal) {
  const c = ev.colorId && COLORS[ev.colorId];
  if (c) return { bg: c.bg, fg: c.fg, label: colorLabel(ev.colorId), colorId: ev.colorId };
  const p = pastel((cal && cal.color) || '#4285F4');
  return { bg: p.bg, fg: p.fg, label: cal ? cal.name : '日曆預設', colorId: null };
}
