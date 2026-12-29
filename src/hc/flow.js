/*
 * flow.js — ハラスメントチェックの流れ（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 5・6）
 *
 * 録音中: 届いた区間を会議ごとの列に入れてすぐ返し、裏で順に暗号の控えを書く。残し方（full・rolling）を守る。
 * 会議の後: 見回り（sweep。起動の時と 60 秒ごと）が、初めに片付け、次に判定する。合図は受けず、今の値を毎回聞く。
 *
 * 会議の状態（meta.state）: 'rec' 録音中 → 'wait' 判定待ち → 'done' 済み | 'unread' 読めなかった。'drop' は消す途中。
 * 読めなかった理由（meta.why）: 'local' オフラインモード・'ai' 使える AI が無い・'off' 機能をオフ・'stopped' 中継が止めた・'purged' 議事録が消えた・
 *   'no-text' 文字が無い・'failed' 頼み直してもだめ。'only' は、手で残した所だけを残した会議。
 *
 * 決まり:
 *  - 録音の道（start・segment・setMode）は、ディスクを触らずに返し、投げない。書くのは会議ごとの列（L.tail）で1つずつ。
 *  - 平文の印（hold.json）は、区間や手で残した印より先に書く。後に書くと、その間に落ちて鍵も失った時、残すはずの音声を片付けが消す。
 *  - 迷ったら消さない。消す番号を決めるのは window.js の dropsOf だけ。
 *  - 記録には符号と数だけ。題名・ページの印・文は書かない。
 *  - Electron は読み込まない。時計・空き・AI・今の値（facts）は、もらった関数で毎回聞く。
 *    議事録と待ちの数（pageState・linesFor・pendingOf）は、答えを待つ形でもよい。待つ間に会議が消えることがあるので、後で確かめる。
 */
'use strict';

const P = require('./policy');
const G = require('./judge');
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

