'use strict';
/**
 * 0.17.0（計画 docs/plans/2026-11-13-170.md）: ページのアイコンの表と純粋な部品。
 *  IG-1: 元の絵（assets/page-icons/）・取り出しの道具（tools/page-icons.js）・表（src/pageIconPaths.js と app.html の写し）・
 *        名前の表（src/pageIcons.js の ICON_LIST・ICON_CATS）・出典の文（src/licenses/page-icons.txt）
 *  計画 docs/plans/2026-12-26-icon-color.md の IC-A で、絵を Lucide（lucide-static）の線の絵に替えた（読み方・表の形・出典の照らしを意図して直した）
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// lucide-static の配る形（頭に許諾の注釈・class・決まった線の指定）
const LU_HEAD = '<!-- @license lucide-static v1.96.0 - ISC -->\n';
const LU_ATTRS = 'xmlns="http://www.w3.org/2000/svg"\n  width="24"\n  height="24"\n  viewBox="0 0 24 24"\n  fill="none"\n  stroke="currentColor"\n  stroke-width="2"\n  stroke-linecap="round"\n  stroke-linejoin="round"';
const LU = (body, attrs = LU_ATTRS) => `${LU_HEAD}<svg\n  class="lucide lucide-x"\n  ${attrs}\n>\n  ${body}\n</svg>\n`;

// ---------------------------------------------------------------- IG-1
test('IG-1・F178: buildPaths の表（許諾の注釈と class を外す・6つの図形と塗りの印を残す・知らない要素や属性は投げる・値を1字も変えない）', () => {
  const T = require('../tools/page-icons.js');
  const d = 'M16.7 2H4V22h16a2 2 0 0 1-2-2V5.2z';
  const files = {
    'assets/page-icons/lucide/a.svg': LU(`<path d="${d}" />\n  <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />`),
    'assets/page-icons/lucide/b-2.svg': LU('<rect width="20" height="14" x="2" y="7" rx="2" ry="2" />\n  <line x1="3" x2="21" y1="6" y2="6" />\n  <polyline points="22 12 18 12 15 21" />\n  <ellipse cx="12" cy="5" rx="9" ry="3" />'),
  };
  const out = T.buildPaths([{ id: 'a', src: 'lucide', file: 'a' }, { id: 'b', src: 'lucide', file: 'b-2', ui: true }], (rel) => Buffer.from(files[rel], 'utf8'));
  assert.deepStrictEqual(Object.keys(out.icons), ['a', 'b']);
  assert.strictEqual(out.v, 2);
  assert.deepStrictEqual(out.icons.a, { src: 'lucide', s: [['path', { d }], ['circle', { cx: '13.5', cy: '6.5', r: '.5', fill: 'currentColor' }]], sha: sha256(Buffer.from(files['assets/page-icons/lucide/a.svg'])) });
  assert.deepStrictEqual(out.icons.b.s, [['rect', { width: '20', height: '14', x: '2', y: '7', rx: '2', ry: '2' }], ['line', { x1: '3', x2: '21', y1: '6', y2: '6' }], ['polyline', { points: '22 12 18 12 15 21' }], ['ellipse', { cx: '12', cy: '5', rx: '9', ry: '3' }]]);
  // 知らない要素・属性は投げる（表を書かない）
  const one = (svg) => () => T.buildPaths([{ id: 'x', src: 'lucide', file: 'x' }], () => Buffer.from(svg, 'utf8'));
  const P1 = `<path d="${d}" />`;
  assert.doesNotThrow(one(LU(P1)));
  for (const [why, svg] of [
    ['<script>', LU(`<script>alert(1)</script>${P1}`)], ['<use>', LU('<use href="#a" />')], ['<image>', LU('<image href="data:,x" />')], ['<style>', LU(`<style>path{}</style>${P1}`)],
    ['<foreignObject>', LU(`<foreignObject />${P1}`)], ['<g>', LU(`<g>${P1}</g>`)], ['<polygon>', LU('<polygon points="1 2 3 4" />')],
    ['属性 href', LU(`<path href="#a" d="${d}" />`)], ['属性 onload', LU(`<path onload="x()" d="${d}" />`)], ['属性 style', LU(`<path style="x" d="${d}" />`)], ['属性 id', LU(`<path id="x" d="${d}" />`)],
    ['属性 transform', LU(`<path transform="scale(2)" d="${d}" />`)], ['属性 onload', LU(P1, `${LU_ATTRS} onload="x()"`)], ['属性 stroke', LU(`<path stroke="red" d="${d}" />`)],
    ['fill', LU(`<path d="${d}" fill="red" />`)], ['fill', LU(`<path d="${d}" fill="none" />`)], ['d を読めない', LU('<path d="url(#x)" />')], ['cx を読めない', LU('<circle cx="1e3" cy="1" r="1" />')],
    ['r が無い', LU('<circle cx="1" cy="1" />')], ['points を読めない', LU('<polyline points="1" />')], ['図形が無い', LU('')], ['文字', LU(`text${P1}`)],
    ['viewBox が決まった値でない', LU(P1, LU_ATTRS.replace('0 0 24 24', '0 0 12 12'))], ['stroke-width が決まった値でない', LU(P1, LU_ATTRS.replace('stroke-width="2"', 'stroke-width="3"'))],
    ['stroke が決まった値でない', LU(P1, LU_ATTRS.replace('\n  stroke="currentColor"', ''))], ['注釈', LU(P1).replace('lucide-static', 'other')], ['注釈', LU(`<!-- x -->${P1}`)],
  ]) assert.throws(one(svg), (e) => e instanceof Error && e.message.includes(why), `${why} の理由で投げない: ${svg}`);
  assert.throws(() => T.fileOf({ id: 'x', src: 'dg', file: 'x' }), /出どころ/);
  for (const file of ['../x', 'a/b', '', undefined]) assert.throws(() => T.fileOf({ id: 'x', src: 'lucide', file }), /名前/, String(file));
});

test('IG-1・F178: 作り直すと同じ（assets/page-icons/ の元の絵から buildPaths で作り直した物が src/pageIconPaths.js と app.html の写しと1字も同じ・sha は元のファイルの sha256）', () => {
  const T = require('../tools/page-icons.js');
  const { ICON_LIST } = require('../src/pageIcons.js');
  const built = T.buildPaths(ICON_LIST, (rel) => fs.readFileSync(path.join(ROOT, rel)));
  assert.strictEqual(read('src/pageIconPaths.js'), T.renderModule(built), 'src/pageIconPaths.js が元の絵から作り直した物と違う（node tools/page-icons.js で書き直す）');
  const html = read('src/renderer/app.html');
  const at = html.indexOf(T.COPY_START);
  const end = html.indexOf(T.COPY_END);
  assert.ok(at > 0 && end > at, 'app.html に pageIconPaths の写しの区切りが無い');
  assert.strictEqual(html.slice(at, end + T.COPY_END.length), T.renderCopy(built), 'app.html の pageIconPaths の写しが元の絵から作り直した物と違う');
  const P = require('../src/pageIconPaths.js');
  assert.strictEqual(P.v, 2);
  assert.deepStrictEqual(Object.keys(P.icons), ICON_LIST.map((x) => x.id), '表の絵が名前の表と合わない');
  for (const x of ICON_LIST) {
    const rel = T.fileOf(x);
    assert.strictEqual(P.icons[x.id].sha, sha256(fs.readFileSync(path.join(ROOT, rel))), `${x.id}: sha が元のファイル（${rel}）と違う`);
    assert.strictEqual(P.icons[x.id].src, x.src, `${x.id}: 出どころ`);
  }
  assert.ok(Object.isFrozen(P.icons) && Object.isFrozen(P.icons.mic) && Object.isFrozen(P.icons.mic.s), '表を凍らせていない');
  assert.strictEqual(Object.getPrototypeOf(P.icons), null, '表は持ち物の名前の無い入れ物');
});

test('IG-1: 表の形（id と名前は重ならない・よみはひらがなと「ー」・分類は ICON_CATS のどれか・元のファイルの置き場が合う・元の絵は重ならない・窓に出す数は 187・飾りの絵は窓の数に入らない）', () => {
  const { ICON_LIST, ICON_CATS } = require('../src/pageIcons.js');
  const T = require('../tools/page-icons.js');
  assert.deepStrictEqual(ICON_CATS.map((c) => c.label), ['書類と仕事', '人と会議', '予定と時間', 'グラフと分析', 'お金と買い物', '知らせと印', '道具と機器', '場所と移動', '自然と暮らし', '矢印と操作']);
  const ids = ICON_LIST.map((x) => x.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'id が重なる');
  const pick = ICON_LIST.filter((x) => !x.ui);
  assert.strictEqual(pick.length, 187);
  assert.strictEqual(new Set(pick.map((x) => x.n)).size, pick.length, '名前が重なる');
  const keys = new Set(ICON_CATS.map((c) => c.key));
  for (const x of pick) {
    assert.match(x.id, /^[a-z0-9_]{1,40}$/, x.id);
    assert.match(x.y, /^[ぁ-ゖー]+$/, `${x.id}: よみ`);
    assert.ok(x.n && keys.has(x.cat), `${x.id}: 分類`);
    assert.strictEqual(x.en, x.id.replace(/_/g, ' '));
  }
  assert.deepStrictEqual(ICON_LIST.filter((x) => x.ui).map((x) => x.id), ['settings', 'delete', 'library_books'], '飾りだけの絵');
  assert.ok(ICON_LIST.every((x) => x.src === 'lucide'), '出どころは Lucide の1つ');
  assert.strictEqual(new Set(ICON_LIST.map((x) => x.file)).size, ids.length, '同じ絵を2つの名前で使った');
  // 元のファイルの置き場: 表の絵とちょうど同じ。前の素材集の絵は残っていない
  const dir = path.join(ROOT, 'assets', 'page-icons');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['SOURCES.txt', 'lucide']);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'lucide')).sort(), ICON_LIST.map((x) => path.basename(T.fileOf(x))).sort());
  // 並びは分類の順
  assert.deepStrictEqual(pick.map((x) => x.cat), [...pick].sort((a, b) => [...keys].indexOf(a.cat) - [...keys].indexOf(b.cat)).map((x) => x.cat));
});

test('IC-A: 今の名前と Lucide の名前の対応は、持ち主が承認した計画の対応表（2026-12-26-icon-color-map.txt）と同じ', () => {
  const { ICON_LIST } = require('../src/pageIcons.js');
  const map = read('docs/plans/2026-12-26-icon-color-map.txt').split('\n').map((x) => x.trim()).filter((x) => /^[a-z0-9_]+\s+[a-z0-9-]+$/.test(x)).map((x) => x.split(/\s+/));
  assert.strictEqual(map.length, 190);
  assert.deepStrictEqual(Object.fromEntries(ICON_LIST.map((x) => [x.id, x.file])), Object.fromEntries(map));
});

test('IG-1: 名前の表は、持ち主が承認した計画の付録の表（分類・名前・日本語の名前・よみ）と行の順まで同じ（IQ13「この文で作る（おすすめ）」）', () => {
  const { ICON_LIST, ICON_CATS } = require('../src/pageIcons.js');
  const plan = read('docs/plans/2026-11-13-170.md');
  const at = plan.indexOf('## 付録: 選びの窓に入れるアイコンの表');
  assert.ok(at > 0, '計画に付録の表が無い');
  const rows = [...plan.slice(at).matchAll(/^\| (\S+) \| (デジタル庁|Material Symbols) \| `([a-z0-9_]+)` \| (\S+) \| (\S+) \|$/gm)].map((m) => [m[1], m[3], m[4], m[5]]);
  assert.strictEqual(rows.length, 187);
  const label = new Map(ICON_CATS.map((c) => [c.key, c.label]));
  assert.deepStrictEqual(ICON_LIST.filter((x) => !x.ui).map((x) => [label.get(x.cat), x.id, x.n, x.y]), rows);
});

test('IG-1・F184: 出典（配る物の src/licenses/page-icons.txt に、Lucide の場所と版・加工の内容・ISC と MIT の全文と著作権の行・使う絵と Feather から来た絵の名前。SOURCES.txt に tgz の sha256。前の素材集の名前は残らない）', () => {
  const { ICON_LIST } = require('../src/pageIcons.js');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('src/**/*'), '出典の文が配る物に入らない');
  const txt = read('src/licenses/page-icons.txt');
  for (const s of [
    'ページのアイコンと画面の飾りの絵は、Lucide（https://lucide.dev 。ISC License。一部は Feather の MIT License）を元に、NaTsu が日本語の名前を付け、線の色と太さを画面に合わせて使っています。',
    'lucide-static 1.96.0', 'https://github.com/lucide-icons/lucide',
    'ISC License', 'Copyright (c) 2026 Lucide Icons and Contributors', 'Permission to use, copy, modify, and/or distribute this software for any', 'OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.',
    'The MIT License (MIT)', 'Copyright (c) 2013-present Cole Bemis', 'The above copyright notice and this permission notice shall be included in all', 'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
  ]) assert.ok(txt.includes(s), `出典の文に無い: ${s}`);
  assert.ok(!/デジタル庁|Material Symbols/.test(txt), '使っていない素材集の出典が残っている');
  const names = (mark) => { const at = txt.indexOf(`\n${mark}\n`); assert.ok(at >= 0, `${mark} の節が無い`); return txt.slice(at + mark.length + 2, txt.indexOf('\n\n', at + 2)).split(/[\s,]+/).filter(Boolean); };
  assert.deepStrictEqual(names('[Lucide]').sort(), ICON_LIST.map((x) => x.file).sort());
  // 使う絵のうち、Lucide の LICENSE が Feather から来たと書く 24（circle-alert と circle-question-mark は、LICENSE では古い名前 alert-circle・help-circle）
  assert.deepStrictEqual(names('[Feather から来た絵]'), ['calendar', 'chevron-down', 'chevron-left', 'chevron-right', 'chevron-up', 'circle-alert', 'circle-question-mark', 'clock', 'code', 'database', 'download', 'external-link', 'headphones', 'info', 'link', 'lock', 'monitor', 'music', 'percent', 'plus', 'search', 'smartphone', 'target', 'trash-2']);
  const sources = read('assets/page-icons/SOURCES.txt');
  for (const s of ['55faf332b704730797ac13af8158324f35ac6e700076f9850c537d342a21ee58', '8365302', 'https://registry.npmjs.org/lucide-static/-/lucide-static-1.96.0.tgz']) assert.ok(sources.includes(s), `SOURCES.txt に無い: ${s}`);
});

