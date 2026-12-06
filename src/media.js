'use strict';
// メモの画像のファイル（0.20.0 Task IM-2。計画 docs/plans/2026-12-02-200.md の決めたこと 2・3・5・9）。main と MCP の読み手が使う。
// 置く所は <userData>/data/media/。名前は書き直した後のバイトの SHA-256（64 桁の小文字の16進）と .png か .jpg（名前の決まりは src/memoDoc.js の1か所）。
//  - 原本 <SHA-256>.<png|jpg>: 受けた画像を PNG は PNG、JPEG は JPEG（質 92）に書き直した物（写真の位置などの付いた情報を落とす）。画面に出す
//  - 写し <SHA-256>.ai.<png|jpg>: Claude に渡す物。長い辺を 2576 画素までに縮め、1 MB を超えれば JPEG にして質を 85 → 70 → 55 と下げ、それでも超えれば
//    長い辺を 3/4 ずつ縮める（MCP のプロセスは Electron を Node として動かすので画像を縮められない: R16。だから先に作っておく）
// 受けるのは PNG と JPEG だけ。バイトの頭の印で形を見て、PNG の IHDR か JPEG の SOF から縦横を読み、上限（20 MB・長い辺 8,000 画素）を超えれば
// nativeImage で開く前に断る（大きな画像を開いてメモリを使い切らないため: F309）。書くのは一時ファイル（wx）→ fsync → 名前の変更（同じ名前があれば書かない: F290）。
// nativeImage と fs は引数で受ける（テストは偽を渡す。本物の書き直しは tools/electron-smoke で確かめる）。画面と MCP から道（パス）は受けない（名前の形だけ）。
const path = require('node:path');
const crypto = require('node:crypto');
const nodeFs = require('node:fs');
const MD = require('./memoDoc');
const BT = require('./blockTree');

const MAX_BYTES = 20 * 1024 * 1024;      // 受けるバイトの上限（決めたこと 3）
const MAX_DIM = MD.MEDIA_DIM_MAX;        // 縦横の画素の上限（8,000）
const AI_EDGE = 2576;                    // Claude に渡す写しの長い辺（決めたこと 2）
const AI_MAX_BYTES = 1024 * 1024;        // 写しの大きさの上限
const AI_QUALITIES = Object.freeze([85, 70, 55]);
const JPEG_QUALITY = 92;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const MIME = Object.freeze({ png: 'image/png', jpg: 'image/jpeg' });

const mediaDir = (userData) => path.join(userData, 'data', 'media');
const toBuf = (v) => (Buffer.isBuffer(v) ? v : (v instanceof Uint8Array ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : null));

// バイトの頭の印と縦横（開かずに読む）→ { type: 'png'|'jpg', w, h } か null（PNG と JPEG でない・壊れた頭）
function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (buf.subarray(0, 8).equals(PNG_SIG)) {
    if (buf.toString('latin1', 12, 16) !== 'IHDR') return null;
    return { type: 'png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 3 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1];
      if (m === 0xff) { i += 1; continue; }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }   // 長さの無い印
      if (m === 0xd9 || m === 0xda) return null;                          // 縦横の前に絵の中身か終わり
      const len = buf.readUInt16BE(i + 2);
      if (SOF.has(m)) return i + 8 < buf.length ? { type: 'jpg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) } : null;
      i += 2 + len;
    }
    return null;
  }
  return null;
}

// 一時ファイル（wx）に書き、fsync してから名前を変える（同じ名前があれば書かない）→ 書いたか
function writeOnce(fs, file, bytes) {
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'wx');
  try {
    fs.writeSync(fd, bytes, 0, bytes.length, 0);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try { fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* 残っても次の起動で片付ける */ } throw e; }
  return true;
}

