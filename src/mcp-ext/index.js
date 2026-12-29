'use strict';
// Claude デスクトップの拡張機能「NaTsu」の入口（計画 docs/plans/2026-12-29-claude-ext.md の決めたこと 2・3）。
// この PC に入っている NaTsu の MCP のサーバー（src\mcp\server.js）を起こして、標準入出力を中継するだけ。道具も DB を読むコードも入れない
// （NaTsu を新しくすれば、拡張機能を入れ直さなくても道具も新しくなる）。このファイルは NaTsu.mcpb の中に入って、NaTsu の外で動く
// （NaTsu のほかのファイルを require できない）。直したら manifest.json と EXT_VERSION の版を上げ、node tools/mcp-ext.js で書き出し直す。
//  - NaTsu の場所は、NaTsu が書いた紙 natsu.mcp-app（exe・台本・DB のフォルダの3行）で知る。紙が無い・形や指す先が違うときは標準の入れ先を見る。
//  - 標準出力は MCP のメッセージだけ。知らせは標準エラーへ（パスを書かない）。
//  - ファイルを書かない（Microsoft Store 版の Claude の子が書く物は、別の場所に移されることがある: CF3）。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const EXT_VERSION = '1.0.0';
const PAPER = 'natsu.mcp-app';

const absOr = (v, other) => (typeof v === 'string' && path.isAbsolute(v) ? v : other);
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } };

// 使ってよい場所か: 3つとも絶対のパス・exe の名前が NaTsu.exe・台本の末尾が src\mcp\server.js・どちらも実在する
function usable(w) {
  if (!w || ![w.exe, w.script, w.data].every((p) => path.isAbsolute(p))) return false;
  if (path.basename(w.exe).toLowerCase() !== 'natsu.exe') return false;
  if (!w.script.endsWith(path.join(path.sep, 'src', 'mcp', 'server.js'))) return false;
  return isFile(w.exe) && isFile(w.script);
}

function findNatsu(env) {
  const home = os.homedir();
  const data = path.join(absOr(env.APPDATA, path.join(home, 'AppData', 'Roaming')), 'natsu', 'data');
  let text = '';
  try { text = fs.readFileSync(path.join(data, PAPER), 'utf8'); } catch (_) { text = ''; }
  const m = /^exe ([^\n]+)\nscript ([^\n]+)\ndata ([^\n]+)\n$/.exec(text);
  const paper = m ? { exe: m[1], script: m[2], data: m[3] } : null;
  if (usable(paper)) return paper;
  const root = path.join(absOr(env.LOCALAPPDATA, path.join(home, 'AppData', 'Local')), 'Programs', 'NaTsu');
  const usual = { exe: path.join(root, 'NaTsu.exe'), script: path.join(root, 'resources', 'app', 'src', 'mcp', 'server.js'), data };
  return usable(usual) ? usual : null;
}

function main() {
  const at = findNatsu(process.env);
  if (!at) {
    process.stderr.write('NaTsu が見つかりません。NaTsu を入れて一度起動してから、Claude デスクトップを起動し直してください。\n');
    process.exitCode = 1;
    return;
  }
  const child = spawn(at.exe, [at.script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_MCP_EXT: EXT_VERSION, NATSU_DATA_DIR: at.data },
    // 'inherit' にしない: Claude に付いてくる Node では、標準入出力が本物のパイプでないことがある
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  child.on('error', (e) => {
    process.stderr.write(`NaTsu を起動できませんでした（${e && e.code ? e.code : 'error'}）\n`);
    process.exit(1);
  });
  child.stdin.on('error', () => { /* 子が先に終わった */ });
  process.stdout.on('error', () => { child.kill(); });   // 親（Claude）が先に終わった
  // バイトのまま流す（塊の境で字を切らない）。詰まりは pipe が見る
  process.stdin.pipe(child.stdin);
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  // close は子の出力を読み終えてから来る。書きかけを出し切ってから終わる
  child.on('close', (code) => { process.stdout.write('', () => process.exit(code === null ? 1 : code)); });
}

main();
