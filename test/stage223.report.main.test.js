/*
 * stage223.report.main.test.js — 0.22.3 Task BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・R4・R5・R7・K1・K2・K7・M9・RM-1〜RM-11）
 * ［バグを報告する］の main（mainrun の場面: 本物の中継のコードと偽の GitHub・Slack。helpers/report-scenes.js）・preload・画面（simrun）。
 * 見本の字は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const PRE = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const SCENE = { timeout: sceneTimeout(60000) };
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const TITLE = '押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せた物）とメールアドレスを担当に送ります。議事録の中身は送りません';
const FILE_RE = /^natsu-diag-\d{8}-\d{6}(-[2-9])?\.txt$/;

function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', '--relay=text', '--report', ...args, `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 55000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last.slice(0, 400)}\n${stderr}`)); }
      });
  });
}
const posts = (r) => r.gh.filter((g) => g.method === 'POST');
const fileToast = (why, name) => `バグの報告を送れませんでした（${why}）。代わりに、ダウンロードのフォルダに ${name} を書き出しました。開いたフォルダのそのファイルを担当に送ってください。`;
const reportLines = (r) => r.log.filter((l) => /^(バグの報告|診断を書き出)/.test(l));

// ---------------------------------------------------------------- RM-1・RM-5（main）・RM-7
test('RM-1・RM-7: 本体の窓からだけ。押すと /v1/report に1回・続けて /v1/report/part に順に（間は 1 秒）。送っている途中の二度目は送らない・30 秒の内は「さっき送りました」・後の報告の 1 つ目に前の「バグの報告を送った」の行', SCENE, async () => {
  const r = await scene('br-send', ['--downloads=ok']);
  assert.deepStrictEqual(r.other, { ok: false });
  assert.strictEqual(r.ghAfterOther, 0, '本体の窓でない所から送った');
  assert.strictEqual(r.a.kind, 'sent');
  assert.strictEqual(r.a.text, L.reportToast('sent', { issue: 1, lines: Number(/記録（(\d+) 行/.exec(r.a.text)[1]) }));
  assert.deepStrictEqual(r.a2, r.a, '送っている途中の二度目の答えが違う');
  const n = r.parts1.length;
  assert.ok(n >= 3 && n <= 8, `${n}`);
  // 1 回目の報告: 1 つ目の部分 → 2 つ目から（同じ issue のコメント）。間は 1 秒より短くない
  const first = posts(r).slice(0, n);
  assert.deepStrictEqual(first.map((g) => (g.k ? g.k[0] : 1)), Array.from({ length: n }, (_, i) => i + 1));
  for (let i = 1; i < first.length; i++) assert.ok(first[i].at - first[i - 1].at >= 950, `部分 ${i} と ${i + 1} の間が ${first[i].at - first[i - 1].at} ミリ秒`);
  assert.deepStrictEqual(r.calls.slice(0, n), ['/v1/report', ...Array(n - 1).fill('/v1/report/part')]);
  assert.strictEqual(r.ghAfterA, r.ghAfterB, '30 秒の内の二度目を送った');
  assert.deepStrictEqual(r.b, { ok: true, kind: 'again', text: 'さっき送りました（受付 #1）。' });
  // 30 秒の後は新しい報告（新しい番号・新しい issue）
  assert.strictEqual(r.c.kind, 'sent');
  assert.ok(r.c.text.includes('（受付 #2）'));
  const ids = posts(r).filter((g) => /\/issues$/.test(g.path)).map((g) => g.id);
  assert.ok(ids.length === 2 && ids[0] !== ids[1], JSON.stringify(ids));
  // 送ったのは診断の字（並びを変えて LF）。メールは中継が足す（issue の本文の頭）・アプリの記録には無い
  assert.ok(r.parts1[0].startsWith('== 数（記録の行 ') && r.parts1[0].includes('\n== 状態 ==\n') && !r.parts1.join('').includes('\r'));
  assert.ok(r.issues[0].body.includes('`' + r.seededMail + '`'));
  assert.ok(!r.log.some((l) => l.startsWith('バグの報告') && l.includes(r.seededMail)));
  // RM-7: 記録の行（R7）は受付の番号と数だけ。次の報告の 1 つ目に入る
  assert.deepStrictEqual(reportLines(r).map((l) => l.replace(/記録の行 \d+/, '記録の行 N')),
    [`バグの報告を送った（受付 #1・分けた数 ${n}・記録の行 N）`, `バグの報告を送った（受付 #2・分けた数 ${r.parts2.length}・記録の行 N）`]);
  assert.ok(r.parts2[0].includes(reportLines(r)[0]), '前の報告の行が次の報告に無い');
  assert.deepStrictEqual(r.files, [], '送れたのにファイルを書いた');
});

// ---------------------------------------------------------------- RM-2・RM-3
test('RM-2: ログインしていない → 中継へ送らず、ダウンロードのフォルダに診断のファイルを書いて「ログインしていません」', SCENE, async () => {
  const r = await scene('br-login', ['--downloads=ok']);
  assert.deepStrictEqual(r.calls, []);
  assert.strictEqual(r.gh.length, 0);
  assert.strictEqual(r.files.length, 1);
  assert.ok(FILE_RE.test(r.files[0]), r.files[0]);
  assert.deepStrictEqual(r.a, { ok: false, kind: 'file', text: fileToast('ログインしていません', r.files[0]) });
  assert.ok(r.text.startsWith('NaTsu の診断（書き出した日時 ') && r.text.includes('\r\n'), '0.22.3 と同じファイルでない');
  assert.deepStrictEqual(reportLines(r).map((l) => l.replace(/\d+/g, 'N')), ['バグの報告を送れなかった（login）', '診断を書き出した（記録の行 N・ほかの行 N）']);
});

test('RM-3: つながっていない → 中継へ送らずにファイル・「インターネットにつながっていません」', SCENE, async () => {
  const r = await scene('br-offline', ['--downloads=ok']);
  assert.deepStrictEqual(r.calls, []);
  assert.strictEqual(r.files.length, 1);
  assert.deepStrictEqual(r.a, { ok: false, kind: 'file', text: fileToast('インターネットにつながっていません', r.files[0]) });
  assert.strictEqual(reportLines(r)[0], 'バグの報告を送れなかった（offline）');
});

// ---------------------------------------------------------------- RM-4
test('RM-4: GitHub の 401・500・非公開でない・Access の 401・HTML の 401・403・ほかへの転送・切れた・止めたメール → どれもファイルと決めた理由', SCENE, async () => {
  const r = await scene('br-fail', ['--downloads=ok']);
  const want = {
    'gh-401': ['gh-auth', '中継が受け付けませんでした'], 'gh-500': ['gh-down', '中継が受け付けませんでした'], 'repo-public': ['repo-public', '中継が受け付けませんでした'],
    access401: ['login', 'ログインしていません'], html401: ['server', '中継が受け付けませんでした'], access403: ['server', '中継が受け付けませんでした'],
    'redirect-other': ['server', '中継が受け付けませんでした'], drop: ['net', '中継につながりません'], denied: ['denied', 'このメールアドレスでは使えません'],
  };
  assert.deepStrictEqual(r.answers.map((x) => x.label), Object.keys(want));
  const codes = r.log.filter((l) => l.startsWith('バグの報告を送れなかった（')).map((l) => /（(.+)）$/.exec(l)[1]);
  assert.deepStrictEqual(codes, Object.values(want).map((w) => w[0]));
  assert.strictEqual(r.files.length, Object.keys(want).length, `${r.files}`);
  r.answers.forEach((x, i) => {
    assert.strictEqual(x.r.kind, 'file', x.label);
    assert.ok(x.r.text.startsWith(`バグの報告を送れませんでした（${want[x.label][1]}）。代わりに、ダウンロードのフォルダに natsu-diag-`), `${x.label}: ${x.r.text}`);
    assert.ok(x.r.text.includes(r.files[i]) || r.files.some((f) => x.r.text.includes(f)), x.label);
  });
  assert.strictEqual(r.issues.length, 0, 'issue を作った');
});

test('RM-4: 1 日の回数の上限（429 daily-cap）→ ファイルと「今日の報告の回数の上限です」', SCENE, async () => {
  const r = await scene('br-cap', ['--downloads=ok', '--report-env={"DAILY_USER_REPORT":"1"}']);
  assert.strictEqual(r.a.kind, 'sent');
  assert.strictEqual(r.b.kind, 'file');
  assert.ok(r.b.text.startsWith('バグの報告を送れませんでした（今日の報告の回数の上限です）。'), r.b.text);
  assert.strictEqual(reportLines(r).filter((l) => l.startsWith('バグの報告を送れなかった'))[0], 'バグの報告を送れなかった（daily-cap）');
  assert.strictEqual(r.issues.length, 1);
});

// ---------------------------------------------------------------- RM-4・RM-10（時間切れと 10 分の続き）
test('RM-4・RM-10: 1 つ目の時間切れ → ファイル（中継につながりません）。10 分の内の押し直しは同じ番号で 1 つ目から送り issue は1つ。10 分を過ぎたら新しい番号', SCENE, async () => {
  const r = await scene('br-timeout', ['--downloads=ok']);
  assert.strictEqual(r.a.kind, 'file');
  assert.ok(r.a.text.startsWith('バグの報告を送れませんでした（中継につながりません）。'), r.a.text);
  assert.strictEqual(r.b.kind, 'sent', JSON.stringify(r.b));
  assert.strictEqual(r.c.kind, 'file');
  assert.strictEqual(r.d.kind, 'sent', JSON.stringify(r.d));
  const creates = posts(r).filter((g) => /\/issues$/.test(g.path)).map((g) => g.id);
  assert.strictEqual(creates.length, 4, JSON.stringify(creates));
  assert.strictEqual(creates[0], creates[1], '10 分の内の押し直しで番号が変わった');
  assert.notStrictEqual(creates[2], creates[1]);
  assert.notStrictEqual(creates[3], creates[2], '10 分を過ぎた押し直しで同じ番号');
  assert.strictEqual(r.issues.length, 2);
  assert.deepStrictEqual(r.log.filter((l) => l.startsWith('バグの報告を送れなかった')), ['バグの報告を送れなかった（timeout）', 'バグの報告を送れなかった（timeout）']);
  assert.strictEqual(r.files.length, 2, '時間切れでファイルを書かない');
  assert.ok(r.files.every((f) => r.a.text.includes(f) || r.c.text.includes(f)), '書いたファイルの名前がトーストに無い');
});

// ---------------------------------------------------------------- RM-6・RM-10（一部だけ）
test('RM-6・RM-10: 2 つ目の時間切れ → 一部だけ（受付の番号とファイル）。10 分の内の押し直しは同じ番号で 2 つ目から（issue は1つ・コメントは部分ごとに1つ）', SCENE, async () => {
  const r = await scene('br-partial', ['--downloads=ok']);
  assert.strictEqual(r.a.kind, 'partial');
  assert.strictEqual(r.filesAfterA.length, 1);
  const n = Number(/一部（1\/(\d)）/.exec(r.a.text)[1]);
  assert.strictEqual(r.a.text, L.reportToast('partial', { issue: 1, k: 1, n, name: r.filesAfterA[0] }));
  assert.strictEqual(r.b.kind, 'sent', JSON.stringify(r.b));
  assert.strictEqual(r.issues.length, 1);
  assert.deepStrictEqual(r.comments.map((x) => x.head), Array.from({ length: n - 1 }, (_, i) => `（続き ${i + 2}/${n}）`));
  assert.strictEqual(posts(r).filter((g) => /\/issues$/.test(g.path)).length, 1);
  assert.deepStrictEqual(reportLines(r).map((l) => l.replace(/記録の行 \d+・ほかの行 \d+/, 'N')),
    [`バグの報告の一部だけ送った（受付 #1・1/${n}）`, '診断を書き出した（N）', `バグの報告を送った（受付 #1・分けた数 ${n}・記録の行 ${/記録（(\d+) 行/.exec(r.b.text)[1]}）`]);
});

test('RM-6: 2 つ目が 500 → 一部だけとファイル。ダウンロードのフォルダが無い → 「ファイルにも書き出せませんでした」', SCENE, async () => {
  const r = await scene('br-partial-500', ['--downloads=ok']);
  assert.strictEqual(r.a.kind, 'partial');
  assert.strictEqual(r.files.length, 1);
  assert.ok(r.a.text.includes(`ダウンロードのフォルダに ${r.files[0]} も書き出しました`), r.a.text);
  const m = await scene('br-nofile', ['--downloads=missing']);
  assert.deepStrictEqual(m.a, { ok: false, kind: 'nofile', text: 'バグの報告を送れず、ファイルにも書き出せませんでした（ログインしていません・nodir）。' });
  assert.deepStrictEqual(reportLines(m), ['バグの報告を送れなかった（login）', '診断を書き出せませんでした（nodir）']);
});

// ---------------------------------------------------------------- RM-8・RM-9・RM-1（ソース）
test('RM-8: preload の口は bugReport だけ（statusCopy・diagExport が無い）・main の app:status-copy・app:diag-export が無い・app:bug-report は本体の窓からだけ', T, () => {
  assert.ok(PRE.includes("bugReport: () => ipcRenderer.invoke('app:bug-report'),"), 'preload に bugReport の口が無い');
  assert.strictEqual(PRE.split('app:bug-report').length - 1, 1);
  for (const s of ['statusCopy', 'diagExport', 'app:status-copy', 'app:diag-export']) {
    assert.ok(!PRE.includes(s), `preload に ${s}`);
    assert.ok(!MAIN.includes(`'${s}'`), `main に ${s}`);
  }
  const at = MAIN.indexOf("ipcMain.handle('app:bug-report'");
  assert.ok(at > 0 && /if \(!fromMainWin\(e\)\) return \{ ok: false \};\n    return bugReport\(\);/.test(MAIN.slice(at, MAIN.indexOf('\n  });', at))), '本体の窓からだけ受けない');
  // 中継へは Access のログインの session で（relayRequest）
  const run = MAIN.slice(MAIN.indexOf('async function bugReportRun('), MAIN.indexOf('\n}\n', MAIN.indexOf('async function bugReportRun(')));
  assert.ok(run.includes('relay.sendReportPart({ request: relayRequest, session: accessSession(),'), '中継へ Access の session で送らない');
});

test('RM-9: アプリの知らせ backupStale は［バグを報告する］を案内する（［状態をコピー］・Teams のチャンネルは言わない）', T, () => {
  const m = /backupStale: \(at\) => `([^`]+)`/.exec(MAIN);
  assert.ok(m, 'backupStale の字が無い');
  assert.strictEqual(m[1], '議事録の控えを 3 日より長く取れていません（最後に取れた控え: ${at}）。［設定］の左の列の下の［バグを報告する］を押してください。');
});

// ---------------------------------------------------------------- RM-5・RM-11（画面）
const LIST = () => [];
async function boot(returns = {}) {
  const l = await load(APP, { returns: { pagesSearch: LIST, ...returns } });
  await l.drain();
  return l;
}
test('RM-11・R1: 設定の左下は［バグを報告する］→ 版の字（［状態をコピー］・［診断を書き出す］は無い）。ボタンの説明（title）は送る物と送らない物', T, async () => {
  const l = await boot();
  const $ = (id) => l.document.getElementById(id);
  const foot = l.document.querySelector('.setfoot');
  const kids = foot.children;
  const btn = $('setBugReport');
  assert.ok(btn, '［バグを報告する］が無い');
  assert.deepStrictEqual([kids.indexOf(btn), kids.indexOf($('setVer')), kids.length], [0, 1, 2]);
  assert.ok(!$('setStatusCopy'), '［状態をコピー］が残っている');
  assert.ok(!$('setDiagExport'), '［診断を書き出す］が残っている');
  assert.strictEqual(btn.textContent.trim(), 'バグを報告する');
  assert.strictEqual(btn.getAttribute('type'), 'button');
  assert.strictEqual(btn.getAttribute('title'), TITLE);
  assert.ok(!btn.hidden && !btn.hasAttribute('hidden'));
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('RM-5・M9: 押すと bugReport を1回。送っている間は押せず字は「送っています…」で aria-busy。答えの字をトーストに出し、ボタンを戻す。答えが無い・投げたら「バグの報告を送れませんでした。」', T, async () => {
  let release = null;
  const l = await boot({ bugReport: () => new Promise((r) => { release = r; }) });
  const btn = l.document.getElementById('setBugReport');
  const label = () => btn.textContent.trim();
  btn.dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(l.called('bugReport').length, 1);
  assert.strictEqual(btn.disabled, true);
  assert.strictEqual(btn.getAttribute('aria-busy'), 'true');
  assert.strictEqual(label(), '送っています…');
  btn.dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(l.called('bugReport').length, 1, '送っている間に二度送った');
  release({ ok: true, kind: 'sent', text: L.reportToast('sent', { issue: 123, lines: 812 }) }); await l.drain();
  assert.strictEqual(l.document.getElementById('toast').textContent, L.reportToast('sent', { issue: 123, lines: 812 }));
  assert.strictEqual(btn.disabled, false);
  assert.strictEqual(btn.hasAttribute('aria-busy'), false);
  assert.strictEqual(label(), 'バグを報告する');
  for (const ret of [() => ({ ok: false }), () => null, () => { throw new Error('x'); }]) {
    const f = await boot({ bugReport: ret });
    f.document.getElementById('setBugReport').dispatchEvent({ type: 'click' }); await f.drain();
    assert.strictEqual(f.document.getElementById('toast').textContent, 'バグの報告を送れませんでした。');
    assert.strictEqual(f.document.getElementById('setBugReport').disabled, false);
    assert.deepStrictEqual(f.errors.map(fmt), []);
  }
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
