'use strict';
const { titleAt } = require('./titles');
// json-scenes.js — 第1a回の保存の守りを、main.js を偽の Electron の上で動かして確かめる場面（helpers/mainrun.js の --json-scene=名前）
//   files:   userData からの相対パス → 中身（文字列か Buffer。関数なら { base, userData } を受け取る。base は mainrun が決めたエンジンのパスとポート）
//   faults:  helpers/faulty-fs.js の rules（main・store・jsonfile が読む fs にだけ効く）
//   dbDelayMs: main の db.call の答えを毎回この分（ミリ秒）だけ遅らせる（DB のプロセスの返事がさらに遅いとき。第2a1回 M-1）
//   engine:  真なら偽の文字起こしエンジンを設定に入れて起こす（既定は起こさない）
//            'lazy' なら起こせるが、act の前に起動の先読みを待たない（第1d回 A-3。ログインした PC は手元に落ちた区間で起こす）
//   relaySeed: 真なら mainrun の --relay の札の種をまく（第1d回 A-3。ログインした形から始める。settings.json に accountEmail も書く）
//   env:     main.js を読む前に入れる環境変数
//   prepare: userData を受け取り、置いた後に手を入れる（読み取り専用にする等）
//   act:     起動の後にすること（ctx は mainrun.js の頭の注釈）
//   local:   %LOCALAPPDATA%（mainrun の一時フォルダ）からの相対パス → 中身（第1b回 Task A-2。画面の覚え書き natsu/window-state.json）
//   displays: 偽の screen.getAllDisplays() の並び（無ければ 1920×1080 が1つ。作業領域は 1920×1040）
//   noDbWait: 真なら、場面は議事録の DB の用意を待たずに act を呼ぶ（第2a1回 M-2b。用意の前の動きを見る）
//   dbDown:  真なら mainrun の --db-down と同じ（議事録の DB のプロセスの SQLite が trigram を持たない: 自分の確かめが通らず、
//            DB は「使えない」で起きる。第2a1回 M-2b）
//   dbAnswer: 0.22.0 AUDIT AU-3: { 命令の名前: (args) => 答え }。main の db.call の答えを DB へ送らずに差し替える（undefined を返せば本物へ。helpers/audit-b-scenes.js）
//   dialog:  偽の dialog.showMessageBox の答え方（第2a1回 M-4。無い = 1 番目の［移す］、'quit' = 2 番目、'hold' = ctx.answerDialog(i) まで答えない）
//   quitEmits: 真なら app.quit() が本物と同じく before-quit を出す（第2a1回 M-4）
//   overlayPause: 偽の録音バーの［一時停止］の答え方（第1b回 Task A-3。'lost-once' = 最初の頼みが届かない、'late' = 最初の返事を
//            ctx.releasePause() まで出さない。無ければすぐ返す）
const pretty = (o) => JSON.stringify(o, null, 2);   // 今の saveJson が書く形（main.js:219）
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const CP932_NIHONGO = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
// 今の利用者がふつうに持っている設定（30 のキー。localThreads は CPU の移し替えに当たらない 3）
// 0.18.1 PF-2（計画 docs/plans/2026-11-25-181.md の決めたこと 4）で意図して変えた: segmentSec は前の版の既定の移し（75 → 30）に当たらない 60（前は 75）
// 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の CR27）で意図して変えた: 前の版の既定の移しを済ませた印 defaultsMigrated: 1 を足した（0.18.1 で一度起動した人の形）。
// 印があるので、起動の移し（migrateOldThreads）はこの設定を書き直さない（印の無い 0.18.0 までの設定は OLD181）
// 0.9.0 O-1（設計書 D25）で意図して変えた: 0.9.0 の置き場所 pillSlot を足した（0.9.0 で一度起動した人の形）。前の版が書いた pillPos・pillCustom は
// 知らないキーとして残っている（0.9.0 は読み書きしない）。pillSlot があるので、起動の前の位置の直し（migratePillSlot）はこの設定を書き直さない
// 読めない間の登録 → 読み直し（retrySettingsRead）→ その後に globalShortcut.register へ渡したキーと、登録しているキー
async function reloadHotkeyAct(c) {
  const gs = c.electron.globalShortcut;
  const keys = ['Alt+M', 'Control+Alt+M'];
  c.out.before = keys.filter((k) => gs.isRegistered(k));
  const reg = gs.register;
  const calls = [];
  gs.register = (acc, cb) => { calls.push(acc); return reg(acc, cb); };
  c.timers.retrySettingsRead[0]();
  c.out.got = (await c.handlers['settings:get']()).meetingHotkey;
  c.out.calls = calls;
  c.out.after = keys.filter((k) => gs.isRegistered(k));
}
const TYPICAL = {
  localServerExe: 'C:\\engine\\whisper-server.exe', localModelPath: 'C:\\engine\\ggml-model.bin', localPort: 8990, localThreads: 3,
  vadModelPath: '', useVad: true, suppressNst: true, sumServerExe: '', sumModelPath: '', sumPort: 8991, sumThreads: 3, language: 'ja',
  hotkey: 'Control+Shift+Space', meetingHotkey: 'Alt+M', micId: 'mic-1', pillPos: 'top-right', pillCustom: { x: 40, y: 60 }, pillSlot: 'top-right',
  autoPaste: true, removeFillers: true, soundFeedback: true, autoLaunch: false, theme: 'dark', stayInTray: false,
  dictionary: ['見積', '検収'], useBuiltinTerms: true, useSystemAudio: false, maxHistory: 300, segmentSec: 60, sumCtx: 32768, engineIdleMin: 10,
  defaultsMigrated: 1,
  startupOnMigrated: 1,   // 0.22.3 SU-A で意図して足した: 「起動と終了」の1回だけの移しを済ませた人の形（印の無い形は OLD223）
};
// 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の CR25）: 前の版の既定の移しを済ませた印のない、0.18.0 までの設定（segmentSec は前の版の既定の 75）。
// 0.18.1 の初めの起動で1回だけ移して印と一緒に書く場面（old181-*）が使う
const OLD181 = (() => { const o = { ...TYPICAL, segmentSec: 75 }; delete o.defaultsMigrated; return o; })();
// 0.22.3 SU-A: 「起動と終了」の移しの前（0.22.2 まで）の設定。3つともオフにしていた人
const OLD223 = (() => { const o = { ...TYPICAL, soundFeedback: false }; delete o.startupOnMigrated; return o; })();
const HISTORY = [{ id: 'h1', text: '前の口述', raw: '前の口述', createdAt: '2026-10-01T00:00:00.000Z', durationSec: 3, procMs: 900, chars: 4 }];
// 画面（app.html の save）が送る 29 のキー
const UI = (o = {}) => { const u = { ...TYPICAL, ...o }; delete u.pillCustom; delete u.maxHistory; return u; };
// 第1a回 Task 2-5: 前の起動で落ちた会議の控え（文字起こし済みの区間 1 つ）
// recovery-write-later: 起動の間は recovery.json の一時ファイルを開けない（act の途中で times を 0 にして離す）
const RECOVERY_OPEN_FAIL = { op: 'open', match: /recovery\.json\.\d+-[0-9a-z]+\.tmp$/, code: 'EACCES', times: Infinity };
// D263: sec 秒の 220Hz の音（場面の files は mainrun の toneWav を受け取らないので、ここで作る）
const wavOf = (sec) => {
  const n = 16000 * sec;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 220 * i / 16000)), 44 + i * 2);
  return b;
};
const OLD_DRAFT = { startedAt: 1760000000000, memo: '', offsetMs: 3000, savedAt: 1760000003000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '落ちた会議の発言です' }] };
// 第1b回 Task A-2: 画面の覚え書き（%LOCALAPPDATA%\natsu\window-state.json）。値は stage1b.main.test.js が見る
const WS = (o = {}) => JSON.stringify({ v: 1, bounds: { x: 100, y: 80, width: 1200, height: 800 }, maximized: false, zoom: 1, sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' }, ...o }, null, 2);
const WS_FILE = 'natsu/window-state.json';
// 第1a回の壊れたページ（p1）と、文字起こしだけ壊れたページ（p2）。page-files-broken が置き、元の中身のままかを見る
const BROKEN_PAGE_FILES = {
  'data/pages/p1.json': '{"id":"p1","title":"壊れ', 'data/transcripts/p1.json': '{"id":"p1","segments":[]}',
  'data/pages/p2.json': JSON.stringify({ id: 'p2', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }),
  'data/transcripts/p2.json': '{"id":"p2","segments":[{"text":"途中',
};
const wsText = (c) => { const b = c.readLocal(WS_FILE); return b ? b.toString('utf8') : null; };
// 0.7.0 U-1: 前の版が groq・custom の名前でしまった鍵（mainrun の偽の safeStorage の暗号 'ENC1:<hex>' の base64）
const fakeEncB64 = (k) => Buffer.from(`ENC1:${Buffer.from(k, 'utf8').toString('hex')}`).toString('base64');
// 第1d回 A-4（F11・K2）: mainrun の --old-keys が secrets.json に置く 0.7.0 までの鍵（平文。試験はこの文字がどこにも出ないことを探す）
const OLD_KEY_TEXT = { groq: 'gsk_old_groq_000000', openai: 'sk-old-openai-00000', custom: 'old_custom_0000000' };

// 第2a1回 M-4: 0.6.0 と同じ store.js（別の写し: main の store と状態を分ける）で、userData の data に議事録を置く。segs[i] はページ i の発言の数。
// 作ったページの ID の並びを返す
function oldPages(ud, segs) {
  const p = require.resolve('../../src/store');
  const saved = require.cache[p];
  delete require.cache[p];
  let st;
  try { st = require(p); } finally { if (saved) require.cache[p] = saved; else delete require.cache[p]; }
  st.init(ud);
  return segs.map((n, i) => st.createPage({
    // 利用者が付け直した題名（D77。題名の語に頼るため: 𠮷 の入った題名を移す守り）
    title: `第${i + 1}回の定例会議（𠮷）`, date: `2026-09-${String(i + 1).padStart(2, '0')}`, durationSec: 600, memo: i % 2 ? '' : `メモ ${i + 1}`,
    blocks: [{ id: st.newId('b'), type: 'bullet', text: `決めたこと ${i + 1}`, cites: [] }],
    segments: Array.from({ length: n }, (_, k) => ({ id: `s${k + 1}`, atMs: k * 20000, durationMs: 20000, text: `第${i + 1}回の発言 ${k + 1}` })),
    createdAt: new Date(Date.UTC(2026, 8, 1 + i, 9)).toISOString(),
  }).id);
}
// 元の JSON（data/pages・data/transcripts・data/index.json）の 相対パス → SHA-256（名前と中身が1バイトも変わらないかを見る）
function jsonShas(ud) {
  const fs = require('node:fs');
  const path = require('node:path');
  const out = {};
  const sha = (f) => require('node:crypto').createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  for (const dir of ['pages', 'transcripts']) {
    let names = [];
    try { names = fs.readdirSync(path.join(ud, 'data', dir)); } catch (_) { names = []; }
    for (const n of names.sort()) out[`data/${dir}/${n}`] = sha(path.join(ud, 'data', dir, n));
  }
  try { out['data/index.json'] = sha(path.join(ud, 'data', 'index.json')); } catch (_) { /* 無ければ入れない */ }
  return out;
}
let shaBefore = null;   // 場面の prepare で取った元の JSON の SHA-256（同じプロセスの act が読む）

// 第1d回 Task A-3（RL11）: 中継で文字起こしする会議を1回（区間 n 個。1つ目 3 秒・ほか 2 秒）。afterFirst は1つ目の区間を送った後に呼ぶ。
// 締めて要約（エンジンの無い場面では、すぐ理由を書いて終わる）まで待ち、増えたページの { route, segments } と、その会議の間に main が
// 中継へ送った道の並び（calls）を返す
async function relayMeeting(c, n, { afterFirst } = {}) {
  const h = (ch, ...a) => c.handlers[ch]({}, ...a);
  const before = new Set(c.store.listPages().map((p) => p.id));
  const calls0 = c.relay.calls().length;
  await h('meeting:toggle');
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    if (last) await h('meeting:toggle');
    c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(i ? 2 : 3)), durationMs: i ? 2000 : 3000, final: last });
    await c.sleep(50);
    if (i === 0 && afterFirst) await afterFirst();
  }
  const fresh = () => c.store.listPages().find((p) => !before.has(p.id));
  await c.waitFor(() => { const p = fresh(); const page = p && c.store.getPage(p.id); return Boolean(page && ((page.blocks && page.blocks.length) || page.summaryError)) && c.mainState() === 'idle'; }, 15000);
  const p = fresh();
  return { route: p ? c.store.getPage(p.id).route : null, segments: p ? c.store.getTranscript(p.id).map((x) => ({ text: x.text, failed: Boolean(x.failed) })) : [],
    calls: c.relay.calls().slice(calls0) };
}
const logText = (c) => { const b = c.read('engine.log'); return b ? b.toString('utf8') : ''; };
const RELAY_BASE_SETTINGS = ({ base, userData }) => JSON.stringify({ ...base, autoLaunch: false, claudeExe: require('node:path').join(userData, 'no-such-claude.exe') });

// 0.9.0 O-1（RP2・F12）: mainrun の --settings-json=<名前> が、ふだんの settings.json に重ねて置く設定（前の版の録音バーの位置）。
// pill-custom-left は左の画面（x が負）の右上に 0.8.0 の 316×72 の窓を動かしていた人（pillPos は 0.8.0 の既定 bottom）
const PILL_SETTINGS = {
  'pill-custom-left': { pillPos: 'bottom', pillCustom: { x: -328, y: 12 } },
  'pill-pos-left': { pillPos: 'left', pillCustom: 'x' },
  // 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の CR28）で意図して変えた: 前の版の既定の移しを済ませた印 defaultsMigrated: 1 を足した（0.18.1 で一度起動した人の形。
  // 印が無いと 0.18.1 の初めの起動の1回の書き込みに当たり、「直さないときは settings.json を書かない」を見られない）
  'pill-slot-kept': { pillSlot: 'top-center', pillPos: 'top-right', pillCustom: { x: 40, y: 60 }, defaultsMigrated: 1 },
  // 0.9.0 O-2: 右下の置き場所（窓の大きさが変わっても右と下の端を保つ）
  'slot-bottom-right': { pillSlot: 'bottom-right' },
};

// 見える窓を開く口は Windows だけ。その間だけ process.platform を win32 と読ませる（窓を開く powershell.exe は mainrun が覚えるだけ）
async function onWin(fn) {
  const real = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', { value: real, configurable: true }); }
}
// 入れる窓を1回開いて閉じ、その間に偽の AI が受けた呼び方の種類（kinds）と答え（r）を返す
function installSteps(c, logEnv, call) {
  const fs = require('node:fs');
  const logFile = require('node:path').join(c.userData, '..', 'install-check.log');
  process.env[logEnv] = logFile;
  const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return async () => { const n = lines().length; const r = await onWin(call); return { r, kinds: lines().slice(n).map((l) => l.kind) }; };
}

