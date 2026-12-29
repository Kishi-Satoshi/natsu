/*
 * codex-cli.js — 利用者の ChatGPT（Codex）（codex）を呼ぶ部品（0.22.0 CX-1。計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4・F343〜F345）
 *
 * 設定の「要約に使う AI」で ChatGPT（Codex）を選んだ人の要約は、利用者が自分で入れて ChatGPT のアカウントでログインした公式の Codex を
 * 子のプロセスで呼んで作る（codex exec。文字起こしは標準入力）。NaTsu は codex を同梱しない・改変しない・ログインの情報を読まない。
 * 口の形は src/claude-cli.js と同じ（探す・環境・ログインの確かめ・要約・確かめの要求・見える窓・文・記録の1語）。子を起こすのは
 * claude-cli.js の runChild の1か所（shell なし・時間切れ・stdout の上限・stderr を記録に写さない）を分けて使う。
 * Electron を読まない。失敗しても Claude Code へは回さない（それは呼び手 main の決まり。F343）。
 *
 * 資料（計画の C2。2026-12-09 に読んだ。日付の無いページが多い）: OpenAI の Codex の公式の資料（入れ方・codex exec・codex login・設定）。
 * 確かめずに作る（AQ220-14）。次の字と形は公式に書かれていないか試していないので、見分けは「できる範囲で」にしてある:
 *  - `codex login status` の字（ChatGPT か API キーか）。非公式の写しの「Logged in using ChatGPT」「Logged in using an API key - …」に合わせ、
 *    API キーと読める字（api key・api-key・apikey。大小を問わない）があれば断る。0 で終わり、どちらとも読めない字なら通す。
 *  - 失敗の字（上限・ログイン切れ・混み合い）。字が分からなければ failed（［要約を生成］でもう一度）。
 *  - 止める設定（features.shell_tool・web_search・features.view_image・history.persistence）がどこまで効くか、--ignore-user-config の
 *    ときにログインを読めるか、--ephemeral の有る版か。知らない引数で断られたら old-version（入れ直しの案内）。
 *
 * 守りの理由:
 *  - API キーの変数（OPENAI_API_KEY・CODEX_API_KEY・CODEX_ACCESS_TOKEN・OPENAI_BASE_URL）が子に渡ると、利用者の ChatGPT のプランではなく
 *    従量課金（か別の窓口）で動く。Windows の変数は名前の大小が混ざるので、大小を問わず外す（childEnv。F345）。
 *  - 利用者の設定（config.toml）は読まない（--ignore-user-config。別の課金・窓口・MCP・道具を通らない。F345）。
 *  - PC を操作させない（F344）: 読むだけの制限（--sandbox read-only）・聞かない（approval_policy never）・コマンドの道具・Web 検索・
 *    画像を見る道具を切る・記録（履歴とセッション）を残さない（--ephemeral・history.persistence）。作業フォルダは NaTsu が作る空のフォルダ。
 *  - shell: false で呼ぶ。引数は決まった文字だけ、利用者の文は標準入力で渡す（最後の引数 '-' = 指示を標準入力から読む）。だから npm 版の
 *    codex.cmd・.bat・.ps1 は使わず、PowerShell の公式の入れ方（INSTALL_CMD）で入れた codex.exe を案内する。
 *  - メモの画像は渡さない（AQ220-8。作業のフォルダに何も書かない決まり RF31。Codex は画像をファイルの場所でしか受けない）。
 *  - モデルは渡さない（-m なし。各自のプランの既定）。
 */
'use strict';

const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { runChild, envGet, splitPath, powershellExe, encodePs, WRAPPER_EXT } = require('./claude-cli');

