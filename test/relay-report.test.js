/* relay-report.test.js — 0.22.3 Task BR-1（計画 docs/plans/2026-12-14-private-report.md の R2・R3・R6・R9・K4〜K13・K17・RR-1〜RR-18）:
   バグの報告の口 POST /v1/report（1 つ目の部分で issue を作る）と POST /v1/report/part（2 つ目からの部分をコメントにする）。
   node --test で Worker を起こさずに呼ぶ（台は relay-tidy.test.js と同じ: 偽の Access が署名した JWT・偽の D1・試しの時計）。
   偽の GitHub と偽の Slack は test/helpers/relay-local.js の startFakeReport（127.0.0.1）。報告の字はどれも架空の字 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const R = require('./helpers/relay-run');
const { startFakeAccess } = require('./helpers/fake-access');
const { startFakeReport, startRelayLocal } = require('./helpers/relay-local');

const T0 = Date.UTC(2026, 11, 14, 1, 31, 5);   // 日本の 2026-12-14 10:31:05（日付の替わりまで 13 時間 28 分 55 秒）
const TO_DAY_END = 13 * 3600 + 28 * 60 + 55;
const REPO = 'report-owner/report-box';
const MARK = '診断の字の印-7f3a';
const LOG_KEYS = new Set(['ev', 'st', 'r', 'ms', 'n', 'scope']);
const KEY_SHAPE = /^a:r:(?:id:[0-9a-f]{32}:[0-9a-f]{16}|p:[0-9a-f]{32}:[2-8]|u:[0-9a-f]{32}|all|fail|fail:[a-z0-9-]+|exp)$/;
const enc = new TextEncoder();
const bytes = (s) => enc.encode(s).byteLength;
const hex32 = () => crypto.randomBytes(16).toString('hex');
const rowsOf = async (db, sql, ...v) => (await db.prepare(sql).bind(...v).all()).results;
const nOf = async (db, key) => Number((await rowsOf(db, 'SELECT n FROM counters WHERE key = ?1', key))[0]?.n || 0);
const hashOf = async (email) => (await R.load('http.mjs')).sha256hex(email);

// 1 つ目の要求の本文（R2）と、2 つ目からの本文
const first = (over = {}) => ({ v: 1, id: hex32(), ver: '0.22.3', build: 'abc1234', reason: 'engine-crash', lines: 812, other: 3401, n: 1, part: `== NaTsu の診断 ==\n${MARK}\n記録の行\n`, ...over });
const next = (b, issue, k, over = {}) => ({ v: 1, id: b.id, issue, k, n: b.n, part: `== 記録（${k}/${b.n}。新しい方から）==\n${MARK} ${k}\n`, ...over });

const REPORT_ENV = (fr) => ({ REPORT_GH_TOKEN: fr.token, REPORT_REPO: fr.repo, REPORT_SLACK_URL: fr.slackUrl, REPORT_GH_BASE: fr.ghBase, REPORT_SLACK_BASE: fr.slackBase });

// 場面: 偽の GitHub・Slack・Access を立て、中継を呼ぶ。ctx.waitUntil は場面が集める（settle で待つ）。
// 終わりに、記録の欄・記録と答えの見出しと D1 に、メール・鍵・Webhook の URL・題・本文の字が無いことを見る（RR-12）
async function scene({ env = {}, start = T0, report = {} } = {}, fn) {
  const fr = await startFakeReport({ repo: REPO, ...report });
  const fa = await startFakeAccess();
  try {
    await R.withRelay({ access: fa, env: { ...REPORT_ENV(fr), ...env }, start }, async (ctx) => {
      const secrets = new Set([fr.token, fr.slackUrl, fr.slackUrl.split('/').pop(), fa.teamDomain, fa.aud, MARK, 'バグの報告', 'NaTsu 0.22.3']);
      const heads = [];
      const waits = [];
      const calls = { report: 0, part: 0 };
      const settle = async () => { while (waits.length) await Promise.allSettled(waits.splice(0)); };
      const api = {
        waits,
        settle,
        async login(local = 'report.user') {
          const email = R.mail(local);
          const token = await fa.sign({ email, exp: Math.floor(ctx.clock.now() / 1000) + 30 * 86400 }, { now: ctx.clock.now() });
          secrets.add(token); secrets.add(email);
          const me = await ctx.call('GET', '/v1/me', { jwt: token });
          assert.strictEqual(me.status, 200, 'login の JWT が通らない');
          return { token, email, hash: await hashOf(email) };
        },
        // body が文字なら、そのまま本文に。type は Content-Type（null なら付けない）
        async send(p, token, body, { type = 'application/json', waitUntil } = {}) {
          calls[p === '/v1/report' ? 'report' : 'part'] += 1;
          const h = {};
          if (token !== undefined) h['cf-access-jwt-assertion'] = token;
          if (type !== null) h['content-type'] = type;
          const res = await ctx.call('POST', p, { headers: h, body: typeof body === 'string' ? body : JSON.stringify(body),
            ctx: { waitUntil: waitUntil || ((x) => { waits.push(Promise.resolve(x)); }) } });
          const text = await res.text();
          let j = null;
          try { j = JSON.parse(text); } catch (_) { j = null; }
          assert.ok(j && typeof j === 'object', '答えが JSON でない');
          assert.strictEqual(res.headers.get('content-type'), 'application/json; charset=utf-8');
          assert.strictEqual(res.headers.get('cache-control'), 'no-store');
          for (const [k, v] of res.headers) heads.push(k + ': ' + v);
          heads.push(text);
          return { status: res.status, body: j, headers: res.headers };
        },
        report(token, body, o) { return api.send('/v1/report', token, body, o); },
        part(token, body, o) { return api.send('/v1/report/part', token, body, o); },
        secret(s) { secrets.add(s); },
      };
      await fn({ ...ctx, fr, fa, ...api });
      await settle();
      const parsed = ctx.logs.map((l) => JSON.parse(l));
      for (const p of parsed.filter((x) => /^report/.test(x.ev))) for (const k of Object.keys(p)) assert.ok(LOG_KEYS.has(k), `報告の記録に決まりの外の欄 ${k}`);
      assert.strictEqual(parsed.filter((p) => p.ev === 'report').length, calls.report, '/v1/report の1回に記録が1行でない');
      assert.strictEqual(parsed.filter((p) => p.ev === 'report.part').length, calls.part, '/v1/report/part の1回に記録が1行でない');
      const all = ctx.logs.join('\n') + '\n' + heads.join('\n');
      for (const s of secrets) assert.ok(!all.includes(s), `記録か答えに ${s.slice(0, 8)}…`);
      const rows = [];
      for (const t of ['meta', 'counters']) for (const row of await rowsOf(ctx.db, `SELECT * FROM ${t}`)) rows.push(JSON.stringify(row));
      for (const s of secrets) assert.ok(!rows.join('\n').includes(s), `D1 に ${s.slice(0, 8)}…`);
      for (const { key } of await rowsOf(ctx.db, "SELECT key FROM counters WHERE key LIKE 'a:r:%'")) assert.match(key, KEY_SHAPE, '報告の数えの鍵の形');
    });
  } finally {
    await fr.close();
    await fa.close();
  }
}

const posts = (fr) => fr.gh.filter((q) => q.method === 'POST');

// ---------------------------------------------------------------- RR-1 秘密と ready
test('RR-1: REPORT_GH_TOKEN・REPORT_REPO・REPORT_SLACK_URL がそろい形が合うときだけ ready.report。REPORT_REPO は持ち主/名前の形で .git で終わらない・REPORT_SLACK_URL は https://hooks.slack.com/services/ の下だけ。回数の既定は 1人 5・全体 30', { timeout: 10000 }, async () => {
  const { readConfig, DEFAULTS } = await R.load('config.mjs');
  const good = { REPORT_GH_TOKEN: 'gh-test-token-1', REPORT_REPO: 'owner-1/report.box_2', REPORT_SLACK_URL: 'https://hooks.slack.com/services/T000/B000/abcDEF123' };
  assert.strictEqual(readConfig(good).ready.report, true);
  assert.strictEqual(readConfig({ ...good, REPORT_REPO: 'o'.repeat(39) + '/' + 'r'.repeat(100) }).ready.report, true, '長さの上限ちょうど');
  const bad = [
    { REPORT_GH_TOKEN: undefined }, { REPORT_GH_TOKEN: '' }, { REPORT_GH_TOKEN: 'a b' },
    { REPORT_REPO: undefined }, { REPORT_REPO: 'owner' }, { REPORT_REPO: 'owner/repo.git' }, { REPORT_REPO: 'owner/repo.GIT' }, { REPORT_REPO: '-owner/repo' },
    { REPORT_REPO: 'owner/re po' }, { REPORT_REPO: 'o'.repeat(40) + '/r' }, { REPORT_REPO: 'owner/' + 'r'.repeat(101) }, { REPORT_REPO: 'owner/..' },
    { REPORT_REPO: 'owner/repo/x' }, { REPORT_REPO: 'https://github.com/owner/repo' }, { REPORT_REPO: 'own_er/repo' },
    { REPORT_SLACK_URL: undefined }, { REPORT_SLACK_URL: 'http://hooks.slack.com/services/T/B/x' }, { REPORT_SLACK_URL: 'https://hooks.slack.com.example/services/T/B/x' },
    { REPORT_SLACK_URL: 'https://hooks.slack.com/services/T/B/x?y=1' }, { REPORT_SLACK_URL: 'https://hooks.slack.com/other/T/B/x' }, { REPORT_SLACK_URL: 'https://hooks.slack.com/services/' },
  ];
  for (const b of bad) {
    const e = { ...good };
    for (const [k, v] of Object.entries(b)) { if (v === undefined) delete e[k]; else e[k] = v; }
    assert.strictEqual(readConfig(e).ready.report, false, JSON.stringify(b));
  }
  const c = readConfig({ ...good, REPORT_GH_BASE: 'https://example.com', REPORT_SLACK_BASE: 'http://10.0.0.1:80' });
  assert.strictEqual(c.ghBase, 'https://api.github.com', '試しの宛先は 127.0.0.1 の http だけ');
  assert.strictEqual(c.slackBase, '');
  assert.deepStrictEqual([DEFAULTS.dailyUserReport, DEFAULTS.dailyAllReport, c.dailyUserReport, c.dailyAllReport], [5, 30, 5, 30]);
  const d = readConfig({ ...good, DAILY_USER_REPORT: '2', DAILY_ALL_REPORT: '9' });
  assert.deepStrictEqual([d.dailyUserReport, d.dailyAllReport], [2, 9]);
  assert.deepStrictEqual([readConfig({ ...good, DAILY_USER_REPORT: '0' }).dailyUserReport, readConfig({ ...good, DAILY_ALL_REPORT: 'x' }).dailyAllReport], [5, 30]);

  // 秘密が欠ければ、どちらの道も 503 not-ready（GitHub・Slack へ送らず数えない）。/health の ready.report が偽
  await scene({ env: { REPORT_SLACK_URL: undefined } }, async ({ login, report, part, fr, db, call }) => {
    const a = await login();
    const r = await report(a.token, first());
    assert.deepStrictEqual([r.status, r.body], [503, { error: 'not-ready' }]);
    const p = await part(a.token, next(first({ n: 2 }), 1, 2));
    assert.deepStrictEqual([p.status, p.body], [503, { error: 'not-ready' }]);
    assert.deepStrictEqual([fr.gh.length, fr.slack.length], [0, 0]);
    assert.deepStrictEqual(await rowsOf(db, "SELECT key FROM counters WHERE key LIKE 'a:r:%'"), []);
    const h = await (await call('GET', '/health', { jwt: a.token })).json();
    assert.deepStrictEqual(h.ready, { db: true, openai: true, access: true, domains: true, report: false, asks: false });
  });
  await scene({ env: { REPORT_REPO: REPO + '.git' } }, async ({ login, report, fr }) => {
    const a = await login();
    assert.strictEqual((await report(a.token, first())).status, 503);
    assert.strictEqual(fr.gh.length, 0);
  });
  await scene({}, async ({ login, call }) => {
    const a = await login();
    const h = await (await call('GET', '/health', { jwt: a.token })).json();
    assert.deepStrictEqual(h, { ok: true, relay: 2, ready: { db: true, openai: true, access: true, domains: true, report: true, asks: false } });
  });
});

// ---------------------------------------------------------------- RR-2 人の JWT だけ
test('RR-2: 両方の道で、JWT が無い → 401 login・サービストークン → 403 denied・止めたメール → 403 denied・会社のドメインでない → 403。どれも GitHub へ送らず数えない', { timeout: 10000 }, async () => {
  await scene({}, async ({ login, report, part, fr, fa, db, clock }) => {
    const b = first({ n: 2 });
    for (const send of [report, part]) {
      const body = send === report ? b : next(b, 1, 2);
      const r = await send(undefined, body);
      assert.deepStrictEqual([r.status, r.body], [401, { error: 'login' }]);
      const svc = await fa.service({}, { now: clock.now() });
      const s = await send(svc, body);
      assert.deepStrictEqual([s.status, s.body], [403, { error: 'denied' }]);
      const out = await fa.sign({ email: R.mail('report.out', 'other.example'), exp: Math.floor(clock.now() / 1000) + 3600 }, { now: clock.now() });
      assert.strictEqual((await send(out, body)).status, 403);
    }
    const a = await login('report.blocked');
    await db.prepare('INSERT INTO blocked_emails (email, at) VALUES (?1, 0)').bind(a.email).run();
    for (const [send, body] of [[report, b], [part, next(b, 1, 2)]]) {
      const r = await send(a.token, body);
      assert.deepStrictEqual([r.status, r.body], [403, { error: 'denied' }]);
    }
    assert.deepStrictEqual([fr.gh.length, fr.slack.length], [0, 0]);
    assert.deepStrictEqual(await rowsOf(db, "SELECT key FROM counters WHERE key LIKE 'a:r:%'"), []);
  });
});

// ---------------------------------------------------------------- RR-3 本文の照らし
test('RR-3: Content-Type が JSON でない → 415・64 KiB を越える本文 → 413・知らない欄・欠けた欄・R2 のどの形の外・part が 58,001 バイト・NUL と制御の字 → 400。CR・LF・タブと 58,000 バイトちょうど（3 バイトの字の境目）は通る', { timeout: 20000 }, async () => {
  const P = await R.load('report.mjs');
  assert.strictEqual(P.REPORT_BODY_MAX_BYTES, 65536);
  assert.strictEqual(P.REPORT_PART_MAX_BYTES, 58000);
  await scene({}, async ({ login, report, part, fr, db, secret }) => {
    const a = await login();
    assert.deepStrictEqual([(await report(a.token, first(), { type: 'text/plain' })).body, (await report(a.token, first(), { type: null })).status], [{ error: 'not-json' }, 415]);
    assert.strictEqual((await part(a.token, next(first({ n: 2 }), 1, 2), { type: 'text/plain' })).status, 415);
    const big = JSON.stringify(first({ part: 'a'.repeat(65536) }));
    assert.deepStrictEqual([(await report(a.token, big)).status, (await report(a.token, big)).body], [413, { error: 'too-large' }]);
    assert.strictEqual((await part(a.token, JSON.stringify(next(first({ n: 2 }), 1, 2, { part: 'a'.repeat(65536) })))).status, 413);
    const at58001 = 'あ'.repeat(19333) + 'xx';   // 57,999 + 2 = 58,001 バイト（字の数は 19,335）
    const at58002 = 'あ'.repeat(19334);          // 58,002 バイト（字の数は 19,334。字で数えると通ってしまう）
    assert.deepStrictEqual([bytes(at58001), bytes(at58002)], [58001, 58002]);
    const badFirst = [
      '{ v: 1 }', '"x"', '[]', 'null', '{"v":1', JSON.stringify([first()]),
      { ...first(), extra: 1 }, { ...first(), email: R.mail('x') }, (() => { const x = first(); delete x.build; return x; })(),
      '{"v":1,"id":"' + hex32() + '","ver":"0.22.3","build":"","reason":"none","lines":0,"other":0,"n":1,"part":"x","__proto__":{"n":1}}',
      first({ v: 2 }), first({ v: '1' }), first({ id: hex32().toUpperCase() }), first({ id: hex32().slice(1) }), first({ id: hex32() + '0' }), first({ id: 'g'.repeat(32) }),
      first({ ver: '0.22' }), first({ ver: '0.22.3.1' }), first({ ver: '12345.1.1' }), first({ ver: 'v0.22.3' }), first({ ver: '0.22.3\n' }), first({ ver: 22 }),
      first({ build: 'abc123' }), first({ build: 'ABCDEF1' }), first({ build: 'abc12345' }), first({ build: null }),
      first({ reason: '-x' }), first({ reason: 'X' }), first({ reason: 'a'.repeat(33) }), first({ reason: '' }), first({ reason: 'a_b' }), first({ reason: 'a\nb' }),
      first({ lines: -1 }), first({ lines: 1.5 }), first({ lines: 1000001 }), first({ lines: '3' }), first({ other: -1 }), first({ other: 1e7 }),
      first({ n: 0 }), first({ n: 9 }), first({ n: 1.5 }),
      first({ part: '' }), first({ part: 3 }), first({ part: 'a\u0000b' }), first({ part: 'a\u0007b' }), first({ part: 'a\u001bb' }), first({ part: 'a\u007fb' }),
      first({ part: 'a\u0085b' }), first({ part: 'a\u000bb' }), first({ part: 'a\ud800b' }), first({ part: at58001 }), first({ part: at58002 }),
    ];
    for (const b of badFirst) {
      const r = await report(a.token, b);
      assert.deepStrictEqual([r.status, r.body], [400, { error: 'bad-request' }], (typeof b === 'string' ? b : JSON.stringify(b)).slice(0, 80));
    }
    const base = first({ n: 3 });
    const badPart = [
      { ...next(base, 1, 2), ver: '0.22.3' }, (() => { const x = next(base, 1, 2); delete x.issue; return x; })(),
      next(base, 0, 2), next(base, 1e9 + 1, 2), next(base, 1.5, 2), next(base, '1', 2),
      next(base, 1, 1), next(base, 1, 4), next(base, 1, 2, { n: 9 }), next(base, 1, 2, { n: 1 }), next(base, 1, 2, { v: 2 }), next(base, 1, 2, { id: 'x' }),
      next(base, 1, 2, { part: '' }), next(base, 1, 2, { part: 'a\u0000' }), next(base, 1, 2, { part: at58001 }),
    ];
    for (const b of badPart) {
      const r = await part(a.token, b);
      assert.deepStrictEqual([r.status, r.body], [400, { error: 'bad-request' }], JSON.stringify(b).slice(0, 80));
    }
    assert.strictEqual(fr.gh.length, 0, '照らしに外れた本文で GitHub へ送った');
    assert.deepStrictEqual(await rowsOf(db, "SELECT key FROM counters WHERE key LIKE 'a:r:%'"), [], '照らしに外れた本文で数えた・取り置いた');
    // 通る形: CR・LF・タブ・58,000 バイトちょうど・多バイトの字・サロゲートの対・build が空・lines と other が 0 と 1,000,000・n が 8・ver の 4 桁
    const at58000 = 'あ'.repeat(19333) + 'x';
    secret(at58000.slice(0, 40));
    const okBodies = [
      first({ part: `頭\r\n${MARK}\tタブ\r\n𠮷𠮷\n` }),
      first({ part: at58000, build: '', lines: 0, other: 1000000, n: 8, ver: '9999.0.10', reason: 'none' }),
      first({ part: '`'.repeat(10) + '\r' }),
    ];
    for (const b of okBodies) {
      const r = await report(a.token, b);
      assert.strictEqual(r.status, 200, JSON.stringify(b).slice(0, 60));
    }
    assert.deepStrictEqual(fr.issues.map((i) => fr.unfence(i.body)), okBodies.map((b) => b.part), 'issue の囲みの中の字が送った字と同じでない（CR も残す）');
    const k2 = await part(a.token, next(okBodies[1], 2, 8, { part: `続き\r\n${MARK}\t𠮷\r\n` }));
    assert.deepStrictEqual([k2.status, k2.body], [200, { done: true }]);
    assert.strictEqual(fr.unfence(fr.comments[0].body), `続き\r\n${MARK}\t𠮷\r\n`);
  });
});

// ---------------------------------------------------------------- RR-4 非公開の確かめ
for (const [name, over] of [['private: false', { private: false, visibility: 'public' }], ['visibility が private でない', { private: true, visibility: 'internal' }],
  ['visibility が無い', { private: true, visibility: undefined }], ['full_name が違う', { full_name: 'report-owner/other-box' }], ['private が文字', { private: 'true' }]]) {
  test(`RR-4: 報告のリポジトリが非公開でない（${name}）→ 503 repo-public。issue を作らず、Slack に「上げませんでした」の1通。1 人の数えと番号の取り置きは戻る`, { timeout: 10000 }, async () => {
    await scene({}, async ({ login, report, fr, db, settle }) => {
      const a = await login();
      fr.setRepo(over);
      const b = first();
      const r = await report(a.token, b);
      assert.deepStrictEqual([r.status, r.body], [503, { error: 'repo-public' }]);
      assert.deepStrictEqual(fr.gh.map((q) => [q.method, q.path]), [['GET', `/repos/${REPO}`]], 'GET のほかを送った');
      await settle();
      assert.strictEqual(fr.slack.length, 1);
      assert.strictEqual(fr.slack[0].body.text, `バグの報告を上げませんでした（報告の置き場所が非公開ではありません）: ${a.email}・12/14 10:31・NaTsu 0.22.3。中継の REPORT_REPO と、報告のリポジトリが非公開かを確かめてください。`);
      assert.strictEqual(await nOf(db, 'a:r:u:' + a.hash.slice(0, 32)), 0, '1 人の数えが戻らない');
      assert.strictEqual(await nOf(db, 'a:r:all'), 1, '全体の数えは戻さない');
      fr.setRepo({});
      const again = await report(a.token, b);
      assert.deepStrictEqual([again.status, again.body], [200, { issue: 1 }], '番号の取り置きが戻らず、同じ id で送り直せない');
    });
  });
}

// ---------------------------------------------------------------- RR-5 issue の形
test('RR-5: issue の題（メールが無い）・本文の頭（` で囲んだ JWT のメール・日本の時刻・版・符号・番号の先頭 12 字・分けた数）・ラベル・見出し。答えは { issue }。1 回の要求で GitHub に書くのは1つで、書く前に GET で確かめる', { timeout: 10000 }, async () => {
  const P = await R.load('report.mjs');
  await scene({}, async ({ login, report, fr, settle }) => {
    const a = await login();
    const b = first({ n: 3 });
    const r = await report(a.token, b);
    assert.deepStrictEqual([r.status, r.body], [200, { issue: 1 }]);
    assert.deepStrictEqual(fr.gh.map((q) => [q.method, q.path]), [['GET', `/repos/${REPO}`], ['POST', `/repos/${REPO}/issues`]]);
    const [g, q] = fr.gh;
    for (const h of [g.headers, q.headers]) {
      assert.strictEqual(h['user-agent'], 'natsu-relay');
      assert.strictEqual(h.accept, 'application/vnd.github+json');
      assert.strictEqual(h['x-github-api-version'], '2022-11-28');
      assert.strictEqual(h.authorization, 'Bearer ' + fr.token);
      assert.ok(!Object.entries(h).some(([k, v]) => k !== 'authorization' && String(v).includes(fr.token)), 'ほかの見出しに鍵');
    }
    assert.strictEqual(q.headers['content-type'], 'application/json');
    assert.deepStrictEqual(Object.keys(q.body).sort(), ['body', 'labels', 'title']);
    assert.strictEqual(q.body.title, 'バグの報告: NaTsu 0.22.3・engine-crash・12/14 10:31');
    assert.ok(!q.body.title.includes(a.email) && !q.body.title.includes('@'), '題にメール');
    assert.deepStrictEqual(q.body.labels, ['bug', 'from-app']);
    assert.strictEqual(q.body.body, [
      'バグの報告（NaTsu のアプリの［バグを報告する］から）',
      '',
      `- 送った人: \`${a.email}\``,
      '- 受けた時刻: 2026-12-14 10:31（+09:00）',
      '- 版: NaTsu 0.22.3（build abc1234）',
      '- 理由の符号: engine-crash',
      '- 記録の行: 812（入れていない行 3401）',
      `- 送信の ID: ${b.id.slice(0, 12)}（先頭 12 字）`,   // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R9。点検 L7）で意図して変えた: 「報告の番号」は受付の番号と紛れるので「送信の ID」
      '- 分けた数: 3（続きはこの下のコメント 2/3・3/3。古い記録の行ほど後ろ）',
      '',
      '```',
      b.part,
      '```',
      '',
    ].join('\n'));
    assert.ok(!q.body.body.includes(b.id), '番号の全部を本文に書いた');
    await settle();
    // build が空・分けた数 1・分けた数 2
    const b1 = first({ build: '' });
    assert.strictEqual((await report(a.token, b1)).status, 200);
    const body1 = posts(fr)[1].body.body;
    assert.ok(body1.includes('\n- 版: NaTsu 0.22.3\n') && body1.includes('\n- 分けた数: 1\n'), body1.slice(0, 400));
    assert.strictEqual((await report(a.token, first({ n: 2 }))).status, 200);
    assert.ok(posts(fr)[2].body.body.includes('\n- 分けた数: 2（続きはこの下のコメント 2/2。古い記録の行ほど後ろ）\n'));
    // 時刻は DAY_OFFSET_MIN でずらす（既定の 540 = +09:00。月と日は 0 で埋めない・時と分は 2 桁）
    assert.strictEqual(P.stampOf(Date.UTC(2027, 0, 4, 23, 5, 0) / 1000, 540).title, '1/5 08:05');
    assert.strictEqual(P.stampOf(Date.UTC(2027, 0, 4, 23, 5, 0) / 1000, 540).body, '2027-01-05 08:05（+09:00）');
    assert.strictEqual(P.stampOf(Date.UTC(2027, 0, 4, 3, 5, 0) / 1000, -300).body, '2027-01-03 22:05（-05:00）');
  });
});

// ---------------------------------------------------------------- RR-6 囲み
test('RR-6: 囲みは字の中のいちばん長い「`」の並びより1つ長い（3 より短くしない）。@名前・#12・<!channel> は囲みの中にだけある', { timeout: 10000 }, async () => {
  const P = await R.load('report.mjs');
  assert.strictEqual(P.fenceFor('abc'), '```');
  assert.strictEqual(P.fenceFor('a ` b `` c'), '```');
  assert.strictEqual(P.fenceFor('```'), '````');
  assert.strictEqual(P.fenceFor('x ```` y ``` z'), '`````');
  await scene({}, async ({ login, report, part, fr }) => {
    const a = await login();
    const text = `${MARK}\n\`\`\`\nコードの印\n\`\`\`\`\n@someone へ #12 を <!channel>\n`;
    const b = first({ n: 2, part: text });
    assert.strictEqual((await report(a.token, b)).status, 200);
    const body = fr.issues[0].body;
    const at = body.indexOf('\n`````\n');
    assert.ok(at > 0 && body.endsWith('\n`````\n'), body.slice(-40));
    const outside = body.slice(0, at).replace('`' + a.email + '`', '');
    assert.ok(!/[@#<]/.test(outside), '囲みの外に @・#・< がある（` で囲んだメールのほか）');
    assert.ok(body.indexOf('@someone') > at && body.indexOf('#12') > at, '@名前・#12 が囲みの外');
    assert.strictEqual(fr.unfence(body), text);
    assert.strictEqual((await part(a.token, next(b, 1, 2, { part: 'x ```` y\n' }))).status, 200);
    assert.strictEqual(fr.comments[0].body, '（続き 2/2）\n\n`````\nx ```` y\n\n`````\n');
  });
});

// ---------------------------------------------------------------- RR-7 同じ報告を2回作らない
test('RR-7: 同じ id の二度目は同じ issue を返して GitHub を呼ばない・作っている途中（2 分の内）は 409 busy・2 分を過ぎた途中の取り置きは取り直す・同時の二つで issue は1つ', { timeout: 10000 }, async () => {
  await scene({}, async ({ login, report, fr, db, clock }) => {
    const a = await login();
    const b = first();
    assert.deepStrictEqual((await report(a.token, b)).body, { issue: 1 });
    const n0 = fr.gh.length;
    const again = await report(a.token, b);
    assert.deepStrictEqual([again.status, again.body], [200, { issue: 1 }]);
    assert.strictEqual(fr.gh.length, n0, '済んだ報告でまた GitHub を呼んだ');
    // ほかの人の同じ id は別の取り置き（メールの印で分ける）
    const o = await login('report.other');
    assert.deepStrictEqual((await report(o.token, b)).body, { issue: 2 });
    // 作っている途中（取り置きの n が 0 以下）で 2 分の内 → 409 busy。2 分を過ぎたら取り直す
    const c = first();
    const key = `a:r:id:${c.id}:${a.hash.slice(0, 16)}`;
    const t = Math.floor(clock.now() / 1000);
    await db.prepare('INSERT INTO counters (key, win, n) VALUES (?1, ?2, ?3)').bind(key, t, -12345).run();
    const busy = await report(a.token, c);
    assert.deepStrictEqual([busy.status, busy.body], [409, { error: 'busy' }]);
    clock.advance(119 * 1000);
    assert.strictEqual((await report(a.token, c)).status, 409, '2 分の内に取り直した');
    clock.advance(2 * 1000);
    const took = await report(a.token, c);
    assert.deepStrictEqual([took.status, took.body], [200, { issue: 3 }]);
    assert.strictEqual(await nOf(db, key), 3);
    // 同時の二つ（同じ id）: issue は1つ
    const d = first();
    const both = await Promise.all([report(a.token, d), report(a.token, d)]);
    // 0.22.3 の下書きの通し（CI run 51215539916 の mutate-2 の元のままの確かめ）で意図して変えた: 混んだ機械では2つ目が1つ目の済んだ後に
    // 着き、済んだ報告として同じ issue の 200 を返す（RR-7 の前半と同じ）。どちらでも issue は1つ
    const st = both.map((x) => x.status).sort();
    if (st[1] === 200) assert.deepStrictEqual(both.map((x) => x.body), [{ issue: 4 }, { issue: 4 }], '2つとも 200 なのに同じ issue でない');
    else assert.deepStrictEqual(st, [200, 409]);
    assert.strictEqual(fr.issues.length, 4);
  });
});

// ---------------------------------------------------------------- RR-8 1日の回数
test('RR-8: 1 人 5 回まで通り 6 回目は 429 daily-cap（scope: user・retry-after は日付の替わりまで）・全体 30 回で 429（scope: all）・日付が替われば数え直す。issue を作る前の GitHub の誤りでは 1 人の数えと取り置きだけ戻り、全体の数えは戻らない', { timeout: 20000 }, async () => {
  await scene({}, async ({ login, report, fr, db, clock }) => {
    const u = await login('report.cap0');
    for (let i = 0; i < 5; i++) assert.strictEqual((await report(u.token, first())).status, 200, `${i + 1} 回目`);
    const sixth = await report(u.token, first());
    assert.deepStrictEqual([sixth.status, sixth.body], [429, { error: 'daily-cap', scope: 'user', retryAfter: TO_DAY_END }]);
    assert.strictEqual(sixth.headers.get('retry-after'), String(TO_DAY_END));
    assert.strictEqual(fr.issues.length, 5);
    for (let k = 1; k < 6; k++) {
      const v = await login(`report.cap${k}`);
      for (let i = 0; i < 5; i++) assert.strictEqual((await report(v.token, first())).status, 200, `${k} の ${i + 1} 回目`);
    }
    const w = await login('report.cap6');
    const all = await report(w.token, first());
    assert.deepStrictEqual([all.status, all.body.error, all.body.scope], [429, 'daily-cap', 'all']);
    assert.strictEqual(fr.issues.length, 30);
    assert.strictEqual(await nOf(db, 'a:r:all'), 30);
    clock.advance((TO_DAY_END + 1) * 1000);
    assert.strictEqual((await report(u.token, first())).status, 200, '日付が替わっても数え直さない');
  });
  await scene({ env: { DAILY_USER_REPORT: '2' } }, async ({ login, report, fr, db }) => {
    const a = await login();
    fr.setGh((q) => (q.method === 'POST' ? { status: 500, json: { message: 'boom' } } : null));
    const b = first();
    for (let i = 0; i < 3; i++) {
      const r = await report(a.token, b);
      assert.deepStrictEqual([r.status, r.body], [502, { error: 'gh-down' }], `${i + 1} 回目`);
    }
    assert.strictEqual(await nOf(db, 'a:r:u:' + a.hash.slice(0, 32)), 0, '作る前の誤りで 1 人の数えが戻らない');
    assert.strictEqual(await nOf(db, 'a:r:all'), 3, '作る前の誤りで全体の数えを戻した');
    fr.setGh(null);
    assert.deepStrictEqual((await report(a.token, b)).body, { issue: 1 }, '同じ id の取り置きが戻らない');
  });
});

// ---------------------------------------------------------------- RR-9 GitHub の誤り
test('RR-9: GitHub 401 → 502 gh-auth と Slack の知らせ・403 の上限と 429 → gh-rate・403 → gh-other・500 とつながらない → gh-down・3xx は追わず gh-other・ラベルで 422 → 1 秒あけて1回だけラベル無しで作り直す（2回目も 422 なら gh-other）', { timeout: 60000 }, async () => {
  await scene({ env: { REPORT_GH_TOKEN: 'gh-test-wrong-token-xyz' } }, async ({ login, report, fr, settle, secret }) => {
    secret('gh-test-wrong-token-xyz');
    const a = await login();
    const r = await report(a.token, first());
    assert.deepStrictEqual([r.status, r.body], [502, { error: 'gh-auth' }]);
    await settle();
    assert.deepStrictEqual(fr.slack.map((s) => s.body.text), [`バグの報告を GitHub に上げられませんでした（gh-auth）: ${a.email}・12/14 10:31・NaTsu 0.22.3。本人には、もう一度押すよう知らせました。`]);   // 0.22.3 Task AN（AN-R9。持ち主の答え AQ2213-17: アプリはファイルを書かない）で意図して変えた
  });
  const cases = [
    [{ status: 403, json: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0' } }, 'gh-rate'],
    [{ status: 403, json: { message: 'secondary rate limit' }, headers: { 'retry-after': '60' } }, 'gh-rate'],
    [{ status: 429, json: { message: 'slow down' } }, 'gh-rate'],
    [{ status: 403, json: { message: 'Resource not accessible' } }, 'gh-other'],
    [{ status: 404, json: { message: 'Not Found' } }, 'gh-other'],
    [{ status: 500, json: { message: 'boom' } }, 'gh-down'],
    [{ status: 503, json: {} }, 'gh-down'],
    [{ status: 301, json: {}, headers: { location: 'http://127.0.0.1:1/moved' } }, 'gh-other'],
    [{ status: 200, json: '<html>' }, 'gh-other'],
  ];
  for (const where of ['GET', 'POST']) {
    for (const [ans, code] of cases) {
      await scene({}, async ({ login, report, fr }) => {
        const a = await login();
        fr.setGh((q) => (q.method === where ? ans : null));
        const r = await report(a.token, first());
        assert.deepStrictEqual([r.status, r.body], [502, { error: code }], `${where} ${ans.status}`);
        assert.strictEqual(fr.issues.length, 0);
      });
    }
  }
  // 201 でも番号が読めない → gh-other（取り置きと数えを戻す）
  await scene({}, async ({ login, report, fr, db }) => {
    const a = await login();
    fr.setGh((q) => (q.method === 'POST' ? { status: 201, json: { number: 'x' } } : null));
    assert.deepStrictEqual((await report(a.token, first())).body, { error: 'gh-other' });
    assert.strictEqual(await nOf(db, 'a:r:u:' + a.hash.slice(0, 32)), 0);
  });
  // ラベルで 422 → 1 秒あけてラベル無しで1回だけ
  await scene({}, async ({ login, report, fr }) => {
    const a = await login();
    fr.setGh((q) => (q.method === 'POST' && q.body && q.body.labels ? { status: 422, json: { message: 'Validation Failed', errors: [{ resource: 'Label', code: 'invalid' }] } } : null));
    const r = await report(a.token, first());
    assert.deepStrictEqual([r.status, r.body], [200, { issue: 1 }]);
    const p = posts(fr);
    assert.strictEqual(p.length, 2);
    assert.deepStrictEqual([p[0].body.labels, 'labels' in p[1].body], [['bug', 'from-app'], false]);
    assert.ok(p[1].at - p[0].at >= 990, `作り直しの間が 1 秒より短い（${p[1].at - p[0].at} ミリ秒）`);
    assert.strictEqual(p[1].body.body, p[0].body.body);
    fr.setGh((q) => (q.method === 'POST' ? { status: 422, json: { message: 'Validation Failed' } } : null));
    const twice = await report(a.token, first());
    assert.deepStrictEqual([twice.status, twice.body], [502, { error: 'gh-other' }]);
    assert.strictEqual(posts(fr).length, 4, '422 の作り直しは1回だけ');
  });
  // つながらない（返事の前に切る）→ gh-down
  await scene({}, async ({ login, report, fr }) => {
    const a = await login();
    fr.setGh(() => 'hang');
    const real = AbortSignal.timeout;
    AbortSignal.timeout = () => real.call(AbortSignal, 50);
    try {
      const r = await report(a.token, first());
      assert.deepStrictEqual([r.status, r.body], [502, { error: 'gh-down' }]);
    } finally { AbortSignal.timeout = real; }
  });
});

// ---------------------------------------------------------------- RR-10・RR-15 続きの部分
test('RR-10: 2 つ目からはコメント（頭「（続き k/n）」と囲んだ字）・同じ k の二度目は何もしない・途中は 409 busy・k が n を越える → 400・issue が取り置きと違う・知らない id → 409 mismatch。GitHub の誤りは 502 で部分の取り置きを戻す', { timeout: 15000 }, async () => {
  await scene({}, async ({ login, report, part, fr, db, clock }) => {
    const a = await login();
    const b = first({ n: 3 });
    assert.deepStrictEqual((await report(a.token, b)).body, { issue: 1 });
    const p2 = await part(a.token, next(b, 1, 2));
    assert.deepStrictEqual([p2.status, p2.body], [200, { done: true }]);
    const c = posts(fr)[1];
    assert.strictEqual(c.path, `/repos/${REPO}/issues/1/comments`);
    assert.deepStrictEqual(Object.keys(c.body), ['body']);
    assert.strictEqual(c.body.body, `（続き 2/3）\n\n\`\`\`\n${next(b, 1, 2).part}\n\`\`\`\n`);
    assert.strictEqual(fr.gh.filter((q) => q.method === 'GET').length, 1, '続きで GET を足した');
    const again = await part(a.token, next(b, 1, 2));
    assert.deepStrictEqual([again.status, again.body], [200, { done: true }]);
    assert.strictEqual(fr.comments.length, 1, '同じ部分を2回コメントにした');
    // 途中の取り置き
    const t = Math.floor(clock.now() / 1000);
    await db.prepare('INSERT INTO counters (key, win, n) VALUES (?1, ?2, ?3)').bind(`a:r:p:${b.id}:3`, t, -7).run();
    assert.deepStrictEqual((await part(a.token, next(b, 1, 3))).body, { error: 'busy' });
    clock.advance(121 * 1000);
    assert.deepStrictEqual((await part(a.token, next(b, 1, 3))).body, { done: true });
    assert.deepStrictEqual(fr.comments.map((x) => x.issue), [1, 1]);
    // k が n を越える・issue が違う・知らない id
    assert.strictEqual((await part(a.token, next(b, 1, 4))).status, 400);
    const mm = await part(a.token, next(b, 2, 2));
    assert.deepStrictEqual([mm.status, mm.body], [409, { error: 'mismatch' }]);
    assert.deepStrictEqual((await part(a.token, next(first({ n: 2 }), 1, 2))).body, { error: 'mismatch' });
    assert.strictEqual(fr.comments.length, 2);
    // GitHub の誤り → 502、部分の取り置きを戻す（送り直せる）
    const d = first({ n: 2 });
    assert.deepStrictEqual((await report(a.token, d)).body, { issue: 2 });
    fr.setGh((q) => (/comments$/.test(q.path) ? { status: 500, json: {} } : null));
    assert.deepStrictEqual((await part(a.token, next(d, 2, 2))).body, { error: 'gh-down' });
    fr.setGh(null);
    assert.deepStrictEqual((await part(a.token, next(d, 2, 2))).body, { done: true });
    assert.deepStrictEqual(fr.comments.map((x) => x.issue), [1, 1, 2]);
  });
});

test('RR-15: 2 つ目からの要求を別のメールの JWT で送ると 409 mismatch（ほかの人の issue にコメントしない）', { timeout: 10000 }, async () => {
  await scene({}, async ({ login, report, part, fr }) => {
    const a = await login();
    const o = await login('report.other');
    const b = first({ n: 2 });
    assert.deepStrictEqual((await report(a.token, b)).body, { issue: 1 });
    const r = await part(o.token, next(b, 1, 2));
    assert.deepStrictEqual([r.status, r.body], [409, { error: 'mismatch' }]);
    assert.strictEqual(fr.comments.length, 0);
    assert.deepStrictEqual((await part(a.token, next(b, 1, 2))).body, { done: true });
  });
});

// ---------------------------------------------------------------- RR-11 Slack
test('RR-11: Slack の字はちょうど決めた形（値の & < > を置き換え・リンクは REPORT_REPO と番号から作る・unfurl_links と unfurl_media は false）。GitHub の答えの html_url は使わない', { timeout: 10000 }, async () => {
  const P = await R.load('report.mjs');
  assert.strictEqual(P.slackEscape('<!channel> & a>b'), '&lt;!channel&gt; &amp; a&gt;b');
  assert.strictEqual(P.slackReportText({ email: 'a&b<c>', stamp: '12/14 10:31', ver: '0.22.3', reason: 'x<y', n: 2, link: 'https://github.com/o/r/issues/5', issue: 5 }),
    'バグの報告: a&amp;b&lt;c&gt;・12/14 10:31・NaTsu 0.22.3・x&lt;y・分けた数 2・<https://github.com/o/r/issues/5|#5>');
  await scene({}, async ({ login, report, fr, settle }) => {
    const a = await login();
    fr.setHtmlUrl('https://evil.example/phish');
    const b = first({ n: 3 });
    assert.deepStrictEqual((await report(a.token, b)).body, { issue: 1 });
    await settle();
    assert.strictEqual(fr.slack.length, 1);
    const s = fr.slack[0];
    assert.strictEqual(s.path, '/slack' + new URL(fr.slackUrl).pathname);
    assert.strictEqual(s.headers['content-type'], 'application/json');
    assert.deepStrictEqual(Object.keys(s.body).sort(), ['text', 'unfurl_links', 'unfurl_media']);
    assert.deepStrictEqual([s.body.unfurl_links, s.body.unfurl_media], [false, false]);
    assert.strictEqual(s.body.text, `バグの報告: ${a.email}・12/14 10:31・NaTsu 0.22.3・engine-crash・分けた数 3・<https://github.com/${REPO}/issues/1|#1>`);
    assert.ok(!s.raw.includes('evil.example'), 'GitHub の答えの html_url を使った');
  });
});

for (const mode of ['404', 'drop']) {
  test(`RR-11: Slack が ${mode} でも報告は 200（issue はできた）で、記録に r: slack-fail`, { timeout: 10000 }, async () => {
    await scene({}, async ({ login, report, fr, settle, logs }) => {
      const a = await login();
      fr.setSlack(mode === 'drop' ? 'hang' : mode);
      const real = AbortSignal.timeout;
      if (mode === 'drop') AbortSignal.timeout = (ms) => real.call(AbortSignal, ms === 5000 ? 50 : ms);
      try {
        const r = await report(a.token, first());
        assert.deepStrictEqual([r.status, r.body], [200, { issue: 1 }]);
        await settle();
      } finally { AbortSignal.timeout = real; }
      const sl = logs.map((l) => JSON.parse(l)).filter((p) => p.ev === 'report.slack');
      assert.deepStrictEqual(sl.map((p) => p.r), ['slack-fail']);
    });
  });
}

// ---------------------------------------------------------------- RR-12 記録
test('RR-12: 記録は { ev: report|report.part|report.slack, st, r, ms, n, scope } だけで、メール・題・本文の字・鍵・Webhook の URL が無い（どの場面も scene が照らす）', { timeout: 10000 }, async () => {
  await scene({}, async ({ login, report, part, logs, settle, fr }) => {
    const a = await login();
    const b = first({ n: 2 });
    assert.strictEqual((await report(a.token, b)).status, 200);
    assert.strictEqual((await part(a.token, next(b, 1, 2))).status, 200);
    fr.setGh((q) => (q.method === 'POST' ? { status: 500, json: { message: a.email } } : null));
    assert.strictEqual((await report(a.token, first())).status, 502);
    await settle();
    const ev = logs.map((l) => JSON.parse(l)).filter((p) => /^report/.test(p.ev)).map(({ ms, ...rest }) => rest);
    assert.deepStrictEqual(ev.filter((p) => p.ev !== 'report.slack'), [
      { ev: 'report', st: 200, r: 'ok', n: 2 },
      { ev: 'report.part', st: 200, r: 'ok', n: 2 },
      { ev: 'report', st: 502, r: 'gh-down', n: 1 },
    ]);
    assert.deepStrictEqual(ev.filter((p) => p.ev === 'report.slack').map((p) => p.r), ['ok', 'ok']);
  });
});

// ---------------------------------------------------------------- RR-13 外への要求
test("RR-13: 外への要求（GitHub・Slack）はどれも redirect: 'manual' と時間切れつき（GitHub 10 秒・Slack 5 秒）", { timeout: 10000 }, async () => {
  const asked = [];
  const real = AbortSignal.timeout;
  await scene({}, async ({ login, report, part, settle }) => {
    const a = await login();
    const inits = [];
    const inner = globalThis.fetch;
    globalThis.fetch = (input, init) => { inits.push(init || {}); return inner(input, init); };
    AbortSignal.timeout = (ms) => { asked.push(ms); return real.call(AbortSignal, ms); };
    try {
      const b = first({ n: 2 });
      assert.strictEqual((await report(a.token, b)).status, 200);
      assert.strictEqual((await part(a.token, next(b, 1, 2))).status, 200);
      await settle();
    } finally {
      globalThis.fetch = inner;
      AbortSignal.timeout = real;
    }
    assert.strictEqual(inits.length, 4);
    assert.deepStrictEqual(inits.map((i) => i.redirect), ['manual', 'manual', 'manual', 'manual']);
    assert.ok(inits.every((i) => i.signal instanceof AbortSignal));
    assert.deepStrictEqual(asked.sort(), [10000, 10000, 10000, 5000].sort());
  });
});

// ---------------------------------------------------------------- RR-14 Workers で動く形
test('RR-14: report.mjs と、それが読む relay/ のファイルは Node だけの部品を使わず、redirect は manual だけ。道は worker.mjs の表にある', () => {
  const RELAY = R.RELAY_DIR;
  const src = fs.readFileSync(path.join(RELAY, 'report.mjs'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(!/['"]node:|\brequire\s*\(|\bBuffer\b|\bprocess\./.test(src), 'report.mjs が Node だけの部品を使う');
  const froms = [...src.matchAll(/\bfrom\s+['"]\.\/([^'"]+)['"]/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(froms, ['access.mjs', 'http.mjs', 'limits.mjs', 'log.mjs']);
  const w = fs.readFileSync(path.join(RELAY, 'worker.mjs'), 'utf8');
  assert.match(w, /\['\/v1\/report', \{ POST: handleReport \}\]/);
  assert.match(w, /\['\/v1\/report\/part', \{ POST: handleReportPart \}\]/);
});

test('RR-14: 道は POST だけ（GET は 405）', { timeout: 10000 }, async () => {
  await scene({}, async ({ call }) => {
    for (const p of ['/v1/report', '/v1/report/part']) {
      const r = await call('GET', p);
      assert.deepStrictEqual([r.status, r.headers.get('allow')], [405, 'POST']);
    }
  });
});

// ---------------------------------------------------------------- RR-16 ctx.waitUntil
test('RR-16: Slack は ctx.waitUntil に渡し、答えは Slack を待たない', { timeout: 10000 }, async () => {
  await scene({}, async ({ login, report, fr }) => {
    const a = await login();
    fr.setSlack('delay');
    const mine = [];
    let settled = false;
    const t0 = Date.now();
    const r = await report(a.token, first(), { waitUntil: (p) => { mine.push(p); Promise.resolve(p).then(() => { settled = true; }, () => { settled = true; }); } });
    assert.strictEqual(r.status, 200);
    assert.ok(Date.now() - t0 < 1200, '答えが Slack を待った');
    assert.strictEqual(mine.length, 1, 'waitUntil に渡していない');
    assert.strictEqual(settled, false, '答えの前に Slack が済んだ（待った）');
    await Promise.allSettled(mine);
    assert.strictEqual(fr.slack.length, 1);
  });
});

// ---------------------------------------------------------------- RR-17 失敗の知らせの上限と鍵の期限
test('RR-17: 失敗の知らせは 1 日 5 通まで（6 回目の失敗は送らない）・同じ符号は 1 時間に 1 通まで。失敗の数えは戻さない', { timeout: 15000 }, async () => {
  await scene({ env: { DAILY_USER_REPORT: '50' } }, async ({ login, report, fr, settle, clock, db }) => {
    const a = await login();
    fr.setGh((q) => (q.method === 'POST' ? { status: 500, json: {} } : null));
    assert.strictEqual((await report(a.token, first())).status, 502);
    clock.advance(30 * 60 * 1000);
    assert.strictEqual((await report(a.token, first())).status, 502);   // 同じ符号・1 時間の内 → 送らない
    await settle();
    assert.strictEqual(fr.slack.length, 1);
    fr.setGh((q) => (q.method === 'POST' ? { status: 404, json: {} } : null));
    assert.strictEqual((await report(a.token, first())).status, 502);   // 違う符号 → 送る（3 回目の失敗）
    await settle();
    assert.strictEqual(fr.slack.length, 2);
    clock.advance(31 * 60 * 1000);   // gh-down から 61 分
    fr.setGh((q) => (q.method === 'POST' ? { status: 500, json: {} } : null));
    assert.strictEqual((await report(a.token, first())).status, 502);   // 4 回目 → 送る
    clock.advance(61 * 60 * 1000);
    assert.strictEqual((await report(a.token, first())).status, 502);   // 5 回目 → 送る
    clock.advance(61 * 60 * 1000);
    assert.strictEqual((await report(a.token, first())).status, 502);   // 6 回目 → 送らない（1 日 5 通の数えは失敗の数）
    await settle();
    assert.deepStrictEqual(fr.slack.map((s) => /（(gh-[a-z]+)）/.exec(s.body.text)[1]), ['gh-down', 'gh-other', 'gh-down', 'gh-down']);
    assert.strictEqual(await nOf(db, 'a:r:fail'), 6, '失敗の数えが 6 でない（戻した・数えない）');
  });
  // 失敗の数えの 6 回目より前に違う符号が5つあれば、5 通まで
  await scene({ env: { DAILY_USER_REPORT: '50' } }, async ({ login, report, fr, settle, clock }) => {
    const a = await login();
    for (let i = 0; i < 6; i++) {
      fr.setGh((q) => (q.method === 'POST' ? { status: 500, json: {} } : null));
      assert.strictEqual((await report(a.token, first())).status, 502);
      clock.advance(61 * 60 * 1000);
    }
    await settle();
    assert.strictEqual(fr.slack.length, 5, '6 回目の失敗を送った');
  });
});

test('RR-17: 鍵の期限の見出しが 30 日を切ったら Slack に「あと n 日」を 1 日 1 通。31 日・見出しが無い・読めない形なら送らない', { timeout: 15000 }, async () => {
  const P = await R.load('report.mjs');
  const ts = (ms) => new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  assert.strictEqual(P.expiryOf('2026-12-15 04:10:19 UTC'), Date.UTC(2026, 11, 15, 4, 10, 19) / 1000);
  assert.strictEqual(P.expiryOf('2026-12-15 13:10:19 +0900'), Date.UTC(2026, 11, 15, 4, 10, 19) / 1000);
  assert.strictEqual(P.expiryOf('2026-12-15 04:10:19 -0130'), Date.UTC(2026, 11, 15, 5, 40, 19) / 1000);
  for (const bad of ['', 'tomorrow', '2026-12-15', '2026-13-15 04:10:19 UTC', null]) assert.strictEqual(P.expiryOf(bad), null, String(bad));
  await scene({}, async ({ login, report, fr, settle }) => {
    const a = await login();
    fr.setExpiry(ts(T0 + 29.5 * 86400 * 1000));
    assert.strictEqual((await report(a.token, first())).status, 200);
    await settle();
    assert.deepStrictEqual(fr.slack.map((s) => s.body.text).slice(1), ['バグの報告の鍵は、あと 29 日で切れます。管理者の手順 R の 2 で作り直し、4 で差し替えてください。']);
    assert.ok(fr.slack[1].at - fr.slack[0].at >= 990, 'Slack の2通の間が 1 秒より短い');
    assert.deepStrictEqual(fr.slack[1].body.unfurl_media, false);
    assert.strictEqual((await report(a.token, first())).status, 200);
    await settle();
    assert.strictEqual(fr.slack.length, 3, '同じ日に鍵の期限を2回知らせた');
  });
  for (const v of [ts(T0 + 31 * 86400 * 1000), null, 'never']) {
    await scene({}, async ({ login, report, fr, settle }) => {
      const a = await login();
      fr.setExpiry(v);
      assert.strictEqual((await report(a.token, first())).status, 200);
      await settle();
      assert.strictEqual(fr.slack.length, 1, String(v));
    });
  }
});

// ---------------------------------------------------------------- RR-18 CPU の目安
test('RR-18: 中継の CPU の目安（いちばん大きい本文の JSON を読み・照らし・issue の本文を作る）。10 ミリ秒の半分を越えたら警告（遅い作業機で揺れるので赤にしない。本当の確かめは実機 8）', { timeout: 10000 }, async (t) => {
  const P = await R.load('report.mjs');
  // いちばん大きい本文: 部分は 58,000 バイトの内、JSON の本文は 65,536 バイトの内で、できるだけ大きく（多バイトの字・サロゲートの対・囲みの字・タブと CRLF）
  const unit = '```あ𠮷 @x #1 いうえお\t\r\n';
  let reps = 0;
  const fits = (k) => bytes(unit.repeat(k)) <= 58000 && enc.encode(JSON.stringify(first({ part: unit.repeat(k), n: 8 }))).byteLength <= 65536;
  while (fits(reps + 1)) reps += 1;
  const part = unit.repeat(reps);
  const raw = enc.encode(JSON.stringify(first({ part, n: 8 })));
  assert.ok(raw.byteLength > 60000 && raw.byteLength <= 65536, `いちばん大きい本文の形が違う（${raw.byteLength}）`);
  const rounds = [];
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    const b = P.readReportBody(v);
    assert.ok(b.ok);
    const body = P.issueBody({ email: R.mail('report.user'), stamp: P.stampOf(T0 / 1000, 540), b });
    assert.ok(body.length > part.length);
    rounds.push(performance.now() - t0);
  }
  rounds.sort((x, y) => x - y);
  const median = rounds[3];
  t.diagnostic(`報告の CPU の目安（中央値）: ${median.toFixed(2)} ミリ秒（本文 ${raw.byteLength} バイト）`);
  if (median > 5) t.diagnostic(`警告: 10 ミリ秒の半分を越えた（${median.toFixed(2)} ミリ秒）。実機 8 で Cloudflare の CPU の時間を見る`);
});

// ---------------------------------------------------------------- 約束の試し（RC の台。lane/220 のアプリの RC-1〜RC-3 も同じ台を使う）
test('RC の台: relay-local の report: true と access: true で、本物の中継へ cookie で8つの部分を送ると、issue とコメントの囲みの中の字をつなぐと送った字と同じ', { timeout: 20000 }, async () => {
  const rl = await startRelayLocal({ access: true, report: true, start: T0 });
  try {
    const c = await rl.cookieFor(R.mail('report.contract'));
    const send = async (p, body) => {
      const res = await fetch(rl.base + p, { method: 'POST', headers: { cookie: `CF_Authorization=${c.value}`, 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
    const id = hex32();
    const parts = Array.from({ length: 8 }, (_, i) => `== 記録 ${i + 1}/8 ==\r\n` + `行 ${i}: 𠮷野家 ${'あ'.repeat(i)} \`\`\` @x #${i}\n`.repeat(50));
    const head = await send('/v1/report', { v: 1, id, ver: '0.22.3', build: '', reason: 'none', lines: 400, other: 0, n: 8, part: parts[0] });
    assert.deepStrictEqual(head, { status: 200, body: { issue: 1 } });
    for (let k = 2; k <= 8; k++) assert.deepStrictEqual(await send('/v1/report/part', { v: 1, id, issue: 1, k, n: 8, part: parts[k - 1] }), { status: 200, body: { done: true } }, `k=${k}`);
    assert.deepStrictEqual(rl.report.partsOf(1), parts);
    assert.strictEqual(rl.report.issues[0].body.includes('`' + R.mail('report.contract') + '`'), true);
  } finally { await rl.close(); }
});

// ---------------------------------------------------------------- README の手順 R（RT-3 の中継の側）
test('README の手順 R: 報告のリポジトリは非公開で公開にしない・鍵はそのリポジトリだけの Issues の Read and write だけ（Deployments・Contents・Actions・Administration を付けない）・Slack の Incoming Webhook・3 つの秘密・残し方', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const at = readme.indexOf('### バグの報告の受け口（手順 R）');
  assert.ok(at > readme.indexOf('## 管理者の手順') && at > 0, 'README の管理者の手順に手順 R の節が無い');
  const r = readme.slice(at, readme.indexOf('\n### ', at + 5));
  for (const w of ['**Private**', '公開にしない', 'Only select repositories', '`<報告のリポジトリ>` だけ', 'Issues を Read and write だけ',
    'Deployments・Contents・Actions・Administration は付けない', 'Incoming Webhooks', '`REPORT_GH_TOKEN`', '`REPORT_REPO`', '`REPORT_SLACK_URL`',
    '`<持ち主>/<報告のリポジトリ>`', '366 日', '目安 1 年', 'from-app', 'ready.report']) assert.ok(r.includes(w), `手順 R に「${w}」が無い`);
  assert.ok(!/natsu-report-[a-z]|hooks\.slack\.com\/services\/T[A-Z0-9]{6,}/.test(r), '手順 R に本物らしい値');
});
