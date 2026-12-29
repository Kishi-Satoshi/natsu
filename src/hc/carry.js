/*
 * carry.js — 残した音声を持ち出す・持ち込む（計画 docs/plans/2026-12-26-hc-receipt.md）
 *
 * ファイルの形は pack.js、受け取り証は uke.js。ここは、選んだ所を集めて書く所・窓口の人が開いて聞く所・別の PC から移す所。
 *  - 書く先と読む先は、いつも本人が Windows の窓で選ぶ。NaTsu は送らない。
 *  - 途中でだめなら、書きかけのファイルを消す。
 *  - 持ち込みは足すだけ。もうある会議には触らない。会議の meta を最後に書くので、途中で止まっても、もう一度読み込めば続きが入る。
 *  - 窓口の人が開いたファイルは、鍵と各件の場所だけを持つ。音声は、聞く時にその1か所だけを読む。画面を離れたら忘れる。
 *  - 録音中は動かさない。投げずに { ok: false, error } で返す。Electron は読み込まない。
 */
'use strict';

const path = require('node:path');
const { WINDOW_MS } = require('./policy');
const { stitch, bytesOf, RATE } = require('./audio');
const P = require('./pack');
const U = require('./uke');
const { isMeta } = require('./flow');

const SIDE_MIN = 30 * 1000;            // 前と後ろは、縮めてもここまで
const NOTE_MAX = 2000;
const ITEMS_MAX = 200;
const BUSY = '録音中は使えません。録音が終わってから、もう一度押してください。';
const WRITE = 'ファイルを書けませんでした。空きと、保存する場所を確かめてください。';
const NO_CRYPT = 'この PC では鍵を安全に置けないので、受け取り証を作れません。';
const CARD_BAD = 'NaTsu の受け取り証のファイルではありません。';
const CARD_USE = {
  desk: 'これは PC を替える時の受け取り証です。相談を受ける人の受け取り証を選んでください。',
  move: 'これは相談を受ける人の受け取り証です。新しい PC で作った受け取り証を選んでください。',
};
const SEAL_BAD = 'この受け取り証ではファイルを作れません。作った人に、作り直してもらってください。';
const NEWER = 'このファイルは、新しい版の NaTsu で作られています。NaTsu を更新してから、もう一度開いてください。';
const READ = {
  'not-ours': 'このファイルは、NaTsu の移すためのファイルではありません。',
  'not-mine': 'この PC の受け取り証で作ったファイルではありません。読み込みが済んだ受け取り証は、もう使えません。この PC で受け取り証を作り、前の PC で作り直してください。',
  locked: 'この PC の受け取り証の鍵を、いまは開けません。NaTsu を起動し直してから、もう一度押してください。',
  newer: NEWER,
  pass: '開けませんでした。合い言葉を確かめてください。',
  broken: 'ファイルが壊れているか、途中で切れています。何も読み込んでいません。',
};
const OPEN = {
  ...READ,
  'not-ours': 'このファイルは、NaTsu の相談用のファイルではありません。',
  old: 'このファイルは、PC を替える時のファイルです。「PC を替える時」の［読み込む］で選んでください。',
  'not-mine': 'この PC の受け取り証で作ったファイルではありません。渡した人に、どの受け取り証を選んだかを聞いてください。',
  broken: 'ファイルが壊れているか、途中で切れています。渡した人に、もう一度作ってもらってください。',
};

const no = (error, o) => ({ ok: false, error, ...o });
const fin = Number.isFinite;
const side = (ms) => (fin(ms) ? Math.min(WINDOW_MS, Math.max(SIDE_MIN, ms)) : WINDOW_MS);
const two = (n) => String(n).padStart(2, '0');
const isText = (v, max) => typeof v === 'string' && v.length <= max;
const inDay = (v) => fin(v) && v >= 0 && v <= 48 * 3600 * 1000;
/** 相談用のファイルの1か所の形か。だれでも作れるファイルなので、画面に渡す前に全部を確かめる */
const isItem = (i) => isText(i.title, 1000) && Number.isSafeInteger(i.startedAt) && Math.abs(i.startedAt) < 8.64e15 && ['ai', 'hand'].includes(i.by) && isText(i.kind, 200)
  && [i.atMs, i.from, i.to, i.fullFrom, i.fullTo].every(inDay) && i.to > i.from && i.to - i.from <= 2 * WINDOW_MS && Number.isInteger(i.bad) && i.bad >= 0
  && Array.isArray(i.lines) && i.lines.length <= 5000 && i.lines.every((l) => l && inDay(l.atMs) && isText(l.src, 20) && isText(l.text, 20000));
