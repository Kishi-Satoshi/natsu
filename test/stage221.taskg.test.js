/*
 * stage221.taskg.test.js — 0.22.1 Task G（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3）: 案内の字
 * - ヘルプ「要約の作られ方」・INSTALL の Codex の節: PowerShell 7 が要ること（5.1 では止まる・入れ方の一つの winget・会社の PC の承認）、
 *   入れ方の問いを出さないこと、起動し直さなくても見つけること、止まったときに窓に出る字（コードの字のまま）と、窓を閉じるとボタンが戻ること。
 * - ヘルプ「Claude Code を入れてログインする」: 入れる窓が止まったときの字（コードの字のまま）と、窓を閉じるとボタンが戻ること。
 * - 設計書: D216 の 2026-12-12 の書き添えと、版の表の 0.22.0 の欄の「直しの版 0.22.1」（後ろの 1.0.0 の欄はずらさない）。
 * - 計画: Task G の裁定と字の一覧。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T = { timeout: 5000 };
const codexCli = require('../src/codex-cli');
const claudeCli = require('../src/claude-cli');

// 窓の中の字は INSTALL_PS の Write-Host '…' から取る（案内がコードの字と食い違わないように）
const hostLines = (ps) => [...ps.matchAll(/Write-Host '([^']+)'/g)].map((m) => m[1]);
const WINGET = '`winget install --id Microsoft.PowerShell --source winget`';
// 自分で入れるときの台本の問い（OpenAI の台本の Read-Host の字。置き換えは y、すぐ始めるかは n。点検の直し 2026-12-12）
const MANUAL_YN = '「Replace it with the current Codex setup now?」と問われたら `y`、「Start Codex now?」と問われたら `n` と答えます。';

test('Task G（0.22.1）: 窓の中の字（止まったときの次の手と最後の「閉じてください」）は、今のコードの字', T, () => {
  const cx = hostLines(codexCli.INSTALL_PS);
  const cl = hostLines(claudeCli.INSTALL_PS);
  assert.ok(cx.includes('NaTsu: 要約に使う ChatGPT を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。'), cx.join(' / '));
  assert.ok(cl.includes('NaTsu: 要約に使う Claude を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。'), cl.join(' / '));
  for (const l of [cx, cl]) assert.ok(l.includes('NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。'), l.join(' / '));
  assert.ok(read('src/main.js').includes("'no-pwsh': `${CX} を入れるには PowerShell 7 が要ります（"), 'main の PowerShell 7 の案内の頭が変わった（ヘルプと INSTALL の引用も直す）');
});

test('Task G（0.22.1）: ヘルプ「要約の作られ方」の Codex の節に、PowerShell 7・winget・会社の PC の承認・問いを出さない・起動し直さない・止まったときの窓の字・ボタンが戻る・自分で入れる手順', T, () => {
  const t = read('help/articles/summary/how-summaries.md');
  assert.match(t, /^updated: 2026-12-28$/m);   // 出席者（計画 docs/plans/2026-12-28-attendees.md）で意図して変えた: 出席者と題名の文を足した日
  const sec = t.slice(t.indexOf('## ChatGPT で作る（試しの機能） {#codex}'));
  assert.ok(sec.includes('押すと PowerShell 7 の窓が開き') && !sec.includes('押すと PowerShell の窓が開き'), '入れる窓が PowerShell 7 でない');
  for (const w of ['### PowerShell 7 が要ります {#codex-powershell7}', '### 入れられなかったとき {#codex-install-fails}', '### 自分で入れるとき {#codex-manual}',
    'PowerShell 5.1 では OpenAI の入れ方が途中で止まることがあるため、NaTsu は PowerShell 7 でだけ動かします', WINGET, '情報システムの承認が要ることがあります', '途中の問いは出さずに進みます',
    'NaTsu を起動し直す必要はありません', '「ChatGPT を入れるには PowerShell 7 が要ります」', MANUAL_YN, '](#codex-powershell7)',
    '［設定］→［要約］のボタンは押せません', '古い形の Codex が既定の置き場所にあり', 'npm で入れた Codex があっても止まらず',
    '「NaTsu: 要約に使う ChatGPT を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。」',
    '「NaTsu: この窓を閉じてください（閉じると NaTsu が確かめ直します）。」', '窓を閉じると、NaTsu が確かめ直してボタンが戻ります', '`pwsh`']) assert.ok(sec.includes(w), `「${w}」が無い`);
  assert.ok(!/MCP|config\.toml/.test(sec), '0.22.2 へ移した MCP のことがある');
  // 点検の直し（2026-12-12）: 見えるボタンは3つでない（［確かめる］と、［ログイン］か［入れる］の一方）・置き換えの問いで止まるのは台本の古い形の Codex だけ
  for (const w of ['3つのボタン', '別の形で入れた', '問いが出たら答えます']) assert.ok(!sec.includes(w), `「${w}」が残っている`);
});

test('Task G（0.22.1）: ヘルプ「Claude Code を入れてログインする」とはじめかたに、入れる窓が止まったときの字と、窓を閉じるとボタンが戻ること', T, () => {
  const t = read('help/articles/start/claude-code.md');
  assert.match(t, /^updated: 2026-12-27$/m);
  assert.ok(t.includes('「NaTsu: 要約に使う Claude を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。」'), '止まったときの字が無い');
  assert.ok(t.includes('窓を閉じると、NaTsu が確かめ直してボタンが戻ります'), 'ボタンが戻ることが無い');
  assert.ok(t.includes('［設定］→［要約］のボタンは押せません') && !t.includes('3つのボタン'), '止まるボタンの書き方が見える画面と違う');
  assert.ok(!t.includes('PowerShell 7'), 'Claude の入れ方の PowerShell の版は変えていない（CY-R8）');
  const g = read('help/articles/start/getting-started.md');
  // 2026-12-14（ヘルプの Edge の案内。計画 docs/plans/2026-12-14-help-edge.md）で意図して変えた: はじめかたの手順1 に Edge の1行を足して updated を 2026-12-14 にした。ここでは 2026-12-12 以降を見る
  assert.ok(((g.match(/^updated: (\d{4}-\d\d-\d\d)$/m) || [])[1] || '') >= '2026-12-12', 'はじめかたの updated を直していない');
  assert.ok(g.includes('入れられなかったときは、窓に赤い字で理由が出ます。窓を閉じると、ボタンが戻ります。'), 'はじめかたの手順3 に止まったときのことが無い');
});

test('Task G（0.22.1）: INSTALL の Codex の節に、PowerShell 7・winget・会社の PC の承認・問いを出さない・起動し直さない・止まったとき・自分で入れる手順。Claude Code の節にも止まったとき', T, () => {
  const ins = read('INSTALL.md');
  const sec = ins.slice(ins.indexOf('## （試しの機能）ChatGPT で要約する'), ins.indexOf('## 使い方（最初の1回）'));
  assert.ok(sec.includes('PowerShell 7 の窓で OpenAI の公式の入れ方') && !sec.includes('PowerShell の窓で OpenAI'), '入れる窓が PowerShell 7 でない');
  for (const w of ['**PowerShell 7 が要ります（0.22.1 から）。**', 'PowerShell 5.1 では OpenAI の入れ方が途中で止まることがあるため、NaTsu は［ChatGPT を入れる］を PowerShell 7 の窓でだけ動かします', WINGET, '情報システムの承認が要ることがあります',
    MANUAL_YN, '次の手順で自分で入れてください', '［設定］→［要約］のボタンは押せません', '古い形の Codex が既定の置き場所にあり', 'npm で入れた Codex があっても止まらず',
    '途中の問いは出さずに進みます', 'NaTsu を起動し直す必要はありません', '`%LOCALAPPDATA%\\Programs\\OpenAI\\Codex\\bin`', '「ChatGPT を入れるには PowerShell 7 が要ります」',
    '**入れられなかったとき:**', '窓を閉じると、NaTsu が確かめ直してボタンが戻ります', '`pwsh`']) assert.ok(sec.includes(w), `「${w}」が無い`);
  for (const w of ['3つのボタン', '別の形で入れた', '問いが出たら答えます']) assert.ok(!sec.includes(w), `INSTALL に「${w}」が残っている`);
  const cl = ins.slice(ins.indexOf('## Claude を入れる（オンラインの要約）'), ins.indexOf('## （試しの機能）ChatGPT で要約する'));
  assert.ok(cl.includes('入れられなかったときは、窓に元の理由が赤い字で出ます（0.22.1 から）。窓を閉じると、NaTsu が確かめ直してボタンが戻ります。'), 'Claude の節に止まったときのことが無い');
});

