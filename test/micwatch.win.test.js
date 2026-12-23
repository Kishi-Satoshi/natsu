/*
 * micwatch.win.test.js — 0.9.3 Task M-2（計画 docs/plans/2026-10-22-093.md の決めたこと 1・3）: 会議の検出の見張りの PowerShell を本物の Windows で回す
 * Windows でないときは、ファイルの頭で抜ける（test.skip にしない。ci.yml は飛ばしたテストを Linux で 0 件しか許さない）。
 * HKCU の下に一時のキー（Software\NaTsuTest-<乱数>\microphone。名前に本当の名前を書かない）を作り、Windows の「マイクを使っているアプリ」の
 * 記録と同じ形の値（LastUsedTimeStart・LastUsedTimeStop の QWORD）を置いて、mainlib.micWatchScript をその root で起こす。
 * 一覧の proc はテストを回しているプロセス（node か electron）にした写し（会議のアプリが動いていない機械でも「プロセスがある」になる）。済んだらキーを消す。
 */
'use strict';
if (process.platform !== 'win32') return;

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const lib = require('../src/mainlib');

const KEY = `Software\\NaTsuTest-${crypto.randomBytes(4).toString('hex')}`;
const ROOT = `${KEY}\\microphone`;
const NOW = '133713371337133713';
const ps = (cmd) => new Promise((resolve, reject) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${cmd}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`powershell ${c}: ${err}`))));
});
// キーを作って値を置く（値は [名前, 数か文字, 'QWord'|'String']）
const setKey = (sub, values) => ps([`$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${ROOT}\\${sub.replace(/'/g, "''")}')`,
  ...values.map(([n, v, kind]) => `$k.SetValue('${n}', ${kind === 'String' ? `'${v}'` : `[int64]${v}`}, [Microsoft.Win32.RegistryValueKind]::${kind})`), '$k.Close()'].join('; '));
const use = (start, stop) => [['LastUsedTimeStart', start, 'QWord'], ['LastUsedTimeStop', stop, 'QWord']];
// テストを回しているプロセスの名前（npm test は node、CI の electron-smoke は Electron の Node の electron。CI run 39740296526 の electron-smoke で
// 'node' と決め打ちにして赤になった）
const SELF_PROC = path.basename(process.execPath).replace(/\.exe$/i, '').toLowerCase();
const APPS = lib.MEET_APPS.map((a) => ({ ...a, proc: [SELF_PROC] }));
const SELF = 'C:\\Test\\Chrome\\chrome.exe';   // 一覧にある名前を自分にして、自分を除くことを見る

// 見張りを起こし、行を集める。0.22.3（計画 docs/plans/2026-12-21-meetdetect.md）で意図して変えた: 既定は前からの記録（audio: false）。録音のセッションの道は
// 下の fakeAudio と audio: true のテスト
function watch(opts = {}) {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lib.micWatchScript({ root: ROOT, self: SELF, apps: APPS, everyMs: 300, parent: process.pid, audio: false, ...opts })],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const lines = [];
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
  const waitLines = async (n, ms = 15000) => { const until = Date.now() + ms; while (lines.length < n && Date.now() < until) await new Promise((r) => setTimeout(r, 50)); return lines.slice(); };
  return { p, lines, waitLines, stop: () => { try { p.kill(); } catch (_) { /* noop */ } } };
}

