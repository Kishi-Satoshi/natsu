/*
 * stage237.select.app.test.js — 文字起こしの選択（D260）: 文は押したときだけ直せる欄・Ctrl+A は開いているタブの中身だけ・コピーは［コピー］と同じ形
 * 選びの端の本物の動き（最後の文まで引いて選べる）は偽の DOM では見られない。本物の Chromium で確かめた（計画の「試作で確かめたこと」）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const PRELOAD = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
const T = { timeout: 10000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const clone = (x) => JSON.parse(JSON.stringify(x));
const LONG = '一つ目の文です。二つ目の文です。三つ目です。';
const SEGS = [
  { id: 's1', atMs: 0, durationMs: 60000, text: LONG, src: 'loopback', parts: [{ ms: 0, at: 0 }, { ms: 20000, at: 8 }, { ms: 40000, at: 16 }] },
  { id: 's2', atMs: 65000, durationMs: 3000, text: 'はい、分かりました', src: 'mic' },
  { id: 's3', atMs: 70000, durationMs: 3000, text: '', src: 'mic' },
  { id: 's4', atMs: 80000, durationMs: 3000, text: '終わります' },
];
const ALL = ['[0:00] 相手: 一つ目の文です。', '[0:20] 相手: 二つ目の文です。', '[0:40] 相手: 三つ目です。', '[1:05] 自分: はい、分かりました', '[1:20] 終わります'].join('\n');
const TITLE = titleAt('2026-10-25T01:00:00.000Z');
const PAGE = { id: 'pa1', title: TITLE, date: '2026-10-25', createdAt: '2026-10-25T01:00:00.000Z', durationSec: 120, blocks: [{ id: 'b1', type: 'bullet', text: '要点の文', cites: [] }], memo: 'メモの文', summaryError: '' };
const $ = (l, id) => l.document.getElementById(id);
const segs = (l) => $(l, 'pScript').children.filter((e) => e.classList.contains('seg'));
const txt = (l, i) => segs(l)[i].querySelector('.txt');
const calls = (l, n) => l.called(n).map((c) => c.args);

/** 選びの台: now は「全部選んだ箱」か null、rows は一部の選びの行、some は選んだ文字があるか */
async function open(o = {}) {
  let list = clone(o.segs || SEGS);
  const st = { now: null, part: null, some: false, picks: [] };
  const l = await load(APP, {
    preloadSrc: PRELOAD, caret: true,
    paneSel: { all: (b) => { st.now = b; st.some = true; st.picks.push(b.id); }, isAll: (b) => st.now === b, empty: () => !st.some, rows: () => (st.part ? st.part(l) : null) },
    copySel: { take: () => (st.some ? { text: '画面の文字', html: '<b>画面の文字</b>', editable: false } : null), remove: () => { st.removed = true; } },
    returns: {
      pageGet: (id) => ({ page: { ...clone(PAGE), ...(o.page || {}), id }, segments: clone(list) }),
      segmentUpdate: (pid, sid, patch) => {
        list = list.map((s) => { if (s.id !== sid) return s; const n = { ...s, text: patch.text }; delete n.parts; return n; });
        return { page: clone(PAGE), segments: clone(list) };
      },
      copyRows: () => ({ ok: true }), copy: () => true, ...(o.returns || {}),
    },
  });
  if (!o.closed) { l.fire('onPageOpen', 'pa1'); await l.drain(); $(l, 'paneBtnScript').onclick(); await l.drain(); }
  l.st = st;
  return l;
}
const key = (l, k, o = {}, at = l.document.body) => l.key({ type: 'keydown', key: k, code: /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : k, ...o }, at);
const ctrlA = (l, o = {}) => key(l, 'a', { ctrlKey: true, ...o });
const press = (l, i) => { const t = txt(l, i); t.focus(); t.dispatchEvent({ type: 'focus' }); t.dispatchEvent({ type: 'click' }); return t; };
const leave = (t) => { t.blur(); t.dispatchEvent({ type: 'blur' }); };
const copy = (l, type = 'copy') => l.key({ type }, l.document.body);

