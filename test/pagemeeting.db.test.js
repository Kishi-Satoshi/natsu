/*
 * pagemeeting.db.test.js — 白紙のページを「議事録」に入れる命令（計画 docs/plans/2026-12-27-minutes-import.md のタスク 2）
 * 本物の DB と AI の読み手を通す。文はどれも作り物。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/db/core');
const { mcpDb } = require('./helpers/mcpdb');
const { titleAt } = require('./helpers/titles');

const T = { timeout: 60000 };
const NOW = () => new Date('2026-12-26T00:00:00.000Z');
const WHEN = { date: '2026-12-23', time: '16:00' };
const TITLE = titleAt('2026-12-23T07:00:00.000Z');

function setup() {
  const m = mcpDb({ only: ['plain1'] });
  let n = 0;
  const raw = (cmd, args, role = 'app', tx = `${role[0]}:pm-${String(++n).padStart(6, '0')}`) => core.call(m.open(), { role, cmd, args, tx }, { now: NOW });
  const ok = (cmd, args, role, tx) => { const r = raw(cmd, args, role, tx); assert.ok(r.ok, `${cmd}: ${r.code}`); return r.result; };
  const page = (parentId) => ok('page.create', parentId ? { parentId } : {}).id;
  // 見出し・太字の要点と子・ToDo・5つの発言を貼った白紙のページ
  const put = (id) => {
    ok('block.insert', { pageId: id, afterBlockId: '' });
    const r = raw('block.paste', { pageId: id, blockId: get(id).page.blocks[0].id, rich: [], at: 0, blocks: [
      { type: 'heading', level: 3, rich: [{ t: '話したこと', m: [] }] },
      { type: 'todo', rich: [{ t: '資料を送る', m: [] }] },
      { type: 'bullet', rich: [{ t: '大事な', m: ['b'] }, { t: '要点', m: [] }], children: [{ type: 'bullet', rich: [{ t: '細かい点', m: [] }] }] },
      ...['おはようございます', 'はい', 'では始めます', 'お願いします', '以上です'].map((t) => ({ type: 'paragraph', rich: [{ t, m: [] }] })),
    ] });
    assert.ok(r.ok, `block.paste: ${r.code}`);
    ok('block.remove', { pageId: id, blockId: get(id).page.blocks[0].id });   // 貼る前の空の行
  };
  const get = (id) => ok('page.get', { id });
  const dump = () => ['blocks', 'segments', 'meta'].map((t) => m.open().prepare(`select * from ${t}`).all());
  return { m, raw, ok, page, put, get, dump, look: (id) => ok('meeting.fromPageLook', { id }) };
}
const run = async (fn) => { const s = setup(); try { await fn(s); } finally { s.m.done(); } };

test('PM-4: 要約・発言・日時を持つ議事録になって「議事録」に入り、元はゴミ箱へ入る', T, () => run((s) => {
  const id = s.page(); s.put(id);
  const look = s.look(id);
  assert.strictEqual(look.why, '');
  assert.deepStrictEqual(look.rows.map((r) => r.text), ['話したこと', '資料を送る', '大事な要点', 'おはようございます', 'はい', 'では始めます', 'お願いします', '以上です']);
  assert.strictEqual(look.start, look.rows[3].id);
  const made = s.ok('meeting.fromPage', { id, title: TITLE, ...WHEN, start: look.start }).id;
  assert.notStrictEqual(made, id);
  const { page, segments } = s.get(made);
  assert.deepStrictEqual([page.title, page.date, page.createdAt, page.durationSec, page.kind, page.summaryEdited, page.meeting.phase], [TITLE, '2026-12-23', '2026-12-23T07:00:00.000Z', 0, undefined, true, 'done']);
  assert.deepStrictEqual(page.imported, { page: id, at: NOW().toISOString() });
  assert.deepStrictEqual(page.blocks.map((b) => [b.type, b.text]), [['heading', '話したこと'], ['todo', '資料を送る'], ['bullet', '大事な要点']]);
  assert.deepStrictEqual(page.blocks[2].rich, [{ t: '大事な', m: ['b'] }, { t: '要点', m: [] }]);
  assert.strictEqual(page.blocks[2].children[0].text, '細かい点');
  assert.deepStrictEqual(segments, ['おはようございます', 'はい', 'では始めます', 'お願いします', '以上です'].map((text, i) => ({ id: `s${i + 1}`, text })));
  assert.strictEqual(s.ok('page.get', { id }), null, '元が残っている');
  assert.ok(s.ok('pages.trash', {}).some((x) => x.id === id), '元がゴミ箱に無い');
  const db = s.ok('pages.list', {}).find((p) => p.minutes).id;
  const row = s.ok('db.view', { id: db, viewId: 'v1', from: 0, count: 50 }).rows.find((r) => r.id === made);
  assert.deepStrictEqual(row.mdate, { start: '2026-12-23', time: '16:00' });
}));

test('PM-4: 元をゴミ箱から戻せる。戻しても、入れた議事録があるうちは二度入れない', T, () => run((s) => {
  const id = s.page(); s.put(id);
  const made = s.ok('meeting.fromPage', { id, title: TITLE, ...WHEN }).id;
  s.ok('page.restore', { id });
  assert.strictEqual(s.get(id).page.blocks.length, 8);
  assert.strictEqual(s.look(id).why, 'already');
  assert.strictEqual(s.raw('meeting.fromPage', { id, title: TITLE, ...WHEN }).code, 'bad-args');
  s.ok('page.delete', { id: made });
  assert.strictEqual(s.look(id).why, '');
  s.ok('meeting.fromPage', { id, title: TITLE, ...WHEN });
}));

test('PM-5: 途中で失敗したら、何も変わらない', T, () => run((s) => {
  const id = s.page(); s.put(id);
  s.m.open().exec("create temp trigger pm_fail before update of trashed_at on blocks begin select raise(abort, 'x'); end");
  const before = s.dump();
  const r = s.raw('meeting.fromPage', { id, title: TITLE, ...WHEN });
  assert.ok(!r.ok && r.code !== 'bad-args', r.code);   // 照らしでなく、書く途中で落ちた
  assert.deepStrictEqual(s.dump(), before);
}));

test('PM-5: 送り直しても2件にならない', T, () => run((s) => {
  const id = s.page(); s.put(id);
  const a = { id, title: TITLE, ...WHEN };
  const one = s.ok('meeting.fromPage', a, 'app', 'a:pm-same-0001');
  const two = s.ok('meeting.fromPage', a, 'app', 'a:pm-same-0001');
  assert.deepStrictEqual(two, one);
}));

test('PM-6: 入れられないページを断り、何も変えない', T, () => run((s) => {
  const P = s.page(); s.put(P); s.page(P);
  const E = s.page();
  const D = s.page(); s.ok('page.toDb', { id: D });
  const V = s.page(); s.put(V); s.ok('block.insertDbView', { pageId: V, afterId: s.get(V).page.blocks[0].id, db: D });
  const gone = s.page(); s.put(gone); s.ok('page.delete', { id: gone });
  const inTrash = s.page(); const kid = s.page(inTrash); s.put(kid); s.ok('page.delete', { id: inTrash });
  const row = s.ok('row.add', { db: D, title: '行' }).id;   // データベースの行の題名（D77 の外）
  const inRow = s.page(row); s.put(inRow);
  const before = s.dump();
  for (const [id, why] of [[P, 'pages'], [V, 'pages'], [E, 'empty'], [D, 'gone'], [gone, 'gone'], [kid, 'gone'], [row, 'gone'], [inRow, 'gone'], ['pm1', 'gone'], ['nai', 'gone']]) {
    assert.strictEqual(s.look(id).why, why, id);
    assert.strictEqual(s.raw('meeting.fromPage', { id, title: TITLE, ...WHEN }).code, 'bad-args', id);
  }
  assert.deepStrictEqual(s.dump(), before);
}));

test('PM-6: 日付・時刻・題名・始まりの行を照らす。役は画面だけ', T, () => run((s) => {
  const id = s.page(); s.put(id);
  const good = { id, title: TITLE, ...WHEN };
  for (const over of [{ date: '2026-02-30' }, { time: '24:00' }, { date: '' }, { time: undefined }, { title: 'あ'.repeat(501) }, { start: 5 }]) assert.strictEqual(s.raw('meeting.fromPage', { ...good, ...over }).code, 'bad-args', JSON.stringify(over).slice(0, 40));   // 利用者が付け直した題名（D77。長すぎる題名を断る）
  assert.strictEqual(s.raw('meeting.fromPage', { ...good, start: 'nai' }).code, 'stale');
  for (const role of ['main', 'mcp']) assert.ok(!s.raw('meeting.fromPage', good, role).ok, role);
}));

test('PM-6: 日付の境目（0:00 と 23:59）でずれない。題名が空なら日付の形の題名', T, () => run((s) => {
  for (const [time, iso] of [['00:00', '2026-12-22T15:00:00.000Z'], ['23:59', '2026-12-23T14:59:00.000Z']]) {
    const id = s.page(); s.put(id);
    const { page } = s.get(s.ok('meeting.fromPage', { id, title: ' ', date: '2026-12-23', time }).id);   // 利用者が付け直した題名（D77。空の題名は日付の形になる）
    assert.deepStrictEqual([page.date, page.createdAt, page.title], ['2026-12-23', iso, titleAt(iso)]);
  }
}));

test('PM-7: 親の白紙のページの本文から行が消え、元を戻すと元の所に戻る', T, () => run((s) => {
  const P = s.page(); s.put(P);
  const id = s.page(P); s.put(id);
  const was = s.get(P).page.blocks.map((b) => b.page || b.text);
  s.ok('meeting.fromPage', { id, title: TITLE, ...WHEN });
  assert.ok(!s.get(P).page.blocks.some((b) => b.page === id));
  s.ok('page.restore', { id });
  assert.deepStrictEqual(s.get(P).page.blocks.map((b) => b.page || b.text), was);
}));

test('PM-7: 写す行の新しい ID は、同じ命令の中でも重ならない（乱数が同じ値を続けて出しても入る）', T, () => run((s) => {
  const crypto = require('node:crypto');
  const id = s.page(); s.put(id);
  const real = crypto.randomBytes;
  let last = null;
  crypto.randomBytes = (n) => { if (last && last.length === n) { const v = last; last = null; return v; } last = real(n); return last; };
  let r;
  try { r = s.raw('meeting.fromPage', { id, title: TITLE, ...WHEN }); } finally { crypto.randomBytes = real; }
  assert.ok(r.ok, r.code);
  assert.strictEqual(s.get(r.result.id).page.blocks.length, 8);
}));
