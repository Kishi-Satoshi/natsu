'use strict';
// 箇所の検索の純粋な部品（0.10.0 Task T-2a。D51。計画 docs/plans/2026-10-20-100.md の決めたこと 71・72・75・113・115）。DB を読まない（引数だけ）。
//  - 箇所の切り方: 文字起こしは failed でない発言を時刻の順に窓にする（400 字か 75 秒で閉じ、600 字を越えるときも閉じる。前の窓が
//    2つ以上の発言を持てば、その最後の発言から次の窓を始める: 境目の語を落とさない）。要約は見出しの節（600 字を越えればブロックの
//    切れ目で分ける）。メモは空の行で段落にし、長い段落は行で分け、短い段落は続けて 400 字まで1つにする。
//  - 点: 箇所ごとの BM25 の形（idf は見える会議だけの数で呼び手が決める: 決めたこと 71・73）。題名に当たった語はその会議の箇所に tf 1 を足す。
//  - 印: {会議}#t:s12-s18・#b:{ブロック}・#m:{段落}。文字起こしの印の2つの ID は番号の大小を見ない（決めたこと 113）。
const { searchFold } = require('../cite');
const { foldWithMap } = require('../pagerules');
const search = require('../db/search');
const F = require('./format');
const memoTypes = require('../memoTypes');
// 0.13.1: 要約の木を平らにして箇所にする
const BT = require('../blockTree');
// 0.20.0 IM-6: 画像の行を外したメモの字（memoSearchText）
const MD = require('../memoDoc');

const PASSAGE_MAX = 600;
const WINDOW_CHARS = 400;
const WINDOW_MS = 75000;
const MEMO_MERGE = 150;
const MAX_TERMS = 8;
const K1 = 1.2;
const B = 0.75;
const AVG_LEN = 400;
const MARK_MAX = 20;
const ANCHOR_RE = /^([A-Za-z0-9_-]{1,64})#(t:s\d{1,6}-s\d{1,6}|b:[A-Za-z0-9_-]{1,64}|m:\d{1,4})$/;

