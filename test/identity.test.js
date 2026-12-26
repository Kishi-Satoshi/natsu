/*
 * identity.test.js — アプリの名前（NaTsu）を固定する
 *
 *  - 画面・録音バー・ウィンドウ・トレイ・インストーラーの説明に出る表示名
 *  - 識別子（name・版・appId・exe の名前）と保存先 %APPDATA%\natsu
 *  - Windows の AppUserModelID とメッセージの窓の見出し
 *  - CHANGELOG は natsu-v0.1.0 から始める（Listener の古い節は持たない）
 *  - Listener の名前がリポジトリに残っていない（スクリプト・案内・テスト）
 *  - get-installer.ps1 の取得元は updater.REPO（配る側の Kishi-Satoshi/natsu-releases）と同じ
 *    （0.19.0 DS-1（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」）で意図して変えた: 注の名前を今のリポジトリから配る側に）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const app = read('src/renderer/app.html');
const overlay = read('src/renderer/overlay.html');
const main = read('src/main.js');
const pkg = JSON.parse(read('package.json'));
const readme = read('README.md');
const install = read('INSTALL.md');
// 行頭の // コメントと /* */ を落とす（コメントの中の文字で通らないように）
const code = (t) => String(t).replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
// git が登録しているファイル（index の一覧）
const tracked = () => execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);

test('表示名は NaTsu（画面・録音バー・ウィンドウ・トレイ・インストーラーの説明）', () => {
  assert.ok(app.includes('<title>NaTsu</title>'));
  assert.ok(app.includes('<div class="wordmark">NaTsu</div>'));
  assert.ok(overlay.includes('<title>NaTsu Overlay</title>'));
  assert.ok(main.includes("    title: 'NaTsu',"));
  // 0.15.1 ND-2（計画 docs/plans/2026-11-04-151.md・D114・決めたこと 8）で意図して変えた: 音声入力の録音中の「NaTsu — 録音中」と待機の音声入力のキーを外した
  for (const s of ["'NaTsu — 議事録を記録中'", "'NaTsu — 処理中'", '`NaTsu — ${activeHotkeys.meetingHotkey || \'未設定\'}: 議事録']) {
    assert.ok(main.includes(s), s);
  }
  for (const s of ["'NaTsu — 録音中'", '${activeHotkeys.hotkey}: 音声入力']) assert.ok(!main.includes(s), s);
  // 第1d回 G-4 で意図して変えた: オンラインの文字起こしは会社の中継を通した OpenAI（PC は OpenAI へ直に送らない）
  // 0.10.0 LS-5（D59）で意図して変えた: 要約は Claude Code だけ（llama を外した）
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 説明の頭から「音声入力・」を外した（括弧の中は今のまま。アプリの中の更新では届かない: 決めたこと 19）
  assert.strictEqual(pkg.description, 'NaTsu — 議事録ツール（オンラインは文字起こしの中継を通した OpenAI の文字起こしと各自の Claude Code の要約、オフラインの文字起こしは手元の whisper。出典リンク付き）');
});

// 第1b回 Task C-3 で意図して変えた: 版を 0.6.0 に（第1b回と第1b2回の画面・窓の覚え書き・一時停止。Electron は 44.9.0 のままなので［更新して再起動］で当たる）
// 第1d回 G-4 で意図して変えた: 版を 0.8.0 に（中継と Cloudflare Access のログイン・区切り 15 秒・録音中のページの状態・録音中の再起動の守り。Electron は 44.9.0 のまま）
// 0.9.0 G-3 で意図して変えた: 版を 0.9.0 に（任意のオフラインの準備・設定のポップアップ・録音バーの作り直し・帯の文。Electron は 44.9.0 のまま）
// 0.9.1 で意図して変えた: 版を 0.9.1 に（話し声の無い区間を書かない・話し声が無いときに自動で止める。Electron は 44.9.0 のまま）
// 0.9.2 で意図して変えた: 版を 0.9.2 に（設定の説明を1行にして ⓘ の吹き出しへ・アプリからヘルプを開く。Electron は 44.9.0 のまま）
// 0.9.3 で意図して変えた: 版を 0.9.3 に（会議の検出の通知・録音中のページの音の波・オフラインモードとローカル AIの名前・オフラインモードの札。Electron は 44.9.0 のまま）
// 0.9.4 で意図して変えた: 版を 0.9.4 に（会議の検出の直し・音声を消さない・遅い PC の扱い・音の波と録音バー・ローカル AI の名前・中継の安定。Electron は 44.9.0 のまま）
// 0.10.0 で意図して変えた: 版を 0.10.0 に（Claude から議事録を読む MCP・議事録のリンク・要約は Claude Code だけ・ポータブル版をやめる。Electron は 44.9.0 のまま）
// 0.10.1 で意図して変えた: 版を 0.10.1 に（Microsoft Store 版の Claude デスクトップの新しい設定の場所・動いている間は書かない・起動のときに登録し直す。Electron は 44.9.0 のまま）
// 0.11.0 で意図して変えた: 版を 0.11.0 に（会議の種類とメモの型・要約の締めと次に気をつけること・打ち合わせの質・一般・その他をなくした。Electron は 44.9.0 のまま）
// 0.11.1 で意図して変えた: 版を 0.11.1 に（ロゴの差し替え: 箱の中のリス。Electron は 44.9.0 のまま）
// 0.12.0 で意図して変えた: 版を 0.12.0 に（相手の声を取り込む会議の2つの流れの文字起こしと「自分」「相手」の札。Electron は 44.9.0 のまま）
// 0.12.1 で意図して変えた: 版を 0.12.1 に（会議を出たら聞かずに録音を止めて議事録を作る。Electron は 44.9.0 のまま）
// 0.13.0 で意図して変えた: 版を 0.13.0 に（要約の書き直し・録音の前のページ・ヘルプセンターを明るい版だけに。Electron は 44.9.0 のまま）
// 0.13.1 で意図して変えた: 版を 0.13.1 に（要約の入れ子とトグル。Electron は 44.9.0 のまま）
// 0.13.2 で意図して変えた: 版を 0.13.2 に（ログインしていないことに気づける・残った区間が止まらない・パネルを下の中央に。Electron は 44.9.0 のまま）
// 0.14.0 で意図して変えた: 版を 0.14.0 に（文字の飾り・元に戻す・貼り付けの変換・行の選び・近道・NaTsu の中の音声入力・口述の整え・メモの行。Electron は 44.9.0 のまま）
// 0.15.0 で意図して変えた: 版を 0.15.0 に（ページの階層・白紙のページの本文の子ページの行・子ごとのゴミ箱と戻す・新しいページの近道・ページのアイコンと絵文字・全幅・文字の大きさと書体。Electron は 44.9.0 のまま）
// 0.15.1 で意図して変えた: 版を 0.15.1 に（音声入力をなくす・サイドバーのプライベートの見出しと行のメニューと名前を変える・ライブラリ・PC の中の文字起こしを GPU 版に。Electron は 44.9.0 のまま）
// 0.16.0 で意図して変えた: 版を 0.16.0 に（データベース: 表とリスト・列の種類・ビュー・リレーション・サブアイテム・インラインとリンクドビュー。Electron は 44.9.0 のまま）
// 0.17.0 で意図して変えた: 版を 0.17.0 に（アイコンの版・データベースの作り方とサイドバーのビューの行・「議事録」データベース・タスク管理・行のテンプレート・ロック・実機との違いの直し。Electron は 44.9.0 のまま）
// 0.17.1 で意図して変えた: 版を 0.17.1 に（メニューと窓を、外を押すと閉じる・Esc で閉じる・開くのは1つにする直しの版。Electron は 44.9.0 のまま）
// 0.18.0 で意図して変えた: 版を 0.18.0 に（Claude からの要約の書き戻しと戻し方・指示書と、編集の動きと Notion との違いの直し。Electron は 44.9.0 のまま）
// 0.18.1 で意図して変えた: 版を 0.18.1 に（PC の中の文字起こしが重い・遅れる・終わらないのを直し、「オフライン」と呼ぶ直しの版。Electron は 44.9.0 のまま）
// 0.18.2 で意図して変えた: 版を 0.18.2 に（「タスク管理」データベースを初めからは作らず、［タスクにする］か Claude のタスクで作る直しの版。Electron は 44.9.0 のまま）
// 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の Task G）で意図して変えた: 版を 0.19.0 に（配る物だけを置く公開のリポジトリへの切り替えと、Electron を 45.5.0 に入れ替える版。インストーラーで入れ直す）
// 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の Task G）で意図して変えた: 版を 0.20.0 に（会議の［メモ］の画像。Electron は 45.5.0 のまま）
// 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の EA-2・docs/plans/2026-12-08-build.md の BD-2）で意図して変えた: 版を 0.21.0 に
//（ローカル AI を最初の起動で自動で取り込む・build の印。Electron は 45.5.0 のまま）
// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md のタスク 6）で意図して変えた: 版を 0.22.0 に（試しの版。総点検の直し・ChatGPT（Codex）の要約・議事録を新しいタブで・
//［ヘルプ］をサイドバーへ・［状態をコピー］。Electron は 45.5.0 のまま）
// 0.22.1 Task G（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3・決めたこと 6）で意図して変えた: 版を 0.22.1 に（ChatGPT（Codex）を PowerShell 7 で入れる・入れた場所を探す・
// 失敗しても次の手とボタンが戻る直しの版。Electron は 45.5.0 のまま）
// 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G）で意図して変えた: 版を 0.22.2 に（ChatGPT から読む・書き戻す（試しの機能）・カード「AI との連携（MCP）」・
// 書き戻しの字を「AI」に・窓のある形で起こされた MCP の登録の守り。Electron は 45.5.0 のまま）
// 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: 版を 0.22.3 に（ローカル AI の文字起こしの手がかりを記録と［状態をコピー］に足し、
// ［診断を書き出す］・文字起こしのエンジンを省エネの絞りから外す（設定で切れる）。Electron は 45.5.0 のまま）
// 0.22.4（計画 docs/plans/2026-12-25-0.22.4.md）で意図して変えた: 版を 0.22.4 に（Electron は 45.5.0 のまま）
// 0.22.5（計画 docs/plans/2026-12-26-0.22.5.md）で意図して変えた: 版を 0.22.5 に（Electron は 45.5.0 のまま）
// 0.22.6（計画 docs/plans/2026-12-26-0.22.6.md）で意図して変えた: 版を 0.22.6 に（Electron は 45.5.0 のまま）
// 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md）で意図して変えた: 版を 0.22.7 に（Electron は 45.5.0 のまま）
test('識別子: name は natsu・版は 0.22.7・productName は build の中だけ（userData は %APPDATA%\\natsu）', () => {
  assert.strictEqual(pkg.name, 'natsu');
  assert.strictEqual(pkg.version, '0.22.7');
  assert.strictEqual(pkg.productName, undefined, 'top-level の productName は userData の名前を変える');
  assert.strictEqual(pkg.build.productName, 'NaTsu');
  assert.strictEqual(pkg.build.appId, 'local.natsu.app');
  assert.strictEqual(pkg.build.nsis.shortcutName, 'NaTsu');
  assert.strictEqual(pkg.build.nsis.artifactName, 'NaTsu-${version}-setup.exe');
  assert.strictEqual(pkg.build.portable, undefined, '0.10.0 PB-1（D76）: ポータブル版は作らない');
  for (const [n, s] of [['README.md', readme], ['INSTALL.md', install]]) {
    assert.ok(s.includes('%APPDATA%\\natsu\\'), `${n}: 保存先`);
    assert.ok(s.includes('%LOCALAPPDATA%\\Programs\\NaTsu'), `${n}: インストール先`);
  }
});

// 配る package.json から build は消える（app-builder-lib の fileTransformer）。
// そのため main.js は appId を写しで持つ。写しが build.appId と食い違わないことをここで見る
test('起動の初めに AppUserModelID を build.appId にする（Windows だけ。窓とトレイより先）', () => {
  const m = code(main);
  assert.ok(m.includes(`const APP_ID = '${pkg.build.appId}';`), 'main.js の APP_ID が build.appId と食い違う');
  const i = m.indexOf("if (process.platform === 'win32') app.setAppUserModelId(APP_ID_NOW);");
  // ハラスメントチェックの試し版（ソースからだけ動く）だけは、タスクバーと通知を分ける名前にする
  assert.ok(m.includes('const APP_ID_NOW = hcTrial.on ? `${APP_ID}.hc-trial` : APP_ID;'), 'APP_ID_NOW が、試し版のほかで APP_ID と違う');
  assert.ok(i > 0, 'setAppUserModelId を呼んでいない（Windows だけの関数なので win32 のときだけ呼ぶ）');
  assert.ok(i < m.indexOf('app.requestSingleInstanceLock()'), '起動の初めに呼んでいない');
});

