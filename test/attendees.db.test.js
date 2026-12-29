/*
 * attendees.db.test.js — 出席者の保存と「議事録」の「参加者」の値（計画 docs/plans/2026-12-28-attendees.md の決めたこと 9〜12）
 * 社名と氏名はどれも作り物
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { tmpDb, jsonTwin } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');
const { meetingMarkdown } = require('../src/mcp/format');
const CS = require('../src/db/claudeSnap');

const T = { timeout: 10000 };
const DAY = '2026-12-28T01:02:03.000Z';
const NOW = () => new Date(DAY);
let n = 0;
const raw = (db, cmd, args, role = 'app') => core.call(db, { role, cmd, args, tx: `${role[0]}:att-${String(++n).padStart(6, '0')}` }, { now: NOW, labels: {} });
const call = (db, cmd, args, role) => { const r = raw(db, cmd, args, role); assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`); return r.result; };
const ATT = { v: 1, them: [{ company: '見本商事', people: ['山田 太郎', '佐藤 花子'] }], us: ['鈴木 一郎'] };
const EMPTY = { v: 1, them: [], us: [] };
const meeting = (db, pageId, attendees, cmd = 'meeting.finalize', more = {}) => call(db, cmd, { pageId, page: { title: titleAt(DAY), blocks: [], createdAt: DAY, date: '2026-12-28', ...(attendees === undefined ? {} : { attendees }), ...more }, segments: [] }, 'main');
const pageOf = (db, id) => call(db, 'page.get', { id }).page;

/** 「議事録」のデータベースと、その読み書き */
function open(t) {
  const { db } = t.open();
  const D = () => call(db, 'pages.list', {}).find((p) => p.minutes).id;
  const got = () => call(db, 'db.get', { id: D() });
  const viewId = () => got().views[0].id;
  return {
    db, D, got, viewId,
    row: (id) => call(db, 'db.view', { id: D(), viewId: viewId(), from: 0, count: 50 }).rows.find((r) => r.id === id),
    set: (id, value) => raw(db, 'row.setCell', { db: D(), id, col: 'c3', value }),
    paste: (id, s) => call(db, 'rows.paste', { db: D(), viewId: viewId(), at: { row: id, col: 'c3' }, grid: [[s]] }),
    cell: (id) => (pageOf(db, id).cells || {}).c3,
  };
}
const using = (fn) => async () => { const t = tmpDb(); try { await fn(open(t)); } finally { t.done(); } };

test('締めと復旧で出席者を持ち、形の違う物はその欄だけを捨てる。JSON の保存も同じ', T, using(async ({ db }) => {
  const cases = [[ATT, ATT], [EMPTY, undefined], ...[null, [], { v: 2 }, { v: 1, them: [{ company: 'a\nb', people: [] }], us: [] }, { v: 1, them: [], us: ['x'.repeat(51)] }].map((v) => [v, undefined])];
  for (const cmd of ['meeting.finalize', 'meeting.recover']) for (const [i, [v, want]] of cases.entries()) {
    const id = `p${cmd.slice(8)}${i}`;
    meeting(db, id, v, cmd);
    assert.deepStrictEqual(pageOf(db, id).attendees, want, `${cmd} ${JSON.stringify(v)}`);
  }
  const j = jsonTwin();
  try {
    for (const [v, want] of cases) assert.deepStrictEqual((await j.call('meeting.finalize', { pageId: 'pj', page: { title: titleAt(DAY), blocks: [], attendees: v }, segments: [] })).attendees, want);
  } finally { j.done(); }
}));

test('要約の書き戻しでは出席者が消えない。題名の控え autoTitle は文字だけを持つ', T, using(({ db }) => {
  meeting(db, 'pa1', ATT);
  const p = pageOf(db, 'pa1');
  p.autoTitle = '見本商事　見本';
  call(db, 'page.put', { page: p, baseRev: p.rev }, 'main');
  const q = pageOf(db, 'pa1');
  assert.deepStrictEqual([q.attendees, q.autoTitle], [ATT, '見本商事　見本']);
  q.autoTitle = 5;
  call(db, 'page.put', { page: q, baseRev: q.rev }, 'main');
  assert.strictEqual(pageOf(db, 'pa1').autoTitle, undefined);
}));

test('一覧の行: 社名と、側の付いた氏名。セルには分からない人だけが残る', T, using((s) => {
  meeting(s.db, 'pa1', { ...ATT, them: [...ATT.them, { company: '見本工業', people: [] }] });
  meeting(s.db, 'pa2');
  assert.ok(s.set('pa1', ['山田 太郎', '佐藤 花子', '鈴木 一郎', '高橋']).ok);
  const r = s.row('pa1');
  assert.deepStrictEqual(r.companies, ['見本商事', '見本工業']);
  assert.deepStrictEqual(r.people, [{ name: '山田 太郎', side: 'them' }, { name: '佐藤 花子', side: 'them' }, { name: '鈴木 一郎', side: 'us' }, { name: '高橋', side: '' }]);
  assert.deepStrictEqual(r.cells.c3, ['山田 太郎', '佐藤 花子', '鈴木 一郎', '高橋']);
  assert.deepStrictEqual(s.cell('pa1'), ['高橋']);
  const e = s.row('pa2');
  assert.deepStrictEqual([e.companies, e.people, e.cells.c3], [undefined, undefined, undefined]);
}));

