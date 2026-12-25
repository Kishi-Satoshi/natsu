/*
 * hc-flow.test.js — ハラスメントチェックの流れ（src/hc/flow.js）
 * 計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 5・6。置き場は本物、時計・空き・AI・議事録は偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { faultyFs } = require('./helpers/faulty-fs');
const { holdOf } = require('../src/hc/flow');
const { rig, feed, MIN, GB, T0, WAV, fakeSafe } = require('./helpers/hc');

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const only = (r) => { const all = r.store.list(); assert.strictEqual(all.length, 1); return all[0]; };

// ---- タスク 5: 録音中

test('HC-T5: 平文の印: 境目より前の区間は、間に消してよい番号が挟まっても残す番号に入る。候補の前後も入る', () => {
  const row = (n, at) => ({ n, atMs: at * MIN, ms: MIN, src: 'mic' });
  const meta = { mode: 'rolling', startedAt: 1, fullToMs: 10 * MIN, marks: [{ atMs: 40 * MIN }], table: [row(1, 8), row(2, 10), row(3, 9), row(4, 30), row(5, 41), { n: 6, atMs: null, ms: MIN }] };
  assert.deepStrictEqual(holdOf(meta, 2), { mode: 'rolling', fullTo: 1, startedAt: 1, lastAt: 2, keep: [3, 5, 6] });
  assert.deepStrictEqual(holdOf({ ...meta, mode: 'full' }, 2).keep, []);
});

test('HC-T5: 使わない人・使えない人の会議では何も始めず、置き場も作らない', async () => {
  for (const env of [{ on: false }, { allowed: false }]) {
    const r = await rig({ env, ready: false });
    assert.strictEqual(r.flow.start({ pageId: 'p' }), '');
    r.flow.segment('', { n: 1, atMs: 0, durationMs: MIN }, WAV); await r.flow.flush('');
    assert.deepStrictEqual(await r.flow.mark('', 0), { ok: false, code: 'off' });
    assert.ok(!fs.existsSync(r.root));
  }
});

test('HC-T5: 届いた区間を順に暗号で書く。録音の道には、ディスクに触る前に返す', async () => {
  const f = faultyFs([]); const r = await rig({ fsx: f });
  const before = f.syncCalls();
  const id = r.flow.start({ pageId: 'p', startedAt: T0 });
  feed(r.flow, id, 0, 3); feed(r.flow, id, 0, 3, { src: 'loopback', n0: 4 });
  assert.strictEqual(f.syncCalls(), before, 'その場でディスクに触った');
  await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), range(1, 6));
  assert.deepStrictEqual(r.store.readSeg(id, 5).seg, { n: 5, atMs: MIN, durationMs: MIN, src: 'loopback', wall: T0 + MIN });
  assert.strictEqual(r.store.readMeta(id).meta.state, 'rec');
  assert.deepStrictEqual([r.store.hold(id).mode, r.store.hold(id).startedAt], ['full', T0]);
});

test('HC-T5: 直近だけの会議は、直近 5 分だけを持ち回り、手で残した前後 5 分は残す。終わったら直近 5 分も消える', async () => {
  for (const o of [{ localOnly: true }, { env: { ai: 'codex' } }]) {
    const r = await rig(o); const id = r.flow.start({ pageId: 'p', localOnly: o.localOnly });
    feed(r.flow, id, 0, 10); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), range(6, 10));
    assert.deepStrictEqual(await r.flow.mark(id, 10 * MIN), { ok: true });
    feed(r.flow, id, 10, 30); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), [...range(6, 15), ...range(26, 30)]);
    await r.flow.end(id, { endMs: 30 * MIN, pauses: [] });
    assert.deepStrictEqual(r.store.numbers(id), range(6, 15));
    const { meta } = r.store.readMeta(id);
    assert.deepStrictEqual([meta.state, meta.judge, meta.why], ['done', false, o.localOnly ? 'local' : 'ai']);
    assert.strictEqual(r.store.hold(id), null, '片付いたのに平文の印が残った');
  }
});

test('HC-T5: 手で残した所の無い直近だけの会議は、終わったら跡を残さない', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p', localOnly: true });
  feed(r.flow, id, 0, 8); await r.flow.end(id, { endMs: 8 * MIN });
  assert.deepStrictEqual(r.store.list(), []);
  assert.deepStrictEqual(fs.readdirSync(r.root).filter((n) => n.includes(id)), []);
});

test('HC-T5: 途中でオフラインモードにしても、それまでの音声が残る。境目より前に始まり、後から届いた区間も残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 10);
  r.flow.setMode(id, { to: 'rolling', why: 'local', atMs: 10 * MIN });
  r.flow.segment(id, { n: 11, atMs: 10 * MIN, durationMs: MIN, src: 'mic', wall: 0 }, WAV);
  r.flow.segment(id, { n: 12, atMs: 9 * MIN, durationMs: 2 * MIN, src: 'loopback', wall: 0 }, WAV);
  feed(r.flow, id, 12, 30); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), 12, ...range(26, 30)]);
  const h = r.store.hold(id);
  assert.ok(h.mode === 'rolling' && h.fullTo === 12, JSON.stringify(h));
  await r.flow.end(id, { endMs: 30 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), 12]);
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.state, meta.why, meta.judge], ['unread', 'local', false]);
});

test('HC-T5: この会議の音声は残さない: 前の音声も消え、後の音声も書かない。残すを選べば、手で残した所だけが残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 5); await r.flow.mark(id, 4 * MIN);
  await r.flow.discard(id, false); feed(r.flow, id, 5, 8);
  assert.deepStrictEqual(await r.flow.mark(id, 7 * MIN), { ok: false, code: 'off' });
  assert.deepStrictEqual(r.store.list(), []);
  await r.flow.end(id, { endMs: 8 * MIN }); await r.flow.sweep();
  assert.deepStrictEqual([r.store.list(), r.asked.length], [[], 0]);

  const k = await rig(); const b = k.flow.start({ pageId: 'p' });
  feed(k.flow, b, 0, 20); await k.flow.mark(b, 10 * MIN);
  await k.flow.discard(b, true); feed(k.flow, b, 20, 22);
  await k.flow.end(b, { endMs: 22 * MIN }); await k.flow.sweep();
  assert.deepStrictEqual(k.store.numbers(b), range(6, 15));
  assert.deepStrictEqual([k.store.readMeta(b).meta.state, k.asked.length], ['done', 0]);
});

test('HC-T5: 空きが 2GB を切ったら直近だけに替え、取った音声は消さず、判定は続ける。1回だけ知らせる', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 10); await r.flow.flush(id);
  r.e.free = 1.9 * GB;
  feed(r.flow, id, 10, 30); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [...range(1, 10), ...range(26, 30)]);
  r.e.free = 100 * GB; feed(r.flow, id, 30, 32); await r.flow.flush(id);
  assert.ok(!r.store.numbers(id).includes(26), '空きが戻っても、全部残す形には戻さない');
  await r.flow.end(id, { endMs: 32 * MIN });
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.mode, meta.judge, meta.state, meta.fullToMs], ['rolling', true, 'wait', 10 * MIN]);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['space']);
});

test('HC-T5: 空きが 500MB を切ったら何も書かず、残せなかった所として覚える。手で残した所は消さない', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 5); await r.flow.mark(id, 4 * MIN); await r.flow.flush(id);
  r.e.free = 0.4 * GB; feed(r.flow, id, 5, 7); await r.flow.end(id, { endMs: 7 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), range(1, 5));
  assert.deepStrictEqual(r.store.readMeta(id).meta.noAudio, [{ atMs: 5 * MIN, ms: MIN }, { atMs: 6 * MIN, ms: MIN }]);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['lost']);
});

test('HC-T5: 書けなければ同じ音声でもう一度書く。だめなら残せなかった所にして、次の区間へ進む', async () => {
  for (const [times, left, lost] of [[1, [1, 2, 3], 0], [2, [1, 3], 1]]) {
    const r = await rig({ fsx: faultyFs([{ op: 'write', match: /[/\\]2\.hc/, code: 'EIO', times }]) });
    const id = r.flow.start({ pageId: 'p' }); feed(r.flow, id, 0, 3); await r.flow.flush(id);
    assert.deepStrictEqual(r.store.numbers(id), left);
    assert.strictEqual(r.told.length, lost);
  }
});

test('HC-T5: 書く列が 60MB を超えたら、後の分は残せなかった所にする（メモリを食い尽くさない）', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' });
  const big = Buffer.alloc(25 * 1024 * 1024);
  for (let n = 1; n <= 4; n++) r.flow.segment(id, { n, atMs: (n - 1) * MIN, durationMs: MIN, src: 'mic', wall: 0 }, big);
  await r.flow.end(id, { endMs: 4 * MIN });
  assert.deepStrictEqual(r.store.numbers(id), [1, 2]);
  assert.strictEqual(r.store.readMeta(id).meta.noAudio.length, 2);
});

test('HC-T5: 鍵がまだ使えない間の音声は残せないが、使えるようになれば、その会議の途中からでも残す', async () => {
  const seed = await rig(); const old = seed.flow.start({ pageId: 'q' }); await seed.flow.flush(old);
  const safe = fakeSafe(); safe.down = true;
  const r = await rig({ root: seed.root, safe }); const id = r.flow.start({ pageId: 'p' });
  feed(r.flow, id, 0, 1); await r.flow.flush(id);
  assert.deepStrictEqual(r.told.map((x) => x.kind), ['lost']);
  safe.down = false; feed(r.flow, id, 1, 3); await r.flow.flush(id);
  assert.deepStrictEqual(r.store.numbers(id), [2, 3]);
  await r.flow.end(id, { endMs: 3 * MIN });
  assert.strictEqual(r.store.readMeta(id).meta.noAudio.length, 1);
});

test('HC-T5: 手で残した印は、平文の印を先に書く（鍵を失っても、手で残した所は片付けで消えない）', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p', localOnly: true });
  feed(r.flow, id, 0, 10); await r.flow.mark(id, 10 * MIN); feed(r.flow, id, 10, 25); await r.flow.flush(id);
  const lone = await rig({ root: r.root, safe: fakeSafe({ pc: 'B' }) });
  await lone.flow.sweep();
  assert.deepStrictEqual(lone.store.numbers(id), range(6, 15));
});

test('HC-T5: 続けて2つの会議があっても混ざらない。前の会議を締める間に、次の会議が始まってよい', async () => {
  const r = await rig(); const a = r.flow.start({ pageId: 'a' }); feed(r.flow, a, 0, 3);
  const done = r.flow.end(a, { endMs: 3 * MIN });
  const b = r.flow.start({ pageId: 'b' }); feed(r.flow, b, 0, 2);
  r.flow.segment(a, { n: 9, atMs: 3 * MIN, durationMs: MIN, src: 'mic' }, WAV);
  await done; await r.flow.flush(b);
  assert.deepStrictEqual([r.store.numbers(a), r.store.numbers(b)], [[1, 2, 3], [1, 2]]);
  assert.deepStrictEqual([r.store.readMeta(a).meta.pageId, r.store.readMeta(b).meta.pageId], ['a', 'b']);
});

test('HC-T5: 途中で機能をオフにしたら、新しい音声を書かず、判定もしない。それまでの音声は残る', async () => {
  const r = await rig(); const id = r.flow.start({ pageId: 'p' }); feed(r.flow, id, 0, 3);
  r.flow.setMode(id, { to: 'off', why: 'off', atMs: 3 * MIN }); feed(r.flow, id, 3, 6);
  await r.flow.end(id, { endMs: 6 * MIN }); await r.flow.sweep();
  assert.deepStrictEqual(r.store.numbers(id), [1, 2, 3]);
  const { meta } = r.store.readMeta(id);
  assert.deepStrictEqual([meta.state, meta.why, r.asked.length], ['unread', 'off', 0]);
});

test('HC-T5: 記録には符号と数だけ。題名・ページの印・文を書かない', async () => {
  const r = await rig({ fsx: faultyFs([{ op: 'write', match: /[/\\]1\.hc/, code: 'EIO', times: 9 }]) });
  const id = r.flow.start({ pageId: 'page-secret' }); feed(r.flow, id, 0, 2); await r.flow.end(id, { endMs: 2 * MIN });
  assert.ok(r.logs.length && !r.logs.join('\n').includes('page-secret'));
  assert.ok(!fs.readFileSync(path.join(r.root, 'hc.log'), 'utf8').includes('page-secret'));
});

// ---- タスク 6a: 会議の後のふつうの道

const H = 60 * MIN;
const line = (m, text = `発言${m}`, o = {}) => ({ id: `s${m}`, atMs: m * MIN, src: 'mic', text, ...o });
const found = (...ns) => ({ ok: true, text: JSON.stringify({ items: ns.map((n) => ({ n, code: 'P2' })) }) });
const none = () => ({ ok: true, text: '{"items":[]}' });
/** mins 分の会議を録って締める。1 分に1つの発言。行の番号は分+1 */
async function meeting(r, mins = 60, { pageId = 'p', hand = [] } = {}) {
  const id = r.flow.start({ pageId, startedAt: r.e.t });
  feed(r.flow, id, 0, mins);
  for (const at of hand) await r.flow.mark(id, at * MIN);
  r.e.t += mins * MIN;
  await r.flow.end(id, { endMs: mins * MIN, pauses: [] });
  r.e.lines = range(0, mins - 1).map((m) => line(m));
  return id;
}
const see = (r, id) => r.flow.results().find((x) => x.id === id);
const go = async (r, ms = MIN) => { r.e.t += ms; await r.flow.sweep(); };

