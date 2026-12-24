/*
 * sysaudio.on.app.test.js — 相手の声をいつも録ることの、録音中のページの1行（計画 docs/plans/2026-12-24-sysaudio-on.md の決めたこと 4。D239）
 * 設定の行と検索は stage090・stage092.settings、録音の前の文は stage130.ready で見る。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 8000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const NOTE = 'パソコンから出ている音（会議の相手の声）も録っています。録音していることは、会議の参加者に伝えてください。';
const LIVE = (more) => ({ active: true, finalizing: false, startedAt: Date.now() - 1000, memo: '', meetingType: null, segments: [], pending: 0, pauses: [], cloud: true, prep: null, systemAudio: false, ...more });

test('D239: 録音中のページの1行は、相手の声を取り込めている間だけ出る（切れたら消え、戻れば出る。一時停止・終了の後・作成中は出ない）', T, async () => {
  let cur = LIVE();
  const l = await load(APP, { returns: { meetingStatus: () => cur } });
  await l.drain();
  const at = async (more) => {
    cur = LIVE(more);
    l.fire('onMeetingUpdate', cur);
    await l.drain();
    const e = l.document.getElementById('liveSysNote');
    return e.hidden ? '' : e.textContent;
  };
  assert.strictEqual(await at({}), '', '取り込めていないのに「録っています」と出た');
  assert.strictEqual(await at({ systemAudio: true }), NOTE);
  assert.strictEqual(l.document.getElementById('liveSysNote').parentNode, l.document.getElementById('liveBar'));
  assert.strictEqual(await at({ systemAudio: false }), '', '途中で切れたのに残った');
  assert.strictEqual(await at({ systemAudio: true }), NOTE);
  assert.strictEqual(await at({ systemAudio: true, paused: true }), '', '一時停止の間も「録っています」と出た');
  assert.strictEqual(await at({ systemAudio: true, stopping: true, pending: 2 }), '', '終了を押した後も出た');
  assert.strictEqual(await at({ systemAudio: true, finalizing: true }), '', '作成中も出た');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});
