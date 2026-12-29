/*
 * stage225.main.test.js — 商談で「聞くこと」を main につないだ所（計画 docs/plans/2026-12-25-type-asks.md の決めたこと 8〜17・20）
 * 偽の Electron の上で main.js を本当に動かす。中継は本物のコード。項目はどれも作り話。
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
const ITEMS = { v: 1, groups: [{ name: '果物', items: [{ name: 'りんごの数', ex: '「りんごは いくつ ありますか」' }, { name: 'みかんの色', ex: '' }] }, { name: '天気', items: [{ name: '傘の有無', ex: '' }] }] };
const relayOf = (v) => ['--packaged', '--relay=text', `--relay-env=${JSON.stringify({ SALES_ASKS: JSON.stringify(v) })}`];
const run = (steps, more = relayOf(ITEMS), set = {}) => new Promise((resolve, reject) => {
  const args = [RUN, 'text', `--mic-feed=${JSON.stringify([['wait-settled'], ['sleep', 1500], ...steps])}`, `--settings-add=${JSON.stringify(set)}`, ...more];
  execScene(process.execPath, args, { env: process.env, maxBuffer: 1 << 26, timeout: 50000 }, (err, out, errText) => {
    if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${errText}`)); return; }
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
});
const main = (...a) => ['ipc-from', 'main', ...a];
const got = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const done = (...names) => ({ v: 1, type: 'sales', items: ['りんごの数', 'みかんの色', '傘の有無'].map((name) => ({ name, done: names.includes(name) })) });
const TICK = main('asks:set', { type: 'sales', name: 'りんごの数', on: true });
const GET = main('asks:get');
const names = (groups) => groups.flatMap((g) => g.items.map((i) => i.name));
const BANTC = require('../src/memoTypes').sectionsOf('sales');

test('録音の前に付けたチェックが、録音を始めても・議事録になっても残る。記録と meeting:update には項目の字が無い', T, async () => {
  const o = await run([main('meeting:prepare'), GET, main('meeting:set-type', 'sales'), TICK, GET, main('meeting:start'), GET, main('asks:set', { type: 'sales', name: '傘の有無', on: true }), TICK,
    main('asks:set', { type: 'sales', name: '傘の有無', on: false }), ['snap', 'live'], ['seg', 2], GET, ['stop'], ['wait-pages', 1], GET]);
  assert.deepStrictEqual(got(o, 'asks:get'), [null, { type: 'sales', groups: ITEMS.groups, done: ['りんごの数'], hidden: false }, { type: 'sales', groups: ITEMS.groups, done: ['りんごの数'], hidden: false }, { type: 'sales', groups: ITEMS.groups, done: ['りんごの数'], hidden: false }, null]);
  assert.deepStrictEqual(o.snaps.live.draft.asked, done('りんごの数'));
  assert.deepStrictEqual(o.pageMemos.map((p) => p.asked), [done('りんごの数')]);
  const shown = JSON.stringify([o.engineLog, o.mainSentAll.filter(([ch]) => ch !== 'page:updated')]);   // page:updated は、できた議事録そのもの
  for (const w of ['りんご', '果物', '傘']) assert.ok(!shown.includes(w), w);
});

test('種類を「自動」にすると出ず、商談に戻すとチェックも戻る。×で隠した会議も、議事録には残す。「自動」で終えた会議には残さない', T, async () => {
  const [back, other] = await Promise.all([
    run([['start'], main('meeting:set-type', 'sales'), TICK, main('asks:set', { hidden: true }), main('meeting:set-type', 'auto'), GET, ['snap', 'other'], main('meeting:set-type', 'sales'), GET, ['seg', 2], ['stop'], ['wait-pages', 1]]),
    run([['start'], GET, TICK, main('meeting:set-type', 'sales'), TICK, main('meeting:set-type', 'auto'), ['seg', 2], ['stop'], ['wait-pages', 1]]),
  ]);
  assert.deepStrictEqual(got(back, 'asks:get'), [null, { type: 'sales', groups: ITEMS.groups, done: ['りんごの数'], hidden: true }]);
  assert.strictEqual(back.snaps.other.draft.asked, undefined);
  assert.deepStrictEqual(back.pageMemos.map((p) => p.asked), [done('りんごの数')]);
  assert.deepStrictEqual(got(other, 'asks:get'), [null]);
  assert.deepStrictEqual(got(other, 'asks:set'), [{ ok: false }, { ok: true }]);
  assert.deepStrictEqual(other.pageMemos.map((p) => p.asked), [undefined]);
});

test('口は本体の窓からだけ。知らない項目・形の違う頼みは断る', T, async () => {
  const bad = [undefined, 'x', { type: 'sales', name: 'りんごの数' }, { type: 'sales', name: '知らない', on: true }, { type: 'sales', name: ['りんごの数'], on: true }, { hidden: 'yes' }];
  const o = await run([['start'], main('meeting:set-type', 'sales'), ['ipc-from', 'overlay', 'asks:get'], ['ipc-from', 'overlay', 'asks:set', { type: 'sales', name: 'りんごの数', on: true }], ['ipc-from', 'overlay', 'asks:show', true],
    ...bad.map((b) => main('asks:set', b)), GET]);
  assert.deepStrictEqual(got(o, 'asks:get').map((r) => r && r.done), [null, []]);
  assert.deepStrictEqual(got(o, 'asks:set'), Array(7).fill({ ok: false }));
  assert.deepStrictEqual([got(o, 'asks:show'), o.mainProtect], [[{ ok: false }], []]);
});

test('会議の途中でログアウトしても、その会議の項目は替わらない。次の会議では商談の型の見出しになり、しまったファイルも無い', T, async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-asks-')), 'u');
  const o = await run([['start'], main('meeting:set-type', 'sales'), TICK, ['ipc', 'account:logout'], GET, ['seg', 2], ['stop'], ['wait-pages', 1], ['start'], main('meeting:set-type', 'sales'), GET], [...relayOf(ITEMS), `--keep-user-data=${dir}`]);
  assert.deepStrictEqual(got(o, 'asks:get').map((r) => [r.done, names(r.groups).length, names(r.groups).includes('りんごの数')]), [[['りんごの数'], 3, true], [[], 5, false]]);
  assert.deepStrictEqual(o.pageMemos.map((p) => p.asked), [done('りんごの数')]);
  assert.ok(!fs.existsSync(path.join(dir, 'asks.json')));
  assert.ok(o.mainSentAll.some(([ch]) => ch === 'asks:changed'));
});

test('途中で落ちても、次の起動で戻した議事録にチェックが残る。会社の項目が届かない PC・ソースからの起動では、商談の型の見出しを出す', T, async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-asks-')), 'u');
  const none = [['start'], main('meeting:set-type', 'sales'), GET, ['seg', 2], ['stop'], ['wait-pages', 1]];
  const [, a, b] = await Promise.all([
    run([['start'], main('meeting:set-type', 'sales'), TICK, ['seg', 2]], [...relayOf(ITEMS), `--keep-user-data=${dir}`]),
    run(none, ['--packaged', '--relay=text']),
    run(none, ['--relay=text', relayOf(ITEMS)[2]]),
  ]);
  const o = await run([['wait-pages', 1]], ['--packaged', `--keep-user-data=${dir}`]);
  assert.deepStrictEqual(o.pageMemos.map((p) => [p.meetingType, p.asked]), [['sales', done('りんごの数')]]);
  for (const x of [a, b]) assert.deepStrictEqual([got(x, 'asks:get').map((r) => names(r.groups)), x.pageMemos.map((p) => p.asked.items.map((i) => i.name))], [[BANTC], [BANTC]]);
});

test('画面の共有に写さない印: 欄を出している間だけ。窓を出し直すと付け直し、画面の読み直しと落ちた時に外す。同じページの中の移動では外さない', T, async () => {
  const nav = (o) => ['main-emit', 'web', 'did-start-navigation', { isMainFrame: true, isSameDocument: false, ...o }];
  const show = (on) => main('asks:show', on);
  const o = await run([nav(), ['main-emit', 'win', 'show'], show(true), nav({ isSameDocument: true }), nav({ isMainFrame: false }), ['main-emit', 'win', 'show'], ['main-emit', 'win', 'restore'], nav(), ['main-emit', 'win', 'show'],
    show(true), ['main-emit', 'web', 'render-process-gone', { reason: 'crashed' }], show(true), show('x'), ['main-emit', 'win', 'show']]);
  assert.deepStrictEqual(o.mainProtect, [true, true, true, false, true, false, true, false]);
  assert.deepStrictEqual(got(o, 'asks:show'), Array(4).fill({ ok: true }));
});

test('要約: チェックの無い項目を AI に尋ね、聞けていない項目を最後に並べる。記録に項目の字が無い。ほかの種類に替えて作り直すと、尋ねず、一覧も出ない', T, async () => {
  const o = await run([['start'], main('meeting:set-type', 'sales'), TICK, ['seg', 2], ['stop'], ['wait-pages', 1], ['sleep', 3000], ['app-call', 'page.get'],
    ['app-call', 'page.setType', { type: 'standup' }], main('page:summarize', '@page')], [...relayOf(ITEMS), '--sum', '--claude=ok', '--claude-stdin', '--sum-md=sales-asks']);
  const [first, second, ...more] = o.hc.claude.filter((c) => c.kind === 'p').map((c) => c.stdinText);
  assert.ok(first.includes('\n1. みかんの色\n2. 傘の有無\n\nいちばん最後に'), first.slice(-200));   // 題名を頼む文が後に続く（計画 docs/plans/2026-12-28-attendees.md で意図して直した）
  assert.ok(second && !more.length && !/聞けた項目の番号|みかんの色/.test(second));
  const pages = [o.ipc.find(([ch]) => ch === 'page.get')[1].page, o.ipc.find(([ch]) => ch === 'page:summarize')[1].page];
  assert.deepStrictEqual(pages.map((p) => p.meetingType), ['sales', 'standup']);
  const last = pages[0].blocks[pages[0].blocks.length - 1];
  assert.deepStrictEqual([last.text, last.children.map((c) => c.text), pages[0].summaryError], ['聞けなかった項目', ['みかんの色'], '文字起こしが短いため、打ち合わせの質の点は付けていません。']);
  assert.ok(pages[1].blocks.every((b) => b.mark !== 'asks') && pages[1].asked);
  assert.deepStrictEqual(o.engineLog.filter((l) => /聞けなかった項目/.test(l)).map((l) => l.split(': ').pop()), ['ai']);
  assert.ok(!/みかん|傘|りんご/.test(o.engineLog.join()));
});
