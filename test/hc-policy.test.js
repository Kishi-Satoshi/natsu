/*
 * hc-policy.test.js — ハラスメントチェックの決まり（src/hc/policy.js）と時刻の計算（src/hc/window.js）
 * 計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 1。アプリからはまだどこからも呼ばない。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/claude-cli');
const P = require('../src/hc/policy');
const W = require('../src/hc/window');

const MIN = 60 * 1000;
const ON = { on: true, allowed: true, localOnly: false, ai: 'claude', lowSpace: false, optOut: false };

test('HC-T1: 残し方。オンで使える会社の、Claude で要約する会議だけが full。ほかの全部の組み合わせを1つずつ見る', () => {
  const bools = [false, true];
  let n = 0;
  for (const on of bools) for (const allowed of bools) for (const localOnly of bools) for (const lowSpace of bools) for (const optOut of bools) {
    for (const ai of ['claude', 'codex', '', undefined]) {
      const want = !on || !allowed || optOut ? 'off' : localOnly || lowSpace || ai !== 'claude' ? 'rolling' : 'full';
      assert.strictEqual(P.modeOf({ on, allowed, localOnly, ai, lowSpace, optOut }), want, JSON.stringify({ on, allowed, localOnly, ai, lowSpace, optOut }));
      n += 1;
    }
  }
  assert.strictEqual(n, 128);
  assert.strictEqual(P.modeOf(), 'off', '何も渡さなければ何も残さない');
  assert.strictEqual(P.modeOf({ ...ON, on: 'yes' }), 'off', 'true でない印でオンにしない');
  assert.deepStrictEqual([...P.JUDGE_AIS], ['claude'], '両社の答えが来るまで Claude だけ');
});

test('HC-T1: 誤りの符号は、claude-cli.js の全部と offline が「待つ・分ける・やめる」のどれかになる', () => {
  const codes = [...K.CODES].filter((c) => c !== 'ok');
  assert.ok(codes.length >= 15, 'claude-cli.js の符号の一覧が外へ出ていない');
  for (const c of [...codes, 'offline']) assert.ok(P.KNOWN_CODES.includes(c), `${c} の扱いを決めていない（policy.js に足す）`);
  const waits = ['offline', 'overloaded', 'limit', 'timeout', 'failed', 'not-logged-in', 'auth-expired', 'not-found', 'cmd-only', 'old-version', 'api-billing', 'account'];
  for (const c of waits) for (const tries of [1, 3, 50]) assert.strictEqual(P.afterFail(c, tries), 'wait', `${c} ${tries}`);
  for (const c of ['too-large', 'too-long']) assert.strictEqual(P.afterFail(c, 1), 'split', c);
  for (const c of ['bad-reply', 'unknown', 'まだ無い符号', undefined]) {
    assert.deepStrictEqual([1, 2, 3, 4].map((t) => P.afterFail(c, t)), ['wait', 'wait', 'stop', 'stop'], String(c));
  }
});

test('HC-T1: 前後 5 分。重なる・触れる候補は1つにまとめ、会議の頭と終わりで切る', () => {
  const m = (min) => ({ atMs: min * MIN });
  assert.deepStrictEqual(W.windowsOf([m(20)], 60 * MIN), [{ from: 15 * MIN, to: 25 * MIN }]);
  assert.deepStrictEqual(W.windowsOf([m(40), m(20), m(28)], 60 * MIN), [{ from: 15 * MIN, to: 33 * MIN }, { from: 35 * MIN, to: 45 * MIN }]);
  assert.deepStrictEqual(W.windowsOf([m(20), m(30)], 60 * MIN), [{ from: 15 * MIN, to: 35 * MIN }], '端が触れる');
  assert.deepStrictEqual(W.windowsOf([m(2), m(58)], 60 * MIN), [{ from: 0, to: 7 * MIN }, { from: 53 * MIN, to: 60 * MIN }]);
  assert.deepStrictEqual(W.windowsOf([m(58)]), [{ from: 53 * MIN, to: 63 * MIN }], '録音中は終わりで切らない');
  assert.deepStrictEqual(W.windowsOf([], 60 * MIN), []);
  assert.deepStrictEqual(W.windowsOf([{ atMs: NaN }, {}, null], 60 * MIN), []);
});

test('HC-T1: 区間が範囲に少しでも重なれば残す。端がちょうど触れるだけなら残さない。時刻の分からない区間は残す', () => {
  const w = [{ from: 15 * MIN, to: 25 * MIN }];
  const s = (atMs, durationMs) => ({ n: 1, atMs, durationMs });
  assert.strictEqual(W.keepSeg(s(14 * MIN, MIN), w), false, '終わりが頭にちょうど触れる');
  assert.strictEqual(W.keepSeg(s(14 * MIN, MIN + 1), w), true);
  assert.strictEqual(W.keepSeg(s(25 * MIN, MIN), w), false, '頭が終わりにちょうど触れる');
  assert.strictEqual(W.keepSeg(s(25 * MIN - 1, MIN), w), true);
  assert.strictEqual(W.keepSeg(s(0, 60 * MIN), w), true, '範囲を丸ごと含む長い区間');
  assert.strictEqual(W.keepSeg(s(NaN, MIN), w), true, '分からない物を消さない');
  assert.strictEqual(W.keepSeg(s(MIN, undefined), w), true, '分からない物を消さない');
  assert.strictEqual(W.keepSeg(s(MIN, MIN), []), false);
});

// 1 分の区間を 0 分から並べる。番号は 1 から
const segs = (count) => Array.from({ length: count }, (_, i) => ({ n: i + 1, atMs: i * MIN, durationMs: MIN }));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test('HC-T1: 直近だけの会議は、直近 5 分を過ぎた区間だけを消し、手で残した所は消さない。終わったら直近 5 分も消す', () => {
  const list = segs(30);
  const base = { segs: list, marks: [], nowMs: 30 * MIN, mode: 'rolling', fullToMs: 0, ended: false, done: false };
  assert.deepStrictEqual(W.dropsOf(base), range(1, 25), '25 分ちょうどに始まる区間から残る');
  const marks = [{ atMs: 10 * MIN }];
  assert.deepStrictEqual(W.dropsOf({ ...base, marks }), [...range(1, 5), ...range(16, 25)]);
  assert.deepStrictEqual(W.dropsOf({ ...base, marks, ended: true }), [...range(1, 5), ...range(16, 30)]);
  assert.deepStrictEqual(W.dropsOf({ ...base, segs: segs(3), nowMs: 3 * MIN }), []);
});

test('HC-T1: 途中で直近だけに替わった会議は、境目（fullTo）より前を消さない。終わっても消さない', () => {
  const base = { segs: segs(30), marks: [], nowMs: 30 * MIN, mode: 'rolling', fullToMs: 12 * MIN, ended: false, done: false };
  assert.deepStrictEqual(W.dropsOf(base), range(13, 25));
  assert.deepStrictEqual(W.dropsOf({ ...base, ended: true }), range(13, 30));
});

test('HC-T1: 全部残す会議は、全部を読めた（done）時だけ範囲の外を消す。読めていない間は、終わっても何も消さない', () => {
  const marks = [{ atMs: 10 * MIN }];
  const base = { segs: segs(30), marks, nowMs: 30 * MIN, mode: 'full', fullToMs: 0, ended: false, done: false };
  assert.deepStrictEqual(W.dropsOf(base), []);
  assert.deepStrictEqual(W.dropsOf({ ...base, ended: true, nowMs: 90 * 24 * 60 * MIN }), [], '時間だけを理由に消さない');
  assert.deepStrictEqual(W.dropsOf({ ...base, ended: true, done: true }), [...range(1, 5), ...range(16, 30)]);
  // 空きが減って途中から直近だけになった会議も、文字で全部を読めたら縮める
  assert.deepStrictEqual(W.dropsOf({ ...base, mode: 'rolling', fullToMs: 20 * MIN, ended: true, done: true }), [...range(1, 5), ...range(16, 30)]);
  assert.deepStrictEqual(W.dropsOf({ ...base, mode: 'なにか', ended: true, done: false }), [], '知らない残し方で消さない');
});

test('HC-T1: 候補の時刻・境目が読めない時は、1つも消さない。会議の終わりの時刻がおかしくても、候補の前後は残る', () => {
  const base = { segs: segs(30), marks: [{ atMs: 10 * MIN }], nowMs: 60 * MIN, mode: 'rolling', fullToMs: 0, ended: true, done: false };
  for (const done of [true, false]) {
    for (const marks of [[{ atMs: null }], [{ atMs: 10 * MIN }, { atMs: NaN }], [null], null, undefined]) assert.deepStrictEqual(W.dropsOf({ ...base, done, marks }), [], JSON.stringify(marks));
  }
  for (const fullToMs of [null, undefined, NaN, '3']) assert.deepStrictEqual(W.dropsOf({ ...base, fullToMs }), [], String(fullToMs));
  for (const end of [NaN, null, 14 * MIN]) assert.deepStrictEqual(W.windowsOf([{ atMs: 20 * MIN }], end), [{ from: 15 * MIN, to: 25 * MIN }], String(end));
});

test('HC-T5: 境目は時刻で見る。替える前に始まった区間は、番号が後でも（もう片方の流れから後で届いても）消さない', () => {
  const list = [{ n: 1, atMs: 0, durationMs: MIN }, { n: 2, atMs: 11 * MIN, durationMs: MIN }, { n: 3, atMs: 9 * MIN, durationMs: 2 * MIN }];
  assert.deepStrictEqual(W.dropsOf({ segs: list, marks: [], nowMs: 60 * MIN, mode: 'rolling', fullToMs: 10 * MIN, ended: true }), [2]);
});