test('メッセージの窓には見出し NaTsu を渡す（渡さないと Windows は小文字の natsu を出す）', () => {
  const m = code(main);
  assert.ok(m.includes("const APP_TITLE = 'NaTsu';"), 'APP_TITLE が無い');
  const at = [...m.matchAll(/dialog\.showMessageBox(Sync)?\(/g)].map((x) => x.index);
  assert.ok(at.length > 0, 'メッセージの窓が見つからない（検査が空振りしている）');
  for (const i of at) {
    const call = m.slice(i, m.indexOf('});', i));
    assert.ok(call.includes('title: APP_TITLE'), `見出しを渡していない: ${call.split('\n')[0]}`);
  }
});

test('CHANGELOG は natsu-v0.1.0 から始まり、Listener の古い節（## v…）を持たない', () => {
  const heads = read('CHANGELOG.md').split('\n').filter((l) => l.startsWith('## '));
  assert.ok(heads.some((h) => /^## natsu-v0\.1\.0( |$)/.test(h)), 'natsu-v0.1.0 の節が無い');
  // help-relnotes RN-1（RN4・Q1）で意図して変えた: 見出しは「## natsu-v<版>」か「## natsu-v<版> （<日付>）」（半角の空白の後に全角の括弧）
  assert.deepStrictEqual(heads.filter((h) => !HEAD.test(h)), []);
});

// help-relnotes RN-1: CHANGELOG の見出しの形（日付は任意。日付の無い節はまだ出していない版）
/** CHANGELOG に「## natsu-v<版>」か「## natsu-v<版> （<日付>）」の節がある */
const hasSec = (cl, v) => new RegExp(`\\n## natsu-v${v.replace(/\./g, '\\.')}(?: （\\d{4}-\\d{2}-\\d{2}）)?\\n`).test(cl);
const HEAD = /^## natsu-v(\d+)\.(\d+)\.(\d+)(?: （(\d{4})-(\d{2})-(\d{2})）)?$/;
const TEXT = /\.(js|html|json|md|ps1|bat|yml)$|(^|\/)[^./]+$/;
test('Listener の名前がリポジトリに残っていない（CHANGELOG の履歴と計画書を除く）', () => {
  const hits = [];
  for (const f of tracked()) {
    if (f === 'CHANGELOG.md' || f.startsWith('docs/plans/') || f === 'test/identity.test.js' || !TEXT.test(f)) continue;
    read(f).split('\n').forEach((line, i) => {
      if (/\blistener\b/i.test(line)) hits.push(`${f}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(hits, []);
  assert.deepStrictEqual(tracked().filter((f) => /listener/i.test(f)), []);
});

test('get-installer.ps1 の取得元は updater.REPO と同じで、タグは natsu-v', () => {
  const ps = read('get-installer.ps1');
  assert.strictEqual((ps.match(/\$repo = "([^"]+)"/) || [])[1], require('../src/updater').REPO);
  assert.ok(ps.includes('releases/tags/natsu-v$Version'));
});

test('CHANGELOG に今の版の節（## natsu-v<version>）がある（release.yml が本文に使う）', () => {
  assert.match(read('CHANGELOG.md'), new RegExp(`^## natsu-v${pkg.version.replace(/\./g, '\\.')}(?: （\\d{4}-\\d{2}-\\d{2}）)?$`, 'm'));
});

// 0.18.0 Task G（計画の CR157・CR166）で意図して戻した: 版を 0.18.0 に上げたので、前半で受けた「頭が日付の無い次の版」の形をやめ、頭の節は今の版だけ
test('CHANGELOG の先頭の節は今の版（新しい節は上に足す）', () => {
  const heads = read('CHANGELOG.md').split('\n').filter((l) => l.startsWith('## '));
  assert.match(heads[0], new RegExp(`^## natsu-v${pkg.version.replace(/\./g, '\\.')}(?: （|$)`));
});

// 守りのテスト（今は通る）。読んだ文字の U+FEFF を外さずに writePs1 へ渡すと BOM が2つになる（全体の決まり）
test('.ps1 の BOM は1つだけ（4バイト目から EF BB BF が続かない）', () => {
  for (const f of tracked().filter((x) => x.endsWith('.ps1'))) {
    const b = fs.readFileSync(path.join(ROOT, f));
    assert.ok(!(b[3] === 0xEF && b[4] === 0xBB && b[5] === 0xBF), `${f}: BOM が2つある`);
  }
});

// 第1c回 Task D-2（OL9）: 0.5.0 からはオンラインのとき音声を送り先へ、文字起こしの文を Claude へ送る。
// 「完全オフライン」「外へ送らない」と言い続けると、利用者が音声の行き先を誤って思う
// 第1d回 G-2 で意図して変えた: 0.8.0 からは、音声は PC → 文字起こしの中継（Cloudflare の workers.dev）→ OpenAI。PC は OpenAI・Groq へ直に送らない
// （src/ に api.openai.com・api.groq.com を書けない: ゲート）。前の版の送り先の表（api.groq.com）と、PC が直に送る先としての api.openai.com は書かない。
// 0.7.0 の D5 で消した「使う／使わない」の同意の選択は、もう求めない
// 第1d回 G-3 で意図して変えた（作り替え。D18）: ログインは Cloudflare Access の One-time PIN（英語の Cloudflare の画面と、Cloudflare が送るコードの
// メール）。NaTsu の自前の確認コードのメール（Resend）・MAIL_DAILY_MAX の話は書かない。中継の住所は src/relay.js の RELAY_BASE（本物の住所。
// 第1d回 A-10）と同じ。INSTALL の接続先に Access のログインの画面（<チームの名前>.cloudflareaccess.com）を足す（チームの名前は書かない）
const RELAY_HOST = new URL(require('../src/relay').RELAY_BASE).host;
// 0.9.3 M-0（D54）で意図して変えた: ［この会議は PC の中だけ］は［オフラインモード］に呼び直した（README・INSTALL も「オフラインモード」を書く）
test('OL9・RL9・D18: README と INSTALL は、中継の住所・中継の先の OpenAI・Cloudflare Access のログイン（One-time PIN）・［オフラインモード］・Claude Code の入れ方・上限を書き、Groq の送り先・「完全オフライン」・Resend・確認コードを書かない', () => {
  assert.match(RELAY_HOST, /^natsu-relay\.[a-z0-9-]+\.workers\.dev$/);
  for (const w of ['音声', '送り先', RELAY_HOST, 'Cloudflare Access', 'One-time PIN', 'OpenAI', 'ログイン', '［ログイン］', '［Send login code］', '［Sign in］', '英語',
    'オフラインモード', 'オフライン', 'irm https://claude.ai/install.ps1 | iex', '上限', 'claude auth status', '"authMethod": "claude.ai"', 'claude.ai', 'api.anthropic.com',
    'Zscaler', '情報システム', 'noreply＠notify.cloudflare.com']) {
    assert.ok(readme.includes(w), `README に「${w}」が無い`);
  }
  for (const w of [RELAY_HOST, 'Cloudflare', 'One-time PIN', 'OpenAI', 'ログイン', '［ログイン］', '［Send login code］', '［Sign in］', '英語', 'オフラインモード']) {
    assert.ok(install.includes(w), `INSTALL に「${w}」が無い`);
  }
  for (const [n, s] of [['README.md', readme], ['INSTALL.md', install], ['package.json', JSON.stringify(pkg)], ['src/main.js', main]]) {
    assert.ok(!s.includes('完全オフライン'), `${n} に「完全オフライン」が残っている`);
    assert.ok(!s.includes('api.groq.com'), `${n} に前の版の送り先 api.groq.com が残っている`);
  }
  for (const [n, s] of [['README.md', readme], ['INSTALL.md', install]]) {
    for (const w of ['確認コード', 'Resend', 'MAIL_DAILY_MAX', 'MAIL_FROM', 'RESEND_API_KEY', '/auth/start', 'UPDATE sessions', '<サブドメイン>']) {
      assert.ok(!s.includes(w), `${n} に自前のログインの「${w}」が残っている（D18）`);
    }
  }
  assert.ok(!readme.includes('外部への送信は一切ありません') && !readme.includes('外部へ送信されることはありません'), 'README が外へ送らないと言っている');
  assert.ok(!install.includes('外部に音声やテキストが送られることはありません'), 'INSTALL が外へ送らないと言っている');
  // 社内のプロキシで通す接続先: PC が直に話す先は中継・Access のログインの画面・claude.ai・api.anthropic.com だけ（OpenAI へは中継が送る）
  const hosts = install.slice(install.indexOf('## 通す必要のある接続先'), install.indexOf('\n## ', install.indexOf('## 通す必要のある接続先') + 3));
  for (const h of [RELAY_HOST, '<チームの名前>.cloudflareaccess.com', 'claude.ai', 'api.anthropic.com']) assert.ok(hosts.includes(h), `INSTALL の接続先に ${h} が無い`);
  assert.ok(!hosts.includes('api.openai.com'), 'INSTALL の接続先に api.openai.com が残っている（PC は OpenAI へ直に送らない）');
});

// 第1d回 G-2: README の管理者の節に、中継の用意と取り消しの手順を書く。第1d回 G-3 で意図して変えた（作り替え。D18）: 用意は計画の
// 「利用者の用意（作り替え）」を写し（会社のドメインとチームの名前は <会社のドメイン>・<チームの名前>）、取り消しは Cloudflare Access の画面
// （Revoke・Exclude・Remove users・Revoke existing tokens）と、中継の止めたメールの SQL（test/relay-access.test.js の RL6 が README から読み、
// 偽の D1 に流して 403 になることを見る）。自前の札の取り消しの SQL（UPDATE sessions）と確認コードの節は書かない
test('RL6・RL12・D18: README の管理者の節は、Access の用意・取り消し（Revoke）・止め方（Exclude と止めたメールの SQL）・席・全員のログアウト・送り元の許可・サービストークンの期限・会社の鍵とトークンが漏れたときの替え方を書く', () => {
  const at = readme.indexOf('## 管理者の手順');
  assert.ok(at > 0, 'README に「## 管理者の手順」が無い');
  const sec = readme.slice(at, readme.indexOf('\n## ', at + 3) < 0 ? readme.length : readme.indexOf('\n## ', at + 3));
  for (const w of [
    "INSERT INTO blocked_emails (email, at) VALUES ('<メール（小文字）>', CAST(strftime('%s','now') AS INTEGER));",
    "DELETE FROM blocked_emails WHERE email = '<メール>';",
    '［Storage & Databases］', '［D1］', '`natsu-relay`', '［Console］', '［Execute］', '［Variables and Secrets］', '`OPENAI_API_KEY`', '［Deploy］',
    '［API Tokens］', '`CLOUDFLARE_API_TOKEN`', '`CLOUDFLARE_ACCOUNT_ID`', '`ALLOWED_EMAIL_DOMAINS`', '`TEAM_DOMAIN`', '`POLICY_AUD`',
    '`CF_ACCESS_CLIENT_ID`', '`CF_ACCESS_CLIENT_SECRET`', '［Run workflow］', '/health', 'Environments',
    '［Zero Trust］', 'One-time PIN', '［Protect this Worker behind Access］', 'Login Methods', 'Service Auth', 'Application Audience (AUD) Tag',
    '<会社のドメイン>', '<チームの名前>', '［Team & Resources］', '［Users］', '［Revoke］', 'Exclude', '［Remove users］', '［Revoke existing tokens］',
    // ログインの長さの字の直し（計画 docs/plans/2026-12-11-0.22.1.md。持ち主の答え「1 か月にする（おすすめ）」2026-12-11）で意図して変えた: 7 日（1 週間）→ 1 か月
    '［Refresh］', '［Rotate secret］', 'noreply＠notify.cloudflare.com', '「1 month」（1 か月）',
  ]) assert.ok(sec.includes(w), `管理者の節に「${w}」が無い`);
  // Revoke だけでは、その人はまたログインできる（止めるには Exclude と中継の止めたメール）
  assert.match(sec, /［Revoke］[^\n]*またログインできます/, 'Revoke だけではまたログインできると書いていない');
  // + の付いた別名は中継がいつも断る・Worker 単位の Access は外さない
  assert.match(sec, /`\+`[^\n]*中継[^\n]*断/, '+ の付いた別名を中継が断ると書いていない');
  assert.match(sec, /Worker 単位の Access は外さない/, 'Worker 単位の Access を外さないと書いていない');
  // 外しても止まるのは新しいログインだけで、もう出たログインは期限まで中継で通る（外すことを止め方と読ませない。G-3 の点検）
  const keep = sec.split('\n').find((l) => l.includes('Worker 単位の Access は外さない')) || '';
  assert.ok(!keep.includes('全員が使えなく'), 'Access を外すと全員が使えなくなると書いている（もう出たログインは期限まで通る）');
  assert.match(keep, /新しいログイン[^\n]*もう出たログイン[^\n]*期限[^\n]*通/, '外しても、もう出たログインは期限まで通ると書いていない');
  // 送り元のアドレスは ＠ を全角で書き、半角で入れると添える（公開前の確認: test/repo.test.js）
  assert.match(sec, /noreply＠notify\.cloudflare\.com[^\n]*半角/, '送り元（＠ は全角・半角で入れる）が無い');
  // 会社のドメインとチームの名前は書かない（Cloudflare の設定と Worker の秘密の欄にだけ）
  assert.ok(!/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(readme), 'README にチームのドメインの字面がある');
  assert.ok(!/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(install), 'INSTALL にチームのドメインの字面がある');
});

// 第1d回 統合（G-4 の前）: ログインの長さは 7 日（利用者が 2026-10-20 に決め、Access の app の Session Duration を 7 日にした）。
// ログインの長さの字の直し（計画 docs/plans/2026-12-11-0.22.1.md の決めたこと 2。持ち主の答え「1 か月にする（おすすめ）」2026-12-11）で意図して変えた:
// 試しの人の声で、持ち主が Access の app 4 つを 1 か月にした。前の見張り（「1 か月」「1 month」を書かない）を外し、ログインの長さとして「7 日」「1 week」を
// 書かない狭い見張りにする（7日の音声の片付けなど、ほかの「7 日」は残るため。同じ行に「ログイン」と「7 日」、または「Session Duration」と「1 week」があれば赤）
test('D18・K15: ログインの長さは 1 か月。README の利用者の節と管理者の節・INSTALL のログインの手順が同じ 1 か月を書き、ログインの長さとして「7 日」「1 week」を書かない', () => {
  for (const [n, s] of [['README.md', readme], ['INSTALL.md', install]]) {
    for (const line of s.split(/\r?\n/)) {
      // 「7 日から改めた」（前の長さを言う書き添え。持ち主が OK した字）は数えない
      assert.ok(!(/ログイン/.test(line) && /7 ?日(?!から)/.test(line)), `${n} にログインの長さの「7 日」が残っている: ${line.slice(0, 80)}`);
      assert.ok(!(/Session Duration/.test(line) && /1 ?week/i.test(line)), `${n} に Session Duration の「1 week」が残っている: ${line.slice(0, 80)}`);
    }
  }
  assert.ok(readme.includes('ログインは、管理者が決めた長さ（1 か月）で切れます'), 'README の利用者の節にログインの長さ（1 か月）が無い');
  assert.match(readme, /「Session Duration」を「1 month」（1 か月）にします/, 'README の管理者の節に Session Duration の 1 か月が無い');
  assert.match(readme, /「global session duration」）は「Same as application session timeout」にします/, 'README の管理者の節に全体のログインの長さの形が無い');
  assert.match(readme, /Worker 単位の Access は外さない[^\n]*期限（1 か月）/, 'README の「Worker 単位の Access は外さない」の期限が 1 か月でない');
  assert.ok(install.includes('ログインは 1 か月で切れます'), 'INSTALL のログインの手順にログインの長さ（1 か月）が無い');
});

test('OL9: CHANGELOG の 0.5.0 の節は、更新の前に Claude Code を入れてログインすることを、入れ方の文と一緒に頭に書く', () => {
  const cl = read('CHANGELOG.md');
  const sec = cl.slice(cl.indexOf('## natsu-v0.5.0'), cl.indexOf('## natsu-v0.4.0'));
  const head = sec.split('\n').slice(0, 4).join('\n');
  assert.ok(head.includes('更新の前に') && head.includes('Claude Code'), '頭に「更新の前に Claude Code」が無い');
  for (const w of ['irm https://claude.ai/install.ps1 | iex', 'claude auth status', '同意', '送り先', 'Groq', 'OpenAI', 'この会議は PC の中だけ', 'オフライン', '上限']) {
    assert.ok(sec.includes(w), `0.5.0 の節に「${w}」が無い`);
  }
});

// 第1b回 Task C-3（G3）と第1b2回の「つなぎ」: README の使い方に、サイドバー・タブ・Ctrl+クリック・拡大・一時停止・覚えるもの（window-state.json）、
// 検索の窓（［🔍 検索］・Ctrl+P）と［＋ 新しい議事録］を書く。古い言い方（「一覧から検索」「開いているタブの内容をコピー」）は残さない
// 0.17.0 Task G の後半（計画 docs/plans/2026-11-13-170.md の 2026-11-17 の持ち主の答え 3「字だけにする（おすすめ）」・R104）で意図して変えた: 画面の［検索］の印は線のアイコンに
// なった（IQ10・決めたこと 23）ので、README は［🔍 検索］でなく［検索］と書く（意図「検索の窓の開き方を書く」は同じ）
test('第1b回 C-3: README は新しい画面の使い方（サイドバー・タブ・検索の窓・記録中のページ・一時停止・拡大・覚えるもの）を書く', () => {
  for (const w of ['サイドバー', 'タブ', 'Ctrl+クリック', '拡大', '一時停止', 'window-state.json', '%LOCALAPPDATA%\\natsu', '［検索］', 'Ctrl+P', '［＋ 新しい議事録］',
    'Ctrl+Shift+P', 'Ctrl+\\', '200%', 'スリープ']) {
    assert.ok(readme.includes(w), `README に「${w}」が無い`);
  }
  assert.ok(!readme.includes('開いているタブの内容をコピー'), 'README に古い「開いているタブの内容をコピー」が残っている（「···」の［コピー］）');
  assert.ok(!readme.includes('一覧から検索'), 'README に古い「一覧から検索」が残っている（［検索］の窓）');
});

// 第1b回 Task C-3: CHANGELOG の 0.6.0 の節。更新は［更新して再起動］で当たること・新しい画面・ログインのボタンと切れたときの文・鍵の確かめ・速さを、
// 平易な日本語で書く（「Notion」とは書かない: 第1b2回の決まり）
test('第1b回 C-3: CHANGELOG の 0.6.0 の節は、更新の仕方・新しい画面・Claude Code のボタン・鍵の確かめ・速さを書き、「Notion」と書かない', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(cl.indexOf('## natsu-v0.6.0') >= 0 && cl.indexOf('## natsu-v0.6.0') < cl.indexOf('## natsu-v0.5.0'), '0.6.0 の節が 0.5.0 の上に無い');
  const sec = cl.slice(cl.indexOf('## natsu-v0.6.0'), cl.indexOf('## natsu-v0.5.0'));
  assert.ok(sec.split('\n').slice(0, 4).join('\n').includes('［更新して再起動］'), '頭に［更新して再起動］で当たることが無い');
  for (const w of ['サイドバー', 'タブ', '［🔍 検索］', 'Ctrl+P', '記録中', 'Ctrl+Shift+P', 'スリープ', 'window-state.json', '拡大',
    '［Claude Code にログイン］', '［Claude Code を入れる］', 'Claude Code のログインが切れています', 'OpenAI', '鍵', '速く']) {
    assert.ok(sec.includes(w), `0.6.0 の節に「${w}」が無い`);
  }
  assert.ok(!/notion/i.test(sec), '0.6.0 の節に「Notion」と書いた');
});

// 第2a1回 Task G-3（G3）: 試作の名前を持ち込まない・版 0.7.0・README の保存の説明
test('2a1: 試作の名前を持ち込んでいない（listener.db・Listener DB・koetype・app.setPath）', () => {
  // app.setPath は src だけを見る（tools/shots・tools/electron-smoke・tools/net-smoke は一時フォルダを使うために今も呼んでいる）。
  // koetype は test/repo.test.js が「README に無いこと」を確かめるために文字として持っている
  const allowed = { koetype: ['test/identity.test.js', 'test/repo.test.js'] };
  for (const f of tracked().filter((x) => /^(src|test|tools)\/.*\.(js|html)$/.test(x))) {
    const s = read(f);
    for (const bad of ['listener.db', 'Listener DB', 'koetype']) assert.ok(!s.includes(bad) || f === 'test/identity.test.js' || (allowed[bad] || []).includes(f), `${f}: ${bad}`);
    // src/hc/trial.js は、試し版の置き場を分けるために呼ぶ（計画 2026-12-22-harassment-check-plan の決めたこと 23。配った版では呼ばれない）
    if (f.startsWith('src/') && f !== 'src/hc/trial.js') assert.ok(!s.includes('app.setPath('), `${f}: app.setPath`);
  }
});

// 第1d回 G-4 で意図して変えた: 版は 0.8.0（README の保存の説明は 0.7.0 のまま）
// 0.9.0 G-3 で意図して変えた: 版は 0.9.0（README の保存の説明は 0.7.0 のまま）
// 0.9.1 で意図して変えた: 版は 0.9.1（README の保存の説明は 0.7.0 のまま）
// 0.9.2 で意図して変えた: 版は 0.9.2（README の保存の説明は 0.7.0 のまま）
// 0.9.3 で意図して変えた: 版は 0.9.3（README の保存の説明は 0.7.0 のまま）
// 0.9.4 で意図して変えた: 版は 0.9.4（README の保存の説明は 0.7.0 のまま）
// 0.10.0 で意図して変えた: 版は 0.10.0（README の保存の説明は 0.7.0 のまま）
// 0.10.1 で意図して変えた: 版は 0.10.1（README の保存の説明は 0.7.0 のまま）
// 0.11.0 で意図して変えた: 版は 0.11.0（README の保存の説明は 0.7.0 のまま）
// 0.11.1 で意図して変えた: 版は 0.11.1（README の保存の説明は 0.7.0 のまま）
// 0.12.0 で意図して変えた: 版は 0.12.0（README の保存の説明は 0.7.0 のまま）
// 0.12.1 で意図して変えた: 版は 0.12.1（README の保存の説明は 0.7.0 のまま）
// 0.13.0 で意図して変えた: 版は 0.13.0（README の保存の説明は 0.7.0 のまま）
// 0.13.1 で意図して変えた: 版は 0.13.1（README の保存の説明は 0.7.0 のまま）
// 0.13.2 で意図して変えた: 版は 0.13.2（README の保存の説明は 0.7.0 のまま）
// 0.14.0 で意図して変えた: 版は 0.14.0（README の保存の説明は 0.7.0 のまま）
// 0.15.0 で意図して変えた: 版は 0.15.0（README の保存の説明は 0.7.0 のまま）
// 0.15.1 で意図して変えた: 版は 0.15.1（README の保存の説明は 0.7.0 のまま）
// 0.16.0 で意図して変えた: 版は 0.16.0（README の保存の説明は 0.7.0 のまま）
// 0.17.0 で意図して変えた: 版は 0.17.0（README の保存の説明は 0.7.0 のまま）
// 0.17.1 で意図して変えた: 版は 0.17.1（README の保存の説明は 0.7.0 のまま）
// 0.18.0 で意図して変えた: 版は 0.18.0（README の保存の説明は 0.7.0 のまま）
// 0.18.1 で意図して変えた: 版は 0.18.1（README の保存の説明は 0.7.0 のまま）
// 0.18.2 で意図して変えた: 版は 0.18.2（README の保存の説明は 0.7.0 のまま）
// 0.19.0 Task G で意図して変えた: 版は 0.19.0（README の保存の説明は 0.7.0 のまま）
// 0.20.0 Task G で意図して変えた: 版は 0.20.0（README の保存の説明は 0.7.0 のまま）
// 0.21.0 Task G で意図して変えた: 版は 0.21.0（README の保存の説明は 0.7.0 のまま）
// 0.22.0 Task G で意図して変えた: 版は 0.22.0（README の保存の説明は 0.7.0 のまま）
// 0.22.1 Task G で意図して変えた: 版は 0.22.1（README の保存の説明は 0.7.0 のまま）
// 0.22.2 Task G で意図して変えた: 版は 0.22.2（README の保存の説明は 0.7.0 のまま）
// 0.22.3 Task G で意図して変えた: 版は 0.22.3（README の保存の説明は 0.7.0 のまま）
test('0.7.0・0.8.0・0.9.0・0.9.1・0.9.2・0.9.3・0.9.4・0.10.0・0.10.1・0.11.0・0.11.1・0.12.0・0.12.1・0.13.0・0.13.1・0.13.2・0.14.0・0.15.0・0.15.1・0.16.0・0.17.0・0.17.1・0.18.0・0.18.1・0.18.2・0.19.0・0.20.0・0.21.0・0.22.0・0.22.1・0.22.2・0.22.3・0.22.4・0.22.5・0.22.6・0.22.7: 版と、README の保存の説明（natsu.db・backup・元の JSON を残す・古い版に戻したとき・控えに残る期間）', () => {
  assert.strictEqual(require('../package.json').version, '0.22.7');
  const r = read('README.md');
  for (const w of ['natsu.db', 'data\\backup', '元の JSON', '古い版', '3 日', '2 週']) assert.ok(r.includes(w), w);
});

// 第2a1回 G-3: CHANGELOG の 0.7.0 の節。更新は［更新して再起動］で当たること・保存の形（natsu.db・元のファイルを残す）・検索・控え・
// 録音は保存の仕組みに頼らない・削除・古い版に戻したとき、と、同じ 0.7.0 に入る設定の画面の2つ（送り先を OpenAI に固定・外観）を書く
test('0.7.0: CHANGELOG の 0.7.0 の節は、更新の仕方・保存の形・検索・控え・録音・削除・古い版に戻したとき・送り先・外観を書く', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(cl.indexOf('## natsu-v0.7.0') >= 0 && cl.indexOf('## natsu-v0.7.0') < cl.indexOf('## natsu-v0.6.0'), '0.7.0 の節が 0.6.0 の上に無い');
  const sec = cl.slice(cl.indexOf('## natsu-v0.7.0'), cl.indexOf('## natsu-v0.6.0'));
  assert.ok(sec.split('\n').slice(0, 4).join('\n').includes('［更新して再起動］'), '頭に［更新して再起動］で当たることが無い');
  for (const w of ['natsu.db', '元のファイル', '検索', 'data\\backup', '録音', '［削除］', '0.6.0 に戻したとき', '3日', '2週', 'OpenAI', '外観', 'Ctrl+Shift+L']) {
    assert.ok(sec.includes(w), `0.7.0 の節に「${w}」が無い`);
  }
  assert.ok(!/notion/i.test(sec), '0.7.0 の節に「Notion」と書いた');
  // 第1d回 W-1・D-1（中継の骨組みと出し方）は 0.7.0 の版で main に入る。アプリには入らず、動きは変わらないことを1行で書く
  assert.ok(/^- .*次の版（0\.8\.0）の中継の準備.*アプリの動きは変わりません/m.test(sec), '0.7.0 の節に中継の準備の行が無い');
});

// 第1d回 G-4: CHANGELOG の 0.8.0 の節（保留した 0647c6c の節を、ログインを Cloudflare Access にした作り替えに合わせて書き直した）。
// 頭に「更新の後、［ログイン］で英語の Cloudflare の画面からログインする（するまでは PC の中）」を書き、中継・ログインの窓・7 日・鍵の欄を消したこと・
// 手元でやり直すこと・区切り 15 秒・録音中のページの状態と帯・Windows の知らせ・［この会議は PC の中だけ］の場所・カード「オフライン」・録音中の再起動の守り・
// 接続先を平易な日本語で書く。前の自前のログイン（確認コードのメール・Resend・30 日／180 日）は書かない
test('0.8.0: CHANGELOG の 0.8.0 の節は、頭に更新の後の Cloudflare の画面でのログインを書き、中継・ログインの窓・7 日・鍵の欄・手元のやり直し・15 秒・帯・再起動の守りを書く', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(cl.indexOf('## natsu-v0.8.0') >= 0 && cl.indexOf('## natsu-v0.8.0') < cl.indexOf('## natsu-v0.7.0'), '0.8.0 の節が 0.7.0 の上に無い');
  const sec = cl.slice(cl.indexOf('## natsu-v0.8.0'), cl.indexOf('## natsu-v0.7.0'));
  const head = sec.split('\n').slice(0, 4).join('\n');
  assert.ok(head.includes('［更新して再起動］'), '頭に［更新して再起動］で当たることが無い');
  assert.ok(head.includes('更新の後、設定の「アカウント」の［ログイン］を押し、英語の Cloudflare の画面で会社のメールアドレスとメールの 6 けたのコードでログインしてください。ログインするまでは PC の中で文字起こしします'),
    '頭に更新の後のログインが無い');
  for (const w of ['文字起こしの中継', 'workers.dev', 'OpenAI', '［ログイン］', '［Send login code］', '［Sign in］', '7 日', '［ログインし直す］', '［詳細設定（管理者用）］', '鍵',
    'PC の中で文字起こしし直します', 'この会議は PC の中だけ', '15 秒', '録音中のページ', '［もう一度］', 'Windows の知らせ', 'オフライン', '［PC の中で試す］', '再起動',
    'natsu-relay.natsu-code.workers.dev', '<チームの名前>.cloudflareaccess.com', 'claude.ai', 'api.anthropic.com', '管理者の手順']) {
    assert.ok(sec.includes(w), `0.8.0 の節に「${w}」が無い`);
  }
  for (const w of ['確認コード', 'Resend', '30 日', '180 日', '［確認コードを送る］', 'nt1_', '1 か月', '1 month']) assert.ok(!sec.includes(w), `0.8.0 の節に前のログインの「${w}」を書いた`);
  assert.ok(!/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.8.0 の節にチームのドメインの字面がある');
  assert.ok(!sec.includes('api.groq.com') && !sec.includes('api.openai.com'), '0.8.0 の節に PC が直に送る前の送り先を書いた');
  assert.ok(!/notion/i.test(sec), '0.8.0 の節に「Notion」と書いた');
});

// ---------------------------------------------------------------- 0.9.0 G-2（OF8・D27・D28）
// 計画 docs/plans/2026-10-20-090.md の Task G-2「案内に書くこと」。版は G-3 で上げるので、CHANGELOG の 0.9.0 の節はそれまで計画の
// 「CHANGELOG の 0.9.0 の節（下書き）」に置き、G-3 が版を上げる commit で CHANGELOG.md の頭へ移す（今の版の節が先頭という守りを崩さない）
const secOf = (md, heading) => {
  const i = md.indexOf(`\n${heading}`);
  if (i < 0) return '';
  const rest = md.slice(i + 1);
  const j = rest.indexOf('\n## ', 1);
  return j < 0 ? rest : rest.slice(0, j);
};
// 0.10.0 LS-5（D59）で意図して変えた: 要約の組を外して取り込みが約 0.6GB になり、ボタンの数は今の計算（画面の文は `約 ${fetchGB(need)}`）
const FETCH_BTN = 'ローカル AI を使う（約 0.6GB を取り込む）';
test('0.9.0: README・INSTALL は手順3を任意と書き、ログインを先に書く。［ローカル AI を使う（約 …GB を取り込む）］は画面にある', () => {
  assert.ok(app.includes('ローカル AI を使う（約 ${fetchGB(need)} を取り込む）'), '画面に［ローカル AI を使う（約 …GB を取り込む）］が無い');
  // 0.9.3 M-0（D54）で意図して変えた: 手順3 の見出しと取り込みのボタンは「ローカル AI を使う」、PC の中だけの会議は「オフラインモード」
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 7）で意図して変えた: 手順3 は任意でなく、最初の起動で自動の取り込み（［取り込まない］で断れる）
  const step3 = '## 手順3. ローカル AI の取り込み（約 0.6GB。最初の起動で自動）';
  assert.ok(install.includes(`\n${step3}\n`), 'INSTALL の手順3 の見出しが自動の取り込みの形でない');
  const login = install.indexOf('\n## ログインする');
  assert.ok(login > 0 && login < install.indexOf(`\n${step3}`), 'INSTALL のログインの手順が手順3 の前に無い');
  assert.ok(!install.includes('この時点で起動はしますが、文字起こしと要約はまだ動きません。'), 'INSTALL に「まだ動きません」が残っている');
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 「会議と音声入力が使えます」は「会議が使えます」
  assert.ok(install.includes('設定の「アカウント」でログインすると、インターネットにつながっているときは会議が使えます。'));
  const s3 = secOf(install, step3);
  assert.ok(s3.includes(`［${FETCH_BTN}］`), 'INSTALL の手順3 に初めのボタンの名前が無い');
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 「音声入力はオフラインでは始めません」の文を消した
  for (const w of ['オフラインの会議', '音声を残し', 'オフラインモード', '［取り込まない］']) assert.ok(s3.includes(w), `INSTALL の手順3 に「${w}」が無い`);
  assert.ok(!s3.includes('音声入力'), 'INSTALL の手順3 に音声入力');
  // 0.21.0 Task G で意図して変えた: 前提の空きは「ローカル AI の取り込みに約 2GB（［取り込まない］を押したときは要らない）」（点検で、係が求める空き 約 1.7GB に直した）
  assert.ok(/ローカル AI の取り込みに \*\*約 2GB\*\* 必要です.*［取り込まない］を押したときは要りません/.test(install.split('\n').slice(0, 20).join('\n')),
    'INSTALL の前提の空きが自動の取り込みの書き方でない');
  assert.ok(!install.includes('ふつうは手順3（［PC の中の文字起こしを取り込む］）で足ります。'), 'INSTALL の困ったときに手順3 が要る書き方が残っている');
  // 0.21.0 Task G で意図して変えた: README は自動の取り込みと［取り込まない］
  assert.ok(readme.includes(`［${FETCH_BTN}］`) && readme.includes('［取り込まない］') && readme.includes('最初の起動で自動'), 'README に自動の取り込みと［取り込まない］が無い');
  const ps = read('get-installer.ps1');
  assert.ok(ps.includes('インストールしたら NaTsu を起動し、［設定］→［アカウント］でログインしてください。'), 'get-installer.ps1 の終わりの案内がログインを先に言わない');
  // 0.21.0 Task G で意図して変えた: 取り込みは最初の起動で自動。断るのは［取り込まない］、後で取り込むのは初めのボタン
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4・6）で意図して変えた: ローカル AI の言い方はカードの頭の1行と同じ。要約は設定で選んだ AI でも作る
  assert.ok(ps.includes(`ローカル AI（文字起こしを PC の中でする AI。約 0.6GB）は、最初の起動で自動で取り込みます（途中で切れても続きから取ります）。要らないときは［設定］→［ローカル AI］の［取り込まない］を押します。後で取り込むときは、同じ所の［${FETCH_BTN}］を押します。要約は、つながっているときに Claude Code（［設定］→［要約］で選んだ AI）で作ります。`));
});

const SECS = (() => {
  const m = app.match(/const SETTINGS_SECS = (\[[^\]]+\]);/);
  return m ? [...m[1].matchAll(/name: '([^']+)'/g)].map((x) => x[1]) : [];
})();
test('0.9.0: README・INSTALL に「設定タブ」「設定のタブ」の言葉が無く、設定の項目の名前は画面の SETTINGS_SECS の名前', () => {
  assert.deepStrictEqual(SECS, ['アカウント', '一般', '録音', '要約', 'ローカル AI', '更新']);   // 0.9.3 M-0（D54）で意図して変えた
  for (const [f, t] of [['README.md', readme], ['INSTALL.md', install], ['get-installer.ps1', read('get-installer.ps1')]]) {
    assert.ok(!t.includes('設定タブ') && !t.includes('設定のタブ'), `${f} に「設定タブ」「設定のタブ」がある`);
    const named = [...t.matchAll(/［設定］→［([^］]+)］/g), ...t.matchAll(/［設定］の「([^」]+)」/g)].map((m) => m[1]);
    for (const n of named) assert.ok(SECS.includes(n), `${f} の［設定］の「${n}」が設定の項目の名前でない`);
  }
  // 0.17.0 Task G の後半（2026-11-17 の持ち主の答え 3「字だけにする（おすすめ）」・R104）で意図して変えた: 画面の［設定］の印は線のアイコンになったので、README は［設定］と書く
  assert.ok(readme.includes('［設定］は、今のページの上に開きます。左の列で項目を選び、上の欄で設定の名前を探せます。Esc か × で閉じます。'), 'README に設定のポップアップの使い方が無い');
});

test('0.9.0: README は録音バーの置き場所（8か所・吸い付く・左右の中央は縦・× で隠す・出し直し）と5つの点・相手の声の印を書き、引いた名前は画面にある', () => {
  for (const w of ['8か所', 'ドラッグ', '縦', '×', '［録音バーを出す］', '［録音バーを表示］', '5つの点', 'スピーカーの印']) assert.ok(readme.includes(w), `README に「${w}」が無い`);
  assert.ok(app.includes('録音バーを出す'), '画面に［録音バーを出す］が無い');
  assert.ok(main.includes("label: '録音バーを表示'"), 'トレイに［録音バーを表示］が無い');
});

// 0.22.4（計画 docs/plans/2026-12-25-0.22.4.md）で意図して変えた: 2026-12-22 に会社の回線で保存でき、テザリングでは保存できなかったので、「保存できないときは別の回線に切り替える」にした
test('D28: README の管理者の手順の頭に、Cloudflare の画面で保存できないときは別の回線に切り替える1段がある（漏れたときの手順にも）', () => {
  const D28 = '会社の回線から Cloudflare の画面に書き込めないこと（Worker の秘密の欄の追加・変更、Access の決まりの変更など）があります。「もう一度お試しください」などと出て保存できないときは、別の回線（会社の回線・自宅の回線・スマートフォンのテザリングなど）に切り替えて、もう一度保存してください（2026-12-22 には、会社の回線で保存でき、テザリングでは保存できませんでした）。見るだけの操作と、GitHub の［Run workflow］は、どの回線でもできます。';
  const admin = secOf(readme, '## 管理者の手順');
  const head = admin.slice(0, admin.indexOf('\n### '));
  assert.ok(head.includes(D28), 'README の管理者の手順の頭に D28 の1段が無い');
  const leak = admin.slice(admin.indexOf('### 鍵とトークンが漏れたかもしれないとき'));
  assert.ok(leak.slice(0, leak.indexOf('\n### ', 4)).includes('保存できないときは、別の回線に切り替えて'), '漏れたときの手順に別の回線の1行が無い');
});

test('D27: README の頭の「このリポジトリについて」に、公開のリポジトリの決まりの1段がある', () => {
  const D27 = 'このリポジトリは作っている間は公開しています。会社の名前・会社のドメイン・人の名前・社内の情報は、コード・文書・テストに書きません（公開前の確認の決まり）。';
  const i = readme.indexOf('\n## このリポジトリについて\n');
  assert.ok(i > 0 && i < readme.indexOf('\n## 機能'), 'README の頭に「このリポジトリについて」が無い');
  assert.ok(secOf(readme, '## このリポジトリについて').includes(D27));
  // 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.mdの作ること 5）で意図して足した: 権利者の名前の例外
  assert.ok(secOf(readme, '## このリポジトリについて').includes(`${D27}ただし、著作権の表示のため、\`src/licenses/NaTsu.txt\` に権利者の名前と問い合わせ先を書きます。`));
});

// CHANGELOG の 0.9.0 の節（G-3 までは計画の下書き）の［…］は、どれも画面かトレイの名前（src/ にある）。案内の語を画面で探せるように
// 0.9.0 G-3 で意図して変えた: 版を上げたので、節を計画の下書きから CHANGELOG.md の頭（0.8.0 の節の上）へ移した。計画の下書きはもう見ない
// （計画には「移した」の1行だけを残す）
const changelog090 = () => {
  const cl = read('CHANGELOG.md');
  if (!/\n## natsu-v0\.9\.0( （[^）]+）)?\n/.test(cl)) return '';
  return secOf(cl, '## natsu-v0.9.0');
};
test('0.9.0: CHANGELOG の 0.9.0 の節（G-3 で計画の下書きから移した）は 0.8.0 の節の上にあり、任意の取り込み・設定の画面・録音バー・帯の文を書き、引いた［…］はどれも src/ にある', () => {
  const sec = changelog090();
  assert.ok(sec, 'CHANGELOG.md に 0.9.0 の節が無い');
  const cl = read('CHANGELOG.md');
  assert.ok(cl.indexOf('## natsu-v0.9.0') < cl.indexOf('## natsu-v0.8.0'), '0.9.0 の節が 0.8.0 の上に無い');
  const plan = read('docs/plans/2026-10-20-090.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.9.0 の節（下書き）\n');
  assert.ok(d < 0 || !plan.slice(d, plan.indexOf('\n### ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（G-3 で移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '任意', 'もう取り込んでいる PC は、今までどおりです。', 'この会議は PC の中だけ', 'Esc か × で閉じます',
    '8か所', '縦', '精度が落ちます', 'ネットワークから外れた']) assert.ok(sec.includes(w), `0.9.0 の節に「${w}」が無い`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 5, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.9.0 の節の［${n}］が src/ に無い`);
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.9.0 の節に書いてはいけない字面がある');
});

// 0.9.1（計画 docs/plans/2026-10-21-091.md の「CHANGELOG の 0.9.1 の節（下書き）」）: 版を 0.9.1 に上げる commit で、下書きを CHANGELOG.md の頭
// （0.9.0 の節の上）へ移した（0.9.0 G-3 と同じ手順）。計画には「移した」の1行だけを残す。引いた［…］はどれも画面の名前（src/ にある）
test('0.9.1: CHANGELOG の 0.9.1 の節（計画の下書きから移した）は 0.9.0 の節の上にあり、自動で止めること・無音の区間を送らないことを書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(hasSec(cl, '0.9.1'), 'CHANGELOG.md に 0.9.1 の節が無い');
  const sec = secOf(cl, '## natsu-v0.9.1');
  assert.ok(cl.indexOf('## natsu-v0.9.1') < cl.indexOf('## natsu-v0.9.0'), '0.9.1 の節が 0.9.0 の上に無い');
  const plan = read('docs/plans/2026-10-21-091.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.9.1 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.9.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '会議は終わりましたか？', '［続ける］', '［終了して作成］', '一時停止の間は数えません', '話し声が無いときに自動で止める',
    'クラウドにも PC の中の文字起こしにも送らず', '小さな声の短い発言は今までどおり文字にします']) assert.ok(sec.includes(w), `0.9.1 の節に「${w}」が無い`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 4, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.9.1 の節の［${n}］が src/ に無い`);
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.9.1 の節に書いてはいけない字面がある');
});

// 0.9.2（計画 docs/plans/2026-10-21-092.md の「CHANGELOG の 0.9.2 の節（下書き）」）: 版を 0.9.2 に上げる commit で、下書きを CHANGELOG.md の頭
// （0.9.1 の節の上）へ移した（0.9.1 と同じ手順）。計画には「移した」の1行だけを残す。引いた［…］はどれも画面の名前（src/ にある）
test('0.9.2: CHANGELOG の 0.9.2 の節（計画の下書きから移した）は 0.9.1 の節の上にあり、説明の1行と ⓘ・注意は見えたまま・［ヘルプ］・検索の直しを書き、引いた［…］と画面の文はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(hasSec(cl, '0.9.2'), 'CHANGELOG.md に 0.9.2 の節が無い');
  const sec = secOf(cl, '## natsu-v0.9.2');
  assert.ok(cl.indexOf('## natsu-v0.9.2') < cl.indexOf('## natsu-v0.9.1'), '0.9.2 の節が 0.9.1 の上に無い');
  const plan = read('docs/plans/2026-10-21-092.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.9.2 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.9.2 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '見える説明は1行だけ', 'ⓘ を押すと出ます', 'Esc', '大事な注意は、今までどおり見えたまま', 'ⓘ の中の言葉でも探せます',
    '［ヘルプ］', 'ヘルプで詳しく見る ↗', '説明の下に並べました', '名前に当たらない行']) assert.ok(sec.includes(w), `0.9.2 の節に「${w}」が無い`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 2, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.9.2 の節の［${n}］が src/ に無い`);
  // 節が引く画面の文（「…」）も、画面にそのままある
  for (const q of ['※ 録音していることは、会議の参加者に伝えてください。', 'ヘルプで詳しく見る ↗', '録音されるスピーカー']) {
    assert.ok(sec.includes(q), `0.9.2 の節に「${q}」が無い`);
    assert.ok(read('src/renderer/app.html').includes(q), `0.9.2 の節の「${q}」が画面に無い`);
  }
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.9.2 の節に書いてはいけない字面がある');
});

// 0.9.3（計画 docs/plans/2026-10-22-093.md の「CHANGELOG の 0.9.3 の節（下書き）」）: 版を 0.9.3 に上げる commit で、下書きを CHANGELOG.md の頭
// （0.9.2 の節の上）へ移した（0.9.2 と同じ手順）。計画には「移した」の1行だけを残す。引いた［…］はどれも画面の名前（src/ にある。パネルの nudge.html も）。
// 前の名前（［この会議は PC の中だけ］）は「名前を変えました」の行で前の名前として引くので、src/ に無くてよい（D54 で画面から消した）
test('0.9.3: CHANGELOG の 0.9.3 の節（計画の下書きから移した）は 0.9.2 の節の上にあり、会議の検出の通知・音の波・名前の付け直し・オフラインモードの札を書き、引いた［…］と画面の文はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(hasSec(cl, '0.9.3'), 'CHANGELOG.md に 0.9.3 の節が無い');
  const sec = secOf(cl, '## natsu-v0.9.3');
  assert.ok(cl.indexOf('## natsu-v0.9.3') < cl.indexOf('## natsu-v0.9.2'), '0.9.3 の節が 0.9.2 の上に無い');
  const plan = read('docs/plans/2026-10-22-093.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.9.3 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.9.3 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'AI 議事録を始める', '［文字起こしを始める］', 'オフラインモードで始める', '30 秒で消え', '画面の共有にも写りません',
    '音を聞いて会議を見つけているのではありません', '会議の検出の通知', '音の波', '音が入っていません', '聞き取り中…（約 15 秒ごとに文字になります）',
    '［オフラインモード］', 'ローカル AI', 'オフラインモード中', '議事録を記録中（相手の声も・オフライン）', '戻すボタンは今までどおりありません']) assert.ok(sec.includes(w), `0.9.3 の節に「${w}」が無い`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/renderer/nudge.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const OLD_NAMES = ['この会議は PC の中だけ'];
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))].filter((n) => !OLD_NAMES.includes(n));
  assert.ok(names.length >= 4, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.9.3 の節の［${n}］が src/ に無い`);
  // 節が引く画面の文（「…」）も、画面にそのままある
  for (const q of ['AI 議事録を始める', 'オフラインモードで始める', '会議の検出の通知', '音が入っていません', 'オフラインモード中']) assert.ok(src.includes(q), `0.9.3 の節の「${q}」が画面に無い`);
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.9.3 の節に書いてはいけない字面がある');
});

// 0.9.4（計画 docs/plans/2026-10-22-094.md の「CHANGELOG の 0.9.4 の節（下書き）」）: 版を 0.9.4 に上げる commit で、持ち主の答えに合わせて書き直した下書きを
// CHANGELOG.md の頭（0.9.3 の節の上）へ移した。計画には「移した」の1行だけを残す。外した「速さを測る」・軽いモデルは書かない。
// 前の名前（［文字起こしを打ち切って要約］・ローカル AI の設定）は前の名前として引くので、src/ に無くてよい
test('0.9.4: CHANGELOG の 0.9.4 の節（計画の下書きから移した）は 0.9.3 の節の上にあり、会議の検出の直し・音声を残す・遅い PC・音の波・録音バー・名前を書き、外したものは書かず、引いた［…］と画面の文はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(hasSec(cl, '0.9.4'), 'CHANGELOG.md に 0.9.4 の節が無い');
  const sec = secOf(cl, '## natsu-v0.9.4');
  assert.ok(cl.indexOf('## natsu-v0.9.4') < cl.indexOf('## natsu-v0.9.3'), '0.9.4 の節が 0.9.3 の上に無い');
  const plan = read('docs/plans/2026-10-22-094.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.9.4 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.9.4 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '参加の前の画面', 'AI 議事録を始める', '文字起こし待ち', '［文字起こしを後回しにして要約］', '会議の後に PC で文字起こし',
    '90 秒', '5つの点', '相手の声を録れません', '保存の音', 'ローカル AI', '15 秒']) assert.ok(sec.includes(w), `0.9.4 の節に「${w}」が無い`);
  for (const w of ['速さを測る', 'medium', '軽いモデル']) assert.ok(!sec.includes(w), `外したもの「${w}」が 0.9.4 の節にある`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/renderer/nudge.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const OLD_NAMES = ['文字起こしを打ち切って要約'];
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))].filter((n) => !OLD_NAMES.includes(n));
  assert.ok(names.length >= 2, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.9.4 の節の［${n}］が src/ に無い`);
  for (const q of ['AI 議事録を始める', '相手の声を録れません', 'ローカル AI']) assert.ok(src.includes(q), `0.9.4 の節の「${q}」が画面に無い`);
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.9.4 の節に書いてはいけない字面がある');
});

// 0.10.0 LN-3（D72・決めたこと 144・設計書 L5）: インストーラーが natsu:// を利用者ごとに登録する（HKCU。管理者の権限は要らない。消すときに外れる）
test('LN-3: build.protocols は natsu の1つ（名前「NaTsu の議事録」）', () => {
  assert.deepStrictEqual(pkg.build.protocols, [{ name: 'NaTsu の議事録', schemes: ['natsu'] }]);
  assert.strictEqual(pkg.build.nsis.perMachine, false, '利用者ごとの入れ方でないと HKCU に書けない');
});

// 0.10.0（計画 docs/plans/2026-10-20-100.md の「CHANGELOG の 0.10.0 の節（下書き）」）: 版を 0.10.0 に上げる commit で、G-1 で画面の言葉に合わせた下書きを
// CHANGELOG.md の頭（0.9.4 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.10.0: CHANGELOG の 0.10.0 の節（計画の下書きから移した）は 0.9.4 の節の上にあり、Claude から読むこと・Anthropic へ送られること（オフラインモードの会議も）・リンク・ポータブル版をやめること・要約は Claude Code だけ・要約待ちを書き、引いた［…］と画面の文はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  assert.ok(hasSec(cl, '0.10.0'), 'CHANGELOG.md に 0.10.0 の節が無い');
  const sec = secOf(cl, '## natsu-v0.10.0');
  assert.ok(cl.indexOf('## natsu-v0.10.0') < cl.indexOf('## natsu-v0.9.4'), '0.10.0 の節が 0.9.4 の節の上に無い');
  const plan = read('docs/plans/2026-10-20-100.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.10.0 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.10.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'Claude デスクトップ', 'Claude（Anthropic）へ送られます', '［オフラインモード］', '学習', '読むだけ', '［リンクを写す］', '［選ぶ］',
    'ポータブル版', '0.9.4', '要約待ち（つながったら作ります）', '約 5 GB', '約 0.6 GB', '守秘', 'NaTsu が起動しています']) assert.ok(sec.includes(w), `0.10.0 の節に「${w}」が無い`);
  for (const w of ['llama', 'Gemma', 'D62', 'D63', '外へ送りません']) assert.ok(!sec.includes(w), `0.10.0 の節に「${w}」がある`);
  const src = ['src/renderer/app.html', 'src/renderer/overlay.html', 'src/renderer/nudge.html', 'src/main.js', 'src/mainlib.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 5, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.10.0 の節の［${n}］が src/ に無い`);
  // 0.22.2 Task C（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 8・AQ2212-4・「意図して変えるテスト」）で意図して変えた: カードの見出しを「AI との連携（MCP）」にしたので、
  // 0.10.0 の節の前の見出し「Claude との連携（MCP）」の代わりに今の見出しを見る（0.10.0 の節は前の版の記録なので直さない）
  for (const q of ['AI との連携（MCP）', '要約待ち（つながったら作ります）']) assert.ok(src.includes(q), `0.10.0 の節の「${q}」が画面に無い`);
  assert.ok(!/notion/i.test(sec) && !/(?<![\w-])[a-z0-9-]+\.cloudflareaccess\.com/i.test(sec), '0.10.0 の節に書いてはいけない字面がある');
});

