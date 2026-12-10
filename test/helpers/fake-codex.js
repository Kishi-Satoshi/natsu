#!/usr/bin/env node
'use strict';
// 偽の codex（ChatGPT（Codex）の CLI。0.22.0 CX-1・計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4）。テストは本物の codex を走らせない。
// node で起こされる（preArgs にこの台本を置く）か、mainrun が codexExe の代わりに node で起こす（helpers/fake-claude.js と同じ形）。
//   login status → FAKE_CODEX_LOGIN で答える（既定 chatgpt）。本物の字は公式に書かれていない（計画の C2）ので、非公式の写しに近い形にしてある:
//                  chatgpt → 「Logged in using ChatGPT」で 0 / apikey → 「Logged in using an API key - sk-…」で 0 / none → 「Not logged in」で 1 /
//                  old → 古い版のまね（login status を知らない）で 2。字は本物と同じく stderr に書く
//   exec         → 標準入力を全部読み、FAKE_CODEX_MODE で答える（下の ANSWERS）。最後の答えだけを stdout へ、進み具合は stderr へ
//                  標準入力に FAKE_CODEX_EXPECT（文字起こし）・FAKE_CODEX_EXPECT_ASK（指示文）があるかを記録に書く
// 受けたものは FAKE_CODEX_LOG に1行の JSON で書く。envKeys は課金に関わる変数の名前だけ（大小を問わず OPENAI_API_KEY・CODEX_API_KEY・
// CODEX_ACCESS_TOKEN・OPENAI_BASE_URL）。cwdEntries は作業フォルダにあるものの数（空のフォルダで呼ぶことを見る）

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const env = process.env;
const log = env.FAKE_CODEX_LOG;
const note = (o) => { if (log) { try { fs.appendFileSync(log, `${JSON.stringify(o)}\n`); } catch (_) { /* 片付けの後 */ } } };

const BILLING = ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'OPENAI_BASE_URL'];
const envKeys = Object.keys(env).filter((k) => BILLING.includes(k.toUpperCase())).sort();
let cwdEntries = -1;
try { cwdEntries = fs.readdirSync(process.cwd()).length; } catch (_) { cwdEntries = -1; }
const cwd = path.basename(process.cwd());

const MD = env.FAKE_CODEX_MD || [
  '## 概要',
  '進捗の確認を行った。',
  '',
  '## 報告事項',
  '- 進捗の確認を行った。',
  '',
  '## 決定事項',
  '- 特になし',
  '',
  '## アクションアイテム',
  '- [ ] 進捗の確認をまとめる（担当: 山田 / 期限: 来週金曜）',
  '',
  '## 課題・持ち越し事項',
  '- 特になし',
].join('\n');

const finish = ({ out = '', errText = '', code }) => {
  if (errText) process.stderr.write(errText);
  if (!out) { process.exit(code); return; }
  process.stdout.write(out, () => process.exit(code));
};
const err = (text, code = 1) => ({ errText: `[2026-12-10T00:00:00] ERROR: ${text}\n`, code });
const ANSWERS = {
  ok: () => ({ out: `${MD}\n`, errText: 'OpenAI Codex\n--------\nworkdir: x\n--------\nthinking\n', code: 0 }),
  limit: () => err("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), or try again in 2 hours 5 minutes."),
  overloaded: () => err('stream error: exceeded retry limit, last status: 503 Service Unavailable'),
  expired: () => err('Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.'),
  quota: () => err('Quota exceeded. Check your plan and billing details. insufficient_quota'),
  badflag: () => ({ errText: "error: unexpected argument '--ephemeral' found\n", code: 2 }),
  garbage: () => ({ out: '', code: 0 }),
  huge: () => ({ out: `${'x'.repeat(6 * 1024 * 1024)}\n`, code: 0 }),
};

if (args[0] === 'login' && args[1] === 'status') {
  note({ kind: 'login', args, envKeys, cwd });
  const m = env.FAKE_CODEX_LOGIN || 'chatgpt';
  if (m === 'old') finish({ errText: "error: unrecognized subcommand 'status'\n", code: 2 });
  else if (m === 'none') finish({ errText: 'Not logged in\n', code: 1 });
  else if (m === 'apikey') finish({ errText: 'Logged in using an API key - sk-proj-***ABCD\n', code: 0 });
  else finish({ errText: 'Logged in using ChatGPT\n', code: 0 });
} else if (args[0] === 'exec') {
  const mode = env.FAKE_CODEX_MODE || 'ok';
  const chunks = [];
  process.stdin.on('data', (d) => chunks.push(d));
  process.stdin.on('end', () => {
    const text = Buffer.concat(chunks).toString('utf8');
    const expect = env.FAKE_CODEX_EXPECT || '';
    const expectAsk = env.FAKE_CODEX_EXPECT_ASK || '';
    note({ kind: 'exec', args, envKeys, cwd, cwdEntries, stdinBytes: Buffer.byteLength(text),
      stdinHasTranscript: !!expect && text.includes(expect), stdinHasAsk: !!expectAsk && text.includes(expectAsk),
      stdinHasImage: /data:image|iVBORw0KGgo|\/9j\//.test(text) });
    if (mode === 'slow') { setTimeout(() => finish(ANSWERS.ok()), Number(env.FAKE_CODEX_DELAY || 0)); return; }
    finish((ANSWERS[mode] || ANSWERS.ok)());
  });
} else {
  finish({ errText: `fake-codex: unknown args ${JSON.stringify(args)}\n`, code: 2 });
}
