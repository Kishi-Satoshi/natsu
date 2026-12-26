/*
 * mutate.test.js — 自動の変異確認（第1a回 G3。tools/mutate.js・tools/mutants.js）
 * 本番の変異確認は CI の mutate のジョブが回す（全部の変異で数分）。ここでは小さな見本のリポジトリで道具の決め方を見て、
 * 一覧がどれも今のファイルにちょうど1回当たる（古くなっていない）ことを見る。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../tools/mutate');
const MUTANTS = require('../tools/mutants');
const { jobsOf, stepsOf } = require('./helpers/yml');

const ROOT = path.join(__dirname, '..');
const ADD_SRC = "'use strict';\n// 足す\nmodule.exports = (a, b) => a + b;\n";
const made = [];
test.after(() => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* noop */ } } });
function fixtureRepo({ red = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-変異𠮷-'));
  made.push(root);
  fs.mkdirSync(path.join(root, 'src'));
  fs.mkdirSync(path.join(root, 'test'));
  fs.mkdirSync(path.join(root, 'tools'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fixture","private":true}');
  fs.writeFileSync(path.join(root, 'README.md'), '# 見本\n');   // src・test・tools の外のファイル（写しに無いと元のテストが赤くなる）
  fs.writeFileSync(path.join(root, 'src', 'add.js'), ADD_SRC);
  fs.writeFileSync(path.join(root, 'test', 'add.test.js'),
    `'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert');\nconst fs = require('node:fs');\nconst path = require('node:path');\nconst add = require('../src/add');\ntest('足し算', () => { assert.ok(fs.existsSync(path.join(__dirname, '..', 'README.md'))); assert.strictEqual(add(1, 2), ${red ? 4 : 3}); });\n`);
  return root;
}

test('G3・F10: 変異の一覧は、どれも今のファイルにちょうど1回だけ当たり、id は重ならず、テストのファイルがある', { timeout: 5000 }, () => {
  assert.deepStrictEqual(M.findStale(MUTANTS, (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')), []);
  assert.ok(MUTANTS.length >= 6);
  assert.strictEqual(new Set(MUTANTS.map((m) => m.id)).size, MUTANTS.length);
  for (const m of MUTANTS) {
    assert.ok(m.id && m.why && m.from !== m.to && m.tests.length, m.id);
    assert.ok(m.also === undefined || (Array.isArray(m.also) && m.also.length && m.also.every((x) => x && x.from && x.from !== x.to)), `${m.id}: also`);
    for (const t of m.tests) assert.ok(fs.existsSync(path.join(ROOT, t)), `${m.id}: ${t}`);
  }
});

test('G3: applyMutant はちょうど1回だけ置き換え、0 回や2回なら投げる', { timeout: 5000 }, () => {
  assert.strictEqual(M.applyMutant('a + b', { from: '+', to: '-' }), 'a - b');
  assert.throws(() => M.applyMutant('a + b', { from: '*', to: '/' }));
  assert.throws(() => M.applyMutant('a + b + c', { from: '+', to: '-' }));
});

// 第2a1回 G-3: 離れた2か所を一緒に戻さないと見えない直し（片方だけでは、もう片方が守るので同じ動き）は also に足す。
// also の from も、前の置き換えの後の文字にちょうど1回（当たらなければ古い）
test('G3: also のある変異は、本体の後に also を順に1回ずつ置き換え、どれかが 0 回や2回なら投げて古いと数える', { timeout: 5000 }, () => {
  const m = { from: 'a + b', to: 'a - b', also: [{ from: 'x * y', to: 'x / y' }] };
  assert.strictEqual(M.applyMutant('a + b; x * y', m), 'a - b; x / y');
  assert.throws(() => M.applyMutant('a + b; x + y', m));
  assert.throws(() => M.applyMutant('a + b; x * y; x * y', m));
  assert.deepStrictEqual(M.findStale([{ id: 'ok', file: 'f', ...m }, { id: 'old', file: 'g', ...m }], (f) => (f === 'f' ? 'a + b; x * y' : 'a + b; x + y')), ['old']);
});

test('G3・F10: 小さな見本で、殺される・生き残る・古い（当たらない）変異を見分け、元のファイルは変えない（写しは src・test・tools の外も写す）', { timeout: 20000 }, async () => {
  const root = fixtureRepo();
  const r = await M.runAll({ root, jobs: 1, mutants: [
    { id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], why: '足し算' },
    { id: 'live', file: 'src/add.js', from: '// 足す', to: '// たす', tests: ['test/add.test.js'], why: '注釈だけ（生き残る）' },
    { id: 'old', file: 'src/add.js', from: 'a * b', to: 'a / b', tests: ['test/add.test.js'], why: '無い文字' },
  ] });
  assert.deepStrictEqual(r.map((x) => [x.id, x.status]), [['kill', 'killed'], ['live', 'survived'], ['old', 'stale']]);
  assert.strictEqual(M.exitCodeOf(r), 1);
  assert.strictEqual(M.exitCodeOf(r.filter((x) => x.status === 'killed')), 0);
  assert.strictEqual(fs.readFileSync(path.join(root, 'src', 'add.js'), 'utf8'), ADD_SRC);
});

// 第2a1回 G-3: 場面（mainrun）を使う重いテストのファイルは、赤になるテストの名前だけを回す（pattern は --test-name-pattern に渡す。
// CI の mutate を 20 分に収めるため）。名前に当たらなければ何も走らず「生き残り」に見える（黙って殺したと数えない）
test('G3: pattern のある変異は、その名前のテストだけを回す（当たらない名前なら生き残りに見える）', { timeout: 20000 }, async () => {
  const root = fixtureRepo();
  const r = await M.runAll({ root, jobs: 1, mutants: [
    { id: 'kill-pat', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], pattern: '^足し算$', why: '名前が当たる' },
    { id: 'miss-pat', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], pattern: '^無い名前$', why: '名前が当たらない' },
  ] });
  assert.deepStrictEqual(r.map((x) => [x.id, x.status]), [['kill-pat', 'killed'], ['miss-pat', 'survived']]);
});

test('G3: pattern は正規表現として読め、tests のファイルのどれかのテストの名前に当たる（古くなった名前で黙って生き残らせない）', { timeout: 5000 }, () => {
  const names = (f) => [...fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/\b(?:test|it|describe)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g)].map((x) => x[2].replace(/\\(.)/g, '$1'));
  for (const m of MUTANTS.filter((x) => x.pattern !== undefined)) {
    assert.strictEqual(typeof m.pattern, 'string', m.id);
    const re = new RegExp(m.pattern);
    assert.ok(m.tests.some((f) => names(f).some((n) => re.test(n))), `${m.id}: pattern ${m.pattern} に当たるテストが無い`);
  }
});

// 0.9.0 見た目の直しの CI（run 39491867266）: 元のままの確かめは一覧のテストのほぼ全部（ふだん 100〜130 秒）を1回で走らせるのに、
// 変異1つの見張り（120 秒）と同じ見張りだったので、遅い機械で「元のままで赤（時間切れ）」になり、変異を1つも試さずに止まった。
// 元のままの確かめは自分の見張り（baseTimeoutMs）を持つ。変異1つの見張りは今のまま
test('G3: 元のままの確かめは変異1つの見張り（timeoutMs）でなく、自分の見張り（baseTimeoutMs）で切る', { timeout: 30000 }, async () => {
  const mut = [{ id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], why: 'x' }];
  // 変異1つの見張りより長くかかる元のままの確かめも、元のままの見張りの中なら赤にしない
  const ok = await M.runAll({ root: fixtureRepo(), jobs: 1, timeoutMs: 1, baseTimeoutMs: 20000, mutants: mut });
  assert.ok(!ok.some((x) => x.status === 'baseline-red'), `元のままの確かめを変異1つの見張りで切った: ${JSON.stringify(ok.map((x) => [x.id, x.status, x.timedOut]))}`);
  // 元のままの見張りを越えたら、今どおり「元のままで赤（時間切れ）」で止める
  const late = await M.runAll({ root: fixtureRepo(), jobs: 1, timeoutMs: 20000, baseTimeoutMs: 1, mutants: mut });
  assert.deepStrictEqual(late.map((x) => [x.status, x.timedOut]), [['baseline-red', true]]);
  assert.ok(M.BASE_TIMEOUT_MS >= 4 * 120000, '元のままの見張りの既定が、一覧のテストの全部を走らせる長さに足りない');
});

// 0.16.0 R121（f58b2bb の CI run 43340092360 の mutate-2）: 元のままの確かめが 600 秒で切られ、TAP の末は gate.test.js の1つ前のファイル
// （node --test は終わったファイルの TAP を名前の順に溜めて出す）で、どのファイルが止まっていたかが記録に無かった。ファイルごとの時間と、
// 時間切れのときに走っていたファイルの名前を出す
test('R121: fileTimesOf は報告の道具の行から、終わったファイルの時間（長い順）と、走り始めて終わっていないファイルを取り出す', { timeout: 5000 }, () => {
  const text = ['# natsu-file start test/a.test.js 5', 'ほかの行', '# natsu-file start test/gate.test.js 7', '# natsu-file start test/b.test.js 9',
    '# natsu-file done test/b.test.js 300 291', '# natsu-file done test/a.test.js 1200 1195\r', ''].join('\n');
  assert.deepStrictEqual(M.fileTimesOf(text), { files: [{ file: 'test/a.test.js', ms: 1195 }, { file: 'test/b.test.js', ms: 291 }], running: [{ file: 'test/gate.test.js', at: 7 }] });
  assert.deepStrictEqual(M.fileTimesOf(''), { files: [], running: [] });
  const lines = M.baselineLines({ ms: 600000, limitMs: 600000, timedOut: true, times: M.fileTimesOf(text) });
  assert.match(lines[0], /^元のままの確かめ: 600\.0 秒（見張り 600\.0 秒・ファイル 3）（時間切れ）$/);
  assert.ok(lines.some((l) => /⏱ 走っていたファイル test\/gate\.test\.js（走り始めから 600\.0 秒・終わっていない）/.test(l)), lines.join('\n'));
  assert.ok(lines.indexOf(lines.find((l) => l.includes('test/a.test.js'))) < lines.indexOf(lines.find((l) => l.includes('test/b.test.js'))), '長い順でない');
});
test('R121: 元のままの確かめが時間切れなら、そのとき走っていたファイルの名前を出す（終わったファイルはその時間）。緑なら onBaseline にファイルごとの時間', { timeout: 60000 }, async () => {
  const mut = [{ id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js', 'test/hang.test.js'], why: 'x' }];
  const root = fixtureRepo();
  fs.writeFileSync(path.join(root, 'test', 'hang.test.js'), "'use strict';\nconst test = require('node:test');\ntest('止まる', () => new Promise((r) => setTimeout(r, 15000)));\n");
  const late = await M.runAll({ root, jobs: 1, timeoutMs: 20000, baseTimeoutMs: 6000, mutants: mut });
  assert.deepStrictEqual(late.map((x) => [x.status, x.timedOut]), [['baseline-red', true]]);
  assert.deepStrictEqual(late[0].base.times.running.map((x) => x.file), ['test/hang.test.js'], '走っていたファイルの名前が無い');
  assert.deepStrictEqual(late[0].base.times.files.map((x) => x.file), ['test/add.test.js'], '終わったファイルの時間が無い');
  const text = M.reportLines(late).join('\n');
  assert.match(text, /⏱ 走っていたファイル test\/hang\.test\.js（走り始めから \d+\.\d 秒・終わっていない）/);
  let seen = null;
  const ok = await M.runAll({ root: fixtureRepo(), jobs: 1, mutants: [{ ...mut[0], tests: ['test/add.test.js'] }], onBaseline: (info) => { seen = info; } });
  assert.deepStrictEqual(ok.map((x) => x.status), ['killed']);
  assert.ok(seen && seen.timedOut === false && seen.limitMs === M.BASE_TIMEOUT_MS, '緑の元のままの確かめで onBaseline を呼ばない');
  assert.deepStrictEqual(seen.times.files.map((x) => x.file), ['test/add.test.js']);
  assert.deepStrictEqual(seen.times.running, []);
  assert.match(M.baselineLines(seen).join('\n'), /ファイルごとの時間（長い順）:\n +\d+\.\d 秒 {2}test\/add\.test\.js/);
  // 0.16.0 R121 で意図して 600 → 900 秒（ふだんの元のままの確かめは CI で 400 秒あまり。600 秒では 1.3〜1.5 倍しか残らない: 計画の R121）
  assert.strictEqual(M.BASE_TIMEOUT_MS, 900000, '元のままの見張りが R121 の 900 秒でない');
});

// 0.16.0 R122（rv55 軽い 9）: 元のままの確かめの「最後の出力」（output: 末の 8000 文字）に、ファイルごとの時間の報告の行（# natsu-file）が混ざり、
// 200 のファイルの行で末が埋まって、赤いテストの出力が見えなくなる。報告の行は times にだけ持ち、最後の出力には入れない
test('R122・rv55 軽い 9: 元のままの確かめが赤いとき、最後の出力に # natsu-file の行を入れない（テストの出力は残す。ファイルごとの時間は times に）', { timeout: 20000 }, async () => {
  const r = await M.runAll({ root: fixtureRepo({ red: true }), jobs: 1, mutants: [{ id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], why: 'x' }] });
  assert.deepStrictEqual(r.map((x) => x.status), ['baseline-red']);
  assert.deepStrictEqual(r[0].base.times.files.map((x) => x.file), ['test/add.test.js'], 'ファイルごとの時間が無い（このテストの前提が崩れた）');
  assert.ok(!/# natsu-file /.test(r[0].output), `最後の出力に # natsu-file の行がある: ${r[0].output.split('\n').filter((x) => x.includes('natsu-file')).join(' / ')}`);
  assert.match(r[0].output, /not ok \d+ - 足し算/, '最後の出力に赤いテストの TAP が無い');
  assert.ok(!/# natsu-file /.test(M.reportLines(r).join('\n')), '報告に # natsu-file の行がある');
});

test('G3・F10: 元のテストが赤なら、変異を試さずに止める（何でも「殺した」に見えるため）', { timeout: 20000 }, async () => {
  const r = await M.runAll({ root: fixtureRepo({ red: true }), jobs: 1, mutants: [{ id: 'kill', file: 'src/add.js', from: 'a + b', to: 'a - b', tests: ['test/add.test.js'], why: 'x' }] });
  assert.deepStrictEqual(r.map((x) => x.status), ['baseline-red']);
  assert.strictEqual(M.exitCodeOf(r), 1);
});

// 0.10.0 G-1（決めたこと 117）で意図して変えた: mutate を mutate-1・mutate-2 の2つのジョブに分け、それぞれが --part 1/2・--part 2/2 を回す
// 0.11.0（計画 R22）で意図して変えた: 2/2 のジョブが runner の shutdown signal に当たり続けたので、3つのジョブ（--part k/3）に分けた
// 0.22.3（下書きの通しの CI run 51198643721 で mutate-1 が shutdown signal・mutate-3 が 40 分の時間切れ）で意図して変えた: 4つのジョブ（--part k/4）に分けた
test('ci.yml: mutate-1〜mutate-4 のジョブ（Linux）が node tools/mutate.js --part k/4 を回す（release.yml は ci.yml を呼ぶので、生き残りがあればリリースも止まる）', { timeout: 5000 }, () => {
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const jobs = jobsOf(ci);
  assert.ok(!jobs.mutate, '1つの mutate のジョブが残っている');
  for (const k of [1, 2, 3, 4]) {
    const j = jobs[`mutate-${k}`];
    assert.ok(j, `mutate-${k} のジョブが無い`);
    assert.match(j, /^    runs-on: ubuntu-latest$/m);
    assert.ok(stepsOf(j).some((s) => new RegExp(`^\\s*run: node tools/mutate\\.js --jobs 2 --part ${k}/4$`, 'm').test(s)), `mutate-${k} が --part ${k}/4 を回さない`);
    // CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の決めたこと 2・F318）で意図して変えた: 変異確認は full のとき（リリース・頼んだとき）だけ
    assert.match(j, /^    if: \$\{\{ inputs\.full \}\}$/m, `mutate-${k} が full のときだけになっていない`);
  }
  assert.ok(!jobs['mutate-5'], '5つ目の mutate のジョブがある');
  assert.match(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8'), /^    uses: \.\/\.github\/workflows\/ci\.yml$/m);
});

const IDS_1A = [
  'js-bom', 'js-utf16', 'js-fatal', 'js-busy-ebusy', 'js-read-waits', 'js-shape', 'js-maxbytes', 'js-quarantine-unreadable',
  'js-fsync', 'js-wx', 'js-rename-retry', 'js-tmp-cleanup', 'js-readonly', 'js-same-text',
  'js-prune-ms', 'js-prune-keep', 'js-copy-dedupe', 'js-clean-wav', 'js-timer-throw', 'js-unref', 'js-flush-retry', 'js-discard',
  'st-port-low', 'st-unknown-keep', 'st-builtin-notfalse', 'st-false-like', 'st-allowlist',
  'mn-writeback', 'mn-startup-notice', 'mn-save-warning', 'mn-unreadable-nowrite', 'mn-reread-get', 'mn-reload-one-timer',
  'mn-flush-session-end', 'mn-flush-suspend', 'mn-flush-hide', 'mn-exit-flush', 'mn-temps', 'mn-draft-keep', 'mn-draft-name', 'mn-recovery-quarantine',
  'mn-recovery-retry', 'mn-recovery-rewrite', 'mn-log-reason',   // mn-transcript-notice は第2a1回 M-2b で外した（起動で元の JSON を退けないので、退けた文字起こしの知らせ N17 が無い）
  'sr-index-nofsync', 'sr-page-report', 'sr-transcript-report', 'sr-index-keep', 'up-pkg-no-quarantine', 'ei-unreadable-nowrite',
  'sec-video', 'sec-display-app', 'sec-display45', 'sec-check-video', 'sec-crlf', 'sec-strict-fallback', 'sec-nav', 'sec-open', 'sec-sandbox', 'sec-decode', 'smoke-judge-9',
  'png-paeth', 'png-crc', 'png-tolerance', 'png-alpha', 'shots-missing', 'shots-flaky', 'shots-clock', 'shots-errors', 'shots-date-install',
  'mut-stale', 'mut-copy-all', 'gate-json', 'perf-judge', 'perf-fsync',
];
test('G3: 第1a回の変異が一覧にそろう（計画の「変異確認」の表と同じ id）', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_1A.filter((id) => !ids.has(id)), []);
});

// 第1c回（Task D-1。計画 docs/plans/2026-10-18-1c.md の「変異確認」の表）
const IDS_1C = [
  'on-offline-noask', 'on-401-up', 'on-cache-ok', 'on-cache-ng', 'on-cert', 'on-order-localonly', 'on-order-key',   // on-summary-localonly は 0.10.0 LS-1（D59）で外した
  'stt-redirect', 'stt-429-wait', 'stt-429-long', 'stt-waitcap', 'stt-offline-class', 'stt-400-noprompt',
  'sec-unavailable', 'sec-basic-text', 'sec-reencrypt', 'sec-key-re',
  'cl-strip-prefix', 'cl-strip-case', 'cl-auth-gate', 'cl-no-bare', 'cl-no-persist', 'cl-safe-mode', 'cl-old-version', 'cl-tools-off', 'cl-stdin-cap', 'cl-limit-class', 'cl-reset-at', 'cl-timeout-kill', 'cl-cmd-only', 'cl-cwd',
  'mn-offline-local', 'mn-seg-fallback', 'mn-429-no-local', 'mn-route-count', 'mn-localonly-draft', 'mn-notice-once', 'mn-recovery-keep', 'mn-input-same',
  'mn-warm-local', 'mn-recovery-local-keep', 'mn-recovery-engine-keep', 'mn-key-decrypt',
  'st-claude-cmd', 'ui-localonly-final', 'gate-online',
];
// 0.7.0 U-1（設計書 D5）で、直しそのものが無くなったので外した変異（同意を見ない・同意と URL のキーが無い）
const IDS_1C_RETIRED = ['on-order-consent', 'on-consent-unknown', 'st-consent-ask', 'st-url-https'];
// 第1c回の各タスクの点検で、テストを足して殺した変異（計画の表の外。合流の申し送り）
const IDS_1C_REVIEW = [
  'ui-localonly-reset', 'ui-localonly-cloud', 'mn-status-cloud', 'mn-page-view',
  'on-redirect-up', 'sec-unreadable-set', 'sec-unreadable-remove', 'stt-413', 'cl-out-cap', 'cl-exit-nonzero', 'cl-auth-timeout',
  'mn-ask-no-decrypt', 'mn-announce-localonly', 'mn-localonly-oneway',
];
test('G3: 第1c回の変異が一覧にそろう（計画の「変異確認」の表と同じ id、と点検で足した id。0.7.0 U-1 で外した4つは無い）', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual([...IDS_1C, ...IDS_1C_REVIEW].filter((id) => !ids.has(id)), []);
  assert.deepStrictEqual(IDS_1C_RETIRED.filter((id) => ids.has(id)), []);
});

// 0.7.0 U-1・U-2（計画 docs/plans/2026-10-19-ui07.md の「変異確認」の表）
const IDS_U07 = ['u1-retired-keys',
  'u2-top', 'u2-toggle-system', 'u2-toggle-ime', 'u2-toggle-prevented', 'u2-toggle-revert', 'u2-retake-settings'];
// 第1d回 A-3（RL11）で、直しそのものが無くなったので外した変異: 送り先は OpenAI の固定でなく中継（relayProvider。G-2 の ra-no-direct が受け継ぐ）、
// 経路は鍵でなくログインの札で決める（G-2 の ra-signed-out-probe が受け継ぐ）
const IDS_U07_RETIRED = ['u1-fixed-provider', 'u1-nokey-noprobe'];
test('G3: 0.7.0 U-1・U-2 の変異が一覧にそろう（第1d回 A-3 で外した2つは無い）', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_U07.filter((id) => !ids.has(id)), []);
  assert.deepStrictEqual(IDS_U07_RETIRED.filter((id) => ids.has(id)), []);
});

// 第1d回 A-4（RL10・RL11・F11）で、直しそのものが無くなったので外した変異（上の一覧からも外した）:
//  - PC から OpenAI・Groq へ直に送る道（transcribeCloud・resolveProvider・customBase）を消した: stt-auth-only（札は Authorization だけ、は
//    G-2 の ra-token-header が transcribeRelay で受け継ぐ）・stt-https-only・stt-preset-fixed・stt-403-auth（中継の答えに 403 の分けは無い）
//  - 鍵の確かめ（checkKey・keyErrorKind・CHECK_WAV）と cloud:test-key の文を消した: lf-key-*（10）・lf-key-msg-main・lf-ui-key-msg
//  - 鍵の欄（画面）と鍵の IPC（cloud:*）を消した: ui-key-cleared（コードの欄を空にする ra-ui-code-clear が G-2 で受け継ぐ）・
//    u1-key-openai-only・u1-ui-no-provider・u1-status-openai-only
const IDS_1D_RETIRED = ['stt-auth-only', 'stt-https-only', 'stt-preset-fixed', 'stt-403-auth', 'ui-key-cleared',
  'lf-key-invalid', 'lf-key-scope-retry', 'lf-key-scope-only', 'lf-key-quota', 'lf-key-scope-msg', 'lf-key-silent', 'lf-key-no-hint', 'lf-key-waitcap',
  'lf-key-ratelong', 'lf-key-msg-main', 'lf-ui-key-msg', 'u1-key-openai-only', 'u1-ui-no-provider', 'u1-status-openai-only'];
// 0.10.0 LS-1（D59。要約はオフラインモードの会議も Claude Code。設計書の C10 を要約について取り消した）で、直しそのものが無くなったので外した変異
const GONE_LS1 = ['on-summary-localonly'];
// LS-2（D59。手元の llama の要約の道を外した）で、直しそのものが無くなった変異（上の一覧からも外した）
const GONE_LS2 = ['mn-no-fallback', 'mn-localonly-summary', 'op-sum-text'];
// LS-3（D59。要約のエンジン・文脈長の見積もりを外した）で、直しそのものが無くなった変異
const GONE_LS3 = ['lib-estimate-tokens', 'lib-fold-notes'];
// 0.13.0 ED-6（計画 docs/plans/2026-10-24-130.md の「意図して変えるテスト」。計画は Task G で外すとしたが、ED-6 で直しの行そのものが無くなるので
// 同じ commit で外した: Ruling R27）: 0.11.0 の v-drag-index（落とした所を画面の番号で送る）。落とした所は afterId で送り、ed-drop-index が同じ失敗を見る
const GONE_130 = ['v-drag-index'];
// 0.17.0 第4部（計画 docs/plans/2026-11-13-170.md の「前の答えを替えたので外す前の版の変異（GONE_170）」）: 持ち主の NQ1「編集と表のキーを直す（おすすめ）」で
// 前の版の答え（0.13.0 EQ5 (a)・EQ6 (a)・EQ16 (a)、0.13.1 EQ6）を替えたので、前の形を守る変異を一覧から外した（守っていた所は nx- の行が引き継ぐ）。
// 前の版の IDS（IDS_130・IDS_131）と前の版の計画の表は書き換えず、照らしが飛ばす（GONE_130 と同じ形）。NX の各タスクで外すたびに足す
const GONE_170 = ['ed-enter-type', 'ed-bs-revert', 'edn-merge-kids', 'edn-bs-outdent', 'edn-turn-kids'];
test('G3: 0.10.0 LS-1・LS-2 で外した変異（オフラインモードの会議の要約を手元へ回す・手元の llama の要約の道）は一覧に無い', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual([...GONE_LS1, ...GONE_LS2, ...GONE_LS3, ...GONE_130].filter((id) => ids.has(id)), []);
});

test('G3: 第1d回 A-4 で外した変異（PC から直に送る道・鍵の確かめ・鍵の欄と IPC）は一覧に無い', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_1D_RETIRED.filter((id) => ids.has(id)), []);
});

