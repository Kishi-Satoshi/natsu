/*
 * stage220.audit-b.test.js — 0.22.0 AUDIT の直しの2つ目の組（ローカル AI の取り込みとデータの守り。計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」）
 * - A3-5: 続きから（Range）を受け付けずに途中で切る社内の通信の検査で、取り込みが 0 からのやり直しを続けない（前に届いた所を越えない試しが3回続いたら止めて知らせる）。
 * - A3-12: 取り込みの記録（installed.json）が壊れている・新しい版の形のときは、起動のときの自動の取り込みを始めない（記録が無いか、読めた今の形のときだけ）。
 * - A6-4: 起動のときに「消す予定の一覧」（purge-pending.json）が読めなければ、取り消した会議を「（復旧）」のページにする片付けをしない。
 * - A1-7: 日付が未来の控えは「いちばん新しい」にならない（回すときに残り続けない・戻すときに先に選ばない）。取ったばかりの控えを消さない。
 * - A1-5: 7日の掃除は、下書きが指す音声と、書けなかった待ち行列の音声を消さない。締め済みの下書きの復旧でも文字起こし待ちを並べ直す。下書きは待ち行列を書けるまで消さない。
 * - AU-2: 発言の無い下書きも、メモがあれば議事録（メモだけ）にする（2a1 の M-3 を改めた）。
 * - AU-3: 毎日の控えの確かめで控えが壊れていたら、使っている保存のファイルも確かめ、壊れていれば知らせる。正しい控えが3日より古ければ1日1回知らせる。
 * - AU-4: 壊れ方が全文検索の索引だけなら、先に索引を作り直して確かめ直す（通れば控えへ戻さない。「保存の土台」の 8・RF11 を改めた）。
 * - AU-5: ゴミ箱に入れても、文字起こし待ちの音声を消さない（0.9.4 Q10 の「消す」は「完全に消す」）。
 * main の場面は helpers/mainrun.js の --json-scene（場面は helpers/audit-b-scenes.js）。DB のプロセスは src/db/server.js を偽の parentPort で起こす。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const sqlite = require('node:sqlite');
const { MessageChannel } = require('node:worker_threads');
const F = require('../src/engine-fetch');
const I = require('../src/engine-install');
const lib = require('../src/mainlib');
const S = require('../src/db/snapshot');
const { startServer } = require('../src/db/server');
const { MANIFEST } = require('../src/engine-manifest');
const { fakeRequest } = require('./helpers/fake-net');
const { startServers } = require('./helpers/range-server');
const { tmpData, electronShape } = require('./helpers/dbtmp');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
const T = { timeout: 20000 };
const SCENE = { timeout: sceneTimeout(30000) };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-AB𠮷-'));
const fnBody = (src, from, to) => {
  const i = src.indexOf(from);
  assert.ok(i >= 0, `${from} が無い`);
  const j = src.indexOf(to, i + from.length);
  return src.slice(i, j > 0 ? j : src.length);
};
function scene(name, args = []) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', `--json-scene=${name}`, ...args], { timeout: 28000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
      const last = stdout.trim().split('\n').pop();
      try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last}\n${stderr}`)); }
    });
  });
}
const runMain = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_LOCAL_TIME_SCALE: '0.005' }, maxBuffer: 1 << 24, timeout: 28000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});

// ---------------------------------------------------------------- A3-5: 続きから取れない取り込み
const NO_RESUME_TEXT = '取り込みが途中で何度も切れ、続きからも取り込めませんでした（社内の通信の検査で、大きなファイルが途中で止められている可能性があります）。［担当に渡す内容を写す］を押して、情報システムの担当に渡してください。';
const body = crypto.randomBytes(300000);
const SHA = crypto.createHash('sha256').update(body).digest('hex');
const pinOf = (url) => ({ url, size: body.length, sha256: SHA });
const fopts = (dir, o = {}) => ({ dir, dest: path.join(dir, '置き場所', 'm.bin'), request: fakeRequest, sleep: async () => {},
  requireHttps: false, headerTimeoutMs: 2000, stallMs: 300, ...o });

test('AB A3-5: Range を無視して同じ所で切る通信では、前に届いた所を越えない試しが 3 回続いたら no-resume で止める（.part と記録は残す）', T, async () => {
  const cut = { ignoreRange: true, cutAfter: 100000 };
  // 8 回切った後はふつうに返す（直す前の作りは、ここで取り終えてしまう: 止まらずに回り続けた）
  const s = await startServers({ body, script: [{ cutAfter: 100000 }, cut, cut, cut, cut, cut, cut, cut, cut] });
  try {
    const dir = tmp();
    await assert.rejects(fetchFileOf(s, dir), (e) => e.code === 'no-resume');
    assert.deepStrictEqual(s.cdnRanges(), [null, 'bytes=100000-', 'bytes=100000-', 'bytes=100000-'], '越えない試しを 3 回で止めていない');
    assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => /\.(part|json)$/.test(f)).sort(), [`${SHA}.json`, `${SHA}.part`]);
  } finally { await s.close(); }
});
const fetchFileOf = (s, dir, o) => F.fetchFile(pinOf(s.originUrl), fopts(dir, o));

test('AB A3-5: Range を無視されても、切れる所が前より先へ進むなら続ける（取り終える）。中身を取り直した後（SHA-256 の違い）は、前に届いた所を数え直す', T, async () => {
  const s = await startServers({ body, script: [{ cutAfter: 100000 }, { ignoreRange: true, cutAfter: 150000 }, { ignoreRange: true, cutAfter: 200000 },
    { ignoreRange: true, cutAfter: 250000 }, { ignoreRange: true }] });
  try {
    const r = await fetchFileOf(s, tmp());
    assert.ok(fs.readFileSync(r.file).equals(body));
  } finally { await s.close(); }
  // 250000 で切れた後、続きの中身が 1 バイト違う → Range なしで全部取り直す。その後は Range が効く切れ方（ふつうの途切れ）が、前に届いた 250000 の
  // 手前で 3 回続いても止めない（わざと 0 から取り直したので、前に届いた所は数え直す）
  const t = await startServers({ body, script: [{ cutAfter: 250000 }, { flipByte: 5 }, { cutAfter: 50000 }, { cutAfter: 50000 }, { cutAfter: 50000 }, {}] });
  try {
    const r = await fetchFileOf(t, tmp());
    assert.ok(fs.readFileSync(r.file).equals(body));
  } finally { await t.close(); }
});

test('AB A3-5: no-resume の文（持ち主に見せる字）。担当に渡すもの（askIt）で、待てば直るもの（isTransient）ではない', () => {
  assert.strictEqual(F.fetchErrorMessage('no-resume'), NO_RESUME_TEXT);
  assert.strictEqual(F.askIt('no-resume'), true);
  assert.strictEqual(F.isTransient('no-resume'), false);
});

const homeOf = () => ({ supported: true, root: path.join(tmp(), 'engine') });
const fileOf = (home) => path.join(home.root, 'installed.json');
const runOf = (home, more = {}) => {
  const got = [];
  const r = I.makeRunner({ home, manifest: MANIFEST, request: () => { throw new Error('通信しない'); }, sleep: async () => {}, waitMs: 1,
    statfs: async () => ({ bavail: 1e6, bsize: 1e6 }),
    fetchFile: (it) => { got.push(it.id); return Promise.reject(Object.assign(new Error('試験: ここで止める'), { code: 'gone' })); }, ...more });
  return { r, got };
};

test('AB A3-5: 取り込みの係は no-resume で「つながるのを待っています」にせず、失敗の欄（文と［担当に渡す内容を写す］）にする', T, async () => {
  const home = homeOf();
  let n = 0;
  const { r } = runOf(home, { fetchFile: () => { n += 1; return Promise.reject(Object.assign(new Error('切られた'), { code: 'no-resume' })); } });
  r.start({ user: true });
  await r.done();
  const s = r.status();
  assert.strictEqual(n, 1, '待って試し直した');
  assert.deepStrictEqual([s.state, s.error && s.error.code, s.error && s.error.message, s.askIt], ['error', 'no-resume', NO_RESUME_TEXT, true]);
});

// ---------------------------------------------------------------- A3-12: 壊れた・新しい版の記録
test('AB A3-12: 壊れた取り込みの記録・新しい版の形の記録では、起動のときの自動の取り込みを始めない（壊れた記録を退けた後の次の起動でも）。記録が無ければ今どおり始める', T, async () => {
  for (const text of ['{"schema":1,"declined":tr', JSON.stringify({ schema: 2, declined: true, consent: false })]) {
    const h = homeOf();
    fs.mkdirSync(h.root, { recursive: true });
    fs.writeFileSync(fileOf(h), text);
    for (const round of ['1回目', '次の起動']) {
      const a = runOf(h);
      assert.notStrictEqual(a.r.start({ auto: true }).autoBegan, true, `${text} ${round}`);
      await a.r.done();
      assert.deepStrictEqual(a.got, [], `自動で取り込みを始めた（${text} ${round}）`);
      assert.notStrictEqual(I.readInstalled(fileOf(h)).consent, true, `自動の同意を書いた（${text} ${round}）`);
    }
  }
  const fresh = homeOf();
  const b = runOf(fresh);
  assert.strictEqual(b.r.start({ auto: true }).autoBegan, true, '記録が無い PC で始めない');
  await b.r.done();
  assert.deepStrictEqual(b.got, ['whisper-engine']);
});

test('AB A3-12: readInstalled は、壊れた記録・新しい版の記録・壊れた記録を退けた跡（installed.json.broken-*）だけがある記録に、列挙されない印 doubtful を付ける', () => {
  const h = homeOf();
  fs.mkdirSync(h.root, { recursive: true });
  assert.notStrictEqual(I.readInstalled(fileOf(h)).doubtful, true, '無い記録');
  fs.writeFileSync(fileOf(h), JSON.stringify({ schema: 1, consent: false }));
  assert.notStrictEqual(I.readInstalled(fileOf(h)).doubtful, true, '読めた今の形の記録');
  fs.writeFileSync(fileOf(h), JSON.stringify({ schema: 3 }));
  const nv = I.readInstalled(fileOf(h));
  assert.strictEqual(nv.doubtful, true, '新しい版の記録');
  assert.ok(!Object.keys(nv).includes('doubtful'), '印が列挙される（書くときに記録へ入る）');
  fs.writeFileSync(fileOf(h), '{');
  assert.strictEqual(I.readInstalled(fileOf(h)).doubtful, true, '壊れた記録');
  assert.ok(!fs.existsSync(fileOf(h)), '壊れた記録を退けていない（場面の前提）');
  assert.strictEqual(I.readInstalled(fileOf(h)).doubtful, true, '退けた跡だけがある');
});

// ---------------------------------------------------------------- A6-4: 消す予定の一覧が読めない
test('AB A6-4: 起動のときに消す予定の一覧が読めなければ、下書きの無い写しの片付け（meeting.settle）をせず、取り消した会議の下書きも復旧しない（「（復旧）」のページを作らない）', SCENE, async () => {
  const r = await scene('ab-purge-unreadable');
  assert.deepStrictEqual(r.listed, [], '取り消した会議が「（復旧）」のページになった');
  assert.strictEqual(r.settleCalls, 0, '消す予定の一覧が読めないのに片付けを頼んだ');
  assert.strictEqual(r.recoverCalls, 0, '取り消したかもしれない下書きを復旧した');
  assert.deepStrictEqual(r.drafts, ['draft.json'], '下書きを消した（読めるようになったら取り消しを済ませる）');
  assert.ok(r.log.some((l) => l.includes('取り消しの控えを読めないので、下書きの無い録音の写しの片付けを飛ばしました')), r.log.join('\n'));
});

// ---------------------------------------------------------------- A1-7: 未来の日付の控え
test('AB A1-7: 時計が先へずれていた間の控え（未来の日付）は「いちばん新しい」にならない。回すと先に消え、今の控えは残る。取ったばかりの控えは消さない', T, async () => {
  const d = tmpData({ pages: 1 });
  try {
    const dir = path.join(d.dataDir, 'backup');
    const take = async (iso) => {
      const now = () => new Date(iso);
      const r = await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now });
      assert.ok(r.ok, iso);
      S.rotate({ dataDir: d.dataDir, now, keep: [path.basename(r.file)] });
      return path.basename(r.file);
    };
    // 1年先の時計で取った控え（2027-10-04 の月曜が weekly、続く3日が daily）
    for (const day of [4, 5, 6, 7]) await take(`2027-10-0${day}T03:00:00Z`);
    // 時計を直した後（2026-10-19 は月曜: その週の最初の控えは weekly）
    const w = await take('2026-10-19T03:00:00Z');
    assert.ok(fs.readdirSync(dir).includes(w), '取ったばかりの今の weekly を消した（未来の weekly が「いちばん新しい」まま）');
    for (const day of [20, 21, 22, 23]) await take(`2026-10-${day}T03:00:00Z`);
    const left = fs.readdirSync(dir).sort();
    assert.deepStrictEqual(left.filter((n) => n.includes('-weekly')).map((n) => n.slice(6, 16)), ['2026-10-19'], left.join('\n'));
    assert.deepStrictEqual(left.filter((n) => n.includes('-daily')).map((n) => n.slice(6, 16)), ['2026-10-21', '2026-10-22', '2026-10-23'], left.join('\n'));
  } finally { d.done(); }
});

test('AB A1-7: rotate は keep に渡した名前を消さない（数が決まりを越えても）', T, async () => {
  const d = tmpData({ pages: 1 });
  try {
    const names = [];
    for (const day of [1, 2, 3, 4, 5]) {
      const r = await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date(Date.UTC(2026, 9, day + 4, 3)) });
      names.push(path.basename(r.file));
    }
    S.rotate({ dataDir: d.dataDir, now: () => new Date(Date.UTC(2026, 9, 10)), keep: [names[1]] });
    const left = fs.readdirSync(path.join(d.dataDir, 'backup'));
    assert.ok(left.includes(names[1]), 'keep の控えを消した');
    assert.strictEqual(left.filter((n) => n.includes('-daily')).length, 4, left.join('\n'));
  } finally { d.done(); }
});

test('AB A1-7: 戻すときは、今より前の新しい控えを未来の日付の控えより先に選ぶ。oplog を消す境（oldestKeptAt）に未来の控えを使わない', T, async () => {
  const d = tmpData({ pages: 2 });
  try {
    await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date('2027-10-05T03:00:00Z') });
    const onlyFuture = S.oldestKeptAt({ dataDir: d.dataDir, now: () => new Date('2026-10-19T00:00:00Z') });
    assert.strictEqual(onlyFuture, null, '未来の控えを oplog を消す境にした（全部の oplog を消してしまう）');
    await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date('2026-10-18T03:00:00Z') });
    d.close();
    const f = path.join(d.dataDir, 'natsu.db');
    const bad = Buffer.from(fs.readFileSync(f)); bad.fill(0x55, 100, 4096); fs.writeFileSync(f, bad);
    const r = await S.recover({ sqlite, dataDir: d.dataDir, now: () => new Date('2026-10-19T00:00:00Z') });
    assert.deepStrictEqual([r.ok, r.from], [true, '2026-10-18T03:00:00.000Z'], '未来の日付の（古い中身の）控えから戻した');
    assert.strictEqual(S.newestGoodAt({ dataDir: d.dataDir, now: () => new Date('2026-10-19T00:00:00Z') }), '2026-10-18T03:00:00.000Z');
  } finally { d.done(); }
});

// ---------------------------------------------------------------- DB のプロセス（AU-3・AU-4・A1-7）
async function waitFor(pred, what, ms = 8000) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`待ちきれない: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
function boot(d, opts = {}) {
  const fromServer = [];
  const parent = electronShape.parent((m) => fromServer.push(m));
  startServer({ parentPort: parent, sqlite, ...opts });
  parent.emit({ type: 'init', dataDir: d.dataDir, labels: {}, network: false });
  const clients = [];
  const port = (role) => {
    const ch = new MessageChannel();
    parent.emit({ type: 'port', role }, [electronShape.port(ch.port1)]);
    const c = electronShape.client(ch.port2);
    clients.push(c);
    return c;
  };
  const logs = () => fromServer.filter((m) => m.type === 'log').map((m) => m.line);
  const ready = () => waitFor(() => fromServer.some((m) => m.type === 'ready'), `ready\n${logs().join('\n')}`);
  const stop = async () => {
    const before = fromServer.filter((m) => m.type === 'closed').length;
    parent.emit({ type: 'close' });
    await waitFor(() => fromServer.filter((m) => m.type === 'closed').length > before, 'closed');
    for (const c of clients.splice(0)) c.close();
  };
  const readyMsg = () => fromServer.find((m) => m.type === 'ready');
  return { fromServer, port, ready, stop, logs, readyMsg };
}
const metaOf = (file, key) => { const c = new sqlite.DatabaseSync(file); try { const r = c.prepare('select value from meta where key = ?').get(key); return r && r.value; } finally { c.close(); } };
const setMetaOf = (file, key, v) => { const c = new sqlite.DatabaseSync(file); try { c.prepare('insert into meta(key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, v); } finally { c.close(); } };
const brokenFiles = (d) => fs.readdirSync(d.dataDir).filter((n) => /^natsu\.db\.broken-/.test(n));
// 全文検索の索引から1行を抜く（quick_check は通り、integrity-check（rank 1）だけが合わない）
function damageFts(file) {
  const raw = new sqlite.DatabaseSync(file);
  try {
    const row = raw.prepare("select rid, fold from blocks where fold <> '' limit 1").get();
    raw.prepare("insert into blocks_fts(blocks_fts, rowid, fold) values('delete', ?, ?)").run(row.rid, row.fold);
  } finally { raw.close(); }
}

test('AB AU-4: 落ちた後の確かめで壊れ方が全文検索の索引だけ（fts）なら、索引を作り直して確かめ直し、通れば控えへ戻さない。通らなければ今どおり戻す', T, async () => {
  for (const [answers, restoreWant] of [[['fts', 'ok'], false], [['fts', 'fts'], true]]) {
    const d = tmpData({ pages: 1 });
    let s = null;
    try {
      await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date('2026-10-18T03:00:00Z') });
      d.close();
      setMetaOf(d.file, 'cleanShutdown', '0');
      const q = answers.slice();
      const checks = [];
      s = boot(d, { runCheck: async ({ file }) => { checks.push(path.basename(file)); return q.length ? q.shift() : 'ok'; } });
      await s.ready();
      assert.strictEqual(s.readyMsg().state, 'ok');
      assert.deepStrictEqual(checks.slice(0, 2), ['natsu.db', 'natsu.db'], `索引を作り直した後に確かめ直していない（${answers}）`);
      assert.strictEqual(brokenFiles(d).length > 0, restoreWant, `${answers}: ${s.logs().join('\n')}`);
      assert.ok(s.logs().includes('DB: 全文検索の索引だけが壊れていたので作り直した'), s.logs().join('\n'));
    } finally { if (s) await s.stop(); d.done(); }
  }
});

test('AB AU-4: 本当に索引の1行が抜けた DB（落ちた後）は、作り直して開き、控えへ戻さない。作り直した後の確かめは ok', T, async () => {
  const d = tmpData({ pages: 2 });
  let s = null;
  try {
    await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date('2026-10-18T03:00:00Z') });
    d.close();
    damageFts(d.file);
    assert.strictEqual(await S.workerCheck({ file: d.file }), 'fts', '場面の前提: 索引だけが壊れていない');
    setMetaOf(d.file, 'cleanShutdown', '0');
    s = boot(d);
    await s.ready();
    const st = await s.port('main').ask({ id: 1, cmd: 'db.status', args: {} });
    assert.strictEqual(st.result.startup.restored, null, '索引だけの壊れで控えへ戻した（その日の会議が見えなくなる）');
    assert.deepStrictEqual(brokenFiles(d), []);
    await s.stop(); s = null;
    assert.strictEqual(await S.workerCheck({ file: d.file }), 'ok');
  } finally { if (s) await s.stop(); d.done(); }
});

test('AB AU-3: 毎日の控えの確かめで控えが壊れていたら、使っている保存のファイルも確かめる。壊れていれば live: corrupt と正しい控えの時刻を返し、閉じるときに「きれいに閉じた」印を付けない（次の起動で確かめて戻す）', T, async () => {
  const d = tmpData({ pages: 1 });
  let s = null;
  try {
    await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date('2026-10-12T03:00:00Z') });
    d.close();
    const q = ['quick-check', 'quick-check'];
    const checks = [];
    s = boot(d, { now: () => new Date('2026-10-19T03:00:00Z'), runCheck: async ({ file }) => { checks.push(path.basename(file)); return q.length ? q.shift() : 'ok'; } });
    await s.ready();
    const r = await s.port('main').ask({ id: 1, cmd: 'snapshot.take', args: { kind: 'daily' } });
    assert.deepStrictEqual([r.result.ok, r.result.check, r.result.live, r.result.lastGoodAt], [false, 'quick-check', 'corrupt', '2026-10-12T03:00:00.000Z'], JSON.stringify(r));
    assert.strictEqual(checks[checks.length - 1], 'natsu.db', '使っている保存のファイルを確かめていない');
    await s.stop(); s = null;
    assert.strictEqual(metaOf(d.file, 'cleanShutdown'), '0', '壊れていると分かったのに「きれいに閉じた」にした（次の起動で戻さない）');
  } finally { if (s) await s.stop(); d.done(); }
});

test('AB AU-3: 控えだけが壊れていた（使っているファイルは ok）なら live: ok で、閉じる印は今どおり。使っているファイルが索引だけ壊れていれば作り直して控えを取り直す', T, async () => {
  const d = tmpData({ pages: 1 });
  let s = null;
  try {
    d.close();
    const q = ['quick-check', 'ok'];
    s = boot(d, { runCheck: async () => (q.length ? q.shift() : 'ok') });
    await s.ready();
    const r = await s.port('main').ask({ id: 1, cmd: 'snapshot.take', args: { kind: 'daily' } });
    assert.deepStrictEqual([r.result.ok, r.result.live, r.result.lastGoodAt], [false, 'ok', null], JSON.stringify(r));
    await s.stop(); s = null;
    assert.strictEqual(metaOf(d.file, 'cleanShutdown'), '1');
  } finally { if (s) await s.stop(); d.done(); }
  const e = tmpData({ pages: 2 });
  try {
    e.close();
    damageFts(e.file);
    s = boot(e);
    await s.ready();
    const r = await s.port('main').ask({ id: 1, cmd: 'snapshot.take', args: { kind: 'daily' } });
    assert.deepStrictEqual([r.result.ok, r.result.check], [true, 'ok'], `索引を作り直して控えを取り直していない: ${JSON.stringify(r)}\n${s.logs().join('\n')}`);
    assert.ok(fs.readdirSync(path.join(e.dataDir, 'backup')).some((n) => n.endsWith('.db.gz')));
    await s.stop(); s = null;
    assert.strictEqual(metaOf(e.file, 'cleanShutdown'), '1');
  } finally { if (s) await s.stop(); e.done(); }
});

test('AB A1-7: DB のプロセスの毎日の控えは、未来の日付の控えがあっても、取った控えを残す', T, async () => {
  const d = tmpData({ pages: 1 });
  let s = null;
  try {
    for (const day of [2, 3, 4, 5]) await S.take({ sqlite, db: d.db, dataDir: d.dataDir, kind: 'daily', now: () => new Date(`2027-11-0${day}T03:00:00Z`) });
    d.close();
    s = boot(d, { now: () => new Date('2026-10-20T03:00:00Z') });
    await s.ready();
    const r = await s.port('main').ask({ id: 1, cmd: 'snapshot.take', args: { kind: 'daily' } });
    assert.strictEqual(r.result.ok, true);
    const left = fs.readdirSync(path.join(d.dataDir, 'backup'));
    assert.ok(left.some((n) => n.startsWith('natsu-2026-10-20T03-00-00-000Z-')), `取った控えを消した: ${left.join(' ')}`);
  } finally { if (s) await s.stop(); d.done(); }
});

// ---------------------------------------------------------------- AU-3: main の知らせ
const DB_BROKEN_TEXT = '議事録の保存のファイルが壊れていることが分かりました。NaTsu を終了して、もう一度起動してください（起動のときに、確かめた控えから戻します）。';
// 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の「字の下書き」・RM-9）で意図して変えた: ［状態をコピー］を［バグを報告する］に置き換えた
// 0.22.3 Task AN（計画の AN-R8。点検の直し）で意図して変えた: 押した後に受付の番号と「控えが取れていない」ことをチャンネルに書く
const STALE_TEXT_RE = /^議事録の控えを 3 日より長く取れていません（最後に取れた控え: \d{4}\/\d{1,2}\/\d{1,2} \d\d:\d\d）。［設定］の左の列の下の［バグを報告する］を押し、出た受付の番号と「控えが取れていない」ことを Teams の NaTsu のチャンネルに書いてください。$/;
test('AB AU-3: backupStale は、正しい控えの時刻が 3 日より古いときだけ真（ちょうど 3 日・読めない時刻・無いは偽）', () => {
  const now = Date.parse('2026-10-19T03:00:00.000Z');
  const day = 24 * 60 * 60 * 1000;
  assert.strictEqual(lib.backupStale(new Date(now - 3 * day).toISOString(), now), false);
  assert.strictEqual(lib.backupStale(new Date(now - 3 * day - 1).toISOString(), now), true);
  for (const x of [null, '', 'x', undefined]) assert.strictEqual(lib.backupStale(x, now), false, String(x));
});

test('AB AU-3: main は、使っている保存のファイルが壊れていたら知らせ（1回）、正しい控えが 3 日より古ければ1日1回知らせる。控えだけが取れず新しい控えがあれば知らせない', SCENE, async () => {
  const r = await scene('ab-daily-broken');
  assert.deepStrictEqual(r.takes, ['daily', 'daily']);
  assert.strictEqual(r.notices.filter((n) => n === DB_BROKEN_TEXT).length, 1, r.notices.join('\n'));
  assert.strictEqual(r.notices.filter((n) => STALE_TEXT_RE.test(n)).length, 1, r.notices.join('\n'));
  const ok = await scene('ab-daily-fresh');
  assert.deepStrictEqual(ok.takes, ['daily']);
  assert.ok(!ok.notices.some((n) => n === DB_BROKEN_TEXT || STALE_TEXT_RE.test(n)), ok.notices.join('\n'));
});

// ---------------------------------------------------------------- A1-5: 7日の掃除と待ち行列
test('AB A1-5: 復旧できない下書き（DB が使えない）が指す音声は、7日より古いフォルダでも起動の掃除で消さない', SCENE, async () => {
  const r = await scene('ab-sweep-draft');
  assert.strictEqual(r.wav, true, '下書きが指す音声を7日の掃除で消した');
});

test('AB A1-5: 読めない下書きがあるときは、どのフォルダを指すか分からないので7日の掃除をしない', SCENE, async () => {
  const r = await scene('ab-sweep-draft-unreadable');
  assert.strictEqual(r.wav, true, '読めない下書きが指すかもしれない音声を消した');
  assert.ok(r.log.includes('読めない下書きがあるので、7日より古い音声の片付けを飛ばしました'), r.log.join('\n'));
});

test('AB A1-5: 文字起こし待ちの記録を書けなかった待ち行列の音声は、待ち行列の先頭でなくても消さない。その下書きは、記録を書けるまで消さない（次の起動でもう一度試す）', SCENE, async () => {
  const r = await scene('ab-sweep-unsaved');
  assert.strictEqual(r.listed, 2, '場面の前提: 2つの下書きを復旧していない');
  assert.deepStrictEqual(r.wavs, [true, true], '書けなかった待ち行列の音声を7日の掃除で消した');
  assert.deepStrictEqual(r.drafts, ['draft-1760000001000.json', 'draft.json'], '記録を書けないのに下書きを消した（次の起動で試せない）');
});

test('AB A1-5: 締め済みの会議の下書き（締めの答えが時間切れ）の復旧でも、文字起こし待ちの音声を並べ直す（recovery.json。retry）', SCENE, async () => {
  const r = await scene('ab-already-requeue');
  assert.deepStrictEqual(r.drafts, []);
  assert.strictEqual(r.wav, true, '音声を消した');
  assert.ok(r.queue, '待ち行列を書いていない（7日後に音声が消える）');
  assert.deepStrictEqual([r.queue.pageId, r.queue.retry, r.queue.items.map((it) => it.id)], ['pfin00000001', true, ['s1']]);
});

test('AB A1-5: 締めで文字起こし待ちの記録を書けなかったら、下書きを消さない（次の起動の復旧で並べ直す）', SCENE, async () => {
  const o = await runMain(['err500', '--segs=1', '--offline', '--recovery-save-fail']);
  assert.ok(o.afterSaveFail, JSON.stringify(Object.keys(o)));
  assert.strictEqual(o.afterSaveFail.queues, 0, '場面の前提: 待ち行列を書けた');
  assert.strictEqual(o.afterSaveFail.wavs, 1, '音声が無い');
  assert.strictEqual(o.afterSaveFail.drafts.length, 1, '記録を書けないのに締めの後に下書きを消した');
});

test('AB A1-5: 待ち行列を書けた後に、残しておいた下書きを消す（書き直しが通ったときも）。知らせの字は変えない', () => {
  const save = fnBody(MAIN, 'function saveRecoveryQueue(q) {', '\n}\n');
  assert.ok(/draftsAwaitingQueue/.test(save), '書けたときに残した下書きを消していない');
  assert.ok(MAIN.includes("recoveryNotSaved: '文字起こし待ちの記録を保存できませんでした。音声は残してあり、次の起動でもう一度試します。'"));
});

// ---------------------------------------------------------------- AU-2: メモだけの下書き
test('AB AU-2: draftHasMemo — 空白だけ・手を付けていない雛形は無い。字のあるメモ・メモの行の字・画像の行はある', () => {
  const MT = require('../src/memoTypes');
  assert.strictEqual(lib.draftHasMemo({ memo: '' }), false);
  assert.strictEqual(lib.draftHasMemo({ memo: ' \n\n ' }), false);
  assert.strictEqual(lib.draftHasMemo({ memo: MT.memoPreset('points') }), false);
  assert.strictEqual(lib.draftHasMemo({}), false);
  assert.strictEqual(lib.draftHasMemo(null), false);
  assert.strictEqual(lib.draftHasMemo({ memo: '話す前に書いたメモ' }), true);
  assert.strictEqual(lib.draftHasMemo({ memo: '', memoDoc: [{ id: 'b1', type: 'paragraph', text: '行のメモ' }] }), true);
  assert.strictEqual(lib.draftHasMemo({ memo: '', memoDoc: [{ id: 'b1', type: 'image', media: 'a.png' }] }), true);
  assert.strictEqual(lib.draftHasMemo({ memo: '', memoDoc: [{ id: 'b1', type: 'paragraph', text: '' }] }), false);
  assert.strictEqual(lib.draftHasMemo({ memo: '', memoDoc: [{ id: 'b1', type: 'paragraph', text: '', color: 'red' }] }), true, '色を付けた行（手を付けたメモ: 0.14.0 R210）');
});

test('AB AU-2: 発言の無い下書きでもメモがあれば「（復旧）」の議事録（メモだけ）にする。空・雛形だけのメモは今どおりページにしない', SCENE, async () => {
  const r = await scene('ab-memo-only');
  assert.deepStrictEqual(r.drafts, []);
  assert.deepStrictEqual(r.listed, ['pmemo0000001'], JSON.stringify(r.listed));
  assert.deepStrictEqual(r.page, { memo: '話す前に書いたメモ\n', recovered: true, segments: 0 });
});

// ---------------------------------------------------------------- AU-5: ゴミ箱と音声
test('AB AU-5: 文字起こし待ちの音声のあるページをゴミ箱に入れても、音声と待ち行列を消さない。ゴミ箱から戻しても残っている', SCENE, async () => {
  const r = await scene('ab-trash-keeps-audio');
  assert.deepStrictEqual(r.before, { wav: true, queue: true }, '場面の前提');
  assert.deepStrictEqual(r.afterTrash, { wav: true, queue: true }, 'ゴミ箱に入れただけで音声を消した');
  assert.deepStrictEqual(r.afterRestore, { wav: true, queue: true });
  assert.deepStrictEqual(r.listed, ['p1']);
  assert.ok(r.log.some((l) => l.includes('復旧の文字起こしを保留: 議事録がゴミ箱にあります')), r.log.join('\n'));
});

test('AB AU-5: page.inTrash は main だけが読み、ゴミ箱のページだけ真（生きているページ・無いページは偽）', T, () => {
  const d = tmpData({ pages: 1 });
  try {
    const core = require('../src/db/core');
    const call = (cmd, args, role = 'main') => core.call(d.db, { role, cmd, args, tx: cmd === 'page.delete' ? 'a:t-000001' : undefined }, { now: () => new Date(), labels: {} });
    assert.strictEqual(call('page.inTrash', { id: d.ids[0] }, 'app').code, 'forbidden');
    assert.strictEqual(call('page.inTrash', { id: d.ids[0] }).result, false);
    assert.strictEqual(call('page.inTrash', { id: 'pnone0000001' }).result, false);
    assert.strictEqual(call('page.delete', { id: d.ids[0] }, 'app').ok, true);
    assert.strictEqual(call('page.inTrash', { id: d.ids[0] }).result, true);
  } finally { d.done(); }
});
