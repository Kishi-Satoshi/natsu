/*
 * attendees.app.test.js — 出席者の欄（計画 docs/plans/2026-12-28-attendees.md の決めたこと 1〜11・15）。最小 DOM の上で app.html の <script> を本当に走らせる
 * 社名と氏名はどれも作り物
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { realApp } = require('./helpers/realapp');
const { titleAt } = require('./helpers/titles');
const lib = require('../src/mainlib');
const M = require('../src/memoTypes');
const AT = require('../src/attendees');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 5000 };
const DAY = '2026-12-28T01:00:00.000Z';
const T1 = titleAt(DAY);
const ATT = { v: 1, them: [{ company: '見本商事', people: ['山田 太郎'] }], us: ['鈴木 一郎'] };
const copy = (v) => JSON.parse(JSON.stringify(v));
const META = { meetingTypes: () => lib.typesForView(), memoTypes: () => M.listMemoTypes() };
const $ = (l, id) => l.byId.get(id);
const LIVE = (o = {}) => ({ active: true, startedAt: Date.parse(DAY), segments: [], pauses: [], cloud: true, memo: '', stt: { route: 'cloud', lastTextAt: null, segSec: 15, problem: null }, attendKeys: ['pm1', 'r5'], ...o });

/** 画面と、覚えた呼び出し。kept は main の代わり */
async function boot(o = {}) {
  const sent = [];
  const kept = o.kept || {};
  const pages = o.pages || {};
  const l = await load(APP, { returns: {
    ...META, meetingSetMemo: () => true,
    attendGet: () => copy(kept.now || null),
    attendSet: (a) => { sent.push(copy(a)); return { ok: true }; },
    pagesSearch: () => Object.values(pages).map(({ page }) => ({ id: page.id, title: page.title, date: page.date, durationSec: 1, hasSummary: false, meetingType: '' })),
    pageGet: (id) => copy(pages[id]),
    pageSetAttendees: (id, v, rest) => { sent.push(copy([id, v, rest === undefined ? null : rest])); return {}; },
    pageSetTitle: (id, title) => { sent.push(['title', id, title]); return { ok: true }; },
    ...o.returns,
  } });
  await l.drain();
  l.sent = sent;
  return l;
}
const box = (l) => $(l, 'pAtt');
const inputs = (l) => box(l).querySelectorAll('input');
const field = (l, label, n = 0) => inputs(l).filter((i) => i.getAttribute('aria-label') === label)[n];
const THEM = '相手方の氏名'; const US = '当社側の氏名'; const CO = '相手方の社名';
const chips = (l) => box(l).querySelectorAll('.attc').map((c) => [c.dataset.side, c.querySelector('.attn').textContent]);
const type = (i, text) => { i.focus(); i.value = text; i.dispatchEvent({ type: 'input' }); };
const key = (i, k, o = {}) => { let stopped = false; i.dispatchEvent({ type: 'keydown', key: k, preventDefault() { stopped = true; }, ...o }); return stopped; };
const enter = (i, text) => { type(i, text); key(i, 'Enter'); };
const paste = (i, text) => i.dispatchEvent({ type: 'paste', clipboardData: { getData: () => text } });
const msg = (l) => box(l).querySelector('.attmsg').textContent;
const press = async (l, el) => { el.dispatchEvent({ type: 'click' }); await l.drain(); };
const live = async (o) => { const l = await boot(o); l.fire('onMeetingUpdate', LIVE()); await l.drain(120); return l; };
const page = (o = {}, more = {}) => ({ page: { id: 'p1', title: T1, date: '2026-12-28', createdAt: DAY, durationSec: 1, blocks: [], memo: '', ...o }, segments: [], ...more });
const openPage = async (l, i = 0) => press(l, $(l, 'plist').querySelectorAll('.pitem')[i]);

