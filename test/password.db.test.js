/*
 * password.db.test.js — パスワードの列（種類 secret）の DB と AI の側（計画 docs/plans/2026-12-26-password.md のタスク 2・3・6）
 * 値はどれも作り物。暗号の字は src/vault.js で作り、平文の目印がどこにも出ないことを見る。
 */
'use strict';
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sqlite = require('node:sqlite');
const J = require('../src/jsonfile');
const DM = require('../src/dbModel');
const DV = require('../src/dbView');
const core = require('../src/db/core');
const tools = require('../src/mcp/tools');
const { makeVault } = require('../src/vault');
const { mcpDb } = require('./helpers/mcpdb');
const { dir, fakeSafe } = require('./helpers/hc');

const T = { timeout: 60000 };
const MASK = '••••••••';
const PLAIN = 'mihon-目印-42';
const vault = makeVault({ root: path.join(dir(), 'vault'), safeStorage: fakeSafe(), J, platform: 'win32' });
const seal = async (t) => (await vault.seal(t)).value;

// 空の白紙のページを［パスワード管理］にし、行を2つ入れる
async function seed() {
  const m = mcpDb({ only: ['plain1'] });
  const P = m.call('app', 'page.create', {}).id;
  let n = 0;
  const raw = (cmd, args, role = 'app') => { const tx = `${role[0]}:pw-${String(++n).padStart(6, '0')}`; return { ...core.call(m.open(), { role, cmd, args, tx }, { now: () => new Date('2026-12-26T00:00:00.000Z') }), tx }; };
  const made = raw('page.toDb', { id: P, preset: 'passwords' });
  assert.ok(made.ok, made.code);
  const cipher = await seal(PLAIN);
  const add = (title, cells) => raw('row.add', { db: P, title, cells }).result.id;   // データベースの行の題名（D77 の外）
  const r1 = add('勤怠管理', { c1: 'https://kintai.example.com', c2: 'sato01', c3: cipher });
  const r2 = add('経費精算', { c2: 'sato' });
  const cellsOf = (id) => JSON.parse(m.open().prepare('select attrs from blocks where id = ?').get(id).attrs).cells;
  return { m, P, r1, r2, cipher, raw, made, add, cellsOf };
}
const ok = (r) => { assert.ok(r.ok, r.code); return r; };

test('PW-2: 値は暗号の字だけ。平文・形の違う字は断る。見せる字はいつも8つの点。検索の欄に入らない', async () => {
  const col = { id: 'c3', name: 'パスワード', type: 'secret' };
  const c = await seal(PLAIN);
  assert.ok(DM.colOk(col));
  assert.strictEqual(DM.cellOf(col, c), c);
  assert.strictEqual(DM.cellOf(col, null), null);
  for (const x of [PLAIN, 'NV1.x', `${c}\n`, `${c} `, 5, true, [c], {}]) assert.throws(() => DM.cellOf(col, x), { code: 'bad-args' }, String(x));
  assert.strictEqual(DM.fmtCell(col, c), MASK);
  assert.strictEqual(DM.fmtCell(col, await seal('a'.repeat(400))), MASK, '長さが分かる');
  assert.strictEqual(DM.fmtCell(col, null), '');
  assert.strictEqual(DM.foldCells([col], { c3: c }), '');
  assert.throws(() => DM.newCol('secret', '', []), { code: 'bad-args' });
  const text = { id: 'c9', name: 'メモ', type: 'text' };
  assert.throws(() => DM.convertCell(col, text, c), { code: 'bad-args' });
  assert.throws(() => DM.convertCell(text, col, PLAIN), { code: 'bad-args' });
});

test('PW-2: 絞り込みは「空」「空でない」だけ。並べ替えとグループには使えず、集計は件数だけ', async () => {
  const cols = [{ id: 'title', name: '名前', type: 'title' }, { id: 'c3', name: 'パスワード', type: 'secret' }];
  const base = DV.defaultView('v1', 'table', cols);
  const n = DV.normalizeView({ ...base, sort: [{ col: 'c3', dir: 'asc' }], group: { col: 'c3' }, filter: { op: 'and', items: [{ col: 'c3', cmp: 'contains', value: 'a' }, { col: 'c3', cmp: 'notEmpty' }] }, agg: { c3: 'unique' } }, cols);
  assert.deepStrictEqual([n.view.sort, n.view.group, n.view.filter.items, n.view.agg], [[], null, [{ col: 'c3', cmp: 'notEmpty' }], {}]);
  assert.deepStrictEqual(DV.AGG_KINDS(cols[1]), ['count', 'empty', 'filled', 'emptyPct', 'filledPct']);
  const rows = [{ id: 'a', ord: 'a', title: 'x', cells: { c3: await seal(PLAIN) } }, { id: 'b', ord: 'b', title: 'y', cells: {} }];   // データベースの行の題名（D77 の外）
  assert.deepStrictEqual(DV.applyView(rows, n.view, cols, { now: 0 }).order.map((o) => o.id), ['a']);
  assert.deepStrictEqual(DV.applyView(rows, base, cols, { now: 0, q: '•' }).order, [], '伏せ字で見つかる');
  assert.deepStrictEqual(DV.applyView(rows, base, cols, { now: 0, q: 'NV1' }).order, []);
});

