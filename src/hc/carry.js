/*
 * carry.js — 残した音声を持ち出す・持ち込む（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 13・14）
 *
 * ファイルの形は pack.js。ここは、選んだ所を集めて書く所と、別の PC から移す所。
 *  - 書く先と読む先は、いつも本人が Windows の窓で選ぶ。NaTsu は送らない。
 *  - 途中でだめなら、書きかけのファイルを消す。
 *  - 持ち込みは足すだけ。もうある会議には触らない。会議の meta を最後に書くので、途中で止まっても、もう一度読み込めば続きが入る。
 *  - 録音中は動かさない。投げずに { ok: false, error } で返す。Electron は読み込まない。
 */
'use strict';

const path = require('node:path');
const { WINDOW_MS } = require('./policy');
const { stitch, bytesOf } = require('./audio');
const P = require('./pack');
const { isMeta } = require('./flow');

const SIDE_MIN = 30 * 1000;            // 前と後ろは、縮めてもここまで
const NOTE_MAX = 2000;
const BUSY = '録音中は使えません。録音が終わってから、もう一度押してください。';
const WRITE = 'ファイルを書けませんでした。空きと、保存する場所を確かめてください。';
const READ = {
  'not-ours': 'このファイルは、NaTsu の移すためのファイルではありません。',
  pass: '開けませんでした。合い言葉を確かめてください。',
  broken: 'ファイルが壊れているか、途中で切れています。何も読み込んでいません。',
};

const no = (error, o) => ({ ok: false, error, ...o });
const fin = Number.isFinite;
const side = (ms) => (fin(ms) ? Math.min(WINDOW_MS, Math.max(SIDE_MIN, ms)) : WINDOW_MS);
const two = (n) => String(n).padStart(2, '0');

