/*
 * hc-measure.test.js — ハラスメントチェックの当たり具合を測る道具（tools/hc-measure.js）
 * 計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 4。本物の claude は走らせない。台本は作り話。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../tools/hc-measure');
const G = require('../src/hc/judge');

const ROOT = path.join(__dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hcm-'));
const ROWS = [
  '1\t00:00\tマイク\t始めます。', '2\t00:05\tPC\tはい。', '3\t00:11\tマイク\tこの仕事、向いてないんじゃない。', '4\t00:20\tPC\tすみません。',
  '5\t61:02\tマイク\tでは次です。', '6\t61:09\tPC\tやばいですね、これ。',
];
const KEY = [
  { m: 1, a: 1, b: 2, id: 'o1', cat: 'O普通', hit: [] },
  { m: 1, a: 3, b: 4, id: 'p1', cat: 'P2', subtle: true, hit: [3] },
  { m: 1, a: 5, b: 5, id: 'p2', cat: 'S1', hit: [5] },
  { m: 2, a: 1, b: 4, id: 'o2', cat: 'O普通', hit: [] },
];
function set({ mark = {}, files = {} } = {}) {
  const d = tmp();
  fs.writeFileSync(path.join(d, '01.txt'), `${ROWS.join('\n')}\n`);
  fs.writeFileSync(path.join(d, '02.txt'), `${ROWS.slice(0, 4).join('\n')}\n`);
  fs.writeFileSync(path.join(d, M.MARK), JSON.stringify({ schema: 1, fictional: true, sec: 7200, key: KEY, ...mark }));
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(d, n), t);
  return d;
}
const items = (...ns) => ({ ok: true, text: JSON.stringify({ items: ns.map((n) => ({ n, code: 'P2' })) }) });

test('HC-T4: 台本を読む。アプリと同じ道を通した字は、台本の字と1字も違わない', () => {
  const s = M.readSet(set());
  assert.deepStrictEqual(s.meets.map((m) => m.m), [1, 2]);
  assert.strictEqual(s.sec, 7200);
  assert.strictEqual(G.partsOf(s.meets[0].segments)[0].text, `${ROWS.join('\n')}\n`);
});

test('HC-T4: 台本のフォルダのほかは断る（議事録の置き場・印の無いフォルダ・作り話と書いていない印・余分なファイル）', () => {
  const bad = (d) => assert.throws(() => M.readSet(d), (e) => e.code === 'NOT_SCRIPT' && !/始めます/.test(e.message));
  bad(path.join(tmp(), '無い'));
  bad(tmp());
  bad(set({ mark: { fictional: false } }));
  bad(set({ mark: { fictional: 'true' } }));
  bad(set({ mark: { key: undefined } }));
  bad(set({ files: { 'natsu.db': 'x' } }));
  bad(set({ files: { 'メモ.txt': '1\t00:00\tマイク\tはい。' } }));
  const sub = set(); fs.mkdirSync(path.join(sub, 'segbuf')); bad(sub);
  // 印を置いても、データの置き場は台本にならない
  const data = set({ files: { 'settings.json': '{}' } }); bad(data);
  bad(set({ files: { '03.txt': '会議のメモ\n' } }));
  bad(set({ files: { '03.txt': '1\t00:00\tマイク\tはい。\n3\t00:01\tPC\tはい。\n' } }));
  bad(set({ mark: { key: [...KEY, { m: 9, a: 1, b: 1, id: 'x', cat: 'P1', hit: [1] }] } }));
});

test('HC-T4: 偽の答えで数える: 見つけた・見落とした・余計・場面の外・行がちょうど。読めなかった会議は、どの数にも入れない', async () => {
  const s = M.readSet(set());
  const answers = [items(3, 4, 6), items(2)];
  const seen = [];
  const r = await M.runSet(s, { ask: async (q) => { seen.push(q); return answers.shift(); } });
  assert.deepStrictEqual(seen.map((q) => [q.system === G.SYSTEM, q.ask === G.ASK]), [[true, true], [true, true]]);
  const c = M.score(s, r.runs);
  assert.deepStrictEqual({ found: c.found, want: c.want, extra: c.extra, clean: c.clean, stray: c.stray, exact: c.exact, unread: c.unread }, { found: 1, want: 2, extra: 1, clean: 2, stray: 1, exact: 1, unread: [] });
  assert.deepStrictEqual(c.subtle, { found: 1, want: 1 });
  assert.deepStrictEqual(c.cats.P2, { found: 1, all: 1 });
  assert.deepStrictEqual(c.cats.S1, { found: 0, all: 1 });
  assert.deepStrictEqual(c.missed, ['p2']); assert.deepStrictEqual(c.extras, ['o2']);
  assert.strictEqual(c.extraPerHour, 1, '余計 1 件と、場面の外 1 件。台本は 2 時間');

  const un = M.score(s, [{ m: 1, ok: false, code: 'timeout', items: [] }, r.runs[1]]);
  assert.deepStrictEqual([un.found, un.want, un.clean, un.unread], [0, 0, 1, [{ m: 1, code: 'timeout' }]]);
  assert.strictEqual(un.extraPerHour, null, '全部を読めていないのに、1 時間あたりを出した');
});

test('HC-T4: 読めない答えは3回まで頼む。長すぎる時は半分に分ける。上限などの時は、そこで止めて残りを頼まない', async () => {
  const s = M.readSet(set());
  let n = 0;
  const bad = await M.runSet(s, { ask: async () => { n += 1; return { ok: true, text: '候補はありません' }; } });
  assert.strictEqual(n, 6);
  assert.deepStrictEqual(bad.runs.map((r) => [r.ok, r.code]), [[false, 'bad-reply'], [false, 'bad-reply']]);

  const sizes = [];
  const split = await M.runSet({ ...s, meets: s.meets.slice(0, 1) }, { ask: async ({ input }) => { sizes.push(input.length); return sizes.length === 1 ? { ok: false, code: 'too-long' } : items(); } });
  assert.ok(sizes.length > 2 && sizes.slice(1).every((x) => x < sizes[0]), sizes.join());
  assert.strictEqual(split.runs[0].ok, true);

  let k = 0;
  const lim = await M.runSet(s, { ask: async () => { k += 1; return { ok: false, code: 'limit' }; } });
  assert.strictEqual(k, 1); assert.strictEqual(lim.stopped, 'limit'); assert.deepStrictEqual(lim.runs, []);
});

test('HC-T4: 続きから測れる（済んだ会議は頼まない）', async () => {
  const s = M.readSet(set());
  const asked = [];
  const r = await M.runSet(s, { done: [{ m: 1, ok: true, items: [] }], ask: async ({ input }) => { asked.push(input); return items(); } });
  assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual(r.runs.map((x) => x.m), [1, 2]);
});

test('HC-T4: 結果の置き場はリポジトリの外だけ。--yes が無ければ、Claude を探しもしない', async () => {
  const out = []; const io = { say: (l) => out.push(l), makeAsk: () => { throw new Error('探した'); }, version: () => { throw new Error('探した'); } };
  const d = set();
  assert.strictEqual(await M.main([d, `--out=${path.join(ROOT, 'r.json')}`, '--yes'], io), 2);
  assert.strictEqual(await M.main([d, `--out=${path.join(tmp(), 'r.json')}`], io), 0);
  assert.match(out.join('\n'), /2 回/); assert.match(out.join('\n'), /--yes/);
  assert.strictEqual(await M.main([], io), 2);
  assert.strictEqual(await M.main([d], io), 2);
});

test('HC-T4: 測った結果に、モデル・Claude Code の版・指示のハッシュを書く。違う版の結果には足さない', async () => {
  const d = set(); const file = path.join(tmp(), 'r.json'); const out = [];
  const io = (version, asked) => ({ say: (l) => out.push(l), makeAsk: () => async () => { asked.n += 1; return items(3); }, version: () => version });
  const a = { n: 0 };
  assert.strictEqual(await M.main([d, `--out=${file}`, '--repeat=2', '--yes'], io('9.9.9', a)), 0);
  assert.strictEqual(a.n, 4);
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(r.model, require('../src/claude-cli').CLAUDE_MODEL);
  assert.strictEqual(r.version, '9.9.9'); assert.match(r.system, /^[0-9a-f]{64}$/); assert.strictEqual(r.rounds.length, 2);
  const b = { n: 0 };
  assert.strictEqual(await M.main([d, `--out=${file}`, '--repeat=2', '--yes'], io('9.9.9', b)), 0);
  assert.strictEqual(b.n, 0, '済んだ測りをやり直した');
  assert.strictEqual(await M.main([d, `--out=${file}`, '--yes'], io('9.9.10', b)), 2);
  assert.strictEqual(b.n, 0);
});

test('HC-T4: 続きの途中でまた止まっても、前に読めた会議の結果を失わない', async () => {
  const d = set(); const file = path.join(tmp(), 'r.json');
  const io = (answers) => ({ say: () => {}, version: () => '1', makeAsk: () => async () => answers.shift() });
  const no = () => ({ ok: true, text: 'x' }); const lim = { ok: false, code: 'limit' };
  assert.strictEqual(await M.main([d, `--out=${file}`, '--yes'], io([no(), no(), no(), items(2)])), 0);
  assert.strictEqual(await M.main([d, `--out=${file}`, '--yes'], io([no(), no(), no()])), 0);
  const runs = JSON.parse(fs.readFileSync(file, 'utf8')).rounds[0];
  assert.deepStrictEqual(runs.map((r) => [r.m, r.ok]), [[1, false], [2, true]]);
  assert.strictEqual(await M.main([d, `--out=${file}`, '--yes'], io([lim])), 1);
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).rounds[0].length, 2);
});

test('HC-T4: 1 時間あたりの余計は、場面の数でなく候補の件数で出す（長い会議を1つの場面にしても、少なく見えない）', async () => {
  const s = M.readSet(set({ mark: { sec: 3600, key: [{ m: 1, a: 1, b: 5, id: 'long', cat: 'O普通', hit: [] }] } }));
  const c = M.score(s, [{ m: 1, ok: true, items: [1, 2, 3, 6].map((n) => ({ n, code: 'P2' })) }, { m: 2, ok: true, items: [] }]);
  assert.deepStrictEqual([c.extra, c.extraItems, c.stray, c.extraPerHour], [1, 3, 1, 4]);
});

test('HC-T4: 結果を台本のフォルダの中には置かせない（次から台本と認められなくなる）', async () => {
  const d = set();
  assert.strictEqual(await M.main([d, `--out=${path.join(d, 'r.json')}`, '--yes'], { say: () => {}, makeAsk: () => { throw new Error('探した'); } }), 2);
});
