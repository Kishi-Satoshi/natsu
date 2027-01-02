'use strict';
// 要約の編集の純粋な部品（0.13.0 Task ED-1。計画 docs/plans/2026-10-24-130.md の第1部 E2〜E5・E11。何も読まない）。
// 型の表（BLOCK_TYPES。1か所）・書記素の境で分ける・行頭の記法・/ の絞り込みと「最近使ったもの」・Enter と Backspace の決まり・
// 番号・近道・［コピー］の Markdown・行だけの描き直しの計画。画面（app.html）は部品を読めないので、使う関数を写し、
// test/repo.test.js が字面で取り出して同じ表で照らす（0.10.0 の summaryLockView と同じ）。
// 0.14.0 EB-1 直し: 書記素の境（graphemeEnds・safeOffset）だけは src/grapheme.js を読む（richText と同じ1か所。循環して読まない）。
const { graphemeEnds, safeOffset } = require('./grapheme');
// 0.14.0 EB-4: ［コピー］の飾りは richText の richMarkdown（richText は grapheme だけを読むので、互いに読み合わない: R95）
const { richMarkdown } = require('./richText');

// 型の表（計画の「ブロックの型の表」と1行ずつ同じ。test/stage130.edit.lib.test.js が計画の表と照らす）。
// 0.18.0 XN-4（計画 docs/plans/2026-11-18-180.md の決めたこと 65・AQ14 (a)・AQ30 (a)）: 語からひらがなの読み（ひらがなと「ー」と数字だけの語）と「チェック」「メモ書き」を外し、
// 「リスト」を番号付きとトグルにも足した（実機の確かめ OC-17 と同じ形。名前と英語の語は今のまま）
// key は DB の type・id は / メニューと「最近使ったもの」の鍵・words は / で当たる語・md は行頭の記法・code は近道（Ctrl+Shift+ の ev.code）・
// kids は子を持てるか（0.13.1）・cite は出典のチップが付くか・since は版（now は前からある型）
const BLOCK_TYPES = Object.freeze([
  { id: 'text', key: 'paragraph', label: 'テキスト', words: ['text', 'plain'], md: [], code: 'Digit0', kids: true, cite: false, since: 'now' },
  { id: 'h1', key: 'heading', level: 1, label: '見出し1', words: ['見出し1', 'h1', '#'], md: ['# '], code: 'Digit1', kids: false, cite: false, since: '0.13.0' },
  { id: 'h2', key: 'heading', level: 2, label: '見出し2', words: ['h2', '##'], md: ['## '], code: 'Digit2', kids: false, cite: false, since: 'now' },
  { id: 'h3', key: 'heading', level: 3, label: '見出し3', words: ['h3', '###'], md: ['### '], code: 'Digit3', kids: false, cite: false, since: '0.13.0' },
  // 0.18.0 XN-3（計画 docs/plans/2026-11-18-180.md の決めたこと 63・AQ12 (a)）: 見出し4（近道は無い: Ctrl+Shift+4 は今どおり ToDo。KB にも見出し4の近道は無い）
  { id: 'h4', key: 'heading', level: 4, label: '見出し4', words: ['h4', '####'], md: ['#### '], kids: false, cite: false, since: '0.18.0' },
  { id: 'todo', key: 'todo', label: 'ToDo', words: ['todo'], md: ['[] '], code: 'Digit4', kids: true, cite: true, since: 'now' },
  { id: 'bullet', key: 'bullet', label: '箇条書き', words: ['bullet', 'リスト'], md: ['- ', '* ', '+ '], code: 'Digit5', kids: true, cite: true, since: 'now' },
  { id: 'numbered', key: 'numbered', label: '番号付き', words: ['number', 'numbered', 'リスト'], md: ['1. '], code: 'Digit6', kids: true, cite: false, since: '0.13.0' },
  { id: 'toggle', key: 'toggle', label: '折りたたみ', words: ['toggle', 'トグル', 'リスト'], md: ['> '], code: 'Digit7', kids: true, cite: false, since: '0.13.1' },
  { id: 'th', key: 'heading', toggle: true, label: 'たためる見出し1〜4', words: ['toggle heading', 'トグル見出し', '折りたたみ'], md: [], kids: true, cite: false, since: '0.13.1' },
  { id: 'quote', key: 'quote', label: '引用', words: ['quote'], md: ['" '], kids: true, cite: false, since: '0.13.0' },
  { id: 'divider', key: 'divider', label: '区切り線', words: ['divider', '---'], md: ['---'], kids: false, cite: false, since: '0.13.0' },
  { id: 'callout', key: 'callout', label: '囲み', words: ['callout', 'コールアウト'], md: [], kids: true, cite: false, since: '0.13.0' },
].map((r) => Object.freeze({ ...r, words: Object.freeze([...r.words]), md: Object.freeze([...r.md]) })));
// この版で使える行（0.13.1 から型の表の全部。計画 docs/plans/2026-10-27-131.md の「受け渡す名前と形」）
const VERSION_ROWS = Object.freeze([...BLOCK_TYPES]);
// / メニューと ⠿ の［変換 ▸］の項目（0.13.1 NR5: 型の表の1行 th（段を持たない）から、トグル見出し1〜3 の3つの項目 th1〜th3 を作る。型の表は 12 行のまま）
// 0.18.0 XN-3（決めたこと 63）: 見出し4の h4 を型の表に足し（13 行）、トグル見出し4 の th4 も作る
const MENU_ROWS = Object.freeze(VERSION_ROWS.flatMap((r) => (r.id !== 'th' ? [r]
  : [1, 2, 3, 4].map((level) => Object.freeze({ ...r, id: `th${level}`, level, label: `たためる見出し${level}`, words: Object.freeze([...r.words, `h${level}`]) })))));   // 0.18.0 XN-3（OC-15・CR137）: /h4 でトグル見出し4も
