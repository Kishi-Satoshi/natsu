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
    hcStatus: () => ({ show: s.show, allowed: s.allowed, on: s.on, full: s.full === true, aiNote: s.aiNote || '', pages: s.pages }),
    hcList: () => ({ show: s.show, allowed: s.allowed, on: s.on, full: s.full === true, aiNote: s.aiNote || '', pages: s.pages, cards: [], moveCards: [], ...s.list }),
    hcSetOn: (on) => { if (s.setOn.ok) s.on = on; return s.setOn; },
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

test('オンにする: 注意事項だけを出し、［OK］を押した時だけ。［キャンセル］・閉じる・押し直しではオフのまま', T, async () => {
  const { l, s, card } = await open({ list: LIST });
  await s.go();
  assert.strictEqual(norm($(l, 'setTitle')), 'ハラスメントチェック');
  const sw = () => card().querySelector('#hcOn');
  const flip = async () => { sw().focus(); sw().checked = !sw().checked; sw().dispatchEvent({ type: 'change', target: sw() }); await l.drain(); };
  const notice = () => norm(card()).includes('オンにする前に');
  assert.deepStrictEqual([sw().checked, notice()], [false, false]);
  await flip();
  const items = card().querySelectorAll('li').map(norm);
  assert.strictEqual(items.length, 5);
  for (const [i, w] of ['もう一度 Claude（あなたのプラン）に送ります', 'あなたが消すまで残ります', '会社や NaTsu の担当には送りません', '参加者へ伝えてください', '間違えることもあります'].entries()) assert.ok(items[i].includes(w), w);
  assert.ok(!norm(card()).includes(ROW.title) && !norm(card()).includes('PC を替える時'));     // 注意事項の間は、ほかの物を出さない
  assert.deepStrictEqual([sw().checked, l.called('hcSetOn')], [false, []]);                    // まだ働いていない
  assert.ok(l.document.activeElement.classList.contains('schead'));                            // 開いた直後のキーで進まない
  await click(l, btn(card(), 'くわしく（ヘルプ）'));
  assert.deepStrictEqual(l.called('openHelp').pop().args, ['record/harassment-check']);
  l.fire('onHcChanged'); await l.drain();
  assert.ok(notice());                                                                         // 背景の描き直しで閉じない
  await click(l, btn(card(), 'キャンセル'));
  assert.deepStrictEqual([notice(), sw().checked, norm(card()).includes(ROW.title)], [false, false, true]);
  await flip(); await flip();
  assert.deepStrictEqual([notice(), sw().checked], [false, false]);
  await flip();
  await click(l, $(l, 'setClose')); await s.go();
  assert.deepStrictEqual([notice(), sw().checked, l.called('hcSetOn')], [false, false, []]);
  await flip();
  await click(l, btn(card(), 'OK'));
  assert.deepStrictEqual([l.called('hcSetOn').map((c) => c.args), sw().checked, notice()], [[[true]], true, false]);
  assert.deepStrictEqual(l.errors, []);
});

test('注意事項の間に使えなくなったら、スイッチも［OK］も消える（残した物がある人）', T, async () => {
  const { l, s, card } = await open({ list: LIST });
  await s.go();
  const sw = card().querySelector('#hcOn'); sw.checked = true; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain();
  assert.ok(btn(card(), 'OK'));
  s.allowed = false; l.fire('onHcChanged'); await l.drain();
  assert.ok(!btn(card(), 'OK') && !card().querySelector('#hcOn') && norm(card()).includes(ROW.title));
});

test('参加者に伝える文と［文を写す］は、オンの間も出さない（持ち主の答え 2026-12-30）', T, async () => {
  for (const o of [{ on: true }, { on: true, list: LIST }]) {
    const { l, s, card } = await open(o);
    await s.go();
    assert.ok(card().querySelector('#hcOn').checked && norm(card()).includes('ファイルの受け渡し'));
    assert.ok(!btn(card(), '文を写す') && !/参加者に伝える文|この会議は録音し/.test(norm(card())));
    assert.deepStrictEqual(l.errors, []);
  }
});

test('要約の AI に Claude を選んでいない人の注意事項は、当たらない2つの文を替わりの1文にする', T, async () => {
  const { l, s, card } = await open({ aiNote: '要約の AI に Claude を選んでいる会議だけを調べます。' });
  await s.go();
  const sw = card().querySelector('#hcOn'); sw.checked = true; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain();
  const items = card().querySelectorAll('li').map(norm);
  assert.deepStrictEqual([items.length, items[0], items[1].startsWith('Claude を選んだ後は、'), items.some((t) => t.startsWith('会議の'))], [5, '要約の AI に Claude を選んでいる会議だけを調べます。', true, false]);
});

