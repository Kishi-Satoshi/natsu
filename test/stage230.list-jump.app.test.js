/*
 * stage230.list-jump.app.test.js — 長い一覧の捲り（計画 docs/plans/2026-12-27-list-jump.md・D251）
 * stage160.app.test.js と同じく、最小 DOM の上で app.html を走らせ、表の命令は一時の DB に本当に通す（openDb は同じ形の写し）。
 * 別のファイルなのは、1000 行の DB をいくつも開くので、stage160 に足すと変異確認の子のヒープの上限を越えるため。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { load } = require('./helpers/simrun.js');
const { tmpDb } = require('./helpers/dbtmp');
const { parseHTML, Element } = require('./helpers/simdom');
const S = require('./helpers/simcss');
const core = require('../src/db/core');
const ops = require('../src/db/ops');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const HTML = fs.readFileSync(APP, 'utf8');
const PRE = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 60000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);
let clock = Date.parse('2026-11-08T01:00:00.000Z');
const ctx = { now: () => new Date(clock), labels: {} };
let txn = 0;

// 本物の preload を vm で動かし、DB の口（MessagePort）の代わりに core.call へ送る（答えは次の番で返す: 本物と同じく非同期）
function realPreload(db, onStep) {
  const exposed = {}; const on = {}; let uuid = 0;
  const electron = { contextBridge: { exposeInMainWorld: (k, v) => { exposed[k] = v; } }, ipcRenderer: { on: (ch, fn) => { on[ch] = fn; }, invoke: async () => ({}), send: () => {} } };
  vm.runInNewContext(PRE, { require: () => electron, crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` }, setTimeout, clearTimeout, console, Promise });
  const port = {
    onmessage: null, addEventListener() {}, start() {}, close() {},
    postMessage(m) {
      const msg = structuredClone(m);
      setImmediate(() => {
        clock += 1000;
        const r = core.call(db, { role: 'app', cmd: msg.cmd, args: msg.args, tx: msg.tx }, ctx);
        port.onmessage({ data: r.ok ? { id: msg.id, ok: true, result: r.result, changed: Boolean(r.changed || r.dupChanged) } : { id: msg.id, ok: false, code: r.code } });
      });
    },
  };
  on['db:port']({ ports: [port] });
  exposed.koeApp.onEditStep(onStep);
  return exposed.koeApp;
}
// preload の呼び口のうち DB へ送るもの（dbCall を呼ぶもの）
const DB_APIS = [...PRE.matchAll(/^ {2}(\w+): \([^)]*\) => dbCall\(/gm)].map((m) => m[1]);

// 見本のデータベース: 題名・テキスト・数値・チェック・作成日時の列と 3 行
async function openDb(o = {}) {
  const t = tmpDb();
  const { db } = t.open();
  const call = (cmd, args) => {
    clock += 1000;
    const r = core.call(db, { role: 'app', cmd, args, tx: `a:dv1-${String(++txn).padStart(6, '0')}` }, ctx);
    if (!r.ok) throw new Error(`${cmd}: ${r.code}`);
    return r.result;
  };
  const id = call('db.create', {}).id;
  const c1 = call('col.add', { db: id, type: 'text', name: 'メモ' }).col.id;
  const c2 = call('col.add', { db: id, type: 'number', name: '金額' }).col.id;
  const c3 = call('col.add', { db: id, type: 'check', name: '済み' }).col.id;
  const c4 = call('col.add', { db: id, type: 'ctime', name: '作った日' }).col.id;
  const rows = [];
  for (const [i, ti] of (o.titles || ['見積もり', '発注', '検収']).entries()) {
    rows.push(call('row.add', { db: id, title: ti, cells: { [c1]: `メモ ${i}`, [c2]: (i + 1) * 100, ...(i === 0 ? { [c3]: true } : {}) } }).id);
  }
  if (o.many) {
    // 1万行（命令を1万回送らずに、行の操作を1回で当てる。並びの鍵は番号の順）
    const list = [];
    // データベースの行の題名（D77 の会議の題名でない）
    for (let i = 0; i < o.many; i += 1) list.push({ op: 'add', id: `rz${i}`, row: ops.rowBlock({ id: `rz${i}`, db: id, ord: `z${String(i).padStart(5, '0')}`, title: `行 ${i}`, cells: { [c1]: `メモ ${i}`, ...(o.manyCells ? o.manyCells(i, { c3 }) : {}) }, by: { c: 'me', u: 'me' }, no: 10 + i, at: new Date(clock).toISOString() }) });
    db.exec('BEGIN'); ops.applyOps(db, list); db.exec('COMMIT');
  }
  const more = o.before ? o.before(call, { id, c1, c2, c3, c4, rows }, db) || {} : {};   // 0.22.2 Task A: 3つ目に DB（役 mcp の行を足す場面のため）
  let L = null;
  const steps = [];
  const K = realPreload(db, (s) => { steps.push(s); if (L) L.fire('onEditStep', s); });
  const returns = { copy: () => true, linkBase: () => 'https://example.invalid/open#p=', openLink: () => true };
  for (const n of DB_APIS) returns[n] = (...a) => K[n](...a);
  Object.assign(returns, o.returns || {});
  const l = await load(APP, { caret: true, returns, ...(o.now !== undefined ? { now: o.now } : {}) });
  L = l;
  Object.assign(l, { K, returns, t, db, call, steps, id, c1, c2, c3, c4, rows, ...more, done: () => t.done() });
  await l.drain();
  l.fire('onPageOpen', id);
  await l.drain(60);
  return l;
}
const box = (l) => $(l, 'pDb');
const scroller = (l) => box(l).querySelector('.dbscroll');
const domRows = (l) => box(l).querySelectorAll('.dbrow');
const dataRows = (l) => domRows(l).filter((r) => r.dataset.id);
const cellOf = (l, rowId, col) => dataRows(l).find((r) => r.dataset.id === rowId).querySelectorAll('.dbcell').find((c) => c.dataset.col === col);
const height = (l, h) => Object.defineProperty(scroller(l), 'clientHeight', { configurable: true, get: () => h });
const scrollTo = async (l, y) => { scroller(l).scrollTop = y; scroller(l).dispatchEvent({ type: 'scroll' }); await l.drain(60); };
const clickEl = async (l, el, n = 80) => { el.dispatchEvent({ type: 'click' }); await l.drain(n); };

// ================================================================ 長い一覧の捲り（計画 docs/plans/2026-12-27-list-jump.md・D251）
// 偽の DOM には配置が無いので、表の箱・上の余白・行の高さから y を計算して返す（hOf: 行の要素 → 高さ）。画面のコードが scrollTop に書いた動きを writes に覚える。
// ブラウザが位置を足す仕組み（スクロールアンカー）は偽の DOM では動かない: 本物の Electron での確かめは tools/shots の SCROLL
const BOX_TOP = 100;
function layout(l, hOf, viewH = 640) {
  const proto = Element.prototype;
  const own = proto.getBoundingClientRect;
  const writes = [];
  const sc = scroller(l);
  let at = 0;
  height(l, viewH);
  Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => at, set: (v) => { writes.push(v - at); at = v; } });
  const rect = (top, h) => ({ top, bottom: top + h, height: h, width: 800, left: 0, right: 800, x: 0, y: top });
  const pads = () => box(l).querySelectorAll('.dbpad').map((p) => parseFloat(p.style.height) || 0);
  proto.getBoundingClientRect = function getBoundingClientRect() {
    if (this === sc) return rect(BOX_TOP, viewH);
    if (!this.classList.contains('dbrow') || !this.parentNode || !this.parentNode.classList.contains('dbbody')) return own.call(this);
    let y = BOX_TOP - at + pads()[0];
    for (const r of this.parentNode.childNodes) { if (r === this) break; y += hOf(r); }
    return rect(y, hOf(this));
  };
  return {
    writes, pads, at: () => at,
    // 利用者の捲り: 画面のコードの書き込みとは数えない
    to: async (y) => { at = y; sc.dispatchEvent({ type: 'scroll' }); await l.drain(60); },
    yOf: (li) => { const r = domRows(l).find((x) => x.dataset.li === String(li)); return r ? r.getBoundingClientRect().top : null; },
    back: () => { proto.getBoundingClientRect = own; },
  };
}
const numOf = (el) => Number(((el.textContent || '').match(/行 (\d+)/) || [])[1]);

test('LJ-1: 一覧の箱はブラウザが位置を足す仕組みを切り、読む前の行は測る前の見積もりと同じ 33px', T, async () => {
  const rules = S.parse(parseHTML(HTML).root.querySelectorAll('style').map((s) => s._raw).join('\n'));
  assert.strictEqual(S.declsFor(rules, '.dbscroll', { at: '' })['overflow-anchor'], 'none');
  assert.strictEqual(S.declsFor(rules, '.dbwait', { at: '' })['min-height'], '33px');
  const l = await openDb({ many: 1000 });
  try {
    height(l, 640);
    await scrollTo(l, 500 * 33);
    assert.strictEqual(dataRows(l)[0].dataset.i, '450');
    assert.strictEqual(box(l).querySelectorAll('.dbpad')[0].style.height, `${450 * 33}px`, '測る前の見積もりが 33px でない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('LJ-2: 測った後の見積もりは、描いた普通の行のいちばん低い高さ（読む前の行は数えない）。覚えた高さを忘れるとき（ビューの切り替えなど）は測り直す', T, async () => {
  const l = await openDb({ many: 1000, before: (call, d) => { call('view.add', { db: d.id, name: '二' }); } });
  let base = 32.8;
  const g = layout(l, (r) => (r.classList.contains('dbwait') ? 20 : numOf(r) % 3 === 1 ? 70 : base));
  // 下の余白 ÷ まだ描いたことのない下の行の数 = 見積もり
  const guess = () => { const rs = domRows(l); return Math.round((g.pads()[1] / (1003 - 1 - Number(rs[rs.length - 1].dataset.li))) * 1000) / 1000; };
  try {
    for (const y of [0, 1500, 3000]) await g.to(y);
    assert.strictEqual(guess(), 32.8);
    base = 45;
    l.fire('onOpenLink', { id: l.id, anchor: 'v:v2' }); await l.drain(200);
    Object.defineProperty(scroller(l), 'clientHeight', { configurable: true, get: () => 640 });
    const h = layout(l, (r) => (r.classList.contains('dbwait') ? 20 : numOf(r) % 3 === 1 ? 70 : base));
    try {
      for (const y of [0, 1500, 3000]) await h.to(y);
      const rs = domRows(l);
      assert.strictEqual(Math.round((h.pads()[1] / (1002 - Number(rs[rs.length - 1].dataset.li))) * 1000) / 1000, 45, 'ビューを替えても前の高さで見積もる');
    } finally { h.back(); }
    // 読む前の行も同じ高さで出す（読めた行に替わっても動かない）
    base = 32.8;
    l.fire('onOpenLink', { id: l.id, anchor: 'v:v1' }); await l.drain(200);
    const k = layout(l, (r) => (r.classList.contains('dbwait') ? 20 : 32.8));
    try {
      await k.to(0);
      const go = k.to(15000);   // 読みの答えを待たずに見る
      const gray = domRows(l).filter((r) => r.classList.contains('dbwait'));
      assert.ok(gray.length > 0, '前提: 読む前の行がある');
      assert.ok(gray.every((r) => r.style.minHeight === '32.8px'), `読む前の行の高さが見積もりと違う: ${gray[0].style.minHeight}`);
      await go;
    } finally { k.back(); }
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { g.back(); l.done(); }
});

test('LJ-3: 並びが同じ描き直しでは、上の行の高さが分かって余白が変わっても、見えていた行が同じ所に残る', T, async () => {
  const l = await openDb({ many: 1000 });
  const g = layout(l, (r) => (numOf(r) % 2 ? 60 : 33));
  try {
    await g.to(0);
    await g.to(12000);
    g.writes.length = 0;
    let painted = 0;
    for (let i = 0; i < 30; i += 1) {
      const y = g.at() - 100;
      const top = domRows(l).find((r) => r.getBoundingClientRect().bottom > BOX_TOP + 100);   // 100px 上へ捲った後も見えている行
      const li = top.dataset.li; const want = g.yOf(li) + 100;
      const first = domRows(l)[0];
      await g.to(y);
      if (domRows(l)[0] !== first) painted += 1;
      assert.ok(Math.abs(g.yOf(li) - want) <= 2, `${i} 回目: 行 ${li} が ${Math.round(g.yOf(li) - want)}px ずれた`);
    }
    assert.ok(painted >= 3, '前提: 描き直していない');
    assert.ok(g.writes.length > 0, '前提: 位置を戻す場面が無い');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { g.back(); l.done(); }
});

test('LJ-4: 高さの揃った行では、捲っても画面が位置を書かない。ずれが 2px 以下なら触らず、2px を超えたら戻す', T, async () => {
  for (const [name, h, wrote] of [['100%', 33, false], ['125%', 32.8, false], ['150%', 32.667, false]]) {
    const l = await openDb({ many: 1000 });
    const g = layout(l, () => h);
    try {
      await g.to(0);
      await g.to(12000);
      for (let i = 0; i < 25; i += 1) await g.to(g.at() - 100);
      assert.strictEqual(g.writes.length > 0, wrote, `${name}: ${g.writes.join(' ')}`);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
  // 同じ並びの描き直し（窓の中の 1 行だけが前と違う高さになる）: 上の行が 2px 高くなっても触らない・3px なら戻す
  for (const [grow, wrote] of [[2, []], [3, [3]]]) {
    const l = await openDb({ many: 1000 });
    const old = new Set();   // 前に描いた行は前の高さのまま
    let more = 0;
    const g = layout(l, (r) => 33 + (r.dataset.li === '45' && !old.has(r) ? more : 0));
    try {
      await g.to(0);
      await g.to(60 * 33);
      g.writes.length = 0;
      for (const r of domRows(l)) old.add(r);
      more = grow;
      await g.to(75 * 33);
      assert.ok(domRows(l)[0].dataset.li !== '0' && Number(domRows(l)[0].dataset.li) <= 45, '前提: 45 行目を描き直している');
      assert.deepStrictEqual(g.writes, wrote, `${grow}px`);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
});

test('LJ-5: 並びが替わった描き直し（中身が変わった・中の検索・ビューの切り替え・サブアイテムを閉じた）では、位置を戻さない', T, async () => {
  // 上の行が背の高い行に替わった（印が変わる）
  {
    const l = await openDb({ many: 300 });
    const g = layout(l, (r) => ((r.textContent || '').includes('直した') ? 90 : 33));
    try {
      await g.to(0);
      await g.to(20 * 33);
      g.writes.length = 0;
      l.call('row.setCell', { db: l.id, id: 'rz3', col: l.c1, value: '直した' });
      l.fire('onPagesUpdated'); await l.drain(120);
      assert.ok(dataRows(l).some((r) => r.textContent.includes('直した')), '前提: 描き直していない');
      assert.deepStrictEqual(g.writes, []);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
  // 中の検索: 印（sig）は同じまま、同じ番号の線が別の行になる
  {
    const l = await openDb({ many: 1000 });
    const g = layout(l, (r) => (/行 \d*7$/.test((r.querySelector('.dbcell') || r).textContent) ? 90 : 33));
    try {
      await g.to(0);
      await g.to(62 * 33);
      const top = Number(domRows(l)[0].dataset.li);
      assert.ok(top > 0 && top < 40, `前提: 頭の近くの窓（${top}）`);
      g.writes.length = 0;
      const q = box(l).querySelector('.dbsearch input');
      q.value = '7'; q.dispatchEvent({ type: 'input' });
      await new Promise((r) => setTimeout(r, 400)); await l.drain(120);
      assert.ok(dataRows(l).length > 0 && dataRows(l).every((r) => r.textContent.includes('7')), '前提: 検索で絞れている');
      assert.strictEqual(g.at(), 0, `検索の後に頭から始まらない: ${g.writes.join(' ')}`);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
  // ビューの切り替え: 新しい表の頭から始まる
  {
    const l = await openDb({ many: 1000, before: (call, d) => { call('view.add', { db: d.id, name: '二' }); } });
    const g = layout(l, (r) => (numOf(r) % 2 ? 60 : 33));
    try {
      await g.to(0);
      await g.to(62 * 45);
      l.fire('onOpenLink', { id: l.id, anchor: 'v:v2' }); await l.drain(200);
      assert.strictEqual(scroller(l).scrollTop, 0);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
  // サブアイテムを閉じた: 印は同じでも、見えていた番号の線が別の行になる
  {
    const l = await openDb({ many: 300, before: (call, d) => {
      call('db.setSub', { db: d.id, on: true });
      call('rel.link', { db: d.id, id: d.rows[0], col: call('db.get', { id: d.id }).sub.kids, ids: [0, 1, 2, 3, 4, 5].map((i) => `rz${i}`) });
    } });
    const kid = (r) => /^rz[0-5]$/.test(r.dataset.id || '');
    const g = layout(l, (r) => (kid(r) ? 60 : 33));
    try {
      await g.to(0);
      const tog = () => cellOf(l, l.rows[0], 'title').querySelector('.dbsubtog');
      if (tog().getAttribute('aria-expanded') !== 'true') await clickEl(l, tog(), 200);
      assert.ok(kid(domRows(l)[3]), '前提: 子が開いている');
      await g.to(33 + 60 * 2 + 10);
      g.writes.length = 0;
      await clickEl(l, tog(), 200);
      assert.ok(!kid(domRows(l)[3]), '前提: 閉じていない');
      assert.deepStrictEqual(g.writes, []);
      assert.deepStrictEqual(l.errors.map(fmt), []);
    } finally { g.back(); l.done(); }
  }
});
