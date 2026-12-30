/*
 * mainlib.js — main.js から切り出した判断（Electron に依存しない部分）
 *
 * main.js は Electron を require するので、テストから直接は読み込めない。
 * 実機で踏んだ不具合の「判断」だけをここに置き、test/main.test.js で実行して
 * 固定する。main.js がこれらを本当に呼んでいるかは repo.test.js で見る。
 */
'use strict';

const path = require('path');
const crypto = require('crypto');
const natsulink = require('./natsulink');
// 議事録の経過の表と積み方（0.10.0 K-1。DB のプロセスと MCP も同じ部品を読む）
const SL = require('./statelog');
const memoTypes = require('./memoTypes');
const mtype = require('./meetingType');

// ---------------------------------------------------------------- 要約の書き戻し
// 要約は数分かかる。その間に利用者がページを削除していることがある。
// 入口で読んだ page をそのまま保存すると、削除した議事録が復活する
// （「消したはずの議事録が戻ってくる」）。必ずいま保存されているページを
// 読み直し、無ければ何も書かずに null を返す。
// apply(page) は、生成物だけを最新のページに載せる（タイトルやメモは
// 要約中に編集されているかもしれないので、古いコピーで上書きしない）。
// 第2a1回 M-1（ST1・F6・F12）: 議事録の保存は db.call(cmd, args)（非同期）を通る。page.get → apply → page.put { page, baseRev }。
// 画面の書き込みは main を通らないので「読む → 書く」の間に割り込まれうる。版（rev）が違えば保存の側が conflict を投げるので、
// 読み直して同じ当て方をもう一度する（SAVE_TRIES 回まで）。それでもぶつかれば conflict を投げる（null は呼び手が
// 「ページが消された」と読んで要約を黙って捨てるので返さない）。「ページが無い」は page.get か page.put が null と答えたときだけ。
// ほかの失敗（db-down・retry・unavailable など）も飲み込まずに投げる
const SAVE_TRIES = 5;
async function saveIfExists(db, pageId, apply) {
  let last = null;
  for (let i = 0; i < SAVE_TRIES; i++) {
    const got = await db.call('page.get', { id: pageId });
    if (!got || !got.page) return null;
    const saved = got.page;
    apply(saved);
    // 0.14.0 MB-3（R165）: メモ（memo・memoDoc）は送らない（page.put は保存してあるメモのまま。書き戻しの引数がメモの行の大きさで上限を越えない）
    delete saved.memo; delete saved.memoDoc;
    try {
      return await db.call('page.put', { page: saved, baseRev: saved.rev });
    } catch (e) {
      if (!e || e.code !== 'conflict') throw e;
      last = e;
    }
  }
  throw last;
}

// 0.14.0 MB-3（R165）: 締め（meeting.finalize）と復旧（meeting.recover）の引数が DB の上限（validate の LIMITS.bytes）を越えるとき、メモの行（page.memoDoc）を
// 外した写しにする（素の文字のメモ memo は残る。メモの大きさで締めと復旧を断られない）。越えなければ渡したまま → { args, dropped }
function fitMemoDoc(args, limit = require('./db/validate').LIMITS.bytes) {
  const page = args && args.page;
  if (!page || typeof page !== 'object' || page.memoDoc === undefined) return { args, dropped: false };
  let size = Infinity;
  try { size = Buffer.byteLength(JSON.stringify(args), 'utf8'); } catch (_) { /* 数えられなければ外す */ }
  if (size <= limit) return { args, dropped: false };
  const { memoDoc: _drop, ...rest } = page;
  return { args: { ...args, page: rest }, dropped: true };
}

// 0.14.0 MB-2 直し2（R210）: メモの行に飾り（rich）も色（color）も無いか（子の行も）。種類を替えたときの雛形の置き換えは、素の文字のメモ（memo）が雛形のままで、
// かつこれが真のときだけ（雛形の見出しを太字にした・行に色を付けたメモは手を付けたメモ）。行が無い（undefined・前の版のページ）は真
function memoDocBare(doc) {
  if (!Array.isArray(doc)) return true;
  return doc.every((b) => !b || typeof b !== 'object' || (b.rich == null && !b.color && memoDocBare(b.children)));
}

// 0.22.0 AUDIT AU-2（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果。2a1 の M-3 を改めた）: 落ちた会議の下書きに、利用者のメモがあるか。
// 素の文字（memo と、メモの行 memoDoc の素の文字）が空白だけか、手を付けていない雛形（どれかの型の雛形・今のアジェンダの雛形 legacy）なら無い。
// 飾り・色のある行（memoDocBare でない）と画像の行はある（雛形の文字のままでも、手を付けたメモ: 0.14.0 R210 と同じ）
function draftHasMemo(d, legacy = mtype.listTypes().map((x) => x.agenda).filter(Boolean)) {
  if (!d || typeof d !== 'object') return false;
  const doc = Array.isArray(d.memoDoc) ? d.memoDoc : null;
  if (doc && !memoDocBare(doc)) return true;
  const texts = [typeof d.memo === 'string' ? d.memo : ''];
  if (doc) texts.push(require('./memoDoc').memoPlain(doc));
  return texts.some((t) => !memoTypes.isUntouchedMemo(t, legacy));
}

// 0.22.0 AUDIT AU-3（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: 正しい控えの時刻（ISO）が nowMs より 3 日を超えて古いか（ちょうど 3 日・読めない・無いは偽）
const BACKUP_STALE_MS = 3 * 86400000;
function backupStale(at, nowMs) {
  const t = typeof at === 'string' && at ? Date.parse(at) : NaN;
  return Number.isFinite(t) && nowMs - t > BACKUP_STALE_MS;
}

// ---------------------------------------------------------------- 会議の長さ
// endAt は停止時刻（stoppedAt）。以降の文字起こし待ちを混ぜると 4分の会議が
// 12分になる。一時停止したまま停止した場合、pausedAt から endAt までを
// 一時停止として引く（Date.now() で引くと待ち時間の分だけ短く、負にもなる）。
function meetingDurationSec(m, endAt) {
  const end = endAt || Date.now();
  const pausedTotal = (m.pausedMs || 0) + (m.paused ? Math.max(0, end - m.pausedAt) : 0);
  return Math.max(0, Math.round((end - m.startedAt - pausedTotal) / 1000));
}

// ---------------------------------------------------------------- 初期プロンプトの尻尾
// 次の区間の初期プロンプトには直前の発言の末尾を渡す。失敗区間の text は
// 「（この区間の認識に失敗: …）」というエラー文なので、渡すと次の区間が
// エラー文を「文例」として真似る。直近の成功区間から取り、最大2件だけ遡る
// （それ以上前の発言は文脈として古い）。
// 文字起こし待ち（pending。本文がまだ無い）は飛ばす（#8/#42）。飛ばさないと、末尾に
// 待ちが並んでいるあいだ毎回空になり、直前の発言の文脈が途切れる。
function promptTail(segments) {
  const done = (segments || []).filter((s) => s && !s.pending);
  const n = done.length;
  for (let i = n - 1; i >= Math.max(0, n - 2); i--) {
    const s = done[i];
    if (!s.failed) return String(s.text || '').slice(-100);
  }
  return '';
}

// ---------------------------------------------------------------- ホットキー
// entries: [{ label, accel, handler }]。register(accel, handler) は成功で true。
// 片方が他アプリと衝突していても、もう片方は使えるままにする（以前は
// 片方の失敗で両方を解除し、音声入力まで効かなくなっていた）。
// accel が空なら「未設定」で、失敗には数えない。
function registerHotkeys(entries, register) {
  const failed = [];
  for (const e of entries) {
    if (!e.accel) continue;
    let ok = false;
    try { ok = Boolean(register(e.accel, e.handler)); } catch (_) { ok = false; }
    if (!ok) failed.push(e.label);
  }
  return { ok: failed.length === 0, failed };
}

// failed: registerHotkeys の failed。accelOf: { 議事録: 'Alt+M' }
// 保存時の warning（その場の一回の失敗「登録できませんでした」）に使う。
// いまの登録状態（「登録できていません」）は hotkeyStatus が組む。
function hotkeyFailureMessage(failed, accelOf) {
  if (!failed.length) return '';
  return `${failed.map((l) => `${l}のホットキー ${accelOf[l]} `).join('と')}は他のアプリが使用中のため登録できませんでした`;
}

// 側（画面に出す名前）と設定のキー名の対応。
// 0.15.1 ND-1（D114・WQ5・計画 docs/plans/2026-11-04-151.md の決めたこと 7）: 音声入力の全体のキーを無くしたので、側は議事録の1つだけ
// （前の設定の hotkey は読まない。知らせの文とトレイの注記の形は今のまま）
const HOTKEY_SIDES = [['議事録', 'meetingHotkey']];
const HOTKEY_KEY_OF = { 議事録: 'meetingHotkey' };
const accelOf = (keys) => ({ 議事録: keys.meetingHotkey });

// 「設定（利用者が選んだキー）」と「実際に登録しているキー」の関係を、画面と
// トレイに出す形にする。設定と登録を分けて持つのは、起動時に既定へ退避しても
// 設定を書き換えないため（設定を書き換えると settings:get が既定を返して設定
// 画面に既定が出、次の無関係な保存でディスクにも漏れて利用者のキーが黙って消える）。
//   wanted: 設定のキー { meetingHotkey }
//   active: 登録を試みたキー（退避で既定になっている側がある）
//   failed: registerHotkeys(active…) の failed ＝ いま登録できていない側
// 戻り値:
//   active: トレイに出すキー。登録できていない側は利用者のキーを名乗る
//           （既定のキーを出すと、そのキーが効くように見える）
//   state : hotkey:state で画面に返す { ok, failed, fallback, message }
//           failed   … いま登録できていない側（退避後の結果）
//           fallback … { 側: { wanted: 利用者のキー, using: 既定のキー } } 退避中の側
//           ok       … 利用者の設定どおりに全部登録できているときだけ true
//                      （退避中も false。利用者の選んだキーは効いていない）
//           message  … 画面に出す一文
//   note  : トレイの注記「（議事録: 既定の … を使用中）」「（Alt+M は登録できず）」
function hotkeyStatus(wanted, active, failed) {
  const act = { ...active };
  const fallback = {};
  for (const [label, key] of HOTKEY_SIDES) {
    if (failed.includes(label)) { act[key] = wanted[key]; continue; }
    if (act[key] !== wanted[key]) fallback[label] = { wanted: wanted[key], using: act[key] };
  }
  const parts = [];
  const notes = [];
  for (const [label] of HOTKEY_SIDES) {
    const f = fallback[label];
    if (!f) continue;
    parts.push(`${label}のホットキー ${f.wanted} は他のアプリが使用中のため、代わりに既定の ${f.using} を使っています`);
    notes.push(`${label}: 既定の ${f.using} を使用中`);
  }
  if (failed.length) {
    const keys = failed.map((l) => wanted[HOTKEY_KEY_OF[l]]);
    parts.push(`${failed.map((l, i) => `${l}のホットキー ${keys[i]} `).join('と')}は他のアプリが使用中のため登録できていません`);
    notes.push(`${keys.join('・')} は登録できず`);
  }
  return {
    active: act,
    state: { ok: parts.length === 0, failed: [...failed], fallback, message: parts.join('。') },
    note: notes.length ? `（${notes.join('・')}）` : '',
  };
}

// 起動時: 登録できなかった側だけ既定に落として一度だけ再試行する。
// cfg（利用者の設定）は読むだけで書き換えない。有効なキーは戻り値の active で返す
// ので、呼び出し側は settings ではなく別の変数（activeHotkeys）に持つ。
// apply(mhk) は registerHotkeys の戻り値を返す（解除して議事録のキーを登録し直す。0.15.1 ND-1 で引数は1つ）。
function resolveStartupHotkeys(cfg, defaults, apply) {
  const wanted = { meetingHotkey: cfg.meetingHotkey };
  const first = apply(wanted.meetingHotkey);
  if (first.ok) return hotkeyStatus(wanted, wanted, []);

  // 設定がもともと既定なら、同じキーをもう一度試しても同じなので落とさない
  const active = { ...wanted };
  const retried = [];
  for (const l of first.failed) {
    const k = HOTKEY_KEY_OF[l];
    if (defaults[k] && defaults[k] !== wanted[k]) { active[k] = defaults[k]; retried.push(l); }
  }
  const second = retried.length ? apply(active.meetingHotkey) : first;

  // failed は「いま登録できていない側」＝ 既定でも駄目だった側。既定で登録できた側は
  // fallback に載る。以前は最初の失敗をそのまま failed にしていたので、既定で動いている
  // キーの下に「登録できていません」が出ていた。
  const r = hotkeyStatus(wanted, active, second.failed);
  const alsoDefault = retried.filter((l) => second.failed.includes(l)).map((l) => defaults[HOTKEY_KEY_OF[l]]);
  if (alsoDefault.length) r.state.message += `（既定の ${alsoDefault.join('・')} も登録できませんでした）`;
  return r;
}

// 保存時: 変えた側だけ新しいキーで登録し直す。変えていない側は「いま動いているキー」
// （active。起動時に既定へ退避していればその既定）のまま。利用者のキーを再登録すると、
// 退避した理由の衝突がまだあれば再び失敗して、動いていた既定まで失う。
//   prev  : いまの設定（利用者のキー）、active: いま登録しているキー、next: 保存する設定
// 新しいキーが登録できなかった側は、設定を prev に、登録を active に戻す。
// 戻り値の applied は「設定として残ったキー」。画面はこれを欄に戻す（失敗したキーが
// 欄に残ると、以後の無関係な保存のたびに再失敗して警告が出続ける）。
// 変えていなければ null（登録し直さず、状態も触らない）。
function saveHotkeys(prev, active, next, apply) {
  const changed = HOTKEY_SIDES.filter(([, k]) => next[k] !== prev[k]).map(([l]) => l);
  if (!changed.length) return null;
  const want = { ...active };
  for (const l of changed) want[HOTKEY_KEY_OF[l]] = next[HOTKEY_KEY_OF[l]];
  let r = apply(want.meetingHotkey);

  const applied = { meetingHotkey: next.meetingHotkey };
  const rejected = changed.filter((l) => r.failed.includes(l));
  let warning = '';
  if (rejected.length) {
    warning = hotkeyFailureMessage(rejected, accelOf(next));
    for (const l of rejected) {
      const k = HOTKEY_KEY_OF[l];
      applied[k] = prev[k];
      want[k] = active[k];
    }
    r = apply(want.meetingHotkey);
  }
  return { applied, warning, ...hotkeyStatus(applied, want, r.failed) };
}

// ---------------------------------------------------------------- 要約の排他
// 同じ id の要約は同時に一つだけ。走行中に「要約を生成」を連打されると、同じ
// 文字起こしに対して要約が二重に走り、後から終わった方が前の結果（とその間の
// 編集）を上書きしていた。走行中なら同じ Promise を返し、終わったら（失敗でも）外す。
// run(id) は Promise を返す。onChange(件数) は走っている数が変わるたびに呼ばれる
// （要約中はアプリを「忙しい」として扱うため。#52）。戻り値の runner.running() は
// 走っている id の一覧（終了時に「中断された」と書く先）。
function makeSummaryRunner(run, onChange) {
  const running = new Map();
  const notify = () => { if (onChange) { try { onChange(running.size); } catch (_) { /* noop */ } } };
  const runner = (id) => {
    if (running.has(id)) return running.get(id);
    let p;
    try { p = Promise.resolve(run(id)); } catch (e) { p = Promise.reject(e); }
    p = p.finally(() => { running.delete(id); notify(); });
    running.set(id, p);
    notify();
    return p;
  };
  runner.running = () => [...running.keys()];
  return runner;
}

// ---------------------------------------------------------------- overlay:tick の見張り
// main のタイマーから5秒ごとに呼ぶ。戻り値は判断（'send' | 'skip' | 'stop'）。
// 見張りを消す（stop）のは議事録が無くなったときだけ。一時停止は送信を飛ばす（skip）
// だけにする。一時停止で消すと、再開しても誰も起こし直さず、以後の区切りが画面の
// 間引かれるタイマー任せに戻る（1区間が9分になる元の不具合が再発する）。
function tickStep({ state, meeting }, send, stop) {
  if (state !== 'meeting' || !meeting) { stop(); return 'stop'; }
  if (meeting.paused) return 'skip';
  send();
  return 'send';
}

// ---------------------------------------------------------------- クリップボード（Windows）
// 常駐 PowerShell に流す 1 行スクリプト。標準入力の 1 行が 1 命令。
//   paste          … Ctrl+V を送る（従来どおり）
//   copy <base64>  … クリップボードを「除外書式付き」で置き直す（#27）
// 置き直すのは、Windows のクリップボード履歴（Win+V）とクラウド同期（他の PC への
// 同期）から外すため。会議の発言や議事録が履歴に残り他の PC へ同期されるのは、
// オフラインで完結するという前提を裏口から破る。
//   ExcludeClipboardContentFromMonitorProcessing … 監視するアプリ全般に「見るな」
//   CanIncludeInClipboardHistory / CanUploadToCloudClipboard … DWORD 0 で「入れない・上げない」
// 値は 4 バイトの MemoryStream で渡す。byte[] を直接 SetData すると .NET の
// シリアライズ形式（ヘッダ付き）で包まれ、Windows が DWORD として読めない。
// 本文は base64 で 1 行に載せる（改行や引用符を含んでも命令の境界が壊れない）。
// PS5.1 で動く書き方にする（switch / [ValidateSet] は使わない）。失敗しても
// Electron が先に書いた本文は残る（try で包み、除外だけが効かない状態に留める）。
//   fg             … 前面ウィンドウの HWND を 10 進で 1 行出す（取れなければ 0）（#54）
//   paste <hwnd>   … 今の前面が <hwnd> と同じなら Ctrl+V を送って ok、違えば何もせず mismatch
//                    （録音を始めたときの窓と違う所へ口述を流し込まない）。SendWait が投げたら fail
// 応答（ok / mismatch / fail / HWND）は標準出力に 1 行ずつ。main は命令を送った順に受け取る。
// P/Invoke は user32 の GetForegroundWindow 1 つだけ。C# の文字列に要る二重引用符は
// [char]34 で作る（-Command の引数に二重引用符があると Node の引数の引用で壊れる）。
// 0.22.3 Task D3（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 13・14 の 2。Task Q の台本の cpu の枝だけを前倒し: 裁定 DG-R2）:
// o.cpu が真なら、copyh の枝の後ろ（終わりの ' }' の前）に cpu <命令の番号> <pid> の枝を足す（答えは cpu <命令の番号> <ミリ秒>|x）。
// 引数が無い・o.cpu が偽なら今の字と1バイトも同じ（test/stage151.lib.test.js の SHA-256）。今の命令の字は1字も変えない
const PASTER_CPU = " elseif($l.StartsWith('cpu ')){ $a=$l.Substring(4).Split(' '); $o='x';"
  + ' try { $o=[string][long][System.Diagnostics.Process]::GetProcessById([int]$a[1]).TotalProcessorTime.TotalMilliseconds } catch { $o=\'x\' };'
  + " [Console]::Out.WriteLine('cpu '+$a[0]+' '+$o) }";
// 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 14 の 2・AQ2213-14・点検 M1・M5・M8）: o.qos が真なら、qos-prep <命令の番号> と
// qos <命令の番号> <pid> <名前の base64> の枝を足す（cpu の枝の後ろ。設定が切のときに起こした台本には KoeQos・kernel32・SetProcessInformation の字が入らない）。
// 型 KoeQos は枝の中で初めて要るときに Add-Type -ErrorAction Stop で作る（頭の Add-Type の数は今のまま）。Apply(pid) は C# の関数1つで、
// OpenProcess(PROCESS_SET_INFORMATION = 0x0200 だけ) → SetProcessInformation(h, ProcessPowerThrottling = 4, { Version 1, ControlMask 1（EXECUTION_SPEED）, StateMask 0 }, 12)
// → finally で CloseHandle。通れば 0、通らなければ GetLastWin32Error。数は Task D0 で Windows SDK のヘッダーから確かめた値（作ったときの裁定 D0-1）。
// StateMask を 1 にすると逆に Eco（いつも効率のコア）になる（RF2213-10）。番号の使い回しで別のプロセスに付けないよう、ProcessName を名前と照らす。
// 答えは qos <命令の番号> ok|ready|clm|type|gone|name|x|err-<数>。C# の二重引用符は $q で作る（KoeFg と同じ）
const KOE_QOS_CS = "'using System; using System.Runtime.InteropServices; public static class KoeQos {"
  + ' [StructLayout(LayoutKind.Sequential)] public struct State { public uint Version; public uint ControlMask; public uint StateMask; }'
  + " [DllImport('+$q+'kernel32.dll'+$q+', SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);"
  + " [DllImport('+$q+'kernel32.dll'+$q+', SetLastError = true)] static extern bool SetProcessInformation(IntPtr h, int cls, ref State s, uint size);"
  + " [DllImport('+$q+'kernel32.dll'+$q+', SetLastError = true)] static extern bool CloseHandle(IntPtr h);"
  + ' public static int Apply(int pid) { IntPtr h = OpenProcess(0x0200, false, pid); if (h == IntPtr.Zero) return Marshal.GetLastWin32Error();'
  + ' try { State s = new State(); s.Version = 1; s.ControlMask = 1; s.StateMask = 0;'
  + ' if (!SetProcessInformation(h, 4, ref s, 12)) return Marshal.GetLastWin32Error(); return 0; }'
  + " finally { CloseHandle(h); } } }'";
const PASTER_QOS = " elseif($l.StartsWith('qos')){ $a=$l.Split(' '); $o='x'; try {"
  + " if($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage'){ $o='clm' }"
  + ` else { if($null -eq ('KoeQos' -as [type])){ try { Add-Type -TypeDefinition (${KOE_QOS_CS}) -ErrorAction Stop } catch { $o='type' } };`
  + " if($o -ne 'type'){ if($a[0] -eq 'qos-prep'){ $o='ready' } else {"
  + ' $p=$null; try { $p=[System.Diagnostics.Process]::GetProcessById([int]$a[2]) } catch { $p=$null };'
  + " if($null -eq $p){ $o='gone' }"
  + " elseif($p.ProcessName -ne [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[3]))){ $o='name' }"
  + " else { $r=[KoeQos]::Apply([int]$a[2]); if($r -eq 0){ $o='ok' } else { $o='err-'+$r } } } } }"
  + " } catch { $o='x' }; [Console]::Out.WriteLine('qos '+$a[1]+' '+$o) }";
function pasterScript(o) {
  const base = pasterScriptBase();
  const cpu = Boolean(o && typeof o === 'object' && o.cpu === true);
  const qos = Boolean(o && typeof o === 'object' && o.qos === true);
  return cpu || qos ? `${base.slice(0, -2)}${cpu ? PASTER_CPU : ''}${qos ? PASTER_QOS : ''} }` : base;
}
function pasterScriptBase() {
  return "$ErrorActionPreference='SilentlyContinue';"
    + 'Add-Type -AssemblyName System.Windows.Forms;'
    + '$q=[char]34;'
    + " Add-Type -TypeDefinition ('using System; using System.Runtime.InteropServices; public class KoeFg { [DllImport('+$q+'user32.dll'+$q+')] public static extern IntPtr GetForegroundWindow(); }');"
    + 'while($true){ $l=[Console]::In.ReadLine(); if($null -eq $l){break};'
    + " if($l -eq 'fg'){ try { [Console]::Out.WriteLine([string][long][KoeFg]::GetForegroundWindow()) } catch { [Console]::Out.WriteLine('0') } }"
    + " elseif($l -eq 'paste'){ try { [System.Windows.Forms.SendKeys]::SendWait('^v'); [Console]::Out.WriteLine('ok') } catch { [Console]::Out.WriteLine('fail') } }"
    + " elseif($l.StartsWith('paste ')){ $h='0'; try { $h=[string][long][KoeFg]::GetForegroundWindow() } catch { $h='0' };"
    + " if($h -eq $l.Substring(6)){ try { [System.Windows.Forms.SendKeys]::SendWait('^v'); [Console]::Out.WriteLine('ok') } catch { [Console]::Out.WriteLine('fail') } }"
    + " else { [Console]::Out.WriteLine('mismatch') } }"
    + " elseif($l.StartsWith('copy ')){ try {"
    + ' $t=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l.Substring(5)));'
    + ' $d=New-Object System.Windows.Forms.DataObject; $d.SetText($t);'
    + ' $z={ [System.IO.MemoryStream]::new([byte[]](0,0,0,0)) };'
    + " $d.SetData('ExcludeClipboardContentFromMonitorProcessing',(& $z));"
    + " $d.SetData('CanIncludeInClipboardHistory',(& $z));"
    + " $d.SetData('CanUploadToCloudClipboard',(& $z));"
    + ' [System.Windows.Forms.Clipboard]::SetDataObject($d, $true) } catch {} }'
    // 0.22.0 AUDIT AU-8（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: copyh <文字の base64> <CF_HTML の UTF-8 の base64>。文字と HTML を同じ除外の印で置く
    // （HTML は mainlib.cfHtml が組んだ CF_HTML のバイトをそのまま 'HTML Format' に。除外の印と同じく MemoryStream で渡す）
    + " elseif($l.StartsWith('copyh ')){ try { $a=$l.Substring(6).Split(' ');"
    + ' $t=[System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[0]));'
    + ' $d=New-Object System.Windows.Forms.DataObject; $d.SetText($t);'
    + " $d.SetData('HTML Format',[System.IO.MemoryStream]::new([Convert]::FromBase64String($a[1])));"
    + ' $z={ [System.IO.MemoryStream]::new([byte[]](0,0,0,0)) };'
    + " $d.SetData('ExcludeClipboardContentFromMonitorProcessing',(& $z));"
    + " $d.SetData('CanIncludeInClipboardHistory',(& $z));"
    + " $d.SetData('CanUploadToCloudClipboard',(& $z));"
    + ' [System.Windows.Forms.Clipboard]::SetDataObject($d, $true) } catch {} } }';
}

// 常駐 PowerShell の標準出力の 1 行を読む。HWND（10 進）は { kind:'hwnd', value }（0 は「控えられ
// なかった」= ''）、ok / mismatch / fail は { kind }、それ以外（エラー文など）は null
function parsePasterLine(line) {
  if (typeof line !== 'string') return null;
  const t = line.trim();
  if (!t) return null;
  // 0.22.3 Task Q（決めたこと 14 の 6・点検 M1）: qos <命令の番号> <符号>（形の違う符号は x。頭が qos なので HWND と取り違えない）
  const q = /^qos (\d{1,10}) (\S{1,16})$/.exec(t);
  if (q) return { kind: 'qos', id: Number(q[1]), code: QOS_CODE_RE.test(q[2]) ? q[2] : 'x' };
  // 0.22.3 Task D3（決めたこと 14 の 6・点検 M1）: cpu <命令の番号> <ミリ秒>|x（番号で待つ人を引く。頭が cpu なので HWND と取り違えない）
  const c = /^cpu (\d{1,10}) (\d{1,15}|x)$/.exec(t);
  if (c) return { kind: 'cpu', id: Number(c[1]), ms: c[2] === 'x' ? null : Number(c[2]) };
  if (/^\d+$/.test(t)) return { kind: 'hwnd', value: t === '0' ? '' : t };
  if (t === 'ok' || t === 'mismatch' || t === 'fail') return { kind: t };
  return null;
}

// 常駐 PowerShell へ流す「置き直し」命令（改行なし。呼び出し側が '\n' を足す）
function copyCommand(text) {
  return `copy ${Buffer.from(String(text ?? ''), 'utf8').toString('base64')}`;
}
// 0.22.0 AUDIT AU-8: Windows のクリップボードの HTML の形（CF_HTML）。頭の行の位置はどれも UTF-8 のバイトの数（10 桁で固定の幅）。
// 断片（fragment）は画面が選んだ所の HTML（Chromium が Ctrl+C で置く形と同じく、要素の文字のまま）
function cfHtml(fragment) {
  const pad = (n) => String(n).padStart(10, '0');
  const head = (a, b, c, d) => `Version:0.9\r\nStartHTML:${pad(a)}\r\nEndHTML:${pad(b)}\r\nStartFragment:${pad(c)}\r\nEndFragment:${pad(d)}\r\n`;
  const pre = '<html><head><meta charset="utf-8"></head><body>\r\n<!--StartFragment-->';
  const post = '<!--EndFragment-->\r\n</body></html>';
  const frag = String(fragment ?? '');
  const h = Buffer.byteLength(head(0, 0, 0, 0), 'utf8');
  const fs = h + Buffer.byteLength(pre, 'utf8');
  const fe = fs + Buffer.byteLength(frag, 'utf8');
  return head(h, fe + Buffer.byteLength(post, 'utf8'), fs, fe) + pre + frag + post;
}
// 0.22.0 AUDIT AU-8: 文字と HTML を置く命令 copyh（改行なし）
function copyHtmlCommand(text, html) {
  return `copyh ${Buffer.from(String(text ?? ''), 'utf8').toString('base64')} ${Buffer.from(cfHtml(html), 'utf8').toString('base64')}`;
}

// ---------------------------------------------------------------- クリップボード（#27・第0c回 EL1）
// クリップボードへ書く唯一の入口（#27）。Windows では常駐 PowerShell に頼んで、クリップボード
// 履歴（Win+V）とクラウド同期から除外する書式を付けて置く（書式は pasterScript）。
// 置けたことをクリップボードを読み返して確かめ、置けていなければ（PowerShell が居ない・
// まだ起動中・失敗）Electron の clipboard で書く（履歴には入るが、何も残らないよりはよい）。
// 先に Electron で書くと、その最初の書き込みが履歴とクラウド同期に採られる。除外の印は
// 後から置き直しても、採られた分は消えない。'paste' と同じ標準入力に順に流すので、
// 置き直しが貼り付けより後になることはない。
// Electron 44 では main でも clipboard.readText()／writeText() が Promise を返す（31 では文字列と
// undefined）。だから読み書きは全部待つ（文字列を待っても害は無い）。Electron は読まず、外から
// d = { clip, paster(), sleep(ms) } をもらう（0.15.1 ND-1 で音声入力の貼り付け deliverText と、その後の戻しを消した: D114）。
const COPY_SETTLE_MS = 150;
// クリップボードの文字を読む。文字列でない・投げた・Promise が断られた、は null
async function readClip(clip) {
  try {
    const v = await clip.readText();
    return typeof v === 'string' ? v : null;
  } catch (_) { return null; }
}
// 改行の形（CRLF / LF）の違いは置けた・置けていないの判断に使わない
function clipEquals(a, b) {
  return typeof a === 'string' && a.replace(/\r\n/g, '\n') === String(b).replace(/\r\n/g, '\n');
}
// 戻り値は 'private'（常駐 PowerShell が除外の印付きで置けた）か 'electron'（Electron で書いた）。
// d.paster() は呼ぶたびに今の口 { writable(), write(line) } か null を返す（2 秒後の戻しで死んだ口を使わない）
// 0.22.0 AUDIT AU-8: o.html（画面の Ctrl+C・Ctrl+X の選んだ所の HTML）があれば、文字と一緒に除外の印付きで置く（copyh）。Electron で書くときは
// 文字と HTML を一緒に書く（d.ClipboardItem で組んで d.clip.write。前の Chromium の写しと同じく、書式つきで貼れる。Electron の書き込みは履歴に入る。今の［コピー］と同じ「何も残らないよりはよい」）
async function copyPrivate(text, d, o = {}) {
  const t = String(text ?? '');
  const html = o && typeof o.html === 'string' ? o.html : '';
  const p = d.paster();
  if (p && p.writable()) {
    try {
      p.write(`${html ? copyHtmlCommand(t, html) : copyCommand(t)}\n`);
      await d.sleep(COPY_SETTLE_MS);
      if (clipEquals(await readClip(d.clip), t)) return 'private';
    } catch (_) { /* 下で Electron が書く */ }
  }
  // 0.22.0 AUDIT AU-8: HTML があれば、Electron 45 の clipboard.write（ClipboardItem の並び。1回の write の項目はまとめて置かれる）で文字と HTML を
  // 一緒に書く（前の Chromium の写しと同じく書式つきで貼れる。この形だけ履歴に入る）。ClipboardItem は呼び手が d で渡す（Electron を読まない）
  if (html && typeof d.ClipboardItem === 'function') await d.clip.write([new d.ClipboardItem({ 'text/plain': t, 'text/html': html })]);
  else await d.clip.writeText(t);
  return 'electron';
}
// パスワードの列のコピー（計画 docs/plans/2026-12-26-password.md の決めたこと 16）。履歴とクラウド同期に残る書き方には替えず、置けなければ偽。
// 常駐の PowerShell が起きるまでの分も待つ
const COPY_SECRET_TRIES = 20;
async function copySecret(text, d) {
  const p = d.paster();
  if (!p || !p.writable()) return false;
  try {
    p.write(`${copyCommand(text)}\n`);
    for (let i = 0; i < COPY_SECRET_TRIES; i += 1) {
      await d.sleep(COPY_SETTLE_MS);
      if (clipEquals(await readClip(d.clip), text)) return true;
    }
  } catch (_) { /* 置けない */ }
  return false;
}
// クリップボードの中身が text のままなら消す（ほかの物に替わっていたら触らない）→ 消したか
async function clearSecret(text, d) {
  if (!clipEquals(await readClip(d.clip), text)) return false;
  try { await d.clip.clear(); return true; } catch (_) { return false; }
}
// 0.14.0 EK-4 直し（計画 docs/plans/2026-10-26-140.md の R153）: 画面の要約の欄で選んだ行への貼り付け（Ctrl+V など）と区切り線の行の貼り付けのために、
// クリップボードの文字と HTML を読む（Chromium は文の欄でない所では paste の事象を出さないので、画面はキーで受けて main に読ませる）。読むだけで書かない（#27）。
// 文字でない答え・読めない・断られた Promise は空。大きすぎる（貼り付けの変換が読まない大きさ: 文字 1MB・HTML 16MB）なら中身を渡さず { tooBig: true }
const CLIP_ROWS_TEXT_MAX = 1024 * 1024;
const CLIP_ROWS_HTML_MAX = 16 * 1024 * 1024;
async function readClipRows(clip) {
  const text = (await readClip(clip)) ?? '';
  let html = '';
  try {
    const items = typeof clip.read === 'function' ? await clip.read() : [];
    for (const it of Array.isArray(items) ? items : []) {
      if (!it || !Array.isArray(it.types) || !it.types.includes('text/html') || typeof it.getType !== 'function') continue;
      const v = await it.getType('text/html');
      const h = typeof v === 'string' ? v : (v && typeof v.text === 'function' ? await v.text() : '');
      html = typeof h === 'string' ? h : '';
      break;
    }
  } catch (_) { html = ''; }
  if (text.length > CLIP_ROWS_TEXT_MAX || html.length > CLIP_ROWS_HTML_MAX) return { tooBig: true };
  return { text, html };
}

