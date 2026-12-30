'use strict';
// GitHub Actions の1つの仕事を、手元の bash で段ごとに走らせる小さな台（0.19.0 DS-2・DS-3 の流れの場面のテスト）。
// YAML は test/helpers/yml.js と同じく文字のまま切る（依存を足さない）。持つのは、流れが使う形だけ:
//   仕事の env・outputs、段の name・id・if・env・run・shell・working-directory・uses（download-artifact と、フォルダを渡す upload-artifact だけ）・with
//   式（${{ }} と if）: 文字・数・true/false/null・名前の道（inputs.x・needs.a.outputs.b・github.ref_name・env.X・steps.a.outputs.b・secrets.X）・
//   format()・success()・failure()・always()・!・==・!=・&&・||・括弧
// 段の if に状態の関数が無ければ、本物と同じく success() && (if) として読む。run は本物と同じ殻で走らせ（shell が無ければ bash -e、
// shell: bash なら bash --noprofile --norc -eo pipefail。GitHub の文書の workflow syntax の shell の表。0.19.0 の実装の後の点検 M6・CR36）、
// GITHUB_OUTPUT・GITHUB_ENV・GITHUB_STEP_SUMMARY を読む。gh は test/helpers/fake-gh.js を PATH の頭に置き、sleep は待たない。
// 場面のために: o.only（段の名前の正規表現。当たる段だけを走らせる）・o.seed(ws)（取り出しの代わりに作業の場へ物を置く）・
// o.beforeStep(名前)（その段を走らせる直前に呼ぶ。偽の gh の state を途中で変える）。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { jobsOf, stepsOf } = require('./yml');

const unquote = (v) => {
  const s = v.trim();
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'");
  if (/^".*"$/.test(s)) return JSON.parse(s);
  return s;
};
// 値の後ろの「 # 注」を落とす（${{ }} の中と引用の中は見ない）
function dropComment(v) {
  let inExpr = false; let q = null;
  for (let i = 0; i < v.length; i++) {
    if (!q && v.startsWith('${{', i)) inExpr = true;
    if (inExpr && v.startsWith('}}', i)) inExpr = false;
    if (!inExpr && (v[i] === "'" || v[i] === '"')) q = q === v[i] ? null : (q || v[i]);
    if (!inExpr && !q && v[i] === '#' && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i).trimEnd();
  }
  return v.trimEnd();
}
/** 字下げ n の「キー: 値」の並び（次の字下げの浅い行まで） */
function mapAt(lines, from, n) {
  const out = {};
  let i = from;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    const ind = l.length - l.trimStart().length;
    if (ind < n) break;
    const m = /^\s*([\w-]+):\s?(.*)$/.exec(l);
    if (m && ind === n) out[m[1]] = unquote(dropComment(m[2]));
  }
  return { map: out, end: i };
}
function parseStep(text) {
  const lines = `        ${text}`.split('\n');
  const st = { env: {}, with: {} };
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {8}([\w-]+):\s?(.*)$/.exec(lines[i]);
    if (!m) continue;
    const [, k, v] = m;
    if (k === 'env' || k === 'with') { const r = mapAt(lines, i + 1, 10); st[k] = r.map; i = r.end - 1; continue; }
    if (k === 'run' && v.trim() === '|') {
      const body = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const l = lines[j];
        if (l.trim() && !l.startsWith('          ')) break;
        body.push(l.slice(10));
      }
      st.run = `${body.join('\n').replace(/\s+$/, '')}\n`;
      i = j - 1;
      continue;
    }
    st[k] = k === 'run' ? `${v}\n` : unquote(dropComment(v));
  }
  return st;
}
function parseJob(text) {
  const lines = text.split('\n');
  const job = { env: {}, outputs: {}, steps: stepsOf(text).map(parseStep) };
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {4}(env|outputs):\s*$/.exec(lines[i]);
    if (m) job[m[1]] = mapAt(lines, i + 1, 6).map;
  }
  return job;
}

