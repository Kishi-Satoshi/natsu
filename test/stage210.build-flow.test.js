/*
 * stage210.build-flow.test.js — 0.21.0 BD-1（計画 docs/plans/2026-12-08-build.md の F325）: release の仕事の「配布zipを作る」を、手元の bash と zip で
 * 走らせて、zip の src/build.json を見る（test/helpers/wf-sim.js）。Windows の作業機には bash の台と zip が無いので、Linux だけ（stage190.flow.test.js と同じ）。
 */
'use strict';
if (process.platform === 'win32') return;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { runJob, tmpDir } = require('./helpers/wf-sim');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHA = '3003e2f07d14a4c9b0b08dc600c1613791cdacb0';
const WRITE = path.join(ROOT, 'tools', 'write-build.js');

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
