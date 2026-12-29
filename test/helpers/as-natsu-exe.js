'use strict';
// 今走っている実行ファイルを、名前だけ NaTsu.exe にして dir に置く（中継と mcp-probe のテストの偽の入れ先）。
// Electron の Node で回すとき（CI の electron-smoke）は、exe の横の DLL・icudtl.dat などが無いと起動できないので、同じフォルダのファイルも一緒に置く。
// そのときはリンクでなく写す: Windows の fs.rmSync は、走っている Electron（テストを回している側）が読み込んでいる DLL のリンクを消せず、後片付けが EPERM になる（unlinkSync なら消せる。CI の Windows で両方の形を比べた）
const fs = require('node:fs');
const path = require('node:path');

function put(from, to) {
  if (!process.versions.electron) { try { fs.linkSync(from, to); return; } catch (_) { /* 別のドライブなど。写す */ } }
  fs.copyFileSync(from, to); fs.chmodSync(to, 0o755);
}
function asNatsuExe(dir) {
  const exe = path.join(dir, 'NaTsu.exe');
  put(process.execPath, exe);
  if (process.versions.electron) {
    const home = path.dirname(process.execPath);
    for (const e of fs.readdirSync(home, { withFileTypes: true })) {
      if (e.isFile() && e.name !== path.basename(process.execPath)) put(path.join(home, e.name), path.join(dir, e.name));
    }
  }
  return exe;
}
module.exports = { asNatsuExe };
