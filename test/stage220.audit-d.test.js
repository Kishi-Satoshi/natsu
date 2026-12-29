/*
 * stage220.audit-d.test.js — 0.22.0 AUDIT の直しの4つ目の組（テストの穴。計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」の
 * A6-1・A6-2・A6-5・A6-7・A6-8・A6-9・A6-6・A6-12）。守りがあるのに、外しても赤くならなかった所を、字面でなく動きで見る。
 * - A6-1: 起動のときに下書きが読めなければ、録音の写しを「（復旧）」に片付けない（片付けると、下書きにだけあるメモが失われる）。
 * - A6-5: 起動のときに下書きが読めなければ、控えに残った画像を使っていないとして消さない。
 * - A6-7: ［取り込まない］で main も「選んでいない」に戻る。自動で始めた PC の欄の［続ける］（keep）は「選んでいない」のまま。
 * - A6-8: 記録中は取り込みの係が止めて待つ（held）。
 * - A6-2: 更新の当ての、切れた中身（1000 バイトより小さい）・必ず要る3つのファイルの欠けた zip の断り。SHA-256・engines・テスト用の取得先は前からの
 *         試し（test/update-info.test.js・test/updater.test.js）で、変異だけを足した。
 * - A6-9: 取り込み（engine-fetch）の、置く先にある大きさだけ同じファイルを使わない。ほかの照らし（SHA-256・転送の印・zip・照らし直し・古い組の片付け）は
 *         前からの試し（engine-fetch・zipread・engine-install）で、変異だけを足した。
 * - A6-6: 変異の道具（tools/mutate.js）は時間切れを「殺した」に数えない（timeout として別に数え、終わりの番号は 1）。
 * - A6-12: 本物の Electron で動く Windows だけのテスト（stage140.win・stage150.win）は、CI の electron-smoke の印（NATSU_WIN_ELECTRON_TESTS=1）があれば
 *          黙って抜けずに赤にする。
 * main の場面は helpers/mainrun.js の --json-scene（場面は helpers/audit-d-scenes.js）と --fetch-steps。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const updater = require('../src/updater');
const M = require('../tools/mutate');
const { winElectronGate, NEED_ENV } = require('./helpers/win-electron');
const { jobsOf, stepsOf } = require('./helpers/yml');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { packerAvailable, packDir } = require('./helpers/pack');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const T = { timeout: 5000 };
const SCENE = { timeout: sceneTimeout(30000) };
const CAN_PACK = packerAvailable();
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-ad-𠮷-'));
test.after(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) { /* 片付けられなくても結果は変えない */ } });

