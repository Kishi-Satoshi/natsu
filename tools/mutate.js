'use strict';
// 自動の変異確認（第1a回 G3）。tools/mutants.js の変異を1つずつリポジトリの写しに当て、決めたテストが赤になるか（殺せるか）を見る。
//
//   applyMutant(text, m)       … m.from がちょうど1回なら m.to に置き換えた文字を返す。0 回か2回以上なら投げる。
//                                m.also（[{ from, to }]）があれば、その後に順に同じ決まりで置き換える（離れた2か所を一緒に戻す変異。第2a1回 G-3）
//   findStale(mutants, read)   → 当たらない（0 回か2回以上・ファイルが無い。also も）変異の id の配列
//   runAll({ root, mutants, jobs, timeoutMs, baseTimeoutMs })
//                              → [{ id, status: 'killed' | 'survived' | 'timeout' | 'stale' | 'baseline-red', file, why }]
//   exitCodeOf(results)        … 全部 'killed' なら 0、それ以外は 1（'timeout' も 1）
//   failsOf(tap)               … 0.13.2 LN-1（LR15）: node --test の TAP から赤いテストを [{ name, reason }] で取り出す（入れ子も。子の失敗だけで赤い親
//                                （failureType: 'subtestsFailed'）と # SKIP・# TODO は外す。reason は YAML の行を 40 行まで）
//   reportLines(results)       … 結果を出す行（BASELINE-RED の後に赤いテストを「  ✖ 名前」と理由で並べ、最後の出力も残す。0.16.0 R121: 時間切れなら
//                                そのとき走っていたファイルを「  ⏱ 走っていたファイル」で、終わったファイルの時間を長い順に並べる）
//   fileTimesOf(text)          … 0.16.0 R121: tools/lib/file-times.js の行から { files: [{ file, ms }]（終わったもの・長い順）, running: [{ file, at }]（走り始めて
//                                終わっていないもの） } を取り出す
//   baselineLines(info)        … 0.16.0 R121: 元のままの確かめの時間と、ファイルごとの時間（長い順）の行
//   summaryLine(results, n, s) … 最後のまとめの1行（殺した・生き残り・時間切れ・古い・元のままで赤の数。0.22.0 AUDIT A6-6 で時間切れを足した）
//
// 決め方:
//  - 当たらない変異は 'stale'（黙って殺したと数えない。一覧が古くなったしるし）。
//  - 0.22.0 AUDIT A6-6（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: 変異1つの見張り（timeoutMs）に当たった変異は 'timeout'（殺したと数えない。
//    テストが赤を出したのでなく止まっただけで、変異を見分けたとは言えない）。前は時間切れも「殺した」に数えていた。
//  - 写しは root の中を node_modules・dist のほか全部（.git も）写す。テストは README.md・.gitignore・.ps1・ワークフロー・git の履歴も読むので、
//    一部だけを写すと元のテストが赤くなり、何でも「殺した」に見える。
//  - 0.16.0 R121: 元のままの確かめは TAP のほかに tools/lib/file-times.js の報告（stderr）も受け、ファイルごとの時間を出す。node --test は終わった
//    ファイルの TAP を名前の順に溜めて出すので、時間切れの TAP の末は「止まったファイルの1つ前」で、どれが止まったかが分からなかった（f58b2bb の CI の mutate-2）。
//  - 変異を試す前に、一覧のテストの組を写しで元のまま走らせる。赤があれば 'baseline-red' を返して止める。0.13.2 LN-1（LR15）から、元のままの確かめは
//    TAP を全部受け（最後の 8000 文字には赤いテストの名前が残らないことがあった: 68767ba の CI）、赤いテストを fails に持たせる。変異1つの確かめは今のまま。
//  - 子は process.execPath で走らせる（Electron の Node で回すときも同じ Node で走る）。env から NODE_TEST_CONTEXT を消し
//    （npm test の中から呼ばれても入れ子の報告が親に混ざらない）、NATSU_SCENE_CONCURRENCY=1 にする（写しを並べるので場面は1つずつ）。
//  - root のファイルは変えない（当てるのは写しだけ。1つ試すごとに元に戻す）。
//  - 変異に pattern（文字の正規表現）があれば --test-name-pattern に渡し、その名前のテストだけを回す（第2a1回 G-3。場面を使う
//    重いテストのファイルで、赤になるテストだけを回して CI の mutate を 20 分に収める）。元のままの確かめは名前で絞らない。
//
//   partOf(ids, part)          … 0.10.0 G-1（決めたこと 117）: id を文字の順に並べ、part 'k/n' の k 番目の組（交互に n 組に分けた）の id を返す。
//                                同じ一覧なら並びが違っても同じ分け方。形の違う part は投げる
//
// node tools/mutate.js [--only id,id | --part k/n] [--jobs N]
//   --part は CI の mutate-1〜mutate-4 が使う（0.11.0 から 3 つ: --part k/3。0.22.3 から 4 つ: --part k/4。--only と一緒には使わない）。元のままの確かめは、その組のテストで見る。
//   結果を 1 行ずつ（killed／SURVIVED／TIMEOUT／STALE／BASELINE-RED）出し、最後に数をまとめ、exitCodeOf で終わる。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const SKIP_DIRS = new Set(['node_modules', 'dist']);   // 写さない（根の直下の名前）
const OUTPUT_KEEP = 8000;                              // 子の出力は最後のこれだけ残す（元のままが赤いときに見せる）