// / メニューの鍵（「最近使ったもの」に覚える鍵。0.13.1 で toggle・th1〜th3 を足した 14）
const MENU_KEYS = Object.freeze(MENU_ROWS.map((r) => r.id));
const TYPE_KEYS = Object.freeze([...new Set(VERSION_ROWS.map((r) => r.key))]);   // 画面の役の命令が通す型（DB の validate も同じ表）
const RECENT_MAX = 3;
// 0.15.0 PR-1（計画 docs/plans/2026-11-03-150.md の決めたこと 43）: 白紙のページの本文の子ページの行（{ id, type: 'subpage', text: '', page }）。
// 子を持てず、文を持たない。型の表（BLOCK_TYPES・TYPE_KEYS）には入れない（画面の書く命令は作れない・変えられない。作るのはページの命令だけ）
const SUBPAGE_ROW = Object.freeze({ id: 'subpage', key: 'subpage', label: 'ページ', words: Object.freeze([]), md: Object.freeze([]), kids: false, cite: false, since: '0.15.0' });
// 0.16.0 DL-1（計画 docs/plans/2026-11-04-160.md の決めたこと 40・R105）: リンクドビューの行（{ id, type: 'dbview', text: '', db, views }）。子ページの行と同じく
// 子を持てず、文を持たず、型の表に入れない（作るのは block.insertDbView だけ）
const DBVIEW_ROW = Object.freeze({ id: 'dbview', key: 'dbview', label: 'ほかの表の表示', words: Object.freeze([]), md: Object.freeze([]), kids: false, cite: false, since: '0.16.0' });
// 0.20.0 IM-1（計画 docs/plans/2026-12-02-200.md の決めたこと 1・AQ200-4）: メモの画像の行（{ id, type: 'image', text: '', media, w, h, width? }）。
// 子を持てず、文を持たず、型の表に入れない（要約と本文の block.* の命令は画像の行を作れない。作るのはメモの image.insert だけ）
const IMAGE_ROW = Object.freeze({ id: 'image', key: 'image', label: '画像', words: Object.freeze([]), md: Object.freeze([]), kids: false, cite: false, since: '0.20.0' });
const CALLOUT_ICON = '💡';   // EQ15 (a): コールアウトの絵文字は 💡 だけ

const rowById = (id) => MENU_ROWS.find((r) => r.id === id) || null;
const headingLevel = (b) => (b && (b.level === 1 || b.level === 2 || b.level === 3 || b.level === 4) ? b.level : 2);   // 段の無い古い見出しは段 2（0.18.0 XN-3: 段 4 も読む）

