/*
 * validate.js — 議事録の DB の命令の引数を照らす（第2a1回 ST4。純粋。第15回の MCP の道具と後の shared/api-schema.js でも使う）
 *
 * checkArgs(spec, args) は、命令の表の1行の args（spec）に照らして、引数の形・ID の形・長さ・件数・1つの頼みの大きさ・
 * attrs の決まった名前・rich の飾りとリンクを見る。spec は { 引数の名前: 型 }。型の名前の末尾に '?' があれば無くてよい。
 * 型は下の TYPES の名前か、(値) → 真偽 の関数。spec に無い引数は断る（知らない欄を黙って通さない）。
 * 通れば { ok: true, args }（ブロックは normalizeBlock で rich から text を作り直した写し）、だめなら { ok: false, field }。
 * field は引数の名前だけ（値やパスは入れない）。
 */
'use strict';
const mtype = require('../meetingType');
const { cleanAsked } = require('../asked');
const AT = require('../attendees');
const blockEdit = require('../blockEdit');
const RT = require('../richText');   // 0.14.0 EB-1: リンクの頭の表（R73）
const pageIcons = require('../pageIcons');   // 0.15.0 PL-2: ページのアイコンは辞書の絵文字だけ（決めたこと 35）。0.17.0 IG-2（決めたこと 12）: 表にある ic: の値も

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;      // 今の ID（p…・b…・s<n>・テストの p1）を全部通し、区切り・点・空白は通さない
const TX_RE = /^[A-Za-z0-9:_.-]{8,120}$/;
// 件数・1つの頼みの大きさ・文字の長さ。segments は計画の 500 から 5000 に変えた（区間の長さは最短 20 秒なので、500 では
// 2 時間 46 分より長い会議の締め・復旧が DB に入らない。大きさは 1MB の上限が別に押さえる）
const LIMITS = { blocks: 2000, segments: 5000, bytes: 1024 * 1024, text: 100000, title: 500,
  // 0.16.0 DS-3（計画 docs/plans/2026-11-04-160.md の決めたこと 7・52）: 1つのデータベースの行・列・ビュー・列とビューの設定（データベースのページの attrs）の大きさ・
  // 1回の貼り付けのセル。選択肢（200）・リレーションの行（100）・テキストのセル（10,000 字）は src/dbModel.js の MAX
  dbRows: 10000, dbCols: 100, dbViews: 20, dbAttrs: 256 * 1024, pasteCells: 2000,
  // 0.16.0 DL-1（決めたこと 40）: 1つの本文に置けるデータベースの表（インラインとリンクドビュー。速さのため）
  dbTables: 10,
  tpls: 20,   // 0.17.0 RT-1（決めたこと 66）: 1つのデータベースの行のテンプレート
  mdText: 60000,   // 0.18.0 CS-2: Claude が渡す Markdown の字の数
  oneLineTitle: 200 };   // 0.18.0 CT-2: Claude が付ける白紙のページの題名の字の数
const RESERVED_BLOCK = ['id', 'type', 'text', 'rich', 'children'];
const RESERVED_PAGE = ['id', 'title', 'blocks', 'createdAt', 'updatedAt', 'children', 'type', 'text', 'rich'];
const RESERVED_SEG = ['id', 'atMs', 'durationMs', 'text', 'failed'];
const RICH_MARKS = ['b', 'i', 'u', 's', 'code', 'color', 'bg', 'link'];   // 2b の飾り（2a1 では照らしだけ）
// 0.14.0 EB-1（R73）: リンクの頭は src/richText.js の linkOk と同じ表（http(s)://・mailto:・natsu://page/）。制御の文字と前後の空白は別の条件で断る
const LINK_RE = RT.LINK_HEAD_RE;
const COLOR_KINDS = ['color', 'bg'];   // 0.14.0 EB-2: 値が richText.COLORS の飾り
const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;   // ブロックの型・会議の種類の名前（知らない型も通す。2a2 で増える）
const TXS_MAX = 50;                         // 0.14.0 EB-2: 1回の edit.revert に渡す歩みの tx の数
// 0.18.0 CT-2: 1行の文字に入れない字（改行・制御の文字・行と段落の区切り・向きの制御の文字。src/nameFix.js の照らしと同じ字の並び）
const LINE_CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
// 0.18.0 点検 2（CR94）: 字の数（コードポイント。サロゲートの組は1字）
const cpCount = (v) => v.length - (v.match(/[\ud800-\udbff][\udc00-\udfff]/g) || []).length;
const SHORT = 500;                          // 担当・期限の文字・検索の語などの短い文字
// 0.13.0 ED-2（計画 docs/plans/2026-10-24-130.md の決めたこと 9。持ち主の試作の命令ごとの照らし）: 画面の書く命令（block.*）の型は決まった表
// （blockEdit.TYPE_KEYS）だけ。main の page.put・meeting.* は今の NAME_RE のまま（新しい版の型を古い版で壊さない）
const isBlockType = (v) => typeof v === 'string' && blockEdit.TYPE_KEYS.includes(v);

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isStr = (v, max) => typeof v === 'string' && v.length <= max;