// 0.10.1（計画 docs/plans/2026-10-23-101.md の「CHANGELOG の 0.10.1 の節（下書き）」）: 版を 0.10.1 に上げる commit で、下書きを日付つきの見出し
// （## natsu-v0.10.1 （2026-10-24））で CHANGELOG.md の頭（0.10.0 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.10.1: CHANGELOG の 0.10.1 の節（計画の下書きから移した）は日付つきの見出しで 0.10.0 の節の上にあり、Store 版の新しい場所・0.10.0 で登録した人・動いている間は変えない・ほかの設定を残すを書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.10.1 （2026-10-24）'), 'CHANGELOG.md に「## natsu-v0.10.1 （2026-10-24）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.10.1') < cl.indexOf('## natsu-v0.10.0'), '0.10.1 の節が 0.10.0 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.10.1');
  const plan = read('docs/plans/2026-10-23-101.md');
  const d = plan.indexOf('\n### CHANGELOG の 0.10.1 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.10.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('［更新して再起動］'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'Microsoft Store', 'Claude-Data', '0.10.0 で登録した人へ', '［登録し直す］', '動いている間は', 'もう一度押す', '控え']) assert.ok(sec.includes(w), `0.10.1 の節に「${w}」が無い`);
  assert.ok(!/<[a-z]/i.test(sec), '0.10.1 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 4, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.10.1 の節の［${n}］が src/ に無い`);
  // 0.22.2 Task C（決めたこと 7・8・「意図して変えるテスト」）で意図して変えた: 知らせ mcpFix の頭を「Claude デスクトップへの登録を直します。」に（カードの見出しが変わったため）
  assert.ok(src.includes('Claude デスクトップへの登録を直します。'), '0.10.1 の節の知らせの文が main に無い');
});