// Claude に渡す写し → { bytes, ext }（長い辺 2576 まで・1 MB まで）
function makeAi(img, type) {
  const { width, height } = img.getSize();
  const long = Math.max(width, height);
  let cur = img;
  let w = width, h = height;
  if (long > AI_EDGE) {
    const k = AI_EDGE / long;
    w = Math.max(1, Math.round(width * k)); h = Math.max(1, Math.round(height * k));
    cur = img.resize({ width: w, height: h, quality: 'good' });
  }
  let bytes = type === 'jpg' ? cur.toJPEG(AI_QUALITIES[0]) : cur.toPNG();
  let ext = type;
  if (bytes.length <= AI_MAX_BYTES) return { bytes, ext };
  ext = 'jpg';
  for (;;) {
    for (const q of AI_QUALITIES) {
      bytes = cur.toJPEG(q);
      if (bytes.length <= AI_MAX_BYTES) return { bytes, ext };
    }
    if (Math.max(w, h) <= 64) return { bytes, ext };   // これより縮めない（壊れた偽などで回り続けない）
    w = Math.max(1, Math.round(w * 3 / 4)); h = Math.max(1, Math.round(h * 3 / 4));
    cur = img.resize({ width: w, height: h, quality: 'good' });
  }
}

// 受けた画像のバイトを確かめて書き直し、原本と写しを置く → { ok: true, media, w, h } か { ok: false, code }（code: bad-format・too-big・write-failed）
function ingest(input, { dir, nativeImage, fs = nodeFs, note }) {
  const buf = toBuf(input);
  if (!buf || buf.length === 0) return { ok: false, code: 'bad-format' };
  if (buf.length > MAX_BYTES) return { ok: false, code: 'too-big' };
  const head = sniff(buf);
  if (!head) return { ok: false, code: 'bad-format' };
  if (!(head.w >= 1 && head.h >= 1)) return { ok: false, code: 'bad-format' };
  if (head.w > MAX_DIM || head.h > MAX_DIM) return { ok: false, code: 'too-big' };
  let img;
  try { img = nativeImage.createFromBuffer(buf); } catch (_) { return { ok: false, code: 'bad-format' }; }
  if (!img || img.isEmpty()) return { ok: false, code: 'bad-format' };
  const { width, height } = img.getSize();
  if (!(width >= 1 && height >= 1)) return { ok: false, code: 'bad-format' };
  if (width > MAX_DIM || height > MAX_DIM) return { ok: false, code: 'too-big' };
  const out = head.type === 'jpg' ? img.toJPEG(JPEG_QUALITY) : img.toPNG();
  const hash = crypto.createHash('sha256').update(out).digest('hex');
  const media = `${hash}.${head.type}`;
  // 0.20.0 IM-4（決めたこと 10・F304）: 置く前に控えへ書く（落ちても次の起動で、使っていなければ消せる）。書けなければ置かない
  if (typeof note === 'function' && note(media) === false) return { ok: false, code: 'write-failed' };
  try {
    writeOnce(fs, path.join(dir, media), out);
    if (!fs.existsSync(path.join(dir, `${hash}.ai.png`)) && !fs.existsSync(path.join(dir, `${hash}.ai.jpg`))) {
      const ai = makeAi(img, head.type);
      writeOnce(fs, path.join(dir, `${hash}.ai.${ai.ext}`), ai.bytes);
    }
  } catch (_) { return { ok: false, code: 'write-failed' }; }
  return { ok: true, media, w: width, h: height };
}

// クリップボードの画像（nativeImage。開いてある）を取り込む。空なら no-image。縦横の上限は PNG にする前に見る
function ingestImage(img, opts) {
  if (!img || typeof img.isEmpty !== 'function' || img.isEmpty()) return { ok: false, code: 'no-image' };
  const { width, height } = img.getSize();
  if (width > MAX_DIM || height > MAX_DIM) return { ok: false, code: 'too-big' };
  return ingest(img.toPNG(), opts);
}

// 選んだファイルを取り込む。読む前に大きさを見る（20 MB を超えるファイルをメモリへ読まない）
function ingestFile(file, opts) {
  const fs = opts.fs || nodeFs;
  let size;
  try { size = fs.statSync(file).size; } catch (_) { return { ok: false, code: 'bad-format' }; }
  if (size > MAX_BYTES) return { ok: false, code: 'too-big' };
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (_) { return { ok: false, code: 'bad-format' }; }
  return ingest(bytes, opts);
}

