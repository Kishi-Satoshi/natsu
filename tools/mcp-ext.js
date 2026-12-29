#!/usr/bin/env node
'use strict';
// Claude デスクトップの拡張機能のファイル src/mcp-ext/NaTsu.mcpb を書き出す（計画 docs/plans/2026-12-29-claude-ext.md のタスク 1）。
//
//   node tools/mcp-ext.js
//
// .mcpb は zip。無圧縮・時刻は固定で書くので、どの機械で作っても同じバイトになる（test/stage233.ext.test.js が、元と同じかを見る）。
// ロゴ src/mcp-ext/icon.png は tools/icon-render.js が書き出す。中継か manifest を直したら、版も上げる。
const fs = require('node:fs');
const path = require('node:path');
const { crc32 } = require('./png');

const ROOT = path.resolve(__dirname, '..');
const DIR = 'src/mcp-ext';
const OUT = path.join(ROOT, DIR, 'NaTsu.mcpb');
const ENTRIES = [['manifest.json', `${DIR}/manifest.json`], ['icon.png', `${DIR}/icon.png`], ['server/index.js', `${DIR}/index.js`]];
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 29;

function buildExt(root = ROOT) {
  const locals = [];
  const central = [];
  let off = 0;
  for (const [name, file] of ENTRIES) {
    const data = fs.readFileSync(path.join(root, file));
    const nm = Buffer.from(name, 'utf8');
    // 2つの見出しに共通の 26 バイト: 要る版・印（UTF-8）・方式 0・時刻・日付・CRC・大きさ2つ・名前の長さ・余りの長さ
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(DOS_DATE, 8); h.writeUInt32LE(crc32(data), 10);
    h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(nm.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, nm, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(off, 10);
    locals.push(local);
    central.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), h, tail, nm);
    off += local.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(ENTRIES.length, 8); end.writeUInt16LE(ENTRIES.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

module.exports = { buildExt, OUT, ENTRIES };

if (require.main === module) {
  fs.writeFileSync(OUT, buildExt());
  console.log(`${path.relative(ROOT, OUT)}: ${fs.statSync(OUT).size} バイト`);
}
