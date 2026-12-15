// バグの報告の口（0.22.3 BR-1。計画 docs/plans/2026-12-14-private-report.md の R2・R3・R6・R9・K4〜K13・K17）。Web の標準の部品だけを使う。
// アプリの［バグを報告する］が、診断の字（0.22.3 の［診断を書き出す］と同じ許した字）を部分に分けて送る。中継は、Access で確かめた
// 人の JWT のメールを足して、報告専用の非公開のリポジトリ（REPORT_REPO）に issue を作り、続きの部分をコメントにし、Slack の
// Incoming Webhook（REPORT_SLACK_URL）に知らせを1通送る。メールはアプリから受けない（JWT のメールだけを使う）。
//
// 約束（アプリ lane/220 の reportPayload・sendReportPart と、test/relay-report.test.js の RC の台が守る形）:
//   どの要求も POST・Content-Type: application/json（415 not-json）・本文は UTF-8 の JSON で 65,536 バイトまで（413 too-large）。
//   Access の cookie（CF_Authorization）か Cf-Access-Jwt-Assertion の人の JWT（サービストークンは 403 denied）。
//   POST /v1/report（1 つ目の部分）の本文はちょうど次の 9 つの欄（知らない欄・欠けた欄は 400 bad-request）:
//     { "v": 1, "id": "<32 桁の小文字の16進>", "ver": "<数.数.数（どれも 1〜4 桁）>", "build": "<7 桁の小文字の16進か空の文字>",
//       "reason": "<小文字・数字・ハイフンの 1〜32 字。頭は小文字か数字>", "lines": <0〜1,000,000 の整数>, "other": <0〜1,000,000 の整数>,
//       "n": <部分の数。1〜8 の整数>, "part": "<1 つ目の部分の字>" }
//     → 200 { issue: <issue の番号> }。同じ人の同じ id の二度目は、作った issue の番号を返して何もしない（2 日の間）。
//   POST /v1/report/part（2 つ目からの部分）の本文はちょうど次の 6 つの欄:
//     { "v": 1, "id": <1 つ目と同じ>, "issue": <1 つ目の答えの番号。1〜10^9 の整数>, "k": <2〜n の整数>, "n": <2〜8 の整数>, "part": "<k つ目の部分の字>" }
//     → 200 { done: true }。同じ k の二度目も 200 { done: true } で何もしない。id と issue が、同じメールで作った報告と違えば 409 mismatch。
//   part の字: 1 字以上・UTF-8 で 58,000 バイトまで（REPORT_PART_MAX_BYTES）・正しい UTF-16（対になっていないサロゲートは 400）・
//     制御の字（U+0000〜U+001F・U+007F〜U+009F）はタブ・LF・CR のほかは 400。CR はそのまま issue に入る（アプリは LF にそろえて送る: M1）。
//     JSON にすると改行・タブ・「"」・「\」は 2 バイトになるので、アプリは JSON の本文全体で 65,536 バイトを越えないことも見る。
//   誤りの答え（どれも { error: <符号> }）: 503 not-ready（秘密がそろわない・Access の秘密）・401 login・403 denied・415 not-json・413 too-large・
//     400 bad-request・409 busy（同じ報告か部分を作っている途中。2 分で取り直せる）・409 mismatch・
//     429 daily-cap（{ error, scope: 'user'|'all', retryAfter: 日付の替わりまでの秒 } と Retry-After。1 人 5 回・全体 30 回: AQPR-7）・
//     503 repo-public（報告のリポジトリが非公開でない）・502 gh-auth|gh-rate|gh-down|gh-other（GitHub の誤り）。
//     Slack に送れなくても、issue ができていれば 200（K10）。
//
//   handleReport(request, env, { cfg, now, ctx }) / handleReportPart(…) → Response（stt.mjs・tidy.mjs と同じ形）
//   handleReport の順（R3）: ready.report（503 not-ready）→ requireAccess（人の JWT だけ）→ 415 → 413 → readReportBody（400）
//     → 番号の取り置き a:r:id:<id>:<メールの sha256 の先頭 16 字>（済んでいれば同じ issue・途中で 2 分の内なら 409 busy・過ぎていれば取り直す）
//     → 1日の回数（limits.mjs の reserveUsage。1人 a:r:u:<メールの sha256 の先頭 32 字>・全体 a:r:all。越えれば取り置きを戻して 429）
//     → GET /repos/<REPORT_REPO>（private === true・visibility === 'private'・full_name が同じ（大文字と小文字は同じと見る）でなければ 503 repo-public）
//     → POST /repos/<REPORT_REPO>/issues（題・本文・ラベル bug と from-app。422 なら 1 秒あけて1回だけラベル無し）
//     → 取り置きに issue の番号を書く → Slack（ctx.waitUntil。答えを待たせない）→ 200 { issue }
//     issue を作る前の誤り（GitHub・repo-public）は、1 人の数えと番号の取り置きを戻す（全体の数えと失敗の数えは戻さない: K5・H2）。
//   handleReportPart の順: 同じ照らし → a:r:id:<id>:<このメールの印> が issue を指す（違えば 409 mismatch）
//     → 部分の取り置き a:r:p:<id>:<k>（済んでいれば 200・途中で 2 分の内なら 409 busy）→ POST …/issues/<issue>/comments（頭「（続き k/n）」）
//     → 取り置きに 1 → 200 { done: true }。GitHub の誤りは 502 で部分の取り置きを戻す。
//   取り置きの行は counters（key・win・n）に置く（表の形は変えない: K4）。win は書いた秒、n は済んだ物の番号（部分は 1）か、
//   作っている途中の印（負の乱数。同時の二つのどちらが取ったかを見分ける）。今の片付け（limits.mjs）で 2 日の後に消える。
//   失敗の知らせ（GitHub の誤りと repo-public）: 失敗の数え a:r:fail（1 日の窓。戻さない）が 5 までのときだけ、同じ符号の
//   a:r:fail:<符号>（win は最後に送った秒）が 1 時間より前なら Slack に1通（K17）。鍵の期限（答えの見出し github-authentication-token-expiration）
//   が 30 日を切ったら、a:r:exp（1 日の窓）で 1 日 1 通「あと n 日」。
//   記録は logEvent の st・r・ms・n・scope だけ（ev は report・report.part・report.slack）。メール・題・本文・鍵・Webhook の URL は書かない（R9）。
//   外への要求は redirect: 'manual'・GitHub 10 秒・Slack 5 秒で切る。GitHub の見出しは Accept・X-GitHub-Api-Version・User-Agent: natsu-relay・
//   Authorization: Bearer <鍵>。1 回の要求で GitHub に書くのは1つ（ラベルの作り直しのほか）。部分の間の 1 秒はアプリが待つ。
//   Slack のリンクは https://github.com/<REPORT_REPO>/issues/<番号> を中継が作る（GitHub の答えの URL は使わない）。値の & < > は置き換える。