// ファイルを選ぶ窓（choose は道か null を返す）から取り込む。答えに道を入れない（画面へ道を渡さない: 決めたこと 4）
async function pick(choose, opts) {
  const file = await choose();
  if (typeof file !== 'string' || !file) return { ok: false, code: 'canceled' };
  return ingestFile(file, opts);
}

// 画面に出す原本を読む（名前の形だけを受ける: F291）→ { ok: true, bytes, type } か { ok: false, code: 'missing' }（形に合わない名前も missing）
function readOriginal(dir, name, { fs = nodeFs } = {}) {
  if (!MD.isMediaName(name)) return { ok: false, code: 'missing' };
  try { return { ok: true, bytes: fs.readFileSync(path.join(dir, name)), type: MIME[name.slice(-3)] }; } catch (_) { return { ok: false, code: 'missing' }; }
}

// Claude に渡す写しを読む（原本の名前を受け、.ai.png・.ai.jpg の順に見る）→ { ok: true, bytes, mimeType } か { ok: false, code: 'missing' }
function readAi(dir, name, { fs = nodeFs } = {}) {
  if (!MD.isMediaName(name)) return { ok: false, code: 'missing' };
  const hash = name.slice(0, 64);
  for (const ext of ['png', 'jpg']) {
    try { return { ok: true, bytes: fs.readFileSync(path.join(dir, `${hash}.ai.${ext}`)), mimeType: MIME[ext] }; } catch (_) { /* 次の形 */ }
  }
  return { ok: false, code: 'missing' };
}

// ---------------- 0.20.0 IM-4（計画 docs/plans/2026-12-02-200.md の決めたこと 10・RF16）: 消す
// 取り込んだ画像の名前は、置く前に控え <userData>/data/media-pending.json（{ v: 1, names: [{ media, at }] }）に書く。使っていると確かめた名前は控えから外し、
// 使っていない名前は原本と写しを消してから外す。行を消す・ページをゴミ箱へ入れるでは消さない（AQ200-13）。消すのは、会議の取り消し・録音の前のタブを閉じる・
// 起動のとき（控えに残った名前）。使っているかは、DB の全部のページ（ゴミ箱の中も）と main の録音中・録音の前のメモと PC に残る下書きで見る（呼び手が used で渡す）
const pendingPath = (userData) => path.join(userData, 'data', 'media-pending.json');
const isPendingShape = (v) => Boolean(v) && v.v === 1 && Array.isArray(v.names)
  && v.names.every((x) => Boolean(x) && MD.isMediaName(x.media) && typeof x.at === 'string');
