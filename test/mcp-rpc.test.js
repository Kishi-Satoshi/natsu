/* mcp-rpc.test.js — 0.10.0 Task S-1（MR2・F6・RF65。計画 docs/plans/2026-10-20-100.md）: MCP の会話（2026-07-28 の要求ごとの版と
 * server/discover・前の版の initialize の握手の両方）。1行ずつ handle に渡して、返る行を比べる（入出力に触れない純粋な部品） */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const rpc = require('../src/mcp/rpc');

const T = { timeout: 5000 };
const NEW = '2026-07-28';
const meta = (extra = {}) => ({ 'io.modelcontextprotocol/protocolVersion': NEW, 'io.modelcontextprotocol/clientCapabilities': {}, ...extra });
const TOOLS = [{ name: 'list_meetings', title: '議事録の一覧', description: '一覧', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } }];

function session(over = {}) {
  const calls = [];
  const s = rpc.createSession({
    version: '0.10.0',
    tools: TOOLS,
    call: (name, args) => { calls.push([name, args]); return { text: `答え\n2行目 ${name}`, isError: false }; },
    ...over,
  });
  const send = (obj) => {
    const out = s.handle(typeof obj === 'string' ? obj : JSON.stringify(obj));
    assert.ok(Array.isArray(out) && out.length <= 1, '答えは 0 か 1 行');
    for (const line of out) assert.ok(!/[\r\n]/.test(line), `答えの行に改行: ${line}`);
    return out.length ? JSON.parse(out[0]) : null;
  };
  return { s, send, calls };
}
const req = (id, method, params) => (params === undefined ? { jsonrpc: '2.0', id, method } : { jsonrpc: '2.0', id, method, params });

