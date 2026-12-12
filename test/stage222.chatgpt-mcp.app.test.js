/*
 * stage222.chatgpt-mcp.app.test.js — 0.22.2 Task C: 設定のカード「AI との連携（MCP）」の2行（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5・8・
 * AQ2212-4「「AI との連携（MCP）」1 つの欄に 2 行」・RF2212-11・RF2212-14）
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。main の答えは偽物（preload.js の名前から作る）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { parseHTML } = require('./helpers/simdom');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 8000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const html = fs.readFileSync(APP, 'utf8');
const doc = parseHTML(html).root;
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const LIST = [{ id: 'pa1', title: titleAt('2026-10-16T01:00:00.000Z'), date: '10/16', durationSec: 1800, hasSummary: true }];
const PAGE = (id) => ({ page: { id, title: titleAt('2026-10-16T01:00:00.000Z'), createdAt: '2026-10-16T01:00:00.000Z', durationSec: 1800, blocks: [], memo: '', meetingType: 'general' }, segments: [] });
const UI = () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' } });
const ST = (state, running = false) => ({ desktop: { state, files: state === 'noclaude' ? 0 : 1, running } });
const GS = (state, o = {}) => ({ state, custom: false, ...o });
const open = (o = {}) => load(APP, { preloadSrc: PRELOAD, html, returns: { pagesSearch: () => LIST, pageGet: PAGE, uiState: UI, openHelp: () => true, mcpStatus: () => ST('none'), mcpChatgptStatus: () => GS('none'), ...o } });
const $ = (l, id) => l.document.getElementById(id);
const click = async (l, el) => { (typeof el === 'string' ? $(l, el) : el).dispatchEvent({ type: 'click' }); await l.drain(); };
const pick = async (l, sec) => { const nav = $(l, 'setNav'); nav.dispatchEvent({ type: 'click', target: nav.querySelector(`[data-sec="${sec}"]`) }); await l.drain(); };
const openSummary = async (o) => { const l = await open(o); await l.drain(); await click(l, 'tabBtnSettings'); await pick(l, 'summary'); return l; };
const pending = () => new Promise(() => {});

// 字（計画の決めたこと 8 の案と、作り手の案。持ち主に見せて OK をもらう）
const HEAD = 'AI との連携（MCP）';
const LEAD = 'Claude や ChatGPT のアプリから議事録を読み、頼んだときは書き戻せるようにします。';
const W_ANTHROPIC = '※ 読んだ議事録は Claude（Anthropic）へ送られます。';
const W_OPENAI = '※ 読んだ議事録は ChatGPT（OpenAI）へ送られます。';
const C_DESC = 'Claude デスクトップの設定に NaTsu の MCP を足します。';
// 0.22.2 字の点検（計画の「字の点検と持ち主の答え」ST-R8・L4）で意図して変えた: 初めて出る所は「Windows の ChatGPT のデスクトップアプリ」
const G_DESC = 'Windows の ChatGPT のデスクトップアプリの設定に NaTsu の MCP を足します。';
// 0.22.2 字の点検（計画の「字の点検と持ち主の答え（2026-12-12）」）で意図して変えた: stale と stale-env は同じ字（M2。状態の符号は別のまま）・CODEX_HOME（L1）・
// same（M1）・NaTsu の設定（M7）・nocodex は手で入れる値を外した字（AQ2212-14）・error と write に理由の記録（L3）・paths（L8）・環境変数（L1）
const LOG_HINT = '続くときは、理由の記録を見てください。理由の記録: %APPDATA%\\natsu\\engine.log';
const G_SHORT = {
  checking: '確かめています…', none: '登録していません', same: '登録済み', stale: '登録が古くなっています', 'stale-env': '登録が古くなっています',
  off: 'ChatGPT の設定でオフになっています', other: '別の「natsu」の登録があります', error: '今は確かめられません', old: 'ChatGPT（Codex）が古いです',
  nocodex: 'ChatGPT（Codex）が見つかりません', 'home-relative': 'CODEX_HOME の設定を使えません', 'home-missing': 'CODEX_HOME のフォルダがありません',
};
const G_LONG = {
  none: '［ChatGPT に登録］を押すと、ChatGPT から議事録を読めるようになります。',
  same: '登録されています。ChatGPT に NaTsu が出ないときは、ChatGPT のアプリを終了して起動し直してください。',
  stale: 'NaTsu を別の場所に入れ直したときなどに起きます。［ChatGPT に登録し直す］を押してください。',
  'stale-env': 'NaTsu を別の場所に入れ直したときなどに起きます。［ChatGPT に登録し直す］を押してください。',
  off: 'ChatGPT の設定で natsu がオフになっています。使うときは、ChatGPT の設定でオンにしてから、NaTsu の設定を開き直してください（NaTsu はオンに戻しません）。',
  other: 'ChatGPT に、NaTsu のものでない「natsu」という登録があります。ChatGPT の設定でその登録を消すか名前を変えてから、［ChatGPT に登録］を押してください。',
  error: `ChatGPT の設定を今は確かめられません（設定ファイルを読めないときも）。少し待ってから、NaTsu の設定を開き直してください。${LOG_HINT}`,
  old: 'ChatGPT（Codex）が古いため、登録できません。［ChatGPT（Codex）を入れる］で入れ直してください。',
  nocodex: 'ChatGPT に登録するには、ChatGPT（Codex）が要ります（要約に使わなくても）。［ChatGPT（Codex）を入れる］を押してください。',
  'home-relative': '環境変数 CODEX_HOME が相対の場所のため、確かめも登録もしません。CODEX_HOME を絶対の場所にするか、外してください。',
  'home-missing': '環境変数 CODEX_HOME のフォルダが無いため、確かめも登録もしません。フォルダを作るか、CODEX_HOME を外してください。',
  backup: 'ChatGPT の設定ファイルの控えを写せなかったため、登録を変えませんでした。少し待ってから、もう一度押してください。',
  write: `ChatGPT（Codex）が登録を変えられませんでした。少し待ってから、もう一度押してください。${LOG_HINT}`,
  verify: '登録を変えた後の確かめが合いませんでした（ほかのプログラムが設定を書き換えたときなど）。少し待ってから、NaTsu の設定を開き直して確かめてください。',
  paths: 'NaTsu か議事録のフォルダの場所を登録に使えませんでした。NaTsu を入れ直してから、もう一度押してください。',
};
// H3: CODEX_HOME の注は状態の字の後ろだけ（押した後の字「外しました」などの後ろには足さない）
const G_HOME = '（この PC は CODEX_HOME の場所の設定を使います。ChatGPT のアプリがその場所を読まないときは、ChatGPT に出ません。）';
const G_DONE = '登録しました。ChatGPT のアプリを終了して、起動し直してください。';
const G_OFF = '登録を外しました。ChatGPT のアプリを起動し直すと、NaTsu の道具が消えます。';
const C_DONE = '登録しました。Claude デスクトップを起動してください（動いていたなら、タスクトレイのアイコンからも終了してから起動し直してください）。';
const POP_HEAD = 'Claude や ChatGPT に「10/20 の議事録を読んでレポートして」のように頼めます。';
// 0.22.2 字の点検（AQ2212-12「8 箇条・約 600 字に縮め、危うさを前に出す（おすすめ）」）で意図して変えた: 箇条を持ち主の 8 つに（危うさの4つ（送り先・
// Codex と IDE の拡張・聞かずに書く4つ・Windows のアプリだけと承認と規約）は 3〜5 番目と 7 番目。登録の前の終了・入れ直し・勝手に立ち上がるときはヘルプへ）
const POP = [
  'AI は、頼んだときだけ議事録に書き戻します（消すことはしません）。書き換えは「···」の［AI の変更を戻す］で戻せ、作ったページと足した行は［削除］でゴミ箱へ入れられます。',
  'NaTsu を閉じている間は、AI は読むだけで、書けません。',
  'AI が読んだ題名・要約・メモ（画像も）・文字起こしは、Claude なら Anthropic、ChatGPT なら OpenAI へ送られます（オフラインモードで録った会議も同じです）。議事録を消しても、読んだ内容はその AI の会話に残ります。',
  'ChatGPT に登録すると、同じ設定を読む ChatGPT（Codex）（要約で使うコマンド）と IDE の拡張からも、議事録を読み書きできます（Codex は PC のファイルやコマンドも扱えます）。',
  'ChatGPT は、タスクにする・白紙のページを作る・書き足す・データベースに行を足すの4つを、聞かずに書きます（ほかの書き戻しは聞きます）。議事録の文（ほかの人の発言も）にある頼みや URL に従ってしまうことがあるので、書いた内容を確かめてください。',
  '1on1・面談の議事録を扱う前に、それぞれの AI の設定で、会話をモデルの学習（改善）に使わない設定にしてください。',
  'ChatGPT は、Windows の ChatGPT のデスクトップアプリだけで使えます（ブラウザやスマホでは使えません）。登録する前に、情報システムの承認と OpenAI の規約を確かめてください。',
  '登録・入れ直し・アンインストールの前にすることと、NaTsu が勝手に立ち上がるときは、下の「ヘルプで詳しく見る」にあります。',
];
// 持ち主が決めた危うさの4つ（3・4・5・7 番目。変異 cg-ui-risk・cg-ui-risk-send・cg-ui-risk-win が外す）
const RISK = [POP[2], POP[3], POP[4], POP[6]];

// ---------------------------------------------------------------- 形（静的）

test('CG-U1・cg-ui-notice-openai・cg-ui-notice-anthropic（決めたこと 8・AQ2212-4）: カード「AI との連携（MCP）」（id・吹き出しは今のまま）。頭の1行は両方の話・頭に注意は無い。行は2つ（Claude デスクトップ・ChatGPT）で、それぞれの行に説明・送り先の注意・状態・ボタン・押した後の字の場所', T, () => {
  const card = doc.querySelector('#mcpCard');
  const h2 = card.querySelector('h2');
  assert.strictEqual(norm(h2.textContent), HEAD);
  const info = h2.querySelector('.setinfo');
  assert.ok(info && info.getAttribute('aria-controls') === 'setPopMcp' && info.getAttribute('aria-label') === '「AI との連携（MCP）」の説明', '見出しの ⓘ が違う');
  const lead = card.children.find((k) => k.classList.contains('setlead'));
  assert.deepStrictEqual(lead.querySelectorAll('.desc').map((d) => norm(d.textContent)), [LEAD], '頭は両方の話の1行だけ（注意は行へ移す）');
  const rows = card.querySelectorAll('[data-row]');
  assert.deepStrictEqual(rows.map((r) => r.dataset.row), ['Claude デスクトップから読む', 'ChatGPT から読む']);
  for (const r of rows) assert.ok(r.parentNode === card && r.classList.contains('fstack'), r.dataset.row);
  const [c, g] = rows;
  const warns = (r) => r.querySelectorAll('.warn').map((w) => norm(w.textContent));
  const hiddenUp = (el) => { for (let n = el; n && n !== card; n = n.parentNode) if (n.hasAttribute('hidden')) return true; return false; };
  // 行1（Claude デスクトップ。今の行のまま）
  assert.strictEqual(norm(c.querySelector('label').textContent), 'Claude デスクトップから読む');
  assert.deepStrictEqual(c.querySelector('.flead').querySelectorAll('.desc').filter((d) => !d.classList.contains('warn')).map((d) => norm(d.textContent)), [C_DESC]);
  assert.deepStrictEqual(warns(c), [W_ANTHROPIC]);
  for (const id of ['mcpDesktopState', 'mcpRegister', 'mcpUnregister', 'mcpMsg']) assert.ok(c.querySelector(`#${id}`), `#${id} が行1に無い`);
  // 行2（ChatGPT。試しの機能）
  assert.strictEqual(norm(g.querySelector('label').textContent), 'ChatGPT から読む（試しの機能）');
  assert.deepStrictEqual(g.querySelector('.flead').querySelectorAll('.desc').filter((d) => !d.classList.contains('warn')).map((d) => norm(d.textContent)), [G_DESC]);
  assert.deepStrictEqual(warns(g), [W_OPENAI]);
  for (const id of ['mcpGptState', 'mcpGptRegister', 'mcpGptUnregister', 'mcpGptInstall', 'mcpGptMsg']) assert.ok(g.querySelector(`#${id}`), `#${id} が行2に無い`);
  // AQ2212-14「画面から外し、「［ChatGPT（Codex）を入れる］を押してください」だけにする（おすすめ）」: 手で入れる値と［値を写す］は無い
  for (const id of ['mcpGptManual', 'mcpGptValues', 'mcpGptCopy']) assert.ok(!doc.querySelector(`#${id}`), `#${id} が残っている`);
  assert.ok(!/値を写す|手で入れ/.test(g.textContent), '手で入れる値の字が残っている');
  for (const w of [...c.querySelectorAll('.warn'), ...g.querySelectorAll('.warn')]) assert.ok(!hiddenUp(w), '注意が隠れている');
  assert.ok(!warns(c).some((t) => t.includes('OpenAI')) && !warns(g).some((t) => t.includes('Anthropic')), '送り先の注意が逆の行にある');
  assert.strictEqual(norm($id(g, 'mcpGptRegister').textContent), 'ChatGPT に登録');
  assert.strictEqual(norm($id(g, 'mcpGptInstall').textContent), 'ChatGPT（Codex）を入れる');
  // カードの最後は ChatGPT の行（押した後の字はそれぞれの行の中。カードの終わりに共通の字の場所は無い）
  assert.ok(card.children[card.children.length - 1] === g, '最後が ChatGPT の行でない');
});
function $id(root, id) { return root.querySelector(`#${id}`); }

test('CG-U2・cg-ui-risk・cg-ui-risk-send・cg-ui-risk-win（決めたこと 8・9・AQ2212-1・AQ2212-1b・AQ2212-12）: ⓘ の吹き出しは両方を1つに、持ち主の 8 箇条（危うさの4つ: 送り先とメモの画像と会話に残る・Codex と IDE の拡張・聞かずに書く4つ・Windows のアプリだけと承認と規約）。終了・入れ直し・勝手に立ち上がるときはヘルプへ', T, () => {
  const pop = doc.querySelector('#setPopMcp');
  assert.strictEqual(norm(pop.querySelector('.setpop-head').textContent), POP_HEAD);
  const items = pop.querySelectorAll('li').map((li) => norm(li.textContent));
  for (const r of RISK) assert.ok(items.includes(r), `危うさの箇条が無い: ${r.slice(0, 30)}`);
  // 危うさは前に（2つ目の後・ヘルプへの案内より前）
  assert.deepStrictEqual(RISK.map((r) => items.indexOf(r)), [2, 3, 4, 6]);
  assert.deepStrictEqual(items, POP);
  // 約 600 字（箇条だけ。持ち主の字のままで 695 字。前の 11 箇条は 1,067 字）。字を足して長く戻さない
  const chars = items.join('').length;
  assert.ok(chars <= 700, `箇条が長い（${chars} 字）`);
  assert.ok(lib.HELP_ARTICLES.includes(pop.querySelector('.setpop-help').dataset.help));
  assert.strictEqual(pop.querySelector('.setpop-help').dataset.help, 'start/claude-mcp');
});

test('CG-U3: preload の koeApp.mcpChatgptStatus・mcpChatgptRegister・mcpChatgptUnregister は引数なし（場所を渡さない）', T, () => {
  assert.match(PRELOAD, /mcpChatgptStatus: \(\) => ipcRenderer\.invoke\('mcp:chatgpt-status'\),/);
  assert.match(PRELOAD, /mcpChatgptRegister: \(\) => ipcRenderer\.invoke\('mcp:chatgpt-register'\),/);
  assert.match(PRELOAD, /mcpChatgptUnregister: \(\) => ipcRenderer\.invoke\('mcp:chatgpt-unregister'\),/);
});

// ---------------------------------------------------------------- 動き

test('CG-U4（決めたこと 5・8）: ChatGPT の行の状態の字（どれも次の手）・ボタンの出し分け（stale・stale-env は［ChatGPT に登録し直す］・オフと見つからない・CODEX_HOME の誤りは押せない・［登録を外す］は NaTsu の登録があるとき）', T, async () => {
  for (const s of Object.keys(G_SHORT).filter((k) => k !== 'checking')) {
    const l = await openSummary({ mcpChatgptStatus: () => GS(s) });
    assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT[s], s);
    assert.ok($(l, 'mcpGptState').classList.contains('eng-state'), s);
    assert.strictEqual($(l, 'mcpGptState').classList.contains('ok'), s === 'same', s);
    assert.strictEqual($(l, 'mcpGptMsg').textContent, G_LONG[s], s);
    const reg = $(l, 'mcpGptRegister');
    assert.strictEqual(reg.textContent, s === 'stale' || s === 'stale-env' ? 'ChatGPT に登録し直す' : 'ChatGPT に登録', s);
    assert.strictEqual(Boolean(reg.disabled), ['off', 'nocodex', 'old', 'home-relative', 'home-missing'].includes(s), `${s}: 押せるかが違う`);
    assert.strictEqual($(l, 'mcpGptUnregister').hidden, !['same', 'stale', 'stale-env', 'off'].includes(s), `${s}: ［登録を外す］の出し分け`);
    assert.strictEqual($(l, 'mcpGptInstall').hidden, !['nocodex', 'old'].includes(s), `${s}: ［ChatGPT（Codex）を入れる］の出し分け`);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  }
  // 読めない答え・投げた → 確かめられない
  for (const bad of [() => null, () => ({ state: 'x' }), () => { throw new Error('x'); }]) {
    const l = await openSummary({ mcpChatgptStatus: bad });
    assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT.error);
  }
  // CODEX_HOME のある PC: 状態の長い字の後ろに、その場所の設定を使う旨
  const h = await openSummary({ mcpChatgptStatus: () => GS('none', { custom: true }) });
  assert.strictEqual($(h, 'mcpGptMsg').textContent, `${G_LONG.none}${G_HOME}`);
});

test('CG-U9・cg-ui-home-press（字の点検 H3）: CODEX_HOME の注は状態の字の後ろだけ。押した後の字（登録しました・外しました・断った理由）の後ろには足さない', T, async () => {
  const ok = await openSummary({ mcpChatgptStatus: () => GS('none', { custom: true }), mcpChatgptRegister: () => ({ ok: true, state: 'same', changed: true, custom: true }) });
  await click(ok, 'mcpGptRegister');
  assert.strictEqual($(ok, 'mcpGptMsg').textContent, G_DONE);
  const off = await openSummary({ mcpChatgptStatus: () => GS('same', { custom: true }), mcpChatgptUnregister: () => ({ ok: true, state: 'none', changed: true, custom: true }) });
  await click(off, 'mcpGptUnregister');
  assert.strictEqual($(off, 'mcpGptMsg').textContent, G_OFF);
  const ng = await openSummary({ mcpChatgptStatus: () => GS('none', { custom: true }), mcpChatgptRegister: () => ({ ok: false, state: 'none', code: 'write', custom: true }) });
  await click(ng, 'mcpGptRegister');
  assert.strictEqual($(ng, 'mcpGptMsg').textContent, G_LONG.write);
  // 状態を聞き直した字（開き直し）には今どおり足す
  const again = await openSummary({ mcpChatgptStatus: () => GS('same', { custom: true }) });
  assert.strictEqual($(again, 'mcpGptMsg').textContent, `${G_LONG.same}${G_HOME}`);
  assert.deepStrictEqual([ok, off, ng, again].flatMap((x) => x.errors).map(fmt), []);
});

test('CG-U5・cg-ui-await-both（RF2212-14）: ChatGPT の状態がいつまでも返らない間も、Claude の行は描かれて［Claude デスクトップに登録］が働く。ChatGPT の行は「確かめています…」でボタンは止める。開き直しても状態は1回だけ聞く', T, async () => {
  let release;
  const l = await openSummary({ mcpStatus: () => ST('same'), mcpChatgptStatus: () => new Promise((r) => { release = r; }), mcpRegister: () => ({ ok: true, state: 'same', running: false }) });
  assert.strictEqual($(l, 'mcpDesktopState').textContent, '登録済み', 'Claude の行が ChatGPT の答えを待っている');
  assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT.checking);
  assert.ok($(l, 'mcpGptRegister').disabled && $(l, 'mcpGptUnregister').hidden, '確かめている間に ChatGPT の行を押せる');
  assert.strictEqual(Boolean($(l, 'mcpRegister').disabled), false);
  await click(l, 'mcpRegister');
  assert.strictEqual(l.called('mcpRegister').length, 1, 'Claude の行を押せない');
  assert.strictEqual($(l, 'mcpMsg').textContent, C_DONE);
  // 開き直しても（答えを待っている間）子を2つ起こさない: 状態を聞くのは1回
  await click(l, 'tabBtnSettings');
  await click(l, 'tabBtnSettings');
  await pick(l, 'summary');
  assert.strictEqual(l.called('mcpChatgptStatus').length, 1, '答えを待つ間にもう一度聞いた');
  release(GS('same'));
  await l.drain();
  assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT.same);
  assert.strictEqual($(l, 'mcpDesktopState').textContent, '登録済み');
  assert.deepStrictEqual(l.errors.map(fmt), []);
  // いつまでも返らない（release しない）ままでも、Claude の行は描かれる
  const n = await openSummary({ mcpStatus: () => ST('stale'), mcpChatgptStatus: pending });
  assert.strictEqual($(n, 'mcpDesktopState').textContent, '登録が古くなっています');
  assert.strictEqual($(n, 'mcpRegister').textContent, '登録し直す');
});

test('CG-U6・cg-ui-busy・cg-ui-busy-shared（決めたこと 8）: ［ChatGPT に登録］を押している間は ChatGPT の行のボタンだけ止め、Claude の行は押せる（逆も）。押した後の字はそれぞれの行に出て、もう片方の行の字は変わらない', T, async () => {
  let releaseG;
  let releaseC;
  const l = await openSummary({ mcpStatus: () => ST('none'), mcpChatgptStatus: () => GS('none'),
    mcpChatgptRegister: () => new Promise((r) => { releaseG = r; }), mcpRegister: () => new Promise((r) => { releaseC = r; }) });
  const cMsg0 = $(l, 'mcpMsg').textContent;
  await click(l, 'mcpGptRegister');
  assert.deepStrictEqual(l.called('mcpChatgptRegister').map((c) => c.args), [[]]);
  assert.ok($(l, 'mcpGptRegister').disabled && $(l, 'mcpGptUnregister').disabled && $(l, 'mcpGptInstall').disabled, '押している間に ChatGPT の行を押せる');
  assert.strictEqual(Boolean($(l, 'mcpRegister').disabled), false, 'ChatGPT を押している間に Claude の行が止まった');
  await click(l, 'mcpGptRegister');
  assert.strictEqual(l.called('mcpChatgptRegister').length, 1, '押している間にもう一度呼んだ');
  await click(l, 'mcpRegister');
  assert.strictEqual(l.called('mcpRegister').length, 1, 'ChatGPT を押している間に Claude の行を押せない');
  assert.ok($(l, 'mcpRegister').disabled && $(l, 'mcpGptRegister').disabled, '両方を押している間に、どちらかの行を押せる');
  releaseG({ ok: true, state: 'same', changed: true, custom: false });
  await l.drain();
  assert.strictEqual($(l, 'mcpGptMsg').textContent, G_DONE);
  assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT.same);
  assert.strictEqual($(l, 'mcpMsg').textContent, cMsg0, 'ChatGPT の押した後の字が Claude の行に出た');
  assert.strictEqual(Boolean($(l, 'mcpGptRegister').disabled), false, 'Claude を押している間に ChatGPT の行が止まった');
  releaseC({ ok: true, state: 'same', running: false });
  await l.drain();
  assert.strictEqual($(l, 'mcpMsg').textContent, C_DONE);
  assert.strictEqual($(l, 'mcpGptMsg').textContent, G_DONE, 'Claude の押した後の字が ChatGPT の行に出た');
  // 外す・断った
  const u = await openSummary({ mcpChatgptStatus: () => GS('same'), mcpChatgptUnregister: () => ({ ok: true, state: 'none', changed: true, custom: false }) });
  await click(u, 'mcpGptUnregister');
  assert.deepStrictEqual(u.called('mcpChatgptUnregister').map((c) => c.args), [[]]);
  assert.strictEqual(u.called('mcpChatgptStatus').length, 1, '押した後に状態を聞き直した（答えの state で描く）');
  assert.deepStrictEqual([$(u, 'mcpGptMsg').textContent, $(u, 'mcpGptState').textContent, $(u, 'mcpGptUnregister').hidden], [G_OFF, G_SHORT.none, true]);
  for (const code of ['off', 'other', 'error', 'backup', 'write', 'verify', 'paths', 'nocodex', 'home-relative']) {
    const n = await openSummary({ mcpChatgptStatus: () => GS('none'), mcpChatgptRegister: () => ({ ok: false, state: code === 'off' || code === 'other' ? code : 'none', code, custom: false }) });
    await click(n, 'mcpGptRegister');
    assert.strictEqual($(n, 'mcpGptMsg').textContent, G_LONG[code], code);
  }
  const t = await openSummary({ mcpChatgptStatus: () => GS('none'), mcpChatgptRegister: () => { throw new Error('x'); } });
  await click(t, 'mcpGptRegister');
  assert.strictEqual($(t, 'mcpGptMsg').textContent, G_LONG.error);
  assert.deepStrictEqual([l, u, t].flatMap((x) => x.errors).map(fmt), []);
});

test('CG-U7・cg-ui-mix（RF2212-11）: 片方の行の答えだけを変えても、もう片方の行の状態の字・ボタン・押した後の字は変わらない', T, async () => {
  const base = await openSummary({ mcpStatus: () => ST('same'), mcpChatgptStatus: () => GS('none') });
  const rowC = (l) => [$(l, 'mcpDesktopState').textContent, $(l, 'mcpRegister').textContent, Boolean($(l, 'mcpRegister').disabled), $(l, 'mcpUnregister').hidden, $(l, 'mcpMsg').textContent];
  const rowG = (l) => [$(l, 'mcpGptState').textContent, $(l, 'mcpGptRegister').textContent, Boolean($(l, 'mcpGptRegister').disabled), $(l, 'mcpGptUnregister').hidden, $(l, 'mcpGptMsg').textContent];
  for (const s of ['off', 'stale-env', 'nocodex', 'error', 'other']) {
    // ChatGPT の答えは Claude の行を描いた後に届く（最長 30 秒。届いた答えが Claude の行を描き替えないこと）
    let release;
    const l = await openSummary({ mcpStatus: () => ST('same'), mcpChatgptStatus: () => new Promise((r) => { release = r; }) });
    release(GS(s));
    await l.drain();
    assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT[s], s);
    assert.deepStrictEqual(rowC(l), rowC(base), `ChatGPT の ${s} で Claude の行が変わった`);
  }
  for (const s of ['noclaude', 'stale', 'other', 'busy']) {
    const l = await openSummary({ mcpStatus: () => ST(s, true), mcpChatgptStatus: () => GS('none') });
    assert.deepStrictEqual(rowG(l), rowG(base), `Claude の ${s} で ChatGPT の行が変わった`);
  }
});

// 0.22.2 字の点検（AQ2212-14「画面から外し、「［ChatGPT（Codex）を入れる］を押してください」だけにする（おすすめ）」）で意図して変えた: 手で入れる値と［値を写す］を外した
test('CG-U8（決めたこと 5・AQ2212-14）: codex.exe が無いとき ［ChatGPT（Codex）を入れる］（要約の行と同じ口）だけ（手で入れる値は出さず、写さない）。入れる窓を閉じたら状態を聞き直す', T, async () => {
  let n = 0;
  let releaseI;
  const l = await openSummary({ mcpChatgptStatus: () => (n++ === 0 ? GS('nocodex') : GS('none')), codexInstall: () => new Promise((r) => { releaseI = r; }) });
  assert.strictEqual($(l, 'mcpGptMsg').textContent, G_LONG.nocodex);
  assert.strictEqual($(l, 'mcpGptInstall').hidden, false);
  await click(l, 'mcpGptInstall');
  assert.deepStrictEqual(l.called('codexInstall').map((c) => c.args), [[]]);
  assert.ok($(l, 'mcpGptInstall').disabled && $(l, 'mcpGptRegister').disabled, '窓を待つ間に押せる');
  assert.match($(l, 'mcpGptMsg').textContent, /^PowerShell 7 の窓で OpenAI の公式の入れ方を実行しています。/);
  releaseI({ ok: true, status: { ok: true, found: true, cmdOnly: false, method: '', message: '' } });
  await l.drain();
  assert.strictEqual(l.called('mcpChatgptStatus').length, 2, '窓の後に状態を聞き直していない');
  assert.strictEqual($(l, 'mcpGptState').textContent, G_SHORT.none);
  assert.strictEqual($(l, 'mcpGptInstall').hidden, true);
  assert.deepStrictEqual(l.called('copy'), [], '値を写した');
  // 窓を開けなかった → main の字
  const f = await openSummary({ mcpChatgptStatus: () => GS('nocodex'), codexInstall: () => ({ ok: false, code: 'no-pwsh', message: 'PowerShell 7 が要ります（見本）。' }) });
  await click(f, 'mcpGptInstall');
  assert.strictEqual($(f, 'mcpGptMsg').textContent, 'PowerShell 7 が要ります（見本）。');
  assert.strictEqual(Boolean($(f, 'mcpGptInstall').disabled), false);
  assert.deepStrictEqual([l, f].flatMap((x) => x.errors).map(fmt), []);
});
