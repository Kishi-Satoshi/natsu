/*
 * stage220.hb.test.js — 0.22.0 HB-1: ［ヘルプ］をサイドバーへ・設定の左下に［状態をコピー］（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 7、
 * 形は docs/plans/2026-12-09-1.0.0.md の「［状態をコピー］の形」・AQV1-11「記録は入れない」）
 * - 字を作るのは src/mainlib.js の statusCopyText（値を受けて字を返すだけ。値が無い・形が違えば「分からない」。投げない）。
 * - main は覚えている値だけで字を作る（コピーのときにネットワーク・更新の確かめ・sttRoute を呼ばない）。本体の窓からだけ受ける。
 * - コピーしない: メールアドレス・ログインの cookie・フォルダの場所（パス）・誤りの文・会議の題名と本文・engine.log の行。
 * 題名は作った物。実在の人名・社名は使わない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../src/mainlib');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);

// 2026-12-10T01:23:00Z を日本時間（+09:00 = 540 分）で
const NOW = new Date('2026-12-10T01:23:00.000Z');
const FULL = () => ({
  version: '0.22.0', build: '1234abc', os: '10.0.26100', now: NOW, tzMin: 540,
  login: { state: 'in', until: Date.parse('2026-12-16T03:00:00.000Z') / 1000 },
  route: 'cloud', band: '', cap: 'none',
  ai: { state: 'ready' }, summaryAi: 'claude',
  db: { state: 'ready', version: 2, lastSnapshotAt: '2026-12-09T23:30:00.000Z' },
  update: { kind: 'latest', at: Date.parse('2026-12-10T01:05:00.000Z') },
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R10・持ち主の答え「足す（おすすめ）」）で意図して変えた: ローカル AI の行の次に「要約に使う AI」の行を足した（9 → 10 行。保存と更新の行は1つ後ろ）
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R7。持ち主の答え AQ2213-15「「ローカル AI の…」にそろえる（おすすめ）」と点検 L7）で意図して変えた: 5行の頭を「ローカル AI のエンジン」「ローカル AI の計算」・括弧を「（ローカル AI: …）」、時刻の行を「作った時刻」に
test('HB-1: statusCopyText は決まった形の字（版と build・Windows・時刻（時差つき）・ログイン・経路・今日の上限・ローカル AI・要約に使う AI・保存・更新）', () => {
  assert.strictEqual(lib.statusCopyText(FULL()), [
    'NaTsu 0.22.0（build 1234abc）',
    'Windows 10.0.26100',
    '作った時刻: 2026-12-10 10:23（+09:00）',
    'ログイン: している（期限 12/16）',
    '文字起こしの経路: クラウド',
    '今日の上限: 届いていない',
    'ローカル AI: 準備済み',
    // 0.22.3 Task D4（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 9・「意図して変えるテスト」）で意図して変えた: ローカル AI の次に5行（10 → 15 行。値を渡さなければ「分からない」。値ごとの字は test/stage223.diag.lib.test.js の DG-5）
    'ローカル AI のエンジン: 分からない（スレッド 分からない・区切り 分からない・VAD 分からない・省エネの絞り 分からない）・CPU 分からない',
    'ローカル AI の計算: 分からない',
    '最後の会議: 分からない',
    '最後のエンジンの誤り: 分からない',
    '電源: 分からない（CPU の速さの上限 分からない・メモリの空き 分からない・画面のドライバのリセット この起動で 分からない 回）',
    '要約に使う AI: Claude Code',
    '保存: 正常（DB の版 2・最後のバックアップ 12/10）',
    '更新: 最新（12/10 10:05 に確かめた）',
  ].join('\n'));
});

test('HB-1: ログインは4つ（している・していない・期限切れ・読めない）、保存は5つの状態をそれぞれの字にする', () => {
  const login = (state) => lib.statusCopyText({ ...FULL(), login: { state, until: null } }).split('\n')[3];
  assert.deepStrictEqual(['in', 'out', 'expired', 'unreadable', 'weird'].map(login),
    ['ログイン: している', 'ログイン: していない', 'ログイン: 期限切れ', 'ログイン: 読めない', 'ログイン: 分からない']);
  const dbl = (state) => lib.statusCopyText({ ...FULL(), db: { state, version: 2, lastSnapshotAt: '2026-12-09T23:30:00.000Z' } }).split('\n')[13];   // 0.22.0 Task G（TG-R10）で意図して変えた: 保存の行は 8 番目。0.22.3 Task D4 で意図して変えた: 5行足して 13 番目
  assert.deepStrictEqual(['starting', 'migrating', 'ready', 'read-only', 'down'].map(dbl), [
    '保存: 起動中（DB の版 2・最後のバックアップ 12/10）', '保存: 移し替え中（DB の版 2・最後のバックアップ 12/10）', '保存: 正常（DB の版 2・最後のバックアップ 12/10）',
    '保存: 読み取り専用（新しい版）（DB の版 2・最後のバックアップ 12/10）', '保存: 使えない（DB の版 2・最後のバックアップ 12/10）']);
});

test('HB-1: 経路・帯・上限・ローカル AI・更新のそれぞれの字', () => {
  const line = (o, i) => lib.statusCopyText({ ...FULL(), ...o }).split('\n')[i];   // 更新の行は 0.22.3 Task D4 で意図して変えた: 9 → 14 番目（ローカル AI の次に5行）
  assert.strictEqual(line({ route: 'local' }, 4), '文字起こしの経路: この PC');
  assert.strictEqual(line({ route: 'keep', band: 'no-login' }, 4), '文字起こしの経路: 音声を残す（帯: no-login）');
  assert.strictEqual(line({ cap: 'user' }, 5), '今日の上限: その人の上限に届いた');
  assert.strictEqual(line({ cap: 'all' }, 5), '今日の上限: 全体の上限に届いた');
  assert.strictEqual(line({ ai: { state: 'running', pct: 40 } }, 6), 'ローカル AI: 取り込み中（40%）');
  assert.strictEqual(line({ ai: { state: 'error', code: 'proxy-auth' } }, 6), 'ローカル AI: 止まった（proxy-auth）');
  assert.strictEqual(line({ ai: { state: 'declined' } }, 6), 'ローカル AI: 取り込まない');
  assert.strictEqual(line({ ai: { state: 'manual' } }, 6), 'ローカル AI: 手で設定');
  assert.strictEqual(line({ ai: { state: 'waiting' } }, 6), 'ローカル AI: 待っている');
  assert.strictEqual(line({ update: { kind: 'newer', version: '0.22.1', at: null } }, 14), '更新: 新しい版あり（0.22.1）');
  assert.strictEqual(line({ update: { kind: 'reinstall', version: '0.23.0', at: null } }, 14), '更新: 入れ直しが要る（0.23.0）');
  assert.strictEqual(line({ update: { kind: 'failed', at: null } }, 14), '更新: 確かめられない');
  assert.strictEqual(line({ update: { kind: 'never' } }, 14), '更新: まだ確かめていない');
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R10。持ち主の答え「足す（おすすめ）」）: 要約に使う AI（Codex の試しの声を受けるため）
test('TG-R10: 要約に使う AI の行は Claude Code・ChatGPT（Codex）・分からない の3つだけ。main は summaryAiOf() の値を渡す', () => {
  const line = (v) => lib.statusCopyText({ ...FULL(), summaryAi: v }).split('\n')[12];   // 0.22.3 Task D4 で意図して変えた: ローカル AI の次に5行足したので 12 番目
  assert.deepStrictEqual(['claude', 'codex', 'gpt', undefined, 'C:\\Users\\x'].map(line),
    ['要約に使う AI: Claude Code', '要約に使う AI: ChatGPT（Codex）', '要約に使う AI: 分からない', '要約に使う AI: 分からない', '要約に使う AI: 分からない']);
  const fn = MAIN.slice(MAIN.indexOf('async function statusCopyValues()'), MAIN.indexOf('\n}\n', MAIN.indexOf('async function statusCopyValues()')));
  assert.ok(/summaryAi: summaryAiOf\(\)/.test(fn), 'statusCopyValues が summaryAiOf() を渡さない');
});

const MAIL = ['person', 'example.invalid'].join('@');   // 見本のメールの形（字面に書かない: test/repo.test.js の公開の見張り）
test('HB-1・F336: 値の中にメール・cookie・パス・誤りの文・題名があっても字に出さない（形の決まった値だけを使う）', () => {
  const bad = {
    ...FULL(),
    version: 'C:\\Users\\someone\\x', build: MAIL, os: '10.0 C:\\Users\\someone',
    login: { state: 'in', until: null, email: MAIL, pack: 'CF_Authorization=secretcookie' },
    band: 'C:\\Users\\someone\\engine.log', ai: { state: 'error', code: 'ENOENT C:\\Users\\someone\\a', message: 'proxy.internal.invalid failed', report: 'C:\\Users\\someone' },
    title: titleAt('2026-12-09T01:00:00.000Z'), memo: '本文', update: { kind: 'newer', version: '../../evil' },
  };
  const t = lib.statusCopyText(bad);
  for (const s of ['@', 'C:\\', '\\Users\\', 'secretcookie', 'CF_Authorization', 'proxy.internal', bad.title, '本文', 'evil', 'ENOENT']) {
    assert.ok(!t.includes(s), `字に ${s} が出た:\n${t}`);
  }
  assert.ok(t.startsWith('NaTsu 分からない\n'), '形の違う版を「分からない」にしない');
});

test('HB-1・F337: 値が無い・形が違っても投げず、どの行も「分からない」', () => {
  for (const v of [undefined, null, {}, { now: 'x', tzMin: 'y', db: 3, update: [] }]) {
    const t = lib.statusCopyText(v);
    assert.strictEqual(t.split('\n').length, 15);   // 0.22.0 Task G（TG-R10）で意図して変えた: 要約に使う AI の行を足して 10 行。0.22.3 Task D4（決めたこと 9）で意図して変えた: 5行足して 15 行
    assert.ok(t.includes('分からない'));
  }
});

// 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・「意図して変えるテスト」）で意図して変えた: ［状態をコピー］の口（app:status-copy）は
// ［バグを報告する］（app:bug-report。本体の窓からだけ）に置き換えた。字は同じ statusCopyText(statusCopyValues()) で、報告と診断のファイルの「== 状態 ==」に入る
test('HB-1: main は本体の窓からだけ受け、覚えている値だけで字を作る（コピーのときに更新の確かめ・sttRoute・engine.log を使わない）。更新の確かめは1か所を通して結果を覚える', () => {
  assert.ok(!MAIN.includes("'app:status-copy'"), '［状態をコピー］の口が残っている');
  const at = MAIN.indexOf("ipcMain.handle('app:bug-report'");
  assert.ok(at > 0, 'app:bug-report が無い');
  const h = MAIN.slice(at, MAIN.indexOf('\n  });', at));
  assert.ok(/fromMainWin\(e\)/.test(h), '本体の窓からだけ受けない');
  const input = MAIN.slice(MAIN.indexOf('async function diagInputOf('), MAIN.indexOf('\n}\n', MAIN.indexOf('async function diagInputOf(')));
  assert.ok(input.includes('statusText: lib.statusCopyText(values),'), '字を statusCopyText で作らない');
  const fn = MAIN.slice(MAIN.indexOf('async function statusCopyValues()'), MAIN.indexOf('\n}\n', MAIN.indexOf('async function statusCopyValues()')));
  assert.ok(fn.length > 50, 'statusCopyValues が無い');
  for (const s of ['updater.check(', 'checkUpdateNow(', 'sttRoute(', 'engineLog(', 'online.isUp(', 'accountEmail', 'accessState.pack', 'settings,', '...settings', '...accessState']) {
    assert.ok(!fn.includes(s), `statusCopyValues が ${s} を使う`);
  }
  assert.strictEqual(MAIN.split('updater.check(').length - 1, 1, '更新の確かめが1か所（checkUpdateNow）を通らない');
  assert.ok(/async function checkUpdateNow\(\)[\s\S]{0,400}updateSeen = /.test(MAIN), '更新の確かめの結果を覚えない');
  assert.ok(/function noteDbStatus\(s\)/.test(MAIN) && (MAIN.match(/noteDbStatus\(s\)/g) || []).length >= 3, 'DB の版と最後のバックアップを覚えない');
});

const LIST = () => [{ id: 'm1', title: titleAt('2026-12-09T01:00:00.000Z'), date: '2026-12-09', durationSec: 600, hasSummary: true, createdAt: '2026-12-09T01:00:00.000Z', parentId: null, ord: 'i' }];
async function boot(o = {}) {
  const l = await load(APP, { returns: { pagesSearch: () => LIST(), bugReport: () => ({ ok: true, kind: 'sent', text: 'バグの報告を送りました（受付 #1）。' }), ...(o.returns || {}) }, ...(o.load || {}) });
  await l.drain();
  return l;
}

// 0.22.3 Task D5（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 12・「意図して変えるテスト」）で意図して変えた: 設定の左下は［状態をコピー］→［診断を書き出す］→ 版の字（K6）。
// 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・持ち主の答え「［バグを報告する］1 つだけにする」・「意図して変えるテスト」）で意図して変えた: 左下は［バグを報告する］→ 版の字
test('HB-1: サイドバーの下は［ゴミ箱］→［ヘルプ］→［設定］の並び。設定の中に［ヘルプ］は無い。設定の左下は［バグを報告する］→ 版の字', T, async () => {
  const l = await boot();
  const side = ['tabBtnTrash', 'tabBtnHelp', 'tabBtnSettings'].map((id) => $(l, id));
  assert.ok(side.every(Boolean), 'サイドバーの［ゴミ箱］［ヘルプ］［設定］がそろわない');
  const kids = side[0].parentNode.children;
  const ix = side.map((b) => kids.indexOf(b));
  assert.ok(ix[0] < ix[1] && ix[1] < ix[2] && ix[1] === ix[0] + 1 && ix[2] === ix[1] + 1, `並びが ゴミ箱 → ヘルプ → 設定 でない（${ix}）`);
  // 要素そのものを比べない（赤のときに報告が偽の DOM の要素をまるごと書き出し、メモリを使い切った: 公開の CI run 48699771200 の mutate-3。hb-settings）
  assert.ok($(l, 'setHelpLink') === null, '設定の中に［ヘルプ］が残っている');
  const foot = l.document.querySelector('.setfoot');
  const btn = $(l, 'setBugReport');
  assert.ok(btn && btn.parentNode === foot, '［バグを報告する］が設定の左下に無い');
  assert.ok(!btn.hidden && !btn.hasAttribute('hidden'), '［バグを報告する］が隠れている');
  assert.strictEqual(btn.textContent.trim(), 'バグを報告する');
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R3。持ち主の答え「…ボタンの横に「最後に送った報告: 受付 #123（時刻）」を出す（おすすめ）」）で意図して変えた: 間に最後に送った報告の行
  assert.ok(foot.children.indexOf(btn) === 0 && foot.children.indexOf($(l, 'setReportLast')) === 1 && foot.children.indexOf($(l, 'setVer')) === 2 && foot.children.length === 3, '［バグを報告する］→ 最後に送った報告の行 → 版の字の並びでない');
  assert.ok(!$(l, 'setStatusCopy') && !$(l, 'setDiagExport'), '［状態をコピー］か［診断を書き出す］が残っている');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// 0.22.3 BR-3 で意図して変えた: ［状態をコピー］を押す場面は［バグを報告する］を押す場面にした（送っている間の形は test/stage223.report.main.test.js の RM-5）
test('HB-1: ［バグを報告する］を押すと main に頼み、答えの字をトーストに出す', T, async () => {
  const l = await boot();
  $(l, 'setBugReport').dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(l.called('bugReport').length, 1);
  assert.strictEqual($(l, 'toast').textContent, 'バグの報告を送りました（受付 #1）。');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// 0.22.3 BR-3 で意図して変えた: いつも出るのは［バグを報告する］
test('HB-1: ［ヘルプ］はヘルプのサイトが使えるときだけ出て、押すとヘルプセンターを開く。［バグを報告する］はいつも出る', T, async () => {
  const src = fs.readFileSync(APP, 'utf8');
  assert.ok(/\$\('tabBtnHelp'\)\.hidden = !helpOk\(\);/.test(src), '［ヘルプ］の出し方がヘルプのサイトの有無に従わない');
  assert.ok(/\$\('tabBtnHelp'\)\.(addEventListener\('click', |onclick = )\(\) => \{ if \(helpOk\(\)\) window\.koeApp\.openHelp\(\); \}/.test(src), '［ヘルプ］を押してもヘルプセンターを開かない');
  assert.ok(!/setBugReport'\)\.hidden = /.test(src), '［バグを報告する］を隠す所がある');
});
