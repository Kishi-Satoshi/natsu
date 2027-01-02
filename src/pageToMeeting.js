/*
 * pageToMeeting.js — 白紙のページの本文を、会議の要約と文字起こしに分ける（計画 docs/plans/2026-12-27-minutes-import.md の決めたこと 4〜6）
 *
 *   guessStart(blocks) → 文字起こしの始まりとみた行の ID（分からなければ ''）。候補を出すだけで、決めるのは人
 *   split(blocks, start) → { blocks（要約の行）, segments（発言 [{ id, text }]。時刻は作らない）} | null（start がいちばん外の行に無い）
 *   startOf(date, time) → 会議の始まりの Date（この PC の時刻）| null（実在しない日付・時刻）
 */
'use strict';

const LIST = new Set(['bullet', 'number', 'todo']);
const SPEECH_MIN = 5;
const hasText = (b) => String(b.text || '').trim() !== '';

// 写した会議は、要約と文字起こしの間に印が無い。最後の見出しの下の箇条書きが終わり、そこから終わりまで段落だけが続く形を文字起こしとみる
function guessStart(blocks) {
  const list = (Array.isArray(blocks) ? blocks : []).filter((b) => b.type !== 'image');   // D264: 画像の行は数えない
  const head = list.findLastIndex((b) => b.type === 'heading');
  const item = list.findLastIndex((b) => LIST.has(b.type));
  if (head < 0 || item < 0) return '';
  const rest = list.slice(item + 1);   // 最後の見出しの下に箇条書きが無ければ、ここに見出しが入り、次で断る
  if (!rest.every((b) => b.type === 'paragraph')) return '';
  const said = rest.filter(hasText);
  return said.length >= SPEECH_MIN ? said[0].id : '';
}

function linesOf(blocks, out = []) {
  for (const b of blocks) {
    for (const line of String(b.text || '').split(/\r?\n/)) if (line.trim()) out.push(line.trim());
    if (Array.isArray(b.children)) linesOf(b.children, out);
  }
  return out;
}

function split(blocks, start) {
  if (!start) return { blocks, segments: [] };
  const at = blocks.findIndex((b) => b.id === start);
  if (at < 0) return null;
  return { blocks: blocks.slice(0, at), segments: linesOf(blocks.slice(at)).map((text, i) => ({ id: `s${i + 1}`, text })) };
}

function startOf(date, time) {
  const d = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(String(date));
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time));
  if (!d || !t) return null;
  const want = [Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])];
  const at = new Date(...want);
  const got = [at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()];
  return got.every((x, i) => x === want[i]) ? at : null;   // 無い日（2月30日など）と、夏時間で飛んだ時刻
}

module.exports = { guessStart, split, startOf };