// ---------------------------------------------------------------- IG-2
test('IG-2・F179: isIconId・isPageIconValue の表（ic:mic は真。形の悪い名前・表に無い名前・持ち物の名前・41 字・向きの制御の字・飾りだけの絵・別の頭は偽。辞書の絵文字は今どおり真）', () => {
  const P = require('../src/pageIcons.js');
  for (const v of ['ic:mic', 'ic:certification_with_seal', 'ic:search', 'ic:lightbulb']) {
    assert.strictEqual(P.isIconId(v), true, v);
    assert.strictEqual(P.isPageIconValue(v), true, v);
  }
  for (const v of ['ic:', 'ic:MIC', 'ic:mic ', ' ic:mic', 'ic:mic\n', 'ic:__proto__', 'ic:constructor', 'ic:hasOwnProperty', 'ic:toString', `ic:${'a'.repeat(41)}`, 'ic:‮mic', 'ic:mi‮c',
    'ic:notaname', 'dg:mic', 'ms:mic', 'mic', 'IC:mic', '', null, undefined, 5, ['ic:mic'], { toString: () => 'ic:mic' }]) {
    assert.strictEqual(P.isIconId(v), false, String(JSON.stringify(v)));
    assert.strictEqual(P.isPageIconValue(v), false, String(JSON.stringify(v)));
  }
  // 画面の飾りだけの絵（ui）は表にあるが、ページのアイコンにできない
  for (const v of ['ic:settings', 'ic:delete', 'ic:library_books']) {
    assert.strictEqual(P.isIconId(v), true, v);
    assert.strictEqual(P.isPageIconValue(v), false, `${v}: 飾りの絵がページのアイコンに通る`);
  }
  // 今の絵文字（辞書の絵文字ちょうど1つ）は今どおり通る
  const D = require('../src/emojiDict.js');
  for (const e of ['🚀', '🎙️', '📄', '🗃️', D.EMOJI[0].e, D.EMOJI.at(-1).e]) assert.strictEqual(P.isPageIconValue(e), true, e);
  for (const e of ['🦕', '📄📄', '👍🏻', 'a']) assert.strictEqual(P.isPageIconValue(e), false, e);
});

