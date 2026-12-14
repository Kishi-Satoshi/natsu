'use strict';
// 偽の whisper-server。main.js が spawn する実行ファイルの代わりに、node で起動される
// （mainrun.js が child_process.spawn を差し替える）。/health は 200、/inference は FAKE_MODE で答える。
//   text          … いつも文を返す（改行を挟む。main 側で 1 行にまとめるかを見る）
//   empty         … ヒント付きは {"text":""}、ヒントなしは "[BLANK_AUDIO]"（どちらも main では空になる）
//   prompt-empty  … ヒント（prompt）付きなら {"text":""}、無ければ文（kotoba-whisper に長いヒントを渡したとき。0.1.1）
//   mixed         … 大きい区間（80KB 超）は空、小さい区間は文（一部だけ空の議事録）
//   err200        … 200 のまま {"error": …}（古い whisper-server が WAV を読めないとき）
//   probe500      … 起動テストの試し（probe.wav）にだけ 500。ほかは文
//   probe-badjson … 起動テストの試しにだけ JSON でない返事
//   probe-drop    … 起動テストの試しにだけ、返事をせずに接続を切る
//   slow          … 区間の返事を 1.5 秒遅らせる（文字起こしの最中に起動テストを押した場面）
//   slow-prompt-empty … ヒント付きの区間は 1.5 秒待ってから {"text":""}、ヒントなしは文（返事を待つ間に議事録を破棄する場面）
//   big-prompt-empty  … 大きい区間（80KB 超）だけ、ヒント付きなら {"text":""}。ほかは文（雑音の 1 区間だけヒントで空になる場面）
//   drop-first    … 区間（起動テストの試しでない）の最初の要求だけ、受け取った後で返事をせずに接続を切る。2 回目からは文
//                   （CI run 39183232615: 起動テストの直後、区間の要求が使い回しの接続の上で切れた）
//   drop-all      … 区間の要求は毎回、受け取った後で返事をせずに接続を切る
//   0.9.4 S-2:
//   hang          … 区間の要求には答えない（main の時間切れで切られるまで。接続が閉じられたら FAKE_LOG に closed を書く）
//   hang-first    … 区間の最初の要求だけ答えない（FAKE_HANG_N があればその数まで。FAKE_LOG の隣の印のファイルで数える: 起こし直した次のプロセスは答える）。
//                   0.18.1 PF-4: FAKE_HANG_MIN_BYTES があれば、その大きさ以上の WAV の要求だけを数えて答えない
//   err500        … 区間の要求に 500 {"error":"boom"}（エンジンが答えた誤り）
//   refuse        … 区間の要求を受けたら口を閉じ、その接続も切る（次からは ECONNREFUSED。エンジンが止まった）
//   delay         … 0.9.4 S-4: 区間の答えを FAKE_DELAY_MS ミリ秒遅らせる（遅い PC）。0.18.1 PF-3: FAKE_DELAY_SEQ（「100,400,400」のような ms の並び）が
//                   あれば、このプロセスの k 番目の区間の答えを k 番目の ms だけ遅らせる（尽きたら最後の ms。速さの数が 3 つ目で遅いになる会議）
// 0.9.4 S-4: FAKE_START_MS があれば、その分だけ口を開くのを遅らせる（エンジンの起動・モデルの読み込みに時間がかかる）
// どの場面でも、WAV の頭（RIFF/WAVE、16kHz・モノラル・16bit）が壊れていれば 200 のまま {"error"} を返す
// （本物の 1.7.6・1.8.0 と同じ）。受けた要求は FAKE_LOG に 1 行ずつ書く。
// 0.12.0 SP-3a: FAKE_TAG_FILE（JSON の文の並び）があり、WAV の末尾の3つの標本が [3, -3, 番号] なら、その番号の文を返す（mainrun の --two-streams）
// 0.12.0 SP-3b: response_format が verbose_json なら、文（「。」で切る）ごとに区間の長さを等分した start・end（秒）の segments を付ける。
//   FAKE_SENTENCES=none は segments を付けない（古いエンジン）・drift は最後の end を 3 秒ずらす（音声より長い）・early は文の時刻を音声の終わりの
//   5 秒前までに詰める（最後が無音の区間。点検の直し I1）。要求の行に rf=<response_format> を足した
//   要求の行の nlp= は no_language_probabilities の欄（verbose_json で無いと、本物の 1.9.5 は VAD で声の無い音声で落ちる: R25）
// 0.12.0 SP-3a: 要求の行の最後に busy=<そのとき答えていない区間の要求の数（この要求を含む）>（2つの流れの会議で PC へ同時に送らないかを見る）
// 0.15.1 GV-2（計画 docs/plans/2026-11-04-151.md・D126）: GPU 版の組の型。-ng が無いときは FAKE_GPU で、口を開く前に標準エラーへ
//   本物の whisper.cpp と同じ書式の行（計画の G15）を出す: gpu（装置の行と using の行）・none（no GPU found）・init-failed（using と失敗の行）・
//   lost-after:<n>（gpu と同じ行を出し、n 番目の区間の要求の途中で終了コード 9 で落ちる。GV-2b で、落ちるのは FAKE_LOG ごとに1回だけにした）・exit-before-ready（口を開く前に終了コード 5 で落ちる）。
//   0.15.1 GV-2b（第9版）: gpu-devices:<n>（装置の行を n 行出してから gpu と同じ行）を足し、-ng の形の型（FAKE_NG・FAKE_NG_OK_FILE・FAKE_NG_START_MS・
//   文の C）を外した（NaTsu は -ng を足さない）。-ng があるときは本物と同じく use gpu    = 0 の行だけを出す。
//   要求の行の後に served ng=<-ng で起きたか> #<この子の中の番号> の行を足す（-ng で起こしていないかを見る）
// 0.22.0 AUDIT A4-8: FAKE_ERR_FIRST があれば、区間の最初の要求（このプロセスの served の1番）だけ 500 {"error":"boom"}（答え方は FAKE_MODE のまま）
// 0.22.0 AUDIT A2-1（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）: 本物の whisper-server（v1.9.5 の server.cpp）と同じく、--request-path <道> が
//   あれば口（/health・/inference・/load）はその道の下だけで、ほかの道は 404。道の外に来た要求は FAKE_LOG に outside <方法> の行を書く（NaTsu が合い言葉の
//   無い要求を送っていないかを見る）。lost-after で落ちるときは、本物が使い方を出すときと同じく --request-path の今の値を含む行を標準エラーへ出す
//   （NaTsu が標準エラーの末尾を engine.log に写すときに合い言葉を伏せるかを見る）
// 0.22.3 Task D2（計画 docs/plans/2026-12-13-0.22.3.md の Task D2・D3 のテスト）:
//   FAKE_STDERR_FILE … このファイルの行を、起きてすぐ標準エラーへ出す（GPU の行より前）。'#exit' の行より後ろの行は、lost-after で落ちる直前に出す
//                      （合い言葉の道の行の前）。消す字の決まりの見本（場所・名前・日本語の文・印だけの行）を混ぜる場面が使う
//   FAKE_STAGE_MS    … 「部品,モデル,GPU の準備」のミリ秒（例 30,60,90）。その時に本物の 1.9.5 と同じ形の段の行（Task D0 の記録）を出す。
//                      口を開く時は今どおり FAKE_START_MS（段の後に口を開く・口を開かない場面）
// 0.22.3 最初の数秒（計画 docs/plans/2026-12-14-private-report.md の Task FT-2 のテスト）:
//   FAKE_HEALTH=404       … /health を持たない古い組（/health に 404。NaTsu は答えたことで準備ができたとする）
//   FAKE_START_FIRST_MS   … FAKE_LOG ごとに最初に起きたプロセスだけ、口を開くのをこの分遅らせる（起こし直した次のプロセスは FAKE_START_MS のまま）

