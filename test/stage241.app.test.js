/*
 * stage241.app.test.js — ページとデータベースの行の本文の画像（D264）の画面
 * 最小 DOM の上で app.html の <script> を本当に走らせ、命令は本物の preload から一時の DB に本当に通す（helpers/realapp.js）。
 * main の4つの media:* の口は偽（取り込んだ名前と縦横・読んだバイト）。文と名前はどれも作り物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { samplePage } = require('./helpers/dbtmp');

const T = { timeout: 60000 };
const $ = (l, id) => l.document.getElementById(id);
const CLIP = `${'a'.repeat(64)}.png`; const PUT = `${'b'.repeat(64)}.jpg`; const PICK = `${'c'.repeat(64)}.png`;
const BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const text = (t) => ({ text: t, rich: [{ t, m: [] }] });

// kind: 'page'（白紙のページ）・'row'（データベースの行）・'tpl'（行のテンプレート）・'meeting'（議事録の要約の欄）
async function app(kind, rows = [''], got = {}) {
  const l = await realApp({
    seed: (t) => { const { page, segments } = samplePage('pm1'); t.seed(page, segments); },
    before: (call) => {
      const db = kind === 'row' || kind === 'tpl' ? call('db.create', {}).id : '';
      const id = kind === 'meeting' ? 'pm1' : db ? call(kind === 'row' ? 'row.add' : 'tpl.add', { db }).id : call('page.create', {}).id;
      const ids = [];
      if (kind !== 'meeting') for (const r of rows) {
        const [type, t] = Array.isArray(r) ? r : ['paragraph', r];
        if (type === 'image') { ids.push(call('block.insertImage', { pageId: id, media: CLIP, w: 800, h: 600 }).blockId); continue; }
        ids.push(call('block.insert', { pageId: id, afterBlockId: ids.at(-1) || '', type }).blockId);
        if (t) call('block.update', { pageId: id, blockId: ids.at(-1), patch: text(t) });
      }
      return { id, db, ids };
    },
    returns: {
      mediaFromClipboard: got.clip || (() => ({ ok: true, media: CLIP, w: 1920, h: 1080 })),
      mediaPut: () => ({ ok: true, media: PUT, w: 640, h: 480 }),
      mediaPick: () => ({ ok: true, media: PICK, w: 300, h: 200 }),
      mediaRead: () => ({ ok: true, bytes: BYTES, type: 'image/png' }),
      clipReadRows: got.rows || (() => ({ text: '', html: '' })),
    },
  });
  l.fire('onPageOpen', l.made.id); await l.drain(200);
  return l;
}
const run = async (fn, ...a) => { const l = await app(...a); try { await fn(l); assert.deepStrictEqual(l.errors.map((e) => `${e.constructor.name}: ${e.message}`), []); } finally { l.done(); } };
const box = (l) => $(l, 'pNote');
const rowEl = (l, id) => box(l).querySelectorAll('.blk').find((e) => e.dataset.id === id);
const shape = (l, id = l.made.id) => l.call('page.get', { id }).page.blocks.map((b) => [b.type, b.type === 'image' ? b.media : b.text]);
const fileOf = (type = 'image/png', size = 7) => ({ name: 'x.png', type, size, arrayBuffer: async () => BYTES.slice().buffer });
const paste = (t, str, type) => t.dispatchEvent({
  type: 'paste', preventDefault() {}, stopPropagation() {},
  clipboardData: { getData: (k) => (k === 'text/plain' ? str : ''), types: [], items: type ? [{ kind: 'file', type, getAsFile: () => fileOf(type) }] : [] },
});
const drop = (type, files, y) => ({ type, clientX: 0, clientY: y, preventDefault() { this.stopped = true; }, stopPropagation() {}, target: null,
  dataTransfer: { types: ['Files'], files, items: [], dropEffect: 'none', getData: () => '' } });
const lay = (l) => box(l).querySelectorAll('.blk').forEach((e, i) => { e.getBoundingClientRect = () => ({ top: i * 30, bottom: (i + 1) * 30, left: 0, right: 600, width: 600, height: 30 }); });
const KV = { key: 'v', code: 'KeyV', ctrlKey: true };
const KZ = { key: 'z', code: 'KeyZ', ctrlKey: true };

for (const kind of ['page', 'row', 'tpl']) {
  test(`D264（${kind}）: Ctrl+V で、空の行はその行が画像になり、字のある行では下に入る。字もあれば字を貼る`, T, () => run(async (l) => {
    const [a, e] = l.made.ids;
    const t = rowEl(l, e)._txt; t.focus(); l.caret.set(t, 0);
    paste(t, '', 'image/png'); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['paragraph', '説明'], ['image', PUT]]);
    assert.ok(rowEl(l, e).classList.contains('image') && rowEl(l, e).querySelector('.imgframe img').src.startsWith('blob:'), '画面に画像が出ない');
    const u = rowEl(l, a)._txt; u.focus(); l.caret.set(u, 2);
    paste(u, '', ''); await l.drain(300);   // 項目の無いときは main が読む
    assert.deepStrictEqual(shape(l), [['paragraph', '説明'], ['image', CLIP], ['image', PUT]]);
    const v = rowEl(l, a)._txt; v.focus(); l.caret.set(v, 2);
    paste(v, 'の字', 'image/png'); await l.drain(300);
    assert.strictEqual(v.textContent, '説明の字');
    assert.strictEqual(shape(l).length, 3, '字もあるのに画像を入れた');
  }, kind, ['説明', '']));
  test(`D264（${kind}）: /画像 で選んだファイルが入る。メニューの最初は「画像」`, T, () => run(async (l) => {
    const t = rowEl(l, l.made.ids[0])._txt; t.focus(); t.textContent = '/'; l.caret.set(t, 1);
    t.dispatchEvent({ type: 'input' }); await l.drain(120);
    const on = l.document.querySelector('.slashmenu [aria-selected="true"]');
    assert.ok(on && on.textContent.includes('画像'), on && on.textContent);
    l.key({ key: 'Enter', code: 'Enter' }, t); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['image', PICK]]);
  }, kind, ['']));
}

test('D264: ファイルを落とした所の下に入り、形の違うファイルは断る', T, () => run(async (l) => {
  lay(l);
  const over = drop('dragover', [], 32); box(l).ondragover(over);
  assert.deepStrictEqual([over.stopped, over.dataTransfer.dropEffect], [true, 'copy']);
  await box(l).ondrop(drop('drop', [fileOf('image/jpeg')], 32)); await l.drain(300);
  assert.deepStrictEqual(shape(l), [['paragraph', '一'], ['image', PUT], ['paragraph', '二']]);
  await box(l).ondrop(drop('drop', [fileOf('image/gif')], 32)); await l.drain(300);
  assert.strictEqual(shape(l).length, 3);
  assert.ok($(l, 'toast').textContent.includes('PNG か JPEG'));
}, 'page', ['一', '二']));

test('D264: 選んだ行・区切り線の行で Ctrl+V すると、その下に入る', T, () => run(async (l) => {
  const [, line] = l.made.ids;
  rowEl(l, line)._txt.focus(); l.key(KV, rowEl(l, line)._txt); await l.drain(300);
  assert.deepStrictEqual(shape(l).map((x) => x[0]), ['paragraph', 'divider', 'image']);
  const t = rowEl(l, l.made.ids[0])._txt; t.focus(); l.caret.set(t, 0); l.key({ key: 'Escape', code: 'Escape' }, t); await l.drain(60);
  l.key(KV, box(l)); await l.drain(300);
  assert.deepStrictEqual(shape(l).map((x) => x[0]), ['paragraph', 'image', 'divider', 'image']);
}, 'page', ['字', ['divider']]));

test('D264: つまみで幅を変えると1回だけ保存し、Ctrl+Z 1回で戻る。⠿ のメニューは削除と複製だけ', T, () => run(async (l) => {
  const id = l.made.ids[0]; const el = rowEl(l, id);
  const width = () => l.call('page.get', { id: l.made.id }).page.blocks[0].width;
  const grab = el.querySelector('.imgh.r');
  for (const [type, clientX] of [['pointerdown', 800], ['pointermove', 500], ['pointerup', 500]]) l.press(grab, { types: [type], clientX });
  await l.drain(300);
  assert.strictEqual(width(), 500);
  l.key(KZ, rowEl(l, id)._txt); await l.drain(300);
  assert.strictEqual(width(), undefined, 'Ctrl+Z 1回で戻らない');
  rowEl(l, id).querySelector('.grip').onclick(); await l.drain(120);
  assert.deepStrictEqual(l.document.querySelectorAll('.blockmenu .mitem').map((b) => b.textContent), ['削除', '複製']);
}, 'page', [['image']]));

test('D264: 議事録の要約の欄では、画像を貼れず、落とせず、/画像 も出ない', T, () => run(async (l) => {
  const was = shape(l);
  const el = box(l).querySelectorAll('.blk').find((e) => e._txt && e._txt.contentEditable === 'true');
  el._txt.focus(); l.caret.set(el._txt, 0);
  paste(el._txt, '', 'image/png'); paste(el._txt, '', ''); await l.drain(300);
  lay(l); const over = drop('dragover', [], 5); box(l).ondragover(over);
  assert.strictEqual(over.dataTransfer.dropEffect, 'none');
  for (const k of ['mediaPut', 'mediaFromClipboard']) assert.strictEqual(l.called(k).length, 0, k);
  assert.deepStrictEqual(shape(l), was);
  el._txt.textContent = '/'; l.caret.set(el._txt, 1); el._txt.dispatchEvent({ type: 'input' }); await l.drain(120);
  assert.ok(!l.document.querySelectorAll('.slashmenu .slabel').some((b) => b.textContent.includes('画像')));
}, 'meeting'));

test('D264: ［コピー］と行のコピーでは、画像は「［画像 n］」（番号はページ全体の順。HTML にも）', T, () => run(async (l) => {
  const btn = l.document.querySelectorAll('button').find((b) => b.textContent === 'コピー');
  await btn.onclick(); await l.drain(120);
  assert.strictEqual(l.called('copy').at(-1).args[0], '上\n［画像 1］\n下\n［画像 2］');
  const t = rowEl(l, l.made.ids[2])._txt; t.focus(); l.caret.set(t, 0); l.key({ key: 'Escape', code: 'Escape' }, t); await l.drain(60);
  l.key({ key: 'ArrowDown', code: 'ArrowDown', shiftKey: true }, box(l)); await l.drain(60);
  l.key({ type: 'copy', clipboardData: { setData() {} } }, box(l)); await l.drain(60);
  const [plain, html] = l.called('copyRows').at(-1).args;
  assert.strictEqual(plain, '下\n［画像 2］');
  assert.strictEqual(html, '<p>下</p><p>［画像 2］</p>');
}, 'page', ['上', ['image'], '下', ['image']]));

test('D264: ［議事録にする…］の窓は、画像の行を並べず、画像がメモへ入ることを数の所に出す', T, () => run(async (l) => {
  assert.strictEqual(l.call('meeting.fromPageLook', { id: l.made.id }).images, 1);
  const btn = l.document.querySelectorAll('button').find((b) => b.textContent === '議事録にする…');
  await btn.onclick(); await l.drain(200);
  assert.strictEqual($(l, 'mtgList').children.length, 3);
  $(l, 'mtgList').children[0].onclick();
  assert.strictEqual($(l, 'mtgCount').textContent, '要約 2 行・画像 1 枚はメモへ');
}, 'page', ['上', ['image'], '下']));

const later = () => { let give = null; const wait = new Promise((ok) => { give = ok; }); return { wait, give: () => give({ ok: true, media: CLIP, w: 100, h: 100 }) }; };
const typeIn = (l, t, v) => { t.focus(); t.textContent = v; l.caret.set(t, v.length); t.dispatchEvent({ type: 'input' }); };
for (const saved of [false, true]) {
  test(`D264: 取り込みの間に同じ行へ打った字（${saved ? '保存した後' : '保存する前'}）は消えず、画像はその下に入る`, T, () => { const d = later(); return run(async (l) => {
    const t = rowEl(l, l.made.ids[0])._txt; t.focus(); l.caret.set(t, 0);
    paste(t, '', ''); await l.drain(60);
    typeIn(l, t, '大事な字');
    if (saved) { await t._commit(l.made.id); await l.drain(60); }
    d.give(); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['paragraph', '大事な字'], ['image', CLIP], ['paragraph', '下']]);
  }, 'page', ['', '下'], { clip: () => d.wait }); });
}
test('D264: 空の行で続けて2回貼ると、画像が2つ入る', T, () => run(async (l) => {
  const t = rowEl(l, l.made.ids[0])._txt; t.focus(); l.caret.set(t, 0);
  paste(t, '', 'image/png'); paste(t, '', ''); await l.drain(400);
  assert.deepStrictEqual(shape(l), [['image', PUT], ['image', CLIP]]);
}, 'page', ['']));
test('D264: 「/」が自動で保存された後に /画像 を選んでも、空の行が残らない', T, () => run(async (l) => {
  const t = rowEl(l, l.made.ids[0])._txt; typeIn(l, t, '/'); await l.drain(120);
  await t._commit(l.made.id); await l.drain(60);
  assert.deepStrictEqual(shape(l), [['paragraph', '/']]);
  l.key({ key: 'Enter', code: 'Enter' }, t); await l.drain(300);
  assert.deepStrictEqual(shape(l), [['image', PICK]]);
}, 'page', ['']));
test('D264: 取り込みの間に別のページを開いたら、入れなかったことを知らせる。どちらのページも変わらない', T, () => { const d = later(); return run(async (l) => {
  const t = rowEl(l, l.made.ids[0])._txt; t.focus(); l.caret.set(t, 0);
  paste(t, '', ''); await l.drain(60);
  const other = l.call('page.create', {}).id; l.fire('onPageOpen', other); await l.drain(200);
  d.give(); await l.drain(300);
  assert.deepStrictEqual([shape(l), shape(l, other)], [[['paragraph', '字']], []]);
  assert.ok($(l, 'toast').textContent.includes('別のページを開いたので'));
}, 'page', ['字'], { clip: () => d.wait }); });
test('D264: 取り込みの間に行が消えたら、画像は最後に入る', T, () => { const d = later(); return run(async (l) => {
  const [a] = l.made.ids; const t = rowEl(l, a)._txt; t.focus(); l.caret.set(t, 0);
  paste(t, '', ''); await l.drain(60);
  rowEl(l, a).querySelector('.grip').onclick(); await l.drain(120);
  l.document.querySelectorAll('.blockmenu .mitem').find((b) => b.textContent === '削除').onclick(); await l.drain(200);
  d.give(); await l.drain(300);
  assert.deepStrictEqual(shape(l), [['paragraph', '下'], ['image', CLIP]]);
}, 'page', ['', '下'], { clip: () => d.wait }); });