// ブロック → 型の表の行（知らない型はテキストの見た目・段の無い見出しは段 2）
function typeOf(block) {
  const b = block && typeof block === 'object' ? block : {};
  if (b.type === 'heading') return rowById(`${b.toggle === true ? 'th' : 'h'}${headingLevel(b)}`);   // 0.13.1: トグル見出しは th1〜th3
  if (b.type === 'subpage') return SUBPAGE_ROW;   // 0.15.0 PR-1: 子ページの行（子を持てない）
  if (b.type === 'dbview') return DBVIEW_ROW;   // 0.16.0 DL-1: リンクドビューの行（子を持てない）
  if (b.type === 'image') return IMAGE_ROW;   // 0.20.0 IM-1: メモの画像の行（子を持てない）
  const r = VERSION_ROWS.find((x) => x.key === b.type && x.key !== 'heading');
  return r || rowById('text');
}
// テキストでない型か（知らない型はテキストの見た目なので偽）
function isTyped(block) {
  return typeOf(block).id !== 'text';
}

// ---------------------------------------------------------------- 書記素の境で分ける（F40）
// 書記素の境の決まりは src/grapheme.js の1か所（0.14.0 EB-1 直し: richText も同じ部品を読む。blockEdit と richText が互いに読まない）
function splitText(text, at) {
  const s = String(text ?? '');
  const a = safeOffset(s, at);
  return [s.slice(0, a), s.slice(a)];
}
// rich（[{ t, m }]）を at で前と後に分ける（区切りの飾りを両方に残す）
function splitRich(rich, at) {
  const runs = Array.isArray(rich) ? rich : [];
  const a = [], b = [];
  let pos = 0;
  for (const run of runs) {
    const t = String(run && run.t != null ? run.t : '');
    const m = run && Array.isArray(run.m) ? run.m : undefined;
    const mk = (s) => (m ? { t: s, m: m.slice() } : { t: s });
    if (pos + t.length <= at) a.push(mk(t));
    else if (pos >= at) b.push(mk(t));
    else { a.push(mk(t.slice(0, at - pos))); b.push(mk(t.slice(at - pos))); }
    pos += t.length;
  }
  return [a.filter((r) => r.t !== ''), b.filter((r) => r.t !== '')];
}
// 2つの rich をつなぐ（つなぎ目の2つの飾りが同じなら1つの run にする）
function joinRich(a, b) {
  const out = [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].map((r) => ({ ...r }));
  const same = (x, y) => JSON.stringify(x.m || []) === JSON.stringify(y.m || []);
  const merged = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && same(last, r)) last.t += r.t;
    else merged.push(r);
  }
  return merged;
}

// ---------------------------------------------------------------- 行頭の記法（E3・EQ9〜EQ13。F43）
// 全角の記号と全角の空白（EQ9 (a)）。「ー」（長音）と「・」は入れない
const ZEN = Object.freeze({ '－': '-', '＊': '*', '＋': '+', '［': '[', '］': ']', '１': '1', '．': '.', '＃': '#', '”': '"', '“': '"', '＂': '"', '＞': '>', '　': ' ' });
const halfOf = (s) => [...String(s)].map((c) => ZEN[c] || c).join('');
// before（カーソルの前の文）が行頭の記法ちょうどなら { type, level?, strip }。full（行の全部の文）は区切り線の「空の行」を見る
function shortcutFor(before, { full } = {}) {
  const raw = String(before ?? '');
  if (!raw || raw.length > 5) return null;   // 0.18.0 XN-3: いちばん長い記法は「#### 」の5字
  const s = halfOf(raw);
  if (s === '---') return String(full ?? raw) === raw ? { type: 'divider', strip: raw.length } : null;   // EQ13: 空の行の3つ目の -
  for (const r of VERSION_ROWS) {
    if (r.md.includes(s) && s.endsWith(' ')) return r.key === 'heading' ? { type: 'heading', level: r.level, strip: raw.length } : { type: r.key, strip: raw.length };
  }
  return null;
}

