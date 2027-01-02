/*
 * stage241.mcp.test.js — ページとデータベースの行の本文の画像（D264）を AI のアプリから読む
 * 「［画像 n］」の印（番号はメモの画像が先、続けて本文の画像）・案内の1行・get_memo_image で見られる範囲・検索の箇所。文はどれも作り物。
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
const { mcpDb } = require('./helpers/mcpdb');

const T = { timeout: 20000 };
const NOW = () => new Date('2026-10-21T03:00:00.000Z');
const nameOf = (c) => `${c.repeat(64)}.png`;
const pic = (c) => ({ media: nameOf(c), w: 800, h: 600 });
const MEMO_PIC = { id: 'm1', type: 'image', text: '', ...pic('a'), citeState: 'manual' };

function run(fn) {
  const m = mcpDb({ only: ['plain1'] });
  try {
    const dir = path.join(m.dataDir, 'media');
    fs.mkdirSync(dir, { recursive: true });
    for (const c of ['a', 'b', 'd']) fs.writeFileSync(path.join(dir, `${c.repeat(64)}.ai.png`), c);
    const call = (name, args, image) => tools.callTool(name, args, { sqlite, dataDir: m.dataDir, now: NOW, ...(image === undefined ? {} : { image }) });
    const see = (page_id, n) => { const r = call('get_memo_image', { page_id, n }); return r.image ? Buffer.from(r.image.data, 'base64').toString() : r.code === 'ok' ? r.text : r.code; };
    fn(m, call, see);
  } finally { m.done(); }
}

test('D264: 本文だけのページ・データベースの行のページの画像は「［画像 n］」と出て、get_memo_image で見られる', T, () => run((m, call, see) => {
  const page = m.call('app', 'page.create', {}).id;
  const text = m.call('app', 'block.insert', { pageId: page, afterBlockId: '', type: 'bullet' }).blockId;
  m.call('app', 'block.update', { pageId: page, blockId: text, patch: { text: '画面の説明', rich: [{ t: '画面の説明', m: [] }] } });
  m.call('app', 'block.insertImage', { pageId: page, afterId: text, ...pic('b') });
  const two = m.call('app', 'block.insertImage', { pageId: page, ...pic('d') }).blockId;
  m.call('app', 'block.indent', { pageId: page, blockId: m.call('app', 'page.get', { id: page }).page.blocks[1].id, dir: 'in' });
  const db = m.call('app', 'db.create', {}).id;
  const row = m.call('app', 'row.add', { db }).id; const tpl = m.call('app', 'tpl.add', { db }).id;
  for (const id of [row, tpl]) m.call('app', 'block.insertImage', { pageId: id, ...pic('b') });
  const body = (id, image) => { const t = call('get_meeting', { id }, image).text; return t.slice(t.indexOf('## 本文')); };
  assert.strictEqual(body(page), `## 本文\n- 画面の説明\n  ［画像 1］\n［画像 2］\n${F.MEMO_IMAGE_HINT}`);
  assert.strictEqual(body(row), `## 本文\n［画像 1］\n${F.MEMO_IMAGE_HINT}`);
  assert.ok(!body(page, false).includes(F.MEMO_IMAGE_HINT) && !body(row, false).includes(F.MEMO_IMAGE_HINT), '切のときも案内が出た');
  assert.ok(call('get_meetings', { ids: [page] }).text.includes(F.MEMO_IMAGE_HINT));
  assert.deepStrictEqual([see(page, 1), see(page, 2), see(row, 1)], ['b', 'd', 'b']);
  assert.ok(see(page, 3).includes('［画像 3］ はこのページにありません（画像は 2 枚）'), see(page, 3));
  // 読めない所: テンプレート・ゴミ箱の行・ゴミ箱のページ
  assert.strictEqual(see(tpl, 1), 'not-found');
  m.call('app', 'rows.trash', { db, ids: [row] });
  assert.strictEqual(see(row, 1), 'not-found');
  // 検索では当たらない
  assert.ok(!call('search_passages', { query: '画像' }).text.includes(page), '本文の画像の印が検索に当たった');
  assert.ok(two);
  m.call('app', 'page.delete', { id: page });
  assert.strictEqual(see(page, 1), 'not-found');
}));

test('D264: 番号はメモの画像が先で、続けて要約の欄に残った画像（前の版が移した物）。案内は画像のある節だけ', T, () => run((m, call, see) => {
  m.call('app', 'page.setMemoDoc', { id: 'pm1', doc: [MEMO_PIC] });
  const memo = call('get_meeting', { id: 'pm1' }).text;
  assert.strictEqual(memo.split(F.MEMO_IMAGE_HINT).length, 2);
  const b = m.call('app', 'page.get', { id: 'pm1' }).page.blocks.at(-1).id;
  m.open().prepare("update blocks set type = 'image', text = '', rich = null, attrs = ? where id = ?").run(JSON.stringify(pic('b')), b);
  const t = call('get_meeting', { id: 'pm1' }).text;
  const at = (x) => t.indexOf(x);
  assert.ok(at('［画像 2］') > at('## 要約') && at('［画像 2］') < at('## メモ') && at('［画像 1］') > at('## メモ'), t);
  assert.deepStrictEqual([see('pm1', 1), see('pm1', 2)], ['a', 'b']);
}));

test('D264: 道具の説明と断りの字は、ページの本文の画像も指す', T, () => {
  const d = tools.IMAGE_TOOL.description + tools.IMAGE_TOOL.inputSchema.properties.page_id.description;
  for (const w of ['ページの本文', 'データベースの行']) assert.ok(d.includes(w), w);
  assert.ok(require('../src/mcp/rpc').instructionsFor({ image: true }).includes('メモとページの本文の「［画像 n］」'));
});
