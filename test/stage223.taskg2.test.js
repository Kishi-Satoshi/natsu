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
  assert.ok(app.includes('title="押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せた物）とメールアドレスを担当に送ります。議事録の中身は送りません"'), 'ボタンの説明が変わった（字の一覧も直す）');
  assert.ok(app.includes("label.textContent = '送っています…';"), '送っている間の字が変わった（ヘルプの「送っています…」も直す）');
  const main = read('src/main.js');
  assert.ok(main.includes('［設定］の左の列の下の［バグを報告する］を押してください。`'), '知らせ backupStale の字が変わった（字の一覧も直す）');
});

// ---------------------------------------------------------------- RT-2
test('RT-2: ヘルプ record/status-line に準備の3つの字（画面の字そのもの）・理由の6つ・GPU／CPU の括弧・「最初は約 8 秒」・待ちの字。値はコードの値', T, () => {
  const t = art('record/status-line');
  assert.match(t, /^updated: 2026-12-15$/m);
  const first = sectionOf(t, '### 最初の文字が出るまで {#first}');
  assert.ok(first.length > 100, 'status-line に「最初の文字が出るまで」の節が無い');
  for (const w of ['「文字起こし中（この PC）・文字起こしを準備しています（12 秒）」', '「文字起こし中（この PC）・文字起こしの準備ができました（GPU）・最初の文字を待っています」',
    '「文字起こし中（この PC）・文字起こしを準備できません（起動が 90 秒で終わりません）」', '「（GPU）」「（CPU）」「（CPU。GPU を使えませんでした）」',
    '「起動が 90 秒で終わりません」「エンジンが止まりました」「エンジンを起動できません」「ポートを別のアプリが使っています」「ポートの設定を確かめてください」「ローカル AI がまだありません」',
    '](trouble/transcription-stops.md#not-ready)', 'クラウドで文字起こしする会議には、準備の様子は出ません']) assert.ok(first.includes(w), `#first に「${w}」が無い`);
  // 画面の字そのもの（app.html の sttEngText と ENG_FAIL_TEXT・ENG_CALC_TEXT）
  for (const w of ["return `文字起こしを準備しています（${sec} 秒）`;", '`文字起こしの準備ができました${', '・最初の文字を待っています`', '`文字起こしを準備できません（${',
    "timeout: '起動が 90 秒で終わりません'", "exit: 'エンジンが止まりました'", "start: 'エンジンを起動できません'", "busy: 'ポートを別のアプリが使っています'",
    "port: 'ポートの設定を確かめてください'", "missing: 'ローカル AI がまだありません'", "gpu: '（GPU）'", "cpu: '（CPU）'", "cpuFail: '（CPU。GPU を使えませんでした）'",
    "const head = `文字起こし中（${s.route === 'cloud' ? 'クラウド' : 'この PC'}）`;"]) assert.ok(app.includes(w), `app.html に「${w}」が無い（ヘルプも直す）`);
  const line = sectionOf(t, '## 状態の行 {#line}');
  for (const w of ['最初の区間は約 8 秒で区切るので、最初の文字はふつう開始から 10〜30 秒ほどで出ます', '遅い PC と、CPU だけで文字起こしする PC は、最初の区間も約 20 秒です',
    '設定の長さ（既定 30 秒。長くても 90 秒）ずつです']) assert.ok(line.includes(w), `#line に「${w}」が無い`);
  assert.ok(!t.includes('最初の1回は 20 秒'), 'status-line に前の「最初の1回は 20 秒」が残っている');
  const wave = sectionOf(t, '## 音の波と「聞き取り中」 {#wave}');
  for (const w of ['「聞き取り中…（最初は約 8 秒、その後は約 15 秒ごとに文字になります）」', '「発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）」']) assert.ok(wave.includes(w), `#wave に「${w}」が無い`);
  assert.ok(app.includes("d.textContent = '発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）';"), '空の待ちの字が変わった（ヘルプも直す）');
  assert.ok(app.includes('`（最初は約 ${first} 秒、その後は約 ${sec} 秒ごとに文字になります）`'), 'いちばん下の待ちの字が変わった（ヘルプも直す）');
  // 値（8 秒・遅い PC と CPU だけの PC は 20 秒）
  assert.strictEqual(lib.firstSegSecOf({ cloud: true }), 8);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false }), 8);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false, paceSlow: true }), 20);
  assert.strictEqual(lib.firstSegSecOf({ cloud: false, cpuOnly: true }), 20);
  // README の機能の行も同じ
  assert.ok(read('README.md').includes('最初の区間は約 8 秒で区切って早く結果を出す。遅い PC と CPU だけの PC は約 20 秒。0.22.3 から。'), 'README の機能の行');
  assert.ok(!read('README.md').includes('最初の1回は20秒'), 'README に前の「最初の1回は20秒」が残っている');
});

