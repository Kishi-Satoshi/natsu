#!/usr/bin/env node
/*
 * engine-smoke.js — 取り込むエンジンの本物を、Windows の CI で確かめる（第0b回 Task 8。RF1・RF10）
 *
 *   node tools/engine-smoke.js --pins
 *     MANIFEST の全部の項目に Range: bytes=0-0 で GET し、転送を手で追う。
 *     最後の応答が 206 で、Content-Range の総量がピンの大きさと同じこと。
 *     Hugging Face の項目は、途中の転送の x-linked-etag がピンの SHA-256、x-repo-commit が URL の
 *     commit と同じこと。上流が資産を消したり替えたりしていないかを毎回見る（RF10）。
 *
 *   node tools/engine-smoke.js --start
 *     1. Windows の ANSI と OEM のコードページを、レジストリから読んでログに出す（エンジンが引数を
 *        読むときに使うのは ANSI。コンソールのコードページではない）。Visual C++ ランタイムの4つの DLL の
 *        版も、アプリと同じ vcRuntimeVersions で System32 から読んでログに出す（RF4。zip には無い）。
 *     2. 本物の CDN で、取り消してから続きを取れるか（resumeCheck）。キャッシュがあっても毎回。
 *     3. é・日本語・𠮷 の名前のフォルダに、アプリと同じ道（fetchFile → listZip/readEntry で
 *        MANIFEST の files だけを出して SHA-256 を照らす）でエンジンと試験用の小さなモデルを置く。
 *        取ったものはキャッシュ（英数字だけの名前）に置き、SHA-256 の合うものは取り直さない。
 *     4. whisper を engineSpawnPlan（アプリと同じ）で起動し、/health の後に /inference へ無音を送る
 *        （VAD のモデルは最初の文字起こしで初めて読む）。
 *     5. 負の確かめ: 同じ whisper を、-m を英数字以外の絶対パスのままで起動し、落ちる（か /health が
 *        来ない）ことを見る。200 になったら、RF1 を試せていない。
 *     0.10.0 LS-3（D59）: 要約のエンジンを外したので、確かめるのは文字起こしのエンジンと VAD だけ。
 *     0.15.1 GV-3（計画 docs/plans/2026-11-04-151.md・D126）: 取り込むエンジンは GPU 版の組（Vulkan）。4 の前に、置いた組の whisper.dll・ggml-vulkan.dll の
 *     バイトの中に mainlib.GPU_LOG_MARKS の書式の字（計画の G15）があることを見る（配る whisper が、アプリの見分けが読む字を出すか）。
 *     0.15.1 GV-2b（第9版・VR21）: 4 は GPU 版の組をアプリと同じ今の引数で1回だけ起こし（-ng の形は外した: NaTsu は -ng を足さない）、
 *     標準エラーに whisper_backend_init_gpu: で始まる行（GPU_LOG_MARKS の using・noGpu・failed のどれか）があること・use gpu の値が 1・
 *     mainlib.gpuLogState の答えが none か gpu（GPU の無い作業機では none の見込み。init-failed・lost でない）を見る。
 *     結果の1行「形の結果: GPU 版の組（今の引数）・見分け <答え>・whisper_backend_init_gpu の行 <あり／なし>・use gpu <値>・/health・無音の /inference」を出す。
 *     0.22.0 AUDIT A2-1（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: whisper はアプリと同じく合い言葉の道（--request-path。mainlib.enginePathSecret）を
 *     付けて起こし、/health・/inference はその道の下へ送る。4 では、道の無い /health が 404 になること（口が道の下だけにあること）も見る。
 *     0.22.3 Task D1（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 5）: GPU_LOG_MARKS の後に、エンジンの形の行が読む書式の字（mainlib.ENGINE_SHAPE_MARKS.formats。
 *     whisper.dll・ggml.dll・ggml-vulkan.dll）も DLL の中にあることを見る。
 *     落としたエンジンを起動するのは Windows だけ。ほかの OS では 1〜3 だけをして、NG で終わる。
 *
 *   node tools/engine-smoke.js --d0
 *     0.22.3 Task D0（計画 docs/plans/2026-12-13-0.22.3.md）: 書式と段を確かめる記録だけを、頭が「D0: 」の行で出す
 *     （DLL の中の書式の字・日本語の名前のフォルダで起こした標準エラーの全部・Windows SDK のヘッダーの数）。
 *     OK／NG に数えず、終了コードはいつも 0。中身は下の「--d0」の節の注。
 *
 * 結果は1行ずつ OK／NG で出し、1つでも NG なら終了コード 1。
 * 通信はアプリと同じ net.request の形で行う（test/helpers/fake-net.js の fakeRequest を https で使う）。
 * 素のグローバルの fetch は使わない（RF2）。GitHub の API も使わない（資産の URL を直に使う）。
 * Electron は読み込まない（CI の node で走る）。npm の依存も使わない。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync, spawn } = require('child_process');
const { MANIFEST, hostOf } = require('../src/engine-manifest');
const { fetchFile, hget, parseContentRange } = require('../src/engine-fetch');
const { listZip, readEntry } = require('../src/zipread');
const { engineSpawnPlan, silentWav, vcRuntimeVersions, vcRuntimeIssue, GPU_LOG_MARKS, gpuLogState, enginePathSecret, ENGINE_SHAPE_MARKS } = require('../src/mainlib');
// 0.22.0 AUDIT A2-1: アプリと同じ形の合い言葉の道（この確かめの間だけ使う）
const REQ_PATH = enginePathSecret();
const { fakeRequest } = require('../test/helpers/fake-net');

const UA = `NaTsu/${require('../package.json').version} (engine-smoke)`;
const TEMP = process.env.RUNNER_TEMP || os.tmpdir();
// 英数字だけの名前（ci.yml の actions/cache と同じ場所）
const CACHE = path.join(TEMP, 'engine-cache');
// 利用者名に é・日本語・𠮷 が入った PC と同じ形。é は CP1252（CI の機械の ANSI）にあって UTF-8 としては
// 正しくないので、日本語の Windows と同じ「例外で落ちる」道を通る。𠮷 は CP932 に無い字。
const USER_DIR = path.join(TEMP, 'Jé 日本語ユーザー𠮷');
const ROOT = path.join(USER_DIR, 'AppData', 'Local', 'natsu', 'engine');

// 試験用の小さなモデル。アプリのピン（engine-manifest.js）には入れない。
const SMALL = Object.freeze({
  whisper: Object.freeze({
    id: 'whisper-tiny',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny-q5_1.bin',
    size: 32152673, sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',
    dest: 'models/ggml-tiny-q5_1.bin',
  }),
});

const PORT = { whisper: 18990, negative: 18992, d0: 18994 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (line) => console.log(line);
const sha256Of = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sha256File = (file) => sha256Of(fs.readFileSync(file));
const ok = (name, why) => ({ ok: true, line: `OK ${name}: ${why}` });
const ng = (name, why) => ({ ok: false, line: `NG ${name}: ${why}` });
const report = (r) => { log(r.line); return r; };
const itemOf = (id) => MANIFEST.items.find((i) => i.id === id);
const fileNameOf = (url) => path.posix.basename(new URL(url).pathname);
const placeOf = (rel) => path.join(ROOT, ...rel.split('/'));
const errText = (e) => (e && (e.code ? `${e.code}${e.message ? `（${e.message}）` : ''}` : e.message)) || String(e);

// ---------------------------------------------------------------- --pins
/**
 * 1つの項目に Range: bytes=0-0 で GET し、転送を手で追う。{ ok, line } を返す（投げない）。
 * request は net.request の形（既定は fakeRequest）。
 */
