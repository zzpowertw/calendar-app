/*
 * 小葉子日曆：設定檔
 *
 * GOOGLE_CLIENT_ID：到 Google Cloud Console 建立「OAuth 用戶端 ID（網頁應用程式）」後貼在這裡。
 *   例：'1234567890-abcdefg.apps.googleusercontent.com'
 *   留空也沒關係：App 的「設定」頁可以直接貼上（只存在這台裝置）。
 */
window.APP_CONFIG = {
  GOOGLE_CLIENT_ID: '922177456214-u7lng0c13iqkeiveokme428k1beigfvc.apps.googleusercontent.com',
  // App 開著時，多久跟 Google 增量同步一次（毫秒）
  SYNC_INTERVAL_MS: 30000,
};