test.before(async () => {
  await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, 0));                                   // 使っている（大文字の名前も小文字で比べる）
  await setKey('NonPackaged\\C:#Test#Slack#slack.exe', use(NOW, '133713371337199999'));                   // 使い終わった
  await setKey('NonPackaged\\C:#Test#Webex#webex.exe', [['LastUsedTimeStart', NOW, 'QWord'], ['LastUsedTimeStop', '0', 'String']]);   // Stop が読めない
  await setKey('NonPackaged\\C:#Test#Other#notepad.exe', use(NOW, 0));                                   // 一覧に無い
  await setKey('NonPackaged\\C:#Test#Chrome#chrome.exe', use(NOW, 0));                                   // 自分のパス
  await setKey('NonPackaged\\C:#Test#Notion#Notion.exe', use(NOW, 0));                                   // 持ち主の実機の記録: Notion は会議のアプリでない
  await setKey('NonPackaged\\C:#Test#Edge#msedge.exe', use(0, 0));                                       // 使ったことの無いキー（Start が 0）
  await setKey('MSTeams_8wekyb3d8bbwe', use('133713371337133700', 0));                                   // 新しい Teams（パッケージ）
  await setKey('NotionHQ.Notion_testpkg', use(NOW, 0));                                                   // Notion のパッケージの形
});
test.after(async () => {
  await ps(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${KEY}', $false)`);
});

// 0.9.4 D-1 で意図して直した: 見張りは読むたびに行を書く（変わらなくても同じ行を書く）。前は変わったときだけ書いたので、判断の「2回読んだら出す」に
// 2回目が来ず、会議のアプリだけがマイクを使い続けるとパネルが出なかった（持ち主の engine.log で確かめた）
const waitFor = async (pred, ms = 15000) => { const until = Date.now() + ms; while (!pred() && Date.now() < until) await new Promise((r) => setTimeout(r, 50)); return pred(); };
test('M1・M5・0.9.4 D-1: 最初の行は一覧の「使っている」だけ（パス・一覧に無い名前・自分・Notion・使い終わった・Stop が読めない・Start が 0 が無い）。変わらなくても読むたびに同じ行を書く。キーを「使い終わった」に書き換えると次の行が変わる', { timeout: 30000 }, async () => {
  const w = watch();
  try {
    const first = await w.waitLines(1);
    assert.deepStrictEqual(first[0], 'mic teams:133713371337133700,zoom:133713371337133713');
    assert.deepStrictEqual(lib.parseMicLine(first[0]).items.map((x) => x.id), ['teams', 'zoom']);
    for (const l of first) assert.ok(!/[\\#:]\w*\.exe|notepad|notion|chrome|slack|webex|edge/i.test(l), l);
    // 変わらなくても書く（300ms ごとに読んで 3 行以上、どれも同じ）。0.12.0（R32）で意図して直した: 前は 1.5 秒だけ待ってから数えた。
    // CI run 40175010698 の electron-smoke で、Windows の機械が遅れた間に見張りが 1.5 秒で 1 行しか書かず赤になった（同じ run の「1 回の読みは 20ms まで」も
    // 前の run の約 1.4 倍の時間）。決まった時間で数えず、3 行を待つ（15 秒まで。変わったときだけ書く形なら 1 行のままで赤）
    await w.waitLines(3);
    assert.ok(w.lines.length >= 3 && w.lines.every((l) => l === first[0]), JSON.stringify(w.lines));
    await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, '133713371337199999'));
    assert.ok(await waitFor(() => w.lines[w.lines.length - 1] === 'mic teams:133713371337133700'), JSON.stringify(w.lines.slice(-3)));
    await setKey('MSTeams_8wekyb3d8bbwe', use('133713371337133700', '133713371337199999'));
    assert.ok(await waitFor(() => w.lines[w.lines.length - 1] === 'mic -'), JSON.stringify(w.lines.slice(-3)));
  } finally {
    w.stop();
    await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, 0));
    await setKey('MSTeams_8wekyb3d8bbwe', use('133713371337133700', 0));
  }
});

// 0.9.4 D-1（つなげた試験）: 本物の見張りの行を、main と同じ順に parseMicLine → nudgeStep に通す。使っているキーを2回の読みより長く置くと出す
// （参加の前の画面を開いてマイクを使い始めた形）。使い終わりに書き換えると引っ込める。0.9.3 はこのつなぎを試していなかった
test('0.9.4 D-1: 本物の見張りの行を parseMicLine → nudgeStep に通すと、使っているキーを2回の読みより長く置けばパネルを出す', { timeout: 60000 }, async () => {
  const apps = lib.MEET_APPS.map((a) => ({ ...a, proc: a.id === 'zoom' ? [SELF_PROC] : ['natsu-no-such-process'] }));
  const w = watch({ apps });
  let st = lib.nudgeInit({ on: true, mute: [] });
  const shows = [];
  let hid = false;
  let seen = 0;
  const pump = () => {
    for (; seen < w.lines.length; seen++) {
      const r = lib.parseMicLine(w.lines[seen]);
      if (!r || r.kind !== 'mic') continue;
      const o = lib.nudgeStep(st, { type: 'sample', items: r.items, now: Date.now() });
      st = o.st;
      if (o.show) shows.push(o.show.id);
      if (o.hide) hid = true;
    }
  };
  try {
    assert.ok(await waitFor(() => { pump(); return shows.length > 0; }), `出さない: ${JSON.stringify(w.lines.slice(0, 5))}`);
    assert.deepStrictEqual(shows, ['zoom']);
    await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, '133713371337199999'));
    // 0.22.3 で意図して変えた: 前は離した最初の読みで引っ込めた。今は 8 秒の後
    assert.ok(await waitFor(() => { pump(); return hid; }, 20000), '使い終わっても引っ込めない');
    assert.deepStrictEqual(shows, ['zoom'], '2つ目を出した');
  } finally {
    w.stop();
    await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, 0));
  }
});