test('Enter で氏名が1つのブロックになり、続けて打てる。変換を決める Enter と空の Enter では入らない。社名の Enter は氏名の欄へ', T, async () => {
  const l = await live();
  assert.strictEqual(box(l).hidden, false);
  enter(field(l, CO), '見本商事');
  assert.ok(l.document.activeElement === field(l, THEM));
  enter(field(l, THEM), '山田 太郎');
  assert.strictEqual(field(l, THEM).value, '');
  const nm = field(l, THEM);
  type(nm, 'さとう'); key(nm, 'Enter', { isComposing: true }); key(nm, 'Enter', { keyCode: 229 });
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎']]);
  enter(nm, '佐藤 花子'); enter(nm, '  ');
  enter(field(l, US), '鈴木 一郎');
  await l.drain();
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['them', '佐藤 花子'], ['us', '鈴木 一郎']]);
  assert.deepStrictEqual(l.sent.at(-1), { key: 'pm1', v: { v: 1, them: [{ company: '見本商事', people: ['山田 太郎', '佐藤 花子'] }], us: ['鈴木 一郎'] }, pending: { them: [''], us: '' } });
});

test('打ちかけの字は main へ送り、離れるとブロックになる。変換の途中の字は送らない', T, async () => {
  const l = await live();
  const nm = field(l, THEM);
  type(nm, '山田');
  assert.deepStrictEqual(l.sent.at(-1).pending, { them: ['山田'], us: '' });
  const n = l.sent.length;
  nm.value = '山田た'; nm.dispatchEvent({ type: 'input', isComposing: true });
  assert.strictEqual(l.sent.length, n);
  nm.value = '山田太郎'; nm.dispatchEvent({ type: 'compositionend' });
  assert.deepStrictEqual(l.sent.at(-1).pending.them, ['山田太郎']);
  nm.dispatchEvent({ type: 'blur' });
  assert.deepStrictEqual([chips(l), l.sent.at(-1).pending.them], [[['them', '山田太郎']], ['']]);
});

test('× で外す・空の欄の Backspace で最後の氏名が欄に戻る・Ctrl+Z で戻す', T, async () => {
  const l = await live({ kept: { now: { key: 'pm1', v: ATT, pending: { them: ['田中'], us: '' } } } });
  assert.deepStrictEqual([chips(l), field(l, CO).value, field(l, THEM).value], [[['them', '山田 太郎'], ['us', '鈴木 一郎']], '見本商事', '田中'], 'main が持つ字を戻す');
  const nm = field(l, US);
  type(nm, '高'); assert.strictEqual(key(nm, 'Backspace'), false);
  type(nm, ''); assert.strictEqual(key(nm, 'Backspace', { isComposing: true }), false);
  assert.strictEqual(key(nm, 'Backspace', { repeat: true }), false, '押し続けでは外れない');
  assert.strictEqual(key(nm, 'Backspace'), true);
  assert.deepStrictEqual([nm.value, chips(l).length], ['鈴木 一郎', 1]);
  key(nm, 'Enter');
  const x = box(l).querySelectorAll('.attc button')[0];
  assert.strictEqual(x.getAttribute('aria-label'), '山田 太郎を外す');
  await press(l, x);
  assert.deepStrictEqual(chips(l), [['them', '田中'], ['us', '鈴木 一郎']], '打ちかけは先にブロックにする');
  box(l).dispatchEvent({ type: 'keydown', key: 'z', code: 'KeyZ', ctrlKey: true });
  await l.drain();
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['them', '田中'], ['us', '鈴木 一郎']]);
  assert.deepStrictEqual(l.sent.at(-1).v.them[0].people, ['山田 太郎', '田中']);
});

test('録音中の Ctrl+Z は、後から打った社名だけを先に戻す', T, async () => {
  const l = await live();
  enter(field(l, US), '鈴木 一郎');
  const co = field(l, CO); co.focus();
  for (const s of ['見', '見本', '見本商事']) type(co, s);
  co.dispatchEvent({ type: 'blur' });
  box(l).dispatchEvent({ type: 'keydown', key: 'z', code: 'KeyZ', ctrlKey: true });
  await l.drain();
  assert.deepStrictEqual([field(l, CO).value, chips(l)], ['', [['us', '鈴木 一郎']]]);
});

