/*
 * winstate.js — 画面の覚え書き（window-state.json）の照らし（第1b回 N6）
 *
 * 窓の大きさと位置・最大化・拡大の倍率・サイドバーの幅と畳み・開いているタブを
 * 起動をまたいで覚える。ここは「読んだ値が使えるか」を決める純粋な関数だけを持ち、
 * Electron は読まない（main が screen・BrowserWindow の値を渡す）。
 * 読み書きは main が第1a回の部品（J.loadJsonFile・J.makeBatchWriter）で行う。
 *
 * 守ること（設計書 N6・Review Focus F1・F2・F4・F7）:
 *   - 置き場所は %LOCALAPPDATA%\natsu（Roaming の userData に置かない）
 *   - 大きさは整数で 820×560 以上・MAX_EDGE 以下。外れたら既定の大きさと位置なし（真ん中）
 *   - 位置は、今つながっている画面のどれかの作業領域に 120×40 以上重なるときだけ戻す
 *     （2つ目の画面を外した・解像度を変えた後に、見えない所へ出さない）
 *   - 覚えるのは getNormalBounds（最小化中の -32000 や、最大化中の大きさを残さない）
 *   - 拡大は決まった段の上だけ（200% で止まる）。JIS の Ctrl+；（＋の刻印のキー）も拡大
 *   - タブは形の正しい鍵だけ。録音中のページ（live）は覚えない。無いページは外す
 *   - 0.15.0 PH-1（計画 docs/plans/2026-11-03-150.md の決めたこと 19）: サイドバーの木の開いている行（tree.open）は、ページの ID の形の
 *     ものだけを重なり無しで 500 まで（無いページは main の ui:get が落とす）
 *   - 0.15.0 PL-1（決めたこと 37・F119）: アイコンの選びの最近使ったもの（emojiRecent）は、辞書（src/emojiDict.js）の絵文字だけを
 *     重なり無しで新しい順に 24 まで
 *   - 0.9.0 U-1（SP3・D24）: 設定はタブでなくポップアップで開くので、前の版が覚えた settings は黙って落とす
 *     （無いページとして数えない。数えると main が「無いページのタブを N 個外した」と事実と違う記録を書く）
 *   - 0.15.1 ND-1（D114・決めたこと 5・F152）: 音声入力を無くしたので、前の版が覚えた dictation のタブも同じく黙って落とす
 *     （開いていたタブが音声入力だけなら、起動はタブ無し。知らせは出さない）
 *
 * 壊れた項目だけを既定に戻し、ほかの項目は残す。v が 1 でなくても読めるものは読む
 * （後の版の覚え書きを古い版で開いても落ちない）。
 */
'use strict';

const path = require('path');
const blockEdit = require('./blockEdit');   // 0.13.0 ED-5（EQ8 (b)）: / メニューの「最近使ったもの」の照らし（recentCheck）
const pageIcons = require('./pageIcons');   // 0.15.0 PL-1: 最近使ったアイコンの照らし。0.17.0 IG-2（決めたこと 15）: 絵文字と ic: の値（isPageIconValue）
const sideSection = require('./sideSection');   // 0.15.1 PS-1: サイドバーのセクションの畳み・並べ替え・表示の数の照らし（normSections）

const DEFAULT_SIZE = { width: 1120, height: 780 };
const MIN_SIZE = { width: 820, height: 560 };
const MAX_EDGE = 16384;
const VISIBLE_MIN = { width: 120, height: 40 };
const ZOOM_STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const SIDEBAR = { min: 200, max: 480, width: 260 };
const MAX_TABS = 20;

// 0.16.0 DX-1（決めたこと 45）: データベースの行のページのタブ（行の ID は r＋36 進）も覚える
const TAB_PAGE_RE = /^page:[pr][a-z0-9]{1,40}$/;
// 0.15.1 ND-1（D114・計画 docs/plans/2026-11-04-151.md の決めたこと 5）: 音声入力のタブを無くした。
// 0.15.1 PS-1（D125・決めたこと 32）: ページでない決まったタブはライブラリ（'library'）だけ（起動し直しても戻す）
const TAB_FIXED = ['library'];
// 読むときに黙って落とす前の版のタブ（数えない）: 0.8.0 までの設定のタブ（0.9.0 U-1）と、0.15.0 までの音声入力のタブ（0.15.1 ND-1）
const TAB_RETIRED = Object.freeze(['settings', 'dictation']);
// 0.15.0 PH-1（決めたこと 19）: サイドバーの木で開いている行の ID（ページの ID の形。タブの鍵の page: の後ろと同じ形）と、覚える数の上限
const TREE_ID_RE = /^p[a-z0-9]{1,40}$/;
const TREE_MAX = 500;
// 0.15.0 PL-1（決めたこと 37）: アイコンの選びの最近使ったもの（新しい順）の数の上限
const EMOJI_RECENT_MAX = 24;

