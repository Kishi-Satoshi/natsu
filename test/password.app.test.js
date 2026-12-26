/*
 * password.app.test.js — パスワードの列の画面（計画 docs/plans/2026-12-26-password.md のタスク 5〜7）
 * app.html を最小 DOM で走らせ、DB も鍵も暗号も本物の部品（src/vault.js・src/vaultDesk.js）を通す。値はどれも作り物。
 */
'use strict';
process.env.TZ = 'Asia/Tokyo';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const J = require('../src/jsonfile');
const { realApp } = require('./helpers/realapp');
const { makeVault } = require('../src/vault');
const { makeVaultDesk } = require('../src/vaultDesk');
const { dir, fakeSafe } = require('./helpers/hc');

// 要素を strictEqual で比べない（赤のときに報告が要素をまるごと書き出し、メモリを使い切る）
const T = { timeout: 60000 };
const MASK = '••••••••';
const $ = (l, id) => l.document.getElementById(id);
const click = async (l, el, ms = 80) => { el.dispatchEvent({ type: 'click' }); await l.drain(ms); };

// ［パスワード管理］の表（行は2つ。2つ目のパスワードは空）を開く
async function open(over = {}) {
  const m = { shield: [], clip: '', hidden: 0 };
  const root = dir();
  const vault = makeVault({ root: path.join(root, 'vault'), safeStorage: fakeSafe(), J, platform: 'win32' });
  const first = over.blank ? '' : (await vault.seal('mihon-1')).value;
  let l = null;
  const file = path.join(root, 'k.natsu-kagi');
  const desk = makeVaultDesk({
    vault, cellOf: async ({ db, row, col }) => l.call('secret.get', { db, id: row, col }, 'main').value,
    copy: async (t) => { m.clip = t; return over.copy !== false; }, clear: async () => {}, shield: (on) => { m.shield.push(on); return true; }, hide: () => {},
    askSave: async () => file, askOpen: async () => file, sleep: async () => {}, later: () => 1, cancel: () => {},
  });
  l = await realApp({
    before: (call) => {
      const P = call('page.create', {}).id;
      if (over.blank) return { P };
      call('page.toDb', { id: P, preset: 'passwords' });
      const r2 = call('row.add', { db: P, title: '経費精算' }).id;   // データベースの行の題名（D77 の外）
      const r1 = call('row.add', { db: P, afterId: '', title: '勤怠管理', cells: { c2: 'sato', c3: first } }).id;   // データベースの行の題名（D77 の外）
      return { P, r1, r2 };
    },
    returns: {
      secretSeal: (t) => desk.seal(t), secretReveal: (a) => desk.reveal(a), secretCover: () => desk.cover(), secretHide: () => { m.hidden += 1; return desk.hide(); },
      secretCopy: (a) => desk.copy(a), secretNewKey: () => desk.newKey(), secretFirst: () => desk.first(), secretBackup: () => desk.backup(), secretRestore: (p) => desk.restore(p), ...(over.returns || {}),
    },
  });
  l.fire('onPageOpen', l.made.P);
  await l.drain(80);
  const cell = (row, col = 'c3') => $(l, 'pDb').querySelectorAll('.dbrow').find((r) => r.dataset.id === row).querySelectorAll('.dbcell').find((c) => c.dataset.col === col);
  return Object.assign(m, { l, desk, vault, first, cell, seen: (row) => cell(row).querySelector('.secval').textContent, btns: (row) => cell(row).querySelectorAll('.dbcopy'), pick: () => $(l, 'pDb').querySelector('.dbpick'),
    value: async (row) => (await desk.reveal({ db: l.made.P, row, col: 'c3' })).text });
}
// 合い言葉から鍵を作る計算（0.1〜数秒）が終わるまで待つ
const until = async (l, ok) => { for (let i = 0; i < 400 && !ok(); i += 1) { await new Promise((r) => { setTimeout(r, 25); }); await l.drain(2); } assert.ok(ok(), '待っても終わらない'); };
const run = async (o, fn) => { const m = await open(o); try { await fn(m, m.l); } finally { m.l.done(); } };

