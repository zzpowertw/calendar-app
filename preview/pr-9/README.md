# 小葉子日曆

直接讀寫 **Google 日曆**、換上自己喜歡介面的行事曆 App（PWA，可以「加到主畫面」當 App 用）。

- 介面：H 版設計（奶油底 × 珊瑚紅 × 粉嫩分類色，TimeTree 式跨天彩條）
- 功能（第一版）：Google 登入、月／週／日檢視、查看／新增／編輯／刪除行程、今日事件清單
- v1.2.0（比照 TimeTree）：搜尋行程、重複行程（可只改／刪這一次或整串）、提醒、複製行程、台灣國定假日（讀 Google 公開節日日曆）、一週從星期一開始
- v1.3.0：備忘錄＋勾選清單（存成 Google 日曆 2000/1/1 的全天活動，標記 `leafcalMemo`，可一鍵排進行事曆）、行程留言（`extendedProperties.shared.lc_*`，共用日曆的人都看得到）、釘選（`leafcalPin`）、直式清單檢視、依開始日期的重複選項（每週三、每月第 1 個星期三…）、最多 3 個提醒
- 同步：打開或切回 App 立刻同步；開著時每 30 秒用 `syncToken` 增量同步（只抓有變動的部分）
- 不需要伺服器、不需要安裝套件，純 HTML／CSS／JavaScript

## 檔案結構

| 檔案 | 用途 |
|---|---|
| `index.html` | 入口頁 |
| `js/config.js` | **設定檔**：Google 用戶端 ID、同步間隔 |
| `js/auth.js` | Google 登入（一般瀏覽器用彈出視窗；iPhone 主畫面 App 用整頁導向） |
| `js/api.js` | 呼叫 Google Calendar API |
| `js/store.js` | 行程快取與同步（syncToken 增量同步、410 時自動完整重抓） |
| `js/app.js` | 畫面與操作 |
| `js/categories.js` | 六種分類色 ↔ Google 活動顏色的對照 |
| `js/demo.js` | 示範模式的假資料 |
| `sw.js`、`manifest.webmanifest` | PWA：離線開啟、加到主畫面 |
| `tools/make-icons.js` | 重新產生 App 圖示（`node tools/make-icons.js`，需要 Playwright） |

## 分類顏色怎麼存

分類存在 Google 日曆的「活動顏色」裡，所以在 Google 日曆改顏色，App 也會跟著變：

| 分類 | Google 活動顏色 |
|---|---|
| 工作 | 藍莓 |
| 截止 | 橘子（香蕉、番茄也算） |
| 戶外 | 羅勒（鼠尾草也算） |
| 家庭 | 紅鶴 |
| 專業 | 葡萄（薰衣草也算） |
| 旅行 | 孔雀 |

沒設定顏色的行程，會依所屬日曆的顏色挑最接近的分類。

## 上線到 GitHub Pages

1. Repo 需要是 **Public**（免費帳號的 GitHub Pages 只支援公開 repo）。
2. GitHub repo → **Settings → Pages** → Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save。
3. 約 1 分鐘後網址會是 `https://zzpowertw.github.io/calendar-app/`。

## PR 預覽網址

`.github/workflows/pages.yml` 會把網站部署到 `gh-pages` 分支：main 的最新版在根目錄，每個 PR 另外放在
`https://zzpowertw.github.io/calendar-app/preview/pr-<編號>/`，合併前可以先用手機測。PR 關閉後預覽會自動刪除。
一次性設定：**Settings → Pages → Source：Deploy from a branch → Branch：`gh-pages` / `(root)`**。
預覽版跟正式版同網域，Google 登入不用多登記任何網址（Safari 開啟時會沿用同一個登入）。

## Google Cloud Console 要登記的網址

在「OAuth 用戶端 ID（網頁應用程式）」裡：

- **已授權的 JavaScript 來源**：`https://zzpowertw.github.io`（本機測試再加 `http://localhost:8080`）
- **已授權的重新導向 URI**：`https://zzpowertw.github.io/calendar-app/`
  （iPhone「加到主畫面」後是用整頁導向登入，少了這個會出現 `redirect_uri_mismatch`）

App 會用到的權限：`calendar.events`（讀寫行程）、`calendar.readonly`（讀取日曆清單）。

App 的「設定」頁也會顯示這兩個網址，可以直接複製。

## 本機測試

```bash
python -m http.server 8080
# 打開 http://localhost:8080
```

沒登入也可以按「先看看示範模式」試用。

## 更新程式後

把 `sw.js` 最上面的 `VERSION` 改一個新號碼，手機上的 App 才會換成新版。

## 已知限制（第一版）

- Google 的登入權杖一小時會過期：電腦瀏覽器會在畫面上方出現「重新連線」按鈕；iPhone 主畫面 App 會自動在背景換新。
- 重複行程在這裡修改或刪除，只會影響「那一次」。
- 搜尋、備忘錄、深色模式、多日曆分色進階功能留到第二版。

## 第三方素材

- 貼圖圖案：[Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji) 扁平版，MIT 授權（見 `assets/stickers/LICENSE-fluentui-emoji.txt`）。
