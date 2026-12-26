/*
 * stage223.startup.test.js — 0.22.3「起動と終了」をすべて既定でオンにする（計画 docs/plans/2026-12-22-startup-on.md）
 *  SU-A: 既定・今の人の1回だけの移し（印 startupOnMigrated）・書けないとき・知らせ
 *  SU-B: Windows への自動起動の登録（起動のときにも照らす。開発の起動と読めない設定では触らない。Windows の側の「切」を残す）
 *  SU-C: サインインで起きたときは窓を出さずにタスクトレイで待つ（最大化・知らせ・ログインの窓は初めて出したとき。起動し直しは引数を外す）
 *  SU-F: 起動したままでも更新を確かめる（0.22.6 から1時間に1回。test/stage226.update.test.js）
 * main の場面は偽の Electron の上（helpers/mainrun.js）。本物の Windows の登録と窓は実機で見る（計画の Review Focus）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const lib = require('../src/mainlib');
const { defaultSettings } = require('../src/settings');
const SC = require('./helpers/json-scenes');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const T = { timeout: 5000 };
const S = { timeout: sceneTimeout(60000) };
const run = (flags) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', ...(flags.some((f) => f.startsWith('--mcp-steps=')) ? ['--slow-load'] : []), ...flags], { env: { ...process.env }, maxBuffer: 1 << 24, timeout: 50000 }, (err, stdout, stderr) => {
    if (err) { reject(new Error(`mainrun ${flags.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
    resolve(JSON.parse(stdout.trim().split('\n').pop()));
  });
});
const steps = (s = []) => `--mcp-steps=${JSON.stringify([['load'], ...s])}`;
const add = (o) => `--settings-add=${JSON.stringify(o)}`;
const argv = (...a) => `--argv=${JSON.stringify(a)}`;
const scene = (name, ...f) => run([`--json-scene=${name}`, ...f]);
const KEYS = ['autoLaunch', 'stayInTray', 'soundFeedback'];
const three = (s) => KEYS.map((k) => s[k]);
const OLD = { autoLaunch: false, stayInTray: false, soundFeedback: false, startupOnMigrated: null };   // null は「キーを置かない」
const TEXT = 'この版から、［設定］→［一般］の「起動と終了」の3つをオンにしました。サインインすると自動で起動し、ウィンドウを閉じてもタスクトレイに残ります。終了は、タスクトレイのアイコンを右クリック →［終了］。設定でオフに戻せます。';
const told = (o) => o.notices.map((n) => (typeof n === 'string' ? n : n.text)).filter((n) => n.includes(TEXT)).length;
const LOGIN = { path: process.execPath, args: ['--autostart'] };

// ---------------------------------------------------------------- SU-A
test('SU-A1 既定: 「起動と終了」の3つはどれもオン', T, () => {
  assert.deepStrictEqual(three(defaultSettings(8)), [true, true, true]);
});

test('SU-A2 移しの表: 印の無い読めた設定だけ、オフのものをオンにして印と一緒に書く。無い・壊れた設定は印だけ、読めない設定は何もしない', T, () => {
  const off = { autoLaunch: false, stayInTray: false, soundFeedback: false, theme: 'dark' };
  const none = { patch: {}, mark: false, write: false };
  assert.deepStrictEqual(lib.startupOnOnce(off, 'ok'), { patch: { autoLaunch: true, stayInTray: true, soundFeedback: true }, mark: true, write: true });
  assert.deepStrictEqual(lib.startupOnOnce({ ...off, autoLaunch: true, soundFeedback: true }, 'ok'), { patch: { stayInTray: true }, mark: true, write: true });
  assert.deepStrictEqual(lib.startupOnOnce({ autoLaunch: true, stayInTray: true, soundFeedback: true }, 'ok'), { patch: {}, mark: true, write: true });
  assert.deepStrictEqual(lib.startupOnOnce({ ...off, startupOnMigrated: 1 }, 'ok'), none);
  assert.deepStrictEqual(lib.startupOnOnce({ ...off, startupOnMigrated: '1' }, 'ok').mark, true);
  for (const st of ['missing', 'broken']) assert.deepStrictEqual(lib.startupOnOnce(off, st), { patch: {}, mark: true, write: false }, st);
  assert.deepStrictEqual(lib.startupOnOnce(off, 'unreadable'), none);
  assert.deepStrictEqual(lib.startupOnOnce(null, 'ok'), none);
});

test('SU-A3 今の人: 初めての起動で3つともオンにして書き、知らせを1回出す。その後に自分でオフにすると、次の起動でもオフのまま・知らせも出ない', S, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-su-'));
  try {
    const keep = `--keep-user-data=${dir}`;
    const a = await run([keep, add(OLD), steps([['ipc-raw', 'settings:get'], ['save', { autoLaunch: false, stayInTray: false }]])]);
    assert.deepStrictEqual(three(a.ipc[0][1]), [true, true, true]);
    assert.strictEqual(told(a), 1, JSON.stringify(a.notices));
    const saved = JSON.parse(a.settingsText);
    assert.deepStrictEqual([...three(saved), saved.startupOnMigrated], [false, false, true, 1]);
    const b = await run([keep, add({}), steps([['ipc-raw', 'settings:get']])]);
    assert.deepStrictEqual(three(b.ipc[0][1]), [false, false, true], '自分でオフにしたものを、またオンにした');
    assert.strictEqual(told(b), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('SU-A4 知らせ: もう全部オンの人と、設定のファイルが無い人には出さない（全部オンの人にも印は書く）', S, async () => {
  const [on, fresh] = await Promise.all([
    run([add({ autoLaunch: true, stayInTray: true, soundFeedback: true, startupOnMigrated: null }), steps()]),
    run(['--fresh', steps([['ipc-raw', 'settings:get']])]),
  ]);
  assert.strictEqual(told(on), 0);
  assert.strictEqual(JSON.parse(on.settingsText).startupOnMigrated, 1);
  assert.strictEqual(told(fresh), 0);
  assert.deepStrictEqual(three(fresh.ipc[0][1]), [true, true, true]);
});

test('SU-A5 書けないとき: 前の値のまま動き、知らせも登録もしない。その後の書き出しの合図でもファイルは元のまま（次の起動でもう一度移す）', S, async () => {
  const o = await scene('startup-write-fail', '--packaged');
  assert.deepStrictEqual(three(o.got), [false, false, false]);
  assert.strictEqual(o.textAfterFlush, JSON.stringify(SC.OLD223, null, 2), '書けなかった移しを、後から黙って書いた');
  assert.strictEqual(told(o), 0);
  assert.deepStrictEqual(o.engineLog.filter((l) => l.includes('起動と終了')), ['設定: 「起動と終了」をオンに移した設定を書けませんでした（EBUSY）。次の起動でもう一度移します']);
});

test('SU-A6 起動で読めない設定: 読めない間は移さず・登録せず・書かず、読み直しで移して知らせ、登録する', S, async () => {
  const o = await scene('startup-unreadable', '--packaged');
  assert.strictEqual(o.textWhileUnreadable, JSON.stringify(SC.OLD223, null, 2));
  assert.strictEqual(o.loginWhileUnreadable, 0, '本当の設定を読めていないのに登録した');
  assert.deepStrictEqual(three(o.after), [true, true, true]);
  assert.strictEqual(JSON.parse(o.textAfterReload).startupOnMigrated, 1);
  assert.strictEqual(told(o), 1, JSON.stringify(o.notices));
  assert.deepStrictEqual(o.login, [{ ...LOGIN, openAtLogin: true, enabled: true }]);
});

// ---------------------------------------------------------------- SU-B
test('SU-B1 登録の表: 今の形があれば触らない・無ければ登録・古い形は書き直して Windows の側の「切」を残す・オンに変えたら「切」も外す・オフに変えたら消す', T, () => {
  const base = { packaged: true, readable: true, want: true, changed: false, current: false, items: [] };
  const item = (o = {}) => ({ name: 'local.natsu.app', scope: 'user', enabled: true, ...o });
  const p = (o) => lib.loginItemPlan({ ...base, appId: 'local.natsu.app', ...o });
  const on = (enabled) => ({ openAtLogin: true, enabled });
  assert.deepStrictEqual(p({}), on(true));
  assert.strictEqual(p({ current: true, items: [item()] }), null);
  assert.strictEqual(p({ current: true, items: [item({ enabled: false })] }), null);
  assert.deepStrictEqual(p({ items: [item()] }), on(true));
  assert.deepStrictEqual(p({ items: [item({ enabled: false })] }), on(false));
  // 名前の違う登録・PC 全体の登録は、NaTsu の古い形と見ない
  assert.deepStrictEqual(p({ items: [item({ enabled: false, name: 'other' }), item({ enabled: false, scope: 'machine' })] }), on(true));
  assert.deepStrictEqual(p({ changed: true, current: true, items: [item({ enabled: false })] }), on(true));
  assert.deepStrictEqual(p({ want: false, changed: true }), { openAtLogin: false });
  assert.strictEqual(p({ want: false, items: [item()] }), null);
  for (const o of [{ packaged: false }, { readable: false }]) for (const changed of [true, false]) for (const want of [true, false]) assert.strictEqual(p({ ...o, changed, want }), null, JSON.stringify([o, changed, want]));
  assert.deepStrictEqual(p({ items: undefined }), on(true));
});

test('SU-B2 起動のとき: 新しい PC と移した人は登録する。開発の起動では触らない。今の形があれば書かない。記録は1行（場所を書かない）', S, async () => {
  const [fresh, moved, dev, same] = await Promise.all([
    run(['--fresh', '--packaged', steps()]),
    run(['--packaged', add(OLD), '--login-item={"args":[],"enabled":false}', steps()]),
    run(['--fresh', steps([['save', { autoLaunch: false }]])]),
    run(['--packaged', add({ autoLaunch: true }), '--login-item={"args":["--autostart"],"enabled":false}', steps()]),
  ]);
  const want = [{ ...LOGIN, openAtLogin: true, enabled: true }];
  assert.deepStrictEqual(fresh.loginCalls, want);
  assert.deepStrictEqual(moved.loginCalls, want, '移した直後は Windows の側の「切」も外す');
  assert.deepStrictEqual(dev.loginCalls, []);
  assert.deepStrictEqual(same.loginCalls, []);
  const line = (o) => o.engineLog.filter((l) => l.startsWith('自動起動の登録'));
  assert.deepStrictEqual(line(fresh), ['自動起動の登録: 登録した']);
  assert.deepStrictEqual(line(same), []);
});

test('SU-B3 前からオンの人の古い登録は引数を付けて書き直し、Windows の側の「切」は残す。書けなければ1行書いて続ける', S, async () => {
  const [old, refuse] = await Promise.all([
    run(['--packaged', add({ autoLaunch: true }), '--login-item={"args":[],"enabled":false}', steps()]),
    run(['--packaged', add({ autoLaunch: true }), '--login-item=refuse', steps()]),
  ]);
  assert.deepStrictEqual(old.loginCalls, [{ ...LOGIN, openAtLogin: true, enabled: false }]);
  assert.deepStrictEqual(refuse.engineLog.filter((l) => l.startsWith('自動起動の登録')), ['自動起動の登録: 登録できなかった']);
});

test('SU-B4 設定の画面: オフにすると登録を消し、オンにすると登録する。ほかの保存では触らない', S, async () => {
  const o = await run(['--packaged', add({ autoLaunch: true }), '--login-item={"args":["--autostart"]}',
    steps([['save', { theme: 'dark' }], ['save', { autoLaunch: false }], ['save', { autoLaunch: true }]])]);
  assert.deepStrictEqual(o.loginCalls, [{ ...LOGIN, openAtLogin: false }, { ...LOGIN, openAtLogin: true, enabled: true }]);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.strictEqual(main.split('app.setLoginItemSettings(').length - 1, 1, '登録を書く所が1か所でない');
});

// ---------------------------------------------------------------- SU-C
test('SU-C1 引数の見分け: --autostart は -- より前だけ。起動の形は login。起動し直しは --autostart だけを外す', T, () => {
  const exe = 'C:\\P\\NaTsu.exe';
  assert.strictEqual(lib.isAutostart([exe, '--autostart']), true);
  for (const a of [[exe], [exe, '--', '--autostart'], ['--autostart'], [exe, '--autostart=1'], null]) assert.strictEqual(lib.isAutostart(a), false, JSON.stringify(a));
  assert.strictEqual(lib.launchShape({ argv: [exe, '--autostart'] }), 'login');
  assert.strictEqual(lib.launchShape({ argv: [exe, '--autostart', '--x'] }), 'other');
  assert.strictEqual(lib.launchShape({ argv: [exe, '--autostart', '--', 'natsu://page/p1'] }), 'link');
  assert.deepStrictEqual(lib.relaunchArgs([exe, '--autostart']), []);
  assert.deepStrictEqual(lib.relaunchArgs(['e', '.', '--x', '--autostart', '--', '--autostart']), ['.', '--x', '--', '--autostart']);
});

test('SU-C2 サインインで起きて「タスクトレイに残す」がオン: 窓は隠れたまま。［ノートを開く］で初めて出て、取っておいた知らせも出る。記録の形は「サインイン」', S, async () => {
  const o = await run([argv('--autostart'), add(OLD), steps([['resize-main'], ['win', 'a'], ['tray', 'ノートを開く'], ['win', 'b'], ['tray', 'ノートを開く'], ['win', 'c']])]);
  assert.strictEqual(o.snaps.a.show, false);
  assert.strictEqual(o.snaps.a.visible, false);
  assert.deepStrictEqual(o.snaps.a.notices, [], '見えない窓に知らせを出して捨てた');
  assert.strictEqual(o.snaps.a.winState, null, '隠れた窓の大きさを覚えた');
  assert.deepStrictEqual([o.snaps.b.visible, o.snaps.b.maximizeCalls], [true, 0]);
  assert.strictEqual(told({ notices: o.snaps.b.notices }), 1, JSON.stringify(o.snaps.b.notices));
  assert.strictEqual(told({ notices: o.snaps.c.notices }), 1, '同じ知らせをもう一度出した');
  assert.ok(o.engineLog.some((l) => /^起動: NaTsu .+・サインイン（サインイン時の自動起動: 入）$/.test(l)), o.engineLog.join('\n'));
});

test('SU-C3 窓を出す起動: 引数なし・「タスクトレイに残す」がオフ・リンクで起きたとき', S, async () => {
  const outs = await Promise.all([
    run([argv(), add({ stayInTray: true }), steps([['win', 'a']])]),
    run([argv('--autostart'), add({ stayInTray: false }), steps([['win', 'a']])]),
    run([argv('--autostart', '--', 'natsu://page/p1'), add({ stayInTray: true }), steps([['win', 'a']])]),
  ]);
  for (const o of outs) assert.strictEqual(o.snaps.a.visible, true);
});

test('SU-C4 隠れている間に来た知らせは1つにまとめて出す（字は全部残り、ボタンも付く。同じ字は重ねない）', T, () => {
  assert.strictEqual(lib.mergeNotices([]), null);
  assert.strictEqual(lib.mergeNotices(['あ']), 'あ');
  assert.strictEqual(lib.mergeNotices(['あ', 'い', 'あ']), 'あ　い');
  assert.deepStrictEqual(lib.mergeNotices(['あ', { text: 'い', action: 'account' }, 'う', { text: 'え', action: 'settings-summary' }]), { text: 'あ　い　う　え', action: 'settings-summary' });
});

test('SU-C5 起動で読めなかった設定の「タスクトレイに残す」がオフと分かったら、隠していた窓を出す', S, async () => {
  const o = await scene('startup-quiet-late', '--packaged', argv('--autostart'));
  assert.deepStrictEqual([o.visibleBefore, o.visibleAfter], [false, true]);
  assert.deepStrictEqual(o.login, [], 'オフの人の登録に触った');
});

test('SU-C6 最大化とログインの窓: 隠れている間は最大化もログインの窓も出さず、初めて出したときに出す', S, async () => {
  const o = await scene('startup-quiet-max', argv('--autostart'));
  assert.deepStrictEqual(o.before, { visible: false, maximizeCalls: [], wins: 2 });
  assert.deepStrictEqual(o.after.calls.filter((c) => c === 'maximize' || c === 'show'), ['maximize']);
  assert.strictEqual(o.after.visible, true);
});

test('SU-C7 更新の後の起動し直しは --autostart を外して起こす', S, async () => {
  const o = await run(['--restart-during=idle', argv('--autostart', '--x')]);
  assert.strictEqual(o.relaunches, 1);
  assert.deepStrictEqual(o.relaunchOpts, [{ args: ['--x'] }]);
});

test('SU-C8 「タスクトレイに残す」がオンなら ✕ は隠すだけ', S, async () => {
  const o = await run(['--fresh', steps([['close-main']])]);
  assert.deepStrictEqual(o.closes, [{ prevented: 1, asked: [] }]);
});

test('SU-C9 ログインの窓（起動のとき）は、隠れている間は出さず、初めて出したときに1回だけ聞く', S, async () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const fn = main.slice(main.indexOf('function askLogin('), main.indexOf('const hostKind'));
  assert.match(fn, /if \(moment === 'boot' && winHeld\) \{ bootAskHeld = true; return; \}/);
  assert.match(main, /if \(bootAskHeld\) \{ bootAskHeld = false; askLogin\('boot'\); \}/);
});

// ---------------------------------------------------------------- SU-F
test('SU-F1 更新を確かめる時: 前の確かめから1日（失敗なら1時間）。一度も確かめていなければすぐ', T, () => {
  const H = 3600 * 1000;
  assert.strictEqual(lib.updateCheckDue(null, 5), true);
  assert.strictEqual(lib.updateCheckDue({ at: 0, kind: 'latest' }, 24 * H - 1), false);
  assert.strictEqual(lib.updateCheckDue({ at: 0, kind: 'newer' }, 24 * H), true);
  assert.strictEqual(lib.updateCheckDue({ at: 0, kind: 'failed' }, H - 1), false);
  assert.strictEqual(lib.updateCheckDue({ at: 0, kind: 'failed' }, H), true);
  assert.strictEqual(lib.updateCheckDue({ at: 9 * H, kind: 'latest' }, 0), true, '時計が戻ったら確かめる');
});

// 0.22.6 UN-A（計画 docs/plans/2026-12-26-update-notice.md）で意図して変えた: 1日たつまで待たず、1時間ごとの見回りのたびに軽い確かめをする
test('SU-F2 起動したまま: 見回りのたびに軽く確かめ、新しい版は同じ起動の中で1回だけ知らせる。会議中は飛ばす', S, async () => {
  const o = await run(['--update-scene=tick', steps([
    ['update-next', '9.0.1'], ['update-tick'], ['update-tick'], ['update-next', '9.0.2'], ['update-tick'],
    ['ipc-raw', 'meeting:toggle'], ['update-next', '9.0.3'], ['update-tick'],
  ])]);
  assert.strictEqual(o.updateTickN, 1);
  assert.strictEqual(o.updatePeeks, 3, '会議中に確かめた');
  assert.strictEqual(o.updateChecks, 2, '知らせた版で、もう一度 API を呼んだ');
  assert.deepStrictEqual(o.updateSent, ['9.0.1', '9.0.2']);
});
