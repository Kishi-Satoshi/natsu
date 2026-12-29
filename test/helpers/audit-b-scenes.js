'use strict';
// audit-b-scenes.js — 0.22.0 AUDIT の直しの2つ目の組（計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」。ローカル AI の取り込みとデータの守り）の
// main の場面（helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
//   seedDb(ud, steps) … 起動の前に <userData>/data/natsu.db を本物の DB の部品で作り、steps（[命令, 引数] の並び。役 main）を書く
//   dbAnswer … 場面の main の db.call の答えを、命令の名前ごとに差し替える（関数が undefined を返せば本物へ。mainrun の客の包み）
const path = require('node:path');
const fs = require('node:fs');
const { titleAt } = require('./titles');

const pretty = (o) => JSON.stringify(o, null, 2);
const T = () => require('./json-scenes').TYPICAL;
const AT = '2025-10-09T08:53:20.000Z';   // 1760000000000（7日より古い退避フォルダの名前）
const OLD = 1760000000000;

function seedDb(ud, steps) {
  const sqlite = require('node:sqlite');
  const core = require('../../src/db/core');
  const dataDir = path.join(ud, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const o = core.open({ sqlite, file: path.join(dataDir, 'natsu.db') });
  if (!o.db) throw new Error(`場面の用意: DB を作れない（${o.code}）`);
  try {
    steps.forEach(([cmd, args], i) => {
      const r = core.call(o.db, { role: 'main', cmd, args, tx: `m:seed-${i}` }, { now: () => new Date(AT), labels: {}, log: () => {} });
      if (!r.ok) throw new Error(`場面の用意: ${cmd} を書けない（${r.code}）`);
    });
  } finally { o.db.close(); }
}
const wavOf = (ud, startedAt, n = '0001') => path.join(ud, 'data', 'segbuf', String(startedAt), `${n}.wav`);
const finalPage = (pageId, text) => ['meeting.finalize', { pageId, segments: [{ id: 's1', atMs: 0, durationMs: 3000, text, failed: true }],
  page: { title: titleAt(AT), date: '2025-10-09', durationSec: 3, memo: '', blocks: [], createdAt: AT, recovered: false, summaryError: '', meeting: { phase: 'done' } } }];
const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const has = (c, rel) => Boolean(c.read(rel));
const queueOf = (c, startedAt) => { const t = c.read(`data/segbuf/${startedAt}/recovery.json`); return t ? JSON.parse(t.toString('utf8')) : null; };

module.exports = {
  // A6-4: 起動のときに「消す予定の一覧」（purge-pending.json）が読めない。取り消した会議の写し（下書きの無いもの・下書きを消せなかったもの）を
  // 「（復旧）」のページにしない（片付け meeting.settle を頼まない・その下書きを復旧しない）
  'ab-purge-unreadable': { files: { 'settings.json': () => pretty(T()),
      'data/purge-pending.json': JSON.stringify({ pageIds: ['pdisc0000001', 'pdisc0000002'] }),
      'data/draft.json': JSON.stringify({ startedAt: OLD + 1000, pageId: 'pdisc0000002', memo: '', offsetMs: 3000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '取り消した会議の発言' }] }) },
    prepare: (ud) => seedDb(ud, [
      ['meeting.begin', { pageId: 'pdisc0000001', startedAt: OLD }], ['meeting.segment', { pageId: 'pdisc0000001', seg: { id: 's1', atMs: 0, durationMs: 3000, text: '取り消した会議の発言' } }],
      ['meeting.begin', { pageId: 'pdisc0000002', startedAt: OLD + 1000 }], ['meeting.segment', { pageId: 'pdisc0000002', seg: { id: 's1', atMs: 0, durationMs: 3000, text: '取り消した会議の発言' } }]]),
    faults: [{ op: 'read', match: /purge-pending\.json$/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      await c.waitFor(() => engineLog(c).some((l) => l.includes('取り消しの控えを読めませんでした')), 5000).catch(() => {});
      await c.sleep(300);
      c.out.listed = c.store.listPages().map((p) => p.id);
      c.out.settleCalls = c.trace().filter((t) => t.cmd === 'meeting.settle').length;
      c.out.recoverCalls = c.trace().filter((t) => t.cmd === 'meeting.recover').length;
      c.out.drafts = c.store.draftFiles();
      c.out.log = engineLog(c);
    } },
  // A1-5 (c): 復旧できない（DB が使えない）下書きが指す音声は、7日より古いフォルダでも消さない
  'ab-sweep-draft': { dbDown: true, files: { 'settings.json': () => pretty(T()),
      'data/draft.json': ({ userData }) => JSON.stringify({ startedAt: OLD, memo: '', offsetMs: 3000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: wavOf(userData, OLD), text: '' }] }),
      [`data/segbuf/${OLD}/0001.wav`]: 'RIFF' },
    act: async (c) => {
      await c.waitFor(() => engineLog(c).some((l) => l.includes('の復旧に失敗')), 8000).catch(() => {});
      await c.sleep(300);
      c.out.wav = has(c, `data/segbuf/${OLD}/0001.wav`);
      c.out.drafts = c.store.draftFiles ? c.store.draftFiles() : null;
    } },
  // A1-5 (c): 読めない下書きがある（どのフォルダを指すか分からない）ときは、7日の掃除をしない
  'ab-sweep-draft-unreadable': { files: { 'settings.json': () => pretty(T()),
      'data/draft.json': ({ userData }) => JSON.stringify({ startedAt: OLD, memo: '', offsetMs: 3000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: wavOf(userData, OLD), text: '' }] }),
      [`data/segbuf/${OLD}/0001.wav`]: 'RIFF' },
    faults: [{ op: 'read', match: /draft\.json$/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      await c.waitFor(() => engineLog(c).some((l) => l.includes('片付けを飛ばしました')), 8000).catch(() => {});
      await c.sleep(300);
      c.out.wav = has(c, `data/segbuf/${OLD}/0001.wav`);
      c.out.log = engineLog(c);
    } },
  // A1-5 (a): 起動の復旧で2つの下書きの文字起こし待ちの記録（recovery.json）を書けない。2つ目（待ち行列の先頭でない方）の音声も、その起動の掃除で消さない。
  // 下書きは、記録を書けるまで消さない（次の起動でもう一度試す）
  'ab-sweep-unsaved': { files: { 'settings.json': () => pretty(T()),
      'data/draft.json': ({ userData }) => JSON.stringify({ startedAt: OLD, pageId: 'pkeep0000001', memo: '', offsetMs: 3000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: wavOf(userData, OLD), text: '' }] }),
      [`data/draft-${OLD + 1000}.json`]: ({ userData }) => JSON.stringify({ startedAt: OLD + 1000, pageId: 'pkeep0000002', memo: '', offsetMs: 3000, segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav: wavOf(userData, OLD + 1000), text: '' }] }),
      [`data/segbuf/${OLD}/0001.wav`]: 'RIFF', [`data/segbuf/${OLD + 1000}/0001.wav`]: 'RIFF' },
    faults: [{ op: 'open', match: /recovery\.json\.\d+-[0-9a-z]+\.tmp$/, code: 'EACCES', times: Infinity }],
    act: async (c) => {
      await c.waitFor(() => c.store.listPages().length >= 2, 8000).catch(() => {});
      await c.sleep(300);
      c.out.listed = c.store.listPages().length;
      c.out.wavs = [has(c, `data/segbuf/${OLD}/0001.wav`), has(c, `data/segbuf/${OLD + 1000}/0001.wav`)];
      c.out.drafts = c.store.draftFiles();
    } },
  // A1-5 (b): 締めの答えが時間切れ（DB は締め終えていた）で下書きが残った会議。次の起動の復旧は「締め済み（already）」になる。
  // そのときも、文字起こし待ちの音声（失敗の区間）を並べ直す（recovery.json を書く。7日の掃除で消さない）
  'ab-already-requeue': { files: { 'settings.json': () => pretty(T()),
      'data/draft.json': ({ userData }) => JSON.stringify({ startedAt: OLD, pageId: 'pfin00000001', memo: '', offsetMs: 3000,
        segments: [{ id: 's1', atMs: 0, durationMs: 3000, failed: true, wav: wavOf(userData, OLD), text: '（この区間の認識に失敗）' }] }),
      [`data/segbuf/${OLD}/0001.wav`]: 'RIFF' },
    prepare: (ud) => seedDb(ud, [finalPage('pfin00000001', '（この区間の認識に失敗）')]),
    act: async (c) => {
      await c.waitFor(() => c.store.draftFiles().length === 0, 8000).catch(() => {});
      await c.sleep(300);
      c.out.queue = queueOf(c, OLD);
      c.out.wav = has(c, `data/segbuf/${OLD}/0001.wav`);
      c.out.drafts = c.store.draftFiles();
      c.out.notices = [];
    } },
  // AU-2: 発言の無い下書きでも、メモがあれば議事録（メモだけ）にする。メモが空・手を付けていない雛形だけなら今どおりページにしない
  'ab-memo-only': { files: { 'settings.json': () => pretty(T()),
      'data/draft.json': JSON.stringify({ startedAt: OLD, pageId: 'pmemo0000001', memo: '話す前に書いたメモ\n', offsetMs: 3000, segments: [] }),
      [`data/draft-${OLD + 1000}.json`]: () => JSON.stringify({ startedAt: OLD + 1000, pageId: 'pmemo0000002', memo: require('../../src/memoTypes').memoPreset('points'), offsetMs: 3000, segments: [] }),
      [`data/draft-${OLD + 2000}.json`]: JSON.stringify({ startedAt: OLD + 2000, pageId: 'pmemo0000003', memo: '  \n', offsetMs: 3000, segments: [] }) },
    prepare: (ud) => seedDb(ud, [['meeting.begin', { pageId: 'pmemo0000001', startedAt: OLD }], ['meeting.begin', { pageId: 'pmemo0000002', startedAt: OLD + 1000 }],
      ['meeting.begin', { pageId: 'pmemo0000003', startedAt: OLD + 2000 }]]),
    act: async (c) => {
      await c.waitFor(() => c.store.draftFiles().length === 0, 8000).catch(() => {});
      await c.sleep(300);
      c.out.listed = c.store.listPages().map((p) => p.id).sort();
      const p = c.store.getPage('pmemo0000001');
      c.out.page = p ? { memo: p.memo, recovered: p.recovered, segments: c.store.getTranscript('pmemo0000001').length } : null;
      c.out.drafts = c.store.draftFiles();
    } },
  // AU-5: 文字起こし待ちの音声のあるページをゴミ箱に入れても、音声と待ち行列を消さない。ゴミ箱から戻しても残っている
  'ab-trash-keeps-audio': { files: { 'settings.json': () => pretty(T()),
      'data/pages/p1.json': JSON.stringify({ id: 'p1', title: titleAt('2026-10-01T00:00:00.000Z'), blocks: [], createdAt: '2026-10-01T00:00:00.000Z' }),
      'data/transcripts/p1.json': JSON.stringify({ id: 'p1', segments: [{ id: 's1', atMs: 0, durationMs: 3000, failed: true, text: '（復旧中: 文字起こし待ち）' }] }),
      'data/segbuf/4102444800000/0001.wav': 'RIFF',
      'data/segbuf/4102444800000/recovery.json': ({ userData }) => JSON.stringify({ pageId: 'p1', items: [{ id: 's1', wav: wavOf(userData, 4102444800000), durationMs: 3000 }], retry: false }) },
    act: async (c) => {
      const left = () => ({ wav: has(c, 'data/segbuf/4102444800000/0001.wav'), queue: has(c, 'data/segbuf/4102444800000/recovery.json') });
      const trashLog = () => engineLog(c).filter((l) => l.includes('ゴミ箱')).length;
      await c.sleep(300);
      c.out.before = left();
      await c.appCall('page.delete', { id: 'p1' });
      await c.handlers['settings:save']({}, {});
      await c.waitFor(() => !left().wav || trashLog() > 0, 5000).catch(() => {});
      await c.sleep(200);
      c.out.afterTrash = left();
      await c.appCall('page.restore', { id: 'p1' });
      await c.handlers['settings:save']({}, {});
      await c.sleep(500);
      c.out.afterRestore = left();
      c.out.listed = c.store.listPages().map((p) => p.id);
      c.out.log = engineLog(c);
    } },
  // AU-3: 毎日の控えの確かめで控えが壊れていて、使っている保存のファイルも壊れていたら知らせる（1回）。正しい控えが3日より古ければ1日1回知らせる
  'ab-daily-broken': { files: { 'settings.json': () => pretty(T()) },
    dbAnswer: { 'snapshot.take': () => ({ ok: false, check: 'quick-check', removed: 0, pruned: 0, live: 'corrupt', lastGoodAt: '2026-01-01T00:00:00.000Z' }) },
    act: async (c) => {
      const checks = () => c.timers.checkDailySnapshot || [];
      await c.waitFor(() => checks().length > 0, 5000);
      await checks()[checks().length - 1]();
      await checks()[checks().length - 1]();
      await c.sleep(100);
      c.out.takes = c.snapshotKinds();
    } },
  // AU-3: 控えだけが取れなかった（使っているファイルは正しい・正しい控えは新しい）ときは知らせない
  'ab-daily-fresh': { files: { 'settings.json': () => pretty(T()) },
    dbAnswer: { 'snapshot.take': () => ({ ok: false, check: 'quick-check', removed: 0, pruned: 0, live: 'ok', lastGoodAt: new Date(Date.now() - 2 * 86400000).toISOString() }) },
    act: async (c) => {
      const checks = () => c.timers.checkDailySnapshot || [];
      await c.waitFor(() => checks().length > 0, 5000);
      await checks()[checks().length - 1]();
      await c.sleep(100);
      c.out.takes = c.snapshotKinds();
    } },
};
