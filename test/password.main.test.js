/*
 * password.main.test.js — パスワードの列を main につないだ所（計画 docs/plans/2026-12-26-password.md のタスク 4）
 * 偽の Electron の上で main.js を本当に動かす。値は作り物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const T = { timeout: sceneTimeout(60000) };
const run = (steps) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, 'text', `--mic-feed=${JSON.stringify([['wait-settled'], ['sleep', 1500], ...steps])}`, '--packaged'], { env: process.env, maxBuffer: 1 << 26, timeout: 50000 }, (err, out, errText) => {
    if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${errText}`)); return; }
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
});
const ask = (from, ...a) => ['ipc-from', from, 'vault:ask', ...a];

test('PW-4 main: 口は本体の窓からだけ。知らない頼みは断る。印は「聞くこと」と数え、片方が使っている間は外さない。記録に値が出ない', T, async () => {
  const o = await run([ask('overlay', 'seal', 'mihon-目印'), ask('overlay', 'reveal', { db: 'd', row: 'r', col: 'c3' }), ask('main', 'constructor'), ask('main', 'wipe'),
    ask('main', 'seal', 'mihon-目印'), ['ipc-from', 'main', 'asks:show', true], ask('main', 'cover'), ['ipc-from', 'main', 'asks:show', false], ask('main', 'hide'), ask('main', 'reveal', { db: 'dなし', row: 'rなし', col: 'c3' })]);
  const got = o.ipc.filter(([c]) => c === 'vault:ask').map(([, r]) => r);
  assert.deepStrictEqual(got.slice(0, 4), Array(4).fill({ ok: false, code: 'gone' }));
  assert.ok(got[4].ok ? got[4].value.startsWith('NV1.') : got[4].code === 'unavailable', JSON.stringify(got[4]));
  assert.deepStrictEqual(got.slice(5), [{ ok: true }, { ok: true }, { ok: false, code: 'gone' }]);
  assert.deepStrictEqual(o.mainProtect, [true, true, true, false, true, false]);
  assert.ok(!JSON.stringify([o.engineLog, o.mainSentAll]).includes('目印'));
});
