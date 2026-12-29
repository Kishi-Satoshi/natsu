'use strict';
/*
 * typepick.js — 会議の種類のボタンの並び（#pType）を、画面のテストから人と同じ形で触る（計画 docs/plans/2026-12-25-type-asks.md）
 *   typeVal(l) 押してあるボタンの種類（自動は ''）・typeBtn(l, v)・typeView(l) [[種類, 見える字]]・pickType(l, v) 押して、答えが済むまで待つ
 */
const box = (l) => l.document.getElementById('pType');
const typeBtns = (l) => box(l).children.filter((c) => c.tagName === 'button');
const typeBtn = (l, v) => typeBtns(l).find((b) => b.dataset.key === v) || null;
function typeVal(l) {
  const on = typeBtns(l).filter((b) => b.getAttribute('aria-pressed') === 'true');
  if (on.length !== 1) throw new Error(`押してあるボタンが ${on.length} 個`);
  return on[0].dataset.key;
}
const typeView = (l) => typeBtns(l).map((b) => [b.dataset.key, b.textContent]);
async function pickType(l, v) { typeBtn(l, v).click(); await l.drain(); }

module.exports = { typeBtns, typeBtn, typeVal, typeView, pickType };
