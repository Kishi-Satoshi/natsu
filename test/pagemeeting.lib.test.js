/*
 * pagemeeting.lib.test.js — 白紙のページを要約と文字起こしに分ける部品（計画 docs/plans/2026-12-27-minutes-import.md の決めたこと 5・6）
 * 文はどれも作り物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const PM = require('../src/pageToMeeting');

let n = 0;
const b = (type, text, children) => ({ id: `x${++n}`, type, text, ...(children ? { children } : {}) });
const paras = (k, head = '発言') => Array.from({ length: k }, (_, i) => b('paragraph', `${head}${i + 1}`));
const meeting = (k = 5) => [b('heading', '打ち合わせ'), b('todo', '資料を送る'), b('heading', '話したこと'), b('bullet', '要点', [b('bullet', '細かい点')]), ...paras(k)];

test('PM-1: 最後の見出しの後の箇条書きが終わり、終わりまで段落だけが5行以上続くとき、その最初の段落を選ぶ', () => {
  for (const type of ['bullet', 'number', 'todo']) {
    const list = [b('heading', 'まとめ'), b(type, '要点'), ...paras(5)];
    assert.strictEqual(PM.guessStart(list), list[2].id, type);
  }
  const list = [...meeting(5), b('paragraph', '')];
  assert.strictEqual(PM.guessStart(list), list[4].id, '終わりの空の行');
  const gap = [b('heading', 'まとめ'), b('bullet', '要点'), b('paragraph', ' '), ...paras(5)];
  assert.strictEqual(PM.guessStart(gap), gap[3].id, '空の行は始まりにしない');
});

test('PM-1: 形が当てはまらないときは何も選ばない', () => {
  const cases = {
    '4行だけ': meeting(4),
    '見出しが無い': [b('bullet', '要点'), ...paras(6)],
    '箇条書きが無い': [b('heading', 'まとめ'), ...paras(6)],
    '段落の後に箇条書き': [...meeting(6), b('bullet', '後の要点')],
    '段落の間に引用': [...meeting(5), b('quote', '引用'), ...paras(2)],
    空: [],
  };
  for (const [name, list] of Object.entries(cases)) assert.strictEqual(PM.guessStart(list), '', name);
});

test('PM-2: 始まりの前は要約、後は1行を1つの発言に。字は1度ずつ、同じ順で出る', () => {
  const list = [...meeting(3), b('paragraph', '一行目\n二行目\r\n\n三行目'), b('divider', ''), b('paragraph', '  '), b('bullet', '親', [b('paragraph', '子'), b('bullet', '子2')])];
  const r = PM.split(list, list[4].id);
  assert.deepStrictEqual(r.blocks, list.slice(0, 4));
  assert.deepStrictEqual(r.segments.map((s) => s.text), ['発言1', '発言2', '発言3', '一行目', '二行目', '三行目', '親', '子', '子2']);
  assert.deepStrictEqual(r.segments.map((s) => s.id), ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']);
  assert.ok(r.segments.every((s) => Object.keys(s).join() === 'id,text'), '時刻を作らない');
});

test('PM-2: 始まりを渡さなければ全部が要約。1行目なら要約は空。いちばん外に無い行は null', () => {
  const list = meeting(5);
  assert.deepStrictEqual(PM.split(list, ''), { blocks: list, segments: [] });
  assert.strictEqual(PM.split(list, list[0].id).blocks.length, 0);
  assert.strictEqual(PM.split(list, 'nai'), null);
  assert.strictEqual(PM.split(list, list[3].children[0].id), null);
});

test('PM-3: 会議の日時は、実在する日と 00:00〜23:59 だけ', () => {
  assert.strictEqual(PM.startOf('2026-12-23', '16:00').getTime(), new Date(2026, 11, 23, 16, 0).getTime());
  assert.strictEqual(PM.startOf('2028-02-29', '00:00').getTime(), new Date(2028, 1, 29).getTime());
  for (const [d, t] of [['2026-02-29', '10:00'], ['2026-13-01', '10:00'], ['2026-12-00', '10:00'], ['2026/12/23', '10:00'], ['0000-01-01', '10:00'], ['2026-12-23', '24:00'], ['2026-12-23', '9:00'], ['2026-12-23', '10:60'], ['2026-12-23', ''], ['', '10:00'], [null, undefined]]) {
    assert.strictEqual(PM.startOf(d, t), null, `${d} ${t}`);
  }
});
