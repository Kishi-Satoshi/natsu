/*
 * stt-route.main.test.js — 文字起こしの方法の記録（D263）。偽の Electron の上で main.js を本当に動かし、落ちた会議を戻したとき・答えが空のときの数を見る
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { sttText } = require('../src/pagerules');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], {
    env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_LOCAL_TIME_SCALE: '0.005' }, maxBuffer: 1 << 26, timeout: 90000,
  }, (err, stdout, stderr) => {
    if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
    resolve(JSON.parse(stdout.trim().split('\n').pop()));
  });
});
const T = { timeout: sceneTimeout(120000) };

test('D263: オンラインで文字にした後に落ち、残りを PC の中で文字にした議事録は「両方」', T, async () => {
  const o = await run(['text', '--json-scene=stt-both']);
  assert.deepStrictEqual(o.page.route.stt, { cloud: 2, local: 1, provider: 'openai', whole: true });
  assert.strictEqual(sttText(o.page, 'OpenAI'), 'オンライン（OpenAI）とオフラインの両方');
  assert.ok(o.segs.every((s) => !('src' in s)), `相手の声の無い会議に「自分」が残った: ${JSON.stringify(o.segs)}`);
});

for (const [name, what] of [['stt-old', '数の無い前の版の下書き'], ['stt-broken', '壊れた数の下書き']]) {
  test(`D263: ${what}から戻した議事録は、残りの数だけで言い切らない（記録なし）`, T, async () => {
    const o = await run(['text', `--json-scene=${name}`]);
    assert.deepStrictEqual(o.page.route.stt, { cloud: 0, local: 1, provider: 'openai' });
    assert.strictEqual(sttText(o.page, 'OpenAI'), '');
  });
}

test('D263: 下書きの知らない送り先の名前は使わず、今の送り先にする', T, async () => {
  const o = await run(['text', '--json-scene=stt-provider']);
  assert.deepStrictEqual(o.page.route.stt, { cloud: 1, local: 1, provider: 'openai', whole: true });
});

test('D263: 録音中の下書きに、そこまでの数を書く', T, async () => {
  const o = await run(['text', '--json-scene=stt-draft']);
  assert.deepStrictEqual(o.draft, { cloud: 0, local: 1, provider: 'openai' });
});

test('D263: 空の答え・直前と同じ文で消えた区間は数えない（s2 は PC で文字にしたが、同じ文なので消えた）', T, async () => {
  const o = await run(['text', '--relay-seq=cnc']);
  assert.ok(o.engineLog.some((l) => l.startsWith('区間 s2') && l.includes('直前と同じ文のため')), o.engineLog.join('\n'));
  assert.strictEqual(o.pages[0].segments.length, 2);
  assert.deepStrictEqual(o.pages[0].route.stt, { cloud: 2, local: 0, provider: 'openai' });
});

test('D263: 戻した音声の答えが空なら、数えない', T, async () => {
  const o = await run(['text', '--recover', '--relay=parrot']);
  assert.deepStrictEqual(o.pages[0].segments, []);
  assert.deepStrictEqual([o.pages[0].route.stt.cloud, o.pages[0].route.stt.local], [0, 0]);
});