test('IG-2・F180: pageIconOf の表（議事録はマイク・白紙は書類・データベースは表・行のページは書類。選んだ ic: と絵文字はそのまま・表に無い ic: と形の悪い値は既定で、値は書き替えない）', () => {
  const P = require('../src/pageIcons.js');
  assert.deepStrictEqual({ ...P.DEFAULT_ICON }, { meeting: 'ic:mic', blank: 'ic:certification_with_seal', database: 'ic:table_chart' });
  assert.ok(Object.isFrozen(P.DEFAULT_ICON));
  for (const v of Object.values(P.DEFAULT_ICON)) assert.strictEqual(P.isPageIconValue(v), true, `${v}: 既定が表に無い`);
  const cases = [
    [{}, 'ic:mic'], [{ kind: undefined }, 'ic:mic'], [{ kind: 'blank' }, 'ic:certification_with_seal'], [{ kind: 'database' }, 'ic:table_chart'],
    [{ kind: 'row', db: 'pdb1' }, 'ic:certification_with_seal'], [{ kind: 'row', db: 'pdb1', icon: '🚀' }, 'ic:certification_with_seal'],
    [{ icon: 'ic:star' }, 'ic:star'], [{ kind: 'blank', icon: 'ic:star' }, 'ic:star'], [{ kind: 'database', icon: 'ic:mic' }, 'ic:mic'], [{ kind: 'blank', icon: '🚀' }, '🚀'], [{ icon: '🎙️' }, '🎙️'],
    [{ icon: 'ic:notaname' }, 'ic:mic'], [{ kind: 'blank', icon: 'ic:notaname' }, 'ic:certification_with_seal'], [{ kind: 'database', icon: 'ic:__proto__' }, 'ic:table_chart'],
    [{ kind: 'blank', icon: 'ic:settings' }, 'ic:certification_with_seal'], [{ kind: 'blank', icon: 'x' }, 'ic:certification_with_seal'], [{ icon: '' }, 'ic:mic'], [{ icon: 5 }, 'ic:mic'],
    [null, 'ic:mic'], [undefined, 'ic:mic'],
  ];
  for (const [e, want] of cases) {
    const before = JSON.stringify(e);
    assert.strictEqual(P.pageIconOf(e), want, before);
    assert.strictEqual(JSON.stringify(e), before, '値を書き替えた');
  }
});

