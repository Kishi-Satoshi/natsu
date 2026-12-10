'use strict';
// win-electron.js — 本物の Electron で動く Windows だけのテスト（test/stage140.win.test.js・test/stage150.win.test.js）を、走らせるか・抜けるか・赤にするかを決める。
// 0.22.0 AUDIT A6-12（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: 2つのテストは Windows でない・Electron の本体が無いときにファイルの頭で黙って抜ける
// （test.skip にしない: ci.yml は飛ばしたテストを Linux で 0 件・Windows で 1 件しか許さない）。そのため CI の electron-smoke のジョブで本体を見失っても
// 誰も気づけなかった。そのジョブの「テスト全部を Electron の Node でも回す」段は環境変数 NATSU_WIN_ELECTRON_TESTS=1 を付け、付いているときは抜けずに赤にする。
//   winElectronGate({ exe, platform, exists, env }) → { run: true } | { run: false, fail: '' }（黙って抜ける）| { run: false, fail: 理由 }（赤にする）
//   requireWinElectron(exe) … ファイルの頭で呼ぶ。走らせるなら真、黙って抜けるなら偽を返し、赤にするなら理由を投げる（node --test はそのファイルを赤にする）
const fs = require('node:fs');

const NEED_ENV = 'NATSU_WIN_ELECTRON_TESTS';

function winElectronGate({ exe, platform = process.platform, exists = fs.existsSync, env = process.env } = {}) {
  const need = Boolean(env) && env[NEED_ENV] === '1';
  let why = '';
  if (platform !== 'win32') why = `Windows でない（${platform}）`;
  else if (!exe || !exists(exe)) why = `Electron の本体が無い（${exe || '道なし'}）`;
  if (!why) return { run: true, fail: '' };
  return { run: false, fail: need ? `${NEED_ENV}=1 なのに、Windows の Electron のテストを走らせられない: ${why}` : '' };
}

function requireWinElectron(exe) {
  const g = winElectronGate({ exe });
  if (g.fail) throw new Error(g.fail);
  return g.run;
}

module.exports = { NEED_ENV, winElectronGate, requireWinElectron };