// 語に分ける（畳む前に空白・「、」・「,」・「，」で分け、畳んで空の語と重なる語を捨てる。8 語まで）→ [{ raw, term }]
function termsOf(query) {
  const out = [];
  const seen = new Set();
  for (const raw of String(query || '').split(/[\s\u3000、,，]+/)) {
    const term = searchFold(raw).replace(/[\u0000-\u001f\u007f]/g, '');
    if (!term || seen.has(term)) continue;
    seen.add(term);
    out.push({ raw, term });
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}
const splitTerms = (query) => termsOf(query).map((t) => t.term);
// 画面の検索と同じ決まり（3 文字以上は FTS5 の引用の形・1〜2 文字は LIKE）
const termPlan = (term) => search.plan(term);

const { sortSegs } = F;

const lenOf = (segs) => segs.reduce((n, s) => n + s.text.length, 0);
const spanOf = (segs) => {
  const a = segs[0], z = segs[segs.length - 1];
  if (!Number.isFinite(a.atMs) || !Number.isFinite(z.atMs)) return 0;
  return z.atMs + (Number.isFinite(z.durationMs) ? z.durationMs : 0) - a.atMs;
};
function windowOf(segs) {
  const a = segs[0], z = segs[segs.length - 1];
  return {
    kind: 't', from: a.id, to: z.id,
    atMs: Number.isFinite(a.atMs) ? a.atMs : null,
    endMs: Number.isFinite(z.atMs) ? z.atMs + (Number.isFinite(z.durationMs) ? z.durationMs : 0) : null,
    segs: segs.slice(), text: segs.map((s) => s.text).join('\n'),
  };
}

// 0.12.0 SP-4（決めたこと 138）: 窓はタイムラインの行で作る（parts のある区間は文ごとの行。ID は区間のまま）。src も parts も無い会議は今と同じ
function chunkSegments(segments) {
  const segs = F.timelineItems((segments || []).filter((s) => s && !s.failed && typeof s.text === 'string' && s.text));
  const out = [];
  let cur = [];
  let fresh = false;   // cur に、まだどの窓にも入っていない発言がある
  const close = () => {
    out.push(windowOf(cur));
    cur = cur.length >= 2 ? [cur[cur.length - 1]] : [];   // 1つ重ねる
    fresh = false;
  };
  for (const s of segs) {
    if (cur.length && lenOf(cur) + s.text.length > PASSAGE_MAX) {
      if (fresh) close();
      if (cur.length && lenOf(cur) + s.text.length > PASSAGE_MAX) cur = [];   // 重ねた発言と合わせても入らない
    }
    cur.push(s);
    fresh = true;
    if (lenOf(cur) >= WINDOW_CHARS || spanOf(cur) >= WINDOW_MS) close();
  }
  if (cur.length && fresh) out.push(windowOf(cur));
  return out;
}

// 要約の節（見出しから次の見出しまで。見出しの前のブロックは「（見出しなし）」）→ [{ kind: 'b', blockId, heading, blocks, lines, text }]
// 0.13.1（決めたこと 23・NR20）: 木を平らにして、子の行も下げずに同じ節に入れる（箇所は抜き出しの窓）。節を始めるのは最上位の見出しだけ
// （子の中の見出しは文の行として節に入る: 決めたこと 34 と同じ）
function chunkSummary(blocks) {
  const sections = [];
  let sec = null;
  for (const { b, depth } of BT.walk(blocks || [])) {
    if (b.type === 'heading' && depth === 0) { sec = { head: b, heading: F.safeLine(b.text) || '（見出しなし）', items: [] }; sections.push(sec); continue; }
    if (!sec) { sec = { head: null, heading: '（見出しなし）', items: [] }; sections.push(sec); }
    const line = b.type === 'heading' ? (F.safeLine(b.text).trim() ? `- ${F.safeLine(b.text)}` : null) : F.blockLine(b);
    if (line) sec.items.push({ b, line, raw: F.safeLine(b.text) });
  }
  const out = [];
  sections.forEach((s, sec) => {
    let part = null;
    const flush = () => { if (part && (part.lines.length || part.head)) out.push(part); part = null; };
    const start = (first) => ({ kind: 'b', sec, blockId: first.id, heading: s.heading, head: Boolean(s.head && first === s.head), blocks: [], lines: [], text: '' });
    part = start(s.head || (s.items[0] && s.items[0].b) || { id: '' });
    if (!s.head && !s.items.length) return;
    part.text = s.heading;
    for (const { b, line, raw } of s.items) {
      if (part.lines.length && part.text.length + 1 + line.length > PASSAGE_MAX) {
        flush();
        part = start(b);
        part.text = s.heading;
      }
      part.blocks.push(b);
      part.lines.push(line);
      part.text += `\n${raw}`;
    }
    flush();
  });
  return out.map(({ head, ...rest }) => rest);
}

// 0.11.0 T-6（決めたこと 41。持ち主の試作）: メモの型の見出しの行（「■ 見出し」。headingKey で型の表の名前と同じもの）→ 型の表の名前（違えば ''）
const MEMO_HEADS = new Map(memoTypes.VIEW_HEADS.type.map((n) => [memoTypes.headingKey(n), n]));
const memoHeadOf = (line) => {
  const t = String(line || '').normalize('NFKC').trim();
  return /^[*\s]*■/.test(t) ? MEMO_HEADS.get(memoTypes.headingKey(t)) || '' : '';
};
// メモの段落 → [{ kind: 'm', n, lines, text, heading? }]。型の見出しの行でも段落を区切り（見出しの段落どうしを続けない）、
// その見出しの下の段落に見出しの名前（型の表の名前だけ）を持たせる。型の見出しの無いメモは今のまま
// 0.20.0 IM-6（計画 docs/plans/2026-12-02-200.md の決めたこと 7・F296）: 箇所に分けるメモの字。画像の行があれば memoDoc から画像の行を外して作る
// （「［画像 n］」の印に当たらない。使う人が打った「［画像 1］」の字は当たる）。画像の行が無ければ今どおり memo（今までの議事録の箇所を1字も変えない: F295）
function memoTextOf(page) {
  const doc = page && page.memoDoc;
  if (Array.isArray(doc) && BT.flattenBlocks(doc).some((b) => b && b.type === 'image')) return MD.memoSearchText(doc);
  return String((page && page.memo) || '');
}
function chunkMemo(memo) {
  const paras = String(memo || '').split(/\r?\n[ \t\u3000]*\r?\n/).map((p) => p.split(/\r?\n/).filter((l) => l.trim())).filter((ls) => ls.length);
  const secs = [];
  let head = '';
  for (const ls of paras) {
    let cur = []; let curHead = head; let lead = false;
    for (const l of ls) {
      const h = memoHeadOf(l);
      if (h) { if (cur.length) secs.push({ ls: cur, head: curHead, lead }); cur = [l]; curHead = h; head = h; lead = true; continue; }
      cur.push(l);
    }
    if (cur.length) secs.push({ ls: cur, head: curHead, lead });
  }
  // 長い段落は行の切れ目で分ける
  const pieces = [];
  for (const sec of secs) {
    let cur = []; let lead = sec.lead;
    for (const l of sec.ls) {
      if (cur.length && cur.join('\n').length + 1 + l.length > PASSAGE_MAX) { pieces.push({ ls: cur, head: sec.head, lead }); cur = []; lead = false; }
      cur.push(l);
    }
    if (cur.length) pieces.push({ ls: cur, head: sec.head, lead });
  }
  // 短い段落は続けて 400 字まで1つにする（同じ見出しの下だけ。見出しの行から始まる段落は前に続けない）
  const merged = [];
  for (const p of pieces) {
    const last = merged[merged.length - 1];
    const text = p.ls.join('\n');
    if (last && !p.lead && last.head === p.head && last.text.length < MEMO_MERGE && last.text.length + 2 + text.length <= WINDOW_CHARS) {
      last.lines.push('', ...p.ls);
      last.text += `\n\n${text}`;
    } else merged.push({ lines: p.ls.slice(), text, head: p.head });
  }
  return merged.map((m, i) => ({ kind: 'm', n: i + 1, lines: m.lines, text: m.text, ...(m.head ? { heading: m.head } : {}) }));
}

const idfOf = (N, df) => Math.log(1 + (N - df + 0.5) / (df + 0.5));

// 畳んだ文の中の語の数（重ならない数え方）
function countIn(folded, term) {
  if (!term) return 0;
  let n = 0;
  for (let i = folded.indexOf(term); i >= 0; i = folded.indexOf(term, i + term.length)) n++;
  return n;
}

// 点を足した写し（当たりの無い箇所は落とす）。passages の1つは { pageId, pos, text, date, createdAt, … }
function scorePassages(passages, terms, { idf = {}, titleHits = new Map() } = {}) {
  const out = [];
  for (const p of passages) {
    const folded = searchFold(p.text);
    const len = folded.length;
    const titled = titleHits.get(p.pageId);
    let score = 0;
    const hits = {};
    for (const t of terms) {
      const c = countIn(folded, t);
      if (c) hits[t] = c;
      const tf = c + (titled && titled.has(t) ? 1 : 0);
      if (!tf) continue;
      const w = Number.isFinite(idf[t]) ? idf[t] : 1;
      score += w * (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (len / AVG_LEN)));
    }
    if (score > 0) out.push({ ...p, score, hits });
  }
  return out.sort(byRank);
}

