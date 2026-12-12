/*
 * stage222.codex-old.test.js — 0.22.2 Task O: 古い版の ChatGPT（Codex）に［ChatGPT（Codex）を入れる］を出す
 * （計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 10・AQ2212-3「古いときは［入れる］を出す（おすすめ）」・RF2212-7。0.22.1 の AQ2211-9 の持ち越し）
 * - 「古い」と分かる道は3つ: (1) 状態の確かめ（login status）、(2) ［確かめる］（exec）、(3) 要約（exec。このとき状態の確かめは通る）。
 * - main は3つの道のどれかで「古い」を見たらメモリに覚え（exec の確かめが通るか起動し直すまで）、codex:status・codex:test の答えに oldVersion の印を足す。
 * - 画面は found === false か oldVersion の印があるとき［ChatGPT（Codex）を入れる］を出す。字は今の2つ（CODEX_STATUS_TEXT・MESSAGES の old-version）のまま。
 *   0.22.2 字の点検（AQ2212-11）: 印だけ（状態の確かめは通る）のときは、緑の「ログイン済み」でなく「古いようです」の字（緑にしない）。
 * 本物の codex は走らせない（偽の codex: helpers/fake-codex.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
// 今の字（変えない: 決めたこと 10）
const STATUS_OLD = 'ChatGPT（Codex）が古いため、NaTsu から呼べません。［ChatGPT（Codex）を入れる］で入れ直してください。';
const SUMMARY_OLD = /^ChatGPT（Codex）が古いため、NaTsu から呼べませんでした。［設定］→［要約］の［ChatGPT（Codex）を入れる］で入れ直してから、/;
// 0.22.2 字の点検（AQ2212-11「「古いようです」の字を出す（おすすめ）」）: 要約で古い版を見た後（状態の確かめは通る）は、緑の「ログイン済み」でなくこの字（緑にしない）
const SEEN_OLD = 'ChatGPT（Codex）が古いようです。［ChatGPT（Codex）を入れる］で入れ直し、終わったら［ChatGPT（Codex）を確かめる］を押してください。';

const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01' }, maxBuffer: 1 << 24, timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});

// ---------------------------------------------------------------- main（codex:status・codex:test の答えの印）
test('OV-1・ov-status・ov-test・ov-clear（決めたこと 10・RF2212-7）: 状態の確かめと［確かめる］とログインの窓の後の確かめで古い版を見たら、答えに oldVersion の印。login status が通るだけでは忘れず、exec の確かめが通ったら忘れる', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=codex-old-version']);
  // 古い版を見る前は印が無い（今の答えのまま）
  assert.deepStrictEqual(o.fresh, { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' });
  // (1) 状態の確かめの道: 字は今のまま、印あり
  assert.strictEqual(o.statusOld.message, STATUS_OLD);
  assert.strictEqual(o.statusOld.found, true);
  assert.strictEqual(o.statusOld.oldVersion, true, '状態の確かめで古い版を見たのに印が無い');
  // login status が通っても、exec の確かめが通るまでは覚えている
  assert.strictEqual(o.statusAfterOld.message, '');
  assert.strictEqual(o.statusAfterOld.oldVersion, true, 'login status が通っただけで古い版を忘れた');
  // ［確かめる］（exec）が通ったら忘れる
  assert.strictEqual(o.testClears.verified, true);
  assert.strictEqual(o.testClears.oldVersion, undefined, 'exec の確かめが通ったのに印が残る');
  assert.deepStrictEqual(o.statusAfterClear, { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' });
  // (2) ［確かめる］の道
  assert.strictEqual(o.testOld.message, STATUS_OLD);
  assert.strictEqual(o.testOld.oldVersion, true, '［確かめる］で古い版を見たのに印が無い');
  assert.strictEqual(o.statusAfterTestOld.oldVersion, true, '［確かめる］で見た古い版を、状態の確かめの答えで忘れた');
  assert.strictEqual(o.statusAfterTestClear.oldVersion, undefined);
  // ログインの窓の後の確かめ（codex:login の答えの status）も同じ印
  assert.strictEqual(o.loginOld.ok, true, JSON.stringify(o.loginOld));
  assert.strictEqual(o.loginOld.status.message, STATUS_OLD);
  assert.strictEqual(o.loginOld.status.oldVersion, true, 'ログインの窓の後の確かめで古い版を見たのに印が無い');
});

test('OV-2・ov-summary（決めたこと 10・RF2212-7）: 要約（exec）で古い版を見たら覚え、その後の状態の確かめ（login status は通る）の答えに oldVersion の印。要約の欄の字は今のまま', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--relay=text', '--sum', '--codex=badflag', '--segs=1', '--codex-status-after=chatgpt']);
  assert.deepStrictEqual(o.codex.map((l) => l.kind), ['login', 'exec']);
  assert.match(o.pages[0].summaryError, SUMMARY_OLD);
  assert.strictEqual(o.codexStatusAfter.message, '', '状態の確かめは通るはず');
  assert.strictEqual(o.codexStatusAfter.found, true);
  assert.strictEqual(o.codexStatusAfter.oldVersion, true, '要約で古い版を見たのに覚えていない');
  // 要約の前の login status が古い版を答えた（exec を呼ばずに止まった）ときも覚える
  const a = await run(['text', '--relay=text', '--sum', '--codex=ok', '--codex-login=old', '--segs=1', '--codex-status-after=chatgpt']);
  assert.deepStrictEqual(a.codex.map((l) => l.kind), ['login']);
  assert.match(a.pages[0].summaryError, SUMMARY_OLD);
  assert.strictEqual(a.codexStatusAfter.oldVersion, true, '要約の前の login status で古い版を見たのに覚えていない');
  // 要約が通れば印は無い
  const ok = await run(['text', '--relay=text', '--sum', '--codex=ok', '--segs=1', '--codex-status-after=chatgpt']);
  assert.strictEqual(ok.codexStatusAfter.oldVersion, undefined);
});

// ---------------------------------------------------------------- 画面（設定の「要約」の ChatGPT（Codex）の行）
const sim = async (returns) => {
  const { load, RETURNS } = require('./helpers/simrun.js');
  const l = await load(APP, { returns: { getSettings: () => ({ ...RETURNS.getSettings(), summaryAi: 'codex', codexExe: '' }), ...returns } });
  await l.drain();
  return l;
};
const OK = { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' };

test('OV-3・ov-ui・ov-seen-text（決めたこと 10・RF2212-7・AQ2212-11）: 画面は found === false か oldVersion の印があるとき［ChatGPT（Codex）を入れる］を出す（状態・［確かめる］・ログインの窓の答えの3つとも）。印が無く見つかっていれば出さない。印だけ（字の無い答え）のときは「古いようです」の字（緑にしない）', T, async () => {
  const install = (l) => l.byId.get('codexInstall').hidden;
  // (1) 状態の確かめ: 古い版の字と印
  let status = { ...OK, message: STATUS_OLD, oldVersion: true };
  const l = await sim({ codexStatus: () => status, codexTest: () => ({ ...OK, message: STATUS_OLD, oldVersion: true }), codexLogin: () => ({ ok: true, status: { ...OK, oldVersion: true } }) });
  assert.strictEqual(l.byId.get('codexState').textContent, STATUS_OLD);
  assert.strictEqual(install(l), false, '状態の確かめで古い版なのに［入れる］が出ない');
  assert.strictEqual(l.byId.get('codexLogin').hidden, false);
  // 要約で古い版を見た後（状態の確かめは通る・字は無い）も、印があれば出す。字は「古いようです」で、緑にしない
  // （0.22.2 字の点検 AQ2212-11 で意図して変えた: 前は緑の「ChatGPT（Codex）：ログイン済み」のまま［入れる］が並んだ: OV-R3）
  status = { ...OK, oldVersion: true };
  l.fire('onCodexWindowClosed');
  await l.drain();
  const st = l.byId.get('codexState');
  assert.strictEqual(st.textContent, SEEN_OLD);
  assert.ok(st.classList.contains('eng-state') && st.classList.contains('ng') && !st.classList.contains('ok'), `緑のまま: ${st.className}`);
  assert.strictEqual(install(l), false, '要約で古い版を見た後に［入れる］が出ない');
  assert.strictEqual(l.byId.get('codexLogin').hidden, false);
  // 確かめた（verified）答えに印が残っていても、字は「古いようです」（main は exec が通れば印を外すので、ふつうは来ない）
  status = { ...OK, verified: true, oldVersion: true };
  l.fire('onCodexWindowClosed');
  await l.drain();
  assert.strictEqual(st.textContent, SEEN_OLD);
  // 印が無く見つかっていれば出さない（今のまま）。字は緑の「ログイン済み」に戻る（［確かめる］が通って main が印を外した後）
  status = { ...OK };
  l.fire('onCodexWindowClosed');
  await l.drain();
  assert.strictEqual(install(l), true, '古くないのに［入れる］が出た');
  assert.strictEqual(st.textContent, 'ChatGPT（Codex）：ログイン済み');
  assert.ok(st.classList.contains('ok'), '戻った後に緑でない');
  // (2) ［確かめる］の答え
  l.byId.get('codexTest').dispatchEvent({ type: 'click' });
  await l.drain();
  assert.strictEqual(l.byId.get('codexState').textContent, STATUS_OLD);
  assert.strictEqual(install(l), false, '［確かめる］で古い版なのに［入れる］が出ない');
  // ログインの窓の後の確かめの答え
  status = { ...OK };
  l.fire('onCodexWindowClosed');
  await l.drain();
  assert.strictEqual(install(l), true);
  l.byId.get('codexLogin').dispatchEvent({ type: 'click' });
  await l.drain();
  assert.strictEqual(install(l), false, 'ログインの窓の後の確かめで古い版なのに［入れる］が出ない');
  assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  // ［確かめる］が通る（main が印を外した答え）と、緑の「使えます（確かめました）」に戻り、［入れる］も消える
  const v = await sim({ codexStatus: () => ({ ...OK, oldVersion: true }), codexTest: () => ({ ...OK, verified: true }) });
  assert.strictEqual(v.byId.get('codexState').textContent, SEEN_OLD);
  v.byId.get('codexTest').dispatchEvent({ type: 'click' });
  await v.drain();
  assert.strictEqual(v.byId.get('codexState').textContent, 'ChatGPT（Codex）：使えます（確かめました）');
  assert.ok(v.byId.get('codexState').classList.contains('ok'));
  assert.strictEqual(install(v), true);
  assert.deepStrictEqual(v.errors.map((e) => e.message), []);
});
