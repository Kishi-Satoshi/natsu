/*
 * stage238.tree.app.test.js — サイドバーの木の自動の枝（D262）: ページを開いて自動で開いた祖先は、別のページを開くと閉じる（覚えない）。
 * ▸ で開いた枝は残って覚える・一覧が後から届く起動でも道筋が開く・動かした行と戻した行は見える・行のページはデータベースまで。
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。題名は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');
const { titleAt } = require('./helpers/titles');
const W = require('../src/winstate');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const AT = (d) => `2026-10-${d}T00:00:00.000Z`;
const ROW = (id, d, parentId = null, o = {}) => ({ id, title: titleAt(AT(d)), date: '2026-10-01', durationSec: 0, hasSummary: false, createdAt: AT(d), parentId, ord: 'i', kind: 'blank', ...o });
// 最上位 pa1・pb1・pc1（この順）。pa1 → pa2 → pa3、pb1 → pb2、pc1 → pc2
const LIST = () => [ROW('pa1', '22'), ROW('pa2', '21', 'pa1'), ROW('pa3', '20', 'pa2'), ROW('pb1', '19'), ROW('pb2', '18', 'pb1'), ROW('pc1', '17'), ROW('pc2', '16', 'pc1')];
async function boot(o = {}) {
  const st = { list: o.list || LIST() };
  const pageOf = (id) => { const p = st.list.find((x) => x.id === id); return p ? { page: { id, title: p.title, date: p.date, createdAt: p.createdAt, durationSec: 0, blocks: [], memo: '', kind: p.kind }, segments: [] } : null; };
  const l = await load(APP, { returns: {
    pagesSearch: () => st.list.slice(), pageGet: pageOf,
    pageMove: (id, parentId) => { st.list = st.list.map((p) => (p.id === id ? { ...p, parentId: parentId || null } : p)); return st.list.slice(); },
    pageCreate: (parentId) => { const p = ROW('pnew1', '23', parentId || null); st.list = [p, ...st.list]; return { id: 'pnew1', page: pageOf('pnew1').page }; },
    ...(typeof o.returns === 'function' ? o.returns(st, pageOf) : o.returns || {}) } });
  await l.drain();
  return Object.assign(l, { st });
}
const $ = (l, id) => l.document.getElementById(id);
const ids = (l) => $(l, 'plist').querySelectorAll('.pitem').map((r) => r.dataset.pid);
const rowOf = (l, id) => $(l, 'plist').querySelectorAll('.pitem').find((r) => r.dataset.pid === id);
const saves = (l) => l.called('uiSave').map((c) => c.args[0]).filter((p) => p && p.tree);
const open = async (l, id) => { l.fire('onPageOpen', id); await l.drain(); };
const key = async (l, id, k) => { l.key({ key: k }, rowOf(l, id)); await l.drain(); };
const moveTo = async (l, id, to) => {
  rowOf(l, id).dispatchEvent({ type: 'contextmenu', preventDefault() {} });
  await l.drain();
  l.document.querySelector('.treemenu').querySelectorAll('.mitem').find((b) => b.textContent === '移動先…').dispatchEvent({ type: 'click' });
  await l.drain();
  $(l, 'moveList').querySelectorAll('.mvopt').find((e) => e.dataset.pid === to).dispatchEvent({ type: 'click' });
  await l.drain(); await l.drain();
};
const ok = (l) => assert.deepStrictEqual(l.errors.map(fmt), []);

test('D262: 3つの枝の中のページを順に開くと、今のページまでの枝だけが開いている。開くだけでは開け閉めを保存しない', T, async () => {
  const l = await boot();
  await open(l, 'pa3');
  assert.deepStrictEqual(ids(l), ['pa1', 'pa2', 'pa3', 'pb1', 'pc1']);
  await open(l, 'pb2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pb2', 'pc1'], '前のページの道筋が開いたまま');
  await open(l, 'pc2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pc1', 'pc2']);
  assert.deepStrictEqual(saves(l), [], '自動の枝を保存した');
  ok(l);
});

test('D262: ▸ で開いた枝は、別のページを開いても残り、それだけを保存する', T, async () => {
  const l = await boot();
  await key(l, 'pb1', 'ArrowRight');
  await open(l, 'pa3');
  await open(l, 'pc2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pb2', 'pc1', 'pc2']);
  assert.deepStrictEqual(saves(l).pop(), { tree: { open: ['pb1'] } });
  ok(l);
});

test('D262: 自動で開いていた行そのものを開くと、その子は見えたまま。その後で別の所を開くと閉じる', T, async () => {
  const l = await boot();
  await open(l, 'pa3');
  await open(l, 'pa2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pa2', 'pa3', 'pb1', 'pc1'], '開いた行の子が目の前で消えた');
  await open(l, 'pb2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pb2', 'pc1']);
  ok(l);
});

test('D262: 自動の枝は ← で閉じられ、同じページの読み直しでは開き直さない。→ で開き直すと自分で開いた枝になる', T, async () => {
  const l = await boot();
  await open(l, 'pa3');
  await key(l, 'pa1', 'ArrowLeft');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pc1'], '自動の枝を閉じられない');
  await open(l, 'pa3');
  l.fire('onPagesUpdated'); await l.drain();
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pc1'], '閉じた枝が読み直しで開いた');
  await key(l, 'pa1', 'ArrowRight');
  await open(l, 'pb2');
  assert.ok(ids(l).includes('pa2'), '自分で開き直した枝が閉じた');
  assert.deepStrictEqual(saves(l).pop(), { tree: { open: ['pa1'] } });
  ok(l);
});

test('D262: 起動のとき、一覧がページより後に届いても、覚えたタブのページの道筋が開く。自分で開いた枝も戻る', T, async () => {
  let give = null;
  const wait = new Promise((r) => { give = r; });
  let first = true;
  const l = await boot({ returns: (st) => ({
    pagesSearch: async () => { if (first) { first = false; await wait; } return st.list.slice(); },
    uiState: () => ({ tree: { open: ['pb1'] }, tabs: { open: ['page:pa3'], active: 'page:pa3' } }) }) });
  give(); await l.drain();
  assert.deepStrictEqual(ids(l), ['pa1', 'pa2', 'pa3', 'pb1', 'pb2', 'pc1']);
  assert.deepStrictEqual(saves(l), []);
  ok(l);
});

test('D262: 開いているページの子を閉じた別の親へ動かすと、動かした行が見える（読み直しでも隠れない）。次に別のページを開くと閉じる', T, async () => {
  const l = await boot();
  await open(l, 'pa2');
  await key(l, 'pa2', 'ArrowRight');
  await moveTo(l, 'pa3', 'pb1');
  const shown = ids(l);
  assert.ok(shown.includes('pa2') && shown.includes('pa3') && shown.includes('pb2'), `動かした行が隠れた: ${shown}`);
  l.fire('onPagesUpdated'); await l.drain();
  assert.ok(ids(l).includes('pa3'), '一覧の読み直しで動かした行が隠れた');
  await open(l, 'pc2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pc1', 'pc2']);
  assert.deepStrictEqual(saves(l).filter((p) => p.tree.open.includes('pb1')), [], '動かした先の枝を保存した');
  ok(l);
});

test('D262: 行の［＋］で中に作ると親が開くが保存せず、別の所のページを開くと閉じる', T, async () => {
  const l = await boot();
  rowOf(l, 'pb1').querySelector('.padd').dispatchEvent({ type: 'click' });
  await l.drain();
  assert.ok(ids(l).includes('pnew1'), '作ったページの行が見えない');
  assert.deepStrictEqual(saves(l), [], '作った親の枝を保存した');
  await open(l, 'pc2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pc1', 'pc2']);
  ok(l);
});

test('D262: データベースの行と、行の中のページを開くと、そのデータベースまでの道筋が開く', T, async () => {
  const list = [...LIST(), ROW('pd1', '15', 'pb1', { kind: 'database' }),
    ROW('pin1', '14', 'rx1', { inRow: { row: 'rx1', title: titleAt(AT('14')), db: 'pd1', dbTitle: '見本の表' } })];
  const l = await boot({ list, returns: (st, pageOf) => ({ pageGet: (id) => (id === 'rx1'
    ? { page: { id, title: titleAt(AT('14')), date: '2026-10-01', createdAt: AT('14'), durationSec: 0, blocks: [], memo: '', kind: 'blank' }, segments: [], db: 'pd1', rel: {} } : pageOf(id)) }) });
  await open(l, 'pa3');
  await open(l, 'rx1');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pd1', 'pb2', 'pc1'], '行のデータベースまで開かない');
  await open(l, 'pc2');
  await open(l, 'pin1');
  assert.deepStrictEqual(ids(l), ['pa1', 'pb1', 'pd1', 'pb2', 'pc1'], '行の中のページで、データベースまで開かない');
  ok(l);
});

test('D262: ［ページを選ぶ］の間は、別のページを開いても枝を閉じない（選んだ行が隠れない）', T, async () => {
  const l = await boot();
  await open(l, 'pa3');
  $(l, 'listSelect').dispatchEvent({ type: 'click' });
  await l.drain();
  await open(l, 'pb2');
  assert.deepStrictEqual(ids(l), ['pa1', 'pa2', 'pa3', 'pb1', 'pb2', 'pc1']);
  ok(l);
});

test('D262: 覚え書きの tree の印。印の無い前の版の枝は読むときに1回だけ空にし、画面から来た値には印を付けるので次からは残る', () => {
  const base = () => W.defaults();
  const old = W.normalize({ ...base(), tree: { open: ['pa1', 'pb1'] } }, []).state;
  assert.deepStrictEqual(old.tree, { open: [], own: true }, '前の版で積もった枝が残る');
  const next = W.applyUi(old, { tree: { open: ['pb1'] } });
  assert.deepStrictEqual(next.tree, { open: ['pb1'], own: true }, '画面から来た値に印が無い');
  assert.deepStrictEqual(W.normalize(JSON.parse(JSON.stringify(next)), []).state.tree, { open: ['pb1'], own: true }, '自分で開いた枝を次の起動で忘れる');
  for (const own of [1, 'true', false, null]) assert.deepStrictEqual(W.normalize({ ...base(), tree: { open: ['pa1'], own } }, []).state.tree.open, [], String(own));
});
