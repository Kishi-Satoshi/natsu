/*
 * ci.test.js — CI（.github/workflows/ci.yml）の形を固定する（第0a回 G1）
 *
 *  - Linux と Windows の両方で npm test とゲートを回す
 *  - Windows の取得で改行を変えない（変えると \n を探すテストが落ちる）
 *  - 履歴ごと取る（gate.test.js が古いコミットを読む）
 *  - ゲートの基準が使えない値（0 の並び・履歴に無い）でも落ちない
 *  - Windows では .ps1 を Windows PowerShell 5.1 で構文解析し、BOM と CRLF を確かめる
 *  - release.yml は natsu-v* のタグだけで動き、ci が緑のときだけリリースする（G1-2）
 *
 * GitHub Actions は手元で回せないので、YAML を文字列として読む（test/helpers/yml.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { jobsOf, stepsOf } = require('./helpers/yml');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('ci.yml: Linux と Windows で、改行を変えずに履歴ごと取り、npm test とゲートを回す', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.ok(!/\t/.test(ci), 'YAML にタブがある');
  assert.match(ci, /^  workflow_call:/m);
  // 動かす OS は plan のジョブ（tools/ci-plan.js。形は ci-plan.test.js）が決める。全部走る回は両方
  assert.deepStrictEqual(require('../tools/ci-plan').decide({ event: 'workflow_dispatch', files: [], done: null }).os, ['ubuntu-latest', 'windows-latest']);
  const st = stepsOf(jobsOf(ci).test);
  const iCrlf = st.findIndex((s) => s.includes('git config --global core.autocrlf false'));
  const iCo = st.findIndex((s) => /uses: actions\/checkout@v4/.test(s));
  assert.ok(iCrlf >= 0 && iCrlf < iCo, '改行の変換を止める前に checkout している');
  assert.match(st[iCo], /fetch-depth: 0/);
  assert.ok(st.some((s) => /node-version: '24'/.test(s)));
  assert.ok(st.some((s) => /^\s*npm test/m.test(s) && s.includes('# skipped')), '飛ばしたテストの数を見ていない');
  const gate = st.find((s) => s.includes('node tools/risk.js --base "$BASE" --head HEAD'));
  assert.ok(gate, 'ゲートのステップが無い');
  assert.ok(gate.includes('^0+$'), '新しいブランチ・タグの push（before が 0 の並び）で risk.js が落ちる');
  assert.ok(gate.includes('git cat-file -e "$BASE^{commit}"'), '履歴に無い基準（force-push の後）で risk.js が落ちる');
});

// CI の直し（run 39583796615 の Windows）: テスト全部を回す段は、一時フォルダ（os.tmpdir() が読む TEMP・TMP）を作業のディスク（RUNNER_TEMP）に置いてから回す。
// 既定の C: の %TEMP% では、場面の DB・JSON の fsync とファイルを多く書くテストが遅くなり、場面が見張りに当たった
test('ci.yml: Windows でテスト全部を回す段（test と electron-smoke）は、TEMP・TMP を RUNNER_TEMP の下にしてから回す', () => {
  const jobs = jobsOf(read('.github/workflows/ci.yml'));
  const steps = [
    stepsOf(jobs.test).find((s) => /^\s*npm test/m.test(s)),
    stepsOf(jobs['electron-smoke']).find((s) => s.includes('--test --test-reporter=tap "test/*.test.js"')),
  ];
  for (const st of steps) {
    assert.ok(st, 'テスト全部を回す段が無い');
    const set = st.indexOf('export TEMP="$(cygpath -w "$RUNNER_TEMP/natsu-tmp")" TMP="$(cygpath -w "$RUNNER_TEMP/natsu-tmp")"');
    assert.ok(set >= 0, 'TEMP・TMP を RUNNER_TEMP の下にしていない');
    assert.ok(st.indexOf('mkdir -p "$RUNNER_TEMP/natsu-tmp"') >= 0 && st.indexOf('mkdir -p "$RUNNER_TEMP/natsu-tmp"') < set, '一時フォルダを作る前に TEMP にしている');
    assert.ok(set < st.search(/^\s*(npm test|ELECTRON_RUN_AS_NODE=1 node_modules)/m), 'テストを回した後に TEMP を変えている');
  }
  // test のジョブは Linux でも回るので、Windows のときだけ変える（Linux の os.tmpdir() は TMPDIR を読み、TEMP は見ない）
  assert.match(steps[0], /if \[ "\$RUNNER_OS" = "Windows" \]; then\n\s+mkdir -p "\$RUNNER_TEMP\/natsu-tmp"/);
});

test('ci.yml: Windows では .ps1 を Windows PowerShell 5.1 で構文解析し、BOM と CRLF を確かめる', () => {
  const ci = read('.github/workflows/ci.yml');
  const st = stepsOf(jobsOf(ci).test);
  const parse = st.find((s) => s.includes('Parser]::ParseFile'));
  assert.ok(parse, '構文解析のステップが無い');
  assert.match(parse, /^\s*if: runner\.os == 'Windows'$/m);
  assert.match(parse, /^\s*shell: powershell$/m);
  assert.ok(parse.includes('GetEncoding(932)'), 'BOM が無いときの読まれ方（CP932）を試していない');
  assert.ok(!/pwsh/.test(ci), 'PowerShell 7 で解析している');
  const bom = st.find((s) => s.includes('0xEF') && s.includes('i/crlf'));
  assert.ok(bom, 'BOM と CRLF のステップが無い');
  assert.match(bom, /^\s*if: runner\.os == 'Windows'$/m);
});

// ---------------------------------------------------------------- engine-smoke（第0b回 Task 8。RF1・RF10）
// 本物の取得元に届くかと、日本語の名前のフォルダで本物のエンジンが起動するかは、Windows の CI でだけ見る。
// ここでは、ジョブの形と tools/engine-smoke.js が確かめる中身を文字で固定する。
test('ci.yml: Windows で、ピンの取得元に届くかを見て、日本語の名前のフォルダでエンジンを起動する（RF1・RF10）', () => {
  const j = jobsOf(read('.github/workflows/ci.yml'))['engine-smoke'];
  assert.ok(j, 'engine-smoke のジョブが無い');
  assert.match(j, /^    runs-on: windows-latest$/m);
  const st = stepsOf(j);
  const iCrlf = st.findIndex((s) => s.includes('git config --global core.autocrlf false'));
  assert.ok(iCrlf >= 0 && iCrlf < st.findIndex((s) => /uses: actions\/checkout@v4/.test(s)));
  assert.ok(st.some((s) => /uses: actions\/cache@v4/.test(s) && s.includes("hashFiles('src/engine-manifest.js', 'tools/engine-smoke.js')")));
  assert.ok(st.some((s) => s.includes('node tools/engine-smoke.js --pins')));
  assert.ok(st.some((s) => s.includes('node tools/engine-smoke.js --start')));
});
test('engine-smoke.js: é・日本語・𠮷 のフォルダに置き、アプリと同じ engineSpawnPlan で起動し、絶対パスでは落ちることも見る', () => {
  const s = read('tools/engine-smoke.js');
  assert.ok(s.includes("'Jé 日本語ユーザー𠮷'"));
  assert.ok(s.includes('engineSpawnPlan(') && s.includes('fetchFile(') && s.includes('listZip('));
  assert.ok(s.includes("'--vad-model'") && s.includes('/inference'), 'VAD を読ませていない（VAD は最初の文字起こしで読む）');
  assert.match(s, /負の確かめ/);
  // 文字は注釈と関数にも残るので、start() が結果に数えて呼んでいるかまで見る（呼ばないと、相対パスの緑が RF1 の証にならない）
  const st = s.slice(s.indexOf('async function start()'));
  assert.ok(/rs\.push\(report\(await smokeWhisperAbsolute\(/.test(st.slice(0, st.indexOf('\n}'))), 'start() で負の確かめを呼んでいない');
  assert.ok(!/api\.github\.com/.test(s));
});
test('engine-smoke.js: 本物の CDN で、キャッシュがあっても毎回、取り消してから続きを取る。コードページはレジストリから読む', () => {
  const s = read('tools/engine-smoke.js');
  assert.ok(s.includes("resumeCheck('whisper-vad', 400 * 1024)"), 'HF の CDN で続きからを試していない');
  assert.ok(s.includes("resumeCheck('whisper-engine', 1024 * 1024)"), 'GitHub の CDN で続きからを試していない');
  // 計画の変異確認の「resumeCheck をキャッシュがあるとき飛ばす」を赤にする（文字があるだけでは、if で包んでも緑のまま）
  const head = s.slice(s.indexOf('async function start()'), s.indexOf("resumeCheck('whisper-engine', 1024 * 1024)"));
  assert.ok(head.includes("resumeCheck('whisper-vad', 400 * 1024)"), 'start の頭で続きからを試していない');
  assert.ok(!/\bif\b|\?|&&|\|\||cache/i.test(head), 'キャッシュの有無などで、続きからの確かめを飛ばしうる');
  // resumeCheck の中でキャッシュを見て早く返しても、毎回の続きからにならない
  const i = s.indexOf('async function resumeCheck(');
  const rc = s.slice(i, s.indexOf('\n}', i));
  assert.ok(i >= 0 && !/CACHE|existsSync|obtain\(/.test(rc), 'resumeCheck の中でキャッシュを見ている');
  assert.ok(s.includes('Control\\\\Nls\\\\CodePage') && s.includes("'ACP'") && s.includes("'OEMCP'"), 'ANSI のコードページを読んでいない');
  assert.ok(!/\bchcp\b/.test(s), 'chcp は ANSI ではない');
});

// ---------------------------------------------------------------- 0.22.3 Task D0（計画 docs/plans/2026-12-13-0.22.3.md。書式と段を確かめる。コードの前）
// Windows の engine-smoke のジョブで1回、DLL の中の書式の字・日本語の名前のフォルダで起こした標準エラーの全部（起こしてからのミリ秒つき）・
// Windows SDK のヘッダーの数を、頭が「D0: 」の行で記録に出す。結果の OK／NG には数えず、落ちてもジョブを止めない（full=false の回でも動く）。
const smoke = () => require('../tools/engine-smoke');
test('D0: ci.yml の engine-smoke は --start の後に --d0 の段を持ち、その段は落ちてもジョブを止めず（continue-on-error）、--start が赤でも走り、full の印に関わらず動く', () => {
  const j = jobsOf(read('.github/workflows/ci.yml'))['engine-smoke'];
  const st = stepsOf(j);
  const iStart = st.findIndex((s) => s.includes('node tools/engine-smoke.js --start'));
  const iD0 = st.findIndex((s) => /^\s*run: node tools\/engine-smoke\.js --d0$/m.test(s));
  assert.ok(iD0 >= 0, '--d0 の段が無い');
  assert.ok(iStart >= 0 && iStart < iD0, '--d0 の段が --start より前');
  const d = st[iD0];
  assert.match(d, /^\s*name: .*Task D0/m);
  assert.match(d, /^\s*continue-on-error: true$/m);
  assert.match(d, /^\s*if: \$\{\{ !cancelled\(\) \}\}$/m);
  assert.match(d, /^\s*timeout-minutes: \d+$/m);
  assert.match(d, /^\s*shell: bash$/m);
  assert.ok(!/inputs\.full/.test(d) && !/inputs\.full/.test(j), 'full の回でしか動かない');
});

test('D0: 文字の切り出し（asciiRuns）は 0x20〜0x7E とタブ・改行の4字以上の並びを、場所と一緒に1回ずつ渡す', () => {
  const { asciiRuns } = smoke();
  const buf = Buffer.concat([Buffer.from([0, 1]), Buffer.from('abc'), Buffer.from([0]), Buffer.from('flash attn = %d\n'), Buffer.from([0xff]), Buffer.from('dot2')]);
  const got = [];
  asciiRuns(buf, 4, (off, s) => got.push([off, s]));
  assert.deepStrictEqual(got, [[6, 'flash attn = %d\n'], [23, 'dot2']]);
});

test('D0: 書式の字の当たり（d0FormatHits）は計画の挙げた書式（装置の行・flash attn・部品・GPU の準備・モデル・誤りの行）を拾い、無い物は 0 で残す', () => {
  const { d0FormatHits, D0_REQUIRED } = smoke();
  const strs = [
    'ggml_vulkan: %zu = %s (%s) | uma: %d | fp16: %s | bf16: %d | fp4: %d | warp size: %zu | shared memory: %d | int dot: %d | matrix cores: %s\n',
    '%s: flash attn = %d\n', '%s: loaded %s backend from %s\n', 'whisper_backend_init_gpu', "%s: loading model from '%s'\n",
    'ggml_vulkan: device lost on %s', 'ggml_vulkan: Failed to allocate pinned memory (', 'KHR_coopmat', 'GGML_VK_DISABLE_COOPMAT', 'zzzz',
    '%s: using %s backend\n', '??$move@AEAUvad_segment_info@whisper_state@@@std@@YA$$QEAU@Z',
  ];
  const buf = Buffer.from(strs.join('\0'), 'latin1');
  const r = d0FormatHits(buf);
  const labels = new Set(r.hits.map((h) => h.label));
  for (const l of ['装置の行', 'flash attn', '部品を読んだ行', 'GPU の準備', 'モデル', 'device lost', 'pinned memory', '装置の値', '環境の変数']) assert.ok(labels.has(l), l);
  assert.ok(!r.hits.some((h) => h.s === 'zzzz' || h.s.startsWith('?')), '関わらない字（MSVC の飾った名前を含む）を拾った');
  assert.strictEqual(r.hits.find((h) => h.s === '%s: using %s backend\n').label, 'GPU の準備');
  assert.ok(r.hits.every((h) => Number.isInteger(h.off) && buf.toString('latin1', h.off, h.off + h.s.length) === h.s), '場所が字と合わない');
  assert.ok(D0_REQUIRED.includes('device fault') && D0_REQUIRED.includes('waitForFences') && D0_REQUIRED.includes('ggml_vulkan: error'));
  assert.strictEqual(r.count['device fault'], 0);
  assert.strictEqual(r.count['装置の行'], 1);
  // 同じ字は1回だけ
  assert.strictEqual(d0FormatHits(Buffer.from(`${strs[1]}\0${strs[1]}`, 'latin1')).hits.length, 1);
});

test('D0: 標準エラーの行（d0Lines）は塊をまたぐ行を、改行が届いたときのミリ秒で1行にし、CR を外し、終わりに残った切れ端も出す。UTF-8 の字が塊で割れても化けない', () => {
  const { d0Lines } = smoke();
  const b = d0Lines();
  b.push(Buffer.from('load_backend: loaded CPU'), 5);
  b.push(Buffer.from(' backend from x\r\nwhisper_'), 9);
  b.push(Buffer.from('init: 日本\nend'), 11);
  b.end(20);
  assert.deepStrictEqual(b.lines.map((l) => [l.ms, l.text]), [[9, 'load_backend: loaded CPU backend from x'], [11, 'whisper_init: 日本'], [20, 'end']]);
  // 割れた UTF-8
  const c = d0Lines();
  c.push(Buffer.from([0xe6, 0x97]), 1);
  c.push(Buffer.concat([Buffer.from([0xa5]), Buffer.from('\n')]), 2);
  c.end(3);
  assert.deepStrictEqual(c.lines.map((l) => l.text), ['日']);
});

test('D0: 段（d0Stages）は最初の字・最後の部品・モデル・GPU の準備・装置の行のミリ秒を拾い、順（部品 → モデル → GPU の準備 → 準備）を見る', () => {
  const { d0Stages } = smoke();
  const lines = [
    { ms: 3, text: 'load_backend: loaded RPC backend from a' },
    { ms: 7, text: 'load_backend: loaded CPU backend from b' },
    { ms: 9, text: "whisper_init_from_file_with_params_no_state: loading model from '..\\models\\x.bin'" },
    { ms: 15, text: 'whisper_backend_init_gpu: no GPU found' },
  ];
  const s = d0Stages(lines, 40);
  assert.deepStrictEqual({ first: s.first, backend: s.backend, model: s.model, gpu: s.gpu, device: s.device }, { first: 3, backend: 7, model: 9, gpu: 15, device: null });
  assert.strictEqual(s.order, 'その順');
  assert.strictEqual(d0Stages([lines[2], { ms: 10, text: 'load_backend: loaded CPU backend from b' }, lines[3]], 40).order, '違う');
  assert.strictEqual(d0Stages(lines.slice(0, 2), 40).order, '分からない');
  assert.strictEqual(d0Stages([{ ms: 2, text: 'ggml_vulkan: 0 = Intel(R) Iris(R) Xe Graphics (Intel Corporation) | uma: 1 | fp16: 1' }], null).device, 2);
});

test('D0: SDK のヘッダーの読み（sdkEnumIndex・sdkDefine・d0SdkLines）は、注と #if を除いて並びの位置を数え、#define の値を括弧と型の印ごと読み、計画の値（4・1・0x1・0x0200・0x1000）と照らす。無ければ「読めない」', () => {
  const { sdkEnumIndex, sdkDefine, d0SdkLines, sdkPick } = smoke();
  const pt = [
    'typedef enum _PROCESS_INFORMATION_CLASS {',
    '    ProcessMemoryPriority,          // 0',
    '    ProcessMemoryExhaustionInfo,',
    '    /* x, y */ ProcessAppMemoryInfo,',
    '#if (_WIN32_WINNT >= 0x0A00)',
    '    ProcessInPrivateInfo,',
    '#endif',
    '    ProcessPowerThrottling,',
    '    ProcessInformationClassMax',
    '} PROCESS_INFORMATION_CLASS;',
    '#define PROCESS_POWER_THROTTLING_CURRENT_VERSION 1',
    '#define PROCESS_POWER_THROTTLING_EXECUTION_SPEED 0x1',
    'typedef struct _PROCESS_POWER_THROTTLING_STATE {',
    '    ULONG Version;',
    '    ULONG ControlMask;',
    '    ULONG StateMask;',
    '} PROCESS_POWER_THROTTLING_STATE, *PPROCESS_POWER_THROTTLING_STATE;',
  ].join('\r\n');
  const winnt = '#define PROCESS_SET_INFORMATION            (0x0200)  \r\n#define PROCESS_QUERY_LIMITED_INFORMATION  (0x1000UL)  // x\r\n';
  assert.strictEqual(sdkEnumIndex(pt, 'PROCESS_INFORMATION_CLASS', 'ProcessPowerThrottling').index, 4);
  assert.strictEqual(sdkEnumIndex('typedef enum _E { A = 3, B, C } E;', 'E', 'C').index, 5);
  assert.strictEqual(sdkEnumIndex('typedef enum _E { A = X, B } E;', 'E', 'B').index, null);
  assert.strictEqual(sdkEnumIndex('', 'E', 'B'), null);
  assert.deepStrictEqual(sdkDefine(winnt, 'PROCESS_SET_INFORMATION'), { raw: '(0x0200)', value: 0x200 });
  assert.deepStrictEqual(sdkDefine(winnt, 'PROCESS_QUERY_LIMITED_INFORMATION'), { raw: '(0x1000UL)', value: 0x1000 });
  assert.strictEqual(sdkDefine(winnt, 'PROCESS_SET'), null);
  assert.deepStrictEqual(sdkPick(['10.0.19041.0', 'x', '10.0.26100.0', '10.0.22621.0']), ['10.0.26100.0', '10.0.22621.0', '10.0.19041.0']);
  const lines = d0SdkLines({ version: '10.0.26100.0', versions: ['10.0.26100.0'], pt, winnt });
  const has = (re) => assert.ok(lines.some((l) => re.test(l)), `${re}\n${lines.join('\n')}`);
  has(/^SDK のヘッダー: 版 10\.0\.26100\.0/);
  has(/^ProcessPowerThrottling の PROCESS_INFORMATION_CLASS の中の位置: 4（計画 4: 同じ）/);
  has(/^PROCESS_POWER_THROTTLING_CURRENT_VERSION: 1 → 1（processthreadsapi\.h。計画 1: 同じ）/);
  has(/^PROCESS_POWER_THROTTLING_EXECUTION_SPEED: 0x1 → 0x1（processthreadsapi\.h。計画 0x1: 同じ）/);
  has(/^PROCESS_SET_INFORMATION: \(0x0200\) → 0x200（winnt\.h。計画 0x200: 同じ）/);
  has(/^PROCESS_QUERY_LIMITED_INFORMATION: \(0x1000UL\) → 0x1000（winnt\.h。計画 0x1000: 同じ）/);
  has(/^PROCESS_POWER_THROTTLING_STATE: ULONG Version; ULONG ControlMask; ULONG StateMask;/);
  const off = d0SdkLines({ version: '10.0.1.0', versions: ['10.0.1.0'], pt: pt.replace('ProcessInPrivateInfo,', ''), winnt: '' });
  assert.ok(off.some((l) => /^ProcessPowerThrottling の PROCESS_INFORMATION_CLASS の中の位置: 3（計画 4: 違う）/.test(l)), off.join('\n'));
  assert.ok(off.some((l) => /^PROCESS_SET_INFORMATION: 読めない/.test(l)), off.join('\n'));
  assert.deepStrictEqual(d0SdkLines({ version: null, versions: [], pt: null, winnt: null, root: 'R' }), ['SDK のヘッダー: 読めない（R の下に um\\processthreadsapi.h のある版が無い）']);
});

