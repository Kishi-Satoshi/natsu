/*
 * stage242.slash.app.test.js — / メニューの格子（D265）の画面: 場所ごとの組・始めの項目・矢印・説明・読み上げの名前・箱の幅と高さ・覚えないこと。
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせ、命令は一時の DB に通す（helpers/realapp.js）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { samplePage } = require('./helpers/dbtmp');

const T = { timeout: 60000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);
// 白紙のページ P（空の行 b1・文のある行 b2）・データベースの行 R（空の行 rb）・議事録 pm1（メモ）
const app = (returns = {}) => realApp({
  seed: (t) => { const { page, segments } = samplePage('pm1'); t.seed(page, segments); },
  before: (call) => {
    const P = call('page.create', {}).id;
    const b1 = call('block.insert', { pageId: P, afterBlockId: '', type: 'paragraph' }).blockId;
    const b2 = call('block.insert', { pageId: P, afterBlockId: b1, type: 'paragraph' }).blockId;
    const D = call('db.create', {}).id;
    const R = call('row.add', { db: D }).id;
    const rb = call('block.insert', { pageId: R, afterBlockId: '', type: 'paragraph' }).blockId;
    call('page.setMemoDoc', { id: 'pm1', doc: [{ id: 'm1', type: 'paragraph', text: '', citeState: 'manual' }] });
    return { P, b1, b2, D, R, rb };
  },
  returns,
});
const rowIn = (l, box, id) => $(l, box).querySelectorAll('.blk').find((e) => e.dataset.id === id);
const menu = (l) => l.document.querySelector('.slashmenu');
const keys = (l) => menu(l).querySelectorAll('.sopt').map((o) => o.dataset.key);
const sel = (l) => menu(l).querySelectorAll('.sopt').find((o) => o.getAttribute('aria-selected') === 'true').dataset.key;
const heads = (l) => menu(l).querySelectorAll('.shead').map((h) => h.textContent);
async function type(l, el, text, at = text.length) {
  const t = el._txt; t.focus(); t.textContent = text; l.caret.set(t, at); t.dispatchEvent({ type: 'input' }); await l.drain(); return t;
}
const show = async (l, id) => { l.fire('onPageOpen', id); await l.drain(150); };
const press = (l, t, k, o = {}) => l.key({ key: k, code: k, ...o }, t);
const TYPES = ['文字', '見出し', '一覧', 'たためる見出し（押すと中が開く）'];

test('D265: 場所ごとの組と、始めに選んでいる項目。同じ項目は2回出ない', T, async () => {
  const l = await app();
  try {
    await show(l, l.made.P);
    await type(l, rowIn(l, 'pNote', l.made.b1), '/');
    assert.deepStrictEqual(heads(l), ['入れる', ...TYPES]);
    assert.ok(['image', 'page', 'db:inline', 'db:linked'].every((k) => keys(l).includes(k)));
    assert.strictEqual(new Set(keys(l)).size, keys(l).length);
    l.fire('onOpenLink', { id: l.made.R, anchor: '' }); await l.drain(200);
    await type(l, rowIn(l, 'pNote', l.made.rb), '/');
    assert.deepStrictEqual(keys(l).slice(0, 3), ['image', 'page', 'text'], '行のページ');
    assert.strictEqual(sel(l), 'image');
    await show(l, 'pm1');
    $(l, 'paneBtnMemo').onclick(); await l.drain(120);
    await type(l, rowIn(l, 'pMemoRows', 'm1'), '/');
    assert.deepStrictEqual(keys(l).slice(0, 2), ['image', 'text'], 'メモ');
    assert.strictEqual(sel(l), 'image');
    $(l, 'paneBtnNote').onclick(); await l.drain(120);
    const s = $(l, 'pNote').querySelectorAll('.blk').find((e) => e._txt && e._txt.contentEditable === 'true');
    await type(l, s, '/');
    assert.strictEqual(keys(l)[0], 'page', '要約');
    assert.ok(!keys(l).includes('image'));
    assert.strictEqual(sel(l), 'text', 'Enter だけで子のページができる');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('D265: 矢印で格子を動き、説明が替わる。語を打った後の ←→ と、Shift つきの ←→ は取らない。語を消すと格子に戻る', T, async () => {
  const l = await app();
  try {
    await show(l, l.made.P);
    const el = rowIn(l, 'pNote', l.made.b1);
    let t = await type(l, el, '/');
    const foot = () => menu(l).querySelector('.sfoot').textContent;
    assert.strictEqual(foot(), '画像: ファイルを選ぶ。Ctrl+V でも貼れます');   // D264: ノートの始めは画像
    press(l, t, 'ArrowDown');
    assert.strictEqual(foot(), 'テキスト: ふつうの文章');
    assert.strictEqual(press(l, t, 'ArrowRight').defaultPrevented, true);
    assert.strictEqual(sel(l), 'quote');
    press(l, t, 'ArrowDown');
    assert.strictEqual(sel(l), 'h2');
    assert.strictEqual(foot(), '見出し2: 大きい見出し');
    assert.strictEqual(t.getAttribute('aria-activedescendant'), menu(l).querySelectorAll('.sopt').find((o) => o.dataset.key === 'h2').id);
    assert.ok(!press(l, t, 'ArrowRight', { shiftKey: true }).defaultPrevented);
    assert.ok(!press(l, t, 'ArrowRight', { isComposing: true }).defaultPrevented, '変換の途中');
    // マウスは説明だけを替え、選んでいる項目は変えない
    menu(l).querySelectorAll('.sopt').find((o) => o.dataset.key === 'todo').onmousemove();
    assert.strictEqual(foot(), 'ToDo: チェックを付けられる行');
    assert.strictEqual(sel(l), 'h2');
    t = await type(l, el, '/見出し');
    assert.strictEqual(menu(l).querySelector('.sfoot'), null);
    assert.ok(!menu(l).classList.contains('grid'));
    const was = sel(l);
    assert.ok(!press(l, t, 'ArrowRight').defaultPrevented);
    assert.strictEqual(sel(l), was);
    press(l, t, 'ArrowDown');
    assert.notStrictEqual(sel(l), was);
    await type(l, el, '/');
    assert.ok(menu(l).classList.contains('grid') && heads(l).length === 5);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('D265: 読み上げの名前は全部の名前と説明（組は group）。画面の字は、たためる見出しの組だけ短い。絵は読ませない', T, async () => {
  const l = await app();
  try {
    await show(l, l.made.P);
    await type(l, rowIn(l, 'pNote', l.made.b1), '/');
    const o = menu(l).querySelectorAll('.sopt').find((x) => x.dataset.key === 'th2');
    assert.deepStrictEqual([o.getAttribute('aria-label'), o.getAttribute('aria-description'), o.textContent], ['たためる見出し2', '押すと中が開く見出し', '見出し2']);
    const groups = menu(l).querySelectorAll('div').filter((x) => x.getAttribute('role') === 'group');
    assert.deepStrictEqual(groups.map((x) => x.getAttribute('aria-label')), ['入れる', ...TYPES]);
    for (const x of menu(l).querySelectorAll('.sopt')) {
      assert.ok(x.getAttribute('aria-label') && x.getAttribute('aria-description'), x.dataset.key);
      const ic = x.querySelector('.sic');
      assert.strictEqual(ic.getAttribute('aria-hidden'), 'true');
      assert.ok(ic.dataset.h || ic.querySelector('svg'), `${x.dataset.key}: 絵が無い`);
    }
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('D265: 箱の幅は欄の右の端まで（列も減る）・狭ければ左へ寄せる・高さは見える所に / の行と入る分・「聞くこと」が重なればその左まで', T, async () => {
  const l = await app();
  try {
    await show(l, l.made.P);
    const el = rowIn(l, 'pNote', l.made.b1);
    const box = $(l, 'pNote'); const asks = $(l, 'asks');
    const at = async (w, left, seen) => {
      box.offsetWidth = w;
      for (const [k, v] of [['offsetLeft', left], ['offsetHeight', 30]]) Object.defineProperty(el, k, { value: v, configurable: true });
      Object.defineProperty($(l, 'pageWrap'), 'clientHeight', { value: seen, configurable: true });
      await type(l, el, ''); await type(l, el, '/');
      const s = menu(l).style;
      return [s.left, s.width, s.maxHeight];
    };
    assert.deepStrictEqual(await at(900, 40, 700), ['40px', '572px', '440px']);
    assert.deepStrictEqual(await at(480, 40, 440), ['40px', '440px', '402px']);
    assert.deepStrictEqual(await at(300, 220, 440), ['140px', '160px', '402px']);
    asks.hidden = false; asks.classList.add('over');
    asks.getBoundingClientRect = () => ({ left: 408, top: 0, right: 700, bottom: 300, width: 292, height: 300 });
    assert.deepStrictEqual(await at(900, 40, 700), ['40px', '360px', '440px']);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('D265: 選ぶと型が変わり、選んだ型は覚えない（前の版の覚え書きにも触らない）', T, async () => {
  const l = await app({ uiState: () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' }, slashRecent: ['h3'] }) });
  try {
    await show(l, l.made.P);
    const t = await type(l, rowIn(l, 'pNote', l.made.b1), '/');
    press(l, t, 'ArrowDown');
    press(l, t, 'ArrowDown');
    press(l, t, 'Enter'); await l.drain(200);
    const b = l.call('page.get', { id: l.made.P }).page.blocks.find((x) => x.id === l.made.b1);
    assert.deepStrictEqual([b.type, b.level, b.text], ['heading', 1, '']);
    assert.ok(!l.called('uiSave').some((c) => c.args[0] && 'slashRecent' in c.args[0]));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('D265: 説明の字を入れてから、箱の全部が見える所まで捲る（字の分だけ下の端が窓の外に残らない）', T, async () => {
  const l = await app();
  try {
    await show(l, l.made.P);
    const seen = [];
    const mk = l.document.createElement.bind(l.document);
    l.document.createElement = (n, ...a) => { const e = mk(n, ...a); e.scrollIntoView = () => { if (e.id === 'slashMenu') seen.push(e.querySelector('.sfoot').textContent); }; return e; };
    await type(l, rowIn(l, 'pNote', l.made.b1), '/');
    assert.deepStrictEqual(seen, ['画像: ファイルを選ぶ。Ctrl+V でも貼れます']);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});