const http = require('http');
const fs = require('fs');

const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]);
const mode = process.env.FAKE_MODE || 'text';
const reqPathAt = args.indexOf('--request-path');
const reqPath = reqPathAt >= 0 ? String(args[reqPathAt + 1] || '') : '';
const log = process.env.FAKE_LOG;
const note = (line) => { if (log) { try { fs.appendFileSync(log, `${line}\n`); } catch (_) { /* 片付けの後 */ } } };
note(`spawn ${JSON.stringify(args)}`);
const ng = args.includes('-ng');
const gpuMode = ng ? '' : (process.env.FAKE_GPU || '');
const lostAfter = /^lost-after:(\d+)$/.exec(gpuMode);
const devices = /^gpu-devices:(\d+)$/.exec(gpuMode);
{
  const devLine = (i) => `ggml_vulkan: ${i} = ${i === 0 ? 'Intel(R) Iris(R) Xe Graphics (Intel Corporation)' : `Test Virtual GPU ${i} (Test Driver)`} | uma: 1 | fp16: 1 | bf16: 0 | warp size: 32 | shared memory: 32768 | int dot: 1 | matrix cores: none`;
  const DEV = ['ggml_vulkan: Found 1 Vulkan devices:', devLine(0)];
  const USING = 'whisper_backend_init_gpu: using Vulkan0 backend';
  const lines = devices ? [`ggml_vulkan: Found ${devices[1]} Vulkan devices:`, ...Array.from({ length: Number(devices[1]) }, (_, i) => devLine(i)), 'whisper_init_with_params_no_state: use gpu    = 1', USING]
    : gpuMode === 'gpu' || lostAfter ? [...DEV, 'whisper_init_with_params_no_state: use gpu    = 1', USING]
      : gpuMode === 'none' ? ['whisper_init_with_params_no_state: use gpu    = 1', 'whisper_backend_init_gpu: no GPU found']
        : gpuMode === 'init-failed' ? [...DEV, USING, 'whisper_backend_init_gpu: failed to initialize Vulkan0 backend']
          : ng ? ['whisper_init_with_params_no_state: use gpu    = 0'] : [];
  if (lines.length) process.stderr.write(`${lines.join('\r\n')}\r\n`);
  if (gpuMode === 'exit-before-ready') setTimeout(() => process.exit(5), 30);
}
// 0.22.3 Task D2: FAKE_STDERR_FILE の頭の行（起きてすぐ）と、落ちる直前の行（'#exit' の後ろ）
const stderrFile = (() => {
  if (!process.env.FAKE_STDERR_FILE) return { head: [], exit: [] };
  const all = fs.readFileSync(process.env.FAKE_STDERR_FILE, 'utf8').split(/\r?\n/);
  const cut = all.indexOf('#exit');
  return { head: (cut < 0 ? all : all.slice(0, cut)).filter((l) => l !== ''), exit: cut < 0 ? [] : all.slice(cut + 1).filter((l) => l !== '') };
})();
if (stderrFile.head.length) process.stderr.write(`${stderrFile.head.join('\r\n')}\r\n`);
if (process.env.FAKE_STAGE_MS) {
  const [b, m, g] = String(process.env.FAKE_STAGE_MS).split(',').map(Number);
  const model = args[args.indexOf('-m') + 1] || '';
  setTimeout(() => process.stderr.write(`load_backend: loaded CPU backend from ${process.cwd()}${require('path').sep}ggml-cpu-alderlake.dll\r\n`), b);
  setTimeout(() => process.stderr.write(`whisper_init_from_file_with_params_no_state: loading model from '${model}'\r\nwhisper_init_with_params_no_state: flash attn = 1\r\n`), m);
  setTimeout(() => process.stderr.write('whisper_backend_init_gpu: device 0: CPU (type: 0)\r\nwhisper_backend_init_gpu: no GPU found\r\n'), g);
}
let served = 0;