function makeHcFlow({ store, ask, now = Date.now, freeBytes = () => Infinity, facts, log = () => {}, tell = () => {} }) {
  const live = new Map();             // 録音中の会議: 印 → { meta, tail, bytes, … }
  const metas = new Map();            // 読んだ会議のようす: 印 → meta
  const dirty = new Set();            // 書けなかった会議のようす（見回りで書き直す）
  const locked = new Map();           // 開けない会議: 印 → 符号
  const gonePages = new Set();        // この起動の間に音声を消し終えた議事録
  const tried = new Set();            // 起動してから、つながった状態で頼んだ会議
  let judging = null;                 // 判定の見回り（1つずつ）
  let asking = false;                 // 今 AI に頼んでいる
  let cleaning = null;
  let tidied = false;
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

  const handMark = (atMs, lines = []) => ({ id: store.newId(), atMs, by: 'hand', code: '', segId: '', lines, seen: true });

  /** ［今の所を残す］・［ここを残す］。会議の時計で atMs の前後 5 分を残す */
  function mark(id, atMs) {
    const L = live.get(id);
    if (!L && metas.has(id) && fin(atMs)) return markLater(id, metas.get(id), atMs);
    if (!L || L.closed || !fin(atMs)) return Promise.resolve(no('off'));
    L.meta.marks.push(handMark(atMs));
    return chain(L, async () => {
      if (L.dropped) return no('off');
      if (!(await made(L))) return no('no-key');
      const held = writeHold(L);
      const saved = save(id);
      return held.ok && saved.ok ? { ok: true } : no((held.ok ? saved : held).code);
    });
  }

  // 録音の終わった会議で、残っている録音を聞きながら残す
  async function markLater(id, meta, atMs) {
    if (!hasAudio(meta, atMs)) return no('no-audio');
    const lines = G.linesAround(await textOf(meta) || [], atMs);
    if (!hasAudio(meta, atMs) || !here(id, meta)) return no('no-audio');   // 待つ間に片付いた
    meta.marks.push(handMark(atMs, lines));
    return save(id);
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

  // 会議の全部を読めた。候補の前後 5 分と手で残した所のほかは、もう要らない
  const whole = (meta) => meta.state === 'done' && meta.judge && !meta.partial && !meta.more;
  const retrim = (id, meta) => { meta.trimmedAt = 0; save(id); trim(id, meta); };

  /** 終わった会議の、残さない区間を消す。消しきれなければ、次の見回りで続ける */
  function trim(id, meta) {
    if (meta.trimmedAt) return;
    const left = dropFrom(id, meta, { nowMs: meta.endMs, ended: true, done: meta.shrunk === true || whole(meta) });
    if (left.length) { say(`消し残し ${left.length}`); return; }
    meta.trimmedAt = now();
    if (save(id).ok) store.clearHold(id);
  }

  // 会議を丸ごと消す。消せない間は印を付けておき、見回りで消し直す
  function erase(id, meta) {
    if (store.drop(id)) { metas.delete(id); dirty.delete(id); gonePages.add(meta.pageId); return true; }
    meta.state = 'drop';
    save(id);
    return false;
  }

  /** 会議の音声を捨てる。keepMarks なら、手で残した所の前後 5 分だけを残す。判定はしない。segments は、消える議事録の文 → 消せたか */
  function discard(id, keepMarks = false, segments = null) {
    const L = live.get(id);
    const meta = metas.get(id);
    if (!meta) { locked.delete(id); return Promise.resolve(store.drop(id)); }
    const keep = keepMarks && meta.marks.some((m) => m.by === 'hand');
    const job = () => {
      if (L && !L.made) { metas.delete(id); gonePages.add(meta.pageId); return true; }   // 鍵が使えず、何も書いていない
      if (!keep) return erase(id, meta);
      Object.assign(meta, { mode: 'rolling', fullToMs: 0, marks: meta.marks.filter((m) => m.by === 'hand'), trimmedAt: 0 });
      store.writeHold(id, holdOf(meta, now()));
      if (!L) { settle(id, meta); return true; }
      save(id);
      dropFrom(id, meta, { nowMs: lastMsOf(meta), ended: true });
      return true;
    };
    Object.assign(meta, { judge: false, why: 'only' });
    if (keep && segments) {
      for (const m of meta.marks) if (!m.lines.length) m.lines = G.linesAround(segments, m.atMs);
      meta.linesAt = now();
    }
    if (keep && (!L || L.made)) save(id);                      // 途中で落ちても、forget が残す所まで消さないように
    if (!L) return Promise.resolve(job());
    Object.assign(L, { closed: true, dropped: !keep });
    return chain(L, job);
  }

  const tidy = () => {
    if (!cleaning) cleaning = clean().catch((e) => { say(`片付けが止まりました（${(e && e.code) || 'UNKNOWN'}）`); }).finally(() => { cleaning = null; });
    return cleaning;
  };
  /** 発言もメモも無いまま落ちて、議事録にならない会議。破棄ではないので、音声があれば forget に消させない。音声を開けずに印だけ付ける */
  async function orphan(pageId) {
    await store.ready();
    for (const id of store.list() || []) {
      if (live.has(id)) continue;
      if (!metas.has(id)) {
        const r = store.readMeta(id);
        if (!r.ok) continue;                                   // 開けない会議は、forget も消さない
        metas.set(id, r.meta);
      }
      const meta = metas.get(id);
      const have = store.numbers(id);
      if (meta.pageId !== pageId || (have && !have.length)) continue;
      meta.orphan = true;
      save(id);
    }
  }

  /** 破棄した議事録の会議を消す。手で残した所を残すと答えた会議と、破棄でなく消えた会議（orphan）は消さない → 消し終えたか */
  async function forget(pageId) {
    await tidy();
    let ok = store.list() !== null && (!locked.size || gonePages.has(pageId));   // 開けない会議は、どの議事録の物か分からない
    for (const [id, meta] of [...metas]) {
      if (meta.pageId !== pageId || meta.orphan) continue;
      await flush(id);                                         // いま捨てている途中なら、済んでから見る
      if (here(id, meta) && !(meta.why === 'only' && meta.state !== 'drop') && !(await discard(id))) ok = false;
    }
    return ok;
  }

  /** 列に残った書き込みが終わるまで待つ */
  const flush = (id) => (live.has(id) ? live.get(id).tail : Promise.resolve());
  const flushAll = () => Promise.all([...live.keys()].map(flush));
  /** 手で残した所の数 */
  const handMarks = (id) => (metas.has(id) ? metas.get(id).marks.filter((m) => m.by === 'hand').length : 0);

  // ---- 会議の後: 片付け（録音中・つながらない時・オフの時・契約が切れた後も、いつも初めにする）
  async function clean() {
    if (!live.size && !tidied) { store.cleanTemps(); tidied = true; }   // 録音中は、書いている途中の一時ファイルがある
    store.sweepGone();
    await store.ready();
    for (const id of store.list() || []) {
      if (!live.has(id)) await cleanOne(id);
    }
  }
  async function cleanOne(id) {
    if (!metas.has(id)) {
      const r = store.readMeta(id);
      if (!r.ok) {                                             // 鍵が無い・壊れている。平文の印だけで片付ける
        if (!locked.has(id)) say(`会議を開けません（${r.code}）`);
        locked.set(id, r.code);
        store.sweepHeld(id);
        return;
      }
      locked.delete(id);
      metas.set(id, r.meta);
    }
    const meta = metas.get(id);
    if (meta.state === 'drop') { erase(id, meta); return; }
    if (meta.state === 'rec') { await rebuild(id, meta); return; }
    if (dirty.has(id)) save(id);
    trim(id, meta);
    if (!meta.linesAt && !meta.judge) await fillLines(id, meta);
  }

  // 録音の途中で落ちた会議。音声を全部開けて台帳を作り直し、最後に書いた時を会議の終わりとみなす
  async function rebuild(id, meta) {
    const h = store.hold(id);
    const { segs, bad, code } = await store.segs(id);
    if (code) return;                                          // 一覧を読めない。次の見回りで
    say(`途中で終わった会議を締めます（区間 ${segs.length}・開けない ${bad.length}）`);
    meta.table = [...segs.map(rowOf), ...bad.map((b) => ({ n: b.n, atMs: null, ms: null, src: '', wall: null }))].sort(byN);
    Object.assign(meta, { endedAt: h && fin(h.lastAt) ? h.lastAt : now(), endMs: lastMsOf(meta) });
    settle(id, meta);
  }

  // ---- 会議の後: 判定
  const here = (id, meta) => metas.get(id) === meta;           // 待つ間に捨てられていないか
  async function textOf(meta) {
    const state = await facts.pageState(meta.pageId);
    if (state !== 'live' && state !== 'trash') return null;
    const all = await facts.linesFor(meta.pageId);
    return Array.isArray(all) ? all : null;
  }
  // 手で残した所の前後の文。文字がそろってから1回だけ入れる
  async function fillLines(id, meta, segments) {
    if (!segments && (await facts.pendingOf(meta.pageId)).auto > 0 && now() - meta.endedAt < P.PARTIAL_MS) return;
    const all = segments || await textOf(meta);
    if (!all || !here(id, meta)) return;
    for (const m of meta.marks) if (!m.lines.length) m.lines = G.linesAround(all, m.atMs);
    meta.linesAt = now();
    save(id);
  }

  function finish(id, meta, state, o = {}) {
    Object.assign(meta, { state, ...o, trimmedAt: 0, nextAt: 0 });
    say(`判定 ${state}${o.why ? `（${o.why}）` : ''}・候補 ${meta.marks.filter((m) => m.by === 'ai').length}${meta.partial ? '・一部' : ''}`);
    save(id);
    trim(id, meta);
    if (meta.marks.some((m) => !m.seen)) notify('found', meta);
    else if (state === 'unread') notify('unread', meta);
  }

  const keyOf = (i) => `${i.segId}@${i.atMs}`;
  function addMarks(meta, items, segments) {
    const old = meta.marks.filter((m) => m.by === 'ai');
    const { items: all, more } = G.mergeItems([old, items.filter((i) => !meta.gone.includes(keyOf(i)))]);   // 前の候補を先に残す
    const fresh = all.slice(old.length).map((i) => ({ id: store.newId(), atMs: i.atMs, by: 'ai', code: i.code, segId: i.segId, lines: G.linesAround(segments, i.atMs), seen: false }));
    meta.marks.push(...fresh);
    if (more) meta.more = true;
  }

  const rangeOf = (part) => { const span = [...part.ids.values()]; return { from: keyOf(span[0]), to: keyOf(span[span.length - 1]), lines: span.length }; };
  const sameRow = (part) => { const r = rangeOf(part); return (x) => x.from === r.from && x.to === r.to && x.lines === r.lines; };
  // 頼み直しの間に議事録が直されたら、もう無い分け方の行を外す（残すと、全部読めても「一部だけ」になる）
  function pruneParts(meta, parts) {
    const rows = parts.flatMap((p) => [p, ...(meta.parts.some((x) => x.split && sameRow(p)(x)) ? G.halve(p) || [] : [])]);
    meta.parts = meta.parts.filter((x) => rows.some((p) => sameRow(p)(x)));
  }

  // 1回分を頼む → 'ok' 済んだ（読めた・やめた）・'later' 後でもう一度・'pause' 今は何を頼んでもだめ・'gone' 会議が捨てられた
  async function askPart(id, meta, part, segments, isHalf) {
    const { from, to, lines } = rangeOf(part);
    let row = meta.parts.find(sameRow(part));
    if (!row) { row = { from, to, lines, ok: false, dead: false, split: false, tries: 0 }; meta.parts.push(row); }
    if (row.ok || row.dead) return 'ok';
    if (!row.split) {
      if (!facts.on() || facts.stopped() || !P.JUDGE_AIS.includes(facts.ai())) return 'pause';   // 前の回を待つ間に、オフにした・AI を替えた
      const r = await ask({ system: G.SYSTEM, ask: G.ASK, input: part.text });
      if (!waiting(id, meta)) return 'gone';
      const got = r.ok ? G.parseReply(r.text, part.ids) : r;
      if (got.ok) {
        row.ok = true;
        tried.add(id);
        addMarks(meta, got.items, segments);
        save(id);
        return 'ok';
      }
      const code = r.ok ? 'bad-reply' : r.code;
      say(`判定できません（${code}）`);
      if (code !== 'offline') tried.add(id);
      if (P.afterFail(code, Infinity) === 'wait') return 'pause';
      row.tries += 1;
      const next = P.afterFail(code, row.tries);
      if (next === 'wait') return 'later';
      if (next === 'stop' || isHalf || !G.halve(part)) { row.dead = true; return 'ok'; }
      row.split = true;
    }
    let all = 'ok';
    for (const half of G.halve(part)) {
      const r = await askPart(id, meta, half, segments, true);
      if (r === 'pause' || r === 'gone') return r;
      if (r !== 'ok') all = r;
    }
    return all;
  }

  const waiting = (id, meta) => here(id, meta) && meta.state === 'wait';
  async function judgeOne(id, meta) {
    const page = await facts.pageState(meta.pageId);
    if (!waiting(id, meta)) return;
    if (page === 'purged') { finish(id, meta, 'unread', { why: 'purged', judge: false }); return; }
    if (facts.stopped()) { finish(id, meta, 'unread', { why: 'stopped' }); return; }
    if (!facts.on()) { finish(id, meta, 'unread', { why: 'off' }); return; }
    const base = Math.max(meta.endedAt, meta.askedAt || 0);
    const late = () => now() - base >= P.STOP_MS;
    if (!P.JUDGE_AIS.includes(facts.ai())) { if (late()) finish(id, meta, 'unread', { why: 'ai' }); return; }
    if (late() && tried.has(id)) { giveUp(id, meta); return; }
    const wait = meta.nextAt - now();
    if (wait > 0 && wait <= P.RETRY_MS) return;                // それより先なら、時計が戻った。今頼む
    const pend = await facts.pendingOf(meta.pageId);
    const early = now() - base < P.PARTIAL_MS && !meta.askedAt;   // 本人が押した時は、ある文字だけで調べる
    if (early && (pend.auto > 0 || facts.summaryBusy(meta.pageId))) return;
    const segments = await textOf(meta);
    if (!segments || !waiting(id, meta)) return;
    const parts = G.partsOf(segments);
    meta.partial = pend.auto + pend.held > 0 || segments.some((s) => s.pending || s.failed);
    if (!parts.length) {                                       // 読む文字が無い。音声があるのに「候補なし」と言わない
      if (meta.partial || meta.table.length || meta.noAudio.length) finish(id, meta, 'unread', { why: 'no-text' });
      else finish(id, meta, 'done');
      return;
    }
    pruneParts(meta, parts);
    let again = false;
    for (const part of parts) {
      if (facts.recording()) { save(id); return; }             // 録音を先に。続きは、録音の後で
      const r = await askPart(id, meta, part, segments, false);
      if (r === 'gone') return;
      if (r !== 'ok') again = true;
      if (r === 'pause') break;
    }
    await fillLines(id, meta, segments);
    if (!again) { giveUp(id, meta); return; }
    Object.assign(meta, { lastTryAt: now(), nextAt: now() + P.RETRY_MS });
    save(id);
    if (late() && tried.has(id)) giveUp(id, meta);
  }
  // 頼むのを終える。1回分でも読めていれば済み（残りは「一部だけ」）、1つも読めなければ「読めなかった」
  function giveUp(id, meta) {
    const leaf = meta.parts.filter((x) => !x.split);
    if (leaf.some((x) => !x.ok)) meta.partial = true;
    if (leaf.some((x) => x.ok)) finish(id, meta, 'done');
    else finish(id, meta, 'unread', { why: 'failed' });
  }

  async function judgeAll() {
    for (const [id, meta] of [...metas]) {
      if (facts.recording()) return;
      if (meta.state !== 'wait' || live.has(id)) continue;
      asking = true;
      try { await judgeOne(id, meta); } catch (e) { say(`判定が止まりました（${(e && e.code) || 'UNKNOWN'}）`); } finally { asking = false; }
    }
  }

  /** 見回り。片付けてから判定する。判定が長引いても、片付けは次の見回りで動く */
  async function sweep() {
    await tidy();
    if (!judging) judging = judgeAll().finally(() => { judging = null; });
    await judging;
  }

  // ---- 結果
  function hasAudio(meta, atMs) {
    const windows = windowsOf([{ atMs }]);
    return segsOf(meta.table).some((s) => fin(s.atMs) && keepSeg(s, windows));
  }
  const canRetry = (meta) => meta.judge && (meta.state === 'unread' || (meta.state === 'done' && (meta.partial || meta.more)));

  /** ［もう一度調べる］。前の候補は消さずに足す。頼み終わるまで待つ */
  async function retry(id) {
    const meta = metas.get(id);
    if (!meta || live.has(id) || !canRetry(meta)) return no('no');
    if (!facts.on() || facts.stopped() || !P.JUDGE_AIS.includes(facts.ai())) return no('ai');
    Object.assign(meta, { state: 'wait', why: '', partial: false, more: false, parts: [], nextAt: 0, askedAt: now() });
    tried.delete(id);
    save(id);
    if (judging) await judging;
    await sweep();
    return { ok: true };
  }

  /** 候補を1つ消す。その前後の音声も、ほかに残す訳が無ければ消える */
  async function drop(id, markId) {
    const meta = metas.get(id);
    const m = meta && !live.has(id) && meta.marks.find((x) => x.id === markId);
    if (!m) return false;
    meta.marks = meta.marks.filter((x) => x !== m);
    if (m.by === 'ai') meta.gone.push(keyOf(m));
    if (!meta.judge && meta.mode === 'rolling' && !(meta.fullToMs > 0) && !meta.marks.length) return erase(id, meta);
    retrim(id, meta);
    return true;
  }

  /** ［残りの録音を消す］。候補の前後 5 分と手で残した所のほかを消す */
  async function shrink(id) {
    const meta = metas.get(id);
    if (!meta || live.has(id) || meta.state === 'wait') return false;
    meta.shrunk = true;
    retrim(id, meta);
    return meta.trimmedAt > 0;
  }

  /** 会議を1つ丸ごと消す（録音中の会議は消さない）→ 消せたか */
  const remove = async (id) => !live.has(id) && discard(id);

  /** 会議の時計で from から to までの区間 → { from, to, segs }。会議の外は切る */
  function clip(id, from, to) {
    const meta = metas.get(id);
    if (!meta || live.has(id)) return null;
    const range = { from: Math.max(0, from), to: Math.min(to, Math.max(meta.endMs, lastMsOf(meta))) };
    if (!(range.to > range.from)) return null;
    const rows = meta.table.filter((r) => fin(r.atMs) && r.atMs < range.to && r.atMs + r.ms > range.from);
    return { ...range, segs: rows.map((r) => ({ n: r.n, atMs: r.atMs, src: r.src })) };
  }

  function seen(id) {
    const meta = metas.get(id);
    if (!meta || meta.marks.every((m) => m.seen)) return;
    for (const m of meta.marks) m.seen = true;
    save(id);
  }

  /** 画面に出す一覧。新しい会議から。開けない会議は state: 'locked' */
  function results() {
    const out = [...metas].filter(([id, m]) => !live.has(id) && m.state !== 'drop').map(([id, m]) => ({
      id, pageId: m.pageId, startedAt: m.startedAt, endMs: m.endMs, state: m.state, why: m.why, judge: m.judge, asked: m.askedAt > 0,
      partial: m.partial, more: m.more, lost: m.noAudio.length > 0, canRetry: Boolean(canRetry(m)),
      audio: m.table.length > 0, shrunk: m.shrunk === true, emptied: m.gone.length > 0,
      holds: !m.shrunk && !whole(m) && (m.mode === 'full' || m.fullToMs > 0),   // 候補を全部消しても、録音が残る会議。候補ごとの held は、その候補を消しても、そこの音声が残るか
      rest: dropsOf({ segs: segsOf(m.table), marks: m.marks, done: true }).length > 0,
      marks: m.marks.map((k) => ({ ...k, audio: hasAudio(m, k.atMs), held: !m.shrunk && !whole(m) && (m.mode === 'full' || k.atMs + P.WINDOW_MS <= m.fullToMs) })).sort((a, b) => a.atMs - b.atMs),
    }));
    for (const [id, code] of locked) out.push({ id, pageId: '', startedAt: 0, endMs: 0, state: 'locked', why: code, judge: false, asked: false, partial: false, more: false, lost: false, canRetry: false, audio: true, shrunk: false, emptied: false, holds: false, rest: false, marks: [] });
    return out.sort((a, b) => b.startedAt - a.startedAt);
  }
  /** 判定を頼んでいる最中か（更新の再起動を待たせる） */
  const busy = () => asking;

  return { start, setMode, segment, mark, handMarks, end, flush, flushAll, discard, orphan, forget, sweep, retry, drop, remove, clip, shrink, seen, results, tidy, busy };
}

/** 移すファイルから来た会議の形。一覧と片付けが読む所だけを見る */
const isMeta = (m) => {
  const rows = (v, ok) => Array.isArray(v) && v.every((x) => x && typeof x === 'object' && ok(x));
  return Boolean(m) && typeof m === 'object' && typeof m.pageId === 'string' && ['wait', 'done', 'unread', 'drop'].includes(m.state) && ['full', 'rolling'].includes(m.mode)
    && [m.startedAt, m.endMs, m.fullToMs].every(fin) && Array.isArray(m.noAudio) && Array.isArray(m.gone) && Array.isArray(m.parts) && rows(m.table, (r) => Number.isInteger(r.n))
    && rows(m.marks, (k) => typeof k.id === 'string' && fin(k.atMs) && rows(k.lines, (l) => fin(l.atMs) && typeof l.text === 'string'));
};

module.exports = { isMeta, makeHcFlow, holdOf, QUEUE_MAX };
