/*
 * relay.js — 文字起こしの中継（relay/。Cloudflare Workers）の住所と、アプリのログインの口（第1d回 RL9）
 *
 *  - RELAY_BASE      中継の住所（workers.dev。会社名を含まない名前: 問い Q7）
 *  - relayProvider   文字起こしの送り先の形 { id, label, base, host, reachUrl }。id は文字起こしをした相手の名前のまま 'openai'
 *                    （ページの route.stt.provider と「クラウド（OpenAI）」の行は今と同じ）。届くかは中継の GET /health で見る
 *  （前の自前のログインの口 makeAccountApi（start・verify・logout。確認コードと札）は第1d回 A-12 で消した。ログインは Cloudflare Access の窓）
 *  第1d回 A-10（RL9・F19・F21。Cloudflare Access のログイン）:
 *  - ACCESS_PARTITION  ログインの窓と中継への要求が使う session の partition（persist: を付けない = メモリの中だけ。cookie を
 *                    ディスクに平文で置かない。しまうのは safeStorage の secrets だけ: 計画「作り替え」の要約の 2）
 *  - LOGIN_URL・LOGOUT_URL  ログインの窓が読む中継の /auth/done・Access のログアウト（中継の住所の /cdn-cgi/access/logout）
 *  - isAccessHost・classifyAuth  stt-cloud.js と同じ関数（Access の答えの分け方。F19）
 *  - loginNavAllowed  ログインの窓が行ってよい所か（https の中継のホストか <チーム>.cloudflareaccess.com。窓の間は最初の Access のホストに留められる）
 *  - makeAccessApi    me()（cookie で GET /v1/me。ログインの直後の確かめと期限）。投げない
 *  - packCookies・unpackCookies  中継のホストちょうどの CF_Authorization（と CF_Binding）だけを、secrets にしまう文字にする・戻す
 *  0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R4）:
 *  - sendReportPart   ［バグを報告する］の部分を1つ、Access の cookie で中継の POST /v1/report か /v1/report/part へ JSON で送る。投げない
 *  （0.14.0 DQ-3 で足した口述の整えの口 tidyText と待つ長さ TIDY_WAIT_MS・TIDY_SEND_MS は、0.15.1 ND-1 で音声入力と一緒に消した: D114。
 *   中継の整えの口 POST /v1/text/tidy は 0.15.0 までのアプリが呼ぶので、中継は変えない: 計画 docs/plans/2026-11-04-151.md の WQ6）
 *
 * 決まり:
 *  - Electron のモジュールは読み込まない。通信は呼ぶ側から request（本番は net.request）と session をもらう（RF2）。
 *    送り方は stt-cloud.postForm（Access の口は session・redirect: 'manual'。時間切れ・返事の大きさの上限）。
 *  - cookie の値は、記録・答え・例外に出さない（packCookies の文字は secrets.js（safeStorage）にだけしまう）。
 *  - 中継の答えの符号は、中継の JSON の { error: '<符号>' } だけを読む（relayErrorCode）。中継の形でない答え
 *    （会社の通信の検査やログインの画面が返した HTML など）は 'server'。
 *  - HTTP の約束は計画 docs/plans/2026-10-19-1d.md の「受け渡す名前と形」（relay/ と同じ）。
 */
'use strict';

const { postForm, CloudSttError, relayErrorCode, isAccessHost, classifyAuth } = require('./stt-cloud');

// 中継の住所（第1d回 A-10。利用者が、会社の PC から Zscaler を通って届くことを確かめた workers.dev の住所。会社名を含まない）。
// 仮の値のまま版を上げると test/relay-base.test.js が赤になる
const RELAY_BASE = 'https://natsu-relay.natsu-code.workers.dev';
const RELAY_HOST = new URL(RELAY_BASE).hostname;
const ACCESS_PARTITION = 'natsu-access';
const LOGIN_URL = `${RELAY_BASE}/auth/done`;
const LOGOUT_URL = `${RELAY_BASE}/cdn-cgi/access/logout`;

const ACCOUNT_TIMEOUT_MS = 15000;

function relayProvider() {
  return { id: 'openai', label: 'OpenAI', base: RELAY_BASE, host: new URL(RELAY_BASE).hostname, reachUrl: `${RELAY_BASE}/health` };
}

// ================= Cloudflare Access（第1d回 A-10） =================

/**
 * ログインの窓が行ってよい所か: https・既定のポート・名前とパスワードなしで、ホストが中継のホストちょうどか <チーム>.cloudflareaccess.com。
 * pinnedAccessHost を渡すと、Access のホストはそれだけ（窓が最初に着いた Access のホストに、その窓の間は留める）
 */