const STRIP = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'OPENAI_BASE_URL', 'ELECTRON_RUN_AS_NODE'];
const STDIN_MAX = 9 * 1024 * 1024;      // Claude Code と同じ上限
const RUN_TIMEOUT_MS = 15 * 60 * 1000;
const AUTH_TIMEOUT_MS = 30 * 1000;
const PING_TIMEOUT_MS = 60 * 1000;
const NAME = 'ChatGPT';   // 画面と窓の中の字の名前（窓の字は単引用符の中に置くので ' を含めない）
const ASK = '標準入力の指示に従い、会議の文字起こしから議事録を作成してください。本文だけを出力してください。';
const PING_ASK = 'ping';
const INSTALL_CMD = 'irm https://chatgpt.com/codex/install.ps1 | iex';
const UNKNOWN_FLAG_RE = /unexpected argument|unrecognized subcommand|unknown option|unrecognized option|found argument .* which wasn't expected/i;
const API_LOGIN_RE = /api[ -]?key/i;

function findCodex({ configured = '', env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  const win = platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const has = (p) => { try { return !!exists(p); } catch (_) { return false; } };

  const conf = typeof configured === 'string' ? configured.trim() : '';
  if (conf) {
    if (!has(conf)) return { ok: false, code: 'not-found' };
    if (WRAPPER_EXT.has(P.extname(conf).toLowerCase())) return { ok: false, code: 'cmd-only' };
    return { ok: true, cmd: conf };
  }

  const dirs = splitPath(envGet(env, 'PATH'), win ? ';' : ':');
  const home = envGet(env, win ? 'USERPROFILE' : 'HOME');
  if (home) dirs.push(P.join(home, '.local', 'bin'));
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 2）: 公式の台本は codex.exe を %LOCALAPPDATA%\Programs\OpenAI\Codex\bin（CODEX_INSTALL_DIR で変えられる）に置き、
  // 利用者の PATH に足す。NaTsu の PATH は起動したときのままなので、入れた直後でも見つけるよう、PATH の後にその場所も探す（codex.exe を先に全部探すのは今のまま）
  if (win) {
    const local = envGet(env, 'LOCALAPPDATA');
    if (local) dirs.push(P.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'));
    const own = envGet(env, 'CODEX_INSTALL_DIR').trim();
    if (own && P.isAbsolute(own)) dirs.push(own);   // 相対なら NaTsu の作業フォルダからになるので見ない
  }

  const exe = win ? 'codex.exe' : 'codex';
  for (const d of dirs) {
    const p = P.join(d, exe);
    if (has(p)) return { ok: true, cmd: p };
  }
  if (win) {
    for (const d of dirs) {
      for (const ext of WRAPPER_EXT) if (has(P.join(d, `codex${ext}`))) return { ok: false, code: 'cmd-only' };
    }
  }
  return { ok: false, code: 'not-found' };
}

function childEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env || {})) {
    if (STRIP.includes(k.toUpperCase())) continue;
    out[k] = v;
  }
  return out;
}

// 要約の引数。役の字（MINUTES_SYS）は developer_instructions（TOML の文字の形）で渡す。空なら渡さない（確かめの要求）
function summaryArgs(systemPrompt) {
  const a = ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--ignore-user-config',
    '-c', 'approval_policy="never"', '-c', 'features.shell_tool=false', '-c', 'web_search="disabled"',
    '-c', 'features.view_image=false', '-c', 'history.persistence="none"'];
  const sys = String(systemPrompt == null ? '' : systemPrompt);
  if (sys) a.push('-c', `developer_instructions=${JSON.stringify(sys)}`);
  a.push('-');
  return a;
}
const pingArgs = () => summaryArgs('');
const authArgs = () => ['login', 'status'];

// `codex login status` の答え → { ok: true, method } | { ok: false, code, method }
function parseLoginStatus({ code, stdout = '', stderr = '' } = {}) {
  const text = `${stdout || ''}\n${stderr || ''}`;
  if (UNKNOWN_FLAG_RE.test(text)) return { ok: false, code: 'old-version', method: '' };
  if (code !== 0 || /not logged in/i.test(text)) return { ok: false, code: 'not-logged-in', method: '' };
  if (API_LOGIN_RE.test(text)) return { ok: false, code: 'api-billing', method: 'api-key' };
  return { ok: true, method: 'chatgpt' };
}

