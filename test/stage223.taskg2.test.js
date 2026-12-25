/*
 * stage223.taskg2.test.js — 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の Task G2・RT-1〜RT-3・「作ったときの裁定（Task G2）」G2-R1〜）: 足した2つの案内の字
 * - RT-1: src/ の利用者に見える所（注釈の外）・ヘルプ・INSTALL・README に、無くなったボタン［状態をコピー］・［診断を書き出す］の案内が、古い版の人向けの1段のほかに残らない
 *   （その1段も［…］で書かない: 今の画面に無い字）。診断の頭の字は「状態」とだけ言う（D10・G2-R3）。
 * - RT-2: ヘルプ record/status-line に準備の字（画面の字そのもの）と「最初は約 8 秒」。待ちの字・最初の区間の秒はコードの字と値。
 * - RT-3: README の手順 R の鍵の権限と「公開にしない」（中継の側の照らしは test/relay-report.test.js）と、利用者の節の「何がどこへ送られるか」。
 * - ［バグを報告する］の案内（transcription-stops・はじめかた・外観・slow-pc・offline・中継の上限）の引いた字は、コードの字（lib.reportToast・app.html）。
 * - 足した画面（エンジンの準備の4枚・知らせの2枚）の答えはコードの形と字。設計書の D232〜D234 と書き添え。計画の裁定・字の一覧・問い AQ2213-18。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T = { timeout: 5000 };
const art = (ref) => read(`help/articles/${ref}.md`);
const lib = require('../src/mainlib');
// 見出し（## か ###）から、同じ段か上の段の次の見出しまで
const sectionOf = (text, head) => {
  const i = text.indexOf(head);
  if (i < 0) return '';
  const level = head.match(/^#+/)[0].length;
  const rest = text.slice(i + head.length);
  const m = rest.match(new RegExp(`\\n#{1,${level}} `));
  return head + (m ? rest.slice(0, m.index) : rest);
};
const ARTICLES = (() => {
  const out = [];
  const dir = path.join(ROOT, 'help', 'articles');
  for (const d of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, d))) if (f.endsWith('.md')) out.push(`help/articles/${d}/${f}`);
  return out.sort();
})();
// 注釈（HTML の <!-- -->・JS の /* */ と //）を外した字（利用者に見える所。help-labels の seenLabelText と同じ外し方を src/ の全部に）
const dropComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/[^\n]*/g, '$1');
const SRC_FILES = (() => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.(?:js|mjs|html)$/.test(e.name)) out.push(p); } };
  walk('src');
  return out.sort();
})();
const OLD = /状態をコピー|診断を書き出す/;
const app = read('src/renderer/app.html');

// ---------------------------------------------------------------- RT-1
test('RT-1: src/ の注釈の外・ヘルプ・INSTALL・README に［状態をコピー］・［診断を書き出す］が無い。前のボタンの名前は古い版の人向けの1段（transcription-stops の #diag-old の1行）だけ', T, () => {
  const bad = [];
  for (const f of SRC_FILES) dropComments(read(f)).split('\n').forEach((l, i) => { if (OLD.test(l)) bad.push(`${f}: ${l.trim().slice(0, 80)}`); });
  assert.deepStrictEqual(bad, [], 'src/ の利用者に見える所に前のボタンの名前が残っている');
  const hits = [];
  for (const f of [...ARTICLES, 'INSTALL.md', 'README.md']) {
    const t = read(f);
    assert.ok(!/［(?:状態をコピー|診断を書き出す)］/.test(t), `${f} に［状態をコピー］か［診断を書き出す］がある（今の画面に無いボタン）`);
    t.split('\n').forEach((l, i) => { if (OLD.test(l)) hits.push({ f, i, l }); });
  }
  assert.strictEqual(hits.length, 1, `前のボタンの名前は古い版の人向けの1段だけ: ${hits.map((h) => `${h.f}:${h.i + 1}`).join(', ')}`);
  const st = art('trouble/transcription-stops');
  const old = sectionOf(st, '### 0.22.2 までの版を使っているとき {#diag-old}');
  const paras = old.split('\n').slice(1).filter((l) => l.trim());
  assert.strictEqual(paras.length, 1, '#diag-old は1段だけ（AQPR-9）');
  assert.strictEqual(hits[0].f, 'help/articles/trouble/transcription-stops.md');
  assert.strictEqual(hits[0].l, paras[0]);
  for (const w of ['［バグを報告する］ は 0.22.3 からです。', '「状態をコピー」（0.22.0 から）', '`%APPDATA%\\natsu\\engine.log`', '[[Enter]]', 'チャンネルには貼らずに NaTsu の担当に個別のチャットで送ってください']) {
    assert.ok(paras[0].includes(w), `#diag-old に「${w}」が無い`);
  }
  assert.ok(!old.includes('診断を書き出す'), '#diag-old に［診断を書き出す］（0.22.3 で出さずに置き換えた）の案内がある');
  // 診断の頭の字（報告の 1 つ目の部分と、送れないときのファイルの頭）は「状態」とだけ言う（D10・G2-R3）
  const p = lib.diagExportParts({ statusText: 'NaTsu 0.22.3', settings: {}, logTail: '', now: Date.parse('2026-12-15T01:00:00Z'), tzMin: 540, names: [], dictionary: [] });
  assert.ok(p.head[1].startsWith('この PC の中で作りました。入れたのは、状態・文字起こしに関わる設定の値・'), p.head[1]);
  assert.ok(!OLD.test(p.head.join('\n')), '診断の頭に前のボタンの名前がある');
});