import { json, readCapped, sha256hex } from './http.mjs';
import { requireAccess, accessError } from './access.mjs';
import { dayNumber, secondsToDayEnd, reserveUsage } from './limits.mjs';
import { logEvent } from './log.mjs';

export const REPORT_BODY_MAX_BYTES = 64 * 1024;
export const REPORT_PART_MAX_BYTES = 58000;
export const REPORT_PARTS_MAX = 8;
export const REPORT_COUNT_MAX = 1000000;
export const REPORT_ISSUE_MAX = 1000000000;
// 欄の形（アプリの src/mainlib.js も同じ字を持つ。約束の試し RC-3 が照らす）
export const REPORT_FIELDS = Object.freeze({
  id: /^[0-9a-f]{32}$/,
  ver: /^\d{1,4}\.\d{1,4}\.\d{1,4}$/,
  build: /^(?:[0-9a-f]{7})?$/,
  reason: /^[a-z0-9][a-z0-9-]{0,31}$/,
});
export const FIRST_KEYS = Object.freeze(['build', 'id', 'lines', 'n', 'other', 'part', 'reason', 'v', 'ver']);
export const PART_KEYS = Object.freeze(['id', 'issue', 'k', 'n', 'part', 'v']);
export const REPORT_LABELS = Object.freeze(['bug', 'from-app']);
export const HOLD_SEC = 120;
export const GH_TIMEOUT_MS = 10000;
export const SLACK_TIMEOUT_MS = 5000;
export const GH_WRITE_GAP_MS = 1000;
export const SLACK_GAP_MS = 1000;
export const FAIL_NOTICE_DAY_MAX = 5;
export const FAIL_NOTICE_GAP_SEC = 3600;
export const EXPIRY_WARN_DAYS = 30;
export const REPORT_USER_KEY_HEAD = 'a:r:u:';
export const REPORT_ALL_KEY = 'a:r:all';
const ANSWER_MAX_BYTES = 512 * 1024;
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;
const DAY = 86400;
const enc = new TextEncoder();

