/*
 * stage223.report.contract.test.js — 0.22.3 Task BR-4（計画 docs/plans/2026-12-14-private-report.md の M8・RC-1〜RC-3）: 約束の試し。
 * アプリの本物の diagExportParts・reportFit・reportPayload の出力（CRLF・多バイトの字・サロゲートの対・いちばん大きい 8 つ）を、アプリの送り方
 * （src/relay.js の sendReportPart。偽の net.request と偽の session の cookie）で、test/helpers/relay-local.js で包んだ本物の relay/report.mjs へ送る。
 * 偽の GitHub と Slack は relay-local の report: true。見本の名前・メールの形は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const L = require('../src/mainlib');
const relay = require('../src/relay');
const R = require('./helpers/relay-run');
const { makeFakeSession } = require('./helpers/fake-net');
const { startRelayLocal } = require('./helpers/relay-local');

const T0 = Date.UTC(2026, 11, 14, 1, 31, 5);
const NOW = new Date(T0);
const DAY = 86400000;
const ln = (ago, body) => `[${new Date(T0 - ago).toISOString()}] ${body}`;
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const hex32 = () => crypto.randomBytes(16).toString('hex');
const rowsOf = (part) => { const a = part.split('\n'); const i = a.findIndex((x) => /^== 記録（\d\/\d。新しい方から）==$/.test(x)); return a.slice(i + 1); };

async function sessionFor(rl, email) {
  const s = makeFakeSession();
  await s.cookies.set(await rl.cookieFor(email));
  return s;
}

// 診断の材料（状態は CRLF・記録は多バイトの字とサロゲートの対）。n 行の記録
function material(n, wide = 0) {
  const log = [ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）')];
  for (let i = 0; i < n; i++) log.push(ln(DAY - (i + 1) * 1000, `文字起こしの速さ: 行 ${String(i).padStart(4, '0')} 𠮷野家 ${'あ'.repeat(wide)} "q1" \\ タブ\tの後`));
  return L.diagExportParts({ statusText: '版: NaTsu 0.22.3\r\nログイン: している\r\n経路: クラウド', settings: { localThreads: 4 }, logTail: log.join('\r\n'),
    now: NOW, tzMin: 540, names: [], dictionary: [], sinceVersion: '0.22.3', maxDays: 7, maxLines: 2000 });
}

// アプリの送り方で全部の部分を送る → { answers, issue }
async function sendAll(rl, session, f, id = hex32()) {
  const n = f.parts.length;
  const answers = [];
  const one = L.reportPayload({ id, ver: '0.22.3', build: 'abc1234', reason: 'engine-crash', lines: f.lines, other: f.other, n, part: f.parts[0] });
  assert.ok(one, '1 つ目の本文が作れない');
  const a = await relay.sendReportPart({ request: rl.request, session, path: '/v1/report', body: one });
  answers.push(a);
  if (!a.ok) return { answers, issue: 0 };
  for (let k = 2; k <= n; k++) {
    const body = L.reportPayload({ id, issue: a.issue, k, n, part: f.parts[k - 1] });
    assert.ok(body, `${k} つ目の本文が作れない`);
    answers.push(await relay.sendReportPart({ request: rl.request, session, path: '/v1/report/part', body }));
  }
  return { answers, issue: a.issue };
}

test('RC-1: いちばん大きい 8 つの部分（CRLF・多バイトの字・サロゲートの対・「"」と「\\」とタブ）を中継がどれも 200 で受け、issue とコメントの囲みの中の字が送った部分とちょうど同じ・つなぐと LF にした診断と同じ中身', { timeout: 30000 }, async () => {
  const rl = await startRelayLocal({ access: true, report: true });
  try {
    const dp = material(1999, 60);
    const f = L.reportFit(dp);
    assert.strictEqual(f.parts.length, 8);
    assert.ok(f.trimmed > 0, '落とす行が無い（いちばん大きい形でない）');
    const { answers, issue } = await sendAll(rl, await sessionFor(rl, R.mail('report.rc1')), f);
    assert.deepStrictEqual(answers, [{ ok: true, issue: 1 }, ...Array.from({ length: 7 }, () => ({ ok: true }))]);
    assert.deepStrictEqual(rl.report.partsOf(issue), f.parts);
    // LF にした診断の字: 頭（状態・設定・記録の見出し）は 1 つ目の部分に同じ並びで、記録の行は部分を古い順につなぐと新しい方の行とちょうど同じ
    const lf = L.diagExportText({ statusText: '版: NaTsu 0.22.3\r\nログイン: している\r\n経路: クラウド', settings: { localThreads: 4 }, logTail: '', now: NOW, tzMin: 540, names: [], dictionary: [] }).text.replace(/\r\n/g, '\n');
    const got = rl.report.partsOf(issue);
    const headLf = [...dp.head, dp.logHead].join('\n');
    assert.ok(got[0].includes(`\n\n${headLf}\n== 記録（1/8。新しい方から）==\n`), '頭が LF の診断と同じでない');
    assert.ok(lf.startsWith(dp.head.join('\n')), '診断の頭の字が diagExportParts と違う');
    assert.deepStrictEqual([...got].reverse().flatMap(rowsOf), dp.rows.slice(f.trimmed));
    assert.ok(!got.join('').includes('\r'), 'CR が残った');
    assert.ok(got.join('').includes('𠮷野家 ') && got.join('').includes('" \\ タブ\tの後'), '多バイトの字・「"」・タブが無い');
    // 送った人のメールは中継が JWT から足す（アプリの本文には無い）
    assert.ok(rl.report.issues[0].body.includes('`' + R.mail('report.rc1') + '`'));
    assert.ok(!rl.sent.some((s) => s.body.toString('utf8').includes(R.mail('report.rc1'))), 'アプリがメールを送った');
  } finally { await rl.close(); }
});

test('RC-1: 小さい診断は1つの部分で送れ、CR を含む行（CRLF の記録）も LF にそろえて中継が受ける', { timeout: 20000 }, async () => {
  const rl = await startRelayLocal({ access: true, report: true });
  try {
    const f = L.reportFit(material(3));
    assert.strictEqual(f.parts.length, 1);
    const { answers, issue } = await sendAll(rl, await sessionFor(rl, R.mail('report.rc1b')), f);
    assert.deepStrictEqual(answers, [{ ok: true, issue: 1 }]);
    assert.deepStrictEqual(rl.report.partsOf(issue), f.parts);
    assert.ok(f.parts[0].includes('\n== 状態 ==\n版: NaTsu 0.22.3\nログイン: している\n経路: クラウド\n'), f.parts[0].slice(0, 400));
  } finally { await rl.close(); }
});

test('RC-2: 送り方の見出し（Content-Type: application/json・X-Requested-With・cookie の session・転送について行かない）と、どの本文も中継の上限（64 KiB）の内', { timeout: 30000 }, async () => {
  const rl = await startRelayLocal({ access: true, report: true });
  try {
    const f = L.reportFit(material(1999, 60));
    await sendAll(rl, await sessionFor(rl, R.mail('report.rc2')), f);
    const sent = rl.sent.filter((s) => /\/v1\/report(\/part)?$/.test(s.url));
    assert.strictEqual(sent.length, 8);
    for (const s of sent) {
      assert.strictEqual(s.method, 'POST');
      assert.strictEqual(s.headers['Content-Type'], 'application/json');
      assert.strictEqual(s.headers['X-Requested-With'], 'XMLHttpRequest');
      assert.strictEqual(s.useSessionCookies, true);
      assert.strictEqual(s.redirect, 'manual');
      assert.ok(s.body.length <= 65536, `${s.body.length} バイト`);
      const j = JSON.parse(s.body.toString('utf8'));
      assert.ok(bytes(j.part) <= 58000);
    }
    assert.ok(sent.some((s) => s.body.length > 50000), 'いちばん大きい形の本文が無い');
    // アプリの上限は中継の上限と同じ
    const rep = await R.load('report.mjs');
    assert.deepStrictEqual([L.REPORT_LIMITS.bodyBytes, L.REPORT_LIMITS.partBytes, L.REPORT_LIMITS.parts, L.REPORT_LIMITS.count, L.REPORT_LIMITS.issue],
      [rep.REPORT_BODY_MAX_BYTES, rep.REPORT_PART_MAX_BYTES, rep.REPORT_PARTS_MAX, rep.REPORT_COUNT_MAX, rep.REPORT_ISSUE_MAX]);
  } finally { await rl.close(); }
});

test('RC-3: アプリの欄の形の正規表現は中継の REPORT_FIELDS と同じ字・本文の欄は中継の FIRST_KEYS・PART_KEYS とちょうど同じ', async () => {
  const rep = await R.load('report.mjs');
  assert.deepStrictEqual(Object.keys(L.REPORT_RE).sort(), Object.keys(rep.REPORT_FIELDS).sort());
  for (const k of Object.keys(rep.REPORT_FIELDS)) {
    assert.strictEqual(L.REPORT_RE[k].source, rep.REPORT_FIELDS[k].source, k);
    assert.strictEqual(L.REPORT_RE[k].flags, rep.REPORT_FIELDS[k].flags, k);
  }
  const id = hex32();
  assert.deepStrictEqual(Object.keys(L.reportPayload({ id, ver: '0.22.3', build: '', reason: 'none', lines: 0, other: 0, n: 1, part: 'x' })).sort(), [...rep.FIRST_KEYS]);
  assert.deepStrictEqual(Object.keys(L.reportPayload({ id, issue: 1, k: 2, n: 2, part: 'x' })).sort(), [...rep.PART_KEYS]);
  // 中継が受ける字だけを作る（reportParts の出力は中継の partOk に通る）
  const f = L.reportFit(material(50));
  for (const p of f.parts) assert.ok(rep.partOk(p));
  assert.ok(rep.partOk(L.reportParts({ head: 'h', rows: ['a\u0000b\ud800c\r\nd'] }).parts[0]));
});
