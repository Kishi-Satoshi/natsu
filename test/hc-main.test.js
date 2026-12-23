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
const ON = { hcOn: true };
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
  const steps = [['wait-settled'], ['start'], ['seg', 2], ['ipc', 'hc:mark'], ['stop'], ['wait-pages', 1], ['hc-tick'], ['sleep', 300], ['hc-tick']];
  const all = await Promise.all([
    run(steps, { set: {} }),                                                    // 試し版でオフ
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
    run([...begin, ['ipc', 'hc:mark'], ['dialog-answer', 2], ['discard'], ['snap', 'still'], ['dialog-answer', 0], ['discard'], ['sleep', 300], ['hc-tick']]),
    run([...begin, ['ipc', 'hc:mark'], ['dialog-answer', 1], ['tray-discard'], ['hc-wait', 'meetings', 0]]),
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
    assert.strictEqual(live.state, 'live'); assert.ok(live.segments.length > 0 && live.segments[0].text);
    assert.strictEqual(call('page.delete', { id: d.ids[0] }, 'app').ok, true);
    assert.deepStrictEqual(lines(), { state: 'trash', segments: live.segments });
    assert.deepStrictEqual(call('page.lines', { id: 'pnone0000001' }).result, { state: 'none', segments: [] });
  } finally { d.done(); }
});
