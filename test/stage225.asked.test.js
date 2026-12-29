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
const K = require('../src/asked');
const SW = require('../src/summaryWrite');
const memoTypes = require('../src/memoTypes');
const quality = require('../src/quality');
const lib = require('../src/mainlib');
const { citeStatOf } = require('../src/pagerules');
const BT = require('../src/blockTree');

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

const LEFT = ['みかんの色', '傘の有無', '歩く道3本'];
const heard = (md, left = LEFT) => K.readAnswer(md, left);
const SUM = '## 決定事項\n- 会場は東の部屋にする';

test('頼む文: チェックの無い項目に番号を付け、同じ名前の例があれば添える。1つも無ければ何も足さない', () => {
  assert.deepStrictEqual(K.leftOf(ASKED), ['みかんの色']);
  for (const v of [undefined, null, { v: 2 }]) assert.deepStrictEqual(K.leftOf(v), []);
  assert.strictEqual(K.askText([], []), '');
  const t = K.askText(LEFT, [{ name: '果物', items: [{ name: 'みかんの色', ex: '「何色ですか」' }, { name: '傘の有無', ex: '' }, { name: 'りんごの数', ex: '「いくつ」' }] }]);
  assert.ok(t.startsWith('\n\n') && t.includes('## 聞けた項目の番号'));
  assert.ok(t.endsWith('\n1. みかんの色（聞き方の例: 「何色ですか」）\n2. 傘の有無\n3. 歩く道3本'), t);
  const base = lib.buildClaudeInput({ memoText: 'a', plain: 'b', template: 'c' });
  assert.strictEqual(lib.buildClaudeInput({ memoText: 'a', plain: 'b', template: 'c', more: K.askText([]) }), base);
  assert.strictEqual(lib.buildClaudeInput({ memoText: 'a', plain: 'b', template: 'c', more: t }), base + t);
});

test('答えの読み: 見出しの形と番号の書き方の揺れを読み、項目の名前の中の数は番号と読まない。読めない・知らない番号だけ・節が2つなら null', () => {
  const at = (body, head = '## 聞けた項目の番号') => `${SUM}\n\n${head}\n${body}`;
  const ok = [['1、3', [0, 2]], ['- 1\n- 3', [0, 2]], ['１，３', [0, 2]], ['1番、3番', [0, 2]], ['1. みかんの色\n2. 傘の有無', [0, 1]], ['1. 歩く道3本', [0]], ['2, 9', [1]], ['なし', []], ['- 「なし」。', []], ['1、2、3', [0, 1, 2]]];
  for (const head of ['## 聞けた項目の番号', '■ 聞けた項目の番号', '**聞けた項目の番号**', '### 聞けた項目の番号（文字起こしから）']) {
    for (const [body, want] of ok) assert.deepStrictEqual(heard(at(body, head)), { md: `${SUM}\n`, heard: want.map((i) => LEFT[i]) }, `${head} ${body}`);
  }
  for (const body of ['', '9', '分かりません', '歩く道3本']) assert.deepStrictEqual(heard(at(body)), { md: `${SUM}\n`, heard: null }, body);
  assert.deepStrictEqual(heard(`${at('1')}\n## 聞けた項目の番号\n2`), { md: `${SUM}\n`, heard: null });
  assert.deepStrictEqual(heard(SUM), { md: SUM, heard: null });
  assert.deepStrictEqual(heard(`${SUM}\n\n1、3\n`), { md: SUM, heard: null }, '見出しの無い番号の行が残った');
  assert.deepStrictEqual(heard('## 決定事項\n- 3本にする').md, '## 決定事項\n- 3本にする');
});

const page = (o = {}) => ({ meetingType: 'sales', createdAt: '2026-12-25T01:02:03.000Z', memo: '', ...o });
const SCORE = ['## 打ち合わせの質（採点）', ...quality.AI_AXES.map((a) => `${a.line}: 4 | 会場は東の部屋にする`)].join('\n');
const segs = [{ id: 's1', atMs: 0, text: '会場は東の部屋にすると決めました', src: 'mic' }];
const make = (md, o = {}) => SW.prepareSummary({ md, page: page(), segments: segs, score: true, template: memoTypes.buildTemplate({ meetingType: 'sales', score: true }), at: '2026-12-25T01:02:03.000Z', ...o });
const texts = (b) => [b.type, b.text, (b.children || []).map((c) => c.text)];