// 並び: 点の大きい順、同じ点なら日付の新しい順・createdAt の新しい順・会議の ID・会議の中の位置
function byRank(a, b) {
  return (b.score - a.score)
    || String(b.date || '').localeCompare(String(a.date || ''))
    || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    || (a.pageId < b.pageId ? -1 : a.pageId > b.pageId ? 1 : 0)
    || ((a.pos || 0) - (b.pos || 0));
}

// 並べてから会議ごとの上限・offset・limit → { items, next, total }
function pick(list, { limit, offset = 0, perMeeting }) {
  const sorted = list.slice().sort(byRank);
  const per = new Map();
  const kept = [];
  for (const p of sorted) {
    const n = per.get(p.pageId) || 0;
    if (n >= perMeeting) continue;
    per.set(p.pageId, n + 1);
    kept.push(p);
  }
  const items = kept.slice(offset, offset + limit);
  const next = offset + limit < kept.length ? offset + limit : null;
  return { items, next, total: kept.length };
}

function anchorOf(pageId, p) {
  if (p.kind === 't') return `${pageId}#t:${p.from}-${p.to}`;
  if (p.kind === 'b') return `${pageId}#b:${p.blockId}`;
  return `${pageId}#m:${p.n}`;
}

function parseAnchor(s) {
  if (typeof s !== 'string') return null;
  const m = ANCHOR_RE.exec(s);
  if (!m) return null;
  const [kind, rest] = [m[2][0], m[2].slice(2)];
  if (kind === 't') {
    const [from, to] = rest.split('-');
    return { pageId: m[1], kind, from, to };
  }
  if (kind === 'b') return { pageId: m[1], kind, blockId: rest };
  return { pageId: m[1], kind, n: Number(rest) };
}

