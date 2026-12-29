/*
 * desk.js — ハラスメントチェックの画面の裏側（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 9〜12）
 *
 * 画面に出す字と、画面から頼まれる事（オン・オフ、一覧、再生、消す、もう一度調べる）と、Windows の知らせの決まりを持つ。
 *  - 種類は「かもしれません」と言う。認定・点数・名指しの言い方をしない。候補が無い時も「無かった」と言わない。
 *  - Windows の知らせには、機能の名前も件数も書かない。録音中は出さない（画面の共有で見えるため）。
 *  - ここの失敗は { ok: false, error } で返し、投げない。Electron は読み込まない（使う物はもらう）。
 */
'use strict';

const { WINDOW_MS, JUDGE_AIS } = require('./policy');
const { windowsOf } = require('./window');
const { makeHcCarry } = require('./carry');

const DAY = 24 * 60 * 60 * 1000;
const REVIEW_MS = 90 * DAY;            // 見直しを勧める古さと、次に勧めるまでの間
const BIG = 2 * 1024 ** 3;             // 使っている容量がこれを超えたら、画面で知らせる
const PLAY_MS = 2 * WINDOW_MS;         // 1回に渡す長さ
const HEAVY_MS = 20 * 60 * 1000;       // これより短い会議は、候補 1 つで半分を超えるので「多く残っています」と言わない

const KINDS = Object.freeze({
  P1: '体への攻撃や、その脅しかもしれません',
  P2: '人格を傷つける言い方かもしれません',
  P3: '仲間から外す言い方かもしれません',
  P4: '無理な仕事の求め方かもしれません',
  P5: '仕事を与えない、または軽く扱う言い方かもしれません',
  P6: '私的なことへの立ち入りかもしれません',
  S1: '性的な言動かもしれません',
  C1: '客や取引先からの、行き過ぎた言動かもしれません',
});
const LEFT = {
  local: '途中でオフラインモードにしたので、調べていません',
  ai: '調べられる AI を選んでいなかったので、調べていません',
  off: '機能をオフにしたので、調べていません',
  stopped: 'いまは止めているので、調べていません',
  purged: '議事録が無くなったので、調べていません',
  'no-text': '文字になった所が無いので、調べられませんでした',
};
const KEY_LOST = '残した音声の鍵を開けません。PC を替えたか、Windows を入れ直した時に起きます。';
const NO_CRYPT = 'この PC では音声を暗号にできないので、使えません。';
const AI_OTHER = '要約の AI に Claude を選んでいる会議だけを調べます。今のままでは調べられず、会議の音声は、手で残した所だけになります。';
const STOPPED = 'この機能は、いま止めています。';
const NOTICE = '確かめていない項目があります。';
const NOTICE_BIG = '残している音声が増えています。';
const NOTICE_OLD = '見直していない古い項目があります。';

