/*
 * stage233.main.test.js — Claude デスクトップの拡張機能の、DB の口と main の側（計画 docs/plans/2026-12-29-claude-ext.md のタスク 2〜4）
 *  XM-1 場所の紙は、パックした NaTsu だけが書く。同じなら書き直さない
 *  XM-2 拡張機能から起きた MCP のサーバーが、版を NaTsu に知らせる。道具の答えを変えない・待たせない
 *  XM-3 ［Claude デスクトップに登録］は、データの場所へ写して開く
 *  XM-4 前の形の登録を1回だけ自動で外す（全部そろったときだけ）
 * 場面は helpers/mainrun.js を別のプロセスで回す（一時フォルダ。本物の Claude の設定には触れない）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { mcpRun } = require('./helpers/mcprun');
const { tmpData } = require('./helpers/dbtmp');
const X = require('../src/mcpExt');
const { OUT } = require('../tools/mcp-ext');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const S = { timeout: sceneTimeout(30000) };
const run = (steps, ...flags) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', `--mcp-steps=${JSON.stringify(steps)}`, ...flags], { env: { ...process.env }, maxBuffer: 1 << 24, timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const ipcOf = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const setOf = (o) => JSON.parse(o.settingsText);
const hasNatsu = (c) => Boolean(c && c.text && JSON.parse(c.text).mcpServers && JSON.parse(c.text).mcpServers.natsu);
const seen = (ago = 60000, v = X.EXT_VERSION) => ({ mcpExt: { v, at: new Date(Date.now() - ago).toISOString() } });
const extra = (o) => `--settings-extra=${JSON.stringify(o)}`;

// ---------------------------------------------------------------- XM-1
test('XM-1: パックした NaTsu は、起動のときに場所の紙を書く。開発の起動は書かない', S, async () => {
  const o = await run([['paper']], '--packaged');
  assert.strictEqual(o.mcpPaper, X.paperText({ exe: process.execPath, script: path.join(ROOT, 'src', 'mcp', 'server.js'), dbDir: o.dataDir }));
  const d = await run([['paper']]);
  assert.ok(d.mcpPaper === null, String(d.mcpPaper));
});

// ---------------------------------------------------------------- XM-2
test('XM-2: 扉の mcp.ext は版を main へ渡し、設定に { v, at } を書く。違う形は断る。議事録の一覧は送り直さない', S, async () => {
  const o = await run([['claude-door', 'mcp.ext', { v: '1.2.3' }, 200], ['claude-door', 'mcp.ext', { v: 'x' }, 50], ['claude-door', 'mcp.ext', {}, 50], ['status']], '--claude-config=others');
  assert.deepStrictEqual(ipcOf(o, 'door'), [{ ok: true, result: {} }, { ok: false, code: 'bad-args' }, { ok: false, code: 'bad-args' }]);
  const e = setOf(o).mcpExt;
  assert.strictEqual(e.v, '1.2.3');
  assert.ok(Math.abs(Date.now() - Date.parse(e.at)) < 60000);
  assert.deepStrictEqual(o.wrote[0], []);
  assert.deepStrictEqual(ipcOf(o, 'mcp:status')[0].ext, { v: '1.2.3', at: e.at, old: false, opened: false, auto: false });
});

test('XM-2: 画面からの設定の保存では、つながりの印を書けない・消えない', S, async () => {
  const s = seen();
  const o = await run([['save', { mcpExt: { v: '9.9.9', at: '2030-01-01T00:00:00.000Z' }, mcpOldRemoved: true, mcpKeepOld: true }]], extra(s));
  assert.deepStrictEqual([setOf(o).mcpExt, setOf(o).mcpOldRemoved, setOf(o).mcpKeepOld], [s.mcpExt, undefined, undefined]);
});

test('XM-2: 拡張機能から起きたサーバーだけが知らせる。直に起きた物は知らせない', S, async () => {
  const o = await run([['mcp-server', '1.0.7', ['initialize', 'tools/list']], ['status']], '--claude-config=others');
  assert.strictEqual(ipcOf(o, 'mcp:status')[0].ext.v, '1.0.7');
  const d = await run([['mcp-server', '', ['initialize', 'tools/list']], ['status']], '--claude-config=others');
  assert.ok(ipcOf(d, 'mcp:status')[0].ext === null);
});

test('XM-2: 画面の口と main の口からは、つながったと言えない', S, async () => {
  const { startServer } = require('../src/db/server');
  const { electronShape } = require('./helpers/dbtmp');
  const { MessageChannel } = require('node:worker_threads');
  const sqlite = require('node:sqlite');
  const d = tmpData();
  d.close();
  const got = [];
  const parent = electronShape.parent((x) => got.push(x));
  const until = async (f) => { for (let i = 0; i < 500 && !f(); i += 1) await new Promise((r) => setTimeout(r, 10)); assert.ok(f()); };
  startServer({ parentPort: parent, sqlite, runCheck: async () => 'ok' });
  parent.emit({ type: 'init', dataDir: d.dataDir, labels: {}, network: true });
  await until(() => got.some((x) => x.type === 'ready'));
  const codes = [];
  for (const role of ['app', 'main']) {
    const ch = new MessageChannel();
    parent.emit({ type: 'port', role }, [electronShape.port(ch.port1)]);
    const answer = new Promise((r) => { ch.port2.once('message', r); });
    ch.port2.postMessage({ id: 1, cmd: 'mcp.ext', args: { v: '1.0.0' } });
    codes.push((await answer).code);
    ch.port2.close(); ch.port1.close();
  }
  parent.emit({ type: 'close' });
  await until(() => got.some((x) => x.type === 'closed'));
  d.done();
  // 閉じ終えてから照らす（途中で投げると、開いたままの DB でテストが終わらない）
  assert.deepStrictEqual(codes, ['forbidden', 'forbidden']);
  assert.ok(!got.some((x) => x.type === 'mcp-ext'));
});

test('XM-2: NaTsu を後から起動したら、次に道具を使ったときに伝わる。伝わったら、次の1時間まで伝えない', S, async (t) => {
  const net = require('node:net');
  const os = require('node:os');
  const d = tmpData();
  t.after(() => d.done());
  const m = mcpRun({ dataDir: d.dataDir, env: { NATSU_MCP_EXT: '1.0.0' } });
  t.after(() => m.kill());
  const call = async (id) => { m.send({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } }); await m.next(); await new Promise((r) => setTimeout(r, 300)); };
  m.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await m.next();
  const name = `natsu-${require('node:crypto').randomBytes(12).toString('hex')}`;   // 同じテストを並べて回しても、口を奪い合わない
  const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`);
  const asked = [];
  const srv = net.createServer((s) => {
    s.setEncoding('utf8');
    s.on('error', () => {});
    s.on('data', (x) => { const q = JSON.parse(x.trim().split('\n').pop()); asked.push([q.cmd, q.args]); s.write(`${JSON.stringify({ id: q.id, ok: true, result: {} })}\n`); });
  });
  try { fs.unlinkSync(pipe); } catch (_) { /* 無い */ }
  await new Promise((r) => srv.listen(pipe, r));
  t.after(() => srv.close());
  fs.writeFileSync(path.join(d.dataDir, 'natsu.door'), `pipe ${pipe}\ntoken ${'a'.repeat(64)}\npid 1\n`);
  await call(2); await call(3);
  assert.deepStrictEqual(asked, [['mcp.ext', { v: '1.0.0' }]]);
});