// 最初に当たった語の前後で max 文字に切った文（切った側に「…」）
function cutAround(text, term, max) {
  const s = String(text || '');
  if (s.length <= max) return s;
  const { folded, from, to } = foldWithMap(s);
  const at = term ? folded.indexOf(term) : -1;
  const hs = at >= 0 ? from[at] : 0;
  const he = at >= 0 ? to[at + term.length - 1] : 0;
  let start = Math.max(0, Math.min(hs - Math.floor((max - (he - hs)) / 2), s.length - max));
  if (start > 0 && s.codePointAt(start - 1) > 0xffff && start - 1 >= 0 && /[\udc00-\udfff]/.test(s[start])) start -= 1;
  let end = Math.min(s.length, start + max);
  if (end < s.length && /[\ud800-\udbff]/.test(s[end - 1])) end -= 1;
  return `${start > 0 ? '…' : ''}${s.slice(start, end)}${end < s.length ? '…' : ''}`;
}

// 当たった所を ⟦ ⟧ で囲む（畳んだ形で当て、元の文字の範囲を囲む。重なる語は長い方。MARK_MAX か所まで）。text は safeLine を通した後の文
function markHits(text, terms) {
  const s = String(text || '');
  const { folded, from, to } = foldWithMap(s);
  const spans = [];
  for (const t of [...terms].sort((a, b) => b.length - a.length)) {
    if (!t) continue;
    for (let i = folded.indexOf(t); i >= 0; i = folded.indexOf(t, i + t.length)) {
      const a = from[i], z = to[i + t.length - 1];
      if (spans.some((x) => a < x.z && z > x.a)) continue;
      spans.push({ a, z });
    }
  }
  spans.sort((x, y) => x.a - y.a);
  let out = '';
  let last = 0;
  for (const { a, z } of spans.slice(0, MARK_MAX)) {
    out += `${s.slice(last, a)}⟦${s.slice(a, z)}⟧`;
    last = z;
  }
  return out + s.slice(last);
}

// 箇所1つの答えの行（決めたこと 74。order は 1 からの順）。terms は termsOf の答え（表示は Claude が渡した語）。
// 本文の当たりは ⟦ ⟧ で囲む（決めたこと 115）。DB の文字は safeLine を通し、行の頭はいつも決まった印
function passageLines(p, order, terms) {
  const list = terms.map((t) => t.term);
  const time = F.timeOf(p.createdAt);
  const lines = [
    // 0.15.0 PH-7（決めたこと 34・F116）: 白紙のページは会議の種類の代わりに「白紙のページ」（p.blank は呼び手の印）
    `## ${order}｜${F.dateWithDay(p.date) || F.safeLine(String(p.date || ''))}${time ? `${time}ごろ` : ''}｜${p.blank ? F.titleLine({ title: p.title, kind: 'blank' }) : F.safeLine(p.title || '') || '(無題の議事録)'}｜${p.blank ? F.BLANK_LABEL : F.typeLabel(p.meetingType)}`,
    `- 場所: ${F.placeLink(p, p.pageId, anchorOf(p.pageId, p).split('#')[1])}`,
    `- 印: ${anchorOf(p.pageId, p)}`,
  ];
  const hit = terms.filter((t) => p.hits && p.hits[t.term]).map((t) => `${F.safeLine(t.raw)}（${p.hits[t.term]}）`);
  if (hit.length) lines.push(`- 当たった語: ${hit.join('・')}`);
  if (p.kind === 't') {
    const first = terms.find((t) => p.hits && p.hits[t.term]);
    for (const seg of p.segs) {
      let text = F.segmentText(seg);
      if (text.length > PASSAGE_MAX) text = cutAround(text, first ? first.term : '', PASSAGE_MAX);
      lines.push(`${F.segPrefix(seg)}${F.labelPrefix(seg)}${markHits(text, list)}`);   // 0.12.0 SP-4: 当たりの印は札の後の文だけ
    }
  } else if (p.kind === 'b') {
    for (const l of p.lines) {
      const m = /^(- \[[ x]\] |- )/.exec(l);
      const pre = m ? m[1] : '- ';
      lines.push(`${pre}${markHits(m ? l.slice(pre.length) : l, list)}`);
    }
  } else {
    for (const l of p.lines) {
      const t = F.safeLine(l);
      lines.push(t.trim() ? `> ${markHits(t, list)}` : '>');
    }
  }
  return lines;
}

module.exports = { memoTextOf,
  PASSAGE_MAX, WINDOW_CHARS, WINDOW_MS, MEMO_MERGE, MAX_TERMS, K1, B, AVG_LEN, MARK_MAX, ANCHOR_RE,
  termsOf, splitTerms, termPlan, sortSegs, chunkSegments, chunkSummary, chunkMemo, idfOf, countIn, scorePassages, byRank, pick,
  anchorOf, parseAnchor, cutAround, markHits, passageLines,
};
