/*
 * stage221.codex.test.js — 0.22.1: 試しの声の直し（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1・2・3・4・8・9。RF2211-1〜7）
 * - ［ChatGPT（Codex）を入れる］は PowerShell 7 の窓で公式の台本を動かす（Windows の PowerShell 5.1 では台本が途中で止まる）。PowerShell 7 の場所は
 *   命令の字に混ぜず環境の変数 NATSU_PWSH_EXE で渡して照らす。無ければ台本を動かさずに案内する（決めたこと 1）。台本の問いは環境の変数
 *   CODEX_NON_INTERACTIVE=1 で出さない（決めたこと 8）。
 * - 入れた codex.exe を、起動し直さなくても台本の既定の置き場所・CODEX_INSTALL_DIR で見つける（決めたこと 2）。
 * - 窓の中の命令は try／catch／finally で包み、止まったら元の誤りと次の手、どちらでも最後に「閉じてください」を出す（決めたこと 3）。
 * - 窓が開いていることは status の口の答えにだけ足し、閉じたら本体の窓へ知らせる。待つのに時間の限りを置かない（決めたこと 4）。
 * - Claude Code の入れる窓と行にも、決めたこと 3・4 と同じ直し（決めたこと 9。入れ方の命令と PowerShell の版は変えない）。
 * 本物の PowerShell は走らせない（Windows の CI で包みを本物の PowerShell 5.1 と 7 で動かすのは stage221.win.test.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const EventEmitter = require('node:events');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const X = () => require('../src/codex-cli');
const C = () => require('../src/claude-cli');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const PWSH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
const decode = (b64) => Buffer.from(b64, 'base64').toString('utf16le');
const outerOf = (L) => decode(L.args[L.args.indexOf('-EncodedCommand') + 1]);
const innerOf = (outer) => { const m = /-EncodedCommand','([A-Za-z0-9+/=]+)'/.exec(outer); return m ? decode(m[1]) : ''; };

const CODEX_INSTALL_PS = "try { Write-Host '> irm https://chatgpt.com/codex/install.ps1 | iex'; irm https://chatgpt.com/codex/install.ps1 | iex } "
  + "catch { Write-Host ''; Write-Host ($_ | Out-String) -ForegroundColor Red; Write-Host 'NaTsu: ChatGPT（Codex）を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。' } "
  + "finally { Write-Host ''; Write-Host 'NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。' }";
const CLAUDE_INSTALL_PS = "try { Write-Host '> irm https://claude.ai/install.ps1 | iex'; irm https://claude.ai/install.ps1 | iex } "
  + "catch { Write-Host ''; Write-Host ($_ | Out-String) -ForegroundColor Red; Write-Host 'NaTsu: Claude Code を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。' } "
  + "finally { Write-Host ''; Write-Host 'NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。' }";
const NO_PWSH = 'ChatGPT（Codex）を入れるには PowerShell 7 が要ります（Windows に入っている PowerShell 5.1 では、OpenAI の入れ方が途中で止まります）。'
  + 'PowerShell 7 を入れてから［ChatGPT（Codex）を入れる］を押してください（会社の PC では、情報システムの承認が要ることがあります）。';
const BACK = '窓を閉じるとボタンが戻ります。';
const CODEX_WAIT = {
  login: `ログインの窓を開きました。窓の案内に従って ChatGPT のアカウントでログインし、終わったら窓を閉じてください（閉じると NaTsu が確かめ直します）。${BACK}`,
  install: `PowerShell 7 の窓で OpenAI の公式の入れ方を実行しています。終わったら窓を閉じてください（閉じると NaTsu が確かめ直します）。${BACK}`,
};
const CLAUDE_WAIT = {
  login: `ログインの窓を開きました。窓の案内に従ってログインし、終わったら窓を閉じてください（閉じると NaTsu が確かめ直します）。${BACK}`,
  install: `PowerShell の窓で Anthropic の公式の入れ方（irm https://claude.ai/install.ps1 | iex）を実行しています。終わったら窓を閉じてください（閉じると NaTsu が確かめ直します）。${BACK}`,
};

const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01' }, maxBuffer: 1 << 24, timeout: 30000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});

// 偽の stat（lstat の答え）。dirs は「フォルダ」と答える場所
const statOf = (files, dirs = new Set()) => (p) => {
  if (dirs.has(p)) return { isDirectory: () => true };
  if (files.has(p)) return { isDirectory: () => false };
  const e = new Error(`ENOENT: ${p}`); e.code = 'ENOENT'; throw e;
};

// ---------------------------------------------------------------- 決めたこと 1・8: 入れる窓は PowerShell 7
test('CY-1・cy-pwsh・cy-pwsh-env・cy-noninteractive（RF2211-1・RF2211-5）: 入れる窓は PowerShell 7（場所は環境の変数 NATSU_PWSH_EXE で渡し、命令の字に混ぜない）。台本の問いは環境の変数 CODEX_NON_INTERACTIVE=1 で出さない', () => {
  const K = X();
  const env = { SystemRoot: 'C:\\Windows', OPENAI_API_KEY: 'sk', Path: 'C:\\x', natsu_pwsh_exe: 'C:\\evil\\pwsh.exe', Codex_Non_Interactive: '0', NATSU_CODEX_EXE: 'C:\\c\\codex.exe' };
  const L = K.windowLaunch('install', { env, platform: 'win32', pwsh: PWSH });
  assert.strictEqual(L.ok, true);
  // 外の隠した PowerShell は今までどおり 5.1（窓を開くだけ）。窓の中で台本を動かすのは PowerShell 7
  assert.strictEqual(L.cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  const outer = outerOf(L);
  assert.match(outer, /^\$ErrorActionPreference = 'Stop'; \$p = Start-Process -FilePath \$env:NATSU_PWSH_EXE -ArgumentList '-NoProfile','-NoExit','-EncodedCommand','[A-Za-z0-9+/=]+' -PassThru; \$p\.WaitForExit\(\)$/, outer);
  assert.strictEqual(/PSHOME|powershell\.exe/i.test(outer), false, '5.1 で台本を動かす形が残っている');
  assert.strictEqual(outer.includes('Program Files') || JSON.stringify(L.args).includes('Program Files'), false, 'PowerShell 7 の場所が命令の字に入った');
  assert.strictEqual(innerOf(outer), K.INSTALL_PS);
  // 環境: 場所と問いの印は決まった名前で1つずつ（大小の違う名前の残りは外す）。codex.exe の場所・API キーは渡さない
  assert.strictEqual(L.env.NATSU_PWSH_EXE, PWSH);
  assert.strictEqual(L.env.CODEX_NON_INTERACTIVE, '1');
  assert.deepStrictEqual(Object.keys(L.env).filter((k) => /^(NATSU_PWSH_EXE|CODEX_NON_INTERACTIVE|NATSU_CODEX_EXE|OPENAI_API_KEY)$/i.test(k)).sort(), ['CODEX_NON_INTERACTIVE', 'NATSU_PWSH_EXE']);
  assert.strictEqual(K.INSTALL_PS.includes('CODEX_NON_INTERACTIVE'), false, '問いの印を命令の字に入れた');
  // 照らし: 絶対の場所の .exe で、制御の字や引用符が無いものだけ。無い・おかしいなら台本を動かさない（no-pwsh）
  for (const bad of ['', 'pwsh.exe', 'C:\\x\\pwsh.cmd', 'C:\\x\\pwsh.exe\r\nC:\\evil.exe', 'C:\\a"b\\pwsh.exe', 'C:\\x\\pwsh.exe ', undefined]) {
    assert.deepStrictEqual(K.windowLaunch('install', { env, platform: 'win32', pwsh: bad }), { ok: false, code: 'no-pwsh' }, JSON.stringify(bad));
  }
  // ログインの窓は今までどおり（PowerShell 7 も問いの印も使わない）
  const G = K.windowLaunch('login', { exe: 'C:\\c\\codex.exe', env: { SystemRoot: 'C:\\Windows' }, platform: 'win32', pwsh: PWSH });
  assert.strictEqual(outerOf(G), K.LOGIN_PS);
  assert.strictEqual('NATSU_PWSH_EXE' in G.env || 'CODEX_NON_INTERACTIVE' in G.env, false);
  assert.deepStrictEqual(K.windowLaunch('install', { env, platform: 'linux', pwsh: PWSH }), { ok: false, code: 'unsupported' });
});

test('CY-1・cy-pwsh-find（RF2211-1）: PowerShell 7 は決まった場所（32 ビットなら ProgramW6432）→ winget・Store の別名（lstat で見る）→ PATH の順に探す。照らせない場所は飛ばす', () => {
  const K = X();
  const PF = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
  const ALIAS = 'C:\\Users\\u\\AppData\\Local\\Microsoft\\WindowsApps\\pwsh.exe';
  const ONPATH = 'D:\\tools\\pwsh\\pwsh.exe';
  const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local', Path: 'tools;D:\\tools\\pwsh;C:\\Windows' };
  const find = (files, e = env, dirs) => K.findPwsh({ env: e, platform: 'win32', lstat: statOf(new Set(files), dirs) });
  assert.deepStrictEqual(find([PF, ALIAS, ONPATH]), { ok: true, exe: PF });
  assert.deepStrictEqual(find([ALIAS, ONPATH]), { ok: true, exe: ALIAS });
  assert.deepStrictEqual(find([ONPATH]), { ok: true, exe: ONPATH });
  assert.deepStrictEqual(find([]), { ok: false, code: 'no-pwsh' });
  // NaTsu が 32 ビットで動くと ProgramFiles は (x86) を指す。64 ビットの Program Files は ProgramW6432
  assert.deepStrictEqual(find([PF], { ProgramFiles: 'C:\\Program Files (x86)', ProgramW6432: 'C:\\Program Files' }), { ok: true, exe: PF });
  // 環境の変数の名前の大小を問わない（Windows）
  assert.deepStrictEqual(find([ALIAS], { localappdata: 'C:\\Users\\u\\AppData\\Local' }), { ok: true, exe: ALIAS });
  // 相対の PATH の中（tools\pwsh.exe）・フォルダ・LOCALAPPDATA の無い PC は飛ばす
  assert.deepStrictEqual(find(['tools\\pwsh.exe']), { ok: false, code: 'no-pwsh' });
  assert.deepStrictEqual(find([], env, new Set([PF])), { ok: false, code: 'no-pwsh' });
  assert.deepStrictEqual(find([ALIAS], { Path: 'C:\\Windows' }), { ok: false, code: 'no-pwsh' });
  // 引用符や制御の字の入った場所は窓に渡せないので飛ばす
  assert.deepStrictEqual(find(['C:\\a"b\\pwsh.exe', ONPATH], { Path: 'C:\\a"b;D:\\tools\\pwsh' }), { ok: true, exe: ONPATH });
  // 別名は fs.existsSync が「無い」と答えることがある: 既定は lstat（stat を辿らない）で見る
  const lstatCalls = [];
  K.findPwsh({ env, platform: 'win32', lstat: (p) => { lstatCalls.push(p); return statOf(new Set([ALIAS]))(p); }, exists: () => false });
  assert.ok(lstatCalls.includes(ALIAS), JSON.stringify(lstatCalls));
  assert.deepStrictEqual(K.findPwsh({ env, platform: 'linux', lstat: statOf(new Set([PF])) }), { ok: false, code: 'no-pwsh' });
});

// ---------------------------------------------------------------- 決めたこと 2: 入れた codex.exe を見つける
test('CY-2・cy-default-dir・cy-install-dir（RF2211-3）: findCodex は PATH の後に、台本の既定の置き場所と CODEX_INSTALL_DIR の codex.exe を探す（起動し直さなくても見つける）', () => {
  const K = X();
  const DEF = 'C:\\Users\\u\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe';
  const env = { Path: 'C:\\Windows;C:\\npm', USERPROFILE: 'C:\\Users\\u', LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' };
  const find = (files, e = env) => K.findCodex({ env: e, platform: 'win32', exists: (p) => new Set(files).has(p) });
  assert.deepStrictEqual(find([DEF]), { ok: true, cmd: DEF });
  // PATH の codex.exe が先
  assert.deepStrictEqual(find(['C:\\npm\\codex.exe', DEF]), { ok: true, cmd: 'C:\\npm\\codex.exe' });
  // npm の codex.cmd が PATH にあっても、台本で入れた codex.exe を使う（codex.exe があれば cmd-only にしない今の決まり）
  assert.deepStrictEqual(find(['C:\\npm\\codex.cmd', DEF]), { ok: true, cmd: DEF });
  assert.deepStrictEqual(find(['C:\\npm\\codex.cmd']), { ok: false, code: 'cmd-only' });
  // CODEX_INSTALL_DIR（台本の置き場所を変える変数）
  const IN = 'D:\\apps\\codex\\codex.exe';
  assert.deepStrictEqual(find([IN], { ...env, CODEX_INSTALL_DIR: 'D:\\apps\\codex' }), { ok: true, cmd: IN });
  assert.deepStrictEqual(find([IN], env), { ok: false, code: 'not-found' });
  // 相対の CODEX_INSTALL_DIR は NaTsu の作業フォルダからになるので見ない。LOCALAPPDATA が無ければ飛ばす
  assert.deepStrictEqual(find(['apps\\codex.exe'], { ...env, CODEX_INSTALL_DIR: 'apps' }), { ok: false, code: 'not-found' });
  assert.deepStrictEqual(find([DEF], { Path: 'C:\\Windows' }), { ok: false, code: 'not-found' });
  // 手で場所を入れた人は今までどおり、その場所だけ
  assert.deepStrictEqual(K.findCodex({ configured: 'D:\\none.exe', env, platform: 'win32', exists: (p) => p === DEF }), { ok: false, code: 'not-found' });
});

// ---------------------------------------------------------------- 決めたこと 3・9: 窓の中の次の手
test('CY-3・cy-finally・cy-catch-error・cy-cl-finally・cy-cl-catch-error（RF2211-2）: 入れる命令は try／catch／finally で包む。止まったら元の誤り（$_）と次の手、どちらでも最後に「閉じてください」。厳しい形の下でも動く字だけ', () => {
  for (const [K, want, cmd] of [[X(), CODEX_INSTALL_PS, 'irm https://chatgpt.com/codex/install.ps1 | iex'], [C(), CLAUDE_INSTALL_PS, 'irm https://claude.ai/install.ps1 | iex']]) {
    assert.strictEqual(K.INSTALL_PS, want);
    assert.strictEqual(K.INSTALL_PS.split(`; ${cmd} }`).length, 2, '入れる命令がちょうど1回でない');
    // 変数は $_（catch の中の誤り）だけ（Set-StrictMode -Version Latest の台本が範囲に残っても止まらない）
    assert.deepStrictEqual([...new Set(K.INSTALL_PS.match(/\$\w*/g))], ['$_']);
    const [, tryPart, catchPart, finallyPart] = /^try \{(.*)\} catch \{(.*)\} finally \{(.*)\}$/.exec(K.INSTALL_PS) || [];
    assert.ok(tryPart && tryPart.includes(cmd), K.INSTALL_PS);
    assert.ok(catchPart.includes('Write-Host ($_ | Out-String) -ForegroundColor Red'), '元の誤りを出さない');
    assert.ok(catchPart.includes('上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。'));
    assert.strictEqual(/台本/.test(K.INSTALL_PS), false, '「台本が止まった」と書いた（つながらないときにも合わない）');
    assert.ok(finallyPart.endsWith("Write-Host 'NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。' "), finallyPart);
  }
  // Claude Code の入れ方の命令と PowerShell の版は今のまま（5.1 の窓）
  const L = C().windowLaunch('install', { env: { SystemRoot: 'C:\\Windows' }, platform: 'win32' });
  assert.match(outerOf(L), /^\$ErrorActionPreference = 'Stop'; \$p = Start-Process -FilePath \(Join-Path \$PSHOME 'powershell\.exe'\) -ArgumentList '-NoProfile','-NoExit','-EncodedCommand','[A-Za-z0-9+/=]+' -PassThru; \$p\.WaitForExit\(\)$/);
  assert.strictEqual(innerOf(outerOf(L)), CLAUDE_INSTALL_PS);
});

