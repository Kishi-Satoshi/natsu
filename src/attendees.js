/*
 * attendees.js — 会議の出席者（相手方の社名と氏名・当社側の氏名。計画 docs/plans/2026-12-28-attendees.md）。純粋（Electron も DB も読まない）
 *
 * ページの欄 attendees は { v: 1, them: [{ company, people: [氏名] }], us: [氏名] }。社名・氏名・どちら側かはこの欄が正。
 * 「議事録」の「参加者」の列のセルには、どちら側か分からない人だけが残る（この中では rest と呼ぶ）。一覧の値は読むときに組む（namesOf・peopleOf）。
 */
'use strict';

const { nameOk, MAX } = require('./dbModel');
const { fenceLines } = require('./memoTypes');

const LIMITS = Object.freeze({ company: 50, name: 50, companies: 5, people: 30 });
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const personOk = (s) => nameOk(s, LIMITS.name);
const countOf = (a) => a.us.length + a.them.reduce((n, c) => n + c.people.length, 0);

/** ページの欄 → 整えた写し | null（形が違う・上限を越える）。keep なら空の会社も残す（録音中の画面の欄の番目と合わせる） */
function clean(v, { keep = false } = {}) {
  if (!isObj(v) || v.v !== 1 || !Array.isArray(v.them) || !Array.isArray(v.us) || v.them.length > LIMITS.companies) return null;
  const them = [];
  for (const c of v.them) {
    if (!isObj(c) || !Array.isArray(c.people) || (c.company !== '' && !nameOk(c.company, LIMITS.company)) || !c.people.every(personOk)) return null;
    if (keep || c.company || c.people.length) them.push({ company: c.company, people: [...new Set(c.people)] });
  }
  if (!v.us.every(personOk)) return null;
  const out = { v: 1, them, us: [...new Set(v.us)] };
  return countOf(out) <= LIMITS.people ? out : null;
}
/** 一覧から届いた「参加者」の値（組んだ並びの全部を含む）の形。セルに残る人の数の上限は、相手方と当社側を除いてから見る */
const listOk = (v) => Array.isArray(v) && v.length <= LIMITS.people + MAX.people && new Set(v).size === v.length && v.every(personOk);
/** 氏名と社名を fix（字 → 字）で直した写し。直して使えなくなる字は前のまま・同じ側に重なったら1つにする → { attendees, n（直した数）} */
function mapNames(v, fix) {
  const a = clean(v);
  if (!a) return { attendees: v, n: 0 };
  let n = 0;
  const one = (max) => (s) => { const t = fix(s); if (t === s || !nameOk(t, max)) return s; n += 1; return t; };
  const people = (list) => [...new Set(list.map(one(LIMITS.name)))];
  const them = a.them.map((c) => ({ company: c.company && one(LIMITS.company)(c.company), people: people(c.people) }));
  const us = people(a.us);
  return { attendees: { v: 1, them, us }, n };
}
const isEmpty = (a) => !a || (!a.us.length && !a.them.some((c) => c.company || c.people.length));

/** 貼った字・打った字 → 氏名の並び（「、」「,」と改行で分ける。空白では分けない） */
const splitNames = (text) => String(text ?? '').split(/[、,，\r\n]+/).map((s) => s.trim()).filter(Boolean);

/** 打ちかけの字（{ them: [会社ごとの氏名の欄の字], us }）をブロックにした写し。使えない字と上限を越える人は捨てる */
function withPending(v, pending) {
  const a = clean(v, { keep: true });
  if (!a) return null;
  const p = isObj(pending) ? pending : {};
  const put = (list, text) => {
    for (const name of typeof text === 'string' ? splitNames(text) : []) if (personOk(name) && !list.includes(name) && countOf(a) < LIMITS.people) list.push(name);
  };
  a.them.forEach((c, i) => put(c.people, Array.isArray(p.them) ? p.them[i] : ''));
  put(a.us, p.us);
  return clean(a);
}

// ---------------------------------------------------------------- 一覧の値
/** 「議事録」の初めからある「参加者」の列か（種類を替えた・消した列と、人が足した列は、セルの値だけで動く） */
const isPeopleCol = (c) => isObj(c) && c.id === 'c3' && c.type === 'person' && !c.gone;
const themNames = (a) => [...new Set(a.them.flatMap((c) => c.people))];
const usable = (v) => clean(v) || { v: 1, them: [], us: [] };
/** cell（列のセルの値）のうち、相手方と当社側に居ない氏名 */
function restOf(v, cell) {
  const a = usable(v);
  const sided = new Set([...themNames(a), ...a.us]);
  return (Array.isArray(cell) ? cell : []).filter((n) => typeof n === 'string' && !sided.has(n));
}
/** [{ name, side: 'them' | 'us' | '' }]（相手方 → 当社側 → 分からない人） */
function peopleOf(v, cell) {
  const a = usable(v);
  const of = (names, side) => names.map((name) => ({ name, side }));
  return [...of(themNames(a), 'them'), ...of(a.us, 'us'), ...of(restOf(a, cell), '')];
}
const namesOf = (v, cell) => [...new Set(peopleOf(v, cell).map((p) => p.name))];
const companiesOf = (v) => [...new Set(usable(v).them.map((c) => c.company).filter(Boolean))];

// ---------------------------------------------------------------- 字にする
function linesOf(v, cell, restLabel) {
  const a = usable(v);
  const co = (c) => (c.company && c.people.length ? `${c.company}（${c.people.join('、')}）` : c.company || c.people.join('、'));
  const rest = restOf(a, cell);
  return [
    a.them.length ? `相手方: ${a.them.map(co).join('・')}` : '',
    a.us.length ? `当社側: ${a.us.join('、')}` : '',
    rest.length ? `${restLabel}: ${rest.join('、')}` : '',
  ].filter(Boolean);
}
/** ［コピー］・書き出し・AI の読む口の行 */
const lines = (v, cell = []) => linesOf(v, cell, 'そのほか');
/** 要約を頼む文の頭に足す文（誰も居なければ ''） */
function promptText(v, cell = []) {
  const list = linesOf(v, cell, 'どちら側か分からない人');
  if (!list.length) return '';
  return `【出席者】\n${fenceLines(list.join('\n'))}\n（人の名前と社名の字は、この出席者に合わせる。だれの発言かは推測しない。発言やメモに無いのに、出席者に居るだけの人を担当にしない）\n\n`;
}

module.exports = { LIMITS, clean, listOk, mapNames, isEmpty, splitNames, withPending, isPeopleCol, restOf, peopleOf, namesOf, companiesOf, lines, promptText };