// 0.12.1 LV-1（計画 docs/plans/2026-10-24-121.md の決めたこと L4・問9。つなげた試験）: 本物の見張りの行を、main と同じ順に parseMicLine → leaveStep に通す。
// パネルから始めた Zoom（W）を使っている間は止めず、キーを「使い終わった」（Stop を書く）にすると、放した読みの4回目で stop（3回目では止めない。0.22.3 の MQ-6 で意図して変えた: 前は3回目）。
// 偽の時計は使わず、now は mic の行ごとに 2 秒ずつ足す（本物の見張りの読みの間と同じ）
test('0.12.1 LV-1: 本物の見張りの行を parseMicLine → leaveStep に通すと、W のアプリが放したのを4回続けて読んだ時に stop（3回目では止めない）', { timeout: 30000 }, async () => {
  const ML = require('../src/meetleave');
  const apps = lib.MEET_APPS.map((a) => ({ ...a, proc: a.id === 'zoom' ? [SELF_PROC] : ['natsu-no-such-process'] }));
  const w = watch({ apps });
  let st = ML.leaveInit({ apps: ML.LEAVE_IDS, first: 'zoom' });
  let now = 1700000000000;
  let seen = 0;
  let released = 0;   // 続けての「mic -」の読みの数
  const acts = [];
  let stoppedAt = 0;
  const pump = () => {
    for (; seen < w.lines.length; seen++) {
      const r = lib.parseMicLine(w.lines[seen]);
      if (!r || r.kind !== 'mic') continue;
      now += 2000;
      released = r.items.length ? 0 : released + 1;
      const o = ML.leaveStep(st, { type: 'sample', items: r.items, now });
      st = o.st;
      acts.push(o.act);
      if (o.act === 'stop' && !stoppedAt) stoppedAt = released;
    }
  };
  let flipped = false;
  try {
    // 使っている読みを3回より長く: 止めない
    assert.ok(await waitFor(() => { pump(); return acts.length >= 4; }), `行が来ない: ${JSON.stringify(w.lines.slice(0, 5))}`);
    assert.ok(!acts.includes('stop'), JSON.stringify(acts));
    await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, '133713371337199999'));
    flipped = true;
    assert.ok(await waitFor(() => { pump(); return stoppedAt > 0; }), `止めない: ${JSON.stringify(acts)} ${JSON.stringify(w.lines.slice(-4))}`);
    assert.strictEqual(stoppedAt, 4, `放した読みの ${stoppedAt} 回目で止めた: ${JSON.stringify(acts)}`);
  } finally {
    w.stop();
    if (flipped) await setKey('NonPackaged\\C:#Test#Zoom#bin#Zoom.exe', use(NOW, 0));
  }
});

