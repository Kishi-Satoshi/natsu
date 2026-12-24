/*
 * hc-pack.test.js — 持ち出すファイル（src/hc/pack.js。計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 13・14）
 * ブラウザの Web Crypto は Node の物で代え、HTML の中のスクリプトを小さな DOM で動かす。本物の Chromium では tools の外で1度確かめる。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const crypto = require('node:crypto');
const P = require('../src/hc/pack');

const WAV = Buffer.concat([Buffer.from('RIFF'), crypto.randomBytes(1000)]);
const EVIL = '<script>alert(1)</script><img src=x onerror=alert(2)>';
// 利用者が付け直した題名（D77）。題名に HTML が入っていても字のまま出ることを見る
const ITEM = { title: `${EVIL}題名`, startedAt: Date.parse('2026-10-16T01:00:00Z'), atMs: 1200000, by: 'ai', kind: '人格を傷つける言い方かもしれません', from: 1140000, to: 1260000, fullFrom: 900000, fullTo: 1500000, cut: true, bad: 0,
  lines: [{ atMs: 1200000, src: 'loopback', text: `${EVIL}ひみつの発言` }], wav: WAV };
const make = (o = {}) => P.makeHtml({ items: [ITEM], note: `${EVIL}一言`, pass: 'ABCD-EFGH-JKLM-NPQR', madeAt: ITEM.startedAt, ...o });

// HTML の中のスクリプトを動かす → 開いた後の字と、作った部品
async function openWith(html, pass) {
  const made = [];
  const node = (tag) => { const e = { tag, kids: [], hidden: false, textContent: '', value: '', append(...k) { this.kids.push(...k); }, addEventListener(_t, f) { this.run = f; } }; made.push(e); return e; };
  const ids = Object.fromEntries(['ask', 'pass', 'go', 'msg', 'out'].map((i) => [i, node(i)]));
  ids.pass.value = pass;
  const blobs = [];
  const data = [...html.matchAll(/<script type="text\/plain" class="d">([^<]*)<\/script>/g)].map((m) => ({ textContent: m[1] }));
  const ctx = vm.createContext({ document: { getElementById: (i) => ids[i], createElement: node, querySelectorAll: () => data }, crypto: crypto.webcrypto, atob, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, DataView,
    URL: { createObjectURL: (b) => { blobs.push(b); return 'blob:x'; } }, Blob });
  vm.runInContext(/<script>([\s\S]*?)<\/script>\n<\/body>/.exec(html)[1], ctx);
  await ids.ask.run({ preventDefault() {} });
  const text = (e) => e.textContent + e.kids.map(text).join('\n');
  return { msg: ids.msg.textContent, text: text(ids.out), tags: made.map((e) => e.tag), blobs, shown: ids.out.hidden === false && ids.ask.hidden === true };
}

test('合い言葉: 読み違えにくい 32 種の字を 16 字。毎回違い、打ち方の違いはそろえる', () => {
  const all = Array.from({ length: 200 }, P.makePass);
  assert.strictEqual(new Set(all).size, 200);
  for (const p of all) assert.match(p, /^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$/);
  assert.strictEqual(new Set(all.join('').replace(/-/g, '')).size, 32);
  assert.strictEqual(P.flatPass(' ａｂｃｄ efgh-JKLM‐npqr '), 'ABCDEFGHJKLMNPQR');
});

test('相談用のファイル: 平文の題名・文・一言・音声・合い言葉が無く、外と通信できない決まりが入る', async () => {
  const html = await make();
  for (const t of ['題名', 'ひみつ', '一言</', 'onerror', 'ABCD', 'RIFF', WAV.toString('base64').slice(8, 40)]) assert.ok(!html.includes(t), t);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /^default-src 'none'; script-src 'sha256-[^']+'; style-src 'sha256-[^']+'; media-src blob:; base-uri 'none'; form-action 'none'$/);
  const sha = (t) => crypto.createHash('sha256').update(t).digest('base64');
  assert.ok(csp.includes(sha(/<script>([\s\S]*?)<\/script>\n<\/body>/.exec(html)[1])) && csp.includes(sha(/<style>([\s\S]*?)<\/style>/.exec(html)[1])));
  for (const w of ['認定したものではありません', '音声が正しい', '人が確かめて', '相手にも AI を使ったと伝えて', '中身を変えられます', '原本は本人の PC']) assert.ok(html.includes(w), w);
  assert.ok(!/https?:\/\//.test(html));
});

test('合い言葉で開くと、題名・文・一言・音声・縮めた範囲と元の範囲が出る。どこに HTML があっても字のまま', async () => {
  const r = await openWith(await make(), 'abcd efgh jklm npqr');
  assert.strictEqual(r.shown, true, r.msg);
  for (const w of [`${EVIL}題名`, `${EVIL}ひみつの発言`, `${EVIL}一言`, 'AI が挙げた候補', '19:00〜21:00', '元の範囲は 15:00〜25:00', '20:00 PC の音']) assert.ok(r.text.includes(w), w);
  assert.ok(!r.tags.includes('script') && !r.tags.includes('img'));
  assert.deepStrictEqual(Buffer.from(await r.blobs[0].arrayBuffer()), WAV);
});

test('違う合い言葉・1字でも変わったファイルは開かない', async () => {
  const html = await make();
  const bad = await openWith(html, 'ABCD-EFGH-JKLM-NPQS');
  assert.deepStrictEqual([bad.shown, bad.text, /合い言葉を確かめて/.test(bad.msg)], [false, '', true]);
  const cut = html.replace(/(class="d">.{100})(.)/, (_m, a, c) => a + (c === 'A' ? 'B' : 'A'));
  assert.strictEqual((await openWith(cut, 'ABCDEFGHJKLMNPQR')).shown, false);
});

test('音声の無い候補と、大きい中身（塊に分かれる）も開ける', async () => {
  const big = crypto.randomBytes(2 * 1024 * 1024);
  const html = await make({ items: [{ ...ITEM, wav: null }, { ...ITEM, by: 'hand', kind: '', cut: false, wav: big }], no: 2, of: 3 });
  const r = await openWith(html, 'ABCDEFGHJKLMNPQR');
  for (const w of ['この所の音声はありません', '本人が手で残した所', '3 つのファイルの 2 つ目']) assert.ok(r.text.includes(w), w);
  assert.ok(Buffer.from(await r.blobs[0].arrayBuffer()).equals(big));
});

test('80MB を超える分は次のファイルへ。1つだけで超える時は断る', () => {
  const of = (...ns) => { const g = P.groupsOf(ns.map((n) => ({ bytes: n })), 80); return g && g.map((x) => x.map((i) => i.bytes)); };
  assert.deepStrictEqual(of(40, 40, 1, 79, 2), [[40, 40], [1, 79], [2]]);
  assert.strictEqual(of(10, 81), null);
  assert.deepStrictEqual(P.groupsOf([{ bytes: 0 }]).length, 1);
});

// ---------------------------------------------------------------- PC を替える時
async function moved(rows, pass = 'ABCDEFGHJKLMNPQR') {
  const out = [];
  const w = await P.moveWriter({ pass, write: async (b) => { out.push(Buffer.from(b)); } });
  for (const [h, b] of rows) await w.put(h, b);
  await w.close();
  return out;
}
async function back(buf, pass = 'abcd-efgh-jklm-npqr') {
  const got = [];
  const r = await P.readMove({ pass, read: async (at, len) => buf.subarray(at, at + len), each: async (h, b) => { got.push([h, Buffer.from(b)]); } });
  return { ...r, got };
}
const ROWS = [[{ t: 'meta', id: 'a', secret: 'ひみつ' }, Buffer.alloc(0)], [{ t: 'seg', n: 1 }, WAV], [{ t: 'seg', n: 2 }, WAV]];

test('PC を替える時のファイル: 合い言葉で同じ中身が戻り、平文は入らない', async () => {
  const buf = Buffer.concat(await moved(ROWS));
  assert.ok(!buf.includes('ひみつ') && !buf.includes('RIFF') && !buf.includes('meta'));
  const r = await back(buf);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.got, ROWS);
});

test('PC を替える時のファイル: 違う合い言葉・別のファイル・途中で切れた・抜いた・並べ替えたファイルを断る', async () => {
  const p = await moved(ROWS);
  const buf = Buffer.concat(p);
  assert.strictEqual((await back(buf, 'ABCDEFGHJKLMNPQS')).code, 'pass');
  assert.strictEqual((await back(Buffer.from('PK こんにちは、別のファイルです'))).code, 'not-ours');
  assert.strictEqual((await back(buf.subarray(0, 10))).code, 'not-ours');
  for (const cut of [buf.length - 1, buf.length - p[4].length, buf.length - p[4].length + 2]) assert.strictEqual((await back(buf.subarray(0, cut))).code, 'broken', String(cut));
  assert.strictEqual((await back(Buffer.concat([p[0], p[1], p[3], p[4]]))).code, 'broken');
  assert.strictEqual((await back(Buffer.concat([p[0], p[1], p[3], p[2], p[4]]))).code, 'broken');
});
