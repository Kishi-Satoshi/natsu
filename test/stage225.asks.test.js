/*
 * stage225.asks.test.js — 商談で「聞くこと」の項目の届け方（中継の秘密 → /v1/me → アプリの置き場。計画 docs/plans/2026-12-25-type-asks.md の決めたこと 16・17）
 * 項目はどれも作り話。本物の項目の字は、このリポジトリに書かない。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('./helpers/relay-run');
const { startFakeAccess } = require('./helpers/fake-access');
const { checkAsks, makeAsks } = require('../src/asks');
const { makeHcGate, DAY } = require('../src/hc/gate');

const T = { timeout: 5000 };
const T0 = Date.parse('2026-12-25T00:00:00Z');
const sec = (ms) => Math.floor(ms / 1000);
const ITEMS = { v: 1, groups: [{ name: '果物', items: [{ name: 'りんごの数', ex: '「りんごは いくつ ありますか」' }, { name: 'みかんの色', ex: '' }] }, { name: '天気', items: [{ name: '傘の有無', ex: '「傘は <b>お持ち</b>ですか」' }] }] };
const one = (name = 'あ', ex) => ({ v: 1, groups: [{ name: '組', items: [ex === undefined ? { name } : { name, ex }] }] });
const many = (g, i) => ({ v: 1, groups: Array.from({ length: g }, (_, a) => ({ name: `組${a}`, items: Array.from({ length: i }, (_x, b) => ({ name: `項目${a}-${b}` })) })) });
const BAD = {
  根が配列: [], 版が違う: { ...ITEMS, v: 2 }, 組が無い: { v: 1, groups: [] }, 組が物でない: { v: 1, groups: ['x'] }, 組の名前が空: { v: 1, groups: [{ name: ' ', items: [{ name: 'あ' }] }] },
  項目が空の組: { v: 1, groups: [{ name: '組', items: [] }] }, 名前が数: one(5), 名前が空: one(''), 名前に改行: one('あ\nい'), 名前が41字: one('あ'.repeat(41)), 例が201字: one('あ', 'い'.repeat(201)),
  例が物: one('あ', {}), 例がnull: one('あ', null), 組が11: many(11, 1), 項目が41: many(1, 41), 同じ名前: { v: 1, groups: [{ name: 'a', items: [{ name: 'x' }] }, { name: 'b', items: [{ name: 'x ' }] }] },
};
const GOOD = { 見本: ITEMS, 例なし: one(), 上限ちょうど: many(10, 4), 長さちょうど: one('𠮷'.repeat(40), 'い'.repeat(200)), 知らない欄: { ...one(), memo: 'x' } };

test('照らし: 正しい形だけを整えて通し、知らない欄は落とす。中継とアプリは同じ答え', T, async () => {
  const relay = await R.load('asks.mjs');
  for (const [k, v] of Object.entries(GOOD)) {
    const got = checkAsks(v);
    assert.ok(got, k);
    assert.deepStrictEqual(Object.keys(got), ['v', 'groups'], k);
    assert.deepStrictEqual(relay.checkAsks(v), got, k);
    assert.deepStrictEqual(relay.readAsks(` ${JSON.stringify(v)}\n`), got, k);
  }
  assert.deepStrictEqual(checkAsks(ITEMS), ITEMS);
  for (const [k, v] of Object.entries({ ...BAD, 無い: undefined, 空: null })) assert.deepStrictEqual([checkAsks(v), relay.checkAsks(v)], [null, null], k);
  for (const v of [undefined, '', '  ', 5]) assert.strictEqual(relay.readAsks(v), null, String(v));
  for (const v of ['{', '[]', JSON.stringify(BAD['項目が41'])]) assert.strictEqual(relay.readAsks(v), undefined, v.slice(0, 9));
});

test('中継: /v1/me は、ログインした人にだけ項目を返す。無ければ null・壊れていれば欄ごと無い。/health は真偽だけ。記録に項目の字も秘密も出ない', { timeout: 20000 }, async () => {
  const fa = await startFakeAccess();
  try {
    for (const [secret, want] of [[JSON.stringify(ITEMS), ITEMS], [undefined, null], ['', null], ['{"v":1', 'none'], [JSON.stringify(BAD['組が11']), 'none']]) {
      await R.withRelay({ access: fa, env: { SALES_ASKS: secret } }, async ({ call, clock, logs, env }) => {
        const jwt = await fa.sign({ email: R.mail('a'), exp: sec(clock.now()) + 1800 });
        const res = await call('GET', '/v1/me', { jwt });
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.strictEqual('asks' in body, want !== 'none', String(secret));
        if (want !== 'none') assert.deepStrictEqual(body.asks, want);
        assert.ok(!JSON.stringify(body).includes(env.OPENAI_API_KEY));
        const h = await call('GET', '/health', { jwt });
        const text = await h.text();
        assert.strictEqual(JSON.parse(text).ready.asks, want === ITEMS);
        assert.ok(!text.includes('りんご'));
        const no = await call('GET', '/v1/me');
        assert.deepStrictEqual([no.status, await no.text()], [401, '{"error":"login"}']);
        const svc = await call('GET', '/v1/me', { jwt: await fa.service({ exp: sec(clock.now()) + 1800 }) });
        assert.strictEqual(svc.status, 403);
        assert.ok(!(await svc.text()).includes('りんご'));
        assert.ok(!/りんご|果物|asks/.test(logs.join('\n')), logs.join('\n'));
      });
    }
  } finally { await fa.close(); }
});

function rig(o = {}) {
  const e = { t: T0, file: null, fail: '', changed: 0, log: [], login: 'A', answer: { ok: true, exp: sec(T0 + 30 * DAY), asks: ITEMS }, hold: null, until: 0, ...o };
  const boom = () => { throw Object.assign(new Error('中身 りんご'), { code: 'EBUSY' }); };
  e.boot = () => {
    e.a = makeAsks({ now: () => e.t, changed: () => { e.changed += 1; }, log: (s) => e.log.push(s),
      store: { read: () => (e.fail === 'read' ? boom() : e.file && JSON.parse(e.file)), write: (v) => (e.fail === 'write' ? boom() : (e.file = JSON.stringify(v))), remove: () => (e.fail === 'remove' ? boom() : (e.file = null)) } });
    e.g = makeHcGate({ get: () => e.until, set: (v) => { e.until = v; return true; }, login: () => e.login, now: () => e.t, changed: () => {}, rider: e.a, ask: async () => { if (e.hold) await e.hold; return e.answer; } });
  };
  e.boot();
  e.next = async (answer) => { e.t += DAY; e.answer = answer; await e.g.tick(); };
  return e;
}

test('受け: 答えの項目をしまい、起動し直しても出す。期限（ログインの期限の 7 日後）を過ぎたら出さず、ファイルも消す', T, async () => {
  const e = rig();
  assert.strictEqual(e.a.get(), null);
  await e.g.tick();
  assert.deepStrictEqual([e.a.get(), e.changed], [ITEMS, 1]);
  e.login = ''; e.t = T0 + 37 * DAY - 1; e.boot();
  assert.deepStrictEqual(e.a.get(), ITEMS, 'つながらない間も、期限の内は出す');
  e.t += 1;
  assert.deepStrictEqual([e.a.get(), e.file], [null, null]);
});

test('受け: つながらない・ログイン切れ・asks の無い答え・形の違う答えでは替えない。null の答え・止めたメール・ログアウトで消す', T, async () => {
  const e = rig();
  await e.g.tick();
  const exp = sec(T0 + 30 * DAY);
  for (const a of [{ ok: false, code: 'net' }, { ok: false, code: 'login' }, { ok: false, code: 'server' }, { ok: true, exp }, { ok: true, exp, asks: BAD['組が11'] }]) { await e.next(a); assert.deepStrictEqual(e.a.get(), ITEMS, JSON.stringify(a).slice(0, 40)); }
  assert.strictEqual(e.changed, 1, '替わっていないのに知らせた');
  for (const off of [() => e.next({ ok: true, exp, asks: null }), () => e.next({ ok: false, code: 'denied' }), () => e.g.clear()]) {
    await e.next({ ok: true, exp, asks: ITEMS });
    assert.deepStrictEqual(e.a.get(), ITEMS);
    await off();
    assert.deepStrictEqual([e.a.get(), e.file], [null, null]);
  }
});

test('受け: ハラスメントチェックを中継が止めていても、ログアウトで項目は消す。止めたままは変わらない', T, async () => {
  const e = rig();
  e.answer = { ...e.answer, hc: false };
  await e.g.tick();
  assert.deepStrictEqual([e.g.stopped(), e.a.get()], [true, ITEMS]);
  e.g.clear();
  assert.deepStrictEqual([e.g.stopped(), e.a.get(), e.file], [true, null, null]);
});

test('受け: 答えを待つ間にログアウトしたら、その項目はしまわない', T, async () => {
  const e = rig();
  let go; e.hold = new Promise((ok) => { go = ok; });
  const p = e.g.tick();
  e.login = ''; e.g.clear(); go(); await p;
  assert.deepStrictEqual([e.a.get(), e.file], [null, null]);
});

test('受け: 壊れたファイルは無いのと同じ。しまえない・消せないでも投げず、消せなかったものは次に消す。記録は符号だけ', T, async () => {
  for (const file of ['5', '{"until":1}', JSON.stringify({ until: T0 + DAY, asks: BAD['同じ名前'] }), JSON.stringify({ until: T0 + 900 * DAY, asks: ITEMS })]) assert.strictEqual(rig({ file }).a.get(), null, file.slice(0, 20));
  const e = rig({ fail: 'write' });
  await e.g.tick();
  assert.deepStrictEqual([e.a.get(), e.file], [ITEMS, null]);
  e.fail = ''; await e.next({ ...e.answer });
  e.fail = 'remove'; e.g.clear();
  assert.strictEqual(e.a.get(), null);
  assert.ok(e.file);
  e.fail = ''; assert.strictEqual(e.a.get(), null);
  assert.strictEqual(e.file, null);
  const r = rig({ file: JSON.stringify({ until: T0 + DAY, asks: ITEMS }), fail: 'read' });
  assert.deepStrictEqual([r.a.get(), r.a.get(), r.log], [null, null, ['聞くこと: 読めません（EBUSY）']]);
  r.fail = ''; assert.deepStrictEqual(r.a.get(), ITEMS, '掴まれていただけなら、次に読めれば出す');
  assert.deepStrictEqual(e.log, ['聞くこと: しまえません（EBUSY）', '聞くこと: 消せません（EBUSY）']);
});