function isObj(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function statePath(env, userData) {
  const local = env && typeof env.LOCALAPPDATA === 'string' ? env.LOCALAPPDATA : '';
  if (local && path.isAbsolute(local)) {
    return { file: path.join(local, 'natsu', 'window-state.json'), local: true };
  }
  return { file: path.join(String(userData || ''), 'window-state.json'), local: false };
}

function defaults() {
  return {
    v: 1,
    bounds: { width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height },
    maximized: false,
    zoom: 1,
    sidebar: { width: SIDEBAR.width, collapsed: false },
    tabs: { open: [], active: '' },
    slashRecent: [],   // 0.13.0 ED-5（決めたこと 37〜40）: / メニューで選んだ鍵だけ（新しい順に3つまで。会議の題名・行の文・ID は持たない）
    tree: { open: [], own: true },   // 0.15.0 PH-1（決めたこと 19）: サイドバーの木で開いている行のページの ID（題名は持たない）
    emojiRecent: [],   // 0.15.0 PL-1（決めたこと 37）: アイコンの選びで最近使った絵文字（辞書の絵文字だけ・新しい順に 24 まで）
    // 0.15.1 PS-1（D124・決めたこと 24・PQ5）: サイドバーのセクションの畳み・並べ替え・表示の数（その PC の見た目。後の版のセクションも残す）
    sections: { private: { ...sideSection.SECTION_DEFAULT } },
  };
}

function shapeOk(v) {
  return isObj(v);
}

function sizeOk(n, min) {
  return Number.isInteger(n) && n >= min && n <= MAX_EDGE;
}

function onScreen(bounds, displays) {
  if (!isObj(bounds)) return false;
  const { x, y, width, height } = bounds;
  if (![x, y, width, height].every(Number.isFinite)) return false;
  if (!Array.isArray(displays)) return false;
  for (const d of displays) {
    const wa = d && d.workArea;
    if (!wa || ![wa.x, wa.y, wa.width, wa.height].every(Number.isFinite)) continue;
    const w = Math.min(x + width, wa.x + wa.width) - Math.max(x, wa.x);
    const h = Math.min(y + height, wa.y + wa.height) - Math.max(y, wa.y);
    if (w >= VISIBLE_MIN.width && h >= VISIBLE_MIN.height) return true;
  }
  return false;
}

// 大きさと位置。位置が無い（x・y のどちらも無い）ものは大きさだけ残す（真ん中に出す）
function normBounds(b, displays) {
  if (!isObj(b)) return null;
  if (!sizeOk(b.width, MIN_SIZE.width) || !sizeOk(b.height, MIN_SIZE.height)) return null;
  if (b.x === undefined && b.y === undefined) return { width: b.width, height: b.height };
  if (!Number.isInteger(b.x) || !Number.isInteger(b.y)) return null;
  const out = { x: b.x, y: b.y, width: b.width, height: b.height };
  return onScreen(out, displays) ? out : null;
}

function clampWidth(n) {
  return Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Math.round(n)));
}

function normSidebar(s) {
  const d = defaults().sidebar;
  if (!isObj(s)) return d;
  return {
    width: Number.isFinite(s.width) ? clampWidth(s.width) : d.width,
    collapsed: typeof s.collapsed === 'boolean' ? s.collapsed : d.collapsed,
  };
}

function tabKeyOk(k) {
  return typeof k === 'string' && (TAB_PAGE_RE.test(k) || TAB_FIXED.includes(k));
}

