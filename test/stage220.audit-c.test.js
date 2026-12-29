/*
 * stage220.audit-c.test.js — 0.22.0 AUDIT の直しの3つ目の組（録音・文字起こし・要約の流れ、記録、設定、クリップボード。計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」）
 * - A4-5: 中継が混んで（429）待つ間に［この会議は PC の中だけ］を押した・会議を取り消したら、その区間を中継へ送り直さない。
 * - A4-8: 2つの流れの会議の［もう一度］も、流れの区間と同じ門を通して PC のエンジンに1つずつ頼む。
 * - A4-9: 取り消した・後回しにした会議の PC の文字起こしの頼みを切る（エンジンを空ける）。
 * - AU-1: マイクだけの会議も、最後の区間が届くまで締めない（60 秒の見張り・録音バーが落ちたら届いた所まで。0.12.0 の C1 を広げた）。
 * - AU-6: 混み合いで要約待ちに戻ったページは、つながっている間 15 分ごとに試し直す（0.10.0 の決めたこと 104・LS-2 を改めた）。
 * - A6-11: engine.log にフォルダの場所（利用者名）を書かない（logReason・logPaths を通す）。ゲートに見張りを足した。
 * - A5-5: ［設定］で会議のキーを入れたら、その場で保存する。
 * - AU-8: ページの Ctrl+C・Ctrl+X も、［コピー］と同じくクリップボードの履歴（Win+V）とクラウドの同期に残さない。
 * main の場面は helpers/mainrun.js の --json-scene（場面は helpers/audit-c-scenes.js）と、要約の見回りの --summary-later。画面は helpers/simrun.js。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../src/mainlib');
const sttCloud = require('../src/stt-cloud');
const R = require('../tools/risk');
const { load } = require('./helpers/simrun.js');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
// 0.22.0 AUDIT AU-1 の続き: 録音中に録音バーが落ちたときの知らせ（持ち主に見せる字）
const OVERLAY_GONE = '録音バーが止まったため、録音を終えました。ここまでの議事録を作ります。続きを録るときは、もう一度録音を始めてください。';
const T = { timeout: 5000 };
const ST = { timeout: 20000 };
const SCENE = { timeout: sceneTimeout(30000) };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, ...(args.length && !args[0].startsWith('--') ? args : ['text', ...args]), `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 28000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last}\n${stderr}`)); }
      });
  });
}
const runMain = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_LOCAL_TIME_SCALE: '0.005' }, maxBuffer: 1 << 24, timeout: 28000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const dump = (o) => JSON.stringify({ page: o.page, log: o.log }).slice(0, 3000);

// ---------------------------------------------------------------- A4-5: 429 の待ちの後に送り直す前に止める
// 偽の net.request: answers の順に答える（尽きたら最後）。送った数を sent に
function fakeRequest(answers) {
  const sent = [];
  const request = (opts) => {
    const ls = {};
    return {
      setHeader() {}, on(ev, cb) { ls[ev] = cb; }, write() {}, abort() {},
      end() {
        const a = answers[Math.min(sent.length, answers.length - 1)];
        sent.push(opts.url);
        setImmediate(() => {
          const rl = {};
          ls.response({ statusCode: a.status, headers: a.headers || {}, on(ev, cb) { rl[ev] = cb; } });
          setImmediate(() => { if (a.body) rl.data(Buffer.from(a.body)); rl.end(); });
        });
      },
    };
  };
  return { request, sent };
}
const BUSY = { status: 429, headers: { 'retry-after': '1' }, body: JSON.stringify({ error: 'busy' }) };
const OK = { status: 200, body: JSON.stringify({ text: '文字' }) };
const PROVIDER = { base: 'https://relay.invalid' };

test('AC A4-5: transcribeRelay は 429 を待った後、送り直す前に stop() を聞き、真なら送り直さずに stopped で終える。偽なら今どおり送り直す', T, async () => {
  const a = fakeRequest([BUSY, OK]);
  let asked = 0;
  await assert.rejects(sttCloud.transcribeRelay(Buffer.alloc(100), { request: a.request, provider: PROVIDER, sleep: async () => {}, stop: () => { asked += 1; return true; } }),
    (e) => e instanceof sttCloud.CloudSttError && e.code === 'stopped' && e.status === 429);
  assert.deepStrictEqual([a.sent.length, asked], [1, 1], '止めたのに送り直した');
  const b = fakeRequest([BUSY, OK]);
  assert.strictEqual(await sttCloud.transcribeRelay(Buffer.alloc(100), { request: b.request, provider: PROVIDER, sleep: async () => {}, stop: () => false }), '文字');
  assert.strictEqual(b.sent.length, 2);
  // stop を渡さない呼び手（音声入力の前の形・復旧）は今どおり
  const c = fakeRequest([BUSY, OK]);
  assert.strictEqual(await sttCloud.transcribeRelay(Buffer.alloc(100), { request: c.request, provider: PROVIDER, sleep: async () => {} }), '文字');
  // 止めた区間は手元でやり直す側の符号でない（main が先に見分ける: PC の中だけなら PC の中だけの区間として・取り消しなら何もしない）
  assert.strictEqual(sttCloud.redoLocally(new sttCloud.CloudSttError('stopped')), true);
});

test('AC A4-5: 中継が 429 で待つ間に［この会議は PC の中だけ］を押すと、その区間は中継へ送り直さず PC の中で文字起こしする（中継へは1回だけ）', SCENE, async () => {
  const o = await scene('ac-wait-local-only', ['--relay=429'], { NATSU_TEST_STT_SLEEP_SCALE: '1' });
  assert.deepStrictEqual(o.localOnly, { ok: true, localOnly: true });
  assert.strictEqual(o.posts, 1, `中継へ送り直した: ${dump(o)}`);
  assert.deepStrictEqual(o.page.route.stt, { cloud: 0, local: 1, provider: 'openai' }, dump(o));
  assert.ok(o.page.segments.length === 1 && !o.page.segments[0].failed, dump(o));
  assert.ok(o.log.includes('文字起こしの経路: 中継の待ちの間にこの会議を PC の中だけにしたため、区間 s1 を中継へ送り直しませんでした'), dump(o));
  assert.ok(o.log.includes('文字起こしの経路: 区間 s1 → local（理由: local-only）'), dump(o));
});

test('AC A4-5: 待つ間に会議を取り消すと、送り直さず、PC の中でも文字起こししない', SCENE, async () => {
  const o = await scene('ac-wait-discard', ['--relay=429'], { NATSU_TEST_STT_SLEEP_SCALE: '1' });
  assert.deepStrictEqual(o.discard, { ok: true });
  assert.strictEqual(o.posts, 1, `中継へ送り直した: ${dump(o)}`);
  assert.deepStrictEqual(o.requests, [], 'PC の中で文字起こしした');
  assert.ok(o.log.includes('文字起こしの経路: 中継の待ちの間に会議を取り消したか後回しにしたため、区間 s1 を中継へ送り直しませんでした'), dump(o));
});

// ---------------------------------------------------------------- A4-8: 2つの流れの会議の［もう一度］も門を通す
test('AC A4-8: 2つの流れの会議で、失敗して音声を残した区間の［もう一度］は、相手の声の区間が PC で文字起こし中なら終わるのを待つ（同時に2つ頼まない）', SCENE, async () => {
  const o = await scene('ac-retry-gate', ['delay'], { FAKE_ERR_FIRST: '1', FAKE_DELAY_MS: '800' });
  assert.deepStrictEqual(o.retry, { ok: true, n: 1 });
  const busy = o.requests.map((l) => Number((/busy=(\d+)/.exec(l) || [])[1]));
  assert.strictEqual(busy.length, 3, JSON.stringify(o.requests));
  assert.ok(busy.every((n) => n === 1), `PC のエンジンに同時に頼んだ: ${JSON.stringify(busy)}`);
  assert.ok(o.segments.length === 2 && o.segments.every((x) => !x.failed), JSON.stringify(o.segments));
});

// ---------------------------------------------------------------- A4-9: 取り消し・後回しで PC の頼みを切る
test('AC A4-9: PC の中で文字起こし中の区間の会議を取り消すと、その頼みを切ってエンジンを空ける（記録に理由の1行。失敗の行は書かない）', SCENE, async () => {
  const o = await scene('ac-cut-discard', ['slow']);
  assert.deepStrictEqual(o.discard, { ok: true });
  assert.ok(o.log.includes('手元の文字起こしを切りました: s1（音声 3 秒）。会議を取り消したため、エンジンを起こし直します'), dump(o));
  assert.ok(!o.log.some((l) => l.startsWith('手元の文字起こしの失敗')), dump(o));
});

test('AC A4-9: ［止める］の後に文字起こし中の区間を後回しにすると、その頼みを切る（音声は残して議事録を作る）', SCENE, async () => {
  const o = await scene('ac-cut-skip', ['slow']);
  assert.deepStrictEqual(o.skip, { ok: true, skipped: 1 });
  assert.ok(o.log.includes('手元の文字起こしを切りました: s1（音声 3 秒）。文字起こしを後回しにしたため、エンジンを起こし直します'), dump(o));
  assert.strictEqual(o.pages.length, 1, dump(o));
});

// ---------------------------------------------------------------- AU-1: マイクだけの会議も最後の区間を待つ
test('AC AU-1: マイクだけの会議で、［止める］の前の区間が文字になった後に最後の区間が届いても、最後の区間を捨てずに議事録にする', SCENE, async () => {
  const o = await scene('ac-final-mic-late');
  assert.deepStrictEqual([o.stateBefore, o.pagesBefore], ['meeting-finalizing', 0], `最後の区間の前に締めた: ${dump(o)}`);
  assert.deepStrictEqual(o.page.segments.map((x) => [x.id, x.failed]), [['s1', false], ['s2', false]], dump(o));
});

test('AC AU-1: 最後の区間が届かない（録音バーが固まった）ときは、止めてから 60 秒の見張りで、届いた区間まで締める（記録に決まった1行）', SCENE, async () => {
  const o = await scene('ac-final-mic-timeout');
  assert.deepStrictEqual([o.stateBefore, o.pagesBefore, o.timers], ['meeting-finalizing', 0, 1], dump(o));
  assert.strictEqual(o.stateAfter, 'idle', dump(o));
  assert.deepStrictEqual(o.page.segments.map((x) => x.id), ['s1']);
  assert.deepStrictEqual(o.log.filter((l) => l.startsWith('締めの待ち')), ['締めの待ち: 録音バーの最後の区間が 60 秒届かなかったので締めました（マイクだけ）'], dump(o));
});

test('AC AU-1: ［止める］の後に録音バーの画面が落ちたら、見張りを待たずに届いた区間で締める。録音中に落ちたら、その場で止めて届いた区間で締め、知らせる（見張りを掛けない）', SCENE, async () => {
  const a = await scene('ac-overlay-gone-stopping');
  assert.strictEqual(a.stateAfter, 'idle', dump(a));
  assert.deepStrictEqual(a.page.segments.map((x) => x.id), ['s1']);
  assert.ok(a.log.includes('録音バーの画面が落ちました（crashed）'), dump(a));
  assert.ok(a.log.includes('締めの待ち: 録音バーが落ちたので、届いた区間で締めます'), dump(a));
  const b = await scene('ac-overlay-gone-recording');
  // 0.22.0 AUDIT AU-1 の続き（2026-12-10 の持ち主の答え「その場で締めて知らせる（おすすめ）」）で意図して変えた: 前は録音中に落ちても「録音中」のまま
  assert.notStrictEqual(b.stateGone, 'meeting', '録音中に落ちても録音中のまま（録れていないのに録音中に見える）');
  assert.deepStrictEqual([b.stateAfter, b.timers], ['idle', 0], dump(b));
  assert.deepStrictEqual(b.page.segments.map((x) => x.id), ['s1']);
  assert.ok(b.log.includes('録音バーの画面が落ちました（oom）') && b.log.includes('会議: 止めた（overlay-gone）') && b.log.includes('締めの待ち: 録音バーが落ちていたので、届いた区間で締めます'), dump(b));
  assert.deepStrictEqual(b.notices.filter((n) => String(n).includes('録音バー')), [OVERLAY_GONE], dump(b));
  assert.ok(MAIN.includes(`const OVERLAY_GONE_TEXT = '${OVERLAY_GONE}';`), '知らせの字が計画と違う');
});

test('AC AU-1: 締めの待ちの見張りは1つの会議に1つで、締めたら止める。取り消しでも止める。録音側の誤りで締めるときも、最後の区間が来ていなければ見張りを掛ける', T, () => {
  const arm = MAIN.slice(MAIN.indexOf('function armFinalWait(m)'), MAIN.indexOf('\n}\n', MAIN.indexOf('function armFinalWait(m)')));
  assert.ok(arm.includes('if (m.finalTimer) return;') && arm.includes('m.finalTimer = setTimeout(function finalWait()'), arm);
  const fin = MAIN.slice(MAIN.indexOf('async function maybeFinalizeMeeting()'), MAIN.indexOf('dropQuietKept(m);', MAIN.indexOf('async function maybeFinalizeMeeting()')));
  assert.ok(fin.includes('  if (!meeting.finalSeen) return;\n') && !fin.includes('twoMeeting(meeting) && !meeting.finalSeen'), 'マイクだけの会議を待たない');
  assert.ok(fin.includes('if (m.finalTimer) { clearTimeout(m.finalTimer); m.finalTimer = null; }'));
  const disc = MAIN.slice(MAIN.indexOf('function discardMeeting()'), MAIN.indexOf('\n}\n', MAIN.indexOf('function discardMeeting()')));
  assert.ok(disc.includes('if (m.finalTimer) { clearTimeout(m.finalTimer); m.finalTimer = null; }'));
  const err = MAIN.slice(MAIN.indexOf("ipcMain.on('audio:error'"), MAIN.indexOf("ipcMain.on('overlay:hidden-request'"));
  assert.ok(err.includes('if (!meeting.finalSeen) armFinalWait(meeting);'), '録音側の誤りで最後の区間が来ないと締まらない');
  assert.ok(MAIN.includes("overlayWin.webContents.on('render-process-gone', (_e, d) => onOverlayGone(d));"), '録音バーが落ちたのを見ない');
});

// ---------------------------------------------------------------- AU-6: 混み合いの要約を 15 分ごとに試し直す
const SUM = (ai, later = '--summary-later') => ['text', '--relay=text', ai, '--segs=1', '--summary-offline', '--summary-online-after=100', later];
const WAIT = '要約待ち（つながったら作ります）';
test('AC AU-6: Claude Code が混み合いで断ったページは、つながったまま 15 分たつまでは試さず、15 分たったらもう一度試す（記録に理由の1行）', SCENE, async () => {
  const o = await runMain(SUM('--claude=overloaded'));
  assert.deepStrictEqual(o.summaryBack.map((x) => x.pCalls), [1, 1, 1, 2], JSON.stringify(o.summaryBack.map((x) => x.pCalls)));
  assert.deepStrictEqual(o.summaryBack.map((x) => [x.pages[0].summaryWait, x.pages[0].summaryError]), Array(4).fill([true, WAIT]));
  assert.ok(o.engineLog.includes('要約: 混み合いで作れなかったページをもう一度作ります（15 分たったので）'), o.engineLog.filter((l) => l.startsWith('要約')).join('\n'));
});
test('AC AU-6: ChatGPT（Codex）を選んだ人も同じ（Codex の待てば直る符号で要約待ちに戻ったページを 15 分ごとに。Claude Code は呼ばない）', SCENE, async () => {
  const o = await runMain(SUM('--codex=overloaded'));
  assert.deepStrictEqual(o.summaryBack.map((x) => [x.xCalls, x.pCalls]), [[1, 0], [1, 0], [1, 0], [2, 0]]);
});
test('AC AU-6: 15 分の間に要約待ちでなくなったページ（ゴミ箱に入れた）は試さない', SCENE, async () => {
  const o = await runMain(SUM('--claude=overloaded', '--summary-later=trash'));
  assert.deepStrictEqual(o.summaryBack.map((x) => x.pCalls), [1, 1, 1, 1]);
});
test('AC AU-6: 見回りは1つずつ（作っている間の2つ目の見回りは何もしない）。試した時刻はページごとに覚え、今も要約待ちのページだけを見る', T, () => {
  const fn = MAIN.slice(MAIN.indexOf('async function retrySummaryWaits()'), MAIN.indexOf('\n}\n', MAIN.indexOf('async function retrySummaryWaitsNow()')));
  assert.ok(fn.includes('summaryNet.busy) return;') && fn.includes('try { await retrySummaryWaitsNow(); } finally { summaryNet.busy = false; }'), fn);
  assert.ok(MAIN.includes('const SUMMARY_BUSY_RETRY_MS = 15 * 60 * 1000;'));
  assert.ok(fn.includes("const list = await db.call('pages.summaryWaits', {});"), fn);
});

// ---------------------------------------------------------------- A6-11: 記録にフォルダの場所を書かない
test('AC A6-11: logPaths は記録の1行の中の場所を名前の最後だけにする（Windows・UNC・POSIX）。logReason は符号が無ければ同じ形', T, () => {
  const user = ['C:', 'Users', '利用者の名前', 'AppData', 'Local', 'natsu', 'engine', 'whisper-server.exe'].join('\\');
  assert.strictEqual(lib.logPaths(`起動: ${user} -m ggml.bin`), '起動: …whisper-server.exe -m ggml.bin');
  assert.strictEqual(lib.logPaths("開けません: '\\\\srv\\share\\利用者\\data'"), "開けません: '…data'");
  assert.strictEqual(lib.logPaths('（作業フォルダ: /home/someone/natsu/engine）'), '（作業フォルダ: …engine）');
  assert.strictEqual(lib.logPaths('場所の無い文'), '場所の無い文');
  assert.strictEqual(lib.logReason(new Error(`EPERM: operation not permitted, open '${user}'`)), "EPERM: operation not permitted, open '…whisper-server.exe'");
  assert.strictEqual(lib.logReason(Object.assign(new Error(user), { code: 'EPERM' })), 'EPERM');
});

test('AC A6-11: main の engineLog に、誤りの文（.message）・エンジンの誤りの文の素の形・場所の値をそのまま入れる行が無い（起動の行は logPaths で包む）', T, () => {
  const raw = [...R.logPathLines(MAIN).keys()];
  for (const re of [/\.message(?!\s*\))/, /engineExe\(/, /engineLog\(eng\.lastError\)/, /stderrTail/, /getPath\(/]) {
    assert.deepStrictEqual(raw.filter((l) => re.test(l) && !/^engineLog\(`ホットキー: \$\{r\.state\.message\}`\)$/.test(l)), [], String(re));
  }
  assert.ok(MAIN.includes("engineLog(logPaths(hideEnginePath(eng, `${eng.name} 起動: ${engineExe(eng)} ${plan.args.join(' ')}（作業フォルダ: ${plan.cwd}）`)));"), '起動の行の場所を短くしない（合い言葉の道も伏せたまま）');
  assert.strictEqual((MAIN.match(/engineLog\(logPaths\(eng\.lastError\)\)/g) || []).length, 3, 'エンジンの誤りの行（起動できない・落ちた）の場所を短くしない');
  assert.ok(!/engineLog\(`finalize failed: \$\{e\.message\}`\)/.test(MAIN));
});

test('AC A6-11: 起動の行は場所を名前の最後だけにして書く（場面の engine.log。偽の whisper の場所が丸ごと出ない）', SCENE, async () => {
  const o = await scene('ac-final-mic-late');
  const line = o.log.find((l) => l.startsWith('文字起こしエンジン 起動:'));
  assert.ok(line && line.includes('…fake-whisper.js') && line.includes('（作業フォルダ: …helpers）'), line);
  assert.ok(!line.includes(path.join(ROOT, 'test')), line);
});

test('AC A6-11 ゲート: engineLog に誤りの文・場所をそのまま入れる行を足すと BLOCK の材料になる。logReason・logPaths・errCode・path.basename を通した行・前からある行の字の直し・画面は通す', T, () => {
  const before = "function f(e, p) {\n  engineLog(`開けません: ${logReason(e)}`);\n  engineLog(`x: ${eng.lastError}`);\n}\n";
  const add = (line) => before.replace('}\n', `  ${line}\n}\n`);
  for (const line of ['engineLog(`開けません: ${e.message}`);', 'engineLog(`開けません: ${e && e.message}`);', 'engineLog(eng.lastError);',
    "engineLog(`起動: ${engineExe(eng)}`);", 'engineLog(`場所: ${dataDir}`);', 'engineLog(`場所: ${q.dir}`);', "engineLog(`場所: ${path.join(a, 'b')}`);",
    "engineLog(`場所: ${app.getPath('userData')}`);", 'engineLog(hideEnginePath(eng, `起動: ${plan.cwd}`));']) {
    assert.strictEqual(R.logPathFindings('src/main.js', before, add(line)).length, 1, line);
  }
  for (const line of ['engineLog(`開けません: ${logReason(e)}`);', 'engineLog(`開けません: ${errCode(e)}`);', 'engineLog(`場所: ${path.basename(q.dir)}`);',
    'engineLog(logPaths(eng.lastError));', 'engineLog(lib.logPaths(`起動: ${engineExe(eng)}`));', "engineLog('決まった字');", 'engineLog(`数: ${n}`);']) {
    assert.deepStrictEqual(R.logPathFindings('src/main.js', before, add(line)), [], line);
  }
  // 前からある行の字を直しただけ（数が増えない）・画面のファイル・src の外は数えない
  assert.deepStrictEqual(R.logPathFindings('src/main.js', before, before.replace('${eng.lastError}', '${eng.lastError}!')), []);
  assert.deepStrictEqual(R.logPathFindings('src/renderer/x.js', before, add('engineLog(`${e.message}`);')), []);
  assert.deepStrictEqual(R.logPathFindings('tools/x.js', before, add('engineLog(`${e.message}`);')), []);
  assert.ok(R.SCOPE.sees.some((s) => s.startsWith('記録の行のフォルダの場所')), 'ゲートの射程に載っていない');
  const risk = read('tools/risk.js');
  assert.ok(/for \(const f of \[\.\.\.changed\]\.filter\(logPathTarget\)\)[\s\S]{0,200}logPathFindings\(f, at\(base, f\), at\(head, f\)\)[\s\S]{0,80}add\('BLOCK', '記録の行のフォルダの場所'/.test(risk), 'analyze が見張りを呼ばない');
});

// ---------------------------------------------------------------- A5-5: 会議のキーを入れたら保存する
test('AC A5-5: ［設定］で会議のキーを入れると、その場で1回保存する（ほかの設定を替えなくても）。同じキー・修飾キーの無いキーでは保存しない', ST, async () => {
  const l = await load(APP);
  await l.drain();
  const hk = l.byId.get('meetingHotkey');
  const n0 = l.called('saveSettings').length;
  l.key({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }, hk);
  await l.drain();
  const saved = l.called('saveSettings').slice(n0);
  assert.strictEqual(saved.length, 1, 'キーを入れても保存しない');
  assert.strictEqual(saved[0].args[0].meetingHotkey, 'Control+Alt+K');
  l.key({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true }, hk);
  l.key({ key: 'q', code: 'KeyQ' }, hk);
  await l.drain();
  assert.strictEqual(l.called('saveSettings').length, n0 + 1, '同じキー・修飾キーの無いキーで保存した');
  assert.strictEqual(hk.value, 'Control+Alt+K');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// ---------------------------------------------------------------- AU-8: Ctrl+C・Ctrl+X も履歴に残さない
test('AC AU-8: CF_HTML の頭の位置は UTF-8 のバイトの数で、断片を正しく指す。copyh の命令は文字と CF_HTML を base64 で1行に載せる', T, () => {
  const frag = '<p>見出し𠮷 &amp; <b>太字</b></p>';
  const c = lib.cfHtml(frag);
  const b = Buffer.from(c, 'utf8');
  const at = (k) => Number(new RegExp(`${k}:(\\d{10})`).exec(c)[1]);
  assert.strictEqual(b.subarray(at('StartFragment'), at('EndFragment')).toString('utf8'), frag);
  assert.strictEqual(at('EndHTML'), b.length);
  assert.ok(b.subarray(at('StartHTML')).toString('utf8').startsWith('<html>'));
  assert.ok(c.startsWith('Version:0.9\r\n'));
  const cmd = lib.copyHtmlCommand('一行目\n二行目', frag);
  assert.ok(!cmd.includes('\n'));
  const [head, t, h] = cmd.split(' ');
  assert.strictEqual(head, 'copyh');
  assert.strictEqual(Buffer.from(t, 'base64').toString('utf8'), '一行目\n二行目');
  assert.strictEqual(Buffer.from(h, 'base64').toString('utf8'), c);
});

test('AC AU-8: 常駐の PowerShell の copyh は、文字と HTML を同じ除外の印（履歴・クラウドの同期）で置く', T, () => {
  const s = lib.pasterScript();
  const i = s.indexOf("elseif($l.StartsWith('copyh '))");
  assert.ok(i > 0, 'copyh の命令が無い');
  const part = s.slice(i);
  for (const k of ["$d.SetText($t)", "$d.SetData('HTML Format',[System.IO.MemoryStream]::new([Convert]::FromBase64String($a[1])))",
    "$d.SetData('ExcludeClipboardContentFromMonitorProcessing',(& $z))", "$d.SetData('CanIncludeInClipboardHistory',(& $z))",
    "$d.SetData('CanUploadToCloudClipboard',(& $z))", '[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)']) {
    assert.ok(part.includes(k), k);
  }
  assert.ok(part.indexOf("'CanUploadToCloudClipboard'") < part.indexOf('SetDataObject'), '印を付ける前に置いた');
});

test('AC AU-8: copyPrivate は html があれば copyh で置き、読み返して合えば private。常駐の口が無い・合わないときは Electron で文字と HTML を書く（ClipboardItem の並びの write）', T, async () => {
  // Electron 45 の main の clipboard.write は ClipboardItem の並びを受ける（tools/electron-smoke の 21・22・23 と同じ形）。ClipboardItem は d で渡す
  class Item { constructor(data) { this.data = data; } }
  const mk = (writable, echo) => {
    let clip = '';
    const lines = [];
    const writes = [];
    const d = {
      clip: { readText: async () => clip, writeText: async (t) => { writes.push(t); clip = t; },
        write: async (items) => { writes.push(items.map((x) => (x instanceof Item ? x.data : 'ClipboardItem でない'))); clip = items[0].data['text/plain']; } },
      ClipboardItem: Item,
      paster: () => (writable ? { writable: () => true, write: (line) => { lines.push(line); if (echo) clip = '写した字'; } } : null),
      sleep: async () => {},
    };
    return { d, lines, writes };
  };
  const a = mk(true, true);
  assert.strictEqual(await lib.copyPrivate('写した字', a.d, { html: '<b>写した字</b>' }), 'private');
  assert.deepStrictEqual(a.lines, [`${lib.copyHtmlCommand('写した字', '<b>写した字</b>')}\n`]);
  assert.deepStrictEqual(a.writes, [], 'Electron でも書いた（履歴に入る）');
  const b = mk(true, false);
  assert.strictEqual(await lib.copyPrivate('写した字', b.d, { html: '<b>写した字</b>' }), 'electron');
  assert.deepStrictEqual(b.writes, [[{ 'text/plain': '写した字', 'text/html': '<b>写した字</b>' }]], '代わりの書き方で HTML を落とした（書式つきで貼れない）');
  const c = mk(false, false);
  assert.strictEqual(await lib.copyPrivate('写した字', c.d, { html: '<b>x</b>' }), 'electron');
  assert.deepStrictEqual(c.writes, [[{ 'text/plain': '写した字', 'text/html': '<b>x</b>' }]]);
  // HTML が無い（［コピー］・［状態をコピー］）ときの代わりの書き方は今どおり writeText
  const f = mk(false, false);
  assert.strictEqual(await lib.copyPrivate('写した字', f.d), 'electron');
  assert.deepStrictEqual(f.writes, ['写した字']);
  // html が無ければ今の copy の命令（［コピー］・［状態をコピー］は今のまま）
  const e = mk(true, true);
  assert.strictEqual(await lib.copyPrivate('写した字', e.d), 'private');
  assert.deepStrictEqual(e.lines, [`${lib.copyCommand('写した字')}\n`]);
});

test('AC AU-8: main の clipboard:copy-rows は本体の窓からだけ受け、文字が無ければ写さない', SCENE, async () => {
  const o = await scene('ac-copy-rows');
  assert.deepStrictEqual([o.other, o.afterOther], [{ ok: false }, '前の中身'], 'ほかの窓の頼みで写した');
  assert.deepStrictEqual([o.empty, o.afterEmpty], [{ ok: false }, '前の中身']);
  assert.deepStrictEqual([o.main, o.afterMain], [{ ok: true }, '本体の窓の字']);
  assert.deepStrictEqual(o.rowsAfterMain, { text: '本体の窓の字', html: '<b>本体</b>' }, 'この台（常駐の口が無い）の代わりの書き方で HTML を落とした');
  const h = MAIN.slice(MAIN.indexOf("ipcMain.handle('clipboard:copy-rows'"), MAIN.indexOf('\n  });', MAIN.indexOf("ipcMain.handle('clipboard:copy-rows'")));
  assert.ok(h.includes('if (!fromMainWin(e)) return { ok: false };') && h.includes('await copyPrivate(text, { html })'), h);
  assert.ok(h.includes('o.html.length <= lib.CLIP_ROWS_HTML_MAX'), '大きすぎる HTML を外さない');
  assert.ok(read('src/preload.js').includes("copyRows: (text, html) => ipcRenderer.invoke('clipboard:copy-rows', { text, html }),"));
});

// 画面: 選んだ文字は台の継ぎ目（copySel）で決める
function openCopy(sel, returns = {}) {
  const st = { sel, removed: 0 };
  return load(APP, { copySel: { take: () => st.sel, remove: () => { st.removed += 1; } }, returns }).then((l) => { l.st = st; return l; });
}
const rowsCopied = (l) => l.called('copyRows').map((c) => c.args);
const cdGuard = () => ({ setData() { throw new Error('clipboardData に書いた（履歴に入る）'); } });

test('AC AU-8: ページの選んだ文字の Ctrl+C は、既定を止めて copyRows（文字と HTML）で写す。clipboardData には書かない。選んでいなければ今のまま', ST, async () => {
  const l = await openCopy({ text: '決めたこと', html: '<b>決めたこと</b>', editable: false });
  await l.drain();
  const body = l.document.body;
  const ev = l.key({ type: 'copy', clipboardData: cdGuard() }, body);
  await l.drain();
  assert.strictEqual(ev.defaultPrevented, true, '既定を止めない（Chromium が履歴に入る形で置く）');
  assert.deepStrictEqual(rowsCopied(l), [['決めたこと', '<b>決めたこと</b>']]);
  l.st.sel = null;
  const e2 = l.key({ type: 'copy', clipboardData: cdGuard() }, body);
  await l.drain();
  assert.deepStrictEqual([e2.defaultPrevented, rowsCopied(l).length], [false, 1], '選んでいないのに写した');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('AC AU-8: Ctrl+X は文の欄の選んだ文字なら写してから消し（継ぎ目の remove）、文の欄でない所では今どおり何もしない', ST, async () => {
  const l = await openCopy({ text: '切る文', html: '切る文', editable: true });
  await l.drain();
  const body = l.document.body;
  const ev = l.key({ type: 'cut', clipboardData: cdGuard() }, body);
  await l.drain();
  assert.deepStrictEqual([ev.defaultPrevented, rowsCopied(l), l.st.removed], [true, [['切る文', '切る文']], 1]);
  l.st.sel = { text: '読むだけの文', html: '読むだけの文', editable: false };
  const e2 = l.key({ type: 'cut', clipboardData: cdGuard() }, body);
  await l.drain();
  assert.deepStrictEqual([e2.defaultPrevented, rowsCopied(l).length, l.st.removed], [false, 1, 1]);
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('AC AU-8: 入力欄（input・textarea）の中の Ctrl+C・Ctrl+X は今のまま（Chromium が写す。設定の値・検索の語）', ST, async () => {
  const l = await openCopy({ text: '欄の字', html: '欄の字', editable: true });
  await l.drain();
  for (const id of ['searchBox', 'dictionary']) {
    const el = l.byId.get(id);
    assert.ok(el, id);
    for (const type of ['copy', 'cut']) {
      const ev = l.key({ type, clipboardData: { setData() {} } }, el);
      assert.strictEqual(ev.defaultPrevented, false, `${id} ${type}`);
    }
  }
  await l.drain();
  assert.deepStrictEqual([rowsCopied(l), l.st.removed], [[], 0]);
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('AC AU-8: main が写せなかったと答えたら「コピーできませんでした」を出す', ST, async () => {
  const l = await openCopy({ text: '写せない字', html: '', editable: false }, { copyRows: () => ({ ok: false }) });
  await l.drain();
  l.key({ type: 'copy', clipboardData: cdGuard() }, l.document.body);
  await l.drain();
  assert.strictEqual(l.byId.get('toast').textContent, 'コピーできませんでした');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
