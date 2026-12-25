/*
 * hc-main.test.js — ハラスメントチェックを main につないだ所（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 7〜9）
 * 偽の Electron の上で main.js を本当に動かして見る（helpers/mainrun.js の --argv=["--hc-trial"]）。Claude は偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const T = { timeout: sceneTimeout(60000) };
const ON = { hcOn: true, hcTold: true };   // 説明が済んだ人（計画 docs/plans/2026-12-24-hc-default-on.md）
const OFF = { hcOn: false, hcTold: true };
const run = (steps, { trial = true, set = ON, env = {}, more = [], claude = 'ok' } = {}) => new Promise((resolve, reject) => {
  const args = [RUN, 'text', `--mic-feed=${JSON.stringify(steps)}`, `--settings-add=${JSON.stringify(set)}`, `--claude=${claude}`, ...(trial ? ['--argv=["--hc-trial"]'] : []), ...more];
  execScene(process.execPath, args, { env: { ...process.env, ...env }, maxBuffer: 1 << 26, timeout: 50000 }, (err, out, errText) => {
    if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${errText}`)); return; }
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
});
const asked = (o) => o.hc.claude.filter((c) => c.kind === 'hc');
const quiet = (o) => assert.ok(!o.engineLog.some((l) => /ハラス|hc:|hc\.|\/hc|checking/i.test(l.replace(/natsu-hc-\w+/g, ''))), o.engineLog.join('\n'));
const home = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hcm-')), 'natsu-hc-trial');

test('オフの時・使えない版では、置き場も、DB への問いも、判定の頼みも無い', T, async () => {
  const steps = [['wait-settled'], ['start'], ['seg', 2], ['ipc-from', 'main', 'hc:mark'], ['stop'], ['wait-pages', 1], ['hc-tick'], ['sleep', 300], ['hc-tick']];
  const all = await Promise.all([
    run(steps, { set: OFF }),                                                   // 試し版でオフ
    run(steps, { trial: false }),                                               // ふだんの起動。設定にオンと書いてあっても
    run(steps, { trial: false, more: ['--packaged', '--argv=["--hc-trial"]'] }),   // 配った版に引数を付けても
  ]);
  for (const o of all) {
    assert.strictEqual(o.hc.root, null);
    assert.ok(!o.dbCmds.includes('page.lines'));
    assert.deepStrictEqual(asked(o), []);
    assert.deepStrictEqual(o.ipc.find(([ch]) => ch === 'hc:mark')[1], { ok: false, code: 'off' });
    assert.strictEqual(o.pageSegs.length, 1);
  }
  assert.deepStrictEqual(all.map((o) => Object.keys(o.hc.setPaths).sort()), [['sessionData', 'userData'], [], []]);
  assert.strictEqual(path.basename(all[0].hc.localAppData), 'local');
  assert.strictEqual(path.dirname(all[0].hc.localAppData), all[0].hc.setPaths.userData);
});

test('区間ごとに控えができ、会議の後に判定し、候補の前後のほかは消える。engine.log には何も出ない', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['seg', 2], ['seg', 3], ['hc-wait', 'segs', 2], ['hc-files'], ['stop'], ['wait-pages', 1], ['sleep', 500], ['hc-tick'], ['hc-tick']]);
  assert.deepStrictEqual(o.hcFiles[0].map((m) => m.segs), [2]);
  assert.strictEqual(asked(o).length, 1);
  assert.deepStrictEqual(o.hc.files.map((m) => m.names), [['meta.hc']]);       // 候補なし。音声は消え、平文の印も無い
  assert.ok(o.hc.log.some((l) => /判定 done・候補 0/.test(l)), o.hc.log.join('\n'));
  quiet(o);
});

test('録音中と要約を待つ間は判定しない。オフラインモードの会議は判定せず、終われば何も残らない', T, async () => {
  const o = await run([['wait-settled'], ['ipc', 'meeting:start', { pcOnly: true }], ['seg', 2], ['hc-wait', 'segs', 1], ['hc-tick'], ['stop'], ['wait-pages', 1], ['hc-wait', 'meetings', 0], ['hc-tick']]);
  assert.deepStrictEqual([asked(o), o.hc.files, o.hcTimeout], [[], [], undefined]);
});

test('途中でオフラインモードにした会議は、それまでの音声が残り、判定しない', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['raw-seg', 2], ['hc-wait', 'segs', 1], ['sleep', 1200], ['ipc', 'meeting:set-local-only', true], ['stop'], ['wait-pages', 1], ['sleep', 300], ['hc-tick']]);
  assert.deepStrictEqual([asked(o), o.hc.files.map((m) => m.segs)], [[], [1]]);
});

test('控えを書けなくても、録音と文字起こしは続き、1回だけ知らせる', T, async () => {
  const dir = home(); fs.mkdirSync(path.join(dir, 'data'), { recursive: true }); fs.writeFileSync(path.join(dir, 'data', 'hc'), 'x');
  const o = await run([['wait-settled'], ['start'], ['seg', 2], ['seg', 2], ['stop'], ['wait-pages', 1]], { more: [`--keep-user-data=${dir}`] });
  assert.strictEqual(o.pageSegs[0].length, 2);
  assert.strictEqual(o.notices.filter((n) => String(n.text || n).includes('音声を残せなかった所があります')).length, 1);
  quiet(o);
});

test('破棄: 残した所が無ければ聞かずに全部消え、あれば画面でもトレイでも1回聞く。やめれば録音は続く', T, async () => {
  const begin = [['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1]];
  const [none, keep, wipe] = await Promise.all([
    run([...begin, ['discard'], ['hc-wait', 'meetings', 0]]),
    run([...begin, ['ipc-from', 'main', 'hc:mark'], ['dialog-answer', 2], ['discard'], ['snap', 'still'], ['dialog-answer', 0], ['discard'], ['sleep', 300], ['hc-tick']]),
    run([...begin, ['ipc-from', 'main', 'hc:mark'], ['dialog-answer', 1], ['tray-discard'], ['hc-wait', 'meetings', 0]]),
  ]);
  assert.deepStrictEqual([none.dialogs, none.hc.files, none.active], [[], [], false]);
  assert.strictEqual(keep.snaps.still.active, true);
  assert.deepStrictEqual([keep.dialogs.length, keep.active, keep.hc.files.map((m) => m.segs), asked(keep)], [2, false, [1], []]);
  assert.ok(!keep.dialogs.some((d) => /ハラス|候補|チェック/.test(d.message + d.detail)));   // 画面の共有で見える
  assert.deepStrictEqual([wipe.dialogs.length, wipe.active, wipe.hc.files], [1, false, []]);
});

test('破棄の途中で落ちた会議は、次の起動で消える', T, async () => {
  const dir = home();
  const one = await run([['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1]], { more: [`--keep-user-data=${dir}`] });
  const pageId = one.status.pageId || JSON.parse(fs.readFileSync(path.join(dir, 'data', 'draft.json'), 'utf8')).pageId;
  assert.strictEqual(one.hc.files.length, 1);
  fs.writeFileSync(path.join(dir, 'data', 'purge-pending.json'), JSON.stringify({ pageIds: [pageId] }));
  const two = await run([['wait-settled'], ['hc-wait', 'meetings', 0]], { set: {}, more: [`--keep-user-data=${dir}`] });   // 今はオフでも
  assert.deepStrictEqual([two.hc.files, JSON.parse(fs.readFileSync(path.join(dir, 'data', 'purge-pending.json'), 'utf8')).pageIds], [[], []]);
});

test('録音中に落ちた会議は、次の起動で議事録が戻った後に判定する', T, async () => {
  const dir = home();
  await run([['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1]], { more: [`--keep-user-data=${dir}`] });
  const o = await run([['wait-settled'], ['wait-pages', 1], ['sleep', 800], ['hc-tick'], ['hc-tick']], { more: [`--keep-user-data=${dir}`] });
  assert.strictEqual(asked(o).length, 1);
  assert.deepStrictEqual(o.hc.files.map((m) => m.names), [['meta.hc']]);
});

test('前の会議を破棄した直後に遅れて届いた区間は、次の会議の控えに入らない', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['seg', 2], ['discard'], ['start'], ['raw-seg', 30], ['sleep', 1500], ['raw-seg', 1], ['hc-wait', 'segs', 1], ['sleep', 200]]);
  assert.deepStrictEqual(o.hc.files.map((m) => m.segs), [1]);
});

test('判定の間は、更新の再起動を待たせる。断った訳は engine.log に書かない', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1], ['stop'], ['wait-pages', 1], ['sleep', 600], ['ipc-later-hc'], ['ipc', 'app:restart'], ['sleep', 1500], ['hc-tick']], { env: { FAKE_CLAUDE_HC_DELAY: '1200' } });
  const r = o.ipc.find(([ch]) => ch === 'app:restart')[1];
  assert.deepStrictEqual([r.ok, r.code], [false, 'checking']);
  assert.ok(!/ハラス|判定/.test(r.error), r.error);
  quiet(o);
});

test('page.lines は main だけが読み、ゴミ箱の議事録の区間も渡す', () => {
  const { tmpData } = require('./helpers/dbtmp');
  const core = require('../src/db/core');
  const d = tmpData({ pages: 1 });
  try {
    const call = (cmd, args, role = 'main') => core.call(d.db, { role, cmd, args, tx: cmd === 'page.delete' ? 'a:t-000001' : undefined }, { now: () => new Date(), labels: {} });
    const lines = () => call('page.lines', { id: d.ids[0] }).result;
    assert.strictEqual(call('page.lines', { id: d.ids[0] }, 'app').code, 'forbidden');
    const live = lines();
    assert.strictEqual(live.state, 'live'); assert.ok(live.title && live.segments.length > 0 && live.segments[0].text);
    assert.strictEqual(call('page.delete', { id: d.ids[0] }, 'app').ok, true);
    assert.deepStrictEqual(lines(), { ...live, state: 'trash' });
    assert.deepStrictEqual(call('page.lines', { id: 'pnone0000001' }).result, { state: 'none', title: '', segments: [] });
  } finally { d.done(); }
});

// ---------------------------------------------------------------- タスク 9〜12: 設定・録音中の道・結果・知らせ
const FOUND = { FAKE_CLAUDE_HC: '{"items":[{"n":1,"code":"P2"}]}' };
const main = (ch, ...a) => ['ipc-from', 'main', ch, ...a];
const got = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const MEETING = [['start'], ['seg', 2], ['hc-wait', 'segs', 1], ['stop'], ['wait-pages', 1], ['sleep', 600], ['hc-tick'], ['hc-tick']];

test('オンにできるのは hc:set-on だけ。設定の保存・録音バー・使えない版からはならない。オンにすると次の会議から残る', T, async () => {
  const [on, bar, shut] = await Promise.all([
    run([['wait-settled'], ['save', { hcOn: true, hcTold: true }], main('hc:status'), main('hc:set-on', true), main('hc:status'), ...MEETING, main('hc:list')], { set: OFF }),
    run([['wait-settled'], ['ipc-from', 'overlay', 'hc:set-on', true], ['ipc-from', 'overlay', 'hc:list'], main('hc:status')], { set: {} }),
    run([['wait-settled'], main('hc:set-on', true), main('hc:status')], { set: {}, trial: false }),   // 既定のまま
  ]);
  assert.deepStrictEqual(got(on, 'hc:status').map((s) => [s.show, s.on]), [[true, false], [true, true]]);
  assert.deepStrictEqual(got(on, 'hc:set-on'), [{ ok: true, warn: '' }]);
  assert.strictEqual(JSON.parse(on.settingsText).hcOn, true);
  assert.deepStrictEqual(got(on, 'hc:list')[0].rows.map((r) => [r.state, Boolean(r.title)]), [['done', true]]);
  quiet(on);
  assert.deepStrictEqual([got(bar, 'hc:set-on')[0].ok, got(bar, 'hc:list')[0].ok, got(bar, 'hc:status')[0].on, bar.hc.root], [false, false, false, null]);
  assert.deepStrictEqual([got(shut, 'hc:set-on')[0].ok, got(shut, 'hc:status')[0], shut.hc.root], [false, { show: false, allowed: false, on: false, tell: false, full: false, aiNote: '', wait: false, pages: [] }, null]);
});

test('オンにする時、Claude にログインしていなければその場で知らせる', T, async () => {
  const o = await run([['wait-settled'], main('hc:set-on', true)], { set: {}, env: { FAKE_CLAUDE_AUTH: 'none' } });
  const [r] = got(o, 'hc:set-on');
  assert.strictEqual(r.ok, true);
  assert.match(r.warn, /ログイン.*残り続けます/);
});

test('録音中にオフにすると、その場で残すのをやめ、近道のキーも外れる。取った音声は残る', T, async () => {
  const o = await run([['wait-settled'], ['hc-key'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1], ['hc-key'], ['snap', 'mid'], main('hc:set-on', false), ['hc-key'], ['seg', 2], ['stop'], ['wait-pages', 1], ['sleep', 300], ['hc-tick'], ['hc-key'], main('hc:list')]);
  assert.deepStrictEqual(o.hcKeys, [false, true, false, false]);
  assert.ok(o.notices.includes('今の所を残しました。'));
  assert.deepStrictEqual([o.hc.files.map((m) => m.segs), asked(o)], [[1], []]);
  assert.match(got(o, 'hc:list')[0].rows[0].line, /オフにしたので、調べていません/);
});

test('［この会議の音声は残さない］: いつも1回聞き、残さず、判定せず、録音は続く。やめれば何も変わらない', T, async () => {
  const begin = [['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1]];
  const rest = [['ipc', 'meeting:status'], ['hc-key'], ['seg', 2], ['stop'], ['wait-pages', 1], ['sleep', 400], ['hc-tick'], ['hc-tick']];
  const [out, stay, keep] = await Promise.all([
    run([...begin, ['dialog-answer', 0], main('hc:opt-out'), ...rest]),
    run([...begin, ['dialog-answer', 1], main('hc:opt-out'), ...rest]),
    run([...begin, main('hc:mark'), ['dialog-answer', 0], main('hc:opt-out'), ...rest]),
  ]);
  assert.deepStrictEqual([out, stay, keep].map((o) => [got(o, 'meeting:status')[0].keep, asked(o).length, o.pageSegs[0].length]),
    [[{ n: 0, out: true }, 0, 2], [{ n: 0, out: false }, 1, 2], [{ n: 0, out: true }, 0, 2]]);
  assert.deepStrictEqual([out.hc.files, out.hcKeys, keep.hc.files.map((m) => m.segs)], [[], [false], [1]]);
  for (const o of [out, stay, keep]) assert.ok(o.dialogs.length === 1 && !/ハラス|候補|チェック/.test(o.dialogs[0].message + o.dialogs[0].detail));
});

test('聞いている間に会議が終わっても、答えのとおりに消える。破棄はもうできないと知らせる', T, async () => {
  const begin = [['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1]];
  const over = [['stop'], ['wait-pages', 1], ['sleep', 400]];
  const [out, wipe] = await Promise.all([
    run([...begin, ['dialog-answer', 'hold'], ['ipc-held', 'hc:opt-out'], ...over, ['dialog-free', 0], ['hc-wait', 'meetings', 0], ['hc-tick']]),
    run([...begin, main('hc:mark'), ['dialog-answer', 'hold'], ['ipc-held', 'meeting:discard'], ...over, ['dialog-free', 1], ['sleep', 200]]),
  ]);
  assert.deepStrictEqual([got(out, 'hc:opt-out'), out.hc.files, asked(out)], [[{ ok: true }], [], []]);
  assert.deepStrictEqual([got(wipe, 'meeting:discard')[0].ok, wipe.pageSegs.length], [false, 1]);
  assert.ok(wipe.notices.some((n) => String(n).includes('議事録になりました')), JSON.stringify(wipe.notices));
});

test('録音を止めた後は、近道のキーも［今の所を残す］も効かない', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['raw-seg', 2], ['hc-wait', 'segs', 1], ['hc-key'], ['ipc', 'meeting:toggle'], ['hc-key'], main('hc:mark')]);
  assert.deepStrictEqual([o.hcKeys, got(o, 'hc:mark')[0].ok], [[true, false], false]);
});

test('発言もメモも無いまま落ちた会議の音声は、次の起動で消えない', T, async () => {
  const dir = home(); const more = [`--keep-user-data=${dir}`]; const file = path.join(dir, 'data', 'draft.json');
  await run([['wait-settled'], ['start'], ['seg', 2], ['hc-wait', 'segs', 1], main('hc:mark')], { more });
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), segments: [] }));
  const o = await run([['wait-settled'], ['sleep', 600], ['hc-tick'], ['hc-tick'], main('hc:list')], { more });
  assert.deepStrictEqual([o.hc.files.map((m) => m.segs), o.pageSegs.length, got(o, 'hc:list')[0].rows[0].marks.length], [[1], 0, 1]);
});

test('使っていない会議の状態には、この機能の欄が無い', T, async () => {
  const o = await run([['wait-settled'], ['start'], ['ipc', 'meeting:status'], ['hc-key']], { trial: false });
  assert.ok(!('keep' in got(o, 'meeting:status')[0]));
  assert.deepStrictEqual(o.hcKeys, [false]);
});

test('候補が出たら、機能の名前も件数も無い知らせを1回。押すと設定のその画面。ほかの所には、候補も、使っていることも出ない', T, async () => {
  const o = await run([['wait-settled'], ...MEETING, ['hc-tick'], ['click-notice', 0], main('hc:list'), ['ipc', 'meeting:status'], ['ipc', 'app:copy-diag'], ['ipc', 'settings:get']], { env: FOUND });
  assert.deepStrictEqual(o.notifications.map((n) => n.body), ['確かめていない項目があります。']);
  assert.ok(!/ハラス|チェック|\d/.test(o.notifications[0].body + o.notifications[0].title));
  assert.ok(o.mainSentAll.some(([ch, p]) => ch === 'app:open-settings' && p.sec === 'hc'));
  const row = got(o, 'hc:list')[0].rows[0];
  assert.strictEqual(row.marks.length, 1);
  quiet(o);
  // 議事録・下書き・DB・画面の覚え書き。置き場と設定のオンの印（hcOn）のほかには、何も無い
  assert.ok(!JSON.stringify(o.pageSegs).includes(row.marks[0].kind));
});

test('平文で置くファイル（議事録の DB・設定・記録・控え）に、候補の印も種類も無い', T, async () => {
  const dir = home();
  await run([['wait-settled'], ...MEETING, ['hc-tick']], { env: FOUND, more: [`--keep-user-data=${dir}`] });
  const all = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
  assert.ok(all.some((f) => f.endsWith('natsu.db')) && all.some((f) => f.endsWith('meta.hc')), all.join('\n'));
  for (const f of all.filter((x) => !x.endsWith('hc.log'))) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/ハラスメント|かもしれません|"code":"P2"|判定 done/.test(t), path.relative(dir, f));
    if (!f.endsWith('settings.json')) assert.ok(!/hcOn|hcTold/.test(t), path.relative(dir, f));
  }
});

test('この機能の口は、Claude・ChatGPT が読む道とバグの報告の材料のどこからも呼ばれない', () => {
  const src = path.join(__dirname, '..', 'src');
  const files = fs.readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !f.startsWith('hc') && !['main.js', 'preload.js', 'settings.js'].includes(f));
  assert.ok(files.length > 40);
  for (const f of files) {
    const t = fs.readFileSync(path.join(src, f), 'utf8');
    assert.ok(!/hc\/(desk|flow|store|host)|data\/hc|hcOn|page\.lines/.test(t) || (f === path.join('db', 'commands.js') && !/hcOn|data\/hc/.test(t)), f);
  }
});

// ---------------------------------------------------------------- 初めからオン（計画 docs/plans/2026-12-24-hc-default-on.md）
test('初めの設定はオン。説明が済むまでは、置き場も問いも判定も無く、設定を保存しても変わらない', T, async () => {
  const st = main('hc:status');
  const [fresh, forged, off] = await Promise.all([
    run([['wait-settled'], st, ['wait-login', 1], ['login-close'], st, ['save', { hcOn: false, hcTold: true, soundFeedback: false }], st, ...MEETING.filter(([k]) => k !== 'hc-wait')], { set: {} }),
    run([['wait-settled'], ['wait-login', 1], ['login-close'], st], { set: { hcOn: true, hcTold: 'false' } }),       // 手で書いた字を、真と読まない
    run([['wait-settled'], ['wait-login', 1], ['login-close'], st], { set: { hcOn: false } }),                       // 先にオフにした人には出さない
  ]);
  assert.deepStrictEqual(got(fresh, 'hc:status').map((s) => [s.on, s.tell, s.full]), [[false, false, false], [false, true, false], [false, true, false]]);   // ログインの窓が先
  const saved = JSON.parse(fresh.settingsText);
  assert.deepStrictEqual([saved.hcOn, saved.hcTold, saved.soundFeedback], [true, false, false]);
  assert.deepStrictEqual([fresh.hc.root, asked(fresh), fresh.pageSegs.length, fresh.dbCmds.includes('page.lines')], [null, [], 1, false]);
  assert.deepStrictEqual([forged, off].map((o) => got(o, 'hc:status').map((s) => [s.on, s.tell])), [[[false, true]], [[false, false]]]);
});

test('説明が済むと次の会議から働き、［使わない］と答えると二度と聞かない。会議の途中で済ませても、その会議は残さない', T, async () => {
  const st = main('hc:status');
  const [yes, no, mid] = await Promise.all([
    run([['wait-settled'], main('hc:set-on', true), st, ...MEETING], { set: {} }),
    run([['wait-settled'], main('hc:set-on', false), st], { set: {} }),
    run([['wait-settled'], ['start'], ['seg', 2], main('hc:set-on', true), ['seg', 2], ['stop'], ['wait-pages', 1], ['sleep', 300], ['hc-tick']], { set: {} }),
  ]);
  assert.deepStrictEqual(got(yes, 'hc:status').map((s) => [s.on, s.tell, s.full]), [[true, false, true]]);
  assert.strictEqual(asked(yes).length, 1);
  assert.deepStrictEqual(got(no, 'hc:status').map((s) => [s.on, s.tell]), [[false, false]]);
  assert.deepStrictEqual([JSON.parse(no.settingsText).hcOn, JSON.parse(no.settingsText).hcTold, no.hc.root], [false, true, null]);
  assert.deepStrictEqual([mid.hc.files, asked(mid)], [[], []]);
});

test('説明を出してよいのは、窓が前にあって、録音も始める途中も無い時だけ', T, async () => {
  const st = main('hc:status');
  const [rec, prep, back] = await Promise.all([
    run([['wait-settled'], ['wait-login', 1], ['login-close'], ['start'], ['seg', 2], st], { set: {} }),
    run([['wait-settled'], ['wait-login', 1], ['login-close'], main('meeting:prepare'), st], { set: {} }),
    run([['wait-settled'], ['wait-login', 1], ['login-close'], st], { set: {}, more: ['--main-unfocused'] }),
  ]);
  for (const o of [rec, prep, back]) assert.deepStrictEqual(got(o, 'hc:status').map((s) => s.tell), [false]);
});

test('会議アプリの通話中は説明を出さず、終われば出せる。見張りの読みが止まっても、出せないままにしない。録音の後は画面に聞き直させる', T, async () => {
  const st = main('hc:status');
  const o = await run([['wait-settled'], ['wait-login', 1], ['login-close'], ['line', 'mic teams:1'], st, ['line', 'mic -'], st, ['line', 'mic teams:2'], ['clock', 11000], st], { set: { meetingDetectMute: ['teams'] } });
  assert.deepStrictEqual(got(o, 'hc:status').map((s) => s.tell), [false, true, true]);
  assert.ok(o.mainSentAll.filter(([ch]) => ch === 'hc:changed').length >= 1);
  const told = await run([['wait-settled'], ['start'], ['seg', 2], ['stop'], ['wait-pages', 1]], { set: OFF });
  assert.strictEqual(told.mainSentAll.filter(([ch]) => ch === 'hc:changed').length, 0);       // 待っていない人には送らない
});

// 配った版（計画 docs/plans/2026-12-25-hc-inhouse.md）。中継は本物のコード（relay/）、Access は偽物
const SOLD = { trial: false, more: ['--packaged', '--relay=text'] };
const MEET = [['wait-settled'], ['sleep', 1500], ['start'], ['seg', 2], ['ipc-from', 'main', 'hc:mark'], main('hc:status'), ['ipc', 'account:logout'], ['seg', 3], ['stop'], ['wait-pages', 1], ['hc-tick'], main('hc:status')];
const st = (o) => o.ipc.filter(([ch]) => ch === 'hc:status').map(([, r]) => [r.show, r.allowed]);

test('配った版: 中継が入なら使え、途中でログアウトしても、その会議は残る。切・前の中継では、何も作らない', T, async () => {
  const relayEnv = (v) => ({ ...SOLD, more: [...SOLD.more, `--relay-env=${JSON.stringify(v)}`] });
  const [on, off, src] = await Promise.all([
    run(MEET, relayEnv({ HC_ENABLED: '1' })), run(MEET, relayEnv({})),
    run(MEET, { trial: false, more: ['--relay=text', '--relay-env={"HC_ENABLED":"1"}'] }),   // ソースから、ふだんの置き場で
  ]);
  assert.deepStrictEqual(st(on), [[true, true], [true, false]]);
  assert.strictEqual(on.ipc.find(([ch]) => ch === 'hc:mark')[1].ok, true);
  assert.strictEqual(on.hc.files.length, 1);
  for (const o of [off, src]) {
    assert.deepStrictEqual(st(o), [[false, false], [false, false]]);
    assert.strictEqual(o.hc.root, null);
  }
  for (const o of [on, off, src]) quiet(o);
});

test('ソースから、ふだんの置き場で動かした時は、期限が残っていても開かない。配った版なら、起動してすぐ使える', T, async () => {
  const set = { ...ON, hcUntil: Date.now() + 86400000 };
  const [src, sold] = await Promise.all([{ trial: false, set }, { trial: false, set, more: ['--packaged'] }].map((o) => run([['wait-settled'], main('hc:status')], o)));
  assert.deepStrictEqual([st(src), st(sold)], [[[false, false]], [[true, true]]]);
});