test('オンにできない訳と、使えるが困る事は、その場に出す。鍵を開けない時だけ［新しく始める］', T, async () => {
  const { l, s, card } = await open({ setOn: { ok: false, error: '鍵を開けません。', newKey: true } });
  await s.go();
  const turnOn = async () => { const sw = card().querySelector('#hcOn'); sw.checked = true; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain(); await click(l, btn(card(), 'OK')); };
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
  s.confirm = false; await click(l, btn(card(), 'チェックの結果と録音をすべて削除する'));
  assert.strictEqual(l.called('hcDropAll').length, 0);
  s.confirm = true; await click(l, btn(card(), 'チェックの結果と録音をすべて削除する'));
  assert.strictEqual(l.called('hcDropAll').length, 1);
  assert.match(s.asks.pop(), /議事録は残ります/);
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
  assert.ok(!t.includes('相談先'));   // 持ち主の決め（2026-12-24）: 社外の相談先は画面に出さない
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
  assert.ok(seen[2].includes('開けません。') && seen[2].includes('議事録は残して、チェックの結果と録音を削除する'));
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

// 持ち主の頼み（2026-12-24）: 2つの消すボタンの違いと、議事録が消えないことを、字だけで分かるように
test('消すボタン: 1か所だけの会議には1つだけ。2か所あれば［この音声を削除する］も出る。どちらの問いも、議事録は残ると言う', T, async () => {
  const two = { ...ROW, id: 'cccccccccccccccc', marks: [MARK, { ...MARK, id: 'k2', atMs: 30 * MIN }] };
  const { l, s, card } = await open({ on: true, list: { ...LIST, rows: [ROW, two] }, returns: { hcDrop: () => ({ ok: true }) } });
  const dels = () => card().querySelectorAll('.hcdel').map(norm);
  await s.go(); await click(l, card().querySelectorAll('button').filter((b) => norm(b) === '開く')[0]);
  assert.deepStrictEqual(dels(), ['議事録は残して、チェックの結果と録音を削除する']);
  await click(l, btn(card(), '議事録は残して、チェックの結果と録音を削除する'));
  assert.match(s.asks.pop(), /議事録（.*）は残ります/);
  assert.deepStrictEqual(l.called('hcDrop').map((c) => c.args), [[ROW.id]]);
  await click(l, card().querySelectorAll('button').filter((b) => norm(b) === '開く')[1]);
  assert.deepStrictEqual(dels(), ['この音声を削除する', 'この音声を削除する', '議事録は残して、チェックの結果と録音を削除する']);
  await click(l, btn(card(), 'この音声を削除する'));
  assert.match(s.asks.pop(), /議事録は残ります/);
  assert.deepStrictEqual(l.called('hcDropMark').map((c) => c.args), [[{ id: two.id, markId: 'k1' }]]);
});

// 持ち主の指摘（2026-12-24）: 保存先を開いても、どれが音声か分からない（暗号なので、開いても鳴らない）
test('音声の聞き方と渡し方を画面で言い、この項目では［データ保存先を開く］を出さない。ほかの項目では出す', T, async () => {
  const { l, s, card } = await open({ on: true, list: LIST });
  const seen = () => !$(l, 'openDataBtn').classList.contains('set-miss');
  await s.go();
  for (const w of ['暗号', 'フォルダのファイルを開いても聞けません', '［開く］', '［再生］', '［相談用のファイルを作る］']) assert.ok(norm(card()).includes(w), w);
  assert.strictEqual(seen(), false);
  await click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'record'));
  assert.strictEqual(seen(), true);
  await s.go();
  assert.strictEqual(seen(), false);
  const none = await open({ on: true });
  await none.s.go();
  assert.ok(!norm(none.card()).includes('［再生］'));   // 残した物が無い間は言わない
});

