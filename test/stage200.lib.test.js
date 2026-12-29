/*
 * stage200.lib.test.js — 0.20.0 のメモの画像の行の純粋な部品（計画 docs/plans/2026-12-02-200.md の Task IM-1・決めたこと 1・7・11）
 * 画像の行の形 { id, type: 'image', text: '', media, w, h, width? }・型の表に入れない（IMAGE_ROW）・平文の「［画像 n］」・
 * 今あるメモの命令が画像の行を断る（区切り線と同じにそろえる: F311）・image.insert と image.width・前の版の動きの代わりの照らし（F303）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const MD = require('../src/memoDoc');
const blockEdit = require('../src/blockEdit');
const BT = require('../src/blockTree');
const V = require('../src/db/validate');

const HEX = 'a'.repeat(64);
const PNG = `${HEX}.png`;
const JPG = `${'0123456789abcdef'.repeat(4)}.jpg`;
const img = (id, extra = {}) => ({ id, type: 'image', text: '', media: PNG, w: 800, h: 600, citeState: 'manual', ...extra });
const para = (id, text = '', extra = {}) => ({ id, type: 'paragraph', text, citeState: 'manual', ...extra });
const codeOf = (f) => { try { f(); return 'ok'; } catch (e) { return e.code; } };
const edit = (doc, cmd, args) => MD.memoEdit(doc, cmd, args);

test('IM-1「名前の形」: 画像の行は 64 桁の小文字の16進と .png か .jpg の名前だけを通す', () => {
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1')])), 'ok');
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { media: JPG })])), 'ok');
  for (const media of [undefined, '', 'A'.repeat(64) + '.png', 'a'.repeat(63) + '.png', 'a'.repeat(65) + '.png', `${HEX}.gif`, `${HEX}.PNG`,
    `${HEX}.ai.png`, `../${HEX}.png`, `x/${HEX}.png`, `${HEX}.png `, 12]) {
    assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { media })])), 'bad-args', `名前 ${String(media)} が通った`);
  }
});

test('IM-1「幅の範囲」: w・h は 1〜8,000 の整数、width は 48 以上 w 以下の整数（無くてよい）', () => {
  assert.deepStrictEqual(MD.validateMemoDoc([img('m1', { width: 48 })])[0].width, 48);
  assert.deepStrictEqual(MD.validateMemoDoc([img('m1', { width: 800 })])[0].width, 800);
  assert.ok(!('width' in MD.validateMemoDoc([img('m1')])[0]), '幅の無い行に幅が付いた');
  for (const extra of [{ width: 47 }, { width: 801 }, { width: 100.5 }, { width: '100' }, { w: 0 }, { h: 0 }, { w: 8001 }, { h: 8001 }, { w: 1.5 }, { w: undefined }, { h: undefined }]) {
    assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', extra)])), 'bad-args', `${JSON.stringify(extra)} が通った`);
  }
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { w: 8000, h: 1 })])), 'ok');
});

test('IM-1「字を持たない」: 画像の行は字も飾りも持たない', () => {
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { text: 'a' })])), 'bad-args');
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { rich: [{ t: 'a' }] })])), 'bad-args');
  for (const extra of [{ level: 2 }, { toggle: true }, { checked: true }, { icon: blockEdit.CALLOUT_ICON }, { color: 'red' }]) {
    assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', extra)])), 'bad-args', `${JSON.stringify(extra)} が通った`);
  }
});

test('IM-1「本文は断る」（F298）: image は型の表に無く、要約と本文の命令の型（blockType）は image を通さない', () => {
  assert.ok(!blockEdit.TYPE_KEYS.includes('image'), '型の表に image が入った');
  assert.ok(!blockEdit.MENU_KEYS.includes('image'));
  assert.strictEqual(V.checkArgs({ type: 'blockType' }, { type: 'image' }).ok, false);
  assert.strictEqual(codeOf(() => edit([para('m1')], 'block.insert', { afterBlockId: 'm1', type: 'image' })), 'bad-args');
});

test('IM-1「子を持たない」: typeOf は画像の行を IMAGE_ROW にし、子を持てない', () => {
  assert.strictEqual(blockEdit.typeOf({ type: 'image' }), blockEdit.IMAGE_ROW);
  assert.strictEqual(blockEdit.IMAGE_ROW.kids, false);
  assert.strictEqual(BT.kidsCan({ type: 'image' }), false);
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([img('m1', { children: [para('m2', 'x')] })])), 'bad-args');
});

test('IM-1「平文の印」「番号」: 画像の行は「［画像 n］」で、n はメモの中の画像の順（子の中の画像も数える）', () => {
  const doc = [para('m1', '前'), img('m2'), { id: 'm3', type: 'bullet', text: '親', citeState: 'manual', children: [img('m4', { media: JPG })] }, img('m5'), para('m6', '後')];
  assert.strictEqual(MD.memoPlain(doc), '前\n［画像 1］\n- 親\n  ［画像 2］\n［画像 3］\n後\n');
});

test('IM-1「今までと同じ」（F295）: 画像の行の無いメモの平文と確かめは今のまま', () => {
  const doc = [{ id: 'm1', type: 'heading', level: 3, text: '目的', citeState: 'manual' }, { id: 'm2', type: 'todo', text: '済み', checked: true, citeState: 'manual' },
    { id: 'm3', type: 'divider', text: '', citeState: 'manual' }, para('m4', '［画像 1］')];
  assert.strictEqual(MD.memoPlain(doc), '■ 目的\n- [x] 済み\n---\n［画像 1］\n');
  assert.deepStrictEqual(MD.validateMemoDoc(doc), doc);
});

test('IM-1「鍵は画像の行だけ」（F311）: 画像の行でない行に media・w・h・width があれば断る', () => {
  for (const extra of [{ media: PNG }, { w: 10 }, { h: 10 }, { width: 50 }]) {
    assert.strictEqual(codeOf(() => MD.validateMemoDoc([para('m1', 'a', extra)])), 'bad-args', `${JSON.stringify(extra)} が通った`);
  }
});

test('IM-1「つながない」「型を変えない」「色を付けない」「子にしない」（F311）: 今あるメモの命令は画像の行を断り、doc は変わらない', () => {
  const doc = [para('m1', '上'), img('m2'), para('m3', '下')];
  assert.strictEqual(codeOf(() => edit(doc, 'block.merge', { blockId: 'm3', text: '下' })), 'bad-args', '下の行を画像の行へつないだ');
  assert.strictEqual(codeOf(() => edit(doc, 'block.merge', { blockId: 'm2', text: '' })), 'bad-args', '画像の行を上の行へつないだ');
  assert.strictEqual(codeOf(() => edit(doc, 'block.turnInto', { blockId: 'm2', type: 'paragraph' })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'blocks.turnInto', { ids: ['m1', 'm2'], type: 'bullet' })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'blocks.setColor', { ids: ['m2'], color: 'red' })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'block.update', { blockId: 'm2', patch: { text: 'x' } })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'block.update', { blockId: 'm2', patch: { type: 'paragraph' } })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'block.paste', { blockId: 'm2', rich: [], at: 0, blocks: [{ type: 'paragraph', rich: [{ t: 'x' }] }] })), 'bad-args');
  const ind = edit(doc, 'block.indent', { blockId: 'm3', dir: 'in' });
  assert.deepStrictEqual(ind.doc, MD.validateMemoDoc(doc), '画像の行の下に子を入れた');
  assert.deepStrictEqual(doc, [para('m1', '上'), img('m2'), para('m3', '下')], '渡した doc が変わった');
});

test('IM-1: 画像の行も、消す・動かす・複製は今の命令でできる（複製は同じ名前・幅のまま）', () => {
  const doc = [para('m1', '上'), img('m2', { width: 300 }), para('m3', '下')];
  assert.deepStrictEqual(edit(doc, 'block.remove', { blockId: 'm2' }).doc.map((b) => b.id), ['m1', 'm3']);
  assert.deepStrictEqual(edit(doc, 'block.move', { blockId: 'm2', afterId: 'm3' }).doc.map((b) => b.id), ['m1', 'm3', 'm2']);
  const dup = edit(doc, 'block.duplicate', { blockId: 'm2' });
  const copy = BT.locate(dup.doc, dup.focus.blockId).b;
  assert.deepStrictEqual({ ...copy, id: 'x' }, { ...img('m2', { width: 300 }), id: 'x' });
});

test('IM-1: image.insert は行の下に足す（行を分けない）・空の段落の行は画像に置き換える・答えは足した行の ID', () => {
  const doc = [para('m1', '字のある行'), para('m2')];
  const a = edit(doc, 'image.insert', { afterId: 'm1', media: PNG, w: 1920, h: 1080 });
  assert.deepStrictEqual(a.doc.map((b) => [b.type, b.text]), [['paragraph', '字のある行'], ['image', ''], ['paragraph', '']]);
  assert.strictEqual(a.doc[1].id, a.focus.blockId);
  assert.deepStrictEqual({ media: a.doc[1].media, w: a.doc[1].w, h: a.doc[1].h }, { media: PNG, w: 1920, h: 1080 });
  const b = edit(doc, 'image.insert', { replaceId: 'm2', media: JPG, w: 10, h: 20 });
  assert.deepStrictEqual(b.doc.map((r) => [r.id, r.type]), [['m1', 'paragraph'], ['m2', 'image']]);
  assert.strictEqual(b.focus.blockId, 'm2');
  assert.strictEqual(codeOf(() => edit(doc, 'image.insert', { replaceId: 'm1', media: PNG, w: 1, h: 1 })), 'bad-args', '字のある行を画像に置き換えた');
  const top = edit(doc, 'image.insert', { afterId: '', media: PNG, w: 1, h: 1 });
  assert.strictEqual(top.doc[0].type, 'image');
  assert.strictEqual(codeOf(() => edit(doc, 'image.insert', { afterId: 'm1', media: 'x.png', w: 1, h: 1 })), 'bad-args');
});

test('IM-1: image.width は画像の行の表示の幅だけを変える（画像の行でなければ断る）', () => {
  const doc = [img('m1'), para('m2', 'a')];
  assert.strictEqual(edit(doc, 'image.width', { blockId: 'm1', width: 400 }).doc[0].width, 400);
  assert.strictEqual(codeOf(() => edit(doc, 'image.width', { blockId: 'm1', width: 20 })), 'bad-args');
  assert.strictEqual(codeOf(() => edit(doc, 'image.width', { blockId: 'm2', width: 100 })), 'bad-args');
});

test('IM-1（F303 の代わり）: 知らない型の行は断る（0.19.x が画像の行を断って字の行に落とすのと同じ決まりを今も持つ）', () => {
  assert.strictEqual(codeOf(() => MD.validateMemoDoc([{ id: 'm1', type: 'video', text: '', citeState: 'manual' }])), 'bad-args');
});
