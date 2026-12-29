/*
 * gate.js — 配った版で、この機能を使ってよいか（計画 docs/plans/2026-12-25-hc-inhouse.md の決めたこと 1〜4）
 *
 * 決めるのは中継（/v1/me の hc）。アプリは、使ってよい期限 hcUntil（設定。ミリ秒）を1つだけ持つ。
 *   0 使えない・STOPPED（−1）中継が止めている・それより先の時刻 その時まで使える
 * 起動の直後の会議でも答えが決まるよう、使えるかを見る時は、通信も復号も待たない。
 * 期限切れ・つながらない・読めない答えでは値を替えない。0 にするのは、ログアウトと「止めたメール」（denied）だけ。
 */
'use strict';

const DAY = 24 * 60 * 60 * 1000;
const STOPPED = -1;
const LOGIN_MS = 31 * DAY;             // ログインの期限。答えがこれより先を言っても、ここまで
const GRACE_MS = 7 * DAY;              // ログインが切れてから、入り直すまで待つ間
const ASK_MS = DAY;                    // 答えをもらってから、次に聞くまで
const AGAIN_MS = 60 * 60 * 1000;       // 聞けなかった時に、次に聞くまで

/** ログインの期限（秒）→ その猶予の終わり（ミリ秒） */
const graceEnd = (exp, now) => (exp * 1000 > now ? Math.min(exp * 1000, now + LOGIN_MS) : now) + GRACE_MS;
/** 中継の答え → 新しい hcUntil。hc の無い答え（前の中継）では null（替えない） */
function untilOf(me, now) {
  if (typeof me.hc !== 'boolean') return null;
  if (!me.hc) return STOPPED;
  return graceEnd(me.exp, now);
}
const isOpen = (until, now) => until > now && until <= now + LOGIN_MS + GRACE_MS;

/**
 * get・set は設定の hcUntil（set は書けたか）。login() は今のログインを見分ける文字（無ければ ''）、ask() は中継の答え。
 * changed は、使えるか・止められているかが変わった時だけ呼ぶ。rider（heard・clear）は、同じ答えに相乗りするもの（「聞くこと」の項目。src/asks.js）
 */
function makeHcGate({ get, set, login, ask, changed, rider = null, now = Date.now }) {
  let owed = null;                     // 設定に書けていない値。読めなかった設定が読み直されて、メモリの値が前に戻っても、これを書く
  let next = 0;
  let asking = false;
  const stopped = () => get() === STOPPED;
  const open = () => isOpen(get(), now());
  function put(v) {
    if (v === null || (v === get() && owed === null)) return;
    const before = `${open()}${stopped()}`;
    owed = set(v) ? null : v;
    if (`${open()}${stopped()}` !== before) changed();
  }
  /** ログインした・見回りで聞けた */
  function heard(me) { next = now() + ASK_MS; put(untilOf(me, now())); if (rider) rider.heard(me); }
  /** ログアウトした・中継が断ったメール。中継が止めている間は、止めたまま（0 にすると、待っている判定が動き出す） */
  const clear = () => { if ((owed === null ? get() : owed) !== STOPPED) put(0); if (rider) rider.clear(); };
  /** 起動の後と、60 秒ごとに呼ぶ。1 日に1回だけ聞く。待つ間にログインが替わったら、答えを捨てる */
  async function tick() {
    if (owed !== null) put(owed);
    const sent = login();
    if (!sent || asking || (now() < next && next <= now() + ASK_MS)) return;
    asking = true;
    next = now() + AGAIN_MS;
    try {
      const me = await ask();
      if (login() !== sent) { next = 0; return; }
      if (me.ok) heard(me); else if (me.code === 'denied') clear();
    } finally { asking = false; }
  }
  return { open, stopped, heard, clear, tick };
}

module.exports = { makeHcGate, untilOf, graceEnd, isOpen, STOPPED, DAY };
