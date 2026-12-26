/*
 * stage220.codex.test.js — 0.22.0 CX-1: ChatGPT（Codex）での要約（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4・F343〜F345・
 * AQ220-6「設定で選んだ方だけ使う」・AQ220-7「選んだときに1回知らせる」・AQ220-8 画像は渡さない・AQ220-14「確かめずに作る」）
 * - 呼ぶ係は src/codex-cli.js（claude-cli.js と同じ形の口）。本物の codex は走らせない（偽の codex: helpers/fake-codex.js）。
 * - main は設定の summaryAi で選んだ方だけを使い、失敗しても他方へ回さない（F343）。届くかの確かめは選んだ方の窓口（Codex は chatgpt.com）。
 * - 経路の印は codex（状態の行・MCP の答え・画面は「ChatGPT（Codex）」）。知らない印は何も出さない。
 * 題名は作った物。実在の人名・社名は使わない。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const X = () => require('../src/codex-cli');
const FAKE = path.join(__dirname, 'helpers', 'fake-codex.js');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const MINUTES_HEAD = 'あなたは議事録作成の専門家です';
const T = { timeout: 20000 };
const has = (set) => (p) => set.has(p);
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-codex-'));
let tmpN = 0;
const tmp = () => { const d = path.join(tmpRoot, String(tmpN += 1)); fs.mkdirSync(d); return d; };
test.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (_) { /* 片付け */ } });

const spawnFake = (c, a, o) => cp.spawn(c, a, process.versions.electron ? { ...o, env: { ...o.env, ELECTRON_RUN_AS_NODE: '1' } } : o);
const withFake = (mode, extra = {}) => {
  const d = tmp(); const log = path.join(d, 'codex.log');
  const env = { ...process.env, OPENAI_API_KEY: 'sk-test', Codex_Api_Key: 'k', codex_access_token: 't', OpenAI_Base_Url: 'https://gw.example', FAKE_CODEX_MODE: mode, FAKE_CODEX_LOG: log, ...extra };
  const cwd = path.join(d, 'codex-run'); fs.mkdirSync(cwd);
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { cmd: process.execPath, preArgs: [FAKE], spawn: spawnFake, env, cwd, lines };
};
const INPUT = '【会議の文字起こし】\n本日の議題は進捗の確認です。\n\n上記から、次の構成のMarkdown議事録を作成してください。';

const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01' }, maxBuffer: 1 << 24, timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const execCalls = (o) => o.codex.filter((l) => l.kind === 'exec');

// ---------------------------------------------------------------- 呼ぶ係（子を起こさない部分）
test('CX-1・cx-cmd: codex を探す。PATH と %USERPROFILE%\\.local\\bin の codex.exe。npm の codex.cmd しか無ければ cmd-only（shell で呼ばない）', () => {
  const K = X();
  const env = { Path: 'C:\\Windows;C:\\npm', USERPROFILE: 'C:\\Users\\u' };
  const native = path.win32.join('C:\\Users\\u', '.local', 'bin', 'codex.exe');
  assert.deepStrictEqual(K.findCodex({ env, platform: 'win32', exists: has(new Set([native])) }), { ok: true, cmd: native });
  assert.deepStrictEqual(K.findCodex({ env, platform: 'win32', exists: has(new Set(['C:\\npm\\codex.exe', native])) }), { ok: true, cmd: 'C:\\npm\\codex.exe' });
  for (const ext of ['cmd', 'bat', 'ps1']) {
    assert.deepStrictEqual(K.findCodex({ env, platform: 'win32', exists: has(new Set([`C:\\npm\\codex.${ext}`])) }), { ok: false, code: 'cmd-only' }, ext);
  }
  assert.deepStrictEqual(K.findCodex({ env, platform: 'win32', exists: has(new Set()) }), { ok: false, code: 'not-found' });
  assert.deepStrictEqual(K.findCodex({ configured: 'D:\\t\\codex.exe', env, platform: 'win32', exists: has(new Set(['D:\\t\\codex.exe'])) }), { ok: true, cmd: 'D:\\t\\codex.exe' });
  assert.deepStrictEqual(K.findCodex({ configured: 'D:\\t\\codex.CMD', env, platform: 'win32', exists: has(new Set(['D:\\t\\codex.CMD'])) }), { ok: false, code: 'cmd-only' });
  assert.deepStrictEqual(K.findCodex({ configured: 'D:\\none.exe', env, platform: 'win32', exists: has(new Set([native])) }), { ok: false, code: 'not-found' });
  // cmd-only の文は PowerShell の公式の入れ方へ案内する
  assert.ok(K.codexMessage({ code: 'cmd-only' }).includes('`irm https://chatgpt.com/codex/install.ps1 | iex`'), K.codexMessage({ code: 'cmd-only' }));
  assert.ok(K.codexMessage({ code: 'cmd-only' }).includes('`codex.cmd`'));
});