test('RT-2（F8）: transcription-stops に「文字起こしを準備できません」と出たときの節（理由の6つ・録音は続く・帯・［バグを報告する］）', T, () => {
  const t = art('trouble/transcription-stops');
  const nr = sectionOf(t, '## 「文字起こしを準備できません」と出たとき {#not-ready}');
  assert.ok(nr.length > 100 && t.indexOf('{#not-ready}') < t.indexOf('{#diag}'), '#not-ready の節が #diag の前に無い');
  for (const w of ['「起動が 90 秒で終わりません」', '「エンジンが止まりました」', '「エンジンを起動できません」', '「ローカル AI がまだありません」', '「ポートを別のアプリが使っています」',
    '「ポートの設定を確かめてください」', '録音はそのまま続きます', '](trouble/banners.md)', '［バグを報告する］', '「ポート」']) assert.ok(nr.includes(w), `#not-ready に「${w}」が無い`);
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
  for (const w of ['［バグを報告する］を押したときだけ', 'NaTsu の版・今の状態・文字起こしに関わる設定の値・直近 7 日の文字起こしとエンジンの記録（場所と名前を伏せた物）', 'Access で確かめた送った人のメールアドレス',
    '報告専用の非公開のリポジトリの issue', 'Slack に知らせます', '議事録の題名と中身は送りません', 'ダウンロードのフォルダにファイルで書き出します', '「バグの報告の受け口（手順 R）」']) assert.ok(b.includes(w), `README の何がどこへ送られるかに「${w}」が無い`);
  assert.ok(sent.includes('- **送らないもの:** 録音の控え（`segbuf/`）・議事録・設定（バグの報告の、文字起こしに関わる値のほか）・PC のファイル。'), 'README の送らないものが報告と食い違う');
});

// ---------------------------------------------------------------- ［バグを報告する］の案内の字
test('Task G2: transcription-stops の［バグを報告する］の節の引いた字は lib.reportToast の字・送っている間の字。届く先・回数・30 秒・10 分・ファイルの見方', T, () => {
  const t = art('trouble/transcription-stops');
  const ex = sectionOf(t, '### ［バグを報告する］ {#diag-export}');
  const toast = (k, o) => lib.reportToast(k, o);
  assert.ok(ex.includes(`「${toast('file', { why: 'login', name: 'natsu-diag-20261213-103105.txt' })}」`), '送れなかった知らせの例がコードの字と違う');
  assert.ok(ex.includes(`「${toast('again', { issue: 123 })}」`), '30 秒の内の知らせがコードの字と違う');
  assert.ok(toast('sent', { issue: 123, lines: 812 }).startsWith('バグの報告を送りました（受付 #123）。') && ex.includes('「バグの報告を送りました（受付 #123）。…」'), '送れた知らせの頭がコードの字と違う');
  assert.ok(toast('partial', { issue: 123, k: 2, n: 3, name: 'natsu-diag-20261213-103105.txt' }).startsWith('バグの報告の一部（2/3）だけ送れました（受付 #123）。') && ex.includes('「バグの報告の一部（2/3）だけ送れました（受付 #123）。…」'), '一部だけの知らせの頭がコードの字と違う');
  for (const w of ['押すとすぐ送ります（送る前に見せる画面はありません）', '「送っています…」', 'ログインしているメールアドレス', '送らないもの: 議事録の題名と文・会議の種類・ほかの記録の行',
    'NaTsu の担当だけが見られる報告専用の置き場所', '10 分の内にもう一度押すと、続きから送ります', '送れた後 30 秒の内にもう一度押すと', '（初めは 5 回）',
    '`natsu-diag-<年月日>-<時分秒>.txt`', 'そのファイルを選んだ形でフォルダが開きます', '**送る前に、ファイルを開いて中を見てください。**']) assert.ok(ex.includes(w), `#diag-export に「${w}」が無い`);
  for (const w of ['ログインしていません']) assert.ok(read('src/mainlib.js').includes(`'${w}'`), w);
  // 中継の既定の回数（ヘルプの「初めは 5 回」・中継の上限の記事の 5 回・30 回）
  const cfg = read('relay/config.mjs');
  assert.ok(cfg.includes('dailyUserReport: 5,') && cfg.includes('dailyAllReport: 30,'), '報告の回数の既定が変わった（ヘルプも直す）');
  const lim = art('admin/relay-limits');
  for (const w of ['| 1人の1日のバグの報告（0.22.3 から。アプリの ［バグを報告する］） | 5 回 |', '| 全員の1日のバグの報告（0.22.3 から） | 30 回 |', '`DAILY_USER_REPORT`', '`DAILY_ALL_REPORT`',
    `「${toast('file', { why: 'daily-cap' }).replace(/代わりに.*$/, '')}…」`]) assert.ok(lim.includes(w), `admin/relay-limits に「${w}」が無い`);
  // 記録の手がかりに足した行はコードの字
  const log = sectionOf(t, '### 記録に残る手がかり {#diag-log}');
  assert.ok(log.includes(`「${lib.engReadyLine({ st: 'ready', calc: 'gpu', sec: 3.2 })}」`), '準備の記録の行の例がコードの字と違う');
  assert.ok(log.includes('「文字起こしの状態: 最初の区間 8 秒」') && read('src/main.js').includes('engineLog(`文字起こしの状態: 最初の区間 ${meeting.firstSec} 秒`);'), '最初の区間の記録の行がコードの字と違う');
  assert.ok(log.includes('「バグの報告を送った（受付 #123・分けた数 3・記録の行 812）」') && read('src/main.js').includes('engineLog(`バグの報告を送った（受付 #${st.issue}・分けた数 ${n}・記録の行 ${st.lines}）`);'), '報告の記録の行がコードの字と違う');
});

