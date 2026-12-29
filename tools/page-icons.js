#!/usr/bin/env node
'use strict';
// ページのアイコンの絵の表を、元の SVG から1回だけ書く道具（0.17.0 IG-1。計画 docs/plans/2026-11-13-170.md の決めたこと 6・8）。
//
//   node tools/page-icons.js   … src/pageIcons.js の名前の表（ICON_LIST）にある絵だけを、assets/page-icons/ の元の SVG から読み、
//                                 src/pageIconPaths.js と、src/renderer/app.html の写し（COPY_START と COPY_END の間）を書く
//
// 読めるのは、Lucide（lucide-static）の決まった形だけ（計画 docs/plans/2026-12-26-icon-color.md の決めたこと 14）:
//   - 頭の許諾の注釈1つと、<svg>・<path>・<circle>・<rect>・<line>・<polyline>・<ellipse> だけ。属性も決まった物だけ
//   - <svg> の線の指定は決まった値だけ（24 の座標・塗りなし・線は currentColor・角は丸）。画面で同じ指定を付ける（太さは大きさで変える）
//   - 図形の fill="currentColor"（小さな丸の塗り）は表に残す（捨てると穴が開く）
//   - 数と path の d は、1字も変えない（丸めない）
// それ以外（script・use・image・style・href・on…・transform・知らない属性・文字）は、黙って飛ばすと絵や守りが変わるので投げる。
// 1つでも読めなければ、どのファイルも書かない（全部を先にメモリに作ってから書く）。npm の依存は使わない。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const VERSION = 2;
const SVG_NS = 'http://www.w3.org/2000/svg';
const COPY_START = '  // ---- pageIconPaths の写し';
const COPY_END = '  // ---- pageIconPaths の写しはここまで';

