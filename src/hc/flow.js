/*
 * flow.js — ハラスメントチェックの流れ（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 5・6）
 *
 * 録音中: 届いた区間を会議ごとの列に入れてすぐ返し、裏で順に暗号の控えを書く。残し方（full・rolling）を守る。
 *
 * 決まり:
 *  - 録音の道（start・segment・setMode）は、ディスクを触らずに返し、投げない。書くのは会議ごとの列（L.tail）で1つずつ。
 *  - 平文の印（hold.json）は、区間や手で残した印より先に書く。後に書くと、その間に落ちて鍵も失った時、残すはずの音声を片付けが消す。
 *  - 迷ったら消さない。消す番号を決めるのは window.js の dropsOf だけ。
 *  - 記録には符号と数だけ。題名・ページの印・文は書かない。
 *  - Electron は読み込まない。時計・空き・AI・今の値（facts）は、もらった関数で毎回聞く。
 */
'use strict';

const P = require('./policy');
const { windowsOf, keepSeg, dropsOf } = require('./window');

const QUEUE_MAX = 60 * 1024 * 1024;       // 書くのを待つ音声の上限（1つの会議）。超えた分は「残せなかった」にする

const no = (code) => ({ ok: false, code });
const fin = Number.isFinite;
const segsOf = (table) => table.map((r) => ({ n: r.n, atMs: r.atMs, durationMs: r.ms }));
const rowOf = (seg) => ({ n: seg.n, atMs: seg.atMs, ms: seg.durationMs, src: seg.src || '', wall: seg.wall });
const byN = (a, b) => a.n - b.n;

/** 鍵が無くても片付けられるように、平文に書く印。fullTo までは全部残す番号で、keep はその後の残す番号 */
function holdOf(meta, lastAt) {
  const base = { mode: meta.mode, fullTo: 0, startedAt: meta.startedAt, lastAt, keep: [] };
  if (meta.mode !== 'rolling') return base;
  const windows = windowsOf(meta.marks);
  const before = (r) => !fin(r.atMs) || r.atMs < meta.fullToMs;
  const rows = [...meta.table].sort(byN);
  const first = rows.findIndex((r) => !before(r));
  const head = first < 0 ? rows : rows.slice(0, first);
  const fullTo = head.length ? head[head.length - 1].n : 0;
  return { ...base, fullTo, keep: rows.slice(head.length).filter((r) => before(r) || keepSeg({ atMs: r.atMs, durationMs: r.ms }, windows)).map((r) => r.n) };
}

