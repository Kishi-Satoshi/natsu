/*
 * iconcolor.test.js — ページのアイコンの色と会議の種類のアイコン（計画 docs/plans/2026-12-26-icon-color.md）の値・DB・色の差。
 * 画面は test/iconcolor.app.test.js、絵の表と出典は test/stage170.icons.lib.test.js。会議の題名は helpers/titles の日付の形。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDb } = require('./helpers/dbtmp');
const { titleAt } = require('./helpers/titles');
const core = require('../src/db/core');
const P = require('../src/pageIcons');
const M = require('../src/meetingType');

const T = { timeout: 30000 };
const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.html'), 'utf8');

test('IC-V: 値の表（ic:<名前>:<色> は9つの色だけ・知らない色・色が2つ・空の色・絵文字に色・飾りだけの絵に色は断る）', () => {
  assert.deepStrictEqual(P.ICON_COLORS.map((c) => [c.key, c.label]), [['', '色なし'], ['gray', '灰'], ['red', '赤'], ['orange', 'オレンジ'], ['yellow', '黄'], ['green', '緑'], ['teal', '青緑'], ['blue', '青'], ['purple', '紫'], ['pink', 'ピンク']]);
  for (const c of P.ICON_COLORS) {
    const v = P.withColor('ic:mic', c.key);
    assert.strictEqual(v, c.key ? `ic:mic:${c.key}` : 'ic:mic');
    assert.deepStrictEqual([P.isIconId(v), P.isPageIconValue(v), P.pageIconOf({ icon: v }), P.iconNameOf(v)], [true, true, v, 'マイク'], v);
    assert.deepStrictEqual(P.iconParts(v), { base: 'ic:mic', id: 'mic', color: c.key });
  }
  for (const v of ['ic:mic:', 'ic:mic:brown', 'ic:mic:RED', 'ic:mic:red:blue', 'ic:mic:red ', 'ic:mic:red\n', 'ic:mic:toString', 'ic:nosuch:red', 'ic::red', 'ic:settings:red', '🚀:red', 'mic:red']) {
    assert.deepStrictEqual([P.isIconId(v), P.isPageIconValue(v), P.iconParts(v), P.pageIconOf({ icon: v })], [false, false, null, 'ic:mic'], JSON.stringify(v));
  }
  assert.strictEqual(P.iconParts('🚀'), null);
});

test('IC-T: 種類の絵の表は持ち主の選んだ組み合わせ・鍵は選べる種類とちょうど同じ・既定は手で選んだ種類の絵（自分で選んだアイコンが先・議事録だけ）', () => {
  assert.deepStrictEqual({ ...P.TYPE_ICON }, { sales: 'ic:forum:red', standup: 'ic:event_repeat:teal', present: 'ic:co_present:orange', review: 'ic:bar_chart:blue', interview: 'ic:me:purple', oneonone: 'ic:diversity_3:pink', brainstorm: 'ic:record_voice_over:yellow' });
  assert.deepStrictEqual(Object.keys(P.TYPE_ICON).sort(), [...M.SELECTABLE].sort());
  for (const [k, v] of Object.entries(P.TYPE_ICON)) {
    assert.ok(P.isPageIconValue(v), v);
    assert.strictEqual(P.pageIconOf({ iconType: k }), v);
    assert.strictEqual(P.pageIconOf({ iconType: k, icon: 'ic:star' }), 'ic:star');
    assert.strictEqual(P.pageIconOf({ iconType: k, icon: '🚀' }), '🚀');
    for (const kind of ['blank', 'database', 'row']) assert.strictEqual(P.pageIconOf({ iconType: k, kind }), P.pageIconOf({ kind }), kind);
  }
  for (const k of ['general', '__proto__', 'toString', '', null, 5]) assert.strictEqual(P.pageIconOf({ iconType: k }), 'ic:mic', String(k));
});

test('IC-T: pickedType は手で選んだ選べる種類だけ（［自動］に戻したページ・自動で決まった種類・選べない種類は空）。画面の pageTypeKey も同じ答え', () => {
  const at = HTML.indexOf('const pageTypeKey = ');
  const typeDef = (k) => (typeof k === 'string' && M.SELECTABLE.includes(k) ? { key: k } : null);
  const view = new Function('typeDef', `${HTML.slice(at, HTML.indexOf('\n', at))}\nreturn pageTypeKey;`)(typeDef);   // eslint-disable-line no-new-func
  for (const [p, want] of [
    [{ typeAuto: false, meetingType: 'sales' }, 'sales'], [{ typeAuto: true, meetingType: 'sales' }, ''], [{ meetingType: 'sales' }, ''], [{ typeAuto: 0, meetingType: 'sales' }, ''],
    [{ typeAuto: false, meetingType: 'general' }, ''], [{ typeAuto: false }, ''], [{ typeAuto: false, autoType: 'sales' }, ''], [{}, ''],
  ]) assert.deepStrictEqual([M.pickedType(p), view(p)], [want, want], JSON.stringify(p));
  assert.strictEqual(M.pickedType(null), '');
});

// ---------------------------------------------------------------- DB
let clock = Date.parse('2026-12-26T01:00:00.000Z');
let n = 0;
const send = (db, cmd, args, role = 'app') => { clock += 60000; return core.call(db, { role, cmd, args, tx: `${role[0]}:iconcolor-${String(++n).padStart(6, '0')}` }, { now: () => new Date(clock), labels: {} }); };
const call = (db, cmd, args, role) => { const r = send(db, cmd, args, role); assert.ok(r.ok, `${cmd}: ${r.code}`); return r.result; };
const meet = (db, id, at) => call(db, 'meeting.finalize', { pageId: id, page: { title: titleAt(at), date: at.slice(0, 10), createdAt: at, blocks: [] }, segments: [] }, 'main');
function withDb(fn) { const t = tmpDb(); try { return fn(t.open().db); } finally { t.done(); } }

test('IC-V: page.setIcon は色の付いた値を受けて一覧にそのまま出す。知らない色は断って書かない', T, () => withDb((db) => {
  const id = call(db, 'page.create', {}).id;
  assert.strictEqual(call(db, 'page.setIcon', { id, icon: 'ic:star:teal' }).icon, 'ic:star:teal');
  for (const icon of ['ic:star:brown', 'ic:star:', 'ic:settings:red', '🚀:red']) assert.strictEqual(send(db, 'page.setIcon', { id, icon }).code, 'bad-args', icon);
  assert.strictEqual(call(db, 'pages.list', {}).find((p) => p.id === id).icon, 'ic:star:teal');
}));

test('IC-T: 手で選んだ種類（iconType）を、一覧・「議事録」の表・リレーション・行を探す窓・ゴミ箱の行に添える。［自動］に戻す・自動で決まった種類・白紙のページでは添えない', T, () => withDb((db) => {
  meet(db, 'pm1', '2026-12-24T01:00:00.000Z');
  meet(db, 'pm2', '2026-12-25T01:00:00.000Z');
  const list = (id) => call(db, 'pages.list', {}).find((p) => p.id === id);
  const minutes = call(db, 'pages.list', {}).find((p) => p.minutes).id;
  const D = call(db, 'db.create', {}).id;
  const rel = call(db, 'col.add', { db: D, type: 'rel', name: '会議', target: minutes }).col.id;
  const row = call(db, 'row.add', { db: D, title: '一' }).id;   // 行の題名（D77 の外）
  call(db, 'rel.link', { db: D, id: row, col: rel, ids: ['pm1', 'pm2'] });
  const viewOf = (id) => call(db, 'db.get', { id }).views[0].id;
  const tableRow = (id) => call(db, 'db.view', { id: minutes, viewId: viewOf(minutes), from: 0, count: 50 }).rows.find((r) => r.id === id);
  const relOf = (id) => call(db, 'db.view', { id: D, viewId: viewOf(D), from: 0, count: 50 }).rel[id];
  const findOf = (id) => call(db, 'rel.find', { db: minutes, q: '' }).rows.find((r) => r.id === id);
  const all = (id) => [list(id), tableRow(id), relOf(id), findOf(id)].map((r) => r.iconType);
  assert.deepStrictEqual(all('pm1'), Array(4).fill(undefined), '選ぶ前');
  call(db, 'page.setType', { id: 'pm1', type: 'sales' });
  assert.deepStrictEqual(all('pm1'), Array(4).fill('sales'), '選んだ後');
  assert.deepStrictEqual(all('pm2'), Array(4).fill(undefined), 'ほかの会議');
  assert.deepStrictEqual([relOf('pm1').page, findOf('pm1').page, relOf(row)], [true, true, undefined], '相手が議事録の印');
  assert.strictEqual(JSON.parse(db.prepare("select attrs from blocks where id = 'pm1'").get().attrs).icon, undefined, 'アイコンの値を書いた');
  call(db, 'page.setType', { id: 'pm1', type: 'standup' });
  assert.deepStrictEqual(all('pm1'), Array(4).fill('standup'), '選び直した後');
  // ゴミ箱（手で選んだ種類・［自動］に戻した種類）
  const trashed = (id) => call(db, 'pages.trash', {}).find((h) => h.id === id);
  call(db, 'page.delete', { id: 'pm1' });
  assert.strictEqual(trashed('pm1').iconType, 'standup', 'ゴミ箱');
  call(db, 'page.restore', { id: 'pm1' });
  call(db, 'page.setType', { id: 'pm1', type: 'auto' });
  assert.deepStrictEqual(all('pm1'), Array(4).fill(undefined), '［自動］に戻した後');
  call(db, 'page.delete', { id: 'pm1' });
  assert.strictEqual(trashed('pm1').iconType, undefined, '［自動］に戻した会議のゴミ箱');
}));

// ---------------------------------------------------------------- 色の差（決めたこと 3）
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function colorOf(v) {   // '#rrggbb' か 'rgba(r,g,b,a)' → [r, g, b, a]
  const h = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  if (h) return [...h.slice(1).map((x) => parseInt(x, 16)), 1];
  const m = /^rgba\(([^)]+)\)$/.exec(v);
  assert.ok(m, v);
  return m[1].split(',').map(Number);
}
const over = (top, base) => top.slice(0, 3).map((c, i) => c * top[3] + base[i] * (1 - top[3]));
test('IC-D: アイコンの色は、明るい画面でも暗い画面でも、地・サイドバー・乗せたとき・選んだときの地との差が 3:1 以上。9 色とも値を持ち、色の規則がある', () => {
  const dark = HTML.indexOf('@media (prefers-color-scheme: dark) {');
  const tokens = (text) => Object.fromEntries([...text.matchAll(/^\s+(--[a-z0-9-]+): ([^;]+);/gm)].map((m) => [m[1], m[2].trim()]));
  const light = tokens(HTML.slice(HTML.indexOf(':root {'), HTML.indexOf('\n    }', HTML.indexOf(':root {')) > 0 ? HTML.indexOf('}', HTML.indexOf(':root {')) : dark));
  const night = { ...light, ...tokens(HTML.slice(dark, HTML.indexOf('}', dark))) };
  const keys = P.ICON_COLORS.map((c) => c.key).filter(Boolean);
  for (const [name, t] of [['明', light], ['暗', night]]) {
    for (const k of keys) {
      const c = colorOf(t[`--ic-${k}`]);
      for (const base of ['--bg', '--side']) {
        const b = colorOf(t[base]);
        for (const [what, bg] of [['そのまま', b], ['乗せたとき', over(colorOf(t['--hover']), b)], ['選んだとき', over(colorOf(t['--tint']), b)]]) {
          const r = contrast(c, bg);
          assert.ok(r >= 3, `${name} ${k} ${base} ${what}: ${r.toFixed(2)}`);
        }
      }
    }
  }
  assert.notStrictEqual(night['--ic-red'], light['--ic-red'], '暗い画面の値を読めていない');
  for (const k of keys) assert.ok(HTML.includes(`.pgi[data-color="${k}"], .iclist[data-color="${k}"] .icopt, .icdot[data-color="${k}"] { color: var(--ic-${k}); }`), k);
});
