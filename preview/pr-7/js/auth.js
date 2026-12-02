// Google 登入（OAuth 2.0，只在瀏覽器裡，不需要伺服器）
//
// 一般瀏覽器：Google Identity Services（GIS）跳出小視窗登入，不用重新載入頁面。
// iPhone「加到主畫面」後的 App 模式：彈出視窗不穩定，改用「整頁導向」到 Google 再回來，
//   並在權杖過期時自動用 prompt=none 靜默換新（不需要再按一次）。

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
];
const SCOPE_STR = SCOPES.join(' ');

const K = {
  token: 'leafcal.token',
  state: 'leafcal.oauthState',
  consented: 'leafcal.consented',
  silentAt: 'leafcal.silentAt',
  clientId: 'leafcal.clientId',
};

export const LS = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 私密瀏覽等情況 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export function getClientId() {
  return (LS.get(K.clientId) || (window.APP_CONFIG && window.APP_CONFIG.GOOGLE_CLIENT_ID) || '').trim();
}
export function setClientId(v) {
  v = (v || '').trim();
  if (v) LS.set(K.clientId, v); else LS.del(K.clientId);
}
export const isValidClientId = (v) => /^[\w-]+\.apps\.googleusercontent\.com$/.test((v || '').trim());

// 要登記在 Google Cloud Console 的網址
export const jsOrigin = () => location.origin;
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

export const useRedirectFlow = () => window.navigator.standalone === true;

let token = loadToken();

function loadToken() {
  try {
    const t = JSON.parse(LS.get(K.token) || 'null');
    if (t && typeof t.access_token === 'string' && typeof t.expires_at === 'number') return t;
  } catch { /* ignore */ }
  return null;
}
function saveToken(accessToken, expiresIn) {
  const sec = Number(expiresIn) > 0 ? Number(expiresIn) : 3600;
  token = { access_token: accessToken, expires_at: Date.now() + sec * 1000 };
  LS.set(K.token, JSON.stringify(token));
  LS.set(K.consented, '1');
  LS.del(K.silentAt);
}
export function getToken() {
  return token && token.expires_at > Date.now() + 30000 ? token.access_token : null;
}
export function clearToken() {
  token = null;
  LS.del(K.token);
}
export const hasConsented = () => LS.get(K.consented) === '1';

function randomString() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** App 一啟動就呼叫：處理從 Google 導回來時網址 # 後面的登入結果 */
export function consumeRedirect() {
  const h = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  if (!h || !/(^|&)(access_token|error)=/.test(h)) return null;
  const p = new URLSearchParams(h);
  history.replaceState(null, '', location.pathname + location.search);
  const expected = LS.get(K.state);
  LS.del(K.state);
  if (!expected || p.get('state') !== expected) return { error: 'state_mismatch' };
  if (p.get('error')) return { error: p.get('error') };
  const scope = p.get('scope');
  if (scope && !SCOPES.every((s) => scope.split(' ').includes(s))) return { error: 'scope_missing' };
  saveToken(p.get('access_token'), p.get('expires_in'));
  return { ok: true };
}

function redirectSignIn({ silent = false } = {}) {
  const state = randomString();
  LS.set(K.state, state);
  const q = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE_STR,
    include_granted_scopes: 'true',
    state,
  });
  if (silent) q.set('prompt', 'none');
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q.toString());
}

/** 導向模式下權杖過期：自動靜默換新（2 分鐘內最多試一次，避免無限跳轉） */
export function trySilentRenew() {
  if (!useRedirectFlow() || !hasConsented() || !getClientId()) return false;
  const last = Number(LS.get(K.silentAt) || 0);
  if (Date.now() - last < 120000) return false;
  LS.set(K.silentAt, String(Date.now()));
  redirectSignIn({ silent: true });
  return true;
}

let gisPromise = null;
export function preloadGis() {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('無法載入 Google 登入元件，請檢查網路'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

async function popupSignIn() {
  await preloadGis();
  const oauth2 = window.google.accounts.oauth2;
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: getClientId(),
      scope: SCOPE_STR,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        if (!oauth2.hasGrantedAllScopes(r, ...SCOPES)) {
          return reject(new Error('需要勾選「查看及編輯日曆活動」等權限才能使用喔'));
        }
        saveToken(r.access_token, r.expires_in);
        resolve();
      },
      error_callback: (e) => {
        const type = e && e.type;
        reject(new Error(
          type === 'popup_closed' ? '登入視窗被關掉了，再試一次吧'
            : type === 'popup_failed_to_open' ? '登入視窗被瀏覽器擋住了，請允許彈出視窗'
              : '登入沒有完成（' + (type || 'unknown') + '）'));
      },
    });
    client.requestAccessToken({ prompt: hasConsented() ? '' : 'consent' });
  });
}

/** 由使用者點擊觸發的登入 */
export function signIn() {
  if (!getClientId()) return Promise.reject(new Error('還沒設定 Google 用戶端 ID'));
  if (useRedirectFlow()) {
    redirectSignIn();
    return new Promise(() => {}); // 頁面即將跳轉
  }
  return popupSignIn();
}

export function signOut() {
  const t = token && token.access_token;
  if (t) {
    // 撤銷權杖（失敗也沒關係）
    fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), {
      method: 'POST',
      mode: 'no-cors',
    }).catch(() => {});
  }
  clearToken();
  LS.del(K.consented);
  LS.del(K.silentAt);
}
