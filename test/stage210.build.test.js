/*
 * stage210.build.test.js — 0.21.0 BD-1（計画 docs/plans/2026-12-08-build.md の決めたこと 1〜3・F325〜F328）: どの build かを画面に出す。
 * リリースの2つの仕事（更新の zip とインストーラー）が src/build.json に commit の 40 文字を書き、main が頭の7文字を app:version の build で返し、
 * 画面が設定の左下と更新の欄の版の後ろに「（7文字）」を付ける。手元とテスト（build.json が無い）は今と同じ字。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir } = require('./helpers/wf-sim');
const { jobsOf, stepsOf } = require('./helpers/yml');
const lib = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHA = '3003e2f07d14a4c9b0b08dc600c1613791cdacb0';
const WRITE = path.join(ROOT, 'tools', 'write-build.js');
const writeBuild = (out, sha) => spawnSync(process.execPath, [WRITE, out], { env: { ...process.env, GITHUB_SHA: sha }, encoding: 'utf8' });

// BD-1「zip に入る」（F325）は、bash と zip で release.yml の段を走らせるので、Linux だけの test/stage210.build-flow.test.js に置いた（stage190.flow.test.js と同じ）

test('BD-1「インストーラーに入る」（F325）: installer の仕事は「インストーラーを作る」の前に、同じ if と bash で src/build.json を書く', () => {
  const st = stepsOf(jobsOf(read('.github/workflows/release.yml')).installer);
  const w = st.findIndex((s) => /node tools\/write-build\.js src\/build\.json/.test(s));
  const make = st.findIndex((s) => /npm run dist:installer/.test(s));
  assert.ok(w >= 0 && make > w, `印を書く段が「インストーラーを作る」の前に無い（${w}・${make}）`);
  assert.match(st[w], /^\s+if: steps\.exists\.outputs\.skip == 'false'$/m);
  assert.match(st[w], /^\s+shell: bash$/m);
});

test('BD-1「印を書く道具」（F326）: tools/write-build.js は GITHUB_SHA が 40 文字の小文字の16進のときだけ、BOM の無い {"commit":…} を書く。ほかは書かずに失敗', () => {
  const dir = tmpDir('bdw');
  const out = path.join(dir, 'a', 'build.json');
  const ok = writeBuild(out, SHA);
  assert.strictEqual(ok.status, 0, ok.stderr);
  const bytes = fs.readFileSync(out);
  assert.notStrictEqual(bytes[0], 0xef, 'BOM がある');
  assert.strictEqual(bytes.toString('utf8'), `{"commit":"${SHA}"}`);
  for (const bad of ['', SHA.slice(0, 39), SHA.toUpperCase(), `${SHA.slice(0, 39)}g`, `${SHA}0`]) {
    const o2 = path.join(dir, 'b', `${bad.length}-${Math.random()}.json`);
    const r = writeBuild(o2, bad);
    assert.notStrictEqual(r.status, 0, `形の違う ${JSON.stringify(bad)} で通った`);
    assert.ok(!fs.existsSync(o2), `形の違う ${JSON.stringify(bad)} で書いた`);
  }
});

test('BD-1「読む」（F326）: mainlib.buildMark は commit が 40 文字の小文字の16進のときだけ頭の7文字。無い・壊れた・BOM 付き・形の違いは空', () => {
  assert.strictEqual(lib.buildMark(`{"commit":"${SHA}"}`), '3003e2f');
  assert.strictEqual(lib.buildMark(`﻿{"commit":"${SHA}"}`), '3003e2f', 'BOM 付きを読めない');
  for (const bad of [null, undefined, '', '{', '[]', '{"commit":1}', `{"commit":"${SHA.slice(0, 39)}"}`, `{"commit":"${SHA.toUpperCase()}"}`, `{"commit":"${SHA}x"}`, '{"x":1}']) {
    assert.strictEqual(lib.buildMark(bad), '', JSON.stringify(bad));
  }
});

test('BD-1「main が返す」（F326）: main は起動で src/build.json を1回読み、app:version に build を足す', () => {
  const m = read('src/main.js');
  assert.match(m, /const BUILD_MARK = lib\.buildMark\(readBuildFile\(\)\);/);
  assert.match(m, /path\.join\(__dirname, 'build\.json'\)/);
  // 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 15・点検 L6・「意図して変えるテスト」）で意図して変えた: 答えに win（Windows か）を足した
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R3）で意図して変えた: 答えに最後に送った報告の行（reportLast）を足した
  // 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.md）で意図して変えた: 答えに注意書きの全文（notice）を足した
  assert.match(m, /ipcMain\.handle\('app:version', \(\) => \(\{ version: app\.getVersion\(\), repo: updater\.REPO, build: BUILD_MARK, win: process\.platform === 'win32', reportLast: reportLastNow\(\), notice: APP_NOTICE \}\)\);/);
});

test('BD-1「リポジトリに入らない」（F328）: .gitignore に /src/build.json があり、package.json の build.files は src/**/* で build.json を含む', () => {
  assert.ok(read('.gitignore').split(/\r?\n/).includes('/src/build.json'), '.gitignore に /src/build.json が無い');
  const files = JSON.parse(read('package.json')).build.files;
  assert.ok(files.includes('src/**/*'), JSON.stringify(files));
});