test('PW-5: セルは伏せ字。目を押すと平文と斜線の目、もう一度で伏せ字に戻る。空のセルにはボタンを出さない', T, () => run({}, async (m, l) => {
  const { r1, r2 } = l.made;
  assert.strictEqual(m.seen(r1), MASK);
  assert.deepStrictEqual(m.btns(r1).map((b) => [b.getAttribute('aria-label'), b.title, b.textContent, b.tabIndex]), [['見る', '見る', '', -1], ['クリップボードにコピー', 'クリップボードにコピー', '', -1]]);
  assert.strictEqual(m.btns(r2).length, 0);
  const eye = m.btns(r1)[0];
  await click(l, eye);
  assert.deepStrictEqual([m.seen(r1), eye.getAttribute('aria-label'), eye.title, eye.classList.contains('on')], ['mihon-1', '隠す', '隠す', true]);
  assert.ok(!m.pick(), '目を押したら書く窓が開いた');
  await click(l, eye);
  assert.deepStrictEqual([m.seen(r1), eye.getAttribute('aria-label'), eye.classList.contains('on')], [MASK, '見る', false]);
  assert.deepStrictEqual(m.shield, [true, false]);
}));

test('PW-5: main からの合図・別の窓・ほかのタブで伏せ、印を外す', T, () => run({}, async (m, l) => {
  const { r1 } = l.made;
  for (const [name, leave] of [['合図', () => l.fire('onSecretHide')], ['別の窓', () => l.blurWindow()]]) {
    await click(l, m.btns(r1)[0]);
    assert.strictEqual(m.seen(r1), 'mihon-1', name);
    leave();
    await l.drain(40);
    assert.deepStrictEqual([m.seen(r1), m.shield.at(-1)], [MASK, false], name);
  }
  await click(l, m.btns(r1)[0]);
  await click(l, $(l, 'newPageBtn'));
  assert.strictEqual(m.shield.at(-1), false);
  assert.ok(!$(l, 'pDb').textContent.includes('mihon-1'));
}));

test('PW-5: 待っている間に窓を離れたら、後から届いた平文を出さない', T, async () => {
  let go;
  await run({ returns: { secretReveal: () => new Promise((r) => { go = () => r({ ok: true, text: 'mihon-1' }); }) } }, async (m, l) => {
    await click(l, m.btns(l.made.r1)[0]);
    l.blurWindow();
    go();
    await l.drain(40);
    assert.strictEqual(m.seen(l.made.r1), MASK);
  });
});

test('PW-5: 開けない時は、わけを出して伏せ字のまま', T, () => run({ returns: { secretReveal: async () => ({ ok: false, code: 'other-key' }) } }, async (m, l) => {
  await click(l, m.btns(l.made.r1)[0]);
  assert.strictEqual(m.seen(l.made.r1), MASK);
  assert.match($(l, 'toast').textContent, /この PC の鍵では開けません/);
}));

test('PW-5: コピーはボタンも Ctrl+C も main に場所で頼む。平文も伏せ字も画面からは写さない。空のセルでは何もしない', T, () => run({}, async (m, l) => {
  const { P, r1, r2 } = l.made;
  await click(l, m.btns(r1)[1]);
  assert.strictEqual(m.clip, 'mihon-1');
  assert.match($(l, 'toast').textContent, /コピーしました。30 秒後にクリップボードから消します。/);
  m.clip = '';
  for (const r of [r1, r2]) { m.cell(r).focus(); l.key({ key: 'c', code: 'KeyC', ctrlKey: true }, m.cell(r)); await l.drain(60); }
  assert.strictEqual(m.clip, 'mihon-1');
  assert.deepStrictEqual([l.copies, l.called('secretCopy').map((c) => c.args)], [[], Array(2).fill([{ db: P, row: r1, col: 'c3' }]).map((x) => JSON.parse(JSON.stringify(x)))]);
}));