// ---------------------------------------------------------------- / メニュー（E2・EQ7・EQ8。F52）
// before（カーソルの前の文）の最後の半角の / が行頭か空白の後なら開く。語は / の後ろ（空白を含めば閉じる）
function slashQuery(before) {
  const s = String(before ?? '');
  const i = s.lastIndexOf('/');
  if (i < 0) return { open: false, query: '' };
  if (i > 0 && !/\s/.test(s[i - 1])) return { open: false, query: '' };
  const query = s.slice(i + 1);
  if (/\s/.test(query)) return { open: false, query: '' };
  return { open: true, query };
}
const hits = (r, q) => {
  const f = q.toLowerCase();
  return [r.label, ...r.words].some((w) => w.toLowerCase().includes(f));
};
// / メニューの組と並び（D265）。「/」だけのときは組ごとの格子、語を打ったときも同じ並びの一覧。型の表の並び（⠿ の［変換 ▸］の並び）とは別の表。
// 入れる の組は型の表の外の項目で、出せるかは画面が決めて slashFilter の extra に渡す（行の場所で違う）
const SLASH_GROUPS = Object.freeze([
  ['insert', '入れる', ['image', 'page', 'db:inline', 'db:linked']],
  ['words', '文字', ['text', 'quote', 'callout', 'divider']],
  ['heads', '見出し', ['h1', 'h2', 'h3', 'h4']],
  ['lists', '一覧', ['bullet', 'numbered', 'todo', 'toggle']],
  ['folds', 'たためる見出し（押すと中が開く）', ['th1', 'th2', 'th3', 'th4']],
].map(([id, label, keys]) => Object.freeze({ id, label, keys: Object.freeze(keys) })));
// 項目の並び → [{ id, group }]（group は「/」だけのとき組の id・語を打ったときは ''）。当たりが無ければ空の並び（閉じるかは slashMiss が決める）
function slashFilter(query, extra = []) {
  const q = String(query ?? '');
  const rows = new Map([...MENU_ROWS, ...extra].map((r) => [r.id, r]));
  return SLASH_GROUPS.flatMap((g) => g.keys.filter((id) => rows.has(id) && (!q || hits(rows.get(id), q))).map((id) => ({ id, group: q ? '' : g.id })));
}
// 開いたときに選んでおく項目の番号（D265）: 画像、無ければテキスト。Enter だけで子のページやデータベースを作らない
function slashStart(items) {
  for (const id of ['image', 'text']) { const i = items.findIndex((x) => x.id === id && x.group); if (i >= 0) return i; }
  return 0;
}
// 格子の列の数（1列は「ほかの表を表示」が入る 134 以上・間 2・箱の左右の余白と枠 22。4列まで）
const SLASH_COL = 134;
function slashCols(width) { return Math.max(1, Math.min(4, Math.floor((width - 22 + 2) / (SLASH_COL + 2)))); }
// 矢印の行き先 → { sel, col }（col は ↑↓ で保つ列。組ごとに段を折り返す。欠けた段では最後の項目・端では反対の端へ）
function slashStep(items, cols, sel, key, keep) {
  const n = items.length;
  if (!n) return { sel: 0, col: null };
  if (key === 'ArrowLeft' || key === 'ArrowRight') return { sel: (sel + (key === 'ArrowRight' ? 1 : -1) + n) % n, col: null };
  const lines = [];
  items.forEach((it, i) => {
    const last = lines[lines.length - 1];
    if (!last || last.length >= cols || items[last[0]].group !== it.group) lines.push([i]); else last.push(i);
  });
  const at = lines.findIndex((l) => l.includes(sel));
  const col = Number.isInteger(keep) ? keep : lines[at].indexOf(sel);
  const line = lines[(at + (key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length];
  return { sel: line[Math.min(col, line.length - 1)], col };
}
// 0.18.0 XN-4（決めたこと 64・AQ13 (a)・AQ29 (a)・CR26）: 当たりの無い間に打った字の数 → { miss, close }。prev は前の { miss, query }（無ければ 0 と空）。
// 当たりがあれば 0。当たらなければ、前の語からの字の数の増減（コードポイント）を足す（当たらないままの Backspace で1つ減る・何字かを1回で確定すると
// その字の数を足す）。SLASH_CLOSE_AT（5）で閉じる（当たらない字が4つまでは開いたまま: OC-16）。変換中の字は呼び手が渡さない（確定してから数える）
const SLASH_CLOSE_AT = 5;
function slashMiss(prev, query, found) {
  if (found) return { miss: 0, close: false };
  const was = prev && Number.isSafeInteger(prev.miss) && prev.miss > 0 ? prev.miss : 0;
  const before = prev && typeof prev.query === 'string' ? [...prev.query].length : 0;
  const miss = Math.max(0, was + [...String(query ?? '')].length - before);
  return { miss, close: miss >= SLASH_CLOSE_AT };
}
// 覚え書きの値を照らす（D265 でメニューから「最近使ったもの」を外した。前の版に戻したときのため、winstate が値を残す）→ 鍵の表の文字だけ・重なり無し・3つまでの新しい配列（配列でなければ空）
function recentCheck(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const k of v) if (typeof k === 'string' && MENU_KEYS.includes(k) && !out.includes(k)) out.push(k);
  return out.slice(0, RECENT_MAX);
}

// ---------------------------------------------------------------- Enter と Backspace（EQ5 (a)・EQ6 (a)）
const LIST_KEYS = ['bullet', 'todo', 'numbered'];
// Enter で分けた後ろの行の型 → { type, level?, toggle? }。空のリストの Enter は 'revert'（テキストに戻す）。0.17.0 NX-1: トグルでない見出しの後はテキスト（X-16）。
// 0.13.1: 字下げされた空のリストは 'outdent'（EQ5 (a)。先に1段戻す）。トグルは open（見えている開け閉め）で決める（TQ3: 開いていれば
// 最初の子のテキスト、閉じていれば子の後ろの兄弟で同じ型。トグル見出しは同じ段のトグル見出し: 計画の Ruling NR25）
function nextTypeOnEnter(block, { empty = false, depth = 0, open = true } = {}) {
  const r = typeOf(block);
  if (LIST_KEYS.includes(r.key) && empty && depth > 0) return 'outdent';
  if (LIST_KEYS.includes(r.key)) return empty ? 'revert' : { type: r.key };
  if (r.toggle === true || r.key === 'toggle') {
    if (open) return { type: 'paragraph' };
    return r.key === 'toggle' ? { type: 'toggle' } : { type: 'heading', level: r.level, toggle: true };
  }
  return { type: 'paragraph' };   // 0.17.0 NX-1（決めたこと 78・計画の違いの行 X-16）: 見出し・引用・コールアウト・テキストの後はテキスト
}
// 行頭の Backspace（0.17.0 NX-2。決めたこと 80・計画の違いの行 X-17・X-18・X-31。画面の backRow は写しの backspaceAtStartView で同じ決まりを読む）
// → 'revert'（テキストに戻す）・'untoggle'（トグル見出しを同じ段のふつうの見出しに）・'merge'（上に見えている行につなぐ）・'outdent'（1段戻す）。
// depth は段・last は同じ親の中で後ろに兄弟が無いか・inCallout は親の行がコールアウトか
const BS_REVERT = ['bullet', 'todo', 'numbered', 'toggle', 'quote'];
const BS_JOIN = ['paragraph', 'heading', 'callout'];
function backspaceAtStart(block, { depth = 0, last = false, inCallout = false } = {}) {
  const r = typeOf(block);
  if (BS_REVERT.includes(r.key)) return 'revert';   // 段にかかわらず先にテキストに戻す
  if (r.key === 'heading' && r.toggle === true) return 'untoggle';   // 中の行は後ろに並ぶ（turnMovesKids）
  if (BS_JOIN.includes(r.key)) return depth > 0 && last && !inCallout ? 'outdent' : 'merge';   // 型は戻さない
  return 'revert';   // 区切り線・子ページの行・リンクドビュー（画面は backRow の前の決まりで扱う）
}

// ---------------------------------------------------------------- 番号（F50）
// 同じ親の続いた番号付きの行を数える → Map(id → '1.')。間に別の型が入れば 1 から
function numberLabels(blocks) {
  const out = new Map();
  let n = 0;
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (b && b.type === 'numbered') { n += 1; out.set(b.id, `${n}.`); } else n = 0;
  }
  return out;
}