test('要約の組み立て: 一覧は最後の1つのトグル見出しで、点・出典の数・ほかの行は一覧の無いときと同じ。採点の節の前でも後ろでも読める', () => {
  const plain = make(`${SUM}\n${SCORE}`);
  assert.ok(plain.quality && plain.asks === '' && plain.blocks.every((b) => b.mark !== 'asks'));
  for (const md of [`${SUM}\n## 聞けた項目の番号\n1\n${SCORE}`, `${SUM}\n${SCORE}\n**聞けた項目の番号**\n1`]) {
    const m = make(md, { left: LEFT });
    const last = m.blocks.pop();
    assert.deepStrictEqual([texts(last), last.toggle, last.level, last.mark, last.citeState, last.open], [['heading', '聞けなかった項目', ['傘の有無', '歩く道3本']], true, 2, 'asks', undefined, undefined]);
    assert.ok(last.children.every((c) => c.type === 'bullet' && c.mark === 'asks' && c.citeState === 'manual'));
    assert.deepStrictEqual([m.asks, m.quality, m.citeStat, m.blocks.map(texts)], ['ai', plain.quality, plain.citeStat, plain.blocks.map(texts)]);
  }
});

test('要約の組み立て: 読めなければチェックだけで作る。全部聞けたら見出しも無い。AI が自分で書いた同じ名前の節は外す', () => {
  const list = (m) => m.blocks.filter((b) => b.text === '聞けなかった項目').map((b) => (b.children || []).map((c) => c.text));
  const a = make(SUM, { left: LEFT });
  assert.deepStrictEqual([a.asks, list(a)], ['checks', [LEFT]]);
  const b = make(`${SUM}\n## 聞けた項目の番号\n1、2、3`, { left: LEFT });
  assert.deepStrictEqual([b.asks, list(b)], ['ai', []]);
  const c = make(`${SUM}\n## 聞けなかった項目\n- うその項目\n**聞けた項目の番号**\nなし`, { left: LEFT });
  assert.deepStrictEqual([c.asks, list(c), c.blocks.some((x) => x.text === 'うその項目')], ['ai', [LEFT], false]);
});

test('画面の並び: 一覧はいつも最後（次に気をつけることの後ろ）', () => {
  const m = make('## 次に気をつけること\n- 先に聞く\n## 決定事項\n- 会場は東の部屋にする\n## 課題・要望（N）\n- 広い所', { left: LEFT, score: false });
  assert.strictEqual(memoTypes.orderForView(m.blocks).pop(), m.blocks.length - 1);
});

// ---------------------------------------------------------------- 議事録の中の一覧と、Claude の書き戻し
const SEG = [{ id: 's1', atMs: 0, text: '会場は東の部屋にすると決めました' }];
function withPage(blocks, fn, o = {}) {
  const t = tmpDb();
  try {
    const { db } = t.open();
    call(db, 'meeting.finalize', { pageId: 'pq1', page: { title: titleAt('2026-12-25T01:02:03.000Z'), blocks, meetingType: 'sales', asked: ASKED, ...o }, segments: SEG });
    const read = () => call(db, 'page.get', { id: 'pq1' }).page;
    const write = (md, more = {}) => { const r = call(db, 'mcp.writeSummary', { pageId: 'pq1', baseRev: read().rev, md, ...more }, 'mcp'); return [r, read()]; };
    fn({ db, read, write });
  } finally { t.done(); }
}
const sum = (left = ['みかんの色', '傘の有無']) => make(`${SUM}\n## 聞けた項目の番号\nなし`, { left, score: false }).blocks;
const NEW = '## 決定事項\n- 会場は西の部屋にする';

