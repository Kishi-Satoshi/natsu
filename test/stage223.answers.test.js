/*
 * stage223.answers.test.js — 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」AN-R1〜）
 * 持ち主の答え（2026-12-15）AQ2213-15・AQ2213-17・AQ2213-18・受付の番号の行と、別の点検の直し（取りまとめ役の決め）を落ちるテストから作る。
 * - AN-1: ［バグを報告する］の知らせ（送れた・送れない理由と次の手・一部だけ・30 秒の内・答えが無い）。ファイルは書かない（AQ2213-17）。「中継」は言わない
 * - AN-2: 最後に送った報告の行（受付の番号と時刻。データのフォルダの小さな JSON・起動し直しても出る）
 * - AN-3: 報告の中の状態の行の頭（「ローカル AI のエンジン」「ローカル AI の計算」「（ローカル AI: …）」・「作った時刻」: AQ2213-15・L7）
 * - AN-4: 設定の［録音］の説明（「最初は約8秒」: AQ2213-18）・ボタンの説明・知らせ backupStale
 * - AN-5: 画面の最後に送った報告の行（設定の左下。版の字の上）
 * - AN-6: 中継の字（Slack の失敗の字・issue の本文の「送信の ID」: L7）
 * 見本の字は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;

// ---------------------------------------------------------------- AN-1 知らせ
const NEXT = {
  login: 'ログインしてからもう一度押してください', offline: 'つながってからもう一度押してください', net: 'つながってからもう一度押してください',
  timeout: 'つながってからもう一度押してください', busy: '少し待ってからもう一度押してください', 'daily-cap': '今日はもう送れません。明日また押してください',
  denied: '管理者に知らせてください', 'gh-auth': '少し待ってからもう一度押してください', server: '少し待ってからもう一度押してください',
};
const WHY = {
  login: 'ログインしていません', offline: 'インターネットにつながっていません', net: 'NaTsu のサーバーにつながりません', timeout: 'NaTsu のサーバーにつながりません',
  busy: '前の報告をまだ送っています', 'daily-cap': '今日の報告の回数の上限です', denied: 'このメールアドレスでは使えません',
  'gh-auth': 'NaTsu のサーバーが受け付けませんでした', server: 'NaTsu のサーバーが受け付けませんでした',
};
test('AN-1: 送れた知らせは受付の番号と、チャンネルで聞かれたら伝えること・議事録の題名と中身は送っていないこと（110 字まで。「伏せました」とは言わない）', T, () => {
  const t = L.reportToast('sent', { issue: 123 });
  assert.strictEqual(t, 'バグの報告を送りました。受付 #123（Teams の NaTsu のチャンネルで聞かれたら、この番号を伝えてください）。議事録の題名と中身は送っていません。');
  assert.ok(L.reportToast('sent', { issue: 1000000000 }).length <= 110);
  assert.ok(!t.includes('伏せ'), '「伏せました」と言いきっている');
  assert.strictEqual(L.reportToast('sent', { issue: 0 }).includes('受付 #?'), true, '形の違う番号を出した');
});

test('AN-1: 送れない知らせは「バグの報告を送れませんでした（理由）。次の手。」。ファイルは言わない・「中継」は言わない', T, () => {
  for (const [code, why] of Object.entries(WHY)) {
    assert.strictEqual(L.reportToast('fail', { why: code }), `バグの報告を送れませんでした（${why}）。${NEXT[code]}。`, code);
  }
  assert.strictEqual(L.reportToast('fail', { why: 'C:\\x' }), 'バグの報告を送れませんでした（NaTsu のサーバーが受け付けませんでした）。少し待ってからもう一度押してください。');
  assert.strictEqual(L.reportToast('fail', {}), 'バグの報告を送れませんでした（NaTsu のサーバーが受け付けませんでした）。少し待ってからもう一度押してください。');
  for (const k of ['sent', 'partial', 'fail', 'again', 'x']) {
    const t = L.reportToast(k, { issue: 7, k: 1, n: 2, why: 'net', resume: true });
    assert.ok(!/中継|ファイル|ダウンロード|natsu-diag/.test(t), `${k}: ${t}`);
  }
  for (const v of Object.values(L.REPORT_WHY)) assert.ok(!v.includes('中継'), v);
  assert.strictEqual(L.reportToast('again', { issue: 123 }), 'さっき送りました（受付 #123）。');
  assert.strictEqual(L.reportToast('x', {}), 'バグの報告を送れませんでした。');
});

test('AN-1: 一部だけ送れた知らせは k/n と受付の番号。続きから送れるときは「10 分の内にもう一度押すと続きから送ります」、送れないときは理由の次の手', T, () => {
  assert.strictEqual(L.reportToast('partial', { issue: 123, k: 2, n: 3, why: 'timeout', resume: true }),
    'バグの報告の一部（2/3）だけ送れました（受付 #123）。10 分の内にもう一度押すと続きから送ります。');
  assert.strictEqual(L.reportToast('partial', { issue: 123, k: 1, n: 3, why: 'gh-down', resume: false }),
    'バグの報告の一部（1/3）だけ送れました（受付 #123）。少し待ってからもう一度押してください。');
  assert.strictEqual(L.reportToast('partial', { issue: 123, k: 1, n: 3, why: 'login' }),
    'バグの報告の一部（1/3）だけ送れました（受付 #123）。ログインしてからもう一度押してください。');
  assert.strictEqual(L.reportToast('partial', { issue: 'x', k: 9, n: 0, resume: true }), 'バグの報告の一部（?/?）だけ送れました（受付 #?）。10 分の内にもう一度押すと続きから送ります。');
});

test('AN-1（AQ2213-17）: main はファイルを書かない（ダウンロードのフォルダ・診断のファイルの名前・フォルダを開く を使わない）。ファイルだけの部品は外した', T, () => {
  const main = read('src/main.js');
  for (const s of ['async function diagExportRun(', 'diagExportRun()', "getPath('downloads')", 'shell.showItemInFolder(', 'lib.diagFileName(', 'lib.DIAG_NAME_RE', "engineLog('診断を書き出", 'engineLog(`診断を書き出']) {
    assert.ok(!main.includes(s), `main.js に ${s} が残っている`);
  }
  for (const k of ['diagFileName', 'DIAG_NAME_RE']) assert.strictEqual(L[k], undefined, `mainlib に ${k} が残っている`);
  assert.strictEqual(typeof L.diagExportParts, 'function', '報告の部品（diagExportParts）を外した');
});

// ---------------------------------------------------------------- AN-2 最後に送った報告
test('AN-2: reportLastOf は { schema: 1, issue, at } の形だけ受ける。reportLastText は「最後に送った報告: 受付 #123（12/15 10:31）」（時差で読む）', T, () => {
  const at = Date.parse('2026-12-15T01:31:40.000Z');
  assert.deepStrictEqual(L.reportLastOf({ schema: 1, issue: 123, at }), { issue: 123, at });
  for (const bad of [null, [], 'x', { schema: 2, issue: 1, at }, { schema: 1, issue: 0, at }, { schema: 1, issue: 1.5, at }, { schema: 1, issue: 1000000001, at },
    { schema: 1, issue: 1, at: 'x' }, { schema: 1, issue: 1, at: -1 }, { schema: 1, issue: '1', at }]) {
    assert.strictEqual(L.reportLastOf(bad), null, JSON.stringify(bad));
  }
  assert.strictEqual(L.reportLastText({ issue: 123, at }, 540), '最後に送った報告: 受付 #123（12/15 10:31）');
  assert.strictEqual(L.reportLastText({ issue: 7, at }, 0), '最後に送った報告: 受付 #7（12/15 01:31）');
  assert.strictEqual(L.reportLastText({ issue: 7, at: Date.parse('2026-12-31T20:05:00Z') }, 540), '最後に送った報告: 受付 #7（1/1 05:05）');
  assert.strictEqual(L.reportLastText(null, 540), '');
  assert.strictEqual(L.reportLastText({ issue: 0, at }, 540), '');
  assert.strictEqual(L.reportLastText({ issue: 7, at }, 'x'), '最後に送った報告: 受付 #7（12/15 01:31）', '時差が読めないときは UTC');
});

// ---------------------------------------------------------------- AN-3 状態の行の頭（AQ2213-15・L7）
test('AN-3（AQ2213-15）: 状態の行の頭は「ローカル AI のエンジン」「ローカル AI の計算」、最後の会議の括弧は「（ローカル AI: …）」。時刻の行は「作った時刻」', T, () => {
  const v = { version: '0.22.3', now: Date.parse('2026-12-10T01:23:00Z'), tzMin: 540, localEngine: { kind: 'bundled', threads: 4, segmentSec: 30, vad: true, qos: 'ok', cpu: 'X' },
    localCalc: { kind: 'cpu', why: 'none' }, lastMeeting: { route: { cloud: 0, local: 2 }, kept: 0, local: { n: 2, speeds: [1, 1.2], late: 0, fail: 0, slow: false } } };
  const lines = L.statusCopyText(v).split('\n');
  assert.strictEqual(lines[2], '作った時刻: 2026-12-10 10:23（+09:00）');
  assert.ok(lines[7].startsWith('ローカル AI のエンジン: 取り込んだ組（'), lines[7]);
  assert.strictEqual(lines[8], 'ローカル AI の計算: CPU（理由 none）');
  assert.ok(lines[9].startsWith('最後の会議: クラウド 0・オフライン 2・残した 0（ローカル AI: 速さ 中央 '), lines[9]);
  const all = L.statusCopyText(v);
  for (const s of ['PC の文字起こし', '（PC の中: ', 'コピーした時刻']) assert.ok(!all.includes(s), s);
});

// ---------------------------------------------------------------- AN-4 設定の説明・ボタンの説明・backupStale
test('AN-4（AQ2213-18）: 設定の［録音］の説明は「（既定30秒。最初は約8秒）」（40 字まで）。ボタンの説明は「伏せたもの」「NaTsu の担当」「議事録の題名と中身は送りません」', T, () => {
  const app = read('src/renderer/app.html');
  const d = '短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初は約8秒）。';
  assert.ok(app.includes(`<div class="desc">${d}</div>`), '設定の［録音］の説明');
  assert.ok(d.length <= 40, `${d.length} 字`);
  assert.ok(!app.includes('最初の1回は20秒'), '前の「最初の1回は20秒」が残っている');
  assert.ok(app.includes('title="押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せたもの）とメールアドレスを NaTsu の担当に送ります。議事録の題名と中身は送りません"'), 'ボタンの説明');
  const main = read('src/main.js');
  const m = /backupStale: \(at\) => `([^`]+)`/.exec(main);
  assert.strictEqual(m && m[1], '議事録の控えを 3 日より長く取れていません（最後に取れた控え: ${at}）。［設定］の左の列の下の［バグを報告する］を押し、出た受付の番号と「控えが取れていない」ことを Teams の NaTsu のチャンネルに書いてください。');
});

// ---------------------------------------------------------------- AN-5 画面の最後に送った報告の行
const LIST = () => [];
test('AN-5: 設定の左下は［バグを報告する］→ 最後に送った報告の行 → 版の字。行は appVersion の reportLast（無ければ隠す）と、押した答えの reportLast で出る', T, async () => {
  const l = await load(APP, { returns: { pagesSearch: LIST, appVersion: () => ({ version: '0.22.3', reportLast: '最後に送った報告: 受付 #12（12/14 09:00）' }),
    bugReport: () => ({ ok: true, kind: 'sent', text: L.reportToast('sent', { issue: 13 }), reportLast: '最後に送った報告: 受付 #13（12/15 10:31）' }) } });
  await l.drain();
  const $ = (id) => l.document.getElementById(id);
  const kids = l.document.querySelector('.setfoot').children;
  assert.deepStrictEqual([kids.indexOf($('setBugReport')), kids.indexOf($('setReportLast')), kids.indexOf($('setVer')), kids.length], [0, 1, 2, 3]);
  assert.strictEqual($('setReportLast').textContent, '最後に送った報告: 受付 #12（12/14 09:00）');
  assert.strictEqual($('setReportLast').hidden, false);
  $('setBugReport').dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual($('setReportLast').textContent, '最後に送った報告: 受付 #13（12/15 10:31）');
  assert.strictEqual($('toast').textContent, L.reportToast('sent', { issue: 13 }));
  assert.deepStrictEqual(l.errors.map(fmt), []);
  // 無い・空・形が違う → 隠す（押した答えに reportLast が無ければ前の行のまま）
  const e = await load(APP, { returns: { pagesSearch: LIST, appVersion: () => ({ version: '0.22.3' }), bugReport: () => ({ ok: false, kind: 'fail', text: 'x' }) } });
  await e.drain();
  assert.strictEqual(e.document.getElementById('setReportLast').hidden, true);
  assert.strictEqual(e.document.getElementById('setReportLast').textContent, '');
  e.document.getElementById('setBugReport').dispatchEvent({ type: 'click' }); await e.drain();
  assert.strictEqual(e.document.getElementById('setReportLast').hidden, true);
  const w = await load(APP, { returns: { pagesSearch: LIST, appVersion: () => ({ version: '0.22.3', reportLast: '<b>x</b>' }) } });
  await w.drain();
  assert.strictEqual(w.document.getElementById('setReportLast').hidden, true, '形の違う行を出した');
  assert.deepStrictEqual([...e.errors, ...w.errors].map(fmt), []);
});

test('AN-5: main の app:version の答えに reportLast（最後に送った報告の行）。preload の口は増やさない（bugReport・appVersion のまま）', T, () => {
  const main = read('src/main.js');
  // 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.md）で意図して変えた: 答えに注意書きの全文（notice）を足した
  assert.ok(main.includes("ipcMain.handle('app:version', () => ({ version: app.getVersion(), repo: updater.REPO, build: BUILD_MARK, win: process.platform === 'win32', reportLast: reportLastNow(), notice: APP_NOTICE }));"));
  const pre = read('src/preload.js');
  assert.ok(pre.includes("bugReport: () => ipcRenderer.invoke('app:bug-report'),") && pre.includes("appVersion: () => ipcRenderer.invoke('app:version'),"));
  assert.ok(!/reportLast/.test(pre), 'preload に口を足した');
});

// ---------------------------------------------------------------- AN-6 中継の字（L7）
test('AN-6（L7）: 中継の Slack の失敗の字は「本人には、もう一度押すよう知らせました。」・issue の本文は「送信の ID」', T, async () => {
  const R = await import(require('node:url').pathToFileURL(path.join(ROOT, 'relay', 'report.mjs')).href);   // Windows では絶対の道を file:// にしないと読めない（CI run 49466601461）
  const a = { code: 'gh-auth', email: 'x', stamp: '12/15 10:31', ver: '0.22.3' };
  assert.ok(R.slackFailText(a).endsWith('本人には、もう一度押すよう知らせました。'), R.slackFailText(a));
  assert.ok(R.slackFailText({ ...a, k: 2, n: 3, link: 'https://example.invalid/1', issue: 1 }).endsWith('本人には、もう一度押すよう知らせました。'));
  const body = R.issueBody({ email: 'x', stamp: { body: 'b' }, b: { ver: '0.22.3', build: '', reason: 'none', lines: 1, other: 0, id: 'a'.repeat(32), n: 1, part: 'p' } });
  assert.ok(body.includes(`- 送信の ID: ${'a'.repeat(12)}（先頭 12 字）`) && !body.includes('報告の番号'), body);
  for (const t of [R.slackFailText(a), R.slackFailText({ ...a, k: 2, n: 3, link: 'l', issue: 1 })]) assert.ok(!t.includes('ファイル'), t);
});

// ---------------------------------------------------------------- AN-7 設計書
test('AN-7: 設計書の D235 に持ち主の答え（2026-12-15）の字そのまま。0.22.3 の節にあり、欄は4つ', T, () => {
  const d = read('docs/plans/natsu-design.md');
  const lines = d.split('\n');
  const row = lines.find((l) => l.startsWith('| D235 |'));
  assert.ok(row, 'D235 が無い');
  assert.strictEqual(row.split('|').length, 5);
  const H = '## 利用者が決めたこと（［バグを報告する］と最初の数秒。直しの版 0.22.3 に足した2つ。2026-12-14）';
  const sec = d.slice(d.indexOf(H), d.indexOf('\n## 作り方（Superpowers の進め方。すべての回で必ず使う）'));
  assert.ok(sec.includes(row), 'D235 が 0.22.3 に足した2つの節に無い');
  for (const w of ['「バグを報告するが機能しなかったら諦めます」', '「ファイルは書かず、「送れませんでした（理由）。つながってからもう一度」だけ知らせる（おすすめ）」',
    '「送った後、ボタンの横に「最後に送った報告: 受付 #123（時刻）」を出す（おすすめ）」', 'AQ2213-15「「ローカル AI の…」にそろえる（おすすめ）」', 'AQ2213-18「「最初は約 8 秒」に直す（おすすめ）」']) assert.ok(row.includes(w), w);
});
