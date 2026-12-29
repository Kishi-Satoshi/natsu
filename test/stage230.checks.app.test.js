/*
 * stage230.checks.app.test.js — どの種類の会議でも出す「聞くこと」の画面（計画 docs/plans/2026-12-28-type-checks.md の決めたこと 2・6・9・10）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun');
const { pickType } = require('./helpers/typepick');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');
const memoTypes = require('../src/memoTypes');
const { asksFor } = require('../src/typeAsks');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const $ = (l, id) => l.byId.get(id);
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const names = (t) => asksFor(t)[0].items.map((i) => i.name);

async function open({ width = 860, memo = '', ret = {} } = {}) {
  const m = { type: null, by: {}, hidden: false, log: [], memo: [] };
  const st = () => ({ active: true, stopping: false, finalizing: false, startedAt: Date.now() - 60000, segments: [], pauses: [], cloud: true, memo, meetingType: m.type, prep: null, stt: { route: 'cloud', lastTextAt: null, segSec: 15, problem: null } });
  const l = await load(APP, { returns: {
    meetingTypes: () => lib.typesForView(), memoTypes: () => memoTypes.listMemoTypes(), meetingStatus: st, meetingSetMemo: (d) => { m.memo.push(d); return { ok: true }; },
    meetingSetType: (key) => { m.type = key === 'auto' ? null : key; return { ok: true, meetingType: m.type }; },
    asksGet: () => (m.type ? { type: m.type, groups: asksFor(m.type), done: [...(m.by[m.type] || [])], hidden: m.hidden } : null),
    asksSet: (o) => { m.log.push(o); if (o.hidden !== undefined) m.hidden = o.hidden; else (m.by[o.type] = m.by[o.type] || new Set()).add(o.name); return { ok: true }; },
    asksShow: (on) => { m.log.push(on); return { ok: true }; }, ...ret,
  } });
  l.m = m; l.st = st;
  l.settle = async () => { for (let i = 0; i < 3; i += 1) { await l.drain(); await wait(60); } await l.drain(); };
  $(l, 'asks').parentNode.clientWidth = width;
  l.fire('onMeetingUpdate', st()); await l.settle();
  return l;
}
const rows = (l) => ($(l, 'asks').hidden ? null : $(l, 'asks').querySelectorAll('input').map((c) => c.getAttribute('aria-label')));
const clean = (l) => assert.deepStrictEqual(l.errors.map((e) => (e && e.stack) || String(e)), []);

test('種類を替えるたびに、その種類の項目に替わり、戻すとチェックも戻る。替える間も共有に写さない印は外れない。自動で消えて外れる', T, async () => {
  const l = await open();
  assert.strictEqual(rows(l), null);
  for (const k of ['standup', 'review', 'present', 'interview', 'oneonone', 'brainstorm', 'sales']) { await pickType(l, k); await l.settle(); assert.deepStrictEqual(rows(l), names(k), k); }
  assert.strictEqual($(l, 'asks').querySelectorAll('h3').length, 0, '名前の無い組に見出しが出た');
  const cb = $(l, 'asks').querySelectorAll('input')[1]; cb.checked = true; await cb.onchange();
  await pickType(l, 'review'); await l.settle();
  assert.ok($(l, 'asks').querySelectorAll('input').every((c) => !c.checked));
  await pickType(l, 'sales'); await l.settle();
  assert.deepStrictEqual($(l, 'asks').querySelectorAll('input').map((c) => c.checked), names('sales').map((_, i) => i === 1));
  assert.deepStrictEqual(l.m.log, [true, { type: 'sales', name: names('sales')[1], on: true }]);
  await pickType(l, ''); await l.settle();
  assert.deepStrictEqual([rows(l), l.m.log.pop()], [null, false]);
  clean(l);
});

test('続けて替えると、最後の種類の項目だけが残る。遅れて届いた前の答えでは描かない', T, async () => {
  const held = [];
  const l = await open({ ret: { asksGet: () => new Promise((ok) => { const type = l0.type; held.push(() => ok({ type, groups: asksFor(type), done: [], hidden: false })); }) } });
  l0 = l.m;
  await pickType(l, 'standup'); await l.settle();
  await pickType(l, 'review'); await l.settle();
  assert.strictEqual(held.length, 2);
  held[1](); await l.settle();
  held[0](); await l.settle();
  assert.deepStrictEqual(rows(l), names('review'));
  // 次の項目を待つ間に区間が届いても、前の欄のまま。共有に写さない印を外さない
  await pickType(l, 'standup'); l.fire('onMeetingUpdate', l.st()); await l.settle();
  assert.deepStrictEqual([rows(l), l.m.log], [names('review'), [true]]);
  clean(l);
});
let l0;

test('答えの種類が画面の種類と違えば（main はもう次の種類）描かず、次の描き直しで聞き直す', T, async () => {
  let first = true;
  const l = await open({ ret: { asksGet: () => { const type = first ? 'present' : 'review'; first = false; return { type, groups: asksFor(type), done: [], hidden: false }; } } });
  await pickType(l, 'review'); await l.settle();
  assert.strictEqual(rows(l), null);
  l.m.type = 'review';
  $(l, 'asks').parentNode.clientWidth = 860;
  l.fire('onMeetingUpdate', l.st()); await l.settle();
  assert.deepStrictEqual(rows(l), names('review'));
  clean(l);
});

test('狭い窓: 選んだ直後に重ねて開く。×で閉じた会議では、種類を替えても開かない。広い窓で選んで狭くしたときは閉じる', T, async () => {
  const l = await open({ width: 600 });
  await pickType(l, 'review'); await l.settle();
  assert.ok(rows(l) && $(l, 'asks').classList.contains('over'));
  $(l, 'asks').querySelector('.asksx').click(); await l.settle();
  await pickType(l, 'standup'); await l.settle();
  assert.deepStrictEqual([rows(l), $(l, 'asksOpen').hidden], [null, false]);
  const w = await open();
  await pickType(w, 'review'); await w.settle();
  $(w, 'asks').parentNode.clientWidth = 600; w.blurWindow('resize'); await w.settle();
  assert.strictEqual(rows(w), null);
  clean(l); clean(w);
});

test('種類を選んでも、タブを動かさず、メモに触らず、知らせも出さない。一言は「自動」の間だけ。灰色の字は「要約の型」', T, async () => {
  const l = await open({ memo: '来週の話' });
  const hint = () => !$(l, 'pTypeLiveHint').hidden;
  $(l, 'paneBtnScript').click(); await l.settle();
  const tab = () => $(l, 'paneBtnScript').getAttribute('aria-selected');
  const before = tab();
  assert.deepStrictEqual([hint(), $(l, 'pTypeLiveHint').textContent, $(l, 'pMemoType').textContent], [true, '会議の種類を選ぶと、聞くことの一覧と［会議の準備をする］が出ます', '要約の型: 要約のときに決まります']);
  await pickType(l, 'review'); await l.settle();
  assert.deepStrictEqual([hint(), tab(), l.m.memo, $(l, 'toast').classList.contains('show'), $(l, 'pMemoType').textContent], [false, before, [], false, `要約の型: ${memoTypes.MEMO_TYPES.report.label}`]);
  clean(l);
});

test('保存した議事録: 種類を替えた知らせは要約の見出しのことだけ', T, async () => {
  const list = [{ id: 'pa1', title: titleAt('2026-12-24T01:00:00.000Z'), date: '2026-12-24', createdAt: '2026-12-24T01:00:00.000Z' }];
  const page = { ...list[0], durationSec: 60, blocks: [], memo: '', meetingType: '', typeAuto: true };
  const l = await open({ ret: { pagesSearch: () => list, pagesList: () => list, pageGet: () => ({ page: structuredClone(page), segments: [] }), pageSetType: (id, k) => ({ ...structuredClone(page), meetingType: k, typeAuto: false }) } });
  $(l, 'plist').querySelectorAll('.pitem')[0].click(); await l.settle();
  await pickType(l, 'review'); await l.settle();
  assert.strictEqual($(l, 'toast').textContent, `要約は「${memoTypes.MEMO_TYPES.report.label}」の見出しで作ります（［要約を生成］で使います）`);
  clean(l);
});