test('読む間に録音が始まっても、録音の前に入れた出席者を出す', T, async () => {
  const l = await live({ kept: { now: { key: 'pm9', keys: ['pm9', 'pm1'], v: ATT, pending: null } } });
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['us', '鈴木 一郎']]);
});

test('保存した議事録: 直す前に読まれたページが遅れて届いても、足した人が消えない。後のページは受ける', T, async () => {
  const pages = { p1: page({ attendees: ATT, rev: 1 }) };
  const l = await boot({ pages, returns: { pageSetAttendees: () => ({ rev: 3 }) } });
  await openPage(l, 0);
  enter(field(l, US), '田中');
  l.fire('onPageUpdated', copy(pages.p1));   // 答えを待つ間
  await l.drain();
  l.fire('onPageUpdated', page({ attendees: ATT, rev: 2 })); await l.drain();
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['us', '鈴木 一郎'], ['us', '田中']]);
  l.fire('onPageUpdated', page({ attendees: ATT, rev: 4 })); await l.drain();
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['us', '鈴木 一郎']]);
});

test('貼った字は「、」と改行で分ける。空白では分けない。使えない字と上限を越えた人は、欄に残して一言出す', T, async () => {
  const l = await live();
  paste(field(l, THEM), '山田 太郎\n佐藤、伊藤,山田 太郎');
  assert.deepStrictEqual(chips(l).map((c) => c[1]), ['山田 太郎', '佐藤', '伊藤']);
  const long = 'あ'.repeat(51);
  enter(field(l, US), `鈴木、${long}`);
  assert.deepStrictEqual([field(l, US).value, msg(l)], [long, '50 字までの、改行の無い字で入れてください']);
  enter(field(l, US), Array.from({ length: 28 }, (_, i) => `人${i}`).join('、'));
  assert.deepStrictEqual([chips(l).length, field(l, US).value, msg(l)], [30, '人26、人27', '出席者は 30 人までです']);
  type(field(l, CO), long);
  assert.strictEqual(msg(l), '50 字までの、改行の無い字で入れてください');
  assert.ok(l.sent.every((s) => AT.clean(s.v, { keep: true })), '照らしに外れる形を main へ送った');
});

test('会社は 5 社まで足せる。空の会社の行があれば、そこへ移る', T, async () => {
  const l = await live();
  const add = () => box(l).querySelectorAll('.attadd')[0];
  await press(l, add());
  assert.strictEqual(inputs(l).length, 3);
  for (let i = 0; i < 5; i++) { enter(field(l, CO, i), `会社${i}`); await press(l, add()); }
  assert.strictEqual(inputs(l).filter((x) => x.getAttribute('aria-label') === CO).length, 5);
  assert.strictEqual(msg(l), '相手方の会社は 5 社までです');
});

test('区間が届いても・録音の前から録音に替わっても、欄を作り直さない。次の会議は空から始まり、前の会議の印では送らない', T, async () => {
  const PREP = { active: false, finalizing: false, segments: [], cloud: true, prep: { memo: '', meetingType: null }, attendKeys: ['r5'] };
  let now = PREP;
  const l = await boot({ returns: { meetingPrepare: () => ({ ok: true }), meetingStatus: () => copy(now) } });
  await press(l, $(l, 'mtToggleBtn'));
  const nm = field(l, THEM);
  type(nm, '山田');
  now = LIVE();
  l.fire('onMeetingUpdate', LIVE()); await l.drain(120);
  l.fire('onMeetingUpdate', LIVE({ segments: [{ id: 's1', atMs: 0, durationMs: 1, text: 'あ' }] })); await l.drain(120);
  assert.ok(nm === field(l, THEM) && nm.value === '山田');
  key(nm, 'Enter');
  assert.strictEqual(l.sent.at(-1).key, 'r5');
  l.fire('onMeetingUpdate', { active: false, finalizing: false, segments: [], pauses: [] }); await l.drain(120);
  l.fire('onMeetingUpdate', LIVE({ attendKeys: ['pm2'], startedAt: Date.parse(DAY) + 1 })); await l.drain(120);
  assert.deepStrictEqual(chips(l), []);
  enter(field(l, US), '鈴木');
  assert.deepStrictEqual([l.sent.at(-1).key, l.sent.at(-1).v.them], ['pm2', [{ company: '', people: [] }]]);
});