test('一覧からは、相手方と当社側の人を外せない（空・一括・貼り付け・AI）。11 人以上でも直せる', T, using((s) => {
  const many = { v: 1, them: [{ company: '見本商事', people: Array.from({ length: 12 }, (_, i) => `相手${i}`) }], us: ['鈴木 一郎'] };
  const all = [...many.them[0].people, '鈴木 一郎'];
  meeting(s.db, 'pa1', many);
  const same = () => assert.deepStrictEqual(pageOf(s.db, 'pa1').attendees, many);
  assert.ok(s.set('pa1', [...all, '高橋']).ok);
  assert.deepStrictEqual(s.row('pa1').cells.c3, [...all, '高橋']); same();
  assert.ok(s.set('pa1', null).ok);
  assert.deepStrictEqual(s.row('pa1').cells.c3, all); same();
  assert.strictEqual(call(s.db, 'rows.setCell', { db: s.D(), ids: ['pa1'], col: 'c3', value: ['高橋'] }).changed, 1); same();
  assert.deepStrictEqual(s.paste('pa1', [...all, '田中'].join(', ')), { filled: 1, added: 0, skipped: 0, unread: 0 });
  assert.deepStrictEqual(s.cell('pa1'), ['田中']); same();
  const over = Array.from({ length: 11 }, (_, i) => `他${i}`);
  assert.strictEqual(s.paste('pa1', over.join('、')).unread, 1);
  assert.deepStrictEqual(s.cell('pa1'), ['田中'], '越えた貼り付けは切らずに、前のまま');
  assert.strictEqual(s.set('pa1', over).code, 'bad-args');
  assert.strictEqual(s.set('pa1', ['a\nb']).code, 'bad-args');
  for (const bad of ['あ'.repeat(51), `伊藤、${'あ'.repeat(51)}`]) assert.strictEqual(s.paste('pa1', bad).unread, 1);
  assert.deepStrictEqual(s.cell('pa1'), ['田中'], '使えない氏名を貼っても、前のまま');
  s.paste('pa1', '');
  assert.strictEqual(s.cell('pa1'), undefined); same();
  call(s.db, 'mcp.updateRow', { id: 'pa1', cells: { 参加者: [...all, '伊藤'] } }, 'mcp');
  assert.deepStrictEqual(s.cell('pa1'), ['伊藤']); same();
  assert.strictEqual(raw(s.db, 'mcp.updateRow', { id: 'pa1', cells: { 参加者: over } }, 'mcp').code, 'bad-args');
  const q = require('../src/db/commands').dbQueryRead;
  if (q) assert.ok(JSON.stringify(q(s.db, s.D(), (cols, views) => ({ ok: true, view: { ...views[0] }, pre: null }), NOW().getTime())).includes('相手11'));
}));

test('一覧の値で絞り込める。列を消しても種類を替えても出席者は残り、自分で足したユーザーの列は今までどおり', T, using((s) => {
  meeting(s.db, 'pa1', ATT); meeting(s.db, 'pa2');
  const D = s.D();
  call(s.db, 'view.update', { db: D, viewId: s.viewId(), patch: { filter: { op: 'and', items: [{ col: 'c3', cmp: 'contains', value: '佐藤' }] } } });
  assert.deepStrictEqual(call(s.db, 'db.view', { id: D, viewId: s.viewId(), from: 0, count: 50 }).rows.map((r) => r.id), ['pa1']);
  call(s.db, 'view.update', { db: D, viewId: s.viewId(), patch: { filter: null } });
  call(s.db, 'db.setLock', { db: D, on: false });
  const mine = call(s.db, 'col.add', { db: D, type: 'person', name: '担当' }).col.id;
  assert.ok(raw(s.db, 'row.setCell', { db: D, id: 'pa1', col: mine, value: ['山田 太郎'] }).ok);
  assert.deepStrictEqual(pageOf(s.db, 'pa1').cells[mine], ['山田 太郎']);
  call(s.db, 'col.setType', { db: D, col: 'c3', type: 'text' });
  assert.strictEqual(s.row('pa1').cells.c3, undefined);
  assert.strictEqual(s.row('pa1').people, undefined);
  assert.ok(s.set('pa1', '自由な字').ok);
  assert.strictEqual(s.row('pa1').cells.c3, '自由な字');
  call(s.db, 'col.remove', { db: D, col: 'c3' });
  assert.deepStrictEqual(s.row('pa1').companies, ['見本商事']);
  assert.deepStrictEqual(pageOf(s.db, 'pa1').attendees, ATT);
}));