// ---------------------------------------------------------------- 近道（E11・EQ12。F45）
const DIGIT_TURN = Object.freeze(Object.fromEntries(VERSION_ROWS.filter((r) => r.code).map((r) => [r.code, r.id])));
// 0.14.0 EB-4（決めたこと 18）: 文字の飾りの近道（Ctrl+B・I・U・E。Ctrl+Shift+S は取り消し線）。ev.code で見る（JIS・日本語入力のまま）
const MARK_KEYS = Object.freeze({ KeyB: 'b', KeyI: 'i', KeyU: 'u', KeyE: 'code' });
// キーの事象 → 近道の名前（'turn:<鍵>'・'duplicate'・'moveUp'・'moveDown'・'ctrlEnter'・'menu'・'openAll'。0.14.0 EB-4 から 'mark:<飾り>'・
// 'link'（Ctrl+K）・'colorAgain'（Ctrl+Shift+H。どちらも EB-5 の道具の帯で使う））か null。数字は ev.code で見る（JIS の Shift+数字）。
// 変換中は null。今の近道（Ctrl+P・Ctrl+Shift+P・Ctrl+Shift+L）と 0.14.0 に入る近道（Ctrl+W・Ctrl+Shift+N・Ctrl+Alt+V）は取らない
function keyAction(ev) {
  if (!ev || ev.isComposing || ev.keyCode === 229) return null;
  if (!ev.ctrlKey || ev.metaKey) return null;
  const code = String(ev.code || '');
  // 0.13.1 NR21: Alt つきは Ctrl+Alt+T（ページのトグルをまとめて開け閉め: EQ19 (a)）だけ。Ctrl+Alt+V（0.14.0 で何もしない）などは取らない
  if (ev.altKey) return !ev.shiftKey && code === 'KeyT' ? 'openAll' : null;
  if (ev.shiftKey) {
    if (Object.hasOwn(DIGIT_TURN, code)) return `turn:${DIGIT_TURN[code]}`;
    if (code === 'ArrowUp' || ev.key === 'ArrowUp') return 'moveUp';
    if (code === 'ArrowDown' || ev.key === 'ArrowDown') return 'moveDown';
    if (code === 'KeyS') return 'mark:s';
    if (code === 'KeyH') return 'colorAgain';
    return null;
  }
  if (Object.hasOwn(MARK_KEYS, code)) return `mark:${MARK_KEYS[code]}`;
  if (code === 'KeyK') return 'link';
  if (code === 'KeyD') return 'duplicate';
  if (code === 'Enter' || code === 'NumpadEnter' || ev.key === 'Enter') return 'ctrlEnter';
  if (code === 'Slash' || ev.key === '/') return 'menu';
  return null;
}