// 0.11.0（計画 docs/plans/2026-10-22-110.md の「CHANGELOG の 0.11.0 の節（下書き）」）: 版を 0.11.0 に上げる commit（G）で、下書きを日付つきの見出し
// （## natsu-v0.11.0 （2026-10-24））で CHANGELOG.md の頭（0.10.1 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.11.0: CHANGELOG の 0.11.0 の節（計画の下書きから移した）は日付つきの見出しで 0.10.1 の節の上にあり、会議の種類とメモの型・未確認・締め・打ち合わせの質を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.11.0 （2026-10-24）'), 'CHANGELOG.md に「## natsu-v0.11.0 （2026-10-24）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.11.0') < cl.indexOf('## natsu-v0.10.1'), '0.11.0 の節が 0.10.1 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.11.0');
  const plan = read('docs/plans/2026-10-22-110.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.11.0 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.11.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('打ち合わせの質」（25 点）'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '会議の種類', '一般・その他', '自動', '未確認', '（メモより）', '持ち越し', '次に気をつけること', '担当: 要確認', '打ち合わせの質', '人の評価ではありません']) assert.ok(sec.includes(w), `0.11.0 の節に「${w}」が無い`);
  assert.ok(!/<[a-z]/i.test(sec), '0.11.0 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 2, `引いた［…］が少ない: ${names.join('・')}`);
  for (const n of names) assert.ok(src.includes(n), `0.11.0 の節の［${n}］が src/ に無い`);
});

// 0.11.1（計画 docs/plans/2026-10-24-logo.md の「CHANGELOG の 0.11.1 の節（下書き）」）: 版を 0.11.1 に上げる commit（LG-8）で、下書きを日付つきの見出し
// （## natsu-v0.11.1 （2026-10-25））で CHANGELOG.md の頭（0.11.0 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.11.1: CHANGELOG の 0.11.1 の節（計画の下書きから移した）は日付つきの見出しで 0.11.0 の節の上にあり、新しいロゴ・暗い画面の白い箱・録音中の赤い線・ピン留めのアイコンは入れ直しで変わることを書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.11.1 （2026-10-25）'), 'CHANGELOG.md に「## natsu-v0.11.1 （2026-10-25）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.11.1') < cl.indexOf('## natsu-v0.11.0'), '0.11.1 の節が 0.11.0 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.11.1');
  const plan = read('docs/plans/2026-10-24-logo.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.11.1 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.11.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('尻尾の中に音の波'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'ロゴを新しくしました', 'リス', '白い箱', '尻尾の線が赤く', 'インストーラーで入れ直したとき']) assert.ok(sec.includes(w), `0.11.1 の節に「${w}」が無い`);
  assert.ok(!/<[a-z]/i.test(sec), '0.11.1 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 1, `引いた［…］が無い`);
  for (const n of names) assert.ok(src.includes(n), `0.11.1 の節の［${n}］が src/ に無い`);
});

// 0.12.0（計画 docs/plans/2026-10-22-120.md の「CHANGELOG の 0.12.0 の節（下書き）」）: 版を 0.12.0 に上げる commit（Task G）で、下書きを日付つきの見出し
// （## natsu-v0.12.0 （2026-10-25））で CHANGELOG.md の頭（0.11.1 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.12.0: CHANGELOG の 0.12.0 の節（計画の下書きから移した）は日付つきの見出しで 0.11.1 の節の上にあり、［更新して再起動］で当てられること・「自分」「相手」・時刻の順・同じ部屋・ヘッドホン・要約と［コピー］と Claude・取り込みが切れた後を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.12.0 （2026-10-25）'), 'CHANGELOG.md に「## natsu-v0.12.0 （2026-10-25）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.12.0') < cl.indexOf('## natsu-v0.11.1'), '0.12.0 の節が 0.11.1 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.12.0');
  const plan = read('docs/plans/2026-10-22-120.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.12.0 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.12.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('同時に話した所は両方の行が出ます'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '「自分」「相手」', '話した時刻の順', '同じ部屋の人', 'ヘッドホン', '要約と文字起こしの［コピー］', 'Claude から読む', '取り込みが途中で切れた']) assert.ok(sec.includes(w), `0.12.0 の節に「${w}」が無い`);
  assert.ok(!/<[a-z]/i.test(sec), '0.12.0 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 2, `引いた［…］が少ない`);
  for (const n of names) assert.ok(src.includes(n), `0.12.0 の節の［${n}］が src/ に無い`);
});

// 0.12.1（計画 docs/plans/2026-10-24-121.md の「CHANGELOG の 0.12.1 の節（下書き）」）: 版を 0.12.1 に上げる commit（LV-7）で、下書きを日付つきの見出し
// （## natsu-v0.12.1 （2026-10-25））で CHANGELOG.md の頭（0.12.0 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.12.1: CHANGELOG の 0.12.1 の節（計画の下書きから移した）は日付つきの見出しで 0.12.0 の節の上にあり、［更新して再起動］で当てられること・会議を出たら止める・6 秒・LN4 の知らせ・ミュート・一時停止・録り直しと［コピー］・設定・経過を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.12.1 （2026-10-25）'), 'CHANGELOG.md に「## natsu-v0.12.1 （2026-10-25）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.12.1') < cl.indexOf('## natsu-v0.12.0'), '0.12.1 の節が 0.12.0 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.12.1');
  const plan = read('docs/plans/2026-10-24-121.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.12.1 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.12.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('議事録の経過に「終了（会議を出たので自動）」が残ります'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'Teams・Zoom・Chrome・Edge の会議を出ると', '6 秒ほど', '会議を出たので録音を止めました。議事録を作っています。', 'ミュート', '一時停止', '［コピー］', '［メモ］',
    '「会議を出たら自動で止める」', '終了（会議を出たので自動）']) assert.ok(sec.includes(w), `0.12.1 の節に「${w}」が無い`);
  assert.ok(!/<[a-z]/i.test(sec), '0.12.1 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 2, '引いた［…］が少ない');
  for (const n of names) assert.ok(src.includes(n), `0.12.1 の節の［${n}］が src/ に無い`);
});

// 0.13.0（計画 docs/plans/2026-10-24-130.md の「CHANGELOG の 0.13.0 の節（下書き）」。Task G・RDY-7）: 版を 0.13.0 に上げる commit で、下書きを日付つきの見出し
// （## natsu-v0.13.0 （2026-10-27））で CHANGELOG.md の頭（0.12.1 の節の上）へ移した。第2部（録音の前のページ）の行を頭に、取り込んだ help-light（ヘルプセンターを
// 明るい版だけに）の1行を最後に。計画には「移した」の1行だけを残す
test('0.13.0: CHANGELOG の 0.13.0 の節（計画の下書きから移した）は日付つきの見出しで 0.12.1 の節の上にあり、［更新して再起動］・録音の前のページと同意の文・/ メニュー・記法・Enter と Backspace・新しい型・⠿ と ＋・近道・［要約を再生成］の確かめ・ヘルプセンターの明るい版を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.13.0 （2026-10-27）'), 'CHANGELOG.md に「## natsu-v0.13.0 （2026-10-27）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.13.0') < cl.indexOf('## natsu-v0.12.1'), '0.13.0 の節が 0.12.1 の節の上に無い');
  const sec = secOf(cl, '## natsu-v0.13.0');
  const plan = read('docs/plans/2026-10-24-130.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.13.0 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.13.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('録音の前のページが開くので'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '［＋ 新しい議事録］', '［文字起こしを始める］', '始めると、録音と文字起こしに参加者全員が同意したものとみなされます。', '何も残りません',
    '/ （半角）', '「- 」', 'Enter', 'Backspace', '見出し1〜3', 'コールアウト', '⠿', '＋', 'Ctrl+Shift+0〜6', '［要約を再生成］', 'ヘルプセンター', '明るい']) assert.ok(sec.includes(w), `0.13.0 の節に「${w}」が無い`);
  assert.ok(sec.indexOf('［＋ 新しい議事録］') < sec.indexOf('/ （半角）'), '第2部の行が節の頭に無い');
  assert.ok(!/<[a-z]/i.test(sec), '0.13.0 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 5, '引いた［…］が少ない');
  for (const n of names) assert.ok(src.includes(n), `0.13.0 の節の［${n}］が src/ に無い`);
});

// 0.13.1（計画 docs/plans/2026-10-27-131.md の「CHANGELOG の 0.13.1 の節（下書き）」。Task G）: 版を 0.13.1 に上げる commit で、下書きを日付つきの見出し
// （## natsu-v0.13.1 （2026-10-28））で CHANGELOG.md の頭（0.13.0 の節の上）へ移した。持ち主が見る言葉で、字下げ・トグルと ▸・Ctrl+Alt+T・中へのドラッグ・
// 行の頭の Backspace（画面で上に見えている行: TQ1）・ヘルプの節と、点検の直しで利用者に分かるもの（閉じても打った文が消えない: NR39・拡大 200%: NR46・
// ［コピー］の見出し: NR40）を書く。計画には「移した」の1行だけを残す
test('0.13.1: CHANGELOG の 0.13.1 の節（計画の下書きから移した）は日付つきの見出しで 0.13.0 の節の上にあり、［更新して再起動］・Tab と Shift+Tab・トグルと ▸・Ctrl+Alt+T・中へのドラッグ・行の頭の Backspace・ヘルプの節・点検の直し（閉じても文が消えない・拡大 200%・［コピー］の見出し）を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.13.1 （2026-10-28）'), 'CHANGELOG.md に「## natsu-v0.13.1 （2026-10-28）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.13.1') < cl.indexOf('## natsu-v0.13.0'), '0.13.1 の節が 0.13.0 の節の上に無い');
  // 0.13.2 で意図して変えた: CHANGELOG の頭は 0.13.2 の節になった（0.13.1 の節はそのすぐ下: 下の 0.13.2 のテスト）
  const sec = secOf(cl, '## natsu-v0.13.1');
  const plan = read('docs/plans/2026-10-27-131.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.13.1 の節（下書き）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.13.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('Shift+Tab で字下げできるように'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'Tab', 'Shift+Tab', 'トグル', 'トグル見出し1〜3', '▸', '「> 」', 'Ctrl+Enter', 'Ctrl+Alt+T', '⠿', '中へ入れられる', 'Backspace',
    '画面ですぐ上に見えている行', '［アクション］', '［コピー］', '見出しのまま', '打った文は消えません', '拡大 200%', '1字ずつに折れない', 'ヘルプセンター', '「要約を書き直す」', '「入れ子とトグル」']) {
    assert.ok(sec.includes(w), `0.13.1 の節に「${w}」が無い`);
  }
  assert.ok(!/<[a-z]/i.test(sec), '0.13.1 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.13.1 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 3, '引いた［…］が少ない');
  for (const n of names) assert.ok(src.includes(n), `0.13.1 の節の［${n}］が src/ に無い`);
  const help = read('help/articles/summary/edit-summary.md');
  assert.ok(help.includes('## 入れ子とトグル {#nest}'), 'ヘルプの記事に「入れ子とトグル」の節が無い（CHANGELOG が引く節）');
});

// 0.13.2（計画 docs/plans/2026-10-28-132.md の「CHANGELOG の 0.13.2 の節（下書き）」。Task G）: 版を 0.13.2 に上げる commit で、下書きを日付つきの見出し
// （## natsu-v0.13.2 （2026-10-29））で CHANGELOG.md の頭（0.13.1 の節の上）へ移した。持ち主が読む言葉で、自動で開くログインの窓・帯・残った区間をログインしていれば
// クラウドで・［もう一度文字起こし］と「残り n 区間」・パネルを下の中央に・会議を出て止めた知らせを書く。計画には「移した」の1行だけを残す
test('0.13.2: CHANGELOG の 0.13.2 の節（計画の下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.13.1 の節の上）にあり、ログインの窓・帯・残った区間をクラウドで・［もう一度文字起こし］と残り n 区間・パネルを下の中央に・会議を出た知らせを書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.13.2 （2026-10-29）'), 'CHANGELOG.md に「## natsu-v0.13.2 （2026-10-29）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.13.2') < cl.indexOf('## natsu-v0.13.1'), '0.13.2 の節が 0.13.1 の節の上に無い');
  // 0.14.0 で意図して変えた: CHANGELOG の頭は 0.14.0 の節になった（0.13.2 の節はそのすぐ下: 下の 0.14.0 のテスト）
  const sec = secOf(cl, '## natsu-v0.13.2');
  const plan = read('docs/plans/2026-10-28-132.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.13.2 の節（下書き。G で日付つきの見出しにして移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.13.2 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('ログインしていないことに気づけるようにしました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'ログインの窓', '自動で開きます', '× で閉じて', 'NaTsu を起動し直すまで', 'オフラインモードの会議', '録音の途中に窓が開くことはありません',
    'ログインしていないため PC で文字起こししています。', '［ログイン］', 'クラウドで文字起こし', 'ログインした直後', '「文字起こし待ち: 残り n 区間」', '［もう一度文字起こし］',
    '1区間ずつ減ります', '画面の下の中央', '⌄ のメニューは上に開きます', '会議を出たので録音を止めました。議事録を作っています。', 'その議事録を開く']) {
    assert.ok(sec.includes(w), `0.13.2 の節に「${w}」が無い`);
  }
  assert.ok(!/<[a-z]/i.test(sec), '0.13.2 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.13.2 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 3, '引いた［…］が少ない');
  for (const n of names) assert.ok(src.includes(n), `0.13.2 の節の［${n}］が src/ に無い`);
  assert.ok(src.includes('ログインしていないため PC で文字起こししています。'), '帯の文が src/ に無い');
});