// 頭の許諾の注釈（この形の1つだけを読み飛ばす。許諾の文は src/licenses/page-icons.txt）
const NOTICE_RE = /^<!-- @license lucide-static v\d+\.\d+\.\d+ - ISC -->\s*/;
// <svg> の決まった値（class は絵の名前なので捨てる）
const SVG_FIXED = Object.freeze({ xmlns: SVG_NS, width: '24', height: '24', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
const NUM_RE = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
const POINTS_RE = /^-?[\d.]+(?:[ ,]+-?[\d.]+)+$/;
const D_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/;
// 図形ごとに読める属性（先の並びは、無ければ投げる。後の並びはあってもよい）
const SHAPES = Object.freeze({
  path: [['d'], []],
  circle: [['cx', 'cy', 'r'], []],
  ellipse: [['cx', 'cy', 'rx', 'ry'], []],
  rect: [['width', 'height'], ['x', 'y', 'rx', 'ry']],
  line: [['x1', 'y1', 'x2', 'y2'], []],
  polyline: [['points'], []],
});
const ATTRS = Object.fromEntries([
  ['svg', new Set(['class', ...Object.keys(SVG_FIXED)])],
  ...Object.entries(SHAPES).map(([t, [need, may]]) => [t, new Set([...need, ...may, 'fill'])]),
]);

// 元の絵のファイル（リポジトリの根からの相対）
function fileOf(entry) {
  if (entry.src !== 'lucide') throw new Error(`${entry.id}: 知らない出どころ（${entry.src}）`);
  if (!/^[a-z0-9-]{1,60}$/.test(entry.file || '')) throw new Error(`${entry.id}: 元の絵の名前を読めない（${entry.file}）`);
  return `assets/page-icons/lucide/${entry.file}.svg`;
}

function attrsOf(src, tag, where) {
  const out = {};
  const rest = src.replace(/([\w:-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => {
    if (!ATTRS[tag].has(k)) throw new Error(`${where}: <${tag}> の属性 ${k} は読めない`);
    if (Object.hasOwn(out, k)) throw new Error(`${where}: <${tag}> の属性 ${k} が2つ`);
    out[k] = v;
    return ' ';
  });
  if (rest.replace(/\/\s*$/, '').trim()) throw new Error(`${where}: <${tag}> の属性を読めない（${rest.trim()}）`);
  return out;
}

// 1つの SVG の文字を読み → [[図形, { 属性: 値 }], …]
function parseIconSvg(text, where = 'svg') {
  const src = String(text).replace(NOTICE_RE, '');
  if (/<[!?]/.test(src)) throw new Error(`${where}: 宣言や注釈は読めない`);
  const shapes = [];
  let state = 'before';   // before → in → after
  let last = 0;
  for (const m of src.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g)) {
    if (src.slice(last, m.index).trim()) throw new Error(`${where}: 要素の外に文字がある（${src.slice(last, m.index).trim().slice(0, 20)}）`);
    last = m.index + m[0].length;
    const [, close, tag, rawAttrs, self] = m;
    if (!Object.hasOwn(ATTRS, tag)) throw new Error(`${where}: <${tag}> は読めない`);
    if (tag === 'svg') {
      if (close) { if (state !== 'in') throw new Error(`${where}: </svg> の相手が無い`); state = 'after'; continue; }
      if (state !== 'before' || self) throw new Error(`${where}: <svg> が2つか、中が空`);
      const a = attrsOf(rawAttrs, tag, where);
      for (const [k, v] of Object.entries(SVG_FIXED)) if (a[k] !== v) throw new Error(`${where}: <svg> の ${k} が決まった値でない（${a[k]}）`);
      state = 'in';
      continue;
    }
    if (state !== 'in') throw new Error(`${where}: <${tag}> は <svg> の中にだけ置ける`);
    if (close || !self) throw new Error(`${where}: <${tag}> は閉じた形だけ`);
    const a = attrsOf(rawAttrs, tag, where);
    for (const k of SHAPES[tag][0]) if (!Object.hasOwn(a, k)) throw new Error(`${where}: <${tag}> に ${k} が無い`);
    for (const [k, v] of Object.entries(a)) {
      const ok = k === 'fill' ? v === 'currentColor' : k === 'd' ? D_RE.test(v) && v.trim() !== '' : k === 'points' ? POINTS_RE.test(v) : NUM_RE.test(v);
      if (!ok) throw new Error(`${where}: <${tag}> の ${k} を読めない（${v.slice(0, 20)}）`);
    }
    shapes.push([tag, a]);
  }
  if (src.slice(last).trim()) throw new Error(`${where}: 要素の外に文字がある`);
  if (state !== 'after') throw new Error(`${where}: <svg> が無いか、閉じていない`);
  if (!shapes.length) throw new Error(`${where}: 図形が無い`);
  return shapes;
}

// 名前の表（[{ id, src, file }]）の絵を元の SVG から読む → { v, icons: { <名前>: { src, s, sha } } }（純粋。readFile(rel) は Buffer か文字）
function buildPaths(list, readFile) {
  const icons = {};
  for (const entry of list) {
    const rel = fileOf(entry);
    const raw = readFile(rel);
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
    icons[entry.id] = { src: entry.src, s: parseIconSvg(buf.toString('utf8'), rel), sha: crypto.createHash('sha256').update(buf).digest('hex') };
  }
  return { v: VERSION, icons };
}

// 表の行（1つの絵が1行）。src/pageIconPaths.js と app.html の写しで同じ字
function tableLines(table) {
  return Object.entries(table.icons).map(([id, x]) => `${JSON.stringify(id)}: ${JSON.stringify(x)},`);
}

function renderModule(table) {
  return [
    "'use strict';",
    '// ページのアイコンの絵の表（0.17.0 IG-1）。tools/page-icons.js が assets/page-icons/ の元の SVG から書いた物で、手で直さない。',
    '// { v, icons: { <名前>: { src: 出どころ（lucide）, s: [[図形, { 属性 }]]（24 の座標の線の絵）, sha: 元のファイルの sha256 } } }',
    '// 出典と加工の内容は src/licenses/page-icons.txt。test/stage170.icons.lib.test.js が元の絵から作り直して1字も同じかを見る',
    'const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === \'object\') freeze(v); return Object.freeze(o); };',
    `module.exports = freeze({ v: ${table.v}, icons: Object.assign(Object.create(null), {`,
    ...tableLines(table).map((l) => `  ${l}`),
    '}) });',
    '',
  ].join('\n');
}

function renderCopy(table) {
  return [
    `${COPY_START}（0.17.0 IG-1。tools/page-icons.js が書く。手で直さない。src/pageIconPaths.js と同じ表。test/stage170.icons.lib.test.js が照らす）`,
    '  const pageIconPaths = (() => {',
    '    const freeze = (o) => { for (const v of Object.values(o)) if (v && typeof v === \'object\') freeze(v); return Object.freeze(o); };',
    `    return freeze({ v: ${table.v}, icons: Object.assign(Object.create(null), {`,
    ...tableLines(table).map((l) => `      ${l}`),
    '    }) });',
    '  })();',
    COPY_END,
  ].join('\n');
}

// 全部を作ってから書く（1つでも読めなければ何も書かない）
function writeAll(root = ROOT) {
  const { ICON_LIST } = require(path.join(root, 'src', 'pageIcons.js'));
  const table = buildPaths(ICON_LIST, (rel) => fs.readFileSync(path.join(root, rel)));
  const htmlFile = path.join(root, 'src', 'renderer', 'app.html');
  const html = fs.readFileSync(htmlFile, 'utf8');
  const at = html.indexOf(COPY_START);
  const end = html.indexOf(COPY_END, at);
  const count = (s) => html.split(s).length - 1;   // COPY_START は COPY_END の頭でもある
  if (at < 0 || end < 0 || count(COPY_END) !== 1 || count(COPY_START) !== 2) throw new Error('app.html に写しの区切りがちょうど1組無い');
  const nextHtml = html.slice(0, at) + renderCopy(table) + html.slice(end + COPY_END.length);
  const mod = renderModule(table);
  fs.writeFileSync(path.join(root, 'src', 'pageIconPaths.js'), mod);
  if (nextHtml !== html) fs.writeFileSync(htmlFile, nextHtml);
  return { icons: Object.keys(table.icons).length, shapes: Object.values(table.icons).reduce((n, x) => n + x.s.length, 0) };
}

module.exports = { VERSION, COPY_START, COPY_END, fileOf, parseIconSvg, buildPaths, renderModule, renderCopy, writeAll };

if (require.main === module) {
  const r = writeAll();
  process.stdout.write(`絵 ${r.icons}・図形 ${r.shapes} を書いた\n`);
}