test('RT-1: アプリの［バグを報告する］のボタン・説明・送っている間の字・知らせ backupStale は、案内が引く字のまま', T, () => {
  assert.ok(app.includes('<span>バグを報告する</span></button>') && app.includes("const BUG_REPORT_LABEL = 'バグを報告する';"), 'ボタンの字が変わった（案内も直す）');
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: ボタンの説明（L6）・backupStale（AN-R8）
  assert.ok(app.includes('title="押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せたもの）とメールアドレスを NaTsu の担当に送ります。議事録の題名と中身は送りません"'), 'ボタンの説明が変わった（字の一覧も直す）');
  assert.ok(app.includes("label.textContent = '送っています…';"), '送っている間の字が変わった（ヘルプの「送っています…」も直す）');
  const main = read('src/main.js');
  assert.ok(main.includes('［設定］の左の列の下の［バグを報告する］を押し、出た受付の番号と「控えが取れていない」ことを Teams の NaTsu のチャンネルに書いてください。`'), '知らせ backupStale の字が変わった（字の一覧も直す）');
});

// ---------------------------------------------------------------- RT-2
test('RT-2: ヘルプ record/status-line に準備の3つの字（画面の字そのもの）・理由の6つ・GPU／CPU の括弧・「最初は約 8 秒」・待ちの字。値はコードの値', T, () => {
  const t = art('record/status-line');
  assert.match(t, /^updated: 2026-12-(?:1[5-9]|2\d|3[01])$/m);   // D239 で意図して変えた: 記録の行の説明を直して updated が進んだ
  const first = sectionOf(t, '### 最初の文字が出るまで {#first}');
  assert.ok(first.length > 100, 'status-line に「最初の文字が出るまで」の節が無い');
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: 状態の行の字（AN-R5）・待ちの字（AN-R6）・20 秒の会議の言い方（AN-R12。点検 L1）
  for (const w of ['「文字起こし中（この PC）・準備しています（12 秒）」', '「文字起こし中（この PC）・準備できました（GPU）・最初の文字を待っています」',
    '「文字起こし（この PC）: 準備できません（起動が 90 秒で終わりません）。録音は続いています」', '「（GPU）」「（CPU）」「（CPU。GPU を使えませんでした）」',
    '「起動が 90 秒で終わりません」「エンジンが止まりました」「エンジンを起動できません」「ポートを別のアプリが使っています」「ポートの設定を確かめてください」「ローカル AI がまだありません」',
    '](trouble/transcription-stops.md#not-ready)', 'クラウドで文字起こしする会議には、準備の様子は出ません']) assert.ok(first.includes(w), `#first に「${w}」が無い`);
  // 画面の字そのもの（app.html の sttEngText と ENG_FAIL_TEXT・ENG_CALC_TEXT）
  for (const w of ["return `準備しています（${sec} 秒）`;", '`準備できました${', '・最初の文字を待っています`', '`準備できません（${', '）。録音は続いています`', 'return `文字起こし（${where}）: ${engFailText(e)}`;',
    "timeout: '起動が 90 秒で終わりません'", "exit: 'エンジンが止まりました'", "start: 'エンジンを起動できません'", "busy: 'ポートを別のアプリが使っています'",
    "port: 'ポートの設定を確かめてください'", "missing: 'ローカル AI がまだありません'", "gpu: '（GPU）'", "cpu: '（CPU）'", "cpuFail: '（CPU。GPU を使えませんでした）'",
    "const where = s.route === 'cloud' ? 'クラウド' : 'この PC';", 'const head = `文字起こし中（${where}）`;']) assert.ok(app.includes(w), `app.html に「${w}」が無い（ヘルプも直す）`);
  const line = sectionOf(t, '## 状態の行 {#line}');
  for (const w of ['最初の区間は約 8 秒で区切るので、最初の文字はふつう開始から 10〜30 秒ほどで出ます', '遅い PC と覚えている PC と、この起動で CPU だけで計算していると分かった PC は、最初の区間も約 20 秒で',
    'クラウドで文字起こしする会議は、いつも約 8 秒です',
    '設定の長さ（既定 30 秒。長くても 90 秒）ずつです']) assert.ok(line.includes(w), `#line に「${w}」が無い`);
  assert.ok(!t.includes('最初の1回は 20 秒'), 'status-line に前の「最初の1回は 20 秒」が残っている');
  const wave = sectionOf(t, '## 音の波と「聞き取り中」 {#wave}');
  for (const w of ['「聞き取り中…（最初は約 8 秒ぶん、その後は約 15 秒ぶんずつ文字になります）」', '「発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）」', '「30 秒〜1 分ほど」']) assert.ok(wave.includes(w), `#wave に「${w}」が無い`);
  for (const w of ["'発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）'", "'発言を待っています…（最初の結果は開始から 30 秒〜1 分ほどで表示されます）'", "d.textContent = slowNow ? '発言を待っています…'"]) assert.ok(app.includes(w), `空の待ちの字が変わった（ヘルプも直す）: ${w}`);
  assert.ok(app.includes('`（最初は約 ${first} 秒ぶん、その後は約 ${sec} 秒ぶんずつ文字になります）`'), 'いちばん下の待ちの字が変わった（ヘルプも直す）');
  // 値（8 秒・遅い PC と CPU だけの PC は 20 秒）
  assert.strictEqual(lib.firstSegSecOf({ cloud: true }), 8);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false }), 8);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false, paceSlow: true }), 20);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false, cpuOnly: true }), 20);
  // README の機能の行も同じ
  assert.ok(read('README.md').includes('最初の区間は約 8 秒で区切って早く結果を出す。PC の中で文字起こしする会議のうち、遅い PC と覚えている PC と、この起動で CPU だけで計算していると分かった PC は約 20 秒。0.22.3 から。'), 'README の機能の行');
  assert.ok(!read('README.md').includes('最初の1回は20秒'), 'README に前の「最初の1回は20秒」が残っている');
});