// 起動した側（mainrun）が居なくなったら自分も終わる（孤児として残り続けない）
const parent = process.ppid;
setInterval(() => { try { process.kill(parent, 0); } catch (_) { process.exit(0); } }, 500).unref();

// multipart の本文から、名前の付いた欄（文字）と file の中身（バイト列）を取り出す
function parseForm(buf, type) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type || '');
  const out = { fields: {}, file: null, filename: '' };
  if (!m) return out;
  const sep = Buffer.from(`--${m[1] || m[2]}`);
  let i = buf.indexOf(sep);
  while (i >= 0) {
    const next = buf.indexOf(sep, i + sep.length);
    if (next < 0) break;
    const part = buf.subarray(i + sep.length + 2, next - 2);   // 区切りの後の CRLF と、次の区切りの前の CRLF を除く
    const h = part.indexOf('\r\n\r\n');
    if (h >= 0) {
      const head = part.subarray(0, h).toString('utf8');
      const body = part.subarray(h + 4);
      const name = (/name="([^"]*)"/.exec(head) || [])[1];
      const filename = (/filename="([^"]*)"/.exec(head) || [])[1];
      if (filename !== undefined) { out.file = body; out.filename = filename; } else if (name) out.fields[name] = body.toString('utf8');
    }
    i = next;
  }
  return out;
}