function scene(name) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', `--json-scene=${name}`], { timeout: 28000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
      const last = stdout.trim().split('\n').pop();
      try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last}\n${stderr}`)); }
    });
  });
}
const runMain = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { maxBuffer: 1 << 24, timeout: 28000 }, (err, stdout, stderr) => {
    if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
    resolve(JSON.parse(stdout.trim().split('\n').pop()));
  });
});
const fetchSteps = (flag, steps) => runMain(['text', '--no-engine=fetchable', flag, `--fetch-steps=${JSON.stringify(steps)}`]);

// ---------------------------------------------------------------- A6-1・A6-5: 読めない下書き
test('AD A6-1: 起動のときに下書きが読めなければ、録音の写しを「（復旧）」に片付けない。読めるようになった後の復旧で、下書きにだけあるメモがページに残る', SCENE, async () => {
  const r = await scene('ad-settle-unreadable');
  const dump = JSON.stringify({ page: r.page, settle: r.settleCalls, drafts: r.drafts, log: r.log });
  assert.strictEqual(r.retryArmed, 1, `前提: 読めない下書きのやり直しを予約していない: ${dump}`);
  assert.strictEqual(r.settleCalls, 0, `下書きが読めないのに録音の写しの片付け（meeting.settle）を頼んだ: ${dump}`);
  assert.ok(r.page, `下書きが読めるようになっても議事録にならない: ${dump}`);
  assert.strictEqual(r.page.memo, '会議の前に書いたメモ（下書きにだけある）', `下書きのメモが失われた: ${dump}`);
  assert.strictEqual(r.page.recovered, true, dump);
  assert.deepStrictEqual(r.drafts, [], dump);
});

test('AD A6-5: 起動のときに下書きが読めなければ、控えに残った画像を使っていないとして消さない（下書きのメモが使っているかもしれない）', SCENE, async () => {
  const r = await scene('ad-media-unreadable');
  const dump = JSON.stringify({ image: r.image, pending: r.pending, log: r.log });
  assert.strictEqual(r.image, true, `読めない下書きのメモの画像を消した: ${dump}`);
  assert.deepStrictEqual(r.pending, [`${'a'.repeat(64)}.png`], `画像の名前を控えから外した（次の起動で確かめ直せない）: ${dump}`);
  assert.ok(r.log.includes('画像を使っているかを確かめられませんでした（EBUSY）。次の起動でもう一度見ます'), dump);
});

// ---------------------------------------------------------------- A6-7・A6-8: 取り込みの欄と main（--fetch-steps）
const last = (o) => o.fetchSteps[o.fetchSteps.length - 1];
test('AD A6-7: ［取り込まない］を押すと、取り込みのボタンを押していた PC も main が「選んでいない」に戻る（記録の断りと同じ）', SCENE, async () => {
  const o = await fetchSteps('--fetch-consent', [['decline']]);
  const dump = JSON.stringify(o.fetchSteps);
  assert.deepStrictEqual([o.fetchSteps[0].chosen, o.fetchSteps[0].installed.consent], [true, true], `前提: 押した同意のある PC でない: ${dump}`);
  assert.deepStrictEqual(last(o).installed, { consent: false, autoConsent: false, declined: true }, dump);
  assert.strictEqual(last(o).chosen, false, `断ったのに main が「選んだ」のまま（取り込みも準備もしない PC で会議を断る）: ${dump}`);
});

test('AD A6-7: 自動で始めた PC の欄の［続ける］（keep）は自動の印を残し、main も「選んでいない」のまま。印の無い［取り込む］は「選んだ」にする', SCENE, async () => {
  const keep = await fetchSteps('--fetch-auto-consent', [['start', { keep: true }]]);
  const dk = JSON.stringify(keep.fetchSteps);
  assert.deepStrictEqual([keep.fetchSteps[0].chosen, keep.fetchSteps[0].installed.autoConsent], [false, true], `前提: 自動で同意した PC でない: ${dk}`);
  assert.strictEqual(last(keep).state, 'running', dk);
  assert.strictEqual(last(keep).installed.autoConsent, true, `［続ける］で自動の印を消した: ${dk}`);
  assert.strictEqual(last(keep).chosen, false, `［続ける］で「選んだ」になった（AQEA-7）: ${dk}`);
  const user = await fetchSteps('--fetch-auto-consent', [['start', {}]]);
  const du = JSON.stringify(user.fetchSteps);
  assert.deepStrictEqual([last(user).installed.autoConsent, last(user).chosen], [false, true], `印の無い［取り込む］が「選んだ」にならない: ${du}`);
});

test('AD A6-8: 記録中は、取り込みの係が要求を出さずに止めて待つ（held。Web 会議の回線を使わない）', SCENE, async () => {
  const o = await fetchSteps('--fetch-auto-consent', [['meeting'], ['start', { keep: true }], ['wait-state', 'held']]);
  const dump = JSON.stringify({ steps: o.fetchSteps, log: o.engineLog.filter((l) => l.startsWith('取り込み')) });
  assert.strictEqual(o.fetchSteps[1].active, true, `前提: 会議が始まっていない: ${dump}`);
  assert.strictEqual(last(o).state, 'held', `記録中に取り込みが止まらない: ${dump}`);
  assert.ok(o.engineLog.includes('取り込み: 記録中なので止めて待ちます'), dump);
});

// ---------------------------------------------------------------- A6-2: 更新の当て（updater）
async function serve(t, handler) {
  const st = { hits: 0 };
  const server = http.createServer((req, res) => { st.hits += 1; handler(req, res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }));
  st.url = `http://127.0.0.1:${server.address().port}/a.zip`;
  return st;
}
let appN = 0;
function oldApp() {
  appN += 1;
  const appRoot = path.join(work, `app-${appN}`);
  fs.mkdirSync(path.join(appRoot, 'src', 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(appRoot, 'src', 'main.js'), '// 旧版（生き残るべき）');
  fs.writeFileSync(path.join(appRoot, 'src', 'preload.js'), '// 旧');
  fs.writeFileSync(path.join(appRoot, 'src', 'renderer', 'app.html'), '<!-- 旧 -->');
  fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'natsu', version: '0.7.0', main: 'src/main.js' }), 'utf8');
  return appRoot;
}
const mainOf = (appRoot) => fs.readFileSync(path.join(appRoot, 'src', 'main.js'), 'utf8');
const others = (appRoot) => fs.readdirSync(appRoot).filter((d) => d !== 'src' && d !== 'package.json').sort();
const ud = path.join(work, 'userdata');
fs.mkdirSync(ud, { recursive: true });

