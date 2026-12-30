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
// 0.22.3 Task AN（L6）で意図して変えた: 「伏せたもの」「NaTsu の担当」「議事録の題名と中身は送りません」にそろえた
const TITLE = '押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せたもの）とメールアドレスを NaTsu の担当に送ります。議事録の題名と中身は送りません';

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
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R1〜AN-R3。持ち主の答え AQ2213-17「ファイルは書かず、「送れませんでした（理由）。つながってからもう一度」だけ知らせる（おすすめ）」・
// 受付の番号の行「送った後、ボタンの横に「最後に送った報告: 受付 #123（時刻）」を出す（おすすめ）」）で意図して変えた: 送れないときにファイルを書かない（どの場面も診断のファイルが無い）。
// 知らせは lib.reportToast の 'fail'（理由と次の手）・'partial'（続きから送れるか）。送れた・一部だけのときは最後の報告（data/report-last.json）を覚え、答えと app:version に reportLast
const failToast = (why) => L.reportToast('fail', { why });
const reportLines = (r) => r.log.filter((l) => /^(バグの報告|診断を書き出)/.test(l));
const lastLine = (issue, at) => L.reportLastText({ issue, at }, -new Date(at).getTimezoneOffset());

// ---------------------------------------------------------------- RM-1・RM-5（main）・RM-7・RM-12
test('RM-1・RM-7・RM-12: 本体の窓からだけ。押すと /v1/report に1回・続けて /v1/report/part に順に（間は 1 秒）。送っている途中の二度目は送らない・30 秒の内は「さっき送りました」・後の報告の 1 つ目に前の「バグの報告を送った」の行。送れたら最後の報告を覚える', SCENE, async () => {
  const r = await scene('br-send');
  assert.deepStrictEqual(r.other, { ok: false });
  assert.strictEqual(r.ghAfterOther, 0, '本体の窓でない所から送った');
  assert.strictEqual(r.a.kind, 'sent');
  assert.strictEqual(r.a.text, L.reportToast('sent', { issue: 1 }));
  assert.ok(/^最後に送った報告: 受付 #1（\d{4}\/\d{1,2}\/\d{1,2} \d\d:\d\d）$/.test(r.a.reportLast), r.a.reportLast);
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
  assert.ok(r.c.text.includes('受付 #2（'));
  const ids = posts(r).filter((g) => /\/issues$/.test(g.path)).map((g) => g.id);
  assert.ok(ids.length === 2 && ids[0] !== ids[1] && ids.every((x) => /^[0-9a-f]{12}$/.test(x)), JSON.stringify(ids));
  // 送ったのは診断の字（並びを変えて LF）。メールは中継が足す（issue の本文の頭）・アプリの記録には無い
  assert.ok(r.parts1[0].startsWith('== 数（記録の行 ') && r.parts1[0].includes('\n== 状態 ==\n') && !r.parts1.join('').includes('\r'));
  assert.ok(r.issues[0].body.includes('`' + r.seededMail + '`'));
  assert.ok(!r.log.some((l) => l.startsWith('バグの報告') && l.includes(r.seededMail)));
  // RM-7: 記録の行（R7）は受付の番号と数だけ。次の報告の 1 つ目に入る
  assert.deepStrictEqual(reportLines(r).map((l) => l.replace(/記録の行 \d+/, '記録の行 N')),
    [`バグの報告を送った（受付 #1・分けた数 ${n}・記録の行 N）`, `バグの報告を送った（受付 #2・分けた数 ${r.parts2.length}・記録の行 N）`]);
  assert.ok(r.parts2[0].includes(reportLines(r)[0]), '前の報告の行が次の報告に無い');
  assert.deepStrictEqual(r.files, [], 'ファイルを書いた');
  // RM-12: 最後の報告は 2 つ目（受付 #2）。データのフォルダの小さな JSON と app:version の答え
  assert.deepStrictEqual(Object.keys(r.last).sort(), ['at', 'issue', 'schema']);
  assert.deepStrictEqual([r.last.schema, r.last.issue], [1, 2]);
  assert.strictEqual(r.reportLast, lastLine(2, r.last.at));
  assert.strictEqual(r.c.reportLast, r.reportLast);
});

// ---------------------------------------------------------------- RM-2・RM-3
test('RM-2: ログインしていない → 中継へ送らず、ファイルも書かず「ログインしていません」と次の手。最後の報告は覚えない', SCENE, async () => {
  const r = await scene('br-login');
  assert.deepStrictEqual(r.calls, []);
  assert.strictEqual(r.gh.length, 0);
  assert.deepStrictEqual(r.files, []);
  assert.deepStrictEqual(r.a, { ok: false, kind: 'fail', text: failToast('login') });
  assert.strictEqual(r.a.text, 'バグの報告を送れませんでした（ログインしていません）。ログインしてからもう一度押してください。');
  assert.deepStrictEqual(reportLines(r), ['バグの報告を送れなかった（login）']);
  assert.deepStrictEqual([r.last, r.reportLast], [null, '']);
});

test('RM-3: つながっていない → 中継へ送らずに「インターネットにつながっていません」と「つながってからもう一度」', SCENE, async () => {
  const r = await scene('br-offline');
  assert.deepStrictEqual(r.calls, []);
  assert.deepStrictEqual(r.files, []);
  assert.deepStrictEqual(r.a, { ok: false, kind: 'fail', text: failToast('offline') });
  assert.strictEqual(reportLines(r)[0], 'バグの報告を送れなかった（offline）');
});

// ---------------------------------------------------------------- RM-4
test('RM-4: GitHub の 401・500・非公開でない・Access の 401・HTML の 401・403・ほかへの転送・切れた・止めたメール → どれもファイルを書かず、決めた理由と次の手', SCENE, async () => {
  const r = await scene('br-fail');
  const want = {
    'gh-401': 'gh-auth', 'gh-500': 'gh-down', 'repo-public': 'repo-public', access401: 'login', html401: 'server', access403: 'server', 'redirect-other': 'server', drop: 'net', denied: 'denied',
  };
  assert.deepStrictEqual(r.answers.map((x) => x.label), Object.keys(want));
  const codes = r.log.filter((l) => l.startsWith('バグの報告を送れなかった（')).map((l) => /（(.+)）$/.exec(l)[1]);
  assert.deepStrictEqual(codes, Object.values(want));
  r.answers.forEach((x) => assert.deepStrictEqual(x.r, { ok: false, kind: 'fail', text: failToast(want[x.label]) }, x.label));
  assert.ok(r.answers.find((x) => x.label === 'drop').r.text.endsWith('（NaTsu のサーバーにつながりません）。つながってからもう一度押してください。'));
  assert.ok(r.answers.find((x) => x.label === 'gh-500').r.text.endsWith('（NaTsu のサーバーが受け付けませんでした）。少し待ってからもう一度押してください。'));
  assert.ok(r.answers.find((x) => x.label === 'denied').r.text.endsWith('（このメールアドレスでは使えません）。管理者に知らせてください。'));
  assert.deepStrictEqual(r.files, []);
  assert.strictEqual(r.issues.length, 0, 'issue を作った');
  assert.strictEqual(r.last, null);
});

test('RM-4: 1 日の回数の上限（429 daily-cap）→ 「今日の報告の回数の上限です」と「今日はもう送れません。明日また押してください」', SCENE, async () => {
  const r = await scene('br-cap', ['--report-env={"DAILY_USER_REPORT":"1"}']);
  assert.strictEqual(r.a.kind, 'sent');
  assert.deepStrictEqual(r.b, { ok: false, kind: 'fail', text: 'バグの報告を送れませんでした（今日の報告の回数の上限です）。今日はもう送れません。明日また押してください。' });
  assert.strictEqual(reportLines(r).filter((l) => l.startsWith('バグの報告を送れなかった'))[0], 'バグの報告を送れなかった（daily-cap）');
  assert.strictEqual(r.issues.length, 1);
  assert.strictEqual(r.last.issue, 1, '上限の後に最後の報告を消した');
});

// ---------------------------------------------------------------- RM-4・RM-10（時間切れと 10 分の続き）
test('RM-4・RM-10: 1 つ目の時間切れ →「NaTsu のサーバーにつながりません」と「つながってからもう一度」。10 分の内の押し直しは同じ番号で 1 つ目から送り issue は1つ。10 分を過ぎたら新しい番号', SCENE, async () => {
  const r = await scene('br-timeout');
  assert.deepStrictEqual(r.a, { ok: false, kind: 'fail', text: failToast('timeout') });
  assert.strictEqual(r.b.kind, 'sent', JSON.stringify(r.b));
  assert.deepStrictEqual(r.c, { ok: false, kind: 'fail', text: failToast('timeout') });
  assert.strictEqual(r.d.kind, 'sent', JSON.stringify(r.d));
  const creates = posts(r).filter((g) => /\/issues$/.test(g.path)).map((g) => g.id);
  assert.strictEqual(creates.length, 4, JSON.stringify(creates));
  assert.strictEqual(creates[0], creates[1], '10 分の内の押し直しで番号が変わった');
  assert.notStrictEqual(creates[2], creates[1]);
  assert.notStrictEqual(creates[3], creates[2], '10 分を過ぎた押し直しで同じ番号');
  assert.strictEqual(r.issues.length, 2);
  assert.deepStrictEqual(r.log.filter((l) => l.startsWith('バグの報告を送れなかった')), ['バグの報告を送れなかった（timeout）', 'バグの報告を送れなかった（timeout）']);
  assert.deepStrictEqual(r.files, [], '時間切れでファイルを書いた');
});

// ---------------------------------------------------------------- RM-6・RM-10（一部だけ）
test('RM-6・RM-10: 2 つ目の時間切れ → 一部だけ（k/n と受付の番号と「10 分の内にもう一度押すと続きから送ります」。最後の報告を覚える）。10 分の内の押し直しは同じ番号で 2 つ目から', SCENE, async () => {
  const r = await scene('br-partial');
  assert.strictEqual(r.a.kind, 'partial');
  const n = Number(/一部（1\/(\d)）/.exec(r.a.text)[1]);
  assert.strictEqual(r.a.text, `バグの報告の一部（1/${n}）だけ送れました（受付 #1）。10 分の内にもう一度押すと続きから送ります。`);
  assert.strictEqual(r.a.text, L.reportToast('partial', { issue: 1, k: 1, n, why: 'timeout', resume: true }));
  assert.deepStrictEqual([r.lastAfterA.schema, r.lastAfterA.issue], [1, 1], '一部だけのときに最後の報告を覚えない');
  assert.strictEqual(r.a.reportLast, lastLine(1, r.lastAfterA.at));
  assert.strictEqual(r.b.kind, 'sent', JSON.stringify(r.b));
  assert.strictEqual(r.issues.length, 1);
  assert.deepStrictEqual(r.comments.map((x) => x.head), Array.from({ length: n - 1 }, (_, i) => `（続き ${i + 2}/${n}）`));
  assert.strictEqual(posts(r).filter((g) => /\/issues$/.test(g.path)).length, 1);
  assert.deepStrictEqual(reportLines(r), [`バグの報告の一部だけ送った（受付 #1・1/${n}）`, `バグの報告を送った（受付 #1・分けた数 ${n}・記録の行 ${/記録の行 (\d+)/.exec(reportLines(r)[1])[1]}）`]);
  assert.deepStrictEqual(r.files, []);
});

test('RM-6: 2 つ目が 500（続きから送れない）→ 一部だけと「少し待ってからもう一度押してください」。ファイルは書かない', SCENE, async () => {
  const r = await scene('br-partial-500');
  assert.strictEqual(r.a.kind, 'partial');
  const n = Number(/一部（1\/(\d)）/.exec(r.a.text)[1]);
  assert.strictEqual(r.a.text, `バグの報告の一部（1/${n}）だけ送れました（受付 #1）。少し待ってからもう一度押してください。`);
  assert.deepStrictEqual(r.files, []);
  assert.strictEqual(r.last.issue, 1);
});

test('RM-12: 前に覚えた最後の報告は起動し直した後の app:version に出る。壊れた・形の違う覚えは出さない（投げない）', SCENE, async () => {
  const a = await scene('br-last-seed');
  assert.strictEqual(a.v.reportLast, L.reportLastText({ issue: 41, at: Date.parse('2026-12-14T00:05:00Z') }, a.tz));
  for (const sc of ['br-last-broken', 'br-last-shape']) {
    const r = await scene(sc);
    assert.strictEqual(r.v.reportLast, '', sc);
    assert.strictEqual(r.v.version, a.v.version, sc);
  }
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

test('RM-9: アプリの知らせ backupStale は［バグを報告する］を押し、受付の番号と「控えが取れていない」ことを Teams の NaTsu のチャンネルに書くよう言う（［状態をコピー］は言わない）', T, () => {
  const m = /backupStale: \(at\) => `([^`]+)`/.exec(MAIN);
  assert.ok(m, 'backupStale の字が無い');
  // 0.22.3 Task AN（点検の直し: AN-R8）で意図して変えた: 押した後に受付の番号と「控えが取れていない」ことをチャンネルに書く
  assert.strictEqual(m[1], '議事録の控えを 3 日より長く取れていません（最後に取れた控え: ${at}）。［設定］の左の列の下の［バグを報告する］を押し、出た受付の番号と「控えが取れていない」ことを Teams の NaTsu のチャンネルに書いてください。');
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
  // 0.22.3 Task AN（AN-R3）で意図して変えた: ボタンと版の字の間に最後に送った報告の行（無ければ隠す）
  assert.deepStrictEqual([kids.indexOf(btn), kids.indexOf($('setReportLast')), kids.indexOf($('setVer')), kids.length], [0, 1, 2, 3]);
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
  release({ ok: true, kind: 'sent', text: L.reportToast('sent', { issue: 123 }) }); await l.drain();
  assert.strictEqual(l.document.getElementById('toast').textContent, L.reportToast('sent', { issue: 123 }));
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