test('XM-2: NaTsu が動いていなくても、道具の答えは同じで、待たせない', S, async (t) => {
  const d = tmpData();
  t.after(() => d.done());
  const ask = async (env) => {
    const m = mcpRun({ dataDir: d.dataDir, env });
    t.after(() => m.kill());
    m.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    m.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } });
    const a = [await m.next(), await m.next()];
    const c = await m.close();
    assert.strictEqual(c.code, 0);
    assert.ok(c.ms < 1500, `${c.ms}ms`);
    return a;
  };
  assert.deepStrictEqual(await ask({ NATSU_MCP_EXT: '1.0.0' }), await ask({}));
});

// ---------------------------------------------------------------- XM-3
test('XM-3: 押すと、データの場所へ写して開く。もう一度押しても同じ物。場所を開く口もある。Claude が無ければ何もしない', S, async () => {
  const o = await run([['ipc-raw', 'mcp:ext-reveal'], ['ipc-raw', 'mcp:ext-open'], ['status'], ['ipc-raw', 'mcp:ext-open'], ['ipc-raw', 'mcp:ext-reveal'], ['ext-file']], '--claude-config=others', extra({ mcpKeepOld: true, mcpOldRemoved: true }));
  const file = path.join(path.dirname(o.dataDir), 'claude', X.EXT_FILE);
  assert.deepStrictEqual(ipcOf(o, 'mcp:ext-open'), [{ ok: true }, { ok: true }]);
  assert.deepStrictEqual(o.openedNow, [file, file]);
  assert.strictEqual(o.extFile, fs.readFileSync(OUT).toString('base64'));
  assert.deepStrictEqual([o.revealed, ipcOf(o, 'mcp:ext-reveal')], [[file], [false, true]]);   // 写す前は開く物が無い
  assert.deepStrictEqual(ipcOf(o, 'mcp:status')[0].ext, { v: '', at: '', old: false, opened: true, auto: false });
  assert.ok(!('mcpKeepOld' in setOf(o)) && !('mcpOldRemoved' in setOf(o)));
  assert.strictEqual(hasNatsu(o.claudeConfigs.roaming), false);   // 前の形の登録は足さない
  const n = await run([['ipc-raw', 'mcp:ext-open'], ['ext-file']], '--claude-config=noclaude');
  assert.deepStrictEqual([ipcOf(n, 'mcp:ext-open'), n.openedNow, n.extFile], [[{ ok: false, code: 'noclaude' }], [], null]);
});

