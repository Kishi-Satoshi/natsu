/*
 * stage233.ext.test.js — Claude デスクトップの拡張機能（計画 docs/plans/2026-12-29-claude-ext.md のタスク 1〜4）の部品
 *  XT-1 配るファイル（NaTsu.mcpb）が src/mcp-ext/ の元と同じ・中身は3つだけ
 *  XT-2 中継: 本物の server.js と同じ答え・字が化けない・大きな答えが欠けない・親が終わると子も終わる・紙が無い／違うとき
 *  XT-3 場所の紙の形
 *  XT-4 つながりの知らせ（本物の DB のプロセスの口と、本物の server.js）
 *  XT-5 古い登録を自動で消してよいかの判断
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const X = require('../src/mcpExt');
const { buildExt, OUT, ENTRIES } = require('../tools/mcp-ext');
const { listZip, readEntry } = require('../src/zipread');

const { asNatsuExe } = require('./helpers/as-natsu-exe');
const ROOT = path.join(__dirname, '..');
const RELAY = path.join(ROOT, 'src', 'mcp-ext', 'index.js');
const T = { timeout: 30000 };
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-ext-日本𠮷-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };

// ---------------------------------------------------------------- XT-1
test('XT-1: 配る NaTsu.mcpb は src/mcp-ext/ の元から作り直した物と1バイトも違わない。中は manifest・ロゴ・中継の3つだけ', T, () => {
  assert.ok(fs.readFileSync(OUT).equals(buildExt()), 'node tools/mcp-ext.js で書き出し直してください');
  assert.deepStrictEqual(ENTRIES.map(([n]) => n), ['manifest.json', 'icon.png', 'server/index.js']);
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'mcp-ext', 'manifest.json'), 'utf8'));
  assert.deepStrictEqual([m.name, m.display_name, m.icon, m.server.type, m.server.entry_point], ['natsu-app', 'NaTsu', 'icon.png', 'node', 'server/index.js']);
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  assert.strictEqual(X.EXT_VERSION, m.version);
  // 中継が名乗る版は manifest と同じ（違うと、いつまでも「新しい拡張機能があります」になる）
  assert.ok(fs.readFileSync(RELAY, 'utf8').includes(`const EXT_VERSION = '${m.version}';`));
  const png = fs.readFileSync(path.join(ROOT, 'src', 'mcp-ext', 'icon.png'));
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [512, 512]);
});

test('XT-1: NaTsu.mcpb は、別に書かれた zip の読み手でも、元と同じ中身に読める', T, async () => {
  const buf = fs.readFileSync(OUT);
  const list = listZip(buf);
  assert.deepStrictEqual(list.map((e) => e.name), ENTRIES.map(([n]) => n));
  for (let i = 0; i < list.length; i++) assert.ok((await readEntry(buf, list[i])).equals(fs.readFileSync(path.join(ROOT, ENTRIES[i][1]))), list[i].name);
});

// ---------------------------------------------------------------- XT-2
// 偽の入れ先: exe は今の node を指すリンク（名前だけ NaTsu.exe）、台本は渡した物
function install(dir, scriptText) {
  const app = path.join(dir, 'NaTsu');
  const script = path.join(app, 'resources', 'app', 'src', 'mcp', 'server.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, scriptText);
  const exe = asNatsuExe(app);
  return { exe, script };
}
function relay(env) {
  const p = spawn(process.execPath, [RELAY], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  const out = []; const err = [];
  p.stdout.on('data', (d) => out.push(d));
  p.stderr.on('data', (d) => err.push(d));
  const done = new Promise((res) => p.on('close', (code) => res({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString('utf8') })));
  return { p, done, out };
}
function world(t, scriptText, { paper = true, where = 'elsewhere' } = {}) {
  const d = tmp(t);
  const appData = path.join(d, 'Roaming');
  const local = path.join(d, 'Local');
  const dbDir = path.join(appData, 'natsu', 'data');
  fs.mkdirSync(dbDir, { recursive: true });
  const i = install(where === 'default' ? path.join(local, 'Programs') : path.join(d, where), scriptText);
  if (paper) fs.writeFileSync(path.join(dbDir, X.PAPER_NAME), X.paperText({ exe: i.exe, script: i.script, dbDir }));
  return { d, dbDir, ...i, env: { APPDATA: appData, LOCALAPPDATA: local, USERPROFILE: d, HOME: d } };
}
const ECHO = "process.stdin.pipe(process.stdout);";
const SHOW = "process.stdout.write(JSON.stringify([process.env.ELECTRON_RUN_AS_NODE, process.env.NATSU_MCP, process.env.NATSU_MCP_EXT, process.env.NATSU_DATA_DIR])); process.stdin.resume();";

test('XT-2: 中継は、紙の指す NaTsu を起こし、env を渡す（標準でない入れ先でも）。版も渡す', T, async (t) => {
  const w = world(t, SHOW);
  const r = relay(w.env); r.p.stdin.end();
  const o = await r.done;
  assert.deepStrictEqual(JSON.parse(o.out.toString('utf8')), ['1', '1', X.EXT_VERSION, w.dbDir]);
  assert.strictEqual(o.code, 0);
});

test('XT-2: 塊の境で切れた漢字も、5MB の答えの尻も、そのまま届く', T, async (t) => {
  const w = world(t, ECHO);
  const r = relay(w.env);
  const line = Buffer.from(`${'𠮷野家の議事録'.repeat(240000)}終\n`, 'utf8');
  r.p.stdin.write(line.subarray(0, 2)); r.p.stdin.write(line.subarray(2, 5)); r.p.stdin.end(line.subarray(5));
  const o = await r.done;
  assert.ok(o.out.equals(line), `${o.out.length} / ${line.length}`);
});

test('XT-2: NaTsu の側が誤りで終わったら、その番号で終わる（Claude が落ちたことを知れる）', T, async (t) => {
  const w = world(t, "process.stdout.write('尻'.repeat(1000000), () => process.exit(3));");
  const o = await relay(w.env).done;
  assert.deepStrictEqual([o.code, o.out.length], [3, 3000000]);
});

test('XT-2: 本物の server.js を通した握手と道具の一覧は、直に起こしたときと同じ', T, async (t) => {
  const w = world(t, `require(${JSON.stringify(path.join(ROOT, 'src', 'mcp', 'server.js'))}).main();`);
  const ask = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } }].map((x) => `${JSON.stringify(x)}\n`).join('');
  const r = relay(w.env); r.p.stdin.end(ask);
  const direct = spawn(process.execPath, [path.join(ROOT, 'src', 'mcp', 'server.js')], { env: { ...process.env, NATSU_DATA_DIR: w.dbDir }, stdio: ['pipe', 'pipe', 'ignore'] });
  const bits = []; direct.stdout.on('data', (d) => bits.push(d)); direct.stdin.end(ask);
  await new Promise((res) => direct.on('close', res));
  const o = await r.done;
  assert.ok(o.out.length > 1000);
  assert.strictEqual(o.out.toString('utf8'), Buffer.concat(bits).toString('utf8'));
});

test('XT-2: 中継が殺されると、起こした NaTsu も終わる（残って入れ直しを妨げない）', T, async (t) => {
  const w = world(t, "process.stdout.write(String(process.pid)); process.stdin.on('end', () => process.exit(0)); process.stdin.resume();");
  const r = relay(w.env);
  while (!r.out.length) await new Promise((res) => setTimeout(res, 20));
  const pid = Number(Buffer.concat(r.out).toString());
  r.p.kill('SIGKILL');
  const alive = () => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };
  for (let i = 0; i < 200 && alive(); i++) await new Promise((res) => setTimeout(res, 20));
  assert.strictEqual(alive(), false);
});

test('XT-2: 紙が無ければ標準の入れ先を見る。紙の形や指す先が違えば使わない。どこにも無ければ、字を1行出して 1 で終わる（標準出力は空）', T, async (t) => {
  const a = world(t, SHOW, { paper: false, where: 'default' });
  const ra = relay(a.env); ra.p.stdin.end();
  assert.strictEqual(JSON.parse((await ra.done).out.toString())[3], a.dbDir);
  for (const bad of ['', 'exe x\n', (w) => X.paperText({ ...w, exe: path.join(w.d, 'other.exe') }), (w) => X.paperText({ ...w, script: path.join(w.d, 'server.js') }),
    (w) => X.paperText({ ...w, exe: 'NaTsu.exe' }), (w) => X.paperText({ ...w, script: w.script.replace('elsewhere', 'gone') })]) {
    const w = world(t, SHOW, { paper: false });
    fs.writeFileSync(path.join(w.d, 'other.exe'), ''); fs.writeFileSync(path.join(w.d, 'server.js'), '');
    fs.writeFileSync(path.join(w.dbDir, X.PAPER_NAME), typeof bad === 'function' ? bad(w) : bad);
    const r = relay(w.env); r.p.stdin.end();
    const o = await r.done;
    assert.deepStrictEqual([o.code, o.out.length], [1, 0], String(bad));
    assert.match(o.err, /NaTsu が見つかりません/);
  }
});

// ---------------------------------------------------------------- XT-3・XT-5
test('XT-3: 場所の紙は3行。改行の入ったパスは書かない', () => {
  assert.strictEqual(X.paperText({ exe: 'C:\\N\\NaTsu.exe', script: 'C:\\N\\s.js', dbDir: 'C:\\d' }), 'exe C:\\N\\NaTsu.exe\nscript C:\\N\\s.js\ndata C:\\d\n');
  assert.throws(() => X.paperText({ exe: 'a\nb', script: 's', dbDir: 'd' }));
});

test('XT-5: 古い登録を消してよいのは、全部がそろったときだけ', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const ok = { settings: { mcpExt: { v: '1.0.0', at: '2026-12-29T00:00:00.000Z' } }, now, states: ['same'], claudes: 1, running: false };
  assert.strictEqual(X.removeOld(ok), true);
  assert.strictEqual(X.removeOld({ ...ok, states: ['stale'] }), true);
  assert.deepStrictEqual([X.oldReady(ok), X.oldReady({ ...ok, now: now + 86400000 }), X.oldReady({ ...ok, claudes: 2 })], [true, false, false]);   // D261: 画面の「外します」と見回りの条件
  const no = (o, why) => assert.strictEqual(X.removeOld({ ...ok, ...o }), false, why);
  no({ settings: {} }, 'つながっていない');
  no({ settings: { mcpExt: { v: '1.0.0', at: '2026-12-28T11:59:59.000Z' } } }, '24 時間を過ぎた');
  no({ settings: { mcpExt: { v: '1.0.0', at: '2026-12-29T13:00:00.000Z' } } }, '未来');
  no({ settings: { mcpExt: { v: '1.0.0', at: 'x' } } }, '時刻が読めない');
  no({ settings: { ...ok.settings, mcpOldRemoved: true } }, 'もう一度消した');
  no({ settings: { ...ok.settings, mcpKeepOld: true } }, '前の形を選んだ');
  no({ running: true }, '動いている');
  no({ running: null }, '分からない');
  no({ states: ['same', 'same'], claudes: 2 }, 'Claude が2つ');
  // 計画 docs/plans/2026-12-30-0.22.13.md の 2: 1つの Claude の場所が2つ
  for (const st of [['same', 'same'], ['none', 'same'], ['stale', 'none']]) assert.strictEqual(X.removeOld({ ...ok, states: st }), true, st.join());
  for (const s of ['other', 'readonly', 'busy', 'broken']) no({ states: ['same', s] }, `same と ${s}`);
  no({ states: ['none', 'none'] }, 'どこにも無い');
  for (const s of ['none', 'other', 'readonly', 'busy', 'broken']) no({ states: [s] }, s);
  no({ states: [] }, '無い');
});

test('XT-5: 版の比べ（古いときだけ新しい拡張機能を勧める）と、版の形', () => {
  assert.strictEqual(X.extOld('0.9.9', '1.0.0'), true);
  assert.strictEqual(X.extOld('1.0.0', '1.0.0'), false);
  assert.strictEqual(X.extOld('1.0.10', '1.0.9'), false);
  assert.strictEqual(X.extOld('1.0.9', '1.0.10'), true);
  for (const v of ['1.0.0', '10.20.30']) assert.ok(X.versionOk(v));
  for (const v of ['', '1.0', '1.0.0-x', '１.0.0', null, 1, '1.0.0\n', '1.0.12345']) assert.ok(!X.versionOk(v), String(v));
});

test('XT-5: Claude の数は、名前の合う Claude-Data と Packages を1つと数える（大文字と小文字は分けない）', () => {
  const MC = require('../src/mcp-config');
  const count = (roaming, data, packages) => {
    const have = { [path.join('L', 'Claude-Data')]: data, [path.join('L', 'Packages')]: packages };
    return MC.claudeCount(MC.configPlaces({ appData: 'A', localAppData: 'L', readdir: (d) => have[d] || [], exists: (p) => roaming || !p.startsWith('A') }));
  };
  assert.strictEqual(count(false, ['claude_abc123'], ['Claude_abc123']), 1);
  assert.strictEqual(count(false, ['CLAUDE_ABC123'], ['Claude_abc123']), 1);
  assert.strictEqual(count(false, ['claude_abc123'], []), 1);
  assert.strictEqual(count(true, [], []), 1);
  assert.strictEqual(count(true, ['claude_abc123'], ['Claude_abc123']), 2);
  assert.strictEqual(count(false, ['claude_abc123'], ['Claude_zzz999']), 2);
  assert.strictEqual(count(false, ['claude_abc123', 'claude_zzz999'], ['Claude_abc123']), 2);
  assert.strictEqual(count(false, [], []), 0);
});