const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const sameKeys = (v, keys) => {
  const ks = Object.keys(v).sort();
  return ks.length === keys.length && ks.every((k, i) => k === keys[i]);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function partOk(s) {
  if (typeof s !== 'string' || s.length === 0) return false;
  if (CTRL.test(s) || LONE.test(s)) return false;
  return enc.encode(s).byteLength <= REPORT_PART_MAX_BYTES;
}

export function readReportBody(v) {
  if (!isPlain(v) || !sameKeys(v, FIRST_KEYS)) return { ok: false };
  const b = {};
  for (const k of FIRST_KEYS) b[k] = own(v, k);
  if (b.v !== 1) return { ok: false };
  for (const k of ['id', 'ver', 'build', 'reason']) if (typeof b[k] !== 'string' || !REPORT_FIELDS[k].test(b[k])) return { ok: false };
  if (!intIn(b.lines, 0, REPORT_COUNT_MAX) || !intIn(b.other, 0, REPORT_COUNT_MAX)) return { ok: false };
  if (!intIn(b.n, 1, REPORT_PARTS_MAX)) return { ok: false };
  if (!partOk(b.part)) return { ok: false };
  return { ok: true, ...b };
}

export function readPartBody(v) {
  if (!isPlain(v) || !sameKeys(v, PART_KEYS)) return { ok: false };
  const b = {};
  for (const k of PART_KEYS) b[k] = own(v, k);
  if (b.v !== 1 || typeof b.id !== 'string' || !REPORT_FIELDS.id.test(b.id)) return { ok: false };
  if (!intIn(b.issue, 1, REPORT_ISSUE_MAX) || !intIn(b.n, 2, REPORT_PARTS_MAX) || !intIn(b.k, 2, b.n)) return { ok: false };
  if (!partOk(b.part)) return { ok: false };
  return { ok: true, ...b };
}

// 字の中のいちばん長い「`」の並びより1つ長い囲み（3 より短くしない）。囲みの中では @名前 と #番号 の知らせ・リンクが起きない（R9）
export function fenceFor(text) {
  let max = 0;
  for (const m of String(text).matchAll(/`+/g)) max = Math.max(max, m[0].length);
  return '`'.repeat(Math.max(3, max + 1));
}

// 囲みの行・LF・字・LF・囲みの行・LF（字の終わりに LF があっても足す。囲みの中の字が送った字とちょうど同じになる）
export function fenced(text) {
  const f = fenceFor(text);
  return `${f}\n${text}\n${f}\n`;
}

const pad2 = (x) => String(x).padStart(2, '0');

// 時刻の字（DAY_OFFSET_MIN でずらした暦）: title は「12/14 10:31」、body は「2026-12-14 10:31（+09:00）」
export function stampOf(sec, offsetMin) {
  const d = new Date((sec + offsetMin * 60) * 1000);
  const hm = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  const a = Math.abs(offsetMin);
  const off = `${offsetMin < 0 ? '-' : '+'}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
  return {
    title: `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hm}`,
    body: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${hm}（${off}）`,
  };
}

// 題（K13。メールは入れない: K11）
export function issueTitle({ stamp, b }) {
  return `バグの報告: NaTsu ${b.ver}・${b.reason}・${stamp.title}`;
}

export function issueBody({ email, stamp, b }) {
  const more = b.n > 1 ? `（続きはこの下のコメント ${Array.from({ length: b.n - 1 }, (_, i) => `${i + 2}/${b.n}`).join('・')}。古い記録の行ほど後ろ）` : '';
  return [
    'バグの報告（NaTsu のアプリの［バグを報告する］から）',
    '',
    `- 送った人: \`${email}\``,
    `- 受けた時刻: ${stamp.body}`,
    `- 版: NaTsu ${b.ver}${b.build ? `（build ${b.build}）` : ''}`,
    `- 理由の符号: ${b.reason}`,
    `- 記録の行: ${b.lines}（入れていない行 ${b.other}）`,
    `- 報告の番号: ${b.id.slice(0, 12)}（先頭 12 字）`,
    `- 分けた数: ${b.n}${more}`,
    '',
    fenced(b.part),
  ].join('\n');
}

export function commentBody(b) {
  return `（続き ${b.k}/${b.n}）\n\n${fenced(b.part)}`;
}

// Slack の字（値の & < > を Slack の決まりで置き換える。リンクだけは <URL|字> の形で中継が作る）
export function slackEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
const linkOf = (link, issue) => `<${slackEscape(link)}|#${issue}>`;

export function slackReportText({ email, stamp, ver, reason, n, link, issue }) {
  return `バグの報告: ${slackEscape(email)}・${slackEscape(stamp)}・NaTsu ${slackEscape(ver)}・${slackEscape(reason)}・分けた数 ${n}・${linkOf(link, issue)}`;
}

export function slackFailText({ code, email, stamp, ver, k, n, link, issue }) {
  if (code === 'repo-public') {
    return `バグの報告を上げませんでした（報告の置き場所が非公開ではありません）: ${slackEscape(email)}・${slackEscape(stamp)}・NaTsu ${slackEscape(ver)}。`
      + '中継の REPORT_REPO と、報告のリポジトリが非公開かを確かめてください。';
  }
  if (k) {
    return `バグの報告の続き（${k}/${n}）を GitHub に上げられませんでした（${slackEscape(code)}）: ${slackEscape(email)}・${slackEscape(stamp)}・${linkOf(link, issue)}。`
      + '本人の PC にファイルを書き出すよう伝えました。';
  }
  return `バグの報告を GitHub に上げられませんでした（${slackEscape(code)}）: ${slackEscape(email)}・${slackEscape(stamp)}・NaTsu ${slackEscape(ver)}。`
    + '本人の PC にファイルを書き出すよう伝えました。';
}

export function slackExpiryText(days) {
  return `バグの報告の鍵は、あと ${days} 日で切れます。管理者の手順 R の 2 で作り直し、4 で差し替えてください。`;
}

// 見出し github-authentication-token-expiration（「2026-12-15 04:10:19 UTC」か「… +0900」）→ UNIX 秒 | null
export function expiryOf(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) (UTC|[+-]\d{4})$/.exec(String(v == null ? '' : v).trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  let off = 0;
  if (m[7] !== 'UTC') off = (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(3, 5)));
  return Date.UTC(y, mo - 1, d, h, mi, s) / 1000 - off * 60;
}