// 0.22.3 Task AN（計画の AN-R13。点検の直し）で意図して変えた: 見出しを画面の字「準備できません」に（節の印 #not-ready は同じ）。音声は「文字起こし待ち」で残ること・3 つの理由のときの
// 次の手（会議の後で起動し直す・続くなら［バグを報告する］）を足し、「下ごしらえ」を「最初の準備」・「通信の番号」を「ポート番号」にした
test('RT-2（F8）: transcription-stops に「準備できません」と出たときの節（理由の6つ・録音は続く・音声は残る・次の手・帯・［バグを報告する］）', T, () => {
  const t = art('trouble/transcription-stops');
  const nr = sectionOf(t, '## 「準備できません」と出たとき {#not-ready}');
  assert.ok(nr.length > 100 && t.indexOf('{#not-ready}') < t.indexOf('{#diag}'), '#not-ready の節が #diag の前に無い');
  for (const w of ['「起動が 90 秒で終わりません」', '「エンジンが止まりました」', '「エンジンを起動できません」', '「ローカル AI がまだありません」', '「ポートを別のアプリが使っています」',
    '「ポートの設定を確かめてください」', '録音はそのまま続き、その間の音声は「文字起こし待ち」として残ります', '会議の後で NaTsu を起動し直してください', '](trouble/banners.md)', '［バグを報告する］', '「ポート」',
    'GPU の最初の準備', 'ポート番号']) assert.ok(nr.includes(w), `#not-ready に「${w}」が無い`);
  for (const w of ['下ごしらえ', '通信の番号']) assert.ok(!nr.includes(w), `#not-ready に「${w}」が残っている`);
  assert.ok(app.includes('<label for="localPort">ポート</label>'), '設定の「ポート」の名前が変わった（ヘルプも直す）');
});

