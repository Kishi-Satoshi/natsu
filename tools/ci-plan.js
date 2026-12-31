'use strict';
/*
 * ci-plan.js — この回の CI で、どのジョブを動かすかを決める（.github/workflows/ci.yml の plan のジョブ）
 *
 *  - PR の push: Linux のテストだけ。文書だけの変更なら、文書を見るテストだけ。
 *    Windows と画面の検査は、版の枝に入れる直前に Run workflow で1回動かす。
 *  - main の push と、release.yml からの呼び出し: 同じ commit で要る検査が全部通っていれば、もう一度は走らせない。
 *    （通っているかは GitHub の記録のジョブ1つずつの結果で見る。読めなければ全部走らせる）
 *  - Run workflow: いつも全部走らせる（同じ commit でも。確かめ直したいときの道）。
 *
 * 決めた答えは「名前=値」の行で GITHUB_OUTPUT に書く。迷ったら必ず、多く走らせる側に倒す。
 */
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const BASE_JOBS = ['test (ubuntu-latest)', 'test (windows-latest)', 'engine-smoke', 'electron-net', 'electron-smoke'];
const FULL_JOBS = [...BASE_JOBS, 'mutate-1', 'mutate-2', 'mutate-3', 'mutate-4'];
// 取得元に届くか（engine-smoke）のように、日がたつと答えの変わる検査がある。古い結果は使わない
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const WORKFLOWS = ['.github/workflows/ci.yml', '.github/workflows/release.yml'];

const ALL = { os: ['ubuntu-latest', 'windows-latest'], windows: true, mutate: true, docs: false };
const NONE = { os: [], windows: false, mutate: false, docs: false };

/** 文書だけの変更か。1つも無い（読めなかった）ときは、違うとする */
function docsOnly(files) {
  return files.length > 0 && files.every((f) => /^[^/]+\.md$/.test(f) || /^help\/articles\/.+\.md$/.test(f));
}

/** その回の1つの実行が、要るジョブを全部通しているか。jobs は [{ name, conclusion }] */
function passedAll(jobs, need) {
  // release.yml から呼んだときのジョブの名前は「ci / <名前>」になる
  const by = new Map(jobs.map((j) => [String(j.name).replace(/^ci \/ /, ''), j.conclusion]));
  return need.every((n) => by.get(n) === 'success');   // 飛ばした（skipped）は、通したことにしない
}

/** 使ってよい実行か（同じ commit・PR でない・この2つの流れ・新しい・自分でない） */
function usableRun(run, { sha, selfId, now }) {
  return run.head_sha === sha
    && run.event !== 'pull_request'   // PR の回は、混ぜた後の別の commit を試している
    && WORKFLOWS.includes(String(run.path).split('@')[0])
    && String(run.id) !== String(selfId)
    && now - Date.parse(run.created_at) <= MAX_AGE_MS;
}

/** event: GitHub の事象の名前。byRelease: release.yml から呼ばれたか。done: 同じ commit で通っている実行の番号（無ければ null） */
function decide({ event, byRelease, files, done }) {
  if (event === 'pull_request') {
    return docsOnly(files) ? { ...NONE, docs: true, why: '文書だけの PR' } : { ...NONE, os: ['ubuntu-latest'], why: 'PR（Linux だけ）' };
  }
  const reuse = byRelease || event === 'push';
  if (reuse && done) return { ...NONE, why: `同じ commit で通っている（run ${done}）` };
  return { ...ALL, why: reuse ? '同じ commit で通った回が無い' : '手で動かした' };
}

async function findDone({ api, repo, sha, selfId, need, now }) {
  const { workflow_runs: runs } = await api(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`);
  for (const run of runs.filter((r) => usableRun(r, { sha, selfId, now }))) {
    const { jobs } = await api(`repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (passedAll(jobs, need)) return run.id;
  }
  return null;
}

function outputs(p) {
  return `os=${JSON.stringify(p.os)}\nwindows=${p.windows}\nmutate=${p.mutate}\ndocs=${p.docs}\n`;
}

async function main(env = process.env) {
  const event = env.GITHUB_EVENT_NAME;
  const byRelease = String(env.GITHUB_WORKFLOW_REF).includes('/.github/workflows/release.yml@');
  let files = [];
  let done = null;
  if (event === 'pull_request') {
    try {
      files = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', `origin/${env.GITHUB_BASE_REF}...HEAD`], { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch (e) { console.log(`変わったファイルが読めない: ${e.message}`); }
  } else {
    const api = async (p) => {
      const r = await fetch(`${env.GITHUB_API_URL}/${p}`, { headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    try {
      done = await findDone({ api, repo: env.GITHUB_REPOSITORY, sha: env.GITHUB_SHA, selfId: env.GITHUB_RUN_ID, need: env.FULL === 'true' ? FULL_JOBS : BASE_JOBS, now: Date.now() });
    } catch (e) { console.log(`前の回の結果が読めないので、全部走らせる: ${e.message}`); }
  }
  const p = decide({ event, byRelease, files, done });
  console.log(`${p.why}\n${outputs(p)}`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `動かす検査: ${p.why}\n`);
  fs.appendFileSync(env.GITHUB_OUTPUT, outputs(p));
}

module.exports = { BASE_JOBS, FULL_JOBS, MAX_AGE_MS, docsOnly, passedAll, usableRun, decide, findDone, outputs };
if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
