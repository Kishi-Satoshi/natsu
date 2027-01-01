/* stage222.ai-words.test.js — 0.22.2 Task A（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く（おすすめ）」・RF2212-5）
 *  書き戻しと戻しの見せる字から「Claude」を外し「AI」と書く（ChatGPT も同じ口で書くため）。変えるのは画面などに見せる字だけで、
 *  保存する値（actor・作成者と最終更新者の claude・route.summary.by の claude）と要約の文そのものは変えない。
 *  画面の場面（窓の見出しと注・「···」の項目・左下の知らせ・戻す前の確かめ・戻せなかった字・打ちかけの字）は stage180.app・ゴミ箱の注は stage150.app・
 *  データベースの表の作成者のセルと絞り込みの名前は stage160.app で見る。ここは字の表・見張り・作成者の名前で絞る道具・保存する値。
 * データベース・列・行の名前は作った物。
 */
'use strict';
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sqlite = require('node:sqlite');
const tools = require('../src/mcp/tools');
const DQ = require('../src/mcp/dbQuery');
const DM = require('../src/dbModel');
const lib = require('../src/mainlib');
// D263: 議事録の上の行（文字起こしの方法は pagerules.sttText、要約の経路は routeLabel）
const { sttText } = require('../src/pagerules');
const way = (route, label) => [...[sttText({ route }, label)].filter(Boolean).map((t) => `文字起こし: ${t}`), ...lib.routeLabel(route)];
const { mcpDb } = require('./helpers/mcpdb');

const T = { timeout: 60000 };
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const NOW = () => new Date('2026-12-12T03:00:00.000Z');