test('page.setAttendees: 側を付けた人は「分からない人」から移り、同じ値は書かず、空なら欄を消す', T, using((s) => {
  meeting(s.db, 'pa1');
  s.set('pa1', ['山田 太郎', '高橋']);
  assert.strictEqual(call(s.db, 'page.get', { id: 'pa1' }).people, true);
  const put = (attendees, more = {}) => call(s.db, 'page.setAttendees', { id: 'pa1', attendees, ...more });
  assert.deepStrictEqual(put(ATT).attendees, ATT);
  assert.deepStrictEqual(s.cell('pa1'), ['高橋']);
  const rev = pageOf(s.db, 'pa1').rev;
  assert.strictEqual(put(ATT).rev, rev, '同じ値は書かない');
  put(EMPTY, { rest: ['高橋', '山田 太郎'] });   // 元に戻す
  assert.deepStrictEqual([pageOf(s.db, 'pa1').attendees, s.cell('pa1')], [undefined, ['高橋', '山田 太郎']]);
  put(EMPTY, { rest: [] });
  assert.strictEqual(s.cell('pa1'), undefined);
  assert.strictEqual(raw(s.db, 'page.setAttendees', { id: 'pa1', attendees: { v: 1 } }).code, 'bad-args');
  assert.strictEqual(raw(s.db, 'page.setAttendees', { id: 'pa1', attendees: EMPTY, rest: Array.from({ length: 11 }, (_, i) => `x${i}`) }).code, 'bad-args');
  assert.strictEqual(raw(s.db, 'page.setAttendees', { id: 'pa1', attendees: ATT }, 'mcp').code, 'forbidden');
  call(s.db, 'page.setAttendees', { id: 'pa1', attendees: ATT }, 'main');
  const blank = call(s.db, 'page.create', {}).id;
  assert.strictEqual(raw(s.db, 'page.setAttendees', { id: blank, attendees: ATT }).code, 'bad-args');
  call(s.db, 'meeting.begin', { pageId: 'plive', startedAt: NOW().getTime() }, 'main');
  assert.strictEqual(raw(s.db, 'page.setAttendees', { id: 'plive', attendees: ATT }).code, 'bad-args');
  assert.strictEqual(call(s.db, 'page.setAttendees', { id: 'pnone', attendees: ATT }, 'main'), null);
}));

test('名前の直し: 氏名と社名も直し、重なりを片付ける。戻すと戻り、前の控えでは出席者を消さない', T, using((s) => {
  meeting(s.db, 'pa1', { v: 1, them: [{ company: '見木商事', people: ['山口 太郎', '山田 太郎'] }], us: ['鈴木 一郎'] });
  s.set('pa1', ['鈴本 一郎', '高橋']);
  const r = call(s.db, 'mcp.fixNames', { pageId: 'pa1', pairs: [{ from: '見木', to: '見本' }, { from: '山口', to: '山田' }, { from: '鈴本', to: '鈴木' }] }, 'mcp');
  assert.strictEqual(r.counts.people, 3);
  assert.deepStrictEqual(pageOf(s.db, 'pa1').attendees, { v: 1, them: [{ company: '見本商事', people: ['山田 太郎'] }], us: ['鈴木 一郎'] });
  assert.deepStrictEqual(s.cell('pa1'), ['高橋']);
  const [snap] = call(s.db, 'page.claudeSnaps', { id: 'pa1' });
  call(s.db, 'page.claudeRevert', { id: 'pa1', sid: snap.sid });
  assert.deepStrictEqual(pageOf(s.db, 'pa1').attendees.them[0], { company: '見木商事', people: ['山口 太郎', '山田 太郎'] });
  assert.deepStrictEqual(s.cell('pa1'), ['鈴本 一郎', '高橋']);
  const back = CS.restoreOf({ id: 'p', attendees: ATT, blocks: [] }, [], { blocks: [], attrs: {}, segs: [] }, null);
  assert.deepStrictEqual(back.page.attendees, ATT);
}));

test('名前の直しで字数の決まりを越える氏名は、直さずに前のまま', T, using((s) => {
  meeting(s.db, 'pa1', { v: 1, them: [], us: ['鈴木 一郎', '佐藤'] });
  call(s.db, 'mcp.fixNames', { pageId: 'pa1', pairs: [{ from: '鈴木', to: '長'.repeat(49) }, { from: '佐藤', to: '佐東' }] }, 'mcp');
  assert.deepStrictEqual(pageOf(s.db, 'pa1').attendees.us, ['鈴木 一郎', '佐東']);
}));

test('AI の口: 会議の頭に、相手方・当社側・そのほかの行が出る。出席者の無い会議には出ない', T, using((s) => {
  meeting(s.db, 'pa1', ATT); meeting(s.db, 'pa2');
  s.set('pa1', ['高橋 健']);
  const heads = (id) => meetingMarkdown(pageOf(s.db, id), []).text.split('\n').filter((l) => /^- (相手方|当社側|そのほか): /.test(l));
  assert.deepStrictEqual(heads('pa1'), ['- 相手方: 見本商事（山田 太郎、佐藤 花子）', '- 当社側: 鈴木 一郎', '- そのほか: 高橋 健']);
  assert.deepStrictEqual(heads('pa2'), []);
}));
