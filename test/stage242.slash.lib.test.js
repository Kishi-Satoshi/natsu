/*
 * stage242.slash.lib.test.js — / メニューの並びと矢印（D265）: 組の表・始めに選ぶ項目・列の数・矢印の行き先・前の名前でも当たる。
 * 画面（app.html）の写しが同じ答えかも照らす。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../src/blockEdit');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.html'), 'utf8');
const X = (id, label) => ({ id, label, words: [] });
const ALL = [X('image', '画像'), X('page', 'ページ'), X('db:inline', 'データベース'), X('db:linked', 'ほかの表を表示')];
const idsOf = (items) => items.map((x) => x.id);

test('D265: 型の表の項目は、どれかの組にちょうど1回ずつ入る。1つの組は4つまで', () => {
  const keys = E.SLASH_GROUPS.flatMap((g) => g.keys);
  assert.strictEqual(new Set(keys).size, keys.length, '同じ項目が2回ある');
  assert.deepStrictEqual(keys.filter((k) => !ALL.some((x) => x.id === k)).sort(), [...E.MENU_KEYS].sort());
  for (const g of E.SLASH_GROUPS) assert.ok(g.keys.length <= 4, g.id);
});

test('D265: 「/」だけなら組つきで全部・出せない項目は並べない・語を打っても並びは同じで組は付けない', () => {
  assert.deepStrictEqual(idsOf(E.slashFilter('', ALL)), E.SLASH_GROUPS.flatMap((g) => g.keys));
  const row = E.slashFilter('', [ALL[1]]);
  assert.deepStrictEqual(row.filter((x) => x.group === 'insert'), [{ id: 'page', group: 'insert' }]);
  assert.ok(!E.slashFilter('').some((x) => x.group === 'insert'), '空の組が出る');
  assert.deepStrictEqual(E.slashFilter('ー', ALL), [{ id: 'page', group: '' }, { id: 'db:inline', group: '' }, { id: 'callout', group: '' }]);
});

test('D265: 前の名前・英語・新しい名前のどれでも当たる', () => {
  const ids = (q) => idsOf(E.slashFilter(q, ALL));
  const folds = ['toggle', 'th1', 'th2', 'th3', 'th4'];
  for (const q of ['トグル', 'toggle', '折りたたみ']) assert.deepStrictEqual(ids(q), folds, q);
  for (const q of ['トグル見出し', 'たためる']) assert.deepStrictEqual(ids(q), folds.slice(1), q);
  for (const q of ['コールアウト', 'callout', '囲み']) assert.deepStrictEqual(ids(q), ['callout'], q);
});

test('D265: 始めに選ぶのは画像、無ければテキスト（子のページを Enter だけで作らない）', () => {
  const at = (extra) => { const it = E.slashFilter('', extra); return it[E.slashStart(it)].id; };
  assert.strictEqual(at(ALL), 'image');
  assert.strictEqual(at([ALL[1]]), 'text');
  assert.strictEqual(at([]), 'text');
  assert.strictEqual(E.slashStart([]), 0);
});

test('D265: 列の数は幅で 4〜1', () => {
  assert.deepStrictEqual([572, 564, 563, 434, 300, 291, 160, 0].map(E.slashCols), [4, 4, 3, 3, 2, 1, 1, 1]);
});

test('D265: 矢印の行き先（↑↓ は同じ列・欠けた段では最後・続ければ元の列に戻る・端で回る。←→ は前後）', () => {
  const items = E.slashFilter('', [ALL[0], ALL[1]]);   // 入れる の組は2つだけ
  const at = (id) => items.findIndex((x) => x.id === id);
  const walk = (cols, from, ...keys) => {
    let st = { sel: at(from), col: null };
    return keys.map((k) => { st = E.slashStep(items, cols, st.sel, `Arrow${k}`, st.col); return items[st.sel].id; });
  };
  assert.deepStrictEqual(walk(4, 'divider', 'Up', 'Down'), ['page', 'divider']);
  assert.deepStrictEqual(walk(4, 'image', 'Down', 'Down', 'Down', 'Down', 'Down'), ['text', 'h1', 'bullet', 'th1', 'image']);
  assert.deepStrictEqual(walk(4, 'image', 'Up'), ['th1']);
  assert.deepStrictEqual(walk(4, 'image', 'Left', 'Right', 'Right', 'Right'), ['th4', 'image', 'page', 'text']);
  assert.deepStrictEqual(walk(4, 'divider', 'Up', 'Left', 'Down'), ['page', 'image', 'text'], '←→ の後は新しい列');
  assert.deepStrictEqual(walk(3, 'callout', 'Down', 'Down', 'Down'), ['divider', 'h3', 'h4'], '組の中で折り返した段');
  assert.deepStrictEqual(walk(2, 'quote', 'Down', 'Down'), ['divider', 'h2']);
  assert.deepStrictEqual(walk(1, 'image', 'Down', 'Down'), ['page', 'text']);
  assert.deepStrictEqual(E.slashStep([], 4, 0, 'ArrowDown', null), { sel: 0, col: null });
});

test('D265: 画面の写し（組の表・slashStart・slashCols・slashStep）は src/blockEdit.js と同じ字', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'blockEdit.js'), 'utf8');
  const cut = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  for (const [a, b] of [['const SLASH_GROUPS = ', '// 項目の並び'], ['function slashStart(', 'return { sel: line[']]) {
    const want = cut(src, a, b);
    assert.ok(want.length > 100, a);
    assert.strictEqual(cut(HTML, a, b).replace(/\n {2}/g, '\n'), want, a);
  }
});

test('D265: 画面の字とヘルプに前の名前が残らない（当たる語の表・注釈・前の名前でも見つかると書いた1行は除く）', () => {
  const OLD = /トグル|コールアウト|リンクドビュー/;
  const strings = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '').split('\n')
    .map((l) => l.replace(/(^|\s)\/\/.*$/, '').replace(/words: \[[^\]]*\]/g, '')).filter((l) => OLD.test(l));
  for (const f of ['src/renderer/app.html', 'src/shortcuts.js', 'src/blockEdit.js', 'README.md']) assert.deepStrictEqual(strings(f), [], f);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]));
  const left = walk(path.join(ROOT, 'help', 'articles')).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => OLD.test(l)));
  assert.deepStrictEqual(left, ['前の名前（トグル・トグル見出し・コールアウト・リンクドビュー）を打っても見つかります。']);
});
