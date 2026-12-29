/*
 * stage222.chatgpt-mcp.test.js — 0.22.2 Task C: ChatGPT への MCP の登録の部品（src/codex-mcp.js）
 * （計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5・AQ2212-2「Codex の公式の登録の命令を呼ぶ」・RF2212-3・4・9・10）
 * Codex の公式の命令（codex mcp get natsu --json・add・remove）を子で呼ぶ。本物の codex は走らせない（偽の spawn。子の答えは表と、
 * 小さな偽の Codex（名前 → 項目の表を持ち、add・remove・get に答える）で決める）。本物の ~/.codex には触れない。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const CM = require('../src/codex-mcp');
const MC = require('../src/mcp-config');

const T = { timeout: 10000 };
// Windows の形の場所（利用者の名前は作った字。日本語と 𠮷 を含む）
const WIN = {
  exe: 'C:\\Program Files\\NaTsu\\NaTsu.exe',
  script: 'C:\\Program Files\\NaTsu\\resources\\app\\src\\mcp\\server.js',
  dbDir: 'C:\\Users\\利用者𠮷\\AppData\\Roaming\\natsu\\data',
};
const ENTRY = MC.serverEntry(WIN);
const HOME = 'C:\\Users\\利用者𠮷\\.codex';
const SECRET = 'C:\\Users\\利用者𠮷\\秘密のフォルダ\\config.toml';

// codex mcp get --json の答えの形（transport の中に command・args・env）
const srv = (o = {}) => ({
  enabled: o.enabled === undefined ? true : o.enabled,
  transport: { type: 'stdio', command: o.command || WIN.exe, args: o.args || [WIN.script], env: o.env || { ...ENTRY.env }, env_vars: [], cwd: null },
  enabled_tools: null, disabled_tools: null, startup_timeout_sec: null, tool_timeout_sec: null,
});

// 偽の spawn。answer(args, i) が { code, stdout, stderr } か 'hang'（終わらない。kill で閉じる）を返す
function fakeSpawn(answer) {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const k = new EventEmitter();
    k.pid = 4100 + calls.length;
    k.stdout = new EventEmitter();
    k.stderr = new EventEmitter();
    k.stdin = { on() {}, end() {} };
    const rec = { cmd, args: [...args], opts, killed: 0 };
    calls.push(rec);
    k.kill = () => { rec.killed += 1; setImmediate(() => k.emit('close', null)); };
    const a = answer(args, calls.length - 1);
    if (a !== 'hang') {
      setImmediate(() => {
        if (a.stdout) k.stdout.emit('data', Buffer.from(a.stdout));
        if (a.stderr) k.stderr.emit('data', Buffer.from(a.stderr));
        k.emit('close', a.code);
      });
    }
    return k;
  };
  return { spawn, calls };
}

// 小さな偽の Codex（名前 → get の答えの項目）。add は項目を丸ごと置き換え（本物と同じ）、remove は消す
function codexSim(initial = {}, { addNoop = false, addFail = '' } = {}) {
  const servers = JSON.parse(JSON.stringify(initial));
  const answer = (args) => {
    if (args[0] !== 'mcp') return { code: 2, stderr: `error: unrecognized subcommand '${args[0]}'\n` };
    const name = args[2];
    if (args[1] === 'get') {
      return servers[name] ? { code: 0, stdout: `${JSON.stringify({ name, ...servers[name] }, null, 2)}\n` }
        : { code: 1, stderr: `Error: No MCP server named '${name}' found.\n` };
    }
    if (args[1] === 'add') {
      if (addFail) return { code: 1, stderr: addFail };
      if (addNoop) return { code: 0, stdout: '' };
      const dd = args.indexOf('--');
      const env = {};
      for (let i = 3; i < dd; i += 2) { const kv = args[i + 1]; const at = kv.indexOf('='); env[kv.slice(0, at)] = kv.slice(at + 1); }
      servers[name] = srv({ command: args[dd + 1], args: args.slice(dd + 2), env });
      return { code: 0, stdout: `Added global MCP server '${name}'.\n` };
    }
    if (args[1] === 'remove') { delete servers[name]; return { code: 0, stdout: `Removed global MCP server '${name}'.\n` }; }
    return { code: 2, stderr: 'error: unexpected argument\n' };
  };
  return { answer, servers };
}

const ctxOf = (spawn, o = {}) => ({
  found: { ok: true, cmd: 'C:\\Users\\利用者𠮷\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe' },
  home: { ok: true, dir: HOME, custom: false },
  entry: ENTRY, spawn, cwd: 'C:\\Users\\利用者𠮷\\AppData\\Roaming\\natsu\\codex-run', platform: 'win32', timeoutMs: 3000,
  env: { PATH: 'C:\\Windows', OPENAI_API_KEY: 'sk-test', Codex_Api_Key: 'sk-test-2', CODEX_ACCESS_TOKEN: 't', OpenAI_Base_Url: 'https://example.invalid', SystemRoot: 'C:\\Windows' },
  ...o,
});
const depsOf = (o = {}) => {
  const d = { logs: [], backups: [], exists: () => true, backup(f) { d.backups.push(f); }, log(l) { d.logs.push(l); }, ...o };
  return d;
};
const kinds = (calls) => calls.map((c) => c.args.slice(0, 2).join(' '));
// 時間切れの確かめ（守りを外した変異でテストが止まらないよう、決まった時間で「止まった」と答える）
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r('hung'), ms))]);

// ---------------------------------------------------------------- 項目と引数

test('CG-1（決めたこと 5）: 項目は Claude デスクトップと同じ形（serverEntry）。add・remove・get --json の引数は決まった字と照らした場所だけ。時間の限りは 30 秒', T, () => {
  assert.deepStrictEqual(CM.addArgs(ENTRY), ['mcp', 'add', 'natsu', '--env', 'ELECTRON_RUN_AS_NODE=1', '--env', 'NATSU_MCP=1', '--env', `NATSU_DATA_DIR=${WIN.dbDir}`, '--', WIN.exe, WIN.script]);
  assert.deepStrictEqual(CM.removeArgs(), ['mcp', 'remove', 'natsu']);
  assert.deepStrictEqual(CM.getArgs(), ['mcp', 'get', 'natsu', '--json']);
  assert.strictEqual(CM.MCP_TIMEOUT_MS, 30 * 1000);
  assert.strictEqual(CM.CONFIG_NAME, 'config.toml');
  // 照らした場所: 絶対の場所で、制御の字（改行など）が無い
  assert.strictEqual(CM.pathsOk(ENTRY, 'win32'), true);
  assert.strictEqual(CM.pathsOk(MC.serverEntry({ ...WIN, exe: 'NaTsu.exe' }), 'win32'), false, '相対の exe');
  assert.strictEqual(CM.pathsOk(MC.serverEntry({ ...WIN, dbDir: 'C:\\data\nx' }), 'win32'), false, '改行の入った場所');
  assert.strictEqual(CM.pathsOk(MC.serverEntry({ ...WIN, script: '' }), 'win32'), false, '空の場所');
});

// ---------------------------------------------------------------- 状態の決め方（強さの順: other → off → stale-env → stale → same）

test('CG-2・cg-mark・cg-stale・cg-off・cg-node-env（決めたこと 5・AQ2212-10）: 状態の表。印の無い同じ名前は other・オフは場所の違いより先・ELECTRON_RUN_AS_NODE が \'1\' でない登録は stale-env', T, () => {
  const env = ENTRY.env;
  const rows = [
    ['今の形', srv(), 'same'],
    ['今の形（transport の無い形）', { enabled: true, command: WIN.exe, args: [WIN.script], env: { ...env } }, 'same'],
    ['command が違う', srv({ command: 'D:\\old\\NaTsu.exe' }), 'stale'],
    ['args が違う', srv({ args: ['D:\\old\\resources\\app\\src\\mcp\\server.js'] }), 'stale'],
    ['NATSU_DATA_DIR が違う', srv({ env: { ...env, NATSU_DATA_DIR: 'D:\\old\\data' } }), 'stale'],
    ['ELECTRON_RUN_AS_NODE が無い', srv({ env: { NATSU_MCP: '1', NATSU_DATA_DIR: WIN.dbDir } }), 'stale-env'],
    ['ELECTRON_RUN_AS_NODE が 0', srv({ env: { ...env, ELECTRON_RUN_AS_NODE: '0' } }), 'stale-env'],
    ['ELECTRON_RUN_AS_NODE が空', srv({ env: { ...env, ELECTRON_RUN_AS_NODE: '' } }), 'stale-env'],
    ['ELECTRON_RUN_AS_NODE が数の 1', srv({ env: { ...env, ELECTRON_RUN_AS_NODE: 1 } }), 'stale-env'],
    ['場所が違って ELECTRON_RUN_AS_NODE も無い', srv({ command: 'D:\\old\\NaTsu.exe', env: { NATSU_MCP: '1', NATSU_DATA_DIR: WIN.dbDir } }), 'stale-env'],
    ['オフ', srv({ enabled: false }), 'off'],
    ['オフで場所も違う（オフが先）', srv({ enabled: false, command: 'D:\\old\\NaTsu.exe' }), 'off'],
    ['オフで形も古い（オフが先）', srv({ enabled: false, env: { NATSU_MCP: '1', NATSU_DATA_DIR: WIN.dbDir } }), 'off'],
    ['印が無い', srv({ env: { ELECTRON_RUN_AS_NODE: '1', NATSU_DATA_DIR: WIN.dbDir } }), 'other'],
    ['印が 1 でない', srv({ env: { ...env, NATSU_MCP: 'yes' } }), 'other'],
    ['env が無い', { enabled: true, transport: { type: 'stdio', command: 'other.exe', args: [] } }, 'other'],
    ['URL のサーバー', { enabled: true, transport: { type: 'streamable_http', url: 'http://127.0.0.1:1/mcp' } }, 'other'],
    ['印が無くてオフ（ほかの人の物）', srv({ enabled: false, env: { NATSU_DATA_DIR: WIN.dbDir } }), 'other'],
  ];
  for (const [name, server, want] of rows) assert.strictEqual(CM.entryState(server, ENTRY), want, name);
});

// ---------------------------------------------------------------- get --json の答えの読み

test('CG-3・cg-notfound（決めたこと 5）: get の答えの読み。0 で JSON・0 でなく「No MCP server named \'natsu\' found.」なら登録していない・ほかの 0 でない終わりは確かめられない', T, () => {
  const ok = CM.readGet({ code: 0, stdout: JSON.stringify({ name: 'natsu', ...srv() }), stderr: '' });
  assert.deepStrictEqual(ok.server.transport.command, WIN.exe);
  assert.deepStrictEqual(CM.readGet({ code: 1, stdout: '', stderr: "Error: No MCP server named 'natsu' found.\n" }), { none: true });
  assert.deepStrictEqual(CM.readGet({ code: 1, stdout: "No MCP server named 'natsu' found.", stderr: '' }), { none: true });
  // ほかの 0 でない終わり（設定ファイルを読めない・ほかの名前の字）は「登録していない」と言わない
  assert.deepStrictEqual(CM.readGet({ code: 1, stdout: '', stderr: `Error: failed to read ${SECRET}: permission denied\n` }), { code: 'failed' });
  assert.deepStrictEqual(CM.readGet({ code: 1, stdout: '', stderr: "Error: No MCP server named 'other' found.\n" }), { code: 'failed' });
  assert.deepStrictEqual(CM.readGet({ code: 2, stdout: '', stderr: "error: unrecognized subcommand 'mcp'\n" }), { code: 'old-version' });
  assert.deepStrictEqual(CM.readGet({ code: null, stdout: '', stderr: '', timedOut: true }), { code: 'timeout' });
  assert.deepStrictEqual(CM.readGet({ spawnError: new Error('ENOENT') }), { code: 'nocodex' });
  assert.deepStrictEqual(CM.readGet({ code: 0, stdout: 'not json', stderr: '' }), { code: 'failed' });
  assert.deepStrictEqual(CM.readGet({ code: 0, stdout: '[]', stderr: '' }), { code: 'failed' });
  assert.deepStrictEqual(CM.readGet({ code: 0, stdout: '', stderr: '', tooBig: true }), { code: 'failed' });
});

// 0.22.2 Task A の作り手が Task C の残り（CG-R2「本物の Codex では確かめていない」）を Codex のコードで確かめた（計画の「作ったときの裁定（Task C）」の CG-R16）:
// タグ rust-v0.177.3 の codex-rs/cli/src/mcp_cmd.rs の run_get と transport_json。--json の答えは整えた JSON の1つ（頭に name・enabled・disabled_reason・
// transport・enabled_tools・disabled_tools・startup_timeout_sec・tool_timeout_sec。transport は stdio なら type・command・args・env（名前 → 値の表か null。
// 値は伏せない）・env_vars・cwd）。無い名前は bail!（0 でない終わり。字は「No MCP server named '<名前>' found.」）
test('CG-3b（CG-R16）: Codex v0.177.3 の get --json の形そのまま（env が null・オフの理由の字・transport の type）を読む', T, () => {
  const real = (o) => `${JSON.stringify({ name: 'natsu', enabled: true, disabled_reason: null, transport: { type: 'stdio', command: WIN.exe, args: [WIN.script], env: { ...ENTRY.env }, env_vars: [], cwd: null },
    enabled_tools: null, disabled_tools: null, startup_timeout_sec: null, tool_timeout_sec: null, ...o }, null, 2)}\n`;
  const read = (o) => { const r = CM.readGet({ code: 0, stdout: real(o), stderr: '' }); return r.server ? CM.entryState(r.server, ENTRY) : r; };
  assert.strictEqual(read({}), 'same');
  assert.strictEqual(read({ enabled: false, disabled_reason: 'disabled by user' }), 'off');
  assert.strictEqual(read({ transport: { type: 'stdio', command: WIN.exe, args: [WIN.script], env: null, env_vars: [], cwd: null } }), 'other', 'env が null の同じ名前を自分のものとみなした');
  assert.strictEqual(read({ transport: { type: 'stdio', command: WIN.exe, args: [WIN.script], env: { ...ENTRY.env }, env_vars: ['PATH'], cwd: 'C:\\work' }, startup_timeout_sec: 20, tool_timeout_sec: 120.5 }), 'same', 'env_vars・cwd・待ちの秒は状態に関わらない');
  assert.strictEqual(read({ transport: { type: 'streamable_http', url: 'http://127.0.0.1:1/mcp', bearer_token_env_var: null, http_headers: null, env_http_headers: null, http_headers_helper_env_vars: [], http_headers_helper: null } }), 'other');
});

// ---------------------------------------------------------------- CODEX_HOME

test('CG-4・cg-home・cg-relhome（決めたこと 5）: 場所は CODEX_HOME（絶対の場所でフォルダがあるときだけ）か、無ければ %USERPROFILE%\\.codex。相対・無いフォルダは断る', T, () => {
  const dirs = new Set(['D:\\codex-home', '/home/u/codex-home']);
  const isDir = (p) => dirs.has(p);
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\利用者𠮷' }, platform: 'win32', isDir }), { ok: true, dir: HOME, custom: false });
  assert.deepStrictEqual(CM.codexHome({ env: { HOME: '/home/u' }, platform: 'linux', isDir }), { ok: true, dir: '/home/u/.codex', custom: false });
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\x', CODEX_HOME: 'D:\\codex-home' }, platform: 'win32', isDir }), { ok: true, dir: 'D:\\codex-home', custom: true });
  // Windows の変数は名前の大小を区別しない
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\x', Codex_Home: 'D:\\codex-home' }, platform: 'win32', isDir }), { ok: true, dir: 'D:\\codex-home', custom: true });
  assert.deepStrictEqual(CM.codexHome({ env: { HOME: '/home/u', CODEX_HOME: '/home/u/codex-home' }, platform: 'linux', isDir }), { ok: true, dir: '/home/u/codex-home', custom: true });
  // 相対の場所（NaTsu の作業フォルダからになる）は、フォルダがあっても断る
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\x', CODEX_HOME: 'codex-home' }, platform: 'win32', isDir: () => true }), { ok: false, code: 'home-relative' });
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\x', CODEX_HOME: 'D:\\no-such' }, platform: 'win32', isDir }), { ok: false, code: 'home-missing' });
  // 空・空白だけの CODEX_HOME は無いのと同じ
  assert.deepStrictEqual(CM.codexHome({ env: { USERPROFILE: 'C:\\Users\\利用者𠮷', CODEX_HOME: '  ' }, platform: 'win32', isDir }), { ok: true, dir: HOME, custom: false });
});

// ---------------------------------------------------------------- 子の起こし方

test('CG-5・cg-env（決めたこと 5・RF2212-9）: 状態は get --json を1回。shell なし・作業フォルダは渡した場所（codexRunDir）・API キーの変数を外した環境（childEnv）・見つけた codex.exe', T, async () => {
  const sim = codexSim({ natsu: srv() });
  const f = fakeSpawn(sim.answer);
  const ctx = ctxOf(f.spawn);
  const s = await CM.chatgptStatus(ctx);
  assert.deepStrictEqual(s, { state: 'same', custom: false });
  assert.strictEqual(f.calls.length, 1);
  const c = f.calls[0];
  assert.strictEqual(c.cmd, ctx.found.cmd);
  assert.deepStrictEqual(c.args, ['mcp', 'get', 'natsu', '--json']);
  assert.strictEqual(c.opts.shell, false);
  assert.strictEqual(c.opts.windowsHide, true);
  assert.strictEqual(c.opts.cwd, ctx.cwd);
  const keys = Object.keys(c.opts.env).map((k) => k.toUpperCase());
  for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'OPENAI_BASE_URL']) assert.ok(!keys.includes(k), `${k} が子に渡った`);
  assert.strictEqual(c.opts.env.SystemRoot, 'C:\\Windows');
  // CODEX_HOME のある PC: 答えに custom（画面がその場所に登録する旨を出す）
  const g = fakeSpawn(codexSim({}).answer);
  assert.deepStrictEqual(await CM.chatgptStatus(ctxOf(g.spawn, { home: { ok: true, dir: 'D:\\codex-home', custom: true } })), { state: 'none', custom: true });
});

test('CG-5・cg-timeout（決めたこと 5）: get が返らないときは時間の限りで止めて「確かめられない」（子は止める）', T, async () => {
  const f = fakeSpawn(() => 'hang');
  const s = await within(CM.chatgptStatus(ctxOf(f.spawn, { timeoutMs: 40 })), 3000);
  assert.notStrictEqual(s, 'hung', '時間の限りが無い（子を待ち続けた）');
  assert.deepStrictEqual(s, { state: 'error', custom: false });
  assert.strictEqual(f.calls[0].killed >= 1, true, '時間切れの子を止めていない');
});

// 0.22.2 字の点検（AQ2212-14「画面から外し、「［ChatGPT（Codex）を入れる］を押してください」だけにする（おすすめ）」）で意図して変えた: 答えに手で入れる値（manual）を付けない
test('CG-5・cg-relhome（決めたこと 5・AQ2212-14）: CODEX_HOME が相対・無いフォルダ・codex.exe が無いときは子を起こさない。codex.exe が無いときも手で入れる値は答えない', T, async () => {
  for (const code of ['home-relative', 'home-missing']) {
    const f = fakeSpawn(codexSim({}).answer);
    assert.deepStrictEqual(await CM.chatgptStatus(ctxOf(f.spawn, { home: { ok: false, code } })), { state: code, custom: false }, code);
    assert.strictEqual(f.calls.length, 0, `${code}: 子を起こした`);
    const d = depsOf();
    const r = await CM.chatgptApply(true, ctxOf(f.spawn, { home: { ok: false, code } }), d);
    assert.deepStrictEqual([r.ok, r.code], [false, code]);
    assert.strictEqual(f.calls.length, 0, `${code}: 押したときに子を起こした`);
    assert.deepStrictEqual(d.backups, []);
  }
  for (const found of [{ ok: false, code: 'not-found' }, { ok: false, code: 'cmd-only' }]) {
    const f = fakeSpawn(codexSim({}).answer);
    const s = await CM.chatgptStatus(ctxOf(f.spawn, { found }));
    assert.deepStrictEqual(s, { state: 'nocodex', custom: false }, found.code);
    assert.strictEqual(f.calls.length, 0);
  }
  // 起こせなかった（codex.exe が消えた）も codex.exe が無いのと同じ
  const gone = { spawn: () => { throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }); } };
  assert.strictEqual((await CM.chatgptStatus(ctxOf(gone.spawn))).state, 'nocodex');
});

test('CG-5・RF2212-9: 子の標準出力と標準エラーの字（場所・利用者名）は答えに入れない。古い Codex は old', T, async () => {
  const f = fakeSpawn(() => ({ code: 1, stdout: SECRET, stderr: `Error: failed to read ${SECRET}\n` }));
  const s = await CM.chatgptStatus(ctxOf(f.spawn));
  assert.deepStrictEqual(s, { state: 'error', custom: false });
  assert.ok(!JSON.stringify(s).includes('秘密'));
  const o = fakeSpawn(() => ({ code: 2, stderr: "error: unrecognized subcommand 'mcp'\n" }));
  assert.deepStrictEqual(await CM.chatgptStatus(ctxOf(o.spawn)), { state: 'old', custom: false });
});

// 0.22.2 字の点検（L3）: 「確かめられない」（error）の長い字は「理由の記録」を見るよう案内するので、状態の確かめが error になった理由を符号だけで記録に渡す
test('CG-5b・cg-log-check（字の点検 L3）: 状態の確かめが error になったら、呼び手の logError に符号（failed・timeout）だけを1回渡す。ほかの状態では呼ばない。子の字は渡さない', T, async () => {
  const seen = [];
  const logError = (why) => seen.push(why);
  const f = fakeSpawn(() => ({ code: 1, stdout: SECRET, stderr: `Error: failed to read ${SECRET}\n` }));
  assert.deepStrictEqual(await CM.chatgptStatus({ ...ctxOf(f.spawn), logError }), { state: 'error', custom: false });
  const h = fakeSpawn(() => 'hang');
  assert.deepStrictEqual(await within(CM.chatgptStatus({ ...ctxOf(h.spawn, { timeoutMs: 40 }), logError }), 3000), { state: 'error', custom: false });
  assert.deepStrictEqual(seen, ['failed', 'timeout']);
  for (const answer of [codexSim({}).answer, () => ({ code: 2, stderr: "error: unrecognized subcommand 'mcp'\n" })]) {
    const g = fakeSpawn(answer);
    await CM.chatgptStatus({ ...ctxOf(g.spawn), logError });
  }
  await CM.chatgptStatus({ ...ctxOf(f.spawn, { found: { ok: false, code: 'not-found' } }), logError });
  assert.deepStrictEqual(seen, ['failed', 'timeout'], 'error でない状態で記録した');
  // 呼び手が logError を渡さなければ（押したときの前後の確かめ）何もしない
  assert.deepStrictEqual(await CM.chatgptStatus(ctxOf(f.spawn)), { state: 'error', custom: false });
});

// ---------------------------------------------------------------- 登録・登録し直す・外す

test('CG-6・cg-backup（決めたこと 5・RF2212-3）: 登録していない → get・add・get（書いた後の確かめ）。書く前に config.toml の控え。記録は「足した（控え 1）」', T, async () => {
  const sim = codexSim({ memory: srv({ command: 'node', args: ['mem.js'], env: { K: 'v' } }) });
  const f = fakeSpawn(sim.answer);
  const d = depsOf();
  const r = await CM.chatgptApply(true, ctxOf(f.spawn), d);
  assert.deepStrictEqual(r, { ok: true, state: 'same', changed: true, custom: false });
  assert.deepStrictEqual(kinds(f.calls), ['mcp get', 'mcp add', 'mcp get']);
  assert.deepStrictEqual(f.calls[1].args, CM.addArgs(ENTRY));
  assert.deepStrictEqual(d.backups, [`${HOME}\\config.toml`]);
  assert.deepStrictEqual(d.logs, ['ChatGPT の MCP の登録: 足した（控え 1）']);
  assert.deepStrictEqual(Object.keys(sim.servers), ['memory', 'natsu'], 'ほかの登録が消えた');
  // config.toml がまだ無い PC: 控えは写さない（写す物が無い）
  const g = fakeSpawn(codexSim({}).answer);
  const e = depsOf({ exists: () => false });
  assert.strictEqual((await CM.chatgptApply(true, ctxOf(g.spawn), e)).ok, true);
  assert.deepStrictEqual([e.backups, e.logs], [[], ['ChatGPT の MCP の登録: 足した（控え 0）']]);
});

test('CG-6（決めたこと 5）: 場所が古い・形が古い → 登録し直す（直した）。登録済み → 何も書かない（変えなかった）', T, async () => {
  for (const old of [srv({ command: 'D:\\old\\NaTsu.exe' }), srv({ env: { NATSU_MCP: '1', NATSU_DATA_DIR: WIN.dbDir } })]) {
    const sim = codexSim({ natsu: old });
    const f = fakeSpawn(sim.answer);
    const d = depsOf();
    const r = await CM.chatgptApply(true, ctxOf(f.spawn), d);
    assert.deepStrictEqual(r, { ok: true, state: 'same', changed: true, custom: false });
    assert.deepStrictEqual(kinds(f.calls), ['mcp get', 'mcp add', 'mcp get']);
    assert.deepStrictEqual(d.logs, ['ChatGPT の MCP の登録: 直した（控え 1）']);
    assert.strictEqual(CM.entryState(sim.servers.natsu, ENTRY), 'same');
  }
  const f = fakeSpawn(codexSim({ natsu: srv() }).answer);
  const d = depsOf();
  assert.deepStrictEqual(await CM.chatgptApply(true, ctxOf(f.spawn), d), { ok: true, state: 'same', changed: false, custom: false });
  assert.deepStrictEqual([kinds(f.calls), d.backups, d.logs], [['mcp get'], [], ['ChatGPT の MCP の登録: 変えなかった（控え 0）']]);
});

test('CG-6・cg-off・cg-mark（決めたこと 5・RF2212-10）: オフ（場所が違っても）と、印の無い同じ名前は、登録し直さずに断る（add を呼ばない・控えも写さない）。ほかの人の登録は外さない', T, async () => {
  for (const [name, server, code] of [['オフ', srv({ enabled: false }), 'off'], ['オフで場所も違う', srv({ enabled: false, command: 'D:\\old\\NaTsu.exe' }), 'off'],
    ['印が無い', srv({ env: { ELECTRON_RUN_AS_NODE: '1', NATSU_DATA_DIR: WIN.dbDir } }), 'other']]) {
    const sim = codexSim({ natsu: server });
    const f = fakeSpawn(sim.answer);
    const d = depsOf();
    const r = await CM.chatgptApply(true, ctxOf(f.spawn), d);
    assert.deepStrictEqual(r, { ok: false, state: code, code, custom: false }, name);
    assert.deepStrictEqual(kinds(f.calls), ['mcp get'], `${name}: 書いた`);
    assert.deepStrictEqual(d.backups, [], name);
    assert.deepStrictEqual(d.logs, [`ChatGPT の MCP の登録: 断った（${code}）（控え 0）`], name);
    assert.deepStrictEqual(sim.servers.natsu, server, `${name}: 項目が変わった`);
  }
  const sim = codexSim({ natsu: srv({ env: { NATSU_DATA_DIR: WIN.dbDir } }) });
  const f = fakeSpawn(sim.answer);
  const r = await CM.chatgptApply(false, ctxOf(f.spawn), depsOf());
  assert.deepStrictEqual([r.ok, r.code], [false, 'other']);
  assert.deepStrictEqual(kinds(f.calls), ['mcp get']);
});

test('CG-6（決めたこと 5）: 外す → get・remove・get（無いことを確かめる）。記録は「外した」。オフの NaTsu の登録も外せる。登録していなければ何もしない', T, async () => {
  for (const server of [srv(), srv({ command: 'D:\\old\\NaTsu.exe' }), srv({ enabled: false })]) {
    const sim = codexSim({ natsu: server });
    const f = fakeSpawn(sim.answer);
    const d = depsOf();
    assert.deepStrictEqual(await CM.chatgptApply(false, ctxOf(f.spawn), d), { ok: true, state: 'none', changed: true, custom: false });
    assert.deepStrictEqual(kinds(f.calls), ['mcp get', 'mcp remove', 'mcp get']);
    assert.deepStrictEqual(f.calls[1].args, ['mcp', 'remove', 'natsu']);
    assert.deepStrictEqual([d.backups.length, d.logs], [1, ['ChatGPT の MCP の登録: 外した（控え 1）']]);
    assert.ok(!sim.servers.natsu);
  }
  const f = fakeSpawn(codexSim({}).answer);
  const d = depsOf();
  assert.deepStrictEqual(await CM.chatgptApply(false, ctxOf(f.spawn), d), { ok: true, state: 'none', changed: false, custom: false });
  assert.deepStrictEqual([kinds(f.calls), d.logs], [['mcp get'], ['ChatGPT の MCP の登録: 変えなかった（控え 0）']]);
});

test('CG-6・cg-verify・cg-backup・cg-log-stderr（決めたこと 5・RF2212-4・RF2212-9）: 書いた後の確かめが合わない・控えを写せない・add が失敗した・確かめられない・古い Codex は断る。子の字は記録にも答えにも入れない', T, async () => {
  // add は 0 で終わったのに、項目が変わらない（ほかのプログラムが書き戻した形）
  const noop = fakeSpawn(codexSim({}, { addNoop: true }).answer);
  const d1 = depsOf();
  assert.deepStrictEqual(await CM.chatgptApply(true, ctxOf(noop.spawn), d1), { ok: false, state: 'none', code: 'verify', custom: false });
  assert.deepStrictEqual(kinds(noop.calls), ['mcp get', 'mcp add', 'mcp get']);
  assert.deepStrictEqual(d1.logs, ['ChatGPT の MCP の登録: 断った（verify）（控え 1）']);
  // 控えを写せない → 書かない
  const nb = fakeSpawn(codexSim({}).answer);
  const d2 = depsOf({ backup() { throw Object.assign(new Error(`EBUSY ${SECRET}`), { code: 'EBUSY' }); } });
  assert.deepStrictEqual(await CM.chatgptApply(true, ctxOf(nb.spawn), d2), { ok: false, state: 'none', code: 'backup', custom: false });
  assert.deepStrictEqual(kinds(nb.calls), ['mcp get'], '控えが無いまま書いた');
  assert.deepStrictEqual(d2.logs, ['ChatGPT の MCP の登録: 断った（backup）（控え 0）']);
  // add が失敗（標準エラーに場所と利用者名）
  const af = fakeSpawn(codexSim({}, { addFail: `Error: failed to write ${SECRET}\n` }).answer);
  const d3 = depsOf();
  const r3 = await CM.chatgptApply(true, ctxOf(af.spawn), d3);
  assert.deepStrictEqual(r3, { ok: false, state: 'none', code: 'write', custom: false });
  assert.deepStrictEqual(d3.logs, ['ChatGPT の MCP の登録: 断った（write）（控え 1）']);
  // 確かめられない・古い Codex（get の段で断る。書かない）
  for (const [answer, code] of [[() => ({ code: 1, stderr: `Error: ${SECRET}\n` }), 'error'], [() => ({ code: 2, stderr: "error: unrecognized subcommand 'mcp'\n" }), 'old']]) {
    const f = fakeSpawn(answer);
    const d = depsOf();
    assert.deepStrictEqual(await CM.chatgptApply(true, ctxOf(f.spawn), d), { ok: false, state: code, code, custom: false });
    assert.strictEqual(f.calls.length, 1);
    assert.deepStrictEqual(d.logs, [`ChatGPT の MCP の登録: 断った（${code}）（控え 0）`]);
  }
  // 照らせない場所（相対の exe）は書かない
  const bp = fakeSpawn(codexSim({}).answer);
  const d4 = depsOf();
  const r4 = await CM.chatgptApply(true, ctxOf(bp.spawn, { entry: MC.serverEntry({ ...WIN, exe: 'NaTsu.exe' }) }), d4);
  assert.deepStrictEqual([r4.ok, r4.code], [false, 'paths']);
  assert.deepStrictEqual(kinds(bp.calls), ['mcp get']);
  for (const d of [d1, d2, d3, d4]) assert.ok(!d.logs.join('\n').includes('秘密') && !d.logs.join('\n').includes('Error'), d.logs.join('\n'));
  assert.ok(!JSON.stringify(r3).includes('秘密'));
});