function bad(why) { const e = new Error(why); e.code = 'bad-args'; return e; }

// [{t, m}] → 素の文字。m の1つは飾りの名前か [名前, 値]。知らない飾り・http(s)/mailto/natsu://page/ 以外のリンクは投げる
function richText(rich) {
  if (!Array.isArray(rich)) throw bad('rich');
  let out = '';
  for (const run of rich) {
    if (!isObj(run) || typeof run.t !== 'string') throw bad('rich');
    const marks = run.m === undefined ? [] : run.m;
    if (!Array.isArray(marks)) throw bad('rich');
    for (const mk of marks) {
      const name = Array.isArray(mk) ? mk[0] : mk;
      if (typeof name !== 'string' || !RICH_MARKS.includes(name)) throw bad('rich mark');
      if (name === 'link') {
        if (!Array.isArray(mk) || typeof mk[1] !== 'string' || mk[1].length > RT.LINK_MAX || !LINK_RE.test(mk[1])) throw bad('rich link');
        if (mk[1].trim() !== mk[1] || RT.LINK_CTRL_RE.test(mk[1])) throw bad('rich link');
      } else if (Array.isArray(mk) && (mk.length !== 2 || typeof mk[1] !== 'string' || mk[1].length > 64)) throw bad('rich mark');
      if (COLOR_KINDS.includes(name) && !(Array.isArray(mk) && RT.COLORS.includes(mk[1]))) throw bad('rich color');   // 0.14.0 EB-2: 色は決まった9色だけ
    }
    // 0.14.0 EB-2（BQ3・決めたこと 15）: 1つの区切りが持てる色は1つ（文字の色か背景の色のどちらか）。コードの中のリンクは開かないので同じ区切りに持てない
    const kinds = marks.map((mk) => (Array.isArray(mk) ? mk[0] : mk));
    if (kinds.filter((k) => COLOR_KINDS.includes(k)).length > 1) throw bad('rich color');
    if (kinds.includes('code') && kinds.includes('link')) throw bad('rich mark');
    out += run.t;
  }
  if (out.length > LIMITS.text) throw bad('rich');
  return out;
}

// rich があれば text を richText(rich) で作り直す（食い違ったまま保存しない）
function normalizeBlock(b) {
  if (!isObj(b)) return b;
  if (!Array.isArray(b.rich)) return { ...b };
  return { ...b, text: richText(b.rich) };
}

// attrs を明示した形（{ …, attrs: {…} }）で、決まった名前を attrs に入れようとしていないか
function attrsOk(v, reserved) {
  if (!Object.hasOwn(v, 'attrs')) return true;
  if (!isObj(v.attrs)) return false;
  return !Object.keys(v.attrs).some((k) => reserved.includes(k));
}

// ブロック1つ（children も数える）。count は { n } で、ブロックの件数を足していく。通れば作り直した写しを返し、だめなら投げる
function checkBlock(b, count) {
  if (!isObj(b)) throw bad('block');
  if (++count.n > LIMITS.blocks) throw bad('blocks');
  if (typeof b.id !== 'string' || !ID_RE.test(b.id)) throw bad('block.id');
  if (typeof b.type !== 'string' || !NAME_RE.test(b.type)) throw bad('block.type');
  if (b.text !== undefined && !isStr(b.text, LIMITS.text)) throw bad('block.text');
  if (b.rich !== undefined && b.rich !== null) richText(b.rich);
  if (!attrsOk(b, RESERVED_BLOCK)) throw bad('block.attrs');
  const out = normalizeBlock(b);
  if (b.children !== undefined) {
    if (!Array.isArray(b.children)) throw bad('block.children');
    out.children = b.children.map((c) => checkBlock(c, count));
  }
  return out;
}

