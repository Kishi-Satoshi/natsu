/*
 * cellcomment.db.test.js — 0.22.3「セルのコメント」の保存と命令（計画 docs/plans/2026-12-17-cellcopy.md の C5〜C14）
 * 一時の DB（helpers/dbtmp）。データベース・列・行の名前は作った物で、実在の人名・社名は使わない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { tmpDb } = require('./helpers/dbtmp');
const core = require('../src/db/core');
const C = require('../src/db/commands');
const ops = require('../src/db/ops');
const { UNDO_CMDS } = require('../src/undoBook');

const T = { timeout: 60000 };
let clock = Date.parse('2026-12-18T01:00:00.000Z');
const now = () => new Date(clock);
let n = 0;
const txOf = (role) => `${role[0]}:cm-${String(++n).padStart(6, '0')}`;
const callTx = (db, cmd, args, role = 'app', tx = txOf(role)) => { clock += 1000; return { r: core.call(db, { role, cmd, args, tx }, { now, labels: {} }), tx }; };
const call = (db, cmd, args, role) => callTx(db, cmd, args, role).r;
const ok = (r, what) => { assert.strictEqual(r.ok, true, `${what}: ${r.code}`); return r.result; };
const code = (r) => (r.ok ? 'ok' : r.code);
const attrsOf = (db, id) => JSON.parse(db.prepare('select attrs from blocks where id = ?').get(id).attrs);
const opsOfTx = (db, tx) => JSON.parse(db.prepare("select ops from oplog where role = 'app' and tx = ?").get(tx).ops);
const revert = (db, pageId, steps) => call(db, 'edit.revert', { pageId, steps });
function withDb(fn) {
  const t = tmpDb();
  try { const { db } = t.open(); return fn(db, t); } finally { t.done(); }
}
// データベース（テキスト・選択の列）と行2つ
function sample(db) {
  const d = ok(call(db, 'db.create', {}), 'db.create').id;
  const c1 = ok(call(db, 'col.add', { db: d, type: 'text', name: 'メモ' }), 'col.add').col.id;
  const c2 = ok(call(db, 'col.add', { db: d, type: 'select', name: '優先度' }), 'col.add').col.id;
  const r1 = ok(call(db, 'row.add', { db: d, title: '見積もり', cells: { [c1]: '下書き' } }), 'row.add').id;   // データベースの行の題名（D77 の会議の題名でない）
  const r2 = ok(call(db, 'row.add', { db: d, title: '発注' }), 'row.add').id;   // データベースの行の題名（D77 の会議の題名でない）
  return { d, c1, c2, r1, r2 };
}
const getC = (db, s, id = s.r1, col = s.c1) => ok(call(db, 'cmt.get', { db: s.d, id, col }), 'cmt.get');
const add = (db, s, text, extra = {}) => callTx(db, 'cmt.add', { db: s.d, id: s.r1, col: s.c1, text, ...extra });

test('CM-5: cmt.add で新しいスレッド・返信は同じスレッドに足す。保存は attrs.comments の列・スレッド・項目（ID は DB が振る）。rowView は数だけ運ぶ', T, () => withDb((db) => {
  const s = sample(db);
  const a = add(db, s, '数字を確かめる');
  const row = ok(a.r, 'cmt.add').row;
  assert.deepStrictEqual(row.cmt, { [s.c1]: { open: 1, done: 0 } });
  assert.strictEqual(JSON.stringify(row).includes('数字を確かめる'), false, 'rowView が本文を運んだ');
  const g = getC(db, s);
  assert.strictEqual(g.threads.length, 1);
  const th = g.threads[0];
  assert.match(th.id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.deepStrictEqual(th.items.map((x) => x.text), ['数字を確かめる']);
  assert.strictEqual(th.done, false);
  ok(add(db, s, '確かめた', { thread: th.id }).r, 'reply');
  assert.deepStrictEqual(getC(db, s).threads[0].items.map((x) => x.text), ['数字を確かめる', '確かめた']);
  const raw = attrsOf(db, s.r1).comments;
  assert.deepStrictEqual(Object.keys(raw), [s.c1]);
  assert.deepStrictEqual(Object.keys(raw[s.c1][th.id].items).length, 2);
  assert.strictEqual(Object.hasOwn(raw[s.c1][th.id], 'done'), false, 'done の false を書いた');
  // 操作の記録は項目ごとの鍵
  const fwd = opsOfTx(db, a.tx);
  assert.ok(fwd.every((o) => o.op === 'set' && /^cmt:[^:]+:[^:]+:i:[^:]+$/.test(o.key)), `鍵が項目ごとでない: ${JSON.stringify(fwd.map((o) => o.key))}`);
  assert.strictEqual(fwd.length, 1);
  // 2つ目のスレッド
  ok(add(db, s, '別の話').r, 'cmt.add');
  assert.strictEqual(getC(db, s).threads.length, 2);
  const v = ok(call(db, 'db.view', { id: s.d, viewId: 'v1', from: 0, count: 50 }), 'db.view').rows.find((x) => x.id === s.r1);
  assert.deepStrictEqual(v.cmt, { [s.c1]: { open: 2, done: 0 } });
}));

test('C4（実機 OB17-10）: 新しいスレッドの最初の項目に、書いた時のセルの見せる字（quote）を残す。返信には無い。後で値を変えても、編集しても残る。空のセルは空の字', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, '数字を確かめる').r, 'cmt.add');
  const th = getC(db, s).threads[0];
  assert.strictEqual(th.items[0].quote, '下書き');
  ok(add(db, s, '確かめた', { thread: th.id }).r, 'reply');
  ok(call(db, 'row.setCell', { db: s.d, id: s.r1, col: s.c1, value: '清書' }), 'row.setCell');
  ok(call(db, 'cmt.edit', { db: s.d, id: s.r1, col: s.c1, thread: th.id, item: th.items[0].id, text: '数字を確かめた' }), 'cmt.edit');
  const t2 = getC(db, s).threads[0];
  assert.strictEqual(t2.items[0].quote, '下書き', '値を変えた後に引用が変わった');
  assert.strictEqual(Object.hasOwn(t2.items[1], 'quote'), false, '返信に引用がある');
  ok(add(db, s, '空のセル', {}).r, 'cmt.add');
  ok(call(db, 'cmt.add', { db: s.d, id: s.r2, col: s.c1, text: '空' }), 'cmt.add');
  assert.strictEqual(getC(db, s, s.r2).threads[0].items[0].quote, '');
}));

test('CM-6: 編集・消す・解決・開き直す。最後の項目を消すとスレッド・列・comments の入れ物を残さない。解決は done: true だけを持つ', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, 'はじめ').r, 'add');
  const th = getC(db, s).threads[0];
  const item = th.items[0].id;
  ok(call(db, 'cmt.edit', { db: s.d, id: s.r1, col: s.c1, thread: th.id, item, text: 'なおした' }), 'edit');
  const e = getC(db, s).threads[0].items[0];
  assert.strictEqual(e.text, 'なおした'); assert.ok(e.edited, '編集の印が無い');
  const rv = ok(call(db, 'cmt.resolve', { db: s.d, id: s.r1, col: s.c1, thread: th.id, done: true }), 'resolve').row;
  assert.deepStrictEqual(rv.cmt, { [s.c1]: { open: 0, done: 1 } });
  assert.strictEqual(attrsOf(db, s.r1).comments[s.c1][th.id].done, true);
  ok(call(db, 'cmt.resolve', { db: s.d, id: s.r1, col: s.c1, thread: th.id, done: false }), 'reopen');
  assert.strictEqual(Object.hasOwn(attrsOf(db, s.r1).comments[s.c1][th.id], 'done'), false, '開き直しで done: false を残した');
  ok(call(db, 'cmt.remove', { db: s.d, id: s.r1, col: s.c1, thread: th.id, item }), 'remove');
  assert.strictEqual(Object.hasOwn(attrsOf(db, s.r1), 'comments'), false, '空の入れ物が残った');
  assert.deepStrictEqual(getC(db, s).threads, []);
}));

test('CM-8: 書く4つは Ctrl+Z（edit.revert）で戻りやり直せる。解決済みのスレッドの最後の項目を消して戻すと解決済みのまま。同じ行の2つのうち1つ目だけ戻せる', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, 'ひとつ').r, 'add');
  const th = getC(db, s).threads[0];
  ok(call(db, 'cmt.resolve', { db: s.d, id: s.r1, col: s.c1, thread: th.id, done: true }), 'resolve');
  const rm = callTx(db, 'cmt.remove', { db: s.d, id: s.r1, col: s.c1, thread: th.id, item: th.items[0].id });
  ok(rm.r, 'remove');
  assert.deepStrictEqual(opsOfTx(db, rm.tx).map((o) => o.key.split(':').slice(3).join(':')), ['done', `i:${th.items[0].id}`], '「:done の消し → 項目の消し」の順でない');
  ok(revert(db, s.d, [rm.tx]), 'revert');
  const back = getC(db, s, s.r1, s.c1);
  assert.strictEqual(back.threads.length, 1);
  assert.strictEqual(back.threads[0].done, true, '戻したら解決が外れた');
  // 2つ書いて1つ目だけ戻す（別のスレッド）
  const a1 = add(db, s, 'いち'); ok(a1.r, 'a1');
  const a2 = add(db, s, 'に'); ok(a2.r, 'a2');
  ok(revert(db, s.d, [a1.tx]), 'revert a1');
  const texts = getC(db, s).threads.flatMap((t) => t.items.map((x) => x.text));
  assert.ok(!texts.includes('いち') && texts.includes('に'), `1つ目だけ戻らない: ${texts}`);
  for (const c of ['cmt.add', 'cmt.edit', 'cmt.remove', 'cmt.resolve']) assert.ok(UNDO_CMDS.has(c), `${c} が UNDO_CMDS に無い`);
  assert.ok(!UNDO_CMDS.has('cmt.get'));
}));

test('CM-8: 足した行を戻すとき、その行にコメントがあれば stale（黙ってコメントごと消さない）', T, () => withDb((db) => {
  const s = sample(db);
  const ra = callTx(db, 'row.add', { db: s.d, title: '新しい行' });   // データベースの行の題名（D77 の会議の題名でない）
  const id = ok(ra.r, 'row.add').id;
  ok(call(db, 'cmt.add', { db: s.d, id, col: s.c1, text: 'メモ' }), 'add');
  assert.strictEqual(code(revert(db, s.d, [ra.tx])), 'stale');
}));

test('CM-9: コメントは行の最終更新日時と最終更新者を変えない（rev は上がる）', T, () => withDb((db) => {
  const s = sample(db);
  const before = db.prepare('select updated_at, rev, attrs from blocks where id = ?').get(s.r1);
  clock += 3600000;
  ok(add(db, s, 'あとで').r, 'add');
  const after = db.prepare('select updated_at, rev, attrs from blocks where id = ?').get(s.r1);
  assert.strictEqual(after.updated_at, before.updated_at, '最終更新日時が変わった');
  assert.deepStrictEqual(JSON.parse(after.attrs).by, JSON.parse(before.attrs).by, '最終更新者が変わった');
  assert.ok(after.rev > before.rev, 'rev が上がらない');
}));

test('CM-6・C14: 断るもの（消した列・無い行・ゴミ箱の行・テンプレート・議事録のデータベース・役 mcp・空や 2,001 字・ID の形・無いスレッドと項目）', T, () => withDb((db) => {
  const s = sample(db);
  const A = (extra) => ({ db: s.d, id: s.r1, col: s.c1, text: 'x', ...extra });
  assert.strictEqual(code(call(db, 'cmt.add', A({ text: '' }))), 'bad-args');
  assert.strictEqual(code(call(db, 'cmt.add', A({ text: 'あ'.repeat(2001) }))), 'bad-args');
  assert.strictEqual(code(call(db, 'cmt.add', A({ text: 'あ'.repeat(2000) }))), 'ok');
  assert.strictEqual(code(call(db, 'cmt.add', A({ id: 'nope' }))), 'bad-args');
  assert.strictEqual(code(call(db, 'cmt.add', A({ thread: 'nope' }))), 'bad-args');
  assert.strictEqual(code(call(db, 'cmt.edit', { ...A({}), thread: 'nope', item: 'nope' })), 'bad-args');
  assert.strictEqual(code(call(db, 'cmt.add', A({}), 'mcp')), 'forbidden');
  assert.strictEqual(code(call(db, 'cmt.get', { db: s.d, id: s.r1, col: s.c1 }, 'mcp')), 'forbidden');
  ok(call(db, 'col.remove', { db: s.d, col: s.c2 }), 'col.remove');
  assert.strictEqual(code(call(db, 'cmt.add', A({ col: s.c2 }))), 'bad-args');
  ok(call(db, 'rows.trash', { db: s.d, ids: [s.r2] }), 'trash');
  assert.strictEqual(code(call(db, 'cmt.add', A({ id: s.r2 }))), 'bad-args');
  const tp = ok(call(db, 'tpl.add', { db: s.d, title: 'ひな形' }), 'tpl.add').id;   // データベースの行の題名（D77 の会議の題名でない）
  assert.strictEqual(code(call(db, 'cmt.add', A({ id: tp }))), 'bad-args');
  // 議事録のデータベース（役の印 minutes）
  db.prepare("update blocks set attrs = json_set(attrs, '$.role', 'minutes') where id = ?").run(s.d);
  assert.strictEqual(code(call(db, 'cmt.add', A({}))), 'bad-args');
}));

test('CM-7: 1スレッドの項目は 100 まで・1行のコメントは 256KB まで', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, '0').r, 'add');
  const th = getC(db, s).threads[0].id;
  for (let i = 1; i < 100; i += 1) ok(add(db, s, String(i), { thread: th }).r, `reply ${i}`);
  assert.strictEqual(code(add(db, s, '100', { thread: th }).r), 'too-big');
  const s2 = sample(db);
  const big = 'あ'.repeat(2000);
  let last = 'ok';
  for (let i = 0; i < 60 && last === 'ok'; i += 1) last = code(call(db, 'cmt.add', { db: s2.d, id: s2.r1, col: s2.c1, text: big }));
  assert.strictEqual(last, 'too-big', '256KB を越えても書けた');
  assert.ok(Buffer.byteLength(JSON.stringify(attrsOf(db, s2.r1).comments), 'utf8') <= 256 * 1024);
}));

test('CM-7・C12: page.get・readPage を使う答えにコメントが出ない。page.get → page.put の送り直しでコメントが消えない。1MB の照らしに数えない', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, 'ひみつのメモ').r, 'add');
  const g = ok(call(db, 'page.get', { id: s.r1 }), 'page.get');
  assert.strictEqual(JSON.stringify(g).includes('ひみつのメモ'), false, 'page.get にコメントが出た');
  assert.strictEqual(JSON.stringify(C.readPage(db, s.r1)).includes('ひみつのメモ'), false, 'readPage にコメントが出た');
  ok(call(db, 'page.put', { page: { ...g.page, title: '見積もり（直し）' }, baseRev: g.page.rev }, 'main'), 'page.put');   // データベースの行の題名（D77 の会議の題名でない）
  assert.strictEqual(getC(db, s).threads[0].items[0].text, 'ひみつのメモ', 'page.put でコメントが消えた');
  // 検索（行の検索の欄はセルだけ）・書き出し（dbDump）に出ない
  assert.strictEqual(JSON.stringify(ok(call(db, 'pages.searchFull', { q: 'ひみつ' }), 'pages.searchFull')).includes(s.r1), false, '検索にコメントの字で行が出た');
  assert.strictEqual(JSON.stringify(C.dbDump(db, s.d)).includes('ひみつのメモ'), false, '書き出しにコメントが出た');
}));

test('C13: col.purge でコメントも消える（前の値つき）・列を消して戻すとコメントも戻る・dbRevert は列を足した歩みを、コメントのある行があれば戻さない', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, 'のこる').r, 'add');
  ok(call(db, 'col.remove', { db: s.d, col: s.c1 }), 'col.remove');
  ok(call(db, 'col.restore', { db: s.d, col: s.c1 }), 'col.restore');
  assert.strictEqual(getC(db, s).threads.length, 1, '列を戻してもコメントが戻らない');
  ok(call(db, 'col.remove', { db: s.d, col: s.c1 }), 'col.remove');
  const p = callTx(db, 'col.purge', { db: s.d, col: s.c1 });
  ok(p.r, 'col.purge');
  assert.strictEqual(Object.hasOwn(attrsOf(db, s.r1), 'comments'), false, '完全に消した列のコメントが残った');
  assert.ok(opsOfTx(db, p.tx).some((o) => o.key && o.key.startsWith(`cmt:${s.c1}:`) && o.old !== undefined), '前の値つきの消しが無い');
  // 足した列にコメント → 列を足した歩みは戻さない
  const ca = callTx(db, 'col.add', { db: s.d, type: 'text', name: 'あと' });
  const c3 = ok(ca.r, 'col.add').col.id;
  ok(call(db, 'cmt.add', { db: s.d, id: s.r2, col: c3, text: 'x' }), 'add');
  assert.strictEqual(code(revert(db, s.d, [ca.tx])), 'stale');
}));

test('C13: ページの複製（データベースの行）ではコメントを写さない', T, () => withDb((db) => {
  const s = sample(db);
  ok(add(db, s, '写さない').r, 'add');
  const dup = ok(call(db, 'page.duplicate', { id: s.d }), 'page.duplicate').id;   // データベースのページを写す（行も写る）
  const rows = db.prepare("select id, attrs from blocks where type = 'row' and parent_id = ?").all(dup);
  assert.strictEqual(rows.length, 2, '行が写らない');
  assert.ok(rows.every((r) => !Object.hasOwn(JSON.parse(r.attrs), 'comments')), '複製にコメントが写った');
}));

test('C5: ops の setField は cmt: を行（row）だけに当て、ほかの型では投げる。古い版の行（comments 無し）・壊れた comments を読み飛ばす', T, () => withDb((db) => {
  const s = sample(db);
  db.prepare("update blocks set attrs = json_set(attrs, '$.comments', json('[1,2]')) where id = ?").run(s.r2);
  const v = ok(call(db, 'db.view', { id: s.d, viewId: 'v1', from: 0, count: 50 }), 'db.view').rows.find((x) => x.id === s.r2);
  assert.strictEqual(v.cmt, undefined);
  assert.deepStrictEqual(ok(call(db, 'cmt.get', { db: s.d, id: s.r2, col: s.c1 }), 'cmt.get').threads, []);
  db.exec('BEGIN');
  assert.throws(() => ops.applyOps(db, [{ op: 'set', id: s.d, key: `cmt:${s.c1}:t1:i:x1`, value: { text: 'x', at: '2026-12-18T00:00:00.000Z' }, old: undefined }]));
  db.exec('ROLLBACK');
}));

test('C10: ロックしたデータベースでもコメントは書ける（CQ-24。見立て）', T, () => withDb((db) => {
  const s = sample(db);
  ok(call(db, 'db.setLock', { db: s.d, on: true }), 'db.setLock');
  assert.notStrictEqual(code(call(db, 'col.add', { db: s.d, type: 'text', name: 'ロック中' })), 'ok', 'ロックが効いていない');
  ok(add(db, s, 'ロック中のメモ').r, 'cmt.add');
  const th = getC(db, s).threads[0];
  ok(call(db, 'cmt.resolve', { db: s.d, id: s.r1, col: s.c1, thread: th.id, done: true }), 'resolve');
}));

test('C13: ゴミ箱から戻す「タスク管理」の行を今の「タスク管理」へ寄せるとき、コメントはセルと同じ照らしで外す（値が空でコメントだけの列も）', T, () => withDb((db) => {
  const mk = () => {
    const d = ok(call(db, 'db.create', {}), 'db.create').id;
    db.prepare("update blocks set attrs = json_set(attrs, '$.role', 'tasks') where id = ?").run(d);
    return d;
  };
  const A = mk();
  const a1 = ok(call(db, 'col.add', { db: A, type: 'text', name: 'メモ' }), 'col.add').col.id;
  const a2 = ok(call(db, 'col.add', { db: A, type: 'text', name: '備考' }), 'col.add').col.id;
  const r = ok(call(db, 'row.add', { db: A, title: '見積もりを送る' }), 'row.add').id;   // データベースの行の題名（D77 の会議の題名でない）
  ok(call(db, 'cmt.add', { db: A, id: r, col: a1, text: 'のこす' }), 'cmt.add');
  ok(call(db, 'cmt.add', { db: A, id: r, col: a2, text: 'はずす' }), 'cmt.add');
  ok(call(db, 'page.delete', { id: A }), 'page.delete');
  const B = mk();
  const b1 = ok(call(db, 'col.add', { db: B, type: 'text', name: 'メモ' }), 'col.add').col.id;
  const b2 = ok(call(db, 'col.add', { db: B, type: 'number', name: '金額' }), 'col.add').col.id;
  assert.deepStrictEqual([b1, b2], [a1, a2], '前提: 列の ID が同じ');
  ok(call(db, 'page.restore', { id: A }), 'page.restore');
  assert.strictEqual(db.prepare('select parent_id from blocks where id = ?').get(r).parent_id, B, '前提: 行が今の「タスク管理」へ移らない');
  const c = attrsOf(db, r).comments;
  assert.ok(c && c[a1], '同じ名前と種類の列のコメントが消えた');
  assert.ok(!Object.hasOwn(c, a2), '違う列のコメントが残った');
}));
