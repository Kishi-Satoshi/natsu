/*
 * asked.js — 商談の議事録に残す「聞くこと」のチェックと、AI 要約のいちばん下の「聞けなかった項目」
 * （計画 docs/plans/2026-12-25-type-asks.md の決めたこと 20〜24）。純粋（Electron も DB も読まない）
 */
'use strict';

const LIMITS = Object.freeze({ groups: 10, items: 40, name: 40, ex: 200 });

/** 前後の空白を落とした1行の字。文字でない・長い・改行などがあれば null */
function line(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return [...s].length <= max && !/[\p{Cc}\u2028\u2029]/u.test(s) ? s : null;
}

/** ページの asked → 整えた { v: 1, items: [{ name, done }] } | null（形が違う・上限を越える） */
function cleanAsked(v) {
  if (!v || typeof v !== 'object' || v.v !== 1 || !Array.isArray(v.items) || !v.items.length || v.items.length > LIMITS.items) return null;
  const items = [];
  for (const i of v.items) {
    const name = i && typeof i === 'object' && typeof i.done === 'boolean' ? line(i.name, LIMITS.name) : null;
    if (!name || items.some((x) => x.name === name)) return null;
    items.push({ name, done: i.done });
  }
  return { v: 1, items };
}

module.exports = { LIMITS, line, cleanAsked };
