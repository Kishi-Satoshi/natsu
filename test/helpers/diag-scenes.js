'use strict';
// diag-scenes.js — 0.22.3 Task D2・D3（計画 docs/plans/2026-12-13-0.22.3.md の「Task D2・D3 のテスト」DG-M1〜DG-M10）の main の場面
// （helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
// エンジンは手で設定した偽の whisper（engine: true）。偽の whisper の型は env（FAKE_*）で、時間は NATSU_TEST_READY_SCALE・NATSU_TEST_LOCAL_TIME_SCALE で縮める。
// 待ちは決まった長さの眠りでなく、起きたことを待つ。見本の名前・場所は作った物。
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const SAFE = (o) => JSON.stringify(o);
const BASE = ({ base }) => SAFE(base);
const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const engineLogRaw = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean) : []; };
const seg = (c, sec, final, ms) => c.listeners['audio:segment']({}, { buffer: new Uint8Array(sec ? c.toneWav(sec) : 0), durationMs: ms || sec * 1000, final });
const status = (c) => c.handlers['meeting:status']({});
const has = (c, re) => engineLog(c).some((l) => re.test(l));
const count = (c, re) => engineLog(c).filter((l) => re.test(l)).length;
const fakeLog = () => { try { return fs.readFileSync(process.env.FAKE_LOG, 'utf8').split('\n').filter(Boolean); } catch (_) { return []; } };
// 消す字の決まりの見本（標準エラーへ出す行）: 場所（空白・[・相対・UNC）・利用者名・PC の名前・日本語の文・辞書の英字・印だけの行・手のパスの prompt
const STDERR_FILE = path.join(os.tmpdir(), `natsu-dg-stderr-${process.pid}.txt`);
const STDERR_LINES = [
  'load_backend: loaded CPU backend from C:\\Users\\TaroYamada\\AppData\\Local\\natsu\\engine\\ggml-cpu-alderlake.dll',
  'whisper_model_load: C:\\Users\\Taro Yamada\\AppData\\Roaming\\settings.json loaded',
  'whisper_model_load: [C:\\x\\TaroYamada] bad',
  'whisper_model_load: \\\\server\\share\\TaroYamada\\q.txt',
  "whisper_full: reading 'C:\\Users\\Taro Yamada\\議事録 秘密.wav' now",
  'whisper_full: user TaroYamada on DESK-QZ81',
  'whisper_full: 本日の議題は進捗です',
  'Alpha error Project',
  'whisper_full: prompt = Alpha Project',
  'whisper_init_with_params_no_state: flash attn = 1',
  '#exit',
  'ggml_vulkan: device lost on Vulkan0',
  '  node 3: MUL_MAT C:\\Users\\Taro Yamada\\w.txt',
];
// 0.22.3 Task D4（DG-S2）: 本体の窓から［状態をコピー］を押した字（この台は Windows でないので Electron の文字の書き込み）。
// 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・「意図して変えるテスト」）で意図して変えた: ［状態をコピー］の口（app:status-copy）が無くなったので、
// 同じ字（statusCopyText(statusCopyValues())）を、ログインしていない形の［バグを報告する］が書き出す診断のファイルの「== 状態 ==」の節から読む（CRLF を LF に戻す）。
// 前の［状態をコピー］と同じく常駐の PowerShell を起こす形にするため、その字を履歴に残さない形の写し（clipboard:copy）でも写す（Task Q の場面が台本を見る）
const dlDir = (c) => c.downloadsDir || c.userData;
const diagNames = (c) => { try { return fs.readdirSync(dlDir(c)).filter((n) => /^natsu-diag-.*\.txt$/.test(n)); } catch (_) { return []; } };
const statusCopy = async (c) => {
  const before = new Set(diagNames(c));
  const r = await c.handlers['app:bug-report']({ sender: c.mainWin.webContents });
  const name = diagNames(c).find((n) => !before.has(n));
  if (!r || r.kind !== 'file' || !name) return null;
  const t = fs.readFileSync(path.join(dlDir(c), name), 'utf8');
  const sec = t.split('\r\n== 状態 ==\r\n')[1];
  if (sec === undefined) return null;
  const text = sec.split('\r\n\r\n')[0].split('\r\n').join('\n');
  await c.handlers['clipboard:copy']({}, text);
  return text;
};
// 0.22.3 Task Q（DG-M11）: 準備の行の数・省エネの印の行（「→ 」の後ろ）・トレイの［エンジンを停止］の後に［ローカル AI で試す］で起こし直す（答えの ok を返す）・場面の出力
const readyN = (c) => count(c, /^文字起こしエンジン: 準備ができました/);
const QOS_HEAD = '文字起こしエンジン: 省エネの絞りから外す → ';
const qosLines = (c) => engineLog(c).filter((l) => l.startsWith(QOS_HEAD)).map((l) => l.slice(QOS_HEAD.length));
const restartEngine = async (c) => {
  const n = readyN(c);
  // ［エンジンを停止］は手が空いているときだけ効く（会議の後の片付けの間は押し直す）
  const killed = () => c.kidsNow().filter((k) => k.killed).length;
  const k0 = killed();
  for (let i = 0; i < 150 && killed() === k0; i++) { c.trayStop(); if (killed() === k0) await c.sleep(100); }
  await c.waitFor(() => !c.kidsNow().some((k) => !k.killed && (k.exitCode === null || k.exitCode === undefined)), 5000).catch(() => {});
  const r = await c.handlers['app:test']();
  await c.waitFor(() => readyN(c) > n, 5000).catch(() => {});
  return Boolean(r && r.ok);
};
const qosOut = (c) => ({ log: engineLog(c), paster: c.pasterLines(), spawns: c.pasterSpawns(), kids: c.kidsNow(), exe: (c.spawnsNow().slice(-1)[0] || {}).cmd || '' });
const writeStderrFile = () => { fs.writeFileSync(STDERR_FILE, STDERR_LINES.join('\n')); process.on('exit', () => { try { fs.rmSync(STDERR_FILE, { force: true }); } catch (_) { /* 消えている */ } }); return STDERR_FILE; };