// ---------------------------------------------------------------- RT-3
test('RT-3: README の手順 R の鍵は報告のリポジトリだけの Issues の Read and write だけ（Deployments・Contents・Actions・Administration を付けない）・公開にしない。利用者の節に送る物・送らない物・届く先', T, () => {
  const r = read('README.md');
  const at = r.indexOf('### バグの報告の受け口（手順 R）');
  const proc = r.slice(at, r.indexOf('\n### ', at + 5));
  for (const w of ['Only select repositories で `<報告のリポジトリ>` だけ', 'Issues を Read and write だけ', 'Deployments・Contents・Actions・Administration は付けない', '後でも公開にしない', '**Private**']) {
    assert.ok(proc.includes(w), `手順 R に「${w}」が無い`);
  }
  const sent = r.slice(r.indexOf('### 何がどこへ送られるか'), r.indexOf('\n### ', r.indexOf('### 何がどこへ送られるか') + 5));
  const b = sent.split('\n').find((l) => l.startsWith('- **バグの報告（0.22.3 から）:**')) || '';
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: 「伏せたもの」（L6）・送れないときはファイルに書き出さない（AN-R1）
  for (const w of ['［バグを報告する］を押したときだけ', 'NaTsu の版・今の状態・文字起こしに関わる設定の値・直近 7 日の文字起こしとエンジンの記録（場所と名前を伏せたもの）', 'Access で確かめた送った人のメールアドレス',
    '報告専用の非公開のリポジトリの issue', 'Slack に知らせます', '議事録の題名と中身は送りません', 'ファイルには書き出しません', '「バグの報告の受け口（手順 R）」']) assert.ok(b.includes(w), `README の何がどこへ送られるかに「${w}」が無い`);
  assert.ok(sent.includes('- **送らないもの:** 録音の控え（`segbuf/`）・議事録・設定（バグの報告の、文字起こしに関わる値のほか）・PC のファイル。'), 'README の送らないものが報告と食い違う');
});

// ---------------------------------------------------------------- ［バグを報告する］の案内の字
// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: ファイルの案内を外し（AN-R1）、送れない知らせは理由と次にすること、送れた知らせは短く（AN-R4）、届く先は非公開の置き場所（GitHub）と
// 担当の Slack（AN-R14）、最後に送った報告の行（AN-R3）、記録に入る会議の始めの時刻と区間の数（AN-R15。点検 L8）
test('Task G2: transcription-stops の［バグを報告する］の節の引いた字は lib.reportToast の字・送っている間の字。届く先・回数・30 秒・10 分・最後に送った報告・ファイルは書かない', T, () => {
  const t = art('trouble/transcription-stops');
  const ex = sectionOf(t, '### ［バグを報告する］ {#diag-export}');
  const toast = (k, o) => lib.reportToast(k, o);
  assert.ok(ex.includes(`「${toast('fail', { why: 'login' })}」`), '送れなかった知らせの例がコードの字と違う');
  assert.ok(ex.includes(`「${toast('again', { issue: 123 })}」`), '30 秒の内の知らせがコードの字と違う');
  assert.ok(toast('sent', { issue: 123 }).startsWith('バグの報告を送りました。受付 #123（') && ex.includes('「バグの報告を送りました。受付 #123（…）。…」'), '送れた知らせの頭がコードの字と違う');
  assert.ok(toast('partial', { issue: 123, k: 2, n: 3, resume: true }).startsWith('バグの報告の一部（2/3）だけ送れました（受付 #123）。') && ex.includes('「バグの報告の一部（2/3）だけ送れました（受付 #123）。…」'), '一部だけの知らせの頭がコードの字と違う');
  assert.ok(ex.includes(`「${lib.reportLastText({ issue: 123, at: Date.parse('2026-12-15T01:31:00Z') }, 540)}」`), '最後に送った報告の行の例がコードの字と違う');
  for (const w of ['押すとすぐ送ります（送る前に見せる画面はありません）', '「送っています…」', 'ログインしているメールアドレス', '送らないもの: 議事録の題名と中身・会議の種類・ほかの記録の行',
    '会議を始めた時刻や区間の数も入ります（話した中身は入りません）', 'NaTsu の担当だけが見られる非公開の置き場所（GitHub）', '担当の Slack にも知らせます',
    '10 分の内にもう一度押すと、続きから送ります', '送れた後 30 秒の内にもう一度押すと', '（初めは 5 回）', 'NaTsu を起動し直しても出ます', 'ファイルには書き出しません']) assert.ok(ex.includes(w), `#diag-export に「${w}」が無い`);
  for (const w of ['natsu-diag-', 'ダウンロードのフォルダ', '伏せきれない']) assert.ok(!ex.includes(w), `#diag-export に「${w}」が残っている`);
  for (const w of ['ログインしていません']) assert.ok(read('src/mainlib.js').includes(`'${w}'`), w);
  // 中継の既定の回数（ヘルプの「初めは 5 回」・中継の上限の記事の 5 回・30 回）
  const cfg = read('relay/config.mjs');
  assert.ok(cfg.includes('dailyUserReport: 5,') && cfg.includes('dailyAllReport: 30,'), '報告の回数の既定が変わった（ヘルプも直す）');
  const lim = art('admin/relay-limits');
  for (const w of ['| 1人の1日のバグの報告（0.22.3 から。アプリの ［バグを報告する］） | 5 回 |', '| 全員の1日のバグの報告（0.22.3 から） | 30 回 |', '`DAILY_USER_REPORT`', '`DAILY_ALL_REPORT`',
    `「${toast('fail', { why: 'daily-cap' })}」`]) assert.ok(lim.includes(w), `admin/relay-limits に「${w}」が無い`);
  assert.ok(!lim.includes('ダウンロードのフォルダ'), 'admin/relay-limits にファイルの案内が残っている');
  // 記録の手がかりに足した行はコードの字
  const log = sectionOf(t, '### 記録に残る手がかり {#diag-log}');
  assert.ok(log.includes(`「${lib.engReadyLine({ st: 'ready', calc: 'gpu', sec: 3.2 })}」`), '準備の記録の行の例がコードの字と違う');
  assert.ok(log.includes('「文字起こしの状態: 最初の区間 8 秒」') && read('src/main.js').includes('engineLog(`文字起こしの状態: 最初の区間 ${meeting.firstSec} 秒`);'), '最初の区間の記録の行がコードの字と違う');
  assert.ok(log.includes('「バグの報告を送った（受付 #123・分けた数 3・記録の行 812）」') && read('src/main.js').includes('engineLog(`バグの報告を送った（受付 #${st.issue}・分けた数 ${n}・記録の行 ${st.lines}）`);'), '報告の記録の行がコードの字と違う');
});

