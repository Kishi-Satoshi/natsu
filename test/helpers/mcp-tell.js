/*
 * mcp-tell.js — テストだけの MCP のサーバーの入口（D261）。つながった知らせの送り直しを 200ms ごとにする（本物は1時間ごと）
 */
'use strict';

require('../../src/mcp/server').main({ tellMs: 200 });
