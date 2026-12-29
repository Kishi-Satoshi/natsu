// mcp-probe のテストの偽の古いサーバー（0.22.2 Task M）: 本物のサーバーを動かすが、答えの行から ttlMs と cacheScope を外す
// （0.22.1 までの新しい形の答え。rmcp の客（Codex）は server/discover の答えを読めずに握手で止まった）
'use strict';
const write = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  const text = String(chunk);
  const out = text.split('\n').map((l) => {
    try {
      const j = JSON.parse(l);
      if (j && j.result && typeof j.result === 'object') { delete j.result.ttlMs; delete j.result.cacheScope; return JSON.stringify(j); }
    } catch (_) { /* JSON でない行はそのまま */ }
    return l;
  }).join('\n');
  return write(out, ...rest);
};
require('../../../src/mcp/server.js').main();
