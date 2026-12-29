'use strict';
// audit-c-scenes.js — 0.22.0 AUDIT の直しの3つ目の組（計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」。録音・文字起こし・要約の流れ）の
// main の場面（helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
//   sceneTimers … 場面が自分で呼ぶ時計の名前（mainrun の SCENE_TIMERS に足す。締めの待ちの見張り finalWait）
//   ctx.whisperRequests() … 偽の whisper が受けた区間の要求の行（busy= はそのとき答えていない要求の数）
const path = require('node:path');

const SAFE = (o) => JSON.stringify(o);
const RELAY_SETTINGS = ({ base, userData }) => SAFE({ ...base, autoLaunch: false, claudeExe: path.join(userData, 'no-such-claude.exe') });
const BASE = ({ base }) => SAFE(base);
const STT = '/v1/audio/transcriptions';
const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const seg = (c, sec, final, meta) => c.listeners['audio:segment']({}, { buffer: new Uint8Array(sec ? c.toneWav(sec) : 0), durationMs: sec * 1000, final, ...(meta ? { meta } : {}) });
const status = (c) => c.handlers['meeting:status']({});
const pageOut = (c) => {
  const p = c.store.listPages()[0];
  if (!p) return null;
  const page = c.store.getPage(p.id);
  return { route: page.route || null, segments: c.store.getTranscript(p.id).map((x) => ({ id: x.id, text: x.text, failed: Boolean(x.failed) })) };
};
// 1つ目の区間（3 秒）を送り、待ちが 0 になる（文字になる）まで待ってから［止める］。最後の区間はまだ送らない
async function stopBeforeFinal(c) {
  c.out.start = await c.handlers['meeting:toggle']({});
  seg(c, 3, false);
  await c.sleep(30);
  c.out.stop = await c.handlers['meeting:toggle']({});
  await c.waitFor(() => status(c).pending === 0, 10000);
  // 最後の区間を待たずに締める誤りなら、ここで議事録ができる。混んだ PC でも見逃さないよう、決まった時間でなく「議事録ができるか」を 2 秒まで待つ
  // （正しい形では待ちきって、締めの待ちのまま。2026-12-10 の確かめで、200 ミリ秒の待ちでは ac-final-all を見逃すことがあった）
  await c.waitFor(() => c.store.listPages().length >= 1, 2000).catch(() => {});
  c.out.stateBefore = c.mainState();
  c.out.pagesBefore = c.store.listPages().length;
}
// 中継の 429 の待ち（retry-after 1 秒）に入ったところまで
async function untilRelayWait(c) {
  c.out.start = await c.handlers['meeting:toggle']({});
  seg(c, 3, false);
  await c.waitFor(() => engineLog(c).some((l) => l.includes('中継が 429')), 10000);
}