const fail = (code, resetAt = '') => ({ ok: false, code, resetAt });

// 失敗の字を符号に分ける（字の形は未確認。分からなければ failed）
function classifyText(text) {
  const t = String(text || '');
  if (/not logged in|log ?in again|sign in again|log out and sign in|token (has )?expired|could not be refreshed|401 Unauthorized|please run `?codex login/i.test(t)) return { code: 'auth-expired', resetAt: '' };
  if (/insufficient_quota|exceeded your current quota|invalid_api_key|incorrect api key|billing details/i.test(t)) return { code: 'api-billing', resetAt: '' };
  if (/usage limit|hit your .*limit|rate limit|429|too many requests/i.test(t)) {
    const m = t.match(/try again (?:in|at) ([^\n.]+)/i);
    return { code: 'limit', resetAt: m ? m[1].trim().slice(0, 40) : '' };
  }
  if (/overloaded|503|service unavailable|high demand|at capacity|server is busy/i.test(t)) return { code: 'overloaded', resetAt: '' };
  if (/context window|context_length_exceeded|maximum context|too long/i.test(t)) return { code: 'too-long', resetAt: '' };
  return { code: 'failed', resetAt: '' };
}

// 子の終わり → 符号。最後の答えは stdout（進み具合は stderr）
function classifyRun({ code, stdout, stderr, timedOut } = {}) {
  if (timedOut) return fail('timeout');
  const out = String(stdout || '').trim();
  if (code === 0) return out ? { ok: true, text: out } : fail('bad-reply');
  const text = `${stderr || ''}\n${stdout || ''}`;
  if (UNKNOWN_FLAG_RE.test(text)) return fail('old-version');
  const c = classifyText(text);
  return fail(c.code, c.resetAt);
}

const CODES = new Set(['ok', 'not-found', 'cmd-only', 'not-logged-in', 'auth-expired', 'api-billing', 'limit', 'overloaded', 'timeout',
  'too-large', 'old-version', 'too-long', 'bad-reply', 'failed']);
/** engine.log に書く1語（符号だけ。返事の字・文字起こし・利用者の環境は写さない） */
function runWhy(r) {
  if (r && r.ok === true) return 'ok';
  return r && typeof r.code === 'string' && CODES.has(r.code) ? r.code : 'failed';
}

const run = (o) => runChild({ ...o, env: childEnv(o.env) });

async function codexAuthStatus({ cmd, preArgs = [], spawn = cp.spawn, env = process.env, cwd, timeoutMs = AUTH_TIMEOUT_MS } = {}) {
  const r = await run({ cmd, args: [...preArgs, ...authArgs()], spawn, env, cwd, input: '', timeoutMs });
  if (r.spawnError) return { ok: false, code: 'not-found', method: '' };
  if (r.timedOut || r.tooBig) return { ok: false, code: 'failed', method: '' };
  return parseLoginStatus({ code: r.code, stdout: r.stdout, stderr: r.stderr });
}

// 標準入力は決まった指示（ASK）と呼び手の文（指示文・メモ・文字起こし）。画像は受けない（AQ220-8）
async function codexSummarize({ cmd, preArgs = [], spawn = cp.spawn, env = process.env, cwd, input, systemPrompt, timeoutMs = RUN_TIMEOUT_MS } = {}) {
  const text = `${ASK}\n\n${typeof input === 'string' ? input : String(input == null ? '' : input)}`;
  if (Buffer.byteLength(text) > STDIN_MAX) return fail('too-large');
  const args = [...preArgs, ...summaryArgs(systemPrompt)];
  const r = await run({ cmd, args, spawn, env, cwd, input: text, timeoutMs });
  if (r.spawnError) return fail('not-found');
  if (r.timedOut) return fail('timeout');
  if (r.tooBig) return fail('bad-reply');
  return classifyRun(r);
}

// 確かめの要求（決まった1語。文字起こしは送らない）→ { ok: true } | { ok: false, code, … }。返事の字は持たない
async function codexPing({ cmd, preArgs = [], spawn = cp.spawn, env = process.env, cwd, timeoutMs = PING_TIMEOUT_MS } = {}) {
  const r = await run({ cmd, args: [...preArgs, ...pingArgs()], spawn, env, cwd, input: PING_ASK, timeoutMs });
  if (r.spawnError) return fail('not-found');
  if (r.timedOut) return fail('timeout');
  if (r.tooBig) return fail('bad-reply');
  const c = classifyRun(r);
  return c.ok ? { ok: true } : c;
}

// ---- 見える窓: ［ChatGPT（Codex）にログイン］［ChatGPT（Codex）を入れる］（claude-cli.js の窓と同じ形） ----
// 隠した PowerShell（shell なし・API キーの変数を外した環境）が Start-Process で新しいコンソールの窓を開き、閉じるまで待つ。
// codex.exe の場所は命令の文字に混ぜず、環境の変数 NATSU_CODEX_EXE で渡す。入れる命令は決まった文字 INSTALL_CMD（OpenAI の公式の入れ方）
// 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1・3・4・8）:
//  - 入れる窓は PowerShell 7（pwsh.exe）で開く。Windows の PowerShell 5.1 では公式の台本が途中で止まる（OSArchitecture が無い。持ち主の PC）。
//    窓を開くだけの隠した PowerShell は今までどおり 5.1。pwsh.exe の場所は main が findPwsh で探し、命令の文字に混ぜず環境の変数 NATSU_PWSH_EXE で渡す
//    （codex.exe の場所と同じ照らし）。無ければ台本を動かさない（no-pwsh。5.1 にも回さない）。
//  - 台本の問い（Read-Host）は出さない: 窓の環境の変数 CODEX_NON_INTERACTIVE=1（命令の文字に混ぜない）。
//  - 窓の中の命令は try／catch／finally で包む。止まったら元の誤り（$_）と次の手、どちらでも最後に「閉じてください」。窓は閉じない（-NoExit）。
//    台本は Set-StrictMode -Version Latest を窓の範囲に残すので、包みの字は $_ のほかの変数を使わない。
//  - 窓を待つのに時間の限りを置かない（前は 30 分で待つのをやめ、窓が開いたままボタンが戻り、2つ目の窓を開けた）。窓を閉じれば必ず戻る。
const LOGIN_ARGS = Object.freeze(['login']);
const EXE_ENV = 'NATSU_CODEX_EXE';
const PWSH_ENV = 'NATSU_PWSH_EXE';
const QUIET_ENV = 'CODEX_NON_INTERACTIVE';
const CLOSE_LINE = 'NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。';
const LOGIN_PS = `$ErrorActionPreference = 'Stop'; $p = Start-Process -FilePath $env:${EXE_ENV} -ArgumentList ${LOGIN_ARGS.map((a) => `'${a}'`).join(',')} -PassThru; $p.WaitForExit()`;
const INSTALL_PS = `try { Write-Host '> ${INSTALL_CMD}'; ${INSTALL_CMD} } `
  + `catch { Write-Host ''; Write-Host ($_ | Out-String) -ForegroundColor Red; Write-Host 'NaTsu: 要約に使う ${NAME} を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。' } `
  + `finally { Write-Host ''; Write-Host '${CLOSE_LINE}' }`;
const INSTALL_LAUNCH = `$ErrorActionPreference = 'Stop'; $p = Start-Process -FilePath $env:${PWSH_ENV} -ArgumentList '-NoProfile','-NoExit','-EncodedCommand','${encodePs(INSTALL_PS)}' -PassThru; $p.WaitForExit()`;

// 窓に渡せる exe の場所か（絶対の場所の .exe で、制御の字や引用符が無い）
const okPwsh = (p) => typeof p === 'string' && p !== '' && !/[\x00-\x1f"]/.test(p) && path.win32.isAbsolute(p) && /\.exe$/i.test(p);

// 名前の大小だけ違う変数を外してから入れる（Windows の環境の変数は大小を区別しない）
function setEnv(out, name, value) {
  for (const k of Object.keys(out)) if (k.toUpperCase() === name) delete out[k];
  out[name] = value;
}

// PowerShell 7 を探す → { ok: true, exe } | { ok: false, code: 'no-pwsh' }。決まった場所（NaTsu が 32 ビットで動くときは ProgramW6432 が 64 ビットの
// Program Files）→ winget・Microsoft Store で入れたときのアプリの実行の別名（%LOCALAPPDATA%\Microsoft\WindowsApps。fs.existsSync は「無い」と答える
// ことがあるので lstat で見る）→ PATH の順。照らせない場所（相対・引用符入りなど）は飛ばす
function findPwsh({ env = process.env, platform = process.platform, lstat = fs.lstatSync } = {}) {
  if (platform !== 'win32') return { ok: false, code: 'no-pwsh' };
  const P = path.win32;
  const there = (p) => { try { const st = lstat(p); return !!st && !st.isDirectory(); } catch (_) { return false; } };
  const cands = [];
  for (const name of ['ProgramW6432', 'ProgramFiles']) {
    const d = envGet(env, name);
    if (d) cands.push(P.join(d, 'PowerShell', '7', 'pwsh.exe'));
  }
  const local = envGet(env, 'LOCALAPPDATA');
  if (local) cands.push(P.join(local, 'Microsoft', 'WindowsApps', 'pwsh.exe'));
  for (const d of splitPath(envGet(env, 'PATH'), ';')) cands.push(P.join(d, 'pwsh.exe'));
  for (const c of cands) if (okPwsh(c) && there(c)) return { ok: true, exe: c };
  return { ok: false, code: 'no-pwsh' };
}

function windowLaunch(kind, { exe = '', pwsh = '', env = process.env, platform = process.platform } = {}) {
  if (platform !== 'win32' || (kind !== 'login' && kind !== 'install')) return { ok: false, code: 'unsupported' };
  const out = childEnv(env);
  let script;
  if (kind === 'login') {
    const e = typeof exe === 'string' ? exe : '';
    if (!e || /[\x00-\x1f"]/.test(e) || !path.win32.isAbsolute(e) || !/\.exe$/i.test(e)) return { ok: false, code: 'not-found' };
    out[EXE_ENV] = e;
    script = LOGIN_PS;
  } else {
    if (!okPwsh(pwsh)) return { ok: false, code: 'no-pwsh' };   // PowerShell 7 が無ければ台本を動かさない（5.1 では止まる）
    for (const k of Object.keys(out)) if (k.toUpperCase() === EXE_ENV) delete out[k];
    setEnv(out, PWSH_ENV, pwsh);
    setEnv(out, QUIET_ENV, '1');
    script = INSTALL_LAUNCH;
  }
  return { ok: true, cmd: powershellExe(env), args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePs(script)], env: out };
}

// 窓を開いて、閉じるまで待つ（時間の限りは無い）→ { ok: true, code: 'closed' } | { ok: false, code: 'unsupported' | 'not-found' | 'no-pwsh' | 'no-powershell' | 'open-failed' }
async function codexOpenWindow({ kind, exe = '', pwsh = '', spawn = cp.spawn, env = process.env, platform = process.platform, cwd } = {}) {
  const L = windowLaunch(kind, { exe, pwsh, env, platform });
  if (!L.ok) return L;
  const r = await run({ cmd: L.cmd, args: L.args, spawn, env: L.env, cwd, timeoutMs: 0 });
  if (r.spawnError) return { ok: false, code: 'no-powershell' };
  return r.code === 0 ? { ok: true, code: 'closed' } : { ok: false, code: 'open-failed' };
}

// 要約の欄に書く文（直し方は［設定］→［要約］のボタンへ案内する）。0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の AQ2211-8）: 入れる窓は PowerShell 7 と書く
const RETRY = '［要約を生成］を押してください。';
const MESSAGES = {
  'not-found': `要約に使う ${NAME} が見つからないため、要約を作れませんでした。［設定］→［要約］の［${NAME} を入れる］で入れ（PowerShell 7 の窓で \`${INSTALL_CMD}\` を実行します。PowerShell 7 が要ります）、［${NAME} にログイン］でログインしてから、${RETRY}`,
  'cmd-only': `要約に使う ${NAME} が \`codex.cmd\` の形（npm で入れたものなど）でしか見つからないため、NaTsu から呼べません。［設定］→［要約］の［${NAME} を入れる］で入れ直すか（PowerShell 7 の窓で \`${INSTALL_CMD}\` を実行します。PowerShell 7 が要ります）、「${NAME} の場所」に \`codex.exe\` を指定してから、${RETRY}`,
  'not-logged-in': `${NAME} にログインしていないか、ログインが切れています。［設定］→［要約］の［${NAME} にログイン］で ChatGPT のアカウントにログインしてから、${RETRY}`,
  'auth-expired': `${NAME} のログインが切れています。［設定］→［要約］の［${NAME} にログイン］を押してから、${RETRY}`,
  'api-billing': `${NAME} が API キー（従量課金）で動く設定になっているため、要約を作りませんでした（NaTsu は各自の ChatGPT のプランだけを使います）。［設定］→［要約］の［${NAME} にログイン］で ChatGPT のアカウントにログインし直してから、${RETRY}`,
  overloaded: `${NAME} が混み合っているため、要約を作れませんでした。少し待ってから${RETRY}`,
  timeout: `${NAME} が 15 分たっても要約を返さなかったため、止めました。［要約を生成］でもう一度試せます。`,
  'too-large': `文字起こしが長すぎるため、${NAME} に渡せませんでした（9MB まで。文字起こしは保存してあります）。長い会議は途中で区切って録ってください。`,
  'old-version': `要約に使う ${NAME} が古いため、NaTsu から呼べませんでした。［設定］→［要約］の［${NAME} を入れる］で入れ直してから、${RETRY}`,
  'too-long': `文字起こしが長すぎるため、${NAME} で一度に要約できませんでした（文字起こしは保存してあります）。長い会議は途中で区切って録ってください。`,
  other: `${NAME} で要約を作れませんでした。［要約を生成］でもう一度試せます。続くときは、理由の記録を見てください。理由の記録: %APPDATA%\\natsu\\engine.log`,
};

function codexMessage(r) {
  const code = r && typeof r.code === 'string' ? r.code : '';
  if (code === 'limit') {
    const at = r && typeof r.resetAt === 'string' ? r.resetAt.trim().slice(0, 40) : '';
    return `${NAME} の利用の上限に達しました${at ? `（${at} で戻ります）` : ''}。ChatGPT のプランの上限を使っています。戻ってから${RETRY}`;
  }
  return Object.prototype.hasOwnProperty.call(MESSAGES, code) && code !== 'other' ? MESSAGES[code] : MESSAGES.other;
}

module.exports = {
  STRIP, STDIN_MAX, RUN_TIMEOUT_MS, AUTH_TIMEOUT_MS, PING_TIMEOUT_MS, ASK, PING_ASK, INSTALL_CMD, LOGIN_ARGS, LOGIN_PS, INSTALL_PS, NAME,
  findCodex, findPwsh, childEnv, summaryArgs, pingArgs, authArgs, parseLoginStatus, classifyRun, windowLaunch, codexMessage, runWhy,
  codexAuthStatus, codexSummarize, codexPing, codexOpenWindow,
  // 0.22.2 Task C（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5）: ChatGPT への MCP の登録（src/codex-mcp.js）が古い版の見分けに使う
  UNKNOWN_FLAG_RE,
};