// ---------------------------------------------------------------- D1（counters）
const nOf = (r) => Number(((r && r.results) || [])[0]?.n) || 0;
const READ_SQL = 'SELECT n FROM counters WHERE key = ?1';
// 取り置き: 行が無いか、作っている途中（n <= 0）で HOLD_SEC を過ぎていれば、今の秒と自分の印（負の乱数）で取る
const CLAIM_SQL = 'INSERT INTO counters (key, win, n) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET win = excluded.win, n = excluded.n '
  + 'WHERE counters.n <= 0 AND counters.win <= ?4';
const ADD_SQL = 'INSERT INTO counters (key, win, n) VALUES (?1, ?2, 1) ON CONFLICT (key) DO UPDATE SET '
  + 'n = CASE WHEN counters.win = excluded.win THEN counters.n + 1 ELSE 1 END, win = excluded.win';

function mark() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return -1 - (a[0] % 2147483646);
}

// → { state: 'done', n } | { state: 'busy' } | { state: 'mine', nonce }
async function claim(db, key, t) {
  const nonce = mark();
  const res = await db.batch([db.prepare(CLAIM_SQL).bind(key, t, nonce, t - HOLD_SEC), db.prepare(READ_SQL).bind(key)]);
  const got = nOf(res[1]);
  if (got > 0) return { state: 'done', n: got };
  if (got === nonce) return { state: 'mine', nonce };
  return { state: 'busy' };
}

async function settleClaim(db, key, nonce, n) {
  await db.prepare('UPDATE counters SET n = ?3 WHERE key = ?1 AND n = ?2').bind(key, nonce, n).run();
}