// ---------------------------------------------------------------- 決めたこと 4・9: 30 分で待つのをやめない
const heldKid = (log) => () => {
  const k = new EventEmitter();
  k.pid = 4242; k.stdout = new EventEmitter(); k.stderr = new EventEmitter();
  k.stdin = { on: () => {}, end: () => {} };
  k.kill = () => { log.kills += 1; };
  log.kid = k;
  return k;
};
test('CY-4・cy-no-timeout-release・cy-cl-no-timeout-release: 窓を待つのに時間の限りを置かない（30 分を過ぎても、一日たっても「開いている」。閉じたら closed）。PowerShell 7 が無ければ窓を開かない', T, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = { SystemRoot: 'C:\\Windows', Path: 'C:\\x' };
  for (const [name, open, o] of [['codex', X().codexOpenWindow, { kind: 'install', pwsh: PWSH }], ['codex-login', X().codexOpenWindow, { kind: 'login', exe: 'C:\\c\\codex.exe' }],
    ['claude', C().claudeOpenWindow, { kind: 'install' }], ['claude-login', C().claudeOpenWindow, { kind: 'login', exe: 'C:\\c\\claude.exe' }]]) {
    const log = { kills: 0, kid: null };
    let done = null;
    const p = open({ ...o, env, platform: 'win32', spawn: heldKid(log) }).then((r) => { done = r; });
    for (const ms of [30 * 60 * 1000, 60 * 1000, 24 * 60 * 60 * 1000]) {
      t.mock.timers.tick(ms);
      await new Promise((r) => setImmediate(r));
    }
    assert.strictEqual(done, null, `${name}: 時間で待つのをやめた`);
    assert.strictEqual(log.kills, 0, `${name}: 窓を開く PowerShell を止めた`);
    log.kid.emit('close', 0);
    await p;
    assert.deepStrictEqual(done, { ok: true, code: 'closed' }, name);
  }
  // PowerShell 7 が無い（main が探して見つからなかった）: 子を起こさずに no-pwsh
  let spawned = 0;
  assert.deepStrictEqual(await X().codexOpenWindow({ kind: 'install', env, platform: 'win32', spawn: () => { spawned += 1; return heldKid({ kills: 0 })(); } }), { ok: false, code: 'no-pwsh' });
  assert.strictEqual(spawned, 0);
  assert.strictEqual('OPEN_TIMEOUT_MS' in X() || 'OPEN_TIMEOUT_MS' in C(), false, '窓を待つ時間の限りが残っている');
});

