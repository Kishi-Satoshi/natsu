/*
 * stage228.settings-info.test.js — 設定の「要約」の説明を ⓘ に入れ、「Claude Code の場所」「ChatGPT（Codex）の場所」をふだんは出さない
 * （計画 docs/plans/2026-12-26-settings-info.md。持ち主の頼みと答え（2026-12-26）:「余計な分は!の中に入れられますか？」「これはいらないのでは？」「*印も!の中に入れて」）。
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。main の答えは偽物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load, RETURNS } = require('./helpers/simrun.js');
const { parseHTML } = require('./helpers/simdom');
const K = require('../src/claude-cli');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 8000 };
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const doc = parseHTML(fs.readFileSync(APP, 'utf8')).root;
const $ = (l, id) => l.document.getElementById(id);
const fire = async (l, id, type) => { $(l, id).dispatchEvent({ type, target: $(l, id) }); await l.drain(); };
const CL_OK = { ok: true, found: true, cmdOnly: false, method: 'claude.ai', message: '' };
const CX_OK = { ok: true, found: true, cmdOnly: false, method: 'chatgpt', message: '' };
const MISS = { ok: true, found: false, cmdOnly: false, method: '', message: '見つかりません', needPath: true };
const ST = (state, running) => ({ desktop: { state, files: 1, running: Boolean(running) } });
// 設定の［要約］を開いた画面
async function boot({ settings = {}, ...returns } = {}) {
  const l = await load(APP, { returns: { getSettings: () => ({ ...RETURNS.getSettings(), claudeExe: '', codexExe: '', summaryAi: 'claude', ...settings }),
    saveSettings: () => ({ ok: true }), claudeStatus: () => CL_OK, codexStatus: () => CX_OK, ...returns } });
  await l.drain();
  await fire(l, 'tabBtnSettings', 'click');
  const nav = $(l, 'setNav');
  nav.dispatchEvent({ type: 'click', target: nav.querySelector('[data-sec="summary"]') });
  await l.drain();
  return l;
}
// 欄に字を入れて離れる（change で保存し、blur）
async function put(l, id, v) { $(l, id).value = v; await fire(l, 'tabSettings', 'change'); await fire(l, id, 'blur'); }
const shown = (l, id) => $(l, id).hidden === false;

test('SI-A: 「要約」の行とカードの頭に、見える説明が無い（困ったときだけ出る場所の2つの欄と、main の答えで書く字のほか）。送り先の「※」も見えない', T, () => {
  for (const c of doc.querySelector('#tabSettings').querySelector('.scroll').children.filter((k) => k.dataset && k.dataset.sec === 'summary')) {
    const left = c.querySelectorAll('.desc, .d, .lhint').filter((d) => !d.closest('.setpop') && !d.classList.contains('save-msg') && !['claudeExeRow', 'codexExeRow'].includes((d.closest('[data-row]') || {}).id));
    assert.deepStrictEqual(left.map((d) => norm(d.textContent)), []);
    assert.strictEqual(c.querySelectorAll('.setlead').length, 0, '空の頭が残っている');
  }
});

test('SI-A: 消した説明は、その行か見出しの ⓘ の中にある。送り先の「※」は、行の ⓘ のいちばん上（太字）', T, () => {
  const POPS = {
    setPopSummaryAi: ['summaryAi', 'summary/how-summaries', ['選んだ方だけを使います。', 'うまくいかなくても、もう一方には回しません。']],
    setPopMcpClaude: ['mcpExtOpen', 'start/claude-mcp', ['※ 読んだ議事録は Claude（Anthropic）へ送られます。', // 計画 docs/plans/2026-12-29-claude-ext.md で意図して変えた
      '［Claude デスクトップに登録］を押すと、Claude デスクトップに NaTsu の拡張機能（MCP）の画面が出ます。そこで［インストール］を押してください。',
      'その画面に「コンピュータ上のすべてのデータへのアクセス権」という赤い注意が出ます。NaTsu の拡張機能がするのは、この PC の NaTsu を通して議事録を読み書きすることだけです。',
      '外すときは、Claude デスクトップの拡張機能の設定の画面で、NaTsu をアンインストールしてください。',
      '会社の決まりなどで拡張機能を入れられないときは、［前の形で登録する］を使えます（ロゴは出ません）。前の形で登録するときと外すときは、Claude デスクトップをタスクトレイのアイコンからも終了してから押してください。']],
    setPopMcpGpt: ['mcpGptRegister', 'start/claude-mcp', ['※ 読んだ議事録は ChatGPT（OpenAI）へ送られます。', 'Windows の ChatGPT のデスクトップアプリの設定に NaTsu の MCP を足します。',
      '登録済みなのに ChatGPT に NaTsu が出ないときは、ChatGPT のアプリを終了して起動し直してください。']],
  };
  for (const [id, [forId, help, lines]] of Object.entries(POPS)) {
    const p = doc.querySelector(`#${id}`);
    assert.ok(p, `#${id} が無い`);
    assert.deepStrictEqual([p.querySelector('.setpop-head'), ...p.querySelectorAll('li')].map((x) => norm(x.textContent)), lines);
    assert.strictEqual(p.querySelector('.setpop-help').dataset.help, help);
    const row = p.closest('[data-row]');
    const name = row.querySelector('.fname');
    assert.strictEqual(name.querySelector('label').getAttribute('for'), forId);
    assert.strictEqual(name.querySelector('.setinfo').getAttribute('aria-controls'), id);
    assert.strictEqual(name.querySelector('.setinfo').getAttribute('aria-label'), `「${norm(name.querySelector('label').textContent)}」の説明`);
  }
  const head = (id) => norm(doc.querySelector(`#${id}`).querySelector('.setpop-head').textContent);
  assert.strictEqual(head('claudeHelp'), '要約は、各自の Claude のアカウントで作ります。');
  assert.ok(head('codexHelp').startsWith('要約は、各自の ChatGPT のアカウントで作ります（試しの機能'));
  assert.ok(head('setPopMcp').startsWith('Claude や ChatGPT のアプリから議事録を読み、頼んだときは書き戻せるようにします。'));
  assert.ok(head('setPopQuality').startsWith('要約の最後に、会議の進め方の目安を 25 点で付けます。'));
  // 場所の欄は隠れていると検索で当たらないので、ⓘ に書いておく
  for (const [id, n] of [['claudeHelp', 'Claude'], ['codexHelp', 'ChatGPT']]) assert.ok(norm(doc.querySelector(`#${id}`).textContent).includes(`要約に使う ${n} が見つからないときなどは、下に「${n} の場所」の欄が出ます（ふだんは自動で探します）。`), id);
});

test('SI-B: Claude デスクトップの「動いています」は、前の形を直すとき（古い・消えた）だけ出す。動いたまま［登録を外す］を押すと、断った文が出る', T, async () => {
  const a = await boot({ mcpStatus: () => ST('same', true), mcpUnregister: () => ({ ok: false, state: 'same', code: 'running', running: true }) });
  // 計画 docs/plans/2026-12-29-claude-ext.md で意図して変えた: 前の形の登録には、新しい形の案内を出す
  assert.strictEqual($(a, 'mcpDesktopState').textContent, '前の形で登録済み（ロゴは出ません）');
  assert.ok(!/動いて/.test($(a, 'mcpMsg').textContent));
  await fire(a, 'mcpUnregister', 'click');
  assert.match($(a, 'mcpMsg').textContent, /^Claude デスクトップが動いているため、登録を変えませんでした。/);
  const b = await boot({ mcpStatus: () => ST('none', true) });
  assert.strictEqual($(b, 'mcpMsg').textContent, '');   // 拡張機能は動いたまま入れられる
  const c = await boot({ mcpStatus: () => ST('stale', true) });
  assert.match($(c, 'mcpMsg').textContent, /^Claude デスクトップが動いています。.*［登録し直す］を押してください。$/);
  const d = await boot({ mcpStatus: () => ST('same', true), mcpRegister: () => ({ ok: true, state: 'same', running: true }) });
  await fire(d, 'mcpRegister', 'click');
  assert.match($(d, 'mcpMsg').textContent, /登録しました。/, '押した後の字まで消した');
});

test('SI-B: ChatGPT の行は、登録済みの間は字を出さない。CODEX_HOME のある PC では、その場所の設定を使う旨だけを出す', T, async () => {
  const a = await boot({ mcpChatgptStatus: () => ({ state: 'same', custom: false }) });
  assert.strictEqual($(a, 'mcpGptState').textContent, '登録済み');
  assert.strictEqual($(a, 'mcpGptMsg').textContent, '');
  const b = await boot({ mcpChatgptStatus: () => ({ state: 'same', custom: true }) });
  assert.match($(b, 'mcpGptMsg').textContent, /^（この PC は CODEX_HOME の場所の設定を使います。/);
});

test('SI-C: 場所の話の符号（見つからない・cmd だけ・古い・確かめられない）だけが needsPath。ログイン・上限・混雑・API キー・アカウントは違う', T, () => {
  for (const c of ['not-found', 'cmd-only', 'old-version', 'unknown', 'failed', 'bad-reply']) assert.strictEqual(K.needsPath(c), true, c);
  for (const c of ['ok', 'not-logged-in', 'auth-expired', 'api-billing', 'limit', 'overloaded', 'account', 'timeout', 'too-long', '', undefined]) assert.strictEqual(K.needsPath(c), false, String(c));
});

for (const [ai, row, box, status, other] of [['claude', 'claudeExeRow', 'claudeExe', 'claudeStatus', 'codexExeRow'], ['codex', 'codexExeRow', 'codexExe', 'codexStatus', 'claudeExeRow']]) {
  const OK = ai === 'codex' ? CX_OK : CL_OK;
  const go = (o = {}, s = {}) => boot({ settings: { summaryAi: ai, ...s }, ...o });
  test(`SI-C（${ai}）: 場所の欄は、使えていれば出ない。needPath なら出る。ログインしていないだけなら出ない。初めの答えの前と読めない答えでは出ない。選んでいない方は出ない`, T, async () => {
    const ok = await go();
    assert.ok(!shown(ok, row), '使えているのに出ている');
    const miss = await go({ [status]: () => MISS });
    assert.ok(shown(miss, row), '見つからないのに出ない');
    assert.ok(!shown(miss, other), '選んでいない方が出ている');
    const both = await go({}, { claudeExe: 'D:\\c.exe', codexExe: 'D:\\x.exe' });
    assert.deepStrictEqual([shown(both, row), shown(both, other)], [true, false], '選んでいない方が、場所が入っているだけで出ている');
    const login = await go({ [status]: () => ({ ...OK, method: '', message: 'ログインしていないか、ログインが切れています。' }) });
    assert.ok(!shown(login, row), 'ログインしていないだけなのに出ている');
    for (const bad of [() => new Promise(() => {}), () => null, () => { throw new Error('x'); }]) assert.ok(!shown(await go({ [status]: bad }), row), '答えが無いのに出ている');
  });

  test(`SI-C（${ai}）: 場所が入っていれば、使えていても出る。空にして離れると隠れる。打っている間（カーソルがある間）は隠れない`, T, async () => {
    const l = await go({}, { [box]: 'D:\\t\\x.exe' });
    assert.ok(shown(l, row), '入れてある場所を直せない');
    $(l, box).focus();
    $(l, box).value = '';
    await fire(l, box, 'input');
    l.fire(ai === 'codex' ? 'onCodexWindowClosed' : 'onClaudeWindowClosed');
    await l.drain();   // 途中で確かめの答えが来る
    assert.ok(shown(l, row), '打っている途中で隠れた');
    $(l, box).blur();
    await put(l, box, '');
    assert.ok(!shown(l, row), '空にしても残っている');
    assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  });

  test(`SI-C（${ai}）: 確かめ直しの間と、答えが読めなかったときは、前のまま（出たり消えたりしない）。保存が失敗して字が残った欄は出たまま`, T, async () => {
    let next = () => MISS;
    const l = await go({ [status]: () => next(), saveSettings: () => ({ ok: false, error: 'x' }) });
    assert.ok(shown(l, row));
    next = () => new Promise(() => {});
    await fire(l, 'tabBtnSettings', 'click');
    await fire(l, 'tabBtnSettings', 'click');
    assert.ok(shown(l, row), '確かめ直しの間に消えた');
    const m = await go({ saveSettings: () => ({ ok: false, error: 'x' }) }, { [box]: 'D:\\old.exe' });
    await put(m, box, 'D:\\new.exe');
    assert.ok(shown(m, row), '保存が失敗したら消えた');
  });
}

test('SI-C: AI を切り替えると、選んだ方を確かめ直す（ChatGPT のまま起動した PC で Claude Code に戻しても、見つからなければ場所の欄が出る）', T, async () => {
  const l = await boot({ settings: { summaryAi: 'codex' }, claudeStatus: () => MISS });
  const before = l.called('claudeStatus').length;
  assert.ok(!shown(l, 'claudeExeRow'));
  $(l, 'summaryAi').value = 'claude';
  await fire(l, 'summaryAi', 'change');
  await fire(l, 'tabSettings', 'change');
  assert.strictEqual(l.called('claudeStatus').length, before + 1, 'Claude を確かめ直していない');
  assert.ok(shown(l, 'claudeExeRow'), '見つからないのに場所の欄が出ない');
  assert.strictEqual($(l, 'claudeInstall').hidden, false);
});

test('SI-C: 検索で「場所」と打つと、欄が隠れている間は要約の行の ⓘ に印。検索の間に欄が出ても、当たらない行は出ない', T, async () => {
  const search = async (l, q) => { $(l, 'setSearch').value = q; await fire(l, 'setSearch', 'input'); };
  let next = () => CL_OK;
  const l = await boot({ claudeStatus: () => next() });
  await search(l, 'Claude の場所');
  assert.ok($(l, 'tabSettings').querySelector('.setinfo[aria-controls="claudeHelp"]').classList.contains('hit'));
  await search(l, '要約に使う AI');
  next = () => MISS;
  l.fire('onClaudeWindowClosed');
  await l.drain();
  const r = $(l, 'claudeExeRow');
  assert.ok(r.hidden || r.classList.contains('set-miss'), '検索に当たらない欄が出た');
  assert.strictEqual($(l, 'setTitle').textContent, '検索の結果');
  // 逆に、当たる言葉で探している間に欄が出たら、その場で当たりに入る（出る前に「当たらない」とした印を残さない）
  next = () => CL_OK;
  l.fire('onClaudeWindowClosed');
  await l.drain();
  await search(l, 'Claude の場所');
  assert.ok(r.hidden, '使えるようになったのに欄が残っている');
  next = () => MISS;
  l.fire('onClaudeWindowClosed');
  await l.drain();
  assert.ok(!r.hidden && !r.classList.contains('set-miss'), '当たる欄が検索に出ない');
});