function loginNavAllowed(url, pinnedAccessHost = '') {
  let u;
  try { u = new URL(String(url)); } catch (_) { return false; }
  if (url == null || u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false;
  const host = u.hostname.toLowerCase();
  if (host === RELAY_HOST) return true;
  if (!isAccessHost(host)) return false;
  return !pinnedAccessHost || host === String(pinnedAccessHost).toLowerCase();
}

const ME_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;

/**
 * makeAccessApi({ request, session, base = RELAY_BASE, timeoutMs }) → {
 *   me() → { ok: true, email, exp, via, hc・asks（前の中継には無い） } | { ok: false, code }
 * }
 * cookie（session の partition）で GET {base}/v1/me を開く（redirect: 'manual'・X-Requested-With）。投げない。
 * code: classifyAuth の 'login'・'denied'・'server'（3xx・401・403）、中継の 503 not-ready → 'not-ready'、ほかの答え → 'server'、
 * 200 で形が違えば 'bad-reply'、届かなければ通信の符号（offline・cert・proxy・timeout・net）
 */
function makeAccessApi({ request, session, base = RELAY_BASE, timeoutMs = ACCOUNT_TIMEOUT_MS } = {}) {
  return {
    async me() {
      let res;
      try {
        res = await postForm({ request, session, method: 'GET', url: `${base}/v1/me`, redirect: 'manual', timeoutMs });
      } catch (e) {
        return { ok: false, code: e instanceof CloudSttError ? e.code : 'net' };
      }
      if (res.status === 200) {
        let j = null;
        try { j = JSON.parse(res.body.toString('utf8')); } catch (_) { j = null; }
        if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.email !== 'string' || !ME_EMAIL.test(j.email)
          || !Number.isInteger(j.exp) || (j.via !== 'hdr' && j.via !== 'cookie')) return { ok: false, code: 'bad-reply' };
        return { ok: true, email: j.email, exp: j.exp, via: j.via, ...(typeof j.hc === 'boolean' ? { hc: j.hc } : {}), ...(j.asks !== undefined ? { asks: j.asks } : {}) };   // asks は src/asks.js が照らす
      }
      const auth = classifyAuth(res);
      if (auth) return { ok: false, code: auth };
      if (res.status === 503 && relayErrorCode(res.body) === 'not-ready') return { ok: false, code: 'not-ready' };
      return { ok: false, code: 'server' };
    },
  };
}

const COOKIE_NAMES = new Set(['CF_Authorization', 'CF_Binding']);
const COOKIE_MAX = 8192;
const PACK_MAX = 16384;
const COOKIE_VALUE = /^[\x21-\x2b\x2d-\x3a\x3c-\x7e]+$/;   // 印字できる ASCII（空白・, ・; を除く）
const SAME_SITE = new Set(['unspecified', 'no_restriction', 'lax', 'strict']);

// 中継のホストちょうど（host-only）か '.' ＋中継のホストの、CF_Authorization・CF_Binding だけ → しまう形。ほかは null
function keptCookie(c) {
  if (!c || typeof c !== 'object' || !COOKIE_NAMES.has(c.name)) return null;
  if (typeof c.value !== 'string' || c.value.length > COOKIE_MAX || !COOKIE_VALUE.test(c.value)) return null;
  const domain = typeof c.domain === 'string' ? c.domain.toLowerCase() : '';
  if (domain !== RELAY_HOST && domain !== '.' + RELAY_HOST) return null;
  const out = {
    name: c.name,
    value: c.value,
    path: typeof c.path === 'string' && c.path.startsWith('/') ? c.path : '/',
    secure: c.secure === true,
    httpOnly: c.httpOnly === true,
    sameSite: SAME_SITE.has(c.sameSite) ? c.sameSite : 'unspecified',
    hostOnly: domain === RELAY_HOST,
    domain,
  };
  if (typeof c.expirationDate === 'number' && Number.isFinite(c.expirationDate)) out.expirationDate = c.expirationDate;
  return out;
}

/**
 * packCookies(cookies, { exp }) → secrets にしまう文字 | ''（しまう CF_Authorization が無い・大きすぎる）
 * { v: 1, until, c: [{ name, value, path, secure, httpOnly, sameSite, hostOnly, domain, expirationDate? }] }。
 * until は me() の exp（秒）。無ければしまう cookie のいちばん早い expirationDate（秒に切り捨て）、それも無ければ null
 */
