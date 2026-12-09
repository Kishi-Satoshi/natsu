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
const { runJob, tmpDir } = require('./helpers/wf-sim');
const { jobsOf, stepsOf } = require('./helpers/yml');
const lib = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHA = '3003e2f07d14a4c9b0b08dc600c1613791cdacb0';
const WRITE = path.join(ROOT, 'tools', 'write-build.js');
const writeBuild = (out, sha) => spawnSync(process.execPath, [WRITE, out], { env: { ...process.env, GITHUB_SHA: sha }, encoding: 'utf8' });

test('BD-1「zip に入る」（F325）: release の仕事の「配布zipを作る」は、zip の src/build.json に今の commit の 40 文字を書く', { timeout: 30000 }, () => {
  const dir = tmpDir('bd');
  const state = path.join(dir, 'state.json');
  fs.writeFileSync(state, JSON.stringify({ tokens: {}, repos: {}, log: [] }));
  const seed = (ws) => {
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(ws, 'package.json'));
    fs.cpSync(path.join(ROOT, 'src'), path.join(ws, 'src'), { recursive: true });
    fs.mkdirSync(path.join(ws, 'tools'));
    fs.copyFileSync(WRITE, path.join(ws, 'tools', 'write-build.js'));
  };
  const r = runJob({
    yml: read('.github/workflows/release.yml'), job: 'release', only: /^配布zipを作る$/, seed, dir, state, workEnv: { VER: '9.9.9' },
    github: { repository: 'o/src', sha: SHA, ref: 'refs/heads/release/natsu-v9.9.9', ref_name: 'release/natsu-v9.9.9', event_name: 'push', run_id: 1, run_attempt: 1, token: 't' },
  });
  assert.ok(r.ok, r.log.map((l) => l.out).join('\n'));
  const zip = path.join(dir, 'ws', 'release', 'natsu-src-9.9.9.zip');
  const got = spawnSync('unzip', ['-p', zip, 'src/build.json'], { encoding: 'utf8' });
  assert.strictEqual(got.status, 0, got.stderr);
  assert.deepStrictEqual(JSON.parse(got.stdout), { commit: SHA });
  assert.ok(!fs.existsSync(path.join(dir, 'ws', 'src', 'build.json')), '取り出した木の src に build.json を書いた（zip の写しだけに書く）');
});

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
  assert.match(m, /ipcMain\.handle\('app:version', \(\) => \(\{ version: app\.getVersion\(\), repo: updater\.REPO, build: BUILD_MARK \}\)\);/);
});

test('BD-1「リポジトリに入らない」（F328）: .gitignore に /src/build.json があり、package.json の build.files は src/**/* で build.json を含む', () => {
  assert.ok(read('.gitignore').split(/\r?\n/).includes('/src/build.json'), '.gitignore に /src/build.json が無い');
  const files = JSON.parse(read('package.json')).build.files;
  assert.ok(files.includes('src/**/*'), JSON.stringify(files));
});
