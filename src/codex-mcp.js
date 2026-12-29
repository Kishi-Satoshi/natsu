'use strict';
/*
 * codex-mcp.js — ChatGPT（Codex）の設定に NaTsu の MCP の1項目を登録する・外す部品
 * （0.22.2 Task C。計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5・AQ2212-2「Codex の公式の登録の命令を呼ぶ」・AQ2212-7）
 *
 * - NaTsu は config.toml を自分で読み書きしない。Codex の公式の命令（codex mcp get natsu --json・add・remove）を子で呼び、書くのは Codex 自身の書き手
 *   （形を保ち、書く直前に読み直し、一時ファイルから名前を変える）に任せる（RF2212-3）。list --json は使わない。
 * - 項目は Claude デスクトップの項目と同じ形（src/mcp-config.js の serverEntry。ChatGPT 用の印は作らない: AQ2212-7）。名前は natsu・印は env の NATSU_MCP: '1'。
 * - 子は shell なし・引数の配列（決まった字と、照らした場所だけ）。環境は codex-cli の childEnv（API キーの変数を外す）、作業フォルダは呼び手の codexRunDir、
 *   時間の限りは 30 秒。子の標準出力と標準エラーは見分けにだけ使い、答えにも記録にも写さない（RF2212-9）。
 * - 状態の強さの順: other（印の無い同じ名前）→ off（ChatGPT の設定でオフ。場所の違いより先。登録し直しを断る: RF2212-10）→ stale-env
 *   （env.ELECTRON_RUN_AS_NODE が '1' でない。窓のある形で起こされ、起動の守りで終わるのでつながらない: 決めたこと 12・15）→ stale（場所が違う）→ same。
 * - 場所（CODEX_HOME）は main が決めて渡す: 絶対の場所でフォルダがあるときだけ使い、相対・無いフォルダなら子を起こさずに断る。無ければ %USERPROFILE%\.codex。
 * - 書く前に config.toml の控え（呼び手の backup。.natsu-<時刻>.bak を新しい3つ）。写せなければ書かない。書いた後に get で確かめる。
 * - 記録は「ChatGPT の MCP の登録: <足した|直した|外した|変えなかった|断った（符号）>（控え N）」だけ（場所・中身・環境の変数の値・子の字を書かない）。
 *   0.22.2 字の点検（L3）: 設定の画面の状態の確かめが error のときは、main が「ChatGPT の MCP の登録の確かめ: 確かめられなかった（符号）」の1行（符号は logError で渡す）。
 * Electron を読まない。ファイルに触れるのは呼び手の口（backup・exists）だけ。
 */
const path = require('node:path');
const MC = require('./mcp-config');
const { runChild, envGet } = require('./claude-cli');
const codexCli = require('./codex-cli');

const MCP_TIMEOUT_MS = 30 * 1000;
const CONFIG_NAME = 'config.toml';
const NOT_FOUND_TEXT = `No MCP server named '${MC.ENTRY_NAME}' found.`;
// 書く前に断る状態（子を起こせない・確かめられない）
const BLOCKING = new Set(['nocodex', 'home-relative', 'home-missing', 'old', 'error']);

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// 引数（決まった字と、照らした場所だけ。-- の後ろは NaTsu.exe と server.js）
function addArgs(entry) {
  const env = [];
  for (const [k, v] of Object.entries(entry.env)) env.push('--env', `${k}=${v}`);
  return ['mcp', 'add', MC.ENTRY_NAME, ...env, '--', entry.command, ...entry.args];
}
const removeArgs = () => ['mcp', 'remove', MC.ENTRY_NAME];
const getArgs = () => ['mcp', 'get', MC.ENTRY_NAME, '--json'];

// 渡す場所の照らし（絶対の場所で、制御の字が無い）
function pathsOk(entry, platform = process.platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const ok = (p) => typeof p === 'string' && p !== '' && !/[\x00-\x1f]/.test(p) && P.isAbsolute(p);
  return isObj(entry) && ok(entry.command) && Array.isArray(entry.args) && entry.args.length > 0 && entry.args.every(ok) && isObj(entry.env) && ok(entry.env.NATSU_DATA_DIR);
}

// Codex の設定の場所 → { ok: true, dir, custom } | { ok: false, code: 'home-relative' | 'home-missing' }。isDir はテストで偽物（main は fs.statSync）
function codexHome({ env = process.env, platform = process.platform, isDir, homedir = () => require('node:os').homedir() } = {}) {
  const win = platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const own = envGet(env, 'CODEX_HOME').trim();
  if (own) {
    if (!P.isAbsolute(own)) return { ok: false, code: 'home-relative' };   // NaTsu の作業フォルダからの場所になるので使わない
    if (!isDir(own)) return { ok: false, code: 'home-missing' };
    return { ok: true, dir: own, custom: true };
  }
  const home = envGet(env, win ? 'USERPROFILE' : 'HOME') || homedir();
  return { ok: true, dir: P.join(home, '.codex'), custom: false };
}