test('IG-2: findIcons の表（よみ・カタカナ・漢字・半角カナで書類が先・英語の元の名前・前方一致が先・飾りだけの絵と絵文字は出ない・空の語は空・語を文法として読まない）', () => {
  const P = require('../src/pageIcons.js');
  for (const q of ['しょるい', 'ショルイ', '書類', 'ｼｮﾙｲ', ' しょ るい ']) {
    const hits = P.findIcons(q);
    assert.strictEqual(hits[0], 'ic:certification_with_seal', q);
    assert.ok(hits.includes('ic:application'), `${q}: 中の一致（ちぇっくしたしょるい）が無い`);
    assert.ok(hits.indexOf('ic:certification_with_seal') < hits.indexOf('ic:application'), `${q}: 前方一致が先でない`);
  }
  assert.deepStrictEqual(P.findIcons('mic'), ['ic:mic']);
  assert.deepStrictEqual(P.findIcons('Mic'), ['ic:mic']);
  assert.deepStrictEqual(P.findIcons('まいく'), ['ic:mic']);
  assert.strictEqual(P.findIcons('table')[0], 'ic:table_chart', '英語の名前（_ は空白）');
  assert.ok(P.findIcons('table chart').includes('ic:table_chart'));
  for (const q of ['settings', 'library', 'delete']) assert.deepStrictEqual(P.findIcons(q).filter((v) => ['ic:settings', 'ic:library_books', 'ic:delete'].includes(v)), [], `${q}: 飾りの絵が出た`);
  assert.deepStrictEqual(P.findIcons('settings'), []);
  for (const q of ['', '   ', null, undefined]) assert.deepStrictEqual(P.findIcons(q), [], String(q));
  for (const q of ['.*', '(', '[a-z]', '\\', 'しょるい|まいく']) assert.doesNotThrow(() => P.findIcons(q), q);
  assert.deepStrictEqual(P.findIcons('.*'), []);
  for (const q of ['ろけっと', 'ほし', 'しょるい']) assert.ok(P.findIcons(q).every((v) => /^ic:[a-z0-9_]+$/.test(v)), `${q}: 絵文字が混じった`);
  // 名前（ボタンの aria-label と title）
  assert.strictEqual(P.iconNameOf('ic:mic'), 'マイク');
  assert.strictEqual(P.iconNameOf('ic:certification_with_seal'), '書類');
  assert.strictEqual(P.iconNameOf('🚀'), require('../src/emojiDict.js').EMOJI.find((x) => x.e === '🚀').n);
  for (const v of ['ic:notaname', 'x', '', null]) assert.strictEqual(P.iconNameOf(v), '', String(v));
});

