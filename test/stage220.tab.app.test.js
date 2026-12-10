/*
 * stage220.tab.app.test.js — 0.22.0 NT-1: 議事録をクリックで新しいタブに開く（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 5・T1〜T6・AQ220-9）
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。
 * - 議事録（サイドバーの一覧 pages にあり、種類が blank でも database でもないページ）は、クリックでも Enter でも新しいタブ。同じ議事録のタブがあればそこへ移る。
 * - 白紙のページ・データベース・一覧に無いページ（データベースの行・作った直後・古いリンク）は今のまま（今のタブ）。
 * - 録音が終わったときに録音のタブを議事録に替える（replaceLive）は今のまま（RDY-3 の test/stage130.ready.app.test.js）。
 * - 覚えるタブが 20 を越えたら古い方から捨て、見ているタブは残す（src/winstate.js の keepTabs）。
 * 題名は作った物（titleAt）。実在の人名・社名は使わない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles');
const W = require('../src/winstate');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);

// 最上位に議事録 m1・m2、白紙 b1・b2、データベース d1（作った新しい順）
const AT = (d) => `2026-12-${d}.000Z`;
const ROW = (id, createdAt, o = {}) => ({ id, title: titleAt(createdAt), date: createdAt.slice(0, 10), durationSec: 600, hasSummary: true, createdAt, parentId: null, ord: 'i', ...o });
const LIST = () => [
  ROW('d1', AT('09T05:00:00'), { kind: 'database' }),
  ROW('b2', AT('09T04:00:00'), { kind: 'blank' }),
  ROW('m2', AT('09T03:00:00')),
  ROW('b1', AT('09T02:00:00'), { kind: 'blank' }),
  ROW('m1', AT('09T01:00:00')),
];
const PAGE = (id) => {
  const p = LIST().find((x) => x.id === id);
  const kind = p ? p.kind : 'blank';   // 一覧に無いページ（zz1）は白紙として返す
  return { page: { id, title: p ? p.title : '', date: '2026-12-09', createdAt: AT('09T00:00:00'), durationSec: 600, blocks: [], memo: '', meetingType: 'general', ...(kind ? { kind } : {}) }, segments: [] };
};
async function boot() {
  const l = await load(APP, { returns: { pagesSearch: () => LIST(), pageGet: (id) => PAGE(id) } });
  await l.drain();
  return l;
}
const rowOf = (l, id) => $(l, 'plist').querySelectorAll('.pitem').find((r) => r.dataset.pid === id);
const tabKeys = (l) => $(l, 'tabbar').querySelectorAll('.tabitem').map((t) => t.dataset.key);
const activeKey = (l) => { const t = $(l, 'tabbar').querySelectorAll('.tabitem').find((x) => x.classList.contains('active') || x.getAttribute('aria-selected') === 'true'); return t ? t.dataset.key : ''; };
const click = async (l, id) => { rowOf(l, id).dispatchEvent({ type: 'click' }); await l.drain(); };
const enter = async (l, id) => { const r = rowOf(l, id); r.focus(); l.key({ key: 'Enter' }, r); await l.drain(); };

test('NT-1: サイドバーで議事録を押すと新しいタブ（白紙のタブを残す）。同じ議事録をもう一度押すとそのタブへ移り、タブは増えない', T, async () => {
  const l = await boot();
  await click(l, 'b1');
  assert.deepStrictEqual(tabKeys(l), ['page:b1']);
  await click(l, 'm1');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:m1'], '議事録を押して新しいタブに開かない（今のタブを置き換えた）');
  assert.strictEqual(activeKey(l), 'page:m1', '新しいタブへ移らない');
  await click(l, 'm2');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:m1', 'page:m2']);
  await click(l, 'm1');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:m1', 'page:m2'], '同じ議事録のタブを足した');
  assert.strictEqual(activeKey(l), 'page:m1', '同じ議事録のタブへ移らない');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('NT-1: 白紙のページとデータベースは今のまま（今のタブで開く）。議事録を見ているときに白紙を押すと、今のタブが白紙に替わる', T, async () => {
  const l = await boot();
  await click(l, 'b1');
  await click(l, 'b2');
  assert.deepStrictEqual(tabKeys(l), ['page:b2'], '白紙のページが新しいタブで開いた');
  await click(l, 'd1');
  assert.deepStrictEqual(tabKeys(l), ['page:d1'], 'データベースが新しいタブで開いた');
  await click(l, 'm1');
  await click(l, 'b1');
  assert.deepStrictEqual(tabKeys(l), ['page:d1', 'page:b1'], '白紙のページの開き方が変わった（今のタブ＝議事録のタブを置き換える）');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('NT-1: キーボードの Enter でも議事録は新しいタブ（白紙は今のタブ）', T, async () => {
  const l = await boot();
  await enter(l, 'b1');
  assert.deepStrictEqual(tabKeys(l), ['page:b1']);
  await enter(l, 'm2');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:m2'], 'Enter で議事録が新しいタブに開かない');
  await enter(l, 'b2');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:b2'], 'Enter で白紙のページの開き方が変わった');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('NT-1（T2）: main が開かせるとき（録音のタブが無い）、議事録は新しいタブ。一覧に無いページは議事録とみなさず今のタブ', T, async () => {
  const l = await boot();
  await click(l, 'b1');
  l.fire('onPageOpen', 'm1'); await l.drain();
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:m1'], '知らせから開いた議事録が今のタブを置き換えた');
  await click(l, 'b2');
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:b2']);
  l.fire('onPageOpen', 'zz1'); await l.drain();
  assert.deepStrictEqual(tabKeys(l), ['page:b1', 'page:zz1'], '一覧に無いページを議事録とみなして新しいタブにした');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('NT-1（T5）: 録音が終わって main が議事録を開かせるとき、録音のタブは今どおり議事録に替える（新しいタブにしない）', T, async () => {
  const ACTIVE = { active: true, finalizing: false, startedAt: Date.now() - 1000, memo: '', meetingType: null, segments: [], pending: 0, pauses: [], cloud: true, prep: null,
    stt: { route: 'cloud', lastTextAt: null, segSec: 15, problem: null } };
  const DONE = { active: false, finalizing: false, memo: '', segments: [], pending: 0, cloud: true, prep: null };
  let st = ACTIVE;
  const l = await load(APP, { returns: { pagesSearch: () => LIST(), pageGet: (id) => PAGE(id), meetingStatus: () => st } });
  await l.drain();
  l.fire('onMeetingUpdate', st); await l.drain();
  assert.ok(tabKeys(l).includes('live'), '録音中のタブが無い（前提）');
  await click(l, 'b1');
  st = DONE;
  l.fire('onMeetingUpdate', st); await l.drain();
  const before = tabKeys(l);
  assert.ok(before.includes('live'), '録音が終わった直後に録音のタブが無い（前提）');
  l.fire('onPageOpen', 'm1'); await l.drain();
  assert.deepStrictEqual(tabKeys(l), before.map((k) => (k === 'live' ? 'page:m1' : k)), '録音のタブを議事録に替えず、新しいタブにした');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('NT-1（T6）: 覚えるタブが 20 を越えたら古い方から捨て、見ているタブは残す', () => {
  assert.strictEqual(W.MAX_TABS, 20);
  const open = Array.from({ length: 23 }, (_, i) => `page:p${i + 1}`);
  const newest = W.keepTabs({ open, active: 'page:p23' }, () => true);
  assert.deepStrictEqual(newest.tabs.open, open.slice(3), '新しい方を捨てた（古い方から捨てない）');
  assert.strictEqual(newest.tabs.active, 'page:p23', 'いちばん新しい（見ている）タブが消えた');
  assert.strictEqual(newest.dropped, 3);
  // 見ているのが古いタブでも残す（その分、次に古いものを捨てる）
  const old = W.keepTabs({ open, active: 'page:p2' }, () => true);
  assert.strictEqual(old.tabs.open.length, 20);
  assert.ok(old.tabs.open.includes('page:p2'), '見ているタブを捨てた');
  assert.strictEqual(old.tabs.active, 'page:p2');
  assert.deepStrictEqual(old.tabs.open, ['page:p2', ...open.slice(4)], '残し方が違う（見ているタブ＋新しい19）');
  // 20 以下は今のまま
  const few = W.keepTabs({ open: open.slice(0, 5), active: 'page:p1' }, () => true);
  assert.deepStrictEqual(few.tabs.open, open.slice(0, 5));
});
