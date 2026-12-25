/*
 * stage225.asked.test.js — 商談の議事録に残す「聞くこと」のチェックと、AI 要約のいちばん下の「聞けなかった項目」
 * （計画 docs/plans/2026-12-25-type-asks.md の決めたこと 20〜24）。項目はどれも作り話
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { tmpDb } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');

const T = { timeout: 5000 };
const NOW = () => new Date('2026-12-25T01:02:03.000Z');
let n = 0;
const call = (db, cmd, args, role = 'main') => {
  const r = core.call(db, { role, cmd, args, tx: `${role[0]}:q-${String(++n).padStart(6, '0')}` }, { now: NOW, labels: {} });
  assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`);
  return r.result;
};
const ASKED = { v: 1, items: [{ name: 'りんごの数', done: true }, { name: 'みかんの色', done: false }] };

test('議事録: 締めと復旧でチェックを持ち、形の違うチェックはその欄だけを捨てて保存する', T, () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const it = (o) => ({ v: 1, items: [{ name: 'あ', done: false, ...o }] });
    const cases = [[ASKED, ASKED], [it({ name: ' あ ', ex: '例' }), it()], ...[null, [], { items: ASKED.items }, { v: 1, items: [] }, it({ done: 1 }), it({ name: '' }), it({ name: 'あ'.repeat(41) }), it({ name: 'a\nb' }),
      { v: 1, items: [ASKED.items[0], ASKED.items[0]] }, { v: 1, items: Array.from({ length: 41 }, (_, i) => ({ name: `項目${i}`, done: false })) }].map((v) => [v, undefined])];
    for (const cmd of ['meeting.finalize', 'meeting.recover']) for (const [i, [asked, want]] of cases.entries()) {
      const pageId = `p${cmd.slice(8)}${i}`;
      call(db, cmd, { pageId, page: { title: titleAt('2026-12-25T01:02:03.000Z'), blocks: [], meetingType: 'sales', asked }, segments: [] });
      const { page } = call(db, 'page.get', { id: pageId });
      assert.deepStrictEqual([page.meetingType, page.asked], ['sales', want], `${cmd} ${JSON.stringify(asked)}`);
    }
  } finally { t.done(); }
});
