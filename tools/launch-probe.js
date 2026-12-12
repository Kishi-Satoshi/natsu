#!/usr/bin/env node
'use strict';
// launch-probe.js — 詰めた NaTsu.exe を、ELECTRON_RUN_AS_NODE の無い MCP の登録と同じ形（exe に server.js を渡し、窓のあるアプリとして）で起こし、
// 起動の守りで何もせずに終わることを確かめる煙テスト（0.22.2 Task L。計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・M2・RF2212-12）。
//
//   node tools/launch-probe.js --exe <NaTsu.exe> --script <resources\app\src\mcp\server.js>
//
// 子の環境は今の環境から ELECTRON_RUN_AS_NODE を外し（大文字と小文字に関わらず）、形の古い登録と同じに印 NATSU_MCP=1 を足す。
// 15 秒の中で 0 で終わること・標準出力が空であること・%APPDATA%\natsu\engine.log の「mcp-stray」の行が、起こす前よりちょうど1つ増えたことを見る。
// userData を一時フォルダに移す口は使わない（NaTsu に口が無い）。CI の機械は毎回新しいので、前と後の数の差で見る。
// 全部 OK なら終了コード 0・どれか NG なら 1・使い方の誤り（引数・APPDATA が無い）は 2。標準エラーは見ない。

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const WAIT_MS = 15000;
const STRAY_MARK = 'mcp-stray';
const USAGE = '使い方: node tools/launch-probe.js --exe <NaTsu.exe> --script <resources/app/src/mcp/server.js>（%APPDATA% が要る）';

const argOf = (argv, name) => { const i = argv.indexOf(name); return i >= 0 && typeof argv[i + 1] === 'string' ? argv[i + 1] : ''; };

// NaTsu の userData（Electron の appData の下の natsu）の engine.log。APPDATA が無ければ ''
function logFileOf(env) {
  return env && typeof env.APPDATA === 'string' && env.APPDATA ? path.join(env.APPDATA, 'natsu', 'engine.log') : '';
}
// mcp-stray の行の数（ファイルが無ければ 0）
function countStray(text) {
  return String(text || '').split('\n').filter((l) => l.includes(STRAY_MARK)).length;
}
const readCount = (file) => { try { return countStray(fs.readFileSync(file, 'utf8')); } catch (_) { return 0; } };
// 子の環境: ELECTRON_RUN_AS_NODE を外し（Windows の環境の変数は大文字と小文字を区別しない）、印 NATSU_MCP=1 を足す。元の環境は変えない
function childEnv(env) {
  const out = {};
  for (const [k, v] of Object.entries(env || {})) if (k.toUpperCase() !== 'ELECTRON_RUN_AS_NODE') out[k] = v;
  out.NATSU_MCP = '1';
  return out;
}
// NG の理由の並び（空なら OK）
function verdict({ code, timedOut, stdout, before, after }) {
  const problems = [];
  if (timedOut) problems.push(`時間切れ（${WAIT_MS / 1000} 秒の中で終わらない。窓のあるアプリとして動き続けた見込み）`);
  else if (code !== 0) problems.push(`終了コード ${code}`);
  // 空白と改行だけは空と見る（Windows の本物の NaTsu.exe は、終わるときに改行 1 つ（\r\n）を出す。2026-12-12 の CI で見た。
  // 中身のある字は MCP の客の読みを乱すので NG）。空でないときは、何が出たかを短く見せる（CI の記録だけ。120 字まで）
  if (String(stdout || '').trim() !== '') problems.push(`標準出力が空でない: ${JSON.stringify(String(stdout).slice(0, 120))}`);
  const added = after - before;
  if (added !== 1) problems.push(`engine.log の mcp-stray の行が ${added} 増えた（ちょうど 1 のはず）`);
  return problems;
}

// 1回起こして決める → { ok, problems, code, added }
function probe({ exe, script, env = process.env, timeoutMs = WAIT_MS, spawnFn = spawn }) {
  const logFile = logFileOf(env);
  const before = readCount(logFile);
  return new Promise((resolve) => {
    let stdout = '';
    let timedOut = false;
    let done = false;
    const proc = spawnFn(exe, [script], { env: childEnv(env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const after = readCount(logFile);
      const problems = verdict({ code, timedOut, stdout, before, after });
      resolve({ ok: problems.length === 0, problems, code, added: after - before });
    };
    const timer = setTimeout(() => { timedOut = true; try { proc.kill(); } catch (_) { /* noop */ } finish(null); }, timeoutMs);
    proc.stdout.on('data', (b) => { stdout += b.toString('utf8'); });
    proc.stderr.on('data', () => {});
    proc.on('error', (e) => finish(`起こせない（${e && e.code}）`));
    proc.on('close', (code) => finish(code));
  });
}

async function main(argv) {
  const exe = argOf(argv, '--exe');
  const script = argOf(argv, '--script');
  if (!exe || !script || !logFileOf(process.env)) { console.error(USAGE); return 2; }
  const r = await probe({ exe: path.resolve(exe), script: path.resolve(script) });
  const what = '窓のある形で server.js 付きで起こすと、15 秒の中で 0 で終わり、標準出力は空で、engine.log の mcp-stray の行がちょうど1つ増える';
  console.log(r.ok ? `OK ${what}` : `NG ${what}（${r.problems.join('／')}）`);
  return r.ok ? 0 : 1;
}

module.exports = { WAIT_MS, STRAY_MARK, logFileOf, countStray, childEnv, verdict, probe };

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