// 控え。J は src/jsonfile.js（loadJsonFile・writeJsonFile）。読めない（掴まれている）ときは触らない（消さずに残す）→ 書けたか
function makePending({ file, J, log = () => {}, now = () => new Date().toISOString(), writeOpts = {} }) {
  let names = null;   // 名前 → 書いた時刻
  const load = () => {
    if (names) return true;
    const r = J.loadJsonFile(file, { shape: isPendingShape });
    if (r.state === 'unreadable') { log(`画像の控えを読めませんでした（${r.code}）。消さずに残します`); return false; }
    if (r.state === 'broken') log('画像の控えが壊れていたので退けました');
    names = new Map(r.state === 'ok' ? r.value.names.map((x) => [x.media, x.at]) : []);
    return true;
  };
  const save = () => {
    try { J.writeJsonFile(file, { v: 1, names: [...names].map(([media, at]) => ({ media, at })) }, writeOpts); return true; } catch (e) {
      log(`画像の控えを保存できませんでした（${(e && e.code) || 'error'}）`);
      return false;
    }
  };
  return {
    add(list) {
      if (!load()) return false;
      const fresh = list.filter((n) => MD.isMediaName(n) && !names.has(n));
      if (!fresh.length) return true;
      for (const n of fresh) names.set(n, now());
      return save();
    },
    remove(list) {
      if (!load()) return false;
      const gone = list.filter((n) => names.has(n));
      if (!gone.length) return true;
      for (const n of gone) names.delete(n);
      return save();
    },
    list() { return load() ? [...names.keys()] : null; },
  };
}
// メモの行の並びが使う画像の名前（子の中も。重ならない）
function imageNamesOf(doc) {
  if (!Array.isArray(doc)) return [];
  return [...new Set(BT.flattenBlocks(doc).filter((b) => b && b.type === 'image' && MD.isMediaName(b.media)).map((b) => b.media))];
}
// names のうち、docs（メモの行の並びの一覧）のどれかが使う名前
function usedIn(names, docs) {
  const want = new Set(names);
  const out = new Set();
  for (const d of docs) for (const n of imageNamesOf(d)) if (want.has(n)) out.add(n);
  return out;
}
// 原本と写し（.ai.png・.ai.jpg の両方を見る）を消す。無いのはよい
function removeFiles(dir, name, fs = nodeFs) {
  const hash = name.slice(0, 64);
  for (const f of [name, `${hash}.ai.png`, `${hash}.ai.jpg`]) {
    try { fs.unlinkSync(path.join(dir, f)); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
  }
}
// 起動のとき: 置く途中で落ちた一時ファイル（*.tmp）を消す → 消した数
function sweepTemps(dir, fs = nodeFs) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return 0; }
  let n = 0;
  for (const f of names) {
    if (!f.endsWith('.tmp')) continue;
    try { fs.unlinkSync(path.join(dir, f)); n += 1; } catch (_) { /* 次の起動でもう一度 */ }
  }
  return n;
}
// ③〜⑤: names のうち使っていない物の原本と写しを消し（deleteUnused のとき）、確かめた名前を控えから外す。
// used(names) は使っている名前の Set を返す（Promise でよい）。DB が答えない（投げる）ときは何も消さず控えを残す → { removed, kept } か null
async function sweep(names, { dir, pending, used, deleteUnused = true, fs = nodeFs, log = () => {} }) {
  const list = [...new Set((Array.isArray(names) ? names : []).filter((n) => MD.isMediaName(n)))];
  if (!list.length) return { removed: [], kept: [] };
  let inUse;
  try { inUse = await used(list); } catch (e) { log(`画像を使っているかを確かめられませんでした（${(e && e.code) || 'error'}）。次の起動でもう一度見ます`); return null; }
  const removed = []; const kept = []; const done = [];
  for (const n of list) {
    if (inUse.has(n)) { kept.push(n); done.push(n); continue; }
    if (!deleteUnused) continue;
    try { removeFiles(dir, n, fs); removed.push(n); done.push(n); } catch (e) { log(`画像を消せませんでした（${(e && e.code) || 'error'}）。次の起動でもう一度消します`); }
  }
  pending.remove(done);
  return { removed, kept };
}
// 会議の取り消し: ① 消す名前を控えに入れる → ② DB の取り消しの答えを待つ（締め済みのページは DB が消さず、その名前は③で使っていると分かる: F305）→ ③〜⑤。
// purge() は DB の取り消しが書けたか（真偽）を返す。書けなければ控えを残し、次の起動で続ける
async function discardImages(names, { pending, purge, ...rest }) {
  const list = (Array.isArray(names) ? names : []).filter((n) => MD.isMediaName(n));
  if (list.length) pending.add(list);
  const ok = await purge();
  if (!ok || !list.length) return null;
  return sweep(list, { pending, ...rest });
}

module.exports = { MAX_BYTES, MAX_DIM, AI_EDGE, AI_MAX_BYTES, mediaDir, sniff, ingest, ingestImage, ingestFile, pick, readOriginal, readAi, writeOnce,
  pendingPath, makePending, imageNamesOf, usedIn, removeFiles, sweepTemps, sweep, discardImages };