test('録音の前のページを閉じるとき、出席者が入っていれば確かめる', T, async () => {
  const asked = [];
  const l = await boot({ returns: { meetingPrepare: () => ({ ok: true }), meetingStatus: () => ({ active: false, finalizing: false, segments: [], cloud: true, prep: { memo: '', meetingType: null }, attendKeys: ['r5'] }) } });
  l.window.confirm = (t) => { asked.push(t); return false; };
  await press(l, $(l, 'mtToggleBtn'));
  enter(field(l, THEM), '山田');
  await press(l, $(l, 'tabbar').querySelector('.tabitem .tx') || $(l, 'tabbar').querySelector('.tabitem button'));
  assert.deepStrictEqual(asked, ['この議事録はまだ録音していません。書いたメモと出席者は残りません。閉じますか？']);
});

test('保存した議事録: 誰も居なくても、始める画面と同じ欄を出す。「そのほか」の人に側を付けると移る。同じ値の描き直しでは欄を作り直さない', T, async () => {
  const pages = { p1: page(), p2: page({ id: 'p2', attendees: ATT, cells: { c3: ['高橋 健'] } }, { people: true }) };
  const l = await boot({ pages });
  await openPage(l, 0);
  // D256 で意図して変えた: 誰も居なくても、会議を始める画面と同じ欄を初めから出す。フォーカスは動かさない
  assert.deepStrictEqual([inputs(l).map((i) => i.placeholder), chips(l), inputs(l).includes(l.document.activeElement)], [['社名', '氏名を入れて Enter', '氏名を入れて Enter'], [], false]);
  await openPage(l, 1); await openPage(l, 0); await l.drain();
  assert.strictEqual(l.sent.length, 0, '開いて何もせずに離れただけで、保存した');
  enter(field(l, US), '鈴木');
  await l.drain();
  assert.deepStrictEqual(l.sent.at(-1), ['p1', { v: 1, them: [], us: ['鈴木'] }, null], '「参加者」の列の無い議事録では、列の値を送らない');
  await openPage(l, 1);
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['us', '鈴木 一郎'], ['', '高橋 健']]);
  const nm = field(l, THEM);
  type(nm, '高橋 健');
  l.fire('onPageUpdated', copy(pages.p2)); await l.drain();
  assert.ok(nm === field(l, THEM) && nm.value === '高橋 健', '要約が届いても、打ちかけが残る');
  key(nm, 'Enter'); await l.drain();
  assert.deepStrictEqual(chips(l), [['them', '山田 太郎'], ['them', '高橋 健'], ['us', '鈴木 一郎']]);
  assert.deepStrictEqual(l.sent.at(-1), ['p2', { v: 1, them: [{ company: '見本商事', people: ['山田 太郎', '高橋 健'] }], us: ['鈴木 一郎'] }, []]);
  type(nm, '田中');
  await openPage(l, 0);
  assert.deepStrictEqual(l.sent.at(-1)[1].them[0].people, ['山田 太郎', '高橋 健', '田中'], 'ほかのページへ移るときも、打ちかけを残す');
  assert.strictEqual(l.sent.at(-1)[0], 'p2');
});

