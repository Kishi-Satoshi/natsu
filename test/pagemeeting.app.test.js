/*
 * pagemeeting.app.test.js — ［議事録にする…］の窓と、取り込んだ会議の見え方（計画 docs/plans/2026-12-27-minutes-import.md のタスク 3・4）
 * app.html を最小 DOM で走らせ、DB は本物を通す。文はどれも作り物。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { titleAt } = require('./helpers/titles');
const F = require('../src/mcp/format');

const T = { timeout: 60000 };
const $ = (l, id) => l.document.getElementById(id);
const click = async (l, el, ms = 80) => { el.dispatchEvent({ type: 'click' }); await l.drain(ms); };
const key = async (l, el, k, over = {}) => { const ev = { type: 'keydown', key: k, ...over }; el.dispatchEvent(ev); await l.drain(10); return ev; };
const SAID = ['おはようございます', 'はい', 'では始めます', 'お願いします', '以上です'];
const TITLE = titleAt('2026-12-23T07:00:00.000Z');

async function open({ said = SAID, kid = false, blank = false } = {}) {
  const l = await realApp({
    before: (call) => {
      const id = call('page.create', {}).id;
      call('page.setTitle', { id, title: TITLE });
      if (!blank) {
        call('block.insert', { pageId: id, afterBlockId: '' });
        const first = call('page.get', { id }).page.blocks[0].id;
        call('block.paste', { pageId: id, blockId: first, rich: [], at: 0, blocks: [
          { type: 'heading', level: 3, rich: [{ t: '話したこと', m: [] }] }, { type: 'bullet', rich: [{ t: '要点', m: [] }] },
          ...said.map((t) => ({ type: 'paragraph', rich: [{ t, m: [] }] })),
        ] });
        call('block.remove', { pageId: id, blockId: first });
      }
      if (kid) call('page.create', { parentId: id });
      call('meeting.finalize', { pageId: 'pday1', segments: [], page: { title: titleAt('2026-12-23T01:00:00.000Z'), date: '2026-12-23', createdAt: '2026-12-23T01:00:00.000Z', durationSec: 60, memo: '', blocks: [] } }, 'main');
      return { id };
    },
  });
  l.fire('onPageOpen', l.made.id);
  await l.drain(80);
  const item = () => $(l, 'pMenu').querySelectorAll('.mitem').find((b) => b.textContent === '議事録にする…');
  const fill = async (date, time) => { for (const [id, v] of [['mtgDate', date], ['mtgTime', time]]) { $(l, id).value = v; $(l, id).dispatchEvent({ type: 'input' }); } await l.drain(5); };
  const picked = () => $(l, 'mtgList').children.findIndex((e) => e.getAttribute('aria-selected') === 'true');
  return { l, item, fill, picked, shown: () => !$(l, 'mtgPop').hidden, toast: () => $(l, 'toast').textContent };
}
const run = async (o, fn) => { const m = await open(o); try { await fn(m, m.l); } finally { m.l.done(); } };

test('PM-8: 窓に題名と行と始まりの候補が出る。日付と時刻は空で、入れるまで押せない', T, () => run({}, async (m, l) => {
  await click(l, m.item());
  assert.ok(m.shown());
  assert.deepStrictEqual(['mtgTitle', 'mtgDate', 'mtgTime'].map((id) => $(l, id).value), [TITLE, '', '']);
  assert.deepStrictEqual($(l, 'mtgList').children.map((e) => e.textContent), ['文字起こしは無い（全部を要約に入れる）', '話したこと', '要点', ...SAID]);
  assert.strictEqual(m.picked(), 3);
  assert.strictEqual($(l, 'mtgCount').textContent, '要約 2 行・文字起こし 5 行');
  assert.strictEqual($(l, 'mtgOk').disabled, true);
  await m.fill('2026-12-23', '');
  assert.strictEqual($(l, 'mtgOk').disabled, true);
  assert.strictEqual($(l, 'mtgSame').textContent, `この日の議事録: 10:00 ${titleAt('2026-12-23T01:00:00.000Z')}`);
  await m.fill('2026-12-22', '16:00');
  assert.strictEqual($(l, 'mtgOk').disabled, false);
  assert.strictEqual($(l, 'mtgSame').textContent, '');
}));

test('PM-8: 入れると新しい議事録を開き、元のページは一覧から消える。時刻も長さも作らない', T, () => run({}, async (m, l) => {
  await click(l, m.item());
  await m.fill('2026-12-23', '16:00');
  await click(l, $(l, 'mtgOk'), 200);
  assert.ok(!m.shown());
  assert.strictEqual(m.toast(), '議事録に入れました。元のページはゴミ箱にあります。');
  const list = l.call('pages.list', {});
  assert.ok(!list.some((p) => p.id === l.made.id));
  assert.strictEqual(list.filter((p) => !p.kind).length, 2);
  assert.strictEqual($(l, 'pTitle').textContent, TITLE);
  assert.deepStrictEqual($(l, 'pScript').querySelectorAll('.seg').map((e) => [e.querySelector('.at').textContent, e.querySelector('.txt').textContent]), SAID.map((t) => ['', t]));
  const props = $(l, 'pProps').querySelectorAll('.prop').map((e) => e.textContent.replace(/\s+/g, ' ').trim());
  assert.ok(props.some((t) => t.startsWith('取り込み')), props.join('|'));
  assert.ok(!props.some((t) => t.includes('長さ')), props.join('|'));
  await click(l, $(l, 'paneBtnScript'));
  await click(l, $(l, 'pMenu').querySelectorAll('.mitem').find((b) => b.textContent === 'コピー'));
  assert.strictEqual(l.copies.at(-1), SAID.join('\n'));
  assert.ok(!/NaN/.test($(l, 'pageWrap').textContent));
}));

test('PM-8: 候補が無ければ、行を選ぶまで押せない。押す・↑↓・Home・End で選べる', T, () => run({ said: SAID.slice(0, 3) }, async (m, l) => {
  await click(l, m.item());
  assert.strictEqual(m.picked(), -1);
  await m.fill('2026-12-23', '16:00');
  assert.strictEqual($(l, 'mtgCount').textContent, '始まりの行を選んでください');
  assert.strictEqual($(l, 'mtgOk').disabled, true);
  const list = $(l, 'mtgList');
  await click(l, list.children[3]);
  assert.strictEqual(m.picked(), 3);
  assert.strictEqual($(l, 'mtgOk').disabled, false);
  for (const [k, want] of [['ArrowDown', 4], ['ArrowUp', 3], ['End', 5], ['ArrowDown', 5], ['Home', 0], ['ArrowUp', 0]]) { await key(l, list, k); assert.strictEqual(m.picked(), want, k); }
  await click(l, $(l, 'mtgOk'), 200);
  const made = l.call('pages.list', {}).find((p) => !p.kind && p.id !== 'pday1');
  const got = l.call('page.get', { id: made.id });
  assert.deepStrictEqual([got.page.blocks.length, got.segments.length], [5, 0]);
}));

test('PM-8: Esc と［やめる］は何も変えない。変換中の Esc では閉じない。Tab は窓の中で回る', T, () => run({}, async (m, l) => {
  const before = JSON.stringify(l.call('pages.list', {}));
  await click(l, m.item());
  await key(l, $(l, 'mtgPop'), 'Escape', { isComposing: true });
  assert.ok(m.shown());
  $(l, 'mtgNo').focus();
  await key(l, $(l, 'mtgPop'), 'Tab');
  assert.strictEqual(l.document.activeElement.id, 'mtgTitle');
  await key(l, $(l, 'mtgPop'), 'Tab', { shiftKey: true });
  assert.strictEqual(l.document.activeElement.id, 'mtgNo');
  await key(l, $(l, 'mtgPop'), 'Escape');
  assert.ok(!m.shown());
  await click(l, m.item());
  await click(l, $(l, 'mtgNo'));
  assert.ok(!m.shown());
  assert.strictEqual(JSON.stringify(l.call('pages.list', {})), before);
}));

test('PM-8: 入れられないページでは窓を開かず、理由を知らせる。議事録のページには出さない', T, async () => {
  await run({ kid: true }, async (m, l) => { await click(l, m.item()); assert.ok(!m.shown()); assert.strictEqual(m.toast(), '中にページや表があるページは、議事録にできません'); });
  await run({ blank: true }, async (m, l) => {
    await click(l, m.item());
    assert.ok(!m.shown());
    assert.strictEqual(m.toast(), '本文が空です');
    l.fire('onPageOpen', 'pday1');
    await l.drain(80);
    assert.strictEqual(m.item(), undefined);
  });
});

test('PM-8: 開いた後に始まりの行が消えていたら、断って知らせる', T, () => run({}, async (m, l) => {
  await click(l, m.item());
  await m.fill('2026-12-23', '16:00');
  const { page } = l.call('page.get', { id: l.made.id });
  l.call('block.remove', { pageId: l.made.id, blockId: page.blocks[2].id });
  await click(l, $(l, 'mtgOk'), 200);
  assert.strictEqual(m.toast(), 'ページが変わりました。もう一度開いてください。');
  assert.ok(m.shown());
  assert.ok(l.call('pages.list', {}).some((p) => p.id === l.made.id));
}));

test('PM-9: AI の一覧と頭の行は、分からない長さを出さない（分かる長さは今までどおり）', () => {
  const e = { id: 'p1', title: TITLE, date: '2026-12-23', durationSec: 0 };
  assert.ok(!F.meetingLine(e).includes('長さ'));
  assert.ok(F.meetingLine({ ...e, durationSec: 60 }).includes('長さ 1:00'));
  const md = (durationSec) => F.meetingMarkdown({ ...e, durationSec, createdAt: '2026-12-23T07:00:00.000Z', blocks: [], memo: '' }, [{ id: 's1', text: 'はい' }], { includeTranscript: true }).text;
  assert.ok(!/長さ|NaN/.test(md(0)) && md(0).includes('\ns1 はい'), md(0));
  assert.ok(md(60).includes('- 長さ: 1:00'));
});