// 0.20.0 IM-7（計画 docs/plans/2026-12-02-200.md の決めたこと 14-4・F313）: main が clipboard に呼ぶ口はこれだけ（Electron 45 の main の clipboard には
// readImage・readHTML・availableFormats が無い: 計画 R18。テストと tools/electron-smoke の 21 がこの表を見る）
// 0.22.0 AUDIT AU-8 で write を足した（copyPrivate の代わりの書き方が、文字と HTML を ClipboardItem の並びで書く。electron-smoke の 21 が本物にあるかを見る）
// パスワードの列のために clear を足した（clearSecret）
const CLIP_CALLS = Object.freeze(['readText', 'writeText', 'read', 'write', 'clear']);
// 0.20.0 IM-2（計画の決めたこと 4・F307）・IM-7（決めたこと 14-2・F315）: 選んだ行・区切り線の行の Ctrl+V で貼る画像を読む（読むだけ）。
// Electron 45 の形: read() は ClipboardItem の並びの Promise、getType は Blob の Promise（無い型は投げる）。image/png の最初の項目を読む。
// 答えは { bytes }（読めた）・{ none: true }（画像が無い）・{ unreadable: true }（画像の型はあるのに空・max を超える・読めない）
async function readClipImage(clip, max) {
  let items;
  try { items = await clip.read(); } catch (_) { return { unreadable: true }; }
  const it = (Array.isArray(items) ? items : []).find((x) => x && Array.from(x.types || []).includes('image/png'));
  if (!it) return { none: true };
  try {
    const blob = await it.getType('image/png');
    const size = blob ? Number(blob.size) : 0;
    if (!(size > 0) || size > max || typeof blob.arrayBuffer !== 'function') return { unreadable: true };
    const bytes = Buffer.from(await blob.arrayBuffer());
    return bytes.length ? { bytes } : { unreadable: true };
  } catch (_) { return { unreadable: true }; }
}
// 0.21.0 BD-1（計画 docs/plans/2026-12-08-build.md の決めたこと 2・F326）: src/build.json の字から、画面に出す build の印（commit の頭の7文字）。
// commit が 40 文字の小文字の16進のときだけ。無い・壊れた・形の違いは ''（版はいつもどおり出す）。頭の BOM は外す
function buildMark(text) {
  if (typeof text !== 'string' || !text) return '';
  try {
    const o = JSON.parse(text.replace(/^\ufeff/, ''));
    const c = o && typeof o === 'object' && !Array.isArray(o) ? o.commit : null;
    return typeof c === 'string' && /^[0-9a-f]{40}$/.test(c) ? c.slice(0, 7) : '';
  } catch (_) { return ''; }
}
// 0.22.0 HB-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 7、形は docs/plans/2026-12-09-1.0.0.md の「［状態をコピー］の形」）:
// ［状態をコピー］の字。値を受けて字を返すだけ（投げない）。使うのは形の決まった値だけ（版・符号・数・日時）で、形が違えば「分からない」。
// メール・ログインの cookie・パス・誤りの文・題名・本文・記録の行は、渡されても使わない（AQV1-11・F336）
const SC_UNKNOWN = '分からない';
const SC_LOGIN = Object.freeze({ in: 'している', out: 'していない', expired: '期限切れ', unreadable: '読めない' });
const SC_ROUTE = Object.freeze({ cloud: 'クラウド', local: 'この PC', keep: '音声を残す' });
const SC_CAP = Object.freeze({ none: '届いていない', user: 'その人の上限に届いた', all: '全体の上限に届いた' });
const SC_AI = Object.freeze({ ready: '準備済み', waiting: '待っている', held: '止めている（録音中）', paused: '一時停止', missing: 'まだ取り込んでいない', partial: '途中まで',
  update: '取り込み直しがある', declined: '取り込まない', manual: '手で設定', unsupported: '使えない PC' });
// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R10。持ち主の答え「足す（おすすめ）」）: 要約に使う AI（設定 summaryAi の2つの値だけ）
const SC_SUMMARY = Object.freeze({ claude: 'Claude', codex: 'ChatGPT' });
const SC_DB = Object.freeze({ starting: '起動中', migrating: '移し替え中', ready: '正常', 'read-only': '読み取り専用（新しい版）', down: '使えない' });
const SC_CODE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SC_VER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
function statusCopyText(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const has = (t, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k);
  const tz = Number.isInteger(o.tzMin) && Math.abs(o.tzMin) <= 14 * 60 ? o.tzMin : null;
  const p2 = (n) => String(n).padStart(2, '0');
  // 時刻 t（ミリ秒）を o.tzMin の時差の暦で読む（PC の時差を渡す。分からなければ null）
  const cal = (ms) => {
    if (tz === null || !Number.isFinite(ms)) return null;
    const d = new Date(ms + tz * 60000);
    return Number.isNaN(d.getTime()) ? null : { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
  };
  const md = (c) => `${c.mo}/${c.d}`;
  const hm = (c) => `${p2(c.h)}:${p2(c.mi)}`;
  const msOf = (x) => (x instanceof Date ? x.getTime() : typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(x) ? Date.parse(x) : typeof x === 'number' ? x : NaN);
  const lines = [];
  const ver = typeof o.version === 'string' && SC_VER.test(o.version) ? o.version : '';
  const build = typeof o.build === 'string' && /^[0-9a-f]{7}$/.test(o.build) ? o.build : '';
  lines.push(`NaTsu ${ver || SC_UNKNOWN}${ver && build ? `（build ${build}）` : ''}`);
  lines.push(`Windows ${typeof o.os === 'string' && /^\d{1,3}(\.\d{1,6}){1,3}$/.test(o.os) ? o.os : SC_UNKNOWN}`);
  const now = cal(msOf(o.now));
  const off = tz === null ? '' : `${tz < 0 ? '-' : '+'}${p2(Math.floor(Math.abs(tz) / 60))}:${p2(Math.abs(tz) % 60)}`;
  // 0.22.3 Task AN（AN-R7。点検 L7）: ［状態をコピー］が無くなり、報告の中の状態なので「作った時刻」
  lines.push(`作った時刻: ${now ? `${now.y}-${p2(now.mo)}-${p2(now.d)} ${hm(now)}（${off}）` : SC_UNKNOWN}`);
  const login = obj(o.login);
  const until = login.state === 'in' && Number.isFinite(login.until) ? cal(login.until * 1000) : null;
  lines.push(`ログイン: ${has(SC_LOGIN, login.state) ? SC_LOGIN[login.state] : SC_UNKNOWN}${until ? `（期限 ${md(until)}）` : ''}`);
  const band = typeof o.band === 'string' && SC_CODE.test(o.band) ? o.band : '';
  lines.push(`文字起こしの経路: ${has(SC_ROUTE, o.route) ? SC_ROUTE[o.route] : SC_UNKNOWN}${band ? `（帯: ${band}）` : ''}`);
  lines.push(`今日の上限: ${has(SC_CAP, o.cap) ? SC_CAP[o.cap] : SC_UNKNOWN}`);
  const ai = obj(o.ai);
  let aiText = SC_UNKNOWN;
  if (ai.state === 'running') aiText = Number.isInteger(ai.pct) && ai.pct >= 0 && ai.pct <= 100 ? `取り込み中（${ai.pct}%）` : '取り込み中';
  else if (ai.state === 'error') aiText = typeof ai.code === 'string' && SC_CODE.test(ai.code) ? `止まった（${ai.code}）` : '止まった';
  else if (has(SC_AI, ai.state)) aiText = SC_AI[ai.state];
  lines.push(`ローカル AI: ${aiText}`);
  lines.push(...statusCopyDiagLines(o, { cal, md, hm }));   // 0.22.3 Task D4（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 9）: ローカル AI の次に5行
  lines.push(`要約に使う AI: ${has(SC_SUMMARY, o.summaryAi) ? SC_SUMMARY[o.summaryAi] : SC_UNKNOWN}`);
  const dbv = obj(o.db);
  const snap = cal(msOf(dbv.lastSnapshotAt));
  const dbVer = Number.isInteger(dbv.version) && dbv.version >= 0 && dbv.version < 1000 ? String(dbv.version) : SC_UNKNOWN;
  lines.push(`保存: ${has(SC_DB, dbv.state) ? SC_DB[dbv.state] : SC_UNKNOWN}（DB の版 ${dbVer}・最後のバックアップ ${snap ? md(snap) : SC_UNKNOWN}）`);
  const up = obj(o.update);
  const uver = typeof up.version === 'string' && SC_VER.test(up.version) ? up.version : '';
  const upAt = cal(msOf(up.at));
  let upText = SC_UNKNOWN;
  if (up.kind === 'latest') upText = '最新';
  else if (up.kind === 'newer') upText = `新しい版あり${uver ? `（${uver}）` : ''}`;
  else if (up.kind === 'reinstall') upText = `入れ直しが要る${uver ? `（${uver}）` : ''}`;
  else if (up.kind === 'failed') upText = '確かめられない';
  else if (up.kind === 'never') upText = 'まだ確かめていない';
  lines.push(`更新: ${upText}${upAt && up.kind !== 'never' ? `（${md(upAt)} ${hm(upAt)} に確かめた）` : ''}`);
  return lines.join('\n');
}
// 0.22.3 Task D4（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 9・「［状態をコピー］に足す行」）: ［状態をコピー］の5行（ローカル AI の次）。
// 値は main が覚えている値だけ（statusCopyValues）。形の決まった値だけを使い、形が違えば項目ごとに「分からない」。null は「まだ無い」（この起動ではまだ・なし）
const SC_ENGINE_KIND = Object.freeze({ bundled: '取り込んだ組', manual: '手のパス' });
const SC_QOS_CODE = /^(clm|type|gone|name|x|err-\d{1,10}|timeout|no-ps|later)$/;
const SC_CPU_MODEL = /^[A-Za-z0-9()®™ .,@_+-]{1,80}$/;
const SC_DEVICE = /^[A-Za-z0-9()®™ .,_+-]{1,80}$/;
const SC_DRIVER = /^\d{1,5}(\.\d{1,6}){1,4}$/;
const SC_ERR = Object.freeze({ boot: '起動の時間切れ', crash: '落ちた', late: '計算の時間切れ', stall: '止まり' });
function statusCopyDiagLines(o, t) {
  const U = SC_UNKNOWN;
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : null);
  const cnt = (v) => (Number.isSafeInteger(v) && v >= 0 ? String(v) : U);
  const has = (tb, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(tb, k);
  const out = [];
  // 1: ローカル AI のエンジン（組・スレッド・区切り・VAD・省エネの絞り・CPU の型）。0.22.3 Task AN（AN-R7。持ち主の答え AQ2213-15「「ローカル AI の…」にそろえる（おすすめ）」）: 頭を「ローカル AI の…」に
  const e = obj(o.localEngine) || {};
  const q = e.qos;
  const qos = q === null ? 'この起動ではまだ' : q === 'ok' ? '外した' : q === 'off' ? '外していない（設定で切った）'
    : typeof q === 'string' && SC_QOS_CODE.test(q) ? `外せなかった（${q}）` : U;
  const thr = Number.isInteger(e.threads) && e.threads >= 1 && e.threads <= 64 ? String(e.threads) : U;
  const segS = Number.isInteger(e.segmentSec) && e.segmentSec >= 20 && e.segmentSec <= 300 ? `${e.segmentSec} 秒` : U;
  const vad = e.vad === true ? 'あり' : e.vad === false ? 'なし' : U;
  const cpu = typeof e.cpu === 'string' && SC_CPU_MODEL.test(e.cpu.trim()) ? e.cpu.trim().replace(/\s+/g, ' ') : U;
  out.push(`ローカル AI のエンジン: ${has(SC_ENGINE_KIND, e.kind) ? SC_ENGINE_KIND[e.kind] : U}（スレッド ${thr}・区切り ${segS}・VAD ${vad}・省エネの絞り ${qos}）・CPU ${cpu}`);
  // 2: ローカル AI の計算（GPU（装置の名前・ドライバの版）か CPU（理由））
  const c = obj(o.localCalc);
  let calc = o.localCalc === null ? 'この起動ではまだ' : U;
  if (c && c.kind === 'gpu') {
    const dev = typeof c.device === 'string' && SC_DEVICE.test(c.device) ? c.device : U;
    calc = `GPU（${dev}・ドライバ ${typeof c.driver === 'string' && SC_DRIVER.test(c.driver) ? c.driver : U}）`;
  } else if (c && c.kind === 'cpu') calc = `CPU（理由 ${GPU_WHY.includes(c.why) ? c.why : U}）`;
  out.push(`ローカル AI の計算: ${calc}`);
  // 3: 最後の会議（経路の数・残した数・PC の区間のまとめ）
  const m = obj(o.lastMeeting);
  let meet = o.lastMeeting === null ? 'この起動ではまだ' : U;
  if (m) {
    const r = obj(m.route) || {};
    meet = `クラウド ${cnt(r.cloud)}・オフライン ${cnt(r.local)}・残した ${cnt(m.kept)}`;
    const st = obj(m.local);
    if (st && Number.isSafeInteger(st.n) && st.n > 0) {
      const sp = localSpeedText(st.speeds);
      const why = typeof st.slowWhy === 'string' && /^[a-z0-9-]{1,20}$/.test(st.slowWhy) ? st.slowWhy : U;
      meet += `（ローカル AI: 速さ 中央 ${sp.med}・最大 ${sp.max}・時間切れ ${cnt(st.late)}・失敗 ${cnt(st.fail)}・遅い PC ${st.slow === true ? `あり（${why}）` : 'なし'}）`;
    }
  }
  out.push(`最後の会議: ${meet}`);
  // 4: 最後のエンジンの誤り（起動の時間切れ・落ちた・計算の時間切れ・止まり。時刻と符号・段・CPU の時間の差だけ）
  const er = obj(o.lastEngineErr);
  let err = o.lastEngineErr === null ? 'なし' : U;
  if (er && has(SC_ERR, er.kind)) {
    const w = Number.isFinite(er.at) ? t.cal(er.at) : null;
    const parts = [w ? `${t.md(w)} ${t.hm(w)}` : U];
    if (er.kind === 'boot') parts.push(has(BOOT_STAGE_LABEL, er.stage) ? `${BOOT_STAGE_LABEL[er.stage]}で` : U);
    if (er.kind === 'crash') parts.push(`code ${Number.isSafeInteger(er.code) ? er.code : U}`);
    const cp = obj(er.cpu);
    if (er.kind === 'late' && cp) {
      const ok = (v) => Number.isSafeInteger(v) && v >= 0;
      const th = Number.isInteger(cp.threads) && cp.threads >= 1 && cp.threads <= 64 ? cp.threads : U;
      parts.push(ok(cp.a) && ok(cp.b) ? `CPU の時間の差 ${cp.b - cp.a} ms／4 秒・スレッド ${th}` : 'CPU の時間 分からない');
    }
    err = `${SC_ERR[er.kind]}（${parts.join('・')}）`;
  }
  out.push(`最後のエンジンの誤り: ${err}`);
  // 5: 電源（電源・CPU の速さの上限・メモリの空き・画面のドライバのリセットの数）
  const pw = obj(o.power) || {};
  const pl = placeOf({ battery: pw.battery, speedLimit: pw.speedLimit, free: pw.free, total: pw.total });
  out.push(`電源: ${pl.power}（CPU の速さの上限 ${pl.speed}・メモリの空き ${pl.mem}・画面のドライバのリセット この起動で ${cnt(pw.tdr)} 回）`);
  return out;
}
// 0.20.0 IM-2（F307）: media:* の口に答えてよいか。頼んだのが主の窓のときだけ。focus が真なら窓が前にあるときだけ（Ctrl+V の media:from-clipboard だけ）
function mainAsk(e, win, focus) {
  if (!win || win.isDestroyed() || !e || e.sender !== win.webContents) return false;
  return !focus || win.isFocused();
}

// ---------------------------------------------------------------- エンジンのファイル検査（#32）
// statFn(path) は fs.statSync 相当（無ければ投げる）。戻り値:
//   'missing'     … 無い／読めない
//   'placeholder' … 大きさはあるが割り当てブロックが 0。OneDrive の「ファイル オンデマンド」
//                   のように、一覧には見えるが実体がこの PC に無い（存在確認は通ってしまう）
//   'truncated'   … minBytes 未満。ダウンロードが途中で切れた・0 バイト
//   'ok'
// blocks が取れない環境（undefined）では実体の有無を判定しない。誤って「実体が無い」と
// 断じると、正常な環境でエンジンが使えなくなり、その方が害が大きい。
function engineFileIssue(file, minBytes, statFn) {
  let st;
  try { st = statFn(file); } catch (_) { return 'missing'; }
  if (!st) return 'missing';
  const size = Number(st.size) || 0;
  // 空のファイルはどんな床でも壊れている（ダウンロードが始まる前に落ちた等）
  if (size === 0) return 'truncated';
  if (st.blocks === 0) return 'placeholder';
  if (size < minBytes) return 'truncated';
  return 'ok';
}

// 検査結果を、原因を名指しする一文にする。kind: 'exe' | 'model'、size は truncated のときの大きさ、
// file はそのファイルのパス、script は実行し直すスクリプト名。
//
// パスを必ず添える: 設定欄には2つ以上のパスが並んでいて、どれの話か分からないと利用者は動けない。
// ただし **パスは必ず文末に置く**。文の途中に置くと、後ろに続く文と地続きに読まれる。実機で
// 「…llama-server.exe。setup-*.ps1」をひと続きのコマンドと読み、PowerShell に貼り付けた人がいた。
// 「今のパス: 」の札を付けて最後に置けば、命令ではなく情報として読める。
// スクリプトは名指しする: `setup-*.ps1` は実在するファイル名ではなく、どれを実行するか分からない。
// 「再実行してください」だけでも足りない。スクリプトは自分の置き場所の下の local-engine\… に
// 作るので、設定欄が指している壊れたファイルは再実行しても変わらない。貼り直すまで言う。
function engineIssueMessage(issue, kind, size, file, script) {
  const entity = kind === 'exe' ? '実行ファイル' : 'モデル';
  const name = kind === 'exe' ? '実行ファイル' : 'モデルファイル';
  const at = file ? `。今のパス: ${file}` : '';
  const ps = script || 'setup-*.ps1';
  if (issue === 'placeholder') return `${entity}の実体がこの PC にありません（OneDrive などのプレースホルダの可能性）${at}`;
  if (issue === 'truncated') {
    const mb = (Number(size) || 0) / 1048576;
    return `${name}が壊れています（${mb >= 10 ? Math.round(mb) : mb.toFixed(1)}MB）。`
      + `${ps} を実行し直し、表示されたパスをこの欄に貼り直してください${at}`;
  }
  if (issue === 'missing') return `${name}が見つかりません${at}`;
  return '';
}

// パスの比較用の形。Windows 向けなので、区切り文字（\ と /）・大文字小文字・末尾の区切りの違いを無視する
const normPath = (p) => String(p ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

// エンジンがアプリのインストール先（%LOCALAPPDATA%\Programs\NaTsu）の中に置かれていないか。
// インストーラは更新のたびに旧版を消してから入れ直すので、そこへ置いたエンジンは更新のたびに
// 消えうる（実機で llama-server.exe が 0 バイトになった）。appDir が分からないときは黙る。
function engineInAppDir(enginePath, appDir) {
  const p = normPath(enginePath);
  const d = normPath(appDir);
  if (!p || !d) return false;
  return p.startsWith(`${d}/`);
}
// 上に当てはまるエンジンが1つでもあれば、移動を促す一文。無ければ ''
function engineDirWarning(paths, appDir) {
  const hit = (paths || []).some((p) => engineInAppDir(p, appDir));
  if (!hit) return '';
  return 'エンジンがアプリのインストール先に置かれています。更新のたびに消えることがあります。'
    + '%LOCALAPPDATA%\\natsu-engine など別の場所へ移し、設定のパスを貼り直してください';
}

// ---------------------------------------------------------------- エンジンの起動の形（RF1・RF11）
// whisper-server は引数を ANSI（日本語の Windows では CP932）で受け、モデルのパスを UTF-8 として
// 読み直す（whisper.cpp v1.9.5 server.cpp → codecvt_utf8 の from_bytes）。CP932 の日本語は UTF-8 と
// して正しくないので、開けないのではなく例外で落ちる。VAD のモデルは最初の文字起こしで初めて読むので、
// /health は通り、文字起こしのたびに失敗する。そこでエンジンを cwd = exe のフォルダで起動し、
// 英数字以外を含むパスは、そこからの相対パス（..\models\… の英数字だけ）にして渡す。利用者名の部分は
// 引数に出ない。英数字だけのパスは今までどおりそのまま渡す（今動いている PC の挙動を変えない）。
// cwd を exe のフォルダにするのは両方のエンジン（RF11: ggml は cwd の ggml-*.dll も探して読む）。
// llama-server は引数を CommandLineToArgvW で読み直すので、相対にできなくてもそのまま渡す。
// p はテストで path.win32 を渡す（Linux でも Windows のパスの形で確かめる）。main は既定の path。
const ASCII = /^[\x20-\x7E]*$/;
const isAscii = (s) => ASCII.test(String(s ?? ''));
const ENGINE_PATH_FLAGS = {
  whisper: { '-m': '文字起こしのモデル', '--vad-model': 'VAD のモデル' },
  llama: { '-m': '要約のモデル' },
};
function engineSpawnPlan(exe, args, { whisper = false, p = path } = {}) {
  const cwd = p.dirname(exe);
  const flags = ENGINE_PATH_FLAGS[whisper ? 'whisper' : 'llama'];
  const out = [...(args || [])];
  let problem = '';
  for (let i = 0; i + 1 < out.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(flags, out[i])) continue;
    const at = i + 1;
    i = at;   // 値は旗として読まない
    let value = String(out[at] ?? '');
    // 手で打った相対のパスは、アプリの今のフォルダから絶対にする。engineCheck（fs.statSync）が見たのはそのファイルで、
    // cwd を exe のフォルダにしたまま渡すと、エンジンは別の場所を探す（cwd を変える前と同じファイルを開かせる）
    if (value && !p.isAbsolute(value)) out[at] = value = p.resolve(value);
    if (isAscii(value)) continue;
    const rel = p.relative(cwd, value);
    if (rel && isAscii(rel)) { out[at] = rel; continue; }
    // 相対にしても英数字以外が残る（別のドライブ・ファイル名が日本語）。whisper は落ちるので起動しない。
    // パスは文末に置く（engineIssueMessage と同じ。後ろの文と地続きに読ませない）
    if (whisper && !problem) {
      problem = `${flags[out[at - 1]]}の置き場所に日本語などの字が入っていると、文字起こしエンジンが読めません。`
        + `英数字だけの名前のフォルダに置き直して、詳細設定のパスを貼り直してください。今のパス: ${value}`;
    }
  }
  return { cwd, args: out, problem };
}

// ---------------------------------------------------------------- Visual C++ ランタイム（RF4）
// どちらのエンジンの zip にも Visual C++ ランタイムは入っていない（whisper は msvcp140・vcruntime140・
// vcruntime140_1・vcomp140 を、llama は前の3つを使う）。無いと「code 3221225781」とだけ出て止まる。
// whisper b5454 は MSVC 14.51 で作られ、14.40 未満では落ちる（MSVC STL 17.10 の constexpr mutex の変更。
// 公開の報告による）。DLL の版は、依存も PowerShell も使わずに PE の VS_FIXEDFILEINFO から読む。
// 0.15.1 GV-1（D126）: 取り込んだ組（GPU 版。engine-manifest の runtime: 'bundled'）は 0.15.1 から照らさない（Visual C++ ランタイムを
// つながない）。ここは手で入れたエンジンと、GPU 版を取り終えるまでの前の組（上流の CPU 版）の話。

// VS_FIXEDFILEINFO の印 0xFEEF04BD を探し、その後の dwFileVersionMS・dwFileVersionLS を読む。
// 印の次の dwStrucVersion は 1.x（0x0001xxxx）。たまたま同じ4バイトがコードにあっても、ここで外す。
// 読めなければ ''。
const VS_FIXEDFILEINFO_SIG = Buffer.from([0xBD, 0x04, 0xEF, 0xFE]);
function peFileVersion(buf) {
  if (!Buffer.isBuffer(buf)) return '';
  for (let i = buf.indexOf(VS_FIXEDFILEINFO_SIG); i >= 0 && i + 16 <= buf.length; i = buf.indexOf(VS_FIXEDFILEINFO_SIG, i + 1)) {
    if (buf.readUInt32LE(i + 4) >>> 16 !== 1) continue;
    const ms = buf.readUInt32LE(i + 8);
    const ls = buf.readUInt32LE(i + 12);
    return `${ms >>> 16}.${ms & 0xFFFF}.${ls >>> 16}.${ls & 0xFFFF}`;
  }
  return '';
}

const VC_RUNTIME_DLLS = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll'];
// 4つの DLL の版。exe のフォルダを先に、無ければ System32 を読む（Windows が DLL を探す順と同じ。
// 手で入れたエンジンが自分の DLL を持っていれば、そちらが使われる）。exe のフォルダにあれば、版が
// 読めなくても System32 には行かない（Windows もそちらを読むので、System32 の版では判断しない）。
// read(file) は Buffer か null（無い・読めない）。本番は「先頭の 4MB だけ読む」関数。
// p はテストで path.win32 を渡す（Linux でも Windows のパスの形で確かめる）。
function vcRuntimeVersions(exeDir, sysDir, read, p = path) {
  const out = {};
  for (const dll of VC_RUNTIME_DLLS) {
    let buf = exeDir ? read(p.join(exeDir, dll)) : null;
    if (!buf) buf = sysDir ? read(p.join(sysDir, dll)) : null;
    out[dll] = buf ? peFileVersion(buf) : '';
  }
  return out;
}

// 版の文字列を数の並びにして比べる（'14.44.35211.0' < '14.51.36247.0'）
const versionParts = (v) => String(v).split('.').map((n) => Number(n) || 0);
function compareVersion(a, b) {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
const VC_RUNTIME_MIN = '14.40';    // これ未満は落ちる（起動しない理由）
const VC_RUNTIME_BUILT = '14.51';  // whisper b5454 を作った版。14.40〜14.50 は記録だけ（0.15.1 から、取り込んだ組は照らさない: GV-1）
const VC_RUNTIME_URL = 'https://aka.ms/vc14/vc_redist.x64.exe';
// versions（vcRuntimeVersions の戻り）から、起動してよいかの判断の材料を作る。
//   level: 'missing'（1つでも無い）| 'old'（いちばん古い版が 14.40 未満）| 'warn'（14.40〜14.50。記録だけ）| 'ok'（14.51 以上）
//   min: 見たファイルのいちばん古い版（無いものがあれば ''）、message: missing・old のときの案内（ほかは ''）
//   versions: 見たファイルとその版（ログ用）
// whisper のときは vcomp140.dll も見る（whisper の ggml-base.dll と ggml-cpu-*.dll が使う）。
function vcRuntimeIssue(versions, { whisper = false } = {}) {
  const names = whisper ? VC_RUNTIME_DLLS : VC_RUNTIME_DLLS.filter((d) => d !== 'vcomp140.dll');
  const seen = {};
  for (const d of names) seen[d] = String((versions || {})[d] || '');
  const vals = Object.values(seen);
  const min = vals.some((v) => !v) ? '' : vals.reduce((a, b) => (compareVersion(a, b) <= 0 ? a : b));
  let level = 'ok';
  if (!min) level = 'missing';
  else if (compareVersion(min, VC_RUNTIME_MIN) < 0) level = 'old';
  else if (compareVersion(min, VC_RUNTIME_BUILT) < 0) level = 'warn';
  const message = level === 'missing' || level === 'old'
    ? 'エンジンに必要な部品（Microsoft Visual C++ ランタイム）が、この PC に入っていないか古いため、起動できません'
      + `（今の版: ${min || 'なし'}、${VC_RUNTIME_MIN} 以上が必要）。情報システムの担当に ${VC_RUNTIME_URL} のインストールを頼んでください（管理者の権限が要ります）。`
    : '';
  return { level, min, message, versions: seen };
}

// 起動を止めるかどうか。止めるのは取り込んだ組（managed: true）の missing・old だけ（Task 13 の managedIssue）。
// 手で設定した組は、無くても古くても記録だけ（手で入れたエンジンは今動いている。止めない）。
function runtimeGate(issue, { managed = false } = {}) {
  const level = issue && issue.level;
  if (level === 'missing' || level === 'old') return managed ? 'block' : 'warn';
  if (level === 'warn') return 'warn';
  return 'ok';
}

// ---------------------------------------------------------------- エンジンが落ちた・起動できないときの案内（RF3・RF4）
// Windows の終了コード（NTSTATUS）を、利用者が何をすればよいかの文にする。当てはまらなければ ''。
// Node は 3221225781 のように符号なしで渡すが、負の形（-1073741515）でも同じに読む。
// ms は起動からの時間。0xC0000005（アクセス違反）は、起動の直後（10 秒以内）だけランタイムの古さを疑う。
const STATUS_DLL_NOT_FOUND = 0xC0000135;        // 3221225781
const STATUS_ENTRYPOINT_NOT_FOUND = 0xC0000139; // 3221225785
const STATUS_ACCESS_VIOLATION = 0xC0000005;     // 3221225477
const STATUS_ILLEGAL_INSTRUCTION = 0xC000001D;  // 3221225501
const STATUS_STACK_BUFFER_OVERRUN = 0xC0000409; // 3221226505
function engineExitHint(code, ms, opts) {
  if (typeof code !== 'number' || !Number.isFinite(code)) return '';
  const c = code >>> 0;
  // 0.15.1 GV-2b（D126・決めたこと 54・K17）: 取り込んだ GPU 版の組（opts.bundled が真: engine-manifest の runtime: 'bundled'）は Visual C++
  // ランタイムを使わないので、ランタイムを言わない（GPU のドライバの中で落ちた起動直後の 0xC0000005 にも、根拠の無い案内を出さない）
  if (opts && opts.bundled === true) {
    if (c === STATUS_DLL_NOT_FOUND) return 'エンジンのファイルが見つからないため起動できませんでした。';
    if (c === STATUS_ENTRYPOINT_NOT_FOUND || (c === STATUS_ACCESS_VIOLATION && Number(ms) <= 10000)) return '';
  }
  if (c === STATUS_DLL_NOT_FOUND) return '必要な部品（Microsoft Visual C++ ランタイム）か、エンジンのファイルが見つからないため起動できませんでした。';
  if (c === STATUS_ENTRYPOINT_NOT_FOUND || (c === STATUS_ACCESS_VIOLATION && Number(ms) <= 10000)) return 'Microsoft Visual C++ ランタイムが古い可能性があります。';
  if (c === STATUS_ILLEGAL_INSTRUCTION) return 'この PC の CPU では、このエンジンを動かせません。';
  if (c === STATUS_STACK_BUFFER_OVERRUN) return 'エンジンが異常終了しました。';
  return '';
}
// spawn の失敗（e.code）を案内の文にする。当てはまらなければ ''。Windows の元のエラー番号は libuv の
// 対応表で消えるので、実行を止められたときは EPERM・EACCES・UNKNOWN のどれかで来る。
// することを1つ書いてから、パスを文末に置く（engineIssueMessage と同じ。後ろの文と地続きに読ませない）。
// 「次のファイル」は文末のパスを指す。パスが無いときは「エンジンのファイル」と書く。
function spawnErrorHint(errCode, file) {
  const at = file ? `今のパス: ${file}` : '';
  const which = file ? '次のファイル' : 'エンジンのファイル';
  if (errCode === 'EPERM' || errCode === 'EACCES' || errCode === 'UNKNOWN') {
    return 'Windows のセキュリティ（Defender など）か会社の制限が、エンジンの起動を止めた可能性があります。'
      + `情報システムの担当に、${which}の許可を頼んでください。${at}`;
  }
  if (errCode === 'ENOENT') {
    return 'エンジンのファイルが消えています。ウイルス対策が消した可能性があります。'
      + `［Windows セキュリティ］→［ウイルスと脅威の防止］→［保護の履歴］から${which}を復元するか、情報システムの担当に頼んでください。${at}`;
  }
  return '';
}

// ---------------------------------------------------------------- 速さの記録（第0b回 Task 16）
// 利用者の「文字起こしと要約に時間がかかる」に対して、まず実際の速さを engine.log に1行で残す。
//   whisper: t = { audioMs, procMs }（区間の音声の長さと、文字起こしにかかった時間）
// どれかが数でない・時間が 0 以下なら ''（何も残さない）。要約の速さ（llama）は 0.10.0 LS-3（D59）で外した（ほかの kind は ''）
function speedLine(kind, t) {
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!t || typeof t !== 'object') return '';
  if (kind === 'whisper') {
    const { audioMs, procMs } = t;
    if (!num(audioMs) || !num(procMs) || audioMs <= 0 || procMs < 0) return '';
    return `文字起こしの速さ: 音声 ${Math.round(audioMs / 1000)} 秒・処理 ${Math.round(procMs / 1000)} 秒（${(procMs / audioMs).toFixed(2)} 倍）`;
  }
  return '';
}

// ---------------------------------------------------------------- ポートの衝突（#28/#31）
// 塞がっているポートで起動すると、エンジンはモデルを読み終えてから bind に失敗して落ちる。
// それまで「起動中」に見えるので、起動前に見て、塞がっていればこの文で止める。
function portInUseError(port) {
  return `ポート ${port} は他のプロセスが使用中です。設定でポートを変えるか、そのプロセスを終了してください`;
}

// ---------------------------------------------------------------- ファイルの選択で開く場所（第0c回 EL3）
// Electron 43 から defaultPath が無いと「ダウンロード」で開き、OS が前のフォルダを覚えなくなる。
// 画面の3つの［選ぶ］ボタンのキー（ENGINE_SETTING_KEYS とは別に持つ）。画面からはパスを受け取らず、
// このキーの名前だけを受け取る。
const PICK_KEYS = ['localServerExe', 'localModelPath', 'vadModelPath'];   // 0.10.0 LS-3（D59）で要約の2つを外した
// 今のファイルのフォルダ → この起動で前に選んだフォルダ → エンジンの置き場所の順に、あるものを返す。
// どれも無ければ undefined（Electron の既定に任せる）。知らないキーでは設定の値を読まない。
// 相対パスやファイル名だけの値は、dirname が '.'（作業フォルダ＝入れた場所）になるので候補にしない。
function pickDefaultPath(key, settings, { lastDir = '', engineRoot = '', isDir = () => false, p = path } = {}) {
  const cands = [];
  if (PICK_KEYS.includes(key)) {
    const cur = settings && typeof settings[key] === 'string' ? settings[key] : '';
    if (cur) cands.push(p.dirname(cur));
  }
  cands.push(lastDir, engineRoot);
  for (const d of cands) if (typeof d === 'string' && d && p.isAbsolute(d) && isDir(d)) return d;
  return undefined;
}

// ---------------------------------------------------------------- 記録中のエンジン設定（#57）
// これらを変えるとエンジンの再起動（engineSignature）や区間の切り方が変わる。記録中に
// 再起動すると、文字起こし中の区間が失われる。記録中は前の値に留め、他の設定は保存する。
const ENGINE_SETTING_LABELS = {
  language: '言語', localThreads: '文字起こしのスレッド数',
  useVad: 'VAD', suppressNst: '非発話トークンの抑制',
  localServerExe: '文字起こしエンジンの実行ファイル', localModelPath: '文字起こしのモデル', vadModelPath: 'VAD のモデル',
  localPort: '文字起こしのポート', segmentSec: '区間の長さ',
};   // 0.10.0 LS-3（D59）で要約のエンジンの5つを外した
const ENGINE_SETTING_KEYS = Object.keys(ENGINE_SETTING_LABELS);
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

//   prev: いまの設定、next: 保存しようとする設定（正規化済み）、recording: 議事録を記録中か
// 戻り値 { settings: 保存する設定, kept: 留めたキー, warning: 画面に出す一文（無ければ ''） }
// 入力は書き換えない。
function guardEngineSettings(prev, next, recording) {
  if (!recording) return { settings: next, kept: [], warning: '' };
  const settings = { ...next };
  const kept = [];
  for (const k of ENGINE_SETTING_KEYS) {
    if (sameValue(prev[k], next[k])) continue;
    settings[k] = prev[k];
    kept.push(k);
  }
  const warning = kept.length
    ? `記録中のため、エンジンに関わる設定（${kept.map((k) => ENGINE_SETTING_LABELS[k]).join('・')}）は変更できません。記録を終えてから変更してください`
    : '';
  return { settings, kept, warning };
}

// 画面が送った値（sent）と保存された値（saved）が違うキーだけを返す。画面はこれを欄に
// 戻す（ホットキーの登録失敗・記録中に留めたエンジン設定・正規化で丸められた値）。
// 欄に古い値が残ると、以後の無関係な保存のたびに同じ失敗と警告を繰り返す。
function keptDifferent(sent, saved) {
  const out = {};
  if (!sent || typeof sent !== 'object') return out;
  for (const k of Object.keys(sent)) {
    // 設定に無いキーは返さない（constructor などで Object の持ち物を拾うと、IPC が写せずに invoke が失敗する）
    if (!Object.prototype.hasOwnProperty.call(saved, k)) continue;
    if (!sameValue(sent[k], saved[k])) out[k] = saved[k];
  }
  return out;
}

// ---------------------------------------------------------------- 更新の再起動を断る理由（第1d回 A-9。RL16・RF41）
// 録音中（会議 meeting・音声入力の録音 recording と文字起こし processing）は 'recording'、議事録の保存の間（録音を止めて残りの区間を
// 文字起こし中 meeting-finalizing・締めの返事を待つページの数 finalizing・待ちの区間 pendingSegs）は 'finalizing'、要約中は 'summary'、
// ハラスメントチェックの判定を頼んでいる間は 'checking'、
// どれでもなければ ''。録音中を先に言う（要約中でも録音が切れるほうが重い）。待って自動で再起動はしない（断って文を出す: K12）
function restartBlock({ state, finalizing, pendingSegs, summarizing, checking } = {}) {
  if (['recording', 'processing', 'meeting'].includes(state)) return 'recording';
  if (state === 'meeting-finalizing' || Number(finalizing) > 0 || Number(pendingSegs) > 0) return 'finalizing';
  if (summarizing) return 'summary';
  if (checking) return 'checking';
  return '';
}

// ---------------------------------------------------------------- 終了の確認（#52）
// recording: 議事録を記録中、summarizing: 要約を作成中、finalizing: 締めの返事（議事録の DB）を待つ会議がある（録音の状態は待機に戻っている。
// 第2a1回 M-4 の残りを 0.7.0 の前に直した）。どれでもなければ null。
// 要約は数分かかり、途中で終了すると結果は残らない。記録中と同じく一度は確認を挟む。締めの途中で終えても議事録は下書きから次の起動で
// 戻るが、要約は作られない
function closeConfirm(recording, summarizing, finalizing = false) {
  if (!recording && !summarizing && !finalizing) return null;
  const sumLine = '要約を作成中です。終了すると要約は失われます';
  if (recording) {
    let detail = '終了すると録音が止まります。ここまでの文字起こしは、次回起動時に復旧できます。';
    if (summarizing) detail += `\n${sumLine}。`;
    return { message: '議事録を記録中です', detail };
  }
  if (finalizing) {
    let detail = '今終了しても議事録は失われず、次に起動したときに残っています。ただし、この会議の要約は作られません（後から「要約を生成」で作れます）。';
    if (summarizing) detail += `\n${sumLine}。`;
    return { message: '議事録を保存しています', detail };
  }
  return { message: sumLine, detail: '「要約を生成」で後から作り直せます。' };
}

// 分割要約の打ち切り（#16 の extractNotes）と文脈長の見積もり（#41 の estimateTokens・foldNotes）は、0.10.0 LS-3（D59）で外した（手元の llama の要約が無い）

// summaryError に書く一文。parts: 半分にしても切れたパート番号（1 始まり）、
// finalTruncated: 最終の統合が切れたか。どちらも無ければ ''。
// パートが切れた＝中盤の議題が欠けうる、最終が切れた＝末尾の議題が欠けうる、で文を分ける。
function truncationMessage(parts, finalTruncated) {
  const ps = (Array.isArray(parts) ? parts : []).filter((n) => Number.isInteger(n) && n > 0);
  const out = [];
  if (ps.length) out.push(`要約の材料（パート ${ps.join('・')}）が長さの上限で切れました。中盤の議題が欠けていないか確認してください。`);
  if (finalTruncated) out.push('要約が長さの上限で打ち切られた可能性があります。末尾の議題が欠けていないか確認してください。');
  return out.join('');
}

// ---------------------------------------------------------------- 初期プロンプトの予算（#23）
// whisper.cpp の初期プロンプトは n_text_ctx/2（既定 224 トークン）で切られる。どちら側から
// 切られるかはビルドで変わりうるので、そもそも溢れさせない。
// 予算の単位は UTF-8 のバイト数。日本語は 1 文字 ≒ 1 トークン ≒ 3 バイト、英数字は数文字で
// 1 トークン ≒ 3〜4 バイトなので、文字数より「バイト数 ÷ 3」の方が両方の文字種でトークン数に
// 近い（文字数で数えると英数字の語が実際の 3 倍に見積もられ、辞書が不当に切られる）。
// 上限は PROMPT_MAX_CHARS × 3 バイト（日本語だけなら従来どおり 200 文字）。
// 優先順は 文例 → 辞書（先頭行から）→ 既定語彙 → 直前の発言の尻尾。予算を超えたら後ろから
// 落とす（尻尾は先頭から削る・既定語彙、辞書の順に末尾の語から外す）。文例だけは落とさない。
// 以前は辞書を無制限に渡していたが、溢れた分は黙って効かなくなっていた。切るなら切ったと
// 伝える（kept/total を prompt:info で画面へ返す）。
//   戻り値 { prompt, kept: 辞書のうち収まった語数, total: 辞書の語数, over: kept < total }
function buildPromptParts({ ja, dictionary, useBuiltinTerms, tail, limitBytes, builtinTerms, sample }) {
  const uniq = (list) => {
    const out = [];
    for (const raw of (Array.isArray(list) ? list : [])) {
      const w = String(raw ?? '').trim();
      if (w && !out.includes(w)) out.push(w);
    }
    return out;
  };
  const words = uniq(dictionary);
  // 既定語彙は日本語のときだけ。英語や自動判定で日本語の語を渡すと、その語が出力に漏れ、
  // 言語の推定も日本語へ引っぱられる。辞書と重なる語は足さない。
  const builtin = (ja && useBuiltinTerms !== false) ? uniq(builtinTerms).filter((w) => !words.includes(w)) : [];
  const head = ja ? String(sample || '') : '';
  const limit = Number(limitBytes) > 0 ? Number(limitBytes) : Infinity;
  let tailChars = Array.from(String(tail || ''));   // サロゲートペアを割らないよう文字単位
  let nWords = words.length;
  let nBuiltin = builtin.length;
  const assemble = () => {
    const parts = [];
    if (head) parts.push(head);
    const terms = words.slice(0, nWords).concat(builtin.slice(0, nBuiltin));
    if (terms.length) parts.push(`${terms.join('、')}。`);
    if (tailChars.length) parts.push(tailChars.join(''));
    return parts.join(' ');
  };
  let prompt = assemble();
  while (Buffer.byteLength(prompt, 'utf8') > limit) {
    if (tailChars.length) tailChars = tailChars.slice(1);
    else if (nBuiltin > 0) nBuiltin--;
    else if (nWords > 0) nWords--;
    else break;   // 文例だけになったらそれ以上は落とさない
    prompt = assemble();
  }
  return { prompt, kept: nWords, total: words.length, over: nWords < words.length };
}

// ---------------------------------------------------------------- 音声の退避と「文字起こし待ち」の区間（#8/#42）
// 区間は音声が届いた時点で { id, atMs, durationMs, pending: true, wav, text: '' } として
// meeting.segments と draft.json に控え、文字起こしが終わったら同じ要素を結果で置き換える。
// 以前は文字起こしが終わるまで draft に載らず、その間にアプリが落ちると音声ごと消えていた。

// 画面へ返す形。wav（ファイルのパス）は外す。画面に出す理由が無く、状態をそのまま
// ログや不具合報告に貼られるとパスが漏れる。待ちの区間は残す（進捗が見える）
// 第1d2回 M-2: 音声を残した区間の印 kept も外す（会議と下書きの中だけに持つ。ページ・画面・DB には出さない）
function publicSegments(segments) {
  return (segments || []).map(({ wav, kept, ...s }) => s);
}
// ページに保存する形。待ちの区間（本文が無い）は入れない。wav も外す
function settledSegments(segments) {
  return publicSegments((segments || []).filter((s) => s && !s.pending));
}
// 相手の声が一度も入らなかった会議（対面など）の札を外す（D239。計画 docs/plans/2026-12-24-sysaudio-on.md の決めたこと 6）。
// 相手の声はいつも録るので、外さないと対面の会議の全員の発言に「自分」が付く。相手の流れに文が1つでもあれば、また後で文にする
// 音声（失敗・後回しで残した wav）があれば外さない。会議を締めるときに、wav を外す前（settledSegments の前）に通す。入力は書き換えない
function dropLoneSrc(segments) {
  const list = segments || [];
  const spoke = (s) => s && s.src === 'loopback' && (Boolean(s.wav) || (!s.failed && !s.kept && Boolean(String(s.text || '').trim())));
  return list.some(spoke) ? list : list.map((s) => { const { src, ...rest } = s || {}; return s ? rest : s; });
}
// 文字起こし待ちの区間の長さの合計（残り時間の見積もりの材料）
function pendingDurationMs(segments) {
  let sum = 0;
  for (const s of (segments || [])) if (s && s.pending) sum += Number(s.durationMs) || 0;
  return sum;
}
// draft.json の区間を復旧ページ用に直す。exists(path) は fs.existsSync 相当。
// pending は失敗扱いにして本文を「復旧中」にし、wav が残っていれば todo に載せる（起動後に
// 文字起こしして store.updateSegment で差し替える）。wav が無ければ失敗として残す。
// wav（パス）はページに載せない。入力は書き換えない。
function recoverSegments(segments, exists) {
  const out = [];
  const todo = [];
  for (const raw of (segments || [])) {
    if (!raw || typeof raw !== 'object') continue;
    const { wav, pending, kept, ...s } = raw;   // kept（第1d2回 M-2）はページに入れない（publicSegments を通らないので、ここで外す）
    if (pending) {
      s.failed = true;
      if (wav && exists(wav)) {
        s.text = '（復旧中: 文字起こし待ち）';
        todo.push({ id: s.id, wav, durationMs: Number(s.durationMs) || 0 });
      } else {
        s.text = '（この区間の認識に失敗: 音声が残っていません）';
      }
    } else if (s.failed && wav && exists(wav)) {
      // 認識に失敗した区間（wav は残してある）もやり直す。失敗の文は残し、成功したら差し替わる
      todo.push({ id: s.id, wav, durationMs: Number(s.durationMs) || 0 });
    }
    out.push(s);
  }
  return { segments: out, todo };
}
// 退避フォルダのうち 7 日より古いもの（復旧されずに残った孤児）。フォルダ名は開始時刻（ms）
// なのでそれで判断し、数字でなければ更新時刻で判断する。ちょうど 7 日は残す（境目で今日の
// 分を消さない）。entries: [{ name, mtimeMs }]、戻り値は消してよい name の配列。
// ---------------------------------------------------------------- 背圧: 区間の長さ（#42）
// 文字起こしが録音に追いつかないとき（待ちが 3 区間を超える）は、次の区間の長さを倍にして
// 送る回数を減らす（75→150→300 秒。上限 300 秒）。追いついたら（待ち 1 以下）設定の長さへ
// 戻す。短い区間を積み上げ続けると、待ちがどこまでも伸びて終了後の待ち時間になる。
//   pending: いまの待ち件数、currentMs: いまの区間の長さ、baseMs: 設定の長さ、
//   delta: 待ちが増えた(+1)のか減った(-1)のか。減った側では倍にしない（5→4 で倍にすると
//   一気に上限へ張り付く）。2〜3 のあいだは変えない（行ったり来たりで何度も送らない）。
// 0.9.4 S-1（決めたこと 14）で意図して直した: 背圧で伸ばすのは PC の側だけで、上限は LOCAL_SEGMENT_MS_CAP（90 秒。持ち主の答え Q3）。300 秒の区間は
// PC で 300 秒を越えて undici の時間切れに当たり、会議の後のやり直しでも同じ長さで失敗した（持ち主の engine.log 10-21・10-22）。
// SEGMENT_MS_CAP（300 秒）は録音バー（overlay.html の SEG_MAX_MS。変えない）の丸めの写しとして liveSegmentMs だけが使う
const SEGMENT_MS_CAP = 300000;
const LOCAL_SEGMENT_MS_CAP = 90000;
function nextSegmentMs(pending, currentMs, baseMs, delta) {
  const base = Math.min(LOCAL_SEGMENT_MS_CAP, Math.max(1000, Number(baseMs) || 30000));   // 0.18.1 PF-2: 無ければ既定の 30 秒（前は 75 秒）
  const cur = Number(currentMs) > 0 ? Math.min(LOCAL_SEGMENT_MS_CAP, Number(currentMs)) : base;
  if (pending <= 1) return base;
  if (pending > 3 && delta > 0) return Math.min(LOCAL_SEGMENT_MS_CAP, cur * 2);
  return cur;
}

// ---------------------------------------------------------------- 区切りの長さ: オンライン 15 秒・オフライン 30 秒（第1d回 A-5・D16・RF40。0.18.1 PF-2 で既定を 75 秒から 30 秒に）
// 中継で文字起こしする会議は区切りを 15 秒にして止まりに早く気づけるようにする。手元の whisper・オフライン・［この会議は PC の中だけ］は
// 設定の長さ（既定 30 秒。0.18.1 PF-2（決めたこと 4）で 75 秒から。15 秒より短いと言葉の途中で切れることが増えて精度が落ちる）。
// 録音バー（overlay.html。0.22.3 の持ち主の答え AQPR-12 で <script> の中だけ変えた）は、最初の区間を始めの firstSegSec（8 か 20: firstSegSecOf。
// 無ければ 20 秒）の長さにし、2つ目からは始めの segmentSec を丸めずに使い、途中の overlay:segment-ms は SEG_MIN_MS（20 秒）〜
// SEG_MAX_MS（300 秒）に丸めて次の区間から使う。だから 15 秒になるのは始めに 15 を渡した会議の2つ目からの区間だけで、途中で短い側へ戻すときは 20 秒
// （設計書 D16 の「正直な限界」）。最初の 8 秒の区間は精度が落ちる（0.22.3 の持ち主の答え「8 秒」。受けた失うもの）。main は録音バーが今使っている値と同じ値を持つ（丸める前の値を持つと、同じ長さを何度も送る）。
// 区切りは区間ごとに今の経路で決め、同じ側が SEG_SWITCH_AFTER 区間続いてから替える（1 区間の失敗で長さを揺らさない）。
// ログイン切れ・上限・会社の鍵の誤り・PC の中だけは、続けて手元になると分かっているのですぐ長い側
const ONLINE_SEGMENT_SEC = 15;        // 中継で文字起こしする会議の区切り
// 0.18.1 PF-2（決めたこと 4）: PC の中で文字起こしする会議の区切りの既定（秒）と、前の版の既定
const DEFAULT_SEGMENT_SEC = 30;
const OLD_DEFAULT_SEGMENT_SEC = 75;
const OVERLAY_SEG_MIN_MS = 20000;     // 録音バー（overlay.html の SEG_MIN_MS。変えない）が途中の値を丸める下限の写し
const SEG_SWITCH_AFTER = 2;           // 同じ側が続けてこの数になったら替える（行ったり来たりしない）
const STICKY_LOCAL = ['local-only', 'signed-out', 'login', 'daily-cap', 'quota', 'upstream-auth'];   // この理由の手元はすぐ長い側

/**
 * 会議の始めの区切り → 'short' | 'long'。short は「印なし・ログインしている・hold が ''・net.isOnline() が true・
 * 覚えている /health の答え（peekUp: true | false | null）が false でない」ときだけ。中継へ届くかは聞かない
 * （録音の始まりを待たせない。外れたら区間の後で替わる）
 */
function startSegmentMode({ localOnly, signedIn, hold, netOnline, peekUp } = {}) {
  return !localOnly && cloudLikely({ signedIn, hold, netOnline, peekUp }) ? 'short' : 'long';
}

// ---------------------------------------------------------------- オフラインの準備を任意にする（第1d2回 M-1・D21・OF1）
// 要約の欄の文（第1d2回 M-3。計画「画面と知らせの文」の S1〜S3'）。local・offline は準備を選んでいない PC で手元の LLM が無いとき
// （PC の中だけの会議・Claude Code に届かない）。wait・waitLocal は締めたときに文字起こし待ちの区間がある会議（済んだら自動で要約する）
// 0.10.0 LS-1（D59・決めたこと 103・110）: 要約は Claude Code だけ。届かなければ要約待ち（summaryWait と下の一文）。
const SUMMARY_WAIT_TEXT = '要約待ち（つながったら作ります）';
// 要約の欄の文（第1d2回 M-3 の S1〜S3'）。0.10.0 で「要約も PC の中」「ローカル AI の準備」を書かない形に直した（決めたこと 110）。
// local と offline は要約待ちの一文（LS-2 で local の使い手を外す）。文字起こし待ちの wait はそのまま
const KEPT_SUMMARY_TEXT = {
  local: SUMMARY_WAIT_TEXT,
  offline: SUMMARY_WAIT_TEXT,
  wait: '文字起こし待ちの音声があります。文字起こしが済むと、自動で要約を作ります。',
  waitLocal: 'この会議はオフラインモードです。文字起こし待ちの音声があります。文字起こしが済んでつながると、自動で要約を作ります。',
};
// 要約待ちのページを1つ選ぶ（決めたこと 104。D63 で「直した要約」の見分けは無くした）: summaryWait が真で tried に無いページの、
// 作った時刻の古い順の先頭の ID か null。ゴミ箱のページは呼び手が渡さない。受けた物を変えない
function summaryRetryPick(pages, { tried } = {}) {
  if (!Array.isArray(pages)) return null;
  const skip = tried instanceof Set ? tried : new Set();
  const cands = pages.filter((p) => p && typeof p === 'object' && p.summaryWait === true && typeof p.id === 'string' && !skip.has(p.id));
  if (!cands.length) return null;
  const at = (p) => { const t = Date.parse(p.createdAt); return Number.isFinite(t) ? t : Infinity; };
  return cands.slice().sort((a, b) => at(a) - at(b))[0].id;
}
// 要約の欄の鍵（D63・D69・決めたこと 111）。上から順に見て、最初に当たった行の符号（鍵なしは ''）。
// 画面の写しは app.html の summaryLockView（repo が同じ表を両方に当てる）。DB のプロセスは making を知らないので live と making を渡さない
const SUMMARY_LOCK_TEXT = Object.freeze({
  live: '録音中は要約を直せません。書きたいことはメモに書いてください。',
  making: '要約を作っています。',
  wait: `${SUMMARY_WAIT_TEXT}。要約ができるまでは直せません。書きたいことはメモに書いてください。`,
  empty: '文字起こしが無いので、要約は作れません。書きたいことはメモに書いてください。',
  none: '［要約を生成］で要約を作ると、直せるようになります。書きたいことはメモに書いてください。',
});
function summaryLock(page, { live = false, making = false, segments = [] } = {}) {
  const p = page && typeof page === 'object' && !Array.isArray(page) ? page : {};
  if (p.kind === 'blank') return '';   // 0.15.0 PH-4（決めたこと 24・R25）: 白紙のページの欄は要約でなく本文（録音も要約も無いので鍵を掛けない）
  if (live) return 'live';
  if (making) return 'making';
  if (p.summaryWait === true) return 'wait';
  // 要約ができた印は route.summary（成功したときだけ main が { by, at } を書く。at の無い古い形も by で読む）
  const sum = p.route && typeof p.route === 'object' && p.route.summary && typeof p.route.summary === 'object' ? p.route.summary : null;
  const made = Boolean(sum && (sum.at || sum.by));
  if (made || (Array.isArray(p.blocks) && p.blocks.length > 0)) return '';
  if (typeof p.summaryError === 'string' && p.summaryError) return '';
  const said = Array.isArray(segments) && segments.some((x) => x && !x.failed && typeof x.text === 'string' && x.text.trim());
  return said ? 'none' : 'empty';
}
const LOGIN_WHYS = ['signed-out', 'login'];   // ログインしていない・切れた
// 準備を選んでいない PC で音声を残している帯の符号（第1d2回 M-2。B14・B13・B12・B11）。Windows の知らせにはしない（WIN_NOTIFY_CODES は変えない）
const KEPT_CODES = ['kept-local', 'kept-login', 'kept-relay', 'kept-wait'];
// つながれば戻る理由（オフライン・届かない・会社の通信の検査）
const KEPT_WAIT_WHYS = ['offline', 'unreachable', 'net', 'timeout', 'cert', 'proxy', 'key-unreadable'];
// 中継が音声を見て断った（待っても同じ答え）。残さない（決めたこと 12）
const KEPT_REFUSED_WHYS = ['bad-request', 'too-large'];
/**
 * 音声を残した区間の帯の符号。localOnly なら理由に関わらず kept-local、ログインしていない・切れたは kept-login、つながれば戻る理由は
 * kept-wait、中継が断ったものは ''（残さない）、ほか（上限・止めたメール・中継の誤り・知らない中継の符号）は kept-relay
 */
function keptCodeFor({ localOnly, why } = {}) {
  if (localOnly) return 'kept-local';
  if (LOGIN_WHYS.includes(why)) return 'kept-login';
  if (KEPT_WAIT_WHYS.includes(why)) return 'kept-wait';
  if (KEPT_REFUSED_WHYS.includes(why)) return '';
  return 'kept-relay';
}
/**
 * クラウド（中継）で文字起こしできそうか。ログインしている・hold が ''・net.isOnline() が true・覚えている /health の答え
 * （peekUp: true | false | null）が false でない。通信しない（startSegmentMode の short と同じ材料・同じ答え）
 */
function cloudLikely({ signedIn, hold, netOnline, peekUp } = {}) {
  return signedIn === true && !hold && netOnline === true && peekUp !== false;
}
/**
 * オフラインの準備を「選んだ」か: 手のパスがある・取り込んだ組の候補がある・取り込みのボタンを押した（installed.json の consent）・
 * 取り込み中のどれか1つ。選んだ人はエンジンの誤りの扱い（帯 B1・「未設定」の案内・始めないこと）を 0.8.0 のまま残す（RF49）。
 * 0.21.0 EA-1（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 1）: 起動のときの自動の開始が書いた同意（autoConsent）の PC では、
 * 同意と照らす前の候補の組を数えず、照らし終えた組（managedOk）だけを数える。自動で始めた取り込みの途中（autoFetch）も数えない
 */
function offlineChosen({ manual, managedCand, managedOk, consent, autoConsent, fetching, autoFetch } = {}) {
  return Boolean(manual) || Boolean(managedOk) || (!autoConsent && (Boolean(managedCand) || Boolean(consent))) || (Boolean(fetching) && !autoFetch);
}
/**
 * 会議の始め方。localUsable（手元が使える）・chosen（準備を選んだ）・cloud（cloudLikely）・problem（whisperProblem の文）・
 * why（cloud を偽にした理由: signed-out・login・offline・hold の理由・relay-down）→ { ok: true, keep } | { ok: false, error }。
 * keep: '' は今どおり、'login' はログインするまで音声を残す、'wait' はつながるまで音声を残す（選んでいない PC だけ）
 */
function startPlan({ localUsable, chosen, cloud, problem, why } = {}) {
  if (localUsable || cloud) return { ok: true, keep: '' };
  if (chosen) return { ok: false, error: problem };
  return { ok: true, keep: LOGIN_WHYS.includes(why) ? 'login' : 'wait' };
}

// 0.9.4 S-1（決めたこと 30）: 中継の一時の失敗（5xx・通信の切れ・時間切れ・届かない・読めない答え・中継の間を空けている）で PC に落ちた区間は、
// 区切りの側の数えに入れない（その区間だけ PC でやり直し、次の区間はまた中継へ送る。長い側へ替えるとクラウドの区間まで 75 秒になる）。
// オフライン・ログインしていない・上限・PC の中だけ・遅い PC（slow）は今どおり数える
const RELAY_TRANSIENT = Object.freeze(['server', 'net', 'timeout', 'unreachable', 'bad-reply', 'relay-hold']);
/** 区間の後の区切り。st = { mode, localRun, cloudRun }、route は 'cloud' | 'local'、why は手元にした理由 → 新しい st */
function segmentModeNext(st, { route, why } = {}) {
  const cur = st && typeof st === 'object' ? st : {};
  const mode = cur.mode === 'short' ? 'short' : 'long';
  const localRun = Number.isInteger(cur.localRun) ? cur.localRun : 0;
  const cloudRun = Number.isInteger(cur.cloudRun) ? cur.cloudRun : 0;
  if (route !== 'cloud' && RELAY_TRANSIENT.includes(why)) return { mode, localRun, cloudRun };
  if (route === 'cloud') {
    const n = cloudRun + 1;
    return { mode: n >= SEG_SWITCH_AFTER ? 'short' : mode, localRun: 0, cloudRun: n };
  }
  const n = localRun + 1;
  return { mode: STICKY_LOCAL.includes(why) || why === 'slow' || n >= SEG_SWITCH_AFTER ? 'long' : mode, localRun: n, cloudRun: 0 };
}

/** 区切りの基準（ミリ秒）。short は設定に関わらず 15 秒、long は設定の長さ（無ければ 30 秒: 0.18.1 PF-2。0.9.4 S-1: 90 秒まで） */
function segmentBaseMs(mode, settingsSec) {
  return mode === 'short' ? ONLINE_SEGMENT_SEC * 1000 : Math.min(LOCAL_SEGMENT_MS_CAP, (Number(settingsSec) || DEFAULT_SEGMENT_SEC) * 1000);
}

/** 途中で録音バーへ送る値（録音バーが丸めるのと同じ 20〜300 秒） */
function liveSegmentMs(ms) {
  return Math.min(SEGMENT_MS_CAP, Math.max(OVERLAY_SEG_MIN_MS, Math.round(ms)));
}

/**
 * 次の区切り（背圧と経路の両方）。長い側へは待ちが残っていてもすぐ替える（nextSegmentMs は待ちが 2〜3 なら今の値のまま）。
 * 答えが今の値と同じなら今の値（始めの 15 秒のまま。丸めない）、ほかは録音バーと同じ丸めの値
 */
// 0.9.4 S-1（決めたこと 29）: mode が 'short'（クラウドの側）なら待ちの数を見ず基準（15 秒。途中で戻すときは録音バーの下限の 20 秒）のまま。
// 背圧で伸ばすのは long（PC の側）だけで、90 秒まで
function nextLiveSegmentMs(pending, currentMs, baseMs, delta, mode) {
  const raw = mode === 'short' ? baseMs : Math.max(nextSegmentMs(pending, currentMs, baseMs, delta), Math.min(LOCAL_SEGMENT_MS_CAP, baseMs));
  return raw === currentMs ? currentMs : liveSegmentMs(raw);
}

// ---------------------------------------------------------------- 文字起こしの状態（第1d回 D17・RL14。A-6）
// 止まりの見張り: 音のある区間（STALL_MIN_DBFS より大きい）が続けて空なら、約 STALL_SPAN_MS で「止まっているかもしれない」にする。
// 区間の数は区切りで割って切り上げ、2 以上（15 秒・20 秒なら 3、30 秒より長ければ 2）。無音の空は数えず、戻しもしない
const STALL_SPAN_MS = 45000;
// 話し声はふつう -40 dBFS より大きい。ヒントなしのやり直しの RETRY_MIN_DBFS（-50）より厳しくする（小さな雑音の空で止まりにしない）
const STALL_MIN_DBFS = -40;
/** 止まりとみなす、音のある空の区間の数 */
function stallAfter(segMs) {
  const ms = Number(segMs) > 0 ? Number(segMs) : 75000;
  return Math.max(2, Math.ceil(STALL_SPAN_MS / ms));
}
/** 区間の後の数え: 文字あり → 0、音のある空 → run + 1、音の無い空 → run のまま */
function stallStep(run, { text, levelDbfs } = {}) {
  const n = Number.isInteger(run) && run > 0 ? run : 0;
  if (text) return 0;
  return Number(levelDbfs) > STALL_MIN_DBFS ? n + 1 : n;
}

// ---------------------------------------------------------------- 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の決めたこと F2〜F6・K15）
// 最初の区間の秒（録音バーへ会議の始めの合図で渡す firstSegSec）。クラウドの見込みの会議はいつも 8 秒。PC の中の見込みで、会議の始めに「遅い PC」と
// 覚えている会議と、この起動で準備ができた時の印が CPU だけの会議は 20 秒（今の録音バーの FIRST_SEG_MS と同じ。8 秒にしても字は早く出ず待ちが溜まる: K15）
const FIRST_SEG_SEC = 8;
const FIRST_SEG_SEC_SLOW = 20;
function firstSegSecOf({ cloud = false, paceSlow = false, cpuOnly = false } = {}) {
  if (cloud === true) return FIRST_SEG_SEC;
  return paceSlow === true || cpuOnly === true ? FIRST_SEG_SEC_SLOW : FIRST_SEG_SEC;
}
// 状態の行の GPU／CPU の印（F2）: main が覚えた計算の印（calcSeen）が今のプロセスの物で、形の行の材料があったとき（sure）だけ。
// 起こし直した後の前のプロセスの印・/health の 404 で準備できた古い組・材料の無い手のパスは印なし（calc: ''）
function engCalcOf({ seen, seenProc, proc, sure } = {}) {
  const none = { calc: '', gpuFail: false };
  if (!seen || typeof seen !== 'object' || !proc || seenProc !== proc || sure !== true) return none;
  if (seen.kind === 'gpu') return { calc: 'gpu', gpuFail: false };
  if (seen.kind === 'cpu') return { calc: 'cpu', gpuFail: seen.why === 'init-failed' || seen.why === 'lost' };
  return none;
}
// 準備できない理由の符号（F3）: missing（ローカル AI が無い・ファイルの誤り）・busy（ポートが塞がっている）・start（起こせない）・exit（止まった）・
// port（接続先の URL の誤り）・timeout（起動が 90 秒で終わらない）
const ENG_FAIL_CODES = Object.freeze(['missing', 'busy', 'start', 'exit', 'port', 'timeout']);
// 記録の1行（F4）: 「文字起こしの準備: ready gpu（会議の始めから 3.2 秒）」「文字起こしの準備: failed timeout（会議の始めから 90.4 秒）」。
// 印は gpu・cpu・cpu-fallback（GPU を使えなかった）か無し。決まった符号のほかは書かない（自由な字を入れない: 診断の許した行の頭 DIAG_LOG_HEADS に足す）
function engReadyLine(e) {
  if (!e || typeof e !== 'object') return '';
  const sec = Math.max(0, Number(e.sec) || 0).toFixed(1);
  if (e.st === 'ready') {
    const mark = e.calc === 'gpu' ? ' gpu' : e.calc === 'cpu' ? (e.gpuFail ? ' cpu-fallback' : ' cpu') : '';
    return `文字起こしの準備: ready${mark}（会議の始めから ${sec} 秒）`;
  }
  if (e.st === 'failed' && ENG_FAIL_CODES.includes(e.code)) return `文字起こしの準備: failed ${e.code}（会議の始めから ${sec} 秒）`;
  return '';
}
// 帯（録音中のページの頭。計画「画面と知らせの文」の B1〜B10）の符号。同時に1つだけで、前ほど先に出す
// 第1d2回 M-2: 準備を選んでいない PC で音声を残している帯（kept の4つ。B11〜B14）は、ログインの後・残した失敗の前
// 0.9.0 B-2: net-offline（B15。ネットワークから外れた・この PC で続けている）は seg-failed の後・中継の帯の前
// 0.9.4 S-1（決めたこと 18）: PC の文字起こしが間に合わない・遅い PC で音声を残している帯 kept-late を engine-down の後・kept-local の前に
// 0.13.2 LN-3（持ち主の答え LA2「録音中のページの帯に出し続ける」・決めたこと 5）: ログインに関わる帯（ログインしていない no-login・切れた login・準備を
// 選んでいない PC で音声を残している kept-login）を、ほかの帯（遅い PC の kept-late を含む）より先に出す
const PROBLEM_ORDER = ['no-login', 'login', 'kept-login', 'engine-down', 'kept-late', 'stall', 'kept-local', 'kept-relay', 'kept-wait', 'seg-failed', 'net-offline',
  'relay-off', 'daily-cap', 'relay-blocked', 'relay-down', 'relay-busy', 'wait'];
/** problems: Map<符号, 詳しさ（{ n } や { sec }）> → 一番前の { code, ...詳しさ } か null（表に無い符号は見ない） */
function sttProblemOf(problems) {
  if (!(problems instanceof Map)) return null;
  for (const code of PROBLEM_ORDER) {
    if (problems.has(code)) {
      const d = problems.get(code);
      return { code, ...(d && typeof d === 'object' ? d : {}) };
    }
  }
  return null;
}
// 手元に落ちた理由（経路の why・中継の失敗の符号）→ 帯の符号。表に無い中継の失敗（server・bad-reply・too-large・bad-request・
// 知らない符号）はその区間を PC でやり直したので relay-busy。オフライン・ログインしていない・PC の中だけ・ok は中継の帯にしない（RL14。
// ログインしていないことの帯は、0.13.2 LN-3 から別の部品 loginProblem で決める）
const PROBLEM_FOR_WHY = {
  unreachable: 'relay-down', net: 'relay-down', timeout: 'relay-down',
  cert: 'relay-blocked', proxy: 'relay-blocked',
  login: 'login', quota: 'relay-off', 'upstream-auth': 'relay-off',
  denied: 'relay-off',   // 第1d回 A-11: 止めたメール・会社のドメインでない（L11）
  offline: '', 'signed-out': '', 'local-only': '', ok: '', 'key-unreadable': '',   // key-unreadable（第1d回 A-11・F26）も帯にしない（記録だけ）
};
// 0.13.2 LN-3（持ち主の答え LA2・LR6。設計書の RL14「ログインしていない…は帯にしない」を改めた）: ログインしていない（signed-out）・しまったログインを
// 今は復号できない（key-unreadable）間は、録音中のページの帯 no-login を出す。オフライン（RL14 のまま）・オフラインモードの会議では出さない
const NO_LOGIN_WHY = new Set(['signed-out', 'key-unreadable']);
/** ({ why, online, localOnly }) → 'no-login' | '' */
function loginProblem(a) {
  const { why, online, localOnly } = a && typeof a === 'object' ? a : {};
  if (!NO_LOGIN_WHY.has(why)) return '';
  if (online !== true) return '';
  if (localOnly) return '';
  return 'no-login';
}
// 0.13.2 LN-4（持ち主の答え LA1「起動したとき＋録音や音声入力を始めるとき」・PQ1〜PQ3・LR3）: ログインの窓を自動で開くか。オンラインでログインしていない
// （切れた・しまったログインを読めない）ときに、起動（boot）・会議の始め（meeting）で開く。オフライン・オフラインモードの会議・
// × で閉じた後（その起動の間: snoozed）・もう開いているときは開かない。準備を選んでいない PC の起動は今どおり設定の「アカウント」なので開かない（LR3）
// 0.15.1 ND-1（D114・決めたこと 14）: 音声入力の始め（dictation）を外した
const LOGIN_ASK_MOMENTS = ['boot', 'meeting'];
// 0.13.2 点検の直し 2（LR37）: 起動（boot）は、起動の片付けが遅れて済んだときに会議・音声入力が動いている・始めている（recording）なら開かない（録音の途中に
// 開かない。オフラインモードの会議の途中にも）。会議・音声入力の始めは始めた後に呼ぶので recording を見ない
/** ({ moment, online, signedIn, why, snoozed, localOnly, chosen, showing, recording }) → { ask } */
function loginAskPlan(a) {
  const { moment, online, signedIn, snoozed, localOnly, chosen, showing, recording } = a && typeof a === 'object' ? a : {};
  if (!LOGIN_ASK_MOMENTS.includes(moment)) return { ask: false };
  if (online !== true) return { ask: false };
  if (signedIn === true) return { ask: false };
  if (snoozed) return { ask: false };
  if (localOnly) return { ask: false };
  if (showing) return { ask: false };
  if (moment === 'boot' && !chosen) return { ask: false };
  if (moment === 'boot' && recording) return { ask: false };
  return { ask: true };
}
/** → 帯の符号か ''。daily-cap は scope で分ける（1人の上限は daily-cap、全体の上限は relay-off） */
function problemForRoute({ route, why, scope } = {}) {
  if (route !== 'local') return '';
  if (why === 'daily-cap') return scope === 'all' ? 'relay-off' : 'daily-cap';
  return Object.hasOwn(PROBLEM_FOR_WHY, why) ? PROBLEM_FOR_WHY[why] : 'relay-busy';
}

// 0.9.0 B-2（BN2・D26・決めたこと 34）: 会議の途中でネットワークから外れたときの帯（B15 net-offline）の出し消し。main の 1 秒の見張り
// （watchOffline）が呼ぶ。切れているのが OFFLINE_SHOW_MS 続いたら 'show'、出ている間につながっているのが OFFLINE_CLEAR_MS 続いたら 'clear'
// （行き来では点滅しない。帯は role="alert" で出し直すたびに読み上げる）。eligible が偽なら、出ていれば 'clear'（出さない）。
// shown は呼び手が帯の今の様子から渡す（見張りの中に「出ている」を持たない: ほかの道で消えたら、切れたままなら出し直す）。
// st = { offSince, onSince }（今の様子が続いている始まりの時刻）。時計が戻ったら（now が始まりより前）戻った所から数え直す（投げない）
const OFFLINE_SHOW_MS = 5000;
const OFFLINE_CLEAR_MS = 10000;
/** (st, { online, now, eligible, shown }) → { st, act: 'show' | 'clear' | '' } */
function offlineBannerStep(st, { online, now, eligible, shown } = {}) {
  const t = Number.isFinite(now) ? now : 0;
  const prev = st && typeof st === 'object' ? st : {};
  const since = (v) => (Number.isFinite(v) && v <= t ? v : t);
  const next = online ? { offSince: null, onSince: since(prev.onSince) } : { offSince: since(prev.offSince), onSince: null };
  if (!eligible) return { st: next, act: shown ? 'clear' : '' };
  if (!online && !shown && t - next.offSince >= OFFLINE_SHOW_MS) return { st: next, act: 'show' };
  if (online && shown && t - next.onSince >= OFFLINE_CLEAR_MS) return { st: next, act: 'clear' };
  return { st: next, act: '' };
}

// Windows の知らせ（第1d回 D17・RL15。A-8）: 録音中のページが見えていないとき、文字起こしが止まる・行動が要る帯だけを出す
// （B5〜B10 は PC の中で文字起こしが続いていて、帯と左下の知らせで足りる）。同じ符号は会議ごとに1回、違う符号でも前の知らせから 5 分は出さない
const WIN_NOTIFY_CODES = ['engine-down', 'stall', 'login', 'seg-failed'];
const WIN_NOTIFY_GAP_MS = 5 * 60 * 1000;
/** st = { sent: string[], lastAt: number }（会議ごと）→ { ok, st }。出したときだけ st に覚える（前の st は書き換えない） */
function notifyGate(st, code, now) {
  const sent = st && Array.isArray(st.sent) ? st.sent.filter((c) => typeof c === 'string') : [];
  const lastAt = st && Number.isFinite(st.lastAt) ? st.lastAt : 0;
  const cur = { sent, lastAt };
  if (!WIN_NOTIFY_CODES.includes(code) || sent.includes(code)) return { ok: false, st: cur };
  if (sent.length && now - lastAt < WIN_NOTIFY_GAP_MS) return { ok: false, st: cur };
  return { ok: true, st: { sent: [...sent, code], lastAt: now } };
}

// ---------------------------------------------------------------- 残り時間の見積もり（#42）
// 区間ごとの「処理時間 ÷ 音声の長さ」を指数移動平均（EMA）で持ち、残りの待ち（文字起こし
// 待ちの区間の長さの合計）に掛けて秒で返す。材料が無いうちは null（0 を出すと「もう終わる」
// に見える）。進行中の区間で既に経過した分は引く。成功した区間だけで学習する（失敗は時間の
// 目安にならない）。アプリの起動中は持ち越す（次の会議の最初の区間から見積もれる）。
// 比は経路（'local'・'cloud'。省けば 'local'）ごとに分けて持つ（第1c回: クラウドの速さを手元の whisper の見積もりに混ぜない）。
class EtaTracker {
  constructor(alpha) { this.alpha = alpha || 0.3; this.ratios = new Map(); }
  record(procMs, durationMs, route = 'local') {
    if (!(durationMs > 0) || !(procMs >= 0)) return;
    const r = procMs / durationMs;
    const prev = this.ratios.has(route) ? this.ratios.get(route) : null;
    this.ratios.set(route, prev === null ? r : prev + this.alpha * (r - prev));
  }
  etaSec(remainingMs, elapsedMs, route = 'local') {
    const ratio = this.ratios.has(route) ? this.ratios.get(route) : null;
    if (ratio === null) return null;
    const remain = Math.max(0, Number(remainingMs) || 0);
    const elapsed = Math.max(0, Number(elapsedMs) || 0);
    // ms で丸めてから秒に切り上げる（浮動小数の誤差で 39.0000…01 秒が 40 秒にならないように）
    return Math.max(0, Math.ceil(Math.round(ratio * remain - elapsed) / 1000));
  }
}

// ---------------------------------------------------------------- 後回し（#42。0.9.4 S-3 で打ち切りから替えた）
// 文字起こし待ちの区間を全部「文字起こし待ち」（音声を残す: kept）にする（meeting:skipPending ［文字起こしを後回しにして要約］）。
// 0.9.4 S-3（決めたこと 4）: 前は「（文字起こしを打ち切り）」の失敗にして WAV を消していた（その区間の発言は二度と戻らない）。今は失敗の印と kept を付け、
// WAV を残す（締めが待ち行列に載せ、会議の後に文字起こしする）。音声の無い待ちの区間（控えられなかった）だけ今の「打ち切り」の失敗の行。
// pending を外す（id/atMs はそのまま）。戻り値は { count: 後回しにした数, kept: 音声を残した数 }。配列の要素は書き換える。
const SKIP_KEPT_TEXT = '（文字起こし待ち: 音声は残してあります）';
function skipPendingSegments(segments) {
  let count = 0;
  let kept = 0;
  for (const s of (segments || [])) {
    if (!s || !s.pending) continue;
    count++;
    delete s.pending;
    s.failed = true;
    if (s.wav) {
      kept++;
      s.text = SKIP_KEPT_TEXT;
      s.kept = true;
    } else {
      delete s.wav;
      s.text = '（文字起こしを打ち切り）';
    }
  }
  return { count, kept };
}

// ---------------------------------------------------------------- 使われないエンジンの停止（#58）
// 要約エンジンは起動すると約 3GB を掴んだまま降りない。使われないまま idleMin 分たったら止め、
// 次に使うとき（ensureEngineReady）に起動し直す。engines は main.js のエンジン { proc, lastUsed,
// readyPromise }（proc: 起動中のプロセス、lastUsed: 起動時と推論のたびの時刻、readyPromise:
// 準備完了を待っている人がいる印）。戻り値は止めてよいエンジンの配列。
//   - busy（記録・文字起こし・要約・復旧のどれか）なら何も止めない
//   - idleMin が 0 以下・数でないなら止めない（0 = 止めない）
//   - 起動していない／待っている人がいる／使った時刻が無い エンジンは止めない
function idleEnginesToStop(engines, now, idleMin, busy) {
  const min = Number(idleMin);
  if (busy || !(min > 0)) return [];
  const limit = min * 60000;
  return (engines || []).filter((e) => e && e.proc && !e.readyPromise
    && Number.isFinite(e.lastUsed) && now - e.lastUsed >= limit);
}

const SEGBUF_MAX_AGE_MS = 7 * 86400000;
function staleSegbufDirs(entries, nowMs, maxAgeMs = SEGBUF_MAX_AGE_MS) {
  const out = [];
  for (const e of (entries || [])) {
    if (!e || typeof e.name !== 'string') continue;
    const byName = /^\d{10,}$/.test(e.name) ? Number(e.name) : NaN;
    const at = Number.isFinite(byName) ? byName : (Number(e.mtimeMs) || 0);
    if (nowMs - at > maxAgeMs) out.push(e.name);
  }
  return out;
}

// 無音の WAV（16kHz・モノラル・16bit）。起動テストで /inference に実際に送って、答えの形を確かめる
function silentWav(sec) {
  const n = Math.max(0, Math.round(16000 * (Number(sec) || 0)));
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  return b;
}

// WAV（16bit PCM）の音の大きさ（RMS、dBFS）。0 が最大で、無音は -Infinity。data の塊が見つからなければ -Infinity。
// 文字起こしのやり直しを、ほぼ無音の音声で省くのに使う（main.transcribeLocal）
function wavLevelDbfs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return -Infinity;
  let off = 12;
  let bits = 16;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) bits = buf.readUInt16LE(body + 14);
    if (id === 'data') {
      if (bits !== 16) return -Infinity;
      const end = Math.min(buf.length, body + size) & ~1;
      const n = (end - body) / 2;
      if (n <= 0) return -Infinity;
      let sum = 0;
      for (let i = body; i < end; i += 2) { const v = buf.readInt16LE(i); sum += v * v; }
      const rms = Math.sqrt(sum / n) / 32768;
      return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    }
    off = body + size + (size & 1);
  }
  return -Infinity;
}

