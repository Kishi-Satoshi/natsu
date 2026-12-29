/*
 * stage230.checks.test.js — どの種類の会議でも出す「聞くこと」（計画 docs/plans/2026-12-28-type-checks.md）。
 * 部品・頼む文・DB・main。画面は stage230.checks.app
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { tmpDb } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');
const K = require('../src/asked');
const { asksFor } = require('../src/typeAsks');
const TT = require('../src/autoTitle');
const { checkAsks } = require('../src/asks');
const { SELECTABLE } = require('../src/meetingType');
const memoTypes = require('../src/memoTypes');

const RELAY = { v: 1, groups: [{ name: '果物', items: [{ name: 'りんごの数', ex: '「いくつ」' }, { name: 'みかんの色', ex: '' }] }] };
const names = (groups) => groups.flatMap((g) => g.items.map((i) => i.name));

test('項目: 商談のほかの6種類に5〜8個。同じ種類の中で重ならず、どれも例があり、長さの上限に入る。組の名前は無い', () => {
  for (const t of SELECTABLE.filter((k) => k !== 'sales')) {
    const g = asksFor(t, RELAY.groups);
    assert.ok(g.length === 1 && g[0].name === '' && g[0].items.length >= 5 && g[0].items.length <= 8, t);
    assert.ok(g[0].items.every((i) => i.ex), t);
    assert.ok(checkAsks({ v: 1, groups: [{ name: 'x', items: g[0].items }] }), t);
  }
  for (const t of ['', null, undefined, 'auto', 'general', 'constructor']) assert.strictEqual(asksFor(t, RELAY.groups), null, String(t));
});

test('商談: 中継の項目が届いていればそれ。届いていなければ、商談の型の見出しと説明', () => {
  assert.strictEqual(asksFor('sales', RELAY.groups), RELAY.groups);
  assert.deepStrictEqual(asksFor('sales', null), [{ name: '', items: memoTypes.MEMO_TYPES.bantc.headings.map((h) => ({ name: h.name, ex: h.hint })) }]);
});

test('チェック: 種類の鍵を持つ。知らない種類は欄ごと捨てる。今の種類と違えば、聞けなかった項目は無い。鍵の無い前の版の物は商談', () => {
  const items = [{ name: 'あ', done: false }, { name: 'い', done: true }];
  assert.deepStrictEqual(K.cleanAsked({ v: 1, type: 'review', items, x: 1 }), { v: 1, type: 'review', items });
  assert.deepStrictEqual(K.cleanAsked({ v: 1, items }), { v: 1, items });
  for (const type of ['general', '', null, 1]) assert.strictEqual(K.cleanAsked({ v: 1, type, items }), null);
  assert.deepStrictEqual(K.leftFor({ meetingType: 'review', asked: { v: 1, type: 'review', items } }), ['あ']);
  assert.deepStrictEqual(K.leftFor({ meetingType: 'sales', asked: { v: 1, items } }), ['あ']);
  for (const p of [{ meetingType: 'standup', asked: { v: 1, type: 'review', items } }, { meetingType: 'review', asked: { v: 1, items } }, { meetingType: 'review' }, { asked: { v: 1, items } }]) assert.deepStrictEqual(K.leftFor(p), []);
});

test('頼む文: 相手に聞く会議（商談・面接・面談）は前のまま。ほかは「話に出て」と頼む', () => {
  const ask = (type) => K.askText(['あ'], [{ name: '', items: [{ name: 'あ', ex: '例え' }] }], type);
  assert.strictEqual(ask('sales'), K.askText(['あ'], [{ name: '', items: [{ name: 'あ', ex: '例え' }] }]));
  assert.ok(ask('sales').includes('文字起こしの中で相手から答えを聞けているものの番号だけ'));
  assert.strictEqual(ask('interview'), ask('sales'));
  for (const t of ['standup', 'review', 'present', 'oneonone', 'brainstorm']) {
    assert.ok(ask(t).includes('文字起こしの中で話に出て、答えや結論が言われているものの番号だけ') && !ask(t).includes('相手'), t);
    assert.ok(ask(t).endsWith('\n1. あ（聞き方の例: 例え）'));
  }
});

let n = 0;
const call = (db, cmd, args, role = 'main') => {
  const r = core.call(db, { role, cmd, args, tx: `${role[0]}:c-${String(++n).padStart(6, '0')}` }, { now: () => new Date('2026-12-28T01:02:03.000Z'), labels: {} });
  assert.strictEqual(r.ok, true, `${cmd}: ${r.code}`);
  return r.result;
};
const NEW = '## 決定事項\n- 会場は西の部屋にする';

test('DB: 種類の鍵が残る。書き戻しは、同じ種類ならチェックで一覧を作り、種類を替えたら前の一覧も引き継がない', { timeout: 5000 }, () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const asked = { v: 1, type: 'review', items: [{ name: 'あ', done: true }, { name: 'い', done: false }] };
    call(db, 'meeting.finalize', { pageId: 'pc1', page: { title: titleAt('2026-12-28T01:02:03.000Z'), blocks: [], meetingType: 'review', asked }, segments: [{ id: 's1', atMs: 0, text: '会場は西の部屋にすると決めました' }] });
    const read = () => call(db, 'page.get', { id: 'pc1' }).page;
    const write = (more = {}) => { call(db, 'mcp.writeSummary', { pageId: 'pc1', baseRev: read().rev, md: NEW, ...more }, 'mcp'); return read().blocks.filter((b) => b.mark === 'asks').map((b) => b.children.map((c) => c.text)); };
    assert.deepStrictEqual(read().asked, asked);
    assert.deepStrictEqual(write(), [['い']]);
    assert.deepStrictEqual(write(), [['い']]);
    assert.deepStrictEqual(write({ meetingType: 'standup' }), []);
  } finally { t.done(); }
});

test('保存した議事録で種類を替える: 空のメモは空のまま。前の版の手を付けていない見出しは行ごと空になる。書いたメモは変えない', { timeout: 5000 }, () => {
  const t = tmpDb();
  try {
    const { db } = t.open();
    const at = (id, memo) => {
      call(db, 'meeting.finalize', { pageId: id, page: { title: titleAt('2026-12-28T01:02:03.000Z'), blocks: [], memo }, segments: [] });
      if (memo) call(db, 'page.setMemo', { id, memo });
      call(db, 'page.setType', { id, type: 'review', preset: true });
      const { page } = call(db, 'page.get', { id });
      return [page.memo || '', (page.memoDoc || []).some((b) => b.text), page.meetingType];
    };
    assert.deepStrictEqual(at('pm1', ''), ['', false, 'review']);
    assert.deepStrictEqual(at('pm2', memoTypes.memoPreset('points')), ['', false, 'review']);
    assert.strictEqual(at('pm3', '来週の話')[0], '来週の話');
  } finally { t.done(); }
});

// ---------------------------------------------------------------- main
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const T = { timeout: sceneTimeout(60000) };
const run = (steps, more = []) => new Promise((resolve, reject) => {
  const args = [RUN, 'text', `--mic-feed=${JSON.stringify([['wait-settled'], ['sleep', 1500], ...steps])}`, ...more];
  execScene(process.execPath, args, { env: process.env, maxBuffer: 1 << 26, timeout: 50000 }, (err, out, errText) => {
    if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${errText}`)); return; }
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
});
const main = (...a) => ['ipc-from', 'main', ...a];
const type = (k) => main('meeting:set-type', k);
const GET = main('asks:get');
const got = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const REVIEW = names(asksFor('review'));
const tick = (t, i, on = true) => main('asks:set', { type: t, name: names(asksFor(t))[i], on });

test('main: 種類ごとにチェックを持ち、替えて戻しても残る。×は会議に1つ。別の種類のチェックは入らない。残すのは終えたときの種類の分だけ。メモは変えない', T, async () => {
  const o = await run([main('meeting:prepare'), type('standup'), tick('standup', 0), type('review'), tick('review', 1), type('oneonone'), tick('standup', 2), type('review'), GET, main('meeting:start'), type('standup'), GET, main('asks:set', { hidden: true }), type('review'), GET,
    type('auto'), GET, type('review'), ['snap', 'live'], ['seg', 2], ['stop'], ['wait-pages', 1]]);
  assert.deepStrictEqual(got(o, 'asks:get').map((r) => r && [r.type, r.done, r.hidden]), [['review', [REVIEW[1]], false], ['standup', [names(asksFor('standup'))[0]], false], ['review', [REVIEW[1]], true], null]);
  assert.deepStrictEqual(got(o, 'asks:set').map((r) => r.ok), [true, true, false, true]);
  const want = { v: 1, type: 'review', items: REVIEW.map((name, i) => ({ name, done: i === 1 })) };
  assert.deepStrictEqual([o.snaps.live.draft.asked, o.pageMemos.map((p) => p.asked)], [want, [want]]);
  assert.deepStrictEqual([o.snaps.live.draft.memo || '', got(o, 'meeting:set-type').some((r) => 'memo' in r || 'inserted' in r)], ['', false]);
});

test('main: 落ちて戻した議事録にも種類の鍵が残る。要約はチェックの無い項目を尋ね、最後に並べる', T, async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-chk-')), 'u');
  const [, o] = await Promise.all([
    run([['start'], type('oneonone'), tick('oneonone', 0), ['seg', 2]], ['--packaged', `--keep-user-data=${dir}`]),
    run([['start'], type('brainstorm'), tick('brainstorm', 0), ['seg', 2], ['stop'], ['wait-pages', 1], ['sleep', 3000], ['app-call', 'page.get']], ['--sum', '--claude=ok', '--claude-stdin']),
  ]);
  const back = await run([['wait-pages', 1]], ['--packaged', `--keep-user-data=${dir}`]);
  assert.deepStrictEqual(back.pageMemos.map((p) => [p.meetingType, p.asked.type, p.asked.items.filter((i) => i.done).length]), [['oneonone', 'oneonone', 1]]);
  const items = asksFor('brainstorm')[0].items.slice(1);
  const sent = o.hc.claude.filter((c) => c.kind === 'p').map((c) => c.stdinText);
  // 出席者と題名（計画 docs/plans/2026-12-28-attendees.md・D253）で意図して変えた: 題名を頼む文が、この項目の一覧の後ろに付く
  assert.ok(sent.length === 1 && sent[0].endsWith(`${items.map((i, k) => `\n${k + 1}. ${i.name}（聞き方の例: ${i.ex}）`).join('')}${TT.askText(true)}`), sent[0] && sent[0].slice(-300));
  const last = o.ipc.find(([ch]) => ch === 'page.get')[1].page.blocks.pop();
  assert.deepStrictEqual([last.text, last.children.map((c) => c.text)], ['聞けなかった項目', items.map((i) => i.name)]);
});