function packCookies(cookies, { exp } = {}) {
  const c = (Array.isArray(cookies) ? cookies : []).map(keptCookie).filter(Boolean);
  if (!c.some((x) => x.name === 'CF_Authorization')) return '';
  let until = null;
  if (Number.isInteger(exp)) until = exp;
  else {
    const ds = c.map((x) => x.expirationDate).filter((d) => d !== undefined);
    if (ds.length) until = Math.floor(Math.min(...ds));
  }
  const text = JSON.stringify({ v: 1, until, c });
  return text.length <= PACK_MAX ? text : '';
}

/**
 * unpackCookies(text, nowSec) → { ok: true, until, cookies } | { ok: false, why: 'shape' | 'expired' | 'old' }
 * 'old' は 0.8.0 の前の試しの札（nt1_）。名前と domain の照らしは packCookies と同じものをもう一度かける（照らしに合わない cookie は捨てる）
 */
function unpackCookies(text, nowSec) {
  if (typeof text !== 'string') return { ok: false, why: 'shape' };
  if (text.startsWith('nt1_')) return { ok: false, why: 'old' };
  let j;
  try { j = JSON.parse(text); } catch (_) { return { ok: false, why: 'shape' }; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.v !== 1 || !Array.isArray(j.c) || !(j.until === null || Number.isInteger(j.until))) {
    return { ok: false, why: 'shape' };
  }
  const cookies = j.c.map(keptCookie).filter(Boolean);
  if (!cookies.some((x) => x.name === 'CF_Authorization')) return { ok: false, why: 'shape' };
  if (j.until !== null && j.until <= nowSec) return { ok: false, why: 'expired' };
  return { ok: true, until: j.until, cookies };
}

// ================= バグの報告（0.22.3 BR-3） =================
const REPORT_PATHS = new Set(['/v1/report', '/v1/report/part']);
const REPORT_TIMEOUT_MS = 20000;
// 時間切れ・つながらない（同じ報告の番号で 10 分の内に続きから送り直せる: R4）
const REPORT_RETRY = new Set(['timeout', 'net', 'offline', 'proxy', 'cert']);

/**
 * sendReportPart({ request, session, path, body, timeoutMs, base = RELAY_BASE }) →
 *   { ok: true, issue }（/v1/report の 200）| { ok: true }（/v1/report/part の 200 { done: true }）| { ok: false, code, retry }
 * body は lib.reportPayload の答え（JSON にして UTF-8 で送る。Content-Type: application/json）。redirect: 'manual'（Access の転送について行かない）。
 * code: 'login'・'denied'（Access と中継の答え: classifyAuth）・中継の JSON の { error } の符号（daily-cap・busy・mismatch・gh-auth など）・
 * 'server'（形の違う答え・200 で形が違う）・通信の符号（timeout・net・offline・proxy・cert）。retry は時間切れ・つながらないとき真
 */
async function sendReportPart({ request, session = null, path, body, timeoutMs = REPORT_TIMEOUT_MS, base = RELAY_BASE } = {}) {
  if (!REPORT_PATHS.has(path) || !body || typeof body !== 'object') return { ok: false, code: 'server', retry: false };
  let res;
  try {
    res = await postForm({ request, session, method: 'POST', url: `${base}${path}`, headers: { 'Content-Type': 'application/json' },
      body: Buffer.from(JSON.stringify(body), 'utf8'), redirect: 'manual', timeoutMs });
  } catch (e) {
    const code = e instanceof CloudSttError ? e.code : 'net';
    return { ok: false, code: code === 'bad-reply' ? 'server' : code, retry: REPORT_RETRY.has(code) };
  }
  if (res.status === 200) {
    let j = null;
    try { j = JSON.parse(res.body.toString('utf8')); } catch (_) { j = null; }
    const plain = j && typeof j === 'object' && !Array.isArray(j);
    if (path === '/v1/report' && plain && Number.isInteger(j.issue) && j.issue >= 1 && j.issue <= 1000000000) return { ok: true, issue: j.issue };
    if (path === '/v1/report/part' && plain && j.done === true) return { ok: true };
    return { ok: false, code: 'server', retry: false };
  }
  const auth = classifyAuth(res);
  if (auth) return { ok: false, code: auth, retry: false };
  return { ok: false, code: relayErrorCode(res.body) || 'server', retry: false };
}

module.exports = { RELAY_BASE, ACCESS_PARTITION, LOGIN_URL, LOGOUT_URL, relayProvider, makeAccessApi,
  isAccessHost, classifyAuth, loginNavAllowed, packCookies, unpackCookies };
// 0.22.3 BR-3: ［バグを報告する］の送り方
Object.assign(module.exports, { REPORT_TIMEOUT_MS, sendReportPart });
