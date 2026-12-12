/*
 * stage222.chatgpt-mcp.main.test.js — 0.22.2 Task C: main の ChatGPT への MCP の登録の場面（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5・
 * AQ2212-2・RF2212-3・4・6・9・10）。helpers/mainrun.js を別のプロセスで回し（--mcp-steps の手順 gpt-status・gpt-register・gpt-unregister）、
 * 偽の codex（helpers/fake-codex.js の mcp）が一時フォルダ（日本語と 𠮷）の Codex の設定を読み書きする。本物の ~/.codex と Claude の設定には触れない。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const SERVER = path.join(ROOT, 'src', 'mcp', 'server.js');
const S = { timeout: sceneTimeout(40000) };
const run = (steps, ...flags) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', `--mcp-steps=${JSON.stringify(steps)}`, ...flags], { env: { ...process.env }, maxBuffer: 1 << 24, timeout: 40000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const ipcOf = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const gptLog = (o) => o.engineLog.filter((l) => l.startsWith('ChatGPT の MCP'));
const entryOf = (o) => ({ command: process.execPath, args: [SERVER], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: o.dataDir } });
const cfgOf = (o) => JSON.parse(o.codexConfig.text);
const mcpCalls = (o) => o.codexCalls.filter((c) => c.kind === 'mcp');
const kinds = (o) => mcpCalls(o).map((c) => c.args.slice(0, 2).join(' '));

test('CG-M1・cg-cwd・cg-claude-touch（決めたこと 5・RF2212-3・RF2212-6）: 登録していない → 状態 none・登録で natsu が Claude の項目と同じ形で入り、ほかの設定は残る。書く前の控えは元のバイトのまま。'
  + '子は作業フォルダ codex-run・API キーの変数なし。Claude デスクトップの設定ファイルは1バイトも変わらない。記録は「足した（控え 1）」だけ', S, async () => {
  const o = await run([['files', 'claude-before'], ['gpt-files', 'before'], ['gpt-status'], ['gpt-register'], ['gpt-status']],
    '--codex-mcp=ok', '--codex-mcp-config=others', '--claude-config=others');
  const [before, after] = ipcOf(o, 'mcp:chatgpt-status');
  assert.deepStrictEqual(before, { state: 'none', custom: false });
  assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-register')[0], { ok: true, state: 'same', changed: true, custom: false });
  assert.deepStrictEqual(after, { state: 'same', custom: false });
  const cfg = cfgOf(o);
  assert.deepStrictEqual(cfg.mcp_servers.natsu, entryOf(o));
  assert.deepStrictEqual(cfg.model, '見本のモデル', 'ほかの設定が消えた');
  assert.deepStrictEqual(cfg.mcp_servers.memory, { command: 'node', args: ['mem.js'], env: { K: 'v' } }, 'ほかのサーバーが消えた');
  const bk = o.codexConfig.backups;
  assert.strictEqual(bk.length, 1, JSON.stringify(bk));
  assert.match(bk[0], /^config\.toml\.natsu-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.bak$/);
  assert.strictEqual(o.codexConfig.backupTexts[bk[0]], o.snaps.before.text, '控えが元のバイトのままでない');
  assert.ok(o.codexConfig.dir.includes('Home-利用者𠮷'), o.codexConfig.dir);
  // 子: get・add・get（書いた後の確かめ）・get。作業フォルダは codex-run（空）・API キーの変数は渡らない・ELECTRON_RUN_AS_NODE も子の環境に無い
  assert.deepStrictEqual(kinds(o), ['mcp get', 'mcp get', 'mcp add', 'mcp get', 'mcp get']);
  for (const c of mcpCalls(o)) {
    assert.strictEqual(c.cwd, 'codex-run', JSON.stringify(c));
    assert.strictEqual(c.cwdEntries, 0, '作業フォルダが空でない');
    assert.deepStrictEqual(c.envKeys, [], 'API キーの変数が子に渡った');
  }
  assert.deepStrictEqual(mcpCalls(o)[2].args, ['mcp', 'add', 'natsu', '--env', 'ELECTRON_RUN_AS_NODE=1', '--env', 'NATSU_MCP=1', '--env', `NATSU_DATA_DIR=${o.dataDir}`, '--', process.execPath, SERVER]);
  // RF2212-6: Claude デスクトップの設定ファイルは変わらない（控えも作らない）・Claude の登録の印も書かない
  assert.strictEqual(o.claudeConfigs.roaming.text, o.snaps['claude-before'].roaming.text, 'Claude デスクトップの設定ファイルが変わった');
  assert.deepStrictEqual(o.claudeConfigs.roaming.backups, []);
  assert.ok(!('mcpRegisteredFor' in JSON.parse(o.settingsText)), 'Claude の登録の印を書いた');
  assert.deepStrictEqual(gptLog(o), ['ChatGPT の MCP の登録: 足した（控え 1）']);
  assert.deepStrictEqual(o.engineLog.filter((l) => l.startsWith('MCP の登録')), [], 'Claude デスクトップの登録の記録がある');
});

test('CG-M2（決めたこと 5・15・AQ2212-10）: 場所が古い・ELECTRON_RUN_AS_NODE の無い形 → 状態 stale・stale-env、登録し直すと今の形（直した）。外すと消えて外した。登録済みはそのまま（変えなかった）', S, async () => {
  for (const [scene, state] of [['stale', 'stale'], ['stale-env', 'stale-env']]) {
    const o = await run([['gpt-status'], ['gpt-register'], ['gpt-status']], '--codex-mcp=ok', `--codex-mcp-config=${scene}`);
    assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-status').map((s) => s.state), [state, 'same'], scene);
    assert.deepStrictEqual(cfgOf(o).mcp_servers.natsu, entryOf(o), scene);
    assert.deepStrictEqual(gptLog(o), ['ChatGPT の MCP の登録: 直した（控え 1）'], scene);
  }
  const u = await run([['gpt-unregister'], ['gpt-status'], ['gpt-register']], '--codex-mcp=ok', '--codex-mcp-config=same');
  assert.deepStrictEqual(ipcOf(u, 'mcp:chatgpt-unregister')[0], { ok: true, state: 'none', changed: true, custom: false });
  assert.deepStrictEqual(ipcOf(u, 'mcp:chatgpt-status')[0].state, 'none');
  assert.ok(cfgOf(u).mcp_servers.memory, 'ほかのサーバーまで消えた');
  assert.deepStrictEqual(gptLog(u), ['ChatGPT の MCP の登録: 外した（控え 1）', 'ChatGPT の MCP の登録: 足した（控え 1）']);
  const n = await run([['gpt-register']], '--codex-mcp=ok', '--codex-mcp-config=same');
  assert.deepStrictEqual(ipcOf(n, 'mcp:chatgpt-register')[0], { ok: true, state: 'same', changed: false, custom: false });
  assert.deepStrictEqual([kinds(n), n.codexConfig.backups, gptLog(n)], [['mcp get'], [], ['ChatGPT の MCP の登録: 変えなかった（控え 0）']]);
});

test('CG-M3・cg-off（決めたこと 5・RF2212-10）: ChatGPT の設定でオフ（場所も違う）・印の無い natsu は、登録し直さずに断る（add を呼ばない・ファイルも控えも変えない）', S, async () => {
  for (const [scene, code] of [['off-stale', 'off'], ['other', 'other']]) {
    const o = await run([['gpt-files', 'before'], ['gpt-status'], ['gpt-register']], '--codex-mcp=ok', `--codex-mcp-config=${scene}`);
    assert.strictEqual(ipcOf(o, 'mcp:chatgpt-status')[0].state, code, scene);
    assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-register')[0], { ok: false, state: code, code, custom: false }, scene);
    assert.deepStrictEqual(kinds(o), ['mcp get', 'mcp get'], `${scene}: 書いた`);
    assert.strictEqual(o.codexConfig.text, o.snaps.before.text, `${scene}: 設定が変わった`);
    assert.deepStrictEqual(o.codexConfig.backups, [], scene);
    assert.deepStrictEqual(gptLog(o), [`ChatGPT の MCP の登録: 断った（${code}）（控え 0）`], scene);
  }
});

test('CG-M4・cg-verify・cg-log-stderr（決めたこと 5・RF2212-4・RF2212-9）: add が何も書かない → 確かめで断る（verify）。add・get の失敗の子の字（場所・利用者名）は記録にも答えにも出ない', S, async () => {
  const o = await run([['gpt-register']], '--codex-mcp=add-noop', '--codex-mcp-config=others');
  assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-register')[0], { ok: false, state: 'none', code: 'verify', custom: false });
  assert.deepStrictEqual(gptLog(o), ['ChatGPT の MCP の登録: 断った（verify）（控え 1）']);
  const f = await run([['gpt-register'], ['gpt-mode', 'get-error'], ['gpt-status'], ['gpt-register']], '--codex-mcp=add-fail', '--codex-mcp-config=others');
  assert.deepStrictEqual(ipcOf(f, 'mcp:chatgpt-register'), [{ ok: false, state: 'none', code: 'write', custom: false }, { ok: false, state: 'error', code: 'error', custom: false }]);
  assert.deepStrictEqual(ipcOf(f, 'mcp:chatgpt-status'), [{ state: 'error', custom: false }]);
  // 0.22.2 字の点検（L3）で意図して変えた: 状態の確かめが error になったら、符号だけの1行（error の長い字が「理由の記録」を案内する）
  assert.deepStrictEqual(gptLog(f), ['ChatGPT の MCP の登録: 断った（write）（控え 1）', 'ChatGPT の MCP の登録の確かめ: 確かめられなかった（failed）', 'ChatGPT の MCP の登録: 断った（error）（控え 0）']);
  const all = `${f.engineLog.join('\n')}\n${JSON.stringify(f.ipc)}`;
  for (const w of ['秘密', '利用者𠮷', 'failed to read']) assert.ok(!all.includes(w), `子の字「${w}」が記録か答えに出た`);
  assert.ok(!/Error|config\.toml/.test(gptLog(f).join('\n')), gptLog(f).join('\n'));
});

test('CG-M5・cg-home・cg-relhome（決めたこと 5）: CODEX_HOME があればその場所に登録し、答えに custom。相対・無いフォルダは子を起こさずに断る', S, async () => {
  const c = await run([['gpt-status'], ['gpt-register']], '--codex-mcp=ok', '--codex-home=custom', '--codex-mcp-config=others');
  assert.deepStrictEqual(ipcOf(c, 'mcp:chatgpt-status')[0], { state: 'none', custom: true });
  assert.deepStrictEqual(ipcOf(c, 'mcp:chatgpt-register')[0], { ok: true, state: 'same', changed: true, custom: true });
  assert.ok(c.codexConfig.dir.includes('CodexHome-設定𠮷'));
  assert.deepStrictEqual(cfgOf(c).mcp_servers.natsu, entryOf(c));
  assert.strictEqual(c.codexConfig.backups.length, 1, 'CODEX_HOME の場所に控えが無い');
  for (const home of ['relative', 'missing']) {
    const code = `home-${home}`;
    const o = await run([['gpt-status'], ['gpt-register']], '--codex-mcp=ok', `--codex-home=${home}`);
    assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-status')[0], { state: code, custom: false }, home);
    assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-register')[0], { ok: false, state: code, code, custom: false }, home);
    assert.deepStrictEqual(o.codexCalls, [], `${home}: 子を起こした`);
    assert.deepStrictEqual(gptLog(o), [`ChatGPT の MCP の登録: 断った（${code}）（控え 0）`]);
  }
});

// 0.22.2 字の点検（AQ2212-14「画面から外し、「［ChatGPT（Codex）を入れる］を押してください」だけにする（おすすめ）」）で意図して変えた: 手で入れる値（manual）を答えない
test('CG-M6（決めたこと 5・AQ2212-14）: codex.exe が無い → 状態 nocodex（手で入れる値は答えない）。登録は子を起こさずに断る。場所は記録にも答えにも書かない。古い Codex は old。どちらも確かめの記録の行は無い', S, async () => {
  const o = await run([['gpt-status'], ['gpt-register']], '--codex-mcp=missing');
  assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-status')[0], { state: 'nocodex', custom: false });
  assert.ok(!JSON.stringify(o.ipc).includes(o.dataDir), '場所を答えに書いた');
  assert.deepStrictEqual(gptLog(o), ['ChatGPT の MCP の登録: 断った（nocodex）（控え 0）']);
  assert.deepStrictEqual(ipcOf(o, 'mcp:chatgpt-register')[0], { ok: false, state: 'nocodex', code: 'nocodex', custom: false });
  assert.deepStrictEqual(o.codexCalls, []);
  assert.ok(!o.engineLog.join('\n').includes(o.dataDir), '場所を記録に書いた');
  const old = await run([['gpt-status']], '--codex-mcp=old');
  assert.deepStrictEqual(ipcOf(old, 'mcp:chatgpt-status')[0], { state: 'old', custom: false });
});

test('CG-M7（RF2212-6）: Claude デスクトップの登録は Codex の設定に触れず、codex の子も起こさない', S, async () => {
  const o = await run([['gpt-files', 'before'], ['register'], ['unregister']], '--codex-mcp=ok', '--codex-mcp-config=stale', '--claude-config=others');
  assert.deepStrictEqual(ipcOf(o, 'mcp:register')[0].ok, true);
  assert.strictEqual(o.codexConfig.text, o.snaps.before.text, 'Codex の設定が変わった');
  assert.deepStrictEqual(o.codexConfig.backups, []);
  assert.deepStrictEqual(o.codexCalls, [], 'Claude の登録で codex を起こした');
});
