/*
 * stage220.audit-a.test.js — 0.22.0 AUDIT の直しの1つ目の組（守りと更新の当て。計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」→「0.22.0 で直す案」）
 * - A2-1: PC の中の文字起こしのエンジン（whisper-server）に、起こすたびに変わる合い言葉の道（--request-path）を付け、NaTsu の要求はみなその道へ送る。
 *         合い言葉は記録（engine.log）と設定に書かない。偽の whisper（helpers/fake-whisper.js）は本物と同じく道の外を 404 にする。
 * - A2-2: 起動の守り（IPC・security.install）を付け終える前の2つ目の起動は、覚えるだけにして後で開く（守りの無い窓を作らない）。
 * - A2-3・A3-6: 更新の当て（update:apply）は本体の窓からだけ受け、画面から来た住所と SHA-256 を使わない（最後に確かめた https の住所と SHA-256 だけ）。
 * - A3-1・A3-2・A3-3: 新しい中身を隣の src.new-* にそろえて確かめてから、名前の変更2回で入れ替える。展開の失敗（0 でない終わり）は失敗として止める。
 * - A3-4・A3-7: 当て終えた後に録音・要約が始まったら、再起動せず「次の起動で使われます」の字を出す（設定の画面もトレイも）。
 * - A3-8: 一時フォルダの道に ' があっても展開できる（PowerShell の命令に道を書き込まない）。A3-9: 当ては1つずつ（2つ目が控えを消さない）。
 * 場面は helpers/mainrun.js（main.js を偽の Electron の上で動かす）。トレイの更新は場面で押せない（窓の箱の答えを待つ）ので、今の stage1d.restart と同じく字面で見る。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const cp = require('node:child_process');
const lib = require('../src/mainlib');
const updater = require('../src/updater');
const { postInference } = require('../src/localhttp');
const { execScene, execSceneSync, sceneTimeout } = require('./helpers/scene-slots');
const { freePort } = require('./helpers/port-claims');
const { packRelease } = require('./helpers/pack');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const FAKE_WHISPER = path.join(__dirname, 'helpers', 'fake-whisper.js');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
const T = { timeout: 15000 };
const fnBody = (src, from, to) => {
  const i = src.indexOf(from);
  assert.ok(i >= 0, `${from} が無い`);
  const j = src.indexOf(to, i + from.length);
  return src.slice(i, j > 0 ? j : src.length);
};
const runAsync = (args, env = {}) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', ...env }, maxBuffer: 1 << 25, timeout: 90000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const runSync = (args) => JSON.parse(execSceneSync(process.execPath, [RUN, ...args], { timeout: 25000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop());

// ---------------------------------------------------------------- A2-1: エンジンの合い言葉の道
const PATH_RE = /^\/[0-9a-f]{32}$/;
test('AA A2-1: enginePathSecret は「/」と 32 桁の 16 進（暗号の乱数 16 バイト）で、呼ぶたびに違う。ENGINE_PATH_RE はその形だけを通す', T, () => {
  const a = lib.enginePathSecret();
  const b = lib.enginePathSecret();
  assert.match(a, PATH_RE);
  assert.match(b, PATH_RE);
  assert.notStrictEqual(a, b);
  assert.strictEqual(lib.enginePathSecret((n) => Buffer.alloc(n, 0xab)), `/${'ab'.repeat(16)}`);
  for (const ok of [a, `/${'0'.repeat(32)}`]) assert.ok(lib.ENGINE_PATH_RE.test(ok), ok);
  for (const bad of ['', '/', 'abc', `/${'A'.repeat(32)}`, `/${'a'.repeat(31)}`, `/${'a'.repeat(32)}/`, `/../${'a'.repeat(29)}`, `/${'a'.repeat(32)}?x`]) {
    assert.ok(!lib.ENGINE_PATH_RE.test(bad), bad);
  }
});

test('AA A2-1: postInference は道（prefix）の下の /inference へ送る。形の違う道は送らずに断る（LOCAL_BAD_PATH）', T, async () => {
  const seen = [];
  const server = http.createServer((req, res) => { seen.push(req.url); req.resume(); req.on('end', () => { res.writeHead(200); res.end('{"text":"x"}'); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const f = () => { const fd = new FormData(); fd.append('response_format', 'json'); return fd; };
    const p = `/${'0f'.repeat(16)}`;
    const r = await postInference({ port, form: f(), timeoutMs: 3000, prefix: p });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(seen, [`${p}/inference`]);
    for (const bad of ['abc', '/../x', `/${'A'.repeat(32)}`, `${p}/load`]) {
      await assert.rejects(postInference({ port, form: f(), timeoutMs: 3000, prefix: bad }), (e) => e.code === 'LOCAL_BAD_PATH', bad);
    }
    assert.strictEqual(seen.length, 1, '形の違う道で送った');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('AA A2-1: 偽の whisper は本物（v1.9.5）と同じく --request-path の道の下だけで答える（道の外の /health・/load は 404 で、outside の行を残す）', T, async () => {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-aa-fw-'));
  const flog = path.join(dir, 'fake.log');
  const p = `/${'1e'.repeat(16)}`;
  const kid = cp.spawn(process.execPath, [FAKE_WHISPER, '--port', String(port), '--request-path', p], { env: { ...process.env, FAKE_LOG: flog }, stdio: 'ignore' });
  const get = (method, u) => new Promise((resolve) => {
    const q = http.request({ host: '127.0.0.1', port, method, path: u, timeout: 1000 }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    q.on('error', () => resolve(0)); q.on('timeout', () => { q.destroy(); resolve(0); });
    q.end();
  });
  try {
    for (let i = 0; i < 100 && (await get('GET', `${p}/health`)) !== 200; i++) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(await get('GET', `${p}/health`), 200);
    assert.strictEqual(await get('GET', '/health'), 404);
    assert.strictEqual(await get('POST', '/load'), 404);
    assert.strictEqual(await get('POST', '/inference'), 404);
    const outside = fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('outside'));
    assert.deepStrictEqual(outside, ['outside GET', 'outside POST', 'outside POST']);
  } finally {
    kid.kill();
  }
});

test('AA A2-1: エンジンを起こすたびに新しい合い言葉の道で起こし、NaTsu の要求（準備の確かめ・文字起こし）はみなその道へ送る。engine.log には合い言葉を書かない（起動の行も、落ちたときの標準エラーの末尾も伏せる）', { timeout: sceneTimeout(120000) }, async () => {
  // 1回落ちる組（2つ目の区間で落ち、起こし直す）: 起こすのが 2 回になる
  const r = await runAsync(['text', '--managed', '--win32', '--segs=3', '--seg-settle', '--after-retry'], { FAKE_GPU: 'lost-after:2' });
  assert.ok(r.spawns.length >= 2, JSON.stringify(r.spawns));
  const secrets = r.spawns.map((s) => { const i = s.args.indexOf('--request-path'); return i >= 0 ? s.args[i + 1] : ''; });
  for (const s of secrets) assert.match(s, PATH_RE);
  assert.strictEqual(new Set(secrets).size, secrets.length, `起こし直しても同じ合い言葉: ${JSON.stringify(secrets)}`);
  assert.deepStrictEqual(r.outside, [], '合い言葉の道の外へ要求を送った');
  assert.ok(r.afterRetry.segments.length === 3 && r.afterRetry.segments.every((x) => x.text && !x.failed), JSON.stringify(r.afterRetry.segments));
  for (const l of r.engineLog) for (const s of secrets) assert.ok(!l.includes(s.slice(1)), `engine.log に合い言葉: ${l}`);
  assert.ok(r.engineLog.some((l) => l.startsWith('文字起こしエンジン 起動: ') && l.includes('--request-path （伏せた）')), JSON.stringify(r.engineLog.filter((l) => l.includes('起動: '))));
  assert.ok(r.engineLog.some((l) => l.startsWith('文字起こしエンジンが終了しました (code 9)') && l.includes('[（伏せた）]')), JSON.stringify(r.engineLog.filter((l) => l.includes('終了しました'))));
});

test('AA A2-1: 準備の確かめ（/health）の住所は待つ間も今のプロセスの道で組み直す。起動の行の合い言葉は伏せる（字面）', T, () => {
  const ready = fnBody(MAIN, 'function ensureEngineReady(eng)', '\nfunction restartEnginesIfNeeded');
  const loop = ready.slice(ready.indexOf('while (Date.now() < deadline)'));
  assert.ok(loop.includes('const url = `http://127.0.0.1:${enginePort(eng)}${eng.reqPath}/health`;'), '道を付けずに /health を聞いている（または待つ前に1回だけ組んでいる）');
  const start = fnBody(MAIN, 'function startEngine(eng)', '\nfunction stopEngine');
  assert.ok(start.indexOf('eng.reqPath = lib.enginePathSecret();') >= 0 && start.indexOf('eng.reqPath = lib.enginePathSecret();') < start.indexOf('const plan = engineSpawnPlan('), '起こすたびに合い言葉を作っていない');
  assert.strictEqual((MAIN.match(/localhttp\.postInference\(\{ port: settings\.localPort, prefix: whisperEng\.reqPath,/g) || []).length, 2, '文字起こしと起動テストの要求に道を渡していない');
});

test('AA A2-1: CI の本物のエンジンの確かめ（tools/engine-smoke.js）も合い言葉の道で起こして道の下へ送り、道の無い /health が 404 になることを見る（字面。本物は Windows の CI だけ）', T, () => {
  const sm = read('tools/engine-smoke.js');
  assert.ok(sm.includes('const REQ_PATH = enginePathSecret();'));
  assert.ok(sm.includes("'--vad', '--vad-model', vad, '--request-path', REQ_PATH];"), '合い言葉の道で起こしていない');
  assert.ok(sm.includes("httpCall(port, 'GET', `${REQ_PATH}/health`") && sm.includes("httpCall(port, 'POST', `${REQ_PATH}/inference`"), '道の下へ送っていない');
  const w = fnBody(sm, 'async function smokeWhisper(p)', '\n}');
  assert.ok(w.includes("const bare = await httpCall(port, 'GET', '/health'") && w.includes('if (bare.status !== 404) return ng(name,'), '道の無い /health が 404 かを見ていない');
});

// ---------------------------------------------------------------- A2-2: 守りを付ける前の2つ目の起動
const linksOf = (o) => o.mainSent.filter(([ch]) => ch === 'page:open-link').map(([, p]) => p);
test('AA A2-2: 起動の守りを付ける前（whenReady の続きより前）の2つ目の起動では窓を作らず、守りを付けた後にそのリンクを開く（作った窓はみな守りの後）', { timeout: sceneTimeout(30000) }, async () => {
  const o = await runAsync(['text', '--mcp-steps=[]', '--second-early=["C:\\\\NaTsu.exe","--","natsu://page/pe1#m:1"]']);
  assert.ok(o.winGuards.length >= 2, JSON.stringify(o.winGuards));
  assert.ok(o.winGuards.every((g) => g === true), `守りの無い窓を作った: ${JSON.stringify(o.winGuards)}`);
  assert.deepStrictEqual(linksOf(o), [{ id: 'pe1', anchor: 'm:1' }], '覚えた2つ目の起動のリンクを開いていない');
  for (const l of o.engineLog) assert.ok(!/pe1|natsu:/.test(l), l);
});

// ---------------------------------------------------------------- A2-3・A3-6・A3-9（main）: 確かめた更新だけを、本体の窓からだけ、1回だけ当てる
const SHA = 'ab'.repeat(32);
const UPDATE_URL = 'https://example.invalid/natsu-src-0.8.1.zip';
const NO_APPLY = 'この方法では更新できません。新しいインストーラーを実行してください。';
test('AA A2-3: updateOfferOf は、新しい版があり・入れ直しでもテスト用の取得先でもなく・住所が https で・SHA-256（64 桁の 16 進）があるときだけ当ててよい更新を返す', T, () => {
  const base = { ok: true, update: true, version: '0.8.1', url: UPDATE_URL, sha256: SHA, reinstall: false, test: false };
  assert.deepStrictEqual(lib.updateOfferOf(base), { url: UPDATE_URL, sha256: SHA, version: '0.8.1' });
  assert.deepStrictEqual(lib.updateOfferOf({ ...base, sha256: SHA.toUpperCase() }), { url: UPDATE_URL, sha256: SHA, version: '0.8.1' });
  for (const [why, o] of [['確かめの失敗', { ...base, ok: false }], ['最新', { ...base, update: false }], ['入れ直し', { ...base, reinstall: true }], ['テスト用の取得先', { ...base, test: true }],
    ['SHA-256 が空', { ...base, sha256: '' }], ['SHA-256 が無い', { ...base, sha256: undefined }], ['SHA-256 の形が違う', { ...base, sha256: 'ab'.repeat(31) }],
    ['http', { ...base, url: 'http://example.invalid/natsu-src-0.8.1.zip' }], ['file', { ...base, url: 'file:///C:/x.zip' }], ['住所が空', { ...base, url: '' }],
    ['読めない住所', { ...base, url: 'https://' }], ['版が無い', { ...base, version: '' }], ['null', null], ['文字', 'x']]) {
    assert.strictEqual(lib.updateOfferOf(o), null, why);
  }
});

test('AA A2-3・A3-6・A3-9: update:apply は確かめる前・本体の窓でない送り手を断り、画面が渡した住所と SHA-256 を使わず確かめた値で当てる。当て終えた版は2回目を当てない', { timeout: sceneTimeout(30000) }, () => {
  const o = runSync(['text', '--update-scene=guard']);
  assert.deepStrictEqual(o.applyNoCheck, { ok: false, code: 'no-offer', reinstall: true, error: NO_APPLY }, '確かめる前に当てた');
  assert.strictEqual(o.check.ok, true);
  assert.deepStrictEqual(o.applyOther, { ok: false }, '本体の窓でない送り手から当てた');
  assert.deepStrictEqual(o.applyMain, { ok: true });
  assert.deepStrictEqual(o.applyArgs, [{ url: UPDATE_URL, sha256: SHA }], '画面が渡した住所か SHA-256 で当てた');
  assert.deepStrictEqual(o.applyAgain, { ok: true });
  assert.strictEqual(o.applyCalls, 1, '当て終えた版をもう一度当てた（前の版の控えが消える）');
});

test('AA A2-3・A3-6: 確かめた更新に SHA-256 が無い・住所が https でないときは当てない（入れ直しの案内）', { timeout: sceneTimeout(60000) }, async () => {
  const [nosha, plain] = await Promise.all([
    runAsync(['text', '--update-scene=guard', '--update-check={"sha256":""}']),
    runAsync(['text', '--update-scene=guard', '--update-check={"url":"http://example.invalid/natsu-src-0.8.1.zip"}']),
  ]);
  for (const [k, o] of [['SHA-256 が無い', nosha], ['http', plain]]) {
    assert.strictEqual(o.check.ok, true, k);
    assert.deepStrictEqual(o.applyMain, { ok: false, code: 'no-offer', reinstall: true, error: NO_APPLY }, k);
    assert.strictEqual(o.applyCalls, 0, k);
  }
});

test('AA A2-3: トレイの更新も確かめた更新（updateOfferOf）だけを、同じ当ての係（applyCheckedUpdate）で当てる。画面の住所の写し（updateSha）は無い（字面）', T, () => {
  const tray = fnBody(MAIN, 'async function checkUpdateFromTray()', '\nfunction updateTray');
  assert.ok(tray.includes('const offer = lib.updateOfferOf(r);'), 'トレイが確かめた値から当てていない');
  assert.ok(tray.includes('await applyCheckedUpdate(offer, target.root, () => {})'), 'トレイが同じ当ての係を通っていない');
  const noOffer = tray.indexOf("if (!offer) { offerDownload('ダウンロード', UPDATE_NO_OFFER_TEXT); return; }");
  assert.ok(noOffer > tray.indexOf('const offer = lib.updateOfferOf(r);') && noOffer < tray.indexOf('await applyCheckedUpdate('), '確かめた更新が無いときに当てずに配布ページへ送っていない');
  assert.ok(!/updater\.apply\(/.test(tray), 'トレイが updater.apply を直に呼んでいる');
  assert.strictEqual((MAIN.match(/updater\.apply\(/g) || []).length, 1, 'updater.apply を呼ぶ所が1つでない');
  assert.ok(!MAIN.includes('updateSha'), '画面の住所から SHA-256 を引く写しが残っている');
  const ap = fnBody(MAIN, "ipcMain.handle('update:apply'", '\n  });');
  assert.ok(ap.indexOf('if (!fromMainWin(e)) return { ok: false };') >= 0 && ap.indexOf('if (!fromMainWin(e)) return { ok: false };') < ap.indexOf('restartBlockNow()'), '本体の窓かを先に見ていない');
});

// ---------------------------------------------------------------- A3-4・A3-7: 当て終えた後の再起動の断り
const U3 = '録音中のため、再起動しませんでした。更新は次に NaTsu を起動したときに使われます。録音を終えてから、NaTsu を終了して起動し直してください。';
const U3S = '要約を作成中のため、再起動しませんでした。更新は次に NaTsu を起動したときに使われます。要約が終わってから、NaTsu を終了して起動し直してください。';
test('AA A3-4: 当て終えた後に録音が始まったら、設定の画面の再起動（と当て直し）はトレイと同じ「次の起動で使われます」の字で断る（再起動しない・当て直さない）', { timeout: sceneTimeout(30000) }, () => {
  const o = runSync(['text', '--update-scene=late']);
  assert.deepStrictEqual(o.apply, { ok: true });
  assert.strictEqual(o.start.ok, true, JSON.stringify(o.start));
  assert.deepStrictEqual(o.restart, { ok: false, code: 'recording', error: U3 }, '当て終えたのに「更新と再起動をしませんでした」と出す');
  assert.deepStrictEqual(o.applyLate, { ok: false, code: 'recording', error: U3 });
  assert.strictEqual(o.relaunches, 0, '録音中に再起動した');
  assert.strictEqual(o.applyCalls, 1);
});

test('AA A3-7・A3-4: トレイは当てた後に要約中でも再起動しない（要約中の字）。設定の口も当て終えた後は同じ字（restartRefusal）。字は main に1つずつ（字面）', T, () => {
  const tray = fnBody(MAIN, 'async function checkUpdateFromTray()', '\nfunction updateTray');
  const after = tray.slice(tray.indexOf('await applyCheckedUpdate('));
  const late = after.slice(after.indexOf('const late = restartBlockNow();'));
  assert.ok(late.startsWith('const late = restartBlockNow();\n  if (late) {'), '取り込みの後に、録音・保存のほか（要約中）を見ていない');
  assert.ok(late.slice(0, late.indexOf('relaunchAndExit()')).includes('lateBlockText(late)'), '取り込みの後に断る字を理由で分けていない');
  const lb = fnBody(MAIN, 'function lateBlockText(why)', '\n}');
  assert.ok(lb.includes("why === 'summary' ? RESTART_BLOCK_TEXT.lateSummary : RESTART_BLOCK_TEXT.late"), lb);
  assert.ok(MAIN.includes(`lateSummary: '${U3S}'`), '要約中の字が無い');
  assert.ok(MAIN.includes(`late: '${U3}'`));
  const rr = fnBody(MAIN, 'function restartRefusal(why, summaryText)', '\n}');
  assert.ok(rr.includes('if (updateApplied) return { ok: false, code: why, error: lateBlockText(why) };'), rr);
  for (const ch of ["ipcMain.handle('app:restart'", "ipcMain.handle('update:apply'"]) assert.ok(fnBody(MAIN, ch, '\n  });').includes('return restartRefusal(why, '), ch);
});

// ---------------------------------------------------------------- A3-1・A3-2・A3-3・A3-8・A3-9（updater）
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-aa-up-'));
let zipBytes = null;
const zipOnce = () => { if (!zipBytes) zipBytes = fs.readFileSync(packRelease(ROOT, work, '0.9.0')); return zipBytes; };
async function serveZip(t, { delayMs = 0 } = {}) {
  const st = { requests: 0 };
  const bytes = zipOnce();
  const server = http.createServer((_req, res) => { st.requests += 1; setTimeout(() => { res.writeHead(200); res.end(bytes); }, delayMs); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }));
  st.url = `http://127.0.0.1:${server.address().port}/a.zip`;
  return st;
}
let appN = 0;
function oldApp() {
  appN += 1;
  const appRoot = path.join(work, `app-${appN}`);
  fs.mkdirSync(path.join(appRoot, 'src', 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(appRoot, 'src', 'main.js'), '// 旧版（生き残るべき）');
  fs.writeFileSync(path.join(appRoot, 'src', 'preload.js'), '// 旧');
  fs.writeFileSync(path.join(appRoot, 'src', 'renderer', 'app.html'), '<!-- 旧 -->');
  fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'natsu', version: '0.7.0', main: 'src/main.js' }), 'utf8');
  return appRoot;
}
const oldMain = (appRoot) => { try { return fs.readFileSync(path.join(appRoot, 'src', 'main.js'), 'utf8'); } catch (_) { return null; } };
const names = (appRoot) => fs.readdirSync(appRoot).sort();
const ud = path.join(work, 'userdata');
fs.mkdirSync(ud, { recursive: true });
// fs の口を1つの試しの間だけ差し替える（updater は同じ fs の物を使う）
async function withFs(name, fake, fn) {
  const real = fs[name];
  fs[name] = (...a) => fake(real, ...a);
  try { return await fn(); } finally { fs[name] = real; }
}

test('AA A3-2: 新しい中身を隣の src.new-* にそろえる間、今の src/ は元のまま（途中で落ちても起動できる）。当て終えると src.new-* は残らず、控えは1つ', { timeout: 60000 }, async (t) => {
  const s = await serveZip(t);
  const appRoot = oldApp();
  const seen = [];
  const r = await withFs('cpSync', (real, from, to, o) => {
    seen.push({ to: path.basename(to), srcAlive: oldMain(appRoot) });
    return real(from, to, o);
  }, () => updater.apply(s.url, appRoot, ud, () => {}));
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(seen.length >= 1 && seen.every((x) => x.srcAlive === '// 旧版（生き残るべき）'), `写している間に src/ が無い: ${JSON.stringify(seen)}`);
  assert.ok(seen.every((x) => x.to.startsWith('src.new-')), `src/ へ直に写した: ${JSON.stringify(seen)}`);
  assert.ok(oldMain(appRoot).includes("require('./store')"), 'src/ が新しい中身でない');
  const n = names(appRoot);
  assert.deepStrictEqual(n.filter((d) => d.startsWith('src.new-')), [], `そろえた中身が残っている: ${n}`);
  const backups = n.filter((d) => d.startsWith('src.backup-'));
  assert.strictEqual(backups.length, 1, n.join(','));
  assert.strictEqual(fs.readFileSync(path.join(appRoot, backups[0], 'main.js'), 'utf8'), '// 旧版（生き残るべき）');
});

test('AA A3-1: 2回目の名前の変更（src.new-* → src）に失敗したら、1回目（src → 控え）を戻す。src/ は元のまま、src.new-* も控えも残らない', { timeout: 60000 }, async (t) => {
  const s = await serveZip(t);
  const appRoot = oldApp();
  const r = await withFs('renameSync', (real, from, to) => {
    if (path.basename(String(from)).startsWith('src.new-') && path.basename(String(to)) === 'src') { const e = new Error('EPERM: ウイルス対策が掴んだ'); e.code = 'EPERM'; throw e; }
    return real(from, to);
  }, () => updater.apply(s.url, appRoot, ud, () => {}));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(oldMain(appRoot), '// 旧版（生き残るべき）', '元の src/ に戻していない（起動できなくなる）');
  assert.deepStrictEqual(names(appRoot).filter((d) => d !== 'src' && d !== 'package.json'), [], names(appRoot).join(','));
});

test('AA A3-1: 1回目の名前の変更（src → 控え）に失敗したら、src/ に触らずに止める（src.new-* を片付ける）', { timeout: 60000 }, async (t) => {
  const s = await serveZip(t);
  const appRoot = oldApp();
  const r = await withFs('renameSync', (real, from, to) => {
    if (path.basename(String(from)) === 'src' && path.basename(String(to)).startsWith('src.backup-')) { const e = new Error('EBUSY: 掴まれている'); e.code = 'EBUSY'; throw e; }
    return real(from, to);
  }, () => updater.apply(s.url, appRoot, ud, () => {}));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(oldMain(appRoot), '// 旧版（生き残るべき）');
  assert.deepStrictEqual(names(appRoot).filter((d) => d !== 'src' && d !== 'package.json'), [], names(appRoot).join(','));
});

test('AA A3-1・A3-3: そろえた中身が展開した中身と合わない（写す途中でファイルが消えた）ときは入れ替えない', { timeout: 60000 }, async (t) => {
  const s = await serveZip(t);
  const appRoot = oldApp();
  const r = await withFs('cpSync', (real, from, to, o) => {
    const x = real(from, to, o);
    if (path.basename(String(to)).startsWith('src.new-')) fs.rmSync(path.join(to, 'store.js'));   // 必ず要る3つのほかのファイル
    return x;
  }, () => updater.apply(s.url, appRoot, ud, () => {}));
  assert.strictEqual(r.ok, false, '欠けた中身で入れ替えた');
  assert.strictEqual(oldMain(appRoot), '// 旧版（生き残るべき）');
  assert.deepStrictEqual(names(appRoot).filter((d) => d !== 'src' && d !== 'package.json'), [], names(appRoot).join(','));
});

test('AA A3-3: 展開が 0 でなく終わったら、途中まで出た中身があっても失敗として止める', T, () => {
  const dest = fs.mkdtempSync(path.join(work, 'half-'));
  fs.writeFileSync(path.join(dest, 'main.js'), '途中まで');
  for (const platform of ['win32', 'linux']) {
    assert.throws(() => updater.expandZip(path.join(work, 'x.zip'), dest, { platform, run: () => { const e = new Error('Command failed\nmore'); e.status = 1; throw e; } }),
      /^Error: 更新ファイルを展開できませんでした: Command failed$/, platform);
  }
});

test('AA A3-8: Windows の展開は道を PowerShell の命令に書き込まず（環境変数で渡す）、失敗で止まる形で呼ぶ。道に \' があってもよい', T, () => {
  const calls = [];
  // 利用者名に ' のある一時フォルダ（見本。実在の名前でない。道は字面に書かない: test/repo.test.js の公開の見張り）
  const tmp = ['C:', 'Users', "a'b", 'AppData', 'Local', 'Temp', 'natsu-up-1'].join('\\');
  const zip = `${tmp}\\update.zip`;
  const dest = `${tmp}\\extracted`;
  updater.expandZip(zip, dest, { platform: 'win32', run: (cmd, args, o) => { calls.push({ cmd, args, o }); } });
  assert.strictEqual(calls.length, 1);
  const { cmd, args, o } = calls[0];
  assert.strictEqual(cmd, 'powershell.exe');
  const script = args[args.length - 1];
  assert.ok(!script.includes("a'b") && !script.includes('Temp'), `命令に道を書き込んでいる: ${script}`);
  assert.strictEqual(script, "$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath $env:NATSU_UPDATE_ZIP -DestinationPath $env:NATSU_UPDATE_DEST -Force");
  assert.strictEqual(o.env.NATSU_UPDATE_ZIP, zip);
  assert.strictEqual(o.env.NATSU_UPDATE_DEST, dest);
  assert.ok(o.windowsHide === true && o.timeout === 120000);
});

test('AA A3-9: 当ては1つずつ。当てている間の2つ目の呼び出しは同じ約束を返し（落とすのは1回）、前の版の控えを消さない。終わった後は次を当てられる', { timeout: 60000 }, async (t) => {
  const s = await serveZip(t, { delayMs: 300 });
  const appRoot = oldApp();
  const p1 = updater.apply(s.url, appRoot, ud, () => {});
  const p2 = updater.apply(s.url, appRoot, ud, () => {});
  assert.strictEqual(p1, p2, '2つ目の呼び出しが別の当てを始めた');
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.strictEqual(r1.ok, true, r1.error);
  assert.strictEqual(r2, r1);
  assert.strictEqual(s.requests, 1, '2回落とした');
  const backups = names(appRoot).filter((d) => d.startsWith('src.backup-'));
  assert.strictEqual(backups.length, 1);
  assert.strictEqual(fs.readFileSync(path.join(appRoot, backups[0], 'main.js'), 'utf8'), '// 旧版（生き残るべき）', '前の版の控えが新しい中身で上書きされた');
  const p3 = updater.apply('http://127.0.0.1:1/x.zip', oldApp(), ud, () => {});
  assert.notStrictEqual(p3, p1, '終わった後も前の約束を返す');
  assert.strictEqual((await p3).ok, false);
});

// ---------------------------------------------------------------- README（A3-2 の「起動できなくなることはありません」）
test('AA A3-2: README は入れ替えの形（src.new-* にそろえてから名前の変更2回）と、戻せなかったときの手を書き、「起動できなくなることはありません」と書かない', T, () => {
  const md = read('README.md');
  assert.ok(!md.includes('起動できなくなることはありません'));
  assert.ok(md.includes('`src.new-*`') && md.includes('`src.backup-*` を `src` に名前を変えてください'), '入れ替えの形か戻し方が無い');
});
