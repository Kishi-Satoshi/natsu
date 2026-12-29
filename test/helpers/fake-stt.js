'use strict';
// 127.0.0.1 の偽の文字起こしの送り先（OpenAI と同じ形の口。第1c回 Task A-2）。外へはつながない。
//   POST {base}/audio/transcriptions … multipart（file・model・language・prompt・response_format・temperature）
//   GET  {base}/models               … Authorization が鍵と同じなら 200、無いか違えば 401（届くかの確かめは鍵を付けないので 401 = 届く）
//   GET  /anthropic                  … 404（第1c回 B-3 の、Anthropic へ届くかの確かめ用）
// base は http://127.0.0.1:<port>/openai/v1。
// 答え方（mode。どれも文字起こしの要求だけに効く。GET …/models はいつも鍵の有無で 200／401）:
//   text       … 200 {"text": "<text>区間<n>"}（n は文字起こしの要求の通し番号。同じ文が続くと main が区間を消すので毎回違う文）
//   401        … 401
//   429        … 最初の times 回だけ 429 と retry-after、その後は文
//   429-long   … いつも 429 と retry-after: 3600（1日の上限）
//   500 / 400  … その状態
//                （error400 を渡せば、その値をそのまま答えの本文にする。文字なら JSON にしない。2026-12-23 モデルの交換）
//   403 / 413  … その状態（鍵の権限が無い・大きすぎる。計画の外の分け方を守る試験用）
//   400-prompt … prompt の欄があれば 400、無ければ文（ヒントがトークンの上限を越えた場合: F15）
//   drop       … 返事をせずに切る
//   drop-first … 最初の文字起こしの要求だけ切る
//   slow       … 1.5 秒待ってから文
//   badjson    … 200 のまま JSON でない返事
//   quota      … 429 と insufficient_quota（残高が無い。retry-after は付けない。第1d回 W-4 で足した: 中継はこれを 503 quota にする）
//   empty      … 200 {"text": ""}（音はあるのに文字が無い。第1d回 A-5 で足した）
//   parrot     … 0.9.1 Q-2: 認識ヒントの繰り返し（作り話）。受けた prompt を「 」で切った部品の、1つ目（文例）→ 2つ目（言葉の並び）→ 2つ目の最初の語
//                の順に、文字起こしの要求の通し番号でくり返す（利用者の 0.8.0 の記録の形）
//   fixA・fixB … 0.9.1 Q-2: いつも同じ文（A・B。7 字以上の、ヒントに無い作り話）
//   tagged     … 0.12.0 SP-3a: textOf(WAV) の答えの文（null なら text と同じ）。2つの流れの場面で区間ごとの文を決める（mainrun の --two-streams）
// 0.12.0 SP-3a: 受けた文字起こしの要求に wavMs（WAV の中身の長さ）と leadMs（頭の無音の長さ。|標本| が 100 より小さい頭の長さ）を足した
// 2026-12-23 モデルの交換（計画 docs/plans/2026-12-23-stt-model.md）: 資料に合わせ、model が gpt-transcribe で始まるのに language の欄が来たら、mode に
// 関わらず 400（languages を使う。error.param に language）。response_format が json でなくても 400。欄の名前の重なりは fieldOrder で見える
// setMode(mode) … 答え方を途中で替える（第1d回 A-5。区間ごとに中継の後ろの答えを替える場面: mainrun の --relay-seq）。今の答え方は変えない
// models（第1b回の続き Lane F-e。GET …/models の答え方。鍵が合うときだけ効く。鍵が違えばいつも 401 invalid_api_key）:
//   ok         … 200 の一覧（既定）
//   no-scope   … 401 と OpenAI の制限付きの鍵の文（「Missing scopes: api.model.read」。code は null）
//   quota      … 429 と insufficient_quota（残高が無い）
//   rate       … 429 と rate_limit_exceeded（ただの上限）
//   plain401   … 401 で error の無い本文
// どの答え方でも、鍵が違えば（文字起こしの要求も）401。受けた要求は requests に
// { method, path, authOk, fields, fileName, fileType, wavOk } で覚える（鍵そのものは覚えない）。
// authOk は「Authorization が Bearer <鍵> で、ほかの見出しに鍵が無い」。