test('HC-T6a: 会議の後の見回りで判定し、候補の前後 5 分と手で残した所のほかを消す', async () => {
  const r = await rig({ answer: () => found(31) }); const id = await meeting(r, 60, { hand: [10] });
  assert.strictEqual(r.store.numbers(id).length, 60);
  await go(r);
  assert.deepStrictEqual(r.store.numbers(id), [...range(6, 15), ...range(26, 35)]);
  const x = see(r, id);
  assert.deepStrictEqual([x.state, x.partial, x.more, x.rest, x.pageId], ['done', false, false, false, 'p']);
  assert.deepStrictEqual(x.marks.map((m) => [m.atMs, m.by, m.code, m.seen, m.audio]), [[10 * MIN, 'hand', '', true, true], [30 * MIN, 'ai', 'P2', false, true]]);
  assert.deepStrictEqual(x.marks[1].lines.map((l) => l.text), range(25, 35).map((m) => `発言${m}`));
  assert.strictEqual(x.marks[0].lines.length, 11, '手で残した所にも、前後の文を付ける');
  assert.match(r.asked[0].system, /^会議の文字起こしを読み/); assert.match(r.asked[0].input, /^1\t00:00\tマイク\t発言0\n/);
  assert.deepStrictEqual(r.told.map((t) => [t.kind, t.pageId]), [['found', 'p']]);
  await go(r); assert.strictEqual(r.asked.length, 1, '済んだ会議をもう一度頼んだ');
});

