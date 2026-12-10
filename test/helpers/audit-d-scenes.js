'use strict';
// audit-d-scenes.js — 0.22.0 AUDIT の直しの4つ目の組（テストの穴。計画 docs/plans/2026-12-09-0.22.0.md の「総点検の結果」の A6-1・A6-5）の
// main の場面（helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
// 待ちは決まった長さの眠りでなく、起きたことを待つ（混んだ PC で変異を見逃さない: AUDIT-C の AC-R9）。
const path = require('node:path');
const fs = require('node:fs');

const pretty = (o) => JSON.stringify(o, null, 2);
const T = () => require('./json-scenes').TYPICAL;
const AT = '2025-10-09T08:53:20.000Z';
const OLD = 1760000000000;
const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const has = (c, rel) => Boolean(c.read(rel));

// 起動の前に <userData>/data/natsu.db を本物の DB の部品で作り、steps（[命令, 引数] の並び。役 main）を書く（audit-b-scenes.js の seedDb と同じ形）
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

// A6-1: 下書き（draft.json）がウイルス対策に掴まれて読めない。act の途中で times を 0 にして離す
const DRAFT_BUSY = { op: 'read', match: /draft\.json$/, code: 'EBUSY', times: Infinity };
const SETTLE_ID = 'psettle00001';
const SETTLE_MEMO = '会議の前に書いたメモ（下書きにだけある）';
// A6-5: 下書きのメモの行が使う画像（控え media-pending.json に残っている名前）
const IMG = `${'a'.repeat(64)}.png`;

module.exports = {
  // A6-1: 起動のときに下書きが読めない。録音の写し（DB の meeting.begin の行）を「（復旧）」のページに片付けない（meeting.settle を頼まない）。
  // 片付けると、下書きが読めるようになった後の復旧が「締め済み（already）」になって下書きを消し、下書きにだけあるメモが失われる
  'ad-settle-unreadable': { files: { 'settings.json': () => pretty(T()),
      'data/draft.json': JSON.stringify({ startedAt: OLD, pageId: SETTLE_ID, memo: SETTLE_MEMO, offsetMs: 3000,
        segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '下書きの読めない会議の発言' }] }) },
    prepare: (ud) => seedDb(ud, [['meeting.begin', { pageId: SETTLE_ID, startedAt: OLD }],
      ['meeting.segment', { pageId: SETTLE_ID, seg: { id: 's1', atMs: 0, durationMs: 3000, text: '下書きの読めない会議の発言' } }]]),
    faults: [DRAFT_BUSY],
    act: async (c) => {
      // 起動の復旧が読めない下書きを残してやり直しを予約したら（その同じ流れで settleCopies が呼ばれる）、掴みを離してやり直しを回す
      await c.waitFor(() => (c.timers.retryDraftRecovery || []).length > 0, 8000).catch(() => {});
      c.out.retryArmed = (c.timers.retryDraftRecovery || []).length;
      DRAFT_BUSY.times = 0;
      for (const f of c.timers.retryDraftRecovery || []) await f();
      await c.waitFor(() => c.store.draftFiles().length === 0, 8000).catch(() => {});
      const p = c.store.getPage(SETTLE_ID);
      c.out.page = p ? { memo: p.memo, recovered: p.recovered } : null;
      c.out.drafts = c.store.draftFiles();
      c.out.settleCalls = c.trace().filter((t) => t.kind === 'call' && t.cmd === 'meeting.settle').length;
      c.out.log = engineLog(c);
    } },
  // A6-5: 起動のときに下書きが読めない。下書きのメモの行が使っているかもしれない画像（控えに残った名前）を、使っていないとして消さない
  'ad-media-unreadable': { files: { 'settings.json': () => pretty(T()),
      'data/media-pending.json': JSON.stringify({ v: 1, names: [{ media: IMG, at: AT }] }),
      [`data/media/${IMG}`]: 'PNG',
      'data/draft.json': JSON.stringify({ startedAt: OLD, pageId: 'pmedia000001', memo: '', offsetMs: 3000, segments: [],
        memoDoc: [{ id: 'm1', type: 'image', text: '', media: IMG, w: 1, h: 1, citeState: 'manual' }] }) },
    faults: [{ op: 'read', match: /draft\.json$/, code: 'EBUSY', times: Infinity }],
    act: async (c) => {
      // 起動の片付けの画像の確かめが済む（確かめられなかったと書く）か、画像が消えるまで待つ
      await c.waitFor(() => !has(c, `data/media/${IMG}`) || engineLog(c).some((l) => l.includes('画像を使っているかを確かめられませんでした')), 8000).catch(() => {});
      c.out.image = has(c, `data/media/${IMG}`);
      const p = c.read('data/media-pending.json');
      c.out.pending = p ? JSON.parse(p.toString('utf8')).names.map((x) => x.media) : null;
      c.out.log = engineLog(c);
    } },
};