// 鍵の形・重なり・数で照らす。exists が渡れば、ページのタブはそのページが在るときだけ残す
function filterTabs(tabs, exists) {
  if (!isObj(tabs) || !Array.isArray(tabs.open)) return { tabs: { open: [], active: '' }, dropped: 0 };
  let open = [];
  let dropped = 0;
  for (const k of tabs.open) {
    if (TAB_RETIRED.includes(k)) continue;
    let keep = tabKeyOk(k) && !open.includes(k);
    if (keep && exists && k.startsWith('page:')) {
      try { keep = Boolean(exists(k.slice('page:'.length))); } catch (_) { keep = false; }
    }
    if (keep) open.push(k);
    else dropped += 1;
  }
  // 0.22.0 NT-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 5・T6）: 数が MAX_TABS を越えたら、古い（先の）方から捨てる。見ているタブは残す
  if (open.length > MAX_TABS) {
    const act = open.includes(tabs.active) ? tabs.active : '';
    const others = open.filter((k) => k !== act);
    const kept = new Set(others.slice(others.length - (MAX_TABS - (act ? 1 : 0))));
    if (act) kept.add(act);
    const next = open.filter((k) => kept.has(k));
    dropped += open.length - next.length;
    open = next;
  }
  const active = open.includes(tabs.active) ? tabs.active : (open.length ? open[open.length - 1] : '');
  return { tabs: { open, active }, dropped };
}

function keepTabs(tabs, exists) {
  return filterTabs(tabs, typeof exists === 'function' ? exists : () => false);
}

// 0.15.0 PH-1（決めたこと 19・F118）: 木の開け閉め。形の悪い ID・重なりは落とす（ほかの項目は残す）
// PH-3 直し（R28 (2)）: 並びは開いた順（後ろが新しい）なので、500 個を越えたら古い（先の）方を落として新しい 500 個を残す
// D262: own は「自分で開いた枝だけを覚えた」印（いつも付ける）。印の無い前の版の覚え書きは、読むとき（normalize）に空にする
function normTree(t) {
  if (!isObj(t) || !Array.isArray(t.open)) return { open: [], own: true };
  const open = [];
  const seen = new Set();
  for (const id of t.open) {
    if (typeof id !== 'string' || !TREE_ID_RE.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    open.push(id);
  }
  return { open: open.slice(-TREE_MAX), own: true };
}

// 0.15.0 PL-1（決めたこと 37・F119）: 最近使ったアイコン。辞書に無い値・重なりは落とし、新しい（先の）24 個を残す（ほかの項目は残す）
// 0.17.0 IG-2（決めたこと 15・F183）: 絵文字と ic: の値を混ぜたまま新しい順に残す（形の悪い値・表に無い名前・飾りだけの絵は1つずつ落とす）
// 計画 docs/plans/2026-12-26-icon-color.md の決めたこと 11: 窓に絵文字が無くなったので絵文字も落とし、色を外した絵の値で覚える（同じ絵が色違いで並ばない）
function normEmojiRecent(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const v of list) {
    const p = pageIcons.isPageIconValue(v) ? pageIcons.iconParts(v) : null;
    if (!p || out.includes(p.base)) continue;
    out.push(p.base);
  }
  return out.slice(0, EMOJI_RECENT_MAX);
}

function sameTree(a, raw) {
  return isObj(raw) && Array.isArray(raw.open) && raw.own === true && Object.keys(raw).length === 2
    && raw.open.length === a.open.length && raw.open.every((k, i) => k === a.open[i]);
}

function sameSidebar(a, raw) {
  return isObj(raw) && raw.width === a.width && raw.collapsed === a.collapsed;
}

function sameTabs(a, raw) {
  return isObj(raw) && Array.isArray(raw.open) && raw.active === a.active
    && raw.open.length === a.open.length && raw.open.every((k, i) => k === a.open[i]);
}

