/*
 * stage235.boot.app.test.js — 起動の読み込みが済むまで、本文の所を無地にする（D258）
 * 骨組み（マイクの絵・会議の種類・3つのタブ）も「左の一覧から…」も、描く物が決まる前には見せない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { titleAt } = require('./helpers/titles');
const { load } = require('./helpers/simrun.js');
const { parseHTML } = require('./helpers/simdom');
const S = require('./helpers/simcss');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const html = fs.readFileSync(APP, 'utf8');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 10000 };
const TITLE = titleAt('2026-10-16T01:00:00.000Z');
const LIST = [{ id: 'pa1', title: TITLE, date: '2026-10-16', durationSec: 1800, hasSummary: true }];
const PAGE = (id) => ({ page: { id, title: TITLE, createdAt: '2026-10-16T01:00:00.000Z', durationSec: 1800, blocks: [], memo: '', meetingType: 'general' }, segments: [] });
const UI = (open, active = open[0] || '') => ({ sidebar: { width: 260, collapsed: false }, tabs: { open, active } });
const gate = () => { let go; const p = new Promise((r) => { go = r; }); return { p, go }; };
const $ = (l, id) => l.document.getElementById(id);
const booting = (l) => $(l, 'appRoot').classList.contains('booting');
const start = async (returns, o = {}) => { const l = await load(APP, { preloadSrc: o.pre || PRELOAD, html, returns: { pagesSearch: () => LIST, pageGet: PAGE, uiState: () => UI([]), ...returns } }); await l.drain(); return l; };

test('BT-1: 初めの HTML は booting で、その間は本文と上の帯を隠す（場所は取ったまま）。サイドバーは隠さない', T, () => {
  const { root } = parseHTML(html);
  const app = root.querySelector('#appRoot');
  assert.ok(app.classList.contains('app') && app.classList.contains('booting'));
  const rules = S.parse(root.querySelectorAll('style').map((s) => s._raw).join('\n'));
  for (const sel of ['.booting main > .tab', '.booting .pagebar']) assert.strictEqual(S.declsFor(rules, sel, { at: '' }).visibility, 'hidden', sel);
  for (const id of ['tabNotes', 'tabLibrary']) { const el = root.querySelector(`#${id}`); assert.ok(el.classList.contains('tab') && el.parentNode.tagName.toLowerCase() === 'main', id); }
  const w = root.querySelector('#bootWait');
  assert.ok(w.getAttribute('role') === 'status' && w.hidden === true && !w.classList.contains('tab'));
});

test('BT-2: 覚えたページは、一覧が先に来ても、描くまで booting のまま（「左の一覧から…」を挟まない）', T, async () => {
  const g = gate();
  const l = await start({ uiState: () => UI(['page:pa1']), pageGet: (id) => g.p.then(() => PAGE(id)) });
  assert.strictEqual(l.byId.get('plist').querySelectorAll('.pitem').length, 1, '一覧はもう出ている');
  assert.strictEqual(booting(l), true);
  g.go(); await l.drain();
  assert.strictEqual(booting(l), false);
  assert.strictEqual($(l, 'pTitle').textContent, TITLE);
});

test('BT-3: 覚えたページが一覧より先に来たら、一覧を待たずに出す', T, async () => {
  const l = await start({ uiState: () => UI(['page:pa1']), pagesSearch: () => new Promise(() => {}) });
  assert.strictEqual(booting(l), false);
});

test('BT-4: 覚えたタブが無ければ、一覧の後に「左の一覧から…」を出す', T, async () => {
  const g = gate();
  const l = await start({ pagesSearch: () => g.p.then(() => LIST) });
  assert.strictEqual(booting(l), true);
  g.go(); await l.drain();
  assert.strictEqual(booting(l), false);
  assert.ok($(l, 'pNote').textContent.includes('左の一覧から議事録を選んでください'));
});

test('BT-5: ライブラリは、一覧が来るまで見せない（「当てはまるページはありません」を挟まない）', T, async () => {
  const g = gate();
  const l = await start({ uiState: () => UI(['library']), pagesSearch: () => g.p.then(() => LIST) });
  assert.ok($(l, 'tabLibrary').classList.contains('active'));
  assert.strictEqual(booting(l), true);
  g.go(); await l.drain();
  assert.strictEqual(booting(l), false);
});

for (const [name, r] of [
  ['覚えたページを読めない', { uiState: () => UI(['page:pa1']), pageGet: () => null }],
  ['覚えたページの読み込みが投げる', { uiState: () => UI(['page:pa1']), pageGet: () => Promise.reject(new Error('retry')) }],
  ['画面の覚え書きを読めない', { uiState: () => Promise.reject(new Error('retry')) }],
  ['一覧を読めない', { pagesSearch: () => Promise.reject(new Error('retry')) }],
]) test(`BT-6: ${name}ときも、無地のまま残らない`, T, async () => {
  const l = await start(r);
  assert.strictEqual(booting(l), false);
  assert.ok($(l, 'pNote').textContent.includes('左の一覧から議事録を選んでください'));
});

test('BT-7: uiState の口が無い古い preload でも外れる', T, async () => {
  const pre = PRELOAD.replace(/^ {2}uiState: .*\n/m, '');
  assert.notStrictEqual(pre, PRELOAD);
  assert.strictEqual(booting(await start({}, { pre })), false);
});

test('BT-8: 起動の途中でも、記録中の画面はすぐ出る', T, async () => {
  const l = await start({ uiState: () => new Promise(() => {}), meetingStatus: () => ({ active: true, elapsedSec: 3, segments: [] }) });
  assert.strictEqual(booting(l), false);
});

test('BT-9: 3 秒を超えたら「読み込んでいます…」を出し、描けたら消す。先に描けたら出さない', T, async () => {
  const g = gate();
  const l = await start({ pagesSearch: () => g.p.then(() => LIST) });
  assert.strictEqual($(l, 'bootWait').hidden, true);
  await l.clock.advance(2900); assert.strictEqual($(l, 'bootWait').hidden, true);
  await l.clock.advance(200); assert.strictEqual($(l, 'bootWait').hidden, false);
  assert.strictEqual($(l, 'bootWait').textContent, '読み込んでいます…');
  g.go(); await l.drain();
  assert.strictEqual($(l, 'bootWait').hidden, true);
  const q = await start({});
  await q.clock.advance(4000);
  assert.strictEqual($(q, 'bootWait').hidden, true);
});
