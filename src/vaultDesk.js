/*
 * vaultDesk.js — パスワードの列を、見る・コピーする・書く・鍵の控え（計画 docs/plans/2026-12-26-password.md の決めたこと 4・13〜17・21〜23）
 *
 * 決まり:
 *  - 平文を画面へ渡すのは reveal だけ。画面の共有に写らない印が入ってから渡し、入らなければ渡さない。30 秒で伏せるよう画面に頼む。
 *  - コピーは画面に平文を渡さない。Windows の履歴に残らない形で置けた時だけ「できた」と答え、30 秒の後、中身が同じままなら消す。
 *  - 値は行と列の ID で受け、DB から読む。画面から来た暗号の字は開かない。
 *  - 平文・合い言葉・ファイルの場所を記録に書かない。
 *  - Electron は読み込まない（窓・クリップボード・ダイアログは呼ぶ側からもらう）。
 */
'use strict';

const path = require('node:path');

const SHOW_MS = 30000;
const FRAME_MS = 60;          // 印は次の描き直しから効く（Electron の説明）。描き直しを数回待ってから平文を渡す
const FILE_MAX = 256 * 1024;
const no = (code) => ({ ok: false, code });

function makeVaultDesk({
  vault, cellOf, copy, clear, shield, hide: tellHide, askSave, askOpen,
  fs = require('node:fs'), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), later = setTimeout, cancel = clearTimeout,
}) {
  let turn = 0;               // 見る頼みの番号。待っている間に伏せた・別のを見た時は、古い答えを渡さない
  let showing = null;         // 30 秒の時計
  let copied = null;          // { text, timer }

  async function plainOf(o) {
    let value = null;
    try { value = await cellOf(o); } catch (_) { return no('gone'); }
    return typeof value === 'string' ? vault.open(value) : no('gone');
  }

  /** 伏せた後に画面が呼ぶ。印を外す */
  function hide() {
    turn += 1;
    if (showing) cancel(showing);
    showing = null;
    shield(false);
    return { ok: true };
  }
  /** 共有に写らない印を付ける。30 秒たったら、伏せるよう画面に頼む（印は、画面が伏せて hide を呼ぶまで外さない） */
  async function cover() {
    turn += 1;
    const mine = turn;
    if (showing) cancel(showing);
    showing = null;
    if (!shield(true)) { shield(false); return no('shield'); }
    await sleep(FRAME_MS);
    if (mine !== turn) return no('stale');
    showing = later(tellHide, SHOW_MS);
    return { ok: true };
  }
  async function reveal(o) {
    const p = await cover();
    if (!p.ok) return p;
    const mine = turn;
    const r = await plainOf(o);
    if (mine !== turn) return no('stale');
    if (!r.ok) hide();
    return r;
  }

  async function wipe() {
    const c = copied;
    copied = null;
    if (!c) return;
    cancel(c.timer);
    await clear(c.text);
  }
  async function copyCell(o) {
    const r = await plainOf(o);
    if (!r.ok) return r;
    if (copied) cancel(copied.timer);
    const mine = { text: r.text, timer: null };
    copied = mine;                                    // 置く前に覚える（遅れて置かれた時も消せるように）
    const done = await copy(r.text);
    if (copied === mine) mine.timer = later(wipe, SHOW_MS);
    return done ? { ok: true } : no('copy');
  }

  /** ロック・スリープ・窓を隠した時。出ている平文を伏せるよう頼み、クリップボードの値も消す */
  function cut() {
    if (showing) tellHide();
    return wipe();
  }

  /** 控えのファイルを作る → { ok, pass, name }。合い言葉はここで1回だけ返す */
  async function backup() {
    const r = await vault.backup();
    if (!r.ok) return r;
    const file = await askSave();
    if (!file) return no('cancel');
    try { await fs.promises.writeFile(file, r.data, 'utf8'); } catch (_) { return no('file'); }
    return { ok: true, pass: r.pass, name: path.basename(file) };
  }
  async function restore(pass) {
    if (typeof pass !== 'string' || !pass.trim() || pass.length > 200) return no('pass');
    const file = await askOpen();
    if (!file) return no('cancel');
    let data = '';
    try {
      if ((await fs.promises.stat(file)).size > FILE_MAX) return no('not-ours');
      data = await fs.promises.readFile(file, 'utf8');
    } catch (_) { return no('file'); }
    return vault.restore(pass, data);
  }

  return { seal: vault.seal, newKey: vault.newKey, first: vault.first, cover, reveal, hide, copy: copyCell, cut, wipe, backup, restore };
}

module.exports = { makeVaultDesk, SHOW_MS };
