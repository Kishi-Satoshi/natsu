/*
 * stage241.db.test.js — ページとデータベースの行の本文の画像の行（D264）の DB の側
 * 2つの命令（block.insertImage・block.imageWidth）・字の命令の断り・元に戻す・画像のファイルを使っているかの数え方・［議事録にする…］での行き先。
 * 一時の DB で core.call を本当に呼ぶ。文と名前はどれも作り物。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/db/core');
const BT = require('../src/blockTree');
const { titleAt } = require('./helpers/titles');
const { mcpDb } = require('./helpers/mcpdb');

const T = { timeout: 60000 };
const PNG = `${'b'.repeat(64)}.png`;
const JPG = `${'c'.repeat(64)}.jpg`;
const PIC = { media: PNG, w: 1200, h: 800 };

function setup() {
  const m = mcpDb({ only: ['plain1'] });
  let n = 0;
  let clock = Date.parse('2027-01-03T00:00:00.000Z');
  const now = () => new Date((clock += 1000));
  const s = { m, tx: '' };
  s.raw = (cmd, args, role = 'app', tx) => { s.tx = tx || `${role[0]}:pi-${String(++n).padStart(6, '0')}`; return core.call(m.open(), { role, cmd, args, tx: s.tx }, { now, labels: {} }); };
  s.ok = (cmd, args, role, tx) => { const r = s.raw(cmd, args, role, tx); assert.ok(r.ok, `${cmd}: ${r.code}`); return r.result; };
  s.no = (cmd, args, code = 'bad-args') => { const was = s.dump(); const r = s.raw(cmd, args); assert.deepStrictEqual([r.ok, r.code], [false, code], `${cmd} ${JSON.stringify(args)}`); assert.deepStrictEqual(s.dump(), was, `${cmd}: 断ったのに変わった`); };
  s.dump = () => m.open().prepare('select * from blocks order by id').all();
  s.blocks = (id) => s.ok('page.get', { id }).page.blocks;
  s.page = () => s.ok('page.create', {}).id;
  s.add = (pageId, text = '', type = 'paragraph') => {
    const list = s.blocks(pageId);
    const r = s.ok('block.insert', { pageId, afterBlockId: list.length ? list[list.length - 1].id : '', type });
    const id = r.blockId;
    if (text) s.ok('block.update', { pageId, blockId: id, patch: { text, rich: [{ t: text, m: [] }] } });
    return id;
  };
  s.image = (pageId, where = {}, pic = PIC) => s.ok('block.insertImage', { pageId, ...where, ...pic }).blockId;
  s.revert = (pageId, tx) => s.ok('edit.revert', { pageId, steps: [tx] });
  s.used = (names = [PNG, JPG]) => s.ok('media.inUse', { names }, 'main').used;
  return s;
}
const run = (fn) => { const s = setup(); try { fn(s); } finally { s.m.done(); } };
const bare = (b) => { const { citeSkip: _c, cites: _s, ...r } = b; if (Array.isArray(r.children) && !r.children.length) delete r.children; return r; };
const rowOf = (id, more = {}) => ({ id, type: 'image', text: '', ...PIC, citeState: 'manual', ...more });

// ---------------- 1. 2つの命令
test('D264: 字のある行の下に足す・空のテキストの行はその行が画像になる（前の色は残らない）・幅を変える', T, () => run((s) => {
  const id = s.page();
  const a = s.add(id, '画面の説明'); const e = s.add(id);
  s.ok('blocks.setColor', { pageId: id, ids: [e], color: 'red_bg' });
  const one = s.image(id, { afterId: a });
  const two = s.image(id, { replaceId: e }, { media: JPG, w: 40, h: 30 });
  assert.strictEqual(two, e, '同じ ID のまま');
  const end = s.image(id);
  assert.deepStrictEqual(s.blocks(id).map((b) => b.id), [a, one, e, end]);
  assert.deepStrictEqual(bare(s.blocks(id)[1]), rowOf(one));
  assert.deepStrictEqual(bare(s.blocks(id)[2]), rowOf(e, { media: JPG, w: 40, h: 30 }));
  s.ok('block.imageWidth', { pageId: id, blockId: one, width: 600 });
  assert.strictEqual(s.blocks(id)[1].width, 600);
}));
test('D264: 引数の悪いもの・範囲の外の幅・別の型・字か子のある行の置き換え・ほかのページの行は断る', T, () => run((s) => {
  const id = s.page(); const other = s.page();
  const a = s.add(id, '字'); const todo = s.add(id, '', 'todo'); const e = s.add(id); const img = s.image(id, { afterId: a }); const far = s.image(other);
  s.ok('block.insert', { pageId: id, afterBlockId: '', parentId: e });
  for (const w of [{ replaceId: a }, { replaceId: todo }, { replaceId: e }, { replaceId: img }, { replaceId: far }, { replaceId: e, afterId: a }, { afterId: far }, { afterId: 'bnone' }]) s.no('block.insertImage', { pageId: id, ...w, ...PIC });
  for (const p of [{ media: '../x.png' }, { w: 0 }, { h: 8001 }]) s.no('block.insertImage', { pageId: id, ...PIC, ...p });
  for (const width of [47, 1201, 0]) s.no('block.imageWidth', { pageId: id, blockId: img, width });
  s.no('block.imageWidth', { pageId: id, blockId: a, width: 60 });
  s.no('block.imageWidth', { pageId: id, blockId: far, width: 60 });
  s.no('block.imageWidth', { pageId: id, blockId: 'bnone', width: 60 });
}));
test('D264: 議事録（要約の欄）・データベースのページ・ゴミ箱のページは断り、データベースの行と行のテンプレートは通る', T, () => run((s) => {
  s.no('block.insertImage', { pageId: s.m.ids.plain1, ...PIC });
  const db = s.ok('db.create', {}).id;
  s.no('block.insertImage', { pageId: db, ...PIC });
  const gone = s.page(); s.ok('page.delete', { id: gone });
  s.no('block.insertImage', { pageId: gone, ...PIC });
  const row = s.ok('row.add', { db }).id; const tpl = s.ok('tpl.add', { db }).id;
  for (const id of [row, tpl]) { const b = s.image(id); assert.deepStrictEqual(bare(s.blocks(id)[0]), rowOf(b)); }
  const made = s.ok('row.fromTpl', { db, id: tpl }).id;
  assert.deepStrictEqual(s.blocks(made).map((b) => [b.type, b.media, b.w, b.h]), [['image', PNG, 1200, 800]], 'テンプレートから作った行に画像が無い');
}));

// ---------------- 2. 字の行として扱わない・写しと移動では残る
test('D264: 画像の行は字の命令を断り、色は付かず、子も作れない', T, () => run((s) => {
  const id = s.page(); const a = s.add(id, '上の字'); const img = s.image(id, { afterId: a }); const z = s.add(id, '下の字');
  const at = { pageId: id, blockId: img }; const rich = [{ t: 'x', m: [] }]; const snap = (text) => ({ text, rich: null });
  for (const patch of [{ text: 'x', rich }, { checked: true }, { type: 'bullet' }]) s.no('block.update', { ...at, patch });
  s.no('block.split', { ...at, text: '', at: 0 });
  s.no('block.merge', { ...at, text: '' });
  s.no('block.merge', { pageId: id, blockId: z, text: '下の字' });
  s.no('block.merge', { pageId: id, blockId: z, text: '下の字', intoId: img });
  s.no('block.turnInto', { ...at, type: 'bullet' });
  s.no('blocks.turnInto', { pageId: id, ids: [img, z], type: 'bullet' });
  s.no('block.setAction', { ...at, assignee: '担当A' });
  s.no('edit.textStep', { ...at, from: snap(''), to: snap('x') });
  s.no('block.paste', { ...at, rich, at: 1, blocks: [{ type: 'paragraph', rich }] });
  s.no('block.paste', { ...at, rich: [], at: 0, inside: true, blocks: [{ type: 'paragraph', rich }] });
  s.no('block.insert', { pageId: id, afterBlockId: '', parentId: img });
  s.no('block.move', { pageId: id, blockId: z, afterId: '', parentId: img });
  s.no('block.duplicate', { pageId: id, blockId: z, afterId: '', parentId: img });
  const was = s.dump();
  s.ok('block.indent', { pageId: id, blockId: z, dir: 'in' });
  s.ok('blocks.setColor', { pageId: id, ids: [img], color: 'red' });
  assert.deepStrictEqual(s.dump(), was, '画像だけのときは何も書かない');
  s.ok('blocks.setColor', { pageId: id, ids: [img, z], color: 'red' });
  assert.deepStrictEqual(s.blocks(id).map((b) => b.color), [undefined, undefined, 'red']);
  s.ok('block.paste', { ...at, rich: [], at: 0, blocks: [{ type: 'paragraph', rich }] });
  assert.deepStrictEqual(s.blocks(id).map((b) => b.type), ['paragraph', 'image', 'paragraph', 'paragraph'], '画像の下に字を貼れない');
  assert.deepStrictEqual(bare(s.blocks(id)[1]), rowOf(img), '貼っても画像の行は変わらない');
}));
test('D264: 複製・移動・まとめての複製と移動・ページの複製で、画像の欄が残る', T, () => run((s) => {
  const id = s.page(); const a = s.add(id, '親', 'bullet'); const img = s.image(id, { afterId: a });
  s.ok('block.imageWidth', { pageId: id, blockId: img, width: 300 });
  const pics = (p = id) => BT.flattenBlocks(s.blocks(p)).filter((b) => b.type === 'image').map((b) => [b.media, b.w, b.h, b.width]);
  const same = [PNG, 1200, 800, 300];
  s.ok('block.duplicate', { pageId: id, blockId: img });
  s.ok('blocks.duplicate', { pageId: id, ids: [a, img] });
  s.ok('block.move', { pageId: id, blockId: img, afterId: '', parentId: a });
  s.ok('blocks.move', { pageId: id, ids: [a], afterId: s.blocks(id).at(-1).id });
  assert.deepStrictEqual(pics(), [same, same, same]);
  const copy = s.ok('page.duplicate', { id });
  const other = s.ok('pages.list', {}).find((p) => p.kind === 'blank' && p.id !== id).id;
  assert.ok(copy); assert.deepStrictEqual(pics(other), [same, same, same]);
}));

// ---------------- 3. 元に戻す・送り直し
test('D264: 置き換え・足す・幅・消すを1回で戻し、やり直せる（色つきの空の行も元どおり）', T, () => run((s) => {
  const id = s.page(); const e = s.add(id);
  s.ok('blocks.setColor', { pageId: id, ids: [e], color: 'blue' });
  const step = (fn) => {
    const was = s.blocks(id); fn(); const tx = s.tx; const now = s.blocks(id);
    assert.notDeepStrictEqual(now, was);
    s.revert(id, tx); const back = s.tx;
    assert.deepStrictEqual(s.blocks(id), was, '戻らない');
    s.revert(id, back);
    assert.deepStrictEqual(s.blocks(id), now, 'やり直せない');
  };
  step(() => s.ok('block.insertImage', { pageId: id, replaceId: e, ...PIC }));
  step(() => s.ok('block.insertImage', { pageId: id, afterId: e, media: JPG, w: 100, h: 100 }));
  step(() => s.ok('block.imageWidth', { pageId: id, blockId: e, width: 200 }));
  step(() => s.ok('blocks.remove', { pageId: id, ids: [e] }));
}));
test('D264: 画像になった行へ、前の字や色だけを戻す歩みは断る', T, () => run((s) => {
  const id = s.page(); const e = s.add(id, '消す字');
  s.ok('block.update', { pageId: id, blockId: e, patch: { text: '', rich: [] } }); const text = s.tx;
  s.ok('blocks.setColor', { pageId: id, ids: [e], color: 'red' });
  s.ok('blocks.setColor', { pageId: id, ids: [e], color: '' }); const color = s.tx;
  s.image(id, { replaceId: e });
  for (const tx of [text, color]) s.no('edit.revert', { pageId: id, steps: [tx] }, 'stale');
}));
test('D264: 同じ頼みを送り直しても1つだけで、同じ答え', T, () => run((s) => {
  const id = s.page(); const e = s.add(id);
  for (const [i, where] of [{ replaceId: e }, { afterId: e }].entries()) {
    const ask = () => s.ok('block.insertImage', { pageId: id, ...where, ...PIC }, 'app', `a:pi-same-000${i}`);
    const one = ask();
    assert.strictEqual(ask().blockId, one.blockId);
  }
  assert.strictEqual(s.blocks(id).length, 2);
}));
test('D264: 行の上限（2,000）を越える画像は断る', T, () => run((s) => {
  const id = s.page(); const e = s.add(id);
  const many = (k) => Array.from({ length: k }, () => ({ type: 'paragraph', rich: [{ t: 'あ', m: [] }] }));
  s.ok('block.paste', { pageId: id, blockId: e, rich: [], at: 0, blocks: many(2000) });
  s.no('block.insertImage', { pageId: id, afterId: e, ...PIC }, 'too-big');
}));

// ---------------- 4. 画像のファイルを守る
test('D264: 本文・データベースの行・ゴミ箱・Claude の変更の控えの画像も「使っている」。メモの会議を破棄しても残る', T, () => run((s) => {
  assert.deepStrictEqual(s.used(), []);
  const id = s.page(); const img = s.image(id);
  assert.deepStrictEqual(s.used(), [PNG]);
  s.ok('page.delete', { id });
  assert.deepStrictEqual(s.used(), [PNG], 'ゴミ箱のページの画像');
  s.ok('page.restore', { id });
  const db = s.ok('db.create', {}).id; const row = s.ok('row.add', { db }).id;
  const t = s.add(row, '親', 'bullet'); const pic = s.image(row, { afterId: t }, { media: JPG, w: 9, h: 9 });
  s.ok('block.move', { pageId: row, blockId: pic, afterId: '', parentId: t });
  assert.deepStrictEqual(s.used(), [PNG, JPG], '行の中の字下げした画像');
  s.ok('blocks.remove', { pageId: row, ids: [t] });
  assert.deepStrictEqual(s.used(), [PNG]);
  // Claude が書く前の控えだけが持つ画像
  s.ok('mcp.appendPage', { pageId: id, md: 'Claude の足した行' }, 'mcp', 'k:pi-append-01');
  s.ok('blocks.remove', { pageId: id, ids: [img] });
  assert.ok(!s.blocks(id).some((b) => b.type === 'image'));
  assert.deepStrictEqual(s.used(), [PNG], '控えの中の画像');
  const snap = s.ok('page.claudeSnaps', { id });
  s.ok('page.claudeRevert', { id, sid: (snap.list || snap)[0].sid });
  assert.deepStrictEqual(s.blocks(id).map((b) => [b.type, b.media]), [['image', PNG]], '控えから戻らない');
  // 読めない行があれば、どれも使っているとみなす
  s.m.open().prepare("update blocks set attrs = '{\"type\":\"image' where id = ?").run(s.blocks(id)[0].id);
  assert.deepStrictEqual(s.used([JPG]), [JPG]);
}));

// ---------------- 7. ［議事録にする…］
const WHEN = { title: titleAt('2027-01-02T10:00:00'), date: '2027-01-02', time: '10:00' };
test('D264: ［議事録にする…］は、本文の画像をメモの最後へ本文の順で移す（字下げの中も、文字起こしになる側も）', T, () => run((s) => {
  const id = s.page(); const a = s.add(id, '決めたこと', 'bullet');
  const kid = s.image(id, { afterId: a }); s.ok('block.move', { pageId: id, blockId: kid, afterId: '', parentId: a });
  const talk = s.add(id, 'おはようございます'); s.image(id, { afterId: talk }, { media: JPG, w: 90, h: 60 });
  const look = s.ok('meeting.fromPageLook', { id });
  assert.deepStrictEqual([look.why, look.rows.map((r) => r.text)], ['', ['決めたこと', 'おはようございます']]);
  const made = s.ok('meeting.fromPage', { id, ...WHEN, start: talk }).id;
  const { page, segments } = s.ok('page.get', { id: made });
  assert.deepStrictEqual(BT.flattenBlocks(page.blocks).map((b) => [b.type, b.text]), [['bullet', '決めたこと']]);
  assert.deepStrictEqual(segments.map((x) => x.text), ['おはようございます']);
  assert.deepStrictEqual(page.memoDoc, [
    { id: 'm1', type: 'image', text: '', ...PIC, citeState: 'manual' }, { id: 'm2', type: 'image', text: '', media: JPG, w: 90, h: 60, citeState: 'manual' }]);
  assert.strictEqual(page.memo, '［画像 1］\n［画像 2］\n');
}));
test('D264: 画像だけのページは「中身がない」。文字起こしの始まりの候補は画像を飛ばす。画像の無いページのメモは今のまま', T, () => run((s) => {
  const only = s.page(); s.image(only);
  assert.strictEqual(s.ok('meeting.fromPageLook', { id: only }).why, 'empty');
  const id = s.page(); s.add(id, '話したこと', 'heading'); s.add(id, '要点', 'bullet');
  const first = s.add(id, '一'); s.image(id, { afterId: first }); for (const t of ['二', '三', '四', '五']) s.add(id, t);
  assert.strictEqual(s.ok('meeting.fromPageLook', { id }).start, first);
  const plain = s.page(); s.add(plain, '字だけ');
  const made = s.ok('page.get', { id: s.ok('meeting.fromPage', { id: plain, ...WHEN }).id }).page;
  assert.deepStrictEqual([made.memo, Object.hasOwn(made, 'memoDoc')], ['', false]);
}));

test('D264: テンプレートから作る行・テンプレートの写しに、字下げした画像と字も入る（親より前の並びの印の子も）', T, () => {
  const s = setup(); try {
    const db = s.ok('db.create', {}).id; const tpl = s.ok('tpl.add', { db }).id;
    let last = '';
    for (let i = 0; i < 5; i++) last = s.ok('block.insert', { pageId: tpl, afterBlockId: last, type: 'paragraph' }).blockId;
    const up = s.ok('block.insert', { pageId: tpl, afterBlockId: last, type: 'bullet' }).blockId;
    const pic = s.ok('block.insertImage', { pageId: tpl, afterId: up, ...PIC }).blockId;
    s.ok('block.indent', { pageId: tpl, blockId: pic, dir: 'in' });
    const tree = (id) => s.blocks(id).map((b) => [b.type, (b.children || []).map((c) => [c.type, c.media])]);
    assert.deepStrictEqual(tree(tpl).at(-1), ['bullet', [['image', PNG]]]);
    assert.deepStrictEqual(tree(s.ok('row.fromTpl', { db, id: tpl }).id), tree(tpl));
    assert.deepStrictEqual(tree(s.ok('tpl.dup', { db, id: tpl }).id), tree(tpl));
  } finally { s.m.done(); }
});
