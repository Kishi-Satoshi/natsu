// 環境の値の読み方と既定（第1d回 RL2）。秘密の欄（OPENAI_API_KEY・ALLOWED_EMAIL_DOMAINS・STT_MODEL・TEAM_DOMAIN・POLICY_AUD）は
// 利用者が Cloudflare の画面で入れる。会社のドメインはリポジトリに書かない。
// 試しの宛先（OPENAI_BASE）は http://127.0.0.1:<port> の形のときだけ使い、ほかの値（無い・https・ほかのホスト）は
// 本物の固定の URL にする（本番で取り違えても、会社の鍵をほかのホストへ運ばない）。
// ready は秘密がそろったかだけ（値は出さない）。D1 の表があるか（db）は worker.mjs の /health が見る。
// 第1d回 W-5（Cloudflare Access）: TEAM_DOMAIN（https://<チームの名前>.cloudflareaccess.com の形のときだけ）・POLICY_AUD（64 字の16進の
// ときだけ）・ACCESS_CERTS_BASE（鍵の口の試しの宛先。http://127.0.0.1:<port> ちょうどのときだけ。ほかは TEAM_DOMAIN から鍵を読む）。
// ready.access は TEAM_DOMAIN と POLICY_AUD がそろったか。チームの名前はリポジトリに書かない（Worker の秘密の欄にだけ置く）。
// 第1d回 W-6: 自前のログイン（確認コードのメール）を消したので、Resend とメールの欄（RESEND_API_KEY・MAIL_FROM・RESEND_BASE・
// MAIL_DAILY_MAX）は読まない（入れてあっても ready にも答えにも出ない）。
// 0.14.0 DQ-2（計画 docs/plans/2026-10-26-140.md の決めたこと 53・R47・R50・2026-11-02 の P10・BQ33）: 口述の整えの口のモデル TIDY_MODEL（STT_MODEL と
// 同じ形の照らし。無いか形が違えば既定の gpt-6-luna）と1日の回数 DAILY_USER_TIDY（1人。既定 2,000 回）・DAILY_ALL_TIDY（全体。既定 50,000 回）。
// 0.22.3 BR-1（計画 docs/plans/2026-12-14-private-report.md の R3・R6・K8）: バグの報告の秘密 REPORT_GH_TOKEN（報告のリポジトリだけに効く
// 細かい権限の鍵。見える ASCII の 1〜255 字）・REPORT_REPO（<持ち主>/<報告のリポジトリ>。持ち主は英数字とハイフンの 1〜39 字で頭が英数字、
// 名前は英数字と . _ - の 1〜100 字で .git で終わらず . だけでない）・REPORT_SLACK_URL（https://hooks.slack.com/services/ の下。クエリと
// # を許さない）。ready.report は 3 つがそろい形が合ったか。回数は DAILY_USER_REPORT（1人。既定 5 回）・DAILY_ALL_REPORT（全体。既定 30 回）。
// 試しの宛先 REPORT_GH_BASE（既定 https://api.github.com）・REPORT_SLACK_BASE（Slack の URL の https://hooks.slack.com を置き換える）は、
// OPENAI_BASE と同じく http://127.0.0.1:<port> の形のときだけ使う（本番で取り違えても、鍵と Webhook の URL をほかのホストへ運ばない）。
// 2026-12-23（計画 docs/plans/2026-12-23-stt-model.md）: 文字起こしの既定のモデルを gpt-transcribe にした（gpt-4o-transcribe は 2027-02-26 に止まる）。
// 送る欄の形はモデルの名前で決まる（stt.mjs の OLD_FORM）。秘密 STT_MODEL に gpt-4o-transcribe を入れれば、前の形のまま前のモデルに戻る。

const TEST_BASE = /^http:\/\/127\.0\.0\.1:\d{2,5}(\/[A-Za-z0-9/_-]*)?$/;
const MODEL = /^[a-z0-9][a-z0-9.-]{1,63}$/;
const TEAM_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const AUD_RE = /^[0-9a-f]{64}$/;
const CERTS_TEST_BASE = /^http:\/\/127\.0\.0\.1:\d{2,5}$/;
const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const SLACK_RE = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{1,256}$/;
const GH_TOKEN_RE = /^[\x21-\x7e]{1,255}$/;
const DOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const DEFAULTS = Object.freeze({
  model: 'gpt-transcribe',      // 2026-12-23 に gpt-4o-transcribe から替えた。戻すならこの1行だけ（2027-02-25 まで）
  tidyModel: 'gpt-6-luna',      // 口述の整え（BQ33。2026-11-02 の持ち主の答え）
  openaiBase: 'https://api.openai.com/v1',
  dailyUserSec: 14400,          // 1人 1日 4 時間
  dailyAllSec: 360000,          // 全体 1日 100 時間
  maxAudioBytes: 25 * 1024 * 1024 - 4096,   // OpenAI の 25MB の内（multipart の欄の分を残す）
  dayOffsetMin: 540,            // 日本の日付で数える
  dailyUserTidy: 2000,          // 整えの 1人 1日の回数（BQ20 (a)）
  dailyAllTidy: 50000,          // 整えの全体 1日の回数（R50）
  dailyUserReport: 5,           // バグの報告の 1人 1日の回数（AQPR-7）
  dailyAllReport: 30,           // バグの報告の全体 1日の回数（AQPR-7）
  ghBase: 'https://api.github.com',
});

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const testBase = (v, real) => (typeof v === 'string' && TEST_BASE.test(v) ? v : real);