test('HC-T6a: 候補が無ければ音声を全部消し、知らせない。結果には「調べた・候補なし」として残る', async () => {
  const r = await rig(); const id = await meeting(r); await go(r);
  assert.deepStrictEqual(r.store.numbers(id), []);
  assert.deepStrictEqual([see(r, id).state, see(r, id).marks, r.told], ['done', [], []]);
});

test('HC-T6a: 自動で文字にする区間が残る間・要約の間・録音の間は判定しない。要約が走らない会議でも判定する', async () => {
  for (const [on, off] of [[{ pending: { auto: 1, held: 0 } }, { pending: { auto: 0, held: 0 } }], [{ summary: true }, { summary: false }], [{ recording: true }, { recording: false }]]) {
    const r = await rig(); await meeting(r); Object.assign(r.e, on);
    await go(r); assert.strictEqual(r.asked.length, 0, JSON.stringify(on));
    Object.assign(r.e, off); await go(r); assert.strictEqual(r.asked.length, 1);
  }
});

test('HC-T6a: 長い会議を分けて頼む途中で録音が始まったら、そこで止め、後で続きから頼む', async () => {
  const r = await rig(); r.e.lines = [];
  const id = await meeting(r, 60); r.e.lines = range(0, 59).map((m) => line(m, 'あ'.repeat(2000)));
  const at = []; const base = r.asked;
  const s = await rig({ root: r.root, env: { t: r.e.t, lines: r.e.lines }, answer: (q) => { at.push(Number(q.input.split('\t')[0])); if (at.length === 1) s.e.recording = true; return found(at.at(-1)); } });
  await go(s); assert.strictEqual(at.length, 1);
  s.e.recording = false; await go(s);
  assert.ok(at.length >= 3 && new Set(at).size === at.length, `同じ所を2度頼んだ: ${at}`);
  assert.strictEqual(see(s, id).marks.length, at.length); assert.strictEqual(base.length, 0);
});