test('Task G2: はじめかた・外観・slow-pc・offline は［バグを報告する］を案内し、#diag へのリンク。CHANGELOG の 0.22.3 の節は前のボタンを今の機能として書かない', T, () => {
  for (const [ref, w] of [['start/getting-started', '［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください（0.22.3 から）'], ['settings/appearance', '- 左の列のいちばん下の ［バグを報告する］ を押すと、'],
    ['trouble/slow-pc', '［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください（0.22.3 から。[遅い・できないときに知らせる](trouble/transcription-stops.md#diag)）'],
    ['settings/offline', '（［バグを報告する］ で送る今の状態にも「省エネの絞り 外した」と入ります）']]) {
    const t = art(ref);
    assert.ok(t.includes(w), `${ref} に「${w}」が無い`);
    assert.match(t, /^updated: 2026-12-15$/m, `${ref} の updated を直していない`);
  }
  assert.ok(art('settings/appearance').includes('設定の画面の使い方（ⓘ の説明・検索・［バグを報告する］）'), '外観の description');
  const cl = read('CHANGELOG.md').replace(/\r\n?/g, '\n');
  const sec = cl.slice(cl.indexOf('\n## natsu-v0.22.3'), cl.indexOf('\n## natsu-v0.22.2'));
  assert.ok(!/［(?:状態をコピー|診断を書き出す)］/.test(sec), 'CHANGELOG の 0.22.3 の節に前のボタンが［…］で残っている');
  for (const w of ['［バグを報告する］', '「受付 #123」', 'natsu-diag-（日時）.txt', '議事録の題名と中身・会議の種類は送りません', '最初の区間を約 8 秒で区切る', '開始から 10〜30 秒ほど',
    '最初の区間を約 20 秒', '「文字起こしを準備しています（12 秒）」', '「状態をコピー」は、［バグを報告する］に置き換えました']) assert.ok(sec.includes(w), `CHANGELOG の 0.22.3 の節に「${w}」が無い`);
  assert.ok(cl.includes('\n## natsu-v0.22.3 （2026-12-14）\n'), 'CHANGELOG の見出しの形（日付は公開の commit で替えてよい）');
});