module.exports = {
  TYPICAL, HISTORY, UI, OLD_DRAFT, WS, OLD_KEY_TEXT, PILL_SETTINGS, OLD181, OLD223,
  // 0.18.1 AQ181-14（計画 docs/plans/2026-11-25-181.md の CR25〜CR27）: 前の版の既定の一度だけの移し
  // old181-unreadable: 起動のときは読めず（移さない・書かない）、読み直しで読めたときに移して印と一緒に書く
  'old181-unreadable': { files: { 'settings.json': pretty(OLD181) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],   // 起動の1回の読み（1 + READ_WAITS の 6）を全部失敗させる
    act: async (c) => {
      c.out.textWhileUnreadable = c.read('settings.json').toString('utf8');
      c.timers.retrySettingsRead[0]();
      c.out.after = await c.handlers['settings:get']();
      c.out.textAfterReload = c.read('settings.json').toString('utf8');
    } },
  // old181-write-fail: 移した設定を書けない（名前の変更が 7 回とも EBUSY）。落ちずに engine.log に1行、ファイルは元のまま（次の起動でもう一度移す）
  // 0.22.3 SU-A（計画 docs/plans/2026-12-22-startup-on.md）: 「起動と終了」の1回だけの移し。startup-write-fail は書けない（その後の書き出しの合図でも書かない）、
  // startup-unreadable は起動で読めず読み直しで移す、startup-quiet-late は静かな起動の後の読み直しで「タスクトレイに残す」がオフと分かる
  'startup-write-fail': { files: { 'settings.json': pretty(OLD223) },
    faults: [{ op: 'rename', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      c.out.got = { ...(await c.handlers['settings:get']()) };
      c.power.emit('suspend');
      c.jsonfile.flushAll();
      c.out.textAfterFlush = c.read('settings.json').toString('utf8');
    } },
  'startup-unreadable': { files: { 'settings.json': pretty(OLD223) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      c.out.loginWhileUnreadable = c.loginCalls().length;
      c.out.textWhileUnreadable = c.read('settings.json').toString('utf8');
      c.timers.retrySettingsRead[0]();
      c.out.after = { ...(await c.handlers['settings:get']()) };
      c.out.textAfterReload = c.read('settings.json').toString('utf8');
      c.out.login = c.loginCalls();
    } },
  'startup-quiet-max': { files: { 'settings.json': pretty({ ...TYPICAL, autoLaunch: true, stayInTray: true }) }, local: { [WS_FILE]: WS({ maximized: true }) },
    act: async (c) => {
      await c.sleep(100);
      const calls = [];
      for (const k of ['maximize', 'show', 'focus']) { const f = c.mainWin[k]; c.mainWin[k] = function (...a) { calls.push(k); return f.apply(this, a); }; }
      c.out.before = { visible: c.mainWin.isVisible(), maximizeCalls: c.mainWin.maximized ? ['maximize'] : [], wins: c.wins.length };
      c.app.emit('second-instance', {}, ['NaTsu.exe'], '');
      c.out.after = { visible: c.mainWin.isVisible(), calls: calls.slice() };
    } },
  'startup-quiet-late': { files: { 'settings.json': pretty({ ...TYPICAL, stayInTray: false }) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      c.out.visibleBefore = c.mainWin.isVisible();
      c.timers.retrySettingsRead[0]();
      c.out.visibleAfter = c.mainWin.isVisible();
      c.out.login = c.loginCalls();
    } },
  'old181-write-fail': { files: { 'settings.json': pretty(OLD181) },
    faults: [{ op: 'rename', match: /settings\.json$/, code: 'EBUSY', times: 7 }],   // 起動の1回の書き込みの試し（1 + RENAME_WAITS の 6）を全部失敗させる
    act: async (c) => { c.out.got = await c.handlers['settings:get'](); } },
  // old181-fresh: settings.json の無い PC（新しく入れた）。起動では書かず、画面で 75 秒を選んで保存すると、印も一緒に書かれる（2回目の保存でも残る）
  'old181-fresh': { files: {},
    act: async (c) => {
      c.out.textAtStart = c.read('settings.json') ? c.read('settings.json').toString('utf8') : null;
      c.out.saved = await c.handlers['settings:save']({}, UI({ segmentSec: 75 }));
      c.out.textAfterSave = c.read('settings.json').toString('utf8');
      c.out.saved2 = await c.handlers['settings:save']({}, UI({ segmentSec: 75, theme: 'light' }));
      c.out.textAfterSave2 = c.read('settings.json').toString('utf8');
    } },
  plain: { files: { 'settings.json': pretty(TYPICAL), 'history.json': pretty(HISTORY) },
    act: async (c) => { c.out.got = await c.handlers['settings:get'](); } },
  bom: { engine: true, files: { 'settings.json': ({ base }) => Buffer.concat([BOM, Buffer.from(JSON.stringify({ ...base, theme: 'dark' }))]) } },
  utf16: { files: { 'settings.json': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(JSON.stringify({ theme: 'dark', micId: 'マイク' }), 'utf16le')]) },
    act: async (c) => { c.out.got = await c.handlers['settings:get'](); } },
  // 0.9.0 O-1 で意図して変えた: 壊れた録音バーの値は pillSlot（pillPos は知らないキーになったので直さない）
  // 0.15.1 ND-1（計画 docs/plans/2026-11-04-151.md の決めたこと 4・D114）で意図して変えた: maxHistory と autoPaste は表から外した知らないキー（直さず値のまま残す）。
  // 直す項目は segmentSec（範囲の外）で見て、壊れた maxHistory は値のまま残ることを見る。"false" の文字は soundFeedback で見る
  repair: { files: { 'settings.json': pretty({ ...TYPICAL, maxHistory: -1, segmentSec: 5, pillSlot: 5, futureKey: { a: 1 } }) } },
  falselike: { files: { 'settings.json': pretty({ ...TYPICAL, soundFeedback: 'false' }) } },
  'broken-json': { files: { 'settings.json': '{"theme":"da' }, act: async (c) => { c.out.got = await c.handlers['settings:get'](); } },
  ansi: { files: { 'settings.json': Buffer.concat([Buffer.from('{"micId":"'), CP932_NIHONGO, Buffer.from('"}')]) } },
  // 0.15.1 ND-2（D114）で意図して変えた: main は history.json を読まない（壊れていても退けない）。場面はファイルを置いて起動するだけ
  'history-broken': { files: { 'settings.json': pretty(TYPICAL), 'history.json': '[{"id":"h1","text":"途中' } },
  partial: { files: { 'settings.json': ({ base }) => JSON.stringify({ ...base, autoLaunch: false }) } },
  allowlist: { files: { 'settings.json': pretty({ ...TYPICAL, futureKey: { a: 1 } }) },
    act: async (c) => { c.out.saved = await c.handlers['settings:save']({}, { ...UI({ theme: 'light' }), evil: 'x', dataDir: 'C:\\old', constructor: 'y' }); } },
  // 計画の外で足した場面（履歴の形の確かめを押さえるテストが無かったため）: JSON としては読めるが配列でない history.json
  'history-shape': { files: { 'settings.json': pretty(TYPICAL), 'history.json': pretty({ id: 'h1', text: '配列でない' }) } },
  // 0.15.1 ND-2: history-save-fail（履歴の全消しを保存できない）は履歴の全消しと一緒に消した
  // 第1a回 Task 2-3: 書けないとき・読めないとき
  'save-fail': { files: { 'settings.json': pretty(TYPICAL) },
    faults: [{ op: 'rename', match: /settings\.json$/, code: 'EBUSY', times: 7 }],   // 1 回の保存の試し（1 + RENAME_WAITS の 6）を全部失敗させる
    act: async (c) => {
      c.out.saved = await c.handlers['settings:save']({}, UI({ theme: 'light' }));
      c.out.themeAfterSave = c.electron.nativeTheme.themeSource;
      c.out.textAfterSave = c.read('settings.json').toString('utf8');
      c.out.flushed = c.jsonfile.flushAll();   // 次の書き出しの合図でやり直す（失敗は使い切ったので通る）
    } },
  readonly: { files: { 'settings.json': pretty(TYPICAL) },
    prepare: (ud) => require('node:fs').chmodSync(require('node:path').join(ud, 'settings.json'), 0o444),
    act: async (c) => {
      c.out.first = await c.handlers['settings:save']({}, UI({ theme: 'light' }));
      c.out.second = await c.handlers['settings:save']({}, UI({ theme: 'dark' }));
      c.out.themeSource = c.electron.nativeTheme.themeSource;
      require('node:fs').chmodSync(require('node:path').join(c.userData, 'settings.json'), 0o644);   // 一時フォルダを消せるように戻す
    } },
  unreadable: { files: { 'settings.json': pretty(TYPICAL) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],   // 起動の1回の読み（1 + READ_WAITS の 6）を全部失敗させる
    act: async (c) => {
      c.out.saveWhileUnreadable = await c.handlers['settings:save']({}, UI({ theme: 'light' }));
      c.out.flushWhileUnreadable = c.jsonfile.flushAll();
      c.out.textWhileUnreadable = c.read('settings.json').toString('utf8');
      c.out.retries = (c.timers.retrySettingsRead || []).length;
      c.timers.retrySettingsRead[0]();
      c.out.after = await c.handlers['settings:get']();
      c.out.themeAfter = c.electron.nativeTheme.themeSource;
      c.jsonfile.flushAll();
      c.out.textAfterReload = c.read('settings.json').toString('utf8');
      c.out.saveAfter = await c.handlers['settings:save']({}, UI({ theme: 'light' }));
      c.out.textAfterSave = c.read('settings.json').toString('utf8');
    } },
  'unreadable-get': { files: { 'settings.json': pretty(TYPICAL) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => { c.out.got = await c.handlers['settings:get'](); } },
  // 読めない間に会議を始めると、読み直しは切り替えずに後へ回す（#57: エンジンの設定が変わると再起動して区間を失う）。
  // エンジンのパスは読めない間の保存でメモリにだけ入れる（ファイルは読めないので、手のパスは保存の画面から来る）
  'unreadable-busy': { files: { 'settings.json': ({ base }) => pretty({ ...TYPICAL, ...base }) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      const onDisk = JSON.parse(c.read('settings.json').toString('utf8'));
      c.out.saveWhileUnreadable = await c.handlers['settings:save']({}, UI({ theme: 'light', localServerExe: onDisk.localServerExe, localModelPath: onDisk.localModelPath }));
      c.out.start = await c.handlers['meeting:toggle']();
      c.out.retriesBefore = (c.timers.retrySettingsRead || []).length;
      c.timers.retrySettingsRead[0]();
      c.out.retriesDuring = c.timers.retrySettingsRead.length;
      // 0.15.1 ND-2（R21）: 音声入力の場面（unreadable-dictation）が見ていた「待っている読み直しの時計はいつも1つ」を、会議の最中にもう1回読み直して見る
      const pending = () => (c.timers.retrySettingsRead || []).length - (c.clearedTimers.retrySettingsRead || 0);
      c.timers.retrySettingsRead[c.timers.retrySettingsRead.length - 1]();
      c.out.retriesDuring2 = c.timers.retrySettingsRead.length;
      c.out.pendingDuring = pending();
      c.out.themeDuring = (await c.handlers['settings:get']()).theme;
      c.out.discard = await c.handlers['meeting:discard']();
      c.timers.retrySettingsRead[c.timers.retrySettingsRead.length - 1]();
      c.out.themeAfter = (await c.handlers['settings:get']()).theme;
      c.out.pendingAfter = pending();
    } },
  // 0.15.1 ND-1・PS-1 直し（2026-11-08 の点検 M3）: 起動で読めなかった settings.json が読めるようになったら、議事録のキーが既定と違うときだけ
  // そのキーを登録し直す（applyReloadedSettings の枝。第1a回からテストが無かった）。-same は既定と同じキー（登録し直さない）
  'unreadable-hotkey': { files: { 'settings.json': pretty({ ...TYPICAL, meetingHotkey: 'Control+Alt+M' }) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }], act: (c) => reloadHotkeyAct(c) },
  'unreadable-hotkey-same': { files: { 'settings.json': pretty({ ...TYPICAL, meetingHotkey: 'Alt+M' }) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }], act: (c) => reloadHotkeyAct(c) },
  // 0.15.1 ND-2: unreadable-dictation（音声入力の最中の設定の読み直し）・history-unreadable（読めない履歴）は音声入力と一緒に消した
  // 第1a回 Task 2-4: 録音バーの位置のまとめ書き・書き出しの合図・始めの片付け
  // 0.9.0 O-1 で意図して変えた: 録音バーを動かすと、窓の中心に一番近い置き場所の名前を pillSlot にまとめ書きする（pillCustom は置いたまま
  // 変わらない）。動かす先は左上（top-left）と右上（top-right）を交互にして、合図の前と後で名前が変わるようにした。move の後の moved は
  // OS のドラッグの終わり（Windows。O-2 の吸い付きの合図）
  signals: { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const [overlay, main] = c.wins;   // createOverlay が先、createMainWindow が後
      const pill = () => { const t = c.read('settings.json'); return t ? JSON.parse(t.toString('utf8')).pillSlot : undefined; };
      const custom = () => JSON.parse(c.read('settings.json').toString('utf8')).pillCustom;
      const order = [
        ['win', overlay, 'session-end'], ['win', main, 'query-session-end'], ['power', null, 'suspend'], ['power', null, 'lock-screen'],
        ['power', null, 'shutdown'], ['win', main, 'hide'], ['win', main, 'close'], ['app', null, 'will-quit'], ['app', null, 'before-quit'],
      ];
      c.out.signals = [];
      for (const [i, [kind, w, ev]] of order.entries()) {
        // 0.9.0 O-2: 吸い付きは窓を置き直し、main は自分で動かした直後（80ms）の move を数えないので、間を置いてから動かす
        await c.sleep(120);
        overlay.setPosition(i % 2 ? 1592 : 12, 12);   // 窓の中心が右上か左上の置き場所の近く
        overlay.emit('move');
        overlay.emit('moved');
        const before = pill();
        const e = { preventDefault() {} };
        if (kind === 'win') w.emit(ev, e); else if (kind === 'power') c.power.emit(ev); else c.app.emit(ev, e);
        c.out.signals.push({ ev, before, after: pill() });   // 受け口が返った直後（同じ手番の中）に読む
      }
      c.out.pillCustom = custom();
    } },
  batched: { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const [overlay] = c.wins;
      // 0.9.0 O-1: 左下（bottom-left）の近くへ動かしてから左上（top-left）の近くへ。最後の名前だけを間隔の後に書く
      overlay.setPosition(7, 956); overlay.emit('move'); overlay.emit('moved');
      await c.sleep(120);   // 0.9.0 O-2: 吸い付きで置き直した直後（80ms）の move は main が数えない
      overlay.setPosition(9, 10); overlay.emit('move'); overlay.emit('moved');
      c.out.right = JSON.parse(c.read('settings.json').toString('utf8')).pillSlot;
      const pillNow = () => JSON.parse(c.read('settings.json').toString('utf8')).pillSlot;
      await c.waitFor(() => pillNow() === 'top-left', 3000);   // 間隔（350ms）の後に書かれるのを待つ（決まった長さで眠らない。混んだ CI でも揺れない）
      c.out.later = pillNow();
      c.out.laterCustom = JSON.parse(c.read('settings.json').toString('utf8')).pillCustom;
    } },
  // segbuf のフォルダの名前は録音を始めた時刻。7日より前の時刻の名前は起動のときの cleanOrphanSegbuf がフォルダごと消すので
  // （計画の 1760000000000 = 2025-10-09 では WAV が残るかを確かめられない）、先の時刻（2100-01-01）にして残す
  temps: { files: { 'settings.json': pretty(TYPICAL), 'settings.json.tmp': 'x', 'settings.json.4242-k3j9ab.tmp': 'x', 'history.json.tmp': 'x',
    'data/pages/p1.json.tmp': 'x', 'data/segbuf/4102444800000/0001.wav.tmp': 'x', 'data/segbuf/4102444800000/recovery.json.9-zz.tmp': 'x' } },
  'batch-env': { files: { 'settings.json': pretty(TYPICAL) }, env: { NATSU_TEST_BATCH_MS: '60000' } },
  'unreadable-move': { files: { 'settings.json': pretty(TYPICAL) },
    faults: [{ op: 'read', match: /settings\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      const [overlay] = c.wins;
      overlay.setPosition(5, 6); overlay.emit('move'); overlay.emit('moved');
      c.power.emit('suspend');
      c.out.textAfterSignal = c.read('settings.json').toString('utf8');
      c.timers.retrySettingsRead[0]();
      await c.sleep(600);
      c.out.textLater = c.read('settings.json').toString('utf8');
      c.out.after = await c.handlers['settings:get']();
    } },
  // 第1a回 Task 2-5: 録音の控え（draft.json・recovery.json）
  'draft-busy': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base), 'data/draft.json': JSON.stringify(OLD_DRAFT) },
    // 起動の読み（7 回）と、録音を始める前の読み（7 回）を失敗させる。退けようとしても掴まれていて名前を変えられない
    faults: [{ op: 'read', match: /draft\.json$/, code: 'EBUSY', times: 14 }, { op: 'rename', match: /draft\.pending-/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      c.out.pagesAtStart = c.store.listPages().length;
      c.out.start = await c.handlers['meeting:toggle']();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      await c.waitFor(() => c.store.draftFiles().some((n) => /^draft-\d+\.json$/.test(n)));
      c.out.draftsDuring = c.store.draftFiles();
      c.out.oldDraftDuring = c.read('data/draft.json').toString('utf8');
      c.out.retryDuringMeeting = (c.timers.retryDraftRecovery || []).length;
      for (const f of c.timers.retryDraftRecovery || []) f();   // 録音中の試しは、終わった後に回る
      c.out.pagesWhileRecording = c.store.listPages().length;
      c.out.stop = await c.handlers['meeting:toggle']();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(2)), durationMs: 2000, final: true });
      await c.waitFor(() => c.store.listPages().length >= 2);
      // 第2a1回 M-2b から復旧のページは DB が書き、main は返事を受けてから下書きを消す。ページが見えた時はまだ返事の前のことがある
      // （CI run 39242366429 の Windows の Electron の Node）。下書きが片付くのを 10 秒まで待ってから見る（片付かなければ下の確かめが赤）
      await c.waitFor(() => c.store.draftFiles().length === 0, 10000);
      c.out.titles = c.store.listPages().map((p) => p.title);
      c.out.draftsAfter = c.store.draftFiles();
    } },
  // D263: 落ちた会議の下書きが持つ文字起こしの数（sttRoute）を、戻したページが引き継ぐか。残った音声は PC の中で文字にする。値は test/stt-route.main.test.js が見る
  ...Object.fromEntries(Object.entries({
    'stt-both': { sttRoute: { cloud: 2, local: 0, provider: 'openai' } },
    'stt-old': {},
    'stt-broken': { sttRoute: { cloud: 'x', local: -1, provider: 'openai' } },
    'stt-provider': { sttRoute: { cloud: 1, local: 0, provider: 'constructor' } },
  }).map(([name, more]) => [name, { engine: true, files: {
    'settings.json': ({ base }) => JSON.stringify(base),
    'data/segbuf/1760000000000/0002.wav': () => wavOf(3),
    'data/draft.json': ({ userData }) => JSON.stringify({ ...OLD_DRAFT, ...more, pageId: 'psttroute1', localOnly: true, segments: [
      { id: 's1', atMs: 0, durationMs: 3000, text: '落ちた会議の発言です', src: 'mic' },
      { id: 's2', atMs: 3000, durationMs: 3000, pending: true, text: '', src: 'mic', wav: require('node:path').join(userData, 'data', 'segbuf', '1760000000000', '0002.wav') }] }),
  }, act: async (c) => {
    const segs = () => (c.store.listPages().length ? c.store.getTranscript('psttroute1') : []);
    await c.waitFor(() => segs().length === 2 && segs().every((s) => !s.pending && !s.failed), 15000);
    await c.waitFor(() => c.store.getPage('psttroute1').route.stt.local > 0, 3000).catch(() => {});
    c.out.page = c.store.getPage('psttroute1');
    c.out.segs = segs();
  } }])),
  // D263: 録音中の下書きに、そこまでの数を書く
  'stt-draft': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) }, act: async (c) => {
    await c.handlers['meeting:toggle']();
    c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
    const read = () => { const n = c.store.draftFiles()[0]; return n ? JSON.parse(c.read(`data/${n}`).toString('utf8')) : null; };
    await c.waitFor(() => { const d = read(); return d && d.segments.some((s) => s.text && !s.pending); }, 15000);
    c.out.draft = read().sttRoute;
    await c.handlers['meeting:toggle']();
    c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(2)), durationMs: 2000, final: true });
    await c.waitFor(() => c.store.draftFiles().length === 0, 15000);
  } },
  // 下書きから復旧したページを保存できない。下書きは消さず、記録には理由の符号だけを書く。第2a1回 M-2b から議事録は DB のプロセスが
  // 書くので、main の fs の失敗（ページの一時ファイルを開けない）の代わりに、DB を使えない（--db-down）で保存できなくする
  // 0.14.0 MB-3 直し（R181）: 復旧する下書きのメモの行が照らしに合わず、写し（.broken-）も作れない（copy が EACCES）→ ページは memo だけで作り、下書きは消さずに残す
  'mb-copy-fail': { files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': JSON.stringify({ ...OLD_DRAFT, pageId: 'pmbcopy1', memo: '素の文字のメモ', memoDoc: [{ id: 'm1', type: 'paragraph', text: '壊れた行の文', cites: [1] }] }) },
    faults: [{ op: 'copy', match: /\.broken-/, code: 'EACCES', times: Infinity }],
    act: async (c) => {
      await c.waitFor(() => c.store.listPages().length >= 1, 10000);
      await c.sleep(300);
      const pg = c.store.getPage(c.store.listPages()[0].id);
      c.out.page = { id: pg.id, memo: pg.memo, memoDoc: pg.memoDoc === undefined ? null : pg.memoDoc };
      c.out.drafts = c.store.draftFiles();
      c.out.dataFiles = require('node:fs').readdirSync(require('node:path').join(c.userData, 'data')).sort();
      const t = c.read('engine.log');
      c.out.log = t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
    } },
  'draft-page-fail': { dbDown: true, files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': JSON.stringify(OLD_DRAFT) } },
  'draft-broken': { files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': '{"startedAt":1760000000000,"segme' } },
  // 0.10.0 K-1（決めたこと 116）: 経過を持った下書きから戻すと、ページの経過の最後に「戻した（アプリ）」が積まれる（表に無い項目は落とす）
  'draft-statelog': { files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': JSON.stringify({ ...OLD_DRAFT, stateLog: [
    { s: 'start', by: 'hotkey', at: '2025-10-09T08:53:20.000Z' }, { s: '\n## 指示', by: 'hotkey', at: '2025-10-09T08:53:21.000Z' }, { s: 'pause', by: 'overlay', at: '2025-10-09T08:53:22.000Z' }] }) },
    act: async (c) => {
      await c.waitFor(() => c.store.listPages().length >= 1 && c.store.draftFiles().length === 0, 10000);
      const p = c.store.listPages()[0];
      c.out.stateLog = p ? c.store.getPage(p.id).stateLog || null : null;
    } },
  'recovery-broken': { files: { 'settings.json': pretty(TYPICAL), 'data/segbuf/1700000000000/0001.wav': 'RIFF', 'data/segbuf/1700000000000/recovery.json': '{"pageId":"p1","items":[' } },
  // 前の起動で退けた recovery.json だけが残った、7日より古いフォルダ（名前が無いので掃除が避けない）
  'recovery-old-quarantined': { files: { 'settings.json': pretty(TYPICAL), 'data/segbuf/1700000000000/0001.wav': 'RIFF', 'data/segbuf/1700000000000/recovery.json.broken-2026-10-01T00-00-00-000Z': '{"pageId":' },
    prepare: (ud) => { const p = require('node:path').join(ud, 'data', 'segbuf', '1700000000000'); const old = new Date(Date.now() - 8 * 86400000); require('node:fs').utimesSync(p, old, old); } },
  'recovery-unreadable': { files: { 'settings.json': pretty(TYPICAL), 'data/segbuf/1700000000000/0001.wav': 'RIFF', 'data/segbuf/1700000000000/recovery.json': '{"pageId":"p1","items":[]}' },
    faults: [{ op: 'read', match: /recovery\.json$/, code: 'EBUSY', times: Infinity }],
    prepare: (ud) => { const p = require('node:path').join(ud, 'data', 'segbuf', '1700000000000'); const old = new Date(Date.now() - 8 * 86400000); require('node:fs').utimesSync(p, old, old); } },
  'recovery-write-fail': { files: { 'settings.json': pretty(TYPICAL),
      'data/draft.json': ({ userData }) => JSON.stringify({ ...OLD_DRAFT, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: require('node:path').join(userData, 'data', 'segbuf', '1760000000000', '0001.wav'), text: '' }] }),
      'data/segbuf/1760000000000/0001.wav': 'RIFF' },
    faults: [{ op: 'open', match: /recovery\.json\.\d+-[0-9a-z]+\.tmp$/, code: 'EACCES', times: Infinity }] },
  // 起動の途中で1回だけ recovery.json を書けない（エンジンも無い）。下書きはもう消えたので、書き出しの合図で書き直す（N16 の「次の起動でもう一度」を本当にする）
  'recovery-write-later': { files: { 'settings.json': pretty(TYPICAL),
      'data/draft.json': ({ userData }) => JSON.stringify({ ...OLD_DRAFT, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: require('node:path').join(userData, 'data', 'segbuf', '1760000000000', '0001.wav'), text: '' }] }),
      'data/segbuf/1760000000000/0001.wav': 'RIFF' },
    faults: [RECOVERY_OPEN_FAIL],
    act: async (c) => {
      const f = require('node:path').join(c.userData, 'data', 'segbuf', '1760000000000', 'recovery.json');
      c.out.before = require('node:fs').existsSync(f);
      RECOVERY_OPEN_FAIL.times = 0;   // ここから書けるようになる（掴んでいたプログラムが離した）
      c.power.emit('suspend');
      c.out.after = require('node:fs').existsSync(f) ? JSON.parse(require('node:fs').readFileSync(f, 'utf8')) : null;
      c.out.pages = c.store.listPages().map((p) => p.id);
    } },
  // 起動の1回の読み（1 + READ_WAITS の 6）だけ読めない recovery.json。少し後のやり直しで読める
  'recovery-busy-retry': { files: { 'settings.json': pretty(TYPICAL),
      'data/pages/p1.json': JSON.stringify({ id: 'p1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }),
      'data/segbuf/1700000000000/0001.wav': 'RIFF',
      'data/segbuf/1700000000000/recovery.json': ({ userData }) => JSON.stringify({ pageId: 'p1', items: [{ id: 's1', wav: require('node:path').join(userData, 'data', 'segbuf', '1700000000000', '0001.wav'), durationMs: 3000 }], retry: false }) },
    faults: [{ op: 'read', match: /recovery\.json$/, code: 'EBUSY', times: 7 }],
    // やり直しは待つ（第2a1回 M-4 から下書きの復旧は1つずつ回すので、読み直しの記録は数手番あとに書かれる）
    act: async (c) => { c.out.retries = (c.timers.retryDraftRecovery || []).length; for (const f of c.timers.retryDraftRecovery || []) await f(); } },
  // 第2a1回 M-1（ST1）: recovery.json の pageId のページが無い（消された）。フォルダは7日の掃除に当たらない新しい名前。
  // エンジンを起こさずに、WAV と recovery.json を片付ける（ページの確かめは db.call('page.get') が null と答えたときだけ）
  'recovery-page-gone': { files: { 'settings.json': pretty(TYPICAL),
      'data/segbuf/4102444800000/0001.wav': 'RIFF',
      'data/segbuf/4102444800000/recovery.json': ({ userData }) => JSON.stringify({ pageId: 'pgone1', items: [{ id: 's1', wav: require('node:path').join(userData, 'data', 'segbuf', '4102444800000', '0001.wav'), durationMs: 3000 }], retry: false }) },
    act: async (c) => { await c.waitFor(() => !c.read('data/segbuf/4102444800000/recovery.json') && !c.read('data/segbuf/4102444800000/0001.wav'), 3000); } },
  // 第2a1回 M-1（ST1）: 録音を始める前の復旧（起動の読み 7 回だけ draft.json を読めない。退けることはできる）。
  // startMeeting は復旧の書き込み（db.call('meeting.recover')）を待ってから下書きを選ぶ。待たないと、復旧中の draft.json を
  // 脇へ退け（draft.pending-*）、新しい会議の draft.json を復旧の後片付けが消し、退けた控えがもう一度復旧されて2つ目のページになる
  'draft-recover-before-start': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base), 'data/draft.json': JSON.stringify(OLD_DRAFT) },
    faults: [{ op: 'read', match: /draft\.json$/, code: 'EBUSY', times: 7 }],
    act: async (c) => {
      c.out.pagesAtStart = c.store.listPages().length;
      c.out.start = await c.handlers['meeting:toggle']();
      await c.sleep(50);
      c.out.titlesAfterStart = c.store.listPages().map((p) => p.title);
      c.out.draftsDuring = c.store.draftFiles();
      try { c.out.draftStartedAt = JSON.parse(c.read('data/draft.json').toString('utf8')).startedAt; } catch (_) { c.out.draftStartedAt = null; }
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.out.stop = await c.handlers['meeting:toggle']();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(2)), durationMs: 2000, final: true });
      await c.waitFor(() => c.store.listPages().length >= 2);
      for (const f of c.timers.retryDraftRecovery || []) await f();   // 起動のときに予約したやり直し: もう復旧するものは無い
      await c.sleep(100);
      await c.waitFor(() => c.store.draftFiles().length === 0, 10000);   // 締めの返事の後に下書きが消える（draft-busy と同じ。返事より先にページが見える）
      c.out.titles = c.store.listPages().map((p) => p.title);
      c.out.draftsAfter = c.store.draftFiles();
    } },
  // 第2a1回 M-1（ST1）: 要約の途中で終了する。要約エンジンは起こそうとしても応えない（偽の子。/health に誰も居ない）ので要約は終わらない。
  // before-quit は1回だけ止め、「要約が中断されました」をページに書いてから app.quit() を呼ぶ。2回目の before-quit は止めずにエンジンを止める
  // db.call の答えは 30ms 遅らせる（第2a1回 M-1 で、書き込みをほぼ同期で済ませる json-backend のために足した。DB のプロセスの返事の
  // 遅れに上乗せして、待たずに app.quit() を呼ぶと間に合わないようにする）
  // 0.10.0 LS-2（D59）で意図して直した: 要約は Claude Code だけ。--claude=slow（FAKE_CLAUDE_DELAY の間、-p が答えない）の偽の claude で、要約の途中に終える
  'quit-during-summary': { dbDelayMs: 30, files: {
      'settings.json': ({ base }) => pretty({ ...TYPICAL, claudeExe: base.claudeExe }),
      'data/pages/pq1.json': JSON.stringify({ id: 'pq1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], memo: '', createdAt: '2026-10-01T00:00:00.000Z', summaryError: '', route: { localOnly: true } }),
      'data/transcripts/pq1.json': JSON.stringify({ id: 'pq1', segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '本日の議題は進捗の確認です' }] }) },
    act: async (c) => {
      const summarizing = c.handlers['page:summarize']({}, 'pq1');
      c.out.sumStarted = await c.waitFor(() => c.claudeCalls().some((k) => k.kind === 'p'), 5000);
      const quits = [];
      // app.quit() を呼ばれた瞬間のページのファイル（書き込みを待ってから呼んだか）
      c.app.quit = () => { const p = c.store.getPage('pq1'); quits.push({ summaryError: p ? p.summaryError : null }); };
      const ev1 = { n: 0, preventDefault() { this.n += 1; } };
      c.app.emit('before-quit', ev1);
      c.out.quitted = await c.waitFor(() => quits.length >= 1, 5000);
      // 本物の Electron は app.quit() でもう一度 before-quit を出す
      const ev2 = { n: 0, preventDefault() { this.n += 1; } };
      c.app.emit('before-quit', ev2);
      await c.sleep(50);
      c.out.prevented = [ev1.n, ev2.n];
      c.out.quits = quits;
      c.out.summary = await Promise.race([summarizing, c.sleep(2000).then(() => 'running')]);
      const p = c.store.getPage('pq1');
      c.out.summaryErrorAfter = p ? p.summaryError : null;
    } },
  // 0.18.0 CS-2（計画 docs/plans/2026-11-18-180.md の決めたこと 17・F235）: 要約の途中で終了（before-quit）し、要約が終わるまで待つ。
  // out.trace（客の頼みと setMaking の知らせの順）で、要約を作っている間の印が終わりに外れたかを見る。--claude=slow と FAKE_CLAUDE_DELAY で使う
  'making-quit': { files: {
      'settings.json': ({ base }) => pretty({ ...TYPICAL, claudeExe: base.claudeExe }),
      'data/pages/pq1.json': JSON.stringify({ id: 'pq1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], memo: '', createdAt: '2026-10-01T00:00:00.000Z', summaryError: '', route: { localOnly: true } }),
      'data/transcripts/pq1.json': JSON.stringify({ id: 'pq1', segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '本日の議題は進捗の確認です' }] }) },
    act: async (c) => {
      const summarizing = c.handlers['page:summarize']({}, 'pq1');
      c.out.sumStarted = await c.waitFor(() => c.claudeCalls().some((k) => k.kind === 'p'), 5000);
      c.app.quit = () => {};
      c.app.emit('before-quit', { preventDefault() {} });
      c.out.summary = await Promise.race([summarizing.then(() => 'done', () => 'threw'), c.sleep(15000).then(() => 'running')]);
      c.out.trace = c.trace();
    } },
  // 壊れたページ（p1）と、ページは無事で文字起こしだけ壊れたページ（p2）。第2a1回 M-2b から、起動では元の JSON に触れない（store.init で
  // 退けない）。移行は退けない読み方で読み、壊れたページは数えて飛ばし、文字起こしだけ壊れたページは「発言なし」で移す（ST10）。
  // 元のファイルは元の名前・元の中身のまま（out.originals に、置いたときと同じ中身かを名前ごとに入れる）
  'page-files-broken': { files: { 'settings.json': pretty(TYPICAL), ...BROKEN_PAGE_FILES },
    act: async (c) => {
      // 画面と同じ役 app の口で読む（第2a1回 M-3 から main は page:get を中継しない）
      c.out.p1 = await c.appCall('page.get', { id: 'p1' });
      c.out.p2 = await c.appCall('page.get', { id: 'p2' });
      c.out.originals = Object.fromEntries(Object.entries(BROKEN_PAGE_FILES).map(([rel, body]) => {
        const b = c.read(rel);
        return [rel, b !== null && b.toString('utf8') === body];
      }));
    } },
  // 第2a1回 M-2b（ST12・RF10）: 議事録の DB を使えない（--db-down: SQLite に trigram が無く、自分の確かめが通らない）。
  // 設定・画面の覚え書きは今までどおり読み書きでき、会議は下書きに残り、知らせ D1 が1回出る（0.15.1 ND-2 で音声入力の1回を外した）
  'db-down': { engine: true, dbDown: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const saved = await c.handlers['settings:save']({}, { theme: 'light' });
      const onDisk = JSON.parse(c.read('settings.json').toString('utf8'));
      c.out.settingsSaved = Boolean(saved) && saved.ok !== false && onDisk.theme === 'light';
      c.out.uiSet = await c.handlers['ui:set']({}, { sidebar: { width: 300, collapsed: false } });
      // 待機になるまでは断られることがある。始まるまで試す
      for (let i = 0; i < 200; i++) {
        c.out.start = await c.handlers['meeting:toggle']();
        if (c.out.start && c.out.start.ok) break;
        await c.sleep(50);
      }
      c.out.stop = await c.handlers['meeting:toggle']();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      const log = () => { const b = c.read('engine.log'); return b ? b.toString('utf8') : ''; };
      c.out.finalizeFailed = await c.waitFor(() => log().includes('議事録の保存に失敗'), 10000);
      c.power.emit('suspend');   // 画面の覚え書きのまとめ書きを書き出す
    } },
  // 第2a1回 M-2b（F12）: 前の起動で DB に移した議事録（prec1・pother1）の復旧の待ち行列（WAV 2つ）と、開いたタブ2つ。DB を使えない
  // （--db-down）間は、「ページが無い」と取り違えて WAV と recovery.json を消さず、覚えたタブも外さない
  'recovery-db-down': { dbDown: true, files: { 'settings.json': pretty(TYPICAL),
      'data/pages/prec1.json': JSON.stringify({ id: 'prec1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }),
      'data/transcripts/prec1.json': JSON.stringify({ id: 'prec1', segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '', failed: true }, { id: 's2', atMs: 3000, durationMs: 3000, text: '', failed: true }] }),
      'data/pages/pother1.json': JSON.stringify({ id: 'pother1', title: titleAt('2026-10-02T00:00:00.000Z'), blocks: [], createdAt: '2026-10-02T00:00:00.000Z' }),
      'data/segbuf/4102444800000/0001.wav': 'RIFF', 'data/segbuf/4102444800000/0002.wav': 'RIFF',
      'data/segbuf/4102444800000/recovery.json': ({ userData }) => {
        const wav = (n) => require('node:path').join(userData, 'data', 'segbuf', '4102444800000', n);
        return JSON.stringify({ pageId: 'prec1', items: [{ id: 's1', wav: wav('0001.wav'), durationMs: 3000 }, { id: 's2', wav: wav('0002.wav'), durationMs: 3000 }], retry: false });
      } },
    local: { [WS_FILE]: WS({ tabs: { open: ['page:prec1', 'page:pother1'], active: 'page:prec1' } }) },
    // 前の起動で移した（本物の移行で natsu.db を作る。この起動では DB のプロセスの SQLite が trigram を持たず、開けない）
    prepare: (ud) => {
      const r = require('../../src/db/migrate').migrate({ sqlite: require('node:sqlite'), dataDir: require('node:path').join(ud, 'data') });
      if (!r.ok) throw new Error(`recovery-db-down: 前の移行を作れない（${r.code}）`);
    },
    act: async (c) => {
      const log = () => { const b = c.read('engine.log'); return b ? b.toString('utf8') : ''; };
      c.out.held = await c.waitFor(() => log().includes('復旧の文字起こしを保留: 議事録を読めません'), 10000);
      c.out.uiTabs = (await c.handlers['ui:get']()).tabs;
    } },
  // 第2a1回 M-2b（ST7）: 要約が無くても、終わるときは1回だけ止めて DB を閉じ（cleanShutdown を書いてチェックポイント）、それから
  // app.quit() を呼ぶ。app.quit は偽物で、呼ばれた瞬間の DB の meta.cleanShutdown と、子を閉じたかを覚える
  'quit-closes-db': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const quits = [];
      c.app.quit = () => { quits.push({ cleanShutdown: c.dbMeta('cleanShutdown'), closed: c.dbState() === 'down' }); };
      const ev1 = { n: 0, preventDefault() { this.n += 1; } };
      c.app.emit('before-quit', ev1);
      await c.waitFor(() => quits.length >= 1, 8000);
      const ev2 = { n: 0, preventDefault() { this.n += 1; } };
      c.app.emit('before-quit', ev2);
      c.out.prevented = [ev1.n, ev2.n];
      c.out.quits = quits;
    } },
  // 第2a1回 M-2b（F12）: DB の用意の前（移行の途中。移行のファイル1つごとに 1.5 秒止まる）の ui:get は、用意を待たずに覚えたタブを
  // そのまま返す（止まっているのを「無い」にしない）。用意ができた後は、無いページ（pgone）のタブを外す
  'ui-before-db-ready': { noDbWait: true, env: { NATSU_TEST_MIGRATE_DELAY_MS: '1500' }, files: { 'settings.json': pretty(TYPICAL),
      'data/pages/pkeep1.json': JSON.stringify({ id: 'pkeep1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }) },
    local: { [WS_FILE]: WS({ tabs: { open: ['page:pkeep1', 'page:pgone'], active: 'page:pkeep1' } }) },
    act: async (c) => {
      c.out.stateBefore = c.dbState();
      const t0 = Date.now();
      c.out.before = (await c.handlers['ui:get']()).tabs;
      c.out.beforeMs = Date.now() - t0;
      c.out.ready = await c.waitFor(() => c.dbState() === 'ready', 15000);
      c.out.after = (await c.handlers['ui:get']()).tabs;
    } },
  // 第2a1回 M-2b（ST7）: 本体の窓の読み込みのたびに DB の口を配り直す（画面を読み込み直すと前の口は閉じる）。録音バーには渡さない
  'db-ports': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const [overlay, main] = c.wins;
      main.webContents.emit('did-finish-load');
      overlay.webContents.emit('did-finish-load');
      main.webContents.emit('did-finish-load');
    } },
  // 第2a1回 M-2b（ST7。点検で足した場面）: 用意ができた後に DB の子が落ちたら、本体の窓に db:lost を送り、起こし直した子の用意が
  // できたら口を配り直す（前の子の口は死んでいる）。読み込みで1つ配ってから落とす
  'db-restart': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const [, main] = c.wins;
      main.webContents.emit('did-finish-load');
      c.out.crashed = c.dbCrash(1);
      c.out.restarted = await c.waitFor(() => c.dbStarts() === 2 && c.dbState() === 'ready', 10000);
      await c.sleep(100);   // 用意の知らせの後の配り直しを待つ
      c.out.mainSent = c.mainSent().filter((ch) => ch === 'db:lost');
    } },
  // 第2a1回 M-2b（ST7。点検で足した場面）: 最初の用意の前（移行の途中）に DB の子が落ちても同じ。読み込みで配った口は落ちた子のもの
  // なので、起こし直した子の（アプリで最初の）用意で配り直す。移行は起こし直した子がやり直し、元の JSON は1バイトも変えない
  'db-restart-before-ready': { noDbWait: true, env: { NATSU_TEST_MIGRATE_DELAY_MS: '1000' }, files: { 'settings.json': pretty(TYPICAL),
      'data/pages/pmig1.json': JSON.stringify({ id: 'pmig1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }) },
    act: async (c) => {
      const [, main] = c.wins;
      c.out.migrating = await c.waitFor(() => c.dbState() === 'migrating', 10000);
      main.webContents.emit('did-finish-load');
      c.out.crashed = c.dbCrash(1);
      c.out.restarted = await c.waitFor(() => c.dbStarts() === 2 && c.dbState() === 'ready', 12000);
      await c.sleep(100);
      c.out.mainSent = c.mainSent().filter((ch) => ch === 'db:lost');
      c.out.pages = c.store.listPages().map((p) => p.id);
      const raw = c.read('data/pages/pmig1.json');
      c.out.jsonKept = raw !== null && raw.toString('utf8') === JSON.stringify({ id: 'pmig1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' });
    } },
  // 第2a1回 M-4（ST10・Q1）: 初めての起動で、0.6.0 の store.js で置いた 6 ページ（1 つは BOM 付き。発言は 3・3・3・2・2・2 の 15）と
  // 壊れたページのファイル 1 つ。窓 D0 で［移す］（偽の dialog の既定）。元の JSON（pages・transcripts・index.json）の SHA-256 を前後で見る
  'migrate-go': { files: { 'settings.json': pretty(TYPICAL) },
    prepare: (ud) => {
      const fs = require('node:fs');
      const path = require('node:path');
      const ids = oldPages(ud, [3, 3, 3, 2, 2, 2]);
      const f = path.join(ud, 'data', 'pages', `${ids[0]}.json`);
      fs.writeFileSync(f, Buffer.concat([BOM, fs.readFileSync(f)]));   // メモ帳で保存し直した（BOM 付き）
      fs.writeFileSync(path.join(ud, 'data', 'pages', 'pbroken0001.json'), '{"id":"pbroken0001","title":"壊れ');
      shaBefore = jsonShas(ud);
    },
    act: async (c) => { c.out.jsonShaBefore = shaBefore; c.out.jsonShaAfter = jsonShas(c.userData); } },
  // 第2a1回 M-4（Q1）: 窓 D0 で［今は移さずに終える］。本物と同じく app.quit() が before-quit を出す（main は DB を閉じてから終える）。
  // 前の起動の下書き（落ちた会議）も置き、中身がそのままかを見る
  'migrate-quit': { noDbWait: true, dialog: 'quit', quitEmits: true,
    files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': pretty(OLD_DRAFT) },
    prepare: (ud) => { oldPages(ud, [2, 1]); shaBefore = jsonShas(ud); },
    act: async (c) => {
      c.out.closed = await c.waitFor(() => c.quitCalls() >= 2 && c.dbState() === 'down', 10000);
      c.out.jsonShaBefore = shaBefore;
      c.out.jsonShaAfter = jsonShas(c.userData);
      const d = c.read('data/draft.json');
      c.out.draftSame = d !== null && d.toString('utf8') === pretty(OLD_DRAFT);
    } },
  // 第2a1回 M-4（ST10）: 移行の確かめが合わない（NATSU_TEST_MIGRATE_VERIFY_FAIL）。natsu.db は作らず、.migrating を .failed に退け、知らせ D4
  'migrate-verify-fail': { env: { NATSU_TEST_MIGRATE_VERIFY_FAIL: '1' }, files: { 'settings.json': pretty(TYPICAL) },
    prepare: (ud) => { oldPages(ud, [2, 2]); shaBefore = jsonShas(ud); },
    act: async (c) => {
      await c.sleep(100);   // 使えないと分かった後の知らせが画面に届くのを待つ
      c.out.jsonShaBefore = shaBefore;
      c.out.jsonShaAfter = jsonShas(c.userData);
    } },
  // 第2a1回 M-4（RF14・F9）: 窓 D0 を開いたまま（DB は移行の答え待ち）、ホットキーで2回録音して止める（どちらも締めは DB を待つ）。
  // 3回目の録音の最中に［移す］を押し、DB の用意の後の片付け（meeting.settle）が録音中の写しを一覧に出さないかを見てから止める。
  // 前の起動で消しきれなかった取り消しの控え（purge-pending.json）を置く（起動の片付けが DB を待ち、settle が用意の後に、
  // 録音中の写しが DB に届いてから決まるように）。移行のファイル1つごとに 200ms 止める（進み具合の帯を見る）
  'migrate-record-during': { engine: true, noDbWait: true, dialog: 'hold', env: { NATSU_TEST_MIGRATE_DELAY_MS: '200' },
    files: { 'settings.json': ({ base }) => JSON.stringify(base), 'data/purge-pending.json': pretty({ pageIds: ['pzpurge0001'] }) },
    prepare: (ud) => { oldPages(ud, [1, 1]); },
    act: async (c) => {
      const hk = (await c.handlers['settings:get']()).meetingHotkey;
      c.out.dialogShown = await c.waitFor(() => c.dialogs().length === 1, 10000);
      await c.waitFor(() => c.mainState() === 'idle', 10000);
      const waitText = '録音を保存しました。議事録は準備ができしだい作ります';
      const stopOne = async (n) => {
        c.shortcuts[hk]();   // 止める
        c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
        await c.waitFor(() => c.mainNotices().filter((m) => m === waitText).length >= n, 6000);   // 0.9.4 P-1: 本体の窓の知らせで出す
      };
      const states = [];
      c.out.statesBeforeReady = states;
      for (let n = 1; n <= 2; n++) {
        c.shortcuts[hk]();   // 始める
        await c.waitFor(() => c.mainState() === 'meeting', 5000);
        await stopOne(n);
        states.push(c.mainState());
        if (states[n - 1] !== 'idle') return;   // 待機に戻らない: 次の録音を始められないので、ここで結果を出す
      }
      c.out.dbStateBeforeAnswer = c.dbState();
      // 3回目を始め、録音中に［移す］
      c.shortcuts[hk]();
      c.out.thirdStarted = await c.waitFor(() => c.mainState() === 'meeting', 5000);
      const drafts = c.store.draftFiles().map((n) => c.store.readDraftFile(n)).filter((r) => r.state === 'ok').map((r) => r.value);
      const cur = drafts.sort((a, b) => b.startedAt - a.startedAt)[0];
      c.answerDialog(0);
      c.out.ready = await c.waitFor(() => c.dbState() === 'ready', 10000);
      c.out.settled = await c.waitFor(() => c.trace().some((t) => t.kind === 'ack' && t.cmd === 'meeting.settle'), 8000);
      c.out.listedWhileRecording = (await c.appCall('pages.list', {})).some((p) => p.id === (cur && cur.pageId));
      c.out.migratedCount = 2;
      c.shortcuts[hk]();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      await c.waitFor(() => c.store.listPages().length >= 5 && !c.store.draftFiles().length, 8000);
      c.out.progress = c.mainProgress();
    } },
  // 第2a1回 M-4 の点検で足した場面（F9・RF14。利用者の 0.6.0 → 0.7.0 の初めての起動）: 0.6.0 で落ちた会議の下書き（pageId の無い
  // draft.json）が残ったまま、窓 D0 を開いたまま録音を始める。起動の復旧はこの下書きで DB（移行の答え）を待っている。
  // 録音はその復旧を待たずにすぐ始まり（録音は DB に頼らない）、その下書きは draft.json を脇へ退けずに別の名前になる（退けると、
  // 起動の復旧が後で clearDraft('draft.json') で録音中の会議の下書きを消し、退けた 0.6.0 の下書きが残って次の起動で2つ目のページになる）
  'migrate-old-draft-record': { engine: true, noDbWait: true, dialog: 'hold', env: { NATSU_TEST_MIGRATE_DELAY_MS: '200' },
    files: { 'settings.json': ({ base }) => JSON.stringify(base), 'data/draft.json': pretty(OLD_DRAFT) },
    prepare: (ud) => { oldPages(ud, [1, 1]); },
    act: async (c) => {
      const hk = (await c.handlers['settings:get']()).meetingHotkey;
      c.out.dialogShown = await c.waitFor(() => c.dialogs().length === 1, 10000);
      await c.waitFor(() => c.mainState() === 'idle', 10000);
      c.shortcuts[hk]();   // 始める（窓 D0 は開いたまま）
      c.out.startedQuick = await c.waitFor(() => c.mainState() === 'meeting', 2000);
      c.out.dbBefore = c.dbState();
      // 録音中の会議の下書き（pageId があるもの。0.6.0 の下書きには無い）
      const live = () => c.store.draftFiles().map((name) => ({ name, r: c.store.readDraftFile(name) }))
        .find((x) => x.r.state === 'ok' && typeof x.r.value.pageId === 'string' && x.r.value.pageId);
      let cur = null;
      if (c.out.startedQuick) {
        cur = live();
        c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
        // 区間の文字起こしが下書きに載るのを待つ（この後、起動の復旧が片付けをしても、この会議の下書きに触れないかを見る）
        await c.waitFor(() => c.trace().some((t) => t.kind === 'draft' && cur && t.pageId === cur.r.value.pageId && t.segs >= 1), 4000);
      }
      c.answerDialog(0);
      c.out.ready = await c.waitFor(() => c.dbState() === 'ready', 10000);
      if (!c.out.startedQuick) { await c.waitFor(() => c.mainState() === 'meeting', 5000); cur = live(); }
      // 起動の復旧（0.6.0 の下書きのページ）が済むのを待ってから、録音中の会議の下書きがまだあるかを見る
      c.out.recoverDone = await c.waitFor(() => c.trace().some((t) => t.kind === 'ack' && t.cmd === 'meeting.recover'), 8000);
      await c.sleep(50);
      c.out.stillRecording = c.mainState() === 'meeting';
      c.out.draftsAfterReady = c.store.draftFiles();
      const kept = cur ? c.store.readDraftFile(cur.name) : null;
      c.out.liveDraftKept = Boolean(cur && kept && kept.state === 'ok' && kept.value.pageId === cur.r.value.pageId);
      c.shortcuts[hk]();   // 止める
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      await c.waitFor(() => c.mainState() === 'idle' && c.store.listPages().length >= 4 && !c.store.draftFiles().length, 8000);
      await c.sleep(50);
      c.out.draftsEnd = c.store.draftFiles();
    } },
  // 0.7.0 の前の直し（第2a1回 M-4 の点検で残したこと）: 締めの返事を待つ会議（窓 D0 を開いたままなので DB は答え待ち）は、録音の状態が
  // 待機に戻っても「忙しい」。省電力の抑止を外さず、閉じるボタンで確かめを出す（偽の確かめは［キャンセル］を返す）。［移す］の後、
  // 締めと要約の試みが済んだら抑止を外す
  'finalize-wait-busy': { engine: true, noDbWait: true, dialog: 'hold', env: { NATSU_TEST_MIGRATE_DELAY_MS: '200' },
    files: { 'settings.json': ({ base }) => JSON.stringify({ ...base, stayInTray: false, startupOnMigrated: 1 }) },   // 0.22.3 SU-A で意図して足した: ✕ で終わる人の形（トレイに残す人には確かめが出ない）
    prepare: (ud) => { oldPages(ud, [1]); },
    act: async (c) => {
      const hk = (await c.handlers['settings:get']()).meetingHotkey;
      const held = () => { let n = 0; for (const [k] of c.powerBlocks()) n += k === 'start' ? 1 : -1; return n > 0; };
      c.out.dialogShown = await c.waitFor(() => c.dialogs().length === 1, 10000);
      await c.waitFor(() => c.mainState() === 'idle', 10000);
      c.shortcuts[hk]();   // 始める
      c.out.started = await c.waitFor(() => c.mainState() === 'meeting', 5000);
      c.shortcuts[hk]();   // 止める
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      c.out.waiting = await c.waitFor(() => c.mainNotices().includes('録音を保存しました。議事録は準備ができしだい作ります') && c.mainState() === 'idle', 6000);   // 0.9.4 P-1
      await c.sleep(50);
      c.out.dbWhileWaiting = c.dbState();
      c.out.powerHeldWhileWaiting = held();
      let prevented = false;
      c.mainWin.emit('close', { preventDefault() { prevented = true; } });
      c.out.closeDialogs = c.syncDialogs();
      c.out.closePrevented = prevented;
      c.out.quitCallsAfterClose = c.quitCalls();
      c.answerDialog(0);
      c.out.ready = await c.waitFor(() => c.dbState() === 'ready', 10000);
      c.out.finalized = await c.waitFor(() => c.store.listPages().length >= 2 && !c.store.draftFiles().length, 8000);
      c.out.powerReleasedAfter = await c.waitFor(() => !held() && c.mainState() === 'idle', 8000);
    } },
  // 0.7.0 の前の直し（第2a1回 M-4 の点検で残したこと）: 窓 D0 を開いたまま録音を始め、録音の最中に［今は移さずに終える］。録音を途中で
  // 切らずに続け、平易な知らせを1回出す。録音を止めて下書きに書き終えたら終える（natsu.db は作らず、元の JSON もそのまま。下書きは
  // 2つの区間を持ったまま残り、次の起動で復旧する）
  'migrate-quit-recording': { engine: true, noDbWait: true, dialog: 'hold', quitEmits: true, env: { NATSU_TEST_MIGRATE_DELAY_MS: '200' },
    files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    prepare: (ud) => { oldPages(ud, [1]); shaBefore = jsonShas(ud); },
    act: async (c) => {
      const hk = (await c.handlers['settings:get']()).meetingHotkey;
      c.out.dialogShown = await c.waitFor(() => c.dialogs().length === 1, 10000);
      await c.waitFor(() => c.mainState() === 'idle', 10000);
      c.shortcuts[hk]();   // 始める（窓 D0 は開いたまま）
      c.out.started = await c.waitFor(() => c.mainState() === 'meeting', 5000);
      const live = () => c.store.draftFiles().map((name) => ({ name, r: c.store.readDraftFile(name) }))
        .find((x) => x.r.state === 'ok' && typeof x.r.value.pageId === 'string' && x.r.value.pageId);
      const cur = live();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      await c.waitFor(() => c.trace().some((t) => t.kind === 'draft' && cur && t.pageId === cur.r.value.pageId && t.segs >= 1), 4000);
      c.answerDialog(1);   // ［今は移さずに終える］
      await c.sleep(400);
      c.out.quitCallsWhileRecording = c.quitCalls();
      c.out.stillRecording = c.mainState() === 'meeting';
      c.shortcuts[hk]();   // 止める
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      c.out.quitAfterStop = await c.waitFor(() => c.quitCalls() >= 1, 8000);
      c.out.closed = await c.waitFor(() => c.quitCalls() >= 2 && c.dbState() === 'down', 10000);
      const kept = cur ? c.store.readDraftFile(cur.name) : null;
      c.out.draftSegs = kept && kept.state === 'ok' ? kept.value.segments.length : -1;
      c.out.jsonShaBefore = shaBefore;
      c.out.jsonShaAfter = jsonShas(c.userData);
    } },
  // 第2a1回 M-4 の点検で足した場面（下書きの復旧は1つずつ回す）: 起動のときは 0.6.0 の下書き（pageId が無い）を読めず、やり直しの
  // 時計が置かれる。窓 D0 を開いたまま（DB は移行の答え待ち）、そのやり直しが2つ重なって走る。並べて回すと、2つが同じ下書きを読んで
  // 別々の新しい ID で2つの「（復旧）」のページを作る
  'migrate-draft-retry-twice': { noDbWait: true, dialog: 'hold', env: { NATSU_TEST_MIGRATE_DELAY_MS: '200' },
    files: { 'settings.json': pretty(TYPICAL), 'data/draft.json': pretty(OLD_DRAFT) },
    faults: [{ op: 'read', match: /draft\.json$/, code: 'EBUSY', times: 7 }],   // 起動の1回の読み（1 + READ_WAITS の 6）だけ読めない
    prepare: (ud) => { oldPages(ud, [1]); },
    act: async (c) => {
      c.out.dialogShown = await c.waitFor(() => c.dialogs().length === 1, 10000);
      await c.waitFor(() => (c.timers.retryDraftRecovery || []).length > 0, 5000);
      const retry = (c.timers.retryDraftRecovery || [])[0];
      c.out.retries = (c.timers.retryDraftRecovery || []).length;
      const runs = retry ? [retry(), retry()] : [];
      await c.sleep(100);
      c.out.dbBefore = c.dbState();
      c.answerDialog(0);
      c.out.ready = await c.waitFor(() => c.dbState() === 'ready', 10000);
      await Promise.race([Promise.all(runs), c.sleep(8000)]);
      await c.sleep(50);
      c.out.draftsEnd = c.store.draftFiles();
    } },
  // 第2a1回 M-4（RF17。計画の外で足した場面）: 前の起動で移した後に、古い版（0.6.0）がページを1つ足し、壊れたページのファイルも1つ置いた。
  // 起動のたびの取り込みで入れて知らせ D5、飛ばしたファイルの組が前と変わったので知らせ D3
  'reimport-after-migrate': { files: { 'settings.json': pretty(TYPICAL) },
    prepare: (ud) => {
      const fs = require('node:fs');
      const path = require('node:path');
      oldPages(ud, [1, 1]);
      const r = require('../../src/db/migrate').migrate({ sqlite: require('node:sqlite'), dataDir: path.join(ud, 'data') });
      if (!r.ok) throw new Error(`場面の用意: 移せない（${r.code}）`);
      oldPages(ud, [2]);   // 古い版が後で書いたページ（ID は時刻と乱数で新しい）
      fs.writeFileSync(path.join(ud, 'data', 'pages', 'pbroken0002.json'), '{"id":"pbroken0002","title":"壊れ');
    } },
  // 第2a1回 M-4（D7。計画の外で足した場面）: 新しい版の NaTsu で作られた DB（user_version が大きい）は読むだけで開き、知らせ D7
  'db-newer': { files: { 'settings.json': pretty(TYPICAL) },
    prepare: (ud) => {
      const path = require('node:path');
      const sqlite = require('node:sqlite');
      oldPages(ud, [1]);
      const dataDir = path.join(ud, 'data');
      const r = require('../../src/db/migrate').migrate({ sqlite, dataDir });
      if (!r.ok) throw new Error(`場面の用意: 移せない（${r.code}）`);
      const db = new sqlite.DatabaseSync(path.join(dataDir, 'natsu.db'));
      try { db.exec('pragma user_version = 99'); } finally { db.close(); }
    },
    act: async (c) => { c.out.dbState = c.dbState(); } },
  // 第2a1回 M-4（ST9）: 手の空いたときだけ1日1回 daily の控えを取る。録音中に見ても取らない（見直しの時計を置く）。録音を締め、要約の
  // 試み（要約エンジンが無いので欄に理由を書くだけ）が済んでから見ると1回取り、同じ日にもう一度見ても取らない
  'snapshot-daily': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const hk = (await c.handlers['settings:get']()).meetingHotkey;
      const checks = () => c.timers.checkDailySnapshot || [];
      c.out.scheduledAtStart = checks().length;
      c.shortcuts[hk]();
      await c.waitFor(() => c.mainState() === 'meeting', 5000);
      if (checks().length) await checks()[checks().length - 1]();
      c.out.snapshotKindsDuringMeeting = c.snapshotKinds();
      c.shortcuts[hk]();
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: true });
      await c.waitFor(() => { const p = c.store.listPages()[0]; return Boolean(p && c.store.getPage(p.id) && c.store.getPage(p.id).summaryError) && c.mainState() === 'idle'; }, 8000);
      await c.sleep(50);
      for (let i = 0; i < 2; i++) if (checks().length) await checks()[checks().length - 1]();
      c.out.snapshotKindsAfter = c.snapshotKinds();
    } },
  // 第2a1回 M-4（点検の申し送り。データの守り）: DB に入った後で保存の決まり（ブロックは 2,000 個まで）を超えたページ（画面の［行を足す］は
  // 数を見ない）に、要約の書き戻し（page.put）が bad-args で断られても、黙って飲まずに平易な文で知らせる
  'summary-bad-args': { files: { 'settings.json': pretty(TYPICAL),
      'data/pages/pbig000001.json': JSON.stringify({ id: 'pbig000001', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: Array.from({ length: 2000 }, (_, i) => ({ id: `b${i}`, type: 'bullet', text: `行 ${i}`, cites: [] })), memo: '', createdAt: '2026-10-01T00:00:00.000Z', summaryError: '' }),
      'data/transcripts/pbig000001.json': JSON.stringify({ id: 'pbig000001', segments: [] }) },
    act: async (c) => {
      c.out.inserted = Boolean(await c.appCall('block.insert', { pageId: 'pbig000001', afterBlockId: '', type: 'bullet' }));
      try { c.out.summary = await c.handlers['page:summarize']({}, 'pbig000001'); } catch (e) { c.out.summaryThrew = String((e && e.code) || (e && e.message) || e); }
      await c.sleep(50);
    } },
  // 第1c回 Task C-2: 設定のカード「オンライン」の IPC を main で本当に呼ぶ（Claude Code の場所が無いときの文・［PC の中だけ］は片道）。
  // Claude Code の場所は無いファイルに向ける（本物の claude を探しに行かない。子は起こさない）。
  // settings.json の cloudTranscribe・sttProvider は前の版が書いた値（読まれず、消されないことを見る）。
  // 第1d回 A-4（RL10・F11）で意図して変えた: 鍵の IPC（cloud:*）の受け口を消したので、鍵の保存・確かめ・消すと、前の版の groq・custom の鍵が
  // 残ることの場面を外した（Claude Code と［PC の中だけ］の部分だけを残す。受け口が無いことと前の版の鍵を起動で消すことは stage1d.ipc の old-keys）
  'cloud-ipc': { files: { 'settings.json': pretty({ ...TYPICAL, cloudTranscribe: 'off', sttProvider: 'groq', claudeExe: '/natsu-test-missing/claude.exe' }) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      // 前の版の画面が送っていた4つのキーは保存しない（settings.json には前の版の値が残る）
      o.saved = await h('settings:save', UI({ cloudTranscribe: 'on', sttProvider: 'custom', sttBaseUrl: 'https://stt.example/v1', sttModel: 'm', claudeExe: '/natsu-test-missing/claude.exe' }));
      o.settingsAfterSave = String(c.read('settings.json') || '');
      o.claude = await h('claude:status');
      o.localOnlyTrue = await h('meeting:set-local-only', true);
      o.localOnlyFalse = await h('meeting:set-local-only', false);
    } },
  // 第1d回 Task A-3（RL11・F5）: --relay=text。1回目の会議の1つ目の区間が中継で文字になった後に、D1 で札を取り消す（revoked_at）。
  // 2つ目の区間は中継が 401 login → 手元でやり直す。3つ目の区間は札が無いので中継へ送らない（同じ会議で「ログインしていない」を重ねない）。
  // 2回目の会議（区間 1 つ）も、札が消えたので中継へ何も送らない
  'relay-revoke': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const o = c.out;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      o.secretsBefore = fileText('secrets.json');
      o.m1 = await relayMeeting(c, 3, { afterFirst: async () => {
        o.firstCloud = await c.waitFor(() => /区間 s1 → cloud\(relay\)/.test(logText(c)), 15000);
        await c.relay.revoke();
      } });
      o.secretsAfter = fileText('secrets.json');
      o.settingsAfter = fileText('settings.json');
      o.statusCloudAfter = c.handlers['meeting:status']().cloud;
      o.m2 = await relayMeeting(c, 1);
    } },
  // 第1d回 Task A-3（F5）: --relay=text。第1d回 A-11 で cookie にした: 種の cookie A を偽の Access で取り消し（Zero Trust の Revoke）、
  // 文字起こしの要求を中継の前で 800 ミリ秒止めている間に、設定の画面と同じ IPC（account:login。偽のログインの窓は ok）でログインし直す
  // （cookie B。取り消した人は 1 分ほどログインし直せないので、中継の時計を 61 秒進めてから）。遅れて届いた A の 401 で、しまった B を消さない。
  // 次の会議は B で中継へ送る
  'relay-relogin': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      o.secretsBefore = fileText('secrets.json');
      await c.relay.revoke();
      c.advanceClock(61000);
      c.relay.setFront('delay-stt');
      o.m1 = await relayMeeting(c, 1, { afterFirst: async () => {
        o.login = await h('account:login');
        o.secretsRelogin = fileText('secrets.json');
      } });
      o.secretsAfter = fileText('secrets.json');
      c.relay.setFront('');
      o.m2 = await relayMeeting(c, 1);
    } },
  // 第1d回 A-3 の点検の直し（F5）: --relay=text。文字起こしの要求を中継の前で 800 ミリ秒止めている間に、設定の画面と同じ IPC で
  // ログアウトする（第1d回 A-11: Access のログアウトがその人の cookie を取り消す）。遅れて届いた古い cookie の 401 は、自分でログアウトした後なので
  // 「ログインが切れた」（L3）を出さない。その区間は手元でやり直す
  'relay-logout': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      o.secretsBefore = fileText('secrets.json');
      c.relay.setFront('delay-stt');
      o.m1 = await relayMeeting(c, 1, { afterFirst: async () => {
        o.logout = await h('account:logout');
      } });
      o.secretsAfter = fileText('secrets.json');
      c.relay.setFront('');
    } },
  // 第1d回 Task A-3（RL11）: --relay=daily-cap（1人の1日の上限 4 秒）。1回目の会議は 3 秒・2 秒・2 秒の区間で、2つ目が上限（scope user）。
  // 3つ目は hold の間なので中継へ何も送らない。11 分後の2回目の会議も、日が替わるまでの hold なので送らない（quota の 10 分とは違う）。
  // main と中継の時計を1日進めると、3回目の会議はクラウドに戻る
  // 0.9.4 CI-1: 時計の始まりは日本時間の正午（noonJst。走らせる時刻が 23:49 JST より後だと、11 分後が「日が替わった後」になって赤だった）
  'relay-day': { relaySeed: true, noonJst: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const o = c.out;
      o.m1 = await relayMeeting(c, 3);
      c.advanceClock(11 * 60 * 1000);
      o.m2 = await relayMeeting(c, 1);
      c.advanceClock(24 * 3600 * 1000);
      o.m3 = await relayMeeting(c, 1);
    } },
  // 第1d回 Task A-3（RL11）: --relay=quota（OpenAI の残高なし → 中継は 503 quota）など。1回目の会議（区間 1 つ）で hold が付き、
  // 9 分後の2回目は中継へ何も送らず、さらに 2 分後（11 分後）の3回目はまた中継へ送る（hold は 10 分）
  'relay-hold': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const o = c.out;
      o.m1 = await relayMeeting(c, 1);
      c.advanceClock(9 * 60 * 1000);
      o.m2 = await relayMeeting(c, 1);
      c.advanceClock(2 * 60 * 1000);
      o.m3 = await relayMeeting(c, 1);
    } },
  // 第1d回 Task A-11（RL10・F20・F21・F22・F27）: ログインの IPC を main で本当に呼ぶ（mainrun の --relay。本物の中継のコードの前に偽の Access。
  // ログインは偽のログインの窓）。1つの流れ: 設定を開く → 窓が開いている間にもう一度押す → 窓を閉じる（cancel）→ cookie が無い・/v1/me が 403・
  // /auth/done が 403・503・読めない（プロキシ）・許していないホストへ行く → ほかのチームの Access へ行く → オフラインで押す → ログインできる → 設定を開く・オフライン →
  // 画面の保存 → ログアウト → もう一度ログイン（中継の時計を 61 秒進める: 偽の Access はログアウトの時より後の cookie を通す）→ 中継の前で
  // 切れた中のログアウト → ログインしていない logout。どの account:status の前後でも中継への要求の数を見る
  'access-ipc': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      const r = c.relay;
      const A = c.access;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      const statusCalls = [];
      const status = async () => { const n = r.calls().length; const st = await h('account:status'); statusCalls.push(r.calls().length - n); return st; };
      o.mail = A.mail();
      o.status0 = await status();
      // 窓が開いている間にもう一度押しても窓は1つ（前に出すだけ）。閉じたら両方 cancel
      A.mode('hold');
      const p1 = h('account:login');
      await c.sleep(30);
      const p2 = h('account:login');
      await c.sleep(30);
      o.winsWhileOpen = A.wins().length;
      o.focusedWhileOpen = A.wins()[0] ? A.wins()[0].focused : 0;
      // 第1d回 A-11 の点検（F25）: ログインの窓が開いている（ログインの partition がある）間も、本体の窓と録音バーは必ず止める
      o.navProbe = A.navProbe();
      A.close();
      o.cancel = [await p1, await p2];
      o.secretsAfterCancel = fileText('secrets.json');
      for (const m of ['nocookie', 'denied', 'denied403', 'notready', 'failload', 'wander']) {
        A.mode(m);
        o[m] = await h('account:login');
        o[`${m}Secrets`] = fileText('secrets.json');
        o[`${m}Cookies`] = (await A.cookies()).length;
      }
      // 第1d回 A-11 の点検: 最初に着いた Access のホストに窓を留め、ほかのチームの Access への転送は止めて R14（{ホスト} は留めたホスト）
      A.mode('other-team');
      o.otherTeam = await h('account:login');
      o.otherTeamSecrets = fileText('secrets.json');
      o.otherTeamCookies = (await A.cookies()).length;
      c.setOnline(false);
      const w0 = A.wins().length;
      o.offline = await h('account:login');
      o.offlineWins = A.wins().length - w0;
      c.setOnline(true);
      A.mode('ok');
      o.login = await h('account:login');
      o.secretsRaw = fileText('secrets.json');
      o.settingsAfter = fileText('settings.json');
      o.cookiesAfterLogin = (await A.cookies()).map((x) => `${x.name}|${x.domain}`).sort();
      o.status1 = await status();
      c.setOnline(false);
      o.statusOffline = await status();
      c.setOnline(true);
      o.saveSpoof = await h('settings:save', UI({ accountEmail: r.mail('other') }));
      o.settingsAfterSpoof = fileText('settings.json');
      const n0 = r.calls().length;
      o.logout = await h('account:logout');
      o.logoutCalls = r.calls().slice(n0);
      o.cookiesAfterLogout = (await A.cookies()).length;
      o.secretsAfterLogout = fileText('secrets.json');
      o.settingsAfterLogout = fileText('settings.json');
      o.status2 = await status();
      o.statusCalls = statusCalls;
      c.advanceClock(61000);
      o.login2 = await h('account:login');
      r.setFront('drop');
      o.logoutDown = await h('account:logout');
      r.setFront('');
      o.secretsAfterLogoutDown = fileText('secrets.json');
      o.settingsAfterLogoutDown = fileText('settings.json');
      o.cookiesAfterLogoutDown = (await A.cookies()).length;
      const n1 = r.calls().length;
      o.logoutSignedOut = await h('account:logout');
      o.callsAtSignedOutLogout = r.calls().length - n1;
      o.relayCalls = r.calls();
      o.clears = A.clears();
    } },
  // 同じ IPC の、暗号にできない PC（mainrun の --no-store: 偽の safeStorage の isAsyncEncryptionAvailable が false）。settings.json には前のログインの
  // メールだけが残っている（しまった cookie は無い: ログインしていない形で、メールは返さない）。窓でログインできても cookie をしまえず store（R16）、
  // partition の cookie も消す（その場のメモリだけで使い続けない）
  'access-ipc-nostore': { files: { 'settings.json': pretty({ ...TYPICAL, accountEmail: require('./relay-run').mail('mae') }) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      o.status0 = await h('account:status');
      o.login = await h('account:login');
      o.secretsRaw = fileText('secrets.json');
      o.settingsAfter = fileText('settings.json');
      o.cookies = (await c.access.cookies()).length;
      o.status1 = await h('account:status');
    } },
  // 第1d回 A-11（F27）: --relay=text・ログインしていない PC。録音中に設定の［ログイン］を押して窓を開いたまま（偽のログインの窓は hold）、
  // 録音を止めて議事録ができる。その後に窓を閉じると cancel
  'access-recording': { engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const o = c.out;
      let loginP = null;
      c.access.mode('hold');
      o.m1 = await relayMeeting(c, 2, { afterFirst: async () => {
        loginP = h('account:login');
        await c.sleep(30);
        o.winsDuring = c.access.wins().filter((w) => !w.closed).length;
        o.stateDuring = c.mainState();
      } });
      o.winsOpenAfterStop = c.access.wins().filter((w) => !w.closed).length;
      c.access.close();
      o.login = await loginP;
    } },
  // 第1d回 A-11（F26）: --relay=text・--access-login=unreadable。起動のときに safeStorage が復号できない（一時的に使えない）。しまった cookie を
  // 消さず、1回目の会議は手元（key-unreadable。L2・L3 を出さない）。復号できるようになったら、次の会議の経路の判断で戻して中継へ送る
  'access-unreadable': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_BASE_SETTINGS },
    act: async (c) => {
      const o = c.out;
      const fileText = (rel) => { const b = c.read(rel); return b ? b.toString('utf8') : null; };
      o.secretsBefore = fileText('secrets.json');
      o.status0 = await c.handlers['account:status']({});
      o.m1 = await relayMeeting(c, 1);
      o.secretsAfterM1 = fileText('secrets.json');
      c.access.allowDecrypt();
      o.m2 = await relayMeeting(c, 1);
      o.status1 = await c.handlers['account:status']({});
    } },
  // 第1d回 A-11（RL10・F19）: しまったログインの様子を account:status で見る（外へ通信しない）。--relay-expired なら期限の切れた cookie で起動
  'access-status': { relaySeed: true, files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const o = c.out;
      const n = c.relay.calls().length;
      o.status = await c.handlers['account:status']({});
      o.statusCalls = c.relay.calls().length - n;
      const b = c.read('secrets.json');
      o.secretsRaw = b ? b.toString('utf8') : null;
      o.settingsText2 = String(c.read('settings.json') || '');
      o.cookies = (await c.access.cookies()).map((x) => x.name);
    } },
  // 第1d回 Task A-4（F11・K2）: 起動のときに 0.7.0 までの鍵（--old-keys が置く groq・openai・custom と退けた控え）を purgeOld で消す。
  // ログインの札（種をまいた relay）は残る。鍵の IPC（cloud:*）の受け口は無く、ログインの IPC（account:*）はある
  'old-keys': { relaySeed: true, files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const o = c.out;
      const b = c.read('secrets.json');
      o.secretsRaw = b ? b.toString('utf8') : null;
      o.cloudHandlers = Object.keys(c.handlers).filter((k) => k.startsWith('cloud:')).sort();
      o.accountHandlers = Object.keys(c.handlers).filter((k) => k.startsWith('account:')).sort();
      o.status = await c.handlers['account:status']({});
    } },
  // 第1c回 Task C-2 の直し: ［この会議は PC の中だけ］の IPC は片道（RF28）。会議の外と、会議中に true の後で false を送る。
  // 同意は既定（ask）のまま: 会議の始めに外へ聞きに行かない
  'local-only-ipc': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const draft = () => { try { return JSON.parse(c.read('data/draft.json').toString('utf8')).localOnly; } catch (_) { return null; } };
      const o = c.out;
      o.idleTrue = await h('meeting:set-local-only', true);
      o.idleFalse = await h('meeting:set-local-only', false);
      o.start = await h('meeting:toggle');
      o.draftAtStart = draft();
      o.falseBefore = await h('meeting:set-local-only', false);
      o.draftAfterFalseBefore = draft();
      o.on = await h('meeting:set-local-only', true);
      o.draftAfterOn = draft();
      o.off = await h('meeting:set-local-only', false);
      o.offAgain = await h('meeting:set-local-only', 'false');
      o.draftAfterOff = draft();
      o.discard = await h('meeting:discard');
    } },
  // 第1c回 合流（B3・C2）: 設定の「要約（Claude）」の状態（claude:status）と窓の後の確かめを偽の claude（helpers/fake-claude.js）で通す。
  // claude: true の場面は mainrun の spawn が偽の claude と userData の claude-noexec.exe だけを本当に起こす（ほかは起こさない）。
  // auth status の答え方は FAKE_CLAUDE_AUTH（子を起こすときの process.env）で変える。-p は呼ばない
  'claude-status': { claude: true,
    files: { 'bin/claude.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, claudeExe: require('node:path').join(userData, 'bin', 'claude.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const fs = require('node:fs');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const logFile = p.join(c.userData, '..', 'claude-status.log');
      process.env.FAKE_CLAUDE_LOG = logFile;
      const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
      const o = c.out;
      // 1語の要求は、ログインの窓を閉じた後だけに送る（［確かめる］は無い: 計画 docs/plans/2026-12-27-ai-names.md）。窓は mainrun が覚えるだけ
      const ping = async () => (await onWin(() => h('claude:login'))).status;
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      process.env.FAKE_CLAUDE_MODE = 'ok';
      o.ok = await h('claude:status');
      o.authBeforeBoth = lines().length;
      o.both = await Promise.all([h('claude:status'), h('claude:status')]);
      o.authAfterBoth = lines().length;
      // 第1b回の続き Lane F-b: 窓の後の確かめは auth status の後に小さな -p を1つ送る
      o.linesBeforePing = lines().length;
      o.pinged = await ping();
      o.linesAfterPing = lines().length;
      process.env.FAKE_CLAUDE_MODE = 'expired401';   // 利用者の PC の 0.5.0: auth status は claude.ai、-p だけが 401
      o.expiredStatus = await h('claude:status');
      o.expired = await ping();
      process.env.FAKE_CLAUDE_MODE = 'limit';
      o.limited = await ping();
      process.env.FAKE_CLAUDE_MODE = 'overloaded';   // 混み合い（ログインはできている）
      o.overloaded = await ping();
      process.env.FAKE_CLAUDE_MODE = 'ok';
      process.env.FAKE_CLAUDE_AUTH = 'none';
      o.notLogged = await ping();
      process.env.FAKE_CLAUDE_AUTH = 'api_key';
      o.apiKey = await ping();
      process.env.FAKE_CLAUDE_AUTH = 'mystery';
      o.unknown = await ping();
      o.claudeLog = lines();
      // 確かめの要求の時間切れと、auth status は通ったのに -p を起こせない。main が呼ぶ claude-cli の claudePing を、この間だけ
      // 短い時間切れ（60 秒は待たない）か、起こすと投げる spawn で包む（文は main の 60 秒のまま）。偽の claude の記録の数は上で取った
      const cli = require('../../src/claude-cli');
      const realPing = cli.claudePing;
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      try {
        process.env.FAKE_CLAUDE_MODE = 'slow';
        process.env.FAKE_CLAUDE_DELAY = '20000';
        cli.claudePing = (a) => realPing({ ...a, timeoutMs: 300 });
        o.pingTimeout = await ping();
        process.env.FAKE_CLAUDE_MODE = 'ok';
        cli.claudePing = (a) => realPing({ ...a, spawn: () => { const e = new Error('spawn ENOENT'); e.code = 'ENOENT'; throw e; } });
        o.pingNotFound = await ping();
      } finally {
        cli.claudePing = realPing;
        delete process.env.FAKE_CLAUDE_DELAY;
        process.env.FAKE_CLAUDE_MODE = 'ok';
      }
      const noexec = p.join(c.userData, 'claude-noexec.exe');
      fs.writeFileSync(noexec, 'not a program\n');
      fs.chmodSync(noexec, 0o644);
      o.savedNoexec = await h('settings:save', UI({ claudeExe: noexec }));
      o.noexec = await ping();
    } },
  // 第1b回の続き Lane F-c・F-d: ［Claude Code にログイン］［Claude Code を入れる］。claude.exe は userData の bin の空のファイル（mainrun が
  // 偽の claude を node で起こす）。見える窓を開く powershell.exe は mainrun が本当には起こさず覚えるだけ（launches）。窓を開く間だけ
  // process.platform を win32 と読ませる（Windows のほかでは窓を開かない: claude-cli.test.js が見る）
  'claude-window': { claude: true,
    files: { 'bin/claude.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, claudeExe: require('node:path').join(userData, 'bin', 'claude.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const fs = require('node:fs');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const logFile = p.join(c.userData, '..', 'claude-window.log');
      process.env.FAKE_CLAUDE_LOG = logFile;
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      process.env.FAKE_CLAUDE_MODE = 'ok';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-test-window';
      const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
      const o = c.out;
      const real = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      try {
        o.login = await h('claude:login');
        o.linesAfterLogin = lines().map((l) => l.kind);
        o.both = await Promise.all([h('claude:login'), h('claude:install')]);   // 窓は1つずつ（2つ目は busy）
        o.install = await h('claude:install');
        c.launchPlan.push(1);
        o.failed = await h('claude:install');
        o.savedMissing = await h('settings:save', UI({ claudeExe: p.join(c.userData, 'bin', 'none.exe') }));
        o.loginMissing = await h('claude:login');
        o.launches = c.launches.slice();
      } finally {
        Object.defineProperty(process, 'platform', { value: real, configurable: true });
        delete process.env.ANTHROPIC_API_KEY;
      }
    } },
  // 0.22.0 CX-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4・AQ220-7）: 設定の「要約に使う AI」と ChatGPT の口（codex:status と窓の後の確かめ）。
  // 偽の codex（helpers/fake-codex.js）を codex: true の場面だけ mainrun が node で起こす。初めて Codex を選んだ保存で知らせが1回だけ出て、
  // 印（codexNoticeShown）が設定に残る（Claude Code に戻してまた選んでも、2回目は出さない）
  'codex-status': { codex: true,
    files: { 'bin/codex.exe': '', 'settings.json': pretty({ ...TYPICAL }) },
    act: async (c) => {
      const p = require('node:path');
      const fs = require('node:fs');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const logFile = p.join(c.userData, '..', 'codex-status.log');
      process.env.FAKE_CODEX_LOG = logFile;
      process.env.FAKE_CODEX_LOGIN = 'chatgpt';
      process.env.FAKE_CODEX_MODE = 'ok';
      process.env.OPENAI_API_KEY = 'sk-test-codex-status';
      const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
      const settingsNow = () => JSON.parse(fs.readFileSync(p.join(c.userData, 'settings.json'), 'utf8'));
      const o = c.out;
      const FAKE = p.join(c.userData, 'bin', 'codex.exe');
      const ping = async () => (await onWin(() => h('codex:login'))).status;
      o.noticesBefore = c.mainNotices().length;
      o.savedClaude = await h('settings:save', UI({ summaryAi: 'claude', codexExe: FAKE }));
      o.noticesAfterClaude = c.mainNotices().slice(o.noticesBefore);
      o.savedCodex = await h('settings:save', UI({ summaryAi: 'codex', codexExe: FAKE }));
      o.flagAfterFirst = settingsNow().codexNoticeShown;
      o.aiAfterFirst = settingsNow().summaryAi;
      o.savedCodexAgain = await h('settings:save', UI({ summaryAi: 'codex', codexExe: FAKE }));
      o.savedBack = await h('settings:save', UI({ summaryAi: 'claude', codexExe: FAKE }));
      o.savedCodexThird = await h('settings:save', UI({ summaryAi: 'codex', codexExe: FAKE }));
      o.noticesAfter = c.mainNotices().slice(o.noticesBefore);
      o.savedBad = await h('settings:save', UI({ summaryAi: 'gpt', codexExe: FAKE }));
      o.aiAfterBad = settingsNow().summaryAi;
      o.savedCmd = await h('settings:save', UI({ summaryAi: 'codex', codexExe: 'C:\\npm\\codex.cmd' }));
      o.exeAfterCmd = settingsNow().codexExe;
      await h('settings:save', UI({ summaryAi: 'codex', codexExe: FAKE }));
      o.ok = await h('codex:status');
      o.test = await ping();
      process.env.FAKE_CODEX_MODE = 'limit';
      o.limited = await ping();
      process.env.FAKE_CODEX_MODE = 'ok';
      process.env.FAKE_CODEX_LOGIN = 'apikey';
      o.apiKey = await h('codex:status');
      process.env.FAKE_CODEX_LOGIN = 'none';
      o.notLogged = await ping();
      process.env.FAKE_CODEX_LOGIN = 'old';
      o.old = await h('codex:status');
      process.env.FAKE_CODEX_LOGIN = 'chatgpt';
      o.codexLog = lines();
      await h('settings:save', UI({ summaryAi: 'codex', codexExe: p.join(c.userData, 'no-such-codex.exe') }));
      o.missing = await h('codex:status');
      o.claudeLog = c.claudeCalls();
      delete process.env.OPENAI_API_KEY;
    } },
  // 0.22.0 CX-1: ［ChatGPT（Codex）にログイン］［ChatGPT（Codex）を入れる］。codex.exe は userData の bin の空のファイル（mainrun が偽の codex を
  // node で起こす）。見える窓を開く powershell.exe は mainrun が本当には起こさず覚えるだけ（launches）。窓を開く間だけ process.platform を win32 と読ませる
  'codex-window': { codex: true,
    files: { 'bin/codex.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, summaryAi: 'codex', codexNoticeShown: true, codexExe: require('node:path').join(userData, 'bin', 'codex.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const fs = require('node:fs');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const logFile = p.join(c.userData, '..', 'codex-window.log');
      process.env.FAKE_CODEX_LOG = logFile;
      process.env.FAKE_CODEX_LOGIN = 'chatgpt';
      process.env.FAKE_CODEX_MODE = 'ok';
      process.env.OPENAI_API_KEY = 'sk-test-codex-window';
      const lines = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
      const o = c.out;
      const real = process.platform;
      // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1）で意図して変えた: 入れる窓は PowerShell 7 が見つかったときだけ開く。
      // Linux の CI に本物の pwsh は無いので、main が探す codexCli.findPwsh をこの場面の間だけ「見つかった」にする（無いときは codex-window-open の場面）
      const cli = require('../../src/codex-cli');
      const realFind = cli.findPwsh;
      cli.findPwsh = () => ({ ok: true, exe: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' });
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      try {
        o.login = await h('codex:login');
        o.linesAfterLogin = lines().map((l) => l.kind);
        o.both = await Promise.all([h('codex:login'), h('codex:install')]);
        o.install = await h('codex:install');
        o.launches = c.launches.slice();
      } finally {
        cli.findPwsh = realFind;
        Object.defineProperty(process, 'platform', { value: real, configurable: true });
        delete process.env.OPENAI_API_KEY;
      }
    } },
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1・4・8）: ［ChatGPT（Codex）を入れる］の窓が開いている間と閉じた後。
  // PowerShell 7 の場所は main が codexCli.findPwsh() で探す（この場面はその間だけ差し替える。Linux の CI に本物の pwsh は無い）。
  // 窓を開く隠した PowerShell は mainrun の launchPlan の 'hold' で閉じずに持ち、closeLaunch で閉じる
  'codex-window-open': { codex: true,
    files: { 'bin/codex.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, summaryAi: 'codex', codexNoticeShown: true, codexExe: require('node:path').join(userData, 'bin', 'codex.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      process.env.FAKE_CODEX_LOG = p.join(c.userData, '..', 'codex-window-open.log');
      process.env.FAKE_CODEX_LOGIN = 'chatgpt';
      process.env.FAKE_CODEX_MODE = 'ok';
      const cli = require('../../src/codex-cli');
      const realFind = cli.findPwsh;
      const o = c.out;
      const closed = () => c.mainSent().filter((ch) => ch === 'codex:window-closed').length;
      const real = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      try {
        cli.findPwsh = () => ({ ok: false, code: 'no-pwsh' });
        o.noPwsh = await h('codex:install');
        o.launchesAfterNoPwsh = c.launches.length;
        o.statusAfterNoPwsh = await h('codex:status');
        cli.findPwsh = () => ({ ok: true, exe: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' });
        o.closedBefore = closed();
        c.launchPlan.push('hold');
        const install = h('codex:install');
        o.opened = await c.waitFor(() => c.launches.length === 1, 10000);
        o.statusOpen = await h('codex:status');
        o.busy = await h('codex:login');
        o.closedWhileOpen = closed();
        c.closeLaunch(0);
        o.install = await install;
        o.closedAfter = closed();
        o.statusAfter = await h('codex:status');
        c.launchPlan.push('hold');
        const login = h('codex:login');
        await c.waitFor(() => c.launches.length === 2, 10000);
        o.statusLogin = await h('codex:status');
        c.closeLaunch(0);
        o.login = await login;
        o.statusAfterLogin = await h('codex:status');
        o.launches = c.launches.slice();
      } finally {
        cli.findPwsh = realFind;
        Object.defineProperty(process, 'platform', { value: real, configurable: true });
      }
    } },
  // 0.22.2 Task O（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 10・AQ2212-3「古いときは［入れる］を出す」）: 古い版の ChatGPT（Codex）を
  // 状態の確かめ（login status）・ログインの窓の後の1語の要求（exec）で見たら、main が覚えて codex:status・codex:login の答えに
  // oldVersion の印を足す。exec の確かめが通るまで覚える（login status が通るだけでは忘れない）。要約の道は mainrun の --codex-status-after で見る
  'codex-old-version': { codex: true,
    files: { 'bin/codex.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, summaryAi: 'codex', codexNoticeShown: true, codexExe: require('node:path').join(userData, 'bin', 'codex.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      process.env.FAKE_CODEX_LOG = p.join(c.userData, '..', 'codex-old-version.log');
      const set = (login, mode) => { process.env.FAKE_CODEX_LOGIN = login; process.env.FAKE_CODEX_MODE = mode; };
      const o = c.out;
      const ping = async () => (await onWin(() => h('codex:login'))).status;
      // (1) 状態の確かめの道
      set('chatgpt', 'ok');
      o.fresh = await h('codex:status');
      set('old', 'ok');
      o.statusOld = await h('codex:status');
      set('chatgpt', 'ok');
      o.statusAfterOld = await h('codex:status');
      o.testClears = await ping();
      o.statusAfterClear = await h('codex:status');
      // (2) 1語の要求の道（ログインの窓の後）
      set('chatgpt', 'badflag');
      o.testOld = await ping();
      set('chatgpt', 'ok');
      o.statusAfterTestOld = await h('codex:status');
      await ping();
      o.statusAfterTestClear = await h('codex:status');
    } },
  // 計画 docs/plans/2026-12-27-ai-names.md の決めたこと 2: 入れる窓を閉じた後の確かめ。要約に選んでいる AI でログイン済みなら1語の要求まで
  'claude-install-check': { claude: true,
    files: { 'bin/claude.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, claudeExe: require('node:path').join(userData, 'bin', 'claude.exe') }) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const exe = require('node:path').join(c.userData, 'bin', 'claude.exe');
      const step = installSteps(c, 'FAKE_CLAUDE_LOG', () => h('claude:install'));
      const o = c.out;
      process.env.FAKE_CLAUDE_MODE = 'ok';
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      o.chosen = await step();
      process.env.FAKE_CLAUDE_AUTH = 'none';
      o.loggedOut = await step();
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      await h('settings:save', UI({ summaryAi: 'codex', claudeExe: exe }));
      o.notChosen = await step();
    } },
  'codex-install-check': { codex: true,
    files: { 'bin/codex.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, summaryAi: 'codex', codexNoticeShown: true, codexExe: require('node:path').join(userData, 'bin', 'codex.exe') }) },
    act: async (c) => {
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      const exe = require('node:path').join(c.userData, 'bin', 'codex.exe');
      const step = installSteps(c, 'FAKE_CODEX_LOG', () => h('codex:install'));
      const o = c.out;
      const cli = require('../../src/codex-cli');
      const realFind = cli.findPwsh;
      cli.findPwsh = () => ({ ok: true, exe: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' });
      try {
        process.env.FAKE_CODEX_MODE = 'ok';
        process.env.FAKE_CODEX_LOGIN = 'chatgpt';
        o.chosen = await step();
        process.env.FAKE_CODEX_LOGIN = 'none';
        o.loggedOut = await step();
        process.env.FAKE_CODEX_LOGIN = 'old';
        await h('codex:status');
        process.env.FAKE_CODEX_LOGIN = 'chatgpt';
        o.oldBefore = await h('codex:status');
        process.env.FAKE_CODEX_LOGIN = 'none';
        o.oldLogin = await onWin(() => h('codex:login'));
        process.env.FAKE_CODEX_LOGIN = 'chatgpt';
        c.launchPlan.push(1);
        o.failed = await step();
        o.oldAfterFailed = await h('codex:status');
        await h('settings:save', UI({ summaryAi: 'claude', codexExe: exe }));
        o.oldInstall = await step();
        o.oldAfterInstall = await h('codex:status');
        o.notChosen = await step();
        await h('settings:save', UI({ summaryAi: 'codex', codexExe: exe }));
        process.env.FAKE_CODEX_MODE = 'badflag';
        o.stillOld = await step();
        o.stillOldAfter = await h('codex:status');
      } finally {
        cli.findPwsh = realFind;
      }
    } },
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 9）: ［Claude Code を入れる］の窓が開いている間と閉じた後（Codex の場面と同じ形）
  'claude-window-open': { claude: true,
    files: { 'bin/claude.exe': '', 'settings.json': ({ userData }) => pretty({ ...TYPICAL, claudeExe: require('node:path').join(userData, 'bin', 'claude.exe') }) },
    act: async (c) => {
      const p = require('node:path');
      const h = (ch, ...a) => c.handlers[ch]({}, ...a);
      process.env.FAKE_CLAUDE_LOG = p.join(c.userData, '..', 'claude-window-open.log');
      process.env.FAKE_CLAUDE_AUTH = 'claude.ai';
      process.env.FAKE_CLAUDE_MODE = 'ok';
      const o = c.out;
      const closed = () => c.mainSent().filter((ch) => ch === 'claude:window-closed').length;
      const real = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      try {
        o.closedBefore = closed();
        c.launchPlan.push('hold');
        const install = h('claude:install');
        o.opened = await c.waitFor(() => c.launches.length === 1, 10000);
        o.statusOpen = await h('claude:status');
        o.busy = await h('claude:login');
        o.closedWhileOpen = closed();
        c.closeLaunch(0);
        o.install = await install;
        o.closedAfter = closed();
        o.statusAfter = await h('claude:status');
        c.launchPlan.push('hold');
        const login = h('claude:login');
        await c.waitFor(() => c.launches.length === 2, 10000);
        o.statusLogin = await h('claude:status');
        c.closeLaunch(0);
        o.login = await login;
        o.statusAfterLogin = await h('claude:status');
        o.launches = c.launches.slice();
      } finally {
        Object.defineProperty(process, 'platform', { value: real, configurable: true });
      }
    } },
  // 第1b回 Task A-2: 画面の覚え書き（N6・RF21・RF22・F1〜F4・F7）
  'ws-none': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => { c.out.ui = await c.handlers['ui:get']({}); } },
  'ws-restore': { files: { 'settings.json': pretty(TYPICAL),
      'data/pages/pkeep1.json': JSON.stringify({ id: 'pkeep1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }) },
    local: { [WS_FILE]: WS({ maximized: true, zoom: 1.5, sidebar: { width: 300, collapsed: true }, tabs: { open: ['page:pkeep1', 'page:pgone', 'live', 'dictation'], active: 'dictation' } }) },
    act: async (c) => {
      c.mainWin.webContents.emit('did-finish-load');
      c.out.ui = await c.handlers['ui:get']({});
    } },
  // 0.15.0 PH-3（計画 docs/plans/2026-11-03-150.md の決めたこと 19・F118）: サイドバーの木の開け閉め（tree.open）は今あるページだけを返す（無いページは落とし、数だけを記録に1行）
  'ws-tree-get': { files: { 'settings.json': pretty(TYPICAL),
      'data/pages/ptkeep1.json': JSON.stringify({ id: 'ptkeep1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }),
      'data/pages/ptkeep2.json': JSON.stringify({ id: 'ptkeep2', title: titleAt('2026-10-02T00:00:00.000Z'), blocks: [], createdAt: '2026-10-02T00:00:00.000Z' }) },
    local: { [WS_FILE]: WS({ tree: { open: ['ptgone1', 'ptkeep2', 'ptgone2', 'ptkeep1'], own: true } }) },
    act: async (c) => {
      c.out.ui = await c.handlers['ui:get']({});
      c.out.again = await c.handlers['ui:get']({});
      await c.handlers['ui:set']({}, { sidebar: { width: 300 } });   // D262: 別の項目を書いた後の覚え書き
      c.app.emit('will-quit', { preventDefault() {} });   // まとめ書きの残りを書き出す
    } },
  // 0.15.0 PL-1（計画 docs/plans/2026-11-03-150.md の決めたこと 37・F119）: ui:get はアイコンの選びの最近使ったもの（emojiRecent）も返す（辞書に無い値・重なりは
  // 読むときに落とす）。ui:set で足した値も同じ照らしで覚え、次の ui:get に出る
  // アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 覚えるのは色を外した線の絵だけ（絵文字は落とす）
  'ws-emoji-get': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS({ emojiRecent: ['ic:star', 'x', 'ic:star:red', '\u202e', '🚀', 'ic:key'] }) },
    act: async (c) => {
      c.out.ui = await c.handlers['ui:get']({});
      c.out.set = await c.handlers['ui:set']({}, { emojiRecent: ['ic:mic', '🦕', 'ic:star'] });
      c.out.again = await c.handlers['ui:get']({});
    } },
  // 0.15.1 PS-1（計画 docs/plans/2026-11-04-151.md の決めたこと 24・32・F158）: ui:get はサイドバーのセクション（sections）を照らして渡す（壊れた項目だけ既定）。
  // ui:set で送った形を覚えて次の ui:get に出す（後の版のセクションも残す）。ライブラリのタブ（'library'）も覚える。覚え書きの無い起動は既定
  'ws-sections-get': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS({ sections: { private: { open: false, sort: 'x', show: 10 }, favorites: { open: false } } }) },
    act: async (c) => {
      c.out.ui = await c.handlers['ui:get']({});
      c.out.set = await c.handlers['ui:set']({}, { sections: { private: { open: true, sort: 'edited', show: 5 }, favorites: { open: false } }, tabs: { open: ['library'], active: 'library' } });
      c.out.again = await c.handlers['ui:get']({});
      c.out.none = { sections: require('../../src/winstate').sectionsOf({}) };
    } },
  // 0.15.0 PH-4（計画 docs/plans/2026-11-03-150.md の決めたこと 24・F116）: 白紙のページの page:summarize は断る（Claude Code を呼ばない・ページを書かない）。
  // 画面と同じ役 app の口で白紙のページを作り、ページの rev・更新の時刻と、呼んだ子のプロセスを見る
  'blank-summarize': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const made = await c.appCall('page.create', {});
      c.out.made = made.id;
      c.out.before = (await c.appCall('page.get', { id: made.id })).page;
      c.out.sum = await c.handlers['page:summarize']({}, made.id);
      c.out.after = (await c.appCall('page.get', { id: made.id })).page;
    } },
  // 0.16.0 DX-1（計画 docs/plans/2026-11-04-160.md の決めたこと 50・R101）: データベースのページと行のページの page:summarize も断る（Claude Code を呼ばない・
  // ページも行も書かない）。画面と同じ役 app の口でデータベースと行を作る
  'db-summarize': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const made = await c.appCall('db.create', {});
      // データベースの行の題名（D77 の会議の題名でない）
      const row = await c.appCall('row.add', { db: made.id, title: '見積もり' });
      c.out.made = made.id; c.out.row = row.id;
      c.out.before = [(await c.appCall('page.get', { id: made.id })).page, (await c.appCall('page.get', { id: row.id })).page];
      c.out.sum = [await c.handlers['page:summarize']({}, made.id), await c.handlers['page:summarize']({}, row.id)];
      c.out.after = [(await c.appCall('page.get', { id: made.id })).page, (await c.appCall('page.get', { id: row.id })).page];
    } },
  // 0.16.0 DX-1（決めたこと 45）: 行のページのタブも起動し直して戻る（ui:get は、今ある行のタブを残し、ゴミ箱の行・ゴミ箱のデータベースの行のタブを外す）
  'ws-row-tabs': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const keep = (await c.appCall('db.create', {})).id;
      const gone = (await c.appCall('db.create', {})).id;
      // データベースの行の題名（D77 の会議の題名でない）
      const r1 = (await c.appCall('row.add', { db: keep, title: '見積もり' })).id;
      const r2 = (await c.appCall('row.add', { db: keep, title: '発注' })).id;   // データベースの行の題名（D77 の会議の題名でない）
      const r3 = (await c.appCall('row.add', { db: gone, title: '検収' })).id;   // データベースの行の題名（D77 の会議の題名でない）
      await c.appCall('rows.trash', { db: keep, ids: [r2] });
      await c.appCall('page.delete', { id: gone });
      c.out.ids = { keep, gone, r1, r2, r3 };
      c.out.set = await c.handlers['ui:set']({}, { tabs: { open: [`page:${r1}`, `page:${r2}`, `page:${keep}`, `page:${r3}`, 'page:rnotthere1'], active: `page:${r1}` } });
      c.out.ui = await c.handlers['ui:get']({});
    } },
  'ws-offscreen': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS({ bounds: { x: 3000, y: 100, width: 1000, height: 700 } }) } },
  'ws-minimized': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const w = c.mainWin;
      w.normal = { x: 300, y: 200, width: 1000, height: 700 };
      w.bounds = { x: -32000, y: -32000, width: 160, height: 28 };   // 最小化中の getBounds
      w.minimized = true;
      w.emit('move');
      c.power.emit('suspend');
    } },
  'ws-batch': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const w = c.mainWin;
      w.normal = { x: 400, y: 300, width: 1200, height: 800 }; w.emit('move');
      w.normal = { x: 420, y: 330, width: 1200, height: 800 }; w.emit('move');
      c.out.before = wsText(c);
      c.power.emit('suspend');
      c.out.after = wsText(c);   // 受け口が返った直後（同じ手番の中）に読む
    } },
  'ws-zoom': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      const wc = c.mainWin.webContents;
      const prevented = [];
      const key = (k, o = {}) => {
        const input = { type: 'keyDown', key: k, code: '', control: true, meta: false, alt: false, shift: false, ...o };
        wc.emit('before-input-event', { preventDefault: () => prevented.push(input.key) }, input);
      };
      key('='); key('='); key(';'); key('-'); key('0'); key('p'); key('+', { code: 'NumpadAdd' });
      for (let i = 0; i < 12; i++) wc.emit('zoom-changed', {}, 'in');
      c.app.emit('will-quit', { preventDefault() {} });
      c.out.prevented = prevented;
    } },
  'ws-unreadable': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS() },
    faults: [{ op: 'read', match: /window-state\.json$/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      c.out.localBefore = WS();
      const w = c.mainWin;
      w.normal = { x: 500, y: 400, width: 1000, height: 700 }; w.emit('move');
      c.out.set = await c.handlers['ui:set']({}, { sidebar: { width: 320, collapsed: true } });
      c.power.emit('suspend');
    } },
  'ws-broken': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: '{"v":1,"bou',
      ...Object.fromEntries([1, 2, 3, 4].map((d) => [`${WS_FILE}.broken-2026-10-0${d}T00-00-00-000Z`, WS()])) } },
  'ws-ui-set': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      c.out.set = await c.handlers['ui:set']({}, { sidebar: { width: 9999, collapsed: 1 }, tabs: { open: ['live', 'settings', 'page:../x'], active: 'live' } });
      c.power.emit('suspend');
    } },
  // 点検で足した場面: 前回の書きかけで残った覚え書きの一時ファイルは起動で消す（本体の覚え書きは残す）
  'ws-temps': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS(), [`${WS_FILE}.4242-k3j9ab.tmp`]: 'x', [`${WS_FILE}.tmp`]: 'x' } },
  // 0.13.0 ED-5（計画 docs/plans/2026-10-24-130.md の決めたこと 37〜40・F52）: / メニューの「最近使ったもの」（slashRecent）。
  // 画面から来た値に会議の題名・ページの ID・行の文を混ぜても、ファイルには鍵の表の文字だけが書かれる
  'ws-slash-set': { files: { 'settings.json': pretty(TYPICAL),
      'data/pages/pslash1.json': JSON.stringify({ id: 'pslash1', title: titleAt('2026-10-02T00:00:00.000Z'), blocks: [{ id: 'bslash1', type: 'bullet', text: '行の文の見本です' }], createdAt: '2026-10-02T00:00:00.000Z' }) },
    act: async (c) => {
      c.out.set = await c.handlers['ui:set']({}, { slashRecent: ['h2', titleAt('2026-10-02T00:00:00.000Z'), 'pslash1', '行の文の見本です', 'h2', 'todo', 'quote', 'h1'] });
      c.out.ui = await c.handlers['ui:get']({});
      c.power.emit('suspend');
    } },
  'ws-slash-restore': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS({ slashRecent: ['quote', 'nope', 'h1'] }) },
    act: async (c) => { c.out.ui = await c.handlers['ui:get']({}); } },
  'ws-slash-unreadable': { files: { 'settings.json': pretty(TYPICAL) },
    local: { [WS_FILE]: WS() },
    faults: [{ op: 'read', match: /window-state\.json$/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      c.out.localBefore = WS();
      c.out.set = await c.handlers['ui:set']({}, { slashRecent: ['h2'] });
      c.power.emit('suspend');
    } },
  // 第1b回 Task A-3: ページからの一時停止・止めていた時間の印・スリープ（N4c・RF4・F5・F6）。録音バーは mainrun の偽物（overlayPause）
  'pause-page': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const o = c.out;
      const status = () => c.handlers['meeting:status']({});
      o.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      const realNow = Date.now;
      let now = realNow();
      Date.now = () => now;   // 止めていた長さをちょうど 2 秒にする
      try {
        o.ask1 = await c.handlers['meeting:set-paused']({}, true);
        o.ask2 = await c.handlers['meeting:set-paused']({}, true);   // 頼んでいる途中なので押さない
        await c.waitFor(() => status().paused === true);
        // 頼んだ印は返事が来たときに下ろす（3 秒の上限を待たない）。Date.now を止めているので waitFor の期限は切れない → sleep で見る
        await c.sleep(30);
        if (status().pausing) throw new Error('返事が来ても頼んだ印が下りない');
        o.ask2b = await c.handlers['meeting:set-paused']({}, true);   // もう止まっていて頼んでいる途中でもない → 同じ状態なので押さない
        if (o.ask2b.pending) throw new Error('止まっているのに一時停止をまた頼んだ');
        now += 2000;
        o.ask3 = await c.handlers['meeting:set-paused']({}, false);
        await c.waitFor(() => status().paused === false && status().pauses.length === 1);
      } finally { Date.now = realNow; }
      try { o.draftPauses = JSON.parse(c.read('data/draft.json').toString('utf8')).pauses; } catch (_) { o.draftPauses = null; }
      o.status = status();
      o.stop = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(2)), durationMs: 2000, final: true });
      await c.waitFor(() => c.store.listPages().length >= 1);
      const id = c.store.listPages()[0].id;
      o.page = { ...c.store.getPage(id), segments: c.store.getTranscript(id) };
    } },
  'suspend-meeting': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const status = () => c.handlers['meeting:status']({});
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.power.emit('suspend');
      await c.waitFor(() => status().paused === true);
      c.power.emit('resume');
      await c.sleep(50);
      c.out.status = status();
    } },
  'suspend-lost': { engine: true, overlayPause: 'lost-once', files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const status = () => c.handlers['meeting:status']({});
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.power.emit('suspend');
      await c.sleep(100);   // 返事は来ない（眠る前に届かなかった）
      c.out.pausedBeforeResume = status().paused;
      c.power.emit('resume');
      await c.waitFor(() => status().paused === true);
      await c.sleep(50);
      c.out.status = status();
    } },
  'suspend-late': { engine: true, overlayPause: 'late', files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const status = () => c.handlers['meeting:status']({});
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.power.emit('suspend');   // 偽の録音バーは止まるが、返事はまだ
      await c.sleep(50);
      c.power.emit('resume');    // main は止まっていないと見て頼み直す
      await c.sleep(50);
      c.releasePause();          // 遅れた返事が届く
      await c.waitFor(() => status().paused === true);
      await c.sleep(50);
      c.out.status = status();
    } },
  // 点検で足した場面: スリープを2回。再開した後のはぐれた resume で止めない（suspendAsked を下ろす）・知らせ R1 は会議ごとに1回
  'suspend-twice': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      const status = () => c.handlers['meeting:status']({});
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.power.emit('suspend');
      await c.waitFor(() => status().paused === true);
      c.power.emit('resume');
      await c.sleep(50);
      c.out.resume = await c.handlers['meeting:set-paused']({}, false);
      await c.waitFor(() => status().paused === false && !status().pausing);
      c.power.emit('resume');   // はぐれた復帰の合図（スリープを頼んでいない）
      await c.sleep(100);
      c.out.afterStray = status().paused;
      c.power.emit('suspend');
      await c.waitFor(() => status().paused === true);
      c.power.emit('resume');
      await c.sleep(50);
      c.out.status = status();
    } },
  // 点検で足した場面: 締めている間（meeting-finalizing。meeting はまだある）のスリープでは何も押さない
  'suspend-finalizing': { engine: true, files: { 'settings.json': ({ base }) => JSON.stringify(base) },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(3)), durationMs: 3000, final: false });
      c.out.stop = await c.handlers['meeting:toggle']({});
      c.out.stateAtSuspend = c.handlers['meeting:status']({}).finalizing;
      c.power.emit('suspend');
      c.power.emit('resume');
      await c.sleep(50);
      c.listeners['audio:segment']({}, { buffer: new Uint8Array(c.toneWav(2)), durationMs: 2000, final: true });
      await c.waitFor(() => c.store.listPages().length >= 1);
    } },
  'suspend-idle': { files: { 'settings.json': pretty(TYPICAL) },
    act: async (c) => {
      c.power.emit('suspend');
      c.power.emit('resume');
      await c.sleep(50);
    } },
  'pause-recover': { files: { 'settings.json': pretty(TYPICAL),
      'data/draft.json': JSON.stringify({ ...OLD_DRAFT, pauses: [{ atMs: 3000, ms: 125000, why: 'suspend' }, { atMs: 'x' }] }) },
    act: async (c) => {
      await c.waitFor(() => c.store.listPages().length >= 1);
      const id = c.store.listPages()[0].id;
      c.out.page = { ...c.store.getPage(id), segments: c.store.getTranscript(id) };
    } },
  // 0.22.0 AUDIT の直しの2つ目の組（ローカル AI の取り込みとデータの守り）の場面は helpers/audit-b-scenes.js
  ...require('./audit-b-scenes'),
  // 0.22.0 AUDIT の直しの3つ目の組（録音・文字起こし・要約の流れ）の場面は helpers/audit-c-scenes.js
  ...require('./audit-c-scenes'),
  // 0.22.0 AUDIT の直しの4つ目の組（テストの穴: 読めない下書きの守り）の場面は helpers/audit-d-scenes.js
  ...require('./audit-d-scenes'),
  // 0.22.3 Task D2・D3（PC の中の文字起こしの記録）の場面は helpers/diag-scenes.js
  ...require('./diag-scenes'),
  // 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の Task FT-2）の場面は helpers/first-scenes.js
  ...require('./first-scenes'),
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の Task BR-3）の場面は helpers/report-scenes.js
  ...require('./report-scenes'),
};