test('D0: d0 はどの部分が投げても止まらず、行の頭はいつも「D0: 」で、終わりの行を書いて 0 を返す（OK／NG に数えない）', async () => {
  const { d0 } = smoke();
  const out = [];
  const code = await d0({ log: (l) => out.push(l), place: async () => { throw new Error('置けない'); }, platform: 'win32', sdkRoot: '/nonexistent-d0-root' });
  assert.strictEqual(code, 0);
  assert.ok(out.length >= 5 && out.every((l) => l.startsWith('D0: ')), out.join('\n'));
  assert.ok(out.some((l) => l.includes('置けない')) && /終わり/.test(out[out.length - 1]), out.join('\n'));
  assert.ok(out.some((l) => l.includes('SDK のヘッダー: 読めない')), out.join('\n'));
  // main は --d0 を d0 に渡し、その答え（0）で終わる（OK／NG の数えに入れない）
  const s = read('tools/engine-smoke.js');
  assert.match(s, /if \(mode === '--d0'\) return d0\(\);/);
});

test('D0: 標準エラーの字は、置き場所・一時フォルダ・利用者名・PC の名前・合い言葉の道を伏せてから記録に出す（d0Scrub）', () => {
  const { d0Scrub } = smoke();
  const subs = [['D:\\a\\_temp\\Jé 日本語ユーザー𠮷', '<置き場所>'], ['D:\\a\\_temp', '<TEMP>'], ['/secretpath', '<道>'], ['runneradmin', '<利用者>']];
  assert.strictEqual(d0Scrub('load_backend: loaded CPU backend from D:\\a\\_temp\\Jé 日本語ユーザー𠮷\\AppData\\x.dll', subs), 'load_backend: loaded CPU backend from <置き場所>\\AppData\\x.dll');
  assert.strictEqual(d0Scrub('x D:/a/_temp/y /secretpath/health C:\\Users\\runneradmin\\z C:\\Users\\Someone\\q', subs), 'x <TEMP>/y <道>/health C:\\Users\\<利用者>\\z C:\\Users\\<利用者>\\q');
});