// D261 で意図して変えた: 1時間ごとの送り直しで、古い版の知らせが「待っています」を消さない（前は、どの版でも消した）
test('XM-3: 今の版がつながったら「待っています」を終える。古い版の知らせでは終えない', S, async () => {
  const o = await run([['ipc-raw', 'mcp:ext-open'], ['db-event', { type: 'mcp-ext', v: '0.9.0' }, 20], ['status'], ['db-event', { type: 'mcp-ext', v: X.EXT_VERSION }, 20], ['status'], ['db-event', { type: 'mcp-ext', v: '0.9.0' }, 20], ['status']], '--claude-config=others', extra(seen(1000, '0.9.0')));
  assert.deepStrictEqual(ipcOf(o, 'mcp:status').map(({ ext: e }) => [e.v, e.old, e.opened]), [['0.9.0', true, true], [X.EXT_VERSION, false, false], ['0.9.0', true, false]]);
});

// ---------------------------------------------------------------- XM-4
test('XM-4: 拡張機能がつながっていて Claude が動いていなければ、起動のときに前の登録を外す。知らせは出さない。後で戻さない', S, async () => {
  const o = await run([['old-tick'], ['status']], '--claude-config=roaming-only', '--tasklist=stopped', extra({ ...seen(), mcpRegisteredFor: { files: 1, version: '0.22.10' } }));
  assert.strictEqual(hasNatsu(o.bootConfigs.roaming), false);
  assert.strictEqual(o.claudeConfigs.roaming.backups.length, 1);
  assert.deepStrictEqual([setOf(o).mcpOldRemoved, setOf(o).mcpUnregistered, setOf(o).mcpRegisteredFor], [true, true, undefined]);
  assert.deepStrictEqual(o.notices, []);
  assert.strictEqual(ipcOf(o, 'mcp:status')[0].desktop.state, 'none');
});

test('XM-4: 動いている・分からない・つながったのが 24 時間より前・もう一度外した・前の形を選んだ → 外さない', S, async () => {
  const cases = [
    ['--claude-config=roaming-only', '--tasklist=running', extra(seen())],
    ['--claude-config=roaming-only', '--tasklist=fail', extra(seen())],
    ['--claude-config=roaming-only', '--tasklist=stopped', extra(seen(25 * 3600 * 1000))],
    ['--claude-config=roaming-only', '--tasklist=stopped', extra({ ...seen(), mcpOldRemoved: true })],
    ['--claude-config=roaming-only', '--tasklist=stopped', extra({ ...seen(), mcpKeepOld: true })],
  ];
  for (const c of cases) assert.strictEqual(hasNatsu((await run([['old-tick']], ...c)).claudeConfigs.roaming), true, c.join(' '));
});