test('MR2: 握手の版: initialize（2025-11-25）→ 同じ版・tools の能力・serverInfo・instructions。notifications/initialized には答えない。tools/list・tools/call・ping が resultType なしで答える', T, () => {
  const { send, calls } = session();
  const init = send(req(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude', version: '1' } }));
  assert.strictEqual(init.id, 1);
  assert.strictEqual(init.result.protocolVersion, '2025-11-25');
  assert.deepStrictEqual(init.result.capabilities, { tools: {}, prompts: {} });   // 0.18.0 CP-1: 指示書の能力（意図して直した）
  assert.strictEqual(init.result.serverInfo.name, 'natsu');
  assert.strictEqual(init.result.serverInfo.title, 'NaTsu の議事録');
  assert.strictEqual(init.result.serverInfo.version, '0.10.0');
  assert.strictEqual(init.result.instructions, rpc.INSTRUCTIONS);
  assert.strictEqual(init.result.resultType, undefined);
  assert.strictEqual(send({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const list = send(req(2, 'tools/list'));
  assert.deepStrictEqual(list.result, { tools: TOOLS });
  const call = send(req(3, 'tools/call', { name: 'list_meetings', arguments: { limit: 5 } }));
  assert.deepStrictEqual(call.result, { content: [{ type: 'text', text: '答え\n2行目 list_meetings' }], isError: false });
  assert.deepStrictEqual(calls, [['list_meetings', { limit: 5 }]]);
  const ping = send(req('p', 'ping'));
  assert.deepStrictEqual(ping, { jsonrpc: '2.0', id: 'p', result: {} });
});

test('MR2: initialize（2025-06-18・2025-03-26）は同じ版、（2024-11-05・1900-01-01）は 2025-11-25', T, () => {
  for (const [asked, want] of [['2025-06-18', '2025-06-18'], ['2025-03-26', '2025-03-26'], ['2024-11-05', '2025-11-25'], ['1900-01-01', '2025-11-25'], [NEW, '2025-11-25']]) {
    const { send } = session();
    const r = send(req(1, 'initialize', { protocolVersion: asked, capabilities: {} }));
    assert.strictEqual(r.result.protocolVersion, want, asked);
  }
});

test('MR2: 新しい版: server/discover（_meta の版 2026-07-28）→ supportedVersions に4つ・resultType complete・_meta の serverInfo', T, () => {
  const { send } = session();
  const r = send(req(7, 'server/discover', { _meta: meta() }));
  assert.deepStrictEqual(r.result.supportedVersions, ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26']);
  assert.strictEqual(r.result.resultType, 'complete');
  assert.deepStrictEqual(r.result.capabilities, { tools: {}, prompts: {} });   // 0.18.0 CP-1: 指示書の能力（意図して直した）
  assert.strictEqual(r.result.instructions, rpc.INSTRUCTIONS);
  assert.strictEqual(r.result._meta['io.modelcontextprotocol/serverInfo'].name, 'natsu');
  assert.strictEqual(r.result._meta['io.modelcontextprotocol/serverInfo'].version, '0.10.0');
});

test('MR2: 握手なしの tools/list・tools/call（_meta つき）が答える（resultType と serverInfo の _meta）', T, () => {
  const { send } = session();
  const list = send(req(1, 'tools/list', { _meta: meta() }));
  assert.deepStrictEqual(list.result.tools, TOOLS);
  assert.strictEqual(list.result.resultType, 'complete');
  assert.strictEqual(list.result._meta['io.modelcontextprotocol/serverInfo'].name, 'natsu');
  const call = send(req(2, 'tools/call', { name: 'list_meetings', arguments: {}, _meta: meta() }));
  assert.strictEqual(call.result.resultType, 'complete');
  assert.deepStrictEqual(call.result.content, [{ type: 'text', text: '答え\n2行目 list_meetings' }]);
  const ping = send(req(3, 'ping', { _meta: meta() }));
  assert.strictEqual(ping.result.resultType, 'complete');
});

test('MR2: _meta の版 2099-01-01 → -32022 で supported と requested', T, () => {
  const { send } = session();
  for (const method of ['server/discover', 'tools/list', 'tools/call']) {
    const r = send(req(9, method, { name: 'list_meetings', _meta: meta({ 'io.modelcontextprotocol/protocolVersion': '2099-01-01' }) }));
    assert.strictEqual(r.error.code, -32022, method);
    assert.deepStrictEqual(r.error.data, { supported: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'], requested: '2099-01-01' });
    assert.strictEqual(r.id, 9);
  }
});

test('MR2: _meta に clientCapabilities が無い → -32602', T, () => {
  const { send, calls } = session();
  for (const method of ['server/discover', 'tools/list', 'tools/call']) {
    const r = send(req(4, method, { name: 'list_meetings', _meta: { 'io.modelcontextprotocol/protocolVersion': NEW } }));
    assert.strictEqual(r.error.code, -32602, method);
  }
  assert.deepStrictEqual(calls, []);
});

test('MR2: _meta も握手も無い tools/list → -32602（server/discover も _meta が要る）', T, () => {
  const { send } = session();
  assert.strictEqual(send(req(1, 'tools/list')).error.code, -32602);
  assert.strictEqual(send(req(2, 'tools/call', { name: 'list_meetings' })).error.code, -32602);
  assert.strictEqual(send(req(3, 'server/discover', {})).error.code, -32602);
  assert.strictEqual(send(req(4, 'ping')).error.code, -32602);
});

test('JSON-RPC: 壊れた JSON → -32700（id null）・配列 → -32600・jsonrpc 1.0 → -32600・id null → -32600・知らない method → -32601・知らない道具 → -32602・arguments が配列 → -32602・call が投げた → -32603（文は Internal error だけ）', T, () => {
  const { send } = session({ call: () => { throw new Error('ひみつの合言葉 C:\\Users\\x\\natsu.db'); } });
  const bad = send('{"jsonrpc": "2.0", "id": 1,');
  assert.deepStrictEqual(bad, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  assert.strictEqual(send([req(1, 'ping')]).error.code, -32600);
  assert.strictEqual(send([req(1, 'ping')]).id, null);
  const v1 = send({ jsonrpc: '1.0', id: 2, method: 'ping' });
  assert.strictEqual(v1.error.code, -32600);
  assert.strictEqual(send({ jsonrpc: '2.0', id: null, method: 'ping' }).error.code, -32600);
  assert.strictEqual(send({ jsonrpc: '2.0', id: 3, method: 7 }).error.code, -32600);
  assert.strictEqual(send({ jsonrpc: '2.0', id: { x: 1 }, method: 'ping' }).error.code, -32600);
  assert.strictEqual(send('"ping"').error.code, -32600);
  send(req(10, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }));
  const unknown = send(req(4, 'resources/list'));
  assert.deepStrictEqual(unknown.error, { code: -32601, message: 'Method not found' });
  assert.strictEqual(send(req(5, 'tools/call', { name: 'delete_everything' })).error.code, -32602);
  assert.strictEqual(send(req(6, 'tools/call', { name: 'list_meetings', arguments: [1] })).error.code, -32602);
  assert.strictEqual(send(req(6, 'tools/call', { arguments: {} })).error.code, -32602);
  assert.strictEqual(send(req(6, 'tools/call', [])).error.code, -32602);
  const thrown = send(req(7, 'tools/call', { name: 'list_meetings', arguments: {} }));
  assert.deepStrictEqual(thrown, { jsonrpc: '2.0', id: 7, error: { code: -32603, message: 'Internal error' } });
  assert.ok(!JSON.stringify(thrown).includes('ひみつ'));
});

test('知らせ（id が無い）には答えない。客からの答え（result・error）も読み捨てる', T, () => {
  const { send } = session();
  assert.strictEqual(send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }), null);
  assert.strictEqual(send({ jsonrpc: '2.0', method: 'notifications/whatever' }), null);
  assert.strictEqual(send({ jsonrpc: '2.0', id: 3, result: {} }), null);
  assert.strictEqual(send({ jsonrpc: '2.0', id: 4, error: { code: 1, message: 'x' } }), null);
});

test('道具の誤りは isError: true の結果（JSON-RPC の誤りではない）・どの答えの行にも改行が無い', T, () => {
  const { send } = session({ call: () => ({ text: '1行目\n2行目\r\n3行目\u2028', isError: true }) });
  send(req(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }));
  const r = send(req(2, 'tools/call', { name: 'list_meetings' }));
  assert.strictEqual(r.error, undefined);
  assert.strictEqual(r.result.isError, true);
  assert.strictEqual(r.result.content[0].text, '1行目\n2行目\r\n3行目\u2028');
});

test('D36: serverInfo に icons があり、src が data: で始まる 64×64 の png・外の URL が無い（initialize と server/discover の両方）', T, () => {
  const { send } = session();
  const a = send(req(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} })).result.serverInfo;
  const b = send(req(2, 'server/discover', { _meta: meta() })).result._meta['io.modelcontextprotocol/serverInfo'];
  for (const info of [a, b]) {
    assert.strictEqual(info.icons.length, 1);
    const icon = info.icons[0];
    assert.strictEqual(icon.mimeType, 'image/png');
    assert.deepStrictEqual(icon.sizes, ['64x64']);
    assert.ok(icon.src.startsWith('data:image/png;base64,'));
    const png = Buffer.from(icon.src.slice('data:image/png;base64,'.length), 'base64');
    assert.strictEqual(png.subarray(1, 4).toString('latin1'), 'PNG');
    assert.strictEqual(png.readUInt32BE(16), 64);
    assert.strictEqual(png.readUInt32BE(20), 64);
    assert.ok(!/https?:/.test(JSON.stringify(info)));
  }
});

test('MR2: 要求ごとの _meta の版は握手の有る無しに関わらない（握手の後でも 2099-01-01 は -32022）', T, () => {
  const { send } = session();
  send(req(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {} }));
  assert.strictEqual(send(req(2, 'tools/list', { _meta: meta({ 'io.modelcontextprotocol/protocolVersion': '2099-01-01' }) })).error.code, -32022);
  assert.strictEqual(send(req(3, 'tools/list')).result.resultType, undefined);
  assert.strictEqual(send(req(4, 'tools/list', { _meta: meta() })).result.resultType, 'complete');
});

test('MAX_LINE_BYTES は 1MB・SUPPORTED と LEGACY の版', T, () => {
  assert.strictEqual(rpc.MAX_LINE_BYTES, 1024 * 1024);
  assert.deepStrictEqual(rpc.SUPPORTED, ['2026-07-28']);
  assert.deepStrictEqual(rpc.LEGACY, ['2025-11-25', '2025-06-18', '2025-03-26']);
});

// ---------------------------------------------------------------- 0.22.2 Task M（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 1〜4・RF2212-1・RF2212-2）
// 2026-07-28 の CacheableResult（DiscoverResult・ListToolsResult・ListPromptsResult）は ttlMs と cacheScope が要る。欠けると rmcp（Codex）は
// server/discover の答えを DiscoverResult として読めず、握手で止まる（調べた結果 A）。前の形（initialize の後）の答えは1バイトも変えない
const { ICON_PNG_BASE64 } = require('../src/mcp/icon');
const REAL_TOOLS = require('../src/mcp/tools').TOOLS;
const REAL_PROMPTS = require('../src/mcp/prompts');
const realSession = () => session({ version: '0.22.2', tools: REAL_TOOLS, prompts: REAL_PROMPTS });

test('MX-1: 新しい形の server/discover・tools/list・prompts/list に ttlMs 0 と cacheScope private（tools/call・prompts/get・ping には付けない）', T, () => {
  const { send } = realSession();
  for (const [method, params] of [['server/discover', { _meta: meta() }], ['tools/list', { _meta: meta() }], ['prompts/list', { _meta: meta() }]]) {
    const r = send(req(1, method, params)).result;
    assert.strictEqual(r.ttlMs, 0, `${method}: ttlMs`);
    assert.strictEqual(r.cacheScope, 'private', `${method}: cacheScope`);
  }
  for (const [method, params] of [['tools/call', { name: 'list_meetings', _meta: meta() }], ['prompts/get', { name: 'todo_digest', arguments: {}, _meta: meta() }], ['ping', { _meta: meta() }]]) {
    const r = send(req(2, method, params)).result;
    assert.ok(r && r.resultType === 'complete', `${method}: 答えが無い`);
    assert.ok(!Object.hasOwn(r, 'ttlMs') && !Object.hasOwn(r, 'cacheScope'), `${method}: CacheableResult でないのに欄がある`);
  }
});

// 決まりの要る欄（schema.json の required。modelcontextprotocol/modelcontextprotocol の main f440e1e の schema/2026-07-28/schema.json から手で写した。
// 検証器の部品は足さない: 決めたこと 3）。新しい形の答えを全部この表で照らす（1つずつ直して別の欠けが残る、を防ぐ: RF2212-1）
const REQUIRED = Object.freeze({
  DiscoverResult: ['resultType', 'supportedVersions', 'capabilities', 'ttlMs', 'cacheScope'],
  ListToolsResult: ['resultType', 'tools', 'ttlMs', 'cacheScope'],
  ListPromptsResult: ['resultType', 'prompts', 'ttlMs', 'cacheScope'],
  CallToolResult: ['resultType', 'content'],
  GetPromptResult: ['resultType', 'messages'],
  Tool: ['name', 'inputSchema'],
  Implementation: ['name', 'version'],
});
const CACHEABLE = new Set(['DiscoverResult', 'ListToolsResult', 'ListPromptsResult']);
function lacks(kind, obj) {
  const out = REQUIRED[kind].filter((k) => !Object.hasOwn(obj, k)).map((k) => `${kind}.${k} が無い`);
  if (Object.hasOwn(obj, 'resultType') && obj.resultType !== 'complete') out.push(`${kind}.resultType が complete でない`);
  if (CACHEABLE.has(kind)) {
    if (!(typeof obj.ttlMs === 'number' && Number.isInteger(obj.ttlMs) && obj.ttlMs >= 0)) out.push(`${kind}.ttlMs が 0 以上の整数でない`);
    if (!['public', 'private'].includes(obj.cacheScope)) out.push(`${kind}.cacheScope が public か private でない`);
  }
  return out;
}

test('MX-2: 新しい形の答えを、決まりの要る欄の表（DiscoverResult・ListToolsResult・ListPromptsResult・CallToolResult・GetPromptResult・Tool・Implementation）で全部照らす', T, () => {
  const { send } = realSession();
  const miss = [];
  const d = send(req(1, 'server/discover', { _meta: meta() })).result;
  miss.push(...lacks('DiscoverResult', d));
  miss.push(...lacks('Implementation', d._meta['io.modelcontextprotocol/serverInfo']));
  const tl = send(req(2, 'tools/list', { _meta: meta() })).result;
  miss.push(...lacks('ListToolsResult', tl));
  assert.strictEqual(tl.tools.length, REAL_TOOLS.length);
  for (const t of tl.tools) {
    miss.push(...lacks('Tool', t).map((x) => `${t.name}: ${x}`));
    if (!t.inputSchema || t.inputSchema.type !== 'object') miss.push(`${t.name}: inputSchema.type が object でない`);
  }
  const pl = send(req(3, 'prompts/list', { _meta: meta() })).result;
  miss.push(...lacks('ListPromptsResult', pl));
  assert.strictEqual(pl.prompts.length, REAL_PROMPTS.PROMPTS.length);
  miss.push(...lacks('CallToolResult', send(req(4, 'tools/call', { name: 'list_meetings', _meta: meta() })).result));
  miss.push(...lacks('GetPromptResult', send(req(5, 'prompts/get', { name: 'todo_digest', arguments: {}, _meta: meta() })).result));
  assert.deepStrictEqual(miss, []);
});

// 前の形の答え（0.22.1 の rpc.js が出した行）。差し替えた小さな道具2つ・指示書1つ・instructions・版 9.8.7 で、1バイトずつ比べる（RF2212-2）。
// ${ICON} は src/mcp/icon.js の絵（長いので置き換えて書いた）
const LEGACY_GOLDEN = [
  '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{},"prompts":{}},"serverInfo":{"name":"natsu","title":"NaTsu の議事録","version":"9.8.7","icons":[{"src":"data:image/png;base64,${ICON}","mimeType":"image/png","sizes":["64x64"]}]},"instructions":"説明"}}',
  null,
  '{"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"a_read","title":"読む","description":"読む道具","inputSchema":{"type":"object","properties":{},"additionalProperties":false},"annotations":{"readOnlyHint":true}},{"name":"b_write","title":"書く","description":"書く道具","inputSchema":{"type":"object","properties":{"x":{"type":"string"}},"required":["x"],"additionalProperties":false},"annotations":{"readOnlyHint":false,"destructiveHint":true}}]}}',
  '{"jsonrpc":"2.0","id":3,"result":{"prompts":[{"name":"p1","title":"指示書","arguments":[{"name":"meeting","description":"ID","required":true}]}]}}',
  '{"jsonrpc":"2.0","id":4,"result":{"messages":[{"role":"user","content":{"type":"text","text":"本文"}}]}}',
  '{"jsonrpc":"2.0","id":5,"result":{"content":[{"type":"text","text":"答え a_read"}],"isError":false}}',
  '{"jsonrpc":"2.0","id":6,"result":{}}',
  '{"jsonrpc":"2.0","id":7,"error":{"code":-32601,"message":"Method not found"}}',
];

test('MX-3 (a): 前の形（initialize の後）の答えは、差し替えた道具2つ・指示書1つで 0.22.1 の行と1バイトずつ同じ', T, () => {
  const stubTools = [
    { name: 'a_read', title: '読む', description: '読む道具', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } },
    { name: 'b_write', title: '書く', description: '書く道具', inputSchema: { type: 'object', properties: { x: { type: 'string' } }, required: ['x'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true } },
  ];
  const stubPrompts = { PROMPTS: [{ name: 'p1', title: '指示書', arguments: [{ name: 'meeting', description: 'ID', required: true }] }], promptMessages: (n) => (n === 'p1' ? [{ role: 'user', content: { type: 'text', text: '本文' } }] : null) };
  const s = rpc.createSession({ version: '9.8.7', tools: stubTools, prompts: stubPrompts, instructions: '説明', call: (n) => ({ text: `答え ${n}`, isError: false }) });
  const reqs = [
    req(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } }),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    req(2, 'tools/list'),
    req(3, 'prompts/list'),
    req(4, 'prompts/get', { name: 'p1', arguments: { meeting: 'm1' } }),
    req(5, 'tools/call', { name: 'a_read', arguments: {} }),
    req(6, 'ping'),
    req(7, 'resources/list'),
  ];
  reqs.forEach((r, i) => {
    const out = s.handle(JSON.stringify(r));
    const want = LEGACY_GOLDEN[i] === null ? [] : [LEGACY_GOLDEN[i].split('${ICON}').join(ICON_PNG_BASE64)];
    assert.ok(out.length === want.length && out.every((l, j) => l === want[j]), `${r.method}: 前の形の答えが変わった\n得た: ${out.map((l) => l.split(ICON_PNG_BASE64).join('${ICON}')).join('\n')}\n前: ${LEGACY_GOLDEN[i]}`);
  });
});