// 0.14.0（計画 docs/plans/2026-10-26-140.md の「CHANGELOG の 0.14.0 の節（下書き）」。Task G）: 版を 0.14.0 に上げる commit で、下書きを日付つきの見出し
// （## natsu-v0.14.0 （2026-11-03））で CHANGELOG.md の頭（0.13.2 の節の上）へ移した。持ち主が読む言葉で、文字の飾り・色・リンク・元に戻す・貼り付けの変換・
// Ctrl+Shift+V・行の選び・メモの行（Claude に渡る形と［コピー］は今と同じ: BQ25 (a)）・Ctrl+W と近道の一覧・NaTsu の中の音声入力（自動貼り付けを切っていても入る: BQ36）・
// 口述の整え（送るのはクラウドで文字起こししたときだけ・PC の中では送らない・2 秒・300 字: BQ35・設定で切れる・「フィラー除去」を切っていた人は切れたまま: BQ24 (a)・
// ［元の文をコピー］）を書く。計画には「移した」の1行だけを残す。参考にした2つのアプリの名前は書かない
test('0.14.0: CHANGELOG の 0.14.0 の節（計画の下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.13.2 の節の上）にあり、飾り・元に戻す・貼り付け・行の選び・メモの行・近道・NaTsu の中の音声入力・口述の整えを書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.14.0 （2026-11-03）'), 'CHANGELOG.md に「## natsu-v0.14.0 （2026-11-03）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.14.0') < cl.indexOf('## natsu-v0.13.2'), '0.14.0 の節が 0.13.2 の節の上に無い');
  // 0.15.0 で意図して変えた: CHANGELOG の頭は 0.15.0 の節になった（0.14.0 の節はそのすぐ下: 下の 0.15.0 のテスト）
  const sec = secOf(cl, '## natsu-v0.14.0');
  const plan = read('docs/plans/2026-10-26-140.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.14.0 の節（下書き。BQ13〜BQ30 の答えを入れた）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.14.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('Ctrl+Z で元に戻し、Ctrl+Shift+Z か Ctrl+Y でやり直せるようになりました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', '太字', '斜体', '下線', '取り消し線', 'コード', 'リンク', '［色 ▸］', 'Ctrl+B', 'Ctrl+K', 'Ctrl を押しながらクリック',
    'Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+Y', 'NaTsu を終えるまで', '［要約を再生成］', '戻せません', 'Word', 'Teams', 'Markdown', 'Ctrl+Shift+V', '文字だけ',
    'Esc', 'Shift+↑', 'メモも、要約と同じ行の欄', '「■ 」', '今までと同じ形', 'Ctrl+W', '窓は閉じません', '近道の一覧', 'Ctrl+Shift+Space',
    'クリップボードを通さず', '「文字起こし後、カーソル位置へ自動貼り付け」を切っていても', '今までどおり', '言い直し', '箇条書き',
    '音声をクラウドで文字起こししたときだけ', '辞書の語', 'PC の中で文字起こししたときは送りません', '2 秒', '300 字', '「口述の文を AI で整える」',
    '「フィラー除去」を切っていた人は、切れたまま', '［元の文をコピー］', 'ヘルプセンター']) {
    assert.ok(sec.includes(w), `0.14.0 の節に「${w}」が無い`);
  }
  assert.ok(!sec.includes('Ctrl+Shift+N'), '0.14.0 の節に外した Ctrl+Shift+N がある（BQ8）');
  // 参考にしたアプリの名前は、計画の全体の決まり「**<名前>・<名前> の考え方の扱い:**」から読む（テストにも名前を書かない）
  const ref = plan.match(/\*\*([^*]+) の考え方の扱い:\*\*/);
  assert.ok(ref && ref[1].split('・').length === 2, '計画に参考にしたアプリの扱いの決まりが無い');
  for (const n of ref[1].split('・')) assert.ok(!sec.toLowerCase().includes(n.toLowerCase()), '0.14.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.14.0 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.14.0 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 5, '引いた［…］が少ない');
  // 0.15.1 ND-3（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 0.14.0 の節の文は書き換えない（RN3）。0.15.1 で消した画面の言葉（履歴の［元の文をコピー］・設定の「口述の文を AI で整える」
  // 「文字起こし後、カーソル位置へ自動貼り付け」）は、今の画面に無いことを見る
  const GONE_151 = ['元の文をコピー'];
  for (const n of names.filter((x) => !GONE_151.includes(x))) assert.ok(src.includes(n), `0.14.0 の節の［${n}］が src/ に無い`);
  for (const n of GONE_151) assert.ok(names.includes(n) && !src.includes(n), `0.14.0 の節の［${n}］が 0.15.1 で消えていない`);
  for (const w of ['フィラー除去']) assert.ok(src.includes(w), `設定の名前「${w}」が src/ に無い`);
  for (const w of ['口述の文を AI で整える', '文字起こし後、カーソル位置へ自動貼り付け']) assert.ok(!read('src/renderer/app.html').includes(w), `消した設定の名前「${w}」が画面に残っている`);
  const help = ['help/articles/summary/edit-summary.md', 'help/articles/dictation/dictation.md', 'help/articles/settings/hotkeys.md'].map(read).join('\n');
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: dictation/dictation を Win+H の案内に書き換えたので、「NaTsu の中で音声入力する」と「口述を整える」の節は無い（0.14.0 の節の文は書き換えない: RN3）
  for (const h of ['## 文字の飾り・リンク・色 {#marks}', '## 元に戻す・やり直す {#undo}', '## 貼り付け {#paste}', '## 行を選ぶ {#select}', '## メモも行で書く {#memo}',
    '## NaTsu の窓の中だけで効くキー {#in-app}']) {
    assert.ok(help.includes(h), `ヘルプの記事に「${h}」の節が無い（CHANGELOG が引く節）`);
  }
});

// 0.15.0（計画 docs/plans/2026-11-03-150.md の「CHANGELOG の 0.15.0 の節（下書き）」。Task G の後半: R79）: 版を 0.15.0 に上げる commit で、下書きを持ち主が読む言葉に直し、
// 日付つきの見出し（## natsu-v0.15.0 （2026-11-07））で CHANGELOG.md の頭（0.14.0 の節の上）へ移した。ページの中のページ・白紙のページ・本文の子ページの行（BQ3・BQ10〜BQ13）・
// サイドバーの木・パンくず・Ctrl+Shift+N（BQ7）・ゴミ箱（BQ6）・ページのアイコン（BQ9）と見た目・白紙のページを Claude から読む（BQ8）を書く。計画には「移した」の1行だけを残す
// 0.18.0 CH-1（計画 docs/plans/2026-11-18-180.md の「意図して変えるテスト」・M43）で意図して変えた: 記事 start/claude-mcp の題を「Claude から議事録を読む・書き戻す（MCP）」に
// 替えた。出した版の CHANGELOG の節の字（前の題）は直さないので、前の版の節の照らしは、その記事の今の題を出した時の題に読み替える（意図「引いた記事の題は記事の題と同じ」は残す）
// 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G・AQ2212-4・AQ2212-7）で意図して変えた: 記事 start/claude-mcp の題を「Claude や ChatGPT から議事録を読む・書き戻す（MCP）」に
// 替えた（ChatGPT の節を足した）。出した版の節の字は直さないので、同じく出した時の題に読み替える
// 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 記事 find/page-look の題を「ページのアイコン」に替えた（見た目の選びを消した）。出した版の節の字は直さないので、同じく出した時の題に読み替える
const titleWas = (t) => (t === 'ページのアイコン' ? 'ページのアイコンと見た目' : t === 'Claude から議事録を読む・書き戻す（MCP）' || t === 'Claude や ChatGPT から議事録を読む・書き戻す（MCP）' ? 'Claude から議事録を読む（MCP）' : t);
const GONE_FW = ['全幅', '小さい文字', '書体 ▸'];   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で消した項目（出した 0.15.0 の節の字は直さない）
test('0.15.0: CHANGELOG の 0.15.0 の節（計画の下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.14.0 の節の上）にあり、ページの階層・本文の子ページの行・木・パンくず・Ctrl+Shift+N・ゴミ箱・アイコンと見た目・Claude を書き、引いた［…］はどれも src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.15.0 （2026-11-07）'), 'CHANGELOG.md に「## natsu-v0.15.0 （2026-11-07）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.15.0') < cl.indexOf('## natsu-v0.14.0'), '0.15.0 の節が 0.14.0 の節の上に無い');
  // 0.15.1 で意図して変えた: CHANGELOG の頭は 0.15.1 の節になった（0.15.0 の節はそのすぐ下: 下の 0.15.1 のテスト）
  const sec = secOf(cl, '## natsu-v0.15.0');
  const plan = read('docs/plans/2026-11-03-150.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.15.0 の節（下書き。BQ1〜BQ13 の答えを入れた。G で持ち主が読む言葉に直して移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.15.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('ページの中にページを作れるようになりました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'ページの中にページを作れるようになりました', '白紙のページ', '題名と本文だけ', '深さに決まりはありません', '「/ページ」', '「📄 題名」の1行',
    'Ctrl+Z の1回で行もページも戻ります', '題名とリンクだけ', '複製しません', '「このページの中のページ」', 'サイドバーが木になりました', '▸', '［移動先…］',
    '新しい議事録はいつもいちばん上', '録音中のページは動かせません', 'パンくず', 'Ctrl+Shift+U', 'Ctrl+Shift+N', '［📄 白紙のページ］', '［🎙️ 議事録（録音の前のページ）］',
    '一緒に元の場所へ戻ります', 'ゴミ箱に何かあるときだけ', '今までに消した議事録も［ゴミ箱］に並び、戻せます。', 'ページのアイコンを選べるようになりました', '約 500', '日本語の名前とよみ', '［最近使ったもの］', '［外す］',
    'サイドバー・タブ・パンくず・検索の窓', '［全幅］', '［小さい文字］', '［書体 ▸］', '標準・明朝・等幅', 'サイドバーや設定には効きません', 'Claude（MCP）から読めます',
    'どこにあるかが添えられます', 'Claude に渡しません', 'ヘルプセンター']) {
    assert.ok(sec.includes(w), `0.15.0 の節に「${w}」が無い`);
  }
  assert.ok(!/notion/i.test(sec), '0.15.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/音声入力/.test(sec), '0.15.0 の節に音声入力の文がある（0.15.0 では音声入力を変えない）');
  assert.ok(!/<[a-z]/i.test(sec), '0.15.0 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.15.0 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 8, '引いた［…］が少ない');
  // 0.17.0 IH-1（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」の identity.test.js:811 の行・rv58 軽い 6）で意図して変えた: 0.17.0 IV-1 で「新しいページ」の
  // 項目の頭の絵文字を外した（出した 0.15.0 の節の字は直さない）。頭の絵文字を外した字が今の画面にあれば通す（app.html の注釈に残っていた前の字を IH-1 で直したため）
  const now = (n) => n.replace(/^(?:📄|🎙️) /u, '');
  for (const n of names.filter((x) => !GONE_FW.includes(x))) assert.ok(src.includes(now(n)), `0.15.0 の節の［${n}］が src/ に無い`);
  const titles = ['find/page-tree', 'find/page-look', 'find/delete-and-backups', 'find/search', 'settings/hotkeys', 'start/claude-mcp']
    .map((f) => titleWas((read(`help/articles/${f}.md`).match(/^title: (.+)$/m) || [])[1]));
  for (const t of titles) assert.ok(t && sec.includes(`「${t}」`), `0.15.0 の節にヘルプの記事「${t}」が無い`);
});

// 0.15.1（計画 docs/plans/2026-11-04-151.md の「CHANGELOG の 0.15.1 の節（下書き）」。Task G の後半: R56）: 版を 0.15.1 に上げる commit で、承認した下書きの字のまま
// （持ち主が「足す（おすすめ）」と答えたヘルプセンターの1行を終わりに足して）日付つきの見出し（## natsu-v0.15.1 （2026-11-11））で CHANGELOG.md の頭（0.15.0 の節の上）へ移した。
// 音声入力をなくす（D114）・プライベートの見出し（D124）・ライブラリ（D125）・名前を変える・GPU 版（D126）・ヘルプセンターを書く。計画には「移した」の1行だけを残す
test('0.15.1: CHANGELOG の 0.15.1 の節（計画の下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.15.0 の節の上）にあり、音声入力をなくす・プライベート・ライブラリ・名前を変える・GPU・ヘルプセンターを書き、引いた［…］は消した2つのほかは src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.15.1 （2026-11-11）'), 'CHANGELOG.md に「## natsu-v0.15.1 （2026-11-11）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.15.1') < cl.indexOf('## natsu-v0.15.0'), '0.15.1 の節が 0.15.0 の節の上に無い');
  // 0.16.0 で意図して変えた: CHANGELOG の頭は 0.16.0 の節になった（0.15.1 の節はそのすぐ下: 下の 0.16.0 のテスト）
  const sec = secOf(cl, '## natsu-v0.15.1');
  const plan = read('docs/plans/2026-11-04-151.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.15.1 の節（下書き。G で日付つきの見出しにして移す。0.16.0 が先に出ていれば見出しと文の数字を 0.16.1 に）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.15.1 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('NaTsu の音声入力をなくしました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  for (const w of ['［更新して再起動］', 'NaTsu の音声入力をなくしました', 'Windows キー + H', 'Microsoft のサービス', '「音声入力（Windows の音声入力を使う）」', '［🎤 音声入力］',
    '［● 音声入力を開始］', '「音声入力ホットキー」', '「口述の文を AI で整える」', 'Ctrl+Shift+Space', 'history.json', 'NaTsu は読みません', 'Alt+M', 'これまでどおりです',
    '「プライベート」', '並べ替え（手動・最終更新）', '［ページを選ぶ］（前の［選ぶ］）', 'ライブラリ', '↗', 'ページ名と最終更新日時', '［名前を変える］', 'Ctrl+Shift+R', '［リンクを写す］',
    'GPU（Vulkan）', '［ローカル AI を使う］', 'CPU で計算します', '約 20MB', 'Visual C++ ランタイムを使わなくなりました',
    'ヘルプセンターの「音声入力」を Windows の音声入力（Windows キー + H）の案内に書き直し、「ページの中のページ・白紙のページ」にプライベートの見出し・名前を変える・ライブラリを、「ローカル AI」に「GPU で文字起こしする」を足しました。']) {
    assert.ok(sec.includes(w), `0.15.1 の節に「${w}」が無い`);
  }
  assert.ok(!/notion/i.test(sec), '0.15.1 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.15.1 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.15.1 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  assert.ok(!sec.includes('第9版'), '計画の注（第9版で変えた文）を写した');
  // 引いた［…］は、なくした2つ（サイドバーの［🎤 音声入力］・トレイの［● 音声入力を開始］）のほかはアプリにあり、なくした2つはアプリの字（注釈の外）に無い
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const GONE = ['🎤 音声入力', '● 音声入力を開始'];
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.ok(names.length >= 8, '引いた［…］が少ない');
  for (const n of names.filter((x) => !GONE.includes(x))) assert.ok(src.includes(n), `0.15.1 の節の［${n}］が src/ に無い`);
  for (const n of GONE) assert.ok(names.includes(n) && !code(src).includes(n), `なくした［${n}］がアプリに残っている`);
  // 引いたヘルプの記事の題と節（ヘルプセンターの1行）
  const titles = ['dictation/dictation', 'find/page-tree', 'settings/offline'].map((f) => (read(`help/articles/${f}.md`).match(/^title: (.+)$/m) || [])[1]);
  assert.deepStrictEqual(titles, ['音声入力（Windows の音声入力を使う）', 'ページの中のページ・白紙のページ', 'ローカル AI']);
  assert.ok(read('help/articles/settings/offline.md').includes('\n## GPU で文字起こしする {#gpu}\n'), 'ローカル AI の記事に「GPU で文字起こしする」の節が無い');
});

