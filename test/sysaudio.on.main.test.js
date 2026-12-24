/*
 * sysaudio.on.main.test.js — 相手の声をいつも録る（計画 docs/plans/2026-12-24-sysaudio-on.md の Task A・C。D239）
 * 前の設定の値（useSystemAudio）によらず会議の始めの頼みと受け口が「録る」になること、録音バーのほかの画面と Windows でない所には渡さないこと、
 * 前の値が settings.json に残ること、相手の声の文が1つも無い会議に「自分」の札を残さないことを、偽の Electron の上で main.js を本当に動かして見る。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const S = require('../src/settings');
const L = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], {
    env: { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_ONLINE_MEMO_SCALE: '0.001', NATSU_TEST_LOCAL_TIME_SCALE: '0.005' },
    maxBuffer: 1 << 26, timeout: 90000,
  }, (err, stdout, stderr) => {
    if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
    resolve(JSON.parse(stdout.trim().split('\n').pop()));
  });
});
const T = { timeout: sceneTimeout(120000) };

// ---------------------------------------------------------------- A: いつも録る
for (const [what, add] of [['オフにしていた', { useSystemAudio: false }], ['オンにしていた', { useSystemAudio: true }], ['キーが無い', { useSystemAudio: null }], ['壊れた値の', { useSystemAudio: [] }]]) {
  test(`D239: ${what}人の会議でも、始めの頼みは「相手の声も録る」。受け口は Windows の録音バーにだけ音を渡す`, T, async () => {
    const o = await run(['text', `--settings-add=${JSON.stringify(add)}`]);
    assert.deepStrictEqual(o.koeStarts.map((p) => [p.mode, p.systemAudio]), [['meeting', true]]);
    assert.deepStrictEqual(o.displayMedia, { overlay: 'loopback', app: null, linux: null });
  });
}

test('D239: main と画面のどこも useSystemAudio を読まない（設定の値で録らなくなる道が残っていない）', () => {
  for (const f of ['src/main.js', 'src/mainlib.js', 'src/preload.js', 'src/renderer/app.html', 'src/renderer/overlay.html']) {
    assert.ok(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('useSystemAudio'), f);
  }
});

test('D239: 前の版が書いた useSystemAudio は知らないキーとして値のまま残り（直さない・知らせない）、画面からは保存できない', () => {
  const D = S.defaultSettings(8);
  assert.ok(!Object.hasOwn(D, 'useSystemAudio') && !S.SETTING_KEYS.includes('useSystemAudio') && !S.REMOVED_KEYS.includes('useSystemAudio'));
  for (const v of [false, true, 'false', null]) {
    const r = S.readSettings({ useSystemAudio: v }, D);
    assert.strictEqual(r.settings.useSystemAudio, v);
    assert.deepStrictEqual([r.repaired, r.falseLike], [[], []]);
  }
  assert.ok(!Object.hasOwn(S.readSettings({}, D).settings, 'useSystemAudio'), '無いキーを作った');
  assert.ok(!JSON.stringify(S.pickSavable({ useSystemAudio: true, theme: 'dark' })).includes('useSystemAudio'));
});

// ---------------------------------------------------------------- C: 札
const seg = (id, src, more = {}) => ({ id, text: `文${id}`, ...(src ? { src } : {}), ...more });
test('D239: 相手の声の文も、残した相手の音声も無ければ、全部の区間から src を外す。入力は書き換えない', () => {
  const segs = [seg('a', 'mic'), seg('b', 'mic', { failed: true, text: '（失敗）' })];
  const before = JSON.stringify(segs);
  assert.deepStrictEqual(L.dropLoneSrc(segs).map((s) => Object.hasOwn(s, 'src')), [false, false]);
  assert.strictEqual(JSON.stringify(segs), before);
  // 相手の側の失敗だけが残り、音声は無い（後で文にならない）
  assert.ok(L.dropLoneSrc([seg('a', 'mic'), seg('b', 'loopback', { failed: true })]).every((s) => !Object.hasOwn(s, 'src')));
  // 相手の側が空の文だけ
  assert.ok(L.dropLoneSrc([seg('a', 'mic'), seg('b', 'loopback', { text: '  ' })]).every((s) => !Object.hasOwn(s, 'src')));
});
test('D239: 相手の声の文が1つでもあれば・残した相手の音声（失敗・後回し）があれば、src はそのまま', () => {
  for (const other of [seg('b', 'loopback'), seg('b', 'loopback', { failed: true, wav: 'x.wav' }), seg('b', 'loopback', { kept: true, text: '', wav: 'x.wav' })]) {
    const segs = [seg('a', 'mic'), other];
    assert.deepStrictEqual(L.dropLoneSrc(segs), segs, JSON.stringify(other));
  }
  assert.deepStrictEqual(L.dropLoneSrc([]), []);
  assert.deepStrictEqual(L.dropLoneSrc([null, seg('a', 'mic')]), [null, seg('a')]);   // 壊れた並びでも締めを落とさない（settledSegments と同じ）
});

test('D239: 録音中に写した src 付きの発言は、相手が一度も話さない会議の締めの後、DB のページに残らない', T, async () => {
  const o = await run(['text', '--relay=tagged', '--two-streams=partner-silent']);
  const s = o.pages[0].segs;
  assert.ok(s.length >= 45, JSON.stringify(s).slice(0, 500));
  assert.deepStrictEqual(s.filter((x) => x.src !== undefined), []);
});
test('D239: 相手の声の文がある会議では、締めの後も「自分」「相手」の札が残る', T, async () => {
  const o = await run(['text', '--relay=tagged', '--two-streams=overlap']);
  assert.deepStrictEqual(o.pages[0].segs.map((x) => x.src), ['mic', 'loopback']);
});