const itemOf = ({ title, startedAt, by, kind, atMs, from, to, fullFrom, fullTo, cut, bad, lines }) => ({ title, startedAt, by, kind, atMs, from, to, fullFrom, fullTo, cut: cut === true, bad, lines: lines.map((l) => ({ atMs: l.atMs, src: l.src, text: l.text })) });

function makeHcCarry({ store, flow, uke, now = Date.now, recording, titleOf, kindOf, askSave, askOpen, fs = require('node:fs'), changed }) {
  let busy = false;
  let opened = null;                    // 窓口の人が開いている相談用のファイル { file, key, front, items: [{ at, n, ... }] }
  let oldFile = '';                     // 合い言葉を待っている、前の版の移すファイル
  const once = async (job) => {
    if (recording()) return no(BUSY);
    if (busy) return no('前のファイルを作っているか、読み込んでいます。終わるまでお待ちください。');
    busy = true;
    try { return await job(); } finally { busy = false; }
  };
  const stamp = () => { const d = new Date(now()); return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`; };
  const wipe = (files) => { for (const f of files) { try { fs.unlinkSync(f); } catch (_) { /* まだ無い */ } } };

  /** 会議の時計で from から to までを1本の WAV に → { wav, bad }。音声が無ければ wav は null */
  async function soundOf(id, from, to) {
    const clip = flow.clip(id, from, to);
    const segs = [];
    let bad = 0;
    for (const s of clip ? clip.segs : []) {
      const r = store.readSeg(id, s.n);
      if (r.ok) segs.push({ atMs: s.atMs, src: s.src, wav: r.wav }); else bad += 1;
      await new Promise((ok) => { setImmediate(ok); });       // 開ける間、ほかの仕事を通す
    }
    return { wav: segs.length ? stitch({ segs, from, to }) : null, bad };
  }

  /** 1つのファイルを .part に書いてから名前を替える。body が投げたら、書きかけを消す → 書けたか */
  async function writeFile({ file, cards, use }, body) {
    const temp = `${file}.part`;
    let h = null;
    try {
      h = await fs.promises.open(temp, 'w');
      const w = await P.writer({ cards, use, write: (b) => h.writeFile(b) });
      if (!w) throw new Error('seal');
      await body(w);
      await w.close();
      await h.sync();
      await h.close();
      h = null;
      await fs.promises.rename(temp, file);
      return true;
    } catch (_) {
      if (h) await h.close().catch(() => {});
      wipe([temp]);
      return false;
    }
  }
  const readerOf = (h) => async (at, len) => { const b = Buffer.alloc(len); const { bytesRead } = await h.read(b, 0, len, at); return b.subarray(0, bytesRead); };

  // ---- 受け取り証
  /** 画面から来た受け取り証の字 → { cards } か { error } */
  function cardsOf(texts, use) {
    const list = (Array.isArray(texts) ? texts : [texts]).map(U.readCard);
    if (!list.length || list.some((r) => !r.ok)) return { error: '受け取り証を選んでください。' };
    if (list.some((r) => r.card.use !== use)) return { error: CARD_USE[use] };
    if (list.length > P.SLOTS_MAX) return { error: `受け取り証は ${P.SLOTS_MAX} つまで選べます。` };
    return { cards: list.map((r) => r.card) };
  }
  /** 受け取り証のファイルを選んで読む → { ok, text, card } */
  async function pickCard(use) {
    const file = await askOpen({ ext: 'natsu-uke' });
    if (!file) return no('');
    let text = '';
    try {
      if ((await fs.promises.stat(file)).size > U.CARD_MAX) return no(CARD_BAD);
      text = await fs.promises.readFile(file, 'utf8');
    } catch (_) { return no('ファイルを読めませんでした。'); }
    const r = U.readCard(text);
    if (!r.ok) return no(CARD_BAD);
    if (r.card.use !== use) return no(CARD_USE[use] || CARD_BAD);
    return { ok: true, text: U.cardText(r.card), card: r.card };
  }
  /** 受け取り証のファイルを書き出す（作った後も、何度でも） */
  async function saveCard(id) {
    const card = uke.cards().find((c) => c.id === id);
    if (!card) return no('受け取り証がありません。');
    const file = await askSave({ name: `${card.use === 'desk' ? '相談用' : 'PC を替える時'}の受け取り証 ${stamp()}.natsu-uke`, ext: 'natsu-uke' });
    if (!file) return no('');
    try { await fs.promises.writeFile(file, U.cardText(card)); } catch (_) { return no(WRITE); }
    return { ok: true, file: path.basename(file) };
  }
  /** 受け取り証を作り、ファイルに書き出す → { ok, card, file }。書き出しをやめても、受け取り証は残る（file は ''） */
  async function makeCard(o) {
    const { use, name } = o || {};
    // PC を替える時の受け取り証は1つでよい。前に作った物があれば、それを書き出す
    const old = use === 'move' ? uke.cards('move')[0] : null;
    const r = old ? { ok: true, card: old } : await uke.make({ use, name: use === 'move' ? '新しい PC' : name });
    if (!r.ok) return no({ name: '名前を入れてください。', unavailable: NO_CRYPT, many: '受け取り証が多すぎます。使っていない物をやめてください。' }[r.code] || '受け取り証を作れませんでした。もう一度押してください。');
    const saved = await saveCard(r.card.id);
    changed();
    return saved.ok || !saved.error ? { ok: true, card: r.card, file: saved.file || '' } : no(`受け取り証は作りましたが、${saved.error}`);
  }
  async function dropCard(id) {
    const r = await uke.drop((k) => k.id === id);
    if (r.ok) { if (opened && opened.card === id) opened = null; changed(); }
    return r.ok ? { ok: true } : no('やめられませんでした。もう一度押してください。');
  }

  // ---- 相談用のファイルを作る
  /** o は { id, picks: [{ markId, before, after }], note, cards } → { ok, files, bad }。cards は受け取り証の字。bad は、開けずに途切れた区間の数 */
  const pack = (o) => once(async () => {
    const { id, picks, note, cards } = o || {};
    const r = flow.results().find((x) => x.id === id && x.state !== 'locked');
    const chosen = r && Array.isArray(picks) ? r.marks.map((m) => ({ m, p: picks.find((x) => x && x.markId === m.id) })).filter((x) => x.p) : [];
    if (!chosen.length) return no('入れる所を選んでください。');
    const to = cardsOf(cards || [], 'desk');
    if (to.error) return no(to.error);
    if (to.cards.some((c) => !U.wrapFor(c, Buffer.alloc(32)))) return no(SEAL_BAD);
    const file = await askSave({ name: `相談用のファイル ${stamp()}.natsu-soudan`, ext: 'natsu-soudan' });
    if (!file) return no('');
    const title = (r.pageId && await titleOf(r.pageId)) || '（題名の分からない議事録）';
    let bad = 0;
    const ok = await writeFile({ file, cards: to.cards, use: 'desk' }, async (w) => {
      await w.put({ t: 'head', madeAt: now(), note: String(note || '').slice(0, NOTE_MAX), items: chosen.length });
      for (const { m, p } of chosen) {
        const end = Math.max(r.endMs, m.atMs);
        const full = { fullFrom: Math.max(0, m.atMs - WINDOW_MS), fullTo: Math.min(end, m.atMs + WINDOW_MS) };
        const from = Math.max(0, m.atMs - side(p.before));
        const till = Math.min(end, m.atMs + side(p.after));
        const sound = m.audio ? await soundOf(id, from, till) : { wav: null, bad: 0 };
        bad += sound.bad;
        const lines = m.lines.filter((l) => l.atMs >= from && l.atMs <= till).map(({ atMs, src, text }) => ({ atMs, src: src || '', text }));
        const item = itemOf({ title, startedAt: r.startedAt, atMs: m.atMs, by: m.by, kind: m.by === 'ai' ? kindOf(m.code) : '', from, to: till, ...full, cut: from > full.fullFrom || till < full.fullTo, bad: sound.bad, lines });
        await w.put({ t: 'item', ...item }, sound.wav || undefined);
      }
    });
    return ok ? { ok: true, files: [path.basename(file)], bad } : no(WRITE);
  });

  // ---- 窓口の人が開く
  const isWav = (wav, i) => wav.length === bytesOf(i.to - i.from) && wav.toString('latin1', 0, 4) === 'RIFF' && wav.readUInt32LE(24) === RATE;
  /** 相談用のファイルを開く → { ok, file, madeAt, note, items, terms }。終わりまで確かめてから出す */
  const caseOpen = () => once(async () => {
    opened = null;
    const file = await askOpen({ ext: 'natsu-soudan' });
    if (!file) return no('');
    let h = null;
    try {
      h = await fs.promises.open(file, 'r');
      const read = readerOf(h);
      const f = await P.readFront(read);
      if (!f.ok) return no(OPEN[f.code]);
      if (f.use !== 'desk') return no(OPEN.old);
      const got = await uke.open('desk', f.slots);
      if (!got.ok) return no(OPEN[got.code]);
      let head = null;
      let odd = false;
      const items = [];
      const whole = await P.readAll({ key: got.key, front: f.front, read, each: async (row, wav, place) => {
        if (row.t === 'head' && !head && !items.length && Number.isSafeInteger(row.madeAt) && Math.abs(row.madeAt) < 8.64e15 && isText(row.note, NOTE_MAX)) head = row;
        else if (row.t === 'item' && head && items.length < ITEMS_MAX && isItem(row) && (!wav.length || isWav(wav, row))) items.push({ ...itemOf(row), audio: wav.length > 0, ...place });
        else odd = true;
      } });
      if (!whole || odd || !head || !items.length || items.length !== head.items) return no(OPEN.broken);
      opened = { file, card: got.id, key: got.key, front: f.front, items };
      return { ok: true, file: path.basename(file), madeAt: head.madeAt, note: head.note, items: items.map(({ at: _at, n: _n, ...i }) => i), terms: P.TERMS };
    } catch (_) {
      return no('ファイルを読めませんでした。');
    } finally { if (h) await h.close().catch(() => {}); }
  });
  /** 開いているファイルの index 番目の音声 → { ok, from, to, bad, wav } */
  async function casePlay(index) {
    if (recording()) return no('録音中は再生できません。再生した音が、いまの会議に入るためです。');
    const c = opened;
    const i = c && c.items[index];
    if (!i || !i.audio) return no('この音声は再生できません。');
    let h = null;
    try {
      h = await fs.promises.open(c.file, 'r');
      const row = await P.readRow({ key: c.key, front: c.front, read: readerOf(h), at: i.at, n: i.n });
      if (!row || c !== opened) return no('音声を開けませんでした。ファイルを開き直してください。');
      return { ok: true, from: i.from, to: i.to, bad: i.bad, wav: Buffer.from(row.wav) };
    } catch (_) { return no('ファイルを読めませんでした。移したか、消したかもしれません。'); } finally { if (h) await h.close().catch(() => {}); }
  }
  const caseClose = () => { opened = null; return { ok: true }; };

  // ---- PC を替える時
  /** 残した物の全部と、窓口の人の鍵を1つのファイルにする → { ok, files, left, bad, keys, lostKeys }。left は開けないので入れなかった会議、bad は読めずに抜けた音声の数 */
  const moveOut = (card) => once(async () => {
    const to = cardsOf(card, 'move');
    if (to.error) return no(to.error);
    if (!U.wrapFor(to.cards[0], Buffer.alloc(32))) return no(SEAL_BAD);
    if (uke.cards('move').some((c) => c.pub === to.cards[0].pub)) return no('この PC で作った受け取り証です。新しい PC で作った受け取り証を選んでください。');
    await flow.tidy();                                         // 起動の直後でも、残した会議の全部を数える
    const all = flow.results();
    const rows = all.filter((r) => r.state !== 'locked');
    const desk = await uke.takeOut();
    if (!rows.length && !desk.keys.length) return no('移せる物がありません。');
    const file = await askSave({ name: `natsu 移すファイル ${stamp()}.natsu-hc`, ext: 'natsu-hc' });
    if (!file) return no('');
    let left = all.length - rows.length;
    let bad = 0;
    const ok = await writeFile({ file, cards: to.cards, use: 'move' }, async (w) => {
      for (const key of desk.keys) await w.put({ t: 'uke', key });
      for (const { id } of rows) {
        const r = store.readMeta(id);
        const list = store.numbers(id);
        if (!r.ok || !list) { left += 1; continue; }
        await w.put({ t: 'meta', id, meta: r.meta });
        for (const n of list) {
          const s = store.readSeg(id, n);
          if (s.ok) await w.put({ t: 'seg', id, seg: s.seg }, s.wav); else bad += 1;
        }
      }
    });
    return ok ? { ok: true, files: [path.basename(file)], left, bad, keys: desk.keys.length, lostKeys: desk.left } : no(WRITE);
  });

  /** 移すファイルを読み込む → { ok, added, same, keys }。初めに終わりまで確かめ、壊れていれば何も足さない。
   *  前の版のファイルなら { ok: false, needPass: true } を返し、次に合い言葉を渡されたら、そのファイルを読む */
  const moveIn = (pass) => once(async () => {
    const again = typeof pass === 'string' && oldFile;
    if (again && P.flatPass(pass).length !== 16) return no('合い言葉は 16 字です。もう一度確かめてください。', { needPass: true });
    const file = again ? oldFile : await askOpen({ ext: 'natsu-hc' });
    if (!file) return no('');
    oldFile = '';
    let h = null;
    let added = 0;
    let same = 0;
    let now1 = null;                                          // いま入れている会議 { id, meta }。もうある会議なら null
    const must = (r) => { if (!r.ok) throw Object.assign(new Error('write'), { code: r.code }); };
    const finish = () => { if (now1) { must(store.writeMeta(now1.id, now1.meta)); added += 1; } now1 = null; };
    try {
      h = await fs.promises.open(file, 'r');
      const read = readerOf(h);
      const f = await P.readFront(read);
      let run = null;                                         // 終わりまで読む → '' か、だめな訳の符号
      let card = '';
      if (f.code === 'old') {
        if (!again) { oldFile = file; return no('', { needPass: true }); }
        run = async (each) => (await P.readOld({ pass, read, each })).code || '';
      } else {
        if (!f.ok) return no(READ[f.code]);
        if (f.use !== 'move') return no(READ['not-ours']);
        const got = await uke.open('move', f.slots);
        if (!got.ok) return no(READ[got.code]);
        card = got.id;
        run = async (each) => (await P.readAll({ key: got.key, front: f.front, read, each }) ? '' : 'broken');
      }
      let odd = false;
      let some = false;
      const desk = [];
      const bad = await run(async (row) => {
        if (row.t === 'meta') { some = true; if (!isMeta(row.meta)) odd = true; }
        else if (row.t === 'uke') { if (card && uke.isMoved(row.key)) desk.push(row.key); else odd = true; }
      });
      if (bad === 'pass') { oldFile = file; return no(READ.pass, { needPass: true }); }
      if (bad || odd) return no(READ[bad || 'broken']);
      // 窓口の人の鍵だけなら、音声の置き場は作らない
      if (some && !(await store.ready()).ok) return no('この PC で音声の鍵を使えないので、読み込めません。');
      const end = await run(async (row, wav) => {
        if (row.t === 'meta') {
          finish();
          if (store.readMeta(row.id).code !== 'missing') { same += 1; return; }   // 開けない物も含めて、もうある会議には触らない
          must(store.adopt(row.id));
          now1 = { id: row.id, meta: row.meta };
        } else if (row.t === 'seg' && now1 && row.id === now1.id) must(await store.putSeg(row.id, row.seg, wav));
      });
      must({ ok: !end, code: end });                           // 確かめた後にファイルが切れた。最後の会議は、そろった物と見せない
      finish();
      const put = await uke.putIn(desk);
      if (!put.ok) return no('会議は読み込みましたが、受け取り証の鍵を入れられませんでした。同じファイルをもう一度読み込んでください。');
      if (card) await uke.drop((k) => k.id === card);          // 役目が済んだ。残すと、写しのファイルを後から開ける
      return { ok: true, added, same, keys: put.added };
    } catch (_) {
      return no(added || now1 ? `途中で止まりました（${added} つの会議を読み込みました）。空きを確かめて、同じファイルをもう一度読み込んでください。続きから入ります。` : 'ファイルを読めませんでした。');
    } finally {
      if (h) await h.close().catch(() => {});
      if (added) await flow.tidy();
      changed();
    }
  });

  return { soundOf, pickCard, saveCard, makeCard, dropCard, pack, caseOpen, casePlay, caseClose, moveOut, moveIn, busy: () => busy };
}

module.exports = { makeHcCarry };