test('HC-T6a: 判定の途中で落ちても、起動し直して続きをする', async () => {
  const r = await rig({ answer: () => new Promise(() => {}) }); const id = await meeting(r);
  r.flow.sweep(); await new Promise((ok) => { setTimeout(ok, 50); });
  assert.strictEqual(r.flow.busy(), true);
  const s = await rig({ root: r.root, env: { t: r.e.t, lines: r.e.lines }, answer: () => found(5) }); await go(s);
  assert.deepStrictEqual([see(s, id).state, see(s, id).marks.length, s.flow.busy()], ['done', 1, false]);
});

test('HC-T6a: 録音の途中で落ちた会議は、最後に書いた時を終わりとみなして、終わった時と同じに扱う', async () => {
  const r = await rig(); const full = r.flow.start({ pageId: 'a', startedAt: T0 }); feed(r.flow, full, 0, 20); await r.flow.flush(full);
  const roll = r.flow.start({ pageId: 'b', localOnly: true }); feed(r.flow, roll, 0, 20); await r.flow.flush(roll); await r.flow.mark(roll, 3 * MIN); feed(r.flow, roll, 20, 30); await r.flow.flush(roll);
  r.store.dropSegs(full, [4]);
  const s = await rig({ root: r.root, env: { t: T0 + H, lines: range(0, 19).map((m) => line(m)) }, answer: () => found(10) });
  await go(s);
  const a = see(s, full);
  assert.deepStrictEqual([a.state, a.endMs, a.marks.length], ['done', 20 * MIN, 1]);
  assert.deepStrictEqual(s.store.numbers(full), range(5, 14));
  assert.deepStrictEqual([see(s, roll).state, s.store.numbers(roll)], ['done', []], '3 分の所は、持ち回りで消えた後に押した');
});

test('HC-T6a: 候補が会議の半分を超えても、前後 5 分だけを残す。音声の無い候補には、そう付ける', async () => {
  const r = await rig({ answer: () => found(...range(1, 40).map((n) => n)) }); const id = await meeting(r, 60);
  await go(r); assert.deepStrictEqual(r.store.numbers(id), range(1, 44));
  const s = await rig({ answer: () => found(20) }); const b = s.flow.start({ pageId: 'p' }); feed(s.flow, b, 0, 5); await s.flow.flush(b);
  s.e.free = 1 * GB; feed(s.flow, b, 5, 40); await s.flow.end(b, { endMs: 40 * MIN }); s.e.lines = range(0, 39).map((m) => line(m)); await go(s);
  assert.deepStrictEqual([see(s, b).marks[0].audio, s.store.numbers(b)], [false, []]);
});

// ---- タスク 6b: 待つ・やめる

const fail = (code) => ({ ok: false, code });

test('HC-T6b: 上限・つながらない・ログインが要る間は 15 分おきに頼み直し、戻れば読む', async () => {
  for (const code of ['limit', 'offline', 'not-logged-in']) {
    let ok = false; const r = await rig({ answer: () => (ok ? found(3) : fail(code)) }); const id = await meeting(r);
    await go(r); await go(r, 5 * MIN); assert.strictEqual(r.asked.length, 1, '15 分たつ前に頼んだ');
    await go(r, 11 * MIN); assert.strictEqual(r.asked.length, 2);
    ok = true; await go(r, 16 * MIN);
    assert.deepStrictEqual([see(r, id).state, see(r, id).marks.length], ['done', 1]);
  }
});

