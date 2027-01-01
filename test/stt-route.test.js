/*
 * stt-route.test.js — 議事録の上の「文字起こし」の行（D263）。どこで文字起こししたかの判定（pagerules）と、保存・AI の変更を戻すときの記録
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sttKind, sttText } = require('../src/pagerules');
const { routeLabel } = require('../src/mainlib');
const { tmpDb } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');

const T = { timeout: 10000 };
const of = (cloud, local, more = {}, stt = {}) => ({ route: { stt: { cloud, local, provider: 'openai', ...stt } }, ...more });
const NAME = 'OpenAI';

test('D263: 数から オンライン・オフライン・両方 を決め、行には数を出さない', () => {
  assert.strictEqual(sttText(of(12, 0), NAME), 'オンライン（OpenAI）');
  assert.strictEqual(sttText(of(0, 3), NAME), 'オフライン');
  assert.strictEqual(sttText(of(12, 2), NAME), 'オンライン（OpenAI）とオフラインの両方');
  assert.strictEqual(sttText(of(1, 0), ''), 'オンライン');
  assert.strictEqual(sttText(of(1, 1)), 'オンラインとオフラインの両方');
});

test('D263: 記録が無い・壊れているときは、推測せずに空', () => {
  for (const p of [null, undefined, 'x', {}, { route: null }, { route: 'x' }, { route: {} }, { route: { stt: null } }, { route: { stt: [] } }, of(0, 0), of(-1, 0), of('3', 0), of(1.5, NaN), of(undefined, null)]) {
    assert.strictEqual(sttKind(p), '', JSON.stringify(p));
    assert.strictEqual(sttText(p, NAME), '', JSON.stringify(p));
  }
  assert.strictEqual(sttKind(of('3', 2)), 'offline');
});

test('D263: 落ちて戻した議事録は、落ちる前の数を引き継いだ印があるときだけ出す', () => {
  assert.strictEqual(sttKind(of(0, 4, { recovered: true })), '', '前の版で戻した議事録をオフラインと言い切っている');
  assert.strictEqual(sttKind(of(0, 4, { recovered: true }, { whole: 'yes' })), '');
  assert.strictEqual(sttKind(of(2, 4, { recovered: true }, { whole: true })), 'both');
});

test('D263: 要約の経路の行には、文字起こしの行が混ざらない', () => {
  assert.ok(routeLabel(of(3, 1).route).every((t) => !t.includes('文字起こし')));
});

// ---------------------------------------------------------------- 保存
const DAY = '2026-12-28T01:02:03.000Z';
let n = 0;
const call = (db, cmd, args, role = 'app') => {
  const r = core.call(db, { role, cmd, args, tx: `${role[0]}:stt-${String(++n).padStart(6, '0')}` }, { now: () => new Date(DAY), labels: { openai: NAME } });
  assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`);
  return r.result;
};
const using = (fn) => () => { const t = tmpDb(); try { fn(t.open().db); } finally { t.done(); } };
const meeting = (db, route) => call(db, 'meeting.finalize', { pageId: 'pa1', page: { title: titleAt(DAY), blocks: [], createdAt: DAY, date: '2026-12-28', route }, segments: [{ id: 's1', atMs: 0, durationMs: 1000, text: '鈴本さんの発言です' }] }, 'main');
const pageOf = (db) => call(db, 'page.get', { id: 'pa1' }).page;

test('D263: 画面に渡すページに sttText を添え、書き戻しても保存しない', T, using((db) => {
  meeting(db, { stt: { cloud: 2, local: 0, provider: 'openai' }, localOnly: false });
  const p = pageOf(db);
  assert.strictEqual(p.sttText, 'オンライン（OpenAI）');
  call(db, 'page.put', { page: { ...p, sttText: '古い字' }, baseRev: p.rev }, 'main');
  assert.strictEqual(pageOf(db).sttText, 'オンライン（OpenAI）');
  const raw = db.prepare("SELECT * FROM blocks WHERE id = 'pa1'").get();
  assert.ok(!JSON.stringify(raw).includes('sttText') && !JSON.stringify(raw).includes('古い字'), JSON.stringify(raw));
}));

test('D263: AI の変更を戻しても、控えの後に足した文字起こしの記録は残る。要約の経路は戻る', T, using((db) => {
  meeting(db, { stt: { cloud: 2, local: 0, provider: 'openai' }, localOnly: false, summary: { by: 'claude' } });
  call(db, 'mcp.fixNames', { pageId: 'pa1', pairs: [{ from: '鈴本', to: '鈴木' }] }, 'mcp');
  const p = pageOf(db);
  call(db, 'page.put', { page: { ...p, route: { ...p.route, stt: { ...p.route.stt, local: 1 }, summary: { by: 'local' } } }, baseRev: p.rev }, 'main');
  assert.strictEqual(pageOf(db).sttText, 'オンライン（OpenAI）とオフラインの両方');
  const [snap] = call(db, 'page.claudeSnaps', { id: 'pa1' });
  call(db, 'page.claudeRevert', { id: 'pa1', sid: snap.sid });
  const q = pageOf(db);
  assert.deepStrictEqual(q.route, { stt: { cloud: 2, local: 1, provider: 'openai' }, localOnly: false, summary: { by: 'claude' } });
}));