// ---------------------------------------------------------------- 足した画面
test('Task G2: 足した画面（エンジンの準備の4枚・知らせの2枚）の答えは main の形・画面の字・lib.reportToast の字で、取り直し待ち（まだ基準が無い）', T, () => {
  const SH = require('../tools/shots/screens');
  const by = (n) => SH.SCREENS.find((s) => s.name === n);
  const eng = (n) => by(n).answers['koeApp.meetingStatus'];
  const NEW = ['live-engine-starting-light', 'live-engine-ready-gpu-light', 'live-engine-ready-cpu-dark', 'live-engine-failed-light', 'settings-report-sent-light', 'settings-report-file-dark'];
  for (const n of NEW) {
    assert.ok(by(n) && SH.RETAKE.has(n), `${n} が撮る画面か取り直し待ちに無い`);
    assert.ok(!fs.existsSync(path.join(ROOT, 'test', 'shots', 'win32', `${n}.png`)), `${n} に、取り直し待ちなのに基準がある（作っていない基準を置かない）`);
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
  assert.strictEqual(by('settings-report-sent-light').answers['koeApp.bugReport'].text, lib.reportToast('sent', { issue: 123, lines: 812 }));
  assert.strictEqual(by('settings-report-file-dark').answers['koeApp.bugReport'].text, lib.reportToast('file', { why: 'login', name: 'natsu-diag-20261018-090000.txt' }));
  assert.ok(lib.DIAG_NAME_RE.test('natsu-diag-20261018-090000.txt'));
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

test('Task G2: 計画の今の状態・裁定 G2-R1〜G2-R12・字の一覧（ボタン・知らせ・記録・準備の字・ヘルプの前 → 後）・問い AQ2213-18。0.22.3 の計画の頭に書き添え', T, () => {
  const plan = read('docs/plans/2026-12-14-private-report.md');
  assert.ok(plan.split('\n').slice(0, 8).join('\n').includes('Task G2 を作った'), '計画の今の状態が Task G2 の後でない');
  assert.ok(plan.includes('\n## 作ったときの裁定（Task G2。2026-12-15）\n'), '計画に Task G2 の裁定の節が無い');
  for (let i = 1; i <= 12; i++) assert.ok(plan.includes(`- **G2-R${i}（`), `計画に G2-R${i} が無い`);
  const at = plan.indexOf('\n## 0.22.3 に足した字の一覧（持ち主の OK 待ち）\n');
  assert.ok(at > 0, '字の一覧が無い');
  const list = plan.slice(at);
  // アプリの字はコードの字（例の値を入れた形）
  const T2 = (k, o) => lib.reportToast(k, o);
  for (const w of [T2('sent', { issue: 123, lines: 812 }), T2('partial', { issue: 123, k: 2, n: 3, name: 'natsu-diag-20261215-103105.txt' }), T2('partial', { issue: 123, k: 2, n: 3 }),
    T2('partial-nofile', { issue: 123, k: 2, n: 3, code: 'write' }), T2('file', { why: 'login', name: 'natsu-diag-20261215-103105.txt' }), T2('file', { why: 'login' }),
    T2('nofile', { why: 'login', code: 'write' }), T2('again', { issue: 123 }), T2('x', {}),
    'ログインしていません', 'インターネットにつながっていません', 'このメールアドレスでは使えません', '今日の報告の回数の上限です', '前の報告をまだ送っています', '中継につながりません', '中継が受け付けませんでした',
    '送っています…', '押すとすぐ、NaTsu の版・今の状態・文字起こしの設定と記録（場所と名前を伏せた物）とメールアドレスを担当に送ります。議事録の中身は送りません',
    lib.engReadyLine({ st: 'ready', calc: 'gpu', sec: 3.2 }), lib.engReadyLine({ st: 'ready', calc: 'cpu', gpuFail: true, sec: 3.2 }), lib.engReadyLine({ st: 'failed', code: 'timeout', sec: 90.4 }),
    '文字起こしの状態: 最初の区間 8 秒', 'バグの報告を送った（受付 #123・分けた数 3・記録の行 812）', 'バグの報告の一部だけ送った（受付 #123・2/3）', 'バグの報告を送れなかった（login）',
    '文字起こし中（この PC）・文字起こしを準備しています（12 秒）', '文字起こし中（この PC）・文字起こしの準備ができました（GPU）・最初の文字を待っています',
    '発言を待っています…（最初の結果は開始から 10〜30 秒ほどで表示されます）', '聞き取り中…（最初は約 8 秒、その後は約 30 秒ごとに文字になります）',
    'この PC の中で作りました。入れたのは、状態・文字起こしに関わる設定の値・']) assert.ok(list.includes(w), `字の一覧に「${w.slice(0, 40)}…」が無い`);
  for (const h of ['### A. ［バグを報告する］', '### B. 最初の数秒', '### C. 記録（engine.log）', '### D. CHANGELOG', '### E. ヘルプ（前 → 後）', '### F. INSTALL・README（前 → 後）', '### 持ち主への問い（字。選択式。おすすめを先頭に）']) {
    assert.ok(list.includes(`\n${h}`), `字の一覧に「${h}」が無い`);
  }
  for (const q of ['AQ2213-15', 'AQ2213-16', 'AQ2213-17', 'AQ2213-18']) assert.ok(list.includes(`- **${q}（`), `字の一覧の問いに ${q} が無い`);
  const q18 = list.slice(list.indexOf('- **AQ2213-18（'));
  for (const w of ['（既定30秒。最初の1回は20秒）', 'おすすめ', '失うもの', '40 字']) assert.ok(q18.includes(w), `AQ2213-18 に「${w}」が無い`);
  // 問いの答えが来るまで、設定の説明は今の字のまま（FT-R11）
  assert.ok(app.includes('<div class="desc">短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初の1回は20秒）。</div>'), '持ち主の答えの前に設定の説明を変えた（AQ2213-18）');
  const p223 = read('docs/plans/2026-12-13-0.22.3.md');
  assert.ok(p223.split('\n').slice(0, 6).join('\n').includes('書き添え（2026-12-15。Task G2）'), '0.22.3 の計画の頭に Task G2 の書き添えが無い');
});
