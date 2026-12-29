/*
 * cellcopy.app.test.js — 0.22.3「表のセルのホバーで［クリップボードにコピー］」（計画 docs/plans/2026-12-17-cellcopy.md の「決めたこと」1〜12）
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。DB の命令は一時の DB（helpers/dbtmp）に本当に通す（stage160.app.test.js と同じ台）。
 * データベース・列・行の名前は作った物で、実在の人名・社名は使わない。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';   // DV-2 直し（rv46 M8）: ［今日］をその PC の時刻の日で見る（UTC の CI でも、UTC の日と取り違えれば赤）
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
const DM = require('../src/dbModel');
const DV = require('../src/dbView');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const HTML = fs.readFileSync(APP, 'utf8');
const PRE = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 60000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);
// 0.17.0 IV-1（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」）で意図して変えた: ページのアイコンは字でなく描いた絵（.pgi の data-icon。
// 既定は ic:<名前>）。頭にアイコンのある行は「値 字」で見る（意図「議事録・白紙・データベースで違う印」と「行の頭のアイコンと題名」は同じ）
const ico = (el) => { if (!el) return null; const g = el.classList && el.classList.contains('pgi') ? el : el.querySelector('.pgi'); return g ? g.getAttribute('data-icon') : null; };
const lead = (el) => `${ico(el)} ${el.textContent}`;
const MIC = 'ic:mic'; const DOC = 'ic:certification_with_seal'; const TBL = 'ic:table_chart';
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
const grid = (l) => box(l).querySelector('.dbgrid');
const dataRows = (l) => box(l).querySelectorAll('.dbrow').filter((r) => r.dataset.id);
const cellOf = (l, rowId, col) => dataRows(l).find((r) => r.dataset.id === rowId).querySelectorAll('.dbcell').find((c) => c.dataset.col === col);
const press = async (l, el, o) => { const ev = l.key(o, el); await l.drain(60); return ev; };
const editor = (l) => box(l).querySelector('.dbedit');
const active = (l) => l.document.activeElement;
const clickEl = async (l, el, n = 80) => { el.dispatchEvent({ type: 'click' }); await l.drain(n); };
const tabs = (l) => box(l).querySelectorAll('.dbtab');
// 偽の DOM は泡立たないので、押しを親へ順に渡す（stopPropagation で止まる）
const bubbleClick = async (l, el, n = 80) => {
  let stop = false;
  for (let x = el; x && !stop; x = x.parentNode) if (typeof x.onclick === 'function') x.onclick({ type: 'click', target: el, currentTarget: x, preventDefault() {}, stopPropagation() { stop = true; } });
  await l.drain(n);
};
const copyBtn = (cell) => cell.querySelector('.dbcopy');
const rules = () => S.parse(parseHTML(HTML).root.querySelectorAll('style').map((s) => s._raw).join('\n'));
const MAIL = ['someone', 'example.invalid'].join('@');
// 見本: openDb の列に、残りの種類の列を足す（1行目に値）
const withTypes = (call, d) => {
  const add = (type, name, more = {}) => call('col.add', { db: d.id, type, name, ...more }).col.id;
  const c5 = add('select', '優先度');
  const o5 = call('col.setOpts', { db: d.id, col: c5, opts: [{ id: 'o1', name: '高', color: 'red' }] }).col.opts;
  const c6 = add('multi', 'タグ');
  const o6 = call('col.setOpts', { db: d.id, col: c6, opts: [{ id: 'o3', name: '見積', color: 'blue' }] }).col.opts;
  const c7 = add('status', '状態');
  const c8 = add('date', '期日'); const c9 = add('person', '担当'); const c10 = add('url', '資料'); const c11 = add('email', 'メール'); const c12 = add('phone', '電話');
  const c13 = add('no', '番号'); const c14 = add('cby', '作った人'); const c15 = add('mtime', '直した日'); const c16 = add('mby', '直した人');
  const c17 = call('col.add', { db: d.id, type: 'rel', name: 'つなぐ先', target: d.id }).col.id;
  call('row.setCell', { db: d.id, id: d.rows[0], col: c5, value: o5[0].id });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c6, value: [o6[0].id] });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c8, value: { start: '2026-11-04' } });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c9, value: ['経理係'] });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c10, value: 'https://example.com/a' });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c11, value: MAIL });
  call('row.setCell', { db: d.id, id: d.rows[0], col: c12, value: '03-0000-0000' });
  call('rel.link', { db: d.id, id: d.rows[0], col: c17, ids: [d.rows[1]] });
  return { c5, c6, c7, c8, c9, c10, c11, c12, c13, c14, c15, c16, c17 };
};

// ---------------------------------------------------------------- 出る種類（決めたこと 2）
const COPY_ON = ['text', 'number', 'date', 'url', 'email', 'phone', 'no', 'ctime', 'mtime', 'mdate', 'msum', 'mco', 'mtype'];   // 計画 docs/plans/2026-12-28-minutes-columns.md（D254）で意図して変えた: 社名と会議タイプ
const COPY_OFF = ['title', 'check', 'select', 'multi', 'status', 'person', 'cby', 'mby', 'rel', 'secret'];   // secret は自分のボタン（計画 2026-12-26-password）
test('CC-2: コピーのボタンを出す列の種類は計画のとおり（TYPES の 23 種が全部どちらかに入る）', () => {
  assert.deepStrictEqual([...COPY_ON, ...COPY_OFF].sort(), [...DM.TYPES].sort(), 'TYPES のどちらにも入らない種類がある');
  const m = HTML.match(/const DB_COPY_TYPES = new Set\(\[([^\]]*)\]\)/);
  assert.ok(m, 'app.html に DB_COPY_TYPES が無い');
  assert.deepStrictEqual(m[1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean).sort(), [...COPY_ON].sort());
});

// 0.22.3 の下書きの通し（CI run 51217479579 の mutate-3 が runner の shutdown signal）で意図して変えた: 偽の DOM の要素を strictEqual で null と比べない。
// 赤のときに報告が要素をまるごと書き出し、9〜14 GB を使って機械を止めた（変異 cc-types で手元で確かめた）。stage220.hb の hb-settings と同じ直し
test('CC-1〜4: 値のあるセルにだけ［クリップボードにコピー］が出る（題名・チェック・選ぶ列・作成者・リレーション・空のセルには無い）。名前は aria-label と title。セルの字は変わらない', T, async () => {
  const l = await openDb({ before: withTypes });
  try {
    const r0 = l.rows[0];
    const on = [l.c1, l.c2, l.c4, l.c8, l.c10, l.c11, l.c12, l.c13, l.c15];
    const off = ['title', l.c3, l.c5, l.c6, l.c7, l.c9, l.c14, l.c16, l.c17];
    for (const c of on) {
      const b = copyBtn(cellOf(l, r0, c));
      assert.ok(b, `列 ${c} にボタンが無い`);
      assert.strictEqual(b.getAttribute('aria-label'), 'クリップボードにコピー');
      assert.strictEqual(b.title, 'クリップボードにコピー');
      assert.strictEqual(b.tabIndex, -1, 'ボタンが Tab で止まる');
      assert.strictEqual(b.textContent, '', 'ボタンに字が入った（セルの字に混ざる）');
    }
    for (const c of off) assert.ok(copyBtn(cellOf(l, r0, c)) === null, `列 ${c} にボタンが出た`);
    // 2行目の空のセル（テキスト以外の値なし）には出ない
    for (const c of [l.c8, l.c10, l.c11, l.c12]) assert.ok(copyBtn(cellOf(l, l.rows[1], c)) === null, `空のセル ${c} にボタンが出た`);
    // セルの字はボタンを足す前と同じ（見せる字だけ）
    assert.strictEqual(cellOf(l, r0, l.c1).textContent, 'メモ 0');
    assert.strictEqual(cellOf(l, r0, l.c2).textContent, '100');
    assert.strictEqual(cellOf(l, r0, l.c10).textContent, 'https://example.com/a');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-5: ボタンを押すと見せる字を写して「コピーしました」。書き手は開かず、選びも変えない。mousedown は既定の動きを止める。URL のボタンではリンクを開かない', T, async () => {
  const l = await openDb({ before: withTypes });
  try {
    const r0 = l.rows[0];
    const sel = () => box(l).querySelectorAll('.dbcell').filter((c) => c.getAttribute('aria-selected') === 'true').map((c) => c.dataset.col);
    const before = sel();
    const b = copyBtn(cellOf(l, r0, l.c2));
    let stopped = false;
    b.dispatchEvent({ type: 'mousedown', button: 0, preventDefault() { stopped = true; } });
    assert.ok(stopped, 'mousedown の既定の動きを止めない（フォーカスが動く）');
    await bubbleClick(l, b, 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args), [['100']]);
    assert.strictEqual($(l, 'toast').textContent, 'コピーしました');
    assert.ok(!editor(l), 'ボタンを押して書き手が開いた');
    assert.deepStrictEqual(sel(), before, 'ボタンを押して選びが変わった');
    await clickEl(l, copyBtn(cellOf(l, r0, l.c10)), 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args)[1], ['https://example.com/a']);
    assert.deepStrictEqual(l.called('openLink'), [], 'URL のボタンでリンクを開いた');
    await clickEl(l, copyBtn(cellOf(l, r0, l.c8)), 60);
    assert.strictEqual(l.called('copy').map((c) => c.args)[2][0], cellOf(l, r0, l.c8).textContent, '日付は見せる字を写す');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-3: 値を書くとボタンが出て、消すと消える。書き手を Esc で閉じた後もボタンがある', T, async () => {
  const l = await openDb({ before: withTypes });
  try {
    const r1 = l.rows[1];
    assert.ok(copyBtn(cellOf(l, r1, l.c12)) === null, '値の無いセルにボタンが出た');
    l.call('row.setCell', { db: l.id, id: r1, col: l.c12, value: '06-0000-0000' });
    l.fire('onPagesUpdated'); await l.drain(60);
    assert.ok(copyBtn(cellOf(l, r1, l.c12)), '値を書いてもボタンが出ない');
    l.call('row.setCell', { db: l.id, id: r1, col: l.c12, value: null });
    l.fire('onPagesUpdated'); await l.drain(60);
    assert.ok(copyBtn(cellOf(l, r1, l.c12)) === null, '値を消してもボタンが残る');
    await clickEl(l, cellOf(l, r1, l.c1), 60);
    assert.ok(editor(l), '書き手が開かない');
    await press(l, editor(l), { key: 'Escape' });
    assert.ok(copyBtn(cellOf(l, r1, l.c1)), '書き手を閉じた後にボタンが無い');
    await clickEl(l, copyBtn(cellOf(l, r1, l.c1)), 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args), [['メモ 1']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-5: 文字の書き手が開いているときに別のセルのボタンを押すと、書き手は開いたまま写る', T, async () => {
  const l = await openDb({ before: withTypes });
  try {
    const r0 = l.rows[0];
    await clickEl(l, cellOf(l, l.rows[1], l.c1), 60);
    const ed = editor(l);
    assert.ok(ed, '書き手が開かない');
    const b = copyBtn(cellOf(l, r0, l.c2));
    const md = { type: 'mousedown', button: 0 }; b.dispatchEvent(md);
    await clickEl(l, b, 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args), [['100']]);
    assert.ok(editor(l) === ed, '書き手が閉じた');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-7: 写すのに失敗したら「コピーできませんでした」（ボタンと Ctrl+C の両方）', T, async () => {
  const l = await openDb({ returns: { copy: () => { throw new Error('clip busy'); } } });
  try {
    const r0 = l.rows[0];
    await clickEl(l, copyBtn(cellOf(l, r0, l.c1)), 60);
    assert.strictEqual($(l, 'toast').textContent, 'コピーできませんでした');
    $(l, 'toast').textContent = '';
    await clickEl(l, cellOf(l, r0, l.c2), 60);
    await press(l, editor(l), { key: 'Escape' });
    await press(l, active(l), { key: 'c', code: 'KeyC', ctrlKey: true });
    assert.strictEqual($(l, 'toast').textContent, 'コピーできませんでした');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-2（CQ-4）: リレーションのセルの Ctrl+C はチップと同じ字（無題の行も、別のデータベースの行も）を読点でつないで写す', T, async () => {
  const l = await openDb({ titles: ['見積もり', '', '検収'], before: (call, d) => {
    const other = call('db.create', {}).id;
    const far = call('row.add', { db: other, title: '遠くの行' }).id;   // データベースの行の題名（D77 の会議の題名でない）
    const c = call('col.add', { db: d.id, type: 'rel', name: 'つなぐ先', target: d.id }).col.id;
    const c2 = call('col.add', { db: d.id, type: 'rel', name: '外の先', target: other }).col.id;
    call('rel.link', { db: d.id, id: d.rows[0], col: c, ids: [d.rows[1], d.rows[2]] });
    call('rel.link', { db: d.id, id: d.rows[0], col: c2, ids: [far] });
    return { rc: c, rc2: c2 };
  } });
  try {
    const r0 = l.rows[0];
    const chips = (c) => cellOf(l, r0, c).querySelectorAll('.dbrel').map((x) => x.textContent);
    for (const c of [l.rc, l.rc2]) {
      await clickEl(l, cellOf(l, r0, c), 80);
      if (box(l).querySelector('.dbpick')) await press(l, box(l).querySelector('.dbpick input') || active(l), { key: 'Escape' });
      await press(l, active(l), { key: 'c', code: 'KeyC', ctrlKey: true });
      const got = l.called('copy').slice(-1)[0].args[0];
      assert.ok(got.length > 0, 'リレーションのセルが空を写した');
      assert.strictEqual(got, chips(c).join('、'), 'チップの字と違う');
    }
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-8: リストの形でもボタンがセルの右端に重なって出る', T, async () => {
  const l = await openDb({ before: (call, d) => {
    const v = call('view.add', { db: d.id, layout: 'list', name: '一覧' }).view;
    call('view.update', { db: d.id, viewId: v.id, patch: { props: v.props.map((x) => (x.col === d.c2 ? { ...x, show: true } : x)) } });
  } });
  try {
    await clickEl(l, tabs(l)[1], 200);
    assert.ok(grid(l).classList.contains('dblist'));
    const b = copyBtn(cellOf(l, l.rows[0], l.c2));
    assert.ok(b, 'リストにボタンが無い');
    await clickEl(l, b, 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args), [['100']]);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-6: 表が2つのページで、書き手を閉じた後に別の表を触ってから元の表のボタンを押しても写る', T, async () => {
  const l = await openDb({ before: (call) => {
    const P = call('page.create', {}).id;
    const b1 = call('block.insert', { pageId: P, afterBlockId: '', type: 'paragraph' }).blockId;
    const D1 = call('db.create', { parentId: P, inline: b1 }).id;
    const t1 = call('col.add', { db: D1, type: 'text', name: '字' }).col.id;
    const x1 = call('row.add', { db: D1, title: 'いちの行', cells: { [t1]: 'いちの字' } }).id;   // データベースの行の題名（D77 の会議の題名でない）
    const b2 = call('block.insert', { pageId: P, afterBlockId: b1, type: 'paragraph' }).blockId;
    const D2 = call('db.create', { parentId: P, inline: b2 }).id;
    const x2 = call('row.add', { db: D2, title: 'にの行' }).id;   // データベースの行の題名（D77 の会議の題名でない）
    return { P, D1, D2, t1, x1, x2 };
  } });
  try {
    l.fire('onPageOpen', l.P); await l.drain(300);
    const [h1, h2] = $(l, 'pNote').querySelectorAll('.dbhost');
    const cell1 = () => h1.querySelectorAll('.dbrow').find((r) => r.dataset.id === l.x1).querySelectorAll('.dbcell').find((c) => c.dataset.col === l.t1);
    await clickEl(l, cell1(), 80);
    const ed = h1.querySelector('.dbedit');
    assert.ok(ed, '書き手が開かない');
    await press(l, ed, { key: 'Escape' });
    const title2 = h2.querySelectorAll('.dbrow').find((r) => r.dataset.id === l.x2).querySelectorAll('.dbcell').find((c) => c.dataset.col === 'title');
    await clickEl(l, title2, 80);
    const ed2 = h2.querySelector('.dbedit'); if (ed2) await press(l, ed2, { key: 'Escape' });
    await clickEl(l, copyBtn(cell1()), 60);
    assert.deepStrictEqual(l.called('copy').map((c) => c.args), [['いちの字']], '元の表のボタンで写らない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CC-4・CC-8: CSS（セルに位置・普段は隠す・ホバーで見せる・ドロップの線はセルの上・リストの最小の幅）', () => {
  const R = rules();
  assert.strictEqual(S.declsFor(R, '.dbcell', { at: '' }).position, 'relative', 'セルに位置が無い（ボタンが表の右上に重なる）');
  assert.strictEqual(S.declsFor(R, '.dbcopy', { at: '' }).visibility, 'hidden', 'ボタンが普段から見える');
  assert.strictEqual(S.declsFor(R, '.dbcell:hover .dbcopy', { at: '' }).visibility, 'visible', 'ホバーで見えない');
  assert.strictEqual(S.declsFor(R, '.dbtools', { at: '' }).position, 'absolute', 'ボタンの入れ物が重ならずに字を押しのける');
  assert.strictEqual(S.declsFor(R, '.dbrow.dropbefore::before', { at: '' })['z-index'], '1', 'ドロップの線がセルの下に回る');
  assert.ok(S.declsFor(R, '.dblist .dbcell.dbtools1', { at: '' })['min-width'], 'リストのボタン1つのセルに最小の幅が無い');
});