// 0.16.0（計画 docs/plans/2026-11-04-160.md の「CHANGELOG の 0.16.0 の節（下書き）」。Task G の後半: R130）: 版を 0.16.0 に上げる commit で、承認した下書きの字のまま
// （持ち主の答え MQ8「2行とも入れる（おすすめ）」の頭の［更新して再起動］の1行と末のヘルプセンターの1行を入れ、MQ9「「（R87）」を外す（おすすめ）」で最後の行の末の「（R87）」を外して）
// 日付つきの見出し（## natsu-v0.16.0 （2026-11-13））で CHANGELOG.md の頭（0.15.1 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.16.0: CHANGELOG の 0.16.0 の節（計画の下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.15.1 の節の上）にあり、データベース・列の種類・ビュー・リレーション・サブアイテム・リンクドビュー・貼り付け・検索とゴミ箱・1万行・Claude・写す1行・ヘルプセンターを書き、計画の番号を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.16.0 （2026-11-13）'), 'CHANGELOG.md に「## natsu-v0.16.0 （2026-11-13）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.16.0') < cl.indexOf('## natsu-v0.15.1'), '0.16.0 の節が 0.15.1 の節の上に無い');
  // 0.17.0 で意図して変えた: CHANGELOG の頭は 0.17.0 の節になった（0.16.0 の節はそのすぐ下: 下の 0.17.0 のテスト）
  const sec = secOf(cl, '## natsu-v0.16.0');
  const plan = read('docs/plans/2026-11-04-160.md');
  const d = plan.indexOf('\n## CHANGELOG の 0.16.0 の節（下書き。DQ1〜DQ9 の答えを入れた。G で持ち主が読む言葉に直して移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の 0.16.0 の節（下書き）」の見出しが無い');
  assert.ok(!plan.slice(d, plan.indexOf('\n## ', d + 2)).includes('データベースを作れるようになりました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  // 持ち主の答え MQ8 の2行（頭と末）
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());   // 見出しの次から
  assert.strictEqual(body[0], 'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。', '節の頭が［更新して再起動］の1行でない（MQ8）');
  assert.strictEqual(body[body.length - 1], '- ヘルプセンターに「データベース（表とリスト）」の記事を足し、「ページの中のページ・白紙のページ」「議事録を探す」「ページを消す・戻す・毎日の控え」「ホットキー」「Claude から議事録を読む（MCP）」「NaTsu の全体像」にデータベースの分を書き足しました。', '節の末がヘルプセンターの1行でない（MQ8）');
  for (const w of ['**データベースを作れるようになりました。**', '1行が1ページの表', 'Ctrl+Shift+N の［データベース］', '「/データベース」',
    'テキスト・数値・選択・複数選択・ステータス・日付・ユーザー（人の名前）・チェック・URL・メール・電話・作成日時・作成者・最終更新日時・最終更新者・ID です。', '消した列は戻せます',
    '**表とリストで見られ、ビューをいくつも作れます。**', '絞り込み（かつ／または）', '表の下の集計', '**リレーション**', '**サブアイテム**', '**リンクドビュー**',
    '表計算や Web の表から写した何行何列か', '［ゴミ箱］から戻せます', 'Ctrl+Z でセルの変更と消した行が戻ります', '1つのデータベースに 1万行まで', '計算式とロールアップは後の版です',
    'Claude（MCP）から、データベースの列と行を読めます。', '白紙のページとデータベースは「NaTsu の「題名」」になりました。']) {
    assert.ok(sec.includes(w), `0.16.0 の節に「${w}」が無い`);
  }
  assert.ok(!/（R\d+）|\bR87\b/.test(sec), '0.16.0 の節に計画の番号（R87）がある（MQ9 で外した）');
  assert.ok(!/notion/i.test(sec), '0.16.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.16.0 の節に生の HTML がある');
  assert.ok(!/`/.test(sec), '0.16.0 の節に Markdown のコードの印がある（持ち主が読む言葉で書く）');
  // 引いた［…］はアプリにある
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.deepStrictEqual(names, ['更新して再起動', 'データベース', 'ゴミ箱', 'リンクを写す']);
  for (const n of names) assert.ok(src.includes(n), `0.16.0 の節の［${n}］が src/ に無い`);
  // 引いたヘルプの記事の題（ヘルプセンターの1行）
  const titles = ['find/database', 'find/page-tree', 'find/search', 'find/delete-and-backups', 'settings/hotkeys', 'start/claude-mcp', 'start/overview'].map((f) => titleWas((read(`help/articles/${f}.md`).match(/^title: (.+)$/m) || [])[1]));
  assert.deepStrictEqual(titles, ['データベース（表とリスト）', 'ページの中のページ・白紙のページ', '議事録を探す', 'ページを消す・戻す・毎日の控え', 'ホットキー', 'Claude から議事録を読む（MCP）', 'NaTsu の全体像']);
  for (const t of titles) assert.ok(sec.includes(`「${t}」`), `0.16.0 の節にヘルプの記事「${t}」が無い`);
});

// 0.17.0（計画 docs/plans/2026-11-13-170.md の「CHANGELOG の節」。Task G の後半: R104）: 版を 0.17.0 に上げる commit で、2026-11-17 に持ち主が「このまま入れる（おすすめ）」と
// 答えた下書き（計画の「CHANGELOG の節」とヘルプから作り直した字。第4部と点検 4 の行を足した物）の字のまま、日付つきの見出し（## natsu-v0.17.0 （2026-11-18））で
// CHANGELOG.md の頭（0.16.0 の節の上）へ移した。計画には「移した」の1行だけを残す
test('0.17.0: CHANGELOG の 0.17.0 の節（承認した下書きから移した）は日付つきの見出しで CHANGELOG の頭（0.16.0 の節の上）にあり、アイコン・［データベース］はページのいちばん下・ビューの行・「議事録」データベース・ロック・タスク管理・テンプレート・コールアウトの印・行の編集の直し・表のキー・ヘルプセンターを書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.17.0 （2026-11-18）'), 'CHANGELOG.md に「## natsu-v0.17.0 （2026-11-18）」の見出しが無い');
  assert.ok(cl.indexOf('## natsu-v0.17.0') < cl.indexOf('## natsu-v0.16.0'), '0.17.0 の節が 0.16.0 の節の上に無い');
  // 0.17.1 で意図して変えた: CHANGELOG の頭は 0.17.1 の節になった（0.17.0 の節はそのすぐ下: 下の 0.17.1 のテスト）
  const sec = secOf(cl, '## natsu-v0.17.0');
  const plan = read('docs/plans/2026-11-13-170.md');
  const d = plan.indexOf('\n## CHANGELOG の節（下書き。答えを入れて G で持ち主が読む言葉に直して移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の節（下書き）」の見出しが無い');
  const draft = plan.slice(d, plan.indexOf('\n## ', d + 2));
  assert.ok(!draft.includes('デジタル庁のアイコン（足りない絵は Material Symbols）を足しました') && !draft.includes('書いている間の Esc は書いた文字を決めるようになりました'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());   // 見出しの次から
  assert.strictEqual(body[0], 'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。', '節の頭が［更新して再起動］の1行でない');
  assert.ok(body[body.length - 1].startsWith('- ヘルプセンターに「「議事録」データベース」「タスク管理と行のテンプレート」の記事を足し、'), '節の末がヘルプセンターの1行でない');
  assert.strictEqual(body.length, 18, '節の行の数が承認した下書き（頭の1行と 17 の箇条）と違う');
  for (const w of ['**ページのアイコンに、デジタル庁のアイコンを足しました（足りない絵は Material Symbols）。**', '（議事録はマイク、白紙のページは書類、データベースは表）',
    '本文が空の間、ページのいちばん下の［データベース］でデータベースにできます',   // RQ1 の答え（題名の下でなくページのいちばん下: M40）
    'ビューが1行ずつ並び、押すとそのビューで開きます。', '**録音した議事録は、サイドバーのいちばん上の「議事録」データベースにまとまるようになりました。**', '移す前に控えを取ります',
    '**データベースをロックできるようになりました**（ページの「···」の［データベースをロック］）', '**「タスク管理」データベースができました。**', '［タスクにする］', '「マイタスク」',
    '（［＋ 新しい行］の横の ▾。', '画面では電球の線のアイコンになりました（写して貼ると 💡 のままです）', '「議事録」の表で行の頭のチェックを入れて［リンクを写す］を押します',
    '**要約・メモ・白紙のページの行の編集を直しました。**', 'コールアウトの文の途中や末尾で Enter を押すと、コールアウトの中にテキストの行ができます。',   // rv61 軽い 6 の字（M41）
    'トグル見出しならまずふつうの見出しに戻します', '2回目でページの行を全部選びます（空の行では1回目で）', '［変換 ▸］から区切り線を外しました',
    '**データベースの表のキーを直しました。**', '（日付の欄で打ちかけた日付も入ります）',   // OQ2 の答え（M41）
    'セル → 行 → 選びなし の順に外れます。', '別の行のセルを押すと、行のチェックは外れます。', 'Esc で行を選んだ後も、Ctrl+Z で元に戻せます。',
    '［設定］の近道の一覧の Ctrl+A・Esc・Tab の行も、新しい動きに合わせました。']) {
    assert.ok(sec.includes(w), `0.17.0 の節に「${w}」が無い`);
  }
  assert.ok(!sec.includes('題名の下'), '0.17.0 の節に「題名の下」の［データベース］がある（RQ1 の答えはページのいちばん下: M40）');
  assert.ok(!/（R\d+）|OQ\d|KQ\d|<!--|承認|新・形/.test(sec), '0.17.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion/i.test(sec), '0.17.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.17.0 の節に生の HTML がある');
  // 引いた［…］はアプリにある
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.deepStrictEqual(names, ['更新して再起動', 'アイコン', '絵文字', '＋', 'データベース', 'データベースをロック', 'タスクにする', '＋ 新しい行', 'リンクを写す', '変換 ▸', '設定']);
  for (const n of names) assert.ok(src.includes(n), `0.17.0 の節の［${n}］が src/ に無い`);
  // 引いたヘルプの記事の題（ヘルプセンターの1行）
  const files = ['find/minutes-db', 'find/tasks', 'find/page-look', 'find/database', 'summary/edit-summary', 'find/page-tree', 'find/search', 'find/delete-and-backups', 'record/start-stop', 'settings/hotkeys', 'start/claude-mcp', 'start/overview'];
  const titles = files.map((f) => titleWas((read(`help/articles/${f}.md`).match(/^title: (.+)$/m) || [])[1]));
  assert.deepStrictEqual(titles, ['「議事録」データベース', 'タスク管理と行のテンプレート', 'ページのアイコンと見た目', 'データベース（表とリスト）', '要約を書き直す', 'ページの中のページ・白紙のページ', '議事録を探す', 'ページを消す・戻す・毎日の控え', '録音を始める・止める', 'ホットキー', 'Claude から議事録を読む（MCP）', 'NaTsu の全体像']);
  for (const t of titles) assert.ok(sec.includes(`「${t}」`), `0.17.0 の節にヘルプの記事「${t}」が無い`);
});

// 0.17.1（計画 docs/plans/2026-11-18-171.md の「CHANGELOG の節」と「問答の答え（2026-11-22。Task G）」。R32）: 版を 0.17.1 に上げる commit で、取りまとめ役が持ち主の読む言葉に
// 直し、2026-11-22 に持ち主が「このままでよい（おすすめ）」と答えた字のまま、日付つきの見出し（## natsu-v0.17.1 （2026-11-21））で CHANGELOG.md の頭（0.17.0 の節の上）へ移した。
// 計画には「移した」の1行だけを残す。承認の字とコードの食い違い（日付の窓の Esc・前から閉じていた暦）は計画の M15 で持ち主に問うので、ここでは字のままを見る
// 0.17.1 OD-5（計画の第3版。2026-11-22 の PQ171-12「この第3版でよい（おすすめ）」）で意図して直した: 2 つ目の項目から「・/ メニュー」を外した（/ メニューの外の押しは
// 閉じて押した所にも届く: 決めたこと 23・PQ171-11。計画の「CHANGELOG の節」の第3版の下書きの字）
test('0.17.1: CHANGELOG の 0.17.1 の節（承認した字のまま移した）は日付つきの見出しで CHANGELOG の頭（0.17.0 の節のすぐ上）にあり、頭の1行と5つの箇条（外を押すと閉じる・閉じるだけ・1つずつ・Esc・打ったものが入る）を承認の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.17.1 （2026-11-21）'), 'CHANGELOG.md に「## natsu-v0.17.1 （2026-11-21）」の見出しが無い');
  // 0.18.0 で意図して変えた: CHANGELOG の頭は 0.18.0 の節になった（0.17.1 の節はそのすぐ下: 下の 0.18.0 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.0') + 1) === cl.indexOf('\n## natsu-v0.17.1'), '0.17.1 の節が 0.18.0 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.17.1') + 1) === cl.indexOf('\n## natsu-v0.17.0'), '0.17.1 の節のすぐ下が 0.17.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.17.1');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());   // 見出しの次から
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **メニューの外を押すと、メニューが閉じるようになりました。** データベースの列の見出しのメニュー・ビューのタブ・⚙ の並べ替えと絞り込みの窓・行のメニュー・「ロック中」の［ロックを外す］・セルの選びの窓などが、外を押しても開いたままでした。',
    '- メニューが開いているときに外を押すと、メニューを閉じるだけで、押した所は動きません（もう一度押すと動きます）。ページの［···］・サイドバーの行のメニュー・行の ⋮⋮ のメニューも同じになりました。',
    '- メニューは 1 つずつ開きます。',
    '- メニューの外にフォーカスがあっても、Esc でメニューが閉じます。',
    '- 列の名前・絞り込みの値を打っている途中で外を押すと、打ったものが入ります（Esc ではやめます）。［列の値を変える ▸］の欄だけは、選んだ行をまとめて書き換えるため、外を押すと打った字を捨てます（Enter で書きます）。',
  ], '0.17.1 の節が持ち主の承認した字（2026-11-22「このままでよい（おすすめ）」）と違う');
  // PQ171-6 の答えで外れた下書きの項目（設定の窓は押した所も動く）を入れていない
  assert.ok(!sec.includes('押した所もそのまま動きます'), '0.17.1 の節に PQ171-6 の答えで外れた下書きの項目がある');
  assert.ok(!/（R\d+）|PQ171|N171|MC-\d|<!--|承認|YYYY/.test(sec), '0.17.1 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion/i.test(sec), '0.17.1 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.17.1 の節に生の HTML がある');
  // 計画の下書きは「移した」の1行
  const plan = read('docs/plans/2026-11-18-171.md');
  const d = plan.indexOf('\n## CHANGELOG の節（下書き。G で持ち主が読む言葉に直して移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の節（下書き）」の見出しが無い');
  const draft = plan.slice(d, plan.indexOf('\n## ', d + 2));
  assert.ok(!draft.includes('```') && !draft.includes('（YYYY-MM-DD）') && draft.includes('移した'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
  // 引いた［…］はアプリにある
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  const names = [...new Set([...sec.matchAll(/［([^］]+)］/g)].map((m) => m[1]))];
  assert.deepStrictEqual(names, ['更新して再起動', 'ロックを外す', '···', '列の値を変える ▸']);
  for (const n of names) assert.ok(src.includes(n), `0.17.1 の節の［${n}］が src/ に無い`);
});

// 0.18.0（計画 docs/plans/2026-11-18-180.md の「CHANGELOG の節」・Task G・AQ48・CR157・CR166）: Task G の前半で持ち主の読む言葉に直して日付の無い節として移し、2026-11-24 に持ち主が
// 取り直しの見比べと一緒に「この見た目と字でよい（おすすめ）」と答えた字のまま、版を 0.18.0 に上げる commit で日付つきの見出し（## natsu-v0.18.0 （2026-11-24））にし、出す日（2026-11-25）に日を替えた（CR168）。
// 出す日が変われば見出しの日だけを替える
test('0.18.0: CHANGELOG の 0.18.0 の節（承認した字のまま）は日付つきの見出しで CHANGELOG の頭（0.17.1 の節のすぐ上）にあり、頭の1行と箇条を承認の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.18.0 （2026-11-25）'), 'CHANGELOG.md に「## natsu-v0.18.0 （2026-11-25）」の見出しが無い');
  // 0.18.1 Task G（計画 docs/plans/2026-11-25-181.md の Task G・CR30）で意図して変えた: CHANGELOG の頭は 0.18.1 の節になった（0.18.0 の節はそのすぐ下: 下の 0.18.1 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.1') + 1) === cl.indexOf('\n## natsu-v0.18.0'), '0.18.0 の節が 0.18.1 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.0') + 1) === cl.indexOf('\n## natsu-v0.17.1'), '0.18.0 の節のすぐ下が 0.17.1 の節でない');
  const sec = secOf(cl, '## natsu-v0.18.0');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **Claude デスクトップから、NaTsu に書き戻せるようになりました。** Claude に頼むと、議事録の要約の書き戻し・名前の誤りの直し・ToDo の更新（済み・担当・期限）と［タスクにする］・白紙のページの作成と書き足し・データベースへの行の追加と直し（タスクのステータスなど）ができます。書く前に、Claude デスクトップが許しを聞きます。Claude は、ページ・行・列を消すことはしません。',
    '- Claude が、データベースの行を条件で絞り込んで読めるようになりました（「タスク管理で、今週が期限のものを出して」など）。データベースの行のページの本文も読めます。',
    '- Claude が書き戻した要約にも、NaTsu が文字起こしと照らして出典を付け直します。議事録の上の行に「🤖 要約: Claude（本人）」と出ます。',
    '- NaTsu が作る要約でも、文の終わりに「（出典: s12）」の形の字が混じったときは、その字を外し、出典は文字起こしと照らして NaTsu が付けます。',
    '- **Claude の変更を戻せます。** Claude が書き換える前の形を、ページごとに 10 回分まで、この PC の中に残します。ページの「···」の［Claude の変更を戻す］か、書いた直後に左下に出る［戻す］で戻せます。Ctrl+Z では、Claude の書き換えは戻りません。',
    '- Claude デスクトップの入力の欄の「＋」に、会議の種類ごとの「…の型で要約して書き戻す」と、「指した会議から資料を作る」「話題で過去の会議を横断する」「ToDo と決定事項をまとめる」の指示書が出ます（NaTsu を更新した後、Claude デスクトップを終了して起動し直すと出ます）。',
    '- NaTsu を閉じている間は、Claude は読むだけで、書けません。録音中の議事録と、要約を作っている途中・要約待ちの議事録にも書けません。',
    '- **Ctrl+Z の1回で戻るまとまりを、打つ手が少し（約 0.5 秒）止まるまでにしました。** 日本語入力では、変換を確定した語ごとに戻ります。長く打った文も、少しずつ戻せます。',
    '- 飾りの無い何行かの文を貼ると、改行の入った1つの行になります（空の行で区切った段落は、別の行になります）。文のある行・箇条書き・ToDo の途中か終わりに貼ると、その行は変えずに、すぐ下に入ります。',
    '- 折り返した長い行で ↑↓ を押すと、行の中を見た目の1行ずつ動き、隣の行へ移るときも横の位置を保ちます。区切り線とページの行は飛ばし、本文の中のデータベースでは題名の欄に入ります。',
    '- 検索の窓で Ctrl+Enter（新しいタブで開く）を押すと、新しいタブは後ろに開き、見ているページと検索の窓はそのままです。',
    '- サイドバーのページのメニューの並びを直し、［複製］（Ctrl+D）を足しました。中のページやデータベースも一緒に写ります（ロックしたデータベースは、ロックしたまま写ります）。議事録・「議事録」・「タスク管理」を含むページは複製できません。',
    '- 見出し4を使えるようになりました（行の頭で「#### 」と打つか、/ のメニューで）。',
    '- / のメニューは、当たらない字を5つ続けて打つと閉じます。ひらがなの読み（「みだし」「あか」など）では当たらなくなりました（「見出し」「赤」や「h1」「red」で探せます）。「リスト」で箇条書き・番号付き・トグルが出ます。',
    '- 文字の色のメニューを開いたまま本文やサイドバーを押すと、メニューが閉じて、押した所も動きます（/ のメニューと同じです）。',
    '- サイドバーの「プライベート」の横の印は、マウスを乗せたときと、キーボードで選んだときだけ出ます。',
    '- この版で、議事録の保存の形を新しくします（更新して初めて起動したときに、自動で控えを取ってから切り替えます）。0.17.1 までの NaTsu に戻すと、議事録は読むことだけできます。',
    '- ヘルプセンターの「Claude から議事録を読む・書き戻す（MCP）」に書き戻し・戻し方・指示書を書き、「要約を書き直す」「ページの中のページ・白紙のページ」「データベース（表とリスト）」「ページを消す・戻す・毎日の控え」「議事録を探す」「ホットキー」「NaTsu の全体像」「NaTsu でできること」に新しい働きを書きました。［設定］の近道の一覧に、検索の窓の Ctrl+Enter と、サイドバーの行の Ctrl+D を足しました。',
  ], '0.18.0 の節が持ち主の承認した字（2026-11-24「この見た目と字でよい（おすすめ）」）と違う');
  assert.ok(!/（(?:CR|R)\d+）|AQ\d|XN-|XE-|<!--|承認|下書き|YYYY/.test(sec), '0.18.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.18.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.18.0 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.18.0 の節の［${m[1]}］が src/ に無い`);
});

