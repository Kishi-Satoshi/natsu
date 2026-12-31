'use strict';
// Claude デスクトップの拡張機能（src/mcp-ext/。配る形は NaTsu.mcpb）の、main の側の部品
// （計画 docs/plans/2026-12-29-claude-ext.md の決めたこと 3〜5・7。純粋: ファイルに触れない）
const manifest = require('./mcp-ext/manifest.json');

const EXT_VERSION = manifest.version;
const EXT_FILE = 'NaTsu.mcpb';
// NaTsu の場所を拡張機能に知らせる紙（DB のフォルダに置く）。読むのは src/mcp-ext/index.js
const PAPER_NAME = 'natsu.mcp-app';
const FRESH_MS = 24 * 60 * 60 * 1000;

function paperText({ exe, script, dbDir }) {
  for (const p of [exe, script, dbDir]) if (typeof p !== 'string' || !p || /[\r\n]/.test(p)) throw new Error('紙に書けないパス');
  return `exe ${exe}\nscript ${script}\ndata ${dbDir}\n`;
}

const versionOk = (v) => typeof v === 'string' && v.length <= 14 && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v);

// 入っている拡張機能（v）が、NaTsu に付いてくる物より古いか
function extOld(v, latest = EXT_VERSION) {
  const a = v.split('.').map(Number);
  const b = latest.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

// 設定にある、最後につながった印 { v, at } → { v, at } か null（形が違えば無いものとする）
function seenOf(settings) {
  const e = settings && settings.mcpExt;
  return e && typeof e === 'object' && versionOk(e.v) && typeof e.at === 'string' && Number.isFinite(Date.parse(e.at)) ? { v: e.v, at: e.at } : null;
}

// 前の形の登録を、自動で消してよいか（決めたこと 5・CF1）。設定だけで分かる分
function mayRemoveOld(settings, now) {
  const seen = seenOf(settings);
  if (!seen || settings.mcpOldRemoved === true || settings.mcpKeepOld === true) return false;
  const age = now - Date.parse(seen.at);
  return age >= 0 && age <= FRESH_MS;
}
// 残っている前の形の登録が、外してよい形か。states は設定ファイルごとの状態（mcpFileStates）、claudes は Claude の数（MC.claudeCount）
const CLEAR_OK = new Set(['same', 'stale', 'none']);
const clearable = ({ states, claudes }) => claudes === 1 && states.every((s) => CLEAR_OK.has(s)) && states.some((s) => s !== 'none');
// Claude が終了すれば外せるか（画面の「NaTsu が外します」と見回りは、同じこれで決める。D261）
const oldReady = ({ settings, now, states, claudes }) => mayRemoveOld(settings, now) && clearable({ states, claudes });
// running は Claude デスクトップが動いているか（true・false・null）
function removeOld({ settings, now, states, claudes, running }) {
  return oldReady({ settings, now, states, claudes }) && running === false;
}

module.exports = { EXT_VERSION, EXT_FILE, PAPER_NAME, paperText, versionOk, extOld, seenOf, mayRemoveOld, clearable, oldReady, removeOld };
