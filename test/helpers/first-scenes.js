'use strict';
// first-scenes.js — 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の Task FT-2 のテスト FM-1〜FM-12）の main の場面
// （helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
// エンジンは手で設定した偽の whisper（engine: true）。偽の whisper の型は env（FAKE_*）で、起動の時間切れは NATSU_TEST_READY_SCALE で縮める。
// 待ちは決まった長さの眠りでなく、起きたことを待つ。
const net = require('node:net');

const SAFE = (o) => JSON.stringify(o);
const BASE = ({ base }) => SAFE(base);
const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const seg = (c, sec, final, ms) => c.listeners['audio:segment']({}, { buffer: new Uint8Array(sec ? c.toneWav(sec) : 0), durationMs: ms || sec * 1000, final });
const status = (c) => c.handlers['meeting:status']({});
const stt = (c) => { const s = status(c); return s && s.stt ? JSON.parse(JSON.stringify(s.stt)) : null; };
const has = (c, re) => engineLog(c).some((l) => re.test(l));
const PREP = '文字起こしの準備: ';
const prepLines = (c) => engineLog(c).filter((l) => l.startsWith(PREP));
const READY_LINE = /^文字起こしエンジン: 準備ができました/;
const starts = (c) => c.overlaySentNow().filter((x) => x && typeof x === 'object');
const engOf = (s) => (s && s.eng ? s.eng : null);
// 会議の始めの warmWhisper の答えは待たずに受けるので、状態の eng は始めの合図の少し後にできる
const waitEng = (c) => c.waitFor(() => engOf(stt(c)), 5000).catch(() => {});
// 偽の whisper の口が開いたか（道の外の要求は 404 で答える。開く前はつながらない）
const portOf = (c) => JSON.parse(c.read('settings.json').toString('utf8')).localPort;
const listening = (port) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});
async function waitListening(c, ms) {
  const port = portOf(c);
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await listening(port)) return true; await c.sleep(50); }
  return false;
}
// 会議を止めて締め、ページができるのを待つ
async function stopMeeting(c) {
  await c.handlers['meeting:toggle']({});
  seg(c, 0, true);
  await c.waitFor(() => c.mainState() === 'idle', 15000).catch(() => {});
}
const out = (c) => { c.out.log = engineLog(c); c.out.prep = prepLines(c); c.out.seen = c.sttSeenNow(); };
// 準備ができた後に会議を始める（起動の先読みの準備を待つ）。FM-2・FM-4（CPU だけ）・FM-11
const readyFirst = (env) => ({ engine: true, files: { 'settings.json': BASE }, env,
  act: async (c) => {
    await c.waitFor(() => has(c, /^文字起こしエンジンの形: /), 15000);
    c.out.start = await c.handlers['meeting:toggle']({});
    await waitEng(c);
    c.out.overlay = starts(c);
    c.out.stt = stt(c);
    out(c);
  } });
// 準備できない会議（FM-5）: 会議を始め、状態の行が failed になるのを待つ
const failScene = (o) => ({ files: { 'settings.json': BASE }, ...o,
  act: async (c) => {
    if (o.before) await o.before(c);
    c.out.start = await c.handlers['meeting:toggle']({});
    await c.waitFor(() => { const e = engOf(stt(c)); return e && e.st === 'failed'; }, 15000).catch(() => {});
    c.out.stt = stt(c);
    out(c);
  } });
let busyServer = null;

