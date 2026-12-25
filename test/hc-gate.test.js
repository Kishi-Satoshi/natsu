/*
 * hc-gate.test.js — 配った版で使ってよいか（src/hc/gate.js。計画 docs/plans/2026-12-25-hc-inhouse.md）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makeHcGate, STOPPED, DAY } = require('../src/hc/gate');

const T0 = Date.parse('2026-12-25T00:00:00Z');
const sec = (ms) => Math.floor(ms / 1000);
function rig(o = {}) {
  const e = { t: T0, v: 0, saved: 0, write: true, login: 'A', answer: { ok: true, exp: sec(T0 + 30 * DAY), hc: true }, asks: 0, changed: 0, hold: null, ...o };
  const g = makeHcGate({ get: () => e.v, set: (v) => { e.v = v; if (e.write) e.saved = v; return e.write; }, login: () => e.login, now: () => e.t, changed: () => { e.changed += 1; },
    ask: async () => { e.asks += 1; if (e.hold) await e.hold; return e.answer; } });
  return { e, g };
}

test('入の答えで、ログインの期限の 7 日後まで使える。通信なしで答えが決まり、期限が過ぎたら使えない', async () => {
  const { e, g } = rig();
  assert.strictEqual(g.open(), false);
  await g.tick();
  assert.strictEqual(e.v, T0 + 37 * DAY);
  assert.deepStrictEqual([g.open(), g.stopped(), e.changed], [true, false, 1]);
  Object.assign(e, { login: '', t: T0 + 36.9 * DAY });         // ログインが切れただけ
  await g.tick();
  assert.deepStrictEqual([g.open(), e.asks], [true, 1]);
  e.t = T0 + 37 * DAY;
  assert.strictEqual(g.open(), false);
});

test('切の答えで止まり、入で戻る。前の中継（hc が無い）・つながらない・ログイン切れでは替えない。止めたメールは 0', async () => {
  const { e, g } = rig();
  await g.tick();
  const was = e.v;
  const next = async (answer) => { e.t += DAY; e.answer = answer; await g.tick(); };
  for (const a of [{ ok: true, exp: sec(T0 + 30 * DAY) }, { ok: true, exp: 1, hc: 'true' }, { ok: false, code: 'net' }, { ok: false, code: 'login' }, { ok: false, code: 'server' }]) { await next(a); assert.strictEqual(e.v, was, JSON.stringify(a)); }
  await next({ ok: true, exp: sec(T0 + 30 * DAY), hc: false });
  assert.deepStrictEqual([e.v, g.open(), g.stopped()], [STOPPED, false, true]);
  await next({ ok: true, exp: sec(T0 + 30 * DAY), hc: true });
  assert.deepStrictEqual([g.open(), g.stopped()], [true, false]);
  await next({ ok: false, code: 'denied' });
  assert.deepStrictEqual([e.v, g.open(), g.stopped()], [0, false, false]);
});

test('聞くのは 1 日に1回。聞けなければ 1 時間後。時計が大きく戻っても聞く。ログインが無ければ聞かない', async () => {
  const { e, g } = rig();
  await g.tick(); e.t += DAY - 1; await g.tick();
  assert.strictEqual(e.asks, 1);
  e.t += 1; e.answer = { ok: false, code: 'net' }; await g.tick(); await g.tick();
  assert.strictEqual(e.asks, 2);
  e.t += DAY / 24; await g.tick();
  assert.strictEqual(e.asks, 3);
  e.t -= 100 * DAY; await g.tick();
  assert.strictEqual(e.asks, 4);
  assert.strictEqual(g.open(), false, '時計が戻ると、先すぎる値は使わない');
  e.login = ''; e.t += 200 * DAY; await g.tick();
  assert.strictEqual(e.asks, 4);
});

test('答えを待つ間のログアウト・入り直しでは、古い答えを書かない', async () => {
  for (const later of ['', 'B']) {
    const { e, g } = rig();
    let go; e.hold = new Promise((ok) => { go = ok; });
    const p = g.tick();
    await g.tick();                                             // 重ねて聞かない
    assert.strictEqual(e.asks, 1);
    e.login = later; g.clear(); go(); await p;
    assert.strictEqual(e.v, 0, later);
  }
});

test('設定に書けない時も、止める方は今すぐ効き、次の見回りで書き直す。変わった時だけ合図する', async () => {
  const { e, g } = rig();
  await g.tick();
  e.write = false; g.clear();
  assert.deepStrictEqual([g.open(), e.saved > 0], [false, true]);
  e.write = true; await g.tick();
  assert.strictEqual(e.saved, 0);
  assert.strictEqual(e.changed, 2);
});

test('答えの期限が先すぎる・過ぎている時も、31 日と 7 日までに収める', () => {
  const { e, g } = rig();
  g.heard({ hc: true, exp: sec(T0 + 400 * DAY) });
  assert.strictEqual(e.v, T0 + 38 * DAY);
  assert.strictEqual(g.open(), true);
  g.heard({ hc: true, exp: 5 });
  assert.strictEqual(e.v, T0 + 7 * DAY);
  for (const v of [T0 + 39 * DAY, NaN, null, 'x', -5]) { e.v = v; assert.strictEqual(g.open(), false, String(v)); }
});

test('中継が止めた後は、ログアウトしても止めたまま（待っている会議を AI へ送らない）。入の答えで戻る', async () => {
  const { e, g } = rig({ answer: { ok: true, exp: sec(T0 + 30 * DAY), hc: false } });
  await g.tick();
  g.clear();
  assert.deepStrictEqual([e.v, g.stopped(), g.open()], [STOPPED, true, false]);
  g.heard({ ok: true, exp: sec(T0 + 30 * DAY), hc: true });
  assert.deepStrictEqual([g.stopped(), g.open()], [false, true]);
});

test('設定を書けない間にログアウトし、前の設定が読み直されても、使えないに戻す', async () => {
  const { e, g } = rig();
  await g.tick();
  const was = e.v;
  Object.assign(e, { write: false, login: '' });
  g.clear();
  Object.assign(e, { v: was, write: true });                   // 読めなかった設定が読め、前の値に戻った
  await g.tick();
  assert.deepStrictEqual([e.v, e.saved, g.open()], [0, 0, false]);
});