// ---------------------------------------------------------------- main（偽の Electron の上で main.js を動かす）
test('CY-1・CY-4・cy-no-pwsh-run・cy-busy-state・cy-busy-leak・cy-closed-event・cy-noninteractive（RF2211-1・RF2211-6）: PowerShell 7 が無ければ窓を開かずに案内。開いている間は status の口の答えに windowOpen、閉じた後の確かめの答えには入れない。閉じたら codex:window-closed', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=codex-window-open']);
  // PowerShell 7 が無い: 台本を動かさない（5.1 にも回さない）。案内の字
  assert.deepStrictEqual(o.noPwsh, { ok: false, code: 'no-pwsh', message: NO_PWSH });
  assert.strictEqual(o.launchesAfterNoPwsh, 0, 'PowerShell 7 が無いのに窓を開いた');
  assert.strictEqual(o.statusAfterNoPwsh.windowOpen, undefined);
  assert.ok(o.engineLog.includes('ChatGPT（Codex）の窓: install → no-pwsh'), o.engineLog.filter((l) => l.includes('窓')).join('\n'));
  // 開いた窓: PowerShell 7 の場所と問いの印は環境の変数
  assert.strictEqual(o.opened, true);
  const L = o.launches[0];
  assert.strictEqual(L.pwshExe, PWSH);
  assert.strictEqual(L.nonInteractive, '1');
  assert.strictEqual(L.codexExe, '');
  assert.match(outerOf(L), /Start-Process -FilePath \$env:NATSU_PWSH_EXE /);
  assert.strictEqual(innerOf(outerOf(L)), CODEX_INSTALL_PS);
  // 開いている間: 口の答えに windowOpen（どの窓か）。2つ目は busy。知らせはまだ
  assert.strictEqual(o.statusOpen.windowOpen, 'install');
  assert.strictEqual(o.statusOpen.found, true);
  assert.strictEqual(o.busy.code, 'busy');
  assert.strictEqual(o.closedWhileOpen, o.closedBefore, '閉じる前に知らせた');
  // 閉じた: 確かめ直しの答えに windowOpen は無い（画面がボタンを戻せる: RF2211-6）。閉じた知らせを1つ
  assert.deepStrictEqual(o.install, { ok: true, status: { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' } });
  assert.strictEqual(o.closedAfter, o.closedBefore + 1, '閉じた知らせが無い');
  assert.strictEqual(o.statusAfter.windowOpen, undefined, '閉じた後も開いていると答えた');
  // ログインの窓も同じ（どの窓かを答える）
  assert.strictEqual(o.statusLogin.windowOpen, 'login');
  assert.strictEqual(o.login.ok, true);
  assert.strictEqual(o.login.status.windowOpen, undefined);
  assert.strictEqual(o.statusAfterLogin.windowOpen, undefined);
  assert.strictEqual(o.launches[1].nonInteractive, '', 'ログインの窓に問いの印を渡した');
  assert.strictEqual(o.launches[1].pwshExe, '');
  assert.ok(o.launches.every((x) => x.kills === 0 && x.openaiKeys.length === 0 && x.shell === false));
});

test('CY-4・cy-cl-busy-state・cy-cl-busy-leak・cy-cl-closed-event（決めたこと 9）: Claude Code の窓も、開いている間は status の口の答えに windowOpen、閉じた後の確かめの答えには入れない。閉じたら claude:window-closed', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=claude-window-open']);
  assert.strictEqual(o.opened, true);
  assert.strictEqual(innerOf(outerOf(o.launches[0])), CLAUDE_INSTALL_PS);
  assert.strictEqual(o.statusOpen.windowOpen, 'install');
  assert.strictEqual(o.busy.code, 'busy');
  assert.strictEqual(o.closedWhileOpen, o.closedBefore);
  assert.deepStrictEqual(o.install, { ok: true, status: { ok: true, found: true, cmdOnly: false, method: 'claude.ai', message: '' } });
  assert.strictEqual(o.closedAfter, o.closedBefore + 1, '閉じた知らせが無い');
  assert.strictEqual(o.statusAfter.windowOpen, undefined);
  assert.strictEqual(o.statusLogin.windowOpen, 'login');
  assert.strictEqual(o.login.status.windowOpen, undefined);
  assert.strictEqual(o.login.status.verified, true);
  assert.strictEqual(o.statusAfterLogin.windowOpen, undefined);
  assert.ok(o.launches.every((x) => x.kills === 0 && x.billingKeys.length === 0 && x.nonInteractive === '' && x.pwshExe === ''));
});

// ---------------------------------------------------------------- 画面（設定の「要約」の行）
const sim = async (ai, returns) => {
  const { load, RETURNS } = require('./helpers/simrun.js');
  const l = await load(APP, { returns: { getSettings: () => ({ ...RETURNS.getSettings(), summaryAi: ai, codexExe: '' }), ...returns } });
  await l.drain();
  return l;
};
// 設定を閉じて開き直す（開くたびに選んだ AI の状態を聞き直す: openSettings）
const reopen = (l) => { l.byId.get('setClose').dispatchEvent({ type: 'click' }); l.byId.get('tabBtnSettings').dispatchEvent({ type: 'click' }); };
const btnState = (l, ids) => ids.map((id) => l.byId.get(id).disabled === true).join(',');
const ROWS = {
  codex: { ai: 'codex', state: 'codexState', ids: ['codexTest', 'codexLogin', 'codexInstall'], status: 'codexStatus', install: 'codexInstall', login: 'codexLogin', closed: 'onCodexWindowClosed', wait: CODEX_WAIT,
    missing: { ok: true, found: false, cmdOnly: false, method: '', message: 'ChatGPT（Codex）が見つかりません。' }, ok: { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' }, okText: 'ChatGPT（Codex）：ログイン済み', verifiedText: 'ChatGPT（Codex）：使えます（確かめました）' },
  claude: { ai: 'claude', state: 'claudeState', ids: ['claudeTest', 'claudeLogin', 'claudeInstall'], status: 'claudeStatus', install: 'claudeInstall', login: 'claudeLogin', closed: 'onClaudeWindowClosed', wait: CLAUDE_WAIT,
    missing: { ok: true, found: false, cmdOnly: false, method: '', message: 'Claude Code が見つかりません。' }, ok: { ok: true, found: true, cmdOnly: false, method: 'claude.ai', message: '' }, okText: 'ログイン済み（claude.ai）', verifiedText: 'ログイン済み（確かめ済み）' },
};
for (const [name, R] of Object.entries(ROWS)) {
  const ids = R.ids;
  test(`CY-4・cy-ui-open・cy-ui-closed・cy-cl-ui-open・cy-cl-ui-closed（RF2211-4・RF2211-7）: ${name} の行。開き直した画面は、窓が開いていると分かったら待つ字とボタンの止まりを出し、閉じた知らせで確かめ直してボタンを戻す`, T, async () => {
    let answer = { ...R.missing, windowOpen: 'install' };
    const l = await sim(R.ai, { [R.status]: () => answer });
    assert.strictEqual(l.byId.get(R.state).textContent, R.wait.install);
    assert.strictEqual(l.byId.get(R.state).className, 'eng-state');
    assert.strictEqual(btnState(l, ids), 'true,true,true', '開いている間にボタンが押せる');
    const before = l.called(R.status).length;
    answer = { ...R.missing };
    assert.ok(l.fire(R.closed) >= 1, '閉じた知らせを受けていない');
    await l.drain();
    assert.strictEqual(l.called(R.status).length, before + 1, '閉じた知らせで確かめ直さない');
    assert.strictEqual(l.byId.get(R.state).textContent, R.missing.message);
    assert.strictEqual(btnState(l, ids), 'false,false,false', '閉じた後にボタンが戻らない');
    assert.strictEqual(l.byId.get(R.install).hidden, false);
    // ログインの窓が開いていればログインの待つ字
    answer = { ...R.ok, windowOpen: 'login' };
    l.fire(R.closed);
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, R.wait.login);
    assert.strictEqual(btnState(l, ids), 'true,true,true');
    // 知らない値は「開いている」と読まない
    answer = { ...R.ok, windowOpen: 'evil' };
    l.fire(R.closed);
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, R.okText);
    assert.strictEqual(btnState(l, ids), 'false,false,false');
    assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  });

  test(`CY-4・cy-ui-own・cy-cl-ui-own（RF2211-4）: ${name} の行。自分で開いた窓を待つ間は、確かめ直しの答えでも待つ字とボタンの止まりのまま。閉じた知らせは自分の答えに任せる（確かめ済みの字を上書きしない）。待つ字は「${BACK}」で終わる`, T, async () => {
    let release;
    let status = { ...R.ok };
    const l = await sim(R.ai, { [R.status]: () => status, [R.login]: () => new Promise((r) => { release = r; }) });
    assert.strictEqual(btnState(l, ids), 'false,false,false');
    l.byId.get(R.login).dispatchEvent({ type: 'click' });
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, R.wait.login);
    assert.ok(R.wait.login.endsWith(BACK) && R.wait.install.endsWith(BACK));
    assert.strictEqual(btnState(l, ids), 'true,true,true');
    // 待つ間に確かめ直した（設定を開き直した）答え: 開いている印があっても無くても、待つ字とボタンの止まりのまま
    for (const s of [{ ...R.ok, windowOpen: 'login' }, { ...R.ok }]) {
      status = s;
      const asked = l.called(R.status).length;
      reopen(l);
      await l.drain();
      assert.ok(l.called(R.status).length > asked, '開き直しても確かめ直していない（この試しが空振り）');
      assert.strictEqual(l.byId.get(R.state).textContent, R.wait.login, JSON.stringify(s));
      assert.strictEqual(btnState(l, ids), 'true,true,true', JSON.stringify(s));
    }
    // main は閉じた知らせを答えより先に送る。この画面は自分の答えを待っているので、確かめ直さない
    status = { ...R.ok };
    const before = l.called(R.status).length;
    l.fire(R.closed);
    await l.drain();
    assert.strictEqual(l.called(R.status).length, before, '自分の答えを待っているのに確かめ直した');
    release({ ok: true, status: { ...R.ok, verified: true } });
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, R.verifiedText);
    assert.strictEqual(btnState(l, ids), 'false,false,false');
    // 断られた（PowerShell 7 が無いなど）: main の字を出してボタンを戻す
    l.byId.get(R.login).dispatchEvent({ type: 'click' });
    await l.drain();
    release({ ok: false, code: 'no-pwsh', message: NO_PWSH });
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, NO_PWSH);
    assert.strictEqual(l.byId.get(R.state).className, 'eng-state ng');
    assert.strictEqual(btnState(l, ids), 'false,false,false');
    assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  });
}

