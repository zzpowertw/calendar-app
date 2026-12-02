// 行程分類（H 版色票）。分類存在 Google 日曆的「活動顏色」(colorId) 裡，
// 所以在 Google 日曆改顏色，這邊也會跟著變。

export const CATS = {
  work: { label: '工作', bg: '#DCEBFF', fg: '#1F4E8C', colorId: '9' }, // 藍莓
  due: { label: '截止', bg: '#FFE2CC', fg: '#8C3B12', colorId: '6' }, // 橘子
  out: { label: '戶外', bg: '#D9F2DF', fg: '#1E6B35', colorId: '10' }, // 羅勒
  home: { label: '家庭', bg: '#FFDDE6', fg: '#93244A', colorId: '4' }, // 紅鶴
  pro: { label: '專業', bg: '#E9E0FF', fg: '#4E2E9E', colorId: '3' }, // 葡萄
  trip: { label: '旅行', bg: '#D3F0EE', fg: '#155E5A', colorId: '7' }, // 孔雀
};
export const CAT_ORDER = Object.keys(CATS);

// Google 的 11 種活動顏色 → 最接近的分類
const FROM_COLOR_ID = {
  1: 'pro', 2: 'out', 3: 'pro', 4: 'home', 5: 'due', 6: 'due',
  7: 'trip', 8: 'work', 9: 'work', 10: 'out', 11: 'due',
};

// 沒設定活動顏色的行程：依日曆本身的顏色色相，挑最接近的分類
export function catKeyFromHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 'work';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.12) return 'work';
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 330) return 'home';
  if (h < 65) return 'due';
  if (h < 160) return 'out';
  if (h < 200) return 'trip';
  if (h < 255) return 'work';
  return 'pro';
}

export function catKeyOf(ev, cal) {
  if (ev.colorId && FROM_COLOR_ID[ev.colorId]) return FROM_COLOR_ID[ev.colorId];
  return (cal && cal.cat) || 'work';
}