test('CX-1・cx-api-key（F345）: 子の環境から API キーの変数（OPENAI_API_KEY・CODEX_API_KEY・CODEX_ACCESS_TOKEN・OPENAI_BASE_URL）を大小を問わず外す。ほかは残す。元の環境は書き換えない', () => {
  const K = X();
  const env = { Path: 'C:\\x', USERPROFILE: 'C:\\Users\\u', HTTPS_PROXY: 'http://proxy:8080', CODEX_HOME: 'C:\\c', OPENAI_ORG: 'o',
    OPENAI_API_KEY: 'sk', Codex_Api_Key: 'k', codex_access_token: 't', OpenAI_Base_Url: 'https://gw.example', ELECTRON_RUN_AS_NODE: '1' };
  const out = K.childEnv(env);
  assert.deepStrictEqual(Object.keys(out).sort(), ['CODEX_HOME', 'HTTPS_PROXY', 'OPENAI_ORG', 'Path', 'USERPROFILE']);
  assert.strictEqual(env.OPENAI_API_KEY, 'sk');
});

test('CX-1・cx-tools・cx-user-config・cx-images（F344・F345・AQ220-8）: 引数は決まったものだけ。利用者の設定を読まない・読むだけ・聞かない・コマンド・Web 検索・画像を見る道具を切る・記録を残さない。モデルと画像は渡さない。指示は標準入力（-）', () => {
  const K = X();
  const a = K.summaryArgs(`${MINUTES_HEAD}。`);
  assert.deepStrictEqual(a, ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--ignore-user-config',
    '-c', 'approval_policy="never"', '-c', 'features.shell_tool=false', '-c', 'web_search="disabled"', '-c', 'features.view_image=false',
    '-c', 'history.persistence="none"', '-c', `developer_instructions="${MINUTES_HEAD}。"`, '-']);
  assert.ok(a.includes('--ignore-user-config'), '利用者の設定を読む形で呼ぶ');
  for (const bad of ['-m', '--model', '-i', '--image', '--full-auto', '--dangerously-bypass-approvals-and-sandbox', '--json', '-o', '--output-last-message']) {
    assert.ok(!a.includes(bad), `${bad} を渡した`);
  }
  // 確かめの要求は役の字を渡さない（ほかの守りは同じ）
  assert.deepStrictEqual(K.pingArgs(), [...a.slice(0, -3), '-']);
  assert.deepStrictEqual(K.authArgs(), ['login', 'status']);
  // 役の字に引用符や改行があっても、TOML の文字の形のまま1つの引数
  const tricky = K.summaryArgs('a"b\nc');
  assert.strictEqual(tricky[tricky.length - 2], 'developer_instructions="a\\"b\\nc"');
});

test('CX-1・cx-login-api（F345）: codex login status は終わりの番号と字で読む。0 でなければ未ログイン、API キーと読める字なら断る（字の形は未確認なので大小と書き方を問わない）', () => {
  const K = X();
  assert.deepStrictEqual(K.parseLoginStatus({ code: 0, stderr: 'Logged in using ChatGPT\n' }), { ok: true, method: 'chatgpt' });
  assert.deepStrictEqual(K.parseLoginStatus({ code: 1, stderr: 'Not logged in\n' }), { ok: false, code: 'not-logged-in', method: '' });
  assert.deepStrictEqual(K.parseLoginStatus({ code: 1, stdout: '', stderr: '' }), { ok: false, code: 'not-logged-in', method: '' });
  for (const t of ['Logged in using an API key - sk-proj-***ABCD', 'logged in with API-Key', 'Logged in (apikey)', 'Logged in using an api key']) {
    assert.deepStrictEqual(K.parseLoginStatus({ code: 0, stderr: t }), { ok: false, code: 'api-billing', method: 'api-key' }, t);
    assert.deepStrictEqual(K.parseLoginStatus({ code: 0, stdout: t }), { ok: false, code: 'api-billing', method: 'api-key' }, `stdout: ${t}`);
  }
  assert.deepStrictEqual(K.parseLoginStatus({ code: 2, stderr: "error: unrecognized subcommand 'status'" }), { ok: false, code: 'old-version', method: '' });
});

