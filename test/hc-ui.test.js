/*
 * hc-ui.test.js — ハラスメントチェックの画面（app.html。計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 9〜12）
 * 画面の <script> を最小の DOM で動かす（helpers/simrun.js）。main の答えは偽物。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles.js');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 20000 };
const MIN = 60000;
const $ = (l, id) => l.document.getElementById(id);
const norm = (e) => String((e && e.textContent) || '').replace(/\s+/g, ' ').trim();
const btn = (box, label) => box.querySelectorAll('button').find((b) => norm(b) === label && !b.hidden);
const click = async (l, el) => { assert.ok(el, '押す物が無い'); l.press(el); await l.drain(); };
const MARK = { id: 'k1', atMs: 20 * MIN, by: 'ai', kind: '人格を傷つける言い方かもしれません', src: 'loopback', seen: false, audio: true,
  lines: [{ atMs: 19 * MIN, src: 'mic', text: '直します' }, { atMs: 20 * MIN, src: 'loopback', text: '<b>向いてない</b>' }] };
const ROW = { id: 'aaaaaaaaaaaaaaaa', pageId: 'p1', title: titleAt('2026-10-16T01:00:00Z'), startedAt: Date.parse('2026-10-16T01:00:00Z'), endMs: 35 * MIN, state: 'done', line: '気になる所 1 か所・まだ見ていません', notes: [], unseen: true, canRetry: false, rest: false, marks: [MARK] };
const LIST = { spots: 1, meetings: 1, oldest: ROW.startedAt, bytes: 26 * 1024 * 1024, big: false, review: false, rows: [ROW] };
function wavOf(frames) {
  const b = Buffer.alloc(44 + frames * 4); b.writeUInt32LE(16000, 24);
  for (let i = 0; i < frames; i += 1) { b.writeInt16LE(16384, 44 + i * 4); b.writeInt16LE(-16384, 46 + i * 4); }
  return new Uint8Array(b);
}
// st は main の答え。試しの中で書き換える
async function open(st = {}, { page } = {}) {
  const s = { show: true, allowed: true, on: false, pages: [], list: { ...LIST, rows: [], spots: 0, meetings: 0 }, setOn: { ok: true, warn: '' }, play: null, confirm: true, ...st };
  const l = await load(APP, { returns: {
    pagesSearch: () => (page ? [{ id: 'p1', title: titleAt('2026-10-16T01:00:00Z'), createdAt: '2026-10-16T01:00:00Z' }] : []), uiState: () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' } }),
    ...(page ? { pageGet: () => ({ page: { id: 'p1', title: titleAt('2026-10-16T01:00:00Z'), createdAt: '2026-10-16T01:00:00Z', blocks: [] }, segments: [] }) } : {}),
    hcStatus: () => ({ show: s.show, allowed: s.allowed, on: s.on, tell: s.tell === true, full: s.full === true, aiNote: s.aiNote || '', wait: s.wait === true || s.tell === true, pages: s.pages }),
    hcList: () => ({ show: s.show, allowed: s.allowed, on: s.on, wait: s.wait === true || s.tell === true, full: s.full === true, aiNote: s.aiNote || '', pages: s.pages, ...s.list }),
    hcSetOn: (on) => { if (s.setOn.ok) { s.on = on; s.tell = false; s.wait = false; } return s.setOn; },
    hcPlay: (o) => s.play || { ok: true, from: o.from, to: o.to, bad: 0, wav: wavOf(16000) },
    ...(st.returns || {}),
  } });
  await l.drain();
  l.window.confirm = (t) => { (s.asks = s.asks || []).push(t); return s.confirm; };
  s.go = async () => { await click(l, $(l, 'tabBtnSettings')); await click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'hc')); };
  return { l, s, card: () => $(l, 'hcCard') };
}

test('使えない版では、設定の項目も、検索の当たりも、録音中の行も、名前も出ない', T, async () => {
  const { l } = await open({ show: false, allowed: false });
  await click(l, $(l, 'tabBtnSettings'));
  assert.strictEqual(l.document.querySelectorAll('.setnav-item').filter((b) => b.dataset.sec === 'hc').length, 0);
  assert.ok($(l, 'hcCard') === null);   // 部品そのものを比べない（食い違うと、木の全部を書き出してメモリが尽きる）
  const q = $(l, 'setSearch'); q.value = 'ハラスメント'; q.dispatchEvent({ type: 'input', target: q });
  assert.strictEqual($(l, 'setEmpty').hidden, false);
  for (const el of l.document.body.children.filter((e) => e.tagName !== 'script')) assert.ok(!norm(el).includes('ハラスメントチェック'));
});

test('オンにする: 1枚を読んで［使う］を押した時だけ。閉じた・やめた時はオフのまま。文は写せる', T, async () => {
  const { l, s, card } = await open();
  await s.go();
  assert.strictEqual(norm($(l, 'setTitle')), 'ハラスメントチェック');
  const sw = () => card().querySelector('#hcOn');
  const flip = async () => { sw().checked = !sw().checked; sw().dispatchEvent({ type: 'change', target: sw() }); await l.drain(); };
  assert.strictEqual(sw().checked, false);
  await flip();
  const t = norm(card());
  for (const w of ['残すもの', '残す場所', '消える時', 'AI に送るもの', '間違い', '後で AI が文字を読み', '認定ではありません', '伝える']) assert.ok(t.includes(w), w);
  assert.deepStrictEqual(l.called('hcSetOn'), []);
  await click(l, btn(card(), '文を写す'));
  assert.match(l.called('copy').pop().args[0], /録音し、文字起こしします.*ハラスメントに当たるかもしれない発言/);
  await click(l, btn(card(), 'やめる'));
  assert.deepStrictEqual([l.called('hcSetOn'), sw().checked], [[], false]);
  await flip();
  await click(l, $(l, 'setClose')); await s.go();
  assert.deepStrictEqual([l.called('hcSetOn'), sw().checked], [[], false]);      // 閉じて開き直すと、1枚でなく初めの画面
  await flip();
  await click(l, btn(card(), '使う'));
  assert.deepStrictEqual([l.called('hcSetOn').map((c) => c.args), sw().checked], [[[true]], true]);
  assert.deepStrictEqual(l.errors, []);
});

test('オンにできない訳と、使えるが困る事は、その場に出す。鍵を開けない時だけ［新しく始める］', T, async () => {
  const { l, s, card } = await open({ setOn: { ok: false, error: '鍵を開けません。', newKey: true } });
  await s.go();
  const turnOn = async () => { const sw = card().querySelector('#hcOn'); sw.checked = true; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain(); await click(l, btn(card(), '使う')); };
  await turnOn();
  assert.ok(norm(card()).includes('鍵を開けません。') && card().querySelector('#hcOn').checked === false);
  s.setOn = { ok: true, warn: 'ログインしていません。' };
  await click(l, btn(card(), '新しく始める'));
  assert.strictEqual(l.called('hcNewKey').length, 1);
  await turnOn();
  assert.ok(norm(card()).includes('ログインしていません。') && card().querySelector('#hcOn').checked === true && !btn(card(), '新しく始める'));
});

test('オフにする: 残っている録音を消すか聞き、既定は残す', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST });
  await s.go();
  const sw = card().querySelector('#hcOn'); sw.checked = false; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain();
  assert.deepStrictEqual(l.called('hcSetOn').map((c) => c.args), [[false]]);
  assert.ok(norm(card()).includes('残っている録音も消しますか'));
  await click(l, btn(card(), '残しておく'));
  assert.strictEqual(l.called('hcDropAll').length, 0);
});

test('一覧: 残している量・いちばん古い日・まだ見ていない印。見直しの勧めと、容量の知らせ', T, async () => {
  const { l, s, card } = await open({ on: true, list: { ...LIST, big: true, review: true } });
  await s.go();
  const t = norm(card());
  for (const w of ['1 か所（1 つの会議）', '26 MB', '2026/10/16', ROW.title, ROW.line, '2 GB', '見直しませんか']) assert.ok(t.includes(w), `${w}: ${t}`);
  assert.strictEqual(card().querySelectorAll('.hcdot').length, 1);
  await click(l, btn(card(), 'このまま残す'));
  assert.strictEqual(l.called('hcReviewed').length, 1);
  s.confirm = false; await click(l, btn(card(), 'すべて消す'));
  assert.strictEqual(l.called('hcDropAll').length, 0);
  s.confirm = true; await click(l, btn(card(), 'すべて消す'));
  assert.strictEqual(l.called('hcDropAll').length, 1);
});

test('結果: 候補の言い方・前後の文・断り書きが出て、開いたら見た印が付く。文の中の印は働かない', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST });
  await s.go();
  await click(l, btn(card(), '開く'));
  const t = norm(card());
  for (const w of ['人格を傷つける言い方かもしれません', '20:00 ごろ', 'PC の音', '<b>向いてない</b>', '相手', '自分', '決めたものではありません', 'イヤホン']) assert.ok(t.includes(w), `${w}: ${t}`);
  assert.deepStrictEqual(l.called('hcSeen').map((c) => c.args), [[ROW.id]]);
  assert.strictEqual(card().querySelectorAll('.hcline.on').length, 1);
  assert.ok(!t.includes('ご自身か'));
  await click(l, btn(card(), '社外の相談先を見る'));
  assert.ok(norm(card()).includes('総合労働相談コーナー'));
  await click(l, btn(card(), '消す'));
  assert.deepStrictEqual(l.called('hcDropMark').map((c) => c.args), [[{ id: ROW.id, markId: 'k1' }]]);
  await click(l, btn(card(), '‹ 一覧へ'));
  assert.ok(card().querySelector('#hcOn'));
});

test('結果: 候補が無い・マイクの声・音声なし・鍵が開かない', T, async () => {
  const rows = [
    { ...ROW, id: '1'.repeat(16), marks: [], line: '見つけられませんでした。無かったという意味ではありません', unseen: false },
    { ...ROW, id: '2'.repeat(16), marks: [{ ...MARK, src: 'mic', audio: false }] },
    { ...ROW, id: '3'.repeat(16), marks: [], state: 'locked', title: '', line: '開けません。', startedAt: 0 },
  ];
  const { l, s, card } = await open({ on: true, list: { ...LIST, rows } });
  await s.go();
  const seen = [];
  for (let i = 0; i < 3; i += 1) {
    await click(l, card().querySelectorAll('button').filter((b) => norm(b) === '開く')[i]);
    seen.push(norm(card()));
    if (i === 1) assert.ok(!btn(card(), '再生'));
    await click(l, btn(card(), '‹ 一覧へ'));
  }
  assert.ok(seen[0].includes('無かったという意味ではありません'));
  assert.ok(seen[1].includes('ご自身か、同じ部屋の人の声です') && seen[1].includes('音声なし'));
  assert.ok(seen[2].includes('開けません。') && seen[2].includes('この会議の分を消す'));
});

test('聞く: 前後 5 分を受けて鳴らす。左右の切り替え・途中から・止める・ほかを鳴らすと前は止まる。blob: は使わない', T, async () => {
  const { l, s, card } = await open({ on: true, list: { ...LIST, rows: [{ ...ROW, marks: [MARK, { ...MARK, id: 'k2', atMs: 2 * MIN, by: 'hand', kind: '' }] }] } });
  await s.go(); await click(l, btn(card(), '開く'));
  const log = l.audioLog;
  await click(l, btn(card(), '再生'));
  assert.deepStrictEqual(l.called('hcPlay')[0].args, [{ id: ROW.id, from: 15 * MIN, to: 25 * MIN }]);
  assert.deepStrictEqual([log.starts.length, log.starts[0].channels, log.starts[0].first], [1, 2, [0.5, -0.5]]);
  assert.deepStrictEqual(log.gains(), [1, 1]);
  await click(l, btn(card(), 'マイク')); assert.deepStrictEqual(log.gains(), [1, 0]);
  await click(l, btn(card(), 'PC の音')); assert.deepStrictEqual(log.gains(), [0, 1]);
  const bar = card().querySelectorAll('input').find((i) => i.type === 'range');
  bar.value = '0.5'; bar.dispatchEvent({ type: 'change', target: bar }); await l.drain();
  assert.deepStrictEqual([log.starts.length, log.starts[1].offset, log.playing()], [2, 0.5, 1]);
  await click(l, btn(card(), '再生'));                                                           // 2つ目の候補
  assert.deepStrictEqual([l.called('hcPlay')[1].args[0].from, log.playing()], [0, 1]);
  await click(l, btn(card(), '止める')); assert.strictEqual(log.playing(), 0);
  await click(l, btn(card(), '再生'));
  await click(l, $(l, 'setClose')); assert.strictEqual(log.playing(), 0);                       // 閉じたら止まる
  assert.strictEqual(l.objectUrls.size, 0);
});

test('聞く: 設定のほかの項目へ移る・窓を隠すと止まる。終わりまで鳴ったら、来ていた変わり目を映す', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST });
  const play = async () => { await s.go(); await click(l, btn(card(), '開く')); await click(l, btn(card(), '再生')); assert.strictEqual(l.audioLog.playing(), 1); };
  await play();
  await click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'general'));
  assert.strictEqual(l.audioLog.playing(), 0);
  await play();
  l.hideWindow(true); await l.drain();
  assert.strictEqual(l.audioLog.playing(), 0);
  l.hideWindow(false);
  await play();
  s.list = { ...LIST, rows: [{ ...ROW, line: '新しい字' }] };
  l.fire('onHcChanged'); await l.drain();
  assert.ok(!norm(card()).includes('新しい字') && l.audioLog.playing() === 1);     // 鳴っている間は描き直さない
  l.audioLog.finish(); await l.drain();
  assert.ok(norm(card()).includes('新しい字'));
});

test('［消す］の問いは、録音がまだ残る会議では、そう言う', T, async () => {
  for (const [holds, want] of [[false, /前後の音声を消します/], [true, /録音は.*残ります/]]) {
    const { l, s, card } = await open({ on: true, confirm: false, list: { ...LIST, rows: [{ ...ROW, holds }] } });
    await s.go(); await click(l, btn(card(), '開く')); await click(l, btn(card(), '消す'));
    assert.match(s.asks.pop(), want);
  }
});

test('聞けない時は訳を出す。録音が始まったら止める', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST, play: { ok: false, error: '録音中は再生できません。' } });
  await s.go(); await click(l, btn(card(), '開く')); await click(l, btn(card(), '再生'));
  assert.ok(norm(card()).includes('録音中は再生できません。'));
  s.play = null; await click(l, btn(card(), '再生')); assert.strictEqual(l.audioLog.playing(), 1);
  l.fire('onMeetingUpdate', { active: true, startedAt: Date.now(), segments: [] }); await l.drain();
  assert.strictEqual(l.audioLog.playing(), 0);
});

test('丸ごと残った録音: 10 分ずつ聞き、［ここを残す］で候補にし、残りを消せる。［もう一度調べる］は断りの訳も出す', T, async () => {
  const { l, s, card } = await open({ on: true, list: { ...LIST, rows: [{ ...ROW, rest: true, canRetry: true, notes: ['調べられなかった所があります。'] }] }, returns: { hcRetry: () => ({ ok: false, error: 'オンにしてから' }) } });
  await s.go(); await click(l, btn(card(), '開く'));
  assert.ok(norm(card()).includes('調べられなかった所があります。'));
  const pick = card().querySelectorAll('select')[0];
  assert.deepStrictEqual(pick.children.map(norm), ['0:00〜10:00', '10:00〜20:00', '20:00〜30:00', '30:00〜35:00']);
  pick.value = '3'; pick.dispatchEvent({ type: 'change', target: pick }); await l.drain();
  const whole = $(l, 'hcWhole');
  await click(l, btn(whole, '再生'));
  assert.deepStrictEqual(l.called('hcPlay').pop().args, [{ id: ROW.id, from: 30 * MIN, to: 35 * MIN }]);
  l.audioLog.advance(0.25);
  await click(l, btn(whole, 'ここを残す'));
  assert.deepStrictEqual(l.called('hcMarkAt').pop().args, [{ id: ROW.id, atMs: 30 * MIN + 250 }]);
  assert.ok(l.audioLog.playing() === 1 && norm(whole).includes('残しました'));                 // 鳴らしたまま残せる
  await click(l, btn(whole, '止める'));
  await click(l, btn(whole, 'ここを残す'));
  assert.strictEqual(card().querySelector('#hcWhole').querySelectorAll('select')[0].value, '3');                // 選んだ所のまま
  await click(l, btn(card(), 'もう一度調べる'));
  assert.ok(norm(card()).includes('オンにしてから'));
  await click(l, btn(card(), '残りの録音を消す'));
  assert.deepStrictEqual(l.called('hcShrink').map((c) => c.args), [[ROW.id]]);
  await click(l, btn(card(), 'この会議の分を消す'));
  assert.deepStrictEqual(l.called('hcDrop').map((c) => c.args), [[ROW.id]]);
});

test('録音中のページ: 残している会議だけに行が出る。機能の名前は無く、押すと「残しました」', T, async () => {
  const { l } = await open({ on: true });
  const st = { active: true, startedAt: Date.now(), segments: [], memo: '' };
  l.fire('onMeetingUpdate', st); await l.drain();
  assert.ok($(l, 'liveKeep') === null);
  l.fire('onMeetingUpdate', { ...st, keep: { n: 0, out: false } }); await l.drain();
  const row = $(l, 'liveKeep');
  assert.ok(!/ハラス|チェック|候補/.test(norm($(l, 'liveBar')) + row.querySelectorAll('button').map((b) => b.title || '').join('')));
  const b = btn(row, '今の所を残す');
  await click(l, b);
  assert.strictEqual(l.called('hcMark').length, 1);
  assert.strictEqual(norm($(l, 'toast')), '今の所を残しました。');
  l.fire('onMeetingUpdate', { ...st, keep: { n: 2, out: false } }); await l.drain();
  assert.ok(norm(row).includes('残した所 2 か所') && btn($(l, 'liveKeep'), '今の所を残す') === b);   // ボタンを作り直さない
  await click(l, btn(row, 'この会議の音声は残さない'));
  assert.strictEqual(l.called('hcOptOut').length, 1);
  l.fire('onMeetingUpdate', { ...st, keep: { n: 0, out: true } }); await l.drain();
  assert.ok(norm(row).includes('この会議の音声は残しません') && !btn(row, '今の所を残す'));
  l.fire('onMeetingUpdate', { ...st, finalizing: true, keep: { n: 0, out: false } }); await l.drain();
  assert.strictEqual(row.hidden, true);
});

test('議事録の「···」: 結果のあるページだけに項目が出て、押すとその会議が開く。ページの上に件数は出ない', T, async () => {
  const { l, s, card } = await open({ on: true, pages: ['p1'], list: LIST }, { page: true });
  l.fire('onPageOpen', 'p1'); await l.drain();
  const item = () => $(l, 'pMenu').querySelectorAll('.mitem').find((b) => norm(b) === 'ハラスメントチェックの結果');
  assert.ok(item());
  assert.ok(!norm($(l, 'pageWrap')).includes('気になる所'));
  await click(l, item());
  assert.ok(norm(card()).includes('人格を傷つける'));
  s.pages = [];
  l.fire('onHcChanged'); await l.drain();
  assert.ok(!item());
});

test('設定の検索: 使える版では名前で当たり、結果の中の文では当たらない', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST });
  await s.go();
  const q = $(l, 'setSearch');
  const find = async (t) => { q.value = t; q.dispatchEvent({ type: 'input', target: q }); await l.drain(); return !card().hidden; };
  assert.deepStrictEqual([await find('ハラスメント'), await find(ROW.title)], [true, false]);
});

// ---------------------------------------------------------------- 初めからオン（計画 docs/plans/2026-12-24-hc-default-on.md）
const focus = async (l) => { l.focusWindow(); await l.drain(); };
const sheet = (l, card) => !$(l, 'settingsModal').hidden && !card().hidden && norm(card()).includes('ハラスメントチェックが働き始めます');

test('説明は、出してよくなった時に自動で1回出る。［分かりました］でも、閉じても、ほかの項目へ移っても、次の会議から働く', T, async () => {
  const ways = {
    ok: (l, card) => click(l, btn(card(), '分かりました')),
    close: (l) => click(l, $(l, 'setClose')),
    move: (l) => click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'general')),
  };
  for (const [name, leave] of Object.entries(ways)) {
    const { l, s, card } = await open({ wait: true });
    assert.strictEqual($(l, 'settingsModal').hidden, true, name);
    s.tell = true; await focus(l);
    assert.ok(sheet(l, card), name);
    for (const w of ['残すもの', '消える時', 'AI に送るもの', '伝える']) assert.ok(norm(card()).includes(w), w);
    assert.deepStrictEqual(l.called('hcSetOn'), [], name);          // 出しただけでは働かない
    await leave(l, card);
    assert.deepStrictEqual(l.called('hcSetOn').map((c) => c.args), [[true]], name);
    await click(l, $(l, 'setClose')); await focus(l);
    assert.deepStrictEqual([l.called('hcSetOn').length, $(l, 'settingsModal').hidden], [1, true], name);
    assert.deepStrictEqual(l.errors, []);
  }
});

test('［使わない］はオフにする。閉じた時に働かせない', T, async () => {
  const { l, card } = await open({ tell: true });
  assert.ok(sheet(l, card));                                          // 起動の時から出してよければ、その場で
  await click(l, btn(card(), '使わない'));
  await click(l, $(l, 'setClose'));
  assert.deepStrictEqual(l.called('hcSetOn').map((c) => c.args), [[false]]);
});

test('ほかの問い・設定を開いている時・使えない版では、説明を出さない', T, async () => {
  const a = await open({ wait: true });
  await click(a.l, $(a.l, 'tabBtnSettings')); a.s.tell = true; await focus(a.l);
  assert.ok(!sheet(a.l, a.card));
  await click(a.l, $(a.l, 'setClose'));
  assert.ok(sheet(a.l, a.card));                                      // 閉じたら出す
  const b = await open({ wait: true });
  $(b.l, 'trashPop').hidden = false; b.s.tell = true; await focus(b.l);
  assert.strictEqual($(b.l, 'settingsModal').hidden, true);
  const c = await open({ show: false, allowed: false }); await focus(c.l);
  assert.strictEqual($(c.l, 'settingsModal').hidden, true);
});

test('働かせられなかった訳は、閉じた後でも左下に出し、起動の間は出し直さない。AI が合わない人にはその場で言う', T, async () => {
  const { l, s, card } = await open({ tell: true, aiNote: '要約の AI に Claude を選んでいる会議だけを調べます。', setOn: { ok: false, error: '鍵を開けません。', newKey: true } });
  assert.ok(norm(card()).includes('Claude を選んでいる会議だけ'));
  await click(l, $(l, 'setClose'));
  assert.ok(norm(l.document.body).includes('鍵を開けません。'));
  await focus(l);
  assert.deepStrictEqual([$(l, 'settingsModal').hidden, l.called('hcSetOn').length], [true, 1]);
  await s.go();
  assert.ok(norm(card()).includes('説明の後に働き始めます') && card().querySelector('#hcOn').checked === false);
  await click(l, btn(card(), '説明を読む'));
  assert.ok(sheet(l, card));
});

test('始める前の案内は、音声を全部残す時だけ1文増え、機能の名前は出ない', T, async () => {
  for (const full of [true, false]) {
    const { l } = await open({ on: full, full, returns: { meetingStatus: () => ({ active: false, cloud: true, prep: { memo: '', meetingType: null } }) } });
    await l.drain();
    const t = norm($(l, 'readyNote'));
    assert.match(t, /参加者全員が同意したものとみなされます/);
    assert.strictEqual(t.includes('AI が文字起こしをもう一度読みます。音声は、読み終えるまでこの PC に残ります（オフラインモードの会議を除く）。'), full, t);
    assert.ok(!t.includes('ハラスメント'));
  }
});

test('始める前のページでは、説明を出さない', T, async () => {
  const { l, s } = await open({ wait: true, returns: { meetingStatus: () => ({ active: false, cloud: true, prep: { memo: '', meetingType: null } }) } });
  s.tell = true;
  await focus(l);
  assert.strictEqual($(l, 'settingsModal').hidden, true);
});

test('NaTsu が画面を替えた時は、読んだと見ない。起動でアカウントへ連れて行く人には、閉じた後に出す', T, async () => {
  const { l, card } = await open({ tell: true, returns: { engineFetchStatus: () => ({ supported: true, chosen: false, mode: {}, missing: [] }), accountStatus: () => ({ signedIn: false }) } });
  await l.drain();
  if (!$(l, 'settingsModal').hidden && !sheet(l, card)) await click(l, $(l, 'setClose'));
  assert.ok(sheet(l, card));
  assert.deepStrictEqual(l.called('hcSetOn'), []);
  l.fire('onOpenSettings', { sec: 'account' }); await l.drain();                  // 知らせなどが、ほかの項目を開いた
  assert.ok(!sheet(l, card));
  assert.deepStrictEqual(l.called('hcSetOn'), []);
  await click(l, $(l, 'setClose'));
  assert.ok(sheet(l, card));                                                      // 出し直す
});

test('開いた直後のキーで進まない。同じ項目を押し直しても、検索を消しても、説明のまま。フォーカスは見出しにある', T, async () => {
  const { l, card } = await open({ tell: true });
  assert.ok(l.document.activeElement.classList.contains('schead'));
  await click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'hc'));
  const q = $(l, 'setSearch'); q.value = '録音'; q.dispatchEvent({ type: 'input', target: q }); q.value = ''; q.dispatchEvent({ type: 'input', target: q }); await l.drain();
  assert.ok(sheet(l, card));
  assert.deepStrictEqual(l.called('hcSetOn'), []);
});

test('字を打っている欄からは奪わない。自分で開いた説明を閉じた後に、もう一度は出さない', T, async () => {
  const a = await open({ wait: true });
  const box = a.l.document.createElement('textarea'); a.l.document.body.append(box); box.focus();
  a.s.tell = true; await focus(a.l);
  assert.strictEqual($(a.l, 'settingsModal').hidden, true);
  let done; const b = await open({ wait: true, returns: { hcSetOn: () => new Promise((ok) => { done = ok; }) } });
  await b.s.go(); b.s.tell = true;
  await click(b.l, btn(b.card(), '説明を読む'));
  await click(b.l, $(b.l, 'setClose'));                                           // 答えが来る前
  assert.strictEqual($(b.l, 'settingsModal').hidden, true);
  done({ ok: true, warn: '' }); await b.l.drain();
  assert.strictEqual($(b.l, 'settingsModal').hidden, true);
});

test('確かめている間はボタンを押せず、その間に閉じても訳は左下に出る', T, async () => {
  let done; const { l, card } = await open({ tell: true, returns: { hcSetOn: () => new Promise((ok) => { done = ok; }) } });
  await click(l, btn(card(), '分かりました'));
  assert.ok(card().querySelectorAll('button').every((b) => b.disabled));
  await click(l, $(l, 'setClose'));
  done({ ok: true, warn: 'ログインしていません。' }); await l.drain();
  assert.ok(norm(l.document.body).includes('ログインしていません。'));
  assert.strictEqual(l.called('hcSetOn').length, 1);
});

test('始める前の案内は、開いたまま入れ切りしても合う', T, async () => {
  const { l, s } = await open({ on: false, returns: { meetingStatus: () => ({ active: false, cloud: true, prep: { memo: '', meetingType: null } }) } });
  const has = () => norm($(l, 'readyNote')).includes('もう一度読みます');
  assert.strictEqual(has(), false);
  Object.assign(s, { on: true, full: true }); l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(has(), true);
  s.full = false; l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(has(), false);
});
