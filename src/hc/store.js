/*
 * store.js — ハラスメントチェックの音声の、暗号の置き場（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 2）
 *
 *   <root>/key.json            鍵。{ schema, cur, keys: { <鍵の印 8字>: <safeStorage で包んだ鍵の base64> } }
 *   <root>/<16字>/<番号>.hc     区間（時刻・長さ・流れと WAV を一緒に暗号にする。台帳を別に持たない）
 *   <root>/<16字>/meta.hc      会議のようす（候補・前後の文・状態）
 *   <root>/<16字>/hold.json    平文の印。鍵が無くても直近だけの会議を片付けるため。時刻と番号のほかは書かない
 *
 * .hc の形: 'NHC1'（印と版 4）・鍵の印 4・その回だけの値 12・改ざんの印 16・暗号の中身（AES-256-GCM）。
 * 頭の 8 バイトと「会議/ファイルの名前」も改ざんの照らしに入れ、別の会議・別の番号との入れ替えを見破る。
 *
 * 決まり:
 *  - 鍵を読めない・壊れている・無くなった時、黙って新しい鍵を作らない（作ると、残した音声が開けない理由が分からなくなる）。
 *    足すのは newKey（本人が［新しく始める］を押した時）だけで、古い鍵も古い音声も消さない。
 *  - 開けない・壊れたファイルを、ここの判断では消さない。消すのは dropSegs・drop・sweepHeld だけ。
 *  - 録音の道から呼ぶので、putSeg は投げない（失敗は符号で返す）。
 *  - 記録（log）には符号と数だけを書く。secrets.json には触らない（知らない鍵を落とすため。計画の F4）。
 *  - Electron は読み込まない。safeStorage と J（src/jsonfile.js）を呼ぶ側からもらう。非同期の形だけを使う。
 */
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');

const MAGIC = Buffer.from('NHC1');
const HEAD = 8;                       // 印と版 4・鍵の印 4
const NONCE = 12;
const TAG = 16;
const ID_RE = /^[0-9a-f]{16}$/;
const SEG_RE = /^([1-9]\d{0,8})\.hc$/;
const TEMP_RE = /^(\d+|meta)\.hc\.\d+-[0-9a-f]+\.tmp$/;
const KID_RE = /^[0-9a-f]{8}$/;

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isKeys = (v) => isObj(v) && v.schema === 1 && isObj(v.keys) && KID_RE.test(v.cur) && Object.hasOwn(v.keys, v.cur)
  && Object.entries(v.keys).every(([k, x]) => KID_RE.test(k) && typeof x === 'string');
const isHold = (v) => isObj(v) && v.schema === 1 && (v.mode === 'full' || v.mode === 'rolling')
  && Number.isInteger(v.fullTo) && Array.isArray(v.keep) && v.keep.every(Number.isInteger);
const okId = (id) => typeof id === 'string' && ID_RE.test(id);
const okN = (n) => Number.isInteger(n) && n > 0 && n < 1e9;
const codeOf = (e) => (e && typeof e.code === 'string' ? e.code : 'UNKNOWN');
const no = (code) => ({ ok: false, code });

