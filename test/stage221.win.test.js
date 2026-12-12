/*
 * stage221.win.test.js — 0.22.1 の Windows だけの確かめ（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 5・RF2211-1・RF2211-2）
 * 入れる窓の中の命令の包み（src/codex-cli.js・src/claude-cli.js の INSTALL_PS と同じ try／catch／finally。入れる命令だけを、わざと止まる偽の台本に替える）を、
 * 本物の Windows PowerShell 5.1 と PowerShell 7 の両方で動かし、元の誤りと NaTsu の次の手と、最後の「閉じてください」が出ることを見る。
 * OpenAI・Anthropic の台本は動かさない（外の置き場所に CI が左右されないため）。偽の台本は公式の台本の頭と同じ形（Set-StrictMode -Version Latest と
 * $ErrorActionPreference = "Stop"）で、持ち主の PC と同じ「型はあるがプロパティが無い」誤り（PropertyNotFoundStrict）で止まる。
 * 窓は開かない（-NoExit を付けず、隠した子で動かして出力を読む）。PowerShell 7 の場所の見つけ方（findPwsh）も本物の環境で見る
 * （GitHub の Windows の機械には PowerShell 7 が入っている。CI で見つからなければ赤にする）。
 * Windows でないときは、ファイルの頭で抜ける（test.skip にしない。ci.yml は飛ばしたテストを Linux で 0 件しか許さない。stage180.win と同じ）。
 */
'use strict';
if (process.platform !== 'win32') return;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const X = require('../src/codex-cli');
const C = require('../src/claude-cli');
const T = { timeout: 120000 };
const CLOSE = 'NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。';
const FAKE_CMD = 'Get-Content -Raw -LiteralPath $env:NATSU_TEST_FAKE_INSTALL | iex';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-221-'));
test.after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* 片付け */ } });

const FAIL_PS1 = [
  'Set-StrictMode -Version Latest',
  '$ErrorActionPreference = "Stop"',
  'Write-Host "fake-install: non-interactive=$env:CODEX_NON_INTERACTIVE"',
  '$architecture = [System.Runtime.InteropServices.RuntimeInformation]::NoSuchArchitectureProperty',
  'Write-Host "fake-install: not reached"',
].join('\r\n');
const OK_PS1 = ['Set-StrictMode -Version Latest', '$ErrorActionPreference = "Stop"', 'Write-Host "fake-install: done"'].join('\r\n');

// 入れる命令（irm … | iex）を偽の台本を読む命令に替えた、同じ包み（命令はちょうど2か所: 見せる行と動かす所）
const wrapperOf = (K) => {
  assert.strictEqual(K.INSTALL_PS.split(K.INSTALL_CMD).length, 3, K.INSTALL_PS);
  return K.INSTALL_PS.split(K.INSTALL_CMD).join(FAKE_CMD);
};
// 出力を UTF-8 で読む（日本語の字を照らす）ための頭だけを足して、隠した子で動かす
const runPs = (exe, script, env) => {
  const full = `try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }; ${script}`;
  const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')],
    { env, encoding: 'utf8', timeout: 90000, windowsHide: true });
  assert.ok(!r.error, `${exe} を起こせない: ${r.error && r.error.message}`);
  // 照らすのは stdout（Write-Host）だけ。stderr（5.1 は出力を写すときに進み具合を CLIXML で書くことがある）は、赤のときに見せるだけ
  const out = String(r.stdout || '');
  return { out, lines: out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean), all: `${out}\n--- stderr ---\n${r.stderr || ''}` };
};
const shells = () => {
  const p = X.findPwsh();
  if (!p.ok && process.env.GITHUB_ACTIONS === 'true') assert.fail('CI の Windows の機械で PowerShell 7 が見つからない（findPwsh）');
  return [['PowerShell 5.1', C.powershellExe(process.env)], ...(p.ok ? [['PowerShell 7', p.exe]] : [])];
};

test('CY-5（決めたこと 5）: 本物の環境で PowerShell 7 を見つける（決まった場所か別名か PATH。照らしを通る絶対の場所の pwsh.exe）', T, () => {
  const p = X.findPwsh();
  if (!p.ok && process.env.GITHUB_ACTIONS !== 'true') return;   // 手元の PC に PowerShell 7 が無いときは見ない（CI では赤）
  assert.strictEqual(p.ok, true, JSON.stringify(p));
  assert.ok(path.win32.isAbsolute(p.exe) && /\\pwsh\.exe$/i.test(p.exe), p.exe);
  assert.strictEqual(fs.lstatSync(p.exe).isDirectory(), false);
  const L = X.windowLaunch('install', { env: process.env, platform: 'win32', pwsh: p.exe });
  assert.strictEqual(L.ok, true);
  assert.strictEqual(L.env.NATSU_PWSH_EXE, p.exe);
  const v = spawnSync(p.exe, ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.Major'], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  assert.ok(Number(String(v.stdout).trim()) >= 7, `PowerShell 7 でない: ${v.stdout} ${v.stderr}`);
});

test('CY-5・RF2211-2（決めたこと 3・8・9）: 包みは、止まる偽の台本で元の誤りと NaTsu の次の手と最後の「閉じてください」を出す（PowerShell 5.1 と 7 の両方。Codex と Claude Code の包み）', T, () => {
  const fail = path.join(tmp, 'fail.ps1');
  const ok = path.join(tmp, 'ok.ps1');
  fs.writeFileSync(fail, FAIL_PS1);
  fs.writeFileSync(ok, OK_PS1);
  const list = shells();
  for (const [shell, exe] of list) {
    for (const [name, K, failLine, env] of [
      ['Codex', X, 'NaTsu: ChatGPT（Codex）を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。',
        X.windowLaunch('install', { env: process.env, platform: 'win32', pwsh: 'C:\\p\\pwsh.exe' }).env],   // 窓に渡す環境（CODEX_NON_INTERACTIVE=1）
      ['Claude Code', C, 'NaTsu: Claude Code を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。', { ...process.env }],
    ]) {
      const where = `${shell}・${name}`;
      const { out, lines, all } = runPs(exe, wrapperOf(K), { ...env, NATSU_TEST_FAKE_INSTALL: fail });
      assert.ok(out.includes(`> ${FAKE_CMD}`), `${where}: 命令を頭に見せない\n${all}`);
      assert.ok(out.includes('NoSuchArchitectureProperty'), `${where}: 元の誤りが出ない\n${all}`);
      assert.ok(!out.includes('fake-install: not reached'), `${where}: 偽の台本が止まらなかった\n${all}`);
      assert.ok(out.includes(failLine), `${where}: 次の手が出ない\n${all}`);
      assert.strictEqual(lines[lines.length - 1], CLOSE, `${where}: 最後が「閉じてください」でない\n${all}`);
      if (name === 'Codex') assert.ok(out.includes('fake-install: non-interactive=1'), `${where}: CODEX_NON_INTERACTIVE が台本に届かない\n${all}`);
      // 通ったときは次の手を出さず、最後に「閉じてください」
      const good = runPs(exe, wrapperOf(K), { ...env, NATSU_TEST_FAKE_INSTALL: ok });
      assert.ok(good.out.includes('fake-install: done') && !good.out.includes(failLine), `${where}: 通ったのに次の手を出した\n${good.all}`);
      assert.strictEqual(good.lines[good.lines.length - 1], CLOSE, `${where}: 通ったときの最後が「閉じてください」でない\n${good.all}`);
    }
  }
  assert.ok(list.length === 2 || process.env.GITHUB_ACTIONS !== 'true', 'CI で PowerShell 7 の確かめをしていない');
});