test('議事録: 一覧は出典の数に入らず、見出しを1回消すと中の項目も消え、元に戻せる', T, () => {
  withPage(sum(), ({ db, read }) => {
    const p = read();
    const head = p.blocks[p.blocks.length - 1];
    assert.deepStrictEqual([texts(head), head.mark, head.children.map((c) => c.mark)], [['heading', '聞けなかった項目', ['みかんの色', '傘の有無']], 'asks', ['asks', 'asks']]);
    assert.strictEqual(citeStatOf(p.blocks).total, 1);
    call(db, 'block.remove', { pageId: 'pq1', blockId: head.id }, 'app');
    const tx = `a:q-${String(n).padStart(6, '0')}`;
    assert.ok(!BT.flattenBlocks(read().blocks).some((b) => /聞けなかった|みかん|傘/.test(b.text)));
    call(db, 'edit.revert', { pageId: 'pq1', steps: [tx] }, 'app');
    assert.deepStrictEqual(texts(read().blocks.pop()), ['heading', '聞けなかった項目', ['みかんの色', '傘の有無']]);
  });
});

test('書き戻し: 今の一覧を、人が直した所もそのまま最後に引き継ぎ、文の中の同じ名前の節は外す', T, () => {
  for (const md of [NEW, `${NEW}\n\n## 聞けなかった項目\n- みかんの色\n## 次に気をつけること\n- 先に聞く`]) withPage(sum(), ({ db, read, write }) => {
    const head = read().blocks.pop();
    call(db, 'block.update', { pageId: 'pq1', blockId: head.children[0].id, patch: { text: 'みかんの色と形' } }, 'app');
    const [, p] = write(md);
    assert.deepStrictEqual(p.blocks.filter((b) => /聞けなかった/.test(b.text)).map(texts), [['heading', '聞けなかった項目', ['みかんの色と形', '傘の有無']]]);
    assert.strictEqual(p.blocks[p.blocks.length - 1].id, head.id);
  });
  withPage(sum(), ({ db, read, write }) => {   // 見出しの字を直した一覧
    const head = read().blocks.pop();
    call(db, 'block.update', { pageId: 'pq1', blockId: head.id, patch: { text: '次に聞くこと' } }, 'app');
    const [, p] = write(`${NEW}\n## 次に聞くこと\n- みかんの色`);
    assert.deepStrictEqual(p.blocks.map(texts), [['heading', '決定事項', []], ['bullet', '会場は西の部屋にする', []], ['heading', '次に聞くこと', ['みかんの色', '傘の有無']]]);
  });
});

test('書き戻し: 要約の無い議事録では、チェックだけで作る。人が消した一覧・商談でない会議・チェックの無い議事録には足さない', T, () => {
  const after = (blocks, o, md = NEW, more) => { let out; withPage(blocks, ({ write }) => { out = write(md, more)[1].blocks.map(texts); }, o); return out; };
  const only = [['heading', '決定事項', []], ['bullet', '会場は西の部屋にする', []]];
  assert.deepStrictEqual(after([]), [...only, ['heading', '聞けなかった項目', ['みかんの色']]]);
  assert.deepStrictEqual(after(sum([])), only);
  assert.deepStrictEqual(after([], { meetingType: 'standup' }), only);
  assert.deepStrictEqual(after([], {}, NEW, { meetingType: 'standup' }), only);
  assert.deepStrictEqual(after([], { asked: undefined }, `${NEW}\n## 聞けなかった項目\n- 自分の節`), [...only, ['heading', '聞けなかった項目', []], ['bullet', '自分の節', []]]);
});

test('一覧の見つけ方: トグルをやめて中の行が後ろに並んだ形も、次の見出しの前まで', () => {
  const h = { id: 'b1', type: 'heading', text: '聞けなかった項目' }; const r = { id: 'b2', type: 'bullet', text: 'みかんの色' }; const x = { id: 'b3', type: 'heading', text: '決定事項' };
  assert.deepStrictEqual(K.listIn([x, h, r]), [h, r]);
  assert.deepStrictEqual(K.listIn([h, r, x]), [h, r]);
  assert.deepStrictEqual(K.listIn([{ ...h, toggle: true }, r]), [{ ...h, toggle: true }]);
  assert.deepStrictEqual(K.listIn([x, r]), []);
});
