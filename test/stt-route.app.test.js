/*
 * stt-route.app.test.js — 議事録の上の「文字起こし」の行（D263）。最小 DOM の上で app.html の <script> を本当に走らせる
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');
const M = require('../src/memoTypes');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 5000 };
const DAY = '2026-12-28T01:00:00.000Z';
const SEG = { id: 's1', atMs: 0, durationMs: 1000, text: '発言です' };
const rowsOf = (l) => l.byId.get('pProps').querySelectorAll('.prop').map((r) => [r.querySelector('.k').textContent.trim(), r.querySelector('.v').textContent]);
async function open(page, segments = [SEG]) {
  const p = { id: 'p1', title: titleAt(DAY), date: '2026-12-28', createdAt: DAY, durationSec: 60, blocks: [], memo: '', routeText: ['要約: Claude'], ...page };
  const l = await load(APP, { returns: {
    meetingTypes: () => lib.typesForView(), memoTypes: () => M.listMemoTypes(),
    pagesSearch: () => [{ id: 'p1', title: p.title, date: p.date, durationSec: 60, hasSummary: false, meetingType: '' }],
    pageGet: () => JSON.parse(JSON.stringify({ page: p, segments })),
  } });
  await l.drain();
  l.byId.get('plist').querySelectorAll('.pitem')[0].dispatchEvent({ type: 'click' });
  await l.drain();
  return l;
}
const stt = async (page, segments) => (rowsOf(await open(page, segments)).find(([k]) => k === '文字起こし') || [])[1];

test('D263: 長さのすぐ下に「文字起こし」が出て、「区間」「出典」「アクション」の行は無い。「要約」の行は下のまま', T, async () => {
  const rows = rowsOf(await open({ sttText: 'オンライン（OpenAI）', citeStat: { linked: 5, total: 6 }, actionStat: { total: 3, withAssignee: 2, withDue: 1 } }));   // 出典・アクションの数があっても、その行は出さない
  assert.deepStrictEqual(rows.map(([k]) => k), ['作成日時', '長さ', '文字起こし', '要約']);
  assert.strictEqual(rows[2][1], 'オンライン（OpenAI）');
});

test('D263: 取り込んだ議事録では「取り込み」の下に「記録なし（取り込んだ議事録）」', T, async () => {
  const rows = rowsOf(await open({ sttText: '', imported: { at: DAY } }));
  assert.deepStrictEqual(rows.map(([k]) => k), ['作成日時', '長さ', '取り込み', '文字起こし', '要約']);
  assert.strictEqual(rows[3][1], '記録なし（取り込んだ議事録）');
});

test('D263: 記録が無くても文があれば「記録なし」。文が無い・待ちだけ・失敗だけ・録音中の写しには行を出さない', T, async () => {
  assert.strictEqual(await stt({}), '記録なし');
  assert.strictEqual(await stt({ sttText: '' }), '記録なし');
  assert.strictEqual(await stt({}, []), undefined);
  assert.strictEqual(await stt({}, [{ ...SEG, text: ' ' }]), undefined);
  assert.strictEqual(await stt({}, [{ ...SEG, pending: true }]), undefined);
  assert.strictEqual(await stt({}, [{ ...SEG, failed: true }]), undefined);
  assert.strictEqual(await stt({ meeting: { phase: 'recording' } }), undefined);
});
