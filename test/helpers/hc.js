'use strict';
// hc.js — ハラスメントチェックの試しで使う偽物（test/hc-*.test.js）
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hc-日本語𠮷-'));
// pc が違えば復号できない（別の PC・Windows の初期化の代わり）。down の間は一時的に使えない
const fakeSafe = ({ avail = true, backend = 'dpapi', pc = 'A' } = {}) => ({
  down: false, reEncrypt: false, encs: 0, salt: 0, wait: () => null,
  isAsyncEncryptionAvailable: async () => avail,
  getSelectedStorageBackend: () => backend,
  encryptStringAsync: async function (s) { this.encs += 1; await this.wait(this.encs); return Buffer.from(`ENC-${pc}:${Buffer.from(s, 'utf8').toString('hex')}${'  '.slice(0, this.salt)}`); },
  decryptStringAsync: async function (b) {
    const t = String(b);
    if (this.down || !t.startsWith(`ENC-${pc}:`)) throw new Error('decrypt');
    return { result: Buffer.from(t.slice(6).trim(), 'hex').toString('utf8'), shouldReEncrypt: this.reEncrypt };
  },
});

const MIN = 60 * 1000;
const GB = 1024 ** 3;
const T0 = Date.parse('2026-12-24T01:00:00Z');
const WAV = Buffer.alloc(3000, 7);

/** 本物の置き場と、偽物の時計・空き・議事録・AI で動く流れ。o.env で今の値を替える */
async function rig({ root = path.join(dir(), 'hc'), env = {}, safe = fakeSafe(), fsx = fs, answer, ready = true } = {}) {
  const J = require('../../src/jsonfile');
  const { makeHcStore, makeHcLog } = require('../../src/hc/store');
  const { makeHcFlow } = require('../../src/hc/flow');
  const e = { t: T0, free: 100 * GB, on: true, allowed: true, ai: 'claude', offline: false, recording: false, pending: { auto: 0, held: 0 }, summary: false, page: 'live', lines: [], ...env };
  const told = []; const asked = []; const logs = [];
  const store = makeHcStore({ root, safeStorage: safe, J, fs: fsx, platform: 'win32', log: (l) => { logs.push(l); makeHcLog({ root })(l); } });
  if (ready) await store.ready();
  const reply = answer || (() => ({ ok: true, text: '{"items":[]}' }));
  const flow = makeHcFlow({
    store, now: () => e.t, freeBytes: () => e.free, log: (l) => logs.push(l), tell: (kind, o) => told.push({ kind, ...o }),
    ask: async (q) => { asked.push(q); return reply(q, asked.length); },
    facts: {
      on: () => e.on, allowed: () => e.allowed, stopped: () => e.stopped === true, ai: () => e.ai, offline: () => e.offline, recording: () => e.recording,
      summaryBusy: () => e.summary,
      // 本物は議事録の DB に聞くので、答えを待つ形で渡す
      pendingOf: async () => e.pending, pageState: async () => e.page, linesFor: async () => e.lines,
    },
  });
  return { e, flow, store, root, told, asked, logs, safe };
}

/** 1 分ずつの区間を from 分から to 分まで届ける。番号は会議を通して1つ */
function feed(flow, id, from, to, { ms = MIN, src = 'mic', n0 = 1 } = {}) {
  for (let at = from * MIN, n = n0 + from; at < to * MIN; at += ms, n += 1) flow.segment(id, { n, atMs: at, durationMs: ms, src, wall: T0 + at }, WAV);
}

/** 受け取り証を持つ1台の PC。card(use, name) は、作った受け取り証を配った形で返す */
function ukeRig({ safe = fakeSafe(), fsx = fs } = {}) {
  const { makeUke, readCard, cardText } = require('../../src/hc/uke');
  const file = path.join(dir(), 'hc-uke.json');
  const uke = makeUke({ file, safeStorage: safe, J: require('../../src/jsonfile'), fs: fsx, platform: 'win32', now: () => T0 });
  const text = async (use, name = '相談窓口') => cardText((await uke.make({ use, name })).card);
  return { uke, file, safe, text, card: async (use, name) => readCard(await text(use, name)).card };
}
/** 前の版（合い言葉）の移すファイルを作る */
async function oldMove(rows, { pass = 'ABCD-EFGH-JKLM-NPQR', end = true } = {}) {
  const P = require('../../src/hc/pack');
  const salt = Buffer.alloc(16, 5);
  const key = await P.oldKey(pass, salt);
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const all = [...rows, ...(end ? [[{ t: 'end', n: rows.length }, Buffer.alloc(0)]] : [])].map(([info, wav], n) => {
    const h = Buffer.from(JSON.stringify(info));
    const row = P.seal(key, Buffer.concat([u32(h.length), h, wav]), P.oldPlace(salt, n));
    return Buffer.concat([u32(row.length), row]);
  });
  return Buffer.concat([Buffer.from('NHM1'), salt, ...all]);
}

module.exports = { ukeRig, oldMove, dir, fakeSafe, rig, feed, MIN, GB, T0, WAV };
