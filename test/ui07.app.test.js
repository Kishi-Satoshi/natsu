/*
 * ui07.app.test.js — 0.7.0 U-2（設計書 D8。計画 docs/plans/2026-10-19-ui07.md）: 設定のいちばん上の「外観」と Ctrl+Shift+L を、
 * 最小 DOM の上で app.html を本当に走らせて確かめる。設定のキー theme と main の applyTheme（nativeTheme.themeSource）は変えない
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const T = { timeout: 5000 };
const settingsWith = (theme) => () => ({
  localServerExe: '', localModelPath: '', localThreads: 4, localPort: 8990, vadModelPath: '', useVad: true, suppressNst: true,
  sumServerExe: '', sumModelPath: '', sumThreads: 4, sumPort: 8991, hotkey: 'Control+Shift+Space', meetingHotkey: 'Alt+M', segmentSec: 75,
  pillPos: 'bottom', language: 'ja', autoPaste: true, removeFillers: true, soundFeedback: true, autoLaunch: false, dictionary: [],
  useBuiltinTerms: true, stayInTray: false, theme, useSystemAudio: false, micId: '',
});
// 今見えている配色（prefers-color-scheme）を偽る。main の nativeTheme.themeSource が Windows の設定かアプリの設定でこれを決める
const scheme = (dark) => (q) => ({ matches: /prefers-color-scheme:\s*dark/.test(q) ? dark : !dark, media: q, addEventListener() {}, addListener() {} });
const CTRL_SHIFT_L = { key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true };
const themesSaved = (l) => l.called('saveSettings').map((c) => c.args[0].theme);

// 0.9.0 U-2（SP4・D24）で意図して変えた: 設定は項目ごと。外観は項目「一般」のいちばん上のカード（設定の全体の頭はアカウント）。
// 「動作」のカードは無くなり（中の欄は「ホットキー」「起動と終了」などへ動いた）、どのカードにも前の「画面の配色」が無い
test('D8: 設定の項目「一般」のいちばん上のカードが「外観」で、選択肢は「システム設定を使用」「ライト」「ダーク」。どのカードにも「画面の配色」が無い', T, async () => {
  const l = await load(APP);
  await l.drain();
  const cards = l.byId.get('tabSettings').querySelectorAll('.card');
  const top = cards.filter((c) => c.dataset.sec === 'general')[0];
  assert.strictEqual(top.id, 'appearanceCard', '項目「一般」のいちばん上が外観のカードでない');
  assert.strictEqual(top.querySelector('h2').textContent.trim(), '外観');
  const sel = l.byId.get('themeSel');
  assert.strictEqual(sel.closest('.card'), top, '外観の欄が外観のカードの中に無い');
  assert.deepStrictEqual(sel.querySelectorAll('option').map((o) => [o.getAttribute('value'), o.textContent.trim()]),
    [['system', 'システム設定を使用'], ['light', 'ライト'], ['dark', 'ダーク']]);
  // 欄の名前は見出し「外観」（読み上げでも「外観」）
  const named = l.byId.get(sel.getAttribute('aria-labelledby'));
  assert.ok(named && named.textContent.trim() === '外観', '外観の欄に名前が無い');
  // 0.9.2 I-3（計画 docs/plans/2026-10-21-092.md）で意図して変えた: 説明を1行（全角 40 字ほど）に縮めた
  assert.match(top.textContent, /Ctrl\+Shift\+L で明暗を切り替えます/);
  for (const c of cards.filter((x) => x !== top)) assert.ok(!c.textContent.includes('画面の配色') && !c.querySelector('#themeSel'), 'ほかのカードに前の「画面の配色」が残っている');
  assert.ok(!l.byId.get('tabSettings').textContent.includes('Windowsの設定に合わせる'), '前の選択肢の文が残っている');
  assert.strictEqual(sel.value, 'system');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('D8: 外観を変えると、今の自動保存ですぐ main に送る（theme の値は今のまま system・light・dark）', T, async () => {
  const l = await load(APP, { returns: { getSettings: settingsWith('dark') } });
  await l.drain();
  assert.strictEqual(l.byId.get('themeSel').value, 'dark');
  l.byId.get('themeSel').value = 'light';
  l.byId.get('tabSettings').dispatchEvent({ type: 'change' });
  await l.drain();
  assert.deepStrictEqual(themesSaved(l), ['light']);
});

test('D8: Ctrl+Shift+L でライトとダークを切り替えて保存する。「システム設定を使用」のときは今見えている配色の反対', T, async () => {
  const l = await load(APP, { returns: { getSettings: settingsWith('light') } });
  await l.drain();
  const ev = l.key(CTRL_SHIFT_L);
  await l.drain();
  assert.strictEqual(ev.defaultPrevented, true);
  assert.strictEqual(l.byId.get('themeSel').value, 'dark');
  l.key({ ...CTRL_SHIFT_L, key: 'l' });   // Shift の押し方で key が小文字のことがある
  await l.drain();
  assert.strictEqual(l.byId.get('themeSel').value, 'light');
  assert.deepStrictEqual(themesSaved(l), ['dark', 'light']);
  for (const [dark, want] of [[true, 'light'], [false, 'dark']]) {
    const s = await load(APP, { returns: { getSettings: settingsWith('system') }, matchMedia: scheme(dark) });
    await s.drain();
    s.key(CTRL_SHIFT_L);
    await s.drain();
    assert.deepStrictEqual(themesSaved(s), [want], `今の配色が${dark ? 'ダーク' : 'ライト'}のシステム設定から${want}にならない`);
    assert.strictEqual(s.byId.get('themeSel').value, want);
  }
});

test('D8: Ctrl+Shift+L は入力欄の中でも効く（Notion と同じ）。変換中・押しっぱなし・ホットキーの欄の取り込み・ほかの組み合わせでは動かない', T, async () => {
  const l = await load(APP, { returns: { getSettings: settingsWith('dark') } });
  await l.drain();
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 入力欄は音声入力の履歴の検索（#histSearch）から設定の検索の欄（#setSearch）に
  l.key(CTRL_SHIFT_L, l.byId.get('setSearch'));
  await l.drain();
  assert.deepStrictEqual(themesSaved(l), ['light'], '入力欄の中で効かない');
  const none = [
    [{ ...CTRL_SHIFT_L, isComposing: true }, null, '変換中'],
    [{ ...CTRL_SHIFT_L, keyCode: 229 }, null, '変換中（Windows の Chromium が isComposing を立てず keyCode 229 だけで知らせる）'],
    [{ ...CTRL_SHIFT_L, repeat: true }, null, '押しっぱなしの繰り返し'],
    [CTRL_SHIFT_L, l.byId.get('meetingHotkey'), 'ホットキーの欄（キーを取り込む）'],
    [{ key: 'l', code: 'KeyL', ctrlKey: true }, null, 'Ctrl+L'],
    [{ ...CTRL_SHIFT_L, altKey: true }, null, 'Ctrl+Alt+Shift+L'],
    [{ ...CTRL_SHIFT_L, metaKey: true }, null, 'Ctrl+Shift+Win+L'],
    [{ key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true }, null, 'Ctrl+Shift+K'],
  ];
  // 0.22.0 AUDIT A5-5（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）で意図して変えた: ホットキーの欄に入れたキーはその場で保存する（今の外観 light のまま）。
  // 外観を切り替えていないことは、保存した外観がどれも light であることで見る
  let saves = 1;
  for (const [o, target, name] of none) {
    const ev = l.key(o, target || undefined);
    await l.drain();
    if (target === l.byId.get('meetingHotkey')) {
      saves += 1;
      assert.strictEqual(l.called('saveSettings').slice(-1)[0].args[0].meetingHotkey, 'Control+Shift+L', 'ホットキーの欄に入れたキーを保存しない');
    }
    assert.deepStrictEqual(themesSaved(l), Array(saves).fill('light'), `${name} で切り替えた`);
    if (!target) assert.strictEqual(ev.defaultPrevented, false, `${name} の既定の動きを止めた`);
  }
  assert.strictEqual(l.byId.get('meetingHotkey').value, 'Control+Shift+L', 'ホットキーの欄に Ctrl+Shift+L を入れられない');
  assert.strictEqual(l.byId.get('themeSel').value, 'light');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

test('D8: 設定を読み込めていないうちは Ctrl+Shift+L でも保存せず、欄も前の値のまま', T, async () => {
  const l = await load(APP, { returns: { getSettings: () => new Promise(() => {}) } });   // 返事が来ない（runtime.app.test.js の未読込と同じ）
  await l.drain();
  const before = l.byId.get('themeSel').value;
  l.key(CTRL_SHIFT_L);
  await l.drain();
  assert.deepStrictEqual(themesSaved(l), []);
  assert.strictEqual(l.byId.get('themeSel').value, before, '保存していないのに欄だけ変わった');
});