test('題名に会議の日が入っていれば、日付を2回出さない。題名を付けた会議には日付を添える', T, async () => {
  const named = { ...ROW, id: 'bbbbbbbbbbbbbbbb', title: '定例' };   // 利用者が付け直した題名（D77）
  const { l, s, card } = await open({ on: true, list: { ...LIST, rows: [ROW, named] } });
  await s.go();
  assert.deepStrictEqual(card().querySelectorAll('.hcrow').map((r) => norm(r.children[0].children[0]).replace('●', '').trim()), [ROW.title, '2026/10/16 定例', '窓口の人', 'PC を替える時']);
  await click(l, btn(card(), '開く'));
  assert.ok(card().querySelectorAll('.schead').map(norm).includes(ROW.title));
});

test('［この音声を削除する］の問いは、録音がまだ残る会議では、そう言う', T, async () => {
  for (const [held, want] of [[false, /前後の音声を削除します.*議事録は残ります/], [true, /会議の録音と議事録は残ります/]]) {
    const { l, s, card } = await open({ on: true, confirm: false, list: { ...LIST, rows: [{ ...ROW, holds: true, marks: [{ ...MARK, held }, { ...MARK, id: 'k2', held }] }] } });
    await s.go(); await click(l, btn(card(), '開く')); await click(l, btn(card(), held ? 'この結果を削除する' : 'この音声を削除する'));
    assert.match(s.asks.pop(), want);
  }
});

