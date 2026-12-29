/*
 * stage200.mcp.test.js — 0.20.0 のメモの画像の MCP（計画 docs/plans/2026-12-02-200.md の Task IM-6・決めたこと 9・AQ200-8）
 * get_memo_image（読むだけ・page_id と n）が .ai の写しを画像の塊で返し、頭に注意の文を付ける・ファイルが無ければ字で答える・名前の形だけを読む・
 * 会議を読む道具のメモに案内の1行・箇所の検索から画像の行の印を外す・切り替え MCP_IMAGE が切なら道具も案内も出さない（F300・F312）。
 * 種の DB は helpers/mcpdb.js（本物の core と commands の命令だけで作る）、画像は dataDir の media/ に置いた試しのバイト。
 */
'use strict';
process.env.TZ = 'UTC';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sqlite = require('node:sqlite');
const tools = require('../src/mcp/tools');
const F = require('../src/mcp/format');
const rpc = require('../src/mcp/rpc');
const { mcpDb } = require('./helpers/mcpdb');
const { titleAt } = require('./helpers/titles');

const T = { timeout: 10000 };
const NOW = () => new Date('2026-10-21T03:00:00.000Z');
const A = `${'a'.repeat(64)}.png`;
const B = `${'b'.repeat(64)}.jpg`;
const GONE = `${'c'.repeat(64)}.png`;
const AI_A = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const ORIG_A = Buffer.from('原本のバイト');
const AI_B = Buffer.from([0xff, 0xd8, 0xff, 9, 9]);
const im = (id, media, extra = {}) => ({ id, type: 'image', text: '', media, w: 800, h: 600, citeState: 'manual', ...extra });
const MEMO = [
  { id: 'm1', type: 'paragraph', text: '画面共有のスライド', citeState: 'manual' },
  im('m2', A),
  { id: 'm3', type: 'bullet', text: '数字の表', citeState: 'manual', children: [im('m4', B)] },
  im('m5', GONE),
  { id: 'm6', type: 'paragraph', text: '［画像 1］を見て決めた', citeState: 'manual' },
];