test('SL-1: 描いた直後の文は書ける欄でない（選びが最後の文まで届く）。押すと書ける欄になり、抜けると戻る', T, async () => {
  const l = await open();
  assert.deepStrictEqual(segs(l).map((_, i) => txt(l, i).contentEditable), Array(6).fill('false'));
  assert.deepStrictEqual([txt(l, 3).tabIndex, txt(l, 3).getAttribute('role')], [0, 'textbox']);
  const t = press(l, 3);
  assert.strictEqual(t.contentEditable, 'true');
  assert.ok(segs(l)[3].classList.contains('editing'));
  t.textContent = 'はい、直しました';
  leave(t); await l.drain();
  assert.deepStrictEqual(calls(l, 'segmentUpdate'), [['pa1', 's2', { text: 'はい、直しました' }]]);
  assert.strictEqual(t.contentEditable, 'false');
  assert.ok(!segs(l)[3].classList.contains('editing'));
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('SL-2: 文ごとに分かれた行を引いて選び、外へ移っても保存しない（区間の文を1文に削らない）', T, async () => {
  const l = await open();
  const t = txt(l, 1);
  l.st.some = true;
  t.focus(); t.dispatchEvent({ type: 'focus' }); t.dispatchEvent({ type: 'click' });
  assert.strictEqual(t.contentEditable, 'false', '引いて選んだだけで直し始めた');
  leave(t); await l.drain();
  assert.deepStrictEqual(calls(l, 'segmentUpdate'), []);
  assert.strictEqual(t.textContent, '二つ目の文です。');
});

test('SL-2b: 全部選んだ後に文を押しただけなら、1回でその所から直せる。Shift を押しながらなら選びを伸ばすだけ', T, async () => {
  const l = await open();
  ctrlA(l);
  const t = txt(l, 3); l.caret.point(t, 5); t.focus();
  t.dispatchEvent({ type: 'mousedown', clientX: 10, clientY: 10 });
  t.dispatchEvent({ type: 'click', clientX: 10, clientY: 10, detail: 1, shiftKey: true });
  t.dispatchEvent({ type: 'click', clientX: 60, clientY: 10, detail: 1 });
  assert.strictEqual(t.contentEditable, 'false', '選んだだけで直し始めた');
  t.dispatchEvent({ type: 'click', clientX: 11, clientY: 10, detail: 1 });
  assert.strictEqual(t.contentEditable, 'true');
  assert.deepStrictEqual(l.caret.get(t), [5, 5]);
});

test('SL-3: Tab で移ると直せる。ほかの理由のフォーカス（窓の切り替え）では直し始めず、Enter で直せる', T, async () => {
  const l = await open();
  const t = txt(l, 3);
  t.focus(); t.dispatchEvent({ type: 'focus' });
  assert.strictEqual(t.contentEditable, 'false');
  t.dispatchEvent({ type: 'keydown', key: 'Escape' });
  t.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: true });
  assert.strictEqual(t.contentEditable, 'false');
  t.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.strictEqual(t.contentEditable, 'true');
  leave(t);
  key(l, 'Tab');
  t.focus(); t.dispatchEvent({ type: 'focus' });
  assert.strictEqual(t.contentEditable, 'true');
  leave(t);
  key(l, 'Tab', { altKey: true });
  t.focus(); t.dispatchEvent({ type: 'focus' });
  assert.strictEqual(t.contentEditable, 'false', 'Alt+Tab で戻って直し始めた');
});

test('SL-4: 直している途中で窓が外れたら保存し、戻ると続きを直せる', T, async () => {
  const l = await open();
  const t = press(l, 3);
  l.caret.set(t, 4);
  t.textContent = 'はい、分かった';
  t.dispatchEvent({ type: 'blur' }); await l.drain();   // 窓が外れてもフォーカスの要素は替わらない
  assert.strictEqual(calls(l, 'segmentUpdate').length, 1);
  assert.strictEqual(t.contentEditable, 'false');
  t.dispatchEvent({ type: 'focus' });
  assert.strictEqual(t.contentEditable, 'true');
  assert.deepStrictEqual(l.caret.get(t), [4, 4]);
});

test('SL-5: 文ごとの行を押すと区間の全文を直し、カーソルはその文の中の押した所', T, async () => {
  const l = await open();
  const t = txt(l, 1);
  t.focus(); l.caret.set(t, 3); t.dispatchEvent({ type: 'click' });
  assert.strictEqual(t.textContent, LONG);
  assert.deepStrictEqual(l.caret.get(t), [11, 11]);
  assert.deepStrictEqual(segs(l).map((e) => e.hidden === true), [true, false, true, false, false, false]);
});

test('SL-6: ページを替える前の確定（flushEdits）は、直している文を保存する', T, async () => {
  const l = await open();
  const t = press(l, 3);
  t.blur = () => t.dispatchEvent({ type: 'blur' });
  t.textContent = '替える前の文';
  l.fire('onPageOpen', 'pa2'); await l.drain();
  assert.deepStrictEqual(calls(l, 'segmentUpdate'), [['pa1', 's2', { text: '替える前の文' }]]);
});