// 0.18.1（計画 docs/plans/2026-11-25-181.md の「CHANGELOG の節」・Task G・CR30）: 版を 0.18.1 に上げる commit（Task G）で、計画の下書き（AQ181-14 で直した字と第3版の「オフライン」の行）を
// 持ち主の読む言葉に直し、出す予定の日の見出しで CHANGELOG.md の頭（0.18.0 の節の上）へ移した。字は AQ181-16 で持ち主の OK をもらった。
// 出す日が変われば見出しの日だけを替える（0.18.0 の CR168 と同じ）。リリースの日（2026-11-28。持ち主の「リリースをお願いします」）に見出しの日を替えた（CR36）
test('0.18.1: CHANGELOG の 0.18.1 の節は日付つきの見出しで CHANGELOG の頭（0.18.0 の節のすぐ上）にあり、頭の2行（［更新して再起動］と［設定］→［更新］）と箇条を Task G の字で書き、一度だけの移し（AQ181-14）・時間切れの区間の後の要約（CR22）・「オフライン」を書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.18.1 （2026-11-28）'), 'CHANGELOG.md に「## natsu-v0.18.1 （2026-11-28）」の見出しが無い');
  // 0.18.2 Task G（計画 docs/plans/2026-11-28-182.md の Task G・CR11）で意図して変えた: CHANGELOG の頭は 0.18.2 の節になった（0.18.1 の節はそのすぐ下: 下の 0.18.2 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.2') + 1) === cl.indexOf('\n## natsu-v0.18.1'), '0.18.1 の節が 0.18.2 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.1') + 1) === cl.indexOf('\n## natsu-v0.18.0'), '0.18.1 の節のすぐ下が 0.18.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.18.1');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。試している方は、［設定］→［更新］で 0.18.1 にすると、下の直しが入ります。',
    '- **PC の中の文字起こし（オフライン）で、PC 全体が重くなる・文字起こしが遅れる・会議の後の文字起こしが終わらないのを直しました。** 文字起こしに使うスレッド（同時に計算する CPU の数）の既定を 4 まで（CPU の数が 4 以下の PC では 2）にし、文字起こしのエンジンを、会議のアプリや画面の操作より後に回すようにしました（優先度を「通常より低い」にします）。',
    '- PC の中で文字起こしする会議の区切りの既定を 75 秒から 30 秒にし、字が早く出るようにしました（クラウドで文字起こしする会議は、今までどおり 15 秒です）。',
    '- **前の版の既定のままのスレッド数と文字起こしの間隔は、0.18.1 で初めて起動したときに1回だけ、新しい既定に直します。** 更新の前に前の版の既定と同じ数を自分で選んでいた場合も、そのときに新しい既定になります。その後に［設定］で選んだ数は、起動し直してもそのまま残ります。',
    '- 前の版が覚えた「この PC は文字起こしが追いつかない」は使わず、0.18.1 でもう一度確かめます。これからは、PC で 3 区間以上文字起こしした会議で遅かったときだけ覚え、エンジンやスレッド数を変えると覚え直します。時間内に終わらなかった区間が1つあっただけでは、次の会議に持ち越しません。',
    '- **会議の後の文字起こしで、時間内に終わらない区間が1つあっても、ほかの区間と要約を先に進めるようにしました。** 時間内に終わらなかった区間は後ろへ回し、3 回試しても終わらない区間は、音声を残して自動ではやり直しません（［もう一度文字起こし］で試せます）。その区間が残っていても、文字になった区間で要約を作ります。この PC の速さがまだ分からないときは、会議の後の区間の待ち時間を長めにとります。',
    '- 録音を始めたときは、会議の後の文字起こしを止めて、会議の文字起こしを先にします。止めた区間は、録音が終わってからもう一度文字起こしします。',
    '- NaTsu が途中で落ちて文字起こしのエンジンが残ったときは、次の起動で、残ったエンジンを止めてから起こします（0.18.1 で起こしたエンジンから効きます）。',
    '- 議事録の上の行で、PC の中で文字起こしした会議を「🖥 文字起こし: オフライン」と出すようにしました（前は「PC」。クラウドと混ざった会議は「・オフライン 2」のように出ます）。0.9.x で PC の中で作った要約は「🖥 要約: オフライン」と出ます。Claude が読む議事録でも同じ名前です。前の議事録も、新しい名前で出ます。',
    '- ヘルプセンターの「文字起こしが遅い・「文字起こし待ち」が出る」に「PC 全体が重いとき」を足し、時間内に終わらない区間の扱いと覚え方を直しました。「文字起こしが止まる」「ローカル AI」「文字起こしの状態と帯」「要約の作られ方」の区切りの長さと名前の例も直しました。',
  ], '0.18.1 の節が Task G の字と違う');
  // 一度だけの移し（AQ181-14。前の下書きの「自分で選んだ数はそのままです」は誤りだった: M15）・時間切れの区間の後の要約（CR22）・「オフライン」（決めたこと 10）
  for (const w of ['0.18.1 で初めて起動したときに1回だけ', 'その後に［設定］で選んだ数は、起動し直してもそのまま残ります。', 'その区間が残っていても、文字になった区間で要約を作ります。',
    '「🖥 文字起こし: オフライン」', '「・オフライン 2」', '「🖥 要約: オフライン」', '［設定］→［更新］で 0.18.1 にすると']) assert.ok(sec.includes(w), `0.18.1 の節に「${w}」が無い`);
  assert.ok(!sec.includes('自分で選んだ数はそのままです'), '0.18.1 の節に AQ181-14 の前の誤った字がある');
  assert.ok(!/（(?:CR|R)\d+）|AQ\d|PF-\d|<!--|承認|下書き|YYYY/.test(sec), '0.18.1 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.18.1 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.18.1 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.18.1 の節の［${m[1]}］が src/ に無い`);
  // 引いたヘルプの記事の題
  const titles = ['trouble/slow-pc', 'trouble/transcription-stops', 'settings/offline', 'record/status-line', 'summary/how-summaries'].map((f) => (read(`help/articles/${f}.md`).match(/^title: (.+)$/m) || [])[1]);
  for (const t of titles) assert.ok(sec.includes(`「${t}」`), `0.18.1 の節にヘルプの記事「${t}」が無い`);
  // 計画の下書きは「移した」の1行
  const plan = read('docs/plans/2026-11-25-181.md');
  const d = plan.indexOf('\n## CHANGELOG の節（下書き。G で持ち主が読む言葉に直して移す）\n');
  assert.ok(d >= 0, '計画に「CHANGELOG の節（下書き）」の見出しが無い');
  const draft = plan.slice(d, plan.indexOf('\n## ', d + 2));
  assert.ok(!draft.includes('\n- ') && draft.includes('移した'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
});

// 0.18.2（計画 docs/plans/2026-11-28-182.md の Task G・CR11）: 版を 0.18.2 に上げる commit（Task G）で、CHANGELOG.md の頭（0.18.1 の節の上）に、出す予定の日の見出しで
// 0.18.2 の節を書いた。字は AQ182-9 で持ち主の OK をもらった。出す日が変われば見出しの日だけを替える（0.18.1 の CR36 と同じ）。リリースの日（2026-11-30）に見出しの日を替えた（CR15）
test('0.18.2: CHANGELOG の 0.18.2 の節は日付つきの見出しで CHANGELOG の頭（0.18.1 の節のすぐ上）にあり、頭の［更新して再起動］の行と箇条（初めからは作らない・前の版のものは残る・作ったときの知らせ・Claude の答えの1行・ヘルプ）を Task G の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にあり、知らせと Claude の答えの字はコードと同じ', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.18.2 （2026-11-30）'), 'CHANGELOG.md に「## natsu-v0.18.2 （2026-11-30）」の見出しが無い');
  // 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の Task G・CR42）で意図して変えた: CHANGELOG の頭は 0.19.0 の節になった（0.18.2 の節はそのすぐ下: 下の 0.19.0 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.19.0') + 1) === cl.indexOf('\n## natsu-v0.18.2'), '0.18.2 の節が 0.19.0 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.18.2') + 1) === cl.indexOf('\n## natsu-v0.18.1'), '0.18.2 の節のすぐ下が 0.18.1 の節でない');
  const sec = secOf(cl, '## natsu-v0.18.2');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **「タスク管理」データベースを、初めからは作らないようにしました。** 議事録の ToDo の［タスクにする］を初めて押したとき（Claude にタスクを作らせたときも）に、サイドバーの「議事録」の下にできます。消した後にもう一度押したときも、またできます。',
    '- 前の版で作られた「タスク管理」は、更新してもそのまま残ります（中が空のものも）。要らなければ、今までどおり自分で消せます。',
    '- 「タスク管理」を作ったときは、「「タスク管理」を作って、タスクにしました（タスクは Ctrl+Z で戻せます）」と知らせます。Ctrl+Z で戻るのはタスクで、作った「タスク管理」は残ります。',
    '- Claude にタスクを作らせて「タスク管理」ができたときは、Claude への答えに「「タスク管理」を作りました（サイドバーの「議事録」の下）。」の1行が入ります。',
    '- ヘルプセンターの「タスク管理と行のテンプレート」に、「タスク管理」ができるときを書きました。',
  ], '0.18.2 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R)\d+）|AQ\d|TD-\d|<!--|承認|下書き|YYYY/.test(sec), '0.18.2 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.18.2 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), '0.18.2 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.18.2 の節の［${m[1]}］が src/ に無い`);
  // 知らせ（AQ182-5）と Claude の答えの1行（AQ182-8）はコードの字のまま
  assert.ok(read('src/renderer/app.html').includes("'「タスク管理」を作って、タスクにしました（タスクは Ctrl+Z で戻せます）'"), '知らせの字がコードと違う');
  assert.ok(read('src/mcp/tools.js').includes("'「タスク管理」を作りました（サイドバーの「議事録」の下）。'"), 'Claude の答えの字がコードと違う');
  // 引いたヘルプの記事の題
  assert.ok(sec.includes(`「${(read('help/articles/find/tasks.md').match(/^title: (.+)$/m) || [])[1]}」`), '0.18.2 の節にヘルプの記事の題が無い');
});

// 0.19.0（計画 docs/plans/2026-11-28-190.md の「CHANGELOG の節」・Task G・CR42）: 版を 0.19.0 に上げる commit（Task G）で、計画の下書きを持ち主の読む言葉に直し、
// CHANGELOG.md の頭（0.18.2 の節の上）へ移した。字は AQ190-21 で持ち主の OK 待ち（直したらここも直す）。見出しの日は今は Task G の日で、
// AQ190-14 の (a) のとおり、下書きの通しの commit で決める（その commit でここの日も替える: CR42）。
// 意図して変えた（2026-12-01。下書きの通しの commit）: 持ち主の答え AQ190-23「2026-12-01（試しを始める日）」で、見出しの日を 2026-11-30 から 2026-12-01 にした（出す日にずれても直さない: AQ190-14）
test('0.19.0: CHANGELOG の 0.19.0 の節は日付つきの見出しで CHANGELOG の頭（0.18.2 の節のすぐ上）にあり、頭の入れ直しの段落と箇条（配る場所・Electron 45・ヘルプ）を Task G の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にあり、配る場所の名前は REPO と同じ', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.19.0 （2026-12-01）'), 'CHANGELOG.md に「## natsu-v0.19.0 （2026-12-01）」の見出しが無い');
  // 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の Task G）で意図して変えた: CHANGELOG の頭は 0.20.0 の節になった（0.19.0 の節はそのすぐ下: 下の 0.20.0 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.20.0') + 1) === cl.indexOf('\n## natsu-v0.19.0'), '0.19.0 の節が 0.20.0 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.19.0') + 1) === cl.indexOf('\n## natsu-v0.18.2'), '0.19.0 の節のすぐ下が 0.18.2 の節でない');
  const sec = secOf(cl, '## natsu-v0.19.0');
  // Task G の後の点検（2026-11-30。計画の「別のモデルの点検（Task G の後、2026-11-30）」の TG1・CR48）で意図して変えた: 頭の段落に、Claude デスクトップを先に終了する1文を足した
  // （「NaTsu が開いていたら…」の後。登録した人は Claude デスクトップが NaTsu を動かしたままだと、インストーラーが止まる）
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    '**この版は、インストーラーで一度入れ直してください。** アプリの土台を新しくしたため、［更新して再起動］では当てられません。［設定］→［更新］・起動したときの知らせ・タスクトレイの［更新を確認］に出る［ダウンロード］を押すと配布のページが開くので、NaTsu-0.19.0-setup.exe を落として実行してください（NaTsu が開いていたら、インストーラーが閉じてから入れます）。Claude デスクトップに NaTsu を登録しているときは、先に Claude デスクトップを終了してください（タスクトレイのアイコンからも）。議事録・設定・取り込んだエンジンとモデルはそのまま残り、取り込み直しは要りません。0.18 までの版のまま使い続けることもできますが、これから先の更新は届きません。',
    '- 配る場所を新しくしました。0.19.0 からは、インストーラーと更新のファイルを、配るためだけの場所（natsu-releases）から配ります。0.19.0 を入れた後の［更新を確認］・［ダウンロード］・文字起こしのエンジンの取り込みは、アプリが自動でそちらを見ます。会社の接続先の許可（github.com・api.github.com・release-assets.githubusercontent.com）は今までと同じです。',
    '- アプリの土台（Electron）を 45 にしました（支えは 2027 年 4 月まで）。画面の文字の描き方がわずかに変わることがあります。',
    '- ヘルプセンターの「インストールと更新」に、「0.19.0 の入れ直し（0.18 までの版から）」を足しました。',
  ], '0.19.0 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\d|DS-\d|EL-\d|<!--|承認|下書き|YYYY|SOURCE_TOO|DIST_TOKEN/.test(sec), '0.19.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.19.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.19.0 の節に生の HTML か「`」がある（0.18 までのアプリは本文を字のまま出す）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.19.0 の節の［${m[1]}］が src/ に無い`);
  // 配る側の名前は REPO の名前、Electron の大きな版は package.json の版
  assert.ok(sec.includes(`（${require('../src/updater').REPO.split('/')[1]}）`), '0.19.0 の節の配る場所の名前が REPO と違う');
  assert.strictEqual(pkg.devDependencies.electron.split('.')[0], '45', 'Electron の大きな版が 45 でない');
  // 引いたヘルプの記事の題と節の題
  const help = read('help/articles/start/install-update.md');
  assert.ok(sec.includes(`「${(help.match(/^title: (.+)$/m) || [])[1]}」`), '0.19.0 の節にヘルプの記事の題が無い');
  assert.ok(help.includes('\n## 0.19.0 の入れ直し（0.18 までの版から） {#reinstall-019}\n'), 'ヘルプに 0.19.0 の入れ直しの節が無い');
  // 計画の下書きは「移した」の1行
  const plan = read('docs/plans/2026-11-28-190.md');
  const at = plan.indexOf('\n## CHANGELOG の節');
  const draft = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.ok(at > 0 && !draft.includes('\n- ') && draft.includes('移した'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
});

// 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3・決めたこと 6）: 版を 0.22.1 に上げる commit（Task G）で書いた。
// 字は持ち主の OK 待ち（直したらここも直す）。見出しの日は今は Task G の日で、下書きの通しか公開の commit で決める（0.22.0 と同じ）
// 点検の直し（2026-12-12）で意図して変えた: 5.1 では「止まることがある」・置き換えの問いで止まるのは台本の古い形の Codex だけ（npm の Codex は止まらない）・「入れ方」の言い分け・ボタンの書き方
test('0.22.1: CHANGELOG の 0.22.1 の節は日付つきの見出しで CHANGELOG の頭（0.22.0 の節のすぐ上）にあり、Task G の字で書き、PowerShell 7・問いを出さない・起動し直さずに見つける・窓の理由と次の手とボタンを書き、MCP（0.22.2）のことを書かず、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.22.1 （2026-12-12）'), 'CHANGELOG.md に「## natsu-v0.22.1 （2026-12-12）」の見出しが無い');
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G）で意図して変えた: CHANGELOG の頭は 0.22.2 の節になった（0.22.1 の節はそのすぐ下: 下の 0.22.2 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.2') + 1) === cl.indexOf('\n## natsu-v0.22.1'), '0.22.1 の節が 0.22.2 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.1') + 1) === cl.indexOf('\n## natsu-v0.22.0'), '0.22.1 の節のすぐ下が 0.22.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.22.1');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **［ChatGPT（Codex）を入れる］を、PowerShell 7 の窓で動かすようにしました。** Windows に入っている PowerShell 5.1 では OpenAI の入れ方が途中で止まることがあるため、NaTsu は PowerShell 7 でだけ動かします（前は 5.1 で動かし、入れられない PC がありました）。PowerShell 7 が無い PC では、OpenAI の入れ方を動かさずに、PowerShell 7 を入れるよう案内します。PowerShell 7 を入れてから、もう一度押してください（会社の PC では、情報システムの承認が要ることがあります）。くわしい手順は、ヘルプセンターの「要約の作られ方」を見てください。',
    '- OpenAI の入れ方の途中の問い（入れ終わった後にすぐ Codex を始めるか など）は出さずに進みます。ただし、前に OpenAI の入れ方で入れた古い形の Codex が既定の置き場所にあり、置き換えるかを問う PC では、途中で止まります（そのときは、ヘルプの手順で自分で入れてください）。npm で入れた Codex があっても止まらず、そのまま残ります。',
    '- **入れた ChatGPT（Codex）を、NaTsu を起動し直さなくても見つけるようにしました。** 前は、入れた後も NaTsu を起動し直すまで「見つかりません」のままでした。',
    '- **入れられなかったときは、窓に理由（赤い字）と次の手を出すようにしました。** 前は、途中で止まっても窓に案内が出ず、設定のボタンも押せないままになることがありました。今は、窓を閉じると NaTsu が確かめ直し、ボタンが戻ります。窓が開いている間は、設定を開き直してもボタンは押せません（「窓を閉じるとボタンが戻ります」と出ます）。',
    '- ［Claude Code を入れる］の窓も、入れられなかったときは同じく理由と次の手を出します。ログインの窓も含め、どの窓も閉じるとボタンが戻ります。',
    '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
  ], '0.22.1 の節が Task G の字と違う');
  for (const w of ['PowerShell 7', 'PowerShell 5.1', '情報システムの承認', '問い', '起動し直さなくても', '赤い字', 'ボタンが戻ります', '［Claude Code を入れる］', '署名がありません']) assert.ok(sec.includes(w), `0.22.1 の節に「${w}」が無い`);
  assert.ok(!/MCP|デスクトップ|config\.toml/.test(sec), '0.22.1 の節に 0.22.2 へ移した MCP のことがある');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\w*\d|CY-R?\d|RF\d|D2\d\d|<!--|承認待ち|下書き|YYYY|NATSU_|CODEX_|pwsh|no-pwsh|windowOpen/.test(sec), '0.22.1 の節に計画の番号か下書きの印かコードの名前がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.22.1 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.22.1 の節に生の HTML か「`」がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.22.1 の節の［${m[1]}］が src/ に無い`);
  const help = read('help/articles/summary/how-summaries.md');
  assert.ok(sec.includes(`「${(help.match(/^title: (.+)$/m) || [])[1]}」`), '0.22.1 の節にヘルプの記事の題が無い');
  assert.strictEqual(pkg.devDependencies.electron, '45.5.0', 'Electron を入れ替えた（0.22.1 は入れ直しの要らない版）');
});

