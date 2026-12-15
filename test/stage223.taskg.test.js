/*
 * stage223.taskg.test.js — 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G・「作ったときの裁定（Task G。2026-12-14）」）: 版と案内の字
 * - 版 0.22.3（Electron は 45.5.0 のまま）と、CHANGELOG の 0.22.3 の節（頭・字のまま・計画の番号とコードの名前を写さない・引いた［…］と画面の字は src/ にある）。
 * - ヘルプ: trouble/transcription-stops の「遅い・できないときに送ってほしいもの」（［診断を書き出す］・0.22.2 までの版・記録の手がかり・CPU の時間の読み方）、
 *   settings/offline の「電池と省エネ」、trouble/slow-pc・start/getting-started・settings/appearance の足した字。引いたアプリの字と記録の行はコードの字のまま。
 * - INSTALL・README の足した行。設計書（版の表・D227〜D231・D126・D207・採るもの 6 の書き添え）と 0.22.2 の計画の書き添え。
 * - この計画の Task G の裁定・字の一覧（CHANGELOG の字が一覧にある）・問い AQ2213-15〜AQ2213-17。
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
// 見出し（## か ###）から、同じ段か上の段の次の見出しまで
const sectionOf = (text, head) => {
  const i = text.indexOf(head);
  if (i < 0) return '';
  const level = head.match(/^#+/)[0].length;
  const rest = text.slice(i + head.length);
  const m = rest.match(new RegExp(`\\n#{1,${level}} `));
  return head + (m ? rest.slice(0, m.index) : rest);
};
const app = () => read('src/renderer/app.html');
const src = () => ['src/renderer/app.html', 'src/main.js', 'src/mainlib.js', 'src/settings.js'].map(read).join('\n');

// 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の Task G2・R8・AQPR-9・F7）で意図して変えた: ［診断を書き出す］と［状態をコピー］の2行を［バグを報告する］の3行に置き換え、
// 最初の数秒の2行を足し、記録の手がかりの行の終わりに準備の様子と報告を足した（ほかの行は Task G の字のまま）
const CL_223 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **［設定］の左の列のいちばん下に、［バグを報告する］を置きました。** 困ったときに押すと、すぐに NaTsu の担当に届きます（送る前に見せる画面はありません）。送るのは、NaTsu の版と今の状態・文字起こしに関わる設定の値・直近 7 日の文字起こしとエンジンの記録（0.22.3 からの記録のうち、文字起こし・エンジン・電源・GPU の行だけ）と、ログインしているメールアドレスです。記録の中のフォルダの場所・PC と利用者の名前・メールアドレス・ユーザー辞書の語は、見つけた所を伏せます。議事録の題名と中身・会議の種類は送りません。届く先は、担当だけが見られる報告専用の置き場所です。送れたら、窓の下に受付の番号（「受付 #123」のように）が出ます。',
  '- 送れないとき（ログインしていない・インターネットにつながっていない・1 日に送れる回数の上限など）は、同じ中身をダウンロードのフォルダに natsu-diag-（日時）.txt として書き出して、そのフォルダを開きます。伏せきれない字が残ることがあるので、送る前にファイルを開いて中を見てから、Teams の NaTsu のチャンネルには貼らず、NaTsu の担当に個別に送ってください。',
  '- 0.22.0 から設定の左下にあった「状態をコピー」は、［バグを報告する］に置き換えました（今の状態は報告に入ります）。報告に入る今の状態には5行足しました（ローカル AI のエンジンの形・省エネの絞りを外せたか・CPU の名前、GPU と CPU のどちらで計算したか・GPU の名前とドライバの版、最後の会議の経路の数と速さ、最後のエンジンの誤り、電源・CPU の速さの上限・メモリの空き）。',
  '- **録音を始めてから最初の文字が出るまでを短くしました。** 最初の区間を約 8 秒で区切るので、最初の文字はふつう開始から 10〜30 秒ほどで出ます（前は 30 秒〜1 分ほど）。相手の声も録る会議では、両方の声の最初の区間が約 8 秒です。2つ目からの区間の長さは今までどおりです。遅い PC と、CPU だけで文字起こしする PC は、今までどおり最初の区間を約 20 秒にします。最初の短い区間は、続く区間より少し精度が落ちることがあります。',
  '- PC の中で文字起こしする会議では、最初の文字が出るまで、録音中のページの状態の行に文字起こしの準備の様子（「文字起こしを準備しています（12 秒）」「文字起こしの準備ができました（GPU）・最初の文字を待っています」「文字起こしを準備できません（起動が 90 秒で終わりません）」など）を出します。',
  '- ローカル AI の文字起こしで困ったときの手がかりを、記録（engine.log）に足しました。エンジンの起動がどこで止まったか・エンジンが落ちたときや時間切れのときのエンジン自身の記録の終わり（フォルダの場所や名前を伏せて）・電源（電池か）と NaTsu の窓の様子・会議ごとのまとめ・GPU とドライバの版・画面のドライバのリセットの時刻・計算の時間切れのときの CPU の時間・会議ごとの文字起こしの準備の様子と最初の区間の長さ・バグの報告を送れたかです。',
  '- **ローカル AI の文字起こしのエンジンを、Windows の省エネの絞りから外すようにしました。** 電池のときや NaTsu の窓が後ろにあるときに、Windows が文字起こしの速さを落とさないようにします。電池の減りが早くなることがあります。会議のアプリが重いと感じたら、［設定］→［ローカル AI］→［詳細設定］の「電池と省エネ」の「文字起こしを省エネで遅くしない」を切ってください。変えたら、次にエンジンが起きたときから効きます。会議のアプリより後に回す決まり（優先度）は今までどおりです。',
  '- 文字起こしの動き（エンジンの起こし方・使うモデル・スレッド数・待ち時間）は、ほかには変えていません。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('Task G（0.22.3）: 版は 0.22.3（Electron は 45.5.0 のまま）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.3', '45.5.0', '>=45.5.0']);
});

test('Task G（0.22.3）: CHANGELOG の 0.22.3 の節は日付つきの見出しで頭（0.22.2 の節のすぐ上）にあり、字のまま。計画の番号・コードの名前・「`」・絵文字を写さず、引いた［…］と画面の字は src/ にある', T, () => {
  const cl = read('CHANGELOG.md').replace(/\r\n?/g, '\n');
  assert.ok(cl.split('\n').includes('## natsu-v0.22.3 （2026-12-14）'), 'CHANGELOG.md に「## natsu-v0.22.3 （2026-12-14）」の見出しが無い');
  assert.strictEqual(cl.indexOf('\n## natsu-v'), cl.indexOf('\n## natsu-v0.22.3'), '0.22.3 の節が CHANGELOG の頭に無い');
  assert.strictEqual(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.3') + 1), cl.indexOf('\n## natsu-v0.22.2'), '0.22.3 の節のすぐ下が 0.22.2 の節でない');
  const sec = cl.slice(cl.indexOf('\n## natsu-v0.22.3') + 1, cl.indexOf('\n## natsu-v0.22.2'));
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_223, '0.22.3 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\w*\d|TG\d|DG-|RF\d|D2\d\d|<!--|承認待ち|下書き|YYYY|NATSU_|EcoQoS|SetProcessInformation|PowerShell|qos|engineNoThrottle|whisper-server/.test(sec), '0.22.3 の節に計画の番号か下書きの印かコードの名前がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.22.3 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.22.3 の節に生の HTML か「`」がある');
  assert.ok(!/\p{Extended_Pictographic}/u.test(sec), '0.22.3 の節に絵文字がある');
  assert.ok(!sec.includes('PC の中の文字起こし'), '0.22.3 の節に「PC の中の文字起こし」（0.22.0 の決めたこと 6 で「ローカル AI」にそろえた）');
  const s = src();
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(s.includes(m[1]), `0.22.3 の節の［${m[1]}］が src/ に無い`);
  // 0.22.3 Task G2 で意図して変えた: ［診断を書き出す］は［バグを報告する］に置き換えた（前のボタンの名前は「状態をコピー」と［…］でなく書く）
  for (const w of ['電池と省エネ', '文字起こしを省エネで遅くしない', 'バグを報告する', '文字起こしを準備しています（', '文字起こしの準備ができました', '文字起こしを準備できません（']) assert.ok(s.includes(w), `「${w}」が src/ に無い`);
  assert.ok(!/［(?:状態をコピー|診断を書き出す)］/.test(sec), '0.22.3 の節に前のボタンを今の機能として書いている');
});

test('Task G（0.22.3）: 案内が引くアプリの字（ボタン・設定の1行・知らせ・ファイルの名前の形）は、今のコードの字（変えたら案内も直す）', T, () => {
  const a = app();
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・R8・「意図して変えるテスト」）で意図して変えた: ［状態をコピー］と［診断を書き出す］のボタン・知らせは
  // ［バグを報告する］に置き換えた（ボタンの字と知らせは test/stage223.report.main.test.js・test/stage223.report.lib.test.js）。ヘルプの案内を［バグを報告する］に
  // 書き換えるのは Task G2（R8・AQPR-9）で、それまでヘルプは前の字のまま（下のヘルプの照らしは Task G2 で直す）
  assert.ok(!a.includes('id="setStatusCopy"') && !a.includes('id="setDiagExport"') && a.includes('<span>バグを報告する</span></button>'), '左下が［バグを報告する］でない');
  assert.ok(a.includes('<h3 id="engineNoThrottleHead">電池と省エネ</h3>'), '「電池と省エネ」の見出しが変わった');
  assert.ok(a.includes('<span>文字起こしを省エネで遅くしない<br />'), '設定の行の名前が変わった');
  assert.ok(a.includes('<span class="d">Windows の省エネの絞りから外します。次にエンジンが起きたときから効きます。</span>'), '設定の説明が変わった');
  assert.ok(a.includes('<span class="d warn">※ 電池の減りが早くなることがあります。会議のアプリが重いときは切ってください。</span>'), '設定の注意が変わった');
  assert.ok(read('src/settings.js').includes("engineNoThrottle: { label: '文字起こしを省エネで遅くしない', kind: 'bool', notFalse: true }"), '設定の決まりの字が変わった');
  const lib = require('../src/mainlib');
  assert.ok(lib.DIAG_NAME_RE.test('natsu-diag-20261213-103105.txt'), 'ファイルの名前の形が変わった（ヘルプの例も直す）');
  // 引いた知らせの例の字は、今のコードの字に名前を入れた形
  // 0.22.3 Task G2（計画の R5・R8）で意図して変えた: ［診断を書き出す］の知らせは［バグを報告する］の知らせ（lib.reportToast）になった
  const t = art('trouble/transcription-stops');
  assert.ok(t.includes(`「${lib.reportToast('file', { why: 'login', name: 'natsu-diag-20261213-103105.txt' })}」`), 'ヘルプの知らせの例がコードの字と違う');
  assert.ok(t.includes('「バグの報告を送れず、ファイルにも書き出せませんでした（…）。」') && lib.reportToast('nofile', { why: 'login', code: 'write' }).startsWith('バグの報告を送れず、ファイルにも書き出せませんでした（'), 'ヘルプに失敗の字が無い');
});

// 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の R8・AQPR-9）で意図して変えた: 節 #diag は「遅い・できないときに知らせる」（［バグを報告する］）、#diag-export は
// ［バグを報告する］の節（節の印は残した: リンク切れを出さない）、#diag-old は古い版の人向けの1段だけ。ほかの照らしは test/stage223.taskg2.test.js
test('Task G（0.22.3）: trouble/transcription-stops に「遅い・できないときに知らせる」（［バグを報告する］・0.22.2 までの版・記録の手がかり・CPU の時間の読み方）。引いた記録の行の頭はコードの字', T, () => {
  const t = art('trouble/transcription-stops');
  assert.match(t, /^updated: 2026-12-15$/m);
  for (const id of ['diag', 'diag-export', 'diag-old', 'diag-log', 'cpu-time']) assert.ok(t.includes(` {#${id}}\n`), `transcription-stops に {#${id}} の見出しが無い`);
  const diag = sectionOf(t, '## 遅い・できないときに知らせる {#diag}');
  for (const w of ['だいたいの時刻・そのとき電源につないでいたか', '［バグを報告する］', '受付の番号']) assert.ok(diag.includes(w), `#diag に「${w}」が無い`);
  const ex = sectionOf(t, '### ［バグを報告する］ {#diag-export}');
  for (const w of ['ダウンロードのフォルダ', '`natsu-diag-<年月日>-<時分秒>.txt`', 'フォルダが開きます', '文字起こし・エンジン・電源・GPU の行だけ', '直近 7 日・2,000 行まで',
    '議事録の題名と文・会議の種類', '0.22.2 までの版が書いた記録の行も送りません', '「（場所）」「（利用者）」「（PC）」「（メール）」「（語）」', '伏せきれない字が残ることがあります',
    '**送る前に、ファイルを開いて中を見てください。**', 'Teams の NaTsu のチャンネルには貼らず、NaTsu の担当に個別のチャットで送ってください']) assert.ok(ex.includes(w), `#diag-export に「${w}」が無い`);
  const old = sectionOf(t, '### 0.22.2 までの版を使っているとき {#diag-old}');
  for (const w of ['`%APPDATA%\\natsu\\engine.log`', '`%APPDATA%\\natsu`', '[[Enter]]', '前の版が書いたフォルダの場所や名前が残っていることがあります',
    'チャンネルには貼らずに NaTsu の担当に個別のチャットで送ってください']) assert.ok(old.includes(w), `#diag-old に「${w}」が無い`);
  // 書き出しの頭の字・伏せた所の字はコードの字（ヘルプの説明と同じ）
  const lib = require('../src/mainlib');
  const out = lib.diagExportText({ statusText: '', settings: {}, logTail: '', now: Date.parse('2026-12-13T01:31:05Z'), tzMin: 540, names: [], dictionary: [] }).text;
  assert.ok(out.includes('伏せきれない字が残ることがあります。送る前に、このファイルを開いて中を見てください。') && out.includes('議事録の題名と文・会議の種類・ほかの記録の行は入れていません。'), '書き出しの頭の字が変わった（ヘルプも直す）');
  const m = read('src/mainlib.js');
  for (const w of ["'（場所）'", "'（利用者）'", "'（PC）'", "'（メール）'", "'（語）'"]) assert.ok(m.includes(w), `伏せた所の字 ${w} が mainlib に無い`);
  // 記録の手がかりの行の頭は src の字
  const log = sectionOf(t, '### 記録に残る手がかり {#diag-log}');
  const s = src();
  for (const w of ['文字起こしエンジン: 準備ができました（起こしてから ', '文字起こしエンジンの形: ', '文字起こしエンジン: 起動が ', 'エンジンの記録の末尾（', '計算の場の様子: 電源 ',
    'ローカル AI の文字起こしのまとめ: ', 'GPU: ', '画面のドライバのリセット: ', '文字起こしエンジン: 省エネの絞りから外す → ']) {
    assert.ok(log.includes(`「${w}`), `#diag-log に「${w}」が無い`);
    assert.ok(s.includes(w), `「${w}」が src/ に無い（ヘルプも直す）`);
  }
  assert.ok(log.includes('](settings/offline.md#power)'), '#diag-log から電池と省エネの節へのリンクが無い');
  const cpu = sectionOf(t, '### 「CPU の時間」の行の読み方 {#cpu-time}');
  assert.ok(cpu.includes(`「${lib.cpuTimeLine(12345, 12445, 4)}」`), 'CPU の時間の行の例がコードの字と違う');
  for (const w of ['「スレッド数 × 4 秒」', '1 割に満たない', 'GPU の計算を待っているか、止まっている見込み', 'CPU で計算している見込み', 'この読み方は見込みです']) assert.ok(cpu.includes(w), `#cpu-time に「${w}」が無い`);
});

test('Task G（0.22.3）: settings/offline の「電池と省エネ」は #when の後・#gpu の前で、EcoQoS・優先度はそのまま・電池・切る所・次にエンジンが起きたときから（いつ起きるか）・no-ps・見方を書く', T, () => {
  const t = art('settings/offline');
  assert.match(t, /^updated: 2026-12-15$/m);   // 0.22.3 Task G2 で意図して変えた: 外せたかの見方を［バグを報告する］に合わせた
  const at = t.indexOf('\n## 電池と省エネ {#power}\n');
  assert.ok(at > t.indexOf('\n## PC の中で文字起こしするとき {#when}\n') && at < t.indexOf('\n## GPU で文字起こしする {#gpu}\n'), '節 #power が #when と #gpu の間に無い');
  const p = sectionOf(t, '## 電池と省エネ {#power}');
  for (const w of ['［詳細設定］', '「電池と省エネ」', '「文字起こしを省エネで遅くしない」', 'Windows だけ', '初めは入', '「EcoQoS」', '外すのは速さの絞りだけ', '優先度「通常より低い」',
    '電池の減りが早くなることがあります', '会議のアプリ（Teams など）', '切ってください', '次にエンジンが起きたときから効きます', '「使わないエンジンを止めるまで（分）」',
    '［エンジンを停止（メモリを解放）］', 'NaTsu を起動し直した後', '命令の字も', '→ no-ps', '「省エネの絞り 外した」', '→ ok', '「外していない（設定で切った）」', '「→ off（設定）」']) {
    assert.ok(p.includes(w), `#power に「${w}」が無い`);
  }
  // 引いた画面の字・トレイの字・［状態をコピー］の字・記録の行はコードの字
  const s = src();
  for (const w of ['使わないエンジンを止めるまで（分）', 'エンジンを停止（メモリを解放）', '省エネの絞り ${qos}', "q === 'ok' ? '外した'", "'外していない（設定で切った）'", 'off（設定）', '文字起こしエンジン: 省エネの絞りから外す → ']) {
    assert.ok(s.includes(w), `「${w}」が src/ に無い（ヘルプも直す）`);
  }
  assert.ok(read('src/settings.js').includes('engineIdleMin: 10,'), '使わないエンジンを止めるまでの既定が 10 分でない（ヘルプも直す）');
  assert.ok(!p.includes('PC の中の文字起こし'), '0.22.0 の決めたこと 6');
});

// 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の R8・AQPR-9）で意図して変えた: はじめかたと外観の［状態をコピー］・［診断を書き出す］は［バグを報告する］に、
// slow-pc の「担当に知らせるとき」も［バグを報告する］に。updated は 2026-12-15
test('Task G（0.22.3）: slow-pc に設定の1文と「担当に知らせるとき」、はじめかたと外観に［バグを報告する］', T, () => {
  const sp = art('trouble/slow-pc');
  assert.match(sp, /^updated: 2026-12-15$/m);
  const heavy = sectionOf(sp, '## PC 全体が重いとき {#heavy}');
  assert.ok(heavy.includes('「文字起こしを省エネで遅くしない」を切ってください') && heavy.includes('次にエンジンが起きたときから効きます') && heavy.includes('](settings/offline.md#power)'), 'slow-pc の #heavy に設定の1文が無い');
  assert.ok(sectionOf(sp, '## 担当に知らせるとき {#report}').includes('](trouble/transcription-stops.md#diag)'), 'slow-pc に担当に知らせるときの節が無い');
  const gs = art('start/getting-started');
  assert.match(gs, /^updated: 2026-12-15$/m);
  const help = sectionOf(gs, '## 困ったとき {#help}');
  for (const w of ['［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください（0.22.3 から）', '議事録の中身は送りません', '受付の番号（「受付 #123」のように）',
    'チャンネルには貼らずに NaTsu の担当に個別に送ってください', '](trouble/transcription-stops.md#diag)', '](trouble/transcription-stops.md#diag-old)', '［バグを報告する］ が押せません']) assert.ok(help.includes(w), `はじめかたの困ったときに「${w}」が無い`);
  const ap = art('settings/appearance');
  assert.match(ap, /^updated: 2026-12-15$/m);
  assert.ok(ap.includes('- 左の列のいちばん下の ［バグを報告する］ を押すと、') && ap.includes('「NaTsu 0.22.3」のように') && ap.includes('ローカル AI のエンジンと計算・最後の会議・最後のエンジンの誤り・電源'), '外観の設定の画面の使い方に［バグを報告する］が無い');
  // ［状態をコピー］の5行の頭はコードの字（AQ2213-15 で変えたら、ヘルプの言い方も見直す）
  const m = read('src/mainlib.js');
  for (const w of ['`PC の文字起こしのエンジン: ', '`PC の文字起こしの計算: ', '`最後の会議: ', '`最後のエンジンの誤り: ', '`電源: ${pl.power}']) assert.ok(m.includes(w), `［状態をコピー］の行「${w}」が mainlib に無い（ヘルプと字の一覧も見直す）`);
});

test('Task G（0.22.3）: INSTALL の「困ったときは」に2行、README の「高速化」に 4', T, () => {
  const ins = read('INSTALL.md');
  // 0.22.3 Task G2（計画の R8）で意図して変えた: ［状態をコピー］と［診断を書き出す］は［バグを報告する］に
  assert.ok(ins.includes('| （0.22.3 から）ローカル AI の文字起こしが遅い・文字にならないのを担当に知らせる | ［設定］の左の列のいちばん下の［バグを報告する］を押す（すぐ担当に届く。議事録の中身は送らない）。送れないときに書き出したファイル（ダウンロードのフォルダの `natsu-diag-…txt`）は、開いて中を見てから NaTsu の担当に個別に送る（チャンネルには貼らない） |'), 'INSTALL に担当に知らせる行が無い');
  assert.ok(ins.includes('| （0.22.3 から）会議中に会議のアプリが重い | ［設定］→［ローカル AI］→［詳細設定］の「電池と省エネ」の「文字起こしを省エネで遅くしない」を切る（次にエンジンが起きたときから効く） |'), 'INSTALL に会議のアプリが重い行が無い');
  const r = read('README.md');
  const sp = r.slice(r.indexOf('## 高速化'), r.indexOf('\n## ', r.indexOf('## 高速化') + 3));
  for (const w of ['4. ［設定］→［ローカル AI］→［詳細設定］の「文字起こしを省エネで遅くしない」を入のままにする（0.22.3 から。', '`SetProcessInformation`', '`ProcessPowerThrottling`', '優先度は「通常より低い」のまま', '次にエンジンが起きたときから効く']) {
    assert.ok(sp.includes(w), `README の高速化に「${w}」が無い`);
  }
  assert.ok(read('src/mainlib.js').includes('SetProcessInformation(h, 4, ref s, 12)'), '省エネの印の呼び方が変わった（README も直す）');
});

test('Task G（0.22.3）: 設計書の版の表の 0.22.0 の欄に「直しの版 0.22.3」（後ろは 1.0.0 の欄のまま）・D227〜D231・D126・D207・採るもの 6 の書き添え。0.22.2 の計画に版の番号の書き添え', T, () => {
  const d = read('docs/plans/natsu-design.md');
  const lines = d.split('\n');
  const ver = lines.find((l) => l.startsWith('| 版 | 0.1.0'));
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md）で意図して変えた: 足した2つ（［バグを報告する］・最初の数秒）と D232〜D234 を同じ欄に
  assert.ok(/D220〜D226。直しの版 0\.22\.3: [^|]*`docs\/plans\/2026-12-13-0\.22\.3\.md`・`docs\/plans\/2026-12-14-private-report\.md`[^|]*D227〜D234） \| 1\.0\.0 \|/.test(ver), '版の表の 0.22.0 の欄に直しの版 0.22.3 が無い');
  const head = lines.find((l) => l.startsWith('| 回 | 0a'));
  assert.strictEqual(head.split('|').length, ver.split('|').length, '版の表の見出しと版の行の欄の数が違う');
  const H = '## 利用者が決めたこと（PC の中の文字起こしの記録と省エネの絞り。直しの版 0.22.3。2026-12-13）';
  const sec = d.slice(d.indexOf(H), d.indexOf('\n## 作り方（Superpowers の進め方。すべての回で必ず使う）'));
  assert.ok(sec.length > 100 && d.indexOf('## 利用者が決めたこと（ChatGPT から読む・書き戻す。直しの版 0.22.2。') < d.indexOf(H), '設計書に 0.22.3 の節が 0.22.2 の節の後に無い');
  for (const [n, aqs] of [['D227', ['AQ2213-6「', 'AQ2213-7「']], ['D228', ['AQ2213-1「', 'AQ2213-2「', 'AQ2213-3「', 'AQ2213-8「']], ['D229', ['AQ2213-4「', 'AQ2213-12「']],
    ['D230', ['AQ2213-5「', 'AQ2213-11「', 'AQ2213-13「', 'AQ2213-14「', '「外す。設定で切れるようにする」']], ['D231', ['AQ2213-9「']]]) {
    const row = lines.find((l) => l.startsWith(`| ${n} |`));
    assert.ok(row && sec.includes(row), `設計書の 0.22.3 の節に ${n} が無い`);
    assert.strictEqual(row.split('|').length, 5, `${n} の行の欄の数`);
    for (const aq of aqs) assert.ok(row.includes(aq), `${n} に持ち主の答え ${aq} が無い`);
  }
  assert.ok(lines.find((l) => l.startsWith('| D230 |')).includes('（おすすめ（すぐ効かせる）でない方）'), 'D230 に AQ2213-13 はおすすめでない方と書いていない');
  for (const [k, w] of [['D126', '0.22.3 の書き添え'], ['D126', 'VR19'], ['D207', '0.22.3 の書き添え'], ['D207', '優先度は「通常より低い」のまま'], ['6', 'AQ2213-6']]) {
    const row = lines.find((l) => l.startsWith(`| ${k} |`));
    assert.ok(row && row.includes(w), `${k} に 0.22.3 の書き添え（${w}）が無い`);
  }
  const p222 = read('docs/plans/2026-12-12-0.22.2.md');
  assert.strictEqual(p222.split('ChatGPT の直しが要れば 0.22.4 から').length - 1, 2, '0.22.2 の計画に版の番号の書き添えが無い');
});

test('Task G（0.22.3）: 計画に Task G の裁定 TG223-R1〜R13・食い違い M33〜M40・字の一覧（CHANGELOG の字そのもの）・問い AQ2213-15〜AQ2213-17', T, () => {
  const plan = read('docs/plans/2026-12-13-0.22.3.md');
  assert.ok(plan.split('\n')[2].includes('Task D0〜D5・Q・G を作った'), '計画の今の状態が Task G の後でない');
  for (const h of ['\n## 作ったときの裁定（Task G。2026-12-14）\n', '\n## 0.22.3 の字の一覧（持ち主の OK 待ち）\n', '\n### 持ち主への問い（字。選択式。おすすめを先頭に）\n']) assert.ok(plan.includes(h), `計画に「${h.trim()}」が無い`);
  for (let i = 1; i <= 13; i++) assert.ok(plan.includes(`**TG223-R${i}（`), `計画に TG223-R${i} が無い`);
  for (let i = 33; i <= 40; i++) assert.ok(plan.includes(`- **M${i}**（Task G）`), `計画に M${i} が無い`);
  for (const q of ['AQ2213-15（新しい行の頭の字。K10・K11）', 'AQ2213-16（0.22.3 の字の OK）', 'AQ2213-17（［診断を書き出す］で書き出したファイルの送り先。M36）']) assert.ok(plan.includes(`- **${q}:**`), `計画に問い ${q} が無い`);
  const list = plan.slice(plan.indexOf('\n## 0.22.3 の字の一覧（持ち主の OK 待ち）\n'), plan.indexOf('\n### F. ヘルプ（前 → 後）'));
  // 字の一覧の CHANGELOG は、CHANGELOG の節と同じ字
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の Task G2）で意図して変えた: CHANGELOG の今の字は、バグの報告の計画の「0.22.3 に足した字の一覧（持ち主の OK 待ち）」
  // にある（この計画の一覧の E は Task G の字の記録のまま。頭に、今の字の置き場所を書き添えた）
  assert.ok(list.includes('Task G2 の後の今の字は'), '0.22.3 の計画の字の一覧に、Task G2 の後の字の置き場所の書き添えが無い');
  const pr = read('docs/plans/2026-12-14-private-report.md');
  const list2 = pr.slice(pr.indexOf('\n## 0.22.3 に足した字の一覧（持ち主の OK 待ち）\n'));
  assert.ok(list2.includes('> ## natsu-v0.22.3 （2026-12-14）'), '字の一覧に CHANGELOG の見出しが無い');
  for (const l of CL_223) assert.ok(list2.includes(`> ${l}`), `字の一覧の CHANGELOG に「${l.slice(0, 30)}…」が無い`);
  // 字の一覧のアプリの字はコードの字
  const a = app();
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1）で意図して変えた: ［診断を書き出す］のボタンと知らせ「書き出せませんでした」は［バグを報告する］に置き換えたので、
  // app.html の字とは照らさない（字の一覧は Task G2 で［バグを報告する］の字を足して持ち主に見せ直す）
  const GONE_BR = ['「診断を書き出す」', '「書き出せませんでした」'];
  for (const w of ['「診断を書き出す」', '「電池と省エネ」', '「文字起こしを省エネで遅くしない」', '「Windows の省エネの絞りから外します。次にエンジンが起きたときから効きます。」',
    '「※ 電池の減りが早くなることがあります。会議のアプリが重いときは切ってください。」', '「書き出せませんでした」']) {
    assert.ok(list.includes(w), `字の一覧に ${w} が無い`);
    if (!GONE_BR.includes(w)) assert.ok(a.includes(w.slice(1, -1)), `${w} が app.html に無い`);
  }
});