// 第1b回（Task C-3。計画 docs/plans/2026-10-19-1b.md の「変異確認」の表）。look-sel-line は第1b2回で左の線をやめたので外した（tok-sel-line に置き換え）
const IDS_1B = [
  'ws-path-local', 'ws-min-size', 'ws-int', 'ws-max-edge', 'ws-onscreen', 'ws-visible-min', 'ws-normal-bounds', 'ws-zoom-steps', 'ws-zoom-cap',
  'ws-zoom-jis', 'ws-zoom-keyup', 'ws-sidebar-clamp', 'ws-tab-live', 'ws-tab-shape', 'ws-tab-drop', 'ws-tab-max', 'mw-batch', 'mw-unreadable',
  'mw-broken-keep', 'mw-broken-notice', 'mw-prevent', 'mw-wheel', 'mw-zoom-load', 'mw-maximize', 'mw-ui-validate', 'mw-bg', 'mp-same-state',
  'mp-mark', 'mp-mark-draft', 'mp-mark-page', 'mp-mark-shape', 'mp-suspend', 'mp-suspend-idle', 'mp-resume-hint', 'mp-resume-retry',
  'mp-no-autoresume', 'look-muted', 'look-accent-text', 'look-font', 'look-glass', 'look-radius', 'look-focus-ring', 'look-page-width',
  'ui-side-outside', 'ui-side-clamp', 'ui-side-key', 'ui-side-save', 'ui-tab-ctrl', 'ui-tab-middle', 'ui-tab-dedupe', 'ui-tab-close-next',
  'ui-tab-flush', 'ui-tab-live-nosave', 'ui-tab-restore', 'ui-tab-arrows', 'ui-more-esc', 'ui-more-ime', 'ui-side-ime', 'ui-live-open',
  'ui-live-convert', 'ui-pause-ask', 'ui-pause-key', 'ui-pause-final', 'ui-pausemark', 'ui-resume-note', 'ui-route-split', 'ui-cite-mark',
  'gate-move-ledger', 'shots-retake-overlay', 'shots-overflow', 'shots-zoom', 'mp-suspend-ensure', 'mp-suspend-late', 'look-text-token',
  'look-shadow-blue', 'ui-row-middle', 'gate-ledger-extra',
];
// 第1b回の点検で足した守り（計画「載せ直しで分かったこと」の「C-3 で変異の行にしてよい」）
const IDS_1B_REVIEW = [
  'mp-ask-clear', 'mp-suspend-clear', 'mp-notice-once', 'mw-temps', 'shots-focus-fatal', 'shots-main-overflow', 'shots-main-zoom-fatal',
  'shots-main-zoom', 'shots-main-answers', 'shots-main-probe-app', 'ui-live-bar-only', 'ui-side-touched', 'ui-tabs-touched', 'ui-pause-nopreload',
];
// 第1b2回（計画 docs/plans/2026-10-19-1b2.md の「変異確認」の表。bar-pacts-curid・pal-esc-collapsed は点検で足した行）
const IDS_1B2 = [
  'tok-muted', 'tok-accent', 'tok-accent-text', 'tok-text-2', 'tok-font', 'tok-wordmark', 'tok-sel-line', 'tok-sea', 'tok-scrollbar', 'tok-button',
  'side-oneline', 'side-title', 'side-title-order', 'side-icon', 'side-collapse-focus', 'side-new-label', 'side-all-pages', 'pal-open', 'pal-ctrlp',
  'pal-ctrlp-prevented', 'pal-ctrlp-shift', 'pal-esc-return', 'pal-esc-collapsed', 'pal-arrows', 'pal-ctrl-enter', 'pal-close-after', 'pal-trap',
  'pal-hidden-css', 'pal-chip-refresh', 'pal-closed-query', 'pal-target', 'bar-pacts-place', 'bar-pacts-hidden', 'bar-pacts-hidden-css', 'bar-crumb',
  'bar-pacts-curid', 'bar-regen-menu', 'bar-tab-white', 'pg-card', 'pg-scroll', 'pg-icon', 'pg-nopage', 'pg-pill-order', 'pg-pill-underline',
  'pg-banner', 'pg-ic', 'pg-cite-blue', 'pg-who-green', 'set-title', 'set-h2', 'set-check', 'rec-in-block', 'rec-title-lock', 'rec-title-unlock',
  'rec-stop', 'rec-live-on-css', 'shots-palette', 'shots-palette-retake', 'gate-1b2-ledger', 'gate-1b2-release',
];
// 第1b回の続き Lane F（Claude Code のログイン切れの見分け・本当の確かめ・ログインと入れるボタンの窓の組み立て・鍵の確かめの理由）と第1b2回の直し（fx-*）
const IDS_1B_FIX = [
  'lf-auth-401', 'lf-auth-text', 'lf-auth-case', 'lf-429-limit', 'lf-usage-limit', 'lf-log-facts', 'lf-subtype-list', 'lf-status-range',
  'lf-auth-msg', 'lf-ping-skip', 'lf-ping-gate', 'lf-ping-safe-args', 'lf-ping-handler', 'lf-ping-timeout', 'lf-ui-verified', 'lf-login-env',
  'lf-login-exe-only', 'lf-login-ctrl', 'lf-open-platform', 'lf-open-exit', 'lf-open-busy', 'lf-open-recheck', 'lf-install-visible',
  'lf-ui-install-shown', 'lf-ui-login-shown', 'lf-ui-disable', 'lf-msg-login-button',
  'lf-ping-notfound', 'lf-status-timeout', 'lf-status-overloaded', 'lf-win-quote', 'lf-install-del-env', 'fx-hidden-important', 'fx-hidden-weak',
  'fx-live-pad', 'fx-side-ic', 'fx-side-ic-html', 'fx-pal-grey', 'fx-seg-index', 'fx-seg-index-stale', 'fx-seg-index-first', 'fx-cv', 'fx-cv-clip',
];
test('G3: 第1b回・第1b2回・Lane F と直しの変異が一覧にそろい、第1b2回で消した look-sel-line は無い', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual([...IDS_1B, ...IDS_1B_REVIEW, ...IDS_1B2, ...IDS_1B_FIX].filter((id) => !ids.has(id)), []);
  assert.ok(!ids.has('look-sel-line'), '第1b2回で左の線をやめたのに look-sel-line が残っている');
});

// 第2a1回（Task G-3。計画 docs/plans/2026-10-19-2a1.md の「変異確認」の表。各レーンの点検で足した行を含む）
const IDS_2A1 = [
  'dk-between-order', 'dk-trailing-zero', 'dk-even-width', 'pr-list-entry', 'db-wal', 'db-full', 'db-fk', 'db-secure-delete',
  'db-fts-secure', 'db-strict', 'db-selftest', 'db-newer-ro', 'db-step-immediate', 'db-proto', 'db-role', 'db-tx-dup',
  'db-tx-mismatch', 'db-tx-role', 'db-oplog-same-tx', 'db-tx-required', 'dv-id-shape', 'dv-limit-blocks', 'dv-limit-bytes', 'dv-attrs-reserved',
  'dv-rich-mark', 'dv-rich-link', 'dv-rich-text', 'ops-old', 'db-view-order', 'db-short-mark', 'db-cite-stat', 'db-stale',
  'db-seg-recite', 'db-seg-failed', 'db-route-text', 'db-rev-conflict', 'db-put-create', 'db-hidden-live', 'db-finalize-overwrite', 'db-trash',
  'db-trash-hidden', 'db-purge-oplog', 'db-purge-mark', 'db-hot-index', 'db-rev-blocks', 'db-strip-derived', 'db-dup-result', 'db-begin-no-downgrade',
  'db-recover-keep-done', 'db-settle-keep', 'db-discard-checkpoint', 'ds-short-like', 'ds-codepoints', 'ds-escape', 'ds-quote', 'ds-memo',
  'ds-sep', 'ds-order', 'ds-truncated', 'dm-no-move', 'dm-verify', 'dm-tmp', 'dm-failed-keep', 'dm-count-broken',
  'dm-reimport-new', 'dm-reimport-replace', 'dm-reimport-copy', 'dm-purge-skip', 'dm-fingerprint', 'dm-page-tolerant', 'dm-fix-ids', 'dm-stale-wal',
  'dm-failed-prune', 'dm-fingerprint-migrate', 'dm-reimport-atomic', 'dn-verify', 'dn-close', 'dn-keep-broken', 'dn-no-delete-busy', 'dn-lock',
  'dn-rotate', 'dn-keep-migration', 'dn-prune-purge', 'dn-classify', 'dn-check-unavailable', 'dn-restore-first', 'dn-skip-partial', 'dn-rotate-held',
  'dsv-changed', 'dsv-close', 'dsv-no-remigrate', 'mc-backoff', 'mc-giveup', 'mc-intentional', 'mc-resend', 'mc-port-each-load',
  'mc-no-overlay-port', 'mc-down-rejects', 'mc-send-resend', 'mb-tabs-keep', 'mr-recovery-keep-on-error', 'mc-no-init-store', 'mc-resend-order', 'mc-port-on-restart',
  'mc-db-lost', 'mr-draft-pageid', 'mr-clear-after-ack', 'mr-recover-same-id', 'mr-discard-pending', 'mr-settle-keep', 'mr-no-relay', 'mr-already-clear',
  'mr-empty-draft-purge', 'mr-purge-unsaved', 'mr-bg-finalize', 'mr-skip-finalizing', 'mr-start-no-wait', 'mr-park-recovering', 'mr-recover-chain', 'm1-saveifexists-retry',
  'm1-quit-wait', 'm1-conflict-throw', 'm1-down-not-gone', 'mm-dialog-counts', 'mm-quit-untouched', 'mm-no-snapshot-meeting', 'pp-tx', 'pp-resend-same-tx',
  'pp-reject-read', 'pp-name-check', 'pp-queue-before-port', 'gp-search-budget', 'gp-list-key-rev', 'gp-list-copy', 'gp-search-cache', 'gp-search-first-seg',
  'gp-search-first-block', 'gp-busy-writing',
];
test('G3: 第2a1回の変異が一覧にそろう（計画の「変異確認」の表と同じ id）', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_2A1.filter((id) => !ids.has(id)), []);
});
// 第2a1回の各レーンの点検で、テストを足して殺した変異（計画の表の外。統合の申し送り (a)〜(e)）
const IDS_2A1_REVIEW = [
  'dj-create-summary-error', 'db-actor-main', 'db-readonly-flag', 'db-put-trashed', 'db-insert-pos', 'db-seg-norecite',
  'db-copy-trashed', 'db-recover-trashed', 'db-restore-copy', 'db-restore-done', 'gp-search-group-page', 'gp-list-forget',
];
test('G3: 第2a1回の点検で足した変異も一覧にそろい、IDS_2A1 は計画の「変異確認」の表の id とちょうど同じ', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_2A1_REVIEW.filter((id) => !ids.has(id)), []);
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-19-2a1.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z0-9]+(?:-[a-z0-9]+)+) \|/gm)].map((x) => x[1]);
  assert.deepStrictEqual([...rows].sort(), [...IDS_2A1].sort());
});

// 0.7.0 の前の直し（第2a1回 M-4 の点検で残したこと: 締めの返事を待つ会議を「忙しい」に数える・録音の最中の［今は移さずに終える］）
const IDS_M4_REST = ['m4b-power-finalizing', 'm4b-close-finalizing', 'm4b-confirm-finalizing', 'm4b-quit-after-recording'];
test('G3: 第2a1回 M-4 の残りを直した変異が一覧にそろう', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_M4_REST.filter((id) => !ids.has(id)), []);
});

// 第1d回 W-1・D-1 の独立した点検で、テストを足して殺した変異（計画 docs/plans/2026-10-19-1d.md の「W-1・D-1 の独立した点検（2026-10-19）で足したもの」）。
// W-1・D-1 は 0.7.0 の版で main に入るので、この5つも 0.7.0 で一覧に入れる（計画の表の rl-* は G-2 で足す）
const IDS_1D_REVIEW = ['rl-deploy-api-redirect', 'rl-deploy-health-redirect', 'rl-deploy-run-expr', 'rl-deploy-foreign-action', 'rl-deploy-self-hosted'];
test('G3: 第1d回 W-1・D-1 の点検で足した5つの変異が一覧にそろい、どれも中継の出し方のテストで赤にする', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_1D_REVIEW.filter((id) => !byId.has(id)), []);
  for (const id of IDS_1D_REVIEW) assert.deepStrictEqual(byId.get(id).tests, ['test/relay-deploy.test.js'], id);
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-19-1d.md'), 'utf8');
  for (const id of IDS_1D_REVIEW) assert.ok(plan.includes(`\`${id}\``), `計画に ${id} が無い`);
});

// 第1d回 Task G-2（計画 docs/plans/2026-10-19-1d.md の「変異確認」の表。W・D・A・G の各レーンの直しを1つずつ戻す）
const IDS_1D = [
  'rl-log-fields', 'rl-test-base', 'rl-health-db', 'rl-domain-exact',
  'rl-usage-reserve', 'rl-wav-bytes', 'rl-wav-format', 'rl-wav-rate', 'rl-wav-bits', 'rl-prompt-bytes', 'rl-stt-timeout',
  'rl-blocked', 'rl-model-forced', 'rl-size-cap', 'rl-daily-user',
  'rl-daily-all', 'rl-usage-on-fail', 'rl-upstream-401', 'rl-retry-after', 'rl-deploy-keep', 'rl-deploy-invocation', 'rl-deploy-print', 'rl-deploy-env',
  'ra-login-code', 'ra-login-strict', 'ra-redo-all', 'ra-no-direct', 'ra-secrets-relay-only', 'ra-purge-old', 'ra-logout-local',
  'ra-status-offline', 'ra-401-redo', 'ra-401-forget', 'ra-hold', 'ra-signed-out-probe', 'ra-notice-action', 'rg-direct-host',
  'rg-relay-console', 'ra-seg-online-75', 'ra-seg-flap', 'ra-seg-sticky', 'ra-seg-no-clamp', 'ra-seg-probe-start', 'ra-seg-localonly', 'ra-seg-bp-base',
  'ra-stall-silent', 'ra-stall-n', 'ra-stall-drop-wav', 'ra-problem-sticky', 'ra-problem-offline', 'ra-login-clear', 'ra-retry-once', 'ra-retry-localonly',
  'ra-discard-keep-quiet', 'ra-finalize-keep-quiet', 'ra-text-no-reset', 'ra-retry-no-pending', 'ra-seg-fail-why', 'ra-memo-scale-floor', 'ra-ui-banner-text', 'ra-ui-stt-live',
  'ra-notify-visible', 'ra-notify-once', 'ra-notify-codes', 'ra-notify-text', 'ra-notify-throw-guard', 'ra-notify-focused', 'ra-restart-recording', 'ra-restart-finalizing',
  'ra-apply-recording', 'ra-tray-late', 'ra-ui-restart-result', 'ra-restart-stops', 'ra-restart-quitting', 'ra-start-quitting',
  // 第1d回 Task G-3（作り替え: Cloudflare Access のログイン。計画の「作り替えの変異」の「足す変異」を「変異確認」の表へ移した 60 個）
  ...IDS_1D_ACCESS_ADDED(),
  // 第1d回 統合（G-4 の前）: W-5 の点検の直しのテストに当てる3つ（exp の境目・access がそろう前の 503・ASCII でないメール）
  'rl-jwt-exp-boundary', 'rl-access-not-ready', 'rl-email-ascii',
  // 0.8.0 の出し直し: Workers は fetch の redirect: 'error' を受けない（鍵の口が 503 certs になった）
  'rl-workers-redirect',
];
// 中継の Access の確かめ（W-5・W-6）・出し方のサービストークン（D-2）・アプリの送り方とログインの窓と cookie（A-10〜A-14）・ゲート（G-3）
function IDS_1D_ACCESS_ADDED() {
  return [
    'rl-jwt-sig', 'rl-jwt-alg', 'rl-jwt-kid', 'rl-jwt-iss', 'rl-jwt-aud', 'rl-jwt-exp', 'rl-jwt-type', 'rl-jwt-service', 'rl-jwt-cookie', 'rl-jwt-ctx-any',
    'rl-jwt-aud-503', 'rl-jwt-kind', 'rl-email-alias', 'rl-certs-cache', 'rl-certs-refetch', 'rl-certs-base', 'rl-certs-timeout', 'rl-certs-inflight',
    'rl-health-open', 'rl-done-csp', 'rl-no-cors', 'rl-schema-drop',
    'rl-deploy-svc-header', 'rl-deploy-svc-host', 'rl-deploy-svc-env', 'rl-deploy-svc-503',
    'ra-no-token-header', 'ra-xrw', 'ra-session-cookies', 'ra-redirect-follow', 'ra-302-login', 'ra-cfray', 'ra-403-server', 'ra-nav-any',
    'ra-cookie-names', 'ra-cookie-host', 'ra-login-persist', 'ra-login-sandbox', 'ra-login-popup', 'ra-login-modal', 'ra-login-me', 'ra-cookie-plain',
    'ra-logout-clear', 'ra-expired-l3', 'ra-denied-l11', 'ra-login-guard', 'ra-login-guard-all', 'ra-login-contents-any', 'ra-login-pin',
    'ra-login-blocked-once', 'ra-restore-unreadable', 'ra-login-race', 'ra-no-autoopen',
    'ra-ui-offline-text', 'ra-ui-localonly-row', 'ra-e2e-cause', 'ra-e2e-code-shape', 'ra-e2e-seg-retry',
    'rg-team-domain', 'rg-access-secret',
  ];
}
// 第1d回の作り替え（Cloudflare Access のログイン）で、直しそのものが無くなったので外した変異（上の IDS_1D と計画の「変異確認」の表からも外した）。
// 外したタスクが理由を書く（計画「作り替え」の「作り替えの変異」の「外す変異」の表）:
//  - ra-token-header（A-11）: 文字起こしの要求に札を入れる道（Authorization: Bearer）が無い。札を見出しに入れない守りは G-3 の ra-no-token-header が受け継ぐ
//  - ra-ui-code-clear（A-12）: 設定のカード「アカウント」に確認コードの欄が無い（コードは Cloudflare のログインの画面で入れる。画面はコードを扱わない）
//  - rl-code-hash・rl-code-ttl・rl-start-email-limit・rl-start-ip-limit・rl-ip-before-domain・rl-blocked-order（W-6）: /auth/start・/auth/verify と
//    確認コードの表（login_codes）が無い（コードは Cloudflare の One-time PIN。10 分・1回だけ・頼み直すと前のコードは使えない）
//  - rl-mail-cap・rl-mail-fail-keep・rl-mail-redirect・rl-mail-timeout（W-6）: Resend のメールの道（relay/mail.mjs）が無い（あとの直し (d)）
//  - rl-verify-attempts・rl-verify-once・rl-verify-atomic（W-6）: 中継でのコードの確かめが無い
//  - rl-token-hash・rl-idle・rl-absolute・rl-revoked（W-6）: 中継の札の表（sessions）が無い（ログインの長さと取り消しは Access の側）
//  （rl-domain-exact・rl-blocked は外さず、W-6 で relay/access.mjs の requireAccess へ移した）
const IDS_1D_ACCESS_RETIRED = ['ra-token-header', 'ra-ui-code-clear',
  'rl-code-hash', 'rl-code-ttl', 'rl-start-email-limit', 'rl-start-ip-limit', 'rl-ip-before-domain', 'rl-blocked-order',
  'rl-mail-cap', 'rl-mail-fail-keep', 'rl-mail-redirect', 'rl-mail-timeout', 'rl-verify-attempts', 'rl-verify-once', 'rl-verify-atomic',
  'rl-token-hash', 'rl-idle', 'rl-absolute', 'rl-revoked'];
test('G3: 第1d回の作り替えで外した変異（IDS_1D_ACCESS_RETIRED）は一覧にも IDS_1D にも無い', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_1D_ACCESS_RETIRED.filter((id) => ids.has(id) || IDS_1D.includes(id)), []);
});
test('G3: 第1d回の変異が一覧にそろい、IDS_1D は計画の「変異確認」の表の id とちょうど同じ（中継・出し方・アプリ・ゲートの直しを1つずつ戻す）', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_1D.filter((id) => !byId.has(id)), []);
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-19-1d.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z0-9]+(?:-[a-z0-9]+)+) \|/gm)].map((x) => x[1]);
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151 を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual([...rows].filter((id) => !GONE_151.includes(id)).sort(), [...IDS_1D].sort());
  // 中継（relay/）と出し方の変異は、Electron の場面を使わない中継のテストで殺す（CI の mutate を短く保つ）。ゲートの変異はゲートのテストで殺す
  for (const id of IDS_1D.filter((x) => x.startsWith('rl-'))) {
    const m = byId.get(id);
    // ヘルプセンター H-10 で意図して変えた: 出し方の共通の部品 tools/lib/cf-api.js（relay-deploy から出した。rl-deploy-print が当たる）も中継の出し方
    assert.ok(/^(relay\/|tools\/relay-deploy\.js$|tools\/lib\/cf-api\.js$|\.github\/workflows\/relay-deploy\.yml$)/.test(m.file), `${id}: ${m.file}`);
    assert.ok(m.tests.every((t) => /^test\/relay-[a-z-]+\.test\.js$/.test(t)), `${id}: ${m.tests}`);
  }
  for (const id of IDS_1D.filter((x) => x.startsWith('rg-'))) assert.deepStrictEqual(byId.get(id).tests, ['test/gate.test.js'], id);
});
// 0.22.3 Task BR-1（計画 docs/plans/2026-12-14-private-report.md の「変異の表」の br-）: バグの報告の中継の分。中継だけの commit を先に main へ
// 入れる（AQPR-13）ので、計画の表（lane/220 にある）が無い枝でも通る形にした: 表があれば、表の br- のうちアプリの側（br-app-*・br-toast-what）を除いた
// 行とちょうど同じかを見る。アプリの側の変異は lane/220 の Task BR-2〜BR-4 で足し、そのときこの照らしを表の全部に広げる
const IDS_BR_RELAY = [
  'br-ready', 'br-repo-regex', 'br-access-any', 'br-unknown-key', 'br-part-bytes', 'br-ctrl', 'br-cr', 'br-private-check', 'br-visibility', 'br-title-email',
  'br-email-tick', 'br-fence', 'br-idem', 'br-busy-expire', 'br-cap-user', 'br-refund', 'br-refund-all', 'br-label-retry', 'br-part-idem', 'br-part-owner',
  'br-slack-escape', 'br-slack-url', 'br-unfurl-media', 'br-slack-fail', 'br-wait-until', 'br-fail-cap', 'br-expiry', 'br-log-email', 'br-redirect',
];
test('G3・BR-1: バグの報告の中継の変異（br-）が一覧にそろい、どれも relay/ に当たり、中継のテストで殺す。計画の表があれば、その中継の行とちょうど同じ', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_BR_RELAY.filter((id) => !byId.has(id)), [], 'IDS_BR_RELAY の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^br-/.test(m.id) && !/^br-(app-|toast-)/.test(m.id) && !IDS_BR_RELAY.includes(m.id)).map((m) => m.id), [], 'IDS_BR_RELAY に無い中継の br- の変異がある');
  for (const id of IDS_BR_RELAY) {
    const m = byId.get(id);
    assert.ok(/^relay\/[a-z-]+\.mjs$/.test(m.file), `${id}: ${m.file}`);
    assert.ok(m.tests.length > 0 && m.tests.every((t) => /^test\/relay-[a-z-]+\.test\.js$/.test(t)), `${id}: ${m.tests}`);
    assert.ok(typeof m.pattern === 'string' && m.pattern.length > 0, `${id}: pattern`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.22.3 BR-1（'), `${id}: why`);
  }
  const planPath = path.join(ROOT, 'docs', 'plans', '2026-12-14-private-report.md');
  if (fs.existsSync(planPath)) {
    const plan = fs.readFileSync(planPath, 'utf8');
    const at = plan.search(/^## 変異の表/m);
    assert.ok(at > 0, '計画の「変異の表」の節が無い');
    const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
    const rows = [...table.matchAll(/^\| `(br-[a-z0-9-]+)` \|/gm)].map((x) => x[1]).filter((id) => !/^br-(app-|toast-)/.test(id));
    assert.deepStrictEqual(rows, IDS_BR_RELAY, 'IDS_BR_RELAY が計画の「変異の表」の中継の br- の行とちょうど同じでない');
  }
});
// 0.22.3 会議の検出（計画 docs/plans/2026-12-21-meetdetect.md の「変異の表」）
test('G3・0.22.3: 会議の検出の変異（md-）は計画の「変異の表」の行とちょうど同じ', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-21-meetdetect.md'), 'utf8');
  const at = plan.search(/^## 変異の表/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| `(md-[a-z0-9-]+)` \|.*\| `([^`]+)` \|$/gm)].map((x) => [x[1], x[2]]);
  assert.ok(rows.length > 20);
  assert.deepStrictEqual(MUTANTS.filter((m) => /^md-/.test(m.id)).map((m) => [m.id, m.tests[0]]), rows);
});
// 0.22.3 Task BR-2〜BR-4（計画 docs/plans/2026-12-14-private-report.md の「変異の表」の br-app-*・br-toast-*）: 上の照らしを計画の表の全部に広げた（アプリの側の行も
// 一覧にそろい、src/ に当たり、アプリの報告のテストで殺す。表に無い足しの br-app-resume-10m は表にも足した: 裁定 BR-R）
const IDS_BR_APP = [
  'br-app-lf', 'br-app-order', 'br-app-split', 'br-app-surrogate', 'br-app-trim', 'br-app-email', 'br-app-login', 'br-app-timeout', 'br-app-busy', 'br-app-cooldown',
  'br-app-partial-file', 'br-app-mainwin', 'br-app-wait', 'br-app-reuse', 'br-toast-what', 'br-app-resume-10m',
];
test('G3・BR-2〜BR-4: バグの報告のアプリの側の変異（br-app-*・br-toast-*）が一覧にそろい、src/ に当たり、アプリの報告のテストで殺す。計画の表の br- の行は中継とアプリの全部とちょうど同じ', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_BR_APP.filter((id) => !byId.has(id)), [], 'IDS_BR_APP の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^br-(app-|toast-)/.test(m.id) && !IDS_BR_APP.includes(m.id)).map((m) => m.id), [], 'IDS_BR_APP に無いアプリの br- の変異がある');
  for (const id of IDS_BR_APP) {
    const m = byId.get(id);
    assert.ok(/^src\/(mainlib|main)\.js$|^src\/renderer\/app\.html$/.test(m.file), `${id}: ${m.file}`);
    assert.ok(m.tests.length > 0 && m.tests.every((t) => /^test\/stage223\.report\.(lib|main|contract)\.test\.js$/.test(t)), `${id}: ${m.tests}`);
    assert.ok(/^0\.22\.3 BR-[234]（/.test(m.why), `${id}: why`);
    if (m.tests.includes('test/stage223.report.main.test.js')) assert.ok(typeof m.pattern === 'string' && m.pattern.length > 0, `${id}: 場面のテストに pattern が無い`);
  }
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-14-private-report.md'), 'utf8');
  const at = plan.search(/^## 変異の表/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| `(br-[a-z0-9-]+)` \|/gm)].map((x) => x[1]);
  assert.deepStrictEqual([...rows].sort(), [...IDS_BR_RELAY, ...IDS_BR_APP].sort(), '計画の「変異の表」の br- の行が一覧の br- とちょうど同じでない');
});
test('G3: 第1d回の作り替え（G-3）で足した 60 個の変異が一覧にそろい、計画の「作り替えの変異」の節には足す表が残っていない（「変異確認」の表へ移した）', { timeout: 5000 }, () => {
  const added = IDS_1D_ACCESS_ADDED();
  assert.strictEqual(added.length, 60);
  assert.strictEqual(new Set(added).size, added.length);
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(added.filter((id) => !byId.has(id)), []);
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-19-1d.md'), 'utf8');
  const at = plan.indexOf('### 作り替えの変異');
  const sec = plan.slice(at, plan.indexOf('\n### ', at + 5));
  assert.ok(at > 0 && sec.length > 100, '計画に「作り替えの変異」の節が無い');
  assert.deepStrictEqual([...sec.matchAll(/^\| ([a-z0-9]+(?:-[a-z0-9]+)+) \|/gm)].map((x) => x[1]), [], '「作り替えの変異」の節に足す表の行が残っている');
  // 重い場面のテスト（Electron の場面を起こすファイル）は、赤になるテストの名前だけを回す（CI の mutate を短く保つ）
  for (const id of added) {
    const m = byId.get(id);
    if (m.tests.some((t) => /stage1d\.(main|ipc|app|seg|status|restart)\.test\.js$|transcribe\.e2e\.test\.js$/.test(t))) assert.ok(m.pattern, `${id}: pattern が無い`);
  }
});

// ヘルプセンター H-11: ヘルプの直しを1つずつ戻す変異（計画 docs/plans/2026-10-20-help.md の「変異確認」の表。H-12 の分は 0.9.2 の IDS_092 の i-help-*）
const IDS_HELP = [
  'hp-escape-lt', 'hp-escape-quote', 'hp-raw-html', 'hp-link-scheme', 'hp-anchor', 'hp-nest', 'hp-inline-style', 'hp-label', 'hp-search-nfkc',
  'hp-gate-require', 'hp-gate-ready', 'hp-gate-readonly', 'hp-gate-nostore', 'hp-gate-set', 'hp-gate-csp', 'hp-gate-need',
  'hp-gate-why-team', 'hp-gate-why-aud', 'hp-gate-why-domains', 'hp-gate-why-log', 'hp-gate-why-page', 'hp-gate-why-word', 'hp-gate-why-access',
  'hp-gate-why-assets', 'hp-gate-why-redirect', 'hp-gate-why-error', 'hp-gate-why-errname', 'hp-gate-why-method',
  'hp-deploy-leak', 'hp-deploy-old', 'hp-deploy-stale', 'hp-deploy-index', 'hp-deploy-wait', 'hp-deploy-keep', 'hp-deploy-rwf', 'hp-deploy-nocreate', 'hp-relay-skip-help',
];
test('G3: ヘルプセンターの変異が一覧にそろい、IDS_HELP は計画 docs/plans/2026-10-20-help.md の「変異確認」の表の id とちょうど同じ', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_HELP.filter((id) => !byId.has(id)), []);
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-20-help.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z0-9]+(?:-[a-z0-9]+)+) \| `([^`]+)` \| [^|]+ \| ([^\n]+) \|$/gm)];
  assert.deepStrictEqual(rows.map((x) => x[1]).sort(), [...IDS_HELP].sort());
  // 表の「当てるファイル」と「赤になるテスト」が一覧と同じ（ヘルプの変異は Electron の場面を使わない help-*・relay-deploy のテストで殺す）
  for (const [, id, file, tests] of rows) {
    const m = byId.get(id);
    assert.strictEqual(m.file, file, id);
    assert.deepStrictEqual([...m.tests].sort(), [...tests.matchAll(/`([^`]+)`/g)].map((x) => x[1]).sort(), id);
  }
  // H-12 の分（アプリの入口）はまだ無い（0.9.0 の U-4 と一緒に H-12 が足す）
  assert.deepStrictEqual(MUTANTS.filter((m) => /^hp-app-/.test(m.id)).map((m) => m.id), []);
});

