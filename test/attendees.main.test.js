/*
 * attendees.main.test.js — 出席者の入力と題名の自動の書き換えを main につないだ所（計画 docs/plans/2026-12-28-attendees.md の決めたこと 4・10・14〜22）
 * 偽の Electron の上で main.js を本当に動かす。社名と氏名はどれも作り物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const T = { timeout: sceneTimeout(60000) };
const run = (steps, more = []) => new Promise((resolve, reject) => {
  const args = [RUN, 'text', `--mic-feed=${JSON.stringify([['wait-settled'], ['sleep', 1500], ...steps])}`, '--settings-add={}', '--packaged', '--relay=text', ...more];
  execScene(process.execPath, args, { env: process.env, maxBuffer: 1 << 26, timeout: 50000 }, (err, out, errText) => {
    if (err) { reject(new Error(`mainrun が失敗: ${err.message}\n${errText}`)); return; }
    resolve(JSON.parse(out.trim().split('\n').pop()));
  });
});
const main = (...a) => ['ipc-from', 'main', ...a];
const got = (o, ch) => o.ipc.filter(([c]) => c === ch).map(([, r]) => r);
const at = (company, people, us = []) => ({ v: 1, them: [{ company, people }], us });
const GET = main('attend:get');
const set = (n, v, pending) => main('attend:set', { key: `@attend${n}`, v, ...(pending ? { pending } : {}) });
const END = [['stop'], ['wait-pages', 1]];
const people = (o) => o.pageMemos.map((p) => p.attendees);
const NAMES = /見本商事|山田|鈴木|佐藤/;
const quiet = (o) => assert.ok(!NAMES.test(JSON.stringify([o.engineLog, o.mainSentAll.filter(([ch]) => ch !== 'page:updated')])), '記録か知らせに氏名がある');

test('録音の前に入れた出席者が、始めた会議に移り、議事録に残る。始める前の印で届いた字も受ける。打ちかけは、止めたときにブロックになる', T, async () => {
  const o = await run([main('meeting:prepare'), GET, set(0, at('見本商事', ['山田 太郎'])), main('meeting:start'), GET,
    set(0, at('見本商事', ['山田 太郎'], ['鈴木 一郎'])), set(1, at('見本商事', ['山田 太郎'], ['鈴木 一郎']), { them: ['佐藤'], us: '' }), ['sleep', 1200], ['snap', 'live'], GET, ['seg', 2], ...END, GET]);
  const [a, b, c, last] = got(o, 'attend:get');
  assert.deepStrictEqual([a.v, b.v, b.key !== a.key, c.v, c.pending, last], [null, at('見本商事', ['山田 太郎']), true, at('見本商事', ['山田 太郎'], ['鈴木 一郎']), { them: ['佐藤'], us: '' }, null]);
  assert.deepStrictEqual(got(o, 'attend:set'), Array(3).fill({ ok: true }));
  const want = at('見本商事', ['山田 太郎', '佐藤'], ['鈴木 一郎']);
  assert.deepStrictEqual(o.snaps.live.draft.attendees, want, '下書きには、打ちかけもブロックで残る');
  assert.deepStrictEqual(people(o), [want]);
  quiet(o);
});

test('口は本体の窓からだけ。違う会議の印・形の違う頼みは断り、前の会議の出席者は次の会議に入らない', T, async () => {
  const v = at('見本商事', ['山田']);
  const o = await run([['start'], GET, ['ipc-from', 'overlay', 'attend:get'], ['ipc-from', 'overlay', 'attend:set', { key: '@attend0', v }], main('attend:set', { key: 'r1', v }), main('attend:set'),
    set(0, { v: 2 }), set(0, at('見本商事', ['a\nb'])), set(0, v), ['seg', 2], ...END, ['start'], GET, set(0, at('見本商事', ['山田', '佐藤'])), GET, ['seg', 2], ['stop'], ['wait-pages', 2], ['sleep', 300]]);
  const g = got(o, 'attend:get');
  assert.deepStrictEqual([g[1], g[2].v, g[3].v], [null, null, null]);
  assert.deepStrictEqual(got(o, 'attend:set').map((r) => r.ok), [false, false, false, false, false, true, true]);
  assert.deepStrictEqual(people(o).filter(Boolean), [at('見本商事', ['山田', '佐藤'])], '締めた後に届いた字は、その会議の議事録に入る');
  assert.strictEqual(people(o).length, 2);
  quiet(o);
});

test('止めた後は打ちかけを受けない。締めの答えを待つ間に届いた出席者は、その議事録に入る', T, async () => {
  const o = await run([['start'], GET, ['seg', 2], set(0, at('見本商事', ['山田'])), ['ipc', 'meeting:toggle'], set(0, at('見本商事', ['山田']), { them: ['す'], us: 'す' }), ['final-only'], set(0, at('見本商事', ['山田', '佐藤'])), ['wait-finalized'], ['sleep', 500]], ['--finalize-delay=1200']);
  assert.deepStrictEqual(got(o, 'attend:set'), Array(3).fill({ ok: true }));
  assert.deepStrictEqual(people(o), [at('見本商事', ['山田', '佐藤'])]);
  assert.ok(o.mainSentAll.some(([ch]) => ch === 'page:updated'));
  const p = await run([['start'], GET, ['seg', 2], ['ipc', 'meeting:toggle'], set(0, at('見本商事', ['山田']), { them: ['す'], us: 'す' }), ['final-only'], ['wait-finalized'], ['sleep', 300]]);
  assert.deepStrictEqual(people(p), [at('見本商事', ['山田'])]);
});

test('途中で落ちても、出席者が戻る。発言もメモも無くても、出席者があれば議事録にする', T, async () => {
  const dirs = [0, 1].map(() => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-att-')), 'u'));
  const v = at('見本商事', ['山田']);
  await Promise.all(dirs.map((d, i) => run([['start'], GET, set(0, v), ...(i ? [] : [['seg', 2]])], [`--keep-user-data=${d}`])));
  const back = await Promise.all(dirs.map((d) => run([['wait-pages', 1]], [`--keep-user-data=${d}`])));
  assert.deepStrictEqual(back.map(people), [[v], [v]]);
});

const SUM = ['--sum', '--claude=ok', '--claude-stdin', '--sum-md=title'];
const asked = (o) => o.hc.claude.filter((c) => c.kind === 'p').map((c) => c.stdinText);
const pageOf = (o) => got(o, 'page.get').at(-1).page;

test('要約: 出席者を頭に、題名の頼みを終わりに足し、題名を「社名　用件」に替える。出席者に居る担当だけを残す。人が直した題名は、作り直しても残り、もう頼まない', T, async () => {
  const o = await run([['start'], GET, main('meeting:set-type', 'sales'), set(0, at('見本商事', ['山田 太郎'], ['鈴木 一郎'])), ['seg', 2], ...END, ['sleep', 3000], ['app-call', 'page.get'],
    main('page:summarize', '@page'), ['app-call', 'page.setTitle', { title: '人の題名' /* 利用者が付け直した題名（D77） */ }], main('page:summarize', '@page'), ['app-call', 'page.get']], SUM);
  const texts = asked(o);
  assert.strictEqual(texts.length, 3);
  assert.ok(texts[0].startsWith('【出席者】\n') && /相手方: 見本商事（山田 太郎）/.test(texts[0]) && texts[0].includes('## 議事録の題名'));
  assert.ok(texts[1].includes('## 議事録の題名'), '自分で付けた題名は、作り直すと付け直す');
  assert.ok(!texts[2].includes('議事録の題名'));
  const first = got(o, 'page.get')[0].page;
  assert.deepStrictEqual([first.title, first.autoTitle], ['見本商事　在庫の入れ替えの提案', '見本商事　在庫の入れ替えの提案']);
  assert.ok(!JSON.stringify(first.blocks).includes('議事録の題名'));
  const todos = first.blocks.filter((b) => b.type === 'todo');
  assert.deepStrictEqual(todos.map((b) => b.assignee || ''), ['山田 太郎', '']);
  assert.ok(!todos[0].dueRaw, '出席者は期限の裏付けにならない');
  assert.strictEqual(pageOf(o).title, '人の題名');
  assert.ok(!NAMES.test(JSON.stringify(o.engineLog)), '記録に氏名がある');   // 題名は一覧の知らせに載る
});

test('要約: 1on1 は用件を頼まず「1on1　氏名」。題名が人の物で出席者も無ければ、頼む文に何も足さない', T, async () => {
  const [one, none] = await Promise.all([
    run([['start'], GET, main('meeting:set-type', 'oneonone'), set(0, at('', [], ['鈴木 一郎'])), ['seg', 2], ...END, ['sleep', 3000], ['app-call', 'page.get']], SUM),
    run([['start'], ['seg', 2], ...END, ['sleep', 2500], ['app-call', 'page.setTitle', { title: '人の題名' /* 利用者が付け直した題名（D77） */ }], main('page:summarize', '@page'), ['app-call', 'page.get']], SUM),
  ]);
  assert.ok(!asked(one)[0].includes('議事録の題名'));
  assert.strictEqual(pageOf(one).title, '1on1　鈴木 一郎');
  const t = asked(none).at(-1);
  assert.ok(!t.includes('【出席者】') && !t.includes('議事録の題名'));
  assert.strictEqual(pageOf(none).title, '人の題名');
});