module.exports = {
  // FM-1・FM-2・FM-4（PC の中）: エンジンの口が開くのが遅い（3 秒）。会議の始めは準備を待たない。準備ができると ready（GPU の印）。
  // 2つ目の会議は始めから ready
  'ft-local': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_GPU: 'gpu', FAKE_START_MS: '3000', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      c.out.overlay = starts(c);
      await waitEng(c);
      c.out.s1 = stt(c);
      c.out.readyAtStart = has(c, READY_LINE);
      seg(c, 3, false, 8000);
      c.out.pendingWhileStarting = status(c).pending;
      c.out.s2 = stt(c);
      await c.waitFor(() => has(c, READY_LINE), 15000);
      await c.waitFor(() => status(c).pending === 0, 15000);
      c.out.seenFirst = c.sttSeenNow();
      await stopMeeting(c);
      c.out.start2 = await c.handlers['meeting:toggle']({});
      await waitEng(c);
      c.out.m2 = stt(c);
      c.out.overlay2 = starts(c);
      out(c);
    } },
  // FM-3: 準備の答えが会議の後（締めている間）に来ても、その会議の様子と記録を書き換えない。次の会議は始めから ready
  'ft-stale': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_GPU: 'gpu', FAKE_START_MS: '2500' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      await waitEng(c);
      c.out.a0 = stt(c);
      c.out.stop = await c.handlers['meeting:toggle']({});   // 最後の区間を送らずに締めの途中で待つ
      await c.waitFor(() => has(c, READY_LINE), 15000);
      await c.sleep(150);
      c.out.aAfter = stt(c);
      c.out.stateAfter = c.mainState();
      c.out.prepA = prepLines(c);
      seg(c, 0, true);
      await c.waitFor(() => c.mainState() === 'idle', 15000).catch(() => {});
      c.out.startB = await c.handlers['meeting:toggle']({});
      await waitEng(c);
      c.out.b = stt(c);
      out(c);
    } },
  // FM-12: できない（timeout）→ 同じプロセスの口が開いてできた → 落ちた（exit）→ 起こし直してできた
  'ft-seq': { engine: true, files: { 'settings.json': BASE },
    env: { FAKE_GPU: 'lost-after:1', FAKE_START_FIRST_MS: '4500', NATSU_TEST_READY_SCALE: '0.03', NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      await waitEng(c);
      c.out.s0 = stt(c);
      await c.waitFor(() => has(c, /^文字起こしエンジン: 起動が 90 秒で終わりませんでした/), 15000);
      await c.sleep(100);
      c.out.afterTimeout = stt(c);
      c.out.listening = await waitListening(c, 15000);
      seg(c, 3, false);   // 同じプロセスで準備ができ、この区間の要求で落ちる
      await c.waitFor(() => has(c, /^文字起こしエンジンが終了しました/), 15000);
      await c.waitFor(() => status(c).pending === 0, 15000);
      c.out.afterExit = stt(c);
      seg(c, 2, false);   // 起こし直したプロセスで準備ができ、文字になる
      await c.waitFor(() => status(c).pending === 0, 15000);
      c.out.end = stt(c);
      out(c);
    } },
  // FM-5: 準備できない理由の符号
  'ft-fail-exit': failScene({ engine: true, env: { FAKE_GPU: 'exit-before-ready' } }),
  'ft-fail-missing': failScene({ files: { 'settings.json': ({ base }) => SAFE({ ...base, localServerExe: '', localModelPath: '' }) } }),
  'ft-fail-busy': failScene({ engine: 'lazy',
    files: { 'settings.json': ({ base }) => {
      // 起動より前に、エンジンのポートを別のアプリが使っている
      busyServer = net.createServer(() => {}).listen(base.localPort, '127.0.0.1');
      busyServer.unref();
      return SAFE(base);
    } },
    before: async (c) => {
      await c.waitFor(() => has(c, /ポート .*使用中|使っています|使用されています/), 15000).catch(() => {});
    } }),
  // FM-4（CPU だけの PC）・FM-2・FM-11: この起動で準備ができた時の印が CPU だけ → 最初の区間は 20 秒
  'ft-ready-cpu': readyFirst({ FAKE_GPU: 'none' }),
  'ft-ready-initfail': readyFirst({ FAKE_GPU: 'init-failed' }),
  'ft-ready-gpu': readyFirst({ FAKE_GPU: 'gpu' }),
  // FM-11: /health の 404 で準備ができた古い組・形の行の材料の無い手のパスは印なし
  'ft-ready-404': readyFirst({ FAKE_GPU: 'gpu', FAKE_HEALTH: '404' }),
  'ft-ready-bare': readyFirst({}),
  // FM-10（1つ目）: 覚えている中継の /health の答えが落ちている（区切りの見込みは PC の中）のに、warmWhisper は届くかを聞かずクラウドに決める会議。
  // m.eng を作らない（前の会議で PC に落ちてエンジンは起きている）
  'ft-warm-cloud': { engine: 'lazy', relaySeed: true, files: { 'settings.json': BASE },
    env: { NATSU_TEST_STT_SLEEP_SCALE: '0.01' },
    act: async (c) => {
      c.relay.setFront('drop');
      c.out.start1 = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => status(c).pending === 0, 20000);
      await stopMeeting(c);
      c.out.start2 = await c.handlers['meeting:toggle']({});
      await c.sleep(1000);   // warmWhisper の答えが来るのに十分な間（m.eng を作るならこの内にできる）
      c.out.m2 = stt(c);
      out(c);
    } },
};
