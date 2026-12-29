/*
 * host.js — ハラスメントチェックを main につなぐ所（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 7・8）
 *
 * main.js の会議（meeting）の物を flow.js の言葉に直して渡す。決まりは2つ。
 *  - 使わない時（オフ・使えない版）は、フォルダも作らず、議事録の DB にも聞かず、外へも出ない。今までと同じに動く。
 *  - ここの失敗で、録音・文字起こし・破棄を止めない。録音の道から呼ぶ関数は投げない。
 * Electron は読み込まない（使う物はもらう）。
 */
'use strict';

const { makeHcStore, makeHcLog } = require('./store');
const { makeHcFlow } = require('./flow');

const LATE_SLACK_MS = 1500;
const START_MS = 1000;            // 始めてすぐの切り替えは、初めからの切り替えとみなす

/** 会議の時計の今（一時停止を数えない） */
function clockOf(m, at = Date.now()) {
  return Math.max(0, at - m.startedAt - (m.pausedMs || 0) - (m.paused && m.pausedAt ? at - m.pausedAt : 0));
}

function makeHcHost({ root, fs, J, safeStorage, platform = process.platform, now = Date.now, ask, freeBytes, facts, tell }) {
  const log = makeHcLog({ root, fs, now });
  const store = makeHcStore({ root, safeStorage, J, fs, platform, log });
  const flow = makeHcFlow({ store, ask, now, freeBytes, facts, log, tell });
  const never = new Set();        // この起動の間に、残さずに始めた会議の議事録（forget で探す物が無い）
  let owed = false;               // 前の会議の区間が、まだ届くかもしれない
  const safely = (job, other) => { try { return job(); } catch (e) { log(`つなぎの失敗（${(e && e.code) || 'UNKNOWN'}）`); return other; } };
  /** 前に何かを残した PC か。無ければ、見回りも片付けも要らない */
  const used = () => fs.existsSync(root);

  function begin(m) {
    m.hc = safely(() => flow.start({ pageId: m.pageId, startedAt: m.startedAt, localOnly: m.localOnly }), '');
    if (!m.hc) never.add(m.pageId);
  }

  // 前の会議の最後の区間か。録音バーは会議の印を送らないので、あり得ない形だけを見分ける
  function late(m, seg, isFinal) {
    if (!owed) return false;
    if (seg.durationMs > clockOf(m, now()) + LATE_SLACK_MS || (isFinal && !m.stopping)) return true;
    owed = false;
    return false;
  }
  /** 区間が届いた。seg は議事録の区間（id は s と番号） */
  function segment(m, seg, wav, isFinal) {
    if (!m.hc) return;
    safely(() => {
      if (late(m, seg, isFinal)) { log('前の会議の区間が遅れて届きました'); return; }
      flow.segment(m.hc, { n: Number(seg.id.slice(1)), atMs: seg.atMs, durationMs: seg.durationMs, src: seg.src || '', wall: now() - seg.durationMs }, wav);
    });
  }

  /** この会議をオフラインモードにした */
  function localOnly(m) {
    if (!m.hc || !m.localOnly) return;
    const at = clockOf(m, now());
    safely(() => flow.setMode(m.hc, { to: 'rolling', why: 'local', atMs: at < START_MS ? 0 : at }));
  }
  /** 機能をオフにした */
  function off(m) {
    if (m && m.hc) safely(() => flow.setMode(m.hc, { to: 'off', why: 'off', atMs: clockOf(m, now()) }));
  }

  /** ［今の所を残す］ → { ok } */
  const mark = async (m) => (m && m.hc && !m.stopping ? flow.mark(m.hc, clockOf(m, now())) : { ok: false, code: 'off' });
  const marks = (m) => (m && m.hc ? flow.handMarks(m.hc) : 0);

  function end(m) {
    owed = m.finalTimedOut === true;      // 残さない会議の区間も、遅れて次の会議に届く
    if (!m.hc) return;
    safely(() => { flow.end(m.hc, { endMs: m.offsetMs, pauses: m.pauses }); });
  }

  /** この会議の音声は残さない（録音は続ける）。keep なら、手で残した所だけを残す */
  function optOut(m, keep) {
    if (!m || !m.hc) return;
    safely(() => {
      flow.discard(m.hc, keep, m.segments);
      flow.end(m.hc, { endMs: m.offsetMs, pauses: m.pauses });
    });
    m.hc = '';
  }
  /** 会議を破棄した */
  function discard(m, keep) {
    owed = true;
    optOut(m, keep);
  }

  /** 破棄した議事録の音声を消す → 消せたか（使っていなければ、いつも真） */
  const forget = async (pageId) => (used() && !never.has(pageId) ? flow.forget(pageId) : true);
  /** 議事録にならない下書きの会議（破棄ではない）。音声は残す。投げない */
  const orphan = async (pageId) => { try { if (used()) await flow.orphan(pageId); } catch (e) { log(`つなぎの失敗（${(e && e.code) || 'UNKNOWN'}）`); } };
  const sweep = async () => { if (used()) await flow.sweep(); };

  return { store, flow, used, begin, segment, localOnly, off, mark, marks, end, discard, optOut, orphan, forget, sweep, busy: flow.busy, flushAll: flow.flushAll };
}

module.exports = { makeHcHost, clockOf };
