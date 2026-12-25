#!/usr/bin/env node
'use strict';
// 偽の claude（Claude Code の CLI）。テストは本物の claude を走らせない（第1c回 B-2・B-3）。
// node で起こされる（preArgs にこの台本を置く）か、Windows 以外では PATH に「claude」として写して起こされる。
//   auth status → FAKE_CLAUDE_AUTH（既定 claude.ai）で {"loggedIn":…,"authMethod":…}。none なら 1 で終わる。
//                 FAKE_CLAUDE_AUTH_DELAY（ミリ秒）があれば、その間待ってから答える（時間切れの確かめ）
//   --version   → 2.1.300 (Claude Code)
//   -p          → 標準入力を全部読み、FAKE_CLAUDE_MODE で答える（下の ANSWERS）
//                 標準入力に FAKE_CLAUDE_EXPECT（文字起こし）・FAKE_CLAUDE_EXPECT_ASK（指示文）があるかを記録に書く
//                 FAKE_CLAUDE_STDIN=1 なら標準入力の全文も記録に書く（stdinText。0.12.0 SP-4）
// 受けたものは FAKE_CLAUDE_LOG に1行の JSON で書く。envKeys は課金に関わる変数の名前だけ（大小を問わず
// ANTHROPIC_・CLAUDE_CODE_USE_・CLAUDE_CODE_OAUTH_ で始まるものと CLAUDE_CODE_SIMPLE）。CLAUDE_CODE_ で始まる
// ほかの変数は数えない（Claude Code の中でテストを回すと置かれていて、外さなくてよいため）。
// 既定の Markdown は fake-llama.js と同じ見出しで、文字起こしに無い担当・期限を混ぜてある（B-3 で照らしを見る）。

const fs = require('fs');

const args = process.argv.slice(2);
const env = process.env;
const log = env.FAKE_CLAUDE_LOG;
const note = (o) => { if (log) { try { fs.appendFileSync(log, `${JSON.stringify(o)}\n`); } catch (_) { /* 片付けの後 */ } } };

const BILLING_PREFIXES = ['ANTHROPIC_', 'CLAUDE_CODE_USE_', 'CLAUDE_CODE_OAUTH_'];
const envKeys = Object.keys(env).filter((k) => {
  const up = k.toUpperCase();
  return up === 'CLAUDE_CODE_SIMPLE' || BILLING_PREFIXES.some((p) => up.startsWith(p));
}).sort();

const MD = env.FAKE_CLAUDE_MD || [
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
  '- [ ] 資料を配布する（担当: 鈴木 / 期限: 10/23）',
  '',
  '## 課題・持ち越し事項',
  '- 特になし',
].join('\n');

const result = (isError, text, extra = {}) => JSON.stringify({ type: 'result', subtype: 'success', is_error: isError, ...extra, result: text, total_cost_usd: 0.01, session_id: 's' });
const ok = () => ({ out: `${result(false, MD)}\n`, code: 0 });
const err = (text, extra) => ({ out: `${result(true, text, extra)}\n`, code: 1 });
const ANSWERS = {
  ok,
  limit: () => err("You've hit your session limit · resets 3:45pm"),
  weekly: () => err("You've hit your weekly limit · resets Mon 12:00am"),
  notlogged: () => err('Not logged in · Please run /login'),
  expired: () => err('Login expired · Please run /login'),
  overloaded: () => err('API Error: Repeated 529 Overloaded errors. The API is at capacity — this is usually temporary.'),
  hold: () => err("Your account is on hold and can't use Claude Code. View details or appeal: https://claude.ai/restricted"),
  // 第1b回の続き Lane F: 利用者の PC の 0.5.0 で見たままの返事（auth status は claude.ai なのに -p だけが落ちる）
  expired401: () => err('Failed to authenticate. API Error: 401 OAuth access token has expired. Re-authenticate to continue.', { api_error_status: 401 }),
  limit429: () => err('API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"rate limited"}}', { api_error_status: 429 }),
  garbage: () => ({ out: 'not json\n', code: 0 }),
  // stdout が 5MB を越える。読める成功の行にしておく（上限で止めなければ ok: true になり、上限の確かめになる）
  huge: () => ({ out: `${result(false, 'x'.repeat(6 * 1024 * 1024))}\n`, code: 0 }),
};

const finish = ({ out = '', errText = '', code }) => {
  if (errText) process.stderr.write(errText);
  if (!out) { process.exit(code); return; }
  process.stdout.write(out, () => process.exit(code));
};