test('CX-1: 結果の分け方。成功は stdout の最後の答え（空なら bad-reply）。上限・ログイン切れ・従量課金・混み合い・知らない引数（古い版）・時間切れ', () => {
  const K = X();
  assert.deepStrictEqual(K.classifyRun({ code: 0, stdout: '## 概要\n進捗の確認を行った。\n', stderr: 'thinking', timedOut: false }), { ok: true, text: '## 概要\n進捗の確認を行った。' });
  assert.deepStrictEqual(K.classifyRun({ code: 0, stdout: '  \n', stderr: '', timedOut: false }), { ok: false, code: 'bad-reply', resetAt: '' });
  assert.deepStrictEqual(K.classifyRun({ code: null, stdout: '', stderr: '', timedOut: true }), { ok: false, code: 'timeout', resetAt: '' });
  const cases = [
    ["ERROR: You've hit your usage limit. Upgrade to Pro, or try again in 2 hours 5 minutes.", 'limit', '2 hours 5 minutes'],
    ['ERROR: stream error: exceeded retry limit, last status: 429 Too Many Requests', 'limit', ''],
    ['ERROR: stream error: exceeded retry limit, last status: 503 Service Unavailable', 'overloaded', ''],
    ['ERROR: Your access token could not be refreshed. Please log out and sign in again.', 'auth-expired', ''],
    ['ERROR: Not logged in', 'auth-expired', ''],
    ['ERROR: Quota exceeded. insufficient_quota', 'api-billing', ''],
    ["error: unexpected argument '--ephemeral' found", 'old-version', ''],
    ['ERROR: context_length_exceeded', 'too-long', ''],
    ['something else', 'failed', ''],
  ];
  for (const [text, code, resetAt] of cases) assert.deepStrictEqual(K.classifyRun({ code: 1, stdout: '', stderr: text, timedOut: false }), { ok: false, code, resetAt }, text);
  // 記録には符号だけ（返事の字を写さない）
  assert.strictEqual(K.runWhy(K.classifyRun({ code: 1, stdout: '', stderr: 'ERROR: Not logged in sk-secret', timedOut: false })), 'auth-expired');
  assert.strictEqual(K.runWhy({ ok: false, code: 'Your token sk-x' }), 'failed');
  assert.strictEqual(K.runWhy({ ok: true, text: 'x' }), 'ok');
});

test('CX-1: 要約の欄の文は ChatGPT（Codex）の名前で、直し方は［設定］→［要約］へ案内する。上限は戻る時刻を添える', () => {
  const K = X();
  for (const code of ['not-found', 'cmd-only', 'not-logged-in', 'auth-expired', 'api-billing', 'old-version']) {
    const m = K.codexMessage({ code });
    assert.ok(m.includes('ChatGPT（Codex）') && m.includes('［設定］→［要約］'), `${code}: ${m}`);
    assert.ok(!/Claude/.test(m), `${code}: Claude の名前が出る`);
  }
  assert.match(K.codexMessage({ code: 'not-found' }), /`irm https:\/\/chatgpt\.com\/codex\/install\.ps1 \| iex`/);
  assert.match(K.codexMessage({ code: 'api-billing' }), /API キー（従量課金）/);
  assert.strictEqual(K.codexMessage({ code: 'limit', resetAt: '2 hours 5 minutes' }), 'ChatGPT（Codex）の利用の上限に達しました（2 hours 5 minutes で戻ります）。ChatGPT のプランの上限を使っています。戻ってから［要約を生成］を押してください。');
  assert.match(K.codexMessage({ code: 'overloaded' }), /^ChatGPT（Codex）が混み合っているため/);
  assert.match(K.codexMessage({ code: 'whatever' }), /^ChatGPT（Codex）で要約を作れませんでした。/);
});

// ---------------------------------------------------------------- 偽の codex で
test('CX-1・cx-api-key（F345）: login status を API キーの変数を外して呼ぶ。API キーのログインなら api-billing、未ログインなら not-logged-in、起こせなければ not-found', T, async () => {
  const K = X();
  const f = withFake('ok');
  assert.deepStrictEqual(await K.codexAuthStatus(f), { ok: true, method: 'chatgpt' });
  assert.deepStrictEqual(f.lines()[0].envKeys, [], 'API キーの変数が子に渡った');
  assert.deepStrictEqual(f.lines()[0].args, ['login', 'status']);
  assert.deepStrictEqual(await K.codexAuthStatus(withFake('ok', { FAKE_CODEX_LOGIN: 'apikey' })), { ok: false, code: 'api-billing', method: 'api-key' });
  assert.deepStrictEqual(await K.codexAuthStatus(withFake('ok', { FAKE_CODEX_LOGIN: 'none' })), { ok: false, code: 'not-logged-in', method: '' });
  assert.deepStrictEqual(await K.codexAuthStatus({ ...f, cmd: path.join(tmp(), 'no-such-codex'), preArgs: [] }), { ok: false, code: 'not-found', method: '' });
});