function checkBlocks(list) {
  if (!Array.isArray(list)) throw bad('blocks');
  const count = { n: 0 };   // 件数の上限は checkBlock が数えて見る（children も入れて1か所で）
  return list.map((b) => checkBlock(b, count));
}

// ページ（page.put・meeting.finalize・meeting.recover）。id は無くてよい（会議の命令は pageId で渡す）
function checkPage(p) {
  if (!isObj(p)) throw bad('page');
  if (p.id !== undefined && (typeof p.id !== 'string' || !ID_RE.test(p.id))) throw bad('page.id');
  if (p.title !== undefined && !isStr(p.title, LIMITS.title)) throw bad('page.title');
  if (p.memo !== undefined && !isStr(p.memo, LIMITS.text)) throw bad('page.memo');
  for (const k of ['type', 'text', 'rich', 'children']) if (Object.hasOwn(p, k)) throw bad('page.' + k);
  if (!attrsOk(p, RESERVED_PAGE)) throw bad('page.attrs');
  const out = { ...p };
  if (p.blocks !== undefined) out.blocks = checkBlocks(p.blocks);
  // 「聞くこと」のチェック（計画 docs/plans/2026-12-25-type-asks.md の決めたこと 20）。形が違えばこの欄だけを捨てる（議事録の保存は止めない）
  if (p.asked !== undefined) { const a = cleanAsked(p.asked); if (a) out.asked = a; else delete out.asked; }
  // 出席者と、要約のときに付けた題名の控え（計画 docs/plans/2026-12-28-attendees.md）。形が違えばその欄だけを捨てる
  if (p.attendees !== undefined) { const a = AT.clean(p.attendees); if (a && !AT.isEmpty(a)) out.attendees = a; else delete out.attendees; }
  if (p.autoTitle !== undefined && !isStr(p.autoTitle, LIMITS.title)) delete out.autoTitle;
  return out;
}

function checkSeg(s) {
  if (!isObj(s)) throw bad('seg');
  if (typeof s.id !== 'string' || !ID_RE.test(s.id)) throw bad('seg.id');
  if (s.text !== undefined && !isStr(s.text, LIMITS.text)) throw bad('seg.text');
  for (const k of ['atMs', 'durationMs']) if (s[k] !== undefined && s[k] !== null && !Number.isFinite(s[k])) throw bad('seg.' + k);
  if (s.failed !== undefined && typeof s.failed !== 'boolean') throw bad('seg.failed');
  if (!attrsOk(s, RESERVED_SEG)) throw bad('seg.attrs');
  return { ...s };
}

function checkSegments(list) {
  if (!Array.isArray(list) || list.length > LIMITS.segments) throw bad('segments');
  return list.map(checkSeg);
}

// ブロックの直し（block.update の patch。今の store.updateBlock が見る欄だけ）
function checkPatch(p) {
  if (!isObj(p)) throw bad('patch');
  for (const k of Object.keys(p)) {
    if (k === 'text') { if (!isStr(p.text, LIMITS.text)) throw bad('patch.text'); }
    else if (k === 'checked') { if (typeof p.checked !== 'boolean') throw bad('patch.checked'); }
    else if (k === 'type') { if (!isBlockType(p.type)) throw bad('patch.type'); }
    else if (k === 'rich') { richText(p.rich); }
    // 0.16.0 DL-1（決めたこと 39・R113）: 子ページの行の［インラインにする］・［ページの行に変える］（ほかの欄とは一緒に送らない: 命令の中で見る）
    else if (k === 'inline') { if (typeof p.inline !== 'boolean') throw bad('patch.inline'); }
    else throw bad('patch');
  }
  return normalizeBlock(p);
}

