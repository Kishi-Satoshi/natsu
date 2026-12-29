/*
 * policy.js — ハラスメントチェックの決まり（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 1）
 *
 * 時間・空き・残し方・失敗の扱いを、ここの1か所に置く。純粋な計算だけで、Electron もファイルも触らない。
 * 前半（タスク 1〜4）の間は、アプリのどこからも呼ばない。
 *
 *  - JUDGE_AIS は、両社の答えが来るまでの仮の値。替えるのは持ち主に問うてから（計画「答え待ちの切り替え口」）。
 *    使えない AI を選んでいる人の会議を、勝手に Claude へ回さない（rolling になるだけ）。
 */
'use strict';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const JUDGE_AIS = Object.freeze(['claude']);
const WINDOW_MS = 5 * MIN;          // 候補の前と後に残す長さ。直近だけの会議で持ち回る長さも同じ
const RETRY_MS = 15 * MIN;          // 頼み直すまでの間
const PARTIAL_MS = 20 * HOUR;       // 文字にならない区間を待つのはここまで。後は、ある文字だけで判定する
const STOP_MS = 24 * HOUR;          // 自動で頼み直すのはここまで。音声は消さない（決めたこと 13）
const BAD_TRIES = 3;                // 答えの形が違う・分からない誤りは、この回数でやめる
const LOW_SPACE = 2 * 1024 ** 3;    // 空きがこれを切ったら、全部を残すのをやめる
const MIN_SPACE = 500 * 1024 ** 2;  // これを切ったら、何も書き足さない

// 待てば（または本人が直せば）読める物
const WAIT = Object.freeze(['offline', 'overloaded', 'limit', 'timeout', 'failed',
  'not-logged-in', 'auth-expired', 'not-found', 'cmd-only', 'old-version', 'api-billing', 'account']);
const SPLIT = Object.freeze(['too-large', 'too-long']);
const FEW = Object.freeze(['bad-reply', 'unknown']);
const KNOWN_CODES = Object.freeze([...WAIT, ...SPLIT, ...FEW]);

/** 残し方。'off' 何も残さない・'rolling' 直近と手で残した所だけ（AI に送らない）・'full' 判定が済むまで全部 */
function modeOf({ on, allowed, localOnly, ai, lowSpace, optOut } = {}) {
  if (on !== true || allowed !== true || optOut) return 'off';
  if (localOnly || lowSpace || !JUDGE_AIS.includes(ai)) return 'rolling';
  return 'full';
}

/** 判定の失敗の後にすること。tries は、この失敗を入れた、同じ頼みの失敗の数 */
function afterFail(code, tries) {
  if (WAIT.includes(code)) return 'wait';
  if (SPLIT.includes(code)) return 'split';
  return tries < BAD_TRIES ? 'wait' : 'stop';
}

module.exports = { JUDGE_AIS, WINDOW_MS, RETRY_MS, PARTIAL_MS, STOP_MS, BAD_TRIES, LOW_SPACE, MIN_SPACE, KNOWN_CODES, modeOf, afterFail };