// ---------------------------------------------------------------- 0.22.3: 録音のセッション（計画 docs/plans/2026-12-21-meetdetect.md の決めたこと 1〜5）
// 録音の機器の無い CI でも当て・start・読めないときの分かれ道を回せるように、fakeAudio のファイル（行は「<pid> <状態>」）を型の答えの代わりに読ませる。
// 名前の変更で差し替える（半端な読みを避ける）。差し替えが読みとぶつかったら少し待ってやり直す
const fakeFile = () => {
  const file = path.join(os.tmpdir(), `ntmic-${crypto.randomBytes(4).toString('hex')}.txt`);
  const set = async (...rows) => {
    fs.writeFileSync(`${file}.new`, rows.join('\r\n'));
    for (let i = 0; ; i++) {
      try { fs.renameSync(`${file}.new`, file); return; } catch (e) { if (i >= 50) throw e; await new Promise((r) => setTimeout(r, 20)); }
    }
  };
  return { file, set, done: () => { for (const f of [file, `${file}.new`]) fs.rmSync(f, { force: true }); } };
};
const ZOOM = lib.MEET_APPS.filter((a) => a.id === 'zoom').map((a) => ({ ...a, proc: [SELF_PROC] }));   // 1つのプロセスが1つの id だけに当たる一覧
const last = (w) => w.lines[w.lines.length - 1];
test('0.22.3: Active のセッションのプロセスを一覧に当てて初めの読みから出す。start は Active の間同じ・Inactive で消え・次の Active で新しい。PID 0・無いプロセス・Inactive は出ない。例外の回は err read で、直った後も同じ start', { timeout: 60000 }, async () => {
  const f = fakeFile();
  await f.set('0 1', '2147483000 1', `${process.pid} 0`, `${process.pid} 1`);
  const w = watch({ apps: ZOOM, audio: true, fakeAudio: f.file });
  try {
    await w.waitLines(3);
    const a = w.lines[0];
    assert.match(a, /^mic zoom:[1-9]\d{17}$/);
    assert.ok(w.lines.length >= 3 && w.lines.every((l) => l === a), JSON.stringify(w.lines));
    assert.strictEqual(lib.parseMicLine(a).items.length, 1);
    // 読めない回をはさんでも同じ start
    await f.set('throw');
    assert.ok(await waitFor(() => last(w) === 'err read'), JSON.stringify(w.lines.slice(-3)));
    await f.set(`${process.pid} 1`);
    assert.ok(await waitFor(() => last(w) !== 'err read'), JSON.stringify(w.lines.slice(-3)));
    assert.strictEqual(last(w), a);
    // Inactive だけ・システムの音・無いプロセスだけ・一覧に無い名前（見張りの PowerShell 自身）だけ
    await f.set(`${process.pid} 0`, '0 1', '2147483000 1', `${w.p.pid} 1`);
    assert.ok(await waitFor(() => last(w) === 'mic -'), JSON.stringify(w.lines.slice(-3)));
    assert.ok(w.lines.every((l) => l === a || l === 'mic -' || l === 'err read'), JSON.stringify(w.lines));
    await f.set(`${process.pid} 1`);
    assert.ok(await waitFor(() => /^mic zoom:/.test(last(w))), JSON.stringify(w.lines.slice(-3)));
    assert.notStrictEqual(last(w), a, 'Inactive の後も前の start を出した');
  } finally { w.stop(); f.done(); }
});
test('0.22.3: 型を作れなければ err audio を1回だけ書き、前からの記録を読み続ける', { timeout: 30000 }, async () => {
  const w = watch({ audio: true, fakeAudio: 'fail' });
  try {
    await w.waitLines(4);
    assert.ok(w.lines.length >= 4, JSON.stringify(w.lines));
    assert.strictEqual(w.lines[0], 'err audio');
    assert.ok(w.lines.slice(1).every((l) => l === 'mic teams:133713371337133700,zoom:133713371337133713'), JSON.stringify(w.lines));
  } finally { w.stop(); }
});
test('0.22.3: 本物の型を作れて、録音のセッションを読める（録音の機器が無くても err を出さない）。前からの記録の「使っている」は出さない。読みは 50ms まで', { timeout: 60000 }, async () => {
  const w = watch({ audio: true, timing: true });
  try {
    await w.waitLines(16, 45000);
    const mic = w.lines.filter((l) => !l.startsWith('t '));
    assert.ok(mic.length >= 6 && mic.every((l) => l === 'mic -'), JSON.stringify(w.lines));
    const ts = w.lines.filter((l) => l.startsWith('t ')).map((l) => Number(l.slice(2))).slice(1).sort((a, b) => a - b);
    assert.ok(ts.length >= 4 && ts[Math.floor(ts.length / 2)] <= 50, `読みが遅い: ${ts.join(',')}`);
  } finally { w.stop(); }
});
test('0.22.3: 録音のセッションの行を parseMicLine → nudgeStep・leaveStep に通すと、パネルを1回出し、離した4回目の読みで stop', { timeout: 60000 }, async () => {
  const ML = require('../src/meetleave');
  const f = fakeFile();
  await f.set(`${process.pid} 1`);
  const w = watch({ apps: ZOOM, audio: true, fakeAudio: f.file });
  let nudge = lib.nudgeInit({ on: true, mute: [] });
  let leave = ML.leaveInit({ apps: ML.LEAVE_IDS, first: 'zoom' });
  let now = 1700000000000;
  let seen = 0;
  let released = 0;
  let stoppedAt = 0;
  let hidAt = 0;
  const shows = [];
  const pump = () => {
    for (; seen < w.lines.length; seen++) {
      const r = lib.parseMicLine(w.lines[seen]);
      if (!r || r.kind !== 'mic') continue;
      now += 2000;
      released = r.items.length ? 0 : released + 1;
      const n = lib.nudgeStep(nudge, { type: 'sample', items: r.items, now });
      nudge = n.st;
      if (n.show) shows.push(n.show.id);
      if (n.hide && !hidAt) hidAt = released;
      const l = ML.leaveStep(leave, { type: 'sample', items: r.items, now });
      leave = l.st;
      if (l.act === 'stop' && !stoppedAt) stoppedAt = released;
    }
  };
  try {
    assert.ok(await waitFor(() => { pump(); return shows.length > 0 && seen >= 4; }), JSON.stringify(w.lines.slice(0, 5)));
    assert.strictEqual(stoppedAt, 0);
    await f.set(`${process.pid} 0`);
    assert.ok(await waitFor(() => { pump(); return hidAt > 0; }), JSON.stringify(w.lines.slice(-6)));
    assert.deepStrictEqual(shows, ['zoom']);
    assert.strictEqual(stoppedAt, 4);
    assert.strictEqual(hidAt, 5, '離した最初の読みから 8 秒で引っ込めない');
  } finally { w.stop(); f.done(); }
});

