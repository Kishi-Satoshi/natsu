/*
 * stage200.db.test.js — 0.20.0 のメモの画像の行の DB の側（計画 docs/plans/2026-12-02-200.md の Task IM-1・決めたこと 1・7）
 * page.setMemoDoc が画像の行を通す・平文の memo は「［画像 n］」・検索の折りたたみは画像の行を外して作る（使う人が打った「［画像 1］」は当たる: F296）・
 * 要約と本文の block.* は image を断る（F298）・edit.textStep はメモの画像の行を断る。一時の DB（helpers/dbtmp.js）で core.call を本当に呼ぶ。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tmpDb, samplePage } = require('./helpers/dbtmp');
const core = require('../src/db/core');
const MD = require('../src/memoDoc');
const { pageFold } = require('../src/db/ops');

let clock = Date.parse('2026-12-06T01:00:00.000Z');
const now = () => new Date((clock += 1000));
let n = 0;
const txOf = (role) => `${role[0]}:im1-${String(++n).padStart(6, '0')}`;
const call = (db, cmd, args, role = 'app') => core.call(db, { role, cmd, args, tx: txOf(role) }, { now, labels: {} });
const get = (db, id = 'pa1') => call(db, 'page.get', { id }).result.page;
const foldOf = (db, id = 'pa1') => db.prepare('select text, fold from blocks where id = ?').get(id);
const T = { timeout: 5000 };

function withDb(fn) {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed(page, segments);
    return fn(db);
  } finally { t.done(); }
}

const PNG = `${'b'.repeat(64)}.png`;
const DOC = [
  { id: 'm1', type: 'paragraph', text: '画面共有のスライドの説明', citeState: 'manual' },
  { id: 'm2', type: 'image', text: '', media: PNG, w: 1920, h: 1080, width: 600, citeState: 'manual' },
];

test('IM-1: page.setMemoDoc は画像の行を通し、memo は「［画像 n］」の平文', T, () => withDb((db) => {
  const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc: DOC });
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(get(db).memoDoc, MD.validateMemoDoc(DOC));
  assert.strictEqual(get(db).memo, '画面共有のスライドの説明\n［画像 1］\n');
}));

test('IM-1「検索に当たらない」「打った字は当たる」（F296）: 検索の折りたたみは画像の行を外して作り、使う人が打った「［画像 1］」の字は残す', T, () => withDb((db) => {
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: DOC }).ok, true);
  const row = foldOf(db);
  assert.strictEqual(row.fold, pageFold(row.text, MD.memoSearchText(DOC)));
  assert.ok(!row.fold.includes('画像 1'), '画像の行の印が検索の折りたたみに入った');
  assert.deepStrictEqual(call(db, 'pages.list', { q: '［画像' }).result, [], '画像の行の印で検索に当たった');
  assert.deepStrictEqual(call(db, 'pages.list', { q: 'スライドの説明' }).result.map((e) => e.id), ['pa1']);
  const typed = [...DOC, { id: 'm3', type: 'paragraph', text: '［画像 1］を見て', citeState: 'manual' }];
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: typed }).ok, true);
  assert.deepStrictEqual(call(db, 'pages.list', { q: '［画像 1］を見て' }).result.map((e) => e.id), ['pa1'], '打った字が検索に当たらない');
  // 子の中の画像の行も外す
  const nested = [{ id: 'm1', type: 'bullet', text: '親の行', citeState: 'manual', children: [{ ...DOC[1], id: 'm9' }] }];
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: nested }).ok, true);
  assert.deepStrictEqual(call(db, 'pages.list', { q: '［画像' }).result, [], '子の中の画像の行の印で検索に当たった');
}));

test('IM-1「本文は断る」（F298）: 要約と本文の block.insert は image の型を断る', T, () => withDb((db) => {
  const first = get(db).blocks[0].id;
  const r = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: first, type: 'image' });
  assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args']);
}));

test('IM-1「字の段は断る」: edit.textStep はメモの画像の行を断る', T, () => withDb((db) => {
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: DOC }).ok, true);
  const r = call(db, 'edit.textStep', { pageId: 'pa1', blockId: 'm2', from: { text: '', rich: null }, to: { text: 'x', rich: null } });
  assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args']);
  assert.deepStrictEqual(get(db).memoDoc, MD.validateMemoDoc(DOC));
}));

// ---------------- 0.20.0 IM-4（計画 docs/plans/2026-12-02-200.md の決めたこと 10・F292）: media.inUse
test('IM-4「使っている物は残す」「ゴミ箱の中も使っている」: media.inUse（役 main）は、どれかのページのメモが使う名前を返す（ゴミ箱の中のページも数える）', T, () => withDb((db) => {
  const JPG = `${'c'.repeat(64)}.jpg`; const NONE = `${'d'.repeat(64)}.png`;
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: [{ id: 'm1', type: 'bullet', text: '親', citeState: 'manual', children: [{ ...DOC[1], id: 'm9' }] }] }).ok, true);
  const ask = (names) => call(db, 'media.inUse', { names }, 'main');
  assert.deepStrictEqual(ask([NONE, PNG, JPG]).result, { used: [PNG] });
  // ゴミ箱へ入れても使っている（画像は消さない: AQ200-13）
  assert.strictEqual(call(db, 'page.delete', { id: 'pa1' }).ok, true);   // ゴミ箱へ
  assert.ok(db.prepare('select trashed_at from blocks where id = ?').get('pa1').trashed_at, '前提: ゴミ箱に入った');
  assert.deepStrictEqual(ask([PNG]).result, { used: [PNG] }, 'ゴミ箱の中のページの画像を使っていないと数えた');
  // 役 app からは呼べない・形に合わない名前は断る
  assert.deepStrictEqual([ask([PNG]).ok, call(db, 'media.inUse', { names: [PNG] }).code], [true, 'forbidden']);
  for (const names of [['../x.png'], [PNG, PNG], 'x']) assert.strictEqual(ask(names).code, 'bad-args', JSON.stringify(names));
}));
