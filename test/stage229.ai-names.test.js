/*
 * stage229.ai-names.test.js — AI の名前を「Claude」「ChatGPT」にそろえ、2つの［確かめる］をなくす（計画 docs/plans/2026-12-27-ai-names.md）
 * - AN-1: 画面と main の文に「Claude Code」「ChatGPT（Codex）」が残らない（正式な名前は、要約の行の ⓘ の1行と MCP の ⓘ の1行だけ）。
 * - AN-2: ［Claude を確かめる］［ChatGPT を確かめる］に当たるボタンと、画面から呼ぶ口が無い。
 * - AN-3: 入れる窓を閉じた後、その AI を要約に選んでいてログイン済みなら1語の要求まで送る。選んでいなければ送らない。
 * - AN-4: 入れる窓を閉じたら「古いようです」の印を外し、まだ古ければまた付ける。
 * 本物の claude・codex は走らせない（偽物: helpers/fake-claude.js・helpers/fake-codex.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 人に見える字だけにする: コメントと engine.log の行（前の版の記録と比べるため名前を変えない）を外す
const shownLines = (f) => read(f).replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
  .filter((l) => !/^\s*\/\//.test(l) && !/engineLog\(/.test(l)).map((l) => l.replace(/(^|[\s;,{}(])\/\/ .*$/, '$1'));
const FILES = ['src/renderer/app.html', 'src/main.js', 'src/claude-cli.js', 'src/codex-cli.js', 'src/mainlib.js', 'src/mcp/format.js', 'src/settings.js', 'src/preload.js'];

const run = (scene) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', `--json-scene=${scene}`], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01' }, maxBuffer: 1 << 24, timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${scene} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});

test('AN-1: 人に見える字に「Claude Code」「ChatGPT（Codex）」が残らない。正式な名前は、要約の2つの ⓘ と MCP の ⓘ の1行ずつだけ', () => {
  const left = [];
  for (const f of FILES) for (const l of shownLines(f)) if (/Claude Code|（Codex）/.test(l)) left.push(`${f}: ${l.trim().slice(0, 160)}`);
  assert.deepStrictEqual(left, ['src/renderer/app.html: <li>要約に使うのは、この PC に入れた Claude Code（Anthropic の公式のソフト）です。Claude デスクトップとは別に入れます。</li>']);
  // 命令の名前（codex.exe・`codex login`・CODEX_HOME）と保存する値は別。名前としての Codex は、ⓘ の2行だけ
  const html = shownLines('src/renderer/app.html').filter((l) => /<li>.*Codex|<p.*Codex|<label.*Codex|<button.*Codex|<option.*Codex/.test(l)).map((l) => l.trim());
  assert.strictEqual(html.length, 2, html.join('\n'));
  assert.ok(html[0].startsWith('<li>要約に使うのは、この PC に入れた Codex（OpenAI の公式のソフト）です。ChatGPT のアプリとは別に入れます。</li>'));
  assert.ok(html[1].startsWith('<li>ChatGPT に登録すると、同じ設定を読む Codex（要約に使うソフト）と IDE の拡張からも、'));
});

test('AN-1: 選ぶ欄・見出し・ボタン・場所・状態の字は2つの AI で同じ形', T, async () => {
  const { load, RETURNS } = require('./helpers/simrun.js');
  for (const [ai, name, method] of [['claude', 'Claude', 'claude.ai'], ['codex', 'ChatGPT', 'chatgpt']]) {
    let s = { ok: true, found: true, cmdOnly: false, method, message: '' };
    const l = await load(APP, { returns: { getSettings: () => ({ ...RETURNS.getSettings(), summaryAi: ai }), claudeStatus: () => s, codexStatus: () => s } });
    await l.drain();
    const $ = (id) => l.byId.get(id);
    assert.deepStrictEqual([...$('summaryAi').children].map((x) => x.textContent.trim()), ['Claude', 'ChatGPT']);
    assert.strictEqual($('summaryAi').closest('.card').querySelector('h2').textContent.trim(), `要約（${name}）`);
    assert.strictEqual($(`${ai}Row`).querySelector('.fname').textContent.trim(), `要約（${name}）`);
    assert.strictEqual($(`${ai}Login`).textContent, `${name} にログイン`);
    assert.strictEqual($(`${ai}Install`).textContent, `${name} を入れる`);
    assert.match($(`${ai}ExeRow`).textContent.trim(), new RegExp(`^${name} の場所`));
    assert.strictEqual($(`${ai}State`).textContent, 'ログイン済み');
    s = { ...s, verified: true };
    l.fire(ai === 'codex' ? 'onCodexWindowClosed' : 'onClaudeWindowClosed');
    await l.drain();
    assert.strictEqual($(`${ai}State`).textContent, 'ログイン済み（確かめ済み）');
    s = null;
    l.fire(ai === 'codex' ? 'onCodexWindowClosed' : 'onClaudeWindowClosed');
    await l.drain();
    assert.strictEqual($(`${ai}State`).textContent, `${name} の状態を読めませんでした`);
    assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  }
});

test('AN-2: 2つの［確かめる］のボタンと口が無い。「…を確かめる］」と案内する文も残らない（ローカル AI のボタンは残す）', T, async () => {
  const { load } = require('./helpers/simrun.js');
  const l = await load(APP, {});
  await l.drain();
  for (const id of ['claudeTest', 'codexTest']) assert.ok(!l.byId.get(id), `${id} が残っている`);
  for (const f of FILES) {
    for (const x of shownLines(f)) {
      assert.ok(!/を確かめる］/.test(x.replace(/［ローカル AI を確かめる］/g, '')), `${f}: ${x.trim().slice(0, 200)}`);
      assert.ok(!/koeApp\.(claude|codex)Test|(claude|codex)Test:|'(claude|codex):test'/.test(x), `${f}: ${x.trim().slice(0, 200)}`);
    }
  }
  // 行の名前は、状態の字とボタンの組の名前になる（読み上げで「要約（Claude）」の組と分かる。前は［確かめる］のラベルだった）
  for (const [ai, name] of [['claude', '要約（Claude）'], ['codex', '要約（ChatGPT）']]) {
    const g = l.byId.get(`${ai}State`).parentElement;
    assert.strictEqual(g.getAttribute('role'), 'group');
    assert.strictEqual(l.byId.get(g.getAttribute('aria-labelledby')).textContent.trim(), name);
  }
});

test('AN-3・an-ping: 入れる窓を閉じた後、選んでいる AI でログイン済みなら1語の要求まで。未ログインなら送らない。選んでいない AI へは送らない', { timeout: sceneTimeout(30000) }, async () => {
  const c = await run('claude-install-check');
  assert.deepStrictEqual([c.chosen.kinds, c.chosen.r.status.verified], [['auth', 'p'], true]);
  assert.deepStrictEqual([c.loggedOut.kinds, c.loggedOut.r.status.verified], [['auth'], undefined]);
  assert.deepStrictEqual([c.notChosen.kinds, c.notChosen.r.status.verified, c.notChosen.r.status.message], [['auth'], undefined, '']);
  const x = await run('codex-install-check');
  assert.deepStrictEqual([x.chosen.kinds, x.chosen.r.status.verified], [['login', 'exec'], true]);
  assert.deepStrictEqual([x.loggedOut.kinds, x.loggedOut.r.status.verified], [['login'], undefined]);
  assert.deepStrictEqual([x.notChosen.kinds, x.notChosen.r.status.verified, x.notChosen.r.status.message], [['login'], undefined, ''], '選んでいない ChatGPT へ要求を送った');
});

test('AN-4・an-old: 「古いようです」の印は、入れる窓を閉じたら外れる。まだ古ければまた付く。窓を開けなかったときと、ログインの窓では外さない', { timeout: sceneTimeout(30000) }, async () => {
  const x = await run('codex-install-check');
  assert.strictEqual(x.oldBefore.oldVersion, true);
  assert.strictEqual(x.oldLogin.status.oldVersion, true, 'ログインの窓を閉じただけで印を外した');
  assert.strictEqual(x.oldAfterFailed.oldVersion, true, '窓を開けなかったのに印を外した');
  assert.strictEqual(x.oldInstall.kinds.join(), 'login', '選んでいないので要求は送らない');
  assert.strictEqual(x.oldInstall.r.status.oldVersion, undefined, '入れ直したのに印が残る');
  assert.strictEqual(x.oldAfterInstall.oldVersion, undefined);
  assert.strictEqual(x.stillOld.r.status.oldVersion, true, 'まだ古いのに印が付かない');
  assert.strictEqual(x.stillOldAfter.oldVersion, true);
});