// 0.14.0 EK-2（計画 docs/plans/2026-10-26-140.md の決めたこと 25・R66・R118）: 貼る行の並び（src/pasteConvert.js の行の形 { type, level?, checked?, rich, children? }）。
// 行の数は子孫も数えて 2,000 まで（LIMITS.blocks。頼みの全部の 1MB は checkArgs）。型は画面の型の表・段は見出しだけ（1〜3）・チェックは ToDo だけ・
// 区切り線は文を持たない・飾りとリンクは richText で照らす。ほかの欄（id・出典・担当など）は断る（新しい行の ID と人の行の印は DB が付ける）
const PASTE_KEYS = ['type', 'level', 'checked', 'rich', 'children'];
function checkPasteRow(b, count) {
  if (!isObj(b) || Object.keys(b).some((k) => !PASTE_KEYS.includes(k))) throw bad('paste');
  count.n += 1;
  if (count.n > LIMITS.blocks) throw bad('paste rows');
  if (!isBlockType(b.type)) throw bad('paste.type');
  if (b.level !== undefined && (b.type !== 'heading' || ![1, 2, 3, 4].includes(b.level))) throw bad('paste.level');   // 0.18.0 XN-3: 見出し4
  if (b.checked !== undefined && (b.type !== 'todo' || typeof b.checked !== 'boolean')) throw bad('paste.checked');
  if (richText(b.rich) !== '' && b.type === 'divider') throw bad('paste.divider');
  const out = { type: b.type, rich: structuredClone(b.rich) };
  if (b.level !== undefined) out.level = b.level;
  if (b.checked !== undefined) out.checked = b.checked;
  if (b.children !== undefined) {
    if (!Array.isArray(b.children)) throw bad('paste.children');
    out.children = b.children.map((c) => checkPasteRow(c, count));
  }
  return out;
}
function checkPasteBlocks(list) {
  if (!Array.isArray(list) || !list.length) throw bad('paste');
  const count = { n: 0 };   // 子孫も同じ数えに足す（R66）
  return list.map((b) => checkPasteRow(b, count));
}

// 発言の直し（segment.update の patch。text と、0.12.0 SP-3b の parts（PC の側の文の頭: 決めたこと 144））。
// parts は形だけを照らす（2〜200 個・{ ms, at } の 0 以上の整数・最初は 0・0・どちらも増える）。文と合うかは読む側（timeline.checkParts）が見る
const PARTS_MAX = 200;
function checkPartsShape(list) {
  if (!Array.isArray(list) || list.length < 2 || list.length > PARTS_MAX) return false;
  let prev = null;
  for (const x of list) {
    if (!isObj(x) || Object.keys(x).some((k) => k !== 'ms' && k !== 'at')) return false;
    if (!Number.isSafeInteger(x.ms) || !Number.isSafeInteger(x.at) || x.ms < 0 || x.at < 0) return false;
    if (prev ? (x.ms <= prev.ms || x.at <= prev.at) : (x.ms !== 0 || x.at !== 0)) return false;
    prev = x;
  }
  return true;
}
function checkSegPatch(p) {
  if (!isObj(p)) throw bad('patch');
  for (const k of Object.keys(p)) {
    if (k === 'text') { if (!isStr(p.text, LIMITS.text)) throw bad('patch'); }
    else if (k === 'parts') { if (!checkPartsShape(p.parts)) throw bad('patch'); }
    else throw bad('patch');
  }
  const out = { ...p };
  if (out.parts) out.parts = out.parts.map((x) => ({ ms: x.ms, at: x.at }));
  return out;
}

// 0.16.0 DS-3（決めたこと 7・10・52）: データベースの命令の引数の形。セルの値の照らし（列の種類ごと）は命令の中の dbModel.cellOf の1か所で、
// ここは JSON の形と大きさだけを見る（文字・数・真偽・null・文字の並び・日付の形の物）
const CELL_ARRAY_MAX = 200;
function cellShapeOk(v) {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.length <= LIMITS.text;
  if (Array.isArray(v)) return v.length <= CELL_ARRAY_MAX && v.every((x) => typeof x === 'string' && x.length <= SHORT);
  return isObj(v) && Object.keys(v).length <= 4 && Object.values(v).every((x) => typeof x === 'string' && x.length <= 10);
}
const COL_TYPES = ['text', 'number', 'select', 'multi', 'status', 'date', 'person', 'check', 'url', 'email', 'phone', 'rel', 'ctime', 'mtime', 'cby', 'mby', 'no'];
// 何行何列かの貼り付け（文字の並びの並び。セルは 2,000 まで: 決めたこと 52）
function checkGrid(v) {
  if (!Array.isArray(v) || !v.length || !v.every((r) => Array.isArray(r) && r.length > 0 && r.every((x) => typeof x === 'string' && x.length <= LIMITS.text))) throw bad('grid');
  if (v.reduce((n, r) => n + r.length, 0) > LIMITS.pasteCells) throw bad('grid cells');
  return v.map((r) => [...r]);
}