test('MX-3 (b): 本物の道具と指示書でも、前の形の答えに ttlMs・cacheScope・resultType・_meta が無い', T, () => {
  const { send } = realSession();
  send(req(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }));
  const leaked = [];
  for (const [id, method, params] of [[2, 'tools/list'], [3, 'prompts/list'], [4, 'tools/call', { name: 'list_meetings' }], [5, 'prompts/get', { name: 'todo_digest', arguments: {} }], [6, 'ping']]) {
    const r = send(req(id, method, params)).result;
    assert.ok(r && typeof r === 'object', `${method}: 答えが無い`);
    for (const k of ['ttlMs', 'cacheScope', 'resultType', '_meta']) if (Object.hasOwn(r, k)) leaked.push(`${method}.${k}`);
  }
  assert.deepStrictEqual(leaked, []);
});

// rmcp 3.6.0（Codex v0.177.3 が使う）の客が送る行の形: 番号の id を 0 から・どの要求の _meta にも版と空の clientCapabilities と clientInfo、
// tools/list 以降は progressToken も。initialize は送らない。引数の無い tools/call は arguments を送らない（調べた結果 A の「rmcp の流れ」）
const RMCP_CLIENT = { name: 'rmcp-like', version: '3.6.0' };
const rmcpMeta = (token) => ({ ...(token === undefined ? {} : { progressToken: token }), 'io.modelcontextprotocol/protocolVersion': NEW, 'io.modelcontextprotocol/clientInfo': RMCP_CLIENT, 'io.modelcontextprotocol/clientCapabilities': {} });