function normalize(raw, displays) {
  const state = defaults();
  const repaired = [];
  if (!shapeOk(raw)) return { state, repaired };

  if (raw.bounds !== undefined) {
    const b = normBounds(raw.bounds, displays);
    if (b) state.bounds = b;
    else repaired.push('bounds');
  }
  if (raw.zoom !== undefined) {
    if (typeof raw.zoom === 'number' && ZOOM_STEPS.includes(raw.zoom)) state.zoom = raw.zoom;
    else repaired.push('zoom');
  }
  if (raw.sidebar !== undefined) {
    state.sidebar = normSidebar(raw.sidebar);
    if (!sameSidebar(state.sidebar, raw.sidebar)) repaired.push('sidebar');
  }
  if (raw.tabs !== undefined) {
    const t = filterTabs(raw.tabs, null);
    state.tabs = t.tabs;
    if (!sameTabs(t.tabs, raw.tabs)) repaired.push('tabs');
  }
  if (raw.maximized !== undefined) {
    if (typeof raw.maximized === 'boolean') state.maximized = raw.maximized;
    else repaired.push('maximized');
  }
  if (raw.slashRecent !== undefined) {
    state.slashRecent = blockEdit.recentCheck(raw.slashRecent);
    if (JSON.stringify(state.slashRecent) !== JSON.stringify(raw.slashRecent)) repaired.push('slashRecent');
  }
  if (raw.tree !== undefined) {
    state.tree = normTree(isObj(raw.tree) && raw.tree.own === true ? raw.tree : null);
    if (!sameTree(state.tree, raw.tree)) repaired.push('tree');
  }
  if (raw.emojiRecent !== undefined) {
    state.emojiRecent = normEmojiRecent(raw.emojiRecent);
    if (JSON.stringify(state.emojiRecent) !== JSON.stringify(raw.emojiRecent)) repaired.push('emojiRecent');
  }
  if (raw.sections !== undefined) {   // 0.15.1 PS-1（決めたこと 24・F158）: 項目ごとに照らす（壊れた項目だけ既定に戻し、ほかは残す）
    const n = sideSection.normSections(raw.sections);
    state.sections = n.sections;
    if (n.repaired) repaired.push('sections');
  }
  return { state, repaired };
}

function boundsOf(win) {
  const b = win && typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : null;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
}

function zoomDir(input) {
  if (!input || input.type !== 'keyDown' || !input.control || input.alt || input.meta) return null;
  const key = input.key;
  const code = input.code;
  if (key === '=' || key === '+' || key === ';' || code === 'NumpadAdd') return 'in';
  if (key === '-' || code === 'NumpadSubtract') return 'out';
  if ((key === '0' && !input.shift) || code === 'Numpad0') return 'reset';   // 0.13.0 ED-7（決めたこと 27）: Ctrl+Shift+0 は要約の行の「テキスト」の近道（拡大を戻さない）
  return null;
}

function stepZoom(z, dir) {
  if (dir === 'reset') return 1;
  let i = ZOOM_STEPS.indexOf(z);
  if (i < 0) i = ZOOM_STEPS.indexOf(1);
  if (dir === 'in') i = Math.min(i + 1, ZOOM_STEPS.length - 1);
  else if (dir === 'out') i = Math.max(i - 1, 0);
  return ZOOM_STEPS[i];
}

function copyState(s) {
  return JSON.parse(JSON.stringify(s));
}

// 0.15.1 PS-1（F158）: ui:get が画面へ渡すセクション（写し。覚え書きに無い・壊れていれば既定）
function sectionsOf(state) {
  return copyState(sideSection.normSections(state && state.sections).sections);
}

function applyUi(state, patch) {
  const next = copyState(state);
  if (!isObj(patch)) return next;
  if (isObj(patch.sidebar)) {
    const cur = normSidebar(next.sidebar);
    if (Number.isFinite(patch.sidebar.width)) cur.width = clampWidth(patch.sidebar.width);
    if (typeof patch.sidebar.collapsed === 'boolean') cur.collapsed = patch.sidebar.collapsed;
    next.sidebar = cur;
  }
  if (isObj(patch.tabs) && Array.isArray(patch.tabs.open)) {
    next.tabs = filterTabs(patch.tabs, null).tabs;
  }
  if (patch.slashRecent !== undefined) next.slashRecent = blockEdit.recentCheck(patch.slashRecent);
  if (isObj(patch.tree) && Array.isArray(patch.tree.open)) next.tree = normTree(patch.tree);   // 0.15.0 PH-1: 画面から来た開け閉めも同じ照らし
  if (patch.emojiRecent !== undefined) next.emojiRecent = normEmojiRecent(patch.emojiRecent);   // 0.15.0 PL-1: 画面から来た最近使ったものも同じ照らし
  if (patch.sections !== undefined) next.sections = sideSection.normSections(patch.sections).sections;   // 0.15.1 PS-1: 画面から来たセクションも同じ照らし
  return next;
}

module.exports = {
  DEFAULT_SIZE, MIN_SIZE, MAX_EDGE, VISIBLE_MIN, ZOOM_STEPS, SIDEBAR, MAX_TABS, TREE_MAX, EMOJI_RECENT_MAX, TAB_RETIRED,
  statePath, defaults, shapeOk, normalize, onScreen, boundsOf,
  zoomDir, stepZoom, tabKeyOk, keepTabs, applyUi, sectionsOf,
};
