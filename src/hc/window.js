/*
 * window.js — 候補の前後 5 分と、消してよい区間の計算（計画のタスク 1）
 *
 * 時刻はどれも会議の時計（atMs。一時停止の間は数えない）。純粋な計算だけ。
 * 迷ったら残す: 時刻や長さの分からない区間と、知らない残し方の会議では、消す番号を返さない。
 */
'use strict';

const { WINDOW_MS } = require('./policy');

const fin = Number.isFinite;

/** 候補 [{ atMs }] → 前後 5 分の範囲 [{ from, to }]。重なる・触れる物は1つに。endMs が無ければ（録音中）終わりで切らない */
function windowsOf(marks, endMs = Infinity) {
  const at = (marks || []).map((m) => (m ? m.atMs : NaN)).filter(fin).sort((a, b) => a - b);
  const out = [];
  for (const t of at) {
    const from = Math.max(0, t - WINDOW_MS);
    const to = Math.min(fin(endMs) && endMs >= t ? endMs : Infinity, t + WINDOW_MS);   // 候補より前の終わりは信じない
    const last = out[out.length - 1];
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  return out;
}

const known = (seg) => fin(seg.atMs) && fin(seg.durationMs);

/** 区間が範囲のどれかに少しでも重なるか（端がちょうど触れるだけは、重なる音が無い） */
function keepSeg(seg, windows) {
  if (!known(seg)) return true;
  const end = seg.atMs + seg.durationMs;
  return windows.some((w) => seg.atMs < w.to && end > w.from);
}

/**
 * 消してよい区間の番号。marks は残す候補（手で残した所も）。
 *  時刻の読めない候補が1つでもあれば、どこを残すか分からないので何も消さない
 *  done   会議の全部を読めた → 残し方に関わらず、範囲の外を消す
 *  fullToMs 途中で rolling に替わった時の境目（会議の時計）。それより前に始まった区間は、読めるまで消さない。
 *           番号で区切ると、替える前に始まり、替えた後に届いたもう片方の流れの区間が消える
 *  ended  会議が終わった → rolling の直近 5 分も消す
 */
function dropsOf({ segs, marks, nowMs, mode, fullToMs, ended = false, done = false }) {
  if (!Array.isArray(marks) || !marks.every((m) => m && fin(m.atMs))) return [];
  const windows = windowsOf(marks);
  const outside = segs.filter((s) => !keepSeg(s, windows));
  if (done) return outside.map((s) => s.n);
  if (mode !== 'rolling' || !fin(fullToMs)) return [];
  return outside
    .filter((s) => s.atMs >= fullToMs && (ended || s.atMs + s.durationMs <= nowMs - WINDOW_MS))
    .map((s) => s.n);
}

module.exports = { windowsOf, keepSeg, dropsOf };