// 0.22.3 Task D5（DG-E1〜DG-E3）: ［診断を書き出す］の場面。engine.log には前の版の行（場所と名前つき）と 0.22.3 の行を、NaTsu の起動の 1〜3 時間前の時刻で置く
// （この台の NaTsu 自身の「起動: NaTsu <package.json の版>」の行より 30 秒より前）。設定にはメールと辞書（作った物）
const DG_MAIL = ['taro.y', 'example.invalid'].join('@');
const tsAgo = (ms) => new Date(Date.now() - ms).toISOString();
const DIAG_LOG = () => [
  `[${tsAgo(3 * 3600000)}] 起動: NaTsu 0.22.1・ふつうの起動（サインイン時の自動起動: 切）`,
  `[${tsAgo(3 * 3600000 - 1000)}] 文字起こしエンジン 起動: C:\\Users\\TaroYamada\\w.exe 古い版の行`,
  `[${tsAgo(2 * 3600000)}] 起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）`,
  `[${tsAgo(2 * 3600000 - 1000)}] 文字起こしの速さ: 音声 30 秒・処理 25 秒（0.84 倍）`,
  `[${tsAgo(2 * 3600000 - 2000)}] 会議タイプ: 採用=1on1 自動判定=1on1`,
  `[${tsAgo(2 * 3600000 - 3000)}] 区間 s3（音声 30 秒）: ${DG_MAIL} Alpha Project TaroYamada`,
  `[${tsAgo(2 * 3600000 - 4000)}] ホットキー: Alt+M は TaroYamada の別のアプリが使っています`,
  '',
].join('\n');
const DIAG_SETTINGS = ({ base }) => SAFE({ ...base, accountEmail: DG_MAIL, dictionary: ['Alpha Project'] });
// 0.22.3 BR-3 で意図して変えた: ［診断を書き出す］の口（app:diag-export）が無くなったので、ログインしていない形の［バグを報告する］（送らずに同じファイルを書き出す）で書き出す。
// 答えは前の形 { ok: true, name } か { ok: false, code } に直す（書いたファイルの名前は新しく増えた物・書けなかった符号は記録の行から）
const diagAsk = async (c) => {
  const before = new Set(diagNames(c));
  const r = await c.handlers['app:bug-report']({ sender: c.mainWin.webContents });
  if (!r || !r.kind) return r;
  if (r.kind === 'file') { const name = diagNames(c).find((n) => !before.has(n)); return name ? { ok: true, name } : { ok: true }; }
  const m = /ファイルにも書き出せませんでした（[^・]+・(nodir|write)）/.exec(r.text || '');
  return { ok: false, code: m ? m[1] : 'write' };
};
const downloadsList = (c) => { try { return fs.readdirSync(c.downloadsDir).sort(); } catch (_) { return null; } };

