/*
 * asks.js — 商談で「聞くこと」の項目を受けて、しまう（計画 docs/plans/2026-12-25-type-asks.md の決めたこと 16・17）
 *
 * 項目の字は中継の秘密の欄にだけあり、ログインした人の /v1/me の答えで届く。公開のこのリポジトリには書かない。
 * 期限はハラスメントチェックと同じ（ログインの期限 ＋ 7 日。src/hc/gate.js）。過ぎたら出さず、ファイルも消す。
 * Electron を読み込まない。どの口も投げない（ログインと録音の道を止めない）。記録に書くのは誤りの符号だけ。
 */
'use strict';

const { graceEnd, isOpen } = require('./hc/gate');

const LIMITS = Object.freeze({ groups: 10, items: 40, name: 40, ex: 200 });

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// 前後の空白を落とした1行の字。形が違えば null
function line(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return [...s].length <= max && !/[\p{Cc}\u2028\u2029]/u.test(s) ? s : null;
}

/** 届いた値・しまった値 → 整えた { v: 1, groups: [{ name, items: [{ name, ex }] }] } | null（形が違う・上限を越える）。relay/asks.mjs と同じ照らし */
function checkAsks(v) {
  if (!isObj(v) || v.v !== 1 || !Array.isArray(v.groups) || !v.groups.length || v.groups.length > LIMITS.groups) return null;
  const seen = new Set();
  const groups = [];
  for (const g of v.groups) {
    const name = isObj(g) ? line(g.name, LIMITS.name) : null;
    if (!name || !Array.isArray(g.items) || !g.items.length) return null;
    const items = [];
    for (const i of g.items) {
      const n = isObj(i) ? line(i.name, LIMITS.name) : null;
      const ex = n && i.ex !== undefined ? line(i.ex, LIMITS.ex) : '';
      if (!n || ex === null || seen.has(n) || seen.size >= LIMITS.items) return null;   // 同じ名前が2つあると、チェックがどちらのものか分からない
      seen.add(n);
      items.push({ name: n, ex });
    }
    groups.push({ name, items });
  }
  return { v: 1, groups };
}

/** store は read() → 値 | null・write(値)・remove()（投げてよい）。changed は、出せる項目が替わった時だけ呼ぶ */
function makeAsks({ store, changed = () => {}, log = () => {}, now = Date.now }) {
  let cur;                               // undefined はまだ読んでいない。{ until, asks } か null
  let owed = false;                      // 消せなかったファイルが残っている
  let unread = false;
  const say = (what, e) => log(`聞くこと: ${what}（${(e && e.code) || 'error'}）`);
  function drop() {
    cur = null;
    try { store.remove(); owed = false; } catch (e) { if (!owed) say('消せません', e); owed = true; }
  }
  function load() {
    if (owed) drop();
    if (cur === undefined) {
      try {
        const f = store.read();
        const asks = f && Number.isFinite(f.until) ? checkAsks(f.asks) : null;
        cur = asks ? { until: f.until, asks } : null;
      } catch (e) { if (!unread) say('読めません', e); unread = true; }   // 一時の失敗なら、次に見る時に読み直す
    }
    if (cur && cur.until <= now()) drop();
    return cur && isOpen(cur.until, now()) ? cur : null;
  }
  /** 今出してよい項目 | null */
  const get = () => { const c = load(); return c ? c.asks : null; };
  function put(fn) {
    const before = JSON.stringify(get());
    fn();
    if (JSON.stringify(get()) !== before) changed();
  }
  /** 中継の答え。asks が null なら消す。asks が無い・形が違う答えでは、前の項目のまま期限だけ延ばす */
  function heard(me) {
    put(() => {
      if (me.asks === null) { if (cur !== null) drop(); return; }
      const asks = checkAsks(me.asks) || (cur && cur.asks);
      if (!asks) return;
      cur = { until: graceEnd(me.exp, now()), asks };
      try { store.write({ v: 1, ...cur }); owed = false; } catch (e) { say('しまえません', e); }
    });
  }
  /** ログアウトした・中継が断ったメール */
  const clear = () => put(drop);
  return { get, heard, clear };
}

module.exports = { checkAsks, makeAsks, LIMITS };