const type = (l, inp, v) => { inp.value = v; inp.dispatchEvent({ type: 'input' }); };
test('PW-5: 書く窓。欄は伏せ字のまま、目で下に出る。Enter で暗号の字だけが DB に入り、Ctrl+Z で前の値に戻る', T, () => run({}, async (m, l) => {
  const { r1 } = l.made;
  const enter = () => { m.cell(r1).focus(); l.key({ key: 'Enter' }, m.cell(r1)); return l.drain(80); };
  await enter();
  const inp = m.pick().querySelector('input');
  assert.deepStrictEqual([inp.type, inp.value, inp.maxLength], ['password', '', 500]);
  assert.strictEqual(m.pick().querySelector('.secnote').hidden, true, '2回目からは注意を出さない');
  const [eye, plain] = [m.pick().querySelector('.dbcopy'), m.pick().querySelector('.secplain')];
  await click(l, eye);
  assert.deepStrictEqual([plain.hidden, plain.textContent], [false, 'mihon-1'], '打っていなければ、保存した値');
  type(l, inp, 'mihon-2');
  assert.deepStrictEqual([plain.hidden, plain.textContent], [true, ''], '打ち始めたら伏せる');
  await click(l, eye);
  assert.deepStrictEqual([plain.textContent, inp.type], ['mihon-2', 'password']);
  l.key({ key: 'Enter' }, inp);
  await l.drain(200);
  assert.ok(!m.pick(), '窓が残った');
  assert.strictEqual(m.shield.at(-1), false);
  const sent = l.called('rowSetCell').map((c) => c.args);
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0][3], /^NV1\./);
  assert.strictEqual(await m.value(r1), 'mihon-2');
  l.key({ key: 'z', code: 'KeyZ', ctrlKey: true }, m.cell(r1));
  await l.drain(120);
  assert.strictEqual(await m.value(r1), 'mihon-1');
}));

test('PW-5: やめる・Esc・空のままの Enter では書かない。変換中の Enter では決めない。Delete で空にする', T, () => run({}, async (m, l) => {
  const { r1 } = l.made;
  const openPick = async () => { m.cell(r1).focus(); l.key({ key: 'Enter' }, m.cell(r1)); await l.drain(80); return m.pick().querySelector('input'); };
  let inp = await openPick();
  type(l, inp, 'x');
  await click(l, m.pick().querySelectorAll('.secacts button').find((b) => b.textContent === 'やめる'));
  assert.deepStrictEqual([Boolean(m.pick()), inp.value], [false, '']);
  inp = await openPick();
  type(l, inp, 'x');
  l.key({ key: 'Enter', isComposing: true }, inp); await l.drain(60);
  assert.ok(m.pick(), '変換中の Enter で閉じた');
  l.key({ key: 'Escape' }, inp); await l.drain(60);
  assert.ok(!m.pick(), '窓が残った');
  inp = await openPick();
  l.key({ key: 'Enter' }, inp); await l.drain(60);
  assert.ok(!m.pick(), '窓が残った');
  assert.strictEqual(l.called('rowSetCell').length, 0);
  l.key({ key: 'Delete' }, m.cell(r1)); await l.drain(120);
  assert.strictEqual(m.cell(r1).querySelector('.secval').textContent, '');
}));

test('PW-5: 鍵を開けない時は書かず、わけと［新しい鍵で始める］を出す。押すと続けて保存する', T, async () => {
  let bad = true;
  await run({ returns: { secretSeal: async (t) => (bad ? { ok: false, code: 'key-unreadable' } : { ok: true, value: `NV1.aaaaaaaa.${'A'.repeat(123)}`, t }), secretNewKey: async () => { bad = false; return { ok: true }; } } }, async (m, l) => {
    m.cell(l.made.r2).focus(); l.key({ key: 'Enter' }, m.cell(l.made.r2)); await l.drain(80);
    type(l, m.pick().querySelector('input'), 'mihon-3');
    const [fresh, , keep] = m.pick().querySelectorAll('.secacts button');
    assert.strictEqual(fresh.hidden, true);
    await click(l, keep);
    assert.strictEqual(l.called('rowSetCell').length, 0);
    assert.deepStrictEqual([fresh.textContent, fresh.hidden], ['新しい鍵で始める', false]);
    assert.match(m.pick().querySelector('.secbad').textContent, /控えが見つかるまで開けません/);
    await click(l, fresh, 200);
    assert.strictEqual(l.called('rowSetCell').length, 1);
  });
});