// 計画 docs/plans/2026-12-30-0.22.13.md の 2 で意図して変えた: 名前の合う Claude-Data と Packages は、同じ Store 版の1つと数える（前は「場所が2つ → 外さない」）
test('XM-4: 設定の場所を移った Store 版（場所が2つ・Claude は1つ）でも外す。片方だけに残っていても外す。名前の違う2つなら外さない', S, async () => {
  for (const f of [['--data-has-natsu'], []]) {
    const o = await run([['status']], '--claude-config=data-msix', ...f, '--tasklist=stopped', extra(seen()));
    assert.deepStrictEqual([hasNatsu(o.claudeConfigs.data), hasNatsu(o.claudeConfigs.msix), setOf(o).mcpOldRemoved, o.notices], [false, false, true, []], f.join(' '));
  }
  const on = await run([['status']], '--claude-config=data-msix', '--tasklist=running', extra(seen()));
  assert.deepStrictEqual([hasNatsu(on.claudeConfigs.msix), ipcOf(on, 'mcp:status')[0].ext.auto], [true, true]);
  const two = await run([['old-tick'], ['status']], '--claude-config=data-other', '--tasklist=stopped', extra(seen()));
  assert.deepStrictEqual([hasNatsu(two.claudeConfigs.msix), ipcOf(two, 'mcp:status')[0].ext.auto], [true, false]);
});

test('XM-3: もう今の版でつながっている人が開き直しても、待たない。前の形を選んだ印も消さない', S, async () => {
  const o = await run([['ipc-raw', 'mcp:ext-open'], ['status']], '--claude-config=others', extra({ ...seen(), mcpKeepOld: true, mcpOldRemoved: true }));
  assert.deepStrictEqual([ipcOf(o, 'mcp:ext-open'), o.openedNow.length], [[{ ok: true, again: true }], 1]);
  assert.strictEqual(ipcOf(o, 'mcp:status')[0].ext.opened, false);
  assert.deepStrictEqual([setOf(o).mcpKeepOld, setOf(o).mcpOldRemoved], [true, true]);
  const old = await run([['ipc-raw', 'mcp:ext-open'], ['status']], '--claude-config=others', extra(seen(1000, '0.9.0')));   // 古い版は入れ直しを待つ
  assert.deepStrictEqual([ipcOf(old, 'mcp:ext-open'), ipcOf(old, 'mcp:status')[0].ext.opened], [[{ ok: true }], true]);
});

test('XM-3: つながったら、本体の窓に知らせる', S, async () => {
  const o = await run([['db-event', { type: 'mcp-ext', v: '1.0.0' }, 20]], '--claude-config=others');
  assert.strictEqual(o.extSeen, 1);
  const bad = await run([['db-event', { type: 'mcp-ext', v: 'x' }, 20]], '--claude-config=others');
  assert.strictEqual(bad.extSeen, 0);
});

test('XM-4: 起動の後につながったら、Claude を終えた後の見回りで外す。前の形で登録し直したら、もう外さない', S, async () => {
  const o = await run([['db-event', { type: 'mcp-ext', v: '1.0.0' }, 20], ['old-tick'], ['files', 'a'], ['old-tick'], ['files', 'b'], ['register'], ['old-tick']],
    '--claude-config=roaming-only', '--tasklist=running,stopped');
  assert.deepStrictEqual([hasNatsu(o.snaps.a.roaming), hasNatsu(o.snaps.b.roaming), hasNatsu(o.claudeConfigs.roaming)], [true, false, true]);
  assert.strictEqual(setOf(o).mcpKeepOld, true);
});