const http = require('http');

// fake-whisper.js の wavOk と同じ（16kHz・モノラル・16bit の PCM の頭）
const wavOk = (b) => Boolean(b && b.length >= 44 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE'
  && b.toString('ascii', 12, 16) === 'fmt ' && b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1
  && b.readUInt32LE(24) === 16000 && b.readUInt16LE(34) === 16 && b.toString('ascii', 36, 40) === 'data'
  && b.readUInt32LE(40) > 0 && b.readUInt32LE(40) <= b.length - 44);

// multipart の本文から、名前の付いた欄（文字）と file（中身・名前・型）を取り出す
function parseForm(buf, type) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type || '');
  const out = { fields: {}, file: null, fileName: '', fileType: '' };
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
      if (filename !== undefined) {
        out.file = body; out.fileName = filename;
        out.fileType = ((/^content-type:\s*(.+)$/im.exec(head) || [])[1] || '').trim();
      } else if (name) out.fields[name] = body.toString('utf8');
    }
    i = next;
  }
  return out;
}

// 0.9.4 S-6: multipart の欄の名前の並び（流す道でも今と同じ並びかを見る）
function fieldOrder(buf) {
  return [...buf.toString('latin1').matchAll(/Content-Disposition: form-data; name="([^"]*)"/g)].map((m) => m[1]);
}

