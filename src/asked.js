/*
 * asked.js — 議事録に残す「聞くこと」のチェックと、AI 要約のいちばん下の「聞けなかった項目」
 * （計画 docs/plans/2026-12-25-type-asks.md の決めたこと 20〜24・2026-12-28-type-checks.md の決めたこと 6・7）。純粋（Electron も DB も読まない）
 */
'use strict';

const store = require('./store');
const { headText, isAnyHead } = require('./quality');
const { headingKey } = require('./memoTypes');
const { isSelectable } = require('./meetingType');

const LIMITS = Object.freeze({ groups: 10, items: 40, name: 40, ex: 200 });

/** 前後の空白を落とした1行の字。文字でない・長い・改行などがあれば null */
function line(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return [...s].length <= max && !/[\p{Cc}\u2028\u2029]/u.test(s) ? s : null;
}

/** ページの asked → 整えた { v: 1, type, items: [{ name, done }] } | null（形が違う・上限を越える）。type の無い物は前の版の商談 */
function cleanAsked(v) {
  if (!v || typeof v !== 'object' || v.v !== 1 || !Array.isArray(v.items) || !v.items.length || v.items.length > LIMITS.items || (v.type !== undefined && !isSelectable(v.type))) return null;
  const items = [];
  for (const i of v.items) {
    const name = i && typeof i === 'object' && typeof i.done === 'boolean' ? line(i.name, LIMITS.name) : null;
    if (!name || items.some((x) => x.name === name)) return null;
    items.push({ name, done: i.done });
  }
  return { v: 1, ...(v.type === undefined ? {} : { type: v.type }), items };
}

// ---------------------------------------------------------------- AI 要約のいちばん下の「聞けなかった項目」
const LIST_HEAD = '聞けなかった項目';
const ANSWER_HEAD = '聞けた項目の番号';
const NOTE_CHECKS_ONLY = '聞けなかった項目は、チェックだけで作りました。';
const isRow = (b) => Boolean(b) && typeof b === 'object';

/** チェックの付いていない項目の名前 */
const leftOf = (asked) => { const a = cleanAsked(asked); return a ? a.items.filter((i) => !i.done).map((i) => i.name) : []; };

/** チェックを付けた種類が、今の種類と違うか */
const isOther = (page) => { const a = cleanAsked(page.asked); return Boolean(a) && (a.type || 'sales') !== page.meetingType; };
/** 今の種類の議事録で、チェックの付いていない項目の名前 */
const leftFor = (page) => (isOther(page) ? [] : leftOf(page.asked));

const TO_THEM = ['sales', 'interview'];      // 相手に聞く会議。ほかは社内の話し合い
/** 要約を頼む文の終わりに足す文（left が空なら ''）。groups は今の項目（同じ名前の聞き方の例を添える） */
function askText(left, groups = [], type = 'sales') {
  if (!left.length) return '';
  const ex = new Map(groups.flatMap((g) => g.items.map((i) => [i.name, i.ex])));
  return `\n\n最後に、見出し ## ${ANSWER_HEAD} の節を1つ足してください。次の項目のうち、文字起こしの中で${TO_THEM.includes(type) ? '相手から答えを聞けている' : '話に出て、答えや結論が言われている'}ものの番号だけを、読点で並べて1行で書きます。`
    + `はっきりしないものは書きません。1つも聞けていなければ「なし」と書きます。番号のほかの言葉は書きません。この項目の一覧は、ほかの節に書き写しません。\n`
    + left.map((name, i) => `${i + 1}. ${name}${ex.get(name) ? `（聞き方の例: ${ex.get(name)}）` : ''}`).join('\n');
}

/** md から、見出しが names のどれかの節を外す → { md, sections（節ごとの行） } */
function cut(md, names) {
  const isOne = (l, of) => { const h = headText(l); return h !== null && of.some((n) => headingKey(n) === headingKey(h)); };
  const body = [];
  const sections = [];
  let cur = null;
  for (const l of String(md ?? '').split('\n')) {
    if (isOne(l, names)) { cur = []; sections.push(cur); continue; }
    if (cur && (isAnyHead(l) || isOne(l, [LIST_HEAD, ANSWER_HEAD]))) cur = null;   // 太字や ■ の見出しでも、隣の節を呑まない
    if (!cur) body.push(l);
    else if (l.trim()) cur.push(l.normalize('NFKC').trim());
  }
  return { md: body.join('\n'), sections };
}

const NUMS = /^[-・*]?\s*\d+(?:番)?(?:[\s,、・]+\d+(?:番)?)*[\s,、。.]*$/;   // 番号だけの行
/** AI の答えから番号の節を外して読む → { md, heard: 聞けた項目の名前 | null（読めない） } */
function readAnswer(answer, left) {
  const { md, sections } = cut(answer, [ANSWER_HEAD]);
  if (!sections.length) {
    // 見出しを落として番号だけを書いた答え: 要約の終わりに残る番号の行を捨てる
    const lines = md.split('\n');
    while (lines.length && (!lines[lines.length - 1].trim() || NUMS.test(lines[lines.length - 1].normalize('NFKC').trim()))) lines.pop();
    return { md: lines.join('\n'), heard: null };
  }
  if (sections.length > 1) return { md, heard: null };
  const rows = sections[0];
  if (rows.length === 1 && /^[-・*]?\s*「?なし」?[。.]?$/.test(rows[0])) return { md, heard: [] };
  // 番号だけの行は全部の番号、「1. 名前」の行は頭の番号だけ（名前の中の数を番号と読まない）
  const nums = rows.flatMap((r) => (NUMS.test(r) ? r.match(/\d+/g) : (r.match(/^[-・*]?\s*(\d+)\s*[.):、番]/) || []).slice(1))).map(Number);
  const heard = left.filter((_, i) => nums.includes(i + 1));
  return { md, heard: heard.length ? heard : null };
}

/** 要約の最後に足す行。見出しを消すと中の行も消える（トグル見出しの子）。印 asks は AI でも人でもない行（出典・手直しに数えない） */
function listBlocks(names) {
  if (!names.length) return [];
  const row = (text) => ({ id: store.newId('b'), type: 'bullet', text, cites: [], citeState: 'manual', mark: 'asks' });
  return [{ id: store.newId('b'), type: 'heading', level: 2, toggle: true, text: LIST_HEAD, cites: [], mark: 'asks', children: names.map(row) }];
}

/** 今の要約の中の一覧（人が直した所もそのまま。無ければ []）。字を直すと印が外れるので、見出しの名前と中の行の印でも見つける */
function listIn(blocks) {
  const at = blocks.findIndex((b) => isRow(b) && b.type === 'heading'
    && (b.mark === 'asks' || headingKey(b.text) === headingKey(LIST_HEAD) || (b.children || []).some((c) => isRow(c) && c.mark === 'asks')));
  if (at < 0) return [];
  // トグルをやめた見出しは、中の行が見出しの後ろに並ぶ
  const next = blocks[at].toggle === true ? at : blocks.findIndex((b, i) => i > at && isRow(b) && b.type === 'heading') - 1;
  return blocks.slice(at, next < at ? undefined : next + 1);
}

/** Claude が書き戻す文から、引き継ぐ一覧と同じ名前の節を外す（二重にしない） */
const dropList = (md, keep = []) => cut(md, [LIST_HEAD, ...keep.slice(0, 1).map((b) => b.text)]).md;

module.exports = { LIMITS, line, cleanAsked, LIST_HEAD, NOTE_CHECKS_ONLY, leftOf, leftFor, isOther, askText, readAnswer, listBlocks, listIn, dropList };