// ---------------------------------------------------------------- ［コピー］の Markdown（決めたこと 22）
// 今の4つの型（段の無い見出し・ToDo・箇条書き・テキスト）は 0.11.0 の［コピー］と1文字も同じ（見出しは前に空の行）。
// 0.13.1（決めたこと 22・NR20）: 子は段ごとに2つの空白で下げる（閉じたトグルの子も写す）。トグルは箇条書きと同じ「- 」、トグル見出しは見出しの段の #。番号は親ごと
// 2026-10-28 の点検 4（NR40）: 見出しは下げない（Markdown の見出しは下げられず、4つ以上の空白の行はコードの塊になる）。見出しの後の行は見出しの段から
// 数え直す（見出しの子は2つの空白・見出しの後の兄弟は下げない）。at.base は文書の順に見出しの段を運ぶ。見出しの無い所の下げ方は今のまま
// 0.14.0 EB-4（決めたこと 22・R13）: 飾りのある行（rich）は文の所だけを richMarkdown で写す（飾りの無い行は今と1文字も同じ）
function blocksMarkdown(blocks, depth = 0, at = { base: 0 }) {
  const list = Array.isArray(blocks) ? blocks.filter((b) => b && typeof b === 'object') : [];
  const nums = numberLabels(list);
  const line = (b, pad) => {
    const t = (Array.isArray(b.rich) && b.rich.length ? richMarkdown(b.rich) : String(b.text ?? '')).replace(/\n/g, `\n${pad}  `);
    if (b.type === 'heading') return `\n${'#'.repeat(headingLevel(b))} ${t}`;
    if (b.type === 'todo') return `- [${b.checked ? 'x' : ' '}] ${t}`;
    if (b.type === 'bullet') return `- ${t}`;
    if (b.type === 'numbered') return `${nums.get(b.id) || '1.'} ${t}`;
    if (b.type === 'quote') return `> ${t}`;
    if (b.type === 'divider') return '---';
    if (b.type === 'callout') return `> ${CALLOUT_ICON} ${t}`;
    if (b.type === 'toggle') return `- ${t}`;
    if (b.type === 'image') return `［画像 ${typeof at.image === 'function' ? at.image(b) : (at.pics = (at.pics || 0) + 1)}］`;   // D264: 番号は呼び手から（at.image。無ければ出た順）
    if (b.type === 'subpage') return `📄 ${typeof at.title === 'function' ? String(at.title(b.page) ?? '') : ''}`;   // 0.15.0 PR-1（決めたこと 57）: 題名は呼び手から（at.title）
    return t;
  };
  return list.map((b) => {
    at.base = b.type === 'heading' ? depth : Math.min(at.base, depth);
    const pad = b.type === 'heading' ? '' : '  '.repeat(depth - at.base);
    const own = pad ? line(b, pad).replace(/^(\n?)/, `$1${pad}`) : line(b, pad);
    const kids = Array.isArray(b.children) && b.children.length ? blocksMarkdown(b.children, depth + 1, at) : '';
    return kids ? `${own}\n${kids}` : own;
  }).join('\n');
}