const wavOk = (b) => Boolean(b && b.length >= 44 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE'
  && b.toString('ascii', 12, 16) === 'fmt ' && b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1
  && b.readUInt32LE(24) === 16000 && b.readUInt16LE(34) === 16 && b.toString('ascii', 36, 40) === 'data'
  && b.readUInt32LE(40) > 0 && b.readUInt32LE(40) <= b.length - 44);

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

let n = 0;
let dropped = false;
let busy = 0;   // 0.12.0 SP-3a: 答えていない区間の要求の数
const server = http.createServer((req, res) => {
  // 0.22.0 AUDIT A2-1: 道の外の要求は 404（本物と同じ）。NaTsu が送っていないかを見るために記録に残す
  const url = req.url.startsWith(`${reqPath}/`) ? req.url.slice(reqPath.length) : null;
  if (url === null) { note(`outside ${req.method}`); res.writeHead(404); res.end(); return; }
  if (url === '/health') { if (process.env.FAKE_HEALTH === '404') { res.writeHead(404); res.end(); return; } json(res, 200, { status: 'ok' }); return; }
  if (url !== '/inference') { res.writeHead(404); res.end(); return; }
  const chunks = [];
  req.on('data', (d) => chunks.push(d));
  req.on('end', () => {
    n++;
    const body = Buffer.concat(chunks);
    const form = parseForm(body, req.headers['content-type']);
    const hasPrompt = 'prompt' in form.fields;
    const isProbe = form.filename === 'probe.wav';
    const okWav = wavOk(form.file);
    if (!isProbe) { busy++; res.on('close', () => { busy--; }); }
    note(`inference #${n} bytes=${body.length} prompt=${hasPrompt} probe=${isProbe} lang=${form.fields.language || ''} carry=${form.fields.carry_initial_prompt || ''} nc=${form.fields.no_context || ''} wav=${okWav} busy=${busy} nlp=${form.fields.no_language_probabilities || ''} rf=${form.fields.response_format || ''}`);
    if (!isProbe) note(`served ng=${ng} #${++served}`);
    // 0.15.1 GV-2b: 落ちるのは会議ごとに1回だけ（FAKE_LOG の隣の印のファイル。起こし直した次のプロセスは落ちない: 今のエンジンが1回落ちた形）
    if (lostAfter && !isProbe && served === Number(lostAfter[1]) && !(log && fs.existsSync(`${log}.lost`))) {
      if (log) fs.writeFileSync(`${log}.lost`, '1');
      if (stderrFile.exit.length) fs.writeSync(2, `${stderrFile.exit.join('\r\n')}\r\n`);   // 0.22.3 Task D2
      if (reqPath) fs.writeSync(2, `  --request-path PATH,                   [${reqPath}] Request path for all requests\r\n`);
      process.exit(9);
      return;
    }
    if (!okWav) { json(res, 200, { error: 'failed to read audio data' }); return; }
    if (isProbe && mode === 'probe500') { json(res, 500, { error: 'boom' }); return; }
    if (isProbe && mode === 'probe-badjson') { json(res, 200, 'not json'); return; }
    if (isProbe && mode === 'probe-drop') { req.socket.destroy(); return; }
    if (!isProbe && (mode === 'drop-all' || (mode === 'drop-first' && !dropped))) { dropped = true; req.socket.destroy(); return; }
    const hungMark = `${log || ''}.hung`;
    const hung = () => { try { return Number(fs.readFileSync(hungMark, 'utf8')) || 0; } catch (_) { return 0; } };
    // 0.18.1 PF-4: FAKE_HANG_MIN_BYTES があれば、hang-first はその大きさ以上の WAV の要求だけを数えて答えない（3 秒の区間だけが時間切れになる会議）
    const hangSized = !process.env.FAKE_HANG_MIN_BYTES || form.file.length >= Number(process.env.FAKE_HANG_MIN_BYTES);
    if (!isProbe && (mode === 'hang' || (mode === 'hang-first' && log && hangSized && hung() < (Number(process.env.FAKE_HANG_N) || 1)))) {
      if (mode === 'hang-first') fs.writeFileSync(hungMark, String(hung() + 1));
      req.socket.on('close', () => note(`closed #${n}`));
      return;
    }
    if (!isProbe && mode === 'err500') { json(res, 500, { error: 'boom' }); return; }
    // 0.22.0 AUDIT A4-8: FAKE_ERR_FIRST があれば、どの答え方でも区間の最初の要求だけ 500（失敗して音声を残した区間を［もう一度］で送り直す場面）
    if (!isProbe && process.env.FAKE_ERR_FIRST && served === 1) { json(res, 500, { error: 'boom' }); return; }
    if (!isProbe && mode === 'refuse') { server.close(); req.socket.destroy(); return; }
    if (mode === 'err200') { json(res, 200, { error: 'failed to read audio data' }); return; }
    if (mode === 'empty') { json(res, 200, { text: hasPrompt ? '' : ' [BLANK_AUDIO]\n' }); return; }
    if (mode === 'prompt-empty' && hasPrompt) { json(res, 200, { text: '' }); return; }
    if (mode === 'mixed' && !isProbe && form.file.length > 80000) { json(res, 200, { text: '' }); return; }
    if (mode === 'big-prompt-empty' && hasPrompt && form.file.length > 80000) { json(res, 200, { text: '' }); return; }
    if (mode === 'slow-prompt-empty' && hasPrompt && !isProbe) { setTimeout(() => json(res, 200, { text: '' }), 1500); return; }
    const tagged = (() => {
      const f = form.file;
      if (!process.env.FAKE_TAG_FILE || !f || f.length < 50) return null;
      const k = Math.floor((f.length - 44) / 2);
      const at = (i) => f.readInt16LE(44 + (k - i) * 2);
      if (at(3) !== 3 || at(2) !== -3) return null;
      // mainrun は書いてから名前を替える（R31）。それでも読めなければ（Windows の替えの途中など）少し待って読み直す
      for (let i = 0; i < 20; i++) {
        try { const list = JSON.parse(fs.readFileSync(process.env.FAKE_TAG_FILE, 'utf8')); if (typeof list[at(1)] === 'string') return list[at(1)]; } catch (_) { /* 読み直す */ }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
      return null;
    })();
    const answerText = tagged !== null ? tagged : process.env.FAKE_TEXT ? `${process.env.FAKE_TEXT}区間${n}` : ` 本日の議題は\n進捗の確認です。区間${n}\n`;
    const sentencesOf = (text) => {
      const pieces = String(text).split(/(?<=。)/).filter((x) => x.trim());
      const all = okWav ? Math.floor((form.file.length - 44) / 2) / 16000 : 0;
      // 点検の直し I1: early は最後の文が音声の終わりの 5 秒前に終わる（最後が無音の区間。音声が 10 秒より長いときだけ）
      const sec = process.env.FAKE_SENTENCES === 'early' && all > 10 ? all - 5 : all;
      const segs = pieces.map((x, i) => ({ id: i, start: Math.round((i * sec / pieces.length) * 1000) / 1000, end: Math.round(((i + 1) * sec / pieces.length) * 1000) / 1000, text: x }));
      if (segs.length && process.env.FAKE_SENTENCES === 'drift') segs[segs.length - 1].end += 3;
      return segs;
    };
    const reply = () => json(res, 200, form.fields.response_format === 'verbose_json' && process.env.FAKE_SENTENCES !== 'none'
      ? { text: answerText, segments: sentencesOf(answerText) } : { text: answerText });
    if (mode === 'slow' && !isProbe) setTimeout(reply, 1500);
    else if (mode === 'delay' && !isProbe) {
      const seq = String(process.env.FAKE_DELAY_SEQ || '').split(',').filter(Boolean).map(Number);
      setTimeout(reply, seq.length ? seq[Math.min(served, seq.length) - 1] : Number(process.env.FAKE_DELAY_MS) || 0);
    }
    else reply();
  });
}).on('error', (e) => {
  // ポートが塞がっていたなど。黙って落ちると原因が分からないので、記録に残して終わる
  note(`listen error ${e.code || e.message}`);
  process.exit(3);
});
// 0.22.3 最初の数秒: FAKE_START_FIRST_MS は FAKE_LOG の隣の印のファイルで、最初のプロセスだけに効かせる
const firstStart = (() => {
  if (!process.env.FAKE_START_FIRST_MS || !log) return null;
  try { fs.writeFileSync(`${log}.first`, '1', { flag: 'wx' }); return Number(process.env.FAKE_START_FIRST_MS) || 0; } catch (_) { return null; }
})();
if (gpuMode !== 'exit-before-ready') setTimeout(() => server.listen(port, '127.0.0.1'), firstStart !== null ? firstStart : Number(process.env.FAKE_START_MS) || 0);
