/*
 * stage223.diag.lib.test.js — 0.22.3 Task D1（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 1〜8・10・11・13 の純粋な部品。src/mainlib.js）
 * DG-1 engineLines（消す字の決まり）・輪（engineRing）・DG-2 engineShapeOf/engineShapeLine・DG-2b 段（bootStageOf・bootStageStep・準備と時間切れの行）・
 * DG-3 placeLine・DG-4 meetingLocalSummary・DG-6 gpuInfoOf・DG-7 tdrTimesOf/tdrLine・DG-7b cpuTimeLine・上限（dumpGate）・
 * 常駐の PowerShell の cpu の命令（Task Q の台本の cpu の枝だけを前倒し: 裁定 DG-R2）。
 * DG-5（statusCopyText の 15 行）は Task D4 で作る（裁定 DG-R1）。
 * 見本の名前・場所・PC の名前は作った物（実在の人・会社ではない）。行は Task D0 の CI の記録（run 49098119460）の本物の 1.9.5 の行の形。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const L = require('../src/mainlib');
const { titleAt } = require('./helpers/titles');

const SECRET = '/natsu-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';
const CTX = { secret: SECRET, names: ['TaroYamada', 'taroy', 'DESK-QZ81', 'desk-qz81.corp'], manual: false };
const e = (line, ms = 1000) => ({ ms, line });
const run = (lines, ctx = CTX) => L.engineLines(lines.map((l, i) => (typeof l === 'string' ? e(l, 100 * (i + 1)) : l)), ctx);
const text = (r) => r.lines.map((l) => l.replace(/^\+\d+\.\ds /, ''));

// ---------------------------------------------------------------- DG-1 engineLines
test('DG-1: 本物の 1.9.5 の行（D0 の記録）は決まった頭で通り、場所はファイルの名前だけ・モデルの名前は残る・頭の無い行と空の行は書かない', () => {
  const r = run([
    'load_backend: loaded CPU backend from C:\\Users\\TaroYamada\\AppData\\Local\\natsu\\engine\\whisper-1.9.5-vk\\ggml-cpu-cascadelake.dll',
    "whisper_init_from_file_with_params_no_state: loading model from '..\\models\\ggml-large-v3-turbo-q5_0.bin'",
    'whisper_init_with_params_no_state: use gpu    = 1',
    'whisper_init_with_params_no_state: flash attn = 1',
    'whisper_backend_init_gpu: device 0: CPU (type: 0)',
    'whisper_backend_init_gpu: no GPU found',
    '',
    "operator (): processing 'probe.wav' (32000 samples, 2.0 sec), 2 threads, 1 processors, lang = ja, task = transcribe, timestamps = 1 ...",
    'system_info: n_threads = 2 / 4 | WHISPER : VITISAI = 0 | CPU : SSE3 = 1 | AVX2 = 1 | OPENMP = 1 | REPACK = 1 | ',
  ]);
  assert.deepStrictEqual(text(r), [
    'load_backend: loaded CPU backend from …\\ggml-cpu-cascadelake.dll',
    "whisper_init_from_file_with_params_no_state: loading model from '…\\ggml-large-v3-turbo-q5_0.bin'",
    'whisper_init_with_params_no_state: use gpu    = 1',
    'whisper_init_with_params_no_state: flash attn = 1',
    'whisper_backend_init_gpu: device 0: CPU (type: 0)',
    'whisper_backend_init_gpu: no GPU found',
    'system_info: n_threads = 2 / 4 | WHISPER : VITISAI = 0 | CPU : SSE3 = 1 | AVX2 = 1 | OPENMP = 1 | REPACK = 1 | ',
  ]);
  assert.strictEqual(r.rule, 1, '頭の無い operator の行を決まりで落とした数に入れていない');
  assert.strictEqual(r.cap, 0);
  assert.match(r.lines[0], /^\+0\.1s load_backend: /, '起こしてからの秒が行の頭に無い');
  assert.match(r.lines[5], /^\+0\.6s whisper_backend_init_gpu: no GPU found$/);
});

test('DG-1・RF2213-1: 場所・引用・利用者名・PC の名前・合い言葉の道・日本語の文・辞書の語・印だけの行・手のパスの prompt を混ぜても、どれも出ない', () => {
  const lines = [
    'ggml_vulkan: device lost on Vulkan0',                                                        // 通る
    '  node 12: MUL_MAT (C:\\Users\\TaroYamada\\x.bin)',                                           // device lost の続き（場所は伏せる）
    '  total: 3 nodes',
    'whisper_model_load: C:\\Users\\Taro Yamada\\AppData\\Roaming\\settings.json loaded',                     // 空白を含む場所
    'whisper_model_load: [C:\\x\\y] bad',                                                          // [ で始まる場所
    'whisper_model_load: models\\ggml-x.bin ok',                                                   // 相対の場所
    'whisper_model_load: \\\\server\\share\\deep\\secret.txt',                                     // UNC
    'whisper_model_load: /home/taro/models/w.gguf',                                                // / の場所
    `whisper_print_usage: --request-path PATH [${SECRET}]`,                                         // 合い言葉の道（[ ] の中）
    `ggml_vulkan: request at ${SECRET}/health`,                                                     // 合い言葉の道（そのまま）
    "whisper_full: reading 'C:\\Users\\Taro Yamada\\議事録 秘密.wav' now",                           // 引用の中
    'whisper_full: user TaroYamada on DESK-QZ81 (desk-qz81.corp) taroY',                            // 利用者名と PC の名前（大文字と小文字を問わない）
    'whisper_full: 本日の議題は進捗です',                                                            // 日本語の文（0x20〜0x7E の外）
    'Alpha error Project',                                                                          // 印だけの行（頭が無い）
    'Alpha Project failed to initialize',                                                           // 辞書の英字の行（頭が無い）
    'whisper_full: prompt = Alpha Project',                                                         // 手のパスでだけ落とす
    'whisper_full: text = hello',
  ];
  const r = run(lines, { ...CTX, manual: true });
  const all = r.lines.join('\n');
  for (const bad of ['TaroYamada', 'Taro', 'Yamada', 'taro', 'DESK-QZ81', 'desk-qz81', 'secret.txt', 'server', 'share', 'AppData', 'Roaming', 'settings.json', 'w.gguf', '/home', 'models\\',
    SECRET.slice(1), '1a2b3c4d', '議事録', '本日', 'Alpha', 'C:\\', '[C:', 'deep']) {
    assert.ok(!all.includes(bad), `「${bad}」が出た:\n${all}`);
  }
  assert.ok(text(r).includes('ggml_vulkan: device lost on Vulkan0'), all);
  assert.ok(text(r).includes('  node 12: MUL_MAT （場所）'), all);
  assert.ok(text(r).includes('  total: 3 nodes'), all);
  assert.ok(text(r).includes('whisper_model_load: （場所） （場所） loaded'), all);
  assert.ok(text(r).includes('whisper_model_load: （場所） bad'), all);
  assert.ok(text(r).includes('whisper_model_load: …\\ggml-x.bin ok'), all);
  assert.ok(text(r).includes('whisper_print_usage: --request-path PATH [（伏せた）]'), all);
  assert.ok(text(r).includes('ggml_vulkan: request at （伏せた）（場所）') || text(r).includes('ggml_vulkan: request at （場所）'), all);
  assert.ok(text(r).includes("whisper_full: reading '（伏せた）' now"), all);
  assert.ok(text(r).includes('whisper_full: user （利用者） on （PC） (（PC）) （利用者）'), all);
  // 手のパスでない組では prompt・text の行も頭で通る（決まりの 7 の手のパスの分かれ）。辞書の語は whisper の行には当てない（頭で絞る）
  const managed = run(['whisper_full: prompt = abc', 'whisper_full: text = hello']);
  assert.strictEqual(managed.lines.length, 2);
  const manual = run(['whisper_full: prompt = abc', 'whisper_full: text = hello', 'whisper_model_load: n_text_ctx    = 448', 'whisper_full: ok'], { ...CTX, manual: true });
  assert.deepStrictEqual(text(manual), ['whisper_full: ok']);
  assert.strictEqual(manual.rule, 3);
});

test('DG-1: 凍らせた形（GGML_ASSERT・pinned memory の WARNING）は頭が無くても通り、terminate は通さない。誤りの形と device lost の3つの形は頭 ggml_ で通る', () => {
  const r = run([
    'D:\\a\\whisper.cpp\\whisper.cpp\\ggml\\src\\ggml-vulkan\\ggml-vulkan.cpp:5167: GGML_ASSERT(ctx->device != nullptr) failed',
    'GGML_ASSERT(x) failed',
    'WARNING: failed to allocate 512.00 MB of pinned memory',
    'WARNING: failed to free pinned memory: memory not in map',
    "terminate called after throwing an instance of 'vk::DeviceLostError'",
    'ggml_vulkan: error ErrorOutOfDeviceMemory at D:\\a\\b\\ggml-vulkan.cpp:367',
    'ggml_vulkan: vkQueueSubmit error ErrorDeviceLost at D:\\a\\b\\ggml-vulkan.cpp:1200',
    'ggml_vulkan: device lost on Vulkan0, likely caused by previous submission (nodes 10 to 20):',
    '  node 10: MUL_MAT',
    'ggml_vulkan: device lost on Vulkan0 waiting for submission (nodes 1 to 2):',
    'ggml_vulkan: device fault on Vulkan0: page fault',
    'ggml_vulkan: waitForFences error during serialized submission',
    'ggml_vulkan: Failed to allocate pinned memory (ErrorOutOfHostMemory)',
  ]);
  assert.deepStrictEqual(text(r), [
    '…\\ggml-vulkan.cpp:5167: GGML_ASSERT(ctx->device != nullptr) failed',
    'GGML_ASSERT(x) failed',
    'WARNING: failed to allocate 512.00 MB of pinned memory',
    'WARNING: failed to free pinned memory: memory not in map',
    'ggml_vulkan: error ErrorOutOfDeviceMemory at …\\ggml-vulkan.cpp:367',
    'ggml_vulkan: vkQueueSubmit error ErrorDeviceLost at …\\ggml-vulkan.cpp:1200',
    'ggml_vulkan: device lost on Vulkan0, likely caused by previous submission (nodes 10 to 20):',
    '  node 10: MUL_MAT',
    'ggml_vulkan: device lost on Vulkan0 waiting for submission (nodes 1 to 2):',
    'ggml_vulkan: device fault on Vulkan0: page fault',
    'ggml_vulkan: waitForFences error during serialized submission',
    'ggml_vulkan: Failed to allocate pinned memory (ErrorOutOfHostMemory)',
  ]);
  assert.strictEqual(r.rule, 1, 'terminate の行（MSVC の組には無い: D0-6）を落としていない');
  assert.ok(!L.ENGINE_LOG_RULES.forms.some((f) => f.test("terminate called after throwing an instance of 'x'")));
});

test('DG-1: 続きの行（頭が空白 2 つ）は device lost の行のすぐ後だけ。続きが切れたら終わり。/ だけの語は残す', () => {
  const r = run(['  node 1: early', 'ggml_vulkan: device lost on Vulkan0', '  node 2: a', '  node 3: b', 'whisper_full: x / y \\ z', '  node 4: late']);
  assert.deepStrictEqual(text(r), ['ggml_vulkan: device lost on Vulkan0', '  node 2: a', '  node 3: b', 'whisper_full: x / y \\ z']);
  assert.strictEqual(r.rule, 2);
});

test('DG-1: VAD の区間ごとの行は数にまとめ、detected と total duration は書く', () => {
  const r = run([
    'whisper_vad: detected 3 speech segments',
    'whisper_vad: Including segment 0: 0.10 - 1.20 (duration: 1.10)',
    'whisper_vad: Including segment 1: 2.00 - 3.00 (duration: 1.00)',
    'whisper_vad: total duration of speech segments: 2.10 seconds',
    'whisper_vad: vad_segment_info: orig_start: 0.10, orig_end: 1.20, vad_start: 0.00, vad_end: 1.10',
  ]);
  assert.deepStrictEqual(text(r), ['whisper_vad: detected 3 speech segments', 'whisper_vad: total duration of speech segments: 2.10 seconds', 'VAD の区間の行 3']);
  assert.strictEqual(r.rule, 0);
});

test('DG-1: 制御の字を除き（タブは残す）、輪に入れるとき 300 字・書くとき 240 字で切る。2 字以下の名前は行ごと書かない', () => {
  assert.strictEqual(L.engineLineIn('whisper_a:\u0007 b\tc\u001b[0m\u0085'), 'whisper_a: b\tc[0m');
  assert.strictEqual(L.engineLineIn(`whisper_x: ${'a'.repeat(400)}`).length, 300);
  const r = run([`whisper_x: ${'a'.repeat(400)}`, 'whisper_y:\u0000 ok']);
  assert.strictEqual(text(r)[0].length, 240);
  assert.strictEqual(text(r)[1], 'whisper_y: ok');
  const short = run(['whisper_x: by Bo here', 'whisper_x: Bobby ok', 'whisper_x: fine'], { ...CTX, names: ['Bo', '', 'PC9', ''] });
  assert.deepStrictEqual(text(short), ['whisper_x: Bobby ok', 'whisper_x: fine']);
  assert.strictEqual(short.rule, 1);
  // 名前は英数字の切れ目だけで当てる（PC9 は PC99 の中では当てない）
  const pc = run(['whisper_x: PC9 and PC99'], { ...CTX, names: ['', '', 'PC9', ''] });
  assert.deepStrictEqual(text(pc), ['whisper_x: （PC） and PC99']);
});

test('DG-1: 40 行を越えた分は終わりの 40 行を残して「上限で落とした」に数える。値でない入力で投げない', () => {
  const many = Array.from({ length: 50 }, (_, i) => `whisper_x: line ${i}`);
  const r = run(many);
  assert.strictEqual(r.lines.length, 40);
  assert.strictEqual(r.cap, 10);
  assert.strictEqual(text(r)[0], 'whisper_x: line 10');
  for (const bad of [null, undefined, 3, 'x', [null, 3, {}, { line: 5 }]]) {
    const o = L.engineLines(bad, null);
    assert.ok(Array.isArray(o.lines) && Number.isInteger(o.rule) && Number.isInteger(o.cap), JSON.stringify(bad));
  }
  assert.deepStrictEqual(L.engineLines(['whisper_x: plain'], {}).lines, ['whisper_x: plain'], '秒の無い字の行');
});

test('DG-1: 輪（engineRing）は準備までの頭 80 行と終わりの 80 行を持ち、重ねずに順に出す。行の切れ端は 2000 字まで', () => {
  const ring = L.engineRing();
  const got = L.engineRingAdd(ring, 'whisper_a: 1\r\nwhisper_a: 2\nwhis', 100);
  assert.deepStrictEqual(got, ['whisper_a: 1', 'whisper_a: 2']);
  L.engineRingAdd(ring, 'per_a: 3\n', 200);
  assert.deepStrictEqual(L.engineRingEntries(ring).map((x) => [x.ms, x.line]), [[100, 'whisper_a: 1'], [100, 'whisper_a: 2'], [200, 'whisper_a: 3']]);
  for (let i = 4; i <= 300; i++) L.engineRingAdd(ring, `whisper_a: ${i}\n`, i);
  const ent = L.engineRingEntries(ring);
  assert.strictEqual(ent.length, 160);
  assert.strictEqual(ent[0].line, 'whisper_a: 1');
  assert.strictEqual(ent[79].line, 'whisper_a: 80');
  assert.strictEqual(ent[80].line, 'whisper_a: 221');
  assert.strictEqual(ent[159].line, 'whisper_a: 300');
  // 準備の後（headOpen が偽）は頭に入れない
  const r2 = L.engineRing();
  r2.headOpen = false;
  L.engineRingAdd(r2, 'whisper_a: x\n', 1);
  assert.strictEqual(r2.head.length, 0);
  // 改行の無い長い答え: 切れ端は終わりの 2000 字まで
  const r3 = L.engineRing();
  L.engineRingAdd(r3, 'z'.repeat(5000), 1);
  assert.strictEqual(r3.part.length, 2000);
  // 終わらなかった切れ端も、書き出しの最後の行に入る
  assert.deepStrictEqual(L.engineRingEntries(r3).map((x) => x.line.length), [300]);
});

// ---------------------------------------------------------------- DG-2 engineShapeOf・engineShapeLine
const DEV = (i, name, o = {}) => `ggml_vulkan: ${i} = ${name} (Intel Corporation) | uma: 1 | fp16: ${o.fp16 ?? 1} | bf16: 0 | fp4: 0 | warp size: 32 | shared memory: 32768 | int dot: ${o.dot ?? 1} | matrix cores: ${o.mc ?? 'none'}`;
const MANAGED = { env: {}, manual: false, model: 'C:\\x\\ggml-large-v3-turbo-q5_0.bin' };
const BOOT = (gpu) => [
  'load_backend: loaded CPU backend from C:\\Users\\TaroYamada\\e\\ggml-cpu-alderlake.dll',
  'whisper_init_with_params_no_state: flash attn = 1',
  ...gpu,
];

test('DG-2: GPU（装置の行あり）・CPU だけ・装置の行の無い GPU（D0-3）の形と行', () => {
  const g = L.engineShapeOf(BOOT([DEV(0, 'Intel(R) Iris(R) Xe Graphics'), 'whisper_backend_init_gpu: using Vulkan0 backend']), MANAGED);
  assert.strictEqual(L.engineShapeLine(g), '文字起こしエンジンの形: Vulkan0（Intel(R) Iris(R) Xe Graphics・fp16 1・int dot 1・matrix cores none）・flash attn 1・CPU の部品 alderlake・モデル large-v3-turbo-q5_0・取り込んだ組・環境の変数 なし');
  const c = L.engineShapeOf(BOOT(['whisper_backend_init_gpu: device 0: CPU (type: 0)', 'whisper_backend_init_gpu: no GPU found']), { ...MANAGED, manual: true });
  assert.strictEqual(L.engineShapeLine(c), '文字起こしエンジンの形: CPU だけ・flash attn 1・CPU の部品 alderlake・モデル 手で選んだモデル・手のパス・環境の変数 なし');
  const f = L.engineShapeOf(BOOT([DEV(0, 'X'), 'whisper_backend_init_gpu: using Vulkan0 backend', 'whisper_backend_init_gpu: failed to initialize Vulkan0 backend']), MANAGED);
  assert.match(L.engineShapeLine(f), /^文字起こしエンジンの形: CPU だけ・/);
  // 装置の行が出ない（D0 の作業機と同じ。本物の GPU の PC で出るかは確かめていない）: Vulkan0 だけ
  const nodev = L.engineShapeOf(BOOT(['whisper_backend_init_gpu: device 1: Vulkan0 (type: 1)', 'whisper_backend_init_gpu: using Vulkan0 backend']), MANAGED);
  assert.match(L.engineShapeLine(nodev), /^文字起こしエンジンの形: Vulkan0・flash attn 1・/);
});

test('DG-2: 装置が2つ（使った番号の装置）・fp16 の dot2・matrix cores の4つの値・fp4 の欄が無い形・値の形が違う行', () => {
  const two = L.engineShapeOf([DEV(0, 'Intel(R) UHD Graphics'), DEV(1, 'NVIDIA GeForce RTX 3050', { fp16: 'dot2', mc: 'NV_coopmat2' }), 'whisper_backend_init_gpu: using Vulkan1 backend'], MANAGED);
  assert.match(L.engineShapeLine(two), /^文字起こしエンジンの形: Vulkan1（NVIDIA GeForce RTX 3050・fp16 dot2・int dot 1・matrix cores NV_coopmat2）・flash attn 分からない・CPU の部品 分からない・/);
  for (const mc of ['none', 'KHR_coopmat', 'NV_coopmat2', 'NV_coopmat2v']) {
    const s = L.engineShapeOf([DEV(0, 'G', { mc }), 'whisper_backend_init_gpu: using Vulkan0 backend'], MANAGED);
    assert.ok(L.engineShapeLine(s).includes(`matrix cores ${mc}）`), mc);
  }
  const nofp4 = 'ggml_vulkan: 0 = Intel(R) Iris(R) Xe Graphics (Intel Corporation) | uma: 1 | fp16: 1 | bf16: 0 | warp size: 32 | shared memory: 32768 | int dot: 1 | matrix cores: none';
  assert.ok(L.engineShapeLine(L.engineShapeOf([nofp4, 'whisper_backend_init_gpu: using Vulkan0 backend'], MANAGED)).includes('Vulkan0（Intel(R) Iris(R) Xe Graphics・fp16 1・int dot 1・matrix cores none）'));
  const odd = L.engineShapeOf([DEV(0, 'G', { fp16: 'yes', dot: 7, mc: 'magic' }), 'whisper_backend_init_gpu: using Vulkan0 backend', 'whisper_init_with_params_no_state: flash attn = 9'], MANAGED);
  assert.ok(L.engineShapeLine(odd).includes('Vulkan0（G・fp16 分からない・int dot 分からない・matrix cores 分からない）・flash attn 分からない'), L.engineShapeLine(odd));
});

test('DG-2: パスや改行を混ぜた装置の名前・形の違うモデルの名前・環境の変数は名前だけ 10 個まで（値は書かない）', () => {
  const path = L.engineShapeOf([DEV(0, 'C:\\Users\\TaroYamada\\gpu'), 'whisper_backend_init_gpu: using Vulkan0 backend'], { ...MANAGED, model: 'C:\\x\\my model.bin' });
  const line = L.engineShapeLine(path);
  assert.ok(!line.includes('TaroYamada') && !line.includes('Users'), line);
  assert.ok(line.includes('Vulkan0（分からない・'), line);
  assert.ok(line.includes('モデル 分からない'), line);
  const env = {};
  for (let i = 0; i < 11; i++) env[`GGML_VK_X${String(i).padStart(2, '0')}`] = `C:\\Users\\TaroYamada\\v${i}`;
  env.VK_INSTANCE_LAYERS = 'VK_LAYER_secret';
  env.PATH = 'C:\\Users\\TaroYamada';
  env.GGML_OTHER = '1';
  const s = L.engineShapeOf(['whisper_backend_init_gpu: no GPU found'], { ...MANAGED, env });
  const l2 = L.engineShapeLine(s);
  assert.ok(l2.endsWith('・環境の変数 GGML_VK_X00 GGML_VK_X01 GGML_VK_X02 GGML_VK_X03 GGML_VK_X04 GGML_VK_X05 GGML_VK_X06 GGML_VK_X07 GGML_VK_X08 GGML_VK_X09 ほか 2'), l2);
  assert.ok(!l2.includes('TaroYamada') && !l2.includes('secret') && !l2.includes('PATH') && !l2.includes('GGML_OTHER'), l2);
  // 投げない
  for (const bad of [null, undefined, 'x', [3, null]]) assert.match(L.engineShapeLine(L.engineShapeOf(bad, null)), /^文字起こしエンジンの形: CPU だけ・flash attn 分からない・CPU の部品 分からない・モデル 分からない・取り込んだ組・環境の変数 なし$/);
});

test('DG-2: ENGINE_SHAPE_MARKS は凍らせた表で、書式の字は D0 で DLL にあった字（engine-smoke が照らす）', () => {
  const M = L.ENGINE_SHAPE_MARKS;
  assert.ok(Object.isFrozen(M) && Object.isFrozen(M.formats));
  assert.deepStrictEqual(Object.keys(M.formats).sort(), ['ggml-vulkan.dll', 'ggml.dll', 'whisper.dll']);
  assert.ok(M.formats['ggml-vulkan.dll'].includes('ggml_vulkan: %zu = %s (%s) | uma: %d | fp16: %s | bf16: %d | fp4: %d | warp size: %zu | shared memory: %d | int dot: %d | matrix cores: %s'));
  for (const f of ['%s: using %s backend', '%s: no GPU found', '%s: failed to initialize %s backend', '%s: flash attn = %d', "%s: loading model from '%s'"]) assert.ok(M.formats['whisper.dll'].includes(f), f);
  assert.ok(M.formats['ggml.dll'].includes('%s: loaded %s backend from %s'));
  assert.deepStrictEqual([...M.fp16], ['0', '1', 'dot2']);
  assert.deepStrictEqual([...M.matrix], ['none', 'KHR_coopmat', 'NV_coopmat2', 'NV_coopmat2v']);
  // GPU_LOG_MARKS（0.15.1 GV-1 の表）は変えない
  assert.strictEqual(L.GPU_LOG_MARKS.using, 'whisper_backend_init_gpu: using Vulkan');
});

// ---------------------------------------------------------------- DG-2b 段
test('DG-2b: bootStageOf は D0 の段の印（部品・モデル・GPU の準備）だけを読み、装置の数え上げの行と VAD のモデルは段にしない', () => {
  const S = L.bootStageOf;
  assert.strictEqual(S('load_backend: loaded CPU backend from …\\ggml-cpu-x64.dll'), 'backend');
  assert.strictEqual(S('load_backend: loaded Vulkan backend from x'), 'backend');
  assert.strictEqual(S("whisper_init_from_file_with_params_no_state: loading model from '..\\m.bin'"), 'model');
  assert.strictEqual(S("whisper_vad_init_from_file_with_params: loading VAD model from '..\\v.bin'"), null);
  assert.strictEqual(S('whisper_backend_init_gpu: using Vulkan0 backend'), 'gpu');
  assert.strictEqual(S('whisper_backend_init_gpu: no GPU found\r'), 'gpu');
  assert.strictEqual(S('whisper_backend_init_gpu: failed to initialize Vulkan0 backend'), 'gpu');
  assert.strictEqual(S('whisper_backend_init_gpu: device 0: CPU (type: 0)'), null);
  for (const x of [null, 3, '', 'whisper_model_load: loading model']) assert.strictEqual(S(x), null);
});

test('DG-2b: 段の時刻（最初の字・部品は最後の物・モデルと GPU の準備は最初の物・最後の行）と、準備の行・時間切れの行', () => {
  let st = L.bootStageStep(undefined, null, 200);
  st = L.bootStageStep(st, 'load_backend: loaded CPU backend from a', 300);
  st = L.bootStageStep(st, 'load_backend: loaded Vulkan backend from b', 400);
  st = L.bootStageStep(st, "whisper_init_from_file_with_params_no_state: loading model from 'x'", 500);
  st = L.bootStageStep(st, "whisper_init_from_file_with_params_no_state: loading model from 'y'", 700);
  st = L.bootStageStep(st, 'whisper_backend_init_gpu: using Vulkan0 backend', 3100);
  st = L.bootStageStep(st, 'whisper_backend_init_gpu: no GPU found', 5000);
  st = L.bootStageStep(st, 'whisper_init_state: compute buffer', 11800);
  assert.deepStrictEqual(st, { first: 200, backend: 400, model: 500, gpu: 3100, last: 11800 });
  assert.strictEqual(L.bootReadyLine(st, 12345, 1), '文字起こしエンジン: 準備ができました（起こしてから 12.3 秒。最初の字 0.2・部品 0.4・モデル 0.5・GPU の準備 3.1・最後の行 11.8 秒・この起動で 1 回目）');
  assert.strictEqual(L.bootTimeoutLine(st, 90000, { alive: true, n: 1, limitSec: 90 }), '文字起こしエンジン: 起動が 90 秒で終わりませんでした（最後に見た段: GPU の準備・そこから 86.9 秒・最後の行から 78.2 秒・プロセス: 動いている・この起動で 1 回目）');
  // 順が違う（GPU の準備が先）: 最後に見た段は並びの後ろの物
  const odd = { first: 10, gpu: 20, model: 5000 };
  assert.ok(L.bootTimeoutLine(odd, 9000, { alive: false, n: 2, limitSec: 90 }).includes('最後に見た段: GPU の準備・そこから 9.0 秒・最後の行から 分からない・プロセス: 終わった・この起動で 2 回目'));
  // 段の無い形（何も出さない）: 分からない
  assert.strictEqual(L.bootTimeoutLine({}, 90000, { alive: true, n: 3, limitSec: 90 }), '文字起こしエンジン: 起動が 90 秒で終わりませんでした（最後に見た段: 分からない・そこから 分からない・最後の行から 分からない・プロセス: 動いている・この起動で 3 回目）');
  assert.strictEqual(L.bootReadyLine({ first: 100, last: 100 }, 900, 2), '文字起こしエンジン: 準備ができました（起こしてから 0.9 秒。最初の字 0.1・部品 分からない・モデル 分からない・GPU の準備 分からない・最後の行 0.1 秒・この起動で 2 回目）');
  assert.ok(L.bootReadyLine(null, NaN, 'x').includes('起こしてから 分からない'));
  // 最初の字は1回だけ
  assert.strictEqual(L.bootStageStep({ first: 5 }, null, 9).first, 5);
});

// ---------------------------------------------------------------- DG-3 placeLine
test('DG-3: 計算の場の様子（電源・速さの上限の段・本体の窓・録音バー・メモリ）', () => {
  const G = 2 ** 30;
  assert.strictEqual(L.placeLine(L.placeOf({ battery: true, speedLimit: 70, win: '最小化', bar: '出ている', free: 3.2 * G, total: 15.7 * G })),
    '計算の場の様子: 電源 電池・CPU の速さの上限 50〜79%・本体の窓 最小化・録音バー 出ている・メモリの空き 3.2 GB／15.7 GB');
  const B = L.speedBucket;
  assert.deepStrictEqual([100, 120, 99, 80, 79, 50, 49, 0, -1, NaN, '70', null].map(B), ['100%', '100%', '80〜99%', '80〜99%', '50〜79%', '50〜79%', '50% 未満', '50% 未満', '分からない', '分からない', '分からない', '分からない']);
  assert.strictEqual(L.placeLine(L.placeOf({})), '計算の場の様子: 電源 分からない・CPU の速さの上限 分からない・本体の窓 分からない・録音バー 分からない・メモリの空き 分からない');
  assert.strictEqual(L.placeOf({ battery: false }).power, 'AC');
  for (const w of ['前', '後ろ', '最小化']) assert.strictEqual(L.placeOf({ win: w }).win, w);
  for (const b of ['出ている', '隠した', '無い']) assert.strictEqual(L.placeOf({ bar: b }).bar, b);
  assert.strictEqual(L.placeOf({ win: 'C:\\x' }).win, '分からない');
  // 比べるのはメモリの外（電源・上限の段・窓・録音バー）。70 と 72 は同じ段
  assert.ok(L.placeSame(L.placeOf({ battery: true, speedLimit: 70, free: 1 * G, total: 8 * G }), L.placeOf({ battery: true, speedLimit: 72, free: 2 * G, total: 8 * G })));
  assert.ok(!L.placeSame(L.placeOf({ battery: true, speedLimit: 70 }), L.placeOf({ battery: true, speedLimit: 40 })));
  assert.ok(!L.placeSame(L.placeOf({ win: '前' }), L.placeOf({ win: '後ろ' })));
  assert.ok(!L.placeSame(L.placeOf({ bar: '出ている' }), L.placeOf({ bar: '隠した' })));
  assert.ok(!L.placeSame(null, L.placeOf({})));
});

// ---------------------------------------------------------------- DG-4 meetingLocalSummary
test('DG-4: 会議のまとめ（中央と最大・区間 1・偶数・数でない値を除く・PC の区間が 0 なら行なし）', () => {
  const st = { n: 18, speeds: [0.5, 0.84, 2.1, 0.9, 'x', NaN, -1], late: 0, fail: 0, audible: 1, battery: 6, behind: 15, slow: false };
  assert.strictEqual(L.meetingLocalSummary(st), 'ローカル AI の文字起こしのまとめ: 区間 18・速さ 中央 0.87 倍・最大 2.10 倍・時間切れ 0・失敗 0・音のある空 1・電池の間 6・本体が後ろの間 15・遅い PC なし');
  assert.ok(L.meetingLocalSummary({ n: 1, speeds: [0.84] }).includes('速さ 中央 0.84 倍・最大 0.84 倍'));
  assert.ok(L.meetingLocalSummary({ n: 3, speeds: [3, 1, 2] }).includes('中央 2.00 倍'));
  assert.ok(L.meetingLocalSummary({ n: 2, speeds: [] }).includes('速さ 中央 分からない・最大 分からない'));
  assert.ok(L.meetingLocalSummary({ n: 2, speeds: [1], slow: true, slowWhy: 'late' }).endsWith('遅い PC あり（late）'));
  assert.ok(L.meetingLocalSummary({ n: 2, speeds: [1], slow: true, slowWhy: 'C:\\x' }).endsWith('遅い PC あり（分からない）'));
  for (const z of [{ n: 0 }, null, undefined, {}, { n: -1 }]) assert.strictEqual(L.meetingLocalSummary(z), '');
});

// ---------------------------------------------------------------- DG-6 gpuInfoOf
test('DG-6: GPU の ID とドライバの版（3 つまで・形で照らす・名前は書かない）', () => {
  const dev = (v, d, o = {}) => ({ vendorId: v, deviceId: d, ...o });
  assert.strictEqual(L.gpuInfoOf({ gpuDevice: [dev(0x8086, 0xa7a1, { active: true, driverVersion: '32.0.101.6078' })] }), 'GPU: 8086:a7a1（使用中）・ドライバ 32.0.101.6078');
  assert.strictEqual(L.gpuInfoOf({ gpuDevice: [dev(0x8086, 0x46a6, { active: false }), dev(0x10de, 0x25a2, { active: true, driverVersion: '31.0.15.5222' })] }),
    'GPU: 8086:46a6・ドライバ 分からない、10de:25a2（使用中）・ドライバ 31.0.15.5222');
  const four = { gpuDevice: [1, 2, 3, 4].map((i) => dev(0x1000 + i, i)) };
  assert.strictEqual(L.gpuInfoOf(four).split('、').length, 3);
  assert.strictEqual(L.gpuInfoOf({ gpuDevice: [dev(0x8086, 1, { driverVersion: 'C:\\Users\\TaroYamada\\x', deviceString: 'Intel\nTaroYamada' })] }), 'GPU: 8086:0001・ドライバ 分からない');
  assert.strictEqual(L.gpuInfoOf({ gpuDevice: [dev(0x8086, 1, { driverVersion: '1.2.3.4.5.6' })] }), 'GPU: 8086:0001・ドライバ 分からない');
  for (const bad of [null, undefined, {}, { gpuDevice: [] }, { gpuDevice: [dev(-1, 2), dev(0x10000, 1), dev('8086', 1)] }]) assert.strictEqual(L.gpuInfoOf(bad), 'GPU: 分からない', JSON.stringify(bad));
});

// ---------------------------------------------------------------- DG-7 tdrTimesOf・tdrLine
const EV = (t, prov = 'Display', id = 4101, body = '') => `<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='${prov}'/><EventID Qualifiers='0'>${id}</EventID><TimeCreated SystemTime='${t}'/><Computer>DESK-QZ81</Computer></System><EventData><Data>${body}</Data></EventData></Event>`;
test('DG-7: wevtutil の XML から Display の 4101 の時刻だけを読む（0 件・3 件・同じ時刻・本文つき・壊れた XML・別の Provider）', () => {
  assert.deepStrictEqual(L.tdrTimesOf(''), []);
  const x = [EV('2026-12-13T01:31:05.1234567Z', 'Display', 4101, 'C:\\Users\\TaroYamada'), EV('2026-12-13T01:29:00.5Z'), EV('2026-12-13T01:31:05.1234567Z'),
    EV('2026-12-13T01:20:00.0Z', 'Other'), EV('2026-12-13T01:21:00.0Z', 'Display', 4100), '<Event><System><TimeCreated SystemTime=\'2026-12-13T01:00:00Z\'/>'].join('\r\n');
  assert.deepStrictEqual(L.tdrTimesOf(x), ['2026-12-13T01:29:00.500Z', '2026-12-13T01:31:05.123Z']);
  for (const bad of [null, 3, '<<<', 'not xml']) assert.deepStrictEqual(L.tdrTimesOf(bad), []);
});
test('DG-7: tdrLine は前に書いた時刻を除いて数え、最後の時刻を手元の時計で書く。読めなければ符号', () => {
  const a = L.tdrLine(['2026-12-13T01:29:00.500Z', '2026-12-13T01:31:05.123Z'], []);
  const local = (iso) => { const d = new Date(iso); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };
  assert.strictEqual(a.line, `画面のドライバのリセット: 前の 10 分に 2 回（最後 ${local('2026-12-13T01:31:05.123Z')}）`);
  assert.strictEqual(a.n, 2);
  const b = L.tdrLine(['2026-12-13T01:31:05.123Z', '2026-12-13T01:35:00.000Z'], a.seen);
  assert.strictEqual(b.n, 1);
  assert.strictEqual(b.line, `画面のドライバのリセット: 前の 10 分に 1 回（最後 ${local('2026-12-13T01:35:00.000Z')}）`);
  assert.strictEqual(L.tdrLine([], b.seen).line, '画面のドライバのリセット: 前の 10 分に 0 回');
  assert.strictEqual(L.tdrFailLine({ code: 'ENOENT' }), '画面のドライバのリセット: 読めませんでした（ENOENT）');
  assert.strictEqual(L.tdrFailLine({ code: 'C:\\x y' }), '画面のドライバのリセット: 読めませんでした（x）');
  assert.strictEqual(L.tdrFailLine(null), '画面のドライバのリセット: 読めませんでした（x）');
  assert.deepStrictEqual(L.TDR_ARGS, ['qe', 'System', "/q:*[System[Provider[@Name='Display'] and (EventID=4101) and TimeCreated[timediff(@SystemTime) <= 600000]]]", '/c:10', '/rd:true', '/f:xml']);
});

// ---------------------------------------------------------------- DG-7b cpuTimeLine
test('DG-7b: CPU の時間の行は2つのミリ秒と差とスレッド数だけ（読み方の字を書かない）', () => {
  assert.strictEqual(L.cpuTimeLine(12345, 12445, 4), '文字起こしエンジンの CPU の時間: 5 秒前 12345 ms・1 秒前 12445 ms・差 100 ms（4 秒の間）・スレッド 4');
  assert.strictEqual(L.cpuTimeLine(1000, 4800, 64), '文字起こしエンジンの CPU の時間: 5 秒前 1000 ms・1 秒前 4800 ms・差 3800 ms（4 秒の間）・スレッド 64');
  assert.strictEqual(L.cpuTimeLine(500, 400, 2), '文字起こしエンジンの CPU の時間: 5 秒前 500 ms・1 秒前 400 ms・差 -100 ms（4 秒の間）・スレッド 2');
  assert.ok(L.cpuTimeLine(999999999999999, 999999999999999, 1).includes('差 0 ms'));
  assert.ok(L.cpuTimeLine(1, 2, 65).endsWith('スレッド 分からない'));
  assert.ok(L.cpuTimeLine(1, 2, 'x').endsWith('スレッド 分からない'));
  for (const [a, b] of [[null, 5], [5, undefined], ['1', 2], [1.5, 2], [1e16, 2]]) assert.strictEqual(L.cpuTimeLine(a, b, 4), '文字起こしエンジンの CPU の時間: 読めませんでした（x）', `${a} ${b}`);
  for (const why of ['timeout', 'no-ps', 'x']) assert.strictEqual(L.cpuTimeLine(1, 2, 4, why), `文字起こしエンジンの CPU の時間: 読めませんでした（${why}）`);
  assert.strictEqual(L.cpuTimeLine(1, 2, 4, 'C:\\x'), '文字起こしエンジンの CPU の時間: 読めませんでした（x）');
  for (const l of [L.cpuTimeLine(1, 2, 4), L.cpuTimeLine(1, 9000, 4)]) assert.ok(!/止まって|GPU を待って|CPU で計算して/.test(l), l);
});

// ---------------------------------------------------------------- 上限（決めたこと 3・AQ2213-7）
test('上限: エンジンのプロセスごとに 2・会議ごとに 6・直近 24 時間で 20。超えたらその組で1回だけ知らせの印', () => {
  const C = L.DUMP_CAPS;
  assert.deepStrictEqual([C.proc, C.meeting, C.day, C.dayMs], [2, 6, 20, 86400000]);
  let st = undefined;
  const go = (proc, meeting, now) => { const r = L.dumpGate(st, proc, { meeting, now }); st = r.st; return r; };
  // プロセスごと
  let p = { n: 0, noted: false };
  const a = [];
  for (let i = 0; i < 4; i++) { const r = go(p, null, 1000 + i); p = r.proc; a.push([r.ok, r.why, r.note]); }
  assert.deepStrictEqual(a, [[true, '', false], [true, '', false], [false, 'proc', true], [false, 'proc', false]]);
  // 会議ごと（新しいプロセスを毎回）
  st = undefined;
  const b = [];
  for (let i = 0; i < 8; i++) { const r = go({ n: 0, noted: false }, 'm1', 1000 + i); b.push([r.ok, r.why, r.note]); }
  assert.deepStrictEqual(b.slice(5), [[true, '', false], [false, 'meeting', true], [false, 'meeting', false]]);
  // 次の会議は数え直す
  assert.strictEqual(go({ n: 0, noted: false }, 'm2', 2000).ok, true);
  // 24 時間
  st = undefined;
  const c = [];
  for (let i = 0; i < 22; i++) { const r = go({ n: 0, noted: false }, `m${i}`, 1000 + i); c.push([r.ok, r.why, r.note]); }
  assert.deepStrictEqual(c.slice(19), [[true, '', false], [false, '24h', true], [false, '24h', false]]);
  // 24 時間たつと戻る
  assert.strictEqual(go({ n: 0, noted: false }, 'mx', 1000 + 86400000 + 5).ok, true);
  // 覗く（数えない）
  const peek = L.dumpGate(undefined, { n: 2, noted: false }, { meeting: null, now: 1 });
  assert.strictEqual(peek.ok, false);
});

// ---------------------------------------------------------------- 常駐の PowerShell の cpu の命令（Task Q の台本の cpu の枝だけを前倒し: 裁定 DG-R2）
test('cpu の命令: 引数の無い pasterScript() は今の字と1バイトも同じ。cpu の枝は copyh の後ろ・番号つきの答え・二重引用符と改行が無い', () => {
  const base = L.pasterScript();
  assert.strictEqual(crypto.createHash('sha256').update(base).digest('hex'), '47f6e404e717f39ee8d61377225f12d2afafc3276069fb5193ab6bed8521da79');
  assert.strictEqual(L.pasterScript({}), base);
  assert.strictEqual(L.pasterScript({ cpu: false }), base);
  const s = L.pasterScript({ cpu: true });
  const cut = base.length - 2;
  assert.strictEqual(s.slice(0, cut), base.slice(0, cut), 'copyh までの字が変わった');
  assert.ok(s.endsWith(' } }') && s.indexOf(" elseif($l.StartsWith('cpu ')") > base.indexOf(" elseif($l.StartsWith('copyh ')"));
  assert.ok(!/["\r\n]/.test(s));
  assert.ok(s.includes('[System.Diagnostics.Process]::GetProcessById(') && s.includes('TotalProcessorTime.TotalMilliseconds'));
  assert.ok(s.includes("'cpu '+$a[0]+' '+$o") && s.includes("$o='x'"), '答えに命令の番号を付けていない');
  assert.ok(!/\bswitch\b/.test(s));
  assert.strictEqual((s.match(/Add-Type/g) || []).length, (base.match(/Add-Type/g) || []).length, 'Add-Type を足した');
});
test('cpu の命令: parsePasterLine は番号つきの cpu の答えを読み、形の違う答えは null。今の読みは変わらない。cpuCommand', () => {
  const P = L.parsePasterLine;
  assert.deepStrictEqual(P('cpu 8 1234'), { kind: 'cpu', id: 8, ms: 1234 });
  assert.deepStrictEqual(P('cpu 8 x\r'), { kind: 'cpu', id: 8, ms: null });
  for (const bad of ['cpu 8 -1', 'cpu x 5', 'cpu 12345678901 5', 'cpu 8 1234567890123456', 'cpu 8', 'cpu  8 1']) assert.strictEqual(P(bad), null, bad);
  assert.deepStrictEqual([P('ok'), P('123'), P('x'), P('mismatch')], [{ kind: 'ok' }, { kind: 'hwnd', value: '123' }, null, { kind: 'mismatch' }]);
  assert.strictEqual(L.cpuCommand(3, 4242), 'cpu 3 4242');
  for (const [a, b] of [[0, 1], [1, 0], [1.5, 2], ['1', 2], [1, null]]) assert.strictEqual(L.cpuCommand(a, b), null);
});

// ---------------------------------------------------------------- engine-smoke（Windows の CI でだけ回る。ここでは確かめる中身を文字で固定する）
test('engine-smoke: 置いた組の DLL の中に ENGINE_SHAPE_MARKS の書式の字があることを start() で見る（GPU_LOG_MARKS の確かめの後）', () => {
  const s = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'tools', 'engine-smoke.js'), 'utf8');
  const st = s.slice(s.indexOf('async function start()'));
  const body = st.slice(0, st.indexOf('\n}'));
  assert.ok(/rs\.push\(report\(await smokeGpuMarks\(placed\)\)\);[^\n]*\n\s*rs\.push\(report\(await smokeShapeMarks\(placed\)\)\);/.test(body), 'start() でエンジンの形の書式の字を見ていない');
  const fn = s.slice(s.indexOf('async function smokeShapeMarks('), s.indexOf('async function smokeWhisperAbsolute('));
  assert.ok(fn.includes('ENGINE_SHAPE_MARKS.formats') && fn.includes("Buffer.from(f, 'latin1')") && fn.includes('return ng(name'), fn);
});

// ---------------------------------------------------------------- DG-5 statusCopyText の 15 行（Task D4。裁定 DG-R1）
// 今の 10 行は1字も同じで、7 行目「ローカル AI」の次に5行（決めたこと 9 の「［状態をコピー］に足す行」）
const SC_NOW = new Date('2026-12-10T01:23:00.000Z');
const GIB = 2 ** 30;
const SC_FULL = () => ({
  version: '0.22.0', build: '1234abc', os: '10.0.26100', now: SC_NOW, tzMin: 540,
  login: { state: 'in', until: Date.parse('2026-12-16T03:00:00.000Z') / 1000 },
  route: 'cloud', band: '', cap: 'none',
  ai: { state: 'ready' }, summaryAi: 'claude',
  db: { state: 'ready', version: 2, lastSnapshotAt: '2026-12-09T23:30:00.000Z' },
  update: { kind: 'latest', at: Date.parse('2026-12-10T01:05:00.000Z') },
  localEngine: { kind: 'bundled', threads: 4, segmentSec: 30, vad: true, qos: 'ok', cpu: '13th Gen Intel(R) Core(TM) i5-1335U' },
  localCalc: { kind: 'gpu', device: 'Intel(R) Iris(R) Xe Graphics', driver: '32.0.101.6078' },
  lastMeeting: { route: { cloud: 12, local: 2 }, kept: 0, local: { n: 2, speeds: [0.84, 2.1], late: 0, fail: 0, slow: false, slowWhy: '' } },
  lastEngineErr: { kind: 'boot', at: Date.parse('2026-12-10T01:00:00.000Z'), stage: 'gpu' },
  power: { battery: true, speedLimit: 70, free: 3.2 * GIB, total: 15.7 * GIB, tdr: 2 },
});
const scLine = (o, i) => L.statusCopyText({ ...SC_FULL(), ...o }).split('\n')[i];
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R7。持ち主の答え AQ2213-15「「ローカル AI の…」にそろえる（おすすめ）」と点検 L7）で意図して変えた: 5行の頭を「ローカル AI のエンジン」「ローカル AI の計算」・括弧を「（ローカル AI: …）」、時刻の行を「作った時刻」に
test('DG-5: statusCopyText は 15 行。今の 10 行は1字も同じで、7 行目「ローカル AI」の次に PC の文字起こしのエンジン・計算・最後の会議・最後のエンジンの誤り・電源の5行', () => {
  assert.strictEqual(L.statusCopyText(SC_FULL()), [
    'NaTsu 0.22.0（build 1234abc）',
    'Windows 10.0.26100',
    '作った時刻: 2026-12-10 10:23（+09:00）',
    'ログイン: している（期限 12/16）',
    '文字起こしの経路: クラウド',
    '今日の上限: 届いていない',
    'ローカル AI: 準備済み',
    'ローカル AI のエンジン: 取り込んだ組（スレッド 4・区切り 30 秒・VAD あり・省エネの絞り 外した）・CPU 13th Gen Intel(R) Core(TM) i5-1335U',
    'ローカル AI の計算: GPU（Intel(R) Iris(R) Xe Graphics・ドライバ 32.0.101.6078）',
    '最後の会議: クラウド 12・オフライン 2・残した 0（ローカル AI: 速さ 中央 1.47 倍・最大 2.10 倍・時間切れ 0・失敗 0・遅い PC なし）',
    '最後のエンジンの誤り: 起動の時間切れ（12/10 10:00・GPU の準備で）',
    '電源: 電池（CPU の速さの上限 50〜79%・メモリの空き 3.2 GB／15.7 GB・画面のドライバのリセット この起動で 2 回）',
    '要約に使う AI: Claude Code',
    '保存: 正常（DB の版 2・最後のバックアップ 12/10）',
    '更新: 最新（12/10 10:05 に確かめた）',
  ].join('\n'));
});

test('DG-5: エンジンの行（手のパス・VAD なし・省エネの絞りの4つの形とこの起動ではまだ）と、計算の行（CPU の理由・この起動ではまだ・装置の名前の無い GPU・ドライバの分からない）', () => {
  const eng = (o) => scLine({ localEngine: { ...SC_FULL().localEngine, ...o } }, 7);
  assert.strictEqual(eng({ kind: 'manual', vad: false, threads: 8, segmentSec: 60 }), 'ローカル AI のエンジン: 手のパス（スレッド 8・区切り 60 秒・VAD なし・省エネの絞り 外した）・CPU 13th Gen Intel(R) Core(TM) i5-1335U');
  const qos = (q) => /・省エネの絞り ([^）]+(?:）)?)）・CPU /.exec(eng({ qos: q }))[1];
  assert.deepStrictEqual(['ok', 'off', 'no-ps', 'err-5', 'timeout', 'clm', 'later', null, undefined, 'C:\\x', 'err-x'].map(qos), [
    '外した', '外していない（設定で切った）', '外せなかった（no-ps）', '外せなかった（err-5）', '外せなかった（timeout）', '外せなかった（clm）', '外せなかった（later）',
    'この起動ではまだ', '分からない', '分からない', '分からない']);
  const calc = (c) => scLine({ localCalc: c }, 8);
  assert.strictEqual(calc({ kind: 'cpu', why: 'init-failed' }), 'ローカル AI の計算: CPU（理由 init-failed）');
  assert.strictEqual(calc({ kind: 'cpu', why: 'none' }), 'ローカル AI の計算: CPU（理由 none）');
  assert.strictEqual(calc({ kind: 'cpu', why: 'C:\\x' }), 'ローカル AI の計算: CPU（理由 分からない）');
  assert.strictEqual(calc(null), 'ローカル AI の計算: この起動ではまだ');
  assert.strictEqual(calc({ kind: 'gpu', device: 'Vulkan0', driver: '' }), 'ローカル AI の計算: GPU（Vulkan0・ドライバ 分からない）');
  assert.strictEqual(calc({ kind: 'gpu', device: 'C:\\Users\\TaroYamada\\x', driver: '32.0.101.6078 evil' }), 'ローカル AI の計算: GPU（分からない・ドライバ 分からない）');
});

test('DG-5: 最後の会議（クラウドだけ・この起動ではまだ・遅い PC）・最後のエンジンの誤り（4つとなし）・電源（AC・分からない）の行', () => {
  assert.strictEqual(scLine({ lastMeeting: { route: { cloud: 5, local: 0 }, kept: 1, local: null } }, 9), '最後の会議: クラウド 5・オフライン 0・残した 1');
  assert.strictEqual(scLine({ lastMeeting: null }, 9), '最後の会議: この起動ではまだ');
  assert.strictEqual(scLine({ lastMeeting: { route: { cloud: 0, local: 3 }, kept: 0, local: { n: 3, speeds: [1.2, 1.5, 1.1], late: 1, fail: 0, slow: true, slowWhy: 'late' } } }, 9),
    '最後の会議: クラウド 0・オフライン 3・残した 0（ローカル AI: 速さ 中央 1.20 倍・最大 1.50 倍・時間切れ 1・失敗 0・遅い PC あり（late））');
  const at = Date.parse('2026-12-10T01:31:00.000Z');
  const err = (x) => scLine({ lastEngineErr: x }, 10);
  assert.strictEqual(err(null), '最後のエンジンの誤り: なし');
  assert.strictEqual(err({ kind: 'crash', at, code: 3221225477 }), '最後のエンジンの誤り: 落ちた（12/10 10:31・code 3221225477）');
  assert.strictEqual(err({ kind: 'crash', at, code: null }), '最後のエンジンの誤り: 落ちた（12/10 10:31・code 分からない）');
  assert.strictEqual(err({ kind: 'late', at, cpu: { a: 12345, b: 12445, threads: 4 } }), '最後のエンジンの誤り: 計算の時間切れ（12/10 10:31・CPU の時間の差 100 ms／4 秒・スレッド 4）');
  assert.strictEqual(err({ kind: 'late', at }), '最後のエンジンの誤り: 計算の時間切れ（12/10 10:31）');
  assert.strictEqual(err({ kind: 'stall', at }), '最後のエンジンの誤り: 止まり（12/10 10:31）');
  assert.strictEqual(err({ kind: 'boot', at, stage: 'model' }), '最後のエンジンの誤り: 起動の時間切れ（12/10 10:31・モデルで）');
  assert.strictEqual(err({ kind: 'boot', at, stage: 'zzz' }), '最後のエンジンの誤り: 起動の時間切れ（12/10 10:31・分からない）');
  assert.strictEqual(err({ kind: 'weird', at }), '最後のエンジンの誤り: 分からない');
  assert.strictEqual(scLine({ power: { battery: false, speedLimit: 100, free: 8 * GIB, total: 16 * GIB, tdr: 0 } }, 11),
    '電源: AC（CPU の速さの上限 100%・メモリの空き 8.0 GB／16.0 GB・画面のドライバのリセット この起動で 0 回）');
  assert.strictEqual(scLine({ power: { battery: null, speedLimit: null, free: NaN, total: 0, tdr: -1 } }, 11),
    '電源: 分からない（CPU の速さの上限 分からない・メモリの空き 分からない・画面のドライバのリセット この起動で 分からない 回）');
});

test('DG-5: 新しい5行の値に場所・改行・メール・誤りの文を入れても出さない。値が無くても投げずに 15 行', () => {
  const mail = ['person', 'example.invalid'].join('@');
  const bad = {
    ...SC_FULL(),
    localEngine: { kind: 'manual', threads: 4, segmentSec: 30, vad: true, qos: 'ok', cpu: `Intel C:\\Users\\TaroYamada ${mail}`, exe: 'C:\\Users\\TaroYamada\\w.exe' },
    localCalc: { kind: 'gpu', device: 'Iris\nC:\\Users\\TaroYamada', driver: '1.2.3', path: 'C:\\x' },
    lastMeeting: { route: { cloud: 'C:\\x', local: 1 }, kept: 0, title: titleAt('2026-12-09T01:00:00.000Z'), memo: '本日の議題', local: { n: 1, speeds: ['x'], late: 0, fail: 0, slow: true, slowWhy: 'C:\\Users' } },
    lastEngineErr: { kind: 'crash', at: Date.now(), code: 'ENOENT C:\\Users\\TaroYamada', message: 'spawn C:\\Users\\TaroYamada\\w.exe ENOENT' },
    power: { battery: true, speedLimit: 'C:\\', free: 1, total: 2, tdr: 1, host: 'DESK-QZ81' },
  };
  const t = L.statusCopyText(bad);
  for (const s of ['@', 'C:\\', 'TaroYamada', 'DESK-QZ81', '本日の議題', bad.lastMeeting.title, 'ENOENT', 'w.exe', '\nC:']) assert.ok(!t.includes(s), `字に ${s} が出た:\n${t}`);
  assert.strictEqual(t.split('\n').length, 15);
  for (const v of [undefined, null, {}, { localEngine: 3, localCalc: [], lastMeeting: 'x', lastEngineErr: 5, power: [] }]) {
    const u = L.statusCopyText(v);
    assert.strictEqual(u.split('\n').length, 15);
    assert.ok(u.split('\n').slice(7, 12).every((l) => l.includes('分からない')), u);
  }
});
