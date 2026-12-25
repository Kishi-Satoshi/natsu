/*
 * trial.js — 試し版の口（計画 docs/plans/2026-12-22-harassment-check-plan.md の決めたこと 22・23）
 *
 * ソースから、起動の引数 --hc-trial を付けて動かした時だけ開く。配った版（isPackaged が真）では何を付けても開かない。
 * 開く前に、ふだんの NaTsu と分けた置き場へ移す。main.js が、最初の記録と起動の鍵より前に1回だけ呼ぶ。
 * 移せない時は投げて起動を止める。ふだんの議事録を開いたまま、試し版として動かさないため。
 */
'use strict';

const path = require('path');

const FLAG = '--hc-trial';
const DIR = 'natsu-hc-trial';

/** → { on: 試し版として起動したか, open(): 今も使ってよいか } */
function enter({ app, argv, env, fs }) {
  if (app.isPackaged !== false || !argv.includes(FLAG)) return { on: false, open: () => false };
  const root = path.join(app.getPath('appData'), DIR);
  const local = path.join(root, 'local');
  fs.mkdirSync(local, { recursive: true });
  app.setPath('userData', root);
  app.setPath('sessionData', root);
  env.LOCALAPPDATA = local;                                   // 窓の覚え書きとエンジンの置き場は、ここを見る
  return { on: true, open: () => app.isPackaged === false && path.resolve(app.getPath('userData')) === path.resolve(root) };
}

module.exports = { enter, FLAG, DIR };