// ---------------------------------------------------------------- 話し声の無い区間（0.9.1 Q-1。計画 docs/plans/2026-10-21-091.md の決めたこと 1〜4・8・11）
// 無音の判定は一番大きい 0.5 秒の窓（0.25 秒ずつずらす）の RMS で見る。区間全体の RMS（wavLevelDbfs）では、15 秒の区間の中の短い小さな
// 発言が 10 dB 以上薄まって無音に見える。しきい値 -55 dBFS は、録音バーの無音の警告（RMS 約 -44.6 dBFS: overlay.html の SILENT_LEVEL）より
// 10 dB 小さく、話し声（ふつう -40 dBFS より大きい: STALL_MIN_DBFS）より 15 dB 小さい
const QUIET_WIN_MS = 500;
const QUIET_HOP_MS = 250;
const SILENT_DBFS = -55;
// 話し声の大きさ（main の会議の区間が、これより小さな区間で直前の2つの区間との繰り返しを見る: 0.9.1 Q-2 決めたこと 4。
// 0.15.0 までは音声入力の作り話の判定（hintEcho の音声入力の枝）にも使っていた。0.15.1 ND-1 で外した）
const SPEECH_DBFS = STALL_MIN_DBFS;
/** 16bit PCM の WAV の { rate, body, n }（data の頭と標本の数）か null（読めない・中身が無い） */
function pcmOf(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let off = 12;
  let bits = 16;
  let rate = 16000;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) { rate = buf.readUInt32LE(body + 4) || 16000; bits = buf.readUInt16LE(body + 14); }
    if (id === 'data') {
      if (bits !== 16) return null;
      const n = ((Math.min(buf.length, body + size) - body) / 2) | 0;
      return n > 0 ? { rate, body, n } : null;
    }
    off = body + size + (size & 1);
  }
  return null;
}
/** 一番大きい 0.5 秒の窓の RMS（dBFS。デジタルの 0 は -Infinity）。窓より短い音声は全体で1つの窓。16bit PCM の WAV として読めなければ null */
function wavLoudestDbfs(buf) {
  const p = pcmOf(buf);
  if (!p) return null;
  const hop = Math.max(1, Math.round((p.rate * QUIET_HOP_MS) / 1000));
  const per = Math.max(1, Math.round(QUIET_WIN_MS / QUIET_HOP_MS));   // 窓は hop の per 個分（0.5 秒 = 0.25 秒 × 2）
  // hop ごとの2乗の和（区間の長さの配列を作らない: 300 秒の区間でも hop の数だけ）
  const blocks = new Float64Array(Math.ceil(p.n / hop));
  for (let i = 0; i < p.n; i++) { const v = buf.readInt16LE(p.body + i * 2); blocks[(i / hop) | 0] += v * v; }
  const w = Math.min(per, blocks.length);   // 窓の中の hop の数（音声が窓より短ければ全体で1つの窓）
  let best = 0;
  for (let k = 0; k + w <= blocks.length; k++) {
    let sum = 0;
    let len = 0;
    for (let j = k; j < k + w; j++) { sum += blocks[j]; len += Math.min(hop, p.n - j * hop); }
    best = Math.max(best, sum / len);
  }
  const rms = Math.sqrt(best) / 32768;
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

// 認識ヒントの作り話（決めたこと 2・3）。畳み方は検索と同じ（cite.js の searchFold・app.html の fold: NFKC・句読点と記号と空白を外す・小文字）
const HINT_TAIL_MIN = 4;
const hintFold = (s) => String(s || '').normalize('NFKC')
  .replace(/[、。「」『』（）()［］[\]【】・,.!?！？"'`~\-—…:：;；*_/\s]/g, '').toLowerCase();
const hintPieces = (s) => String(s || '').normalize('NFKC').split(/[、。，．,.!?！？\s]+/).map(hintFold).filter(Boolean);
/**
 * 答えが認識ヒントの材料だけでできているか。hint = { sample（文例）, terms（業務の言葉と辞書の語）, tail（直前の発言の尻尾） }。
 * 答えを句読点と空白で切った各片が、ヒントの単位（文例の文・言葉。畳んで2字以上）だけでつながる（区切りが無くても）か、4字以上で尻尾の一部なら材料。
 * 全部の片が材料なら真（0.15.1 ND-1 で音声入力の枝（opts.dictation と録った音の大きさ）を外した: D114・決めたこと 15。会議と復旧の形だけ）
 */
function hintEcho(text, hint) {
  const pieces = hintPieces(text);
  if (!pieces.length) return false;
  const h = hint && typeof hint === 'object' ? hint : {};
  const units = new Set([...hintPieces(h.sample), ...(Array.isArray(h.terms) ? h.terms : []).map(hintFold)].filter((u) => u.length >= 2));
  const tail = hintFold(h.tail);
  if (!units.size && !tail) return false;
  const lens = [...new Set([...units].map((u) => u.length))];
  const joins = (p) => {
    const ok = new Array(p.length + 1).fill(false);
    ok[0] = true;
    for (let i = 0; i < p.length; i++) {
      if (!ok[i]) continue;
      for (const n of lens) if (i + n <= p.length && units.has(p.slice(i, i + n))) ok[i + n] = true;
    }
    return ok[p.length];
  };
  const made = (p) => joins(p) || (p.length >= HINT_TAIL_MIN && tail.includes(p));
  return pieces.every(made);
}

// 話し声が無いときに聞いて止める（決めたこと 7〜9）。時計は会議の時計（区間の長さの和。一時停止の時間を含まない）
const QUIET_GRACE_MS = 5 * 60000;
/**
 * st = { sinceMs（話し声の無い長さの始め）, untilMs（最後に分けた区間の終わり）, askedAt（聞いた時か null）, askMin（聞いたときの分） }
 * ev = { kind: 'speech' | 'quiet' | 'keep-going', endMs }、cfg = { on, askMin } → { st, act: '' | 'ask' | 'withdraw' | 'stop' }。
 * 話し声の無い長さが askMin 分で ask、聞いた時から QUIET_GRACE_MS で stop（stop は条件が続く間は毎回返す。止めるかは呼び手が決める）
 */
function quietStep(st, ev, cfg) {
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  const s0 = st && typeof st === 'object' ? st : {};
  const next = { sinceMs: num(s0.sinceMs, 0), untilMs: num(s0.untilMs, 0), askedAt: Number.isFinite(s0.askedAt) ? s0.askedAt : null, askMin: num(s0.askMin, 0) };
  const e = ev && typeof ev === 'object' ? ev : {};
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const end = num(e.endMs, next.untilMs);
  const askMin = Number(c.askMin) > 0 ? Number(c.askMin) : 10;
  const withdraw = () => { next.askedAt = null; return { st: next, act: 'withdraw' }; };
  next.untilMs = Math.max(next.untilMs, end);
  if (e.kind === 'speech') {
    next.sinceMs = next.untilMs;
    return next.askedAt !== null ? withdraw() : { st: next, act: '' };
  }
  if (e.kind === 'keep-going') {
    next.sinceMs = Math.max(next.untilMs, end);
    return next.askedAt !== null ? withdraw() : { st: next, act: '' };
  }
  if (!c.on) return next.askedAt !== null ? withdraw() : { st: next, act: '' };
  if (next.askedAt === null) {
    if (next.untilMs - next.sinceMs < askMin * 60000) return { st: next, act: '' };
    next.askedAt = next.untilMs;
    next.askMin = askMin;
    return { st: next, act: 'ask' };
  }
  return { st: next, act: next.untilMs - next.askedAt >= QUIET_GRACE_MS ? 'stop' : '' };
}
/** 区間の終わり（atMs + durationMs）の一番遅い値。無ければ null（所要時間を切らない） */
function quietTrimEnd(segments) {
  let best = null;
  for (const s of (Array.isArray(segments) ? segments : [])) {
    if (!s || !Number.isFinite(s.atMs)) continue;
    const end = s.atMs + (Number.isFinite(s.durationMs) ? s.durationMs : 0);
    if (best === null || end > best) best = end;
  }
  return best;
}
/** 時刻の書き方（画面の fmtClock と同じ。m:ss か h:mm:ss） */
function clockText(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

// 0.11.0 V-1（決めたこと 2・6）: 画面の種類の欄の表（IPC meta:types）。並びは meetingType.VIEW_ORDER（V-5 で群は外した）、各種類にメモの型の鍵 memo
function typesForView() {
  return {
    types: mtype.listTypes().map((t) => ({ ...t, short: mtype.TYPES[t.key].short, memo: memoTypes.memoTypeOf(t.key) })),
    selectable: [...mtype.VIEW_ORDER],
  };
}

// 要約を保存するときの会議タイプ。saved: いまディスクにあるページ、used: 要約を始めたときのページ
// （meetingType は要約に使った種類）。要約の途中で利用者が種類を手で選んでいたら（saved.typeAuto === false）、
// その選択を残す。changed: 残した種類が要約に使った種類と違う（作り直しを勧める）。
// 0.11.0 P-12（R4・P19 (a)）: 選べない種類（前の版で手で選んだ一般・その他）は手で選んだ印があっても残さない（判定し直した種類で保存する）
function mergeSummaryType(saved, used) {
  if (saved && saved.typeAuto === false && mtype.isSelectable(saved.meetingType)) {
    return { meetingType: saved.meetingType, typeAuto: false, changed: saved.meetingType !== used.meetingType };
  }
  return { meetingType: used.meetingType, typeAuto: used.typeAuto, changed: false };
}

// Claude Code（claude -p）の標準入力に渡す文（第1c回 OL5・F9）。手元の LLM の1回で要約する頼みの文（main.js の
// generateMinutes）と1文字も違わない形にする（片方だけ直すと、要約タイプの見出しが道によって変わる）。
// memoText は呼ぶ側が trim し MEMO_MAX で切ったもの、template は doRunSummary が memoTypes.buildTemplate で1回作った文字（dropTemplateEcho に渡すのと同じ文字）。
// 同じことは stage1c.lib.test.js が main.js の文字から確かめる
// 0.11.0 M-2（決めたこと 16。持ち主の試作の「メモ・文字起こし・要約の3つの入れ物」）: メモと文字起こしの行の頭の「【」の前に全角の空白を入れる
// （memoTypes.fenceLines）。議事録の文に「【会議の文字起こし】」や構成の指示を書かれても、頼みの文の境を偽れない
// 0.20.0 IM-5（計画 docs/plans/2026-12-02-200.md の決めたこと 8・AQ200-12・F294）: 要約に渡すメモの画像。メモのヒント（平文の trim の頭 limit 字）に
// 印の行（「［画像 n］」）がまるごと入る画像だけを、memoDoc の行の位置で数えて選ぶ（字の検索で探さない: 使う人が打った「［画像 1］」に当たらない）。max 枚まで。
// 平文が memoDoc から作った物と食い違えば（前の版で字だけを直したなど）渡さない → [{ n, media }]（n は印の番号）
function summaryImages(doc, memo, { limit, max = 10 } = {}) {
  if (!Array.isArray(doc)) return [];
  const MD = require('./memoDoc');
  const BT = require('./blockTree');
  const full = MD.memoPlain(doc);
  if (full !== String(memo || '')) return [];
  const lead = full.length - full.trimStart().length;
  const out = [];
  let n = 0;
  for (const b of BT.flattenBlocks(doc)) {
    if (!b || b.type !== 'image') continue;
    n += 1;
    if (out.length >= max) break;
    const end = MD.memoPlain(cutAfterRow(doc, b.id)).replace(/\n$/, '').length - lead;   // その画像の行の終わりの位置（行の順で数える）
    if (end > limit) break;
    out.push({ n, media: b.media });
  }
  return out;
}
// 行の順（子の中も）でその行までを残した写し（その行の子は外す）
function cutAfterRow(doc, id) {
  let done = false;
  const go = (rows) => {
    const out = [];
    for (const b of rows) {
      if (done) break;
      const c = { ...b };
      delete c.children;
      out.push(c);
      if (b.id === id) { done = true; break; }
      if (Array.isArray(b.children) && b.children.length) { const kids = go(b.children); if (kids.length) c.children = kids; }
    }
    return out;
  };
  return go(Array.isArray(doc) ? doc : []);
}

// more は書式の後ろに足す文（商談の「聞くこと」と題名。template に混ぜると、項目と同じ文の要点が写しとして落ちる）。who は頭に足す出席者の文（attendees.promptText）
function buildClaudeInput({ memoText, plain, template, more = '', who = '' }) {
  const memo = memoTypes.fenceLines(memoText);
  const memoBlock = memo ? `【会議メモ・アジェンダ（要約のヒント）】\n${memo}\n\n` : '';
  return `${who}${memoBlock}【会議の文字起こし】\n${memoTypes.fenceLines(plain)}\n\n上記から、次の構成のMarkdown議事録を作成してください。見出しはこの通りに使い、本文だけを出力してください。\n\n${template}${more}`;
}

// ページのプロパティの行に出す経路（第1c回 OL6）。route はページの route（main の maybeFinalizeMeeting・doRunSummary が書く）、
// providerLabel はその文字起こしの送り先の表示の名前。画面は mainlib を読めないので、main が page:get の返事に添える。
// 文字起こしは区間の数（クラウドと PC）、要約は1回ごとの経路。形の違う欄は出さない（古いページ・壊れたページは []）
// 0.18.1 PF-6（計画 docs/plans/2026-11-25-181.md の決めたこと 10・AQ181-10〜AQ181-12）: PC の中で文字起こし・要約した分は「オフライン」と呼ぶ（前は「PC」。保存の形 route.stt.local・summary.by は同じ）
// 0.22.2 字の点検（AQ2212-13「🤖は使わないで。おすすめの案で。」→「絵文字は使わないで。」・AQ2212-15「この欄の絵文字を全部外す（おすすめ）」）: どの行にも絵文字を付けない
function routeLabel(route, providerLabel) {
  const out = [];
  if (!route || typeof route !== 'object') return out;
  const n = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
  const stt = route.stt;
  if (stt && typeof stt === 'object') {
    const cloud = n(stt.cloud), local = n(stt.local);
    if (cloud) out.push(`文字起こし: クラウド（${String(providerLabel || stt.provider || '')}）${cloud}${local ? `・オフライン ${local}` : ''}`);
    else if (local) out.push('文字起こし: オフライン');
  }
  const by = route.summary && typeof route.summary === 'object' ? route.summary.by : '';
  if (by === 'claude-code') out.push('要約: Claude');
  else if (by === 'codex') out.push('要約: ChatGPT');   // 0.22.0 CX-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4）: Codex で作った要約
  else if (by === 'local') out.push('要約: オフライン');
  else if (by === 'claude') out.push('要約: AI（書き戻し）');   // 0.18.0 CS-2（決めたこと 19）: Claude デスクトップが書き戻した要約（mcp.writeSummary）。0.22.2 Task A（AQ2212-7）: ChatGPT も同じ口で書くので「AI」（値 by は claude のまま）
  return out;
}

// 担当・期限の裏付けに使うメモ。要約タイプを選んだときに入るアジェンダの雛形（types[].agenda）の行は除く。
// 雛形は利用者の発言でもメモでもなく、「次回までのアクション」などが作り話の期限を通してしまう
function memoEvidence(memo, types) {
  const preset = new Set((types || []).flatMap((t) => String(t.agenda || '').split('\n').map((l) => l.trim()).filter(Boolean)));
  return String(memo || '').split('\n').filter((l) => !preset.has(l.trim())).join('\n');
}

// ---------------------------------------------------------------- 取り込んだエンジンの切り替え（第0b回 Task 14）
// main は取り込みの係（engine-install.makeRunner）が組をそろえるたびに、候補（engine-install.managedCandidates の
// { whisper }。Cand は { current, shas, dir, exe, model, vad?, … }）を照らしてから切り替える。ここはその判断だけ。
// 0.10.0 LS-3（D59）で要約の組（sum）を外した
const MANAGED_GROUPS = ['whisper'];
const shasKey = (c) => (c && Array.isArray(c.shas) ? c.shas.map((s) => String(s).toLowerCase()).join(',') : '');
const sameSha256 = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// 2 つの組の並びが、SHA-256 の並びで同じか（ファイルを読まない安い比べ）。組が無いどうしは同じ。groups で見る組を絞れる
function sameShas(a, b, groups = MANAGED_GROUPS) {
  return groups.every((g) => shasKey(a && a[g]) === shasKey(b && b[g]));
}

// 照らしの結果（engine-install.verifyCandidates の { whisper, bad }）に、前の組を使い続ける組を足す（RF13）
// → { whisper, bad, kept: [組の名前] }。新しい候補（cands[g]）が照らしで合わず、照らし済みの前の組（prev[g]）が
// 別の並びなら、前の組を使い続ける（新しい組は取り直す）。同じ並びの組（触られた・取り直した組）・前の組が無い組・
// 候補が無くなった組は、照らしの結果のまま（合わなければ null。RF3）
function keepPrevious(cands, prev, checked) {
  const out = { whisper: null, bad: (checked && Array.isArray(checked.bad)) ? checked.bad : [], kept: [] };
  for (const g of MANAGED_GROUPS) {
    if (checked && checked[g]) out[g] = checked[g];
    else if (cands && cands[g] && prev && prev[g] && !sameShas(cands, prev, [g])) { out[g] = prev[g]; out.kept.push(g); }
  }
  return out;
}

// 1 つの候補（Cand か null）の SHA-256 の並びと、exe・DLL・モデル・VAD の大きさと更新時刻（ファイルは読まない）→ 文字列。
// 照らした後に取り直されたか触られたかを、読まずに見分ける（照らしで合わなかった組を、変わるまで照らし直さない）。
// 無いファイルも印にする。statFn は fs.statSync の形
function candStamp(c, statFn) {
  if (!c) return '-';
  const files = [...(c.checkFiles || []).map((f) => f.file), ...(c.models || []).map((m) => m.file)];
  return [shasKey(c), ...files.map((f) => {
    try { const st = statFn(f); return `${f}|${st.size}|${st.mtimeMs}`; } catch (_) { return `${f}|-`; }
  })].join('\n');
}

// 照らしで合わなかった項目の id（ピンの id。係の start({ repair }) に渡す）を、ピンの順で。groups は取り直す組。
//  bad の file が候補のモデルなら role 'model'、VAD なら role 'vad'、ほか（exe と DLL）はその組の zip の項目。
//  今のピンに無い項目（前の組だけのもの）は係が取れないので入れない。どのファイルか分からない組（照らしが例外で
//  終わった）は、その組の今のピンの項目を全部（係が照らし直して、違うものだけ取る）
function repairIdsOf(manifest, cands, bad, groups) {
  const ids = new Set();
  for (const g of groups || []) {
    const c = cands && cands[g];
    if (!c) continue;
    const pinned = manifest.items.filter((i) => i.group === g && (c.shas || []).some((s) => sameSha256(s, i.sha256)));
    const mine = (bad || []).filter((b) => b && b.group === g);
    if (!mine.length) { for (const i of pinned) ids.add(i.id); continue; }
    for (const b of mine) {
      const role = b.file === c.model ? 'model' : (c.vad && b.file === c.vad ? 'vad' : null);
      const it = pinned.find((i) => (role ? i.kind !== 'zip' && i.role === role : i.kind === 'zip'));
      if (it) ids.add(it.id);
    }
  }
  return manifest.items.filter((i) => ids.has(i.id)).map((i) => i.id);
}

// p が、使っている組（Cand の並び）のフォルダの中か、そのファイルか、それらを中に持つフォルダか（片付けで消さない。RF8）。
// Windows は大文字と小文字を区別しないので小文字で比べる（ほかの OS では、消さない側に倒れるだけ）。pathMod は path か path.win32
function pathUsedBy(p, cands, pathMod = path) {
  if (!p) return false;
  const norm = (x) => pathMod.resolve(String(x)).toLowerCase();
  const under = (a, b) => a === b || a.startsWith(b.endsWith(pathMod.sep) ? b : b + pathMod.sep);
  const t = norm(p);
  return (cands || []).some((c) => c && [c.dir, c.exe, c.model, c.vad].filter(Boolean).some((f) => {
    const u = norm(f);
    return under(t, u) || under(u, t);
  }));
}

// 取り込み中の「あと約 N 分」（未設定の文に足す）。取り込みの写し s（engine-install.statusOf の形）の、組の残りのバイトと
// 今の速さから、分（切り上げ・1 分から）。速さがまだ分からない（始めたばかり・待っている・記録中で止めている）か、
// 組の残りが 0 なら null（分は出さない）
function fetchMinutesLeft(s, group) {
  const items = s && Array.isArray(s.items) ? s.items.filter((i) => i && i.group === group) : [];
  const left = items.reduce((a, i) => a + Math.max(0, (Number(i.size) || 0) - (Number(i.done) || 0)), 0);
  const bps = Number(s && s.bytesPerSec);
  if (!left || !(bps > 0)) return null;
  return Math.max(1, Math.ceil(left / bps / 60));
}

// ---------------------------------------------------------------- 0.22.0 AUDIT A2-1（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: エンジンの合い言葉の道
// PC の中の文字起こしのエンジン（whisper-server）は、どの Web ページからでも頼みを受ける（元の whisper.cpp は Access-Control-Allow-Origin: * で、
// 別のモデルを読ませる /load は読めないと止まる）。起こすたびに新しい合い言葉の道（--request-path）を付け、NaTsu の頼みだけがその道を知る。
// 道は暗号の乱数 16 バイトの 16 進（「/」で始める）。whisper-server の httplib は道を正規表現として読むので、英数字だけにする。記録と設定には書かない
const ENGINE_PATH_RE = /^\/[0-9a-f]{32}$/;
function enginePathSecret(rand = crypto.randomBytes) { return `/${rand(16).toString('hex')}`; }

// ---------------------------------------------------------------- 0.22.0 AUDIT A2-3・A3-6: 当ててよい更新
// 更新の確かめ（updater.check）の答えから、当ててよい更新（住所・SHA-256・版）を取り出す。新しい版があり、入れ直しでもテスト用の取得先でもなく、
// zip の住所が https で、SHA-256（64 桁の 16 進）と版があるときだけ。ほかは null（当てない）。main は最後に確かめた答えのこの値だけで当てる（画面から来た値は使わない）
function updateOfferOf(r) {
  if (!r || typeof r !== 'object' || r.ok !== true || r.update !== true || r.reinstall || r.test) return null;
  const url = typeof r.url === 'string' ? r.url : '';
  const sha = typeof r.sha256 === 'string' ? r.sha256.trim().toLowerCase() : '';
  let https = false;
  try { const u = new URL(url); https = u.protocol === 'https:' && Boolean(u.hostname); } catch (_) { https = false; }
  if (!https || !/^[0-9a-f]{64}$/.test(sha)) return null;
  if (typeof r.version !== 'string' || !r.version) return null;
  return { url, sha256: sha, version: r.version };
}

// ---------------------------------------------------------------- main の外向きの通信（RF2）
// Node の fetch は Windows のプロキシ・PAC・証明書のストアを使わない。会社のプロキシと SSL の
// 検査の下では通らないので、外への通信は Electron の net（net.request／net.fetch）で行う。
// main のグローバル fetch は、127.0.0.1 のエンジンへの呼び出しだけに使う（main.js が起動の最初に包む）。
function isLoopbackUrl(u) {
  let p;
  try { p = new URL(u); } catch { return false; }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') return false;
  return p.hostname === '127.0.0.1' || p.hostname === 'localhost' || p.hostname === '[::1]';
}
// 読めない URL（ポートが 99999 など）は、そのまま元の fetch に渡す。元の fetch が TypeError
// （Failed to parse URL …）を投げ、ensureEngineReady の「接続先（ポート設定）が不正です」が今までどおり働く
function loopbackOnlyFetch(f) {
  return async (input, init) => {
    const u = typeof input === 'string' ? input : (input && input.url) || String(input);
    try { new URL(u); } catch { return f(input, init); }
    if (!isLoopbackUrl(u)) throw new Error(`外への通信は Electron の net を使ってください（${u}）`);
    return f(input, init);
  };
}

// 新しい会議の下書きの名前（第1a回 JS9・F7）。draft.json が無ければ draft.json。あれば（前の起動で読めなかった古い控え）
// park() で脇へ退けてから draft.json。退けられなければ draft-<開始時刻>.json に書き、古い控えを決して上書きしない。
// park は { ok } を返す（投げても退けられなかったとみなす）
function chooseDraftName({ existing, startedAt, park }) {
  if (!Array.isArray(existing) || !existing.includes('draft.json')) return 'draft.json';
  let r = null;
  try { r = typeof park === 'function' ? park() : null; } catch (_) { r = null; }
  return r && r.ok ? 'draft.json' : `draft-${startedAt}.json`;
}

// 記録（engine.log）に書く失敗の理由（第1a回の決まり「記録にはファイルの名前（パスの最後だけ）だけ」）。
// 符号のあるエラー（fs の EACCES など）は符号だけ（fs のエラーの文はパス全体を含む）。ほかは文の中のパスを最後の部分だけにする。
// URL（http://…）は区切りの前が「:」なので変えない
// ログインの IPC の文（第1d回 A-2。A-11 で AR4〜AR7 を足し、A-12 で前の自前のログイン（確認コード）の文 R2〜R10・R17 を消した。
// 計画 docs/plans/2026-10-19-1d.md「作り替え」の「画面と知らせの文」の AR4〜AR7・R12〜R16）。
// code: ログインの窓の符号・通信の符号・main の符号（store・logout）。o.host は中継（か Cloudflare のログイン）のホスト。
// 知らない符号（中継の形でない答え server・約束の形でない答え bad-reply・not-ready・前の確認コードの符号など）は R15（管理者へ）。符号の文字は文に入れない
const ACCOUNT_TEXT = {
  logout: () => 'ログアウトしました。これからは、PC の中（ローカル AI）で文字起こしします（ローカル AI を取り込んでいない PC は音声を残し、ログインすると文字起こしします）。',
  offline: () => '文字起こしの中継につながりませんでした。インターネットにつながっているかを確かめてください。',
  cert: (o) => `文字起こしの中継につながりません（会社の通信の検査で止められている可能性があります）。続くときは情報システムに ${o.host} への通信の許可を頼んでください。`,
  'not-ready': () => '文字起こしの中継の準備ができていません。管理者に知らせてください。',
  store: () => 'この PC ではログインの情報をしまえません（暗号にする仕組みが使えません）。管理者に知らせてください。',
  // 第1d回 A-11（Cloudflare Access のログインの窓。計画「作り替え」の「画面と知らせの文」の AR4〜AR7）
  'login-ok': () => 'ログインしました。インターネットにつながっているときは、クラウドで文字起こしします。',
  cancel: () => 'ログインの窓を閉じたため、ログインしていません。もう一度［ログイン］を押してください。',
  login: () => 'ログインを確かめられませんでした。もう一度［ログイン］を押してください。',
  denied: () => 'このメールアドレスでは文字起こしの中継を使えません。管理者に知らせてください。',
};
const ACCOUNT_ALIAS = { net: 'offline', timeout: 'offline', proxy: 'cert', 'no-cookie': 'login' };
function accountMessage(code, o = {}) {
  const c = Object.hasOwn(ACCOUNT_ALIAS, code) ? ACCOUNT_ALIAS[code] : code;
  return (Object.hasOwn(ACCOUNT_TEXT, c) ? ACCOUNT_TEXT[c] : ACCOUNT_TEXT['not-ready'])(o || {});
}

const LOG_PATH_RE = /(^|[\s'"`(（「])(?:[A-Za-z]:[\\/]|\\\\|\/)(?:[^\s'"`\\/]+[\\/])+([^\s'"`\\/]*)/g;
function logReason(e) {
  if (e && typeof e.code === 'string' && e.code) return e.code;
  const msg = (e && typeof e === 'object') ? e.message : e;
  if (!msg) return '不明なエラー';
  return logPaths(msg);
}
// 0.22.0 AUDIT A6-11（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: 記録の1行の中のフォルダの場所を、名前の最後だけにする
// （C:\Users\<名前>\… → …\<最後の名前>。記録は Teams に渡されうるので、Windows の利用者名を書かない: 1a 回の「記録には値や本文を書かない」）
function logPaths(text) {
  return String(text ?? '').replace(LOG_PATH_RE, '$1…$2');
}

// ---------------------------------------------------------------- 録音バーの置き場所（0.9.0 O-1・設計書 D25・RP1〜RP3）
// 8つの置き場所（settings.js の PILL_SLOTS と同じ並び。同じ距離のときはこの順で前）。左右の中央だけ縦の形
const PANEL_SLOTS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
// ピルの端と画面の作業領域の端の間（0.8.0 の録音バーと同じ 12px）
const PANEL_EDGE = 12;
// 形ごとのピルの初めの大きさ（CSS の px。録音バーの画面がまだ大きさを送っていないときと、置き場所の中心を決めるとき）
const PANEL_FIRST = { h: { w: 240, h: 40 }, v: { w: 40, h: 240 } };
// → 'v'（middle-left・middle-right）か 'h'
function slotForm(slot) { return slot === 'middle-left' || slot === 'middle-right' ? 'v' : 'h'; }
// 置き場所に size（{ w, h }）のピルを、作業領域の端から edge の所に置いた四角の左上（DIP。丸めない）
function slotOrigin(slot, size, wa, edge) {
  const x = slot.endsWith('left') ? wa.x + edge : slot.endsWith('right') ? wa.x + wa.width - edge - size.w : wa.x + (wa.width - size.w) / 2;
  const y = slot.startsWith('top') ? wa.y + edge : slot.startsWith('bottom') ? wa.y + wa.height - edge - size.h : wa.y + (wa.height - size.h) / 2;
  return { x, y };
}
// 点（ドラッグを離した窓の中心・前の版の位置）に一番近い置き場所の名前。距離は、作業領域の各置き場所にその形の初めの大きさ
// （PANEL_FIRST）のピルを置いた中心との距離。同じ距離なら PANEL_SLOTS の順で前（RP2・F12）
function nearestSlot(pt, workArea) {
  let best = PANEL_SLOTS[0];
  let bestD = Infinity;
  for (const slot of PANEL_SLOTS) {
    const size = PANEL_FIRST[slotForm(slot)];
    const o = slotOrigin(slot, size, workArea, PANEL_EDGE);
    const d = (o.x + size.w / 2 - pt.x) ** 2 + (o.y + size.h / 2 - pt.y) ** 2;
    if (d < bestD) { best = slot; bestD = d; }
  }
  return best;
}
// ---------------------------------------------------------------- 録音バーの窓の大きさ（0.9.0 O-2・設計書 D25・RP3・RP4・F11）
// ピルの周りの余白（拡大率 125% などで DIP を画面の点に丸めたときの1点のずれと、縦の形の × を飲み込む）と、窓の最大
const PANEL_PAD = 8;
const PANEL_MAX = { width: 560, height: 360 };
// ドラッグの止まり（最後の move から）。moved の来ない Linux だけがこれで吸い付く（snapsOnQuiet）
const PANEL_QUIET_MS = 300;
// → 録音バーの窓の { x, y, width, height }（どれも整数の DIP）。size はピルの大きさ（CSS の px。録音バーの画面が測って送る）で、
// 有限の正の数でなければ形の初めの大きさ（PANEL_FIRST）。窓はピルの大きさを切り上げて周りに PANEL_PAD を足した大きさ（PANEL_MAX まで）。
// ピルは窓の真ん中に描かれるので、窓の端を作業領域の端から PANEL_EDGE − PANEL_PAD の所に置くと、ピルの端は PANEL_EDGE の所に来る
// （右の置き場所は右の端、下の置き場所は下の端を保つ。真ん中は真ん中）。窓は作業領域の中に収める。窓の大きさを決めるのはここだけ
function panelBounds({ slot, size, workArea }) {
  const okSize = size && Number.isFinite(size.w) && Number.isFinite(size.h) && size.w > 0 && size.h > 0;
  const s = okSize ? size : PANEL_FIRST[slotForm(slot)];
  const width = Math.min(PANEL_MAX.width, Math.ceil(s.w) + 2 * PANEL_PAD);
  const height = Math.min(PANEL_MAX.height, Math.ceil(s.h) + 2 * PANEL_PAD);
  const o = slotOrigin(slot, { w: width, h: height }, workArea, PANEL_EDGE - PANEL_PAD);
  const x = Math.max(workArea.x, Math.min(Math.round(o.x), workArea.x + workArea.width - width));
  const y = Math.max(workArea.y, Math.min(Math.round(o.y), workArea.y + workArea.height - height));
  return { x, y, width, height };
}
// ドラッグの止まり（PANEL_QUIET_MS）で吸い付く OS か。Windows・macOS は OS のドラッグの終わりに moved が来るのでそれを待つ
// （Windows で止まりを使うと、ドラッグの途中で手を止めただけで吸い付いて OS のドラッグと取り合う: F18）
function snapsOnQuiet(platform) { return platform === 'linux'; }
// ---------------------------------------------------------------- 録音バーのボタンの名前のキー（0.9.0 O-3・設計書 D25・RP7）
// Electron のキーの書き方（Control+Shift+Space）を画面の書き方（Ctrl+Shift+Space）に直す。渡すのは実際に登録しているキー（activeHotkeys）。
// 文字でない・空なら ''（名前にキーを付けない）
function keyLabel(accel) {
  if (typeof accel !== 'string' || !accel.trim()) return '';
  const MAP = { control: 'Ctrl', ctrl: 'Ctrl', commandorcontrol: 'Ctrl', cmdorctrl: 'Ctrl', super: 'Win', meta: 'Win' };
  return accel.split('+').map((k) => MAP[k.trim().toLowerCase()] || k.trim()).join('+');
}

// ---------------------------------------------------------------- ヘルプセンターの記事（0.9.2 I-1。ヘルプの計画の H-12）
// 画面は記事の名前（help/site.json の「<分類>/<記事>」）だけを渡し、main がこの一覧で照らして道を作る（住所は main.js の HELP_URL だけ）。
// 一覧は help/site.json の分類の articles と同じ並び（test/help-app.test.js が照らす。記事を足したらここも直す）。
// 一覧にちょうどある文字だけ「<記事>/」を返し、ほか（文字でない・空・住所・../・#・前後の空白・大文字）は ''（ヘルプのホーム）
const HELP_ARTICLES = Object.freeze([
  'start/overview', 'start/getting-started', 'start/what-natsu-does', 'start/install-update', 'start/login', 'start/claude-code', 'start/claude-mcp', 'start/tester-guide',
  'record/start-stop', 'record/pause', 'record/pc-only', 'record/status-line', 'record/meeting-detect', 'record/harassment-check',
  'summary/how-summaries', 'summary/summary-types', 'summary/meeting-quality', 'summary/citations', 'summary/edit-summary',
  'dictation/dictation',
  'find/search', 'find/page-tree', 'find/database', 'find/minutes-db', 'find/tasks', 'find/page-look', 'find/delete-and-backups',
  'settings/appearance', 'settings/account', 'settings/offline', 'settings/hotkeys',
  'trouble/banners', 'trouble/login-trouble', 'trouble/transcription-stops', 'trouble/slow-pc', 'trouble/claude-summary-fails',
  'admin/stop-person', 'admin/seats', 'admin/relay-limits',
]);
function helpPath(article) {
  return typeof article === 'string' && HELP_ARTICLES.includes(article) ? `${article}/` : '';
}

// ---------------------------------------------------------------- 会議の検出（0.9.3 M-1。計画 docs/plans/2026-10-22-093.md の決めたこと 1〜6・8）
// 見るのは Windows の「録音のセッション」（どのプロセスがマイクで録っているか。Core Audio。0.22.3）だけ。それを読む型を作れない PC では、前からの
// 「マイクを使っているアプリ」の記録（Capability Access Manager。［設定］→［プライバシーとセキュリティ］→［マイク］の「最近のアクティビティ」と同じ記録）。音は聞かない・窓の題名を読まない・何も外へ送らない。
// 会議のアプリの一覧（凍らせる）。exe は実行ファイルの名前（パスの最後）の小文字、pkg はストアのアプリのパッケージファミリー名、
// proc は古い値を除くときに見るプロセスの名前（.exe を外した形）。持ち主の実機の記録（2026-10-22。新しい Teams はパッケージ・Zoom は
// 「Zoom Meetings」と出るが記録のキーはパスの最後が Zoom.exe）に合わせた。会議のアプリでないもの（ほかのメモ取りの道具）と NaTsu 自身は入れない
const MEET_APPS = Object.freeze([
  { id: 'teams', label: 'Teams', exe: ['ms-teams.exe', 'teams.exe'], pkg: ['MSTeams_8wekyb3d8bbwe'], proc: ['ms-teams', 'teams'] },
  { id: 'zoom', label: 'Zoom', exe: ['zoom.exe'], pkg: [], proc: ['zoom'] },
  { id: 'webex', label: 'Webex', exe: ['webex.exe', 'ciscocollabhost.exe', 'atmgr.exe'], pkg: [], proc: ['webex', 'ciscocollabhost', 'atmgr'] },
  { id: 'slack', label: 'Slack', exe: ['slack.exe'], pkg: [], proc: ['slack'] },
  { id: 'chrome', label: 'Chrome（ブラウザ）', exe: ['chrome.exe'], pkg: [], proc: ['chrome'] },
  { id: 'edge', label: 'Edge（ブラウザ）', exe: ['msedge.exe'], pkg: [], proc: ['msedge'] },
  { id: 'firefox', label: 'Firefox（ブラウザ）', exe: ['firefox.exe'], pkg: [], proc: ['firefox'] },
].map((a) => Object.freeze({ ...a, exe: Object.freeze(a.exe), pkg: Object.freeze(a.pkg), proc: Object.freeze(a.proc) })));
const MEET_BY_ID = new Map(MEET_APPS.map((a) => [a.id, a]));
const MIC_ROOT = 'Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';
const psq = (v) => `'${String(v).replace(/'/g, "''")}'`;
// 0.22.3（計画 docs/plans/2026-12-21-meetdetect.md の決めたこと 1）: 録音のセッション（Core Audio）を読む小さな C# の型。有効な録音の機器ごとにセッションを
// 列挙し、「<プロセス ID> <状態>」（状態は 1 が Active）を返すだけ（音は聞かない。Active に絞る・アプリに当てるのは PowerShell）。PowerShell 5.1 の
// Add-Type で作るので C# 5 までの書き方にし、警告も出さない（警告は誤りとして扱われる）。COM の口は使う所までを並びの順に書く（順が番号になる）
const MIC_AUDIO_CS = [
  'using System;',
  'using System.Collections.Generic;',
  'using System.Runtime.InteropServices;',
  '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class NtMicDevs { }',
  '[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection list); }',
  '[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice dev); }',
  '[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }',
  '[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IAudioSessionManager2 { [PreserveSig] int NoControl(); [PreserveSig] int NoVolume(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator list); }',
  '[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }',
  '[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IAudioSessionControl2 {',
  '  [PreserveSig] int GetState(out int state);',
  '  [PreserveSig] int No1(); [PreserveSig] int No2(); [PreserveSig] int No3(); [PreserveSig] int No4(); [PreserveSig] int No5();',
  '  [PreserveSig] int No6(); [PreserveSig] int No7(); [PreserveSig] int No8(); [PreserveSig] int No9(); [PreserveSig] int No10();',
  '  [PreserveSig] int GetProcessId(out uint pid);',
  '}',
  'public static class NtMicUse {',
  '  static void Ok(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }',
  '  static void Free(object o) { if (o != null) Marshal.ReleaseComObject(o); }',
  '  public static string[] Read() {',
  '    List<string> found = new List<string>();',
  '    object devs = new NtMicDevs(); IMMDeviceCollection list = null;',
  '    try {',
  '      Ok(((IMMDeviceEnumerator)devs).EnumAudioEndpoints(1, 1, out list));',   // eCapture・DEVICE_STATE_ACTIVE
  '      int n; Ok(list.GetCount(out n));',
  '      for (int i = 0; i < n; i++) {',
  '        IMMDevice dev = null; object man = null; IAudioSessionEnumerator ses = null;',
  '        try {',
  '          Ok(list.Item(i, out dev));',
  '          Guid iid = typeof(IAudioSessionManager2).GUID;',
  '          Ok(dev.Activate(ref iid, 23, IntPtr.Zero, out man));',
  '          Ok(((IAudioSessionManager2)man).GetSessionEnumerator(out ses));',
  '          int m; Ok(ses.GetCount(out m));',
  '          for (int j = 0; j < m; j++) {',
  '            object s = null;',
  '            try {',
  '              Ok(ses.GetSession(j, out s));',
  '              IAudioSessionControl2 c = (IAudioSessionControl2)s;',
  '              int state; uint pid;',
  '              Ok(c.GetState(out state));',
  '              if (c.GetProcessId(out pid) != 0) continue;',
  '              found.Add(pid + " " + state);',
  '            } finally { Free(s); }',
  '          }',
  '        } finally { Free(ses); Free(man); Free(dev); }',
  '      }',
  '    } finally { Free(list); Free(devs); }',
  '    return found.ToArray();',
  '  }',
  '}',
].join('\n');
/**
 * 見張りの常駐の PowerShell（-NoProfile -NonInteractive で起こす）の中身。everyMs ごとに「今マイクを使っている会議のアプリ」を1行書く。
 * 読むもの（0.22.3。計画 docs/plans/2026-12-21-meetdetect.md の決めたこと 1〜5）: 録音のセッション（MIC_AUDIO_CS）。Active のセッションのプロセスの名前を
 * proc に当て、どれか1つでも Active なら使っている。start は Active になった最初の読みの時刻（見張りのメモリだけに覚え、Inactive の読みで忘れる）。
 * 型を作れない PC だけ「err audio」を1回書いて、前からの記録（下）を読む。型が作れたら前からの記録は読まない（Windows の更新で書かれなくなり、凍った値が残る）。
 * 前からの記録: HKCU の root の下（パッケージのキーと NonPackaged の下のキー）で、LastUsedTimeStop が 0 で LastUsedTimeStart が 0 でない（どちらも QWORD）
 * もの。self（NaTsu の実行ファイルのパス。キーの名前の形 \ → # にして小文字で比べる）を除き、proc のプロセスが今あるものだけ残す。
 * 読むたびに「mic <id>:<start>,…」（無ければ「mic -」）を1行書く（0.9.4 D-1）。読めない・例外は「err read」「err proc」。パス・一覧に無い名前・
 * 題名は書かない。parent（NaTsu の main の pid）が居なくなったら自分で終わる。timing なら読みごとに「t <ミリ秒>」（Windows の CI のテストだけ）。
 * audio: false は前からの記録だけ。fakeAudio はテストだけの口: ファイルのパス（行は「<pid> <状態>」。「throw」の行は列挙の例外）か 'fail'（型を作れない）
 */
function micWatchScript({ root = MIC_ROOT, self = '', apps = MEET_APPS, everyMs = 2000, parent = 0, timing = false, audio = true, fakeAudio = null } = {}) {
  const selfKey = String(self || '').replace(/\\/g, '#').toLowerCase();
  const exeMap = apps.flatMap((a) => a.exe.map((e) => `${psq(e)} = ${psq(a.id)}`)).join('; ');
  const pkgMap = apps.flatMap((a) => a.pkg.map((k) => `${psq(k.toLowerCase())} = ${psq(a.id)}`)).join('; ');
  const procMap = apps.map((a) => `${psq(a.id)} = @(${a.proc.map(psq).join(', ')})`).join('; ');
  const order = apps.map((a) => psq(a.id)).join(', ');
  const every = Math.max(200, Math.floor(Number(everyMs)) || 2000);
  const ppid = Math.max(0, Math.floor(Number(parent)) || 0);
  const real = audio && !fakeAudio;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$root = ${psq(root)}`,
    `$self = ${psq(selfKey)}`,
    `$exeMap = @{ ${exeMap} }`,
    `$pkgMap = @{ ${pkgMap} }`,
    `$procMap = @{ ${procMap} }`,
    `$order = @(${order})`,
    // 0.9.4 D-1: 読むたびに書く（前と同じ行も書く）。判断（nudgeStep）は同じ使いを2回読んでから出すので、変わったときだけ書くと会議のアプリだけが
    // マイクを使い続けるときに2回目が来ず、パネルが出なかった（持ち主の engine.log で確かめた）
    'function Say($t) { [Console]::Out.WriteLine($t); [Console]::Out.Flush() }',
    ...(audio ? [
      '$audio = $false',
      '$starts = @{}',
      '$nameMap = @{}',
      'foreach ($id in $order) { foreach ($n in $procMap[$id]) { $nameMap[$n] = $id } }',
      ...(real ? [`$cs = ${psq(MIC_AUDIO_CS)}`, 'function Get-Audio { [NtMicUse]::Read() }'] : []),
      ...(!real && fakeAudio !== 'fail' ? [`function Get-Audio { foreach ($l in [System.IO.File]::ReadAllLines(${psq(fakeAudio)})) { if ($l -eq 'throw') { throw 'fake' } elseif ($l) { $l } } }`] : []),
      `try { ${real ? 'Add-Type -TypeDefinition $cs' : fakeAudio === 'fail' ? "throw 'fake'" : '$null = 0'}; $audio = $true } catch { Say 'err audio' }`,
    ] : []),
    'function Get-Use($k) {',
    '  try {',
    "    if ($k.GetValueKind('LastUsedTimeStart') -ne [Microsoft.Win32.RegistryValueKind]::QWord) { return $null }",
    "    if ($k.GetValueKind('LastUsedTimeStop') -ne [Microsoft.Win32.RegistryValueKind]::QWord) { return $null }",
    "    $a = [int64]$k.GetValue('LastUsedTimeStart'); $b = [int64]$k.GetValue('LastUsedTimeStop')",
    '    if ($b -eq 0 -and $a -ne 0) { return $a }',
    '  } catch { }',
    '  return $null',
    '}',
    'function Add-Use($found, $id, $k) { $u = Get-Use $k; if ($u -ne $null) { if (-not $found.ContainsKey($id) -or $found[$id] -lt $u) { $found[$id] = $u } } }',
    'while ($true) {',
    ...(ppid ? [`  try { [void][System.Diagnostics.Process]::GetProcessById(${ppid}) } catch { exit 0 }`] : []),
    ...(timing ? ['  $sw = [System.Diagnostics.Stopwatch]::StartNew()'] : []),
    '  $found = @{}',
    '  $bad = $false',
    ...(audio ? [
      '  if ($audio) {',
      '    try {',
      '      $act = @{}',
      '      foreach ($line in @(Get-Audio)) {',
      "        $p = $line.Split(' ')",
      "        if ($p[1] -ne '1' -or $p[0] -eq '0') { continue }",
      // 名前を引く間に終わっていたプロセスは、そのセッションだけ飛ばす（err read にしない）
      '        try { $pr = [System.Diagnostics.Process]::GetProcessById([int]$p[0]); $n = $pr.ProcessName.ToLowerInvariant(); $pr.Dispose() } catch { continue }',
      '        if ($nameMap.ContainsKey($n)) { $act[$nameMap[$n]] = $true }',
      '      }',
      '      foreach ($id in $order) {',
      '        if (-not $act.ContainsKey($id)) { $starts.Remove($id); continue }',
      '        if (-not $starts.ContainsKey($id)) { $starts[$id] = [DateTime]::UtcNow.ToFileTimeUtc() }',
      '        $found[$id] = $starts[$id]',
      '      }',
      "    } catch { $bad = $true; Say 'err read' }",
      '  }',
      '  if (-not $audio) {',
    ] : []),
    '  try {',
    '    $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($root)',
    '    if ($k -ne $null) {',
    '      foreach ($n in $k.GetSubKeyNames()) {',
    "        if ($n -eq 'NonPackaged') {",
    '          $np = $k.OpenSubKey($n)',
    '          if ($np -eq $null) { continue }',
    '          foreach ($m in $np.GetSubKeyNames()) {',
    '            $low = $m.ToLowerInvariant()',
    '            if ($low -eq $self) { continue }',
    "            $leaf = $low.Substring($low.LastIndexOf('#') + 1)",
    '            if (-not $exeMap.ContainsKey($leaf)) { continue }',
    '            $sk = $np.OpenSubKey($m)',
    '            if ($sk -eq $null) { continue }',
    '            Add-Use $found $exeMap[$leaf] $sk',
    '            $sk.Close()',
    '          }',
    '          $np.Close()',
    '        } else {',
    '          $low = $n.ToLowerInvariant()',
    '          if (-not $pkgMap.ContainsKey($low)) { continue }',
    '          $sk = $k.OpenSubKey($n)',
    '          if ($sk -eq $null) { continue }',
    '          Add-Use $found $pkgMap[$low] $sk',
    '          $sk.Close()',
    '        }',
    '      }',
    '      $k.Close()',
    '    }',
    "  } catch { $bad = $true; Say 'err read' }",
    ...(audio ? ['  }'] : []),
    '  if (-not $bad) {',
    '    try {',
    '      $items = @()',
    '      foreach ($id in $order) {',
    '        if (-not $found.ContainsKey($id)) { continue }',
    `        $alive = ${audio ? '$audio' : '$false'}`,
    '        if (-not $alive) { foreach ($p in $procMap[$id]) { if ([System.Diagnostics.Process]::GetProcessesByName($p).Length -gt 0) { $alive = $true; break } } }',
    "        if ($alive) { $items += ($id + ':' + $found[$id]) }",
    '      }',
    "      if ($items.Count -gt 0) { Say ('mic ' + ($items -join ',')) } else { Say 'mic -' }",
    "    } catch { Say 'err proc' }",
    '  }',
    ...(timing ? ["  [Console]::Out.WriteLine('t ' + $sw.ElapsedMilliseconds); [Console]::Out.Flush()"] : []),
    `  Start-Sleep -Milliseconds ${every}`,
    '}',
  ].join('\n');
}
// 見張りの1行を読む。一覧に無い id・数でない（0・負・小数・21 けた以上）start は落とす。同じ id は先のものだけ。形の悪い行・長すぎる行は null。
// start は FILETIME（1.3e17 ほどで Number の安全な整数を越える）なので、数字の文字のまま持つ（比べるのは同じかどうかだけ）
const MIC_LINE_MAX = 4096;
function parseMicLine(line) {
  if (typeof line !== 'string' || line.length > MIC_LINE_MAX) return null;
  const t = line.trim();
  const e = /^err (read|proc|audio)$/.exec(t);
  if (e) return { kind: 'err', code: e[1] };
  if (t === 'mic -') return { kind: 'mic', items: [] };
  const m = /^mic (\S+)$/.exec(t);
  if (!m) return null;
  const items = [];
  for (const part of m[1].split(',')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const id = part.slice(0, i);
    const start = part.slice(i + 1);
    if (!MEET_BY_ID.has(id) || !/^[1-9]\d{0,19}$/.test(start) || items.some((x) => x.id === id)) continue;
    items.push({ id, start });
  }
  return { kind: 'mic', items };
}
// 出す・引っ込める・2度出さないの判断（決めたこと 5・6）。時刻は出来事の now だけを使う。
//  - 出すのは: idle・設定がオンでそのアプリを出さないにしていない・同じ (id, start) が2回続けて見えた・その (id, start) で出したことが無い・
//    同じアプリの前の使い（出した・閉じたもの）が終わってから NUDGE_REJOIN_MS たった・今パネルが出ていない。同時なら一覧の順の先
//  - 議事録の録音中（busy の meeting）に見えた使いは「録った会議」として、もう出さない。音声入力・作成中（busy の meeting でない）に始まった使いは
//    覚えておき、idle に戻ったときにまだ使っていれば1回だけ出す
//  - 引っ込めるのは: そのアプリがマイクを離して NUDGE_HOLD_MS の間戻らない（0.22.3。参加の前の画面の再読み込みなどの短い途切れでは残す。
//    その間に新しい start で戻ったら、出しているパネルの使いをそれに替える。カーソルが乗っていても消す）・出してから NUDGE_SHOW_MS（カーソルが乗っている間は数えず、離れてから NUDGE_HOVER_GRACE_MS）・
//    閉じた・録音が始まった・設定を切った／そのアプリを出さないにした
const NUDGE_SHOW_MS = 30000;
const NUDGE_HOVER_GRACE_MS = 5000;
const NUDGE_REJOIN_MS = 10000;   // 0.22.3 の MQ-5（前は 60 秒。続けて入った次の会議で出なかった）
const NUDGE_HOLD_MS = 8000;
function nudgeInit({ on = true, mute = [] } = {}) {
  return { on: on !== false, mute: Array.isArray(mute) ? [...mute] : [], idle: true, meeting: false, active: {}, seen: {}, done: [], lastEnd: {}, shown: null };
}
function nudgeStep(st0, ev) {
  const st = JSON.parse(JSON.stringify(st0 || nudgeInit()));
  const out = { st, show: null, hide: false };
  if (!ev || typeof ev !== 'object') return out;
  const now = Number.isFinite(ev.now) ? ev.now : 0;
  const key = (id, start) => `${id}:${start}`;
  const done = (k) => st.done.includes(k);
  const markDone = (k) => { if (!done(k)) st.done.push(k); };
  const hideNow = () => { if (st.shown) { st.shown = null; out.hide = true; } };
  // 0.9.4 D-1: つなぎ直し（NUDGE_REJOIN_MS の間の新しい使い）で出さなかった使い（診断の符号 rejoin。前の版の st には無い）
  const markRejoin = (k) => { if (!Array.isArray(st.rejoin)) st.rejoin = []; if (!st.rejoin.includes(k)) st.rejoin.push(k); if (st.rejoin.length > 50) st.rejoin.shift(); };
  // 0.22.3（決めたこと 9）: 出ているパネルのアプリがマイクを離して 8 秒たった。つなぎ直しの数えも消す（残すと、すぐ後に戻った使いがその会議の間ずっと出ない）
  const expireGone = () => {
    if (!st.shown || !Number.isFinite(st.shown.goneAt) || now - st.shown.goneAt < NUDGE_HOLD_MS) return;
    delete st.lastEnd[st.shown.id];
    hideNow();
  };
  const pick = () => {
    if (!st.idle || !st.on || st.shown) return;
    for (const a of MEET_APPS) {
      const start = st.active[a.id];
      if (start === undefined || st.mute.includes(a.id)) continue;
      const k = key(a.id, start);
      if ((st.seen[k] || 0) < 2 || done(k)) continue;
      markDone(k);
      st.shown = { id: a.id, start, at: now, hover: false, leftAt: null, goneAt: null };
      out.show = { id: a.id, label: a.label };
      return;
    }
  };
  if (ev.type === 'sample') {
    const items = Array.isArray(ev.items) ? ev.items.filter((x) => x && MEET_BY_ID.has(x.id) && typeof x.start === 'string') : [];
    const next = {};
    for (const x of items) if (!(x.id in next)) next[x.id] = x.start;
    for (const [id, start] of Object.entries(st.active)) {
      if (next[id] === start) continue;
      const k = key(id, start);
      if (done(k)) st.lastEnd[id] = now;   // 出した・閉じた使いが終わった（つなぎ直しを数える始まり）
      delete st.seen[k];
      if (st.shown && st.shown.id === id && st.shown.start === start) st.shown.goneAt = now;
    }
    // 出ているパネルの使いが戻った（同じ読みで start だけが替わったときも）: パネルはそのまま、新しい使いを「出した」ものにする
    const sh = st.shown;
    if (sh && Number.isFinite(sh.goneAt) && next[sh.id] !== undefined && now - sh.goneAt < NUDGE_HOLD_MS) {
      sh.start = next[sh.id];
      sh.goneAt = null;
      delete st.lastEnd[sh.id];
      markDone(key(sh.id, sh.start));
    }
    expireGone();
    for (const [id, start] of Object.entries(next)) {
      const k = key(id, start);
      const fresh = st.active[id] !== start;
      st.seen[k] = fresh ? 1 : (st.seen[k] || 0) + 1;
      if (fresh && st.lastEnd[id] !== undefined && now - st.lastEnd[id] < NUDGE_REJOIN_MS) { markDone(k); markRejoin(k); }
      if (st.meeting) markDone(k);
    }
    st.active = next;
    pick();
  } else if (ev.type === 'busy') {
    st.idle = !ev.busy;
    st.meeting = Boolean(ev.busy && ev.meeting);
    if (ev.busy) {
      hideNow();
      if (st.meeting) for (const [id, start] of Object.entries(st.active)) markDone(key(id, start));
    } else pick();
  } else if (ev.type === 'setting') {
    st.on = ev.on !== false;
    st.mute = Array.isArray(ev.mute) ? ev.mute.filter((x) => MEET_BY_ID.has(x)) : [];
    if (st.shown && (!st.on || st.mute.includes(st.shown.id))) hideNow();
  } else if (ev.type === 'closed') {
    hideNow();
  } else if (ev.type === 'forget') {
    // 0.12.1 LV-1（計画 docs/plans/2026-10-24-121.md の決めたこと L18）: 会議を出て止めた後に、放した読みで見えた別のアプリの使いの「録った会議」の印と
    // つなぎ直しの印を外す（まだ使っていれば、次の読みでいつもの決まりのとおりに出す。seen は今の数のまま）
    const keys = Array.isArray(ev.keys) ? ev.keys.filter((k) => typeof k === 'string') : [];
    st.done = st.done.filter((k) => !keys.includes(k));
    if (Array.isArray(st.rejoin)) st.rejoin = st.rejoin.filter((k) => !keys.includes(k));
  } else if (ev.type === 'hover') {
    if (st.shown) {
      if (ev.on) { st.shown.hover = true; st.shown.leftAt = null; } else if (st.shown.hover) { st.shown.hover = false; st.shown.leftAt = now; }
    }
  } else if (ev.type === 'tick') {
    expireGone();
    if (st.shown && !st.shown.hover) {
      const until = Math.max(st.shown.at + NUDGE_SHOW_MS, st.shown.leftAt === null ? 0 : st.shown.leftAt + NUDGE_HOVER_GRACE_MS);
      if (now >= until) hideNow();
    }
  }
  out.why = out.show ? '' : nudgeWhy(st);
  return out;
}
// 0.9.4 D-1（診断の記録）: マイクを使っている一覧のアプリがあるのにパネルを出していない理由の符号。出している・使っているアプリが無いときは ''。
// off（設定が切れている）・busy（録音中）・mute（通知を出さないアプリ）・rejoin（NUDGE_REJOIN_MS の間のつなぎ直し）・done（出した・閉じた使い）・wait（まだ1回しか読んでいない）
function nudgeWhy(st) {
  const ids = MEET_APPS.map((a) => a.id).filter((id) => st.active && st.active[id] !== undefined);
  if (!ids.length || st.shown) return '';
  if (!st.on) return 'off';
  if (!st.idle) return 'busy';
  let why = '';
  for (const id of ids) {
    const k = `${id}:${st.active[id]}`;
    if (st.mute.includes(id)) { why = why || 'mute'; continue; }
    if (st.done.includes(k)) { why = why || (Array.isArray(st.rejoin) && st.rejoin.includes(k) ? 'rejoin' : 'done'); continue; }
    if ((st.seen[k] || 0) < 2) return 'wait';
  }
  return why;
}
// パネルの置き場所（決めたこと 8。0.13.2 LN-7 で持ち主の答え「下の中央、録音バーと同じ高さ」に改めた）。size はパネルの画面が測ったカードの大きさ
// （CSS の px。有限の正の数でなければ NUDGE_FIRST）。窓はカードの周りに NUDGE_PAD の余白（明るいパネルの影の輪: K9）を足した大きさで、カードの下の端が
// 作業領域の下の端から NUDGE_EDGE の所、カードの左右の真ん中が作業領域の左右の真ん中に来る（録音バーの bottom-center と同じ線。左右は Math.round で
// 整数の DIP: 録音バーの panelBounds と同じ丸め）。⌄ のメニューを開いて高くなると、下の端はそのままで上へ伸びる。録音バーの置き場所の設定（pillSlot）は
// 見ない（LR22）。幅と高さは作業領域 − 2 ×（NUDGE_EDGE − NUDGE_PAD）まで
const NUDGE_EDGE = 12;
const NUDGE_PAD = 8;
const NUDGE_FIRST = { w: 560, h: 60 };
function nudgeBounds({ size, workArea }) {
  const ok = size && typeof size.w === 'number' && typeof size.h === 'number' && Number.isFinite(size.w) && Number.isFinite(size.h) && size.w > 0 && size.h > 0;
  const s = ok ? size : NUDGE_FIRST;
  const gap = NUDGE_EDGE - NUDGE_PAD;
  const width = Math.min(Math.ceil(s.w) + 2 * NUDGE_PAD, workArea.width - 2 * gap);
  const height = Math.min(Math.ceil(s.h) + 2 * NUDGE_PAD, workArea.height - 2 * gap);
  return { x: Math.round(workArea.x + (workArea.width - width) / 2), y: workArea.y + workArea.height - gap - height, width, height };
}
// 0.9.4 W-1（持ち主の答え「5本がそれぞれ揺れる」）: 録音バーと録音中のページの5本の高さ（px）。無音（0.02 以下・数でない）は同じ 4px の点が5つ。
// 声は重み（左右対称: 左に寄らない）× 1本ずつ違う速さと位相の揺れ（0.35〜1 倍）で 4〜16px。tMs が数でない（null）は揺らさない止めた形（動きを減らす設定）。
// overlay.html と app.html は main のファイルを読めないので同じ式を写す（test/stage094.wave が同じ値になることを見る）
const LEVEL_BAR_W = [0.75, 0.9, 1, 0.9, 0.75];
const LEVEL_BAR_SPEED = [7.1, 9.3, 5.7, 8.4, 6.6];
const LEVEL_BAR_PHASE = [0.3, 1.9, 0.8, 2.6, 1.4];
function levelBars(level, tMs) {
  if (!(typeof level === 'number' && level > 0.02)) return [4, 4, 4, 4, 4];
  return LEVEL_BAR_W.map((w, i) => {
    const g = typeof tMs === 'number' && Number.isFinite(tMs) ? 0.35 + 0.65 * Math.abs(Math.sin(LEVEL_BAR_PHASE[i] + (LEVEL_BAR_SPEED[i] * tMs) / 1000)) : 1;
    return Math.round(4 + 12 * Math.min(1, level * 1.6 * w * g));
  });
}
// 録音バーが答えた音の大きさの照らし（決めたこと 14）。数は 0〜1 に収めて小数 2 けた、warn は決まった3つのほかは ''（画面は文を作らない）
const LEVEL_ASK_MS = 100;
const LEVEL_WARNS = Object.freeze(['', '音が入っていません', 'マイクの音が入っていません']);
function levelMsg(p) {
  const o = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : 0);
  return { mic: num(o.mic), sys: num(o.sys), warn: typeof o.warn === 'string' && LEVEL_WARNS.includes(o.warn) ? o.warn : '' };
}

// ---------------------------------------------------------------- 0.9.4 S-1（計画 docs/plans/2026-10-22-094.md の決めたこと 1・7〜10・16・31）
// PC（手元の whisper）の失敗の種類。late = 自前の時間切れ（localhttp の印 late・TimeoutError・AbortError）と、古い道の undici の時間切れ
// （UND_ERR_HEADERS_TIMEOUT・UND_ERR_BODY_TIMEOUT）。down = エンジンに届かない・切れた（ECONNREFUSED・ECONNRESET・EPIPE・UND_ERR_SOCKET・
// engineMissing）。error = エンジンが答えた誤り（HTTP の誤り・{"error"}・読めない答え）と物でないもの
const LATE_CODES = ['LOCAL_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'];
// ---------------------------------------------------------------- 0.18.1 PF-1（決めたこと 1・3）: 文字起こしのスレッドの既定と、前の版の既定
// 既定 = 論理 CPU が 4 より多ければ 4、4 以下なら max(2, floor(論理 CPU / 2))（4 → 2・2 → 2）。settings.js の defaultSettings と main.js が使う
const THREADS_CAP = 4;
function defaultThreads(n) {
  const c = Number.isInteger(n) && n > 0 ? n : 1;
  return c > THREADS_CAP ? THREADS_CAP : Math.max(2, Math.floor(c / 2));
}
// 前の版の既定（0.18.0 まで: max(4, n − 2)。0.9.x の前: max(4, floor(n / 2))）。新しい既定と同じ数は外す（移す必要が無い）
function oldDefaultThreads(n) {
  const c = Number.isInteger(n) && n > 0 ? n : 1;
  return [...new Set([Math.max(4, c - 2), Math.max(4, Math.floor(c / 2))])].filter((t) => t !== defaultThreads(c));
}
// ---------------------------------------------------------------- 0.18.1 PF-4（決めたこと 8）: 前の NaTsu が残したエンジン
// tasklist.exe /FI "PID eq <番号>" /NH /FO CSV の答えから、その番号のプロセスの名前（イメージ名）を読む。無い・読めない → null
function tasklistImageOf(text, pid) {
  if (typeof text !== 'string' || !Number.isInteger(pid) || pid <= 0) return null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
    if (m && Number(m[2]) === pid) return m[1];
  }
  return null;
}
// engine-proc.json の記録（{ pid, exe }）と、今その番号で動いているプロセスの名前が同じか（大文字小文字は問わない）。
// 番号がほかのアプリに再び使われていたら（名前が違う・分からない）止めない（F259）
function orphanMatches(rec, image) {
  if (!rec || typeof rec !== 'object' || !Number.isInteger(rec.pid) || rec.pid <= 0 || typeof rec.exe !== 'string' || !rec.exe) return false;
  return typeof image === 'string' && image.toLowerCase() === rec.exe.toLowerCase();
}

// 前の版の既定のままの設定を新しい既定へ移す（決めたこと 3・4）。純粋: 移すキーと新しい値の物を返す（移す物が無ければ {}）。
// settings.json は既定の数をそのまま書いているので、選んだ数と見分けられない。0.18.1 に更新する前に前の既定と同じ数を自分で選んでいた人も、1回だけ移る
// （0.18.1 AQ181-14: 移すのは oldDefaultsOnce の印が無いときだけ。移した後に選んだ数は残る）
function oldDefaultsPatch(s, n) {
  const patch = {};
  if (!s || typeof s !== 'object') return patch;
  if (oldDefaultThreads(n).includes(s.localThreads)) patch.localThreads = defaultThreads(n);
  if (s.segmentSec === OLD_DEFAULT_SEGMENT_SEC) patch.segmentSec = DEFAULT_SEGMENT_SEC;
  return patch;
}
// 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の決めたこと 3・4・CR25〜CR27）: 前の版の既定の移しは 0.18.1 の初めの起動で1回だけ。
// 移したことは settings.json の印（DEFAULTS_MOVED_KEY。settings.js の決まりの表に無い知らないキーなので、読み込みで残り、画面からは保存させない）に書く。
// 前は起動のたびにメモリの中だけで移していたので、後で自分で 10 スレッドや 75 秒を選んで保存しても、次の起動でまた移っていた
const DEFAULTS_MOVED_KEY = 'defaultsMigrated';
const DEFAULTS_MOVED_VER = 1;
// 純粋。s: 読み込みの決まりを通した設定、n: 論理 CPU の数、state: 設定のファイルの読みの結果（jsonfile.loadJsonFile の state）。
// → { patch: 移すキーと新しい値, mark: 印を付けるか, write: 起動のときに書くか }
//   - 印がある（整数で DEFAULTS_MOVED_VER 以上）・読めない（unreadable。読み直しで読めたときに移す）: 何もしない
//   - 読めた（ok）: 前の版の既定を移し（移すものが無くても）、印を付けて書く
//   - 無い（missing）・壊れていて退けた（broken）: 既定で動くので移すものは無い。印だけ付け、起動では書かない（次のふつうの保存に印が乗る）
function oldDefaultsOnce(s, n, state) {
  const none = { patch: {}, mark: false, write: false };
  if (state === 'unreadable' || !s || typeof s !== 'object') return none;
  const v = s[DEFAULTS_MOVED_KEY];
  if (Number.isInteger(v) && v >= DEFAULTS_MOVED_VER) return none;
  if (state !== 'ok') return { patch: {}, mark: true, write: false };
  return { patch: oldDefaultsPatch(s, n), mark: true, write: true };
}

// 0.22.3 SU-A（計画 docs/plans/2026-12-22-startup-on.md の決めたこと 2・D237）: 「起動と終了」の3つを既定でオンにした。前の版から使っている人も
// 1回だけオンへ移す（オフにしていた人も）。印は DEFAULTS_MOVED_KEY と同じ形（決まりの表に無い知らないキー）。印の後にオフにしたものは残る
const STARTUP_ON_KEY = 'startupOnMigrated';
const STARTUP_ON_VER = 1;
const STARTUP_ON_KEYS = Object.freeze(['autoLaunch', 'stayInTray', 'soundFeedback']);
/** 純粋。s・state は oldDefaultsOnce と同じ → { patch: オンにするキー, mark: 印を付けるか, write: 今すぐ書くか } */
function startupOnOnce(s, state) {
  const none = { patch: {}, mark: false, write: false };
  if (state === 'unreadable' || !s || typeof s !== 'object') return none;
  const v = s[STARTUP_ON_KEY];
  if (Number.isInteger(v) && v >= STARTUP_ON_VER) return none;
  const patch = {};
  if (state === 'ok') for (const k of STARTUP_ON_KEYS) if (s[k] !== true) patch[k] = true;
  return { patch, mark: true, write: state === 'ok' };
}
/**
 * 0.22.3 SU-B（同じ計画の決めたこと 4）: Windows への自動起動の登録を、設定に合わせてどう書くか。純粋。
 * packaged: パックした NaTsu か、readable: 設定を読めているか、want: 設定の値、changed: 今オン／オフに変えた（保存・移し）か、
 * current: 今の形（場所と引数）の登録があるか、items: launchItems、appId: 登録の名前
 * → null（触らない）か setLoginItemSettings に足す値。古い形を書き直すときは、Windows の側で切ってある印（enabled: false）を残す
 */
function loginItemPlan({ packaged, readable, want, changed, current, items, appId }) {
  if (packaged !== true || readable !== true) return null;
  if (want !== true) return changed ? { openAtLogin: false } : null;
  if (changed) return { openAtLogin: true, enabled: true };
  if (current === true) return null;
  const old = (Array.isArray(items) ? items : []).find((x) => x && x.scope === 'user' && x.name === appId);
  return { openAtLogin: true, enabled: !(old && old.enabled === false) };
}
/** 0.22.3 SU-C: 窓を隠している間に来た知らせ（字か { text, action }）を1つにまとめる（左下の知らせは前のものを置き換えるため）。ボタンは最後のもの */
function mergeNotices(list) {
  const texts = [];
  let action = '';
  for (const n of list) {
    const text = typeof n === 'string' ? n : (n && n.text) || '';
    if (text && !texts.includes(text)) texts.push(text);
    if (n && typeof n === 'object' && n.action) action = n.action;
  }
  if (!texts.length) return null;
  const text = texts.join('　');
  return action ? { text, action } : text;
}
// 0.22.3 SU-F（同じ計画の決めたこと 8）: 起動したままでも更新を確かめる。前の確かめから1日（失敗なら1時間）たったか。時計が戻ったら確かめる
const UPDATE_EVERY_MS = 24 * 3600 * 1000;
const UPDATE_RETRY_MS = 3600 * 1000;
function updateCheckDue(seen, now) {
  if (!seen || !Number.isFinite(seen.at) || now < seen.at) return true;
  return now - seen.at >= (seen.kind === 'failed' ? UPDATE_RETRY_MS : UPDATE_EVERY_MS);
}

const DOWN_CODES = ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'];
/** → 'late' | 'down' | 'error' */
function localFailKind(e) {
  if (!e || typeof e !== 'object') return 'error';
  const code = (e.cause && typeof e.cause === 'object' && e.cause.code) || e.code || '';
  if (e.late === true || e.name === 'TimeoutError' || e.name === 'AbortError' || LATE_CODES.includes(code)) return 'late';
  if (e.engineMissing === true || DOWN_CODES.includes(code)) return 'down';
  return 'error';
}
// 遅い PC の判断のしきい値（問い Q1・Q2 の既定）。over: 1.0 を越える区間が2つ続く・big: 1つでも 1.5 を越える・backlogMs: PC の待ちの音声の合計・
// exit: 測った数（bench）がこれ以下なら遅いを外す・ttlMs: 覚えの期限（14 日）・alpha: rtf の移動平均の重み
const PACE = Object.freeze({ over: 1.0, big: 1.5, backlogMs: 240000, exit: 0.6, ttlMs: 14 * 24 * 3600 * 1000, alpha: 0.5 });
const PACE_WINDOW_MS = 30000;   // whisper は 30 秒の窓で処理する（15 秒の区間も 30 秒分の計算をする）
/** 速さ = 処理 ÷ max(音声, 30 秒)（小数2桁）。数でない・音声が 0 以下・処理が負なら null */
function effRtf(t) {
  if (!t || typeof t !== 'object') return null;
  const { audioMs, procMs } = t;
  if (typeof audioMs !== 'number' || typeof procMs !== 'number' || !Number.isFinite(audioMs) || !Number.isFinite(procMs) || audioMs <= 0 || procMs < 0) return null;
  return Math.round((procMs / Math.max(audioMs, PACE_WINDOW_MS)) * 100) / 100;
}
const sameModel = (a, b) => Boolean(a && b && typeof a.name === 'string' && a.name && a.name === b.name && Number.isFinite(a.size) && a.size === b.size);
// 0.18.1 PF-3（決めたこと 6）: 覚えの印 = エンジンの組の印（取り込んだ組の置き場の名前・手のパスなら manual）・スレッドの数・優先度の版（2: 0.18.1 で
// 起こしたエンジンの優先度を下げた）。印が無い・違う覚えは無いのと同じ（前の版の重さ・違うスレッドの数で「遅い」と決めつけない）
const PACE_PRIO = 2;
const PACE_KEEP_SAMPLES = 3;   // 「遅い」と覚えるのは、その会議で速さの数がこれ以上あり、理由が two・big のときだけ
function paceStamp({ set, threads } = {}) {
  if (typeof set !== 'string' || !set || !Number.isInteger(threads) || threads < 1) return null;
  return { set, threads, prio: PACE_PRIO };
}
const sameStamp = (a, b) => Boolean(a && b && typeof a === 'object' && typeof b === 'object' && typeof a.set === 'string' && a.set && a.set === b.set
  && Number.isInteger(a.threads) && a.threads === b.threads && a.prio === PACE_PRIO && b.prio === PACE_PRIO);
const paceInit = () => ({ slow: false, why: '', run: 0, rtf: null, samples: 0 });
/**
 * 会議ごとの遅い PC の判断（純粋。時刻は ev.now だけ）。ev: { kind: 'sample', audioMs, procMs } | { kind: 'late' } | { kind: 'backlog', audioMs } |
 * { kind: 'start', saved, model, stamp, now } → { st, slow, why }。一度遅いになったら会議の中は戻らない（start で数え直す）。
 * 0.18.1 PF-3: 覚えは印（stamp）が同じときだけ使う
 */
function paceStep(st, ev) {
  const cur = st && typeof st === 'object' ? { ...paceInit(), ...st } : paceInit();
  const out = (x) => ({ st: x, slow: x.slow, why: x.why });
  if (!ev || typeof ev !== 'object') return out(cur);
  if (ev.kind === 'start') {
    const n = paceInit();
    const sv = ev.saved;
    if (sv && typeof sv === 'object' && sv.slow === true && sameModel(sv.model, ev.model) && sameStamp(sv.stamp, ev.stamp) && Number.isFinite(sv.at) && Number.isFinite(ev.now)
      && ev.now - sv.at <= PACE.ttlMs) {
      n.slow = true; n.why = 'saved';
    }
    return out(n);
  }
  const slowNow = (why) => (cur.slow ? cur : { ...cur, slow: true, why });
  if (ev.kind === 'late') return out(slowNow('late'));
  if (ev.kind === 'backlog') return out(Number(ev.audioMs) > PACE.backlogMs ? slowNow('backlog') : cur);
  if (ev.kind !== 'sample') return out(cur);
  const r = effRtf(ev);
  if (r === null) return out(cur);
  const next = { ...cur, samples: cur.samples + 1, rtf: cur.rtf === null ? r : Math.round((cur.rtf + PACE.alpha * (r - cur.rtf)) * 100) / 100 };
  next.run = r > PACE.over ? cur.run + 1 : 0;
  if (cur.slow) return out(next);
  if (r > PACE.big) return out({ ...next, slow: true, why: 'big' });
  if (next.run >= 2) return out({ ...next, slow: true, why: 'two' });
  return out(next);
}
/**
 * 覚え（<userData>/data/local-pace.json）の中身。st は paceStep の st（live）か { rtf }（bench）。prev は前の覚え（別のモデル・印なら無いのと同じ）。
 * → { schema: 1, model: { name, size }, stamp, rtf, slow, at, from } | null（書かない: モデルか印が分からない・会議で PC に送っていない・始めから覚えで遅かった）。
 * 0.18.1 PF-3（決めたこと 6）: 「遅い」と書くのは、その会議で速さの数が 3 つ以上あり、理由が two・big のときだけ（時間切れ1回・待ちだけの「遅い」は会議の中だけ）
 */
function paceSaved(st, prev, { model, stamp, now, from } = {}) {
  if (!model || typeof model.name !== 'string' || !model.name || !Number.isFinite(model.size)) return null;
  if (!sameStamp(stamp, stamp)) return null;
  const p = prev && typeof prev === 'object' && sameModel(prev.model, model) && sameStamp(prev.stamp, stamp) ? prev : null;
  const s = st && typeof st === 'object' ? st : {};
  const r = typeof s.rtf === 'number' && Number.isFinite(s.rtf) ? s.rtf : null;
  const mix = (x) => (p && typeof p.rtf === 'number' && Number.isFinite(p.rtf) ? Math.round((p.rtf + PACE.alpha * (x - p.rtf)) * 100) / 100 : x);
  const base = { schema: 1, model: { name: model.name, size: model.size }, stamp: { set: stamp.set, threads: stamp.threads, prio: stamp.prio } };
  if (from === 'bench') {
    if (r === null) return null;
    const slow = r > PACE.over ? true : r <= PACE.exit ? false : Boolean(p && p.slow);
    return { ...base, rtf: p && typeof p.rtf === 'number' && Number.isFinite(p.rtf) ? p.rtf : r, slow, at: now, from: 'bench' };
  }
  if (s.why === 'saved') return null;
  const keepSlow = s.slow === true && (s.why === 'two' || s.why === 'big') && Number(s.samples) >= PACE_KEEP_SAMPLES;
  if (!keepSlow && r === null) return null;
  return { ...base, rtf: r === null ? (p && Number.isFinite(p.rtf) ? p.rtf : null) : mix(r), slow: keepSlow, at: now, from: 'live' };
}
// 0.18.1 PF-4（決めたこと 7）: 会議の後の頼み（after）で覚えの rtf が無いときの見込み（90 秒の区間で 600 秒・30 秒の区間で 240 秒）
const AFTER_RTF = 3;
/** PC への要求の待ち時間 = min(30 分, max(240 秒, max(音声, 30 秒) × max(rtf, 1) × 2 + 60 秒))（rtf が無ければ 1。会議の後の頼み（after）は 3） */
function localTimeoutMs({ audioMs, rtf, after = false } = {}) {
  const a = Math.max(Number.isFinite(audioMs) ? audioMs : 0, PACE_WINDOW_MS);
  const k = Math.max(Number.isFinite(rtf) ? rtf : (after === true ? AFTER_RTF : 1), 1);
  return Math.min(1800000, Math.max(240000, Math.round(a * k * 2 + 60000)));
}
/** 会議の後に PC で文字起こしする目安（分）= 音声 × max(rtf, 1) を分に切り上げ */
function afterEtaMin({ audioMs, rtf } = {}) {
  const a = Math.max(0, Number.isFinite(audioMs) ? audioMs : 0);
  const k = Math.max(Number.isFinite(rtf) ? rtf : 1, 1);
  return Math.ceil(Math.round(a * k) / 60000);
}
// 0.13.2 LN-2（PQ4「音声が残っている行すべて」・LR10）: 文字起こし待ちの待ち行列の残りの区間の数。音声の残っている区間の全部を数える
// （文字起こし待ち・失敗した区間・止まった区間・3回失敗して自動では試さなくなった区間 held も）。音声の無い区間は数えない。
// hasAudio は音声があるかの見方（main はファイルがあるかで見る。既定は wav の名前があるか）
const hasWavName = (it) => Boolean(it && typeof it === 'object' && typeof it.wav === 'string' && it.wav);
/** (items, hasAudio?) → 数 */
function pendingLeft(items, hasAudio = hasWavName) {
  if (!Array.isArray(items)) return 0;
  return items.filter((it) => hasWavName(it) && hasAudio(it)).length;
}
// 中継の 5xx（server）が続いたら間を空ける（問い Q8 の既定）。2回続いたら 60 秒、その後も続けば 120・300・600 秒（上限）。
// クラウドで文字になった（code: 'ok'）ら 0 に戻す。server でない符号は数えない（続きも切らない）
const RELAY_HOLD_LADDER_MS = Object.freeze([60000, 120000, 300000, 600000]);
/** (st, { code, now }) → { st: { run, at }, holdMs } */
function relayHoldStep(st, { code, now } = {}) {
  const run = st && Number.isInteger(st.run) && st.run > 0 ? st.run : 0;
  if (code === 'ok') return { st: { run: 0, at: now }, holdMs: 0 };
  if (code !== 'server') return { st: { run, at: st && st.at }, holdMs: 0 };
  const n = run + 1;
  return { st: { run: n, at: now }, holdMs: n >= 2 ? RELAY_HOLD_LADDER_MS[Math.min(n - 2, RELAY_HOLD_LADDER_MS.length - 1)] : 0 };
}

// ---------------------------------------------------------------- 議事録の題名（0.10.0 SH-1・D71・決めたこと 140）
// 新しい議事録の題名「2026/10/16 10:00 の議事録」（月と日は 0 を付けない・時と分は 2 けた）。形はここの1か所で決め、main の fallbackTitle と
// 撮る道具の見本とテストの作り物が使う。offsetMin（分）を渡すとその時差の時刻（撮る道具は日本の時刻 540）、渡さなければ PC の時計の時刻。読めなければ ''
function meetingTitleAt(date, offsetMin) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const fixed = Number.isFinite(offsetMin);
  const t = fixed ? new Date(d.getTime() + offsetMin * 60000) : d;
  const [y, mo, day, h, mi] = fixed
    ? [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes()]
    : [t.getFullYear(), t.getMonth() + 1, t.getDate(), t.getHours(), t.getMinutes()];
  return `${y}/${mo}/${day} ${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')} の議事録`;
}

// ---------------------------------------------------------------- natsu:// の登録（0.10.0 LN-3・D72・決めたこと 144・設計書 L5）
// 起動のたびに、パックした NaTsu（NSIS で入れたもの）だけが、今の場所の exe で natsu:// を利用者ごとに登録する（HKCU。入れ直して場所が
// 変わったときに直す）。登録のコマンドは「"<exe>" -- "%1"」（-- の後ろは Chromium と Electron の引数として読まれない。リンクに -- で始まる
// 引数を混ぜて起動の引数を差し込む手口を止める）。開発の起動（パックしていない）は登録しない。→ { register, args }
const PROTOCOL = 'natsu';
const PROTOCOL_ARGS = Object.freeze(['--']);
function protocolPlan({ packaged, execPath, isDefault } = {}) {
  const register = packaged === true && typeof execPath === 'string' && execPath.length > 0 && isDefault !== true;
  return { register, args: [...PROTOCOL_ARGS] };
}

// ---------------------------------------------------------------- リンクで起こされたとき（0.10.0 LN-4・D72・決めたこと 145・146）
// 起動の引数の -- より後ろの、最初の natsu: で始まる引数だけを読む（ほかの引数は見ない。-- より前のリンクは Chromium の引数に混ぜられうる）。
// → { id, anchor }（読めた）・'bad'（natsu: の引数はあるが読めない）・null（リンクが無い）
function linkFromArgv(argv) {
  if (!Array.isArray(argv)) return null;
  const at = argv.indexOf('--');
  if (at < 0) return null;
  const s = argv.slice(at + 1).find((a) => typeof a === 'string' && /^natsu:/i.test(a.trim()));
  if (s === undefined) return null;
  return natsulink.parseNatsuLink(s) || 'bad';
}
// ---------------------------------------------------------------- 窓のある形で起こされた MCP の登録の見分けと、起動の形（0.22.2 Task L。計画
// docs/plans/2026-12-12-0.22.2.md の決めたこと 12・14・AQ2212-8・AQ2212-9）
// ELECTRON_RUN_AS_NODE=1 の無い MCP の登録は、NaTsu.exe を src\mcp\server.js 付きで「窓のあるアプリ」として起こす。main はそれを鍵より前に見分けて、
// 窓を出さずに終わる。見るのは引数だけ: argv[0]（実行ファイル）より後ろ・最初の -- より前（-- の後ろは natsu:// のリンク: linkFromArgv と同じ区切り）で、
// :// を含まず、末尾が src\mcp\server.js（/ でも。Windows では大文字と小文字を区別しない）の引数。今の NaTsu の場所の下に限らない（前の場所を指した登録も同じ）。
// 環境の変数（印 NATSU_MCP=1）は見ない: 利用者の環境に印が残っても NaTsu が開かなくならないように
const MCP_SCRIPT_TAIL = /(^|\/)src\/mcp\/server\.js$/;
function strayMcpLaunch({ argv, platform } = {}) {
  if (!Array.isArray(argv)) return false;
  const at = argv.indexOf('--');
  const win = platform === 'win32';
  return argv.slice(1, at < 0 ? argv.length : at).some((a) => {
    if (typeof a !== 'string' || a.includes('://')) return false;
    const s = a.replace(/\\/g, '/');
    return MCP_SCRIPT_TAIL.test(win ? s.toLowerCase() : s);
  });
}
// 0.22.3 SU-C（計画 docs/plans/2026-12-22-startup-on.md の決めたこと 5）: Windows のサインインで起こしたことの印（自動起動の登録に付ける引数）。
// -- の後ろ（リンク）は数えない
const AUTOSTART_ARG = '--autostart';
const beforeDashes = (argv) => { const i = argv.indexOf('--'); return i < 0 ? argv.length : i; };
function isAutostart(argv) {
  return Array.isArray(argv) && argv.slice(1, beforeDashes(argv)).includes(AUTOSTART_ARG);
}
/** 起動し直しに渡す引数（実行ファイルを除き、印だけを外す。更新の後の起動し直しは窓を出す） */
function relaunchArgs(argv) {
  const end = beforeDashes(argv);
  return argv.filter((a, i) => i > 0 && !(i < end && a === AUTOSTART_ARG));
}
// 起動の形（記録の1行のため。値は書かない）: 'link'（-- の後ろに natsu: の引数。読めないリンクも）・'none'（実行ファイルの後ろに何も無い。
// 開発の起動 electron . はアプリの場所の引数も数えない: defaultApp）・'other'（そのほか）
function launchShape({ argv, defaultApp } = {}) {
  if (!Array.isArray(argv)) return 'other';
  if (linkFromArgv(argv) !== null) return 'link';
  const base = defaultApp === true ? 2 : 1;
  if (isAutostart(argv) && argv.length === base + 1) return 'login';   // 0.22.3 SU-C: サインインで起きた
  return argv.length <= base ? 'none' : 'other';
}
// 2 秒に 5 回まで（越えたリンクは捨てる）。times は受けた時刻の並び（変えない）→ { ok, times }
const LINK_RATE_MS = 2000;
const LINK_RATE_MAX = 5;
function linkRate(times, now) {
  const recent = (Array.isArray(times) ? times : []).filter((t) => Number.isFinite(t) && now - t < LINK_RATE_MS && t <= now);
  if (recent.length >= LINK_RATE_MAX) return { ok: false, times: recent };
  return { ok: true, times: [...recent, now] };
}

// ---------------------------------------------------------------- 2つの流れの文字起こし（0.12.0 SP-1。計画 docs/plans/2026-10-22-120.md の決めたこと 121〜141・146・147。D66）
// 相手の声を取り込む議事録では、録音バーがマイクと相手の声を別々に録り、main は流れごとに声の切れ目で区間を切らせ、無音を中継へ送らない。
// ここは Electron に頼らない判断だけ（区間の受けと鎖は main.js）。タイムラインと札は src/mcp/timeline.js（ここから出し直す）
const timeline = require('./mcp/timeline');
const VOICE_LEVEL = 0.02;      // 声あり・なしの境（録音バーの SILENT_LEVEL と同じ。repo が字面で照らす）
const FRAME_MAX_MS = 250;      // 1つの答えで数える長さの上限（答えが遅れても、まとめて数えない）
const PAUSE_CUT_MS = 700;      // 切れ目: 声の無い時間
const LONG_PAUSE_MS = 1500;    // 長い切れ目: 区間が短くても切る
const MIN_SEG_MS = 2000;       // 切れ目で切るときの区間の長さの下限
const IDLE_CUT_MS = 3000;      // 声の無いままの区間を切る長さ（捨てる: 決めたこと 125）
const PRE_ROLL_MS = 300;       // 最初の声の前に残す長さ
const BLEED_SHARE = 0.6;       // 回り込みとみなす文字の3つ組の割合（S9 (a)）
const BLEED_NEAR_MS = 3000;    // 回り込みを見る時刻の窓（前後）
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const unit = (v) => fin(v) && v >= 0 && v <= 1;
const isPlain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * 録音バーの level-ask の答えの照らし（決めたこと 134・135）→ { mic, sys, vMic, vSys, segMic, segSys, sysOk } か null（投げない）。
 * 数でない・0〜1 でない・区間の番号が -1 以上の整数でない・sysOk が真偽でない → null（その答えは数えない）
 */
function checkLevel(p) {
  if (!isPlain(p)) return null;
  const { mic, sys, vMic, vSys, segMic, segSys, sysOk } = p;
  if (![mic, sys, vMic, vSys].every(unit)) return null;
  if (![segMic, segSys].every((n) => Number.isSafeInteger(n) && n >= -1)) return null;
  if (typeof sysOk !== 'boolean') return null;
  return { mic, sys, vMic, vSys, segMic, segSys, sysOk };
}

/**
 * audio:segment の4つ目 { src, seg, t0, last } の照らし（決めたこと 135・147）→ 写しか null（null は「4つ目が無い」として今の1本の道）。
 * src は 'mic'・'loopback'・''（取り込みが切れた後のマイク）のどれか・seg は 0 以上の整数・last は真偽。t0 が数でない・負なら t0 だけ null
 * （その流れの長さの積みに倒す: segAtOf）。その会議で一度も相手の声を取り込めていなければ（sysEver が偽）mic・loopback を '' にする
 */
function checkSegMeta(meta, { sysEver } = {}) {
  if (!isPlain(meta)) return null;
  const { src, seg, t0, last } = meta;
  if (src !== 'mic' && src !== 'loopback' && src !== '') return null;
  if (!Number.isSafeInteger(seg) || seg < 0) return null;
  if (typeof last !== 'boolean') return null;
  return { src: sysEver === true ? src : '', seg, t0: fin(t0) && t0 >= 0 ? t0 : null, last };
}

/** 流れごと・区間ごとの声の数え（決めたこと 123）。voicedMs: 声のあった長さ・firstVoiceMs: 最初の声の位置（-1 は無い）・silentRunMs: 今の声の無い長さ・elapsedMs: 数えた長さ */
function vadStart() {
  return { voicedMs: 0, firstVoiceMs: -1, silentRunMs: 0, elapsedMs: 0 };
}
/**
 * 1つの答え（{ voiced, dtMs }。dtMs は 0〜FRAME_MAX_MS に丸める）→ { st, cut }。cut は '' | 'pause' | 'idle'（受けた物を書き換えない）:
 * pause は声のあった区間で、声の無い時間が LONG_PAUSE_MS 以上か、PAUSE_CUT_MS 以上で区間が MIN_SEG_MS 以上。idle は声の無いまま IDLE_CUT_MS
 */
function vadStep(st, ev) {
  const s0 = isPlain(st) ? st : {};
  const num = (v, d) => (fin(v) ? v : d);
  const next = { voicedMs: num(s0.voicedMs, 0), firstVoiceMs: num(s0.firstVoiceMs, -1), silentRunMs: num(s0.silentRunMs, 0), elapsedMs: num(s0.elapsedMs, 0) };
  const e = isPlain(ev) ? ev : {};
  const dt = fin(e.dtMs) ? Math.min(FRAME_MAX_MS, Math.max(0, e.dtMs)) : 0;
  if (e.voiced === true) {
    if (next.firstVoiceMs < 0 && dt > 0) next.firstVoiceMs = next.elapsedMs;
    next.voicedMs += dt;
    next.silentRunMs = 0;
  } else {
    next.silentRunMs += dt;
  }
  next.elapsedMs += dt;
  let cut = '';
  if (next.voicedMs > 0) {
    if (next.silentRunMs >= LONG_PAUSE_MS || (next.silentRunMs >= PAUSE_CUT_MS && next.elapsedMs >= MIN_SEG_MS)) cut = 'pause';
  } else if (next.elapsedMs >= IDLE_CUT_MS) {
    cut = 'idle';
  }
  return { st: next, cut };
}
function vadSummary(st) {
  const s = isPlain(st) ? st : {};
  return { voicedMs: fin(s.voicedMs) ? s.voicedMs : 0, firstVoiceMs: fin(s.firstVoiceMs) ? s.firstVoiceMs : -1 };
}

/** 頭の ms を除いた 16bit PCM の WAV（頭の 44 バイトを書き直す）。読めない WAV・ms が 0 以下か長さ以上はそのまま返す（決めたこと 125 (b)） */
function wavFrom(buffer, ms) {
  const p = pcmOf(buffer);
  if (!p || !fin(ms) || ms <= 0) return buffer;
  const cut = Math.round((p.rate * ms) / 1000);
  if (cut >= p.n) return buffer;
  const n = p.n - cut;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(p.rate, 24); b.writeUInt32LE(p.rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  buffer.copy(b, 44, p.body + cut * 2, p.body + p.n * 2);
  return b;
}

/**
 * 区間の始まりの時刻（決めたこと 124）: 録音バーの t0（「録っている時間」の時計）が数で、0 以上・その流れの前の区間の終わり −1 秒以上・
 * 会議の録った時間＋5 秒以下なら t0。違えばその流れの長さの積み（offsetMs）
 */
function segAtOf({ t0, prevEndMs, offsetMs, activeMs } = {}) {
  const fallback = fin(offsetMs) ? offsetMs : 0;
  if (!fin(t0) || t0 < 0) return fallback;
  if (fin(prevEndMs) && t0 < prevEndMs - 1000) return fallback;
  if (fin(activeMs) && t0 > activeMs + 5000) return fallback;
  return t0;
}
/** 2つの流れの会議の時計（決めたこと 140）: どちらかの流れの区間の終わりの一番遅い値（和でない）。streams = { mic: { endMs }, loopback: { endMs } } */
function clockOf(streams) {
  let best = 0;
  for (const s of Object.values(isPlain(streams) ? streams : {})) if (isPlain(s) && fin(s.endMs) && s.endMs > best) best = s.endMs;
  return best;
}

/**
 * PC の whisper の文（verbose_json の segments: [{ start, end, text }]。秒）→ parts（[{ ms, at }]）か null（決めたこと 128・S5 (a)）。
 * 文ごとに区間の文と同じ直し（clean）をかけ、区間の文（text。直した後）の中を前から順に探して位置を決める（直して空になった文は行にしない）。
 * 時刻が無い・最後の end と区間の長さが 2 秒より大きくずれる・見つからない文がある・数が 2〜PARTS_MAX の外・ms か at が増えない → null
 */
function partsOf(sentences, { text, durationMs, clean } = {}) {
  if (!Array.isArray(sentences) || sentences.length < 2 || typeof text !== 'string') return null;
  const fix = typeof clean === 'function' ? clean : (t) => String(t || '').trim();
  if (!sentences.every((s) => isPlain(s) && fin(s.start) && fin(s.end) && s.start >= 0 && s.end >= s.start)) return null;
  const lastEnd = sentences[sentences.length - 1].end * 1000;
  // 点検の直し I1（決めたこと 128 の改め。持ち主 2026-10-25「最後が無音でも文の時刻を使う（おすすめ）」）: 倒すのは最後の文が音声より 2 秒より長くはみ出すときだけ。
  // 最後の文が音声の終わりより前に終わる（最後が無音の区間。VAD が飛ばした・黙っていた）ときは、文の時刻を使う
  if (!fin(durationMs) || lastEnd > durationMs + 2000) return null;
  const parts = [];
  let cursor = 0;
  for (const s of sentences) {
    const c = String(fix(String(s.text || '')) || '').trim();
    if (!c) continue;
    const idx = text.indexOf(c, cursor);
    if (idx < 0) return null;
    const p = parts.length ? { ms: Math.round(s.start * 1000), at: idx } : { ms: 0, at: 0 };
    const prev = parts[parts.length - 1];
    if (prev && (p.ms <= prev.ms || p.at <= prev.at)) return null;
    parts.push(p);
    cursor = idx + c.length;
  }
  if (parts.length < 2 || parts.length > timeline.PARTS_MAX) return null;
  return timeline.checkParts(parts, text, durationMs);
}

/**
 * 回り込みの割合（決めたこと 129）: マイクの行の文（畳んだ形）の文字の3つ組のうち、相手の行のどれかの文に含まれるものの割合（0〜1）。
 * 畳んだ文が3字より短い・空・相手の行が無い → 0（短い相づちは自分の声として残す）
 */
function bleedOf(micText, loopTexts) {
  const grams = (s) => { const out = []; for (let i = 0; i + 3 <= s.length; i++) out.push(s.slice(i, i + 3)); return out; };
  const mic = hintFold(micText);
  if (mic.length < 3 || !Array.isArray(loopTexts)) return 0;
  const have = new Set();
  for (const t of loopTexts) for (const g of grams(hintFold(t))) have.add(g);
  if (!have.size) return 0;
  const g = grams(mic);
  return g.filter((x) => have.has(x)).length / g.length;
}

/**
 * 無音で止める見張りの合わせ（決めたこと 133）: 流れごとの区間の出来事 { src, kind: 'speech' | 'quiet' | 'end', endMs } → { st, feed }。
 * feed は quietStep に渡す出来事の並び。話し声はすぐ渡し（どちらの流れでも止めない側へ）、無音は「終わっていない流れの済んだ区間の終わりの小さい方」
 * （決まった時間）が最後の話し声より後のときだけ、そこまでを渡す。end はその流れが終わった（相手の声の取り込みが切れた）印で、以後は残りの流れだけで見る
 */
function quietUnion(st, ev) {
  const s0 = isPlain(st) ? st : {};
  const ends = { mic: 0, loopback: 0, ...(isPlain(s0.ends) ? s0.ends : {}) };
  const ended = { ...(isPlain(s0.ended) ? s0.ended : {}) };
  const next = { ends, ended, speech: fin(s0.speech) ? s0.speech : 0, fedSpeech: fin(s0.fedSpeech) ? s0.fedSpeech : 0, fed: fin(s0.fed) ? s0.fed : 0 };
  const e = isPlain(ev) ? ev : {};
  if (e.src !== 'mic' && e.src !== 'loopback') return { st: next, feed: [] };
  const end = fin(e.endMs) ? e.endMs : 0;
  next.ends[e.src] = Math.max(next.ends[e.src], end);
  if (e.kind === 'speech') next.speech = Math.max(next.speech, end);
  if (e.kind === 'end') next.ended[e.src] = true;
  const live = ['mic', 'loopback'].filter((k) => !next.ended[k]);
  const decided = live.length ? Math.min(...live.map((k) => next.ends[k])) : Math.max(next.ends.mic, next.ends.loopback);
  const feed = [];
  if (next.speech > next.fedSpeech) { feed.push({ kind: 'speech', endMs: next.speech }); next.fedSpeech = next.speech; }
  if (decided > next.fed && decided > next.speech) { feed.push({ kind: 'quiet', endMs: decided }); next.fed = decided; }
  return { st: next, feed };
}

/**
 * 2つの流れの会議の止まりの見張り（決めたこと 141）: { spanMs, n }（音のある空の区間の長さの和と数）。文のある区間 → 0 に戻る・
 * 音のある空 → 足す・音の無い空 → そのまま。和が STALL_SPAN_MS 以上で区間が 2 つ以上なら stall（区間の数では決めない）
 */
function stallStepMs(st, { text, levelDbfs, durationMs } = {}) {
  const s0 = isPlain(st) ? st : {};
  const cur = { spanMs: fin(s0.spanMs) && s0.spanMs > 0 ? s0.spanMs : 0, n: Number.isSafeInteger(s0.n) && s0.n > 0 ? s0.n : 0 };
  if (text) return { st: { spanMs: 0, n: 0 }, stall: false };
  if (!(Number(levelDbfs) > STALL_MIN_DBFS)) return { st: cur, stall: false };
  const next = { spanMs: cur.spanMs + (fin(durationMs) && durationMs > 0 ? durationMs : 0), n: cur.n + 1 };
  return { st: next, stall: next.spanMs >= STALL_SPAN_MS && next.n >= 2 };
}

// ---------------------------------------------------------------- 0.15.1 GV-1（D126）: PC の中の文字起こしを GPU 版に
// 取り込んだ GPU 版の組（engine-manifest の vulkan: true）は、いつも今と同じ引数で起こす（0.15.1 GV-2b・第9版: -ng を足さない・印を付けない）。
// GPU を使えなければ whisper が同じプロセスのまま CPU で計算する。準備までの whisper の記録の行で、どちらで計算したかを見分け、engine.log に1行書くだけ。
// 理由の符号は決まった 3 つだけ（記録の行）
const GPU_WHY = Object.freeze(['none', 'init-failed', 'lost']);
// 見分けの印の決まった字（計画の G15: 配る zip の whisper.dll・ggml-vulkan.dll の中の書式から作った）。formats は engine-smoke が
// DLL の中にあることを照らす書式の字。印を変えるときはここ1か所だけ（VR16）
const GPU_LOG_MARKS = Object.freeze({
  using: 'whisper_backend_init_gpu: using Vulkan',            // GPU の行（whisper_backend_init_gpu: using Vulkan0 backend）
  failed: 'whisper_backend_init_gpu: failed to initialize',   // 失敗の行（ほかの部品の failed to initialize は見ない）
  noGpu: 'whisper_backend_init_gpu: no GPU found',            // 装置が無い行（none と同じ扱い）
  lost: Object.freeze(['ggml_vulkan: device lost on', 'ErrorDeviceLost']),   // 落ちた行（含む行。ほかより先に見る）
  device: 'ggml_vulkan: ',                                    // 装置の行の頭（ggml_vulkan: <番号> = <名前> (<ドライバの名前>) | uma: …）
  deviceEnd: ' | uma:',
  formats: Object.freeze({
    'whisper.dll': Object.freeze(['whisper_backend_init_gpu', '%s: using %s backend', '%s: failed to initialize %s backend', '%s: no GPU found', '%s: use gpu    = %d']),
    'ggml-vulkan.dll': Object.freeze(['ggml_vulkan: %zu = %s (%s) | uma: %d', 'ggml_vulkan: device lost on %s', 'ErrorDeviceLost']),
  }),
});

/**
 * GPU の形で起こした whisper の、準備までの標準エラーの行 → { state: 'gpu' | 'none' | 'init-failed' | 'lost', device }。
 * 落ちた行 → lost、失敗の行 → init-failed、GPU の行 → gpu、どれも無い（no GPU found・Vulkan を読めない）→ none。
 * device は使った装置（using Vulkan<番号>）の行の名前（ドライバの名前の括弧を除く）。無ければ ''。文字でない値と途中で切れた行は無いものとする
 */
function gpuLogState(lines) {
  const K = GPU_LOG_MARKS;
  const ls = (Array.isArray(lines) ? lines : []).filter((l) => typeof l === 'string').map((l) => l.replace(/\s+$/, ''));
  let state = 'none';
  if (ls.some((l) => K.lost.some((m) => l.includes(m)))) state = 'lost';
  else if (ls.some((l) => l.startsWith(K.failed))) state = 'init-failed';
  else if (ls.some((l) => l.startsWith(K.using))) state = 'gpu';
  const use = ls.map((l) => (l.startsWith(K.using) ? /^(\d+) /.exec(l.slice(K.using.length)) : null)).find(Boolean);
  const devs = ls.map((l) => {
    if (!l.startsWith(K.device)) return null;
    const rest = l.slice(K.device.length);
    const end = rest.indexOf(K.deviceEnd);   // 0.15.1 GV-2b（点検の軽微 8）: 名前の終わりの字は GPU_LOG_MARKS.deviceEnd から
    return end > 0 ? /^(\d+) = (.*)$/.exec(rest.slice(0, end)) : null;
  }).filter(Boolean);
  const dev = (use && devs.find((d) => d[1] === use[1])) || devs[0];
  let device = '';
  if (dev) {
    const name = dev[2].replace(/\s+$/, '');
    const cut = name.lastIndexOf(' (');
    device = (cut > 0 ? name.slice(0, cut) : name).trim();
  }
  return { state, device };
}

// 記録の行に入れる名前。パスの形（\・/）と行を割る字を除き、100 字まで。空なら 不明
const gpuLogText = (v) => String(v == null ? '' : v).replace(/[\\/\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) || '不明';
/**
 * engine.log の「文字起こしの計算:」の行（決めたこと 55。0.15.1 GV-2b・第9版で2つの形にした）。kind: 'gpu' | 'cpu'。info: { device, why }。
 * 理由の符号が GPU_WHY の外・知らない kind は ''（書かない）。パス・利用者名・ドライバの版は入れない
 */
function gpuLogLine(kind, info = {}) {
  const o = isPlain(info) ? info : {};
  if (kind === 'gpu') return `文字起こしの計算: GPU（${gpuLogText(o.device)}）`;
  if (kind === 'cpu') return GPU_WHY.includes(o.why) ? `文字起こしの計算: CPU（GPU を使えませんでした: 理由 ${o.why}）` : '';
  return '';
}

// ---------------------------------------------------------------- 0.22.3 Task D1（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 1〜8・10・11・13。純粋な部品）
// PC の中の文字起こしが「遅い」「できない」ときの手がかり。記録の行はどれも符号・数・決まった語と装置の名前だけ。表は Task D0 の CI の記録
// （run 49098119460。本物の whisper.cpp 1.9.5 の Vulkan 版の組）で決めた（計画の「作ったときの裁定（Task D0）」）。

// 消す字の決まり（計画の「消す字の決まり」。決めたこと 3・4）。凍らせた表はここ1か所
const ENGINE_LOG_RULES = Object.freeze({
  // 7 の決まった頭（D0-5）
  heads: Object.freeze(['whisper_', 'ggml_', 'load_backend: ', 'register_backend: ', 'system_info: ', 'main: ']),
  // 7 の凍らせた1行まるごとの形（頭で通らない行だけ。D0-6。terminate は MSVC の組に無いので入れない）
  forms: Object.freeze([
    /^(?:\S{1,160}: )?GGML_ASSERT\(.{1,200}\) failed$/,
    /^WARNING: failed to allocate \d{1,9}\.\d{2} MB of pinned memory$/,
    /^WARNING: failed to free pinned memory: memory not in map$/,
  ]),
  lost: 'device lost on',            // device lost の3つの形に共通の字（この行のすぐ後の続きの行だけ通す）
  cont: /^ {2}\S/,                   // 続きの行（GGML_LOG_CONT の「  node …」「  total: …」）
  vad: Object.freeze(['Including segment', 'vad_segment_info']),   // VAD の区間ごとの行（書かずに数える）
  keepModel: /^ggml-[a-z0-9._-]{1,40}\.bin$/,                      // 3: 引用の中で残すモデルの名前
  keepFile: /^[A-Za-z0-9._-]{1,60}\.(dll|bin|exe|cpp|c|h)(:\d+)?:?$/,   // 4: 場所の語で残すファイルの名前（GGML_ASSERT の頭の <ファイル>:<行>: も）
  inMax: 300, outMax: 240, partMax: 2000, head: 80, tail: 80, dumpMax: 40,
});
const HIDDEN = '（伏せた）';
const PLACE_HIDDEN = '（場所）';
// 1: 制御の字（タブのほか）を除き、300 字で切る（輪に入れるとき）
function engineLineIn(s) {
  return String(s ?? '').replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g, '').slice(0, ENGINE_LOG_RULES.inMax);
}
// 輪: 準備までの頭の行（80 行）と最後の行（80 行）。行ごとに起こしてからのミリ秒。行の切れ端は終わりの 2000 字まで
function engineRing() { return { head: [], tail: [], part: '', seq: 0, headOpen: true }; }
/** (ring, 字の塊, 起こしてからのミリ秒) → 入れた行（1 を当てた字）の並び */
function engineRingAdd(ring, chunk, ms) {
  const R = ENGINE_LOG_RULES;
  const parts = (String(ring.part || '') + String(chunk ?? '')).split(/\r?\n/);
  ring.part = parts.pop().slice(-R.partMax);
  const out = [];
  for (const raw of parts) {
    const ent = { seq: ring.seq++, ms, line: engineLineIn(raw) };
    if (ring.headOpen && ring.head.length < R.head) ring.head.push(ent);
    ring.tail.push(ent);
    if (ring.tail.length > R.tail) ring.tail.shift();
    out.push(ent.line);
  }
  return out;
}
/** 輪の行を順に（頭と終わりを重ねずに）。終わらなかった切れ端も最後の行にする */
function engineRingEntries(ring) {
  if (!ring || typeof ring !== 'object') return [];
  const seen = new Set();
  const out = [];
  for (const x of [...(ring.head || []), ...(ring.tail || [])]) if (!seen.has(x.seq)) { seen.add(x.seq); out.push(x); }
  out.sort((a, b) => a.seq - b.seq);
  if (ring.part) out.push({ seq: ring.seq, ms: ring.partMs, line: engineLineIn(ring.part) });
  return out;
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 1 行に 2〜8 を当てる。通れば { text, lost, cont }、落とすなら null。印（（伏せた）など）は \u0000<番号>\u0000 で置いて 6 の照らしから外す
function scrubEngineLine(raw, ctx, names, contOk) {
  const R = ENGINE_LOG_RULES;
  let t = raw;
  if (ctx.manual === true && /prompt|text/.test(t)) return null;   // 手のパスの prompt・text の行
  const subs = [];
  const mark = (out) => `\u0000${subs.push(out) - 1}\u0000`;
  t = scrubPlaces(t, ctx, names, mark);
  if (t === null) return null;
  // 6: 0x20〜0x7E（とタブ）の外の字が残る行は書かない（印の字は数えない）
  if (!/^[\t\x20-\x7e]*$/.test(t.replace(/\u0000\d+\u0000/g, ''))) return null;
  const text = t.replace(/\u0000(\d+)\u0000/g, (_, i) => subs[Number(i)]);
  // 7: 決まった頭・凍らせた形・device lost のすぐ後の続きの行だけ
  const head = R.heads.some((h) => text.startsWith(h)) || R.forms.some((f) => f.test(text));
  const cont = !head && contOk && R.cont.test(text);
  if (!head && !cont) return null;
  return { text: text.slice(0, R.outMax), lost: head && text.includes(R.lost), cont };
}
// 消す字の決まりの 2〜5（合い言葉の道・引用の中・\ か / を含む語・名前）。印は mark で置く。2 字以下の名前の語を含む行は null。
// whisper の行（engineLines）と［診断を書き出す］の記録の行（diagExportText: Task D5）が使う
function scrubPlaces(t, ctx, names, mark) {
  const R = ENGINE_LOG_RULES;
  // 2: 合い言葉の道
  if (typeof ctx.secret === 'string' && ctx.secret.length >= 8) t = t.split(ctx.secret).join(mark(HIDDEN));
  // 3: 引用の中を丸ごと（モデルの名前は残す）
  t = t.replace(/'([^']*)'|"([^"]*)"|「([^」]*)」/g, (m, a, b, c) => {
    const inner = a ?? b ?? c;
    if (!inner) return m;
    const last = inner.replace(/\u0000\d+\u0000/g, '').split(/[\\/]/).pop();
    const out = R.keepModel.test(last) ? (/[\\/]/.test(inner) ? `…\\${last}` : last) : HIDDEN;
    return `${m[0]}${mark(out)}${m[m.length - 1]}`;
  });
  // 4: \ か / を含む語を丸ごと（ファイルの名前は残す。/ か \ だけの語は残す）
  t = t.split(/(\s+)/).map((tok) => {
    const lit = tok.replace(/\u0000\d+\u0000/g, '');
    if (!/[\\/]/.test(lit) || /^[\\/]+$/.test(tok)) return tok;
    const last = lit.split(/[\\/]/).pop();
    return mark(R.keepFile.test(last) ? `…\\${last}` : PLACE_HIDDEN);
  }).join('');
  // 5: 名前（英数字の切れ目で。2 字以下はその語を含む行ごと書かない）
  for (const n of names) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escRe(n.v)}(?![A-Za-z0-9])`, 'gi');
    if (n.v.length <= 2) { if (re.test(t.replace(/\u0000\d+\u0000/g, ' '))) return null; continue; }
    t = t.replace(re, () => mark(n.label));
  }
  return t;
}
function engineNames(ctx) {
  const list = Array.isArray(ctx.names) ? ctx.names : [];
  const out = [];
  list.forEach((v, i) => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s && !out.some((x) => x.v.toLowerCase() === s.toLowerCase())) out.push({ v: s, label: i < 2 ? '（利用者）' : '（PC）' });
  });
  return out.sort((a, b) => b.v.length - a.v.length);   // 長い名前から（desk-qz81.corp を desk-qz81 より先に）
}
/**
 * whisper-server の標準エラーの行（[{ ms, line }] か字）→ { lines: ['+12.3s <行>'], rule: 決まりで落とした数, cap: 上限で落とした数 }。
 * ctx = { secret, names: [利用者名, USERPROFILE の最後の名前, COMPUTERNAME, os.hostname()], manual, max（既定 40） }。値は書かない
 */
function engineLines(entries, ctx) {
  const c = isPlain(ctx) ? ctx : {};
  const names = engineNames(c);
  const max = Number.isInteger(c.max) && c.max > 0 ? c.max : ENGINE_LOG_RULES.dumpMax;
  const kept = [];
  let rule = 0;
  let vad = 0;
  let contOk = false;
  for (const x of Array.isArray(entries) ? entries : []) {
    const raw = engineLineIn(typeof x === 'string' ? x : x && typeof x.line === 'string' ? x.line : '');
    if (!raw.trim()) { contOk = false; continue; }
    if (ENGINE_LOG_RULES.vad.some((v) => raw.includes(v))) { vad++; contOk = false; continue; }
    const r = scrubEngineLine(raw, c, names, contOk);
    if (!r) { rule++; contOk = false; continue; }
    const ms = x && typeof x === 'object' && fin(x.ms) && x.ms >= 0 ? x.ms : null;
    kept.push(ms === null ? r.text : `+${(ms / 1000).toFixed(1)}s ${r.text}`);
    contOk = r.lost || (contOk && r.cont);
  }
  if (vad) kept.push(`VAD の区間の行 ${vad}`);
  const cap = Math.max(0, kept.length - max);
  return { lines: kept.slice(-max), rule, cap };
}

// 段の印（決めたこと 2。D0-7）。準備の前の行だけを見る（準備の後の VAD の読み込みでも no GPU found が出る: D0-2）
const BOOT_STAGE_MARKS = Object.freeze({
  backend: /^load_backend: loaded \S{1,40} backend from /,
  model: /^\w{1,80}: loading model from '/,
  gpu: /^whisper_backend_init_gpu: (using \S{1,40} backend|no GPU found|failed to initialize \S{1,40} backend)$/,
});
const BOOT_STAGE_ORDER = Object.freeze(['first', 'backend', 'model', 'gpu']);
const BOOT_STAGE_LABEL = Object.freeze({ first: '最初の字', backend: '部品', model: 'モデル', gpu: 'GPU の準備' });
function bootStageOf(line) {
  if (typeof line !== 'string') return null;
  const l = line.replace(/\s+$/, '');
  for (const k of ['backend', 'model', 'gpu']) if (BOOT_STAGE_MARKS[k].test(l)) return k;
  return null;
}
/** (段, 行（null は「字が来た」）, 起こしてからのミリ秒) → 新しい段 { first, backend（最後の物）, model, gpu（最初の物）, last } */
function bootStageStep(st, line, ms) {
  const s = { ...(isPlain(st) ? st : {}) };
  if (!fin(ms)) return s;
  if (!fin(s.first)) s.first = ms;
  if (typeof line !== 'string') return s;
  s.last = ms;
  const k = bootStageOf(line);
  if (k === 'backend' || (k && !fin(s[k]))) s[k] = ms;
  return s;
}
const secText = (ms) => (fin(ms) && ms >= 0 ? (ms / 1000).toFixed(1) : '分からない');
const nthText = (n) => (Number.isSafeInteger(n) && n > 0 ? String(n) : '分からない');
/** 準備ができた行（決めたこと 2） */
function bootReadyLine(st, readyMs, n) {
  const s = isPlain(st) ? st : {};
  const last = fin(s.last) ? `${secText(s.last)} 秒` : '分からない';
  return `文字起こしエンジン: 準備ができました（起こしてから ${secText(readyMs)}${fin(readyMs) ? ' 秒' : ''}。`
    + `最初の字 ${secText(s.first)}・部品 ${secText(s.backend)}・モデル ${secText(s.model)}・GPU の準備 ${secText(s.gpu)}・最後の行 ${last}・この起動で ${nthText(n)} 回目）`;
}
/** 起動の時間切れの行（決めたこと 1）。o = { alive, n, limitSec } */
// 最後に見た段の名前（first|backend|model|gpu。無ければ ''）。起動の時間切れの行と［状態をコピー］の最後のエンジンの誤り（Task D4）
const bootStageLast = (st) => { const s = isPlain(st) ? st : {}; return [...BOOT_STAGE_ORDER].reverse().find((x) => fin(s[x])) || ''; };
function bootTimeoutLine(st, nowMs, o) {
  const s = isPlain(st) ? st : {};
  const k = bootStageLast(s);
  const since = (ms) => (fin(ms) && fin(nowMs) ? `${secText(nowMs - ms)} 秒` : '分からない');
  const oo = isPlain(o) ? o : {};
  return `文字起こしエンジン: 起動が ${nthText(oo.limitSec)} 秒で終わりませんでした（最後に見た段: ${k ? BOOT_STAGE_LABEL[k] : '分からない'}・`
    + `そこから ${k ? since(s[k]) : '分からない'}・最後の行から ${since(s.last)}・プロセス: ${oo.alive ? '動いている' : '終わった'}・この起動で ${nthText(oo.n)} 回目）`;
}

// エンジンの形の行（決めたこと 5）。書式の字は D0 で DLL にあった字（engine-smoke が照らす: D0-8）。装置の行（DEBUG）は本物の GPU の PC で
// 出るかを確かめていない（D0-3）ので、無ければ装置の項目を書かない
const ENGINE_SHAPE_MARKS = Object.freeze({
  using: /^whisper_backend_init_gpu: using ([A-Za-z][A-Za-z0-9_-]{0,20}) backend$/,
  noGpu: 'whisper_backend_init_gpu: no GPU found',
  failed: 'whisper_backend_init_gpu: failed to initialize ',
  device: /^ggml_vulkan: (\d{1,2}) = (.{1,200}?) \| uma: /,
  flashAttn: /: flash attn = (\S+)$/,
  backend: /^load_backend: loaded CPU backend from .*?[\\/]?(ggml-cpu(?:-[a-z0-9_]{1,20})?)\.dll$/i,
  fp16: Object.freeze(['0', '1', 'dot2']),
  matrix: Object.freeze(['none', 'KHR_coopmat', 'NV_coopmat2', 'NV_coopmat2v']),
  envHeads: /^(GGML_VK_|VK_)[A-Za-z0-9_]{0,60}$/i,
  envMax: 10,
  deviceName: /^[A-Za-z0-9()®™ .,_+-]{1,80}$/,
  formats: Object.freeze({
    'ggml-vulkan.dll': Object.freeze(['ggml_vulkan: %zu = %s (%s) | uma: %d | fp16: %s | bf16: %d | fp4: %d | warp size: %zu | shared memory: %d | int dot: %d | matrix cores: %s']),
    'whisper.dll': Object.freeze(['%s: using %s backend', '%s: no GPU found', '%s: failed to initialize %s backend', '%s: flash attn = %d', "%s: loading model from '%s'"]),
    'ggml.dll': Object.freeze(['%s: loaded %s backend from %s']),
  }),
});
const UNKNOWN = '分からない';
/** 準備までの標準エラーの行 → 形。o = { env, manual, model（取り込んだ組のモデルのファイル） } */
function engineShapeOf(lines, o) {
  const M = ENGINE_SHAPE_MARKS;
  const oo = isPlain(o) ? o : {};
  const ls = (Array.isArray(lines) ? lines : []).filter((l) => typeof l === 'string').map((l) => l.replace(/\s+$/, ''));
  const use = ls.map((l) => M.using.exec(l)).find(Boolean);
  const failed = ls.some((l) => l.startsWith(M.failed));
  let gpu = null;
  if (use && !failed) {
    const idx = /(\d{1,2})$/.exec(use[1]);
    const devs = ls.map((l) => (M.device.test(l) ? l : null)).filter(Boolean);
    const dl = (idx && devs.find((l) => M.device.exec(l)[1] === idx[1])) || null;
    let device = null;
    if (dl) {
      const m = M.device.exec(dl);
      let name = m[2].replace(/\s+$/, '');
      const cut = name.lastIndexOf(' (');
      if (cut > 0) name = name.slice(0, cut).trim();
      const field = (k) => { const f = new RegExp(`\\| ${k}: (\\S+)`).exec(dl); return f ? f[1] : ''; };
      device = {
        name: M.deviceName.test(name) ? name : UNKNOWN,
        fp16: M.fp16.includes(field('fp16')) ? field('fp16') : UNKNOWN,
        intDot: ['0', '1'].includes(field('int dot')) ? field('int dot') : UNKNOWN,
        matrix: M.matrix.includes(field('matrix cores')) ? field('matrix cores') : UNKNOWN,
      };
    }
    gpu = { backend: use[1], device };
  }
  const fa = ls.map((l) => M.flashAttn.exec(l)).filter(Boolean).pop();
  const be = ls.map((l) => M.backend.exec(l)).filter(Boolean).pop();
  const manual = oo.manual === true;
  let model = UNKNOWN;
  if (manual) model = '手で選んだモデル';
  else if (typeof oo.model === 'string') {
    const mm = /^ggml-([a-z0-9._-]{1,40})\.bin$/.exec(oo.model.split(/[\\/]/).pop());
    if (mm) model = mm[1];
  }
  const env = isPlain(oo.env) ? Object.keys(oo.env).filter((k) => M.envHeads.test(k)).sort() : [];
  return {
    gpu,
    flashAttn: fa && ['0', '1'].includes(fa[1]) ? fa[1] : UNKNOWN,
    cpu: be ? (be[1].toLowerCase() === 'ggml-cpu' ? 'ggml-cpu' : be[1].slice(9).toLowerCase()) : UNKNOWN,
    model, manual, env,
  };
}
function engineShapeLine(s) {
  const sh = isPlain(s) ? s : engineShapeOf([], {});
  const g = sh.gpu;
  const gpuText = !g ? 'CPU だけ'
    : g.device ? `${g.backend}（${g.device.name}・fp16 ${g.device.fp16}・int dot ${g.device.intDot}・matrix cores ${g.device.matrix}）` : g.backend;
  const env = Array.isArray(sh.env) ? sh.env : [];
  const max = ENGINE_SHAPE_MARKS.envMax;
  const envText = !env.length ? 'なし' : `${env.slice(0, max).join(' ')}${env.length > max ? ` ほか ${env.length - max}` : ''}`;
  return `文字起こしエンジンの形: ${gpuText}・flash attn ${sh.flashAttn}・CPU の部品 ${sh.cpu}・モデル ${sh.model}・${sh.manual ? '手のパス' : '取り込んだ組'}・環境の変数 ${envText}`;
}

// 計算の場の様子（決めたこと 6）。比べるのは電源・上限の段・窓・録音バー（メモリは比べない）
function speedBucket(v) {
  if (!fin(v) || v < 0) return UNKNOWN;
  return v >= 100 ? '100%' : v >= 80 ? '80〜99%' : v >= 50 ? '50〜79%' : '50% 未満';
}
const GIB = 2 ** 30;
function placeOf(o) {
  const x = isPlain(o) ? o : {};
  const mem = fin(x.free) && fin(x.total) && x.free >= 0 && x.total > 0 ? `${(x.free / GIB).toFixed(1)} GB／${(x.total / GIB).toFixed(1)} GB` : UNKNOWN;
  return {
    power: x.battery === true ? '電池' : x.battery === false ? 'AC' : UNKNOWN,
    speed: speedBucket(x.speedLimit),
    raw: fin(x.speedLimit) ? x.speedLimit : null,   // 比べには使わない（段で比べる: 70 と 72 は同じ）
    win: ['前', '後ろ', '最小化'].includes(x.win) ? x.win : UNKNOWN,
    bar: ['出ている', '隠した', '無い'].includes(x.bar) ? x.bar : UNKNOWN,
    mem,
  };
}
const placeLine = (p) => `計算の場の様子: 電源 ${p.power}・CPU の速さの上限 ${p.speed}・本体の窓 ${p.win}・録音バー ${p.bar}・メモリの空き ${p.mem}`;
const placeSame = (a, b) => Boolean(a && b) && ['power', 'speed', 'win', 'bar'].every((k) => a[k] === b[k]);

// 区間の速さ（処理÷音声）の中央と最大の字（会議のまとめと［状態をコピー］の最後の会議の行: Task D4）
function localSpeedText(speeds) {
  const sp = (Array.isArray(speeds) ? speeds : []).filter((v) => fin(v) && v >= 0).sort((a, b) => a - b);
  const x = (v) => `${v.toFixed(2)} 倍`;
  return {
    med: !sp.length ? UNKNOWN : x(sp.length % 2 ? sp[(sp.length - 1) / 2] : (sp[sp.length / 2 - 1] + sp[sp.length / 2]) / 2),
    max: sp.length ? x(sp[sp.length - 1]) : UNKNOWN,
  };
}
// 会議の終わりのまとめ（決めたこと 8）。st = { n, speeds（処理÷音声）, late, fail, audible, battery, behind, slow, slowWhy }
function meetingLocalSummary(st) {
  if (!isPlain(st) || !Number.isSafeInteger(st.n) || st.n <= 0) return '';
  const { med, max } = localSpeedText(st.speeds);
  const k = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const why = typeof st.slowWhy === 'string' && /^[a-z0-9-]{1,20}$/.test(st.slowWhy) ? st.slowWhy : UNKNOWN;
  return `ローカル AI の文字起こしのまとめ: 区間 ${st.n}・速さ 中央 ${med}・最大 ${max}・時間切れ ${k(st.late)}・失敗 ${k(st.fail)}・音のある空 ${k(st.audible)}`
    + `・電池の間 ${k(st.battery)}・本体が後ろの間 ${k(st.behind)}・遅い PC ${st.slow === true ? `あり（${why}）` : 'なし'}`;
}

// GPU の ID とドライバの版（決めたこと 10。app.getGPUInfo('basic') の答え）。3 つまで。名前は書かない
function gpuInfoOf(info) {
  const list = isPlain(info) && Array.isArray(info.gpuDevice) ? info.gpuDevice : [];
  const hex = (v) => (Number.isInteger(v) && v >= 0 && v <= 0xffff ? v.toString(16).padStart(4, '0') : null);
  const out = [];
  for (const d of list) {
    if (out.length >= 3 || !isPlain(d)) continue;
    const v = hex(d.vendorId);
    const id = hex(d.deviceId);
    if (!v || !id) continue;
    const ver = typeof d.driverVersion === 'string' && /^\d{1,5}(\.\d{1,6}){1,4}$/.test(d.driverVersion) ? d.driverVersion : UNKNOWN;
    out.push(`${v}:${id}${d.active === true ? '（使用中）' : ''}・ドライバ ${ver}`);
  }
  return `GPU: ${out.length ? out.join('、') : UNKNOWN}`;
}

// ［状態をコピー］の計算の行のドライバの版（Task D4）: 使用中の装置（無ければ装置が1つだけのときのその装置）の版。形が違えば ''
function gpuDriverOf(info) {
  const list = (isPlain(info) && Array.isArray(info.gpuDevice) ? info.gpuDevice : []).filter(isPlain);
  const d = list.find((x) => x.active === true) || (list.length === 1 ? list[0] : null);
  return d && typeof d.driverVersion === 'string' && /^\d{1,5}(\.\d{1,6}){1,4}$/.test(d.driverVersion) ? d.driverVersion : '';
}

// 画面のドライバのリセット（決めたこと 11）。wevtutil の引数（シェルを通さない）と、答えの XML から Display の 4101 の時刻だけを読む（本文は読まない）
const TDR_ARGS = Object.freeze(['qe', 'System', "/q:*[System[Provider[@Name='Display'] and (EventID=4101) and TimeCreated[timediff(@SystemTime) <= 600000]]]", '/c:10', '/rd:true', '/f:xml']);
function tdrTimesOf(xml) {
  if (typeof xml !== 'string') return [];
  const out = new Set();
  for (const ev of xml.match(/<Event[\s>][\s\S]*?<\/Event>/g) || []) {
    if (!/<Provider\s+Name=['"]Display['"]/.test(ev) || !/<EventID(?:\s[^>]*)?>4101<\/EventID>/.test(ev)) continue;
    const m = /<TimeCreated\s+SystemTime=['"](\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z)['"]/.exec(ev);
    if (!m) continue;
    const t = new Date(m[1].replace(/(\.\d{3})\d+Z$/, '$1Z'));
    if (!Number.isNaN(t.getTime())) out.add(t.toISOString());
  }
  return [...out].sort();
}
const localClock = (iso) => { const d = new Date(iso); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };
/** (時刻の並び, 前に書いた時刻) → { line, seen, n }。前に書いた時刻と同じ物は数えない */
function tdrLine(times, seen) {
  const was = new Set(Array.isArray(seen) ? seen : []);
  const fresh = (Array.isArray(times) ? times : []).filter((t) => typeof t === 'string' && !was.has(t)).sort();
  const all = [...was, ...fresh].slice(-50);
  const line = fresh.length ? `画面のドライバのリセット: 前の 10 分に ${fresh.length} 回（最後 ${localClock(fresh[fresh.length - 1])}）` : '画面のドライバのリセット: 前の 10 分に 0 回';
  return { line, seen: all, n: fresh.length };
}
const tdrFailLine = (e) => `画面のドライバのリセット: 読めませんでした（${e && typeof e.code === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(e.code) ? e.code : 'x'}）`;

// CPU の時間（決めたこと 13。第4版: 生の数だけ。読み方はヘルプ）
const CPU_WHY = Object.freeze(['timeout', 'no-ps', 'x']);
function cpuTimeLine(a, b, threads, why) {
  const H = '文字起こしエンジンの CPU の時間: ';
  if (why !== undefined && why !== null) return `${H}読めませんでした（${CPU_WHY.includes(why) ? why : 'x'}）`;
  const ok = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 999999999999999;
  if (!ok(a) || !ok(b)) return `${H}読めませんでした（x）`;
  const t = Number.isInteger(threads) && threads >= 1 && threads <= 64 ? threads : UNKNOWN;
  return `${H}5 秒前 ${a} ms・1 秒前 ${b} ms・差 ${b - a} ms（4 秒の間）・スレッド ${t}`;
}
// 0.22.3 Task Q（決めたこと 14 の 2・4）: 省エネの印の命令と答えの符号の形。名前は exe の名前から .exe を外した物（場所は送らない）
const QOS_CODE_RE = /^(ok|ready|clm|type|gone|name|x|err-\d{1,10})$/;
function qosCommand(id, pid, name) {
  const base = typeof name === 'string' ? name.split(/[\\/]/).pop().replace(/\.exe$/i, '') : '';
  if (!(Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(pid) && pid > 0) || !base || base.length > 200) return null;
  return `qos ${id} ${pid} ${Buffer.from(base, 'utf8').toString('base64')}`;
}
const qosPrepCommand = (id) => (Number.isSafeInteger(id) && id > 0 ? `qos-prep ${id}` : null);
function cpuCommand(id, pid) {
  return Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(pid) && pid > 0 ? `cpu ${id} ${pid}` : null;
}

// 困ったときの末尾の書き出しの上限（決めたこと 3・AQ2213-7）: プロセスごと 2・会議ごと 6・直近 24 時間で 20（メモリだけ）。
// 超えたら、その組（プロセス・会議・24 時間）で1回だけ note（「上限に達したので書きませんでした」の行）
const DUMP_CAPS = Object.freeze({ proc: 2, meeting: 6, day: 20, dayMs: 86400000 });
/** (全体の数え, このプロセスの数え { n, noted }, { meeting: 会議の印か null, now }) → { ok, why: ''|'proc'|'meeting'|'24h', note, st, proc } */
function dumpGate(st, proc, o) {
  const C = DUMP_CAPS;
  const s = isPlain(st) ? st : {};
  const now = isPlain(o) && fin(o.now) ? o.now : 0;
  const mid = isPlain(o) && o.meeting !== undefined ? o.meeting : null;
  const day = (Array.isArray(s.day) ? s.day : []).filter((t) => fin(t) && now - t < C.dayMs);
  const pr = { n: isPlain(proc) && Number.isSafeInteger(proc.n) ? proc.n : 0, noted: Boolean(isPlain(proc) && proc.noted) };
  const mt = mid !== null && isPlain(s.meeting) && s.meeting.id === mid ? { ...s.meeting } : { id: mid, n: 0, noted: false };
  const dayNoted = Boolean(s.dayNoted) && day.length >= C.day;
  const why = pr.n >= C.proc ? 'proc' : (mid !== null && mt.n >= C.meeting) ? 'meeting' : day.length >= C.day ? '24h' : '';
  if (!why) {
    return { ok: true, why, note: false, proc: { n: pr.n + 1, noted: pr.noted },
      st: { day: [...day, now], meeting: mid === null ? (isPlain(s.meeting) ? s.meeting : null) : { ...mt, n: mt.n + 1 }, dayNoted } };
  }
  const note = why === 'proc' ? !pr.noted : why === 'meeting' ? !mt.noted : !dayNoted;
  return { ok: false, why, note, proc: why === 'proc' ? { ...pr, noted: true } : pr,
    st: { day, meeting: why === 'meeting' ? { ...mt, noted: true } : (mid === null ? (isPlain(s.meeting) ? s.meeting : null) : mt), dayNoted: why === '24h' ? true : dayNoted } };
}
const DUMP_LABEL = Object.freeze({ crash: '落ちた', boot: '起動の時間切れ', late: '計算の時間切れ', stall: '止まり' });
const DUMP_CAP_LABEL = Object.freeze({ proc: 'プロセス', meeting: '会議', '24h': '24 時間' });

// ---------------------------------------------------------------- 0.22.3 Task D5（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 12・AQ2213-12・「［診断を書き出す］の中身」）
// ［診断を書き出す］のファイルの字（純粋。main は読んだ engine.log の終わりと、［状態をコピー］と同じ字と、設定を渡すだけ）。
// 記録の行は「許した行の頭」（DIAG_LOG_HEADS）に当たる行だけを、自由な字を切って（DIAG_FREE_TAIL）、消す字の決まりの 1〜5 とメール・辞書の語で伏せ直して書く。
// 表は 0.22.3 を作る時の src/main.js の engineLog( の頭を全部挙げて選んだ（作ったときの裁定 D0-9・DG-R22）。表に無い頭の行は「ほかの行」に数えるだけ
const DIAG_LOG_HEADS = Object.freeze({
  heads: Object.freeze([
    // 起動と版
    '起動: ', '2つ目の起動: ',
    // エンジン
    '文字起こしエンジン', '取り込んだエンジン', 'トレイからエンジンを停止', 'エンジンの記録の末尾', '常駐の PowerShell: ',
    // 文字起こし
    '文字起こし: ', '文字起こしの経路: ', '文字起こしの状態: ', '文字起こしの速さ: ', '文字起こしの計算: ', '文字起こしの接続: ', '文字起こしを後回しにした: ',
    '文字起こしの準備: ',   // 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の F4）: エンジンの準備の様子（符号と秒だけ）
    '手元の文字起こし', '音の無い区間: ', '認識ヒントの繰り返し: ', '復旧の文字起こし',
    // 電源・様子・GPU（0.22.3 の行。会議のまとめの頭は 0.22.0 の決めたこと 6 にそろえた: 裁定 DG-R3）
    '計算の場の様子: ', '電源: ', 'GPU: ', '画面のドライバのリセット: ', 'ローカル AI の文字起こしのまとめ: ', '診断を書き出',
    // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R7・FM-9）: ［バグを報告する］の行（受付の番号・数・符号だけ。次の報告で前に送れたかが分かる）
    'バグの報告',
  ]),
  forms: Object.freeze([/^区間 [A-Za-z0-9_-]{1,20}[:（]/]),
  // 今の会議中の電源の行（1行まるごと）
  whole: Object.freeze(['会議: スリープで一時停止を頼んだ', '会議: 復帰したが一時停止になっていないので頼み直した']),
});
function diagHeadOk(body) {
  const b = String(body ?? '');
  const H = DIAG_LOG_HEADS;
  return H.heads.some((h) => b.startsWith(h)) || H.forms.some((f) => f.test(b)) || H.whole.includes(b);
}
// 自由な字を切る（点検 H1）。許した行の中のどこにあっても当てる
const DIAG_FREE_TAIL = Object.freeze({
  exit: /^(.*?が終了しました \(code -?\d{1,12}\))/,
  // engineExitHint の返す 5 つの文（終了の行の後ろがどれかで終われば「。<その文>」を残す）
  exitHints: Object.freeze([...new Set([
    engineExitHint(STATUS_DLL_NOT_FOUND, 0, { bundled: true }), engineExitHint(STATUS_DLL_NOT_FOUND, 0), engineExitHint(STATUS_ENTRYPOINT_NOT_FOUND, 0),
    engineExitHint(STATUS_ILLEGAL_INSTRUCTION, 0), engineExitHint(STATUS_STACK_BUFFER_OVERRUN, 0)])].filter(Boolean)),
  timeout: /^(.*?の起動がタイムアウトしました)/,
  spawn: /^(.*?)を起動できません: (.*)$/,
  spawnCode: /\b(E[A-Z]{2,15}|UNKNOWN)\b/,
  // logReason（e.code が無ければ e.message）や lastError を後ろに持つ行の頭。後ろが符号の形か決まった字なら残し、ほかは「（理由）」
  reasonHeads: Object.freeze([
    '文字起こしエンジン: 落ちた後の照らし直しに失敗: ', '文字起こしエンジンの先読みに失敗: ', '文字起こしエンジンの接続先（ポート設定）が不正です: ',
    '取り込んだエンジンの照らしに失敗: ', '取り込んだエンジンの照らしと起動に失敗: ', '取り込んだエンジンの前の版を片付けられませんでした: ', '取り込んだエンジンへの切り替えに失敗: ',
    '復旧の文字起こしに失敗: ', '復旧の文字起こしに失敗（もう一度文字起こし）: ', '復旧の文字起こしを保留: ',
    '文字起こしの経路: 復旧の経路を決められません: ', '文字起こしの経路: 会議の始めの経路を決められません: ',
  ]),
  reasonCode: /^[A-Za-z0-9_.-]{1,40}$/,
  // 「復旧の文字起こしを保留: 」の決まった字（src/main.js の復旧の待ち行列の行）
  reasonKeep: Object.freeze(['議事録を読めません（', '議事録がゴミ箱にあります', '失敗した区間の音声を残しました（', 'エンジンが起動していません']),
  reasonHidden: '（理由）',
});
/** 許した行の本文 → 自由な字を切った本文 */
function diagFreeTail(body) {
  const F = DIAG_FREE_TAIL;
  const b = String(body ?? '');
  const ex = F.exit.exec(b);
  if (ex) {
    const rest = b.slice(ex[1].length);
    const hint = F.exitHints.find((h) => rest.endsWith(`。${h}`));
    return `${ex[1]}${hint ? `。${hint}` : ''}`;
  }
  const to = F.timeout.exec(b);
  if (to) return to[1];
  const sp = F.spawn.exec(b);
  if (sp) { const c = F.spawnCode.exec(sp[2]); return `${sp[1]}を起動できません（${c ? c[1] : '理由'}）`; }
  const h = F.reasonHeads.find((x) => b.startsWith(x));
  if (h) {
    const r = b.slice(h.length);
    return F.reasonCode.test(r) || F.reasonKeep.some((k) => r.startsWith(k)) ? b : `${h}${F.reasonHidden}`;
  }
  return b;
}
// 辞書の語（3 字から）を1つの正規表現に（長い語から・特別な字を逃がす・500 まで・大小を問わない）。語が無ければ null
const DIAG_DICT_MAX = 500;
function dictRegex(words) {
  const list = [...new Set((Array.isArray(words) ? words : []).filter((w) => typeof w === 'string').map((w) => w.trim()).filter((w) => [...w].length >= 3))];
  if (!list.length) return null;
  list.sort((a, b) => b.length - a.length);
  return new RegExp(list.slice(0, DIAG_DICT_MAX).map(escRe).join('|'), 'gi');
}
const DIAG_EMAIL_RE = /[^\s@]{1,64}@[^\s@]{1,190}/g;
// 記録の1行（時刻の後ろ）を伏せ直す。null は書かない（2 字以下の名前）。投げたら呼び手が落として数える
function diagScrubLine(body, o, dict) {
  const names = engineNames({ names: o.names });   // 1行ごとに（投げたらその行だけ落とす）
  const subs = [];
  const mark = (out) => `\u0000${subs.push(out) - 1}\u0000`;
  let t = engineLineIn(diagFreeTail(body));
  // 名前を場所より先にも伏せる（logPaths が名前の最後だけにした「…Taro Yamada\…」の空白で切れた名前: 裁定 DG-R23）
  names.forEach((n) => { if (n.v.length > 2) t = t.replace(new RegExp(`(?<![A-Za-z0-9])${escRe(n.v)}(?![A-Za-z0-9])`, 'gi'), () => mark(n.label)); });
  t = scrubPlaces(t, { secret: o.secret }, names, mark);
  if (t === null) return null;
  t = t.replace(/\u0000(\d+)\u0000/g, (_, i) => subs[Number(i)]);
  t = t.replace(DIAG_EMAIL_RE, '（メール）');
  if (dict) t = t.replace(dict, '（語）');
  return t.slice(0, ENGINE_LOG_RULES.inMax);
}
const DIAG_LAUNCH_RE = /^起動: NaTsu (\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[・\s（]|$)/;
const DIAG_SINCE_GAP_MS = 30000;   // 「起動: NaTsu」の行の前 30 秒の内の行は、その起動の版で決める（点検 L5）
const verOf = (m) => (m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null);
const verGe = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return true; };
const DIAG_SET_UNKNOWN = '分からない';
function diagSettingsLines(st) {
  const s = isPlain(st) ? st : {};
  const U = DIAG_SET_UNKNOWN;
  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const onOff = (v) => (v === true ? '入' : v === false ? '切' : U);
  const vad = s.useVad === false ? '使わない' : s.useVad === true ? `使う（モデル: ${s.vadModelPath ? '手で選んだ' : '自動で探す'}）` : U;
  return [
    `スレッド数: ${intIn(s.localThreads, 1, 64) ? s.localThreads : U}`,
    `議事録の文字起こし間隔: ${intIn(s.segmentSec, 20, 300) ? `${s.segmentSec} 秒` : U}`,
    `VAD: ${vad}`,
    `非発話トークンの抑制: ${onOff(s.suppressNst)}`,
    `認識言語: ${typeof s.language === 'string' && /^(auto|[a-z]{2,3})$/.test(s.language) ? s.language : U}`,
    `使わないエンジンを止めるまで: ${s.engineIdleMin === 0 ? '止めない' : intIn(s.engineIdleMin, 1, 120) ? `${s.engineIdleMin} 分` : U}`,
    `ポート: ${intIn(s.localPort, 1024, 65535) ? s.localPort : U}`,
    `ローカル AI: ${s.localServerExe || s.localModelPath ? '手のパス' : '取り込んだ組'}`,
    `省エネの絞りから外す: ${s.engineNoThrottle !== false ? '入' : '切'}`,
  ];
}
/**
 * ［診断を書き出す］の字の材料（0.22.3 Task BR-2: 計画 docs/plans/2026-12-14-private-report.md の R2。diagExportText の中身を分けた物）。
 * o は diagExportText と同じ → { head（頭・状態・設定の行。設定の後の空の行まで）, logHead（記録の見出しの行）, rows（記録の行。古い → 新しい）,
 *   tail（終わりの行の前後の空の行と終わりの行）, lines, other, dropped, since（'0.22.3' の形） }。行には改行を含めない
 */
function diagExportParts(o) {
  const x = isPlain(o) ? o : {};
  const since = verOf(/^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(String(x.sinceVersion || '0.22.3'))) || [0, 22, 3];
  const sinceText = since.join('.');
  const now = x.now instanceof Date ? x.now.getTime() : Number(x.now);
  const maxDays = Number.isInteger(x.maxDays) && x.maxDays > 0 ? x.maxDays : 7;
  const maxLines = Number.isInteger(x.maxLines) && x.maxLines > 0 ? x.maxLines : 2000;
  // 行に分け、頭が [<ISO の時刻>] の行だけ
  const rows = [];
  for (const raw of String(x.logTail ?? '').split(/\r?\n/)) {
    const m = /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\] (.*)$/.exec(raw);
    if (!m) continue;
    const t = Date.parse(m[1]);
    if (!Number.isFinite(t)) continue;
    const lm = DIAG_LAUNCH_RE.exec(m[2]);
    rows.push({ raw, t, body: m[2], launch: lm ? verOf(lm) : (m[2].startsWith('起動: NaTsu') ? [-1, -1, -1] : null) });
  }
  // 版の区切り: 行の版は前の「起動: NaTsu」の版。次の「起動: NaTsu」の前 30 秒の内の行は、次の版でも照らす（どちらかが古ければ落とす）。最初の「起動:」の行より前は入れない
  const nextLaunch = new Array(rows.length).fill(null);
  for (let i = rows.length - 1, nx = null; i >= 0; i--) { nextLaunch[i] = nx; if (rows[i].launch) nx = rows[i]; }
  const keep = [];
  let other = 0;
  let prev = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.launch) prev = r;
    if (!prev || !verGe(prev.launch, since)) continue;
    const nx = r.launch ? null : nextLaunch[i];
    if (nx && nx.t - r.t >= 0 && nx.t - r.t <= DIAG_SINCE_GAP_MS && !verGe(nx.launch, since)) continue;
    if (!Number.isFinite(now) || r.t < now - maxDays * 86400000) continue;
    if (!diagHeadOk(r.body)) { other++; continue; }
    keep.push(r);
  }
  const picked = keep.slice(-maxLines);
  let dict = null;
  try { dict = dictRegex(x.dictionary); } catch (_) { dict = null; }
  const out = [];
  let dropped = 0;
  for (const r of picked) {
    let b;
    try { b = diagScrubLine(r.body, x, dict); } catch (_) { b = null; }
    if (b === null) { dropped++; continue; }
    out.push(`${r.raw.slice(0, r.raw.length - r.body.length)}${b}`);
  }
  const tz = Number.isInteger(x.tzMin) && Math.abs(x.tzMin) <= 14 * 60 ? x.tzMin : 0;
  const p2 = (n) => String(n).padStart(2, '0');
  const d = new Date((Number.isFinite(now) ? now : 0) + tz * 60000);
  const stamp = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} ${tz < 0 ? '-' : '+'}${p2(Math.floor(Math.abs(tz) / 60))}:${p2(Math.abs(tz) % 60)}`;
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の D10・裁定 G2-R3）: ［状態をコピー］のボタンは無くなったので、頭の字の「状態（［状態をコピー］と同じ字）」を「状態」にした
  const head = [
    `NaTsu の診断（書き出した日時 ${stamp}）`,
    `この PC の中で作りました。入れたのは、状態・文字起こしに関わる設定の値・NaTsu ${sinceText} からの記録のうち文字起こし・エンジン・電源・GPU の行だけです。`,
    'フォルダの場所・PC と利用者の名前・メールアドレス・ユーザー辞書の語は、見つけた所を伏せました。議事録の題名と文・会議の種類・ほかの記録の行は入れていません。',
    '伏せきれない字が残ることがあります。送る前に、このファイルを開いて中を見てください。',
    '',
    '== 状態 ==',
    ...String(x.statusText ?? '').split(/\r?\n/),
    '',
    '== 設定（文字起こしに関わるものだけ） ==',
    ...diagSettingsLines(x.settings),
    '',
  ];
  const logHead = `== 記録（NaTsu ${sinceText} からの、文字起こし・エンジン・電源・GPU の行。直近 ${maxDays} 日・${maxLines.toLocaleString('en-US')} 行まで。場所と名前を伏せ直した） ==`;
  const tail = ['', `== 終わり（記録の行 ${out.length}・ほかの行 ${other}（入れていない）・伏せ直しで落とした行 ${dropped}・${sinceText} より前の版の行は入れていない） ==`, ''];
  return { head, logHead, rows: out, tail, lines: out.length, other, dropped, since: sinceText };
}
/**
 * 診断の字の全部（改行は CRLF）。o = { statusText, settings, logTail, now, tzMin, names, dictionary, secret, sinceVersion, maxDays, maxLines }
 * → { text, lines（書いた記録の行）, other（許した頭でない行）, dropped（伏せ直しで落とした行） }。字は diagExportParts を CRLF でつないだ物（0.22.3 の［診断を書き出す］の字のまま）。
 * 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R2。持ち主の答え AQ2213-17）: 送れないときのファイルは無くなった（ファイルの名前の diagFileName・DIAG_NAME_RE も外した）。
 * アプリは書き出さないが、報告の部分（diagExportParts）がこの字と同じ材料・同じ字であることの照らし（RL-7・DG-8）の基として残す
 */
function diagExportText(o) {
  const p = diagExportParts(o);
  return { text: [...p.head, p.logHead, ...p.rows, ...p.tail].join('\r\n'), lines: p.lines, other: p.other, dropped: p.dropped };
}

// ---------------------------------------------------------------- 0.22.3 Task BR-2（計画 docs/plans/2026-12-14-private-report.md の R2・R5・R7）
// ［バグを報告する］の純粋な関数。送る字は［診断を書き出す］と同じ材料（diagExportParts）を、並びを変えて LF にそろえ、部分に分けるだけ（AQ2213-12 を広げない）。
// 欄の形は中継（relay/report.mjs の REPORT_FIELDS）と同じ字（約束の試し RC-3 が照らす）。メールはアプリから送らない（中継が Access の JWT から足す）
const REPORT_RE = Object.freeze({
  id: /^[0-9a-f]{32}$/,
  ver: /^\d{1,4}\.\d{1,4}\.\d{1,4}$/,
  build: /^(?:[0-9a-f]{7})?$/,
  reason: /^[a-z0-9][a-z0-9-]{0,31}$/,
});
// 1 つの部分の UTF-8 のバイト（58,000）・本文全体の JSON のバイト（65,536）と、JSON の部分の外の欄に取っておく分・部分の数・数と番号の上限（中継と同じ）
const REPORT_LIMITS = Object.freeze({ partBytes: 58000, bodyBytes: 65536, bodyReserve: 512, parts: 8, count: 1000000, issue: 1000000000 });
const REPORT_ENGINE_KINDS = Object.freeze(['boot', 'crash', 'late', 'stall']);
/** ［状態をコピー］の値（statusCopyValues）→ 理由の符号。最後のエンジンの誤り → 帯の符号 → ローカル AI の取り込みの誤り → 'none'（形の違う値は次へ） */
function reportReason(v) {
  const o = isPlain(v) ? v : {};
  const cands = [];
  if (isPlain(o.lastEngineErr) && REPORT_ENGINE_KINDS.includes(o.lastEngineErr.kind)) cands.push(`engine-${o.lastEngineErr.kind}`);
  if (typeof o.band === 'string') cands.push(o.band);
  if (isPlain(o.ai) && o.ai.state === 'error' && typeof o.ai.code === 'string') cands.push(`ai-${o.ai.code}`);
  return cands.find((c) => REPORT_RE.reason.test(c)) || 'none';
}
// 送る字にそろえる: CRLF と CR は LF・タブと LF のほかの制御の字と対になっていないサロゲートは U+FFFD（中継はそれらを断る: M1）
const REPORT_CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
function reportNorm(s) {
  return String(s ?? '').replace(/\r\n?/g, '\n').replace(REPORT_CTRL, '\ufffd');
}
// 字の重さ: [UTF-8 のバイト, JSON の文字列にしたときのバイト（囲みの「"」を除く）]
function reportCost(s) {
  const raw = Buffer.byteLength(s, 'utf8');
  let esc = raw;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 0x22 || c === 0x5c || c === 0x0a || c === 0x09) esc += 1; }
  return [raw, esc];
}
// 1 行を、重さ [raw, esc] の上限の内の切れに分ける（符号位置の切れ目。サロゲートの対を割らない）
function reportSplit(s, rawMax, escMax) {
  const out = [];
  let cur = '';
  let raw = 0;
  let esc = 0;
  for (const ch of s) {
    const [r, e] = reportCost(ch);
    if (cur && (raw + r > rawMax || esc + e > escMax)) { out.push(cur); cur = ''; raw = 0; esc = 0; }
    cur += ch; raw += r; esc += e;
  }
  out.push(cur);
  return out;
}
const reportPartHead = (k, n) => `== 記録（${k}/${n}。新しい方から）==`;
/**
 * 頭（1 つ目の部分の頭の字）と記録の行（古い → 新しい）→ { parts（LF。1 つ目が頭といちばん新しい行・2 つ目からそれより古い行。部分の中は古い → 新しい）,
 * used（入れた行の数。新しい方から。入らない古い行は落とす） }。どの部分も UTF-8 で lim.partBytes まで・JSON の本文で lim.bodyBytes − lim.bodyReserve まで・lim.parts まで
 */
function reportParts({ head, rows } = {}, lim = REPORT_LIMITS) {
  const rawCap = lim.partBytes;
  const escCap = lim.bodyBytes - lim.bodyReserve - 2;
  const [hr, he] = reportCost(reportPartHead(8, 8));
  // 行を部分に入る切れにする（[行の番号, 字, raw, esc]。切れの頭の LF の分も数える）
  const units = [];
  (Array.isArray(rows) ? rows : []).forEach((row, i) => {
    for (const piece of reportSplit(reportNorm(row), rawCap - hr - 1, escCap - he - 2)) units.push([i, piece, ...reportCost(piece)]);
  });
  let h = reportNorm(head);
  const [r0, e0] = reportCost(h);
  if (r0 + 1 + hr > rawCap || e0 + 2 + he > escCap) h = reportSplit(h, rawCap - hr - 1, escCap - he - 2)[0];   // 頭だけで越える（起きない形）は切る
  const [hr0, he0] = reportCost(h);
  const parts = [];   // [{ units: [], raw, esc }]（新しい方から詰める）
  let cur = { units: [], raw: hr0 + 1 + hr, esc: he0 + 2 + he };
  let u = units.length - 1;
  for (; u >= 0; u--) {
    const [, , r, e] = units[u];
    if (cur.raw + r + 1 <= rawCap && cur.esc + e + 2 <= escCap) { cur.units.unshift(units[u]); cur.raw += r + 1; cur.esc += e + 2; continue; }
    if (parts.length + 1 >= lim.parts) break;
    parts.push(cur);
    cur = { units: [units[u]], raw: hr + r + 1, esc: he + e + 2 };
  }
  parts.push(cur);
  const n = parts.length;
  const used = new Set(units.slice(u + 1).map((x) => x[0])).size;
  return {
    parts: parts.map((p, i) => [...(i === 0 ? [h] : []), reportPartHead(i + 1, n), ...p.units.map((x) => x[1])].join('\n')),
    used,
  };
}
const reportCountLine = ({ lines, trimmed, other, dropped, since }) =>
  `== 数（記録の行 ${lines}・大きさで落とした古い行 ${trimmed}・ほかの行 ${other}（入れていない）・伏せ直しで落とした行 ${dropped}・${since} より前の版の行は入れていない） ==`;
/**
 * diagExportParts の答え → { parts, lines（送る記録の行）, trimmed（大きさで落とした古い行）, other, dropped }。
 * 8 つに収まらないときは古い行からバイトで落とす（maxLines を減らさない）。落とした数は 1 つ目の部分の頭の行（終わりの行を頭に移した物）に出す
 */
function reportFit(dp, lim = REPORT_LIMITS) {
  const d = isPlain(dp) ? dp : {};
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const other = Number.isInteger(d.other) ? d.other : 0;
  const dropped = Number.isInteger(d.dropped) ? d.dropped : 0;
  const since = typeof d.since === 'string' ? d.since : '0.22.3';
  const headOf = (trimmed) => [reportCountLine({ lines: rows.length - trimmed, trimmed, other, dropped, since }), '',
    ...(Array.isArray(d.head) ? d.head : []), String(d.logHead ?? '')].join('\n');
  let trimmed = 0;
  let r = reportParts({ head: headOf(0), rows }, lim);
  // 頭の数の桁が変われば入る行も変わるので、落とす数が決まるまで作り直す（数は増える一方なので数回で決まる）
  for (let i = 0; i < 8 && rows.length - r.used !== trimmed; i++) {
    trimmed = rows.length - r.used;
    r = reportParts({ head: headOf(trimmed), rows: rows.slice(trimmed) }, lim);
  }
  return { parts: r.parts, lines: r.used, trimmed: rows.length - r.used, other, dropped };
}
const reportIntIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// 中継の照らしと同じ（1 字以上・UTF-8 で 58,000 バイトまで・タブと LF と CR のほかの制御の字と対になっていないサロゲートが無い）
function reportPartOk(s) {
  if (typeof s !== 'string' || s.length === 0 || Buffer.byteLength(s, 'utf8') > REPORT_LIMITS.partBytes) return false;
  REPORT_CTRL.lastIndex = 0;
  return !REPORT_CTRL.test(s);
}
/**
 * 中継へ送る本文。o に k があれば 2 つ目からの形 { v, id, issue, k, n, part }、無ければ 1 つ目の形 { v, id, ver, build, reason, lines, other, n, part }。
 * ほかの欄（メールなど）は入れない。形が違えば null
 */
function reportPayload(o) {
  const x = isPlain(o) ? o : {};
  if (typeof x.id !== 'string' || !REPORT_RE.id.test(x.id) || !reportPartOk(x.part)) return null;
  const L = REPORT_LIMITS;
  if (x.k !== undefined) {
    if (!reportIntIn(x.issue, 1, L.issue) || !reportIntIn(x.n, 2, L.parts) || !reportIntIn(x.k, 2, x.n)) return null;
    return { v: 1, id: x.id, issue: x.issue, k: x.k, n: x.n, part: x.part };
  }
  for (const k of ['ver', 'build', 'reason']) if (typeof x[k] !== 'string' || !REPORT_RE[k].test(x[k])) return null;
  if (!reportIntIn(x.lines, 0, L.count) || !reportIntIn(x.other, 0, L.count) || !reportIntIn(x.n, 1, L.parts)) return null;
  return { v: 1, id: x.id, ver: x.ver, build: x.build, reason: x.reason, lines: x.lines, other: x.other, n: x.n, part: x.part };
}
// 送れなかった理由の符号 → トーストの字（R5。知らない符号・中継の誤りの符号は「NaTsu のサーバーが受け付けませんでした」）。
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R1・AN-R4。持ち主の答え AQ2213-17「ファイルは書かず、「送れませんでした（理由）。つながってからもう一度」だけ
// 知らせる（おすすめ）」と点検の直し「中継」→「NaTsu のサーバー」）: 理由のあとに次の手（REPORT_NEXT）。daily-cap は 1 人の上限も全体の上限も同じ字（どちらも今日はもう送れない）
const REPORT_WHY = Object.freeze({
  login: 'ログインしていません', offline: 'インターネットにつながっていません', denied: 'このメールアドレスでは使えません', 'daily-cap': '今日の報告の回数の上限です',
  busy: '前の報告をまだ送っています', net: 'NaTsu のサーバーにつながりません', timeout: 'NaTsu のサーバーにつながりません',
});
const REPORT_WHY_OTHER = 'NaTsu のサーバーが受け付けませんでした';
const REPORT_AGAIN_LATER = '少し待ってからもう一度押してください';
const REPORT_NEXT = Object.freeze({
  login: 'ログインしてからもう一度押してください', offline: 'つながってからもう一度押してください', net: 'つながってからもう一度押してください',
  timeout: 'つながってからもう一度押してください', busy: REPORT_AGAIN_LATER, 'daily-cap': '今日はもう送れません。明日また押してください', denied: '管理者に知らせてください',
});
const REPORT_RESUME_TEXT = '10 分の内にもう一度押すと続きから送ります';
const hasKey = (t, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k);
/**
 * 送った後のトーストの字（R5）。kind: 'sent' | 'partial' | 'fail' | 'again'（ほかは「バグの報告を送れませんでした。」）。
 * o = { issue, k（送れた部分の数）, n, why（送れなかった理由の符号）, resume（10 分の内の押し直しで続きから送れる） }。ファイルは書かない（AQ2213-17）
 */
function reportToast(kind, o) {
  const x = isPlain(o) ? o : {};
  const issue = reportIntIn(x.issue, 1, REPORT_LIMITS.issue) ? x.issue : '?';
  const why = hasKey(REPORT_WHY, x.why) ? REPORT_WHY[x.why] : REPORT_WHY_OTHER;
  const next = hasKey(REPORT_NEXT, x.why) ? REPORT_NEXT[x.why] : REPORT_AGAIN_LATER;
  const kn = `${reportIntIn(x.k, 0, 8) ? x.k : '?'}/${reportIntIn(x.n, 1, 8) ? x.n : '?'}`;
  switch (kind) {
    case 'sent':
      return `バグの報告を送りました。受付 #${issue}（Teams の NaTsu のチャンネルで聞かれたら、この番号を伝えてください）。議事録の題名と中身は送っていません。`;
    case 'partial':
      return `バグの報告の一部（${kn}）だけ送れました（受付 #${issue}）。${x.resume === true ? REPORT_RESUME_TEXT : next}。`;
    case 'fail':
      return `バグの報告を送れませんでした（${why}）。${next}。`;
    case 'again':
      return `さっき送りました（受付 #${issue}）。`;
    default:
      return 'バグの報告を送れませんでした。';
  }
}
// 0.22.3 Task AN（AN-R3。持ち主の答え「送った後、ボタンの横に「最後に送った報告: 受付 #123（時刻）」を出す（おすすめ）」）: 最後に送った報告の覚え（data/report-last.json）の形と、
// 設定の左下に出す1行。覚えは { schema: 1, issue（受付の番号）, at（送った時刻のミリ秒） } だけ。時刻は PC の時差（tzMin。読めなければ UTC）の暦の「年/月/日 時:分」（年は 0.22.13 から）
function reportLastOf(v) {
  if (!isPlain(v) || v.schema !== 1 || !reportIntIn(v.issue, 1, REPORT_LIMITS.issue) || !Number.isFinite(v.at) || v.at < 0) return null;
  return { issue: v.issue, at: v.at };
}
function reportLastText(last, tzMin) {
  const l = isPlain(last) ? reportLastOf({ schema: 1, ...last }) : null;
  if (!l) return '';
  const tz = Number.isInteger(tzMin) && Math.abs(tzMin) <= 14 * 60 ? tzMin : 0;
  const d = new Date(l.at + tz * 60000);
  if (Number.isNaN(d.getTime())) return '';
  const p2 = (n) => String(n).padStart(2, '0');
  return `最後に送った報告: 受付 #${l.issue}（${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}）`;
}

module.exports = {
  draftHasMemo, backupStale,   // 0.22.0 AUDIT AU-2・AU-3
  summaryImages, cutAfterRow,   // 0.20.0 IM-5
  PROTOCOL, protocolPlan, linkFromArgv, linkRate, strayMcpLaunch, launchShape,
  STATE_NAMES: SL.STATE_NAMES, BY_NAMES: SL.BY_NAMES, stateLogAdd: SL.stateLogAdd, cleanStateLog: SL.cleanStateLog, stateLogLine: SL.stateLogLine,
  meetingTitleAt,
  saveIfExists, fitMemoDoc, memoDocBare, meetingDurationSec, promptTail,
  registerHotkeys, hotkeyFailureMessage, hotkeyStatus, resolveStartupHotkeys, saveHotkeys,
  makeSummaryRunner, tickStep,
  pasterScript, copyCommand, parsePasterLine,
  COPY_SETTLE_MS, readClip, clipEquals, copyPrivate, copySecret, clearSecret, cfHtml, copyHtmlCommand, readClipRows, CLIP_ROWS_TEXT_MAX, CLIP_ROWS_HTML_MAX, CLIP_CALLS, readClipImage, mainAsk, buildMark, statusCopyText,
  engineFileIssue, engineIssueMessage, engineInAppDir, engineDirWarning, portInUseError,
  isAscii, engineSpawnPlan,
  peFileVersion, vcRuntimeVersions, vcRuntimeIssue, runtimeGate, engineExitHint, spawnErrorHint, speedLine,
  // 0.15.1 GV-1（D126）: GPU 版の組の見分け・記録の行（GV-2b で選び・印・ドライバの鍵・-ng の部品を外した）
  GPU_WHY, GPU_LOG_MARKS, gpuLogState, gpuLogLine,
  // 0.22.3 Task D1（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 1〜8・10・11・13）
  ENGINE_LOG_RULES, engineLineIn, engineRing, engineRingAdd, engineRingEntries, engineLines,
  BOOT_STAGE_MARKS, bootStageOf, bootStageStep, bootStageLast, bootReadyLine, bootTimeoutLine,
  ENGINE_SHAPE_MARKS, engineShapeOf, engineShapeLine, speedBucket, placeOf, placeLine, placeSame, meetingLocalSummary,
  DIAG_LOG_HEADS, diagHeadOk, DIAG_FREE_TAIL, diagFreeTail, dictRegex, diagExportText,   // 0.22.3 Task D5
  diagExportParts, REPORT_RE, REPORT_LIMITS, reportReason, reportNorm, reportParts, reportFit, reportPayload, REPORT_WHY, reportToast, reportLastOf, reportLastText,   // 0.22.3 Task BR-2
  gpuInfoOf, gpuDriverOf, TDR_ARGS, tdrTimesOf, tdrLine, tdrFailLine, cpuTimeLine, cpuCommand, QOS_CODE_RE, qosCommand, qosPrepCommand,   // qos: 0.22.3 Task Q
  DUMP_CAPS, dumpGate, DUMP_LABEL, DUMP_CAP_LABEL,
  ENGINE_SETTING_KEYS, guardEngineSettings, keptDifferent, closeConfirm, restartBlock, logReason, logPaths,
  PICK_KEYS, pickDefaultPath,
  truncationMessage, buildPromptParts,
  publicSegments, settledSegments, dropLoneSrc, pendingDurationMs, recoverSegments, staleSegbufDirs,
  nextSegmentMs, EtaTracker, skipPendingSegments, SKIP_KEPT_TEXT,
  ONLINE_SEGMENT_SEC, OVERLAY_SEG_MIN_MS, SEG_SWITCH_AFTER, STICKY_LOCAL, startSegmentMode, segmentModeNext, segmentBaseMs, liveSegmentMs, nextLiveSegmentMs,
  cloudLikely, offlineChosen, startPlan, KEPT_CODES, keptCodeFor, KEPT_SUMMARY_TEXT,
  SUMMARY_WAIT_TEXT, summaryRetryPick, SUMMARY_LOCK_TEXT, summaryLock,
  STALL_SPAN_MS, STALL_MIN_DBFS, stallAfter, stallStep, FIRST_SEG_SEC, FIRST_SEG_SEC_SLOW, firstSegSecOf, engCalcOf, ENG_FAIL_CODES, engReadyLine, PROBLEM_ORDER, sttProblemOf, problemForRoute, loginProblem, LOGIN_ASK_MOMENTS, loginAskPlan,
  WIN_NOTIFY_CODES, WIN_NOTIFY_GAP_MS, notifyGate,
  OFFLINE_SHOW_MS, OFFLINE_CLEAR_MS, offlineBannerStep,
  idleEnginesToStop, silentWav, wavLevelDbfs, mergeSummaryType, typesForView, memoEvidence, buildClaudeInput, routeLabel,
  isLoopbackUrl, loopbackOnlyFetch,
  ENGINE_PATH_RE, enginePathSecret, updateOfferOf,   // 0.22.0 AUDIT A2-1・A2-3
  sameShas, keepPrevious, candStamp, repairIdsOf, pathUsedBy, fetchMinutesLeft,
  chooseDraftName,
  accountMessage,
  // 0.9.0 レーン O（録音バー）
  PANEL_EDGE, PANEL_FIRST, slotForm, slotOrigin, nearestSlot, PANEL_PAD, PANEL_MAX, PANEL_QUIET_MS, panelBounds, snapsOnQuiet, keyLabel,
  // 0.9.1 Q-1（話し声の無い区間）
  QUIET_WIN_MS, QUIET_HOP_MS, SILENT_DBFS, SPEECH_DBFS, wavLoudestDbfs, pcmOf, HINT_TAIL_MIN, hintFold, hintEcho, QUIET_GRACE_MS, quietStep, quietTrimEnd, clockText,
  // 0.9.2 I-1（ヘルプセンターの記事）
  HELP_ARTICLES, helpPath,
  // 0.9.3 M-1（会議の検出と音の波）
  MEET_APPS, MIC_ROOT, micWatchScript, parseMicLine, NUDGE_SHOW_MS, NUDGE_HOVER_GRACE_MS, NUDGE_REJOIN_MS, NUDGE_HOLD_MS, nudgeInit, nudgeStep,
  NUDGE_EDGE, NUDGE_PAD, NUDGE_FIRST, nudgeBounds, LEVEL_ASK_MS, LEVEL_WARNS, levelMsg,
  LEVEL_BAR_W, LEVEL_BAR_SPEED, LEVEL_BAR_PHASE, levelBars,
  // 0.9.4 S-1（文字起こしの安定化）
  defaultThreads, oldDefaultThreads, oldDefaultsPatch,   // 0.18.1 PF-1
  oldDefaultsOnce, DEFAULTS_MOVED_KEY, DEFAULTS_MOVED_VER,   // 0.18.1 AQ181-14
  startupOnOnce, STARTUP_ON_KEY, STARTUP_ON_VER, loginItemPlan, AUTOSTART_ARG, isAutostart, relaunchArgs, mergeNotices, updateCheckDue,   // 0.22.3 SU-A・SU-B・SU-C・SU-F
  paceStamp, sameStamp,   // 0.18.1 PF-3
  tasklistImageOf, orphanMatches,   // 0.18.1 PF-4
  localFailKind, effRtf, PACE, paceStep, paceSaved, localTimeoutMs, LOCAL_SEGMENT_MS_CAP, afterEtaMin, pendingLeft, RELAY_TRANSIENT, RELAY_HOLD_LADDER_MS, relayHoldStep,
  // 0.12.0 SP-1（2つの流れの文字起こし。timeline.js の表と部品を出し直す）
  VOICE_LEVEL, FRAME_MAX_MS, PAUSE_CUT_MS, LONG_PAUSE_MS, MIN_SEG_MS, IDLE_CUT_MS, PRE_ROLL_MS, BLEED_SHARE, BLEED_NEAR_MS,
  checkLevel, checkSegMeta, vadStart, vadStep, vadSummary, wavFrom, segAtOf, clockOf, partsOf, bleedOf, quietUnion, stallStepMs,
  SOURCE_LABELS: timeline.SOURCE_LABELS, SPEAKER_LABELS: timeline.SPEAKER_LABELS, srcLabel: timeline.srcLabel, checkParts: timeline.checkParts,
  timelineOf: timeline.timelineOf, labeledLine: timeline.labeledLine,
};