// 0.22.0（計画 docs/plans/2026-12-09-0.22.0.md のタスク 6・決めたこと 4 の知らせ）: 版を 0.22.0 に上げる commit（Task G）で書いた。
// 字は持ち主の OK 待ち（直したらここも直す）。見出しの日は今は Task G の日で、下書きの通しか公開の commit で決める
test('0.22.0: CHANGELOG の 0.22.0 の節は日付つきの見出しで CHANGELOG の頭（0.21.0 の節のすぐ上）にあり、Task G の字で書き、ChatGPT（Codex）の試しの機能の知らせ（決めたこと 4）を字のまま入れ、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  // 0.22.0 の公開の日（2026-12-11。持ち主の言葉「公開まで進めてください」）で意図して変えた: 見出しの日を Task G の日 2026-12-10 から公開の日へ（0.20.0 の AQ200-25 と同じ形）
  assert.ok(lines.includes('## natsu-v0.22.0 （2026-12-11）'), 'CHANGELOG.md に「## natsu-v0.22.0 （2026-12-11）」の見出しが無い');
  // 0.22.1 Task G（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3）で意図して変えた: CHANGELOG の頭は 0.22.1 の節になった（0.22.0 の節はそのすぐ下: 下の 0.22.1 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.1') + 1) === cl.indexOf('\n## natsu-v0.22.0'), '0.22.0 の節が 0.22.1 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.0') + 1) === cl.indexOf('\n## natsu-v0.21.0'), '0.22.0 の節のすぐ下が 0.21.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.22.0');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。この版は、1.0.0 の前に何人かに使ってもらう試しの版です。',
    '- **議事録は、どこから開いても新しいタブで開くようにしました。** サイドバー・検索の窓・ライブラリ・「議事録」データベースの行・ページの中のリンク・パンくずのどれでも、新しいタブで開いてそのタブへ移ります。同じ議事録のタブがもうあれば、そのタブへ移ります。白紙のページとデータベースは、今までどおり今のタブで開きます。',
    '- 次に起動したときに戻すタブは 20 までです。越えたときは、タブの並びの左の方から戻しません（見ていたタブは必ず戻します。前は右の方が戻りませんでした）。',
    '- **［ヘルプ］を、サイドバーの［ゴミ箱］の下（［設定］の上）に移しました。** 設定の左下には、代わりに［状態をコピー］を置きました。困ったときに押して、Teams の NaTsu のチャンネルに貼り付けてください。NaTsu の版と今の状態（ログイン・文字起こしの経路・ローカル AI・要約に使う AI・保存・更新など）が写ります。議事録の中身・メールアドレス・フォルダの場所は入りません。',
    '- **要約を ChatGPT（Codex）でも作れるようにしました（試しの機能）。** ［設定］→［要約］の「要約に使う AI」で選びます（既定は今までどおり Claude Code）。選んだ方だけを使い、うまくいかなくても、もう一方には回しません。',
    '- ChatGPT（Codex）の要約は試しの機能で、守り（PC を操作させない・従量課金にしない）がすべて効くかは、まだ確かめていません。選ぶ前に、議事録の文を OpenAI へ送ってよいかと、入れ方（インターネットから取った PowerShell の台本を会社の PC で動かす）でよいかを、情報システムの担当に確かめてください。OpenAI の利用の決まり（規約）も確かめてください。',
    '- 個人の ChatGPT のプラン（Free・Plus・Pro）は、既定で会話が学習に使われます（ChatGPT の設定で止められます）。ChatGPT（Codex）の要約は、メモの画像を読みません。入れ方とログインは、ヘルプセンターの「要約の作られ方」を見てください。',
    '- ［設定］の「ローカル AI」の言い方をそろえました。ローカル AI は、文字起こしを PC の中でする AI です（「ローカル AI：使えます」・［ローカル AI で試す］など。前は「PC の中の文字起こし」と書いていました）。',
    '- **ローカル AI のエンジンが、NaTsu からの頼みだけを受けるようにしました。** 前は、ブラウザで開いた Web ページからも頼みを受けてしまい、エンジンが止められることがありました。',
    '- **更新をより安全に当てるようにしました。** 新しい中身を全部そろえて確かめてから入れ替え、途中で失敗したときは元の中身に戻します（入れ替えの一瞬に電源が切れたときの戻し方は、README の「リリース手順」に書きました）。確かめた更新だけを当て、ボタンを2回押しても1回だけ当てます。Windows の利用者名に「\'」があると更新できなかったのも直しました。要約を作っている間は、タスクトレイからの更新でも再起動しません。',
    '- **議事録の控えと保存の守りを強くしました。** PC の時計がずれていたことがあっても、新しい控えを消さないようにしました。毎日の控えの確かめで保存のファイルが壊れていると分かったときと、控えが 3 日より長く取れていないときは、知らせを出します。検索の索引だけが壊れていたときは、控えへ戻さずに索引を作り直します（何も失いません）。',
    '- **文字起こししていない音声を消さないようにしました。** 議事録をゴミ箱に入れても、まだ文字起こししていない音声は残し、ゴミ箱から戻すと続きから文字起こしします（ゴミ箱を空にする機能ができるまで、この音声は PC に残ります）。保存の途中で失敗したときも、その音声を 7 日で消さずに残します。録音を始めてすぐ PC が落ちたときは、メモを書いていれば、メモだけの議事録として残します。消す予定の記録が読めないときに、捨てた会議が「（復旧）」の議事録として戻ってくることがあったのも直しました。',
    '- **マイクだけの会議でも、録音を止めた後、最後の音声が届くまで待ってから議事録を作るようにしました**（最長 60 秒）。前は、最後のひとまとまりの音声が抜けることがありました。録音中に録音バーが落ちたときは、その場で録音を終えて、ここまでの議事録を作り、そのことを知らせます。',
    '- 議事録のページで Ctrl+C・Ctrl+X で写したときも、［コピー］と同じく、Windows のクリップボードの履歴（Win+V）とクラウドの同期に残さないようにしました。',
    '- Claude（か ChatGPT）が混み合っていて要約を作れなかった議事録は、つながっている間、15 分ごとにもう一度試すようにしました。',
    '- ［オフラインモード］を押した会議の音声を、混み合いで待っていた分もクラウドへ送り直さないようにしました。録音を捨てた・文字起こしを後回しにしたときは、ローカル AI の文字起こしもすぐ止めます。',
    '- ［設定］で議事録ホットキーを替えたときと、［設定］→［ローカル AI］の詳細設定の［参照…］でファイルを選んだときは、その場で保存するようにしました（前は、ほかの設定を替えるまで保存されませんでした）。',
    '- ローカル AI の取り込みが、会社の通信の検査などで何度も途中で切れるときは、止めて知らせるようにしました。［取り込まない］を押した PC で、取り込みの記録が読めなくなっても、自動で取り込みを始めないようにしました。',
    '- 記録（engine.log）に、Windows の利用者名の入ったフォルダの場所を書かないようにしました。',
    '- 案内の字の誤りを直しました（ログインしていないときの動き・設定の場所の名前・更新に失敗したときの案内・取り込みの接続先など）。',
    '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。'
  ], '0.22.0 の節が Task G の字と違う');
  // 決めたこと 4: 「ChatGPT（Codex）の要約は試しの機能で、守り（PC を操作させない・従量課金にしない）がすべて効くかは、まだ確かめていない」を CHANGELOG とヘルプに書く
  const TRIAL = 'ChatGPT（Codex）の要約は試しの機能で、守り（PC を操作させない・従量課金にしない）がすべて効くかは、まだ確かめていません。';
  assert.ok(sec.includes(TRIAL), '0.22.0 の節に試しの機能の知らせが無い');
  assert.ok(read('help/articles/summary/how-summaries.md').includes(TRIAL), 'ヘルプ「要約の作られ方」に試しの機能の知らせが無い');
  for (const w of ['メモの画像を読みません', '学習に使われます', '情報システムの担当に確かめて', '規約', '署名がありません', '［状態をコピー］', 'Teams の NaTsu のチャンネル']) assert.ok(sec.includes(w), `0.22.0 の節に「${w}」が無い`);
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\w*\d|NT-\d|HB-\d|CX-\d|AU-\d|A\d-\d|D2\d\d|<!--|承認|下書き|YYYY|summaryAi|codexNoticeShown|declined/.test(sec), '0.22.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.22.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.22.0 の節に生の HTML か「`」がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.22.0 の節の［${m[1]}］が src/ に無い`);
  const help = read('help/articles/summary/how-summaries.md');
  assert.ok(sec.includes(`「${(help.match(/^title: (.+)$/m) || [])[1]}」`), '0.22.0 の節にヘルプの記事の題が無い');
  assert.strictEqual(pkg.devDependencies.electron, '45.5.0', 'Electron を入れ替えた（0.22.0 は入れ直しの要らない版）');
});

// 0.21.0（計画 docs/plans/2026-12-09-engine-auto.md の EA-2・docs/plans/2026-12-08-build.md の BD-2・Task G）: 版を 0.21.0 に上げる commit（Task G）で書いた。
// 字は持ち主の OK 待ち（直したらここも直す）。見出しの日は今は Task G の日で、下書きの通しの commit で決める
test('0.21.0: CHANGELOG の 0.21.0 の節は日付つきの見出しで CHANGELOG の頭（0.20.0 の節のすぐ上）にあり、自動の取り込みと build の印の箇条を Task G の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  assert.ok(lines.includes('## natsu-v0.21.0 （2026-12-09）'), 'CHANGELOG.md に「## natsu-v0.21.0 （2026-12-09）」の見出しが無い');
  // 0.22.0 Task G で意図して変えた: CHANGELOG の頭は 0.22.0 の節になった（0.21.0 の節はそのすぐ下: 上の 0.22.0 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.0') + 1) === cl.indexOf('\n## natsu-v0.21.0'), '0.21.0 の節が 0.22.0 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.21.0') + 1) === cl.indexOf('\n## natsu-v0.20.0'), '0.21.0 の節のすぐ下が 0.20.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.21.0');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **ローカル AI（PC の中の文字起こし）を、最初の起動で自動で取り込むようにしました。** インターネットが切れても、その場で PC の中で文字起こしできるようにするためです。更新した後の最初の起動から約 10 秒で取り込みを始め、窓の下に1回だけ知らせを出します（数秒で消えます）。大きさは約 0.6GB で、50Mbps の回線で約 2 分、10Mbps で約 8 分かかります。ディスクの空きは約 2GB 要ります。',
    '- テザリングなど通信量に限りのある回線では、Wi-Fi などにつないでから更新するか、起動してすぐ［設定］→［ローカル AI］の［取り込まない］か［一時停止］を押してください。',
    '- 要らないときは、［設定］→［ローカル AI］の［取り込まない］を押してください。取り込みを止め、次の起動からも自動では取り込みません。後で取り込みたくなったら、同じ所の［ローカル AI を使う（約 0.6GB を取り込む）］を押します。',
    '- 次の PC では、自動の取り込みは始まりません: もう取り込んでいる PC・［一時停止］している PC（［続きから取り込む］を押すまで、次の起動でも続きは取り込みません）・詳細設定にエンジンのパスを手で入れている PC。',
    '- 取り込みが終わるまでは、0.20.0 までの「取り込んでいない PC」と同じ動きです（インターネットにつながっていないときの会議は、音声を残して、つながると文字起こしします）。議事録の記録中は取り込みを止め、記録が終わると続きから取り込みます。',
    '- 取り込みの接続先は github.com と huggingface.co です。会社の通信の検査などで止まることがあります。止まったかどうかは［設定］→［ローカル AI］で見られます（理由と［もう一度］が出ます）。くわしくはヘルプセンターの「インストールと更新」を見てください。',
    '- 設定の左下と［設定］→［更新］の版の後ろに、build の印（英数字 7 文字。例: 0.21.0（1a2b3c4））を出すようにしました。問い合わせのときは、版と一緒にこの印も伝えてください。'
  ], '0.21.0 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\w*\d|EA-\d|BD-\d|<!--|承認|下書き|YYYY|autoConsent|declined/.test(sec), '0.21.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.21.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.21.0 の節に生の HTML か「`」がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  // ボタンの数は画面では今の計算（`約 ${fetchGB(need)}`）。その形で探す（engine-app.test の INSTALL と同じ）
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1].replace(/約 \d+\.\dGB/, '約 ${fetchGB(need)}')), `0.21.0 の節の［${m[1]}］が src/ に無い`);
  const help = read('help/articles/start/install-update.md');
  assert.ok(sec.includes(`「${(help.match(/^title: (.+)$/m) || [])[1]}」`), '0.21.0 の節にヘルプの記事の題が無い');
  assert.ok(help.includes('\n## ローカル AI の取り込み {#engine}\n'), 'ヘルプに自動の取り込みの節が無い');
  // 知らせの字（main の ENGINE_AUTO_NOTICE）と取り込みの大きさは、ヘルプと同じ
  // AQEA-8 で意図して変えた: 知らせの大きさは、ほかの所と同じ「約 0.6GB」
  assert.ok(read('src/main.js').includes('ローカル AI（約 0.6GB）を取り込み始めました。設定の［ローカル AI］から止められます。'));
  assert.strictEqual(pkg.devDependencies.electron, '45.5.0', 'Electron を入れ替えた（0.21.0 は入れ直しの要らない版）');
});

// 0.20.0（計画 docs/plans/2026-12-02-200.md の「CHANGELOG の節」・Task G）: 版を 0.20.0 に上げる commit（Task G）で、計画の下書きを持ち主の読む言葉に直し、
// CHANGELOG.md の頭（0.19.0 の節の上）へ移した。字は持ち主の OK 待ち（直したらここも直す）。見出しの日は今は Task G の日で、下書きの通しの commit で決める
test('0.20.0: CHANGELOG の 0.20.0 の節は日付つきの見出しで CHANGELOG の頭（0.19.0 の節のすぐ上）にあり、メモの画像の箇条を Task G の字で書き、計画の番号と下書きの印を写さず、引いた［…］は src/ にある', () => {
  const cl = read('CHANGELOG.md');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  // 0.20.0 の公開の日（2026-12-09。AQ200-25 の公開の答え）で意図して変えた: 見出しの日を 2026-12-07 から公開の日へ
  assert.ok(lines.includes('## natsu-v0.20.0 （2026-12-09）'), 'CHANGELOG.md に「## natsu-v0.20.0 （2026-12-09）」の見出しが無い');
  // 0.21.0 Task G で意図して変えた: CHANGELOG の頭は 0.21.0 の節になった（0.20.0 の節はそのすぐ下: 下の 0.21.0 のテスト）
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.21.0') + 1) === cl.indexOf('\n## natsu-v0.20.0'), '0.20.0 の節が 0.21.0 の節のすぐ下に無い');
  assert.ok(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.20.0') + 1) === cl.indexOf('\n## natsu-v0.19.0'), '0.20.0 の節のすぐ下が 0.19.0 の節でない');
  const sec = secOf(cl, '## natsu-v0.20.0');
  const body = sec.replace(/\r\n?/g, '\n').split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    '- 会議の［メモ］に画像を貼れるようにしました。スクリーンショットをコピーして Ctrl+V で貼る・PNG と JPEG のファイルをメモに落とす・「/画像」と打って選ぶ、のどれでも入ります。画像の左右の端をつまむと幅を変えられ（元の大きさまで）、2回押すと大きく見られます。',
    '- メモの画像は PC の中に置きます。送る先は Claude（Anthropic）だけで、要約を作るときに Claude Code へ渡し、Claude デスクトップから頼まれたときにも渡します（画像の中の字も読まれます）。NaTsu の中継や OpenAI へは送りません。',
    '- 録音中に［破棄］で捨てた会議と、閉じた録音の前のページの画像は、ほかのページが使っていなければ PC から消えます（ページをゴミ箱へ入れても、画像は消えません）。',
    '- ヘルプセンターの「要約を書き直す」に、「メモに画像を貼る」を足しました。',
  ], '0.20.0 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\d|IM-\d|<!--|承認|下書き|YYYY|MCP_IMAGE/.test(sec), '0.20.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.20.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.20.0 の節に生の HTML か「`」がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.20.0 の節の［${m[1]}］が src/ に無い`);
  const help = read('help/articles/summary/edit-summary.md');
  assert.ok(sec.includes(`「${(help.match(/^title: (.+)$/m) || [])[1]}」`), '0.20.0 の節にヘルプの記事の題が無い');
  assert.ok(help.includes('\n## メモに画像を貼る {#memo-image}\n'), 'ヘルプにメモの画像の節が無い');
  assert.strictEqual(pkg.devDependencies.electron, '45.5.0', 'Electron を入れ替えた（0.20.0 は入れ直しの要らない版: F301）');
  const plan = read('docs/plans/2026-12-02-200.md');
  const at = plan.indexOf('\n## CHANGELOG の節');
  const draft = plan.slice(at, plan.indexOf('\n## ', at + 5));
  assert.ok(at > 0 && !draft.includes('\n- ') && draft.includes('移した'), '計画に下書きの本文が残っている（移したら「移した」の1行にする）');
});

// ---------------------------------------------------------------- help-relnotes RN-1（RN4・Q1・RNF1。計画 docs/plans/2026-10-23-help-relnotes.md）
// 見出しに公開日を足しても、release.yml がリリース本文（アプリの［設定］→［更新］に出る文）を取れて、出した 16 版の本文が1字も変わらない
const RELEASE_AWK = '$0 ~ "^## +" tag "([ \\t]|$)" { found = 1; next }';
/** release.yml の「リリース本文を組み立てる」の awk と sed をそのまま写したもの（タグの直後が空白か行の終わりの見出しから、次の ## の前まで。前後の空行を落とす） */
function releaseBody(cl, tag) {
  const re = new RegExp(`^## +${tag}([ \\t]|$)`);
  const out = [];
  let on = false;
  for (const l of cl.replace(/\r\n?/g, '\n').split('\n')) {
    if (!on) { if (re.test(l)) on = true; continue; }
    if (/^## /.test(l)) break;
    out.push(l);
  }
  while (out.length && out[0] === '') out.shift();
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}
// 出した 16 版: 公開日（GitHub のリリースの published_at を日本の日付に）と、日付を足す前の本文の SHA-256（base64url。16進の 64 字はゲートが止める）
const PUBLISHED = {
  '0.10.0': ['2026-10-23', 'YP-RaMWisi_b7jdV0lzeuxLes1RbnCtlb0S9hEnerOs'],
  '0.9.4': ['2026-10-23', 'JZyXvVcVcXW8VdObjVwjm1LPflz-ptWEVnEgC1YS3BQ'],
  '0.9.3': ['2026-10-22', 'u22AhysDjEoRKSMM9yY9CvBDkOP0f2gt8lYDQVXOuow'],
  '0.9.2': ['2026-10-21', 'eDPFujDszKilGWUjHhmhDroT1U9GJg9FPA8o-crOG6g'],
  '0.9.1': ['2026-10-21', 'zu_iB2Gtslf17meCeEyEQ24fitnvuAiMtt3ynHZyKB4'],
  '0.9.0': ['2026-10-21', 'IBQXkm7nvrp0tB5tJmfTUdH5r_xFTMK1jBfLZHzP9dg'],
  '0.8.0': ['2026-10-20', 'qD67J9Cv_ij28STcGOu8R6NipLP3djo0IOl2VVy8NlE'],
  '0.7.0': ['2026-10-19', 'LTxM1UpR10OHoPI-fo-3KYY8G7bmAAwFIMK96RUbow4'],
  '0.6.0': ['2026-10-19', 'd_5GNhat8rSSYKBn8W-HkWNs1XtS11lym33II-tVRtg'],
  '0.5.0': ['2026-10-18', 've25eZm-jh-Hlj1vFA5kzosGgj6rvQ-RZTqbQVHTeCQ'],
  '0.4.0': ['2026-10-18', '1qpKNtqpjfo4rn5vKxgOXkEb9VF3w6nEDF1svYIMBy4'],
  '0.3.0': ['2026-10-18', '3e2jpm98saDj3ASlI4Ht5UwNZf1iz2tAs9pqhgB-W84'],
  '0.2.0': ['2026-10-18', '3neTjbEU7WfhJ-H1n4AKQJim_qX4Ce1RNTN4KtnsyG8'],
  '0.1.2': ['2026-10-17', 'xL3rjGOyhG4e4Z7K3Nbjtq4lIDx8_XffSPrIqi3Kogo'],
  '0.1.1': ['2026-10-17', 'YrlnPiu6box4xp36pC22cTwdncCh-FGUstUuZZwvsfI'],
  '0.1.0': ['2026-10-17', '4f5W_0P6RvO7odUS3--Dyg-JcdbANjaXFbFBeL6fPXs'],
};
test('RN-1（RN4・RNF1）: 出した 16 版の見出しは「## natsu-v<版> （<公開日>）」（半角の空白の後に全角の括弧）。release.yml の本文の取り方で 16 版とも本文が取れ、日付を足す前の本文と1字も変わらない', () => {
  const crypto = require('node:crypto');
  const cl = read('CHANGELOG.md');
  assert.ok(read('.github/workflows/release.yml').includes(RELEASE_AWK), 'release.yml の本文の取り方が変わった（このテストの写しを直す）');
  const lines = cl.replace(/\r\n?/g, '\n').split('\n');
  for (const [v, [date, hash]] of Object.entries(PUBLISHED)) {
    assert.ok(lines.includes(`## natsu-v${v} （${date}）`), `${v} の見出しが「## natsu-v${v} （${date}）」でない（全角の括弧の前の半角の空白が無いと、release.yml が本文を取れない）`);
    const body = releaseBody(cl, `natsu-v${v}`);
    assert.ok(body.length > 0, `${v}: release.yml の取り方で本文が取れない`);
    assert.strictEqual(crypto.createHash('sha256').update(body).digest('base64url'), hash, `${v}: 出した本文と変わった（アプリに出た文と食い違う）`);
  }
  // 本物の awk があれば、写しと同じ答えか（無い所では写しだけで見る）
  const { spawnSync } = require('node:child_process');
  const awk = spawnSync('awk', ['-v', 'tag=natsu-v0.10.0', `${RELEASE_AWK} found && /^## / { exit } found { print }`, path.join(ROOT, 'CHANGELOG.md')], { encoding: 'utf8' });
  if (awk.status === 0) assert.strictEqual(awk.stdout.replace(/^\n+/, '').replace(/\n+$/, ''), releaseBody(cl, 'natsu-v0.10.0'), '本物の awk と写しの答えが違う');
});

test('RN-1（RN4）: CHANGELOG の版は上から新しい順で重ならない。日付は実在する日で、下の版より古くない。日付の無い節（まだ出していない版）は一番上だけ', () => {
  const heads = read('CHANGELOG.md').split('\n').filter((l) => l.startsWith('## '));
  let prev = null;
  heads.forEach((h, k) => {
    const m = HEAD.exec(h);
    assert.ok(m, `見出しの形: ${h}`);
    const v = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (prev) assert.ok(v[0] < prev.v[0] || (v[0] === prev.v[0] && (v[1] < prev.v[1] || (v[1] === prev.v[1] && v[2] < prev.v[2]))), `版の並びが新しい順でない: ${prev.h} の下に ${h}`);
    if (m[4]) {
      const d = new Date(Date.UTC(Number(m[4]), Number(m[5]) - 1, Number(m[6])));
      assert.strictEqual(d.toISOString().slice(0, 10), `${m[4]}-${m[5]}-${m[6]}`, `実在しない日: ${h}`);
      if (prev && prev.date) assert.ok(prev.date >= `${m[4]}-${m[5]}-${m[6]}`, `上の版より新しい日付: ${h}`);
    } else {
      assert.strictEqual(k, 0, `日付の無い節は一番上だけ: ${h}`);
    }
    prev = { h, v, date: m[4] ? `${m[4]}-${m[5]}-${m[6]}` : null };
  });
});