function checkPin(item, { request = fakeRequest, timeoutMs = 60000, maxHops = 10 } = {}) {
  const name = `${item.id}（${hostOf(item.url)}）`;
  const hf = hostOf(item.url) === 'huggingface.co';
  const commit = (/\/resolve\/([0-9a-f]{40})\//.exec(item.url) || [])[1] || '';
  const seen = { etag: [], commit: [], size: [] };
  return new Promise((resolve) => {
    let done = false;
    let hops = 0;
    let req = null;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { req.abort(); } catch (_) { /* もう終わっている */ }
      resolve(r);
    };
    const timer = setTimeout(() => finish(ng(name, `${timeoutMs / 1000} 秒で答えが来ない`)), timeoutMs);
    try {
      req = request({ method: 'GET', url: item.url, redirect: 'manual', cache: 'no-store' });
      req.setHeader('Range', 'bytes=0-0');
      req.setHeader('Accept-Encoding', 'identity');
      req.setHeader('User-Agent', UA);
    } catch (e) {
      finish(ng(name, `要求を作れない ${errText(e)}`));
      return;
    }
    req.on('redirect', (status, method, newUrl, headers) => {
      if (++hops > maxHops) { finish(ng(name, `転送が ${maxHops} 回を超えた`)); return; }
      const etag = hget(headers, 'x-linked-etag');
      const repo = hget(headers, 'x-repo-commit');
      const size = hget(headers, 'x-linked-size');
      if (etag) seen.etag.push(String(etag).replace(/^W\//, '').replace(/"/g, ''));
      if (repo) seen.commit.push(String(repo));
      if (size) seen.size.push(Number(size));
      log(`  ${item.id}: ${status} → ${hostOf(newUrl)}`);
      req.followRedirect();   // 同じ流れの中で続ける（fetchFile と同じ）
    });
    req.on('login', (info, cb) => cb());   // 何も渡さない＝取り消す（アプリと同じ）
    req.on('error', (e) => finish(ng(name, `通信の失敗 ${errText(e)}`)));
    req.on('response', (res) => {
      const st = res.statusCode;
      const cr = parseContentRange(hget(res.headers, 'content-range'));
      res.on('error', () => {});
      res.resume();
      const bad = [];
      if (st !== 206) bad.push(`最後の応答が ${st}（206 でない。資産が消えたか、Range が効かない）`);
      else if (!cr) bad.push('206 なのに Content-Range が読めない');
      else if (cr.total !== item.size) bad.push(`Content-Range の総量 ${cr.total} がピンの大きさ ${item.size} と違う`);
      if (hf) {
        if (!seen.etag.length) bad.push('転送に x-linked-etag が無い');
        else if (seen.etag.some((e) => e !== item.sha256)) bad.push(`x-linked-etag ${seen.etag.join(',')} がピンの SHA-256 と違う`);
        if (!seen.commit.length) bad.push('転送に x-repo-commit が無い');
        else if (seen.commit.some((c) => c !== commit)) bad.push(`x-repo-commit ${seen.commit.join(',')} が URL の commit ${commit} と違う`);
        if (seen.size.some((n) => n !== item.size)) bad.push(`x-linked-size ${seen.size.join(',')} がピンの大きさと違う`);
      }
      if (bad.length) { finish(ng(name, bad.join('・'))); return; }
      finish(ok(name, `206・総量 ${cr.total} バイト${hf ? '・x-linked-etag と x-repo-commit がピンと同じ' : ''}`));
    });
    req.end();
  });
}

async function pins() {
  const rs = [];
  for (const item of MANIFEST.items) rs.push(report(await checkPin(item)));
  return rs;
}

// ---------------------------------------------------------------- --start: コードページ
function codePages() {
  const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage';
  for (const v of ['ACP', 'OEMCP']) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', v], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const m = new RegExp(`\\b${v}\\s+REG_SZ\\s+(\\S+)`).exec(out);
      log(`コードページ ${v}: ${m ? m[1] : out.trim()}`);
    } catch (e) {
      log(`コードページ ${v}: 読めない（${String(e.message).split('\n')[0]}）`);
    }
  }
}

// ---------------------------------------------------------------- --start: Visual C++ ランタイム（RF4）
// 4つの DLL の版を、アプリと同じ vcRuntimeVersions で読んでログに出す。まだ何も置いていないので、exe の
// フォルダは渡さず System32 だけを読む（CI の機械に入っている版）。結果の OK／NG には数えない（記録だけ）。
function runtimeVersions() {
  if (process.platform !== 'win32') { log('Visual C++ ランタイム: Windows でだけ読む'); return; }
  const sys = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32');
  const read = (f) => { try { return fs.readFileSync(f); } catch (_) { return null; } };
  const v = vcRuntimeVersions('', sys, read);
  log(`Visual C++ ランタイム（${sys}）: ${Object.entries(v).map(([d, x]) => `${d} ${x || 'なし'}`).join('、')}`);
  log(`Visual C++ ランタイムの判断: whisper ${vcRuntimeIssue(v, { whisper: true }).level}`);
}

// ---------------------------------------------------------------- --start: 続きから（本物の CDN）
/** request を包み、要求ごとの Range の見出しと最後の応答の状態コードを seen に残す */
function watchRequests(request, seen) {
  return (opts) => {
    const req = request(opts);
    const rec = { url: opts.url, range: null, status: null };
    seen.push(rec);
    const setHeader = req.setHeader.bind(req);
    req.setHeader = (k, v) => { if (String(k).toLowerCase() === 'range') rec.range = v; setHeader(k, v); };
    req.on('response', (res) => { rec.status = res.statusCode; });
    return req;
  };
}

/**
 * キャッシュを使わずに一時フォルダへ取り、cancelAt バイトを超えたら取り消す。それから新しく fetchFile を
 * 呼んで続きを取る。2回目の最初の要求が Range: bytes=<残した長さ>- で 206 になり、最後の SHA-256 が
 * ピンと合うこと。{ ok, line } を返す（投げない）。o はテスト用（pin・request・requireHttps・tmp）。
 */