test('HC-T6b: 24 時間で頼み直しをやめても、音声は1つも消えない。「候補なし」にもしない。時計が戻っても進んでも同じ', async () => {
  const r = await rig({ answer: () => fail('limit') }); const id = await meeting(r);
  for (let i = 0; i < 30; i++) await go(r, H);
  assert.deepStrictEqual([see(r, id).state, see(r, id).why, see(r, id).rest], ['unread', 'failed', true]);
  assert.strictEqual(r.store.numbers(id).length, 60);
  const n = r.asked.length; await go(r, 5 * H); assert.strictEqual(r.asked.length, n, 'やめた後に頼んだ');
  r.e.t -= 400 * 24 * H; await go(r); r.e.t += 4000 * 24 * H; await go(r);
  assert.strictEqual(r.store.numbers(id).length, 60);
});

test('HC-T6b: 時計が戻って、次に頼む時刻がずっと先になったら、今頼む', async () => {
  let ok = false; const r = await rig({ answer: () => (ok ? none() : fail('limit')) }); const id = await meeting(r); await go(r);
  ok = true; r.e.t -= 3 * H; await r.flow.sweep();
  assert.strictEqual(see(r, id).state, 'done');
});

test('HC-T6b: 2 日閉じていても、次に開いてつながった後に1回は頼む', async () => {
  const r = await rig({ answer: () => fail('offline') }); const id = await meeting(r); await go(r);
  let on = false; const s = await rig({ root: r.root, env: { t: r.e.t + 48 * H, lines: r.e.lines }, answer: () => (on ? found(2) : fail('offline')) });
  await go(s); assert.strictEqual(see(s, id).state, 'wait', 'つながる前にやめた');
  on = true; await go(s, 16 * MIN); assert.strictEqual(see(s, id).state, 'done');
  const u = await rig({ answer: () => fail('limit') }); const b = await meeting(u);
  u.e.t += 48 * H; await go(u); assert.deepStrictEqual([u.asked.length, see(u, b).state], [1, 'unread']);
});

test('HC-T6b: 使ってよい AI でなくなったら頼まず、勝手に替えない。24 時間でやめ、音声は残る', async () => {
  const r = await rig(); const id = await meeting(r); r.e.ai = 'codex';
  await go(r); assert.deepStrictEqual([r.asked.length, see(r, id).state], [0, 'wait']);
  await go(r, 25 * H); assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).why, r.store.numbers(id).length], [0, 'unread', 'ai', 60]);
});

test('HC-T6b: 文字にならない区間があれば 20 時間待ち、ある文字だけで判定する。一部だけなので全部残る', async () => {
  const r = await rig({ answer: () => found(2) }); const id = await meeting(r);
  r.e.pending = { auto: 2, held: 0 }; r.e.lines[5] = line(5, '', { pending: true });
  await go(r, 19 * H); assert.strictEqual(r.asked.length, 0);
  await go(r, 61 * MIN);
  assert.deepStrictEqual([see(r, id).state, see(r, id).partial, see(r, id).rest, see(r, id).marks.length, r.store.numbers(id).length], ['done', true, true, 1, 60]);
});

test('HC-T6b: 自動でやり直さない区間だけが残った時は、待たずに判定し、一部だけと付ける', async () => {
  const r = await rig(); const id = await meeting(r); r.e.pending = { auto: 0, held: 1 }; r.e.lines[5] = line(5, '文字にできませんでした', { failed: true });
  await go(r); assert.deepStrictEqual([r.asked.length, see(r, id).partial, r.store.numbers(id).length], [1, true, 60]);
  assert.ok(!r.asked[0].input.includes('文字にできませんでした'));
});

test('HC-T6b: 全部の区間が文字にならなかった会議を「候補なし」にしない。音声も残る', async () => {
  for (const lines of [range(0, 59).map((m) => line(m, '', { failed: true })), []]) {
    const r = await rig(); const id = await meeting(r); r.e.lines = lines; r.e.pending = { auto: 0, held: lines.length };
    await go(r);
    assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).why, r.store.numbers(id).length], [0, 'unread', 'no-text', 60]);
  }
});

test('HC-T6b: 答えの形が違えば3回まで頼み、だめならやめる。一部だけだめなら、読めた候補を出して全部残す', async () => {
  const r = await rig({ answer: () => ({ ok: true, text: 'わかりません' }) }); const id = await meeting(r);
  for (let i = 0; i < 6; i++) await go(r, 16 * MIN);
  assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).why, r.store.numbers(id).length], [3, 'unread', 'failed', 60]);

  const s = await rig({ answer: (q) => { const n = Number(q.input.split('\t')[0]); return n === 1 ? found(1) : fail('bad-reply'); } }); const b = await meeting(s);
  s.e.lines = range(0, 59).map((m) => line(m, 'あ'.repeat(1500)));
  for (let i = 0; i < 6; i++) await go(s, 16 * MIN);
  assert.deepStrictEqual([see(s, b).state, see(s, b).partial, see(s, b).marks.length, s.store.numbers(b).length], ['done', true, 1, 60]);
  assert.strictEqual(s.asked.filter((q) => q.input.startsWith('1\t')).length, 1, '読めた所をもう一度頼んだ');
});

