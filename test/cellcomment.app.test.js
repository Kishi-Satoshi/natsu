/*
 * cellcomment.app.test.js — 0.22.3「セルのコメント」の画面（計画 docs/plans/2026-12-17-cellcopy.md の C1〜C4・C14）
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
const cmtBtn = (cell) => cell.querySelector('.dbcmtbtn');
const win = (l) => l.document.body.querySelector('.dbcmtwin');
const field = (l) => win(l).querySelector('textarea');
const type = async (l, text) => { const f = field(l); f.value = text; f.dispatchEvent({ type: 'input' }); await l.drain(20); };
const send = async (l, o = {}) => press(l, field(l), { key: 'Enter', ...o });
const threadsIn = (l, id, col) => l.call('cmt.get', { db: l.id, id, col }).threads;

// ---------------------------------------------------------------- 出る所（C2・C14）
const CMT_ON = ['text', 'number', 'date', 'url', 'email', 'phone', 'select', 'multi', 'status', 'person', 'rel'];
test('CM-2: コメントのボタンを出す列の種類は計画のとおり（TYPES の 23 種が全部どちらかに入る）', () => {
  const off = ['title', 'check', 'ctime', 'mtime', 'cby', 'mby', 'no', 'mdate', 'msum', 'mco', 'mtype', 'secret'];   // 計画 docs/plans/2026-12-28-minutes-columns.md（D254）で意図して変えた: 社名と会議タイプ
  assert.deepStrictEqual([...CMT_ON, ...off].sort(), [...DM.TYPES].sort());
  const m = HTML.match(/const DB_CMT_TYPES = new Set\(\[([^\]]*)\]\)/);
  assert.ok(m, 'app.html に DB_CMT_TYPES が無い');
  assert.deepStrictEqual(m[1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean).sort(), [...CMT_ON].sort());
});

test('CM-2: 値のある人が書く列のセルにコメントのボタン（コピーの左）。題名・チェック・自動の列・空のセルには無い。名前は「コメント」', T, async () => {
  const l = await openDb({ before: withTypes });
  try {
    const r0 = l.rows[0];
    for (const c of [l.c1, l.c2, l.c5, l.c6, l.c8, l.c9, l.c10, l.c11, l.c12, l.c17]) {
      const b = cmtBtn(cellOf(l, r0, c));
      assert.ok(b, `列 ${c} にコメントのボタンが無い`);
      assert.strictEqual(b.getAttribute('aria-label'), 'コメント');
      assert.strictEqual(b.title, 'コメント');
      assert.strictEqual(b.tabIndex, -1);
    }
    const tools = cellOf(l, r0, l.c1).querySelector('.dbtools');
    assert.deepStrictEqual(tools.children.map((x) => x.className), ['dbcmtbtn', 'dbcopy'], 'コメントがコピーの左に無い');
    for (const c of ['title', l.c3, l.c4, l.c13, l.c14, l.c15, l.c16]) assert.ok(cmtBtn(cellOf(l, r0, c)) === null, `列 ${c} にコメントのボタンが出た`);
    for (const c of [l.c5, l.c8, l.c12]) assert.ok(cmtBtn(cellOf(l, l.rows[1], c)) === null, `空のセル ${c} に出た`);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-4・C14: 議事録の表にはコメントのボタンを出さない', T, async () => {
  const l = await openDb({ before: (call, d, db) => { db.prepare("update blocks set attrs = json_set(attrs, '$.role', 'minutes') where id = ?").run(d.id); } });
  try {
    assert.strictEqual(box(l).querySelectorAll('.dbcmtbtn').length, 0, '議事録の表にコメントのボタンが出た');
  } finally { l.done(); }
});

// ---------------------------------------------------------------- 書く（C3・C4）
test('CM-3: ボタンで窓が開き、Enter で送る（cmtAdd の1回）。下線と数が付き、セルの字は変わらない。Shift+Enter・変換中の Enter・空では送らない', T, async () => {
  const l = await openDb();
  try {
    const r0 = l.rows[0];
    await clickEl(l, cmtBtn(cellOf(l, r0, l.c1)), 120);
    assert.ok(win(l), '窓が開かない');
    assert.strictEqual(win(l).parentNode, l.document.body, '窓が body に無い（セルの子にしない）');
    assert.ok(field(l), '書く欄が無い');
    await send(l);
    assert.deepStrictEqual(l.called('cmtAdd'), [], '空で送った');
    await type(l, '数字を確かめる');
    await send(l, { shiftKey: true });
    await send(l, { isComposing: true });
    await send(l, { keyCode: 229 });
    assert.deepStrictEqual(l.called('cmtAdd'), [], 'Shift+Enter か変換中の Enter で送った');
    await send(l); await l.drain(200);
    assert.deepStrictEqual(l.called('cmtAdd').map((c) => c.args), [[l.id, r0, l.c1, '数字を確かめる']]);
    const cell = cellOf(l, r0, l.c1);
    assert.ok(cell.classList.contains('dbcmt'), '下線の印が無い');
    assert.strictEqual(cmtBtn(cell).getAttribute('data-n'), '1');
    assert.strictEqual(cmtBtn(cell).getAttribute('aria-label'), 'コメント 1 件');
    assert.strictEqual(cell.textContent, 'メモ 0', 'セルの字に数が混ざった');
    assert.deepStrictEqual(threadsIn(l, r0, l.c1).map((t) => t.items.map((x) => x.text)), [['数字を確かめる']]);
    assert.ok(win(l), '送った後に窓が閉じた');
    assert.ok(win(l).textContent.includes('数字を確かめる'), '窓に送ったコメントが無い');
    const quotes = win(l).querySelectorAll('.dbcmtquote');
    assert.deepStrictEqual(quotes.map((q) => q.textContent), ['メモ　メモ 0'], 'スレッドに列の名前と書いた時の値の引用が無い（C4・OB17-10）');
    assert.ok(quotes[0].parentNode.classList.contains('dbcmtthread'), '引用がスレッドの中に無い');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-3: Esc と外の押しで窓が閉じる。書きかけはセルごとに覚え、開き直すと戻る（CQ-17）', T, async () => {
  const l = await openDb();
  try {
    const r0 = l.rows[0];
    await clickEl(l, cmtBtn(cellOf(l, r0, l.c1)), 120);
    await type(l, 'かきかけ');
    await press(l, field(l), { key: 'Escape' });
    assert.ok(win(l) === null, 'Esc で閉じない');
    await clickEl(l, cmtBtn(cellOf(l, r0, l.c2)), 120);
    assert.strictEqual(field(l).value, '', '別のセルに書きかけが出た');
    await press(l, field(l), { key: 'Escape' });
    await clickEl(l, cmtBtn(cellOf(l, r0, l.c1)), 120);
    assert.strictEqual(field(l).value, 'かきかけ', '書きかけが戻らない');
    assert.deepStrictEqual(l.called('cmtAdd'), [], '書きかけを送った');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-4: 返信・編集・削除・解決（窓が閉じ、下線と数が消える）・「解決済み n 件」から開き直す', T, async () => {
  const l = await openDb();
  try {
    const r0 = l.rows[0];
    const btn = () => cmtBtn(cellOf(l, r0, l.c1));
    await clickEl(l, btn(), 120);
    await type(l, 'はじめ'); await send(l); await l.drain(200);
    await type(l, 'へんじ'); await send(l); await l.drain(200);
    assert.deepStrictEqual(threadsIn(l, r0, l.c1).map((t) => t.items.map((x) => x.text)), [['はじめ', 'へんじ']], '返信が同じスレッドに入らない');
    // 編集
    const items = () => win(l).querySelectorAll('.dbcmtitem');
    await clickEl(l, items()[1].querySelector('.dbcmtmore'), 60);
    await clickEl(l, items()[1].querySelectorAll('button').find((b) => b.textContent === '編集'), 60);
    const ed = items()[1].querySelector('textarea');
    assert.ok(ed, '編集の欄が無い');
    ed.value = 'へんじ（なおし）'; ed.dispatchEvent({ type: 'input' });
    await press(l, ed, { key: 'Enter' }); await l.drain(200);
    assert.deepStrictEqual(threadsIn(l, r0, l.c1)[0].items.map((x) => x.text), ['はじめ', 'へんじ（なおし）']);
    // 削除
    await clickEl(l, items()[1].querySelector('.dbcmtmore'), 60);
    await clickEl(l, items()[1].querySelectorAll('button').find((b) => b.textContent === '削除'), 200);
    assert.deepStrictEqual(threadsIn(l, r0, l.c1)[0].items.map((x) => x.text), ['はじめ']);
    // 解決
    const ok1 = win(l).querySelector('.dbcmtdone');
    assert.strictEqual(ok1.getAttribute('aria-label'), '解決');
    await clickEl(l, ok1, 200);
    assert.ok(win(l) === null, '解決しても窓が閉じない');
    assert.ok(!cellOf(l, r0, l.c1).classList.contains('dbcmt'), '解決しても下線が残る');
    assert.strictEqual(btn().getAttribute('data-n'), null, '解決しても数が残る');
    assert.strictEqual(threadsIn(l, r0, l.c1)[0].done, true);
    // 開き直す
    await clickEl(l, btn(), 120);
    const shown = win(l).querySelector('.dbcmtresolved');
    assert.strictEqual(shown.textContent, '解決済み 1 件');
    await clickEl(l, shown, 60);
    await clickEl(l, win(l).querySelectorAll('button').find((b) => b.textContent === '開き直す'), 200);
    assert.strictEqual(threadsIn(l, r0, l.c1)[0].done, false);
    assert.ok(cellOf(l, r0, l.c1).classList.contains('dbcmt'), '開き直しても下線が戻らない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-8: 表の Ctrl+Z でコメントが戻り、開いている窓は読み直す', T, async () => {
  const l = await openDb();
  try {
    const r0 = l.rows[0];
    await clickEl(l, cmtBtn(cellOf(l, r0, l.c1)), 120);
    await type(l, 'もどす'); await send(l); await l.drain(200);
    assert.deepStrictEqual(l.steps.map((s) => [s.cmd, s.pageId]), [['cmt.add', l.id]]);
    l.fire('onPagesUpdated'); await l.drain(60);
    await clickEl(l, cellOf(l, l.rows[1], 'title'), 60);
    if (editor(l)) await press(l, editor(l), { key: 'Escape' });
    await press(l, active(l), { key: 'z', code: 'KeyZ', ctrlKey: true }); await l.drain(200);
    assert.deepStrictEqual(threadsIn(l, r0, l.c1), [], 'Ctrl+Z で戻らない');
    assert.ok(!cellOf(l, r0, l.c1).classList.contains('dbcmt'), '戻しても下線が残る');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-2: コメントのあるセルは、値が空でも列をチェックに変えてもコメントのボタンが出る', T, async () => {
  const l = await openDb({ before: (call, d) => {
    call('cmt.add', { db: d.id, id: d.rows[1], col: d.c2, text: 'まだ空' });
    call('row.setCell', { db: d.id, id: d.rows[1], col: d.c2, value: null });
  } });
  try {
    assert.ok(cmtBtn(cellOf(l, l.rows[1], l.c2)), '空のセルのコメントに届かない');
    l.call('col.setType', { db: l.id, col: l.c2, type: 'check' });
    l.fire('onPagesUpdated'); await l.drain(120);
    assert.ok(cmtBtn(cellOf(l, l.rows[1], l.c2)), 'チェックに変えた列のコメントに届かない');
    assert.deepStrictEqual(l.errors.map(fmt), []);
  } finally { l.done(); }
});

test('CM-4: CSS（下線・数は ::after・ボタンは普段隠す）', () => {
  const R = rules();
  assert.match(String(S.declsFor(R, '.dbcell.dbcmt', { at: '' })['text-decoration'] || S.declsFor(R, '.dbcell.dbcmt', { at: '' })['text-decoration-line'] || ''), /underline/, '下線が無い');
  assert.strictEqual(S.declsFor(R, '.dbcmtbtn::after', { at: '' }).content, 'attr(data-n)');
  assert.strictEqual(S.declsFor(R, '.dbcmtbtn', { at: '' }).visibility, 'hidden');
  assert.strictEqual(S.declsFor(R, '.dbcell:hover .dbcmtbtn', { at: '' }).visibility, 'visible');
});