async function resumeCheck(id, cancelAt, o = {}) {
  const pin = o.pin || itemOf(id);
  const name = `続きから（${id}・${hostOf(pin.url)}）`;
  const request = o.request || fakeRequest;
  const dir = fs.mkdtempSync(path.join(o.tmp || TEMP, 'natsu-取込𠮷-'));
  const base = { dir, dest: path.join(dir, 'out', fileNameOf(pin.url)), sleep, log, progressMs: 0, userAgent: UA,
    requireHttps: o.requireHttps !== false };
  try {
    const ac = new AbortController();
    try {
      await fetchFile(pin, { ...base, request, signal: ac.signal, onProgress: (p) => { if (p && p.done > cancelAt) ac.abort(); } });
      return ng(name, `${cancelAt} バイトを超えても取り消せず、最後まで取れてしまった`);
    } catch (e) {
      if (!e || e.code !== 'cancelled') return ng(name, `1回目が取り消しでなく ${errText(e)} で終わった`);
    }
    let held = null;
    try { held = JSON.parse(fs.readFileSync(path.join(dir, `${pin.sha256}.json`), 'utf8')).synced; } catch (_) { /* 下で扱う */ }
    if (!(Number.isInteger(held) && held > 0 && held < pin.size)) return ng(name, `取り消した後の記録の長さが ${held}（1〜${pin.size - 1} でない）`);
    const seen = [];
    const r = await fetchFile(pin, { ...base, request: watchRequests(request, seen) });
    const first = seen[0];
    if (!first) return ng(name, '2回目に要求を出していない');
    if (first.range !== `bytes=${held}-`) return ng(name, `2回目の最初の要求の Range が ${first.range}（bytes=${held}- でない）`);
    if (first.status !== 206) return ng(name, `2回目の最初の要求の応答が ${first.status}（206 でない）`);
    const sha = sha256File(r.file);
    if (sha !== pin.sha256) return ng(name, `取り終えたファイルの SHA-256 ${sha} がピンと違う`);
    return ok(name, `${held} バイトで取り消し → 2回目は ${first.range} で 206 → SHA-256 がピンと同じ（要求 ${seen.length} 回）`);
  } catch (e) {
    return ng(name, errText(e));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- --start: 置く
/** キャッシュに取る（SHA-256 の合うものがあれば、fetchFile は要求を出さずにそれを使う）。キャッシュのパスを返す */
async function obtain(pin) {
  const file = fileNameOf(pin.url);
  const r = await fetchFile(pin, { dir: path.join(CACHE, 'download'), dest: path.join(CACHE, file), request: fakeRequest,
    sleep, log, userAgent: UA });
  log(`${r.reused ? 'キャッシュを使う' : '取った'}: ${file}（${pin.size} バイト）`);
  return r.file;
}

/** zip から MANIFEST の files だけを出し、1つずつ大きさと SHA-256 を照らして置く（アプリと同じ）。exe のパスを返す */
async function placeZip(item, zipFile) {
  const buf = fs.readFileSync(zipFile);
  if (sha256Of(buf) !== item.sha256) throw new Error(`${item.id} の zip の SHA-256 がピンと違う`);
  const entries = new Map(listZip(buf).map((e) => [e.name, e]));
  const dir = placeOf(item.dir);
  for (const f of item.files) {
    const e = entries.get(f.name);
    if (!e) throw new Error(`${item.id} の zip に ${f.name} が無い`);
    if (!f.name.startsWith(item.strip)) throw new Error(`${f.name} が ${item.strip} の外`);
    const data = await readEntry(buf, e);
    if (data.length !== f.size || sha256Of(data) !== f.sha256) throw new Error(`${item.id} の ${f.name} の中身がピンと違う`);
    const out = path.join(dir, ...f.name.slice(item.strip.length).split('/'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
  }
  log(`置いた: ${item.id} の ${item.files.length} 個 → ${dir}`);
  return path.join(dir, item.exe);
}

async function placeFile(pin) {
  const out = placeOf(pin.dest);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(await obtain(pin), out);
  if (sha256File(out) !== pin.sha256) throw new Error(`${pin.id} を置いた後の SHA-256 がピンと違う`);
  log(`置いた: ${pin.id} → ${out}`);
  return out;
}

async function placeAll() {
  fs.rmSync(USER_DIR, { recursive: true, force: true });   // 前の回の残りで通らないように
  const w = itemOf('whisper-engine');
  return {
    whisperExe: await placeZip(w, await obtain(w)),
    vad: await placeFile(itemOf('whisper-vad')),
    tiny: await placeFile(SMALL.whisper),
  };
}

// ---------------------------------------------------------------- --start: 起動
function httpCall(port, method, urlPath, { body = null, type = null, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const headers = body ? { 'content-type': type, 'content-length': body.length } : {};
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`${timeoutMs / 1000} 秒で答えが来ない`)));
    req.on('error', reject);
    req.end(body || undefined);
  });
}

function startChild(exe, args, cwd) {
  const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let tail = '';
  let all = '';   // 0.15.1 GV-3: 見分けのために頭から（256KB まで）
  child.stderr.on('data', (b) => { tail = (tail + b.toString('utf8')).slice(-3000); if (all.length < 262144) all += b.toString('utf8'); });
  child.ended = null;
  child.exited = new Promise((resolve) => {
    const end = (r) => { if (!child.ended) { child.ended = r; resolve(r); } };
    child.on('exit', (code, signal) => end({ code, signal }));
    child.on('error', (e) => end({ code: null, error: e }));
  });
  child.tail = () => tail;
  child.all = () => all;
  return child;
}

async function stopChild(label, child) {
  if (!child.ended) child.kill();
  const r = await Promise.race([child.exited, sleep(15000).then(() => null)]);
  log(`${label} 終了: ${r ? `終了コード ${r.code}${r.signal ? `（${r.signal}）` : ''}${r.error ? ` ${errText(r.error)}` : ''}` : '15 秒で止まらない'}`);
  const tail = child.tail().trim();
  log(`${label} の stderr の末尾:${tail ? `\n${tail.split(/\r?\n/).slice(-15).map((s) => `  | ${s}`).join('\n')}` : ' （なし）'}`);
}

/** /health が 200 になるまで待つ。{ ok } か { ok: false, exited } か { ok: false, timeout: true } */
async function waitHealth(port, child, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (child.ended) return { ok: false, exited: child.ended };
    const r = await httpCall(port, 'GET', `${REQ_PATH}/health`, { timeoutMs: 2000 }).catch(() => null);
    if (r && r.status === 200) return { ok: true };
    await sleep(500);
  }
  return { ok: false, timeout: true };
}