test('HC-T6b: 1回分が長すぎたら、半分に分けて頼み直す。それでもだめならやめる', async () => {
  const r = await rig({ answer: (q) => (q.input.split('\n').length > 50 ? fail('too-large') : found(Number(q.input.split('\t')[0]))) }); const id = await meeting(r);
  await go(r);
  assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).partial, see(r, id).marks.length], [3, 'done', false, 2]);
  const s = await rig({ answer: () => fail('too-long') }); const b = await meeting(s); await go(s);
  assert.deepStrictEqual([s.asked.length, see(s, b).state, s.store.numbers(b).length], [3, 'unread', 60]);
});

test('HC-T6b: 候補が 40 件を超えたら頭の 40 件を出し、全部残す', async () => {
  const r = await rig({ answer: () => found(...range(1, 45)) }); const id = await meeting(r); await go(r);
  assert.deepStrictEqual([see(r, id).marks.length, see(r, id).more, see(r, id).rest, r.store.numbers(id).length], [40, true, true, 60]);
});

// ---- タスク 6c: 条件の変化とやり直し

test('HC-T6c: ［もう一度調べる］で、前の候補は消えず、消した候補は戻らない。全部読めたら前後 5 分に縮む', async () => {
  const say = [found(2, 10), found(10, 30)]; const r = await rig({ answer: () => say.shift() }); const id = await meeting(r);
  r.e.lines[59] = line(59, '', { failed: true }); await go(r);
  assert.strictEqual(see(r, id).rest, true);
  const nine = see(r, id).marks.find((m) => m.atMs === 9 * MIN); assert.strictEqual(await r.flow.drop(id, nine.id), true);
  assert.strictEqual(r.store.numbers(id).length, 60, '一部だけの会議で候補を消しても、録音の全部はまだ残る');
  r.e.lines[59] = line(59); assert.deepStrictEqual(await r.flow.retry(id), { ok: true });
  assert.strictEqual(r.asked.length, 2);
  assert.deepStrictEqual(see(r, id).marks.map((m) => m.atMs), [MIN, 29 * MIN]);
  assert.deepStrictEqual([see(r, id).rest, r.store.numbers(id)], [false, [...range(1, 6), ...range(25, 34)]]);
});

test('HC-T6c: ［もう一度調べる］がだめでも、前の候補も音声も残る。24 時間過ぎた会議でも頼む', async () => {
  const say = [found(2)]; const r = await rig({ answer: () => say.shift() || fail('limit') }); const id = await meeting(r); r.e.lines[59] = line(59, '', { failed: true });
  await go(r); r.e.t += 90 * 24 * H;
  await r.flow.retry(id); assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).marks.length], [2, 'wait', 1]);
  await go(r, 25 * H);
  assert.deepStrictEqual([see(r, id).state, see(r, id).marks.length, r.store.numbers(id).length], ['unread', 1, 60]);
});

test('HC-T6c: オフラインモードにした会議・使えない AI・読み終えた会議は、［もう一度調べる］を断る', async () => {
  const r = await rig(); const a = r.flow.start({ pageId: 'a' }); feed(r.flow, a, 0, 5); r.flow.setMode(a, { to: 'rolling', why: 'local', atMs: 5 * MIN }); await r.flow.end(a, { endMs: 5 * MIN });
  await go(r); assert.deepStrictEqual([see(r, a).canRetry, await r.flow.retry(a), r.asked.length], [false, { ok: false, code: 'no' }, 0]);
  const b = await meeting(r); await go(r); assert.strictEqual((await r.flow.retry(b)).ok, false);
  assert.deepStrictEqual(await r.flow.retry('nope'), { ok: false, code: 'no' });
});

test('HC-T6c: 機能をオフにしたら判定待ちをやめ、音声は残す。契約が切れても、終わった会議の判定は最後までする', async () => {
  const r = await rig(); const id = await meeting(r); r.e.on = false; await go(r);
  assert.deepStrictEqual([r.asked.length, see(r, id).state, see(r, id).why, r.store.numbers(id).length], [0, 'unread', 'off', 60]);
  const s = await rig(); const b = await meeting(s); s.e.allowed = false; await go(s);
  assert.strictEqual(see(s, b).state, 'done');
});

test('HC-T6c: 議事録がゴミ箱なら続ける。完全に消えたら判定をやめて残す。分からない時は待つ', async () => {
  for (const [page, want, asked] of [['trash', 'done', 1], ['purged', 'unread', 0], ['gone', 'wait', 0]]) {
    const r = await rig(); const id = await meeting(r); r.e.page = page; await go(r);
    assert.deepStrictEqual([see(r, id).state, r.asked.length], [want, asked], page);
    if (page === 'purged') assert.deepStrictEqual([see(r, id).why, r.store.numbers(id).length], ['purged', 60]);
  }
});

test('HC-T6c: 終わった会議を捨てる・全部の録音から縮める・［ここを残す］・見た印', async () => {
  const r = await rig({ answer: () => fail('too-long') }); const id = await meeting(r); await go(r);
  assert.deepStrictEqual(await r.flow.mark(id, 40 * MIN), { ok: true });
  assert.strictEqual(see(r, id).marks[0].lines.length, 11);
  assert.strictEqual(await r.flow.shrink(id), true);
  assert.deepStrictEqual([r.store.numbers(id), see(r, id).rest, see(r, id).canRetry], [range(36, 45), false, true]);
  assert.strictEqual(await r.flow.discard(id), true); assert.deepStrictEqual([r.store.list(), see(r, id)], [[], undefined]);
  const s = await rig({ answer: () => found(5) }); const b = await meeting(s); await go(s);
  assert.strictEqual(see(s, b).marks[0].seen, false); s.flow.seen(b);
  const t = await rig({ root: s.root }); await go(t); assert.strictEqual(see(t, b).marks[0].seen, true);
});

