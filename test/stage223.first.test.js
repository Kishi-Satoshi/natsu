/*
 * stage223.first.test.js — 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の決めたこと 第2（F1〜F9）・Task FT-2 のテスト FM-1〜FM-12）
 * 録音を始めてから数秒の内に、PC の中の文字起こしの会議では状態の行（#liveStt）でエンジンの準備（している・できた（GPU／CPU）・できない（理由））が分かり、
 * どの会議でも最初の区間を 8 秒にする（遅い PC と、この起動の印が CPU だけの PC の中の会議は 20 秒: K15）。録音の始まりは待たせない（RFFT-1）。
 * main の場面は helpers/mainrun.js の --json-scene（場面は helpers/first-scenes.js）と、ふだんの記録の場面。画面は最小の DOM（helpers/simrun.js）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const { load } = require('./helpers/simrun.js');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const SCENE = { timeout: sceneTimeout(90000) };
const T = { timeout: 5000 };
const TA = { timeout: 20000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', ...args, `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 85000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last}\n${stderr}`)); }
      });
  });
}
const runMain = (args, env = {}) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', ...env }, maxBuffer: 1 << 25, timeout: 85000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const memo = {};
const once = (k, f) => (memo[k] || (memo[k] = f()));
const SLOW_PACE = `--pace=${JSON.stringify({ schema: 1, model: 'same', stamp: 'same', rtf: 1.6, slow: true, at: 'now-1', from: 'live' })}`;
const S = {
  local: () => once('local', () => scene('ft-local')),
  stale: () => once('stale', () => scene('ft-stale')),
  seq: () => once('seq', () => scene('ft-seq')),
  exit: () => once('exit', () => scene('ft-fail-exit')),
  missing: () => once('missing', () => scene('ft-fail-missing')),
  busy: () => once('busy', () => scene('ft-fail-busy')),
  cpu: () => once('cpu', () => scene('ft-ready-cpu')),
  initfail: () => once('initfail', () => scene('ft-ready-initfail')),
  gpu: () => once('gpu', () => scene('ft-ready-gpu')),
  h404: () => once('h404', () => scene('ft-ready-404')),
  bare: () => once('bare', () => scene('ft-ready-bare')),
  warmCloud: () => once('warmCloud', () => scene('ft-warm-cloud', ['--relay=text'])),
  cloud: () => once('cloud', () => runMain(['text', '--relay=text', '--segs=2'])),
  cloudFall: () => once('cloudFall', () => runMain(['text', '--relay-seq=5c', '--seg-settle'])),
  cloudFallLong: () => once('cloudFallLong', () => runMain(['empty', '--relay-seq=lll', '--seg-settle'])),
  slow: () => once('slow', () => runMain(['text', '--segs=1', SLOW_PACE])),
  plain: () => once('plain', () => runMain(['text', '--segs=1'])),
  stallLocal2: () => once('stallLocal2', () => runMain(['empty', '--segs=2'])),
  stallLocal3: () => once('stallLocal3', () => runMain(['empty', '--segs=3'])),
  stallCloud3: () => once('stallCloud3', () => runMain(['text', '--relay-seq=eee'])),
  stallCloud4: () => once('stallCloud4', () => runMain(['text', '--relay-seq=eeee'])),
};
const PREP_RE = /^文字起こしの準備: (ready|failed)(?: ([a-z-]+))?（会議の始めから \d+\.\d 秒）$/;
const prepOf = (lines) => lines.filter((l) => l.startsWith('文字起こしの準備: ')).map((l) => { const m = PREP_RE.exec(l); return m ? `${m[1]}${m[2] ? ` ${m[2]}` : ''}` : `形が違う: ${l}`; });
const engSeq = (seen) => seen.filter((s) => s && s.eng).map((s) => `${s.eng.st}${s.eng.st === 'failed' ? ` ${s.eng.code}` : s.eng.st === 'ready' ? ` ${s.eng.calc || '-'}${s.eng.gpuFail ? '!' : ''}` : ''}`)
  .filter((x, i, a) => i === 0 || a[i - 1] !== x);
const firstOf = (o) => (o.overlaySent || o.overlay || []).filter((x) => x && typeof x === 'object').map((x) => x.firstSegSec);
const STALL = '文字起こしの状態: 帯 stall';

// ---------------------------------------------------------------- 純粋な関数（mainlib）
test('FM-4: firstSegSecOf — 8 秒。PC の中の見込みで「遅い PC」と覚えた会議と、この起動の印が CPU だけの会議は 20 秒。クラウドの見込みはいつも 8 秒', T, () => {
  assert.strictEqual(L.FIRST_SEG_SEC, 8);
  assert.strictEqual(L.firstSegSecOf({}), 8);
  assert.strictEqual(L.firstSegSecOf({ cloud: false, paceSlow: false, cpuOnly: false }), 8);
  assert.strictEqual(L.firstSegSecOf({ cloud: false, paceSlow: true }), 20);
  assert.strictEqual(L.firstSegSecOf({ cloud: false, cpuOnly: true }), 20);
  assert.strictEqual(L.firstSegSecOf({ cloud: true, paceSlow: true, cpuOnly: true }), 8);
  assert.strictEqual(L.firstSegSecOf({ cloud: true }), 8);
});
test('FM-2・FM-11: engCalcOf — 印は今のプロセスの物で、形の行の材料があったときだけ。前のプロセス・材料なし・無いときは印なし', T, () => {
  const p1 = { pid: 1 }, p2 = { pid: 2 };
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'gpu', device: 'X' }, seenProc: p1, proc: p1, sure: true }), { calc: 'gpu', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'cpu', why: 'none' }, seenProc: p1, proc: p1, sure: true }), { calc: 'cpu', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'cpu', why: 'init-failed' }, seenProc: p1, proc: p1, sure: true }), { calc: 'cpu', gpuFail: true });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'cpu', why: 'lost' }, seenProc: p1, proc: p1, sure: true }), { calc: 'cpu', gpuFail: true });
  // 前のプロセスの印（起こし直した後）・材料の無い印（404 の古い組・手のパスの行なし）・無い・今のプロセスが無い
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'gpu', device: 'X' }, seenProc: p1, proc: p2, sure: true }), { calc: '', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'gpu', device: 'X' }, seenProc: p1, proc: p1, sure: false }), { calc: '', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: null, seenProc: null, proc: p1, sure: true }), { calc: '', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'gpu' }, seenProc: null, proc: null, sure: true }), { calc: '', gpuFail: false });
  assert.deepStrictEqual(L.engCalcOf({ seen: { kind: 'other' }, seenProc: p1, proc: p1, sure: true }), { calc: '', gpuFail: false });
});
test('FM-5: engReadyLine — 「文字起こしの準備: ready <印>（会議の始めから n 秒）」「… failed <符号>（…）」。知らない符号・様子は書かない（自由な字が無い）', T, () => {
  assert.strictEqual(L.engReadyLine({ st: 'ready', calc: 'gpu', sec: 3.24 }), '文字起こしの準備: ready gpu（会議の始めから 3.2 秒）');
  assert.strictEqual(L.engReadyLine({ st: 'ready', calc: 'cpu', sec: 0 }), '文字起こしの準備: ready cpu（会議の始めから 0.0 秒）');
  assert.strictEqual(L.engReadyLine({ st: 'ready', calc: 'cpu', gpuFail: true, sec: 1 }), '文字起こしの準備: ready cpu-fallback（会議の始めから 1.0 秒）');
  assert.strictEqual(L.engReadyLine({ st: 'ready', calc: '', sec: 2 }), '文字起こしの準備: ready（会議の始めから 2.0 秒）');
  assert.strictEqual(L.engReadyLine({ st: 'failed', code: 'timeout', sec: 90.44 }), '文字起こしの準備: failed timeout（会議の始めから 90.4 秒）');
  for (const code of ['missing', 'busy', 'start', 'exit', 'port', 'timeout']) assert.match(L.engReadyLine({ st: 'failed', code, sec: 1 }), PREP_RE, code);
  assert.deepStrictEqual(L.ENG_FAIL_CODES, ['missing', 'busy', 'start', 'exit', 'port', 'timeout']);
  assert.strictEqual(L.engReadyLine({ st: 'failed', code: 'C:\\Users\\x', sec: 1 }), '');
  assert.strictEqual(L.engReadyLine({ st: 'starting', sec: 1 }), '');
  assert.strictEqual(L.engReadyLine(null), '');
  assert.strictEqual(L.engReadyLine({ st: 'ready', calc: 'gpu', sec: -5 }), '文字起こしの準備: ready gpu（会議の始めから 0.0 秒）');
});
test('FM-9: 「文字起こしの準備: 」は診断の許した行の頭にあり、［診断を書き出す］の字に入る（自由な字は無いのでそのまま）', T, () => {
  assert.ok(L.DIAG_LOG_HEADS.heads.includes('文字起こしの準備: '));
  for (const l of ['文字起こしの準備: ready gpu（会議の始めから 3.2 秒）', '文字起こしの準備: failed busy（会議の始めから 0.4 秒）', '文字起こしの状態: 最初の区間 8 秒']) {
    assert.ok(L.diagHeadOk(l), l);
    assert.strictEqual(L.diagFreeTail(l), l);
  }
  const now = Date.UTC(2026, 11, 14, 3, 0, 0);
  const ts = new Date(now - 60000).toISOString();
  const { text } = L.diagExportText({ statusText: '状態', settings: {}, logTail: `[${ts}] 起動: NaTsu 0.22.3・ふつうの起動\n[${ts}] 文字起こしの準備: ready gpu（会議の始めから 3.2 秒）\n`, now, names: [], dictionary: [], sinceVersion: '0.22.3', maxDays: 7, maxLines: 2000, tzMin: 540 });
  assert.ok(text.includes('文字起こしの準備: ready gpu（会議の始めから 3.2 秒）'), text);
});

// ---------------------------------------------------------------- 画面（app.html）
const T0 = Date.UTC(2026, 11, 14, 1, 0, 0);
const LIVE = (stt, o = {}) => ({ active: true, finalizing: false, startedAt: T0 - 12000, memo: '', segments: [], pending: 0, stoppedAt: null,
  stopping: false, paused: false, pausedMs: 0, systemAudio: false, micFallback: false, etaSec: null, skipped: 0, pauses: [], pausing: false,
  resumeHint: false, localOnly: false, cloud: false, stt, ...o });
const LOCAL = (eng, o = {}) => ({ route: 'local', lastTextAt: null, segSec: 30, firstSec: 8, problem: null, ...(eng ? { eng } : {}), ...o });
const lineOf = async (l, st) => { l.fire('onMeetingUpdate', st); await l.drain(); return l.byId.get('liveStt').textContent; };
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const tailOf = (l) => { const t = l.document.getElementById('pScript').querySelectorAll('.livetail'); return t.length ? norm(t[0].textContent) : null; };
const emptyOf = (l) => { const e = l.document.getElementById('pScript').querySelectorAll('.empty'); return e.length ? norm(e[0].textContent) : null; };

// 0.22.3 Task AN（AN-R5）で意図して変えた: 状態の行の字（上の FM-8 の注）
test('FM-8: 状態の行 — 準備している（秒は会議の始めから・0.5 秒ごとに進む）・できた（GPU・CPU・CPU。GPU を使えませんでした・印なし）・できない（6つの理由）', TA, async () => {
  const l = await load(APP, { now: T0 });
  assert.strictEqual(await lineOf(l, LIVE(LOCAL({ st: 'starting', sec: null, calc: '', gpuFail: false, code: '' }))), '文字起こし中（この PC）・準備しています（12 秒）');
  await l.clock.advance(3000);
  assert.strictEqual(l.byId.get('liveStt').textContent, '文字起こし中（この PC）・準備しています（15 秒）');
  const ready = (calc, gpuFail) => LIVE(LOCAL({ st: 'ready', sec: 3.2, calc, gpuFail, code: '' }));
  assert.strictEqual(await lineOf(l, ready('gpu', false)), '文字起こし中（この PC）・準備できました（GPU）・最初の文字を待っています');
  assert.strictEqual(await lineOf(l, ready('cpu', false)), '文字起こし中（この PC）・準備できました（CPU）・最初の文字を待っています');
  assert.strictEqual(await lineOf(l, ready('cpu', true)), '文字起こし中（この PC）・準備できました（CPU。GPU を使えませんでした）・最初の文字を待っています');
  assert.strictEqual(await lineOf(l, ready('', false)), '文字起こし中（この PC）・準備できました・最初の文字を待っています');
  const why = { timeout: '起動が 90 秒で終わりません', exit: 'エンジンが止まりました', start: 'エンジンを起動できません', busy: 'ポートを別のアプリが使っています',
    port: 'ポートの設定を確かめてください', missing: 'ローカル AI がまだありません' };
  for (const [code, text] of Object.entries(why)) {
    assert.strictEqual(await lineOf(l, LIVE(LOCAL({ st: 'failed', sec: 1, calc: '', gpuFail: false, code }))), `文字起こし（この PC）: 準備できません（${text}）。録音は続いています`, code);
  }
  // 最初の字の後は今の字・クラウドは今の字・eng の無い答え（古い main）は今の字・一時停止は隠す
  assert.strictEqual(await lineOf(l, LIVE(LOCAL({ st: 'ready', sec: 1, calc: 'gpu', gpuFail: false, code: '' }, { lastTextAt: T0 - 2000 }))), '文字起こし中（この PC）・最後の文字 5 秒前');
  assert.strictEqual(await lineOf(l, LIVE(LOCAL({ st: 'starting', sec: null, calc: '', gpuFail: false, code: '' }, { route: 'cloud' }))), '文字起こし中（クラウド）・最初の文字を待っています');
  assert.strictEqual(await lineOf(l, LIVE(LOCAL(null))), '文字起こし中（この PC）・最初の文字を待っています');
  l.fire('onMeetingUpdate', LIVE(LOCAL({ st: 'starting', sec: null, calc: '', gpuFail: false, code: '' }), { paused: true })); await l.drain();
  assert.strictEqual(l.byId.get('liveStt').hidden, true);
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し）」AN-R5・AN-R6）で意図して変えた: 状態の行の字を短くし
// （「準備しています」「準備できました」）、準備できないときは「文字起こし（この PC）: 準備できません（…）。録音は続いています」。待ちの字は「約 N 秒ぶんずつ」、空の字は最初の区間の秒で分ける
test('FM-8: 待ちの字 — 空の字は 8 秒の会議「10〜30 秒ほど」・20 秒の会議「30 秒〜1 分ほど」・遅い PC は時間を言わない。いちばん下は最初の字の前「最初は約 8 秒ぶん、その後は約 30 秒ぶんずつ」（クラウド 15・20 秒の会議）、後は今の字', TA, async () => {
  const l = await load(APP, { now: T0 });
  l.fire('onMeetingUpdate', LIVE(LOCAL(null))); await l.drain();
  assert.strictEqual(emptyOf(l), '発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）');
  assert.strictEqual(tailOf(l), '聞き取り中…（最初は約 8 秒ぶん、その後は約 30 秒ぶんずつ文字になります）');
  l.fire('onMeetingUpdate', LIVE({ route: 'cloud', lastTextAt: null, segSec: 15, firstSec: 8, problem: null })); await l.drain();
  assert.strictEqual(tailOf(l), '聞き取り中…（最初は約 8 秒ぶん、その後は約 15 秒ぶんずつ文字になります）');
  assert.strictEqual(emptyOf(l), '発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）');
  l.fire('onMeetingUpdate', LIVE(LOCAL(null, { firstSec: 20 }))); await l.drain();
  assert.strictEqual(tailOf(l), '聞き取り中…（最初は約 20 秒ぶん、その後は約 30 秒ぶんずつ文字になります）');
  assert.strictEqual(emptyOf(l), '発言を待っています…（最初の結果は開始から 30 秒〜1 分ほどで表示されます）');
  l.fire('onMeetingUpdate', LIVE(LOCAL(null, { firstSec: 20, slow: true }))); await l.drain();
  assert.strictEqual(emptyOf(l), '発言を待っています…');
  assert.strictEqual(tailOf(l), '音声を残しています（会議の後で文字起こしします）');
  const seg = [{ id: 's1', atMs: 0, durationMs: 8000, text: '本日の議題です。' }];
  l.fire('onMeetingUpdate', LIVE(LOCAL(null, { lastTextAt: T0 - 1000 }), { segments: seg })); await l.drain();
  assert.strictEqual(tailOf(l), '聞き取り中…（約 30 秒ごとに文字になります）');
  assert.strictEqual(emptyOf(l), null);
  // firstSec の無い答え（古い main）は今の字
  l.fire('onMeetingUpdate', LIVE({ route: 'local', lastTextAt: null, segSec: 30, problem: null })); await l.drain();
  assert.strictEqual(tailOf(l), '聞き取り中…（約 30 秒ごとに文字になります）');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// ---------------------------------------------------------------- main（mainrun の場面）
test('FM-1: PC の中の会議の始めは準備を待たない（録音バーの始めの合図・区間の受け付けは準備の前）。状態の stt.eng は starting', SCENE, async () => {
  const r = await S.local();
  assert.strictEqual(r.start && r.start.ok, true);
  assert.strictEqual(r.readyAtStart, false, '前提: 会議を始めた時にもう準備ができていた');
  assert.deepStrictEqual([...new Set(firstOf(r))], [8], JSON.stringify(r.overlay));
  assert.strictEqual(r.s1.eng && r.s1.eng.st, 'starting', JSON.stringify(r.s1));
  assert.strictEqual(r.pendingWhileStarting, 1, '準備の前に区間を受けていない');
  assert.strictEqual(r.s2.eng && r.s2.eng.st, 'starting', JSON.stringify(r.s2));
});
test('FM-2: 準備ができると stt.eng が ready（今のプロセスの GPU の印）。2つ目の会議は始めから ready。最初の字の後は eng を付けない', SCENE, async () => {
  const r = await S.local();
  assert.deepStrictEqual(engSeq(r.seenFirst).slice(0, 2), ['starting', 'ready gpu'], JSON.stringify(r.seenFirst));
  const last = r.seenFirst[r.seenFirst.length - 1];
  assert.strictEqual(typeof last.lastTextAt, 'number', JSON.stringify(last));
  assert.strictEqual(last.eng, undefined, '最初の字の後も eng を付けている');
  assert.strictEqual(r.m2.eng && r.m2.eng.st, 'ready', JSON.stringify(r.m2));
  assert.strictEqual(r.m2.eng.calc, 'gpu');
  assert.deepStrictEqual(prepOf(r.log), ['ready gpu', 'ready gpu'], JSON.stringify(r.prep));
  const [g, c, f] = await Promise.all([S.gpu(), S.cpu(), S.initfail()]);
  assert.deepStrictEqual([g.stt.eng, c.stt.eng, f.stt.eng].map((e) => e && `${e.st} ${e.calc}${e.gpuFail ? '!' : ''}`), ['ready gpu', 'ready cpu', 'ready cpu!']);
});
test('FM-3: 準備の答えが会議を止めた後（締めの途中）に来ても、その会議の様子と記録を書き換えない', SCENE, async () => {
  const r = await S.stale();
  assert.strictEqual(r.a0.eng && r.a0.eng.st, 'starting', JSON.stringify(r.a0));
  assert.strictEqual(r.stateAfter, 'meeting-finalizing', '前提: 締めの途中でない');
  assert.strictEqual(r.aAfter && r.aAfter.eng && r.aAfter.eng.st, 'starting', JSON.stringify(r.aAfter));
  assert.deepStrictEqual(r.prepA, [], '止めた会議に準備の行を書いた');
  assert.strictEqual(r.b.eng && r.b.eng.st, 'ready', JSON.stringify(r.b));
  assert.deepStrictEqual(prepOf(r.log), ['ready gpu']);
});
test('FM-4: 録音バーへの firstSegSec は 8（PC の中・クラウド）。遅い PC・この起動の印が CPU だけの会議は 20。stt.firstSec と記録の1行が同じ', SCENE, async () => {
  const [plain, cloud, slow, cpu, initfail, gpu] = await Promise.all([S.plain(), S.cloud(), S.slow(), S.cpu(), S.initfail(), S.gpu()]);
  assert.deepStrictEqual(firstOf(plain), [8], JSON.stringify(plain.overlaySent));
  assert.deepStrictEqual(firstOf(cloud), [8], JSON.stringify(cloud.overlaySent));
  assert.deepStrictEqual(cloud.overlaySent.filter((x) => x && typeof x === 'object').map((x) => x.segmentSec), [15]);
  assert.deepStrictEqual(firstOf(slow), [20], JSON.stringify(slow.overlaySent));
  assert.deepStrictEqual(firstOf(cpu), [20]);
  assert.deepStrictEqual(firstOf(initfail), [20]);
  assert.deepStrictEqual(firstOf(gpu), [8]);
  for (const [o, n] of [[plain, 8], [cloud, 8], [slow, 20]]) {
    assert.deepStrictEqual(o.engineLog.filter((l) => l.startsWith('文字起こしの状態: 最初の区間')), [`文字起こしの状態: 最初の区間 ${n} 秒`]);
    assert.strictEqual(o.sttSeen[0].firstSec, n, JSON.stringify(o.sttSeen[0]));
  }
  assert.strictEqual(cpu.stt.firstSec, 20);
  assert.strictEqual(gpu.stt.firstSec, 8);
  assert.ok(cpu.log.includes('文字起こしの状態: 最初の区間 20 秒'), JSON.stringify(cpu.log));
  // 「最初の区間」の行は今の「区切り N 秒」の行の後（今の行は変えない）
  const i = plain.engineLog.findIndex((l) => /^文字起こしの状態: 区切り \d+ 秒（long・理由 start）$/.test(l));
  assert.ok(i >= 0 && plain.engineLog[i + 1] === '文字起こしの状態: 最初の区間 8 秒', JSON.stringify(plain.engineLog));
});
test('FM-5: 準備できない理由の符号（exit・missing・busy）と「文字起こしの準備: failed <符号>」の行。start・port・timeout は ensureEngineReady の4か所と startEngine で置く', SCENE, async () => {
  const [exit, missing, busy] = await Promise.all([S.exit(), S.missing(), S.busy()]);
  for (const [o, code] of [[exit, 'exit'], [missing, 'missing'], [busy, 'busy']]) {
    assert.strictEqual(o.start && o.start.ok, true, `${code}: ${JSON.stringify(o.start)}`);
    assert.strictEqual(o.stt.eng && o.stt.eng.st, 'failed', `${code}: ${JSON.stringify(o.stt)}`);
    assert.strictEqual(o.stt.eng.code, code, JSON.stringify(o.stt));
    assert.ok(prepOf(o.log).includes(`failed ${code}`), `${code}: ${JSON.stringify(o.prep)}`);
  }
  // 戻り値は今の真偽のまま。符号は startEngine（missing・busy・start）と ensureEngineReady の4か所（start・exit・port・timeout）で置く
  for (const s of ["eng.readyFail = 'missing'", "eng.readyFail = 'busy'", "eng.readyFail = 'start'", "noteEngSettle(eng, false, eng.readyFail || 'start')",
    "noteEngSettle(eng, false, 'port')", "noteEngSettle(eng, false, 'timeout')", "noteEngSettle(eng, false, eng.readyFail || 'exit')"]) assert.ok(MAIN.includes(s), s);
});
test('FM-6: 1つの流れの会議で、最初の短い区間が「音のある空」でも止まりの数えに入れない（PC の中 8＋30＋30 秒・クラウド 8＋15×3 秒より前に帯が出ない）。区間は控える', SCENE, async () => {
  const [l2, l3, c3, c4] = await Promise.all([S.stallLocal2(), S.stallLocal3(), S.stallCloud3(), S.stallCloud4()]);
  assert.ok(!l2.engineLog.includes(STALL), `PC の中の2区間で止まりの帯: ${JSON.stringify(l2.engineLog)}`);
  assert.ok(l3.engineLog.includes(STALL), `PC の中の3区間で止まりの帯が出ない: ${JSON.stringify(l3.engineLog)}`);
  assert.ok(!c3.engineLog.includes(STALL), `クラウドの3区間で止まりの帯: ${JSON.stringify(c3.engineLog)}`);
  assert.ok(c4.engineLog.includes(STALL), `クラウドの4区間で止まりの帯が出ない: ${JSON.stringify(c4.engineLog)}`);
  // 止まりで戻した区間は最初の区間も含む（控えている）
  assert.match(l3.engineLog.find((l) => l.startsWith('文字起こしの状態: 止まっているかもしれない')) || '', /音のある空の区間 3）$/);
  assert.match(c4.engineLog.find((l) => l.startsWith('文字起こしの状態: 止まっているかもしれない')) || '', /音のある空の区間 4）$/);
});
test('FM-7: クラウドの会議に stt.eng が無い（区間が PC に落ちて準備ができても、見込みがクラウドなら作らない）。中継へ新しい要求を出さない', SCENE, async () => {
  const [cloud, fall] = await Promise.all([S.cloud(), S.cloudFall()]);
  assert.ok(cloud.sttSeen.length > 0);
  assert.deepStrictEqual(cloud.sttSeen.filter((s) => s.eng), [], JSON.stringify(cloud.sttSeen));
  assert.ok(fall.engineLog.some((l) => /この区間は PC で文字起こしします/.test(l)), `前提: PC に落ちていない ${JSON.stringify(fall.engineLog)}`);
  assert.ok(fall.engineLog.some((l) => /^文字起こしエンジン: 準備ができました/.test(l)), '前提: PC のエンジンの準備ができていない');
  assert.deepStrictEqual(fall.sttSeen.filter((s) => s.eng), [], JSON.stringify(fall.sttSeen));
  assert.deepStrictEqual(prepOf(cloud.engineLog).concat(prepOf(fall.engineLog)), []);
  // 中継へ新しい要求を出さない: 会議の始めの合図（overlay:start）から最初の区間の要求までの間に、中継への要求が無い（第1d回 A-5 のまま）
  for (const o of [cloud, fall]) {
    const i = o.order.indexOf('overlay:start');
    const j = o.order.findIndex((x, k) => k > i && x.startsWith('relay ') );
    assert.ok(i >= 0 && j > i, JSON.stringify(o.order));
    assert.ok(o.order.slice(i + 1, j).every((x) => !x.startsWith('relay ')), JSON.stringify(o.order));
  }
});
test('FM-10: warmWhisper がクラウドに決めた会議（区切りの見込みは PC の中）に m.eng を作らない。クラウドの会議が PC の側になった後の準備の終わりで m.eng ができる', SCENE, async () => {
  const [w, f] = await Promise.all([S.warmCloud(), S.cloudFallLong()]);
  assert.strictEqual(w.start2 && w.start2.ok, true);
  assert.ok(w.log.filter((l) => l === '文字起こしの状態: 区切り 30 秒（long・理由 start）').length >= 1, `前提: 2つ目の会議の見込みが PC の中でない ${JSON.stringify(w.log)}`);
  assert.strictEqual(w.m2.route, 'local', JSON.stringify(w.m2));
  assert.strictEqual(w.m2.eng, undefined, JSON.stringify(w.m2));
  assert.ok(f.engineLog.some((l) => /この区間は PC で文字起こしします/.test(l)));
  assert.deepStrictEqual(engSeq(f.sttSeen), ['ready -'], JSON.stringify(f.sttSeen));
});
test('FM-11: /health の 404 で準備できた古い組・形の行の材料の無い手のパスは印なし（括弧なし）', SCENE, async () => {
  const [h, b] = await Promise.all([S.h404(), S.bare()]);
  for (const o of [h, b]) {
    assert.strictEqual(o.stt.eng && o.stt.eng.st, 'ready', JSON.stringify(o.stt));
    assert.strictEqual(o.stt.eng.calc, '', JSON.stringify(o.stt));
    assert.strictEqual(o.stt.firstSec, 8, '印の無い PC を CPU だけとみなした');
  }
  assert.deepStrictEqual(prepOf(h.log), ['ready']);
});
test('FM-12: できない（timeout）→ できた → 落ちた（exit）→ 起こし直してできた、の順で、様子と記録がいつも最後の様子', SCENE, async () => {
  const r = await S.seq();
  assert.strictEqual(r.s0.eng && r.s0.eng.st, 'starting', JSON.stringify(r.s0));
  assert.strictEqual(r.afterTimeout.eng && `${r.afterTimeout.eng.st} ${r.afterTimeout.eng.code}`, 'failed timeout', JSON.stringify(r.afterTimeout));
  assert.strictEqual(r.listening, true);
  assert.strictEqual(r.afterExit.eng && `${r.afterExit.eng.st} ${r.afterExit.eng.code}`, 'failed exit', JSON.stringify(r.afterExit));
  assert.deepStrictEqual(engSeq(r.seen), ['starting', 'failed timeout', 'ready gpu', 'failed exit', 'ready gpu'], JSON.stringify(r.seen));
  assert.deepStrictEqual(prepOf(r.log), ['failed timeout', 'ready gpu', 'failed exit', 'ready gpu'], JSON.stringify(r.prep));
  assert.strictEqual(typeof r.end.lastTextAt, 'number', JSON.stringify(r.end));
  assert.strictEqual(r.end.eng, undefined);
});
