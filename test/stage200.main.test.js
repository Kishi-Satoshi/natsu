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
  // クリップボードの画像（開いてある）も、PNG にする前に縦横で断る
  let encoded = 0;
  const big = { ...N.mk(8001, 100, 'clip'), toPNG: () => { encoded += 1; return pngBytes(8001, 100); } };
  assert.deepStrictEqual(media.ingestImage(big, { dir, nativeImage: N }), { ok: false, code: 'too-big' });
  assert.strictEqual(encoded, 0, '大きすぎるクリップボードの画像を PNG にした');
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

test('IM-2: クリップボードの画像は PNG にして取り込み、空なら no-image', T, () => withDir((dir) => {
  const N = fakeNative();
  const r = media.ingestImage(N.mk(120, 80, 'clip'), { dir, nativeImage: N });
  assert.deepStrictEqual([r.ok, r.w, r.h, r.media.endsWith('.png')], [true, 120, 80, true]);
  for (const img of [null, undefined, { isEmpty: () => true }, {}]) assert.deepStrictEqual(media.ingestImage(img, { dir, nativeImage: N }), { ok: false, code: 'no-image' });
}));

// ---- mainlib と main.js の口（F307）
for (const promise of [true, false]) {
  const shape = promise ? '44 の形（Promise）' : '31 の形（そのまま）';
  test(`IM-2「Promise でも読む」（F307・${shape}）: readClipImage はクリップボードの画像を読み、空・読めないときは null`, T, async () => {
    const wrap = (v) => (promise ? Promise.resolve(v) : v);
    const img = { isEmpty: () => false, getSize: () => ({ width: 1, height: 1 }) };
    assert.strictEqual(await lib.readClipImage({ readImage: () => wrap(img) }), img);
    assert.strictEqual(await lib.readClipImage({ readImage: () => wrap({ isEmpty: () => true }) }), null);
    assert.strictEqual(await lib.readClipImage({ readImage: () => (promise ? Promise.reject(new Error('x')) : (() => { throw new Error('x'); })()) }), null);
  });
}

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
  assert.ok(handler(m, 'media:from-clipboard').includes('media.ingestImage(await lib.readClipImage(clipboard), mediaOpts())'), 'mainlib.readClipImage で読んでいない');
  assert.ok(handler(m, 'media:put').includes('return media.ingest(bytes, mediaOpts());'));
  assert.ok(handler(m, 'media:read').includes('return media.readOriginal(media.mediaDir(app.getPath(\'userData\')), name);'));
  const pick = handler(m, 'media:pick');
  assert.ok(pick.includes('return media.pick(') && pick.includes("extensions: ['png', 'jpg', 'jpeg']"), pick);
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