test('XM-4: 拡張機能がつながった人では、前の形の登録が古くても消えていても、起動のときに書き直さず知らせない', S, async () => {
  const old = seen(25 * 3600 * 1000);   // 自動で外す期限を過ぎた人
  for (const c of [['--claude-config=others', '--mcp-stale', '--tasklist=stopped'], ['--claude-config=others', '--mcp-stale', '--tasklist=running'],
    ['--claude-config=others', '--mcp-stale', '--mcp-gone', '--tasklist=stopped'], ['--claude-config=others', '--mcp-gone', '--tasklist=stopped']]) {
    const o = await run([['files', 'boot']], ...c, extra(old));
    assert.deepStrictEqual([o.notices, o.claudeConfigs.roaming.backups.length], [[], 0], c.join(' '));
    assert.strictEqual(hasNatsu(o.snaps.boot.roaming), c.includes('--mcp-stale'), c.join(' '));
  }
});

test('XM-4: 前の形で登録したら、拡張機能の印を消して、行と起動の直しを前の形に戻す', S, async () => {
  const o = await run([['register'], ['status']], '--claude-config=others', '--tasklist=stopped', extra(seen()));
  const st = ipcOf(o, 'mcp:status')[0];
  assert.ok(st.ext === null && st.desktop.state === 'same');
  assert.deepStrictEqual([setOf(o).mcpExt, setOf(o).mcpKeepOld], [undefined, true]);
});

test('XM-3: 開けなかったら、前の形を選んだ印を消さない', S, async () => {
  const o = await run([['ipc-raw', 'mcp:ext-open']], '--claude-config=others', '--open-fail', extra({ mcpKeepOld: true, mcpOldRemoved: true }));
  assert.deepStrictEqual(ipcOf(o, 'mcp:ext-open'), [{ ok: false, code: 'open' }]);
  assert.deepStrictEqual([setOf(o).mcpKeepOld, setOf(o).mcpOldRemoved], [true, true]);
});

// ---------------------------------------------------------------- D261（前の登録を、Claude を終了したらすぐ外す）
const natsuNow = (o) => hasNatsu(o.claudeConfigs.roaming);
const RO = '--claude-config=roaming-only';

test('XM-5: 前の登録を外す見回りは1分ごと。更新の確かめは1時間ごとのまま', S, async () => {
  const o = await run([['status']], RO);
  assert.deepStrictEqual(o.tickMs, { retireOldMcp: 60 * 1000, updateTick: 3600 * 1000 });
});

test('XM-5: 起動のとき動いていても、後で終了したら見回りで外し、本体の窓に知らせる。動いている間の理由は1行だけで、パスを書かない', S, async () => {
  const o = await run([['old-tick'], ['files', 'a'], ['old-tick']], RO, '--tasklist=running,running,stopped', extra(seen()));
  assert.deepStrictEqual([hasNatsu(o.snaps.a.roaming), natsuNow(o)], [true, false]);
  assert.deepStrictEqual(o.oldTold, [{ removed: true }]);
  const why = o.engineLog.filter((l) => l.includes('まだ外しません'));
  assert.strictEqual(why.length, 1, why.join());
  assert.ok(why[0].endsWith('前の形の登録をまだ外しません（動いている）'), why[0]);
});

test('XM-5: 外せなかったら1時間は書かない。Claude がまた動いたのを見たら、次の終了で外す', S, async () => {
  const FAIL = '--claude-fail-write=1';
  const o = await run([['files', 'a'], ['old-tick'], ['files', 'b'], ['clock', 61 * 60 * 1000], ['old-tick']], RO, FAIL, '--tasklist=stopped', extra(seen()));
  assert.deepStrictEqual([hasNatsu(o.snaps.a.roaming), hasNatsu(o.snaps.b.roaming), natsuNow(o)], [true, true, false]);
  const r = await run([['old-tick'], ['files', 'a'], ['old-tick'], ['old-tick']], RO, FAIL, '--tasklist=stopped,stopped,running,stopped', extra(seen()));
  assert.deepStrictEqual([hasNatsu(r.snaps.a.roaming), natsuNow(r)], [true, false]);
});