test('AD A6-2: 落とした中身が 1000 バイトより小さい（切れた）ときは、3回まで落とし直し、それでも小さければ「ダウンロードが不完全です」で止める（展開しない）', { timeout: 30000 }, async (t) => {
  const s = await serve(t, (_req, res) => { res.writeHead(200); res.end(Buffer.from('PK 切れた')); });
  const appRoot = oldApp();
  const r = await updater.apply(s.url, appRoot, ud, () => {}, { env: {} });
  assert.deepStrictEqual([r.ok, r.error], [false, 'ダウンロードが不完全です'], JSON.stringify(r));
  assert.strictEqual(s.hits, 3, '切れた中身を落とし直していない');
  assert.strictEqual(mainOf(appRoot), '// 旧版（生き残るべき）');
  assert.deepStrictEqual(others(appRoot), []);
});

test('AD A6-2: 必ず要る3つのファイル（main.js・preload.js・renderer/app.html）のどれかが欠けた zip は当てない（今の src/ のまま・控えも作らない）', { timeout: 60000, skip: !CAN_PACK && 'zip コマンドが無い' }, async (t) => {
  const stage = path.join(work, 'no-html-stage');
  fs.mkdirSync(path.join(stage, 'src'), { recursive: true });
  const filler = crypto.randomBytes(1200).toString('hex');
  fs.writeFileSync(path.join(stage, 'src', 'main.js'), `// 新版\n// ${filler}`);
  fs.writeFileSync(path.join(stage, 'src', 'preload.js'), `// 新版\n// ${filler}`);
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'natsu', version: '9.9.9' }), 'utf8');
  const bytes = fs.readFileSync(packDir(stage, path.join(work, 'no-html.zip')));
  const s = await serve(t, (_req, res) => { res.writeHead(200); res.end(bytes); });
  const appRoot = oldApp();
  const r = await updater.apply(s.url, appRoot, ud, () => {}, { env: {} });
  assert.strictEqual(r.ok, false, '欠けた中身を当てた（次の起動で窓が出ない）');
  assert.match(r.error, /更新ファイルが不完全です（renderer[\\/]app\.html がありません）/);
  assert.strictEqual(mainOf(appRoot), '// 旧版（生き残るべき）');
  assert.deepStrictEqual(others(appRoot), [], '控えか src.new-* が残った');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version, '0.7.0');
});

// ---------------------------------------------------------------- A6-9: 取り込み（engine-fetch）
test('AD A6-9: 置く先に大きさだけ同じファイル（中身が違う）があれば使わず、取り直して正しい中身に置き換える', { timeout: 20000 }, async () => {
  const { fetchFile } = require('../src/engine-fetch');
  const { fakeRequest } = require('./helpers/fake-net');
  const { startServers } = require('./helpers/range-server');
  const body = crypto.randomBytes(200000);
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const s = await startServers({ body });
  try {
    const dir = fs.mkdtempSync(path.join(work, '取込-'));
    const dest = path.join(dir, '置き場所', 'm.bin');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const wrong = Buffer.from(body); wrong[7] ^= 0xff;
    fs.writeFileSync(dest, wrong);
    const r = await fetchFile({ url: s.originUrl, size: body.length, sha256: sha },
      { dir, dest, request: fakeRequest, sleep: async () => {}, requireHttps: false, headerTimeoutMs: 2000, stallMs: 300 });
    assert.ok(!r.reused, '中身の違うファイルを使った');
    assert.ok(s.requests().length >= 1, '取り直していない');
    assert.ok(fs.readFileSync(dest).equals(body), '置いた中身が正しくない');
  } finally { await s.close(); }
});

