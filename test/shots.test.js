/*
 * shots.test.js — 画面を撮って比べる道具（第1a回 G2・PERF）の決め方
 * 本物の Electron で撮るのは Windows の CI（electron-smoke）だけ。ここでは画面の並び・偽の橋の名前・比べ方・揺れ・CSP・速さ・CI の段を見る。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SH = require('../tools/shots/screens');
const P = require('../tools/png');
const { preloadApis } = require('./helpers/simrun');
const { jobsOf, stepsOf } = require('./helpers/yml');
const PS = require('../tools/shots/pill-states');
const lib = require('../src/mainlib');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// 0.9.1（計画 docs/plans/2026-10-21-091.md の「取り直す画面」）で意図して変えた: 取り直し待ちは計画の表の画面だけ（RETAKE_091）。Q-3 で設定の項目「録音」に
// カード「話し声が無いとき」を足したので settings-record-light、Q-5 で「会議は終わりましたか？」の帯の画面（明るい・暗い）・設定の検索「自動で止める」・
// 録音バーの短い文（状態 quiet の 8 枚）を足した。足した画面（NEW_091）は、取り直し待ちの間は基準が無くてよい。
// 利用者がまとめて OK と言ったら、版を上げる commit で基準にして空に戻す（空になるまで版を上げられない: 下の F14）
// 0.9.1 で意図して変えた（版を 0.9.1 に上げる commit）: 利用者が 2026-10-21 に CI の取り直しの画像（run 39539780418（a83d61d）・artifact 12319056756 の
// .after.png。計画の「取り直す画面」の全部の 12 枚）を見て OK と言ったので、その画像をバイトのまま基準にして取り直し待ちを空に戻した（0.9.0 G-3 と同じ手順）。
// 計画の表の画面（前の RETAKE_091）と、足した画面の「取り直し待ちの間は基準が無くてよい」の例外（前の NEW_091）は外した
const QUIET_OVERLAY = PS.FORMS.flatMap((f) => Object.keys(PS.DESKS).flatMap((d) => PS.SCALES.map((k) => `overlay-${f}-${d}-quiet-${Math.round(k * 100)}`)));
const ADDED_091 = ['settings-record-light', 'live-quiet-light', 'live-quiet-dark', 'settings-quiet-search-light', ...QUIET_OVERLAY];
// 0.9.2（計画 docs/plans/2026-10-21-092.md の「取り直す画面」）で意図して変えた: 取り直し待ちは計画の表の画面だけ（RETAKE_092）。I-1 で設定の左の列の下に
// ［ヘルプ］を出したので、設定の 7 枚を入れた（I-2・I-3 で説明も変わる）。I-4 で足す画面（NEW_092）は、取り直し待ちの間は基準が無くてよい。
// 利用者がまとめて OK と言ったら、版を上げる commit で基準にして空に戻す（空になるまで版を上げられない: 下の F14）
// 0.9.2 で意図して変えた（版を 0.9.2 に上げる commit）: 利用者が 2026-10-21 に CI の取り直しの画像（run 39560229700（2649858）・artifact 12327173484 の
// .after.png。計画の「取り直す画面」の全部の 16 枚）を見て OK と言ったので、その画像をバイトのまま基準にして取り直し待ちを空に戻した（0.9.1 と同じ手順）。
// 計画の表の画面（前の RETAKE_092）と、足した画面の「取り直し待ちの間は基準が無くてよい」の例外（前の NEW_092）は外した
// I-4 で足した画面（計画の「取り直す画面」の表の（新）。撮る並びの順）
const I4_SCREENS_092 = ['settings-record-dark', 'settings-record-zoom200-light', 'settings-summary-light', 'settings-account-light', 'settings-info-loop-light',
  'settings-info-stt-dark', 'settings-info-claude-light', 'settings-info-zoom200-light', 'settings-info-search-light'];
// 0.9.2 で基準にした画面（計画の「取り直す画面」の表の全部: 設定の 7 枚と I-4 で足した 9 枚）
const ADDED_092 = ['settings-light', 'settings-dark', 'settings-zoom200-dark', 'settings-record-light', 'settings-search-light', 'settings-offline-light',
  'settings-quiet-search-light', ...I4_SCREENS_092];
// 0.9.3（計画 docs/plans/2026-10-22-093.md の「取り直す画面」）で意図して変えた: 取り直し待ちは計画の表の画面だけ（RETAKE_093）。M-0（持ち主の答え D54）で
// 設定の左の列の名前を「ローカル AI」にして列を 196px に広げたので設定の 16 枚、録音中のページのボタンを［オフラインモード］にしたので録音中のページの
// 7 枚を入れた。M-4・M-6・M-7 で足す画面（NEW_093）は、取り直し待ちの間は基準が無くてよい。利用者がまとめて OK と言ったら、版を上げる commit で基準にして空に戻す
const SETTINGS_093 = ['settings-light', 'settings-dark', 'settings-zoom200-dark', 'settings-record-light', 'settings-search-light', 'settings-offline-light',
  'settings-quiet-search-light', ...I4_SCREENS_092];
const LIVE_093 = ['live-light', 'live-dark', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark'];
// M-7 で足した画面（計画の「取り直す画面」の表の（新）。撮る並びの順。本体の画面のあとに録音バー、そのあとにパネル）
const M7_APP_093 = ['live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'settings-detect-light', 'settings-detect-dark'];
const M7_NUDGE_093 = ['nudge-light-100', 'nudge-dark-100', 'nudge-light-150', 'nudge-menu-light-100', 'nudge-menu-dark-100'];
// 持ち主の答え D55（オフラインモードの札と記録の行の「オフライン」）で足した画面（計画の「取り直す画面」の表の（新）。本体の画面の最後）
const D55_APP_093 = ['live-offline-light', 'live-offline-dark'];
// 0.9.3 で意図して変えた（版を 0.9.3 に上げる commit）: 持ち主が 2026-10-22 に「CI の画像を基準にして 0.9.3 の版を上げてよい」と言ったので、CI の取り直しの画像
// （run 39769254304（a6b8271）の .after.png。計画の「取り直す画面」の全部の 36 枚）をバイトのまま基準にして取り直し待ちを空に戻した（0.9.2 と同じ手順）。
// 計画の表の画面（前の RETAKE_093）と、足した画面の「取り直し待ちの間は基準が無くてよい」の例外（前の NEW_093）は外した
// 0.9.3 で基準にした画面（計画の「取り直す画面」の表の全部: 設定の 16 枚・録音中のページの 7 枚・M-7 で足した 11 枚・D55 で足した 2 枚）
const ADDED_093 = [...SETTINGS_093, ...LIVE_093, ...M7_APP_093, ...M7_NUDGE_093, ...D55_APP_093];
// 0.9.4（計画 docs/plans/2026-10-22-094.md の「取り直す画面（決めた形）」）で意図して変えた: 取り直し待ちは 0.9.4 の表の画面だけ（RETAKE_094）。
// 最後に1回まとめて持ち主に見てもらい（Q33）、版を上げる commit で基準にして空に戻す。タスクごとに足す
const OVL_094 = (states) => PS.FORMS.flatMap((form) => Object.keys(PS.DESKS).flatMap((desk) => PS.SCALES.flatMap((sc) => states.map((st) => `overlay-${form}-${desk}-${st}-${Math.round(sc * 100)}`))));
// W-1: 録音中のページの波（5つの灰色の点。録音中のページの画面はどれも波の箱を出す）と、録音バーの声のある状態の点（5本がそれぞれ揺れる）と縦の ×
const W1_094 = ['live-light', 'live-dark', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark',
  'live-offline-light', 'live-offline-dark', 'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark',
  ...OVL_094(['rec', 'dict', 'fallback', 'spk-ng']), 'overlay-vertical-dark-hover-150'];
// P-1: 録音バーのスピーカーの印を外した（印のあった無音・一時停止。声の rec・spk-ng は W-1 で入れた）
// P-1 の CI の直し（CI run 39821563457）: 縦の形の quiet は見た目を変えていないが、同じ窓で直前に撮る spk-ng（P-1 でロゴの角の黄色い点が出る）の後に
// ロゴの縁の数画素（3〜8 画素）が基準と違って撮れる（窓の描き直しが前の状態に左右される）。持ち主の最後のまとめての確かめで一緒に見て基準にする
const P1_094 = [...OVL_094(['silent', 'paused']), 'overlay-v-light-quiet-100', 'overlay-v-light-quiet-150', 'overlay-v-dark-quiet-100', 'overlay-v-dark-quiet-150'];
// R-1: 設定の左の列の名前を「ローカル AI」に（設定の画面はどれも左の列を写す）
const R1_094 = ['settings-light', 'settings-dark', 'settings-zoom200-dark', 'settings-record-light', 'settings-search-light', 'settings-offline-light',
  'settings-quiet-search-light', 'settings-record-dark', 'settings-record-zoom200-light', 'settings-summary-light', 'settings-account-light',
  'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-claude-light', 'settings-info-zoom200-light', 'settings-info-search-light',
  'settings-detect-light', 'settings-detect-dark'];
// S-8: 遅い会議の帯と区間（足した画面。まだ基準が無い: NEW_094）
const S8_APP_094 = ['live-late-light', 'live-late-dark', 'live-late-zoom200-light'];
// 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 持ち主が 2026-10-22 に CI の取り直しの画像（run 39831111027（bd2320d）・artifact 12448422820 の
// .after.png）を見て「OK」と言ったので、その画像をバイトのまま基準にして取り直し待ちを空に戻した（0.9.3 と同じ手順）。表の画面（前の RETAKE_094）と、
// 足した画面の「取り直し待ちの間は基準が無くてよい」の例外（前の NEW_094）は外した
const ADDED_094 = [...W1_094, ...P1_094, ...R1_094, ...S8_APP_094];
// 0.10.0（計画 docs/plans/2026-10-20-100.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.10.0 の表の画面だけ（RETAKE_100）。タスクごとに足し、
// 最後に1回まとめて持ち主に見てもらい、版を上げる commit（G-2）で基準にして空に戻す
// SH-1（D71）: 見本の議事録の題名を日付の形にしたので、左の一覧・タブ・道しるべ・大きな題名・検索の窓の結果が写る本体の画面（CI run 39895432371 で撮って基準と違った画面だけ: notes-empty-light も左の一覧に見本が出る。拡大の設定の3枚は基準と同じ）
const SH1_100 = ['notes-empty-light', 'notes-page-light', 'notes-page-dark', 'dictation-light', 'settings-light', 'settings-dark', 'notes-tabs-light', 'notes-collapsed-light',
  'live-light', 'live-dark', 'notes-page-zoom200-light', 'search-palette-light', 'live-banner-light', 'live-banner-dark',
  'live-banner-zoom200-dark', 'settings-record-light', 'settings-search-light', 'settings-offline-light', 'live-quiet-light', 'live-quiet-dark',
  'settings-quiet-search-light', 'settings-record-dark', 'settings-summary-light', 'settings-account-light',
  'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-claude-light', 'settings-info-search-light',
  'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'settings-detect-light', 'settings-detect-dark', 'live-offline-light',
  'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light'];
// C-3（MR8）: 項目「要約」にカード「Claude との連携（MCP）」を足し、要約（Claude Code）の吹き出しに Sonnet の1行（D34）。変わる2枚（SH-1 の表にもある）と足した2枚
const C3_100 = ['settings-summary-light', 'settings-info-claude-light', 'settings-mcp-light', 'settings-info-mcp-light'];
// 0.10.0 で足した画面（取り直し待ちの間は基準が無くてよい。版を上げる commit で基準にして空に戻す）
// L-1（D58）: ページの「···」のメニューを開いた形（［リンクを写す］）
const L1_100 = ['page-menu-link-light', 'page-menu-link-dark'];
// L-2（D58・D70）: 左の一覧の［選ぶ］で2件を選んだ形（ほかの本体の画面に出る見出しの行の［選ぶ］は、SH-1 の表の画面に入っている）
const L2_100 = ['list-select-light', 'list-select-dark'];
// LS-2（D63・D69・決めたこと 111 の 7）: まだ要約を作っていない会議のページ（要約の欄の鍵の一言）。足した画面
const LS2_100 = ['page-summary-lock-light'];
// 撮る画面の並びの確かめ（下）は、0.10.0 で足した画面の名前として NEW_100 を使う
const NEW_100 = ['settings-mcp-light', 'settings-info-mcp-light', ...L1_100, ...L2_100, ...LS2_100];
// 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 持ち主が 2026-10-23 に取り直しの見比べ（CI run 39931820118（7feee33）の 46 枚）を見て「OK」と言った。
// 持ち主の答えで MCP のカードの頭の1行だけを直した後の CI run 39934849171（03d209d）・artifact 12493472101 の画像をバイトのまま基準にし、取り直し待ちを空に戻した（0.9.4 と同じ手順）。
// 表の画面（前の RETAKE_100）と、足した画面の「取り直し待ちの間は基準が無くてよい」の例外（NEW_100 の使い道）は外した
const ADDED_100 = [...SH1_100, ...C3_100, ...L1_100, ...L2_100, ...LS2_100];
// 0.10.1（計画 docs/plans/2026-10-23-101.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.10.1 の表の画面だけ（RETAKE_101）。
// CD-3（D84）: Claude デスクトップが動いていたので断った文（RN1）の画面を足した（まだ基準が無い。持ち主が OK と言ったら CD-7 で基準にして空に戻す）
const NEW_101 = ['settings-mcp-running-light'];
// 0.11.0 V-1: 会議の種類のプルダウンを開いた明暗・前の版の一般・その他のページ・録音中に種類を選んだ形（取り直し待ち・まだ基準が無い）
// V-2: 打ち合わせの質のカードの明暗
// V-3: 設定のカード「打ち合わせの質」
const NEW_110 = ['page-type-light', 'page-type-dark', 'page-type-undecided-light', 'live-type-light', 'page-quality-light', 'page-quality-dark', 'settings-quality-light'];
// 0.10.1 で意図して変えた（版を 0.10.1 に上げる commit）: 持ち主が 2026-10-24 に settings-mcp-running-light（断った文 RN1）の画像を見て「OK」と言った。
// CI run 40071461858（1dff338）の2回目・artifact 12552271208 の .after.png をバイトのまま基準にし（持ち主が見た画像とバイトで同じ）、取り直し待ちを空に戻した。
// 撮る画面の並びの確かめ（下）は、0.10.1 で足した画面の名前として NEW_101 を使う
const ADDED_101 = [...NEW_101];
// 0.11.0（計画 docs/plans/2026-10-22-110.md の「取り直す画面（RETAKE）」）: 0.11.0 で取り直した画面（ADDED_110）。版を 0.11.0 に上げる commit で、持ち主が 2026-10-24 に
// 見比べを「OK（版を 0.11.0 に上げてよい）」と言ったので、CI run 40142063730（1a46130）・artifact 12578889430 の .after.png（37 枚）をバイトのまま基準にし、取り直し待ちを空に戻した。
// M-1（R7）: 会議の種類の名前と説明の付け直しで、種類の行を写すページの画面（CI run 40079245997 で違いが出た 8 枚。検索の窓の後ろのページも）
const ADDED_110 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light',
  'page-menu-link-light', 'page-menu-link-dark', 'page-summary-lock-light', 'search-palette-light',
  // P-12（R7・R15）: 種類の欄の「自動」と灰色の文で、種類の行を写す残りの画面も
  'notes-page-zoom200-light',
  // V-1: 行の名前「会議の種類」と「メモの型」。足した画面と、録音中のページを写す画面（種類の行と一言: P10 (a)）
  'page-type-light', 'page-type-dark', 'page-type-undecided-light', 'live-type-light',
  'live-light', 'live-dark', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark',
  'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark',
  'live-late-light', 'live-late-dark', 'live-late-zoom200-light',
  // V-2: 新しい形の要約の並びと打ち合わせの質のカード（足した画面）
  'page-quality-light', 'page-quality-dark',
  // V-3: 設定のカード「打ち合わせの質」（足した画面）と、項目「要約」を写す設定の画面（カードが1枚増える）
  'settings-quality-light', 'settings-summary-light', 'settings-info-claude-light', 'settings-mcp-light', 'settings-info-mcp-light', 'settings-mcp-running-light'];
// 0.11.1（計画 docs/plans/2026-10-24-logo.md の「取り直す画面（RETAKE）」）: 0.11.1 で取り直した画面（ADDED_LOGO）。版を 0.11.1 に上げる commit（LG-8）で、持ち主が
// 2026-10-25 にロゴの見比べを「OK（版を 0.11.1 に上げてよい）」と言ったので、CI run 40158349532（1c87b3c）・artifact 12585288773 の .after.png（139 枚）を
// バイトのまま基準にし、取り直し待ちを空に戻した
// LG-2（Ruling R8・R14）: 録音バーのロゴの path（録音バーの画面はどれもロゴを写す。RP9 のテストが 81 枚を見る）
const LG2_LOGO = SH.SCREENS.filter((s) => s.page === 'overlay').map((s) => s.name);
// LG-4（LG2・LG3）: サイドバーの頭のロゴを写す本体の窓の画面（サイドバーを畳んだ notes-collapsed-light と、200% で設定のポップアップがサイドバーを覆う
// settings-zoom200-dark・settings-record-zoom200-light・settings-info-zoom200-light のほかの 53 枚）と、会議の知らせのパネルの 5 枚
const LG4_LOGO = [
  'notes-empty-light', 'notes-page-light', 'notes-page-dark', 'dictation-light', 'settings-light', 'settings-dark', 'notes-tabs-light', 'live-light', 'live-dark',
  'notes-page-zoom200-light', 'search-palette-light', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'settings-record-light',
  'settings-search-light', 'settings-offline-light', 'live-quiet-light', 'live-quiet-dark', 'settings-quiet-search-light', 'settings-record-dark',
  'settings-summary-light', 'settings-account-light', 'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-claude-light', 'settings-info-search-light',
  'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'settings-detect-light', 'settings-detect-dark', 'live-offline-light',
  'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light', 'settings-mcp-light', 'settings-info-mcp-light', 'page-menu-link-light',
  'page-menu-link-dark', 'list-select-light', 'list-select-dark', 'page-summary-lock-light', 'settings-mcp-running-light', 'page-type-light', 'page-type-dark',
  'page-type-undecided-light', 'live-type-light', 'page-quality-light', 'page-quality-dark', 'settings-quality-light', 'nudge-light-100', 'nudge-dark-100',
  'nudge-light-150', 'nudge-menu-light-100', 'nudge-menu-dark-100',
];
const ADDED_LOGO = [...LG2_LOGO, ...LG4_LOGO];
// 0.12.0（計画 docs/plans/2026-10-22-120.md の「取り直す画面（RETAKE）」）: 0.12.0 で取り直した画面（ADDED_120）。版を 0.12.0 に上げる commit（Task G）で、持ち主が
// 2026-10-25 に見比べを「OK（版を 0.12.0 に上げてよい）」と言ったので、CI run 40187063736（e580fca）・artifact 12596530760 の .after.png（14 枚）をバイトのまま基準にし、
// 取り直し待ちを空に戻した。SP-4（D53・D66）: 録音中のページの文字起こしの行の「自分」「相手」の札（13 枚）と、足した文字起こしのタブの画面（NEW_120）
const NEW_120 = ['notes-script-spk-light'];
const ADDED_120 = ['live-light', 'live-dark', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark',
  'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark', ...NEW_120];
// 0.12.1（計画 docs/plans/2026-10-24-121.md の「取り直す画面（RETAKE）」）: 0.12.1 で取り直した画面（ADDED_121）。版を 0.12.1 に上げる commit（LV-7）で、持ち主が
// 2026-10-25 に見比べを「OK（版を 0.12.1 に上げてよい）」と言ったので、CI run 40207175980（ba3387f）・artifact 12604106323 の .after.png（10 枚）をバイトのまま基準にし、
// 取り直し待ちを空に戻した。LV-4: ［設定］→［録音］のカード「会議の検出」に行「会議を出たら自動で止める」を足して変わった、そのカードと［録音］の下を写す画面と検索の画面
const ADDED_121 = ['settings-record-light', 'settings-record-dark', 'settings-record-zoom200-light', 'settings-detect-light', 'settings-detect-dark',
  'settings-search-light', 'settings-quiet-search-light', 'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-zoom200-light'];
// 0.13.0（計画 docs/plans/2026-10-24-130.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.13.0 の表の画面だけ（RETAKE_130）。RDY-3 で
// 録音の前のページの3枚（NEW_130。足した画面で、まだ基準が無い）を足した。ED-5 で / メニューの3枚を、ED-6 で ⠿ のメニューの1枚を、ED-7 で新しい型の3枚を足した
const NEW_130 = ['live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'edit-slash-light', 'edit-slash-dark', 'edit-slash-recent-light', 'edit-block-menu-light',
  'edit-types-light', 'edit-types-dark', 'edit-types-zoom150-light'];
// 2026-10-26 の持ち主の答え（問2「⠿ の左に並べる」。計画の Ruling R36）で意図して変えた: 鍵の無い要約の行が見える今の画面は、
// 行の左の ＋ が行の並びに入って要約の文が約 22px 右へずれるので取り直す（RETAKEN_130。今の基準がある）
const RETAKEN_130 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light', 'search-palette-light', 'page-menu-link-light', 'page-menu-link-dark',
  'page-type-undecided-light', 'page-quality-light', 'page-quality-dark',
  'notes-page-zoom200-light'];   // CI run 40403886281: 窓に入らない要約の行の折り返しが増え、捲り棒のつまみが短くなる
// 0.13.0 で意図して変えた（版を 0.13.0 に上げる commit。Task G・RDY-7）: 0.13.0 で足した画面と取り直した画面（ADDED_130。前の RETAKE_130）。持ち主が 2026-10-27 に
// 見比べを「この見た目でよい」（足した 10 枚）・「この見た目でよい（おすすめ）」（取り直した 11 枚）と言ったので、CI run 40466764263（20ceb94）・
// artifact 12717370368 の .after.png（21 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_130 = [...NEW_130, ...RETAKEN_130];
// 0.13.1（計画 docs/plans/2026-10-27-131.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.13.1 の表の画面だけ（RETAKE_131）。
// NE-1 で / メニューと ⠿ の［変換 ▸］にトグルとトグル見出し1〜3 が増えるので、今の基準がある4枚を取り直す（RETAKEN_131）
// 2026-10-28 の点検 2（計画の Ruling NR46）: 拡大 200% で札つきの ToDo の札が下の行へ折り返し、画面の外の要約が高くなって捲り棒のつまみが変わる1枚を足した
const RETAKEN_131 = ['edit-slash-light', 'edit-slash-dark', 'edit-slash-recent-light', 'edit-block-menu-light', 'notes-page-zoom200-light'];
// NE-4a で入れ子の明暗と拡大 200% の3枚を、NE-4b でトグルの1枚を足した（NEW_131。足した画面で、まだ基準が無い）
const NEW_131 = ['edit-nested-light', 'edit-nested-dark', 'edit-nested-zoom200-light', 'edit-toggle-light'];
// 0.13.1 で意図して変えた（版を 0.13.1 に上げる commit。Task G）: 0.13.1 で足した画面と取り直した画面（ADDED_131。前の RETAKE_131）。持ち主が初めの 8 枚に
// 「この見た目でよい（おすすめ）」、2026-10-28 に点検の直しの後の画面（notes-page-zoom200-light を含む 9 枚）に「OK（版を 0.13.1 に上げてよい）」と言ったので、
// CI run 40623116933（9ede0e7）・artifact 12787992574 の .after.png（9 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_131 = [...RETAKEN_131, ...NEW_131];
// 0.13.2（計画 docs/plans/2026-10-28-132.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.13.2 の表の画面だけ（RETAKE_132）。
// LN-3 で録音中のページの帯 no-login の1枚を、LN-5 で議事録のページの「残り n 区間」の2枚を足した（NEW_132。足した画面で、まだ基準が無い）
const NEW_132 = ['live-banner-signin-light', 'page-pending-light', 'page-pending-running-light'];
// LN-7 で会議の知らせのパネルを下の中央に置き、⌄ のメニューを上に開くようにしたので、パネルの5枚を取り直す（RETAKEN_132。今の基準がある）
const RETAKEN_132 = ['nudge-light-100', 'nudge-dark-100', 'nudge-light-150', 'nudge-menu-light-100', 'nudge-menu-dark-100'];
// 0.13.2 で意図して変えた（版を 0.13.2 に上げる commit。Task G）: 0.13.2 で足した画面と取り直した画面（ADDED_132。前の RETAKE_132）。持ち主が見比べに
// 「この見た目でよい（おすすめ）」（2026-10-28）と言ったので、CI run 40796780384（80ea908）・artifact 12864058378 の .after.png（5 枚。閉じたパネルの3枚 nudge-light-100・nudge-dark-100・nudge-light-150 は今の基準とバイトが同じで artifact に出なかったので替えていない）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_132 = [...NEW_132, ...RETAKEN_132];
// 0.14.0（計画 docs/plans/2026-10-26-140.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.14.0 の表の画面だけ（RETAKE_140）。
// EB-4 で行の文の飾りと色の明暗の2枚を、EB-5 で道具の帯・リンクの欄・色のメニューの3枚を足した（NEW_140。足した画面で、まだ基準が無い）。
// EB-5 直しで拡大 200% の帯と色のメニューの1枚を、EK-4 で選んだ行の明暗の2枚を、EK-5 で設定の近道の表の1枚を足した
// MB-4 で保存したページと録音中のページのメモの行の3枚を足した
const NEW_140 = ['edit-marks-light', 'edit-marks-dark', 'edit-toolbar-light', 'edit-link-light', 'edit-color-menu-light', 'edit-toolbar-zoom200-light', 'edit-select-light', 'edit-select-dark', 'settings-shortcuts-light',
  'memo-blocks-light', 'memo-blocks-dark', 'live-memo-blocks-light',
  // DQ-3 で設定の「口述の文を AI で整える」の1枚と、履歴の［元の文をコピー］の1枚を足した
  'settings-dictation-light', 'history-tidy-light'];
// EB-5 で ⠿ のメニューに［色 ▸］が増えるので、今の基準がある1枚を取り直す（RETAKEN_140）。EK-5 で設定の「ホットキー」のカードに近道の表が入って伸びるので、
// 設定の［一般］を開く3枚も取り直す（R145）
// MB-4 でメモの欄が textarea から行になるので、録音の前のページの3枚・録音中の種類の1枚・保存したページの種類の2枚も取り直す（live-ready-light はヘルプの写真の元: R71）
const RETAKEN_140 = ['edit-block-menu-light', 'settings-light', 'settings-dark', 'settings-zoom200-dark',
  'live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'live-type-light', 'page-type-light', 'page-type-dark',
  // DQ-3（BQ27 (a)）で［録音］の「文字起こし」のカードの「フィラー除去」の下に1行増えるので、録音の3枚も取り直す（settings-record-light はヘルプの写真の元: R71）
  'settings-record-light', 'settings-record-dark', 'settings-record-zoom200-light',
  // DQ-3 直し（R200）: 同じ［録音］を開く ⓘ の吹き出しの3枚と「会議の検出」の2枚も、項目が1行伸びて捲り棒のつまみと吹き出しの下の行が変わる（CI run 41476058092 の electron-smoke で NG）
  'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-zoom200-light', 'settings-detect-light', 'settings-detect-dark'];
// 0.14.0 で意図して変えた（版を 0.14.0 に上げる commit。Task G）: 0.14.0 で足した画面と取り直した画面（ADDED_140。前の RETAKE_140）。持ち主が見比べ（新しい 14 枚・取り直した 18 枚）に
// 「この見た目でよい（おすすめ）」（2026-11-03）と言ったので、CI run 41612673475（036c020）・artifact 13220336274 の .after.png（32 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_140 = [...NEW_140, ...RETAKEN_140];
// 0.15.0（計画 docs/plans/2026-11-03-150.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.15.0 の表の画面だけ（RETAKE_150）。
// PH-3 でサイドバーの木の明暗と拡大 200% の3枚を足した（NEW_150。足した画面で、まだ基準が無い）。PH-4 で白紙のページの明暗の2枚を足した
// PR-2 で白紙のページの本文の子ページの行の明暗の2枚を足した
// 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: ページごとの見た目（全幅・小さい文字・書体）を消したので、その6枚（GONE_223FW）を撮る画面と基準から外した
const GONE_223FW = ['look-wide-light', 'look-wide-zoom200-light', 'look-small-serif-light', 'look-mono-light', 'page-menu-look-light', 'look-small-zoom200-light'];
const NEW_150 = ['sidebar-tree-light', 'sidebar-tree-dark', 'sidebar-tree-zoom200-light', 'page-blank-light', 'page-blank-dark', 'page-rows-light', 'page-rows-dark',
  'crumb-deep-light', 'page-kids-light', 'move-pop-light', 'new-pop-light',   // PH-5 で足したパンくず・議事録の子ページの一覧・［移動先…］・新しいページの4枚
  'trash-pop-light',   // PH-6 で足したゴミ箱の窓
  // PL-3 で足したアイコンの選びの明暗・全幅（拡大 200% も）・小さい文字と明朝・等幅・「···」の見た目の項目の7枚
  'icon-pop-light', 'icon-pop-dark', 'look-wide-light', 'look-wide-zoom200-light', 'look-small-serif-light', 'look-mono-light', 'page-menu-look-light', 'look-small-zoom200-light'].filter((n) => !GONE_223FW.includes(n));   // PL-3 直し（R77）で小さい文字の拡大 200% を足した
// PH-4 で / メニューに［ページ］が増えるので、語の無い / メニューを開く edit-slash-recent-light（今の基準がある）を取り直す（RETAKEN_150。R25）
// PH-5 で近道の表に行が増える settings-shortcuts-light・「···」に［移動先…］が増える page-menu-link の2枚と、計画の表のとおり edit-slash-light・edit-slash-dark を取り直す
// PH-5 直し（R55）: 近道の表が伸びる設定の［一般］の3枚も（0.14.0 EK-5 と同じ）
const RETAKEN_150 = ['edit-slash-recent-light', 'settings-shortcuts-light', 'page-menu-link-light', 'page-menu-link-dark', 'edit-slash-light', 'edit-slash-dark',
  'settings-light', 'settings-dark', 'settings-zoom200-dark'];
// 0.15.0 で意図して変えた（版を 0.15.0 に上げる commit。Task G の後半: R79）: 0.15.0 で足した画面と取り直した画面（ADDED_150。前の RETAKE_150）。持ち主が見比べ（新しい 20 枚・
// 取り直した 7 枚。edit-slash-light・edit-slash-dark は基準と同じ）に「0.15.0の画面はこの見た目でよいです」（2026-11-06）と言ったので、CI run 41936731119（622444a）・
// artifact 13374567273 の .after.png（27 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_150 = [...NEW_150, ...RETAKEN_150];
// 0.16.0（計画 docs/plans/2026-11-04-160.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.16.0 の表の画面だけ（RETAKE_160）。
// DV-1 でデータベースの表の明暗と拡大 200% の3枚を足した（NEW_160。足した画面で、まだ基準が無い）
// DV-2 で列のメニュー・選択肢の選び・暦の3枚を足した（同じく、まだ基準が無い）
// DV-3 で意図して変えた: リスト・絞り込みの窓・グループ・ビューのタブの4枚を足した
// DV-4 で意図して変えた: 行のページ（列の値の並びと本文）の1枚を足した
const NEW_160 = ['db-table-light', 'db-table-dark', 'db-table-zoom200-light', 'db-colmenu-light', 'db-cell-select-light', 'db-cell-date-light',
  'db-list-light', 'db-filter-light', 'db-group-light', 'db-views-light', 'db-row-page-light',
  'db-relation-light', 'db-subitems-light',   // 0.16.0 DR-1 で足した2枚（まだ基準が無い）
  'sidebar-db-light',   // 0.16.0 DX-1 で足した1枚（まだ基準が無い）
  'trash-pop-rows-light',   // 0.16.0 DX-2 で足した1枚（まだ基準が無い）
  'db-inline-light',   // 0.16.0 DL-1 (2) で足した1枚（まだ基準が無い）
  'db-linked-light',   // 0.16.0 DL-1 (2b) で足した1枚（まだ基準が無い）
  'settings-shortcuts-db-light'];   // 0.16.0 直し（R128）で意図して足した: 近道の表をデータベースの行まで捲った1枚（まだ基準が無い）
// DV-1 で近道の表に「データベースの表のセルを選んでいるとき」の行が増えるので、settings-shortcuts-light と設定の［一般］の3枚（今の基準がある）を取り直す（RETAKEN_160。0.15.0 の R55 と同じ）
// DX-1 で Ctrl+Shift+N の「新しいページ」に［🗃️ データベース］が増えるので new-pop-light（今の基準がある）を取り直す
// 0.15.1 を出した main の取り込み（R123）で意図して足した: 0.15.1 の行の［···］のメニュー side-row-menu-light（main の基準がある）に［中にデータベースを作る］が増える
const RETAKEN_160 = ['settings-shortcuts-light', 'settings-light', 'settings-dark', 'settings-zoom200-dark', 'new-pop-light', 'side-row-menu-light'];
// 0.16.0 で意図して変えた（版を 0.16.0 に上げる commit。Task G の後半: R130）: 0.16.0 で足した画面と取り直した画面（ADDED_160。前の RETAKE_160）。持ち主が見比べ（新しい 18 枚・
// 取り直した 6 枚）に「OK」（2026-11-13）と言ったので、CI run 43448034019（54ba556）・artifact 14048528391 の .after.png（24 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
const ADDED_160 = [...NEW_160, ...RETAKEN_160];
// 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「取り直す画面（RETAKE）」・D114）で意図して変えた: 消した画面（音声入力のページ・設定の「口述の文を AI で整える」・履歴の［元の文をコピー］）。基準の PNG は ND-5 で消す
const GONE_SHOTS_151 = ['dictation-light', 'settings-dictation-light', 'history-tidy-light'];
// 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「取り直す画面（RETAKE）」・D114）で意図して変えた: 取り直し待ちは、サイドバーの［🎤 音声入力］の行が無くなって変わる、サイドバーの出ている app の画面の全部（サイドバーを畳んだ
// notes-collapsed-light のほか。105 枚）。録音バーと会議の知らせのパネルは変わらない（WQ1）
// 0.15.1 PS-2（計画の「取り直す画面（RETAKE）」・D124）で意図して変えた: 見出し「プライベート」の5枚を足した（NEW_151。まだ基準が無い。G で基準にする）
const NEW_151 = ['side-private-folded-light', 'side-private-folded-dark', 'side-private-menu-light', 'side-private-more-light', 'side-private-zoom200-light',
  'side-row-menu-light', 'side-row-rename-light',   // 0.15.1 PS-3 で行の［···］のメニューと名前を変える欄の2枚を足した
  'library-light', 'library-dark', 'library-zoom200-light', 'library-search-light'];   // 0.15.1 PS-4 でライブラリの4枚を足した
// 0.15.1 で意図して変えた（版を 0.15.1 に上げる commit。Task G の後半: R56）: 0.15.1 で足した画面と取り直した画面（ADDED_151。前の RETAKE_151: サイドバーの出る app の画面の全部）。
// 持ち主が見比べ（違いのある 105 枚・新しい 11 枚）に「この見た目でよい（おすすめ）」（2026-11-10）と言ったので、CI run 42752361720（ba0be5a）・artifact 13733319867 の
// .after.png（116 枚）をバイトのまま基準にし、取り直し待ちを空に戻した
// 0.15.1 を出した main の取り込み（R123）で意図して直した: 0.16.0 で足した画面（NEW_160）は 0.15.1 の画面に数えない
// 0.18.0 CU-1（計画 docs/plans/2026-11-18-180.md の「取り直す画面（RETAKE）」）で意図して変えた: Claude の要約の札と左下の知らせ・控えのあるページの「···」・
// ［Claude の変更を戻す］の窓の明暗の4枚を足した（NEW_180。まだ基準が無い。Task G の前に基準にする）。取り直し待ちは 0.18.0 の表の画面（RETAKE_180）
const NEW_180 = ['page-claude-light', 'page-menu-claude-light',
  'page-menu-claude-dark', 'page-menu-claude-zoom200-light',   // 0.18.0 Task G（前半）の直し（CR163・CR164）で意図して足した: 「···」のメニューが折り返さないかを暗い地と拡大 200% でも（まだ基準が無い）
  'claude-pop-light', 'claude-pop-dark',
  'search-palette-newtab-light',   // 0.18.0 XE-4（決めたこと 60・CR128）で意図して足した: 検索の窓の Ctrl+Enter の後（まだ基準が無い）
  'side-row-menu-lock-light', 'side-row-dup-light',   // 0.18.0 XN-2（決めたこと 61・62）で意図して足した: ロック中のデータベースの行のメニューと複製の後（まだ基準が無い）
  'edit-h4-light'];   // 0.18.0 XN-3（決めたこと 63）で意図して足した: 見出し1〜4 の字の大きさ（まだ基準が無い）
// 0.18.0 CH-1（決めたこと 52・CR104）で意図して変えた: カード「Claude との連携（MCP）」の頭の1行と吹き出しの文が変わるので、項目「要約」を写す今の基準がある6枚を取り直す（RETAKEN_180）
const RETAKEN_180 = ['settings-summary-light', 'settings-info-claude-light', 'settings-mcp-light', 'settings-info-mcp-light', 'settings-mcp-running-light', 'settings-quality-light',
  // 0.18.0 XE-4（CR128）で意図して足した: 近道の表に「検索の窓」の行が増えるので、近道の表の2枚と設定の［一般］の3枚（今の基準がある）を取り直す（0.15.0 の R55・0.16.0 と同じ）
  'settings-shortcuts-light', 'settings-shortcuts-db-light', 'settings-light', 'settings-dark', 'settings-zoom200-dark',
  // 0.18.0 XN-2（決めたこと 61）で意図して足した: 行の［···］のメニューの並びと［複製］が変わる（今の基準がある）
  'side-row-menu-light',
  'sidebar-db-light',   // 0.18.0 XN-2 の直し（CR139）で意図して足した: データベースの行のメニューを開いた画面（今の基準がある）
  // 0.18.0 XN-3（決めたこと 63）で意図して足した: 語「みだし」で開く / メニューにトグル見出し4が1行増える（今の基準がある）
  'edit-slash-light', 'edit-slash-dark',
  'edit-slash-recent-light',   // 0.18.0 XN-4（CR141）で意図して足した: 語を打つ前の / メニューに見出し4とトグル見出し4が増える（今の基準がある）
  'edit-block-menu-light'];   // 0.18.0 XN-5（CR142）で意図して足した: ⠿ のメニューの［変換 ▸］に見出し4とトグル見出し4（今の基準がある。XN-3 で入れ忘れた）
// 0.18.0 XN-5（計画の「取り直す画面」の表の「サイドバーが写るほかの画面」・決めたこと 66）で意図して足した: 見出しの印が乗せたときだけになるので、アプリの画面の全部（RETAKE_170 と同じ形）
// 0.20.0 IM-3（計画 docs/plans/2026-12-02-200.md の「撮る画面」・Ruling IM-3-R2）: メモの画像の行の明暗と見る画面の3枚を足した（NEW_200。まだ基準が無い。Task G で基準にする）。
// 前の版の表（撮る画面の全部から作る SIDE_180・RETAKE_170・ADDED_151・RETAKE_190）には数えない
const NEW_200 = ['memo-image-light', 'memo-image-dark', 'memo-image-viewer-light'];
// 0.20.0 Task G（計画の「撮る画面」の取り直す画面）: 設定の［要約（Claude Code）］の ⓘ の吹き出しに1文を足したので取り直す1枚（今の基準がある）。取り直し待ちは RETAKE_200
const RETAKEN_200 = ['settings-info-claude-light'];
const RETAKE_200 = [...NEW_200, ...RETAKEN_200];
// 0.21.0 EA-1（計画 docs/plans/2026-12-09-engine-auto.md の「意図して変えるテスト」）: ローカル AI の欄に［取り込まない］が出る1枚（今の基準がある）。基準にするのは EA-2（Task G）
const RETAKE_210 = ['settings-offline-light'];
// 0.22.0 HB-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 7）: サイドバーに［ヘルプ］・設定の左下に［状態をコピー］が出るので、アプリの画面の全部を取り直し待ちにする
// （RETAKE_220。録音バーと会議の知らせのパネルは変わらない）。撮る画面の名前の一覧から作る（名前を書き写さない）。基準にするのは Task G（持ち主の OK の後）
// 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G の「取り直す画面（RETAKE）」）: カード「AI との連携（MCP）」まで捲った形の2枚を足した（NEW_222。まだ基準が無い。
// 基準にするのは持ち主の OK の後）。前の版の表（撮る画面の全部から作る SIDE_180・RETAKE_170・ADDED_151・RETAKE_190・RETAKE_220）には数えない
const NEW_222 = ['settings-mcp-chatgpt-light', 'settings-mcp-nocodex-light'];
// 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G の「取り直す画面」）: ［詳細設定］の「電池と省エネ」の1行まで送った形の明暗の2枚を足した（NEW_223。まだ基準が無い。
// 基準にするのは持ち主の OK の後）。前の版の表（撮る画面の全部から作る SIDE_180・RETAKE_170・ADDED_151・RETAKE_190・RETAKE_220）には数えない
const NEW_223 = ['settings-offline-adv-light', 'settings-offline-adv-dark'];
// 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の「取り直す画面」・R1・M9）: ［バグを報告する］を押して送っている間（「送っています…」・aria-busy）の1枚を足した
// （NEW_BR。まだ基準が無い。基準にするのは Task G2 と持ち主の OK の後）。前の版の表（撮る画面の全部から作る SIDE_180・RETAKE_170・ADDED_151・RETAKE_190・RETAKE_220・RETAKEN_223）には数えない
const NEW_BR = ['settings-report-busy-light'];
// 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の「取り直す画面」・F1・F7・R5）: PC の中の会議の最初の字の前のエンジンの準備の4枚と、［バグを報告する］の知らせの2枚を足した
// （NEW_G2。まだ基準が無い。基準にするのは持ち主の OK の後）。前の版の表（撮る画面の全部から作る SIDE_180・RETAKE_170・ADDED_151・RETAKE_190・RETAKE_220・RETAKEN_223）には数えない
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R1・AN-R3）で意図して変えた: 送れずファイルに書いた知らせの settings-report-file-dark は、ファイルが無くなったので外し、
// 送れない知らせ settings-report-fail-dark と、最後に送った報告の行の settings-report-last-dark を足した（NEW_AN。まだ基準が無い）
const NEW_G2 = ['live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light', 'settings-report-sent-light'];
const NEW_AN = ['settings-report-fail-dark', 'settings-report-last-dark'];
// 会議の種類のボタンと商談の「聞くこと」（計画 docs/plans/2026-12-25-type-asks.md・D241）: 足した画面（NEW_D241）と、種類の行が変わる画面（今の基準がある）
// どの種類でも「聞くこと」（計画 docs/plans/2026-12-28-type-checks.md・D252）で足した画面
const NEW_D252 = ['live-asks-brainstorm-light'];
const NEW_D241 = ['live-asks-light', 'live-asks-dark', 'live-asks-zoom200-light', 'live-ready-asks-light', 'page-asks-light'];
// 出席者（計画 docs/plans/2026-12-28-attendees.md・D253）で足した画面（NEW_D253）と、種類の行の下に欄が出る画面（今の基準がある）
const NEW_D253 = ['live-attend-light', 'live-attend-dark', 'live-attend-zoom200-light', 'page-attend-light'];
// 足した終わりの 12 枚は、本文が下がって捲り棒のつまみだけが動く画面
// 「議事録」の一覧の列（計画 docs/plans/2026-12-28-minutes-columns.md・D254）が写る画面
// 議事録のページに、出席者の欄を初めから出した（計画 docs/plans/2026-12-28-attendees.md・D256）ので変わる画面（どれも今の基準がある）
const RETAKE_D256 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light', 'search-palette-light', 'page-menu-link-light', 'page-menu-link-dark',
  'page-summary-lock-light', 'page-type-light', 'page-type-dark', 'page-type-undecided-light', 'notes-script-spk-light', 'edit-slash-light', 'edit-slash-dark',
  'edit-slash-recent-light', 'edit-block-menu-light', 'edit-types-light', 'edit-types-dark', 'edit-nested-light', 'edit-nested-dark', 'edit-toggle-light',
  'page-pending-light', 'page-pending-running-light', 'edit-marks-light', 'edit-marks-dark', 'edit-toolbar-light', 'edit-link-light', 'edit-color-menu-light',
  'edit-select-light', 'edit-select-dark', 'memo-blocks-light', 'memo-blocks-dark', 'sidebar-tree-light', 'sidebar-tree-dark', 'page-kids-light',
  'move-pop-light', 'new-pop-light', 'trash-pop-light', 'icon-pop-light', 'icon-pop-dark', 'side-private-folded-light', 'side-private-folded-dark',
  'side-row-menu-light', 'side-row-rename-light', 'trash-pop-rows-light', 'icon-pop-icons-light', 'icon-pop-icons-dark', 'icon-pop-icons-search-light', 'todo-task-light',
  'page-claude-light', 'page-menu-claude-light', 'page-menu-claude-dark', 'claude-pop-light', 'claude-pop-dark', 'search-palette-newtab-light', 'side-row-dup-light',
  'page-asks-light', 'notes-page-zoom200-light', 'page-quality-light', 'page-quality-dark', 'edit-types-zoom150-light', 'edit-nested-zoom200-light', 'edit-toolbar-zoom200-light',
  'sidebar-tree-zoom200-light', 'side-private-zoom200-light', 'page-menu-claude-zoom200-light', 'memo-image-light', 'memo-image-dark', 'memo-image-viewer-light'];
// 「聞くこと」の位置と［会議の準備をする］（計画 docs/plans/2026-12-28-asks-position.md・D255）で変わる画面（どれも今の基準がある）
const RETAKE_D255 = ['live-light', 'live-dark', 'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark', 'live-wave-light', 'live-wave-dark', 'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light', 'live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'live-banner-signin-light', 'live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light', 'live-asks-light', 'live-asks-dark', 'live-ready-asks-light', 'live-asks-brainstorm-light', 'live-attend-light', 'live-attend-dark', 'live-attend-zoom200-light'];
const RETAKE_D254 = ['minutes-db-light', 'minutes-db-dark'];
const RETAKE_D253 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light', 'live-light', 'live-dark', 'search-palette-light',
  'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark', 'live-wave-light', 'live-wave-dark',
  'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light',
  'page-menu-link-light', 'page-menu-link-dark', 'page-summary-lock-light', 'page-type-light', 'page-type-dark', 'page-type-undecided-light',
  'live-type-light', 'notes-script-spk-light', 'live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'edit-slash-light',
  'edit-slash-dark', 'edit-slash-recent-light', 'edit-block-menu-light', 'edit-types-light', 'edit-types-dark', 'edit-nested-light',
  'edit-nested-dark', 'edit-toggle-light', 'live-banner-signin-light', 'page-pending-light', 'page-pending-running-light', 'edit-marks-light',
  'edit-marks-dark', 'edit-toolbar-light', 'edit-link-light', 'edit-color-menu-light', 'edit-select-light', 'edit-select-dark', 'memo-blocks-light',
  'memo-blocks-dark', 'live-memo-blocks-light', 'sidebar-tree-light', 'sidebar-tree-dark', 'page-kids-light', 'move-pop-light', 'new-pop-light',
  'trash-pop-light', 'icon-pop-light', 'icon-pop-dark', 'side-private-folded-light', 'side-private-folded-dark', 'side-row-menu-light',
  'side-row-rename-light', 'trash-pop-rows-light', 'icon-pop-icons-light', 'icon-pop-icons-dark', 'icon-pop-icons-search-light', 'todo-task-light',
  'page-claude-light', 'page-menu-claude-light', 'page-menu-claude-dark', 'claude-pop-light', 'claude-pop-dark', 'search-palette-newtab-light',
  'side-row-dup-light', 'live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light',
  'live-asks-light', 'live-asks-dark', 'live-asks-zoom200-light', 'live-ready-asks-light', 'page-asks-light', 'notes-page-zoom200-light', 'page-quality-light', 'page-quality-dark', 'edit-types-zoom150-light', 'edit-nested-zoom200-light', 'edit-toolbar-zoom200-light', 'sidebar-tree-zoom200-light', 'side-private-zoom200-light', 'page-menu-claude-zoom200-light', 'memo-image-light', 'memo-image-dark', 'memo-image-viewer-light',
  'live-asks-brainstorm-light', ...NEW_D253];
const RETAKE_D241 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light', 'live-light', 'live-dark', 'search-palette-light',
  'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark', 'live-wave-light', 'live-wave-dark',
  'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light',
  'page-menu-link-light', 'page-menu-link-dark', 'page-summary-lock-light', 'page-type-light', 'page-type-dark', 'page-type-undecided-light',
  'live-type-light', 'notes-script-spk-light', 'live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'edit-slash-light',
  'edit-slash-dark', 'edit-slash-recent-light', 'edit-block-menu-light', 'edit-types-light', 'edit-types-dark', 'edit-nested-light',
  'edit-nested-dark', 'edit-toggle-light', 'live-banner-signin-light', 'page-pending-light', 'page-pending-running-light', 'edit-marks-light',
  'edit-marks-dark', 'edit-toolbar-light', 'edit-link-light', 'edit-color-menu-light', 'edit-toolbar-zoom200-light', 'edit-select-light',
  'edit-select-dark', 'memo-blocks-light', 'memo-blocks-dark', 'live-memo-blocks-light', 'sidebar-tree-light', 'sidebar-tree-dark', 'page-kids-light',
  'move-pop-light', 'new-pop-light', 'trash-pop-light', 'icon-pop-light', 'icon-pop-dark', 'side-private-folded-light', 'side-private-folded-dark',
  'side-row-menu-light', 'side-row-rename-light', 'trash-pop-rows-light', 'icon-pop-icons-light', 'icon-pop-icons-dark', 'icon-pop-icons-search-light',
  'todo-task-light', 'page-claude-light', 'page-menu-claude-light', 'page-menu-claude-dark', 'claude-pop-light', 'claude-pop-dark',
  'search-palette-newtab-light', 'side-row-dup-light', 'memo-image-light', 'memo-image-dark', 'memo-image-viewer-light', 'live-engine-starting-light',
  'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light', ...NEW_D241,
  // 会議の種類の行の高さが変わり、スクロールバーのつまみだけが動く8枚
  'notes-page-zoom200-light', 'page-quality-light', 'page-quality-dark', 'edit-types-zoom150-light', 'edit-nested-zoom200-light', 'sidebar-tree-zoom200-light', 'side-private-zoom200-light', 'page-menu-claude-zoom200-light'];
// 設定の「要約」の説明を ⓘ へ（計画 docs/plans/2026-12-26-settings-info.md・D247）: 足した画面（NEW_D247。まだ基準が無い）と、「要約」の写る画面（今の基準がある）
const NEW_D247 = ['settings-info-mcp-claude-light', 'settings-summary-path-light'];
const RETAKE_D247 = ['settings-summary-light', 'settings-info-claude-light', 'settings-mcp-light', 'settings-info-mcp-light', 'settings-mcp-running-light',
  'settings-mcp-chatgpt-light', 'settings-mcp-nocodex-light', 'settings-quality-light', ...NEW_D247];
// ほかの設定の画面の説明を ⓘ へ（計画 docs/plans/2026-12-27-settings-info-all.md・D250）: 「要約」のほかの設定の写る画面（どれも今の基準がある）
const RETAKE_D250 = ['settings-light', 'settings-dark', 'settings-zoom200-dark', 'settings-record-light', 'settings-record-dark', 'settings-record-zoom200-light', 'settings-search-light',
  'settings-offline-light', 'settings-quiet-search-light', 'settings-account-light', 'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-zoom200-light', 'settings-info-search-light',
  'settings-detect-light', 'settings-detect-dark', 'settings-shortcuts-light', 'settings-shortcuts-db-light', 'settings-offline-adv-light', 'settings-offline-adv-dark',
  'settings-report-busy-light', 'settings-report-sent-light', 'settings-report-fail-dark', 'settings-report-last-dark'];
// Claude デスクトップの拡張機能（計画 docs/plans/2026-12-29-claude-ext.md・D257）: 足した画面（NEW_D257）と、設定の「要約」の写る画面（今の基準がある）
const NEW_D257 = ['settings-mcp-waiting-light', 'settings-mcp-connected-light'];
// Claude の行と最後に送った報告の行の年（計画 docs/plans/2026-12-30-0.22.13.md・D259）: その字の写る画面
const RETAKE_D259 = ['settings-mcp-connected-light', 'settings-report-sent-light', 'settings-report-last-dark'];
// 文字起こしの選択（D260）: 近道の表に Ctrl+A の行が増え、表と捲り棒の写る設定の画面（CI run 52673262992 の .after.png にバイトのまま替えた）
const RETAKE_D260 = ['settings-light', 'settings-dark', 'settings-zoom200-dark', 'settings-shortcuts-light', 'settings-shortcuts-db-light', 'settings-report-busy-light', 'settings-report-sent-light', 'settings-report-fail-dark', 'settings-report-last-dark'];
// 前の登録の行の字（D261）の写る1枚
const RETAKE_D261 = ['settings-mcp-connected-light'];
// 議事録の項目の行（「区間」を「文字起こし」に、「出典」「アクション」を外した。D263）の写る 64 枚
const RETAKE_D263 = [
  'claude-pop-dark', 'claude-pop-light', 'edit-block-menu-light', 'edit-color-menu-light', 'edit-link-light', 'edit-marks-dark', 'edit-marks-light',
  'edit-select-dark', 'edit-select-light', 'edit-slash-dark', 'edit-slash-light', 'edit-slash-recent-light', 'edit-toggle-light',
  'edit-toolbar-light', 'edit-toolbar-zoom200-light', 'icon-pop-dark', 'icon-pop-icons-dark', 'icon-pop-icons-light', 'icon-pop-icons-search-light',
  'icon-pop-light', 'memo-blocks-dark', 'memo-blocks-light', 'memo-image-dark', 'memo-image-light', 'memo-image-viewer-light', 'move-pop-light',
  'new-pop-light', 'notes-collapsed-light', 'notes-page-dark', 'notes-page-light', 'notes-page-zoom200-light', 'notes-script-spk-light',
  'notes-tabs-light', 'page-asks-light', 'page-attend-light', 'page-claude-light', 'page-kids-light', 'page-menu-claude-dark',
  'page-menu-claude-light', 'page-menu-claude-zoom200-light', 'page-menu-link-dark', 'page-menu-link-light', 'page-pending-light',
  'page-pending-running-light', 'page-quality-dark', 'page-quality-light', 'page-summary-lock-light', 'page-type-dark', 'page-type-light',
  'page-type-undecided-light', 'search-palette-light', 'search-palette-newtab-light', 'side-private-folded-dark', 'side-private-folded-light',
  'side-private-zoom200-light', 'side-row-dup-light', 'side-row-menu-light', 'side-row-rename-light', 'sidebar-tree-dark', 'sidebar-tree-light',
  'sidebar-tree-zoom200-light', 'todo-task-light', 'trash-pop-light', 'trash-pop-rows-light'
];
// ノートの画像（D264）と / メニューの格子（D265）で足した 8 枚（NEW_D264）と、変わる 4 枚
const NEW_D264 = ['note-slash-light', 'note-slash-dark', 'note-slash-zoom140-light', 'note-slash-zoom200-light', 'db-row-slash-light', 'live-asks-slash-light', 'note-image-light', 'note-image-dark'];
const RETAKE_D264 = [...NEW_D264, 'edit-slash-light', 'edit-slash-dark', 'edit-slash-recent-light', 'edit-block-menu-light'];
const RETAKE_D257 = ['settings-summary-light', 'settings-mcp-light', 'settings-mcp-running-light',
  'settings-mcp-chatgpt-light', 'settings-mcp-nocodex-light', 'settings-quality-light', 'settings-info-mcp-claude-light', 'settings-summary-path-light', ...NEW_D257];
const NEW_223X = [...NEW_223, ...NEW_BR, ...NEW_G2, ...NEW_AN, ...NEW_D241, ...NEW_D247, ...NEW_D252, ...NEW_D253, ...NEW_D257, ...NEW_D264];   // 0.22.3 Task G2 で意図して変えた: NEW_G2 も。Task AN: NEW_AN も
const RETAKE_220 = SH.SCREENS.filter((s) => s.page === 'app' && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name);   // 0.22.2 Task G で意図して直した: NEW_222 は数えない。0.22.3 Task G: NEW_223 も
// 0.22.2 Task G: カード「AI との連携（MCP）」（Task C・字の点検）・書き戻しと戻しの「AI」の字（Task A）・ゴミ箱の注（字の点検 M6）・経路の行（AQ2212-15）で変わる、
// 今の基準がある 14 枚（RETAKEN_222）。取り直し待ちは RETAKE_222（RETAKEN_222 と NEW_222。撮る道具の RETAKE と同じ並び）
const RETAKEN_222 = ['settings-summary-light', 'settings-info-claude-light', 'settings-mcp-light', 'settings-info-mcp-light', 'settings-mcp-running-light',
  'settings-quality-light', 'trash-pop-light', 'trash-pop-rows-light', 'page-claude-light', 'page-menu-claude-light', 'page-menu-claude-dark',
  'page-menu-claude-zoom200-light', 'claude-pop-light', 'claude-pop-dark'];
// 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G の「取り直す画面」・決めたこと 12）: 設定の左下に［診断を書き出す］が増える（Task D5）ので、設定の左の列が写る
// settings- の 26 枚（今の基準がある。RETAKEN_223）。撮る画面の名前の一覧から作る（名前を書き写さない）。取り直し待ちは RETAKE_223（RETAKEN_223 と NEW_223。撮る道具の RETAKE と同じ並び）
const RETAKEN_223 = SH.SCREENS.filter((s) => s.name.startsWith('settings-') && !NEW_223X.includes(s.name)).map((s) => s.name);
// 相手の声をいつも録る（D239）: 録音の前の文・録音中の1行・設定の「録音」の行が変わる画面
const RETAKE_D239 = ['live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'live-offline-light', 'live-offline-dark',
  'settings-record-light', 'settings-record-dark', 'settings-record-zoom200-light', 'settings-detect-light', 'settings-detect-dark', 'settings-search-light',
  'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-zoom200-light', 'settings-info-search-light'];
const RETAKE_223 = [...RETAKEN_223, ...NEW_223];
// パスワード管理（D246）: 空のページのボタンが増える 2 枚と、設定［一般］の捲り棒のつまみだけが動く 9 枚
const RETAKE_D246 = ['page-blank-empty-light', 'page-blank-empty-dark', 'settings-light', 'settings-dark', 'settings-zoom200-dark',
  'settings-shortcuts-light', 'settings-shortcuts-db-light', 'settings-report-busy-light', 'settings-report-sent-light', 'settings-report-fail-dark', 'settings-report-last-dark'];
// 0.22.3 BR-3: 取り直し待ちは RETAKE_223 と足した NEW_BR（撮る道具の RETAKE と同じ並び）。設定の左下のボタンが2つから1つになる設定の画面は RETAKEN_223 にもうある
const RETAKE_223BR = [...RETAKE_223, ...NEW_BR];
// 0.22.3 Task G2: 取り直し待ちは RETAKE_223BR と足した NEW_G2（撮る道具の RETAKE と同じ並び）
const RETAKE_223G2 = [...RETAKE_223BR, ...NEW_G2];
// 0.22.3 Task AN: 取り直し待ちは RETAKE_223G2 と足した NEW_AN（撮る道具の RETAKE と同じ並び）
const RETAKE_223AN = [...RETAKE_223G2, ...NEW_AN];
// 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: CI run 49472079336（a5af0b62）の artifact `shots` の .after.png（36 枚）を
// バイトのまま基準にし、取り直し待ちを空に戻した（RETAKE_223AN の 36 枚はどれも基準がある。足した NEW_223・NEW_BR・NEW_G2・NEW_AN の 10 枚も）
// 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「この画面でよい（おすすめ）」（2026-12-12））: CI run 49009107562（c30d5a5）の artifact `shots` の .after.png（16 枚）を
// バイトのまま基準にし、取り直し待ちを空に戻した（RETAKE_222 の 16 枚はどれも基準がある。足した NEW_222 の2枚も）
// 0.22.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「OK（おすすめ）」・「この形でよい（おすすめ）」・「このままでよい（おすすめ）」）: 持ち主が字と画面に「OK（おすすめ）」（2026-12-10）と答えたので、
// CI run 48665596430（dd20f22）の artifact 16466135278 の .after.png（161 枚）をバイトのまま基準にし、取り直し待ちを空に戻した（RETAKE_220 の 162 枚はどれも基準がある。notes-collapsed-light は基準と同じだった）
// 0.21.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQEA-9・AQEA-10）: 持ち主が字と画面に「この字と画面で出す（おすすめ）」（2026-12-09）と答え、欄の空きの数を
// 「欄も実際に要る空きにする（おすすめ）」で直したので、CI run 48301672574（c43b584）の artifact 16284238298 の .after.png をバイトのまま基準にし、取り直し待ちを空に戻した（RETAKE_210 の 1 枚は基準がある）
// 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 計画の AQ200-15）: 持ち主が字と4つの画面に「この字と画面で出す（おすすめ）」（2026-12-07）と答えたので、
// CI run 47760602551（f10f121）の artifact 16034492515 の .after.png（4 枚）をバイトのまま基準にし、取り直し待ちを空に戻した（RETAKE_200 の 4 枚はどれも基準がある）
const SIDE_180 = SH.SCREENS.filter((s) => s.page === 'app' && !NEW_200.includes(s.name) && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name);   // 0.20.0 IM-3: NEW_200 は数えない。0.22.2 Task G: NEW_222 も。0.22.3 Task G: NEW_223 も
const RETAKE_180 = [...new Set([...NEW_180, ...RETAKEN_180, ...SIDE_180])];
// 0.18.0 で意図して変えた（版を 0.18.0 に上げる commit。Task G: 計画の AQ48・CR166）: 0.18.0 で基準にした画面（ADDED_180: 取り直した RETAKE_180 のうち基準と違った 134 枚と
// NEW_180 の 10 枚）。持ち主が見比べ（18 組）と CHANGELOG の字に「この見た目と字でよい（おすすめ）」（2026-11-24）と答え、ほかの画面は機械の確かめで見たので、
// CI run 45398570013（b3cebb2）・artifact 14922642874 の .after.png（144 枚）をバイトのまま基準にし、取り直し待ちを空に戻した。基準と色の差 2 の中で同じだった 15 枚は替えていない
const SAME_180 = ['notes-collapsed-light', 'settings-record-light', 'settings-search-light', 'settings-offline-light', 'settings-quiet-search-light', 'settings-record-dark',
  'settings-record-zoom200-light', 'settings-account-light', 'settings-info-loop-light', 'settings-info-stt-dark', 'settings-info-claude-light', 'settings-info-zoom200-light',
  'settings-info-search-light', 'settings-detect-light', 'settings-detect-dark'];
const ADDED_180 = RETAKE_180.filter((n) => !SAME_180.includes(n));
// 0.17.0 IV-1（計画 docs/plans/2026-11-13-170.md の「取り直す画面（RETAKE）」）: 既定のアイコンが変わるアプリの画面の全部（RETAKE_170。Task G の前に基準にする）
// 0.18.0 CU-1 で意図して直した: 0.18.0 で足した画面（NEW_180）は 0.17.0 の画面に数えない
const RETAKE_170 = SH.SCREENS.filter((s) => s.page === 'app' && !NEW_180.includes(s.name) && !NEW_200.includes(s.name) && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name);   // 0.20.0 IM-3: NEW_200 も数えない。0.22.2 Task G: NEW_222 も。0.22.3 Task G: NEW_223 も
// 0.17.0 PD-2 で足した2枚（空の白紙のページの［データベース］。まだ基準が無い）
const NEW_170 = ['page-blank-empty-light', 'page-blank-empty-dark',
  'sidebar-db-views-light', 'sidebar-db-views-dark',   // 0.17.0 SV-2 で足した2枚（サイドバーのビューの行。まだ基準が無い）
  'icon-pop-icons-light', 'icon-pop-icons-dark', 'icon-pop-icons-search-light',   // 0.17.0 IV-2 で足した3枚（選びの窓の［アイコン］のタブ。まだ基準が無い。撮る並びは LK-1 の前）
  'db-locked-light',   // 0.17.0 LK-1 で足した1枚（ロック中のデータベース。まだ基準が無い）
  'minutes-db-light', 'minutes-db-dark', 'sidebar-minutes-light',   // 0.17.0 MG-4 で足した3枚（「議事録」データベースの表とサイドバー。まだ基準が無い）
  'tasks-db-light',   // 0.17.0 TK-1 で足した1枚（「タスク管理」のマイタスク。まだ基準が無い）
  'db-template-light',   // 0.17.0 RT-2 で足した1枚（行のテンプレートの ▾ の窓。まだ基準が無い。撮る並びは TK-2 の前）
  'todo-task-light'];   // 0.17.0 TK-2 で足した1枚（ToDo の［タスクにする］［タスクを開く］。まだ基準が無い）
// 0.17.0 で意図して変えた（版を 0.17.0 に上げる commit。Task G の後半: R103）: 0.17.0 で基準にした画面（ADDED_170: 取り直した RETAKE_170 のうち基準と違った 132 枚と NEW_170 の 14 枚）。
// 持ち主が見比べ（19 枚）に「画面 OK（おすすめ）」（2026-11-17）と答え、ほかの 127 枚は機械の確かめで見たので、CI run 44186931475（af2de86）・artifact 14374239081 の
// .after.png（146 枚）をバイトのまま基準にし、取り直し待ちを空に戻した。基準とバイトまで同じだった3枚（拡大 200% の設定の画面）は替えていない
const SAME_170 = ['settings-zoom200-dark', 'settings-record-zoom200-light', 'settings-info-zoom200-light'];
const ADDED_170 = RETAKE_170.filter((n) => !SAME_170.includes(n));
// 0.17.0 PD-2 で意図して直した: 0.17.0 で足した画面（NEW_170）も 0.15.1 の画面に数えない
// 0.18.0 CU-1 で意図して直した: 0.18.0 で足した画面（NEW_180）も
const ADDED_151 = SH.SCREENS.filter((s) => s.page === 'app' && s.name !== 'notes-collapsed-light' && !NEW_160.includes(s.name) && !NEW_170.includes(s.name) && !NEW_180.includes(s.name) && !NEW_200.includes(s.name) && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name);   // 0.20.0 IM-3: NEW_200 も数えない。0.22.3 Task G: NEW_223 も
// 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」・決めたこと 11）: Electron 45（Chromium 152 → 156）で文字の描き方が変わる見込みなので、
// 撮る画面の全部（録音バーと会議の知らせのパネルも）を取り直し待ちにする（RETAKE_190。Task G で持ち主の OK の後に CI の画像を基準にして空に戻す）
const RETAKE_190 = SH.SCREENS.filter((s) => !NEW_200.includes(s.name) && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name);   // 0.20.0 IM-3 で意図して直した: 0.20.0 で足した画面（NEW_200）は数えない。0.22.2 Task G: NEW_222 も。0.22.3 Task G: NEW_223 も
// 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 計画の AQ190-21・CR50）: 0.19.0 で基準にした画面（ADDED_190: 取り直した RETAKE_190 のうち基準と違った 1 枚）。
// 持ち主が字と画面（代表の 12 枚と settings-info-stt-dark の前・後・違い）に「この字と画面でよい（おすすめ）」（2026-12-01）と答え、ほかの画面は機械の確かめで見たので、
// CI run 46543960207（3d03240）・artifact 15438855707 の .after.png（1 枚）をバイトのまま基準にし、取り直し待ちを空に戻した。基準と色の差 2 の中で同じだった 244 枚は替えていない
const ADDED_190 = ['settings-info-stt-dark'];
const SAME_190 = RETAKE_190.filter((n) => !ADDED_190.includes(n));
const img = (w, h, fill = [255, 255, 255, 255]) => ({ width: w, height: h, data: Buffer.from(Array.from({ length: w * h }, () => fill).flat()) });
// 一時フォルダ（日本語と 𠮷 の名前。RF1 と同じ形）。テストの終わりに消す
const tmp = (t, name) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `natsu-画面𠮷-${name}-`));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};

// 第1b回 Task C-1 で意図して変えた: 撮る画面は 7 から 13 へ（タブ・畳んだサイドバー・記録中のページの明暗・200% の2つ）
// 第1b2回 Task R-3 で意図して変えた: 最後に検索の窓の画面を足す（14）
// 第1d回 Task A-7（RL14・D17）で意図して変えた: 最後に録音中のページの帯の画面（live-banner-light）を足す（15）
// 第1d回 Task A-13（あとの直し (b)）で意図して変えた: 最後に帯の暗い画面（live-banner-dark）と 200% の暗い画面（live-banner-zoom200-dark）を足す（17）
// 0.9.0 O-3（設計書 D25・RP9）で意図して変えた: 録音バーの画面 overlay-processing を外し、録音バーの画面（pill-states の状態 × 形 × 地 × 拡大率の 80 枚）を最後に足した
test('G2: 撮る画面は決まった並び（第1b回の 13 と第1b2回の検索の窓と第1d回の録音中のページの帯の3枚から録音バーの1枚を外し、0.9.0 の録音バーの 80 枚）で、名前は重ならない', { timeout: 5000 }, () => {
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「取り直す画面（RETAKE）」・D114）で意図して変えた: 音声入力の3枚（GONE_SHOTS_151）を消した
  assert.deepStrictEqual(SH.SCREENS.filter((s) => s.page === 'app').map((s) => s.name), ['notes-empty-light', 'notes-page-light', 'notes-page-dark', 'dictation-light', 'settings-light', 'settings-dark',
    'notes-tabs-light', 'notes-collapsed-light', 'live-light', 'live-dark', 'notes-page-zoom200-light', 'settings-zoom200-dark', 'search-palette-light', 'live-banner-light',
    'live-banner-dark', 'live-banner-zoom200-dark',
    // 0.9.0 U-2（SP4・SP5）で意図して変えた: 設定のポップアップの項目「録音」と検索の画面を足した（取り直し待ち・まだ基準が無い）
    'settings-record-light', 'settings-search-light',
    // 0.9.0 U-3（OF7）で意図して変えた: 準備を選んでいない人のカード「オフライン」の画面を足した（取り直し待ち・まだ基準が無い）
    'settings-offline-light',
    // 0.9.1 Q-5 で意図して変えた: 「会議は終わりましたか？」の帯の2枚と、設定の検索「自動で止める」を足した（取り直し待ち・まだ基準が無い）
    'live-quiet-light', 'live-quiet-dark', 'settings-quiet-search-light',
    // 0.9.2 I-4 で意図して変えた: 設定の「録音」の暗い・200%・要約・アカウント、ⓘ の吹き出しを開いた4枚、吹き出しの中の言葉で当たる検索を足した（取り直し待ち・まだ基準が無い）
    ...I4_SCREENS_092,
    // 0.9.3 M-7 で意図して変えた: 音の波（話している・無音・一時停止）と設定の「会議の検出」を足した（取り直し待ち・まだ基準が無い）
    ...M7_APP_093,
    // 0.9.3 持ち主の答え D55 で意図して変えた: オフラインモードの録音中のページの明るい・暗いを足した（取り直し待ち・まだ基準が無い）
    ...D55_APP_093,
    // 0.9.4 S-8 で意図して変えた: 遅い会議の帯と区間（明暗・200%）を足した（取り直し待ち・まだ基準が無い）
    ...S8_APP_094,
    // 0.10.0 C-3 で意図して変えた: カード「Claude との連携（MCP）」まで捲った形と、その吹き出しを開いた形を足した（取り直し待ち・まだ基準が無い）。
    // L-1 で意図して変えた: ページのメニューを開いた明暗の2枚を足した。L-2 で一覧で2件を選んだ明暗の2枚を足した
    ...NEW_100,
    // 0.10.1 CD-3 で意図して変えた: 動いていたので断った文（RN1）の画面を足した（取り直し待ち・まだ基準が無い）
    ...NEW_101,
    // 0.11.0 V-1 で意図して変えた: 会議の種類の画面4枚を足した（取り直し待ち・まだ基準が無い）。V-2 で打ち合わせの質のカードの明暗2枚を、V-3 で設定のカード「打ち合わせの質」の1枚を足した
    ...NEW_110,
    // 0.12.0 SP-4 で意図して変えた: 文字起こしのタブの「自分」「相手」の札・重なり・文ごとの行の1枚を足した（版を 0.12.0 に上げる commit で基準にした）
    ...NEW_120,
    // 0.13.0 RDY-3 で意図して変えた: 録音の前のページの明暗と 200% の3枚を足した。ED-5 で / メニューの明暗と「最近使ったもの」の3枚を、ED-6 で ⠿ のメニューの1枚を、ED-7 で新しい型の明暗と 150% の3枚を足した（版を 0.13.0 に上げる commit で基準にした）
    ...NEW_130,
    // 0.13.1 NE-4a で意図して変えた: 入れ子の明暗と拡大 200% の3枚を足した。NE-4b でトグルの1枚を足した（版を 0.13.1 に上げる commit で基準にした）
    ...NEW_131,
    // 0.13.2 LN-3 で意図して変えた: 録音中のページの帯 no-login の1枚を足した。LN-5 で議事録のページの「残り n 区間」の2枚を足した（版を 0.13.2 に上げる commit で基準にした）
    ...NEW_132,
    // 0.14.0 EB-4 で意図して変えた: 行の文の飾りと色の明暗の2枚を足した。EB-5 で道具の帯・リンクの欄・色のメニューの3枚を足した。EK-4・EK-5・MB-4・DQ-3 で足した画面も（版を 0.14.0 に上げる commit で基準にした）
    ...NEW_140,
    // 0.15.0 PH-3 で意図して変えた: サイドバーの木の明暗と拡大 200% の3枚を足した。PH-4 で白紙のページの明暗の2枚を、PR-2 で子ページの行の明暗の2枚を足した。PH-5・PH-6・PL-3 で足した画面も（版を 0.15.0 に上げる commit で基準にした）
    ...NEW_150].filter((n) => !GONE_SHOTS_151.includes(n)).concat(
    // 0.15.1 PS-2 で意図して変えた: 見出し「プライベート」の畳んだ明暗・［···］のメニュー・［もっと見る］・拡大 200% の5枚を足した（取り直し待ち・まだ基準が無い）。
    // PS-3 で行の［···］のメニューと名前を変える欄の2枚を、PS-4 でライブラリの4枚を足した（版を 0.15.1 に上げる commit で基準にした）
    NEW_151,
    // 0.16.0 DV-1 で意図して変えた: データベースの表の明暗と拡大 200% の3枚を足した（取り直し待ち・まだ基準が無い）。DV-2 で列のメニュー・選択肢の選び・暦の3枚を足した。
    // DV-3〜DX-2・R128 で足した画面も（版を 0.16.0 に上げる commit で基準にした）
    NEW_160,
    // 0.17.0 PD-2 で意図して変えた: 空の白紙のページの明暗の2枚を足した（取り直し待ち・まだ基準が無い）。SV-2 でサイドバーのビューの行の明暗の2枚を足した
    NEW_170,
    // 0.18.0 CU-1 で意図して変えた: Claude の要約の札と知らせ・控えのあるページの「···」・［Claude の変更を戻す］の窓の明暗の4枚を足した（取り直し待ち・まだ基準が無い）
    NEW_180,
    // 0.20.0 IM-3 で意図して変えた: メモの画像の行の明暗と見る画面の3枚を足した（取り直し待ち・まだ基準が無い）
    NEW_200,
    // 0.22.2 Task G で意図して変えた: カード「AI との連携（MCP）」の2つの行が登録済みの形と、ChatGPT（Codex）が無い形の2枚を足した（取り直し待ち・まだ基準が無い）
    NEW_222,
    // 0.22.3 Task G で意図して変えた: ［詳細設定］の「電池と省エネ」の1行まで送った形の明暗の2枚を足した（取り直し待ち・まだ基準が無い）
    NEW_223,
    // 0.22.3 BR-3 で意図して変えた: ［バグを報告する］の送っている間の1枚を足した（取り直し待ち・まだ基準が無い）
    NEW_BR,
    // 0.22.3 Task G2 で意図して変えた: エンジンの準備の4枚と［バグを報告する］の知らせの2枚を足した（取り直し待ち・まだ基準が無い）
    NEW_G2,
    // 0.22.3 Task AN で意図して変えた: 送れずファイルに書いた知らせを送れない知らせに替え、最後に送った報告の行の1枚を足した（取り直し待ち・まだ基準が無い）
    NEW_AN,
    // 計画 2026-12-25-type-asks（D241）で意図して変えた: 「聞くこと」の欄の4枚と「聞けなかった項目」の1枚を足した
    NEW_D241,
    // 計画 2026-12-28-type-checks（D252）で意図して変えた: ブレストの項目の1枚を足した
    NEW_D252,
    // 計画 2026-12-28-attendees（D253）で意図して変えた: 出席者の欄の4枚を足した
    NEW_D253,
    // 計画 2026-12-26-settings-info（D247）で意図して変えた: 行の ⓘ の1枚と、場所の欄が出る形の1枚を足した（取り直し待ち・まだ基準が無い）
    NEW_D247,
    // 計画 2026-12-29-claude-ext（D257）で意図して変えた: 拡張機能を入れるのを待つ形と、つながった形の2枚を足した
    NEW_D257,
    // ノートの画像（D264）と / メニューの格子（D265）で意図して変えた: 8 枚を足した
    NEW_D264));
  assert.deepStrictEqual(SH.SCREENS.filter((s) => s.page === 'overlay').map((s) => s.name), PS.screenNames());
  // 0.9.3 M-7 で意図して変えた: 会議の検出のパネル（page nudge）の5枚を録音バーのあと（いちばん後ろ）に足した
  assert.deepStrictEqual(SH.SCREENS.filter((s) => s.page === 'nudge').map((s) => s.name), M7_NUDGE_093);
  assert.deepStrictEqual(SH.SCREENS.slice(-M7_NUDGE_093.length).map((s) => s.name), M7_NUDGE_093, 'パネルの画面がいちばん後ろに無い');
  assert.ok(SH.SCREENS.findIndex((s) => s.page === 'overlay') > SH.SCREENS.map((s) => s.page).lastIndexOf('app'), '録音バーの画面が本体の画面の間にある');
  assert.strictEqual(new Set(SH.SCREENS.map((s) => s.name)).size, SH.SCREENS.length, '名前が重なっている');
  for (const s of SH.SCREENS) assert.ok(['app', 'overlay', 'nudge'].includes(s.page) && ['light', 'dark'].includes(s.theme), s.name);
  assert.deepStrictEqual(SH.SCREENS.filter((s) => s.zoom).map((s) => [s.name, s.zoom]), [['notes-page-zoom200-light', 2], ['settings-zoom200-dark', 2], ['live-banner-zoom200-dark', 2],
    ['settings-record-zoom200-light', 2], ['settings-info-zoom200-light', 2], ['live-late-zoom200-light', 2], ['live-ready-zoom200-light', 2],
    ['edit-types-zoom150-light', 1.5], ['edit-nested-zoom200-light', 2], ['edit-toolbar-zoom200-light', 2], ['sidebar-tree-zoom200-light', 2],   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の2枚を外した
    ['side-private-zoom200-light', 2], ['library-zoom200-light', 2], ['db-table-zoom200-light', 2],
    ['page-menu-claude-zoom200-light', 2], ['live-asks-zoom200-light', 2], ['live-attend-zoom200-light', 2],
    ['note-slash-zoom140-light', 1.4], ['note-slash-zoom200-light', 2]]);   // D241（計画 2026-12-25-type-asks）で意図して足した   // 0.18.0 Task G（前半）の直し（CR164）で意図して足した   // 0.9.2 I-4・0.9.4 S-8・0.13.0 RDY-3・ED-7・0.13.1 NE-4a・0.14.0 EB-5 直し・0.15.0 PL-3（全幅の拡大 200%）・0.15.1 PS-2（見出しの行）で意図して足した
  const live = SH.SCREENS.find((s) => s.name === 'live-light');
  const st = live.answers['koeApp.meetingStatus'];
  assert.ok(st.active && st.cloud && st.pauses.length === 1, '記録中の画面に一時停止の印か［PC の中だけ］が出ない');
});

// 第1d回 Task A-7（RL14・D17）: 録音中のページの2枚は状態の行（クラウド・最後の文字 12 秒前）を出し、帯の画面は同じ会議に帯 relay-down（B8）を入れた形。
// 帯の文は main の STT_BANNER の文（画面は文を作らない）。撮るときの時計は FIXED_NOW に止まるので「12 秒前」は揺れない
test('D17: 録音中のページの画面の答えに stt。live-banner-light は live-light と同じ会議に帯 relay-down（文は main の B8・ボタン無し）', { timeout: 5000 }, () => {
  const st = (n) => SH.SCREENS.find((s) => s.name === n).answers['koeApp.meetingStatus'];
  for (const n of ['live-light', 'live-dark']) assert.deepStrictEqual(st(n).stt, { route: 'cloud', lastTextAt: SH.FIXED_NOW - 12000, segSec: 15, problem: null }, n);
  const b = SH.SCREENS.find((s) => s.name === 'live-banner-light');
  assert.strictEqual(b.page, 'app');
  assert.strictEqual(b.theme, 'light');
  assert.ok(!b.zoom && !b.act && !b.focus);
  const bs = st('live-banner-light');
  assert.deepStrictEqual({ ...bs, stt: undefined }, { ...st('live-light'), stt: undefined }, '帯の画面の会議が live-light と違う');
  assert.strictEqual(bs.stt.route, 'local');
  assert.strictEqual(bs.stt.problem.code, 'relay-down');
  assert.strictEqual(bs.stt.problem.action, '');
  const B8 = 'NaTsu のサーバーにつながりません。この PC で文字起こしを続けていますが、精度が落ちます。録音はそのまま続けてください。';
  assert.strictEqual(bs.stt.problem.text, B8);
  assert.ok(read('src/main.js').includes(`'relay-down': () => '${B8}'`), '帯の文が main の STT_BANNER の B8 と違う');
});

// 0.9.4 S-8（計画 docs/plans/2026-10-22-094.md の「取り直す画面（決めた形）」）: 遅い会議の録音中のページ（live-light と同じ会議で、中継に落ちて PC の側になった形。
// 帯 kept-late・残した区間の「（文字起こし待ち: 会議の後で文字起こしします）」・一番下の「音声を残しています」）。文は main の文（画面は文を作らない）
test('0.9.4 S-8: live-late の3枚は同じ会議で帯 kept-late（文は main の STT_BANNER）と残した区間の文（main の SLOW_SEG_TEXT）と slow', { timeout: 5000 }, () => {
  const main = read('src/main.js');
  const late = SH.SCREENS.find((s) => s.name === 'live-late-light');
  assert.deepStrictEqual([late.page, late.theme, late.zoom, late.act], ['app', 'light', undefined, undefined]);
  for (const [n, theme, zoom] of [['live-late-dark', 'dark', undefined], ['live-late-zoom200-light', 'light', 2]]) {
    const s = SH.SCREENS.find((x) => x.name === n);
    assert.deepStrictEqual([s.page, s.theme, s.zoom], ['app', theme, zoom], n);
    assert.deepStrictEqual(s.answers, late.answers, `${n} の会議と帯が live-late-light と違う`);
  }
  const st = late.answers['koeApp.meetingStatus'];
  assert.deepStrictEqual([st.stt.route, st.stt.slow, st.stt.problem.code, st.stt.problem.action], ['local', true, 'kept-late', '']);
  const LATE = 'この PC の文字起こしが録音に追いつかないため、音声を残しています。会議が終わったら文字起こしします。録音はそのまま続けてください。';
  assert.strictEqual(st.stt.problem.text, LATE);
  assert.ok(main.includes(`: '${LATE}'),`), '帯の文が main の STT_BANNER の kept-late と違う');
  const SLOW = '（文字起こし待ち: 会議の後で文字起こしします）';
  assert.ok(main.includes(`const SLOW_SEG_TEXT = '${SLOW}';`));
  const kept = st.segments.filter((x) => x.failed);
  assert.ok(kept.length >= 1 && kept.every((x) => x.text === SLOW), JSON.stringify(st.segments));
  assert.ok(st.segments.some((x) => !x.failed && x.text), '文字になった区間も並べる');
  const live = SH.SCREENS.find((s) => s.name === 'live-light').answers['koeApp.meetingStatus'];
  const strip = (x) => ({ ...x, stt: undefined, segments: undefined });
  assert.deepStrictEqual(strip(st), strip(live), '会議が live-light と違う');
});

// 第1d回 Task A-13（あとの直し (b)）: 帯は注意の色（--danger）の枠と文字なので、暗い地と 200% の折り返しでも利用者に見てもらう。
// 2枚とも live-banner-light と同じ会議・同じ帯（B8）で、明暗と拡大だけが違う。
// 第1d回 G-4 で意図して変えた: 利用者が CI の新しい画像を見て OK と言ったので基準にした。取り直し待ちではなく、基準の PNG と比べる
// 0.9.0 B-1（BN1・D26）で意図して変えた: 帯の文を B8 の新しい文にしたので、帯の3枚を取り直し待ちにした（基準の PNG は 0.8.0 のまま残り、G-3 で取り直す）
// 0.9.0 G-3 で意図して変えた: 利用者が CI の新しい画像を見て OK と言ったので基準にした。取り直し待ちではなく、基準の PNG と比べる
test('あとの直し (b)・0.9.0 B-1・G-3: 撮る画面に live-banner-dark・live-banner-zoom200-dark があり、基準の PNG と比べる（取り直し待ちではない）。帯の画面は B8 の文', { timeout: 5000 }, () => {
  const B8 = 'NaTsu のサーバーにつながりません。この PC で文字起こしを続けていますが、精度が落ちます。録音はそのまま続けてください。';
  const light = SH.SCREENS.find((s) => s.name === 'live-banner-light');
  for (const [n, zoom] of [['live-banner-dark', undefined], ['live-banner-zoom200-dark', 2]]) {
    const s = SH.SCREENS.find((x) => x.name === n);
    assert.ok(s, `${n} が撮る画面に無い`);
    assert.strictEqual(s.page, 'app', n);
    assert.strictEqual(s.theme, 'dark', n);
    assert.strictEqual(s.zoom, zoom, n);
    assert.ok(!s.act && !s.focus && !s.event, n);
    assert.deepStrictEqual(s.answers, light.answers, `${n} の会議と帯が live-banner-light と違う`);
    assert.strictEqual(s.answers['koeApp.meetingStatus'].stt.problem.text, B8, n);
    // 0.9.3 M-0 で意図して変えた: 0.9.3 の計画の表（RETAKE_093）にあるときだけ取り直し待ちでよい（ボタン［オフラインモード］）
    // 0.9.3 で意図して変えた（版を 0.9.3 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.9.4 W-1 で意図して変えた: 0.9.4 の表（RETAKE_094）にあるときだけ取り直し待ちでよい（録音中のページの5つの点）
    // 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.10.0 SH-1 で意図して変えた: 0.10.0 の表（RETAKE_100）にあるときだけ取り直し待ちでよい（左の一覧の見本の題名）
    // 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.11.0 V-1 で意図して変えた: 0.11.0 の表（ADDED_110）にあるときだけ取り直し待ちでよい（録音中のページの種類の行と一言）
    // 0.11.0 で意図して変えた（版を 0.11.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.11.1 LG-4 で意図して変えた: 0.11.1 の表（ADDED_LOGO）にあるときだけ取り直し待ちでよい（サイドバーの頭のロゴ）
    // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    assert.ok(!SH.RETAKE.has(n) || ADDED_LOGO.includes(n), `${n} が取り直し待ちに残っている`);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} の基準が無い`);
  }
});

// 第1b回 Task C-2 で意図して変えた: 基準を取り直したので、検索の窓の画面は取り直し待ちではなく、基準の PNG と比べる（取り直し待ちが空であることは下の C-2 のテスト）
// 0.7.0 U-2 のレビューで名前を中身に合わせた（前の名前は「…取り直し待ちが残るなら録音バーのほかの全部（13）」。計画 ui07 の表の「取り直し待ちが残るなら 13」はこのテスト）
test('1b2 R-3・G12: 検索の窓の画面は窓を開く act を持ち、取り直し待ちに戻さない', { timeout: 5000 }, () => {
  const s = SH.SCREENS.find((x) => x.name === 'search-palette-light');
  assert.ok(s, '検索の窓の画面が撮る並びに無い');
  assert.match(s.act, /sideSearch/);
  // 0.7.0 U-2 で意図して変えた: 取り直し待ちは設定の3枚だけになった（下の U-2 のテスト。第1d回 A-4 でまた設定の3枚）。検索の窓は基準と比べる（取り直し待ちに戻さない）
  // 0.10.0 SH-1 で意図して変えた: 0.10.0 の表（RETAKE_100）にあるときだけ取り直し待ちでよい（結果の行の見本の題名）
  // 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.11.0 M-1 で意図して変えた: 0.11.0 の表（ADDED_110）にあるときだけ取り直し待ちでよい（窓の後ろのページの種類の名前）
  // 0.11.0 で意図して変えた（版を 0.11.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.11.1 LG-4 で意図して変えた: 0.11.1 の表（ADDED_LOGO）にあるときだけ取り直し待ちでよい（窓の後ろのサイドバーの頭のロゴ）
  // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  assert.ok(!SH.RETAKE.has('search-palette-light') || ADDED_LOGO.includes('search-palette-light'), '検索の窓の画面が取り直し待ちに戻った');
});

// 0.9.0 O-3 で意図して変えた: 録音バーは作り直した（D25）ので、O-3〜O-4 の間は録音バーの画面を取り直し待ちに入れてよい（G-3 で空にする）。
// 外した overlay-processing は撮る画面に無いので、取り直し待ちにも入れられない（下の「撮る画面に無い」）
test('F14: 取り直し待ち（RETAKE）の画面は違っても NG にしないが、撮る画面に無い名前は入れられず、揺れ・CSP・はみ出しは NG のまま', { timeout: 5000 }, () => {
  assert.ok(!SH.RETAKE.has('overlay-processing'), '外した録音バーの画面を取り直し待ちに入れた');
  for (const n of SH.RETAKE) assert.ok(SH.SCREENS.some((s) => s.name === n), `${n} は撮る画面に無い`);
  const cmp = [{ name: 'notes-page-light', status: 'diff', count: 9 }, { name: 'overlay-processing', status: 'same' }];
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake: new Set(['notes-page-light']) }), 0);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: [{ name: 'overlay-processing', status: 'diff', count: 1 }], retake: new Set(['notes-page-light']) }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake: new Set(['notes-page-light']), overflow: [{ name: 'notes-page-light', ok: false }] }), 1);
  // 揺れ・CSP の違反・撮れなかった画面・速さの NG は、取り直し待ちの画面でも NG（足した: 計画の目的の「RETAKE でも NG」の残り）
  const retake = new Set(['notes-page-light']);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake, flaky: ['notes-page-light'] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake, csp: ['app: Refused to execute inline script'] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake, errors: ['notes-page-light: 撮れなかった'] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake, perf: [{ name: 'open-2000-blocks', ms: 600, ok: false }] }), 1);
  // Tab の輪の NG は、取り直し待ちでない画面では NG（取り直し待ちの間は骨組みが変わる途中なので参考に出すだけ）
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp, retake, focus: [{ name: 'notes-page-light', ok: false }] }), 0);
  // 比べた結果は全部「同じ」にして、Tab の輪の NG だけで 1 になることを見る（違う画面が混ざると、輪を見なくても 1 になる）
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp.map((c) => ({ ...c, status: 'same' })), retake: new Set(), focus: [{ name: 'notes-page-light', ok: false }] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: cmp.map((c) => ({ ...c, status: 'same' })), focus: [{ name: 'notes-page-light', ok: true }], overflow: [{ name: 'notes-page-light', ok: true }] }), 0);
});

test('F11: 横のはみ出しの判定（scrollWidth が clientWidth を越える・右端が窓の外の要素がある）', { timeout: 5000 }, () => {
  assert.deepStrictEqual(SH.judgeOverflow({ sw: 560, cw: 560, offenders: [] }).ok, true);
  assert.deepStrictEqual(SH.judgeOverflow({ sw: 600, cw: 560, offenders: [] }).ok, false);
  assert.deepStrictEqual(SH.judgeOverflow({ sw: 560, cw: 560, offenders: ['button#pMore'] }).ok, false);
  assert.match(SH.OVERFLOW_PROBE, /scrollWidth/);
  assert.strictEqual(SH.judgeOverflow(null).ok, false, '計れなかったのを OK にした');
});

test('F11: はみ出しを集める文（OVERFLOW_PROBE）を偽の画面で走らせる — 窓の外へ出た要素だけを集め、祖先で切られた・隠れた要素は数えない', { timeout: 5000 }, () => {
  const vm = require('node:vm');
  const el = (tag, id, cls, rect, style = {}, parent = null) => ({ tagName: tag.toUpperCase(), id, className: cls, rect, style, parentElement: parent, getBoundingClientRect: () => rect });
  const body = el('body', '', '', { left: 0, right: 560, width: 560, height: 700 }, { overflowX: 'visible' });
  const scroller = el('div', 'tabbar', 'tabs', { left: 0, right: 560, width: 560, height: 30 }, { overflowX: 'auto' }, body);
  const inScroll = el('button', '', 'tab', { left: 500, right: 700, width: 200, height: 30 }, {}, scroller);   // 横に流れる帯の中（切られる）
  const out = el('button', 'pMore', '', { left: 520, right: 620, width: 100, height: 30 }, {}, body);       // 窓の外へ出た
  const hidden = el('div', 'x', '', { left: 0, right: 900, width: 900, height: 10 }, { visibility: 'hidden' }, body);
  const empty = el('span', '', '', { left: 0, right: 0, width: 0, height: 0 }, {}, body);
  const doc = { documentElement: { scrollWidth: 600, clientWidth: 560 }, body, querySelectorAll: () => [scroller, inScroll, out, hidden, empty] };
  const win = { innerWidth: 560, getComputedStyle: (e) => ({ overflowX: 'visible', visibility: 'visible', display: 'block', position: 'static', ...e.style }) };
  const r = vm.runInNewContext(SH.OVERFLOW_PROBE, { document: doc, window: win, getComputedStyle: win.getComputedStyle });
  assert.deepStrictEqual([r.sw, r.cw, Array.from(r.offenders)], [600, 560, ['button#pMore']]);
  assert.strictEqual(SH.judgeOverflow(r).ok, false);
});

test('F12: Tab の輪の判定（決めた id にフォーカスがあり、outline が none でない）', { timeout: 5000 }, () => {
  const s = SH.SCREENS.find((x) => x.focus);
  // 第1b回 載せ直し: B-2 でサイドバーの頭に［«］が入り、［● 記録開始］は Tab 3 回目（«→ 検索 → 記録開始）。下の「Tab を何回」のテストが今の順と照らす
  assert.deepStrictEqual([s.name, s.focus.tabs, s.focus.want], ['notes-page-light', 3, 'mtToggleBtn']);
  assert.deepStrictEqual(SH.SCREENS.filter((x) => x.focus).map((x) => x.name), ['notes-page-light']);
  assert.strictEqual(SH.judgeFocus({ id: 'mtToggleBtn', outline: 'solid' }, s.focus).ok, true);
  assert.strictEqual(SH.judgeFocus({ id: 'mtToggleBtn', outline: 'none' }, s.focus).ok, false);
  assert.strictEqual(SH.judgeFocus({ id: '', outline: 'none' }, s.focus).ok, false);
  assert.strictEqual(SH.judgeFocus({ id: 'tabBtnDictation', outline: 'solid' }, s.focus).ok, false);
  assert.strictEqual(SH.judgeFocus({ id: 'searchBox', outline: 'solid' }, s.focus).ok, false);
  assert.strictEqual(SH.judgeFocus(null, s.focus).ok, false);
});

test('F11: 拡大の画面は、撮る前に窓の中の幅が「窓の幅 ÷ 倍率」になっている（画面の外で描く窓で拡大が効いたか）', { timeout: 5000 }, () => {
  assert.strictEqual(SH.judgeZoom(560, 2).ok, true);
  assert.strictEqual(SH.judgeZoom(1120, 2).ok, false);
  assert.strictEqual(SH.judgeZoom(1120, 1).ok, true);
  assert.strictEqual(SH.judgeZoom(undefined, 2).ok, false);
});

test('G2: 画面ごとの答えの名前も、本物の preload.js にあるものだけ', { timeout: 5000 }, () => {
  const names = SH.apiNamesOf(read('src/preload.js'));
  for (const s of SH.SCREENS) for (const key of Object.keys(s.answers || {})) {
    const [bridge, fn] = key.replace(/:[^:]*$/, '').split('.');   // 0.16.0 DV-4 で意図して変えた: 「<橋>.<名前>:<最初の引数>」の答え（tools/shots/main.js）も名前は本物の preload.js にあるもの
    assert.ok(names[bridge] && names[bridge].includes(fn), `${s.name}: ${key}`);
  }
});

// 0.9.0 O-3 で意図して変えた: 第1a回の録音バーの基準（overlay-processing.png）は、録音バーを作り直した（D25）ので外した。新しい録音バーの基準は
// 利用者が CI の画像を見て OK と言った後に G-3 で置く（それまでは録音バーの画面は全部取り直し待ち）
// 0.9.0 G-3 で意図して変えた: 利用者が CI の録音バーの 81 枚（run 39496101442・artifact 12297628165 の .after.png）を見て OK と言ったので、バイトのまま
// 基準にした。どの録音バーの画面にも基準があり、取り直し待ちではない。基準の大きさは「main と同じ panelBounds の窓 × 拡大率」で（撮る道具の
// shotSizeFor・panelWindowFor）、ピルの太さは形の初めの太さ（PANEL_FIRST）+ 余白、明るい地と暗い地で同じ大きさ
test('G2・F14・RP9・G-3: 第1a回の録音バーの画面と基準は無い。録音バーの画面にはどれも基準があり、大きさは panelBounds の窓 × 拡大率で、地で変わらない', { timeout: 5000 }, () => {
  assert.ok(!SH.SCREENS.some((s) => s.name === 'overlay-processing'));
  assert.ok(!fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', 'overlay-processing.png')), '外した画面の基準が残っている');
  const byDesk = new Map();
  for (const s of SH.SCREENS.filter((x) => x.page === 'overlay')) {
    // 0.9.4 W-1 で意図して変えた: 0.9.4 の表（RETAKE_094）にあるときだけ取り直し待ちでよい（録音バーの5本の揺れ）
    // 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.11.1 LG-2 で意図して変えた: 0.11.1 の表（ADDED_LOGO）にあるときだけ取り直し待ちでよい（録音バーのロゴ）
    // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    assert.ok(!SH.RETAKE.has(s.name) || ADDED_LOGO.includes(s.name), `${s.name} が取り直し待ちに残っている`);
    const f = path.join(ROOT, 'test', 'shots', 'win32', `${s.name}.png`);
    assert.ok(fs.existsSync(f), `${s.name} の基準が無い`);
    const im = P.decodePng(fs.readFileSync(f));
    const k = s.scale || 1;
    const win = { width: Math.round(im.width / k), height: Math.round(im.height / k) };
    assert.deepStrictEqual(SH.shotSizeFor(win, k), { width: im.width, height: im.height }, `${s.name}: 窓 × 拡大率 ${k} の大きさでない`);
    assert.deepStrictEqual(SH.panelWindowFor({ w: win.width - 2 * lib.PANEL_PAD, h: win.height - 2 * lib.PANEL_PAD }, s.slot), win, `${s.name}: panelBounds の窓の大きさでない`);
    const thick = s.pill.form === 'v' ? [win.width, lib.PANEL_FIRST.v.w] : [win.height, lib.PANEL_FIRST.h.h];
    assert.strictEqual(thick[0], thick[1] + 2 * lib.PANEL_PAD, `${s.name}: ピルの太さが形の太さでない`);
    const key = `${s.pill.form}|${s.pill.state}|${k}|${s.pill.hover ? 'hover' : ''}`;
    if (byDesk.has(key)) assert.deepStrictEqual([im.width, im.height], byDesk.get(key), `${s.name}: 明るい地と暗い地で大きさが違う`);
    else byDesk.set(key, [im.width, im.height]);
  }
});

// 0.7.0 U-2 で意図して変えた: 今の版は 0.6.0。取り直し待ち（設定の3枚）が残る間は 0.7.0 に上げさせない（利用者が新しい画像を見る前に出さない）。
// 第1d回 A-4 で意図して変えた: 今の版は 0.7.0。取り直し待ち（設定の3枚。A-7 で録音中のページの3枚も）が残る間は 0.8.0 に上げさせない
// （G-2 で版を上げる前に、利用者が CI の新しい画像を見て OK と言い、基準にして空に戻す）
// 第1d回 G-4 で意図して変えた: 利用者が8枚を OK と言ったので取り直し待ちを空にし、版を 0.8.0 にした。次の版も、取り直し待ちが残る間は 0.8.0 のまま
// 0.9.0 G-3 で意図して変えた: 利用者が取り直しの画像を OK と言ったので取り直し待ちを空にし、版を 0.9.0 にした。次の版も、取り直し待ちが残る間は 0.9.0 のまま
// 0.9.1 で意図して変えた: 利用者が取り直しの 12 枚を OK と言ったので取り直し待ちを空にし、版を 0.9.1 にした。次の版も、取り直し待ちが残る間は 0.9.1 のまま
// 0.9.2 で意図して変えた: 利用者が取り直しの 16 枚を OK と言ったので取り直し待ちを空にし、版を 0.9.2 にした。次の版も、取り直し待ちが残る間は 0.9.2 のまま
// 0.9.3 で意図して変えた: 持ち主が取り直しの 36 枚を OK と言ったので取り直し待ちを空にし、版を 0.9.3 にした。次の版も、取り直し待ちが残る間は 0.9.3 のまま
// 0.9.4 で意図して変えた: 持ち主が取り直しの見比べを OK と言ったので取り直し待ちを空にし、版を 0.9.4 にした。次の版も、取り直し待ちが残る間は 0.9.4 のまま
// 0.10.0 で意図して変えた: 持ち主が取り直しの見比べ（46 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.10.0 にした。次の版も、取り直し待ちが残る間は 0.10.0 のまま
// 0.10.1 で意図して変えた: 持ち主が取り直しの画像（1 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.10.1 にした。次の版も、取り直し待ちが残る間は 0.10.1 のまま
// 0.11.0 で意図して変えた: 持ち主が取り直しの見比べ（37 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.11.0 にした。次の版も、取り直し待ちが残る間は 0.11.0 のまま
// 0.11.1 で意図して変えた: 持ち主がロゴの見比べ（139 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.11.1 にした。次の版も、取り直し待ちが残る間は 0.11.1 のまま
// 0.12.0 で意図して変えた: 持ち主が取り直しの見比べ（14 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.12.0 にした。次の版も、取り直し待ちが残る間は 0.12.0 のまま
// 0.12.1 で意図して変えた: 持ち主が取り直しの見比べ（10 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.12.1 にした。次の版も、取り直し待ちが残る間は 0.12.1 のまま
// 0.13.0 で意図して変えた: 持ち主が取り直しの見比べ（21 枚）を「この見た目でよい」と言ったので取り直し待ちを空にし、版を 0.13.0 にした。次の版も、取り直し待ちが残る間は 0.13.0 のまま
// 0.13.1 で意図して変えた: 持ち主が取り直しの見比べ（9 枚）を「OK（版を 0.13.1 に上げてよい）」と言ったので取り直し待ちを空にし、版を 0.13.1 にした。次の版も、取り直し待ちが残る間は 0.13.1 のまま
// 0.13.2 で意図して変えた: 持ち主が取り直しの見比べ（8 枚）を「この見た目でよい（おすすめ）」と言ったので取り直し待ちを空にし、版を 0.13.2 にした。次の版も、取り直し待ちが残る間は 0.13.2 のまま
// 0.14.0 で意図して変えた: 持ち主が取り直しの見比べ（32 枚）を「この見た目でよい（おすすめ）」と言ったので取り直し待ちを空にし、版を 0.14.0 にした。次の版も、取り直し待ちが残る間は 0.14.0 のまま
// 0.15.0 で意図して変えた: 持ち主が取り直しの見比べ（27 枚）を「0.15.0の画面はこの見た目でよいです」と言ったので取り直し待ちを空にし、版を 0.15.0 にした。次の版も、取り直し待ちが残る間は 0.15.0 のまま
// 0.15.1 で意図して変えた: 持ち主が取り直しの見比べ（116 枚）を「この見た目でよい（おすすめ）」と言ったので取り直し待ちを空にし、版を 0.15.1 にした。次の版も、取り直し待ちが残る間は 0.15.1 のまま
// 0.16.0 で意図して変えた: 持ち主が取り直しの見比べ（24 枚）を「OK」と言ったので取り直し待ちを空にし、版を 0.16.0 にした。次の版も、取り直し待ちが残る間は 0.16.0 のまま
// 0.17.0 で意図して変えた: 持ち主が取り直しの見比べ（19 枚）を「画面 OK（おすすめ）」と言い、ほかの 127 枚は機械の確かめで見たので取り直し待ちを空にし、版を 0.17.0 にした。次の版も、取り直し待ちが残る間は 0.17.0 のまま
// 0.18.0 で意図して変えた: 持ち主が取り直しの見比べ（18 組）と CHANGELOG の字を「この見た目と字でよい（おすすめ）」と言い、ほかの画面は機械の確かめで見たので取り直し待ちを空にし、版を 0.18.0 にした。次の版も、取り直し待ちが残る間は 0.18.0 のまま
// 0.17.1 で意図して変えた: 撮る画面は変わらず取り直し待ちは無いまま（計画 docs/plans/2026-11-18-171.md の「取り直す画面」）、版を 0.17.1 にした。次の版も、取り直し待ちが残る間は 0.17.1 のまま
// 0.18.1 で意図して変えた: 撮る画面は変わらず取り直し待ちは無いまま（計画 docs/plans/2026-11-25-181.md の「取り直す画面」。CI run 45942115427 の electron-smoke で 245 枚とも基準と同じ）、
// 版を 0.18.1 にした。次の版も、取り直し待ちが残る間は 0.18.1 のまま
// 0.18.2 で意図して変えた: 撮る画面は変わらず取り直し待ちは無いまま（計画 docs/plans/2026-11-28-182.md の「取り直す画面」。CI run 46115550128 の electron-smoke で 245 枚とも基準と同じ）、
// 版を 0.18.2 にした。次の版も、取り直し待ちが残る間は 0.18.2 のまま
// 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の Task G・CR44）で意図して変えた: 版を 0.19.0 にした。取り直し待ちは 0.19.0 の撮る画面の全部（RETAKE_190。EL-3 の機械の確かめで
// 違ったのは settings-info-stt-dark の1枚）で、基準にするのは持ち主の OK の後（計画の「取り直す画面（RETAKE）」の 4。下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_190 と
// ちょうど同じなら 0.19.0 を許す（ほかの取り直し待ちが混じれば赤）。取り直し待ちを空にする commit で、この許しを外して「取り直し待ちが残る間は 0.19.0 のまま」に戻す
// 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ190-21・CR44・CR50）: 持ち主が字と画面を「この字と画面でよい（おすすめ）」と言い、ほかの画面は機械の確かめで
// 見たので取り直し待ちを空にし、0.19.0 の許し（CR44）を外した。次の版も、取り直し待ちが残る間は 0.19.0 のまま
// 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の Task G）で意図して変えた: 版を 0.20.0 にした。取り直し待ちは 0.20.0 の画面（RETAKE_200: 足した3枚と設定の吹き出しの1枚）で、
// 基準にするのは持ち主の OK の後（下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_200 とちょうど同じなら 0.20.0 を許す（ほかの取り直し待ちが混じれば赤）。
// 取り直し待ちを空にする commit で、この許しの枝を外して「取り直し待ちが残る間は 0.20.0 のまま」に戻す
// 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ200-15・Task G-R2）: 持ち主が字と画面に OK と言ったので取り直し待ちを空にし、0.20.0 の許しの枝を外した。
// 次の版も、取り直し待ちが残る間は 0.20.0 のまま
// 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の EA-2）で意図して変えた: 版を 0.21.0 にした。取り直し待ちは 0.21.0 の画面（RETAKE_210: ローカル AI の欄の1枚）で、
// 基準にするのは持ち主の OK の後（下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_210 とちょうど同じなら 0.21.0 を許す（ほかの取り直し待ちが混じれば赤）。
// 取り直し待ちを空にする commit で、この許しの枝を外して「取り直し待ちが残る間は 0.21.0 のまま」に戻す
// 0.21.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQEA-9・AQEA-10）: 取り直し待ちを空にし、0.21.0 の許しの枝を外した。次の版も、取り直し待ちが残る間は 0.21.0 のまま
// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md のタスク 6）で意図して変えた: 版を 0.22.0 にした。取り直し待ちは 0.22.0 の画面（RETAKE_220: アプリの画面の全部）で、
// 基準にするのは持ち主の OK の後（下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_220 とちょうど同じなら 0.22.0 を許す（ほかの取り直し待ちが混じれば赤）。
// 取り直し待ちを空にする commit で、この許しの枝を外して「取り直し待ちが残る間は 0.22.0 のまま」に戻す（下の F14・CR49 にも 0.22.0 を足す）
// 0.22.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「OK（おすすめ）」・「この形でよい（おすすめ）」・「このままでよい（おすすめ）」）: 取り直し待ちを空にし、0.22.0 の許しの枝を外した。次の版も、取り直し待ちが残る間は 0.22.0 のまま
// 0.22.1 Task G（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3・「取り直す画面（RETAKE）」）で意図して変えた: 撮る画面は変わらず取り直し待ちは無いまま（足した字は窓を待つ間・
// PowerShell 7 が無いときに［ChatGPT（Codex）を入れる］を押した後だけに出る。撮る画面は窓を開かず、Codex を選んだ設定の画面も無い）、版を 0.22.1 にした。次の版も、取り直し待ちが残る間は 0.22.1 のまま
// 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G）で意図して変えた: 版を 0.22.2 にした。取り直し待ちは 0.22.2 の画面（RETAKE_222）で、
// 基準にするのは持ち主の OK の後（下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_222 とちょうど同じなら 0.22.2 を許す（ほかの取り直し待ちが混じれば赤）。
// 取り直し待ちを空にする commit で、この許しの枝を外して「取り直し待ちが残る間は 0.22.2 のまま」に戻す（下の F14・CR49 にも 0.22.2 を足す）
// 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「この画面でよい（おすすめ）」（2026-12-12））: 取り直し待ちを空にし、0.22.2 の許しの枝を外した。次の版も、取り直し待ちが残る間は 0.22.2 のまま
// 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: 版を 0.22.3 にした。取り直し待ちは 0.22.3 の画面（RETAKE_223）で、
// 基準にするのは持ち主の OK の後（下書きの通しの前）。その間だけ、取り直し待ちが RETAKE_223 とちょうど同じなら 0.22.3 を許す（ほかの取り直し待ちが混じれば赤）。
// 取り直し待ちを空にする commit で、この許しの枝を外して「取り直し待ちが残る間は 0.22.3 のまま」に戻す（下の F14・CR49 にも 0.22.3 を足す）
// 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: 取り直し待ちを空にし、0.22.3 の許しの枝を外した。次の版も、取り直し待ちが残る間は 0.22.3 のまま
test('F14: 取り直し待ちが残っている間は、版を上げられない（取り直し待ちのまま次の版を出さない）', { timeout: 5000 }, () => {
  if (SH.RETAKE.size) assert.strictEqual(JSON.parse(read('package.json')).version, '0.22.16', `取り直し待ち ${[...SH.RETAKE].join(',')} を残したまま版を上げた`);
});
// Task G の後の点検（2026-11-30。計画 docs/plans/2026-11-28-190.md の「別のモデルの点検（Task G の後、2026-11-30）」の TG2・CR49）: 上の F14 の 0.19.0 の許し（CR44）は、
// 取り直し待ちが撮る画面の全部の間だけのもの。基準にして RETAKE を空にする commit で許しの枝を外し忘れると、次に全部を取り直し待ちにしたときに
// 0.19.0 のまま黙って通る。取り直し待ちが空なら、許しの枝が残っていないことを見る（残っている間は、枝が今の形で読めることを見る。この見張りが空回りしないように）
// 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ190-21・CR50）: 許しの枝を外したので、取り直し待ちの有無に依らず枝が無いことを見る（次の版で取り直し待ちを
// 入れても、0.19.0 の許しは戻さない）。見張りが空回りしないよう、読みの形が外した枝の字（REMOVED）に当たることも見る
// 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ200-15・Task G-R2）: 0.20.0 の許しの枝も外したので、同じ形で 0.20.0 の枝も残っていないことを見る
// 0.21.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQEA-9・AQEA-10）: 0.21.0 の許しの枝も外したので、同じ形で 0.21.0 の枝も残っていないことを見る
// 0.22.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「OK（おすすめ）」・「この形でよい（おすすめ）」・「このままでよい（おすすめ）」）: 0.22.0 の許しの枝も外したので、同じ形で 0.22.0 の枝も残っていないことを見る
// 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「この画面でよい（おすすめ）」（2026-12-12））: 0.22.2 の許しの枝も外したので、同じ形で 0.22.2 の枝も残っていないことを見る
// 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: 0.22.3 の許しの枝も外したので、同じ形で 0.22.3 の枝も残っていないことを見る
test('F14・CR49: F14 の 0.19.0・0.20.0・0.21.0・0.22.0・0.22.2・0.22.3 の許しの枝（CR44・Task G-R2）は、取り直し待ちを空にした commit で外し、残っていない', { timeout: 5000 }, () => {
  const src = read('test/shots.test.js');
  for (const v of ['0.19.0', '0.20.0', '0.21.0', '0.22.0', '0.22.2', '0.22.3']) {
    const branch = new RegExp(`^ {2}if \\(v === '${v.replace(/\./g, '\\.')}'\\) \\{$`, 'm');
    const REMOVED = ['  if (v === ', `'${v}'`, ') {'].join('');   // 外した枝の行（ファイルの中で行そのものにならないよう、つないで作る）
    assert.ok(branch.test(REMOVED), `見張りの読みが、外した F14 の ${v} の許しの枝の字に当たらない（形を変えたら、この見張りも直す）`);
    assert.ok(!branch.test(src), `F14 の ${v} の許しの枝が残っている（取り直し待ちを空にする commit で外す）`);
  }
});

test('tools/shots/main.js は画面ごとの答え・拡大・はみ出し・Tab を使う', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  for (const s of ['s.answers', 'setZoomFactor(', 'SH.OVERFLOW_PROBE', 'sendInputEvent(', 'SH.RETAKE']) assert.ok(m.includes(s), s);
  // つなぎ方そのもの: はみ出し・Tab の輪を終わりの答えに渡す、はみ出しは app の画面で見る、拡大の NG は errors に入れる、拡大と答えを本当に使う
  // 0.9.0 O-3（F11）で意図して変えた: 終わりの答えに録音バーの余白（panel）も渡す
  for (const s of [
    'retake: SH.RETAKE, overflow, focus, panel })',
    'if (!z.ok) errors.push(',
    'wc.setZoomFactor(zoom)',
    '...JSON.parse(JSON.stringify(s.answers || {}))',
  ]) assert.ok(m.includes(s), s);
  assert.match(m, /if \(s\.page === 'app'\) \{\s*const j = SH\.judgeOverflow\(await within\(o\.wc\.executeJavaScript\(SH\.OVERFLOW_PROBE\)/, 'はみ出しを app の画面で見ていない');
});

test('G2: 偽の橋の名前は、本物の preload.js から取ったものと同じ（simrun と同じ結果）。見本の答えは、その名前のものだけ', { timeout: 5000 }, () => {
  const src = read('src/preload.js');
  assert.deepStrictEqual(SH.apiNamesOf(src), preloadApis(src));
  const names = SH.apiNamesOf(src);
  for (const key of Object.keys(SH.fixtures())) {
    const [bridge, fn] = key.split('.');
    assert.ok(names[bridge] && names[bridge].includes(fn), key);
  }
  const fx = JSON.stringify(SH.fixtures());
  assert.ok(!/\d{4}-\d\d-\d\d/.test(fx) || /2026-10-01/.test(fx), '見本の日付は決まった過去の日にする');
});

test('G2・F9: 比べる — 基準が無い・大きさが違う・1画素違う・同じ、を分け、違えば前・後・差分の PNG を書く', { timeout: 5000 }, (t) => {
  const base = tmp(t, 'base');
  const out = tmp(t, 'out');
  const same = img(4, 3);
  const one = img(4, 3);
  one.data[0] = 0;   // 左上の1画素の赤だけ違う
  fs.writeFileSync(path.join(base, 'b.png'), P.encodePng(same));
  fs.writeFileSync(path.join(base, 'c.png'), P.encodePng(same));
  fs.writeFileSync(path.join(base, 'd.png'), P.encodePng(img(5, 3)));
  const r = SH.compareAll({ baseDir: base, outDir: out, shots: { a: same, b: one, c: same, d: same }, png: P, fs });
  assert.deepStrictEqual(r.map((x) => [x.name, x.status]), [['a', 'missing'], ['b', 'diff'], ['c', 'same'], ['d', 'size']]);
  assert.strictEqual(r[1].count, 1);
  for (const f of ['a.after.png', 'b.before.png', 'b.after.png', 'b.diff.png', 'd.before.png', 'd.after.png', 'd.diff.png']) assert.ok(fs.existsSync(path.join(out, f)), f);
  assert.ok(!fs.existsSync(path.join(out, 'c.after.png')), '同じ画面の画像まで書いた');
  assert.strictEqual(SH.exitCodeOf({ compare: r }), 1);
  assert.strictEqual(SH.exitCodeOf({ compare: r.filter((x) => x.status === 'same') }), 0);
});

test('F9: 同じ画面を2回撮って違えば「揺れる」で NG。揺れ・CSP の違反・速さの NG があれば終了コードは 1', { timeout: 5000 }, () => {
  const a = img(2, 2);
  const b = img(2, 2);
  b.data[5] = 9;
  assert.deepStrictEqual(SH.judgePair(a, img(2, 2), P).ok, true);
  assert.deepStrictEqual(SH.judgePair(a, b, P).ok, false);
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], flaky: ['x'] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], csp: ['Refused to execute inline script'] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], perf: [{ name: 'open-2000-blocks', ms: 600, ok: false }] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'] }), 0);
  assert.strictEqual(SH.exitCodeOf({ shots: [] }), 1, '1枚も撮れていないのに 0');
  // 撮れなかった画面（errors）があれば、残りが撮れていても・残りが基準と全部同じでも 1（「比べる物が無いのに緑」にしない）
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], errors: ['y: 撮れなかった'] }), 1, '撮れなかった画面を見ていない');
  assert.strictEqual(SH.exitCodeOf({ compare: [{ name: 'a', status: 'same' }], errors: ['b: 比べる画像が無い'] }), 1, '比べられなかった画面を見ていない');
});

test('F6: CSP に断られた行を見分ける（自分のインラインの script が止まると画面が真っ白になる）', { timeout: 5000 }, () => {
  assert.strictEqual(SH.cspViolation(3, "Refused to execute inline script because it violates the following Content Security Policy directive: \"script-src 'sha256-x'\"."), true);
  assert.strictEqual(SH.cspViolation(2, 'Electron Security Warning (Insecure Content-Security-Policy)'), false);
  assert.strictEqual(SH.cspViolation(3, 'Uncaught TypeError: x'), false);
  // Electron 44.9.0（Chromium 152）が実際に出す形（作業環境の xvfb で、差し込んだ script を止めたときの行）。「Refused to」で始まらない
  // 0.19.0 EL-3（F271・CR35）: Electron 45.5.0（Chromium 156.0.8078.109）も同じ形の行を出す（作業環境の xvfb で確かめた。level は 'error'）
  assert.strictEqual(SH.cspViolation('error', "Executing inline script violates the following Content Security Policy directive 'script-src 'sha256-x''. Either the 'unsafe-inline' keyword, a hash ('sha256-y'), or a nonce ('nonce-...') is required to enable inline execution. The action has been blocked."), true);
});

test('F9: 撮る画面は時計・時間帯・アニメーションを止めて撮る（基準を取った次の日に「N日超過」が変わって赤にならない）', { timeout: 5000 }, () => {
  assert.strictEqual(new Date(SH.FIXED_NOW).toISOString(), '2026-10-18T00:00:00.000Z');
  assert.strictEqual(SH.TIME_ZONE, 'Asia/Tokyo');
  assert.match(SH.FREEZE_CSS, /transition:none!important/);
  assert.match(SH.FREEZE_CSS, /animation:none!important/);
  const pre = read('tools/shots/preload.js');
  assert.ok(pre.includes('contextBridge.executeInMainWorld(') && pre.includes('static now()'), '画面の時計を止めていない');
  const m = read('tools/shots/main.js');
  assert.ok(m.includes("'Emulation.setTimezoneOverride'") && m.includes('insertCSS('), '時間帯かアニメーションを止めていない');
  const fx = JSON.stringify(SH.fixtures());
  for (const d of fx.match(/\d{4}-\d\d-\d\d/g) || []) assert.ok(d < '2026-10-18', `見本の日付 ${d} が止めた時計より後`);
});

// preload.js の executeInMainWorld に渡す func の矢印関数を、func: から括弧を数えて取り出す（見本の文字列に括弧は無い）
function preloadFuncSource() {
  const pre = read('tools/shots/preload.js');
  const start = pre.indexOf('func:');
  assert.ok(start >= 0, 'preload.js に func: が無い');
  const from = pre.indexOf('(', start);
  const open = pre.indexOf('{', pre.indexOf('=>', from));
  let depth = 0;
  for (let i = open; i < pre.length; i++) {
    if (pre[i] === '{') depth++;
    else if (pre[i] === '}' && --depth === 0) return pre.slice(from, i + 1);
  }
  throw new Error('func: の括弧が閉じていない');
}

test('F9: preload の時計の止め方を本当に走らせる — 画面の Date が FIXED_NOW を返し、日付を渡した Date は変えない。機器の名前は見本', { timeout: 5000 }, async () => {
  const vm = require('node:vm');
  const md = { enumerateDevices: () => Promise.resolve([{ kind: 'audioinput', label: '本物のマイク' }]), getUserMedia: () => Promise.reject(new Error('本物')) };
  const w = { navigator: { mediaDevices: md } };
  vm.runInNewContext(`(${preloadFuncSource()})`, { window: w, navigator: w.navigator })(SH.FIXED_NOW);
  assert.strictEqual(typeof w.Date, 'function', '止めた Date を画面の世界に入れていない');
  assert.strictEqual(new w.Date().getTime(), SH.FIXED_NOW);
  assert.strictEqual(w.Date.now(), SH.FIXED_NOW);
  assert.strictEqual(new w.Date('2026-10-01T00:00:00.000Z').toISOString(), '2026-10-01T00:00:00.000Z');
  const list = await md.enumerateDevices();
  assert.deepStrictEqual(Array.from(list, (d) => d.label), [  // 画面の世界の配列なので、こちらの配列に写して比べる
    '既定 - マイク（見本）', 'マイク（見本）', '既定 - スピーカー（見本）']);
  assert.strictEqual((await md.getUserMedia({ audio: true })).getTracks().length, 0);
});

test('F9: 基準との比べは色の差 2 までを同じとみなす（CI の機械ごとの1段の差）。3 以上は違いとして数える。揺れの確かめは差を許さない', { timeout: 5000 }, (t) => {
  const base = tmp(t, 'tol');
  const out = tmp(t, 'tolout');
  fs.writeFileSync(path.join(base, 'a.png'), P.encodePng(img(2, 2)));
  fs.writeFileSync(path.join(base, 'b.png'), P.encodePng(img(2, 2)));
  const near = img(2, 2); near.data[0] = 253;
  const far = img(2, 2); far.data[0] = 252;
  const r = SH.compareAll({ baseDir: base, outDir: out, shots: { a: near, b: far }, png: P, fs });
  assert.deepStrictEqual(r.map((x) => [x.name, x.status]), [['a', 'same'], ['b', 'diff']]);
  assert.strictEqual(SH.TOLERANCE, 2);
  assert.strictEqual(SH.judgePair(img(2, 2), near, P).ok, false, '揺れの確かめが差を許した');
});

test('PERF: 2,000 ブロックのページと 1万行の文字起こしを開くのは 0.5 秒まで（3回の中央値）', { timeout: 5000 }, () => {
  assert.deepStrictEqual(SH.PERF, [{ name: 'open-2000-blocks', budgetMs: 500 }]);
  assert.strictEqual(SH.median([900, 410, 420]), 420);
  assert.deepStrictEqual(SH.judgePerf([{ name: 'open-2000-blocks', ms: 420 }]).map((x) => x.ok), [true]);
  assert.deepStrictEqual(SH.judgePerf([{ name: 'open-2000-blocks', ms: 501 }]).map((x) => x.ok), [false]);
  const big = SH.bigPage();
  assert.strictEqual(big.page.blocks.length, 2000);
  assert.strictEqual(big.segments.length, 10000);
});

// ---- 長い一覧の捲り（計画 docs/plans/2026-12-27-list-jump.md・D251）
test('SCROLL: 端への飛び・行のずれ・合計の違い・画面が位置を書いたこと・読めなかったことを NG にし、終了コードを 1 にする', { timeout: 5000 }, () => {
  const steps = (c, f = (x) => x) => c.turns.flatMap(([d, n]) => Array.from({ length: n }, () => ({ sent: d, moved: d, drift: 0 }))).map(f);
  const run = (f, writes = 0) => SH.judgeScroll(SH.SCROLL.map((c) => ({ name: c.name, steps: steps(c, f), writes })));
  assert.deepStrictEqual(SH.SCROLL.map((c) => [c.name, c.wrap]), [['scroll-even', false], ['scroll-wrap', true]]);
  assert.deepStrictEqual(run().map((r) => r.ok), [true, true]);
  assert.deepStrictEqual(run((s, i) => (i === 19 ? { ...s, moved: s.sent * 22 } : s)).map((r) => r.ok), [false, false], '飛びを見ていない');
  assert.deepStrictEqual(run((s, i) => (i === 5 ? { ...s, drift: 2 } : s)).map((r) => r.ok), [true, true]);
  assert.deepStrictEqual(run((s, i) => (i === 5 ? { ...s, drift: -2.1 } : s)).map((r) => r.ok), [false, false], 'ずれを見ていない');
  assert.deepStrictEqual(run((s, i) => (i === 5 ? { ...s, drift: null } : s)).map((r) => r.ok), [false, false], '消えた行を見ていない');
  assert.deepStrictEqual(run((s) => ({ ...s, moved: 0 })).map((r) => r.ok), [false, true], '動いていないのに OK（揃った表は合計も見る）');
  assert.deepStrictEqual(run((s) => s, 1).map((r) => r.ok), [false, true], '揃った表で画面が位置を書いたのを見ていない（折り返した表は書いてよい）');
  assert.deepStrictEqual(run((s, i) => (i === 7 ? { ...s, waits: 3 } : s)).map((r) => r.ok), [false, false], '読む前の行だけを見て OK にした');
  assert.deepStrictEqual(SH.judgeScroll([]).map((r) => r.ok), [false, false], '読めなかったのに OK');
  assert.deepStrictEqual(SH.judgeScroll([{ name: 'scroll-even', steps: steps(SH.SCROLL[0]).slice(1), writes: 0 }]).map((r) => r.ok), [false, false], '回数が足りないのに OK');
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], scroll: [{ name: 'scroll-even', ok: false }] }), 1);
  assert.strictEqual(SH.exitCodeOf({ shots: ['x'], scroll: [{ name: 'scroll-even', ok: true }] }), 0);
});

test('SCROLL: 1回ごとの動きは、真ん中の行の動きと送った量の差で読む。見本は 547 行で、頼まれた窓だけを返す', { timeout: 5000 }, async () => {
  const at = (top, rows) => ({ top, rows, mid: Object.keys(rows)[0] });
  assert.deepStrictEqual(SH.scrollSteps([at(0, { 9: 300 }), at(100, { 9: 200 }), at(300, { 40: 10 })], [100, 100]),
    [{ sent: 100, waits: 0, moved: 100, drift: 0 }, { sent: 100, waits: 0, moved: 200, drift: null }]);
  for (const wrap of [false, true]) {
    const a = SH.scrollAnswers(wrap);
    assert.deepStrictEqual(a['koeApp.dbGet'].views[0].props.map((p) => p.wrap), a['koeApp.dbGet'].cols.map(() => wrap));
    const r = await a['koeApp.dbView']('pm0', 'v1', 500, 100);
    assert.deepStrictEqual([r.total, r.shown, r.rows.length, r.rows[0].id], [547, 547, 47, 'sr500']);
  }
  const m = read('tools/shots/main.js');
  assert.ok(m.includes("sendInputEvent({ type: 'mouseWheel'"), '本物のホイールを送っていない');
  assert.ok(m.includes('errors, scroll, retake: SH.RETAKE'), '捲りの NG を終了コードに渡していない');
});

test('ci.yml の electron-smoke: 小さなアプリの後に画面を撮り、撮った画像をいつも artifact に上げる', { timeout: 5000 }, () => {
  const st = stepsOf(jobsOf(read('.github/workflows/ci.yml'))['electron-smoke']);
  const iSmoke = st.findIndex((s) => /electron\.exe tools\/electron-smoke$/m.test(s));
  const iShots = st.findIndex((s) => /node_modules\/electron\/dist\/electron\.exe tools\/shots (--compare test\/shots\/win32 )?--out "\$RUNNER_TEMP\/shots"/.test(s));
  const iUp = st.findIndex((s) => /uses: actions\/upload-artifact@v4/.test(s));
  assert.ok(iSmoke >= 0 && iShots > iSmoke && iUp > iShots, `${iSmoke},${iShots},${iUp}`);
  assert.match(st[iUp], /^\s*if: always\(\)$/m);
  assert.match(st[iUp], /path: \$\{\{ runner\.temp \}\}\/shots/);
});

test('tools/shots/main.js は electron を boot() の中だけで読む（npm test が require しても本体を落としにいかない。第0c回 C6）', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  assert.ok(m.includes("if (process.versions.electron && process.type === 'browser') boot();"));
  assert.ok(!/^const .*require\('electron'\)/m.test(m));
  assert.ok(m.includes("require('../../src/security')") && m.includes('security.install('));
  assert.ok(m.includes("require('../png')") && !m.includes('toBitmap('), 'PNG は自作の部品で読む（toBitmap の並びは版ごとに変わる）');
});

test('G2: 作業域より大きい窓が作るときに縮められても（Windows の CI の画面は 1024x768）、撮る前に決めた大きさへ戻す', { timeout: 5000 }, () => {
  const fake = (w, h) => {
    const calls = [];
    return { calls, getContentSize: () => [w, h], setContentSize: (...a) => { calls.push(a); } };
  };
  const shrunk = fake(1024, 720);
  assert.strictEqual(SH.ensureContentSize(shrunk, SH.SIZE), true);
  assert.deepStrictEqual(shrunk.calls, [[SH.SIZE.width, SH.SIZE.height]]);
  const right = fake(SH.OVERLAY_SIZE.width, SH.OVERLAY_SIZE.height);
  assert.strictEqual(SH.ensureContentSize(right, SH.OVERLAY_SIZE), false);
  assert.deepStrictEqual(right.calls, []);
  // main は窓を作った直後（ページを開く前）に呼ぶ
  const m = read('tools/shots/main.js');
  const made = m.indexOf('new BrowserWindow(');
  const fix = m.indexOf('SH.ensureContentSize(win, size)');
  assert.ok(made >= 0 && fix > made && fix < m.indexOf("wc.loadURL('about:blank')"), '窓を作った直後に大きさを決め直していない');
});

// 第1b回 Task C-2（G2・F14）: C-1 で緩めた確かめを元の「全部ある」に戻した（第1b2回の検索の窓 search-palette-light も、もう取り直し待ちの新しい画面ではない）。
// 13 枚は Windows の CI（run 39150265077・c823b81）が撮った画像。利用者が 2026-10-19 に見て OK と言った
// 0.7.0 U-2（設計書 D8）で意図して変えた: 設定のいちばん上に「外観」を足し、「オンライン」のカードを D5 の形にしたので、設定の3枚を取り直し待ちにした。
// 利用者が 2026-10-19 に CI の新しい3枚（run 39243734668・artifact 12183195820）を見て OK と言ったので、その画像を基準にして取り直し待ちを空に戻した（第1b回 C-2 と同じ手順）
// 第1d回 A-4（RL10・F11）で意図して変えた: 設定の2つ目に「アカウント」のカードを足し、「オンライン」のカードの説明を替えて［詳細設定（管理者用）］を
// 消したので、設定の3枚を取り直し待ちにした（計画の「意図して変えるもの」の RETAKE の行）。CI は「取り直し待ち」と出して NG にしない。
// 利用者が CI の新しい3枚を見て OK と言ったら、その画像を基準にして取り直し待ちを空に戻す（0.8.0 を出す前。上の版のテスト）
// 第1d回 A-7（RL14・D17）で意図して変えた: 録音中のページに文字起こしの状態の行と帯を足したので、録音中のページの2枚（live-light・live-dark）と、
// 足した帯の画面（live-banner-light）を取り直し待ちにした（6枚）。live-banner-light はまだ基準の PNG が無い（CI は比べで「missing」を
// 取り直し待ちとして NG にしない）。基準が無くてよいのはこの1枚だけで、取り直し待ちにあるときだけ（第1b回 C-1 と同じ形。基準にしたら下の NEW を空にする）
// 第1d回 A-13（あとの直し (b)）で意図して変えた: 帯の暗い画面（live-banner-dark）と 200% の暗い画面（live-banner-zoom200-dark）を足して取り直し待ちにした（8枚）。
// 設定の3枚はカード「エンジン」を「オフライン」にした（D19）ので取り直し待ちのまま、録音中のページの3枚は［この会議は PC の中だけ］を1行目にした（D20）ので
// 取り直し待ちのまま。基準が無くてよいのは取り直し待ちにある帯の3枚（live-banner-*）だけ
// 第1d回 G-4 で意図して変えた: 利用者が 2026-10-20 に CI の新しい8枚（run 39398639423・artifact 12252523286 の .after.png）を見て OK と言ったので、
// その画像をバイトのまま基準にして取り直し待ちを空に戻した（0.7.0 U-2・第1b回 C-2 と同じ手順）。帯の3枚の「基準が無くてよい」の例外も外した
// 0.9.0 で意図して変えた: 取り直し待ちは計画（docs/plans/2026-10-20-090.md）の「取り直す画面」の表の画面だけ。B-1 は帯の3枚（U・O は各タスクが足す）。
// 利用者がまとめて OK と言ったら G-3 で基準にして空に戻す（空になるまで版を上げられない: 下の版のテスト）
// 0.9.0 で意図して変えた: 取り直し待ちは計画（docs/plans/2026-10-20-090.md）の「取り直す画面」の表の画面だけ。U-1 は設定の3枚と
// notes-tabs-light（設定がポップアップになり、3つのタブの並びから設定のタブが消える）。B・O は各タスクが足す。
// 利用者がまとめて OK と言ったら G-3 で基準にして空に戻す（空になるまで版を上げられない: 上の版のテスト）
// 0.9.0 G-3 で意図して変えた: 利用者が 2026-10-20 に CI の取り直しの画像（run 39496101442（ed9365a）・artifact 12297628165 の .after.png。計画の
// 「取り直す画面」の全部: 本体の 10 枚と録音バーの 81 枚）を見て OK と言ったので、その画像をバイトのまま基準にして取り直し待ちを空に戻した
// （第1d回 G-4 と同じ手順）。計画の表の画面（前の RETAKE_090）と、0.9.0 で足した画面の「取り直し待ちの間は基準が無くてよい」の例外（前の NEW_090）は外した

// 0.9.0 U-3（OF7・D21）: 準備を選んでいない人のカード「オフライン」の画面。偽の答えは engine:status の chosen が偽・取り込みの欄は
// まだ取り込んでいず押したことも無い（consent 偽・missing）・空き 20GB。ログインしている形（していないと起動で「アカウント」が開く）
// 0.9.0 G-3 で意図して変えた: 利用者が CI の画像を見て OK と言ったので基準にした。取り直し待ちではなく、基準の PNG と比べる
test('U-3・G-3: settings-offline-light は基準の PNG と比べる（取り直し待ちではない）。答えは chosen 偽・consent 偽の missing・空き 20GB・ログイン中で、項目「オフライン」を開く', { timeout: 5000 }, () => {
  // 0.9.2 I-1 で意図して変えた: 0.9.2 の計画の表（RETAKE_092）にあるときだけ取り直し待ちでよい（［ヘルプ］と I-3 のオフラインの頭の説明）
  // 0.9.2 で意図して変えた（版を 0.9.2 に上げる commit）: 利用者が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.9.3 M-0 で意図して変えた: 0.9.3 の計画の表（RETAKE_093）にあるときだけ取り直し待ちでよい（項目の名前「ローカル AI」）
  // 0.9.3 で意図して変えた（版を 0.9.3 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.9.4 R-1 で意図して変えた: 0.9.4 の表（RETAKE_094）にあるときだけ取り直し待ちでよい（左の列の名前「ローカル AI」）
  // 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.10.0 SH-1 で意図して変えた: 0.10.0 の表（RETAKE_100）にあるときだけ取り直し待ちでよい
  // 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.11.1 LG-4 で意図して変えた: 0.11.1 の表（ADDED_LOGO）にあるときだけ取り直し待ちでよい（ポップアップの後ろのサイドバーの頭のロゴ）
  // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
  // 0.21.0 EA-1 で意図して変えた: 0.21.0 の表（RETAKE_210）にあるときだけ取り直し待ちでよい（［取り込まない］のボタン）
  assert.ok(!SH.RETAKE.has('settings-offline-light') || ADDED_LOGO.includes('settings-offline-light') || RETAKE_210.includes('settings-offline-light'), '準備を選んでいない人のカードの画面が取り直し待ちに残っている');
  assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', 'settings-offline-light.png')), '準備を選んでいない人のカードの画面の基準が無い');
  const s = SH.SCREENS.find((x) => x.name === 'settings-offline-light');
  assert.ok(s, '撮る画面に無い');
  assert.deepStrictEqual([s.page, s.theme, s.zoom], ['app', 'light', undefined]);
  const a = s.answers;
  assert.strictEqual(a['koeApp.engineStatus'].chosen, false);
  assert.match(a['koeApp.engineStatus'].whisper, /まだ取り込んでいません/);
  const f = a['koeApp.engineFetchStatus'];
  // 0.10.0 LS-3（D59）で意図して直した: 組は文字起こしだけ（sumReady・mode.sum が無い）
  assert.deepStrictEqual([f.state, f.consent, f.freeBytes, f.whisperReady, 'sumReady' in f, f.mode], ['missing', false, 20e9, false, false, { whisper: 'managed' }]);
  assert.ok(Array.isArray(f.items) && f.items.length > 0);
  assert.strictEqual(a['koeApp.accountStatus'].signedIn, true);
  assert.match(s.act, /setNavOffline/);
});
// 0.9.0 O-3（設計書 D25・RP9）で意図して変えた: 録音バーの画面（80 枚）を全部取り直し待ちにした（新しい画面で基準がまだ無い）。利用者が CI の画像を
// 見て OK と言ったら、G-3 でその画像を基準にして空に戻す（空になるまで版を上げられない: 上の F14）。本体の画面は取り直し待ちでなければ基準と比べる
// 0.9.0 O-4（RP1）で意図して変えた: 設定の「録音バーの置き場所」の欄の名前と選択肢を替えたので、設定の3枚も取り直し待ちにした
// 0.9.0 G-3 で意図して変えた: 取り直し待ちを空に戻した（上の注）。録音バーの画面の基準の大きさは、上の「G2・F14・RP9・G-3」が panelBounds の答えと比べる
// 0.9.1: 取り直し待ちは計画の表の画面（ファイルの頭の RETAKE_091）とちょうど同じ
// 0.9.1 で意図して変えた（版を 0.9.1 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。計画の表の画面（ADDED_091）にはどれも基準がある
// 0.9.2 で意図して変えた: 取り直し待ちは 0.9.2 の計画の表の画面（ファイルの頭の RETAKE_092）とちょうど同じ。取り直し待ちの新しい画面（NEW_092）のほかは基準がある
// 0.9.2 で意図して変えた（版を 0.9.2 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。計画の表の画面（ADDED_092）にはどれも基準がある
// 0.9.3 で意図して変えた: 取り直し待ちは 0.9.3 の計画の表の画面（ファイルの頭の RETAKE_093）とちょうど同じ。取り直し待ちの新しい画面（NEW_093）のほかは基準がある
// 0.9.3 で意図して変えた（版を 0.9.3 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。計画の表の画面（ADDED_093）にはどれも基準がある
// 0.9.4 で意図して変えた: 取り直し待ちは 0.9.4 の表の画面（ファイルの頭の RETAKE_094）とちょうど同じ
// 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.9.4 の表の画面（ADDED_094）にはどれも基準がある
// 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.10.0 の表の画面（ADDED_100）はどれも計画の表にあり、基準がある
// 0.10.1 で意図して変えた（版を 0.10.1 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.10.1 の表の画面（ADDED_101）はどれも計画の表にあり、基準がある
// 0.11.0 で意図して変えた（版を 0.11.0 に上げる commit）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.11.0 の表の画面（ADDED_110）はどれも計画の表にあり、基準がある
// どの種類でも「聞くこと」（計画 docs/plans/2026-12-28-type-checks.md・D252）: 種類の行が写る画面と、足した live-asks-brainstorm-light
const RETAKE_D252 = ['notes-page-light', 'notes-page-dark', 'notes-tabs-light', 'notes-collapsed-light', 'live-light', 'live-dark', 'search-palette-light',
  'live-banner-light', 'live-banner-dark', 'live-banner-zoom200-dark', 'live-quiet-light', 'live-quiet-dark', 'live-wave-light', 'live-wave-dark',
  'live-silent-light', 'live-paused-dark', 'live-offline-light', 'live-offline-dark', 'live-late-light', 'live-late-dark', 'live-late-zoom200-light',
  'page-menu-link-light', 'page-menu-link-dark', 'page-summary-lock-light', 'page-type-light', 'page-type-dark', 'page-type-undecided-light',
  'live-type-light', 'notes-script-spk-light', 'live-ready-light', 'live-ready-dark', 'live-ready-zoom200-light', 'edit-slash-light', 'edit-slash-dark',
  'edit-slash-recent-light', 'edit-block-menu-light', 'edit-types-light', 'edit-types-dark', 'edit-nested-light', 'edit-nested-dark', 'edit-toggle-light',
  'live-banner-signin-light', 'page-pending-light', 'page-pending-running-light', 'edit-marks-light', 'edit-marks-dark', 'edit-toolbar-light',
  'edit-link-light', 'edit-color-menu-light', 'edit-select-light', 'edit-select-dark', 'memo-blocks-light', 'memo-blocks-dark',
  'live-memo-blocks-light', 'sidebar-tree-light', 'sidebar-tree-dark', 'page-kids-light', 'move-pop-light', 'new-pop-light', 'trash-pop-light',
  'icon-pop-light', 'icon-pop-dark', 'side-private-folded-light', 'side-private-folded-dark', 'side-row-menu-light', 'side-row-rename-light',
  'trash-pop-rows-light', 'icon-pop-icons-light', 'icon-pop-icons-dark', 'icon-pop-icons-search-light', 'todo-task-light', 'page-claude-light',
  'page-menu-claude-light', 'page-menu-claude-dark', 'claude-pop-light', 'claude-pop-dark', 'search-palette-newtab-light', 'side-row-dup-light',
  'live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark',
  'live-engine-failed-light', 'live-asks-light', 'live-asks-dark', 'live-asks-zoom200-light', 'live-ready-asks-light', 'page-asks-light',
  'live-asks-brainstorm-light'];
test('G2・F14・G-4・0.9.0 G-3・0.9.1・0.9.2・0.9.3・0.9.4・0.10.0・0.10.1・0.11.0・0.11.1・0.12.0・0.12.1・0.13.0・0.13.1・0.13.2・0.14.0・0.15.0・0.15.1・0.16.0・0.17.0・0.18.0・0.19.0・0.20.0: 取り直し待ちは無い（0.11.1 のロゴの差し替えの 139 枚と 0.12.0 の 14 枚と 0.12.1 の 10 枚と 0.13.0 の 21 枚と 0.13.1 の 9 枚と 0.13.2 の 8 枚と 0.14.0 の 32 枚と 0.15.0 の 27 枚と 0.15.1 の 116 枚と 0.16.0 の 24 枚と 0.17.0 の 146 枚と 0.18.0 の 144 枚と 0.19.0 の 1 枚と 0.20.0 の 4 枚は基準にした）。どの画面にも基準の PNG があり（0.9.1・0.9.2・0.9.3・0.9.4・0.10.0・0.10.1・0.11.0・0.12.0・0.13.0・0.13.1・0.13.2・0.14.0・0.15.0・0.15.1・0.16.0・0.17.0 で足した画面も）、本体の画面の大きさは窓の大きさと同じ', { timeout: 5000 }, () => {
  // 0.11.1 LG-2 で意図して変えた: 取り直し待ちは 0.11.1 の表の画面（ファイルの頭の ADDED_LOGO）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある
  // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit。LG-8）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.11.1 の表の画面（ADDED_LOGO）はどれも計画の表にあり、基準がある
  // 0.12.0 SP-4 で意図して変えた: 取り直し待ちは 0.12.0 の表の画面（ファイルの頭の RETAKE_120）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある
  // 0.12.0 で意図して変えた（版を 0.12.0 に上げる commit。Task G）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.12.0 の表の画面（ADDED_120）はどれも計画の表にあり、基準がある
  // 0.12.1 LV-4 で意図して変えた: 取り直し待ちは 0.12.1 の表の画面（ファイルの頭の RETAKE_121）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある
  // 0.12.1 で意図して変えた（版を 0.12.1 に上げる commit。LV-7）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.12.1 の表の画面（ADDED_121）はどれも計画の表にあり、基準がある
  // 0.13.0 RDY-3 で意図して変えた: 取り直し待ちは 0.13.0 の表の画面（ファイルの頭の RETAKE_130）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある。
  // 足した画面（NEW_130）はまだ基準が無い
  // 0.13.0 で意図して変えた（版を 0.13.0 に上げる commit。Task G・RDY-7）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.13.0 の表の画面（ADDED_130）はどれも計画の表にあり、基準がある
  // 0.13.1 NE-1 で意図して変えた: 取り直し待ちは 0.13.1 の表の画面（ファイルの頭の RETAKE_131）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある
  // 0.13.1 で意図して変えた（版を 0.13.1 に上げる commit。Task G）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.13.1 の表の画面（ADDED_131）はどれも計画の表にあり、基準がある
  // 0.13.2 LN-3 で意図して変えた: 取り直し待ちは 0.13.2 の表の画面（ファイルの頭の RETAKE_132）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある。
  // 足した画面（NEW_132）はまだ基準が無い
  // 0.13.2 で意図して変えた（版を 0.13.2 に上げる commit。Task G）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.13.2 の表の画面（ADDED_132）はどれも計画の表にあり、基準がある
  // 0.14.0 EB-4 で意図して変えた: 取り直し待ちは 0.14.0 の表の画面（ファイルの頭の RETAKE_140）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある。
  // 足した画面（NEW_140）はまだ基準が無い
  // 0.14.0 で意図して変えた（版を 0.14.0 に上げる commit。Task G）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.14.0 の表の画面（ADDED_140）はどれも計画の表にあり、基準がある
  // 0.15.0 PH-3 で意図して変えた: 取り直し待ちは 0.15.0 の表の画面（ファイルの頭の RETAKE_150）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある。
  // 足した画面（NEW_150）はまだ基準が無い
  // 0.15.0 で意図して変えた（版を 0.15.0 に上げる commit。Task G の後半）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.15.0 の表の画面（ADDED_150）はどれも計画の表にあり、基準がある
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「取り直す画面（RETAKE）」・D114）で意図して変えた: 取り直し待ちは RETAKE_151（105 枚）。録音バーとパネル・サイドバーを畳んだ画面は入れない
  // 0.15.1 PS-2 で意図して変えた: 足した5枚（NEW_151）も取り直し待ち（110 枚）
  // 0.15.1 で意図して変えた（版を 0.15.1 に上げる commit。Task G の後半: R56）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.15.1 の画面（ADDED_151）は 116 枚で、どれも基準がある
  // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の6枚（GONE_223FW）を外したので 110 枚
  assert.strictEqual(ADDED_151.length, 110);   // 0.15.1 PS-3 で意図して変えた: 足した2枚（行のメニュー・名前を変える欄）も。PS-4 でライブラリの4枚も
  assert.ok(!ADDED_151.includes('notes-collapsed-light') && ADDED_151.every((n) => SH.SCREENS.find((x) => x.name === n).page === 'app'));
  // 0.16.0 DV-1 で意図して変えた: 取り直し待ちは 0.16.0 の表の画面（ファイルの頭の NEW_160・RETAKEN_160）とちょうど同じで、どれも計画の「取り直す画面（RETAKE）」の表にある。
  // 足した画面（NEW_160）はまだ基準が無い
  // 0.16.0 で意図して変えた（版を 0.16.0 に上げる commit。Task G の後半: R130）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.16.0 の画面（ADDED_160）は 24 枚で、どれも計画の表にあり、基準がある
  // 0.17.0 IV-1（計画 docs/plans/2026-11-13-170.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは RETAKE_170（既定のアイコンが変わるアプリの画面の
  // 全部。録音バーと会議の知らせのパネルは入れない）。基準にするのは Task G の前の1回
  // 0.17.0 で意図して変えた（版を 0.17.0 に上げる commit。Task G の後半: R103）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.17.0 の画面（ADDED_170）は 146 枚で、どれも基準がある
  // 0.18.0 CU-1（計画 docs/plans/2026-11-18-180.md の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.18.0 の表の画面（RETAKE_180）とちょうど同じで、
  // どれも計画の「取り直す画面（RETAKE）」の表にある。足した画面（NEW_180）はまだ基準が無い
  // 0.18.0 で意図して変えた（版を 0.18.0 に上げる commit。Task G: AQ48・CR166）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.18.0 の画面（ADDED_180）は 144 枚で、どれも基準がある
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」・決めたこと 11）で意図して変えた: 取り直し待ちは撮る画面の全部（RETAKE_190。245 枚）。
  // 撮る画面の名前の一覧から作る（名前を書き写さないので、撮る画面を足しても漏れない）。並びも撮る画面の順（前の変異 shots-retake-overlay ほか4つが、
  // 先頭に名前を足すと並びが変わって赤になる。0.17.0 の RETAKE_170 と同じ形）。基準にするのは Task G
  // 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ190-21・CR50）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.19.0 の画面（RETAKE_190）は 245 枚で、
  // 基準と違って基準にしたのは ADDED_190 の 1 枚（settings-info-stt-dark）、ほかの 244 枚（SAME_190）は基準を替えていない。どれも基準がある
  // 0.20.0 IM-3（計画 docs/plans/2026-12-02-200.md の「撮る画面」・Ruling IM-3-R2）で意図して変えた: 取り直し待ちは 0.20.0 で足した画面（NEW_200）とちょうど同じ
  // 0.20.0 Task G で意図して変えた: 設定の吹き出しの1枚（RETAKEN_200）も足して RETAKE_200 とちょうど同じ
  // 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQ200-15）: 取り直し待ちを空に戻した（ファイルの頭の注）。0.20.0 の画面（RETAKE_200）の 4 枚はどれも基準がある
  // 0.21.0 EA-1 で意図して変えた: 取り直し待ちは 0.21.0 の表の画面（RETAKE_210）とちょうど同じ（どれも今の基準がある）
  // 0.21.0 で意図して変えた（取り直し待ちを空にする commit。Task G: AQEA-9・AQEA-10）: 取り直し待ちを空に戻した。0.21.0 の画面（RETAKE_210）の 1 枚は基準がある
  // 0.22.0 HB-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 7）で意図して変えた: 取り直し待ちはアプリの画面の全部（RETAKE_220。今の基準がある）
  // 0.22.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「OK（おすすめ）」・「この形でよい（おすすめ）」・「このままでよい（おすすめ）」）: 取り直し待ちを空に戻した（CI run 48665596430（dd20f22）の artifact 16466135278）。0.22.0 の画面（RETAKE_220）の 162 枚はどれも基準がある
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G の「取り直す画面（RETAKE）」）で意図して変えた: 取り直し待ちは 0.22.2 の画面（RETAKE_222）とちょうど同じ。
  // 今の基準のある 14 枚（RETAKEN_222）と、足した2枚（NEW_222。まだ基準が無い）。どれも計画の Task G の「取り直す画面」にある
  // 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「この画面でよい（おすすめ）」（2026-12-12））: 取り直し待ちを空に戻した。0.22.2 の画面（RETAKE_222）の 16 枚はどれも基準がある
  // 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G の「取り直す画面」）で意図して変えた: 取り直し待ちは 0.22.3 の画面（RETAKE_223）とちょうど同じ。
  // 今の基準のある settings- の 26 枚（RETAKEN_223）と、足した2枚（NEW_223。まだ基準が無い）。どれも計画の Task G の「取り直す画面」にある
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の「取り直す画面」）で意図して変えた: ［バグを報告する］の送っている間の1枚（NEW_BR。まだ基準が無い）も取り直し待ち。
  // 左下のボタンが2つから1つになる設定の画面は RETAKEN_223 の 26 枚のまま（数は増えない）
  // 0.22.3 Task G2（計画の「取り直す画面」）で意図して変えた: エンジンの準備の4枚と［バグを報告する］の知らせの2枚（NEW_G2。まだ基準が無い）も取り直し待ち
  // 0.22.3 Task AN（計画の AN-R1・AN-R3）で意図して変えた: NEW_G2 の送れずファイルに書いた知らせを外し、NEW_AN の2枚（送れない知らせ・最後に送った報告の行）も取り直し待ち
  // 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: 取り直し待ちを空に戻した。0.22.3 の画面（RETAKE_223AN）の 36 枚はどれも基準がある
  // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: ページがいつも全幅になるので、取り直し待ちはアプリの画面の全部とちょうど同じ（どれも今の基準がある）。
  // 外した6枚（GONE_223FW）は撮る画面にも基準にも無い
  const RETAKE_223FW = SH.SCREENS.filter((s) => s.page === 'app' && !NEW_D247.includes(s.name) && !NEW_D257.includes(s.name)).map((s) => s.name);
  // 0.22.3 FW で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「新しい画面を見本にして、0.22.3 の枝へマージしますか？」への答え「見本にしてマージする」（2026-12-22））: 取り直し待ちを空に戻した。
  // CI run 51076064617（6817a686）の artifact `shots` の .after.png（115 枚）をバイトのまま基準にした
  // 相手の声をいつも録る（計画 docs/plans/2026-12-24-sysaudio-on.md・D239）で意図して変えた: 取り直し待ちは RETAKE_D239 の 15 枚とちょうど同じ（どれも今の基準がある）
  // D239 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「変わった画面を新しい見本にし、次の版の枝へ入れますか？」への答え「見本にして枝へ入れる」（2026-12-24））: 取り直し待ちを空に戻した
  // D241 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「できた画面を、NaTsu の新しい見本にしてよいですか？」への答え「見本にする（おすすめ）」（2026-12-25））: RETAKE_D241 の 99 枚を基準にし、取り直し待ちを空に戻した
  // アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 絵を差し替えたので、取り直し待ちはアプリの画面の全部とちょうど同じ（どれも今の基準がある: 下の RETAKE_223FW の照らし）
  // D243 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「変わった画面を、これからの見本にしますか？」への答え「見本にする」（2026-12-26））: 170 枚を基準にし、取り直し待ちを空に戻した
  // パスワード管理（計画 docs/plans/2026-12-26-password.md・D246）で意図して変えた: 取り直し待ちは RETAKE_D246 とちょうど同じ（どれも今の基準がある）
  // D246 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「変わった画面 11 枚を、新しい見本にしますか？」への答え「最新のバージョンから画像を作成してください。」（2026-12-27））: 11 枚を基準にし、取り直し待ちを空に戻した
  for (const n of RETAKE_D246) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D246 で取り直す ${n} の今の基準が無い`);
  // 設定の「要約」（計画 docs/plans/2026-12-26-settings-info.md・D247）で意図して変えた: 取り直し待ちは RETAKE_D247 とちょうど同じ。足した NEW_D247 のほかは今の基準がある
  // D247・D248 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面で決めて、次の版に入れる準備をしてよいですか？」への答え「この画面でよい」（2026-12-27））: 10 枚を基準にし（足した 2 枚も）、取り直し待ちを空に戻した
  // D250 で意図して変えた（取り直し待ちを空にする commit。できた画面と、「通知を出さないアプリ」の行を隠してから次の版に入れる準備へ進めるかの問いへの答え「おすすめで」（2026-12-27））: RETAKE_D250 の 24 枚を基準にし、取り直し待ちを空に戻した
  // D252 で意図して変えた（取り直し待ちを空にする commit。できた画面を見て、見本にして次の版に入れるかの問いへの答え「見本にして次の版に入れる」（2026-12-28））: RETAKE_D252 の 88 枚を基準にし（足した 1 枚も）、取り直し待ちを空に戻した
  assert.strictEqual(RETAKE_D252.length, 88);
  for (const n of RETAKE_D252) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D252 で取り直した ${n} の基準が無い`);
  // D253 で意図して変えた（取り直し待ちを空にする commit。できた画面を見て、見本にし、次の版の準備の枝へ入れるかの問いへの答え「見本にして枝へ入れる」（2026-12-28））: RETAKE_D253 の 104 枚を基準にし（足した 4 枚も）、取り直し待ちを空に戻した
  // D254 で意図して変えた（取り直し待ちを空にする commit。できた画面を見て、見本にし、次の版の準備の枝へ入れるかの問いへの答え「見本にして枝へ入れる」（2026-12-28））: RETAKE_D254 の2枚を基準にし、取り直し待ちを空に戻した
  // D255 で意図して変えた（取り直し待ちを空にする commit。持ち主の答え「見本にして次の版に入れる」（2026-12-28））: RETAKE_D255 の 31 枚を基準にし、取り直し待ちを空に戻した
  // D256 で意図して変えた（取り直し待ちを空にする commit。持ち主の答え「見本にして枝へ入れる」（2026-12-29））: RETAKE_D256 の 69 枚を基準にし、取り直し待ちを空に戻した
  assert.deepStrictEqual([...SH.RETAKE], []);
  // D264・D265 で意図して変えた: 足した 8 枚と変わる 4 枚の基準を置いた
  assert.strictEqual(RETAKE_D264.length, 12);
  for (const n of RETAKE_D264) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D264 で取り直した ${n} の基準が無い`);
  assert.strictEqual(RETAKE_D256.length, 69);
  for (const n of RETAKE_D256) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D256 で取り直した ${n} の基準が無い`);
  // D257 で意図して変えた（取り直し待ちを空にする commit。持ち主の答え「見本にして次の版に入れる」（2026-12-28））: RETAKE_D257 の 10 枚を基準にし（足した2枚も）、取り直し待ちを空に戻した
  // D259 で意図して変えた: RETAKE_D259 の3枚を年の入ったものに替えた（持ち主の答え「作って 0.22.13 で配る」（2026-12-30））
  for (const n of RETAKE_D259) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D259 で取り直した ${n} の基準が無い`);
  for (const n of RETAKE_D260) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D260 で取り直した ${n} の基準が無い`);
  // D261 で意図して変えた: RETAKE_D261 の1枚を新しい字のものに替えた（持ち主の答え「直して 0.22.15 で配る」（2026-12-31））
  for (const n of RETAKE_D261) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D261 で取り直した ${n} の基準が無い`);
  // D263 で意図して変えた: RETAKE_D263 の 64 枚を新しい項目の行のものに替えた（持ち主の答え「OK」（2027-01-01））
  for (const n of RETAKE_D263) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D263 で取り直した ${n} の基準が無い`);
  assert.strictEqual(RETAKE_D257.length, 10);
  for (const n of RETAKE_D257) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D257 で取り直した ${n} の基準が無い`);
  assert.strictEqual(RETAKE_D255.length, 31);
  for (const n of RETAKE_D255) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D255 で取り直した ${n} の基準が無い`);
  for (const n of RETAKE_D254) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D254 で取り直した ${n} の基準が無い`);
  assert.strictEqual(RETAKE_D253.length, 104);
  for (const n of RETAKE_D253) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D253 で取り直した ${n} の基準が無い`);
  for (const n of RETAKE_D250) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D250 で取り直した ${n} の基準が無い`);
  for (const n of RETAKE_D247) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D247 で取り直した ${n} の基準が無い`);
  assert.strictEqual(RETAKE_D241.length, 99);
  for (const n of RETAKE_D241) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D241 で取り直した ${n} の基準が無い`);
  for (const n of RETAKE_D239) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `D239 で取り直す ${n} の今の基準が無い`);
  for (const n of RETAKE_223FW) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.3 FW で取り直す ${n} の今の基準が無い`);
  for (const n of GONE_223FW) assert.ok(!SH.SCREENS.some((s) => s.name === n) && !fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `外した ${n} が残っている`);
  assert.deepStrictEqual([RETAKEN_223.length, NEW_223.length, NEW_BR.length, NEW_G2.length, NEW_AN.length], [26, 2, 1, 5, 2]);
  for (const n of [...NEW_BR, ...NEW_G2, ...NEW_AN]) {   // 0.22.3 Task G2: NEW_G2 も。Task AN: NEW_AN も
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.3 で足した ${n} の基準が無い`);   // 0.22.3 で意図して変えた（取り直し待ちを空にする commit）: 足した NEW_BR・NEW_G2・NEW_AN も基準にした
  }
  for (const n of RETAKEN_223) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.3 で取り直す ${n} の今の基準が無い`);
  for (const n of NEW_223) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.3 で足した ${n} の基準が無い`);   // 0.22.3 で意図して変えた（取り直し待ちを空にする commit）: 足した2枚も基準にした
  for (const n of RETAKEN_222) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.2 で取り直す ${n} の今の基準が無い`);
  for (const n of NEW_222) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.2 で足した ${n} の基準が無い`);   // 0.22.2 で意図して変えた（取り直し待ちを空にする commit）: 足した2枚も基準にした
  for (const n of RETAKE_220) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.22.0 の ${n} の基準が無い`);
  for (const n of RETAKE_210) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.21.0 の ${n} の基準が無い`);
  for (const n of RETAKE_200) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.20.0 の ${n} の基準が無い`);
  assert.deepStrictEqual([RETAKE_190.length, ADDED_190.length, SAME_190.length], [239, 1, 238]);   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の6枚（GONE_223FW）を外した
  assert.ok(ADDED_190.every((n) => RETAKE_190.includes(n)), '0.19.0 で基準にした画面が撮る画面に無い');
  for (const n of RETAKE_190) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `0.19.0 の ${n} の基準が無い`);
  // 0.22.0 HB-1 で意図して変えた: 取り直し待ちはアプリの画面の名前の一覧から作る形（Task G で空の形に戻す）
  // 0.22.0 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「OK（おすすめ）」・「この形でよい（おすすめ）」・「このままでよい（おすすめ）」）: 取り直し待ちを空の形に戻した
  // 0.22.2 Task G で意図して変えた: 取り直し待ちの形（1行目が「const RETAKE = new Set([」で始まる。前の版の RETAKE の変異4つの from）。空にする commit で空の形に戻す
  // 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G: 持ち主の答え「この画面でよい（おすすめ）」（2026-12-12））: 取り直し待ちを空の形に戻した
  // 0.22.3 Task G で意図して変えた: 取り直し待ちの形（1行目が「const RETAKE = new Set([」で始まる。前の版の RETAKE の変異4つの from）。空にする commit で空の形に戻す
  // 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: 取り直し待ちを空の形に戻した
  // 0.22.3 FW で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「新しい画面を見本にして、0.22.3 の枝へマージしますか？」への答え「見本にしてマージする」（2026-12-22））: 取り直し待ちを空の形に戻した
  // 相手の声をいつも録る（D239）で意図して変えた: 取り直し待ちの形（1行目が「const RETAKE = new Set([」で始まる）。空にする commit で空の形に戻す
  // D239 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「変わった画面を新しい見本にし、次の版の枝へ入れますか？」への答え「見本にして枝へ入れる」（2026-12-24））: 取り直し待ちを空の形に戻した
  // アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 取り直し待ちはアプリの画面の全部の形。空にする commit で空の形に戻す
  // D243 で意図して変えた（取り直し待ちを空にする commit）: 空の形に戻した
  // D246 で意図して変えた: 取り直し待ちの形（1行目が「const RETAKE = new Set([」で始まる）。空にする commit で空の形に戻す
  // D246 で意図して変えた（取り直し待ちを空にする commit）: 空の形に戻した
  // 設定の「要約」（D247）で意図して変えた: 取り直し待ちの形（1行目が「const RETAKE = new Set([」で始まる）。空にする commit で空の形に戻す
  // D247・D248 で意図して変えた（取り直し待ちを空にする commit）: 空の形に戻した
  // D250 で意図して変えた（取り直し待ちを空にする commit）: 空の形に戻した
  // D254 で意図して変えた（取り直し待ちを空にする commit）: 空の形に戻した
  assert.match(read('tools/shots/screens.js'), /^const RETAKE = new Set\(\[\]\);$/m, '取り直し待ちを空の形に戻していない（前の版の RETAKE の変異4つの from は「const RETAKE = new Set([」）');
  assert.deepStrictEqual([RETAKE_180.length, ADDED_180.length, NEW_180.length], [153, 138, 10]);   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の6枚（GONE_223FW）を外した
  assert.ok(ADDED_180.every((n) => SH.SCREENS.find((x) => x.name === n).page === 'app'), '録音バーかパネルの画面が 0.18.0 の画面にある');
  // 0.18.0 XN-5 で意図して直した: 名前で表にあるのは足した画面と取り直す画面（NEW_180・RETAKEN_180）。サイドバーが写るほかの画面（SIDE_180）は表の「サイドバーが写るほかの画面」の行
  // 0.18.0 で意図して変えた（Task G）: 足した画面（NEW_180）も基準にした（取り直し待ちでなく、基準がある）
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 全部の画面が 0.19.0 の取り直し待ち（RETAKE_190）なので、そのほかの取り直し待ちに無いことを見る
  // 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G・CR50）: 取り直し待ちを空に戻したので、0.18.0 の Task G の形（取り直し待ちでなく、基準がある）に戻した
  // 0.22.0 HB-1 で意図して変えた: アプリの画面の全部が 0.22.0 の取り直し待ち（RETAKE_220。今の基準がある）
  for (const n of NEW_180) assert.ok((!SH.RETAKE.has(n) || RETAKE_220.includes(n)) && ADDED_180.includes(n) && fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} の基準が無い`);
  for (const n of RETAKEN_180) assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `取り直す ${n} の基準が無い`);
  assert.strictEqual(RETAKE_170.length, 143);   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の6枚（GONE_223FW）を外した
  assert.strictEqual(ADDED_170.length, 140);   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の6枚（GONE_223FW）を外した
  assert.ok(ADDED_170.every((n) => SH.SCREENS.find((x) => x.name === n).page === 'app'), '録音バーかパネルの画面が 0.17.0 の画面にある');
  assert.strictEqual(ADDED_160.length, 24);
  assert.ok(!SH.RETAKE.has('overlay-processing'), '外した録音バーの画面を取り直し待ちに入れた');
  for (const n of [...ADDED_091, ...ADDED_092, ...ADDED_093, ...new Set(ADDED_094), ...new Set(ADDED_100), ...ADDED_101, ...ADDED_110, ...ADDED_LOGO, ...ADDED_120, ...ADDED_121, ...ADDED_130, ...ADDED_131, ...ADDED_132, ...ADDED_140, ...ADDED_150].filter((n) => !GONE_SHOTS_151.includes(n)).concat(ADDED_151, ADDED_160, ADDED_170, ADDED_180, ADDED_190)) {   // 0.19.0 の Task G（CR50）: 0.19.0 の 1 枚も   // 0.18.0 の Task G: 0.18.0 の 144 枚も   // 0.15.1 ND-3: 消した3枚を除く。0.15.1 の Task G の後半: 0.15.1 の 116 枚も。0.16.0 の Task G の後半: 0.16.0 の 24 枚も。0.17.0 の Task G の後半: 0.17.0 の 146 枚も
    assert.ok(SH.SCREENS.some((s) => s.name === n), `${n} が撮る画面に無い`);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} の基準が無い`);
  }
  // 0.17.0 PD-2 で意図して変えた: 0.17.0 で足した画面（NEW_170）はまだ基準が無い（Task G の前に基準にする）。どれも計画の「取り直す画面（RETAKE）」の表にある
  // 0.17.0 で意図して変えた（版を 0.17.0 に上げる commit。Task G の後半: R103）: 足した画面（NEW_170）も基準にした（取り直し待ちでなく、基準がある）
  // 0.18.0 XN-5 で意図して直した: サイドバーが写るアプリの画面の全部（SIDE_180）は 0.18.0 の取り直し待ちなので、そのほかの取り直し待ちに無いことを見る
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 全部の画面が 0.19.0 の取り直し待ち（RETAKE_190）
  for (const s of SH.SCREENS) {
    // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 0.19.0 の取り直し待ち（RETAKE_190）は今の基準を取り直すので、足した画面（NEW_180）にも基準がある（飛ばさない）
    if (NEW_180.includes(s.name) && SH.RETAKE.has(s.name) && !RETAKE_190.includes(s.name)) continue;
    // 0.22.3 で意図して変えた（取り直し待ちを空にする commit）: 足した画面（NEW_223・NEW_BR・NEW_G2・NEW_AN）も基準にしたので飛ばさない（Task G の「取り直し待ちの間は基準が無くてよい」を外した）
    // 0.22.2 で意図して変えた（取り直し待ちを空にする commit。Task G）: 足した画面（NEW_222）も基準にしたので飛ばさない（Task G の「取り直し待ちの間は基準が無くてよい」を外した）
    // 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G・AQ200-15）: 足した画面（NEW_200）も基準にしたので飛ばさない（IM-3 の「取り直し待ちの間は基準が無くてよい」を外した）   // 0.18.0 CU-1 で意図して変えた: 足した画面（NEW_180）は取り直し待ちの間は基準が無くてよい
    const f = path.join(ROOT, 'test', 'shots', 'win32', `${s.name}.png`);
    assert.ok(fs.existsSync(f), `${s.name} の基準が無い`);
    if (s.page !== 'app') continue;   // 0.9.3 M-7 で意図して変えた: パネル（nudge）の画面も、録音バーと同じく窓の大きさが中身で決まる
    const im = P.decodePng(fs.readFileSync(f));
    assert.deepStrictEqual([im.width, im.height], [SH.SIZE.width, SH.SIZE.height], s.name);
  }
  // 基準のフォルダに、撮る画面に無い名前の画像を置かない（外した画面の基準が残らない）
  const names = new Set(SH.SCREENS.map((s) => `${s.name}.png`));
  assert.deepStrictEqual(fs.readdirSync(path.join(ROOT, 'test', 'shots', 'win32')).filter((n) => !names.has(n)), [], '撮る画面に無い基準がある');
});

// 0.9.0 O-3（設計書 D25・RP9・F11）: 録音バーの画面は pill-states の表の状態 × 形（横・縦）× 地（明るい・暗いデスクトップ）× 拡大率（100・150%）。
// 窓の大きさは、撮るときに測ったピルの大きさから main と同じ panelBounds で決め、拡大率の画面は × 拡大率の大きさで撮れたかを見る
// 0.9.0 O-4（RP8）で足した: 縦の形の × が出た1枚（overlay-vertical-dark-hover-150。モックの名前）を最後に
// 0.9.1 Q-5 で意図して変えた: 状態 quiet（「会議は終わりましたか？」）を足して 88 枚と × の1枚
// 0.9.4 P-1 で意図して変えた: 完了（done）は薄く消えて撮る形が無いので外した（80 枚と × の1枚。done の基準の8枚も外した）
test('RP9: 録音バーの画面は pill-states の表の状態 × 形 × 地 × 拡大率で 80 枚と、縦の形の × の1枚。名前は overlay-<形>-<地>-<状態>-<100|150>、act は表の見本', { timeout: 5000 }, () => {
  const all = SH.SCREENS.filter((s) => s.page === 'overlay');
  assert.strictEqual(all.length, 81);
  const hv = all.pop();
  assert.deepStrictEqual([hv.name, hv.scale, hv.slot, hv.theme], ['overlay-vertical-dark-hover-150', 1.5, 'middle-right', 'dark']);
  assert.strictEqual(hv.act, PS.actFor('rec', 'v', 'dark', true));
  assert.ok(hv.act.includes('"hover":true') && !PS.actFor('rec', 'v', 'dark').includes('"hover":true'));
  const ov = all;
  assert.strictEqual(ov.length, 80);
  assert.deepStrictEqual(PS.FORMS, ['h', 'v']);
  assert.deepStrictEqual(Object.keys(PS.DESKS), ['light', 'dark']);
  assert.deepStrictEqual(PS.SCALES, [1, 1.5]);
  assert.strictEqual(PS.STATES.length, 10);
  for (const s of ov) {
    const { state, form, desk, scale } = s.pill;
    assert.strictEqual(s.name, `overlay-${form}-${desk}-${state}-${Math.round(scale * 100)}`);
    assert.strictEqual(s.act, PS.actFor(state, form, desk), s.name);
    assert.strictEqual(s.scale, scale);
    assert.strictEqual(s.slot, form === 'v' ? 'middle-right' : 'bottom-center');
  }
  // 撮るときだけ足す地（製品には無い）
  assert.ok(PS.actFor('rec', 'h', 'light').includes(PS.DESKS.light) && PS.actFor('rec', 'h', 'dark').includes(PS.DESKS.dark));
  assert.ok(!read('src/renderer/overlay.html').includes(PS.DESKS.light), '撮るときの地が製品の画面にある');
  // 窓の大きさ: 撮るときに測ったピルの大きさから main と同じ panelBounds（拡大率の画面は × 拡大率で撮れたか）
  assert.deepStrictEqual(SH.panelWindowFor({ w: 236.4, h: 40 }, 'bottom-center'), (({ width, height }) => ({ width, height }))(lib.panelBounds({ slot: 'bottom-center', size: { w: 236.4, h: 40 }, workArea: SH.SHOT_AREA })));
  assert.deepStrictEqual(SH.shotSizeFor({ width: 253, height: 56 }, 1.5), { width: 380, height: 84 });
  // 拡大率は画面の外で描く窓そのものに持たせる（O-3 で作るときに確かめた: 44.9.0 では DevTools の Emulation.setDeviceMetricsOverride も
  // プロセスの --force-device-scale-factor も、画面の外で描く窓の撮った画像を 1 倍のままにした。計画の O-3 を直した）
  const m = read('tools/shots/main.js');
  for (const k of ['SH.panelWindowFor(', 'SH.shotSizeFor(winSize, scale)', 'offscreen: scale === 1 ? true : { deviceScaleFactor: scale }', 'SH.PANEL_PROBE', 'SH.judgePanel(',
    'for (const scale of SH.PANEL_PROBE_SCALES)', 'for (const state of SH.PANEL_PROBE_STATES)']) assert.ok(m.includes(k), k);
  assert.ok(!m.includes('setDeviceMetricsOverride'), '撮った画像に効かない DevTools の拡大率に頼っている');
});

test('F11: PANEL_PROBE の判定は、ピルの四角が窓の内側に 4px 以上の余白で入らなければ NG（取り直し待ちでも NG）。横と縦の rec と warn を拡大率 1・1.25・1.5・2 で見る', { timeout: 5000 }, () => {
  const ok = { pill: { left: 8, top: 8, right: 244, bottom: 48 }, iw: 252, ih: 56 };
  assert.strictEqual(SH.judgePanel(ok).ok, true);
  assert.strictEqual(SH.judgePanel({ ...ok, pill: { ...ok.pill, right: 249 } }).ok, false, '右の余白 3px を OK にした');
  assert.strictEqual(SH.judgePanel({ ...ok, pill: { ...ok.pill, top: 3.5 } }).ok, false);
  assert.strictEqual(SH.judgePanel({ ...ok, ih: 51 }).ok, false);
  assert.strictEqual(SH.judgePanel({ ...ok, pill: { ...ok.pill, left: 4, right: 248 }, iw: 252 }).ok, true, 'ちょうど 4px を NG にした');
  assert.strictEqual(SH.judgePanel(null).ok, false, '計れなかったのを OK にした');
  assert.deepStrictEqual(SH.PANEL_PROBE_SCALES, [1, 1.25, 1.5, 2]);
  assert.deepStrictEqual(SH.PANEL_PROBE_STATES, ['rec', 'warn']);
  assert.match(SH.PANEL_PROBE, /getBoundingClientRect/);
  assert.match(SH.PANEL_PROBE, /innerWidth/);
  const retake = new Set(['overlay-h-light-rec-100']);
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: [{ name: 'overlay-h-light-rec-100', status: 'missing' }], retake, panel: [{ name: 'overlay-h-light-rec-100', ok: false }] }), 1, '取り直し待ちの録音バーのはみ出しを NG にしなかった');
  assert.strictEqual(SH.exitCodeOf({ shots: ['a'], compare: [{ name: 'overlay-h-light-rec-100', status: 'missing' }], retake, panel: [{ name: 'overlay-h-light-rec-100', ok: true }] }), 0);
  const m = read('tools/shots/main.js');
  assert.ok(m.includes('retake: SH.RETAKE, overflow, focus, panel })'), 'はみ出しの判定を終わりの答えに渡していない');
});

test('CI: 撮る道具の見張りの時間は 30 秒 + SCREENS の数 × 6 秒（決まった 90 秒でない）', { timeout: 5000 }, () => {
  assert.strictEqual(SH.watchdogMs(0), 30000);
  assert.strictEqual(SH.watchdogMs(100), 630000);
  assert.strictEqual(SH.watchdogMs(SH.SCREENS.length), 30000 + SH.SCREENS.length * 6000);
  const m = read('tools/shots/main.js');
  assert.ok(m.includes('SH.watchdogMs(SH.SCREENS.length)'), '見張りの時間を画面の数から決めていない');
  assert.ok(!/90000/.test(m), '決まった 90 秒の見張りが残っている');
});
// 0.9.0 O-3: 第1a回の録音バーの基準は外した。録音バーの中身は test/stage1b.look.test.js の overlay.html の sha256 が見続ける

// 0.7.0 の出す前の CI（run 39250045942）: 573d111 で設定のカード「オンライン」の説明を小さくしたらページが短くなり、
// 見える中身は同じなのに右の捲り棒のつまみの端（x 1108〜1116・y 322〜326 の 24 画素）だけが変わって settings-light・settings-dark が NG になった
// （第1c回 4ec68b6 と同じ形。「いちばん上ではないので撮った画面には当たらない」は、つまみの長さがページ全体の長さで決まるので誤り）。
// 画面は app.html の1ファイル（script と style は中に書く）なので、基準の画像を撮った app.html の sha256 をここに持ち、変えたら手元で赤にする。
// 赤になったら: Windows の CI の「主な画面を撮る」を見て、違えば基準を取り直す（見える中身が変わるなら RETAKE に入れて利用者に見てもらう）。それから下の値を今の app.html に合わせる
// 第1d回 A-9（RL16）: ［更新して再起動］と更新の知らせの行のボタンが restart の答えを見るように、<script> の中だけを直した（要素・文・CSS は
// 変えていないので、撮る画面の見た目もページの長さも変わらない。計画の A-9 は RETAKE に足さない）。値を今の app.html に合わせた。
// 本当に同じかは Windows の CI の「主な画面を撮る」の比べで見る（違えば基準を取り直し、見える中身が変わったなら RETAKE に入れる）
// 第1d回 A-4（RL10・F11）: 設定に「アカウント」のカードを足し、「オンライン」の説明を替えて［詳細設定（管理者用）］を消し、知らせに
// ［ログインし直す］を足した。見える中身が変わるのは設定の3枚なので RETAKE に入れた（上の「取り直し待ちは設定の3枚だけ」）。
// ほかの画面（議事録・音声入力・録音中のページ・検索の窓）は要素も文も変えていないので、基準のまま比べる。値を今の app.html に合わせた
// 第1d回 A-1〜A-4 の点検の直し: ［ログイン］が確かめるメールを「コードを送ったメール」にした（<script> の中の1行だけ。要素・文・CSS は
// 変えていないので見た目もページの長さも変わらない。RETAKE は設定の3枚のまま足さない）。値を今の app.html に合わせた
// 第1d回 A-7（RL14・D17）: 録音中のページの記録の行に状態の行（#liveStt）を、その上に帯（#liveSttBanner）を足した（CSS の .stt-banner も）。
// 見える中身が変わるのは録音中のページの2枚と足した帯の画面なので RETAKE に入れた（上の「取り直し待ちは設定の3枚と録音中のページの3枚」）。
// 議事録・音声入力・設定・検索の窓は要素も文も変えていないので、基準のまま比べる。値を今の app.html に合わせた
// 第1d回 A-8（RL15・D17）: 録音中のページが見えているかを main へ知らせる（meetingLiveShown）のと、Windows の知らせを押したら録音中のタブへ
// 移る（onShowLive）を、<script> の中だけに足した（要素・文・CSS は変えていないので、撮る画面の見た目もページの長さも変わらない。
// A-9 と同じく RETAKE に足さない）。値を今の app.html に合わせた
// 第1d回 A-7・A-8 の点検の直し: 帯の文が同じなら書き直さない（<script> の中の1行だけ。要素・文・CSS は変えていないので見た目も
// ページの長さも変わらない。RETAKE は今のまま足さない）。値を今の app.html に合わせた
// 第1d回 A-13（RL17・RL18・D19・D20・あとの直し (a)(b)）: 設定のカード「エンジン」を「オフライン」にして説明の行を足し、文字起こしの言葉を
// 「PC の中の文字起こし」に（設定の3枚）、［この会議は PC の中だけ］を記録の行の1行目へ（録音中のページの3枚）、入力の欄の決まりに
// input[type="email"] を足した（設定のメールの欄。設定の3枚）。見える中身が変わるのは設定の3枚と録音中のページの3枚で、どれも RETAKE にある。
// 帯の暗い画面と 200% の暗い画面を足して RETAKE に入れた（8枚）。議事録・音声入力・検索の窓は要素も文も変えていないので、基準のまま比べる。値を今の app.html に合わせた
// 第1d回 A-12（RL10）: 設定のカード「アカウント」のメールアドレスと確認コードの欄・［確認コードを送る］［コードを送り直す］を消し、
// ［ログイン］と英語の Cloudflare の画面の説明（AR1）・コードのメールの注意（AR2）にした。見える中身が変わるのは設定の3枚で、どれも RETAKE にある
// （tools/shots/screens.js の accountStatus の答えはログインしていない形）。録音中のページ・議事録・音声入力・検索の窓は要素も文も変えていない
// （［ログインし直す］のフォーカスの行き先は <script> の中だけ）ので、基準のまま比べる。値を今の app.html に合わせた
// 第1d回 G-4: 取り直し待ちの8枚を、この値の app.html で CI（run 39398639423・4f47ad0）が撮った画像にした（app.html は変えていないので値はそのまま）
// 0.9.0 U-1（SP1〜SP3・D24）: 設定をタブでなく、ページの上に開くポップアップにした（左の項目の列・×・設定の section を中へ動かし、題名を
// 選んだ項目の名前に）。見える中身が変わるのは設定の3枚と、3つのタブの並びから設定のタブが消える notes-tabs-light で、どれも RETAKE に入れた
// （上の「取り直し待ちは計画の画面だけ」）。議事録・音声入力・録音中のページ・検索の窓は要素も文も CSS も変えていない（設定の section は
// main から動いたが、閉じている間は hidden）ので、基準のまま比べる。値を今の app.html に合わせた
// 0.9.0 U-2（SP4・SP5・D24）: 設定のカードを項目ごとに分け（「動作」「オンライン」を無くしてホットキー・起動と終了・録音バー・マイクと
// 相手の声・文字起こし・要約（Claude Code）へ。id と文はそのまま）、上に検索の欄を足した。見える中身が変わるのは設定の画面だけで、どれも RETAKE
// にある（項目「録音」と検索の画面を足した）。入力の欄の決まりに input[type="search"] を足したが、議事録・音声入力・録音中のページ・検索の窓に
// search の欄は無いので、基準のまま比べる。値を今の app.html に合わせた
// 0.9.0 U-3（OF7・F4・D21）: カード「オフライン」の説明を OFF1 に、準備を選んでいない人の状態の文・取り込みの欄の文とボタン・起動の連れて行き・
// 帯と知らせの［ログイン］［オフラインの準備］・PC の中だけの文を足した。見える中身が変わるのは設定の画面（RETAKE にある。準備を選んでいない人の
// カードの画面 settings-offline-light を足した）。録音中のページの画面の答えは action も needsSetup も持たないので、議事録・音声入力・録音中の
// ページ・検索の窓は基準のまま比べる。値を今の app.html に合わせた
// 0.9.0 U-4（SP6・SP7・F15）: 設定の左の列の下に［ヘルプセンター］（HELP_SITE_LIVE が偽なので hidden）と版の文字を足した。見える中身が
// 変わるのは設定の画面だけで、どれも RETAKE にある。ほかの画面は基準のまま比べる。値を今の app.html に合わせた
// 0.9.0 U-2 の点検の直し（SP5）: 設定の検索が、今は隠れている行（ログインしていない間の「ログアウト」など）に当たらないようにした
//（filterSettings の <script> の中だけ）。変わり得るのは設定の検索の画面（settings-search-light。RETAKE にある）だけで、ほかの画面は
// 要素も文も CSS も変えていないので基準のまま比べる。値を今の app.html に合わせた
// 0.9.0 O-4（RP1・RP8）: 設定の「録音バーの置き場所」の欄の名前と8つの選択肢を替え（設定の3枚。RETAKE に入れた）、録音中のページの記録の行に
// ［録音バーを出す］を足した（録音バーを隠しているときだけ出す hidden のボタン。撮る画面の録音中のページは隠していないので見た目は変わらない）。値を今の app.html に合わせた
// 統合（U・O）: U の設定のポップアップの中へ動かした「録音バーの置き場所」の欄（data-row も「録音バーの置き場所」に）に O-4 の名前と8つの選択肢を当てた。
// 見える中身が変わるのは設定の画面（RETAKE にある）だけ。値を今の app.html に合わせた
// 0.9.0 O-2・O-4 の点検の直し: ドラッグで吸い付いた置き場所を main から受けて #pillPos に入れる（onSettingsPatched）のと、保存の applied の
// pillSlot を #pillPos に戻す（FIELD_IDS）を、<script> の中だけに足した（要素・文・CSS は変えていないので見た目もページの長さも変わらない。
// RETAKE は今のまま足さない）。値を今の app.html に合わせた
// 0.9.0 見た目の直し（利用者に見せる前の見直し）: 設定のポップアップの捲り棒を × の下から角の丸みの内側までにし（scrollbar-gutter: stable）、検索の間は
// ［データ保存先を開く］を外し、モック 案C に合わせた（検索の虫めがね・名前が左で入力が右の行・キーの形の箱のホットキー・項目の見出し 20px・
// 項目の見出しと同じ言葉のカードの見出しを出さない）。CSS はどれも設定のポップアップの中（#tabSettings・.setpane・.setsearch・.hkbox・.frow）だけで、
// 見える中身が変わるのは設定の画面（6枚とも RETAKE にある）。議事録・音声入力・録音中のページ・検索の窓は要素も文も CSS も変えていないので
// 基準のまま比べる。値を今の app.html に合わせた
// 同じ直しの続き: 設定の入力とボタンの行（スピーカーの欄とボタン 2 つ）が右の列で折り返したので、行の幅の上限を 460px に（設定の画面だけ。RETAKE にある）。値を今の app.html に合わせた
test('基準の画像（test/shots/win32）は今の app.html で撮ったもの（app.html を変えたら撮り直しを確かめる）', { timeout: 5000 }, () => {
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.html'))).digest('hex');
  // 0.9.1 Q-3（D29）: 設定の項目「録音」にカード「話し声が無いとき」（チェックと選ぶ欄）を足した。見える中身が変わるのは settings-record-light で、
  // RETAKE に入れた（設定のほかの画面は項目「一般」を開くので変わらない）。値を今の app.html に合わせた
  // 0.9.1 Q-4（D29）: 録音中のページの頭に「会議は終わりましたか？」の帯（#liveQuietAsk。quiet が無ければ hidden）と、その CSS（.quiet-ask だけ）を足した。
  // 撮る今の録音中のページは quiet が無いので見た目は変わらない。帯の出た画面は Q-5 で足して RETAKE に入れる。値を今の app.html に合わせた
  // 0.9.2 I-1: 設定の左の列の下の［ヘルプセンター］を「ヘルプ」にして出した（HELP_SITE_LIVE を真に・口の名前の回り道をやめた）。見える中身が変わるのは
  // 設定の 7 枚で、どれも RETAKE に入れた。ほかの画面は設定のポップアップを開かないので変わらない。値を今の app.html に合わせた
  // 0.9.2 I-2: 設定の「録音」と「要約」の説明を1行にし、ⓘ の吹き出しを足した（CSS・吹き出しの開け閉め・検索）。検索で外した 2列の行が CSS で消えなかった
  // のも直した（.set-miss の詳細度）。見える中身が変わるのは設定の画面で、どれも RETAKE にある。値を今の app.html に合わせた
  // 0.9.2 I-3: 「アカウント」「一般」「オフライン」「更新」の説明も1行にし、ⓘ の吹き出しを足した（ログインの行は2列に）。見える中身が変わるのは設定の画面で、
  // どれも RETAKE にある。値を今の app.html に合わせた
  // 0.9.2 I-4: 吹き出しを開いたときに上にも下にも収まらなければ ⓘ を右の列の上へ捲る・書体の読み込みの後に置き直す（<script> の中だけ）。撮る吹き出しの画面は
  // どれも RETAKE にある。値を今の app.html に合わせた
  // 0.9.3 M-0（持ち主の答え D54）: 録音中のページのボタンを［オフラインモード］、設定の項目「オフライン」を「ローカル AI」と呼び、左の列を 196px に
  // 広げた（文と .setnav の幅だけ）。見える中身が変わるのは設定の 16 枚と録音中のページの 7 枚で、どれも RETAKE に入れた。議事録・音声入力・検索の窓は
  // 変わらない。値を今の app.html に合わせた
  // 0.9.3 M-3: main の app:open-settings（パネルの「会議の検出の通知の設定…」）を受けて設定の項目を開く受け口を <script> の中だけに足した（要素・文・CSS は
  // 変えていないので見た目は変わらない）。値を今の app.html に合わせた
  // 0.9.3 M-4: ［設定］→［録音］の頭にカード「会議の検出」（トグルと、通知を出さないアプリの札。札の CSS .chip）を足し、パネルから開いたときにその行を見せる。
  // 見える中身が変わるのは設定の「録音」の画面と検索「マイク」の画面で、どれも RETAKE にある。値を今の app.html に合わせた
  // 0.9.3 M-5: main が送る音の大きさ（meeting:level）を受ける受け口を <script> の中だけに足した（見た目は変わらない）。値を今の app.html に合わせた
  // 0.9.3 M-6: 録音中のページの「文字起こし」の右に音の波（#liveWaveBox・CSS .lwave・#liveWave）と、文字起こしの一番下の「聞き取り中…」（.livetail）を足した。
  // 見える中身が変わるのは録音中のページの 7 枚で、どれも RETAKE にある（保存したページ・設定・音声入力・検索の窓は波を出さないので変わらない）。値を今の app.html に合わせた
  // 0.9.3 M-4 の CI の直し（CI run 39745472232）: 出さないアプリの札を .chip でなく .mutechip で描く（.chip の規則を足すと検索の窓の絞り込みの札の形まで
  // 変わり、search-palette-light が基準と違った）。検索の窓は 0.9.2 の基準と同じに戻る。値を今の app.html に合わせた
  // 0.9.3 M-6 の撮った画面の直し（CI run 39751610440）: 「聞き取り中」の行を区間の行と同じ並びにした（CSS .livetail だけ）。変わるのは録音中のページの画面で、
  // どれも RETAKE にある。値を今の app.html に合わせた
  // 0.9.3 持ち主の答え D55: 記録の行に押せない札「オフラインモード中」（#meetingLocalOnlyState・CSS .offpill。オフラインモードの会議のときだけ出る）と、
  // 記録の行の括弧の中の「オフライン」（liveTitleText）を足した。今の録音中のページの画面はオフラインモードでないので見た目は変わらず、オフラインモードの
  // 画面（live-offline-light・live-offline-dark）を足して RETAKE に入れた。値を今の app.html に合わせた
  // 0.9.4 S-3: 録音を止めた後の待ちのボタンを［文字起こしを後回しにして要約］にし、確かめの文と「後回しにしました」の行を替えた（止めた後の待ちの
  // 画面は撮っていないので、撮る画面は変わらない）。値を今の app.html に合わせた
  // 0.9.4 S-4: 遅い会議の「聞き取り中」の行を「音声を残しています（会議の後で文字起こしします）」にする分かれ道を <script> に足した（遅くない会議の
  // 見た目は変わらない。遅い会議の画面は S-8 で足す）。値を今の app.html に合わせた
  // 0.9.4 S-7（決めたこと 19〜21・持ち主の答え Q9）: 設定の「ローカル AI」に行「この PC の速さ」（［速さを測る］・勧めるスレッド数と［この数にする］）と
  // 閉じた details「軽いモデルと精度」（表・取り込む・使う・戻す・手の組のパスの案内）と CSS .alttable を足した。見える中身が変わるのは設定の
  // 「ローカル AI」の画面と検索の画面で、どれも RETAKE にある（settings-offline-light・settings-search-light）。測った画面は S-8 で足す。値を今の app.html に合わせた
  // 0.9.4 M-0: 0.9.3（746ea67・6e79416）を merge した（0.9.3 の D55 と 0.9.4 の S-3・S-4・S-7 の app.html の直しが両方入った）。値を merge の後の app.html に合わせた
  // 0.9.4 S-7R（持ち主の答え Q15・Q26）: S-7 を revert して「この PC の速さ」の行と「軽いモデルと精度」を外した（設定の画面は 0.9.3 の基準と同じに戻る）。値を今の app.html に合わせた
  // 0.9.4 W-1: 録音中のページの波を録音バーと同じ5つの灰色の点（5本がそれぞれ揺れる）にした（CSS #liveWave・点の数・levelBars）。見える中身が変わるのは
  // 録音中のページの画面（RETAKE にある: W1_094）。値を今の app.html に合わせた
  // 0.9.4 R-1（持ち主の答え Q25）: 設定の項目の名前を「ローカル AI の設定」から「ローカル AI」にした（左の列・隠した見出し・項目の名前・文の中）。見える中身が
  // 変わるのは設定の画面（RETAKE にある: R1_094）。値を今の app.html に合わせた
  // 0.10.0 C-3（MR8・D34）: 項目「要約」にカード「Claude との連携（MCP）」と、要約（Claude Code）の吹き出しに Sonnet の1行を足し、左下の知らせの
  // action settings-summary を足した。見える中身が変わるのは項目「要約」を写す画面（settings-summary-light・settings-info-claude-light。RETAKE にある）と、
  // 足した2枚（settings-mcp-light・settings-info-mcp-light）。値を今の app.html に合わせた（前の値は 40052bfc…）
  // 0.10.0 L-1（D58）: ページの「···」のメニューに［リンクを写す］（押したときだけ作る項目と、その <script>）。見える中身が変わるのはメニューを開いた画面
  // （page-menu-link-light・page-menu-link-dark。足して RETAKE に）だけ（ほかの画面はメニューを閉じている）。値を今の app.html に合わせた（前の値は cf1634c0…）
  // 0.10.0 L-2（D58・D70）: 左の一覧の見出し「議事録」の行の右に［選ぶ］（見出しの行に重ね、一覧の位置は変えない）・選んでいる間の頭の枠・行のチェックボックス。
  // 見える中身が変わるのは左の一覧が写る本体の画面（SH-1 の表で RETAKE にある）と、足した list-select-light・list-select-dark。値を今の app.html に合わせた（前の値は c33e797e…）
  // 0.10.0 LN-1（D72）: natsu:// のリンクの照らしの写し parseNatsuLinkView を <script> の中だけに足した（要素・文・CSS は変えていないので見た目は変わらない。
  // RETAKE は足さない）。値を今の app.html に合わせた（前の値は e98ee8b8…）
  // 0.10.0 LN-4（D72・決めたこと 145・148）: リンクで開いたページの箇所を 3 秒だけ地の色で示す（.linkhit。リンクで開いたときだけ付く）・検索の窓に貼ったリンクの行
  // （貼ったときだけ出る）を足した。撮る画面には出ないので見た目は変わらない（RETAKE は足さない）。値を今の app.html に合わせた（前の値は 2776757e…）
  // 0.10.0 H-1a（HC2）: カード「Claude との連携（MCP）」の吹き出しの「ヘルプで詳しく見る ↗」の記事を start/claude-mcp に（属性だけ。見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は 2b0ba2e1…）
  // 0.10.0 LS-2 で意図して変えた: 要約の欄の鍵（欄の頭の一言・読むだけの形・summary:running。D63・D69）。変わるのは鍵のかかったページだけ
  // （page-summary-lock-light を足して RETAKE に）。値を今の app.html に合わせた（前の値は 61cb7146…）
  // 0.10.0 LS-3 で意図して変えた: 「ローカル AI」のカードから要約の欄（詳細設定の llama の行・起動テスト）を外し、頭の1行と取り込みの欄の文から「要約」を外した（D59）。
  // 変わる画面は settings-offline-light（RETAKE にある）。値を今の app.html に合わせた（前の値は 04d522ab…）
  // 0.10.0 LS-5 で意図して変えた: オフラインモードの押した後の行・準備の無い PC の行・文字起こしの吹き出しの1行を守秘の約束でない文に（D62）、取り込みのボタンの数を今の計算に（D59）。
  // 変わる画面は live-offline-light・live-offline-dark・settings-info-stt-dark・settings-offline-light（どれも RETAKE にある）。値を今の app.html に合わせた（前の値は 003e98d9…）
  // 持ち主の答え（2026-10-23）で意図して変えた: カード「Claude との連携（MCP）」の頭の1行から「Claude Code」を外した（D64）。変わる画面は settings-summary-light・
  // settings-info-claude-light・settings-mcp-light・settings-info-mcp-light（どれも RETAKE にある）。値を今の app.html に合わせた（前の値は 9a700bc9…）
  // 0.10.1 CD-3（D84・D85）: カード「Claude との連携（MCP）」の断った文（RN1・RN2）・確かめないまま変えた文（RN5）を足し、動いているときの頭の文（RN3）を書き直した。
  // 撮る今の画面は「登録していない・動いていない」の形で #mcpMsg が空なので見た目は変わらない。新しい文は足した settings-mcp-running-light（RETAKE）に写る。
  // 値を今の app.html に合わせた（前の値は 13470282…）
  // 0.10.1 点検の直し（Ruling R8）: どこかのファイルに natsu が残っていれば（main の答えの hasEntry）［登録を外す］を出す1行を足した。撮る画面の答えに hasEntry は
  // 無いので見た目は変わらない（RETAKE は足さない）。値を今の app.html に合わせた（前の値は 2c44162a…）
  // 0.11.0 P-12（R15）: 種類の欄の頭に「自動（文字起こしから判定）」、自動と決まらなかったページの灰色の文。変わる画面は種類の行を写す画面（ADDED_110）。
  // 値を今の app.html に合わせた（前の値は 4130627a…）
  // 0.11.0 V-1: 行の名前「会議の種類」・「メモの型」・群・録音中の種類の行と一言・手引き・札。変わる画面は ADDED_110。値を今の app.html に合わせた（前の値は 1b081c36…）
  // 0.11.0 V-2: 要約の画面の並び（orderForView）・つまみの番号・打ち合わせの質のカード・コピーの順。変わる画面は ADDED_110。値を今の app.html に合わせた（前の値は c114b59f…）
  // 0.11.0 V-3: 設定のカード「打ち合わせの質」。変わる画面は ADDED_110。値を今の app.html に合わせた（前の値は 4ee8365f…）
  // 0.11.0 V-4: 種類の横の題名からの一言（初めは隠れている。見た目は変わらない）。値を今の app.html に合わせた（前の値は fa63fba9…）
  // 0.11.0 H-1b: #setPopQuality の［ヘルプで詳しく見る ↗］を記事 summary/meeting-quality に付け替えた（見た目は変わらない）。値を今の app.html に合わせた（前の値は 13c2c317…）
  // 0.11.0 V-5: 会議の種類のプルダウンの群の見出し（<optgroup>）を外した（持ち主の画面の確かめ）。変わる画面は page-type-light・page-type-dark（ADDED_110）。値を今の app.html に合わせた（前の値は e58d2778…）
  // 0.11.1 LG-4（LG2・LG3）: サイドバーの頭のロゴを箱の中のリスにした（path の d と印・色の CSS 2行・海の色の注）。変わる画面はサイドバーの頭を写す本体の窓の 53 枚
  // （ADDED_LOGO の LG4_LOGO）。値を今の app.html に合わせた（前の値は 8d23c411…）
  // 0.12.0 SP-4（D53・D66）: 文字起こしの行をタイムラインの順にし、時刻の後に「自分」「相手」の札（span.spk と CSS の .seg .spk）・PC の側の文ごとの行・
  // 文ごとの行の直し・［コピー］の札・リンクの印の行（R26）。変わる画面は録音中のページの文字起こしの 13 枚と足した notes-script-spk-light（RETAKE_120）。
  // 値を今の app.html に合わせた（前の値は d3620f20…）。SP-4 の撮った画像の確かめで、折り返した行の札が行の高さに伸びていたので .seg .spk に
  // align-self: flex-start を足した（変わる画面は同じ RETAKE_120）。値を今の app.html に合わせた（前の値は 15ff8c69…）
  // 0.12.1 LV-4（決めたこと L15）: カード「会議の検出」の2行目に「会議を出たら自動で止める」（行・ⓘ の吹き出し）と、読み込みと自動保存の1行ずつ。変わる画面は RETAKE_121。
  // 値を今の app.html に合わせた（前の値は 2d669bc1…）
  // 0.13.0 RDY-2（第2部 RD1・RD20）: 録音の前のページ（#readyBar と CSS の #readyState・#readyBar button.action、<script> の中の録音の前の描き方）。録音の前のページは
  // ［＋ 新しい議事録］を押したときだけ出るので、今の撮る画面は変わらない見込み（RDY-3 で撮る画面を足す）。値を今の app.html に合わせた（前の値は 6c70ba30…）
  // 0.13.0 RDY-3（第2部 RD6・RD8・RD10・RD13・RD15）: 録音の前のページから録音に替わる時（メモ欄と種類の行をそのまま・始めた直後の守り）・page:open の受けを pageOpenFromMain の1か所に・読み直したときの録音の前のタブ（<script> の中だけ）。変わる画面は足した RETAKE_130 の3枚。値を今の app.html に合わせた（前の値は dd181948…）
  // 0.13.0 ED-3（決めたこと 20・22）: 要約の［コピー］を blocksMarkdown の写しにし、orderForView の写しに人の見出し（EQ3 (a)）を足した（<script> の中だけ。前の版の要約の見た目は変わらない）。値を今の app.html に合わせた（前の値は b9983662…）
  // 0.13.0 ED-4（決めたこと 15〜19・21・41）: 要約の行の部品を blockRows の1か所にし、Enter の分割・行頭の Backspace・記法・貼り付け・↑↓ と、答えを変わった行だけに当てる描き方（<script> の中と .blk .txt の white-space: pre-wrap。前の版の要約の文は改行も続いた空白も持たないので見た目は変わらない見込み）。値を今の app.html に合わせた（前の値は 3c41e7bd…）
  // 0.13.0 ED-5（E1・E2・決めたこと 23・30・37〜42）: / メニュー（.slashmenu の CSS と描き方）・行の左の ＋（乗せたときだけ。行の外の左の余白に置き、行の並びは変えない。.blk の切る線を 18px に）・Esc・書き直している途中の page:open（<script> の中）。今の撮る画面は変わらない見込みで、変わる画面は足した RETAKE_130 の / メニューの3枚。値を今の app.html に合わせた（前の値は 5fec108a…）
  // 0.13.0 ED-6（E1・決めたこと 18・24）: ⠿ のメニュー（.blockmenu の CSS と描き方・⠿ の title）と、落とした所の上の行の後ろへ入れるドラッグ・savedIndexForDrop の写しを外した（<script> の中）。今の撮る画面は変わらない見込みで、変わる画面は足した RETAKE_130 の edit-block-menu-light。値を今の app.html に合わせた（前の値は 718a2461…）
  // 0.13.0 ED-7（E5・E11・決めたこと 5・6・26〜29）: 見出し1・3（段 2 は前の .blk.heading のまま）・番号付き・引用・区切り線・コールアウトの CSS と描き方・近道（keyAction の写し）。前の版の要約（段の無い見出し・ToDo・箇条書き・テキスト）の見た目は変わらない見込みで、変わる画面は足した RETAKE_130 の edit-types-* の3枚。値を今の app.html に合わせた（前の値は 59b1531e…）
  // 0.13.0 ED-8（EQ4 (a)・決めたこと 35）: ［要約を再生成］の前の確かめ（人が直した行があるときだけ。.askbox の CSS と描き方）。押したときだけ出るので今の撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は 7ece40dd…）
  // 0.13.0 ED-5〜ED-7 の撮った画像の確かめ: / メニューと ⠿ のメニューは開いたときに箱の全部が見える所まで捲る（scrollIntoView。行が窓の下の端に近いと項目が窓の外に出ていた）。値を今の app.html に合わせた（前の値は 32854479…）
  // 2026-10-26 の持ち主の答え 問2（「⠿ の左に並べる」。計画の Ruling R36）: 行の左の ＋ を行の並びの中で ⠿ の左に置いた（.blk .plus の CSS。.blk の切る線は 8px に戻した）。変わる画面は RETAKE_130 の RETAKEN_130 の 10 枚と足した 10 枚。値を今の app.html に合わせた（前の値は ce75391c…）
  // 2026-10-26 の持ち主の答え 点検1（「上に空の行を足す（おすすめ）」。計画の Ruling R37）: 文のある行の頭の Enter で今の行の文を消さず、カーソルを今の行の頭に残す（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は c2964b13…）
  // 2026-10-26 の持ち主の答え 点検4（「どんな手直しでも確かめる（おすすめ）」。計画の Ruling R39）: ［要約を再生成］の確かめをページの印 summaryEdited でも出す（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は e205126e…）
  // 2026-10-26 の持ち主の答え 点検6（「書いている間は切り替えない（おすすめ）」。計画の Ruling R40）: 録音の前のページのメモ・種類の欄に書いている間の保存した page:open は後ろのタブに足す（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 1674e122…）
  // 点検5（作り手が決めた。計画の Ruling R41）: Enter の1回は oplog の1行（splitRow で分けた前の文を削らない・_commit は画面の文が行の文と同じなら送らない。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は d09354eb…）
  // 2026-10-27 の持ち主の答え 点検8（「見えている上の行の後ろに足す（おすすめ）」。計画の Ruling R44）: 文のある行の頭の Enter で、画面で上に見えている行を afterId で送る（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 8a74feb1…）
  // 2026-10-27 の持ち主の答え【時計のずれ】（「録音バーとページの両方を直す（おすすめ）」。計画の Task CLK-3・Ruling R48）: 録音中のページの時計を一時停止の間は止める（mtPausedAt。<script> の中だけ。撮る画面は時計を FIXED_NOW に止めているので変わらない）。値を今の app.html に合わせた（前の値は fe39dd83…）
  // 0.13.1 NE-1（NR5・NR21・EQ10 (a)）: 型の表の写し（SLASH_ROWS にトグルとトグル見出し1〜3・MD_ROWS に「> 」・近道の Ctrl+Shift+7 と Ctrl+Alt+T・TYPED_VIEW にトグル）。変わる画面は / メニューと ⠿ の［変換 ▸］の4枚（RETAKE_131）。値を今の app.html に合わせた（前の値は 4b2c72a2…）
  // 0.13.1 NE-3（決めたこと 22・33）: ［コピー］の blocksMarkdown の写しが子を下げて写し、flattenBlocks の写しを足し、humanEdited が子も見る（<script> の中だけ。子の無い要約の見た目は変わらない）。値を今の app.html に合わせた（前の値は f820e1d1…）
  // 0.13.1 NE-4a（E10・NR15・NR17・TQ1・TQ3）: 入れ子の行（data-depth・data-parent・段ごとの左の余白 --depth の CSS）・Tab と Shift+Tab の字下げ・Esc で ⠿ へ（.blk .grip:focus-visible）と ⠿ の Tab・入れ子の Enter・Backspace・Ctrl+Shift+↑↓・親ごとの番号・木の決まりの写し。子の無い要約の見た目は変わらない見込みで、変わる画面は足した NEW_131 の入れ子の3枚。値を今の app.html に合わせた（前の値は b69d6b3b…）
  // 0.13.1 NE-4b（E5・E10・決めたこと 18・28・NR12・NR16・NR18）: トグルの ▸（.blk .tog の CSS と描き方）・Ctrl+Enter と Ctrl+Alt+T・画面だけの開け閉め（覗き開き）・横の位置で段を選ぶドラッグ（dropSpot の写しと選んだ段から引く落とす線 .dropshift）・トグル見出しの変換と下に足す置き場（NR22）。トグルの無い要約の見た目は変わらない見込みで、変わる画面は足した NEW_131 の edit-toggle-light。値を今の app.html に合わせた（前の値は 9f84f8b3…）
  // 2026-10-28 の持ち主の答え 点検 A（「トグル見出しにしても字下げしない（おすすめ）」。計画の Ruling NR38）: aiSectionHead の写しからトグルでないことの照らしを外した（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は d4f6a5be…）
  // 2026-10-28 の点検 1・3（作り手が決めた。計画の Ruling NR39）: ▸ と Ctrl+Alt+T の前に行の文を全部保存し（commitRows）、隠れた行のフォーカスを見えている先祖の行へ（liftFocus。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 94bb2482…）
  // 2026-10-28 の点検 4（作り手が決めた。計画の Ruling NR40）: ［コピー］の blocksMarkdown の写しで入れ子の見出しを下げず、見出しの後の行は見出しの段から数え直す（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 9d461b3c…）
  // 2026-10-28 の持ち主の答え 点検 B（「少し大きくする（おすすめ）」。計画の Ruling NR45）: トグルの ▸ を 24×24px・印を 16px の線の山形の SVG にした（.blk .tog の CSS と描き方）。変わる画面は NEW_131 の edit-toggle-light（もう取り直し待ち）。値を今の app.html に合わせた（前の値は 15182773…）
  // 2026-10-28 の点検 2（作り手が決めた。計画の Ruling NR46）: 要約の行の文の欄を 6em より細くせず（.blk .txt の min-width）、入らない札は下の行へ右寄せで折り返し（#pNote .blk の flex-wrap・justify-content）、段の左の余白は欄の 40% まで。札が入る幅の行は変わらない見込みで、変わる画面は NEW_131 の入れ子の3枚（もう取り直し待ち）。値を今の app.html に合わせた（前の値は cc24951e…）
  // 2026-10-28 の点検 2 の続き（計画の Ruling NR46）: 文の右の札（担当・期限・出典）と ✕ を1つの箱 .tail に入れ、箱ごと下の行へ折り返す（鍵の間の行も）。変わる画面は NEW_131 の入れ子の3枚と、画面の外の要約が高くなって捲り棒のつまみが変わる notes-page-zoom200-light（RETAKEN_131 に足した）。値を今の app.html に合わせた（前の値は 753aa2ed…）
  // 0.13.2 LN-3（持ち主の答え LA2・LR8）: 帯の［ログイン］（no-login・kept-login）はログインの窓を直に開く（bannerSignIn。<script> の中だけ）。変わる画面は足した NEW_132 の live-banner-signin-light。値を今の app.html に合わせた（前の値は b04bc5e9…）
  // 0.13.2 LN-4（LR20）: 自動で開いたログインの窓でログインできたら設定の「アカウント」の行を読み直す受け口（onAccountChanged。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 444d8a14…）
  // 0.13.2 LN-5（持ち主の答え LA4・決めたこと 8・9）: 保存した議事録のページの「文字起こし」の欄の頭の1行（#pPending・CSS の .pendline と描き方）。待ち行列の無いページには出ないので今の撮る画面は変わらない見込みで、変わる画面は足した NEW_132 の page-pending の2枚。値を今の app.html に合わせた（前の値は 0ea1f255…）
  // 0.13.2 点検の直し 3（計画の Ruling LR38）: 録音が終わったら［もう一度文字起こし］の busy を main に聞き直す（setMeetingUi・onPagePending の refreshPendingBusy。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 05c6bfd4…）
  // 0.14.0 EB-3（計画 docs/plans/2026-10-26-140.md の決めたこと 1〜13）: 要約の欄の元に戻す・やり直す（undoBook の写し・stepGroup・Ctrl+Z と Ctrl+Shift+Z と Ctrl+Y の受け口・打つ手が止まったら保存・再生成の後に列を空に。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は e341fb62…）
  // 0.14.0 EB-4（計画 docs/plans/2026-10-26-140.md の決めたこと 14・17・18・22・R103〜R108）: 行の文の飾り（richText の写し・span で描く・{ rich } で保存・Ctrl+B などの近道・文中の記法・飾りの CSS と9色のトークン）。飾りの無い要約の見た目は変わらない見込みで、変わる画面は足した NEW_140 の2枚。値を今の app.html に合わせた（前の値は 8efef989…）
  // 0.14.0 EB-3 直し（R109）: 元に戻すの画面の直し（断りの符号を message から読む・/ メニューの選びを1歩に・待っている直しの後に列を取る・戻している間は打たせない・押したページ・断られた歩みを戻す・保存の断りを知らせる。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 8e766d9b…）
  // 0.14.0 EB-5（計画 docs/plans/2026-10-26-140.md の決めたこと 19〜21・33・44・R110〜R112）: 道具の帯・リンクの欄・色のメニュー・行の色（⠿ の［色 ▸］・/ の色）と、その CSS。変わる画面は足した NEW_140 の3枚と取り直す RETAKEN_140 の edit-block-menu-light（ほかの撮る画面は行の色も帯も出さない）。値を今の app.html に合わせた（前の値は 99b7970c…）
  // 0.14.0 EB-4 直し（R113〜R115）: 飾りの文字の色の値（重なった地で 4.5:1）・背景の色の行のホバーとフォーカスの地・［コピー］の Markdown の写し・打った文字の飾りと記法と引っ張りの直し。変わる画面は取り直し待ちの edit-marks の2枚（ほかの撮る画面は飾りの色も背景の色の行も出さない）。値を今の app.html に合わせた（前の値は e3a437b3…）
  // 0.14.0 EB-6（計画 docs/plans/2026-10-26-140.md の決めたこと 32・R68・SEC2）: 音声入力の数の欄を数と単位の small の要素で組み（numUnits）、履歴が空のときのホットキーを <kbd> の文字で入れる（<script> の中だけ。要素の形は前の innerHTML の文と同じで、撮る画面 dictation-light は変わらない見込み: R116）。値を今の app.html に合わせた（前の値は 6a1c5c72…）
  // 0.14.0 EB-5 直し（R117）: 行の文に落とした素の文字を入れる（dropRowOf・dropPlain・_dropText）・浮いた箱を欄の幅と見えている所に収める（placeAt・boxAt・色のメニュー）・下線と色だけの行の［コピー］で記号を逃がさない・変換中は帯を出さない・消えた行の帯を隠す・リンクの欄の行を id で探し直す・背景の色の行の .linkhit の線。変わる画面は足した NEW_140 の edit-toolbar-zoom200-light と、取り直し待ちの edit-toolbar-light・edit-color-menu-light（帯と色のメニューの置き場の決め方が変わる）。値を今の app.html に合わせた（前の値は b6e477ab…）
  // 0.14.0 EB-6 直し（R121 (2)）: ${total} の名前の右の acts.length を Number(acts.length) で包んだ（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は fec070e9…）
  // 0.14.0 EK-3（決めたこと 23〜27・R126）: 要約の行の貼り付け（pasteConvert の写し・pasteRow・Ctrl+Shift+V の印）。<script> の中だけで、撮る画面は変わらない（RETAKE に足さない）。値を今の app.html に合わせた（前の値は cf0f6781…）
  // 0.14.0 EK-2 直し（R127・R129）: pasteConvert の写しの Excel の表（openContext）と、DB の too-big で貼り付けの知らせを出す所（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 0b014aac…）
  // 0.14.0 BQ31・BQ32（2026-10-30 の持ち主の答え。R131）: 子の見えている行の文の途中の貼り付けも inside を送る（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は e5d1ae1c…）
  // 0.14.0 EK-4（計画 docs/plans/2026-10-26-140.md の決めたこと 28〜31・R132〜R137）: 要約の行を選ぶ（blockSel・箱の鍵・Shift+クリック・引っ張り・選んだ行の命令とメニュー・写す・貼る）と、選んだ行の地の CSS（.blk.sel）。変わる画面は足した NEW_140 の edit-select の2枚（ほかの撮る画面は行を選ばない）。値を今の app.html に合わせた（前の値は 031da8c6…）
  // 0.14.0 EK-3 直し（R138〜R142）: Ctrl+Shift+V はリンクにしない・区切り線の行の素の貼り付け・行の上限・頼みの全部の 1MB・断られた貼り付けのカーソル・pasteConvert の写しの要素の印の無い HTML（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 3e3a12dd…）
  // 0.14.0 EK-5（計画 docs/plans/2026-10-26-140.md の決めたこと 36・38・R145・R146）: 設定の「ホットキー」のカードの中の窓の中の近道の表（SHORTCUTS の写し・renderShortcuts・.sctable の CSS）と Ctrl+W の受け口。変わる画面は足した NEW_140 の settings-shortcuts-light と、カードが伸びる RETAKEN_140 の settings-light・settings-dark・settings-zoom200-dark。値を今の app.html に合わせた（前の値は 5c9ab75e…）
  // 0.14.0 EK-4 直し（R153〜R155）: 選んだ行と区切り線の行の写す・切り取る・貼るをキーで受ける（clipKey・selClipCopy・selClipPaste・rowClipPaste）・選んだまま戻すと選び直す・
  // 選んだ親の子の ⠿・余白の引っ張りの selectstart・検索の窓と確かめの間の Ctrl+W・Ctrl+Tab（<script> の中）と、SHORTCUTS の写しに「要約の行を選んでいるとき」の5行を足した
  // （設定の近道の表が伸びる画面 settings-shortcuts-light・settings-light・settings-dark・settings-zoom200-dark は、もう RETAKE にある）。値を今の app.html に合わせた（前の値は 7a40de06…）
  // 0.14.0 MB-4（計画 docs/plans/2026-10-26-140.md の決めたこと 59〜68・R169〜R177）: メモの欄の textarea をやめ、要約と同じ行の部品にした（memoDoc の写し・editTarget・memoApi・
  // 行の欄の鍵・.memorows の CSS）。変わる画面は足した NEW_140 の memo-blocks の2枚と live-memo-blocks-light と、取り直す RETAKEN_140 の live-ready の3枚・live-type-light・page-type の2枚
  // （ほかの撮る画面はメモのタブを開かない）。値を今の app.html に合わせた（前の値は ef68f9a6…）
  // 0.14.0 EK-6（計画 docs/plans/2026-10-26-140.md の決めたこと 40〜44・R182〜R187）: NaTsu の中の音声入力の入れ先（dictAt・dictWhereAnswer・dictInsert・dictEnd・Esc の document の受け口・
  // summaryBusy の dictAt・pasteRows の覚えた所。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 5375f6c2…）
  // 0.14.0 MB-4 直し（R190）: 録音中のメモの戻しで liveDoc を戻す・メモの行の文中の記法の Ctrl+Z・0.5 秒の下書きへの送り・メモの行の頭の空白・戻している間の守りを欄の鍵で
  // （<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は e1bb7990…）
  // 0.14.0 EK-6 直し（R194）: 検索の窓の Esc の preventDefault・欄の変換中を document で覚える（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 21c7b2dd…）
  // 0.14.0 DQ-3（決めたこと 55・56・BQ27 (a)）: 設定の［録音］の「フィラー除去」の下の「口述の文を AI で整える」（#aiTidy・読み書き）と、履歴の行の［元の文をコピー］。
  // 変わる画面は足した NEW_140 の settings-dictation-light・history-tidy-light と、取り直す RETAKEN_140 の settings-record の3枚。値を今の app.html に合わせた（前の値は bb05491e…）
  // 0.14.0 EK-6 直し2（R201）: 確定の事象が来ないまま欄を離れたら変換中の印を外す document の focusout の受け口（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 5d7e72ff…）
  // 0.14.0 DQ-3 直し2（R202）: 「口述の文を AI で整える」の行を div.checkrow の形にした。変わる画面は RETAKE にある settings-dictation-light と settings-record・settings-info・settings-detect の8枚。値を今の app.html に合わせた（前の値は 6c4823ab…）
  // 0.14.0 DQ-4 直し（R205 (5)）: 辞書の欄（textarea）に話した箇条は印の無い行の文を1行ずつ（dictIntoField に lines。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 64feeb89…）
  // 0.14.0 EK-6 直し3（R207）: 隠れた欄に口述を入れない照らし（dictShown・フォーカスの照らし。<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 07800b9c…）
  // 0.15.0 PH-3（計画 docs/plans/2026-11-03-150.md の決めたこと 18〜23・R24）: サイドバーを木に（pageTree の写し・role="tree" と treeitem・▸ の開け閉めと覚え書き・木のキー・
  // 行の［＋］とメニュー・引っ張って動かす・木の CSS）。子の無い行は今と同じ形で、子のある行と［＋］・落とす印は今の撮る画面に出ない見込み。変わる画面は足した NEW_150 の3枚。値を今の app.html に合わせた（前の値は a4ebbe19…）
  // 0.15.0 PH-4（計画の決めたこと 24・25・R25）: 白紙のページ（頭と本文だけ・本文の手引き・アイコン 📄・題名の手引き）と見出しの［＋］（ふだんは透明）・/ メニューの［ページ］。
  // 議事録の画面は見出しの［＋］が見えないので変わらない見込みで、変わる画面は足した page-blank の2枚と、語の無い / メニューの edit-slash-recent-light。値を今の app.html に合わせた（前の値は 8ed0a8e2…）
  // 0.15.0 PH-3 直し・PH-4 直し（計画の R28・R29。2026-11-03 の点検の Minor）: 木の落とす所はページの印のある引っ張りだけ・document の dragstart／dragend／drop で引っ張りを忘れる・
  // 開け閉めは子のある行の新しい 500 個を覚える・選ぶ形の子のある行の ▸（.ptw の CSS）・行のメニューは入らなければ上へ・白紙のページは種類の判定を聞かない。今の撮る画面には
  // 子のある行の選ぶ形も行のメニューも写らないので変わらない見込み。値を今の app.html に合わせた（前の値は 2365a6e6…）
  // 0.15.0 PR-2（計画の決めたこと 43〜60・R31）: 白紙のページの本文の子ページの行（.blk.subpage と灰色の .gone・行の無い子の一覧 #bodyKids（隠した div を #pNote の後ろに足した）の CSS と描き方・キー・写す・
  // 複製の断り・知らせ）・型の写し（TYPED_VIEW・kidsCanView・blocksMarkdown）に subpage。今の撮る画面には子ページの行が無いので変わらない見込みで、変わる画面は
  // 足した NEW_150 の page-rows の2枚。値を今の app.html に合わせた（前の値は e9b139f1…）
  // 0.15.0 PR-2 直し（計画の R38〜R42。2026-11-03 の 76fb1c4..0828257 の点検）: サイドバーで消した子の行を開いている本文から消して描き直す・開いている行を開き直しても覚える・
  // 子ページの行の上のキーを飲む・⠿ のメニューの［変換 ▸］［色 ▸］を子ページの行で出さない・中に子ページの行のある複製の知らせ（<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は ca1d3f9f…）
  // 0.15.0 PR-2 直し 2（計画の R44・決めたこと 55）: 「このページの中のページ」の行の無い子を引っ張って（・Ctrl+Shift+↑ で）本文に置く（一覧の行の draggable と title・.dragging の CSS・
  // 本文の落とす受け口）。撮る画面に写らない。値を今の app.html に合わせた（前の値は d425ea57…）
  // 0.15.0 PR-2 直し 3（計画の R45〜R48。2026-11-04 の 0828257..a812237 の点検）: 本文の外から引っ張ったページの落とす段・自分の行を除く・やめたときの本文の印を消す
  // （<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は e661e0ea…）
  // 0.15.0 PR-2 直し 4（計画の R49〜R51。2026-11-04 の持ち主の答え）: もう行のある子を本文に落とすのは blockMove・満杯の本文の中に作る・動かし入れたときの知らせ
  // （<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は 03f39669…）
  // 0.15.0 PR-2 直し 5（計画の R52。2026-11-04 の a812237..44f4272 の点検の Minor）: 開いている小さな白紙のページの中に作るときは本文を読み直さない
  // （<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は eb23b21c…）
  // 0.15.0 PH-5（計画の決めたこと 22・26〜28・R54）: パンくずの祖先の段と「…」・議事録の子ページの一覧（#pKids）・［移動先…］の窓（#movePop）・「新しいページ」（#newPop）・
  // 「···」と行のメニューの［移動先…］・Ctrl+Shift+N・Ctrl+Shift+U・SHORTCUTS の写しの行。変わる画面は足した NEW_150 の4枚と RETAKEN_150 の settings-shortcuts-light・
  // page-menu-link の2枚（edit-slash-light・dark は計画の表のとおり取り直し待ちに入れた）。値を今の app.html に合わせた（前の値は 1c6fedc2…）
  // 0.15.0 PH-5 直し 2（計画の R56〜R58）: 窓の間の近道の照らし・パンくずの描き直しの省き・窓の mousedown・選んだ後のフォーカス・録音の状態の描き直し
  // （<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は 5f265eec…）
  // 0.15.0 PH-5 直し 3（計画の R59）: 「新しいページ」は窓を見せてから項目にフォーカスする（<script> の中だけ）。値を今の app.html に合わせた（前の値は 0d9ce3c2…）
  // 0.15.0 PH-6（計画の決めたこと 30〜32・R60）: 削除の確かめの文・子孫のタブを閉じる・［🗑️ ゴミ箱］（ゴミ箱に何かあるときだけ。.side-row[hidden] の CSS）とゴミ箱の窓（#trashPop）。
  // ゴミ箱が空の今の撮る画面は変わらない見込みで、変わる画面は足した NEW_150 の trash-pop-light。値を今の app.html に合わせた（前の値は 2845f0bd…）
  // 0.15.0 PH-5 直し 4（計画の R61・R62）: 木の行の［移動先…］の後のフォーカス・窓の mousedown の照らし・見えているフォーカスの先・「新しいページ」の描き直しの照らし・パンくずのフォーカスの戻し先
  // （<script> の中だけ。撮る画面に写らない）。値を今の app.html に合わせた（前の値は f73b9737…）
  // 0.15.0 PH-7（計画の決めたこと 33・HR19・R63）: 検索の結果の子ページの2行目の「場所: 親 / 子 ・ 」と、［アクション］の白紙のページの ToDo の「（白紙のページ）題名」
  // （<script> の中だけ。撮る画面の種は最上位の議事録だけなので写らない見込み）。値を今の app.html に合わせた（前の値は f5eab969…）
  // 0.15.0 PH-6・PH-7 直し（計画の R66・R67）: 白紙のページの rowTitle は日付だけ（撮る画面の種に白紙のページの検索の結果は無く、行の title は写らない）・
  // ［戻す］の aria-label・ゴミ箱の窓の読み直しのフォーカス（<script> の中だけ）。値を今の app.html に合わせた（前の値は 8b6e11c0…）
  // 0.15.0 PL-3（計画の決めたこと 35〜42・U2・U5・U6）: ページの頭のアイコンを押せるボタンに（#pIcon）・アイコンの選び（#iconPop）・
  // 「···」の［全幅］［小さい文字］［書体 ▸］と #pageWrap の look-* の CSS・タブのアイコンを CSS の attr(data-icon) で描く（議事録は今までどおり 🎙️）。
  // 変わる画面は足した NEW_150 の icon-pop-*・look-*・page-menu-look-light の見込み。値を今の app.html に合わせた（前の値は f4444d21…）
  // 0.15.0 PL-3 直し（R77）: 狭い窓の全幅の余白と小さい文字の題名（撮る画面は NEW_150 の look-wide-zoom200-light と足した look-small-zoom200-light）・
  // 並びの ↑↓ と uiState の注（<script> の中だけ）。値を今の app.html に合わせた（前の値は 54fa8c37…）
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「取り直す画面」・D114）: サイドバーの［🎤 音声入力］の行・音声入力のページと履歴・設定の音声入力ホットキーと
  // 自動貼り付けと口述の整えの欄・NaTsu の中の音声入力を消し、「起動と終了」の説明・ⓘ の3つの文・近道の表の下の一言（WQ3）を直した。変わる画面は RETAKE_151 の
  // サイドバーの出る app の画面の全部（105 枚）。値を今の app.html に合わせた（前の値は b222a928…）
  // 0.15.1 ND-3 直し（計画の R22 の D）: 使う所の無くなった <script> の中の fold と注釈を消した（要素・文・CSS は変えていないので見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は 2b0b1698…）
  // 0.15.1 ND-1（点検の軽い指摘。計画の R29）: 検索の窓の Esc の <script> の中の注釈から、無くなった音声入力の受け口の文を外した（見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は cef10a7a…）
  // 0.15.1 PS-2（計画 docs/plans/2026-11-04-151.md の「取り直す画面」・D124）: 一覧の見出しを「プライベート」に（押すと畳む・↗・［＋］・［···］のメニュー）・
  // 見出しの右の［選ぶ］を［···］の［ページを選ぶ］へ・［もっと見る］と伸びる余白・ライブラリのタブの題・sideSection の写し。変わる画面は RETAKE_151 の
  // サイドバーの出る app の画面の全部と足した NEW_151 の5枚。値を今の app.html に合わせた（前の値は 69721bc8…）
  // 0.15.1 ND-1・PS-1 直し（計画の R36）: <script> の中の sideSection の写し（名前の順で数を数として並べる・private の中の後の版の項目を残す）。見た目は変わらない。
  // 値を今の app.html に合わせた（前の値は f76cf62f…）
  // 0.15.1 PS-3（計画の「取り直す画面」・D124）: 行の［···］（乗せたときだけ）・行のメニューの6つと近道と最終更新の行・名前を変える欄・Ctrl+Shift+R・近道の表の行。
  // 変わる画面は RETAKE_151 のサイドバーの出る app の画面と、足した side-row-menu-light・side-row-rename-light・設定の近道の表（settings-shortcuts-light）。
  // 値を今の app.html に合わせた（前の値は 4df8fe28…）
  // 0.15.1 PS-2 直し（計画の R42）: 選ぶ形の間はいつも頭の枠と［やめる］（0 件の［リンクを写す］は押せない）・［ページを選ぶ］の後のフォーカス・
  // 見えなくなった行の選びを外す・「最終更新」の間は前後の線を出さない・sideSection の写し（最終更新の日時を木ごとに1回読む）。選ぶ形の 0 件の画面は撮っていない
  //（list-select-* は2件を選んだ形）ので、変わる画面は無い見込み。値を今の app.html に合わせた（前の値は 8e15124d…）
  // 0.15.1 PS-3 直し 2（計画の R43）: 名前の欄の blur はその場で戻す・窓の切り替えでは決めない・無題の欄は空で手引き・空は元の名前・木のキーだけ止める・
  // 行の［···］は aria-hidden・近道の灰色の字は読み上げない（CSS の代わりの文を空に）・［リンクを写す］の後は行へ。見た目は変わらない見込み（side-row-rename-light は
  // 名前のある行で撮る）。値を今の app.html に合わせた（前の値は 6f780a0e…）
  // 0.15.1 PS-4（計画の「取り直す画面」・D125）: ライブラリ（#tabLibrary の頭・探す欄・［＋ 新しいページ］・treegrid の表と CSS・<script> の描き方と行のキー）・
  // 覚えたライブラリのタブを起動で戻す・ライブラリの行の行のメニューと名前を変える欄。変わる画面は足した library-* の4枚（ほかの画面はサイドバーと同じ見た目）。
  // 値を今の app.html に合わせた（PS-3 直し 2 の後に作り直したので、前の値は 12e5e607…）
  // 0.15.1 PS-4 直し（計画の R44）: 押している間は一覧を描き直さない・ライブラリから開いた後はタブへ・［移動先…］はライブラリの行へ戻る・並べ替えの矢印を読み上げない
  //（CSS の代わりの文を空に）・選ぶ形はサイドバーだけ・キーは描いた行で動く。見た目は変わらない見込み。値を今の app.html に合わせた（前の値は 8f86330e…）
  // 0.16.0 DV-1（計画 docs/plans/2026-11-04-160.md の決めたこと 24〜32・47・51・R47〜R55）: データベースのページの表（#pDb と .db* の CSS・dbModel と dbView の写し・
  // 見える行だけ描く表・表のキー・行を足す・選ぶ・消す・並べる・Ctrl+Z）と SHORTCUTS の写しの表のキーの行。変わる画面は足した NEW_160 の3枚と、近道の表が伸びる
  // RETAKEN_160 の4枚（どれも RETAKE にある）。ほかの画面の種にデータベースは無いので変わらない見込み。値を今の app.html に合わせた（前の値は b222a928…）
  // 0.16.0 DV-2（計画の決めたこと 10〜14・25・52・R63〜R70）: 列の見出しのボタンと列のメニュー・右端の［＋］・⚙ ビューの設定（消した列）・種類ごとのセルの書き手（選びの窓・暦・
  // チェック・数値）・URL とメールと電話の値のリンク・写す・貼る と、その CSS。変わる画面は足した NEW_160 の db-colmenu・db-cell-select・db-cell-date と、
  // 見出しに［＋］と ⚙ が増える db-table の3枚（どれも RETAKE にあり、まだ基準が無い）。値を今の app.html に合わせた（前の値は 09dcf07e…）
  // 0.16.0 DV-1 直し（rv44・R72）: 表の読み直し（確かめの引き継ぎ・断られたら前のまま）・描き直しの窓のずれ・フォーカスで捲らない・日付の「期間」・Ctrl+Tab・
  // 行のチェックの Tab（<script> の中だけ。撮る画面の種では見た目は変わらない見込み）。値を今の app.html に合わせた（前の値は 5144215e…）
  // 0.16.0 DV-3（計画の決めたこと 15〜23・R74〜R81）: ビューのタブ（［＋］・「他 n 件」・引っ張る・タブのメニュー）・設定の窓（並べ替え・絞り込み・グループ・列の表示）・
  // グループの頭・リスト・見出しの幅の取っ手と引っ張り・下の集計のボタン・中の検索の欄と、その CSS。変わる画面は足した NEW_160 の db-list・db-filter・db-group・db-views と、
  // 下の集計の欄と［＋］と検索の欄が出る db-*（どれも RETAKE にあり、まだ基準が無い）。値を今の app.html に合わせた（前の値は 6bd88bbe…）
  // 0.16.0 DV-2 直し（rv46・R82〜R86）: 暦を決める道（ほかのセル・窓の外・捲る）・同じ日の終わりの時刻・選びの窓の Tab と書けなかった選び・［列の値を変える ▸］のチェック・
  // メールの引数・接頭辞の NFKC・題名の貼り付け・見せる文字の読み（dbModel の写し）・ユーザーの候補の noPrivate（<script> の中だけ。撮る画面の種では見た目は変わらない見込み）。
  // 値を今の app.html に合わせた（前の値は e66e3ebd…）
  // 0.16.0 R87（2026-11-09 の持ち主の答え）: 写すリンクの1行（議事録でないページは「NaTsu の「題名」」。<script> の中だけ）。値を今の app.html に合わせた（前の値は b1227f31…）
  // 0.16.0 DV-3 直し（rv48・R88・R89）: 設定の窓の NodeList・フォーカスを戻す・タブのキーと1行の CSS（.dbtab の flex: none・nowrap）・暦の mousedown と focusout・
  // グループの［＋］・［グループ］の窓の 200。変わる画面は db-views-light（タブが縮まず「他 n 件」）と db-filter-light（並べ替えを足した後に絞り込みの窓）。値を今の app.html に合わせた（前の値は 292cd7c7…）
  // 0.16.0 DV-4（決めたこと 26・R90〜R93）: 行のページ（列の値の並び・本文・パンくず）・題名のセルの［開く］（行に乗ったときと選んだセルで見せる）・行のメニュー・近道の表の3行。
  // 変わる画面は db-row-page-light（新）と近道の表の設定の4枚（RETAKE にある）。表の画面は［開く］が隠れていて変わらない見込み（選んだセルは状態の列）。値を今の app.html に合わせた（前の値は 6585989c…）
  // 0.16.0 DV-3 直し2（rv49・R95）: 「他 n 件」・［＋］・中の検索・⚙ の CSS（縮めず1行）・タブを入れる幅・見出しのチェック・グループの［＋］・選びの窓の focusout。
  // 変わる画面は db-views-light（「他 n 件」が1行・検索の欄が縮まない。RETAKE にある）。値を今の app.html に合わせた（前の値は 31ee7509…）
  // 0.16.0 R96（2026-11-09 の持ち主の答え）: SHORTCUTS の写しにビューのタブの2行・［グループ］の窓の 200 を越えた一言（.dbgmore）・切れたタブの吹き出し。
  // 変わる画面は近道の表の設定の4枚と db-views-light（長い名前のビュー。どれも RETAKE にある）。値を今の app.html に合わせた（前の値は 46b7ecf6…）
  // 0.16.0 R97（2026-11-09 の持ち主の答え・M14）: 行の本文の /ページ・木に行の中のページを入れない・パンくずの行の段・Ctrl+Shift+U（<script> の中だけ）。
  // 撮る画面の見た目は変わらない（撮る画面に行の中のページは無い）。値を今の app.html に合わせた（前の値は fe842593…）
  // 0.16.0 DR-1（決めたこと 33〜38・R98・R99）: リレーションのセルの「📄 題名」・選びの窓・［リレーション］の窓・サブアイテムの ▸ と字下げと灰色の行・「···」の［サブアイテム］・
  // 行のメニューの［サブアイテムを足す］と、その CSS。データベースの無い画面は変わらない。表の画面は今の種にリレーションの列もサブアイテムも無いので変わらない見込み。
  // 変わる画面は足した db-relation-light・db-subitems-light（NEW_160・RETAKE）。値を今の app.html に合わせた（前の値は e716c1a7…）
  // 0.16.0 DX-1（決めたこと 42〜45）: サイドバーのデータベースの 🗃️（辞書に1つ足した）・行を一覧に入れない・データベースに［＋］と中へ落とす印が無い・行のメニューの
  // ［中にデータベースを作る］・Ctrl+Shift+N の［🗃️ データベース］・データベースの削除の確かめ・戻した行のタブ。変わる画面は足した sidebar-db-light（NEW_160・RETAKE）と
  // new-pop-light（RETAKEN_160・RETAKE）。アイコンの選びの「物」に 🗃️ が1つ増えるが、icon-pop の2枚は窓の頭（最近使ったものと「顔」）を撮るので変わらない見込み。
  // 値を今の app.html に合わせた（前の値は 0b49b13a…）
  // 0.16.0 DX-2（決めたこと 44・46・R102）: 検索の窓のデータベースの行の当たり（「場所: 🗃️ …」）とデータベースの2行目（日付だけ）・［ゴミ箱］の窓の行のまとまり（「行 題名（データベース名）」・
  // 「ほかの行 n」）と［戻す］の後の表の読み直し。変わる画面は足した trash-pop-rows-light（NEW_160・RETAKE）。今の種の検索とゴミ箱の画面にデータベースは無いので変わらない。
  // 値を今の app.html に合わせた（前の値は ceb6d6a6…）
  // 0.16.0 DR-1 直し2（MQ2・R108）: サブアイテムを入れている間は、2つの列の列のメニューの［削除］を灰色に（<script> の中の1行だけ）。撮る画面の列のメニューは
  // サブアイテムの無い表なので見た目は変わらない。値を今の app.html に合わせた（前の値は 4b033cb5…）
  // 0.16.0 の CI 直し（R114）: 録音中のページの時計は字が変わったときだけ書く（<script> の中の1行。見た目は同じ字）。live-wave-dark の2枚目の角の4画素が
  // 揺れなくなる（基準との比べは色の差 2 までなので、どちらの描き方でも基準と同じ）。値を今の app.html に合わせた（前の値は 477dc4fc…）
  // 0.16.0 DL-1 (2a)（R111・R115）: 表ごとの状態（dbTables・dbBind・dbUse）と、白紙のページの本文のインラインの表（頭の 🗃️・題名の欄・⤢・灰色の行・
  // 15 行の高さの表）と、その CSS。データベースのページの表は同じに描く。変わる画面は足した db-inline-light（NEW_160・RETAKE）。値を今の app.html に合わせた（前の値は 39d03ec4…）
  // 0.16.0 DL-1 (2b)（R116）: 本文のリンクドビュー（dbview の行に表・自分のタブ）・/データベース と /リンクドビュー（窓とその CSS）・行のメニューの［インラインにする］
  // ［ページの行に変える］・知らせ2つ・データベースのページの題名の db.setTitle。変わる画面は足した db-linked-light（NEW_160・RETAKE）。/ メニューの撮る画面は議事録の本文で、
  // ［データベース］［リンクドビュー］は白紙のページの本文だけなので変わらない（R116 (h)）。値を今の app.html に合わせた（前の値は c98972e0…）
  // 0.16.0 DL-1 (2b-2)（R117）: サイドバーと本文の間の引っ張り（<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 0581351a…）
  // 0.16.0 DL-1 (3)（R118）: 題名のセルの Alt+→・Alt+←・選びの窓の Ctrl+Enter（<script> の中）と近道の表の写しの2行・Shift+F10 の説明。変わる画面は設定の近道の表の4枚で、
  // DV-1 からもう取り直し待ち（RETAKEN_160）。値を今の app.html に合わせた（前の値は e9ea75c3…）
  // 0.16.0 R119 (a)（rv51 M4）: 開いたサブアイテムの行は 2,000 まで（subOpenAdd。<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は c530ad6b…）
  // 0.16.0 R120（rv53 I-1）: 本文の表の中の dragover・drop を #pNote が扱わない（<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 88aef33d…）
  // 0.16.0 R120 (a)（rv53 I-2）: 本文の ↑・↓ はインラインの表・リンクドビューの行を飛ばす（<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 2dbe9b43…）
  // 0.16.0 R120（rv53 I-3）: 同じデータベースのほかの本文の表も読み直す・ゴミ箱から戻した行はその表を読み直す（<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 6e256433…）
  // 0.16.0 R120（rv53 の軽い 1・2・3・5）: 10 の知らせ・本文の表の題名の欄・選びの窓の Ctrl+Enter・行の中のページの祖先（<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 3124ceb6…）
  // 0.16.0 R120 (c)（MQ3）: 右端の［＋］の末に作成日時・作成者・最終更新日時・最終更新者・ID（<script> の中だけ。変わる画面は無い: 撮る画面に［＋］の窓は無い）。値を今の app.html に合わせた（前の値は a9e60ef8…）
  // 0.16.0 R122（rv55 重要 1・2・軽い 3）: 本文の行・ページの引っ張りは表の上でも本文のもの・題名の欄の読み直しはその表・書いた後は画面の表を全部読み直す
  // （<script> の中だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 2ddbe319…）
  // 0.15.1 を出した main の取り込み（R123）: 両方の直しを合わせた（変わる画面は RETAKE の NEW_160・RETAKEN_160）。値を今の app.html に合わせた
  // 0.16.0 R125（rv56）: データベースの行にも［···］・無題のデータベースの名前の欄・引っ張りの始まりで本文の引っ張りを忘れる・dbLoadSame の終わりの1行・行のメニューの注
  // （<script> の中だけ。［···］は乗せたときとフォーカスのときだけ出る。写り得るのは取り直し待ちの sidebar-db-light だけ）。値を今の app.html に合わせた（前の値は 89262e6b…）
  // 0.16.0 直し（R128）: データベースのメニュー・窓を見える所に収める（dbMenuSpot・dbSeen・置き直し）・メニューの項目と［かつ］［または］の CSS・本文の表の行は中を切らない・
  // 持ち主の答え MQ10 の Ctrl+Shift+N の説明（SHORTCUTS の写し）。変わる画面はデータベースの画面（NEW_160・RETAKE）と設定の近道の表の4枚（RETAKEN_160・RETAKE）。
  // 値を今の app.html に合わせた（前の値は 4593307e…）
  // 0.16.0 直し（R129。rv57）: データベースのメニュー・窓・選びの窓の幅を中身の幅に（CSS）・置いた所と高さの上限を付けた後に測り直す・開いた側のまま置き直す・
  // ［列の値を変える ▸］と行のページの選びの窓も置く・長い名前の項目の「…」と吹き出し。変わる画面はデータベースの画面（NEW_160・RETAKE）。値を今の app.html に合わせた（前の値は 1b2a32c7…）
  // 0.17.0 IG-1: ページのアイコンの絵の表の写し（pageIconPaths。tools/page-icons.js が書く）を <script> の中だけに足した（まだ使わないので見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は ccdf035e…）
  // 0.17.0 IG-2: ページのアイコンの純粋な部品の写し（pageIconView。src/pageIcons.js の写し）を <script> の中だけに足した（まだ使わないので見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は 2544b6df…）
  // 0.17.0 IV-1: ページのアイコンを描く部品（iconEl。SVG の線の絵・currentColor）と、アイコンが出る所の全部（タブの .ti・パンくず・サイドバー・ライブラリ・
  // 検索・ゴミ箱・移動先・新しいページ・子ページの行・インラインの表の頭・リストの行・リレーションのセル）。変わる画面はアプリの画面の全部（RETAKE_170）。
  // 値を今の app.html に合わせた（前の値は 79b18c84…）
  // 0.17.0 PD-1: pageTree の写しに isEmptyBlank を足した（<script> の中だけ。まだ使わないので見た目は変わらない）。値を今の app.html に合わせた（前の値は 8fcd6cd1…）
  // 0.17.0 PD-2: 空の白紙のページのいちばん下の灰色の文と［データベース］（#emptyDb・その CSS・押す・キー・Ctrl+Z で戻す・表へのフォーカス）。変わる画面は足した
  // page-blank-empty-light・page-blank-empty-dark（NEW_170・RETAKE）。空の白紙のページを開くほかの画面があっても、アプリの画面はどれも RETAKE_170 にある。値を今の app.html に合わせた（前の値は f402b450…）
  // 0.17.0 SV-1: pageTree の写しに withViewRows を足した（<script> の中だけ。まだ使わないので見た目は変わらない）。値を今の app.html に合わせた（前の値は 168375fd…）
  // 0.17.0 SV-2: サイドバーの木で開いたデータベースの下のビューの行（.pview・頭の•・押す・キー・印・ビューの命令の後の一覧の読み直し）と、データベースの行の ▸。変わる画面は
  // 足した sidebar-db-views-light・sidebar-db-views-dark（NEW_170・RETAKE）と、ビューのあるデータベースの行が出る画面（アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 001daeb2…）
  // 0.17.0 直し（rv58）: 空のページの［データベース］を DB が断るページ（行の中のページ・祖先がゴミ箱）に出さない・失敗と Ctrl+Z の知らせの出し分け・リレーションのセルの
  // アイコンはいつも行の既定（<script> の中だけ。撮る画面の種はどれもこの形に当たらないので見た目は変わらない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 1e02b4b4…）
  // 0.17.0 MG-1: dbModel と dbView の写しに「議事録」の読む列（mdate・msum）を足した（<script> の中だけ。撮る画面の種に「議事録」データベースは無いので見た目は変わらない）。
  // 値を今の app.html に合わせた（前の値は 37a65077…）
  // 0.17.0 直し（rv59 軽い 8）: 子がゴミ箱にだけある白紙のページに［データベース］を出さない（<script> の中だけ。撮る画面の種はどれもこの形に当たらないので見た目は
  // 変わらない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は dec71caa…）
  // 0.17.0 LK-1: データベースのロック（題名の右の「ロック中」#pLock と［ロックを外す］の窓・「···」の［データベースをロック］・ロック中の灰色の［削除］と
  // 隠す項目・表の右端の［＋］とビューの［＋］・列のメニューの灰色）。題名を .ptrow で包んだ（見た目は同じ）。変わる画面は足した db-locked-light（NEW_170・RETAKE）。
  // 値を今の app.html に合わせた（前の値は bc86612b…）
  // 0.17.0 MG-3: 議事録と議事録の子ページをサイドバーの木とライブラリに出さず、「議事録」の行をいちばん上に固定・パンくずと検索の場所の木・中の議事録の［移動先…］
  // （撮る画面の種は移し替えの前の形のまま: R53・M9。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 99685649…）
  // 0.17.0 MG-4・TK-1: 「議事録」の表（読む列の灰色と吹き出し・［＋ 新しい議事録］・議事録の行を議事録のページで開く・空のときの文・［サブアイテム］の灰色）と、
  // 「タスク管理」の担当の候補の「自分」・サイドバーの「議事録」の下の「タスク管理」。変わる画面は足した minutes-db-light・minutes-db-dark・sidebar-minutes-light・
  // tasks-db-light（NEW_170・RETAKE）。値を今の app.html に合わせた（前の値は cb4a91a5…）
  // 0.17.0 TK-2・TK-3: ToDo の行の［タスクにする］［タスクを開く］（乗せる・フォーカスで出す .atag.totask・押す・Enter・変換中の Enter は抜ける・知らせ・Ctrl+Z の歩み）と、
  // 検索の窓の［アクション］のタスクにした行の［タスクを開く］。変わる画面は足した todo-task-light（NEW_170・RETAKE）と ToDo の行のある画面（アプリの画面は
  // どれも RETAKE_170）。値を今の app.html に合わせた（前の値は c0f2fa12…）
  // 0.17.0 RT-2: ［＋ 新しい行］の右の ▾ とテンプレートの窓・［···］・既定の確かめの窓・テンプレートを編集している行のページの帯 #tplBanner・既定のテンプレートで作る
  // ［＋ 新しい行］・表の歩みに tpl.。変わる画面は足した db-template-light（NEW_170・RETAKE）とデータベースの表の画面（アプリの画面はどれも RETAKE_170）。
  // 値を今の app.html に合わせた（前の値は 25a3f6fa…）
  // 0.17.0 IV-2: 選びの窓の［アイコン］［絵文字］のタブ（.ictabs・いつも［アイコン］・←→・Home・End・Tab の輪・探す語を残す・タブごとの最近使ったもの・24px の線の絵）と、
  // 最近使ったものを読む照らし（ic: も残す: rv58 軽い 3）。変わる画面は足した icon-pop-icons-*（NEW_170・RETAKE）と［絵文字］のタブを押した形にした icon-pop-light・
  // icon-pop-dark（アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 0e3038b7…）
  // 0.17.0 IV-3・IV-4: 画面の飾り（サイドバーの［検索］［破棄］［ゴミ箱］［設定］・会議の種類の行・ライブラリのタブ・議事録の項目の行）とコールアウトの印を線の絵に。
  // 変わる画面はサイドバー・ライブラリ・議事録のページ・コールアウトのある画面（アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 4593ce1b…）
  // 0.17.0 直し（rv60 重要 1・軽い 5・軽い 8・軽い 9）: ［リレーション］の窓の両側のチェックの間はロック中のデータベースの項目を灰色・ロック中はテンプレートの［複製］を
  // 出さない・ロック中は見出しの draggable を外す・テンプレートを書いた後に db.get を読み直す（どれも開いた窓か <script> の中だけ。撮る画面の種はどれもこの形に当たらない。
  // アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 0a4e9970…）
  // 0.17.0 IH-1（rv58 軽い 6）: 注釈の中の既定のアイコンの説明（🎙️・📄・🗃️）をアイコンの言い方に（注釈だけ。見た目は変わらない）。値を今の app.html に合わせた（前の値は 688e27d4…）
  // 0.17.0 直し（点検 3 の後の持ち主の答え 問い 4・R82）: ［タスクを開く］で行を開けなければ［タスクにする］と同じに作り直す（<script> の中だけ。撮る画面の種は
  // どれもゴミ箱のタスクを持たない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は ac9e2216…）
  // 0.17.0 直し（持ち主の答え 問い 5 の 1「ページと同じ 1 行にそろえる（おすすめ）」・M20・R85）: 「議事録」の表の議事録の行の［リンクを写す］をページの「···」と同じ1行に
  //（<script> の中だけ。撮る画面に写した字は出ない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は dc6eef07…）
  // 0.17.0 NX-1（決めたこと 78）: メモの写しの見出しの後をテキストに・コールアウトの Enter は最初の子（<script> の中だけ。撮る画面の種はどれも見出し・コールアウトで Enter を押さない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 2e6e54e7…）
  // 0.17.0 NX-2（決めたこと 80・81）: 行頭の Backspace の決まりを写し backspaceAtStartView に・つないだ行の子は liftOut（<script> の中だけ。撮る画面の種はどれも Backspace を押さない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 448209d8…）
  // 0.17.0 NX-2 の続き: 写しの注釈の字だけ（見た目は変わらない）。値を今の app.html に合わせた（前の値は f31d8577…）
  // 0.17.0 NX-3（決めたこと 82）: Ctrl+A の2回目（空の行は1回目）でその欄の行を全部選ぶ（<script> の中）と、近道の表の Ctrl+A の字（KQ5 の承認の字）。見える字が変わるのは設定の近道の表（settings-shortcuts-light・settings-shortcuts-db-light: KQ6 で持ち主が見る）で、アプリの画面はどれも RETAKE_170。値を今の app.html に合わせた（前の値は 1642f1da…）
  // 0.17.0 NX-4（決めたこと 83・84）: ［変換 ▸］から区切り線を外し、灰色の title の2つの字も無くなる・写しの turnMovesKids（開いたメニューと <script> の中だけ。見た目が変わるのは ⠿ のメニューの画面 edit-block-menu-light: KQ6 で持ち主が見る。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 6127f5fe…）
  // 0.17.0 NX-5（決めたこと 85〜87）: 表の Esc（書いた文字を決める・セル → 行 → 選びなし）・セルを押すと行のチェックを外す・書いている間の Tab で次の行へ・暦の Esc（OQ2）・行のページの Esc（<script> の中）と、近道の表の Esc・Tab の字（KQ5 の承認の字）。見える字が変わるのは設定の近道の表（settings-shortcuts-db-light: KQ6 で持ち主が見る）で、アプリの画面はどれも RETAKE_170。値を今の app.html に合わせた（前の値は f82805a8…）
  // 0.17.0 NX-5 の続き: 注釈の字だけ（見た目は変わらない）。値を今の app.html に合わせた（前の値は 204a1a43…）
  // 0.17.0 点検 4（rv61 重要 1・重要 2。計画の R98・R99）: コールアウトの貼り付け・/・＋ の置き場を Enter と同じ enterInside に・行の頭のチェックの Ctrl+Z・↑↓・Enter（dbCheckKey）（<script> の中だけ。新しい字は無く、撮る画面は変わらない。アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は b9ccae15…）
  // 0.17.0 Task G の後半（決めたこと 97・R102。2026-11-17 の持ち主の答え「0.17.0 で線のアイコンにする（おすすめ）」）: データベースの中の検索の欄の頭の 🔍 をサイドバーの［検索］と同じ線の絵（ic:search）に。見た目が変わるのは行が 3 以上のデータベースの表の画面（アプリの画面はどれも RETAKE_170）。値を今の app.html に合わせた（前の値は 54be7e84…）
  // 0.17.1 OD-1（計画 docs/plans/2026-11-18-171.md の決めたこと 1〜7・11・15〜22）: 開いている浮く窓の帳面（popPush・止める押し・Esc）と、データベースの窓・［ロックを外す］を載せた（<script> の中だけ。新しい字は無く、撮る画面はどれも窓を1つだけ開いて撮るので変わらない。RETAKE は無い: 計画の「取り直す画面」）。値を今の app.html に合わせた（前の値は 0505c660…）
  // 0.17.1 OD-2（決めたこと 4・9・10・12・19・M3・M6）: 今閉じる窓（ページの［···］・サイドバーとライブラリの行の［···］・プライベートの［···］・パンくずの［…］・⋮⋮ とその子・/ メニュー・文字の色・リンクの窓・/リンクドビュー の窓）を帳面に載せ、ページの［···］の document の pointerdown を消し、全面の窓を開くときに浮く窓を閉じる（<script> の中だけ。撮る画面は変わらない）。値を今の app.html に合わせた（前の値は 63eafdbe…）
  // 0.17.1 直し（独立した点検の指摘 1・R23）: 帳面が外の押しで欄の blur を呼ぶ間の印（popBlurring）と、暦の focusout の受け口がその間は決めない形（<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は d26defa2…）
  // 0.17.1 直し（独立した点検の指摘 3・R25）: 2回続けた押しの2回目の pointerdown も、止めた押しから短い間に近い所を左で押したときは止める（<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は c66200b0…）
  // 0.17.1 直し（独立した点検の指摘 5・R27）: ペンとタッチの外の押しの止める印を、その押しの click が来るか 350ms まで残す（<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は fa311cba…）
  // 0.17.1 直し（独立した点検の指摘 7・R28）: Esc で戻す開いた部品を Esc の時に引く（設定の窓の ⚙・選びの窓のセル・行のページの値。<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は e192d451…）
  // 0.17.1 直し（独立した点検の指摘 8・R29）: ［要約を再生成］の確かめを開くときに浮く窓を閉じる（<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は fed3db53…）
  // 0.17.1 直し（R31。c764537 の run 44795825187 の electron-smoke の lock の手の NG）: 2回続けた押しの2回目かもしれない pointerdown は受け口に届けないだけにし、既定は止めない（窓が無いときだけ見る）（<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は 0d78f4a9…）
  // 0.17.1 OD-5（決めたこと 23・PQ171-11）: / メニューを通す窓にした（帳面の行の印 pass と、閉じる窓が全部通す窓なら押しを止めない枝。<script> の中だけ。新しい字は無く、撮る画面は変わらない。RETAKE は無い）。値を今の app.html に合わせた（前の値は d5b7ff17…）
  // 0.18.0 CU-1（計画 docs/plans/2026-11-18-180.md の決めたこと 48〜51・CR95〜CR103）: Claude の書き込みの知らせ（claude:wrote の受け口・読み直し・左下の［戻す］［開く］）・
  // 控えのあるページの「···」の［Claude の変更を戻す］と窓 #claudePop（隠した div を #trashPop の後ろに足した）。控えの無いページの「···」は今と同じで、撮る今の画面の種に控えは無いので変わらず、
  // 変わる画面は足した NEW_180 の4枚（RETAKE_180）。値を今の app.html に合わせた（前の値は a075d8f2…）
  // 0.18.0 CH-1（決めたこと 52・CR104）: カード「Claude との連携（MCP）」の頭の1行と吹き出しの2行。変わる画面は項目「要約」を写す RETAKEN_180 の6枚（RETAKE にある）。
  // 値を今の app.html に合わせた（前の値は af722a52…）
  // 0.18.0 点検 3（CR106〜CR113・AQ46）: Claude の書き込みの知らせと［Claude の変更を戻す］の直し（<script> の中）・#claudePop と #trashPop の aria-describedby
  // （見た目は変わらない）・吹き出しの1行目の「データベースへの行の追加と直し」（AQ46 (a)。変わる画面は RETAKEN_180 の項目「要約」の画面で、RETAKE にある）。
  // 値を今の app.html に合わせた（前の値は c2f9934d…）
  // 0.18.0 点検 3 の残り（CR115）: 行のページの題名の打ちかけも、Claude が題名を直していたら Claude の題名のまま（<script> の中だけ。新しい字は無く、撮る画面は変わらない）。
  // 値を今の app.html に合わせた（前の値は 98eff969…）
  // 0.18.0 XE-1（決めたこと 57・CR117〜CR121）: Ctrl+Z の印（typeMarks の写し・undoBook の写しの bookMark・bookStepped・行の印・markRun・memoTextStep。<script> の中だけ。新しい字は無く、撮る画面は変わらない）。
  // 値を今の app.html に合わせた（前の値は 5d64ad81…）
  // 0.18.0 XE-2（決めたこと 58・CR122・CR123）: 何行かの素の文の貼り付け（pasteConvert の写しの fromPlain・pasteRow の下に入れる形・pasteBelow・pasteRows の戻す選んだ所。<script> の中だけ。新しい字は無く、撮る画面は変わらない）。
  // 値を今の app.html に合わせた（前の値は ccc29384…）
  // 0.18.0 XE-3（決めたこと 59・CR124・CR125）: 折り返した行の ↑↓（caretLine の写し・継ぎ目の geom と chars・stepRow の見た目の行と移る先・題名の欄の ↑↓。<script> の中だけ。新しい字は無く、撮る画面は変わらない）。
  // 値を今の app.html に合わせた（前の値は c1c80467…）
  // 0.18.0 XE-4（決めたこと 60・CR127・CR128）: 検索の窓の Ctrl+Enter は後ろのタブ（openPageTab の back・openResult・openLinkRow・近道の表の写しに「検索の窓」の行）。変わる画面は足した search-palette-newtab-light と、近道の表の行が増える設定の5枚（RETAKE にある）。
  // 値を今の app.html に合わせた（前の値は 0465fdbf…）
  // 0.18.0 XE-5（決めたこと 68・AQ31 (a)・CR129）: 文字の色のメニューを通す窓に（popPush の pass: true。<script> の中だけ。新しい字は無く、撮る画面は変わらない）。
  // 値を今の app.html に合わせた（前の値は f1fd2ed7…）
  // 0.18.0 XN-2（決めたこと 61・62・CR135）: サイドバーの行のメニューの並びと［複製］・行の Ctrl+D・近道の表の写しの Shift+F10 の説明と Ctrl+D の行。変わる画面は取り直す side-row-menu-light と
  // 足した side-row-menu-lock-light・side-row-dup-light と、近道の表の行が増える設定の画面（XE-4 の取り直しに入っている。RETAKE にある）。
  // 値を今の app.html に合わせた（前の値は 4681753f…）
  // 0.18.0 XN-3（決めたこと 63・CR137）: 見出し4（型の表の写し・記法の写し・貼り付けとメモの照らしの写し・CSS の .h4）。変わる画面は足した edit-h4-light と、/ メニューに
  // トグル見出し4が増える edit-slash-light・edit-slash-dark（RETAKE にある）。値を今の app.html に合わせた（前の値は e2afe9e9…）
  // 0.18.0 XN-4（決めたこと 64・65・AQ32 (a)・CR140）: / メニューの閉じ方（slashMiss の写し・5つ目で閉じる）と語（型の表の写しと色・［ページ］・［データベース］・［リンクドビュー］の
  // ひらがなの読みを外した）。変わる画面は / メニューを写す edit-slash-light・dark・edit-slash-recent-light（RETAKE にある）。値を今の app.html に合わせた（前の値は 76989c93…）
  // 0.18.0 XN-5（決めたこと 66・AQ15 (a)）: 見出し「プライベート」の印（.ph-mark）は乗せたとき・キーボードのフォーカスのときだけ（CSS）。変わる画面はサイドバーが写るアプリの画面の全部
  // （RETAKE にある: SIDE_180）。値を今の app.html に合わせた（前の値は 7f750f27…）
  // 0.18.0 点検 4（CR148〜CR152）: 帳面の通す窓の opener・構造の命令の印の捨て（typedFold）・読めないときの ↑↓・Ctrl+D の繰り返し・複製の断りの符号（<script> の中だけ。
  // 新しい字は無く、撮る画面は変わらない）。値を今の app.html に合わせた（前の値は cbc56a2d…）
  // 0.18.0 Task G（前半）の直し（CR163）: 「···」のメニュー（.pmenu）の項目を折り返さず（white-space: nowrap）、メニューをいちばん長い項目の幅に（width: max-content）。
  // 変わる画面は「···」のメニューを写す page-menu-claude-light（と足した -dark・-zoom200-light）と、ほかの「···」の画面（page-menu-link・page-menu-look。どれも RETAKE にある: SIDE_180）。
  // 値を今の app.html に合わせた（前の値は 6413b59e…）
  // 0.18.1 PF-2（計画 docs/plans/2026-11-25-181.md の決めたこと 4・CR5・CR6）: 「議事録の文字起こし間隔（秒）」の説明を「（既定30秒。最初の1回は20秒）」に、欄の読み込みと保存の
  // 既定を 30 に（<script> の中）。欄と説明は閉じた［詳細設定］の中にあり、撮る画面には写らない見込み（CI の shots の比べで確かめる）。値を今の app.html に合わせた（前の値は b1922ed8…）
  // 0.18.1 AQ181-15（計画 docs/plans/2026-11-25-181.md の K5・CR34）で意図して変えた: ［設定］→［ローカル AI］の詳細設定の ⓘ の吹き出し（#setPopWThreads）の初期値の字を
  // 「この PC のコア数−2」から「4。CPU の数が 4 以下の PC では 2」に。吹き出しは閉じた［詳細設定］の中で、どの撮る画面も開かない（ヘルプの写真にも無い）ので、撮る画面は変わらない見込み
  // （CI の shots の比べで確かめる）。RETAKE に足さない。値を今の app.html に合わせた（前の値は 39b85728…）
  // 0.18.2 TD-2（計画 docs/plans/2026-11-28-182.md の決めたこと 5・AQ182-5・「取り直す画面（RETAKE）」）で意図して変えた: 初めて「タスク管理」を作った［タスクにする］の知らせの字
  // （<script> の中の TASK_MADE と知らせの分け）。撮る画面は［タスクにする］を押さないので変わらない見込み（R3。CI の shots の比べで確かめる）。RETAKE に足さない。
  // 値を今の app.html に合わせた（前の値は fd39f12d…）
  // 0.20.0 IM-1（計画 docs/plans/2026-12-02-200.md の決めたこと 1・7）で意図して変えた: <script> の中だけ（memoDoc の写しに画像の行・型の表の写しに
  // mediaName と mediaDim・kidsCanView が画像の行に子を持たせない）。画像の行を描く所はまだ無く（IM-3）、撮る画面は変わらない見込み（CI の shots の比べで確かめる）。
  // RETAKE に足さない。値を今の app.html に合わせた（前の値は 83c4bff3…）
  // 0.20.0 IM-3（計画 docs/plans/2026-12-02-200.md の決めたこと 4・5・6）で意図して変えた: メモの画像の行（.imgframe・つまみ・見る画面 #imgViewer の CSS と、
  // 描く・貼る・落とす・/画像・選ぶの <script>）。今の撮る画面には画像の行が無く（新しい CSS は画像の行と見る画面だけに当たる）、変わらない見込み（CI の shots の比べで
  // 確かめる）。RETAKE に足さない（画像の行の画面は IM-3 の撮る画面の commit で足す）。値を今の app.html に合わせた（前の値は d768e064…）
  // 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の決めたこと 12・AQ200-10）で意図して変えた: 設定の［要約（Claude Code）］の ⓘ の吹き出しに1文（メモの画像も、要約のため
  // Claude Code に渡します）を足した。変わる画面は吹き出しを開いた settings-info-claude-light（RETAKE に足した: RETAKEN_200）。値を今の app.html に合わせた（前の値は 75b88555…）
  // 0.20.0 Task G の別のモデルの点検で意図して変えた: 上の1文に「大きい画像が多いときは後ろから外します」を足した（同じ settings-info-claude-light だけが変わる。
  // RETAKE は今のまま）。値を今の app.html に合わせた（前の値は a8930493…）
  // 0.20.0 IM-7（計画 docs/plans/2026-12-02-200.md の決めたこと 14-1・14-3）で意図して変えた: <script> の中だけ（字の行の Ctrl+V の画像を出来事の中のファイルで
  // 受ける道と、クリップボードの画像を読めなかったときの知らせの字）。撮る画面は貼り付けをしないので変わらない見込み（CI の shots の比べで確かめる）。
  // RETAKE に足さない。値を今の app.html に合わせた（前の値は d022f739…）
  // 0.21.0 BD-1（計画 docs/plans/2026-12-08-build.md の決めたこと 3）で意図して変えた: <script> の中だけ（版の後ろに build の印を付ける）。撮る画面は appVersion を
  // 偽の { version: '0.4.0', repo: '' }（build 無し）にしているので変わらない（R4）。RETAKE に足さない。値を今の app.html に合わせた（前の値は 3fa8b821…）
  // 0.21.0 EA-1（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 3）で意図して変えた: ローカル AI の欄に［取り込まない］のボタンと、出す決まり・押したときの受け口。
  // 変わる画面はまだ取り込んでいない人の欄（settings-offline-light。RETAKE_210 に足した）。値を今の app.html に合わせた（前の値は 10603a59…）
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 7・EA-R6）で意図して変えた: カード「ローカル AI」の頭の1行・ⓘ の吹き出しの1行・選んでいない人の状態の行の字。
  // 変わる画面は同じ settings-offline-light（RETAKE_210）。吹き出しを開いた画面は無い。値を今の app.html に合わせた（前の値は bdc3d40a…）。Task G の点検と AQEA-7 で字と続けるボタンの keep を直した（その間の値は 6958a837…・76b80981…・58a4d269…。AQEA-10 で欄の空きの数を係と同じにした）
  // 0.22.0 NT-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 5）で意図して変えた: <script> の中だけ（議事録はどこから開いても新しいタブ: isMeetingPage）。
  // 撮る画面はタブの開き方を通らないので変わらない見込み（CI の shots の比べで確かめる）。RETAKE に足さない。値を今の app.html に合わせた（前の値は 58969352…）
  // 0.22.0 HB-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 7）で意図して変えた: サイドバーの［ヘルプ］と設定の左下の［状態をコピー］。変わる画面はアプリの画面の全部
  // （RETAKE_220 に入れた）。値を今の app.html に合わせた（前の値は 6bb7e5c0…）
  // 0.22.0 CX-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4・「意図して変えるテスト」）で意図して変えた: 設定の「要約」のカードに「要約に使う AI」と、Codex を選んだときだけ
  // 出す ChatGPT（Codex）の2行（既定の Claude Code では hidden）。変わる画面は設定の「要約」（RETAKE_220 にある）。値を今の app.html に合わせた（前の値は 6c140b27…）
  // 0.22.0 AUDIT（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果。AUDIT-C の A5-5・AU-8）で意図して変えた: <script> の中だけ（会議のキーを入れたら保存・
  // ページの Ctrl+C・Ctrl+X を履歴に残さない形で写す）。要素も文も変えていないので撮る画面は変わらない見込み（アプリの画面の全部は RETAKE_220 にある）。値を今の app.html に合わせた（前の値は 02c16fbc…）
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 6・総点検の A5-1・A3-15）で意図して変えた: カード「ローカル AI」の頭の1行と中の字（「PC の中の文字起こし」→「ローカル AI」・
  // ［ローカル AI で試す］・［ローカル AI を取り込む］・記録中の注意）、録音中のページのオフラインモードの説明の「Claude Code で」を外した、ログインの ⓘ と更新の ⓘ の字。
  // 変わる画面は設定の「ローカル AI」・録音中のオフラインモードの画面など（アプリの画面の全部が RETAKE_220 にある）。値を今の app.html に合わせた（前の値は 02fb6161…。点検の後にログインの ⓘ の字を「PC の中（ローカル AI）で」に直した。その前の値は 0bdc6138…）
  // 0.22.0 Task G の持ち主の答え（2026-12-10。計画の TG-R9〜TG-R12）で意図して変えた: ［参照…］で選んだらその場で保存（<script> の中）・ChatGPT（Codex）の行の ⓘ と吹き出し・
  // 帯のボタン［ローカル AI を確かめる］・ログインの ⓘ の字。変わる画面は設定の「要約」（Codex の行は既定では隠れている）・ログインの画面など（アプリの画面の全部が RETAKE_220 にある）。前の値は 828e8890…
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1・4・9）で意図して変えた: <script> の中だけ（Claude Code と ChatGPT（Codex）の行の、窓が開いている間の待つ字と
  // ボタンの止まり・閉じた知らせの受け口・待つ字の終わりの「窓を閉じるとボタンが戻ります。」・Codex の入れる窓は「PowerShell 7 の窓で」）。字が出るのは窓を待つ間だけで、
  // 撮る画面は窓を開かないので変わらない見込み（CI の shots の比べで確かめる）。RETAKE に足さない。値を今の app.html に合わせた（前の値は 4cb3f01f…）
  // 0.22.2 Task O（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 10）で意図して変えた: <script> の中だけ（ChatGPT（Codex）の行の［ChatGPT（Codex）を入れる］を、
  // main が古い版を覚えている印 oldVersion でも出す）。Codex の行は既定では隠れていて、撮る画面に古い版の答えは無いので変わらない見込み（CI の shots の比べで確かめる）。
  // RETAKE に足さない。値を今の app.html に合わせた（前の値は 08fdb97c…）
  // 0.22.2 Task L（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 15・AQ2212-10）で意図して変えた: <script> の中だけ（Claude の行の古いときの字 MCP_SHORT.stale・
  // MCP_LONG.stale を「登録が古くなっています…」に）。撮る画面に古い（stale）登録の形は無いので変わらない見込み（CI の shots の比べで確かめる）。
  // RETAKE に足さない。値を今の app.html に合わせた（前の値は 553b7dea…）
  // 0.22.2 Task C（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 8・AQ2212-4・「意図して変えるテスト」）で意図して変えた: カード「Claude との連携（MCP）」を「AI との連携（MCP）」にし、
  // 頭の1行・吹き出しの字を両方の話に、注意の1行と押した後の字（#mcpMsg）を Claude の行の中へ、行「ChatGPT から読む（試しの機能）」（状態・［ChatGPT に登録］・
  // ［登録を外す］・［ChatGPT（Codex）を入れる］・手で入れる値と［値を写す］・押した後の字）と CSS（.mcp-msg・.mcp-manual・.mcp-values）を足した。変わる画面は
  // 項目「要約」を写す settings-summary-light・settings-mcp-light・settings-info-mcp-light・settings-mcp-running-light・settings-quality-light・settings-info-claude-light（撮る検索の画面
  // settings-search-light の「マイク」は当たりが変わらない見込み）。取り直しは Task G（持ち主の OK の後）で、ここでは RETAKE に足さない。値を今の app.html に合わせた（前の値は f2758c50…）
  // 0.22.2 Task A（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」）で意図して変えた: 書き戻しと戻しの見せる字の「Claude」を「AI」に
  // （#claudePopHead・#claudeNote・#trashNote の字と、<script> の中の「···」の項目・左下の知らせ・戻す前の確かめ・戻せなかった字・打ちかけの字・作成者の名前の写し）。
  // 変わる画面は page-claude-light（左下の知らせと議事録の上の行）・page-menu-claude-light・page-menu-claude-dark・page-menu-claude-zoom200-light（「···」の項目）・
  // claude-pop-light・claude-pop-dark（窓の見出しと注）・trash-pop-light・trash-pop-rows-light（ゴミ箱の注）。データベースの表の画面の作成者は「自分」だけなので変わらない。
  // 取り直しは Task G（持ち主の OK の後）で、ここでは RETAKE に足さない。値を今の app.html に合わせた（前の値は 1e43bee0…）
  // 0.22.2 字の点検（計画 docs/plans/2026-12-12-0.22.2.md の「字の点検と持ち主の答え（2026-12-12）」）で意図して変えた: ChatGPT の行の説明（デスクトップアプリ）と状態・押した後の字、
  // 手で入れる値と［値を写す］と CSS（.mcp-manual・.mcp-values）を外した（AQ2212-14）、ⓘ の吹き出しを 8 箇条に（AQ2212-12）、ChatGPT（Codex）の行の「古いようです」（AQ2212-11。<script>）、
  // ゴミ箱の注（M6）、議事録の上の経路の行の頭を空の .ic.route に（AQ2212-15。CSS と <script>）。変わる画面は settings-summary-light・settings-mcp-light・settings-info-mcp-light・
  // settings-mcp-running-light・settings-quality-light・settings-info-claude-light・trash-pop-light・trash-pop-rows-light・page-claude-light。取り直しは Task G（ここでは RETAKE に
  // 足さない）。値を今の app.html に合わせた（前の値は bff2532f…）
  // 0.22.3 Task D5（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 12・K6）で意図して変えた: 設定の左下の［状態をコピー］の下に［診断を書き出す］のボタンと押したとき（<script>）。
  // 変わる画面は設定の左の列が写る settings- の 26 枚（左下に1行増える）。取り直しは Task G（持ち主の OK の後）で、ここでは RETAKE に足さない（0.22.2 と同じ手順）。
  // 値を今の app.html に合わせた（前の値は 80b05f67…）
  // 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 15・AQ2213-11）で意図して変えた: ［詳細設定］の終わりに「電池と省エネ」の見出しと1行・読みと保存・
  // Windows でないときに隠す（<script>）。変わる画面は［詳細設定］を開いて写す画面だけの見込み（今は無い。足す settings-offline-adv-light・-dark は Task G）。
  // 取り直しは Task G で、ここでは RETAKE に足さない。値を今の app.html に合わせた（前の値は 583c0f65…）
  // 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の F1・F7・Task FT-2）で意図して変えた: 録音中のページの状態の行に、PC の中で最初の字の前だけ
  // エンジンの準備の字（main の stt.eng。<script>）と、待ちの字2つ（空の「発言を待っています…」の括弧・最初の字の前の「聞き取り中…」の括弧。<script>）。
  // 撮る録音中のページ（live-）はどれも文字のある区間と lastTextAt があり eng も firstSec も無いので、見た目は変わらない（RETAKE に足さない）。
  // 準備の字の画面（計画の「取り直す画面」の live-engine-…）を足すのは Task G2。値を今の app.html に合わせた（前の値は ec59ce6a…）
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・R5・M9・「取り直す画面」）で意図して変えた: 設定の左下の［状態をコピー］と［診断を書き出す］を外し、
  // 同じ所に［バグを報告する］を1つ（説明の title・押したら送っている間は押せず「送っています…」・トーストは main の字。<script>）。変わる画面は設定の左の列が写る
  // settings- の 26 枚（もう取り直し待ち RETAKEN_223 にある）と、足した送っている間の1枚（NEW_BR）。基準にするのは Task G2 と持ち主の OK の後。
  // 値を今の app.html に合わせた（前の値は 4f728651…）
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R3・AN-R5・AN-R6・L6。持ち主の答え AQ2213-18・受付の番号の行）で意図して変えた: 設定の［録音］の説明
  // 「（既定30秒。最初は約8秒）」・ボタンの説明の字・左下の最後に送った報告の行（#setReportLast。無い答えでは隠す）・状態の行と待ちの字（<script>）。変わる画面は settings- の 26 枚
  // （もう取り直し待ち）・足した settings-report-fail-dark と settings-report-last-dark（NEW_AN）・送れた答えに行の入る settings-report-sent-light・準備の4枚（NEW_G2）。
  // 値を今の app.html に合わせた（前の値は bdf6856e…）
  // 0.22.3 CC・CM（計画 docs/plans/2026-12-17-cellcopy.md の CC-4・C2〜C4）で意図して変えた: データベースのセルのホバーの［クリップボードにコピー］と［コメント］のボタン
  // （.dbtools。普段は visibility: hidden）・コメントの下線（.dbcmt。コメントのあるセルだけ）・コメントの窓（.dbcmtwin。押したときだけ）・リストのボタンのセルの最小の幅・
  // ドロップの線の z-index と <script>。撮る画面にはホバーもコメントも無いので見た目は変わらない見込み（RETAKE に足さない。Windows の CI の画面の比べで確かめる）。
  // 値を今の app.html に合わせた（前の値は 0001a035…）
  // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 本文の列の上限（720px）と「···」の見た目の項目を消した。アプリの画面の全部を取り直し待ちにした（RETAKE_223FW）。値を今の app.html に合わせた（前の値は 24688d7e…）
  // 0.22.3 SU（計画 docs/plans/2026-12-22-startup-on.md）で意図して変えた: <script> の中の注（stayInTray の既定）だけ。見た目は変わらない。値を今の app.html に合わせた（前の値は 356a2151…）
  // 0.22.3 会議の検出（計画 docs/plans/2026-12-21-meetdetect.md の決めたこと 11）: 設定の「録音」の吹き出し2つ（#setPopDetect・#setPopLeave）の文だけを変えた。
  // どちらも開いた画面は撮っていない（閉じている間は hidden）ので見た目は変わらない。値を今の app.html に合わせた（前の値は cf9db3b4…）
  // 相手の声をいつも録る（D239）で意図して変えた: 変わる画面は RETAKE_D239 にある（手元で全部の画面を前と後で撮り比べた）。値を今の app.html に合わせた（前の値は 68c115ac…）
  // ハラスメントチェック（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 9〜12）: 設定の項目・録音中の行・「···」の項目は、使える版か、残した物がある時だけ
  // 画面が作る。撮る画面ではどれも作られず、足した CSS もその中だけなので、見た目は変わらない見込み（Windows の CI の比べで確かめる）。値を今の app.html に合わせた（前の値は 68c115ac…）
  // 初めからオン（計画 docs/plans/2026-12-24-hc-default-on.md）: 説明の1枚と始める前の案内の文は、使える版の時だけ出る。撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は 6449b9b6…）
  // lane/220（D239）を取り込んだ後の値
  // 0.22.4（計画 docs/plans/2026-12-25-0.22.4.md・D240）: 設定の［文字起こし］の ⓘ からモデルの名前を外した。見える中身が変わるのは settings-info-stt-dark だけ（取り直した。前の値は 441dda05…）
  // 会議の種類のボタンと商談の「聞くこと」（計画 docs/plans/2026-12-25-type-asks.md・D241）で意図して変えた: 変わる画面は RETAKE_D241 の 99 枚（取り直した。手元で全部の画面を前と後で撮り比べた）。前の値は eb040da6…
  // ハラスメントチェックの注意事項（計画 docs/plans/2026-12-25-hc-notice.md）: 変わるのは、使える版の時だけ出るカードの中。撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は eb040da6…）
  // 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.md）: 設定の［更新］の行は、字が届くまで隠れている。撮る画面の答えには字が無いので変わらない見込み。値を今の app.html に合わせた（前の値は 5e191ce5…）
  // 0.22.5: 上の3つを1つにした値
  // 更新の知らせの ✕（計画 docs/plans/2026-12-26-update-notice.md の決めたこと 4）: <script> の updDismissed を版の字にしただけ。見た目は変わらない見込み（Windows の CI の比べで確かめる）。値を今の app.html に合わせた（前の値は 81962d97…）
  // アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 絵を Lucide に差し替え、選びの窓に色の丸を足し、会議の種類のアイコンを出した。アプリの画面の全部を取り直し待ちにした。値は更新の知らせの直しと1つにしたもの（前の値は 13cb8401…）
  // 受け取り証（計画 docs/plans/2026-12-26-hc-receipt.md）: 変わるのは、使える版の時だけ出るハラスメントチェックのカードの中。撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は 9086bba3…）
  // パスキーの説明（計画 docs/plans/2026-12-26-passkey-help.md の G）: 変わるのは、閉じている「ログイン」の ⓘ の中の1行だけ。撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は ee23eb75…）
  // 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md の決めたこと 4）で意図して変えた: PC を替えて読み込んだ後の文だけ。撮る画面には出ないので、基準のまま比べる
  // パスワード管理（計画 docs/plans/2026-12-26-password.md・D246）: 空のページのいちばん下のボタンと、設定［一般］の下のカードを足した。手元（Linux）で前の版と全部の画面を撮り比べた。値を今の app.html に合わせた（前の値は 528a57ae…）
  // 設定の「要約」（計画 docs/plans/2026-12-26-settings-info.md・D247）で意図して変えた: 変わる画面は RETAKE_D247 にある（設定の「要約」だけ）。値を今の app.html に合わせた（前の値は 82acd668…）
  // 名前をそろえる直し（計画 docs/plans/2026-12-27-ai-names.md・D248）で意図して変えた: 変わる画面は RETAKE_D247 と同じ（設定の「要約」だけ）。値を今の app.html に合わせた（前の値は 7193119e…）
  // ［議事録にする…］（計画 docs/plans/2026-12-27-minutes-import.md・D249）で意図して変えた: 白紙のページのメニューの項目と窓を足した。値を今の app.html に合わせた（前の値は 425c7bea…）
  // ほかの設定の画面（計画 docs/plans/2026-12-27-settings-info-all.md・D250）: 「要約」のほかの説明を ⓘ へ入れた。見える中身が変わるのは設定の画面だけで、どれも RETAKE_D250 にある（取り直した）。値を今の app.html に合わせた
  // 一覧の飛びの直し（計画 docs/plans/2026-12-27-list-jump.md・D251）: 捲ったときの動きだけで、見た目は変えない。CI（b98f4e8c と f7f3f85d）の画面の比べで 261 枚とも基準と同じ。値を今の app.html に合わせた（前の値は e47fc009…）
  // どの種類でも「聞くこと」（計画 docs/plans/2026-12-28-type-checks.md・D252）: 種類の行の灰色の字と一言・メモの上の手引きが変わる。写る画面はどれも RETAKE_D252 にある（取り直した）。値を今の app.html に合わせた
  // 出席者（計画 docs/plans/2026-12-28-attendees.md・D253）で意図して変えた: 種類の行の下に出席者の欄を足した。写る画面はどれも RETAKE_D253 にある（取り直した）。値を今の app.html に合わせた（前の値は 965f0aac…）
  // 「議事録」の一覧の列（計画 docs/plans/2026-12-28-minutes-columns.md・D254）: 参加者のブロックと新しい2列。写る画面は RETAKE_D254 の2枚だけ（取り直した）。値を今の app.html に合わせた（前の値は 87730a35…）
  // 「聞くこと」の位置と［会議の準備をする］（計画 docs/plans/2026-12-28-asks-position.md・D255）: 写る画面はどれも RETAKE_D255 にある（取り直した）。値を今の app.html に合わせた（前の値は 91179702…）
  // 議事録のページに、出席者の欄を初めから出した（計画 docs/plans/2026-12-28-attendees.md・D256）: 写る画面はどれも RETAKE_D256 にある（取り直した）。値を今の app.html に合わせた（前の値は cdd7abbc…）
  // Claude デスクトップの拡張機能（計画 docs/plans/2026-12-29-claude-ext.md・D257）: 変わる画面はどれも RETAKE_D257 にある（CI run 52389325117 の画面の比べで、ほかは基準と同じ）。値を今の app.html に合わせた（前の値は b0333421…）
  // 起動の読み込みが済むまで本文を無地にした（D258）: 撮るのは読み込みの後なので、見た目は変わらない。CI（c1a1e5e の run 52655992489 と 52655983436）の画面の比べで、取り直し待ち無しで全部が基準と同じ。値を今の app.html に合わせた（前の値は cc411f22…）
  // Claude の行の直しと年（計画 docs/plans/2026-12-30-0.22.13.md・D259）: 変わる画面は RETAKE_D259 の3枚だけ（取り直した）。値を今の app.html に合わせた（2つを合わせた値。前の値は 50ef147a…）
  // ハラスメントチェックの「参加者に伝える文」を外した（持ち主の答え 2026-12-30）: 変わるのは、使える版の時だけ出るカードの中。撮る画面は変わらない見込み。値を今の app.html に合わせた（前の値は 9b869a7c…）
  // 文字起こしの選択（D260）: 変わる画面は RETAKE_D260 の9枚だけ（取り直した）。値を今の app.html に合わせた（「参加者に伝える文」の変更と合わせた値。前の値は d991ade1…）
  // 前の登録の行の字（D261）: 写る画面は RETAKE_D261 の1枚だけ（取り直した）
  // サイドバーの自動の枝（D262）: <script> の中だけ。撮る画面の開いている枝は uiState で渡すので見た目は変わらない。値を今の app.html に合わせた（2つを合わせた値。前の値は 02f14a07…）
  // 「区間」の行を「文字起こし」の行にし、「出典」と「アクション」の行を外した（D263）: 変わる画面は、項目の行か、その下の本文・捲り棒の写る画面だけ（RETAKE_D263 の 64 枚。取り直した）。値を今の app.html に合わせた（前の値は fcdd8e13…）
  // ノートの画像（D264）と / メニューの格子（D265）: 変わる画面は RETAKE_D264 にある。値を今の app.html に合わせた（前の値は 6a8007c3…）
  assert.strictEqual(sha, 'df8c1b058b83f3ae907c5cc893b6e244ef6d5c190772b6876201cc86e4f3517a',
    'app.html が基準の画像を撮った時と違う。Windows の CI の画面の比べ（捲り棒のつまみも）を見て、基準を取り直してからこの値を直す');
});

test('ci.yml の electron-smoke: 撮った画面を基準（test/shots/win32）と比べる', { timeout: 5000 }, () => {
  const st = stepsOf(jobsOf(read('.github/workflows/ci.yml'))['electron-smoke']);
  assert.ok(st.some((s) => s.includes('electron.exe tools/shots --compare test/shots/win32 --out "$RUNNER_TEMP/shots"')));
});

test('F9: 最初の画面を1度開いて撮って捨ててから（慣らし）本番を撮る（Windows の CI で、最初に開いた窓だけ縁の画素が実行ごとに2通りに描かれた）', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  const warm = m.indexOf('const warm = await open(SH.SCREENS[0].page, SH.SCREENS[0].theme, SH.fixtures());');
  const loop = m.indexOf('for (const s of SH.SCREENS) {');
  assert.ok(warm >= 0 && loop > warm, '本番の前に慣らしの窓を開いていない');
  assert.ok(m.slice(warm, loop).includes('await capture(warm.wc)'), '慣らしの窓を撮っていない（描き終わる前に壊すと慣らしにならない）');
  assert.ok(m.slice(warm, loop).includes('warm.win.destroy()'), '慣らしの窓を壊していない');
});

test('F9: 揺れの確かめの2枚目は、描き直させて（invalidate）から撮る（同じ描き終わりの写しを2回比べても揺れは見つからない）', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  const a = m.indexOf('const a = await capture(o.wc);');
  const b = m.indexOf('const b = await capture(o.wc);');
  assert.ok(a >= 0 && b > a);
  assert.ok(/o\.wc\.invalidate\(\);/.test(m.slice(a, b)), '2枚目の前に描き直させていない');
  // 0.9.0 O-3 で足した: 1枚目も描き直させてから撮る（初めの描き終わりだけが1画素違うことがあった）
  assert.ok(/o\.wc\.invalidate\(\);\s*await settle\(o\.wc, o\.t\);\s*await wait\(300\);\s*const a = await capture\(o\.wc\);/.test(m), '1枚目の前に描き直させていない');
  assert.ok(m.slice(a, b).includes('await settle(o.wc, o.t);'), '描き直しが済むのを待っていない');
});

// 0.16.0 の CI 直し（R110）: 画面の外で描く窓の capturePage は「最後に出来上がった枠」の写しで、2回の requestAnimationFrame は描き終わりではない
// （枠を作る指示が出ただけで、絵を塗る（ラスタ）のが遅いと前の枠のまま）。run 42572852010 の icon-pop-light は1枚目が窓の無いページ・2枚目
// （0.6 秒後）が窓のある基準どおりの絵で、窓を開き直す道は無いので、1枚目は古い枠だった。run 42729582325 では2枚とも古い枠で「2回とも同じ」・
// 基準と 87,480 画素違った（Windows の CI で初めて色の絵文字を塗るのが遅い。暗い方は2枚目なので速い）。撮る前に、DevTools の
// Page.captureScreenshot（頼んだ後に描いた枠が出てから写す）で今の DOM を描いた枠を待ってから capturePage で撮る
test('R110: 撮る前に、今の DOM を描いた枠が出るまで待つ（DevTools の Page.captureScreenshot）。capturePage だけでは古い枠を写す', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  const at = m.indexOf('const capture = async (wc) => {');
  assert.ok(at >= 0, '撮る関数が無い');
  const body = m.slice(at, m.indexOf('\n    };', at));
  const barrier = body.indexOf("wc.debugger.sendCommand('Page.captureScreenshot'");
  assert.ok(barrier >= 0, '撮る前に、今の DOM を描いた枠を待っていない');
  assert.ok(barrier < body.indexOf('wc.capturePage()'), '枠を待つのが capturePage の後');
  // 描くのに時間のかかる変化の直後に撮って、変化が写っていなければ「撮れない」の NG（待ちを外すと手元の Linux で赤: R110）
  const self = m.indexOf('SH.PAINT_PROBE');
  assert.ok(self >= 0 && self < m.indexOf('for (const s of SH.SCREENS) {'), '本番の前に描き終わりの待ちを確かめていない');
  assert.ok(/SH\.judgePaintWait\(before, after, png\)/.test(m), '描き終わりの待ちの判定を使っていない');
  assert.ok(/if \(!pw\.ok\) errors\.push\(/.test(m), '描き終わりの待ちが効かないのを NG にしていない');
  assert.match(SH.PAINT_PROBE, /shotsPaintProbe/);
  assert.match(SH.PAINT_PROBE, /box-shadow/);
});

test('R110: judgePaintWait は、描くのに時間のかかる変化の後の絵が前の絵と半分以上違えば OK（同じ・少しだけ違う・大きさが違うは NG）', { timeout: 5000 }, () => {
  const im = (w, h, rgb) => { const data = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4); return { width: w, height: h, data }; };
  const white = im(10, 10, [255, 255, 255]);
  const red = im(10, 10, [200, 0, 0]);
  assert.strictEqual(SH.judgePaintWait(white, red, P).ok, true);
  const same = SH.judgePaintWait(white, im(10, 10, [255, 255, 255]), P);
  assert.strictEqual(same.ok, false, '古い枠（前と同じ絵）を OK にした');
  assert.match(same.note, /古い枠/);
  const part = im(10, 10, [255, 255, 255]);
  for (let i = 0; i < 49; i++) part.data.set([200, 0, 0, 255], i * 4);
  assert.strictEqual(SH.judgePaintWait(white, part, P).ok, false, '半分に届かない違いを OK にした');
  part.data.set([200, 0, 0, 255], 49 * 4);
  assert.strictEqual(SH.judgePaintWait(white, part, P).ok, true, 'ちょうど半分を NG にした');
  assert.strictEqual(SH.judgePaintWait(white, im(10, 11, [200, 0, 0]), P).ok, false, '大きさの違いを OK にした');
  assert.strictEqual(SH.judgePaintWait(null, red, P).ok, false, '撮れなかったのを OK にした');
});

// 第1b回 載せ直し: Tab の輪の画面の「Tab を何回」は、今の画面の Tab の順（偽 DOM の木の順。正の tabindex は使わない）と合っていること。
// サイドバーの頭に［«］が入って順が1つずれたのに、C-1 の決め（Tab 2 回）が古いままで、CI が #searchBox を撮った（取り直し待ちの間は NG にならない）
test('画面の使いやすさ・F12: Tab の輪の画面の「Tab を何回」は、今の画面の Tab の順でちょうど want に届く', { timeout: 10000 }, async () => {
  const { load } = require('./helpers/simrun');
  const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
  const preloadSrc = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
  const returns = {};
  for (const [k, v] of Object.entries(SH.fixtures())) if (k.startsWith('koeApp.')) returns[k.slice(7)] = () => JSON.parse(JSON.stringify(v));
  const l = await load(APP, { preloadSrc, returns });
  await l.drain();
  const order = l.root._walk([]).filter((e) => {
    for (let n = e; n && n.tagName && !n.tagName.startsWith('#'); n = n.parentNode) {
      const cls = (n.className || '').split(' ');
      if (n.hidden || (cls.includes('tab') && !cls.includes('active')) || n.id === 'pMenu' || (n.style && n.style.display === 'none')) return false;
    }
    if (e.disabled) return false;
    const attr = e.getAttribute('tabindex');
    const ti = e.tabIndex !== undefined ? e.tabIndex : (attr == null ? null : Number(attr));
    if (ti === -1) return false;
    return ['button', 'input', 'select', 'textarea'].includes(e.tagName) || ti === 0 || e.getAttribute('contenteditable') === 'true';
  }).map((e) => e.id || e.className);
  const shots = SH.SCREENS.filter((s) => s.focus);
  assert.ok(shots.length >= 1);
  for (const s of shots) assert.strictEqual(order[s.focus.tabs - 1], s.focus.want, `${s.name}: Tab ${s.focus.tabs} 回で届くのは ${order[s.focus.tabs - 1]}（順: ${order.slice(0, 5).join(' → ')}）`);
});

// 0.9.1 Q-5（計画 docs/plans/2026-10-21-091.md の「取り直す画面」）: 録音中のページの「会議は終わりましたか？」の帯（QA1）・設定の検索「自動で止める」
test('Q-5: live-quiet-light・live-quiet-dark は live-light と同じ会議に quiet（main の quietAskText(10) と同じ文）を入れた形。settings-quiet-search-light は検索「自動で止める」', { timeout: 5000 }, () => {
  const main = read('src/main.js');
  const at = main.indexOf('const quietAskText = (min) => ');
  const ask = new Function(`return ${main.slice(at + 'const quietAskText = '.length, main.indexOf(';\n', at))}`)();   // eslint-disable-line no-new-func
  const live = SH.SCREENS.find((s) => s.name === 'live-light');
  for (const [n, theme] of [['live-quiet-light', 'light'], ['live-quiet-dark', 'dark']]) {
    const s = SH.SCREENS.find((x) => x.name === n);
    assert.ok(s, `${n} が撮る画面に無い`);
    assert.deepStrictEqual([s.page, s.theme, s.zoom], ['app', theme, undefined], n);
    const st = s.answers['koeApp.meetingStatus'];
    assert.deepStrictEqual(st.quiet, { text: ask(10) }, n);
    const { quiet, ...rest } = st;
    assert.deepStrictEqual(rest, live.answers['koeApp.meetingStatus'], `${n} の会議が live-light と違う`);
  }
  const q = SH.SCREENS.find((x) => x.name === 'settings-quiet-search-light');
  assert.ok(q && q.page === 'app' && q.theme === 'light', '設定の検索の画面が無い');
  assert.match(q.act, /tabBtnSettings/);
  assert.match(q.act, /自動で止める/);
  // 録音バーの quiet は状態の表にあり、短い文は main の QUIET_BAR_TEXT と同じ（赤の短い文 err。無音の警告の黄色い点のまま）
  const bar = (/const QUIET_BAR_TEXT = '([^']+)';/.exec(main) || [])[1];
  // 0.9.4 P-1 で意図して変えた: 相手の声の印（spk）を外した
  assert.deepStrictEqual(PS.byState.quiet, { state: 'quiet', mode: 'meeting', phase: 'recording', level: 0, warn: true, msg: { h: bar, v: bar }, kind: 'err' });
  for (const n of QUIET_OVERLAY) assert.ok(SH.SCREENS.some((s) => s.name === n), `${n} が撮る画面に無い`);
});

// 0.9.2 I-4（計画 docs/plans/2026-10-21-092.md の「取り直す画面」）: ⓘ の吹き出しを開いた画面と、吹き出しの中にだけある言葉の検索
test('I-4: 吹き出しの画面は項目を開いて ⓘ を押す act を持ち（モックの3枚と 200%）、検索の画面は吹き出しの中にだけある言葉で探す。アカウントの画面はログインしていない形', { timeout: 5000 }, () => {
  const by = (n) => SH.SCREENS.find((x) => x.name === n);
  const INFO = { 'settings-info-loop-light': ['setNavRecord', 'setPopSpk', 'light', undefined], 'settings-info-stt-dark': ['setNavRecord', 'setPopStt', 'dark', undefined],
    'settings-info-claude-light': ['setNavSummary', 'claudeHelp', 'light', undefined], 'settings-info-zoom200-light': ['setNavRecord', 'setPopSpk', 'light', 2] };
  for (const [n, [nav, pop, theme, zoom]] of Object.entries(INFO)) {
    const s = by(n);
    assert.ok(s, `${n} が撮る画面に無い`);
    assert.deepStrictEqual([s.page, s.theme, s.zoom], ['app', theme, zoom], n);
    assert.ok(s.act.includes('tabBtnSettings') && s.act.includes(nav), `${n}: 項目を開いていない`);
    assert.ok(s.act.includes(`[aria-controls="${pop}"]`) && /\.click\(\)\s*$/.test(s.act.trim().replace(/;$/, '')), `${n}: 最後に ⓘ（${pop}）を押していない`);
  }
  for (const [n, nav, theme, zoom] of [['settings-record-dark', 'setNavRecord', 'dark', undefined], ['settings-record-zoom200-light', 'setNavRecord', 'light', 2],
    ['settings-summary-light', 'setNavSummary', 'light', undefined], ['settings-account-light', 'setNavAccount', 'light', undefined]]) {
    const s = by(n);
    assert.ok(s && s.act.includes(nav) && s.theme === theme && s.zoom === zoom && !s.act.includes('aria-controls'), n);
  }
  assert.strictEqual(by('settings-account-light').answers['koeApp.accountStatus'].signedIn, false, 'アカウントの画面がログインしている形');
  // 検索の言葉は、吹き出しの中にだけある（行の名前・見える説明には無い）
  const q = by('settings-info-search-light');
  const word = (/b\.value = '([^']+)'/.exec(q.act) || [])[1];
  assert.strictEqual(word, 'イヤホン');
  const { parseHTML } = require('./helpers/simdom');
  const doc = parseHTML(read('src/renderer/app.html')).root;
  const sec = doc.querySelector('#tabSettings');
  assert.ok(doc.querySelector('#setPopSpk').textContent.includes(word), '吹き出しに検索の言葉が無い');
  assert.ok(!sec.querySelectorAll('[data-row]').some((r) => r.dataset.row.includes(word)), '行の名前に検索の言葉がある');
  assert.ok(!sec.querySelectorAll('.desc, .d, .lhint').some((d) => !d.closest('.setpop') && d.textContent.includes(word)), '見える説明に検索の言葉がある');
});

// 0.9.3 M-7（計画 docs/plans/2026-10-22-093.md の「取り直す画面」）: 音の波は決まった 20 の値（WAVE_SPEECH）を onMeetingLevel で送って撮る。
// 撮るときの時計は止まっているので「1 秒届かなければ平ら」にならない
test('0.9.3 M-7: 音の波の画面は WAVE_SPEECH の 20 の出来事を送る。無音は「音が入っていません」、一時停止は paused の会議（どれも live-light と同じ会議）', { timeout: 5000 }, () => {
  assert.strictEqual(SH.WAVE_SPEECH.length, 20);
  for (const v of SH.WAVE_SPEECH) assert.ok(typeof v.mic === 'number' && typeof v.sys === 'number' && v.mic >= 0 && v.mic <= 1 && v.sys >= 0 && v.sys <= 1 && v.warn === '', JSON.stringify(v));
  // 照らしても変わらない（main の levelMsg を通った形）。話している形なので、点（0.02 以下）でない棒がほとんど
  for (const v of SH.WAVE_SPEECH) assert.deepStrictEqual(lib.levelMsg(v), v);
  assert.ok(SH.WAVE_SPEECH.filter((v) => Math.max(v.mic, v.sys) > 0.02).length >= 16, '話している形でない');
  assert.ok(SH.WAVE_SPEECH.some((v) => v.sys > v.mic), '相手の声の方が大きい値が無い');
  // 0.9.4 W-1 で意図して足した: 録音中のページは流さず今の大きさだけを5本で描くので、最後の値が話している大きさ（0.5 以上）でないと話している画面にならない
  // （CI run 39826643828 の live-wave-light・live-wave-dark が、最後の 0.12 のためにほとんど平らな点で撮れた）
  const lastV = SH.WAVE_SPEECH[SH.WAVE_SPEECH.length - 1];
  assert.ok(Math.max(lastV.mic, lastV.sys) >= 0.5, `最後の値が小さい: ${JSON.stringify(lastV)}`);
  assert.ok(lib.levelBars(Math.max(lastV.mic, lastV.sys), SH.FIXED_NOW).some((h) => h >= 10), '撮る時刻の5本が伸びていない');
  const live = SH.SCREENS.find((s) => s.name === 'live-light').answers['koeApp.meetingStatus'];
  const by = (n) => SH.SCREENS.find((x) => x.name === n);
  for (const [n, theme] of [['live-wave-light', 'light'], ['live-wave-dark', 'dark']]) {
    const s = by(n);
    assert.ok(s, `${n} が撮る画面に無い`);
    assert.deepStrictEqual([s.page, s.theme, s.zoom, s.act], ['app', theme, undefined, undefined], n);
    // CI run 39751610440 で、Windows の CI の機械の「動きを減らす」（reduce）のために真ん中の5本だけの形で撮れた。話している波は no-preference で撮る
    assert.strictEqual(s.motion, 'no-preference', `${n}: 動きを減らさない形で撮っていない`);
    assert.deepStrictEqual(s.events, SH.WAVE_SPEECH.map((v) => ['onMeetingLevel', v]), n);
    assert.deepStrictEqual(s.answers['koeApp.meetingStatus'], live, `${n} の会議が live-light と違う`);
  }
  const q = by('live-silent-light');
  assert.ok(q && q.page === 'app' && q.theme === 'light', 'live-silent-light が無い');
  assert.ok(q.events.length >= 1 && q.events.every(([name, v]) => name === 'onMeetingLevel' && v.mic === 0 && v.sys === 0 && v.warn === '音が入っていません'), '無音の出来事でない');
  assert.ok(lib.LEVEL_WARNS.includes('音が入っていません'));
  assert.deepStrictEqual(q.answers['koeApp.meetingStatus'], live);
  const p = by('live-paused-dark');
  assert.ok(p && p.page === 'app' && p.theme === 'dark', 'live-paused-dark が無い');
  const { paused, ...rest } = p.answers['koeApp.meetingStatus'];
  assert.strictEqual(paused, true);
  const { paused: _p, ...liveRest } = live;
  assert.deepStrictEqual(rest, liveRest, 'live-paused-dark の会議が live-light と違う');
  // 設定の「会議の検出」: 出さないアプリ Zoom の札のある形で、項目「録音」を開く
  for (const [n, theme] of [['settings-detect-light', 'light'], ['settings-detect-dark', 'dark']]) {
    const s = by(n);
    assert.ok(s && s.page === 'app' && s.theme === theme, `${n} が無い`);
    assert.ok(s.act.includes('tabBtnSettings') && s.act.includes('setNavRecord'), `${n}: 項目「録音」を開いていない`);
    const st = s.answers['koeApp.getSettings'];
    assert.deepStrictEqual([st.meetingDetect, st.meetingDetectMute], [true, ['zoom']], n);
    const { meetingDetect, meetingDetectMute, ...others } = st;
    assert.deepStrictEqual(others, SH.fixtures()['koeApp.getSettings'], `${n}: ほかの設定が見本と違う`);
  }
  // 撮る道具は events を順に送る（本体の画面も、パネルも）
  const m = read('tools/shots/main.js');
  assert.match(m, /if \(s\.motion\) await o\.wc\.debugger\.sendCommand\('Emulation\.setEmulatedMedia', \{ features: \[\{ name: 'prefers-reduced-motion', value: s\.motion \}\] \}\);\n\s*\/\/[^\n]*\n\s*for \(const \[name, payload\] of s\.events/, '出来事を送る前に motion を当てていない');
  assert.match(m, /for \(const \[name, payload\] of s\.events \|\| \[\]\) o\.wc\.send\(`shots:event:\$\{BRIDGE\[s\.page\]\}\.\$\{name\}`, payload\)/);
});

// 0.9.3 持ち主の答え D55: オフラインモードの会議の録音中のページ（札「オフラインモード中」・記録の行の「オフライン」）。live-light と同じ会議を、
// オフラインモード（localOnly）・PC の中の文字起こし（区切り 75 秒）・相手の声も録っている形にした（記録の行が「議事録を記録中（相手の声も・オフライン）」になる）
test('0.9.3 D55: オフラインモードの画面（live-offline-light・live-offline-dark）は live-light と同じ会議に localOnly・相手の声も・PC の中の文字起こし。準備のある PC（needsSetup なし）', { timeout: 5000 }, () => {
  const live = SH.SCREENS.find((s) => s.name === 'live-light').answers['koeApp.meetingStatus'];
  for (const [n, theme] of [['live-offline-light', 'light'], ['live-offline-dark', 'dark']]) {
    const s = SH.SCREENS.find((x) => x.name === n);
    assert.ok(s, `${n} が撮る画面に無い`);
    assert.deepStrictEqual([s.page, s.theme, s.zoom, s.act, s.events], ['app', theme, undefined, undefined, undefined], n);
    const st = s.answers['koeApp.meetingStatus'];
    assert.deepStrictEqual([st.localOnly, st.systemAudio, st.cloud, st.needsSetup, st.paused, st.finalizing], [true, true, true, undefined, false, false], n);
    assert.deepStrictEqual(st.stt, { route: 'local', lastTextAt: SH.FIXED_NOW - 12000, segSec: 75, problem: null }, n);
    const { localOnly, systemAudio, stt, ...rest } = st;
    const { localOnly: _l, systemAudio: _s, stt: _t, ...liveRest } = live;
    assert.deepStrictEqual(rest, liveRest, `${n} の会議が live-light と違う`);
    // 0.9.3 で意図して変えた（版を 0.9.3 に上げる commit）: 持ち主が OK と言った CI の画像を基準にした
    // 0.9.4 W-1 で意図して変えた: 0.9.4 の表（RETAKE_094）にあるときだけ取り直し待ちでよい（録音中のページの5つの点）
    // 0.9.4 で意図して変えた（版を 0.9.4 に上げる commit）: 持ち主が OK と言った CI の画像を基準にした
    // 0.10.0 SH-1 で意図して変えた: 0.10.0 の表（RETAKE_100）にあるときだけ取り直し待ちでよい（左の一覧の見本の題名）
    // 0.10.0 で意図して変えた（版を 0.10.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.11.0 V-1 で意図して変えた: 0.11.0 の表（ADDED_110）にあるときだけ取り直し待ちでよい（録音中のページの種類の行と一言）
    // 0.11.0 で意図して変えた（版を 0.11.0 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    // 0.11.1 LG-4 で意図して変えた: 0.11.1 の表（ADDED_LOGO）にあるときだけ取り直し待ちでよい（サイドバーの頭のロゴ）
    // 0.11.1 で意図して変えた（版を 0.11.1 に上げる commit）: 持ち主が OK と言った CI の画像を基準にしたので、また取り直し待ちではない
    assert.ok((!SH.RETAKE.has(n) || ADDED_LOGO.includes(n)) && fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} が取り直し待ちに残っているか、基準が無い`);
  }
});

test('0.9.3 M-7: パネルの画面は透過の窓で撮る（明暗は onShow の theme・地はデスクトップの色・窓は main と同じ nudgeBounds・150% は窓 × 拡大率・⌄ を開いた形）', { timeout: 5000 }, () => {
  const all = SH.SCREENS.filter((s) => s.page === 'nudge');
  const want = { 'nudge-light-100': ['light', 1, false], 'nudge-dark-100': ['dark', 1, false], 'nudge-light-150': ['light', 1.5, false],
    'nudge-menu-light-100': ['light', 1, true], 'nudge-menu-dark-100': ['dark', 1, true] };
  assert.deepStrictEqual(all.map((s) => s.name), Object.keys(want));
  for (const s of all) {
    const [theme, scale, menu] = want[s.name];
    assert.deepStrictEqual([s.theme, s.scale], [theme, scale], s.name);
    assert.deepStrictEqual(s.events, [['onShow', { label: 'Zoom', theme }]], s.name);
    assert.ok(s.act.includes(`document.body.style.background = '${PS.DESKS[theme]}'`), `${s.name}: 地がデスクトップの色でない`);
    assert.strictEqual(s.act.includes("getElementById('nzMore').click()"), menu, `${s.name}: ⌄ の開き方`);
  }
  // 窓の大きさは main と同じ nudgeBounds（周りに影の輪の余白 NUDGE_PAD）
  assert.deepStrictEqual(SH.nudgeWindowFor({ w: 500.2, h: 60 }), (({ width, height }) => ({ width, height }))(lib.nudgeBounds({ size: { w: 500.2, h: 60 }, workArea: SH.SHOT_AREA })));
  assert.deepStrictEqual(SH.nudgeWindowFor({ w: 500.2, h: 60 }), { width: 501 + 2 * lib.NUDGE_PAD, height: 60 + 2 * lib.NUDGE_PAD });
  assert.deepStrictEqual(SH.NUDGE_SIZE, { width: lib.NUDGE_FIRST.w + 2 * lib.NUDGE_PAD, height: lib.NUDGE_FIRST.h + 2 * lib.NUDGE_PAD });
  // パネルの四角を測る文は #nz を測り、judgePanel と同じ形で返す（窓の内側に余白で入らなければ NG）
  assert.ok(SH.NUDGE_PROBE.includes("getElementById('nz')"));
  assert.strictEqual(SH.judgePanel({ pill: { left: 8, top: 8, right: 508, bottom: 68 }, iw: 516, ih: 76 }).ok, true);
  const m = read('tools/shots/main.js');
  assert.match(m, /PAGES = \{[^}]*nudge: path\.join\(SRC, 'renderer', 'nudge\.html'\)/, '撮る道具の画面に nudge.html が無い（守りの CSP のハッシュも作られない）');
  assert.match(m, /BRIDGE = \{[^}]*nudge: 'koeNudge'/);
  assert.match(m, /\.\.\.\(page === 'app' \? \{\} : \{ transparent: true, backgroundColor: '#00000000' \}\)/, 'パネルを透過の窓で開いていない');
  assert.ok(m.includes("if (s.page === 'nudge') { await shootNudge(s); continue; }"), 'パネルの画面を撮る道が無い');
  assert.ok(m.includes('SH.nudgeWindowFor(') && m.includes('SH.NUDGE_PROBE') && m.includes('SH.shotSizeFor(winSize, scale)'));
  // 本物の preload のパネルの橋（koeNudge）が偽の橋の名前にある
  assert.ok(SH.apiNamesOf(read('src/preload.js')).koeNudge.includes('onShow'));
});

// ---------------------------------------------------------------- 0.15.1 Task ND-5（計画 docs/plans/2026-11-04-151.md の「取り直す画面（RETAKE）」・F154・F157・WQ8）
// 0.15.1 で意図して変えた（版を 0.15.1 に上げる commit。Task G の後半: R56）: 取り直し待ちを空に戻したので、表の画面は ADDED_151（前の RETAKE_151）にあり、どれも基準があることを見る
test('ND-5・0.15.1 Task G: 撮る画面の一覧に音声入力の画面が無く、ADDED_151（前の RETAKE_151）は計画の「取り直す画面」の表とちょうど同じ（消す3枚は無い・新しい 11 枚は NEW_151・ほかはサイドバーの出る app の画面の全部）で、どれも基準がある', { timeout: 5000 }, () => {
  const namesIn = (l) => [...l.split('|')[1].matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
  assert.strictEqual(NEW_151.length, 11);
  const names = SH.SCREENS.map((s) => s.name);
  assert.deepStrictEqual(names.filter((n) => /dictation|history-tidy/.test(n) || GONE_SHOTS_151.includes(n)), [], '音声入力の画面が残っている');
  // 0.15.1 を出した main の取り込み（R123）で意図して直した: 0.16.0 で足した画面（NEW_160）は数えない。取り直し待ちは 0.16.0 の画面だけ（NEW_160・RETAKEN_160）
  // 0.17.0 PD-2 で意図して直した: 0.17.0 で足した画面（NEW_170）も数えない
  // 0.18.0 CU-1 で意図して直した: 0.18.0 で足した画面（NEW_180）も数えない
  assert.deepStrictEqual(ADDED_151, SH.SCREENS.filter((s) => s.page === 'app' && s.name !== 'notes-collapsed-light' && !NEW_160.includes(s.name) && !NEW_170.includes(s.name) && !NEW_180.includes(s.name) && !NEW_200.includes(s.name) && !NEW_222.includes(s.name) && !NEW_223X.includes(s.name)).map((s) => s.name), '0.15.1 の画面がサイドバーの出る app の画面の全部でない');   // 0.22.3 Task G: NEW_223 も
  // 0.17.0 IV-1 で意図して変えた: 0.17.0 の取り直し待ち（RETAKE_170: アプリの画面の全部）は数えない。0.18.0 CU-1 で意図して直した: 0.18.0 の取り直し待ち（RETAKE_180）も
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 0.19.0 の取り直し待ち（RETAKE_190: 撮る画面の全部）も数えない
  assert.deepStrictEqual([...SH.RETAKE].filter((n) => !NEW_160.includes(n) && !RETAKEN_160.includes(n) && !RETAKE_170.includes(n) && !RETAKE_180.includes(n) && !RETAKE_190.includes(n) && !NEW_200.includes(n) && !NEW_222.includes(n) && !NEW_223X.includes(n)), [], '0.15.1 の取り直し待ちが残っている');   // 0.22.2 Task G: 足した画面（NEW_222）も
  for (const n of ADDED_151) assert.ok(names.includes(n) && fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n}: 撮る画面に無いか、基準が無い`);
  for (const n of GONE_SHOTS_151) assert.ok(!fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `消した ${n} の基準が残っている`);
});

test('ND-5・F157: 撮る画面の手順（tools/shots/screens.js）とテストの手順に、前の見出し（#tabBtnNotes）を押す字が無い', { timeout: 5000 }, () => {
  assert.ok(!read('tools/shots/screens.js').includes('tabBtnNotes'), '撮る画面の手順に tabBtnNotes がある');
  const step = /(click\(l, |getElementById\(|\$\(l, |byId\.get\(|querySelector\('#)'?"?tabBtnNotes/;
  const hits = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.js')).flatMap((f) => read(`test/${f}`).split('\n').map((l, i) => [f, i + 1, l]))
    .filter(([, , l]) => step.test(l) && !l.includes('step.test(')).map(([f, n]) => `${f}:${n}`);   // この照らしの見本の行は数えない
  assert.deepStrictEqual(hits, [], 'テストの手順に前の見出しを押す所がある');
  // 照らしの形そのものが当たること（空振りしない）
  assert.ok(step.test("await click(l, 'tabBtnNotes');") && step.test("document.getElementById('tabBtnNotes').click()"));
});

test('ND-5・WQ8: 違いの場所の枠（diffRegions: 色の差が TOLERANCE を越える画素を、つながった塊ごとに囲む・同じなら空）と、決まった場所の中だけか（onlyIn: 場所の外に1画素でもあれば偽）', { timeout: 5000 }, () => {
  const W = 40, H = 30;
  const paint = (im, x0, y0, x1, y1, v = 0) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) im.data[(y * W + x) * 4] = v; return im; };
  const base = img(W, H);
  assert.deepStrictEqual(SH.diffRegions(base, img(W, H)), [], '同じ画像で枠を返した');
  assert.deepStrictEqual(SH.diffRegions(base, paint(img(W, H), 3, 4, 6, 5)), [{ x0: 3, y0: 4, x1: 6, y1: 5 }]);
  const two = paint(paint(img(W, H), 1, 1, 2, 2), 30, 20, 33, 25);
  assert.deepStrictEqual(SH.diffRegions(base, two), [{ x0: 1, y0: 1, x1: 2, y1: 2 }, { x0: 30, y0: 20, x1: 33, y1: 25 }]);
  // 色の差 2 までは同じ（TOLERANCE）
  assert.deepStrictEqual(SH.diffRegions(base, paint(img(W, H), 5, 5, 9, 9, 253)), []);
  assert.deepStrictEqual(SH.diffRegions(base, paint(img(W, H), 5, 5, 5, 5, 252)), [{ x0: 5, y0: 5, x1: 5, y1: 5 }]);
  // 大きさが違えば全部の1つ
  assert.deepStrictEqual(SH.diffRegions(img(4, 3), img(5, 3)), [{ x0: 0, y0: 0, x1: 4, y1: 2 }]);
  // 決まった場所の中だけか
  const area = [{ x0: 0, y0: 0, x1: 9, y1: 29 }];
  assert.strictEqual(SH.onlyIn([{ x0: 1, y0: 1, x1: 9, y1: 29 }], area), true);
  assert.strictEqual(SH.onlyIn([{ x0: 1, y0: 1, x1: 10, y1: 2 }], area), false, '場所の外に1画素はみ出しても真');
  assert.strictEqual(SH.onlyIn([], area), true);
  // 比べた結果に枠が付き、取り直し待ちの一覧（retake-regions.json の中身）はサイドバーの所だけかを書く
  const side = SH.sideArea(1);
  assert.deepStrictEqual(side, { x0: 0, y0: 0, x1: 263, y1: SH.SIZE.height - 1 });
  assert.deepStrictEqual(SH.sideArea(2), { x0: 0, y0: 0, x1: 527, y1: SH.SIZE.height - 1 });
  // 0.15.1 Task G の後半（R56）で意図して変えた: 取り直し待ちを空に戻したので、ND-5 のときの取り直し待ち（サイドバーの出る app の画面の全部: ADDED_151）を渡して形を見る。
  // 今の取り直し待ち（空）では何も書かない
  const cmp = [
    { name: 'notes-page-light', status: 'diff', count: 10, regions: [{ x0: 10, y0: 700, x1: 200, y1: 760 }] },
    { name: 'settings-light', status: 'diff', count: 99, regions: [{ x0: 10, y0: 10, x1: 20, y1: 20 }, { x0: 600, y0: 300, x1: 700, y1: 310 }] },
    { name: 'notes-page-zoom200-light', status: 'diff', count: 5, regions: [{ x0: 300, y0: 10, x1: 520, y1: 40 }] },
    { name: 'side-row-menu-light', status: 'missing' },
    { name: 'overlay-h-light-rec-100', status: 'same' },
    { name: 'overlay-h-light-rec-150', status: 'diff', count: 3, regions: [{ x0: 1, y0: 1, x1: 2, y1: 2 }] },
  ];
  // 0.15.1 を出した main の取り込み（R123）で意図して直した: 今の取り直し待ちは 0.16.0 の画面なので、空の取り直し待ちを渡して見る
  assert.deepStrictEqual(SH.retakeReport(cmp, new Set()), [], '取り直し待ちが空なのに一覧に書いた');
  const rep = SH.retakeReport(cmp, new Set(ADDED_151));
  assert.deepStrictEqual(rep.map((r) => [r.name, r.status, r.onlySide]), [['notes-page-light', 'diff', true], ['settings-light', 'diff', false], ['notes-page-zoom200-light', 'diff', true], ['side-row-menu-light', 'missing', false]],
    '取り直し待ちでない画面を書いた・サイドバーの所だけかを違えた');
  assert.deepStrictEqual(rep[1].regions, [{ x0: 10, y0: 10, x1: 20, y1: 20 }, { x0: 600, y0: 300, x1: 700, y1: 310 }]);
  const main = read('tools/shots/main.js');
  assert.ok(main.includes("'retake-regions.json'") && main.includes('SH.retakeReport('), '撮る道具が違いの場所の一覧を書かない');
});

// ================================================================ 0.16.0 直し（R128。取り直しの画面 CI run 43426098052 で見つけた所）
// 列のメニューと設定の窓は #pDb の中に置かれ、ページの捲る枠（#pageWrap の overflow）で右が切れていた。横のはみ出しの見張りは「祖先で切られて見えない部分は数えない」ので、
// 切れた箱を見逃した。データベースの浮く箱（.dbmenu・.dbpick）は、窓と、中を切る祖先（捲る枠は捲り棒を除いた内側・content-visibility: auto・contain の paint）の端を越えたら「切れる」
test('R128・浮く箱の切れ（OVERFLOW_PROBE）: データベースのメニュー・窓（.dbmenu・.dbpick）が、窓か中を切る祖先（捲る枠は捲り棒の内側）の端を越えると cut に集め、judgeOverflow は NG。収まっていれば OK', { timeout: 5000 }, () => {
  const vm = require('node:vm');
  const POP = /(^|\s)(dbmenu|dbpick)(\s|$)/;
  const el = (tag, id, cls, rect, style = {}, parent = null, more = {}) => ({ tagName: tag.toUpperCase(), id, className: cls, style, parentElement: parent,
    getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }), matches: (sel) => sel === '.dbmenu, .dbpick' && POP.test(cls), ...more });
  const run = (pops) => {
    const body = el('body', '', '', { left: 0, top: 0, width: 1120, height: 780 });
    const wrap = el('div', 'pageWrap', 'page', { left: 260, top: 36, width: 860, height: 744 }, { overflowX: 'auto', overflowY: 'auto' }, body, { clientLeft: 0, clientTop: 0, clientWidth: 845, clientHeight: 744 });
    const host = el('div', 'pDb', 'dbwrap', { left: 300, top: 100, width: 700, height: 600 }, { position: 'relative' }, wrap);
    const list = pops.map(([cls, rect]) => el('div', '', cls, rect, { position: 'absolute' }, host));
    const doc = { documentElement: { scrollWidth: 1120, clientWidth: 1120 }, body, querySelectorAll: () => [wrap, host, ...list] };
    const win = { innerWidth: 1120, innerHeight: 780, getComputedStyle: (e) => ({ overflowX: 'visible', overflowY: 'visible', visibility: 'visible', display: 'block', position: 'static', contentVisibility: 'visible', contain: 'none', ...e.style }) };
    return vm.runInNewContext(SH.OVERFLOW_PROBE, { document: doc, window: win, getComputedStyle: win.getComputedStyle });
  };
  // 取り直しの画面の形: 列のメニューの右が捲り棒の下（1105 を越える）・選びの窓の下が窓の下の端の外
  const bad = run([['dbmenu dbcolmenu', { left: 1032, top: 445, width: 180, height: 250 }], ['dbpick', { left: 700, top: 650, width: 220, height: 200 }]]);
  assert.deepStrictEqual([Array.from(bad.offenders), Array.from(bad.cut)], [[], ['div.dbmenu', 'div.dbpick']], '切れた浮く箱を集めない（祖先で切られた部分として見逃す）');
  const j = SH.judgeOverflow(bad);
  assert.strictEqual(j.ok, false, '切れた浮く箱を OK にした');
  assert.match(j.note, /切れ/);
  // 収まった（捲り棒の内側の 4px 内）
  const good = run([['dbmenu dbcolmenu', { left: 921, top: 432, width: 180, height: 250 }], ['dbmenu dbsetmenu dbpanel', { left: 801, top: 300, width: 300, height: 400 }]]);
  assert.deepStrictEqual(Array.from(good.cut), []);
  assert.strictEqual(SH.judgeOverflow(good).ok, true);
  // 前の形の答え（cut の無い答え）はそのまま読める
  assert.strictEqual(SH.judgeOverflow({ sw: 560, cw: 560, offenders: [] }).ok, true);
  assert.strictEqual(SH.judgeOverflow({ sw: 560, cw: 560, offenders: [], cut: ['div.dbmenu'] }).ok, false);
});
// 0.16.0 直し（R129。rv57 軽い 6）: 切れの見張りは軸ごと（overflow-x だけが clip で overflow-y が visible の祖先は横だけ切る）。描くのを省く枠・clip は
// overflow-clip-margin の分だけ外まで描く（本文の行 .blk は 8px）。捲る枠（auto など）は clip margin を使わない
test('R129・浮く箱の切れの軸と clip margin（OVERFLOW_PROBE）: 横だけ切る祖先は縦にはみ出しても切れでない・描くのを省く枠は overflow-clip-margin の内なら切れでない', { timeout: 5000 }, () => {
  const vm = require('node:vm');
  const POP = /(^|\s)(dbmenu|dbpick)(\s|$)/;
  const el = (tag, cls, rect, style = {}, parent = null, more = {}) => ({ tagName: tag.toUpperCase(), id: '', className: cls, style, parentElement: parent,
    getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }), matches: (sel) => sel === '.dbmenu, .dbpick' && POP.test(cls), ...more });
  const run = (pstyle, rect) => {
    const body = el('body', '', { left: 0, top: 0, width: 1120, height: 780 });
    const p = el('div', 'blk', { left: 300, top: 100, width: 700, height: 300 }, pstyle, body, { clientLeft: 0, clientTop: 0, clientWidth: 700, clientHeight: 300 });
    const pop = el('div', 'dbmenu', rect, { position: 'absolute' }, p);
    const doc = { documentElement: { scrollWidth: 1120, clientWidth: 1120 }, body, querySelectorAll: () => [p, pop] };
    const win = { innerWidth: 1120, innerHeight: 780, getComputedStyle: (e) => ({ overflowX: 'visible', overflowY: 'visible', visibility: 'visible', display: 'block', position: 'static', contentVisibility: 'visible', contain: 'none', overflowClipMargin: '0px', ...e.style }) };
    return Array.from(vm.runInNewContext(SH.OVERFLOW_PROBE, { document: doc, window: win, getComputedStyle: win.getComputedStyle }).cut);
  };
  const clipX = { overflowX: 'clip', overflowY: 'visible' };
  assert.deepStrictEqual(run(clipX, { left: 400, top: 300, width: 200, height: 250 }), [], '横だけ切る祖先の下へ出た（縦は切られない）浮く箱を切れにした');
  assert.deepStrictEqual(run(clipX, { left: 900, top: 120, width: 200, height: 100 }), ['div.dbmenu'], '横だけ切る祖先の右で切れた浮く箱を集めない');
  const cv = { contentVisibility: 'auto', overflowClipMargin: '8px' };
  assert.deepStrictEqual(run(cv, { left: 400, top: 200, width: 200, height: 205 }), [], '描くのを省く枠の overflow-clip-margin の内（5px）を切れにした');
  assert.deepStrictEqual(run(cv, { left: 400, top: 200, width: 200, height: 212 }), ['div.dbmenu'], '描くのを省く枠の overflow-clip-margin の外（12px）を集めない');
  assert.deepStrictEqual(run({ overflowX: 'auto', overflowY: 'auto', overflowClipMargin: '8px' }, { left: 400, top: 200, width: 200, height: 205 }), ['div.dbmenu'], '捲る枠に clip margin を使った');
});
test('R128・近道の表のデータベースの行の画面: settings-shortcuts-db-light は設定を開き、近道の表の見出し「データベースの表のセルを選んでいるとき」まで捲る（足した画面。0.16.0 の 24 枚の1つで、版を 0.16.0 に上げる commit で基準にした）。サブアイテムの画面は開いた子のある行を両方開く', { timeout: 5000 }, () => {
  const s = SH.SCREENS.find((x) => x.name === 'settings-shortcuts-db-light');
  assert.ok(s && s.page === 'app' && s.theme === 'light', 'settings-shortcuts-db-light が無い');
  const where = 'データベースの表のセルを選んでいるとき';
  assert.ok(require('../src/shortcuts').SHORTCUTS.some((r) => r.where === where), '前提: 近道の表にデータベースの見出しが無い');
  assert.ok(s.act.includes("document.getElementById('tabBtnSettings').click()") && s.act.includes(`th.textContent === '${where}'`) && s.act.includes("scrollIntoView({ block: 'start' })"), '設定を開いてデータベースの見出しまで捲らない');
  // 0.16.0 で意図して変えた（版を 0.16.0 に上げる commit。Task G の後半: R130）: 取り直し待ちを空に戻した。足した画面（ADDED_160 の 24 枚の1つ）で、基準がある
  // 0.17.0 IV-1 で意図して変えた: アプリの画面の全部が 0.17.0 の取り直し待ち（RETAKE_170）
  // 0.17.0 で意図して変えた（版を 0.17.0 に上げる commit。Task G の後半: R103）: 取り直し待ちを空に戻した。0.17.0 で取り直した画面（ADDED_170 の1つ。KQ6 で持ち主が見た）で、基準がある
  // 0.18.0 XE-4（CR128）で意図して直した: 近道の表に「検索の窓」の行が増えるので、0.18.0 の取り直し待ち（RETAKEN_180）にある
  // 0.18.0 で意図して変えた（Task G・CR166）: 取り直し待ちを空に戻した。0.18.0 で取り直した画面（ADDED_180 の1つ）で、基準がある
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 全部の画面が 0.19.0 の取り直し待ち（RETAKE_190）
  // 0.19.0 で意図して変えた（取り直し待ちを空にする commit。Task G・CR50）: 取り直し待ちを空に戻した。0.19.0 の画面（SAME_190 の1つ。基準は替えていない）で、基準がある
  // 0.22.0 HB-1 で意図して変えた: アプリの画面の全部が 0.22.0 の取り直し待ち（RETAKE_220）
  assert.ok((!SH.RETAKE.has('settings-shortcuts-db-light') || RETAKE_220.includes('settings-shortcuts-db-light')) && SAME_190.includes('settings-shortcuts-db-light') && ADDED_180.includes('settings-shortcuts-db-light') && RETAKEN_180.includes('settings-shortcuts-db-light') && ADDED_170.includes('settings-shortcuts-db-light') && NEW_160.includes('settings-shortcuts-db-light') && fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', 'settings-shortcuts-db-light.png')));
  // 0.18.0 CU-1 で意図して直した: 取り直し待ちは 0.18.0 の表の画面（RETAKE_180）だけ（0.16.0 の画面は入らない）
  // 0.19.0 EL-3（計画 docs/plans/2026-11-28-190.md の「取り直す画面（RETAKE）」）で意図して変えた: 0.19.0 の取り直し待ち（RETAKE_190: 撮る画面の全部）も
  assert.deepStrictEqual([...SH.RETAKE].filter((n) => !RETAKE_180.includes(n) && !RETAKE_190.includes(n) && !NEW_200.includes(n) && !NEW_222.includes(n) && !NEW_223X.includes(n)), []);   // 0.22.3 Task G: NEW_223 も   // 0.20.0 IM-3: 足した画面（NEW_200）も。0.22.2 Task G: NEW_222 も
  assert.strictEqual(ADDED_160.length, 24);
  // db-subitems-light: 見本の答えは r1 と r3 の子を並べる（開いた形）ので、r3 の ▸ も押して ▾ にする（取り直しの画面で、閉じた ▸ の下に子が写っていた）
  const sub = SH.SCREENS.find((x) => x.name === 'db-subitems-light');
  assert.ok(/const tog3 = [^;]*\.dbsubtog/.test(sub.act) && sub.act.includes('tog3.click();') && sub.act.includes("t3.getAttribute('aria-expanded') !== 'true'"), 'サブアイテムの画面で r3 の ▸ を開かない');
});

// 0.17.0 Task G の前半の見比べ（R84）で見つけた撮る画面の誤り2つ: minutes-db-* の「日付」の時刻が題名の時刻と9時間ずれる（見本が createdAt の UTC の字を切り出して
// いた。本物の rowView は DB のプロセスの時刻（日本の PC では日本の時刻）で書く）・todo-task-light が ToDo の行を写さない（見えない［タスクにする］に focus() しても
// フォーカスが入らず、捲れもしない）
test('R84: minutes-db の見本の「日付」の時刻は、題名と同じ TIME_ZONE の時刻（UTC の字でない）', { timeout: 5000 }, () => {
  for (const n of ['minutes-db-light', 'minutes-db-dark', 'sidebar-minutes-light']) {
    const rows = SH.SCREENS.find((s) => s.name === n).answers['koeApp.dbView'].rows;
    assert.ok(rows.length >= 3, n);
    for (const r of rows) {
      const hm = (/ (\d{2}:\d{2}) の議事録$/.exec(String(r.title).replace(/ (\d):/, ' 0$1:')) || [])[1];
      assert.ok(hm, `${n}: 題名に時刻が無い（${r.title}）`);
      assert.strictEqual(r.mdate.time, hm, `${n}: ${r.title} の「日付」の時刻が題名と違う`);
    }
  }
});
test('R84: todo-task-light は、［タスクにする］の ToDo の行にフォーカスを入れてから（乗せる・フォーカスで出る）ボタンにフォーカスし、入らなければ投げる', { timeout: 5000 }, () => {
  const s = SH.SCREENS.find((x) => x.name === 'todo-task-light');
  const a = s.act;
  const row = a.indexOf("closest('.blk')"); const btn = a.indexOf('bs[1].focus()');
  assert.ok(row > 0 && btn > row, '［タスクにする］の行にフォーカスを入れてからボタンにフォーカスしていない');
  assert.ok(a.includes('document.activeElement !== bs[1]') && /document\.activeElement !== bs\[1\]\) throw new Error/.test(a), 'ボタンにフォーカスが入らなくても撮る');
});

// ---------------------------------------------------------------- 0.17.1 OD-3（計画 docs/plans/2026-11-18-171.md の決めたこと 14・15〜21・F225〜F227・F229）
// 本物のマウス（webContents.sendInputEvent）で浮く窓の閉じ方と止め方を見る確かめ（DISMISS_STEPS・DISMISS_PROBE・judgeDismiss）。撮る画像は変えない
const dstep = (name, phases, bar) => ({ name, bar: Boolean(bar), phases });
test('OD-3・F225: judgeDismiss の表（どの手も、押した後の窓の数と押した所の形が決めた形なら OK。1つでも違えば NG と違った手の名前。捲り棒の手は窓の数だけを照らし、捲り棒が無ければ参考）', { timeout: 5000 }, () => {
  const base = { pops: 0, sel: [], focus: '', title: '案件の一覧', picked: '', sideW: 260, lock: false, page: '案件の一覧' };   // データベースの題名（撮る画面の答えの「案件の一覧」。D77 の外）
  const ok = (want, got = {}) => ({ want, got: { ...base, ...got }, base });
  // 全部そろう
  let j = SH.judgeDismiss([dstep('head', [ok({ pops: 0 })]), dstep('lock', [ok({ pops: 0 }), ok({ pops: 1, lock: true }, { pops: 1, lock: true })])]);
  assert.deepStrictEqual([j.ok, j.bad], [true, []]);
  // 閉じ残り
  j = SH.judgeDismiss([dstep('head', [ok({ pops: 0 }, { pops: 1 })])]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['head']], '閉じ残りを OK と読んだ');
  // 止め損ね: セルが選ばれた・フォーカスがセルへ・題名の字が変わった・字が選ばれた・サイドバーの幅が変わった・ページが開いた
  for (const [name, want, got] of [
    ['cell', { pops: 0, sel: [] }, { sel: ['r2:c3'] }],
    ['focus', { pops: 0, focusNot: ['.dbcell', '.dbcolbtn'] }, { focus: '.dbcell' }],
    ['title', { pops: 0, titleSame: true }, { title: '案件の一覧z' }],   // データベースの題名（D77 の外）
    ['drag', { pops: 0, picked: '' }, { picked: '案件' }],
    ['grip', { pops: 0, sideSame: true }, { sideW: 320 }],
    ['page', { pops: 0, pageSame: true }, { page: '議事録' }],
    ['sel-not', { pops: 0, selNot: ['r2:c3'] }, { sel: ['r3:c2', 'r2:c3'] }],
    ['lock', { pops: 1, lock: true }, { pops: 1, lock: false }],
    ['back', { pops: 0, focus: '.dbcolbtn' }, { focus: '#pTitle' }],
    // 0.17.1 OD-5（決めたこと 23）: / メニューの外の押しは届く。フォーカスかカーソルが押した行に無ければ NG
    ['slash-row', { pops: 0, row: 'b1', caret: 'b1' }, { row: 'b2', caret: 'b1' }],
    ['slash-caret', { pops: 0, row: 'b1', caret: 'b1' }, { row: 'b1', caret: '' }],
    // 0.18.0 XE-5: 16. 文字の色のメニュー → 本文の別の行を押す → 窓 0・フォーカスとカーソルはその行。色のメニューが残る・閉じるだけ（押した行に移らない）なら NG
    ['color-left', { pops: 0, row: 'b1', caret: 'b1' }, { pops: 1, row: 'b2', caret: 'b2' }],
    ['color-shut-only', { pops: 0, row: 'b1', caret: 'b1' }, { pops: 0, row: 'b2', caret: 'b2' }],
  ]) {
    j = SH.judgeDismiss([dstep(name, [ok(want, got)])]);
    assert.deepStrictEqual([j.ok, j.bad], [false, [name]], `${name}: 止め損ねを OK と読んだ`);
  }
  // 2つ目の段だけ違う
  j = SH.judgeDismiss([dstep('lock', [ok({ pops: 0 }), ok({ pops: 1, lock: true }, { pops: 2, lock: true })])]);
  assert.deepStrictEqual(j.bad, ['lock'], '2つ目の段の違いを見ない');
  // 0.17.1 OD-5: / メニューを閉じて、押した行にフォーカスとカーソルが移れば OK。/ メニューが残れば NG
  j = SH.judgeDismiss([dstep('slash', [ok({ pops: 0, row: 'b1', caret: 'b1' }, { row: 'b1', caret: 'b1' })])]);
  assert.deepStrictEqual([j.ok, j.bad], [true, []], '/ メニューの手がそろっているのに NG');
  j = SH.judgeDismiss([dstep('slash', [ok({ pops: 0, row: 'b1', caret: 'b1' }, { pops: 1, row: 'b2', caret: 'b2' })])]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['slash']], '/ メニューの閉じ残り・押しの止め過ぎを OK と読んだ');
  // 0.18.0 XE-5: 16. 文字の色のメニュー → 本文の別の行を押す → 窓 0・フォーカスとカーソルはその行なら OK
  j = SH.judgeDismiss([dstep('color', [ok({ pops: 0, row: 'b1', caret: 'b1' }, { row: 'b1', caret: 'b1' })])]);
  assert.deepStrictEqual([j.ok, j.bad], [true, []], '文字の色のメニューの手がそろっているのに NG');
  // 捲り棒の手: 窓の数だけを照らす（捲れたかは記録だけ）。捲り棒が無ければ参考（OK）
  j = SH.judgeDismiss([dstep('bar', [ok({ pops: 0, sel: [] }, { sel: ['r1:c1'], scrolled: 40 })], true)]);
  assert.strictEqual(j.ok, true, '捲り棒の手で窓の数のほかを照らした');
  j = SH.judgeDismiss([dstep('bar', [ok({ pops: 0 }, { pops: 1 })], true)]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['bar']], '捲り棒の手の閉じ残りを OK と読んだ');
  j = SH.judgeDismiss([dstep('bar', [{ want: { pops: 0 }, got: null, base, none: '捲り棒が無い', nobar: true }], true)]);
  assert.strictEqual(j.ok, true);
  assert.match(j.notes.join(' '), /捲り棒が無い/);
  // 測れなかった手は NG
  j = SH.judgeDismiss([dstep('head', [{ want: { pops: 0 }, got: null, base }])]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['head']], '測れなかった手を OK と読んだ');
  assert.strictEqual(SH.judgeDismiss([]).ok, false, '手が無いのに OK');
});

test('OD-3・F225（R26）: judgeDismiss の捲り棒の手の参考は、捲り棒が無かった1段目と、そのために押さなかった後の段だけ。後の段が測れない・隠れている・押さなかったのに1段目に捲り棒があった・1段目が捲り棒の無いほかの理由で測れない、は NG。main.js は捲り棒が無ければ後の段を押さない', { timeout: 5000 }, () => {
  const base = { pops: 0, sel: [], focus: '', title: '案件の一覧', picked: '', sideW: 260, lock: false, page: '案件の一覧' };   // データベースの題名（撮る画面の答えの「案件の一覧」。D77 の外）
  const ok = (want, got = {}) => ({ want, got: { ...base, ...got }, base });
  const nobar = { want: { pops: 0 }, got: null, base, none: '捲り棒が無い', nobar: true };
  const skip = { want: { pops: 0, sel: ['r2:title'] }, got: null, base, skip: true };
  // 捲り棒が無い: 1段目は参考、押さなかった2段目も参考（OK）
  let j = SH.judgeDismiss([dstep('bar', [nobar, skip], true)]);
  assert.strictEqual(j.ok, true, '捲り棒が無いときの参考を NG と読んだ');
  assert.match(j.notes.join(' '), /捲り棒が無い/);
  // 2段目（止める印が残らないかの段: F229）が測れない・押す所が隠れている → NG
  for (const none of ['押す所が隠れている（上に .dbmenu・10,10）', '押す所が無い']) {
    j = SH.judgeDismiss([dstep('bar', [ok({ pops: 0 }, { scrolled: 0 }), { want: { pops: 0, sel: ['r2:title'] }, got: null, base, none }], true)]);
    assert.deepStrictEqual([j.ok, j.bad], [false, ['bar']], `2段目が測れない（${none}）のを参考で OK と読んだ`);
  }
  // 捲り棒があったのに2段目を押さなかった → NG
  j = SH.judgeDismiss([dstep('bar', [ok({ pops: 0 }, { scrolled: 0 }), skip], true)]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['bar']], '捲り棒があったのに押さなかった段を OK と読んだ');
  // 捲り棒が無いのに2段目を測れなかった（押さない印が無い）→ NG
  j = SH.judgeDismiss([dstep('bar', [nobar, { want: { pops: 0, sel: ['r2:title'] }, got: null, base, none: '押す所が無い' }], true)]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['bar']], '捲り棒が無いときの2段目の測れないを参考と読んだ');
  // 1段目が捲り棒の無いほかの理由（手の途中の落ち）で測れない → NG
  j = SH.judgeDismiss([dstep('bar', [{ want: {}, got: null, base: null, none: '形を読む: 時間切れ' }], true)]);
  assert.deepStrictEqual([j.ok, j.bad], [false, ['bar']], '捲り棒の手の途中の落ちを参考で OK と読んだ');
  // main.js: 捲り棒が無ければ印 nobar を付け、後の段は押さずに skip の印で残す
  const main = fs.readFileSync(path.join(ROOT, 'tools', 'shots', 'main.js'), 'utf8');
  assert.match(main, /nobar/, 'main.js が捲り棒が無いことを印にしない');
  assert.match(main, /skip: true/, 'main.js が押さなかった後の段を残さない');
});

test('OD-3・F225: DISMISS_STEPS の手順（計画の OD-3 の 1〜13 と、本物の押しが届くかの手）と DISMISS_PROBE の字面。撮る道具が本物のマウス（sendInputEvent）で押し、judgeDismiss で照らし、NG なら終わりの番号を 1 にする', { timeout: 5000 }, () => {
  const names = SH.DISMISS_STEPS.map((s) => s.name);
  // 0.17.1 直し（R27）で意図して足した: 本物のタップ（DevTools の Input.dispatchTouchEvent）の手 ref-touch・touch
  // 0.17.1 OD-5（決めたこと 23・PQ171-11）で意図して足した: 15 の手 slash（/ メニューの外の押しは通す）
  // 0.18.0 XE-5（計画 docs/plans/2026-11-18-180.md の決めたこと 68・「意図して変えるテスト」）で意図して足した: 16 の手 color（文字の色のメニューの外の押しは通す）
  assert.deepStrictEqual(names, ['ref', 'head', 'cell', 'title-z', 'lock', 'right', 'middle', 'drag-title', 'grip', 'double', 'bar', 'tab-esc', 'filter', 'pick', 'ref-touch', 'touch', 'slash', 'color']);
  const by = new Map(SH.DISMISS_STEPS.map((s) => [s.name, s]));
  const wants = (n) => by.get(n).acts.map((a) => a.want);
  assert.deepStrictEqual(wants('ref'), [{ pops: 0, sel: ['r2:title'] }], '本物の押しが届くかの手（窓が無いときはセルが選ばれる）');
  assert.deepStrictEqual(wants('head'), [{ pops: 0 }]);
  assert.deepStrictEqual(wants('cell'), [{ pops: 0, sel: [], focusNot: ['.dbcell', '.dbcolbtn'] }]);
  assert.deepStrictEqual(wants('title-z'), [{ pops: 0, titleSame: true, focusNot: ['#pTitle'] }]);
  assert.deepStrictEqual(wants('lock'), [{ pops: 0 }, { pops: 1, lock: true }], '「ロック中」の1回目は閉じるだけ、2回目で［ロックを外す］だけ');
  assert.deepStrictEqual(wants('right'), [{ pops: 0 }], '右の押しで行のメニューが開く');
  assert.deepStrictEqual(wants('middle'), [{ pops: 1 }], '中の押しで閉じる');
  assert.deepStrictEqual(wants('drag-title'), [{ pops: 0, picked: '', titleSame: true }]);
  assert.deepStrictEqual(wants('grip'), [{ pops: 0, sideSame: true }]);
  assert.deepStrictEqual(wants('double'), [{ pops: 0, picked: '' }]);
  assert.deepStrictEqual(wants('bar'), [{ pops: 0 }, { pops: 0, sel: ['r2:title'] }], '捲り棒の後の押しが届く（止める印が残らない）');
  assert.strictEqual(by.get('bar').bar, true);
  assert.deepStrictEqual(wants('tab-esc'), [{ pops: 0, focus: '.dbcolbtn' }]);
  assert.deepStrictEqual(wants('filter'), [{ pops: 0, sel: [] }], '設定の窓の押しも止める（2026-11-21 の PQ171-6 の答え）');
  assert.deepStrictEqual(wants('pick'), [{ pops: 0, selNot: ['r2:title'] }]);
  assert.deepStrictEqual(wants('ref-touch'), [{ pops: 0, sel: ['r2:title'] }], '本物のタップが届くかの手（窓が無いときはセルが選ばれる）');
  assert.deepStrictEqual(wants('touch'), [{ pops: 0, sel: [], focusNot: ['.dbcell', '.dbcolbtn'] }], '外のタップは閉じるだけ（R27）');
  assert.deepStrictEqual(wants('slash'), [{ pops: 0, row: 'b1', caret: 'b1' }], '/ メニューの外の押しは、閉じてフォーカスとカーソルが押した行へ（OD-5）');
  assert.match(by.get('slash').open, /' \/'/, '/ メニューの手が行の末で / を打たない');
  assert.match(by.get('slash').open, /dataset\.id === 'b2'/, '/ メニューの手が b2 の行で開かない');
  assert.match(by.get('slash').acts[0].press.at, /dataset\.id === 'b1'/, '/ メニューの手が b1 の行を押さない');
  // 0.18.0 XE-5: 文字の色のメニューの手（b2 の字を選んで帯の［色］で開き、b1 の字を押す）
  assert.deepStrictEqual(wants('color'), [{ pops: 0, row: 'b1', caret: 'b1' }], '文字の色のメニューの外の押しは、閉じてフォーカスとカーソルが押した行へ（XE-5）');
  assert.match(by.get('color').open, /dataset\.id === 'b2'/, '文字の色のメニューの手が b2 の行で開かない');
  assert.match(by.get('color').open, /b\.title === '色'/, '文字の色のメニューの手が帯の［色］を押さない');
  assert.match(by.get('color').open, /last\.length - 4/, '文字の色のメニューの手が b2 の末の字を選ばない（帯が押す b1 の行の頭に重なる: CR130）');
  assert.match(by.get('color').acts[0].press.at, /dataset\.id === 'b1'/, '文字の色のメニューの手が b1 の行を押さない');
  // 押し方: 右・中・なぞる・2回続けた押し・取っ手の引っ張り・捲り棒・キー
  const act = (n, i = 0) => by.get(n).acts[i];
  assert.strictEqual(act('right').press.button, 'right');
  assert.strictEqual(act('middle').press.button, 'middle');
  assert.ok(act('drag-title').press.drag && act('grip').press.drag, 'なぞる・引っ張るの手が無い');
  assert.strictEqual(act('double').press.clickCount, 2);
  assert.strictEqual(act('bar').press.at, 'bar');
  assert.deepStrictEqual(act('tab-esc').keys, ['Tab', 'Escape']);
  assert.deepStrictEqual(act('title-z').keys, ['z']);
  assert.strictEqual(act('ref-touch').press.touch, true);
  assert.strictEqual(act('touch').press.touch, true);
  for (const s of SH.DISMISS_STEPS) {
    // 0.17.1 OD-5 で意図して足した: / メニューの手は本文の行を持つ edit-slash-light の答え
    assert.ok(['db-locked-light', 'db-table-light', 'edit-slash-light'].includes(s.screen) && SH.SCREENS.some((x) => x.name === s.screen), `${s.name}: 撮る画面の答えを使わない`);
    assert.ok(typeof s.open === 'string', `${s.name}: 開く文が無い`);
  }
  assert.match(SH.DISMISS_PROBE, /getSelection/);
  assert.match(SH.DISMISS_PROBE, /aria-selected/);
  assert.match(SH.DISMISS_PROBE, /activeElement/);
  assert.match(SH.DISMISS_PROBE, /sideGrip|#side/);
  assert.match(SH.DISMISS_PROBE, /focusNode/, 'DISMISS_PROBE がカーソルの行を読まない（OD-5）');
  const m = read('tools/shots/main.js');
  assert.match(m, /sendInputEvent\(\{ type: 'mouseDown'/, '本物のマウスで押していない');
  assert.match(m, /SH\.judgeDismiss\(/, 'judgeDismiss で照らしていない');
  assert.match(m, /SH\.DISMISS_STEPS/);
  assert.match(m, /errors\.push\(`外の押し/, 'NG を終わりの番号に入れていない');
  assert.match(m, /elementFromPoint\(x, y\)/, '押す所に別の物が重なっているかを見ていない（R21）');
  assert.match(m, /Input\.dispatchTouchEvent/, '本物のタップで押していない（R27）');
  assert.match(m, /Emulation\.setTouchEmulationEnabled/, 'タップの手でタッチを有効にしていない（R27）');
});

// 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR24。CR17 の electron-smoke の「icon-pop-light の操作 が 10000ms で返らない」の見込みの原因）:
// 操作（act）の中の待ち（until の「50 回 × 100 ミリ秒」・決まった回数の待ちの繰り返し・決まった待ち）の合計が、外で操作を待つ時間（within）を越えると、
// 遅いが生きている機械で、中の待ちが済む前に外が「返らない」と投げる（OPEN_ICON は 2 つの until と 100 ミリ秒で 10.1 秒、外は 10 秒だった）。
// 外の時間は、どの操作の中の待ちの合計の 1.5 倍（込んだ機械でタイマーが遅れる分）より長い
const actWaitBound = (act) => {
  let rest = act;
  let ms = 0;
  const def = /const until = async[^\n]*?i < (\d+)[^\n]*?setTimeout\(r, (\d+)\)\);[^\n]*\n/.exec(rest);
  if (def) { rest = rest.replace(def[0], ''); ms += (rest.match(/await until\(/g) || []).length * Number(def[1]) * Number(def[2]); }
  rest = rest.replace(/for \(let i = 0; i < (\d+) && [^;]*; i\+\+\) await (?:w\((\d+)\)|new Promise\(\(r\) => setTimeout\(r, (\d+)\)\))/g, (_, k, a, b) => { ms += Number(k) * Number(a || b); return ''; });
  for (const m of rest.matchAll(/setTimeout\(r2?, (\d+)\)|\bw\((\d+)\)/g)) ms += Number(m[1] || m[2]);
  // 数えられない形（繰り返しの中で待つ・while）は投げる（数え方を足す）
  if (/while \(|for \([^)]*\)\s*(\{[^}]*)?await/.test(rest)) throw new Error(`数えられない待ちの形: ${act.slice(0, 200)}`);
  return ms;
};
test('撮る画面の操作を外で待つ時間（tools/shots/main.js の ACT_MS）は、どの操作の中の待ちの合計の 1.5 倍より長い（CR24）', { timeout: 5000 }, () => {
  const m = read('tools/shots/main.js');
  const at = /^const ACT_MS = (\d+);/m.exec(m);
  assert.ok(at, 'tools/shots/main.js に ACT_MS が無い');
  const actMs = Number(at[1]);
  // 操作を走らせる所（慣らし・録音バー・パネル・画面・拡大の録音バー・外の押しの窓を開く）は、どれも ACT_MS で待つ
  const runs = [...m.matchAll(/executeJavaScript\((?:[\w.[\]]+\.act|SH\.dismissOpen\(step\.open\)), true\), (\w+),/g)].map((x) => x[1]);
  assert.ok(runs.length >= 6, `操作を走らせる所が ${runs.length} か所`);
  assert.deepStrictEqual([...new Set(runs)], ['ACT_MS']);
  const acts = [...SH.SCREENS.filter((s) => s.act).map((s) => [s.name, s.act]), ...SH.DISMISS_STEPS.filter((s) => s.open).map((s) => [`外の押し ${s.name}`, SH.dismissOpen(s.open)])];
  assert.ok(acts.length > 200);
  const worst = acts.map(([name, act]) => [name, actWaitBound(act)]).sort((a, b) => b[1] - a[1]);
  assert.ok(worst[0][1] >= 15000, `いちばん長い操作の待ちの合計の見積もりが短すぎる（数え方の誤り）: ${JSON.stringify(worst.slice(0, 3))}`);
  for (const [name, ms] of worst) assert.ok(actMs > ms * 1.5, `${name} の中の待ちの合計 ${ms} ミリ秒の 1.5 倍が、外で待つ ${actMs} ミリ秒を越える`);
});

// 0.20.0 IM-3（計画 docs/plans/2026-12-02-200.md の「撮る画面」・決めたこと 5・6・F299）: メモの画像の行の3枚は計画の表にあり、取り直し待ち（まだ基準が無い）。
// 画像は字の無い無地の図（tools/png.js）で、名前は中身の SHA-256。media:read の答えは名前ごと（base64 の字で持ち、撮る道具の main が Buffer に戻す）
test('IM-3: メモの画像の行の撮る画面（明暗と見る画面）は計画の「撮る画面」にあり、答えの図は名前の SHA-256 と同じ中身の PNG', { timeout: 5000 }, () => {
  for (const n of NEW_200) {
    const s = SH.SCREENS.find((x) => x.name === n);
    // 0.20.0 で意図して変えた（取り直し待ちを空にする commit。Task G・AQ200-15）: 持ち主の OK の後に基準にした（取り直し待ちでなく、基準がある）
    // 0.22.0 HB-1 で意図して変えた: アプリの画面の全部が 0.22.0 の取り直し待ち（RETAKE_220）
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n}: 基準が無い`);
  }
  const a = SH.memoImageAnswers();
  const doc = a['koeApp.pageGet'].page.memoDoc;
  const imgs = doc.filter((b) => b.type === 'image');
  assert.strictEqual(imgs.length, 2);
  assert.ok(imgs.some((b) => b.width && b.width < b.w), '幅を変えた画像が無い');
  for (const b of imgs) {
    const r = a[`koeApp.mediaRead:${b.media}`];
    const bytes = Buffer.from(r.bytesB64, 'base64');
    assert.strictEqual(b.media, `${require('crypto').createHash('sha256').update(bytes).digest('hex')}.png`);
    const im = P.decodePng(bytes);
    assert.deepStrictEqual([im.width, im.height, r.type], [b.w, b.h, 'image/png']);
  }
  const m = read('tools/shots/main.js');
  assert.ok(m.includes("bytes: Buffer.from(bytesB64, 'base64')"), '撮る道具の main が base64 の字をバイトに戻していない');
});

// 0.22.3 売る前の直し（計画 docs/plans/2026-12-22-commercial.md の「作りながら選んだこと」）: 返さない答えの Promise を誰も持たないと、GC で片づいたときに Electron が
// 「答えが来ない」失敗を画面へ返し、「送っています…」の2枚目が「送れませんでした」に変わる（CI で2回続けて 9751 画素の違い）
test('返さない答え（__hang）は、メモリの掃除（GC）の後も片づかない（撮る間に「送っています…」が変わらない）', async () => {
  const v8 = require('node:v8');
  const vm = require('node:vm');
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const refs = { held: new WeakRef(SH.hangForever()), loose: new WeakRef(new Promise(() => {})) };
  for (let i = 0; i < 20 && refs.loose.deref(); i++) { await new Promise((r) => setTimeout(r, 5)); gc(); }
  assert.strictEqual(refs.loose.deref(), undefined, 'この確かめの GC が動いていない');
  assert.ok(refs.held.deref() instanceof Promise, '返さない答えが GC で片づいた');
  assert.ok(fs.readFileSync(path.join(ROOT, 'tools/shots/main.js'), 'utf8').includes('if (v && typeof v === \'object\' && v.__hang === true) return SH.hangForever();'), '撮る道具が SH.hangForever を使っていない');
});