// ---------------------------------------------------------------- release.yml（第0a回 G1-2）
// タグは natsu-v<x.y.z>。古い v* では動かさない。リリースは ci（Linux と Windows）が緑のときだけ。
const rel = () => read('.github/workflows/release.yml');

// 0.19.0 DS-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 5）で意図して変えた: タグ natsu-v* の push では起こさない
// （環境 dist は release/* の枝だけに鍵を渡し、この作業環境のプロキシはタグの push を通さない）。起こし方は release/natsu-v* の push と Run workflow の2つ
test('release.yml: release/natsu-v* の push と Run workflow だけで動き、タグ（natsu-v*・古い v*）の push では動かない', () => {
  const on = rel().slice(rel().indexOf('\non:\n'), rel().indexOf('\npermissions:'));
  assert.match(on, /^  push:\n    branches:\n      - 'release\/natsu-v\*'\n  workflow_dispatch:$/m);
  assert.ok(!/^\s+tags:/m.test(on), 'タグの push で起こす');
  assert.deepStrictEqual([...on.matchAll(/^  ([a-z_]+):/gm)].map((m) => m[1]), ['push', 'workflow_dispatch']);
  assert.ok(!/- 'v\*'|- 'release\/v\*'/.test(rel()));
});

// 0.19.0 DS-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・CR3）で意図して変えた: 配る側と今のリポジトリに書く仕事 publish を足した5つ
test('release.yml: ci を呼び、release は ci が緑のときだけ走る', () => {
  const j = jobsOf(rel());
  assert.deepStrictEqual(Object.keys(j), ['ci', 'release', 'installer', 'publish', 'help-redeploy']);   // help-redeploy は help-relnotes の Ruling R-RN3
  assert.match(j.ci, /^    uses: \.\/\.github\/workflows\/ci\.yml$/m);
  // CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の決めたこと 2・F319）で意図して変えた: リリースは変異と Electron の Node の全部のテストも回す
  assert.match(j.ci, /^    with:\n      full: true$/m, 'release.yml が ci を full で呼ばない');
  assert.match(j.release, /^    needs: ci$/m);
});