test('Task G2: はじめかた・外観・slow-pc・offline は［バグを報告する］を案内し、#diag へのリンク。CHANGELOG の 0.22.3 の節は前のボタンを今の機能として書かない', T, () => {
  for (const [ref, w] of [['start/getting-started', '［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください（0.22.3 から）'], ['settings/appearance', '- 左の列のいちばん下の ［バグを報告する］ を押すと、'],
    ['settings/appearance', '「最後に送った報告: 受付 #123（12/15 10:31）」'],
    ['trouble/slow-pc', '［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください（0.22.3 から。[遅い・できないときに知らせる](trouble/transcription-stops.md#diag)）'],
    ['trouble/slow-pc', '出た受付の番号（「受付 #123」のように）と「遅い」ことを Teams の NaTsu のチャンネルに書いてください'],
    ['settings/offline', '（［バグを報告する］ で送る今の状態にも「省エネの絞り 外した」と入ります）']]) {
    const t = art(ref);
    assert.ok(t.includes(w), `${ref} に「${w}」が無い`);
    assert.match(t, ['settings/appearance', 'start/getting-started', 'trouble/slow-pc'].includes(ref) ? /^updated: 2026-12-(?:1[5-9]|2\d|3[01])$/m : /^updated: 2026-12-15$/m, `${ref} の updated を直していない`);   // 0.22.3 SU で意図して変えた: 外観は「起動と終了」の節で進んだ。D239: はじめかたは相手の声の節で進んだ。slow-pc はハラスメントチェックの行で進んだ
  }
  assert.ok(art('settings/appearance').includes('設定の画面の使い方（ⓘ の説明・検索・［バグを報告する］）'), '外観の description');
  const cl = read('CHANGELOG.md').replace(/\r\n?/g, '\n');
  const sec = cl.slice(cl.indexOf('\n## natsu-v0.22.3'), cl.indexOf('\n## natsu-v0.22.2'));
  assert.ok(!/［(?:状態をコピー|診断を書き出す)］/.test(sec), 'CHANGELOG の 0.22.3 の節に前のボタンが［…］で残っている');
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: ファイル（natsu-diag-）を外し、状態の行の字を短くした
  for (const w of ['［バグを報告する］', '「受付 #123」', 'ファイルには書き出しません', '議事録の題名と中身・会議の種類は送りません', '最初の区間を約 8 秒で区切る', '開始から 10〜30 秒ほど',
    '最初の区間を約 20 秒', '「準備しています（12 秒）」', '「状態をコピー」は、［バグを報告する］に置き換えました', '「最後に送った報告: 受付 #123（12/15 10:31）」', '担当の Slack']) assert.ok(sec.includes(w), `CHANGELOG の 0.22.3 の節に「${w}」が無い`);
  assert.ok(!sec.includes('natsu-diag'), 'CHANGELOG の 0.22.3 の節にファイルの案内が残っている');
  assert.ok(cl.includes('\n## natsu-v0.22.3 （2026-12-24）\n'), 'CHANGELOG の見出しの形（日付は公開の commit で替えてよい）');
});

