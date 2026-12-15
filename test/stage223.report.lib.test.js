/*
 * stage223.report.lib.test.js — 0.22.3 Task BR-2（計画 docs/plans/2026-12-14-private-report.md の R2・R5・R7・RL-1〜RL-7）
 * ［バグを報告する］の純粋な関数: reportReason・diagExportParts・reportParts・reportFit・reportPayload・reportToast と、許した記録の頭「バグの報告」。
 * 見本の名前・場所・PC の名前・メールの形は作った物（実在の人・会社ではない）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/mainlib');

const MAIL = ['taro.y', 'example.invalid'].join('@');   // 見本のメールの形（字面に書かない: test/repo.test.js の公開の見張り）
const NOW = new Date('2026-12-14T01:31:05.000Z');
const DAY = 86400000;
const ln = (ago, body) => `[${new Date(NOW.getTime() - ago).toISOString()}] ${body}`;
const NAMES = ['TaroYamada', 'Taro Yamada', 'DESK-QZ81'];
const SET = { localThreads: 4, segmentSec: 30, useVad: true, vadModelPath: '', suppressNst: true, language: 'ja', engineIdleMin: 10, localPort: 8990,
  localServerExe: '', localModelPath: '', engineNoThrottle: true, accountEmail: MAIL, dictionary: ['Alpha Project', 'Bravo'] };
const opts = (o) => ({ statusText: '状態の1行目\n状態の2行目', settings: SET, logTail: '', now: NOW, tzMin: 540, names: NAMES, dictionary: SET.dictionary,
  sinceVersion: '0.22.3', maxDays: 7, maxLines: 2000, ...o });
const LAUNCH = ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）');
const logOf = (n, body = (i) => `文字起こしの速さ: 行 ${i}`) => [LAUNCH, ...Array.from({ length: n }, (_, i) => ln(DAY - (i + 1) * 1000, body(i)))].join('\n');
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const LIM = L.REPORT_LIMITS;
// 部分 → 記録の行（見出しの行のほか）。1 つ目は見出し「== 記録（1/n。新しい方から）==」より後
const rowsOf = (part) => { const a = part.split('\n'); const i = a.findIndex((x) => /^== 記録（\d\/\d。新しい方から）==$/.test(x)); return a.slice(i + 1); };
// 部分を古い順につないだ記録の行（2 つ目から古い。部分の中は古い → 新しい）
const chrono = (parts) => [...parts].reverse().flatMap(rowsOf);

// ---------------------------------------------------------------- RL-1 reportReason
test('RL-1: reportReason は最後のエンジンの誤り → 帯の符号 → ローカル AI の取り込みの誤り → none の順の最初の物。形の違う値は次へ', () => {
  const v = (o) => ({ lastEngineErr: null, band: '', ai: { state: 'ready' }, ...o });
  for (const k of ['boot', 'crash', 'late', 'stall']) assert.strictEqual(L.reportReason(v({ lastEngineErr: { kind: k, at: 1 }, band: 'stall', ai: { state: 'error', code: 'sha' } })), `engine-${k}`);
  assert.strictEqual(L.reportReason(v({ lastEngineErr: { kind: 'odd' }, band: 'no-login', ai: { state: 'error', code: 'sha' } })), 'no-login');
  assert.strictEqual(L.reportReason(v({ band: 'Bad Code', ai: { state: 'error', code: 'sha' } })), 'ai-sha');
  assert.strictEqual(L.reportReason(v({ band: 'x'.repeat(33), ai: { state: 'error', code: 'net' } })), 'ai-net', '32 字を越える帯は次へ');
  assert.strictEqual(L.reportReason(v({ ai: { state: 'error', code: 'C:\\x' } })), 'none');
  assert.strictEqual(L.reportReason(v({ ai: { state: 'error', code: 'a'.repeat(30) } })), 'none', 'ai- を足して 32 字を越える');
  assert.strictEqual(L.reportReason(v({ ai: { state: 'downloading', code: 'sha' } })), 'none', '止まっていない取り込みは理由にしない');
  for (const x of [null, undefined, 'x', [], {}]) assert.strictEqual(L.reportReason(x), 'none');
  for (const r of ['engine-boot', 'no-login', 'ai-sha', 'none']) assert.ok(L.REPORT_RE.reason.test(r), r);
});

// ---------------------------------------------------------------- RL-7 diagExportParts と diagExportText
test('RL-7: diagExportText の字は diagExportParts から作っても1バイトも同じ（頭・記録・終わりに分けて返す。頭の2行目は Task G2 の D10 の字）', () => {
  const o = opts({ logTail: logOf(5) + `\n${ln(DAY - 9000, '会議タイプ: 採用=1on1')}` });
  const p = L.diagExportParts(o);
  const t = L.diagExportText(o);
  assert.strictEqual(t.text, [...p.head, p.logHead, ...p.rows, ...p.tail].join('\r\n'));
  assert.deepStrictEqual([t.lines, t.other, t.dropped], [p.lines, p.other, p.dropped]);
  assert.deepStrictEqual([p.lines, p.other, p.rows.length], [6, 1, 6]);
  assert.ok(p.head[0].startsWith('NaTsu の診断（書き出した日時 2026-12-14 10:31 +09:00）'), p.head[0]);
  // 0.22.3 Task G2（計画の D10・裁定 G2-R3）で意図して足した: 頭の2行目は「状態」とだけ言う（無くなった［状態をコピー］の名前を出さない。報告の 1 つ目の部分にも入る字）
  assert.ok(p.head[1].startsWith('この PC の中で作りました。入れたのは、状態・文字起こしに関わる設定の値・') && !p.head.join('\n').includes('状態をコピー'), p.head[1]);
  assert.ok(p.logHead.startsWith('== 記録（NaTsu 0.22.3 からの'), p.logHead);
  assert.ok(p.tail[1].startsWith('== 終わり（記録の行 6・ほかの行 1（入れていない）'), p.tail[1]);
  // 0.22.3 で決めた字（DG-8 の終わりの行）のまま
  assert.ok(t.text.endsWith('== 終わり（記録の行 6・ほかの行 1（入れていない）・伏せ直しで落とした行 0・0.22.3 より前の版の行は入れていない） ==\r\n'));
});

// ---------------------------------------------------------------- RL-2 reportParts
test('RL-2: reportParts は LF にそろえ、1 つ目に頭といちばん新しい行、2 つ目から古い行を新しい方から（部分の中は古い → 新しい）。どれも 58,000 バイトまで・8 つまで', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => `[2026-12-14T00:00:00.000Z] 文字起こしの速さ: 行 ${String(i).padStart(4, '0')} ${'あ'.repeat(20)}`);
  const head = '== 数 ==\r\n\r\nNaTsu の診断\r\n== 状態 ==\r\n状態の1行目';
  const r = L.reportParts({ head, rows }, LIM);
  assert.ok(r.parts.length >= 2 && r.parts.length <= 8, `${r.parts.length}`);
  assert.strictEqual(r.used, 3000);
  assert.ok(r.parts[0].startsWith('== 数 ==\n\nNaTsu の診断\n== 状態 ==\n状態の1行目\n== 記録（1/'), r.parts[0].slice(0, 80));
  r.parts.forEach((p, i) => {
    assert.ok(!p.includes('\r'), `${i + 1}: CR が残った`);
    assert.ok(bytes(p) <= 58000, `${i + 1}: ${bytes(p)} バイト`);
    assert.ok(bytes(JSON.stringify(p)) <= LIM.bodyBytes - LIM.bodyReserve, `${i + 1}: JSON にすると ${bytes(JSON.stringify(p))} バイト`);
    if (i > 0) assert.ok(p.startsWith(`== 記録（${i + 1}/${r.parts.length}。新しい方から）==\n`), p.slice(0, 40));
  });
  // 1 つ目の部分の最後の行がいちばん新しい行・つなぐと元の並び
  assert.ok(r.parts[0].endsWith(rows[2999]));
  assert.deepStrictEqual(chrono(r.parts), rows);
  // 1 つ目の部分は頭の後に入るだけ詰める（2 つ目の古い行を足すと越える）
  const first = r.parts[0];
  const older = rowsOf(r.parts[1]).slice(-1)[0];
  assert.ok(bytes(`${first}\n${older}`) > 58000 || bytes(JSON.stringify(`${first}\n${older}`)) > LIM.bodyBytes - LIM.bodyReserve, '1 つ目にまだ入る');
  // 空の記録は1つ
  const e = L.reportParts({ head: 'h', rows: [] }, LIM);
  assert.deepStrictEqual(e, { parts: ['h\n== 記録（1/1。新しい方から）=='], used: 0 });
});

test('RL-2: CR・CRLF・制御の字・対になっていないサロゲートは LF と U+FFFD にそろえる（タブは残す）。中継の照らしと同じ字だけになる', () => {
  const rows = ['a\r\nb', 'c\rd', `e\u0000f\u0007g\u001bh\u007fi\u0085j\tk`, 'l\ud800m', 'n\udc00o', '𠮷野家'];
  const r = L.reportParts({ head: 'H\r\nI', rows }, LIM);
  assert.strictEqual(r.parts.length, 1);
  assert.strictEqual(r.parts[0], 'H\nI\n== 記録（1/1。新しい方から）==\na\nb\nc\nd\ne\ufffdf\ufffdg\ufffdh\ufffdi\ufffdj\tk\nl\ufffdm\nn\ufffdo\n𠮷野家');
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\u007f-\u009f]/.test(r.parts[0]));
});

test('RL-2: 1 行が 1 つの部分を越えるときは符号位置の切れ目で切り（サロゲートの対を割らない）、バイトと JSON の大きさで数える', () => {
  const big = '𠮷'.repeat(20000);   // 4 バイト × 20,000 = 80,000 バイト
  const r = L.reportParts({ head: 'h', rows: ['古い', big, '新しい'] }, LIM);
  for (const p of r.parts) {
    assert.ok(bytes(p) <= 58000, `${bytes(p)}`);
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/.test(p), 'サロゲートの対を割った');
  }
  assert.strictEqual(chrono(r.parts).join(''), `古い${big}新しい`);
  assert.strictEqual(r.used, 3);
  // JSON にすると 2 倍になる字（「"」と「\」と LF とタブ）も、本文全体の上限の内に切る
  const q = L.reportParts({ head: 'h', rows: ['"\\\t'.repeat(30000)] }, LIM);
  for (const p of q.parts) assert.ok(bytes(JSON.stringify(p)) <= LIM.bodyBytes - LIM.bodyReserve, `${bytes(JSON.stringify(p))}`);
  assert.strictEqual(chrono(q.parts).join(''), '"\\\t'.repeat(30000));
});

// ---------------------------------------------------------------- RL-3 reportFit
test('RL-3: reportFit は 8 つに収まらない診断で古い行からバイトで落とし、落とした数を頭の行に出す。同じ入力から同じ答え', () => {
  const o = opts({ logTail: logOf(1999, (i) => `文字起こしの速さ: 行 ${String(i).padStart(4, '0')} ${'𠮷'.repeat(70)}`) });   // 2,000 行 × 約 330 バイト ≒ 660 KB
  const dp = L.diagExportParts(o);
  assert.strictEqual(dp.rows.length, 2000);
  const f = L.reportFit(dp);
  assert.strictEqual(f.parts.length, 8);
  assert.ok(f.trimmed > 0 && f.lines + f.trimmed === 2000, `${f.lines} + ${f.trimmed}`);
  assert.strictEqual(f.other, dp.other);
  // 落としたのは古い方（つなぐと元の新しい方の行）
  assert.deepStrictEqual(chrono(f.parts), dp.rows.slice(f.trimmed));
  // 頭の行（1 つ目の部分の 1 行目）に数
  const top = f.parts[0].split('\n')[0];
  assert.strictEqual(top, `== 数（記録の行 ${f.lines}・大きさで落とした古い行 ${f.trimmed}・ほかの行 ${dp.other}（入れていない）・伏せ直しで落とした行 ${dp.dropped}・0.22.3 より前の版の行は入れていない） ==`);
  assert.ok(f.parts[0].includes('\n== 状態 ==\n状態の1行目\n状態の2行目\n'), '状態が 1 つ目に無い');
  assert.ok(f.parts[0].includes('\n== 設定（文字起こしに関わるものだけ） ==\n'), '設定が 1 つ目に無い');
  assert.ok(f.parts[0].includes(`\n${dp.logHead}\n`), '記録の見出しが 1 つ目に無い');
  for (const p of f.parts) assert.ok(bytes(p) <= 58000 && bytes(JSON.stringify(p)) <= LIM.bodyBytes - LIM.bodyReserve);
  assert.deepStrictEqual(L.reportFit(L.diagExportParts(o)), f);
  // maxLines を半分にする形でない（入るだけ入れる: 8 つ目まで詰まっている）
  assert.ok(f.lines > 1000, `${f.lines}`);
  // 収まる診断は落とさない
  const s = L.reportFit(L.diagExportParts(opts({ logTail: logOf(9) })));
  assert.deepStrictEqual([s.parts.length, s.lines, s.trimmed], [1, 10, 0]);
  assert.ok(s.parts[0].startsWith('== 数（記録の行 10・大きさで落とした古い行 0・ほかの行 0（入れていない）・伏せ直しで落とした行 0・'));
});

// ---------------------------------------------------------------- RL-4 reportPayload
test('RL-4: reportPayload は 1 回目と 2 回目からの欄がちょうど中継の約束の形・メールの欄が無い・正規表現に合わなければ null', () => {
  const id = 'ab'.repeat(16);
  const a = L.reportPayload({ id, ver: '0.22.3', build: 'abc1234', reason: 'engine-crash', lines: 812, other: 3, n: 3, part: 'p1', email: MAIL });
  assert.deepStrictEqual(a, { v: 1, id, ver: '0.22.3', build: 'abc1234', reason: 'engine-crash', lines: 812, other: 3, n: 3, part: 'p1' });
  assert.deepStrictEqual(Object.keys(a).sort(), ['build', 'id', 'lines', 'n', 'other', 'part', 'reason', 'v', 'ver']);
  const b = L.reportPayload({ id, issue: 123, k: 2, n: 3, part: 'p2', email: MAIL });
  assert.deepStrictEqual(b, { v: 1, id, issue: 123, k: 2, n: 3, part: 'p2' });
  assert.ok(!JSON.stringify([a, b]).includes(MAIL));
  assert.deepStrictEqual(L.reportPayload({ id, ver: '0.22.3', build: '', reason: 'none', lines: 0, other: 0, n: 1, part: 'x' }).build, '');
  const bad = [
    { id: 'AB'.repeat(16) }, { id: 'ab'.repeat(15) }, { ver: '0.22' }, { ver: '0.22.3-beta' }, { build: 'abc123' }, { build: 'ABC1234' }, { reason: 'Engine' }, { reason: '-x' },
    { lines: -1 }, { lines: 1.5 }, { other: 1000001 }, { n: 0 }, { n: 9 }, { part: '' }, { part: 'a'.repeat(58001) },
  ];
  for (const x of bad) assert.strictEqual(L.reportPayload({ id, ver: '0.22.3', build: '', reason: 'none', lines: 0, other: 0, n: 1, part: 'x', ...x }), null, JSON.stringify(x).slice(0, 60));
  for (const x of [{ issue: 0 }, { issue: 1e9 + 1 }, { k: 1 }, { k: 4 }, { n: 9, k: 9 }]) assert.strictEqual(L.reportPayload({ id, issue: 1, k: 2, n: 3, part: 'x', ...x }), null, JSON.stringify(x));
  // 本文全体が中継の上限の内（いちばん大きい部分でも）
  const big = L.reportParts({ head: 'h', rows: ['"'.repeat(80000)] }, LIM).parts[0];
  assert.ok(bytes(JSON.stringify(L.reportPayload({ id, ver: '9999.9999.9999', build: 'abcdef0', reason: 'a'.repeat(32), lines: 1000000, other: 1000000, n: 8, part: big }))) <= LIM.bodyBytes);
  // 形の正規表現は中継と同じ字（RC-3 は中継の REPORT_FIELDS と照らす）
  assert.deepStrictEqual(Object.keys(L.REPORT_RE).sort(), ['build', 'id', 'reason', 'ver']);
});

// ---------------------------------------------------------------- RL-5 reportToast
test('RL-5: reportToast の字（送れた・一部だけ・送れずファイル・ファイルにも書けない・30 秒の内の二度目）。ファイルは名前だけ・送れた字は 150 字以下', () => {
  const name = 'natsu-diag-20261214-103105.txt';
  const sent = L.reportToast('sent', { issue: 123, lines: 812 });
  assert.strictEqual(sent, 'バグの報告を送りました（受付 #123）。送ったのは、NaTsu の版と今の状態・文字起こしに関わる設定・直近 7 日の文字起こしとエンジンの記録（812 行。場所と名前は伏せました）と、ログインしているメールアドレスです。議事録の題名と中身は送っていません。');
  assert.ok(sent.length <= 150 && L.reportToast('sent', { issue: 1000000000, lines: 2000 }).length <= 150);
  assert.strictEqual(L.reportToast('partial', { issue: 123, k: 2, n: 3, name }),
    'バグの報告の一部（2/3）だけ送れました（受付 #123）。残りのために、ダウンロードのフォルダに natsu-diag-20261214-103105.txt も書き出しました。開いたフォルダのそのファイルを担当に送ってください。');
  assert.strictEqual(L.reportToast('partial', { issue: 123, k: 1, n: 3, name: 'C:\\Users\\x\\a.txt' }),
    'バグの報告の一部（1/3）だけ送れました（受付 #123）。残りのために、ダウンロードのフォルダにもファイルを書き出しました。開いたフォルダのそのファイルを担当に送ってください。');
  assert.strictEqual(L.reportToast('partial-nofile', { issue: 123, k: 2, n: 3, code: 'nodir' }), 'バグの報告の一部（2/3）だけ送れました（受付 #123）。残りをファイルにも書き出せませんでした（nodir）。');
  const why = { login: 'ログインしていません', offline: 'インターネットにつながっていません', denied: 'このメールアドレスでは使えません', 'daily-cap': '今日の報告の回数の上限です',
    busy: '前の報告をまだ送っています', net: '中継につながりません', timeout: '中継につながりません', server: '中継が受け付けませんでした', 'gh-auth': '中継が受け付けませんでした',
    'not-ready': '中継が受け付けませんでした', mismatch: '中継が受け付けませんでした', 'C:\\x': '中継が受け付けませんでした' };
  for (const [code, w] of Object.entries(why)) {
    assert.strictEqual(L.reportToast('file', { why: code, name }), `バグの報告を送れませんでした（${w}）。代わりに、ダウンロードのフォルダに ${name} を書き出しました。開いたフォルダのそのファイルを担当に送ってください。`, code);
  }
  assert.strictEqual(L.reportToast('file', { why: 'login', name: '..\\x.txt' }), 'バグの報告を送れませんでした（ログインしていません）。代わりに、ダウンロードのフォルダに書き出しました。開いたフォルダのファイルを担当に送ってください。');
  assert.strictEqual(L.reportToast('nofile', { why: 'offline', code: 'write' }), 'バグの報告を送れず、ファイルにも書き出せませんでした（インターネットにつながっていません・write）。');
  assert.strictEqual(L.reportToast('nofile', { why: 'offline', code: 'C:\\x' }), 'バグの報告を送れず、ファイルにも書き出せませんでした（インターネットにつながっていません・write）。');
  assert.strictEqual(L.reportToast('again', { issue: 123 }), 'さっき送りました（受付 #123）。');
  for (const k of ['sent', 'partial', 'partial-nofile', 'file', 'nofile', 'again']) {
    const t = L.reportToast(k, { issue: 7, lines: 1, k: 1, n: 2, name, why: 'net', code: 'nodir' });
    assert.ok(!/\\|[A-Za-z]:|\/[A-Za-z]/.test(t) && !t.includes('Users'), `${k}: 場所が出た: ${t}`);
  }
});

// ---------------------------------------------------------------- RL-6 漏らさない
test('RL-6: 題名・本文・場所・名前・メール・辞書の語・ほかの記録の行を混ぜた記録から作った全部の部分に、どれも無い', () => {
  const secret = ['議事録の題名 Zed 計画', '本日の議題は秘密の文です'];
  const lines = [LAUNCH];
  for (let i = 0; i < 1800; i++) {
    lines.push(ln(DAY - i * 1000 - 100, `区間 s${i}（音声 30 秒）: ${MAIL} alpha project と BRAVO を TaroYamada が DESK-QZ81 で C:\\Users\\Taro Yamada\\議事録.wav`));
    lines.push(ln(DAY - i * 1000 - 200, `会議タイプ: 採用=1on1 ${secret[0]}`));
    lines.push(ln(DAY - i * 1000 - 300, `要約: ${secret[1]}`));
    lines.push(ln(DAY - i * 1000 - 400, `文字起こしエンジン 起動: C:\\Users\\TaroYamada\\AppData\\Local\\natsu\\w.exe ${'あ'.repeat(100)}`));
  }
  lines.push(ln(1000, 'バグの報告を送れなかった（net）'));
  const dp = L.diagExportParts(opts({ logTail: lines.join('\n') }));
  const f = L.reportFit(dp);
  assert.ok(f.parts.length === 8 && f.trimmed > 0, `${f.parts.length} ${f.trimmed}`);
  const all = f.parts.join('\n');
  for (const s of ['taro.y', 'example.invalid', 'alpha', 'Alpha', 'BRAVO', 'TaroYamada', 'Taro', 'Yamada', 'DESK-QZ81', 'C:\\', 'AppData', '議事録.wav', 'Zed', '秘密', '会議タイプ', '要約:', '1on1']) {
    assert.ok(!all.includes(s), `「${s}」が出た`);
  }
  // 新しい記録の頭「バグの報告」は許した行（次の報告で、前に送れたかが分かる: R7）
  assert.ok(f.parts[0].endsWith('バグの報告を送れなかった（net）'), f.parts[0].slice(-80));
});

test('R7・FM-9: 「バグの報告」は診断の許した行の頭（送った・一部だけ・送れなかった の行）。自由な字は無いのでそのまま入る', () => {
  for (const b of ['バグの報告を送った（受付 #123・分けた数 3・記録の行 812）', 'バグの報告の一部だけ送った（受付 #123・2/3）', 'バグの報告を送れなかった（daily-cap）']) {
    assert.ok(L.diagHeadOk(b), b);
    assert.strictEqual(L.diagFreeTail(b), b);
  }
  assert.ok(L.DIAG_LOG_HEADS.heads.includes('バグの報告'));
  assert.ok(!L.diagHeadOk('バグ: x'));
});