test('CY-4: ［…を入れる］を押すと入れる窓の待つ字（Codex は PowerShell 7 の窓）。preload に閉じた知らせの受け口がある', T, async () => {
  for (const R of Object.values(ROWS)) {
    let release;
    const l = await sim(R.ai, { [R.status]: () => ({ ...R.missing }), [R.install]: () => new Promise((r) => { release = r; }) });
    l.byId.get(R.install).dispatchEvent({ type: 'click' });
    await l.drain();
    assert.strictEqual(l.byId.get(R.state).textContent, R.wait.install);
    assert.strictEqual(btnState(l, R.ids), 'true,true,true');
    release({ ok: true, status: { ...R.missing } });
    await l.drain();
    assert.strictEqual(btnState(l, R.ids), 'false,false,false');
    assert.ok(l.apis.koeApp.includes(R.closed), `preload に ${R.closed} が無い`);
  }
  const preload = require('node:fs').readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
  assert.ok(preload.includes("onCodexWindowClosed: (cb) => ipcRenderer.on('codex:window-closed', () => cb()),"));
  assert.ok(preload.includes("onClaudeWindowClosed: (cb) => ipcRenderer.on('claude:window-closed', () => cb()),"));
});

// ---------------------------------------------------------------- AQ2211-8: 押す前の字も PowerShell 7
// 持ち主の答え（2026-12-12）「「PowerShell 7 の窓で…（PowerShell 7 が要ります）」に直す（おすすめ）」で足した。
// 設定の「見つかりません」の字（main の CODEX_STATUS_TEXT['not-found']）と、要約の欄の文（MESSAGES['not-found']・MESSAGES['cmd-only']）を、
// 押した後の待つ字（「PowerShell 7 の窓で…」）とヘルプ・INSTALL にそろえる。Claude Code の字は変えない（Claude Code の入れ方は PowerShell 7 に頼らない）
const CX_CMD = '`irm https://chatgpt.com/codex/install.ps1 | iex`';
test('CY-8・cy-ps7-msg-nf・cy-ps7-msg-cmd（AQ2211-8）: 要約の欄の「見つからない」「codex.cmd しか無い」の文は「PowerShell 7 の窓で … を実行します。PowerShell 7 が要ります」。Claude Code の文は今のまま', T, () => {
  const K = X();
  assert.strictEqual(K.codexMessage({ code: 'not-found' }),
    `ChatGPT（Codex）が見つからないため、要約を作れませんでした。［設定］→［要約］の［ChatGPT（Codex）を入れる］で入れ（PowerShell 7 の窓で ${CX_CMD} を実行します。PowerShell 7 が要ります）、［ChatGPT（Codex）にログイン］でログインしてから、［要約を生成］を押してください。`);
  assert.strictEqual(K.codexMessage({ code: 'cmd-only' }),
    `ChatGPT（Codex）が \`codex.cmd\` の形（npm で入れたものなど）でしか見つからないため、NaTsu から呼べません。［設定］→［要約］の［ChatGPT（Codex）を入れる］で入れ直すか（PowerShell 7 の窓で ${CX_CMD} を実行します。PowerShell 7 が要ります）、「ChatGPT（Codex）の場所」に \`codex.exe\` を指定してから、［要約を生成］を押してください。`);
  const L = C();
  for (const code of ['not-found', 'cmd-only']) {
    const m = L.claudeMessage({ code });
    assert.ok(m.includes('（PowerShell の窓で `irm https://claude.ai/install.ps1 | iex` を実行します）') && !m.includes('PowerShell 7'), `Claude Code の ${code} の文を変えた: ${m}`);
  }
});

test('CY-8・cy-ps7-status（AQ2211-8）: 設定の「見つかりません」の字は「PowerShell 7 の窓で … を実行します（PowerShell 7 が要ります）」', { timeout: sceneTimeout(30000) }, async () => {
  const o = await run(['text', '--json-scene=codex-status']);
  assert.strictEqual(o.missing.found, false);
  assert.strictEqual(o.missing.message,
    `ChatGPT（Codex）が見つかりません。［ChatGPT（Codex）を入れる］を押すと、PowerShell 7 の窓で OpenAI の公式の入れ方（${CX_CMD}）を実行します（PowerShell 7 が要ります）。入れ終わったら［ChatGPT（Codex）にログイン］を押してください。`
    + '「ChatGPT（Codex）の場所」に入れたファイルが見つからないときは、場所を空にすると自動で探します。');
});
