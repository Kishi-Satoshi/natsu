/*
 * stage223.export.test.js — 0.22.3 Task D5（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 12・AQ2213-12・「［診断を書き出す］の中身」・「Task D4・D5 のテスト」）
 * DG-8 diagExportText（版の区切り・7 日・2,000 行・設定の許した欄・伏せ直し・頭の字・辞書の語）・DG-8b 許した行の頭と自由な字を切る・
 * DG-8c ソースの照らし（許した頭で自由な字を書く engineLog が、どれも自由な字を切る形に入る）・DG-E1〜DG-E3 main の場面（--downloads）・DG-E4 画面。
 * 見本の名前・場所・PC の名前・メールの形は作った物（実在の人・会社ではない）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const SCENE = { timeout: sceneTimeout(60000) };
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;

const MAIL = ['taro.y', 'example.invalid'].join('@');   // 見本のメールの形（字面に書かない: test/repo.test.js の公開の見張り）
const NOW = new Date('2026-12-13T01:31:05.000Z');
const DAY = 86400000;
const at = (ago) => new Date(NOW.getTime() - ago).toISOString();
const ln = (ago, body) => `[${at(ago)}] ${body}`;
const NAMES = ['TaroYamada', 'Taro Yamada', 'DESK-QZ81', 'desk-qz81.corp'];
const SET = {
  localThreads: 4, segmentSec: 30, useVad: true, vadModelPath: '', suppressNst: true, language: 'ja', engineIdleMin: 10, localPort: 8990,
  localServerExe: '', localModelPath: '', engineNoThrottle: true,
  accountEmail: MAIL, dictionary: ['Alpha Project', 'Bravo'], micId: 'mic-TaroYamada', claudeExe: 'C:\\Users\\TaroYamada\\claude.exe', codexExe: 'C:\\x\\codex.exe',
};
const opts = (o) => ({ statusText: '状態の1行目\n状態の2行目', settings: SET, logTail: '', now: NOW, tzMin: 540, names: NAMES, dictionary: SET.dictionary,
  sinceVersion: '0.22.3', maxDays: 7, maxLines: 2000, ...o });
const exp = (o) => L.diagExportText(opts(o));
const logOf = (r) => { const t = r.text; const a = t.indexOf('\r\n== 記録'); const b = t.indexOf('\r\n== 終わり'); return t.slice(t.indexOf('\r\n', a + 2) + 2, b).split('\r\n').filter(Boolean); };

// ---------------------------------------------------------------- DG-8 diagExportText
test('DG-8: 版の区切り。前の版の行・最初の「起動:」の行より前・0.22.3 の後に前の版で起動した間・その起動の前 29 秒の行は入らない。31 秒前の 0.22.3 の行と 0.22.10 は入る', () => {
  const log = [
    '2.000Z] 切れ端の行（頭が無い）',
    ln(10 * DAY, '文字起こしの速さ: 最初の起動の前'),
    ln(6 * DAY, '起動: NaTsu 0.22.1・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(6 * DAY - 1000, '文字起こしエンジン 起動: C:\\Users\\TaroYamada\\whisper-server.exe 古い版の行'),
    ln(5 * DAY, '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(5 * DAY - 1000, '文字起こしの速さ: 0.22.3 の行'),
    ln(4 * DAY + 31000, '文字起こしの速さ: 0.22.3 の終わりの行（31 秒前）'),
    ln(4 * DAY + 29000, '文字起こしの速さ: 0.22.2 の起動の頭（29 秒前）'),
    ln(4 * DAY, '起動: NaTsu 0.22.2・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(4 * DAY - 1000, '文字起こしの速さ: 0.22.2 の間'),
    ln(3 * DAY, '起動: NaTsu 0.22.10・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(3 * DAY - 1000, '電源: スリープに入った'),
    ln(2 * DAY, '起動: NaTsu 0.21.9・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(2 * DAY - 1000, '文字起こしの速さ: 0.21.9 の間'),
    ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）'),
    ln(DAY - 1000, '文字起こしの速さ: もう一度 0.22.3'),
  ].join('\n');
  const r = exp({ logTail: log });
  const out = logOf(r).map((l) => l.replace(/^\[[^\]]+\] /, ''));
  assert.deepStrictEqual(out, [
    '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）', '文字起こしの速さ: 0.22.3 の行', '文字起こしの速さ: 0.22.3 の終わりの行（31 秒前）',
    '起動: NaTsu 0.22.10・ふつうの起動（サインイン時の自動起動: 切）', '電源: スリープに入った',
    '起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）', '文字起こしの速さ: もう一度 0.22.3',
  ]);
  assert.strictEqual(r.lines, 7);
  assert.ok(!r.text.includes('TaroYamada') && !r.text.includes('古い版の行') && !r.text.includes('0.22.2 の') && !r.text.includes('0.21.9 の間') && !r.text.includes('最初の起動の前'));
  // 記録の行は時刻つきのまま（UTF-8・改行は CRLF・BOM なし）
  assert.ok(logOf(r).every((l) => /^\[\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\] /.test(l)));
  assert.ok(!/(^|[^\r])\n/.test(r.text), 'LF だけの改行がある');
  assert.ok(r.text.charCodeAt(0) !== 0xfeff);
});

test('DG-8: 版は数の並びで比べる（0.22.10 は 0.22.3 より新しい・0.3.0 は古い・読めない版は入れない）', () => {
  const one = (v) => exp({ logTail: [ln(DAY, `起動: NaTsu ${v}・ふつうの起動`), ln(DAY - 1000, '電源: スリープに入った')].join('\n') }).lines;
  assert.deepStrictEqual(['0.22.3', '0.22.10', '0.23.0', '1.0.0', '0.22.2', '0.3.0', '0.22', 'x'].map(one), [2, 2, 2, 2, 0, 0, 0, 0]);
});

test('DG-8: 直近 7 日と 2,000 行（ほかの行を落とした後で数える）。頭の無い行は捨てる', () => {
  const lines = [ln(8 * DAY, '起動: NaTsu 0.22.3・ふつうの起動'), ln(8 * DAY - 1000, '電源: 8 日前')];
  for (let i = 0; i < 2100; i++) {
    lines.push(ln(6 * DAY - i * 1000, `文字起こしの速さ: 行 ${i}`));
    lines.push(ln(6 * DAY - i * 1000 - 500, `会議タイプ: 採用=1on1 行 ${i}`));
    lines.push('頭の無い続きの行');
  }
  const r = exp({ logTail: lines.join('\n') });
  const out = logOf(r);
  assert.strictEqual(out.length, 2000);
  assert.ok(out[0].endsWith('文字起こしの速さ: 行 100') && out[1999].endsWith('文字起こしの速さ: 行 2099'), `${out[0]} … ${out[1999]}`);
  assert.ok(!r.text.includes('8 日前') && !r.text.includes('頭の無い続きの行') && !r.text.includes('会議タイプ'));
  assert.strictEqual(r.other, 2100);
  const d = exp({ logTail: [ln(8 * DAY, '起動: NaTsu 0.22.3・ふつうの起動'), ln(8 * DAY - 1000, '電源: 8 日前'), ln(7 * DAY + 1000, '電源: 7 日と 1 秒前'),
    ln(7 * DAY - 1000, '電源: 7 日の内'), ln(6 * DAY, '電源: 6 日前')].join('\n') });
  assert.deepStrictEqual(logOf(d).map((l) => l.replace(/^\[[^\]]+\] /, '')), ['電源: 7 日の内', '電源: 6 日前']);
  assert.ok(r.text.includes('== 終わり（記録の行 2000・ほかの行 2100（入れていない）・伏せ直しで落とした行 0・0.22.3 より前の版の行は入れていない） =='), r.text.slice(-200));
});

test('DG-8: 設定は許した欄だけ（メール・辞書・マイク・パスの値は渡しても出ない）。値は形で照らす', () => {
  const r = exp({});
  const set = r.text.slice(r.text.indexOf('== 設定'), r.text.indexOf('== 記録'));
  assert.strictEqual(set, ['== 設定（文字起こしに関わるものだけ） ==', 'スレッド数: 4', '議事録の文字起こし間隔: 30 秒', 'VAD: 使う（モデル: 自動で探す）',
    '非発話トークンの抑制: 入', '認識言語: ja', '使わないエンジンを止めるまで: 10 分', 'ポート: 8990', 'ローカル AI: 取り込んだ組', '省エネの絞りから外す: 入', '', ''].join('\r\n'));
  for (const s of ['taro.y', 'example.invalid', 'Alpha', 'Bravo', 'mic-', 'claude.exe', 'codex.exe', 'C:\\']) assert.ok(!r.text.includes(s), s);
  const r2 = exp({ settings: { ...SET, localThreads: 'C:\\x', segmentSec: 9999, useVad: false, suppressNst: false, language: 'C:\\', engineIdleMin: 0, localPort: 80,
    localModelPath: 'C:\\Users\\TaroYamada\\m.bin', vadModelPath: 'C:\\v.bin', engineNoThrottle: false } });
  const set2 = r2.text.slice(r2.text.indexOf('== 設定'), r2.text.indexOf('== 記録'));
  assert.strictEqual(set2, ['== 設定（文字起こしに関わるものだけ） ==', 'スレッド数: 分からない', '議事録の文字起こし間隔: 分からない', 'VAD: 使わない',
    '非発話トークンの抑制: 切', '認識言語: 分からない', '使わないエンジンを止めるまで: 止めない', 'ポート: 分からない', 'ローカル AI: 手のパス', '省エネの絞りから外す: 切', '', ''].join('\r\n'));
  assert.ok(exp({ settings: { ...SET, vadModelPath: 'C:\\v.bin' } }).text.includes('\r\nVAD: 使う（モデル: 手で選んだ）\r\n'));
  assert.ok(!r2.text.includes('m.bin') && !r2.text.includes('v.bin'));
});

test('DG-8: 記録の行のメールの形・辞書の語（大小を問わず）・利用者と PC の名前・場所は伏せ直す。日本語の NaTsu の行は残る（決まりの 6 を当てない）', () => {
  const log = [
    ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動'),
    ln(DAY - 1000, `区間 s3（音声 30 秒）: ${MAIL} alpha project と bravo を TaroYamada が DESK-QZ81 で`),
    ln(DAY - 2000, '文字起こしエンジン 起動: …Taro Yamada\\AppData\\Local\\natsu\\whisper-server.exe -m …\\ggml-large-v3-turbo-q5_0.bin -t 4（作業フォルダ: …Taro Yamada\\x）'),
    ln(DAY - 3000, '計算の場の様子: 電源 電池・CPU の速さの上限 100%・本体の窓 前・録音バー 出ている・メモリの空き 3.2 GB／15.7 GB'),
  ].join('\n');
  const r = exp({ logTail: log });
  const out = logOf(r).map((l) => l.replace(/^\[[^\]]+\] /, ''));
  assert.strictEqual(out[1], '区間 s3（音声 30 秒）: （メール） （語） と （語） を （利用者） が （PC） で');
  for (const s of ['Taro', 'Yamada', 'AppData', 'natsu\\']) assert.ok(!out[2].includes(s), `${s}: ${out[2]}`);
  assert.ok(out[2].startsWith('文字起こしエンジン 起動: ') && out[2].includes('whisper-server.exe') && out[2].includes('ggml-large-v3-turbo-q5_0.bin'), out[2]);
  assert.strictEqual(out[3], '計算の場の様子: 電源 電池・CPU の速さの上限 100%・本体の窓 前・録音バー 出ている・メモリの空き 3.2 GB／15.7 GB');
  // 2 字以下の名前を含む行は書かない（伏せ直しで落とした行に数える）
  const r2 = exp({ names: ['Jo'], logTail: [ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動'), ln(DAY - 1000, '区間 s4（音声 30 秒）: Jo の行'), ln(DAY - 2000, '電源: スリープに入った')].join('\n') });
  assert.strictEqual(r2.lines, 2);
  assert.strictEqual(r2.dropped, 1);
  assert.ok(!r2.text.includes('Jo の行'));
});

test('DG-8: 伏せ直しで投げた行は落として数え、ほかの行は続ける', () => {
  let n = 0;
  const names = new Proxy(['TaroYamada'], { get(t, k) { if (k === 'forEach' && ++n === 2) throw new Error('投げる'); return Reflect.get(t, k); } });
  const r = exp({ names, logTail: [ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動'), ln(DAY - 1000, '電源: 1'), ln(DAY - 2000, '電源: 2')].join('\n') });
  assert.strictEqual(r.lines, 2);
  assert.strictEqual(r.dropped, 1);
  assert.ok(r.text.includes('伏せ直しで落とした行 1'));
});

test('DG-8: 頭の字は「入れた物・伏せた物・入れていない物・送る前に見て」の形。「入れていません」の約束にフォルダの場所・名前を含まない。状態は［状態をコピー］と同じ字', () => {
  const r = exp({ statusText: 'NaTsu 0.22.3\nWindows 10.0.26100' });
  const head = r.text.slice(0, r.text.indexOf('\r\n== 状態 =='));
  assert.strictEqual(head, [
    'NaTsu の診断（書き出した日時 2026-12-13 10:31 +09:00）',
    'この PC の中で作りました。入れたのは、状態（［状態をコピー］と同じ字）・文字起こしに関わる設定の値・NaTsu 0.22.3 からの記録のうち文字起こし・エンジン・電源・GPU の行だけです。',
    'フォルダの場所・PC と利用者の名前・メールアドレス・ユーザー辞書の語は、見つけた所を伏せました。議事録の題名と文・会議の種類・ほかの記録の行は入れていません。',
    '伏せきれない字が残ることがあります。送る前に、このファイルを開いて中を見てください。',
    '',
  ].join('\r\n'));
  const promise = head.split(/\r\n|。/).find((l) => l.includes('入れていません'));
  assert.ok(!promise.includes('フォルダの場所') && !/名前/.test(promise), promise);
  assert.ok(r.text.includes('\r\n== 状態 ==\r\nNaTsu 0.22.3\r\nWindows 10.0.26100\r\n\r\n== 設定'), r.text.slice(0, 600));
  assert.ok(r.text.includes('\r\n== 記録（NaTsu 0.22.3 からの、文字起こし・エンジン・電源・GPU の行。直近 7 日・2,000 行まで。場所と名前を伏せ直した） ==\r\n'));
});

test('DG-8: 辞書の語は1つの正規表現（長い語から・特別な字を逃がす・3 字から・500 まで）。600 語でも速く、長い語が先に当たる', () => {
  const re = L.dictRegex(['Alpha', 'Alpha Project', 'a.b+c', '(x)y', 'Zz']);
  assert.ok(re instanceof RegExp && re.flags.includes('g') && re.flags.includes('i'));
  assert.strictEqual('Alpha Project と alpha と a.b+c と aXb+c と (x)y と Zz'.replace(re, '（語）'), '（語） と （語） と （語） と aXb+c と （語） と Zz');
  assert.strictEqual(L.dictRegex([]), null);
  assert.strictEqual(L.dictRegex(['ab', 'x']), null);   // 3 字に満たない語は使わない（伏せきれない字は頭の字の「伏せきれない字が残ることがあります」）
  const words = Array.from({ length: 600 }, (_, i) => `w${String(i).padStart(3, '0')}${'k'.repeat(i % 10)}`);
  const big = L.dictRegex(words);
  const alts = big.source.split('|');
  assert.strictEqual(alts.length, 500);
  assert.ok(alts.includes('w009kkkkkkkkk') && !alts.includes('w010'), '長い方から 500 でない');
  const log = [ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動')];
  for (let i = 0; i < 2000; i++) log.push(ln(DAY - i * 10 - 10, `区間 s${i}（音声 30 秒）: w119kkkkkkkkk と Alpha Project と alpha`));
  const t0 = Date.now();
  const r = exp({ dictionary: [...words, 'Alpha', 'Alpha Project'].slice(-500), logTail: log.join('\n') });
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  assert.ok(logOf(r).slice(1).every((l) => l.endsWith('（語） と （語） と （語）')), logOf(r)[1]);
});

// ---------------------------------------------------------------- DG-8b 許した行の頭と、自由な字を切る
const one = (body) => { const r = exp({ logTail: [ln(DAY, '起動: NaTsu 0.22.3・ふつうの起動'), ln(DAY - 1000, body)].join('\n') }); const o = logOf(r); return { line: o.length > 1 ? o[1].replace(/^\[[^\]]+\] /, '') : null, other: r.other }; };
test('DG-8b: 文字起こし・エンジン・電源・GPU でない行（会議の種類・打ち合わせの質・ホットキー・要約・DB・設定・文字起こし待ちの後の要約）は入らず、ほかの行に数える', () => {
  for (const b of ['会議タイプ: 採用=1on1 自動判定=1on1', '打ち合わせの質: 付けない（1on1・面接）', 'ホットキー: Alt+M は Taro の別のアプリが使っています', '要約: Claude Code の作業フォルダを作れません: x',
    'DB: 起動しました', '設定: 保存しました', '文字起こし待ちの後の要約に失敗: x', 'アカウント: ログインしました', '議事録: 保存', '会議の検出: Teams']) {
    assert.deepStrictEqual(one(b), { line: null, other: 1 }, b);
  }
});

test('DG-8b: 許した行は入る（区間・経路・会議のスリープの2つの行・0.22.3 の新しい行）', () => {
  for (const b of ['区間 s3（音声 30 秒）: 文字起こしが空のため除きました', '文字起こしの経路: s3 → local（理由: offline）', '会議: スリープで一時停止を頼んだ',
    '会議: 復帰したが一時停止になっていないので頼み直した', '文字起こしエンジン: 準備ができました（起こしてから 12.3 秒。最初の字 0.2・部品 0.4・モデル 0.5・GPU の準備 3.1・最後の行 11.8 秒・この起動で 1 回目）',
    '文字起こしエンジンの形: Vulkan0・flash attn 1・CPU の部品 alderlake・モデル large-v3-turbo-q5_0・取り込んだ組・環境の変数 なし',
    '文字起こしエンジン: 省エネの絞りから外す → ok', '文字起こしエンジン: 省エネの絞りから外す → ok（遅れて 23 秒）', '常駐の PowerShell: 起こしてすぐ終わるので、10 分は起こしません（3 回続けて）',
    'エンジンの記録の末尾（落ちた）: +412.6s ggml_vulkan: device lost on Vulkan0', '計算の場の様子: 電源 電池・CPU の速さの上限 50〜79%・本体の窓 最小化・録音バー 出ている・メモリの空き 3.2 GB／15.7 GB',
    '電源: スリープから戻った（42 分）', 'ローカル AI の文字起こしのまとめ: 区間 18・速さ 中央 0.84 倍・最大 2.10 倍・時間切れ 0・失敗 0・音のある空 1・電池の間 6・本体が後ろの間 15・遅い PC なし',
    'GPU: 8086:a7a1（使用中）・ドライバ 32.0.101.6078', '画面のドライバのリセット: 前の 10 分に 2 回（最後 10:31:05）',
    '文字起こしエンジンの CPU の時間: 5 秒前 12345 ms・1 秒前 12445 ms・差 100 ms（4 秒の間）・スレッド 4', '診断を書き出した（記録の行 12・ほかの行 3）',
    '手元の文字起こしの時間切れ: s3（音声 30 秒・待ち 240 秒）。エンジンを起こし直します', '文字起こしの速さ: 音声 30 秒・処理 25 秒（0.84 倍）']) {
    assert.deepStrictEqual(one(b), { line: b, other: 0 }, b);
  }
});

test('DG-8b: 自由な字を切る（終了の行の標準エラーの末尾・起動の時間切れの末尾・spawn の誤りの文・logReason の理由）', () => {
  const nm = 'C:\\Users\\Taro Yamada';
  assert.strictEqual(one(`文字起こしエンジンが終了しました (code 3221225477): loading model from '${nm}\\m.bin' / ggml_vulkan: device lost on Vulkan0`).line, '文字起こしエンジンが終了しました (code 3221225477)');
  assert.strictEqual(one(`文字起こしエンジンが終了しました (code 3221225781): ${nm}\\x。必要な部品（Microsoft Visual C++ ランタイム）か、エンジンのファイルが見つからないため起動できませんでした。`).line,
    '文字起こしエンジンが終了しました (code 3221225781)。必要な部品（Microsoft Visual C++ ランタイム）か、エンジンのファイルが見つからないため起動できませんでした。');
  assert.strictEqual(one('文字起こしエンジンが終了しました (code -1)。この PC の CPU では、このエンジンを動かせません。').line, '文字起こしエンジンが終了しました (code -1)。この PC の CPU では、このエンジンを動かせません。');
  assert.strictEqual(one('文字起こしエンジンが終了しました (code 1): Taro の秘密。うその案内です。').line, '文字起こしエンジンが終了しました (code 1)');
  assert.strictEqual(one(`復旧の文字起こしを保留: 文字起こしエンジンの起動がタイムアウトしました: ${nm}\\x / ggml_vulkan: error`).line, '復旧の文字起こしを保留: 文字起こしエンジンの起動がタイムアウトしました');
  assert.strictEqual(one('復旧の文字起こしを保留: 文字起こしエンジンの起動がタイムアウトしました（モデル読み込み中の可能性）').line, '復旧の文字起こしを保留: 文字起こしエンジンの起動がタイムアウトしました');
  assert.strictEqual(one(`文字起こしエンジンを起動できません: spawn ${nm}\\w.exe EPERM。Windows のセキュリティ…今のパス: C:\\x`).line, '文字起こしエンジンを起動できません（EPERM）');
  assert.strictEqual(one('文字起こしエンジンを起動できません: Taro の何か').line, '文字起こしエンジンを起動できません（理由）');
  assert.strictEqual(one('文字起こしエンジンの先読みに失敗: Taro の PC で読めません').line, '文字起こしエンジンの先読みに失敗: （理由）');
  assert.strictEqual(one('文字起こしエンジンの先読みに失敗: ECONNRESET').line, '文字起こしエンジンの先読みに失敗: ECONNRESET');
  assert.strictEqual(one('取り込んだエンジンの照らしに失敗: hash-mismatch').line, '取り込んだエンジンの照らしに失敗: hash-mismatch');
  assert.strictEqual(one('復旧の文字起こしに失敗: 秘密の文').line, '復旧の文字起こしに失敗: （理由）');
  assert.strictEqual(one('復旧の文字起こしを保留: 議事録を読めません（ENOENT）').line, '復旧の文字起こしを保留: 議事録を読めません（ENOENT）');
  assert.strictEqual(one('復旧の文字起こしを保留: エンジンが起動していません').line, '復旧の文字起こしを保留: エンジンが起動していません');
  assert.strictEqual(one('復旧の文字起こしを保留: 秘密の題名').line, '復旧の文字起こしを保留: （理由）');
  assert.strictEqual(one('文字起こしの経路: 会議の始めの経路を決められません: 秘密').line, '文字起こしの経路: 会議の始めの経路を決められません: （理由）');
  assert.strictEqual(one('文字起こしエンジン: 落ちた後の照らし直しに失敗: 秘密').line, '文字起こしエンジン: 落ちた後の照らし直しに失敗: （理由）');
});

// ---------------------------------------------------------------- DG-8c ソースの照らし
// src/main.js の engineLog( の引数を、括弧・文字列・テンプレートの入れ子を数えて取り出す
function engineLogArgs(src) {
  const out = [];
  let i = 0;
  while ((i = src.indexOf('engineLog(', i)) >= 0) {
    if (/[A-Za-z0-9_]/.test(src[i - 1] || '')) { i += 10; continue; }
    let j = i + 10; let depth = 1; const st = [];
    while (j < src.length && depth > 0) {
      const ch = src[j]; const top = st[st.length - 1];
      if (top === '`') { if (ch === '\\') { j += 2; continue; } if (ch === '`') st.pop(); else if (ch === '$' && src[j + 1] === '{') { st.push('${'); j += 2; continue; } j++; continue; }
      if (top === "'" || top === '"') { if (ch === '\\') { j += 2; continue; } if (ch === top) st.pop(); j++; continue; }
      if (ch === '`' || ch === "'" || ch === '"') { st.push(ch); j++; continue; }
      if (ch === '{') { st.push('{'); j++; continue; }
      if (ch === '}') { if (top === '${' || top === '{') st.pop(); j++; continue; }
      if (ch === '(') depth++; else if (ch === ')') depth--;
      j++;
    }
    out.push({ line: src.slice(0, i).split('\n').length, arg: src.slice(i + 10, j - 1).trim() });
    i = j;
  }
  return out;
}
// テンプレートの ${…} を見本の字に（${eng.name} は「文字起こしエンジン」。入れ子の括弧も数える）
function fillTemplate(t, fill) {
  let o = ''; let i = 0;
  while (i < t.length) {
    if (t[i] === '$' && t[i + 1] === '{') {
      let d = 1; let j = i + 2;
      while (j < t.length && d > 0) { if (t[j] === '{') d++; else if (t[j] === '}') d--; j++; }
      const expr = t.slice(i + 2, j - 1);
      o += expr === 'eng.name' ? '文字起こしエンジン' : fill;
      i = j;
    } else { o += t[i]; i++; }
  }
  return o;
}
const SECRET_TEXT = '秘密の文 Q:\\Zed Qx\\p.txt TaroYamada';
// テンプレートでない引数・頭が字で決まらない引数のうち、自由な字の印を持つ物（何が入るかをコードで確かめて見本を書いた）
const KNOWN = {
  // spawnFailed と終了の行（lastError）。起動の時間切れの lastError は engine.log に直に書かない（書くのは「復旧の文字起こしを保留: <lastError>」: 下の見本）
  'logPaths(eng.lastError)': [`文字起こしエンジンを起動できません: ${SECRET_TEXT}。案内`, `文字起こしエンジンが終了しました (code 5): ${SECRET_TEXT}。エンジンが異常終了しました。`],
  // lastError は直前の portInUseError（決まった字）だけ
  '`${eng.name}: ${eng.lastError}`': ['文字起こしエンジン: ポート 8990 は他のプロセスが使用中です。設定でポートを変えるか、そのプロセスを終了してください'],
  // lastError は直前の「…の接続先（ポート設定）が不正です」（決まった字）。後ろは URL
  '`${eng.lastError}: ${hideEnginePath(eng, url)}`': [`文字起こしエンジンの接続先（ポート設定）が不正です: ${SECRET_TEXT}`],
};
test('DG-8c: src/main.js の engineLog のうち、許した頭で始まり自由な字（logReason・.message・lastError・stderrTail）を書く所は、どれも自由な字を切る形に入る', () => {
  const calls = engineLogArgs(MAIN);
  assert.ok(calls.length > 280, `engineLog の数 ${calls.length}`);
  const bad = [];
  let checked = 0;
  for (const c of calls) {
    if (!/logReason\(|\.message|lastError|stderrTail/.test(c.arg)) continue;
    let samples;
    if (KNOWN[c.arg]) samples = KNOWN[c.arg];
    else if (/^`[^`]*`$/.test(c.arg) && (!c.arg.startsWith('`${') || c.arg.startsWith('`${eng.name}'))) samples = [fillTemplate(c.arg.slice(1, -1), SECRET_TEXT)];
    else { bad.push(`${c.line}: 形の分からない引数 ${c.arg}`); continue; }
    for (const s of samples) {
      if (!L.diagHeadOk(s)) continue;
      checked++;
      const cut = L.diagFreeTail(s);
      if (cut.includes('秘密の文') || cut.includes('Zed') || cut.includes('TaroYamada')) bad.push(`${c.line}: ${s} → ${cut}`);
    }
  }
  assert.deepStrictEqual(bad, []);
  assert.ok(checked >= 15, `照らした所 ${checked}`);
  // 復旧の文字起こしを保留: <reason>（reason = lastError をそのまま: 食い違い M17）も切る
  assert.ok(/engineLog\(`復旧の文字起こしを保留: \$\{reason\}`\)/.test(MAIN));
  assert.strictEqual(L.diagFreeTail(`復旧の文字起こしを保留: ${SECRET_TEXT}`), '復旧の文字起こしを保留: （理由）');
  for (const h of ['会議タイプ', '打ち合わせの質', 'ホットキー', '要約', 'アカウント', '文字起こし待ち']) assert.ok(!L.diagHeadOk(`${h}: x`), h);
});

// ---------------------------------------------------------------- DG-E1〜DG-E3 main の場面（--downloads）
function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    execScene(process.execPath, [RUN, 'text', ...args, `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 55000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last.slice(0, 400)}\n${stderr}`)); }
      });
  });
}
const fnBody = (name) => { const i = MAIN.indexOf(`async function ${name}(`); return i < 0 ? '' : MAIN.slice(i, MAIN.indexOf('\n}\n', i)); };

test('DG-E1: ［診断を書き出す］は本体の窓からだけ・ダウンロードのフォルダに wx で書く（同じ名前は -2）・2回続けて押しても1つ・フォルダを開く・画面には名前だけ・記録に1行', SCENE, async () => {
  const r = await scene('dg-export', ['--downloads=ok', '--userinfo=TaroYamada'], { COMPUTERNAME: 'DESK-QZ81' });
  assert.deepStrictEqual(r.other, { ok: false });
  assert.deepStrictEqual(r.filesAfterOther, [...new Set(r.files.filter((n) => r.pre.includes(n)))].sort(), '本体の窓でない所から書いた');
  assert.deepStrictEqual(r.a, r.b, '2回続けて押したら答えが違う');
  assert.deepStrictEqual(Object.keys(r.a).sort(), ['name', 'ok']);
  assert.ok(r.a.ok === true && L.DIAG_NAME_RE.test(r.a.name) && /-2\.txt$/.test(r.a.name) && !/[\\/:]/.test(r.a.name), JSON.stringify(r.a));
  assert.strictEqual(r.files.length, r.pre.length + 1, `書いたファイルが1つでない: ${r.files}`);
  assert.strictEqual(r.pre.length, 6, '前のファイルを上書きした');
  assert.deepStrictEqual(r.revealed, [path.join(r.downloadsDir, r.a.name)]);
  const t = r.text;
  assert.ok(t.startsWith('NaTsu の診断（書き出した日時 '), t.slice(0, 80));
  assert.ok(/\r\n\[[^\]]+\] 文字起こしの速さ: 音声 30 秒・処理 25 秒（0\.84 倍）\r\n/.test(t), t);
  assert.ok(/\r\n\[[^\]]+\] 区間 s3（音声 30 秒）: （メール） （語） （利用者）\r\n/.test(t), t);
  for (const s of ['TaroYamada', 'taro.y', 'example.invalid', 'Alpha', '会議タイプ', 'ホットキー', '古い版の行', 'C:\\', 'DESK-QZ81']) assert.ok(!t.includes(s), `${s} が出た`);
  assert.ok(!/(^|[^\r])\n/.test(t), 'LF だけの改行がある');
  assert.strictEqual(t.split('\r\n== 状態 ==\r\n')[1].split('\r\n\r\n')[0].split('\r\n').length, 15, '状態が［状態をコピー］の 15 行でない');
  assert.ok(r.log.some((l) => /^診断を書き出した（記録の行 \d+・ほかの行 \d+）$/.test(l)), JSON.stringify(r.log.slice(-5)));
  assert.strictEqual(r.log.filter((l) => l.startsWith('診断を書き出')).length, 1);
});

test('DG-E1・点検 L3: 書き出しの関数は fs.promises だけ（同期の読み書きを使わない）・本体の窓からだけ受ける・preload の口は diagExport の1つ', T, () => {
  const run = fnBody('diagExportRun');
  const tail = fnBody('readLogTail');
  assert.ok(run.length > 100 && tail.length > 50, '書き出しの関数が無い');
  for (const s of ['readFileSync', 'writeFileSync', 'openSync', 'readSync', 'appendFileSync', 'existsSync', 'statSync']) assert.ok(!run.includes(s) && !tail.includes(s), s);
  assert.ok(run.includes("fs.promises.writeFile(") && run.includes("flag: 'wx'") && tail.includes('fs.promises.open('), '書き出しが fs.promises でない');
  assert.ok(run.includes('lib.statusCopyText(await statusCopyValues())'), '状態を［状態をコピー］と同じ字で作らない');
  const at = MAIN.indexOf("ipcMain.handle('app:diag-export'");
  assert.ok(at > 0 && /fromMainWin\(e\)/.test(MAIN.slice(at, MAIN.indexOf('\n  });', at))), '本体の窓からだけ受けない');
  const pre = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
  assert.ok(pre.includes("diagExport: () => ipcRenderer.invoke('app:diag-export'),"), 'preload に diagExport の口が無い');
  assert.strictEqual(pre.split('app:diag-export').length - 1, 1);
});

test('DG-E2: フォルダが無い・同じ名前のファイルがある・書き込みを断る → { ok: false, code } と記録に1行。投げない・フォルダを開かない', SCENE, async () => {
  for (const [flag, sc, code] of [['missing', 'dg-export-fail', 'nodir'], ['file', 'dg-export-fail', 'nodir'], ['ok', 'dg-export-deny', 'write']]) {
    const r = await scene(sc, [`--downloads=${flag}`]);
    assert.deepStrictEqual(r.r, { ok: false, code }, flag);
    assert.deepStrictEqual(r.revealed, [], flag);
    assert.ok(r.log.includes(`診断を書き出せませんでした（${code}）`), `${flag}: ${JSON.stringify(r.log.slice(-3))}`);
    if (sc === 'dg-export-deny') assert.deepStrictEqual(r.dlFiles, [], flag);
  }
});

test('DG-E3: 大きな engine.log（10 MB）でも終わりの 4 MB だけを読む', SCENE, async () => {
  const r = await scene('dg-export-big', ['--downloads=ok']);
  assert.ok(r.size > 10000000, `${r.size}`);
  assert.ok(r.r && r.r.ok, JSON.stringify(r.r));
  const m = /== 終わり（記録の行 (\d+)・ほかの行 (\d+)（入れていない）/.exec(r.text);
  assert.ok(m, r.text.slice(-300));
  const other = Number(m[2]);
  // 4 MB ÷ 100 バイトの行 ≒ 41943 行（その中の 0.22.3 の起動の行と切れ端を除く）。全部読めば 10 万行を越える
  assert.ok(other > 41000 && other < 42000, `ほかの行 ${other}`);
});

// ---------------------------------------------------------------- DG-E4 画面
const LIST = () => [];
async function boot(returns = {}) {
  const l = await load(APP, { returns: { pagesSearch: LIST, statusCopy: () => ({ ok: true }), diagExport: () => ({ ok: true, name: 'natsu-diag-20261213-103105.txt' }), ...returns } });
  await l.drain();
  return l;
}
test('DG-E4: 設定の左下は［状態をコピー］→［診断を書き出す］→ 版の字。押すと diagExport を1回・知らせにファイルの名前。名前の形が違えば名前を出さない・失敗は「書き出せませんでした」', T, async () => {
  const l = await boot();
  const $ = (id) => l.document.getElementById(id);
  const foot = l.document.querySelector('.setfoot');
  const kids = foot.children;
  const ix = ['setStatusCopy', 'setDiagExport', 'setVer'].map((id) => kids.indexOf($(id)));
  assert.ok(ix[0] >= 0 && ix[1] === ix[0] + 1 && ix[2] === ix[1] + 1, `並び ${ix}`);
  const btn = $('setDiagExport');
  assert.ok(!btn.hidden && !btn.hasAttribute('hidden'));
  assert.strictEqual(btn.textContent.trim(), '診断を書き出す');
  assert.strictEqual(btn.getAttribute('type'), 'button');
  btn.dispatchEvent({ type: 'click' }); await l.drain();
  assert.strictEqual(l.called('diagExport').length, 1);
  assert.strictEqual($('toast').textContent, 'ダウンロードのフォルダに natsu-diag-20261213-103105.txt を書き出しました。開いたフォルダのそのファイルを送ってください');
  const odd = await boot({ diagExport: () => ({ ok: true, name: 'C:\\Users\\x\\natsu-diag-20261213-103105.txt' }) });
  odd.document.getElementById('setDiagExport').dispatchEvent({ type: 'click' }); await odd.drain();
  assert.strictEqual(odd.document.getElementById('toast').textContent, 'ダウンロードのフォルダに書き出しました。開いたフォルダのファイルを送ってください');
  const ng = await boot({ diagExport: () => ({ ok: false, code: 'nodir' }) });
  ng.document.getElementById('setDiagExport').dispatchEvent({ type: 'click' }); await ng.drain();
  assert.strictEqual(ng.document.getElementById('toast').textContent, '書き出せませんでした');
  const thrown = await boot({ diagExport: () => { throw new Error('x'); } });
  thrown.document.getElementById('setDiagExport').dispatchEvent({ type: 'click' }); await thrown.drain();
  assert.strictEqual(thrown.document.getElementById('toast').textContent, '書き出せませんでした');
  assert.deepStrictEqual([...l.errors, ...odd.errors, ...ng.errors, ...thrown.errors].map(fmt), []);
});