// help-dads（計画 docs/plans/2026-10-23-help-dads.md の「変異確認」の表）: ヘルプセンターの DADS の直しを1つずつ戻す変異。
// タスクを作るたびに足し、HD-7 で表の全部とちょうど同じにそろえた（HD-6 の答えの分 5 つを含む 24。HD-8 で 1 つ足して 25）
const IDS_HELP_DADS = [
  'hd-link-color', 'hd-link-underline', 'hd-link-visited', 'hd-hover-media', 'hd-search-border', 'hd-grey-muted',   // hd-link-dark は help-light HL-1 で外した（GONE_HL）
  'hd-focus-ring', 'hd-toc-pad',   // hd-focus-dark も同じ
  'hd-rem-body', 'hd-crumbs-size', 'hd-tap-narrow',
  'hd-font-sans',
  'hd-status-count', 'hd-status-cap', 'hd-status-error', 'hd-status-clear', 'hd-status-markup',
  'hd-crumb-current',
  'hd-rows-left',
  'hd-table-region',
  'hd-gate-main',
  'hd-onpage-h2',
  'hd-term-note',
  'hd-search-option',
  'hd-forced-search', 'hd-toc-scrollpad',
  'hd-search-short',
  'hd-table-resize', 'hd-table-name',
  'hd-relay-openai',
  'hd-open-done',
  'hd-toc-move', 'hd-toc-back',
  'hd-search-focusout', 'hd-results-tabindex',
  'hd-results-wide',
  'hd-kbd-size', 'hd-font-scale',
  'hd-open-bad',
  'hd-search-scroll',
  'hd-toc-refocus',
  'hd-search-reopen', 'hd-list-mousedown',
  'hd-results-gutter', 'hd-top-gutter',
  'hd-search-ime', 'hd-search-ime229',
  'hd-search-reopen-plain',
  'hd-pre-tabindex',
];
// help-light HL-1（計画 docs/plans/2026-10-27-help-light.md）で暗い版を外したので、直しそのものが無くなった変異（暗い版のリンクと輪）。
// help-dads の計画の表には記録として残るが、一覧と IDS_HELP_DADS からは外した
const GONE_HL = ['hd-link-dark', 'hd-focus-dark'];
test('G3: help-light HL-1 で外した変異（暗い版のリンクと輪）は一覧に無い', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(GONE_HL.filter((id) => ids.has(id) || IDS_HELP_DADS.includes(id)), []);
});
test('G3: help-dads の変異が一覧にそろい、IDS_HELP_DADS は計画 docs/plans/2026-10-23-help-dads.md の「変異確認」の表の id（help-light で外した GONE_HL を除く）とちょうど同じで、当てるファイルと赤になるテストが表と同じ。hd- の変異は IDS_HELP_DADS にある', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_HELP_DADS.filter((id) => !byId.has(id)), [], 'IDS_HELP_DADS の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_HELP_DADS).size, IDS_HELP_DADS.length, 'IDS_HELP_DADS に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^hd-/.test(m.id) && !IDS_HELP_DADS.includes(m.id)).map((m) => m.id), [], 'IDS_HELP_DADS に無い hd- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-23-help-dads.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| (hd-[a-z0-9-]+) \| `([^`]+)` \| [^|]+ \| ([^\n]+) \|$/gm)].filter((x) => !GONE_HL.includes(x[1]));
  assert.strictEqual(rows.length, IDS_HELP_DADS.length, '計画の表の行の数（GONE_HL を除く）と IDS_HELP_DADS の数');
  assert.strictEqual(new Set(rows.map((x) => x[1])).size, rows.length, '計画の表に重なり');
  const ids = rows.map((x) => x[1]);
  assert.deepStrictEqual(IDS_HELP_DADS.filter((id) => !ids.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual(ids.filter((id) => !IDS_HELP_DADS.includes(id)), [], 'IDS_HELP_DADS に無い計画の「変異確認」の表の行（作っていない変異）');
  for (const [, id, file, tests] of rows) {
    const m = byId.get(id);
    assert.strictEqual(m.file, file, id);
    assert.deepStrictEqual([...m.tests].sort(), [...tests.matchAll(/`([^`]+)`/g)].map((x) => x[1]).sort(), id);
    assert.ok(m.why.startsWith('help-dads HD-'), `${id}: why`);
  }
});

// help-relnotes（計画 docs/plans/2026-10-23-help-relnotes.md の「変異確認」の表）: ヘルプセンターのリリースノートの直しを1つずつ戻す変異。
// RN-7 で表の全部（16）とちょうど同じにそろえた（多くも少なくもない）
const IDS_HELP_RELNOTES = [
  'hrn-heading-space', 'hrn-body-same',
  'hrn-order', 'hrn-date-real', 'hrn-undated', 'hrn-render', 'hrn-line',
  'hrn-page-date', 'hrn-home-card', 'hrn-onpage-scroll', 'hrn-no-labels', 'hrn-public-check', 'hrn-no-search',
  'hrn-deploy-after-release', 'hrn-deploy-paths', 'hrn-toc-row',
  'hrn-redeploy-continue', 'hrn-redeploy-if', 'hrn-installer-actions', 'hrn-email-tld', 'hrn-path-case', 'hrn-path-placeholder', 'hrn-id-prefix', 'hrn-table-prefix', 'hrn-dup-id', 'hrn-toc-h-44',
  'hrn-anchor-shown',
];
test('G3: help-relnotes の変異が一覧にそろい、IDS_HELP_RELNOTES は計画 docs/plans/2026-10-23-help-relnotes.md の「変異確認」の表とちょうど同じ（RN-7）で、当てるファイルと赤になるテストが表と同じ。hrn- の変異は IDS_HELP_RELNOTES にある', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_HELP_RELNOTES.filter((id) => !byId.has(id)), [], 'IDS_HELP_RELNOTES の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_HELP_RELNOTES).size, IDS_HELP_RELNOTES.length, 'IDS_HELP_RELNOTES に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^hrn-/.test(m.id) && !IDS_HELP_RELNOTES.includes(m.id)).map((m) => m.id), [], 'IDS_HELP_RELNOTES に無い hrn- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-23-help-relnotes.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| (hrn-[a-z0-9-]+) \| `([^`]+)` \| [^|]+ \| ([^\n]+) \|$/gm)];
  assert.ok(rows.length >= 16, '計画の表が読めない');
  const ids = rows.map((x) => x[1]);
  assert.strictEqual(new Set(ids).size, ids.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_HELP_RELNOTES.filter((id) => !ids.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual(IDS_HELP_RELNOTES, ids, 'IDS_HELP_RELNOTES が計画の表（行の順）とちょうど同じでない');
  for (const [, id, file, tests] of rows) {
    const m = byId.get(id);
    assert.strictEqual(m.file, file, id);
    assert.deepStrictEqual([...m.tests].sort(), [...tests.matchAll(/`([^`]+)`/g)].map((x) => x[1]).sort(), id);
    assert.ok(m.why.startsWith('help-relnotes RN-'), `${id}: why`);
  }
});

// help-light（計画 docs/plans/2026-10-27-help-light.md の「変異」）: ヘルプセンターを明るい版だけにした直しを1つずつ戻す変異。
// 当てるファイルと赤になるテストを決めた表で持つ（多くも少なくもない。hl- の変異はここにある）
const IDS_HELP_LIGHT = {
  'hl-dark-tokens': ['help/assets/help.css', 'test/help-build.test.js'],
  'hl-color-scheme': ['help/assets/help.css', 'test/help-build.test.js'],
  'hl-gate-dark': ['relay/help-gate.mjs', 'test/help-gate.test.js'],
};
test('G3: help-light の変異が一覧にそろい、IDS_HELP_LIGHT とちょうど同じ（当てるファイルと赤になるテストも同じ）。hl- の変異は IDS_HELP_LIGHT にある', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(MUTANTS.filter((m) => /^hl-/.test(m.id)).map((m) => m.id).sort(), Object.keys(IDS_HELP_LIGHT).sort());
  for (const [id, [file, t]] of Object.entries(IDS_HELP_LIGHT)) {
    const m = byId.get(id);
    assert.strictEqual(m.file, file, id);
    assert.deepStrictEqual(m.tests, [t], id);
    assert.ok(m.why.startsWith('help-light HL-'), `${id}: why`);
  }
});

// help-overview（計画 docs/plans/2026-10-27-help-overview.md）: ヘルプの全体像の記事と画面の写真・図の直しを1つずつ戻す変異。
// 当てるファイルと赤になるテストを決めた表で持つ（多くも少なくもない。ho- の変異はここにある）
const IDS_HELP_OVERVIEW = {
  'ho-from-sha': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-pixels': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-stray': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-dark': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-size': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-embed': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-figure-check': ['tools/help-appshots.js', 'test/help-content.test.js'],
  'ho-img-width': ['help/assets/help.css', 'test/help-content.test.js'],
  'ho-diagram-text': ['help/assets/diagrams/overview-flow.svg', 'test/help-content.test.js'],
  'ho-overview-first': ['help/site.json', 'test/help-content.test.js'],
  'ho-featured-first': ['help/site.json', 'test/help-content.test.js'],
  'ho-explain-count': ['help/articles/start/overview.md', 'test/help-content.test.js'],
  'ho-article-figure': ['help/articles/start/login.md', 'test/help-content.test.js'],
  'ho-start-second': ['help/site.json', 'test/help-content.test.js'],
  'ho-featured-start': ['help/site.json', 'test/help-content.test.js'],
  'ho-stub-link': ['help/articles/start/tester-guide.md', 'test/help-content.test.js'],
};
test('G3: help-overview の変異が一覧にそろい、IDS_HELP_OVERVIEW とちょうど同じ（当てるファイルと赤になるテストも同じ）。ho- の変異は IDS_HELP_OVERVIEW にある', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(MUTANTS.filter((m) => /^ho-/.test(m.id)).map((m) => m.id).sort(), Object.keys(IDS_HELP_OVERVIEW).sort());
  for (const [id, [file, t]] of Object.entries(IDS_HELP_OVERVIEW)) {
    const m = byId.get(id);
    assert.strictEqual(m.file, file, id);
    assert.deepStrictEqual(m.tests, [t], id);
    assert.ok(m.why.startsWith('help-overview HO-'), `${id}: why`);
  }
});

// 0.9.0（計画 docs/plans/2026-10-20-090.md の「変異確認」の表）。G-1 は速さの計り直しの4つを入れる。G-2 が残りの全部を足し、
// この並びが計画の表の id とちょうど同じことを見るテストを足す
// 0.9.0（G-1 で perf の6つ、G-2 で計画 docs/plans/2026-10-20-090.md の「変異確認」の表の全部）
const IDS_090 = [
  'op-chosen-manual', 'op-chosen-managed', 'op-chosen-consent', 'op-chosen-fetching', 'op-cloud-likely', 'op-start-refuse', 'op-start-chosen',
  'op-start-cloud', 'op-status-cloud', 'op-kept-wav', 'op-kept-text', 'op-kept-refused', 'op-k1-first', 'op-recover-kept',
  'op-kept-banner', 'op-kept-login', 'op-kept-segfailed', 'op-kept-notify', 'op-kept-notice-text', 'op-start-k1', 'op-public-kept', 'op-auto-retry',
  'op-auto-retry-cap', 'op-auto-retry-stopping', 'op-kept-empty', 'op-summary-wait', 'op-auto-summary', 'op-queue-skip', 'op-watcher',
  'op-watcher-offline', 'op-log-once', 'op-hold-log-once', 'op-watch-engine', 'op-relogin-kick', 'op-localonly-queue',
  'op-localonly-needs', 'op-status-needs', 'op-ui-neutral',
  'op-ui-startup-jump', 'op-ui-signin-account', 'op-ui-fetch-label', 'op-ui-test-hidden', 'op-ui-banner-signin', 'op-ui-notice-signin',
  'op-shots-retake', 'sp-tab-open', 'sp-open-sec', 'sp-esc-hotkey', 'sp-inert', 'sp-focus-back', 'sp-keys-behind', 'sp-restore-settings',
  'sp-winstate-fixed', 'sp-nav-blue', 'sp-sec-show', 'sp-search-nfkc', 'sp-search-esc', 'sp-help-live', 'sp-help-args',
  'sp-section-keep', 'sp-hotkey-tab', 'rp-slot-default', 'rp-nearest-tie', 'rp-migrate-once', 'rp-migrate-display', 'rp-legacy-keep', 'rp-pad',
  'rp-ceil', 'rp-anchor', 'rp-size-repeat', 'rp-snap-write', 'rp-form', 'rp-migrate-startup', 'rp-drag-defer', 'rp-display-keep', 'rp-move-fallback',
  'rp-pill-flex', 'rp-shots-watchdog', 'rp-dots-silent', 'rp-dots-five', 'rp-spk-sea', 'rp-spk-hidden', 'rp-warn-sticky', 'rp-title-key',
  'rp-report-once', 'rp-hide-v', 'rp-show-inactive', 'rp-hide-error', 'rp-tray-show', 'rp-hover-poll', 'bn-relay-down', 'bn-accuracy',
  'bn-kept-plain', 'bn-offline-show', 'bn-offline-clear', 'bn-offline-eligible', 'bn-offline-notify', 'bn-offline-relay-clear', 'bn-offline-shown',
  'bn-offline-relay-swap', 'bn-offline-engine', 'perf-recheck-any', 'perf-recheck-all', 'perf-recheck-skip', 'perf-again-tx', 'perf-readback',
  'perf-bench-close',
];
test('PG1: 変異 perf-recheck-any・perf-recheck-all・perf-recheck-skip・perf-again-tx・perf-readback・perf-bench-close が一覧にあり、IDS_090 に入っている', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  for (const id of ['perf-recheck-any', 'perf-recheck-all', 'perf-recheck-skip', 'perf-again-tx', 'perf-readback', 'perf-bench-close']) {
    assert.ok(IDS_090.includes(id), `IDS_090 に ${id} が無い`);
    assert.ok(byId.has(id), `一覧に ${id} が無い`);
    assert.strictEqual(byId.get(id).file, 'tools/perf.js', id);
    assert.deepStrictEqual(byId.get(id).tests, ['test/perf.test.js'], id);
  }
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-20-090.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  for (const id of IDS_090) assert.ok(table.includes(`| ${id} |`), `計画の「変異確認」の表に ${id} が無い`);
});

// 0.10.0 G-1（決めたこと 117）で意図して変えた: 2つのジョブのどちらも 40 分・写しは2つ。0.11.0（R22）で3つのジョブに（どれも 40 分・写しは2つ）
// 0.22.3 で意図して変えた: 4つのジョブ（どれも 40 分・写しは2つ）
// 0.22.3（CI run 51207534735 で mutate-3 が 40 分を越えた）で意図して変えた: どれも 60 分
test('CI: mutate-1〜mutate-4 のジョブの timeout-minutes は 60（0.9.0 の約 99 の変異で 20 分を越える見込み。PG1・決めたこと 37・117。0.22.3 で 60）', { timeout: 5000 }, () => {
  const jobs = jobsOf(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));
  for (const k of [1, 2, 3, 4]) {
    const j = jobs[`mutate-${k}`];
    assert.match(j, /^    timeout-minutes: 60$/m);
    assert.ok(stepsOf(j).some((s) => /^\s*run: node tools\/mutate\.js --jobs 2 --part [1234]\/4$/m.test(s)), '変異確認の写しの数を変えた');
  }
});

// 0.10.0 G-1（決めたこと 117）: 変異の一覧を id の順に並べて交互に分ける純粋な部品。--only と一緒には使わない
test('G-1 決めたこと 117: partOf は全部の id をちょうど1回ずつ2つに分け、同じ一覧なら並びが違っても同じ分け方。形の違う part は投げる', { timeout: 5000 }, () => {
  const ids = MUTANTS.map((m) => m.id);
  const a = M.partOf(ids, '1/2');
  const b = M.partOf(ids, '2/2');
  assert.strictEqual(a.length + b.length, ids.length);
  assert.deepStrictEqual([...a, ...b].sort(), [...ids].sort(), 'どちらにも無い・両方にある id がある');
  assert.ok(Math.abs(a.length - b.length) <= 1, '半分ずつでない');
  assert.deepStrictEqual(M.partOf([...ids].reverse(), '1/2'), a, '一覧の並びで分け方が変わった');
  assert.deepStrictEqual(M.partOf(['c', 'a', 'd', 'b'], '1/2'), ['a', 'c']);
  assert.deepStrictEqual(M.partOf(['c', 'a', 'd', 'b'], '2/2'), ['b', 'd']);
  assert.deepStrictEqual(M.partOf(['b', 'a', 'c'], '1/1'), ['a', 'b', 'c']);
  for (const bad of ['0/2', '3/2', '1/0', '1', 'x/2', '', null, '1/2/3']) assert.throws(() => M.partOf(ids, bad), /part/, String(bad));
  // 0.11.0（R22）: CI は3つに分ける。全部の id がちょうど1回ずつ・数の差は 1 まで
  const three = ['1/3', '2/3', '3/3'].map((p) => M.partOf(ids, p));
  assert.deepStrictEqual(three.flat().sort(), [...ids].sort(), '3つの組のどれにも無い・2つにある id がある');
  assert.ok(Math.max(...three.map((x) => x.length)) - Math.min(...three.map((x) => x.length)) <= 1, '3つに等しく分けていない');
});

// 0.11.0（計画 R22）: 子の Node に記憶の上限（赤のときの報告が大きな木を書き出しても、CI の runner ごと落とさない）
test('0.11.0 R22: mutate.js の子の環境は NODE_OPTIONS に --max-old-space-size（今の NODE_OPTIONS は残す）。NODE_TEST_CONTEXT を消し、場面は1つずつ', { timeout: 5000 }, () => {
  const keep = { o: process.env.NODE_OPTIONS, c: process.env.NODE_TEST_CONTEXT };
  try {
    process.env.NODE_OPTIONS = '--trace-warnings';
    process.env.NODE_TEST_CONTEXT = 'child';
    const env = M.childEnv();
    assert.strictEqual(env.NODE_OPTIONS, `--trace-warnings --max-old-space-size=${M.CHILD_HEAP_MB}`);
    assert.ok(!('NODE_TEST_CONTEXT' in env));
    assert.strictEqual(env.NATSU_SCENE_CONCURRENCY, '1');
    delete process.env.NODE_OPTIONS;
    assert.strictEqual(M.childEnv().NODE_OPTIONS, `--max-old-space-size=${M.CHILD_HEAP_MB}`);
    assert.ok(M.CHILD_HEAP_MB >= 1024 && M.CHILD_HEAP_MB <= 2048, 'CI の runner（7 GB）に写し2つ分が収まる上限');
  } finally {
    if (keep.o === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = keep.o;
    if (keep.c === undefined) delete process.env.NODE_TEST_CONTEXT; else process.env.NODE_TEST_CONTEXT = keep.c;
  }
});

test('G-1 決めたこと 117: mutate.js は --part と --only を一緒に受けない（1 で終わる）。知らない part も 1', { timeout: 20000 }, () => {
  const { spawnSync } = require('node:child_process');
  const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'mutate.js'), ...a], { encoding: 'utf8', timeout: 15000 });
  const both = run('--part', '1/2', '--only', 'js-bom');
  assert.strictEqual(both.status, 1);
  assert.match(both.stderr, /--part と --only/);
  const bad = run('--part', '3/2');
  assert.strictEqual(bad.status, 1);
  assert.match(bad.stderr, /part/);
});

// 0.9.0 の各レーンの点検で足した変異（計画の表の行の場面・lib の分け・点検する人が殺せなかった行に場面を足して殺したもの）
const IDS_090_REVIEW = [
  'op-start-refuse-scene', 'op-recover-kept-lib', 'op-kept-login-scene', 'op-kept-notify-scene', 'op-p1',
  'rv-consent-unreadable', 'rv-kept-banner-clear', 'rv-localonly-exec-guard',
  'op-watch-cloudonly-item', 'op-watch-cloudonly-throw', 'op-finalize-s3',
  'op-ui-startup-await', 'op-ui-chosen-missing', 'sp-showlive-close', 'sp-liveshown-modal', 'op-ui-search-hidden',
  'rp-size-form', 'rp-self-move', 'rp-meeting-error-show', 'rp-hidden-status', 'rp-snap-patch',
];
test('G3: 0.9.0 の変異が一覧にそろい、IDS_090 は計画の「変異確認」の表の id とちょうど同じ（点検で足した変異も一覧にある）', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(IDS_090.filter((id) => !ids.has(id)), [], '計画の表の変異が一覧に無い');
  assert.deepStrictEqual(IDS_090_REVIEW.filter((id) => !ids.has(id)), [], '点検で足した変異が一覧に無い');
  assert.deepStrictEqual(IDS_090_REVIEW.filter((id) => IDS_090.includes(id)), [], '点検で足した変異と計画の表の id が重なる');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-20-090.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = new Set([...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id'));
  // 0.10.0 LS-2 で外した変異（GONE_LS2。op-sum-text）は 0.9.0 の計画の表に残るが、一覧と IDS_090 からは外した
  // 0.15.1 ND-2 で意図して変えた: GONE_151 も同じく除く
  assert.deepStrictEqual([...rows].filter((id) => !GONE_LS2.includes(id) && !GONE_151.includes(id)).sort(), [...IDS_090].sort());
  // 0.9.0 の変異は、どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く
  for (const m of MUTANTS.filter((x) => IDS_090.includes(x.id) || IDS_090_REVIEW.includes(x.id))) {
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${m.id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.length > 8, `${m.id}: why`);
  }
});

// 0.9.1（計画 docs/plans/2026-10-21-091.md の「変異確認」の表。Task Q-6 で全部を入れた）
const IDS_091 = [
  'q-loud-window', 'q-loud-hop', 'q-loud-unreadable', 'q-silent-level', 'q-gate-off', 'q-echo-off', 'q-echo-terms', 'q-echo-sample', 'q-echo-join',
  'q-echo-tail', 'q-echo-tail-min', 'q-repeat-two', 'q-repeat-quiet', 'q-echo-stall', 'q-quiet-ask',
  'q-quiet-grace', 'q-quiet-speech', 'q-quiet-keep', 'q-quiet-off', 'q-quiet-wall', 'q-quiet-paused', 'q-quiet-resume', 'q-quiet-failed',
  'q-quiet-empty-loud', 'q-quiet-stopping', 'q-quiet-stop-close', 'q-quiet-note-close', 'q-recover-silent-route', 'q-trim', 'q-trim-end',
  'q-done-notice', 'q-setting-pick', 'q-ui-keep',
];
test('G3: 0.9.1 の変異が一覧にそろい、IDS_091 は計画の「変異確認」の表の id とちょうど同じ。どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_091.filter((id) => !byId.has(id)), [], '計画の表の変異が一覧に無い');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-21-091.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151 を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual([...rows].filter((id) => !GONE_151.includes(id)).sort(), [...IDS_091].sort());
  for (const id of IDS_091) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.9.1 '), `${id}: why`);
  }
});

// 0.9.2（計画 docs/plans/2026-10-21-092.md の「変異確認」の表）: ヘルプの口・ⓘ の吹き出し・検索・説明の直しを1つずつ戻す変異
const IDS_092 = [
  'i-help-url-arg', 'i-help-allow', 'i-help-list', 'i-help-preload', 'i-help-live', 'i-help-nav-args',
  'i-pop-article', 'i-pop-link-live', 'i-pop-esc', 'i-pop-esc-focus', 'i-pop-search-esc', 'i-pop-one', 'i-pop-aria', 'i-pop-toggle', 'i-pop-outside',
  'i-pop-inside', 'i-pop-sec', 'i-pop-clamp', 'i-pop-flip', 'i-pop-width', 'i-pop-height', 'i-pop-scroll', 'i-search-pop', 'i-search-hit', 'i-search-lead',
  'i-search-css', 'i-desc-alt', 'i-warn-hidden', 'i-check-label',
];
test('G3: 0.9.2 の変異が一覧にそろい、IDS_092 は計画の「変異確認」の表の id とちょうど同じ。どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_092.filter((id) => !byId.has(id)), [], '計画の表の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^i-/.test(m.id) && !IDS_092.includes(m.id)).map((m) => m.id), [], 'IDS_092 に無い i- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-21-092.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.deepStrictEqual([...rows].sort(), [...IDS_092].sort());
  for (const id of IDS_092) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.9.2 '), `${id}: why`);
  }
});

// 0.9.3（計画 docs/plans/2026-10-22-093.md の「変異確認」の表）: 会議の検出（見張り・判断・パネル・設定）・音の波・名前の付け直し（D54）の直しを1つずつ戻す変異
const IDS_093 = [
  'm-self', 'm-stop-zero', 'm-stale', 'm-catalog', 'm-twice', 'm-once', 'm-rejoin', 'm-busy', 'm-pending', 'm-mute', 'm-release', 'm-timeout',
  'm-hover', 'm-focus', 'm-protect', 'm-bounds', 'm-start-busy', 'm-start-show', 'm-start-tray', 'm-theme', 'm-theme-live', 'm-sub-label',
  'm-type-sel', 'm-pconly', 'm-notion', 'm-mute-arg', 'm-log-name', 'm-csp', 'm-media', 'm-watch-busy', 'm-backoff', 'm-giveup', 'm-watch-off',
  'm-apps-kind', 'd-save', 'd-mute-patch', 'd-mute-known', 'd-chip-class', 'w-ask-hidden', 'w-ask-raf', 'w-ask-pause', 'w-level-raw', 'w-clamp', 'w-warn',
  'w-silent', 'w-stale', 'w-paused', 'w-reduced', 'w-tail-seg', 'w-tail-paused', 'w-tail-align', 'r-button', 'r-notice', 'r-section', 'r-act', 'r-key', 'r-help',
  'r-nav-width', 'r-pill', 'r-pill-look', 'r-title-off', 'r-local-update',
];
test('G3: 0.9.3 の変異が一覧にそろい、IDS_093 は計画の「変異確認」の表の id とちょうど同じ。どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_093.filter((id) => !byId.has(id)), [], '計画の表の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^[mwrd]-/.test(m.id) && !IDS_093.includes(m.id)).map((m) => m.id), [], 'IDS_093 に無い m-・w-・r-・d- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-22-093.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.deepStrictEqual([...rows].sort(), [...IDS_093].sort());
  for (const id of IDS_093) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.9.3 '), `${id}: why`);
  }
});

// 0.9.4（計画 docs/plans/2026-10-22-094.md の「変異確認」の表）: 文字起こしの安定化（音声を失わない・遅い PC・PC への要求・文・区切り・中継）の直しを1つずつ戻す変異。
// タスクごとに足す（S-8 で表とちょうど同じにする）。足した分は表の id で、表の頭の文字（ka・pc・lt・wd・sg・rx・bm・ci・dt・wv・pb・rn）の変異は全部ここにある
const IDS_094 = [
  'pc-floor', 'pc-two', 'pc-big', 'pc-backlog', 'pc-sticky', 'pc-model', 'pc-ttl', 'lt-timeout', 'lt-cap', 'sg-cloud-grow', 'sg-transient', 'sg-hold', 'sg-hold-reset',
  'lt-fetch', 'lt-destroy', 'lt-restart', 'wd-late-text', 'wd-down-text', 'wd-late-banner', 'ka-live-late', 'ka-live-down',
  'ka-recover-late', 'ka-recover-error', 'ka-held-retry', 'ka-old-queue', 'ka-skip-wav', 'ka-skip-auto', 'ka-rec-busy',
  'rx-buffer', 'rx-cl-cap', 'rx-head', 'rx-count', 'rx-refund', 'rx-sec', 'rx-compat', 'rx-fixed', 'rx-fields', 'rx-keys',
  'pc-proc', 'pc-relay-local', 'pc-local-only', 'pc-cloud', 'sg-hold-health',
  'ci-noon', 'pc-after-local',
  'dt-say-dedupe', 'dt-rejoin', 'dt-why', 'dt-count', 'dt-trigger',
  'wv-weights', 'wv-same-phase', 'wv-silent', 'wv-bar-reduced', 'wv-page-dots', 'wv-page-blue',
  'pb-okm', 'pb-spk-flash', 'pb-fade', 'pb-done-sound', 'pb-db-notice',
  'rn-secs', 'rn-notice', 'rn-offline-text',
  'pc-help-slow', 'pc-late-screen',
];
test('G3・0.9.4 S-8: 0.9.4 の変異が一覧にそろい、IDS_094 は計画の「変異確認」の表の id とちょうど同じ。どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_094.filter((id) => !byId.has(id)), [], '計画の表の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/.test(m.id) && !IDS_094.includes(m.id)).map((m) => m.id), [], 'IDS_094 に無い 0.9.4 の頭の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-22-094.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.deepStrictEqual(IDS_094.filter((id) => !rows.includes(id)), [], '計画の表に無い id');
  // 0.9.4 S-8 で意図して足した: IDS_094 は計画の「変異確認」の表とちょうど同じ（表の id は全部 IDS_094 にある）
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151 を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual(rows.filter((id) => !IDS_094.includes(id) && !GONE_151.includes(id)), [], 'IDS_094 に無い表の id');
  assert.strictEqual(rows.filter((id) => !GONE_151.includes(id)).length, IDS_094.length, '表の行の数が IDS_094 と違う');
  assert.strictEqual(new Set(IDS_094).size, IDS_094.length);
  for (const id of IDS_094) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.9.4 '), `${id}: why`);
  }
});

// 0.10.0（計画 docs/plans/2026-10-20-100.md の「変異確認」の表）: MCP の読む道具・議事録のリンク・要約のローカル AI をやめることの直しを1つずつ戻す変異。
// タスクを作るたびに足す（表の全部とちょうど同じにそろえるのは G-1。それまでは「どれも表にある」と「接頭の変異は IDS_100 にある」を見る）
const IDS_100 = [
  'mcp-ro-flag', 'mcp-query-only', 'mcp-lock-check', 'mcp-lock-recheck', 'mcp-lock-stale', 'mcp-close', 'mcp-version', 'mcp-read-code', 'mcp-data-dir-rel',
  'mcp-proto-unsupported', 'mcp-proto-legacy', 'mcp-proto-meta',
  'mcp-stdout-guard', 'mcp-chdir', 'mcp-line-cap', 'mcp-stdin-utf8', 'mcp-eof-drain', 'mcp-log-message',
  'mcp-cap-chars', 'mcp-cap-list', 'mcp-arg-date', 'mcp-ref-strict', 'mcp-oneline', 'mcp-invisible',
  'mcp-pass-window-overlap', 'mcp-pass-window-size', 'mcp-pass-per-meeting', 'mcp-pass-rank', 'mcp-time-order', 'mcp-anchor-order', 'mcp-hit-forge', 'mcp-hit-mark',
  'mcp-pass-short-term', 'mcp-pass-multi-term', 'mcp-pass-failed', 'mcp-pass-dates', 'mcp-pass-types', 'mcp-pass-personal', 'mcp-ref-personal', 'mcp-pass-oneline', 'mcp-pass-quote',
  'mcp-get-listed', 'mcp-ref', 'mcp-transcript-page', 'mcp-failed-text', 'mcp-memo-quote', 'mcp-sections',
  'mcp-multi-cursor', 'mcp-multi-listed', 'mcp-expand-listed', 'mcp-expand-cap', 'mcp-pass-anchor',
  'mcp-pass-visible-sql', 'mcp-pass-df-hidden',
  'pt-target', 'pt-upload',
  'lk-head-css',
  'cfg-keep-others', 'cfg-taken', 'cfg-msix', 'cfg-stale', 'cfg-claude-running',
  'cfg-broken-write', 'cfg-backup', 'cfg-backup-keep', 'cfg-gone',
  'cfg-ui-running', 'cfg-ui-noclaude', 'cfg-ui-unreg', 'cfg-ui-notice', 'cfg-ui-lead',
  'lk-page-copy', 'lk-page-live', 'lk-ref-prefix',
  'lk-multi-order', 'lk-multi-cap', 'lk-multi-clear', 'lk-sel-open', 'lk-sel-range', 'lk-label-claude',
  'nl-parse-quote', 'nl-parse-host', 'nl-open-query', 'nl-open-origin',
  'nl-open-js', 'nl-open-gate',
  'nl-mcp-link', 'nl-mcp-raw',
  'nl-args',
  'nl-argv-dash', 'nl-open-only', 'nl-rate', 'nl-log-id',
  'stl-by',
  'stl-line',
  'mcp-probe-stdout',
  'ls-route-local', 'ls-lock-empty', 'ls-lock-none', 'ls-unlock-made',
  'ls-wait-mark', 'ls-auto-once', 'ls-lock-wait', 'ls-lock-live', 'ls-unlock-refused', 'ls-lock-save', 'ls-auto-refused', 'ls-ui-lock', 'ls-ui-same',
  'ls-manifest-sum', 'ls-install-sum', 'ls-settings-sum',
  'ls-retire-manual', 'ls-retire-whisper', 'ls-retire-busy', 'ls-retire-notice', 'ls-retire-quiet',
  'ls-ship-summarizer', 'ls-note-promise', 'ls-notice-secret',
  'mut-part-sort', 'mut-part-same', 'mut-part-only',
];
test('G3: 0.10.0 の変異が一覧にそろい、IDS_100 はどれも計画の「変異確認」の表にある。mcp-・cfg-・lk-・ls-・stl-・nl-・pt- の変異は IDS_100 にある。どれも決まったテストのファイルを持ち、なぜ戻すと困るかを書く', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_100.filter((id) => !byId.has(id)), [], 'IDS_100 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_100).size, IDS_100.length, 'IDS_100 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(mcp|cfg|lk|ls|stl|nl|pt)-/.test(m.id) && !IDS_100.includes(m.id)).map((m) => m.id), [], 'IDS_100 に無い 0.10.0 の接頭の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-20-100.md'), 'utf8');
  // D60 で計画を分けた（メモの型と打ち合わせの質は 0.11.0・話者は 0.12.0 の計画）。0.10.0 の表は1つ
  const table = plan.slice(plan.indexOf('## 変異確認（直しを1つ戻すと'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length > 50, '計画の表が読めない');
  assert.deepStrictEqual(IDS_100.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  // 0.10.0 G-1: 表の id と IDS_100 はちょうど同じ（表にだけある行は、作っていない変異）
  assert.deepStrictEqual(rows.filter((id) => !IDS_100.includes(id)), [], 'IDS_100 に無い計画の「変異確認」の表の行');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  for (const id of IDS_100) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.10.0 '), `${id}: why`);
  }
});

// 0.10.1（計画 docs/plans/2026-10-23-101.md の「変異確認」の表）: Claude デスクトップの設定の場所・動いている間は書かない・起動のときの書き直しの直しを1つずつ戻す変異。
// タスクを作るたびに足した（Ruling R3）。CD-6 で意図して変えた: IDS_101 は計画の「変異確認」の表の id とちょうど同じ（表にだけある行は、作っていない変異）
const IDS_101 = [
  'cdl-data', 'cdl-data-case', 'cdl-data-name', 'cdl-data-dir', 'cdl-data-order', 'cdl-msix-case',
  'cdl-worst', 'cdl-refuse-last', 'cdl-write-first', 'cdl-verify-all', 'cdl-log-place',
  'cdl-run-register', 'cdl-run-unknown', 'cdl-run-unregister', 'cdl-ui-run-text', 'cdl-ui-run-double',
  'cdl-unk-twice', 'cdl-unk-action', 'cdl-unk-window', 'cdl-unk-clear', 'cdl-unk-log', 'cdl-ui-unk-done',
  'cdl-auto-off', 'cdl-auto-mark', 'cdl-auto-running', 'cdl-auto-unknown', 'cdl-auto-broken', 'cdl-auto-quiet', 'cdl-auto-fallback',
  'cdl-auto-fix-notice', 'cdl-auto-fix-wide',
  'cdl-help-logs',
  // 0.10.1 点検の直し（Ruling R7〜R12）
  'cdl-rollback', 'cdl-stop-first', 'cdl-restore-own', 'cdl-restore-log', 'cdl-restore-report', 'cdl-unreg-mark', 'cdl-has-entry', 'cdl-ui-unreg-entry',
  'cdl-lost-update', 'cdl-verify-untouched', 'cdl-auto-stale-pick', 'cdl-unk-noclaude', 'cdl-refuse-first',
  // 0.10.1 2回目の点検の直し（Ruling R15〜R20）
  'cdl-dry-nowrite', 'cdl-dedupe', 'cdl-bak-keep-new', 'cdl-bak-exist-throw', 'cdl-unreg-marker', 'cdl-unreg-marker-boot', 'cdl-unreg-marker-clear',
  'cdl-rollback-unlink', 'cdl-created-after-plan', 'cdl-has-entry-stale', 'cdl-pre-backup',
  // 0.10.1 3回目の点検の直し（Ruling R21・R22）
  'cdl-restore-tmp-clean', 'cdl-dry-log',
];
test('G3・0.10.1 CD-6: 0.10.1 の変異が一覧にそろい、IDS_101 は計画の「変異確認」の表の id とちょうど同じ。cdl- の変異は IDS_101 にある。どれも決まったテストのファイルを持ち、why が 0.10.1 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_101.filter((id) => !byId.has(id)), [], 'IDS_101 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_101).size, IDS_101.length, 'IDS_101 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^cdl-/.test(m.id) && !IDS_101.includes(m.id)).map((m) => m.id), [], 'IDS_101 に無い cdl- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-23-101.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認（直しを1つ戻すと'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length > 20, '計画の表が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_101.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual(rows.filter((id) => !IDS_101.includes(id)), [], 'IDS_101 に無い計画の「変異確認」の表の行');
  assert.strictEqual(rows.length, IDS_101.length, '表の行の数が IDS_101 と違う');
  for (const id of IDS_101) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.10.1 '), `${id}: why`);
  }
});

// 0.11.0（計画 docs/plans/2026-10-22-110.md の「変異確認」の表）: メモの型・会議の種類・打ち合わせの質の直しを1つずつ戻す変異。
// タスクを作るたびに足した。H-1b（G の前の最後のタスク）で表の全部とちょうど同じにそろえた（表の id の集まりと IDS_110 の集まりが同じ）
const IDS_110 = [
  'mt-default-map', 'mt-untouched', 'mt-label-key', 'mt-undecided-points',
  'mt-echo-same', 'mt-rule-quote', 'mt-closing', 'mt-carry', 'mt-star-rule', 'mt-advice-always', 'mt-fence',
  'mt-memo-cite', 'mt-check-cap', 'mt-preview-mark', 'mt-evidence-preset', 'mt-advice-cite', 'mt-unconf-fold', 'mt-mark-edit',
  'mt-settype-any', 'mt-preset-db', 'mt-live-type', 'mt-finalize-type', 'mt-type-log', 'mt-type-log-cap', 'mt-auto-back',
  'mt-slot-override',
  'qm-sum-trust', 'qm-int-strict', 'qm-missing-fill', 'qm-dup-axis', 'qm-person-line', 'qm-fill-evidence', 'qm-todo-zero', 'qm-view-total', 'qm-personal-off', 'qm-split-all', 'qm-head-strict',
  'qm-default-all',
  'qm-unasked-strip', 'qm-unparsed-note', 'qm-short-skip', 'qm-regen-clear', 'qm-view-dbmade',
  'mt-general-back', 'qm-mcp-general',
  'v-memo-flush', 'v-live-overwrite', 'v-mark-badge', 'v-hint-hide', 'v-legacy-general', 'v-auto-option', 'v-live-tab', 'v-live-focus',
  'v-view-order', 'v-copy-order', 'v-drag-index', 'v-quality-view',
  'v-quality-setting', 'v-title-hint',
  'qm-mcp-view', 'mt-memo-chunk',
  'v5-optgroup',   // 0.11.0 V-5（持ち主の画面の確かめ）
  'rv-unconf-replace', 'rv-unconf-drop',   // 0.11.0 点検の直し 1
  'rv-sub-fold', 'rv-fill-sub',   // 0.11.0 点検の直し 2
  'rv-score-end',   // 0.11.0 点検の直し 3
  'rv-legacy-autotype',   // 0.11.0 点検の直し 4
];
test('G3・0.11.0: 0.11.0 の変異が一覧にそろい、IDS_110 はどれも計画の「変異確認」の表にある。mt-・qm-・v- の変異は IDS_110 にある。どれも決まったテストのファイルを持ち、why が 0.11.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_110.filter((id) => !byId.has(id) && !GONE_130.includes(id)), [], 'IDS_110 の変異が一覧に無い');   // 0.13.0 ED-6: 外した v-drag-index は飛ばす
  assert.strictEqual(new Set(IDS_110).size, IDS_110.length, 'IDS_110 に重なり');
  // 0.11.0 V-5 で意図して変えた: 接頭 v5- も 0.11.0 の変異（点検の直しの rv- は前の版にもある接頭なので、ここでは見ず、表とちょうど同じかで見る）
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(mt|qm|v|v5)-/.test(m.id) && !IDS_110.includes(m.id)).map((m) => m.id), [], 'IDS_110 に無い 0.11.0 の接頭の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-22-110.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認（直しを1つ戻すと'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length > 50, '計画の表が読めない');
  assert.deepStrictEqual(IDS_110.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual([...IDS_110].sort(), [...rows].sort(), 'IDS_110 が計画の「変異確認」の表とちょうど同じでない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  for (const id of IDS_110.filter((x) => !GONE_130.includes(x))) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.11.0 '), `${id}: why`);
  }
});

// 0.11.1 ロゴの差し替え（計画 docs/plans/2026-10-24-logo.md の「変異確認」の表）: 描く道具・新しい絵・画面の中のロゴの直しを1つずつ戻す変異。
// タスクを作るたびに足した（Ruling R3）。LG-6 で意図して変えた: IDS_LOGO は計画の「変異確認」の表の id とちょうど同じ（表の行の順。表にだけある行は、作っていない変異）
const IDS_LOGO = [
  'lg-cubic-order', 'lg-cubic-steps', 'lg-write-atomic',   // LG-1
  'lg-small-back', 'lg-tray-red',   // LG-2
  'lg-side-fill', 'lg-overlay-invert', 'lg-inline-d',   // LG-4
  'lg-feet-line',   // LG-2
  'lg-mcp-png',   // LG-3
  'lg-chromium-max',   // LG-7（Ruling R19）
  'rv-render-rollback', 'rv-render-notfile',   // 点検の直し 1
  'rv-render-made-first',   // 点検の直し 2
];
test('G3・0.11.1 LG-6: ロゴの差し替えの変異が一覧にそろい、IDS_LOGO は計画の「変異確認」の表の id とちょうど同じ（行の順も）。lg- の変異は IDS_LOGO にある。どれも決まったテストのファイルを持ち、why が 0.11.1 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_LOGO.filter((id) => !byId.has(id)), [], 'IDS_LOGO の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_LOGO).size, IDS_LOGO.length, 'IDS_LOGO に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^lg-/.test(m.id) && !IDS_LOGO.includes(m.id)).map((m) => m.id), [], 'IDS_LOGO に無い lg- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-logo.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認（直しを1つ戻すと'), plan.indexOf('## ゲート'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length >= 10, '計画の表が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_LOGO.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual(rows.filter((id) => !IDS_LOGO.includes(id)), [], 'IDS_LOGO に無い計画の「変異確認」の表の行（作っていない変異）');
  assert.deepStrictEqual(IDS_LOGO, rows, 'IDS_LOGO が計画の表（行の順）とちょうど同じでない');
  for (const id of IDS_LOGO) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.11.1 '), `${id}: why`);
  }
});

// 0.12.0（計画 docs/plans/2026-10-22-120.md の「変異確認」の表）: 2つの流れの文字起こしと「自分」「相手」の直しを1つずつ戻す変異。
// タスクを作るたびに足した。最後のタスク（SP-4）で表の全部とちょうど同じにそろえた（「spk- の変異は IDS_120 にある」も見る）
const IDS_120 = [
  'spk-vad-pause', 'spk-vad-idle', 'spk-trim', 'spk-t0', 'spk-clock-sum', 'spk-timeline-order', 'spk-overlap-drop', 'spk-bleed', 'spk-quiet-union',
  'spk-stall-count', 'spk-parts-drift', 'spk-src-trust', 'spk-ipc-validate',   // SP-1
  'spk-final-both', 'spk-cut-seq', 'spk-cut-paused', 'spk-sys-drop-rec', 'spk-vad-meter', 'spk-drop-src', 'spk-src-swap',   // SP-2
  'spk-mic-only-src', 'spk-src-race', 'spk-level-hidden', 'spk-silent-send', 'spk-quiet-drop', 'spk-trim-at', 'spk-backpressure', 'spk-local-gate',
  'spk-tail-stream', 'spk-repeat-stream', 'spk-statelog', 'spk-bleed-loose',   // SP-3a
  'spk-verbose', 'spk-parts-edit', 'spk-parts-after',   // SP-3b
  'spk-mcp-raw', 'spk-app-raw', 'spk-parts-check', 'spk-summary-rule', 'spk-summary-label', 'spk-score-raw', 'spk-ground-raw',   // SP-4
  'rv-final-both', 'rv-final-timeout', 'rv-parts-tail',   // 点検の直し（2026-10-25）
];
test('G3・0.12.0: 0.12.0 の変異が一覧にそろい、IDS_120 は計画の「変異確認」の表の id とちょうど同じ。spk- の変異は IDS_120 にある。どれも決まったテストのファイルを持ち、why が 0.12.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_120.filter((id) => !byId.has(id)), [], 'IDS_120 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_120).size, IDS_120.length, 'IDS_120 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^spk-/.test(m.id) && !IDS_120.includes(m.id)).map((m) => m.id), [], 'IDS_120 に無い spk- の変異がある');
  // 点検の直し（2026-10-25）の変異は rv- で始まり、why が「0.12.0 点検の直し」で始まる（rv- の名前は前の版の点検の変異にもある）
  assert.deepStrictEqual(MUTANTS.filter((m) => /^0\.12\.0 点検の直し/.test(m.why || '') && !IDS_120.includes(m.id)).map((m) => m.id), [], 'IDS_120 に無い 0.12.0 の点検の直しの変異がある');
  assert.ok(IDS_120.filter((id) => !/^spk-/.test(id)).every((id) => /^rv-/.test(id)), 'IDS_120 の点検の直しの変異が rv- で始まらない');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-22-120.md'), 'utf8');
  const table = plan.slice(plan.indexOf('## 変異確認（直しを1つ戻すと'), plan.indexOf('## 取り直す画面（RETAKE）'));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length >= 40, '計画の表が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_120.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual([...IDS_120].sort(), [...rows].sort(), 'IDS_120 が計画の「変異確認」の表とちょうど同じでない');
  for (const id of IDS_120) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.12.0 '), `${id}: why`);
  }
});

// 0.12.1（計画 docs/plans/2026-10-24-121.md の「変異確認」の表）: 会議を出たら止める直しを1つずつ戻す変異。タスクを作るたびに足し（0.10.1 の Ruling R3 と同じ）、
// LV-6 で表の id とちょうど同じにそろえた（表の行の順）
const IDS_121 = [
  'lv-three', 'lv-blip-reset', 'lv-start', 'lv-other-app', 'lv-seen-twice', 'lv-ids', 'lv-ids-browser', 'lv-panel-first', 'lv-no-app', 'lv-lost', 'lv-gap', 'lv-bad-sample',
  'lv-pause', 'lv-setting',   // LV-1
  'lv-watch-meeting', 'lv-watch-leave-off',   // LV-2
  'lv-log-name',   // LV-3
  'lv-statelog',   // LV-2
  'lv-stop-by', 'lv-stop-twice', 'lv-notice', 'lv-notice-once', 'lv-notice-hidden', 'lv-notice-wrong', 'lv-notice-click', 'lv-quiet-wins', 'lv-trim',   // LV-3
  'lv-forget',   // LV-1
  'lv-forget-all',   // LV-3
  'lv-ui-save',   // LV-4
  'lv-help-split',   // LV-5
  'rv-forget-late',   // 点検の直し 1（2026-10-25）
  'rv-help-panel',   // 点検の直し 2
  'rv-page-id-late',   // 点検の直し 3
  'rv-leave-revive',   // 点検の直し 4
];
test('G3・0.12.1 LV-6: 0.12.1 の変異が一覧にそろい、IDS_121 は計画の「変異確認」の表の id とちょうど同じ（行の順・重なり無し・数も同じ）。lv- の変異は IDS_121 にある。どれも決まったテストのファイルを持ち、why が 0.12.1 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_121.filter((id) => !byId.has(id)), [], 'IDS_121 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_121).size, IDS_121.length, 'IDS_121 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^lv-/.test(m.id) && !IDS_121.includes(m.id)).map((m) => m.id), [], 'IDS_121 に無い lv- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-121.md'), 'utf8');
  // 行の頭の見出しだけを探す（LV-6 の手順の文にも同じ字が `…` の中にある）
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異確認」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| ([a-z][a-z0-9-]*) \|/gm)].map((m) => m[1]).filter((id) => id !== 'id');
  assert.ok(rows.length >= 32, '計画の表が読めない');
  // 点検の直し（2026-10-25）の変異は rv- で始まり、why が「0.12.1 点検の直し」で始まる（rv- の名前は前の版の点検の変異にもある）
  assert.deepStrictEqual(MUTANTS.filter((m) => /^0\.12\.1 点検の直し/.test(m.why || '') && !IDS_121.includes(m.id)).map((m) => m.id), [], 'IDS_121 に無い 0.12.1 の点検の直しの変異がある');
  assert.ok(IDS_121.filter((id) => !/^lv-/.test(id)).every((id) => /^rv-/.test(id)), 'IDS_121 の点検の直しの変異が rv- で始まらない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_121.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151 を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual(rows.filter((id) => !IDS_121.includes(id) && !GONE_151.includes(id)), [], 'IDS_121 に無い計画の「変異確認」の表の行（作っていない変異）');
  assert.deepStrictEqual(IDS_121, rows.filter((id) => !GONE_151.includes(id)), 'IDS_121 が計画の表（行の順）とちょうど同じでない');
  for (const id of IDS_121) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.12.1 '), `${id}: why`);
  }
});

// 0.13.0（計画 docs/plans/2026-10-24-130.md の「変異確認」の ed- と rdy- の表）: 録音の前のページ（第2部）と要約の編集（第1部）の直しを1つずつ戻す変異。
// タスクを作るたびに足す（0.10.1 の Ruling R3 と同じ）。全部のタスクの後に、表の 0.13.0 の id（ed- 53・rdy- 24 の 77）とちょうど同じにそろえる
const IDS_130 = [
  // 第2部（rdy-。RDY-1〜RDY-5 で作りながら足し、RDY-6 で計画の rdy- の表の行の順にそろえた）
  'rdy-side-start', 'rdy-side-focus', 'rdy-one-prep', 'rdy-start-toggle', 'rdy-start-busy', 'rdy-guard', 'rdy-prep-draft', 'rdy-prep-db', 'rdy-adopt-memo', 'rdy-adopt-type',
  'rdy-adopt-late', 'rdy-adopt-clear', 'rdy-memo-prep', 'rdy-type-prep', 'rdy-race', 'rdy-pane', 'rdy-replace-ready', 'rdy-write-behind', 'rdy-offline', 'rdy-offline-by', 'rdy-consent-route',
  'rdy-close-confirm', 'rdy-statelog', 'rdy-prep-always', 'rdy-help',
  // 第1部（ed-。ED-1〜ED-8 で作りながら足し、ED-8 で計画の ed- の表の行の順にそろえた）
  'ed-split-surrogate', 'ed-md-midline', 'ed-md-number-text', 'ed-md-zenkaku', 'ed-slash-midword', 'ed-slash-kana', 'ed-slash-zenkaku', 'ed-recent-order',
  'ed-recent-cap', 'ed-recent-check', 'ed-recent-save', 'ed-enter-type', 'ed-empty-enter', 'ed-bs-revert', 'ed-number-restart', 'ed-key-code',
  'ed-md-copy', 'ed-row-redraw', 'ed-type-any', 'ed-level-range', 'ed-bad-offset', 'ed-split-text', 'ed-split-dup', 'ed-split-top', 'ed-split-view', 'ed-merge-caret',
  'ed-merge-divider', 'ed-turn-drop', 'ed-divider-text', 'ed-lock-new', 'ed-split-mark', 'ed-turn-manual', 'ed-head-back', 'ed-move-after', 'ed-old-heading',
  'ed-unknown-type', 'ed-md-level', 'ed-mcp-types', 'ed-view-manual-head', 'ed-split-client', 'ed-split-blur', 'ed-ime-enter', 'ed-ime-md', 'ed-shift-enter',
  'ed-paste-html', 'ed-slash-esc', 'ed-plus-menu', 'ed-save-no-steal', 'ed-drop-index', 'ed-alt-dup', 'ed-grip-menu',
  'ed-zoom-shift0', 'ed-key-scope', 'ed-ctrl-enter', 'ed-help-article', 'ed-regen-ask', 'ed-regen-struct', 'ed-regen-clear', 'ed-regen-noop', 'ed-late-answer',
  // 時計のずれ（clk-。2026-10-27 の持ち主の答え「録音バーとページの両方を直す（おすすめ）」。CLK-1〜CLK-3 で作りながら足す。計画の clk- の表の行の順）
  'clk-resume', 'clk-resume-in-pause', 'clk-pause-subtract', 'clk-one-interval', 'clk-reopen-recheck', 'clk-page-paused',
];
test('G3・0.13.0: 0.13.0 の変異が一覧にそろい、IDS_130 はどれも計画の「変異確認」の表にある。ed-・rdy-・clk- の変異は IDS_130 にある。どれも決まったテストのファイルを持ち、why が 0.13.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_130.filter((id) => !byId.has(id) && !GONE_170.includes(id)), [], 'IDS_130 の変異が一覧に無い');   // 0.17.0 NX-1 で意図して変えた: GONE_170 は飛ばす
  assert.strictEqual(new Set(IDS_130).size, IDS_130.length, 'IDS_130 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(ed|rdy|clk)-/.test(m.id) && !IDS_130.includes(m.id)).map((m) => m.id), [], 'IDS_130 に無い ed-・rdy-・clk- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-130.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異確認」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| ((?:ed|rdy|clk)-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(rows.length, 92, '計画の 0.13.0 の表（ed- 61・rdy- 25・clk- 6）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_130.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  for (const id of IDS_130.filter((x) => !GONE_170.includes(x))) {   // 0.17.0 NX-1 で意図して変えた: GONE_170 は飛ばす
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.13.0 '), `${id}: why`);
  }
});
// 0.13.0 RDY-6: 第2部の変異（rdy-）は、計画の「変異確認」の rdy- の表とちょうど同じ（行の順・24。点検6 で 25）
// 2026-10-26 の持ち主の答え（問1「変異の確かめを足す（おすすめ）」）で意図して変えた: ED-8 の［要約を再生成］の確かめを戻す ed-regen-ask を足して ed- 54・78
// 2026-10-26 の持ち主の答え（点検1「上に空の行を足す（おすすめ）」）で意図して変えた: 文のある行の頭の Enter を戻す ed-split-top を足して ed- 55・79
// 2026-10-26 の持ち主の答え（点検2「見出しに戻したら AI の見出しに戻す（おすすめ）」）で意図して変えた: ed-head-back を足して ed- 56・80
// 2026-10-26 の持ち主の答え（点検4「どんな手直しでも確かめる（おすすめ）」）で意図して変えた: ed-regen-struct・ed-regen-clear を足して ed- 58・82
// 2026-10-26 の持ち主の答え（点検6「書いている間は切り替えない（おすすめ）」）で意図して変えた: rdy-write-behind を足して rdy- 25・83
// 点検5（作り手が決めた。Enter の1回は oplog の1行）で意図して変えた: ed-split-blur を足して ed- 59・84
// 2026-10-27 の持ち主の答え（点検8「見えている上の行の後ろに足す（おすすめ）」）で意図して変えた: ed-split-view を足して ed- 60・85
// 点検の見直し（作り手が決めた。R45。何も変えない命令は印を付けない）で意図して変えた: ed-regen-noop を足して ed- 61・86
// 2026-10-27 の持ち主の答え（【時計のずれ】「録音バーとページの両方を直す（おすすめ）」）で意図して変えた: CLK-1 の clk- 4 を足して 90、CLK-2 の clk-reopen-recheck を足して 91、CLK-3 の clk-page-paused を足して 92
test('G3・0.13.0 ED-8: IDS_130 は計画の「変異確認」の 0.13.0 の表（ed- 61・rdy- 25・clk- 6）とちょうど同じ（ed- も rdy- も clk- も行の順・92）', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-130.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const ed = [...table.matchAll(/^\| (ed-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(ed.length, 61);
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151（ed-esc-meeting）を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual(IDS_130.filter((id) => /^ed-/.test(id)), ed.filter((id) => !GONE_151.includes(id)));
  assert.strictEqual(IDS_130.length, 92 - 1);
});
// 0.13.0 CLK（2026-10-27 の持ち主の答え「録音バーとページの両方を直す（おすすめ）」）: 時計のずれの変異（clk-）は、計画の「変異確認」の clk- の表とちょうど同じ（行の順）
test('G3・0.13.0 CLK: IDS_130 の clk- は計画の「変異確認」の clk- の表とちょうど同じ（行の順・6）', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-130.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (clk-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(rows.length, 6);
  assert.deepStrictEqual(IDS_130.filter((id) => /^clk-/.test(id)), rows);
});
test('G3・0.13.0 RDY-6: IDS_130 の rdy- は計画の「変異確認」の rdy- の表とちょうど同じ（行の順・25）', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-24-130.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (rdy-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(rows.length, 25);
  assert.deepStrictEqual(IDS_130.filter((id) => /^rdy-/.test(id)), rows);
});

// 0.13.1（計画 docs/plans/2026-10-27-131.md の「変異確認」の edn- の表）: 入れ子とトグルの直しを1つずつ戻す変異。タスクを作るたびに足し（0.13.0 の R9・R34 と同じ）、
// NE-5 で表の行の順にそろえる。edn- は 0.13.0 の照らし ^(ed|rdy|clk)- に当たらない（ed の後が - でない）
const IDS_131 = [
  // 0.13.1 NE-5: 計画の「変異確認」の表の行の順にそろえた（上の 18 行は 0.13.0 の計画で承認されたもの・下の 19 行はこの計画で足したもの）
  'edn-tree-read', 'edn-parent-op', 'edn-indent-first', 'edn-indent-type', 'edn-remove-subtree', 'edn-dup-ids',
  'edn-cite-flat', 'edn-action-flat', 'edn-mcp-flat', 'edn-copy-kids', 'edn-number-level', 'edn-merge-kids',
  'edn-turn-kids', 'edn-order-kids', 'edn-open-all', 'edn-visible-skip', 'edn-drop-into', 'edn-tab-exit',
  'edn-put-tree', 'edn-orphan-keep', 'edn-move-one', 'edn-menu-keys', 'edn-split-sibling', 'edn-enter-child',
  'edn-enter-outdent', 'edn-bs-outdent', 'edn-merge-view', 'edn-move-sibling', 'edn-drop-depth', 'edn-open-noedit',
  'edn-open-only', 'edn-open-lock', 'edn-peek', 'edn-divider-kids', 'edn-kids-out', 'edn-ai-head-top',
  'edn-toggle-default',
  'edn-ai-head-toggle',
  'edn-open-flush',
  'edn-open-focus',
  'edn-md-head',
  'edn-mcp-head',
  'edn-open-time',
  'edn-get-once',
  'edn-tog-size',
  'edn-zoom-txt',
  'edn-zoom-wrap',
  'edn-zoom-tail',
];
test('G3・0.13.1: 0.13.1 の変異が一覧にそろい、IDS_131 はどれも計画の「変異確認」の表にある。edn- の変異は IDS_131 にある。どれも決まったテストのファイルを持ち、why が 0.13.1 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_131.filter((id) => !byId.has(id) && !GONE_170.includes(id)), [], 'IDS_131 の変異が一覧に無い');   // 0.17.0 NX で意図して変えた: GONE_170 は飛ばす
  assert.strictEqual(new Set(IDS_131).size, IDS_131.length, 'IDS_131 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^edn-/.test(m.id) && !IDS_131.includes(m.id)).map((m) => m.id), [], 'IDS_131 に無い edn- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-27-131.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異確認」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (edn-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(rows.length, 48, '計画の 0.13.1 の表（edn- 48）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_131.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  for (const id of IDS_131.filter((x) => !GONE_170.includes(x))) {   // 0.17.0 NX で意図して変えた: GONE_170 は飛ばす
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.13.1 '), `${id}: why`);
  }
});
// 0.13.1 NE-5（計画の「変異確認」の IDS_131 の決まり）: 作りながら足した IDS_131 は、計画の表の edn- の id とちょうど同じ（行の順・48）
test('NE-5・G3・0.13.1: IDS_131 は計画の「変異確認」の edn- の表とちょうど同じ（行の順）', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-27-131.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (edn-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.deepStrictEqual(IDS_131, rows);
  assert.strictEqual(IDS_131.length, 48);
});

// 0.13.2（計画 docs/plans/2026-10-28-132.md の「変異確認」の ln- の表）: ログインしていないことに気づける・残った区間が止まらない・パネルの位置・試験の台の
// 直しを1つずつ戻す変異。タスクを作るたびに表の行の順で足し、LN-6 で表とちょうど同じかを見る。ln- は前の版の照らし（^(ed|rdy|clk)-・^edn-・^lg-・^lv- など）に当たらない
const IDS_132 = [
  'ln-harness-final', 'ln-fails-full', 'ln-fails-nested',
  'ln-offline-pc', 'ln-progress-each', 'ln-left-count',
  'ln-ban-order', 'ln-ban-unread', 'ln-ban-offline', 'ln-ban-local', 'ln-ban-signin',
  'ln-ask-boot', 'ln-ask-start', 'ln-ask-offline', 'ln-ask-noblock', 'ln-ask-focus', 'ln-ask-refocus', 'ln-ask-snooze', 'ln-ask-parent', 'ln-ask-card',
  'ln-retry-busy', 'ln-retry-held', 'ln-leave-wait',
  'ln-nudge-bottom', 'ln-nudge-center', 'ln-nudge-workarea', 'ln-nudge-slot', 'ln-nudge-menu-up',
  'ln-force-once',
  'ln-ask-recording',
  'ln-ask-starting',
  'ln-pend-ended',
  'ln-pend-stale',
  'ln-retry-later',
  'ln-harness-delay',
  'ln-nudge-note',
  'ln-fails-yaml',
];
test('G3・0.13.2: 0.13.2 の変異が一覧にそろい、IDS_132 はどれも計画の「変異確認」の表にある。ln- の変異は IDS_132 にある。どれも決まったテストのファイルを持ち、why が 0.13.2 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_132.filter((id) => !byId.has(id)), [], 'IDS_132 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_132).size, IDS_132.length, 'IDS_132 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^ln-/.test(m.id) && !IDS_132.includes(m.id)).map((m) => m.id), [], 'IDS_132 に無い ln- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-28-132.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異確認」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (ln-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  assert.strictEqual(rows.length, 39, '計画の 0.13.2 の表（ln- 39）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_132.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  assert.deepStrictEqual(IDS_132, rows.filter((id) => IDS_132.includes(id)), 'IDS_132 が表の行の順でない');
  for (const id of IDS_132) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.13.2 '), `${id}: why`);
  }
});
// 0.13.2 LN-6（計画の「変異確認」の IDS_132 の決まり）: 作りながら足した IDS_132 は、計画の表の ln- の id とちょうど同じ（行の順・39）
test('LN-6・G3・0.13.2: IDS_132 は計画の「変異確認」の ln- の表とちょうど同じ（行の順・39）。68767ba の一覧に ln で始まる id は無く、前の版の照らしにも 0.14.0 の頭にも当たらない', { timeout: 5000 }, () => {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-28-132.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| (ln-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  // 0.15.1 ND-2 で意図して変えた: 表の行から GONE_151（ln-dict-resume・ln-ask-dict）を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual(IDS_132, rows.filter((id) => !GONE_151.includes(id)));
  assert.strictEqual(IDS_132.length, 39 - 2);
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/]) {
    assert.deepStrictEqual(IDS_132.filter((id) => re.test(id)), [], `${re} に当たる ln- の id`);
  }
});

// 0.14.0（計画 docs/plans/2026-10-26-140.md の「変異確認」の eb-・ek-・mo-・dq- の表）: 飾り・元に戻す・貼り付け・複数の行・近道・NaTsu の中の音声入力・
// メモの行・口述の質の直しを1つずつ戻す変異。タスクを作るたびに表の行の順で足す（EB-1 から。1つの版: BQ12）。頭は前の版の照らしに当たらない
// （mb は 0.9.x の mb-tabs-keep があるので、メモの行は mo: R57）
const IDS_140 = [
  'eb-toggle-mark', 'eb-norm-merge', 'eb-mark-carry', 'eb-nodes-unknown', 'eb-inline-open', 'eb-link-js', 'eb-copy-marks',
  'eb-invert-move', 'eb-invert-trash', 'eb-book-redo', 'eb-book-open',
  // 0.14.0 EB-2（表の行の順に、EB-1 の行の間に入れた）
  'eb-rich-color-any', 'eb-rich-one-color', 'eb-color-replace', 'eb-rich-code-link', 'eb-rich-save', 'eb-rich-text-only', 'eb-merge-rich', 'eb-split-rich',
  'eb-revert-check', 'eb-revert-actor', 'eb-revert-page', 'eb-revert-meta', 'eb-revert-lock', 'eb-step-changed',
  // 0.14.0 EB-3（表の行の順に）
  'eb-step-group', 'eb-type-pause', 'eb-undo-flush', 'eb-undo-literal', 'eb-undo-page', 'eb-undo-scope', 'eb-undo-ime', 'eb-stale-drop', 'eb-regen-clear',
  'eb-regen-flag',
  // 0.14.0 EB-4（表の行の順に）
  'eb-native-bold', 'eb-inline-ime',
  // 0.14.0 EB-5（表の行の順に）
  'eb-bar-focus', 'eb-link-click', 'eb-link-open',
  'eb-link-sender',   // 0.14.0 EB-5 直し（R209）
  'eb-last-color',
  // 0.14.0 EB-6（表の行の順に）
  'eb-innerhtml-gate',
  'eb-revert-view',
  'eb-revert-keys', 'eb-revert-skip', 'eb-revert-memo', 'eb-dup-changed',
  // 0.14.0 EK-1（表の行の順に）
  'ek-html-script', 'ek-html-js-link', 'ek-word-cond', 'ek-word-list', 'ek-paste-colors', 'ek-md-paste', 'ek-plain-lines', 'ek-paste-limit',
  // 0.14.0 EK-2（表の行の順に、EK-1 の行の間に入れた）
  'ek-paste-split',
  // 0.14.0 EK-3（表の行の順に、EK-2 の行の間に入れた）
  'ek-paste-one', 'ek-paste-plain', 'ek-url-link',
  // 0.14.0 EK-2 の続き
  'ek-many-order', 'ek-many-divider',
  // 0.14.0 EK-4（表の行の順に、EK-2 の行の間に入れた）
  'ek-multi-cmd', 'ek-sel-esc', 'ek-sel-exit', 'ek-sel-type', 'ek-sel-busy',
  // 0.14.0 EK-5（表の行の順に、EK-4 の行の後と EK-2 の行の間に入れた）
  'ek-menu-default', 'ek-ctrl-w-live', 'ek-ctrl-w-last', 'ek-shortcut-table',
  // 0.14.0 EK-6（表の行の順に、EK-5 の行の間に入れた）
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「前の版の変異の片付け」）で、画面の NaTsu の中の音声入力の変異（GONE_151）を外した
  'ek-ctrl-w-starting', 'ek-shortcut-131',
  // 0.14.0 EK-2 の続き
  'ek-move-ai-head', 'ek-many-divider-kids', 'ek-paste-top', 'ek-paste-inside',
  'ek-paste-kids', 'ek-md-nest', 'ek-paste-deep-limit',
  'ek-help-article',   // 0.14.0 EK-7 直し（R208）
  // 0.14.0 MB-1（表の行の順に）
  'mo-plain-same', 'mo-from-markup', 'mo-edit-parity', 'mo-doc-limit',
  // 0.14.0 MB-2（表の行の順に、MB-1 の行の間と eb- の行の間に入れた）
  'mo-derive', 'mo-fold', 'mo-mcp-plain', 'mo-text-only', 'mo-template',
  'mo-fit-memo', 'mo-template-rich', 'mo-type-rich',   // 0.14.0 MB-2 直し2（R210）
  // 0.14.0 MB-3（表の行の順に、MB-2 の行の間に入れた）
  'mo-draft-doc', 'mo-live-db', 'mo-live-bad', 'mo-old-draft', 'mo-recover-check', 'mo-prep-adopt',
  // 0.14.0 MB-4（表の行の順に、MB-1〜MB-3 の行の間に入れた）
  'mo-migrate-lazy', 'mo-undo-pane', 'mo-live-undo', 'mo-untouched-plain',
  'mo-heading-marker',
  'mo-order',
  'mo-status-doc',
  'mo-ready-busy', 'mo-grip-tab', 'mo-open-save',
  'mo-setdoc-lock',
  'mo-copy-plain',
  // 0.14.0 DQ-1（表の行の順に。口述の整えの dq-repeat ほか・DQ-1 直しと直し2・DQ-4 直しの dq-guard- は 0.15.1 ND-1 で GONE_151 へ外した）
  'dq-filler-same',
  // 0.14.0 DQ-2（表の行の順に。dq-relay-store は 2026-11-02 の P10 で足した: R192）
  'dq-relay-auth', 'dq-relay-prompt', 'dq-relay-store', 'dq-relay-size', 'dq-relay-cap', 'dq-relay-log',
  'dq-relay-blank',   // 0.14.0 DQ-3 直し2（R202。DQ-2 直しの R199 の変異）
  'dq-relay-mark',   // 0.14.0 DQ-4 直し（R205）
  // 0.14.0 DQ-3（表の行の順に。DQ-1 直しで作った dq-long-send は 0.15.1 ND-1 で GONE_151 へ外した）
  'dq-meeting', 
];
test('G3・0.14.0: 0.14.0 の変異が一覧にそろい、IDS_140 は計画の「変異確認」の表の行とちょうど同じ（行の順）。eb-・ek-・mo-・dq- の変異は IDS_140 にある。どれも決まったテストのファイルを持ち、why が 0.14.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_140.filter((id) => !byId.has(id)), [], 'IDS_140 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_140).size, IDS_140.length, 'IDS_140 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(eb|ek|mo|dq)-/.test(m.id) && !IDS_140.includes(m.id)).map((m) => m.id), [], 'IDS_140 に無い 0.14.0 の頭の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-10-26-140.md'), 'utf8');
  const at = plan.search(/^## 変異確認（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異確認」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  const rows = [...table.matchAll(/^\| ((?:eb|ek|mo|dq)-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
  // 0.14.0 DQ-1 直し（R195）で dq-guard-short・dq-long-send の2行を足した（145 → 147）。DQ-2 で dq-relay-store（R192）を足した（148）
  // 0.14.0 DQ-1 直し2（R198）で dq-guard-half・dq-guard-cp を足した（150）
  // 0.14.0 DQ-3 直し2（R202）で ek-cancel-sender・ek-ime-blur・dq-relay-blank・dq-tidy-reject を足した（154）
  // 0.14.0 DQ-4 直し（R205）で dq-guard-ws・dq-guard-mark・dq-guard-lines-len・dq-relay-mark・dq-lines-ai を足した（159）
  // 0.14.0 EK-6 直し3（R207）で ek-dict-hidden・ek-dict-cancel-proc を足した（161）。EB-5 直し（R209）で eb-link-sender を足した（162）。MB-2 直し2（R210）で mo-fit-memo・mo-template-rich・mo-type-rich を足した（165）
  assert.strictEqual(rows.length, 165, '計画の 0.14.0 の表（eb- 48・ek- 53・mo- 30・dq- 34）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_140.filter((id) => !rows.includes(id)), [], '計画の「変異確認」の表に無い変異');
  // 0.14.0 EK-7 直し（R208）: IDS_140 は表の行とちょうど同じ（行の順）。前は表の行の一部でも通り、表の ek-help-article が変異に無いのを見落とした
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」）で意図して変えた: 表の行から、直しそのものが無くなった GONE_151 を除いて比べる（前の版の計画の表は書き換えない）
  assert.deepStrictEqual(IDS_140, rows.filter((id) => !GONE_151.includes(id)), 'IDS_140 が表の行（GONE_151 を除く）とちょうど同じでない（表の行の変異が無い・行の順でない）');
  // 0.15.0 PH-1（計画 docs/plans/2026-11-03-150.md の「意図して変えるテスト」）で意図して変えた: 0.15.0 の頭（ph・pl）にも当たらない
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(ph|pl)-/]) {
    assert.deepStrictEqual(IDS_140.filter((id) => re.test(id)), [], `${re} に当たる 0.14.0 の id`);
  }
  for (const id of IDS_140) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.14.0 '), `${id}: why`);
  }
});

// 0.15.0（計画 docs/plans/2026-11-03-150.md の「変異の表」の ph-・pl- の表）: ページの階層・白紙のページ・本文の子ページの行・ゴミ箱・検索と MCP（ph-）と、
// ページの見た目（pl-）の直しを1つずつ戻す変異。タスクを作るたびに表の行の順で足した（PH-1 から。1つの版: BQ1）。Task G で表の全部とちょうど同じにそろえた（R78）。頭は前の版の照らしに当たらない
const IDS_150 = [
  // 0.15.0 PH-1（表の行の順に）
  'ph-tree-cycle', 'ph-tree-orphan', 'ph-tree-top-order', 'ph-tree-kid-order', 'ph-desc-self', 'ph-move-self', 'ph-move-cycle',
  'ph-trash-group', 'ph-restore-group', 'ph-visible-closed', 'ph-sibling-key', 'ph-drop-spot', 'ph-ws-tree-id', 'ph-ws-tree-max',
  // 0.15.0 PH-2（表の行の順に）
  'ph-create-id', 'ph-create-kind', 'ph-create-live', 'ph-move-live', 'ph-move-trashed', 'ph-move-top', 'ph-move-same', 'ph-delete-kids',
  'ph-delete-at', 'ph-restore-kids', 'ph-restore-top', 'ph-list-parent', 'ph-list-cache', 'ph-discard-kids', 'ph-trash-heads', 'ph-role',
  // 0.15.0 PH-3（表の行の順に）
  'ph-tree-render', 'ph-tree-save', 'ph-tree-keys', 'ph-tree-reveal', 'ph-drop-esc', 'ph-row-plus', 'ph-sel-visible', 'ph-focus-keep', 'ph-ui-tree',
  // 0.15.0 PH-4（表の行の順に）
  'ph-blank-tabs', 'ph-blank-order', 'ph-blank-badge', 'ph-blank-summarize', 'ph-blank-title', 'ph-blank-focus', 'ph-slash-page',
  // 0.15.0 PH-5（表の行の順に。表では PH-4 の行と PR-1 の行の間）
  'ph-crumb-chain', 'ph-kids-list', 'ph-move-pop-self', 'ph-key-parent', 'ph-new-ime', 'ph-new-live',
  // 0.15.0 PH-6（表の行の順に）
  'ph-delete-count', 'ph-tabs-trash', 'ph-trash-show',
  // 0.15.0 PH-7（表の行の順に）
  'ph-search-path', 'ph-mcp-place', 'ph-mcp-blank',
  // 0.15.0 PR-1（表の行の順に。ph-row-unplaced・ph-row-title は画面の PR-2）
  'ph-row-create', 'ph-row-meeting', 'ph-row-move-in', 'ph-row-move-out', 'ph-row-remove-trash', 'ph-row-remove-kids', 'ph-row-undo', 'ph-row-undo-stale',
  'ph-row-dup', 'ph-row-turn', 'ph-row-paste', 'ph-row-merge', 'ph-row-trash-elsewhere', 'ph-row-restore-place', 'ph-row-order',
  // 0.15.0 PR-2（表の行の順に）
  'ph-row-unplaced', 'ph-row-title',
  // 0.15.0 PL-1（表の行の順に）
  'pl-icon-dict', 'pl-icon-one', 'pl-icon-default', 'pl-find-yomi', 'pl-find-kata', 'pl-recent-max', 'pl-recent-dict',
  // 0.15.0 PL-3（表の行の順に。pl-icon-default は PL-1 の行）
  'pl-icon-sidebar', 'pl-icon-tab', 'pl-icon-crumb', 'pl-pop-esc',
];
// 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: ページごとの見た目を消したので、その7つの変異（GONE_FW）を一覧から外した（0.15.0 の計画の表は記録としてそのまま）
const GONE_FW = ['pl-look-font', 'pl-look-keys', 'pl-look-empty', 'pl-look-leak', 'pl-look-scope', 'pl-look-check', 'pl-look-save'];
// 表の ph-・pl- の行。0.15.0 Task G（R78）で意図して変えた: 前は作ったタスクの行の範囲（BUILT_150）とちょうど同じかを見ていた（R1）。PL-3 で表の 93 行が全部そろったので、表の全部とちょうど同じかを見る
function planRows150() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-03-150.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| ((?:ph|pl)-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
}
test('G3・0.15.0: 0.15.0 の変異が一覧にそろい、IDS_150 は計画の「変異の表」の ph-・pl- の行とちょうど同じ（行の順）。ph-・pl- の変異は IDS_150 にある。どれも決まったテストのファイルを持ち、why が 0.15.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_150.filter((id) => !byId.has(id)), [], 'IDS_150 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_150).size, IDS_150.length, 'IDS_150 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(ph|pl)-/.test(m.id) && !IDS_150.includes(m.id)).map((m) => m.id), [], 'IDS_150 に無い 0.15.0 の頭の変異がある');
  const all = planRows150();
  assert.strictEqual(all.length, 93, '計画の 0.15.0 の表（ph- 75・pl- 18）が読めない');
  assert.strictEqual(new Set(all).size, all.length, '計画の表に重なり');
  assert.deepStrictEqual(GONE_FW.filter((id) => !all.includes(id) || byId.has(id)), [], '外した見た目の変異が表に無いか、一覧に残っている');
  const rows = all.filter((id) => !GONE_FW.includes(id));
  assert.deepStrictEqual(IDS_150.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_150, rows.filter((id) => IDS_150.includes(id)), 'IDS_150 が表の行の順でない');
  assert.deepStrictEqual(IDS_150, rows, 'IDS_150 が計画の「変異の表」の ph-・pl- の行（外した GONE_FW のほか）とちょうど同じでない（行の順）');
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/]) {
    assert.deepStrictEqual(IDS_150.filter((id) => re.test(id)), [], `${re} に当たる 0.15.0 の id`);
  }
  for (const ids of [IDS_132, IDS_140]) assert.deepStrictEqual(ids.filter((id) => /^(ph|pl)-/.test(id)), [], '前の版の IDS に 0.15.0 の頭');
  for (const id of IDS_150) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.15.0 '), `${id}: why`);
  }
});

// 0.16.0（計画 docs/plans/2026-11-04-160.md の「変異の表」の tb-・vw- の行）: データベースの保存の形・命令・純粋な部品（tb-）と、画面と結線（vw-）の
// 直しを1つずつ戻す変異。タスクを作るたびに表の行の順で足す（DS-1 から。1つの版: DQ1）。1つのタスクの行は表の中で続いていないので、作りながらは
// 「表の行の順に並んだ一部」を見て、表の全部とちょうど同じかは Task G で見る（計画の Ruling R1）。Task G の前半で表の全部とちょうど同じにそろえた（R127）。頭は前の版の照らしに当たらない
const IDS_160 = [
  // 0.16.0 DS-1・DS-2・DS-3 で作った行（表の行の順に。R1: 1つのタスクの行は表の中で続いていない）
  'tb-cell-number', 'tb-cell-select', 'tb-cell-url', 'tb-cell-len', 'tb-cell-date', 'tb-cell-readonly', 'tb-convert-num', 'tb-convert-undo',
  'tb-opt-dup', 'tb-col-gone-keep', 'tb-col-title', 'tb-col-max', 'tb-sort-empty', 'tb-sort-select', 'tb-sort-ord', 'tb-filter-andor',
  'tb-filter-depth', 'tb-filter-date', 'tb-agg-filtered', 'tb-group-empty', 'tb-view-norm', 'tb-view-count', 'tb-view-sig', 'tb-row-type',
  'tb-listed-rows', 'tb-isdoc', 'tb-row-read', 'tb-row-rev', 'tb-row-fold', 'tb-row-max', 'tb-row-no', 'tb-cell-op',
  'tb-undo-row-trash', 'tb-undo-stale', 'tb-view-undo', 'tb-move-into-db', 'tb-db-live-parent', 'tb-db-delete-count',
  // 0.16.0 DR-1 で作った行（表の行の順。tb-sub-trash-kids は R98 で tb-sub-keep-kids を改めた）
  'tb-rel-both', 'tb-rel-unlink', 'tb-rel-trash', 'tb-rel-max', 'tb-sub-one-parent', 'tb-sub-cycle', 'tb-sub-trash-kids',
  'tb-inline-row', 'tb-inline-trash', 'tb-inline-meeting', 'tb-linked-keep', 'tb-linked-view-own',   // 0.16.0 DL-1 (1) で作った行
  'tb-search-rows', 'tb-trash-rows',   // 0.16.0 DX-2 で作った行
  'tb-mcp-db-kind', 'tb-mcp-safe',   // 0.16.0 DX-3 で作った行
  'tb-paste-rows', 'tb-paste-convert',
  'tb-paste-max',
  'tb-move-inline-off', 'tb-move-cross-place', 'tb-move-cross-full',   // 0.16.0 DL-1 (1) で作った行
  'tb-mcp-rows-hidden',   // 0.16.0 DX-3 で作った行
  // 0.16.0 DV-1 で作った行
  'vw-window', 'vw-sig', 'vw-ime', 'vw-focus-keep', 'vw-del-readonly', 'vw-ctrl-d', 'vw-undo-key', 'vw-undo-view',
  // 0.16.0 DV-2 で作った行（vw-paste-grid）と DV-3 で作った行（vw-view-save）と DV-4 で作った行（vw-row-props）。表の行の順
  'vw-url-open', 'vw-person-cand', 'vw-view-save', 'vw-row-props',
  'vw-sidebar-rows', 'vw-db-summarize',   // 0.16.0 DX-1 で作った行
  'vw-paste-grid',
  'vw-drag-sidebar-body', 'vw-drag-body-sidebar',   // 0.16.0 DL-1 (2b-2)（R117）で作った行（表の行の順）
  'vw-newpop-db',   // 0.16.0 DX-1 で作った行
  // 0.16.0 DV-3 直し2（rv49 M-c・R95）で足した行（表の末: R87 の写すリンクの1行）
  'vw-ref-kind',
  'tb-row-kids-hide', 'tb-row-move-cycle', 'vw-row-kids-tree',
  'tb-rel-self',   // 0.16.0 R98（M15-2）で表の末に足した行
  'tb-linked-copy', 'tb-linked-tabs', 'tb-db-title-undo',   // 0.16.0 DL-1 (1) で作った行（R104 の DL-1 の行。vw-sub-key・vw-rel-open-key は DL-1 (3)）
  'vw-sub-key', 'vw-rel-open-key',   // 0.16.0 DL-1 (3)（R118）で作った行（表の行の順）
  // 0.16.0 DR-1 直し（rv51 I1・I4・R106）で表の末（R104 の DL-1 の5行の後）に足した行
  'tb-sub-new-parent', 'tb-undo-rel-row', 'tb-undo-rel-max', 'tb-undo-rel-col', 'tb-rel-sig', 'tb-rel-dup', 'tb-rel-col-max', 'tb-rel-self-max', 'tb-sub-col-max',
  // 0.16.0 DR-1 直し2（MQ2・rv51 I2・R108）で表の末に足した行
  'tb-sub-col-keep', 'tb-sub-pair', 'tb-sub-get', 'vw-sub-col-del',
  // 0.16.0 DL-1 (1)（R113）で表の末に足した行
  'tb-linked-sig', 'tb-db-tables',
  'vw-table-own', 'vw-inline-title',   // 0.16.0 DL-1 (2a)（R115）で表の末に足した行
  'vw-linked-views', 'vw-linked-pick', 'vw-linked-mount', 'vw-inline-menu', 'vw-db-tables-note', 'vw-dbview-dup', 'vw-db-page-title',   // 0.16.0 DL-1 (2b)（R116）で表の末に足した行
  'vw-sub-open-cap', 'vw-sub-open-wire',   // 0.16.0 R119 (a)（rv51 M4）で表の末に足した行
  'vw-body-table-drag',   // 0.16.0 R120（rv53 の直し）で表の末に足した行
  'vw-body-arrow-skip',   // 0.16.0 R120 (a)（rv53 I-2）で表の末に足した行
  'vw-load-same', 'vw-reread-own', 'vw-reread-empty', 'vw-undo-body',   // 0.16.0 R120（rv53 I-3・I-4）で表の末に足した行
  'vw-tables-note-count', 'vw-inline-title-empty', 'vw-rel-open-close', 'vw-drop-row-ups',   // 0.16.0 R120（rv53 の軽い 1・2・3・5）で表の末に足した行
  'vw-coladd-auto',   // 0.16.0 R120 (c)（MQ3）で表の末に足した行
  'vw-body-drag-over', 'vw-body-drag-drop', 'vw-title-reload-own', 'vw-load-related',   // 0.16.0 R122（rv55 の重要 1・2・軽い 3）で表の末に足した行
  'vw-rename-db', 'vw-rename-db-reload',   // 0.16.0 R123（0.15.1 を出した main の取り込み）で表の末に足した行
  'vw-side-db-more', 'vw-rename-db-blank', 'vw-body-drag-forget', 'vw-load-same-back',   // 0.16.0 R125（rv56 の直し）で表の末に足した行
  // 0.16.0 R128（取り直しの画面の直し）で表の末に足した行
  'vw-menu-left-clamp', 'vw-menu-flip', 'vw-menu-seen', 'vw-menu-place-after', 'vw-panel-replace', 'vw-pick-replace', 'vw-dbmenu-mitem-css', 'vw-dbinline-paint',
  'vw-shots-cut', 'vw-shots-cut-judge', 'vw-shots-keys-screen',
  // 0.16.0 R129（点検 rv57 の直し）で表の末に足した行
  'vw-menu-measure-again', 'vw-menu-measure-scrollbar', 'vw-menu-width-css', 'vw-pick-width-css', 'vw-panel-width-css', 'vw-menu-spot-side', 'vw-panel-keep-side', 'vw-menu-maxh-reset',
  'vw-pick-grow', 'vw-rel-grow', 'vw-date-grow', 'vw-pick-scroll-css', 'vw-setmenu-place', 'vw-setmenu-replace', 'vw-setmenu-writer-replace', 'vw-rp-pick-place',
  'vw-dbmenu-maxwidth-css', 'vw-dbmenu-ellipsis-css', 'vw-dbmenu-title', 'vw-input-replace', 'vw-relcol-replace', 'vw-gone-replace', 'vw-viewadd-replace',
  'vw-shots-cut-axis', 'vw-shots-cut-margin',
];
function planRows160() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-04-160.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| ((?:tb|vw)-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
}
test('G3・0.16.0: 0.16.0 の変異が一覧にそろい、IDS_160 は計画の「変異の表」の tb-・vw- の行とちょうど同じ（行の順）。tb-・vw- の変異は IDS_160 にある。どれも決まったテストのファイルを持ち、why が 0.16.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_160.filter((id) => !byId.has(id)), [], 'IDS_160 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_160).size, IDS_160.length, 'IDS_160 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(tb|vw)-/.test(m.id) && !IDS_160.includes(m.id)).map((m) => m.id), [], 'IDS_160 に無い 0.16.0 の頭の変異がある');
  const rows = planRows160();
  // 0.16.0 DV-3 直し2（R95）で意図して直した: R87 の vw-ref-kind を表に足した（vw- 19）
  // 0.16.0 R97（2026-11-09 の持ち主の答え・M14）で意図して直した: 行の中の子ページの3つ（tb-row-kids-hide・tb-row-move-cycle・vw-row-kids-tree）を表の末に足した
  // 0.16.0 R98（2026-11-09 の持ち主の答え・M15）で意図して直した: 自分のデータベースへの列1つのリレーションの tb-rel-self を表の末に足した（tb- 64）
  // 0.16.0 R104（2026-11-09 の持ち主の答え M16・rv51 Q1）で意図して直した: DL-1 の5つ（tb-linked-copy・tb-linked-tabs・tb-db-title-undo・vw-sub-key・vw-rel-open-key）を表の末に足した（まだ作っていない行）
  // 0.16.0 DR-1 直し（rv51 I1・I4・R106）で意図して直した: R99 の道と I1 の直しを戻す9つを表の末に足した
  // 0.16.0 DR-1 直し2（MQ2・R108）で意図して直した: サブアイテムの列を消せない・互いを指しているときだけ木の4つを表の末に足した
  // 0.16.0 DL-1 (1)（R113）で意図して直した: リンクドビューの印と本文の表の上限の2つ（tb-linked-sig・tb-db-tables）を表の末に足した（tb- 81）
  // 0.16.0 DL-1 (2a)（R115）で意図して直した: 1つのページの2つの表の状態とインラインの表の題名の2つ（vw-table-own・vw-inline-title）を表の末に足した（vw- 25）
  // 0.16.0 DL-1 (2b)（R116）で意図して直した: リンクドビュー・/リンクドビュー の窓・行のメニュー・知らせ2つ・データベースのページの題名の7つを表の末に足した（vw- 32）
  // 0.16.0 R119 (a)（rv51 M4）で意図して直した: 開いたサブアイテムの行の上限の2つ（vw-sub-open-cap・vw-sub-open-wire）を表の末に足した（vw- 34）
  // 0.16.0 R120（rv53 の直し）で意図して直した: 本文の表の中の引っ張り（vw-body-table-drag）を表の末に足した（vw- 35）
  // 0.16.0 R120 (a)（rv53 I-2）で意図して直した: 本文の ↑・↓ は表を飛ばす（vw-body-arrow-skip）を表の末に足した（vw- 36）
  // 0.16.0 R120（rv53 I-3・I-4）で意図して直した: 同じデータベースの表の読み直し・ゴミ箱から戻した行・本文の表の Ctrl+Z の4つを表の末に足した（vw- 40）
  // 0.16.0 R120（rv53 の軽い 1・2・3・5）で意図して直した: 10 の知らせ・題名の欄・選びの窓の Ctrl+Enter・行の中のページの祖先の4つを表の末に足した（vw- 44）
  // 0.16.0 R120 (c)（MQ3）で意図して直した: 右端の［＋］の末の5つ（vw-coladd-auto）を表の末に足した（vw- 45）
  // 0.16.0 R122（rv55 の重要 1・2・軽い 3）で意図して直した: 表の上の本文の引っ張り2つ・題名の読み直し・つないだデータベースの表の読み直しの4つを表の末に足した（vw- 49）
  // 0.16.0 R123（0.15.1 を出した main の取り込み）で意図して直した: データベースの名前を変える［名前を変える］の2つを表の末に足した（vw- 51）
  // 0.16.0 R125（rv56 の直し）で意図して直した: データベースの行の［···］・無題のデータベースの名前の欄・残った本文の引っ張り・書いた後の今の表の4つを表の末に足した（vw- 55）
  // 0.16.0 R128（取り直しの画面の直し）で意図して直した: 浮く箱の置き方6つ・メニューの見た目2つ・撮る道具の切れの見張り2つと近道の表の画面1つの11を表の末に足した（vw- 66）
  // 0.16.0 R129（rv57 の直し）で意図して直した: 浮く箱の幅と測り直し・開いた側・育つ箱・置いていなかった箱・長い名前の項目・R128 の置き直し・撮る道具の切れの軸の25を表の末に足した（vw- 91）
  assert.strictEqual(rows.length, 172, '計画の 0.16.0 の表（tb- 81・vw- 91）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_160.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_160, rows.filter((id) => IDS_160.includes(id)), 'IDS_160 が表の行の順でない');
  // 0.16.0 Task G の前半（R127）で意図して直した: 前は作ったタスクの行だけの「表の行の順に並んだ一部」を見ていた（R1）。DH-1 までで表の 136 行が
  // 全部そろったので、表の全部とちょうど同じかを見る（0.15.0 の R78 と同じ）
  assert.deepStrictEqual(IDS_160, rows, 'IDS_160 が計画の「変異の表」の tb-・vw- の行とちょうど同じでない');
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/, /^(ph|pl)-/]) {
    assert.deepStrictEqual(IDS_160.filter((id) => re.test(id)), [], `${re} に当たる 0.16.0 の id`);
  }
  for (const ids of [IDS_132, IDS_140, IDS_150]) assert.deepStrictEqual(ids.filter((id) => /^(tb|vw)-/.test(id)), [], '前の版の IDS に 0.16.0 の頭');
  for (const id of IDS_160) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.16.0 '), `${id}: why`);
  }
});
// 0.15.1（計画 docs/plans/2026-11-04-151.md の「変異の表」の nd-・ps-・lb- の表）: 音声入力をなくした守り（nd-）・プライベートのセクションと行の「···」の守り（ps-）・
// ライブラリの守り（lb-）。タスクを作るたびに表の行の順で足す（R1。載せる順は計画と違い ND-4・ND-3・ND-2・ND-1 の順: 計画の R1）。頭は前の版の照らしにも 0.16.0 の頭（tb・vw）にも当たらない
const IDS_151 = [
  // 0.15.1 ND-1（表の行の順に）
  'nd-set-keep', 'nd-set-save', 'nd-ws-tab', 'nd-hk-side', 'nd-hk-fallback', 'nd-hk-save',
  'nd-hk-reload',   // ND-1・PS-1 直し（R36）
  // 0.15.1 ND-2（表の行の順に）
  'nd-hk-dict', 'nd-esc-global', 'nd-history-read', 'nd-history-write', 'nd-dictwait-keep', 'nd-ipc-history', 'nd-audio-done', 'nd-overlay-mode',
  'nd-tidy-send',   // ND-1
  'nd-tray-items', 'nd-tray-tip',
  'nd-tray-icon',   // ND-1（点検の軽い指摘 M4: R29）
  'nd-restart-meeting', 'nd-engine-lock',
  'nd-login-moments',   // ND-1
  // 0.15.1 ND-3（表の行の順に）
  'nd-preload-api', 'nd-side-row', 'nd-ui-tabs', 'nd-set-rows', 'nd-ui-word',
  // 0.15.1 ND-4（表の行の順に）
  'nd-help-word', 'nd-help-src', 'nd-help-cite',
  // 0.15.1 ND-3（表の行の順に）
  'nd-winh-note',
  // 0.15.1 PS-1・PS-2（表の行の順に）
  'ps-ws-norm', 'ps-ws-unknown',   // PS-1
  'ps-ws-item',   // ND-1・PS-1 直し（R36）
  'ps-head-text', 'ps-head-fold', 'ps-head-aria', 'ps-head-hide', 'ps-fold-save', 'ps-fold-restore', 'ps-sort-save', 'ps-add-unfold', 'ps-add-top', 'ps-open-keep',
  'ps-fold-selend', 'ps-bottom-pin', 'ps-menu-select',   // PS-2
  'ps-sel-bar', 'ps-sel-focus', 'ps-sel-keep',   // PS-2 直し（R42）
  'ps-menu-esc', 'ps-tree-label',   // PS-2
  'ps-sort-edited', 'ps-sort-level',   // PS-1
  'ps-sort-drag',   // PS-2
  'ps-show-limit', 'ps-show-kids',   // PS-1
  'ps-more-open',   // PS-2
  'ps-row-more', 'ps-row-items', 'ps-row-footer', 'ps-ren-ime', 'ps-ren-esc', 'ps-ren-one',   // PS-3
  'ps-ren-inplace', 'ps-ren-empty', 'ps-row-aria',   // PS-3 直し 2（R43）
  'ps-ren-line',   // PS-1
  'ps-ren-key', 'ps-shortcut-row',   // PS-3
  'ps-help-head',   // PS-5
  'lb-open',   // PS-2
  'lb-tab-keep',   // PS-1
  'lb-rows',   // PS-4
  'lb-rel-time', 'lb-sort-name',   // PS-1
  'lb-sort-num',   // ND-1・PS-1 直し（R36）
  'lb-sort-dir',   // PS-4
  'lb-sort-level', 'lb-search',   // PS-1
  'lb-new', 'lb-text', 'lb-kids',   // PS-4
  'lb-press-hold', 'lb-open-focus', 'lb-move-back', 'lb-sel-menu', 'lb-sort-aria',   // PS-4 直し（R44）
  // 0.15.1 GV-1（計画の「変異の表」の gv- の行の順に。PC の中の文字起こしを GPU 版に: D126）
  // 0.15.1 GV-2b（第9版）で意図して変えた: CPU の形・試している印・ドライバの印の 11（gv-cleanup-keep・gv-plan-manual・gv-plan-mark・gv-plan-driver・
  // gv-state-norm・gv-ng-args・gv-silent-cpu・gv-crash-cpu・gv-resend-cpu・gv-trying・gv-ng-noloop）を消し（GONE_151 には移さない: VR23）、5 を足した
  'gv-pin-id', 'gv-pin-vulkan', 'gv-cand-current', 'gv-consent', 'gv-update-auto', 'gv-log-fail', 'gv-log-lost', 'gv-log-path',
  // 0.15.1 GV-2（表の行の順に）
  'gv-rt-bundled', 'gv-rt-prev',
  // 0.15.1 GV-3
  'gv-wf-clobber',
  // 0.15.1 GV-2b（第9版）
  'gv-args-same', 'gv-log-state', 'gv-mark-cap', 'gv-crash-noverify', 'gv-hint-bundled',
  // 0.15.1 GV-4
  'gv-help-fallback',
  // 0.15.1 GV-2b 直し（rv52 の重要 1: R51）
  'gv-ready-once',
];
// 0.15.1 で直しそのものが無くなった前の版の変異（計画の「前の版の変異の片付け」の GONE_151 の表。一覧と各版の IDS から外し、前の版の計画の表は書き換えない）。
// タスクを作るたびに足す（ND-5 で計画の表とちょうど同じかを見る）
const GONE_151 = [
  // ND-3: 画面の NaTsu の中の音声入力（0.14.0 EK-6。U4 を取りやめた: D114）
  'ek-dict-ime', 'ek-dict-target', 'ek-dict-esc', 'ek-dict-transcript', 'ek-dict-markup', 'ek-dict-one-step', 'ek-esc-order', 'ek-ime-blur', 'ek-dict-hidden',
  // ND-2: main の音声入力（計画の「前の版の変異の片付け」の GONE_151 の表。直しそのものが無くなった・音声入力の録音中が来ないので同じ答えになった）
  'mn-reload-dictation', 'ra-dictate-quitting',
  'op-dict-keep', 'op-dict-nopaste', 'op-dict-readd', 'op-dict-dup', 'op-dict-broken', 'op-dict-delete', 'rv-dict-user-deleted', 'rv-dict-save-before-unlink',
  'rv-dict-empty-before-unlink', 'op-watch-cloudonly-dict', 'sp-esc-global', 'sp-esc-unregister',
  'op-dict-rename-retry',   // 計画の表に無かった（R14）: 音声入力の音声を残す一時ファイルの名前の変更のやり直し（keepDictation）が無い
  'q-echo-dict-flag', 'pc-dict', 'lv-watch-dictate', 'ed-esc-meeting', 'ln-dict-resume', 'ln-ask-dict',
  'ek-dict-clip', 'ek-dict-meeting', 'ek-dict-reset', 'ek-dict-other', 'ek-dict-nowhere', 'ek-dict-seq', 'ek-dict-end', 'ek-dict-starting', 'ek-dict-login',
  'ek-cancel-sender', 'ek-dict-cancel-proc',
  'dq-local-send', 'dq-off-send', 'dq-wait', 'dq-late-swap', 'dq-fallback', 'dq-log-text', 'dq-history-raw', 'dq-lines-natsu', 'dq-lines-ai',
  'dq-tidy-login', 'dq-tidy-hold', 'dq-tidy-reject',
  // ND-2: 変異を殺していたテスト（D21 の音声入力の始め方・BQ24 (a) の整え）を音声入力と一緒に消したので、計画の表より先に外した（部品は ND-1 で消す: R14）
  'op-dict-refuse', 'dq-filler-off',
  // ND-1: 設定・lib・整えの音声入力の部品（計画の「前の版の変異の片付け」の GONE_151 の表。maxHistory の直し・履歴・音声入力の始めを断る文・
  // hintEcho の音声入力の枝・口述の整えの tidyRules・tidyGuard・linesToText・tidyBody が無い）
  'st-maxhistory-default', 'mn-history-paste', 'op-dict-refuse-lib', 'q-echo-dict-level',
  'dq-repeat', 'dq-repeat-word', 'dq-guard', 'dq-guard-short', 'dq-guard-half', 'dq-guard-cp', 'dq-guard-ws', 'dq-guard-mark', 'dq-guard-lines-len',
  'dq-lines-text', 'dq-long-send',
];
function planRows151() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-04-151.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| ((?:nd|ps|lb|gv)-[a-z0-9-]*) \|/gm)].map((m) => m[1]);   // 0.15.1 GV-1 で gv を足した
}
test('G3・0.15.1: 0.15.1 の変異が一覧にそろい、IDS_151 は計画の「変異の表」の nd-・ps-・lb- の行とちょうど同じ（行の順。0.15.1 ND-5 で作ったタスクの範囲から表の全部に）。nd-・ps-・lb- の変異は IDS_151 にある。どれも決まったテストのファイルを持ち、why が 0.15.1 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_151.filter((id) => !byId.has(id)), [], 'IDS_151 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_151).size, IDS_151.length, 'IDS_151 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(nd|ps|lb|gv)-/.test(m.id) && !IDS_151.includes(m.id)).map((m) => m.id), [], 'IDS_151 に無い 0.15.1 の頭の変異がある');   // 0.15.1 GV-1 で gv を足した
  const rows = planRows151();
  assert.strictEqual(rows.length, 106, '計画の 0.15.1 の表（nd- 31・ps- 40・lb- 17・gv- 18）が読めない');   // 0.15.1 GV-2b 直し（rv52 の重要 1: R51）で gv-ready-once を足した（105 → 106）   // 0.15.1 GV-2b（第9版）で gv- を 23 → 17 に（111 → 105）   // 0.15.1 GV-1 で表の頭に gv を足した（88 → 111: 計画の「変異の表」の gv- の決まり）   // PS-4 直しで lb-press-hold・lb-open-focus・lb-move-back・lb-sel-menu・lb-sort-aria を足した（83 → 88: R44）   // PS-3 直し 2 で ps-ren-inplace・ps-ren-empty・ps-row-aria を足した（80 → 83: R43）   // PS-2 直しで ps-sel-bar・ps-sel-focus・ps-sel-keep を足した（77 → 80: R42）   // ND-1・PS-1 直しで nd-hk-reload・ps-ws-item・lb-sort-num を足した（74 → 77: R36）   // 0.15.1 ND-1 で nd-tray-icon を足した（73 → 74: R29）
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_151.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_151, rows.filter((id) => IDS_151.includes(id)), 'IDS_151 が表の行の順でない');
  // 0.15.1 ND-5（計画の「変異の表」の決まり・G3）で意図して変えた: 表の全部のタスクを作ったので、作ったタスクの範囲（BUILT_151）でなく、表の nd-・ps-・lb- の行とちょうど同じ（行の順）
  // 0.15.1 GV-4（計画の「変異の表」の gv- の決まり）で意図して変えた: GV-1〜GV-2b の間はまだ作っていない gv- の行（GV_TODO_151）を除いて比べた。GV-4 で表の全部（105）に戻した
  assert.deepStrictEqual(IDS_151, rows, 'IDS_151 が計画の「変異の表」の nd-・ps-・lb-・gv- の行とちょうど同じでない（行の順）');
  // 前の版の頭の照らしと、並べて作る 0.16.0 の頭（tb・vw: 計画の「並べて作る決まり」の 4）に当たらない
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/, /^(ph|pl)-/, /^(tb|vw)-/]) {
    assert.deepStrictEqual(IDS_151.filter((id) => re.test(id)), [], `${re} に当たる 0.15.1 の id`);
  }
  for (const ids of [IDS_140, IDS_150]) assert.deepStrictEqual(ids.filter((id) => /^(nd|ps|lb|gv)-/.test(id)), [], '前の版の IDS に 0.15.1 の頭');   // 0.15.1 GV-1 で gv を足した
  for (const id of IDS_151) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.15.1 '), `${id}: why`);
  }
});
test('G3・0.15.1: GONE_151 の変異は一覧にも、どの版の IDS にも無く、どれも計画の「前の版の変異の片付け」の GONE_151 の表にある', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(GONE_151.filter((id) => ids.has(id)), [], '外した変異が一覧に残っている');
  assert.strictEqual(new Set(GONE_151).size, GONE_151.length, 'GONE_151 に重なり');
  for (const list of [IDS_1A, IDS_1B, IDS_1D, IDS_090, IDS_090_REVIEW, IDS_091, IDS_094, IDS_121, IDS_130, IDS_132, IDS_140, IDS_150, IDS_151]) {
    assert.deepStrictEqual(list.filter((id) => GONE_151.includes(id)), [], 'GONE_151 の変異が IDS に残っている');
  }
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-04-151.md'), 'utf8');
  const at = plan.indexOf('**`GONE_151`');
  assert.ok(at > 0, '計画に GONE_151 の表が無い');
  const table = plan.slice(at, plan.indexOf('（見込みの数', at));
  for (const id of GONE_151) assert.ok(table.includes(`\`${id}\``), `${id} が計画の GONE_151 の表に無い`);
  // 0.15.1 ND-5（F154・G3）: GONE_151 は計画の表の id とちょうど同じ（表の2つ目の列の id。外す理由の文の中の id は数えない）
  const inTable = table.split('\n').map((l) => l.split('|')).filter((c) => c.length >= 4 && /`[a-z]/.test(c[2])).flatMap((c) => [...c[2].matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]));
  assert.deepStrictEqual([...inTable].sort(), [...GONE_151].sort(), 'GONE_151 が計画の「前の版の変異の片付け」の表とちょうど同じでない');
  assert.strictEqual(GONE_151.length, 70);
});
test('G3・0.17.0 第4部: GONE_170 の変異は一覧に無く、どれも計画の「前の答えを替えたので外す前の版の変異（GONE_170）」の段にあり、前の版の IDS（IDS_130・IDS_131）にある', { timeout: 5000 }, () => {
  const ids = new Set(MUTANTS.map((m) => m.id));
  assert.deepStrictEqual(GONE_170.filter((id) => ids.has(id)), [], '外した変異が一覧に残っている');
  assert.strictEqual(new Set(GONE_170).size, GONE_170.length, 'GONE_170 に重なり');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-13-170.md'), 'utf8');
  const at = plan.indexOf('**前の答えを替えたので外す前の版の変異（`GONE_170`）:**');
  assert.ok(at > 0, '計画に GONE_170 の段が無い');
  const para = plan.slice(at, plan.indexOf('\n', at));
  for (const id of GONE_170) {
    assert.ok(para.includes(`\`${id}\``), `${id} が計画の GONE_170 の段に無い`);
    assert.ok(IDS_130.includes(id) || IDS_131.includes(id), `${id} が前の版の IDS に無い`);
  }
});
// 0.17.0（計画 docs/plans/2026-11-13-170.md の「変異の表」の ig-・iv-・pd-・sw-・mg-・tk-・rt-・lc- の表）: アイコンの表と照らし（ig-）・アイコンの画面（iv-）・
// ページをデータベースにする（pd-）・サイドバーのビューの行（sw-）・議事録をデータベースに（mg-）・タスク（tk-）・行のテンプレート（rt-）・データベースのロック（lc-）。
// タスクを作るたびに、作ったタスクの行を表の行の順で足す（R1: 作っている間は「表の行の順に並んだ一部」。全部がそろったら表とちょうど同じかを見る）。Task G の前半で表の全部とちょうど同じにそろえた（R83）
// アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 塗りの絵の読み取り・素材集の順・絵文字のタブが無くなったので、その10の変異（GONE_D243）を一覧から外した（0.17.0 の計画の表は記録としてそのまま）
const GONE_D243 = ['ig-tool-clip', 'ig-tool-color', 'ig-tool-evenodd', 'ig-tool-viewbox', 'ig-dg-first', 'iv-pop-first', 'iv-pop-tabkey', 'iv-pop-tabfocus', 'iv-pop-query-keep', 'iv-pop-recent-kind'];
const IDS_170 = [
  // 0.17.0 IG-1 で作った行（表の行の順に）
  'ig-tool-unknown', 'ig-tool-regen', 'ig-tool-sha', 'ig-notice-list',
  // 0.17.0 IG-2 で作った行（表の行の順に）
  'ig-id-shape', 'ig-id-known', 'ig-id-own', 'ig-ui-hidden', 'ig-emoji-keep', 'ig-default-meeting', 'ig-default-blank', 'ig-default-db', 'ig-default-row', 'ig-bad-keep',
  'ig-find-yomi', 'ig-find-en', 'ig-find-kind', 'ig-recent-icon', 'ig-setIcon-icon', 'ig-mcp-none',
  // 0.17.0 IV-1 で作った行（表の行の順に）
  'iv-svg-ns', 'iv-fill-current', 'iv-aria-hidden', 'iv-size', 'iv-clone', 'iv-tab-el', 'iv-live-crumb', 'iv-inline-head', 'iv-list-row', 'iv-rel-chip',
  'iv-rel-row',   // 点検 1（rv58 軽い 4）の直しで足した行
  'iv-newpop', 'iv-crumb-more', 'iv-trash', 'iv-kids', 'iv-subrow',
  // 0.17.0 IV-2 で作った行（表の行の順に。iv-pop-recent-load は R60 で足した）
  'iv-pop-ime', 'iv-pop-clear', 'iv-pop-cur', 'iv-pop-name', 'iv-pop-recent-load',
  // 0.17.0 IV-3 で作った行（表の行の順に）
  'iv-ui-side', 'iv-ui-props', 'iv-ui-lib',
  'iv-ui-dbsearch',   // 0.17.0 Task G の後半（決めたこと 97・R102。2026-11-17 の持ち主の答え）で足した行
  // 0.17.0 PD-1 で作った行（表の行の順に）
  'pd-empty-text', 'pd-empty-kids', 'pd-empty-trashkid', 'pd-keep-title', 'pd-icon-off', 'pd-icon-undo', 'pd-keep-place', 'pd-kind-only-blank', 'pd-live', 'pd-same-shape',
  'pd-undo', 'pd-undo-rows', 'pd-parent-row',
  'pd-redo-same', 'pd-undo-rel', 'pd-undo-linked', 'pd-undo-why',   // 点検 1（rv58 重要 2・3・軽い 1）の直しで足した行
  'pd-undo-rel-trash', 'pd-undo-bad-attrs', 'pd-undo-view-readd',   // 点検 2（rv59 軽い 1）の直しで足した行
  // 0.17.0 PD-2 で作った行（表の行の順に）
  'pd-ui-blank-only', 'pd-ui-hide', 'pd-ui-ime', 'pd-ui-focus',
  'pd-ui-row-kid', 'pd-ui-trash-up', 'pd-ui-undo-why', 'pd-ui-err-code',   // 点検 1（rv58 重要 1・軽い 1・2）の直しで足した行
  'pd-ui-trash-kid',   // 点検 2（rv59 軽い 8）の直しで足した行
  // 0.17.0 SV-1・SV-2 で作った行（表の行の順に。sw-fresh は SV-2: R26）
  'sw-rows-under', 'sw-fresh', 'sw-list-speed', 'sw-open-key', 'sw-key-nav', 'sw-key-left', 'sw-no-drag', 'sw-no-select', 'sw-only-tree', 'sw-open-view',
  'sw-mark', 'sw-focus-gone',
  // 0.17.0 IV-4 で作った行（表の行の順に。表では sw- の後ろ）
  'iv-callout-bulb', 'iv-callout-store', 'iv-callout-copy',
  // 0.17.0 MG-1 で作った行（表の行の順に）
  'mg-rows-pages', 'mg-rows-trash', 'mg-col-readonly', 'mg-sum-preview', 'mg-creator-me', 'mg-put-keep-cells', 'mg-rel-find',
  // 0.17.0 MG-2 で作った行（表の行の順に。mg-mcp-same は MG-3 の行を前倒しした: R40）
  'mg-gather-one-tx', 'mg-gather-snapshot', 'mg-gather-once', 'mg-gather-keep-body', 'mg-gather-skip-bad', 'mg-keep-nested', 'mg-page-not-row', 'mg-sweep', 'mg-sweep-close', 'mg-sweep-wait',
  'mg-finalize-place', 'mg-live-out', 'mg-role-one',
  'mg-rows-trash-kids', 'mg-cells-pages', 'mg-restore-merge', 'mg-restore-role', 'mg-restore-cells', 'mg-paste-rows', 'mg-paste-add', 'mg-sweep-restore',   // 点検 2（rv59）の直しで足した行
  // 0.17.0 MG-3 で作った行（表の行の順に。mg-mcp-same は MG-2 で前倒し: R40。mg-search-place・mg-ui-move-out は R53 で足した）
  'mg-tree-hide', 'mg-db-undeletable', 'mg-no-move-out', 'mg-mcp-same', 'mg-dump-rows', 'mg-side-top', 'mg-search-place', 'mg-ui-move-out',
  // 0.17.0 MG-4 で作った行（表の行の順に。mg-auto-grey 以下は R54 で足した）
  'mg-new-meeting', 'mg-auto-grey', 'mg-open-page', 'mg-sub-off', 'mg-empty-text', 'mg-first-notice',
  // 0.17.0 TK-1 で作った行（表の行の順に。tk-pin・tk-rel-title は R55 で足した）
  'tk-role-one', 'tk-me-cand', 'tk-mytask-me', 'tk-mytask-done', 'tk-pin', 'tk-rel-title',
  // 0.17.0 TK-2 で作った行（表の行の順に。tk-rel-oneside は TK-1 で作った）
  'tk-totask-once', 'tk-totask-noguess', 'tk-totask-undo', 'tk-totask-rel', 'tk-rel-oneside', 'tk-totask-ime',
  // 0.17.0 TK-3 で作った行（表の行の順に。tk-actions-open は R57 で足した）
  'tk-actions-keep', 'tk-actions-open',
  // 0.17.0 RT-1 で作った行（表の行の順に）
  'rt-hidden', 'rt-copy-ids', 'rt-default-gone', 'rt-max', 'rt-minutes-off', 'rt-view-default', 'rt-blank-default', 'rt-dup',
  // 0.17.0 RT-2 で作った行（表の行の順に。R59 で足した）
  'rt-ui-new-default', 'rt-ui-banner', 'rt-ui-this-view', 'rt-ui-minutes-btn',
  // 0.17.0 LK-1 で作った行（表の行の順に。lc-ui-del 以下は R52 で足した）
  'lc-delete', 'lc-cols', 'lc-menu', 'lc-rows-ok', 'lc-minutes-start', 'lc-ui-del', 'lc-ui-plus', 'lc-undo-cols', 'lc-paste-opts',
  // 0.17.0 点検 3（rv60）の直しで足した行（表の行の順に。R64〜R77）
  'lc-peer-add', 'lc-peer-remove', 'lc-ui-both', 'mg-rowcount-view', 'mg-rowcount-mcp', 'rt-rel-both', 'rt-rel-copy', 'mg-restore-group', 'tk-restore-merge', 'tk-restore-no',
  'tk-rel-repoint-new', 'tk-rel-repoint-merge', 'tk-dup-mark', 'tk-totask-trashed', 'tk-put-carry', 'tk-put-once', 'tk-put-trim', 'lc-redo-tpl', 'mg-rows-trash-dup', 'rt-kid-hidden',
  'rt-ui-dup-lock', 'lc-ui-drag', 'rt-ui-tpl-again', 'tk-mcp-shown',
  // 0.17.0 点検 3 の後の持ち主の答え（2026-11-15。問い 4・R82）で足した行（表の行の順に）
  'tk-open-remake', 'tk-open-db-live', 'tk-open-acts',
  // 0.17.0 R81 で手順を確かめたときに出た問い（2026-11-15 の持ち主の答え。問い 5 の 1・M20・R85）で足した行
  'mg-ui-ref-minutes',
  // 0.17.0 Task NX-1〜（第4部。計画の「第4部・第5部の変異」の nx- の表の行の順に、作ったタスクの行だけ: R89）
  'nx-enter-heading', 'nx-enter-copy', 'nx-bs-heading', 'nx-bs-revert-first', 'nx-bs-last-outdent', 'nx-bs-mid-merge', 'nx-bs-copy', 'nx-bs-wire',
  'nx-lift-kids', 'nx-lift-order', 'nx-lift-copy', 'nx-ctrla-all', 'nx-ctrla-first', 'nx-ctrla-box', 'nx-shortcut-ctrla', 'nx-turn-divider-one',
  'nx-turn-divider-many', 'nx-toggle-kids-stay', 'nx-heading-kids-out', 'nx-toggle-copy', 'nx-esc-save', 'nx-esc-bad-num', 'nx-esc-once', 'nx-rp-esc-save',
  'nx-esc-row', 'nx-esc-row-focus', 'nx-esc-clear', 'nx-tab-edit-next', 'nx-tab-edit-prev', 'nx-tab-edit-save', 'nx-shortcut-esc', 'nx-help-enter',
  'nx-help-ctrla', 'nx-bs-heading-last', 'nx-bs-untoggle', 'nx-bs-callout', 'nx-bs-callout-kid', 'nx-enter-callout', 'nx-ctrla-empty', 'nx-click-clear',
  'nx-date-esc', 'nx-help-bs', 'nx-r66-parent-trash',
  // 0.17.0 点検 4（rv61）の直しで足した行（表の行の順に。R98〜R100）
  'nx-inside-paste', 'nx-inside-slash', 'nx-inside-plus', 'nx-ck-wire', 'nx-ck-undo', 'nx-ck-arrows', 'nx-ck-enter', 'nx-ck-mods',
  'nx-grid-esc', 'nx-paint-all', 'nx-edit-move-gone',
  // 0.17.0 Task NB-6（第5部。計画の「第4部・第5部の変異」の nb- の表の行の順に）。第4部の nx- は表で nb- より前なので、NX の各タスクでこの前に足す
  'nb-q-answer', 'nb-q-unchecked', 'nb-count-q', 'nb-count-total', 'nb-source-ob', 'nb-x-row', 'nb-ob-item', 'nb-k25-source', 'nb-source-ob2', 'nb-ob2-item', 'nb-x-new',
];
// 0.17.0 Task NB-6（計画の「第4部・第5部の変異」: 頭 nx-・nb- を足す）で意図して直した: 第4部・第5部の頭を 0.17.0 の頭に足した
const PREFIX_170 = /^(ig|iv|pd|sw|mg|tk|rt|lc|nx|nb)-/;
const PREFIX_170_LATE = /^(nx|nb)-/;   // 第4部・第5部（第5版・第6版で足した頭: R89）
function planRows170() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-13-170.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| ((?:ig|iv|pd|sw|mg|tk|rt|lc|nx|nb)-[A-Za-z0-9-]*) \|/gm)].map((m) => m[1]);   // ig-setIcon-icon は大文字を含む
}
test('G3・0.17.0: 0.17.0 の変異が一覧にそろい、IDS_170 は計画の「変異の表」の ig-・iv-・pd-・sw-・mg-・tk-・rt-・lc- の行とちょうど同じ（行の順。R1・R83）。その頭の変異は IDS_170 にある。どれも決まったテストのファイルを持ち、why が 0.17.0 で始まる', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_170.filter((id) => !byId.has(id)), [], 'IDS_170 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_170).size, IDS_170.length, 'IDS_170 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => PREFIX_170.test(m.id) && !IDS_170.includes(m.id)).map((m) => m.id), [], 'IDS_170 に無い 0.17.0 の頭の変異がある');
  const rows = planRows170();
  // 問い 5 の 1（R85）で mg- 1 を足して 203 行に意図して直した
  // 0.17.0 Task NB-6（計画の「意図して変えるテスト」の IDS_170・PREFIX_170・planRows170 の行）で意図して直した: 第4部・第5部の nx- 43・nb- 11 を足して 257 行
  // （OQ1〜OQ3 はどれも (a): 2026-11-16 の持ち主の答え）
  // 0.17.0 点検 4（rv61。計画の R98〜R100）で意図して直した: 重要 1・重要 2・軽い 1 の nx- 11 を足して 268 行
  // 0.17.0 Task G の後半（決めたこと 97・R102。2026-11-17 の持ち主の答え）で意図して直した: データベースの中の検索の欄の頭の iv- 1 を足して 269 行（第1部〜第3部は 204 行）
  assert.strictEqual(rows.length, 269, '計画の 0.17.0 の表（第1部〜第3部の 204 行と、第4部・第5部の nx- 54・nb- 11）が読めない');
  assert.strictEqual(rows.filter((id) => !PREFIX_170_LATE.test(id)).length, 204, '計画の第1部〜第3部の表（ig- 25・iv- 33・pd- 29・sw- 12・mg- 42・tk- 14・rt- 12・lc- 9。点検 1〜3 と問い 4・5 と Task G の後半の直しで足した数を含む）が読めない');
  assert.deepStrictEqual([['nx', 54], ['nb', 11]].map(([k]) => [k, rows.filter((id) => id.startsWith(`${k}-`)).length]), [['nx', 54], ['nb', 11]], '計画の第4部・第5部の表の数が違う');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_170.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_170, rows.filter((id) => IDS_170.includes(id)), 'IDS_170 が表の行の順でない');
  // 0.17.0 Task G の前半（R83）で意図して直した: 前は作ったタスクの行だけの「表の行の順に並んだ一部」を見ていた（R1）。点検 3 の後の問い 4（R82）までで
  // 表の 202 行が全部そろったので、表の全部とちょうど同じかを見る（0.15.0 の R78・0.16.0 の R127 と同じ）
  // 0.17.0 Task NB-6（R89）で、第4部・第5部を作っている間は「表の行の順に並んだ一部」にしていた。NX-7 で nx- 43・nb- 11 が全部そろったので、
  // 表の全部（257 行）とちょうど同じかを見る形に戻した（R89・R96）
  assert.deepStrictEqual(GONE_D243.filter((id) => !rows.includes(id) || byId.has(id)), [], '外したアイコンの変異が表に無いか、一覧に残っている');   // D243
  assert.deepStrictEqual(IDS_170, rows.filter((id) => !GONE_D243.includes(id)), 'IDS_170 が計画の「変異の表」の ig-・iv-・pd-・sw-・mg-・tk-・rt-・lc-・nx-・nb- の行とちょうど同じでない');
  assert.strictEqual(IDS_170.length, 269 - GONE_D243.length);   // 0.17.0 Task G の後半（R102）で意図して直した: iv-ui-dbsearch を足した
  // 前の版の頭の照らしに当たらない・前の版の IDS に 0.17.0 の頭が無い
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/, /^(ph|pl)-/, /^(tb|vw)-/, /^(nd|ps|lb|gv)-/, /^(mt|qm|v|v5)-/, /^i-/, /^rv-/]) {
    assert.deepStrictEqual(IDS_170.filter((id) => re.test(id)), [], `${re} に当たる 0.17.0 の id`);
  }
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160]) assert.deepStrictEqual(ids.filter((id) => PREFIX_170.test(id)), [], '前の版の IDS に 0.17.0 の頭');
  for (const id of IDS_170) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.17.0 '), `${id}: why`);
  }
});
// 0.17.1（計画 docs/plans/2026-11-18-171.md の「変異の表」の od- の表）: 開いている浮く窓の帳面（帳面と止める押し・データベースの窓・今閉じる窓・
// 撮る道具の確かめ・notion-behavior の 23 章）。タスクを作るたびに、作ったタスクの行を表の行の順で足した（作っている間は「表の行の順に並んだ一部」: R4。
// OD-4 で表の 43 行がそろったので、表とちょうど同じかを見る）
const IDS_171 = [
  // 0.17.1 OD-1 で作った行（表の行の順に）
  'od-down', 'od-down-button', 'od-anchor', 'od-one', 'od-dbmenu', 'od-tpl', 'od-tpl-ask', 'od-setmenu', 'od-panel', 'od-pick',
  'od-rp-pick', 'od-lock', 'od-stop-mouse', 'od-stop-click', 'od-focus-none', 'od-stop-ctx', 'od-stop-dbl', 'od-stop-free', 'od-stop-idle', 'od-pass',
  'od-date-save', 'od-input-save', 'od-input-once', 'od-panel-value', 'od-viewadd-none', 'od-ime-blur', 'od-esc-out', 'od-esc-ime', 'od-esc-idle',
  // 0.17.1 OD-2 で作った行（表の行の順に）
  'od-pmenu', 'od-tree', 'od-block', 'od-priv', 'od-crumb', 'od-slash', 'od-link', 'od-color', 'od-dbpick', 'od-nest', 'od-stop-parent', 'od-modal',
  // 0.17.1 OD-3 で作った行
  'od-probe-judge',
  // 0.17.1 OD-4 で作った行
  'od-nb-mc',
  // 0.17.1 直し（独立した点検の後。R23〜）で作った行
  'od-blur-quiet', 'od-stop-dbl-down', 'od-stop-dbl-one', 'od-stop-dbl-keep', 'od-probe-bar', 'od-stop-tap', 'od-stop-tap-click', 'od-stop-tap-id',
  'od-esc-gear', 'od-esc-cell', 'od-modal-regen',
  // 0.17.1 の持ち主の答え（2026-11-22。PQ171-10「捨てる（おすすめ）」。R30）で作った行
  'od-setvalue-discard',
  // 0.17.1 OD-5（計画の第3版。PQ171-11「/ だけ Notion に合わせる（おすすめ）」・決めたこと 23）で作った行
  'od-slash-pass',
];
const IDS_171_ROWS = 56;   // 計画の「変異の表」の od- の行の数（43 と、独立した点検の後の直しの行と、PQ171-10 の答えの行と、OD-5 の行）
function planRows171() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-18-171.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| (od-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
}
test('G3・0.17.1: 0.17.1 の変異が一覧にそろい、IDS_171 は計画の「変異の表」の od- の行とちょうど同じ（行の順。R4）。od- の変異は IDS_171 にある。どれも決まったテストのファイルを持ち、why が 0.17.1 で始まる。前の版の IDS に od- が無い', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_171.filter((id) => !byId.has(id)), [], 'IDS_171 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_171).size, IDS_171.length, 'IDS_171 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^od-/.test(m.id) && !IDS_171.includes(m.id)).map((m) => m.id), [], 'IDS_171 に無い od- の変異がある');
  const rows = planRows171();
  // 2026-11-21 の持ち主の答え（PQ171-6 (b)）で、第2版の 45 から od-pass-anchor・od-click-after を外して 43 行（計画の「変異の表」の書き添え）。
  // 独立した点検の後の直し（R23〜）で足した行を加えた数
  assert.strictEqual(rows.length, IDS_171_ROWS, `計画の 0.17.1 の表（od- ${IDS_171_ROWS}）が読めない`);
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_171.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_171, rows.filter((id) => IDS_171.includes(id)), 'IDS_171 が表の行の順でない');
  // 0.17.1 OD-4（R4）で意図して直した: 作っている間は「表の行の順に並んだ一部」を見ていた。OD-4 で 43 行がそろったので、表の全部とちょうど同じかを見る
  assert.deepStrictEqual(IDS_171, rows, 'IDS_171 が計画の「変異の表」の od- の行とちょうど同じでない（行の順）');
  assert.strictEqual(IDS_171.length, IDS_171_ROWS);
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170]) assert.deepStrictEqual(ids.filter((id) => /^od-/.test(id)), [], '前の版の IDS に od-');
  for (const id of IDS_171) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.17.1 '), `${id}: why`);
  }
});
// 0.18.0（計画 docs/plans/2026-11-18-180.md の「変異の表」の cw-・cs-・ct-・cp-・cu-・xe-・xn- の表）: Claude（MCP）の書く道具と残り・編集の動きと
// Notion との残りの違い。タスクを作るたびに、作ったタスクの行を表の行の順で足す（作っている間は「表の行の順に並んだ一部」を見る: 0.17.0 の R89 と同じ。
// 点検 4 の後に、表の全部とちょうど同じかを見る形にする）
const IDS_180 = [
  // 0.18.0 Task CW-1・CW-2 と点検 1 で作った行（表の行の順に）。点検 1（2026-11-22）で足したのは cw-schema-lock-code・cw-schema-autoinc・cw-snap-nochange・
  // cw-revert-dbview・cw-revert-rel・cw-revert-fit・cw-revert-size・cw-door-network・cw-door-rename-wait・cw-door-tmp・cw-door-tmp-stale・cw-mcp-roles・
  // cw-door-evict・cw-door-backpressure。cw-revert-role は CW-1 の行だが、役 mcp が入った CW-2 で足した（CR33）。cw-client-*・cw-mcp-ro-still は CT-4 で足した
  'cw-schema-backup', 'cw-schema-backup-fail', 'cw-schema-lock-code', 'cw-schema-order', 'cw-schema-autoinc', 'cw-snap-same-tx', 'cw-snap-keep10', 'cw-snap-purge',
  'cw-snap-kind', 'cw-snap-nochange', 'cw-revert-later', 'cw-revert-subpage', 'cw-revert-dbview', 'cw-revert-row', 'cw-revert-rel', 'cw-revert-fit', 'cw-revert-trim',
  'cw-revert-size', 'cw-revert-role', 'cw-door-ok-only', 'cw-door-network', 'cw-door-remove', 'cw-door-stale', 'cw-door-rename-wait', 'cw-door-tmp', 'cw-door-tmp-stale',
  'cw-door-token', 'cw-door-hello-first', 'cw-door-role', 'cw-door-cmds', 'cw-door-app-claude', 'cw-mcp-roles', 'cw-door-line-max', 'cw-door-conns', 'cw-door-evict',
  'cw-door-backpressure', 'cw-door-log', 'cw-actor-claude', 'cw-client-closed', 'cw-client-resend-tx', 'cw-client-path', 'cw-mcp-ro-still',
  // 0.18.0 持ち主の答え AQ38〜AQ41（2026-11-22）で足した cs-sum-score-setting・cs-score-*・cs-names-locked・ct-q-hits も表の行の順に。
  // 持ち主の答え AQ42〜AQ44（2026-11-23）で足した cs-sum-nosum・ct-mcp-k10-* と、CT-4 の直し（CR79）の ct-mcp-act-blank も。
  // 点検 2（2026-11-23）で足した cs-making-resend・ct-q-one-row・ct-mcp-act-one-row・ct-mcp-todo-mark と、cs-sum-type-auto・cs-md-codepoints・cs-names-overlap・
  // cs-names-dup-found・ct-act-same・ct-act-same-dup・ct-mcp-act-same・ct-mcp-task-has・ct-mcp-fix-found・ct-mcp-append-empty・ct-mcp-task-empty・ct-mcp-md-too-big も
  // 0.18.0 Task CS-1（要約の作り方の部品）・CS-2（Claude の要約の書き戻しと making）・CS-3（Claude の名前の直し）・CT-1（Claude の ToDo とタスク）・CT-2（Claude の白紙のページと書き足し）・CT-3（データベースの問い合わせと行）
  'cs-sum-pipeline', 'cs-sum-strip', 'cs-sum-cite', 'cs-sum-ground', 'cs-sum-mark', 'cs-sum-making', 'cs-sum-wait', 'cs-sum-nosum', 'cs-sum-base', 'cs-sum-live', 'cs-sum-blank', 'cs-sum-type-auto', 'cs-md-codepoints',
  'cs-sum-score-setting', 'cs-making-signal', 'cs-making-resend', 'cs-score-signal', 'cs-score-save', 'cs-score-resend', 'cs-score-server', 'cs-names-min', 'cs-names-title', 'cs-names-recite',
  'cs-names-rich', 'cs-names-overlap', 'cs-names-zero', 'cs-names-assignee', 'cs-names-people', 'cs-names-tasks', 'cs-names-locked', 'cs-names-dup-found',
  'ct-act-todo-only', 'ct-act-no-clear', 'ct-act-task-keep', 'ct-act-locked', 'ct-act-same', 'ct-act-same-dup', 'ct-task-once', 'ct-task-actor',
  'ct-create-row', 'ct-create-parent-live', 'ct-create-title-line', 'ct-create-db-parent', 'ct-append-blank-only', 'ct-append-end', 'ct-append-row', 'ct-append-tpl',
  'ct-q-bad-cond', 'ct-q-filter-map', 'ct-q-trash', 'ct-q-tpl', 'ct-q-safe', 'ct-q-limit', 'ct-q-minutes', 'ct-q-hits', 'ct-q-one-row', 'ct-add-minutes', 'ct-add-readonly', 'ct-add-option',
  'ct-add-lock', 'ct-add-max', 'ct-add-rel-live', 'ct-add-actor', 'ct-up-minutes-title', 'ct-up-readonly', 'ct-up-null', 'ct-row-read',
  // 0.18.0 Task CT-4（MCP の書く道具と扉の客）。cw-client-*・cw-mcp-ro-still は上の cw- の並びに
  'ct-mcp-instr', 'ct-mcp-annot', 'ct-mcp-safe', 'ct-mcp-rev-line', 'ct-mcp-act-anchor', 'ct-mcp-act-one-row', 'ct-mcp-todo-mark', 'ct-mcp-closed', 'ct-mcp-network', 'ct-mcp-filter-text', 'ct-mcp-order',
  'ct-mcp-k10-title', 'ct-mcp-k10-desc', 'ct-mcp-k10-sum', 'ct-mcp-k10-fix', 'ct-mcp-k10-rows', 'ct-mcp-k10-nocol', 'ct-mcp-act-blank', 'ct-mcp-act-same', 'ct-mcp-task-has', 'ct-mcp-fix-found', 'ct-mcp-append-empty', 'ct-mcp-task-empty', 'ct-mcp-md-too-big',
  // 0.18.0 Task CP-1（指示書: MCP のプロンプト）
  'cp-prompt-list', 'cp-prompt-nodata', 'cp-prompt-topic', 'cp-prompt-score',
  // 0.18.0 Task CU-1（Claude の書き込みの知らせ・［Claude の変更を戻す］・印）。cu-snap-count は CU-1 で足した（CR95）
  'cu-wrote-forward', 'cu-wrote-flush', 'cu-wrote-table', 'cu-menu-snaps', 'cu-toast', 'cu-pop-confirm', 'cu-pop-ime', 'cu-label', 'cu-snap-count',
  // 0.18.0 Task CH-1（ヘルプと設定のカードの文）
  'cu-card-text',
  // 0.18.0 点検 3（2026-11-23。CR106〜CR113: 窓の行と確かめの読み直し・確かめた版・打ちかけの載せ直し・知らせの並び・行の知らせの頭・窓を全面に・
  // 前のテストの抜け（CR96・CR98・CR100〜CR103）・説明の aria-describedby）
  'cu-pop-reread', 'cu-pick-reread', 'cu-revert-rev', 'cu-revert-reask', 'cu-revert-pass-rev', 'cu-memo-rebase', 'cu-memo-keep', 'cu-row-keep', 'cu-seg-keep',
  'cu-wrote-chain', 'cu-row-first', 'cu-pop-modal', 'cu-pop-modal-keys', 'cu-wrote-pane', 'cu-pop-settle', 'cu-undo-settle', 'cu-back-bad', 'cu-toast-what',
  'cu-lost-rich', 'cu-pop-tab', 'cu-pop-gone', 'cu-pop-desc',
  // 0.18.0 点検 3 の残り（2026-11-23。CR115: 行のページの題名の打ちかけ）
  'cu-title-keep',
  'cu-menu-nowrap',   // 0.18.0 Task G（前半）の直し（CR163）: 「···」のメニューの項目は折り返さない
  // 0.18.0 Task XE-1（Ctrl+Z のまとまりを約 0.5 秒と日本語入力の確定に）
  'xe-undo-mark', 'xe-undo-ime', 'xe-undo-commit', 'xe-undo-nocut', 'xe-undo-save2s', 'xe-undo-stale', 'xe-undo-flush', 'xe-undo-redo', 'xe-undo-live', 'xe-undo-fold',
  // 0.18.0 Task XE-2（何行かの素の文の貼り付け）
  'xe-paste-one', 'xe-paste-blank', 'xe-paste-split', 'xe-paste-below', 'xe-paste-keep', 'xe-paste-empty', 'xe-paste-other', 'xe-paste-head', 'xe-paste-md-keep', 'xe-paste-copy',
  // 0.18.0 Task XE-3（折り返した行の ↑↓・移る先の行）
  'xe-arrow-edge', 'xe-arrow-x', 'xe-arrow-keepx', 'xe-arrow-skip', 'xe-arrow-dbtitle', 'xe-arrow-linked', 'xe-arrow-title-out', 'xe-arrow-fixed', 'xe-arrow-nogeom',
  // 0.18.0 Task XE-4（検索の窓の Ctrl+Enter は後ろのタブ・窓は開いたまま）
  'xe-pal-keep', 'xe-pal-enter-close', 'xe-pal-focus', 'xe-pal-back', 'xe-pal-back-has', 'xe-pal-link',
  // 0.18.0 Task XE-5（文字の色のメニューの外の押しを通す）。0.17.1 の od-color の from と赤になるテストも直した（CR30）
  'xe-color-pass', 'xe-color-opener',
  // 0.18.0 Task XN-2（サイドバーの行のメニューの並びと［複製］）。xn-menu-key-off は XN-2 で足した（CR136）
  'xn-menu-order', 'xn-menu-lock', 'xn-menu-key-off', 'xn-menu-key-repeat',
  // 0.18.0 Task XN-1（ページの複製の命令）
  'xn-dup-ids', 'xn-dup-refs', 'xn-dup-back', 'xn-dup-title', 'xn-dup-place', 'xn-dup-block', 'xn-dup-lock', 'xn-dup-lockroot', 'xn-dup-trash', 'xn-dup-limit', 'xn-dup-code', 'xn-dup-toast', 'xn-dup-trash-count',
  // 0.18.0 Task XN-3（見出し4）
  'xn-h4-md', 'xn-h4-slash', 'xn-h4-paste', 'xn-h4-level', 'xn-h4-mcp', 'xn-h4-sum-keep',
  // 0.18.0 Task XN-4（/ メニューの閉じ方と語）
  'xn-slash-three', 'xn-slash-five', 'xn-slash-reset', 'xn-slash-keep-text', 'xn-slash-reopen', 'xn-slash-kana', 'xn-slash-kana-app', 'xn-slash-name', 'xn-slash-words', 'xn-slash-list',
  // 0.18.0 Task XN-5（見出しの印は乗せたとき・フォーカスのときだけ）
  'xn-mark-hover', 'xn-mark-focus',
  // 0.18.0 点検 4（2026-11-24。CR148〜CR153）で足した xe-undo-fold・xe-arrow-nogeom・xe-color-opener・xn-menu-key-repeat・xn-dup-code・xn-dup-toast・
  // xn-dup-trash-count は、上のタスクの並びの中に表の行の順で置いた
];
const PREFIX_180 = /^(cw|cs|ct|cp|cu|xe|xn)-/;
function planRows180() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-18-180.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| ((?:cw|cs|ct|cp|cu|xe|xn)-[A-Za-z0-9-]*) \|/gm)].map((m) => m[1]);
}
// 0.18.0 Task G（前半。計画の Task G「IDS_180（…の全部。表とちょうど同じ）」・CR160）で意図して変えた: 作っている間の「表の行の順に並んだ一部」から、表の全部とちょうど同じに（0.17.0 の R83 と同じ）
test('G3・0.18.0: 0.18.0 の変異が一覧にそろい、IDS_180 は計画の「変異の表」の cw-・cs-・ct-・cp-・cu-・xe-・xn- の行とちょうど同じ（行の順・243 行）。その頭の変異は IDS_180 にある。どれも決まったテストのファイルを持ち、why が 0.18.0 で始まる。前の版の頭に当たらず、前の版の IDS に 0.18.0 の頭が無い', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_180.filter((id) => !byId.has(id)), [], 'IDS_180 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_180).size, IDS_180.length, 'IDS_180 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => PREFIX_180.test(m.id) && !IDS_180.includes(m.id)).map((m) => m.id), [], 'IDS_180 に無い 0.18.0 の頭の変異がある');
  const rows = planRows180();
  // 点検 1（2026-11-22）で cw- を 14 足した（162 → 176）。持ち主の答え AQ38〜AQ41（2026-11-22）で cs- を 6・ct- を 1 足した（176 → 183）。
  // CT-4 で ct- を 3 足した（183 → 186）。持ち主の答え AQ42〜AQ44（2026-11-23）と CT-4 の直し（CR79）で cs- を 1・ct- を 7 足した（186 → 194）。
  // 点検 2（2026-11-23）の読む答えの直しで cs- を 1・ct- を 3 足した（194 → 198）。書く道具の答えと照らしの直しで cs- を 4・ct- を 8 足した（198 → 210）。
  // CU-1 で cu- を 1 足した（cu-snap-count: CR95。210 → 211）。点検 3（2026-11-23）で cu- を 22 足した（CR106〜CR113。211 → 233）。
  // 点検 3 の残りで cu- を 1 足した（cu-title-keep: CR115。233 → 234）。XN-2 で xn- を 1 足した（xn-menu-key-off: CR136。234 → 235）。
  // 点検 4（2026-11-24）で xe- を 3・xn- を 4 足した（CR148〜CR153。235 → 242）。Task G（前半）の直しで cu- を 1 足した（cu-menu-nowrap: CR163。242 → 243）
  assert.strictEqual(rows.length, 243, '計画の 0.18.0 の表（cw- 42・cs- 31・ct- 60・cp- 4・cu- 34・xe- 37・xn- 35）が読めない');
  assert.deepStrictEqual(['cw', 'cs', 'ct', 'cp', 'cu', 'xe', 'xn'].map((k) => [k, rows.filter((id) => id.startsWith(`${k}-`)).length]),
    [['cw', 42], ['cs', 31], ['ct', 60], ['cp', 4], ['cu', 34], ['xe', 37], ['xn', 35]], '計画の表の頭ごとの数が違う');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_180.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_180, rows, 'IDS_180 が計画の「変異の表」の 0.18.0 の行とちょうど同じでない（行の順）');
  // 前の版の頭の照らし（IDS_170 のテストの並びに 0.17.0 の頭と、0.17.1 の od・port を足した物）に当たらない
  for (const re of [/^(ed|rdy|clk)-/, /^edn-/, /^lg-/, /^lv-/, /^ln-/, /^(mcp|cfg|lk|ls|stl|nl|pt)-/, /^(ka|pc|lt|wd|sg|rx|bm|ci|dt|wv|pb|rn)-/, /^(eb|ek|mo|dq)-/, /^(ph|pl)-/, /^(tb|vw)-/, /^(nd|ps|lb|gv)-/, /^(mt|qm|v|v5)-/, /^i-/, /^rv-/, PREFIX_170, /^(od|port)-/]) {
    assert.deepStrictEqual(IDS_180.filter((id) => re.test(id)), [], `${re} に当たる 0.18.0 の id`);
  }
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170, IDS_171]) assert.deepStrictEqual(ids.filter((id) => PREFIX_180.test(id)), [], '前の版の IDS に 0.18.0 の頭');
  for (const id of IDS_180) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.18.0 '), `${id}: why`);
  }
});
// 0.18.1（計画 docs/plans/2026-11-25-181.md の「変異の表」の pf- の表）: PC の中の文字起こし（ローカル AI）が重い・遅れる・止まる・終わらないの直し。
// タスクを作るたびに、作ったタスクの行を表の行の順で足した。PF-6（「オフライン」の名前。第3版の承認 AQ181-13 の後）で表の行がそろった
const IDS_181 = [
  // 0.18.1 Task PF-1（スレッドと優先度）
  'pf-threads', 'pf-threads-small', 'pf-migrate', 'pf-priority',
  // 0.18.1 Task PF-2（文字起こしの間隔）
  'pf-seg-default', 'pf-seg-migrate', 'pf-seg-fallback',
  // 0.18.1 Task PF-3（遅いの覚え）
  'pf-stamp', 'pf-pace-keep',
  // 0.18.1 Task PF-4（会議の後のやり直しと残りのエンジン）
  'pf-late-count', 'pf-late-rotate', 'pf-after-rtf', 'pf-abort', 'pf-orphan', 'pf-orphan-name',
  // 0.18.1 Task PF-6（「オフライン」の名前）
  'pf-name-page', 'pf-name-mixed', 'pf-name-mcp', 'pf-name-summary',
  // 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR22・CR23。会議の後の時間切れの後の要約・録音を始めて切った頼み）
  'pf-late-summary', 'pf-cut-signal', 'pf-cut-unsent',
  // 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の決めたこと 3・4・CR25〜CR27。前の版の既定の移しを1回だけにする）
  'pf-once-mark', 'pf-once-write', 'pf-once-fresh',
];
const PREFIX_181 = /^pf-/;
function planRows181() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-25-181.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| (pf-[a-z0-9-]*) \|/gm)].map((m) => m[1]);
}
// 0.18.1 PF-6（計画 docs/plans/2026-11-25-181.md の決めたこと 10。第3版の承認 AQ181-13 の後）で意図して変えた: pf-name- の 4 行を IDS_181 に足し、表の pf- の行（19 行）とちょうど同じにした
// 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR22・CR23）で意図して変えた: 点検の直しの 3 行（pf-late-summary・pf-cut-signal・pf-cut-unsent）を IDS_181 と表に足し、22 行にした
// 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の CR25〜CR27）で意図して変えた: 一度だけの移しの 3 行（pf-once-mark・pf-once-write・pf-once-fresh）を IDS_181 と表に足し、25 行にした
test('G3・0.18.1: 0.18.1 の変異が一覧にそろい、IDS_181 は計画の「変異の表」の pf- の行とちょうど同じ（行の順）。pf- の変異は IDS_181 にある。どれも決まったテストのファイルを持ち、why が 0.18.1 で始まる。前の版の IDS に pf- が無い', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_181.filter((id) => !byId.has(id)), [], 'IDS_181 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_181).size, IDS_181.length, 'IDS_181 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => PREFIX_181.test(m.id) && !IDS_181.includes(m.id)).map((m) => m.id), [], 'IDS_181 に無い pf- の変異がある');
  const rows = planRows181();
  assert.strictEqual(rows.length, 25, '計画の 0.18.1 の表（pf- 25 行。うち PF-6 の pf-name- 4 行・点検の直しの 3 行・AQ181-14 の 3 行）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.strictEqual(rows.filter((id) => /^pf-name-/.test(id)).length, 4);
  assert.deepStrictEqual(IDS_181, rows, 'IDS_181 が計画の「変異の表」の pf- の行とちょうど同じでない（行の順）');
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170, IDS_171, IDS_180]) assert.deepStrictEqual(ids.filter((id) => PREFIX_181.test(id)), [], '前の版の IDS に pf-');
  for (const id of IDS_181) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.18.1 '), `${id}: why`);
  }
});
// 0.18.2（計画 docs/plans/2026-11-28-182.md の「変異の表」の td- の表）: 「タスク管理」を最初の起動では作らず、初めて［タスクにする］を押したときに作る。
// タスクを作るたびに、作ったタスクの行を表の行の順で足した。TD-2（知らせ）で表の行がそろった
const IDS_182 = [
  // 0.18.2 Task TD-1（最初の起動で作らない）
  'td-first-none', 'td-send-cond', 'td-make-once',
  // 0.18.2 Task TD-2（初めて作ったときの知らせ）
  'td-made-flag', 'td-made-toast',
  // 0.18.2 点検の直し（AQ182-8: Claude の make_task の答えの1行）
  'td-mcp-made',
];
const PREFIX_182 = /^td-/;
function planRows182() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-28-182.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(/^\| `?(td-[a-z0-9-]*)`? \|/gm)].map((m) => m[1]);
}
// 0.18.2 TD-2（計画 docs/plans/2026-11-28-182.md の「変異の表」）で意図して変えた: td-made-flag・td-made-toast を IDS_182 に足し、作っている間の「表の行の順に並んだ一部」から、表の td- の行（5 行）とちょうど同じにした
// 0.18.2 点検の直し（AQ182-8）で意図して変えた: td-mcp-made を足し、表の td- の行は 6 行
test('G3・0.18.2: 0.18.2 の変異が一覧にそろい、IDS_182 は計画の「変異の表」の td- の行とちょうど同じ（行の順・6 行）。td- の変異は IDS_182 にある。どれも決まったテストのファイルを持ち、why が 0.18.2 で始まる。前の版の IDS に td- が無い', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_182.filter((id) => !byId.has(id)), [], 'IDS_182 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_182).size, IDS_182.length, 'IDS_182 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => PREFIX_182.test(m.id) && !IDS_182.includes(m.id)).map((m) => m.id), [], 'IDS_182 に無い td- の変異がある');
  const rows = planRows182();
  assert.strictEqual(rows.length, 6, '計画の 0.18.2 の表（td- 6 行）が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_182.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_182, rows, 'IDS_182 が計画の「変異の表」の td- の行とちょうど同じでない（行の順）');
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170, IDS_171, IDS_180, IDS_181]) assert.deepStrictEqual(ids.filter((id) => PREFIX_182.test(id)), [], '前の版の IDS に td-');
  for (const id of IDS_182) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.18.2 '), `${id}: why`);
  }
});
// 0.19.0（計画 docs/plans/2026-11-28-190.md の「変異の表」の ds-・el- の表）: 配る物だけを置く公開のリポジトリへの切り替えと、Electron の入れ替え。
// タスクを作るたびに、作ったタスクの行を表の行の順で足す。作っている間は「表の行の順に並んだ一部」で、0.19.0 の終わり（Task G）に表の全部とちょうど同じにする（CR22）
// 0.19.0 Task G（CR22）で意図して変えた: IDS_190 は表の全部（ds- 50・el- 3 の 53 行）とちょうど同じ。G3 のテストを「表の頭からの続き」から「ちょうど同じ」にした
const IDS_190 = [
  // 0.19.0 Task DS-1（配る側の名前とエンジンのピン）
  'ds-repo', 'ds-engine-url', 'ds-ps1-repo', 'ds-open-releases',
  // 0.19.0 Task DS-2（release.yml の2か所へ出す形）
  'ds-wf-env', 'ds-wf-token-job', 'ds-wf-token-first', 'ds-wf-dist-target',
  'ds-wf-dist-guard', 'ds-wf-source-too', 'ds-wf-same-bytes', 'ds-wf-info-zip',
  'ds-wf-order', 'ds-wf-public-latest', 'ds-wf-tag-trigger', 'ds-wf-publish-ref',
  'ds-wf-token-build', 'ds-wf-publish-npm', 'ds-wf-pin', 'ds-wf-concurrency',
  'ds-wf-source-tag', 'ds-wf-tag-other', 'ds-wf-dist-readonly', 'ds-wf-draft-keep',
  'ds-wf-exe-keep', 'ds-wf-source-from-dist', 'ds-wf-latest-token', 'ds-wf-source-note',
  'ds-wf-two-phase', 'ds-wf-electron-source', 'ds-wf-redeploy-gate', 'ds-wf-needs-direct',
  'ds-wf-finished-early', 'ds-wf-phase2-pre', 'ds-wf-exe-optional', 'ds-wf-rehearsal',
  'ds-wf-dist-body-same', 'ds-wf-electron-404',
  // 0.19.0 Task DS-3（whisper-vulkan.yml を配る側へ）
  'ds-vk-repo', 'ds-vk-branch', 'ds-vk-latest', 'ds-vk-token-step', 'ds-vk-draft-first',
  // 0.19.0 Task EL-2（版の固定）と EL-1（45 の壊れる変更。el-preload は表の順のため EL-2 の commit で足した: CR31）
  'el-pin', 'el-engines', 'el-preload',
  // 0.19.0 実装の後の点検（2026-11-30。計画の「別のモデルの点検（実装の後、2026-11-30）」）。表の el- の行の後に足した（CR22 の「表の頭からの続き」のまま）
  'ds-wf-tag-first', 'ds-wf-same-empty', 'ds-wf-same-count', 'ds-wf-fail-state', 'ds-wf-ref-tag', 'ds-vk-view-err', 'ds-vk-latest-natsu',
  // 0.19.0 Task G の後の点検（2026-11-30。計画の「別のモデルの点検（Task G の後、2026-11-30）」の TG2・CR49）。表の最後の行の後に足した（表とちょうど同じのまま）
  'ds-wf-retake-gate',
];
// 実装の後の点検（2026-11-30）で意図して変えた: 表に ds- の 7 行（ds-wf- 5・ds-vk- 2）を el- の行の後に足したので 46 → 53
// Task G の後の点検（2026-11-30。TG2・CR49）で意図して変えた: 表に ds-wf-retake-gate の 1 行を最後に足したので 53 → 54
const IDS_190_ROWS = 54;   // 計画の「変異の表」の ds-・el- の行の数（ds- 51・el- 3）
// 頭 ds- は第2a1回（IDS_2A1）の ds-short-like ほか 8 つと重なる（M14）。表の行は 0.19.0 の id の形（ds-repo・ds-engine-url・ds-ps1-repo・ds-open-releases・ds-wf-・ds-vk-・el-）だけを読む
const ROW_190 = /^\| (ds-(?:repo|engine-url|ps1-repo|open-releases|wf-[a-z0-9-]+|vk-[a-z0-9-]+)|el-[a-z0-9-]+) \|/gm;
function planRows190() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-11-28-190.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(ROW_190)].map((m) => m[1]);
}
test('G3・0.19.0: 0.19.0 の変異が一覧にそろい、IDS_190 は計画の「変異の表」の ds-・el- の行とちょうど同じ（行の順・54 行）。why が 0.19.0 で始まる変異は IDS_190 にあり、ほかの ds-・el- は第2a1回の物だけ。どれも決まったテストのファイルを持つ。前の版の IDS に 0.19.0 の id が無い', { timeout: 5000 }, () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_190.filter((id) => !byId.has(id)), [], 'IDS_190 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_190).size, IDS_190.length, 'IDS_190 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => typeof m.why === 'string' && m.why.startsWith('0.19.0 ') && !IDS_190.includes(m.id)).map((m) => m.id), [], 'IDS_190 に無い 0.19.0 の変異がある');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^(ds|el)-/.test(m.id) && !IDS_190.includes(m.id) && !IDS_2A1.includes(m.id)).map((m) => m.id), [], 'IDS_190 にも第2a1回にも無い ds-・el- の変異がある');
  const rows = planRows190();
  assert.strictEqual(rows.length, IDS_190_ROWS, `計画の 0.19.0 の表（ds-・el- ${IDS_190_ROWS} 行）が読めない`);
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_190.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_190, rows.filter((id) => IDS_190.includes(id)), 'IDS_190 が表の行の順でない');
  // 0.19.0 Task G（CR22）で意図して変えた: 作っている間の「表の頭からの続き」から、表の全部とちょうど同じに
  assert.deepStrictEqual(IDS_190, rows, 'IDS_190 が計画の「変異の表」の ds-・el- の行とちょうど同じでない（行の順）');
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170, IDS_171, IDS_180, IDS_181, IDS_182, IDS_2A1]) assert.deepStrictEqual(ids.filter((id) => rows.includes(id)), [], '前の版の IDS に 0.19.0 の id');
  for (const id of IDS_190) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.19.0 '), `${id}: why`);
  }
});
// 0.20.0（計画 docs/plans/2026-12-02-200.md の「変異の表」の im- の表）: メモの画像の行。タスクを作るたびに、作ったタスクの行を表の行の順で足す。
// 作っている間は「表の行の順に並んだ一部」で、0.20.0 の終わり（Task G）に表の全部とちょうど同じにする
const IDS_200 = [
  // 0.20.0 Task IM-1（行の形）
  'im-row-name', 'im-row-width', 'im-row-text', 'im-type-table', 'im-plain-marker', 'im-plain-number', 'im-fold-strip',
  'im-row-keys', 'im-merge', 'im-set-color', 'im-type-of', 'im-fold-typed', 'im-paste-into', 'im-replace-only-empty',
  // 0.20.0 Task IM-2（置く所と見せ方）
  'im-format', 'im-size-cap', 'im-dim-cap', 'im-reencode', 'im-dedupe', 'im-ai-copy', 'im-read-name', 'im-header-first', 'im-magic', 'im-ai-cap',
  'im-ipc-sender', 'im-ipc-focus', 'im-clip-await', 'im-file-size', 'im-pick-path', 'im-csp-blob',
  // 0.20.0 Task IM-3（行の上の動き）
  'im-text-first', 'im-below', 'im-empty-replace', 'im-select-after', 'im-ratio', 'im-width-undo', 'im-viewer-esc', 'im-missing', 'im-one-file',
  'im-slash-memo', 'im-drop-pos',
  // 0.20.0 Task IM-4（消す）
  'im-discard', 'im-in-use', 'im-trash-in-use', 'im-pending', 'im-prep-quit', 'im-pending-first', 'im-temp-sweep', 'im-discard-order', 'im-disk-draft', 'im-unprepare',
  'im-confirm-live',
  // 0.20.0 Task IM-5（要約）
  'im-sum-same', 'im-sum-cap', 'im-sum-max', 'im-sum-bytes', 'im-sum-ai', 'im-sum-guards', 'im-sum-result', 'im-sum-retry', 'im-sum-rows', 'im-sum-label', 'im-sum-missing',
  // 0.20.0 Task IM-6（MCP）
  'im-mcp-block', 'im-mcp-notice', 'im-mcp-name', 'im-mcp-memo-hint', 'im-mcp-ai-only', 'im-mcp-switch',
  // 0.20.0 Task IM-7（実機の直し: Electron 45 の main の clipboard）
  'im-paste-file', 'im-paste-sync', 'im-paste-size', 'im-paste-html', 'im-clip-read', 'im-clip-png', 'im-clip-none', 'im-paste-msg',
  // 0.20.0 Task IM-8（ビットマップだけのクリップボードの確かめ: electron-smoke の 22）
  'im-dib-event', 'im-dib-main',
];
// 0.21.0 どの build かを画面に出す（計画 docs/plans/2026-12-08-build.md の「変異の表」）
const IDS_BD = ['bd-zip-file', 'bd-installer-file', 'bd-sha-check', 'bd-commit-check', 'bd-show', 'bd-ignore'];
test('G3・BD-1: build の表示の変異が一覧にそろい、IDS_BD は計画（2026-12-08-build.md）の「変異の表」の bd- の行とちょうど同じ', () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_BD.filter((id) => !byId.has(id)), [], 'IDS_BD の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^bd-/.test(m.id) && !IDS_BD.includes(m.id)).map((m) => m.id), [], 'IDS_BD に無い bd- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-08-build.md'), 'utf8');
  const at = plan.search(/^## 変異の表（頭 `bd`/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...table.matchAll(/^\| (bd-[a-z0-9-]+) \|/gm)].map((m) => m[1]), IDS_BD, 'IDS_BD が計画の「変異の表」の行とちょうど同じでない');
  for (const id of IDS_BD) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && typeof m.pattern === 'string' && m.pattern && m.why.startsWith('0.21.0 BD-1（'), id);
  }
});