const healthText = (h) => (h.exited ? `起動して /health の前に終わった（終了コード ${h.exited.code}${h.exited.error ? ` ${errText(h.exited.error)}` : ''}）` : '/health が 200 にならない');

/** 無音の WAV を /inference へ送る（アプリの起動テストと同じ欄）。200 の JSON で error が無いこと */
// 0.12.0 SP-3b（計画 docs/plans/2026-10-22-120.md の決めたこと 128・確かでないこと 1）: rf に verbose_json を渡すと、答えに文ごとの segments（配列）が
// 来るかを why に書く（来なければアプリは区間を1行に倒す: S5 (a)）。無音なので文の時刻が元の音の時刻か（--vad）は分からない（実機 31 で見る）
async function inference(port, rf = 'json') {
  const b = `----natsu${crypto.randomBytes(8).toString('hex')}`;
  const field = (k, v) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  const body = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="probe.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
    silentWav(2), Buffer.from('\r\n'),
    field('response_format', rf), field('temperature', '0.0'), field('no_context', 'true'), field('language', 'ja'),
    // アプリと同じく verbose_json では言語の確率を頼まない（頼むと 1.9.5 は VAD で声の無い音声で落ちる: R25。CI run 40171656089）
    ...(rf === 'verbose_json' ? [field('no_language_probabilities', 'true')] : []),
    Buffer.from(`--${b}--\r\n`),
  ]);
  const r = await httpCall(port, 'POST', `${REQ_PATH}/inference`, { body, type: `multipart/form-data; boundary=${b}`, timeoutMs: 120000 });
  let data = null;
  try { data = JSON.parse(r.text); } catch (_) { /* 下で扱う */ }
  if (r.status !== 200) return { ok: false, why: `/inference が ${r.status}: ${r.text.slice(0, 200)}` };
  if (!data || typeof data !== 'object') return { ok: false, why: `/inference の返事が JSON でない: ${r.text.slice(0, 200)}` };
  if (data.error) return { ok: false, why: `/inference が error を返した: ${data.error}` };
  const segs = rf === 'verbose_json' ? `・segments ${Array.isArray(data.segments) ? `${data.segments.length} 個（配列）` : 'が無い'}` : '';
  return { ok: true, why: `/inference が 200（文 ${JSON.stringify(String(data.text || '').trim()).slice(0, 60)}${segs}）` };
}

const whisperArgs = (model, vad, port) => ['-m', model, '--host', '127.0.0.1', '--port', String(port), '-t', '2', '-l', 'ja', '-sns',
  '--vad', '--vad-model', vad, '--request-path', REQ_PATH];

// 0.15.1 GV-3・GV-2b（第9版・VR21）: GPU 版の組を、アプリと同じ今の引数で起こす（-ng を足さない）
async function smokeWhisper(p) {
  const name = 'whisper（GPU 版の組・今の引数・相対パス・日本語の作業フォルダ）';
  const port = PORT.whisper;
  const plan = engineSpawnPlan(p.whisperExe, whisperArgs(p.tiny, p.vad, port), { whisper: true });
  if (plan.problem) return ng(name, `engineSpawnPlan が起動を止めた: ${plan.problem}`);
  log(`whisper 起動: ${p.whisperExe} ${plan.args.join(' ')}（作業フォルダ: ${plan.cwd}）`);
  const child = startChild(p.whisperExe, plan.args, plan.cwd);
  const res = { health: '来ない', inference: '来ない' };
  try {
    const h = await waitHealth(port, child, 60000);
    if (!h.ok) return ng(name, healthText(h));
    res.health = '200';
    // 0.22.0 AUDIT A2-1: 道の無い /health は 404（口が合い言葉の道の下だけにある）
    const bare = await httpCall(port, 'GET', '/health', { timeoutMs: 2000 }).catch((e) => ({ status: `誤り ${errText(e)}` }));
    if (bare.status !== 404) return ng(name, `合い言葉の道の無い /health が ${bare.status}（404 でない。--request-path が効いていない）`);
    const inf = await inference(port);   // ここで VAD のモデルが読まれる
    if (!inf.ok) return ng(name, inf.why);
    res.inference = '200';
    const vj = await inference(port, 'verbose_json');   // 0.12.0 SP-3b: 文ごとの時刻の答えの形
    if (!vj.ok) return ng(name, `verbose_json: ${vj.why}`);
    // 0.15.1 GV-3・GV-2b（F165・VR21）: whisper_backend_init_gpu: で始まる行（アプリの記録の1行が読む頭の字）・見分けの答え（none か gpu）・use gpu の値（1）
    const lines = child.all().split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
    const initLine = lines.some((l) => l.startsWith(GPU_LOG_MARKS.using) || l.startsWith(GPU_LOG_MARKS.noGpu) || l.startsWith(GPU_LOG_MARKS.failed));
    const g = gpuLogState(lines);
    const useGpu = ((lines.find((l) => l.includes('use gpu    = ')) || '').match(/use gpu {4}= (\d+)/) || [])[1] || 'なし';
    log(`形の結果: GPU 版の組（今の引数）・見分け ${g.state}・whisper_backend_init_gpu の行 ${initLine ? 'あり' : 'なし'}・use gpu ${useGpu}・/health ${res.health}・無音の /inference ${res.inference}`);
    if (!initLine) return ng(name, '標準エラーに whisper_backend_init_gpu: で始まる行（using・no GPU found・failed to initialize）が無い');
    if (!['none', 'gpu'].includes(g.state)) return ng(name, `見分けが ${g.state}（none か gpu でない）`);
    if (useGpu !== '1') return ng(name, `use gpu の値が ${useGpu}（1 でない）`);
    return ok(name, `/health が 200・${inf.why}・verbose_json: ${vj.why}・見分け ${g.state}・whisper_backend_init_gpu の行あり・use gpu ${useGpu}`);
  } catch (e) {
    return ng(name, errText(e));
  } finally {
    await stopChild('whisper', child);
  }
}