test('IG-2・F183: 最近使ったもの（emojiRecent は色を外した ic: の値だけ。絵文字・形の悪い値・重なり・飾りだけの絵は落ちる・25 個目は落ちる）', () => {
  const W = require('../src/winstate.js');
  const D1 = [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  const raw = { v: 1, zoom: 1.25, emojiRecent: ['ic:mic', '📄', 'ic:mic', 'ic:notaname', 'ic:settings', 'ic:__proto__', '🎙️', 'x', 5, 'ic:star:red', 'ic:star', 'ic:mic:zz', 'ic:mic:blue'] };
  const r = W.normalize(raw, D1);
  assert.deepStrictEqual(r.state.emojiRecent, ['ic:mic', 'ic:star']);
  assert.deepStrictEqual(r.repaired, ['emojiRecent']);
  assert.strictEqual(r.state.zoom, 1.25, 'ほかの項目を落とした');
  const ok = W.normalize({ v: 1, emojiRecent: ['ic:mic', 'ic:star'] }, D1);
  assert.deepStrictEqual([ok.state.emojiRecent, ok.repaired], [['ic:mic', 'ic:star'], []]);
  const P = require('../src/pageIcons.js');
  const many = P.ICON_LIST.filter((x) => !x.ui).slice(0, 25).map((x) => `ic:${x.id}`);
  assert.deepStrictEqual(W.normalize({ v: 1, emojiRecent: many }, D1).state.emojiRecent, many.slice(0, 24));
  // 画面から来た値も同じ照らし
  assert.deepStrictEqual(W.applyUi(W.defaults(), { emojiRecent: ['ic:mic:teal', 'ic:bad', '🚀'] }).emojiRecent, ['ic:mic']);
});

test('IG-2（P4）: 画面の写し（app.html の pageIconView）は src/pageIcons.js と字も答えも同じ', () => {
  const P = require('../src/pageIcons.js');
  const D = require('../src/emojiDict.js');
  const HTML = read('src/renderer/app.html');
  const at = HTML.indexOf('  // ---- pageIcons の写し');
  const end = HTML.indexOf('  // ---- pageIcons の写しはここまで');
  assert.ok(at > 0 && end > at, 'app.html に pageIcons の写しが無い');
  const seg = HTML.slice(at, end);
  const SRC = read('src/pageIcons.js');
  const body = SRC.slice(SRC.indexOf('const ICON_CATS'), SRC.indexOf('\nmodule.exports')).replace(/\s+$/, '');
  assert.ok(seg.includes(body.split('\n').map((x) => (x ? `    ${x}` : x)).join('\n')), 'app.html の pageIcons の写しの字が src/pageIcons.js と違う');
  const v = new Function('emojiView', `${seg}\nreturn pageIconView;`)(D);   // eslint-disable-line no-new-func
  assert.deepStrictEqual(v.ICON_LIST.map((x) => [x.id, x.src, x.cat, x.n, x.y, x.en, Boolean(x.ui)]), P.ICON_LIST.map((x) => [x.id, x.src, x.cat, x.n, x.y, x.en, Boolean(x.ui)]));
  assert.deepStrictEqual({ ...v.DEFAULT_ICON }, { ...P.DEFAULT_ICON });
  for (const q of ['しょるい', 'ｼｮﾙｲ', 'mic', 'table chart', '']) assert.deepStrictEqual(v.findIcons(q), P.findIcons(q), q);
  for (const x of ['ic:mic', 'ic:settings', 'ic:__proto__', '🚀', 'x']) {
    assert.strictEqual(v.isIconId(x), P.isIconId(x), x);
    assert.strictEqual(v.isPageIconValue(x), P.isPageIconValue(x), x);
    assert.strictEqual(v.iconNameOf(x), P.iconNameOf(x), x);
  }
  for (const e of [{ icon: 'ic:star' }, { kind: 'blank' }, {}, { kind: 'database' }, { kind: 'row', db: 'p1' }, { icon: 'x', kind: 'blank' }]) assert.strictEqual(v.pageIconOf(e), P.pageIconOf(e));
});

// ---------------------------------------------------------------- SV-1
test('SV-1・F190: withViewRows の表（開いたデータベースの下だけにビューの行・段・キーの形 <db>/<view>・閉じていれば無い・インラインのデータベースも同じ・ページの行の並びと段は今と同じ）。画面の写しも同じ答え', () => {
  const PT = require('../src/pageTree');
  const AT = (d) => `2026-11-${d}T00:00:00.000Z`;
  // 最上位: 白紙のページ b1（子にインラインのデータベース d2 と白紙のページ k1）・データベース d1・議事録 m1
  const rows = [
    { id: 'm1', parentId: null, ord: 'i', createdAt: AT('10') },
    { id: 'd1', parentId: null, ord: 'i', createdAt: AT('11') },
    { id: 'b1', parentId: null, ord: 'i', createdAt: AT('12') },
    { id: 'd2', parentId: 'b1', ord: 'a', createdAt: AT('13') },
    { id: 'k1', parentId: 'b1', ord: 'b', createdAt: AT('14') },
  ];
  const VIEWS = { d1: [{ id: 'v1', name: '表', type: 'table' }, { id: 'v3', name: '一覧', type: 'list' }], d2: [{ id: 'v2', name: '進み', type: 'table' }] };
  const viewsOf = (id) => (Object.hasOwn(VIEWS, id) ? VIEWS[id] : null);
  const tree = PT.pageTree(rows);
  const base = (open) => PT.visibleRows(tree, open);
  const pick = (rs) => rs.map((r) => (r.view ? `${'  '.repeat(r.depth)}• ${r.key} ${r.name} ${r.type}` : `${'  '.repeat(r.depth)}${r.id}${r.hasKids ? (r.open ? ' ▾' : ' ▸') : ''}`));
  const cases = [
    [new Set(), ['b1 ▸', 'd1 ▸', 'm1']],
    [new Set(['d1']), ['b1 ▸', 'd1 ▾', '  • d1/v1 表 table', '  • d1/v3 一覧 list', 'm1']],
    [new Set(['b1']), ['b1 ▾', '  d2 ▸', '  k1', 'd1 ▸', 'm1']],
    [new Set(['b1', 'd2', 'd1']), ['b1 ▾', '  d2 ▾', '    • d2/v2 進み table', '  k1', 'd1 ▾', '  • d1/v1 表 table', '  • d1/v3 一覧 list', 'm1']],
    [new Set(['d2']), ['b1 ▸', 'd1 ▸', 'm1']],   // 閉じた親の下のデータベースは開いていても出ない
  ];
  for (const [open, want] of cases) {
    const got = PT.withViewRows(base(open), open, viewsOf);
    assert.deepStrictEqual(pick(got), want, [...open].join(','));
    // ページの行の並びと段は今と同じ（開け閉めの印だけがデータベースの行で変わる）
    assert.deepStrictEqual(got.filter((r) => !r.view).map((r) => [r.id, r.depth]), base(open).map((r) => [r.id, r.depth]));
    for (const r of got.filter((x) => x.view)) {
      assert.deepStrictEqual(Object.keys(r).sort(), ['db', 'depth', 'key', 'name', 'type', 'view', 'viewId']);
      assert.strictEqual(r.key, `${r.db}/${r.viewId}`);
    }
  }
  // ビューが無い（空・読めない）データベースは子の無い行のまま
  const none = PT.withViewRows(base(new Set(['d1'])), new Set(['d1']), (id) => (id === 'd1' ? [] : null));
  assert.deepStrictEqual(pick(none), ['b1 ▸', 'd1', 'm1']);
  assert.deepStrictEqual(PT.withViewRows([], new Set(), viewsOf), []);
  // 画面の写し（app.html の pageTreeView）も同じ答え
  const HTML = read('src/renderer/app.html');
  const seg = HTML.slice(HTML.indexOf('  // ---- pageTree の写し'), HTML.indexOf('  // ---- pageTree の写しはここまで'));
  const app = new Function(`${seg}\nreturn pageTreeView;`)();   // eslint-disable-line no-new-func
  for (const [open] of cases) assert.deepStrictEqual(app.withViewRows(app.visibleRows(app.pageTree(rows), open), open, viewsOf), PT.withViewRows(base(open), open, viewsOf));
});