function makeHcStore({ root, safeStorage, J, fs = require('node:fs'), platform = process.platform, log = () => {} }) {
  const keyFile = path.join(root, 'key.json');
  const keys = new Map();             // 鍵の印 → 鍵（開けた物だけ）
  let cur = '';                       // 今書くのに使う鍵の印。'' は、まだ使えない
  let shut = false;                   // 開けなかった古い鍵がある（次の ready で試し直す）
  let line = Promise.resolve();       // 鍵を変える処理は1つずつ。重なると、使った鍵を古い一覧で上書きする
  const say = (line) => { try { log(`hc: ${line}`); } catch (_) { /* 記録の失敗では止めない */ } };

  // ---- 鍵
  async function available() {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
      return platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend());
    } catch (_) { return false; }
  }
  const wrap = async (key) => Buffer.from(await safeStorage.encryptStringAsync(key.toString('base64'))).toString('base64');

  // 鍵を1つ作って key.json に足す。書けてから使う
  async function addKey(old) {
    const key = crypto.randomBytes(32);
    const kid = crypto.randomBytes(4).toString('hex');
    try {
      J.writeJsonFile(keyFile, { schema: 1, cur: kid, keys: { ...old, [kid]: await wrap(key) } }, { fs });
    } catch (e) { say(`鍵を書けません（${codeOf(e)}）`); return no('write-failed'); }
    keys.set(kid, key);
    cur = kid;
    return { ok: true };
  }

  async function open() {
    if (!(await available())) return no('unavailable');
    const r = J.readJsonFile(keyFile, { shape: isKeys, maxBytes: J.SMALL_MAX, fs });
    if (r.state === 'missing') {
      const had = list();
      return had && !had.length ? addKey({}) : no('key-lost');   // 一覧を読めない時も、作らない
    }
    if (r.state !== 'ok') { say(`鍵のファイルを読めません（${r.reason || r.code}）`); return no(r.state === 'broken' ? 'key-broken' : 'key-unreadable'); }
    const next = { ...r.value.keys };
    let again = false;
    shut = false;
    for (const [kid, wrapped] of Object.entries(r.value.keys)) {
      try {
        const out = await safeStorage.decryptStringAsync(Buffer.from(wrapped, 'base64'));
        const key = Buffer.from(out.result, 'base64');
        if (key.length !== 32) throw new Error('key');
        keys.set(kid, key);
        if (out.shouldReEncrypt) { next[kid] = await wrap(key); again = true; }
      } catch (_) { shut = true; /* 今使う鍵なら下で断る */ }
    }
    if (!keys.has(r.value.cur)) return no('key-unreadable');
    if (again) { try { J.writeJsonFile(keyFile, { ...r.value, keys: next }, { fs }); } catch (e) { say(`鍵を包み直せません（${codeOf(e)}）`); } }
    cur = r.value.cur;
    return { ok: true };
  }

  const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; };

  /** 鍵を使えるようにする。初めてなら作る。失敗は覚えず、次に呼んだ時に読み直す（一時的に開けなかった古い鍵も） */
  const ready = () => inLine(async () => {
    if (cur && !shut) return { ok: true };
    const r = await open();
    return cur ? { ok: true } : r;    // 古い鍵が開けなくても、今の鍵は使える
  });

  /** 本人が［新しく始める］を押した時だけ呼ぶ。読める古い鍵の字はそのまま残し、壊れたファイルは名前を変えて残す */
  const newKey = () => inLine(async () => {
    if (!(await available())) return no('unavailable');
    const r = J.loadJsonFile(keyFile, { shape: isKeys, maxBytes: J.SMALL_MAX, fs });
    if (r.state === 'unreadable') return no('key-unreadable');
    const old = r.state === 'ok' ? r.value.keys : {};
    if (Object.keys(old).some((k) => !keys.has(k))) shut = true;
    return addKey(old);
  });

  // ---- 1つのファイルを閉じる・開ける
  const dirOf = (id) => path.join(root, id);
  const aad = (head, id, name) => Buffer.concat([head, Buffer.from(`${id}/${name}`)]);

  // ウイルス対策などに掴まれている間は待ってやり直す。書く時は設定の保存（jsonfile.js）と同じ 0.5 秒まで。
  // 読む時は 0.12 秒まで（数百の区間を続けて読むので、長く待つと画面が止まる）
  const READ_WAITS = J.RENAME_WAITS.slice(0, 3);
  function patient(job, waits) {
    for (let i = 0; ; i++) {
      try { return job(); } catch (e) {
        if (!J.BUSY.has(codeOf(e)) || i >= waits.length) throw e;
        J.sleepSync(waits[i]);
      }
    }
  }

  // 電源が落ちても、名前だけの空のファイルにしないよう、ディスクまで書く。その合図を断る置き場では、合図なしで続ける
  function writeThrough(file, data) {
    const fd = fs.openSync(file, 'wx');
    try {
      fs.writeFileSync(fd, data);
      try { fs.fsyncSync(fd); } catch (e) { if (!J.FSYNC_UNSUPPORTED.has(codeOf(e))) throw e; }
    } finally { fs.closeSync(fd); }
  }

  function writeSealed(id, name, plain) {
    if (!cur) return no('no-key');
    const file = path.join(dirOf(id), name);
    const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      const head = Buffer.concat([MAGIC, Buffer.from(cur, 'hex')]);
      const nonce = crypto.randomBytes(NONCE);
      const c = crypto.createCipheriv('aes-256-gcm', keys.get(cur), nonce);
      c.setAAD(aad(head, id, name));
      const body = Buffer.concat([c.update(plain), c.final()]);
      writeThrough(tmp, Buffer.concat([head, nonce, c.getAuthTag(), body]));
      patient(() => fs.renameSync(tmp, file), J.RENAME_WAITS);
      return { ok: true };
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) { /* 作る前に失敗した */ }
      say(`書けません（${codeOf(e)}）`);
      return no(codeOf(e));
    }
  }

  function readSealed(id, name) {
    let raw;
    try { raw = patient(() => fs.readFileSync(path.join(dirOf(id), name)), READ_WAITS); } catch (e) { return no(codeOf(e) === 'ENOENT' ? 'missing' : codeOf(e)); }
    if (raw.length < HEAD + NONCE + TAG || !raw.subarray(0, 4).equals(MAGIC)) return no('broken');
    const key = keys.get(raw.toString('hex', 4, HEAD));
    if (!key) return no('no-key');
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(HEAD, HEAD + NONCE), { authTagLength: TAG });
      d.setAAD(aad(raw.subarray(0, HEAD), id, name));
      d.setAuthTag(raw.subarray(HEAD + NONCE, HEAD + NONCE + TAG));
      return { ok: true, plain: Buffer.concat([d.update(raw.subarray(HEAD + NONCE + TAG)), d.final()]) };
    } catch (_) { return no('broken'); }
  }

  // ---- 会議
  // 一覧を読めない時は null。空（無い）と分ける: 「読めなかった」を「何も無い」と取り違えると、印や鍵を失う
  function names(dir) {
    try { return patient(() => fs.readdirSync(dir), READ_WAITS); } catch (e) {
      if (codeOf(e) === 'ENOENT') return [];
      say(`一覧を読めません（${codeOf(e)}）`);
      return null;
    }
  }
  /** 会議の印の一覧。読めなければ null */
  function list() { const all = names(root); return all && all.filter((n) => ID_RE.test(n)).sort(); }
  /** 区間の番号の一覧。読めなければ null */
  function numbers(id) {
    if (!okId(id)) return [];
    const all = names(dirOf(id));
    return all && all.map((n) => SEG_RE.exec(n)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
  }

  /** 会議を1つ始める。hold は平文の印（mode・fullTo・startedAt・lastAt・keep） */
  function create(meta, hold) {
    if (!cur) return no('no-key');
    const id = crypto.randomBytes(8).toString('hex');
    try { fs.mkdirSync(dirOf(id), { recursive: true }); } catch (e) { return no(codeOf(e)); }
    for (const r of [writeHold(id, hold), writeMeta(id, meta)]) if (!r.ok) { drop(id); return r; }
    return { ok: true, id };
  }

  const writeMeta = (id, meta) => (okId(id) ? writeSealed(id, 'meta.hc', Buffer.from(JSON.stringify(meta))) : no('bad-id'));
  function readMeta(id) {
    if (!okId(id)) return no('bad-id');
    const r = readSealed(id, 'meta.hc');
    if (!r.ok) return r;
    try { return { ok: true, meta: JSON.parse(r.plain.toString('utf8')) }; } catch (_) { return no('broken'); }
  }

  /** 区間を1つ書く。同じ番号をもう一度書いても1つ。seg は { n, atMs, durationMs, src } */
  function putSeg(id, seg, wav) {
    if (!okId(id) || !seg || !okN(seg.n)) return no('bad-id');
    if (!(wav instanceof Uint8Array)) return no('bad-wav');
    const head = Buffer.from(JSON.stringify({ n: seg.n, atMs: seg.atMs, durationMs: seg.durationMs, src: seg.src || '' }));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    return writeSealed(id, `${seg.n}.hc`, Buffer.concat([size, head, Buffer.from(wav)]));
  }
  function readSeg(id, n) {
    if (!okId(id) || !okN(n)) return no('bad-id');
    const r = readSealed(id, `${n}.hc`);
    if (!r.ok) return r;
    try {
      const at = 4 + r.plain.readUInt32LE(0);
      return { ok: true, seg: JSON.parse(r.plain.toString('utf8', 4, at)), wav: r.plain.subarray(at) };
    } catch (_) { return no('broken'); }
  }
  /** 区間の一覧を作り直す（全部を開ける）。開けない番号は bad に [{ n, code }] で入れる。一覧を読めなければ code: 'unlisted' */
  function segs(id) {
    const out = { segs: [], bad: [] };
    const all = numbers(id);
    if (!all) return { ...out, code: 'unlisted' };
    for (const n of all) { const r = readSeg(id, n); if (r.ok) out.segs.push(r.seg); else out.bad.push({ n, code: r.code }); }
    return out;
  }

  // ---- 平文の印と、消すこと
  function writeHold(id, h) {
    if (!okId(id)) return no('bad-id');
    const v = h && { schema: 1, mode: h.mode, fullTo: h.fullTo, startedAt: h.startedAt, lastAt: h.lastAt, keep: h.keep };
    if (!isHold(v)) return no('bad-hold');   // 読めない印を書くと、片付かない会議になる
    try {
      J.writeJsonFile(path.join(dirOf(id), 'hold.json'), v, { fs });
      return { ok: true };
    } catch (e) { say(`印を書けません（${codeOf(e)}）`); return no(codeOf(e)); }
  }
  function hold(id) {
    if (!okId(id)) return null;
    const r = J.readJsonFile(path.join(dirOf(id), 'hold.json'), { shape: isHold, maxBytes: J.SMALL_MAX, fs });
    if (r.state !== 'ok') return null;
    const { schema, ...h } = r.value;
    return h;
  }

  /** 番号の区間を消す → 消せた番号 */
  function dropSegs(id, ns) {
    if (!okId(id)) return [];
    return ns.filter((n) => { if (!okN(n)) return false; try { fs.unlinkSync(path.join(dirOf(id), `${n}.hc`)); return true; } catch (_) { return false; } });
  }
  /** 会議を丸ごと消す */
  function drop(id) {
    if (!okId(id)) return false;
    try { fs.rmSync(dirOf(id), { recursive: true, force: true }); return true; } catch (e) { say(`消せません（${codeOf(e)}）`); return false; }
  }
  /**
   * もう録っていない会議を、平文の印だけで片付ける（鍵が無くても動く）→ 消した番号。
   * 直近だけ（rolling）の会議の、境目より後で、手で残した番号でない区間だけを消す。印が無い・読めない・全部残す会議では何も消さない。
   */
  function sweepHeld(id) {
    const h = hold(id);
    if (!h || h.mode !== 'rolling') return [];
    const all = numbers(id);
    if (!all) return [];                   // 一覧を読めない。印は残し、次の見回りで
    const want = all.filter((n) => n > h.fullTo && !h.keep.includes(n));
    const gone = dropSegs(id, want);
    if (gone.length === want.length) { try { fs.unlinkSync(path.join(dirOf(id), 'hold.json')); } catch (_) { /* 次の見回りで */ } }
    return gone;
  }

  /** 使っているバイト数。会議の一覧を読めなければ null */
  function usage() {
    const all = list();
    if (!all) return null;
    let sum = 0;
    for (const id of all) for (const n of names(dirOf(id)) || []) { try { sum += fs.statSync(path.join(dirOf(id), n)).size; } catch (_) { /* 消えた */ } }
    return sum;
  }
  /** 書く途中で落ちて残った一時ファイルを消す（起動の時だけ呼ぶ）→ 消した数 */
  function cleanTemps() {
    let gone = J.cleanTemps(root, { fs }).length;
    for (const id of list() || []) {
      gone += J.cleanTemps(dirOf(id), { fs }).length;
      for (const n of names(dirOf(id)) || []) if (TEMP_RE.test(n)) { try { fs.unlinkSync(path.join(dirOf(id), n)); gone += 1; } catch (_) { /* 次の起動で */ } }
    }
    return gone;
  }

  return { ready, newKey, create, putSeg, readSeg, segs, numbers, readMeta, writeMeta, hold, writeHold, dropSegs, drop, sweepHeld, list, usage, cleanTemps };
}

module.exports = { makeHcStore };
