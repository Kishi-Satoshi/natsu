#!/usr/bin/env node
'use strict';
// 0.21.0 BD-1（計画 docs/plans/2026-12-08-build.md の決めたこと 1・F325・F326）: リリースの仕事が、配る物の src/build.json に今の commit を書く。
// 使い方: GITHUB_SHA=<40 文字> node tools/write-build.js <書く所>。GITHUB_SHA が 40 文字の小文字の16進でなければ、書かずに終了コード 1。
// 書くのは {"commit":"<40 文字>"} だけ（時刻は入れない）。BOM も改行も無い UTF-8
const fs = require('node:fs');
const path = require('node:path');

const sha = String(process.env.GITHUB_SHA || '');
const out = process.argv[2];
if (!out) { process.stderr.write('write-build: 書く所を渡してください\n'); process.exit(1); }
if (!/^[0-9a-f]{40}$/.test(sha)) { process.stderr.write(`write-build: GITHUB_SHA の形が違います（${JSON.stringify(sha)}）\n`); process.exit(1); }
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ commit: sha }), 'utf8');
process.stdout.write(`write-build: ${out} に ${sha} を書きました\n`);