test('HC-T6c: 候補を消すと、その前後の音声も消える（ほかの候補と重なる所は残る）', async () => {
  const r = await rig({ answer: () => found(10, 14, 40) }); const id = await meeting(r); await go(r);
  const [a, , c] = see(r, id).marks;
  await r.flow.drop(id, c.id); assert.deepStrictEqual(r.store.numbers(id), range(5, 18));
  await r.flow.drop(id, a.id); assert.deepStrictEqual(r.store.numbers(id), range(9, 18));
  assert.strictEqual(await r.flow.drop(id, 'nope'), false);
});

test('HC-T6c: 判定の間に会議を捨てたら、答えが来ても何も書き戻さない', async () => {
  let done; const r = await rig({ answer: () => new Promise((ok) => { done = () => ok(found(3)); }) }); const id = await meeting(r);
  const p = go(r); await new Promise((ok) => { setTimeout(ok, 30); });
  await r.flow.discard(id); done(); await p;
  assert.deepStrictEqual([r.store.list(), r.flow.results(), r.told], [[], [], []]);
});

test('HC-T6c: 消すと決めた会議を消せなければ、起動し直した後でも消し切る。それまで一覧に出さない', async () => {
  const f = [{ op: 'rename', match: /\.gone$/, code: 'EPERM', times: Infinity }]; const r = await rig({ fsx: faultyFs(f) }); const id = await meeting(r);
  assert.strictEqual(await r.flow.discard(id), false); assert.deepStrictEqual(r.flow.results(), []);
  const s = await rig({ root: r.root }); await s.flow.sweep();
  assert.deepStrictEqual([s.store.list(), s.asked.length], [[], 0]);
});

test('HC-T6a: 片付けは、録音中・つながらない時・オフの時・契約が切れた後も動く。見回りは重ねない', async () => {
  for (const env of [{ recording: true }, { offline: true }, { on: false }, { allowed: false }]) {
    const r = await rig(); const id = r.flow.start({ pageId: 'p', localOnly: true }); feed(r.flow, id, 0, 10); await r.flow.flush(id); await r.flow.mark(id, 0);
    const s = await rig({ root: r.root, env }); await Promise.all([s.flow.sweep(), s.flow.sweep()]);
    assert.deepStrictEqual(s.store.numbers(id), [], JSON.stringify(env));
  }
});

test('破棄した議事録の会議は forget で消え、手で残した所だけを残した会議とほかの会議は残る', async () => {
  const r = await rig();
  const [a, b, c] = ['p1', 'p1', 'p2'].map((pageId) => r.flow.start({ pageId, startedAt: r.e.t }));
  for (const id of [a, b, c]) { feed(r.flow, id, 0, 20); await r.flow.flush(id); }
  await r.flow.mark(b, 10 * MIN);
  const p = r.flow.discard(b, true, [{ id: 's11', atMs: 10 * MIN, durationMs: MIN, text: '残した所の文' }]);
  assert.strictEqual(r.store.readMeta(b).meta.why, 'only');    // 裏の仕事を待たずに書いてある
  await p; await r.flow.end(b, { endMs: 20 * MIN });
  assert.strictEqual(await r.flow.forget('p1'), true);
  assert.deepStrictEqual(r.store.list(), [b, c].sort());
  assert.deepStrictEqual(r.flow.results().map((x) => [x.id, x.state, x.marks[0].lines.map((l) => l.text)]), [[b, 'done', ['残した所の文']]]);
});

test('破棄の途中で落ちた会議は、次の起動の forget で消える。消せなければ偽を返す', async () => {
  const r = await rig();
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  feed(r.flow, id, 0, 5); await r.flow.flush(id);
  const next = await rig({ root: r.root, safe: r.safe });
  const real = next.store.drop; let fail = true;
  next.store.drop = (x) => (fail ? false : real(x));
  assert.strictEqual(await next.flow.forget('p1'), false); assert.deepStrictEqual(next.store.list(), [id]);
  fail = false;
  assert.strictEqual(await next.flow.forget('p1'), true); assert.deepStrictEqual(next.store.list(), []);
});

test('開けない会議がある間は、forget は「消し終えた」と言わない', async () => {
  const r = await rig();
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  feed(r.flow, id, 0, 2); await r.flow.flush(id);
  const next = await rig({ root: r.root, safe: r.safe, ready: false }); next.safe.down = true;
  assert.strictEqual(await next.flow.forget('p1'), false); assert.deepStrictEqual(next.store.list(), [id]);
});

test('捨てている途中の forget は、済むのを待ってから答える', async () => {
  const r = await rig();
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  feed(r.flow, id, 0, 3);
  r.store.drop = () => false;
  r.flow.discard(id);
  assert.strictEqual(await r.flow.forget('p1'), false);
});