test('PW-6: ［パスワード管理］の列とビューと題名。Ctrl+Z で白紙に戻り、やり直しでまた表になる。知らない形は断る', T, async () => {
  const { m, raw } = await seed();
  try {
    const P = m.call('app', 'page.create', {}).id;
    const row = () => m.open().prepare('select text, attrs from blocks where id = ?').get(P);
    assert.strictEqual(raw('page.toDb', { id: P, preset: 'money' }).code, 'bad-args');
    const r = ok(raw('page.toDb', { id: P, preset: 'passwords' }));
    assert.strictEqual(r.result.page.title, 'パスワード管理');
    const a = JSON.parse(row().attrs);
    assert.deepStrictEqual(a.cols.map((c) => [c.name, c.type]), [['サービス名', 'title'], ['カテゴリ', 'select'], ['URL', 'url'], ['ログイン ID', 'text'], ['パスワード', 'secret'], ['二段階認証', 'check'], ['最後に変えた日', 'date']]);
    assert.ok(a.cols.every(DM.colOk));
    assert.deepStrictEqual(a.cols[1].opts.map((o) => o.name), ['社内', '社外', 'その他']);
    // カテゴリで分ける（グループ）・絞り込む
    const [o1, o2] = a.cols[1].opts;
    const rows = [['a', o1.id], ['b', o2.id], ['c', o1.id], ['d', null]].map(([id, v]) => ({ id, ord: id, title: id, cells: v ? { c6: v } : {} }));   // データベースの行の題名（D77 の外）
    const by = (over) => DV.applyView(rows, DV.normalizeView({ ...a.views[0], ...over }, a.cols).view, a.cols, { now: 0 });
    assert.deepStrictEqual(by({ filter: { op: 'and', items: [{ col: 'c6', cmp: 'any', value: [o1.id] }] } }).order.map((o) => o.id), ['a', 'c']);
    assert.deepStrictEqual(by({ group: { col: 'c6' } }).groups.map((g) => [g.key, g.count]), [[o1.id, 2], [o2.id, 1], ['o3', 0], ['', 1]]);
    assert.deepStrictEqual(a.views.map((v) => [v.name, v.layout]), [['すべて', 'table']]);
    const back = ok(raw('edit.revert', { pageId: P, steps: [r.tx] }));
    assert.deepStrictEqual([JSON.parse(row().attrs).kind, row().text], ['blank', '']);
    ok(raw('edit.revert', { pageId: P, steps: [back.tx] }));
    assert.deepStrictEqual([JSON.parse(row().attrs).kind, row().text], ['database', 'パスワード管理']);
    // 題名のあるページは、その題名のまま
    const Q = m.call('app', 'page.create', {}).id;
    ok(raw('page.setTitle', { id: Q, title: '部の台帳' }));   // データベースの行の題名（D77 の外）
    assert.strictEqual(ok(raw('page.toDb', { id: Q, preset: 'passwords' })).result.page.title, '部の台帳');
  } finally { m.done(); }
});

test('PW-2: 平文を書けない・列を足せない・種類を替えられない・貼り付けは飛ばす・コメントは断る', T, async () => {
  const { m, P, r1, raw, cipher, cellsOf } = await seed();
  try {
    assert.strictEqual(raw('row.setCell', { db: P, id: r1, col: 'c3', value: PLAIN }).code, 'bad-args');
    assert.strictEqual(raw('row.add', { db: P, title: 'x', cells: { c3: PLAIN } }).code, 'bad-args');   // データベースの行の題名（D77 の外）
    assert.strictEqual(raw('col.add', { db: P, type: 'secret' }).code, 'bad-args');
    for (const cmd of ['col.setType', 'col.typeCheck']) assert.strictEqual(raw(cmd, { db: P, col: 'c3', type: 'text' }).code, 'bad-args', cmd);
    assert.strictEqual(raw('col.setType', { db: P, col: 'c2', type: 'secret' }).code, 'bad-args');
    assert.strictEqual(raw('cmt.add', { db: P, id: r1, col: 'c3', text: 'x' }).code, 'bad-args');
    const p = ok(raw('rows.paste', { db: P, viewId: 'v1', at: { row: r1, col: 'c2' }, grid: [['tanaka', PLAIN, 'はい']] })).result;
    assert.deepStrictEqual([p.filled, p.skipped], [2, 1]);
    assert.deepStrictEqual([cellsOf(r1).c2, cellsOf(r1).c3, cellsOf(r1).c4], ['tanaka', cipher, true]);
  } finally { m.done(); }
});