test('AD A6-9: verifyCandidates — 照らすファイル（exe と DLL）の記録の無い組は、照らし済みとして使わない（missing）。記録のある組は今どおり照らす', T, async () => {
  const I = require('../src/engine-install');
  const exe = path.join(work, 'whisper-server.exe');
  fs.writeFileSync(exe, 'exe');
  const sha = crypto.createHash('sha256').update('exe').digest('hex');
  const none = await I.verifyCandidates({ whisper: { exe, checkFiles: [], models: [] } });
  assert.strictEqual(none.whisper, null, '照らすファイルの無い組を使った');
  assert.deepStrictEqual(none.bad, [{ group: 'whisper', file: exe, why: 'missing' }]);
  const odd = await I.verifyCandidates({ whisper: { dir: work, models: [] } });
  assert.deepStrictEqual([odd.whisper, odd.bad.map((b) => b.why)], [null, ['missing']], '照らすファイルの欄が無い組を使った');
  const ok = await I.verifyCandidates({ whisper: { exe, checkFiles: [{ file: exe, size: 3, sha256: sha }], models: [] } });
  assert.ok(ok.whisper);
  assert.deepStrictEqual(ok.bad, []);
});

// ---------------------------------------------------------------- A6-6: 変異の道具の時間切れ
// 子が生きているか（Linux はゾンビを死んだと数える: 親の無い子は init が片付けるまでゾンビで残る）
function alive(pid) {
  try { return !/^\d+ \(.*\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch (e) {
    if (e && e.code === 'ENOENT' && fs.existsSync('/proc/self/stat')) return false;
  }
  try { process.kill(pid, 0); return true; } catch (_) { return false; }
}
test('AD A6-6: 変異1つの見張りに当たった変異は「時間切れ」（timeout）で、殺したと数えない。まとめの行に別に出し、終わりの番号は 1。止まったテストの子も残さない', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(work, '変異-'));
  for (const d of ['src', 'test']) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fixture","private":true}');
  fs.writeFileSync(path.join(root, 'src', 'add.js'), "'use strict';\nmodule.exports = (a, b) => a + b;\n");
  fs.writeFileSync(path.join(root, 'test', 'add.test.js'),
    "'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert');\nconst add = require('../src/add');\ntest('足し算', () => { assert.strictEqual(add(1, 2), 3); });\n");
  // 止まる変異: テストのファイルの子が自分の番号を書き、20 秒眠ってから正しい答えを返す（回り続けない。見張りの 4 秒より長い）
  const pidFile = path.join(root, '..', `hang-${path.basename(root)}.pid`);
  const hang = `(require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)), Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000), a + b)`;
  const r = await M.runAll({ root, jobs: 1, timeoutMs: 4000, mutants: [
    { id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], why: '赤になる' },
    { id: 'hang', file: 'src/add.js', from: 'a + b', to: hang, tests: ['test/add.test.js'], why: '止まる（赤にならない）' },
  ] });
  assert.deepStrictEqual(r.map((x) => [x.id, x.status, Boolean(x.timedOut)]), [['kill', 'killed', false], ['hang', 'timeout', true]]);
  // Windows の外は、node --test がファイルごとに起こした子も組ごと止める（親だけを止めると、子が残って後の変異を遅くする）
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  if (process.platform !== 'win32') {
    const until = Date.now() + 3000;
    while (alive(pid) && Date.now() < until) await new Promise((res) => { setTimeout(res, 50); });
    assert.strictEqual(alive(pid), false, `時間切れの変異のテストの子（${pid}）が残っている`);
  }
  assert.strictEqual(M.exitCodeOf(r), 1, '時間切れがあるのに緑で終わる');
  const lines = M.reportLines(r);
  assert.ok(lines.some((l) => /^TIMEOUT +hang {2}src\/add\.js（時間切れ） — /.test(l)), lines.join('\n'));
  assert.strictEqual(M.summaryLine(r, 2, 9), '殺した 1 / 生き残り 0 / 時間切れ 1 / 古い 0 / 元のままで赤 0（2 個・9 秒）');
  assert.ok(read('tools/mutate.js').includes('console.log(summaryLine(results, mutants.length,'), 'まとめの行を summaryLine で出していない');
});