// 0.21.0 ローカル AI を最初の起動で自動で取り込む（計画 docs/plans/2026-12-09-engine-auto.md の「変異の表」）
const IDS_EA = ['ea-auto-consent', 'ea-unreadable', 'ea-manual', 'ea-declined', 'ea-decline-write', 'ea-decline-state', 'ea-decline-idle', 'ea-user-clear', 'ea-chosen-auto',
  'ea-chosen-autofetch', 'ea-main-auto', 'ea-main-autofetch', 'ea-boot-auto', 'ea-notice-once', 'ea-note-decline', 'ea-decline-button',
  'ea-keep-runner', 'ea-keep-write', 'ea-keep-button', 'ea-keep-main',   // AQEA-7 で4つ足した
  'ea-space-status', 'ea-space-show'];   // AQEA-10 で2つ足した
test('G3・EA-1: 自動の取り込みの変異が一覧にそろい、IDS_EA は計画（2026-12-09-engine-auto.md）の「変異の表」の ea- の行とちょうど同じ', () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_EA.filter((id) => !byId.has(id)), [], 'IDS_EA の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^ea-/.test(m.id) && !IDS_EA.includes(m.id)).map((m) => m.id), [], 'IDS_EA に無い ea- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-09-engine-auto.md'), 'utf8');
  const at = plan.search(/^## 変異の表（頭 `ea`/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...table.matchAll(/^\| (ea-[a-z0-9-]+) \|/gm)].map((m) => m[1]), IDS_EA, 'IDS_EA が計画の「変異の表」の行とちょうど同じでない');
  for (const id of IDS_EA) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && typeof m.pattern === 'string' && m.pattern && m.why.startsWith('0.21.0 EA-1（'), id);
  }
});