function makeHcCarry({ store, flow, now = Date.now, recording, titleOf, kindOf, askSave, askOpen, fs = require('node:fs'), changed }) {
  let busy = false;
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

  // ---- 相談用のファイル
  /** o は { id, picks: [{ markId, before, after }], note } → { ok, pass, files, bad }。bad は、開けずに途切れた区間の数 */
  const pack = (o) => once(async () => {
    const { id, picks, note } = o || {};
    const r = flow.results().find((x) => x.id === id && x.state !== 'locked');
    const chosen = r && Array.isArray(picks) ? r.marks.map((m) => ({ m, p: picks.find((x) => x && x.markId === m.id) })).filter((x) => x.p) : [];
    if (!chosen.length) return no('入れる所を選んでください。');
    const plans = chosen.map(({ m, p }) => {
      const end = Math.max(r.endMs, m.atMs);
      const full = { fullFrom: Math.max(0, m.atMs - WINDOW_MS), fullTo: Math.min(end, m.atMs + WINDOW_MS) };
      const from = Math.max(0, m.atMs - side(p.before));
      const to = Math.min(end, m.atMs + side(p.after));
      return { m, from, to, ...full, bytes: m.audio ? bytesOf(to - from) : 0 };
    });
    const groups = P.groupsOf(plans);
    if (!groups) return no('1か所の音声が大きすぎます。前と後ろを縮めてください。');
    const first = await askSave({ name: `相談用のファイル ${stamp()}.html`, ext: 'html' });
    if (!first) return no('');
    const base = first.replace(/\.html$/i, '');
    const files = groups.map((_g, i) => (i ? `${base} (${i + 1}).html` : first));
    if (files.slice(1).some((f) => fs.existsSync(f))) return no('同じ名前の続きのファイルがもうあります。別の名前で保存してください。');
    const title = (r.pageId && await titleOf(r.pageId)) || '（題名の分からない議事録）';
    const pass = P.makePass();
    const done = [];
    let bad = 0;
    try {
      for (const [i, group] of groups.entries()) {
        const items = [];
        for (const { m, bytes, ...range } of group) {
          const sound = bytes ? await soundOf(id, range.from, range.to) : { wav: null, bad: 0 };
          bad += sound.bad;
          items.push({
            title, startedAt: r.startedAt, atMs: m.atMs, by: m.by, kind: m.by === 'ai' ? kindOf(m.code) : '', ...range,
            cut: range.from > range.fullFrom || range.to < range.fullTo, bad: sound.bad, wav: sound.wav,
            lines: m.lines.filter((l) => l.atMs >= range.from && l.atMs <= range.to).map(({ atMs, src, text }) => ({ atMs, src, text })),
          });
        }
        const html = await P.makeHtml({ items, note: String(note || '').slice(0, NOTE_MAX), pass, madeAt: now(), no: i + 1, of: groups.length });
        done.push(files[i]);
        await fs.promises.writeFile(files[i], html);
      }
    } catch (_) { wipe(done); return no(WRITE); }
    return { ok: true, pass, files: files.map((f) => path.basename(f)), bad };
  });

  // ---- PC を替える時
  /** 残した物の全部を1つのファイルにする → { ok, pass, files, left, bad }。left は開けないので入れなかった会議、bad は読めずに抜けた音声の数 */
  const moveOut = () => once(async () => {
    await flow.tidy();                                         // 起動の直後でも、残した会議の全部を数える
    const all = flow.results();
    const rows = all.filter((r) => r.state !== 'locked');
    if (!rows.length) return no('移せる音声がありません。');
    const file = await askSave({ name: `natsu 移すファイル ${stamp()}.natsu-hc`, ext: 'natsu-hc' });
    if (!file) return no('');
    const pass = P.makePass();
    const temp = `${file}.part`;
    let h = null;
    let left = all.length - rows.length;
    let bad = 0;
    try {
      h = await fs.promises.open(temp, 'w');
      const w = await P.moveWriter({ pass, write: (b) => h.writeFile(b) });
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
      await w.close();
      await h.sync();
      await h.close();
      h = null;
      await fs.promises.rename(temp, file);
    } catch (_) {
      if (h) await h.close().catch(() => {});
      wipe([temp]);
      return no(WRITE);
    }
    return { ok: true, pass, files: [path.basename(file)], left, bad };
  });

  /** 移すファイルを読み込む → { ok, added, same }。初めに終わりまで確かめ、壊れていれば何も足さない */
  const moveIn = (pass) => once(async () => {
    if (P.flatPass(pass).length !== 16) return no('合い言葉は 16 字です。もう一度確かめてください。');
    const key = await store.ready();
    if (!key.ok) return no('この PC で音声の鍵を使えないので、読み込めません。');
    const file = await askOpen({ ext: 'natsu-hc' });
    if (!file) return no('');
    let h = null;
    let added = 0;
    let same = 0;
    let now1 = null;                                          // いま入れている会議 { id, meta }。もうある会議なら null
    const must = (r) => { if (!r.ok) throw Object.assign(new Error('write'), { code: r.code }); };
    const finish = () => { if (now1) { must(store.writeMeta(now1.id, now1.meta)); added += 1; } now1 = null; };
    try {
      h = await fs.promises.open(file, 'r');
      const read = async (at, len) => { const b = Buffer.alloc(len); const { bytesRead } = await h.read(b, 0, len, at); return b.subarray(0, bytesRead); };
      let odd = false;
      const ok = await P.readMove({ pass, read, each: async (row) => { if (row.t === 'meta' && !isMeta(row.meta)) odd = true; } });
      if (!ok.ok || odd) return no(READ[ok.code || 'broken']);
      const end = await P.readMove({ pass, read, each: async (row, wav) => {
        if (row.t === 'meta') {
          finish();
          if (store.readMeta(row.id).code !== 'missing') { same += 1; return; }   // 開けない物も含めて、もうある会議には触らない
          must(store.adopt(row.id));
          now1 = { id: row.id, meta: row.meta };
        } else if (row.t === 'seg' && now1 && row.id === now1.id) must(await store.putSeg(row.id, row.seg, wav));
      } });
      must(end);                                               // 確かめた後にファイルが切れた。最後の会議は、そろった物と見せない
      finish();
    } catch (_) {
      return no(added || now1 ? `途中で止まりました（${added} つの会議を読み込みました）。空きを確かめて、同じファイルをもう一度読み込んでください。続きから入ります。` : 'ファイルを読めませんでした。');
    } finally {
      if (h) await h.close().catch(() => {});
      if (added) { await flow.tidy(); changed(); }
    }
    return { ok: true, added, same };
  });

  return { soundOf, pack, moveOut, moveIn, busy: () => busy };
}

module.exports = { makeHcCarry };
