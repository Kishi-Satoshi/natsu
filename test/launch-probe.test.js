/*
 * launch-probe.test.js — 0.22.2 Task L（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・M2・RF2212-12）: 詰めた NaTsu.exe を
 * ELECTRON_RUN_AS_NODE の無い環境で server.js 付きで起こし、守りで何もせずに終わることを確かめる道具（tools/launch-probe.js）の決め方。
 * 本物の NaTsu.exe は CI の Windows だけ。ここでは偽の子（test/fixtures/launch-probe/fake-natsu.js を Node で起こす）で見る。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const PROBE = path.join(ROOT, 'tools', 'launch-probe.js');
const FAKE = path.join(__dirname, 'fixtures', 'launch-probe', 'fake-natsu.js');
const P = require('../tools/launch-probe');
const T = { timeout: 30000 };
// 偽の子を起こす Node。テスト全部を Electron の Node（ELECTRON_RUN_AS_NODE=1）で回すときは process.execPath が Electron で、
// launch-probe は子の環境から ELECTRON_RUN_AS_NODE を外すので、Electron が窓のあるアプリとして起きて終わらない（2026-12-13 の下書きの通しで見た）。
// そのときは PATH の Node を使う（CI は setup-node で入れている）
const NODE = process.versions.electron
  ? require('node:child_process').execFileSync('node', ['-p', 'process.execPath'], { env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'ELECTRON_RUN_AS_NODE')) }).toString().trim()
  : process.execPath;

const withAppData = async (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-launch-probe-𠮷-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const logOf = (appData) => path.join(appData, 'natsu', 'engine.log');
// 前の起動の行（数の差で見ることを確かめる）
const seed = (appData, n) => {
  fs.mkdirSync(path.dirname(logOf(appData)), { recursive: true });
  fs.writeFileSync(logOf(appData), Array.from({ length: n }, () => '[t] 起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 あり）\n').join('') + '[t] 起動: NaTsu 0.22.1・引数なし（サインイン時の自動起動: 切）\n');
};
const probeWith = (appData, mode, more = {}) => P.probe({ exe: NODE, script: FAKE, env: { ...process.env, APPDATA: appData, FAKE_LAUNCH: mode, ELECTRON_RUN_AS_NODE: '1' }, ...more });

test('XL-10 launch-probe の決め方: 0 で終わる・標準出力が空・engine.log の mcp-stray の行がちょうど1つ増える、の全部で OK。どれか1つでも外れたら NG', T, async () => {
  await withAppData(async (appData) => {
    seed(appData, 2);
    const r = await probeWith(appData, 'ok');
    assert.deepStrictEqual([r.ok, r.problems], [true, []]);
    assert.strictEqual(r.added, 1);
    // 子は ELECTRON_RUN_AS_NODE を外した環境で起こし（外さなければ偽の子は MCP のサーバーとして答える）、印 NATSU_MCP=1 は形の古い登録と同じに渡す
    assert.match(fs.readFileSync(logOf(appData), 'utf8').trim().split('\n').pop(), /mcp-stray・印 あり）$/);
  });
  // 改行だけ（Windows の本物の NaTsu.exe が終わるときに出す \r\n。2026-12-12 の CI）は空と見て OK
  await withAppData(async (appData) => {
    seed(appData, 1);
    const r = await probeWith(appData, 'crlf');
    assert.deepStrictEqual([r.ok, r.problems], [true, []]);
  });
  for (const [mode, want] of [['code1', /終了コード 1/], ['stdout', /標準出力が空でない/], ['none', /mcp-stray の行が 0 増えた/], ['twice', /mcp-stray の行が 2 増えた/]]) {
    await withAppData(async (appData) => {
      seed(appData, 1);
      const r = await probeWith(appData, mode);
      assert.strictEqual(r.ok, false, mode);
      assert.ok(r.problems.some((p) => want.test(p)), `${mode}: ${r.problems.join('／')}`);
    });
  }
});

test('XL-10 launch-probe: 時間の中で終わらなければ子を止めて NG（時間切れ）', T, async () => {
  await withAppData(async (appData) => {
    const t0 = Date.now();
    const r = await probeWith(appData, 'hang', { timeoutMs: 800 });
    assert.strictEqual(r.ok, false);
    assert.ok(r.problems.some((p) => /時間切れ/.test(p)), r.problems.join('／'));
    assert.ok(Date.now() - t0 < 10000);
  });
  assert.strictEqual(P.WAIT_MS, 15000);
});

test('XL-10 launch-probe の部品: 子の環境から ELECTRON_RUN_AS_NODE を（大文字と小文字に関わらず）外し、NATSU_MCP=1 を足す。ほかの変数と元の環境は変えない。engine.log の場所は %APPDATA%\\natsu\\engine.log', T, () => {
  const env = { PATH: 'p', ELECTRON_RUN_AS_NODE: '1', electron_run_as_node: '1', APPDATA: 'C:\\A' };
  const c = P.childEnv(env);
  assert.deepStrictEqual(c, { PATH: 'p', APPDATA: 'C:\\A', NATSU_MCP: '1' });
  assert.strictEqual(env.ELECTRON_RUN_AS_NODE, '1', '元の環境を変えた');
  assert.strictEqual(P.logFileOf({ APPDATA: 'C:\\A' }), path.join('C:\\A', 'natsu', 'engine.log'));
  assert.strictEqual(P.logFileOf({}), '');
  assert.strictEqual(P.countStray('a mcp-stray\nb\nc mcp-stray x\n'), 2);
  assert.strictEqual(P.countStray(''), 0);
  assert.deepStrictEqual(P.verdict({ code: 0, timedOut: false, stdout: '', before: 3, after: 4 }), []);
  assert.strictEqual(P.verdict({ code: 0, timedOut: false, stdout: '', before: 3, after: 5 }).length, 1);
  assert.strictEqual(P.verdict({ code: 0, timedOut: false, stdout: '', before: 3, after: 3 }).length, 1);
  assert.strictEqual(P.verdict({ code: null, timedOut: true, stdout: 'x', before: 0, after: 0 }).length, 3);
});

test('XL-10 launch-probe のコマンド: 偽の子で OK の1行と終了コード 0。使い方を誤れば 2。APPDATA が無ければ 2', T, async () => {
  const cli = (args, env) => new Promise((resolve) => {
    execFile(process.execPath, [PROBE, ...args], { env, timeout: 25000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: String(stdout), err: String(stderr) }));
  });
  await withAppData(async (appData) => {
    const ok = await cli(['--exe', NODE, '--script', FAKE], { ...process.env, APPDATA: appData, FAKE_LAUNCH: 'ok', ELECTRON_RUN_AS_NODE: '1' });
    assert.strictEqual(ok.code, 0, ok.out + ok.err);
    assert.match(ok.out, /^OK /m);
    const ng = await cli(['--exe', NODE, '--script', FAKE], { ...process.env, APPDATA: appData, FAKE_LAUNCH: 'none' });
    assert.strictEqual(ng.code, 1, ng.out);
    assert.match(ng.out, /^NG /m);
    const usage = await cli(['--exe', NODE], { ...process.env, APPDATA: appData });
    assert.strictEqual(usage.code, 2);
  });
  const env = { ...process.env };
  delete env.APPDATA;
  const noApp = await cli(['--exe', NODE, '--script', FAKE], env);
  assert.strictEqual(noApp.code, 2);
});