// get --json の子の終わり → { server } | { none: true } | { code: 'nocodex' | 'timeout' | 'old-version' | 'failed' }
function readGet(r) {
  if (!r || r.spawnError) return { code: 'nocodex' };
  if (r.timedOut) return { code: 'timeout' };
  if (r.tooBig) return { code: 'failed' };
  const out = String(r.stdout || '');
  if (r.code !== 0) {
    const text = `${out}\n${r.stderr || ''}`;
    if (text.includes(NOT_FOUND_TEXT)) return { none: true };
    if (codexCli.UNKNOWN_FLAG_RE.test(text)) return { code: 'old-version' };
    return { code: 'failed' };
  }
  let v;
  try { v = JSON.parse(out); } catch (_) { return { code: 'failed' }; }
  return isObj(v) ? { server: v } : { code: 'failed' };
}

// get の項目 → 'other' | 'off' | 'stale-env' | 'stale' | 'same'（強さの順。頭の注釈）。transport の無い形（command などが頭にある）も読む
function entryState(server, entry) {
  const t = isObj(server.transport) ? server.transport : server;
  const env = isObj(t.env) ? t.env : null;
  if (!env || env[MC.MARK] !== '1') return 'other';
  if (server.enabled === false) return 'off';
  if (env.ELECTRON_RUN_AS_NODE !== '1') return 'stale-env';
  const same = t.command === entry.command
    && JSON.stringify(t.args) === JSON.stringify(entry.args)
    && env.NATSU_DATA_DIR === entry.env.NATSU_DATA_DIR;
  return same ? 'same' : 'stale';
}

// 子を1つ（shell なし・childEnv・呼び手の作業フォルダ・時間の限り）
function runCodexMcp({ found, spawn, env, cwd, timeoutMs = MCP_TIMEOUT_MS }, args) {
  return runChild({ cmd: found.cmd, args, spawn, env: codexCli.childEnv(env), cwd, input: '', timeoutMs });
}

// → { state, custom }。state: none・same・stale・stale-env・off・other・error・old・nocodex・home-relative・home-missing
// （0.22.2 字の点検 AQ2212-14: codex.exe が無いときの手で入れる値（manual）は答えない）。ctx.logError があれば、error の理由の符号（failed・timeout）を1回渡す（字の点検 L3）
async function chatgptStatus(ctx) {
  const custom = Boolean(ctx.home && ctx.home.ok && ctx.home.custom);
  if (!ctx.found || !ctx.found.ok) return { state: 'nocodex', custom };
  if (!ctx.home || !ctx.home.ok) return { state: ctx.home ? ctx.home.code : 'home-missing', custom: false };
  const g = readGet(await runCodexMcp(ctx, getArgs()));
  if (g.none) return { state: 'none', custom };
  if (g.code === 'nocodex') return { state: 'nocodex', custom };
  if (g.code === 'old-version') return { state: 'old', custom };
  if (g.code) {
    if (typeof ctx.logError === 'function') ctx.logError(g.code);
    return { state: 'error', custom };
  }
  return { state: entryState(g.server, ctx.entry), custom };
}

const logLine = (word, backups) => `ChatGPT の MCP の登録: ${word}（控え ${backups}）`;

// 登録する（register）か外す（unregister）→ { ok, state, code?, changed?, custom }。deps: { exists(file), backup(file)（写せなければ投げる）, log(line) }
async function chatgptApply(register, ctx, deps) {
  const custom = Boolean(ctx.home && ctx.home.ok && ctx.home.custom);
  const refuse = (code, state, backups = 0) => { deps.log(logLine(`断った（${code}）`, backups)); return { ok: false, state, code, custom }; };
  const st = (await chatgptStatus(ctx)).state;
  if (BLOCKING.has(st) || st === 'other') return refuse(st, st);
  if (register && st === 'off') return refuse('off', st);   // オフは登録し直さない（オンに戻さない・細かい設定を既定に戻さない: RF2212-10）
  if (register ? st === 'same' : st === 'none') { deps.log(logLine('変えなかった', 0)); return { ok: true, state: st, changed: false, custom }; }
  if (register && !pathsOk(ctx.entry, ctx.platform)) return refuse('paths', st);
  const P = ctx.platform === 'win32' ? path.win32 : path.posix;
  const file = P.join(ctx.home.dir, CONFIG_NAME);
  let backups = 0;
  try {
    if (deps.exists(file)) { deps.backup(file); backups = 1; }
  } catch (_) {
    return refuse('backup', st);   // 控えの無いまま書かない
  }
  const r = await runCodexMcp(ctx, register ? addArgs(ctx.entry) : removeArgs());
  if (r.spawnError || r.timedOut || r.tooBig || r.code !== 0) return refuse('write', st, backups);
  const want = register ? 'same' : 'none';
  const after = (await chatgptStatus(ctx)).state;
  if (after !== want) return refuse('verify', after, backups);
  deps.log(logLine(!register ? '外した' : st === 'none' ? '足した' : '直した', backups));
  return { ok: true, state: want, changed: true, custom };
}

module.exports = {
  MCP_TIMEOUT_MS, CONFIG_NAME, NOT_FOUND_TEXT, addArgs, removeArgs, getArgs, pathsOk, codexHome, readGet, entryState, chatgptStatus, chatgptApply,
};
