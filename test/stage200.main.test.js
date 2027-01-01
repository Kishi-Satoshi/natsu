/*
 * stage200.main.test.js — 0.20.0 のメモの画像の main の側（計画 docs/plans/2026-12-02-200.md の Task IM-2・決めたこと 2〜5）
 * src/media.js（形の見分け・上限・書き直し・SHA-256 の名前・一時ファイルから名前を変えて置く・同じ物は1組・Claude に渡す写し・名前の形だけを読む）を
 * 偽の nativeImage と本物の一時フォルダで動かす（本物の nativeImage は tools/electron-smoke で確かめる）。mainlib の readClipImage・mainAsk は本当に動かし、
 * main.js の4つの口と preload の名前と CSP は字で確かめる（clipboard.test.js の clipboard:read-rows と同じ形）。
 * F289・F290・F291・F307・F309・F310。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const media = require('../src/media');
const lib = require('../src/mainlib');
const S = require('../src/security');
const MD = require('../src/memoDoc');

const T = { timeout: 10000 };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---- 試しのバイト（頭だけ本物の形。中身は印の JSON と詰め物）
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function pngBytes(w, h, tag = '', size = 0) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4, 'latin1'); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12);
  ihdr[16] = 8; ihdr[17] = 6;
  const body = Buffer.from(`${tag}\n`);
  const b = Buffer.concat([PNG_SIG, ihdr, body]);
  return size > b.length ? Buffer.concat([b, Buffer.alloc(size - b.length)]) : b;
}
// JPEG: SOI・APP0（長さ 16）・SOF0（縦・横）・印
function jpgBytes(w, h, tag = '', size = 0) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7); sof[9] = 3;
  const b = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from(`${tag}\n`)]);
  return size > b.length ? Buffer.concat([b, Buffer.alloc(size - b.length)]) : b;
}
const gifBytes = () => Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([0x10, 0x00, 0x10, 0x00]), Buffer.alloc(40)]);
const icoBytes = () => Buffer.concat([Buffer.from([0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x10, 0x10]), Buffer.alloc(60)]);
const webpBytes = () => Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.alloc(4), Buffer.from('WEBPVP8 ', 'latin1'), Buffer.alloc(40)]);

// 偽の nativeImage: 何でも開ける（断るのは media.js の仕事）。縦横は PNG の IHDR か JPEG の SOF0 から、ほかは 16×16。
// 書き出すバイトは、頭が本物の形（読み直せる）で、印に「形・縦横・質・元」を持ち、大きさは PNG が 1 画素 0.5 バイト・JPEG が 1 画素 質/200 バイト
function fakeNative() {
  const calls = [];
  const mk = (w, h, seed) => ({
    isEmpty: () => false,
    getSize: () => ({ width: w, height: h }),
    toPNG: () => pngBytes(w, h, JSON.stringify({ k: 'png', w, h, seed }), Math.round(w * h * 0.5)),
    toJPEG: (q) => jpgBytes(w, h, JSON.stringify({ k: 'jpg', w, h, q, seed }), Math.round((w * h * q) / 200)),
    resize: ({ width, height }) => mk(width, height, seed),
  });
  const dimsOf = (buf) => {
    if (buf.subarray(0, 8).equals(PNG_SIG)) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    const at = buf.indexOf(Buffer.from([0xff, 0xc0]));
    if (buf[0] === 0xff && buf[1] === 0xd8 && at > 0) return [buf.readUInt16BE(at + 7), buf.readUInt16BE(at + 5)];
    return [16, 16];
  };
  return {
    calls,
    mk,
    createFromBuffer(buf) { calls.push(buf.length); const [w, h] = dimsOf(buf); return mk(w, h, sha(buf).slice(0, 12)); },
  };
}
const tagOf = (b) => { const s = b.toString('latin1'); const i = s.indexOf('{"k"'); return JSON.parse(s.slice(i, s.indexOf('\n', i))); };

function withDir(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-media-'));
  const dir = media.mediaDir(root);
  try { return fn(dir, root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
async function withDirAsync(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-media-'));
  try { return await fn(media.mediaDir(root), root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const filesIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

test('IM-2「PNG と JPEG だけ」（F289）: GIF・WebP・壊れた物は data/media/ に何も書かずに断る', T, () => withDir((dir) => {
  const N = fakeNative();
  for (const bytes of [gifBytes(), webpBytes(), Buffer.from('not an image at all, just words....'), Buffer.alloc(0), PNG_SIG]) {
    assert.deepStrictEqual(media.ingest(bytes, { dir, nativeImage: N }), { ok: false, code: 'bad-format' }, bytes.subarray(0, 6).toString('latin1'));
  }
  for (const v of ['文字', 12, null, undefined, [1, 2, 3], { length: 3 }]) assert.deepStrictEqual(media.ingest(v, { dir, nativeImage: N }), { ok: false, code: 'bad-format' });
  assert.deepStrictEqual(filesIn(dir), [], '断った物を書いた');
}));

test('IM-2「印」（F309）: PNG・JPEG の印の無い物（ICO など）は nativeImage で開く前に断る', T, () => withDir((dir) => {
  const N = fakeNative();
  for (const bytes of [icoBytes(), gifBytes(), Buffer.concat([Buffer.from('BM'), Buffer.alloc(60)])]) {
    assert.deepStrictEqual(media.ingest(bytes, { dir, nativeImage: N }), { ok: false, code: 'bad-format' });
  }
  assert.deepStrictEqual(N.calls, [], '印の無い物を開いた');
  assert.deepStrictEqual(filesIn(dir), []);
}));

test('IM-2「大きさの上限」（F289）: 20 MB を超えるバイトは断り、ちょうど 20 MB は通す', T, () => withDir((dir) => {
  const N = fakeNative();
  assert.deepStrictEqual(media.ingest(pngBytes(10, 10, 'big', media.MAX_BYTES + 1), { dir, nativeImage: N }), { ok: false, code: 'too-big' });
  assert.deepStrictEqual(N.calls, [], '大きすぎるバイトを開いた');
  assert.deepStrictEqual(filesIn(dir), []);
  assert.strictEqual(media.MAX_BYTES, 20 * 1024 * 1024);
  assert.strictEqual(media.ingest(pngBytes(10, 10, 'edge', media.MAX_BYTES), { dir, nativeImage: N }).ok, true);
}));

test('IM-2「画素の上限」「開く前に断る」（F289・F309）: 縦か横が 8,000 画素を超える PNG・JPEG は、頭の縦横で開く前に断る', T, () => withDir((dir) => {
  const N = fakeNative();
  for (const bytes of [pngBytes(8001, 10), pngBytes(10, 8001), jpgBytes(8001, 10), jpgBytes(10, 9000)]) {
    assert.deepStrictEqual(media.ingest(bytes, { dir, nativeImage: N }), { ok: false, code: 'too-big' });
  }
  assert.deepStrictEqual(N.calls, [], '縦横の上限を開いてから見た');
  assert.deepStrictEqual(filesIn(dir), []);
  // ちょうど 8,000 は通す
  assert.deepStrictEqual(media.ingest(jpgBytes(8000, 2, 'edge'), { dir, nativeImage: N }).w, 8000);
  // 0.20.0 IM-7（計画の決めたこと 14-2）で意図して変えた: クリップボードの画像もバイトで受けて ingest に通すので、開いた画像の縦横の確かめ（ingestImage）は無くした
}));

test('IM-2「書き直す」: PNG は PNG、JPEG は質 92 の JPEG に書き直して置き、名前は書き直した後のバイトの SHA-256', T, () => withDir((dir) => {
  const N = fakeNative();
  const inPng = pngBytes(800, 600, 'exif-like-extra');
  const a = media.ingest(inPng, { dir, nativeImage: N });
  assert.strictEqual(a.ok, true);
  assert.deepStrictEqual([a.w, a.h], [800, 600]);
  assert.ok(MD.isMediaName(a.media) && a.media.endsWith('.png'), a.media);
  const outPng = fs.readFileSync(path.join(dir, a.media));
  assert.notDeepStrictEqual(outPng, inPng, '元のバイトのまま置いた');
  assert.strictEqual(tagOf(outPng).k, 'png');
  assert.strictEqual(a.media, `${sha(outPng)}.png`, '名前が書き直した後のバイトの SHA-256 でない');
  const b = media.ingest(jpgBytes(640, 480, 'photo'), { dir, nativeImage: N });
  assert.ok(b.media.endsWith('.jpg'));
  const outJpg = fs.readFileSync(path.join(dir, b.media));
  assert.deepStrictEqual([tagOf(outJpg).k, tagOf(outJpg).q], ['jpg', 92]);
  assert.strictEqual(b.media, `${sha(outJpg)}.jpg`);
  // 一時ファイルは残らない
  assert.ok(!filesIn(dir).some((f) => f.endsWith('.tmp')), filesIn(dir).join(','));
}));

test('IM-2「1組だけ」（F290）: 同じ画像を2回取り込むと名前は同じで、ファイルは原本と写しの1組だけ（2回目は書かない）', T, () => withDir((dir) => {
  const N = fakeNative();
  let opens = 0;
  const spy = { ...fs, openSync: (...a) => { opens += 1; return fs.openSync(...a); } };
  const bytes = pngBytes(300, 200, 'same');
  const a = media.ingest(bytes, { dir, nativeImage: N, fs: spy });
  const after1 = opens;
  const b = media.ingest(bytes, { dir, nativeImage: N, fs: spy });
  assert.deepStrictEqual(b, a);
  assert.strictEqual(opens, after1, '同じ名前のファイルを書き直した');
  const hash = a.media.slice(0, 64);
  assert.deepStrictEqual(filesIn(dir), [`${hash}.ai.png`, `${hash}.png`]);
}));

test('IM-2「写しは 2576 画素まで」（F310）: 長い辺が 2576 を超える画像の写しは長い辺 2576 に縮め、比を保つ。小さい画像はそのままの縦横で同じ形', T, () => withDir((dir) => {
  const N = fakeNative();
  const small = media.ingest(pngBytes(800, 600, 's'), { dir, nativeImage: N });
  const sAi = media.readAi(dir, small.media);
  assert.strictEqual(sAi.mimeType, 'image/png');
  assert.deepStrictEqual([tagOf(sAi.bytes).w, tagOf(sAi.bytes).h], [800, 600]);
  const wide = media.ingest(jpgBytes(4000, 1000, 'w'), { dir, nativeImage: N });
  const wAi = tagOf(media.readAi(dir, wide.media).bytes);
  assert.deepStrictEqual([wAi.k, wAi.w, wAi.h], ['jpg', 2576, 644]);
  const tall = media.ingest(pngBytes(300, 3000, 't'), { dir, nativeImage: N });
  const tAi = tagOf(media.readAi(dir, tall.media).bytes);
  assert.deepStrictEqual([tAi.w, tAi.h], [258, 2576]);
  assert.deepStrictEqual([wide.w, wide.h], [4000, 1000], '原本の縦横を答えていない');
}));

test('IM-2「写しは 1 MB まで」（F310）: 写しが 1 MB を超えるときは JPEG にして質を下げ、それでも超えれば縮めて 1 MB 以下にする', T, () => withDir((dir) => {
  const N = fakeNative();
  // 4000×3000 の PNG: 2576×1932 の PNG は 2.5 MB → JPEG 85・70・55 も超える → 3/4 に縮めて質 70 で 1 MB 以下
  const r = media.ingest(pngBytes(4000, 3000, 'shot'), { dir, nativeImage: N });
  assert.strictEqual(r.ok, true);
  const ai = media.readAi(dir, r.media);
  assert.strictEqual(ai.mimeType, 'image/jpeg');
  assert.ok(ai.bytes.length <= media.AI_MAX_BYTES, `写しが ${ai.bytes.length} バイト`);
  const t = tagOf(ai.bytes);
  assert.deepStrictEqual([t.k, t.w, t.h, t.q], ['jpg', 1932, 1449, 70]);
  assert.strictEqual(media.AI_MAX_BYTES, 1024 * 1024);
  assert.strictEqual(media.AI_EDGE, 2576);
  // 原本は PNG のまま・写しは .ai.jpg（読む所は両方を見る）
  const hash = r.media.slice(0, 64);
  assert.deepStrictEqual(filesIn(dir), [`${hash}.ai.jpg`, `${hash}.png`]);
}));

test('IM-2「名前の形」（F291）: 原本と写しを読むのは名前の形に合う物だけ（../・別の拡張子・大文字・写しの名前は読まない）', T, () => withDir((dir, root) => {
  const N = fakeNative();
  const r = media.ingest(pngBytes(20, 10, 'n'), { dir, nativeImage: N });
  const ok = media.readOriginal(dir, r.media);
  assert.deepStrictEqual([ok.ok, ok.type], [true, 'image/png']);
  assert.deepStrictEqual(ok.bytes, fs.readFileSync(path.join(dir, r.media)));
  // 形に合わない名前の所に本当にファイルを置いても読まない
  const hex = 'c'.repeat(64);
  fs.writeFileSync(path.join(root, 'data', `${hex}.png`), 'outside');
  fs.writeFileSync(path.join(dir, `${hex.toUpperCase()}.png`), 'upper');
  fs.writeFileSync(path.join(dir, `${hex}.gif`), 'gif');
  for (const name of [`../${hex}.png`, `..\\${hex}.png`, `${hex.toUpperCase()}.png`, `${hex}.gif`, `${r.media.slice(0, 64)}.ai.png`, '', null, 5]) {
    assert.deepStrictEqual(media.readOriginal(dir, name), { ok: false, code: 'missing' }, String(name));
    assert.deepStrictEqual(media.readAi(dir, name), { ok: false, code: 'missing' }, String(name));
  }
  assert.deepStrictEqual(media.readOriginal(dir, `${'d'.repeat(64)}.jpg`), { ok: false, code: 'missing' });
}));

test('IM-2「読む前に大きさを見る」: 選んだファイルは、20 MB を超えればメモリへ読まずに断る', T, () => withDir((dir, root) => {
  const N = fakeNative();
  let reads = 0;
  const spy = { ...fs, readFileSync: (...a) => { reads += 1; return fs.readFileSync(...a); }, statSync: (p) => (p.endsWith('huge.png') ? { size: media.MAX_BYTES + 1 } : fs.statSync(p)) };
  const huge = path.join(root, 'huge.png');
  fs.writeFileSync(huge, pngBytes(10, 10, 'h'));
  assert.deepStrictEqual(media.ingestFile(huge, { dir, nativeImage: N, fs: spy }), { ok: false, code: 'too-big' });
  assert.strictEqual(reads, 0, '大きすぎるファイルを読んだ');
  const fine = path.join(root, 'fine.jpg');
  fs.writeFileSync(fine, jpgBytes(30, 20, 'f'));
  assert.strictEqual(media.ingestFile(fine, { dir, nativeImage: N, fs: spy }).ok, true);
  assert.deepStrictEqual(media.ingestFile(path.join(root, 'nope.png'), { dir, nativeImage: N, fs: spy }), { ok: false, code: 'bad-format' });
}));

test('IM-2「パスを返さない」: ファイルを選ぶ窓からの取り込みの答えは media・w・h だけで、選んだ道を返さない。やめたら canceled', T, () => withDirAsync(async (dir, root) => {
  const N = fakeNative();
  const file = path.join(root, 'スクリーンショット.png');
  fs.writeFileSync(file, pngBytes(40, 30, 'p'));
  const r = await media.pick(async () => file, { dir, nativeImage: N });
  assert.deepStrictEqual(Object.keys(r).sort(), ['h', 'media', 'ok', 'w']);
  assert.ok(!JSON.stringify(r).includes(root.replace(/\\/g, '\\\\')) && !JSON.stringify(r).includes('スクリーンショット'), '選んだ道を返した');
  assert.deepStrictEqual(await media.pick(async () => null, { dir, nativeImage: N }), { ok: false, code: 'canceled' });
  assert.deepStrictEqual(await media.pick(async () => undefined, { dir, nativeImage: N }), { ok: false, code: 'canceled' });
}));

test('IM-2: 書けなかったら write-failed で、名前を答えない', T, () => withDir((dir) => {
  const N = fakeNative();
  const broken = { ...fs, renameSync: () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); } };
  assert.deepStrictEqual(media.ingest(pngBytes(5, 5, 'w'), { dir, nativeImage: N, fs: broken }), { ok: false, code: 'write-failed' });
  assert.ok(!filesIn(dir).some((f) => f.endsWith('.tmp')), '一時ファイルが残った');
}));

// 0.20.0 IM-7（計画の決めたこと 14-2・F315・F316）で意図して変えた: ingestImage を外し、readClipImage の3つの答えを media.fromClip で口の答えにする
test('IM-7「答えを分ける」（F315・F316）: fromClip はバイトを ingest に通し、画像が無ければ no-image、読めなければ clip-unreadable', T, () => withDir((dir) => {
  const N = fakeNative();
  const r = media.fromClip({ bytes: pngBytes(120, 80, 'clip') }, { dir, nativeImage: N });
  assert.deepStrictEqual([r.ok, r.w, r.h, r.media.endsWith('.png')], [true, 120, 80, true]);
  for (const c of [{ none: true }, null, undefined, {}]) assert.deepStrictEqual(media.fromClip(c, { dir, nativeImage: N }), { ok: false, code: 'no-image' });
  assert.deepStrictEqual(media.fromClip({ unreadable: true }, { dir, nativeImage: N }), { ok: false, code: 'clip-unreadable' });
  assert.deepStrictEqual(media.fromClip({ bytes: pngBytes(8001, 10) }, { dir, nativeImage: N }), { ok: false, code: 'too-big' });
  assert.strictEqual(media.ingestImage, undefined, 'ingestImage が残っている');
}));

// ---- mainlib と main.js の口（F307）
// Electron 45 の main の clipboard の形（本物で確かめた: 計画 R18・R21）: read() は ClipboardItem の並びの Promise。getType は Blob の Promise で、無い型は投げる。
// 中身の無いクリップボードは types: [] の項目1つ。readImage・readHTML・availableFormats は無い
function clip45(items, { readThrows = false } = {}) {
  return {
    readText: async () => '', writeText: async () => {}, has: () => false, clear: () => {}, write: async () => {},
    read: () => (readThrows ? Promise.reject(new Error('x')) : Promise.resolve(items.map((it) => ({
      get types() { return Object.keys(it); },
      getType: (t) => (t in it ? (it[t] instanceof Error ? Promise.reject(it[t]) : Promise.resolve(it[t])) : Promise.reject(new Error(`The type '${t}' was not found`))),
    })))),
  };
}
const blobOf = (b, size = b.length) => {
  let reads = 0;
  return { size, type: 'image/png', arrayBuffer: async () => { reads += 1; return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, get reads() { return reads; } };
};
test('IM-2「Promise でも読む」（F307・F315・Electron 45 の形で読む）: readClipImage は read() の並びの image/png の項目のバイトを返す。字・HTML の項目が先にあっても', T, async () => {
  const png = pngBytes(3, 2, 'c');
  const r = await lib.readClipImage(clip45([{ 'text/plain': 'x' }, { 'text/html': '<b>x</b>', 'image/png': blobOf(png) }]), 1000);
  assert.ok(r && Buffer.isBuffer(r.bytes) && r.bytes.equals(png), `バイトが読めない: ${JSON.stringify(r)}`);
  assert.deepStrictEqual(Object.keys(r), ['bytes']);
});
test('IM-7「字の項目が先」（F315）: image/png を持たない項目は読まない', T, async () => {
  const png = pngBytes(3, 2, 'c');
  const r = await lib.readClipImage(clip45([{ 'text/plain': 'x', 'text/html': '<b>x</b>' }, { 'image/png': blobOf(png) }]), 1000);
  assert.ok(r && r.bytes && r.bytes.equals(png));
});
test('IM-7「画像が無い」（F315・F316）: image/png の項目が無い・types が空なら none', T, async () => {
  assert.deepStrictEqual(await lib.readClipImage(clip45([{}]), 1000), { none: true });
  assert.deepStrictEqual(await lib.readClipImage(clip45([{ 'text/plain': 'x' }]), 1000), { none: true });
  assert.deepStrictEqual(await lib.readClipImage(clip45([]), 1000), { none: true });
});
test('IM-7「読めない」（F315・F316）: 画像の型はあるのに空・大きすぎる・getType が投げる・read が投げるなら unreadable。大きすぎるときはバイトを読まない', T, async () => {
  const png = pngBytes(3, 2, 'c');
  assert.deepStrictEqual(await lib.readClipImage(clip45([{ 'image/png': blobOf(Buffer.alloc(0)) }]), 1000), { unreadable: true });
  const big = blobOf(png, 1001);
  assert.deepStrictEqual(await lib.readClipImage(clip45([{ 'image/png': big }]), 1000), { unreadable: true });
  assert.strictEqual(big.reads, 0, '大きすぎる画像のバイトを読んだ');
  assert.deepStrictEqual(await lib.readClipImage(clip45([{ 'image/png': new Error('x') }]), 1000), { unreadable: true });
  assert.deepStrictEqual(await lib.readClipImage(clip45([], { readThrows: true }), 1000), { unreadable: true });
  assert.deepStrictEqual(await lib.readClipImage({}, 1000), { unreadable: true });
});
// F313: main が clipboard に呼ぶ口は mainlib.CLIP_CALLS だけ（Electron 45 の main の clipboard に無い口を呼ばない。注の字は数えない）
test('IM-7「呼ぶ口」（F313）: main の側のファイルが clip.・clipboard. に呼ぶ口は CLIP_CALLS の中だけで、CLIP_CALLS は Electron 45 にある口だけ', T, () => {
  // 0.22.0 AUDIT AU-8（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）で意図して変えた: write を足した（copyPrivate の代わりの書き方が、Ctrl+C の文字と HTML を
  // ClipboardItem の並びで書く。Electron 45 の main の clipboard にある口。electron-smoke の 21 が本物にあるかを見る）
  assert.deepStrictEqual([...lib.CLIP_CALLS], ['readText', 'writeText', 'read', 'write', 'clear']);   // clear: パスワードの列の clearSecret（計画 2026-12-26-password）
  assert.ok(Object.isFrozen(lib.CLIP_CALLS));
  const E45 = ['clear', 'has', 'read', 'readText', 'write', 'writeText'];
  assert.deepStrictEqual(lib.CLIP_CALLS.filter((n) => !E45.includes(n)), [], 'Electron 45 に無い口がある');
  const dir = path.join(__dirname, '..', 'src');
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== 'renderer') walk(p); } else if (f.name.endsWith('.js')) files.push(p); } };
  walk(dir);
  const seen = new Set();
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    for (const m of code.matchAll(/\bclip(?:board)?\.([A-Za-z]+)\(/g)) seen.add(`${path.relative(dir, f)}:${m[1]}`);
  }
  const bad = [...seen].filter((x) => !lib.CLIP_CALLS.includes(x.split(':')[1]));
  assert.deepStrictEqual(bad, [], 'CLIP_CALLS に無い口を呼んでいる');
  assert.ok([...seen].some((x) => x.endsWith(':read')), 'read を呼んでいない（数え方が壊れている）');
});

test('IM-2「主の窓だけ」（F307）: mainAsk は頼んだのが主の窓のときだけ真。focus を求めたときは窓が前にあるときだけ', T, () => {
  const wc = {};
  const win = (focused, destroyed = false) => ({ webContents: wc, isFocused: () => focused, isDestroyed: () => destroyed });
  assert.strictEqual(lib.mainAsk({ sender: wc }, win(true), true), true);
  assert.strictEqual(lib.mainAsk({ sender: wc }, win(false), true), false, '窓が後ろでも Ctrl+V の画像を読んだ');
  assert.strictEqual(lib.mainAsk({ sender: wc }, win(false), false), true, '窓が後ろだと落とせない');
  assert.strictEqual(lib.mainAsk({ sender: {} }, win(true), false), false, 'ほかの窓の頼みに答えた');
  assert.strictEqual(lib.mainAsk({ sender: {} }, win(true), true), false);
  assert.strictEqual(lib.mainAsk({ sender: wc }, win(true, true), false), false);
  assert.strictEqual(lib.mainAsk({ sender: wc }, null, false), false);
});

const mainSrc = () => fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const handler = (m, name) => {
  const at = m.indexOf(`ipcMain.handle('${name}'`);
  assert.ok(at > 0, `${name} の受け口が無い`);
  return m.slice(at, m.indexOf('\n  });', at));
};

test('IM-2「主の窓だけ」「前になくても落とせる」（F307）: main の4つの口は mainAsk で主の窓を見て、前にあるかを見るのは media:from-clipboard だけ', T, () => {
  const m = mainSrc();
  assert.ok(handler(m, 'media:from-clipboard').includes('if (!lib.mainAsk(e, mainWin, true)) return BAD_SENDER;'));
  for (const name of ['media:put', 'media:pick', 'media:read']) {
    const body = handler(m, name);
    assert.ok(body.includes('if (!lib.mainAsk(e, mainWin, false)) return BAD_SENDER;'), `${name} が主の窓かを見ていない・前にあるかを求めた`);
    assert.ok(!body.includes('isFocused'), name);
  }
  assert.ok(/const BAD_SENDER = Object\.freeze\(\{ ok: false, code: 'bad-sender' \}\);/.test(m));
  // 0.20.0 IM-7（決めたこと 14-2）で意図して変えた: Electron 45 の形で読んだ3つの答えを media.fromClip で口の答えにする
  assert.ok(handler(m, 'media:from-clipboard').includes('return mediaTook(media.fromClip(await lib.readClipImage(clipboard, media.MAX_BYTES), mediaOpts()));'), 'mainlib.readClipImage で読んでいない');   // 0.20.0 IM-4: mediaTook で包んだ
  assert.ok(handler(m, 'media:put').includes('return mediaTook(media.ingest(bytes, mediaOpts()));'));
  assert.ok(handler(m, 'media:read').includes('return media.readOriginal(mediaDirOf(), name);'));
  const pick = handler(m, 'media:pick');
  assert.ok(pick.includes('return mediaTook(await media.pick(') && pick.includes("extensions: ['png', 'jpg', 'jpeg']"), pick);
  assert.ok(!/clipboard\.(write|writeText|writeHTML|writeImage)\(/.test(m), 'main.js が clipboard に直に書いている');
});

test('IM-2: preload は4つの口を mediaFromClipboard・mediaPut・mediaPick・mediaRead の名前で出す', T, () => {
  const pre = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
  for (const line of [
    "  mediaFromClipboard: () => ipcRenderer.invoke('media:from-clipboard'),",
    "  mediaPut: (bytes) => ipcRenderer.invoke('media:put', bytes),",
    "  mediaPick: () => ipcRenderer.invoke('media:pick'),",
    "  mediaRead: (name) => ipcRenderer.invoke('media:read', typeof name === 'string' ? name : ''),",
  ]) assert.ok(pre.includes(line), line);
});

test('IM-2「CSP の字」: 画面の CSP の img-src は data: と blob: だけ', T, () => {
  const parts = S.cspFor('<p>x</p>').split('; ');
  assert.deepStrictEqual(parts.filter((d) => d.startsWith('img-src')), ['img-src data: blob:']);
});

// ---------------- 0.20.0 IM-4（計画 docs/plans/2026-12-02-200.md の決めたこと 10・RF16）: 消す
const J = require('../src/jsonfile');
const pendingIn = (root) => media.makePending({ file: media.pendingPath(root), J });
const placeImage = (dir, N, tag) => media.ingest(pngBytes(20, 10, tag), { dir, nativeImage: N });

test('IM-4「置く前に控える」（F304）: 取り込みは、ファイルを置く前に名前を控えへ書く。書けなければ置かない', T, () => withDir((dir) => {
  const N = fakeNative();
  const order = [];
  const spy = { ...fs, openSync: (...a) => { order.push('open'); return fs.openSync(...a); } };
  const r = media.ingest(pngBytes(30, 20, 'first'), { dir, nativeImage: N, fs: spy, note: (name) => { order.push(`note:${name}`); return true; } });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(order[0], `note:${r.media}`, `控えより先にファイルを開いた: ${order.join(',')}`);
  assert.ok(order.length > 1);
  const no = media.ingest(pngBytes(30, 20, 'refused'), { dir, nativeImage: N, note: () => false });
  assert.deepStrictEqual(no, { ok: false, code: 'write-failed' });
  assert.deepStrictEqual(filesIn(dir).filter((f) => !f.startsWith(r.media.slice(0, 64))), [], '控えに書けないのに置いた');
}));

test('IM-4「落ちた後も消える」（F304）: 控えの名前は data/media-pending.json に残り、次の起動で読める。確かめた名前は外せる', T, () => withDir((dir, root) => {
  const a = pendingIn(root);
  const n1 = `${'1'.repeat(64)}.png`; const n2 = `${'2'.repeat(64)}.jpg`;
  assert.strictEqual(a.add([n1, n2, 'bad.png']), true);
  const v = JSON.parse(fs.readFileSync(media.pendingPath(root), 'utf8'));
  assert.deepStrictEqual([v.v, v.names.map((x) => x.media)], [1, [n1, n2]]);
  const b = pendingIn(root);   // 次の起動
  assert.deepStrictEqual(b.list(), [n1, n2]);
  assert.strictEqual(b.remove([n1]), true);
  assert.deepStrictEqual(pendingIn(root).list(), [n2]);
}));

test('IM-4「取り消すと消える」「使っている物は残す」（F292）: 確かめて使っていない名前の原本と写しを消し、使っている物は残す。どちらも控えから外す', T, () => withDirAsync(async (dir, root) => {
  const N = fakeNative();
  const pending = pendingIn(root);
  const a = placeImage(dir, N, 'only-this-meeting');
  const b = placeImage(dir, N, 'used-elsewhere');
  const big = media.ingest(pngBytes(4000, 3000, 'ai-jpg'), { dir, nativeImage: N });   // 写しが .ai.jpg の物も消す
  pending.add([a.media, b.media, big.media]);
  const asked = [];
  const r = await media.sweep([a.media, b.media, big.media], { dir, pending, used: async (names) => { asked.push(...names); return new Set([b.media]); } });
  assert.deepStrictEqual(r, { removed: [a.media, big.media], kept: [b.media] });
  assert.deepStrictEqual(asked, [a.media, b.media, big.media]);
  const hb = b.media.slice(0, 64);
  assert.deepStrictEqual(filesIn(dir), [`${hb}.ai.png`, `${hb}.png`], '使っていない画像が残った・使っている画像を消した');
  assert.deepStrictEqual(pending.list(), []);
}));

test('IM-4: 使っているかを DB が答えないときは何も消さず控えを残す（次の起動で続ける）。締めたときの確かめ（消さない）は使っている名前だけを控えから外す', T, () => withDirAsync(async (dir, root) => {
  const N = fakeNative();
  const pending = pendingIn(root);
  const a = placeImage(dir, N, 'a'); const b = placeImage(dir, N, 'b');
  pending.add([a.media, b.media]);
  const before = filesIn(dir);
  assert.strictEqual(await media.sweep([a.media, b.media], { dir, pending, used: async () => { throw Object.assign(new Error('db'), { code: 'db-down' }); } }), null);
  assert.deepStrictEqual([filesIn(dir), pending.list()], [before, [a.media, b.media]]);
  const r = await media.sweep([a.media, b.media], { dir, pending, used: async () => new Set([a.media]), deleteUnused: false });
  assert.deepStrictEqual(r, { removed: [], kept: [a.media] });
  assert.deepStrictEqual([filesIn(dir), pending.list()], [before, [b.media]]);
}));

test('IM-4「締め済みは消さない」（F305）: 取り消しの画像は DB の取り消しの答えを待ってから確かめる（締め終わったページの画像は使っているので残る）', T, () => withDirAsync(async (dir, root) => {
  const N = fakeNative();
  const pending = pendingIn(root);
  const a = placeImage(dir, N, 'finalizing');
  let finalized = false;
  let done;
  const purging = new Promise((r) => { done = r; });
  const run = media.discardImages([a.media], { pending, purge: () => purging, dir, used: async () => new Set(finalized ? [a.media] : []) });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(pending.list(), [a.media], '消す前に控えに入れていない');
  finalized = true; done(true);   // 締め終わったので DB は消さず、ページのメモが画像を使う
  assert.deepStrictEqual(await run, { removed: [], kept: [a.media] });
  assert.ok(filesIn(dir).includes(a.media), '締め終わったページの画像を消した');
  // DB の取り消しが書けなければ、何も消さず控えに残す
  const b = placeImage(dir, N, 'db-down');
  assert.strictEqual(await media.discardImages([b.media], { pending, purge: async () => false, dir, used: async () => new Set() }), null);
  assert.ok(filesIn(dir).includes(b.media) && pending.list().includes(b.media));
}));

test('IM-4「一時ファイル」: 起動のときに data/media/ の一時ファイル（*.tmp）だけを消す', T, () => withDir((dir) => {
  const N = fakeNative();
  const a = placeImage(dir, N, 'keep');
  fs.writeFileSync(path.join(dir, `${a.media}.123.abcdef.tmp`), 'x');
  fs.writeFileSync(path.join(dir, `${'9'.repeat(64)}.ai.jpg.9.ff.tmp`), 'x');
  assert.strictEqual(media.sweepTemps(dir), 2);
  assert.ok(!filesIn(dir).some((f) => f.endsWith('.tmp')));
  assert.ok(filesIn(dir).includes(a.media));
  assert.strictEqual(media.sweepTemps(path.join(dir, 'nope')), 0);
}));

test('IM-4「残った下書き」（F306）: 使っているかは、録音中・録音の前のメモと PC に残る下書きのメモの行（子の中も）でも見る', T, () => {
  const a = `${'a'.repeat(64)}.png`; const b = `${'b'.repeat(64)}.jpg`; const c = `${'c'.repeat(64)}.png`;
  const im = (id, m) => ({ id, type: 'image', text: '', media: m, w: 1, h: 1, citeState: 'manual' });
  const docs = [null, [im('m1', a)], [{ id: 'm1', type: 'bullet', text: '親', citeState: 'manual', children: [im('m2', b)] }]];
  assert.deepStrictEqual([...media.usedIn([a, b, c], docs)].sort(), [a, b]);
  assert.deepStrictEqual(media.imageNamesOf(docs[2]), [b]);
  assert.deepStrictEqual(media.imageNamesOf('x'), []);
  // main は下書きの全部（読めない下書きがあれば消さない）と録音中・録音の前のメモと DB の答えを合わせる
  const m = mainSrc();
  const used = m.slice(m.indexOf('async function mediaUsed('), m.indexOf('\n}\n', m.indexOf('async function mediaUsed(')));
  assert.ok(used.includes("await db.call('media.inUse', { names })"), 'DB に聞いていない');
  assert.ok(used.includes('const docs = [...draftMemoDocs(), ...(live ? [meeting && meeting.memoDoc, prep && prep.memoDoc] : [])];') && used.includes('media.usedIn(names, docs)'), '録音中・録音の前・下書きを見ていない');
  // 控えから外すだけの確かめ（消さない）は、落ちても残る所（DB と下書き）だけで数える（録音の前のメモの画像を外した後に落ちると消せない: F304・IM-4-R3）
  assert.ok(m.includes('used: (list) => mediaUsed(list, deleteUnused), deleteUnused,'), '控えから外すだけの確かめで録音の前のメモを数える');
  // 取り込めたら、しばらく後に使っている名前を控えから外す（保存したページに貼ってすぐ行を消しても、次の起動で消さない: AQ200-13・IM-4-R4）
  for (const h of ['media:from-clipboard', 'media:put', 'media:pick']) assert.ok(handler(m, h).includes('return mediaTook('), `${h} の後に確かめない`);
  assert.ok(m.includes('const mediaTook = (r) => { if (r && r.ok) mediaConfirmLater(); return r; };'));
  const drafts = m.slice(m.indexOf('function draftMemoDocs('), m.indexOf('\n}\n', m.indexOf('function draftMemoDocs(')));
  assert.ok(drafts.includes('store.draftFiles()') && drafts.includes("r.state === 'unreadable'") && drafts.includes('throw'), '読めない下書きで消してしまう');
});

test('IM-4「取り消すと消える」（F292）・「録音前」（F293）・「終了・落ちた後の録音前」（F304）: main は取り消し・録音の前のタブを閉じる・起動のときに画像を片付ける', T, () => {
  const m = mainSrc();
  const discard = m.slice(m.indexOf('function discardMeeting('), m.indexOf('\n}\n', m.indexOf('function discardMeeting(')));
  assert.ok(discard.includes('const images = media.imageNamesOf(m.memoDoc);') && discard.includes('media.discardImages(images, { pending: mediaPending(), purge: () => purging,'), '取り消しで画像を片付けない');
  const unprep = m.slice(m.indexOf('function unprepareMeeting('), m.indexOf('\n}\n', m.indexOf('function unprepareMeeting(')));
  assert.ok(unprep.includes('const images = media.imageNamesOf(prep.memoDoc);') && unprep.includes('if (images.length) mediaSweep(images, true);'), '録音の前のタブを閉じても画像を消さない');
  assert.ok(unprep.indexOf('prep = null;') < unprep.indexOf('mediaSweep('), '録音の前のメモを使っていると数えたまま確かめる');
  const boot = m.slice(m.indexOf('const startupWork = (async () => {'), m.indexOf('})();', m.indexOf('const startupWork = (async () => {')));
  assert.ok(boot.includes('media.sweepTemps(mediaDirOf());'), '起動のときに一時ファイルを消さない');
  assert.ok(boot.includes('const left = mediaPending().list(); if (left && left.length) await mediaSweep(left, true);'), '起動のときに控えの名前を片付けない');
  assert.ok(boot.indexOf('recoverDraftIfAny()') < boot.indexOf('mediaPending().list()'), '下書きの復旧より先に片付ける（復旧するページの画像を消す）');
  assert.ok(m.includes("const mediaOpts = () => ({ dir: mediaDirOf(), nativeImage, note: (name) => mediaPending().add([name]) });"), '取り込みが控えに書かない');
});

// ---------------- 0.20.0 IM-5（計画 docs/plans/2026-12-02-200.md の決めたこと 8・AQ200-12・F294・F308）: 要約に画像を渡す
const K = require('../src/claude-cli');
const { spawn: spawnReal } = require('node:child_process');
const FAKE_CLAUDE = path.join(__dirname, 'helpers', 'fake-claude.js');
function fakeClaude(extra = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-im5-'));
  const log = path.join(d, 'claude.log');
  const cwd = path.join(d, 'claude-run'); fs.mkdirSync(cwd);
  const env = { ...process.env, FAKE_CLAUDE_MODE: 'ok', FAKE_CLAUDE_LOG: log, ...extra };
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  // Electron の Node（ELECTRON_RUN_AS_NODE=1。CI の electron-smoke）で回すと process.execPath は electron.exe で、childEnv が ELECTRON_RUN_AS_NODE を外すので、
  // 偽の claude を Node として起こすためにテストの側でだけ戻す（test/claude-cli.test.js の spawnFake と同じ。Node で回すときは何も足さない）
  const spawn = (c, a, o) => spawnReal(c, a, process.versions.electron ? { ...o, env: { ...o.env, ELECTRON_RUN_AS_NODE: '1' } } : o);
  return { cmd: process.execPath, preArgs: [FAKE_CLAUDE], spawn, env, cwd, lines, done: () => fs.rmSync(d, { recursive: true, force: true }) };
}
const SUM_INPUT = '【会議の文字起こし】\n本日の議題は進捗の確認です。\n\n上記から、次の構成のMarkdown議事録を作成してください。';
const pic = (n, size = 30) => ({ label: `［画像 ${n}］`, mimeType: 'image/png', data: Buffer.alloc(size, n).toString('base64') });
const GUARDS = ['--no-session-persistence', '--safe-mode', '--system-prompt', '--tools', '--disallowedTools', '--strict-mcp-config', '--permission-mode', '--disable-slash-commands', '--max-turns', '--model'];

test('IM-5「今までと同じ」（F294）: 画像が無い要約は、引数も標準入力も 0.19.0 と同じ（stream-json にしない・答えに images を付けない）', { timeout: 20000 }, async () => {
  for (const images of [undefined, [], [{ label: 'x', mimeType: 'image/gif', data: 'AA==' }]]) {
    const f = fakeClaude();
    try {
      const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images });
      assert.strictEqual(r.ok, true);
      assert.ok(!('images' in r), JSON.stringify(Object.keys(r)));
      const p = f.lines().find((l) => l.kind === 'p');
      assert.deepStrictEqual(p.args, K.summaryArgs('S'));
      assert.strictEqual(p.stdinBytes, Buffer.byteLength(SUM_INPUT));
      assert.ok(!f.lines().some((l) => l.kind === 'stream'), '画像が無いのに stream-json で呼んだ');
    } finally { f.done(); }
  }
});

test('IM-5「番号の字」（F294・F302）: 画像のある要約は1行の利用者の言葉で、字の塊（指示・画像の案内・今の入力）の後に「［画像 n］」の字の塊と画像の塊を組にして渡す', { timeout: 20000 }, async () => {
  const f = fakeClaude({ FAKE_CLAUDE_STDIN: '1' });
  try {
    const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images: [pic(1), pic(3)] });
    assert.deepStrictEqual([r.ok, r.images], [true, { sent: 2, dropped: 0 }]);
    assert.match(r.text, /画像 2 枚を見た/);
    const s = f.lines().find((l) => l.kind === 'stream');
    assert.deepStrictEqual(s.args, K.imageSummaryArgs('S'));
    assert.strictEqual(s.lines, 1, '1行でない');
    assert.deepStrictEqual(s.blocks.map((b) => (b.type === 'image' ? `image:${b.mediaType}` : b.text.startsWith(K.ASK) ? 'lead' : b.text)), ['lead', '［画像 1］', 'image:image/png', '［画像 3］', 'image:image/png']);
    assert.strictEqual(s.blocks[0].text, `${K.ASK}\n\n${K.IMAGE_LEAD}\n\n${SUM_INPUT}`);
    assert.strictEqual(s.blocks[2].dataLen, pic(1).data.length);
    assert.ok(!f.lines().some((l) => l.kind === 'p'), '画像の形で成ったのに呼び直した');
  } finally { f.done(); }
});

test('IM-5「守りの引数」（F308）: 画像の要約の引数にも守りの引数が全部あり、指示（ASK）は引数に無く、答えに入力を返させない', () => {
  const a = K.imageSummaryArgs('S');
  const b = K.summaryArgs('S');
  for (const g of GUARDS) assert.ok(a.includes(g), `${g} が無い`);
  for (const g of GUARDS.filter((x) => !['--tools'].includes(x))) assert.strictEqual(a[a.indexOf(g) + 1], b[b.indexOf(g) + 1], g);
  assert.strictEqual(a[a.indexOf('--tools') + 1], '');
  assert.ok(!a.includes(K.ASK) && !a.includes('--replay-user-messages') && a.includes('--verbose'));
  assert.deepStrictEqual([a[a.indexOf('--input-format') + 1], a[a.indexOf('--output-format') + 1], a[0]], ['stream-json', 'stream-json', '-p']);
});

test('IM-5「result の行だけ」（F308）: 答えは最後の "type":"result" の行だけを読む（後ろにほかの型の行があっても）', { timeout: 20000 }, async () => {
  const out = ['{"type":"system"}', '{"type":"result","is_error":false,"result":"本文"}', '{"type":"rate_limit_event","is_error":false}', 'not json'].join('\n');
  assert.deepStrictEqual(K.resultLineOf(out), { type: 'result', is_error: false, result: '本文' });
  assert.strictEqual(K.resultLineOf('{"type":"assistant","result":"x"}\n'), null);
  const f = fakeClaude();
  try {
    const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images: [pic(1)] });
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(f.lines().filter((l) => l.kind === 'p').length, 0, 'result の行を読めずに呼び直した');
  } finally { f.done(); }
});

test('IM-5「画像を外して呼び直す」（F308）: 画像の要約が Claude Code の失敗・古い版・答えが読めないで終わると、画像を外して1回だけ呼び直して成る。上限では呼び直さない', { timeout: 30000 }, async () => {
  for (const [mode, why] of [['imgfail', 'failed'], ['badflag', 'old-version'], ['garbage', 'bad-reply']]) {
    const f = fakeClaude({ FAKE_CLAUDE_IMAGE_MODE: mode });
    try {
      const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images: [pic(1), pic(2)] });
      assert.deepStrictEqual([r.ok, r.images], [true, { sent: 0, dropped: 2, retried: why }], mode);
      assert.deepStrictEqual(f.lines().map((l) => l.kind), ['stream', 'p'], mode);
      assert.deepStrictEqual(f.lines()[1].args, K.summaryArgs('S'), `${mode}: 呼び直しが 0.19.0 の形でない`);
    } finally { f.done(); }
  }
  const f = fakeClaude({ FAKE_CLAUDE_IMAGE_MODE: 'imglimit' });
  try {
    const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images: [pic(1)] });
    assert.deepStrictEqual([r.ok, r.code], [false, 'limit']);
    assert.deepStrictEqual(f.lines().map((l) => l.kind), ['stream'], '上限なのに呼び直した');
  } finally { f.done(); }
});

test('IM-5「外して成る」（F294）: 送る1行が STDIN_MAX − 256 KB を超える分は後ろの画像から外し、要約は成る', { timeout: 30000 }, async () => {
  assert.strictEqual(K.STDIN_ROOM, 256 * 1024);
  const small = K.fitImages('x', [pic(1), pic(2), pic(3)], 2000);
  assert.deepStrictEqual([small.sent, small.dropped], [3, 0]);
  const cut = K.fitImages('x', [pic(1, 300), pic(2, 300), pic(3, 300)], Buffer.byteLength(K.imageInputLine('x', [pic(1, 300)])) + 10);
  assert.deepStrictEqual([cut.sent, cut.dropped], [1, 2]);
  const f = fakeClaude();
  try {
    const huge = { label: '［画像 2］', mimeType: 'image/png', data: 'A'.repeat(K.STDIN_MAX - K.STDIN_ROOM) };
    const r = await K.claudeSummarize({ ...f, input: SUM_INPUT, systemPrompt: 'S', images: [pic(1), huge] });
    assert.deepStrictEqual([r.ok, r.images], [true, { sent: 1, dropped: 1 }]);
  } finally { f.done(); }
});

test('IM-5「ヒントの中だけ」「10 枚まで」「行の位置で数える」: 要約に渡すのはメモのヒント（頭 1,500 字）に印の行がまるごと入る画像だけ・10 枚まで・行の位置で数える', () => {
  const MDc = require('../src/memoDoc');
  const pimg = (id, m) => ({ id, type: 'image', text: '', media: m, w: 10, h: 10, citeState: 'manual' });
  const par = (id, text) => ({ id, type: 'paragraph', text, citeState: 'manual' });
  const n1 = `${'1'.repeat(64)}.png`; const n2 = `${'2'.repeat(64)}.png`; const n3 = `${'3'.repeat(64)}.jpg`;
  // 1,500 字の手前の画像だけ（境目の行は印の行の終わりで見る）
  const doc = [par('m1', '前'), pimg('m2', n1), par('m3', 'あ'.repeat(1490)), pimg('m4', n2), par('m5', 'い'.repeat(100)), pimg('m6', n3)];
  const memo = MDc.memoPlain(doc);
  assert.deepStrictEqual(lib.summaryImages(doc, memo, { limit: 1500 }), [{ n: 1, media: n1 }]);
  assert.deepStrictEqual(lib.summaryImages(doc, memo, { limit: 1600 }).map((x) => x.n), [1, 2]);
  // 印の行がちょうど入る・1字はみ出る
  const end2 = MDc.memoPlain(doc.slice(0, 4)).replace(/\n$/, '').length;
  assert.deepStrictEqual(lib.summaryImages(doc, memo, { limit: end2 }).map((x) => x.n), [1, 2]);
  assert.deepStrictEqual(lib.summaryImages(doc, memo, { limit: end2 - 1 }).map((x) => x.n), [1]);
  // 頭の空白は trim の分だけ詰める（main は memo.trim() の頭 1,500 字をヒントにする）
  const sp = [par('m0', ''), par('m1', '前'), pimg('m2', n1)];
  assert.deepStrictEqual(lib.summaryImages(sp, MDc.memoPlain(sp), { limit: '前\n［画像 1］'.length }).map((x) => x.n), [1]);
  // 10 枚まで
  const many = Array.from({ length: 12 }, (_, i) => pimg(`m${i + 1}`, `${String(i % 10).repeat(64)}.png`));
  assert.deepStrictEqual(lib.summaryImages(many, MDc.memoPlain(many), { limit: 1500 }).map((x) => x.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  // 使う人が頭に打った「［画像 2］」の字には当たらない（行の位置で数える）
  const typed = [par('m1', '［画像 2］を見る'), pimg('m2', n1), par('m3', 'う'.repeat(1500)), pimg('m4', n2)];
  assert.deepStrictEqual(lib.summaryImages(typed, MDc.memoPlain(typed), { limit: 1500 }).map((x) => x.n), [1], '打った字で2番目の画像を入れた');
  // 平文が食い違えば渡さない・画像が無ければ空
  assert.deepStrictEqual(lib.summaryImages(doc, `${memo}直した`, { limit: 1500 }), []);
  assert.deepStrictEqual(lib.summaryImages([par('m1', 'x')], 'x\n', { limit: 1500 }), []);
  assert.deepStrictEqual(lib.summaryImages(null, '', { limit: 1500 }), []);
});

test('IM-5「写しを送る」「無い画像は飛ばす」（F302）: main は .ai の写しだけを読み、ファイルが無い画像はその組を飛ばす（番号は印と同じ）。記録は枚数だけ', () => {
  const m = mainSrc();
  const fn = m.slice(m.indexOf('function summaryImagesFor('), m.indexOf('\n}\n', m.indexOf('function summaryImagesFor(')));
  assert.ok(fn.includes('lib.summaryImages(memoDocArg, memo, { limit: MEMO_MAX, max: SUMMARY_IMAGES_MAX })'));
  assert.ok(fn.includes('const a = media.readAi(mediaDirOf(), p.media);'), '写しでなく原本を読む');
  assert.ok(fn.includes('if (!a.ok) { missing += 1; continue; }'), '無い画像で要約を失敗にする');
  assert.ok(fn.includes('label: `［画像 ${p.n}］`'), '番号を印と同じにしていない');
  assert.ok(/const SUMMARY_IMAGES_MAX = 10;/.test(m));
  const sum = m.slice(m.indexOf('async function summarizeWithClaude('), m.indexOf('\n}\n', m.indexOf('async function summarizeWithClaude(')));
  assert.ok(sum.includes('images: pics.images'), '画像を Claude に渡していない');
  assert.ok(m.includes('await summarizeWithClaude(labeled, page.memo, template, page.memoDoc, more, who);'));   // 出席者（計画 docs/plans/2026-12-28-attendees.md）で意図して直した: 出席者の文（who）も渡す
  assert.ok(!/engineLog\([^)]*(\.data|bytes)/.test(sum), '記録に画像の中身を書いた');
});

// ---------------- 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の F301）: 0.19.0 から 0.20.0 は［更新して再起動］で当たる（入れ直しの知らせを出さない）
test('Task G（F301）: 0.20.0 の natsu-update.json の electron（engines.electron の写し）は、0.19.0 の Electron 45.5.0 で入れ直しを求めない', () => {
  const upd = require('../src/updater');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  // 0.21.0 Task G で意図して変えた: 版は 0.21.0（Electron は 45.5.0 のまま。0.19.0・0.20.0 から［更新して再起動］で当たる）
  // 0.22.0 Task G で意図して変えた: 版は 0.22.0（Electron は 45.5.0 のまま。0.19.0〜0.21.0 から［更新して再起動］で当たる）
  // 0.22.1 Task G で意図して変えた: 版は 0.22.1（Electron は 45.5.0 のまま。0.19.0〜0.22.0 から［更新して再起動］で当たる）
  // 0.22.2 Task G で意図して変えた: 版は 0.22.2（Electron は 45.5.0 のまま。0.19.0〜0.22.1 から［更新して再起動］で当たる）
  // 0.22.3 Task G で意図して変えた: 版は 0.22.3（Electron は 45.5.0 のまま。0.19.0〜0.22.2 から［更新して再起動］で当たる）
  // 0.22.4（計画 docs/plans/2026-12-25-0.22.4.md）で意図して変えた: 版は 0.22.4
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.16', '45.5.0', '>=45.5.0']);
  assert.strictEqual(upd.needsReinstall({ electron: pkg.engines.electron }, '45.5.0'), false, '0.19.0 の PC に入れ直しを求める');
  assert.strictEqual(upd.needsReinstall({ electron: pkg.engines.electron }, '44.9.0'), true, '0.18 までの PC の見分けが壊れた');
});
