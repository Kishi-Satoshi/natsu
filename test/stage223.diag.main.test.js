/*
 * stage223.diag.main.test.js — 0.22.3 Task D2・D3（計画 docs/plans/2026-12-13-0.22.3.md の「Task D2・D3 のテスト」DG-M1〜DG-M10）
 * main の場面は helpers/mainrun.js の --json-scene（場面は helpers/diag-scenes.js）と、ふだんの記録の場面（取り込んだ組・手のパス）。
 * D2: 起動の時間切れの行・準備の行（段の秒）・形の行・困ったとき（落ちた・起動の時間切れ・計算の時間切れ・止まり）の末尾（消す字の決まりと上限）。
 * D3: 計算の場の様子・スリープと復帰・会議のまとめ・GPU の ID とドライバの版・画面のドライバのリセット（wevtutil）・CPU の時間（常駐の PowerShell の cpu）。
 * 見本の名前・場所・PC の名前は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const SCENE = { timeout: sceneTimeout(60000) };
const T = { timeout: 5000 };
function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', ...args, `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 55000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last}\n${stderr}`)); }
      });
  });
}
const runMain = (args, env = {}) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', ...env }, maxBuffer: 1 << 25, timeout: 55000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const memo = {};
const once = (k, f) => (memo[k] || (memo[k] = f()));
const S = {
  boot: () => once('boot', () => scene('dg-boot-timeout')),
  ready: () => once('ready', () => scene('dg-ready-manual')),
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R2）で意図して変えた: 状態の字は［バグを報告する］で送った報告から読む（helpers/diag-scenes.js の statusCopy）ので、
  // 状態を読む場面は本物の中継のコードと偽の GitHub（--relay=text --report）で起こす（ログインは押す前だけ）
  crash: () => once('crash', () => scene('dg-crash', ['--userinfo=TaroYamada', '--relay=text', '--report'], { COMPUTERNAME: 'DESK-QZ81' })),
  crashThrow: () => once('crashThrow', () => scene('dg-crash', ['--userinfo=throw', '--relay=text', '--report'])),
  // 0.22.3 Task Q（裁定 DG-R36。Windows の CI run 49104764412 の赤）: 「Windows でないとき」を見る場面は --not-win32（本物の Windows の上でも Windows でないと読ませる）
  late: () => once('late', () => scene('dg-late', ['--not-win32'])),
  lateWin: () => once('lateWin', () => scene('dg-late', ['--win32', '--paster-answers=cpu:1000,cpu:1100', '--wevtutil=xml'])),
  lateWinSilent: () => once('lateWinSilent', () => scene('dg-late', ['--win32', '--paster-answers=cpu:none,cpu:none', '--wevtutil=hang'])),
  lateWinMixed: () => once('lateWinMixed', () => scene('dg-late', ['--win32', '--paster-answers=cpu:other,cpu:x', '--wevtutil=fail'])),
  cpuEarly: () => once('cpuEarly', () => scene('dg-cpu-early', ['--win32', '--paster-answers=cpu:1,cpu:2'])),
  stall: () => once('stall', () => scene('dg-stall')),
  capMeeting: () => once('capMeeting', () => scene('dg-cap-meeting')),
  place: () => once('place', () => scene('dg-place')),
  sleep: () => once('sleep', () => scene('dg-sleep')),
  summary: () => once('summary', () => scene('dg-summary')),
  gpuinfo: () => once('gpuinfo', () => scene('dg-gpuinfo')),
  gpuinfoFail: () => once('gpuinfoFail', () => scene('dg-gpuinfo-fail')),
  status: () => once('status', () => scene('dg-status', ['--userinfo=TaroYamada', '--not-win32', '--relay=text', '--report'], { COMPUTERNAME: 'DESK-QZ81' })),
  managedGpu: () => once('managedGpu', () => runMain(['text', '--managed', '--gpu-set', '--segs=1'], { FAKE_GPU: 'gpu' })),
  manualGpu: () => once('manualGpu', () => runMain(['text', '--segs=1'], { FAKE_GPU: 'gpu' })),
};
const BOOT_RE = /^文字起こしエンジン: 起動が 90 秒で終わりませんでした（最後に見た段: (.+?)・そこから (\d+\.\d) 秒・最後の行から (\d+\.\d) 秒・プロセス: (動いている|終わった)・この起動で (\d+) 回目）$/;
const READY_RE = /^文字起こしエンジン: 準備ができました（起こしてから (\d+\.\d) 秒。最初の字 (\S+)・部品 (\S+)・モデル (\S+)・GPU の準備 (\S+)・最後の行 (\S+) 秒・この起動で (\d+) 回目）$/;
const dumpOf = (log, label) => log.filter((l) => l.startsWith(`エンジンの記録の末尾（${label}）: `)).map((l) => l.slice(`エンジンの記録の末尾（${label}）: `.length));
const LEAK = ['TaroYamada', 'Taro', 'Yamada', 'DESK-QZ81', 'server\\', '\\share', 'q.txt', 'AppData', '議事録 秘密', '本日の議題', 'Alpha', 'C:\\'];

// ---------------------------------------------------------------- DG-M1 起動の時間切れ
test('DG-M1: 起動が終わらない（GPU の準備の後に止まる）: 時間切れのたびに1行（最後に見た段・そこからの秒・プロセスは動いている・n 回目）と末尾。プロセスは止めず、区間は今どおり失敗して音声を残し、lastError は今の字', SCENE, async () => {
  const r = await S.boot();
  const lines = r.log.filter((l) => BOOT_RE.test(l));
  assert.ok(lines.length >= 2, JSON.stringify(r.log, null, 1));
  const m1 = BOOT_RE.exec(lines[0]);
  assert.deepStrictEqual([m1[1], m1[4], m1[5]], ['GPU の準備', '動いている', '1'], lines[0]);
  assert.ok(Number(m1[2]) > 0 && Number(m1[3]) > 0, lines[0]);
  assert.strictEqual(BOOT_RE.exec(lines[1])[5], '2', lines[1]);
  // 末尾（起動の時間切れ）: 段の行が消す字の決まりを通って出る（場所はファイルの名前だけ）
  const d = dumpOf(r.log, '起動の時間切れ');
  assert.ok(d.some((l) => /^\+\d+\.\ds load_backend: loaded CPU backend from …\\ggml-cpu-alderlake\.dll$/.test(l)), JSON.stringify(d));
  assert.ok(d.some((l) => /^\+\d+\.\ds whisper_backend_init_gpu: no GPU found$/.test(l)), JSON.stringify(d));
  assert.ok(d.some((l) => /^決まりで落とした行 \d+・上限で落とした行 0$/.test(l)), JSON.stringify(d));
  // 動きは今と同じ: プロセスは1つのまま（止めない・起こし直さない）。区間は失敗して音声を残す
  assert.strictEqual(r.fake.filter((l) => l.startsWith('spawn ')).length, 1, JSON.stringify(r.fake));
  assert.ok(r.log.some((l) => l.startsWith('手元の文字起こしの失敗: s1')), JSON.stringify(r.log));
  assert.ok(r.segs && r.segs.length >= 1 && r.segs[0].failed === true, JSON.stringify(r.segs));
  assert.ok(!r.log.some((l) => /文字起こしエンジンが終了しました/.test(l)), '時間切れでエンジンを止めた');
  // lastError は今の字（…の起動がタイムアウトしました: <末尾3行>。2回目の時間切れでは前の字のまま）
  assert.ok(MAIN.includes("    if (!eng.lastError) {\n      const tail = hideEnginePath(eng, eng.stderrTail.split('\\n').filter(Boolean).slice(-3).join(' / '));   // 0.22.0 AUDIT A2-1\n      eng.lastError = `${eng.name}の起動がタイムアウトしました${tail ? `: ${tail}` : '（モデル読み込み中の可能性）'}`;\n    }\n    engineDiagTimeout(eng, p);"), 'lastError の字を変えた');
});

// ---------------------------------------------------------------- DG-M2 準備の行と形の行
test('DG-M2: 準備の行（段の秒が並ぶ）と形の行。手のパスで1行ずつ・「文字起こしの計算:」の行は無い', SCENE, async () => {
  const r = await S.ready();
  const ready = r.log.filter((l) => READY_RE.test(l));
  assert.strictEqual(ready.length, 1, JSON.stringify(r.log, null, 1));
  const m = READY_RE.exec(ready[0]);
  for (const v of [m[2], m[3], m[4], m[5], m[6]]) assert.match(v, /^\d+\.\d$/, ready[0]);
  assert.strictEqual(m[7], '1');
  // 段の順（部品 → モデル）。偽の gpu の型は using の行を起きてすぐ出すので、GPU の準備はその時刻（最初の物）
  assert.ok(Number(m[3]) <= Number(m[4]), `段の順（部品 → モデル）: ${ready[0]}`);
  const shape = r.log.filter((l) => l.startsWith('文字起こしエンジンの形: '));
  // 偽の whisper の gpu の型は装置の行（fp4 の欄なし）と using の行を出す。段の no GPU found はその後（最初の GPU の準備の行は using）
  assert.deepStrictEqual(shape, ['文字起こしエンジンの形: Vulkan0（Intel(R) Iris(R) Xe Graphics・fp16 1・int dot 1・matrix cores none）・flash attn 1・CPU の部品 alderlake・モデル 手で選んだモデル・手のパス・環境の変数 なし']);
  assert.ok(!r.log.some((l) => l.startsWith('文字起こしの計算:')), '手のパスに「文字起こしの計算:」の行（D126・F173）');
});
test('DG-M2・RF2213-5: 取り込んだ GPU 版の組は「文字起こしの計算:」の1行の後に準備の行と形の行。手のパス（同じ偽の GPU）には計算の行が無く、形の行はある', SCENE, async () => {
  const [g, m] = await Promise.all([S.managedGpu(), S.manualGpu()]);
  const i = g.engineLog.indexOf('文字起こしの計算: GPU（Intel(R) Iris(R) Xe Graphics）');
  assert.ok(i >= 0, JSON.stringify(g.engineLog, null, 1));
  assert.match(g.engineLog[i + 1], READY_RE);
  assert.match(g.engineLog[i + 2], /^文字起こしエンジンの形: Vulkan0（Intel\(R\) Iris\(R\) Xe Graphics・fp16 1・int dot 1・matrix cores none）・flash attn 分からない・CPU の部品 分からない・モデル 分からない・取り込んだ組・環境の変数 なし$/);   // 試験の組のモデルは models/w-model.bin（ggml- の名前でない）
  assert.ok(!m.engineLog.some((l) => l.startsWith('文字起こしの計算:')), JSON.stringify(m.engineLog));
  assert.ok(m.engineLog.some((l) => /^文字起こしエンジンの形: Vulkan0（Intel\(R\) Iris\(R\) Xe Graphics・.*・手のパス・/.test(l)), JSON.stringify(m.engineLog));
  assert.strictEqual(m.engineLog.filter((l) => READY_RE.test(l)).length, m.spawns.length, '起こすたびに準備の行が1つでない');
});

// ---------------------------------------------------------------- DG-M3 困ったときの末尾
test('DG-M3・RF2213-1（落ちた）: 理由の今の行の後に末尾。device lost と続きの行は出て、場所・利用者名・PC の名前・日本語の文・辞書の語・印だけの行は末尾にも engine.log の全体にも無い（末尾3行の外に置いた字）', SCENE, async () => {
  const r = await S.crash();
  const exit = r.log.find((l) => l.startsWith('文字起こしエンジンが終了しました (code 9)'));
  assert.ok(exit, JSON.stringify(r.log, null, 1));
  const d = dumpOf(r.log, '落ちた');
  assert.ok(r.log.indexOf(exit) < r.log.indexOf(`エンジンの記録の末尾（落ちた）: ${d[0]}`), '末尾が理由の行より前');
  assert.ok(d.some((l) => /^\+\d+\.\ds ggml_vulkan: device lost on Vulkan0$/.test(l)), JSON.stringify(d));
  assert.ok(d.some((l) => /^\+\d+\.\ds {3}node 3: MUL_MAT （場所） （場所）$/.test(l)), JSON.stringify(d));
  assert.ok(d.some((l) => /^\+\d+\.\ds whisper_full: user （利用者） on （PC）$/.test(l)), JSON.stringify(d));
  assert.ok(d.some((l) => /^\+\d+\.\ds load_backend: loaded CPU backend from …\\ggml-cpu-alderlake\.dll$/.test(l)), JSON.stringify(d));
  assert.match(d[d.length - 1], /^決まりで落とした行 [1-9]\d*・上限で落とした行 0$/);
  for (const bad of LEAK) assert.ok(!d.some((l) => l.includes(bad)), `末尾に「${bad}」: ${JSON.stringify(d)}`);
  // (a) 末尾3行より前に置いた字は、engine.log の全体に無い（今の「…が終了しました」の行は末尾3行だけを持つ）
  for (const bad of ['TaroYamada', 'DESK-QZ81', 'server\\', '議事録 秘密', '本日の議題', 'Alpha']) assert.ok(!r.log.some((l) => l.includes(bad)), `engine.log に「${bad}」`);
  // (b) 末尾3行に置いた字（空白を含む場所）は、変えない「…が終了しました」の行には今どおり出るが、末尾の行には無い（［診断を書き出す］の側で切る: Task D5）
  assert.ok(exit.includes('Yamada'), `今の終了の行の字が変わった: ${exit}`);
  // 1回の appendFileSync（末尾の行は同じ時刻で、間にほかの行を挟まない）
  const stamps = r.raw.filter((l) => l.includes('] エンジンの記録の末尾（落ちた）: ')).map((l) => l.slice(0, 26));
  assert.strictEqual(new Set(stamps).size, 1, JSON.stringify(stamps));
});
test('DG-M3: 消す字の決まりが投げた（利用者名を読めない PC）: 末尾は1行「消す字の決まりで落ちました」だけ。main は落ちない', SCENE, async () => {
  const r = await S.crashThrow();
  assert.deepStrictEqual(dumpOf(r.log, '落ちた'), ['消す字の決まりで落ちました'], JSON.stringify(r.log, null, 1));
  assert.ok(r.log.some((l) => l.startsWith('文字起こしエンジンが終了しました (code 9)')));
});
test('DG-M3（計算の時間切れ・止まり）: 理由の今の行の後に、止める前の輪の末尾', SCENE, async () => {
  const [late, stall] = await Promise.all([S.late(), S.stall()]);
  const li = late.log.findIndex((l) => l.startsWith('手元の文字起こしの時間切れ: s1'));
  assert.ok(li >= 0, JSON.stringify(late.log, null, 1));
  const d = dumpOf(late.log, '計算の時間切れ');
  assert.ok(d.length >= 1 && /^決まりで落とした行 \d+・上限で落とした行 0$/.test(d[d.length - 1]), JSON.stringify(late.log, null, 1));
  assert.ok(late.log.indexOf(`エンジンの記録の末尾（計算の時間切れ）: ${d[0]}`) > li);
  // Windows でないとき: CPU の時間とリセットは読まない（行も無い）。場面は本物の Windows の上でも Windows でないと読ませる（--not-win32: 裁定 DG-R36）
  assert.deepStrictEqual([late.platformAtStart, late.platformAtAct], ['linux', 'linux'], 'Windows でない場面になっていない');
  assert.ok(!late.log.some((l) => /^文字起こしエンジンの CPU の時間: |^画面のドライバのリセット: /.test(l)), JSON.stringify(late.log));
  const si = stall.log.findIndex((l) => l.startsWith('文字起こしの状態: 止まっているかもしれない'));
  assert.ok(si >= 0, JSON.stringify(stall.log, null, 1));
  const ds = dumpOf(stall.log, '止まり');
  assert.ok(ds.length >= 1 && /^決まりで落とした行 \d+・上限で落とした行 0$/.test(ds[ds.length - 1]), JSON.stringify(stall.log, null, 1));
});
test('DG-M3: 困ったときの書き出しは1回の appendFileSync（engineLogMany）で、消す字の決まりは try の中', T, () => {
  const body = MAIN.slice(MAIN.indexOf('function engineTrouble('), MAIN.indexOf('\n}\n', MAIN.indexOf('function engineTrouble(')));
  assert.ok(/\n {2}engineLogMany\(out\);/.test(body) && !/engineLog\(`\$\{head\}/.test(body), body);
  const many = MAIN.slice(MAIN.indexOf('function engineLogMany('), MAIN.indexOf('\n}\n', MAIN.indexOf('function engineLogMany(')));
  assert.strictEqual((many.match(/appendFileSync\(/g) || []).length, 1);
  const tryAt = body.indexOf('  try {');
  assert.ok(tryAt > 0 && tryAt < body.indexOf('os.userInfo()') && tryAt < body.indexOf('lib.engineLines('), '名前の読みと消す字の決まりが try の中に無い');
});

// ---------------------------------------------------------------- DG-M4 上限
test('DG-M4: 1つのプロセスで起動の時間切れ 3 回（起動の先読み・区間 2 つ）→ 末尾は 2 回と「上限（プロセス）」の1行。理由の1行は 3 回とも', SCENE, async () => {
  const r = await S.boot();
  assert.ok(r.log.filter((l) => BOOT_RE.test(l)).length >= 3, JSON.stringify(r.log, null, 1));
  assert.strictEqual(r.log.filter((l) => /^エンジンの記録の末尾（起動の時間切れ）: 決まりで落とした行/.test(l)).length, 2, JSON.stringify(r.log, null, 1));
  assert.strictEqual(r.log.filter((l) => l === 'エンジンの記録の末尾: 上限に達したので書きませんでした（プロセス）').length, 1, JSON.stringify(r.log, null, 1));
});
test('DG-M4: 1つの会議でエンジンが 8 回落ちる（毎回新しいプロセス）→ 会議の中の末尾は 6 回と「上限（会議）」の1行。理由の1行は 8 回とも', SCENE, async () => {
  const r = await S.capMeeting();
  assert.strictEqual(r.crashesInMeeting, 8, JSON.stringify(r.log, null, 1));
  const at = r.log.indexOf('会議: 始めた（page）');
  const inMeeting = r.log.slice(at);
  assert.strictEqual(inMeeting.filter((l) => /^エンジンの記録の末尾（落ちた）: 決まりで落とした行/.test(l)).length, 6, JSON.stringify(inMeeting, null, 1));
  assert.strictEqual(inMeeting.filter((l) => l === 'エンジンの記録の末尾: 上限に達したので書きませんでした（会議）').length, 1, JSON.stringify(inMeeting, null, 1));
  assert.strictEqual(inMeeting.filter((l) => l.startsWith('文字起こしエンジンが終了しました')).length, 8);
});
test('DG-M4b・RF2213-4: 標準エラーは起こしたプロセスごとの記録（closure の dg）に書き、準備・時間切れの行は今のプロセスの記録からだけ書く', T, () => {
  const se = MAIN.indexOf("    p.stderr.on('data', (d) => {");
  assert.ok(se > 0 && MAIN.slice(se, se + 200).includes('engineDiagFeed(dg, d.toString());'), '標準エラーを今の eng.diag に書いている（古いプロセスの字が混ざる）');
  for (const f of ['function engineDiagReady(', 'function engineDiagTimeout(']) {
    const b = MAIN.slice(MAIN.indexOf(f), MAIN.indexOf('\n}\n', MAIN.indexOf(f)));
    assert.ok(/if \(!dg \|\| dg\.proc !== p[ )|]/.test(b), `${f} が今のプロセスを照らしていない`);
  }
});

// ---------------------------------------------------------------- DG-M5 計算の場の様子・スリープ
test('DG-M5: 計算の場の様子は会議の始めと、変わったときだけ（60 秒に1回まで・上限は段で比べる）。来なければ「分からない」。外の命令を起こさない', SCENE, async () => {
  const r = await S.place();
  const lines = r.log.filter((l) => l.startsWith('計算の場の様子: '));
  const pick = (l) => /電源 ([^・]+)・CPU の速さの上限 ([^・]+)・本体の窓 ([^・]+)・録音バー ([^・]+)・メモリの空き ([^・]+)$/.exec(l).slice(1, 5);
  assert.deepStrictEqual(lines.map(pick), [['AC', '分からない', '前', '出ている'], ['AC', '50〜79%', '前', '出ている'], ['AC', '50% 未満', '前', '出ている'], ['電池', '50% 未満', '前', '出ている']], JSON.stringify(lines, null, 1));
  for (const l of lines) assert.match(l, /メモリの空き \d+\.\d GB／\d+\.\d GB$/);
  assert.strictEqual(r.spawnsBefore, r.spawns.length);
});
test('DG-M5b: 会議の外のスリープと復帰を1行ずつ（n 分）', SCENE, async () => {
  const r = await S.sleep();
  assert.deepStrictEqual(r.log.filter((l) => l.startsWith('電源: ')), ['電源: スリープに入った', '電源: スリープから戻った（42 分）']);
  assert.ok(!r.log.some((l) => l.startsWith('会議: スリープ')), '会議の外で会議の行');
});

// ---------------------------------------------------------------- DG-M6 会議のまとめ
test('DG-M6: PC の区間のある会議の終わりに、まとめの1行', SCENE, async () => {
  const r = await S.summary();
  const s = r.log.filter((l) => l.startsWith('ローカル AI の文字起こしのまとめ: '));
  assert.strictEqual(s.length, 1, JSON.stringify(r.log, null, 1));
  assert.match(s[0], /^ローカル AI の文字起こしのまとめ: 区間 3・速さ 中央 \d+\.\d\d 倍・最大 \d+\.\d\d 倍・時間切れ 0・失敗 0・音のある空 0・電池の間 0・本体が後ろの間 0・遅い PC なし$/);
});
test('DG-M6: PC の区間が1つも無い会議（中継だけ）ではまとめの行を書かない', SCENE, async () => {
  const r = await runMain(['text', '--relay=text', '--segs=2']);
  assert.ok(!r.engineLog.some((l) => l.startsWith('ローカル AI の文字起こしのまとめ: ')), JSON.stringify(r.engineLog));
  assert.ok(r.engineLog.some((l) => /文字起こしの経路: .* → cloud\(relay\)/.test(l)), `中継の場面になっていない: ${JSON.stringify(r.engineLog)}`);
});

// ---------------------------------------------------------------- DG-M8 GPU の情報
test('DG-M8: 起動の 60 秒後に1回だけ getGPUInfo(basic)。録音中は待ち、手が空いたら1回。complete は呼ばない。断られたら「分からない」', SCENE, async () => {
  const [r, f] = await Promise.all([S.gpuinfo(), S.gpuinfoFail()]);
  assert.deepStrictEqual(r.callsBusy, []);
  assert.strictEqual(r.rearmed, 1);
  assert.deepStrictEqual(r.calls, ['basic']);
  assert.deepStrictEqual(r.log.filter((l) => l.startsWith('GPU: ')), ['GPU: 8086:a7a1（使用中）・ドライバ 32.0.101.6078']);
  assert.deepStrictEqual(f.log.filter((l) => l.startsWith('GPU: ')), ['GPU: 分からない']);
  assert.ok(!MAIN.includes("getGPUInfo('complete')") && !MAIN.includes('reg.exe'));
});

// ---------------------------------------------------------------- DG-M9・DG-M10 リセットと CPU の時間（Windows の形）
test('DG-M9・DG-M10: 計算の時間切れ（Windows）: 5 秒前と 1 秒前に cpu <番号> <pid> を送り、時間切れの行の後に生の数の1行。wevtutil は決まった引数・シェルなし・窓なし・10 秒で、答えの時刻だけを1行', SCENE, async () => {
  const r = await S.lateWin();
  const cpu = r.paster.filter((l) => /^cpu /.test(l));
  assert.strictEqual(cpu.length, 2, JSON.stringify(r.paster));
  // 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の「意図して変えるテスト」）で意図して変えた: 常駐の PowerShell を起こした直後に qos-prep が番号を使うので、cpu の番号は 1・2 とは限らない（続く番号）
  assert.match(cpu[0], /^cpu \d+ \d+\n$/);
  assert.match(cpu[1], /^cpu \d+ \d+\n$/);
  assert.strictEqual(Number(cpu[1].split(' ')[1]), Number(cpu[0].split(' ')[1]) + 1, JSON.stringify(r.paster));
  assert.strictEqual(cpu[0].split(' ')[2], cpu[1].split(' ')[2], '同じエンジンの番号でない');
  const li = r.log.findIndex((l) => l.startsWith('手元の文字起こしの時間切れ: s1'));
  const ci = r.log.findIndex((l) => /^文字起こしエンジンの CPU の時間: 5 秒前 1000 ms・1 秒前 1100 ms・差 100 ms（4 秒の間）・スレッド \d+$/.test(l));
  assert.ok(li >= 0 && ci > li, JSON.stringify(r.log, null, 1));
  assert.deepStrictEqual(r.wevtutil.map((w) => [w.cmd, w.args, w.shell, w.windowsHide, w.timeout]), [['wevtutil.exe', [...L.TDR_ARGS], undefined, true, 10000]]);
  const local = (iso) => { const d = new Date(iso); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };
  assert.ok(r.log.includes(`画面のドライバのリセット: 前の 10 分に 2 回（最後 ${local('2026-12-13T01:31:05.123Z')}）`), JSON.stringify(r.log, null, 1));
  assert.ok(!r.log.some((l) => l.includes('igfx')), '本文を読んだ');
  // 様子の行も困ったときに書く
  assert.ok(r.log.slice(li).some((l) => l.startsWith('計算の場の様子: ')), JSON.stringify(r.log, null, 1));
});
test('DG-M9・DG-M10・RF2213-3: 答えの来ない cpu と wevtutil を待たずに起こし直す（時間切れの行を書いた時に古いエンジンをもう止めている）。答えが無ければ「読めませんでした（timeout）」', SCENE, async () => {
  const [r, ok] = await Promise.all([S.lateWinSilent(), S.lateWin()]);
  assert.ok(r.log.includes('文字起こしエンジンの CPU の時間: 読めませんでした（timeout）'), JSON.stringify(r.log, null, 1));
  assert.ok(!r.log.some((l) => l.startsWith('画面のドライバのリセット: ')), JSON.stringify(r.log));
  for (const x of [r, ok]) {
    assert.ok(x.kidsAtLate.length >= 1 && x.kidsAtLate[0].killed === true, `時間切れの行の時に古いエンジンを止めていない: ${JSON.stringify(x.kidsAtLate)}`);
    assert.strictEqual(x.wevtutil.length, 1);
  }
  assert.ok(r.log.indexOf('文字起こしエンジンの CPU の時間: 読めませんでした（timeout）') > r.log.findIndex((l) => l.startsWith('エンジンの記録の末尾（計算の時間切れ）: 決まりで落とした行')), '答えを待ってから末尾を書いた');
});
test('DG-M10: 違う番号の答えは捨てる（来た順に渡さない）。wevtutil が断れば符号の1行', SCENE, async () => {
  const r = await S.lateWinMixed();
  // 1つ目は違う番号の答え（捨てる → 待ちの時間切れ）・2つ目は x。そろうのは 1つ目の時間切れの後で、符号は timeout
  assert.deepStrictEqual(r.log.filter((l) => l.startsWith('文字起こしエンジンの CPU の時間: ')), ['文字起こしエンジンの CPU の時間: 読めませんでした（timeout）'], JSON.stringify(r.log, null, 1));
  assert.ok(!r.log.some((l) => /5 秒前 5 ms/.test(l)), '違う番号の答えを読んだ');
  assert.ok(r.log.includes('画面のドライバのリセット: 読めませんでした（exit-5）'), JSON.stringify(r.log, null, 1));
});
test('DG-M10: 区間が時間切れの前に済んだら時計を止め、cpu を送らない・CPU の時間の行を書かない。Windows でなければ送らない', SCENE, async () => {
  const [r, plain] = await Promise.all([S.cpuEarly(), S.late()]);
  assert.deepStrictEqual(r.paster.filter((l) => /^cpu /.test(l)), [], JSON.stringify(r.paster));
  assert.ok(!r.log.some((l) => l.startsWith('文字起こしエンジンの CPU の時間: ')));
  assert.strictEqual(plain.platformAtAct, 'linux', 'Windows でない場面になっていない（裁定 DG-R36）');
  assert.ok(!plain.log.some((l) => l.startsWith('文字起こしエンジンの CPU の時間: ')));
  // --win32 の場面は、最初のエンジンを Windows と読ませる前に起こす（本物の Windows の上でも同じ: 裁定 DG-R36）
  assert.deepStrictEqual([r.platformAtStart, r.platformAtAct], ['linux', 'win32']);
});
test('DG-M10: 常駐の PowerShell は cpu の枝のある台本で起こし、答えは命令の番号で待つ人へ渡す（知らない番号は捨て、終わったらそのプロセスの待ちに null）', T, () => {
  const ens = MAIN.slice(MAIN.indexOf('function ensurePaster()'), MAIN.indexOf('\n}\n', MAIN.indexOf('function ensurePaster()')));
  // 0.22.3 Task Q（計画の「意図して変えるテスト」）で意図して変えた: 台本は cpu の枝と、設定が入なら qos の枝（AQ2213-14）。qos の答えも同じく番号で引く
  assert.ok(ens.includes('pasterScript({ cpu: true, qos })'), ens);
  assert.ok(/if \(r\.kind === 'cpu' \|\| r\.kind === 'qos'\) \{ const rw = pasterReplies\.get\(r\.id\); if \(rw && rw\.proc === p\) rw\.resolve\(r\); continue; \}/.test(ens), ens);
  assert.ok(ens.includes('for (const rw of [...pasterReplies.values()]) if (rw.proc === p) rw.resolve(null);'), ens);
});

// ---------------------------------------------------------------- Task D4（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 9。DG-S1・DG-S2）
const fnOf = (name) => MAIN.slice(MAIN.indexOf(`async function ${name}(`), MAIN.indexOf('\n}\n', MAIN.indexOf(`async function ${name}(`)));
test('DG-S1: statusCopyValues は覚えている値だけで5行の値を渡す（外の命令・常駐の PowerShell・GPU の情報・engine.log を呼ばない。電源とメモリだけその場で読む）', T, () => {
  const fn = fnOf('statusCopyValues');
  assert.ok(fn.length > 50, 'statusCopyValues が無い');
  for (const s of ['execFile(', 'getGPUInfo(', 'spawn(', 'wevtutil', 'ensurePaster(', 'pasterPort(', 'pasterAsk(', 'engineLog(', 'resolveVadModel(', 'readFile', 'existsSync(']) {
    assert.ok(!fn.includes(s), `statusCopyValues が ${s} を使う`);
  }
  for (const k of ['localEngine:', 'localCalc:', 'lastMeeting:', 'lastEngineErr:', 'power:']) assert.ok(fn.includes(k), `statusCopyValues が ${k} を渡さない`);
  assert.ok(/battery: onBatteryNow\(\)/.test(fn) && /free: os\.freemem\(\)/.test(fn), '電源とメモリの空きをその場で読まない');
});

// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R7。持ち主の答え AQ2213-15「「ローカル AI の…」にそろえる（おすすめ）」と点検 L7）で意図して変えた: 5行の頭を「ローカル AI のエンジン」「ローカル AI の計算」・括弧を「（ローカル AI: …）」、時刻の行を「作った時刻」に
test('DG-S2: ［状態をコピー］の新しい5行。起動してすぐは最後の会議が「この起動ではまだ」・誤りは「なし」。PC の区間の会議の後は経路の数とまとめ・GPU の名前とドライバの版。場所と名前の字は無い', SCENE, async () => {
  const r = await S.status();
  const first = String(r.first || '').split('\n');
  assert.strictEqual(first.length, 15, r.first);
  assert.match(first[7], /^ローカル AI のエンジン: 手のパス（スレッド \d+・区切り 30 秒・VAD (あり|なし)・省エネの絞り この起動ではまだ）・CPU /, first[7]);
  assert.strictEqual(first[8], 'ローカル AI の計算: GPU（Intel(R) Iris(R) Xe Graphics・ドライバ 分からない）');
  assert.strictEqual(first[9], '最後の会議: この起動ではまだ');
  assert.strictEqual(first[10], '最後のエンジンの誤り: なし');
  assert.match(first[11], /^電源: (AC|電池|分からない)（CPU の速さの上限 分からない・メモリの空き \d+\.\d GB／\d+\.\d GB・画面のドライバのリセット この起動で 0 回）$/, first[11]);
  const after = String(r.after || '').split('\n');
  assert.strictEqual(after.length, 15, r.after);
  assert.strictEqual(after[8], 'ローカル AI の計算: GPU（Intel(R) Iris(R) Xe Graphics・ドライバ 32.0.101.6078）');
  assert.match(after[9], /^最後の会議: クラウド 0・オフライン 3・残した 0（ローカル AI: 速さ 中央 \d+\.\d\d 倍・最大 \d+\.\d\d 倍・時間切れ 0・失敗 0・遅い PC なし）$/, after[9]);
  for (const t of [r.first, r.after]) {
    for (const s of ['TaroYamada', 'DESK-QZ81', 'C:\\', r.userData]) assert.ok(!t.includes(s), `字に ${s} が出た:\n${t}`);
  }
});

test('DG-S2: 落ちた後の［状態をコピー］の最後のエンジンの誤りは「落ちた（時刻・code）」（標準エラーの字・場所・名前は出ない）', SCENE, async () => {
  const r = await S.crash();
  const lines = String(r.status || '').split('\n');
  assert.strictEqual(lines.length, 15, r.status);
  assert.match(lines[10], /^最後のエンジンの誤り: 落ちた（\d{1,2}\/\d{1,2} \d\d:\d\d・code -?\d+）$/, lines[10]);
  for (const s of LEAK) assert.ok(!r.status.includes(s), `字に ${s} が出た:\n${r.status}`);
});