test('MX-4: rmcp と同じ行の流れ（initialize なしに server/discover → tools/list → prompts/list → 引数の無い tools/call → resources/list）。3つの一覧に ttlMs と cacheScope・resources/list は -32601', T, () => {
  const { send } = realSession();
  const d = send({ jsonrpc: '2.0', id: 0, method: 'server/discover', params: { _meta: rmcpMeta() } });
  const tl = send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: rmcpMeta(1) } });
  const pl = send({ jsonrpc: '2.0', id: 2, method: 'prompts/list', params: { _meta: rmcpMeta(2) } });
  const call = send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_meetings', _meta: rmcpMeta(3) } });
  const rl = send({ jsonrpc: '2.0', id: 4, method: 'resources/list', params: { _meta: rmcpMeta(4) } });
  assert.deepStrictEqual([d.id, tl.id, pl.id, call.id, rl.id], [0, 1, 2, 3, 4]);
  for (const [name, r] of [['server/discover', d], ['tools/list', tl], ['prompts/list', pl]]) {
    assert.ok(r.result, `${name}: 誤りが返った ${JSON.stringify(r.error)}`);
    assert.ok(Number.isInteger(r.result.ttlMs) && r.result.ttlMs >= 0, `${name}: ttlMs`);
    assert.ok(['public', 'private'].includes(r.result.cacheScope), `${name}: cacheScope`);
    assert.strictEqual(r.result.resultType, 'complete', name);
  }
  assert.strictEqual(d.result.supportedVersions[0], NEW);
  assert.strictEqual(tl.result.tools.length, REAL_TOOLS.length);
  assert.strictEqual(pl.result.prompts.length, REAL_PROMPTS.PROMPTS.length);
  assert.strictEqual(call.result.resultType, 'complete');
  assert.strictEqual(call.result.content[0].type, 'text');
  assert.deepStrictEqual(rl.error, { code: -32601, message: 'Method not found' });
});