// 正の整数（max まで）のときだけそれ、ほかは既定
function posInt(v, def, max = Number.MAX_SAFE_INTEGER) {
  const s = text(v);
  if (!/^\d{1,15}$/.test(s)) return def;
  const n = Number(s);
  return n > 0 && n <= max ? n : def;
}

function offsetMin(v, def) {
  const s = text(v);
  if (!/^-?\d{1,4}$/.test(s)) return def;
  const n = Number(s);
  return n >= -720 && n <= 840 ? n : def;
}

function reportRepo(v) {
  const s = text(v);
  if (!REPO_RE.test(s) || /\.git$/i.test(s) || /\/\.+$/.test(s)) return '';
  return s;
}

export function readConfig(env = {}) {
  const e = env || {};
  const domains = new Set(text(e.ALLOWED_EMAIL_DOMAINS).split(',').map((d) => d.trim().toLowerCase()).filter((d) => DOMAIN.test(d)));
  const openaiKey = text(e.OPENAI_API_KEY);
  const hcPilot = new Set(text(e.HC_PILOT).split(',').map((m) => m.trim().toLowerCase()).filter(Boolean));
  const model = MODEL.test(text(e.STT_MODEL)) ? text(e.STT_MODEL) : DEFAULTS.model;
  const tidyModel = MODEL.test(text(e.TIDY_MODEL)) ? text(e.TIDY_MODEL) : DEFAULTS.tidyModel;
  const teamDomain = TEAM_RE.test(text(e.TEAM_DOMAIN)) ? text(e.TEAM_DOMAIN) : '';
  const policyAud = AUD_RE.test(text(e.POLICY_AUD)) ? text(e.POLICY_AUD) : '';
  const reportToken = GH_TOKEN_RE.test(text(e.REPORT_GH_TOKEN)) ? text(e.REPORT_GH_TOKEN) : '';
  const repo = reportRepo(e.REPORT_REPO);
  const slackUrl = SLACK_RE.test(text(e.REPORT_SLACK_URL)) ? text(e.REPORT_SLACK_URL) : '';
  const certsBase = teamDomain && typeof e.ACCESS_CERTS_BASE === 'string' && CERTS_TEST_BASE.test(e.ACCESS_CERTS_BASE) ? e.ACCESS_CERTS_BASE : teamDomain;
  return {
    domains,
    hcOn: text(e.HC_ENABLED) === '1',   // ハラスメントチェックの入り切り。1 のほかは切（計画 docs/plans/2026-12-25-hc-inhouse.md）
    hcPilot,                             // 切の間も、先に試す人のメール
    openaiKey,
    model,
    tidyModel,
    teamDomain,
    policyAud,
    certsBase,
    openaiBase: testBase(e.OPENAI_BASE, DEFAULTS.openaiBase),
    dailyUserSec: posInt(e.DAILY_USER_SEC, DEFAULTS.dailyUserSec),
    dailyAllSec: posInt(e.DAILY_ALL_SEC, DEFAULTS.dailyAllSec),
    maxAudioBytes: posInt(e.MAX_AUDIO_BYTES, DEFAULTS.maxAudioBytes, DEFAULTS.maxAudioBytes),
    dayOffsetMin: offsetMin(e.DAY_OFFSET_MIN, DEFAULTS.dayOffsetMin),
    dailyUserTidy: posInt(e.DAILY_USER_TIDY, DEFAULTS.dailyUserTidy),
    dailyAllTidy: posInt(e.DAILY_ALL_TIDY, DEFAULTS.dailyAllTidy),
    reportToken,
    reportRepo: repo,
    reportSlackUrl: slackUrl,
    ghBase: testBase(e.REPORT_GH_BASE, DEFAULTS.ghBase),
    slackBase: testBase(e.REPORT_SLACK_BASE, ''),
    dailyUserReport: posInt(e.DAILY_USER_REPORT, DEFAULTS.dailyUserReport),
    dailyAllReport: posInt(e.DAILY_ALL_REPORT, DEFAULTS.dailyAllReport),
    ready: { openai: Boolean(openaiKey), domains: domains.size > 0, access: Boolean(teamDomain && policyAud), report: Boolean(reportToken && repo && slackUrl) },
  };
}