test('release.yml: タグは natsu-v<x.y.z> の形で、natsu-v を外した版が package.json と一致する', () => {
  const r = jobsOf(rel()).release;
  assert.ok(r.includes('TAG="${INPUT_TAG:-natsu-v${VER}}"'));
  assert.ok(r.includes('^natsu-v[0-9]+\\.[0-9]+\\.[0-9]+$'));
  assert.ok(r.includes('"${TAG#natsu-v}" != "$VER"'));
  assert.ok(!r.includes('${TAG#v}'));
});

test('release.yml: ゲートとチェックリストは前の natsu-v タグから（無ければ前の v タグ）', () => {
  const r = jobsOf(rel()).release;
  assert.ok(r.includes("--match 'natsu-v*' HEAD^") && r.includes("--match 'v*' HEAD^"));
  assert.ok(r.includes('node tools/risk.js --base "$PREV" --head HEAD --checklist RELEASE-CHECK.md'));
  assert.ok(!r.includes('--base-tag'));
});

// 資産の名前は release.yml と updater.js で同じにする（第0a回 R3）
test('release.yml が作る zip の名前を、updater の ASSET_PATTERN が拾う', () => {
  const m = rel().match(/zip -q -r -X "\.\.\/([\w-]+)\$\{VER\}\.zip"/);
  assert.ok(m, 'zip の名前が読めない');
  assert.ok(require('../src/updater').ASSET_PATTERN.test(`${m[1]}0.1.0.zip`));
});