test('［この音声を削除する］の問いは、音声の無い所では音声のことを、手で残した所では結果のことを言わない', T, async () => {
  for (const [own, name, want] of [
    [{ audio: false }, 'この結果を削除する', 'この結果を削除します。議事録は残ります。元には戻せません。'],
    [{ kind: '' }, 'この音声を削除する', '前後の音声を削除します。ほかの所と重なる音声と、議事録は残ります。元には戻せません。'],
  ]) {
    const { l, s, card } = await open({ on: true, confirm: false, list: { ...LIST, rows: [{ ...ROW, marks: [{ ...MARK, ...own }, { ...MARK, id: 'k2', ...own }] }] } });
    await s.go(); await click(l, btn(card(), '開く')); await click(l, btn(card(), name));
    assert.strictEqual(s.asks.pop(), want);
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
  await click(l, btn(card(), '残した所のほかの録音を削除する'));
  assert.deepStrictEqual(l.called('hcShrink').map((c) => c.args), [[ROW.id]]);
  await click(l, btn(card(), '議事録は残して、チェックの結果と録音を削除する'));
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

// ---------------------------------------------------------------- 自分でオンにした時だけ（計画 docs/plans/2026-12-25-hc-notice.md）
test('ひとりでには何も出ない。起動の後・窓に戻った時・設定を閉じた時・main の合図のどれでも', T, async () => {
  // tell・wait は 0.22.4 の main が返していた合図。前の画面なら、これで説明がひとりでに出る
  const old = { show: true, allowed: true, on: false, wait: true, tell: true, full: false, aiNote: '', pages: [] };
  const { l, s } = await open({ returns: { hcStatus: () => old, hcList: () => ({ ...LIST, ...old, rows: [] }) } });
  const shut = () => assert.strictEqual($(l, 'settingsModal').hidden, true);
  shut();
  l.focusWindow(); await l.drain(); shut();
  l.fire('onHcChanged'); await l.drain(); shut();
  await s.go(); await click(l, $(l, 'setClose')); l.focusWindow(); await l.drain(); shut();
  assert.deepStrictEqual(l.called('hcSetOn'), []);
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

test('確かめている間はボタンを押せず、その間に閉じても訳は左下に出る', T, async () => {
  let done; const { l, s, card } = await open({ returns: { hcSetOn: () => new Promise((ok) => { done = ok; }) } });
  await s.go();
  const sw = card().querySelector('#hcOn'); sw.checked = true; sw.dispatchEvent({ type: 'change', target: sw }); await l.drain();
  await click(l, btn(card(), 'OK'));
  assert.ok(card().querySelectorAll('button, input').every((b) => b.disabled));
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

const openResult = async (o) => {
  const x = await open({ on: true, pages: ['p1'], list: { ...LIST, rows: [{ ...ROW, marks: [MARK, { ...MARK, id: 'k2', by: 'hand', kind: '', audio: false }] }] }, ...o });
  await x.s.go();
  await click(x.l, btn(x.card(), '開く'));
  return x;
};
const CARD = { id: 'c1', name: '相談窓口', madeAt: Date.parse('2026-10-16T01:00:00Z'), no: 'ABCD-EFGH-JKLM-NPQR', use: 'desk' };
const PICKED = { ok: true, text: 'CARD-1', card: CARD };
const tick = (box, i = 0) => { const e = box.querySelectorAll('input').filter((x) => x.type === 'checkbox')[i]; e.checked = true; e.dispatchEvent({ type: 'change', target: e }); };
const toMore = async (x, label) => { await x.s.go(); await click(x.l, btn(x.card(), label)); };
const away = (l) => click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'record'));

test('相談用のファイル: 選んだ所・縮めた範囲・選んだ受け取り証だけを頼む。できたら結果に戻り、控える物は無い', T, async () => {
  let picked = PICKED;
  const x = await openResult({ returns: { hcPack: () => ({ ok: true, files: ['a.natsu-soudan'], bad: 2 }), hcCardPick: () => picked } });
  const { l, card } = x;
  await click(l, btn(card(), '相談用のファイルを作る'));
  await click(l, btn(card(), 'ファイルを作る'));
  assert.match(norm(card()), /入れる所を選んでください/);
  assert.strictEqual(card().querySelectorAll('input').filter((e) => e.type === 'checkbox').length, 2);
  tick(card());
  const sel = card().querySelectorAll('select')[0];
  sel.value = '60000'; sel.dispatchEvent({ type: 'change', target: sel });
  const words = () => card().querySelectorAll('.hcline').map((e) => (norm(e).includes('直します') ? '19 分' : '20 分'));
  assert.deepStrictEqual(words(), ['19 分', '20 分']);
  for (const [v, want] of [['30000', ['20 分']], ['60000', ['19 分', '20 分']]]) { sel.value = v; sel.dispatchEvent({ type: 'change', target: sel }); assert.deepStrictEqual(words(), want, '入る文だけを見せる'); }
  await click(l, btn(card(), 'ファイルを作る'));
  assert.match(norm(card()), /受け取り証を選んでください/);
  assert.strictEqual(l.called('hcPack').length, 0);
  await click(l, btn(card(), '受け取り証を選ぶ'));
  assert.deepStrictEqual(l.called('hcCardPick')[0].args, ['desk']);
  for (const w of ['相談窓口', '2026/10/16', CARD.no, '本人に聞いて確かめて']) assert.ok(norm(card()).includes(w), w);
  picked = { ok: false, error: '受け取り証のファイルではありません。' };
  await click(l, btn(card(), '受け取り証を選ぶ'));
  assert.ok(norm(card()).includes('受け取り証のファイルではありません。') && norm(card()).includes(CARD.no));
  picked = PICKED;
  await click(l, btn(card(), '受け取り証を選ぶ'));
  assert.strictEqual(card().querySelectorAll('.hcno').length, 1, '同じ物は1つ');
  picked = { ok: true, text: 'CARD-2', card: { ...CARD, no: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ' } };
  await click(l, btn(card(), '受け取り証を選ぶ'));
  await click(l, btn(card(), '外す'));
  picked = PICKED;
  await click(l, btn(card(), '受け取り証を選ぶ'));
  l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(card().querySelectorAll('input').filter((e) => e.type === 'checkbox')[0].checked, true, '知らせが来ても、選んだ物が消えない');
  await click(l, btn(card(), 'ファイルを作る'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(l.called('hcPack')[0].args[0])), { id: ROW.id, picks: [{ markId: 'k1', before: 60000, after: 300000 }], note: '', cards: ['CARD-2', 'CARD-1'] });
  const t = norm(card());
  for (const w of ['a.natsu-soudan を作りました', '口頭で知らせ', '2 か所', ROW.title]) assert.ok(t.includes(w), w);
  assert.ok(!t.includes('合い言葉'));
  assert.deepStrictEqual(l.errors, []);
});

test('相談用のファイル: 受け取り証は 5 つまで', T, async () => {
  let n = 0;
  const { l, card } = await openResult({ returns: { hcCardPick: () => { n += 1; return { ok: true, text: `C${n}`, card: { ...CARD, no: `N${n}` } }; } } });
  await click(l, btn(card(), '相談用のファイルを作る'));
  for (let i = 0; i < 5; i += 1) await click(l, btn(card(), '受け取り証を選ぶ'));
  assert.ok(!btn(card(), '受け取り証を選ぶ'));
  await click(l, btn(card(), '外す'));
  assert.ok(btn(card(), '受け取り証を選ぶ'));
});

test('相談用のファイル: やめた時は選んだまま。だめな時は訳を出し、選んだ物は消えない。途中で離れたら左下で知らせる', T, async () => {
  let r = { ok: false, error: '' };
  const { l, card } = await openResult({ returns: { hcPack: () => r, hcCardPick: () => PICKED } });
  await click(l, btn(card(), '相談用のファイルを作る'));
  tick(card());
  await click(l, btn(card(), '受け取り証を選ぶ'));
  await click(l, btn(card(), 'ファイルを作る'));
  assert.strictEqual(btn(card(), 'ファイルを作る').disabled, false);
  r = { ok: false, error: 'ファイルを書けませんでした。' };
  await click(l, btn(card(), 'ファイルを作る'));
  assert.match(norm(card()), /ファイルを書けませんでした。/);
  assert.strictEqual(card().querySelectorAll('input').find((e) => e.type === 'checkbox').checked, true);
  assert.ok(norm(card()).includes(CARD.no));
  let done;
  r = new Promise((ok) => { done = ok; });
  await click(l, btn(card(), 'ファイルを作る'));
  await away(l);
  done({ ok: true, files: ['a.natsu-soudan'], bad: 0 });
  await l.drain();
  assert.ok(norm(l.document.body).includes('a.natsu-soudan を作りました'));
});

test('窓口の人: 受け取り証を作る・書き出す・やめる。無いうちは、ファイルを開くボタンを出さない', T, async () => {
  const returns = { hcCardMake: () => ({ ok: true, card: CARD, file: 'u.natsu-uke' }), hcCardSave: () => ({ ok: true, file: 'v.natsu-uke' }), hcCardDrop: () => ({ ok: true }) };
  const x = await open({ returns });
  const { l, s, card } = x;
  await toMore(x, '窓口の人の画面へ');
  assert.ok(!btn(card(), '相談用のファイルを開く'));
  const name = () => card().querySelector('#hcDeskName');
  name().value = '相談窓口';
  l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(name().value, '相談窓口', '打っている間に消えない');
  s.list = { ...s.list, cards: [CARD] };
  await click(l, btn(card(), 'この PC の受け取り証を作る'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(l.called('hcCardMake')[0].args[0])), { use: 'desk', name: '相談窓口' });
  for (const w of ['u.natsu-uke に書き出しました', CARD.no, '相談窓口']) assert.ok(norm(card()).includes(w), w);
  assert.ok(btn(card(), '相談用のファイルを開く'));
  await click(l, btn(card(), 'ファイルに書き出す'));
  assert.deepStrictEqual(l.called('hcCardSave')[0].args, ['c1']);
  s.confirm = false;
  await click(l, btn(card(), 'この PC の受け取り証をやめる'));
  assert.strictEqual(l.called('hcCardDrop').length, 0);
  assert.match(s.asks.pop(), /二度と開けません/);
  s.confirm = true;
  await click(l, btn(card(), 'この PC の受け取り証をやめる'));
  assert.deepStrictEqual(l.called('hcCardDrop')[0].args, ['c1']);
  assert.deepStrictEqual(l.errors, []);
});

const CASE = { ok: true, file: 'x.natsu-soudan', madeAt: CARD.madeAt, note: '<b>一言</b>', terms: ['認定したものではありません。', 'だれが作ったかは、ファイルからは確かめられません。'], items: [
  { title: '<img src=x>', startedAt: ROW.startedAt, by: 'ai', kind: '種類', atMs: 20 * MIN, from: 19 * MIN, to: 21 * MIN, fullFrom: 15 * MIN, fullTo: 25 * MIN, cut: true, bad: 1, audio: true, lines: MARK.lines },   // 利用者が付け直した題名（D77）
  { title: '題', startedAt: ROW.startedAt, by: 'hand', kind: '', atMs: 5 * MIN, from: 0, to: 10 * MIN, fullFrom: 0, fullTo: 10 * MIN, cut: false, bad: 0, audio: false, lines: [] },   // 利用者が付け直した題名（D77）
] };
const openCase = async (o = {}) => {
  const x = await open({ list: { ...LIST, rows: [], cards: [CARD] }, returns: { hcCaseOpen: () => CASE, hcCasePlay: () => ({ ok: true, from: 0, to: 1000, bad: 0, wav: wavOf(16000) }), ...o } });
  await toMore(x, '窓口の人の画面へ');
  await click(x.l, btn(x.card(), '相談用のファイルを開く'));
  return x;
};
test('窓口の人: 届いたファイルの音声・文・日時・一言・断り書きを出す。中の字はタグとして働かない。離れると捨てる', T, async () => {
  const { l, s, card } = await openCase();
  const t = norm(card());
  for (const w of ['x.natsu-soudan', '<b>一言</b>', '<img src=x>', 'AI が挙げた候補・種類', '19:00〜21:00', '元の範囲は 15:00〜25:00', '1 か所', '<b>向いてない</b>', '本人が手で残した所', 'この所の音声はありません', '認定したものではありません', 'ファイルからは確かめられません']) assert.ok(t.includes(w), w);
  assert.deepStrictEqual([card().querySelectorAll('img').length, card().querySelectorAll('b').length], [0, 0]);
  l.fire('onHcChanged'); await l.drain();
  assert.ok(norm(card()).includes('x.natsu-soudan'), '知らせが来ても閉じない');
  await click(l, btn(card(), '再生'));
  assert.deepStrictEqual([l.called('hcCasePlay').map((c) => c.args), l.called('hcPlay').length], [[[0]], 0]);
  await click(l, btn(card(), '‹ 閉じる'));
  assert.strictEqual(l.called('hcCaseClose').length, 1);
  assert.ok(!norm(card()).includes('<img') && btn(card(), '相談用のファイルを開く'));
  for (const leave of [() => away(l), () => click(l, $(l, 'setClose')), async () => { Object.assign(s, { show: false, allowed: false }); l.fire('onHcChanged'); await l.drain(); }]) {
    await toMore({ s, l, card }, '窓口の人の画面へ');
    await click(l, btn(card(), '相談用のファイルを開く'));
    const before = l.called('hcCaseClose').length;
    await leave();
    assert.strictEqual(l.called('hcCaseClose').length, before + 1);
    assert.ok(!norm(card()).includes('x.natsu-soudan'));
  }
  assert.deepStrictEqual(l.errors, []);
});

test('窓口の人: 開くのを待つ間に離れたら、見せずに閉じる。録音が始まったら、開いているファイルを閉じる', T, async () => {
  let done;
  const a = await openCase({ hcCaseOpen: () => new Promise((ok) => { done = ok; }) });
  await away(a.l);
  done(CASE); await a.l.drain();
  assert.strictEqual(a.l.called('hcCaseClose').length, 1);
  assert.ok(!norm(a.card()).includes('x.natsu-soudan'));
  const b = await openCase();
  b.l.fire('onMeetingUpdate', { active: true, startedAt: Date.now() }); await b.l.drain();
  assert.strictEqual(b.l.called('hcCaseClose').length, 1);
  assert.ok(!norm(b.card()).includes('<img') && norm(b.card()).includes('録音が始まったので'));
});

test('PC を替える時: 新しい PC で受け取り証を作り、前の PC で番号を見てから移すファイルを作り、新しい PC で読み込む', T, async () => {
  const returns = { hcCardMake: () => ({ ok: true, card: CARD, file: 'n.natsu-uke' }), hcCardPick: () => PICKED,
    hcMoveOut: () => ({ ok: true, files: ['m.natsu-hc'], left: 1, bad: 3, keys: 1, lostKeys: 0 }), hcMoveIn: () => ({ ok: true, added: 2, same: 1, keys: [CARD] }) };
  const b = await open({ returns });
  await toMore(b, '移す画面へ');
  assert.ok(!btn(b.card(), '新しい PC の受け取り証を選ぶ') && b.card().querySelector('#hcMovePass') === null, '移す物が無い PC では、受け取る側だけ。合い言葉は聞かない');
  b.s.list = { ...b.s.list, moveCards: [CARD] };
  await click(b.l, btn(b.card(), 'この PC の受け取り証を作る'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(b.l.called('hcCardMake')[0].args[0])), { use: 'move' });
  for (const w of ['n.natsu-uke に書き出しました', CARD.no]) assert.ok(norm(b.card()).includes(w), w);
  const a = await open({ on: true, list: LIST, returns });
  await toMore(a, '移す画面へ');
  assert.ok(!btn(a.card(), '移すファイルを作る'));
  await click(a.l, btn(a.card(), '新しい PC の受け取り証を選ぶ'));
  assert.deepStrictEqual(a.l.called('hcCardPick')[0].args, ['move']);
  assert.ok(norm(a.card()).includes(CARD.no));
  await click(a.l, btn(a.card(), '移すファイルを作る'));
  assert.deepStrictEqual(a.l.called('hcMoveOut')[0].args, ['CARD-1']);
  for (const w of ['m.natsu-hc を作りました', '開けない 1 つの会議', '読めなかった音声が 3 か所', 'もう一度作って', '窓口の人の受け取り証も']) assert.ok(norm(a.card()).includes(w), w);
  await click(b.l, btn(b.card(), '読み込む'));
  assert.deepStrictEqual(b.l.called('hcMoveIn')[0].args, [undefined]);
  for (const w of ['2 つの会議を読み込みました', '1 つの会議は、もう', '受け取り証を 1 つ']) assert.ok(norm(b.card()).includes(w), w);
  // 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md の決めたこと 4）: すり替えられた物に気づけるように、入った受け取り証の名前と番号を出す
  const say = b.card().querySelectorAll('.hcmsg').map(norm).join('');
  for (const w of [`「${CARD.name}」${CARD.no}`, '前の PC の窓口の人の画面と同じ番号か確かめてから配ってください', 'その受け取り証をやめてください']) assert.ok(say.includes(w), `${w}: ${say}`);
  assert.deepStrictEqual([a.l.errors, b.l.errors], [[], []]);
});

test('PC を替える時: 前の版の移すファイルを選んだ時だけ、合い言葉を聞く', T, async () => {
  let r = { ok: false, error: '', needPass: true };
  const x = await open({ returns: { hcMoveIn: () => r } });
  const { l, card } = x;
  const pass = () => card().querySelector('#hcMovePass');
  await toMore(x, '移す画面へ');
  await click(l, btn(card(), '読み込む'));
  assert.match(norm(card()), /前の版の NaTsu で作ったファイル/);
  pass().value = 'abcd';
  l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(pass().value, 'abcd', '打っている間に消えない');
  r = { ok: false, error: '開けませんでした。合い言葉を確かめてください。', needPass: true };
  await click(l, btn(card(), '読み込む'));
  assert.deepStrictEqual(l.called('hcMoveIn').pop().args, ['abcd']);
  assert.ok(pass() && norm(card()).includes('合い言葉を確かめて'));
  r = { ok: true, added: 1, same: 0, keys: [] };
  await click(l, btn(card(), '読み込む'));
  assert.ok(pass() === null && norm(card()).includes('1 つの会議を読み込みました'));
});

test('使えなくなって、残した物も無くなったら、起動し直さなくても項目・始める前の1文が消える。また使えるようになれば戻る', T, async () => {
  const { l, s } = await open({ on: true, full: true });
  const card = () => l.document.querySelector('#hcCard');   // 台の getElementById は、外した部品も返す
  await s.go();
  assert.ok(card() !== null);
  Object.assign(s, { show: false, allowed: false, on: false, full: false }); l.fire('onHcChanged'); await l.drain();
  assert.ok(card() === null);
  const nav = () => l.document.querySelectorAll('.setnav-item').filter((b) => b.dataset.sec === 'hc').length;
  assert.strictEqual(nav(), 0);
  assert.notStrictEqual(norm($(l, 'setTitle')), 'ハラスメントチェック');
  for (const el of l.document.body.children.filter((e) => e.tagName !== 'script')) assert.ok(!norm(el).includes('ハラスメントチェック') && !norm(el).includes('読み終えるまでこの PC に'));
  Object.assign(s, { show: true, allowed: true, on: true, full: true }); l.fire('onHcChanged'); await l.drain();
  assert.strictEqual(nav(), 1);
  // 残した物があれば、聞く・消すだけが残る（スイッチは無い）
  Object.assign(s, { allowed: false, full: false, list: LIST }); l.fire('onHcChanged'); await l.drain();
  await click(l, l.document.querySelectorAll('.setnav-item').find((b) => b.dataset.sec === 'hc'));
  assert.ok(card().querySelector('#hcOn') === null && btn(card(), '開く'));
});

test('この項目を開いている間も、Tab は見えている部品だけを回る（隠した［データ保存先を開く］で止まらない）', T, async () => {
  const { l, s } = await open({ on: true, list: LIST });
  await s.go();
  $(l, 'setSearch').focus();
  l.key({ key: 'Tab', shiftKey: true }, $(l, 'setSearch')); await l.drain();
  assert.ok(l.document.activeElement.id !== 'openDataBtn' && l.document.activeElement.id !== 'setSearch', l.document.activeElement.id);
});
