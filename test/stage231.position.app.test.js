/*
 * stage231.position.app.test.js — 「聞くこと」の欄の位置と［会議の準備をする］（計画 docs/plans/2026-12-28-asks-position.md）。項目はどれも作り話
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
const MD = require('../src/memoDoc');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const GROUPS = [{ name: '果物', items: [{ name: 'りんごの数', ex: '' }, { name: 'みかんの色', ex: '' }] }];
const BANTC = memoTypes.MEMO_TYPES.bantc; const REPORT = memoTypes.MEMO_TYPES.report;
const $ = (l, id) => l.byId.get(id);
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const clean = (l) => assert.deepStrictEqual(l.errors.map((e) => (e && e.stack) || String(e)), []);

// main の代わり。区画は 0〜height、枠の上の端は card（送った分だけ上へ動く）
async function open({ prep = false, type = null, width = 1000, height = 800, card = 400, memo = '', memoDoc = null, keys, ret = {} } = {}) {
  const m = { type, active: false, stopping: false, finalizing: false, memo, memoDoc, sets: [], card, height, asks: true };
  const now = () => ({ memo: m.memo, ...(m.memoDoc ? { memoDoc: m.memoDoc } : {}), meetingType: m.type });
  const st = () => ({ active: m.active, stopping: m.stopping, finalizing: m.finalizing, startedAt: Date.now() - 60000, segments: [], pauses: [], cloud: true, ...(keys ? { attendKeys: keys } : {}), ...now(),
    prep: prep && !m.active ? now() : null, stt: { route: 'cloud', lastTextAt: null, segSec: 15, problem: null } });
  const l = await load(APP, { caret: true, returns: {
    meetingTypes: () => lib.typesForView(), memoTypes: () => memoTypes.listMemoTypes(), meetingStatus: st, meetingPrepare: () => ({ ok: true }),
    meetingSetMemo: (d) => { m.sets.push(d); if (Array.isArray(d)) { m.memoDoc = MD.validateMemoDoc(d); m.memo = MD.memoPlain(m.memoDoc); } return true; },
    meetingSetType: (key) => { m.type = key === 'auto' ? null : key; return { ok: true, meetingType: m.type }; },
    asksGet: () => (m.type && m.asks ? { type: m.type, groups: GROUPS, done: [], hidden: false } : null), asksSet: () => ({ ok: true }), asksShow: () => ({ ok: true }), ...ret,
  } });
  l.m = m;
  const page = $(l, 'pageWrap'); const box = $(l, 'asks').parentNode; const block = page.querySelector('.mblock');
  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top });
  box.clientWidth = width;
  box.getBoundingClientRect = () => rect(50, 50 + m.height);
  page.getBoundingClientRect = () => rect(50, 50 + m.height);
  block.getBoundingClientRect = () => rect(50 + m.card - page.scrollTop, 3000);
  l.settle = async () => { for (let i = 0; i < 3; i += 1) { await l.drain(); await wait(60); } await l.drain(); };
  l.update = async (o = {}) => { Object.assign(m, o); l.fire('onMeetingUpdate', st()); await l.settle(); };
  l.scroll = async (y) => { page.scrollTop = y; page.dispatchEvent({ type: 'scroll' }); await l.drain(); };
  l.top = () => $(l, 'asks').style.marginTop;
  l.y = () => page.scrollTop;
  l.lifted = () => page.classList.contains('lift');
  if (prep) { $(l, 'mtToggleBtn').click(); await l.settle(); } else await l.update({ active: true });
  return l;
}

test('位置: 横に並ぶ欄の上の端は枠と同じ。送ると追い、枠が隠れたら区画の上の端で止まる。窓の大きさが変わると見直す', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  assert.ok(!$(l, 'asks').hidden);
  assert.strictEqual(l.top(), '400px');
  await l.scroll(150); assert.strictEqual(l.top(), '250px');
  await l.scroll(500); assert.strictEqual(l.top(), '0px');
  await l.scroll(0); l.m.height = 700; l.blurWindow('resize'); await l.settle();
  assert.strictEqual(l.top(), '380px');
  clean(l);
});

test('位置: 欄は 320px より低くしない（枠より上から始める）。区画がもっと低ければ上の端から', T, async () => {
  for (const [height, want] of [[721, '400px'], [719, '399px'], [500, '180px'], [320, '0px'], [200, '0px']]) {
    const l = await open({ prep: true, type: 'sales', height });
    assert.strictEqual(l.top(), want, String(height));
    clean(l);
  }
});

test('位置: 重ねる形には上の余白を付けず、広げて横に並ぶとまた付く', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  const box = $(l, 'asks').parentNode;
  box.clientWidth = 600; l.blurWindow('resize'); await l.settle();
  $(l, 'asksOpen').click(); await l.settle();
  assert.deepStrictEqual([$(l, 'asks').classList.contains('over'), l.top()], [true, '']);
  assert.notStrictEqual($(l, 'asks').style.top, '');
  box.clientWidth = 1000; l.blurWindow('resize'); await l.settle();
  assert.deepStrictEqual([$(l, 'asks').classList.contains('over'), l.top(), $(l, 'asks').style.top], [false, '400px', '']);
  clean(l);
});

test('始めた時: 枠が上の端に来るまで1回だけ送る。区間が届いても・種類を選び直しても送り直さない。終了を押すと枠の下限が外れる', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  assert.deepStrictEqual([l.y(), l.lifted()], [0, false]);
  await l.update({ active: true });
  assert.deepStrictEqual([l.y(), l.lifted(), l.top()], [392, true, '8px']);
  await l.scroll(0); await l.update(); assert.strictEqual(l.y(), 0);
  await pickType(l, 'standup'); await l.settle(); assert.strictEqual(l.y(), 0);
  $(l, 'asks').querySelector('.asksx').click(); await l.settle();
  assert.ok(l.lifted(), '×で閉じた拍子にページが跳ねる');
  $(l, 'asksOpen').click(); await l.settle(); assert.strictEqual(l.y(), 0);
  await l.update({ stopping: true }); assert.strictEqual(l.lifted(), false);
  clean(l);
});

test('始めた時: 種類が決まっていて、いきなり始まっても送る（欄が出るのを待つ）', T, async () => {
  const l = await open({ type: 'sales' });
  assert.deepStrictEqual([l.y(), l.lifted()], [392, true]);
  clean(l);
});

test('始めた時: 出席者の欄が後から描かれて枠が下がるときは、それを待ってから送る', T, async () => {
  let go; const held = new Promise((ok) => { go = ok; });
  const l = await open({ type: 'sales', keys: ['k1'], card: 300, ret: { attendGet: () => held } });
  assert.strictEqual(l.y(), 0);
  l.m.card = 400; go(null); await l.settle();
  assert.deepStrictEqual([l.y(), l.lifted()], [392, true]);
  clean(l);
});

test('始めた時: 自動・重ねる形・項目が無い・字を打っている間は送らない。後から種類を選んでも送らない', T, async () => {
  const auto = await open({ prep: true });
  await auto.update({ active: true }); await pickType(auto, 'sales'); await auto.settle();
  assert.deepStrictEqual([$(auto, 'asks').hidden, auto.y(), auto.lifted()], [false, 0, false]);
  const over = await open({ prep: true, type: 'sales', width: 600 });
  await over.update({ active: true }); assert.strictEqual(over.y(), 0);
  const none = await open({ prep: true, type: 'sales', ret: { asksGet: () => null } });
  await none.update({ active: true }); assert.strictEqual(none.y(), 0);
  const typing = await open({ prep: true, type: 'sales' });
  $(typing, 'pMemo').querySelector('.txt').focus();
  await typing.update({ active: true }); assert.strictEqual(typing.y(), 0);
  typing.document.activeElement.blur(); await typing.update(); assert.strictEqual(typing.y(), 0, '後から送った');
  for (const l of [auto, over, none, typing]) clean(l);
});

test('保存した議事録から録音中のページへ戻ると、もう一度送る。録音の前のページでは送らない', T, async () => {
  const list = [{ id: 'pa1', title: titleAt('2026-12-24T01:00:00.000Z'), date: '2026-12-24', createdAt: '2026-12-24T01:00:00.000Z' }];
  const page = { ...list[0], durationSec: 60, blocks: [], memo: '', meetingType: 'sales', typeAuto: false };
  const ret = { pagesSearch: () => list, pagesList: () => list, pageGet: () => ({ page: structuredClone(page), segments: [] }) };
  const l = await open({ type: 'sales', ret });
  $(l, 'plist').querySelectorAll('.pitem')[0].click(); await l.settle();
  await l.scroll(0);
  l.fire('onShowLive'); await l.settle();
  assert.strictEqual(l.y(), 392);
  const r = await open({ prep: true, type: 'sales', ret });
  $(r, 'plist').querySelectorAll('.pitem')[0].click(); await r.settle();
  r.fire('onShowLive'); await r.settle();
  assert.strictEqual(r.y(), 0);
  clean(l); clean(r);
});

// ---------------------------------------------------------------- ［会議の準備をする］
const btn = (l) => { const r = $(l, 'pMemo').querySelector('.preprow'); return r && !r.hidden ? r : null; };
const press = async (l) => { btn(l).querySelector('button').click(); await l.settle(); };
const rows = (l) => MD.memoPlain(l.m.memoDoc || MD.memoFromText(l.m.memo));
const heads = (t) => `${t.headings.map((h) => `■ ${h.name}`).join('\n\n')}\n`;
const undo = async (l) => { l.key({ key: 'z', code: 'KeyZ', ctrlKey: true }, l.document.activeElement); await l.settle(); };

// ボタンの有る無しは assert.ok で見る（要素を strictEqual(…, null) で比べると、赤いときの報告が要素を丸ごと書き出して 3GB を越え、CI の変異確認の機械が落ちた）
test('ボタン: 種類を選ぶと出て、横にその型の名前。自動では出ず、種類の行の一言が知らせる', T, async () => {
  const l = await open({ prep: true });
  assert.ok(!btn(l), 'ボタンが出ている');
  assert.deepStrictEqual([$(l, 'pTypeLiveHint').hidden, $(l, 'pTypeLiveHint').textContent], [false, '会議の種類を選ぶと、聞くことの一覧と［会議の準備をする］が出ます']);
  await pickType(l, 'sales'); await l.settle();
  assert.deepStrictEqual([btn(l).querySelector('button').textContent, btn(l).querySelector('span').textContent], ['会議の準備をする', `${BANTC.label}の見出しが、メモに入ります`]);
  await pickType(l, 'review'); await l.settle();
  assert.strictEqual(btn(l).querySelector('span').textContent, `${REPORT.label}の見出しが、メモに入ります`);
  assert.deepStrictEqual(l.m.sets, [], '選んだだけでメモに触った');
  await pickType(l, ''); await l.settle();
  assert.ok(!btn(l), 'ボタンが出ている');
  clean(l);
});

test('押すと、空のメモに見出し3の行が1つの送りで入り、最初の見出しの下にカーソル。ボタンは消え、Ctrl+Z の1回で戻ってまた出る', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  await press(l);
  assert.strictEqual(l.m.sets.length, 1);
  assert.strictEqual(rows(l), heads(BANTC));
  const doc = l.m.memoDoc;
  assert.deepStrictEqual(doc.map((b) => [b.type, b.level]).slice(0, 3), [['heading', 3], ['paragraph', undefined], ['heading', 3]]);
  assert.deepStrictEqual([doc.length, doc[doc.length - 1].text], [BANTC.headings.length * 2, '']);
  assert.strictEqual(l.document.activeElement.closest('.blk').dataset.id, doc[1].id);
  assert.ok(!btn(l), 'ボタンが出ている');
  await undo(l);
  assert.strictEqual(rows(l), '');
  assert.ok(btn(l));
  clean(l);
});

test('字があれば消さずに下へ足す。打ちかけの字も残る。録音中でも同じ', T, async () => {
  for (const prep of [true, false]) {
    const l = await open({ prep, type: 'sales', memo: '来週の話' });
    const t = $(l, 'pMemo').querySelector('.txt');
    t.focus(); t.textContent = '来週の話と予算'; t.dispatchEvent({ type: 'input' });
    await press(l);
    assert.strictEqual(rows(l), `来週の話と予算\n\n${heads(BANTC)}`);
    await undo(l);
    assert.strictEqual(rows(l), '来週の話と予算\n');
    clean(l);
  }
});

test('別の型の見出しだけなら置き換え、人の字が1つでもあれば残して足す。その型の見出しが1つでも残っていれば出さない', T, async () => {
  const l = await open({ prep: true, type: 'sales' });
  await press(l);
  await pickType(l, 'review'); await l.settle();
  await press(l);
  assert.strictEqual(rows(l), heads(REPORT));
  await undo(l);
  assert.strictEqual(rows(l), heads(BANTC));
  clean(l);
  const w = await open({ prep: true, type: 'review', memo: `${heads(BANTC)}山田さん` });
  await press(w);
  assert.strictEqual(rows(w), `${heads(BANTC)}山田さん\n\n${heads(REPORT)}`);
  clean(w);
  const one = await open({ prep: true, type: 'sales', memo: `■ ${BANTC.headings[2].name}\nここだけ` });
  assert.ok(!btn(one), 'ボタンが出ている');
  const plain = await open({ prep: true, type: 'sales', memo: BANTC.headings[2].name });
  assert.ok(btn(plain), '見出しでない同じ字で隠れた');
  clean(one); clean(plain);
});

test('続けて2回押しても1組だけ。送りを断られたら何も入らず、ボタンは残る。大きすぎれば知らせる', T, async () => {
  const l = await open({ prep: true, type: 'sales', memo: '前の字' });
  const b = btn(l).querySelector('button'); b.click(); b.click(); await l.settle();
  assert.strictEqual(rows(l), `前の字\n\n${heads(BANTC)}`);
  clean(l);
  const no = await open({ prep: true, type: 'sales', memo: '前の字', ret: { meetingSetMemo: () => false } });
  await press(no);
  assert.ok(btn(no));
  assert.deepStrictEqual($(no, 'pMemo').querySelectorAll('.txt').map((t) => t.textContent), ['前の字']);
  clean(no);
  const big = await open({ prep: true, type: 'sales', memo: Array.from({ length: 1995 }, (_, i) => `行${i}`).join('\n') });
  await press(big);
  assert.strictEqual($(big, 'toast').textContent, '入りきりませんでした（メモは 2,000 行・1MB まで）。');
  assert.deepStrictEqual(big.m.sets, []);
  clean(big);
});

test('最後の行が画像でも、その下に入る', T, async () => {
  const img = { id: 'm1', type: 'image', text: '', media: `${'a'.repeat(64)}.png`, w: 100, h: 80, citeState: 'manual' };
  const l = await open({ prep: true, type: 'sales', memo: MD.memoPlain([img]), memoDoc: [img] });
  await press(l);
  assert.deepStrictEqual([l.m.memoDoc[0].type, l.m.memoDoc.filter((b) => b.type === 'heading').length], ['image', BANTC.headings.length]);
  clean(l);
});

test('保存した議事録のメモにはボタンが無い', T, async () => {
  const list = [{ id: 'pa1', title: titleAt('2026-12-24T01:00:00.000Z'), date: '2026-12-24', createdAt: '2026-12-24T01:00:00.000Z' }];
  const page = { ...list[0], durationSec: 60, blocks: [], memo: '', meetingType: 'sales', typeAuto: false };
  const l = await open({ type: 'sales', ret: { pagesSearch: () => list, pagesList: () => list, pageGet: () => ({ page: structuredClone(page), segments: [] }) } });
  $(l, 'plist').querySelectorAll('.pitem')[0].click(); await l.settle();
  assert.ok(!btn(l), 'ボタンが出ている');
  clean(l);
});