// ---------------------------------------------------------------- electron-net（第0b回 Task 9。RF2）
// 取り込み（src/engine-fetch.js の fetchFile）とテストの偽物（test/helpers/fake-net.js）が頼る net.request の
// 振る舞いを、Windows の CI で本物の Electron（第0b回は 31.7.7。第0c回から 44.9.0 でも同じ）に確かめさせる。
test('ci.yml: Windows で、本物の Electron の net.request が取り込みの前提どおりかを見る（RF2）', () => {
  const j = jobsOf(read('.github/workflows/ci.yml'))['electron-net'];
  assert.ok(j, 'electron-net のジョブが無い');
  assert.match(j, /^    runs-on: windows-latest$/m);
  assert.match(j, /^    timeout-minutes: 15$/m);
  const st = stepsOf(j);
  assert.ok(st.some((s) => s.includes('$RUNNER_TEMP') && s.includes('npm install') && s.includes('devDependencies.electron')), 'Electron を一時フォルダに入れていない');
  assert.ok(st.some((s) => s.includes('electron.exe" tools/net-smoke.js')));
});
test('net-smoke.js: 転送・Range・abort・no-store・identity・圧縮と、本番の fetchFile を本物の net.request で試し、必ず終わる', () => {
  const s = read('tools/net-smoke.js');
  for (const k of ["redirect: 'manual'", 'followRedirect()', "'Range'", 'abort()', "cache: 'no-store'", "'Accept-Encoding'", 'fetchFile(', 'net.request(',
    'gzip: true', 'app.exit(0)', 'app.exit(1)', '120000']) assert.ok(s.includes(k), k);
});

// 本物の Electron はこの機械では動かさない。代わりに、同じ確かめを偽物の net.request の上で回し、
// 確かめそのものが動くこと（偽物の前提と食い違わないこと）と、前提が崩れた net.request では NG を出して
// 終わること（いつも OK を出す確かめではないこと）を見る。
const { fakeRequest } = require('./helpers/fake-net');

// 1 つの確かめの上限は、本物の確かめ（electron-net の net-smoke.js）と同じ既定の 12 秒にする（前は 4 秒）。確かめ 7・8 は本番の fetchFile で
// 1MB を本物のディスクに書き、途中の確定ごとに fsync と記録の書き込み（jsonfile。Windows でファイルが掴まれていれば同期で最大 0.5 秒待って
// やり直す: RENAME_WAITS）をする。electron-smoke の npm test（Windows・ほかのテストと並べて走る）では、偽のサーバーが要求を全部受けた
// （+162ms）後の書き込みだけで 4 秒を越えた（CI run 39510667416。イベントループの最大の止まり 1600ms。第1a回 d873976 の 1 回目も同じ確かめ）。
// 上限は止まらないことの守りで、速さの目安ではない（中身の確かめ「8 つとも OK」は変えない）
const NET_CHECK_MS = 12000;
test('net-smoke.js: 偽物の net.request（fake-net）の上では、8 つの確かめが全部 OK で終わる', async () => {
  const { runChecks } = require('../tools/net-smoke');
  const lines = [];
  const r = await runChecks({ request: fakeRequest, log: (l) => lines.push(l), checkMs: NET_CHECK_MS });
  assert.deepStrictEqual(r.map((x) => x.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepStrictEqual(r.filter((x) => !x.ok).map((x) => x.line), []);
  assert.strictEqual(lines.filter((l) => /^OK [1-8] /.test(l)).length, 8, lines.join('\n'));
});

test('net-smoke.js: Range と Accept-Encoding を送らない net.request では、その確かめと続きからの取り込みが NG になり、残りは OK のまま終わる', async () => {
  const { runChecks } = require('../tools/net-smoke');
  const dropping = (o) => {
    const req = fakeRequest(o);
    const set = req.setHeader;
    req.setHeader = (k, v) => { if (!/^(range|accept-encoding)$/i.test(k)) set(k, v); };
    return req;
  };
  const lines = [];
  const r = await runChecks({ request: dropping, log: (l) => lines.push(l), checkMs: NET_CHECK_MS });
  assert.deepStrictEqual(r.filter((x) => !x.ok).map((x) => x.n), [3, 6, 7], lines.join('\n'));
  assert.deepStrictEqual(lines.filter((l) => /^NG /.test(l)).map((l) => l.slice(0, 4)), ['NG 3', 'NG 6', 'NG 7']);
});

test('net-smoke.js: 時間切れの NG には、その確かめで偽のサーバーが受けた要求（名前・Range・Accept-Encoding）と、イベントループの最大の止まりを書く（CI でどこで止まったか・同期の処理が止めていたかを見分ける）', { timeout: 15000 }, async () => {
  const { runChecks } = require('../tools/net-smoke');
  // 応答を受け手に渡さない net.request（要求はサーバーに届くが、受け手はずっと待つ）
  const hanging = (o) => {
    const req = fakeRequest(o);
    const emit = req.emit.bind(req);
    req.emit = (ev, ...a) => (ev === 'response' ? true : emit(ev, ...a));
    return req;
  };
  const lines = [];
  // 確かめ 7 だけを回す。上限は、要求がサーバーに届くまで（サーバーを立てる・一時フォルダを作る）より十分長くする
  // （0.3 秒では Windows の CI で要求が届く前に時間切れになり「受けた要求: 無し」で赤になった）
  const r = await runChecks({ request: hanging, log: (l) => lines.push(l), checkMs: 3000, only: [7] });
  assert.deepStrictEqual(r.map((x) => x.n), [7], lines.join('\n'));
  const ng7 = r[0];
  assert.ok(!ng7.ok, lines.join('\n'));
  assert.match(ng7.line, /3 秒で終わらない（サーバーが受けた要求: origin.*cdn.*・イベントループの最大の止まり \d+ms）/, ng7.line);
});

// electron-net のジョブを赤にするのは net-smoke.js の終了コードだけ。boot() は Electron が無いと動かないので、
// 決め方（exitCodeOf）と終わり方（finish）を取り出して、ここで押さえる（NG の行を出しても緑のまま、を防ぐ。RF2）
test('net-smoke.js: 終了コードは 8 つとも OK のときだけ 0（NG が 1 つ・空・数が足りないは 1）。出力を流し切ってからその値で終える', () => {
  const { exitCodeOf, finish, CHECKS } = require('../tools/net-smoke');
  const all = CHECKS.map(([n]) => ({ n, ok: true, line: `OK ${n}` }));
  const oneNg = all.map((r) => (r.n === 4 ? { ...r, ok: false, line: 'NG 4' } : r));
  assert.strictEqual(exitCodeOf(all), 0);
  assert.strictEqual(exitCodeOf(oneNg), 1);
  assert.strictEqual(exitCodeOf([]), 1);
  assert.strictEqual(exitCodeOf(all.slice(0, 7)), 1);
  const codes = []; const lines = []; let flushed = 0;
  const app = { exit: (c) => codes.push(c) };
  const io = { log: (l) => lines.push(l), flush: (cb) => { flushed += 1; cb(); } };
  for (const r of [all, oneNg, all.slice(0, 7), []]) finish(app, r, io);
  assert.deepStrictEqual(codes, [0, 1, 1, 1]);
  assert.strictEqual(flushed, 4);
  assert.match(lines[0], /8 件とも OK/);
  assert.match(lines[1], /NG 1 件/);
  assert.match(read('tools/net-smoke.js'), /finish\(app, await runChecks\(/, 'boot() が結果を finish に渡していない');
});
test('net-smoke.js: 確かめる前に、動いている Electron が package.json の版と同じかを見る（古い本体のまま緑にしない。EL9）', () => {
  const s = read('tools/net-smoke.js');
  assert.ok(s.includes("require('./electron-version')"));
  const boot = s.slice(s.indexOf('function boot()'));
  const iVer = boot.indexOf('versionIssue(process.versions');
  const iRun = boot.indexOf('runChecks(');
  assert.ok(iVer > 0 && iVer < iRun, '版の確かめが無いか、確かめの後にある');
  // 確かめるだけでなく、違えば止める（versionGate が「NG 版: …」を出し、流し切ってから 1 で終える。
  // 止め方そのものは test/electron-smoke.test.js が押さえる）
  const iGate = boot.indexOf('if (versionGate(app, versionIssue(process.versions');
  assert.ok(iGate > 0 && iGate < iRun, '版が違っても止めていない（versionGate の答えで return していない）');
  assert.match(boot.slice(iGate, iRun), /^\s*if \(versionGate\(app, versionIssue\(process\.versions, [^\n]*\)\)\) return;$/m);
  assert.ok(!/Electron 31 の net\.request が/.test(s.slice(0, 400)), '頭の注釈が 31 のまま');
});

// ---------------------------------------------------------------- 本体の取り込み（第0c回 EL8・EL9。C3）
test('本物の Electron を動かす全部のジョブで、npm install の後・electron.exe の前に install.js を走らせ、npx install-electron を使わない', () => {
  let seen = 0;
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const y = read(f);
    assert.ok(!/npx\s+(--no\s+)?install-electron/.test(y), `${f} が npx install-electron を使っている（31 には無く、npm に同じ名前の別の包みがある）`);
    for (const [name, job] of Object.entries(jobsOf(y))) {
      // release.yml の ci は ci.yml を呼ぶだけで steps が無い（呼ばれる ci.yml はこの輪で見る）
      if (!job.includes('\n    steps:\n')) { assert.match(job, /^    uses: \.\/\.github\/workflows\/ci\.yml$/m, `${f} の ${name} に steps が無い`); continue; }
      const st = stepsOf(job);
      st.forEach((s, k) => {
        if (!/node_modules\/electron\/dist\/electron\.exe/.test(s)) return;
        seen += 1;
        const before = st.slice(0, k);
        const iNpm = before.findIndex((x) => /npm install/.test(x));
        const iInst = before.findIndex((x) => /node node_modules\/electron\/install\.js/.test(x));
        assert.ok(iNpm >= 0 && iInst > iNpm, `${f} の ${name} の ${k + 1} 番目: electron.exe の前に（npm install の後の）install.js が無い`);
      });
    }
  }
  assert.ok(seen >= 1, '本物の Electron を動かす段が見つからない（このテストが何も見ていない）');
});

// ---------------------------------------------------------------- Node 24（第0c回 EL7。C4・RF15）
test('CI とリリースの Node は全部 24（アプリの Node 24 系に合わせる。Electron 44 の包みは 22.12 以上を求める）', () => {
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const vs = [...read(f).matchAll(/node-version: '([^']+)'/g)].map((m) => m[1]);
    assert.ok(vs.length >= 2, `${f} の setup-node が見つからない`);
    assert.deepStrictEqual([...new Set(vs)], ['24'], `${f}: ${vs.join(',')}`);
  }
});
test('npm test は TAP で出す（Node 23 から既定が spec になり、ci.yml の「# skipped」の確かめが落ちる）', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.scripts.test, 'node --test --test-reporter=tap "test/*.test.js"');
});

