// 產生 App 圖示：node tools/make-icons.js
const { chromium } = require('playwright');
const path = require('path');
const icon = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" fill="${pad ? '#C2533F' : 'none'}"/>
<g transform="translate(256 256) scale(${pad ? 0.78 : 1}) translate(-256 -256)">
<rect x="${pad ? 0 : 16}" y="${pad ? 0 : 16}" width="${pad ? 512 : 480}" height="${pad ? 512 : 480}" rx="${pad ? 0 : 112}" fill="#C2533F"/>
<rect x="104" y="128" width="304" height="272" rx="44" fill="#FFF7EE"/>
<path d="M104 196h304" stroke="#F1DCC8" stroke-width="14"/>
<rect x="104" y="128" width="304" height="68" rx="34" fill="#FFE2CC"/>
<rect x="104" y="160" width="304" height="36" fill="#FFE2CC"/>
<rect x="168" y="96" width="28" height="68" rx="14" fill="#FFF7EE"/>
<rect x="316" y="96" width="28" height="68" rx="14" fill="#FFF7EE"/>
<path d="M256 362c-52-14-78-52-70-112 60-8 98 18 112 70" fill="#7BC08A"/>
<path d="M256 362c10-50 44-84 104-92 6 58-34 98-104 92z" fill="#4E9E62"/>
<path d="M256 362c-6-30-24-58-56-82M256 362c14-30 40-54 80-70" stroke="#FFF7EE" stroke-width="8" stroke-linecap="round" fill="none"/>
</g></svg>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const out = [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['apple-touch-icon.png', 180, true], ['icon-maskable-512.png', 512, true]];
  for (const [name, size, full] of out) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0;background:transparent">${icon(full).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
    await p.screenshot({ path: path.join(__dirname, '..', 'icons', name), omitBackground: !full });
  }
  await b.close();
})();