test('XM-5: Claude を確かめる間に前の形で登録し直したら、外さない。見回りは重ねない', S, async () => {
  const o = await run([['db-event', { type: 'mcp-ext', v: X.EXT_VERSION }, 20], ['old-tick-go'], ['old-tick-go'], ['register'], ['sleep', 700]], RO, '--tasklist=slow-stopped');
  assert.deepStrictEqual([natsuNow(o), o.tasklistCalls.length, setOf(o).mcpKeepOld], [true, 1, true]);
});

test('XM-5: 終わり始めたら、外さない', S, async () => {
  const o = await run([['db-event', { type: 'mcp-ext', v: X.EXT_VERSION }, 20], ['old-tick-go'], ['before-quit'], ['sleep', 700]], RO, '--tasklist=slow-stopped');
  assert.deepStrictEqual([natsuNow(o), o.tasklistCalls.length], [true, 1]);
});

test('XM-5: 外し終えた人・前の形を選んだ人・Claude が2つの PC・24 時間を越えた人では、tasklist を呼ばない', S, async () => {
  for (const c of [[RO, extra({ ...seen(), mcpOldRemoved: true })], [RO, extra({ ...seen(), mcpKeepOld: true })], ['--claude-config=data-other', extra(seen())], [RO, extra(seen(25 * 3600 * 1000))]]) {
    const o = await run([['old-tick']], ...c, '--tasklist=stopped');
    assert.strictEqual(o.tasklistCalls.length, 0, c.join(' '));
  }
});

test('XM-5: 24 時間を越えた人には「NaTsu が外します」と言わない。送り直しが届けば、Claude を終えた後に外す', S, async () => {
  const o = await run([['ipc-raw', 'mcp:status'], ['db-event', { type: 'mcp-ext', v: X.EXT_VERSION }, 20], ['old-tick'], ['ipc-raw', 'mcp:status'], ['old-tick']], RO, '--tasklist=running,running,running,stopped', extra(seen(25 * 3600 * 1000)));
  assert.deepStrictEqual(ipcOf(o, 'mcp:status').map((r) => r.ext.auto), [false, true]);
  assert.strictEqual(natsuNow(o), false);
});

test('XM-5: 拡張機能から起きたサーバーは、道具を呼ばれなくても決めた間隔で知らせ直す。直に起きた物は知らせない。終わりは引き止めない', S, async (t) => {
  const net = require('node:net');
  const os = require('node:os');
  for (const [env, least] of [[{ NATSU_MCP_EXT: '1.0.0' }, 3], [{}, 0]]) {
    const d = tmpData();
    t.after(() => d.done());
    const name = `natsu-${require('node:crypto').randomBytes(12).toString('hex')}`;   // 同じテストを並べて回しても、口を奪い合わない
    const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`);
    const asked = [];
    const srv = net.createServer((s) => {
      s.setEncoding('utf8');
      s.on('error', () => {});
      s.on('data', (x) => { const q = JSON.parse(x.trim().split('\n').pop()); asked.push([q.cmd, q.args]); s.write(`${JSON.stringify({ id: q.id, ok: true, result: {} })}\n`); });
    });
    try { fs.unlinkSync(pipe); } catch (_) { /* 無い */ }
    await new Promise((r) => srv.listen(pipe, r));
    t.after(() => srv.close());
    fs.writeFileSync(path.join(d.dataDir, 'natsu.door'), `pipe ${pipe}\ntoken ${'a'.repeat(64)}\npid 1\n`);
    const m = mcpRun({ script: path.join(__dirname, 'helpers', 'mcp-tell.js'), dataDir: d.dataDir, env });
    t.after(() => m.kill());
    m.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    await m.next();
    for (let i = 0; i < (least ? 100 : 15) && asked.length < (least || 1); i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.ok(least ? asked.length >= least : asked.length === 0, `${asked.length}`);
    assert.ok(asked.every((a) => JSON.stringify(a) === JSON.stringify(['mcp.ext', { v: '1.0.0' }])));
    const c = await m.close();
    assert.strictEqual(c.code, 0);
    assert.ok(c.ms < 1500, `${c.ms}ms`);
  }
  assert.strictEqual(require('../src/mcp/server').TELL_MS, 3600 * 1000);
});