// ---------------------------------------------------------------- A6-12: Windows の Electron のテスト
test('AD A6-12: winElectronGate — Windows で Electron の本体があれば走らせる。無いときは黙って抜けるが、CI の印（NATSU_WIN_ELECTRON_TESTS=1）があれば理由を付けて赤にする', T, () => {
  const on = { [NEED_ENV]: '1' };
  const g = (o) => winElectronGate({ exe: 'C:\\x\\electron.exe', exists: () => false, env: {}, ...o });
  assert.strictEqual(NEED_ENV, 'NATSU_WIN_ELECTRON_TESTS');
  assert.deepStrictEqual(g({ platform: 'win32', exists: () => true }), { run: true, fail: '' });
  assert.deepStrictEqual(g({ platform: 'win32', exists: () => true, env: on }), { run: true, fail: '' });
  assert.deepStrictEqual(g({ platform: 'linux' }), { run: false, fail: '' });
  assert.deepStrictEqual(g({ platform: 'win32' }), { run: false, fail: '' });
  assert.match(g({ platform: 'linux', env: on }).fail, /^NATSU_WIN_ELECTRON_TESTS=1 なのに、Windows の Electron のテストを走らせられない: Windows でない（linux）$/);
  assert.match(g({ platform: 'win32', env: on }).fail, /Electron の本体が無い/);
  assert.strictEqual(g({ platform: 'win32', env: { [NEED_ENV]: 'yes' } }).fail, '', '1 でない値で赤にした');
});

test('AD A6-12: stage140.win・stage150.win は、CI の印があって走らせられないとき赤で終わり、印が無ければ今どおり黙って抜ける。electron-smoke の Electron の Node の段は印を付ける', { timeout: 60000 }, () => {
  const exe = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  const realRun = winElectronGate({ exe, env: { [NEED_ENV]: '1' } }).run;
  for (const f of ['test/stage140.win.test.js', 'test/stage150.win.test.js']) {
    assert.ok(read(f).includes("if (!require('./helpers/win-electron').requireWinElectron(EXE)) return;"), `${f} が門を通らない`);
    if (realRun) continue;   // electron-smoke のジョブ（Windows・本体あり）では本物が走るので、ここで子を起こさない
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;   // 子の報告を親の報告に混ぜない（tools/mutate.js の childEnv と同じ）
    delete env[NEED_ENV];
    const quiet = cp.spawnSync(process.execPath, ['--test', '--test-reporter=tap', f], { cwd: ROOT, env, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(quiet.status, 0, `${f}: 印が無いのに抜けない: ${quiet.stdout}${quiet.stderr}`);
    const loud = cp.spawnSync(process.execPath, ['--test', '--test-reporter=tap', f], { cwd: ROOT, env: { ...env, [NEED_ENV]: '1' }, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(loud.status, 1, `${f}: 印があるのに黙って抜けた: ${loud.stdout}${loud.stderr}`);
    assert.match(loud.stdout + loud.stderr, /NATSU_WIN_ELECTRON_TESTS=1 なのに、Windows の Electron のテストを走らせられない/);
  }
  const st = stepsOf(jobsOf(read('.github/workflows/ci.yml'))['electron-smoke']).find((s) => s.includes('--test --test-reporter=tap "test/*.test.js"'));
  assert.ok(st, 'electron-smoke にテスト全部を Electron の Node で回す段が無い');
  assert.match(st, /^ {8}env:\n {10}NATSU_WIN_ELECTRON_TESTS: '1'\n/m, 'electron-smoke の Electron の Node の段が印を付けない');
});
