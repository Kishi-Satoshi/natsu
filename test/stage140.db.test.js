/*
 * stage140.db.test.js — 0.14.0 の DB の命令と照らし（計画 docs/plans/2026-10-26-140.md の Task EB-2・EK-2・MB-2）
 * 自分の操作を後ろから当てて戻す命令 edit.revert（後から変わっていたら stale・main の行とほかのページの行は戻さない・鍵の間は locked・
 * ページの行は memo・memoDoc だけ戻す: R60）・文字の飾り rich の保存と照らし（色は決まった9色で1つの区切りに1つ・リンクは決まった頭・
 * コードとリンクは同じ区切りに持てない）・口の答えの changed（変えたときだけ・送り直しも: R59・R75）・preload の onEditStep。
 * EK-2: 貼り付けの命令 block.paste（1つの命令・2,000 行まで・頭で貼ると上に足す: BQ30 (a)・入れ子: R66）と blocks.remove・move・duplicate・turnInto・setColor（R65）。
 * MB-2: メモの行を保存する命令 page.setMemoDoc（memo と fold を memoPlain で作り直す・1回で元に戻る・要約の欄の命令にしない: R74）・page.setMemo の断り・
 *   雛形と締めの memoDoc・メモと要約の歩みを混ぜた edit.revert の断り（R76）・読む所（MCP・検索・書き出し）は同じ素の文字。
 * 一時の DB（helpers/dbtmp.js）で core.call を本当に呼ぶ。口の答えは server.js を本当に起こして見る。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const sqlite = require('node:sqlite');
const { MessageChannel } = require('node:worker_threads');
const { tmpDb, tmpData, samplePage, electronShape } = require('./helpers/dbtmp');
const core = require('../src/db/core');
const C = require('../src/db/commands');
const { applyOps } = require('../src/db/ops');
const R = require('../src/pagerules');
const BT = require('../src/blockTree');
const RT = require('../src/richText');

// 時計は命令ごとに進める（戻した後の updatedAt が「今」かを見る）
let clock = Date.parse('2026-10-29T01:00:00.000Z');
const now = () => new Date(clock);
const tick = () => { clock += 60000; return new Date(clock).toISOString(); };
let n = 0;
const txOf = (role) => `${role[0]}:eb2-${String(++n).padStart(6, '0')}`;
const call = (db, cmd, args, role = 'app', tx = txOf(role)) => ({ ...core.call(db, { role, cmd, args, tx }, { now, labels: {} }), tx });
const get = (db, id = 'pa1') => call(db, 'page.get', { id }).result.page;
const raw = (db, id = 'pa1') => C.readRawPage(db, id);
const oplogN = (db) => db.prepare('select count(*) as c from oplog').get().c;
const opsOf = (db, tx) => JSON.parse(db.prepare('select ops from oplog where tx = ?').get(tx).ops);
const revert = (db, steps, pageId = 'pa1', role = 'app') => call(db, 'edit.revert', { pageId, steps }, role);
const find = (page, id) => BT.locate(page.blocks, id);
const T = { timeout: 5000 };

function withDb(fn, patch = {}, more = []) {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed({ ...page, ...patch }, segments);
    for (const p of more) t.seed(p, []);
    return fn(db, t);
  } finally { t.done(); }
}

// ページの中身の比べ（updatedAt・citeStat・summaryEdited・rev は除く。R60: 戻さない・作り直す欄。画面に添える routeText・qualityView も除く）
const body = (p) => { const o = structuredClone(p); for (const k of ['updatedAt', 'citeStat', 'summaryEdited', 'rev', 'routeText', 'sttText', 'qualityView']) delete o[k]; return o; };

// ---------------------------------------------------------------- 前提 P2・P3・P8
test('EB-2・P2: 文のある行の頭の block.split（上に空の行）の後の edit.revert で、空の行が消え、今の行は前と同じ（ID・担当・期限・出典も）', T, () => withDb((db) => {
  const before = get(db);
  tick();
  const s = call(db, 'block.split', { pageId: 'pa1', blockId: 'b4', text: before.blocks[3].text, at: 0 });
  assert.strictEqual(s.ok, true, s.code);
  assert.strictEqual(get(db).blocks.length, before.blocks.length + 1);
  tick();
  const r = revert(db, [s.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(body(get(db)), body(before));
  assert.deepStrictEqual(r.result.page.blocks.map((b) => b.id), before.blocks.map((b) => b.id));
}));

test('EB-2・P3: Enter の後に同じ文の block.update が来ても、何も書かず changed も無い（1回の Enter は1歩）', T, () => withDb((db) => {
  const s = call(db, 'block.split', { pageId: 'pa1', blockId: 'b2', text: '来月の予算案の作成を担当Aが進める', at: 4 });
  assert.strictEqual(s.ok, true, s.code);
  assert.ok(s.changed, '分割に changed が無い');
  const u = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '来月の予' } });
  assert.strictEqual(u.ok, true, u.code);
  assert.strictEqual(u.changed, undefined, '同じ文の保存が歩みになった');
  assert.deepStrictEqual(opsOf(db, u.tx), []);
}));

test('EB-2・P8: AI の見出しをテキストにした turnInto の edit.revert で aiHeading・citeState も前と同じ', T, () => withDb((db) => {
  const before = get(db);
  const t = call(db, 'block.turnInto', { pageId: 'pa1', blockId: 'b1', type: 'paragraph' });
  assert.strictEqual(t.ok, true, t.code);
  const mid = find(get(db), 'b1').b;
  assert.deepStrictEqual([mid.type, mid.aiHeading, mid.citeState], ['paragraph', true, 'manual']);
  const r = revert(db, [t.tx]);
  assert.strictEqual(r.ok, true, r.code);
  const b1 = find(get(db), 'b1').b;
  assert.deepStrictEqual([b1.type, b1.level, b1.aiHeading, b1.citeState], ['heading', 2, undefined, undefined]);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

// ---------------------------------------------------------------- 1つずつ戻す・やり直す（F100）
const STEPS = [
  ['block.split', { pageId: 'pa1', blockId: 'b2', text: '来月の予算案の作成を担当Aが進める', at: 5 }],
  ['block.merge', { pageId: 'pa1', blockId: 'b3', text: '了解' }],
  ['block.turnInto', { pageId: 'pa1', blockId: 'b5', type: 'numbered' }],
  ['block.duplicate', { pageId: 'pa1', blockId: 'b4' }],
  ['block.move', { pageId: 'pa1', blockId: 'b1', afterId: 'b4' }],
  ['block.remove', { pageId: 'pa1', blockId: 'b6' }],
  ['block.setAction', { pageId: 'pa1', blockId: 'b4', assignee: '担当B', dueRaw: '来週の金曜' }],
  ['block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '直した要点の文をここに書いた' } }],
];
test('EB-2・F100: split・merge・turnInto・duplicate・move・remove・setAction・update を1つずつ edit.revert → 前と同じ（updatedAt は今・citeStat は作り直し）。戻した tx をもう一度戻すとやり直し', T, () => {
  for (const [cmd, args] of STEPS) withDb((db) => {
    const before = get(db);
    tick();
    const s = call(db, cmd, args);
    assert.strictEqual(s.ok, true, `${cmd} ${s.code}`);
    const after = get(db);
    assert.notDeepStrictEqual(body(after), body(before), `${cmd}: 何も変わっていない`);
    const n0 = oplogN(db);
    const at = tick();
    const r = revert(db, [s.tx]);
    assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`);
    assert.ok(r.changed, `${cmd}: 戻したのに changed が無い`);
    assert.strictEqual(oplogN(db), n0 + 1, `${cmd}: oplog が1行でない`);
    const back = get(db);
    assert.deepStrictEqual(body(back), body(before), `${cmd}: 戻した形が前と違う`);
    assert.deepStrictEqual(body(r.result.page), body(before), `${cmd}: 答えのページ`);
    assert.strictEqual(back.updatedAt, at, `${cmd}: updatedAt が今の時刻でない`);
    assert.deepStrictEqual(back.citeStat, { ...before.citeStat, ...R.citeStatOf(back.blocks) }, `${cmd}: citeStat を作り直していない`);
    const again = revert(db, [r.tx]);
    assert.strictEqual(again.ok, true, `${cmd}: やり直し ${again.code}`);
    assert.deepStrictEqual(body(get(db)), body(after), `${cmd}: やり直した形が直した後と違う`);
  });
});

test('EB-2・P5 ‡131: 入れ子の字下げと子ごとの削除が edit.revert で戻る（親と子の並び・子孫の行も）', T, () => {
  const kid = (id, o = {}) => ({ id, type: 'bullet', text: `${id}の行の文です`, citeState: 'manual', cites: [], ...o });
  const blocks = [kid('x'), kid('a', { children: [kid('a1'), kid('a2', { children: [kid('a21')] })] }), kid('y')];
  withDb((db) => {
    const before = get(db);
    const i = call(db, 'block.indent', { pageId: 'pa1', blockId: 'a', dir: 'in' });
    assert.strictEqual(i.ok, true, i.code);
    assert.deepStrictEqual(find(get(db), 'a').parent && find(get(db), 'a').parent.id, 'x');
    const d = call(db, 'block.remove', { pageId: 'pa1', blockId: 'x' });
    assert.strictEqual(d.ok, true, d.code);
    assert.strictEqual(find(get(db), 'a21'), null);
    assert.strictEqual(revert(db, [d.tx]).ok, true);
    assert.strictEqual(find(get(db), 'a21').parent.id, 'a2');
    assert.strictEqual(revert(db, [i.tx]).ok, true);
    assert.deepStrictEqual(body(get(db)), body(before));
  }, { blocks });
});

test('EB-2: 1つの歩みに2つの tx（記法の変換＋下に行を足す）を渡すと、新しい順に後ろから当てて1回で戻る（oplog は1行）', T, () => withDb((db) => {
  const before = get(db);
  const a = call(db, 'block.turnInto', { pageId: 'pa1', blockId: 'b5', type: 'divider' });
  assert.deepStrictEqual([a.ok, a.code], [false, 'bad-args']);   // 文のある行は区切り線にできない（EQ16 (a)）
  const t = call(db, 'block.turnInto', { pageId: 'pa1', blockId: 'b5', type: 'quote' });
  const ins = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b5', type: 'bullet' });
  assert.ok(t.ok && ins.ok);
  const n0 = oplogN(db);
  const r = revert(db, [t.tx, ins.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(oplogN(db), n0 + 1);
  assert.deepStrictEqual(body(get(db)), body(before));
  for (const bad of [[], [t.tx, t.tx], Array.from({ length: 51 }, (_, k) => `a:many-${String(k).padStart(6, '0')}`), ['x']]) {
    assert.deepStrictEqual([revert(db, bad).ok, revert(db, bad).code], [false, 'bad-args'], JSON.stringify(bad).slice(0, 40));
  }
}));

// ---------------------------------------------------------------- 後から変わっていたら戻さない（F100）
test('EB-2・F100: 後から main の page.put（再生成）が入った行の歩みは stale で、何も変わらない', T, () => withDb((db) => {
  const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '人が直した要点の文です' } });
  assert.strictEqual(s.ok, true, s.code);
  const p = get(db);
  const put = call(db, 'page.put', { page: { ...p, blocks: p.blocks.map((b) => (b.id === 'b2' ? { ...b, text: '作り直した要点の文です' } : b)) }, baseRev: p.rev }, 'main');
  assert.strictEqual(put.ok, true, put.code);
  const was = JSON.stringify(raw(db));
  const n0 = oplogN(db);
  const r = revert(db, [s.tx]);
  assert.deepStrictEqual([r.ok, r.code, r.retry], [false, 'stale', false]);
  assert.strictEqual(JSON.stringify(raw(db)), was, '中途半端に戻した');
  assert.strictEqual(oplogN(db), n0, '断った命令が oplog に残った');
}));

test('EB-2・F100: 文字起こしを直した後の出典の付け直し（segment.update）が入った行の歩みは stale で、何も変わらない', T, () => withDb((db) => {
  const s = call(db, 'block.duplicate', { pageId: 'pa1', blockId: 'b2' });
  assert.strictEqual(s.ok, true, s.code);
  const copy = s.result.blockId;
  const c0 = find(get(db), copy).b.cites;
  const u = call(db, 'segment.update', { pageId: 'pa1', segId: 's2', patch: { text: '予算の話は別の日にすることにしました' } });
  assert.strictEqual(u.ok, true, u.code);
  assert.notDeepStrictEqual(find(get(db), copy).b.cites, c0, '付け直しで出典が変わっていない（場面が空振り）');
  const was = JSON.stringify(raw(db));
  const r = revert(db, [s.tx]);
  assert.deepStrictEqual([r.ok, r.code], [false, 'stale']);
  assert.strictEqual(JSON.stringify(raw(db)), was);
}));

// ---------------------------------------------------------------- 戻せるのは自分の行だけ・鍵
test('EB-2: main の行・ほかのページの行・知らない tx・戻せない命令の tx は bad-args、main の役の edit.revert は forbidden', T, () => {
  const other = { ...samplePage('pa2').page, blocks: [{ id: 'q1', type: 'bullet', text: 'ほかのページの要点の文です', cites: [] }] };
  withDb((db) => {
    const before = JSON.stringify(raw(db));
    const m = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: 'main が直した要点の文です' } }, 'main');
    assert.strictEqual(m.ok, true, m.code);
    const mid = JSON.stringify(raw(db));
    assert.notStrictEqual(mid, before);
    assert.deepStrictEqual([revert(db, [m.tx]).ok, revert(db, [m.tx]).code], [false, 'bad-args'], 'main の行を戻した');
    const o = call(db, 'block.update', { pageId: 'pa2', blockId: 'q1', patch: { text: 'ほかのページで直した文です' } });
    assert.strictEqual(o.ok, true, o.code);
    const r2 = revert(db, [o.tx]);
    assert.deepStrictEqual([r2.ok, r2.code], [false, 'bad-args'], 'ほかのページの tx を通した');
    assert.strictEqual(find(get(db, 'pa2'), 'q1').b.text, 'ほかのページで直した文です');
    assert.deepStrictEqual([revert(db, ['a:no-such-tx-0001']).code], ['bad-args']);
    // 利用者が付け直した題名（D77。戻せない命令の tx の見本）
    const title = call(db, 'page.setTitle', { id: 'pa1', title: '直した題' });
    assert.deepStrictEqual([revert(db, [title.tx]).code], ['bad-args'], '戻せない命令を戻した');
    const mine = call(db, 'block.update', { pageId: 'pa1', blockId: 'b5', patch: { text: '自分で直した要点の文です' } });
    assert.deepStrictEqual([revert(db, [mine.tx], 'pa1', 'main').code], ['forbidden']);
    assert.strictEqual(JSON.stringify(raw(db).blocks.find((b) => b.id === 'b2')), JSON.stringify(JSON.parse(mid).blocks.find((b) => b.id === 'b2')));
  }, {}, [other]);
});

test('EB-2: 同じ tx の edit.revert を2回送ると1回だけ戻る（dup）。要約の欄の鍵の間は locked で何も変えない', T, () => withDb((db) => {
  const before = get(db);
  const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '直した要点の文をここに書いた' } });
  const tx = txOf('app');
  const r1 = call(db, 'edit.revert', { pageId: 'pa1', steps: [s.tx] }, 'app', tx);
  const n0 = oplogN(db);
  const r2 = call(db, 'edit.revert', { pageId: 'pa1', steps: [s.tx] }, 'app', tx);
  assert.deepStrictEqual([r1.ok, r2.ok, r2.dup], [true, true, true]);
  assert.strictEqual(oplogN(db), n0, '送り直しが新しい命令として効いた');
  assert.deepStrictEqual(body(get(db)), body(before));
  assert.deepStrictEqual(body(r2.result.page), body(before));
  // 鍵: 直した後に要約待ちになったページ
  const s2 = call(db, 'block.update', { pageId: 'pa1', blockId: 'b5', patch: { text: '鍵の前に直した要点の文です' } });
  const p = get(db);
  assert.strictEqual(call(db, 'page.put', { page: { ...p, summaryWait: true }, baseRev: p.rev }, 'main').ok, true);
  const was = JSON.stringify(raw(db));
  const r3 = revert(db, [s2.tx]);
  assert.deepStrictEqual([r3.ok, r3.code], [false, 'locked']);
  assert.strictEqual(JSON.stringify(raw(db)), was);
}));

// ---------------------------------------------------------------- T4b
test('EB-2: T4b: 控えに後の oplog（edit.revert を含む）を前へ当て直すと今の表と同じ', T, async () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed(page, segments);
    const to = path.join(t.dir, 'copy-1.db');
    await sqlite.backup(db, to);
    const copy = new sqlite.DatabaseSync(to);
    try {
      const k = db.prepare('select coalesce(max(seq), 0) s from oplog').get().s;
      const steps = STEPS.map(([cmd, args]) => { const r = call(db, cmd, args); assert.strictEqual(r.ok, true, `${cmd} ${r.code}`); return r.tx; });
      const back = revert(db, [steps[7]]);
      const back2 = revert(db, [steps[5]]);
      assert.ok(back.ok && back2.ok, `${back.code} ${back2.code}`);
      assert.strictEqual(revert(db, [back.tx]).ok, true);
      const rows = db.prepare('select ops from oplog where seq > ? order by seq').all(k).map((r) => JSON.parse(r.ops));
      for (const o of rows) applyOps(copy, o, 'forward');
      const dump = (c) => [
        c.prepare('select id, type, page_id, parent_id, ord, text, rich, attrs, fold, rev, created_at, updated_at, trashed_at from blocks order by id').all(),
        c.prepare('select page_id, id, n, at_ms, duration_ms, text, fold, failed, extra from segments order by page_id, id').all(),
      ].map((list) => list.map((r) => ({ ...r })));
      assert.deepStrictEqual(dump(copy), dump(db));
    } finally { copy.close(); }
  } finally { t.done(); }
});

// ---------------------------------------------------------------- 文字の飾り（F101・SEC2）
test('EB-2・F101: block.update の patch.rich が保存され、text は rich から作られる。rich の行に text だけ → bad-args', T, () => withDb((db) => {
  const rich = [{ t: '来月の', m: ['b'] }, { t: '予算案', m: [['color', 'red']] }, { t: 'の作成', m: [] }];
  const r = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { rich } });
  assert.strictEqual(r.ok, true, r.code);
  const b2 = find(get(db), 'b2').b;
  assert.deepStrictEqual(b2.rich, [{ t: '来月の', m: ['b'] }, { t: '予算案', m: [['color', 'red']] }, { t: 'の作成', m: [] }]);
  assert.strictEqual(b2.text, '来月の予算案の作成');
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b2').text, '来月の予算案の作成');
  const was = JSON.stringify(raw(db));
  const t = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '飾りを捨てる文' } });
  assert.deepStrictEqual([t.ok, t.code], [false, 'bad-args'], 'rich の行に text だけの直しを通した');
  assert.strictEqual(JSON.stringify(raw(db)), was);
  // 飾りを全部外した rich は行に rich を持たない
  const plain = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { rich: [{ t: '飾りの無い文', m: [] }] } });
  assert.strictEqual(plain.ok, true, plain.code);
  assert.deepStrictEqual([find(get(db), 'b2').b.rich, find(get(db), 'b2').b.text], [undefined, '飾りの無い文']);
  assert.strictEqual(call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '飾りの無い行は文だけで直せる' } }).ok, true);
}));

test('EB-2・F101・SEC2・BQ3: 色が COLORS に無い・1つの区切りに color と bg の両方か同じ種類の2つ・javascript: のリンク・code と link が同じ区切り → bad-args', T, () => withDb((db) => {
  const try1 = (m) => call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { rich: [{ t: '要点', m }] } });
  for (const m of [[['color', 'red']], [['bg', 'yellow']], ['b', 'code'], [['link', 'https://example.invalid/']], ['i', ['link', 'natsu://page/p1']]]) {
    assert.strictEqual(try1(m).ok, true, JSON.stringify(m));
  }
  const was = JSON.stringify(raw(db));
  for (const m of [[['color', '#ff0000']], [['bg', 'cyan']], [['color', 'red'], ['bg', 'yellow']], [['color', 'red'], ['color', 'blue']], [['bg', 'red'], ['bg', 'red']],
    [['link', 'javascript:alert(1)']], [['link', 'JavaScript:alert(1)']], ['code', ['link', 'https://example.invalid/']]]) {
    const r = try1(m);
    assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], JSON.stringify(m));
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
  // main の書き戻し（page.put）も同じ照らし（全部の役）
  const p = get(db);
  const bad = { ...p, blocks: p.blocks.map((b) => (b.id === 'b5' ? { ...b, rich: [{ t: b.text, m: [['color', 'red'], ['bg', 'red']] }] } : b)) };
  assert.deepStrictEqual([call(db, 'page.put', { page: bad, baseRev: p.rev }, 'main').code], ['bad-args']);
}));

test('EB-2・F101: block.merge に rich を渡すと今の行の飾りが前の行の後ろに残る。block.split に rich を渡すと同じ位置で分かれる。rich の文と text が違えば bad-args', T, () => withDb((db) => {
  const m = call(db, 'block.merge', { pageId: 'pa1', blockId: 'b3', text: '了解', rich: [{ t: '了', m: ['b'] }, { t: '解', m: [] }] });
  assert.strictEqual(m.ok, true, m.code);
  const b2 = find(get(db), 'b2').b;
  assert.strictEqual(b2.text, '来月の予算案の作成を担当Aが進める了解');
  assert.deepStrictEqual(b2.rich, [{ t: '来月の予算案の作成を担当Aが進める', m: [] }, { t: '了', m: ['b'] }, { t: '解', m: [] }]);
  const s = call(db, 'block.split', { pageId: 'pa1', blockId: 'b5', text: '次回は来週', at: 2, rich: [{ t: '次回', m: ['b'] }, { t: 'は来週', m: ['i'] }] });
  assert.strictEqual(s.ok, true, s.code);
  const p = get(db);
  assert.deepStrictEqual([find(p, 'b5').b.text, find(p, 'b5').b.rich], ['次回', [{ t: '次回', m: ['b'] }]]);
  assert.deepStrictEqual([find(p, s.result.blockId).b.text, find(p, s.result.blockId).b.rich], ['は来週', [{ t: 'は来週', m: ['i'] }]]);
  const plainTail = call(db, 'block.split', { pageId: 'pa1', blockId: 'b6', text: '議事録を共有', at: 3, rich: [{ t: '議事録', m: ['u'] }, { t: 'を共有', m: [] }] });
  assert.strictEqual(find(get(db), plainTail.result.blockId).b.rich, undefined, '飾りの無い後ろの行に rich が残った');
  const was = JSON.stringify(raw(db));
  for (const [cmd, args] of [['block.split', { pageId: 'pa1', blockId: 'b4', text: '見積書', at: 1, rich: [{ t: '別の文', m: ['b'] }] }],
    ['block.merge', { pageId: 'pa1', blockId: 'b4', text: '見積書', rich: [{ t: '見積', m: ['b'] }] }],
    ['block.split', { pageId: 'pa1', blockId: 'b4', text: '見積書', at: 1, rich: [{ t: '見積書', m: [['color', 'cyan']] }] }]]) {
    const r = call(db, cmd, args);
    assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], cmd);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
  // 戻すと飾りも前の形
  assert.strictEqual(revert(db, [s.tx]).ok, true);
  assert.deepStrictEqual([find(get(db), 'b5').b.text, find(get(db), 'b5').b.rich], ['次回は来週の同じ時間に集まることにした', undefined]);
}));

test('EB-2: blocks.setColor（1つの行でも）は oplog 1行で行の色を付け・外し、edit.revert で戻る。知らない色・無い行 → bad-args', T, () => withDb((db) => {
  const before = get(db);
  const r = call(db, 'blocks.setColor', { pageId: 'pa1', ids: ['b2'], color: 'red' });
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(find(get(db), 'b2').b.color, 'red');
  const two = call(db, 'blocks.setColor', { pageId: 'pa1', ids: ['b2', 'b5'], color: 'yellow_bg' });
  assert.strictEqual(two.ok, true, two.code);
  assert.deepStrictEqual([find(get(db), 'b2').b.color, find(get(db), 'b5').b.color], ['yellow_bg', 'yellow_bg']);
  const was = JSON.stringify(raw(db));
  for (const args of [{ ids: ['b2'], color: 'cyan' }, { ids: ['b2'], color: 'red_fg' }, { ids: ['b2'], color: '#f00' }, { ids: ['nope'], color: 'red' }, { ids: [], color: 'red' }]) {
    const x = call(db, 'blocks.setColor', { pageId: 'pa1', ...args });
    assert.deepStrictEqual([x.ok, x.code], [false, 'bad-args'], JSON.stringify(args));
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
  const off = call(db, 'blocks.setColor', { pageId: 'pa1', ids: ['b5'], color: '' });
  assert.strictEqual(find(get(db), 'b5').b.color, undefined);
  assert.strictEqual(revert(db, [two.tx, off.tx]).ok, true);
  assert.strictEqual(revert(db, [r.tx]).ok, true);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

// ---------------------------------------------------------------- G1・R60（第4版）
test('EB-2・G1: 行を足した歩みの後にその行を block.setOpen で閉じても、足した歩みは edit.revert で戻る。複製（open を写す）も同じ', T, () => withDb((db) => {
  const before = get(db);
  const ins = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b2', type: 'toggle' });
  assert.strictEqual(ins.ok, true, ins.code);
  const id = ins.result.blockId;
  assert.strictEqual(call(db, 'block.setOpen', { pageId: 'pa1', blockId: id, open: false }).ok, true);
  const dup = call(db, 'block.duplicate', { pageId: 'pa1', blockId: id });
  assert.strictEqual(find(get(db), dup.result.blockId).b.open, false);
  assert.strictEqual(call(db, 'block.setOpen', { pageId: 'pa1', blockId: dup.result.blockId, open: true }).ok, true);
  const r1 = revert(db, [dup.tx]);
  assert.strictEqual(r1.ok, true, `複製: ${r1.code}`);
  const r2 = revert(db, [ins.tx]);
  assert.strictEqual(r2.ok, true, `足した行: ${r2.code}`);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

test('EB-2・R60: 要約の歩みを全部戻しても summaryEdited は立てたまま。作り直しで印が消えた後に戻しても印が立つ', T, () => withDb((db) => {
  assert.strictEqual(get(db).summaryEdited, undefined);
  const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b5', patch: { text: '人が直した要点の文です' } });
  assert.strictEqual(get(db).summaryEdited, true);
  assert.strictEqual(revert(db, [s.tx]).ok, true);
  assert.strictEqual(get(db).summaryEdited, true, '戻したら手直しの印が消えた（［要約を再生成］の確かめが出ない）');
  // 作り直し（同じ行で、印の無い要約の書き戻し）の後に、前の歩みを戻す → 戻した直しも手直し
  const s2 = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '二つ目に直した要点の文です' } });
  const p = get(db);
  const regen = { ...p }; delete regen.summaryEdited;
  assert.strictEqual(call(db, 'page.put', { page: regen, baseRev: p.rev }, 'main').ok, true);
  assert.strictEqual(get(db).summaryEdited, undefined);
  assert.strictEqual(revert(db, [s2.tx]).ok, true);
  assert.strictEqual(get(db).summaryEdited, true, 'edit.revert が手直しの印を立てない');
}));

test('EB-2・R60: 後の命令で関係の無い短い箇条書きに citeSkip が付いた後でも、前の歩みは戻る。戻して短くなった行は citeSkip が付き、出典の照合に足りる文に戻った行は外れる', T, () => withDb((db) => {
  // b3（「了解」: 短い AI の行）は印を持たずに入っている。消して戻すと、印の無いまま戻る
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b3').citeSkip, undefined);
  const del = call(db, 'block.remove', { pageId: 'pa1', blockId: 'b3' });
  const back = revert(db, [del.tx]);
  assert.strictEqual(back.ok, true, back.code);
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b3').citeSkip, undefined, '戻した歩みが関係の無い行の印を作った');
  // 後の命令（ほかの行の直し）が b3 に印を付ける
  assert.strictEqual(call(db, 'block.update', { pageId: 'pa1', blockId: 'b5', patch: { text: '関係の無い行を直した文です' } }).ok, true);
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b3').citeSkip, true);
  const redo = revert(db, [back.tx]);
  assert.strictEqual(redo.ok, true, `印が付いただけで戻せない: ${redo.code}`);
  assert.strictEqual(find(get(db), 'b3'), null);
  // 文が変わった行の印は作り直す
  const shorten = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '短い' } });
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b2').citeSkip, true);
  assert.strictEqual(revert(db, [shorten.tx]).ok, true);
  assert.strictEqual(raw(db).blocks.find((b) => b.id === 'b2').citeSkip, undefined, '照合に足りる文に戻ったのに印が残った');
  const grow = call(db, 'block.update', { pageId: 'pa1', blockId: 'b6', patch: { text: '短' } });
  assert.strictEqual(revert(db, [grow.tx]).ok, true);
  const lengthen = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b6', type: 'bullet' });
  const w = call(db, 'block.update', { pageId: 'pa1', blockId: lengthen.result.blockId, patch: { text: '人が足した行に書いた長めの文です' } });
  assert.strictEqual(raw(db).blocks.find((b) => b.id === lengthen.result.blockId).citeSkip, undefined);
  assert.strictEqual(revert(db, [w.tx]).ok, true);
  assert.strictEqual(raw(db).blocks.find((b) => b.id === lengthen.result.blockId).citeSkip, true, '短い文に戻ったのに印が無い');
}));

// ---------------------------------------------------------------- 口の答えの changed（R59・R75）
function boot(d) {
  const { startServer } = require('../src/db/server');
  const fromServer = [];
  const parent = electronShape.parent((m) => fromServer.push(m));
  startServer({ parentPort: parent, sqlite });
  parent.emit({ type: 'init', dataDir: d.dataDir, labels: {}, network: false });
  const clients = [];
  const port = (role) => {
    const ch = new MessageChannel();
    parent.emit({ type: 'port', role }, [electronShape.port(ch.port1)]);
    const c = electronShape.client(ch.port2);
    clients.push(c);
    return c;
  };
  const waitFor = async (pred, what) => {
    const t0 = Date.now();
    while (!pred()) {
      if (Date.now() - t0 > 5000) throw new Error(`待ちきれない: ${what}`);
      await new Promise((res) => setTimeout(res, 10));
    }
  };
  const ready = () => waitFor(() => fromServer.some((m) => m.type === 'ready'), 'ready');
  const stop = async () => {
    parent.emit({ type: 'close' });
    await waitFor(() => fromServer.some((m) => m.type === 'closed'), 'closed');
    for (const c of clients.splice(0)) c.close();
  };
  return { port, ready, stop };
}

test('EB-2・R59・R75: 口の答えに changed: true は変えたときだけ。何も変えない命令・読む命令・断られた命令には無い。送り直し（dup）の答えにも変えた命令なら changed', { timeout: 10000 }, async () => {
  const d = tmpData({ pages: 1 });
  const s = boot(d);
  try {
    await s.ready();
    const app = s.port('app');
    const pid = d.ids[0];
    const got = await app.ask({ id: 1, cmd: 'page.get', args: { id: pid } });
    assert.strictEqual(got.ok, true);
    assert.strictEqual(got.changed, undefined, '読む命令に changed');
    const [first, second] = got.result.page.blocks;
    const w = await app.ask({ id: 2, cmd: 'block.update', args: { pageId: pid, blockId: first.id, patch: { text: '口から直した要点の文です' } }, tx: 'a:eb2-port-000001' });
    assert.deepStrictEqual([w.ok, w.changed], [true, true]);
    const again = await app.ask({ id: 3, cmd: 'block.update', args: { pageId: pid, blockId: first.id, patch: { text: '口から直した要点の文です' } }, tx: 'a:eb2-port-000001' });
    assert.deepStrictEqual([again.ok, again.changed], [true, true], '送り直しの答えに changed が無い（1回目の答えが消えると戻せない直しが残る）');
    const same = await app.ask({ id: 4, cmd: 'block.move', args: { pageId: pid, blockId: second.id, afterId: first.id }, tx: 'a:eb2-port-000002' });
    assert.deepStrictEqual([same.ok, same.changed], [true, undefined], '何も変えない命令に changed');
    const sameAgain = await app.ask({ id: 5, cmd: 'block.move', args: { pageId: pid, blockId: second.id, afterId: first.id }, tx: 'a:eb2-port-000002' });
    assert.deepStrictEqual([sameAgain.ok, sameAgain.changed], [true, undefined]);
    assert.strictEqual(d.peek().oplogCount('a:eb2-port-000002'), 1, '何も変えない命令の oplog の行が無い（送り直しを1回だけ効かせられない）');
    const no = await app.ask({ id: 6, cmd: 'block.update', args: { pageId: pid, blockId: first.id, patch: { type: 'nope' } }, tx: 'a:eb2-port-000003' });
    assert.deepStrictEqual([no.ok, no.changed], [false, undefined]);
    const rv = await app.ask({ id: 7, cmd: 'edit.revert', args: { pageId: pid, steps: ['a:eb2-port-000001'] }, tx: 'a:eb2-port-000004' });
    assert.deepStrictEqual([rv.ok, rv.changed], [true, true], rv.code);
  } finally { await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- preload（onEditStep・R58）
const PRELOAD = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
function loadPreload() {
  const exposed = {}; const on = {}; let uuid = 0;
  const electron = { contextBridge: { exposeInMainWorld: (k, v) => { exposed[k] = v; } },
    ipcRenderer: { on: (ch, fn) => { on[ch] = fn; }, invoke: async () => ({}), send: () => {} } };
  const sandbox = { require: (m) => { if (m !== 'electron') throw new Error(`sandbox で ${m} を読んだ`); return electron; },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` }, setTimeout, clearTimeout, console, Promise };
  vm.runInNewContext(PRELOAD, sandbox);
  const port = () => { const p = new EventTarget(); p.sent = []; p.postMessage = (m) => p.sent.push(structuredClone(m)); p.start = () => {};
    p.reply = (id, b) => { const ev = new Event('message'); ev.data = { id, ...b }; (p.onmessage || (() => {}))(ev); };
    p.close = () => p.dispatchEvent(new Event('close')); return p; };
  const givePort = () => { const p = port(); on['db:port']({ ports: [p] }); return p; };
  return { k: exposed.koeApp, givePort };
}
const settle = () => new Promise((r) => setImmediate(r));

test('EB-2: preload の onEditStep は戻せる命令の ok で changed のときだけ・答えより先に { cmd, pageId, step: tx }。読む・断られた・何も変えない・開け閉めの命令では呼ばない', T, async () => {
  const { k, givePort } = loadPreload();
  const p = givePort();
  const seen = [];
  k.onEditStep((s) => seen.push(['step', structuredClone(s)]));   // vm の中の物は別の realm（写して比べる）
  const w = k.blockUpdate('pa1', 'b2', { text: '直した' });
  w.then(() => seen.push(['answer']));
  const m = p.sent[0];
  p.reply(m.id, { ok: true, result: { id: 'pa1' }, changed: true });
  await w; await settle();
  assert.deepStrictEqual(seen, [['step', { cmd: 'block.update', pageId: 'pa1', step: m.tx }], ['answer']]);
  seen.length = 0;
  const cases = [
    [k.blockMove('pa1', 'b2', { afterId: 'b1' }), { ok: true, result: {} }],                      // 何も変えない（changed が無い）
    [k.pageGet('pa1'), { ok: true, result: {}, changed: true }],                                    // 読む命令
    [k.blockRemove('pa1', 'b2'), { ok: false, code: 'locked', retry: false }],                      // 断られた
    [k.blockSetOpen('pa1', 't', false), { ok: true, result: {}, changed: true }],                   // 開け閉め（戻せる命令でない: P6）
    [k.pageSetTitle('pa1', '題'), { ok: true, result: {}, changed: true }],                         // 要約の欄の命令でない
  ];
  for (const [i, [pr, rep]] of cases.entries()) { p.reply(p.sent[i + 1].id, rep); await pr.catch(() => {}); }
  assert.deepStrictEqual(seen, [], '歩みでない答えで onEditStep を呼んだ');
  const rv = k.editRevert('pa1', [m.tx]);
  const sent = p.sent[p.sent.length - 1];
  assert.deepStrictEqual([sent.cmd, sent.args], ['edit.revert', { pageId: 'pa1', steps: [m.tx] }]);
  assert.match(sent.tx, /^a:[0-9a-f-]{36}$/);
  p.reply(sent.id, { ok: true, result: { page: {} }, changed: true });
  await rv;
  assert.deepStrictEqual(seen, [['step', { cmd: 'edit.revert', pageId: 'pa1', step: sent.tx }]]);
  const UB = require('../src/undoBook');
  const names = [.../const UNDO_CMDS = new Set\(\[([^\]]*)\]\)/.exec(PRELOAD)[1].matchAll(/'([\w.]+)'/g)].map((x) => x[1]);
  assert.deepStrictEqual(names.sort(), [...UB.UNDO_CMDS].sort(), 'preload の戻せる命令の表が undoBook と違う');
});

test('EB-2・R75: 書く命令を送った後に口を切って送り直すと、送り直しの答え（changed あり）で onEditStep は1回', T, async () => {
  const { k, givePort } = loadPreload();
  const p1 = givePort();
  const seen = [];
  k.onEditStep((s) => seen.push(structuredClone(s)));
  const w = k.blockTurnInto('pa1', 'b2', 'quote');
  const tx = p1.sent[0].tx;
  p1.close();
  const p2 = givePort();
  assert.deepStrictEqual([p2.sent[0].cmd, p2.sent[0].tx], ['block.turnInto', tx]);
  p1.reply(p1.sent[0].id, { ok: true, result: {}, changed: true });   // 古い口の遅い答えは使わない
  p2.reply(p2.sent[0].id, { ok: true, result: {}, changed: true });
  await w;
  p2.reply(p2.sent[0].id, { ok: true, result: {}, changed: true });   // 同じ答えがもう一度来ても
  await settle();
  assert.deepStrictEqual(seen, [{ cmd: 'block.turnInto', pageId: 'pa1', step: tx }]);
});

test('EB-2・R58: preload の blockSplit(…, afterId, inside, rich)・blockMerge(…, intoId, rich) が rich を送る。rich が無ければ今の引数のまま。blocksSetColor は1回', T, () => {
  const { k, givePort } = loadPreload();
  const p = givePort();
  const rich = [{ t: '文', m: ['b'] }];
  k.blockSplit('pa1', 'b2', '文', 1, undefined, undefined, rich);
  k.blockSplit('pa1', 'b2', '文', 0, '', true, rich);
  k.blockSplit('pa1', 'b2', '文', 1);
  k.blockMerge('pa1', 'b2', '文', undefined, rich);
  k.blockMerge('pa1', 'b2', '文', 'a3', rich);
  k.blockMerge('pa1', 'b2', '文');
  k.blocksSetColor('pa1', ['b2', 'b3'], 'red_bg');
  assert.deepStrictEqual(p.sent.map((m) => [m.cmd, m.args]), [
    ['block.split', { pageId: 'pa1', blockId: 'b2', text: '文', at: 1, rich }],
    ['block.split', { pageId: 'pa1', blockId: 'b2', text: '文', at: 0, afterId: '', inside: true, rich }],
    ['block.split', { pageId: 'pa1', blockId: 'b2', text: '文', at: 1 }],
    ['block.merge', { pageId: 'pa1', blockId: 'b2', text: '文', rich }],
    ['block.merge', { pageId: 'pa1', blockId: 'b2', text: '文', intoId: 'a3', rich }],
    ['block.merge', { pageId: 'pa1', blockId: 'b2', text: '文' }],
    ['blocks.setColor', { pageId: 'pa1', ids: ['b2', 'b3'], color: 'red_bg' }],
  ]);
});

// ---------------------------------------------------------------- 0.14.0 EB-1 直し・I4（R90）: 戻す置き場が成り立たなければ stale
test('EB-1 直し・I4（R90）: 戻すと前の親がもう無い・前の並びの鍵にほかの行が入っている → stale で何も変えない', T, () => {
  const kid = (id, o = {}) => ({ id, type: 'bullet', text: `${id}の行の文です`, citeState: 'manual', cites: [], ...o });
  withDb((db) => {
    // 子 a1 を外に出した後、元の親 a を消した → 外に出した歩みを戻すと、a1 は無い親の子になる
    const out = call(db, 'block.indent', { pageId: 'pa1', blockId: 'a1', dir: 'out' });
    assert.strictEqual(out.ok, true, out.code);
    assert.strictEqual(find(get(db), 'a1').parent, null);
    assert.strictEqual(call(db, 'block.remove', { pageId: 'pa1', blockId: 'a' }).ok, true);
    const was = JSON.stringify(raw(db));
    const r = revert(db, [out.tx]);
    assert.deepStrictEqual([r.ok, r.code], [false, 'stale'], '無い親の子に戻した');
    assert.strictEqual(JSON.stringify(raw(db)), was);
  }, { blocks: [kid('x'), kid('a', { children: [kid('a1')] }), kid('y')] });
  withDb((db) => {
    // b3 を消した後、ほかの書き手が b4 を b3 の前の並びの鍵へ動かした → 消した歩みを戻すと、同じ鍵の兄弟が2つになる
    const ord3 = db.prepare("select ord from blocks where id = 'b3'").get().ord;
    const del = call(db, 'block.remove', { pageId: 'pa1', blockId: 'b3' });
    assert.strictEqual(del.ok, true, del.code);
    const ord4 = db.prepare("select ord from blocks where id = 'b4'").get().ord;
    db.exec('BEGIN IMMEDIATE');
    applyOps(db, [{ op: 'move', id: 'b4', ord: ord3, old: ord4 }]);
    db.exec('COMMIT');
    const was = JSON.stringify(raw(db));
    const r = revert(db, [del.tx]);
    assert.deepStrictEqual([r.ok, r.code], [false, 'stale'], '同じ並びの鍵の兄弟を作った');
    assert.strictEqual(JSON.stringify(raw(db)), was);
  });
});

// ---------------------------------------------------------------- EB-2 直し（2026-10-29 の点検）
const kid2 = (id, o = {}) => ({ id, type: 'bullet', text: `${id}の行の文です`, citeState: 'manual', cites: [], ...o });
const orphansOf = (db) => BT.buildTree(db.prepare('select id, parent_id from blocks where page_id = ? and id <> ?').all('pa1', 'pa1').map((r) => ({ id: r.id, parent_id: r.parent_id, block: {} })), 'pa1').orphans;   // 親の無い子と輪の中の行の数

test('EB-2 直し・R90: 戻すと親の輪ができる歩み（a1 を外に出した後に、ほかの書き手が a を a1 の子にした）は stale で、何も変わらない', T, () => withDb((db) => {
  const s = call(db, 'block.indent', { pageId: 'pa1', blockId: 'a1', dir: 'out' });
  assert.strictEqual(s.ok, true, s.code);
  const m = call(db, 'block.move', { pageId: 'pa1', blockId: 'a', afterId: '', parentId: 'a1' }, 'main');
  assert.strictEqual(m.ok, true, m.code);
  assert.strictEqual(orphansOf(db), 0);
  const was = JSON.stringify(raw(db));
  const r = revert(db, [s.tx]);
  assert.deepStrictEqual([r.ok, r.code], [false, 'stale'], '戻して a と a1 が互いの親になった');
  assert.strictEqual(JSON.stringify(raw(db)), was);
  assert.strictEqual(orphansOf(db), 0);
}, { blocks: [kid2('x'), kid2('a', { children: [kid2('a1')] }), kid2('y')] }));

test('EB-2 直し・R90: 戻すと親の無い子ができる歩み（足した行の子に、ほかの書き手が行を入れた）は stale で、何も変わらない', T, () => withDb((db) => {
  const s = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'x', type: 'bullet' });
  assert.strictEqual(s.ok, true, s.code);
  const n = s.result.blockId;
  const m = call(db, 'block.move', { pageId: 'pa1', blockId: 'y', afterId: '', parentId: n }, 'main');
  assert.strictEqual(m.ok, true, m.code);
  const was = JSON.stringify(raw(db));
  const r = revert(db, [s.tx]);
  assert.deepStrictEqual([r.ok, r.code], [false, 'stale'], '戻して y が消えた行を親に持った');
  assert.strictEqual(JSON.stringify(raw(db)), was);
  assert.strictEqual(orphansOf(db), 0);
}, { blocks: [kid2('x'), kid2('y')] }));

test('EB-2 直し: 歩みの tx を古い順でなく渡しても、oplog の順（seq）に重ねて戻す（stale にならない）', T, () => withDb((db) => {
  const before = get(db);
  const s1 = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '一度目に直した文です' } });
  const s2 = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '二度目に直した文です' } });
  assert.ok(s1.ok && s2.ok);
  const r = revert(db, [s2.tx, s1.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

test('EB-2 直し: 同じ歩みの中で足してから動かした行は、戻すと消える（置き場の照らしで stale にしない）', T, () => withDb((db) => {
  const before = get(db);
  const ins = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b1', type: 'bullet' });
  assert.strictEqual(ins.ok, true, ins.code);
  const mv = call(db, 'block.move', { pageId: 'pa1', blockId: ins.result.blockId, afterId: 'b4' });
  assert.strictEqual(mv.ok, true, mv.code);
  const r = revert(db, [ins.tx, mv.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

test('EB-2 直し: 操作の無い歩み（何も変えない命令の oplog の空の行）を戻しても、何も書かず（updatedAt も）、答えに changed が無い', T, () => withDb((db) => {
  const p0 = get(db);
  const same = call(db, 'block.move', { pageId: 'pa1', blockId: 'b2', afterId: p0.blocks[0].id });
  assert.strictEqual(same.ok, true, same.code);
  assert.deepStrictEqual(opsOf(db, same.tx), [], '前提: 何も変えない命令');
  tick();
  const before = raw(db);
  const r = revert(db, [same.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(r.changed, undefined, '何も戻していないのに changed');
  assert.deepStrictEqual(opsOf(db, r.tx), []);
  assert.deepStrictEqual(raw(db), before, 'updatedAt などを書いた');
}));

test('EB-2 直し: ゴミ箱のページの歩みは bad-args（戻さない）', T, () => withDb((db) => {
  const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '人が直した要点の文です' } });
  assert.strictEqual(s.ok, true, s.code);
  assert.strictEqual(call(db, 'page.delete', { id: 'pa1' }).ok, true);
  const r = revert(db, [s.tx]);
  assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args']);
}));

test('EB-2 直し: 1回の edit.revert の tx は 50 まで（本物の 51 の歩みは bad-args・新しい 50 は戻せる）', T, () => withDb((db) => {
  const txs = [];
  for (let i = 0; i < 51; i++) {
    const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: `直した文 ${i} 回目の要点です` } });
    assert.strictEqual(s.ok, true, s.code);
    txs.push(s.tx);
  }
  assert.deepStrictEqual([revert(db, txs).ok, revert(db, txs).code], [false, 'bad-args']);
  const r = revert(db, txs.slice(1));
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(find(get(db), 'b2').b.text, '直した文 0 回目の要点です');
}));

test('EB-2 直し・R85: rich の行に text だけの直しは、文が同じでも bad-args', T, () => withDb((db) => {
  const rich = [{ t: '来月の', m: ['b'] }, { t: '予算', m: [] }];
  assert.strictEqual(call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { rich } }).ok, true);
  const text = find(get(db), 'b2').b.text;
  assert.strictEqual(text, '来月の予算');
  const r = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text } });
  assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args']);
}));

test('EB-2 直し: rich を送らない古い画面の block.merge で、今の行の文が保存した飾りと違えば、飾りを捨てて文でつなぐ（文と飾りが食い違わない）', T, () => withDb((db) => {
  assert.strictEqual(call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { rich: [{ t: '太字', m: ['b'] }, { t: 'の行', m: [] }] } }).ok, true);
  const prevId = get(db).blocks[0].id;
  const prevText = get(db).blocks[0].text;
  const r = call(db, 'block.merge', { pageId: 'pa1', blockId: 'b2', text: '太字の行に足した' });
  assert.strictEqual(r.ok, true, r.code);
  const b = find(get(db), prevId).b;
  assert.strictEqual(b.text, `${prevText}太字の行に足した`);
  assert.ok(!Array.isArray(b.rich) || b.rich.map((x) => x.t).join('') === b.text, `飾りと文が食い違う: ${JSON.stringify(b.rich)}`);
}));

test('EB-2 直し・R87: 戻す操作はページの行の memo・memoDoc のほかを後ろへ当てない（summaryEdited・updatedAt・citeStat は saveOps と R72 だけが書く）', T, () => withDb((db) => {
  const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '人が直した要点の文です' } });
  assert.strictEqual(s.ok, true, s.code);
  assert.ok(opsOf(db, s.tx).some((o) => o.op === 'set' && o.id === 'pa1' && o.key === 'summaryEdited'), '前提: 直しの歩みがページの印を立てる');
  tick();
  const r = revert(db, [s.tx]);
  assert.strictEqual(r.ok, true, r.code);
  const page = opsOf(db, r.tx).filter((o) => o.id === 'pa1');
  assert.deepStrictEqual(page.filter((o) => o.key === 'summaryEdited'), [], '印を後ろへ当てた（立てたままの印を外してから立て直した）');
  assert.strictEqual(page.filter((o) => o.key === 'updatedAt').length, 1, 'updatedAt を2回書いた（前の値へ戻してから今にした）');
  assert.ok(page.every((o) => o.op === 'set' && ['updatedAt', 'citeStat'].includes(o.key)), JSON.stringify(page));
  assert.strictEqual(get(db).summaryEdited, true);
}));

// ================================================================ 0.14.0 EK-2（計画 docs/plans/2026-10-26-140.md の決めたこと 25・30・31・R65・R66・BQ30 (a)）
// 貼り付けの命令 block.paste と、選んだ行をまとめて扱う blocks.remove・move・duplicate・turnInto・setColor（どれも1つの命令＝ oplog の1行＝元に戻すの1歩）
const run1 = (t, m = []) => ({ t, m });
const P = (type, t, o = {}) => ({ type, rich: [run1(t)], ...(type === 'todo' ? { checked: false } : {}), ...o });
const paste = (db, args, role = 'app', tx) => call(db, 'block.paste', { pageId: 'pa1', ...args }, role, tx);
const flatIds = (page) => BT.flattenBlocks(page.blocks).map((b) => b.id);
const kidIds = (page, id) => find(page, id).b.children.map((b) => b.id);
const kid3 = (id, o = {}) => ({ id, type: 'bullet', text: `${id}の行の文です`, citeState: 'manual', cites: [], ...o });
const BIG = { timeout: 30000 };

test('EK-2: block.paste は今の行を at で分け、貼った行をすぐ下に、後ろを最後に（oplog 1行・前と後ろの飾りも分ける）。答えは { page, lastId }', T, () => withDb((db) => {
  const n0 = oplogN(db);
  const rich = [run1('来月の予算', ['b']), run1('案の作成を担当Aが進める')];
  const r = paste(db, { blockId: 'b2', rich, at: 3, blocks: [P('heading', '貼った見出し', { level: 3 }), { type: 'bullet', rich: [run1('太字', ['b']), run1('の箇条')] }, P('todo', '貼ったやること', { checked: true })] });
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(oplogN(db), n0 + 1, 'oplog が1行でない');
  const page = get(db);
  const ids = flatIds(page);
  const at = ids.indexOf('b2');
  const [x1, x2, x3, tail] = ids.slice(at + 1, at + 5).map((id) => find(page, id).b);
  assert.strictEqual(ids[at + 5], 'b3', '後ろの行の後に前の続きの行が無い');
  const b2 = find(page, 'b2').b;
  assert.deepStrictEqual([b2.text, RT.plainOf(b2.rich), b2.rich[0].m], ['来月の', '来月の', ['b']], '前の行の文と飾り');
  assert.deepStrictEqual([x1.type, x1.level, x1.text, x1.citeState, x1.cites], ['heading', 3, '貼った見出し', 'manual', []]);
  assert.deepStrictEqual([x2.type, x2.text, x2.rich[0].t, x2.rich[0].m], ['bullet', '太字の箇条', '太字', ['b']]);
  assert.deepStrictEqual([x3.type, x3.text, x3.checked], ['todo', '貼ったやること', true]);
  assert.deepStrictEqual([tail.type, tail.text, tail.rich[0].t, tail.rich[0].m, tail.citeState], ['bullet', '予算案の作成を担当Aが進める', '予算', ['b'], 'manual'], '後ろの文の行');
  assert.deepStrictEqual([r.result.lastId, r.result.page.id], [x3.id, 'pa1'], 'カーソルは最後に貼った行');
  assert.ok(r.changed, '貼り付けに changed が無い');
}));

test('EK-2: 文の終わりで貼ると後ろの行は作らない。空のテキストの行なら最初に貼った行がその行の型と中身になる（R18）', T, () => withDb((db) => {
  const end = paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: [P('bullet', '終わりに貼った')] });
  assert.strictEqual(end.ok, true, end.code);
  const ids = flatIds(get(db));
  assert.deepStrictEqual(ids.slice(ids.indexOf('b3'), ids.indexOf('b3') + 3), ['b3', end.result.lastId, 'b4'], '空の後ろの行を作った');
  const e = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b6', type: 'paragraph' }).result.blockId;
  const n = flatIds(get(db)).length;
  const r = paste(db, { blockId: e, rich: [], at: 0, blocks: [P('heading', '空の行に貼った見出し', { level: 1 }), P('bullet', '次の行', { children: [P('bullet', '子の行')] })] });
  assert.strictEqual(r.ok, true, r.code);
  const page = get(db);
  const row = find(page, e).b;
  assert.deepStrictEqual([row.type, row.level, row.text], ['heading', 1, '空の行に貼った見出し'], '空の行が貼った行にならない');
  assert.strictEqual(flatIds(page).length, n + 2, '空の行が残った');
  const next = find(page, e).list[find(page, e).index + 1];
  assert.deepStrictEqual([next.text, next.children.map((c) => c.text)], ['次の行', ['子の行']]);
  assert.strictEqual(r.result.lastId, next.children[0].id, 'カーソルは最後に貼った行（子）');
  const e2 = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'b6', type: 'paragraph' }).result.blockId;
  const one = paste(db, { blockId: e2, rich: [], at: 0, blocks: [P('quote', '1行の引用')] });
  assert.strictEqual(one.ok, true, one.code);
  assert.deepStrictEqual([find(get(db), e2).b.type, find(get(db), e2).b.text, one.result.lastId], ['quote', '1行の引用', e2]);
}));

test('EK-2・F102: 2,001 行（子孫も数える）・1MB 越え・10 万字の行・形の悪い行 → bad-args で何も足さない。2,000 行は通る', BIG, () => withDb((db) => {
  const was = JSON.stringify(raw(db));
  const n0 = oplogN(db);
  const flat = (k) => Array.from({ length: k }, (_, i) => P('bullet', `行${i}`));
  const bad = [
    flat(2001),
    [P('toggle', '親', { children: flat(2000) })],                              // 子孫で 2,001 行（R66）
    Array.from({ length: 12 }, (_, i) => P('paragraph', `${i}`.padEnd(90000, 'あ'))),   // 1MB 越え
    [P('paragraph', 'あ'.repeat(100001))],
    [], 'nope', [{ type: 'bullet' }], [{ type: 'nope', rich: [run1('x')] }], [P('bullet', 'x', { level: 2 })], [P('paragraph', 'x', { checked: true })],
    [P('divider', 'x')], [P('bullet', 'x', { id: 'b9' })], [P('bullet', 'x', { cites: ['s2'] })], [{ type: 'bullet', rich: [run1('x', [['link', 'javascript:alert(1)']])] }],
    [P('heading', 'x', { level: 5 })], [P('bullet', 'x', { children: 'x' })],   // 0.18.0 XN-3（計画 docs/plans/2026-11-18-180.md の「意図して変えるテスト」・決めたこと 63）で意図して直した: 段 4 は見出し4で通る（段 5 は断る）
  ];
  for (const blocks of bad) {
    const r = paste(db, { blockId: 'b2', rich: [run1('来月の予算案の作成を担当Aが進める')], at: 2, blocks });
    assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], JSON.stringify(blocks).slice(0, 80));
  }
  assert.strictEqual(JSON.stringify(raw(db)), was, '断った貼り付けで何か変わった');
  assert.strictEqual(oplogN(db), n0, '断った命令が oplog に残った');
  // EK-2 直し（I2・R129）: ページの全部も 2,000 行まで（見本のページは 6 行なので、貼れるのは子孫も数えて 1,994 行。2,000 行の貼り付けは too-big）
  const ok = paste(db, { blockId: 'b6', rich: [run1('議事録を共有フォルダに置いておく')], at: 16, blocks: [P('toggle', '親', { children: flat(1993) })] });
  assert.strictEqual(ok.ok, true, ok.code);
  assert.strictEqual(kidIds(get(db), find(get(db), ok.result.lastId).parent.id).length, 1993);
}));

test('EK-2: 鍵の間は locked で何も変えない。同じ tx の2回で1回だけ（送り直しの答えも同じ lastId）。edit.revert の1回で貼り付けが戻る', T, () => withDb((db) => {
  const before = get(db);
  const tx = txOf('app');
  const args = { blockId: 'b2', rich: [run1('来月の予算案の作成を担当Aが進める')], at: 5, blocks: [P('bullet', '一つ目'), P('bullet', '二つ目', { children: [P('todo', '孫')] })] };
  const r1 = paste(db, args, 'app', tx);
  const n1 = oplogN(db);
  const r2 = paste(db, args, 'app', tx);
  assert.deepStrictEqual([r1.ok, r2.ok, r2.dup], [true, true, true]);
  assert.strictEqual(oplogN(db), n1, '送り直しが新しい命令として効いた');
  assert.strictEqual(r2.result.lastId, r1.result.lastId, '送り直しの答えの lastId が違う');
  assert.strictEqual(flatIds(get(db)).length, before.blocks.length + 4);
  const back = revert(db, [r1.tx]);
  assert.strictEqual(back.ok, true, back.code);
  assert.deepStrictEqual(body(get(db)), body(before), '1回の edit.revert で戻らない');
  const p = get(db);
  assert.strictEqual(call(db, 'page.put', { page: { ...p, summaryWait: true }, baseRev: p.rev }, 'main').ok, true);
  const was = JSON.stringify(raw(db));
  const l = paste(db, args);
  assert.deepStrictEqual([l.ok, l.code], [false, 'locked']);
  assert.strictEqual(JSON.stringify(raw(db)), was);
}));

test('EK-2・BQ30 (a): 文のある行の頭（at 0）の block.paste は貼った行を上に足し、今の行は ID・文・担当・期限・出典をそのまま持つ。edit.revert の1回で貼った行だけが消える', T, () => withDb((db) => {
  const before = get(db);
  const b4 = find(before, 'b4').b;
  const r = paste(db, { blockId: 'b4', rich: [run1(b4.text)], at: 0, afterId: 'b3', blocks: [P('bullet', '上に貼った1'), P('bullet', '上に貼った2')] });
  assert.strictEqual(r.ok, true, r.code);
  const page = get(db);
  const ids = flatIds(page);
  assert.deepStrictEqual(ids.slice(ids.indexOf('b3'), ids.indexOf('b3') + 4).map((id) => find(page, id).b.text), ['了解', '上に貼った1', '上に貼った2', b4.text]);
  const now4 = find(page, 'b4').b;
  for (const k of ['type', 'text', 'checked', 'assignee', 'dueRaw', 'due', 'dueApprox', 'cites', 'citeState']) assert.deepStrictEqual(now4[k], b4[k], `今の行の ${k}`);
  assert.strictEqual(find(page, r.result.lastId).b.text, '上に貼った2');
  const t5 = find(page, 'b5').b.text;
  const plain = paste(db, { blockId: 'b5', rich: [run1(t5.slice(0, 2), ['b']), run1(t5.slice(2))], at: 0, blocks: [P('paragraph', 'afterId の無い頭')] });
  assert.strictEqual(plain.ok, true, plain.code);
  const ids2 = flatIds(get(db));
  assert.strictEqual(ids2[ids2.indexOf('b5') - 1], plain.result.lastId, 'afterId が無ければ今の行のすぐ上');
  assert.deepStrictEqual([find(get(db), 'b5').b.text, find(get(db), 'b5').b.rich[0].m], [t5, ['b']], '今の行の画面の飾りを残さない');
  assert.strictEqual(revert(db, [plain.tx]).ok, true);
  assert.strictEqual(revert(db, [r.tx]).ok, true);
  assert.deepStrictEqual(body(get(db)), body(before));
}));

test('EK-2・BQ30 (a)・NR8: 入れ子の行の頭で貼ると afterId は同じ親の兄弟の中だけ（空の afterId は親の子の頭・ほかの並びの行は bad-args）', T, () => withDb((db) => {
  const r = paste(db, { blockId: 'c2', rich: [run1('c2の行の文です')], at: 0, afterId: 'c1', blocks: [P('bullet', '兄弟の間')] });
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(kidIds(get(db), 't').map((id) => find(get(db), id).b.text), ['c1の行の文です', '兄弟の間', 'c2の行の文です']);
  const head = paste(db, { blockId: 'c1', rich: [run1('c1の行の文です')], at: 0, afterId: '', blocks: [P('bullet', '親の子の頭')] });
  assert.strictEqual(head.ok, true, head.code);
  assert.strictEqual(find(get(db), kidIds(get(db), 't')[0]).b.text, '親の子の頭');
  const was = JSON.stringify(raw(db));
  for (const afterId of ['x', 'nope', 'c1']) {   // ほかの並びの行・無い行・今の行
    const b = paste(db, { blockId: 'c1', rich: [run1('c1の行の文です')], at: 0, afterId, blocks: [P('bullet', '外')] });
    assert.deepStrictEqual([b.ok, b.code], [false, 'bad-args'], afterId);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
}, { blocks: [kid3('x'), kid3('t', { type: 'toggle', children: [kid3('c1'), kid3('c2')] })] }));

test('EK-2・R66: 子の見えている行の文の終わりの block.paste（inside）→ 貼った行は最初の子。子のある行の途中で inside を送らずに貼ると、子は今の行に残る。見出しの下の子は上がる', T, () => withDb((db) => {
  const t = paste(db, { blockId: 't', rich: [run1('tの行の文です')], at: 7, inside: true, blocks: [P('paragraph', '中1'), P('paragraph', '中2')] });
  assert.strictEqual(t.ok, true, t.code);
  assert.deepStrictEqual(kidIds(get(db), 't').map((id) => find(get(db), id).b.text), ['中1', '中2', 'c1の行の文です'], '貼った行がトグルの中の頭に無い');
  const was = JSON.stringify(raw(db));
  // 子を持てない型・文のある行の頭（BQ30 (a) の上に足す形）の inside。文の途中の inside は BQ31（2026-10-30）で通す（下の「EK-2・BQ31」）ので外した
  for (const [blockId, at] of [['h', 3], ['t', 0]]) {
    const b = paste(db, { blockId, rich: [run1(find(get(db), blockId).b.text)], at, inside: true, blocks: [P('bullet', '外')] });
    assert.deepStrictEqual([b.ok, b.code], [false, 'bad-args'], blockId);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
  const mid = paste(db, { blockId: 'a', rich: [run1('aの行の文です')], at: 2, blocks: [P('bullet', '途中に貼った')] });
  assert.strictEqual(mid.ok, true, mid.code);
  const page = get(db);
  assert.deepStrictEqual(kidIds(page, 'a'), ['a1'], '子が今の行に残らない');
  const la = find(page, 'a');
  assert.deepStrictEqual(la.list.slice(la.index, la.index + 3).map((b) => b.text), ['aの', '途中に貼った', '行の文です']);
  const lift = paste(db, { blockId: 'x', rich: [run1('xの行の文です')], at: 7, blocks: [{ type: 'heading', level: 2, rich: [run1('貼った見出し')], children: [P('bullet', '見出しの子', { children: [P('bullet', '孫')] })] }, { type: 'divider', rich: [], children: [P('bullet', '線の子')] }] });
  assert.strictEqual(lift.ok, true, lift.code);
  const p2 = get(db);
  const lx = find(p2, 'x');
  const after = lx.list.slice(lx.index + 1, lx.index + 5);
  assert.deepStrictEqual(after.map((b) => [b.type, b.text, b.children.map((c) => c.text)]),
    [['heading', '貼った見出し', []], ['bullet', '見出しの子', ['孫']], ['divider', '', []], ['bullet', '線の子', []]], '見出し・区切り線の下の子が上がらない');
}, { blocks: [kid3('x'), kid3('t', { type: 'toggle', children: [kid3('c1')] }), kid3('a', { children: [kid3('a1')] }), kid3('h', { type: 'heading', level: 2 })] }));

test('EK-2・BQ31（2026-10-30 の持ち主の答え）: 子の見えている行の文の途中の block.paste（inside）→ 貼った行は最初の子・後ろの文の行はその次の子（前からの子の前）。edit.revert の1回ずつで戻る', T, () => withDb((db) => {
  const before = get(db);
  const t = paste(db, { blockId: 't', rich: [run1('tの行', ['b']), run1('の文です')], at: 2, inside: true, blocks: [P('bullet', '中1'), P('bullet', '中2')] });
  assert.strictEqual(t.ok, true, t.code);
  let page = get(db);
  const tb = find(page, 't').b;
  assert.deepStrictEqual([tb.text, tb.rich[0].m], ['tの', ['b']], '前の行の文と飾り');
  assert.deepStrictEqual(tb.children.map((b) => b.text), ['中1', '中2', '行の文です', 'c1の行の文です'], '貼った行と後ろの文の行がトグルの子の頭に無い');
  const tail = tb.children[2];
  assert.deepStrictEqual([tail.type, tail.rich.map((r) => [r.t, r.m]), tail.citeState], ['paragraph', [['行', ['b']], ['の文です', []]], 'manual'], '開いたトグルの後ろの文は Enter と同じくテキストの子');
  assert.strictEqual(t.result.lastId, tb.children[1].id, 'カーソルは最後に貼った行');
  const tx = txOf('app');
  const aArgs = { blockId: 'a', rich: [run1('aの行の文です')], at: 2, inside: true, blocks: [P('paragraph', '途中に貼った')] };
  const a = paste(db, aArgs, 'app', tx);
  assert.strictEqual(a.ok, true, a.code);
  const again = paste(db, aArgs, 'app', tx);   // 送り直し（pasteDup）: 同じ lastId（後ろの文の子は数えない）
  assert.deepStrictEqual([again.ok, again.dup, again.result.lastId], [true, true, a.result.lastId], '文の途中の inside の送り直しの答え');
  page = get(db);
  assert.strictEqual(a.result.lastId, find(page, 'a').b.children[0].id, 'カーソルは貼った行（後ろの文の子でない）');
  assert.deepStrictEqual(find(page, 'a').b.children.map((b) => [b.type, b.text]), [['paragraph', '途中に貼った'], ['bullet', '行の文です'], ['bullet', 'a1の行の文です']], '子のある箇条書きの途中: 後ろの文は箇条書きの子');
  assert.strictEqual(revert(db, [a.tx]).ok, true);
  assert.strictEqual(revert(db, [t.tx]).ok, true);
  assert.deepStrictEqual(body(get(db)), body(before), '1回ずつで戻らない');
}, { blocks: [kid3('x'), kid3('t', { type: 'toggle', children: [kid3('c1')] }), kid3('a', { children: [kid3('a1')] })] }));

test('EK-2・BQ32（2026-10-30 の持ち主の答え）: 文の途中で貼った後ろの文の行の型は Enter と同じ（nextTypeOnEnter: 見出し → 箇条書き・引用とコールアウト → テキスト・閉じたトグル → トグル・ToDo は済んでいない ToDo）', T, () => withDb((db) => {
  // [型, 段, トグル, チェック]
  const want = {
    h: ['paragraph'], q: ['paragraph'],   // 0.17.0 NX-1（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」・決めたこと 78・動きの表 の X-16。NQ1「編集と表のキーを直す（おすすめ）」）で意図して変えた（BQ32 の「Enter と同じにする」は残る: 前は見出し → 箇条書き）
    co: ['paragraph'], tc: ['toggle'], th: ['heading', 3, true], td: ['todo', undefined, undefined, false], n: ['numbered'], p: ['paragraph'], bu: ['bullet'],
  };
  for (const [id, w] of Object.entries(want)) {
    const r = paste(db, { blockId: id, rich: [run1(`${id}の行の文です`)], at: id.length + 1, blocks: [P('paragraph', `${id}に貼った`)] });
    assert.strictEqual(r.ok, true, `${id} ${r.code}`);
    const l = find(get(db), id);
    const [x, tail] = l.list.slice(l.index + 1, l.index + 3);
    assert.strictEqual(x.text, `${id}に貼った`, id);
    assert.deepStrictEqual([tail.type, tail.level, tail.toggle, tail.checked, tail.text], [w[0], w[1], w[2], w[3], '行の文です'], id);
    assert.strictEqual(tail.icon, undefined, `${id}: 後ろの文の行に絵文字`);
  }
}, { blocks: [kid3('h', { type: 'heading', level: 2 }), kid3('q', { type: 'quote' }), kid3('co', { type: 'callout', icon: '💡' }), kid3('tc', { type: 'toggle' }), kid3('th', { type: 'heading', level: 3, toggle: true }), kid3('td', { type: 'todo', checked: true }), kid3('n', { type: 'numbered' }), kid3('p', { type: 'paragraph' }), kid3('bu')] }));

// ---------------------------------------------------------------- blocks.*（決めたこと 30・31・R65）
const NEST = [kid3('x'), kid3('a', { children: [kid3('a1'), kid3('a2', { children: [kid3('a21')] })] }), kid3('y'), kid3('z'), kid3('t', { type: 'toggle', children: [kid3('tc')] }), kid3('e', { text: '' })];
test('EK-2: blocks.remove・move・duplicate・turnInto・setColor がそれぞれ oplog 1行・edit.revert の1回で戻る', T, () => {
  const cases = [
    ['blocks.remove', { ids: ['x', 'y'] }, (p) => assert.deepStrictEqual(p.blocks.map((b) => b.id), ['a', 'z', 't', 'e'])],
    ['blocks.move', { ids: ['x', 'y'], afterId: 'z' }, (p) => assert.deepStrictEqual(p.blocks.map((b) => b.id), ['a', 'z', 'x', 'y', 't', 'e'])],
    ['blocks.duplicate', { ids: ['x', 'y'] }, (p, r) => { assert.deepStrictEqual(p.blocks.map((b) => b.id), ['x', 'a', 'y', ...r.result.ids, 'z', 't', 'e']); assert.deepStrictEqual(r.result.ids.map((id) => find(p, id).b.text), ['xの行の文です', 'yの行の文です']); }],
    ['blocks.turnInto', { ids: ['x', 'y'], type: 'quote' }, (p) => assert.deepStrictEqual(['x', 'y', 'z'].map((id) => find(p, id).b.type), ['quote', 'quote', 'bullet'])],
    ['blocks.setColor', { ids: ['x', 'y'], color: 'blue_bg' }, (p) => assert.deepStrictEqual(['x', 'y', 'z'].map((id) => find(p, id).b.color), ['blue_bg', 'blue_bg', undefined])],
  ];
  for (const [cmd, args, check] of cases) withDb((db) => {
    const before = get(db);
    const n0 = oplogN(db);
    const r = call(db, cmd, { pageId: 'pa1', ...args });
    assert.strictEqual(r.ok, true, `${cmd} ${r.code}`);
    assert.ok(r.changed, `${cmd}: changed が無い`);
    assert.strictEqual(oplogN(db), n0 + 1, `${cmd}: oplog が1行でない`);
    check(get(db), r);
    const back = revert(db, [r.tx]);
    assert.strictEqual(back.ok, true, `${cmd}: ${back.code}`);
    assert.deepStrictEqual(body(get(db)), body(before), `${cmd}: 1回で戻らない`);
  }, { blocks: NEST });
});

test('EK-2: blocks.move は画面の順を保つ（ids の順に並べる）。afterId・parentId が選んだ行の中なら bad-args。無い行・空の ids も bad-args', T, () => withDb((db) => {
  const r = call(db, 'blocks.move', { pageId: 'pa1', ids: ['z', 'x'], afterId: 't' });
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(get(db).blocks.map((b) => b.id), ['a', 'y', 't', 'z', 'x', 'e'], '選んだ行の順が崩れた');
  const was = JSON.stringify(raw(db));
  for (const args of [{ ids: ['a', 'y'], afterId: 'a2' }, { ids: ['a', 'y'], afterId: 'y' }, { ids: ['a'], afterId: '', parentId: 'a21' }, { ids: ['a', 'nope'], afterId: 'y' }, { ids: [], afterId: 'y' }, { ids: ['a'], afterId: 'nope' }]) {
    const b = call(db, 'blocks.move', { pageId: 'pa1', ...args });
    assert.deepStrictEqual([b.ok, b.code], [false, 'bad-args'], JSON.stringify(args));
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
  const into = call(db, 'blocks.move', { pageId: 'pa1', ids: ['y', 'z'], afterId: '', parentId: 't' });   // Alt で中へ（0.13.1 の block.move と同じ）
  assert.strictEqual(into.ok, true, into.code);
  assert.deepStrictEqual(kidIds(get(db), 't'), ['y', 'z', 'tc']);
  const kid = call(db, 'blocks.move', { pageId: 'pa1', ids: ['a21'], afterId: 'x' });   // 子だけを動かすと afterId の行と同じ親へ
  assert.strictEqual(kid.ok, true, kid.code);
  assert.deepStrictEqual([find(get(db), 'a21').parent, kidIds(get(db), 'a2')], [null, []]);
}, { blocks: NEST }));

test('EK-2 ‡131: 親を選ぶと子もいっしょ・子孫を重ねて数えない（remove・move・duplicate・setColor）', T, () => withDb((db) => {
  const n = flatIds(get(db)).length;
  const d = call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['a', 'a2', 'a21'] });
  assert.strictEqual(d.ok, true, d.code);
  assert.strictEqual(d.result.ids.length, 1, '子を親と別に写した');
  assert.strictEqual(flatIds(get(db)).length, n + 4, '子孫を重ねて写した');
  assert.deepStrictEqual(BT.flattenBlocks([find(get(db), d.result.ids[0]).b]).map((b) => b.text), ['aの行の文です', 'a1の行の文です', 'a2の行の文です', 'a21の行の文です']);
  const m = call(db, 'blocks.move', { pageId: 'pa1', ids: ['a', 'a1'], afterId: 'z' });
  assert.strictEqual(m.ok, true, m.code);
  assert.deepStrictEqual(kidIds(get(db), 'a'), ['a1', 'a2'], '子を親から外して動かした');
  assert.strictEqual(find(get(db), 'a').list[find(get(db), 'a').index - 1].id, 'z');
  const c = call(db, 'blocks.setColor', { pageId: 'pa1', ids: ['a'], color: 'red' });
  assert.strictEqual(c.ok, true, c.code);
  assert.deepStrictEqual(BT.flattenBlocks([find(get(db), 'a').b]).map((b) => b.color), ['red', 'red', 'red', 'red'], '親の色が子に付かない（決めたこと 31: 色は子ごと）');
  const r = call(db, 'blocks.remove', { pageId: 'pa1', ids: ['a', 'a21', 'a1'] });
  assert.strictEqual(r.ok, true, r.code);
  const trash = opsOf(db, r.tx).filter((o) => o.op === 'trash');
  assert.deepStrictEqual(trash.map((o) => o.id).sort(), ['a', 'a1', 'a2', 'a21'], '子孫を重ねて消した・残した');
  assert.strictEqual(find(get(db), 'a'), null);
}, { blocks: NEST }));

test('EK-2・R65: blocks.turnInto の区切り線は文のある行か子のある行が1つでもあれば bad-args。トグルをテキストにすると子は後ろへ（turnMovesKids）', T, () => withDb((db) => {
  const was = JSON.stringify(raw(db));
  for (const ids of [['e', 'x'], ['e', 'k'], ['k']]) {   // 文のある行・文の無い子のある行
    const b = call(db, 'blocks.turnInto', { pageId: 'pa1', ids, type: 'divider' });
    assert.deepStrictEqual([b.ok, b.code], [false, 'bad-args'], ids.join(','));
  }
  assert.strictEqual(JSON.stringify(raw(db)), was, '断った変換で何か変わった');
  const e2 = call(db, 'block.insert', { pageId: 'pa1', afterBlockId: 'e', type: 'paragraph' }).result.blockId;
  const div = call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['e', e2], type: 'divider' });
  assert.strictEqual(div.ok, true, div.code);
  assert.deepStrictEqual([find(get(db), 'e').b.type, find(get(db), e2).b.type], ['divider', 'divider']);
  const p = call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['t', 'x'], type: 'paragraph' });
  assert.strictEqual(p.ok, true, p.code);
  const page = get(db);
  // 0.17.0 NX-4（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」・決めたこと 83・84・計画の違いの行 X-21・X-22。NQ1「編集と表のキーを直す（おすすめ）」）で意図して変えた: トグルをテキストにしても子は中に残る（区切り線の断りは今のまま）
  assert.deepStrictEqual([find(page, 't').b.type, kidIds(page, 't'), find(page, 'tc').parent.id, find(page, 'x').b.type], ['paragraph', ['tc'], 't', 'paragraph'], 'トグルの子が中に残らない');
  const h = call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['a', 'y'], type: 'heading', level: 3 });
  assert.strictEqual(h.ok, true, h.code);
  assert.deepStrictEqual([find(get(db), 'a').b.level, kidIds(get(db), 'a'), find(get(db), 'a1').parent], [3, [], null], '見出しにした行の子が後ろに出ない');
  const tg = call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['y'], type: 'heading', level: 2, toggle: true });
  assert.deepStrictEqual([tg.ok, find(get(db), 'y').b.toggle], [true, true]);
}, { blocks: [...NEST, kid3('k', { type: 'toggle', text: '', children: [kid3('kc')] })] }));

test('EK-2・R65: block.move・blocks.move・parentId のある block.duplicate・blocks.duplicate で AI の節の見出しを子にする → bad-args。人の見出し（citeState: manual）は子にできる', T, () => {
  const blocks = [...samplePage('pa1').page.blocks, kid3('tg', { type: 'toggle', children: [kid3('tc')] }), kid3('mh', { type: 'heading', level: 2, text: '人の見出し' })];
  withDb((db) => {
    const was = JSON.stringify(raw(db));
    const bad = [
      ['block.move', { blockId: 'b1', afterId: '', parentId: 'tg' }], ['block.move', { blockId: 'b1', afterId: 'tc' }],
      ['blocks.move', { ids: ['b1', 'b2'], afterId: 'tc' }], ['blocks.move', { ids: ['b1'], afterId: '', parentId: 'tg' }],
      ['block.duplicate', { blockId: 'b1', afterId: '', parentId: 'tg' }], ['blocks.duplicate', { ids: ['b1'], afterId: '', parentId: 'tg' }], ['blocks.duplicate', { ids: ['b1'], afterId: 'tc' }],
    ];
    for (const [cmd, args] of bad) {
      const r = call(db, cmd, { pageId: 'pa1', ...args });
      assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], `${cmd} ${JSON.stringify(args)}`);
    }
    assert.strictEqual(JSON.stringify(raw(db)), was, '断った命令で何か変わった');
    for (const [cmd, args] of [['block.move', { blockId: 'mh', afterId: 'tc' }], ['blocks.move', { ids: ['mh', 'b2'], afterId: '', parentId: 'tg' }], ['block.duplicate', { blockId: 'mh', afterId: '', parentId: 'tg' }], ['blocks.duplicate', { ids: ['mh'], afterId: 'tc' }], ['block.move', { blockId: 'b1', afterId: 'b6' }]]) {
      const r = call(db, cmd, { pageId: 'pa1', ...args });
      assert.strictEqual(r.ok, true, `${cmd} ${JSON.stringify(args)} ${r.code}`);
    }
    assert.strictEqual(find(get(db), 'mh').parent.id, 'tg');
  }, { blocks });
});

test('EK-2: blocks.duplicate は最後に選んだ行の後ろへ写す（afterId・parentId で置き場を選べる）。答えの ids は写しの行で、送り直しでも同じ', T, () => withDb((db) => {
  const tx = txOf('app');
  const r = call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['y', 'a'], afterId: '', parentId: 't' }, 'app', tx);
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(kidIds(get(db), 't'), [...r.result.ids, 'tc']);
  assert.deepStrictEqual(r.result.ids.map((id) => find(get(db), id).b.text), ['yの行の文です', 'aの行の文です'], '写しが画面の順でない');
  assert.strictEqual(find(get(db), r.result.ids[1]).b.children.length, 2, '子孫を写していない');
  const again = call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['y', 'a'], afterId: '', parentId: 't' }, 'app', tx);
  assert.deepStrictEqual([again.dup, again.result.ids], [true, r.result.ids]);
  const bad = call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['y'], afterId: 'nope' });
  assert.deepStrictEqual([bad.ok, bad.code], [false, 'bad-args']);
}, { blocks: NEST }));

test('EK-2: T4b: 控えに block.paste・blocks.* の oplog を前へ当て直すと今の表と同じ', T, async () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed({ ...page, blocks: [...page.blocks, ...structuredClone(NEST)] }, segments);
    const to = path.join(t.dir, 'copy-ek2.db');
    await sqlite.backup(db, to);
    const copy = new sqlite.DatabaseSync(to);
    try {
      const k = db.prepare('select coalesce(max(seq), 0) s from oplog').get().s;
      const p1 = call(db, 'block.paste', { pageId: 'pa1', blockId: 'b2', rich: [run1('来月の予算案の作成を担当Aが進める')], at: 4, blocks: [P('bullet', '貼った', { children: [P('todo', '子')] })] });
      const steps = [p1,
        call(db, 'blocks.move', { pageId: 'pa1', ids: ['a', 'x'], afterId: 'b6' }),
        call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['y', 'z'] }),
        call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['t'], type: 'paragraph' }),
        call(db, 'blocks.setColor', { pageId: 'pa1', ids: ['a'], color: 'green' }),
        call(db, 'blocks.remove', { pageId: 'pa1', ids: ['z', 'y'] })];
      for (const s of steps) assert.strictEqual(s.ok, true, s.code);
      assert.strictEqual(revert(db, [steps[1].tx]).ok, true);
      const rows = db.prepare('select ops from oplog where seq > ? order by seq').all(k).map((r) => JSON.parse(r.ops));
      for (const o of rows) applyOps(copy, o, 'forward');
      const dump = (c) => c.prepare('select id, type, page_id, parent_id, ord, text, rich, attrs, fold, rev, created_at, updated_at, trashed_at from blocks order by id').all().map((r) => ({ ...r }));
      assert.deepStrictEqual(dump(copy), dump(db));
    } finally { copy.close(); }
  } finally { t.done(); }
});

test('EK-2: preload の blockPaste・blocksRemove・blocksMove・blocksDuplicate・blocksTurnInto は dbCall の1回で tx が付く（無い引数は送らない）', T, () => {
  const { k, givePort } = loadPreload();
  const p = givePort();
  const rich = [{ t: '文', m: [] }];
  const blocks = [{ type: 'bullet', rich }];
  k.blockPaste('pa1', 'b2', rich, 1, blocks);
  k.blockPaste('pa1', 'b2', rich, 0, blocks, 'b1');
  k.blockPaste('pa1', 'b2', rich, 1, blocks, undefined, true);
  k.blocksRemove('pa1', ['b2', 'b3']);
  k.blocksMove('pa1', ['b2'], 'b4');
  k.blocksMove('pa1', ['b2'], '', 'a');
  k.blocksDuplicate('pa1', ['b2']);
  k.blocksDuplicate('pa1', ['b2'], '', 'a');
  k.blocksTurnInto('pa1', ['b2'], 'quote');
  k.blocksTurnInto('pa1', ['b2'], 'heading', 2, true);
  assert.deepStrictEqual(p.sent.map((m) => [m.cmd, m.args]), [
    ['block.paste', { pageId: 'pa1', blockId: 'b2', rich, at: 1, blocks }],
    ['block.paste', { pageId: 'pa1', blockId: 'b2', rich, at: 0, blocks, afterId: 'b1' }],
    ['block.paste', { pageId: 'pa1', blockId: 'b2', rich, at: 1, blocks, inside: true }],
    ['blocks.remove', { pageId: 'pa1', ids: ['b2', 'b3'] }],
    ['blocks.move', { pageId: 'pa1', ids: ['b2'], afterId: 'b4' }],
    ['blocks.move', { pageId: 'pa1', ids: ['b2'], afterId: '', parentId: 'a' }],
    ['blocks.duplicate', { pageId: 'pa1', ids: ['b2'] }],
    ['blocks.duplicate', { pageId: 'pa1', ids: ['b2'], afterId: '', parentId: 'a' }],
    ['blocks.turnInto', { pageId: 'pa1', ids: ['b2'], type: 'quote' }],
    ['blocks.turnInto', { pageId: 'pa1', ids: ['b2'], type: 'heading', level: 2, toggle: true }],
  ]);
  assert.ok(p.sent.every((m) => /^a:[0-9a-f-]{36}$/.test(m.tx)), '書く頼みに tx が無い');
  const names = [.../const APP_COMMANDS = new Set\(\[([^\]]*)\]\)/.exec(PRELOAD)[1].matchAll(/'([\w.]+)'/g)].map((x) => x[1]);
  for (const c of ['block.paste', 'blocks.remove', 'blocks.move', 'blocks.duplicate', 'blocks.turnInto', 'blocks.setColor']) assert.ok(names.includes(c) && core.COMMANDS[c].roles.includes('app'), c);
});


// ---------------------------------------------------------------- EK-2 直し（2026-10-29 の点検。R128〜R130）
const maxOrd = (db, id = 'pa1') => db.prepare('select max(length(ord)) as m from blocks where page_id = ? and trashed_at is null').get(id).m;
test('EK-2 直し（I1・R128）: 2,000 行近い貼り付けでも並びの鍵は短い（等しい間で作る）。同じ所への貼り付けを重ねても鍵は少しずつしか伸びない。oplog の1行も小さい', BIG, () => withDb((db) => {
  const flat = (k, w) => Array.from({ length: k }, (_, i) => P('bullet', `${w}${i}`));
  const before = maxOrd(db);
  const r = paste(db, { blockId: 'b2', rich: [run1('来月の予算案の作成を担当Aが進める')], at: 17, blocks: flat(1994, '行') });
  assert.strictEqual(r.ok, true, r.code);
  assert.ok(maxOrd(db) <= before + 4, `鍵が長い（${maxOrd(db)} 字）`);
  const bytes = db.prepare('select length(ops) as n from oplog where tx = ?').get(r.tx).n;
  assert.ok(bytes < 700 * 1024, `oplog の1行が大きい（${bytes}）`);
  // 戻してから、同じ所（b2 の後ろ）に 300 行ずつ5回
  assert.strictEqual(revert(db, [r.tx]).ok, true);
  for (let k = 0; k < 5; k++) assert.strictEqual(paste(db, { blockId: 'b2', rich: [run1('来月の予算案の作成を担当Aが進める')], at: 17, blocks: flat(300, `回${k}の`) }).ok, true);
  assert.ok(maxOrd(db) <= before + 20, `重ねた貼り付けで鍵が伸びすぎる（${maxOrd(db)} 字）`);
  const ids = flatIds(get(db));
  assert.strictEqual(ids.length, 6 + 1500);
  assert.deepStrictEqual(get(db).blocks.slice(2, 4).map((b) => b.text), ['回4の0', '回4の1'], '並びの順が違う');
}));

test('EK-2 直し（I2・M2・R129）: 命令の後のページが 2,000 行・1MB を越える block.paste・blocks.duplicate・block.duplicate は too-big で何も変えない', BIG, () => withDb((db) => {
  const flat = (k) => Array.from({ length: k }, (_, i) => P('bullet', `行${i}`));
  assert.strictEqual(paste(db, { blockId: 'b6', rich: [run1('議事録を共有フォルダに置いておく')], at: 16, blocks: [P('toggle', '親', { children: flat(1099) })] }).ok, true);
  const was = JSON.stringify(raw(db));
  const n0 = oplogN(db);
  const big = paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: flat(1001) });
  assert.deepStrictEqual([big.ok, big.code, big.retry], [false, 'too-big', false]);
  const head = get(db).blocks.find((b) => b.type === 'toggle').id;
  for (const r of [call(db, 'blocks.duplicate', { pageId: 'pa1', ids: [head] }), call(db, 'block.duplicate', { pageId: 'pa1', blockId: head })]) {
    assert.deepStrictEqual([r.ok, r.code], [false, 'too-big']);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was, '断った命令で何か変わった');
  assert.strictEqual(oplogN(db), n0);
  // ちょうど 2,000 行までは通る（6 + 1100 + 894）
  assert.strictEqual(paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: flat(894) }).ok, true);
  assert.strictEqual(flatIds(get(db)).length, 2000);
}));

test('EK-2 直し（I2・R129）: ページの JSON が 1MB を越える貼り付けは too-big（1回の頼みが 1MB の内でも）', BIG, () => withDb((db) => {
  const row = (i) => P('paragraph', `${i}`.padEnd(90000, 'あ'));
  assert.strictEqual(paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: [row(1), row(2), row(3)] }).ok, true);
  const r = paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: [row(4)] });
  assert.deepStrictEqual([r.ok, r.code], [false, 'too-big']);
}));

test('EK-2 直し（I3・R130・R65）: テキストにした AI の節の見出しを子に動かしてから見出しに戻すと、人の見出し（AI の節の見出しの子にはならない）。最上位なら今どおり AI の見出しに戻る', T, () => withDb((db) => {
  assert.strictEqual(call(db, 'block.turnInto', { pageId: 'pa1', blockId: 'b1', type: 'paragraph' }).ok, true);
  assert.strictEqual(find(get(db), 'b1').b.aiHeading, true);
  assert.strictEqual(call(db, 'block.move', { pageId: 'pa1', blockId: 'b1', afterId: '', parentId: 'b2' }).ok, true);
  for (const r of [call(db, 'blocks.turnInto', { pageId: 'pa1', ids: ['b1'], type: 'heading', level: 2 })]) assert.strictEqual(r.ok, true, r.code);
  const l = find(get(db), 'b1');
  assert.deepStrictEqual([l.parent && l.parent.id, l.b.type, l.b.citeState, l.b.aiHeading], ['b2', 'heading', 'manual', undefined]);
  assert.strictEqual(BT.aiSectionHead(l.b), false, 'AI の節の見出しが子になった');
  // 外に出して、もう一度テキスト → 見出し（block.turnInto）。最上位なら AI の見出しに戻らない（もう人の見出し）
  assert.strictEqual(call(db, 'block.turnInto', { pageId: 'pa1', blockId: 'b1', type: 'paragraph' }).ok, true);
  assert.strictEqual(find(get(db), 'b1').b.aiHeading, undefined, '人の見出しをテキストにして AI の印が付いた');
}));

// ---------------------------------------------------------------- EK-3 直し（2026-10-30 の点検。R143）
test('EK-3 直し（R143）: 貼り付けの後のページは、main が送り直す形（page.get の答え＋{ page, baseRev }）と残り（FIT_RESERVE）で 1MB を見る。通った貼り付けの後は main の page.put が通り、ぎりぎりで越えるものは too-big で何も変えない', BIG, () => withDb((db) => {
  const L = 1024 * 1024;
  const wire = () => { const g = call(db, 'page.get', { id: 'pa1' }, 'main').result.page; return Buffer.byteLength(JSON.stringify({ page: g, baseRev: g.rev }), 'utf8'); };
  const putOk = () => { const g = call(db, 'page.get', { id: 'pa1' }, 'main').result.page; return call(db, 'page.put', { page: g, baseRev: g.rev }, 'main'); };
  // 文の合わせて n 字ほど（1行は 9 万字まで。行ごとの欄の字の分を 120 として引く）
  const fill = (n) => { const out = []; for (let left = n; left > 0; left -= 90000 + 120) out.push(P('paragraph', 'x'.repeat(Math.max(1, Math.min(90000, left - 120))))); return out; };
  const w0 = wire();
  // 1つ目: 送り直す形で L - 8,000 ほどまで（通る）
  const a = paste(db, { blockId: 'b6', rich: [run1('議事録を共有フォルダに置いておく')], at: 16, blocks: fill(L - 8000 - w0) });
  assert.strictEqual(a.ok, true, a.code);
  const p1 = putOk();
  assert.strictEqual(p1.ok, true, `通った貼り付けの後の main の page.put が ${p1.code}`);
  const w1 = wire();
  assert.ok(w1 < L - 4096 && w1 > L - 12000, `w1=${w1}`);
  // 2つ目: 送り直す形で L - 1,000 ほど（ページの素の JSON では収まるが、main の page.put の残りが無い）→ too-big
  const was = JSON.stringify(raw(db));
  const b = paste(db, { blockId: 'b6', rich: [run1('議事録を共有フォルダに置いておく')], at: 16, blocks: fill(L - 1000 - w1) });
  assert.deepStrictEqual([b.ok, b.code], [false, 'too-big'], '送り直す形の残りの無い貼り付けを通した');
  assert.strictEqual(JSON.stringify(raw(db)), was, '断った貼り付けで何かが変わった');
  assert.strictEqual(putOk().ok, true);
}, { blocks: [...samplePage('pa1').page.blocks, ...Array.from({ length: 8 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', text: 'y'.repeat(100000), citeState: 'manual', cites: [] }))] }));

// ================================================================ 0.14.0 MB-2（計画 docs/plans/2026-10-26-140.md の決めたこと 59〜64・69・70・R60・R74・R75・R76・BQ28 (a)・F106）
// メモの行を保存する命令 page.setMemoDoc（素の文字のメモ memo と検索の欄 fold を memoPlain で作り直す・1回で元に戻る・要約の欄の命令にしない）・
// 古い素の文字の口 page.setMemo の断り・雛形（page.setType）と締め（meeting.finalize・meeting.recover）も行で・読む所（MCP・検索・一覧・書き出し）は同じ素の文字
const MD = require('../src/memoDoc');
const minutes = require('../src/minutes');
const { pageFold } = require('../src/db/ops');
const MEMO_DOC = [
  { id: 'm1', type: 'heading', level: 3, text: '目的', citeState: 'manual' },
  { id: 'm2', type: 'bullet', text: '値引きの上限を決める', rich: [{ t: '値引きの', m: ['b'] }, { t: '上限', m: [['link', 'https://example.invalid/a']] }, { t: 'を決める' }], citeState: 'manual' },
  { id: 'm3', type: 'bullet', text: '会場を押さえる', citeState: 'manual', children: [{ id: 'm4', type: 'paragraph', text: '子の行の文', citeState: 'manual' }] },
];
const MEMO_PLAIN = '■ 目的\n- 値引きの上限を決める\n- 会場を押さえる\n  子の行の文\n';
const MEMO_DOC2 = [{ id: 'm1', type: 'paragraph', text: '別の語で書き直したメモ', citeState: 'manual' }];
const memoRow = (db, id = 'pa1') => db.prepare('select text, attrs, fold from blocks where id = ?').get(id);
// json-backend との比べ（db-commands.test.js と同じ: 時刻・rev・DB だけの印 summaryEdited・空の children・経過の時刻を落とす）
const plainCmp = (v) => JSON.parse(JSON.stringify(v, function (k, x) {
  if (['updatedAt', 'rev', 'blockId', 'summaryEdited'].includes(k) || (k === 'children' && Array.isArray(x) && x.length === 0)) return undefined;
  if (k === 'at' && this && typeof this.s === 'string' && typeof this.by === 'string') return undefined;
  return x;
}));

test('MB-2・F106: page.setMemoDoc で memoDoc が入り、memo は memoPlain・ページの行の fold はその memo から（検索でメモの語が引ける）・oplog 1行・同じ tx の2回で1回だけ', T, () => withDb((db) => {
  assert.strictEqual(MD.memoPlain(MEMO_DOC), MEMO_PLAIN, '前提: 種の素の文字');
  assert.deepStrictEqual(call(db, 'pages.list', { q: '値引きの上限' }).result, [], '前提: 書く前は当たらない');
  const n0 = oplogN(db);
  const tx = txOf('app');
  const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }, 'app', tx);
  assert.strictEqual(r.ok, true, r.code);
  assert.ok(r.changed, '書いた命令に changed が無い');
  assert.strictEqual(oplogN(db), n0 + 1);
  assert.deepStrictEqual(get(db).memoDoc, MD.validateMemoDoc(MEMO_DOC));
  assert.strictEqual(get(db).memo, MEMO_PLAIN);
  assert.strictEqual(r.result.memo, MEMO_PLAIN);
  const row = memoRow(db);
  assert.strictEqual(row.fold, pageFold(row.text, MEMO_PLAIN), 'ページの行の fold がメモの素の文字から作り直されていない');
  assert.deepStrictEqual(call(db, 'pages.list', { q: '値引きの上限' }).result.map((e) => e.id), ['pa1'], '検索でメモの語が引けない');
  assert.deepStrictEqual(call(db, 'pages.list', { q: '子の行の文' }).result.map((e) => e.id), ['pa1']);
  // 同じ tx の送り直しは1回だけ（間に別の直しが入っても上書きしない）
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC2 }).ok, true);
  const n1 = oplogN(db);
  const again = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }, 'app', tx);
  assert.deepStrictEqual([again.ok, again.dup, again.dupChanged], [true, true, true]);
  assert.strictEqual(oplogN(db), n1, '送り直しが新しい命令として効いた');
  assert.strictEqual(get(db).memo, '別の語で書き直したメモ\n');
  // 役 main は呼べない（画面の命令）
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }, 'main').code, 'forbidden');
}));

test('MB-2・F106: edit.revert で前の memoDoc と memo と fold に戻る・後から別の page.setMemoDoc が入っていれば stale', T, () => withDb((db) => {
  const a = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
  tick();
  const b = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC2 });
  assert.deepStrictEqual([a.ok, b.ok], [true, true]);
  assert.deepStrictEqual(call(db, 'pages.list', { q: '値引きの上限' }).result, []);
  const at = tick();
  const r = revert(db, [b.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.deepStrictEqual(get(db).memoDoc, MD.validateMemoDoc(MEMO_DOC));
  assert.strictEqual(get(db).memo, MEMO_PLAIN);
  assert.strictEqual(get(db).updatedAt, at, '直した時刻が今でない');
  const row = memoRow(db);
  assert.strictEqual(row.fold, pageFold(row.text, MEMO_PLAIN));
  assert.deepStrictEqual(call(db, 'pages.list', { q: '値引きの上限' }).result.map((e) => e.id), ['pa1']);
  assert.deepStrictEqual(call(db, 'pages.list', { q: '別の語で書き直' }).result, []);
  // やり直し（戻した行をもう一度戻す）
  assert.strictEqual(revert(db, [r.tx]).ok, true);
  assert.strictEqual(get(db).memo, '別の語で書き直したメモ\n');
  // 後から別の page.setMemoDoc が入った後の古い歩みは stale で何も変えない
  const was = JSON.stringify(raw(db));
  const s = revert(db, [a.tx]);
  assert.deepStrictEqual([s.ok, s.code], [false, 'stale']);
  assert.strictEqual(JSON.stringify(raw(db)), was);
  // 最初の page.setMemoDoc を戻すと memoDoc の無いページ（memo は前の素の文字）に戻る
  const c = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }, 'app');
  assert.strictEqual(revert(db, [c.tx]).ok, true);
  assert.strictEqual(get(db).memo, '別の語で書き直したメモ\n');
}, {}, []));

test('MB-2・F106: memoDoc のないページの最初の page.setMemoDoc を戻すと memoDoc が消え、memo と fold も前の素の文字', T, () => withDb((db) => {
  const before = get(db);
  const a = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
  assert.strictEqual(a.ok, true, a.code);
  const r = revert(db, [a.tx]);
  assert.strictEqual(r.ok, true, r.code);
  assert.strictEqual(Object.hasOwn(raw(db), 'memoDoc'), false, '戻しても memoDoc が残った');
  assert.strictEqual(get(db).memo, before.memo);
  assert.strictEqual(memoRow(db).fold, pageFold(memoRow(db).text, before.memo));
}, { memo: '前からの素の文字のメモ' }));

test('MB-2・F106: 2,001 行・1MB 越え・10 万字を越える memo・照らしに外れる行 → bad-args で何も変えない', BIG, () => withDb((db) => {
  const rows = (n, text) => Array.from({ length: n }, (_, i) => ({ id: `m${i + 1}`, type: 'paragraph', text, citeState: 'manual' }));
  const bads = [
    rows(2001, 'a'),
    rows(1500, 'あ'.repeat(300)),                                                     // 頼みの全部が 1MB を越える
    rows(2000, 'い'.repeat(60)),                                                      // memoPlain が 10 万字を越える
    [{ id: 'b1', type: 'paragraph', text: 'ID の頭が m でない' }],
    [{ id: 'm1', type: 'paragraph', text: '出典', cites: ['s2'] }],
    [{ id: 'm1', type: 'bullet', text: '担当', assignee: '担当A' }],
    [{ id: 'm1', type: 'paragraph', text: '', rich: [{ t: '色が二つ', m: [['color', 'red'], ['bg', 'blue']] }] }],
    [{ id: 'm1', type: 'paragraph', text: '', rich: [{ t: '開けない', m: [['link', 'javascript:alert(1)']] }] }],
    [{ id: 'm1', type: 'nothing', text: '知らない型' }],
    [{ id: 'm1', type: 'paragraph', text: 'a' }, { id: 'm1', type: 'paragraph', text: '重なる ID' }],
    'メモの文',
  ];
  const was = JSON.stringify(raw(db));
  const n0 = oplogN(db);
  for (const [i, doc] of bads.entries()) {
    const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc });
    assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], `${i}`);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was, '断った頼みで何かが変わった');
  assert.strictEqual(oplogN(db), n0);
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: rows(2000, 'う') }).ok, true, '2,000 行は通る');
}));

test('MB-2・F106: memoDoc のあるページに page.setMemo（素の文字）→ bad-args（行と飾りを黙って捨てない）・無いページは今どおり', T, () => withDb((db) => {
  const m = call(db, 'page.setMemo', { id: 'pa1', memo: '素の文字のメモ' });
  assert.deepStrictEqual([m.ok, m.result.memo], [true, '素の文字のメモ']);
  assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }).ok, true);
  const was = JSON.stringify(raw(db));
  for (const role of ['app', 'main']) {
    const r = call(db, 'page.setMemo', { id: 'pa1', memo: '行を捨てる素の文字' }, role);
    assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], role);
  }
  assert.strictEqual(JSON.stringify(raw(db)), was);
}));

test('MB-2・F106: page.setType は、前の版の雛形のままのメモを memo と memoDoc の両方で空にする（手を付けていないときだけ）。json-backend も同じ答え', T, async () => {
  const M = require('../src/memoTypes');
  const { jsonTwin } = require('./helpers/dbtmp');
  const t = tmpDb(); const j = jsonTwin();
  try {
    const { db } = t.open();
    const seed = async (id, patch) => { const { page, segments } = samplePage(id); page.blocks = page.blocks.map((b) => ({ ...b, id: `${id}${b.id}` })); Object.assign(page, patch); t.seed(page, segments); await j.seed(page, segments); };
    await seed('pt1', { memo: '' });
    await seed('pt2', { memo: '予算の相談をする' });
    await seed('pt3', { memo: M.memoPreset('points'), memoDoc: MD.memoFromText(M.memoPreset('points')) });
    await seed('pt4', { memo: MEMO_PLAIN, memoDoc: MD.validateMemoDoc(MEMO_DOC) });
    for (const id of ['pt1', 'pt2', 'pt3', 'pt4']) {
      const args = { id, type: 'sales', preset: true };
      const r = call(db, 'page.setType', args);
      assert.strictEqual(r.ok, true, id);
      assert.deepStrictEqual(plainCmp(r.result), plainCmp(await j.call('page.setType', args)), id);
      const p = get(db, id);
      assert.strictEqual(MD.memoPlain(p.memoDoc || []) || p.memo, p.memo, `${id}: memo と memoDoc が食い違う`);
    }
    assert.deepStrictEqual(get(db, 'pt1').memoDoc, undefined, '空のメモに行を入れた');
    assert.strictEqual(get(db, 'pt1').memo, '');
    assert.deepStrictEqual([get(db, 'pt3').memo, get(db, 'pt3').memoDoc], ['', undefined], '雛形の行のままのメモが空にならない');
    assert.strictEqual(get(db, 'pt2').memoDoc, undefined, '人の文のメモに行を作った');
    assert.strictEqual(get(db, 'pt2').memo, '予算の相談をする');
    assert.deepStrictEqual(get(db, 'pt4').memoDoc, MD.validateMemoDoc(MEMO_DOC), '人の行のメモを雛形で上書きした');
    assert.strictEqual(get(db, 'pt4').memo, MEMO_PLAIN);
  } finally { t.done(); j.done(); }
});

test('MB-2・F106: 締め（meeting.finalize）と復旧（meeting.recover）に memoDoc を渡すとそれを持ち（memo は memoPlain）、無いか照らしに外れれば memo だけ（今と同じ）', T, () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const page = (extra) => ({ title: '', memo: '下書きの素の文字', blocks: [], createdAt: '2026-10-19T00:00:00.000Z', ...extra });
    const fin = (pageId, extra) => call(db, 'meeting.finalize', { pageId, segments: [], page: page(extra) }, 'main');
    let r = fin('pf1', { memoDoc: MEMO_DOC });
    assert.strictEqual(r.ok, true, r.code);
    assert.deepStrictEqual([r.result.memoDoc, r.result.memo], [MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN]);
    assert.strictEqual(memoRow(db, 'pf1').fold, pageFold('', MEMO_PLAIN));
    r = fin('pf2', {});
    assert.deepStrictEqual([r.result.memoDoc, r.result.memo], [undefined, '下書きの素の文字']);
    r = fin('pf3', { memoDoc: [{ id: 'x1', type: 'paragraph', text: '壊れた行の形' }] });
    assert.deepStrictEqual([r.ok, r.result.memoDoc, r.result.memo], [true, undefined, '下書きの素の文字'], '照らしに外れる行の形を持った・締めを断った');
    const rec = call(db, 'meeting.recover', { pageId: 'pf4', segments: [], page: page({ recovered: true, memoDoc: MEMO_DOC }) }, 'main');
    assert.deepStrictEqual([rec.ok, rec.result.page.memoDoc, rec.result.page.memo], [true, MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN]);
    const rec2 = call(db, 'meeting.recover', { pageId: 'pf5', segments: [], page: page({ recovered: true, memoDoc: 'メモ' }) }, 'main');
    assert.deepStrictEqual([rec2.ok, rec2.result.page.memoDoc, rec2.result.page.memo], [true, undefined, '下書きの素の文字']);
  } finally { t.done(); }
});

test('MB-2・F106・決めたこと 69: MCP の get_meeting のメモは memo と同じ素の文字（** や見出しの # やリンクの住所が出ない）・chunkMemo と箇所の検索も同じ。一覧の検索の文・議事録の書き出しも memoPlain', T, () => {
  const { mcpDb } = require('./helpers/mcpdb');
  const tools = require('../src/mcp/tools');
  const P = require('../src/mcp/passages');
  const m = mcpDb({ only: ['plain1'] });
  try {
    const id = m.ids.plain1;
    m.call('app', 'page.setMemoDoc', { id, doc: MEMO_DOC });
    const page = m.call('app', 'page.get', { id }).page;
    assert.strictEqual(page.memo, MEMO_PLAIN);
    m.close();
    const mcp = (name, args) => tools.callTool(name, args, { sqlite, dataDir: m.dataDir, now: () => new Date('2026-10-21T03:00:00.000Z') });
    const g = mcp('get_meeting', { id });
    assert.strictEqual(g.isError, false);
    assert.ok(g.text.includes('## メモ\n> ■ 目的\n> - 値引きの上限を決める\n> - 会場を押さえる\n>   子の行の文\n'), g.text);
    const memoSec = g.text.slice(g.text.indexOf('## メモ\n'), g.text.indexOf('\n## 文字起こし'));
    for (const w of ['**', '#', 'example.invalid', '](']) assert.ok(!memoSec.slice(3).includes(w), `MCP のメモに ${w}: ${memoSec}`);
    assert.ok(!g.text.includes('example.invalid'), 'MCP の答えにメモのリンクの住所');
    assert.deepStrictEqual(P.chunkMemo(page.memo), P.chunkMemo(MEMO_PLAIN));
    const s = mcp('search_passages', { query: '値引きの上限' });
    assert.ok(/場所: \[メモ/.test(s.text), s.text);
    for (const w of ['**', 'example.invalid']) assert.ok(!s.text.includes(w), `箇所の検索に ${w}`);
    // 一覧の検索の文（memoText）・議事録の書き出し（Markdown）は素の文字のメモ
    assert.strictEqual(R.summarize(page).memoText, MEMO_PLAIN);
    assert.ok(minutes.blocksToMarkdown(page, []).includes(`## メモ・アジェンダ\n${MEMO_PLAIN.trim()}\n\n`));
  } finally { m.done(); }
});

test('MB-2・F106: json-backend の page.setMemoDoc・page.setMemo の断りは DB と同じ答え', T, async () => {
  const { jsonTwin } = require('./helpers/dbtmp');
  const t = tmpDb(); const j = jsonTwin();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed(page, segments); await j.seed(page, segments);
    for (const doc of [MEMO_DOC, MEMO_DOC2, MEMO_DOC2]) {
      const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc });
      assert.strictEqual(r.ok, true, r.code);
      assert.deepStrictEqual(plainCmp(r.result), plainCmp(await j.call('page.setMemoDoc', { id: 'pa1', doc })));
    }
    assert.strictEqual(call(db, 'page.setMemo', { id: 'pa1', memo: 'x' }).code, 'bad-args');
    await assert.rejects(j.call('page.setMemo', { id: 'pa1', memo: 'x' }), (e) => e.message === 'bad-args' && e.code === 'bad-args');
    await assert.rejects(j.call('page.setMemoDoc', { id: 'pa1', doc: [{ id: 'b1', type: 'paragraph', text: 'x' }] }), (e) => e.code === 'bad-args');
    assert.strictEqual(await j.call('page.setMemoDoc', { id: 'nope', doc: MEMO_DOC }), null);
    assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'nope', doc: MEMO_DOC }).result, null);
  } finally { t.done(); j.done(); }
});

// 0.15.0 PH-2（計画 docs/plans/2026-11-03-150.md の「意図して変えるテスト」・R7）で意図して直した: ページの木の4つを足して 33（照らしは同じ）
// 0.15.0 PL-2（計画 docs/plans/2026-11-03-150.md の Task PL-2）で意図して直した: page.setIcon・page.setLook を足して 35
// 0.16.0 DS-3（計画 docs/plans/2026-11-04-160.md の「意図して変えるテスト」）で意図して直した: データベース・行・列・ビューの 22 の命令を足して 57（照らしは同じ）
// 0.16.0 DV-2（計画 docs/plans/2026-11-04-160.md の「意図して変えるテスト」・R63）で意図して直した: 種類を変える前に数を見る読む命令 col.typeCheck を足して 58（照らしは同じ）
// 0.16.0 DR-1（計画 docs/plans/2026-11-04-160.md の「意図して変えるテスト」・R99）で意図して直した: リレーションとサブアイテムの命令 rel.link・rel.unlink・db.setSub・rel.find を足して 62（照らしは今の役 app の命令と同じ集まり）
// 0.16.0 DL-1 (1)（計画 docs/plans/2026-11-04-160.md の「意図して変えるテスト」・R105・R111）で意図して直した: リンクドビューの行を置く block.insertDbView とデータベースの題名 db.setTitle を足して 64（照らしは今の役 app の命令と同じ集まり）
test('MB-2: preload の APP_COMMANDS（58）は役 app の命令と同じ集まり。koeApp.pageSetMemoDoc は dbCall の1回で tx が付き、ok で changed なら onEditStep に { cmd, pageId: id, step }', T, async () => {
  const names = [.../const APP_COMMANDS = new Set\(\[([^\]]*)\]\)/.exec(PRELOAD)[1].matchAll(/'([\w.]+)'/g)].map((x) => x[1]);
  // 0.17.0 PD-1（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」）で意図して直した: 空の白紙のページをデータベースにする page.toDb を足して 65（照らしは同じ）
  // 0.17.0 LK-1（「意図して変えるテスト」）で意図して直した: データベースのロック db.setLock を足して 66（照らしは同じ）
  // 0.17.0 TK-2（「意図して変えるテスト」）で意図して直した: ［タスクにする］todo.toTask を足して 67（照らしは同じ）
  // 0.17.0 RT-1（「意図して変えるテスト」）で意図して直した: 行のテンプレートの tpl.add・tpl.dup・tpl.remove・tpl.setDefault・row.fromTpl を足して 72（照らしは同じ）
  // 0.18.0 CW-1（計画 docs/plans/2026-11-18-180.md の「意図して変えるテスト」）で意図して直した: Claude の変更の控えの一覧と戻す page.claudeSnaps・page.claudeRevert を足して 74（照らしは同じ）
  // 0.18.0 XE-1（同じ「意図して変えるテスト」の行）で意図して直した: Ctrl+Z・Ctrl+Y の印を1つ動かす edit.textStep を足して 75（照らしは同じ）
  // 0.18.0 XN-1（同じ「意図して変えるテスト」の行）で意図して直した: ページの複製 page.duplicate を足して 76（照らしは同じ）
  // 0.22.3 で意図して直した（計画 docs/plans/2026-12-17-cellcopy.md の C6。セルのコメントの命令 cmt.* 5つ）: 76 → 81（意図「役 app の命令と同じ集まり」は残す）
  // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の page.setLook を消した: 81 → 80
  // ［議事録にする…］（計画 docs/plans/2026-12-27-minutes-import.md）で意図して変えた: meeting.fromPageLook と meeting.fromPage を足した: 80 → 82
  // 出席者（計画 docs/plans/2026-12-28-attendees.md）で意図して変えた: page.setAttendees を足した: 82 → 83
  // ノートの画像（D264）で意図して変えた: block.insertImage と block.imageWidth を足した: 83 → 85
  assert.strictEqual(names.length, 85);
  assert.deepStrictEqual(names.sort(), Object.keys(core.COMMANDS).filter((k) => core.COMMANDS[k].roles.includes('app')).sort());
  assert.deepStrictEqual(core.COMMANDS['page.setMemoDoc'].roles, ['app']);
  const { k, givePort } = loadPreload();
  const p = givePort();
  const seen = [];
  k.onEditStep((s) => seen.push(structuredClone(s)));
  const w = k.pageSetMemoDoc('pa1', MEMO_DOC);
  const msg = p.sent[0];
  assert.deepStrictEqual([msg.cmd, msg.args], ['page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC }]);
  assert.match(msg.tx, /^a:[0-9a-f-]{36}$/);
  p.reply(msg.id, { ok: true, result: { id: 'pa1' }, changed: true });
  await w;
  assert.deepStrictEqual(seen, [{ cmd: 'page.setMemoDoc', pageId: 'pa1', step: msg.tx }]);
});

test('MB-2・R74・BQ28 (a): page.setMemoDoc は録音中の写しのページ（要約の欄の鍵）でも書け、summaryEdited を付けない。同じ doc なら操作の空の行で changed が無い（答えは今のページ）。要約の行を変えずにメモの文だけ直した doc も書かれる', T, () => {
  // 鍵の無いページ: 要約の行は変えずにメモだけ
  withDb((db) => {
    const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
    assert.strictEqual(r.ok, true, r.code);
    assert.strictEqual(get(db).memo, MEMO_PLAIN, '要約の行が同じなのでメモの直しを捨てた（R45 を通した）');
    assert.strictEqual(raw(db).summaryEdited, undefined, 'メモの直しに手直しの印を付けた');
    const same = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
    assert.deepStrictEqual([same.ok, same.changed], [true, undefined], '同じ doc で changed が付いた');
    assert.deepStrictEqual(opsOf(db, same.tx), []);
    assert.strictEqual(same.result.memo, MEMO_PLAIN, '同じ doc の答えが今のページでない');
  });
  // 録音中の写し（要約の欄の鍵）
  withDb((db) => {
    assert.strictEqual(call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '鍵の間の直し' } }).code, 'locked', '前提: 要約の欄の鍵');
    const r = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
    assert.strictEqual(r.ok, true, r.code);
    assert.strictEqual(get(db).memo, MEMO_PLAIN);
    assert.strictEqual(raw(db).summaryEdited, undefined);
  }, { meeting: { phase: 'recording', recovered: false } });
});

test('MB-2・R76: メモの歩みと要約の歩みを混ぜた edit.revert → bad-args。メモだけの edit.revert は鍵の間でも戻り、summaryEdited を立てない。memo・memoDoc・fold は戻り、updatedAt は今', T, () => {
  withDb((db) => {
    const s = call(db, 'block.update', { pageId: 'pa1', blockId: 'b2', patch: { text: '直した要点の文をここに書いた' } });
    const m = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
    assert.deepStrictEqual([s.ok, m.ok], [true, true]);
    const was = JSON.stringify(raw(db));
    for (const steps of [[s.tx, m.tx], [m.tx, s.tx]]) {
      const r = revert(db, steps);
      assert.deepStrictEqual([r.ok, r.code], [false, 'bad-args'], JSON.stringify(steps));
    }
    assert.strictEqual(JSON.stringify(raw(db)), was, '混ぜた歩みで何かが変わった');
    // 戻した行（edit.revert の行）も、メモの歩みと要約の歩みは混ぜられない
    const rm = revert(db, [m.tx]);
    assert.strictEqual(rm.ok, true, rm.code);
    assert.deepStrictEqual([revert(db, [rm.tx, s.tx]).code], ['bad-args']);
    assert.strictEqual(revert(db, [s.tx]).ok, true, '要約だけの歩みは戻る');
  });
  withDb((db) => {
    const a = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
    const b = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC2 });
    assert.deepStrictEqual([a.ok, b.ok], [true, true]);
    const at = tick();
    const r = revert(db, [b.tx]);
    assert.strictEqual(r.ok, true, `鍵の間のメモの歩みが戻らない: ${r.code}`);
    const p = raw(db);
    assert.deepStrictEqual([p.memoDoc, p.memo, p.updatedAt], [MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN, at]);
    assert.strictEqual(p.summaryEdited, undefined, 'メモの歩みを戻して手直しの印を立てた');
    assert.strictEqual(memoRow(db).fold, pageFold(memoRow(db).text, MEMO_PLAIN));
    // 最初の保存の歩みは、書くたびの短い行の印（citeSkip）をブロックの行に付けるが、それでもメモの歩み（鍵を見ない・印を立てない）
    assert.ok(opsOf(db, a.tx).some((o) => o.id !== 'pa1' && o.key === 'citeSkip'), '前提: 最初の保存が短い行の印を付ける');
    const r2 = revert(db, [a.tx]);
    assert.strictEqual(r2.ok, true, `最初のメモの歩みが要約の歩みとして断られた: ${r2.code}`);
    assert.deepStrictEqual([raw(db).memoDoc, raw(db).memo, raw(db).summaryEdited], [undefined, '', undefined]);
  }, { meeting: { phase: 'recording', recovered: false } });
});

// ---------------------------------------------------------------- MB-3（R165）: メモの行の大きさで、main の要約の書き戻しと締め・復旧が断られない
const ML = require('../src/mainlib');
// 2,000 行の太字の箇条書き（memoDoc の JSON は 1MB の内・memo は 10 万字の内）
const BIG_MEMO = Array.from({ length: 2000 }, (_, i) => ({ id: `m${(i + 1).toString(36)}`, type: 'bullet', text: 'あ'.repeat(45), rich: [{ t: 'あ'.repeat(45), m: ['b'] }] }));
// main の客と同じ形（答えか、符号の付いた失敗を投げる）
const mainDb = (db, role = 'main') => ({ call: async (cmd, args) => { const r = call(db, cmd, args, role); if (!r.ok) throw Object.assign(new Error(r.code), { code: r.code }); return r.result; } });
const summaryRows = (n) => Array.from({ length: n }, (_, i) => ({ id: `bs${i + 1}`, type: 'bullet', text: '要約の行の文'.repeat(20) }));

test('MB-3（R165）: 大きなメモの行のページでも、main の要約の書き戻し（saveIfExists → page.put）はメモを送らずに書け、保存してあるメモの行と memo のまま（メモを送ると上限で断られる形の再現も見る）', BIG, async () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed(page, segments);
    t.seed({ ...samplePage('pb1').page, id: 'pb1', blocks: [], memo: 'もとのメモ' }, []);
    const set = call(db, 'page.setMemoDoc', { id: 'pa1', doc: BIG_MEMO });
    assert.strictEqual(set.ok, true, set.code);
    const memo = raw(db).memo;
    const g = get(db);
    g.blocks = summaryRows(300);
    assert.strictEqual(call(db, 'page.put', { page: g, baseRev: g.rev }, 'main').code, 'bad-args', '前提: メモの行を載せた書き戻しは上限を越える');
    const saved = await ML.saveIfExists(mainDb(db), 'pa1', (p) => { p.blocks = summaryRows(300); p.summaryError = ''; });
    assert.ok(saved && saved.blocks.length === 300, '要約を書き戻せない');
    assert.deepStrictEqual([raw(db).memoDoc, raw(db).memo], [MD.validateMemoDoc(BIG_MEMO), memo], '書き戻しでメモが変わった');
    // page.put がメモの行を持たなければ、memo も保存してある方（行と素の文字を食い違わせない）
    const g2 = get(db); delete g2.memoDoc; g2.memo = '古い写しの素の文字';
    assert.strictEqual(call(db, 'page.put', { page: g2, baseRev: g2.rev }, 'main').ok, true);
    assert.deepStrictEqual([raw(db).memoDoc, raw(db).memo], [MD.validateMemoDoc(BIG_MEMO), memo], '行のあるページに古い素の文字だけが入った');
    // memoDoc の無いページも、memo を持たない書き戻しは保存してあるメモのまま
    const g3 = get(db, 'pb1'); delete g3.memo; g3.title = '題名を直した';
    assert.strictEqual(call(db, 'page.put', { page: g3, baseRev: g3.rev }, 'main').ok, true);
    assert.deepStrictEqual([raw(db, 'pb1').title, raw(db, 'pb1').memo, raw(db, 'pb1').memoDoc], ['題名を直した', 'もとのメモ', undefined]);
  } finally { t.done(); }
});

test('MB-3（R165）: json-backend の page.put もメモを持たなければ保存してあるメモのまま', T, async () => {
  const { jsonTwin } = require('./helpers/dbtmp');
  const j = jsonTwin();
  try {
    const { page, segments } = samplePage('pa1');
    await j.seed({ ...page, memo: MEMO_PLAIN, memoDoc: MD.validateMemoDoc(MEMO_DOC) }, segments);
    const g = (await j.call('page.get', { id: 'pa1' })).page;
    delete g.memo; delete g.memoDoc; g.title = '題名を直した';
    const r = await j.call('page.put', { page: g });
    assert.deepStrictEqual([r.title, r.memo, r.memoDoc], ['題名を直した', MEMO_PLAIN, MD.validateMemoDoc(MEMO_DOC)]);
  } finally { j.done(); }
});

test('MB-3（R165）: 締め（meeting.finalize）と復旧（meeting.recover）は、メモの行で引数が上限を越えても fitMemoDoc で行を外して保存できる（memo は残る）。越えなければ行のまま', BIG, () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const doc = MD.validateMemoDoc(BIG_MEMO);
    const memo = MD.memoPlain(doc);
    const segs = Array.from({ length: 800 }, (_, i) => ({ id: `s${i + 1}`, atMs: i * 3000, durationMs: 3000, text: `はい、${i + 1} 番目の発言です` }));
    const args = (pageId, extra) => ({ pageId, segments: segs, page: { title: '', memo, memoDoc: doc, blocks: [], createdAt: '2026-10-19T00:00:00.000Z', ...extra } });
    assert.strictEqual(call(db, 'meeting.finalize', args('pf1'), 'main').code, 'bad-args', '前提: メモの行を載せた締めは上限を越える');
    for (const [cmd, extra] of [['meeting.finalize', {}], ['meeting.recover', { recovered: true }]]) {
      const pageId = cmd === 'meeting.finalize' ? 'pf2' : 'pf3';
      const f = ML.fitMemoDoc(args(pageId, extra));
      assert.strictEqual(f.dropped, true, cmd);
      assert.strictEqual(f.args.page.memoDoc, undefined);
      const r = call(db, cmd, f.args, 'main');
      assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`);
      assert.deepStrictEqual([raw(db, pageId).memo, raw(db, pageId).memoDoc, raw(db, pageId).memo.length > 90000], [memo, undefined, true]);
    }
    const small = { pageId: 'pf4', segments: segs.slice(0, 2), page: { title: '', memo: MEMO_PLAIN, memoDoc: MEMO_DOC, blocks: [] } };
    const s = ML.fitMemoDoc(small);
    assert.deepStrictEqual([s.dropped, s.args], [false, small], '上限の内の頼みを変えた');
    assert.deepStrictEqual(ML.fitMemoDoc({ pageId: 'pf5', segments: segs, page: { memo } }), { args: { pageId: 'pf5', segments: segs, page: { memo } }, dropped: false });
  } finally { t.done(); }
});

// ---------------------------------------------------------------- MB-2 直し（2026-11-02 の点検。R166・R167）
test('MB-2 直し（R166・BQ22 (a)）: 最初のメモの歩みが関係の無い短い要約の行に印 citeSkip を付けても、その行を後で消す・［要約を再生成］で行が替わっても、メモの edit.revert は stale にならずに戻る（要約の行は変えない）', BIG, async () => {
  for (const after of ['remove', 'regen']) {
    const t = tmpDb();
    try {
      const { db } = t.open();
      const { page, segments } = samplePage('pa1');
      t.seed(page, segments);
      const m = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
      assert.strictEqual(m.ok, true, m.code);
      assert.ok(opsOf(db, m.tx).some((o) => o.op === 'set' && o.id === 'b3' && o.key === 'citeSkip'), '前提: 最初のメモの歩みが b3 に印を付ける');
      if (after === 'remove') assert.strictEqual(call(db, 'block.remove', { pageId: 'pa1', blockId: 'b3' }).ok, true);
      else assert.ok(await ML.saveIfExists(mainDb(db), 'pa1', (p) => { p.blocks = summaryRows(3); }), '前提: 要約を作り直せない');
      const blocks = JSON.stringify(get(db).blocks);
      const r = revert(db, [m.tx]);
      assert.strictEqual(r.ok, true, `${after}: ${r.code}`);
      assert.deepStrictEqual([raw(db).memoDoc, raw(db).memo], [undefined, page.memo], after);
      assert.strictEqual(JSON.stringify(get(db).blocks), blocks, `${after}: 要約の行が変わった`);
      // 後からメモが変わっていれば今どおり stale
      const m2 = call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC });
      assert.strictEqual(call(db, 'page.setMemoDoc', { id: 'pa1', doc: MEMO_DOC2 }).ok, true);
      assert.strictEqual(revert(db, [m2.tx]).code, 'stale', after);
    } finally { t.done(); }
  }
});

test('MB-2 直し（R167）: page.put に照らしに外れる memoDoc が来たら締めと同じく捨てて memo だけ、合えば整えた行と memoPlain の memo を持つ。json-backend も同じ答え', T, async () => {
  const { jsonTwin } = require('./helpers/dbtmp');
  const t = tmpDb(); const j = jsonTwin();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    t.seed(page, segments); await j.seed(page, segments);
    const put = async (extra) => {
      const g = get(db); const r = call(db, 'page.put', { page: { ...g, ...extra }, baseRev: g.rev }, 'main');
      assert.strictEqual(r.ok, true, r.code);
      const jg = (await j.call('page.get', { id: 'pa1' })).page;
      const jr = await j.call('page.put', { page: { ...jg, ...extra } });
      return [raw(db), jr];
    };
    for (const [d, jr] of [await put({ memo: '素の文字', memoDoc: [{ id: 'x1', type: 'paragraph', text: '壊れた行' }] })]) {
      assert.deepStrictEqual([d.memoDoc, d.memo], [undefined, '素の文字'], '壊れた行の形を持った');
      assert.deepStrictEqual([jr.memoDoc, jr.memo], [undefined, '素の文字'], 'json-backend');
    }
    for (const [d, jr] of [await put({ memo: '食い違う素の文字', memoDoc: MEMO_DOC })]) {
      assert.deepStrictEqual([d.memoDoc, d.memo], [MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN]);
      assert.deepStrictEqual([jr.memoDoc, jr.memo], [MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN], 'json-backend');
    }
  } finally { t.done(); j.done(); }
});

test('MB-3 直し（小さな頼み 2・R180）: page.put に照らしに外れる memoDoc だけ（memo なし）が来たら、保存してあるメモの行と素の文字のメモのまま（外れた行で消さない）。json-backend も同じ答え', T, async () => {
  const { jsonTwin } = require('./helpers/dbtmp');
  const t = tmpDb(); const j = jsonTwin();
  try {
    const { db } = t.open();
    const { page, segments } = samplePage('pa1');
    const stored = { ...page, memo: MEMO_PLAIN, memoDoc: MD.validateMemoDoc(MEMO_DOC) };
    t.seed(stored, segments); await j.seed(stored, segments);
    const g = get(db);
    const { memo, memoDoc, ...rest } = g;   // eslint-disable-line no-unused-vars
    const bad = [{ id: 'x1', type: 'paragraph', text: '壊れた行' }];
    const r = call(db, 'page.put', { page: { ...rest, memoDoc: bad, durationSec: 4321 }, baseRev: g.rev }, 'main');
    assert.strictEqual(r.ok, true, r.code);
    const d = raw(db);
    assert.deepStrictEqual([d.durationSec, d.memoDoc, d.memo], [4321, MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN], '外れた行で保存してあるメモが消えた');
    const jg = (await j.call('page.get', { id: 'pa1' })).page;
    const { memo: jm, memoDoc: jd, ...jrest } = jg;   // eslint-disable-line no-unused-vars
    const jr = await j.call('page.put', { page: { ...jrest, memoDoc: bad, durationSec: 4321 } });
    assert.deepStrictEqual([jr.durationSec, jr.memoDoc, jr.memo], [4321, MD.validateMemoDoc(MEMO_DOC), MEMO_PLAIN], 'json-backend');
  } finally { t.done(); j.done(); }
});

// ---------------------------------------------------------------- MB-2 直し2（2026-11-03 の版の点検 M-3。R210）
test('MB-2 直し2・M-3（R210）: 行を増やす命令の大きさの照らし（pageFits）は、main が送り直す形と同じくメモ（memo・memoDoc）を数えない。大きなメモのページでも小さな block.paste・blocks.duplicate は通り、その後の main の書き戻し（メモを外した page.put）も通る', BIG, () => withDb((db) => {
  const g0 = call(db, 'page.get', { id: 'pa1' }, 'main').result.page;
  assert.ok(Buffer.byteLength(JSON.stringify({ page: g0, baseRev: g0.rev }), 'utf8') > 1024 * 1024, '種の前提: メモを入れた形は 1MB を越える');
  const p = paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: [P('paragraph', '小さな行')] });
  assert.strictEqual(p.ok, true, `大きなメモのページの小さな貼り付けを断った: ${p.code}`);
  const d = call(db, 'blocks.duplicate', { pageId: 'pa1', ids: ['b3'] });
  assert.strictEqual(d.ok, true, `大きなメモのページの小さな複製を断った: ${d.code}`);
  const g = call(db, 'page.get', { id: 'pa1' }, 'main').result.page;
  delete g.memo; delete g.memoDoc;   // main の saveIfExists と同じ（R165）
  const put = call(db, 'page.put', { page: g, baseRev: g.rev }, 'main');
  assert.strictEqual(put.ok, true, `貼り付けの後の main の書き戻しが ${put.code}`);
  assert.strictEqual(get(db).memo.length, 99001, 'メモが消えた');
  // 行そのものが 1MB を越える貼り付けは今どおり too-big
  const big = paste(db, { blockId: 'b3', rich: [run1('了解')], at: 2, blocks: Array.from({ length: 3 }, (_, i) => P('paragraph', `${i}`.padEnd(90000, 'あ'))) });
  assert.deepStrictEqual([big.ok, big.code], [false, 'too-big']);
}, {
  blocks: [...samplePage('pa1').page.blocks, ...Array.from({ length: 5 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', text: 'y'.repeat(100000), citeState: 'manual', cites: [] }))],
  memo: `${'あ'.repeat(99000)}\n`, memoDoc: [{ id: 'm1', type: 'paragraph', text: 'あ'.repeat(99000), citeState: 'manual' }],
}));

// ---------------------------------------------------------------- MB-2 直し2（2026-11-03 の版の点検 M-4。R210）
test('MB-2 直し2・M-4（R210）: page.setType は、素の文字が雛形のままでも、メモの行に飾り（rich）か色（color）のある行があれば手を付けたメモとして残す（同じ型の雛形でも行はそのまま）。飾りの無い雛形の行は空にする', T, () => {
  const M = require('../src/memoTypes');
  const t = tmpDb();
  try {
    const { db } = t.open();
    const seed = (id, patch) => { const { page, segments } = samplePage(id); page.blocks = page.blocks.map((b) => ({ ...b, id: `${id}${b.id}` })); Object.assign(page, patch); t.seed(page, segments); };
    const POINTS = M.memoPreset('points'), BANTC = M.memoPreset('bantc');
    const bold = (memo) => { const d = MD.memoFromText(memo); d[0] = { ...d[0], rich: [{ t: d[0].text, m: ['b'] }] }; return MD.validateMemoDoc(d); };
    const red = (memo) => { const d = MD.memoFromText(memo); d[1] = { ...d[1], color: 'red' }; return MD.validateMemoDoc(d); };   // 見出しの下の空の行に色
    const cases = [['pc1', POINTS, bold(POINTS)], ['pc2', POINTS, red(POINTS)], ['pc3', BANTC, bold(BANTC)], ['pc4', POINTS, MD.memoFromText(POINTS)]];
    for (const [id, memo, doc] of cases) {
      assert.strictEqual(MD.memoPlain(doc), memo, `種の前提: ${id} の素の文字が雛形でない`);
      seed(id, { memo, memoDoc: doc });
    }
    for (const [id] of cases) assert.strictEqual(call(db, 'page.setType', { id, type: 'sales', preset: true }).ok, true, id);
    for (const [id, memo, doc] of cases.slice(0, 3)) {
      const p = get(db, id);
      assert.deepStrictEqual([p.meetingType, p.memo, p.memoDoc], ['sales', memo, doc], `${id}: 飾りか色を付けた雛形の行を消した`);
    }
    assert.deepStrictEqual([get(db, 'pc4').memo, get(db, 'pc4').memoDoc], ['', undefined], '飾りの無い雛形の行が空にならない');
  } finally { t.done(); }
});
