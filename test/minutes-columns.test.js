/* minutes-columns.test.js — 「議事録」の一覧の列（計画 docs/plans/2026-12-28-minutes-columns.md・設計書の D254）
 *  日付・会議名・相手方の社名・参加者・会議タイプ。読む列（mco・mtype）の値と見せ方・絞り込み・並べ替え・グループ、今ある「議事録」の移し替え（minutes.shape）、AI の読み方
 * 会社の名前・人の名前・会議の題名は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tmpDb } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');
const C = require('../src/db/commands');
const DM = require('../src/dbModel');
const DV = require('../src/dbView');
const DQ = require('../src/mcp/dbQuery');
const MT = require('../src/meetingType');

let clock = Date.parse('2026-12-28T03:00:00.000Z');
const now = () => new Date(clock);
let n = 0;
const txOf = (role) => `${role[0]}:mcol-${String(++n).padStart(6, '0')}`;
const call = (db, cmd, args, role = 'app') => { clock += 60000; return core.call(db, { role, cmd, args, tx: txOf(role) }, { now, labels: {} }); };
const ok = (r, what) => { assert.strictEqual(r.ok, true, `${what}: ${r.code}`); return r; };
const attrsOf = (db, id) => JSON.parse(db.prepare('select attrs from blocks where id = ?').get(id).attrs);
const putAttrs = (db, id, attrs) => db.prepare('update blocks set attrs = ? where id = ?').run(JSON.stringify(attrs), id);
const lastSeq = (db) => db.prepare('select coalesce(max(seq), 0) s from oplog').get().s;
function withDb(fn) {
  const t = tmpDb();
  try { const { db } = t.open(); return fn(db, t); } finally { t.done(); }
}
function meeting(db, id, extra = {}, i = 0) {
  const at = new Date(Date.parse('2026-12-01T01:00:00.000Z') + i * 3600000).toISOString();
  ok(call(db, 'meeting.finalize', { pageId: id, page: { title: titleAt(at), date: at.slice(0, 10), createdAt: at, blocks: [], ...extra }, segments: [] }, 'main'), 'meeting.finalize');
  return id;
}
const gather = (db) => ok(call(db, 'minutes.gather', { first: true }, 'main'), 'minutes.gather').result.db;
const shape = (db) => call(db, 'minutes.shape', {}, 'main');
const viewOf = (db, d, extra = {}) => ok(call(db, 'db.view', { id: d, viewId: 'v1', from: 0, count: 200, ...extra }), 'db.view').result;

// 0.22.9 までの「議事録」の形
const OLD_COLS = [{ id: 'title', name: '名前', type: 'title' }, { id: 'c1', name: '日付', type: 'mdate' }, { id: 'c2', name: '作成者', type: 'cby' }, { id: 'c3', name: '参加者', type: 'person' }, { id: 'c4', name: '要約', type: 'msum' }];
const prop = (col, more = {}) => ({ col, show: true, wrap: false, ...more });
const oldView = (more = {}) => ({ id: 'v1', name: 'すべて', layout: 'table', props: OLD_COLS.map((c) => prop(c.id)), sort: [{ col: 'c1', dir: 'desc' }], filter: null, group: null, agg: {}, ...more });
function toOld(db, id, { cols = OLD_COLS, views = [oldView()], seq } = {}) {
  const a = attrsOf(db, id);
  delete a.colsForm; delete a.seq;
  putAttrs(db, id, { ...a, cols, views, ...(seq ? { seq } : {}) });
  return id;
}
const oldDb = (db, form) => { const M = gather(db); return toOld(db, M, form); };
// 見える形: 列の見出しの並び（隠した列は「-」を付ける）
const looks = (db, id, viewId = 'v1') => {
  const a = attrsOf(db, id);
  const v = DV.normalizeView(a.views.find((x) => x.id === viewId), a.cols).view;
  return v.props.map((p) => `${p.show ? '' : '-'}${a.cols.find((c) => c.id === p.col).name}`);
};
const FRESH = ['日付', '会議名', '相手方の社名', '参加者', '会議タイプ', '-作成者', '-要約'];

// ---------------------------------------------------------------- 部品
const MCO = { id: 'c5', name: '相手方の社名', type: 'mco' };
const MTY = { id: 'c6', name: '会議タイプ', type: 'mtype' };
// 部品に渡すだけの行の題名（D77 の外）
const rowsOf = (list) => list.map((x, i) => ({ id: `r${i}`, ord: `a${i}`, title: `会議${i}`, cells: {}, createdAt: '2026-12-01T00:00:00.000Z', by: { c: 'me' }, page: true, ...x }));

test('会議タイプ・相手方の社名の値と見せ方（空は空欄・社名は「、」でつなぐ・読むだけで、列の追加からは作れない）', () => {
  const show = (col, row) => DM.fmtCell(col, DM.cellValue(row, col), {});
  assert.deepStrictEqual([show(MTY, { mtype: 'sales' }), show(MTY, { mtype: 'standup' }), show(MTY, {}), show(MTY, { mtype: 'general' })], ['商談', '定例', '', '']);
  assert.deepStrictEqual([show(MCO, { companies: ['見本商事', '見本工業'] }), show(MCO, { companies: [] }), show(MCO, {})], ['見本商事、見本工業', '', '']);
  for (const c of [MCO, MTY]) {
    assert.ok(DM.colOk(c), c.type);
    assert.throws(() => DM.newCol(c.type, undefined, OLD_COLS), { code: 'bad-args' });
    assert.throws(() => DM.cellOf(c, 'x'), { code: 'bad-args' });
  }
});

test('会議タイプの鍵・名前・並びは meetingType.js と同じ', () => {
  assert.deepStrictEqual(Object.entries(DM.MEETING_TYPES), MT.VIEW_ORDER.map((k) => [k, MT.TYPES[k].short]));
});

test('会議タイプ・相手方の社名の絞り込み・並べ替え・グループ・表の中の検索', () => {
  const cols = [...OLD_COLS, MCO, MTY];
  const rows = rowsOf([{ mtype: 'brainstorm', companies: ['見本工業'] }, {}, { mtype: 'sales', companies: ['見本商事', '例の会社'] }, { mtype: 'standup' }]);
  const run = (v, opts) => { const { view, repaired } = DV.normalizeView({ ...DV.defaultView('v1', 'table', cols), ...v }, cols); assert.deepStrictEqual(repaired, []); return DV.applyView(rows, view, cols, { now: 0, ...opts }); };
  const ids = (v, opts) => run(v, opts).order.map((o) => o.id);
  const cond = (col, cmp, value) => ({ filter: { op: 'and', items: [value === undefined ? { col, cmp } : { col, cmp, value }] } });
  assert.deepStrictEqual(ids({ sort: [{ col: 'c6', dir: 'asc' }] }), ['r2', 'r3', 'r0', 'r1'], 'ボタンの並び（商談・定例…）。空は最後');
  assert.deepStrictEqual(ids(cond('c6', 'any', ['sales', 'standup'])), ['r2', 'r3']);
  assert.deepStrictEqual(ids(cond('c6', 'none', ['sales'])), ['r0', 'r1', 'r3']);
  assert.deepStrictEqual(ids(cond('c6', 'empty')), ['r1']);
  assert.deepStrictEqual(ids(cond('c5', 'contains', '例の')), ['r2']);
  assert.deepStrictEqual(ids(cond('c5', 'empty')), ['r1', 'r3']);
  assert.ok(DV.normalizeView({ ...DV.defaultView('v1', 'table', cols), ...cond('c6', 'any', ['general']) }, cols).repaired.includes('filter'), '選べない種類で絞れた');
  assert.deepStrictEqual(run({ group: { col: 'c6' } }).groups.map((g) => [g.key, g.count]), [['sales', 1], ['standup', 1], ['brainstorm', 1], ['', 1]]);
  assert.deepStrictEqual(ids({}, { q: '見本商事' }), ['r2'], '社名で探せない');
  const off = { ...DV.defaultView('v1', 'table', OLD_COLS) };
  assert.deepStrictEqual(DV.applyView(rows, off, OLD_COLS, { now: 0, q: '見本商事' }).order, [], '社名の列が無い表で当たった');
});

// ---------------------------------------------------------------- 行の値
test('会議タイプの値: 手で選んだ種類 → 自動の判定 → 空（［自動］に戻した会議の前の種類と、前の版の general は出さない）。社名は出席者から', () => withDb((db) => {
  const M = gather(db);
  const cases = { a: [{ meetingType: 'sales', typeAuto: false }, 'sales'], b: [{ meetingType: 'sales', typeAuto: true, autoType: 'standup' }, 'standup'], c: [{ meetingType: 'sales', typeAuto: true }, undefined],
    d: [{ meetingType: 'general', typeAuto: false }, undefined], e: [{ meetingType: 'general', typeAuto: false, autoType: 'review' }, 'review'], f: [{}, undefined], g: [{ typeAuto: true, autoType: 'general' }, undefined] };
  Object.entries(cases).forEach(([k, [extra]], i) => {
    meeting(db, `pt${k}`, {}, i);
    putAttrs(db, `pt${k}`, { ...attrsOf(db, `pt${k}`), meetingType: undefined, typeAuto: undefined, autoType: undefined, ...extra });
  });
  putAttrs(db, 'pta', { ...attrsOf(db, 'pta'), attendees: { v: 1, them: [{ company: '見本商事', people: [] }], us: [] } });
  const rows = new Map(viewOf(db, M).rows.map((r) => [r.id, r]));
  for (const [k, [extra, want]] of Object.entries(cases)) {
    assert.strictEqual(rows.get(`pt${k}`).mtype, want, k);
    assert.strictEqual(MT.shownType(extra), want || '', k);
  }
  const cols = attrsOf(db, M).cols;
  const a = rows.get('pta');
  assert.strictEqual(DM.fmtCell(cols.find((c) => c.type === 'mco'), DM.cellValue(a, cols.find((c) => c.type === 'mco')), {}), '見本商事', '氏名の無い会社');
}));

// ---------------------------------------------------------------- 移し替え
test('新しく作る「議事録」は初めから新しい形で、移し替えは何も書かない', () => withDb((db) => {
  const M = gather(db);
  assert.deepStrictEqual(looks(db, M), FRESH);
  assert.ok(attrsOf(db, M).colsForm, '印が無い');
  assert.strictEqual(C.minutesShapeDue(db), false);
  assert.deepStrictEqual(ok(shape(db), 'minutes.shape').result, { changed: false });
}));

test('初めの形の「議事録」（ロック中）を新しい形に直す。参加者の値・並べ替えは残り、列の並びも新しく作った物と同じ。2回目は何もしない', () => withDb((db) => {
  const fresh = gather(db);
  const freshCols = attrsOf(db, fresh).cols;
  meeting(db, 'pm1', {});
  ok(call(db, 'row.setCell', { db: fresh, id: 'pm1', col: 'c3', value: ['見本 太郎'] }), 'row.setCell');
  const M = toOld(db, fresh);
  assert.strictEqual(attrsOf(db, M).locked, true, '前提: ロック中');
  assert.strictEqual(C.minutesShapeDue(db), true);
  const was = lastSeq(db);
  assert.deepStrictEqual(ok(shape(db), 'minutes.shape').result, { changed: true });
  assert.strictEqual(lastSeq(db), was + 1, '1つの命令になっていない');
  assert.deepStrictEqual(looks(db, M), FRESH);
  assert.deepStrictEqual(attrsOf(db, M).cols, freshCols);
  assert.deepStrictEqual(attrsOf(db, M).views[0].sort, [{ col: 'c1', dir: 'desc' }]);
  assert.deepStrictEqual(viewOf(db, M).rows[0].cells.c3, ['見本 太郎']);
  assert.strictEqual(C.minutesShapeDue(db), false);
  assert.deepStrictEqual(ok(shape(db), '2回目').result, { changed: false });
}));

test('利用者の設定は残す（並べ替えた列・幅・折り返し・絞り込み・グループ・集計・隠した日付と参加者・自分で足した列・ほかのビュー）', () => withDb((db) => {
  const mine = { id: 'c5', name: '場所', type: 'text' };
  const filter = { op: 'and', items: [{ col: 'c3', cmp: 'contains', value: '見本' }] };
  // title は列の幅と集計の鍵（会議の題名でない: D77 の外）
  const v1 = oldView({ props: [prop('c4', { width: 300 }), prop('c5', { width: 120 }), prop('c3', { show: false, wrap: true }), prop('c1', { show: false }), prop('title', { width: 420 }), prop('c2')], filter, group: { col: 'c2' }, agg: { title: 'count' } });
  const v2 = oldView({ id: 'v2', name: '別のビュー', props: [prop('c4'), prop('title'), prop('c1'), prop('c2'), prop('c3'), prop('c5')] });
  const M = oldDb(db, { cols: [...OLD_COLS, mine], views: [v2, v1], seq: { c: 9, o: 0, v: 2 } });
  ok(shape(db), 'minutes.shape');
  assert.deepStrictEqual(looks(db, M), ['-日付', '会議名', '相手方の社名', '-参加者', '会議タイプ', '場所', '-作成者', '-要約']);
  assert.deepStrictEqual(looks(db, M, 'v2'), ['要約', '会議名', '日付', '作成者', '参加者', '場所', '-相手方の社名', '-会議タイプ'], 'ほかのビュー');
  const a = attrsOf(db, M);
  const got = a.views.find((v) => v.id === 'v1');
  const of = (id) => got.props.find((p) => p.col === id);
  assert.deepStrictEqual([of('title').width, of('c5').width, of('c4').width, of('c3').wrap], [420, 120, 300, true]);
  // D77 の外（集計の鍵）
  assert.deepStrictEqual([got.filter, got.group, got.agg, got.sort], [filter, { col: 'c2' }, { title: 'count' }, v1.sort]);
  assert.deepStrictEqual(a.cols.filter((c) => ['mco', 'mtype'].includes(c.type)).map((c) => c.id), ['c10', 'c11'], '消した列の ID を使い直した');
  assert.deepStrictEqual(a.seq, { c: 11, o: 0, v: 2 });
}));

test('名前が重なるとき: 自分で足した「会議タイプ」は残して「会議タイプ 2」・「会議名」があれば題名の列は「名前」のまま・自分で替えた題名の列の名前は替えない', () => withDb((db) => {
  const M = oldDb(db, { cols: [...OLD_COLS, { id: 'c5', name: '会議タイプ', type: 'text' }, { id: 'c6', name: '会議名', type: 'text' }] });
  ok(shape(db), 'minutes.shape');
  assert.deepStrictEqual(looks(db, M), ['日付', '名前', '相手方の社名', '参加者', '会議タイプ 2', '会議タイプ', '会議名', '-作成者', '-要約']);
  toOld(db, M, { cols: OLD_COLS.map((c) => (c.id === 'title' ? { ...c, name: '題' } : c)) });
  ok(shape(db), 'minutes.shape');
  assert.strictEqual(looks(db, M)[1], '題');
}));

test('v1 を消した形は先頭の表のビューを直す。消した参加者の列は作り直さない', () => withDb((db) => {
  const cols = OLD_COLS.map((c) => (c.id === 'c3' ? { ...c, gone: true } : c));
  const M = oldDb(db, { cols, views: [oldView({ id: 'v2', layout: 'list' }), oldView({ id: 'v3' }), oldView({ id: 'v4' })] });
  ok(shape(db), 'minutes.shape');
  assert.deepStrictEqual(looks(db, M, 'v3'), ['日付', '会議名', '相手方の社名', '会議タイプ', '-作成者', '-要約']);
  for (const v of ['v2', 'v4']) assert.deepStrictEqual(looks(db, M, v), ['会議名', '日付', '作成者', '要約', '-相手方の社名', '-会議タイプ'], v);
  assert.strictEqual(attrsOf(db, M).cols.filter((c) => c.name === '参加者').length, 1);
}));

test('前の版でビューを触って新しい列の並びが落ちても、次の起動で決めた位置に戻る。利用者が隠した・動かした列は、そのまま', () => withDb((db) => {
  const M = oldDb(db);
  ok(shape(db), 'minutes.shape');
  let a = attrsOf(db, M);
  const isNew = (id) => ['mco', 'mtype'].includes(a.cols.find((c) => c.id === id).type);
  putAttrs(db, M, { ...a, views: a.views.map((v) => ({ ...v, props: v.props.filter((p) => !isNew(p.col)).map((p) => (p.col === 'c4' ? { ...p, show: true } : p)) })) });
  assert.strictEqual(C.minutesShapeDue(db), true);
  ok(shape(db), 'minutes.shape');
  assert.deepStrictEqual(looks(db, M), ['日付', '会議名', '相手方の社名', '参加者', '会議タイプ', '-作成者', '要約'], '1回だけの直し（要約を隠す）をもう一度した');
  a = attrsOf(db, M);
  const props = [...a.views[0].props].reverse().map((p) => (isNew(p.col) ? { ...p, show: false } : p));
  putAttrs(db, M, { ...a, views: [{ ...a.views[0], props }] });
  assert.strictEqual(C.minutesShapeDue(db), false);
}));

test('白紙のページに置いた「議事録」のビューには、新しい列を隠して入れる', () => withDb((db) => {
  const M = oldDb(db);
  const page = ok(call(db, 'page.create', {}), 'page.create').result.id;
  const { blockId } = ok(call(db, 'block.insertDbView', { pageId: page, afterId: '', db: M }), 'block.insertDbView').result;
  const was = attrsOf(db, blockId).views[0].props;
  const r = ok(shape(db), 'minutes.shape');
  const cols = attrsOf(db, M).cols;
  const late = ['mco', 'mtype'].map((t) => ({ col: cols.find((c) => c.type === t).id, show: false, wrap: false }));
  assert.deepStrictEqual(attrsOf(db, blockId).views[0].props, [...was, ...late]);
  assert.deepStrictEqual([...r.changed.pageIds].sort(), [M, page].sort());
}));

test('列が上限なら断って何も変えない。「議事録」が無ければ何もしない', () => {
  withDb((db) => {
    const { LIMITS } = require('../src/db/validate');
    const many = Array.from({ length: LIMITS.dbCols - OLD_COLS.length - 1 }, (_, i) => ({ id: `c${i + 5}`, name: `列${i}`, type: 'check' }));
    const M = oldDb(db, { cols: [...OLD_COLS, ...many] });
    const was = attrsOf(db, M);
    assert.strictEqual(shape(db).code, 'too-big');
    assert.deepStrictEqual(attrsOf(db, M), was);
  });
  withDb((db) => { assert.strictEqual(C.minutesShapeDue(db), false); assert.deepStrictEqual(ok(shape(db), 'minutes.shape').result, { changed: false }); });
});

test('ゴミ箱から戻した古い形の「議事録」も、その場で新しい形になる', () => withDb((db) => {
  const M = oldDb(db);
  putAttrs(db, M, { ...attrsOf(db, M), locked: undefined });
  ok(call(db, 'page.delete', { id: M }), 'page.delete');
  ok(call(db, 'page.restore', { id: M }), 'page.restore');
  assert.deepStrictEqual(looks(db, M), FRESH);
}));

test('相手方の社名・会議タイプの列は消せない（隠せる）', () => withDb((db) => {
  const M = gather(db);
  for (const c of attrsOf(db, M).cols.filter((x) => ['mco', 'mtype'].includes(x.type))) assert.strictEqual(call(db, 'col.remove', { db: M, col: c.id }).code, 'bad-args', c.name);
}));

// ---------------------------------------------------------------- AI
test('AI の問い合わせ: 会議タイプは名前で絞れ、「議事録」では「名前」が題名の列に当たる（その名前の列があればその列・ほかの表では当たらない）', () => withDb((db) => {
  const M = gather(db);
  const cols = attrsOf(db, M).cols;
  const typeCol = cols.find((c) => c.type === 'mtype').id;
  const q = (list, column, op, value) => DQ.toView({ filters: [{ column, op, value }] }, list, []);
  for (const v of ['商談', ['商談'], MT.TYPES.sales.label]) assert.deepStrictEqual(q(cols, '会議タイプ', 'any', v).view.filter.items, [{ col: typeCol, cmp: 'any', value: ['sales'] }]);
  assert.deepStrictEqual(q(cols, '会議タイプ', 'any', '雑談'), { ok: false, at: 'filter:1', why: 'no-opt', col: '会議タイプ' });
  assert.strictEqual(q(cols, '相手方の社名', 'contains', '見本').ok, true);
  assert.strictEqual(q(cols, '名前', 'contains', '定例').view.filter.items[0].col, 'title');
  assert.strictEqual(q([...cols, { id: 'c9', name: '名前', type: 'text' }], '名前', 'contains', '定例').view.filter.items[0].col, 'c9');
  assert.strictEqual(q([{ id: 'title', name: '品名', type: 'title' }], '名前', 'contains', 'x').why, 'no-col');
}));