const pcmInfo = (b) => {
  if (!wavOk(b)) return { wavMs: 0, leadMs: 0 };
  const n = Math.floor(Math.min(b.readUInt32LE(40), b.length - 44) / 2);
  let lead = 0;
  while (lead < n && Math.abs(b.readInt16LE(44 + lead * 2)) < 100) lead++;
  return { wavMs: Math.round(n / 16), leadMs: Math.round(lead / 16) };
};
function startFakeStt({ mode = 'text', key = 'gsk_test_0123', text = '本日の議題は進捗の確認です。', times = 1, retryAfter = '1', models = 'ok', textOf = null, error400 = { error: { message: 'bad request' } } } = {}) {
  const requests = [];
  const timers = new Set();
  let n = 0;
  const json = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...extra });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  let receivedBytes = 0;   // 0.9.4 S-6: 文字起こしの要求の本文を受けたバイト数（届いたそばから数える）
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => { chunks.push(d); receivedBytes += d.length; });
    req.on('end', () => {
      const p = new URL(req.url, 'http://127.0.0.1').pathname;
      const auth = String(req.headers.authorization || '');
      const keyElsewhere = Object.entries(req.headers).some(([k, v]) => k !== 'authorization' && String(v).includes(key));
      const authOk = auth === `Bearer ${key}` && !keyElsewhere;
      const isStt = req.method === 'POST' && p === '/openai/v1/audio/transcriptions';
      const form = isStt ? parseForm(Buffer.concat(chunks), req.headers['content-type']) : { fields: {}, file: null, fileName: '', fileType: '' };
      requests.push({ method: req.method, path: p, authOk, fields: form.fields, fileName: form.fileName, fileType: form.fileType, wavOk: wavOk(form.file),
        fileSha: form.file ? require('crypto').createHash('sha256').update(form.file).digest('hex') : '', fieldOrder: fieldOrder(Buffer.concat(chunks)),
        ...(isStt ? pcmInfo(form.file) : {}) });

      if (req.method === 'GET' && p === '/openai/v1/models') {
        if (!authOk) json(res, 401, { error: { message: 'Invalid API Key', type: 'invalid_request_error', code: 'invalid_api_key' } });
        else if (models === 'no-scope') {
          json(res, 401, { error: { message: 'You have insufficient permissions for this operation. Missing scopes: api.model.read. Check that you have the correct role in your organization (Reader, Writer, Owner) and project (Member, Owner), and if you\'re using a restricted API key, that it has the necessary scopes.', type: 'invalid_request_error', param: null, code: null } });
        } else if (models === 'quota') {
          json(res, 429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', param: null, code: 'insufficient_quota' } });
        } else if (models === 'rate') json(res, 429, { error: { message: 'Rate limit reached', type: 'requests', code: 'rate_limit_exceeded' } });
        else if (models === 'plain401') json(res, 401, { data: [] });
        else json(res, 200, { object: 'list', data: [{ id: 'whisper-large-v3', object: 'model' }] });
        return;
      }
      if (req.method === 'GET' && p === '/anthropic') { res.writeHead(404); res.end(); return; }
      if (!isStt) { res.writeHead(404); res.end(); return; }

      n += 1;
      const reply = () => json(res, 200, { text: `${text}区間${n}` });
      if (!authOk || mode === '401') { json(res, 401, { error: { message: 'Invalid API Key', code: 'invalid_api_key' } }); return; }
      if (/^gpt-transcribe/.test(form.fields.model || '')) {
        const bad = 'language' in form.fields ? 'language' : form.fields.response_format !== 'json' ? 'response_format' : '';
        if (bad) { json(res, 400, { error: { message: `Unsupported parameter: ${bad}`, type: 'invalid_request_error', param: bad, code: 'unsupported_parameter' } }); return; }
      }
      if (mode === 'drop' || (mode === 'drop-first' && n === 1)) { req.socket.destroy(); return; }
      if (mode === '429' && n <= times) { json(res, 429, { error: { message: 'Rate limit reached' } }, { 'retry-after': String(retryAfter) }); return; }
      if (mode === 'quota') {
        json(res, 429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', param: null, code: 'insufficient_quota' } });
        return;
      }
      if (mode === '429-long') { json(res, 429, { error: { message: 'Rate limit reached (per day)' } }, { 'retry-after': '3600' }); return; }
      if (mode === '500') { json(res, 500, { error: { message: 'internal' } }); return; }
      if (mode === '403' || mode === '413') { json(res, Number(mode), { error: { message: mode === '403' ? 'forbidden' : 'too large' } }); return; }
      if (mode === '400' || (mode === '400-prompt' && 'prompt' in form.fields)) { json(res, 400, error400); return; }
      if (mode === 'badjson') { json(res, 200, '<html>not json</html>'); return; }
      if (mode === 'empty') { json(res, 200, { text: '' }); return; }
      if (mode === 'parrot') {
        const parts = String(form.fields.prompt || '').split(' ').filter(Boolean);
        const terms = parts[1] || parts[0] || '';
        const k = (n - 1) % 3;
        json(res, 200, { text: k === 0 ? (parts[0] || '') : k === 1 ? terms : terms.split('、')[0].replace(/。$/, '') });
        return;
      }
      if (mode === 'tagged') {
        const own = typeof textOf === 'function' ? textOf(form.file) : null;
        const answer = typeof own === 'string' ? own : `${text}区間${n}`;
        requests[requests.length - 1].answer = answer;   // 0.12.0 SP-3a: どの区間の要求か（認識ヒントが同じ流れの文かを見る）
        json(res, 200, { text: answer });
        return;
      }
      if (mode === 'fixA' || mode === 'fixB') { json(res, 200, { text: mode === 'fixA' ? 'ご視聴ありがとうございました。' : 'チャンネル登録をお願いします。' }); return; }
      if (mode === 'slow') { later(1500, () => { if (!res.destroyed && !res.writableEnded) reply(); }); return; }
      reply();
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const origin = `http://127.0.0.1:${port}`;
      resolve({
        base: `${origin}/openai/v1`,
        url: (path) => `${origin}${path}`,
        requests,
        setMode: (m) => { mode = String(m); },
        received: () => receivedBytes,   // 0.9.4 S-6
        close: () => new Promise((r) => {
          for (const t of timers) clearTimeout(t);
          timers.clear();
          server.close(() => r());
          server.closeAllConnections();
        }),
      });
    });
  });
}

module.exports = { startFakeStt, parseForm, wavOk };