function makeHcFlow({ store, now = Date.now, freeBytes = () => Infinity, facts, log = () => {}, tell = () => {} }) {
  const live = new Map();             // 録音中の会議: 印 → { meta, tail, bytes, … }
  const metas = new Map();            // 読んだ会議のようす: 印 → meta
  const dirty = new Set();            // 書けなかった会議のようす（見回りで書き直す）
  const say = (line) => { try { log(`hc: ${line}`); } catch (_) { /* 記録の失敗では止めない */ } };
  const notify = (kind, meta) => { try { tell(kind, { pageId: meta.pageId }); } catch (_) { /* 知らせの失敗では止めない */ } };

  function save(id) {
    const meta = metas.get(id);
    if (!meta) return no('gone');
    const r = store.writeMeta(id, meta);
    if (r.ok) dirty.delete(id); else dirty.add(id);
    return r;
  }

  // ---- 録音中
  const chain = (L, job) => {
    const p = L.tail.then(job);
    L.tail = p.catch((e) => { say(`裏の仕事が止まりました（${(e && e.code) || 'UNKNOWN'}）`); });
    return p.catch(() => no('failed'));
  };
  async function space() {
    try { const v = await freeBytes(); return fin(v) ? v : Infinity; } catch (_) { return Infinity; }   // 分からない時は止めない
  }

  /** 会議を始める → 会議の印（使わない時は ''）。鍵と置き場は裏で用意する */
  function start({ pageId, startedAt = now(), localOnly = false }) {
    const ai = facts.ai();
    const mode = P.modeOf({ on: facts.on(), allowed: facts.allowed(), localOnly, ai });
    if (mode === 'off') return '';
    const id = store.newId();
    const meta = {
      v: 1, pageId, startedAt, endedAt: 0, endMs: 0, pauses: [], mode, judge: mode === 'full', switched: [], fullToMs: 0,
      noAudio: [], table: [], marks: [], gone: [], state: 'rec', why: mode === 'full' ? '' : (localOnly ? 'local' : 'ai'),
      partial: false, more: false, parts: [], lastTryAt: 0, nextAt: 0, trimmedAt: 0,
    };
    const L = { id, meta, tail: Promise.resolve(), bytes: 0, made: false, closed: false, dropped: false, told: new Set() };
    live.set(id, L);
    metas.set(id, meta);
    chain(L, () => made(L));
    return id;
  }

  // 鍵が使えるようになるまで、区間のたびに試し直す
  async function made(L) {
    if (L.made) return true;
    const key = await store.ready();
    if (!key.ok) return false;
    const r = store.create(L.meta, holdOf(L.meta, now()), L.id);
    L.made = r.ok;
    return r.ok;
  }

  function once(L, kind) {
    if (L.told.has(kind)) return;
    L.told.add(kind);
    notify(kind, L.meta);
  }
  function lost(L, seg, code) {
    say(`残せませんでした（${code}）`);
    L.meta.noAudio.push({ atMs: seg.atMs, ms: seg.durationMs });
    once(L, 'lost');
    return L.made ? save(L.id) : null;
  }

  const writeHold = (L) => store.writeHold(L.id, holdOf(L.meta, now()));

  /** 全部を残すのをやめる。境目（会議の時計）より前に始まった区間は残る */
  function toRolling(meta, atMs, why) {
    if (meta.mode === 'rolling') return;
    Object.assign(meta, { mode: 'rolling', fullToMs: atMs });
    meta.switched.push({ atMs, to: 'rolling', why });
  }

  /** 残し方を替える。to は 'rolling'（オフラインモードにした）か 'off'（機能をオフにした） */
  function setMode(id, { to, why, atMs }) {
    const L = live.get(id);
    if (!L || L.closed) return;
    Object.assign(L.meta, { judge: false, why });
    if (to === 'off') {
      L.closed = true;
      L.meta.switched.push({ atMs, to, why });
    } else toRolling(L.meta, atMs, why);
    chain(L, () => { if (L.made && !L.dropped) { writeHold(L); save(id); } });
  }

  /** 区間が届いた。列に入れてすぐ返す */
  function segment(id, seg, wav) {
    const L = live.get(id);
    if (!L || L.closed || !seg) return;
    const size = wav instanceof Uint8Array ? wav.length : 0;
    if (L.bytes + size > QUEUE_MAX) { chain(L, () => lost(L, seg, 'queue')); return; }
    L.bytes += size;
    chain(L, async () => { try { await write(L, seg, wav); } finally { L.bytes -= size; } });
  }

  async function write(L, seg, wav) {
    if (L.dropped) return;
    if (!(await made(L))) { lost(L, seg, 'no-key'); return; }
    const free = await space();
    if (free < P.MIN_SPACE) { lost(L, seg, 'space'); return; }
    const { meta } = L;
    if (free < P.LOW_SPACE && meta.mode === 'full') {
      toRolling(meta, seg.atMs, 'space');
      once(L, 'space');
      save(L.id);
    }
    const row = rowOf(seg);
    meta.table = meta.table.filter((r) => r.n !== row.n).concat(row);
    writeHold(L);
    let r = await store.putSeg(L.id, seg, wav);
    if (!r.ok) r = await store.putSeg(L.id, seg, wav);
    if (L.dropped) return;
    if (!r.ok) {
      meta.table = meta.table.filter((x) => x !== row);
      lost(L, seg, r.code);
      return;
    }
    if (meta.mode === 'rolling') {
      dropFrom(L.id, meta, { nowMs: Math.max(...meta.table.map((x) => x.atMs + x.ms).filter(fin)) });
    }
  }

  // 決まりで消してよい区間を消し、台帳からも外す → まだ残っている（消せなかった）番号
  function dropFrom(id, meta, o) {
    const want = dropsOf({ segs: segsOf(meta.table), marks: meta.marks, mode: meta.mode, fullToMs: meta.fullToMs, ...o });
    if (!want.length) return [];
    store.dropSegs(id, want);
    const left = store.numbers(id);
    if (!left) return want;                                  // 一覧を読めない。次に消し直す
    const stay = new Set(left);
    meta.table = meta.table.filter((r) => !want.includes(r.n) || stay.has(r.n));
    return want.filter((n) => stay.has(n));
  }

  /** ［今の所を残す］。録音中の会議の、会議の時計で atMs の前後 5 分を残す */
  function mark(id, atMs) {
    const L = live.get(id);
    if (!L || L.closed || !fin(atMs)) return Promise.resolve(no('off'));
    L.meta.marks.push({ id: store.newId(), atMs, by: 'hand', code: '', segId: '', lines: [], seen: true });
    return chain(L, async () => {
      if (L.dropped) return no('off');
      if (!(await made(L))) return no('no-key');
      const held = writeHold(L);
      const saved = save(id);
      return held.ok && saved.ok ? { ok: true } : no((held.ok ? saved : held).code);
    });
  }

  /** 会議を締める。列に残った区間を書き終えてから、判定待ちか済みにする */
  function end(id, { endMs, pauses = [] } = {}) {
    const L = live.get(id);
    if (!L) return Promise.resolve();
    L.closed = true;
    const endedAt = now();
    return chain(L, () => {
      live.delete(id);
      if (L.dropped) return;
      const { meta } = L;
      Object.assign(meta, { endedAt, endMs: fin(endMs) ? endMs : lastMsOf(meta), pauses });
      if (!L.made) { metas.delete(id); return; }             // 初めから終わりまで鍵が無かった。残した物も無い
      settle(id, meta);
    });
  }
  const lastMsOf = (meta) => Math.max(0, ...meta.table.map((r) => r.atMs + r.ms).filter(fin));

  // 録音の終わった会議の行き先を決め、残さない区間を消す
  function settle(id, meta) {
    const kept = meta.mode === 'full' || meta.fullToMs > 0;  // 手で残した所のほかも残る会議
    if (meta.judge) meta.state = 'wait';
    else meta.state = kept ? 'unread' : 'done';
    if (!meta.judge && !kept && !meta.marks.length) { erase(id, meta); return; }
    save(id);
    trim(id, meta);
  }

  /** 終わった会議の、残さない区間を消す。消しきれなければ、次の見回りで続ける */
  function trim(id, meta) {
    if (meta.trimmedAt) return;
    const left = dropFrom(id, meta, { nowMs: meta.endMs, ended: true, done: meta.shrunk === true });
    if (left.length) { say(`消し残し ${left.length}`); return; }
    meta.trimmedAt = now();
    if (save(id).ok) store.clearHold(id);
  }

  // 会議を丸ごと消す。消せない間は印を付けておき、見回りで消し直す
  function erase(id, meta) {
    if (store.drop(id)) { metas.delete(id); dirty.delete(id); return true; }
    meta.state = 'drop';
    save(id);
    return false;
  }

  /** 会議の音声を捨てる。keepMarks なら、手で残した所の前後 5 分だけを残す。判定はしない */
  function discard(id, keepMarks = false) {
    const L = live.get(id);
    if (!L) return Promise.resolve(false);
    const { meta } = L;
    const keep = keepMarks && meta.marks.length > 0;
    Object.assign(L, { closed: true, dropped: !keep });
    Object.assign(meta, { judge: false, why: 'only' });
    return chain(L, () => {
      if (!L.made) return true;
      if (!keep) return erase(id, meta);
      Object.assign(meta, { mode: 'rolling', fullToMs: 0 });
      writeHold(L);
      save(id);
      dropFrom(id, meta, { nowMs: lastMsOf(meta), ended: true });
      return true;
    });
  }

  /** 列に残った書き込みが終わるまで待つ */
  const flush = (id) => (live.has(id) ? live.get(id).tail : Promise.resolve());

  async function sweep() {
    const key = await store.ready();
    if (!key.ok) for (const id of store.list() || []) if (!live.has(id)) store.sweepHeld(id);
  }

  return { start, setMode, segment, mark, end, flush, discard, sweep };
}

module.exports = { makeHcFlow, holdOf, QUEUE_MAX };
