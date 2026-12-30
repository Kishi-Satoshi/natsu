/*
 * ci-plan.test.js — CI の、どのジョブを動かすかの決め方（tools/ci-plan.js）と、ci.yml がその答えで動くこと
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { jobsOf, stepsOf } = require('./helpers/yml');
const P = require('../tools/ci-plan');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const NOW = Date.parse('2026-12-30T00:00:00Z');
const SHA = 'a'.repeat(40);
const ok = (names, pre = '') => names.map((n) => ({ name: pre + n, conclusion: 'success' }));
const run = (o = {}) => ({ id: 1, head_sha: SHA, event: 'workflow_dispatch', path: '.github/workflows/ci.yml', created_at: '2026-12-29T00:00:00Z', ...o });

test('CP-1 PR は Linux だけ。文書だけなら文書のテストだけ。変わった物が読めなければ文書だけとしない', () => {
  const pr = (files) => P.decide({ event: 'pull_request', files, done: 9 });
  assert.deepStrictEqual({ ...pr(['src/main.js', 'README.md']), why: 0 }, { os: ['ubuntu-latest'], windows: false, mutate: false, docs: false, why: 0 });
  assert.deepStrictEqual({ ...pr(['README.md', 'help/articles/start/install-update.md']), why: 0 }, { os: [], windows: false, mutate: false, docs: true, why: 0 });
  assert.strictEqual(pr([]).docs, false);
  for (const f of ['src/licenses/NOTICE.md', 'help/site.json', '.github/x.md', 'src/a.js', 'test/shots/README.md']) assert.strictEqual(P.docsOnly([f]), false, f);
});

test('CP-2 Run workflow は、同じ commit で通っていても全部走る。main の push と release は、通っていれば走らず、無ければ全部走る', () => {
  const all = { os: ['ubuntu-latest', 'windows-latest'], windows: true, mutate: true, docs: false, why: 0 };
  const none = { os: [], windows: false, mutate: false, docs: false, why: 0 };
  const d = (o) => ({ ...P.decide({ files: [], done: null, byRelease: false, ...o }), why: 0 });
  assert.deepStrictEqual(d({ event: 'workflow_dispatch', done: 5 }), all);
  assert.deepStrictEqual(d({ event: 'push' }), all);
  assert.deepStrictEqual(d({ event: 'push', done: 5 }), none);
  assert.deepStrictEqual(d({ event: 'workflow_dispatch', byRelease: true }), all);
  assert.deepStrictEqual(d({ event: 'workflow_dispatch', byRelease: true, done: 5 }), none);
});

test('CP-3 通したと数えるのは、要るジョブが1つの回で全部 success のときだけ（飛ばした・落ちた・無いは数えない）', () => {
  assert.ok(P.passedAll(ok(P.FULL_JOBS), P.FULL_JOBS));
  assert.ok(P.passedAll(ok(P.FULL_JOBS, 'ci / '), P.FULL_JOBS), 'release.yml の中の ci の名前が読めない');
  assert.ok(!P.passedAll(ok(P.BASE_JOBS), P.FULL_JOBS), '変異確認の無い回を full に使った');
  for (const n of P.FULL_JOBS) {
    for (const c of ['skipped', 'failure', 'cancelled', null]) {
      assert.ok(!P.passedAll(ok(P.FULL_JOBS).map((j) => (j.name === n ? { ...j, conclusion: c } : j)), P.FULL_JOBS), `${n} が ${c}`);
    }
  }
});

test('CP-4 別の commit・PR の回・ほかの流れ・7日より前・自分の回は使わない', () => {
  const o = { sha: SHA, selfId: '77', now: NOW };
  assert.ok(P.usableRun(run(), o));
  assert.ok(P.usableRun(run({ path: '.github/workflows/release.yml', event: 'push' }), o));
  for (const bad of [{ head_sha: 'b'.repeat(40) }, { event: 'pull_request' }, { path: '.github/workflows/help-deploy.yml' }, { id: 77 }, { created_at: '2026-12-22T00:00:00Z' }, { created_at: 'x' }]) {
    assert.ok(!P.usableRun(run(bad), o), JSON.stringify(bad));
  }
});

test('CP-5 findDone: 使える回を順に見て、全部通した回の番号を返す。無ければ null。読めなければ投げる（呼ぶ側が全部走らせる）', async () => {
  const jobs = { 1: ok(P.BASE_JOBS), 2: ok(P.FULL_JOBS) };
  const seen = [];
  const api = async (p) => {
    seen.push(p);
    const m = p.match(/runs\/(\d+)\/jobs/);
    return m ? { jobs: jobs[m[1]] } : { workflow_runs: [run({ id: 3, event: 'pull_request' }), run({ id: 1 }), run({ id: 2 })] };
  };
  const o = { api, repo: 'o/r', sha: SHA, selfId: '9', now: NOW };
  assert.strictEqual(await P.findDone({ ...o, need: P.FULL_JOBS }), 2);
  assert.ok(seen[0].includes(`head_sha=${SHA}`) && !seen.some((s) => s.includes('/3/')));
  assert.strictEqual(await P.findDone({ ...o, need: P.BASE_JOBS }), 1);
  jobs[2] = [];
  assert.strictEqual(await P.findDone({ ...o, need: P.FULL_JOBS }), null);
  await assert.rejects(P.findDone({ ...o, api: async () => { throw new Error('HTTP 500'); }, need: P.FULL_JOBS }));
});

test('CP-6 ci.yml: どのジョブも plan を待ち、その答えだけで動く。要るジョブの一覧が ci.yml のジョブと同じ', () => {
  const jobs = jobsOf(read('.github/workflows/ci.yml'));
  const IF = {
    test: "needs.plan.outputs.os != '[]'",
    docs: "needs.plan.outputs.docs == 'true'",
    'engine-smoke': "needs.plan.outputs.windows == 'true'",
    'electron-net': "needs.plan.outputs.windows == 'true'",
    'electron-smoke': "needs.plan.outputs.windows == 'true'",
  };
  for (const k of [1, 2, 3, 4]) IF[`mutate-${k}`] = "inputs.full && needs.plan.outputs.mutate == 'true'";
  assert.deepStrictEqual(Object.keys(jobs).sort(), ['plan', ...Object.keys(IF)].sort());
  for (const [n, c] of Object.entries(IF)) {
    assert.ok(jobs[n].includes('    needs: plan\n'), `${n} が plan を待たない`);
    assert.ok(jobs[n].includes(`    if: \${{ ${c} }}\n`), `${n} の if`);
  }
  assert.match(jobs.test, /^ {8}os: \$\{\{ fromJSON\(needs\.plan\.outputs\.os\) \}\}$/m);
  assert.deepStrictEqual(P.FULL_JOBS.map((n) => n.replace(/ \(.*/, '')).filter((n, i, a) => a.indexOf(n) === i).sort(), Object.keys(IF).filter((n) => n !== 'docs').sort());
  assert.match(P.outputs({ os: ['ubuntu-latest'], windows: false, mutate: true, docs: false }), /^os=\["ubuntu-latest"\]\nwindows=false\nmutate=true\ndocs=false\n$/);
  // plan は、前の回の結果を読む権限と、full の印を受け取る
  assert.match(jobs.plan, /^ {4}permissions:\n {6}contents: read\n {6}actions: read[^\n]*$/m);
  const st = stepsOf(jobs.plan).find((s) => s.includes('run: node tools/ci-plan.js'));
  assert.ok(st.includes('FULL: ${{ inputs.full }}') && st.includes('GH_TOKEN: ${{ github.token }}'));
  assert.ok(!/continue-on-error/.test(jobs.plan));
  // 呼ぶ側（release.yml）が権限を渡さないと、流れが始まらない
  assert.match(jobsOf(read('.github/workflows/release.yml')).ci, /^ {6}actions: read/m);
  assert.ok(stepsOf(jobs.docs).some((s) => s.includes('"test/help-*.test.js"') && s.includes('test/repo.test.js') && s.includes('test/identity.test.js')));
});