test('決めたこと 3: proc のプロセスが無いアプリの古い値は出さない（落ちたアプリの Stop == 0 が残っても出しっぱなしにしない）。root が無ければ mic -', { timeout: 30000 }, async () => {
  const apps = lib.MEET_APPS.map((a) => ({ ...a, proc: a.id === 'zoom' ? [SELF_PROC] : ['natsu-no-such-process'] }));
  const w = watch({ apps });
  try {
    assert.strictEqual((await w.waitLines(1))[0], 'mic zoom:133713371337133713');
  } finally { w.stop(); }
  const w2 = watch({ root: `${KEY}\\no-such-root` });
  try {
    assert.strictEqual((await w2.waitLines(1))[0], 'mic -');
  } finally { w2.stop(); }
});

test('決めたこと 13: 1 回の読みは 20ms まで（読みごとの時間の中央値。最初の読みは .NET の読み込みを含むので除く）。親が居なければ自分で終わる', { timeout: 30000 }, async () => {
  const w = watch({ timing: true });
  try {
    // 0.9.4 D-1 で意図して直した: 見張りは読むたびに mic の行も書くので、読み1回で2行（mic と t）。t の行を 5 つ以上集める（前は 8 行で t が 5 つ以上あった）
    const ls = await w.waitLines(12);
    const ts = ls.filter((l) => l.startsWith('t ')).map((l) => Number(l.slice(2))).slice(1).sort((a, b) => a - b);
    assert.ok(ts.length >= 4, JSON.stringify(ls));
    assert.ok(ts[Math.floor(ts.length / 2)] <= 20, `読みが遅い: ${ts.join(',')}`);
  } finally { w.stop(); }
  // 親の pid に居ないもの（0 より大きく、まず使われない数）を渡すと、最初の見回りで終わる
  const gone = watch({ parent: 2147483000 });
  const code = await new Promise((r) => { gone.p.on('exit', (c) => r(c)); setTimeout(() => r('timeout'), 15000); });
  assert.strictEqual(code, 0, '親が居ないのに終わらない');
});
