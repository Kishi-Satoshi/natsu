/*
 * iconcolor.app.test.js — ページのアイコンの色と会議の種類のアイコン（計画 docs/plans/2026-12-26-icon-color.md）の画面。
 *  IC-D: iconEl の色・IC-P: 選びの窓（色の丸・リセット・続けて押したとき・断られたとき）・IC-T: 種類のアイコンが出る所
 * 最小 DOM（helpers/simrun.js）で app.html の <script> を本当に走らせ、DB の命令は一時の DB に本当に通す（helpers/realapp.js）。
 * 白紙のページとデータベースの題名は作った物（D77 の外）、会議の題名は helpers/titles の日付の形。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realApp } = require('./helpers/realapp');
const { titleAt } = require('./helpers/titles');
const { pickType } = require('./helpers/typepick');
const { typesForView } = require('../src/mainlib');
const M = require('../src/memoTypes');
const P = require('../src/pageIcons');

const T = { timeout: 60000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const $ = (l, id) => l.document.getElementById(id);
const DOC = 'ic:certification_with_seal';
const iconOf = (el) => { const g = el && (el.classList.contains('pgi') ? el : el.querySelector('.pgi')); return g ? g.getAttribute('data-icon') : null; };
const open = async (l, id) => { l.fire('onPageOpen', id); await l.drain(120); };
const click = async (l, el, ms = 120) => { el.dispatchEvent({ type: 'click' }); await l.drain(ms); };
const sideRow = (l, id) => $(l, 'plist').querySelectorAll('.pitem').find((r) => r.dataset.pid === id);
const tabOf = (l, key) => $(l, 'tabbar').querySelectorAll('.tabitem').find((t) => t.dataset.key === key);
const opts = (l) => $(l, 'iconList').querySelectorAll('.icopt');
const opt = (l, v) => opts(l).find((b) => b.dataset.e === v);
const dots = (l) => $(l, 'iconColors').querySelectorAll('.icdot');
const dot = (l, key) => dots(l).find((b) => b.dataset.key === key);
const chosen = (l) => dots(l).filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.dataset.key);
const sent = (l) => l.called('pageSetIcon').map((c) => c.args);
const recents = (l) => l.called('uiSave').map((c) => c.args[0]).filter((x) => x && x.emojiRecent).map((x) => x.emojiRecent);
const saved = (l, id) => l.call('pages.list', {}).find((p) => p.id === id).icon;
const blank = (icon) => ({ before: (call) => { const id = call('page.create', {}).id; if (icon) call('page.setIcon', { id, icon }); return { id, other: call('page.create', {}).id }; } });
async function withApp(o, fn) {
  const l = await realApp(o);
  try { await fn(l, l.made); assert.deepStrictEqual(l.errors.map(fmt), []); } finally { l.done(); }
}

// ---------------------------------------------------------------- IC-D
test('IC-D: 色の付いたアイコンは、サイドバー・タブ・パンくず・頭のどこでも同じ値と色（色は外側の data-color・線は currentColor）。色を変えても絵は同じ形。線の太さは大きさで変わる', T, () => withApp(blank('ic:star:teal'), async (l, { id }) => {
  await open(l, id);
  const all = [$(l, 'pIcon'), $(l, 'crumb').querySelector('.ci'), tabOf(l, `page:${id}`).querySelector('.ti'), sideRow(l, id).querySelector('.pi')].map((e) => (e.classList.contains('pgi') ? e : e.querySelector('.pgi')));
  for (const g of all) {
    assert.deepStrictEqual([g.getAttribute('data-icon'), g.getAttribute('data-color'), g.textContent], ['ic:star:teal', 'teal', '']);
    assert.deepStrictEqual([g.querySelector('svg').getAttribute('stroke'), g.querySelector('svg').getAttribute('fill')], ['currentColor', 'none']);
  }
  assert.deepStrictEqual(all.map((g) => g.querySelector('svg').getAttribute('stroke-width')), ['1.5', '2', '2', '2']);
  const shape = (g) => g.querySelector('svg').children.map((x) => [x.tagName, x.getAttribute('d')]);
  const before = shape(all[0]);
  await click(l, $(l, 'pIcon'));
  assert.strictEqual(opt(l, 'ic:star').querySelector('svg').getAttribute('stroke-width'), '1.75');
  await click(l, dot(l, 'red'));
  const g = $(l, 'pIcon').querySelector('.pgi');
  assert.deepStrictEqual([g.getAttribute('data-color'), shape(g)], ['red', before]);
}));

// ---------------------------------------------------------------- IC-P
test('IC-P: 窓は 探す欄・並び・色の丸 10 個（radiogroup の button・名前つき）・［アイコンと色をリセット］。絵文字とタブは無い。保存した色が選ばれ、並びはその色・今のアイコンに印', T, () => withApp(blank('ic:star:teal'), async (l, { id }) => {
  await open(l, id);
  await click(l, $(l, 'pIcon'));
  assert.ok(!$(l, 'iconPop').querySelector('[role="tab"]'), 'タブが残っている');
  assert.ok(opts(l).every((b) => P.isPageIconValue(b.dataset.e) && P.iconParts(b.dataset.e)), '絵文字が並ぶ');
  assert.deepStrictEqual([$(l, 'iconColors').getAttribute('role'), $(l, 'iconColors').getAttribute('aria-label'), $(l, 'iconClear').textContent], ['radiogroup', 'アイコンの色', 'アイコンと色をリセット']);
  assert.deepStrictEqual(dots(l).map((b) => [b.tagName.toLowerCase(), b.getAttribute('role'), b.dataset.key, b.title, b.getAttribute('aria-label')]), P.ICON_COLORS.map((c) => ['button', 'radio', c.key, c.label, c.label]));
  assert.deepStrictEqual([chosen(l), $(l, 'iconList').getAttribute('data-color')], [['teal'], 'teal']);
  assert.deepStrictEqual(opts(l).filter((b) => b.classList.contains('on')).map((b) => b.dataset.e), ['ic:star']);
  assert.deepStrictEqual(opts(l).filter((b) => !P.iconNameOf(b.dataset.e) || b.title !== P.iconNameOf(b.dataset.e) || b.getAttribute('aria-label') !== b.title).map((b) => b.dataset.e), [], '並びのボタンの名前が日本語の名前でない');
}));

test('IC-P: 色を押すとすぐ付いて窓は開いたまま（フォーカスは丸に残る）→ アイコンを押すとその色で付いて閉じる。最近使ったものは、アイコンを押したときだけ、色を外した値で覚える', T, () => withApp(blank(), async (l, { id }) => {
  await open(l, id);
  await click(l, $(l, 'pIcon'));
  assert.deepStrictEqual(chosen(l), [''], '選んでいないページの初めは［色なし］');
  dot(l, 'red').focus();
  await click(l, dot(l, 'red'));
  assert.deepStrictEqual([sent(l), $(l, 'iconPop').hidden, iconOf($(l, 'pIcon')), iconOf(sideRow(l, id).querySelector('.pi'))], [[[id, `${DOC}:red`]], false, `${DOC}:red`, `${DOC}:red`], '既定の絵に色が付かない');
  assert.ok(l.document.activeElement === dot(l, 'red'), 'フォーカスが丸に残らない');
  assert.deepStrictEqual([chosen(l), $(l, 'iconList').getAttribute('data-color'), recents(l)], [['red'], 'red', []]);
  await click(l, opt(l, 'ic:star'));
  assert.deepStrictEqual([sent(l).at(-1), $(l, 'iconPop').hidden, saved(l, id), recents(l)], [[id, 'ic:star:red'], true, 'ic:star:red', [['ic:star']]]);
  assert.ok(l.document.activeElement === $(l, 'pIcon'));
  // 色違いで選んでも、最近使ったものは1つ
  await click(l, $(l, 'pIcon'));
  await click(l, dot(l, 'blue'));
  await click(l, opt(l, 'ic:star'));
  assert.deepStrictEqual([saved(l, id), recents(l).at(-1)], ['ic:star:blue', ['ic:star']]);
}));

test('IC-P: ［色なし］は色だけを外す（残る絵が既定と同じなら値を消す）。色の無い値では何も送らない。リセットは既定に戻して閉じる', T, () => withApp(blank('ic:star:red'), async (l, { id }) => {
  await open(l, id);
  await click(l, $(l, 'pIcon'));
  await click(l, dot(l, ''));
  assert.deepStrictEqual([sent(l), $(l, 'iconList').getAttribute('data-color')], [[[id, 'ic:star']], null]);
  await click(l, dot(l, ''));
  assert.strictEqual(sent(l).length, 1, '色の無い値でまた送った');
  await click(l, opt(l, DOC));
  await click(l, $(l, 'pIcon'));
  const n = sent(l).length;
  await click(l, dot(l, ''));
  assert.deepStrictEqual([sent(l).length, saved(l, id)], [n, DOC], '自分で選んだ色なしの既定と同じ絵を、［色なし］で消した');
  await click(l, dot(l, 'blue'));
  await click(l, dot(l, ''));
  assert.deepStrictEqual([sent(l).slice(-2), saved(l, id)], [[[id, `${DOC}:blue`], [id, '']], undefined], '既定と同じ絵の値が残った');
  await click(l, dot(l, 'pink'));
  await click(l, $(l, 'iconClear'));
  assert.deepStrictEqual([sent(l).at(-1), $(l, 'iconPop').hidden, iconOf($(l, 'pIcon')), saved(l, id)], [[id, ''], true, DOC, undefined]);
}));

test('IC-P: 絵文字のページで色を押しても絵文字は消えず、アイコンを押したときにその色で付く。閉じると、付けていない色は捨てる', T, () => withApp(blank('🚀'), async (l, { id }) => {
  await open(l, id);
  assert.strictEqual($(l, 'pIcon').textContent, '🚀');
  await click(l, $(l, 'pIcon'));
  await click(l, dot(l, 'green'));
  assert.deepStrictEqual([sent(l), $(l, 'iconList').getAttribute('data-color'), saved(l, id)], [[], 'green', '🚀']);
  l.key({ key: 'Escape' }, $(l, 'iconSearch')); await l.drain();
  await click(l, $(l, 'pIcon'));
  assert.deepStrictEqual(chosen(l), [''], '前に開いたときの色が残った');
  await click(l, dot(l, 'green'));
  await click(l, opt(l, 'ic:key'));
  assert.deepStrictEqual([sent(l), saved(l, id)], [[[id, 'ic:key:green']], 'ic:key:green']);
}));

test('IC-P: キーボード: Tab の輪は 探す欄 → 並び → 色（1回）→ リセット。色は ←→ で移るだけ・Enter か Space で決める・変換中は抜ける・Esc で閉じる', T, () => withApp(blank('ic:star:red'), async (l, { id }) => {
  await open(l, id);
  await click(l, $(l, 'pIcon'));
  const key = (k, o = {}) => l.key({ key: k, ...o }, l.document.activeElement);
  const at = () => l.document.activeElement;
  key('Tab'); assert.ok(at() === opts(l)[0]);
  key('Tab'); assert.ok(at() === dot(l, 'red'), '色の止まりが選んでいる丸でない');
  key('ArrowRight'); assert.ok(at() === dot(l, 'orange'));
  key('ArrowLeft'); key('ArrowLeft'); key('ArrowLeft'); assert.ok(at() === dot(l, ''));
  key('ArrowLeft'); assert.ok(at() === dot(l, 'pink'), '端で回らない');
  await l.drain();
  assert.deepStrictEqual([sent(l), chosen(l)], [[], ['red']], '移っただけで決めた');
  key('Enter', { isComposing: true }); await l.drain();
  assert.deepStrictEqual(sent(l), []);
  key('Enter'); await l.drain(120);
  assert.deepStrictEqual([sent(l), at() === dot(l, 'pink')], [[[id, 'ic:star:pink']], true]);
  key('ArrowLeft'); key(' '); await l.drain(120);
  assert.deepStrictEqual(sent(l).at(-1), [id, 'ic:star:purple']);
  key('Tab'); assert.ok(at() === $(l, 'iconClear'));
  key('Tab'); assert.ok(at() === $(l, 'iconSearch'));
  key('Tab', { shiftKey: true }); assert.ok(at() === $(l, 'iconClear'));
  key('Tab', { shiftKey: true }); assert.ok(at() === dot(l, 'purple'));
  key('Escape'); assert.strictEqual($(l, 'iconPop').hidden, true);
}));

// pageSetIcon の答えを手で返す台（本物の DB へは答えるときに書く）
function held(icon) {
  const wait = [];
  const o = blank(icon);
  o.returns = { pageSetIcon: (id, v) => new Promise((res) => { wait.push({ id, v, ok: () => res(wait.call('page.setIcon', { id, icon: v })), ng: () => res(null) }); }) };
  return { o, wait };
}

test('IC-P: 続けて押すと、送っている間のものは最後の1つにまとめて済んでから送る。閉じてすぐ開き直しても前の選びから始まる。一覧は最後に1回だけ読み直す', T, () => {
  const { o, wait } = held();
  return withApp(o, async (l, { id }) => {
    wait.call = l.call;
    await open(l, id);
    await click(l, $(l, 'pIcon'));
    await click(l, opt(l, 'ic:star'));
    await click(l, $(l, 'pIcon'));
    assert.deepStrictEqual(opts(l).filter((b) => b.classList.contains('on')).map((b) => b.dataset.e), ['ic:star'], '保存の途中で開き直すと、前の選びを忘れる');
    await click(l, dot(l, 'red'));
    await click(l, dot(l, 'blue'));
    assert.deepStrictEqual(wait.map((w) => w.v), ['ic:star'], '答えを待たずに送った');
    const n0 = l.called('pagesSearch').length;
    wait[0].ok(); await l.drain(120);
    assert.deepStrictEqual(wait.map((w) => w.v), ['ic:star', 'ic:star:blue'], '最後の1つにまとまらない');
    assert.strictEqual(l.called('pagesSearch').length, n0, '列が空になる前に一覧を読み直した');
    wait[1].ok(); await l.drain(120);
    assert.deepStrictEqual([l.called('pagesSearch').length, saved(l, id), iconOf($(l, 'pIcon'))], [n0 + 1, 'ic:star:blue', 'ic:star:blue']);
    // 色 → すぐリセット
    await click(l, dot(l, 'green'));
    await click(l, $(l, 'iconClear'));
    wait[2].ok(); await l.drain(120);
    wait[3].ok(); await l.drain(120);
    assert.deepStrictEqual([wait.slice(2).map((w) => w.v), saved(l, id), iconOf($(l, 'pIcon'))], [['ic:star:green', ''], undefined, DOC]);
  });
});

test('IC-P: 保存の途中で別のページへ移っても、押したときのページに付く。断られたら DB の今の値に戻して知らせる（最近使ったものにも入れない）', T, () => {
  const { o, wait } = held('ic:star:red');
  return withApp(o, async (l, { id, other }) => {
    wait.call = l.call;
    await open(l, id);
    await click(l, $(l, 'pIcon'));
    await click(l, dot(l, 'blue'));
    l.key({ key: 'Escape' }, $(l, 'iconSearch'));
    await open(l, other);
    wait[0].ok(); await l.drain(120);
    assert.deepStrictEqual([iconOf($(l, 'pIcon')), iconOf(sideRow(l, id).querySelector('.pi')), saved(l, other)], [DOC, 'ic:star:blue', undefined]);
    await open(l, id);
    await click(l, $(l, 'pIcon'));
    await click(l, dot(l, 'green'));
    wait[1].ng(); await l.drain(120);
    assert.deepStrictEqual([chosen(l), $(l, 'iconList').getAttribute('data-color'), iconOf($(l, 'pIcon')), $(l, 'toast').textContent], [['blue'], 'blue', 'ic:star:blue', 'アイコンを変えられませんでした。']);
    await click(l, opt(l, 'ic:key'));
    wait[2].ng(); await l.drain(120);
    assert.deepStrictEqual([iconOf($(l, 'pIcon')), recents(l)], ['ic:star:blue', []]);
  });
});

for (const icon of ['ic:star', '🚀']) {
  test(`IC-P: 窓を開いたまま main が別のページを前に出しても、色は開いたページの保存した値で決める（${icon} を既定の絵で上書きしない）`, T, () => withApp(blank(icon), async (l, { id, other }) => {
    await open(l, id);
    await click(l, $(l, 'pIcon'));
    await open(l, other);
    await click(l, dot(l, 'blue'));
    const want = icon === '🚀' ? icon : `${icon}:blue`;
    assert.deepStrictEqual([sent(l), saved(l, id), saved(l, other)], [icon === '🚀' ? [] : [[id, want]], want, undefined]);
  }));
}

test('IC-P: 同じ色をもう一度押しても送らない。リセットは最近使ったものに入らない', T, () => withApp(blank('ic:star:red'), async (l, { id }) => {
  await open(l, id);
  await click(l, $(l, 'pIcon'));
  await click(l, dot(l, 'red'));
  assert.deepStrictEqual(sent(l), []);
  await click(l, $(l, 'iconClear'));
  assert.deepStrictEqual([sent(l), recents(l)], [[[id, '']], []]);
}));

test('IC-P: 2つのページの保存が重なったときも、一覧を読み直すのは全部が済んだ後の1回', T, () => {
  const { o, wait } = held();
  return withApp(o, async (l, { id, other }) => {
    wait.call = l.call;
    for (const [p, c] of [[id, 'red'], [other, 'blue']]) {
      await open(l, p);
      await click(l, $(l, 'pIcon'));
      await click(l, dot(l, c));
      l.key({ key: 'Escape' }, $(l, 'iconSearch')); await l.drain();
    }
    const n0 = l.called('pagesSearch').length;
    wait[0].ok(); await l.drain(120);
    assert.strictEqual(l.called('pagesSearch').length, n0, '残りがあるのに読み直した');
    wait[1].ok(); await l.drain(120);
    assert.deepStrictEqual([l.called('pagesSearch').length, saved(l, id), saved(l, other)], [n0 + 1, `${DOC}:red`, `${DOC}:blue`]);
  });
});

// ---------------------------------------------------------------- IC-T
const MEET = (at) => ({ title: titleAt(at), date: at.slice(0, 10), createdAt: at, blocks: [] });
const META = { meetingTypes: () => typesForView(), memoTypes: () => M.listMemoTypes() };
const meetings = {
  returns: META,
  before: (call) => {
    call('meeting.finalize', { pageId: 'pm1', page: MEET('2026-12-24T01:00:00.000Z'), segments: [] }, 'main');
    call('meeting.finalize', { pageId: 'pm2', page: MEET('2026-12-25T01:00:00.000Z'), segments: [] }, 'main');
    const minutes = call('pages.list', {}).find((p) => p.minutes).id;
    const D = call('db.create', {}).id;
    const rel = call('col.add', { db: D, type: 'rel', name: '会議', target: minutes }).col.id;
    const row = call('row.add', { db: D, title: '一' }).id;   // 行の題名（D77 の外）
    call('rel.link', { db: D, id: row, col: rel, ids: ['pm1'] });
    return { minutes, D, row, rel };
  },
};
const heads = (l, id) => [$(l, 'pIcon'), $(l, 'crumb').querySelector('.ci'), tabOf(l, `page:${id}`).querySelector('.ti')].map(iconOf);
const cellOf = (l, id) => $(l, 'pDb').querySelectorAll('.dbrow').find((r) => r.dataset.id === id).querySelectorAll('.dbcell').find((c) => c.dataset.col === 'title');

test('IC-T: 保存した会議で種類を押すと、頭・タブ・パンくずがその種類の絵になる（値は書かない）。選び直すと替わり、［自動］でマイクに戻る。自分で選んだアイコンは変えず、リセットで種類の絵に戻る', T, () => withApp(meetings, async (l) => {
  await open(l, 'pm1');
  assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:mic'));
  await pickType(l, 'sales'); await l.drain(120);
  assert.deepStrictEqual([heads(l, 'pm1'), saved(l, 'pm1'), sent(l)], [Array(3).fill('ic:forum:red'), undefined, []]);
  await pickType(l, 'standup'); await l.drain(120);
  assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:event_repeat:teal'));
  await pickType(l, ''); await l.drain(120);
  assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:mic'));
  await pickType(l, 'review'); await l.drain(120);
  await click(l, $(l, 'pIcon'));
  assert.deepStrictEqual(chosen(l), [''], '種類の絵の色を、保存した色として出した');
  await click(l, dot(l, ''));
  assert.deepStrictEqual(sent(l), [], '値の無い会議の［色なし］で送った');
  await click(l, dot(l, 'pink'));
  assert.deepStrictEqual([sent(l), heads(l, 'pm1')], [[['pm1', 'ic:bar_chart:pink']], Array(3).fill('ic:bar_chart:pink')]);
  await click(l, dot(l, ''));
  assert.strictEqual(saved(l, 'pm1'), 'ic:bar_chart', '既定（青の棒グラフ）と違うのに値を消した');
  l.key({ key: 'Escape' }, $(l, 'iconSearch'));
  await pickType(l, 'sales'); await l.drain(120);
  assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:bar_chart'), '自分で選んだアイコンを変えた');
  await click(l, $(l, 'pIcon'));
  await click(l, $(l, 'iconClear'));
  assert.deepStrictEqual([heads(l, 'pm1'), saved(l, 'pm1')], [Array(3).fill('ic:forum:red'), undefined]);
}));

test('IC-T: 「議事録」の表は題名の頭に会議のアイコン（字は題名のまま）・リストは行の頭に1つ。リレーションの札も。ほかのデータベースの行は変えない', T, () => withApp(meetings, async (l, { minutes, D, row, rel }) => {
  l.call('page.setType', { id: 'pm1', type: 'sales' });
  l.call('page.setIcon', { id: 'pm2', icon: '🚀' });
  l.call('page.setIcon', { id: row, icon: 'ic:star' });
  await open(l, minutes);
  assert.deepStrictEqual(['pm1', 'pm2'].map((id) => iconOf(cellOf(l, id))), ['ic:forum:red', '🚀']);
  assert.ok(cellOf(l, 'pm1').firstChild.classList.contains('pgi'), '題名の頭でない');
  assert.strictEqual(cellOf(l, 'pm1').textContent.trim(), titleAt('2026-12-24T01:00:00.000Z'));
  l.call('db.setLock', { db: minutes, on: false });
  l.call('view.add', { db: minutes, layout: 'list', name: '一覧' });
  await open(l, D); await open(l, minutes);
  await click(l, $(l, 'pDb').querySelectorAll('.dbtab').at(-1), 200);
  const listRow = $(l, 'pDb').querySelectorAll('.dbrow').find((r) => r.dataset.id === 'pm1');
  assert.deepStrictEqual([iconOf(listRow.querySelector('.dbicon')), listRow.querySelectorAll('.pgi').length], ['ic:forum:red', 1], 'リストの行');
  await open(l, D);
  assert.strictEqual(iconOf(cellOf(l, row)), null, 'ほかのデータベースの行の題名にアイコンが出た');
  const relCell = $(l, 'pDb').querySelectorAll('.dbcell').find((c) => c.dataset.col === rel);
  assert.strictEqual(iconOf(relCell.querySelector('.dbrel')), 'ic:forum:red', 'リレーションの札');
  await click(l, relCell, 300);
  const found = l.document.querySelectorAll('.dbopt').filter((b) => b.querySelector('.pgi'));
  assert.deepStrictEqual(found.map(iconOf).sort(), ['ic:forum:red', '🚀'].sort(), '相手を選ぶ窓の行');
}));

test('IC-T: 種類を押した後に別のページへ移っても、答えの後で一覧を読み直す（戻ると種類の絵）', T, () => {
  let go = null;
  const o = { ...meetings, returns: { ...META, pageSetType: (id, type) => new Promise((res) => { go = (call) => res({ page: call('page.setType', { id, type }) }); }) } };
  return withApp(o, async (l) => {
    await open(l, 'pm2'); await open(l, 'pm1');
    l.document.getElementById('pType').children.find((b) => b.dataset.key === 'present').click(); await l.drain(120);
    await open(l, 'pm2');
    const n0 = l.called('pagesSearch').length;
    go(l.call); await l.drain(120);
    assert.ok(l.called('pagesSearch').length > n0, '一覧を読み直さない');
    assert.deepStrictEqual(heads(l, 'pm2'), Array(3).fill('ic:mic'), '移った先の絵を変えた');
    await open(l, 'pm1');
    assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:co_present:orange'));
    // ［自動］に戻した答えも同じ
    l.document.getElementById('pType').children.find((b) => b.dataset.key === '').click(); await l.drain(120);
    await open(l, 'pm2');
    const n1 = l.called('pagesSearch').length;
    go(l.call); await l.drain(120);
    assert.ok(l.called('pagesSearch').length > n1, '［自動］に戻した後に一覧を読み直さない');
    await open(l, 'pm1');
    assert.deepStrictEqual(heads(l, 'pm1'), Array(3).fill('ic:mic'));
  });
});

const live = (l) => [iconOf(tabOf(l, 'live').querySelector('.ti')), iconOf($(l, 'crumb').querySelector('.ci'))];
const LIVE = (o = {}) => ({ active: true, startedAt: Date.now() - 60000, segments: [], pauses: [], cloud: true, memo: '', stt: { route: 'cloud', lastTextAt: Date.now(), segSec: 15, problem: null }, ...o });
test('IC-T: 録音中に種類を押すと、記録中のタブとパンくずと頭がその場で種類の絵になる。ほかのページを見ている間もタブはそのまま・断られたら変えない・次の会議はマイクから', T, () => {
  let ok = true;
  const o = { ...meetings, returns: { ...META, meetingSetMemo: () => ({ ok: true }), meetingSetType: (k) => ({ ok, memo: '', inserted: false, meetingType: k === 'auto' ? null : k }) } };
  return withApp(o, async (l) => {
    l.fire('onMeetingUpdate', LIVE()); await l.drain(120);
    assert.deepStrictEqual([...live(l), iconOf($(l, 'pIcon'))], Array(3).fill('ic:mic'));
    await pickType(l, 'brainstorm'); await l.drain(120);
    assert.deepStrictEqual([...live(l), iconOf($(l, 'pIcon'))], Array(3).fill('ic:record_voice_over:yellow'));
    ok = false;
    await pickType(l, 'sales'); await l.drain(120);
    assert.deepStrictEqual(live(l), Array(2).fill('ic:record_voice_over:yellow'), '断られたのに変えた');
    ok = true;
    await click(l, sideRow(l, l.made.D));
    l.fire('onMeetingUpdate', LIVE({ meetingType: 'brainstorm' })); await l.drain(120);
    assert.deepStrictEqual([...live(l), iconOf($(l, 'pIcon'))], ['ic:record_voice_over:yellow', 'ic:table_chart', 'ic:table_chart'], '開いているページの頭まで変えた');
    await click(l, tabOf(l, 'live'));
    assert.deepStrictEqual([...live(l), iconOf($(l, 'pIcon'))], Array(3).fill('ic:record_voice_over:yellow'), '記録中のタブに戻った頭の絵');
    l.fire('onMeetingUpdate', { active: false, finalizing: false, segments: [], pauses: [] }); await l.drain(120);
    l.fire('onMeetingUpdate', LIVE({ meetingType: 'sales', startedAt: Date.now() })); await l.drain(120);
    assert.strictEqual(live(l)[0], 'ic:forum:red', '録音の前に選んだ種類で始まらない');
    l.fire('onMeetingUpdate', { active: false, finalizing: false, segments: [], pauses: [] }); await l.drain(120);
    l.fire('onMeetingUpdate', LIVE({ startedAt: Date.now() + 1 })); await l.drain(120);
    assert.strictEqual(live(l)[0], 'ic:mic', '前の会議の種類が残った');
  });
});

test('IC-T: 種類の答えを待つ間に会議が終わって次の会議が始まっても、前の会議の種類の絵を次の会議のタブに出さない', T, () => {
  let go = null;
  const o = { ...meetings, returns: { ...META, meetingSetMemo: () => ({ ok: true }), meetingSetType: (k) => new Promise((res) => { go = () => res({ ok: true, memo: '', inserted: false, meetingType: k }); }) } };
  return withApp(o, async (l) => {
    l.fire('onMeetingUpdate', LIVE()); await l.drain(120);
    $(l, 'pType').children.find((b) => b.dataset.key === 'sales').click(); await l.drain(120);
    l.fire('onMeetingUpdate', { active: false, finalizing: false, segments: [], pauses: [] }); await l.drain(120);
    l.fire('onMeetingUpdate', LIVE({ startedAt: Date.now() + 1 })); await l.drain(120);
    go(); await l.drain(120);
    assert.strictEqual(live(l)[0], 'ic:mic');
  });
});
