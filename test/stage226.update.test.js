/*
 * stage226.update.test.js — 新しい版に、起動したままでも気づけるようにする（計画 docs/plans/2026-12-26-update-notice.md）
 *  UN-A: 1時間ごとの軽い確かめ（updater.peek）と見回り。API（check）は新しい版が出たときと、軽い確かめに失敗したときだけ
 *  UN-B: 画面を読み込み直しても知らせを出し直す
 *  UN-C: 左下の知らせの ✕ は、その版だけを閉じる
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { load } = require('./helpers/simrun.js');
const updater = require('../src/updater');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 5000 };
const S = { timeout: sceneTimeout(60000) };
const DAY = 24 * 3600 * 1000;
const scene = (steps) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', '--slow-load', '--update-scene=tick', `--mcp-steps=${JSON.stringify([['load'], ...steps])}`],
    { env: { ...process.env }, maxBuffer: 1 << 24, timeout: 50000 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(`${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});

// ---------------------------------------------------------------- UN-A 軽い確かめ
const INFO = { schema: 1, version: '9.0.1', electron: '>=45.5.0', zip: 'natsu-src-9.0.1.zip', sha256: 'a'.repeat(64), size: 10 };
async function peekWith(answer, { current = '9.0.0', env = {}, dir } = {}) {
  const urls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => { urls.push(String(u)); return answer(); };
  try { return { r: await updater.peek(current, dir, { env }), urls }; } finally { globalThis.fetch = real; }
}
const body = (text, status = 200) => () => new Response(text, { status });
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-peek-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const logOf = (d) => { try { return fs.readFileSync(path.join(d, 'update.log'), 'utf8').trim().split('\n'); } catch (_) { return []; } };

test('UN-A1 peek: 配る場所の natsu-update.json だけを見て、新しいかを返す。API は呼ばない', T, async (t) => {
  const dir = tmp(t);
  for (const [current, newer] of [['9.0.0', true], ['9.0.1', false], ['9.0.2', false]]) {
    const { r, urls } = await peekWith(body(JSON.stringify(INFO)), { current, dir });
    assert.deepStrictEqual(r, { ok: true, newer, version: '9.0.1' });
    assert.deepStrictEqual(urls, [`https://github.com/${updater.REPO}/releases/latest/download/natsu-update.json`]);
  }
});

test('UN-A2 peek: 404・形の違う答え・つながらないは失敗。投げない', T, async (t) => {
  const dir = tmp(t);
  for (const a of [body('', 404), body('<html>'), body(JSON.stringify({ ...INFO, schema: 2 })), () => { throw new Error('fetch failed'); }]) {
    assert.deepStrictEqual((await peekWith(a, { dir })).r, { ok: false });
  }
});

test('UN-A3 peek: テスト用の取得先では何も取りに行かない', T, async (t) => {
  const { r, urls } = await peekWith(body(JSON.stringify(INFO)), { env: { NATSU_UPDATE_FEED: 'a/b' }, dir: tmp(t) });
  assert.deepStrictEqual([r, urls], [{ ok: false }, []]);
});

test('UN-A4 peek の記録は、結果が前と変わったときだけ1行', T, async (t) => {
  const dir = tmp(t);
  await peekWith(body('', 503), { dir });
  const n = logOf(dir).length;
  await peekWith(body('', 503), { dir });
  assert.strictEqual(logOf(dir).length, n, '同じ失敗を何度も書いた');
  await peekWith(body(JSON.stringify(INFO)), { dir });
  await peekWith(body(JSON.stringify(INFO)), { dir });
  assert.strictEqual(logOf(dir).length, n + 1);
  assert.match(logOf(dir).pop(), /peek: .*9\.0\.1/);
});

test('UN-A5 見回り: 新しい版が無い間は API を呼ばない', S, async () => {
  const o = await scene([['peek-next', 'same'], ['update-tick'], ['clock', DAY], ['update-tick']]);
  assert.deepStrictEqual([o.updatePeeks, o.updateChecks, o.updateSent], [2, 0, []]);
});

test('UN-A6 見回り: 軽い確かめに失敗しても、今までどおり1日1回は API で確かめる', S, async () => {
  const o = await scene([['peek-next', 'fail'], ['update-next', '9.0.1'], ['update-tick'], ['update-tick'], ['clock', DAY], ['update-tick']]);
  assert.deepStrictEqual([o.updatePeeks, o.updateChecks, o.updateSent], [3, 2, ['9.0.1']]);
});

test('UN-A7 見回り: 新しい版を見つけた後に API が失敗したら、次の見回りでやり直して知らせる', S, async () => {
  const o = await scene([['peek-next', '9.0.1'], ['update-next', 'fail'], ['update-tick'], ['update-next', '9.0.1'], ['update-tick']]);
  assert.deepStrictEqual([o.updateChecks, o.updateSent], [2, ['9.0.1']]);
});

test('UN-A8 見回りが重なっても、確かめと知らせは1回', S, async () => {
  const o = await scene([['update-next', '9.0.1'], ['update-tick2']]);
  assert.deepStrictEqual([o.updatePeeks, o.updateChecks, o.updateSent], [1, 1, ['9.0.1']]);
});

test('UN-A9 試し版は、軽い確かめもしない', T, () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /hcTrial\.on \? \{ \.\.\.require\('\.\/updater'\), peek: async \(\) => \(\{ ok: false \}\), check:/);
});

// ---------------------------------------------------------------- UN-B 出し直し
test('UN-B1 画面を読み込み直すと、知らせを出し直す。新しい版が無ければ出さない', S, async () => {
  const o = await scene([['reload-main'], ['update-next', '9.0.1'], ['update-tick'], ['reload-main']]);
  assert.deepStrictEqual(o.updateSent, ['9.0.1', '9.0.1']);
});

test('UN-B2 別の確かめ（［更新を確認］）で次の版を見つけた後の出し直しは、次の版', S, async () => {
  const o = await scene([['update-next', '9.0.1'], ['update-tick'], ['update-next', '9.0.2'], ['ipc-raw', 'update:check'], ['reload-main']]);
  assert.deepStrictEqual(o.updateSent, ['9.0.1', '9.0.2']);
});

test('UN-B3 当て終えた後は、確かめも出し直しもしない', S, async () => {
  const o = await scene([['update-next', '9.0.1'], ['update-tick'], ['update-apply'], ['update-next', '9.0.2'], ['update-tick'], ['reload-main']]);
  assert.deepStrictEqual([o.updatePeeks, o.updateSent], [1, ['9.0.1']]);
});

// ---------------------------------------------------------------- UN-C ✕
const upd = (version) => ({ ok: true, update: true, version, notes: '', url: `https://example.invalid/${version}.zip`, size: 1, applyable: true,
  notice: { action: 'apply', message: '', button: '更新して再起動' } });

test('UN-C1 ✕ で閉じた版はもう出さず、次の版は出す', T, async () => {
  const l = await load(APP);
  const badge = l.byId.get('updBadge');
  l.fire('onUpdateAvailable', upd('9.0.1')); await l.drain();
  badge.querySelector('.x').dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(badge.hidden, true);
  l.fire('onUpdateAvailable', upd('9.0.1')); await l.drain();
  assert.strictEqual(badge.hidden, true, '閉じた版がまた出た');
  l.fire('onUpdateAvailable', upd('9.0.2')); await l.drain();
  assert.strictEqual(badge.hidden, false, '次の版が出ない');
  assert.ok(badge.textContent.includes('9.0.2'));
});

test('UN-C2 ✕ で閉じた版も、［更新を確認］を押せば出し直す', T, async () => {
  const l = await load(APP, { returns: { updateCheck: () => upd('9.0.1') } });
  const badge = l.byId.get('updBadge');
  l.fire('onUpdateAvailable', upd('9.0.1')); await l.drain();
  badge.querySelector('.x').dispatchEvent({ type: 'click' }); await l.drain();
  l.byId.get('chkUpdBtn').dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(badge.hidden, false);
});