// ---------------------------------------------------------------- 行だけの描き直し（E4。F47）
// 前の行の並びと新しい並び → 当てる操作の並び（{ op: 'remove', id }・{ op: 'add', id, at }・{ op: 'move', id, at }・{ op: 'update', id }）。同じなら []
function patchPlan(oldBlocks, newBlocks) {
  const olds = (Array.isArray(oldBlocks) ? oldBlocks : []).filter((b) => b && typeof b.id === 'string');
  const news = (Array.isArray(newBlocks) ? newBlocks : []).filter((b) => b && typeof b.id === 'string');
  const oldById = new Map(olds.map((b) => [b.id, b]));
  const newIds = new Set(news.map((b) => b.id));
  const ops = [];
  for (const b of olds) if (!newIds.has(b.id)) ops.push({ op: 'remove', id: b.id });
  // 残る行のうち、並びを保つ最も長い組（LIS）に入らない行だけを動かす
  const kept = news.filter((b) => oldById.has(b.id));
  const oldIdx = new Map(olds.map((b, i) => [b.id, i]));
  const seq = kept.map((b) => oldIdx.get(b.id));
  const stay = new Set(lisIndexes(seq).map((i) => kept[i].id));
  news.forEach((b, at) => {
    if (!oldById.has(b.id)) { ops.push({ op: 'add', id: b.id, at }); return; }
    if (!stay.has(b.id)) ops.push({ op: 'move', id: b.id, at });
    if (JSON.stringify(oldById.get(b.id)) !== JSON.stringify(b)) ops.push({ op: 'update', id: b.id });
  });
  return ops;
}
// 増えていく最も長い部分列の添字（seq の中の位置）
function lisIndexes(seq) {
  const tails = [], prev = new Array(seq.length).fill(-1), tailIdx = [];
  seq.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < v) lo = mid + 1; else hi = mid; }
    tails[lo] = v; tailIdx[lo] = i;
    prev[i] = lo > 0 ? tailIdx[lo - 1] : -1;
  });
  const out = [];
  for (let i = tailIdx[tails.length - 1]; i !== undefined && i >= 0; i = prev[i]) out.unshift(i);
  return out;
}

module.exports = {
  BLOCK_TYPES, VERSION_ROWS, MENU_ROWS, MENU_KEYS, TYPE_KEYS, RECENT_MAX, CALLOUT_ICON, SUBPAGE_ROW, DBVIEW_ROW, IMAGE_ROW,
  typeOf, isTyped, headingLevel, safeOffset, splitText, splitRich, joinRich,
  shortcutFor, slashQuery, SLASH_GROUPS, slashFilter, slashStart, slashCols, slashStep, SLASH_CLOSE_AT, slashMiss, recentCheck,
  nextTypeOnEnter, backspaceAtStart, numberLabels, keyAction, blocksMarkdown, patchPlan,
};