// ---------------------------------------------------------------- AI-1: 見張り（RF2212-5）
// 注（<!-- -->・/* */・行の // の後ろ）を外した字。「://」（URL）の // は注と見ない。古い版の説明の注は残してよい（利用者に見えない）
function withoutComments(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''))   // 行の番号を保つ
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ''))
    .split('\n').map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1')).join('\n');
}
function srcFiles(dir = path.join(ROOT, 'src')) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...srcFiles(p));
    else if (/\.(js|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
// 書き戻しと戻しの道で「Claude」を書いていた字の形（0.22.1 まで）
const OLD_WORDS = ['Claude の変更', 'Claude が「', 'Claude が${', 'Claude が書き換え', 'Claude（本人）', 'Claude を起動し直すと', 'Claude には出'];

test('AI-1・RF2212-5: src の見せる字（注を除く）に、書き戻しと戻しの古い字「Claude の変更」「Claude が「」「Claude（本人）」ほかが無い', () => {
  // 見張りが見張れること: 0.22.1 の行の形（注を外しても残る）には当たり、注の中だけなら当たらない
  const old = [
    "  const CLAUDE_POP = 'Claude の変更を戻す';",
    '    if (what === \'create\') { const id = ids[0]; toast(`Claude が「${await claudeTitleOf(id)}」を作りました`, { label: \'開く\', run: () => openPageTab(id) }); return; }',
    "    ? `Claude が${claudeTime(s.at)}に${CLAUDE_WORDS[s.what]}前の形に戻します。`",
    "  else if (by === 'claude') out.push('🤖 要約: Claude（本人）');   // 0.18.0 CS-2",
    "  newer: 'NaTsu が新しくなっています。Claude を起動し直すと読めます。',",
    '      <div class="tpnote" id="trashNote">ゴミ箱のページは、戻すまで一覧と検索と Claude には出ません</div>',
  ];
  for (const l of old) assert.ok(OLD_WORDS.some((w) => withoutComments(l).includes(w)), `見張りが古い字を見つけない: ${l}`);
  assert.ok(!OLD_WORDS.some((w) => withoutComments('  x();   // ［Claude の変更を戻す］の窓も\n<!-- Claude が「題名」 -->').includes(w)), '注の中の字に当たった');
  assert.ok(withoutComments("  const u = 'https://example.invalid/'; const s = 'Claude の変更';").includes('Claude の変更'), 'URL の後ろの字を注と見た');
  const hits = [];
  for (const f of srcFiles()) {
    const lines = withoutComments(fs.readFileSync(f, 'utf8')).split('\n');
    lines.forEach((l, i) => { for (const w of OLD_WORDS) if (l.includes(w)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${w}`); });
  }
  assert.deepStrictEqual(hits, []);
});

// ---------------------------------------------------------------- AI-2: 字の表（決めたこと 7 のアプリの字）
const UNDO_HINT = 'NaTsu のページの「···」→［AI の変更を戻す］で戻せます。';
test('AI-2・決めたこと 7: 字の表（道具の答えの戻し方・誤りの字 newer・議事録の上の行・作成者と最終更新者の名前・窓の見出しと注・ゴミ箱の注・mcpFix）', () => {
  // 書く道具の答えの最後の行（UNDO_HINT）。D77: 偽の DB の答えの題名（会議の題名の形でない）
  assert.deepStrictEqual(tools.WRITES.update_action_item.answer({ title: '題' }, {}, { kind: 'meeting' }), ['NaTsu に書きました。', '# 題', UNDO_HINT]);
  // 誤りの字 newer（起動し直すアプリの名前を AI の名前に依らない字に）
  assert.strictEqual(tools.ERROR_TEXT.newer, 'NaTsu が新しくなっています。AI のアプリ（Claude デスクトップや ChatGPT）を起動し直すと読めます。');
  // 議事録の上の行（保存する値 by は claude のまま。ほかの札は変えない）
  assert.deepStrictEqual(way({ summary: { by: 'claude' } }, ''), ['要約: AI（書き戻し）']);   // 0.22.2 AQ2212-15「この欄の絵文字を全部外す（おすすめ）」で意図して変えた
  assert.deepStrictEqual(way({ summary: { by: 'claude-code' } }, ''), ['要約: Claude']);   // 0.22.2 AQ2212-15「この欄の絵文字を全部外す（おすすめ）」で意図して変えた
  // 作成者・最終更新者（値は me・claude・system のまま）
  assert.deepStrictEqual(DM.WHO, ['me', 'claude', 'system']);
  assert.deepStrictEqual(['me', 'claude', 'system'].map((v) => DM.fmtCell({ id: 'x', name: 'x', type: 'cby' }, v)), ['自分', 'AI', 'NaTsu']);
  assert.strictEqual(DM.fmtCell({ id: 'x', name: 'x', type: 'mby' }, 'claude'), 'AI');
  // 画面の決まった字（HTML の中の字。<script> の中の字は stage180.app の場面で見る）
  const html = read('src/renderer/app.html');
  assert.ok(html.includes('<div class="mphead" id="claudePopHead">AI の変更を戻す</div>'), '窓の見出しが「AI の変更を戻す」でない');
  assert.ok(html.includes('<div class="tpnote" id="claudeNote">AI が書き換える前の形を、ページごとに 10 回分まで PC の中に残しています</div>'), '窓の注が「AI が書き換える前の形…」でない');
  // 字の点検（M6）で意図して変えた: 「AI のアプリ（MCP）」でなく「AI（Claude や ChatGPT）」
  assert.ok(html.includes('<div class="tpnote" id="trashNote">ゴミ箱のページは、戻すまで一覧と検索と、AI（Claude や ChatGPT）には出ません</div>'), 'ゴミ箱の注が「…AI（Claude や ChatGPT）には出ません」でない');
  // 左下の知らせ mcpFix（Claude デスクトップの登録の話なので「Claude デスクトップ」と書く。Task C で直した: CG-R13）
  assert.ok(read('src/main.js').includes("  mcpFix: 'Claude デスクトップへの登録を直します。Claude デスクトップを終了してから"), 'mcpFix の字が Claude デスクトップへの登録の話でない');
});

// ---------------------------------------------------------------- RT-1: 議事録の上の経路の行に絵文字を付けない
// 0.22.2 字の点検（計画の「字の点検と持ち主の答え（2026-12-12）」）: AQ2212-13（「🤖は使わないで。おすすめの案で。」の後に「絵文字は使わないで。」）・
// AQ2212-15「この欄の絵文字を全部外す（おすすめ）」。Claude デスクトップや ChatGPT が書き戻した要約（by claude）は「要約: AI（書き戻し）」
test('RT-1・rs-emoji・rs-emoji-stt・ai-route（AQ2212-13・AQ2212-15）: routeLabel のどの行にも絵文字が無く、書き戻した要約は「要約: AI（書き戻し）」', () => {
  const all = [
    [{ stt: { cloud: 3, local: 0, provider: 'openai' } }, 'OpenAI', ['文字起こし: オンライン（OpenAI）']],
    [{ stt: { cloud: 3, local: 2, provider: 'openai' } }, 'OpenAI', ['文字起こし: オンライン（OpenAI）とオフラインの両方']],
    [{ stt: { cloud: 0, local: 2 } }, '', ['文字起こし: オフライン']],
    [{ summary: { by: 'claude-code' } }, '', ['要約: Claude']],
    [{ summary: { by: 'codex' } }, '', ['要約: ChatGPT']],
    [{ summary: { by: 'local' } }, '', ['要約: オフライン']],
    [{ summary: { by: 'claude' } }, '', ['要約: AI（書き戻し）']],
  ];
  for (const [route, label, want] of all) {
    const got = way(route, label);
    assert.deepStrictEqual(got, want, JSON.stringify(route));
    for (const t of got) assert.ok(!/\p{Extended_Pictographic}/u.test(t), `絵文字が残っている: ${t}`);
  }
});

// ---------------------------------------------------------------- AI-3: 作成者の名前で絞る（src/mcp/dbQuery.js）
const QCOLS = [
  { id: 'title', name: '名前', type: 'title' },
  { id: 'c1', name: '作成者', type: 'cby' },
  { id: 'c2', name: '最終更新者', type: 'mby' },
];
const whoValue = (value, column = '作成者') => {
  const r = DQ.toView({ filters: [{ column, op: 'any', value }] }, QCOLS, []);
  return r.ok ? r.view.filter.items[0].value : r.why;
};
test('AI-3・決めたこと 7: 作成者・最終更新者で絞る名前は「自分」「AI」「NaTsu」。前の「Claude」と「ChatGPT」も同じ値 claude に読み、同じ値は1つにまとめる', () => {
  assert.deepStrictEqual(whoValue('AI'), ['claude']);
  assert.deepStrictEqual(whoValue('ai'), ['claude'], '大文字小文字を寄せて当てない');
  assert.deepStrictEqual(whoValue('Claude'), ['claude'], '前の名前「Claude」を読まない（前に覚えた頼み方が通らない）');
  assert.deepStrictEqual(whoValue('ChatGPT'), ['claude']);
  assert.deepStrictEqual(whoValue(['自分', 'AI', 'NaTsu']), ['me', 'claude', 'system']);
  // 同じ値に読む名前を2つ渡されても断らない（dbView の照らしは値が重ならないこと）。並びは最初に当たった順
  assert.deepStrictEqual(whoValue(['Claude', 'AI']), ['claude']);
  assert.deepStrictEqual(whoValue(['AI', '自分', 'ChatGPT', 'Claude']), ['claude', 'me']);
  assert.deepStrictEqual(whoValue(['自分', '自分'], '最終更新者'), ['me']);
  // 知らない名前は今どおり読めない（1つでも）
  assert.strictEqual(whoValue('Gemini'), 'bad-value');
  assert.strictEqual(whoValue(['AI', 'Gemini']), 'bad-value');
  // 道具の答えに出す名前は3つだけ（別名を出さない）
  assert.deepStrictEqual(DQ.WHO_NAMES.filter(([, v], i, a) => a.findIndex((x) => x[1] === v) === i).map(([n]) => n), ['自分', 'AI', 'NaTsu']);
});

// 種: 議事録 plain1 と、データベース「名簿」（作成者・最終更新者の列）に、自分の行と AI（役 mcp）の行
function whoSeed() {
  const m = mcpDb({ only: ['plain1'] });
  const d = m.call('app', 'db.create', {}).id;
  m.call('app', 'db.setTitle', { db: d, title: '名簿' });   // D77: データベースの題名（会議の題名でない）
  m.call('app', 'col.add', { db: d, type: 'cby', name: '作成者' });
  m.call('app', 'col.add', { db: d, type: 'mby', name: '最終更新者' });
  const mine = m.call('app', 'row.add', { db: d, title: '自分の行' }).id;   // D77: データベースの行の題名
  const ai = m.call('mcp', 'mcp.addRow', { db: d, title: 'AI の行' }).id;
  return { m, d, mine, ai };
}
const idsIn = (text) => text.split('\n').map((l) => /｜ID ([A-Za-z0-9_-]+)$/.exec(l)).filter(Boolean).map((x) => x[1]);

test('AI-3・決めたこと 7: query_database の答えは、AI が足した行の作成者を「AI」と出し（「Claude」と出さない）、「Claude」「AI」「ChatGPT」のどれで絞っても同じ行', T, () => {
  const { m, d, mine, ai } = whoSeed();
  try {
    m.close();
    const call = (args) => tools.callTool('query_database', { database: d, ...args }, { sqlite, dataDir: m.dataDir, now: NOW });
    const all = call({});
    assert.strictEqual(all.isError, false, all.text);
    const line = (id) => all.text.split('\n').find((l) => l.endsWith(`ID ${id}`));
    assert.ok(line(ai).includes('作成者: AI') && line(ai).includes('最終更新者: AI'), all.text);
    assert.ok(line(mine).includes('作成者: 自分'), all.text);
    assert.ok(!all.text.includes('Claude'), `答えに「Claude」: ${all.text}`);
    for (const value of ['AI', 'Claude', 'ChatGPT', ['Claude', 'AI']]) {
      const r = call({ filters: [{ column: '作成者', op: 'any', value }] });
      assert.deepStrictEqual([r.isError, idsIn(r.text)], [false, [ai]], `${JSON.stringify(value)}: ${r.text}`);
    }
    assert.deepStrictEqual(idsIn(call({ filters: [{ column: '最終更新者', op: 'none', value: ['AI', 'ChatGPT'] }] }).text), [mine]);
    const bad = call({ filters: [{ column: '作成者', op: 'any', value: ['AI', 'Gemini'] }] });
    assert.deepStrictEqual([bad.isError, bad.code], [true, 'bad-filter'], bad.text);
    assert.ok(!bad.text.includes('Claude'), bad.text);
  } finally { m.done(); }
});

// ---------------------------------------------------------------- AI-4: 保存する値と要約の文は変えない（AQ2212-7 の問い返し）
test('AI-4・AQ2212-7: 保存する値は claude のまま（操作の記録の actor・行の作成者と最終更新者・要約の経路 route.summary.by）。書き戻した要約の文に「AI」の字を足さない', T, () => {
  const { m, ai } = whoSeed();
  try {
    const id = m.ids.plain1;
    const md = '## 決めたこと\n- Claude と相談して予算案を来月に回す';
    m.call('mcp', 'mcp.writeSummary', { pageId: id, baseRev: m.call('app', 'page.get', { id }).page.rev, md });
    m.call('mcp', 'mcp.updateRow', { id: ai, title: 'AI の行（直した）' });   // D77: データベースの行の題名
    const db = m.open();
    const by = JSON.parse(db.prepare('select attrs from blocks where id = ?').get(ai).attrs).by;
    assert.deepStrictEqual([by.c, by.u], ['claude', 'claude']);
    assert.deepStrictEqual(db.prepare("select distinct actor from oplog where action like 'mcp.%'").all().map((r) => r.actor), ['claude']);
    const page = m.call('app', 'page.get', { id }).page;
    assert.strictEqual(page.route.summary.by, 'claude');
    const text = JSON.stringify(m.call('app', 'page.get', { id }));
    assert.ok(text.includes('Claude と相談して予算案を来月に回す'), '書き戻した要約の文が変わった');
    assert.ok(!text.includes('AI と相談'), '要約の文の「Claude」を「AI」に変えた');
  } finally { m.done(); }
});

// ---------------------------------------------------------------- AI-5: 誤りの字 newer は本物の道で出る
test('AI-5・決めたこと 7: NaTsu の DB が新しい版のとき、読む道具の誤りの字は「AI のアプリ（Claude デスクトップや ChatGPT）を起動し直すと読めます。」', T, () => {
  const m = mcpDb({ only: ['plain1'] });
  try {
    m.close();
    const raw = new sqlite.DatabaseSync(m.file);
    try { raw.exec('pragma user_version = 99'); } finally { raw.close(); }
    const r = tools.callTool('list_meetings', {}, { sqlite, dataDir: m.dataDir, now: NOW });
    assert.deepStrictEqual([r.isError, r.code, r.text], [true, 'newer', 'NaTsu が新しくなっています。AI のアプリ（Claude デスクトップや ChatGPT）を起動し直すと読めます。']);
  } finally { m.done(); }
});
