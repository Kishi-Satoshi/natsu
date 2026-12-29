/*
 * autoTitle.js — 要約のときに付ける議事録の題名（計画 docs/plans/2026-12-28-attendees.md の決めたこと 15〜22）。純粋
 * 社名と氏名は入力した字のまま NaTsu が付け、用件だけを AI が要約と同じ答えの節「議事録の題名」に書く
 */
'use strict';

const AT = require('./attendees');
const mtype = require('./meetingType');
const { headText, isAnyHead } = require('./quality');
const { headingKey } = require('./memoTypes');
const { meetingTitleAt } = require('./mainlib');
const { nameOk } = require('./dbModel');

const HEAD = '議事録の題名';
const SUBJECT_MAX = 60;
const NAMES_SHOWN = 3;
const RECOVERED = '（復旧）';
const FIRST_RE = /^\d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2} の議事録(?:（復旧）)?$/;   // 初めの題名（mainlib.meetingTitleAt と、復旧した会議の形）

const personal = (page) => mtype.PERSONAL_TYPES.includes(page.meetingType);
/** 書き換えてよい題名か（空・初めの形・前に NaTsu が付けた題名のまま） */
function isAuto(page) {
  const t = String(page.title || '').trim();
  return !t || FIRST_RE.test(t) || (typeof page.autoTitle === 'string' && page.title === page.autoTitle);
}
/** 種類の判定に使う題名（NaTsu が付けた題名は使わない） */
const titleForType = (page) => (page.autoTitle && page.title === page.autoTitle ? '' : page.title);
/** 要約の AI に用件を頼むか */
const asks = (page) => isAuto(page) && !personal(page);

/** 頼む文の終わりに足す文 */
function askText(on) {
  if (!on) return '';
  return `\n\nいちばん最後に、見出し ## ${HEAD} の節を1つ足してください。この会議が何の会議かを表す短い題名を、全角 25 字までの1行だけ書きます。`
    + '日付・時刻・社名・人の名前・「議事録」という言葉は入れません。定例の会議なら、会議の呼び名（「朝会」「週次定例」など）にします。';
}

const isHead = (line, name) => { const h = headText(line); return h !== null && headingKey(h.replace(/[:：]$/, '').replace(/^\d+\s*[.．)）]\s*/, '')) === headingKey(name); };
const INLINE_RE = new RegExp(`^\\s*(?:#{1,4}\\s*|■\\s*|\\*\\*)?(?:\\d+\\s*[.．)）]\\s*)?${HEAD}(?:\\*\\*)?\\s*[:：]\\s*(\\S.*)$`);
const NEXT = ['聞けた項目の番号', '聞けなかった項目'];
function subjectOf(rows) {
  if (rows.length !== 1) return null;
  const s = rows[0].replace(/^\s*[-・*]\s+/, '').replace(/\*\*/g, '').trim().replace(/^「([^「」]*)」$/, '$1').trim();
  return nameOk(s, SUBJECT_MAX) ? s : null;
}
/** AI の答えから題名の節を外して読む → { md, subject | null } */
function readAnswer(answer) {
  const body = [];
  const found = [];
  let cur = null;
  for (const l of String(answer ?? '').split('\n')) {
    const one = INLINE_RE.exec(l);
    if (one) { found.push([one[1]]); cur = null; continue; }
    if (isHead(l, HEAD)) { cur = []; found.push(cur); continue; }
    if (cur && (isAnyHead(l) || NEXT.some((n) => isHead(l, n)))) cur = null;
    if (!cur) body.push(l);
    else if (l.trim() && !/^\s*(?:`{3,}\w*|-{3,}|\*{3,})\s*$/.test(l)) cur.push(l.trim());   // 囲みの印と区切りの線は数えない
  }
  return { md: body.join('\n'), subject: found.length === 1 ? subjectOf(found[0]) : null };
}

const some = (names, unit) => (names.length > NAMES_SHOWN ? `${names.slice(0, NAMES_SHOWN).join('・')} ほか${names.length - NAMES_SHOWN}${unit}` : names.join('・'));
/** 書き戻すときのページと用件 → 新しい題名 | null（今のまま） */
function titleFor(page, subject) {
  if (!isAuto(page)) return null;
  const a = AT.clean(page.attendees) || { them: [], us: [] };
  let t;
  if (personal(page)) {
    const them = [...new Set(a.them.flatMap((c) => c.people))];
    const names = them.length || page.meetingType === 'interview' ? them : a.us;
    if (!names.length && FIRST_RE.test(page.title)) return null;
    t = names.length ? `${mtype.TYPES[page.meetingType].short}　${some(names, '人')}` : meetingTitleAt(page.createdAt);
  } else {
    if (!subject) return null;
    const cos = AT.companiesOf(page.attendees);
    const head = cos.length > 2 ? `${cos[0]} ほか${cos.length - 1}社` : cos.join('・');
    t = head ? `${head}　${subject}` : subject;
  }
  if (!t) return null;
  if (page.recovered === true) t += RECOVERED;
  return t === page.title ? null : t;
}

module.exports = { HEAD, isAuto, titleForType, asks, askText, readAnswer, titleFor };