// 種: ふつうの会議 pm1 のメモに画像の行を3つ（A・B は写しのファイルがあり、GONE は無い）。B の写しは .ai.jpg
function seed() {
  const m = mcpDb({ only: ['plain1'] });
  m.call('app', 'page.setMemoDoc', { id: 'pm1', doc: MEMO });
  const dir = path.join(m.dataDir, 'media');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${'a'.repeat(64)}.ai.png`), AI_A);
  fs.writeFileSync(path.join(dir, A), ORIG_A);
  fs.writeFileSync(path.join(dir, `${'b'.repeat(64)}.ai.jpg`), AI_B);
  m.close();
  return m;
}
const callOn = (m, image) => (name, args = {}) => tools.callTool(name, args, { sqlite, dataDir: m.dataDir, now: NOW, ...(image === undefined ? {} : { image }) });

test('IM-6「画像の塊」（F300）: get_memo_image は n 番目の画像の .ai の写しを画像の塊で返し、頭に注意の文と「［画像 n］」の字を付ける（数え方は子の中も行の順）', T, () => {
  const m = seed();
  try {
    const call = callOn(m);
    const r = call('get_memo_image', { page_id: 'pm1', n: 1 });
    assert.deepStrictEqual([r.isError, r.text, r.image], [false, `${F.NOTICE}\n［画像 1］`, { data: AI_A.toString('base64'), mimeType: 'image/png' }]);
    const r2 = call('get_memo_image', { page_id: 'pm1', n: 2 });
    assert.deepStrictEqual(r2.image, { data: AI_B.toString('base64'), mimeType: 'image/jpeg' }, '子の中の画像を2番目に数えていない・.ai.jpg を見ていない');
    // MCP の答えの形: 字の塊の後ろに画像の塊
    const s = rpc.createSession({ version: '0.20.0', tools: tools.TOOLS, call: (n, a) => call(n, a) });
    const out = JSON.parse(s.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_memo_image', arguments: { page_id: 'pm1', n: 1 }, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } } }))[0]);
    assert.deepStrictEqual(out.result.content, [{ type: 'text', text: `${F.NOTICE}\n［画像 1］` }, { type: 'image', data: AI_A.toString('base64'), mimeType: 'image/png' }]);
  } finally { m.done(); }
});

test('IM-6「注意の文」「写しだけを読む」: 答えの字は注意の文から始まり、画像は原本でなく .ai の写し（K5）', T, () => {
  const m = seed();
  try {
    const r = callOn(m)('get_memo_image', { page_id: 'pm1', n: 1 });
    assert.ok(r.text.startsWith(F.NOTICE), r.text);
    assert.notStrictEqual(r.image.data, ORIG_A.toString('base64'), '原本を読んだ');
    assert.strictEqual(r.image.data, AI_A.toString('base64'));
  } finally { m.done(); }
});

test('IM-6（F300・F302）: ファイルが無い画像・無い番号は字で答えて落ちない。無いページは not-found', T, () => {
  const m = seed();
  try {
    const call = callOn(m);
    const gone = call('get_memo_image', { page_id: 'pm1', n: 3 });
    assert.deepStrictEqual([gone.isError, gone.image], [false, undefined]);
    assert.ok(gone.text.startsWith(`${F.NOTICE}\n［画像 3］`) && gone.text.includes('画像が見つかりません'), gone.text);
    const none = call('get_memo_image', { page_id: 'pm1', n: 4 });
    assert.ok(none.text.includes('［画像 4］ はこの議事録のメモにありません（メモの画像は 3 枚）'), none.text);
    assert.strictEqual(call('get_memo_image', { page_id: 'pz9', n: 1 }).code, 'not-found');
    for (const args of [{ page_id: 'pm1', n: 0 }, { page_id: 'pm1', n: 1.5 }, { page_id: 'pm1' }, { n: 1 }]) assert.strictEqual(call('get_memo_image', args).code, 'bad-arg', JSON.stringify(args));
  } finally { m.done(); }
});

test('IM-6「名前の形」（F291）: get_memo_image が読むのは名前の形に合う .ai の写しだけ（media.readAi の確かめを通る）', T, () => {
  const media = require('../src/media');
  const m = seed();
  try {
    const dir = path.join(m.dataDir, 'media');
    fs.writeFileSync(path.join(m.dataDir, 'secret.png.ai.png'), 'x');   // 形を見ないと ../secret.png の写しとして読める所
    for (const name of ['../secret.png', `${'A'.repeat(64)}.png`, `${'a'.repeat(64)}.gif`]) assert.deepStrictEqual(media.readAi(dir, name), { ok: false, code: 'missing' }, name);
    assert.strictEqual(media.readAi(dir, A).ok, true);
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'mcp', 'tools.js'), 'utf8');
    assert.ok(src.includes("const r = media.readAi(path.join(ctx.dataDir, 'media'), v.media, { fs: ctx.fs });"), 'MCP が media.readAi で読んでいない');
  } finally { m.done(); }
});

test('IM-6「案内」: 会議を読む道具のメモは「［画像 n］」の印のままで、画像のあるメモだけに案内の1行を出す（画像は入れない）', T, () => {
  const m = seed();
  try {
    const call = callOn(m);
    const one = call('get_meeting', { id: 'pm1' }).text;
    const memo = one.slice(one.indexOf('## メモ'), one.indexOf('## 文字起こし'));
    assert.ok(memo.includes('> ［画像 1］') && memo.includes('>   ［画像 2］') && memo.includes(F.MEMO_IMAGE_HINT), memo);
    assert.ok(!memo.includes('base64') && !memo.includes(AI_A.toString('base64')));
    const many = call('get_meetings', { ids: ['pm1'] }).text;
    assert.ok(many.includes(F.MEMO_IMAGE_HINT), '複数の議事録を読む答えに案内が無い');
    // 画像の無いメモには出さない
    const page = { id: 'px', title: titleAt('2026-10-18T01:00:00.000Z'), date: '2026-10-18', createdAt: '2026-10-18T01:00:00.000Z', blocks: [], memo: '字だけ', memoDoc: [{ id: 'm1', type: 'paragraph', text: '字だけ', citeState: 'manual' }] };
    assert.ok(!F.meetingMarkdown(page, [], { image: true }).text.includes(F.MEMO_IMAGE_HINT));
  } finally { m.done(); }
});

test('IM-6（F296）: 箇所の検索は画像の行の印に当たらず、使う人が打った「［画像 1］」の字は当たる', T, () => {
  const m = seed();
  try {
    const call = callOn(m);
    const hit = call('search_passages', { query: '［画像 1］を見て決めた', include_transcript: false }).text;
    assert.ok(hit.includes('pm1'), hit);
    const P = require('../src/mcp/passages');
    const text = P.memoTextOf({ memo: 'x', memoDoc: MEMO });
    assert.ok(!text.includes('［画像 2］') && !text.includes('［画像 3］') && text.includes('［画像 1］を見て決めた'), text);
    assert.strictEqual(P.memoTextOf({ memo: '字だけのメモ', memoDoc: [{ id: 'm1', type: 'paragraph', text: '別の字', citeState: 'manual' }] }), '字だけのメモ', '画像の無い議事録の箇所が変わった（F295）');
  } finally { m.done(); }
});

test('IM-6「切のとき」（F312）: MCP_IMAGE が切なら、道具の一覧に get_memo_image が無く（15）、呼べず、案内の1行も INSTRUCTIONS の1文も出ない', T, () => {
  const m = seed();
  try {
    assert.strictEqual(tools.MCP_IMAGE, true, 'この版は入で出す（実機で受け取れなければ切にする）');
    assert.deepStrictEqual(tools.toolsFor({ image: false }).map((t) => t.name), tools.TOOLS_BASE.map((t) => t.name));
    assert.strictEqual(tools.toolsFor({ image: false }).length, 16);   // 0.22.3 C15（計画 docs/plans/2026-12-17-cellcopy.md の (e)・(g)。CQ-23）で意図して直した: get_comments を足して 16
    const on = tools.toolsFor({ image: true }).map((t) => t.name);
    assert.deepStrictEqual([on.length, on.indexOf('get_memo_image'), on.indexOf('query_database')], [17, 8, 6], '読む道具のいちばん後ろでない');
    assert.strictEqual(tools.IMAGE_TOOL.annotations.readOnlyHint, true);
    assert.deepStrictEqual(tools.IMAGE_TOOL.inputSchema.required, ['page_id', 'n']);
    const call = callOn(m, false);
    assert.throws(() => call('get_memo_image', { page_id: 'pm1', n: 1 }), /知らない道具/);
    assert.ok(!call('get_meeting', { id: 'pm1' }).text.includes(F.MEMO_IMAGE_HINT), '切なのに案内の1行を出した');
    assert.ok(call('get_meeting', { id: 'pm1' }).text.includes('> ［画像 1］'), '切でも印は出す');
    assert.strictEqual(rpc.instructionsFor({ image: false }), rpc.INSTRUCTIONS);
    assert.ok(rpc.instructionsFor({ image: true }).endsWith(rpc.IMAGE_INSTRUCTION) && rpc.instructionsFor({ image: true }).length <= 4096);
    const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'mcp', 'server.js'), 'utf8');
    assert.ok(server.includes('instructions: rpc.instructionsFor({ image: tools.MCP_IMAGE })'), 'server が切り替えで INSTRUCTIONS を選んでいない');
  } finally { m.done(); }
});
