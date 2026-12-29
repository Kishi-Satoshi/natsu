/* minutes-columns.app.test.js — 「議事録」の一覧の画面（計画 docs/plans/2026-12-28-minutes-columns.md の決めたこと 3・5・7・D254）
 * 最小 DOM の上で app.html の <script> を本当に走らせ、DB の命令は一時の DB に通す（helpers/realapp.js）。社名と氏名は作り物
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { titleAt } = require('./helpers/titles');

const T = { timeout: 60000 };
const $ = (l, id) => l.document.getElementById(id);
const seed = (more) => (call) => {
  const add = (id, h, extra) => { const at = `2026-12-28T0${h}:00:00.000Z`; call('meeting.finalize', { pageId: id, page: { title: titleAt(at), date: '2026-12-28', createdAt: at, blocks: [], ...extra }, segments: [] }, 'main'); };
  add('pa1', 1, { meetingType: 'sales', typeAuto: false, attendees: { v: 1, them: [{ company: '見本商事', people: ['山田 太郎'] }], us: ['鈴木 一郎'] } });
  add('pa2', 2, {});
  const p2 = call('page.get', { id: 'pa2' }, 'main').page;
  call('page.put', { page: { ...p2, meetingType: 'standup', typeAuto: true, autoType: 'standup' }, baseRev: p2.rev }, 'main');   // 要約のときの自動の判定
  add('pa3', 3, {});
  const M = call('minutes.gather', { first: true }, 'main').db;
  call('row.setCell', { db: M, id: 'pa1', col: 'c3', value: ['山田 太郎', '鈴木 一郎', '高橋 健'] });
  return { M, ...(more ? more(call, M) : {}) };
};
const cellOf = (l, row, name) => {
  const col = l.call('db.get', { id: l.made.M }).cols.find((c) => c.name === name).id;
  return $(l, 'pDb').querySelectorAll('.dbrow').find((r) => r.dataset.id === row).querySelectorAll('.dbcell').find((c) => c.dataset.col === col);
};

test('一覧: 列の並び・参加者は側ごとのブロック（相手方が先・側は乗せたときの字と読み上げにも）・社名・会議タイプ（自動の判定も・決まらなければ空）', T, async () => {
  const l = await realApp({ before: seed() });
  try {
    l.fire('onPageOpen', l.made.M); await l.drain(300);
    assert.deepStrictEqual($(l, 'pDb').querySelectorAll('.dbcolbtn').map((b) => b.textContent), ['日付', '会議名', '相手方の社名', '参加者', '会議タイプ']);
    const chips = cellOf(l, 'pa1', '参加者').querySelectorAll('.dbwho');
    assert.deepStrictEqual(chips.map((c) => [c.textContent, c.dataset.side, c.title || '']), [['山田 太郎（相手方）', 'them', '相手方'], ['鈴木 一郎（当社側）', 'us', '当社側'], ['高橋 健', '', '']]);
    assert.deepStrictEqual(['相手方の社名', '会議タイプ'].map((n) => ['pa1', 'pa2', 'pa3'].map((id) => cellOf(l, id, n).textContent)), [['見本商事', '', ''], ['商談', '定例', '']]);
    assert.strictEqual(cellOf(l, 'pa3', '参加者').textContent, '');
    assert.deepStrictEqual(l.errors, []);
  } finally { l.done(); }
});

test('一覧: 自分で足したユーザーの列とほかのデータベースの参加者は、今までどおりの字', T, async () => {
  const l = await realApp({ before: seed((call) => {
    const D = call('db.create', {}).id;
    for (const name of ['一', '二', '三']) call('col.add', { db: D, type: 'person', name });
    const r = call('row.add', { db: D, title: '行' }).id;   // データベースの行の題名（D77 の外）
    call('row.setCell', { db: D, id: r, col: 'c3', value: ['山田', '鈴木'] });
    return { D, r };
  }) });
  try {
    l.fire('onPageOpen', l.made.D); await l.drain(300);
    const cell = $(l, 'pDb').querySelectorAll('.dbrow')[0].querySelectorAll('.dbcell').find((c) => c.dataset.col === 'c3');
    assert.strictEqual(cell.querySelectorAll('.dbwho').length, 0);
    assert.ok(cell.textContent.startsWith('山田, 鈴木'), cell.textContent);
  } finally { l.done(); }
});

test('一覧: 会議タイプでグループにすると、頭の字は種類の名前（ボタンの並び）', T, async () => {
  const l = await realApp({ before: seed((call, M) => {
    const col = call('db.get', { id: M }).cols.find((c) => c.type === 'mtype').id;
    call('view.update', { db: M, viewId: 'v1', patch: { group: { col } } });
  }) });
  try {
    l.fire('onPageOpen', l.made.M); await l.drain(300);
    const text = $(l, 'pDb').textContent;
    const at = ['商談', '定例', '（空）'].map((s) => text.indexOf(s));
    assert.ok(at.every((x) => x >= 0), text);
    assert.ok(!/sales|standup/.test(text), '鍵のまま出た');
  } finally { l.done(); }
});