async function releaseClaim(db, key, nonce) {
  try { await db.prepare('DELETE FROM counters WHERE key = ?1 AND n = ?2').bind(key, nonce).run(); } catch (_) { /* 2 分で取り直せる */ }
}

async function refundUser(db, userKey, day) {
  try { await db.prepare('UPDATE counters SET n = MAX(0, n - 1) WHERE key = ?1 AND win = ?2').bind(userKey, day * DAY).run(); } catch (_) { /* 多く数えたまま */ }
}

// 窓 win の数えに 1 を足して、足した後の値
async function bump(db, key, win) {
  const res = await db.batch([db.prepare(ADD_SQL).bind(key, win), db.prepare(READ_SQL).bind(key)]);
  return nOf(res[1]);
}

// ---------------------------------------------------------------- GitHub
async function discard(res) {
  try { if (res.body) await res.body.cancel(); } catch (_) { /* 捨てるだけ */ }
}

async function readJsonCapped(res) {
  try {
    const bytes = await readCapped(res, ANSWER_MAX_BYTES);
    if (bytes === null) return null;
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (_) {
    return null;
  }
}

function ghCode(res) {
  const st = res.status;
  if (st === 401) return 'gh-auth';
  if (st === 429 || (st === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')))) return 'gh-rate';
  if (st >= 500) return 'gh-down';
  return 'gh-other';
}

// GitHub へ1回。→ { res } | { code: 'gh-down' }（届かない・切れた・時間切れ。例外の文は写さない）
async function gh(cfg, method, p, body) {
  const headers = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'natsu-relay',
    authorization: 'Bearer ' + cfg.reportToken,
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  try {
    const res = await fetch(cfg.ghBase + p, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(GH_TIMEOUT_MS),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { res };
  } catch (_) {
    return { code: 'gh-down' };
  }
}

// 報告のリポジトリが非公開か（R3 の (8)）。→ { ok: true, expiresAt } | { ok: false, code }
async function repoCheck(cfg) {
  const r = await gh(cfg, 'GET', `/repos/${cfg.reportRepo}`);
  if (!r.res) return { ok: false, code: r.code };
  const expiresAt = expiryOf(r.res.headers.get('github-authentication-token-expiration'));
  if (r.res.status !== 200) {
    await discard(r.res);
    return { ok: false, code: ghCode(r.res) };
  }
  const j = await readJsonCapped(r.res);
  if (!isPlain(j)) return { ok: false, code: 'gh-other' };
  const fullName = typeof j.full_name === 'string' ? j.full_name.toLowerCase() : '';
  if (j.private !== true) return { ok: false, code: 'repo-public' };
  if (j.visibility !== 'private') return { ok: false, code: 'repo-public' };
  if (fullName !== cfg.reportRepo.toLowerCase()) return { ok: false, code: 'repo-public' };
  return { ok: true, expiresAt };
}

// issue を作る（R3 の (9)）。→ { ok: true, number } | { ok: false, code }
async function createIssue(cfg, issue) {
  let r = await gh(cfg, 'POST', `/repos/${cfg.reportRepo}/issues`, { ...issue, labels: [...REPORT_LABELS] });
  if (r.res && r.res.status === 422) {
    await discard(r.res);
    await sleep(GH_WRITE_GAP_MS);   // GitHub の書き込みの間は 1 秒以上あける
    r = await gh(cfg, 'POST', `/repos/${cfg.reportRepo}/issues`, issue);
  }
  if (!r.res) return { ok: false, code: r.code };
  if (r.res.status !== 201) {
    await discard(r.res);
    return { ok: false, code: ghCode(r.res) };
  }
  const j = await readJsonCapped(r.res);
  const number = isPlain(j) ? j.number : null;
  if (!intIn(number, 1, REPORT_ISSUE_MAX)) return { ok: false, code: 'gh-other' };
  return { ok: true, number };
}

async function createComment(cfg, issue, body) {
  const r = await gh(cfg, 'POST', `/repos/${cfg.reportRepo}/issues/${issue}/comments`, { body });
  if (!r.res) return { ok: false, code: r.code };
  await discard(r.res);
  return r.res.status === 201 ? { ok: true } : { ok: false, code: ghCode(r.res) };
}

// ---------------------------------------------------------------- Slack
function slackTarget(cfg) {
  return cfg.slackBase ? cfg.slackBase + cfg.reportSlackUrl.slice('https://hooks.slack.com'.length) : cfg.reportSlackUrl;
}

async function postSlack(cfg, text) {
  let st = 0;
  let ok = false;
  try {
    const res = await fetch(slackTarget(cfg), {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
    });
    st = res.status;
    const body = st === 200 ? (await res.text()).trim() : '';
    if (st !== 200) await discard(res);
    ok = st === 200 && body === 'ok';
  } catch (_) {
    ok = false;   // 届かない・時間切れ。例外の文は写さない
  }
  logEvent('report.slack', { st, r: ok ? 'ok' : 'slack-fail' });
  return ok;
}

// → どれも送れたか（答えには使わない: K10）
async function sendSlack(cfg, texts) {
  let all = true;
  for (let i = 0; i < texts.length; i++) {
    if (i > 0) await sleep(SLACK_GAP_MS);   // Slack の Incoming Webhook は 1 秒に 1 つ
    if (!(await postSlack(cfg, texts[i]))) all = false;
  }
  return all;
}

// 答えの後に Slack へ（ctx.waitUntil。Slack の失敗は報告の答えを変えない: K10）
function later(ctx, cfg, texts) {
  if (!texts.length) return;
  const p = sendSlack(cfg, texts).catch(() => {});
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
}

// 失敗の知らせを送ってよいか（K17。失敗の数えは戻さない）
async function mayNotifyFail(db, code, t, day) {
  try {
    const fails = await bump(db, 'a:r:fail', day * DAY);
    if (fails > FAIL_NOTICE_DAY_MAX) return false;
    const got = await claimGap(db, 'a:r:fail:' + code, t);
    return got;
  } catch (_) {
    return false;
  }
}

// 同じ符号の知らせは FAIL_NOTICE_GAP_SEC に1通（win は最後に送った秒。n は取った印）
async function claimGap(db, key, t) {
  const nonce = -mark();
  const res = await db.batch([
    db.prepare('INSERT INTO counters (key, win, n) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET win = excluded.win, n = excluded.n WHERE counters.win <= ?4')
      .bind(key, t, nonce, t - FAIL_NOTICE_GAP_SEC),
    db.prepare(READ_SQL).bind(key),
  ]);
  return nOf(res[1]) === nonce;
}

// ---------------------------------------------------------------- 口
// 両方の道の頭: ready → Access → 415 → 413 → 形の照らし。→ { fail: [st, body] } | { email, b }
async function admit(request, env, cfg, now, ctx, read) {
  if (!cfg.ready.report) return { fail: [503, { error: 'not-ready' }] };
  const s = await requireAccess(request, env, cfg, { now, ctx });   // 人の JWT だけ（ctx.access は /health のほかでは見ない）
  if (!s.ok) return { fail: [s.st, { error: accessError(s.st) }] };
  if (!(request.headers.get('content-type') || '').trim().toLowerCase().startsWith('application/json')) return { fail: [415, { error: 'not-json' }] };
  const raw = await readCapped(request, REPORT_BODY_MAX_BYTES);
  if (raw === null) return { fail: [413, { error: 'too-large' }] };
  let v;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch (_) { return { fail: [400, { error: 'bad-request' }] }; }
  const b = read(v);
  if (!b.ok) return { fail: [400, { error: 'bad-request' }] };
  return { email: s.email, b };
}

const issueLink = (cfg, issue) => `https://github.com/${cfg.reportRepo}/issues/${issue}`;

export async function handleReport(request, env, { cfg, now, ctx }) {
  const started = Date.now();
  let n;
  let scope;
  const done = (st, body, headers = {}, r) => {
    logEvent('report', { st, r: r || body.error || 'ok', ms: Date.now() - started, n, scope });
    return json(st, body, headers);
  };
  const a = await admit(request, env, cfg, now, ctx, readReportBody);
  if (a.fail) return done(...a.fail);
  const { email, b } = a;
  n = b.n;
  const db = env.DB;
  const t = Math.floor(now() / 1000);
  const day = dayNumber(t, cfg.dayOffsetMin);
  const hash = await sha256hex(email);
  const idKey = `a:r:id:${b.id}:${hash.slice(0, 16)}`;
  const hold = await claim(db, idKey, t);
  if (hold.state === 'done') return done(200, { issue: hold.n }, {}, 'again');
  if (hold.state === 'busy') return done(409, { error: 'busy' });
  const userKey = REPORT_USER_KEY_HEAD + hash.slice(0, 32);
  const held = await reserveUsage(db, { userKey, day, sec: 1, userMax: cfg.dailyUserReport, allMax: cfg.dailyAllReport, allKey: REPORT_ALL_KEY });
  if (!held.ok) {
    await releaseClaim(db, idKey, hold.nonce);
    scope = held.scope;
    const retryAfter = secondsToDayEnd(t, cfg.dayOffsetMin);
    return done(429, { error: 'daily-cap', scope: held.scope, retryAfter }, { 'retry-after': String(retryAfter) });
  }
  const stamp = stampOf(t, cfg.dayOffsetMin);
  // issue を作る前の誤り: 1 人の数えと番号の取り置きを戻し（全体の数えは戻さない）、失敗の知らせ
  const failed = async (code) => {
    await refundUser(db, userKey, day);
    await releaseClaim(db, idKey, hold.nonce);
    if (await mayNotifyFail(db, code, t, day)) later(ctx, cfg, [slackFailText({ code, email, stamp: stamp.title, ver: b.ver })]);
    return done(code === 'repo-public' ? 503 : 502, { error: code });
  };
  const repo = await repoCheck(cfg);
  if (!repo.ok) return failed(repo.code);
  const made = await createIssue(cfg, { title: issueTitle({ stamp, b }), body: issueBody({ email, stamp, b }) });
  if (!made.ok) return failed(made.code);
  try { await settleClaim(db, idKey, hold.nonce, made.number); } catch (_) { /* issue はできた。答えは 200 のまま */ }
  const texts = [slackReportText({ email, stamp: stamp.title, ver: b.ver, reason: b.reason, n: b.n, link: issueLink(cfg, made.number), issue: made.number })];
  if (repo.expiresAt !== null) {
    const days = Math.floor((repo.expiresAt - t) / DAY);
    if (days >= 0 && days < EXPIRY_WARN_DAYS) {
      let first = false;
      try { first = (await bump(db, 'a:r:exp', day * DAY)) === 1; } catch (_) { first = false; }
      if (first) texts.push(slackExpiryText(days));
    }
  }
  later(ctx, cfg, texts);
  return done(200, { issue: made.number });
}

export async function handleReportPart(request, env, { cfg, now, ctx }) {
  const started = Date.now();
  let n;
  const done = (st, body, r) => {
    logEvent('report.part', { st, r: r || body.error || 'ok', ms: Date.now() - started, n });
    return json(st, body);
  };
  const a = await admit(request, env, cfg, now, ctx, readPartBody);
  if (a.fail) return done(...a.fail);
  const { email, b } = a;
  n = b.k;
  const db = env.DB;
  const t = Math.floor(now() / 1000);
  const hash = await sha256hex(email);
  const owner = await db.prepare(READ_SQL).bind(`a:r:id:${b.id}:${hash.slice(0, 16)}`).first('n');
  if (Number(owner) !== b.issue) return done(409, { error: 'mismatch' });   // ほかの人の issue・作っていない報告にコメントしない
  const pKey = `a:r:p:${b.id}:${b.k}`;
  const hold = await claim(db, pKey, t);
  if (hold.state === 'done') return done(200, { done: true }, 'again');
  if (hold.state === 'busy') return done(409, { error: 'busy' });
  const out = await createComment(cfg, b.issue, commentBody(b));
  if (!out.ok) {
    await releaseClaim(db, pKey, hold.nonce);
    const day = dayNumber(t, cfg.dayOffsetMin);
    if (await mayNotifyFail(db, out.code, t, day)) {
      later(ctx, cfg, [slackFailText({ code: out.code, email, stamp: stampOf(t, cfg.dayOffsetMin).title, k: b.k, n: b.n, link: issueLink(cfg, b.issue), issue: b.issue })]);
    }
    return done(502, { error: out.code });
  }
  try { await settleClaim(db, pKey, hold.nonce, 1); } catch (_) { /* コメントはできた */ }
  return done(200, { done: true });
}