test('PW-2: 替えた値を Ctrl+Z で戻せる。ページの複製は暗号のまま写す。テンプレートには写さない', T, async () => {
  const { m, P, r1, raw, cipher, cellsOf } = await seed();
  try {
    const b = await seal('次の値');
    const s = ok(raw('row.setCell', { db: P, id: r1, col: 'c3', value: b }));
    assert.strictEqual(cellsOf(r1).c3, b);
    ok(raw('edit.revert', { pageId: P, steps: [s.tx] }));
    assert.strictEqual(cellsOf(r1).c3, cipher);
    const dup = ok(raw('page.duplicate', { id: P })).result;
    const kids = m.open().prepare("select attrs from blocks where type = 'row' and parent_id = ?").all(dup.id).map((r) => JSON.parse(r.attrs).cells.c3);
    assert.ok(kids.includes(cipher), JSON.stringify(dup.id));
    const t = ok(raw('tpl.add', { db: P, title: '型' })).result.id;   // データベースの行の題名（D77 の外）
    const at = JSON.parse(m.open().prepare('select attrs from blocks where id = ?').get(t).attrs);
    m.open().prepare('update blocks set attrs = ? where id = ?').run(JSON.stringify({ ...at, cells: { c2: 'id', c3: cipher } }), t);
    const made = ok(raw('row.fromTpl', { db: P, id: t })).result.id;
    assert.deepStrictEqual(cellsOf(made), { c2: 'id' });
  } finally { m.done(); }
});

test('PW-3: AI の読むどの道具の答えにも、平文も暗号の字も出ない（8つの点だけ）。書くのも空にするのも断る', T, async () => {
  const { m, P, r1, cipher, cellsOf } = await seed();
  try {
    const call = (name, args = {}) => tools.callTool(name, args, { sqlite, dataDir: m.dataDir, now: () => new Date('2026-12-26T03:00:00.000Z'), write: async (cmd, args2) => m.call('mcp', cmd, args2) });
    const reads = [['query_database', { database: P }], ['query_database', { database: P, filters: [{ column: 'パスワード', op: 'notEmpty' }] }],
      ['query_database', { database: P, sort: [{ column: 'パスワード', dir: 'asc' }] }], ['query_database', { database: P, filters: [{ column: 'パスワード', op: 'contains', value: 'a' }] }],
      ['get_meeting', { id: P }], ['get_meeting', { id: r1 }], ['get_meetings', { ids: [P, r1] }], ['get_comments', { row: r1 }],
      ['search_passages', { query: '勤怠管理' }], ['search_passages', { query: 'NV1' }], ['list_meetings', {}], ['list_action_items', {}]];
    let seen = 0;
    for (const [name, args] of reads) {
      const r = call(name, args);
      const s = JSON.stringify(r);
      assert.ok(!s.includes('NV1.') && !s.includes(cipher) && !s.includes(PLAIN), `${name}: ${s.slice(0, 300)}`);
      if (s.includes(MASK)) seen += 1;
    }
    assert.ok(seen >= 3, `伏せ字の出た道具 ${seen}`);
    assert.ok(JSON.stringify(call(...reads[3])).includes('その列では使えない条件です'));
    for (const v of ['new-pass', cipher, null]) {
      assert.throws(() => m.call('mcp', 'mcp.updateRow', { id: r1, cells: { パスワード: v } }), /bad-args/);
      assert.throws(() => m.call('mcp', 'mcp.addRow', { db: P, title: 'x', cells: { パスワード: v } }), /bad-args/);   // データベースの行の題名（D77 の外）
    }
    assert.strictEqual(cellsOf(r1).c3, cipher);
  } finally { m.done(); }
});

test('PW-2: AI の変更を戻しても、後から替えたパスワードは古い値に戻らない', T, async () => {
  const { restoreOf } = require('../src/db/claudeSnap');
  const cols = [{ id: 'title', name: '名前', type: 'title' }, { id: 'c2', name: 'ID', type: 'text' }, { id: 'c3', name: 'パスワード', type: 'secret' }];
  const [a, b] = [await seal('古い'), await seal('新しい')];
  const back = (now, was) => restoreOf({ blocks: [], cells: now }, [], { cells: was }, cols).page.cells;
  assert.deepStrictEqual(back({ c2: 'x', c3: b }, { c2: 'y', c3: a }), { c2: 'y', c3: b });
  assert.deepStrictEqual(back({ c2: 'x', c3: b }, { c2: 'y' }), { c2: 'y', c3: b }, '控えの後に入れた値を消した');
  assert.deepStrictEqual(back({ c2: 'x' }, { c2: 'y', c3: a }), { c2: 'y' }, '消した値が戻った');
});

test('PW-3: 平文は、データのフォルダのどのファイルにも残らない', T, async () => {
  const { m } = await seed();
  try {
    m.close();
    const files = fs.readdirSync(m.dataDir, { recursive: true }).map((f) => path.join(m.dataDir, String(f))).filter((f) => fs.statSync(f).isFile());
    assert.ok(files.length);
    for (const f of files) assert.ok(!fs.readFileSync(f).includes(Buffer.from(PLAIN)), f);
  } finally { m.done(); }
});