// ---------------------------------------------------------------- electron-smoke・リリースの煙テスト（第0c回 EL6・EL8。C5）
const idxOf = (st, re) => st.findIndex((s) => re.test(s));
// 0.10.0 PB-1 で意図して変えた（D76）: ポータブル版を作らない（NSIS だけ）
test('ci.yml の electron-smoke（Windows）: 本体を取り込み、node_modules の Electron で煙テスト → NSIS → 詰めた NaTsu.exe で煙テスト', () => {
  const j = jobsOf(read('.github/workflows/ci.yml'))['electron-smoke'];
  assert.ok(j, 'electron-smoke のジョブが無い');
  assert.match(j, /^    runs-on: windows-latest$/m);
  const st = stepsOf(j);
  assert.ok(st.some((s) => /uses: actions\/checkout@v4/.test(s) && /fetch-depth: 0/.test(s)), '履歴ごと取っていない（Task 14 のテスト全部で gate.test.js が読む）');
  const i = [/npm install --no-audit --no-fund/, /node node_modules\/electron\/install\.js/,
    /ELECTRON_RUN_AS_NODE=1 node_modules\/electron\/dist\/electron\.exe tools\/sqlite-probe\.js/,
    /electron-builder --win nsis --publish never/,
    /ELECTRON_RUN_AS_NODE=1 dist\/win-unpacked\/NaTsu\.exe tools\/sqlite-probe\.js/].map((re) => idxOf(st, re));
  assert.ok(i[0] >= 0 && i.every((v, k) => k === 0 || v > i[k - 1]), `順が違う: ${i.join(',')}`);
});
// 0.10.0 PB-1 で意図して変えた（D76）: ポータブル版を作らず、setup だけを添付する
// 0.19.0 DS-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・CR3・CR4・CR17）で意図して変えた: installer は鍵を持たず、setup を
// gh release upload でなく artifact（actions/upload-artifact を SHA で固定）で publish の仕事へ渡す。作らない条件は、公開済みの配る側に exe があるか（github.token で読む）。
// 作ったかは出力 built で渡す
test('release.yml の installer: 本体を取り込んで煙テストを通してから exe を作り、詰めた NaTsu.exe でも通してから、setup を artifact で publish の仕事へ渡す', () => {
  const job = jobsOf(read('.github/workflows/release.yml')).installer;
  const st = stepsOf(job);
  const i = [/npm install --no-audit --no-fund/, /node node_modules\/electron\/install\.js/,
    /ELECTRON_RUN_AS_NODE=1 node_modules\/electron\/dist\/electron\.exe tools\/sqlite-probe\.js/,
    /npm run dist:installer -- --publish never/,
    /ELECTRON_RUN_AS_NODE=1 dist\/win-unpacked\/NaTsu\.exe tools\/sqlite-probe\.js/,
    /uses: actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+\n\s+with:\n\s+name: installer\n\s+path: dist\/\*-setup\.exe\n/].map((re) => idxOf(st, re));
  assert.ok(i[0] >= 0 && i.every((v, k) => k === 0 || v > i[k - 1]), `順が違う: ${i.join(',')}`);
  for (const k of [1, 2, 3, 4, 5]) assert.match(st[i[k]], /^\s*if: steps\.exists\.outputs\.skip == 'false'$/m, `${k} 番目の段が、既に exe があるときも走る`);
  assert.strictEqual(i[5], st.length - 1, 'artifact で渡す段が最後でない');
  assert.ok(!/gh release (upload|edit|create)|secrets\.|environment:/.test(job.replace(/^[ \t]*#[^\n]*\n/gm, '')), 'installer が添付・公開・鍵を持つ');
  const ex = st.find((s) => /^\s*id: exists$/m.test(s));
  assert.ok(ex && ex.includes('gh api "repos/$DIST_REPO/releases/tags/$TAG" --jq \'.assets[].name\'') && /GH_TOKEN: \$\{\{ github\.token \}\}/.test(ex), '公開済みの配る側の exe を github.token で見ていない');
  assert.match(job, /^      built: \$\{\{ steps\.exists\.outputs\.skip == 'false' && 'true' \|\| 'false' \}\}/m);
});
// 0.22.2 Task L（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・M2）: 詰めた NaTsu.exe を ELECTRON_RUN_AS_NODE の無い形（形の古い MCP の登録と同じ）で
// server.js 付きで起こし、守りで何もせずに終わることを tools/launch-probe.js で見る。ci.yml の electron-smoke と release.yml の installer の、詰めた NaTsu.exe の MCP の往復の後
const LAUNCH_PROBE = 'node tools/launch-probe.js --exe dist/win-unpacked/NaTsu.exe --script dist/win-unpacked/resources/app/src/mcp/server.js';
test('XL-11 ci.yml の electron-smoke と release.yml の installer: 詰めた NaTsu.exe の MCP の往復の後に launch-probe の段（bash・ELECTRON_RUN_AS_NODE を置かない）。release は exe があるときは走らず、artifact で渡す前', () => {
  const PACKED_MCP = /node tools\/mcp-probe\.js --exe dist\/win-unpacked\/NaTsu\.exe --script dist\/win-unpacked\/resources\/app\/src\/mcp\/server\.js/;
  for (const [f, job] of [['.github/workflows/ci.yml', 'electron-smoke'], ['.github/workflows/release.yml', 'installer']]) {
    const st = stepsOf(jobsOf(read(f))[job]);
    const iMcp = idxOf(st, PACKED_MCP);
    const hits = st.map((s, k) => (s.includes('tools/launch-probe.js') ? k : -1)).filter((k) => k >= 0);
    // D257（計画 docs/plans/2026-12-29-claude-ext.md のタスク 7）で意図して変えた: 間に、拡張機能の中継を通した往復の段が1つ入る
    assert.match(st[iMcp + 1], /tools\/mcp-probe\.js .*--relay dist\/win-unpacked\/resources\/app\/src\/mcp-ext\/index\.js/, `${f}: 中継を通した往復の段が、往復のすぐ後に無い`);
    assert.deepStrictEqual(hits, [iMcp + 2], `${f}: launch-probe の段が詰めた NaTsu.exe の MCP の往復（直と中継）のすぐ後に1つだけでない（${hits.join(',')}・${iMcp}）`);
    const s = st[hits[0]];
    assert.match(s, new RegExp(`^\\s+run: ${LAUNCH_PROBE.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`, 'm'), `${f}: 引数が違う`);
    assert.match(s, /^\s+shell: bash$/m, `${f}: bash でない`);
    assert.ok(!/ELECTRON_RUN_AS_NODE/.test(s), `${f}: launch-probe の段に ELECTRON_RUN_AS_NODE がある（窓のある形で起こせない）`);
    if (job === 'installer') {
      assert.match(s, /^\s*if: steps\.exists\.outputs\.skip == 'false'$/m, 'release の launch-probe の段が、既に exe があるときも走る');
      assert.ok(hits[0] < idxOf(st, /uses: actions\/upload-artifact@/), 'release の launch-probe の段が artifact で渡した後');
    }
  }
});

test('ci.yml の electron-smoke: 小さなアプリと、テスト全部を Electron の Node で回す段が、煙テストの後・exe を作る前にある', () => {
  const st = stepsOf(jobsOf(read('.github/workflows/ci.yml'))['electron-smoke']);
  const i = [/ELECTRON_RUN_AS_NODE=1 node_modules\/electron\/dist\/electron\.exe tools\/sqlite-probe\.js/,
    /node_modules\/electron\/dist\/electron\.exe tools\/electron-smoke$/m,
    /ELECTRON_RUN_AS_NODE=1 node_modules\/electron\/dist\/electron\.exe --test --test-reporter=tap "test\/\*\.test\.js"/,
    /electron-builder --win nsis/].map((re) => idxOf(st, re));
  assert.ok(i[0] >= 0 && i.every((v, k) => k === 0 || v > i[k - 1]), `順が違う: ${i.join(',')}`);
  assert.ok(st[i[2]].includes('# skipped') && st[i[2]].includes('-gt 1'), '飛ばしたテストの数を見ていない');
  // CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の決めたこと 2・F318）で意図して変えた: Electron の Node の全部のテストは full のときだけ
  assert.match(st[i[2]], /^\s+if: \$\{\{ inputs\.full \}\}$/m, 'Electron の Node の全部のテストの段が full のときだけになっていない');
});

// CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の決めたこと 1・F317）: 作業の枝の push では動かさない。main の push・PR・Run workflow・release.yml の呼び出しで動く
test('CI-1（F317）: ci.yml は main の push・PR・Run workflow・release.yml からの呼び出しだけで動く（作業の枝の push では動かない）', () => {
  const ci = read('.github/workflows/ci.yml');
  const on = ci.slice(ci.indexOf('\non:\n'), ci.indexOf('\npermissions:'));
  assert.deepStrictEqual([...on.matchAll(/^  ([a-z_]+):/gm)].map((m) => m[1]), ['push', 'pull_request', 'workflow_dispatch', 'workflow_call']);
  assert.match(on, /^  push:\n    branches: \['main'\]$/m, 'push が main だけになっていない');
  assert.ok(!/'\*\*'/.test(on), 'すべての枝の push で動く');
});

// CI の使う時間を減らす（計画 docs/plans/2026-12-08-ci.md の決めたこと 2・F318）: 重い段は full のときだけ。full の既定は偽で、決めた4か所（変異の3つのジョブと Electron の Node の段）だけ
test('CI-1（F318）: Run workflow と呼び出しの入力 full は真か偽で既定は偽。full のときだけ動くのは、変異の3つのジョブと Electron の Node の全部のテストの段だけ', () => {
  const ci = read('.github/workflows/ci.yml');
  const on = ci.slice(ci.indexOf('\non:\n'), ci.indexOf('\npermissions:'));
  for (const ev of ['workflow_dispatch', 'workflow_call']) {
    assert.match(on, new RegExp(`^  ${ev}:\\n    inputs:\\n      full:\\n(?:        description: [^\\n]+\\n)?        type: boolean\\n        default: false$`, 'm'), `${ev} の full が真か偽・既定は偽でない`);
  }
  const jobs = jobsOf(ci);
  const gated = [];
  for (const [name, body] of Object.entries(jobs)) {
    if (/^    if: \$\{\{ inputs\.full && needs\.plan\.outputs\.mutate == 'true' \}\}$/m.test(body)) gated.push(name);
    for (const st of stepsOf(body)) if (/^\s+if: \$\{\{ inputs\.full \}\}$/m.test(st)) gated.push(`${name}: ${(st.match(/name: ([^\n]+)/) || [])[1]}`);
  }
  assert.deepStrictEqual(gated, ['electron-smoke: テスト全部を Electron の Node（ELECTRON_RUN_AS_NODE=1）でも回す', 'mutate-1', 'mutate-2', 'mutate-3', 'mutate-4']);  // 0.22.3 で意図して変えた: mutate-4 を足した
  assert.strictEqual((ci.match(/inputs\.full/g) || []).length, 6, 'full を見る所が決めた6か所（上の5か所と、plan に渡す env）でない');  // 0.22.3 で意図して変えた: mutate-4
  assert.ok(!/github\.event\.inputs/.test(ci), 'github.event.inputs を使っている（Run workflow では字、呼び出しでは呼んだ側の入力になる）');
});

// 0.9.0 O-2（RP4・F11）: 録音バーの窓の setBounds（17）を、拡大率 1.25 でもう一度本物の Electron で確かめる段が、ふだんの煙テストの後・画面を撮る前にある
test('ci.yml の electron-smoke: 17（録音バーの窓の大きさ）を拡大率 1.25 で確かめる段が、ふだんの煙テストの後・主な画面を撮る前にある', () => {
  const st = stepsOf(jobsOf(read('.github/workflows/ci.yml'))['electron-smoke']);
  const i = [/node_modules\/electron\/dist\/electron\.exe tools\/electron-smoke$/m,
    /node_modules\/electron\/dist\/electron\.exe tools\/electron-smoke --only=17 --scale=1\.25$/m,
    /electron\.exe tools\/shots /].map((re) => idxOf(st, re));
  assert.ok(i[0] >= 0 && i.every((v, k) => k === 0 || v > i[k - 1]), `順が違う: ${i.join(',')}`);
});

// 第0c回 0.3.0 の CI で見つけた: npm 11（Node 24）の npx は `npx --no electron-builder --win nsis portable` の
// `--win` を npm の設定として読み、nsis・portable を electron-builder へ渡してしまう（Unknown arguments: nsis, portable で赤）。
test('ワークフローは npx で道具を呼ばず、node_modules/.bin か npm run で呼ぶ（npx は後ろの --win などを npm の設定として読む）', () => {
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const runs = read(f).split('\n').filter((l) => /^\s*(- )?run: /.test(l) || /^\s{10,}\S/.test(l)).join('\n');
    assert.ok(!/(^|[\s'"|;&])npx\s/m.test(runs.replace(/#.*$/gm, '')), `${f} が npx を使っている`);
  }
  assert.match(read('.github/workflows/ci.yml'), /^        run: node_modules\/\.bin\/electron-builder --win nsis --publish never$/m);
});

test('ci.yml・release.yml: 引用符の無い1行の値に「: 」が無い（あると YAML として読めず、ワークフローが1つのジョブも動かずに赤になる）', { timeout: 5000 }, () => {
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const bad = [];
    read(f).split(/\r?\n/).forEach((line, i) => {
      const m = /^\s*(?:- )?[A-Za-z0-9_-]+:[ ]+(.+)$/.exec(line);
      if (!m) return;
      const v = m[1].replace(/\s+#.*$/, ''); // 後ろの「 #」からはコメント
      if (/^['"|>{[&*!#]/.test(v)) return;
      if (/: /.test(v) || /:$/.test(v)) bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
    assert.deepStrictEqual(bad, [], '引用符で囲むか、「: 」を使わない書き方にする');
  }
});

test('ci.yml・release.yml: 段の名前は UTF-8 で 200 バイトまで（記録の zip では「<番号>_<名前>.txt」が1つのファイル名になり、255 バイトを越えると Linux で取り出せない）', { timeout: 5000 }, () => {
  for (const f of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const long = read(f).split(/\r?\n/)
      .map((line) => /^\s*- name: (.+)$/.exec(line))
      .filter((m) => m && Buffer.byteLength(m[1], 'utf8') > 200)
      .map((m) => `${f}: ${Buffer.byteLength(m[1], 'utf8')} バイト: ${m[1]}`);
    assert.deepStrictEqual(long, [], '段の名前を短くする');
  }
});

// 第1a回 合流（run 39104480319）: Electron の Node で回すテストで、偽のサーバーを立てて取り込む engine-install のテストが
// 5.6 秒で見張り（5 秒）に当たった（同じ時間帯に、取り込みのテスト約 40 個がふだんの 5〜15 倍の時間だった。ふだんは 0.3 秒）。
// 5 秒の見張りは「係が止まらない誤りで npm test が終わらなくならない」ためのもので、速さの目安ではない。偽のサーバーを立てて
// ファイルを書き換えるテストの見張りは、子のプロセスを起こすテストと同じ 20 秒にする（PS_WAIT と同じ考え）
test('サーバーを立てる取り込みのテスト（engine-install・engine-fetch）の見張りは 20 秒（IO_WAIT）。ほかのテストには付けない', { timeout: 5000 }, () => {
  for (const f of ['test/engine-install.test.js', 'test/engine-fetch.test.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(src.includes('const IO_WAIT = { timeout: 20000 };'), `${f}: IO_WAIT が無い`);
    const blocks = src.split(/\n(?=test\()/).filter((b) => b.startsWith('test('));
    assert.ok(blocks.length > 10, f);
    for (const b of blocks) {
      const head = b.split('\n')[0];
      const io = /\b(smallSet|startServers)\(/.test(b);
      assert.strictEqual(head.includes(', IO_WAIT, '), io, `${f}: ${head.slice(0, 60)}`);
    }
  }
});

// ---------------------------------------------------------------- 0.10.0 PB-1（D76・決めたこと 150）: ポータブル版を作らず配らない
test('D76: ci.yml は electron-builder --win nsis --publish never・release.yml の添付は *-setup.exe だけで *-portable.exe の字が無い', () => {
  const ci = read('.github/workflows/ci.yml');
  const rel = read('.github/workflows/release.yml');
  assert.match(ci, /electron-builder --win nsis --publish never/);
  assert.match(ci, /ls -l dist\/\*-setup\.exe$/m);
  for (const [n, t] of [['ci.yml', ci], ['release.yml', rel]]) {
    assert.ok(!/portable/i.test(t.replace(/^\s*#.*$/gm, '')), `${n} にポータブル版の字がある`);
  }
  assert.ok(!/npm run dist -- /.test(rel), 'release.yml がポータブル版を作る');
});
