/*
 * stage225.types.test.js — 会議の種類をボタンの並びで選ぶ（計画 docs/plans/2026-12-25-type-asks.md の決めたこと 1〜7）
 * 種類の表（meetingType・typesForView）と、最小 DOM の上で走らせた app.html の種類の行。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { typeBtns, typeBtn, typeVal, typeView, pickType } = require('./helpers/typepick.js');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');
const M = require('../src/memoTypes');
const mtype = require('../src/meetingType');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 8000 };
const $ = (l, id) => l.document.getElementById(id);
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const WANT = [['', '自動'], ['sales', '商談'], ['standup', '定例'], ['present', 'プレゼン'], ['review', '報告会'], ['interview', '面接・面談'], ['oneonone', '1on1'], ['brainstorm', 'ブレスト']];

test('種類の表: 画面の並び VIEW_ORDER は持ち主の順で、選べる種類とちょうど同じ7つ。短い名前は重ならない', () => {
  assert.deepStrictEqual([...mtype.VIEW_ORDER], WANT.slice(1).map((x) => x[0]));
  assert.deepStrictEqual([...mtype.VIEW_ORDER].sort(), [...mtype.SELECTABLE].sort());
  assert.ok(Object.isFrozen(mtype.VIEW_ORDER));
  assert.deepStrictEqual(mtype.VIEW_ORDER.map((k) => mtype.TYPES[k].short), WANT.slice(1).map((x) => x[1]));
  const v = lib.typesForView();
  assert.deepStrictEqual(v.selectable, [...mtype.VIEW_ORDER]);
  for (const t of v.types) assert.strictEqual(t.short, mtype.TYPES[t.key].short);
});

test('種類の表: 画面の並びを替えても、自動の判定の並びと名前は前のまま（点も語の長さも同じ会議は、前の種類が勝つ）', () => {
  assert.deepStrictEqual([...mtype.ORDER], ['standup', 'review', 'brainstorm', 'oneonone', 'interview', 'sales', 'present']);
  assert.strictEqual(mtype.detectType('提案と発表', ''), 'sales');      // 商談「提案」とプレゼン「発表」
  assert.strictEqual(mtype.detectType('定例と提案', ''), 'standup');    // 定例「定例」と商談「提案」
  assert.strictEqual(mtype.detectType('構想の提案', ''), 'brainstorm');
});

const page = (o) => ({ id: 'pa1', title: titleAt('2026-12-25T01:00:00.000Z'), date: '2026-12-25', createdAt: '2026-12-25T01:00:00.000Z', durationSec: 60, memo: '', blocks: [], ...o });
const LIST = [{ id: 'pa1', title: titleAt('2026-12-25T02:00:00.000Z'), date: '2026-12-25', createdAt: '2026-12-25T02:00:00.000Z' }, { id: 'pa2', title: titleAt('2026-12-25T01:00:00.000Z'), date: '2026-12-25', createdAt: '2026-12-25T01:00:00.000Z' }];
async function openPage(patch = {}, returns = {}) {
  const l = await load(APP, { returns: {
    meetingTypes: () => lib.typesForView(), memoTypes: () => M.listMemoTypes(), pagesSearch: () => LIST, pagesList: () => LIST,
    pageGet: (id) => ({ page: page({ ...(id === 'pa1' ? patch : {}), id }), segments: [] }), ...returns,
  } });
  await l.drain();
  $(l, 'plist').querySelector('.pitem').click();
  await l.drain();
  return l;
}
// 答えを手で返す口
function held() {
  const calls = [];
  const fn = (...a) => new Promise((resolve) => { calls.push({ a, resolve }); });
  return { calls, fn };
}

test('ボタン: 保存した議事録に8つ、この順と名前で並ぶ。押してあるのは1つ。長い名前は title と説明の行に出る', T, async () => {
  const l = await openPage({ meetingType: 'interview', typeAuto: false, autoType: '' });
  assert.deepStrictEqual(typeView(l), WANT);
  assert.strictEqual(typeVal(l), 'interview');
  const box = $(l, 'pType');
  assert.strictEqual(box.getAttribute('role'), 'toolbar');
  assert.strictEqual(box.getAttribute('aria-label'), '会議の種類');
  for (const b of typeBtns(l)) assert.strictEqual(b.type, 'button');
  assert.strictEqual(typeBtn(l, '').title, '自動（文字起こしから判定）');
  assert.strictEqual(typeBtn(l, 'interview').title, '採用面接・事前面談');
  assert.ok($(l, 'pTypeHint').textContent.includes('採用面接・事前面談 ・ 候補者の採用面接'), $(l, 'pTypeHint').textContent);
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('ボタン: 名前が短い名前と同じ種類は、説明の行に名前を重ねない', T, async () => {
  const l = await openPage({ meetingType: 'sales', typeAuto: false, autoType: '' });
  assert.strictEqual($(l, 'pTypeHint').textContent, `手動指定 ・ ${mtype.TYPES.sales.hint}`);
});

test('ボタン: 押してあるものをもう一度押しても何も送らない', T, async () => {
  const calls = [];
  const l = await openPage({ meetingType: 'sales', typeAuto: false }, { pageSetType: (...a) => { calls.push(a); return { ok: true }; } });
  await pickType(l, 'sales');
  assert.deepStrictEqual(calls, []);
});

test('ボタン: 続けて押すと、印はすぐ替わり、前の頼みが済んでから最後に押したものだけを送る', T, async () => {
  const h = held();
  const l = await openPage({}, { pageSetType: h.fn });
  await pickType(l, 'standup');
  assert.strictEqual(typeVal(l), 'standup');
  await pickType(l, 'review');
  await pickType(l, 'sales');
  assert.strictEqual(typeVal(l), 'sales');
  assert.deepStrictEqual(h.calls.map((c) => c.a[1]), ['standup'], '前の答えを待たずに送った');
  h.calls[0].resolve({ page: page({ meetingType: 'standup', typeAuto: false }) });
  await l.drain();
  assert.strictEqual(typeVal(l), 'sales', '前の答えで印が戻った');
  assert.deepStrictEqual(h.calls.map((c) => c.a[1]), ['standup', 'sales']);
  h.calls[1].resolve({ page: page({ meetingType: 'sales', typeAuto: false }) });
  await l.drain();
  assert.strictEqual(typeVal(l), 'sales');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('ボタン: 送っても断られた（投げた）ら前の印に戻り、次は押せる', T, async () => {
  let n = 0;
  const l = await openPage({ meetingType: 'review', typeAuto: false }, { pageSetType: (id, key) => { n += 1; if (n === 1) throw new Error('だめ'); return { page: page({ meetingType: key, typeAuto: false }) }; } });
  await pickType(l, 'sales');
  assert.strictEqual(typeVal(l), 'review');
  await pickType(l, 'sales');
  assert.strictEqual(typeVal(l), 'sales');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('ボタン: 待つ間に別のページへ移ったら、前のページの答えで今のページを描かない', T, async () => {
  const h = held();
  const l = await openPage({}, { pageSetType: h.fn });
  await pickType(l, 'sales');
  $(l, 'plist').querySelectorAll('.pitem')[1].click();
  await l.drain();
  assert.strictEqual(typeVal(l), '');
  h.calls[0].resolve({ page: page({ meetingType: 'sales', typeAuto: false }) });
  await l.drain();
  assert.strictEqual(typeVal(l), '');
  assert.strictEqual(h.calls[0].a[0], 'pa1');
});

test('ボタン: 続けて押した後に別のページへ移っても、最後に押した種類が前のページに書かれる', T, async () => {
  const h = held();
  const l = await openPage({}, { pageSetType: h.fn });
  await pickType(l, 'standup');
  await pickType(l, 'sales');
  $(l, 'plist').querySelectorAll('.pitem')[1].click();
  await l.drain();
  h.calls[0].resolve({ ok: true });
  await l.drain();
  assert.deepStrictEqual(h.calls.map((c) => c.a.slice(0, 2)), [['pa1', 'standup'], ['pa1', 'sales']]);
  assert.strictEqual(typeVal(l), '');
});

test('キーボード: Tab で止まるのは1つ。←→ は移るだけで選ばない（端で回る）。Home と End', T, async () => {
  const calls = [];
  const l = await openPage({ meetingType: 'sales', typeAuto: false }, { pageSetType: (...a) => { calls.push(a); return { ok: true }; } });
  const stops = () => typeBtns(l).filter((b) => b.tabIndex === 0).map((b) => b.dataset.key);
  const at = () => l.document.activeElement.dataset.key;
  const key = (k) => { const ev = { type: 'keydown', key: k, target: l.document.activeElement, prevented: false, preventDefault() { this.prevented = true; } }; $(l, 'pType').dispatchEvent(ev); };
  assert.deepStrictEqual(stops(), ['sales']);
  typeBtn(l, 'sales').focus();
  key('ArrowRight'); assert.strictEqual(at(), 'standup');
  assert.deepStrictEqual(stops(), ['standup']);
  key('ArrowLeft'); key('ArrowLeft'); assert.strictEqual(at(), '');
  key('ArrowLeft'); assert.strictEqual(at(), 'brainstorm');
  key('ArrowRight'); assert.strictEqual(at(), '');
  key('End'); assert.strictEqual(at(), 'brainstorm');
  key('Home'); assert.strictEqual(at(), '');
  assert.strictEqual(typeVal(l), 'sales');
  assert.deepStrictEqual(calls, []);
});

test('キーボード: 選んだ後もボタンを作り直さず、フォーカスが残る', T, async () => {
  const l = await openPage({}, { pageSetType: (id, key) => ({ page: page({ meetingType: key, typeAuto: false }) }) });
  const b = typeBtn(l, 'present');
  b.focus();
  await pickType(l, 'present');
  assert.ok(typeBtn(l, 'present') === b, '作り直した');
  assert.ok(l.document.activeElement === b, 'フォーカスが外れた');
});

const PREP = (o = {}) => ({ active: false, finalizing: false, memo: '', segments: [], pending: 0, cloud: true, prep: { memo: '', meetingType: null, ...o } });
test('録音の前のページ: 同じ8つ。断られたら前の印に戻る', T, async () => {
  let ok = false;
  const l = await load(APP, { returns: { meetingTypes: () => lib.typesForView(), memoTypes: () => M.listMemoTypes(), meetingStatus: () => PREP(),
    meetingSetType: (key) => (ok ? { ok: true, memo: '', inserted: false, meetingType: key } : { ok: false }) } });
  await l.drain();
  l.fire('onMeetingUpdate', PREP());
  await l.drain();
  $(l, 'mtToggleBtn').click();
  await l.drain();
  assert.deepStrictEqual(typeView(l), WANT);
  assert.strictEqual(typeVal(l), '');
  await pickType(l, 'sales');
  assert.strictEqual(typeVal(l), '');
  ok = true;
  await pickType(l, 'sales');
  assert.strictEqual(typeVal(l), 'sales');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