if (args[0] === 'auth' && args[1] === 'status') {
  note({ kind: 'auth', args, envKeys, cwd: require('path').basename(process.cwd()) });
  const method = env.FAKE_CLAUDE_AUTH || 'claude.ai';
  const loggedIn = method !== 'none';
  const answer = () => finish({ out: `${JSON.stringify({ loggedIn, authMethod: method })}\n`, code: loggedIn ? 0 : 1 });
  const delay = Number(env.FAKE_CLAUDE_AUTH_DELAY || 0);
  if (delay > 0) setTimeout(answer, delay); else answer();
} else if (args.includes('--version')) {
  finish({ out: '2.1.300 (Claude Code)\n', code: 0 });
} else if (args.includes('-p')) {
  const mode = env.FAKE_CLAUDE_MODE || 'ok';
  const chunks = [];
  process.stdin.on('data', (d) => chunks.push(d));
  process.stdin.on('end', () => {
    const stdin = Buffer.concat(chunks);
    const text = stdin.toString('utf8');
    // ハラスメントチェックの判定（src/hc/judge.js の ASK）。FAKE_CLAUDE_HC の文をそのまま答える（無ければ候補なし）。文は記録に書かない
    if (args.some((a) => a.includes('答えの JSON だけを出力してください'))) {
      note({ kind: 'hc', lines: text.split('\n').filter(Boolean).length, args, envKeys, ...(env.FAKE_CLAUDE_STDIN === '1' ? { stdinText: text } : {}) });
      setTimeout(() => finish(mode === 'ok' ? { out: `${result(false, env.FAKE_CLAUDE_HC || '{"items":[]}')}\n`, code: 0 } : ANSWERS[mode]()), Number(env.FAKE_CLAUDE_HC_DELAY || 0));
      return;
    }
    const expect = env.FAKE_CLAUDE_EXPECT || '';
    const expectAsk = env.FAKE_CLAUDE_EXPECT_ASK || '';
    if (!args.includes('--input-format')) note({ kind: 'p', args, cwd: process.cwd(), envKeys, stdinBytes: stdin.length,   // 0.20.0 IM-5: 画像の形は下の stream の記録だけ
      stdinHasTranscript: !!expect && text.includes(expect), stdinHasAsk: !!expectAsk && text.includes(expectAsk),
      // 0.11.0 M-2: 書式の見出しの行だけ（## と ###。文字起こしとメモの中身は書かない）
      stdinHeads: text.split('\n').filter((l) => /^#{2,3} /.test(l)),
      // 0.12.0 SP-4: FAKE_CLAUDE_STDIN=1 のときだけ標準入力の全文（札とタイムラインの順を見る場面）
      ...(env.FAKE_CLAUDE_STDIN === '1' ? { stdinText: text } : {}) });
    if (mode === 'badflag') { finish({ errText: "error: unknown option '--safe-mode'\n", code: 1 }); return; }   // 古い版のまね
    // 0.20.0 IM-5: 画像の形（--input-format stream-json）。1行の利用者の言葉を読み、字の塊・画像の塊の並びを記録に書く（base64 は長さだけ）。
    // 答えは本物と同じく system・assistant・result の行のあとに rate_limit_event の行（最後の行は result でない）。
    // FAKE_CLAUDE_IMAGE_MODE: imgfail（画像を読めない誤りの result）・imglimit（上限）・badflag（古い版: --input-format を知らない）・garbage（result の行が無い）
    if (args.includes('--input-format')) {
      let msg = null;
      try { msg = JSON.parse(text.trim()); } catch (_) { msg = null; }
      const content = msg && msg.message && Array.isArray(msg.message.content) ? msg.message.content : [];
      note({ kind: 'stream', args, lines: text.split('\n').filter(Boolean).length, blocks: content.map((b) => (b.type === 'image' ? { type: 'image', mediaType: b.source && b.source.media_type, dataLen: String((b.source && b.source.data) || '').length } : { type: b.type, text: env.FAKE_CLAUDE_STDIN === '1' ? b.text : String(b.text || '').slice(0, 40) })) });
      const im = env.FAKE_CLAUDE_IMAGE_MODE || '';
      if (im === 'badflag') { finish({ errText: "error: unknown option '--input-format'\n", code: 1 }); return; }
      if (im === 'garbage') { finish({ out: `${JSON.stringify({ type: 'system', subtype: 'init' })}\n`, code: 0 }); return; }
      const res = im === 'imgfail' ? result(true, 'API Error: 400 Could not process image') : im === 'imglimit' ? result(true, "You've hit your session limit · resets 3:45pm") : result(false, `${MD}\n（画像 ${content.filter((b) => b.type === 'image').length} 枚を見た）`);
      const out = [JSON.stringify({ type: 'system', subtype: 'init' }), JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'x' }] } }), res, JSON.stringify({ type: 'rate_limit_event', is_error: false })].join('\n');
      finish({ out: `${out}\n`, code: im === 'imgfail' || im === 'imglimit' ? 1 : 0 });
      return;
    }
    if (mode === 'slow') { setTimeout(() => finish(ok()), Number(env.FAKE_CLAUDE_DELAY || 0)); return; }
    finish((ANSWERS[mode] || ok)());
  });
} else {
  finish({ errText: `fake-claude: unknown args ${JSON.stringify(args)}\n`, code: 2 });
}