// ---------------------------------------------------------------- 足した画面
// 0.22.3 で意図して変えた（取り直し待ちを空にする commit。持ち主の問い「この画面を 0.22.3 の新しい基準にしてよいですか？」への答え「OK」（2026-12-15））: 足した画面も
// CI run 49472079336（a5af0b62）の artifact `shots` の .after.png をバイトのまま基準にし、取り直し待ちを空に戻したので、取り直し待ちに無く基準があることを見る
test('Task G2: 足した画面（エンジンの準備の4枚・知らせの2枚）の答えは main の形・画面の字・lib.reportToast の字で、基準がある（取り直し待ちを空にする commit で基準にした）', T, () => {
  const SH = require('../tools/shots/screens');
  const by = (n) => SH.SCREENS.find((s) => s.name === n);
  const eng = (n) => by(n).answers['koeApp.meetingStatus'];
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の「作ったときの裁定（持ち主の答えと点検の直し。Task AN）」）で意図して変えた: 送れずファイルに書いた知らせは送れない知らせ（settings-report-fail-dark）に替え、最後に送った報告の行の1枚を足した
  const NEW = ['live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light', 'settings-report-sent-light', 'settings-report-fail-dark', 'settings-report-last-dark'];
  // D241（計画 docs/plans/2026-12-25-type-asks.md）で意図して変えた: 会議の種類の行がボタンになり、エンジンの準備の4枚はもう一度取り直し待ち。基準を差し替えるときに、AGAIN を外す
  const AGAIN = NEW.filter((n) => n.startsWith('live-engine-'));
  for (const n of NEW) {
    assert.ok(by(n) && SH.RETAKE.has(n) === AGAIN.includes(n), `${n} が撮る画面に無いか、取り直し待ちに残っている`);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} の基準が無い`);
  }
  const ST = { 'live-engine-starting-light': { st: 'starting' }, 'live-engine-ready-gpu-light': { st: 'ready', calc: 'gpu' },
    'live-engine-ready-cpu-dark': { st: 'ready', calc: 'cpu', gpuFail: true }, 'live-engine-failed-light': { st: 'failed', code: 'timeout' } };
  for (const [n, e] of Object.entries(ST)) {
    const m = eng(n);
    assert.deepStrictEqual(m.stt.eng, e, n);
    assert.deepStrictEqual([m.active, m.paused, m.segments.length, m.stt.route, 'lastTextAt' in m.stt, m.stt.segSec], [true, false, 0, 'local', false, 30], n);
  }
  assert.deepStrictEqual(Object.keys(ST).map((n) => eng(n).stt.firstSec), [8, 8, 20, 8], '最初の区間は 8 秒（CPU だけの PC は 20 秒: lib.firstSegSecOf）');
  assert.strictEqual(lib.firstSegSecOf({ cloud: false, cpuOnly: true }), 20);
  assert.strictEqual(SH.FIXED_NOW - eng('live-engine-starting-light').startedAt, 12000, '準備している間の秒（12 秒）');
  assert.strictEqual(by('settings-report-sent-light').answers['koeApp.bugReport'].text, lib.reportToast('sent', { issue: 123 }));
  assert.strictEqual(by('settings-report-fail-dark').answers['koeApp.bugReport'].text, lib.reportToast('fail', { why: 'login' }));
  const last = lib.reportLastText({ issue: 123, at: SH.FIXED_NOW }, 540);
  assert.strictEqual(by('settings-report-sent-light').answers['koeApp.bugReport'].reportLast, last);
  assert.strictEqual(by('settings-report-last-dark').answers['koeApp.appVersion'].reportLast, last);
});

// ---------------------------------------------------------------- 設計書と計画
test('Task G2: 設計書に D232〜D234（持ち主の答えの字）と D25・D229・SEC6 の書き添え', T, () => {
  const d = read('docs/plans/natsu-design.md');
  const lines = d.split('\n');
  const H = '## 利用者が決めたこと（［バグを報告する］と最初の数秒。直しの版 0.22.3 に足した2つ。2026-12-14）';
  const sec = d.slice(d.indexOf(H), d.indexOf('\n## 作り方（Superpowers の進め方。すべての回で必ず使う）'));
  assert.ok(sec.length > 100 && d.indexOf('## 利用者が決めたこと（PC の中の文字起こしの記録と省エネの絞り。直しの版 0.22.3。2026-12-13）') < d.indexOf(H), '設計書に足した2つの節が 0.22.3 の節の後に無い');
  for (const [n, aqs] of [['D232', ['「［バグを報告する］1 つだけにする（送れないときはファイルに書き出す）」', '「押したらすぐ送る」', 'AQPR-1「', 'AQPR-5「', '1 人 1 日 5 回、全体 1 日 30 回（おすすめ）」']],
    ['D233', ['「(a)＋(b) エンジンの準備の知らせと、最初の区切りを短く（おすすめ）」', 'AQPR-10「', '「8 秒（おすすめ）」', '「出さない。最初の短い区切りが確かめになる（おすすめ）」', 'AQPR-12「']],
    ['D234', ['AQPR-9「［バグを報告する］に置き換え、古い版の人向けに 1 段だけ残す（おすすめ）」', 'AQPR-13「']]]) {
    const row = lines.find((l) => l.startsWith(`| ${n} |`));
    assert.ok(row && sec.includes(row), `設計書の足した2つの節に ${n} が無い`);
    assert.strictEqual(row.split('|').length, 5, `${n} の行の欄の数`);
    for (const aq of aqs) assert.ok(row.includes(aq), `${n} に持ち主の答え ${aq} が無い`);
  }
  assert.ok(lines.find((l) => l.startsWith('| D234 |')).includes('G2-R1〜G2-R12'), 'D234 に Task G2 の裁定の番号が無い');
  for (const [k, w] of [['D25', '0.22.3 の書き添え: 持ち主の答え AQPR-12'], ['D229', '0.22.3 の書き添え（同じ版で足した D232）']]) {
    const row = lines.find((l) => l.startsWith(`| ${k} |`));
    assert.ok(row && row.includes(w) && row.split('|').length === 5, `${k} に書き添え（${w}）が無い`);
  }
  assert.ok(lines.find((l) => l.startsWith('- **SEC6（第1d回）:**')).includes('0.22.3 の書き添え（D232）'), 'SEC6 に書き添えが無い');
});

// 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R1〜AN-R19。持ち主の答え（2026-12-15））で意図して変えた: 計画の今の状態は Task AN の後。字の一覧は
// Task AN の後の今の字（★ が Task AN で変えた行）。問いは AQ2213-16（字の OK）と AQ2213-19（中継の字を main へ入れる順）、答えた AQ2213-15・17・18 と受付の番号の行はそのままの字で記録。
// 設定の説明は答えのとおり「（既定30秒。最初は約8秒）」
test('Task G2・Task AN: 計画の今の状態・裁定 G2-R1〜G2-R12・AN-R1〜AN-R19・持ち主の答え（2026-12-15）・字の一覧（コードの字と ★）・問い。0.22.3 の計画の頭に書き添え', T, () => {
  const plan = read('docs/plans/2026-12-14-private-report.md');
  assert.ok(plan.split('\n').slice(0, 8).join('\n').includes('Task AN の後'), '計画の今の状態が Task AN の後でない');
  assert.ok(plan.includes('\n## 作ったときの裁定（Task G2。2026-12-15）\n'), '計画に Task G2 の裁定の節が無い');
  for (let i = 1; i <= 12; i++) assert.ok(plan.includes(`- **G2-R${i}（`), `計画に G2-R${i} が無い`);
  assert.ok(plan.includes('\n## 作ったときの裁定（持ち主の答えと点検の直し。Task AN。2026-12-15）\n'), '計画に Task AN の裁定の節が無い');
  for (let i = 1; i <= 19; i++) assert.ok(plan.includes(`- **AN-R${i}（`), `計画に AN-R${i} が無い`);
  // 持ち主の答え（そのまま）
  const ans = plan.slice(plan.indexOf('### 字の問いの答え（2026-12-15。'), plan.indexOf('## 受けた失うもの'));
  for (const w of ['「「最初は約 8 秒」に直す（おすすめ）」', '「「ローカル AI の…」にそろえる（おすすめ）」', '「バグを報告するが機能しなかったら諦めます」',
    '「ファイルは書かず、「送れませんでした（理由）。つながってからもう一度」だけ知らせる（おすすめ）」', '「送った後、ボタンの横に「最後に送った報告: 受付 #123（時刻）」を出す（おすすめ）」']) assert.ok(ans.includes(w), `持ち主の答えに ${w} が無い`);
  const at = plan.indexOf('\n## 0.22.3 に足した字の一覧（持ち主の OK 待ち）\n');
  assert.ok(at > 0, '字の一覧が無い');
  const list = plan.slice(at);
  // アプリの字はコードの字（例の値を入れた形）
  const T2 = (k, o) => lib.reportToast(k, o);
  for (const w of [T2('sent', { issue: 123 }), T2('partial', { issue: 123, k: 2, n: 3, why: 'timeout', resume: true }), T2('partial', { issue: 123, k: 2, n: 3, why: 'gh-down' }),
    ...['login', 'offline', 'timeout', 'busy', 'daily-cap', 'denied', 'server'].map((why) => T2('fail', { why })), T2('again', { issue: 123 }), T2('x', {}),
    lib.reportLastText({ issue: 123, at: Date.parse('2026-12-15T01:31:00Z') }, 540),
    '送っています…', '押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せたもの）とメールアドレスを NaTsu の担当に送ります。議事録の題名と中身は送りません',
    lib.engReadyLine({ st: 'ready', calc: 'gpu', sec: 3.2 }), lib.engReadyLine({ st: 'ready', calc: 'cpu', gpuFail: true, sec: 3.2 }), lib.engReadyLine({ st: 'failed', code: 'timeout', sec: 90.4 }),
    '文字起こしの状態: 最初の区間 8 秒', 'バグの報告を送った（受付 #123・分けた数 3・記録の行 812）', 'バグの報告の一部だけ送った（受付 #123・2/3）', 'バグの報告を送れなかった（login）',
    '文字起こし中（この PC）・準備しています（12 秒）', '文字起こし中（この PC）・準備できました（GPU）・最初の文字を待っています', '文字起こし（この PC）: 準備できません（起動が 90 秒で終わりません）。録音は続いています',
    '発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）', '発言を待っています…（最初の結果は開始から 30 秒〜1 分ほどで表示されます）', '聞き取り中…（最初は約 8 秒ぶん、その後は約 30 秒ぶんずつ文字になります）',
    '短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初は約8秒）。', 'ローカル AI のエンジン: ', 'ローカル AI の計算: ', '（ローカル AI: ', '作った時刻: ', '- 送信の ID: ', '本人には、もう一度押すよう知らせました。',
    'この PC の中で作りました。入れたのは、状態・文字起こしに関わる設定の値・']) assert.ok(list.includes(w), `字の一覧に「${w.slice(0, 40)}…」が無い`);
  assert.ok((list.match(/★/g) || []).length >= 20, '字の一覧に Task AN で変えた行の ★ が少ない');
  for (const h of ['### A. ［バグを報告する］', '### B. 最初の数秒', '### C. 記録（engine.log）', '### D. CHANGELOG', '### E. ヘルプ', '### F. INSTALL・README', '### 持ち主への問い（字。選択式。おすすめを先頭に）']) {
    assert.ok(list.includes(`\n${h}`), `字の一覧に「${h}」が無い`);
  }
  for (const q of ['AQ2213-16', 'AQ2213-19']) assert.ok(list.includes(`- **${q}（`), `字の一覧の問いに ${q} が無い`);
  // 字の一覧の CHANGELOG は CHANGELOG の節と同じ字（★ を外して）
  const cl = read('CHANGELOG.md').replace(/\r\n?/g, '\n');
  const sec = cl.slice(cl.indexOf('## natsu-v0.22.3'), cl.indexOf('\n## natsu-v0.22.2'));
  for (const l of sec.split('\n').filter((x) => x.trim())) assert.ok(list.includes(`> ${l}`) || list.includes(`> ★ ${l}`), `字の一覧の CHANGELOG に「${l.slice(0, 30)}…」が無い`);
  // 答えのとおり、設定の説明は「最初は約8秒」
  assert.ok(app.includes('<div class="desc">短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初は約8秒）。</div>'), '設定の説明が答え（AQ2213-18）のとおりでない');
  const p223 = read('docs/plans/2026-12-13-0.22.3.md');
  const head223 = p223.split('\n').slice(0, 8).join('\n');
  assert.ok(head223.includes('書き添え（2026-12-15。Task G2）') && head223.includes('書き添え（2026-12-15。Task AN）'), '0.22.3 の計画の頭に Task G2・Task AN の書き添えが無い');
});
