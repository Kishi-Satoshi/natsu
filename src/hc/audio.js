/*
 * audio.js — 暗号を解いた区間を、聞くための1本の WAV につなぐ（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 11b）
 *
 * 左がマイク、右が PC の音。区間の無い所は無音。流れの分からない区間（1本で録った会議）は両方に入れる。
 * メモリの中だけで作る。平文のファイルは作らない。
 */
'use strict';

const { pcmOf } = require('../mainlib');

const RATE = 16000;
const BLOCK = 4;                      // 16bit × 左右
const HEAD = 44;

function header(frames) {
  const b = Buffer.alloc(HEAD);
  const size = frames * BLOCK;
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + size, 4); b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * BLOCK, 28); b.writeUInt16LE(BLOCK, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(size, 40);
  return b;
}

/** segs は [{ atMs, src, wav }]。会議の時計で from から to まで → WAV */
function stitch({ segs, from, to }) {
  const frames = Math.max(0, Math.round(((to - from) * RATE) / 1000));
  const out = Buffer.concat([header(frames), Buffer.alloc(frames * BLOCK)]);
  for (const s of segs) {
    const pcm = pcmOf(s.wav);
    if (!pcm) continue;
    const start = Math.round(((s.atMs - from) * RATE) / 1000);
    const step = pcm.rate / RATE;
    const end = Math.min(frames, start + Math.floor(pcm.n / step));
    for (let i = Math.max(0, start); i < end; i += 1) {
      const v = s.wav.readInt16LE(pcm.body + Math.floor((i - start) * step) * 2);
      const o = HEAD + i * BLOCK;
      if (s.src !== 'loopback') out.writeInt16LE(v, o);
      if (s.src !== 'mic') out.writeInt16LE(v, o + 2);
    }
  }
  return out;
}

/** stitch が作る WAV の大きさ */
const bytesOf = (ms) => HEAD + Math.max(0, Math.round((ms * RATE) / 1000)) * BLOCK;

module.exports = { stitch, bytesOf, RATE };