test('白紙のページとデータベースには出さない。［コピー］の頭に出席者の行', T, async () => {
  let text = '';
  const pages = { p1: page({ attendees: ATT, cells: { c3: ['高橋'] } }, { people: true }), p2: page({ id: 'p2', kind: 'blank', blocks: [] }) };
  const l = await boot({ pages, returns: { copy: (t) => { text = t; return true; } } });
  await openPage(l, 0);
  $(l, 'paneBtnNote').dispatchEvent({ type: 'click' });
  await press(l, $(l, 'pMenu').children.find((b) => b.textContent === 'コピー'));
  assert.ok(text.startsWith(AT.lines(ATT, ['高橋']).join('\n')), text);
  await openPage(l, 1);
  assert.strictEqual(box(l).hidden, true);
});

test('要約が付けた題名は、開いているページ・タブ・裏のタブに出る。人が直した題名と打ちかけの題名は残る', T, async () => {
  const T2 = '見本商事　在庫の提案';
  const pages = { p1: page(), p2: page({ id: 'p2' }) };
  const up = (id, title) => { pages[id] = page({ id, title, autoTitle: title }); return copy(pages[id]); };
  const l = await boot({ pages });
  const tabs = () => $(l, 'tabbar').querySelectorAll('.tabitem').map((t) => t.querySelector('.tt').textContent);
  await openPage(l, 0); await openPage(l, 1);
  l.fire('onPageUpdated', up('p2', T2)); l.fire('onPageUpdated', up('p1', '裏の題名')); await l.drain();
  assert.strictEqual($(l, 'pTitle').textContent, T2);
  assert.deepStrictEqual(tabs(), ['裏の題名', T2]);
  $(l, 'pTitle').textContent = '人の題名';
  l.fire('onPageUpdated', up('p2', '見本商事　ほか')); await l.drain();
  assert.strictEqual($(l, 'pTitle').textContent, '人の題名');
  assert.deepStrictEqual(l.sent.filter((s) => s[0] === 'title'), [['title', 'p2', '人の題名']]);
  l.fire('onPageUpdated', up('p2', '見本商事　ほか')); await l.drain();
  assert.strictEqual($(l, 'pTitle').textContent, '人の題名', '確定した後に古い題名が届いても残る');
});

test('一覧の「参加者」の窓: 相手方と当社側の人は押せず、直す場所の一言が出る。分からない人は外せる', T, async () => {
  const l = await realApp({ before: (call) => {
    call('meeting.finalize', { pageId: 'pa1', page: { title: T1, date: '2026-12-28', createdAt: DAY, blocks: [], attendees: ATT }, segments: [] }, 'main');
    const M1 = call('minutes.gather', { first: true }, 'main').db;
    call('row.setCell', { db: M1, id: 'pa1', col: 'c3', value: ['山田 太郎', '鈴木 一郎', '高橋 健'] });
    return { M1 };
  } });
  try {
    l.fire('onPageOpen', l.made.M1); await l.drain(300);
    const db = $(l, 'pDb');
    const cell = () => db.querySelectorAll('.dbrow')[0].querySelectorAll('.dbcell').find((c) => c.dataset.col === 'c3');
    for (const ms of [40, 80]) { cell().dispatchEvent({ type: 'click' }); await l.drain(ms); }
    const opt = (name) => db.querySelectorAll('.dbpicklist .dbopt').find((b) => b.textContent === name);
    assert.ok(db.querySelector('.dbpicklist').textContent.includes('会議のページで直せます'));
    assert.deepStrictEqual(['山田 太郎', '鈴木 一郎', '高橋 健'].map((x) => opt(x).getAttribute('aria-disabled')), ['true', 'true', null]);
    for (const x of ['山田 太郎', '高橋 健']) { opt(x).dispatchEvent({ type: 'click' }); await l.drain(200); }
    assert.deepStrictEqual(l.call('page.get', { id: 'pa1' }).page.cells.c3 || [], []);
    assert.deepStrictEqual(l.call('page.get', { id: 'pa1' }).page.attendees, ATT);
  } finally { l.done(); }
});
