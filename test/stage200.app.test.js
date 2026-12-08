/*
 * stage200.app.test.js — 0.20.0 のメモの画像の画面（計画 docs/plans/2026-12-02-200.md の Task IM-3・決めたこと 4・5・6）
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせ、メモの命令は本物の preload から一時の DB に本当に通す（helpers/realapp.js）。
 * main の4つの media:* の口は偽（取り込んだ名前と縦横・読んだバイト）。画像の名前・縦横は試しの決まった値。
 * F287・F288・F297・F302・F311 の画面の側。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { samplePage } = require('./helpers/dbtmp');

const T = { timeout: 60000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);
const PNG = `${'a'.repeat(64)}.png`;
const JPG = `${'b'.repeat(64)}.jpg`;
const BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const FORMAT_MSG = 'PNG か JPEG の画像（20 MB まで・縦横 8,000 画素まで）を貼ってください';
const ONE_MSG = '1枚ずつ入れてください';
const MISSING = '画像が見つかりません';
const MEMO_KEY = 'pm1\u0001memo';   // メモの欄の鍵（ページの ID と欄の名前）

const para = (id, text = '') => ({ id, type: 'paragraph', text, citeState: 'manual' });
const img = (id, extra = {}) => ({ id, type: 'image', text: '', media: PNG, w: 800, h: 600, citeState: 'manual', ...extra });

// 議事録 pm1 のメモに doc を置き、ページを開いてメモの欄を出す。got は main の口の偽の答え
async function memoApp(doc, got = {}) {
  const read = got.read || ((name) => ({ ok: true, bytes: BYTES, type: name.endsWith('.jpg') ? 'image/jpeg' : 'image/png' }));
  const l = await realApp({
    seed: (t) => { const { page, segments } = samplePage('pm1'); t.seed(page, segments); },
    before: (call) => ({ other: call('page.create', {}).id }),
    returns: {
      mediaFromClipboard: got.clip || (() => ({ ok: true, media: PNG, w: 1920, h: 1080 })),
      mediaPut: got.put || (() => ({ ok: true, media: JPG, w: 640, h: 480 })),
      mediaPick: got.pick || (() => ({ ok: true, media: PNG, w: 300, h: 200 })),
      mediaRead: read,
      clipReadRows: got.rows || (() => ({ text: '', html: '' })),   // 0.20.0 IM-7（F321）: 選んだ行・区切り線の行の Ctrl+V で main が読む字と HTML
    },
  });
  l.call('page.setMemoDoc', { id: 'pm1', doc });
  l.fire('onPageOpen', 'pm1'); await l.drain(120);
  $(l, 'paneBtnMemo').onclick(); await l.drain(120);
  return l;
}
const memoBox = (l) => $(l, 'pMemoRows');   // メモの行の欄（選んだ行のキーと落とすの受け口）
const memoRows = (l) => memoBox(l).querySelectorAll('.blk');
const memoRow = (l, id) => memoRows(l).find((e) => e.dataset.id === id);
const memoDb = (l) => l.call('page.get', { id: 'pm1' }).page.memoDoc;
const shape = (l) => memoDb(l).map((b) => [b.type, b.type === 'image' ? b.media : b.text]);
const toastOf = (l) => $(l, 'toast').textContent;
const frameOf = (el) => el.querySelector('.imgframe');
const viewer = (l) => $(l, 'imgViewer');
// 貼り付けの事象（clipboardData の字と項目。画像は kind: 'file'）
// 0.20.0 IM-7（計画の決めたこと 14-1・R20）で意図して変えた: 画像の項目は getAsFile でファイル（type・size・arrayBuffer）を返し、
// 出来事が終わると項目は空になり getAsFile は null を返す（本物の Chromium と同じ）。paste は出来事を起こしてから終わらせる
const clipFileOf = (type, size = BYTES.length) => {
  const f = { type, size, reads: 0 };
  f.arrayBuffer = async () => { f.reads += 1; return BYTES.buffer.slice(0); };
  return f;
};
const pasteEv = (text, imageType, { html = '', file } = {}) => {
  let live = true;
  const f = imageType ? (file === undefined ? clipFileOf(imageType) : file) : null;
  const ev = {
    type: 'paste', preventDefault() {}, stopPropagation() {},
    clipboardData: {
      getData: (k) => (k === 'text/plain' ? text : k === 'text/html' ? html : ''),
      types: [...(text ? ['text/plain'] : []), ...(html ? ['text/html'] : []), ...(imageType ? ['Files'] : [])],
      get items() { return live && imageType ? [{ kind: 'file', type: imageType, getAsFile: () => (live ? f : null) }] : []; },
    },
    end() { live = false; },
    file: f,
  };
  return ev;
};
const paste = (t, ...a) => { const ev = pasteEv(...a); t.dispatchEvent(ev); ev.end(); return ev; };
const UNREADABLE_MSG = 'クリップボードの画像を読めませんでした。画像をファイルに保存して、/画像 で入れてください';
const KV = { key: 'v', code: 'KeyV', ctrlKey: true };
// 落とすファイル（name・type・size とバイト）
const fileOf = (name, type, size = 7) => ({ name, type, size, arrayBuffer: () => Promise.resolve(BYTES.slice().buffer) });
const dropEv = (files, clientY = 0) => ({
  type: 'drop', clientX: 0, clientY, preventDefault() {}, stopPropagation() {},
  dataTransfer: { types: ['Files'], files, items: files.map((f) => ({ kind: 'file', type: f.type })), dropEffect: 'none', getData: () => '' },
});
// 行の高さを決めて、落とした y がどの行の下かを決められるようにする（偽の DOM は描かないので四角を置く）
function layRows(l) {
  memoRows(l).forEach((e, i) => { e.getBoundingClientRect = () => ({ top: i * 30, bottom: (i + 1) * 30, left: 0, right: 600, width: 600, height: 30 }); });
}

test('IM-3「字が先」（F287）: 字と絵の両方があるクリップボードの Ctrl+V は、今どおり字を貼り、画像を取り込まない', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '売上の表', 'image/png'); await l.drain(200);
    assert.strictEqual(l.called('mediaFromClipboard').length, 0, '字があるのに画像を取り込んだ');
    assert.strictEqual(l.called('mediaPut').length, 0, '字があるのに画像を取り込んだ');
    t._commit(MEMO_KEY); await l.drain(200);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題売上の表']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「下に入る」（F288）: 画像だけのクリップボードを字のある行で Ctrl+V すると、行を分けずにその下へ画像の行が入る', T, async () => {
  const l = await memoApp([para('m1', '議題の一つ目'), para('m2', '次の行')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', 'image/png'); await l.drain(300);
    // 0.20.0 IM-7（決めたこと 14-1）で意図して変えた: 字の行は出来事の中のファイルを mediaPut で渡す（main のクリップボードは読まない）
    assert.strictEqual(l.called('mediaPut').length, 1);
    assert.strictEqual(l.called('mediaFromClipboard').length, 0);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題の一つ目'], ['image', JPG], ['paragraph', '次の行']]);
    const row = memoDb(l)[1];
    assert.deepStrictEqual([row.w, row.h, 'width' in row], [640, 480, false]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「空の行は置き換わる」: 空のテキストの行で画像を貼ると、その行が画像の行になる（下に足さない）', T, async () => {
  const l = await memoApp([para('m1', '議題'), para('m2', '')]);
  try {
    const t = memoRow(l, 'm2')._txt;
    t.focus(); l.caret.set(t, 0);
    paste(t, '', 'image/png'); await l.drain(300);
    assert.deepStrictEqual(memoDb(l).map((b) => [b.id, b.type]), [['m1', 'paragraph'], ['m2', 'image']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「選ばれる」: 入れた画像の行は選ばれた状態になり、Enter で下に空のテキストの行を足してそこへ移る', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', 'image/png'); await l.drain(300);
    const id = memoDb(l)[1].id;
    assert.ok(memoRow(l, id).classList.contains('sel'), '入れた画像の行が選ばれていない');
    l.key({ key: 'Enter', code: 'Enter' }, memoBox(l)); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題'], ['image', JPG], ['paragraph', '']]);   // 0.20.0 IM-7 で意図して変えた: mediaPut の偽の答え
    assert.strictEqual(l.document.activeElement, memoRow(l, memoDb(l)[2].id)._txt, '足した行へ移っていない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3: 取り込めない画像は行を足さずに決まった文を出す。クリップボードに画像が無いときは何も出さない', T, async () => {
  let code = 'too-big';
  const l = await memoApp([para('m1', '議題')], { put: () => ({ ok: false, code }) });   // 0.20.0 IM-7 で意図して変えた: 字の行は mediaPut の道
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', 'image/png'); await l.drain(300);
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    code = 'bad-format';
    paste(t, '', 'image/png'); await l.drain(300);
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

// ---- 0.20.0 IM-7（計画 docs/plans/2026-12-02-200.md の決めたこと 14・F314・F316・F321）
test('IM-7「字の行は画面で受ける」（F314）: 画像だけの Ctrl+V は、出来事のファイルのバイトで mediaPut を1回呼び、main のクリップボードは読まない', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    const ev = paste(t, '', 'image/png'); await l.drain(300);
    assert.strictEqual(l.called('mediaFromClipboard').length, 0, 'main のクリップボードを読んだ');
    const puts = l.called('mediaPut');
    assert.strictEqual(puts.length, 1);
    assert.deepStrictEqual([...puts[0].args[0]], [...BYTES]);
    assert.strictEqual(ev.file.reads, 1);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題'], ['image', JPG]]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「出来事の中で取る」（F314・R20）: ファイルは出来事の中で取る（出来事の後は getAsFile が null でも入る）。打った字も保存する', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); t.textContent = '議題の続き'; l.caret.set(t, 5);
    paste(t, '', 'image/png'); await l.drain(300);
    assert.strictEqual(toastOf(l), '', `知らせが出た: ${toastOf(l)}`);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題の続き'], ['image', JPG]]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「20 MB を読まずに断る」（F314）: 20 MB を超える・PNG と JPEG でないファイルは、バイトを読まずに決まった文を出す', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    const big = clipFileOf('image/png', 20 * 1024 * 1024 + 1);
    paste(t, '', 'image/png', { file: big }); await l.drain(300);
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    assert.strictEqual(big.reads, 0, '大きすぎるファイルを読んだ');
    const gif = clipFileOf('image/gif');
    paste(t, '', 'image/gif', { file: gif }); await l.drain(300);
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    assert.strictEqual(gif.reads, 0);
    assert.strictEqual(l.called('mediaPut').length, 0);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「HTML だけ」（F314）: 字も画像も無く HTML だけのクリップボードは、今どおり HTML を貼り、main に画像を頼まない', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', null, { html: '<p>表の字</p>' }); await l.drain(300);
    assert.strictEqual(l.called('mediaFromClipboard').length, 0, 'HTML だけなのに main に画像を頼んだ');
    t._commit(MEMO_KEY); await l.drain(200);
    assert.ok(shape(l).some(([, v]) => String(v).includes('表の字')), JSON.stringify(shape(l)));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「何も無いときは main に頼む」（決めたこと 14-1）: 字も HTML も画像の項目も無いときは main に読ませ、画像があれば下に入る', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', null); await l.drain(300);
    assert.strictEqual(l.called('mediaFromClipboard').length, 1);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題'], ['image', PNG]]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「知らせ」（F316）: 画像の項目があるのにファイルが取れない・main が clip-unreadable のときだけ決まった文を出す。no-image では出さない', T, async () => {
  let code = 'clip-unreadable';
  const l = await memoApp([para('m1', '議題')], { clip: () => ({ ok: false, code }) });
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); l.caret.set(t, 2);
    paste(t, '', 'image/png', { file: null }); await l.drain(300);
    assert.strictEqual(toastOf(l), UNREADABLE_MSG);
    $(l, 'toast').textContent = '';
    paste(t, '', null); await l.drain(300);
    assert.strictEqual(toastOf(l), UNREADABLE_MSG);
    $(l, 'toast').textContent = '';
    code = 'no-image';
    paste(t, '', null); await l.drain(300);
    assert.strictEqual(toastOf(l), '', '画像が無いのに知らせた');
    assert.deepStrictEqual(shape(l), [['paragraph', '議題']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-7「選んだ行」（F321）: 選んだ行で字の無い Ctrl+V は main に読ませ、画像は選んだ行の下に入る。画像が無ければ黙り、読めなければ知らせる', T, async () => {
  let code = '';
  const l = await memoApp([para('m1', '上'), img('m2'), para('m3', '下')], { clip: () => (code ? { ok: false, code } : { ok: true, media: JPG, w: 640, h: 480 }) });
  try {
    l.press(memoRow(l, 'm2')._txt); await l.drain(120);
    assert.ok(memoRow(l, 'm2').classList.contains('sel'));
    l.key(KV, memoBox(l)); await l.drain(400);
    assert.strictEqual(l.called('mediaFromClipboard').length, 1);
    assert.deepStrictEqual(shape(l), [['paragraph', '上'], ['image', PNG], ['image', JPG], ['paragraph', '下']]);
    code = 'no-image';
    l.press(memoRow(l, 'm2')._txt); await l.drain(120);
    l.key(KV, memoBox(l)); await l.drain(400);
    assert.strictEqual(toastOf(l), '');
    code = 'clip-unreadable';
    l.press(memoRow(l, 'm2')._txt); await l.drain(120);
    l.key(KV, memoBox(l)); await l.drain(400);
    assert.strictEqual(toastOf(l), UNREADABLE_MSG);
    assert.strictEqual(shape(l).length, 4);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「比を保つ」: 画像の行は元の縦横の比で、表示の幅（無ければ元の幅）で出し、main から読んだバイトを blob: の URL で出す', T, async () => {
  const l = await memoApp([img('m1', { width: 300 }), img('m2', { media: JPG, w: 640, h: 480 })]);
  try {
    const f1 = frameOf(memoRow(l, 'm1')); const f2 = frameOf(memoRow(l, 'm2'));
    assert.deepStrictEqual([f1.style.width, f1.style.aspectRatio], ['300px', '800 / 600']);
    assert.deepStrictEqual([f2.style.width, f2.style.aspectRatio], ['640px', '640 / 480']);
    const pic = f1.querySelector('img');
    assert.ok(/^blob:/.test(pic.src), pic.src);
    assert.deepStrictEqual([...new Set(l.called('mediaRead').map((c) => c.args[0]))].sort(), [PNG, JPG].sort());
    assert.strictEqual(l.objectUrls.get(pic.src).type, 'image/png');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「元に戻す1回」（F297）: つまみで幅を変えると、離したときに1回だけ保存し、Ctrl+Z 1回で前の幅に戻る。高さは比のまま', T, async () => {
  const l = await memoApp([img('m1', { width: 400 }), para('m2', '下')]);
  try {
    const f = frameOf(memoRow(l, 'm1'));
    const right = f.querySelector('.imgh.r');
    l.press(right, { types: ['pointerdown'], clientX: 400 });
    for (const x of [380, 350, 320, 300]) l.press(right, { types: ['pointermove'], clientX: x });
    assert.strictEqual(frameOf(memoRow(l, 'm1')).style.width, '300px', '引いている間に幅が変わらない');
    assert.strictEqual(frameOf(memoRow(l, 'm1')).style.aspectRatio, '800 / 600');
    l.press(right, { types: ['pointerup'], clientX: 300 }); await l.drain(300);
    assert.strictEqual(memoDb(l)[0].width, 300);
    // 小さすぎ・大きすぎは 48〜元の幅に収める
    const f2 = frameOf(memoRow(l, 'm1')); const r2 = f2.querySelector('.imgh.r');
    l.press(r2, { types: ['pointerdown'], clientX: 300 });
    l.press(r2, { types: ['pointermove'], clientX: 2000 });
    l.press(r2, { types: ['pointerup'], clientX: 2000 }); await l.drain(300);
    assert.strictEqual(memoDb(l)[0].width, 800);
    l.key({ key: 'z', code: 'KeyZ', ctrlKey: true }, memoRow(l, 'm2')._txt); await l.drain(300);
    assert.strictEqual(memoDb(l)[0].width, 300, 'Ctrl+Z 1回で前の幅に戻らない');
    l.key({ key: 'z', code: 'KeyZ', ctrlKey: true }, memoRow(l, 'm2')._txt); await l.drain(300);
    assert.strictEqual(memoDb(l)[0].width, 400, '引いている間の幅を歩みにした');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3（F297）: 選んだ画像の行を Delete で消し、Ctrl+Z 1回で同じ幅で戻る', T, async () => {
  const l = await memoApp([para('m1', '上'), img('m2', { width: 250 }), para('m3', '下')]);
  try {
    l.press(memoRow(l, 'm2')._txt); await l.drain(120);
    assert.ok(memoRow(l, 'm2').classList.contains('sel'), '押しても選ばれない');
    l.key({ key: 'Delete', code: 'Delete' }, memoBox(l)); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['paragraph', '上'], ['paragraph', '下']]);
    l.key({ key: 'z', code: 'KeyZ', ctrlKey: true }, l.document.activeElement); await l.drain(300);
    assert.deepStrictEqual(memoDb(l)[1], img('m2', { width: 250 }));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3: 画像の行のすぐ下の行の頭の Backspace は、つながずに画像の行を選ぶ（区切り線と同じ）', T, async () => {
  const l = await memoApp([img('m1'), para('m2', '下の行')]);
  try {
    const t = memoRow(l, 'm2')._txt;
    t.focus(); l.caret.set(t, 0);
    l.key({ key: 'Backspace', code: 'Backspace' }, t); await l.drain(300);
    assert.deepStrictEqual(shape(l), [['image', PNG], ['paragraph', '下の行']]);
    assert.ok(memoRow(l, 'm1').classList.contains('sel'), '画像の行を選んでいない');
    assert.ok(!/保存できませんでした/.test(toastOf(l)), toastOf(l));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「見る画面」: 画像を2回押すと暗い地の上に大きく出し、Esc・外を押す・閉じるボタンで閉じる', T, async () => {
  const l = await memoApp([img('m1')]);
  try {
    const pic = () => frameOf(memoRow(l, 'm1')).querySelector('img');
    for (const how of ['esc', 'outside', 'button']) {
      l.press(pic(), { detail: 2 }); await l.drain(120);
      const v = viewer(l);
      assert.ok(v && !v.hidden, `${how}: 見る画面が開かない`);
      assert.strictEqual(v.querySelector('img').src, pic().src);
      if (how === 'esc') l.key({ key: 'Escape', code: 'Escape' }, v);
      else if (how === 'outside') l.press(v);
      else l.press(v.querySelector('.imgclose'));
      await l.drain(120);
      assert.ok(viewer(l).hidden, `${how} で閉じない`);
    }
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「見つからない」（F302）: ファイルが無い画像の行は「画像が見つかりません」と出し、2回押しても見る画面を開かない', T, async () => {
  const l = await memoApp([img('m1'), para('m2', '下')], { read: () => ({ ok: false, code: 'missing' }) });
  try {
    const row = memoRow(l, 'm1');
    assert.ok(row.textContent.includes(MISSING), row.textContent);
    l.press(row._txt, { detail: 2 }); await l.drain(120);
    assert.ok(!viewer(l) || viewer(l).hidden, '無い画像の見る画面を開いた');
    // 打った文の保存で、無い画像の文を行の文として送らない
    row._txt._commit(MEMO_KEY); await l.drain(120);
    assert.deepStrictEqual(memoDb(l)[0], img('m1'));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「1枚ずつ」: 複数のファイルを落とすと先頭の1枚だけを入れて「1枚ずつ入れてください」。PNG・JPEG でないファイルは入れずに決まった文', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    layRows(l);
    memoBox(l).ondrop(dropEv([fileOf('a.jpg', 'image/jpeg'), fileOf('b.png', 'image/png')], 20)); await l.drain(300);
    assert.strictEqual(l.called('mediaPut').length, 1, '2枚目も取り込んだ');
    assert.strictEqual(toastOf(l), ONE_MSG);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題'], ['image', JPG]]);
    memoBox(l).ondrop(dropEv([fileOf('c.gif', 'image/gif')], 20)); await l.drain(300);
    assert.strictEqual(l.called('mediaPut').length, 1, 'GIF を取り込みに送った');
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    memoBox(l).ondrop(dropEv([fileOf('d.png', 'image/png', 20 * 1024 * 1024 + 1)], 20)); await l.drain(300);
    assert.strictEqual(l.called('mediaPut').length, 1, '20 MB を超えるファイルを読んだ');
    assert.strictEqual(toastOf(l), FORMAT_MSG);
    const sent = l.called('mediaPut')[0].args[0];
    assert.ok(sent instanceof Uint8Array && sent.length === BYTES.length, '落としたファイルのバイトを渡していない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「落とした所」: ファイルを落とすと、落とした所の上に見えている行の下へ入る（末でなく）', T, async () => {
  const l = await memoApp([para('m1', '一'), para('m2', '二'), para('m3', '三')]);
  try {
    layRows(l);
    memoBox(l).ondrop(dropEv([fileOf('a.jpg', 'image/jpeg')], 50)); await l.drain(300);   // 「二」の下の半分
    assert.deepStrictEqual(shape(l), [['paragraph', '一'], ['paragraph', '二'], ['image', JPG], ['paragraph', '三']]);
    layRows(l);
    memoBox(l).ondrop(dropEv([fileOf('a.jpg', 'image/jpeg')], 2)); await l.drain(300);
    assert.deepStrictEqual(shape(l)[0], ['image', JPG], 'いちばん上に落としたのに頭に入らない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3「メモだけ」: /画像 はメモの欄のスラッシュの一覧にだけ出て、選ぶと main の選ぶ窓から取り込んで打った行の下に入る', T, async () => {
  const l = await memoApp([para('m1', '議題')]);
  try {
    const t = memoRow(l, 'm1')._txt;
    t.focus(); t.textContent = '議題 /画像'; l.caret.set(t, 6);
    t.dispatchEvent({ type: 'input' }); await l.drain(120);
    const items = () => l.document.querySelectorAll('.slashmenu .slabel').map((b) => b.textContent);
    assert.ok(items().some((s) => s.includes('画像')), `メモの / に画像が無い: ${items().join(',')}`);
    l.key({ key: 'Enter', code: 'Enter' }, t); await l.drain(300);
    assert.strictEqual(l.called('mediaPick').length, 1);
    assert.deepStrictEqual(shape(l), [['paragraph', '議題'], ['image', PNG]]);
    // 要約の欄には出さない
    const s = $(l, 'pNote').querySelectorAll('.blk').find((e) => e._txt && e._txt.contentEditable === 'true');
    if (s) {
      s._txt.focus(); s._txt.textContent = '/画像'; l.caret.set(s._txt, 3);
      s._txt.dispatchEvent({ type: 'input' }); await l.drain(120);
      assert.ok(!items().some((x) => x.includes('画像')), '要約の欄の / に画像が出た');
    }
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3: 画像の行の ⠿ のメニューは［削除］［複製］だけ（変換・色は出さない）', T, async () => {
  const l = await memoApp([img('m1'), para('m2', '下')]);
  try {
    memoRow(l, 'm1').querySelector('.grip').onclick(); await l.drain(120);
    const items = l.document.querySelectorAll('.blockmenu .mitem').map((b) => b.textContent);
    assert.deepStrictEqual(items, ['削除', '複製']);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('IM-3: ページを離れると画像の blob: の URL を放す', T, async () => {
  const l = await memoApp([img('m1')]);
  try {
    const u = frameOf(memoRow(l, 'm1')).querySelector('img').src;
    assert.ok(l.objectUrls.has(u));
    l.fire('onPageOpen', l.made.other); await l.drain(200);
    assert.ok(l.revokedUrls.includes(u), 'ページを離れても URL を放さない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});