// 揺れるテストを直す（計画 docs/plans/2026-12-08-flaky.md の「変異の表」）
const IDS_FL = ['fl-hold-none', 'fl-join-watchdog', 'fl-gv-inuse'];   // 第3版（FL-3）で fl-gv-inuse を足した
test('G3・FL-1: 揺れるテストの直しの変異が一覧にそろい、IDS_FL は計画（2026-12-08-flaky.md）の「変異の表」の fl- の行とちょうど同じ', () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_FL.filter((id) => !byId.has(id)), [], 'IDS_FL の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^fl-/.test(m.id) && !IDS_FL.includes(m.id)).map((m) => m.id), [], 'IDS_FL に無い fl- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-08-flaky.md'), 'utf8');
  const at = plan.search(/^## 変異の表（頭 `fl`/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...table.matchAll(/^\| (fl-[a-z0-9-]+) \|/gm)].map((m) => m[1]), IDS_FL, 'IDS_FL が計画の「変異の表」の行とちょうど同じでない');
  for (const id of IDS_FL) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && typeof m.pattern === 'string' && m.pattern && /^FL-\d+（/.test(m.why), id);
  }
});

// CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の「変異の表」）。頭は cim（ci は ci-noon が使っている）
const IDS_CI = [
  'cim-push-all', 'cim-no-dispatch', 'cim-full-mutate', 'cim-full-elnode', 'cim-over-gate', 'cim-release-full', 'cim-dispatch-default', 'cim-call-default',
];
test('G3・CI-1: CI の使う時間を減らす変異が一覧にそろい、IDS_CI は計画（2026-12-08-ci.md）の「変異の表」の cim- の行とちょうど同じ', () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_CI.filter((id) => !byId.has(id)), [], 'IDS_CI の変異が一覧に無い');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^cim-/.test(m.id) && !IDS_CI.includes(m.id)).map((m) => m.id), [], 'IDS_CI に無い cim- の変異がある');
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-08-ci.md'), 'utf8');
  const at = plan.search(/^## 変異の表（頭 `cim`/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...table.matchAll(/^\| (cim-[a-z0-9-]+) \|/gm)].map((m) => m[1]), IDS_CI, 'IDS_CI が計画の「変異の表」の行とちょうど同じでない');
  for (const id of IDS_CI) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.pattern === 'string' && m.pattern.length > 0, `${id}: pattern`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('CI-1（'), `${id}: why`);
  }
});
const ROW_200 = /^\| (im-[a-z0-9-]+) \|/gm;
function planRows200() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plans', '2026-12-02-200.md'), 'utf8');
  const at = plan.search(/^## 変異の表（直しを1つ戻すと/m);
  assert.ok(at > 0, '計画の「変異の表」の節が無い');
  const table = plan.slice(at, plan.indexOf('\n## ', at + 5));
  return [...table.matchAll(ROW_200)].map((m) => m[1]);
}
// 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の Task G）で意図して変えた: IDS_200 は計画の「変異の表」の im- の行とちょうど同じ（前は表の順に並んだ一部）
test('G3・0.20.0: 0.20.0 の変異が一覧にそろい、IDS_200 は計画の「変異の表」の im- の行とちょうど同じ。why が 0.20.0 で始まる変異は IDS_200 にある', () => {
  const byId = new Map(MUTANTS.map((m) => [m.id, m]));
  assert.deepStrictEqual(IDS_200.filter((id) => !byId.has(id)), [], 'IDS_200 の変異が一覧に無い');
  assert.strictEqual(new Set(IDS_200).size, IDS_200.length, 'IDS_200 に重なり');
  assert.deepStrictEqual(MUTANTS.filter((m) => typeof m.why === 'string' && m.why.startsWith('0.20.0 ') && !IDS_200.includes(m.id)).map((m) => m.id), [], 'IDS_200 に無い 0.20.0 の変異がある');
  assert.deepStrictEqual(MUTANTS.filter((m) => /^im-/.test(m.id) && !IDS_200.includes(m.id)).map((m) => m.id), [], 'IDS_200 に無い im- の変異がある');
  const rows = planRows200();
  assert.ok(rows.length >= IDS_200.length, '計画の 0.20.0 の表が読めない');
  assert.strictEqual(new Set(rows).size, rows.length, '計画の表に重なり');
  assert.deepStrictEqual(IDS_200.filter((id) => !rows.includes(id)), [], '計画の「変異の表」に無い変異');
  assert.deepStrictEqual(IDS_200, rows, 'IDS_200 が計画の「変異の表」の行とちょうど同じでない');
  for (const ids of [IDS_132, IDS_140, IDS_150, IDS_151, IDS_160, IDS_170, IDS_171, IDS_180, IDS_181, IDS_182, IDS_190, IDS_2A1]) assert.deepStrictEqual(ids.filter((id) => rows.includes(id)), [], '前の版の IDS に 0.20.0 の id がある');
  for (const id of IDS_200) {
    const m = byId.get(id);
    assert.ok(Array.isArray(m.tests) && m.tests.length > 0 && m.tests.every((t) => /^test\/[^/]+\.test\.js$/.test(t)), `${id}: tests`);
    assert.ok(typeof m.why === 'string' && m.why.startsWith('0.20.0 '), `${id}: why`);
  }
});
