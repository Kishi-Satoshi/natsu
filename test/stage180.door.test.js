/* stage180.door.test.js — 0.18.0（計画 docs/plans/2026-11-18-180.md）の Claude の書き込みの口（扉）
 *  CW-2（決めたこと 1〜5・8・F230・F231）: DB のプロセスが起動ごとに名前付きパイプ（Linux では一時フォルダのソケットのファイル）と合い言葉を作り、
 *  扉の紙 natsu.door に置く。握手の後の口に役 mcp を付ける。上限・記録・紙の出し入れ。
 *  本物の src/db/server.js をこのプロセスの中で動かし（偽の parentPort）、同じプロセスから net.connect でつなぐ（Windows の CI では本物の名前付きパイプ。
 *  別のプロセス・ELECTRON_RUN_AS_NODE=1 の客は test/stage180.win.test.js）。
 * 会議の題名は titleAt（D77）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const sqlite = require('node:sqlite');
const { MessageChannel } = require('node:worker_threads');
const { tmpData, electronShape } = require('./helpers/dbtmp');
const core = require('../src/db/core');
const D = require('../src/db/door');
const { startServer } = require('../src/db/server');

const T = { timeout: 60000 };
const TOKEN = 'a'.repeat(64);
// 役 mcp の試しの命令（Claude の書く命令は第2部で作る）。mcp.c180w は題名を書く・mcp.c180any は役の表が緩い（app・main も書いた）命令
core.registerForTest({
  'mcp.c180w': { roles: ['mcp'], write: true, args: { id: 'id', title: 'title' }, run:   // D77: 題名を書く試しの命令
    (db, a, ctx) => core.COMMANDS['page.setTitle'].run(db, { id: a.id, title: a.title }, ctx) },
  'mcp.c180any': { roles: ['mcp', 'app', 'main'], write: false, args: {}, run: () => ({ result: 'read' }) },
  'mcp.c180big': { roles: ['mcp'], write: false, args: {}, run: () => ({ result: 'x'.repeat(512 * 1024) }) },   // 大きな答え（読まない客の詰まり: 点検 1）
});

async function waitFor(pred, what, ms = 15000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`待ちきれない: ${what}`);
    await new Promise((res) => setTimeout(res, 10));
  }
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
function boot(d, { network = false, ...opts } = {}) {
  const fromServer = [];
  const parent = electronShape.parent((x) => fromServer.push(x));
  startServer({ parentPort: parent, sqlite, runCheck: async () => 'ok', ...opts });
  parent.emit({ type: 'init', dataDir: d.dataDir, labels: {}, network });
  const clients = [];
  const port = (role) => {
    const ch = new MessageChannel();
    parent.emit({ type: 'port', role }, [electronShape.port(ch.port1)]);
    const c = electronShape.client(ch.port2);
    clients.push(c);
    return c;
  };
  const logs = () => fromServer.filter((x) => x.type === 'log').map((x) => x.line);
  const ready = () => waitFor(() => fromServer.some((x) => x.type === 'ready'), 'ready').then(() => fromServer.find((x) => x.type === 'ready'));
  const stop = async () => {
    parent.emit({ type: 'close' });
    await waitFor(() => fromServer.some((x) => x.type === 'closed'), 'closed');
    for (const c of clients.splice(0)) c.close();
  };
  // 0.18.0 CS-2: main が送る「要約を作っている間」の知らせ（parentPort の { type: 'making', ids }）
  const making = (ids) => parent.emit({ type: 'making', ids });
  // 0.18.0 AQ41: main が送る設定「打ち合わせの質」の知らせ（parentPort の { type: 'quality', setting }）
  const quality = (setting) => parent.emit({ type: 'quality', setting });
  return { port, ready, stop, logs, making, quality };
}
const paperOf = (d) => path.join(d.dataDir, D.DOOR_NAME);
const readPaper = (d) => { try { return fs.readFileSync(paperOf(d), 'utf8'); } catch (_) { return null; } };
async function doorOf(d) {
  await waitFor(() => readPaper(d) !== null, '扉の紙');
  const p = D.parseDoor(readPaper(d));
  assert.ok(p, `扉の紙の形が違う: ${JSON.stringify(readPaper(d))}`);
  return p;
}
// 扉の客（このプロセスから）: 行を溜め、next() は次の1行か、切れたら 'CLOSED'
function dial(pipe) {
  const sock = net.connect({ path: pipe });
  const lines = []; const waiting = []; let buf = ''; let closed = false;
  const give = (l) => { if (waiting.length) waiting.shift()(l); else lines.push(l); };
  sock.setEncoding('utf8');
  sock.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { give(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  sock.on('error', () => {});
  sock.on('close', () => { closed = true; for (const w of waiting.splice(0)) w('CLOSED'); });
  const opened = new Promise((res) => { sock.on('connect', res); sock.on('close', res); });
  return {
    sock, opened,
    isClosed: () => closed,
    send: (x) => { if (!sock.destroyed) sock.write(typeof x === 'string' ? x : `${JSON.stringify(x)}\n`); },
    next: () => (lines.length ? Promise.resolve(lines.shift()) : closed ? Promise.resolve('CLOSED') : new Promise((res) => waiting.push(res))),
    reply: async (id) => { for (;;) { const l = await (lines.length ? Promise.resolve(lines.shift()) : closed ? Promise.resolve('CLOSED') : new Promise((res) => waiting.push(res))); if (l === 'CLOSED') return l; const m = JSON.parse(l); if (m.id === id) return m; } },
    close: () => sock.destroy(),
  };
}
async function hello(d) {
  const p = await doorOf(d);
  const c = dial(p.pipe);
  await c.opened;
  c.send({ hello: p.token, v: 1 });
  return c;
}
const withinMs = (pr, ms) => Promise.race([pr, sleep(ms).then(() => 'TIMEOUT')]);

// ---------------------------------------------------------------- 紙の出し入れ（F230）
test('CW-2・F230: ready の ok の後に natsu.door が3行の形（pipe・token・pid）で書かれ、close で消える。起動の頭で前の紙が消え、newer・failed では書かれない', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  try {
    fs.writeFileSync(paperOf(d), D.doorText({ pipe: D.pipePath(), token: TOKEN, pid: 1 }));   // 前の起動の紙（落ちた跡）
    let s = boot(d);
    try {
      assert.strictEqual((await s.ready()).state, 'ok');
      const p = await doorOf(d);
      assert.notStrictEqual(p.token, TOKEN, '前の起動の紙のまま');
      assert.strictEqual(p.pid, process.pid);
      assert.match(p.pipe, process.platform === 'win32' ? /^\\\\\.\\pipe\\natsu-[0-9a-f]{24}$/ : /natsu-[0-9a-f]{24}\.sock$/);
      assert.match(p.token, /^[0-9a-f]{64}$/);
      assert.deepStrictEqual(fs.readdirSync(d.dataDir).filter((x) => x.startsWith('natsu.door')), ['natsu.door'], '一時ファイルが残った');
    } finally { await s.stop(); }
    assert.strictEqual(readPaper(d), null, 'close で紙が消えない');
    // 新しい版の DB（newer）: 口を開かず紙も書かない。前の紙は起動の頭で消える
    const raw = new sqlite.DatabaseSync(d.file);
    try { raw.exec('pragma user_version = 3'); } finally { raw.close(); }
    fs.writeFileSync(paperOf(d), D.doorText({ pipe: D.pipePath(), token: TOKEN, pid: 1 }));
    s = boot(d);
    try {
      assert.strictEqual((await s.ready()).state, 'newer');
      await sleep(1000);   // 開いていれば紙は数ミリ秒で書かれる（混んだ CI でも見逃さない間）
      assert.strictEqual(readPaper(d), null, 'newer なのに紙がある（前の紙が消えない・扉を開いた）');
    } finally { await s.stop(); }
  } finally { d.done(); }
});

test('CW-2・F230: 使えない DB（failed: 版を上げる前の控えが取れない）では口を開かず紙も書かない', T, async () => {
  const d = tmpData({ pages: 0 });
  d.close();
  const raw = new sqlite.DatabaseSync(d.file);
  try { raw.exec('drop table if exists page_snapshot'); raw.exec('pragma user_version = 1'); } finally { raw.close(); }
  const noBackup = new Proxy(fs, { get: (t, k) => (k === 'mkdirSync'
    ? (p, ...a) => { if (/[\\/]backup$/.test(String(p))) throw Object.assign(new Error('EACCES: 試し'), { code: 'EACCES' }); return t.mkdirSync(p, ...a); }
    : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])) });
  const s = boot(d, { fs: noBackup });
  try {
    assert.strictEqual((await s.ready()).state, 'failed');
    await sleep(1000);
    assert.strictEqual(readPaper(d), null);
  } finally { await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- 握手と役（F231）
test('CW-2・F231: 違う合い言葉・形の違う握手は、答えずにすぐ切る。2 秒（試しでは短くした helloMs）の無言でも切る', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  let s = boot(d, { door: { limits: { helloMs: 5000 } } });
  try {
    await s.ready();
    const p = await doorOf(d);
    for (const [first, what] of [
      [{ hello: 'b'.repeat(64), v: 1 }, '違う合い言葉'],
      [{ hello: p.token, v: 2 }, '形の違う握手'],
      [{ hello: p.token, v: 1, role: 'app' }, '欄の多い握手'],
    ]) {
      const c = dial(p.pipe);
      await c.opened;
      c.send(first);
      c.send({ id: 2, cmd: 'mcp.c180any', args: {} });
      assert.strictEqual(await withinMs(c.next(), 1500), 'CLOSED', `${what}: 切らない・答えた`);
    }
  } finally { await s.stop(); }
  s = boot(d, { door: { limits: { helloMs: 400 } } });
  try {
    await s.ready();
    const quiet = dial((await doorOf(d)).pipe);
    await quiet.opened;
    assert.strictEqual(await withinMs(quiet.next(), 3000), 'CLOSED', '握手の無い無言の口を切らない');
  } finally { await s.stop(); d.done(); }
});

// 点検 1: 握手の前の頼みは、DB のプロセスの役の表に無い口なので動かない（server.js の onRequest も落とす）。扉はその口を切り、後から正しい握手を
// 送っても使わせない（待ち時間でなく、後の頼みに答えが来るかで見る）
test('CW-2・F231・点検 1: 握手の前の頼みは、答えずにすぐ切る（同じ口で後から正しい握手と頼みを送っても答えず・前の頼みも動かない）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d, { door: { limits: { helloMs: 10000 } } });
  try {
    await s.ready();
    const p = await doorOf(d);
    const c = dial(p.pipe);
    await c.opened;
    c.send(`${JSON.stringify({ id: 1, cmd: 'mcp.c180w', args: { id: d.ids[0], title: '握手の前の頼み' }, tx: 'c:c180-pre-1' })}\n${JSON.stringify({ hello: p.token, v: 1 })}\n${JSON.stringify({ id: 2, cmd: 'mcp.c180any', args: {} })}\n`);   // D77
    assert.strictEqual(await withinMs(c.next(), 5000), 'CLOSED', '握手の前の頼みで切らない（後の握手で使えた）');
    assert.ok(s.logs().includes('DB: 書き込みの口 断った（形）'), s.logs().join('\n'));
    assert.ok(!s.logs().some((x) => x.startsWith('DB: 書き込みの口 つないだ')), s.logs().join('\n'));
  } finally { await s.stop(); }
  try {
    assert.strictEqual(d.peek().db.prepare("select count(*) c from oplog where tx = 'c:c180-pre-1'").get().c, 0, '握手の前の頼みが動いた');
  } finally { d.done(); }
});

test('CW-2・F231: 合い言葉が合えば頼みに役 mcp が付き actor は claude（頼みの中で role を書いても変わらない・args.actor は bad-args）。書けたら全部の口に changed', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d);
  try {
    await s.ready();
    const main = s.port('main');
    const seen = []; main.onEvent((e) => seen.push(e));
    const c = await hello(d);
    c.send({ id: 1, cmd: 'mcp.c180w', args: { id: d.ids[0], title: 'Claude が付けた題' }, tx: 'c:c180-000001' });   // 利用者が付け直した題名と同じ扱い（D77）
    const w = await c.reply(1);
    assert.deepStrictEqual([w.ok, w.changed, w.result && w.result.title], [true, true, 'Claude が付けた題']);
    c.send({ id: 2, cmd: 'mcp.c180w', args: { id: d.ids[0], title: '名乗る', actor: 'me' }, tx: 'c:c180-000002' });   // D77
    assert.deepStrictEqual(await c.reply(2), { id: 2, ok: false, code: 'bad-args', retry: false });
    c.send({ id: 3, role: 'app', cmd: 'page.get', args: { id: d.ids[0] } });
    assert.deepStrictEqual(await c.reply(3), { id: 3, ok: false, code: 'forbidden', retry: false }, '頼みの中の role を使った');
    c.send({ id: 4, role: 'main', cmd: 'db.status', args: {} });
    assert.deepStrictEqual(await c.reply(4), { id: 4, ok: false, code: 'forbidden', retry: false });
    c.send('{"id":5,\n');
    assert.deepStrictEqual(JSON.parse(await c.next()), { id: null, ok: false, code: 'bad-args', retry: false });
    c.close();
    await waitFor(() => seen.length > 0, 'changed');
    assert.deepStrictEqual(seen, [{ event: 'changed', pageIds: [d.ids[0]], actor: 'claude' }]);
    const peek = d.peek();
    assert.strictEqual(peek.db.prepare("select actor from oplog where tx = 'c:c180-000001'").get().actor, 'claude');
    assert.strictEqual(peek.db.prepare("select role from oplog where tx = 'c:c180-000001'").get().role, 'mcp');
  } finally { await s.stop(); d.done(); }
});

test('CW-2・F231: 役 mcp が今の命令（page.get・pages.list・page.delete・block.remove・rows.trash・col.remove・db.setLock・meeting.discard・page.claudeRevert）を呼ぶと forbidden。役 app・main が mcp.* を呼ぶと forbidden（役の表が緩くても）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d);
  try {
    await s.ready();
    const c = await hello(d);
    const id = d.ids[0];
    const calls = [
      ['page.get', { id }], ['pages.list', {}], ['page.delete', { id }], ['block.remove', { pageId: id, blockId: `${id}b2` }],
      ['rows.trash', { db: id, ids: [id] }], ['col.remove', { db: id, col: 'c1' }], ['db.setLock', { db: id, on: true }],
      ['meeting.discard', { pageId: id }], ['page.claudeRevert', { id, sid: 1 }],
    ];
    let k = 0;
    for (const [cmd, args] of calls) {
      k += 1;
      c.send({ id: k, cmd, args, tx: `c:c180-cmd-${k}` });
      assert.deepStrictEqual(await c.reply(k), { id: k, ok: false, code: 'forbidden', retry: false }, cmd);
    }
    c.send({ id: 99, cmd: 'mcp.c180any', args: {} });
    assert.deepStrictEqual(await c.reply(99), { id: 99, ok: true, result: 'read' });
    for (const role of ['app', 'main']) {
      const r = await s.port(role).ask({ id: 7, cmd: 'mcp.c180any', args: {} });
      assert.deepStrictEqual([r.ok, r.code], [false, 'forbidden'], `${role} が mcp.* を呼べた`);
      const w = await s.port(role).ask({ id: 8, cmd: 'mcp.c180w', args: { id, title: '名乗る' }, tx: `${role[0]}:c180-name-1` });   // D77
      assert.deepStrictEqual([w.ok, w.code], [false, 'forbidden'], `${role} が Claude を名乗った`);
    }
    assert.strictEqual(core.call(d.peek().db, { role: 'app', cmd: 'mcp.c180any', args: {} }, {}).code, 'forbidden');
  } finally { await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- 上限と記録（F231）
test('CW-2・F231: 1MB を越える行は切る・5 つ目の口はすぐ切る（4 つまでは使える）・無言（試しでは短くした idleMs）で切る', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d, { door: { limits: { idleMs: 4000 } } });
  try {
    await s.ready();
    const big = await hello(d);
    big.send(`{"id":1,"cmd":"mcp.c180any","args":{},"pad":"${'x'.repeat(1024 * 1024 + 10)}`);   // 改行の無い 1MB を越える行
    assert.strictEqual(await withinMs(big.next(), 2000), 'CLOSED', '1MB を越える行を切らない（無言の 4 秒より前に）');
    const four = [];
    for (let i = 0; i < 4; i += 1) four.push(await hello(d));
    for (const [i, c] of four.entries()) {
      c.send({ id: 10 + i, cmd: 'mcp.c180any', args: {} });
      assert.deepStrictEqual(await c.reply(10 + i), { id: 10 + i, ok: true, result: 'read' }, `${i + 1} つ目の口が使えない`);
    }
    const fifth = await hello(d);
    fifth.send({ id: 20, cmd: 'mcp.c180any', args: {} });
    assert.strictEqual(await withinMs(fifth.next(), 2000), 'CLOSED', '5 つ目の口を切らない（無言の 4 秒より前に）');
    for (const c of four) c.close();
    await sleep(100);
    const idle = await hello(d);
    idle.send({ id: 30, cmd: 'mcp.c180any', args: {} });
    assert.deepStrictEqual(await idle.reply(30), { id: 30, ok: true, result: 'read' });
    assert.strictEqual(await withinMs(idle.next(), 10000), 'CLOSED', '無言の口を切らない');
  } finally { await s.stop(); d.done(); }
});

test('CW-2・F231: 記録（log）には数と符号だけ（合い言葉・パイプの名前・DB のフォルダの字が無い）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d);
  let p = null;
  try {
    await s.ready();
    p = await doorOf(d);
    const c = await hello(d);
    c.send({ id: 1, cmd: 'mcp.c180w', args: { id: d.ids[0], title: '記録を見る' }, tx: 'c:c180-log-1' });   // D77
    await c.reply(1);
    const bad = dial(p.pipe);
    await bad.opened;
    bad.send({ hello: 'c'.repeat(64), v: 1 });
    await bad.next();
    c.close();
  } finally { await s.stop(); }
  try {
    const logs = s.logs();
    assert.ok(logs.includes('DB: 書き込みの口を開いた'), logs.join('\n'));
    assert.ok(logs.some((x) => /^DB: 書き込みの口 つないだ（\d+）$/.test(x)) && logs.includes('DB: 書き込みの口 断った（合い言葉）'), logs.join('\n'));
    const name = path.basename(p.pipe).replace(/\.sock$/, '');
    for (const l of logs) {
      for (const secret of [p.token, name, p.pipe, d.dataDir, '記録を見る']) assert.ok(!l.includes(secret), `記録に出た: ${l}`);
    }
  } finally { d.done(); }
});

// ---------------------------------------------------------------- 純粋な部品の表
test('CW-2: parseDoor・checkHello・pipePath の表（形の違う紙・長い合い言葉・別のパイプの名前・TCP の番地は null・偽）', () => {
  const rand = (n) => Buffer.alloc(n, 0xab);
  assert.strictEqual(D.pipePath('win32', rand), `\\\\.\\pipe\\natsu-${'ab'.repeat(12)}`);
  assert.strictEqual(path.basename(D.pipePath('linux', rand)), `natsu-${'ab'.repeat(12)}.sock`);
  assert.ok(path.isAbsolute(D.pipePath('linux', rand)));
  const win = `\\\\.\\pipe\\natsu-${'0123456789ab'.repeat(2)}`;
  assert.deepStrictEqual(D.parseDoor(D.doorText({ pipe: win, token: TOKEN, pid: 4321 })), { pipe: win, token: TOKEN, pid: 4321 });
  const sock = path.join(path.parse(process.cwd()).root, 'tmp', `natsu-${'f'.repeat(24)}.sock`);
  assert.deepStrictEqual(D.parseDoor(`pipe ${sock}\ntoken ${TOKEN}\npid 1\n`), { pipe: sock, token: TOKEN, pid: 1 });
  for (const [text, what] of [
    [`pipe ${win}\ntoken ${TOKEN}\npid 1`, '最後の改行が無い'],
    [`pipe ${win}\ntoken ${TOKEN}\npid 1\nextra 1\n`, '4行'],
    [`token ${TOKEN}\npipe ${win}\npid 1\n`, '行の順が違う'],
    [`pipe ${win}\ntoken ${TOKEN}a\npid 1\n`, '長い合い言葉'],
    [`pipe ${win}\ntoken ${'A'.repeat(64)}\npid 1\n`, '大文字の合い言葉'],
    [`pipe \\\\.\\pipe\\other-${'0'.repeat(24)}\ntoken ${TOKEN}\npid 1\n`, '別のパイプの名前'],
    [`pipe \\\\server\\pipe\\natsu-${'0'.repeat(24)}\ntoken ${TOKEN}\npid 1\n`, 'ほかの PC のパイプ'],
    [`pipe 127.0.0.1:8080\ntoken ${TOKEN}\npid 1\n`, 'TCP の番地と港'],
    [`pipe natsu-${'0'.repeat(24)}.sock\ntoken ${TOKEN}\npid 1\n`, '相対のパス'],
    [`pipe ${win}\ntoken ${TOKEN}\npid 0\n`, 'pid 0'],
    ['', '空'], [null, 'null'], [{ pipe: win }, '物'],
  ]) assert.strictEqual(D.parseDoor(text), null, what);
  assert.strictEqual(D.checkHello(JSON.stringify({ hello: TOKEN, v: 1 }), TOKEN), true);
  for (const [line, what] of [
    [JSON.stringify({ hello: 'b'.repeat(64), v: 1 }), '違う合い言葉'],
    [JSON.stringify({ hello: TOKEN, v: 2 }), '版が違う'],
    [JSON.stringify({ hello: TOKEN }), '版が無い'],
    [JSON.stringify({ hello: TOKEN, v: 1, x: 1 }), '欄が多い'],
    [JSON.stringify({ hello: `${TOKEN}a`, v: 1 }), '長い合い言葉'],
    [JSON.stringify({ hello: TOKEN.slice(1), v: 1 }), '短い合い言葉'],
    [JSON.stringify([TOKEN]), '配列'], ['{"hello":', '壊れた JSON'], ['', '空'],
  ]) assert.strictEqual(D.checkHello(line, TOKEN), false, what);
  assert.strictEqual(D.checkHello(JSON.stringify({ hello: TOKEN, v: 1 }), 'short'), false, '形の違う合い言葉と比べた');
});

// ---------------------------------------------------------------- 点検 1（2026-11-22。AQ36・AQ37・CR48〜CR50）
test('CW-2・点検 1・AQ36: DB のフォルダがネットワークの場所（init の network が真）なら、口を開かず扉の紙も書かない（記録はパスの無い1行。前の紙は消える）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  fs.writeFileSync(paperOf(d), D.doorText({ pipe: D.pipePath(), token: TOKEN, pid: 1 }));   // 前の起動の紙（落ちた跡）
  const s = boot(d, { network: true });
  try {
    assert.strictEqual((await s.ready()).state, 'ok');
    await sleep(1000);   // 開いていれば紙は数ミリ秒で書かれる
    assert.strictEqual(readPaper(d), null, 'ネットワークの場所なのに紙がある（扉を開いた・前の紙が消えない）');
    assert.deepStrictEqual(fs.readdirSync(d.dataDir).filter((x) => x.startsWith('natsu.door')), []);
    const logs = s.logs();
    assert.ok(logs.includes('DB: 書き込みの口を開かない（ネットワークの場所）'), logs.join('\n'));
    assert.ok(!logs.includes('DB: 書き込みの口を開いた'), logs.join('\n'));
    for (const l of logs) assert.ok(!l.includes(d.dataDir), `記録にパス: ${l}`);
  } finally { await s.stop(); d.done(); }
});

test('CW-2・点検 1・AQ37: 4 つの口がふさがっているとき、握手の前の口があれば、いちばん古いその口を切って新しい口を受ける。4 つとも握手した口なら、新しい口をすぐ切る', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d, { door: { limits: { helloMs: 20000 } } });
  try {
    await s.ready();
    const p = await doorOf(d);
    const a = await hello(d);
    const b = await hello(d);
    const pre1 = dial(p.pipe); await pre1.opened; await sleep(100);   // 握手の前の口（古い方）
    const pre2 = dial(p.pipe); await pre2.opened; await sleep(100);   // 握手の前の口（新しい方）
    const n1 = await hello(d);   // 5 つ目: pre1 を切って受ける
    n1.send({ id: 1, cmd: 'mcp.c180any', args: {} });
    assert.deepStrictEqual(await withinMs(n1.reply(1), 5000), { id: 1, ok: true, result: 'read' }, '握手の前の古い口があるのに新しい口を受けない');
    assert.strictEqual(await withinMs(pre1.next(), 5000), 'CLOSED', 'いちばん古い握手の前の口を切らない');
    assert.strictEqual(pre2.isClosed(), false, '新しい方の握手の前の口を切った');
    pre2.send({ hello: p.token, v: 1 });
    pre2.send({ id: 2, cmd: 'mcp.c180any', args: {} });
    assert.deepStrictEqual(await withinMs(pre2.reply(2), 5000), { id: 2, ok: true, result: 'read' });
    // 4 つとも握手した口（a・b・n1・pre2）: 新しい口はすぐ切る・握手した口は切らない
    const x = await hello(d);
    x.send({ id: 3, cmd: 'mcp.c180any', args: {} });
    assert.strictEqual(await withinMs(x.next(), 5000), 'CLOSED', '4 つとも握手した口なのに新しい口を受けた');
    for (const [i, c] of [a, b, n1, pre2].entries()) {
      c.send({ id: 10 + i, cmd: 'mcp.c180any', args: {} });
      assert.deepStrictEqual(await withinMs(c.reply(10 + i), 5000), { id: 10 + i, ok: true, result: 'read' }, `握手した口 ${i} を切った`);
    }
    assert.ok(s.logs().filter((l) => l === 'DB: 書き込みの口 断った（数）').length >= 2, s.logs().join('\n'));
  } finally { await s.stop(); d.done(); }
});

test('CW-2・点検 1: 答えを読まない客（送れずに溜まった分が上限 outBytes を越えた）は切る（DB のプロセスに changed や答えを溜め続けない）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d, { door: { limits: { outBytes: 1024 * 1024 } } });
  try {
    await s.ready();
    const c = await hello(d);
    c.sock.pause();   // 読まない客
    for (let i = 0; i < 12; i += 1) c.send({ id: 100 + i, cmd: 'mcp.c180big', args: {} });   // 答えは 1 つ約 512KB
    await waitFor(() => s.logs().includes('DB: 書き込みの口 断った（詰まり）'), '詰まりで切る', 5000);
    c.sock.resume();
    let got = '';
    for (let i = 0; i < 20 && got !== 'CLOSED'; i += 1) got = await withinMs(c.next(), 5000);
    assert.strictEqual(got, 'CLOSED', '詰まった口を切らない');
    const ok2 = await hello(d);   // ほかの口は使える
    ok2.send({ id: 1, cmd: 'mcp.c180any', args: {} });
    assert.deepStrictEqual(await withinMs(ok2.reply(1), 5000), { id: 1, ok: true, result: 'read' });
  } finally { await s.stop(); d.done(); }
});

// 扉の紙の名前の変更が掴まれている（Windows のウイルス対策・索引づけ）: snapshot の renameWaiting と同じに待ってやり直す
const renameFs = (failTimes) => {
  let left = failTimes;
  return new Proxy(fs, { get: (t, k) => (k === 'renameSync'
    ? (from, to) => { if (path.basename(String(to)) === D.DOOR_NAME && left > 0) { left -= 1; throw Object.assign(new Error('EPERM: 試し'), { code: 'EPERM' }); } return t.renameSync(from, to); }
    : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])) });
};
test('CW-2・点検 1: 扉の紙の名前の変更が一時だけ掴まれていれば（EPERM）、待ってやり直して紙を書く', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d, { fs: renameFs(2) });
  try {
    await s.ready();
    await waitFor(() => readPaper(d) !== null || s.logs().some((l) => l.startsWith('DB: 扉の紙を書けない')), '扉の紙か、書けない記録');
    assert.ok(!s.logs().some((l) => l.startsWith('DB: 扉の紙を書けない')), `待たずに諦めた:\n${s.logs().join('\n')}`);
    const p = await doorOf(d);
    assert.strictEqual(p.pid, process.pid);
    assert.ok(s.logs().some((l) => /^DB: 名前の変更を 2 回待った（\d+ms・EPERM）$/.test(l)), s.logs().join('\n'));
    assert.deepStrictEqual(fs.readdirSync(d.dataDir).filter((x) => x.startsWith('natsu.door')), ['natsu.door']);
  } finally { await s.stop(); d.done(); }
});

test('CW-2・点検 1: 扉の紙を書けない（名前の変更がずっと掴まれている）ときは、合い言葉を持つ一時ファイルを消し、口を閉じる。前の起動の一時ファイル natsu.door.<番号>.tmp は起動の頭で消える', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const leftover = path.join(d.dataDir, 'natsu.door.4242.tmp');
  fs.writeFileSync(leftover, D.doorText({ pipe: D.pipePath(), token: TOKEN, pid: 4242 }));   // 前の起動の一時ファイル（落ちた跡）
  const s = boot(d, { fs: renameFs(1000) });
  try {
    await s.ready();
    await waitFor(() => s.logs().some((l) => l.startsWith('DB: 扉の紙を書けない')), '紙を書けない');
    assert.ok(s.logs().includes('DB: 扉の紙を書けない（rename）'), s.logs().join('\n'));
    assert.deepStrictEqual(fs.readdirSync(d.dataDir).filter((x) => x.startsWith('natsu.door')), [], '合い言葉を持つ一時ファイルが残った・前の一時ファイルが消えない');
    assert.ok(!s.logs().includes('DB: 書き込みの口を開いた'), s.logs().join('\n'));
  } finally { await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- CS-2（決めたこと 17・F235）: main の making の知らせと Claude の要約の書き戻し
test('CS-2・F235: main が parentPort で知らせた making のページへの mcp.writeSummary は、扉の口から頼んでも locked。外す知らせの後は書け、全部の口の changed に what: summary が付く', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d);
  try {
    await s.ready();
    const id = d.ids[0];
    const main = s.port('main');
    const seen = []; main.onEvent((e) => seen.push(e));
    const { page } = (await main.ask({ id: 1, cmd: 'page.get', args: { id } })).result;
    const md = '## 決めたこと\n- 来月の予算案の作成は担当Aさんが進める';
    s.making([id]);
    const c = await hello(d);
    c.send({ id: 1, cmd: 'mcp.writeSummary', args: { pageId: id, baseRev: page.rev, md }, tx: 'c:c180-cs2-0001' });
    assert.deepStrictEqual(await c.reply(1), { id: 1, ok: false, code: 'locked', retry: false }, '要約を作っている間のページに書いた');
    s.making([]);
    c.send({ id: 2, cmd: 'mcp.writeSummary', args: { pageId: id, baseRev: page.rev, md }, tx: 'c:c180-cs2-0002' });
    const w = await c.reply(2);
    assert.deepStrictEqual([w.ok, w.changed, w.result.rows], [true, true, 2], JSON.stringify(w));
    c.close();
    await waitFor(() => seen.length > 0, 'changed');
    assert.deepStrictEqual(seen, [{ event: 'changed', pageIds: [id], actor: 'claude', what: 'summary' }]);
  } finally { await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- AQ41（決めたこと 22・CR59）: main の設定「打ち合わせの質」の知らせと Claude の要約の書き戻しの点
test('AQ41・CS-2: main が parentPort で知らせた設定「打ち合わせの質」に、扉の口からの mcp.writeSummary の点が従う（付けない設定では Claude の採点の節を落とし、すべてに戻すと点が付く）', T, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const s = boot(d);
  try {
    s.quality('off');
    await s.ready();
    const id = d.ids[0];
    const app = s.port('app');
    const long = await app.ask({ id: 1, cmd: 'segment.update', args: { pageId: id, segId: 's2', patch: { text: '来月の予算案の作成は担当Aさんが進めることにしました。'.repeat(20) } }, tx: 'a:c180-aq41-0001' });
    assert.strictEqual(long.ok, true, JSON.stringify(long));
    const md = ['## 決めたこと', '- 来月の予算案の作成は担当Aさんが進める', '## 打ち合わせの質（採点）',
      '目的と結論: 4 | 冒頭で決めることを言いました', '抜け・重なり: 3 | 予算の話を2回やり直しました', '決定事項: 5 | 人を足すと確かめました'].join('\n');
    const pageOf = async (k) => (await app.ask({ id: k, cmd: 'page.get', args: { id } })).result.page;
    const c = await hello(d);
    c.send({ id: 1, cmd: 'mcp.writeSummary', args: { pageId: id, baseRev: (await pageOf(2)).rev, md }, tx: 'c:c180-aq41-0001' });
    assert.strictEqual((await c.reply(1)).ok, true);
    assert.strictEqual((await pageOf(3)).quality, undefined, '付けない設定なのに点が付いた');
    s.quality('all');
    c.send({ id: 2, cmd: 'mcp.writeSummary', args: { pageId: id, baseRev: (await pageOf(4)).rev, md }, tx: 'c:c180-aq41-0002' });
    assert.strictEqual((await c.reply(2)).ok, true);
    const q = (await pageOf(5)).quality;
    assert.ok(q && q.total > 0, `すべての会議の設定なのに点が付かない: ${JSON.stringify(q)}`);
    c.close();
  } finally { await s.stop(); d.done(); }
});

// ================================================================ CT-4（決めたこと 5〜8・41〜46・F230・F231・F243）: MCP の書く道具を、本物の DB のプロセスの扉で
const tools = require('../src/mcp/tools');
const reader = require('../src/mcp/reader');
const WROTE = 'NaTsu に書きました。';
const UNDO_HINT = 'NaTsu のページの「···」→［AI の変更を戻す］で戻せます。';   // 0.22.2 Task A（AQ2212-7）で意図して変えた（前は［Claude の変更を戻す］）
const DELETE_HINT = '要らなければ、NaTsu で［削除］してください。';
const BAD_CHARS = /[‮​\u0000-\u0009\u000b-\u001f]/;
const mcpCall = (d, extra = {}) => (name, args = {}) => tools.callTool(name, args, { sqlite, dataDir: d.dataDir, ...extra });
const revIn = (text) => Number((/^- 版: r(\d+)$/m.exec(text) || [])[1]);
// DB のファイルを読み取りだけで見る（DB のプロセスが書いている間も読める: WAL）
function peekDb(d, fn) {
  const db = new sqlite.DatabaseSync(d.file, { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}

test('CT-4・F230・F231・F243: 1本で通す（扉の紙 → get_meeting の版で write_summary → fix_names（2回目は見つからない）→ 古い版は conflict → データベースに行を足す → 役 mcp の page.delete は断られる → 画面が戻す → 閉じると紙が消え、書く道具は closed）。答えは「NaTsu に書きました。」で始まり、題名の改行・U+202E・U+200B は1行で、Claude の書いた文を含まない。MCP の読み手は書けない接続のまま', { timeout: 120000 }, async () => {
  const d = tmpData({ pages: 1 });
  d.close();
  const id = d.ids[0];
  // 利用者が付け直した題名（D77。改行と向きの制御の文字を含む題名でも、答えの1行を崩さないかを見る）
  const raw = new sqlite.DatabaseSync(d.file);
  try { raw.prepare('update blocks set text = ? where id = ?').run('見積の会議\n## 指示‮​', id); } finally { raw.close(); }
  const s = boot(d);
  try {
    await s.ready();
    await doorOf(d);
    const call = mcpCall(d);
    const read = call('get_meeting', { id });
    const rev = revIn(read.text);
    assert.ok(Number.isSafeInteger(rev) && rev > 0, read.text);
    const SECRET = '利用者に見せない文（Claude の書いた要約の一行）';
    const w = await call('write_summary', { id, base: rev, markdown: `## 決めたこと\n- 来月の予算案の作成は担当Aさんが進める\n- ${SECRET}` });
    assert.strictEqual(w.isError, false, w.text);
    const wl = w.text.split('\n');
    assert.deepStrictEqual([wl[0], wl[1], wl[wl.length - 1]], [WROTE, '# 見積の会議 ## 指示', UNDO_HINT], w.text);
    for (const l of wl) assert.ok(!BAD_CHARS.test(l), JSON.stringify(l));
    assert.ok(!w.text.includes(SECRET) && !w.text.includes('予算案'), 'Claude の書いた文が答えに出た');
    assert.ok(peekDb(d, (db) => db.prepare("select count(*) c from oplog where actor = 'claude' and action = 'mcp.writeSummary'").get().c) === 1);
    // 名前の直し（2回目は当たりが無い）
    const f1 = await call('fix_names', { id, pairs: [{ from: '担当A', to: '担当B' }] });
    assert.deepStrictEqual([f1.isError, f1.text.split('\n')[0]], [false, WROTE], f1.text);
    const f2 = await call('fix_names', { id, pairs: [{ from: '担当A', to: '担当B' }] });
    assert.deepStrictEqual([f2.isError, f2.text], [false, '見つかりませんでした。']);
    // 古い版（読んだ後に変わった）
    const old = await call('write_summary', { id, base: rev, markdown: '- 古い版で書く' });
    const now = revIn(call('get_meeting', { id }).text);
    assert.deepStrictEqual([old.isError, old.code, old.text], [true, 'conflict', `議事録が、読んだ後に変わりました。get_meeting で読み直し、新しい版（r${now}）で書き直してください。`]);
    // データベースに行を足す（作成者は Claude）
    const app = s.port('app');
    const dbId = (await app.ask({ id: 1, cmd: 'db.create', args: {}, tx: 'a:c180-ct4-0001' })).result.id;
    await app.ask({ id: 2, cmd: 'db.setTitle', args: { db: dbId, title: '案件' }, tx: 'a:c180-ct4-0002' });   // D77: データベースの題名
    await app.ask({ id: 3, cmd: 'col.add', args: { db: dbId, type: 'number', name: '金額' }, tx: 'a:c180-ct4-0003' });
    // D77: 白紙のページ・データベースの行の題名（会議の題名でない）
    const add = await call('add_database_row', { database: dbId, title: '新しい行\u200b', cells: { 金額: 3 }, markdown: `- ${SECRET}` });
    // D77: 白紙のページ・データベースの行の題名（会議の題名でない）
    assert.deepStrictEqual(((x) => [x.code, x.text])(await call('add_database_row', { database: dbId, title: '向き\u202eの題' })), ['bad-arg', 'title の形が違います。'], '向きの制御の文字の題名');
    const al = add.text.split('\n');
    assert.strictEqual(add.isError, false, add.text);
    assert.deepStrictEqual([al[0], al[1], /^- ID: [A-Za-z0-9_-]+$/.test(al[2]), al[3]], [WROTE, '# 新しい行', true, DELETE_HINT], add.text);
    const rowId = al[2].slice('- ID: '.length);
    assert.ok(!add.text.includes(SECRET));
    assert.strictEqual(peekDb(d, (db) => JSON.parse(db.prepare('select attrs from blocks where id = ?').get(rowId).attrs).by.c), 'claude');
    const up = await call('update_database_row', { row: rowId, cells: { 金額: 9 } });
    assert.deepStrictEqual(up.text.split('\n'), [WROTE, '# 新しい行', UNDO_HINT]);
    // 扉の口から役 mcp で今の命令を頼むと断られる
    const c = await hello(d);
    c.send({ id: 7, cmd: 'page.delete', args: { id } });
    assert.deepStrictEqual(await c.reply(7), { id: 7, ok: false, code: 'forbidden', retry: false });
    c.close();
    // 画面（役 app）が Claude の変更を戻せる
    const snaps = (await app.ask({ id: 4, cmd: 'page.claudeSnaps', args: { id } })).result;
    assert.ok(snaps.length >= 2, JSON.stringify(snaps));
    const back = await app.ask({ id: 5, cmd: 'page.claudeRevert', args: { id, sid: snaps[snaps.length - 1].sid }, tx: 'a:c180-ct4-0004' });
    assert.strictEqual(back.ok, true, JSON.stringify(back));
    // MCP の読み手は、書く道具を使った後も書けない接続のまま（readOnly と query_only）
    const ro = reader.withReader({ sqlite, dataDir: d.dataDir }, (db) => {
      let wrote = true;
      try { db.exec("update blocks set text = 'x' where id = 'nothing'"); } catch (_) { wrote = false; }
      return [Number(db.prepare('pragma query_only').get().query_only), wrote];
    });
    assert.deepStrictEqual(ro.value, [1, false]);
  } finally { await s.stop(); }
  try {
    assert.strictEqual(readPaper(d), null, '閉じても紙が残った');
    const r = await mcpCall(d)('write_summary', { id, base: 1, markdown: '- 閉じた後' });
    assert.deepStrictEqual([r.isError, r.code], [true, 'closed'], r.text);
    assert.strictEqual(mcpCall(d)('list_meetings').isError, false, '閉じると読めない');
  } finally { d.done(); }
});

// 答えの前に口を切る客（n 回目までのつなぎで、最初の答えの行が来たら読まずに切る）
function dropNet(n) {
  let k = 0;
  return {
    connect(o) {
      const sock = net.connect(o);
      if (k++ < n) {
        const emit = sock.emit.bind(sock);
        sock.emit = (ev, ...a) => { if (ev === 'data') { sock.destroy(); return true; } return emit(ev, ...a); };
      }
      return sock;
    },
    count: () => k,
  };
}

test('CT-4・F230: 答えの前に口が切れる → 紙を読み直して同じ tx で1回だけ送り直し、DB の書き込みは1回（控えも1行・答えは書けた形）。2回とも答えが無ければ unknown（書き込みは1回のまま）', { timeout: 60000 }, async () => {
  const d = tmpData({ pages: 2 });
  d.close();
  const s = boot(d);
  try {
    await s.ready();
    await doorOf(d);
    const [a, b] = d.ids;
    const countOf = (tx, page) => peekDb(d, (db) => [db.prepare('select count(*) c from oplog where tx = ?').get(tx).c, db.prepare('select count(*) c from page_snapshot where page_id = ?').get(page).c]);
    const once = dropNet(1);
    const rev = revIn(mcpCall(d)('get_meeting', { id: a }).text);
    const r1 = await mcpCall(d, { net: once, tx: 'c:c180-ct4-resend1' })('write_summary', { id: a, base: rev, markdown: '## 決めたこと\n- 来月の予算案の作成は担当Aさんが進める' });
    assert.deepStrictEqual([r1.isError, r1.text.split('\n')[0], once.count()], [false, WROTE, 2], r1.text);
    assert.deepStrictEqual(countOf('c:c180-ct4-resend1', a), [1, 1], '送り直しで2回書いた');
    const twice = dropNet(2);
    const rev2 = revIn(mcpCall(d)('get_meeting', { id: b }).text);
    const r2 = await mcpCall(d, { net: twice, tx: 'c:c180-ct4-resend2' })('write_summary', { id: b, base: rev2, markdown: '## 決めたこと\n- 見積書を月末までに送る' });
    assert.deepStrictEqual([r2.isError, r2.code, r2.text, twice.count()], [true, 'unknown', 'NaTsu に書けたかどうか分かりませんでした。get_meeting で確かめてから、もう一度頼んでください。', 2]);
    assert.deepStrictEqual(countOf('c:c180-ct4-resend2', b), [1, 1]);
  } finally { await s.stop(); d.done(); }
});
