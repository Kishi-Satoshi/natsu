'use strict';
// faulty-fs.js — 決めた操作で、決めた回数だけ失敗する fs（それ以外は本物の fs に渡す）。第1a回の JS の試しに使う。
//   rules: [{ op: 'read'|'open'|'rename'|'fsync'|'copy'|'stat'|'pwrite', match: RegExp, code: 'EBUSY' など, times: 回数（Infinity 可） }]
//   write は中身を書く時（fd の数でも、開いた時のパスで当てる）、rm は rmSync。open・rename・fsync・write は fs.promises の道でも当たる
//   hits(op) はその操作の回数、syncCalls() は止まる形（…Sync）の回数（ハラスメントチェックの試し）
//   0.22.3 Task D5: pwrite は fs.promises.writeFile（［診断を書き出す］の書き込みを断る場面）
//   match はパスに当てる（rename と copy は行き先、fsync は fd の数の文字）
const fs = require('node:fs');

function faultyFs(rules, base = fs) {
  const seen = new Map();
  const count = new Map();
  const names = new Map();   // fd → パス
  let syncs = 0;
  const hit = (op, p) => {
    count.set(op, (count.get(op) || 0) + 1);
    for (const r of rules) {
      if (r.op !== op || !r.match.test(String(p))) continue;
      const n = (seen.get(r) || 0) + 1;
      seen.set(r, n);
      if (n <= r.times) throw Object.assign(new Error(`${r.code}: ${op} を失敗させた（試し）`), { code: r.code });
    }
  };
  const wrap = {
    readFileSync: (p, ...a) => { hit('read', p); return base.readFileSync(p, ...a); },
    openSync: (p, ...a) => { hit('open', p); const fd = base.openSync(p, ...a); names.set(fd, p); return fd; },
    writeFileSync: (f, ...a) => { hit('write', names.get(f) || f); return base.writeFileSync(f, ...a); },
    rmSync: (p, ...a) => { hit('rm', p); return base.rmSync(p, ...a); },
    renameSync: (a, b) => { hit('rename', b); return base.renameSync(a, b); },
    fsyncSync: (fd) => { hit('fsync', String(fd)); return base.fsyncSync(fd); },
    copyFileSync: (a, b, ...r) => { hit('copy', b); return base.copyFileSync(a, b, ...r); },
    statSync: (p, ...a) => { hit('stat', p); return base.statSync(p, ...a); },
    promises: new Proxy(base.promises, { get: (t, k) => {
      if (k === 'writeFile') return async (p, ...a) => { hit('pwrite', p); return t.writeFile(p, ...a); };
      if (k === 'rename') return async (a, b) => { hit('rename', b); return t.rename(a, b); };
      if (k === 'open') return async (p, ...a) => {
        hit('open', p);
        const h = await t.open(p, ...a);
        return { fd: h.fd, writeFile: async (d) => { hit('write', p); return h.writeFile(d); }, sync: async () => { hit('fsync', p); return h.sync(); }, close: () => h.close() };
      };
      return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
    } }),
  };
  const own = { hits: (op) => count.get(op) || 0, syncCalls: () => syncs };
  return new Proxy(base, { get: (t, k) => {
    if (k in own) return own[k];
    const f = k in wrap ? wrap[k] : t[k];
    if (typeof f !== 'function') return f;
    return String(k).endsWith('Sync') ? (...a) => { syncs += 1; return f.apply(t, a); } : (k in wrap ? f : f.bind(t));
  } });
}

module.exports = { faultyFs };
