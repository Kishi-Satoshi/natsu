/*
 * stage223.notices.main.test.js — 0.22.3 売る前の直し（計画 docs/plans/2026-12-22-commercial.md の決めたこと 8・R1・R2）:
 * もう取り込んだ PC でも、起動の後にライセンスの写し（THIRD-PARTY-NOTICES.txt）を今の字に書き直す。書けなくても起動は続く。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execSceneSync, sceneTimeout } = require('./helpers/scene-slots');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const runMain = (args) => JSON.parse(execSceneSync(process.execPath, [RUN, 'text', '--idle', '--managed', ...args], { timeout: 25000, maxBuffer: 1 << 24, encoding: 'utf8' }).trim().split('\n').pop());

test('起動の後、古いライセンスの写しを今の字に書き直し、記録に1行だけ残す', { timeout: sceneTimeout(25000) }, () => {
  const o = runMain(['--notices=old']);
  assert.match(o.noticesText, /^\ufeffNaTsu が取り込んだエンジンとモデルのライセンス/);
  assert.strictEqual(o.engineLog.filter((l) => l.includes('ライセンスの写し')).length, 1);
  assert.ok(o.engineLog.some((l) => l.includes('ライセンスの写し（THIRD-PARTY-NOTICES.txt）を書き直しました')), o.engineLog.join('\n'));
});
test('ライセンスの写しを書き直せなくても起動は続き、記録には符号だけが残る（場所は書かない）', { timeout: sceneTimeout(25000) }, () => {
  const o = runMain(['--notices=blocked']);
  assert.strictEqual(o.noticesText, null);
  const l = o.engineLog.filter((x) => x.includes('ライセンスの写し'));
  assert.strictEqual(l.length, 1, o.engineLog.join('\n'));
  assert.match(l[0], /を書き直せませんでした（[A-Z]+）$/);
  assert.ok(o.engineLog.some((x) => x.includes('起動: オフラインの準備')));
});