// 0.15.1 GV-3（F165・VR16）: 置いた組の DLL のバイトの中に、見分けの書式の字（mainlib.GPU_LOG_MARKS.formats。計画の G15）がそろっているか
async function smokeGpuMarks(p) {
  const name = '書式の字（GPU_LOG_MARKS）';
  const dir = path.dirname(p.whisperExe);
  const seen = [];
  for (const [dll, fmts] of Object.entries(GPU_LOG_MARKS.formats)) {
    let buf;
    try { buf = fs.readFileSync(path.join(dir, dll)); } catch (e) { return ng(name, `${dll} を読めない ${errText(e)}`); }
    const missing = fmts.filter((f) => !buf.includes(Buffer.from(f, 'latin1')));
    if (missing.length) return ng(name, `${dll} に ${missing.map((f) => JSON.stringify(f)).join('・')} が無い`);
    seen.push(`${dll} ${fmts.length} つ`);
  }
  return ok(name, `${seen.join('・')}の書式の字が DLL の中にある`);
}
// 0.22.3 Task D1（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 5・作ったときの裁定 D0-8）: エンジンの形の行（mainlib.engineShapeOf）が読む書式の字
// （mainlib.ENGINE_SHAPE_MARKS.formats）も、置いた組の DLL の中にそろっているか（上流の書式が変われば、形の行が黙って「分からない」になる）
async function smokeShapeMarks(p) {
  const name = '書式の字（ENGINE_SHAPE_MARKS）';
  const dir = path.dirname(p.whisperExe);
  const seen = [];
  for (const [dll, fmts] of Object.entries(ENGINE_SHAPE_MARKS.formats)) {
    let buf;
    try { buf = fs.readFileSync(path.join(dir, dll)); } catch (e) { return ng(name, `${dll} を読めない ${errText(e)}`); }
    const missing = fmts.filter((f) => !buf.includes(Buffer.from(f, 'latin1')));
    if (missing.length) return ng(name, `${dll} に ${missing.map((f) => JSON.stringify(f)).join('・')} が無い`);
    seen.push(`${dll} ${fmts.length} つ`);
  }
  return ok(name, `${seen.join('・')}の書式の字が DLL の中にある`);
}

// 負の確かめ: 同じ whisper を、-m を英数字以外の絶対パスのままで起動する（アプリの相対化を通さない）。
// 30 秒以内に終わるか、/health が 200 にならないこと。200 になったら、RF1 を試せていない。
// 相対パスの whisper（smokeWhisper）が動かなかったときや、起動そのものができないときは、落ちても
// RF1 のせいとは言えないので NG にする（DLL が無いなど、別の理由で落ちているかもしれない）。
async function smokeWhisperAbsolute(p, relativeOk = true) {
  const name = '負の確かめ（whisper に英数字以外の絶対パス）';
  const plan = engineSpawnPlan(p.whisperExe, whisperArgs(p.tiny, p.vad, PORT.negative), { whisper: true });
  const args = plan.args.map((a, i) => (plan.args[i - 1] === '-m' ? p.tiny : a));
  log(`whisper 起動（負の確かめ）: ${p.whisperExe} ${args.join(' ')}（作業フォルダ: ${plan.cwd}）`);
  const child = startChild(p.whisperExe, args, plan.cwd);
  try {
    const h = await waitHealth(PORT.negative, child, 30000);
    if (h.ok) return ng(name, '/health が 200 になった。RF1 を試せていない（上流が直したか、置き場所が英数字だけ）');
    if (h.exited && h.exited.error) return ng(name, `起動できない ${errText(h.exited.error)}`);
    const seen = h.exited ? `落ちた（終了コード ${h.exited.code}）` : '30 秒の間 /health が 200 にならない';
    if (!relativeOk) return ng(name, `${seen}。ただし相対パスの whisper も動かなかったので、RF1 のせいとは言えない`);
    return ok(name, seen);
  } catch (e) {
    return ng(name, errText(e));
  } finally {
    await stopChild('whisper（負の確かめ）', child);
  }
}

async function start() {
  const rs = [];
  codePages();
  runtimeVersions();
  rs.push(report(await resumeCheck('whisper-vad', 400 * 1024)));
  rs.push(report(await resumeCheck('whisper-engine', 1024 * 1024)));
  let placed = null;
  try {
    placed = await placeAll();
    rs.push(report(ok('置き場所', ROOT)));
  } catch (e) {
    rs.push(report(ng('置き場所', errText(e))));
    return rs;
  }
  rs.push(report(await smokeGpuMarks(placed)));   // 0.15.1 GV-3
  rs.push(report(await smokeShapeMarks(placed)));   // 0.22.3 Task D1
  if (process.platform !== 'win32') {
    rs.push(report(ng('起動', 'エンジンの起動は Windows でだけ試す（ほかの OS では落としたエンジンを実行しない）')));
    return rs;
  }
  const relative = report(await smokeWhisper(placed));
  rs.push(relative);
  rs.push(report(await smokeWhisperAbsolute(placed, relative.ok)));
  return rs;
}

// ---------------------------------------------------------------- --d0（0.22.3 Task D0。計画 docs/plans/2026-12-13-0.22.3.md）
// 書式と段を確かめる（コードの前の準備）。1回の回で、頭が「D0: 」の行を記録に出す:
//   1. 置いた組（whisper.cpp 1.9.5 の Vulkan 版）の DLL と exe のバイトの中の ASCII の字から、計画が挙げた書式の字
//      （装置の行・flash attn・loaded %s backend from・whisper_backend_init_gpu・loading model from・誤りの行）と関わる字
//   2. 日本語の名前のフォルダで whisper-server をアプリと同じ道（engineSpawnPlan）で起こしたときの標準エラーの全部
//      （起こしてからのミリ秒つき。場所などを伏せる）・/health の 200・無音の /inference 1回・段の順
//   3. Windows SDK のヘッダー（processthreadsapi.h・winnt.h）の ProcessPowerThrottling の位置と4つの #define の値（計画の値と照らす）
// どれも OK／NG に数えず、どこで投げても止まらずに終わりの行を書いて 0 で終わる（ci.yml の段も continue-on-error）。
// 計画の Task D0 と Task Q: electron-smoke の 24 でヘッダーの値を毎回照らすのは Task Q（ここは D0 の1回の記録だけ）。
const D0_PLAN = Object.freeze({
  ProcessPowerThrottling: 4,
  PROCESS_POWER_THROTTLING_CURRENT_VERSION: 1,
  PROCESS_POWER_THROTTLING_EXECUTION_SPEED: 0x1,
  PROCESS_SET_INFORMATION: 0x0200,
  PROCESS_QUERY_LIMITED_INFORMATION: 0x1000,
});
// 書式の字の見出しと当て方（上から順に、最初に当たった見出しに数える）。D0_REQUIRED は計画が挙げた物（無ければ「見つからない」と出す）
const D0_FORMATS = Object.freeze([
  ['装置の行', (s) => s.includes('ggml_vulkan: %zu = %s (%s) | uma')],
  ['flash attn', (s) => s.includes('flash attn')],
  ['部品を読んだ行', (s) => s.includes('loaded %s backend from')],
  ['GPU の準備', (s) => s.includes('whisper_backend_init_gpu') || /^%s: (using %s backend|no GPU found|failed to initialize %s backend)/.test(s)],
  ['モデル', (s) => s.includes('loading model from')],
  ['device lost', (s) => /device lost/i.test(s)],
  ['device fault', (s) => /device fault/i.test(s)],
  ['ggml_vulkan: error', (s) => /ggml_vulkan: error/i.test(s)],
  ['waitForFences', (s) => s.includes('waitForFences')],
  ['pinned memory', (s) => /pinned memory/i.test(s)],
  ['ggml_vulkan（ほか）', (s) => s.includes('ggml_vulkan')],
  ['GGML_ASSERT', (s) => s.includes('GGML_ASSERT')],
  ['terminate', (s) => s.includes('terminate called')],
  ['部品の登録', (s) => /register_backend|load_backend|system_info/.test(s)],
  ['use gpu', (s) => s.includes('use gpu')],
  ['VAD', (s) => /speech segments|Including segment|vad_segment_info/.test(s)],
  ['環境の変数', (s) => /^(GGML_VK_|VK_)[A-Z0-9_]{2,60}$/.test(s)],
  ['装置の値', (s) => ['dot2', 'KHR_coopmat', 'NV_coopmat2', 'NV_coopmat2v'].includes(s)],
]);
const D0_REQUIRED = Object.freeze(D0_FORMATS.slice(0, 10).map(([l]) => l));
const D0_CAP = Object.freeze({ perLabel: 120, lines: 4000 });

