/*
 * stage233.app.test.js — 設定の「AI との連携（MCP）」の Claude の行（計画 docs/plans/2026-12-29-claude-ext.md のタスク 5・決めたこと 1・6〜8）
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を走らせる。main の答えは偽物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const html = fs.readFileSync(APP, 'utf8');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 5000 };
const $ = (l, id) => l.document.getElementById(id);
const click = async (l, id) => { $(l, id).dispatchEvent({ type: 'click' }); await l.drain(); };
const EXT = (o = {}) => ({ v: '1.0.0', at: '2026-12-29T03:00:00.000Z', old: false, opened: false, auto: true, ...o });
const ST = (state, ext = null, running = false) => ({ desktop: { state, files: state === 'noclaude' ? 0 : 1, hasEntry: state === 'same' || state === 'stale', running }, ext });
const open = async (o) => {
  const l = await load(APP, { preloadSrc: PRELOAD, html, returns: { pagesSearch: () => [], uiState: () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' } }), ...o } });
  await l.drain();
  await click(l, 'tabBtnSettings');
  const nav = $(l, 'setNav');
  nav.dispatchEvent({ type: 'click', target: nav.querySelector('[data-sec="summary"]') });
  await l.drain();
  return l;
};
// 行の見え方: 状態の字・見えているボタンの字・下の字
const row = (l) => [$(l, 'mcpDesktopState').textContent, ['mcpExtOpen', 'mcpExtReveal', 'mcpRegister', 'mcpUnregister'].filter((id) => !$(l, id).hidden).map((id) => $(l, id).textContent), $(l, 'mcpMsg').textContent];
const NEW = 'Claude デスクトップに登録';
const OLD = '前の形で登録する';
const WAIT = 'Claude で［インストール］を押すのを待っています';
const WAITING = 'Claude デスクトップの画面で［インストール］を押してください。画面が出ないときは、［ファイルの場所を開く］で出るファイルを、Claude デスクトップの拡張機能の設定の画面に落としてください。Claude から議事録を読めても、ここの表示が変わらないことがあります。';
const MOVE = 'Claude の画面に NaTsu のロゴが出る、新しい形があります。今のままでも使えます。';
const AUTO = '前の形の登録（ロゴの出ない「natsu」）が残っています。Claude デスクトップをタスクトレイのアイコンからも終了して、1分ほど待つと、NaTsu が外します。';
const HAND = '前の形の登録（ロゴの出ない「natsu」）が残っています。要らなければ、Claude デスクトップを終了してから［前の形の登録を外す］を押してください。';

test('XU-1: 行の状態ごとの字とボタン', T, async () => {
  const cases = [
    [ST('none'), ['登録していません', [NEW, OLD], '']],
    [ST('same'), ['前の形で登録済み（ロゴは出ません）', ['新しい形で登録する', '登録を外す'], MOVE]],
    [ST('none', EXT({ v: '', at: '', opened: true })), [WAIT, [NEW, 'ファイルの場所を開く', OLD], WAITING]],
    [ST('same', EXT({ v: '', at: '', opened: true })), [WAIT, ['新しい形で登録する', 'ファイルの場所を開く', '登録を外す'], WAITING]],
    [ST('none', EXT()), ['登録済み（最後につながった日 2026/12/29）', ['登録し直す', OLD], '']],
    [ST('same', EXT()), ['登録済み（最後につながった日 2026/12/29）', ['登録し直す', '前の形の登録を外す'], AUTO]],
    [ST('stale', EXT()), ['登録済み（最後につながった日 2026/12/29）', ['登録し直す', '前の形の登録を外す'], AUTO]],
    [ST('gone', EXT()), ['登録済み（最後につながった日 2026/12/29）', ['登録し直す', OLD], '']],
    [ST('same', EXT({ auto: false })), ['登録済み（最後につながった日 2026/12/29）', ['登録し直す', '前の形の登録を外す'], HAND]],
    [ST('none', EXT({ old: true })), ['新しい拡張機能があります', ['登録し直す', OLD], '［登録し直す］を押して、Claude デスクトップの画面で入れ直してください。']],
    [ST('noclaude'), ['Claude デスクトップが見つかりません', [NEW], 'Claude デスクトップが見つかりません。Claude デスクトップを入れて一度起動してから、もう一度押してください。']],
  ];
  for (const [st, want] of cases) {
    const l = await open({ mcpStatus: () => st });
    assert.deepStrictEqual(row(l), want, JSON.stringify(st));
    assert.strictEqual(Boolean($(l, 'mcpExtOpen').disabled), st.desktop.state === 'noclaude');
  }
});

test('XU-1: 前の形が古い・消えたときの［登録し直す］は、今までどおり前の形を直す（起動のときの知らせの字と合う）', T, async () => {
  for (const s of ['stale', 'gone']) {
    const l = await open({ mcpStatus: () => ST(s), mcpRegister: () => ({ ok: true, state: 'same', running: false }) });
    assert.deepStrictEqual(row(l)[1].slice(0, 2), [NEW, '登録し直す'], s);
    await click(l, 'mcpRegister');
    assert.strictEqual(l.called('mcpRegister').length, 1);
  }
});

test('XU-2: ［登録］を押すと main の mcpExtOpen を引数なしで1回呼ぶ。Claude が動いていても、終了を頼まない', T, async () => {
  let st = ST('none', null, true);
  const l = await open({ mcpStatus: () => st, mcpExtOpen: () => { st = ST('none', EXT({ v: '', at: '', opened: true }), true); return { ok: true }; } });
  assert.strictEqual($(l, 'mcpMsg').textContent, '');
  await click(l, 'mcpExtOpen');
  assert.deepStrictEqual(l.called('mcpExtOpen').map((c) => c.args), [[]]);
  assert.strictEqual(l.called('mcpRegister').length, 0);
  assert.deepStrictEqual(row(l), [WAIT, [NEW, 'ファイルの場所を開く', OLD], WAITING]);
  await click(l, 'mcpExtReveal');
  assert.deepStrictEqual(l.called('mcpExtReveal').map((c) => c.args), [[]]);
});

test('XU-2: 開けなかったときは、ファイルの場所を開くボタンと次の手を出す。写せなかったときはその字', T, async () => {
  const l = await open({ mcpStatus: () => ST('none'), mcpExtOpen: () => ({ ok: false, code: 'open' }) });
  await click(l, 'mcpExtOpen');
  assert.deepStrictEqual(row(l).slice(1), [[NEW, 'ファイルの場所を開く', OLD], 'Claude デスクトップで開けませんでした。［ファイルの場所を開く］で出るファイルを、Claude デスクトップの拡張機能の設定の画面に落としてください。']);
  const c = await open({ mcpStatus: () => ST('none'), mcpExtOpen: () => ({ ok: false, code: 'copy' }) });
  await click(c, 'mcpExtOpen');
  assert.deepStrictEqual(row(c).slice(1), [[NEW, OLD], '拡張機能のファイルを用意できませんでした。少し待ってから、もう一度押してください。']);
  assert.strictEqual(Boolean($(c, 'mcpExtOpen').disabled), false);
});

test('XU-2: 待っている間に NaTsu の窓へ戻ると、状態を聞き直す。待っていなければ聞き直さない（押した後の字を消さない）', T, async () => {
  let st = ST('none', EXT({ v: '', at: '', opened: true }));
  const l = await open({ mcpStatus: () => st });
  st = ST('none', EXT());
  l.focusWindow(); await l.drain();
  assert.strictEqual($(l, 'mcpDesktopState').textContent, '登録済み（最後につながった日 2026/12/29）');
  const n = l.called('mcpStatus').length;
  l.focusWindow(); await l.drain();
  assert.strictEqual(l.called('mcpStatus').length, n);
});

// 計画 docs/plans/2026-12-30-0.22.13.md の 1
const AGAIN = 'Claude デスクトップで開きました。入れ直すときは、出た画面で［インストール］を押してください。入れ直さないなら、その画面は閉じてかまいません。';
test('XU-2: もうつながっている人が［登録し直す］を押しても「登録済み」のまま。1文とファイルの場所のボタンを出し、設定を開き直すと消える', T, async () => {
  const l = await open({ mcpStatus: () => ST('same', EXT()), mcpExtOpen: () => ({ ok: true, again: true }) });
  await click(l, 'mcpExtOpen');
  const DONE = '登録済み（最後につながった日 2026/12/29）';
  assert.deepStrictEqual(row(l), [DONE, ['登録し直す', 'ファイルの場所を開く', '前の形の登録を外す'], AGAIN]);
  l.focusWindow(); await l.drain();
  assert.strictEqual($(l, 'mcpMsg').textContent, AGAIN);
  await click(l, 'setClose');
  await click(l, 'tabBtnSettings');
  for (const sec of ['summary']) { $(l, 'setNav').dispatchEvent({ type: 'click', target: $(l, 'setNav').querySelector(`[data-sec="${sec}"]`) }); await l.drain(); }
  assert.deepStrictEqual(row(l), [DONE, ['登録し直す', '前の形の登録を外す'], AUTO]);
});

test('XU-2: つながった知らせが届いたら、待っている間だけ行を聞き直す', T, async () => {
  let st = ST('none', EXT({ v: '', at: '', opened: true }));
  const l = await open({ mcpStatus: () => st });
  st = ST('none', EXT());
  l.fire('onMcpExtSeen'); await l.drain();
  assert.strictEqual($(l, 'mcpDesktopState').textContent, '登録済み（最後につながった日 2026/12/29）');
  const n = l.called('mcpStatus').length;
  l.fire('onMcpExtSeen'); await l.drain();
  assert.strictEqual(l.called('mcpStatus').length, n);
});

test('XU-2: 前の登録が外れた知らせが届いたら、待っていなくても行を聞き直す（D261）', T, async () => {
  let st = ST('same', EXT());
  const l = await open({ mcpStatus: () => st });
  assert.strictEqual(row(l)[2], AUTO);
  st = ST('none', EXT());
  l.fire('onMcpExtSeen', true); await l.drain();
  assert.strictEqual(row(l)[2], '');
});

test('XU-3: 行の ⓘ に、入れる手順・Claude の赤い注意・外し方がある', T, async () => {
  const l = await open({ mcpStatus: () => ST('none') });
  const t = $(l, 'setPopMcpClaude').textContent.replace(/\s+/g, ' ');
  for (const w of ['Claude（Anthropic）へ送られます', '［インストール］', '「コンピュータ上のすべてのデータへのアクセス権」', '拡張機能の設定の画面', '前の形']) assert.ok(t.includes(w), w);
});
