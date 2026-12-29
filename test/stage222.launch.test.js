/*
 * stage222.launch.test.js — 0.22.2 Task L: 窓のある形で起こされた MCP の登録の守りと、起動の記録の1行
 * （計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・14・15・AQ2212-8「入れる。窓を出さずに終わり、記録に 1 行残す」・AQ2212-9「残す」・RF2212-12・RF2212-13）
 * - 見分け（mainlib.strayMcpLaunch）: argv[0] より後ろ・最初の -- より前・:// を含まない引数の末尾が src\mcp\server.js（/ でも。Windows では大文字と小文字を区別しない）。
 *   環境の変数 NATSU_MCP=1 だけでは守らない（印は記録の1行に符号で書くだけ）。
 * - 守り（src/main.js）: ./mainlib を読んだすぐ後・app.requestSingleInstanceLock より前。engine.log に符号だけの1行・app.exit(0)・頭の return。
 * - 起動の記録: 鍵を取った窓のあるアプリの起動ごとに「起動: NaTsu <版>・引数なし|リンク|そのほか（サインイン時の自動起動: 入|切）」の1行、
 *   2つ目の起動ごとに「2つ目の起動: リンクあり|なし」の1行。どれも引数・場所・名前・リンクの ID を書かない。
 * 場面は helpers/mainrun.js を別のプロセスで回す（Electron は偽物。本物の Electron の確かめは CI の Windows の tools/launch-probe.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const lib = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const PKG = require('../package.json');
const T = { timeout: 5000 };
const S = { timeout: sceneTimeout(60000) };

// 記録の行（決めたこと 12・14 の字）
const STRAY = (mark) => `起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 ${mark}）`;
// 0.22.2 字の点検（L7）で意図して変えた: 「ログインで起動する設定」→「サインイン時の自動起動」
const START = (shape, login = '切') => `起動: NaTsu ${PKG.version}・${shape}（サインイン時の自動起動: ${login}）`;
const SECOND = (has) => `2つ目の起動: リンク${has ? 'あり' : 'なし'}`;
// 引数に混ぜる字（記録に写らないこと: RF2212-13）。利用者名（日本語と 𠮷）・NaTsu の場所・リンクの ID
const USER = '利用者𠮷';
const LINK_ID = 'pzSecret42';
const WIN_DIR = `C:\\Users\\${USER}\\AppData\\Local\\Programs\\NaTsu`;
const WIN_SCRIPT = `${WIN_DIR}\\resources\\app\\src\\mcp\\server.js`;
const SECRETS = [USER, LINK_ID, 'Programs', 'server.js', 'resources', 'natsu://'];

const run = (flags, env = {}) => new Promise((resolve, reject) => {
  const e = { ...process.env, ...env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete e[k];
  execScene(process.execPath, [RUN, 'text', ...flags], { env: e, maxBuffer: 1 << 24, timeout: 50000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${flags.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const argvFlag = (args) => `--argv=${JSON.stringify(args)}`;
const steps = (s = []) => `--mcp-steps=${JSON.stringify(s)}`;
const NO_MARK = { NATSU_MCP: undefined };
const noSecrets = (o, what) => {
  const all = JSON.stringify(o.engineLog);
  for (const s of SECRETS) assert.ok(!all.includes(s), `${what}: 記録に「${s}」が写った\n${o.engineLog.join('\n')}`);
};

// ---------------------------------------------------------------- 見分けの関数（純粋）
test('XL-1 見分けの表（決めたこと 12・RF2212-12）: strayMcpLaunch は argv[0] より後ろ・最初の -- より前・:// を含まない引数の末尾が src\\mcp\\server.js のときだけ真', T, () => {
  const exe = `${WIN_DIR}\\NaTsu.exe`;
  const yes = [
    [exe, WIN_SCRIPT],
    [exe, `${WIN_DIR}\\RESOURCES\\APP\\SRC\\MCP\\Server.JS`],   // 大文字と小文字（Windows）
    [exe, WIN_SCRIPT.replace(/\\/g, '/')],                       // / の形
    [exe, 'D:\\old\\resources\\app\\src\\mcp\\server.js'],       // 前の場所（今の NaTsu の場所の下でない）
    [exe, '--enable-logging', '--lang=ja', WIN_SCRIPT],          // Chromium の引数の後ろ
    [exe, WIN_SCRIPT, '--', 'natsu://page/p1'],                  // -- より前
    [exe, 'src\\mcp\\server.js'],                                // 相対
  ];
  for (const argv of yes) assert.strictEqual(lib.strayMcpLaunch({ argv, platform: 'win32' }), true, JSON.stringify(argv));
  const no = [
    [exe],                                                       // 引数なし
    ['C:\\dev\\node_modules\\electron\\dist\\electron.exe', '.'],  // 開発の起動
    [exe, '--', `natsu://page/${LINK_ID}`],                      // リンク
    [exe, '--', `natsu://page/${LINK_ID}`, WIN_SCRIPT],          // -- の後ろに server.js の字を混ぜたリンク
    [exe, '--', WIN_SCRIPT],                                     // -- の後ろ
    [exe, `natsu://page/x/src/mcp/server.js`],                   // :// を含む
    [exe, `file:///C:/x/src/mcp/server.js`],
    [exe, `${WIN_DIR}\\resources\\app\\src\\mcp\\server.json`],  // 末尾が違う
    [exe, `${WIN_DIR}\\resources\\app\\src\\other\\server.js`],
    [exe, `${WIN_DIR}\\resources\\app\\src\\mcp\\myserver.js`],
    [exe, `${WIN_DIR}\\resources\\app\\src\\mcp\\server.js.bak`],
    [WIN_SCRIPT],                                                // argv[0] だけ（実行ファイルの位置は見ない）
    [exe, 3, null, {}],
    [], null, undefined, 'x',
  ];
  for (const argv of no) assert.strictEqual(lib.strayMcpLaunch({ argv, platform: 'win32' }), false, JSON.stringify(argv));
  // Windows のほか（開発の Linux・macOS）は大文字と小文字を区別する。/ と \ はどれでも同じに読む
  assert.strictEqual(lib.strayMcpLaunch({ argv: ['/opt/natsu/natsu', '/opt/natsu/resources/app/src/mcp/server.js'], platform: 'linux' }), true);
  assert.strictEqual(lib.strayMcpLaunch({ argv: ['/opt/natsu/natsu', '/opt/natsu/resources/app/SRC/MCP/server.js'], platform: 'linux' }), false);
  assert.strictEqual(lib.strayMcpLaunch({ argv: [exe, WIN_SCRIPT], platform: 'linux' }), true);
  assert.strictEqual(lib.strayMcpLaunch({ argv: [exe, `${WIN_DIR}\\RESOURCES\\APP\\SRC\\MCP\\Server.JS`], platform: 'linux' }), false);
  // 環境の変数は受けない（NATSU_MCP=1 だけでは守らない: 印が利用者の環境に残っても NaTsu が開かなくならない）
  assert.strictEqual(lib.strayMcpLaunch({ argv: [exe], platform: 'win32', env: { NATSU_MCP: '1', ELECTRON_RUN_AS_NODE: '' } }), false);
  assert.strictEqual(lib.strayMcpLaunch(), false);
});

test('XL-2 起動の形の表（決めたこと 14）: launchShape は none（引数なし）・link（-- の後ろの natsu:）・other（そのほか）。開発の起動（defaultApp）はアプリの場所の引数を数えない', T, () => {
  const exe = 'C:\\P\\NaTsu.exe';
  const table = [
    [{ argv: [exe] }, 'none'],
    [{ argv: [exe, '--', `natsu://page/${LINK_ID}#t:s3-s5`] }, 'link'],
    [{ argv: [exe, '--', 'natsu://読めない'] }, 'link'],          // 読めないリンクもリンクの形（捨てた記録は別の行）
    [{ argv: [exe, '--allow-x', '--', 'natsu://page/p1'] }, 'link'],
    [{ argv: [exe, 'natsu://page/p1'] }, 'other'],                // -- より前のリンクは読まない（linkFromArgv と同じ）
    [{ argv: [exe, '--autostart'] }, 'login'],                    // 0.22.3 SU-C で意図して足した: サインインで起きた
    [{ argv: [exe, '--'] }, 'other'],
    [{ argv: [exe, '--inspect=9229'] }, 'other'],
    [{ argv: [exe, WIN_SCRIPT] }, 'other'],
    [{ argv: ['C:\\dev\\electron.exe', '.'], defaultApp: true }, 'none'],
    [{ argv: ['C:\\dev\\electron.exe', '.', '--', 'natsu://page/p1'], defaultApp: true }, 'link'],
    [{ argv: ['C:\\dev\\electron.exe', '.', '--x'], defaultApp: true }, 'other'],
    [{ argv: ['C:\\dev\\electron.exe', '.'] }, 'other'],
    [{ argv: null }, 'other'],
    [{}, 'other'],
  ];
  for (const [arg, want] of table) assert.strictEqual(lib.launchShape(arg), want, JSON.stringify(arg));
});

// ---------------------------------------------------------------- 置き場所（字の並び）
test('XL-3 置き場所（決めたこと 12・RF2212-12）: src/main.js の守りの呼び出し・記録・app.exit(0)・return は ./mainlib を読んだ後で、ほかの部品と app.requestSingleInstanceLock( と app.whenReady より前', T, () => {
  const main = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const at = (s) => { const i = main.indexOf(s); assert.ok(i >= 0, `main.js に ${s} が無い`); return i; };
  const once = (s) => { const i = at(s); assert.strictEqual(main.indexOf(s, i + 1), -1, `main.js に ${s} が2つある`); return i; };
  const call = once('.strayMcpLaunch({ argv: process.argv, platform: process.platform })');
  const guard = main.slice(call, main.indexOf('\n}\n', call));
  assert.match(guard, /engineLog\(`起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 \$\{process\.env\.NATSU_MCP === '1' \? 'あり' : 'なし'\}）`\);\n\s+app\.exit\(0\);\n\s+return;$/);
  const order = [at("require('./mainlib')"), call, at("require('./store')"), at('app.requestSingleInstanceLock('), at('app.whenReady(')];
  assert.ok(order.every((v, k) => k === 0 || v > order[k - 1]), `並びが違う: ${order.join(',')}`);
  // 守りより前に読むのは electron・Node の部品・./mainlib だけ（ほかの部品・設定・DB に触る前）
  const before = main.slice(0, call);
  assert.deepStrictEqual([...new Set([...before.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]))], ['electron', 'path', 'fs', 'os', 'child_process', 'net', './mainlib']);
});

// ---------------------------------------------------------------- 起動の場面（偽の Electron の上で main.js を動かす）
test('XL-4 守りに当たる起動（RF2212-12・RF2212-13）: 鍵を求めず・whenReady も待たず・窓もトレイも作らず・2つ目の起動の受け口も付けず・app.exit(0) を1回・engine.log に決まった1行だけ（引数・場所・名前を書かない）', S, async () => {
  const cases = [
    [[WIN_SCRIPT], { NATSU_MCP: '1' }, 'あり'],
    [[WIN_SCRIPT.replace(/\\/g, '/')], NO_MARK, 'なし'],
    [['--enable-logging', 'D:\\old\\resources\\app\\src\\mcp\\server.js', '--', `natsu://page/${LINK_ID}`], { NATSU_MCP: '1' }, 'あり'],
  ];
  for (const [args, env, mark] of cases) {
    const o = await run([steps(), argvFlag(args)], env);
    const what = JSON.stringify(args);
    assert.strictEqual(o.stray, true, `${what}: 守りに当たらず main.js の後ろが動いた`);
    assert.deepStrictEqual([o.lockCalls, o.whenReadyCalls, o.wins, o.trays, o.secondInstanceListeners], [0, 0, 0, 0, 0], what);
    assert.deepStrictEqual(o.exitCalls, [0], `${what}: 0 で1回だけ終わっていない`);
    assert.deepStrictEqual(o.engineLog, [STRAY(mark)], what);
    noSecrets(o, what);
    // userData には場面が置いた settings.json と engine.log だけ（設定・DB・データのフォルダに触れない）
    assert.deepStrictEqual(o.files, ['engine.log', 'settings.json'], what);
  }
});

test('XL-5 守りに当たらない起動（RF2212-12・決めたこと 14）: 引数なし・開発の起動・リンク（server.js の字を混ぜたリンクも）・更新の後の起動し直しと同じ引数・NATSU_MCP=1 だけは、今どおり鍵を求めて窓を作り、起動の1行を1つ書く', S, async () => {
  const cases = [
    ['引数なし', [argvFlag([])], NO_MARK, '引数なし'],
    ['NATSU_MCP=1 だけ', [argvFlag([])], { NATSU_MCP: '1', ELECTRON_RUN_AS_NODE: undefined }, '引数なし'],
    ['開発の起動（electron .）', [argvFlag(['.']), '--default-app'], NO_MARK, '引数なし'],
    ['リンク', [argvFlag(['--', `natsu://page/${LINK_ID}`])], NO_MARK, 'リンク'],
    ['server.js の字を混ぜたリンク', [argvFlag(['--', `natsu://page/${LINK_ID}`, WIN_SCRIPT, 'natsu://page/x/src/mcp/server.js'])], { NATSU_MCP: '1' }, 'リンク'],
    [':// を含む引数', [argvFlag(['natsu://page/x\\src\\mcp\\server.js'])], NO_MARK, 'そのほか'],
    ['サインイン時の自動起動が入', [argvFlag([]), '--settings-add={"autoLaunch":true}'], NO_MARK, '引数なし', '入'],
  ];
  for (const [what, flags, env, shape, login] of cases) {
    const o = await run([steps(), ...flags], env);
    assert.ok(!o.stray, `${what}: 守りに当たった（NaTsu が開かない）`);
    assert.strictEqual(o.lockCalls, 1, `${what}: 鍵を求めていない`);
    assert.deepStrictEqual(o.exitCalls, [], what);
    assert.ok(o.winGuards.length >= 2, `${what}: 窓ができていない（${o.winGuards.length}）`);
    assert.strictEqual(o.trays, 1, what);
    assert.strictEqual(o.secondInstanceListeners, 1, what);
    assert.deepStrictEqual(o.engineLog.filter((l) => /^起動: (NaTsu|MCP)/.test(l)), [START(shape, login)], `${what}\n${o.engineLog.join('\n')}`);
    assert.ok(!o.engineLog.some((l) => l.includes('mcp-stray')), what);
    noSecrets(o, what);
  }
  // 更新の後の起動し直し（relaunchAndExit の app.relaunch）は今の起動と同じ引数（0.22.3 SU-C: --autostart だけは外す）で起こす: 上の「引数なし」「リンク」と同じ形（見分けの表でも見る）
  for (const argv of [['C:\\P\\NaTsu.exe'], ['C:\\P\\NaTsu.exe', '--', `natsu://page/${LINK_ID}`]]) assert.strictEqual(lib.strayMcpLaunch({ argv, platform: 'win32' }), false);
});

test('XL-6 2つ目の起動の1行（決めたこと 14・AQ2212-9）: 守りを付け終える前に覚えるだけの所も含めて、2つ目の起動ごとに「リンクあり／なし」の1行。引数・場所・リンクの ID を書かない', S, async () => {
  const exe = `${WIN_DIR}\\NaTsu.exe`;
  const o = await run([
    steps([['second-instance', [exe, '--', `natsu://page/${LINK_ID}#t:s1-s2`]], ['second-instance', [exe]], ['second-instance', [exe, WIN_SCRIPT]], ['second-instance', [exe, '--', 'natsu://読めない']]]),
    argvFlag([]), `--second-early=${JSON.stringify([exe, '--', `natsu://page/${LINK_ID}`])}`,
  ], NO_MARK);
  assert.deepStrictEqual(o.engineLog.filter((l) => l.startsWith('2つ目の起動')), [SECOND(true), SECOND(true), SECOND(false), SECOND(false), SECOND(true)], o.engineLog.join('\n'));
  assert.deepStrictEqual(o.engineLog.filter((l) => /^起動: NaTsu/.test(l)), [START('引数なし')]);
  noSecrets(o, '2つ目の起動');
  // 2つ目の起動は窓を前に出す（今どおり）。守りは2つ目の起動の引数を見ない（鍵を取った後の NaTsu は終わらない）
  assert.ok(!o.stray);
  assert.deepStrictEqual(o.exitCalls, []);
});

test('XL-7 初めての PC（H2）: 空の userData で守りに当たる起動をすると engine.log だけが残り、その後の普通の起動は、何も無い userData からの初めての起動と同じに動く', S, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-xl7-'));
  try {
    const fresh = path.join(base, '初めて𠮷');
    const after = path.join(base, '守りの後𠮷');
    // 起動の DB の用意（初めての起動は「データベースを作った」）を待ってから、設定とエンジンの状態（オフラインの準備を選んだか）を聞く
    const firstSteps = steps([['sleep', 1500], ['ipc-raw', 'settings:get'], ['ipc-raw', 'engine:status']]);
    const a = await run([firstSteps, argvFlag([]), '--fresh', `--keep-user-data=${fresh}`], NO_MARK);
    const s = await run([steps(), argvFlag([WIN_SCRIPT]), '--fresh', `--keep-user-data=${after}`], NO_MARK);
    assert.strictEqual(s.stray, true);
    assert.deepStrictEqual(s.files, ['engine.log'], '守りに当たった起動が engine.log のほかを作った');
    const b = await run([firstSteps, argvFlag([]), '--fresh', `--keep-user-data=${after}`], NO_MARK);
    assert.deepStrictEqual(b.engineLog[0], STRAY('なし'));
    // 守りの1行のほかは、何も無い userData からの初めての起動と同じ記録・同じ設定と状態・同じファイル（場所と番号は起動ごとに違うので伏せる）
    const norm = (v) => JSON.parse(JSON.stringify(v).split(JSON.stringify(fresh).slice(1, -1)).join('<userData>').split(JSON.stringify(after).slice(1, -1)).join('<userData>')
      .replace(/番号 \d+/g, '番号 N').replace(/--port \d+/g, '--port N'));
    assert.deepStrictEqual(norm(b.engineLog.slice(1)).sort(), norm(a.engineLog).sort());
    assert.ok(a.engineLog.some((l) => l.includes('データベースを作った')) && a.engineLog.includes('起動: オフラインの準備 選んでいない'), a.engineLog.join('\n'));
    assert.deepStrictEqual(norm(b.ipc), norm(a.ipc));
    assert.deepStrictEqual([b.settingsText, b.files], [a.settingsText, a.files]);
    assert.ok(a.engineLog.includes(START('引数なし', '入')), a.engineLog.join('\n'));   // 0.22.3 SU-A で意図して変えた: 自動起動は既定でオン
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- Claude デスクトップの行（決めたこと 15・AQ2212-10「Claude も「登録し直す」にする」）
// 今の場所の印のある natsu でも、env の ELECTRON_RUN_AS_NODE が '1' でない（無い・'0'・空）登録は stale。起動のときの黙った書き直し（CD-4）と［登録し直す］で直る
const SERVER = path.join(ROOT, 'src', 'mcp', 'server.js');
// 0.22.2 字の点検（計画の「字の点検と持ち主の答え（2026-12-12）」M9）で意図して変えた: mcpStale の字を短く、［設定を開く］で（mcpGone と同じ形）
const STALE_NOTICE = 'Claude デスクトップへの登録が古くなっていて、Claude から議事録を読めません。［設定を開く］で［登録し直す］を押してください。';
const entryOf = (o) => ({ command: process.execPath, args: [SERVER], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: o.dataDir } });
const natsuOf = (cfg) => JSON.parse(String(cfg.text).replace(/^\uFEFF/, '')).mcpServers.natsu;
const ipcOf = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);

test('XL-9 Claude の行（決めたこと 15）: ELECTRON_RUN_AS_NODE が 1 でない印のある natsu は stale。前に登録した人は、Claude が動いていなければ起動のときに黙って直り、動いていれば直さない。登録の印の無い人には「登録が古い」の知らせ、［登録し直す］で置き換わる', S, async () => {
  for (const ne of ['missing', '0', 'empty']) {
    const o = await run([steps([['status']]), '--claude-config=others', `--mcp-node-env=${ne}`, '--mcp-gone', '--tasklist=stopped'], NO_MARK);
    // 書く前の控え（場面が置いた形）は ELECTRON_RUN_AS_NODE が 1 でない
    const bk = o.claudeConfigs.roaming.backups;
    assert.strictEqual(bk.length, 1, ne);
    assert.strictEqual(natsuOf({ text: o.claudeConfigs.roaming.backupTexts[bk[0]] }).env.ELECTRON_RUN_AS_NODE, { missing: undefined, 0: '0', empty: '' }[ne], ne);
    assert.deepStrictEqual(natsuOf(o.claudeConfigs.roaming), entryOf(o), `${ne}: 起動のときに直さなかった`);
    assert.deepStrictEqual(o.engineLog.filter((l) => l.startsWith('MCP')), ['MCP の登録: 直した（ファイル 1・控え 1）'], ne);
    assert.strictEqual(ipcOf(o, 'mcp:status')[0].desktop.state, 'same', ne);
  }
  const run2 = await run([steps([['status']]), '--claude-config=others', '--mcp-node-env=missing', '--mcp-gone', '--tasklist=running'], NO_MARK);
  assert.strictEqual(ipcOf(run2, 'mcp:status')[0].desktop.state, 'stale', 'Claude が動いている間に古い形を same と読んだ');
  assert.strictEqual(natsuOf(run2.claudeConfigs.roaming).env.ELECTRON_RUN_AS_NODE, undefined, 'Claude が動いている間に書いた');
  const un = await run([steps([['status'], ['register'], ['status']]), '--claude-config=others', '--mcp-node-env=0', '--tasklist=stopped'], NO_MARK);
  assert.deepStrictEqual(un.notices.filter((n) => n && typeof n === 'object' && n.text === STALE_NOTICE), [{ text: STALE_NOTICE, action: 'settings-summary' }]);
  assert.deepStrictEqual(ipcOf(un, 'mcp:status').map((s) => s.desktop.state), ['stale', 'same']);
  assert.strictEqual(ipcOf(un, 'mcp:register')[0].ok, true);
  assert.deepStrictEqual(natsuOf(un.claudeConfigs.roaming), entryOf(un));
});
