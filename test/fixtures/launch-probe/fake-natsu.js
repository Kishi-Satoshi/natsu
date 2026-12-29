// launch-probe のテストの偽の NaTsu.exe（0.22.2 Task L。計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12）。
// tools/launch-probe.js は「exe に server.js を渡す」形で起こすので、テストは exe に Node・script にこのファイルを渡す。
// 環境の変数 FAKE_LAUNCH で振る舞いを変える:
//   ok（既定）… 守りに当たった NaTsu と同じ: %APPDATA%\natsu\engine.log に mcp-stray の1行を足して 0 で終わる（標準出力は空）
//   code1 … 1行足して 1 で終わる・stdout … 1行足して標準出力に字を出す・crlf … 1行足して改行 1 つだけ出す・none … 足さずに 0・twice … 2行足して 0・hang … 終わらない
// ELECTRON_RUN_AS_NODE が環境にあれば（probe が外し忘れた）、本物の MCP のサーバーとして動いた形にする（標準出力に JSON-RPC・行を足さない）
'use strict';
const fs = require('node:fs');
const path = require('node:path');

if (Object.keys(process.env).some((k) => k.toUpperCase() === 'ELECTRON_RUN_AS_NODE')) {
  process.stdout.write('{"jsonrpc":"2.0","id":0,"result":{}}\n');
  process.exit(0);
}
const mode = process.env.FAKE_LAUNCH || 'ok';
const add = (n) => {
  const dir = path.join(process.env.APPDATA, 'natsu');
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i += 1) {
    fs.appendFileSync(path.join(dir, 'engine.log'),
      `[${new Date().toISOString()}] 起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 ${process.env.NATSU_MCP === '1' ? 'あり' : 'なし'}）\n`, 'utf8');
  }
};
if (mode === 'hang') setInterval(() => {}, 1000);
else if (mode === 'none') process.exit(0);
else {
  add(mode === 'twice' ? 2 : 1);
  if (mode === 'stdout') process.stdout.write('ようこそ\n');
  if (mode === 'crlf') process.stdout.write('\r\n');   // 本物の NaTsu.exe が Windows で終わるときに出す改行 1 つ
  process.exitCode = mode === 'code1' ? 1 : 0;
}