module.exports = {
  // DG-M1: 起動が終わらない（部品・モデル・GPU の準備の行の後、口を開かない）。起動の先読みと、会議の区間で2回の時間切れ
  'dg-boot-timeout': { engine: true, files: { 'settings.json': BASE },
    env: { NATSU_TEST_READY_SCALE: '0.012', FAKE_STAGE_MS: '20,40,60', FAKE_START_MS: '600000' },
    act: async (c) => {
      await c.waitFor(() => has(c, /^文字起こしエンジン: 起動が 90 秒で終わりませんでした/), 15000);
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => count(c, /^文字起こしエンジン: 起動が 90 秒で終わりませんでした/) >= 2, 15000);
      await c.waitFor(() => has(c, /^手元の文字起こしの失敗: s1/), 10000).catch(() => {});
      seg(c, 2, false);   // 3 回目（同じプロセス: プロセスごとの上限 2 を越える）
      await c.waitFor(() => count(c, /^文字起こしエンジン: 起動が 90 秒で終わりませんでした/) >= 3, 15000);
      await c.waitFor(() => has(c, /^手元の文字起こしの失敗: s2/), 10000).catch(() => {});
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 0, true);
      await c.waitFor(() => c.store.listPages().length >= 1, 15000).catch(() => {});
      const p = c.store.listPages()[0];
      c.out.segs = p ? c.store.getTranscript(p.id).map((x) => ({ id: x.id, failed: Boolean(x.failed) })) : null;
      c.out.fake = fakeLog();
      c.out.log = engineLog(c);
    } },
  // DG-M2: 準備の行（段の秒）と形の行（手のパス）。口を開くのは段の後
  'dg-ready-manual': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_STAGE_MS: '20,40,60', FAKE_START_MS: '150', FAKE_GPU: 'gpu' },
    act: async (c) => {
      await c.waitFor(() => has(c, /^文字起こしエンジンの形: /), 15000);
      c.out.log = engineLog(c);
    } },
  // DG-M3（落ちた）: 消す字の決まりの見本を標準エラーに出し、最初の区間で落ちる（device lost の行と続きは落ちる直前・末尾3行に）
  'dg-crash': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_GPU: 'lost-after:1', get FAKE_STDERR_FILE() { return writeStderrFile(); } },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => has(c, /^エンジンの記録の末尾（落ちた）: 決まりで落とした行/) || has(c, /^エンジンの記録の末尾（落ちた）: 消す字の決まりで落ちました/), 15000);
      c.out.status = await statusCopy(c);   // 0.22.3 Task D4（DG-S2）: 最後のエンジンの誤りの行
      c.out.log = engineLog(c);
      c.out.raw = engineLogRaw(c);
    } },
  // DG-M3（計算の時間切れ）・DG-M9・DG-M10: 最初の区間の要求に答えない（hang-first）。2つ目の区間は起こし直した次のエンジンが答える
  'dg-late': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_MODE: 'hang-first', NATSU_TEST_LOCAL_TIME_SCALE: '0.01', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => has(c, /^手元の文字起こしの時間切れ: s1/), 20000);
      // 時間切れの行を見た時に、古いエンジンをもう止めているか（CPU の時間・リセットの答えを待って起こし直しを遅らせていないか: RF2213-3）
      c.out.kidsAtLate = c.kidsNow();
      seg(c, 2, false);
      await c.waitFor(() => status(c).pending === 0, 20000);
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 0, true);
      await c.waitFor(() => c.store.listPages().length >= 1, 15000).catch(() => {});
      // 答えの来ない CPU の時間・リセットの行を待つ（来るものは来る）
      await c.waitFor(() => has(c, /^文字起こしエンジンの CPU の時間: /), 3000).catch(() => {});
      await c.waitFor(() => has(c, /^画面のドライバのリセット: /), 3000).catch(() => {});
      await c.sleep(100);
      c.out.fake = fakeLog();
      c.out.paster = c.pasterLines();
      c.out.wevtutil = c.wevtutilCalls();
      c.out.log = engineLog(c);
    } },
  // DG-M10: 区間が時間切れの前に済んだ（時計を止める）。時間切れの 5 秒前を過ぎるまで待っても cpu を送らない
  'dg-cpu-early': { engine: true, files: { 'settings.json': BASE },
    env: { NATSU_TEST_LOCAL_TIME_SCALE: '0.005', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => status(c).pending === 0, 15000);
      await c.sleep(1600);   // 待ち 1.2 秒（240 秒 × 0.005）を越える
      c.out.paster = c.pasterLines();
      c.out.log = engineLog(c);
    } },
  // DG-M3（止まり）: 音のある空の区間が続く
  'dg-stall': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_MODE: 'empty', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      for (let i = 0; i < 3 && !has(c, /^文字起こしの状態: 止まっているかもしれない/); i++) {
        seg(c, 3, false, 30000);
        await c.waitFor(() => status(c).pending === 0, 15000);
      }
      await c.waitFor(() => has(c, /^文字起こしの状態: 止まっているかもしれない/), 5000).catch(() => {});
      c.out.log = engineLog(c);
    } },
  // DG-M4: 1つの会議でエンジンが 8 回落ちる（口を開く前に落ちる型。区間ごとに起こし直す: 毎回新しいプロセス）→ 末尾は 6 回と「上限（会議）」の1行。
  // 計算の時間切れは1回で遅い PC の印になり、続く区間を送らない（0.9.4 S-4）ので、会議ごとの上限は落ちる型で見る（裁定 DG-R4）
  'dg-cap-meeting': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_GPU: 'exit-before-ready', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      // 起動の先読みのエンジンが落ちる（会議の外: 会議の数えに入れない）のを待ってから始める
      await c.waitFor(() => has(c, /^文字起こしエンジンが終了しました/), 15000).catch(() => {});
      const before = count(c, /^文字起こしエンジンが終了しました/);
      c.out.start = await c.handlers['meeting:toggle']({});
      for (let i = 1; i <= 8; i++) {
        seg(c, 2, false);
        await c.waitFor(() => count(c, /^文字起こしエンジンが終了しました/) >= before + i, 15000).catch(() => {});
        await c.waitFor(() => status(c).pending === 0, 15000);
      }
      c.out.crashesInMeeting = count(c, /^文字起こしエンジンが終了しました/) - before;
      c.out.log = engineLog(c);
    } },
  // DG-M5: 計算の場の様子（会議の始め・出来事・区間の後。60 秒に1回まで・上限は段）
  'dg-place': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      let battery = false;
      c.power.isOnBatteryPower = () => battery;
      c.out.start = await c.handlers['meeting:toggle']({});
      battery = true;
      c.power.emit('on-battery');                            // 会議の始めの行から 60 秒の内: 書かない
      battery = false;
      c.power.emit('on-ac');                                 // 書いた様子（AC）と同じ: 書かない
      c.power.emit('speed-limit-change', { limit: 70 });   // 60 秒の内: 書かない
      c.advanceClock(61000);
      c.power.emit('speed-limit-change', { limit: 70 });   // 段が変わった: 書く
      c.advanceClock(61000);
      c.power.emit('speed-limit-change', { limit: 72 });   // 同じ段: 書かない
      c.advanceClock(61000);
      c.power.emit('speed-limit-change', { limit: 40 });   // 段が変わった: 書く
      c.power.emit('on-battery');                            // 書いたばかり（60 秒の内）: 書かない
      c.advanceClock(61000);
      battery = true;
      c.power.emit('on-battery');                            // 書く
      c.out.spawnsBefore = c.spawnsNow().length;
      c.out.log = engineLog(c);
    } },
  // DG-M5b: 会議の外のスリープと復帰
  'dg-sleep': { files: { 'settings.json': BASE },
    act: async (c) => {
      c.power.emit('suspend');
      c.advanceClock(42 * 60000 + 10000);
      c.power.emit('resume');
      await c.sleep(30);
      c.out.log = engineLog(c);
    } },
  // DG-M6: 会議の終わりのまとめ（PC の区間 3）
  'dg-summary': { engine: true, files: { 'settings.json': BASE },
    env: { NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      for (const s of [3, 2]) { seg(c, s, false); await c.waitFor(() => status(c).pending === 0, 15000); }
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 2, true);
      await c.waitFor(() => has(c, /^ローカル AI の文字起こしのまとめ: /) || c.store.listPages().length >= 1, 15000);
      await c.sleep(50);
      c.out.log = engineLog(c);
    } },
  // DG-M8: GPU の ID とドライバの版（起動の 60 秒後の時計を場面が呼ぶ。録音中は待ち、手が空いたら1回だけ。basic だけ）
  'dg-gpuinfo': { engine: true, files: { 'settings.json': BASE }, sceneTimers: ['gpuInfoProbe'],
    act: async (c) => {
      const calls = [];
      c.app.getGPUInfo = (kind) => { calls.push(kind); return Promise.resolve({ gpuDevice: [{ vendorId: 0x8086, deviceId: 0xa7a1, active: true, driverVersion: '32.0.101.6078', deviceString: 'C:\\Users\\TaroYamada' }] }); };
      // 覚えた時計（起動の 60 秒後）を呼ぶ。置き直されていなければ前の物をもう一度呼ぶ（2回目は呼ばないことを見る）
      let probe = null;
      const fire = async () => { const fs0 = (c.timers.gpuInfoProbe || []).splice(0); if (fs0.length) probe = fs0[fs0.length - 1]; if (probe) probe(); await c.sleep(20); };
      c.out.start = await c.handlers['meeting:toggle']({});
      await fire();                      // 録音中: 呼ばない（時計を置き直す）
      c.out.callsBusy = calls.slice();
      c.out.rearmed = (c.timers.gpuInfoProbe || []).length;
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 0, true);
      await c.waitFor(() => c.mainState() === 'idle', 15000).catch(() => {});
      await fire();                      // 手が空いた: 1回
      await fire();                      // もう呼ばない
      c.out.calls = calls.slice();
      c.out.log = engineLog(c);
    } },
  // DG-S2（Task D4）: ［状態をコピー］の新しい5行。起動してすぐ（エンジンの準備の後・会議の前）と、PC の区間 2 の会議の後（GPU の情報を読んだ後）
  'dg-status': { engine: true, files: { 'settings.json': BASE }, sceneTimers: ['gpuInfoProbe'],
    env: { NATSU_TEST_STT_SLEEP_SCALE: '0.01', FAKE_GPU: 'gpu' },
    act: async (c) => {
      c.app.getGPUInfo = () => Promise.resolve({ gpuDevice: [{ vendorId: 0x8086, deviceId: 0xa7a1, active: true, driverVersion: '32.0.101.6078' }] });
      await c.waitFor(() => has(c, /^文字起こしエンジンの形: /), 15000);
      c.out.first = await statusCopy(c);
      c.out.start = await c.handlers['meeting:toggle']({});
      for (const s of [3, 2]) { seg(c, s, false); await c.waitFor(() => status(c).pending === 0, 15000); }
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 2, true);
      await c.waitFor(() => has(c, /^ローカル AI の文字起こしのまとめ: /), 15000);
      await c.waitFor(() => c.mainState() === 'idle', 15000).catch(() => {});
      // 起動の 60 秒後の時計を呼ぶ（手が空いていなければ置き直されるので、GPU の行が出るまで呼び直す）
      for (let i = 0; i < 100 && !has(c, /^GPU: /); i++) { for (const f of (c.timers.gpuInfoProbe || []).splice(0)) f(); await c.sleep(100); }
      c.out.after = await statusCopy(c);
      c.out.userData = c.userData;
      c.out.log = engineLog(c);
    } },
  // DG-E1: 本体の窓からだけ・2回続けて押しても1つ・同じ名前があれば -2・フォルダを開く・名前だけを返す・記録に1行
  'dg-export': { files: { 'settings.json': DIAG_SETTINGS, 'engine.log': DIAG_LOG },
    act: async (c) => {
      const L = require('../../src/mainlib');
      const tz = -new Date().getTimezoneOffset();
      // この先 5 秒の名前のファイルを先に置く（書き出しは同じ名前を上書きせず -2 にする）
      c.out.pre = [];
      for (let i = 0; i < 6; i++) { const n = L.diagFileName(new Date(Date.now() + i * 1000), tz, 1); fs.writeFileSync(path.join(c.downloadsDir, n), '前のファイル'); c.out.pre.push(n); }
      c.out.other = await c.handlers['app:bug-report']({ sender: {} });
      c.out.filesAfterOther = downloadsList(c);
      const [a, b] = await Promise.all([diagAsk(c), diagAsk(c)]);
      c.out.a = a; c.out.b = b;
      c.out.files = downloadsList(c);
      c.out.pre = c.out.pre.filter((n) => fs.readFileSync(path.join(c.downloadsDir, n), 'utf8') === '前のファイル');
      c.out.text = a && a.ok ? fs.readFileSync(path.join(c.downloadsDir, a.name), 'utf8') : null;
      c.out.revealed = c.revealed();
      c.out.downloadsDir = c.downloadsDir;
      c.out.log = engineLog(c);
    } },
  // DG-E2: フォルダが無い・ファイルがある・書き込みを断る → { ok: false, code }。投げない
  'dg-export-fail': { files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.r = await diagAsk(c);
      c.out.revealed = c.revealed();
      c.out.log = engineLog(c);
    } },
  'dg-export-deny': { files: { 'settings.json': BASE }, faults: [{ op: 'pwrite', match: /natsu-diag-/, code: 'EACCES', times: Infinity }],
    act: async (c) => {
      c.out.r = await diagAsk(c);
      c.out.dlFiles = downloadsList(c);
      c.out.revealed = c.revealed();
      c.out.log = engineLog(c);
    } },
  // DG-E3: 10 MB の engine.log でも、終わりの 4 MB だけを読む（ほかの行の数で見る。100 バイトの行・1000 行ごとに 0.22.3 の起動の行）
  'dg-export-big': { files: { 'settings.json': BASE,
    'engine.log': () => {
      const at = `[${tsAgo(3600000)}] `;
      const fill = (i) => { const b = `${at}DB: うめ草の行 ${String(i).padStart(6, '0')} `; return b + 'x'.repeat(100 - Buffer.byteLength(b) - 1); };
      const out = [];
      for (let i = 0; i < 104858; i++) out.push(i % 1000 === 0 ? `${at}起動: NaTsu 0.22.3・ふつうの起動` : fill(i));
      return `${out.join('\n')}\n`;
    } },
    act: async (c) => {
      c.out.size = fs.statSync(path.join(c.userData, 'engine.log')).size;
      c.out.r = await diagAsk(c);
      c.out.text = c.out.r && c.out.r.ok ? fs.readFileSync(path.join(c.downloadsDir, c.out.r.name), 'utf8') : null;
    } },
  // ---------------------------------------------------------------- 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の DG-M11。test/stage223.qos.test.js）
  // 場面は --win32（最初のエンジンを起こした後に Windows と読ませる）なので、トレイの［エンジンを停止］と［ローカル AI で試す］で起こし直したときに qos を送る
  'dg-qos': { engine: true, files: { 'settings.json': BASE }, env: { NATSU_TEST_READY_SCALE: '0.05' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      c.out.before = engineLog(c);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000).catch(() => {});
      c.out.status = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 答えを持ったまま（10 秒 × 0.3 の時間切れより前に準備ができ、［ローカル AI で試す］が通る）
  'dg-qos-hold': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      c.out.testOk = await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 8000).catch(() => {});
      c.out.status = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 設定を切って起動（［状態をコピー］で常駐の PowerShell を起こす: 切の台本）
  'dg-qos-off': { engine: true, files: { 'settings.json': ({ base }) => SAFE({ ...base, engineNoThrottle: false }) }, env: { NATSU_TEST_READY_SCALE: '0.05' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await statusCopy(c);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000).catch(() => {});
      c.out.status = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 入で起動 → 会議の間に切にして保存（動いているエンジンには何もしない）→ 会議の後に起こし直すと off（設定）
  'dg-qos-live': { engine: true, files: { 'settings.json': BASE }, env: { NATSU_TEST_READY_SCALE: '0.05', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000).catch(() => {});
      c.out.start = await c.handlers['meeting:toggle']({});
      c.out.qosSentBeforeSave = c.pasterLines().filter((l) => /^qos /.test(l)).length;
      await c.handlers['settings:save']({}, { engineNoThrottle: false });
      await c.sleep(300);
      c.out.qosSentAfterSave = c.pasterLines().filter((l) => /^qos /.test(l)).length;
      c.out.qosAfterSave = qosLines(c);
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 0, true);
      await c.waitFor(() => c.mainState() === 'idle', 30000).catch(() => {});
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 2, 5000).catch(() => {});
      Object.assign(c.out, qosOut(c));
    } },
  // 切で起動（［状態をコピー］で切の台本の常駐の PowerShell を起こす）→ 入にして保存（動いているエンジンには送らない）→ 起こし直すと台本を入れ替えて qos-prep と qos
  'dg-qos-reload': { engine: true, files: { 'settings.json': ({ base }) => SAFE({ ...base, engineNoThrottle: false }) }, env: { NATSU_TEST_READY_SCALE: '0.05' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000).catch(() => {});
      await statusCopy(c);
      const n = c.pasterLines().length;
      await c.handlers['settings:save']({}, { engineNoThrottle: true });
      await c.sleep(300);
      c.out.qosSentAfterSave = c.pasterLines().slice(n).filter((l) => /^qos/.test(l));
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 2, 5000).catch(() => {});
      await c.sleep(100);
      c.out.status = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 切で起動（［状態をコピー］で切の台本）→ 入にして保存 → 計算の時間切れ（cpu の答えを待つ人が居るまま起こし直す）→ later
  'dg-qos-later': { engine: true, files: { 'settings.json': ({ base }) => SAFE({ ...base, engineNoThrottle: false }) },
    env: { FAKE_MODE: 'hang-first', NATSU_TEST_LOCAL_TIME_SCALE: '0.02', NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_READY_SCALE: '0.05' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await statusCopy(c);
      await c.handlers['settings:save']({}, { engineNoThrottle: true });
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => has(c, /^手元の文字起こしの時間切れ: s1/), 20000);
      // 時間切れは遅い PC の印になり、続く区間は PC へ送らない（0.9.4 S-4）ので、［ローカル AI で試す］で起こし直す（cpu の答えを待つ人が居るうち）
      await c.handlers['app:test']();
      await c.waitFor(() => qosLines(c).length >= 1, 10000).catch(() => {});
      Object.assign(c.out, qosOut(c));
    } },
  // 答えを持つ → 10 秒（× 0.01）で timeout → 時計を 23 秒進めて ok を返す（2行目）→ 起こし直し、次の答えは 60 秒（× 0.01）より後に返す（捨てる）
  'dg-qos-late': { engine: true, files: { 'settings.json': BASE }, env: { NATSU_TEST_READY_SCALE: '0.01' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000);
      c.advanceClock(23000);
      c.pasterRelease('ok');
      await c.waitFor(() => qosLines(c).length >= 2, 5000).catch(() => {});
      c.out.statusAfterLate = await statusCopy(c);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 3, 5000).catch(() => {});
      await c.sleep(900);   // 送ってから 60 秒（× 0.01 = 0.6 秒）より後
      c.out.released2 = c.pasterRelease('ok');
      await c.sleep(200);
      c.out.status = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 古いプロセスの答え: A を持ったまま起こし直し（B）、B に ok → A に err-5（間に合った答え）。C を持って時間切れ → 起こし直し（D）、D に ok → C に err-7（遅れた答え）
  'dg-qos-stale': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      await restartEngine(c);
      await c.waitFor(() => c.pasterHeldIds().length >= 1, 5000);
      const a = c.pasterHeldIds()[0];
      await restartEngine(c);
      await c.waitFor(() => c.pasterHeldIds().length >= 2, 5000);
      const b = c.pasterHeldIds()[1];
      c.pasterRelease('ok', b);
      await c.waitFor(() => qosLines(c).length >= 1, 3000).catch(() => {});
      c.pasterRelease('err-5', a);
      await c.waitFor(() => qosLines(c).length >= 2, 3000).catch(() => {});
      c.out.status1 = await statusCopy(c);
      await restartEngine(c);
      await c.waitFor(() => c.pasterHeldIds().length >= 1, 5000);
      const cc = c.pasterHeldIds()[0];
      await c.waitFor(() => qosLines(c).includes('timeout'), 8000).catch(() => {});
      await restartEngine(c);
      await c.waitFor(() => c.pasterHeldIds().length >= 2, 5000);
      const d = c.pasterHeldIds()[1];
      c.pasterRelease('ok', d);
      await c.waitFor(() => qosLines(c).length >= 4, 3000).catch(() => {});
      c.pasterRelease('err-7', cc);
      await c.waitFor(() => qosLines(c).length >= 5, 3000).catch(() => {});
      c.out.status2 = await statusCopy(c);
      Object.assign(c.out, qosOut(c));
    } },
  // 起こしてすぐ終わる常駐の PowerShell（［コピー］で起こす）。3 回の後は 10 分起こさない → 起こし直したエンジンの qos は no-ps → 10 分の後にもう1回だけ
  'dg-qos-backoff': { engine: true, files: { 'settings.json': BASE }, env: { NATSU_TEST_READY_SCALE: '0.05' },
    act: async (c) => {
      await c.waitFor(() => readyN(c) >= 1, 15000);
      const copies = [];
      const copy = async (t) => { await c.handlers['clipboard:copy']({}, t); copies.push(String(await c.electron.clipboard.readText()) === t); await c.sleep(60); };
      for (let i = 1; i <= 4; i++) await copy(`写す文 ${i}`);
      c.out.spawnsAfter4 = c.pasterSpawns().length;
      c.out.notesAfter4 = count(c, /^常駐の PowerShell: 起こしてすぐ終わるので、10 分は起こしません（3 回続けて）$/);
      await restartEngine(c);
      await c.waitFor(() => qosLines(c).length >= 1, 5000).catch(() => {});
      c.advanceClock(600001);
      await copy('写す文 5');
      c.out.spawnsAfterWait = c.pasterSpawns().length;
      await copy('写す文 6');
      c.out.spawnsEnd = c.pasterSpawns().length;
      c.out.copies = copies;
      Object.assign(c.out, qosOut(c));
    } },
  'dg-gpuinfo-fail': { files: { 'settings.json': BASE }, sceneTimers: ['gpuInfoProbe'],
    act: async (c) => {
      c.app.getGPUInfo = () => Promise.reject(new Error('GPU access is disabled'));
      for (const f of (c.timers.gpuInfoProbe || []).splice(0)) f();
      await c.sleep(30);
      c.out.log = engineLog(c);
    } },
};