test('CX-1・cx-images（F344・AQ220-8）: exec に決まった引数を渡し、文字起こしは標準入力だけ。作業フォルダは渡した空のフォルダ。画像を渡されても引数にも標準入力にも入れない', T, async () => {
  const K = X();
  const f = withFake('ok', { FAKE_CODEX_EXPECT: '本日の議題は進捗の確認です。', FAKE_CODEX_EXPECT_ASK: '上記から、次の構成のMarkdown議事録を作成してください。' });
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const r = await K.codexSummarize({ ...f, input: INPUT, systemPrompt: `${MINUTES_HEAD}。`, images: [{ label: '［画像 1］', mimeType: 'image/png', data: png }] });
  assert.strictEqual(r.ok, true);
  assert.match(r.text, /^## 概要/);
  const x = f.lines().find((l) => l.kind === 'exec');
  assert.deepStrictEqual(x.args, K.summaryArgs(`${MINUTES_HEAD}。`));
  assert.deepStrictEqual(x.envKeys, []);
  assert.strictEqual(x.cwd, 'codex-run');
  assert.strictEqual(x.cwdEntries, 0, '作業フォルダに何か書いた');
  assert.strictEqual(x.stdinHasTranscript, true);
  assert.strictEqual(x.stdinHasAsk, true);
  assert.strictEqual(x.stdinHasImage, false, '画像を標準入力で渡した');
  assert.ok(!x.args.some((a) => a.includes('本日の議題') || /\.(png|jpe?g)$/i.test(a)), '文字起こしか画像を引数に入れた');
  assert.deepStrictEqual(fs.readdirSync(f.cwd), []);
});

test('CX-1: 偽の codex の失敗を符号に分ける（上限・混み合い・ログイン切れ・古い版・空の答え・大きすぎる答え・時間切れ・大きすぎる入力）', T, async () => {
  const K = X();
  const go = (mode, o = {}) => K.codexSummarize({ ...withFake(mode, o.env), input: o.input || INPUT, systemPrompt: 'x', ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
  assert.deepStrictEqual(await go('limit'), { ok: false, code: 'limit', resetAt: '2 hours 5 minutes' });
  assert.deepStrictEqual(await go('overloaded'), { ok: false, code: 'overloaded', resetAt: '' });
  assert.deepStrictEqual(await go('expired'), { ok: false, code: 'auth-expired', resetAt: '' });
  assert.deepStrictEqual(await go('quota'), { ok: false, code: 'api-billing', resetAt: '' });
  assert.deepStrictEqual(await go('badflag'), { ok: false, code: 'old-version', resetAt: '' });
  assert.deepStrictEqual(await go('garbage'), { ok: false, code: 'bad-reply', resetAt: '' });
  assert.deepStrictEqual(await go('huge'), { ok: false, code: 'bad-reply', resetAt: '' });
  assert.deepStrictEqual(await go('slow', { env: { FAKE_CODEX_DELAY: '20000' }, timeoutMs: 300 }), { ok: false, code: 'timeout', resetAt: '' });
  const f = withFake('ok');
  assert.deepStrictEqual(await K.codexSummarize({ ...f, input: 'あ'.repeat(4 * 1024 * 1024), systemPrompt: 'x' }), { ok: false, code: 'too-large', resetAt: '' });
  assert.deepStrictEqual(f.lines(), [], '大きすぎる入力で子を起こした');
  // 確かめの要求: 1語だけ。返事の字は持たない
  const g = withFake('ok');
  assert.deepStrictEqual(await K.codexPing(g), { ok: true });
  assert.deepStrictEqual(g.lines()[0].args, K.pingArgs());
  assert.strictEqual(g.lines()[0].stdinBytes, Buffer.byteLength(K.PING_ASK));
});

test('CX-1: 見える窓（ログイン・入れる）は Windows だけ。codex.exe の場所は環境の変数で渡し、API キーの変数は窓にも渡さない。入れる命令は公式の install.ps1', () => {
  const K = X();
  const env = { SystemRoot: 'C:\\Windows', OPENAI_API_KEY: 'sk', Path: 'C:\\x' };
  assert.deepStrictEqual(K.windowLaunch('login', { exe: 'C:\\c\\codex.exe', env, platform: 'linux' }), { ok: false, code: 'unsupported' });
  assert.deepStrictEqual(K.windowLaunch('login', { exe: 'C:\\c\\codex.cmd', env, platform: 'win32' }), { ok: false, code: 'not-found' });
  assert.deepStrictEqual(K.windowLaunch('login', { exe: 'codex.exe', env, platform: 'win32' }), { ok: false, code: 'not-found' });
  const L = K.windowLaunch('login', { exe: 'C:\\c\\codex.exe', env, platform: 'win32' });
  assert.strictEqual(L.cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.strictEqual(L.env.NATSU_CODEX_EXE, 'C:\\c\\codex.exe');
  assert.ok(!('OPENAI_API_KEY' in L.env), 'API キーの変数を窓に渡した');
  const decode = (args) => Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
  assert.ok(decode(L.args).includes("-ArgumentList 'login'") && !decode(L.args).includes('C:\\c\\codex.exe'));
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1）で意図して変えた: 入れる窓は PowerShell 7 の場所（main が findPwsh で探す）を渡したときだけ開く
  // （渡さなければ no-pwsh。PowerShell 7 の形は test/stage221.codex.test.js の CY-1 が見る）
  assert.deepStrictEqual(K.windowLaunch('install', { env, platform: 'win32' }), { ok: false, code: 'no-pwsh' });
  const I = K.windowLaunch('install', { env, platform: 'win32', pwsh: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' });
  const outer = decode(I.args);
  const inner = Buffer.from(/-EncodedCommand','([A-Za-z0-9+/=]+)'/.exec(outer)[1], 'base64').toString('utf16le');
  assert.ok(inner.includes('irm https://chatgpt.com/codex/install.ps1 | iex'), inner);
  assert.ok(!('NATSU_CODEX_EXE' in I.env) && !('OPENAI_API_KEY' in I.env));
});

// ---------------------------------------------------------------- 設定・経路の印・ゲート
test('CX-1: 設定 summaryAi（claude か codex。既定 claude）・codexExe（.cmd などは空に）・codexNoticeShown（既定 false）', () => {
  const S = require('../src/settings');
  const D = S.defaultSettings(8);
  assert.strictEqual(D.summaryAi, 'claude');
  assert.strictEqual(D.codexExe, '');
  assert.strictEqual(D.codexNoticeShown, false);
  assert.strictEqual(S.readSettings({ summaryAi: 'codex' }, D).settings.summaryAi, 'codex');
  assert.deepStrictEqual(S.readSettings({ summaryAi: 'gpt' }, D).repaired, [{ key: 'summaryAi', why: 'enum' }]);
  assert.strictEqual(S.readSettings({ summaryAi: 'gpt' }, D).settings.summaryAi, 'claude');
  assert.strictEqual(S.readSettings({ codexExe: 'C:\\npm\\codex.cmd' }, D).settings.codexExe, '');
  assert.strictEqual(S.readSettings({ codexExe: 'C:\\c\\codex.exe' }, D).settings.codexExe, 'C:\\c\\codex.exe');
  for (const k of ['summaryAi', 'codexExe', 'codexNoticeShown']) assert.ok(S.SETTING_RULES[k] && S.SETTING_RULES[k].label.length > 1, k);
});

test('CX-1・cx-route: 経路の印 codex は状態の行・MCP の答えで「ChatGPT（Codex）」。知らない印は何も出さない（前の版の画面と同じ）', () => {
  const lib = require('../src/mainlib');
  assert.deepStrictEqual(lib.routeLabel({ summary: { by: 'codex', at: 'x' } }), ['要約: ChatGPT（Codex）']);   // 0.22.2 AQ2212-15「この欄の絵文字を全部外す（おすすめ）」で意図して変えた
  assert.deepStrictEqual(lib.routeLabel({ summary: { by: 'claude-code', at: 'x' } }), ['要約: Claude Code']);   // 0.22.2 AQ2212-15「この欄の絵文字を全部外す（おすすめ）」で意図して変えた
  assert.deepStrictEqual(lib.routeLabel({ summary: { by: 'future-ai', at: 'x' } }), []);
  const F = require('../src/mcp/format');
  const { titleAt } = require('./helpers/titles');
  const entry = { id: 'pc1', date: '2026-12-10', title: titleAt('2026-12-10T01:00:00.000Z'), durationSec: 600, meetingType: '', hasSummary: true };
  const line = (by) => F.meetingLine(entry, { route: { summary: { by } } });
  assert.ok(line('codex').includes('要約: あり（ChatGPT（Codex））'), line('codex'));
  assert.ok(line('claude-code').includes('要約: あり（Claude Code）'));
  assert.ok(line('future-ai').includes('要約: あり｜') || line('future-ai').endsWith('要約: あり'), line('future-ai'));
  const md = (by) => F.meetingMarkdown({ ...entry, blocks: [], route: { summary: { by } } }, [], { header: false }).text;
  assert.ok(md('codex').includes('- 要約: ChatGPT（Codex）'), md('codex'));
  assert.ok(md('claude-code').includes('- 要約: Claude Code'));
  assert.ok(!md('future-ai').includes('- 要約:'), '知らない印で要約の行を出した');
  assert.ok(!md('__proto__').includes('- 要約:'));
});

test('CX-1: online.decideSummary は届けば渡された経路（既定 claude-code）、届かなければ wait', async () => {
  const O = require('../src/online');
  assert.deepStrictEqual(await O.decideSummary({ by: 'codex', up: async () => ({ up: true, why: 'ok' }) }), { route: 'codex', why: 'ok' });
  assert.deepStrictEqual(await O.decideSummary({ by: 'codex', up: async () => ({ up: false, why: 'offline' }) }), { route: 'wait', why: 'offline' });
  assert.deepStrictEqual(await O.decideSummary({ up: async () => ({ up: true, why: 'ok' }) }), { route: 'claude-code', why: 'ok' });
});

test('CX-1・ゲート: codex の子のプロセスは src/codex-cli.js だけが起こす（main などで codex を spawn・execFile する行を足すと止める）', () => {
  const R = require('../tools/risk');
  for (const [file, line] of [['src/main.js', "spawn('codex', ['exec'])"], ['src/main.js', "cp.execFile(codexPath, ['login', 'status'], cb)"], ['src/claude-cli.js', "const k = spawn(codexExe, args);"]]) {
    assert.ok(R.onlineFindings(file, '', `${line}\n`).length > 0, `${file}: ${line}`);
  }
  assert.deepStrictEqual(R.onlineFindings('src/codex-cli.js', '', "const k = spawn(codexExe, args);\n"), []);
  assert.deepStrictEqual(R.onlineFindings('src/main.js', '', 'const r = await codexCli.codexSummarize({ cmd: found.cmd, spawn, cwd, input, systemPrompt: MINUTES_SYS });\n'), []);
  assert.deepStrictEqual(R.onlineFindings('test/stage220.codex.test.js', '', "spawn('codex', ['exec'])\n"), [], 'テストまで止めた');
});

// ---------------------------------------------------------------- main（偽の Electron の上で main.js を動かす）
test('CX-1・cx-route・cx-reach（決めたこと 4）: Codex を選んだ人の要約は Codex で作り、Claude Code は呼ばない。届くかは chatgpt.com で確かめる。印は codex、状態の行は「ChatGPT（Codex）」、進み具合の字も Codex', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--relay=text', '--sum', '--claude=ok', '--codex=ok', '--segs=2']);
  assert.strictEqual(execCalls(o).length, 1, 'Codex で要約していない');
  assert.deepStrictEqual(o.claude, [], 'Codex を選んだのに Claude Code を呼んだ');
  assert.deepStrictEqual(o.codex.map((l) => l.kind), ['login', 'exec'], 'login status を先に確かめていない');
  const x = execCalls(o)[0];
  assert.deepStrictEqual(o.codex.map((l) => l.envKeys), [[], []], 'API キーの変数が子に渡った');
  assert.strictEqual(x.cwd, 'codex-run');
  assert.strictEqual(x.cwdEntries, 0);
  assert.strictEqual(x.stdinHasTranscript, true);
  assert.strictEqual(x.stdinHasAsk, true);
  const dev = x.args.find((a) => a.startsWith('developer_instructions=')) || '';
  assert.ok(dev.includes(MINUTES_HEAD) && dev.includes('文字起こしに無い情報を創作せず'), '役の字（MINUTES_SYS）を developer_instructions で渡していない');
  assert.ok(o.netHosts.includes('chatgpt.com'), '届くかを chatgpt.com で確かめていない');
  assert.ok(!o.netHosts.includes('api.anthropic.com'), 'Codex を選んだのに Anthropic へ届くかを確かめた');
  const p = o.pages[0];
  assert.strictEqual(p.route.summary.by, 'codex');
  assert.deepStrictEqual(p.routeText, ['文字起こし: クラウド（OpenAI）2', '要約: ChatGPT（Codex）']);   // 0.22.2 AQ2212-15「この欄の絵文字を全部外す（おすすめ）」で意図して変えた
  assert.ok(p.blocks.length > 0, '要約が書かれていない');
  assert.ok(o.mainProgress.some((m) => typeof m === 'string' && m.startsWith('ChatGPT（Codex）で議事録を作成中…')), JSON.stringify(o.mainProgress));
  assert.ok(o.engineLog.includes('要約: ChatGPT（Codex） → ok'), o.engineLog.filter((l) => l.includes('要約')).join('\n'));
  assert.ok(!o.engineLog.some((l) => l.includes('進捗の確認を行った') || l.includes('本日の議題')), '記録に本文がある');
});

test('CX-1・cx-no-fallback（F343）: Codex で失敗しても Claude Code へ回さない。要約の欄は Codex の文、経路の印は書かない', { timeout: sceneTimeout(30000) }, async () => {
  for (const mode of ['limit', 'expired', 'garbage']) {
    const o = await run(['text', '--relay=text', '--sum', '--claude=ok', `--codex=${mode}`, '--segs=1']);
    assert.strictEqual(execCalls(o).length, 1, mode);
    assert.deepStrictEqual(o.claude, [], `${mode}: Codex の失敗の後に Claude Code を呼んだ`);
    assert.match(o.pages[0].summaryError, /ChatGPT（Codex）/, mode);
    assert.strictEqual((o.pages[0].route || {}).summary, undefined, mode);
  }
});

test('CX-1・cx-login-api（F345）: Codex が API キーでログインしているなら exec を呼ばずに理由を出す。Claude Code へも回さない', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--relay=text', '--sum', '--claude=ok', '--codex=ok', '--codex-login=apikey', '--segs=1']);
  assert.deepStrictEqual(o.codex.map((l) => l.kind), ['login']);
  assert.deepStrictEqual(o.claude, []);
  assert.match(o.pages[0].summaryError, /^ChatGPT（Codex）が API キー（従量課金）で動く設定になっているため/);
  assert.ok(o.engineLog.includes('要約: ChatGPT（Codex） → api-billing'));
});

test('CX-1: Codex が無ければ入れ方を出す（Claude Code では作らない）', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--relay=text', '--sum', '--claude=ok', '--codex=missing', '--segs=1']);
  assert.deepStrictEqual(o.claude, []);
  assert.match(o.pages[0].summaryError, /irm https:\/\/chatgpt\.com\/codex\/install\.ps1 \| iex/);
});

test('CX-1・cx-reach（決めたこと 4）: Codex を選んだ人の要約待ちは、chatgpt.com に届いたら Codex で作る（Anthropic に届くかでは決めない）', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--relay=text', '--codex=ok', '--segs=2', '--summary-offline', '--summary-online-after=100']);
  assert.ok(Array.isArray(o.summaryBack) && o.summaryBack.length >= 2, '見回りの結果が無い');
  const last = o.summaryBack[o.summaryBack.length - 1];
  assert.strictEqual(last.xCalls, 1, 'つながった後に Codex で作っていない');
  assert.strictEqual(last.pCalls, 0);
  assert.strictEqual(last.pages[0].summaryWait, false);
  assert.strictEqual(last.pages[0].route.summary.by, 'codex');
  assert.ok(!o.netHosts.includes('api.anthropic.com'), 'Anthropic へ届くかを確かめた');
});

test('CX-1・cx-notice（AQ220-7）: 初めて Codex を選んだ保存で1回だけ知らせる（学習・試しの機能・画像を読まない）。印は設定に残り、選び直しても2回目は出さない。設定の口は偽の codex で通る', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=codex-status']);
  const text = (n) => (typeof n === 'string' ? n : (n && n.text) || '');
  assert.deepStrictEqual(o.noticesAfterClaude, [], 'Claude Code のままで知らせた');
  const notes = o.noticesAfter.map(text).filter((t) => t.includes('ChatGPT'));
  assert.strictEqual(notes.length, 1, `知らせが1回でない: ${JSON.stringify(o.noticesAfter)}`);
  for (const part of ['個人のプラン（Free・Plus・Pro）は、既定で会話が学習に使われます。ChatGPT の設定で止めてください。',
    'ChatGPT（Codex）の要約は試しの機能です。PC を操作させない・従量課金にしない守りが、すべて効くかはまだ確かめていません。', 'メモの画像は読みません。']) {
    assert.ok(notes[0].includes(part), `知らせに「${part}」が無い: ${notes[0]}`);
  }
  assert.strictEqual(o.flagAfterFirst, true, '知らせた印が設定に残らない');
  assert.strictEqual(o.aiAfterFirst, 'codex');
  assert.strictEqual(o.aiAfterBad, 'claude', '知らない値を受けた');
  assert.strictEqual(o.exeAfterCmd, '', 'codex.cmd の場所を受けた');
  // 設定の口（codex:status は login status だけ、codex:test はその後に1語の exec）
  assert.deepStrictEqual(o.ok, { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' });
  assert.deepStrictEqual(o.test, { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '', verified: true });
  assert.match(o.limited.message, /^ChatGPT（Codex）の利用の上限に達しています（2 hours 5 minutes で戻ります）。/);
  assert.match(o.apiKey.message, /^ChatGPT（Codex）が API キー（従量課金）で動く設定になっています。/);
  assert.match(o.notLogged.message, /^ChatGPT（Codex）にログインしていないか、ログインが切れています。［ChatGPT（Codex）にログイン］/);
  assert.match(o.old.message, /^ChatGPT（Codex）が古いため/);
  assert.strictEqual(o.missing.found, false);
  assert.match(o.missing.message, /^ChatGPT（Codex）が見つかりません。［ChatGPT（Codex）を入れる］/);
  for (const r of [o.apiKey, o.notLogged, o.old, o.missing, o.limited]) assert.ok(!/要約を生成/.test(r.message), `設定の画面に要約の失敗の文: ${r.message}`);
  assert.ok(o.codexLog.every((l) => l.envKeys.length === 0), 'API キーの変数が子に渡った');
  assert.ok(o.codexLog.filter((l) => l.kind === 'exec').every((l) => l.args[l.args.length - 1] === '-' && !l.args.some((a) => a.startsWith('developer_instructions='))));
  assert.deepStrictEqual(o.claudeLog, []);
});

test('CX-1: ［ChatGPT（Codex）にログイン］［ChatGPT（Codex）を入れる］は見える窓（PowerShell）。codex.exe の場所は環境の変数で、API キーの変数は渡さない。窓は1つずつ。閉じたら確かめ直す', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=codex-window']);
  assert.strictEqual(o.login.ok, true);
  assert.deepStrictEqual(o.linesAfterLogin, ['login', 'exec'], 'ログインの後に確かめ直していない');
  assert.strictEqual(o.both[1].code, 'busy');
  assert.strictEqual(o.install.ok, true);
  assert.ok(o.launches.length >= 3);
  assert.ok(o.launches[0].codexExe.endsWith(path.join('bin', 'codex.exe')));
  assert.ok(o.launches.every((x) => x.openaiKeys.length === 0 && x.shell === false), JSON.stringify(o.launches.map((x) => x.openaiKeys)));
});

// ---------------------------------------------------------------- 画面（設定の「要約」のカード）
test('CX-1: 設定の「要約」に「要約に使う AI」を置く。既定は Claude Code で Codex の行は隠れ、Codex を選ぶと Codex の状態とボタンが出て Claude Code の行が隠れる。選ぶと保存する', T, async () => {
  const { load, RETURNS } = require('./helpers/simrun.js');
  const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
  const $ = (l, id) => l.document.getElementById(id);
  const boot = async (ai) => {
    const l = await load(APP, { returns: { getSettings: () => ({ ...RETURNS.getSettings(), summaryAi: ai, codexExe: '' }),
      codexStatus: () => ({ ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' }) } });
    await l.drain();
    return l;
  };
  const l = await boot('claude');
  assert.strictEqual($(l, 'summaryAi').value, 'claude');
  assert.deepStrictEqual([...$(l, 'summaryAi').children].map((x) => [x.getAttribute('value'), x.textContent.trim()]), [['claude', 'Claude Code'], ['codex', 'ChatGPT（Codex）']]);
  assert.ok($(l, 'codexRow').hidden && $(l, 'codexExeRow').hidden, 'Claude Code なのに Codex の行が出ている');
  assert.ok(!$(l, 'claudeRow').hidden, 'Claude Code の行が隠れている');
  assert.strictEqual(l.called('codexStatus').length, 0, 'Claude Code なのに Codex を確かめた');
  $(l, 'summaryAi').value = 'codex';
  $(l, 'summaryAi').dispatchEvent({ type: 'change' });
  $(l, 'tabSettings').dispatchEvent({ type: 'change' });
  await l.drain();
  // 設定の「要約」（計画 docs/plans/2026-12-26-settings-info.md）で意図して変えた: 場所の欄は、使えていれば出ない（出る条件は test/stage228.settings-info.test.js）
  assert.ok(!$(l, 'codexRow').hidden && $(l, 'codexExeRow').hidden && $(l, 'claudeRow').hidden);
  assert.ok(l.called('saveSettings').some((c) => c.args[0] && c.args[0].summaryAi === 'codex'), '選んだ AI を保存しない');
  const m = await boot('codex');
  assert.ok(!$(m, 'codexRow').hidden && $(m, 'claudeRow').hidden);
  assert.ok(m.called('codexStatus').length >= 1, 'Codex を選んでいるのに確かめない');
  assert.match($(m, 'codexState').textContent, /ChatGPT（Codex）/);
  assert.deepStrictEqual([...l.errors, ...m.errors].map((e) => e.message), []);
});