/** buf の中の 0x20〜0x7E・タブ・LF・CR が min 字以上続く並びを、見つけた順に fn(場所, 字) へ渡す */
function asciiRuns(buf, min, fn) {
  let from = -1;
  const n = buf.length;
  for (let i = 0; i <= n; i++) {
    const b = i < n ? buf[i] : 0;
    const ok = (b >= 0x20 && b <= 0x7e) || b === 0x09 || b === 0x0a || b === 0x0d;
    if (ok) { if (from < 0) from = i; continue; }
    if (from >= 0 && i - from >= min) fn(from, buf.toString('latin1', from, i));
    from = -1;
  }
}

/** バイトの中の書式の字 → { hits: [{ label, off, s }], count: { 見出し: 数 } }。同じ字は1回だけ・見出しごとに D0_CAP.perLabel まで。
 *  ? で始まる字（MSVC の飾った名前。書式ではない）は数えない */
function d0FormatHits(buf) {
  const count = Object.fromEntries(D0_FORMATS.map(([l]) => [l, 0]));
  const seen = new Set();
  const hits = [];
  asciiRuns(buf, 4, (off, s) => {
    if (seen.has(s) || s.startsWith('?')) return;
    const f = D0_FORMATS.find(([, t]) => t(s));
    if (!f) return;
    seen.add(s);
    if (++count[f[0]] <= D0_CAP.perLabel) hits.push({ label: f[0], off, s });
  });
  return { hits, count };
}

/** 標準エラーの塊を、改行が届いたときのミリ秒つきの行にする（UTF-8 を塊の切れ目で割らない・CR を外す） */
function d0Lines() {
  const { StringDecoder } = require('string_decoder');
  const dec = new StringDecoder('utf8');
  const lines = [];
  let rest = '';
  const take = (text, ms) => {
    rest += text;
    let i;
    while ((i = rest.indexOf('\n')) >= 0) {
      lines.push({ ms, text: rest.slice(0, i).replace(/\r$/, '') });
      rest = rest.slice(i + 1);
    }
  };
  return {
    lines,
    push(chunk, ms) { take(dec.write(chunk), ms); },
    end(ms) { take(dec.end(), ms); if (rest) lines.push({ ms, text: rest.replace(/\r$/, '') }); rest = ''; },
  };
}

/** 行 → 段のミリ秒（最初の字・最後の部品・モデル・GPU の準備・装置の行）と、部品 → モデル → GPU の準備 → 準備（readyMs）の順か */
function d0Stages(lines, readyMs) {
  const at = (re) => { const l = lines.find((x) => re.test(x.text)); return l ? l.ms : null; };
  const back = lines.filter((x) => /: loaded \S+ backend from /.test(x.text));
  const s = {
    first: lines.length ? lines[0].ms : null,
    backend: back.length ? back[back.length - 1].ms : null,
    model: at(/: loading model from /),
    gpu: at(/^whisper_backend_init_gpu: /),
    device: at(/^ggml_vulkan: \d+ = /),
  };
  const seq = [s.backend, s.model, s.gpu, readyMs];
  if (seq.some((v) => !Number.isFinite(v))) s.order = '分からない';
  else s.order = seq.every((v, i) => i === 0 || seq[i - 1] <= v) ? 'その順' : '違う';
  return s;
}