// ---------------------------------------------------------------- 式
function tokens(src) {
  const re = /\s*(\|\||&&|==|!=|!|\(|\)|,|'(?:[^']|'')*'|[A-Za-z_][\w.-]*|\d+)/y;
  const out = [];
  let m;
  re.lastIndex = 0;
  while (re.lastIndex < src.length && (m = re.exec(src))) out.push(m[1]);
  if (src.slice(re.lastIndex).trim()) throw new Error(`式が読めない: ${src}`);
  return out;
}
const truthy = (v) => !(v === null || v === undefined || v === false || v === 0 || v === '');
function num(v) { if (v === null || v === undefined) return 0; if (typeof v === 'boolean') return v ? 1 : 0; if (typeof v === 'string') return v.trim() === '' ? 0 : Number(v); return Number(v); }
function eq(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  if (typeof a === typeof b) return a === b;
  return num(a) === num(b);
}
function evaluate(src, ctx) {
  const t = tokens(src);
  let i = 0;
  const peek = () => t[i];
  const take = (x) => { if (x !== undefined && t[i] !== x) throw new Error(`式の ${x} が無い: ${src}`); return t[i++]; };
  function primary() {
    const k = take();
    if (k === '(') { const v = or(); take(')'); return v; }
    if (k === '!') return !truthy(primary());
    if (/^'/.test(k)) return k.slice(1, -1).replace(/''/g, "'");
    if (/^\d+$/.test(k)) return Number(k);
    if (k === 'true') return true;
    if (k === 'false') return false;
    if (k === 'null') return null;
    if (peek() === '(') {
      take('(');
      const args = [];
      while (peek() !== ')') { args.push(or()); if (peek() === ',') take(','); }
      take(')');
      if (k === 'format') return String(args[0]).replace(/\{(\d+)\}/g, (_, n) => String(args[1 + Number(n)] ?? ''));
      if (k === 'success') return !ctx.failed;
      if (k === 'failure') return Boolean(ctx.failed);
      if (k === 'always') return true;
      if (k === 'contains') return String(args[0]).toLowerCase().includes(String(args[1]).toLowerCase());
      throw new Error(`知らない関数 ${k}`);
    }
    let v = ctx;
    for (const p of k.split('.')) v = v === null || v === undefined ? null : v[p];
    return v === undefined ? null : v;
  }
  function cmp() {
    let v = primary();
    while (peek() === '==' || peek() === '!=') { const op = take(); const w = primary(); v = op === '==' ? eq(v, w) : !eq(v, w); }
    return v;
  }
  function and() { let v = cmp(); while (peek() === '&&') { take(); const w = cmp(); v = truthy(v) ? w : v; } return v; }
  function or() { let v = and(); while (peek() === '||') { take(); const w = and(); v = truthy(v) ? v : w; } return v; }
  const v = or();
  if (i !== t.length) throw new Error(`式の終わりが読めない: ${src}`);
  return v;
}
const str = (v) => (v === null || v === undefined ? '' : String(v));
const fill = (s, ctx) => String(s).replace(/\$\{\{\s*([\s\S]*?)\s*\}\}/g, (_, e) => str(evaluate(e, ctx)));

// ---------------------------------------------------------------- 台
/** 偽の gh と待たない sleep を置いた bin。state は fake-gh の JSON */
function makeBin(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const gh = path.join(bin, 'gh');
  fs.writeFileSync(gh, `#!/bin/sh\nexec "${process.execPath}" "${path.join(__dirname, 'fake-gh.js')}" "$@"\n`);
  fs.chmodSync(gh, 0o755);
  const sl = path.join(bin, 'sleep');
  fs.writeFileSync(sl, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(sl, 0o755);
  return bin;
}

/**
 * 1つの仕事を走らせる。o: { yml, job, workEnv（ワークフローの env）, github, inputs, needs, secrets, artifacts: { 名前: フォルダ }, state, dir }
 * → { ok, failedStep, ran: [段の名前], outputs, summary, log（段ごとの出力）, uploaded: { 名前: { ファイル: バイト } } }
 */
function runJob(o) {
  const job = parseJob(jobsOf(o.yml)[o.job]);
  const dir = o.dir;
  const ws = path.join(dir, 'ws'); const tmp = path.join(dir, 'runner-temp');
  fs.rmSync(ws, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(tmp, { recursive: true });
  const bin = makeBin(dir);
  const summaryFile = path.join(dir, 'summary.md');
  fs.writeFileSync(summaryFile, '');
  const ctx = { github: o.github, inputs: o.inputs || {}, needs: o.needs || {}, secrets: o.secrets || {}, steps: {}, env: { ...(o.workEnv || {}) }, failed: false };
  for (const [k, v] of Object.entries(job.env)) ctx.env[k] = fill(v, ctx);
  const ghEnv = {
    GITHUB_REPOSITORY: o.github.repository, GITHUB_SHA: o.github.sha, GITHUB_REF: o.github.ref, GITHUB_REF_NAME: o.github.ref_name,
    GITHUB_EVENT_NAME: o.github.event_name, GITHUB_RUN_ID: String(o.github.run_id), GITHUB_RUN_ATTEMPT: String(o.github.run_attempt),
    GITHUB_SERVER_URL: 'https://github.com', RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: summaryFile,
  };
  const added = {};
  const ran = []; const log = []; const uploaded = {};
  let failedStep = null;
  if (o.seed) o.seed(ws);
  for (const [k, st] of job.steps.entries()) {
    const name = st.name || st.uses || `段 ${k + 1}`;
    if (o.only && !o.only.test(name)) continue;
    const cond = st.if ? (/\b(success|failure|always|cancelled)\(/.test(st.if) ? st.if : `success() && (${st.if})`) : 'success()';
    if (!truthy(evaluate(cond, ctx))) continue;
    if (o.beforeStep) o.beforeStep(name);
    ran.push(name);
    const stepEnv = {};
    for (const [ek, ev] of Object.entries(st.env)) stepEnv[ek] = fill(ev, ctx);
    let code = 0; let out = '';
    if (st.uses) {
      if (/^actions\/upload-artifact@/.test(st.uses)) {
        const from = path.join(ws, fill(st.with.path, ctx));
        uploaded[fill(st.with.name, ctx)] = Object.fromEntries(fs.readdirSync(from).map((f) => [f, fs.readFileSync(path.join(from, f))]));
        log.push({ name, code: 0, out: '' });
        continue;
      }
      if (!/^actions\/download-artifact@/.test(st.uses)) throw new Error(`この台は ${st.uses} を走らせない`);
      const from = o.artifacts && o.artifacts[fill(st.with.name, ctx)];
      if (!from) { code = 1; out = `Artifact not found: ${st.with.name}`; }
      else {
        const to = path.join(ws, fill(st.with.path, ctx));
        fs.mkdirSync(to, { recursive: true });
        for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
      }
    } else {
      const outFile = path.join(dir, `out-${k}`); const envFile = path.join(dir, `env-${k}`);
      fs.writeFileSync(outFile, ''); fs.writeFileSync(envFile, '');
      const script = path.join(dir, `step-${k}.sh`);
      fs.writeFileSync(script, st.run);
      const env = { PATH: `${bin}:${process.env.PATH}`, HOME: dir, LANG: 'C.UTF-8', FAKE_GH_STATE: o.state,
        ...ghEnv, GITHUB_OUTPUT: outFile, GITHUB_ENV: envFile };
      for (const [ek, ev] of Object.entries(ctx.env)) env[ek] = ev;
      Object.assign(env, added, stepEnv);
      const cwd = st['working-directory'] ? path.join(ws, fill(st['working-directory'], ctx)) : ws;
      let shell;
      if (!st.shell) shell = ['-e'];
      else if (st.shell === 'bash') shell = ['--noprofile', '--norc', '-eo', 'pipefail'];
      else throw new Error(`この台は shell: ${st.shell} を走らせない`);
      const r = spawnSync('bash', [...shell, script], { cwd, env, encoding: 'utf8', timeout: 60000 });
      code = r.status === null ? 1 : r.status;
      out = `${r.stdout || ''}${r.stderr || ''}`;
      const outputs = {};
      for (const l of fs.readFileSync(outFile, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) outputs[l.slice(0, i)] = l.slice(i + 1); }
      if (st.id) ctx.steps[st.id] = { outputs, outcome: code === 0 ? 'success' : 'failure' };
      for (const l of fs.readFileSync(envFile, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) added[l.slice(0, i)] = l.slice(i + 1); }
    }
    log.push({ name, code, out });
    if (code !== 0) { ctx.failed = true; if (!failedStep) failedStep = name; }
  }
  const outputs = {};
  for (const [k, v] of Object.entries(job.outputs)) outputs[k] = fill(v, ctx);
  return { ok: !ctx.failed, failedStep, ran, outputs, summary: fs.readFileSync(summaryFile, 'utf8'), log, uploaded };
}

function tmpDir(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), `natsu-wf-${tag}-`)); }

module.exports = { parseJob, parseStep, evaluate, fill, runJob, tmpDir };
