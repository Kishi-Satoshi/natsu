/*
 * stage225.panel.test.js — 商談で「聞くこと」の欄（計画 docs/plans/2026-12-25-type-asks.md の決めたこと 8〜15）。項目はどれも作り話
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun');
const { typeBtn, pickType } = require('./helpers/typepick');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');
const memoTypes = require('../src/memoTypes');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const GROUPS = [{ name: '果物', items: [{ name: 'りんごの数', ex: '「<b>りんご</b>は いくつ ありますか」' }, { name: 'みかんの色', ex: '「みかんは 何色ですか」' }] }, { name: '天<i>気', items: [{ name: '傘の有無', ex: '' }] }];
const fmt = (e) => (e && e.stack) || String(e);
const $ = (l, id) => l.byId.get(id);
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// main の代わり（asks:get・asks:set・asks:show）。log は呼ばれた順と、そのときの欄の見え方
async function open({ prep = false, type = null, width = 860, data = { groups: GROUPS, done: ['みかんの色'], hidden: false }, ret = {} } = {}) {
  const m = { type, data, log: [], active: !prep, stopping: false, finalizing: false };
  const st = () => ({ active: m.active, stopping: m.stopping, finalizing: m.finalizing, startedAt: Date.now() - 60000, segments: [], pauses: [], cloud: true, memo: '', meetingType: m.type,
    prep: prep && !m.active ? { memo: '', meetingType: m.type } : null, stt: { route: 'cloud', lastTextAt: null, segSec: 15, problem: null } });
  let l;
  const shown = () => (l && !$(l, 'asks').hidden);
  l = await load(APP, { returns: {
    meetingTypes: () => lib.typesForView(), memoTypes: () => memoTypes.listMemoTypes(), meetingStatus: st, meetingPrepare: () => ({ ok: true }), meetingSetMemo: () => ({ ok: true }),
    meetingSetType: (key) => { m.type = key === 'auto' ? null : key; return { ok: true, memo: '', inserted: false, meetingType: m.type }; },
    asksGet: () => { m.log.push('get'); return m.type === 'sales' && m.data ? { type: 'sales', ...structuredClone(m.data) } : null; },
    asksSet: (o) => { m.log.push(o); if (o.on) m.data.done.push(o.name); return { ok: true }; },
    asksShow: (on) => { m.log.push([on, shown()]); return { ok: true }; }, ...ret,
  } });
  l.m = m;
  l.settle = async () => { for (let i = 0; i < 3; i += 1) { await l.drain(); await wait(m.log.length ? 80 : 5); } await l.drain(); };
  l.update = async (o = {}) => { Object.assign(m, o); l.fire('onMeetingUpdate', st()); await l.settle(); };
  l.size = async (w) => { $(l, 'asks').parentNode.clientWidth = w; l.blurWindow('resize'); await l.settle(); };
  $(l, 'asks').parentNode.clientWidth = width;
  if (prep) { $(l, 'mtToggleBtn').click(); await l.settle(); } else await l.update();
  return l;
}
const shown = (l) => !$(l, 'asks').hidden;
const view = (l) => [shown(l) ? $(l, 'asks').style.width : '', $(l, 'asks').classList.contains('over'), !$(l, 'asksOpen').hidden];
const SIDE = ['318px', false, false]; const NONE = ['', false, false]; const SHUT = ['', false, true]; const OVER = ['318px', true, false];
const one = (l, sel) => $(l, 'asks').querySelector(sel);
const all = (l, sel) => $(l, 'asks').querySelectorAll(sel);
const guards = (l) => l.m.log.filter(Array.isArray);
const clean = (l) => assert.deepStrictEqual(l.errors.map(fmt), []);

test('録音の前: 商談を押すと出て、main が項目を返さない種類で消え、戻すとチェックも戻る。印は欄の前に付き、欄が消えてから外れる', T, async () => {
  const l = await open({ prep: true });
  assert.deepStrictEqual(view(l), NONE);
  await pickType(l, 'sales'); await l.settle();
  assert.deepStrictEqual(view(l), SIDE);
  const cb = all(l, 'input')[0]; cb.checked = true; await cb.onchange();
  await pickType(l, 'standup'); await l.settle();
  assert.deepStrictEqual(view(l), NONE);
  await pickType(l, 'sales'); await l.settle();
  assert.deepStrictEqual([view(l), all(l, 'input').map((c) => c.checked)], [SIDE, [true, true, false]]);
  assert.deepStrictEqual(l.m.log, ['get', [true, false], { type: 'sales', name: 'りんごの数', on: true }, 'get', [false, false], 'get', [true, false]]);
  clean(l);
});

test('中身: 頭の数・組・チェック・例。例は1つだけ開き、例の無い項目はボタンでない。届いた字は HTML にならない。読み上げの名前が付く', T, async () => {
  const l = await open({ type: 'sales' });
  assert.deepStrictEqual([one(l, 'h2').textContent, one(l, '.asksn').textContent, all(l, 'h3').map((h) => h.textContent)], ['聞くこと', '1 / 3', ['果物', '天<i>気']]);
  assert.deepStrictEqual(all(l, 'input').map((c) => [c.type, c.getAttribute('aria-label'), c.checked]), [['checkbox', 'りんごの数', false], ['checkbox', 'みかんの色', true], ['checkbox', '傘の有無', false]]);
  assert.deepStrictEqual(all(l, '.askname').map((b) => [b.tagName.toLowerCase(), b.getAttribute('aria-expanded')]), [['button', 'false'], ['button', 'false'], ['span', null]]);
  const [a, b] = all(l, 'button.askname'); const ex = () => all(l, '.askex').map((e) => !e.hidden);
  a.click(); assert.deepStrictEqual([ex(), a.getAttribute('aria-expanded')], [[true, false], 'true']);
  assert.strictEqual(l.document.getElementById(a.getAttribute('aria-controls')).textContent, GROUPS[0].items[0].ex);
  b.click(); assert.deepStrictEqual([ex(), a.getAttribute('aria-expanded')], [[false, true], 'false']);
  b.click(); assert.deepStrictEqual(ex(), [false, false]);
  assert.strictEqual(all(l, 'b').length + all(l, 'i').length, 0);
  assert.strictEqual(one(l, '.asksfoot').textContent, '画面の共有には写りません（アプリによっては写ります）');
  assert.strictEqual($(l, 'asks').getAttribute('aria-label'), '聞くこと');
  clean(l);
});

test('チェック: 数がすぐ変わり、main に断られたら戻る', T, async () => {
  let ok = true;
  const l = await open({ type: 'sales', ret: { asksSet: () => ({ ok }) } });
  const cb = all(l, 'input')[0];
  cb.checked = true; await cb.onchange();
  assert.strictEqual(one(l, '.asksn').textContent, '2 / 3');
  ok = false; cb.checked = false; await cb.onchange();
  assert.deepStrictEqual([cb.checked, one(l, '.asksn').textContent], [true, '2 / 3']);
  clean(l);
});

test('録音中: 区間が届いても欄を作り直さず、聞き直さない。録音の前から始めても同じ欄のまま。終了を押すと消え、印も外れる', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  const cb = all(l, 'input')[0]; cb.focus();
  all(l, 'button.askname')[1].click();
  await l.update({ active: true }); await l.update(); await l.update();
  assert.ok(all(l, 'input')[0] === cb && l.document.activeElement === cb, '作り直した');
  assert.deepStrictEqual([view(l), all(l, '.askex').map((e) => !e.hidden)], [SIDE, [false, true]]);
  await l.update({ stopping: true });
  assert.deepStrictEqual(view(l), NONE);
  assert.deepStrictEqual(l.m.log, ['get', [true, false], [false, false]]);
  clean(l);
});

test('×で隠すと［聞くことを出す］が出てフォーカスが移り、広げても開かない。押すと戻る。main が隠した印を持っていれば初めから閉じている', T, async () => {
  const l = await open({ type: 'sales' });
  one(l, '.asksx').click(); await l.settle();
  assert.deepStrictEqual([view(l), l.document.activeElement === $(l, 'asksOpen')], [SHUT, true]);
  await l.size(1400);
  assert.deepStrictEqual(view(l), SHUT);
  $(l, 'asksOpen').click(); await l.settle();
  assert.deepStrictEqual([view(l), l.document.activeElement === one(l, '.asksx')], [SIDE, true]);
  assert.deepStrictEqual(l.m.log.filter((x) => x.hidden !== undefined), [{ hidden: true }, { hidden: false }]);
  const h = await open({ type: 'sales', data: { groups: GROUPS, done: [], hidden: true } });
  assert.deepStrictEqual([view(h), guards(h)], [SHUT, []]);
  clean(l); clean(h);
});

test('幅: 318 → 260 → 重ねる形（初めは閉じる）。重ねる形は押すと出て、Esc で閉じる。人が閉じていなければ、広げると横に出る', T, async () => {
  const l = await open({ type: 'sales', width: 852 });
  assert.deepStrictEqual(view(l), SIDE);
  for (const [w, want] of [[851, ['260px', false, false]], [734, ['260px', false, false]], [733, SHUT], [852, SIDE], [600, SHUT]]) { await l.size(w); assert.deepStrictEqual(view(l), want, String(w)); }
  $(l, 'asksOpen').click(); await l.settle();
  assert.deepStrictEqual(view(l), OVER);
  $(l, 'asks').dispatchEvent({ type: 'keydown', key: 'Escape' }); await l.settle();
  assert.deepStrictEqual([view(l), l.document.activeElement === $(l, 'asksOpen')], [SHUT, true]);
  $(l, 'asksOpen').click(); await l.settle();
  await l.size(300);
  assert.strictEqual($(l, 'asks').style.width, '276px');
  await l.size(1000);
  assert.deepStrictEqual(view(l), SIDE);
  $(l, 'asks').dispatchEvent({ type: 'keydown', key: 'Escape' }); await l.settle();
  assert.deepStrictEqual(view(l), SIDE, '横の欄は Esc で閉じない');
  await l.size(600);
  assert.deepStrictEqual(view(l), SHUT);
  clean(l);
});

test('重ねる形は、録音の操作の行の上か下の広い方に置く（行を隠さない）', T, async () => {
  const l = await open({ type: 'sales', width: 600 });
  const rect = (top, bottom) => () => ({ top, bottom, left: 0, right: 600, width: 600, height: bottom - top });
  $(l, 'asks').parentNode.getBoundingClientRect = rect(80, 780);
  const at = async (top, bottom) => { $(l, 'liveBar').getBoundingClientRect = rect(top, bottom); $(l, 'pageWrap').dispatchEvent({ type: 'scroll' }); await l.drain(); return [$(l, 'asks').style.top, $(l, 'asks').style.bottom]; };
  $(l, 'asksOpen').click(); await l.settle();
  assert.deepStrictEqual(await at(180, 240), ['168px', '8px']);
  assert.deepStrictEqual(await at(600, 660), ['8px', '188px']);
  assert.deepStrictEqual(await at(-200, -140), ['8px', '8px']);
  clean(l);
});

test('項目が無い PC では何も出ず、印も付けない。後から届けば出る。出ている会議の項目は替えない。印が付かなければ欄を出さない', T, async () => {
  const l = await open({ type: 'sales', data: null });
  await l.update();
  assert.deepStrictEqual([view(l), l.m.log], [NONE, ['get']]);
  l.m.data = { groups: GROUPS, done: [], hidden: false };
  l.fire('onAsksChanged'); await l.settle();
  assert.deepStrictEqual(view(l), SIDE);
  l.m.data = null; l.fire('onAsksChanged'); await l.settle();
  assert.deepStrictEqual([view(l), l.m.log.filter((x) => x === 'get').length], [SIDE, 2]);
  const no = await open({ type: 'sales', ret: { asksShow: () => ({ ok: false }) } });
  assert.deepStrictEqual(view(no), SHUT);
  clean(l); clean(no);
});

test('印の答えを待つ間に種類を替えたら、欄は出ず、印は外れる', T, async () => {
  let go; const held = new Promise((ok) => { go = ok; }); const seen = [];
  const l = await open({ prep: true, ret: { asksShow: (on) => { seen.push(on); return on ? held.then(() => ({ ok: true })) : { ok: true }; } } });
  await pickType(l, 'sales'); await l.settle();
  assert.deepStrictEqual([shown(l), seen], [false, [true]]);
  await pickType(l, 'standup');
  go(); await l.settle(); await wait(250); await l.settle();
  assert.deepStrictEqual([view(l), seen], [NONE, [true, false]]);
  assert.ok(l.document.activeElement !== $(l, 'asksOpen'));
  assert.ok(typeBtn(l, 'standup').getAttribute('aria-pressed') === 'true');
  clean(l);
});

test('保存した議事録のページへ移ると消え、録音中のタブに戻ると出る。商談の議事録には出ない', T, async () => {
  const list = [{ id: 'pa1', title: titleAt('2026-12-24T01:00:00.000Z'), date: '2026-12-24', createdAt: '2026-12-24T01:00:00.000Z' }];
  const page = { ...list[0], durationSec: 60, blocks: [], memo: '', meetingType: 'sales', typeAuto: false };
  const l = await open({ type: 'sales', ret: { pagesSearch: () => list, pagesList: () => list, pageGet: () => ({ page: structuredClone(page), segments: [] }) } });
  assert.deepStrictEqual(view(l), SIDE);
  $(l, 'plist').querySelectorAll('.pitem')[0].click(); await l.settle();
  assert.deepStrictEqual(view(l), NONE);
  l.fire('onShowLive'); await l.settle();
  assert.deepStrictEqual(view(l), SIDE);
  assert.deepStrictEqual(guards(l), [[true, false], [false, false], [true, false]]);
  clean(l);
});