/** 伏せる: subs（[元, 置き換え]。上から順に。\ と / の両方の形）と、C:\Users\<名前> の名前 */
function d0Scrub(line, subs) {
  let t = String(line);
  for (const [from, to] of subs) {
    if (!from) continue;
    for (const f of new Set([from, from.replace(/\\/g, '/')])) t = t.split(f).join(to);
  }
  return t.replace(/([A-Za-z]:[\\/]Users[\\/])[^\\/\s'"<]+/gi, '$1<利用者>');
}

/** 注（/* *\/・//）を外した C の字 */
const cNoComments = (text) => String(text).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');

/** typedef enum _<name> { … } <name> の中の member の位置（= の値を数える。値が読めなければ index は null）。enum が無ければ null */
function sdkEnumIndex(text, name, member) {
  const m = new RegExp(`typedef\\s+enum\\s+_${name}\\s*\\{([\\s\\S]*?)\\}\\s*${name}\\b`).exec(cNoComments(text || ''));
  if (!m) return null;
  const pp = [];
  const body = m[1].split('\n').filter((l) => { if (/^\s*#/.test(l)) { pp.push(l.trim()); return false; } return true; }).join('\n');
  const members = [];
  let next = 0;
  for (const part of body.split(',').map((x) => x.trim()).filter(Boolean)) {
    const [nm, expr] = part.split('=').map((x) => x.trim());
    let v = next;
    if (expr !== undefined) v = /^(0x[0-9a-f]+|\d+)$/i.test(expr) ? Number(expr) : null;
    members.push({ name: nm, value: v });
    next = v === null ? null : v + 1;
  }
  const hit = members.find((x) => x.name === member);
  return { index: hit ? hit.value : null, members, pp };
}

/** #define <name> <値> → { raw, value }（括弧と型の印 U・L を外して数にする。数でなければ value は null）。無ければ null */
function sdkDefine(text, name) {
  const m = new RegExp(`^[ \\t]*#[ \\t]*define[ \\t]+${name}[ \\t]+(.+)$`, 'm').exec(text || '');
  if (!m) return null;
  const raw = cNoComments(m[1]).trim();
  const bare = raw.replace(/^\(+|\)+$/g, '').trim().replace(/[uUlL]+$/, '');
  return { raw, value: /^(0x[0-9a-f]+|\d+)$/i.test(bare) ? Number(bare) : null };
}

/** 版の名前（10.0.x.y）を新しい順に。形の違う物は除く */
function sdkPick(names) {
  const key = (v) => v.split('.').map(Number);
  return names.filter((n) => /^\d+(\.\d+){1,3}$/.test(n)).sort((a, b) => {
    const x = key(a); const y = key(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0);
    return 0;
  });
}

/** SDK のヘッダーの字 → 記録の行（頭の「D0: 」は付けない） */
function d0SdkLines({ version, versions, pt, winnt, root }) {
  if (!version) return [`SDK のヘッダー: 読めない（${root} の下に um\\processthreadsapi.h のある版が無い）`];
  const out = [`SDK のヘッダー: 版 ${version}（見つけた版: ${versions.join('・')}。processthreadsapi.h ${pt ? '読めた' : '読めない'}・winnt.h ${winnt ? '読めた' : '読めない'}）`];
  const same = (v, p, show) => `計画 ${show(p)}: ${v === p ? '同じ' : '違う'}`;
  const hex = (v) => `0x${v.toString(16)}`;
  const e = pt ? sdkEnumIndex(pt, 'PROCESS_INFORMATION_CLASS', 'ProcessPowerThrottling') : null;
  if (!e) out.push('ProcessPowerThrottling の PROCESS_INFORMATION_CLASS の中の位置: 読めない（enum が無い）');
  else {
    out.push(`PROCESS_INFORMATION_CLASS: ${e.members.map((x) => `${x.value === null ? '?' : x.value} ${x.name}`).join('・')}`);
    if (e.pp.length) out.push(`PROCESS_INFORMATION_CLASS の中の前処理の行（除いて数えた）: ${e.pp.join('・')}`);
    out.push(e.index === null ? 'ProcessPowerThrottling の PROCESS_INFORMATION_CLASS の中の位置: 読めない（名前が無いか、値が数でない）'
      : `ProcessPowerThrottling の PROCESS_INFORMATION_CLASS の中の位置: ${e.index}（${same(e.index, D0_PLAN.ProcessPowerThrottling, String)}）`);
  }
  for (const name of ['PROCESS_POWER_THROTTLING_CURRENT_VERSION', 'PROCESS_POWER_THROTTLING_EXECUTION_SPEED', 'PROCESS_SET_INFORMATION', 'PROCESS_QUERY_LIMITED_INFORMATION']) {
    const show = name.endsWith('_VERSION') ? String : hex;
    const found = [['processthreadsapi.h', pt], ['winnt.h', winnt]].map(([f, t]) => [f, sdkDefine(t, name)]).find(([, d]) => d);
    if (!found) { out.push(`${name}: 読めない（processthreadsapi.h と winnt.h に #define が無い）`); continue; }
    const [f, d] = found;
    out.push(d.value === null ? `${name}: ${d.raw} → 数でない（${f}。計画 ${show(D0_PLAN[name])}）`
      : `${name}: ${d.raw} → ${show(d.value)}（${f}。${same(d.value, D0_PLAN[name], show)}）`);
  }
  const st = /typedef\s+struct\s+_PROCESS_POWER_THROTTLING_STATE\s*\{([\s\S]*?)\}/.exec(cNoComments(pt || ''));
  out.push(st ? `PROCESS_POWER_THROTTLING_STATE: ${st[1].replace(/\s+/g, ' ').trim()}` : 'PROCESS_POWER_THROTTLING_STATE: 読めない');
  return out;
}

/** SDK のヘッダーを探して読む（投げない） */
function d0SdkRead(root) {
  let versions = [];
  try { versions = sdkPick(fs.readdirSync(root)).filter((v) => fs.existsSync(path.join(root, v, 'um', 'processthreadsapi.h'))); } catch (_) { /* 読めない */ }
  const version = versions[0] || null;
  const rd = (f) => { try { return fs.readFileSync(path.join(root, version, 'um', f), 'latin1'); } catch (_) { return null; } };
  return { root, version, versions, pt: version ? rd('processthreadsapi.h') : null, winnt: version ? rd('winnt.h') : null };
}

/** 1. 置いた組の DLL と exe の中の書式の字 */
function d0Formats(dir, D) {
  const files = fs.readdirSync(dir).filter((f) => /\.(dll|exe)$/i.test(f)).sort();
  const total = Object.fromEntries(D0_FORMATS.map(([l]) => [l, 0]));
  for (const f of files) {
    const r = d0FormatHits(fs.readFileSync(path.join(dir, f)));
    for (const h of r.hits) D(`書式 ${f} +0x${h.off.toString(16)} [${h.label}] ${JSON.stringify(h.s)}`);
    for (const [l, n] of Object.entries(r.count)) {
      total[l] += n;
      if (n > D0_CAP.perLabel) D(`書式 ${f} [${l}] ほかに ${n - D0_CAP.perLabel} 個（出していない）`);
    }
  }
  D(`書式の数（${files.length} 個のファイル）: ${Object.entries(total).map(([l, n]) => `${l} ${n}`).join('・')}`);
  const miss = D0_REQUIRED.filter((l) => !total[l]);
  D(`計画が挙げた書式で見つからない物: ${miss.length ? miss.join('・') : 'なし'}`);
}

/** 2. 日本語の名前のフォルダで起こした標準エラーの全部（起こしてからのミリ秒つき）・/health・無音の /inference 1回 */
async function d0Stderr(p, D) {
  const port = PORT.d0;
  const plan = engineSpawnPlan(p.whisperExe, whisperArgs(p.tiny, p.vad, port), { whisper: true });
  if (plan.problem) { D('起こせない（engineSpawnPlan が止めた）'); return; }
  let user = '';
  try { user = os.userInfo().username; } catch (_) { /* 無ければ伏せない */ }
  const subs = [[USER_DIR, '<置き場所>'], [TEMP, '<TEMP>'], [REQ_PATH, '<道>'], [user, '<利用者>'], [process.env.COMPUTERNAME || '', '<PC>']]
    .filter(([f]) => f && f.length >= 3);
  const sc = (s) => d0Scrub(s, subs);
  D(`起こす: ${path.basename(p.whisperExe)} ${sc(plan.args.join(' '))}（作業フォルダ: ${sc(plan.cwd)}・日本語の字 ${/[^\x00-\x7f]/.test(plan.cwd) ? 'あり' : 'なし'}）`);
  const envNames = Object.keys(process.env).filter((k) => /^(GGML_|VK_)/i.test(k));
  D(`環境の変数（GGML_・VK_ で始まる名前）: ${envNames.length ? envNames.join('・') : 'なし'}`);
  D('注: この作業機には GPU が無い見込みなので、GPU の道の行（装置の行・using Vulkan・device lost など）は出ない見込み。出た行をそのまま記す');
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const acc = d0Lines();
  const marks = [];
  const child = spawn(p.whisperExe, plan.args, { cwd: plan.cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', (b) => acc.push(b, ms()));
  let ended = null;
  const exited = new Promise((resolve) => {
    child.on('exit', (code, signal) => { ended = ended || { code, signal, ms: ms() }; resolve(ended); });
    child.on('error', (e) => { ended = ended || { code: null, error: errText(e), ms: ms() }; resolve(ended); });
  });
  try {
    const until = Date.now() + 90000;
    let ready = false;
    while (!ready && !ended && Date.now() < until) {
      const r = await httpCall(port, 'GET', `${REQ_PATH}/health`, { timeoutMs: 2000 }).catch(() => null);
      if (r && r.status === 200) { ready = true; marks.push({ ms: ms(), text: '/health 200（準備）' }); } else await sleep(100);
    }
    if (!ready) marks.push({ ms: ms(), text: ended ? '/health の前に終わった' : '/health が 90 秒で 200 にならない' });
    else {
      marks.push({ ms: ms(), text: '無音の /inference を送る' });
      const inf = await inference(port).catch((e) => ({ ok: false, why: errText(e) }));
      marks.push({ ms: ms(), text: `無音の /inference の答え: ${inf.ok ? 'OK' : 'NG'} ${sc(inf.why)}` });
    }
  } finally {
    if (!ended) { marks.push({ ms: ms(), text: '止める' }); child.kill(); }
    const r = await Promise.race([exited, sleep(15000).then(() => null)]);
    marks.push({ ms: ms(), text: r ? `終わった（終了コード ${r.code}${r.signal ? `・${r.signal}` : ''}${r.error ? `・${r.error}` : ''}）` : '15 秒で止まらない' });
    acc.end(ms());
  }
  const all = [...acc.lines.map((l) => ({ ...l, kind: 'line' })), ...marks.map((m) => ({ ...m, kind: 'mark' }))]
    .sort((a, b) => a.ms - b.ms || (a.kind === b.kind ? 0 : a.kind === 'line' ? -1 : 1));
  let n = 0;
  for (const x of all) {
    if (x.kind === 'mark') { D(`---- +${x.ms}ms ${x.text} ----`); continue; }
    if (++n <= D0_CAP.lines) D(`標準エラー +${x.ms}ms ${sc(x.text)}`);
  }
  if (n > D0_CAP.lines) D(`標準エラー: ほかに ${n - D0_CAP.lines} 行（出していない）`);
  const readyMark = marks.find((m) => m.text.startsWith('/health 200'));
  const s = d0Stages(acc.lines, readyMark ? readyMark.ms : null);
  const v = (x) => (x === null ? 'なし' : `+${x}ms`);
  D(`標準エラーの行: ${acc.lines.length}`);
  D(`段: 最初の字 ${v(s.first)}・部品（最後の loaded … backend from）${v(s.backend)}・モデル ${v(s.model)}・GPU の準備 ${v(s.gpu)}・準備（/health 200）${v(readyMark ? readyMark.ms : null)}`);
  D(`段の順（部品 → モデル → GPU の準備 → 準備）: ${s.order}`);
  D(`装置の行（ggml_vulkan: <番号> = …。DEBUG の段）: ${s.device === null ? 'なし' : `あり（${v(s.device)}）`}`);
  D(`ggml_vulkan: で始まる行: ${acc.lines.filter((l) => l.text.startsWith('ggml_vulkan:')).length}`);
  const heads = new Map();
  for (const l of acc.lines) {
    const h = (/^([A-Za-z_][A-Za-z0-9_]*):/.exec(l.text) || [])[1] || (l.text.trim() ? '（頭に名前: が無い）' : '（空の行）');
    heads.set(h, (heads.get(h) || 0) + 1);
  }
  D(`行の頭の数: ${[...heads].map(([h, c]) => `${h} ${c}`).join('・')}`);
}

/** D0 の全部。o はテスト用（log・place・platform・sdkRoot）。どこで投げても止まらず 0 を返す */
async function d0(o = {}) {
  const say = o.log || log;
  const D = (s) => say(`D0: ${s}`);
  const part = async (title, fn) => {
    D(`==== ${title} ====`);
    try { await fn(); } catch (e) { D(`${title}: 止まった（${errText(e)}）。この段は OK／NG に数えない`); }
  };
  let placed = null;
  D('0.22.3 Task D0: 書式と段を確かめる記録（OK／NG に数えない。終了コードはいつも 0）');
  await part('0. 置く（--start と同じ道。キャッシュがあれば使う）', async () => {
    placed = await (o.place || placeAll)();
    D(`置いた: ${path.basename(placed.whisperExe)} ほか（日本語の名前のフォルダ）`);
  });
  await part('1. 書式の字（置いた組の DLL と exe の中の ASCII の字）', async () => {
    if (!placed) { D('置けなかったので読めない'); return; }
    d0Formats(path.dirname(placed.whisperExe), D);
  });
  await part('2. 標準エラーの全部（日本語の名前のフォルダで起こす。起こしてからのミリ秒）', async () => {
    if ((o.platform || process.platform) !== 'win32') { D('エンジンを起こすのは Windows でだけ'); return; }
    if (!placed) { D('置けなかったので起こさない'); return; }
    await d0Stderr(placed, D);
  });
  await part('3. Windows SDK のヘッダー（processthreadsapi.h・winnt.h）', async () => {
    const root = o.sdkRoot || path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Kits', '10', 'Include');
    for (const l of d0SdkLines(d0SdkRead(root))) D(l);
  });
  D('終わり（この段は OK／NG に数えない。終了コード 0）');
  return 0;
}

// ---------------------------------------------------------------- 入口
async function main(argv) {
  const mode = argv[0];
  let rs;
  if (mode === '--d0') return d0();
  if (mode === '--pins') rs = await pins();
  else if (mode === '--start') rs = await start();
  else { log('使い方: node tools/engine-smoke.js --pins | --start | --d0'); return 2; }
  const bad = rs.filter((r) => !r.ok).length;
  log(`結果: OK ${rs.length - bad} 件 / NG ${bad} 件`);
  return bad ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    log(`NG 止まった: ${(e && e.stack) || e}`);
    process.exitCode = 1;
  }).finally(() => {
    // 残ったつなぎ（keep-alive）で終わりが延びないように。unref なので、ほかに何も無ければ待たない
    setTimeout(() => process.exit(process.exitCode), 10000).unref();
  });
}

module.exports = { checkPin, resumeCheck, watchRequests, placeZip, smokeWhisper, smokeWhisperAbsolute, smokeGpuMarks, smokeShapeMarks, SMALL, PORT, main,
  // 0.22.3 Task D0
  d0, asciiRuns, d0FormatHits, d0Lines, d0Stages, d0Scrub, sdkEnumIndex, sdkDefine, sdkPick, d0SdkLines, D0_REQUIRED, D0_PLAN };