test('PW-5: 行のページにも同じ2つのボタン。値を押すと書く窓が開く', T, () => run({}, async (m, l) => {
  const { r1 } = l.made;
  l.fire('onPageOpen', r1);
  await l.drain(120);
  const row = $(l, 'pProps').querySelectorAll('.dbprop').find((r) => r.dataset.col === 'c3');
  assert.strictEqual(row.querySelector('.secval').textContent, MASK);
  const [eye, copy] = row.querySelectorAll('.dbcopy');
  assert.deepStrictEqual([eye.tabIndex, copy.tabIndex], [0, 0]);
  await click(l, eye);
  assert.strictEqual(row.querySelector('.secval').textContent, 'mihon-1');
  await click(l, eye);
  await click(l, row.querySelector('.dbpropv'));
  const inp = $(l, 'pProps').querySelector('.secpick input');
  type(l, inp, 'mihon-9');
  l.key({ key: 'Enter' }, inp);
  await l.drain(200);
  assert.strictEqual(await m.value(r1), 'mihon-9');
}));

test('PW-6: 空のページの［パスワード管理］。押すと決まった列の表になり、初めて書く時だけ注意を出す', T, () => run({ blank: true }, async (m, l) => {
  const btn = $(l, 'emptyPwBtn');
  assert.strictEqual($(l, 'emptyDb').hidden, false);
  assert.deepStrictEqual([btn.textContent, btn.getAttribute('aria-label')], ['パスワード管理', 'このページをパスワード管理の表にする']);
  await click(l, btn, 300);
  assert.strictEqual($(l, 'pTitle').textContent, 'パスワード管理');
  assert.deepStrictEqual($(l, 'pDb').querySelectorAll('.dbcolh').map((h) => h.textContent), ['サービス名', 'カテゴリ', 'URL', 'ログイン ID', 'パスワード', '二段階認証', '最後に変えた日']);
  const id = l.call('row.add', { db: l.made.P, title: '見本' }).id;   // データベースの行の題名（D77 の外）
  l.fire('onPageOpen', l.made.P); await l.drain(120);
  m.cell(id).focus(); l.key({ key: 'Enter' }, m.cell(id)); await l.drain(80);
  const note = m.pick().querySelector('.secnote');
  assert.strictEqual(note.hidden, false);
  assert.match(note.textContent, /会社で決めたパスワードの管理方法があれば、そちらに従ってください/);
}));

test('PW-7: 設定の控え。作ると合い言葉を1回だけ見せ、項目を替えると消える。合い言葉とファイルで戻せる', T, () => run({}, async (m, l) => {
  $(l, 'tabBtnSettings').onclick(); await l.drain(60);
  await click(l, $(l, 'vaultBackup'));
  await until(l, () => $(l, 'vaultOut').textContent !== '');
  const pass = $(l, 'vaultOut').querySelector('.vaultpass').textContent;
  assert.match(pass, /^([2-9A-Z]{5}-){4}[2-9A-Z]{5}$/);
  const nav = $(l, 'setNav');
  nav.dispatchEvent({ type: 'click', target: nav.querySelector('[data-sec="record"]') });
  assert.strictEqual($(l, 'vaultOut').textContent, '');
  await click(l, $(l, 'vaultRestore'));
  assert.strictEqual($(l, 'vaultIn').hidden, false);
  $(l, 'vaultPass').value = 'ちがう';
  await click(l, $(l, 'vaultPick'));
  await until(l, () => $(l, 'vaultOut').textContent !== '');
  assert.match($(l, 'vaultOut').textContent, /合い言葉が違います/);
  $(l, 'vaultPass').value = pass;
  await click(l, $(l, 'vaultPick'));
  await until(l, () => !/違います/.test($(l, 'vaultOut').textContent));
  assert.match($(l, 'vaultOut').textContent, /もうこの PC にあります/);
  assert.deepStrictEqual([$(l, 'vaultPass').value, $(l, 'vaultIn').hidden], ['', true]);
}));