const no = (error, o) => ({ ok: false, error, ...o });
const fin = Number.isFinite;
const minutes = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000));
  return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 時間${m % 60 ? ` ${m % 60} 分` : ''}`;
};

function makeHcDesk({ store, flow, uke, used, now = Date.now, allowed, stopped, isOn, saveOn, ai, checkClaude, recording, titleOf, notify, changed, askSave, askOpen, fs }) {
  const carry = makeHcCarry({ store, flow, uke, now, recording, titleOf, kindOf: (code) => KINDS[code] || '', askSave, askOpen, fs, changed });
  let turn = 0;                        // オン・オフの頼みの番号。後から来た方を守る
  let last = '[]';                     // 前の見回りの後の結果の形。変わった時だけ画面へ合図する
  let due = false;                     // 出していない知らせがある（録音中に来た・まだ見回りの途中）

  // 受け取り証を持つ人には、止めた後もログアウトの間も出す（届いたファイルを開けるように）
  const show = () => allowed() || (used() && flow.results().length > 0) || uke.has();
  /** 画面が開いた時に聞く。使っていない人の PC では、置き場の有無を見るだけ */
  function status() {
    const pages = used() ? [...new Set(flow.results().map((r) => r.pageId).filter(Boolean))] : [];
    const fits = JUDGE_AIS.includes(ai());
    return { show: show(), allowed: allowed(), on: isOn(), full: allowed() && isOn() && fits, aiNote: allowed() && !fits ? AI_OTHER : '', pages };
  }

  // ---- オン・オフ
  /** オンにする（注意事項の［OK］を押した時だけ）・オフにする → { ok, warn } か { ok: false, error, newKey } */
  async function setOn(v) {
    turn += 1;
    const mine = turn;
    if (v !== true) return saveOn(false) ? { ok: true, warn: '' } : no('設定を保存できませんでした。もう一度押してください。');
    if (!allowed()) return no(stopped() ? STOPPED : 'いまは使えません。ログインしてから、もう一度押してください。');
    const key = await store.ready();
    if (mine !== turn) return no('');                         // 鍵を待つ間に、オフにした
    if (!key.ok) {
      if (key.code === 'unavailable') saveOn(false);          // この PC では使えない
      return no(key.code === 'unavailable' ? NO_CRYPT : KEY_LOST, { newKey: key.code !== 'unavailable' });
    }
    if (!saveOn(true)) return no('設定を保存できませんでした。もう一度押してください。');
    if (!JUDGE_AIS.includes(ai())) return { ok: true, warn: AI_OTHER };
    const bad = await checkClaude();
    return { ok: true, warn: bad ? `${bad}このままでは調べられず、会議の録音が丸ごと残り続けます。` : '' };
  }
  /** ［新しく始める］。新しい鍵を足す。古い音声は消さない */
  async function newKey() {
    const r = await store.newKey();
    return r.ok ? { ok: true } : no(r.code === 'unavailable' ? NO_CRYPT : '鍵を作れませんでした。もう一度押してください。');
  }

  // ---- 一覧
  const leftOf = (r) => {
    if (!r.audio) return '音声は残っていません';
    if (r.shrunk) return '残した所の音声だけがあります';
    return `${r.why === 'local' ? 'それまでの録音' : '録音'}は残っています（${minutes(r.endMs)}）`;
  };
  function lineOf(r) {
    const n = r.marks.length;
    if (r.state === 'locked' && r.why === 'missing') return '開けません。読み込みが途中で止まったのなら、同じファイルをもう一度読み込んでください';
    if (r.state === 'locked') return '開けません。この PC の鍵では開けない録音です';
    if (r.state === 'wait') return r.asked ? '調べています。つながらない時は、後でもう一度頼みます' : 'まだ調べていません。会議の後に調べます';
    if (r.state === 'unread') return `${LEFT[r.why] || '調べられませんでした'}。${leftOf(r)}`;
    if (!r.judge) return `手で残した所だけを残しています（${n} か所）`;
    if (!n && r.emptied) return '挙がった所は、すべて消しました';
    const found = r.marks.filter((m) => m.by === 'ai').length;
    const kept = n > found ? `手で残した所 ${n - found} か所` : '';
    if (!found) return `見つけられませんでした。無かったという意味ではありません${kept && `。${kept}`}`;
    return `気になる所 ${found} か所${kept && `・${kept}`}${r.marks.some((m) => !m.seen) ? '・まだ見ていません' : ''}`;
  }
  function notesOf(r) {
    const kept = windowsOf(r.marks, r.endMs).reduce((sum, w) => sum + w.to - w.from, 0);
    return [
      r.state === 'done' && r.partial && '調べられなかった所があります。',
      r.more && '多く見つかりました。残りは出していません。',
      r.lost && '音声を残せなかった所があります。',
      r.state === 'done' && r.endMs >= HEAVY_MS && kept > r.endMs / 2 && '多く残っています。要らない所を選んで消せます。',
    ].filter(Boolean);
  }
  const markOf = (m) => {
    const line = m.lines.find((l) => l.atMs === m.atMs) || m.lines.find((l) => l.segId && l.segId === m.segId);
    return { id: m.id, atMs: m.atMs, by: m.by, kind: m.by === 'ai' ? KINDS[m.code] || '' : '', src: line ? line.src || '' : '', seen: m.seen, audio: m.audio, held: m.held, lines: m.lines };
  };
  async function rowOf(r) {
    const title = r.pageId ? await titleOf(r.pageId) : '';
    return {
      id: r.id, pageId: r.pageId, title: title || '（題名の分からない議事録）', startedAt: r.startedAt, endMs: r.endMs, state: r.state, line: lineOf(r), notes: notesOf(r),
      unseen: r.marks.some((m) => !m.seen), canRetry: r.canRetry, rest: r.rest && r.state !== 'wait', holds: r.holds, marks: r.marks.map(markOf),
    };
  }
  const oldest = (rows) => rows.map((r) => r.startedAt).filter((t) => t > 0).reduce((a, b) => Math.min(a, b), Infinity);
  const old = (rows, last) => now() - oldest(rows) >= REVIEW_MS && !(now() - (last || 0) < REVIEW_MS);
  /** 設定の画面の全部 */
  async function list() {
    const base = { ...status(), cards: uke.cards('desk'), moveCards: uke.cards('move'), spots: 0, meetings: 0, oldest: 0, bytes: 0, big: false, review: false, rows: [] };
    if (!used()) return base;
    const all = flow.results();
    const bytes = store.usage() || 0;
    const first = oldest(all);
    return {
      ...base, spots: all.reduce((n, r) => n + r.marks.length, 0), meetings: all.length, oldest: fin(first) ? first : 0, bytes, big: bytes > BIG,
      review: old(all, store.readState().reviewedAt), rows: await Promise.all(all.map(rowOf)),
    };
  }

  // ---- 聞く
  /** 会議の時計で from から to まで（10 分まで）を1本の WAV で返す */
  async function play(o) {
    const { id, from, to } = o || {};
    if (recording()) return no('録音中は再生できません。再生した音が、いまの会議に入るためです。');
    const clip = fin(from) && fin(to) ? flow.clip(id, from, Math.min(to, from + PLAY_MS)) : null;
    if (!clip) return no('この録音は再生できません。');
    const { wav, bad } = await carry.soundOf(id, clip.from, clip.to);
    if (!wav) return no(bad ? '音声を開けませんでした。' : 'ここの音声は残っていません。');
    return { ok: true, from: clip.from, to: clip.to, bad, wav };
  }
  /** ［ここを残す］ */
  async function markAt(o) {
    const r = await flow.mark(o && o.id, o && o.atMs);
    return r.ok ? { ok: true } : no('ここは残せませんでした。');
  }

  // ---- 調べ直す・消す
  /** ［もう一度調べる］。長くかかるので、始めたらすぐ返す。終わったら画面へ合図する */
  async function retry(id) {
    const r = flow.results().find((x) => x.id === id);
    if (!r || !r.canRetry) return no('この会議は調べ直せません。');
    if (!allowed()) return no(stopped() ? STOPPED : 'いまは使えません。ログインしてから、もう一度押してください。');
    if (!isOn()) return no('ハラスメントチェックをオンにしてから、もう一度押してください。');
    if (!JUDGE_AIS.includes(ai())) return no(AI_OTHER);
    flow.retry(id).then(changed, changed);
    return { ok: true };
  }
  const gone = (ok) => (ok ? { ok: true } : no('消せませんでした。録音が終わってから、もう一度押してください。'));
  const dropMark = async (o) => gone(await flow.drop(o && o.id, o && o.markId));
  const shrink = async (id) => gone(await flow.shrink(id));
  const drop = async (id) => gone(await flow.remove(id));
  async function dropAll() {
    let ok = true;
    for (const r of flow.results()) ok = (await flow.remove(r.id)) && ok;
    return gone(ok);
  }
  const seen = (id) => { flow.seen(id); return { ok: true }; };

  // ---- 知らせ
  /** 流れからの合図。候補が出た・読めなかった */
  function tell(kind) { if (kind === 'found' || kind === 'unread') due = true; }
  /** 見回りの後に呼ぶ。録音中は出さず、終わってから出す */
  async function afterSweep() {
    if (!used()) return;
    const shape = JSON.stringify(flow.results().map((r) => [r.id, r.state, r.marks.length, r.rest]));
    if (shape !== last) { last = shape; changed(); }
    if (recording()) return;
    if (due) { due = false; notify(NOTICE); }
    const size = store.usage();                               // null は、今は読めない
    const big = size > BIG;
    if (size !== null && big !== (store.readState().big === true) && store.writeState({ ...store.readState(), big }).ok && big) notify(NOTICE_BIG);
    const st = store.readState();
    if (!old(flow.results(), Math.max(st.reviewedAt || 0, st.toldAt || 0))) return;
    if (store.writeState({ ...st, toldAt: now() }).ok) notify(NOTICE_OLD);
  }
  /** 画面で［このまま残す］を押した */
  const reviewed = () => ({ ok: store.writeState({ ...store.readState(), reviewedAt: now() }).ok });

  return { status, setOn, newKey, list, play, markAt, retry, dropMark, shrink, drop, dropAll, seen, tell, afterSweep, reviewed, carrying: carry.busy,
    pack: carry.pack, pickCard: carry.pickCard, makeCard: carry.makeCard, saveCard: carry.saveCard, dropCard: carry.dropCard,
    caseOpen: carry.caseOpen, casePlay: carry.casePlay, caseClose: carry.caseClose, moveOut: carry.moveOut, moveIn: carry.moveIn };
}

module.exports = { makeHcDesk, KINDS, DAY };
