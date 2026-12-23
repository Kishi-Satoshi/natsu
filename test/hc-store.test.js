/*
 * hc-store.test.js — ハラスメントチェックの暗号の置き場（src/hc/store.js）
 * 計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 2。safeStorage は偽物（test/secrets.test.js と同じ考え）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const J = require('../src/jsonfile');
const { makeHcStore } = require('../src/hc/store');
const { faultyFs } = require('./helpers/faulty-fs');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hc-日本語𠮷-'));
// pc が違えば復号できない（別の PC・Windows の初期化の代わり）。down の間は一時的に使えない
const fakeSafe = ({ avail = true, backend = 'dpapi', pc = 'A' } = {}) => ({
  down: false, reEncrypt: false, encs: 0, salt: 0, wait: () => null,
  isAsyncEncryptionAvailable: async () => avail,
  getSelectedStorageBackend: () => backend,
  encryptStringAsync: async function (s) { this.encs += 1; await this.wait(this.encs); return Buffer.from(`ENC-${pc}:${Buffer.from(s, 'utf8').toString('hex')}${'  '.slice(0, this.salt)}`); },
  decryptStringAsync: async function (b) {
    const t = String(b);
    if (this.down || !t.startsWith(`ENC-${pc}:`)) throw new Error('decrypt');
    return { result: Buffer.from(t.slice(6).trim(), 'hex').toString('utf8'), shouldReEncrypt: this.reEncrypt };
  },
});
const make = (root, safeStorage = fakeSafe(), o = {}) => {
  const logs = [];
  return Object.assign(makeHcStore({ root, safeStorage, J, log: (l) => logs.push(l), platform: 'win32', ...o }), { logs });
};
const META = { v: 1, pageId: 'p-1', startedAt: 1000, mode: 'full', marks: [{ id: 'k1', atMs: 5, lines: ['この仕事、向いてないんじゃない'] }], state: 'rec' };
const WAV = Buffer.concat([Buffer.from('RIFF----WAVEfmt '), Buffer.alloc(4000, 'あ')]);
const seg = (n, o = {}) => ({ n, atMs: n * 1000, durationMs: 1000, src: 'mic', ...o });
const HOLD = (o = {}) => ({ mode: 'full', fullTo: 0, startedAt: 1000, lastAt: 2000, keep: [], ...o });
const files = (d) => fs.readdirSync(d, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(d, f)).isFile()).sort();
async function one(root, s = make(root)) {
  assert.deepStrictEqual(await s.ready(), { ok: true });
  const c = s.create(META, HOLD());
  assert.strictEqual(c.ok, true);
  return { s, id: c.id };
}

test('HC-T2: 区間と会議のようすが往復で同じ。起動し直しても読める', async () => {
  const root = path.join(dir(), 'hc');
  const { s, id } = await one(root);
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.deepStrictEqual(s.putSeg(id, seg(2, { src: 'loopback' }), WAV), { ok: true });
  assert.deepStrictEqual(s.putSeg(id, seg(1), WAV), { ok: true });
  const t = make(root);
  assert.deepStrictEqual(t.readSeg(id, 1), { ok: false, code: 'no-key' }, 'ready の前');
  assert.deepStrictEqual(await t.ready(), { ok: true });
  assert.deepStrictEqual(t.list(), [id]);
  assert.deepStrictEqual(t.numbers(id), [1, 2]);
  assert.deepStrictEqual(t.segs(id), { segs: [seg(1), seg(2, { src: 'loopback' })], bad: [] });
  const r = t.readSeg(id, 2);
  assert.deepStrictEqual(r.seg, seg(2, { src: 'loopback' }));
  assert.ok(WAV.equals(r.wav));
  assert.deepStrictEqual(t.readMeta(id), { ok: true, meta: META });
  assert.deepStrictEqual(t.writeMeta(id, { ...META, state: 'done' }), { ok: true });
  assert.strictEqual(t.readMeta(id).meta.state, 'done');
  assert.deepStrictEqual(t.hold(id), HOLD());
  assert.deepStrictEqual(t.readSeg(id, 9), { ok: false, code: 'missing' });
  assert.ok(t.usage() > 2 * WAV.length);
});

test('HC-T2: 同じ番号をもう一度書いても1つ。同じ中身でも、書くたびに暗号の字は違う', async () => {
  const root = dir(); const { s, id } = await one(root);
  s.putSeg(id, seg(1), WAV); const a = fs.readFileSync(path.join(root, id, '1.hc'));
  s.putSeg(id, seg(1), WAV); const b = fs.readFileSync(path.join(root, id, '1.hc'));
  assert.deepStrictEqual(s.numbers(id), [1]);
  assert.ok(!a.equals(b), '同じ値で2回閉じた');
});

test('HC-T2: ディスクのどのファイルにも、平文の音声・文・ページの印・鍵が無い', async () => {
  const root = dir(); const safe = fakeSafe(); const { s, id } = await one(root, make(root, safe));
  s.putSeg(id, seg(1), WAV);
  const box = JSON.parse(fs.readFileSync(path.join(root, 'key.json'), 'utf8'));
  const key = (await safe.decryptStringAsync(Buffer.from(box.keys[box.cur], 'base64'))).result;
  assert.strictEqual(Buffer.from(key, 'base64').length, 32);
  for (const f of files(root)) {
    const raw = fs.readFileSync(path.join(root, f));
    assert.ok(!raw.includes(Buffer.from(key, 'base64')) && !raw.includes(Buffer.from(key)), `${f} に鍵`);
    for (const w of ['RIFF', 'WAVE', 'ああ', '向いてない', 'p-1', 'loopback', '"mic"']) assert.ok(!raw.includes(Buffer.from(w)), `${f} に ${w}`);
  }
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(root, id, 'hold.json'), 'utf8'))).sort(), ['fullTo', 'keep', 'lastAt', 'mode', 'schema', 'startedAt'], '平文の印に余計な物を書いた');
  assert.ok(!s.logs.join('\n').includes('向いてない'));
});

test('HC-T2: 1バイト変わった・途中で切れたファイルは開かない（broken）。ほかの区間は読める。勝手に消さない', async () => {
  const root = dir(); const { s, id } = await one(root);
  s.putSeg(id, seg(1), WAV); s.putSeg(id, seg(2), WAV);
  const f = path.join(root, id, '1.hc'); const raw = fs.readFileSync(f);
  for (const at of [0, 4, 9, 25, 60, raw.length - 1]) {
    const bad = Buffer.from(raw); bad[at] ^= 1; fs.writeFileSync(f, bad);
    assert.strictEqual(s.readSeg(id, 1).ok, false, `${at} バイト目`);
  }
  for (const len of [0, 3, 35, raw.length - 1]) {
    fs.writeFileSync(f, raw.subarray(0, len));
    assert.deepStrictEqual(s.readSeg(id, 1), { ok: false, code: 'broken' }, `${len} バイト`);
  }
  assert.deepStrictEqual(s.segs(id), { segs: [seg(2)], bad: [{ n: 1, code: 'broken' }] });
  assert.ok(fs.existsSync(f));
});

test('HC-T2: 別の会議・別の番号のファイルと入れ替えると開かない', async () => {
  const root = dir(); const { s, id } = await one(root);
  const other = s.create(META, HOLD()).id;
  s.putSeg(id, seg(1), WAV); s.putSeg(id, seg(2), WAV); s.putSeg(other, seg(1), WAV);
  const p = (i, n) => path.join(root, i, `${n}.hc`);
  fs.copyFileSync(p(other, 1), p(id, 1));
  assert.deepStrictEqual(s.readSeg(id, 1), { ok: false, code: 'broken' }, '別の会議');
  fs.copyFileSync(p(id, 2), p(id, 1));
  assert.deepStrictEqual(s.readSeg(id, 1), { ok: false, code: 'broken' }, '別の番号');
  fs.copyFileSync(path.join(root, other, 'meta.hc'), path.join(root, id, 'meta.hc'));
  assert.deepStrictEqual(s.readMeta(id), { ok: false, code: 'broken' });
});

test('HC-T2: 鍵を開けない・壊れている・無くなった時、黙って新しい鍵を作らない。一時的なら、次に読み直す', async () => {
  const root = dir(); const { s, id } = await one(root); s.putSeg(id, seg(1), WAV);
  const keyFile = path.join(root, 'key.json'); const before = fs.readFileSync(keyFile);

  const wrong = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await wrong.ready(), { ok: false, code: 'key-unreadable' });
  assert.deepStrictEqual(wrong.putSeg(id, seg(2), WAV), { ok: false, code: 'no-key' });
  assert.ok(before.equals(fs.readFileSync(keyFile)), '鍵のファイルを書き換えた');

  const safe = fakeSafe(); safe.down = true; const t = make(root, safe);
  assert.deepStrictEqual(await t.ready(), { ok: false, code: 'key-unreadable' });
  safe.down = false;
  assert.deepStrictEqual(await t.ready(), { ok: true });
  assert.strictEqual(t.readSeg(id, 1).ok, true);

  fs.writeFileSync(keyFile, '{"schema":1,');
  assert.deepStrictEqual(await make(root).ready(), { ok: false, code: 'key-broken' });
  assert.strictEqual(fs.readFileSync(keyFile, 'utf8'), '{"schema":1,', '壊れた鍵のファイルを動かした');

  fs.rmSync(keyFile);
  assert.deepStrictEqual(await make(root).ready(), { ok: false, code: 'key-lost' }, '残した音声があるのに、鍵だけが無い');
  assert.ok(!fs.existsSync(keyFile));
});

test('HC-T2: ［新しく始める］で新しい鍵を足す。古い鍵と古い音声は消さず、開けるようになれば読める', async () => {
  const root = dir(); const { s, id } = await one(root); s.putSeg(id, seg(1), WAV);
  const b = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await b.newKey(), { ok: true });
  assert.deepStrictEqual(await b.ready(), { ok: true });
  assert.deepStrictEqual(b.readSeg(id, 1), { ok: false, code: 'no-key' }, '開けない古い物');
  const id2 = b.create(META, HOLD()).id; b.putSeg(id2, seg(1), WAV);
  assert.strictEqual(b.readSeg(id2, 1).ok, true);
  assert.strictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'key.json'), 'utf8')).keys).length, 2);
  const b2 = make(root, fakeSafe({ pc: 'B' })); assert.deepStrictEqual(await b2.ready(), { ok: true });
  assert.strictEqual(b2.readSeg(id2, 1).ok, true);

  // 壊れた鍵のファイルからも始められる。壊れた物は別の名前で残す
  fs.writeFileSync(path.join(root, 'key.json'), 'xx');
  const c = make(root); assert.deepStrictEqual(await c.newKey(), { ok: true });
  assert.ok(fs.readdirSync(root).some((f) => f.startsWith('key.json.broken-')));
  assert.deepStrictEqual(c.readSeg(id, 1), { ok: false, code: 'no-key' });
});

test('HC-T2: 暗号の使えない PC では断り、ファイルを1つも作らない', async () => {
  for (const [o, platform] of [[{ avail: false }, 'win32'], [{ backend: 'basic_text' }, 'linux'], [{ backend: 'unknown' }, 'linux']]) {
    const root = path.join(dir(), 'hc'); const s = make(root, fakeSafe(o), { platform });
    assert.deepStrictEqual(await s.ready(), { ok: false, code: 'unavailable' });
    assert.deepStrictEqual(await s.newKey(), { ok: false, code: 'unavailable' });
    assert.strictEqual(s.create(META, HOLD()).ok, false);
    assert.ok(!fs.existsSync(root));
  }
});

test('HC-T2: 鍵が無くても hold.json だけで、直近だけの会議を片付ける。手で残した番号と、境目より前は残る', async () => {
  const root = dir(); const { s, id } = await one(root);
  for (let n = 1; n <= 9; n++) s.putSeg(id, seg(n), WAV);
  s.writeHold(id, HOLD({ mode: 'rolling', fullTo: 3, keep: [6, 7] }));
  const t = make(root, fakeSafe({ pc: 'B' }));
  assert.deepStrictEqual(await t.ready(), { ok: false, code: 'key-unreadable' });
  assert.deepStrictEqual(t.sweepHeld(id), [4, 5, 8, 9]);
  assert.deepStrictEqual(t.numbers(id), [1, 2, 3, 6, 7]);
  assert.strictEqual(t.hold(id), null, '片付けの済んだ印を消す');
  assert.ok(fs.existsSync(path.join(root, id, 'meta.hc')));
});

test('HC-T2: 全部残す会議と、hold.json の無い・壊れた・形の違う会議は、鍵の有無に関わらず何も消さない', async () => {
  const root = dir(); const { s, id } = await one(root);
  for (let n = 1; n <= 3; n++) s.putSeg(id, seg(n), WAV);
  const h = path.join(root, id, 'hold.json');
  const cases = [
    () => s.writeHold(id, HOLD()),
    () => fs.writeFileSync(h, '{"schema":1,"mode":"rolling"'),
    () => fs.writeFileSync(h, JSON.stringify({ schema: 1, mode: 'rolling', fullTo: 0, startedAt: 1, lastAt: 2 })),
    () => fs.writeFileSync(h, JSON.stringify({ schema: 1, mode: 'rolling', fullTo: 'x', startedAt: 1, lastAt: 2, keep: [] })),
    () => fs.rmSync(h),
  ];
  for (const f of cases) {
    f();
    for (const t of [s, make(root, fakeSafe({ pc: 'B' }))]) assert.deepStrictEqual(t.sweepHeld(id), []);
    assert.deepStrictEqual(s.numbers(id), [1, 2, 3]);
  }
});

test('HC-T2: 番号で消す・会議ごと消す。ほかの会議と鍵には触らない。知らない名前のファイルがあっても落ちない', async () => {
  const root = dir(); const { s, id } = await one(root); const other = s.create(META, HOLD()).id;
  for (let n = 1; n <= 4; n++) { s.putSeg(id, seg(n), WAV); s.putSeg(other, seg(n), WAV); }
  fs.writeFileSync(path.join(root, id, 'desktop.ini'), 'x'); fs.mkdirSync(path.join(root, 'memo'));
  assert.deepStrictEqual(s.dropSegs(id, [1, 3, 99]), [1, 3]);
  assert.deepStrictEqual(s.numbers(id), [2, 4]);
  assert.strictEqual(s.drop(id), true);
  assert.deepStrictEqual(s.list(), [other]);
  assert.deepStrictEqual(s.numbers(other), [1, 2, 3, 4]);
  assert.strictEqual(s.readSeg(other, 1).ok, true);
});

test('HC-T2: 会議の印と番号の形を確かめ、置き場の外に触らない', async () => {
  const root = path.join(dir(), 'hc'); const { s, id } = await one(root);
  const out = path.join(root, '..', 'secrets.json'); fs.writeFileSync(out, 'x');
  for (const bad of ['..', '../', '', null, undefined, 'ZZZZZZZZZZZZZZZZ', `${id}/..`, '../secrets.json']) {
    assert.deepStrictEqual(s.putSeg(bad, seg(1), WAV), { ok: false, code: 'bad-id' });
    assert.deepStrictEqual(s.readSeg(bad, 1), { ok: false, code: 'bad-id' });
    assert.deepStrictEqual(s.readMeta(bad), { ok: false, code: 'bad-id' });
    assert.strictEqual(s.drop(bad), false); assert.deepStrictEqual(s.dropSegs(bad, [1]), []); assert.deepStrictEqual(s.sweepHeld(bad), []);
  }
  for (const n of [0, -1, 1.5, '1', '../x', NaN]) assert.deepStrictEqual(s.putSeg(id, { ...seg(1), n }, WAV), { ok: false, code: 'bad-id' });
  assert.strictEqual(fs.readFileSync(out, 'utf8'), 'x', 'secrets.json に触った');
});

test('HC-T2: 書けない時は投げずに符号を返し、一時ファイルを残さない。落ちて残った一時ファイルは片付ける', async () => {
  const root = dir(); const { id } = await one(root);
  const full = { ...fs, writeFileSync: (f, ...a) => { if (typeof f === 'number' || String(f).includes('.hc')) { const e = new Error('full'); e.code = 'ENOSPC'; throw e; } return fs.writeFileSync(f, ...a); } };
  const t = make(root, fakeSafe(), { fs: full }); await t.ready();
  assert.deepStrictEqual(t.putSeg(id, seg(1), WAV), { ok: false, code: 'ENOSPC' });
  assert.deepStrictEqual(t.writeMeta(id, { ...META, state: 'done' }), { ok: false, code: 'ENOSPC' });
  const s = make(root); await s.ready();
  assert.strictEqual(s.readMeta(id).meta.state, 'rec', '前の会議のようすが壊れた');
  assert.ok(!files(root).some((f) => f.endsWith('.tmp')), files(root).join());

  fs.writeFileSync(path.join(root, id, '5.hc.123-ab.tmp'), 'half'); fs.writeFileSync(path.join(root, id, 'hold.json.12-ab.tmp'), '{');
  assert.deepStrictEqual(s.numbers(id), [], '書きかけを区間に数えた');
  assert.strictEqual(s.cleanTemps(), 2);
  assert.ok(!files(root).some((f) => f.endsWith('.tmp')));
});

test('HC-T2: 鍵の包み直しを求められたら包み直す。書けなくても今の鍵で続ける', async () => {
  const root = dir(); const { s, id } = await one(root); s.putSeg(id, seg(1), WAV);
  const keyFile = path.join(root, 'key.json'); const before = fs.readFileSync(keyFile, 'utf8');
  const locked = fakeSafe(); locked.reEncrypt = true; locked.salt = 1;
  const w = make(root, locked, { fs: faultyFs([{ op: 'open', match: /key\.json/, code: 'EACCES', times: Infinity }]) });
  assert.deepStrictEqual(await w.ready(), { ok: true }, '書き戻せない');
  assert.strictEqual(w.readSeg(id, 1).ok, true);
  assert.strictEqual(fs.readFileSync(keyFile, 'utf8'), before);
  const safe = fakeSafe(); safe.reEncrypt = true; safe.salt = 1; const t = make(root, safe);
  assert.deepStrictEqual(await t.ready(), { ok: true });
  assert.strictEqual(safe.encs, 1);
  assert.notStrictEqual(fs.readFileSync(keyFile, 'utf8'), before, '包み直した鍵を書いていない');
  assert.strictEqual(t.readSeg(id, 1).ok, true);
  const u = make(root); await u.ready(); assert.strictEqual(u.readSeg(id, 1).ok, true);
});

test('HC-T2: 名前の変更をウイルス対策に掴まれたら待ってやり直す。だめなら、書きかけを残さず符号を返す', async (t) => {
  t.mock.method(J, 'sleepSync', () => {});
  const root = path.join(dir(), 'hc'); const { id } = await one(root);
  const busy = (times) => make(root, fakeSafe(), { fs: faultyFs([{ op: 'rename', match: /\d\.hc$/, code: 'EBUSY', times }]) });
  const a = busy(2); await a.ready();
  assert.deepStrictEqual(a.putSeg(id, seg(1), WAV), { ok: true });
  assert.strictEqual(a.readSeg(id, 1).ok, true);
  const b = busy(Infinity); await b.ready();
  assert.deepStrictEqual(b.putSeg(id, seg(2), WAV), { ok: false, code: 'EBUSY' });
  assert.ok(!files(root).some((f) => f.endsWith('.tmp')), files(root).join());
  assert.deepStrictEqual(b.numbers(id), [1]);
});

test('HC-T2: ［新しく始める］を続けて2度押しても、間に書いた音声は、起動し直しても開ける', async () => {
  const root = dir(); await one(root);
  const safe = fakeSafe(); let first; const gate = new Promise((ok) => { first = ok; });
  safe.wait = (n) => (n === 2 ? gate : null);
  const s = make(root, safe); await s.ready();
  const two = [s.newKey(), s.newKey()];
  await new Promise((ok) => { setTimeout(ok, 30); });
  const id = s.create(META, HOLD()).id; assert.deepStrictEqual(s.putSeg(id, seg(1), WAV), { ok: true });
  first(); assert.deepStrictEqual(await Promise.all(two), [{ ok: true }, { ok: true }]);
  assert.deepStrictEqual(s.putSeg(id, seg(2), WAV), { ok: true });
  const t = make(root); await t.ready();
  assert.deepStrictEqual(t.segs(id), { segs: [seg(1), seg(2)], bad: [] });
});

test('HC-T2: 一時的に開けなかった古い鍵は、開けるようになれば、起動し直さなくても使う', async () => {
  const root = dir(); const { id } = await one(root); const { s: w } = { s: make(root) }; await w.ready(); w.putSeg(id, seg(1), WAV);
  const safe = fakeSafe(); safe.down = true; const s = make(root, safe);
  assert.deepStrictEqual(await s.ready(), { ok: false, code: 'key-unreadable' });
  assert.deepStrictEqual(await s.newKey(), { ok: true });
  assert.deepStrictEqual(await s.ready(), { ok: true }, '今の鍵は使える');
  assert.deepStrictEqual(s.readSeg(id, 1), { ok: false, code: 'no-key' });
  safe.down = false;
  assert.deepStrictEqual(await s.ready(), { ok: true });
  assert.strictEqual(s.readSeg(id, 1).ok, true);
});

test('HC-T2: 一覧を読めない時を「何も無い」にしない。印を消さず、新しい鍵も作らない', async (t) => {
  t.mock.method(J, 'sleepSync', () => {});
  const root = dir(); const { s, id } = await one(root); s.putSeg(id, seg(1), WAV); s.writeHold(id, HOLD({ mode: 'rolling' }));
  const blind = new Proxy(fs, { get: (o, k) => (k === 'readdirSync' ? () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } : (typeof o[k] === 'function' ? o[k].bind(o) : o[k])) });
  const b = make(root, fakeSafe(), { fs: blind }); await b.ready();
  assert.strictEqual(b.list(), null); assert.strictEqual(b.numbers(id), null); assert.strictEqual(b.usage(), null);
  assert.deepStrictEqual(b.segs(id), { segs: [], bad: [], code: 'unlisted' });
  assert.deepStrictEqual(b.sweepHeld(id), []);
  assert.ok(s.hold(id), '印を消した');
  assert.deepStrictEqual(s.sweepHeld(id), [1]);
  fs.unlinkSync(path.join(root, 'key.json'));
  assert.deepStrictEqual(await make(root, fakeSafe(), { fs: blind }).ready(), { ok: false, code: 'key-lost' });
  assert.ok(!fs.existsSync(path.join(root, 'key.json')));
});

test('HC-T2: 読む時に一度掴まれても読める。ディスクまで書く合図は必ず出し、断る置き場でも書ける', async (t) => {
  t.mock.method(J, 'sleepSync', () => {});
  const root = dir(); const { id } = await one(root);
  let syncs = 0;
  const f = faultyFs([{ op: 'read', match: /1\.hc$/, code: 'EBUSY', times: 1 }, { op: 'fsync', match: /./, code: 'EPERM', times: Infinity }]);
  const s = make(root, fakeSafe(), { fs: new Proxy(f, { get: (o, k) => (k === 'fsyncSync' ? (fd) => { syncs += 1; return o.fsyncSync(fd); } : o[k]) }) });
  await s.ready();
  assert.deepStrictEqual(s.putSeg(id, seg(1), WAV), { ok: true });
  assert.strictEqual(syncs, 1);
  assert.strictEqual(s.readSeg(id, 1).ok, true);
  const io = make(root, fakeSafe(), { fs: faultyFs([{ op: 'fsync', match: /./, code: 'EIO', times: Infinity }]) }); await io.ready();
  assert.deepStrictEqual(io.putSeg(id, seg(2), WAV), { ok: false, code: 'EIO' }, '書けていないのに ok にした');
});

test('HC-T2: 音声でない物・読めない形の印は、投げずに断る', async () => {
  const { s, id } = await one(dir());
  for (const wav of [undefined, null, 5, 'RIFF', new Int16Array([1000, 2000])]) assert.deepStrictEqual(s.putSeg(id, seg(1), wav), { ok: false, code: 'bad-wav' });
  assert.deepStrictEqual(s.putSeg(id, null, WAV), { ok: false, code: 'bad-id' });
  assert.deepStrictEqual(s.putSeg(id, seg(1), new Uint8Array(WAV)), { ok: true });
  const before = s.hold(id);
  for (const h of [{ mode: 'rolling' }, { ...HOLD(), keep: null }, null]) assert.deepStrictEqual(s.writeHold(id, h), { ok: false, code: 'bad-hold' });
  assert.deepStrictEqual(s.hold(id), before);
});