test('発言の無い下書きの会議: 音声があれば forget でも消えず、音声の無い会議は消える', async () => {
  const r = await rig();
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t }); feed(r.flow, id, 0, 5); await r.flow.mark(id, MIN);
  const none = r.flow.start({ pageId: 'p2', startedAt: r.e.t }); await r.flow.flush(none);
  const next = await rig({ root: r.root, safe: r.safe, env: { page: 'purged' } });
  await next.flow.orphan('p1'); await next.flow.orphan('p2');
  assert.deepStrictEqual([await next.flow.forget('p1'), await next.flow.forget('p2')], [true, true]);
  await next.flow.sweep();
  assert.deepStrictEqual(next.store.list(), [id]);
  assert.deepStrictEqual([see(next, id).state, see(next, id).why, see(next, id).marks.length, next.store.numbers(id).length], ['unread', 'purged', 1, 5]);
});

const LONG = ['あ', 'い', 'う'].map((c, i) => ({ id: `s${i + 1}`, atMs: i * MIN, durationMs: MIN, src: 'mic', text: c.repeat(40000) }));
test('分けて頼む途中で機能をオフにした・AI を替えたら、残りは送らない', async () => {
  for (const change of [{ on: false }, { ai: 'codex' }]) {
    const r = await rig({ env: { lines: LONG }, answer: () => { Object.assign(r.e, change); return { ok: true, text: '{"items":[]}' }; } });
    const id = r.flow.start({ pageId: 'p', startedAt: T0 }); feed(r.flow, id, 0, 3); await r.flow.end(id, { endMs: 3 * MIN });
    await r.flow.sweep(); await r.flow.sweep();
    assert.strictEqual(r.asked.length, 1);
    assert.deepStrictEqual([see(r, id).state, r.store.numbers(id).length], [change.ai ? 'wait' : 'unread', 3]);
  }
});

test('頼み直しの間に議事録を直しても、全部読めれば「一部だけ」にしない', async () => {
  const lines = [1, 2, 3].map((n) => ({ id: `s${n}`, atMs: n * MIN, durationMs: MIN, src: 'mic', text: `発言${n}` }));
  const r = await rig({ env: { lines }, answer: (q, n) => (n === 1 ? { ok: false, code: 'limit' } : { ok: true, text: '{"items":[]}' }) });
  const id = r.flow.start({ pageId: 'p', startedAt: T0 }); feed(r.flow, id, 0, 5); await r.flow.end(id, { endMs: 5 * MIN });
  await r.flow.sweep(); r.e.lines = lines.slice(0, 2); r.e.t += 16 * MIN; await r.flow.sweep();
  assert.deepStrictEqual([see(r, id).state, see(r, id).partial, r.store.numbers(id)], ['done', false, []]);
});

test('鍵が使えない会議を捨てても、一覧に幽霊が残らない', async () => {
  const r = await rig({ ready: false }); r.safe.down = true; r.store.ready = async () => ({ ok: false, code: 'unavailable' });
  const id = r.flow.start({ pageId: 'p', startedAt: T0 }); feed(r.flow, id, 0, 1); await r.flow.flush(id);
  await r.flow.discard(id); await r.flow.end(id, { endMs: MIN });
  assert.deepStrictEqual(r.flow.results(), []);
});

test('開けない会議があっても、捨てた会議の forget は「消し終えた」と言う', async () => {
  const a = await rig(); const old = a.flow.start({ pageId: 'p0', startedAt: T0 }); feed(a.flow, old, 0, 2); await a.flow.flush(old);
  const r = await rig({ root: a.root, safe: fakeSafe({ pc: 'B' }) }); await r.store.newKey(); await r.flow.sweep();
  const id = r.flow.start({ pageId: 'p1', startedAt: T0 }); feed(r.flow, id, 0, 2); await r.flow.flush(id);
  await r.flow.discard(id); await r.flow.end(id, { endMs: 2 * MIN });
  assert.deepStrictEqual([await r.flow.forget('p1'), await r.flow.forget('p9')], [true, false]);
  assert.deepStrictEqual(r.store.list(), [old]);
});

test('候補を消すと音声も消えるか（held）は、候補ごとに決まる。途中でオフラインモードにした会議では、替えた後の所だけが消える', async () => {
  const r = await rig();
  const id = r.flow.start({ pageId: 'p1', startedAt: r.e.t });
  feed(r.flow, id, 0, 15);
  await r.flow.mark(id, 5 * MIN);
  r.flow.setMode(id, { to: 'rolling', why: 'local', atMs: 15 * MIN });
  feed(r.flow, id, 15, 30); await r.flow.mark(id, 30 * MIN); feed(r.flow, id, 30, 45);
  await r.flow.end(id, { endMs: 45 * MIN });
  await r.flow.sweep();
  const [row] = r.flow.results();
  assert.deepStrictEqual(row.marks.map((m) => [m.atMs / MIN, m.held]), [[5, true], [30, false]]);
  const count = () => r.store.numbers(id).length;
  const all = count();
  await r.flow.drop(id, row.marks[0].id);
  assert.strictEqual(count(), all);
  await r.flow.drop(id, row.marks[1].id);
  assert.ok(count() < all);
});