module.exports = {
  // A4-5: 中継が混んで（429）待っている間に［この会議は PC の中だけ］を押すと、その区間を中継へ送り直さず、PC の中で文字起こしする
  'ac-wait-local-only': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_SETTINGS },
    act: async (c) => {
      await untilRelayWait(c);
      c.out.localOnly = await c.handlers['meeting:set-local-only']({}, true);
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 0, true);
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000);
      await c.sleep(100);
      c.out.posts = c.relay.calls().filter((p) => p === STT).length;
      c.out.page = pageOut(c);
      c.out.log = engineLog(c);
    } },
  // A4-5: 待っている間に会議を取り消すと、送り直さない（PC でも文字起こししない）
  'ac-wait-discard': { relaySeed: true, engine: 'lazy', files: { 'settings.json': RELAY_SETTINGS },
    act: async (c) => {
      await untilRelayWait(c);
      c.out.discard = await c.handlers['meeting:discard']({});
      await c.sleep(1800);
      c.out.posts = c.relay.calls().filter((p) => p === STT).length;
      c.out.requests = c.whisperRequests();
      c.out.log = engineLog(c);
    } },
  // AU-1: マイクだけの会議で、［止める］の前の区間が文字になった後に最後の区間が届いても、最後の区間を捨てずに議事録にする
  // 順を決める: ［止める］の後に前の区間（s1）が届いて文字になり、待ちが 0 になってから最後の区間（s2）が届く。s1 が［止める］の前に文字になると、
  // ［止める］は見張りを掛けるだけで「最後の区間を待つ」行を通らず、ac-final-all を見逃した（2026-12-10 の確かめで2回）
  'ac-final-mic-late': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      c.out.stop = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => engineLog(c).some((l) => l.includes('s1')) && status(c).pending === 0, 10000);
      await c.waitFor(() => c.store.listPages().length >= 1, 2000).catch(() => {});
      c.out.stateBefore = c.mainState();
      c.out.pagesBefore = c.store.listPages().length;
      seg(c, 2, true);
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000);
      c.out.page = pageOut(c);
      c.out.log = engineLog(c);
    } },
  // AU-1: 最後の区間が来ない（録音バーが固まった）と、60 秒の見張りで届いた区間まで締める（見張りは場面が呼ぶ）
  'ac-final-mic-timeout': { engine: true, sceneTimers: ['finalWait'], files: { 'settings.json': BASE },
    act: async (c) => {
      await stopBeforeFinal(c);
      c.out.timers = (c.timers.finalWait || []).length;
      if (c.out.timers) c.timers.finalWait[0]();
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000).catch(() => {});
      c.out.stateAfter = c.mainState();
      c.out.page = pageOut(c);
      c.out.log = engineLog(c);
    } },
  // AU-1: ［止める］の後に録音バーの画面が落ちたら、見張りを待たずに届いた区間で締める
  'ac-overlay-gone-stopping': { engine: true, sceneTimers: ['finalWait'], files: { 'settings.json': BASE },
    act: async (c) => {
      await stopBeforeFinal(c);
      c.wins[0].webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000).catch(() => {});
      c.out.stateAfter = c.mainState();
      c.out.page = pageOut(c);
      c.out.log = engineLog(c);
    } },
  // AU-1 の続き: 録音中に録音バーの画面が落ちた会議は、その場で止めて届いた区間で締め、知らせる（見張りを掛けない）
  'ac-overlay-gone-recording': { engine: true, sceneTimers: ['finalWait'], files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => status(c).pending === 0, 10000);
      c.wins[0].webContents.emit('render-process-gone', {}, { reason: 'oom' });
      c.out.stateGone = c.mainState();
      // 0.22.0 AUDIT AU-1 の続き（持ち主の答え「その場で締めて知らせる」）: ［止める］を押さなくても、届いた区間で締める
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000).catch(() => {});
      c.out.timers = (c.timers.finalWait || []).length;
      c.out.stateAfter = c.mainState();
      c.out.page = pageOut(c);
      c.out.log = engineLog(c);
    } },
  // A4-9: PC の中で文字起こししている区間（偽の whisper は 1.5 秒で答える: slow）の会議を取り消すと、その頼みを切ってエンジンを空ける
  'ac-cut-discard': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => c.whisperRequests().length >= 1, 10000);
      c.out.discard = await c.handlers['meeting:discard']({});
      await c.waitFor(() => engineLog(c).some((l) => l.startsWith('手元の文字起こしを切りました')), 3000).catch(() => {});
      c.out.log = engineLog(c);
    } },
  // A4-9: ［止める］の後、PC の中で文字起こししている区間を後回しにすると、その頼みを切る（音声は残して後で文字起こし）
  'ac-cut-skip': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      seg(c, 3, false);
      await c.waitFor(() => c.whisperRequests().length >= 1, 10000);
      c.out.stop = await c.handlers['meeting:toggle']({});
      c.out.skip = await c.handlers['meeting:skipPending']({});
      seg(c, 0, true);
      await c.waitFor(() => engineLog(c).some((l) => l.startsWith('手元の文字起こしを切りました')), 3000).catch(() => {});
      await c.waitFor(() => c.store.listPages().length >= 1 && c.mainState() === 'idle', 15000).catch(() => {});
      c.out.log = engineLog(c);
    } },
  // A4-8: 2つの流れの会議で、失敗して音声を残した区間の［もう一度］は、流れの区間と同じ門を通す（PC のエンジンへ同時に2つ頼まない）。
  // 偽の whisper は最初の区間の要求だけ 500（FAKE_ERR_FIRST）・ほかは FAKE_DELAY_MS 遅れて答える（delay）
  'ac-retry-gate': { engine: true, files: { 'settings.json': BASE },
    act: async (c) => {
      c.out.start = await c.handlers['meeting:toggle']({});
      c.listeners['overlay:source']({}, { systemAudio: true, wanted: true });
      seg(c, 3, false, { src: 'mic', seg: 0, t0: 0, last: false });
      await c.waitFor(() => (status(c).segments || []).some((x) => x.failed), 10000);
      seg(c, 3, false, { src: 'loopback', seg: 0, t0: 0, last: false });
      await c.waitFor(() => c.whisperRequests().length >= 2, 10000);
      c.out.retry = await c.handlers['meeting:retry']({});
      await c.waitFor(() => c.whisperRequests().length >= 3 && status(c).pending === 0, 15000).catch(() => {});
      c.out.requests = c.whisperRequests();
      c.out.segments = (status(c).segments || []).map((x) => ({ failed: Boolean(x.failed), text: x.text }));
    } },
  // AU-8: 画面の Ctrl+C・Ctrl+X の口（clipboard:copy-rows）は本体の窓からだけ受け、文字が無ければ写さない（この台は Windows でないので Electron の文字の書き込み）
  'ac-copy-rows': { files: { 'settings.json': BASE },
    act: async (c) => {
      const clip = c.electron.clipboard;
      const h = c.handlers['clipboard:copy-rows'];
      const read = async () => String(await clip.readText());
      await clip.writeText('前の中身');
      c.out.other = await h({ sender: {} }, { text: '他の窓の字', html: '<b>他</b>' });
      c.out.afterOther = await read();
      c.out.empty = await h({ sender: c.mainWin.webContents }, { text: '', html: '<b>字が無い</b>' });
      c.out.afterEmpty = await read();
      c.out.main = await h({ sender: c.mainWin.webContents }, { text: '本体の窓の字', html: '<b>本体</b>' });
      c.out.afterMain = await read();
      c.out.rowsAfterMain = await require('../../src/mainlib').readClipRows(clip);   // 代わりの書き方（ClipboardItem の write）の文字と HTML
    } },
};