function countOf(text, s) {
  if (!s) return 0;
  let n = 0;
  for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + s.length)) n++;
  return n;
}

function replaceOnce(text, from, to) {
  const n = countOf(text, from);
  if (n !== 1) throw new Error(`変異の元の文字が ${n} 回ある（ちょうど1回でないと当てられない）: ${JSON.stringify(from)}`);
  const i = text.indexOf(from);
  return text.slice(0, i) + to + text.slice(i + from.length);
}

function applyMutant(text, m) {
  let out = replaceOnce(text, m.from, m.to);
  for (const x of m.also || []) out = replaceOnce(out, x.from, x.to);
  return out;
}

function findStale(mutants, read) {
  const out = [];
  for (const m of mutants) {
    let text;
    try { text = read(m.file); } catch (_) { out.push(m.id); continue; }
    try { applyMutant(text, m); } catch (_) { out.push(m.id); }
  }
  return out;
}

function copyRepo(root) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-mutate-'));
  fs.cpSync(root, dir, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(root, src);
      return !rel || !SKIP_DIRS.has(rel.split(path.sep)[0]);
    },
  });
  return dir;
}

// 0.11.0（計画 docs/plans/2026-10-22-110.md の R22）: 子の Node の記憶の上限。殺したテストが要素どうしを strictEqual で比べていると、赤のときの
// 報告が最小 DOM の木を丸ごと書き出して数 GB を使い、CI の runner（7 GB）ごと落ちた。上限を越えた子は赤で終わる（変異は殺したと数える。
// 元のままの確かめも同じ上限で回すので、ふだんのテストが上限に当たれば baseline-red で分かる）
const CHILD_HEAP_MB = 1536;
function childEnv() {
  const env = { ...process.env, NATSU_SCENE_CONCURRENCY: '1' };
  delete env.NODE_TEST_CONTEXT;
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : ''}--max-old-space-size=${CHILD_HEAP_MB}`;
  return env;
}

// テストのファイルを写しで走らせる → { code, timedOut, output, tap, times, ms }
// keepAll が真なら stdout（TAP）を全部 tap に持つ（元のままの確かめ: LR15）。偽なら tap は output と同じ（最後の 8000 文字だけ）
// 0.16.0 R121: keepAll（元のままの確かめ）は、ファイルごとの走り始めと終わりの報告（FILE_TIMES）も stderr に受け、times（fileTimesOf）に持つ
const FILE_TIMES = pathToFileURL(path.join(__dirname, 'lib', 'file-times.js')).href;
function runTests(cwd, tests, timeoutMs, pattern, keepAll = false) {
  return new Promise((resolve) => {
    let output = '';
    const chunks = [];
    const errs = [];
    const keep = (b) => { output = (output + b.toString('utf8')).slice(-OUTPUT_KEEP); };
    // 0.16.0 R122（rv55 軽い 9）: ファイルごとの時間の報告の行（# natsu-file。times にだけ持つ）は最後の出力に入れない（200 のファイルの行で末の
    // 8000 文字が埋まり、赤いテストの出力が見えなくなる）。行の途中で切れた塊は、行の終わりが来てから見る
    let errPart = '';
    const keepErr = (b) => {
      const t = errPart + b.toString('utf8');
      const cut = t.lastIndexOf('\n') + 1;
      errPart = t.slice(cut);
      keep(t.slice(0, cut).split('\n').filter((x) => !/^# natsu-file /.test(x)).join('\n'));
    };
    const only = typeof pattern === 'string' ? [`--test-name-pattern=${pattern}`] : [];
    const rep = keepAll ? ['--test-reporter=tap', '--test-reporter-destination=stdout', `--test-reporter=${FILE_TIMES}`, '--test-reporter-destination=stderr'] : ['--test-reporter=tap'];
    const t0 = Date.now();
    // 0.22.0 AUDIT A6-6: 時間切れのときは、node --test がファイルごとに起こした子も一緒に止める（親だけを止めると、止まった変異のテストの子が
    // 残って回り続け、後の変異を遅くする）。Windows の外は子を自分の組（プロセスグループ）で起こし、組ごと止める
    const group = process.platform !== 'win32';
    const child = spawn(process.execPath, ['--test', ...rep, ...only, ...tests], { cwd, env: childEnv(), windowsHide: true, detached: group });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { if (group) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch (_) { try { child.kill('SIGKILL'); } catch (_e) { /* もう終わっている */ } }
    }, timeoutMs);
    child.stdout.on('data', (b) => { if (keepAll) chunks.push(b); keep(b); });
    child.stderr.on('data', (b) => { if (keepAll) errs.push(b); keepErr(b); });
    const tapNow = () => (keepAll ? Buffer.concat(chunks).toString('utf8') : output);
    const done = (code, extra = '') => {
      clearTimeout(timer);
      if (errPart && !/^# natsu-file /.test(errPart)) keep(errPart);   // 行の終わりの無い末の行
      errPart = '';
      const times = keepAll ? fileTimesOf(Buffer.concat(errs).toString('utf8')) : null;
      resolve({ code, timedOut, output: output + extra, tap: tapNow(), times, ms: Date.now() - t0 });
    };
    child.on('error', (e) => done(-1, String(e && e.message)));
    child.on('close', (code) => done(code === null ? -1 : code));
  });
}

// 0.16.0 R121: tools/lib/file-times.js の行（# natsu-file start <ファイル> <ms>・# natsu-file done <ファイル> <ms> <かかった ms>）
function fileTimesOf(text) {
  const start = new Map();
  const done = new Map();
  for (const m of String(text || '').matchAll(/^# natsu-file (start|done) (\S+) (\d+)(?: (\d+))?\r?$/gm)) {
    if (m[1] === 'start') start.set(m[2], Number(m[3]));
    else done.set(m[2], Number(m[4] === undefined ? 0 : m[4]));
  }
  const files = [...done].map(([file, ms]) => ({ file, ms })).sort((a, b) => b.ms - a.ms || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const running = [...start].filter(([file]) => !done.has(file)).map(([file, at]) => ({ file, at }));
  return { files, running };
}
const sec = (ms) => `${(Number(ms) / 1000).toFixed(1)} 秒`;
// 元のままの確かめの時間と、ファイルごとの時間（長い順）。時間切れなら走っていたファイルを先に
function baselineLines(info) {
  const t = info.times || { files: [], running: [] };
  const lines = [`元のままの確かめ: ${sec(info.ms)}（見張り ${sec(info.limitMs)}・ファイル ${t.files.length + t.running.length}）${info.timedOut ? '（時間切れ）' : ''}`];
  for (const r of t.running) lines.push(`  ⏱ 走っていたファイル ${r.file}（走り始めから ${sec(Math.max(0, info.ms - r.at))}・終わっていない）`);
  if (t.files.length) lines.push('  ファイルごとの時間（長い順）:');
  for (const f of t.files) lines.push(`  ${sec(f.ms).padStart(9)}  ${f.file}`);
  return lines;
}

// 0.13.2 LN-1（LR15）: TAP の赤いテスト。行の頭の空白は入れ子の深さ（node --test は 4 つずつ下げる）。名前の \# と \\ は TAP の書き方を戻す
const FAIL_LINE = /^(\s*)not ok \d+ - (.*)$/;
const TEST_LINE = /^\s*(not )?ok \d+ - /;   // 0.13.2 点検の直し 7: YAML の塊の前のテストの行
const REASON_MAX = 40;
function failsOf(tap) {
  const lines = String(tap || '').split(/\r?\n/);
  const out = [];
  // 0.13.2 点検の直し 7（LR42）: テストの行（ok・not ok）の直後の --- から ... までは YAML の塊。塊の中の字下げした「not ok N - 」（理由の文に写った別の TAP）は数えない
  let inYaml = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (inYaml) { if (t === '...') inYaml = false; continue; }
    if (t === '---' && i > 0 && TEST_LINE.test(lines[i - 1])) { inYaml = true; continue; }
    const m = FAIL_LINE.exec(lines[i]);
    if (!m) continue;
    let name = m[2];
    if (/(^|[^\\])#\s*(SKIP|TODO)\b/i.test(name)) continue;
    name = name.replace(/\\(.)/g, '$1');
    const yaml = [];
    if (lines[i + 1] !== undefined && lines[i + 1].trim() === '---') {
      for (let j = i + 2; j < lines.length && lines[j].trim() !== '...'; j++) yaml.push(lines[j].slice(m[1].length + 2));
    }
    if (yaml.some((l) => /^failureType: 'subtestsFailed'$/.test(l.trim()))) continue;   // 子の失敗だけで赤い親
    out.push({ name, reason: yaml.slice(0, REASON_MAX).join('\n') });
  }
  return out;
}

// 元のままの確かめの見張り。一覧のテストのほぼ全部（ふだん 100〜130 秒）を1回で走らせるので、変異1つの見張り（120 秒）とは分ける
// （同じ見張りだと遅い機械で「元のままで赤（時間切れ）」になり、変異を1つも試さずに止まった: CI run 39491867266）
// 0.16.0 R121 で 600 → 900 秒: 600 秒は元のままの確かめが 100〜130 秒だったときの見張り（4.6〜6 倍）。0.16.0 では一覧のテストが 203 のうち
// 159〜185 のファイルになり、CI の test のジョブの npm test は 214 秒（2026-10-23）→ 423 秒（f58b2bb）。同じ組の mutate-2 の全体の時間は回によって
// 1.28 倍違う（1102 秒・1409 秒）。600 秒では 1.3〜1.5 倍しか残らず、止まっていなくても切られる。900 秒で 2 倍に戻す（止まったときは、走っていた
// ファイルの名前が出る: file-times.js）。ジョブの 40 分には、切られても届かない
const BASE_TIMEOUT_MS = 900000;
async function runAll({ root, mutants, jobs = 2, timeoutMs = 120000, baseTimeoutMs = BASE_TIMEOUT_MS, onBaseline = () => {} }) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const stale = new Set(findStale(mutants, read));
  const results = mutants.map((m) => ({ id: m.id, status: stale.has(m.id) ? 'stale' : null, file: m.file, why: m.why }));
  const todo = mutants.map((m, i) => ({ m, i })).filter(({ m }) => !stale.has(m.id));
  if (!todo.length) return results;

  const copies = [];
  try {
    const n = Math.max(1, Math.min(Number(jobs) || 1, todo.length));
    for (let k = 0; k < n; k++) copies.push(copyRepo(root));

    // 元のままで、一覧のテストの組が緑か
    const allTests = [...new Set(todo.flatMap(({ m }) => m.tests))];
    const base = await runTests(copies[0], allTests, baseTimeoutMs, undefined, true);
    const info = { ms: base.ms, limitMs: baseTimeoutMs, timedOut: base.timedOut, times: base.times };
    if (base.code !== 0) {
      return [
        ...results.filter((r) => r.status === 'stale'),
        { id: '(元のまま)', status: 'baseline-red', file: '', why: `元のままで赤いテストがある: ${allTests.join(' ')}`, timedOut: base.timedOut, output: base.output, fails: failsOf(base.tap), base: info },
      ];
    }
    onBaseline(info);

    let next = 0;
    const worker = async (dir) => {
      while (next < todo.length) {
        const { m, i } = todo[next++];
        const target = path.join(dir, m.file);
        const original = fs.readFileSync(target, 'utf8');
        fs.writeFileSync(target, applyMutant(original, m));
        try {
          const r = await runTests(dir, m.tests, timeoutMs, m.pattern);
          results[i].status = r.timedOut ? 'timeout' : r.code === 0 ? 'survived' : 'killed';   // 0.22.0 AUDIT A6-6: 時間切れは殺したと数えない
          if (r.timedOut) results[i].timedOut = true;
        } finally {
          fs.writeFileSync(target, original);
        }
      }
    };
    await Promise.all(copies.map(worker));
    return results;
  } finally {
    for (const d of copies) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* 片付けられなくても結果は変えない */ } }
  }
}

function partOf(ids, part) {
  const m = typeof part === 'string' ? part.match(/^(\d+)\/(\d+)$/) : null;
  const k = m ? Number(m[1]) : 0;
  const n = m ? Number(m[2]) : 0;
  if (!m || n < 1 || k < 1 || k > n) throw new Error(`part は k/n（1 ≦ k ≦ n）の形: ${JSON.stringify(part)}`);
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).filter((_, i) => i % n === k - 1);
}

function exitCodeOf(results) {
  return results.every((r) => r.status === 'killed') ? 0 : 1;
}

const LABEL = { killed: 'killed', survived: 'SURVIVED', timeout: 'TIMEOUT', stale: 'STALE', 'baseline-red': 'BASELINE-RED' };

function reportLines(results) {
  const lines = [];
  for (const r of results) {
    lines.push(`${LABEL[r.status].padEnd(12)} ${r.id}  ${r.file}${r.timedOut ? '（時間切れ）' : ''} — ${r.why}`);
    if (r.status !== 'baseline-red') continue;
    // 0.13.2 LN-1（LR15）: 赤いテストの名前と理由（最後の出力より先に）
    for (const f of r.fails || []) {
      lines.push(`  ✖ ${f.name}`);
      for (const l of f.reason ? f.reason.split('\n') : []) lines.push(`      ${l}`);
    }
    if (r.output) lines.push(r.output);
    if (r.base) lines.push(...baselineLines(r.base));   // 0.16.0 R121: 時間切れなら走っていたファイル・ファイルごとの時間（最後の出力の後: 記録の末に残る）
  }
  return lines;
}

// 最後のまとめの1行。0.22.0 AUDIT A6-6: 時間切れ（timeout）の数を「殺した」と分けて出す
function summaryLine(results, n, secs) {
  const count = (s) => results.filter((r) => r.status === s).length;
  return `殺した ${count('killed')} / 生き残り ${count('survived')} / 時間切れ ${count('timeout')} / 古い ${count('stale')} / 元のままで赤 ${count('baseline-red')}（${n} 個・${secs} 秒）`;
}

async function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const all = require('./mutants');
  let mutants = all;
  const only = arg('--only');
  const part = arg('--part');
  if (only && part !== undefined) { console.error('--part と --only は一緒に使えません'); return 1; }
  if (part !== undefined) {
    let want;
    try { want = new Set(partOf(all.map((m) => m.id), part)); } catch (e) { console.error(e.message); return 1; }
    mutants = all.filter((m) => want.has(m.id));
  }
  if (only) {
    const want = only.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = want.filter((id) => !all.some((m) => m.id === id));
    if (unknown.length) { console.error(`一覧に無い id: ${unknown.join(', ')}`); return 1; }
    mutants = all.filter((m) => want.includes(m.id));
  }
  const jobs = Number(arg('--jobs')) || 2;
  const started = Date.now();
  const results = await runAll({ root: path.join(__dirname, '..'), mutants, jobs, onBaseline: (info) => { for (const l of baselineLines(info)) console.log(l); } });
  for (const l of reportLines(results)) console.log(l);
  console.log(summaryLine(results, mutants.length, Math.round((Date.now() - started) / 1000)));
  return exitCodeOf(results);
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e && e.stack || e); process.exitCode = 1; });
}

module.exports = { applyMutant, findStale, runAll, exitCodeOf, copyRepo, partOf, childEnv, failsOf, reportLines, summaryLine, fileTimesOf, baselineLines, BASE_TIMEOUT_MS, CHILD_HEAP_MB };