// 0.18.0 CT-3: Claude が名前で渡すセル
const CELLS_MAX = 50;
function cellByNameValue(v) {
  if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (typeof v === 'string' && v.length <= LIMITS.text) return v;
  if (Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string' && x.length <= SHORT)) return [...v];
  if (isObj(v) && Object.keys(v).length === 2 && typeof v.from === 'string' && typeof v.to === 'string' && v.from.length <= 10 && v.to.length <= 10) return { from: v.from, to: v.to };
  throw bad('cells value');
}
function checkCellsByName(v) {
  if (!isObj(v)) throw bad('cells');
  const keys = Object.keys(v);
  if (keys.length > CELLS_MAX) throw bad('cells');
  const out = {};
  for (const k of keys) {
    if (!k || k.length > 100 || LINE_CTRL_RE.test(k)) throw bad('cells name');
    out[k] = cellByNameValue(v[k]);
  }
  return out;
}

// 型の表: 値を照らして、保存してよい写しを返す（だめなら投げる）
const TYPES = Object.freeze(Object.assign(Object.create(null), {
  id: (v) => { if (typeof v !== 'string' || !ID_RE.test(v)) throw bad('id'); return v; },
  ids: (v) => { if (!Array.isArray(v) || v.length > LIMITS.blocks || !v.every((x) => typeof x === 'string' && ID_RE.test(x))) throw bad('ids'); return [...v]; },
  idOrEmpty: (v) => { if (v !== '' && (typeof v !== 'string' || !ID_RE.test(v))) throw bad('id'); return v; },
  text: (v) => { if (!isStr(v, LIMITS.text)) throw bad('text'); return v; },
  // 0.18.0 CS-2（計画 docs/plans/2026-11-18-180.md の「受け渡す名前と形」）: Claude が渡す Markdown（1〜60,000 字の文字）
  // 0.18.0 CS-3: 名前の直しの組（照らしは src/nameFix.js の checkPairs の1か所。memoDoc と同じく読むのは使う時: memoDoc が validate を読むため）
  namePairs: (v) => require('../nameFix').checkPairs(v),
  // 点検 2（CR94）: 字の数はコードポイントで数える（道具の inputSchema の maxLength と同じ数え方。𠮷 は1字）
  mdText: (v) => { if (typeof v !== 'string' || v.length < 1 || cpCount(v) > LIMITS.mdText) throw bad('mdText'); return v; },
  title: (v) => { if (!isStr(v, LIMITS.title)) throw bad('title'); return v; },
  // 0.18.0 CT-2（決めたこと 30・F243）: Claude が付ける白紙のページの題名（1行・1〜200 字（コードポイント）・空白だけ・改行・制御の文字・行と段落の区切り・
  // 向きの制御の文字は断る: サイドバーとタブを崩させない）
  // 0.18.0 CT-3（決めたこと 35・36）: Claude が名前で渡すセル（{ 列の名前: 値 | null }・50 個まで・列の名前は 100 字まで）。値の形は
  // 文字・数・真偽・null・文字の並び（200 まで）・{ from, to }（日付の範囲）だけ。列と値の照らしは src/mcp/dbQuery.js の cellsFromNames（命令が当てる）
  cellsByName: checkCellsByName,
  oneLineTitle: (v) => { if (typeof v !== 'string' || !v.trim() || [...v].length > LIMITS.oneLineTitle || LINE_CTRL_RE.test(v)) throw bad('title'); return v; },
  short: (v) => { if (!isStr(v, SHORT)) throw bad('short'); return v; },
  // 0.22.3 セルのコメント（計画 docs/plans/2026-12-17-cellcopy.md の C6・C7）: 本文は 1〜2,000 字（空白だけは空と同じに断る）
  cmtText: (v) => { if (typeof v !== 'string' || !v.trim() || v.length > 2000) throw bad('text'); return v; },
  name: (v) => { if (typeof v !== 'string' || !NAME_RE.test(v)) throw bad('name'); return v; },
  // 0.11.0 M-4（持ち主の試作の命令ごとの照らし）: 会議の種類は選べる鍵（meetingType.SELECTABLE）と auto（自動に戻す）だけ
  meetingTypeArg: (v) => { if (v !== 'auto' && !mtype.isSelectable(v)) throw bad('meetingType'); return v; },
  // 点検 2（CR89）: Claude の要約の書き戻しの種類は選べる種類だけ（auto は受けない: 決めたこと 20「渡すか今のまま」）
  meetingTypeSel: (v) => { if (!mtype.isSelectable(v)) throw bad('meetingType'); return v; },
  // 0.13.0 ED-2: ブロックの型（決まった表）・見出しの段（1〜3）・分ける位置（0 以上の整数。文の長さとサロゲートは命令の中で見る）・コールアウトの絵文字（EQ15 (a): 💡 だけ）
  blockType: (v) => { if (!isBlockType(v)) throw bad('type'); return v; },
  level: (v) => { if (v !== 1 && v !== 2 && v !== 3 && v !== 4) throw bad('level'); return v; },   // 0.18.0 XN-3（決めたこと 63）: 見出し4
  offset: (v) => { if (!Number.isSafeInteger(v) || v < 0 || v > LIMITS.text) throw bad('offset'); return v; },
  icon: (v) => { if (v !== blockEdit.CALLOUT_ICON) throw bad('icon'); return v; },
  // 0.13.1（決めたこと 4）: 字下げの向き（in・out だけ）
  dir: (v) => { if (v !== 'in' && v !== 'out') throw bad('dir'); return v; },
  int: (v) => { if (!Number.isSafeInteger(v)) throw bad('int'); return v; },
  num: (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw bad('num'); return v; },
  bool: (v) => { if (typeof v !== 'boolean') throw bad('bool'); return v; },
  block: (v) => checkBlock(v, { n: 0 }),
  blocks: checkBlocks,
  page: checkPage,
  seg: checkSeg,
  segments: checkSegments,
  patch: checkPatch,
  segPatch: checkSegPatch,
  object: (v) => { if (!isObj(v)) throw bad('object'); return v; },
  // 0.14.0 EB-2（決めたこと 2・14・16・21）: 戻す歩みの tx の並び（1〜50 個・重なりなし）・画面の今の飾り（block.split・block.merge）・行の色（'' は外す）
  txs: (v) => {
    if (!Array.isArray(v) || v.length < 1 || v.length > TXS_MAX || !v.every((x) => typeof x === 'string' && TX_RE.test(x)) || new Set(v).size !== v.length) throw bad('steps');
    return [...v];
  },
  richArg: (v) => { richText(v); return structuredClone(v); },
  // 0.18.0 XE-1（計画 docs/plans/2026-11-18-180.md の決めたこと 57）: 行の文と飾りの印（edit.textStep の from・to）。{ text, rich（飾りの無い行は null）}。
  // rich があれば素の文字が text と同じ（飾りの照らしは richText）。整えた写し（飾りの無い rich は null）を返す
  textSnap: (v) => {
    if (!isObj(v) || Object.keys(v).some((k) => k !== 'text' && k !== 'rich') || !isStr(v.text, LIMITS.text)) throw bad('snap');
    if (v.rich === undefined || v.rich === null) return { text: v.text, rich: null };
    if (richText(v.rich) !== v.text) throw bad('snap');
    return { text: v.text, rich: RT.normalizeRich(structuredClone(v.rich)) };
  },
  pasteBlocks: checkPasteBlocks,   // 0.14.0 EK-2: block.paste の貼る行
  blockColor: (v) => { if (v !== '' && !(typeof v === 'string' && RT.COLORS.includes(v.replace(/_bg$/, '')))) throw bad('color'); return v; },
  // 0.14.0 MB-2（計画 docs/plans/2026-10-26-140.md の決めたこと 59・R69・R151）: メモの行の並び（page.setMemoDoc）。照らしは src/memoDoc.js の validateMemoDoc
  // （2,000 行・1MB・memoPlain の 10 万字・型と飾りの照らし・出典と印の欄は断る）で、整えた写しを保存する。memoDoc.js がこの部品を読むので、ここでは呼ぶときに読む
  memoDoc: (v) => require('../memoDoc').validateMemoDoc(v),
  // 0.20.0 IM-1（計画 docs/plans/2026-12-02-200.md の決めたこと 1）: メモの画像の行の名前と縦横（決まりは memoDoc の1か所）
  mediaName: (v) => { if (!require('../memoDoc').isMediaName(v)) throw bad('media'); return v; },
  mediaDim: (v) => { if (!Number.isSafeInteger(v) || v < 1 || v > require('../memoDoc').MEDIA_DIM_MAX) throw bad('dim'); return v; },
  // 0.20.0 IM-4（決めたこと 10）: 使っているかを見る画像の名前の並び（重ならない・LIMITS.blocks まで）
  mediaNames: (v) => { if (!Array.isArray(v) || v.length > LIMITS.blocks || !v.every((x) => require('../memoDoc').isMediaName(x)) || new Set(v).size !== v.length) throw bad('names'); return [...v]; },
  // 0.15.0 PL-2（計画 docs/plans/2026-11-03-150.md の決めたこと 35・39・F119）: ページのアイコン（辞書の絵文字1つか、外す ''）と見た目（決まった形に整えた写し。外れれば投げる）
  pageIcon: (v) => { if (v !== '' && !pageIcons.isPageIconValue(v)) throw bad('icon'); return v; },
  // 0.16.0 DS-3: データベースの命令（セル・セルの組・列の種類・ビューの形・見せ方・選択肢・セルの場所・貼り付け）
  cellArg: (v) => { if (!cellShapeOk(v)) throw bad('cell'); return structuredClone(v); },
  cellsArg: (v) => {
    if (!isObj(v) || Object.keys(v).length > LIMITS.dbCols || !Object.entries(v).every(([k, x]) => ID_RE.test(k) && cellShapeOk(x))) throw bad('cells');
    return structuredClone(v);
  },
  attendees: (v) => { const a = AT.clean(v); if (!a) throw bad('attendees'); return a; },
  peopleList: (v) => { if (!AT.listOk(v)) throw bad('people'); return [...v]; },
  colType: (v) => { if (!COL_TYPES.includes(v)) throw bad('colType'); return v; },
  dbPreset: (v) => { if (v !== 'passwords') throw bad('preset'); return v; },   // 空のページの［パスワード管理］
  layout: (v) => { if (v !== 'table' && v !== 'list') throw bad('layout'); return v; },
  viewPatch: (v) => { if (!isObj(v) || Object.hasOwn(v, 'id')) throw bad('viewPatch'); return structuredClone(v); },
  optsArg: (v) => { if (!Array.isArray(v) || !v.every(isObj)) throw bad('opts'); return structuredClone(v); },
  groupsArg: (v) => { if (!isObj(v)) throw bad('groups'); return structuredClone(v); },
  cellRef: (v) => {
    if (!isObj(v) || Object.keys(v).length !== 2 || typeof v.row !== 'string' || !ID_RE.test(v.row) || typeof v.col !== 'string' || !ID_RE.test(v.col)) throw bad('at');
    return { row: v.row, col: v.col };
  },
  pasteGrid: checkGrid,
}));

function checkArgs(spec, args) {
  if (!isObj(spec) || !isObj(args)) return { ok: false, field: '' };
  let size;
  try { size = Buffer.byteLength(JSON.stringify(args), 'utf8'); } catch (_) { return { ok: false, field: '' }; }
  if (size > LIMITS.bytes) return { ok: false, field: '' };
  for (const k of Object.keys(args)) if (!Object.hasOwn(spec, k)) return { ok: false, field: k };
  const out = {};
  for (const [k, t] of Object.entries(spec)) {
    const optional = typeof t === 'string' && t.endsWith('?');
    const name = optional ? t.slice(0, -1) : t;
    if (!Object.hasOwn(args, k) || args[k] === undefined) {
      if (optional) continue;
      return { ok: false, field: k };
    }
    try {
      if (typeof name === 'function') {
        if (!name(args[k])) return { ok: false, field: k };
        out[k] = args[k];
      } else {
        if (!Object.hasOwn(TYPES, name)) return { ok: false, field: k };   // spec の書き誤りも通さない
        out[k] = TYPES[name](args[k]);
      }
    } catch (_) {
      return { ok: false, field: k };
    }
  }
  return { ok: true, args: out };
}

module.exports = {
  ID_RE, TX_RE, LIMITS, RESERVED_BLOCK, RESERVED_PAGE, RESERVED_SEG, RICH_MARKS, LINE_CTRL_RE, cpCount,
  checkArgs, richText, normalizeBlock,
};
