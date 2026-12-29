#!/usr/bin/env node
'use strict';
// mcp-probe.js — 詰めた NaTsu.exe（と node_modules の Electron）で MCP のサーバーを ELECTRON_RUN_AS_NODE=1 で起こし、往復を通す煙テスト
// （0.10.0 Task E-1。MR9・F3・F4・F6・RF65。計画 docs/plans/2026-10-20-100.md）。Claude デスクトップと同じ起こし方（exe に server.js を渡す）。
//
//   node tools/mcp-probe.js --exe <exe> --script <server.js> [--relay <src/mcp-ext/index.js>]
//
// --relay は、Claude デスクトップの拡張機能の中継（計画 docs/plans/2026-12-29-claude-ext.md）を node で起こし、場所の紙で exe と server.js を渡して同じ往復を通す。
//
// 一時フォルダ（日本語と 𠮷 の名前）に種の DB（ふつうの会議1つ pm1 とゴミ箱の会議1つ pt1。test/helpers/mcpdb.js が core と commands の命令だけで作る）を作り、
// NATSU_DATA_DIR で渡す。次の5つを1行ずつ OK／NG で出し、全部 OK なら終了コード 0（使い方の誤りは 2）。全体の見張りは 60 秒。
//   1. 握手の版の initialize → tools/list に16（0.20.0 IM-6: 読む8つと書く8つ。0.18.0 CT-4 は 15・前は6つ。画像の道具の切り替えが切なら 15）・prompts/list に10（0.18.0 CP-1: 指示書。能力に prompts）
//   2. list_meetings がふつうの会議だけを返し、search_passages で両方の会議にある語を探すと、ふつうの会議の箇所だけが出る（D51）
//   3. get_meeting のゴミ箱の会議の ID が not-found
//   4. 起こし直して、rmcp（Codex）と同じ行の流れ: initialize なしに server/discover → tools/list → prompts/list → 引数の無い tools/call →
//      resources/list（-32601）。番号の id を 0 から・どの要求の _meta にも版・空の clientCapabilities・clientInfo、tools/list 以降は progressToken も
//      （0.22.2 Task M。計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 4）。3つの一覧の答えに ttlMs（0 以上の整数）と cacheScope（public か private）
//   5. 標準入力を閉じて 5 秒以内に終わり、標準出力の全部の行が JSON-RPC（どの起動でも）
// 記録（標準エラー）は見ない。一時フォルダは終わりに消す。

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// 0.20.0 IM-6: 道具の数は src/mcp/tools.js の TOOLS（画像の道具の切り替え MCP_IMAGE で 16 か 15）
const TOOL_COUNT = require('../src/mcp/tools').TOOLS.length;
const CHECKS = [
  [1, `握手の版の initialize → tools/list に${TOOL_COUNT}の道具・prompts/list に10の指示書`],
  [2, 'list_meetings はふつうの会議だけ。search_passages で両方の会議にある語を探すと、ふつうの会議の箇所だけ'],
  [3, 'get_meeting のゴミ箱の会議の ID は not-found'],
  [4, 'rmcp（Codex）と同じ行の流れ（initialize なしに server/discover → tools/list → prompts/list → 引数の無い tools/call → resources/list）。3つの一覧に ttlMs と cacheScope'],
  [5, '標準入力を閉じて 5 秒以内に終わり、標準出力の全部の行が JSON-RPC'],
];
const WATCH_MS = 60000;
const LINE_MS = 10000;
const EXIT_MS = 5000;
// 0.22.2 Task M: rmcp 3.6.0 の客が要求ごとに付ける _meta（progressToken は tools/list 以降）
const RMCP_CLIENT = { name: 'mcp-probe', version: '1' };
const rmcpMeta = (token) => ({ ...(token === undefined ? {} : { progressToken: token }), 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': RMCP_CLIENT, 'io.modelcontextprotocol/clientCapabilities': {} });
// 2026-07-28 の CacheableResult の欄（DiscoverResult・ListToolsResult・ListPromptsResult に要る）
const cacheableOk = (r) => Boolean(r && r.result && Number.isInteger(r.result.ttlMs) && r.result.ttlMs >= 0 && (r.result.cacheScope === 'public' || r.result.cacheScope === 'private'));
const USAGE = '使い方: node tools/mcp-probe.js --exe <NaTsu.exe か electron.exe> --script <src/mcp/server.js> [--relay <src/mcp-ext/index.js>]';

const argOf = (argv, name) => { const i = argv.indexOf(name); return i >= 0 && typeof argv[i + 1] === 'string' ? argv[i + 1] : ''; };

/** 全部そろって全部 OK のときだけ 0 */
function exitCodeOf(results) {
  return CHECKS.every(([n]) => results.some((r) => r.n === n && r.ok)) ? 0 : 1;
}

// 標準出力の全部の行が JSON-RPC の答え（JSON で読め、jsonrpc が 2.0）
function allJsonRpc(raw) {
  const lines = String(raw).split('\n').filter((l) => l.length > 0);
  return lines.every((l) => { try { return JSON.parse(l).jsonrpc === '2.0'; } catch (_) { return false; } });
}

// サーバーを1つ起こして1行ずつ話す
function start({ exe, script, relay }, dataDir) {
  const roaming = path.join(dataDir, 'relay-appdata');
  if (relay) {
    const { PAPER_NAME, paperText } = require('../src/mcpExt');
    fs.mkdirSync(path.join(roaming, 'natsu', 'data'), { recursive: true });
    fs.writeFileSync(path.join(roaming, 'natsu', 'data', PAPER_NAME), paperText({ exe: path.resolve(exe), script: path.resolve(script), dbDir: dataDir }));
  }
  const proc = spawn(relay ? process.execPath : exe, [relay || script], {
    env: relay ? { ...process.env, APPDATA: roaming } : { ...process.env, ELECTRON_RUN_AS_NODE: '1', NATSU_DATA_DIR: dataDir },
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  let seen = 0;
  const waiters = [];
  const wake = () => { while (waiters.length) waiters.shift()(); };
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (s) => { out += s; wake(); });
  proc.stderr.on('data', () => {});
  let exited = null;
  proc.on('error', () => { exited = exited || { code: -1 }; wake(); });
  const exitP = new Promise((resolve) => proc.on('exit', (code) => { exited = { code }; wake(); resolve(exited); }));
  const send = (obj) => proc.stdin.write(`${JSON.stringify(obj)}\n`);
  // 次の JSON-RPC の答え（JSON でない行は飛ばす。それは 5 の確かめが数える）
  async function next() {
    const until = Date.now() + LINE_MS;
    for (;;) {
      const lines = out.split('\n').slice(0, -1);
      while (seen < lines.length) {
        const l = lines[seen++];
        try { const j = JSON.parse(l); if (j && j.jsonrpc === '2.0') return j; } catch (_) { /* 次の行 */ }
      }
      if (exited) throw new Error('サーバーが終わった');
      if (Date.now() > until) throw new Error('答えが来ない');
      await new Promise((r) => { waiters.push(r); setTimeout(r, 100); });
    }
  }
  async function close() {
    const t0 = Date.now();
    proc.stdin.end();
    const done = await Promise.race([exitP, new Promise((r) => setTimeout(() => r(null), EXIT_MS))]);
    if (!done) { try { proc.kill(); } catch (_) { /* 終わっている */ } }
    return { ok: Boolean(done), code: done ? done.code : null, ms: Date.now() - t0, raw: out };
  }
  return { send, next, close, kill: () => { try { proc.kill(); } catch (_) { /* 終わっている */ } } };
}

const textOf = (r) => (r && r.result && Array.isArray(r.result.content) && r.result.content[0] && typeof r.result.content[0].text === 'string' ? r.result.content[0].text : '');

async function probe(how) {
  const { mcpDb } = require('../test/helpers/mcpdb');
  const m = mcpDb({ only: ['plain1', 'trash'] });
  const results = [];
  const closes = [];
  const push = (n, ok, note) => results.push({ n, ok: Boolean(ok), note });
  try {
    // 握手の版
    const a = start(how, m.dataDir);
    try {
      a.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-probe', version: '1' } } });
      const init = await a.next();
      a.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      a.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      const list = await a.next();
      const names = list.result && Array.isArray(list.result.tools) ? list.result.tools.map((t) => t.name) : [];
      a.send({ jsonrpc: '2.0', id: 21, method: 'prompts/list' });
      const pl = await a.next();
      const pnames = pl.result && Array.isArray(pl.result.prompts) ? pl.result.prompts.map((p) => p.name) : [];
      const caps = init.result && init.result.capabilities;
      push(1, init.result && init.result.protocolVersion === '2025-06-18' && names.length === TOOL_COUNT && pnames.length === 10 && Boolean(caps && caps.prompts),
        `版 ${init.result && init.result.protocolVersion}・道具 ${names.join(',')}・指示書 ${pnames.length}`);
      a.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_meetings', arguments: {} } });
      const lm = textOf(await a.next());
      a.send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'search_passages', arguments: { query: '予算案', limit: 20 } } });
      const sp = textOf(await a.next());
      push(2, /ID pm1/.test(lm) && !lm.includes('pt1') && /- 印: pm1#/.test(sp) && !sp.includes('pt1'), `一覧に pm1 ${/ID pm1/.test(lm)}・pt1 ${lm.includes('pt1')}／箇所に pm1 ${/- 印: pm1#/.test(sp)}・pt1 ${sp.includes('pt1')}`);
      a.send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_meeting', arguments: { id: 'pt1' } } });
      const gm = await a.next();
      push(3, gm.result && gm.result.isError === true && /その ID の議事録はありません/.test(textOf(gm)), `isError ${gm.result && gm.result.isError}`);
    } catch (e) {
      for (const n of [1, 2, 3]) if (!results.some((r) => r.n === n)) push(n, false, `止まった: ${e.message}`);
    } finally { closes.push(await a.close()); }
    // 新しい版（起こし直す）: rmcp（Codex）と同じ行の流れ
    const b = start(how, m.dataDir);
    try {
      b.send({ jsonrpc: '2.0', id: 0, method: 'server/discover', params: { _meta: rmcpMeta() } });
      const d = await b.next();
      b.send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: rmcpMeta(1) } });
      const tl = await b.next();
      b.send({ jsonrpc: '2.0', id: 2, method: 'prompts/list', params: { _meta: rmcpMeta(2) } });
      const pl = await b.next();
      b.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_meetings', _meta: rmcpMeta(3) } });
      const c = await b.next();
      b.send({ jsonrpc: '2.0', id: 4, method: 'resources/list', params: { _meta: rmcpMeta(4) } });
      const rl = await b.next();
      const tn = tl.result && Array.isArray(tl.result.tools) ? tl.result.tools.length : 0;
      const pn = pl.result && Array.isArray(pl.result.prompts) ? pl.result.prompts.length : 0;
      const cache = [d, tl, pl].map(cacheableOk);
      const ok = d.id === 0 && tl.id === 1 && pl.id === 2 && c.id === 3 && rl.id === 4
        && d.result && Array.isArray(d.result.supportedVersions) && d.result.supportedVersions[0] === '2026-07-28'
        && cache.every(Boolean) && tn === TOOL_COUNT && pn === 10
        && c.result && c.result.resultType === 'complete' && /ID pm1/.test(textOf(c))
        && rl.error && rl.error.code === -32601;
      push(4, ok, `版 ${d.result && d.result.supportedVersions && d.result.supportedVersions.join(',')}・ttlMs と cacheScope（discover ${cache[0]}・tools ${cache[1]}・prompts ${cache[2]}）・道具 ${tn}・指示書 ${pn}・答えの形 ${c.result && c.result.resultType}・resources/list ${rl.error && rl.error.code}`);
    } catch (e) {
      push(4, false, `止まった: ${e.message}`);
    } finally { closes.push(await b.close()); }
    const bad = closes.filter((x) => !x.ok || x.code !== 0 || !allJsonRpc(x.raw));
    push(5, bad.length === 0, closes.map((x) => `終了 ${x.code}（${x.ms}ms）・JSON-RPC だけ ${allJsonRpc(x.raw)}`).join('／'));
  } finally {
    m.done();
  }
  return results;
}

async function main(argv) {
  const exe = argOf(argv, '--exe');
  const script = argOf(argv, '--script');
  const relay = argOf(argv, '--relay');
  if (!exe || !script) { console.error(USAGE); return 2; }
  const watch = setTimeout(() => { console.log('NG 時間切れ（60 秒）'); process.exit(1); }, WATCH_MS);
  let results = [];
  try {
    results = await probe({ exe: path.resolve(exe), script: path.resolve(script), relay: relay && path.resolve(relay) });
  } catch (e) {
    console.log(`NG 止まった: ${e && e.message}`);
  }
  clearTimeout(watch);
  for (const [n, what] of CHECKS) {
    const r = results.find((x) => x.n === n);
    console.log(`${r && r.ok ? 'OK' : 'NG'} ${n} ${what}${r && r.note ? `（${r.note}）` : '（結果が無い）'}`);
  }
  const code = exitCodeOf(results);
  console.log(code === 0 ? `結果: ${CHECKS.length} 件とも OK` : '結果: NG');
  return code;
}

module.exports = { CHECKS, exitCodeOf, allJsonRpc, probe };

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