test('SL-7: Ctrl+A は開いているタブの中身だけを選ぶ（3つのタブとも）', T, async () => {
  const l = await open();
  for (const [btn, box] of [['paneBtnScript', 'pScript'], ['paneBtnNote', 'pNote'], ['paneBtnMemo', 'pMemo']]) {
    $(l, btn).onclick(); l.st.picks.length = 0;
    assert.strictEqual(ctrlA(l).defaultPrevented, true, box);
    assert.deepStrictEqual(l.st.picks, [box]);
  }
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('SL-8: Ctrl+A は入力欄・書ける欄・変換中・ほかの修飾キー・設定・小さな窓・白紙のページでは手を出さない', T, async () => {
  const l = await open();
  const none = (what, o) => { l.st.picks.length = 0; assert.strictEqual(ctrlA(l, o).defaultPrevented, false, what); assert.deepStrictEqual(l.st.picks, [], what); };
  none('変換中', { isComposing: true });
  none('Shift', { shiftKey: true });
  none('Alt', { altKey: true });
  l.document.body.onkeydown = (ev) => ev.preventDefault(); l.st.picks.length = 0; ctrlA(l); assert.deepStrictEqual(l.st.picks, [], 'ほかの受け口が受けた後'); l.document.body.onkeydown = null;
  $(l, 'pTitle').focus(); none('題名');
  $(l, 'pTitle').blur();
  $(l, 'setSearch').focus(); none('入力欄'); $(l, 'setSearch').blur();
  $(l, 'tabBtnSettings').dispatchEvent({ type: 'click' }); await l.drain(); none('設定');
  const b = await open({ page: { kind: 'blank' } });
  assert.strictEqual(ctrlA(b).defaultPrevented, false, '白紙のページ');
  const c = await open({ closed: true });
  assert.strictEqual(ctrlA(c).defaultPrevented, false, 'ページが無い');
});

test('SL-9: 中身が無いときは、窓の全部も選ばない', T, async () => {
  const l = await open({ segs: [], page: { blocks: [], memo: '' } });
  for (const b of ['paneBtnScript', 'paneBtnNote', 'paneBtnMemo']) {
    $(l, b).onclick();
    assert.strictEqual(ctrlA(l).defaultPrevented, true, b);
    assert.deepStrictEqual(l.st.picks, [], b);
  }
});

test('SL-10: 直している文では、1回目はその文（既定）、2回目で保存して文字起こしの全部。空の文は1回目で全部', T, async () => {
  const l = await open();
  const t = press(l, 3);
  t.blur = () => { t.constructor.prototype.blur.call(t); t.dispatchEvent({ type: 'blur' }); };
  t.textContent = '直した';
  l.caret.set(t, 0, 1);
  assert.strictEqual(ctrlA(l).defaultPrevented, false);
  l.caret.set(t, 0, 3);
  assert.strictEqual(ctrlA(l).defaultPrevented, true);
  assert.deepStrictEqual(l.st.picks, ['pScript']);
  assert.strictEqual(t.contentEditable, 'false');
  await l.drain();
  assert.deepStrictEqual(calls(l, 'segmentUpdate'), [['pa1', 's2', { text: '直した' }]]);
  const e = press(l, 4);
  e.blur = () => { e.constructor.prototype.blur.call(e); e.dispatchEvent({ type: 'blur' }); };
  l.st.picks.length = 0;
  assert.strictEqual(ctrlA(l).defaultPrevented, true);
  assert.deepStrictEqual(l.st.picks, ['pScript']);
});

test('SL-11: 全部選んでいる間に描き直されたら選び直す。選んでいなければ・メモを書いていれば選ばない', T, async () => {
  const l = await open();
  const again = async () => { l.st.picks.length = 0; l.fire('onPageUpdated', { page: clone(PAGE), segments: clone(SEGS) }); await l.drain(); return l.st.picks.slice(); };
  assert.deepStrictEqual(await again(), []);
  ctrlA(l);
  assert.deepStrictEqual(await again(), ['pScript']);
  $(l, 'pTitle').focus();
  assert.deepStrictEqual(await again(), [], '書いている手を奪った');
  $(l, 'pTitle').blur();
  $(l, 'paneBtnMemo').onclick();
  assert.deepStrictEqual(await again(), [], 'ほかのタブで選び直した');
});

test('SL-12: 別のページへ移ったら、前のページの「全部」は引き継がない', T, async () => {
  const l = await open();
  ctrlA(l); l.st.picks.length = 0;
  l.fire('onPageOpen', 'pa2'); await l.drain(); $(l, 'paneBtnScript').onclick();
  assert.deepStrictEqual(l.st.picks, []);
  copy(l); await l.drain();
  assert.deepStrictEqual(calls(l, 'copyRows'), [['画面の文字', '<b>画面の文字</b>']]);
});

test('SL-13: 全部選んで Ctrl+C は［コピー］と同じ字（3つのタブとも）。切り取りは何も写さず消さない', T, async () => {
  const l = await open();
  const menu = async () => { const n = l.called('copy').length; $(l, 'pActs').querySelectorAll('button').find((b) => b.textContent === 'コピー').dispatchEvent({ type: 'click' }); await l.drain(); return l.called('copy')[n].args[0]; };
  for (const b of ['paneBtnScript', 'paneBtnNote', 'paneBtnMemo']) {
    $(l, b).onclick(); ctrlA(l);
    const n = l.called('copyRows').length;
    assert.strictEqual(copy(l, 'cut').defaultPrevented, false); await l.drain();
    assert.strictEqual(l.called('copyRows').length, n, '切り取りで写した');
    assert.strictEqual(copy(l).defaultPrevented, true); await l.drain();
    const got = l.called('copyRows')[n].args;
    assert.deepStrictEqual(got, [await menu(), ''], b);
    if (b === 'paneBtnScript') assert.strictEqual(got[0], ALL);
  }
  assert.ok(!l.st.removed);
});

test('SL-14: 文字起こしの一部を選んだコピーは1発言1行。選びに入った時刻と札だけを付け、空・待ちの行は写さない。1つの文の中だけなら今のまま', T, async () => {
  const l = await open();
  l.st.some = true;
  const last = async () => { copy(l); await l.drain(); return calls(l, 'copyRows').pop(); };
  l.st.part = (x) => { const s = segs(x); return [{ el: s[2], at: false, tag: false, text: 'つ目です。' }, { el: s[3], at: true, tag: true, text: 'はい、分かりました' }, { el: s[4], at: true, tag: true, text: '' }, { el: s[5], at: true, tag: false, text: '終わ' }]; };
  assert.deepStrictEqual(await last(), ['つ目です。\n[1:05] 自分: はい、分かりました\n[1:20] 終わ', '']);
  l.st.part = (x) => [{ el: segs(x)[3], at: false, tag: false, text: '分かり' }];
  assert.deepStrictEqual(await last(), ['画面の文字', '<b>画面の文字</b>']);
  l.st.part = (x) => [{ el: segs(x)[3], at: true, tag: false, text: '' }];
  assert.deepStrictEqual(await last(), ['画面の文字', '<b>画面の文字</b>'], '時刻だけの選び');
});

test('SL-15: 録音中のページでも、Ctrl+A とコピーが効く（文字起こし中の行は写さない）。新しい行が届いても選び直す', T, async () => {
  const seg = (n, x) => ({ id: `s${n}`, atMs: n * 1000, durationMs: 1000, text: `発言${n}`, src: 'mic', ...x });
  const live = (list) => ({ active: true, startedAt: Date.now(), pausedMs: 0, segments: list, memo: '', stt: { route: 'cloud', segSec: 30 } });
  const l = await open({ closed: true, returns: { meetingStatus: () => ({ active: false, segments: [] }) } });
  l.fire('onMeetingUpdate', live([])); await l.drain();
  $(l, 'paneBtnScript').onclick();
  assert.strictEqual(ctrlA(l).defaultPrevented, true);
  assert.deepStrictEqual(l.st.picks, [], '発言が無いのに選んだ');
  l.fire('onMeetingUpdate', live([seg(1), seg(2, { text: '', pending: true })])); await l.drain();
  ctrlA(l); l.st.picks.length = 0;
  l.fire('onMeetingUpdate', live([seg(1), seg(2)])); await l.drain();
  assert.deepStrictEqual(l.st.picks, ['pScript']);
  l.fire('onMeetingUpdate', live([seg(1), seg(2), seg(3, { text: '', pending: true })])); await l.drain();
  copy(l); await l.drain();
  assert.deepStrictEqual(calls(l, 'copyRows').pop(), ['[0:01] 自分: 発言1\n[0:02] 自分: 発言2', '']);
  l.st.now = null;
  l.st.part = (x) => segs(x).map((el) => ({ el, at: true, tag: true, text: [...el.children].pop().textContent }));
  copy(l); await l.drain();
  assert.deepStrictEqual(calls(l, 'copyRows').pop(), ['[0:01] 自分: 発言1\n[0:02] 自分: 発言2', ''], '待ちの行の「…」を写した');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
