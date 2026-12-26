/* help-content.test.js — ヘルプセンター H-5（HF2・RF51・RF28）: 記事の照らし
 *
 * 本物の help/ を読む。記事が 0 件の間も通る形にし、記事を足すたびに効く（C のタスク H-6〜H-8）。
 * 記事の ［…］ は NaTsu の画面の言葉だけ（R9）で、どれも src/ の .html か .js にちょうどその文字である。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const { build, loadSite } = require('../tools/help-build');
const { parseFrontMatter } = require('../tools/lib/help-md');
const L = require('../tools/lib/help-labels');
const { tmpDir } = require('./helpers/help-tmp');

const { site, refs } = loadSite(ROOT);
const fileOf = (ref) => `help/articles/${ref}.md`;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const articles = refs.map((ref) => ({ ref, file: fileOf(ref), text: read(fileOf(ref)) }));
const metaOf = (a) => parseFrontMatter(a.text, { file: a.file }).meta;

test('HF2: どの記事も前置きの形が正しく、site.json の分類の articles にちょうど1回ある。site.json の記事は全部ファイルがある', { timeout: 5000 }, () => {
  const onDisk = [];
  const dir = path.join(ROOT, 'help', 'articles');
  if (fs.existsSync(dir)) {
    for (const c of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, c))) onDisk.push(`${c}/${f.replace(/\.md$/, '')}`);
  }
  assert.deepStrictEqual([...onDisk].sort(), [...refs].sort(), 'help/articles の記事と site.json の記事が合わない');
  assert.strictEqual(new Set(refs).size, refs.length, 'site.json に同じ記事が2回ある');
  for (const a of articles) assert.doesNotThrow(() => metaOf(a), a.file);
});

test('HF2: 記事の ［…］ の言葉は、どれも src/ の下の .html か .js にちょうどその文字である（無ければ、ファイル・行・言葉と「NaTsu の画面の言葉でなければ太字に（R9）」を出す）', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  assert.ok(app.length > 100000 && app.includes('終了して作成'), 'アプリの文字を読めていない');
  const missing = [];
  for (const a of articles) {
    for (const m of L.missingLabels(a.text, app)) missing.push(`${a.file}:${m.line} ［${m.label}］`);
  }
  assert.deepStrictEqual(missing, [], `アプリのコードに無い画面の言葉:\n${missing.join('\n')}\nNaTsu の画面の言葉でなければ太字に（R9）`);
});

test('HF2: labelsIn は ［…］ と行を返す（コードの塊の中は数えない）。missingLabels はアプリの文字に無い言葉だけ', { timeout: 5000 }, () => {
  const md = '---\ntitle: x\n---\n［設定］ を開き ［ログイン］ を押す\n\n```\n［コードの中］\n```\n`［文中のコード］` と ［⏸ 一時停止］\n';
  assert.deepStrictEqual(L.labelsIn(md), [{ label: '設定', line: 4 }, { label: 'ログイン', line: 4 }, { label: '⏸ 一時停止', line: 9 }]);
  assert.deepStrictEqual(L.missingLabels(md, '<button>設定</button> <span>ログイン</span>'), [{ label: '⏸ 一時停止', line: 9 }]);
  // 一部としてあれば通る（［終了して作成］ は「■ 終了して作成」の一部）
  assert.deepStrictEqual(L.missingLabels('［終了して作成］', '<button>■ 終了して作成</button>'), []);
});

test('HF2: sources のファイルは全部リポジトリにある（help/ の中は数えない）', { timeout: 5000 }, () => {
  for (const a of articles) {
    for (const s of metaOf(a).sources) {
      assert.ok(!s.startsWith('help/'), `${a.file}: sources に help/ の中を書いた ${s}`);
      assert.ok(fs.existsSync(path.join(ROOT, s)) && fs.statSync(path.join(ROOT, s)).isFile(), `${a.file}: sources の ${s} が無い`);
    }
  }
});

test('日付: updated は 2026-10-20 から今日（日本の日付）まで。未来の日付は赤', { timeout: 5000 }, () => {
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  for (const a of articles) {
    const u = metaOf(a).updated;
    assert.ok(u >= '2026-10-20' && u <= today, `${a.file}: updated ${u} が 2026-10-20 から ${today} の外`);
  }
});

// 0.9.3 M-0（D54）で意図して変えた: ボタンの名前は［オフラインモード］
test('RF28: record/pc-only の記事に「1on1」「面談」「OpenAI」「［オフラインモード］」「音声入力」がある。start/what-natsu-does から record/pc-only へのリンクがあり、featured に record/pc-only がある', { timeout: 5000 }, () => {
  if (refs.length === 0) {
    // 記事がまだ無い間だけ通る。1件でもあれば下の照らしが効く（後で pc-only を消しても黙って通らない）
    assert.deepStrictEqual(site.featured, []);
    return;
  }
  assert.ok(refs.includes('record/pc-only'), 'record/pc-only の記事が無い（1on1・面談の注意）');
  const pc = read(fileOf('record/pc-only'));
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: NaTsu の音声入力がなくなったので、「効かないもの」の音声入力の行を消した（「音声入力」の字は見ない）
  for (const w of ['1on1', '面談', 'OpenAI', '［オフラインモード］']) assert.ok(pc.includes(w), `record/pc-only に「${w}」が無い`);
  assert.ok(refs.includes('start/what-natsu-does'), 'start/what-natsu-does の記事が無い');
  assert.ok(read(fileOf('start/what-natsu-does')).includes('](record/pc-only.md'), 'start/what-natsu-does から record/pc-only へのリンクが無い');
  assert.ok(site.featured.includes('record/pc-only'), 'featured に record/pc-only が無い');
});

test('HF2: 照らしの元（appLabelText）は src/ の .html と .js だけを読み、help/ を読まない', { timeout: 5000 }, (t) => {
  const root = tmpDir(t, 'natsu-help-labels-');
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  put('src/renderer/app.html', '<button>開始する</button>');
  put('src/main.js', "const t = '止める';");
  put('src/renderer/x.css', '/* CSSだけの言葉 */');
  put('src/notes.md', 'MDだけの言葉');
  put('help/articles/start/a.md', '［ヘルプにしか無い言葉］ と ［開始する］ と ［止める］');
  put('help/assets/site.js', "const t = 'ヘルプのJSの言葉';");
  put('README.md', 'READMEの言葉');
  const app = L.appLabelText(root);
  for (const w of ['開始する', '止める']) assert.ok(app.includes(w), w);
  for (const w of ['ヘルプにしか無い言葉', 'ヘルプのJSの言葉', 'CSSだけの言葉', 'MDだけの言葉', 'READMEの言葉']) assert.ok(!app.includes(w), `${w} を照らしの元に混ぜた`);
  assert.deepStrictEqual(L.missingLabels(fs.readFileSync(path.join(root, 'help/articles/start/a.md'), 'utf8'), app), [{ label: 'ヘルプにしか無い言葉', line: 1 }]);
});

test('公開前の確認: 記事と site.json に、チームのドメインの字面（<名前>.cloudflareaccess.com）・64 字の16進（AUD の見かけ）・C:\\Users\\・半角の @ のメールが無い', { timeout: 5000 }, () => {
  // help-relnotes 審査 A-3（R-RN4）: 形はリリースノートの元（CHANGELOG.md）に当てるものと同じ1か所
  const bad = require('../tools/lib/help-public').PUBLIC;
  const files = ['help/site.json', ...articles.map((a) => a.file)];
  const hits = [];
  for (const f of files) {
    read(f).split('\n').forEach((line, i) => { for (const [re, what] of bad) if (re.test(line)) hits.push(`${f}:${i + 1} ${what}`); });
  }
  assert.deepStrictEqual(hits, []);
  // 照らしの形そのものが当たること（空振りしない）
  const team = ['natsu', 'test.cloudflareaccess.com'].join('-');
  assert.ok(bad[0][0].test(`https://${team}/`) && !bad[0][0].test('https://<チームの名前>.cloudflareaccess.com'));
  assert.ok(bad[1][0].test('ab'.repeat(32)) && !bad[1][0].test('ab'.repeat(31)));
  assert.ok(bad[2][0].test(['C:', 'Users', 'x'].join('\\')));
});

test('HF2: 作るのが通る（build() が help/ の全部の記事で HelpBuildError を投げない）', { timeout: 5000 }, (t) => {
  const out = path.join(tmpDir(t, 'natsu-help-real-'), 'out');
  const r = build({ root: ROOT, out });
  assert.strictEqual(r.articles.length, refs.length);
  assert.ok(fs.existsSync(path.join(out, 'index.html')) && fs.existsSync(path.join(out, 'search-index.json')));
});

test('help-relnotes RN-5（RF51）: リリースノートの元（CHANGELOG.md）は照らしの元に入らない（古い版の文の［…］で記事の言葉が通ってしまわない）。リリースノートのページ自体も RF51 の照らしに掛けない（古い版の画面の言葉が残るため）', { timeout: 5000 }, (t) => {
  const root = tmpDir(t, 'natsu-help-labels-rn-');
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  put('src/main.js', "const t = '止める';");
  put('CHANGELOG.md', '# 変更履歴\n\n## natsu-v0.1.0 （2026-10-17）\n\n- ［変更履歴だけの言葉］を足しました。\n');
  const app = L.appLabelText(root);
  assert.ok(app.includes('止める'));
  assert.ok(!app.includes('変更履歴だけの言葉'), 'CHANGELOG.md を照らしの元に混ぜた');
  assert.deepStrictEqual(L.missingLabels('［変更履歴だけの言葉］', app), [{ label: '変更履歴だけの言葉', line: 1 }]);
  // 本物: CHANGELOG.md にしか無い古い画面の言葉（ポータブル版など）がアプリの文字に無くても、作るのは止まらない（RF51 は記事だけ）
  const cl = read('CHANGELOG.md');
  const real = L.appLabelText(ROOT);
  const old = L.labelsIn(cl).filter((l) => !real.includes(l.label));
  assert.ok(old.length > 0, '本物の CHANGELOG.md に、今のアプリに無い［…］が無い（このテストの前提が崩れた）');
});

// H-11: README の「ヘルプセンター」の節（置き場所・作り方・出し方・利用者の用意の Access の手順）。計画の「利用者の用意」と同じ中身
test('H-11: README の「ヘルプセンター」の節に、住所・作り方（npm run help:build）・出し方（help-deploy）・利用者の用意の Access の手順がある', { timeout: 5000 }, () => {
  const readme = read('README.md');
  const at = readme.indexOf('\n## ヘルプセンター\n');
  assert.ok(at >= 0, 'README に「## ヘルプセンター」の節が無い');
  const next = readme.indexOf('\n## ', at + 5);
  const sec = readme.slice(at, next < 0 ? undefined : next);
  for (const w of [
    'https://natsu-help.natsu-code.workers.dev/',   // 住所
    'help/articles/', 'help/site.json',            // 置き場所
    'npm run help:build', 'help/dist',             // 作り方
    'help-deploy', 'Run workflow',                 // 出し方（GitHub の Actions の手で押す）
    // ログインの長さの字の直し（計画 docs/plans/2026-12-11-0.22.1.md。持ち主の答え「1 か月にする（おすすめ）」）で意図して変えた: 1 week → 1 month
    'Protect this Worker behind Access', 'One-time PIN', '1 month',   // 利用者の用意の 1〜3（Access・1 か月）
    'TEAM_DOMAIN', 'POLICY_AUD', 'ALLOWED_EMAIL_DOMAINS', 'Secret', // 利用者の用意の 5（秘密の欄。種類は Secret）
    'Access に守られています', 'Exclude',          // 2回目の確かめ・人を止めるときは両方の app に
    'node tools/help-shots.js',                    // 見た目を変えたら撮り直す（R7）
  ]) assert.ok(sec.includes(w), `README の「ヘルプセンター」の節に「${w}」が無い`);
  // 会社の固有の情報は書かない（チームの名前・会社のドメインは <…> の形だけ）
  assert.doesNotMatch(sec, /(?<![<\w-])[a-z0-9-]+\.cloudflareaccess\.com/i);
});

// 0.9.2 I-5（計画 docs/plans/2026-10-21-092.md の C）: 一時停止のスリープの節で、引いた知らせの文がもう「続けるときは、…［再開］を押してください」と
// 言うので、次の行で同じことを繰り返さない。設定の画面の使い方は、0.9.2 の ⓘ の説明と［ヘルプ］に合わせる
const sectionOf = (ref, id) => { const t = read(fileOf(ref)); const at = t.indexOf(`{#${id}}`); assert.ok(at > 0, `${ref} に #${id} が無い`); const end = t.indexOf('\n## ', at); return t.slice(at, end < 0 ? t.length : end); };
test('0.9.2 C: record/pause の「PC がスリープしたとき」は、続け方（［再開］を押す）を1回だけ言い、自動では再開しないことは残す', { timeout: 5000 }, () => {
  const s = sectionOf('record/pause', 'sleep');
  assert.strictEqual(s.split('続けるときは').length - 1, 1, `続け方を2回言っている:\n${s}`);
  assert.ok(s.includes('自動では再開しません'), '自動では再開しないことが無い');
  assert.ok(s.includes('スリープから戻りました。会議の録音は一時停止しています。続けるときは、録音中のページの［再開］を押してください。'), '引いた知らせの文が無い');
});
test('0.9.2 C: settings/appearance の「設定の画面の使い方」に、1行の説明と ⓘ（Esc はまず説明を閉じる）・「ヘルプで詳しく見る ↗」・ⓘ の中の言葉でも当たる検索・左の列の下の［ヘルプ］がある', { timeout: 5000 }, () => {
  const s = sectionOf('settings/appearance', 'settings-screen');
  for (const w of ['ⓘ', '1行', 'ヘルプで詳しく見る ↗', '［ヘルプ］', 'ⓘ の中の言葉', '[[Esc]]']) assert.ok(s.includes(w), `「${w}」が無い`);
  assert.ok(!s.includes('NaTsu 0.9.0'), '版の例が古い');
});
// 0.9.3 M-7（計画 docs/plans/2026-10-22-093.md）: 会議の検出の通知の記事と、状態の行の音の波・「聞き取り中」
test('0.9.3 M-7: record/meeting-detect に「音を聞きません」「窓の題名」「Windows でだけ」、ほかのメモ取りのアプリと NaTsu では出ないこと・切り方がある', { timeout: 5000 }, () => {
  const t = read(fileOf('record/meeting-detect'));
  for (const w of ['音を聞きません', '窓の題名', 'Windows でだけ', '30 秒', '会議の検出の通知', 'オフラインモードで始める', '画面を共有していても']) assert.ok(t.includes(w), `「${w}」が無い`);
  assert.ok(t.includes('ほかのメモ取りのアプリ') && /NaTsu 自身/.test(t), 'ほかのメモ取りのアプリと NaTsu では出ないことが無い');
  // 2026-12-14 の持ち主の頼み「リポジトリ内にnotionの言葉が入ってないからチェックして」・答え「利用者が読む所だけ直す」: ほかのアプリの名前を書かない
  assert.ok(!/notion/i.test(t), 'ほかのアプリの名前（Notion）がある');
  assert.ok(JSON.stringify(site.categories).includes('"meeting-detect"'), 'site.json に記事が無い');
});
test('0.9.3 M-7: record/status-line の「音の波と聞き取り中」に、点の動き・「音が入っていません」・「一時停止中」・「聞き取り中…」・話している途中の文字は出ないことがある', { timeout: 5000 }, () => {
  const s = sectionOf('record/status-line', 'wave');
  for (const w of ['「文字起こし」の右', '音が入っていません', '一時停止中', '聞き取り中…（約 15 秒ごとに文字になります）', '話している途中の文字は出ません', '録音バーを隠しても']) assert.ok(s.includes(w), `「${w}」が無い`);
});
// 0.9.3 持ち主の答え D55: オフラインモードの札「オフラインモード中」と、記録の行の括弧の中の「オフライン」
test('0.9.3 D55: record/pc-only の「押し方」に札「オフラインモード中」と「議事録を記録中（…・オフライン）」、パネルで始めた会議も同じこと。record/status-line に記録の行の文の並び', { timeout: 5000 }, () => {
  const how = sectionOf('record/pc-only', 'how');
  for (const w of ['「オフラインモード中」', '押せません', '「議事録を記録中（相手の声も・オフライン）」', '「議事録を記録中（オフライン）」', 'オフラインモードで始める']) assert.ok(how.includes(w), `record/pc-only の押し方に「${w}」が無い`);
  const rec = sectionOf('record/status-line', 'title');
  for (const w of ['「議事録を記録中」', '「議事録を記録中（相手の声も）」', '「議事録を記録中（相手の声も・オフライン）」', '「一時停止中（録音していません・オフライン）」',
    '「議事録を作成しています…（オフライン）」', '区間を文字起こし中', '「オフラインモード中」']) assert.ok(rec.includes(w), `record/status-line の記録の行に「${w}」が無い`);
  assert.ok(rec.includes('](record/pc-only.md'), 'record/status-line の記録の行から record/pc-only へのリンクが無い');
});
// 0.9.4 S-8（計画 docs/plans/2026-10-22-094.md の「Task S-8（作り直し）」）: 遅い PC の記事（新）・遅い会議の帯と区間・Workers Paid の見直しの目安（D55）・
// 会議の検出（参加の前の画面・診断の記録）。帯と区間の文は main の文をそのまま引く
test('0.9.4 S-8: trouble/slow-pc に「音声を残しています」「会議の後」・帯 kept-late の文（ふだん・オフラインモード）・区間の文・後回し・PC で文字起こし。site.json の「困ったとき」と HELP_ARTICLES にある', { timeout: 5000 }, () => {
  const t = read(fileOf('trouble/slow-pc'));
  const main = read('src/main.js');
  const LATE = 'この PC の文字起こしが録音に追いつかないため、音声を残しています。会議が終わったら文字起こしします。録音はそのまま続けてください。';
  const OFF = 'オフラインモードです。この PC の文字起こしが録音に追いつかないため、音声を残しています。会議が終わったら PC の中で文字起こしします。';
  const SLOW = '（文字起こし待ち: 会議の後で文字起こしします）';
  assert.ok(main.includes(LATE) && main.includes(OFF) && main.includes(`const SLOW_SEG_TEXT = '${SLOW}';`), 'main の文が変わった');
  for (const w of ['音声を残しています', '会議の後', LATE, OFF, SLOW, '音声を残しています（会議の後で文字起こしします）', '［文字起こしを後回しにして要約］', 'PC で文字起こし', '［要約を生成］']) {
    assert.ok(t.includes(w), `「${w}」が無い`);
  }
  assert.ok(!/速さを測る|軽いモデル/.test(t), '外した機能の話がある');
  assert.ok(site.categories.find((c) => c.id === 'trouble').articles.includes('slow-pc'), 'site.json の「困ったとき」に無い');
  assert.ok(require('../src/mainlib').HELP_ARTICLES.includes('trouble/slow-pc'), 'HELP_ARTICLES に無い');
});
test('0.9.4 S-8: record/status-line・trouble/banners に遅い PC の帯（kept-late）の文と区間の文と slow-pc へのリンク、admin/relay-limits に Workers Paid の見直しの目安（D55）がある', { timeout: 5000 }, () => {
  const LATE = 'この PC の文字起こしが録音に追いつかないため、音声を残しています。';
  for (const ref of ['record/status-line', 'trouble/banners']) {
    const t = read(fileOf(ref));
    for (const w of [LATE, '（文字起こし待ち: 会議の後で文字起こしします）', 'trouble/slow-pc.md']) assert.ok(t.includes(w), `${ref} に「${w}」が無い`);
  }
  assert.ok(read(fileOf('trouble/banners')).includes('オフラインモードです。この PC の文字起こしが録音に追いつかないため、音声を残しています。'), 'banners にオフラインモードの kept-late の文が無い');
  assert.ok(sectionOf('record/status-line', 'line').includes('音声を残しています（会議の後で文字起こしします）'), 'status-line に遅い会議の一番下の行が無い');
  const r = sectionOf('admin/relay-limits', 'workers-paid');
  for (const w of ['Workers Paid', 'Free', '10 ms', 'Exceeded CPU Time Limits', '8 ms', '3 日', '10 人', 'Observability']) assert.ok(r.includes(w), `relay-limits に「${w}」が無い`);
});
test('0.9.4 S-8: record/meeting-detect に参加の前の画面・音声をつないだ時点・記録に残す符号（名前は残さない）がある', { timeout: 5000 }, () => {
  const t = read(fileOf('record/meeting-detect'));
  for (const w of ['参加の前の画面', 'マイクを切っていても出ます', '音声をつないだ時点', '10 秒ほどで消えます', 'csc.exe', 'どのアプリを使ったかは', '始めたか']) assert.ok(t.includes(w), `「${w}」が無い`);
});

// help-dads HD-8（持ち主の答え Q8「最初に出た所に一言足す」。計画 docs/plans/2026-10-23-help-dads.md の決めたこと I-34）:
// 「区間」「中継」が出る記事では、その記事の本文で最初に出た所（コード・「…」の画面の文・リンクの住所の外）の直後に決まった一言がある
const TERM_NOTES = {
  区間: '（文字起こしのために録音を区切ったひとまとまりの音声）',
  中継: '（音声を OpenAI へ取り次ぐ NaTsu のサーバー）',   // 再審査の指摘 7・持ち主の答え「NaTsu のサーバー」
};
/** 本文（前置きの後ろ）の、コードの塊・`…`・「…」・リンクの住所・表の左の列（帯の文などの画面の文）を同じ長さの空白で隠したもの（位置は元と同じ） */
function plainBody(text) {
  const end = text.indexOf('\n---', 4);
  const head = text.slice(0, end + 4).replace(/[^\n]/g, ' ');
  const body = text.slice(end + 4)
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length))
    .replace(/「[^「」]*」/g, (m) => ' '.repeat(m.length))
    .replace(/\]\([^)\s]*\)/g, (m) => ' '.repeat(m.length))
    .replace(/^\|[^|\n]*\|/gm, (m) => `|${' '.repeat(m.length - 2)}|`);
  return head + body;
}
test('HD-8（Q8）: 「区間」「中継」が出る記事は、本文で最初に出た所（コード・「…」の画面の文・リンクの住所・表の左の列の外）の直後に決まった一言の括弧があり、見出しの中ではない。直した記事の updated は 2026-10-23 以降', { timeout: 5000 }, () => {
  let n = 0;
  for (const a of articles) {
    const text = a.text.replace(/\r\n?/g, '\n');
    const plain = plainBody(text);
    for (const [w, note] of Object.entries(TERM_NOTES)) {
      const i = plain.indexOf(w);
      if (i < 0) continue;
      n++;
      assert.ok(text.startsWith(w + note, i), `${a.ref}: 最初の「${w}」（${JSON.stringify(text.slice(Math.max(0, i - 20), i + 30))}）の後に ${note} が無い`);
      const line = text.slice(text.lastIndexOf('\n', i) + 1, i);
      assert.ok(!/^#{1,6} /.test(line), `${a.ref}: 最初の「${w}」が見出しの中`);
      assert.ok(metaOf(a).updated >= '2026-10-23', `${a.ref}: updated を直した日にしていない`);
      // 一言は最初の1回だけ（2回目からは書かない）
      assert.strictEqual(text.split(w + note).length - 1, 1, `${a.ref}: 「${w}」の一言が2回以上`);
    }
  }
  assert.ok(n >= 20, `「区間」「中継」の出る所が少ない（${n}）`);
});

// 再審査の指摘 7（持ち主の答え 2026-10-23）: 中継の説明と食い違う・重なる書き方をしない
test('再審査の指摘 7: 「中継（OpenAI）」と書かない（中継＝OpenAI と読める）。説明の一言が2つ入った1文が無い。「会社の」が説明の一言の前後で重ならない', { timeout: 5000 }, () => {
  const notes = Object.values(TERM_NOTES);
  for (const a of articles) {
    const text = a.text.replace(/\r\n?/g, '\n');
    assert.ok(!text.includes('中継（OpenAI）'), `${a.ref}: 「中継（OpenAI）」`);
    for (const sentence of text.split(/[。\n]/)) {
      assert.ok(notes.filter((n) => sentence.includes(n)).length <= 1, `${a.ref}: 1文に説明の一言が2つ: ${sentence}`);
      if (notes.some((n) => sentence.includes(n))) assert.ok((sentence.match(/会社の/g) || []).length <= 1, `${a.ref}: 「会社の」が重なる: ${sentence}`);
    }
  }
  for (const n of notes) assert.ok(!n.includes('会社'), `説明の一言に「会社」: ${n}`);
});

// 0.12.0 SP-4（計画 docs/plans/2026-10-22-120.md の「記事 record/start-stop の節」。D53・D66）。admin/relay-limits は変えない（S14 (b)）
test('0.12.0 SP-4: record/start-stop の節「文字起こしの「自分」「相手」」に、ヘッドホン・同じ部屋・取り込みが途中で切れた・直せない・ToDo の担当・Claude。start/claude-mcp に札の1行と節へのリンク', { timeout: 5000 }, () => {
  const t = read(fileOf('record/start-stop'));
  const sec = t.slice(t.indexOf('## 文字起こしの「自分」「相手」 {#speakers}'), t.indexOf('## 録音バー {#bar}'));
  assert.ok(sec.length > 100, '節が無い');
  for (const w of ['「自分」', '「相手」', 'ヘッドホン', '同じ部屋', '取り込みが途中で切れた', '経過', '直せません', '［コピー］', 'ToDo の担当', 'Claude', '話した時刻の順', '両方の行', 'いつも一緒に録り', '「自分」の印が外れます']) {
    assert.ok(sec.includes(w), `「${w}」が無い`);
  }
  const mcp = read(fileOf('start/claude-mcp'));
  assert.ok(mcp.includes('「自分」（マイク）か「相手」（PC から流れた声）') && mcp.includes('(record/start-stop.md#speakers)'));
});

// 0.12.1 LV-5（計画 docs/plans/2026-10-24-121.md の「画面と知らせの文」の下の案。LN4・LN6・決めたこと L22）: 会議を出たら止めることと、誤って止まったときの手順
test('0.12.1 LV-5: record/meeting-detect に「会議を出たとき」（止まるまで 10 秒・6 秒より長い放し・再開の後 8 秒・30 秒より長く使った（0.22.3 で意図して変えた）・聞かずに・Chrome・Edge・一時停止・ミュート・LN4・両方を切っている間）と「誤って止まったとき」の手順（新しい議事録 → ［文字起こし］ → ··· → ［コピー］ → ［メモ］ → ［要約を再生成］の順）がある。前の版の案の字は無い', { timeout: 5000 }, () => {
  const t = read(fileOf('record/meeting-detect'));
  const leave = sectionOf('record/meeting-detect', 'leave');
  for (const w of ['出てから 10 秒ほど後', '6 秒ほどより長く放すと', '8 秒ほどで止まります', '30 秒より長く', '聞かずに', 'Chrome', 'Edge', '一時停止', 'ミュート', '会議を出たので録音を止めました。議事録を作っています。', '通知を出さないアプリ', '所要時間']) assert.ok(leave.includes(w), `「会議を出たとき」に「${w}」が無い`);
  assert.ok(t.includes('「会議の検出の通知」と「会議を出たら自動で止める」の両方を切っている間は、Windows の、マイクで録音しているアプリの情報を読みません。「会議を出たら自動で止める」だけがオンなら、録音している間だけ読みます。'), '切っている間の文が新しくない');
  assert.ok(!t.includes('切っている間は、Windows の記録も読みません。'), '前の「切っている間は」の文が残っている');
  const at = t.indexOf('{#leave-split}');
  assert.ok(at > t.indexOf('{#leave}'), '「誤って止まったとき」の小見出しが無い（「会議を出たとき」の中に）');
  const split = t.slice(at, t.indexOf('\n## ', at) < 0 ? t.length : t.indexOf('\n## ', at));
  let pos = 0;
  for (const w of ['新しい議事録', '［文字起こし］', '···', '［コピー］', '［メモ］', '［要約を再生成］']) {
    const i = split.indexOf(w, pos);
    assert.ok(i >= 0, `「誤って止まったとき」に「${w}」が無いか、順が違う`);
    pos = i + w.length;
  }
  // 記事の頭の「2〜4 秒で画面の右上に」（パネルの話）は前からある字なので、前の版の案の字は「会議を出たとき」の節（小見出しを含む）だけで見る（R7）
  for (const w of ['会議を出ましたか？', '60 秒', '相手の声が 30 秒', '4 秒']) assert.ok(!leave.includes(w), `前の版の案の「${w}」が残っている`);
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 「録音しているとき（議事録・音声入力）」の音声入力を外したので updated は後の日（2026-10-25 から）
  assert.ok((t.match(/^updated: (\S+)$/m) || [])[1] >= '2026-10-25', 'updated を直していない');
  for (const s of ['src/meetleave.js', 'docs/plans/2026-10-24-121.md']) assert.ok(t.includes(s), `sources に ${s} が無い`);
});
test('0.12.1 LV-5: record/start-stop の自動で止める節から record/meeting-detect.md#leave への道、README に「会議を出たとき（0.12.1 から）」', { timeout: 5000 }, () => {
  const s = sectionOf('record/start-stop', 'auto-stop');
  assert.ok(s.includes('Teams・Zoom・Chrome・Edge の会議を出ると、10 秒ほどで録音を止めて議事録を作ります'), s);
  assert.ok(s.includes('](record/meeting-detect.md#leave)'), 'record/meeting-detect.md#leave への道が無い');
  const readme = read('README.md');
  assert.ok(readme.includes('**会議を出たとき（0.12.1 から）:**'), 'README に項目が無い');
});
test('0.12.1 点検の直し 2: 「誤って止まったとき」の録り直しは ［＋ 新しい議事録］ と [[Alt+M]] から言い、同じアプリの会議に入り直したときは右上のパネルが出ないことがあると書く（R3: 0.9.3 のつなぎ直し）', { timeout: 5000 }, () => {
  const t = read(fileOf('record/meeting-detect'));
  const at = t.indexOf('{#leave-split}');
  const step1 = t.slice(at).split('\n').find((l) => l.startsWith('1. '));
  assert.ok(step1, '手順の 1 が無い');
  const iNew = step1.indexOf('［＋ 新しい議事録］');
  const iKey = step1.indexOf('[[Alt+M]]');
  const iPanel = step1.indexOf('パネル');
  assert.ok(iNew >= 0 && iKey >= 0, step1);
  assert.ok(iPanel > iNew && iPanel > iKey, `パネルを先に言っている: ${step1}`);
  assert.ok(step1.includes('同じアプリ') && step1.includes('パネルが出ないことがあります'), step1);
});

// 0.13.0 RDY-5（計画 docs/plans/2026-10-24-130.md の第2部「画面の文（第2部）」の下の案・RD9・EQ23 (a)）: ［新しい議事録］はページを開くだけで、［文字起こしを始める］で録音が始まる
test('0.13.0 RDY-5: record/start-stop の頭の NOTE は録音の前のページの文（「同意したものとみなされます」・送り先）と「始める前に参加者へ伝えてください」の1文（EQ23 (a)）。「始める」は録音の前のページ・［文字起こしを始める］・［オフラインモードで始める］・何も残らないこと、ホットキー・パネル・トレイはすぐ始まること', { timeout: 5000 }, () => {
  const t = read(fileOf('record/start-stop'));
  const head = t.slice(0, t.indexOf('\n## '));
  for (const w of ['［文字起こしを始める］', '『マイクと、パソコンから出ている音（会議の相手の声）を録ります。』', '『始めると、録音と文字起こしに参加者全員が同意したものとみなされます。』', '音声の送り先', '録音することは、始める前に参加者へ伝えてください。']) assert.ok(head.includes(w), `頭の NOTE に「${w}」が無い`);
  assert.ok(!head.includes('録音していることは、会議の参加者へ伝えてください。'), '前の NOTE の文が残っている');
  const s = sectionOf('record/start-stop', 'start');
  for (const w of ['録音の前のページ', 'まだ録音しません', '［メモ］', '［文字起こしを始める］', '［オフラインモードで始める］', '何も残りません', '確かめます', '[[Alt+M]]', '会議の知らせのパネル', '［議事録の記録を開始］', 'すぐ録音を始めます', 'そのページのメモと種類のまま']) assert.ok(s.includes(w), `「始める」に「${w}」が無い`);
  // ［新しい議事録］を押すだけで録音が始まると読める文が無い
  assert.ok(!t.includes('- サイドバーの ［新しい議事録］ を押す\n'), '［新しい議事録］で始まる前の箇条が残っている');
  assert.ok(!/description: ［新しい議事録］・ホットキー・トレイから録音を始め/.test(t), 'description が前の形');
  // 0.17.0 IH-1（計画 docs/plans/2026-11-13-170.md の Task IH-1）で意図して変えた: 締めた議事録の置き場の1文を足して updated を直した（2026-10-26 より後なら通す）
  assert.ok(/updated: 2026-(10-2[6-9]|10-3\d|11-\d\d|12-\d\d)/.test(t), 'updated を直していない');
  assert.ok(t.includes('docs/plans/2026-10-24-130.md'), 'sources に計画が無い');
  // ほかの記事と README も同じ中身
  assert.ok(read(fileOf('start/what-natsu-does')).includes('録音の前のページ'), 'start/what-natsu-does が前の形');
  const md = read(fileOf('record/meeting-detect'));
  const step1 = md.slice(md.indexOf('{#leave-split}')).split('\n').find((l) => l.startsWith('1. '));
  assert.ok(step1.includes('［＋ 新しい議事録］ → ［文字起こしを始める］ か [[Alt+M]]'), step1);
  assert.ok(read(fileOf('record/pc-only')).includes('録音の前のページの ［オフラインモードで始める］'), 'record/pc-only に録音の前のページの［オフラインモードで始める］が無い');
  const readme = read('README.md');
  assert.ok(readme.includes('［＋ 新しい議事録］を押すと録音の前のページが開きます'), 'README の記録中のページが前の形');
  assert.ok(!readme.includes('［＋ 新しい議事録］を押すと記録が始まり'), 'README に前の文が残っている');
});

// ---------------------------------------------------------------- ヘルプの全体像と図解（計画 docs/plans/2026-10-27-help-overview.md）
// HO-1（HO2・Review Focus 1〜3）: 記事の画面の写真は、アプリのテストの明るい版の基準の写真（test/shots/win32/）からだけ作り、
// 元の名前と指紋を help/shots-from-app.json に書く。アプリの基準を撮り直すと赤になり、ヘルプの写真の作り直しを忘れない
const AS = () => require('../tools/help-appshots');

/** 写しのフォルダ: 表・表の元の基準の写真・help/assets/shots だけ */
function shotsCopy(t) {
  const root = tmpDir(t, 'natsu-help-appshots-');
  const table = JSON.parse(read('help/shots-from-app.json'));
  fs.mkdirSync(path.join(root, 'test', 'shots', 'win32'), { recursive: true });
  for (const s of table.shots) fs.cpSync(path.join(ROOT, s.from), path.join(root, s.from));
  fs.mkdirSync(path.join(root, 'help'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'help', 'shots-from-app.json'), path.join(root, 'help', 'shots-from-app.json'));
  fs.cpSync(path.join(ROOT, 'help', 'assets', 'shots'), path.join(root, 'help', 'assets', 'shots'), { recursive: true });
  return { root, table };
}

test('HO-1（HO2）: help/shots-from-app.json の写真は、どれもアプリのテストの明るい版の基準の写真（test/shots/win32/）から作り、元の指紋が今の基準と同じ。help/assets/shots/ の PNG は元の写真（の切り抜き）と画素まで同じで、表に無いファイルが無い', { timeout: 10000 }, () => {
  const { checkShots, MAX_IMAGE_BYTES } = AS();
  assert.strictEqual(MAX_IMAGE_BYTES, 100000, '画像は1枚 100KB まで');
  const table = JSON.parse(read('help/shots-from-app.json'));
  assert.ok(table.shots.length >= 8, '写真が少ない');
  for (const s of table.shots) {
    assert.match(s.from, /^test\/shots\/win32\/[a-z0-9-]+\.png$/, s.name);
    assert.ok(/(?:^|-)light(?:-|$)/.test(path.basename(s.from, '.png')) && !/dark/.test(s.from), `${s.name}: 明るい版の基準だけを使う（${s.from}）`);
    assert.match(s.fromSha256, /^[A-Za-z0-9_-]{43}$/, `${s.name}: 指紋は SHA-256 の base64url（64 字の16進はゲートが AUD の見かけとして止める）`);
  }
  assert.deepStrictEqual(checkShots(ROOT), [], 'node tools/help-appshots.js で作り直し、写真の変わった記事を読み直す');
});

test('HO-1（Review Focus 1・2）: 元の基準の写真が変わると（切り抜きの外の1画素でも）from-changed、作った写真の画素を変えると pixels-differ、表に無い PNG を help/assets/shots/ に置くと not-in-table、100KB を越える画像は too-big、暗い版の基準を表に書くと not-light', { timeout: 10000 }, (t) => {
  const { checkShots } = AS();
  const { decodePng, encodePng } = require('../tools/png');
  const codes = (root) => checkShots(root).map((p) => p.code);
  // 切り抜いた写真の元の左上の1画素（切り抜きの外）を変える
  const a = shotsCopy(t);
  const cropped = a.table.shots.find((s) => s.crop && (s.crop[0] > 0 || s.crop[1] > 0));
  assert.ok(cropped, '切り抜いた写真が表に無い');
  const f = path.join(a.root, cropped.from);
  const img = decodePng(fs.readFileSync(f));
  img.data[0] = img.data[0] ^ 0xff;
  fs.writeFileSync(f, encodePng(img));
  assert.deepStrictEqual(codes(a.root), ['from-changed'], '基準の写真が変わったのに気づかない');
  // 表に無い PNG・大きすぎる画像
  const b = shotsCopy(t);
  fs.writeFileSync(path.join(b.root, 'help', 'assets', 'shots', 'stray.png'), Buffer.alloc(100001, 1));
  assert.deepStrictEqual(codes(b.root).sort(), ['not-in-table', 'too-big']);
  // 作った写真を手で直した（画素が元の切り抜きと違う）
  const d = shotsCopy(t);
  const g = path.join(d.root, 'help', 'assets', 'shots', `${d.table.shots[0].name}.png`);
  const gi = decodePng(fs.readFileSync(g));
  gi.data[gi.data.length - 4] ^= 0xff;
  fs.writeFileSync(g, encodePng(gi));
  assert.ok(codes(d.root).includes('pixels-differ'), '作った写真を直しても気づかない');   // 写真を埋め込んだ図も figure-differs になる
  // 暗い版の基準
  const c = shotsCopy(t);
  const tab = JSON.parse(fs.readFileSync(path.join(c.root, 'help', 'shots-from-app.json'), 'utf8'));
  tab.shots[0].from = tab.shots[0].from.replace('light', 'dark');
  fs.writeFileSync(path.join(c.root, 'help', 'shots-from-app.json'), JSON.stringify(tab));
  assert.ok(codes(c.root).includes('not-light'), '暗い版の基準を使えてしまう');
});

// 2026-12-14（計画 docs/plans/2026-12-14-help-edge.md）で意図して変えた: アプリの外の画面の写真（持ち主の撮った Edge の画面）は
// help/assets/photos/ に置き、help/shots-external.json の表に載っているものだけを使える（help/assets/shots/ はアプリの基準の写真だけのまま）
test('HO-1（Review Focus 3）: 記事の画像は全部 help/assets/ にあり、1枚 100KB まで。help/assets/shots/ の画像は表に載っている。help/assets/photos/ の画像は help/shots-external.json に載っている', { timeout: 5000 }, () => {
  const table = JSON.parse(read('help/shots-from-app.json'));
  const listed = new Set([...table.shots.map((s) => `shots/${s.name}.png`), ...(table.figures || []).map((g) => `shots/${g.name}.svg`)]);
  const ext = JSON.parse(read('help/shots-external.json'));
  const listedExt = new Set([...ext.photos.map((s) => `photos/${s.name}.png`), ...ext.figures.map((g) => `photos/${g.name}.svg`)]);
  let photos = 0;
  for (const a of articles) {
    a.text.split('\n').forEach((l, i) => {
      const m = /^!\[[^\]]+\]\(assets\/([^)]+)\)$/.exec(l);
      if (!m) return;
      const p = path.join(ROOT, 'help', 'assets', m[1]);
      assert.ok(fs.existsSync(p), `${a.file}:${i + 1} ${m[1]} が無い`);
      assert.ok(fs.statSync(p).size <= 100000, `${a.file}:${i + 1} ${m[1]} が 100KB を越える`);
      if (m[1].startsWith('shots/')) assert.ok(listed.has(m[1]), `${a.file}:${i + 1} ${m[1]} が help/shots-from-app.json に無い`);
      if (m[1].startsWith('photos/')) { photos++; assert.ok(listedExt.has(m[1]), `${a.file}:${i + 1} ${m[1]} が help/shots-external.json に無い`); }
      assert.ok(/^(?:shots|photos|diagrams)\//.test(m[1]), `${a.file}:${i + 1} ${m[1]} は shots・photos・diagrams のどれかに置く`);
    });
  }
  assert.ok(photos >= 2, 'アプリの外の画面の写真の図が記事に無い');
});

// HO-2（HO3）: 「ここを押す」は、写真に番号の丸と細い枠を重ねた1枚の SVG で示す。<img> で出す SVG は外の写真を読まない（Chromium で確かめた）ので、
// 写真の PNG を data: でそのまま埋め込む。SVG は help-appshots の figureSvg が表（figures）から作り、手で直さない
const SVG_COLORS = new Set(['#000000', '#ffffff', '#ffd43d', '#cccccc']);   // 黒・白・DADS の yellow-300・罫線の灰色（solid-gray-200）だけ
function svgProblems(svg) {
  const out = [];
  if (/<text|<tspan|<foreignObject|<script|<style|\son[a-z]+\s*=/i.test(svg)) out.push('文字・script・style・on…= がある');
  for (const m of svg.matchAll(/\shref="([^"]*)"/g)) if (!m[1].startsWith('data:image/png;base64,')) out.push(`外の参照 ${m[1].slice(0, 40)}`);
  for (const m of svg.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) if (!SVG_COLORS.has(m[0].toLowerCase())) out.push(`使えない色 ${m[0]}`);
  if (/rgb\(|hsl\(|url\(/i.test(svg)) out.push('rgb()・hsl()・url() がある');
  return out;
}

test('HO-2（HO3）: 写真の図（help/assets/shots/<名前>.svg）は表の写真の PNG をそのまま data: で埋め込み、番号の丸（黄色の地・黒の線の数字）と細い枠だけを重ねる。中身は figureSvg と同じ。文字（<text>）・script・外の住所が無く、色は黒・白・黄色・罫線の灰色だけ', { timeout: 10000 }, () => {
  const { checkShots, figureSvg } = AS();
  const table = JSON.parse(read('help/shots-from-app.json'));
  assert.ok(Array.isArray(table.figures) && table.figures.length >= 8, '写真の図が少ない');
  const shotNames = new Set(table.shots.map((s) => s.name));
  for (const g of table.figures) {
    assert.ok(shotNames.has(g.shot), `${g.name}: 写真 ${g.shot} が表に無い`);
    assert.ok(g.marks.length >= 1 && g.marks.length <= 9, `${g.name}: 印は 1〜9 個`);
    const png = fs.readFileSync(path.join(ROOT, 'help', 'assets', 'shots', `${g.shot}.png`));
    const svg = read(`help/assets/shots/${g.name}.svg`).replace(/\r\n?/g, '\n');
    assert.strictEqual(svg, figureSvg(g, png), `${g.name}: node tools/help-appshots.js で作り直す（手で直さない）`);
    assert.ok(svg.includes(`href="data:image/png;base64,${png.toString('base64')}"`), `${g.name}: 写真をそのまま埋め込んでいない`);
    assert.strictEqual((svg.match(/<g class="mark">/g) || []).length, g.marks.length, `${g.name}: 印の数`);
    assert.deepStrictEqual(svgProblems(svg), [], g.name);
  }
  assert.deepStrictEqual(checkShots(ROOT), []);
});

test('HO-2: 写真の図を手で直すと figure-differs、表に無い SVG を置くと not-in-table', { timeout: 10000 }, (t) => {
  const { checkShots } = AS();
  const a = shotsCopy(t);
  const f = path.join(a.root, 'help', 'assets', 'shots', `${a.table.figures[0].name}.svg`);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('fill="#ffd43d"', 'fill="#ffffff"'));
  assert.deepStrictEqual(checkShots(a.root).map((p) => p.code), ['figure-differs']);
  const b = shotsCopy(t);
  fs.writeFileSync(path.join(b.root, 'help', 'assets', 'shots', 'stray.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.deepStrictEqual(checkShots(b.root).map((p) => p.code), ['not-in-table']);
});

// HE-1（2026-12-14。計画 docs/plans/2026-12-14-help-edge.md）: アプリの外の画面の写真（持ち主が撮った Edge の画面）は、help/assets/photos/ に置き、
// help/shots-external.json に { name, file, sha256（置いた PNG の指紋）, source（誰のどの画面か）, crop（元の写真の切り抜き）, blank（塗った所） } を書く。
// 元の写真（持ち主のアバターなどが写る）はリポジトリに入れない。だから画素は元と比べられず、置いた PNG の指紋・大きさ（= 切り抜きの幅と高さ）・表を照らす。
// 図は help/assets/shots/ と同じ figureSvg の形（番号の丸と細い枠）。2枚で1つの流れのときは、2枚目の番号を start で続きから振る
function photosCopy(t) {
  const root = tmpDir(t, 'natsu-help-photos-');
  fs.mkdirSync(path.join(root, 'help'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'help', 'shots-external.json'), path.join(root, 'help', 'shots-external.json'));
  fs.cpSync(path.join(ROOT, 'help', 'assets', 'photos'), path.join(root, 'help', 'assets', 'photos'), { recursive: true });
  return { root, table: JSON.parse(read('help/shots-external.json')) };
}

test('HE-1: help/shots-external.json の写真は help/assets/photos/<名前>.png にあり、指紋（SHA-256 の base64url）が置いた PNG と同じ。どれも「持ち主の Edge の画面（2026-12-14）」で、元の写真の切り抜き（crop）を記録し、PNG の幅と高さは切り抜きと同じ。1枚 100KB まで。help/assets/photos/ に表に無いファイルが無い', { timeout: 10000 }, () => {
  const { checkPhotos, fingerprint, PHOTOS_DIR, EXT_TABLE } = AS();
  const { decodePng } = require('../tools/png');
  assert.strictEqual(EXT_TABLE, 'help/shots-external.json');
  assert.strictEqual(PHOTOS_DIR, 'help/assets/photos');
  const table = JSON.parse(read('help/shots-external.json'));
  assert.deepStrictEqual(table.photos.map((s) => s.name), ['edge-menu', 'edge-keep']);
  for (const s of table.photos) {
    assert.strictEqual(s.file, `help/assets/photos/${s.name}.png`, s.name);
    const png = fs.readFileSync(path.join(ROOT, s.file));
    assert.match(s.sha256, /^[A-Za-z0-9_-]{43}$/, `${s.name}: 指紋は SHA-256 の base64url（64 字の16進はゲートが AUD の見かけとして止める）`);
    assert.strictEqual(s.sha256, fingerprint(png), `${s.name}: 指紋が置いた PNG と違う`);
    assert.strictEqual(s.source, '持ち主の Edge の画面（2026-12-14）', s.name);
    assert.ok(Array.isArray(s.crop) && s.crop.length === 4 && s.crop.every((n) => Number.isInteger(n) && n >= 0), `${s.name}: 切り抜きの記録が無い`);
    const img = decodePng(png);
    assert.deepStrictEqual([img.width, img.height], s.crop.slice(2), `${s.name}: PNG の大きさが切り抜きと違う`);
    assert.ok(png.length <= 100000, `${s.name}: 100KB を越える`);
  }
  // help/assets/shots/ はアプリの基準の写真だけのまま（Edge の写真を混ぜない）
  for (const f of fs.readdirSync(path.join(ROOT, 'help', 'assets', 'shots'))) assert.ok(!/edge/.test(f), `help/assets/shots/${f}: アプリの外の写真は help/assets/photos/ へ`);
  assert.deepStrictEqual(checkPhotos(ROOT), []);
});

test('HE-1: 写真の画素を変えると sha-changed、切り抜きの記録を消すと no-crop、大きさが切り抜きと違うと size-differs、出どころを消すと no-source、表に無いファイルは not-in-table、100KB を越えると too-big、図を手で直すと figure-differs', { timeout: 10000 }, (t) => {
  const { checkPhotos } = AS();
  const { decodePng, encodePng } = require('../tools/png');
  const codes = (root) => checkPhotos(root).map((p) => p.code).sort();
  const tableOf = (root) => path.join(root, 'help', 'shots-external.json');
  const edit = (root, fn) => { const tab = JSON.parse(fs.readFileSync(tableOf(root), 'utf8')); fn(tab); fs.writeFileSync(tableOf(root), JSON.stringify(tab)); };
  const a = photosCopy(t);
  const f = path.join(a.root, a.table.photos[0].file);
  const img = decodePng(fs.readFileSync(f));
  img.data[0] ^= 0xff;
  fs.writeFileSync(f, encodePng(img));
  assert.ok(codes(a.root).includes('sha-changed'), '写真を差し替えたのに気づかない');
  const b = photosCopy(t);
  edit(b.root, (tab) => { delete tab.photos[0].crop; });
  assert.ok(codes(b.root).includes('no-crop'), '切り抜きの記録が無くても通る');
  const c = photosCopy(t);
  edit(c.root, (tab) => { tab.photos[0].crop[2] += 1; });
  assert.ok(codes(c.root).includes('size-differs'), '切り抜きと大きさが違っても通る');
  const d = photosCopy(t);
  edit(d.root, (tab) => { delete tab.photos[1].source; });
  assert.ok(codes(d.root).includes('no-source'), '出どころが無くても通る');
  const e = photosCopy(t);
  fs.writeFileSync(path.join(e.root, 'help', 'assets', 'photos', 'stray.png'), Buffer.alloc(100001, 1));
  assert.deepStrictEqual(codes(e.root), ['not-in-table', 'too-big']);
  const g = photosCopy(t);
  const svg = path.join(g.root, 'help', 'assets', 'photos', `${g.table.figures[0].name}.svg`);
  fs.writeFileSync(svg, fs.readFileSync(svg, 'utf8').replace('fill="#ffd43d"', 'fill="#ffffff"'));
  assert.deepStrictEqual(codes(g.root), ['figure-differs']);
});

test('HE-2: Edge の写真の図は help/assets/shots/ の図と同じ形（figureSvg・番号の丸と細い枠・色は黒・白・黄色・罫線の灰色だけ）。edge-menu は 1・2、edge-keep は 3・4 で、2枚で 1→4 の1つの流れ', { timeout: 10000 }, () => {
  const { figureSvg, DIGITS } = AS();
  const table = JSON.parse(read('help/shots-external.json'));
  assert.deepStrictEqual(table.figures.map((g) => [g.name, g.photo, g.start || 1, g.marks.length]), [['edge-menu', 'edge-menu', 1, 2], ['edge-keep', 'edge-keep', 3, 2]]);
  for (const g of table.figures) {
    const png = fs.readFileSync(path.join(ROOT, 'help', 'assets', 'photos', `${g.photo}.png`));
    const svg = read(`help/assets/photos/${g.name}.svg`).replace(/\r\n?/g, '\n');
    assert.strictEqual(svg, figureSvg(g, png), `${g.name}: node tools/help-appshots.js で作り直す（手で直さない）`);
    assert.ok(svg.includes(`href="data:image/png;base64,${png.toString('base64')}"`), `${g.name}: 写真をそのまま埋め込んでいない`);
    assert.deepStrictEqual(svgProblems(svg), [], g.name);
    const ds = [...svg.matchAll(/<g class="mark">.*?\sd="([^"]+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(ds, g.marks.map((_, i) => DIGITS[(g.start || 1) + i]), `${g.name}: 番号が続きからでない`);
    assert.ok(Buffer.byteLength(svg) <= 100000, `${g.name}: 100KB を越える`);
  }
});

test('HE-2: figureSvg の start は番号の始まり（無ければ 1 から。今までの図は変わらない）', { timeout: 5000 }, () => {
  const { figureSvg, DIGITS } = AS();
  const png = fs.readFileSync(path.join(ROOT, 'help', 'assets', 'shots', 'status.png'));
  const fig = { name: 'x', shot: 'status', marks: [{ at: [10, 10] }, { at: [30, 10] }] };
  const ds = (svg) => [...svg.matchAll(/<g class="mark">.*?\sd="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(ds(figureSvg(fig, png)), [DIGITS[1], DIGITS[2]]);
  assert.strictEqual(figureSvg({ ...fig, start: 1 }, png), figureSvg(fig, png));
  assert.deepStrictEqual(ds(figureSvg({ ...fig, start: 3 }, png)), [DIGITS[3], DIGITS[4]]);
});

test('HO-2（Review Focus 3）: 記事の画像（.body img）は幅 100%・高さ自動（スマホの幅でも横にはみ出さず、図は本文の幅いっぱい）', { timeout: 5000 }, () => {
  const css = read('help/assets/help.css');
  assert.match(css, /^\.body img \{ width: 100%; height: auto; \}$/m);
  assert.doesNotMatch(css, /\.body img \{[^}]*max-width/, '幅の決まりが max-width のまま');
});

// HO-3（HO4）: 仕組みの図は手で描く白黒の箱と矢印（DADS の白黒・線の太さで強調）。図の中に文字を書かず、図の下の番号の説明と対にする
test('HO-3（HO4）: 仕組みの図（help/assets/diagrams/*.svg）は手で描く白黒の箱と矢印。文字（<text>）・script・外の参照が無く、色は黒・白・黄色・罫線の灰色だけ。番号の丸が 1 から順にあり、1枚 100KB まで。help/assets/diagrams/ には SVG だけ', { timeout: 5000 }, () => {
  const dir = path.join(ROOT, 'help', 'assets', 'diagrams');
  const files = fs.readdirSync(dir).sort();
  assert.ok(files.includes('overview-flow.svg'), '全体像の仕組みの図が無い');
  for (const f of files) {
    assert.match(f, /^[a-z0-9-]{1,60}\.svg$/, `${f}: 仕組みの図は SVG だけ`);
    const svg = read(`help/assets/diagrams/${f}`);
    assert.ok(Buffer.byteLength(svg) <= 100000, `${f}: 100KB を越える`);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+" width="\d+" height="\d+">/, `${f}: 頭の形`);
    assert.deepStrictEqual(svgProblems(svg), [], f);
    assert.ok(!/<image/.test(svg), `${f}: 仕組みの図に写真を入れない（写真は help/assets/shots/）`);
    const marks = (svg.match(/<g class="mark">/g) || []).length;
    // 2026-12-26（計画 docs/plans/2026-12-26-passkey-help.md）で意図して変えた: QR コード（*-qr.svg）は読み取る図なので、番号の丸を重ねない（中身は PK-1 が指紋で守る）
    if (/-qr\.svg$/.test(f)) { assert.strictEqual(marks, 0, `${f}: QR コードに丸を重ねない`); continue; }
    assert.ok(marks >= 2, `${f}: 番号の丸が無い`);
    // 番号の丸の数字は figureSvg と同じ線の数字で、1 から順
    const { DIGITS } = AS();
    const ds = [...svg.matchAll(/<g class="mark">.*?\sd="([^"]+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(ds, Array.from({ length: marks }, (_, i) => DIGITS[i + 1]), `${f}: 番号が 1 から順でない`);
  }
});

// HO-3（図の下の説明）: 写真の図と仕組みの図には、図の中に文字を書かない代わりに、図のすぐ下に印の数と同じ数の番号の説明（1. …）を置く
/** 記事の中の図（.svg の画像の行）ごとに { file, line, src, marks（図の番号の丸の数）, items（直後の番号のリストの項目の数） } */
function figuresIn(a) {
  const lines = a.text.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  lines.forEach((l, i) => {
    const m = /^!\[([^\]]+)\]\(assets\/((?:shots|photos|diagrams)\/[a-z0-9-]+\.svg)\)$/.exec(l);
    if (!m) return;
    const svg = read(`help/assets/${m[2]}`);
    // 2026-12-14 で意図して変えた: 2枚で1つの流れの図（Edge の写真の図）は、2枚目の番号が続きから（3 から）始まる。図の最初の丸の数字から始まりの番号を読む
    const { DIGITS } = AS();
    const d0 = (/<g class="mark">.*?\sd="([^"]+)"/.exec(svg) || [])[1];
    const first = Number(Object.keys(DIGITS).find((k) => DIGITS[k] === d0) || 1);
    let j = i + 1;
    while (j < lines.length && lines[j] === '') j++;
    // 図と番号のリストの間に、1段落（「太い枠の中が…」のような読み方の一言）までは置いてよい
    if (j < lines.length && !/^\d+\. /.test(lines[j]) && !/^[-#>|!`]/.test(lines[j])) { while (j < lines.length && lines[j] !== '') j++; while (j < lines.length && lines[j] === '') j++; }
    let items = 0;
    for (let k = j, n = first; k < lines.length && lines[k].startsWith(`${n}. `); k++, n++) items++;
    out.push({ file: a.file, line: i + 1, src: m[2], alt: m[1], marks: (svg.match(/<g class="mark">/g) || []).length, items, first });
  });
  return out;
}

test('HO-3（HO3・Review Focus 4）: 記事の図（写真の図と仕組みの図）のすぐ下に、図の番号の丸と同じ数の番号の説明（1. から）がある。代わりの文（alt）は空でない', { timeout: 5000 }, () => {
  let n = 0;
  for (const a of articles) {
    for (const f of figuresIn(a)) {
      n++;
      assert.ok(f.alt.trim().length >= 10, `${f.file}:${f.line} 代わりの文が短い`);
      if (/^diagrams\/[a-z0-9-]+-qr\.svg$/.test(f.src)) continue;   // QR コードには番号の丸が無い（下は登録の手順）
      assert.strictEqual(f.items, f.marks, `${f.file}:${f.line} ${f.src} の番号の丸は ${f.marks} 個、下の番号の説明は ${f.items} 個`);
    }
  }
  assert.ok(n >= 6, `図が少ない（${n}）`);
});

// HO-4（HO5・HO6）: 新しい記事「NaTsu の全体像」（start/overview）。はじめに のいちばん上と、ホームの「はじめての方へ」の先頭
test('HO-4（HO5）: start/overview は「はじめに」のいちばん上で、featured の先頭。題名は「NaTsu の全体像」', { timeout: 5000 }, () => {
  const start = site.categories.find((c) => c.id === 'start');
  assert.strictEqual(start.articles[0], 'overview', 'はじめに のいちばん上でない');
  assert.strictEqual(site.featured[0], 'start/overview', 'featured の先頭でない');
  assert.strictEqual(metaOf(articles.find((a) => a.ref === 'start/overview')).title, 'NaTsu の全体像');
});

test('HO-4: start/overview に、画面の地図と録音バー・1回の会議の流れ（録音の前のページ → 録音中 → 議事録）・仕組みの図・音声の行き先の表・保存の場所・Claude とのつながり・くわしい記事へのリンクがある（0.13.0 の画面: ［新しい議事録］は録音の前のページを開き、［文字起こしを始める］で始まる）', { timeout: 5000 }, () => {
  const t = read(fileOf('start/overview'));
  const srcs = figuresIn({ file: 'start/overview', text: t }).map((f) => f.src);
  assert.deepStrictEqual(srcs, ['shots/overview-map.svg', 'shots/bar.svg', 'shots/ready.svg', 'shots/live.svg', 'shots/minutes.svg', 'diagrams/overview-flow.svg']);
  for (const h of ['{#map}', '## 手順1. ', '## 手順2. ', '## 手順3. ', '{#data}', '{#storage}', '{#claude}', '{#more}']) assert.ok(t.includes(h), `見出し ${h} が無い`);
  for (const w of ['録音の前のページ', 'まだ録音しません', '［文字起こしを始める］', '［オフラインモードで始める］', '［■ 終了して作成］', '［オフラインモード］', '［AI 要約］',
    '太い矢印は音声', '細い矢印は文字', '音声も文字も保存しません', 'この PC の中にだけ保存', '守秘のためのボタンではありません', '［ヘルプ］']) assert.ok(t.includes(w), `「${w}」が無い`);
  for (const r of ['start/what-natsu-does', 'start/login', 'record/start-stop', 'record/pause', 'record/status-line', 'record/pc-only', 'start/claude-mcp']) assert.ok(t.includes(`](${r}.md`), `${r} へのリンクが無い`);
  assert.ok(!/［新しい議事録］ を押すと(?:録音|記録)が始ま/.test(t), '［新しい議事録］で録音が始まると読める（0.12.1 までの動き）');
});

// HO-5（HO1）: はじめに・会議を記録する の 7 本に画面の写真の図を足す（ほかの記事は、次にその記事を直すときに足す）
test('HO-5（HO1）: はじめに・会議を記録する の 7 本に、その記事の画面の写真の図がある（図の下の番号の説明は HO3 のテスト）。直した記事の updated は 2026-10-27 以降', { timeout: 5000 }, () => {
  const want = {
    'start/what-natsu-does': ['shots/minutes.svg'],
    'start/login': ['shots/login.svg', 'diagrams/passkey-qr.svg'],   // 2026-12-26（計画 docs/plans/2026-12-26-passkey-help.md）で意図して変えた: 登録の QR コードを足した
    'start/claude-mcp': ['shots/mcp.svg'],
    'record/start-stop': ['shots/ready.svg', 'shots/live.svg', 'shots/bar.svg'],
    'record/pause': ['shots/bar-paused.svg'],
    'record/status-line': ['shots/status.svg'],
    'record/pc-only': ['shots/offline.svg'],
  };
  for (const [ref, srcs] of Object.entries(want)) {
    const a = articles.find((x) => x.ref === ref);
    assert.deepStrictEqual(figuresIn(a).map((f) => f.src), srcs, `${ref} の図`);
    assert.ok(metaOf(a).updated >= '2026-10-27', `${ref}: updated を直していない`);
  }
  // 全体像の記事へのリンク（画面の全体はそちらで見る）
  assert.ok(read(fileOf('start/what-natsu-does')).includes('](start/overview.md)'), 'start/what-natsu-does から全体像へのリンクが無い');
});

// HO-7（HO8。計画の「HO-7」の節）: 古い「試験利用の手順（0.9.0）」を新しい記事「NaTsu のはじめかた」（start/getting-started）に置き換える。
// 古い住所 start/tester-guide は Teams のリンクのために残し、新しい記事へ導く短い移動の知らせにする（分類に載らない記事は置けないので、はじめに のいちばん下: R-HO1）
test('HO-7（HO8）: start/getting-started は「はじめに」の2番目（全体像の次）で、featured の2番目。featured に start/tester-guide は無く、start/tester-guide は「はじめに」のいちばん下（R-HO1）。題名は「NaTsu のはじめかた」。related は移動の知らせを指さない（R-HO3）', { timeout: 5000 }, () => {
  const start = site.categories.find((c) => c.id === 'start');
  assert.strictEqual(start.articles[1], 'getting-started', 'はじめに の2番目でない');
  assert.strictEqual(site.featured[1], 'start/getting-started', 'featured の2番目でない');
  assert.ok(!site.featured.includes('start/tester-guide'), 'featured に古い試験利用の手順が残っている');
  assert.strictEqual(start.articles[start.articles.length - 1], 'tester-guide', '移動の知らせが はじめに のいちばん下でない（R-HO1）');
  assert.strictEqual(metaOf(articles.find((a) => a.ref === 'start/getting-started')).title, 'NaTsu のはじめかた');
  for (const a of articles) assert.ok(!metaOf(a).related.includes('start/tester-guide'), `${a.ref}: related に移動の知らせ start/tester-guide`);
});

test('HO-7: start/getting-started に、用意するもの → 手順1〜4（インストール・ログイン・要約の準備・相手の声）→ 会議を記録する → 音声入力 → 知っておいてほしいこと → 困ったとき が順にあり、図は HO-1 の写真の図だけ。0.13.0 の動き（［＋ 新しい議事録］は録音の前のページを開く）で書き、参加者に了承を取る1文がある', { timeout: 5000 }, () => {
  const t = read(fileOf('start/getting-started'));
  const srcs = figuresIn({ file: 'start/getting-started', text: t }).map((f) => f.src);
  assert.deepStrictEqual(srcs, ['shots/login.svg', 'shots/claude.svg', 'shots/loop.svg', 'shots/start.svg', 'shots/live.svg', 'shots/bar.svg', 'shots/minutes.svg']);
  let at = -1;
  for (const h of ['{#prepare}', '## 手順1. ', '## 手順2. ', '## 手順3. ', '## 手順4. ', '{#record}', '{#dictation}', '{#notes}', '{#help}']) {
    const i = t.indexOf(h);
    assert.ok(i > at, `見出し ${h} が無いか、順が違う`);
    at = i;
  }
  for (const w of ['［設定］', '［アカウント］', '［ログイン］', '［要約］', '［Claude Code を入れる］', '［Claude Code にログイン］', '［Claude Code を確かめる］', '［録音］', '「録音されるスピーカー」', 'いつも録ります',   // 相手の声をいつも録る（計画 docs/plans/2026-12-24-sysaudio-on.md・D239）で意図して変えた: 前は「議事録で相手の声も録る」
    '［＋ 新しい議事録］', '録音の前のページ', 'まだ録音しません', '［文字起こしを始める］', '参加者に録音と文字起こしの了承を取ってください', '[[Alt+M]]', '［⏸ 一時停止］', '［■ 終了して作成］',
    // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 節 #dictation は Windows の音声入力の一言（[[Win+H]]）
    '［AI 要約］', '［メモ］', '［文字起こし］', '[[Win+H]]', '音声も文字も保存しません', 'この PC の中にだけ保存', '［ローカル AI］', '［更新して再起動］', '守秘のためのボタンではありません', '［ヘルプ］',
    'Teams の NaTsu のチャンネル', 'だいたいの時刻']) assert.ok(t.includes(w), `「${w}」が無い`);
  assert.ok(!/［(?:＋ )?新しい議事録］ ?(?:を押す|で)[^。]*(?:録音|記録)が始ま/.test(t), '［新しい議事録］で録音が始まると読める（0.12.1 までの動き）');
  assert.ok(!/NaTsu-\d+\.\d+\.\d+-setup\.exe/.test(t), 'インストーラーの名前に版の数がある（古くなる）');
  for (const r of ['start/overview', 'start/install-update', 'start/login', 'start/claude-code', 'record/start-stop', 'record/pc-only', 'dictation/dictation', 'trouble/banners']) assert.ok(t.includes(`](${r}.md`), `${r} へのリンクが無い`);
  assert.ok(read(fileOf('start/overview')).includes('](start/getting-started.md)'), '全体像の記事から はじめかた へのリンクが無い');
});

test('HO-7（HO8）: start/tester-guide は短い移動の知らせ。題名は「NaTsu のはじめかた（移動しました）」で、本文は start/getting-started へのリンクのある短い文だけ（見出し・図・手順・古い版の数が無い）', { timeout: 5000 }, () => {
  const file = fileOf('start/tester-guide');
  const t = read(file);
  const fm = parseFrontMatter(t, { file });
  assert.strictEqual(fm.meta.title, 'NaTsu のはじめかた（移動しました）');
  const body = fm.body.trim();
  assert.ok(body.includes('](start/getting-started.md)'), '新しい記事へのリンクが無い');
  const lines = body.split('\n').filter((l) => l.trim());
  assert.ok(lines.length >= 1 && lines.length <= 3, `移動の知らせが長い（${lines.length} 行）`);
  assert.ok(!/^(?:#|!\[|\d+\. |- |>)/m.test(body), '見出し・図・手順・箇条書き・囲みがある');
  assert.ok(!/0\.9\.0/.test(t), '古い版の数が残っている');
});

test('HO-7（R-HO5）: 設定の基準（settings-…）から作る写真は切り抜きがあり、左の列の下の版の字の所（1120×780 の [60, 705, 120, 30]）に掛からない', { timeout: 5000 }, () => {
  const VERSION_AT = [60, 705, 120, 30];
  const table = JSON.parse(read('help/shots-from-app.json'));
  const settings = table.shots.filter((s) => /\/settings-[a-z0-9-]+\.png$/.test(s.from));
  assert.ok(settings.length >= 4, `設定の写真が少ない（${settings.length}）`);
  const [vx, vy, vw, vh] = VERSION_AT;
  for (const s of settings) {
    assert.ok(Array.isArray(s.crop), `${s.name}: 切り抜きが無い（版の字が写る）`);
    const [x, y, w, h] = s.crop;
    assert.ok(!(x < vx + vw && vx < x + w && y < vy + vh && vy < y + h), `${s.name}: 切り抜き [${s.crop.join(', ')}] が版の字の所に掛かる`);
  }
});

// ---------------------------------------------------------------- 0.14.0 EK-7（計画 docs/plans/2026-10-26-140.md の Task EK-7・決めたこと 38・BQ24 (a)・R206）
// 文字の飾り・元に戻す・貼り付け・行の選び方・窓の中の近道・NaTsu の中の音声入力・口述の整え・メモの行。近道の表は src/shortcuts.js の SHORTCUTS と照らす
const { SHORTCUTS } = require('../src/shortcuts');
const EK7_REFS = ['summary/edit-summary', 'summary/summary-types', 'settings/hotkeys', 'dictation/dictation', 'admin/relay-limits'];
/** 見出しの {#id} から次の ## の見出しの前まで */
const ek7Sec = (t, id) => {
  const i = t.indexOf(`{#${id}}`);
  assert.ok(i >= 0, `{#${id}} の節が無い`);
  const j = t.indexOf('\n## ', i);
  return t.slice(i, j < 0 ? t.length : j);
};
/** 表の本文の行（頭の行と --- の行は除く）を [見出し（### の文。無ければ ''）, 左の列, 右の列] で */
const tableRows = (sec) => {
  const out = [];
  let head = '';
  for (const line of sec.split('\n')) {
    const h = /^### (.+)$/.exec(line);
    if (h) { head = h[1].replace(/ *\{#[^}]*\}$/, ''); continue; }
    const m = /^\| (.+?) \| (.+?) \|$/.exec(line);
    if (!m || /^-+$/.test(m[1]) || m[1] === 'キー') continue;
    out.push([head, m[1], m[2]]);
  }
  return out;
};
/** SHORTCUTS のキー（「・」で区切る）を記事の形（1つずつ [[…]]）に */
const keyCell = (keys) => keys.split('・').map((k) => `[[${k}]]`).join('・');
/** 記事のキーの欄・SHORTCUTS のキーを1つずつのキーにほどく（「Ctrl+Shift+0〜6」は 0 から 6 の1つずつ） */
const oneKeys = (cell) => cell.replace(/\[\[([^\]]+)\]\]/g, '$1').split('・').flatMap((k) => {
  const r = /^(.*?)(\d)〜(\d)$/.exec(k);
  if (!r) return [k];
  const out = [];
  for (let d = Number(r[2]); d <= Number(r[3]); d++) out.push(`${r[1]}${d}`);
  return out;
});

test('EK-7: 直した記事（要約を書き直す・会議の種類とメモの型・ホットキー・音声入力・中継の1日の上限）の ［…］ はアプリにある文字だけで、updated は 2026-11-02 から。pre は使わない。site.json の音声入力と要約の分類の説明に新しい働きがある', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  for (const ref of EK7_REFS) {
    const a = articles.find((x) => x.ref === ref);
    assert.ok(a, `${ref} の記事が無い`);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-02', `${ref}: updated を直した日にしていない`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
  }
  // 新しく書いた画面の言葉（アプリの文字にあることは上で見る）
  const es = read(fileOf('summary/edit-summary'));
  for (const w of ['［色 ▸］', '［リンクを付ける］', '［外す］', '［削除］', '［複製］', '［変換 ▸］']) assert.ok(es.includes(w), `summary/edit-summary に ${w} が無い`);
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: dictation/dictation は Win+H の案内に書き換え、分類「音声入力」の説明は「NaTsu の音声入力は 0.15.1 でなくなりました。…」（WQ4。ND-4 の照らし）
  assert.ok(!read(fileOf('dictation/dictation')).includes('［元の文をコピー］'), 'dictation/dictation に消えた ［元の文をコピー］ が残っている');
  const cat = (id) => site.categories.find((c) => c.id === id).description;
  assert.match(cat('dictation'), /Windows の音声入力/);
  assert.match(cat('summary'), /メモ/);
});

test('EK-7・U3（決めたこと 38）: settings/hotkeys の「NaTsu の窓の中だけで効くキー」の表は、効く所の見出しごとに SHORTCUTS と一字ずつ同じ（並びも）。表の下に音声入力のキーの一言と Ctrl+W の決まり（0.15.0 PH-5 で意図して変えた: Ctrl+Shift+N の行がある）', { timeout: 5000 }, () => {
  const t = read(fileOf('settings/hotkeys'));
  const sec = ek7Sec(t, 'in-app');
  const got = tableRows(sec);
  const want = SHORTCUTS.map((r) => [r.where, keyCell(r.keys), r.what]);
  assert.deepStrictEqual(got, want, '近道の表が SHORTCUTS と違う（src/shortcuts.js の表を写す）');
  assert.ok(/\[\[Ctrl\+Shift\+N\]\]/.test(sec), 'Ctrl+Shift+N の行が無い（0.15.0 PH-5・BQ7 (a)）');
  // 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: 表の下の一言は Windows の音声入力の案内（記事の節 #in-natsu は無くなった）
  assert.ok(sec.includes('Windows の音声入力（[[Win+H]]）を使います'), 'Windows の音声入力の一言が無い');
  assert.ok(sec.includes('](dictation/dictation.md)'), '案内の記事へのリンクが無い');
  for (const w of ['録音中のページは閉じられません（［■ 終了して作成］で止めます）', '窓は閉じません', '空のページ']) assert.ok(sec.includes(w), `Ctrl+W の決まりに「${w}」が無い`);
  // 照らしの形そのものが当たること（空振りしない）: 1行を消すと違う
  assert.notDeepStrictEqual(tableRows(sec.replace(/^\| \[\[Ctrl\+W\]\] \|.*\n/m, '')), want);
});

test('EK-7・U3: summary/edit-summary の近道の表のキーは、SHORTCUTS の「要約の行を直しているとき」のキーと同じ集まり。行の選び方の表は「要約の行を選んでいるとき」の行と一字ずつ同じ。Ctrl+Shift+N は無い', { timeout: 5000 }, () => {
  const t = read(fileOf('summary/edit-summary'));
  const keys = tableRows(ek7Sec(t, 'keys'));
  const got = [...new Set(keys.flatMap((r) => oneKeys(r[1])))].sort();
  const want = [...new Set(SHORTCUTS.filter((r) => r.where === '要約の行を直しているとき').flatMap((r) => oneKeys(r.keys)))].sort();
  assert.deepStrictEqual(got, want, '近道の表のキーが SHORTCUTS の要約の行のキーと違う');
  const sel = tableRows(ek7Sec(t, 'select')).map((r) => [r[1], r[2]]);
  assert.deepStrictEqual(sel, SHORTCUTS.filter((r) => r.where === '要約の行を選んでいるとき').map((r) => [keyCell(r.keys), r.what]), '行の選び方の表が SHORTCUTS と違う');
  assert.ok(!/Ctrl\+Shift\+N/.test(t), 'Ctrl+Shift+N がある');
});

test('EK-7（E6・E7・E8・E9）: summary/edit-summary に文字の飾り・元に戻す・貼り付け・行の選び方の節がある。元に戻すは NaTsu を終えると消え、［要約を再生成］は戻せない。Ctrl+Shift+V。前の版の「貼り付けは文字だけ」「Esc で ⠿ へ」は無い', { timeout: 5000 }, () => {
  const t = read(fileOf('summary/edit-summary'));
  const marks = ek7Sec(t, 'marks');
  for (const w of ['[[Ctrl+B]]', '[[Ctrl+I]]', '[[Ctrl+U]]', '[[Ctrl+Shift+S]]', '[[Ctrl+E]]', '[[Ctrl+K]]', '[[Ctrl+Shift+H]]', '`**文字**`', '`*文字*`', '`~文字~`', '［色 ▸］', '文字の色', '背景の色', '既定',
    '開けるのは https・http・mailto と NaTsu のリンクだけです', '［リンクを付ける］', '［外す］', '[[Ctrl]] を押しながら', '/赤', '［コピー］']) assert.ok(marks.includes(w), `飾りの節に「${w}」が無い`);   // 0.18.0 XN-6（計画 docs/plans/2026-11-18-180.md の AQ32 (a)・「意図して変えるテスト」）で意図して直した: 読みの「/あか」は当たらないので、名前の「/赤」
  const undo = ek7Sec(t, 'undo');
  for (const w of ['[[Ctrl+Z]]', '[[Ctrl+Shift+Z]]', '[[Ctrl+Y]]', 'NaTsu を終えると消えます', 'これ以上は戻せません', 'やり直せるものはありません', 'ほかの所で変わったので、元に戻せませんでした', '100', '2 秒', 'ページごと', 'メモ']) {
    assert.ok(undo.includes(w), `元に戻すの節に「${w}」が無い`);
  }
  assert.ok(undo.split('\n').some((l) => l.includes('［要約を再生成］') && l.includes('元に戻せません')), '［要約を再生成］は元に戻せないことが無い（BQ2 (a)）');
  assert.ok(ek7Sec(t, 'regenerate').includes('元に戻せません'), '作り直しの節に「元に戻せません」が無い');
  const paste = ek7Sec(t, 'paste');
  for (const w of ['[[Ctrl+Shift+V]]', 'Word', 'Markdown', '貼り付けが大きすぎます（2,000 行・1MB まで）。分けて貼ってください。', '[[Ctrl+Z]] の1回', '色', 'URL']) assert.ok(paste.includes(w), `貼り付けの節に「${w}」が無い`);
  const sel = ek7Sec(t, 'select');
  for (const w of ['[[Esc]]', '[[Shift+↑]]', '[[Shift]] を押しながらクリック', '[[Alt+Shift]] を押しながらクリック', '余白', '[[Ctrl+A]]']) assert.ok(sel.includes(w), `行の選び方の節に「${w}」が無い`);
  assert.ok(!t.includes('文字だけが入ります（飾りや表は入りません）'), '前の版の「貼り付けは文字だけ」が残っている');
  assert.ok(!t.includes('メモと文字起こしの直し方は今までどおりです'), '前の版の「メモの直し方は今までどおり」が残っている');
  assert.ok(!t.includes('行の中で [[Esc]] を押すと、左の ⠿ に移ります'), '前の版の「Esc で ⠿ へ」が残っている（0.14.0 は行を選ぶ）');
});

test('EK-7（BQ11・BQ22・BQ23・BQ25・BQ29）: メモの欄も行の欄だと書く。今までのメモは「■」の行だけ見出しになり、開いただけでは変わらない。Claude に渡る文と［コピー］は今と同じ形。元に戻すは要約と別', { timeout: 5000 }, () => {
  const t = read(fileOf('summary/edit-summary'));
  const memo = ek7Sec(t, 'memo');
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: メモを渡す先は「AI に渡すメモ」（要約の AI と AI のアプリ）。前の「Claude に渡る文」の意図（1文字も変わらない）は同じ
  for (const w of ['［メモ］', '「■ 」', '見出し', '開いただけでは', '［コピー］', 'AI に渡る文は1文字も変わりません', '書いた順', '別々']) assert.ok(memo.includes(w), `メモの節に「${w}」が無い`);
  const st = read(fileOf('summary/summary-types'));
  assert.ok(st.includes('](summary/edit-summary.md#memo)'), 'summary/summary-types からメモの行の節へのリンクが無い');
  assert.ok(!st.includes('選んだ型の見出し（「■ 課題・要望（N）」など）がメモに入ります'), '前の版の「■ の文がメモに入る」が残っている（0.14.0 は見出しの行）');
});

// 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の「意図して変えるテスト」・D114）で意図して変えた: dictation/dictation の「NaTsu の中で音声入力する」（#in-natsu）と「口述を整える」（#tidy）の節の2つのテスト（0.14.0 EK-7）を消した。
// U4・D108〜D111 を取りやめ（D114）、記事を Win+H の案内に書き換えたので、節そのものが無い（案内の記事は ND-4 の照らしが見る）

test('EK-7（DQ-2・BQ20 (a)・R50）: admin/relay-limits に整えの1日の回数（1人 2,000 回・全員 50,000 回）と秘密の欄（relay/config.mjs の名前と既定）がある', { timeout: 5000 }, () => {
  const cfg = read('relay/config.mjs');
  for (const [env, key, n] of [['DAILY_USER_TIDY', 'dailyUserTidy', 2000], ['DAILY_ALL_TIDY', 'dailyAllTidy', 50000]]) {
    assert.ok(cfg.includes(`e.${env}`), `relay/config.mjs に ${env} が無い（このテストの前提が崩れた）`);
    assert.match(cfg, new RegExp(`^  ${key}: ${n},`, 'm'), `relay/config.mjs の ${key} の既定が ${n} でない（このテストの前提が崩れた）`);
  }
  const t = read(fileOf('admin/relay-limits'));
  for (const w of ['2,000 回', '50,000 回', '`DAILY_USER_TIDY`', '`DAILY_ALL_TIDY`', '`2000`', '`50000`', '口述']) assert.ok(t.includes(w), `admin/relay-limits に「${w}」が無い`);
});

test('EK-7: 記事に Aqua Voice・Typeless の名前が無く、直した記事に Notion の名前も無い（ほかのアプリの説明の文を写さない）', { timeout: 5000 }, () => {
  for (const a of articles) assert.ok(!/aqua\s*voice|typeless/i.test(a.text), `${a.ref}: ほかの製品の名前がある`);
  for (const ref of EK7_REFS) assert.ok(!/notion/i.test(read(fileOf(ref))), `${ref}: Notion の名前がある`);
});

// ---------------------------------------------------------------- 0.15.0 PH-8（計画 docs/plans/2026-11-03-150.md の Task PH-8・決めたこと 1〜38・BQ4・BQ6・BQ8 (a)・RF60）
// ページの中のページ・白紙のページ・サイドバーの木・引っ張る・［移動先…］・パンくず・Ctrl+Shift+N・子ごとのゴミ箱と［ゴミ箱］から戻す・検索と Claude の場所の行
const PH8_REFS = ['find/page-tree', 'find/delete-and-backups', 'find/search', 'start/overview', 'settings/hotkeys', 'start/claude-mcp'];
test('PH-8: 直した記事の ［…］ はアプリにある文字だけで、updated は 2026-11-04 から。pre は使わない。site.json の find に page-tree があり、説明に新しい働きがある', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  for (const ref of PH8_REFS) {
    const a = articles.find((x) => x.ref === ref);
    assert.ok(a, `${ref} の記事が無い`);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-04', `${ref}: updated を直した日にしていない`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
  }
  const find = site.categories.find((c) => c.id === 'find');
  assert.ok(find.articles.includes('page-tree'), 'site.json の find に page-tree が無い');
  for (const w of ['ページの中のページ', 'ゴミ箱']) assert.ok(find.description.includes(w), `find の説明に「${w}」が無い`);
  // 新しく書いた画面の言葉（アプリの文字にあることは上で見る）
  const pt = read(fileOf('find/page-tree'));
  // 0.17.0 IV-1（計画 docs/plans/2026-11-13-170.md の画面の文「新しいページ」の項目: 頭の絵文字を外した）で意図して変えた（R11）
  for (const w of ['［白紙のページ］', '［議事録（録音の前のページ）］', '［移動先…］', '［いちばん上へ］', '［中にページを作る］', '［新しいタブで開く］', '［＋］', '/ページ', '[[Ctrl+Shift+N]]', '[[Ctrl+Shift+U]]', '[[Shift+F10]]', 'このページの中のページ', '無題のページ']) {
    assert.ok(pt.includes(w), `find/page-tree に ${w} が無い`);
  }
  for (const w of ['［ゴミ箱］', '［戻す］']) assert.ok(read(fileOf('find/delete-and-backups')).includes(w), `find/delete-and-backups に ${w} が無い`);
});

test('PH-8: 近道の表は SHORTCUTS と同じで、Ctrl+Shift+N・Ctrl+Shift+U の行がある（表そのものは EK-7・U3 のテストが一字ずつ照らす）', { timeout: 5000 }, () => {
  const sec = ek7Sec(read(fileOf('settings/hotkeys')), 'in-app');
  for (const k of ['Ctrl+Shift+N', 'Ctrl+Shift+U']) {
    const row = SHORTCUTS.find((r) => r.keys === k);
    assert.ok(row, `SHORTCUTS に ${k} が無い（このテストの前提が崩れた）`);
    assert.ok(tableRows(sec).some((r) => r[1] === `[[${k}]]` && r[2] === row.what), `${k} の行が SHORTCUTS と違う`);
  }
});

test('PH-8・BQ4・BQ6・RF60: 「録音中のページは動かせません」「新しい議事録はいちばん上にできます」「一緒に消した中のページも戻ります」「ゴミ箱のページは Claude に出ません」の字がある。「戻す画面はありません」は無い', { timeout: 5000 }, () => {
  const pt = read(fileOf('find/page-tree'));
  const del = read(fileOf('find/delete-and-backups'));
  // 0.17.0 IH-1 で意図して変えた: 新しい議事録は「議事録」データベースに入る（決めたこと 56 が BQ4 を替えた。画面の文「ヘルプ（第3部。IH-1）」の字）
  for (const w of ['録音中のページは動かせません', '録音した議事録は、サイドバーのいちばん上の「議事録」データベースに入ります。']) assert.ok(pt.includes(w), `find/page-tree に「${w}」が無い`);
  assert.ok(!pt.includes('新しい議事録はいちばん上にできます'), 'find/page-tree に前の置き場の文が残る');
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: ゴミ箱のページの字は画面の注（字の点検 M6）と同じ「AI（Claude や ChatGPT）には出ません」
  for (const w of ['一緒に消した中のページも戻ります', 'ゴミ箱のページは、AI（Claude や ChatGPT）には出ません']) assert.ok(del.includes(w), `find/delete-and-backups に「${w}」が無い`);
  assert.ok(read(fileOf('start/claude-mcp')).includes('ゴミ箱のページは、AI（Claude や ChatGPT）には出ません'), 'start/claude-mcp に「ゴミ箱のページは、AI（Claude や ChatGPT）には出ません」が無い');
  for (const f of ['find/delete-and-backups', 'start/claude-mcp']) assert.ok(!read(fileOf(f)).includes('ゴミ箱のページは Claude に出ません'), `${f} に前の字が残っている`);
  assert.ok(!del.includes('戻す画面はありません'), '前の版の「戻す画面はありません」が残っている');
  // 検索の場所の行と、白紙のページも Claude から読めること（BQ8 (a)）
  assert.ok(read(fileOf('find/search')).includes('場所: '), 'find/search に場所の行が無い');
  assert.ok(read(fileOf('find/search')).includes('（白紙のページ）'), 'find/search に白紙のページの ToDo の印が無い');
  assert.ok(read(fileOf('start/claude-mcp')).includes('白紙のページ'), 'start/claude-mcp に白紙のページが無い');
  assert.ok(read(fileOf('start/overview')).includes('［ゴミ箱］'), 'start/overview に［ゴミ箱］が無い');
});

test('PH-8: 直した記事に Notion の名前が無い（ほかのアプリの名前と説明の文を写さない）', { timeout: 5000 }, () => {
  for (const ref of PH8_REFS) assert.ok(!/notion/i.test(read(fileOf(ref))), `${ref}: Notion の名前がある`);
});

// ---------------------------------------------------------------- 0.15.0 PH-8 直し（2026-11-04 の e235d8b..831ce7c の点検 rv31。計画の R69）
// PH-8 の記事が「…」で写した画面の文（確かめの文・知らせ・手引き・見出し）は、記事にその形であり、アプリのその文を作るコードの字（文字列の書き方のまま）にもある。
// PL-1・PH-8 直し 2（rv32。計画の R72）で意図して直した: 前は src/ の全部の文字（注を含む）に切れ端があるかを見ていたので、短い文（「戻しました」「## 本文」）は
// 注やほかの文に残った古い字で通ってしまった。今は文ごとに、作る所のファイルと、そこの文字列を決めて照らす。
// PL-2 直し（rv33 M3・計画の R75）で意図して直した: R72 は文字列の前後のコード（定数の名前・三項・呼ぶ所）まで照らしていたので、名前を替える・引用符を
// 替えるだけで赤になった。今は文字列そのものだけを照らす: q は引用符（' " ` のどれでも）で閉じた文字列（前後の字がちょうど引用符）・t は ` で閉じた
// 文字列の中身（${…} を含むそのまま）・h は id の要素の中の字
const PH8_QUOTES = [
  ['find/page-tree', 'ここに書く（/ で行の型を選べます）', [['src/renderer/app.html', 'q', 'ここに書く（/ で行の型を選べます）']]],
  ['find/page-tree', '無題のページ', [['src/renderer/app.html', 'q', '無題のページ']]],
  ['find/page-tree', '新しいページ', [['src/renderer/app.html', 'h', 'newPopHead', '新しいページ']]],
  ['find/page-tree', '録音中です', [['src/renderer/app.html', 'q', '録音中です']]],
  ['find/page-tree', 'ページ … 件をゴミ箱に入れました（Ctrl+Z で戻せます）', [['src/renderer/app.html', 't', 'ページ ${n} 件をゴミ箱に入れました（Ctrl+Z で戻せます）']]],
  ['find/page-tree', 'ページの行は複製できません', [['src/renderer/app.html', 'q', 'ページの行は複製できません']]],
  ['find/page-tree', 'このページの中のページ', [['src/renderer/app.html', 'q', 'このページの中のページ']]],
  ['find/delete-and-backups', 'この議事録を削除します。よろしいですか？', [['src/renderer/app.html', 'q', 'この議事録を削除します。よろしいですか？']]],
  ['find/delete-and-backups', 'このページをゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）', [['src/renderer/app.html', 'q', 'このページをゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）']]],
  ['find/delete-and-backups', 'このページと中のページ … 件をゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）', [['src/renderer/app.html', 't', 'このページと中のページ ${n} 件をゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）']]],
  ['find/delete-and-backups', '戻しました', [['src/renderer/app.html', 'q', '戻しました']]],
  ['find/delete-and-backups', 'このページの中のページ', [['src/renderer/app.html', 'q', 'このページの中のページ']]],
  ['find/search', '場所: 親 / 子 ・ ', [['src/renderer/app.html', 't', '場所: ${place} ・ ${s1.textContent}']]],
  ['find/search', '（白紙のページ）題名', [['src/renderer/app.html', 't', '（白紙のページ）${oneLine(x.pageTitle) || blankUntitled()}']]],
  ['start/claude-mcp', '（白紙のページ）題名', [['src/mcp/tools.js', 't', '（${F.BLANK_LABEL}）${F.titleLine({ title: a.pageTitle, kind: a.kind })}'], ['src/mcp/format.js', 'q', '白紙のページ']]],
  ['start/claude-mcp', '場所: 親 / 子', [['src/mcp/format.js', 't', '- 場所: ${place}']]],
  ['start/claude-mcp', '## 本文', [['src/mcp/format.js', 'q', '## 本文']]],
];
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 文字列そのものがコードにあるか（q: 引用符で閉じた文字列・t: ` の文字列・h: id の要素の字）
function hasLiteral(code, kind, a, b) {
  if (kind === 'q') return new RegExp(`(['"\`])${reEsc(a)}\\1`).test(code);
  if (kind === 't') return code.includes(`\`${a}\``);
  if (kind === 'h') return new RegExp(`\\bid="${reEsc(a)}"[^>]*>${reEsc(b)}<`).test(code);
  throw new Error(`知らない形 ${kind}`);
}
test('PH-8 直し（rv31）・PL-1・PH-8 直し 2（rv32）・PL-2 直し（rv33）: PH-8 の記事が「…」で写した画面の文は、記事にその形であり、その文を作るコードの文字列にもある（確かめの文・知らせを直すと記事も直す。名前や引用符を替えても赤にしない）', { timeout: 5000 }, () => {
  const src = new Map();
  const code = (f) => { if (!src.has(f)) src.set(f, read(f)); return src.get(f); };
  for (const [ref, quote, lits] of PH8_QUOTES) {
    assert.ok(read(fileOf(ref)).includes(`「${quote}」`), `${ref} に「${quote}」が無い`);
    for (const [f, kind, a, b] of lits) assert.ok(hasLiteral(code(f), kind, a, b), `${ref} の「${quote}」を作る文字列が ${f} に無い（画面の文を変えたら記事も直す）: ${a}`);
  }
  // 照らし方そのもの: 文字列の中の切れ端・注の字・閉じていない字では通らず、引用符の違いと前後の名前では落ちない
  assert.deepStrictEqual(['const A = "戻しました";', "x = '戻しました' + y", 'toast(`戻しました`)'].map((c) => hasLiteral(c, 'q', '戻しました')), [true, true, true]);
  assert.deepStrictEqual(["'既定に戻しました'", '// 戻しました', "'戻しました。'", "'戻しました\""].map((c) => hasLiteral(c, 'q', '戻しました')), [false, false, false, false]);
  assert.strictEqual(hasLiteral('toast(`ページ ${n} 件`)', 't', 'ページ ${n} 件'), true);
  assert.strictEqual(hasLiteral("'ページ ${n} 件'", 't', 'ページ ${n} 件'), false);
  // 白紙のページの2行目は日付だけ（R66）
  assert.ok(read(fileOf('find/search')).includes('白紙のページでは日付だけです'), 'find/search に白紙のページの2行目が日付だけなことが無い');
});

// ---------------------------------------------------------------- 0.15.0 PL-3（計画の Task PL-3・決めたこと 35〜42）: ページのアイコンと見た目の記事
test('PL-3: 記事 find/page-look の ［…］ はアプリにある文字だけで、updated は 2026-11-04 から。pre は使わない。site.json の find にあり、アイコンの選び・いつも全幅の1行・録音中の節がある', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  const a = articles.find((x) => x.ref === 'find/page-look');
  assert.ok(a, 'find/page-look の記事が無い');
  assert.deepStrictEqual(L.missingLabels(a.text, app), [], 'アプリに無い ［…］');
  assert.ok(metaOf(a).updated >= '2026-11-04');
  assert.ok(!/<pre|```/.test(a.text), 'pre の要素を使った');
  assert.ok(site.categories.find((c) => c.id === 'find').articles.includes('page-look'));
  for (const w of ['［アイコンと色をリセット］', '［最近使ったもの］', '{#icon}', '{#type}', '{#emoji}', '{#live}', 'ページはいつも窓の幅いっぱいに出ます', '[[Esc]]', 'AI のアプリ（MCP）から読む答えには出ません',   // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた
    '録音中の会議のページでは、アイコンは変えられません']) {   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の選びを消した
    assert.ok(a.text.includes(w), `find/page-look に「${w}」が無い`);
  }
  for (const w of ['［全幅］', '［小さい文字］', '［書体', '{#look}']) assert.ok(!a.text.includes(w), `find/page-look に消した「${w}」が残っている`);
  assert.ok(!/notion/i.test(a.text), 'Notion の名前がある');
  // アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: 絵文字は選べなくなったので、分類・色・会議の種類の表をコードの表と照らす
  const P = require('../src/pageIcons');
  const { TYPES } = require('../src/meetingType');
  assert.ok(a.text.includes(`分類ごとの並び（${P.ICON_CATS.map((c) => c.label).join('・')}）`), '分類の並びが表と違う');
  assert.ok(a.text.includes(`色は ${P.ICON_COLORS.map((c) => c.label).join('・')} の ${P.ICON_COLORS.length} です`), '色の並びが表と違う');
  const rows = [...a.text.matchAll(/^\| ([^|]+) \| [^|]+（([^（）]+)） \|$/gm)].map((m) => [m[1], m[2]]);
  const colorOf = (v) => P.ICON_COLORS.find((c) => c.key === v.split(':')[2]).label;
  assert.deepStrictEqual(new Map(rows), new Map(Object.entries(P.TYPE_ICON).filter(([k]) => k !== 'auto').map(([k, v]) => [TYPES[k].short || TYPES[k].label, colorOf(v)])), '会議の種類の表が TYPE_ICON と違う');
  for (const w of ['［外す］', '［絵文字］', 'デジタル庁', 'Material Symbols']) assert.ok(!a.text.includes(w), `find/page-look に前の「${w}」が残っている`);
});

// ---------------------------------------------------------------- 0.15.0 Task G（計画の Task G・R78）: README の「画面の使い方」・設計書の D の行と H1・H5・U3・notion-behavior の答え
test('0.15.0 Task G: README の「画面の使い方」にページの階層・新しいページ・ゴミ箱・アイコンと見た目の項目、近道に Ctrl+Shift+N・U。設計書に D115〜D123 と H1・H5・U3 の書き添え、notion-behavior の X-02・Q-16・Q-21 に答え', { timeout: 5000 }, () => {
  const readme = read('README.md');
  const use = readme.slice(readme.indexOf('### 画面の使い方'), readme.indexOf('\n### 音声入力'));
  for (const w of ['**ページの中のページ・白紙のページ（0.15.0 から）:**', '**新しいページ（0.15.0 から）:**', '**ゴミ箱（0.15.0 から）:**', '**ページのアイコン（0.15.0 から）:**',
    '［中にページを作る］', '［移動先…］', '`/ページ`', '「このページの中のページ」', '［白紙のページ］', '［議事録（録音の前のページ）］',   // 0.17.0 IH-1（rv58 軽い 6）で意図して変えた: 項目の頭の絵文字を外した（画面の文「新しいページ」の項目）
    '［ゴミ箱］', '［戻す］', '［アイコンと色をリセット］']) {   // アイコンの色（D243）で意図して変えた: README のアイコンの行は、探す・色・リセットだけに縮めた   // 0.22.3 FW（計画 docs/plans/2026-12-22-fullwidth.md）で意図して変えた: 見た目の選びを消した   // 0.17.0 Task G の後半（2026-11-17 の持ち主の答え 3・R104）で意図して変えた: ［🗑️ ゴミ箱］の印は線のアイコンになったので字だけ
    assert.ok(use.includes(w), `README の「画面の使い方」に「${w}」が無い`);
  }
  const app = read('src/renderer/app.html');
  for (const m of use.slice(use.indexOf('**ページの中のページ')).matchAll(/［([^］]+)］/g)) {
    const n = m[1].replace(/^[^\p{L}\p{N}]+\s*/u, '');
    assert.ok(app.includes(n), `README の［${m[1]}］がアプリに無い`);
  }
  const keys = readme.slice(readme.indexOf('### ホットキー'), readme.indexOf('\n## ', readme.indexOf('### ホットキー')));
  for (const k of ['`Ctrl+Shift+N`', '`Ctrl+Shift+U`']) assert.ok(keys.includes(k), `README のホットキーに ${k} が無い`);
  assert.ok(readme.includes('**白紙のページと中のページ（0.15.0 から）:**'), 'README の MCP の節に白紙のページが無い');
  const d = read('docs/plans/natsu-design.md');
  for (let n = 115; n <= 123; n++) assert.ok(new RegExp(`^\\| D${n} \\| \\*\\*`, 'm').test(d), `設計書に D${n} の行が無い`);
  // 0.16.0（計画 docs/plans/2026-11-04-160.md の「取り込みで確かめ直したこと（2026-11-07）」）で意図して直した: 前は設計書のどこにも D113・D114 の行が
  // 無いことを見ていた。0.15.0 を出した main を lane/160 に取り込むと、D113（0.16.0 の版の並び）の行がその道の節から入るので、0.15.0 の節
  // （D115〜D123）の中に D113・D114 が無いことを見る（意図「0.15.0 はほかの道の番号を使わない」は残す）
  // 0.15.1 Task G（計画の R55）で意図して直した: 前は設計書のどこにも D113・D114 の行が無いことを見ていた。0.15.1 の Task G で D114（音声入力を
  // なくす）の行がその道の節に入るので、0.15.0 の節（D115〜D123）の中に D113・D114 が無いことを見る（意図「0.15.0 はほかの道の番号を使わない」は残す）
  const at150 = d.indexOf('## 利用者が決めたこと（ページの階層・白紙のページ');
  const s150 = d.slice(at150, d.indexOf('\n## ', at150 + 5));
  assert.ok(at150 > 0 && s150.includes('| D115 |') && !/^\| D11[34] \|/m.test(s150), '設計書の 0.15.0 の節に D113・D114 の行がある（ほかの道で使う番号）');
  for (const [h, w] of [['H1', 'D117'], ['H5', 'D120'], ['U3', 'D121']]) {
    const row = d.split('\n').find((l) => l.startsWith(`| ${h} |`));
    assert.ok(row && row.includes(`0.15.0 で改めた: ${w}`), `設計書の ${h} に ${w} の書き添えが無い`);
  }
  assert.ok(d.includes('| 0.15.0（ページの階層とページのアイコン・見た目: `docs/plans/2026-11-03-150.md`'), '設計書の版の表の 0.15.0 の欄が前のまま');
  const nb = read('docs/plans/notion-behavior.md');
  for (const id of ['X-02', 'Q-16', 'Q-21']) {
    const row = nb.split('\n').find((l) => l.startsWith(`| ${id} |`));
    assert.ok(row && row.includes('（2026-11-03 の 0.15.0 の'), `notion-behavior の ${id} に答えが無い`);
  }
});

// ---------------------------------------------------------------- 0.15.1 Task G の前半（計画の Task G・「設計書の直し」・R55）: 設計書の D114・D124〜D126 と取り下げの印・notion-behavior
test('0.15.1 Task G: 設計書に D114・D124・D125・D126 の行（計画の「設計書の直し」の字のまま。D126 の確かめた所は緑の engine-smoke の run）・版の表の直しの版 0.15.1・U4 ほかの取り下げの印・やらないこと、notion-behavior の N-03〜N-10・Q-16・Q-24 にプライベートの分', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-04-151.md').split('\n');
  const pl = (head) => { const xs = plan.filter((l) => l.startsWith(head)); assert.equal(xs.length, 1, `計画に「${head}」の行が1つでない`); return xs[0]; };
  const row = (k) => { const xs = d.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.equal(xs.length, 1, `設計書に ${k} の行が1つでない`); return xs[0]; };
  const decOf = (l) => l.slice(l.indexOf(':** 「') + 5, l.indexOf('」 | 設計書での形「'));
  // 決めたことの字は計画の「設計書の直し」のまま（D126 は日付の「〜」を「〜11-10」に閉じた）
  assert.ok(row('D114').startsWith(`| D114 | ${decOf(pl('- **新しい節「利用者が決めたこと（音声入力をなくす。2026-11-04）」と D114 の行:**'))} | U4・D108〜D111・C6・OF5 を取り下げた。`), 'D114 の行が計画の字と違う');
  assert.ok(row('D124').startsWith(`| D124 | ${decOf(pl('- **（第4版・第5版）D124 の行:**'))} | 見出し「議事録」は「プライベート」`), 'D124 の行が計画の字と違う');
  const l125 = pl('- **（第5版）D125 の行:**');
  assert.ok(row('D125').startsWith(`| D125 | ${l125.slice(l125.indexOf(':** 「') + 5, l125.indexOf('」。あわせて'))} | `), 'D125 の行が計画の字と違う');
  const dec126 = decOf(pl('- **（第6版・第7版・第9版）D126 の行')).replace(/2026-11-09〜）$/, '2026-11-09〜11-10）');
  const r126 = row('D126');
  assert.ok(r126.startsWith(`| D126 | ${dec126} | 取り込む文字起こしのエンジンは、whisper.cpp v1.9.5 を Vulkan 付きで`), 'D126 の行が計画の字と違う');
  // 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G「D126・D207 に書き添え」）で意図して変えた: 終わりに 0.22.3 の書き添え（太字の括弧1つ）を許す
  assert.ok(/engine-smoke の run \d{11}）。本物の GPU では出す前に確かめていない（VQ8）(?: \*\*（2026-12-13。0\.22\.3 の書き添え: [^|]*）\*\*)? \|$/.test(r126) && !r126.includes('<番号>'), 'D126 の確かめた所に engine-smoke の run の番号が無い');
  // 節の見出しと、版の表
  for (const h of ['## 利用者が決めたこと（音声入力をなくす。2026-11-04）', '## 利用者が決めたこと（PC の中の文字起こしを GPU 版に。2026-11-09）']) assert.ok(d.includes(`\n${h}\n`), `設計書に節「${h}」が無い`);
  assert.ok(d.includes('直しの版 0.15.1: 音声入力をなくす（D114: `docs/plans/2026-11-04-151.md`）・サイドバーの「プライベート」とライブラリ・行のメニューと名前を変える（D124・D125）・PC の中の文字起こしを GPU 版に（D126）） |'), '版の表の 0.15.0 の欄に直しの版 0.15.1 が無い');
  assert.ok(d.includes('\n（2026-11-04: 持ち主が音声入力をなくすと決めた（D114）。0.15.1 の直しの版で、1.0.0 の中身から音声入力を外した）\n'), '版の表の下の注が無い');
  // 取り下げの印（行は消さない）
  assert.ok(row('U4').includes('**（2026-11-04 の 0.15.1 で取りやめた: D114）**'), 'U4 に取りやめの印が無い');
  for (const k of ['C6', 'OF5', 'D108', 'D109', 'D110', 'D111']) assert.ok(row(k).includes('**取り下げ（2026-11-04・D114）**'), `${k} に取り下げの印が無い`);
  assert.ok(row('D110').includes('中継の整えの口は 2026-11-03 に上げた（P6）。0.15.1 からアプリは呼ばず、中継は変えない（WQ6）'), 'D110 に中継の添え書きが無い');
  for (const k of ['N2', 'N3', 'N5', 'RP7', 'RF21', 'RF9', 'SP2']) assert.ok(row(k).includes('0.15.1 で音声入力の分を取り下げ: D114'), `${k} に音声入力の分の取り下げが無い`);
  for (const k of ['RF9', 'SP2']) assert.ok(row(k).includes('0.15.1 から Esc はどの時も全体のホットキーにしない'), `${k} に Esc の添え書きが無い`);
  for (const k of ['RL16', 'RF41']) assert.ok(row(k).includes('（会議・音声入力。0.15.1 から会議だけ: D114）'), `${k} に会議だけの添え書きが無い`);
  for (const k of ['D21', 'OF1', '1d2']) assert.ok(row(k).includes('会議と音声入力（0.15.1 から会議だけ: D114）'), `${k} に会議だけの添え書きが無い`);
  for (const k of ['JS5', '`history.json`']) assert.ok(row(k).includes('0.15.1 から') && row(k).includes('ファイルは残す: D114'), `${k} に history.json の添え書きが無い`);
  assert.ok(row('JS6').includes('（0.15.1 で 30。'), 'JS6 にキーの数の添え書きが無い');
  assert.ok(d.includes('NaTsu の中の音声入力・口述（Windows の音声入力で代わる: D114）。'), 'やらないことに音声入力が無い');
  // D124・D125・D126 の書き添え
  assert.ok(row('L1').includes('2026-11-06 の D124・D125 で') && row('T2').includes('0.15.1 の D124・D125 で先にある') && row('TP3').includes('予定どおり 0.17.0 で入れる（おすすめ）'), 'L1・T2・TP3 の書き添えが無い');
  assert.ok(row('R7').includes('2026-11-09 の D126 で') && row('R7').includes('第0b回の計画の RF4 の照らし'), 'R7 の書き添えが無い');
  assert.ok(!row('RF4').includes('D126'), '設計書の RF4（スリープと復帰）に D126 の書き添えがある（計画の RF4 は第0b回の計画の RF4）');
  assert.ok(d.includes('- **自分たちで作ったエンジン（2026-11-09 の D126）:** 自分たちで作ったエンジン（GPU 版）は、手で押すワークフローが作った先行版の資産をピンで固定して配り、置き換えない。'), '試し方と配り方に自分たちで作ったエンジンの1行が無い');
  // notion-behavior
  const nb = read('docs/plans/notion-behavior.md');
  const nrow = (k) => nb.split('\n').find((l) => l.startsWith(`| ${k} |`)) || '';
  for (const k of ['N-03', 'N-04', 'N-05', 'N-06', 'N-09', 'N-10']) assert.ok(nrow(k).includes('0.15.1（D124・D125）'), `notion-behavior の ${k} にプライベートの分が無い`);
  assert.ok(!nrow('N-14').includes('0.15.1') && nrow('N-05').includes('セクションの上下の移動は 17 のまま'), 'N-05 の上下の移動・N-14 は 17 のまま');
  assert.ok(nrow('Q-16').includes('NaTsu は 0.15.1 で、リンクを写す・名前を変える・移動先・中にページを作る・新しいタブで開く・削除・最終更新にした（D124）'), 'notion-behavior の Q-16 に 0.15.1 の形が無い');
  assert.ok(nrow('Q-24').includes('出典 SB の頁に、見出しの横の矢印の印'), 'notion-behavior に見出しの矢印の印の Q が無い');
});

// ---------------------------------------------------------------- 0.15.0 最後の点検の直し（R80・2026-11-06 の a3f0925..707ad1e の点検）: 前の版で消した議事録もゴミ箱に並ぶ
test('R80: find/delete-and-backups と find/page-tree に、0.15.0 より前の版で消した議事録も［ゴミ箱］に並び戻せること、ゴミ箱を空にできないことがある', { timeout: 5000 }, () => {
  const del = articles.find((x) => x.ref === 'find/delete-and-backups');
  const restore = del.text.slice(del.text.indexOf('## ゴミ箱から戻す {#restore}'), del.text.indexOf('\n## ', del.text.indexOf('## ゴミ箱から戻す {#restore}') + 3));
  for (const w of ['0.15.0 より前の版で消した議事録も、［ゴミ箱］ に並びます', '200 まで', '［戻す］ で戻せます', 'ゴミ箱を空にすることはできません']) {
    assert.ok(restore.includes(w), `find/delete-and-backups の「ゴミ箱から戻す」に「${w}」が無い`);
  }
  assert.ok(metaOf(del).updated >= '2026-11-06');
  const tree = articles.find((x) => x.ref === 'find/page-tree');
  assert.ok(tree.text.includes('0.15.0 より前の版で消した議事録も ［ゴミ箱］ に並び、戻せます（[ゴミ箱から戻す](find/delete-and-backups.md#restore)）'), 'find/page-tree に前の版で消した議事録のことが無い');
  const app = L.appLabelText(ROOT);
  for (const a of [del, tree]) assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${a.ref}: アプリに無い ［…］`);
  // CHANGELOG の 0.15.0 の節にも、持ち主が承認した文がそのまま
  assert.ok(read('CHANGELOG.md').includes('今までに消した議事録も［ゴミ箱］に並び、戻せます。'), 'CHANGELOG に前の版で消した議事録の文が無い');
});

// ---------------------------------------------------------------- 0.15.1 ND-4（計画 docs/plans/2026-11-04-151.md の F155・RF51・WQ4・D114）: 音声入力をなくした後のヘルプと案内
// 画面とヘルプの文の版の数字（「並べて作る決まり」の 3: 0.16.0 が先に出たら G でここだけを 0.16.1 にする）
const VER_151 = '0.15.1';
// 音声入力の語を書いてよい記事: Win+H の案内（dictation/dictation）と、中継の上限の「0.15.0 までのアプリ」の注（口述の整え）
const DICT_OK = ['dictation/dictation', 'admin/relay-limits'];
test('ND-4・F155: 音声入力の語は案内の記事だけ。ほかの記事に「口述」「Ctrl+Shift+Space」が無く、「音声入力」は「Windows の音声入力」の字の中にしか無い', { timeout: 5000 }, () => {
  for (const a of articles) {
    if (a.ref === 'dictation/dictation') continue;
    const body = a.text.replace(/Windows の音声入力/g, '');
    if (a.ref !== 'admin/relay-limits') {
      assert.ok(!a.text.includes('口述'), `${a.ref} に「口述」`);
      assert.ok(!a.text.includes('Ctrl+Shift+Space'), `${a.ref} に Ctrl+Shift+Space`);
    }
    assert.ok(!body.includes('音声入力'), `${a.ref} に「Windows の音声入力」のほかの「音声入力」: ${(body.match(/.{0,30}音声入力.{0,30}/) || [''])[0]}`);
    assert.ok(!/dictation\.md#/.test(a.text), `${a.ref} が案内の記事の消えた節を指す`);
  }
  assert.deepStrictEqual(DICT_OK.filter((r) => !refs.includes(r)), []);
});
test('ND-4・F155・RF51: 記事の ［…］ の言葉は、今の画面に見える字（app.html の注釈と <style> の外・main.js の注釈の外）にちょうどある', { timeout: 10000 }, (t) => {
  const seen = L.seenLabelText(ROOT);
  // 0.22.2 Task A（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・「意図して変えるテスト」）で意図して変えた: アプリの
  // 「···」の項目は［AI の変更を戻す］になった。案内の字（ヘルプ）は Task G で持ち主に見せてから直すので、それまでの間だけ前の字［Claude の変更を戻す］を
  // 外して数える除外（PENDING_G）を置いた。
  // 0.22.2 Task G（計画の Task G・AI-R5「Task G で外す」）で意図して変えた: ヘルプを［AI の変更を戻す］に直したので、除外を外した（どの ［…］ も今の画面の字）
  // 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の R1・R8・AQPR-9「［バグを報告する］に置き換え、古い版の人向けに 1 段だけ残す」・「意図して変えるテスト」）で
  // 意図して変えた: アプリの設定の左下の［状態をコピー］と［診断を書き出す］は［バグを報告する］の1つになった。案内の字（ヘルプ）は Task G2 で持ち主に見せてから直すので、
  // それまでの間だけ前の2つの字を外して数える除外（PENDING_G2。0.22.2 の PENDING_G と同じ形）を置いた。Task G2 で除外を外す（古い版の人向けの1段だけは別に扱う）
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の Task G2・RT-1・AQPR-9）で意図して変えた: ヘルプを［バグを報告する］に直したので、除外（PENDING_G2）を外した
  // （どの ［…］ も今の画面の字。古い版の人向けの1段は前のボタンの名前を「状態をコピー」と ［…］ でなく書く: test/stage223.taskg2.test.js の RT-1）
  const missing = articles.flatMap((a) => L.missingLabels(a.text, seen).map((m) => ({ ...m, file: a.file })));
  const bad = missing.map((m) => `${m.file}:${m.line} ［${m.label}］`);
  assert.deepStrictEqual(bad, [], '今の画面に見えない ［…］ がある（注釈・凍結の録音バー・ほかのファイルの字だけで通っていた）');
  // 照らしの元は注釈を数えない（決まった小さな src/ で見る）
  const dir = tmpDir(t, 'nd4-seen-');
  {
    fs.mkdirSync(path.join(dir, 'src', 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'renderer', 'app.html'), '<html><!-- ［注釈だけの字A］ --><style>/* 字B */</style><body><button>見える字C</button>\n<script>\n  // ［注釈だけの字D］\n  b.textContent = \'見える字E\';   // 注釈だけの字F\n  /* 注釈だけの字G */\n  //（［注釈だけの字K］）\n</script></body></html>\n');
    fs.writeFileSync(path.join(dir, 'src', 'main.js'), "// 注釈だけの字H\nconst t = '見える字I';   // 注釈だけの字J\nconst u = 'https://example.invalid/x';\n");
    const seen2 = L.seenLabelText(dir);
    for (const w of ['見える字C', '見える字E', '見える字I', 'https://example.invalid/x']) assert.ok(seen2.includes(w), `${w} を数えない`);
    // ND-4 直し（R13）: 「//」のすぐ後に字が続く注釈（「//（…」）も数えない
    for (const w of ['注釈だけの字A', '字B', '注釈だけの字D', '注釈だけの字F', '注釈だけの字G', '注釈だけの字H', '注釈だけの字J', '注釈だけの字K']) assert.ok(!seen2.includes(w), `${w} を数えた`);
    assert.deepStrictEqual(L.missingLabels('［注釈だけの字K］', seen2).map((m) => m.label), ['注釈だけの字K'], '「//（…」の注釈だけにある言葉を見えると数えた');
  }
});
test('ND-4・F155・WQ4: 案内の記事 dictation/dictation は Win+H の案内（題・[[Win+H]]・出典の住所2つ・Microsoft へ送られる・言い切らない・前の履歴の置き場所）', { timeout: 5000 }, () => {
  const a = articles.find((x) => x.ref === 'dictation/dictation');
  const meta = metaOf(a);
  assert.strictEqual(meta.title, '音声入力（Windows の音声入力を使う）');
  assert.ok(meta.description.startsWith(`NaTsu の音声入力は ${VER_151} でなくなりました。`), meta.description);
  assert.ok(a.text.includes('[[Win+H]]'));
  for (const u of ['https://support.microsoft.com/ja-jp/accessibility/windows/use-voice-typing-to-talk-instead-of-type-on-your-pc',
    'https://support.microsoft.com/ja-jp/windows/privacy/speech-voice-activation-inking-typing-and-privacy']) assert.ok(a.text.includes(`(${u})`), `出典 ${u} が無い`);
  assert.ok(a.text.includes('Microsoft へ送られます'));
  for (const w of ['保存されません', '残りません', '送られません']) assert.ok(!a.text.includes(w), `言い切り「${w}」`);
  assert.ok(a.text.includes('NaTsu と会社の文字起こしの中継（音声を OpenAI へ取り次ぐ NaTsu のサーバー）は通りません'));
  for (const w of ['`history.json`', '［データ保存先を開く］', '`dictwait`', 'NaTsu は読まず、消しません']) assert.ok(a.text.includes(w), `「${w}」が無い`);
  for (const id of ['windows', 'privacy', 'history']) assert.ok(new RegExp(`^## .+ \\{#${id}\\}$`, 'm').test(a.text), `節 #${id} が無い`);
  // 分類「音声入力」は残し、説明を替える（WQ4）
  const cat = site.categories.find((c) => c.id === 'dictation');
  assert.ok(cat && cat.title === '音声入力' && cat.articles.join() === 'dictation');
  assert.strictEqual(cat.description, `NaTsu の音声入力は ${VER_151} でなくなりました。代わりに Windows の音声入力を使う`);
});
test('ND-4: 案内の頭の文（README の1行目・package.json の説明・ヘルプのホームの頭の文）に「音声入力」が無い。INSTALL の近道に Ctrl+Shift+Space が無い', { timeout: 5000 }, () => {
  const readme = read('README.md').replace(/\r\n?/g, '\n').split('\n');
  // 0.19.0 DS-4（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・CR12）で意図して変えた: 題のすぐ下に配る場所の1行（「0.19.0 から、インストーラーと更新は…」）が
  // 入ったので、頭の文はその次の行（意図は同じ: 案内の頭の文に「音声入力」が無い）
  const first = readme.find((l, i) => i > 0 && l.trim() && !l.startsWith('#') && !l.startsWith('0.19.0 から、インストーラーと更新は'));
  assert.ok(first.startsWith('議事録ツール。'), first);
  assert.ok(!JSON.parse(read('package.json')).description.includes('音声入力'));
  assert.ok(JSON.parse(read('package.json')).description.startsWith('NaTsu — 議事録ツール（'));
  const home = read('tools/lib/help-page.js');
  assert.ok(home.includes('NaTsu（会議の録音・文字起こし・要約のアプリ）の使い方を、分類ごとにまとめています。'));
  assert.ok(!/<p class="lede">[^<]*音声入力/.test(home), 'ヘルプのホームの頭の文に音声入力');
  assert.ok(!read('INSTALL.md').includes('Ctrl+Shift+Space'), 'INSTALL に Ctrl+Shift+Space');
  // README の「データ保存先」の history.json の行は残し、読み書きしないと書く（NR8）
  assert.ok(read('README.md').includes('history.json           0.15.0 までの音声入力の履歴（0.15.1 からは読み書きしない。消さずに残す）'));
});

// ---------------------------------------------------------------- 0.15.1 ND-4 直し（2026-11-07 の 0684d09..f48abca の点検・計画の R13）
test('ND-4 直し: README の「何がどこへ送られるか」の表に、今の動きとしての口述の整えが無い（0.15.0 までのアプリだけと書く）。管理者の手順の整えの欄と /v1/text/tidy の手順にも同じ注', { timeout: 5000 }, () => {
  const r = read('README.md');
  const at = r.indexOf('| 送り先 | 送るもの | 費用 | 保存の扱い |');
  assert.ok(at > 0, '送り先の表が無い');
  const table = r.slice(at, r.indexOf('\n\n', at));
  for (const row of table.split('\n').filter((l) => l.includes('口述'))) {
    for (const m of row.matchAll(/[^|・、（）]*口述[^|・、（）]*/g)) {
      const around = row.slice(Math.max(0, m.index - 2), m.index + m[0].length + 40);
      assert.ok(/0\.14\.0 から 0\.15\.0 までのアプリだけ/.test(around), `送り先の表の口述が今の動きに読める: ${m[0]}`);
    }
  }
  const note = '0.15.0 までのアプリだけ';
  const tidyCfg = r.split('\n').find((l) => l.includes('`TIDY_MODEL` … 整えに使う'));
  assert.ok(tidyCfg && tidyCfg.includes(note), `管理者の手順の整えの欄に「${note}」が無い`);
  const deploy = r.split('\n').find((l) => l.includes('/v1/text/tidy'));
  assert.ok(deploy && deploy.includes(note), `中継を出す手順の /v1/text/tidy に「${note}」が無い`);
});
test('ND-4 直し: README の「データ保存先」は、［データ保存先を開く］で開くのが data のフォルダだと書き、0.15.0 までの音声入力の音声（data の dictwait）も挙げる（案内の記事と同じ言い方）', { timeout: 5000 }, () => {
  const r = read('README.md');
  const sec = r.slice(r.indexOf('\n## データ保存先'), r.indexOf('\n### 議事録の保存の形'));
  assert.ok(/^  dictwait\/ +0\.15\.0 までの音声入力で、文字にする前に残した音声（0\.15\.1 からは読み書きしない。消さずに残す）$/m.test(sec), 'data の dictwait の行が無い');
  assert.ok(sec.includes('「データ保存先を開く」で開くのは `data\\` のフォルダです'), '［データ保存先を開く］で開くフォルダが data だと書いていない');
  assert.ok(!sec.includes('設定画面の「データ保存先を開く」からエクスプローラーで開けます。'), '前の「このフォルダを開ける」と読める文が残っている');
  // 0.15.1 ND-3 直し（2026-11-07 の f48abca..fe77164 の点検）: バックアップの文は data のフォルダの文の後に来るので、「このフォルダ」でなく写す物を名指す
  assert.ok(!sec.includes('バックアップはこのフォルダをコピーするだけです'), 'バックアップの文が「このフォルダ」のまま（data のフォルダだけと読める）');
  assert.ok(sec.includes('バックアップは `%APPDATA%\\natsu\\` のフォルダ（`data\\` と、その1つ上の `settings.json`・`history.json`）をコピーするだけです'), 'バックアップで写す物を名指していない');
});
test('ND-4 直し: 案内の記事 dictation/dictation の Win+H の手順は Windows 11 の画面で書いたと断る', { timeout: 5000 }, () => {
  const a = articles.find((x) => x.ref === 'dictation/dictation');
  const sec = a.text.slice(a.text.indexOf('{#windows}'), a.text.indexOf('\n## ', a.text.indexOf('{#windows}')));
  assert.ok(sec.includes('（Windows 11 の画面で書いています）'), sec);
});

// ---------------------------------------------------------------- 0.15.1 GV-4（計画 docs/plans/2026-11-04-151.md の Task GV-4・F174・D126）: GPU 版の組のヘルプと案内
// 第9版の字（「持ち主への問い（第9版）」の「第9版で変えた文」の 4〜7 と、第8版で承認したまま変わらない文）。節は「PC の中で文字起こしするとき {#when}」の後ろ（記事の終わり）
const GPU_SEC_151 = [
  '## GPU で文字起こしする {#gpu}',
  '',
  `${VER_151} から、取り込む文字起こしのエンジンは GPU（Vulkan）で計算できる版になりました。PC の中で文字起こしをするとき（つながっていないとき・［オフラインモード］の会議・中継が使えないとき）は、PC の GPU（Intel Iris Xe など）で計算します。CPU だけで計算するより、文字になるのが速く、PC が重くなりにくい見込みです。`,
  '',
  '- GPU を使えない PC では、同じエンジンが CPU で計算します。知らせは出しません。GPU と CPU のどちらで計算したかは、理由の記録（%APPDATA%\\natsu\\engine.log）の「文字起こしの計算:」の行で分かります。',
  '- GPU で文字起こしのエンジンが止まったときや起動しないときは、ほかの理由でエンジンが起動しないときと同じです。その区間の音声は「文字起こし待ち」として残り、つながったときにクラウドで文字にします（［オフラインモード］ の会議は、PC の中で文字起こしできるようになってから）。',
  '- 前の版で取り込んだ PC は、起動したときに新しいエンジン（約 20MB）だけを取り込みます（［一時停止］ しているときと、議事録の記録中は取り込みません）。取り込み終わるまでは前のエンジンで文字起こしをし、切り替えた後に前のエンジンを消します。',
  '- 詳細設定にエンジンのパスを手で入れている PC は、今までどおりそのエンジンを使います。',
].join('\n');
test('GV-4・F174: settings/offline.md の節 #gpu は「PC の中で文字起こしするとき」の後ろ（記事の終わり）に第9版の字で。CPU の形への切り替え・ドライバの印・無くなった CPU 版・言い切りの語が無い。説明は変えない', { timeout: 5000 }, () => {
  const t = read('help/articles/settings/offline.md');
  const at = t.indexOf('\n## GPU で文字起こしする {#gpu}\n');
  const when = t.indexOf('\n## PC の中で文字起こしするとき {#when}\n');
  assert.ok(when > 0 && at > when, '節 #gpu が「PC の中で文字起こしするとき」の後ろに無い');
  assert.strictEqual(t.indexOf('\n## ', at + 5), -1, '節 #gpu が記事の終わりでない');
  const sec = t.slice(at + 1).replace(/\s+$/, '');
  assert.strictEqual(sec, GPU_SEC_151);
  for (const s of ['GPU を使えない PC では、同じエンジンが CPU で計算します。', '知らせは出しません。', 'engine.log', '文字起こしの計算:', '文字起こし待ち', '約 20MB',
    '詳細設定にエンジンのパスを手で入れている PC は、今までどおりそのエンジンを使います。', '見込みです']) {
    assert.ok(sec.includes(s), `#gpu に「${s}」が無い`);
  }
  assert.ok(!/CPU で計算する形に切り替え|ドライバが更新されると|CPU 版|必ず|確実に|倍速/.test(sec), '無くなった切り替え・印・CPU 版・言い切りの語がある');
  const meta = t.slice(0, t.indexOf('\n---', 4));
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 7）で意図して変えた: 説明は最初の起動で自動の取り込みと［取り込まない］（100 字まで）
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 6）で意図して変えた: 「PC の中の文字起こしのエンジン」を、カードの頭の1行と同じ「文字起こしを PC の中でする AI」に
  assert.ok(meta.includes('\ndescription: ［設定］の「ローカル AI」。文字起こしを PC の中でする AI は最初の起動で自動で取り込む（［取り込まない］で止める）。取り込まないときの動きと確かめ方\n'), '説明（description）を変えた');
  // 記事の最初の「中継」は #when の決まった一言のまま（HD-8）
  const first = plainBody(t).indexOf('中継');
  assert.ok(first > 0 && t.slice(first + 2).startsWith(TERM_NOTES['中継']), '記事の最初の「中継」の後に決まった一言が無い');
  // 取り込みと更新の記事から節へのリンク
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 7）で意図して変えた: 節は「ローカル AI の取り込み」（最初の起動で自動）。GPU の版の引きは同じ
  assert.ok(read('help/articles/start/install-update.md').includes(`（約 0.6GB）を自動で取り込みます（0.21.0 から。${VER_151} から GPU で計算できる版: [GPU で文字起こしする](settings/offline.md#gpu)）`));
});
// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 6）で意図して変えた: カード「ローカル AI」と知らせの「PC の中の文字起こし」を「ローカル AI」に（ほかの字の直しも同じ Task G）
test('GV-4・F174: INSTALL と README（取り込むエンジンは GPU（Vulkan）で計算できる版・GPU を使えない PC では同じエンジンが CPU で計算・Visual C++ ランタイムを使わない。手で入れる節に書き足さない。約 0.6GB と vc_redist は残る）', { timeout: 5000 }, () => {
  const ins = read('INSTALL.md');
  for (const s of [
    `- **管理者の権限は要りません。** ${VER_151} から、ローカル AI で取り込むエンジンは Visual C++ ランタイムを使いません\n  （詳細設定に手で入れたエンジンを使うときだけ、情報システムの担当が入れます。下の「Visual C++ ランタイム」）。`,
    // 0.21.0 Task G の点検で意図して直した: 要る空きは約 2GB（係は残り＋展開＋ゆとり 1GB を求める。前の「約 1GB」は誤り）
    // 0.22.0 Task G（決めたこと 6）で意図して変えた: 「PC の中の文字起こし」は「ローカル AI の文字起こし」
    '- **かかるもの:** 約 0.6GB の取り込み（ディスクの空き 約 2GB）と、その時間（50Mbps で約 2 分、10Mbps で約 8 分）。\n  ローカル AI の文字起こしは、クラウドより精度が落ちます。',
    `- 取り込むのは、文字起こしのエンジン（whisper.cpp。${VER_151} から GPU（Vulkan）で計算できる版）・文字起こしのモデル・VAD のモデルです。合わせて約 0.6GB です。GPU を使えない PC では、同じエンジンが CPU で計算します（どちらで計算したかは \`engine.log\` に1行）。`,
    `詳細設定に手で入れた文字起こしのエンジン（下の「手で入れる」のスクリプトの whisper.cpp）は、Microsoft Visual C++ ランタイムを使います。\nNaTsu には入っていません。${VER_151} から［ローカル AI を使う］で取り込むエンジンは使いません（C/C++ の実行の部品を中に持ち、OpenMP の \`vcomp140.dll\` を同梱しています。Vulkan の部品 \`vulkan-1.dll\` は同梱せず、GPU のドライバの物を使います）。`,
    '- 手で入れたエンジンで入っていない・古いときは、NaTsu が記録（`engine.log`）に1行残します（止めはしません）。',
    'https://aka.ms/vc14/vc_redist.x64.exe']) {
    assert.ok(ins.includes(s), `INSTALL に「${s}」が無い`);
  }
  assert.ok(!ins.includes('Visual C++ ランタイムが要ります（下の「Visual C++ ランタイム」）。'), 'かかるものにランタイムが残っている');
  assert.ok(!ins.includes('NaTsu が［設定］→［ローカル AI］に案内を出します（取り込む前にも出ます）'), '取り込む前の案内が残っている');
  assert.ok(!/CPU で計算する形に切り替え|ここで入れたエンジンのパスを詳細設定に入れると/.test(ins), '無くなった切り替え・手で入れる節の書き足し（VQ14 (a)）がある');
  assert.ok(ins.includes('詳細設定にパスを入れた側は、アプリで取り込んだエンジンより、そちらが使われます。\n'), '手で入れる節の文が変わった');
  // rv52 の軽い 1（2026-11-10 の持ち主の答え「2行に分ける（おすすめ）」・R52）: 困ったときの［PC の中で試す］・［起動テスト］の行を、手で入れたときと取り込んだエンジンで分ける
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の総点検の A5-9・決めたこと 6）で意図して変えた: 画面に無い［起動テスト］を外し、ボタンは［ローカル AI で試す］
  const rows = [
    '| （手で入れたとき）［ローカル AI で試す］が失敗する | 情報システムの担当に Visual C++ ランタイムを入れてもらう（上の「Visual C++ ランタイム」） |',
    '| （取り込んだエンジンで）［ローカル AI で試す］が失敗する | 記録（`%APPDATA%\\natsu\\engine.log`）を情報システムの担当に渡す |',
  ];
  assert.ok(ins.includes(`\n${rows.join('\n')}\n`), '困ったときの［ローカル AI で試す］の2行が無い');
  assert.ok(!ins.includes('\n| ［PC の中で試す］・［起動テスト］が失敗する |'), '困ったときに限りの無い［PC の中で試す］・［起動テスト］の行が残っている');
  assert.ok(!ins.includes('［起動テスト］'), 'INSTALL に画面に無い［起動テスト］が残っている');
  const rd = read('README.md');
  assert.ok(rd.includes(`\n${VER_151} から、取り込む文字起こしのエンジンは GPU（Vulkan）で計算できる版（NaTsu の CI が whisper.cpp を Vulkan 付きで作った物）で、GPU を使えない PC では同じエンジンが CPU で計算します（[ヘルプ](help/articles/settings/offline.md)）。\n`));
  assert.ok(rd.includes('文字起こしの whisper.cpp（MIT）をローカル実行しています（取り込むエンジンは、whisper.cpp を Vulkan 付きで NaTsu の CI が作った物。Vulkan の部品は GPU のドライバの物を使い、同梱しません。要約は各自の Claude Code）。'));
  assert.ok(!rd.includes('CPU で計算する形で続けます'), 'README に第8版の文が残っている');
});

// ---------------------------------------------------------------- 0.16.0 DH-1（計画 docs/plans/2026-11-04-160.md の Task DH-1・R119 (b)）
// データベース（表とリスト・ビュー・列・消した列・リレーション・サブアイテム・インラインとリンクドビュー・行のページ・表のキー・上限）の記事と、
// 直した記事（ページの中のページ・検索・ゴミ箱・ホットキー・Claude から読む・全体像）。承認済みの文は字のまま（R107 の2つ・R71 (3)）
const DH1_REFS = ['find/database', 'find/page-tree', 'find/search', 'find/delete-and-backups', 'settings/hotkeys', 'start/claude-mcp', 'start/overview'];
const DH1_DB_KEYS = ['データベースの表のセルを選んでいるとき', 'ビューのタブを選んでいるとき', 'リレーションの行を探す窓'];
test('DH-1: 直した記事の ［…］ はアプリにある文字だけで、updated は 2026-11-13 から。pre は使わない。site.json の find の page-tree の次に database があり、説明に「データベース」。HELP_ARTICLES も同じ並び', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  for (const ref of DH1_REFS) {
    const a = articles.find((x) => x.ref === ref);
    assert.ok(a, `${ref} の記事が無い`);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-13', `${ref}: updated を直した日にしていない`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
  }
  const find = site.categories.find((c) => c.id === 'find');
  assert.strictEqual(find.articles[find.articles.indexOf('page-tree') + 1], 'database', 'site.json の find の page-tree の次に database が無い');
  assert.ok(find.description.includes('データベース'), 'find の説明に「データベース」が無い');
  // 0.17.0 IH-1 で意図して変えた: find/database の次に find/minutes-db・find/tasks を足した
  assert.ok(read('src/mainlib.js').includes("'find/page-tree', 'find/database', 'find/minutes-db', 'find/tasks', 'find/page-look'"), 'HELP_ARTICLES に find/database が無い');
  const db = read(fileOf('find/database'));
  for (const id of ['create', 'table', 'views', 'sort-filter', 'columns', 'gone', 'relation', 'subitems', 'inline', 'row', 'keys', 'limits']) assert.ok(db.includes(`{#${id}}`), `find/database に {#${id}} の節が無い`);
  // 0.17.0 IV-1（画面の文「新しいページ」の項目: 頭の絵文字を外した）で意図して変えた（R11）
  for (const w of ['［データベース］', '［中にデータベースを作る］', '/データベース', '/リンクドビュー', '［＋ 新しい行］', '［列の値を変える ▸］', '［並べ替えを足す］', '［条件を足す］', '［空のグループを隠す］', '［消した列］', '［完全に消す］', '［新しい行を作ってつなぐ］', '［サブアイテム］', '［サブアイテムを足す］', '［ページの行に変える］', '［インラインにする］', '［新しい表から始める］', '[[Alt+→]]', '[[Space]]']) {
    assert.ok(db.includes(w), `find/database に ${w} が無い`);
  }
  // 直した記事に新しい働き
  assert.ok(read(fileOf('find/page-tree')).includes('［中にデータベースを作る］') && read(fileOf('find/page-tree')).includes('［データベース］'), 'find/page-tree にデータベースを作る道が無い');
  assert.ok(read(fileOf('find/page-tree')).includes('データベースの中へページを入れることはできません'), 'find/page-tree にデータベースの中へ入れないことが無い');
  assert.ok(read(fileOf('find/page-tree')).includes('サイドバーと本文の間'), 'find/page-tree にサイドバーと本文の間の引っ張りが無い');
  assert.ok(read(fileOf('start/overview')).includes('](find/database.md)'), 'start/overview から find/database へのリンクが無い');
});

test('DH-1: find/database の近道の表は、データベースの3つの効く所の SHORTCUTS と一字ずつ同じ（並びも）', { timeout: 5000 }, () => {
  const got = tableRows(ek7Sec(read(fileOf('find/database')), 'keys'));
  const want = SHORTCUTS.filter((r) => DH1_DB_KEYS.includes(r.where)).map((r) => [r.where, keyCell(r.keys), r.what]);
  assert.ok(want.length >= 15, 'SHORTCUTS にデータベースの行が少ない（このテストの前提が崩れた）');
  assert.deepStrictEqual(got, want, 'find/database の近道の表が SHORTCUTS と違う（src/shortcuts.js の表を写す）');
});

test('DH-1（R71 (3)・R107）: 承認済みの3つの文が字のまま。「1つのデータベースの行は 10,000 まで」「消した列は戻せます」「計算式とロールアップは後の版」の字がある。Claude からの絞り込みは query_database（0.18.0 CH-1 で意図して変えた）', { timeout: 5000 }, () => {
  const db = read(fileOf('find/database'));
  for (const w of [
    '完全に消した列の値は、操作の記録と控えを整理するまで、NaTsu のデータの中にしばらく残ります。',   // R71 (3)
    'リンクドビューやインラインの表の列のメニューで［削除］した列は、元のデータベースから消えます（ほかのビューやリンクドビューからも消えます）。［ビューの設定］の［消した列］から戻せます。そのビューで見せたくないだけなら［隠す］を使います（隠すのはそのビューだけです）。',   // R107
    'リンクドビューで変えた列と題名は、元のデータベースの Ctrl+Z で戻せます。リンクドビューのタブ（並べ替えや絞り込み）は、そのリンクドビューだけのものです。',   // R107
    '1つのデータベースの行は 10,000 まで', '消した列は戻せます', '計算式とロールアップは後の版',
  ]) assert.ok(db.includes(w), `find/database に「${w}」が無い`);
  const mcp = read(fileOf('start/claude-mcp'));
  // 0.18.0 CH-1（計画 docs/plans/2026-11-18-180.md の「意図して変えるテスト」）で意図して変えた: Claude からの絞り込みは 0.18.0 の query_database でできるので、
  // 「後の版」の字の代わりに今の道具の名前を見る（意図「データベースの節に Claude からの絞り込みの今の形を書く」は残す）
  assert.ok(mcp.includes('{#database}') && mcp.includes('query_database') && !mcp.includes('後の版'), 'start/claude-mcp にデータベースの節と、query_database での絞り込みが無い');
});

// 記事が「…」で写した画面の文は、記事にその形であり、その文を作るコードの文字列にもある（PH-8 直しの hasLiteral と同じ照らし）
const DH1_QUOTES = [
  ['find/database', '無題のデータベース', [['src/renderer/app.html', 'q', '無題のデータベース']]],
  ['find/database', '名前', [['src/db/commands.js', 'q', '名前']]],
  ['find/database', '並べ替えを外すと、手で並べられます', [['src/renderer/app.html', 'q', '並べ替えを外すと、手で並べられます']]],
  ['find/database', '行 … 件をゴミ箱に入れました（Ctrl+Z で戻せます）', [['src/renderer/app.html', 't', '行 ${n} 件をゴミ箱に入れました（Ctrl+Z で戻せます）']]],
  ['find/database', 'ビューを足す', [['src/renderer/app.html', 'q', 'ビューを足す']]],
  ['find/database', '他 … 件', [['src/renderer/app.html', 't', '他 ${st.hiddenViews.length} 件']]],
  ['find/database', 'この中を探す', [['src/renderer/app.html', 'q', 'この中を探す']]],
  ['find/database', 'ビュー『名前』を削除します。並べ替えや絞り込みの設定も消えます。行は消えません。', [['src/renderer/app.html', 't', 'ビュー『${name}』を削除します。並べ替えや絞り込みの設定も消えます。行は消えません。']]],
  ['find/database', 'この列の値として読めませんでした。', [['src/renderer/app.html', 'q', 'この列の値として読めませんでした。']]],
  ['find/database', '種類を変えると、… 個の値が読めずに空になります。よろしいですか？（Ctrl+Z で戻せます）', [['src/renderer/app.html', 't', '種類を変えると、${n} 個の値が読めずに空になります。よろしいですか？（Ctrl+Z で戻せます）']]],
  ['find/database', 'この列と、すべての行のこの列の値を完全に消します。元に戻せません。よろしいですか？', [['src/renderer/app.html', 'q', 'この列と、すべての行のこの列の値を完全に消します。元に戻せません。よろしいですか？']]],
  ['find/database', 'つなぐデータベース', [['src/renderer/app.html', 'q', 'つなぐデータベース']]],
  ['find/database', '相手のデータベースにも列を作る', [['src/renderer/app.html', 'q', '相手のデータベースにも列を作る']]],
  ['find/database', '行を探す', [['src/renderer/app.html', 'q', '行を探す']]],
  ['find/database', '親アイテム', [['src/db/commands.js', 'q', '親アイテム']]],
  ['find/database', 'その行の中へは入れられません', [['src/renderer/app.html', 'q', 'その行の中へは入れられません']]],
  ['find/database', '元のビューを写す', [['src/renderer/app.html', 'q', '元のビューを写す']]],
  ['find/database', 'リンクドビューは複製できません', [['src/renderer/app.html', 'q', 'リンクドビューは複製できません']]],
  ['find/database', '（このデータベースは見られません）', [['src/renderer/app.html', 'q', '（このデータベースは見られません）']]],
  ['find/database', '1つのデータベースの行は 10,000 までです。', [['src/renderer/app.html', 'q', '1つのデータベースの行は 10,000 までです。']]],
  ['find/database', '列は 100 までです。', [['src/renderer/app.html', 'q', '列は 100 までです。']]],
  ['find/database', 'ビューは 20 までです。', [['src/renderer/app.html', 'q', 'ビューは 20 までです。']]],
  ['find/database', '1回に貼れるのは 2,000 個の値までです。', [['src/renderer/app.html', 'q', '1回に貼れるのは 2,000 個の値までです。']]],
  ['find/database', '1つのページに置けるデータベースの表は 10 までです。', [['src/renderer/app.html', 'q', '1つのページに置けるデータベースの表は 10 までです。']]],
  ['find/database', '新しいページ', [['src/renderer/app.html', 'h', 'newPopHead', '新しいページ']]],
  // 0.17.0 IV-1（画面の文「場所: 」の後の 🗃️ をデータベースのアイコンの絵に）で意図して変えた: 字は「場所: 」とデータベース名の2つの文字列で作る
  ['find/search', '場所: データベース名 ・ ', [['src/renderer/app.html', 'q', '場所: '], ['src/renderer/app.html', 't', "${oneLine(p.dbTitle) || '無題のデータベース'} ・ ${s1.textContent}"]]],
  ['find/delete-and-backups', 'このデータベースと行 … 件をゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）', [['src/renderer/app.html', 't', 'このデータベースと行 ${n} 件をゴミ箱に入れます。よろしいですか？（ゴミ箱から戻せます）']]],
  ['find/delete-and-backups', '行 題名（データベース名）', [['src/renderer/app.html', 't', "行 ${name}（${oneLine(h.dbTitle) || '無題のデータベース'}）"]]],
  ['find/delete-and-backups', 'ほかの行 …', [['src/renderer/app.html', 't', '・ほかの行 ${n}']]],
  ['start/claude-mcp', 'データベース（行 …）', [['src/mcp/format.js', 't', 'データベース（行 ${Number(n) || 0}）']]],
  ['start/claude-mcp', '## 列', [['src/mcp/format.js', 'q', '## 列']]],
  ['start/claude-mcp', '## 行', [['src/mcp/format.js', 'q', '## 行']]],
  // 0.18.0 CT-3 で意図して直した（format.js の続きの1行: M12。記事の残りの文は CH-1）
  ['start/claude-mcp', '行の続きは query_database の offset で読めます', [['src/mcp/format.js', 'q', '行の続きは query_database の offset で読めます']]],
];
test('DH-1: 記事が「…」で写した画面の文は、記事にその形であり、その文を作るコードの文字列にもある（知らせ・確かめの文を直すと記事も直す）', { timeout: 5000 }, () => {
  const src = new Map();
  const code = (f) => { if (!src.has(f)) src.set(f, read(f)); return src.get(f); };
  for (const [ref, quote, lits] of DH1_QUOTES) {
    assert.ok(read(fileOf(ref)).includes(`「${quote}」`), `${ref} に「${quote}」が無い`);
    for (const [f, kind, a, b] of lits) assert.ok(hasLiteral(code(f), kind, a, b), `${ref} の「${quote}」を作る文字列が ${f} に無い（画面の文を変えたら記事も直す）: ${a}`);
  }
});

test('DH-1: 直した記事に Notion の名前が無い（ほかのアプリの名前と説明の文を写さない）', { timeout: 5000 }, () => {
  for (const ref of DH1_REFS) assert.ok(!/notion/i.test(read(fileOf(ref))), `${ref}: Notion の名前がある`);
});

// 0.16.0 R120 (c)（MQ3・M19。2026-11-13 の持ち主の答え「［＋］に5つを足す（おすすめ）」）: 列の種類の表に5行（右端の［＋］の末の並びと同じ順）
test('R120 (c)・MQ3: find/database の列の種類の表に［作成日時］［作成者］［最終更新日時］［最終更新者］［ID］の5行（［リレーション］の後ろ・［＋］の並びの順）。この5つへ・からは変えられない', { timeout: 5000 }, () => {
  const db = read(fileOf('find/database'));
  const rows = tableRows(ek7Sec(db, 'columns')).map((r) => r[1]);
  assert.deepStrictEqual(rows.slice(-6), ['［リレーション］', '［作成日時］', '［作成者］', '［最終更新日時］', '［最終更新者］', '［ID］']);
  assert.ok(ek7Sec(db, 'columns').includes('［作成日時］・［作成者］・［最終更新日時］・［最終更新者］・［ID］へ・から変えることもできません。'), '5つの種類へ・から変えられないことが無い');
});

// 0.16.0 R122（rv55 軽い 6・7・8）: 記事の文をコードに合わせた。行のチェックはいつも出ていて、全部を選ぶチェックは見出しの行の頭（題名の列の見出しでない）。
// 並べ替えの空の値は最後だが、チェックの列は昇順でチェックの無い行が先（src/dbView.js の compareCells）。ページを動かしたのは Ctrl+Z で戻らないが、
// もう本文に行のあるページをその本文へ落としたときは本文の行の block.move（R49）で戻せる
test('R122・rv55 軽い 6・7・8: find/database の行の選び（行の頭のチェック・表の見出しの行の頭のチェック）・並べ替えのチェックの列・find/page-tree の Ctrl+Z で戻る引っ張り', { timeout: 5000 }, () => {
  const db = read(fileOf('find/database'));
  const table = ek7Sec(db, 'table');
  assert.ok(!table.includes('行に乗せると出るチェック') && !table.includes('題名の列の見出しのチェック'), 'find/database に前の行の選びの文が残る');
  assert.ok(table.includes('行の頭のチェックで行を選びます。表では、見出しの行の頭のチェックで全部の行を選びます。'), 'find/database に行の頭のチェックと見出しの行の頭のチェックが無い');
  const sf = ek7Sec(db, 'sort-filter');
  assert.ok(sf.includes('空の値は、いつも最後に並びます（［チェック］の列は、昇順でチェックの無い行が先、降順でチェックのある行が先です）。'), 'find/database の並べ替えにチェックの列の並びが無い');
  const tree = read(fileOf('find/page-tree'));
  assert.ok(tree.includes('ページを動かしたのは [[Ctrl+Z]] では戻りません。引っ張り直すか、［移動先…］ で戻してください。'), 'find/page-tree の戻らない文が無い');
  assert.ok(tree.includes('開いている白紙のページの本文にもう行のあるページを、サイドバーからその本文へ落としたときは、本文の行を ⠿ で動かしたのと同じで、[[Ctrl+Z]] で戻せます。'), 'find/page-tree に Ctrl+Z で戻せる引っ張りが無い');
});

// 0.16.0 R125（MQ5。2026-11-13 の持ち主の答え「ヘルプに例外を足す（おすすめ）」）: サイドバー・ライブラリの［名前を変える］でデータベースの名前を変えるのは
// db.setTitle（データベースの歩み: R123 (c)）なので、表の中で変えたときと同じく、表のセルを選んでいるときの Ctrl+Z で戻せる
test('R125・MQ5: find/page-tree の #rename に、データベースの名前は表のセルを選んでいるときの Ctrl+Z で戻せる例外（戻せない文の後ろ）', { timeout: 5000 }, () => {
  const ren = ek7Sec(read(fileOf('find/page-tree')), 'rename');
  const no = '名前を変えるのは [[Ctrl+Z]] で戻せません（ページの頭の題名と同じです）。';
  const yes = 'データベースの名前は、表の中で変えたときと同じで、表のセルを選んでいるときの [[Ctrl+Z]] で戻せます。';
  assert.ok(ren.includes(no), '#rename に戻せない文が無い');
  assert.ok(ren.includes(yes), '#rename にデータベースの名前の例外が無い');
  assert.ok(ren.indexOf(no) < ren.indexOf(yes), '#rename の例外が戻せない文の後ろに無い');
});

// 0.16.0 R126（MQ6。2026-11-13 の持ち主の答え「データベースを足す（おすすめ）」）: 無題のデータベースも名前を変える欄が空から始まる（R125 (c)）ので、
// #rename の題名の無いページの例にデータベースの「無題のデータベース」を足す
test('R126・MQ6: find/page-tree の #rename の題名の無いページの例に、データベースの「無題のデータベース」がある', { timeout: 5000 }, () => {
  const ren = ek7Sec(read(fileOf('find/page-tree')), 'rename');
  assert.ok(ren.includes('- 題名の無いページ（一覧で「無題のページ」、議事録は「(無題の議事録)」、データベースは「無題のデータベース」と出るページ）では、欄は空から始まります。'), '#rename の題名の無いページの例にデータベースが無い');
  assert.ok(!ren.includes('議事録は「(無題の議事録)」と出るページ'), '#rename に前の例（データベースの無い文）が残る');
});

// ---------------------------------------------------------------- 0.16.0 Task G の前半（計画の Task G・R127）: 設計書の版の表と D127〜D139・第11回の書き添え、notion-behavior の答え
test('0.16.0 Task G: 設計書の版の表の 0.16.0 の欄・節「利用者が決めたこと（データベース。…）」の D127〜D139（持ち主の言葉は計画の字のまま）・第11回の D1・D3・D4・D7・D8 の書き添え・振り分けの D4、notion-behavior の R-15・X-08・X-10〜X-12・Q-19 と DR-1・DL-1 の項目、計画の R126・R127', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-04-160.md');
  // 版の表の 0.16.0 の欄
  assert.ok(d.includes('| 0.16.0（データベース: `docs/plans/2026-11-04-160.md`。') && d.includes('D113 で 15b より前へ。D127〜D139） |'), '版の表の 0.16.0 の欄に計画と D127〜D139 が無い');
  // 0.16.0 の節: D127〜D139 がちょうど1つずつ、節の中に並ぶ
  const h = '## 利用者が決めたこと（データベース。2026-11-04〜11-13）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  const ids = [...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]);
  assert.deepStrictEqual(ids, Array.from({ length: 13 }, (_, i) => `D${127 + i}`), '0.16.0 の節の D の行が D127〜D139 でない');
  for (const id of ids) assert.strictEqual(d.split('\n').filter((l) => l.startsWith(`| ${id} |`)).length, 1, `設計書に ${id} の行が1つでない`);
  assert.ok(d.indexOf('\n| D113 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.16.0 の節が D113 の節と「作り方」の間に無い');
  // 持ち主の言葉（「…（おすすめ）」）は計画にある字のまま
  const quotes = [...sec.matchAll(/「([^「」]|「[^「」]*(「[^「」]*」[^「」]*)*」)*（おすすめ）」/g)].map((m) => m[0]);
  assert.ok(quotes.length >= 25, `0.16.0 の節の持ち主の答えの字が少ない（${quotes.length}）`);
  for (const q of quotes) assert.ok(plan.includes(q), `設計書の ${q} が計画に無い（持ち主の言葉の字が違う）`);
  for (const k of ['DQ1', 'DQ2', 'DQ3', 'DQ4', 'DQ5', 'DQ6', 'DQ7', 'DQ8', 'DQ9', 'DQ10', 'DQ11', 'M14', 'M15-1', 'M15-4', 'M16', 'MQ1', 'MQ2', 'MQ3', 'MQ4', 'MQ5', 'MQ6']) {
    assert.ok(new RegExp(`${k}(?![0-9-])`).test(sec), `0.16.0 の節に ${k} の答えが無い`);
  }
  // 0.17.0 Task G の前半（計画 docs/plans/2026-11-13-170.md の R83・設計書の直しの案 7）で意図して直した: D135 の行の末に「D135 を閉じた」を書き添えたので、行の末の ` |` までは見ない
  assert.ok(sec.includes('（DQ8「0.17.0 まで「議事録」のまま（おすすめ）」） | 2026-11-06 の D124 で、0.15.1 から見出しは「プライベート」になった（D124 が追い越した）'), 'D135 に D124 が追い越した印が無い');
  // 第11回の行の書き添え（第1c回の D1〜D10 と同じ番号なので、第11回の節の中で見る）
  const a11 = d.indexOf('\n### 第11回 — データベース（表・リスト）\n');
  const s11 = d.slice(a11, d.indexOf('\n### ', a11 + 5)).split('\n');
  const r11 = (k) => { const xs = s11.filter((l) => l.startsWith(`| ${k} |`)); assert.equal(xs.length, 1, `第11回に ${k} の行が1つでない`); return xs[0]; };
  assert.ok(r11('D1').includes('**（0.16.0 の形: データベースはページの行（`kind: \'database\'`）、行は新しい型 `row`。'), '第11回の D1 に 0.16.0 の形が無い');
  assert.ok(r11('D3').includes('**（0.16.0 で全部入れた: D128。ユーザーは人の名前を書く列: D129）**'), '第11回の D3 に書き添えが無い');
  assert.ok(r11('D4').includes('**（0.16.0 はリレーションだけ。ロールアップは 11b: D128。細かい形: D136）**'), '第11回の D4 に書き添えが無い');
  assert.ok(r11('D7').includes('**（0.16.0 で入れた: D130。ホームビューは第17回）**') && r11('D8').includes('**（0.16.0 で入れた: D136）**'), '第11回の D7・D8 に書き添えが無い');
  assert.ok(!r11('D5').includes('0.16.0') && !r11('D9').includes('0.16.0'), '第11回の D5・D9（11b）に 0.16.0 の書き添えがある');
  assert.ok(d.includes('- **11a:** D1〜D4（D4 はリレーションだけ。ロールアップは 11b: 2026-11-04 の 0.16.0 の計画の DQ2 の答え「17種類を入れる（おすすめ）」）'), '振り分けの D4 の書き添え（第2版）が無い');
  // notion-behavior
  const nb = read('docs/plans/notion-behavior.md');
  const nrow = (k) => { const xs = nb.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.equal(xs.length, 1, `notion-behavior に ${k} の行が1つでない`); return xs[0]; };
  assert.ok(nrow('R-15').endsWith('| 11a（設計書 D4）→ 11b（2026-11-04 の 0.16.0 の DQ2「17種類を入れる（おすすめ）」。設計書 D128） |'), 'notion-behavior の R-15 に 11b が無い（食い違い M5）');
  assert.ok(nrow('X-08').includes('**（0.16.0 の形: 計画の決めたこと 52・設計書 D134）** NaTsu の表の中の Ctrl+D は何もしない（下へ埋めるは入れない）。'), 'notion-behavior の X-08 に 0.16.0 の答えが無い');
  for (const k of ['X-10', 'X-11', 'X-12']) assert.ok(nrow(k).includes('（2026-11-09: 持ち主の答え') && nrow(k).includes('計画の R98'), `notion-behavior の ${k} に M15 の答えが無い`);
  assert.ok(nrow('Q-19').includes('**（0.16.0 の形: 公開の資料に無いので作り手が決めた（計画の決めたこと 20・23・24・51）。') && nrow('Q-19').includes('Space で行のページを開く。') && nrow('Q-19').includes('リスト: 下の［＋ 新しい行］で足し、'), 'notion-behavior の Q-19 に 0.16.0 の答えが無い');
  for (let n = 25; n <= 36; n++) nrow(`V-T${n}`);
  for (let n = 10; n <= 13; n++) nrow(`X-${n}`);
  // 計画: MQ6 の答え・R126・R127・今の状態
  for (const r of ['R126', 'R127']) assert.strictEqual(plan.split('\n').filter((l) => l.startsWith(`- **${r}（`)).length, 1, `計画に ${r} が1つでない`);
  assert.ok(plan.includes('- **持ち主の答え（2026-11-13）:「データベースを足す（おすすめ）」。**'), '計画に MQ6 の答えが無い');
  // 0.16.0 Task G の後半（R130）で意図して直した: 計画の頭の今の状態は「Task G 済み・リリースの合図待ち」になり、前半の後の状態はその下に記録として残る
  assert.ok(plan.startsWith(plan.split('\n')[0] + '\n\n> **今の状態（2026-11-13）: Task G 済み・リリースの合図待ち（R127・R130）。**'), '計画の頭の今の状態が Task G 済みでない');
  assert.ok(plan.includes('\n> **Task G の前半の後の状態（2026-11-13。記録）: Task G の前半まで済んだ（R127）。**'), '計画に Task G の前半の後の状態の記録が無い');
});

// ---------------------------------------------------------------- 0.16.0 Task G の後半（計画の Task G・R130）: README の3か所（MQ7）と Ctrl+Shift+N の括弧（MQ10）・計画の R130
test('0.16.0 Task G の後半: README の「画面の使い方」・「ホットキー」・「Claude から議事録を読む（MCP）」にデータベース（MQ7 の3か所の下書きの字のまま）、Ctrl+Shift+N の括弧は「（白紙のページ・議事録・データベースを選ぶ）」（MQ10）。計画に R130 と取り直しの OK', { timeout: 5000 }, () => {
  const readme = read('README.md');
  const use = readme.slice(readme.indexOf('### 画面の使い方'), readme.indexOf('\n### 音声入力'));
  const dbLine = use.split('\n').filter((l) => l.startsWith('- **データベース（0.16.0 から）:**'));
  assert.strictEqual(dbLine.length, 1, 'README の「画面の使い方」にデータベースの1行が無い');
  assert.ok(use.indexOf('- **ゴミ箱（0.15.0 から）:**') < use.indexOf(dbLine[0]) && use.indexOf(dbLine[0]) < use.indexOf('- **ページのアイコン（0.15.0 から）:**'), 'データベースの1行が「ゴミ箱（0.15.0 から）」の次に無い');
  for (const w of ['1行が1ページの表を作れます。', '`Ctrl+Shift+N` の［データベース］',   // 0.17.0 IH-1（rv58 軽い 6）で意図して変えた: 項目の頭の絵文字を外した
    '［中にデータベースを作る］', '`/データベース`', '`/リンクドビュー`', 'ID とリレーションです。',
    'サブアイテムで行の下に行をぶら下げられます。', 'データベースはサイドバーの木に表のアイコンで並び、行は出ません（行は検索の窓で見つかります）。',   // 0.17.0 IH-1 で意図して変えた: 絵文字の印を表のアイコンの言い方に
    '1つのデータベースに 1万行まで（ヘルプの「データベース」）。']) {
    assert.ok(dbLine[0].includes(w), `README のデータベースの1行に「${w}」が無い`);
  }
  const app = read('src/renderer/app.html');
  for (const m of dbLine[0].matchAll(/［([^］]+)］/g)) {
    const n = m[1].replace(/^[^\p{L}\p{N}]+\s*/u, '');
    assert.ok(app.includes(n), `README の［${m[1]}］がアプリに無い`);
  }
  const keys = readme.slice(readme.indexOf('### ホットキー'), readme.indexOf('\n## ', readme.indexOf('### ホットキー')));
  assert.ok(keys.includes('`Ctrl+Shift+N` … 新しいページ（白紙のページ・議事録・データベースを選ぶ）、'), 'README の Ctrl+Shift+N の括弧が MQ10 の字でない');
  assert.ok(!readme.includes('白紙のページか議事録を選ぶ'), 'README に前の Ctrl+Shift+N の説明が残る');
  const ctrlW = keys.split('\n').find((l) => l.startsWith('- `Ctrl+W` …'));
  // 0.17.0 Task G の後半（2026-11-17 の持ち主の答え 2・R104）で意図して直した: この文の後ろに 0.17.0 の表のキーの文が続く（README の下書きの 5）ので、行の末でなく
  // 行の中にあるかを見る（意図「Ctrl+W の行に表のキーの文」は同じ。0.17.0 の文は「0.17.0 Task G の後半」のテストが見る）
  assert.ok(ctrlW && ctrlW.includes('（要約とメモの行の近道も）。データベースの表のセルを選んでいるときのキー（↑↓←→・`Tab`・`Enter`・`Esc`・`Space` で行のページを開く・`Ctrl+C`／`Ctrl+V`）も、同じ一覧にあります（0.16.0 から）。'), 'README の Ctrl+W の行に表のキーの文が無い');
  assert.ok(require('../src/shortcuts').SHORTCUTS.some((r) => r.where === 'データベースの表のセルを選んでいるとき'), '近道の一覧にデータベースの表の見出しが無い');
  const mcp = readme.slice(readme.indexOf('### Claude から議事録を読む（MCP）'), readme.indexOf('\n## ', readme.indexOf('### Claude から議事録を読む（MCP）')));
  const blank = '- **白紙のページと中のページ（0.15.0 から）:**';
  // 0.18.0 Task G（計画 docs/plans/2026-11-18-180.md の Task G「README の「Claude との連携」に書き戻しと戻し方」・CR156）で意図して変えた: 0.18.0 で Claude が行を
  // 絞り込んで読み、足し、直せるようになったので、「後の版で」「書き換えません」の2文を 0.18.0 の形にした（読む形の前半は 0.16.0 の字のまま）
  const dbMcp = '- **データベース（0.16.0 から）:** データベースも Claude から読めます（列の名前と種類と、最初のビューの並べ替えの順で 100 行まで）。0.18.0 から、Claude は列の名前の条件と並べ替えで行を絞り込んで読め、頼んだときは行を足し、行の題名とセルを直します（「議事録」には行を足しません。列とデータベースは書き換えません）。';
  assert.ok(mcp.includes(dbMcp), 'README の MCP の節にデータベースの1行が無い');
  assert.strictEqual(mcp.split('\n')[mcp.split('\n').findIndex((l) => l.startsWith(blank)) + 1], dbMcp, 'MCP の節のデータベースの1行が「白紙のページと中のページ（0.15.0 から）」の次に無い');
  for (const t of [dbLine[0], dbMcp, ctrlW]) assert.ok(!/notion/i.test(t), 'README の 0.16.0 の文に参考にしたアプリの名前がある');
  // 計画: R130 と今の状態
  const plan = read('docs/plans/2026-11-04-160.md');
  assert.strictEqual(plan.split('\n').filter((l) => l.startsWith('- **R130（')).length, 1, '計画に R130 が1つでない');
  assert.ok(plan.includes('持ち主が「OK」（2026-11-13。言葉はそのまま）と答えた'), '計画に持ち主の取り直しの OK が無い');
  assert.ok(plan.includes('**（2026-11-13: 済み。前半を済ませた（R127）。後半は、'), '計画の Task G が済みでない');
});

// ---------------------------------------------------------------- 0.16.0 持ち主の答え MQ10（2026-11-13。R128）: Ctrl+Shift+N の説明にデータベース
test('R128・MQ10: Ctrl+Shift+N の説明は「新しいページを作る（白紙のページ・議事録・データベースを選ぶ）」（SHORTCUTS・画面の写し・ヘルプの近道の表）。前の説明はどこにも無い', { timeout: 5000 }, () => {
  const want = '新しいページを作る（白紙のページ・議事録・データベースを選ぶ）';
  const { SHORTCUTS } = require('../src/shortcuts');
  assert.strictEqual(SHORTCUTS.find((r) => r.keys === 'Ctrl+Shift+N').what, want, 'SHORTCUTS の Ctrl+Shift+N の説明が答えの字でない');
  assert.ok(read('src/renderer/app.html').includes(`{ keys: 'Ctrl+Shift+N', what: '${want}', where: '窓のどこでも', codes: [] },`), '画面の写しの Ctrl+Shift+N の説明が答えの字でない');
  assert.ok(read(fileOf('settings/hotkeys')).includes(`| [[Ctrl+Shift+N]] | ${want} |`), 'ヘルプの近道の表の Ctrl+Shift+N の説明が答えの字でない');
  for (const f of ['src/shortcuts.js', 'src/renderer/app.html', fileOf('settings/hotkeys')]) assert.ok(!read(f).includes('白紙のページか議事録を選ぶ'), `${f} に前の説明が残る`);
});

// ---------------------------------------------------------------- 0.17.0 IH-1（計画 docs/plans/2026-11-13-170.md の Task IH-1・画面の文「ヘルプ（IH-1）」「ヘルプ（第3部。IH-1）」「出典」・
// IV-4 のヘルプの1文・rv58 軽い 6（R38））: ヘルプと README をアイコンの言い方に。新しい記事 find/minutes-db・find/tasks
const IH1_REFS = ['find/page-look', 'find/page-tree', 'find/database', 'find/delete-and-backups', 'start/overview', 'summary/edit-summary', 'record/start-stop', 'find/minutes-db', 'find/tasks'];
// アイコンの色（計画 docs/plans/2026-12-26-icon-color.md・D243）で意図して変えた: find/page-look の文（タブ・［外す］が無くなり、出典は Lucide の1文）
const IH1_SAY = [   // 画面の文（承認済み: IQ13「この文で作る（おすすめ）」）の字のまま
  ['find/page-look', 'ページの頭の大きなアイコン（選んでいないときは、議事録はマイク、白紙のページは書類、データベースは表のアイコン）を押します。'],
  ['find/page-look', '色を付けたいときは、下の色の丸を押します。今のアイコンにすぐ色が付き、並びのアイコンもその色になります。窓は開いたままです。'],
  ['find/page-look', '上の欄に名前かよみを打つと絞れます（「しょるい」「ショルイ」「書類」のどれでも書類のアイコンが出ます）。'],
  ['find/page-look', '［アイコンと色をリセット］ を押すと、選んでいない元のアイコンに戻り、窓が閉じます。'],
  ['find/page-look', 'ページのアイコンと画面の飾りの絵は、Lucide（https://lucide.dev 。ISC License。一部は Feather の MIT License）を元に、NaTsu が日本語の名前を付け、線の色と太さを画面に合わせて使っています。'],
  ['find/database', 'サイドバーの「プライベート」の ［＋］ で作ったページは、本文が空の間、ページのいちばん下の ［データベース］ でデータベースにできます（題名はそのまま。付けていたアイコンは外れ、表のアイコンになります。Ctrl+Z で白紙のページに戻すと、アイコンも戻ります）。'],
  ['find/database', 'サイドバーでは、データベースの ▸ を開くと、ビューが1行ずつ並び、押すとそのビューで開きます。'],
  ['find/minutes-db', '録音した議事録は、サイドバーのいちばん上の「議事録」データベースに入ります。'],
  ['find/minutes-db', '0.17.0 に更新して初めて起動したときに、それまでの議事録をまとめて移しました（ページの中に置いた議事録はそのままです）。移す前に控えを取っています。'],
  ['find/minutes-db', '「議事録」の表の列は、名前・日付・作成者・参加者・要約です。日付・作成者・要約は議事録から自動で入り、表では変えられません。要約の列には、AI の要約の最初の要点が出ます。'],
  ['find/minutes-db', '「議事録」は初めからロックしています。ロック中は消せず、列を足せません。ロックを外すと消せます。'],
  ['find/minutes-db', '前の版（0.16.0）に戻すと、議事録はサイドバーの「議事録」の ▸ の下に並びます。'],
  ['find/tasks', '議事録の ToDo に乗せると出る ［タスクにする］ で、「タスク管理」に行ができます。担当と期限は ToDo に書いてあるときだけ入ります。'],
  // 0.18.2 TD-3（計画 docs/plans/2026-11-28-182.md の決めたこと 6・「意図して変えるテスト」）で意図して変えた: 「タスク管理」は初めて［タスクにする］を押したときにできる1文を足し、
  // 「マイタスク」の開き方の文をそれに合わせた（前は「サイドバーの「タスク管理」の ▸ から開けます。」）
  // 0.18.2 点検の直し（計画 docs/plans/2026-11-28-182.md の CR9）で意図して変えた: 「初めて押したとき」でなく「「タスク管理」が無いとき」（消した後にもう一度押したときと、
  // Claude にタスクを作らせたときもできる）
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: 「Claude にタスクを作らせたときも」→「AI にタスクを作らせたときも」
  ['find/tasks', '「タスク管理」が無いときに ［タスクにする］ を押すと（AI にタスクを作らせたときも）、サイドバーの「議事録」の下にできます。'],
  ['find/tasks', 'タスクにした ToDo には ［タスクを開く］ が出ます。ToDo とタスクの済みは、それぞれで付けます。'],
  ['find/tasks', '「マイタスク」には、担当に「自分」があり、済んでいないタスクが期限の順に並びます。サイドバーにできた「タスク管理」の ▸ から開けます。'],
  ['find/tasks', 'データベースの ［＋ 新しい行］ の横の ▾ で、行のテンプレートを作り、既定にできます。'],
  ['summary/edit-summary', 'コールアウトの印は、画面では電球の線の絵で出ますが、写して貼ると 💡 の字になります。'],
  ['record/start-stop', '録音した議事録は、サイドバーのいちばん上の「議事録」データベースに入ります。'],
];
test('IH-1: 承認された画面の文（ヘルプ・出典・コールアウトの1文）が記事に字のままある。直した記事の ［…］ はアプリにある文字だけで、updated は 2026-11-15 から。pre は使わない。Notion の名前が無い', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  for (const [ref, say] of IH1_SAY) assert.ok(read(fileOf(ref)).includes(say), `${ref} に承認の文が無い: ${say.slice(0, 40)}`);
  for (const ref of IH1_REFS) {
    const a = articles.find((x) => x.ref === ref);
    assert.ok(a, `${ref} の記事が無い（site.json の分類にも）`);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-15', `${ref}: updated を直した日にしていない`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
    assert.ok(!/notion/i.test(a.text), `${ref}: Notion の名前がある`);
  }
  const pl = read(fileOf('find/page-look'));
  assert.ok(pl.includes('## アイコンの出典'), 'find/page-look の末に「アイコンの出典」の節が無い');
  assert.ok(!pl.slice(pl.indexOf('## アイコンの出典') + 5).includes('\n## '), '「アイコンの出典」が末の節でない');
  // 決めたこと 59・R51: 移し替えを元に戻す道は書かない
  assert.ok(!read(fileOf('find/minutes-db')).includes('控えから戻す'), 'find/minutes-db に戻す道を書いた');
});

test('IH-1・rv58 軽い 6: 記事と README に、絵文字で書いた既定のアイコン（🎙️・📄・🗃️）が無い（画面はアイコンの絵。写しの「📄 題名」は記事に書いていない）。README の「新しいページ」の項目は今の字', { timeout: 5000 }, () => {
  for (const a of articles) assert.ok(!/🎙|📄|🗃/u.test(a.text), `${a.ref}: 絵文字の既定のアイコンが残る: ${(a.text.match(/.{0,20}(?:🎙|📄|🗃).{0,20}/u) || [''])[0]}`);
  const readme = read('README.md');
  assert.ok(!/🎙|📄|🗃/u.test(readme), `README に絵文字の既定のアイコンが残る: ${(readme.match(/.{0,20}(?:🎙|📄|🗃).{0,20}/u) || [''])[0]}`);
  assert.ok(readme.includes('［白紙のページ］か［議事録（録音の前のページ）］'), 'README の「新しいページ」の項目が今の字でない');
  for (const say of IH1_SAY.filter(([ref]) => ref === 'find/page-look').slice(4).map((x) => x[1])) assert.ok(readme.includes(say), 'README に出典の文が無い');
});

test('IH-1: site.json の find の database の次に minutes-db・tasks。HELP_ARTICLES も同じ並び。find の説明に「議事録」データベースとタスク管理', { timeout: 5000 }, () => {
  const find = site.categories.find((c) => c.id === 'find');
  const i = find.articles.indexOf('database');
  assert.deepStrictEqual(find.articles.slice(i, i + 3), ['database', 'minutes-db', 'tasks']);
  assert.ok(find.description.includes('「議事録」データベース') && find.description.includes('タスク管理'), 'find の説明に新しい記事の中身が無い');
  assert.ok(read('src/mainlib.js').includes("'find/database', 'find/minutes-db', 'find/tasks', 'find/page-look'"), 'HELP_ARTICLES に新しい記事が無い');
});

// ---------------------------------------------------------------- 0.17.0 Task G の前半（計画 docs/plans/2026-11-13-170.md の Task G・「設計書の直しの案」・R83）
// 設計書の版の表と D140〜D152・「全体を通して守ること」のアイコンの出どころ・U2・H2・第11回 D1・第12回 TP1〜TP4・K・D135 の書き添え、notion-behavior の 2026-11-14 の画面の動き
test('0.17.0 Task G: 設計書の版の表の 0.17.0 の欄・節「利用者が決めたこと（アイコンの版・…）」の D140〜D152（持ち主の言葉は計画の字のまま）・全体を通して守ることのアイコンの出どころ・U2・H2・第11回 D1・TP1〜TP4・K・D135 の書き添え、notion-behavior の SC-01〜SC-08・X-14・X-15・N-27・V-T37・V-T38、計画の R83', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-13-170.md');
  // 全体を通して守ること（設計書の直しの案 1）
  const head = d.slice(0, d.indexOf('\n---\n'));
  assert.ok(head.includes('アイコンは Lucide の線の絵・自作の SVG・前に付けた絵文字。出典と手を加えた所を `src/licenses/page-icons.txt` とヘルプに書く（D243）。'), '全体を通して守ることにアイコンの出どころが無い');
  assert.ok(!d.includes('アイコンは絵文字か自作の SVG。'), '全体を通して守ることに前のアイコンの文が残る');
  // 版の表の 0.17.0 の欄（直しの案 2）。後ろの版はずらさない
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  // 0.17.0 Task NX-6（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」・設計書の直しの案 9・11）で意図して直した: 版の表の 0.17.0 の欄に「（と、実機との違いの直し: D153〜D158。…）」を足し、末を D158 までにした
  assert.ok(ver.includes('| 0.17.0（テンプレートとタスク管理: `docs/plans/2026-11-13-170.md`。D113（と、アイコンの版・データベースの作り方とサイドバーのビューの行: D140〜。2026-11-13 の持ち主の答え IQ1）') && ver.includes('D140〜D158） | 0.18.0（MCP の書く道具と残り。'), '版の表の 0.17.0 の欄に計画と D140〜D158 が無い');
  // 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の CR45・M1）で意図して変えた: 0.19.0 の欄に中身と D102〜D104・D212 を書いた（中身は下の 0.19.0 Task G のテストが見る）。0.19.0 と 1.0.0 の並びは同じ
  // 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の「設計書の直しの案」・D213）で意図して変えた: 0.19.0 と 1.0.0 の間にメモの画像の 0.20.0 の欄が入った
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の EA-2・D214）で意図して変えた: 0.20.0 と 1.0.0 の間に 0.21.0 の欄が入った
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の D216〜D219）で意図して変えた: 0.21.0 と 1.0.0 の間に試しの版 0.22.0 の欄が入った
  assert.ok(/ \| 0\.19\.0（配布用の公開リポジトリと Electron の入れ替え。[^|]*D102〜D104・D212） \| 0\.20\.0（メモの画像を PC の中だけで前倒し。[^|]*D213） \| 0\.21\.0（ローカル AI を最初の起動で自動で取り込む[^|]*D214[^|]*） \| 0\.22\.0（試しの版: [^|]*D216〜D219[^|]*） \| 1\.0\.0 \|/.test(ver), '後ろの版がずれた');
  // 0.17.0 の節: D140〜D152 がちょうど1つずつ、0.16.0 の節と「作り方」の間に並ぶ
  const h = '## 利用者が決めたこと（アイコンの版・データベースの作り方・テンプレートとタスク管理。2026-11-09〜11-15）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  const ids = [...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]);
  // 0.17.0 Task NX-6（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」・設計書の直しの案 9・11）で意図して直した: 第4部の D153〜D158 を足して 19 行（意図「0.17.0 の節の D の行がちょうど1つずつ並ぶ」は残す）
  assert.deepStrictEqual(ids, Array.from({ length: 19 }, (_, i) => `D${140 + i}`), '0.17.0 の節の D の行が D140〜D158 でない');
  for (const id of ids) assert.strictEqual(d.split('\n').filter((l) => l.startsWith(`| ${id} |`)).length, 1, `設計書に ${id} の行が1つでない`);
  assert.ok(d.indexOf('\n| D139 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.17.0 の節が D139 の後と「作り方」の間に無い');
  // 持ち主の言葉（「…（おすすめ）」と、おすすめと違う答え・頼みの言葉）は計画にある字のまま
  const quotes = [...sec.matchAll(/「([^「」]|「[^「」]*(「[^「」]*」[^「」]*)*」)*（おすすめ）」/g)].map((m) => m[0]);
  assert.ok(quotes.length >= 40, `0.17.0 の節の持ち主の答えの字が少ない（${quotes.length}）`);
  for (const q of quotes) assert.ok(plan.includes(q), `設計書の ${q} が計画に無い（持ち主の言葉の字が違う）`);
  for (const q of ['「アイコンの版に入れる」', '「0.17.0 のテンプレートと一緒に」', '「60 種すべて」', '「既定だけ電球の線のアイコンに」', '「Notion と同じく外す」', '「今の Notion と同じ 5 列」',
    '「Material Symbols で補ってください。」', '「Notionはどうなっている？」']) {
    assert.ok(sec.includes(q) && plan.includes(q), `0.17.0 の節に ${q} が無い（または計画の字と違う）`);
  }
  for (const k of ['IQ1', 'IQ2', 'IQ3', 'IQ4', 'IQ5', 'IQ6', 'IQ7', 'IQ8', 'IQ9', 'IQ10', 'IQ11', 'IQ12', 'IQ13', 'IQ14', 'IQ15', 'IQ16', 'IQ17', 'RQ1', 'RQ2', 'RQ3', 'RQ4', 'SQ1',
    'TQ1', 'TQ2', 'TQ2b', 'TQ3', 'TQ4', 'TQ5', 'TQ6', 'TQ7', 'TQ8', 'TQ9', 'TQ10', 'TQ11', 'TQ12', 'TQ13', 'TQ14', 'rv59 重要 3', 'rv59 重要 4', 'rv60 重要 4', 'rv60 軽い 1', 'rv60 軽い 3']) {
    assert.ok(new RegExp(`${k}(?![0-9b])`).test(sec), `0.17.0 の節に ${k} の答えが無い`);
  }
  // 書き添え（直しの案 3・4・6・7・8）
  const one = (k, within) => { const xs = (within || d).split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.equal(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  assert.ok(one('U2').includes('**（2026-11-13 の 0.17.0 で足した: D140）アイコンのタブ（デジタル庁の絵が先・足りない絵は Material Symbols）を先に開き、既定のアイコンもアイコン（D142）**'), 'U2 に書き添えが無い');
  assert.ok(one('H2').endsWith('**（D145）データベースの行を開くとビューの行** |'), 'H2 に書き添えが無い');
  const a11 = d.indexOf('\n### 第11回 — データベース（表・リスト）\n');
  assert.ok(one('D1', d.slice(a11, d.indexOf('\n### ', a11 + 5))).endsWith('**（D144）空の白紙のページの［データベース］でデータベースにできる** |'), '第11回の D1 に書き添えが無い');
  assert.ok(one('TP1').endsWith('**（D147・D148）「議事録」の列は 名前・日付・作成者・参加者・要約（TQ2）・タスク管理の「議事録」は片側のリレーション（TQ2b）** |'), 'TP1 に書き添えが無い');
  assert.ok(one('TP2').includes('**（D150）') && one('TP4').endsWith('**（D151）個人の要約タイプはスペースを作る段階B の回で（TQ12 の答え）** |'), 'TP2・TP4 に書き添えが無い');
  assert.ok(one('TP3').includes('**（D146）「議事録」はページのまま `parent_id` を「議事録」データベースにする（行の型にしない）。移し替えは確かめ済みの控えの後の1つのトランザクション（actor `system`）・起動のたびの見回り・「議事録」データベースは消せない（TQ7・D152）** |'), 'TP3 に書き添えが無い');
  assert.ok(one('K').endsWith('**（D149）アクション一覧は残す（TQ9 の答え）** |'), 'K に書き添えが無い');
  assert.ok(one('D135').endsWith('（D124 が追い越した）。2026-11-14: 0.17.0 でも見出しは「プライベート」のまま（0.17.0 の計画の決めたこと 56）。D135 を閉じた |'), 'D135 を閉じた印が無い');
  assert.ok(one('D152').includes('計画の R66'), 'D152 に R66（持ち主が画面で確かめるまで決めない）が無い');
  // notion-behavior（2026-11-14 の画面の動き: 日付と方法・写真と名前を入れない）
  const nb = read('docs/plans/notion-behavior.md');
  const nrow = (k) => one(k, nb);
  const c22 = nb.slice(nb.indexOf('\n## 22. 持ち主の PC の Notion の画面で確かめた動き（2026-11-14）\n'), nb.indexOf('\n## 項目の数\n'));
  assert.ok(c22.length > 100 && c22.includes('**確かめた日と方法:** 2026-11-14。') && c22.includes('アプリの中身（コード・内部のデータ・通信）は調べていない') && c22.includes('写真に写った名前（ワークスペース・ページ・人）は、この文書にもリポジトリにも入れない'), 'notion-behavior に 22 章（日付と方法）が無い');
  assert.deepStrictEqual([...c22.matchAll(/^\| (SC-\d+) \|/gm)].map((m) => m[1]), Array.from({ length: 8 }, (_, i) => `SC-0${i + 1}`), '22 章の項目が SC-01〜SC-08 でない');
  assert.ok(!/\.(png|jpe?g)\b/i.test(c22), '22 章に写真のファイルの名前がある');
  for (const k of ['N-27', 'V-T37', 'V-T38', 'X-14', 'X-15', 'CP', 'CD', 'DT', '22']) nrow(k);
  assert.ok(nrow('A-02').includes('（2026-11-14 の画面: SC-03。0.17.0 の形: 設計書 D140・D142）') && nrow('N-26').includes('SC-04') && nrow('N-25').includes('SC-07'), 'notion-behavior の A-02・N-25・N-26 に画面の動きの書き添えが無い');
  // 0.17.0 Task NB-4（計画 docs/plans/2026-11-13-170.md の「意図して変えるテスト」・決めたこと 93・94）で意図して直した: 第5部で実機（OB・OB2）の 29 項目と
  // X-16〜X-34 を足し、NB-5 で X-35〜X-38 を足したので、数の字を今の数にした（意図「項目の数が行と合う」は NB-1 の数えるテストが行を数えて引き継ぐ）
  // 0.17.0 点検 4（rv61 軽い 5・R101）で意図して直した: X-39 を足したので X の数の字を 39 にした（意図「項目の数が行と合う」は NB-1 の数えるテストが引き継ぐ）
  // 0.18.0 XN-6（計画 docs/plans/2026-11-18-180.md の決めたこと 67・「意図して変えるテスト」）で意図して直した: X-40〜X-44 を足して「X 44 件」に（意図「項目の数が行の数と合う」は残す）
  assert.ok(nb.includes('N 30・Q-S 12・A 10・V-T 44・R 27・J 25 で、**計 313 項目**') && nb.includes('SC 8 件') && nb.includes('X 44 件'), 'notion-behavior の項目の数が合わない');
  // 計画: R83・今の状態
  assert.strictEqual(plan.split('\n').filter((l) => l.startsWith('- **R83（')).length, 1, '計画に R83 が1つでない');
  // 0.17.0 Task G の後半（R105）で意図して直した: 計画の頭の今の状態は「Task G 済み・リリースの合図待ち」になり、前半の後の状態はその下に記録として残る
  assert.ok(plan.startsWith(plan.split('\n')[0] + '\n\n> **今の状態（2026-11-17）: Task G 済み・リリースの合図待ち（R83・R102〜R105）。**'), '計画の頭の今の状態が Task G 済みでない');
  assert.ok(plan.includes('\n> **Task G の前半の後の状態（2026-11-15。記録）: Task G の前半まで済んだ（R83）。**'), '計画に Task G の前半の後の状態の記録が無い');
});

// ---------------------------------------------------------------- 0.17.0 Task G の後半（計画 docs/plans/2026-11-13-170.md の Task G・R104）
// README: 2026-11-17 に持ち主が「このまま入れる（おすすめ）」と答えた下書きの6か所（サイドバー・アイコンと見た目・データベースの下の3行・メモの行の下の1行・
// ホットキーの表のキー・MCP のリンクを写す道）と、答え 3「字だけにする（おすすめ）」の［検索］［設定］［ゴミ箱］
test('0.17.0 Task G の後半: README の「画面の使い方」に 0.17.0 の4行（［＋］のページをデータベースに・ビューの行／「議事録」データベース／ロック・タスク管理・行のテンプレート／行の編集の決まり）・アイコンの選びのタブとコールアウトの印・サイドバーの「議事録」、ホットキーの表のキー、MCP の［リンクを写す］の道。［🔍 検索］［⚙️ 設定］［🗑️ ゴミ箱］はどこにも無く字だけ。計画に R104', { timeout: 5000 }, () => {
  const readme = read('README.md');
  const use = readme.slice(readme.indexOf('### 画面の使い方'), readme.indexOf('\n### 音声入力'));
  const rows = use.split('\n');
  const at = (head) => { const i = rows.findIndex((l) => l.startsWith(head)); assert.ok(i >= 0, `README の「画面の使い方」に「${head}」の行が無い`); return i; };
  // データベース（0.16.0 から）の下に 0.17.0 の3行、メモの行の下に行の編集の決まり
  const db = at('- **データベース（0.16.0 から）:**');
  assert.deepStrictEqual([at('- **［＋］のページをデータベースに・ビューの行（0.17.0 から）:**'), at('- **「議事録」データベース（0.17.0 から）:**'), at('- **ロック・タスク管理・行のテンプレート（0.17.0 から）:**')], [db + 1, db + 2, db + 3], 'データベースの下の 0.17.0 の3行の並び');
  assert.strictEqual(at('- **行の編集の決まり（0.17.0 から）:**'), at('- **メモの行（0.14.0 から）:**') + 1, '行の編集の決まりがメモの行の次に無い');
  for (const [head, words] of [
    ['- **サイドバー:**', ['上から［検索］・［＋ 新しい議事録］・「プライベート」の一覧', '（ゴミ箱に何かあるときは［ゴミ箱］も）', '録音した議事録は、一覧のいちばん上の「議事録」データベースに入ります（0.17.0 から）。',
      '議事録の行に乗せると、日付・長さ・要約の有無と会議の種類（選んだか決まったときだけ）が出ます。']],   // R104: 木に残る議事録の行の title（rowTitle）と合う
    ['- **［＋］のページをデータベースに・ビューの行（0.17.0 から）:**', ['ページのいちばん下の［データベース］でデータベースにできます', '`Ctrl+Z` で白紙のページに戻すと、アイコンも戻ります', 'ビューが1行ずつ並び']],
    ['- **「議事録」データベース（0.17.0 から）:**', ['移す前に控えを取ります', '表の列は名前・日付・作成者・参加者・要約', '「議事録」は初めからロックしています。', '前の版（0.16.0）に戻すと']],
    ['- **ロック・タスク管理・行のテンプレート（0.17.0 から）:**', ['［データベースをロック］', '［タスクにする］', '［タスクを開く］', '「マイタスク」', '［＋ 新しい行］の横の ▾']],
    ['- **行の編集の決まり（0.17.0 から）:**', ['見出しで `Enter` を押した後の行はテキストになり', 'コールアウトの文の途中や末尾で `Enter` を押すと', 'トグル見出しならまずふつうの見出しに戻し', '`Ctrl+A` は2回目でページの行を全部選びます（空の行では1回目で）', '区切り線は ⠿ の［変換 ▸］には無く']],
    ['- **ページのアイコン（0.15.0 から）:**', ['線のアイコンを日本語の名前とよみで探せ、10 の色から選べます', '元のアイコン（議事録はマイク、白紙のページは書類、データベースは表）', '本文のコールアウトの印は、画面では電球の線のアイコンで出ます（写して貼ると 💡 の字です）。']],
  ]) {
    const line = rows[at(head)];
    for (const w of words) assert.ok(line.includes(w), `README の「${head}」の行に「${w}」が無い`);
  }
  assert.ok(!use.includes('絵文字の選び（約 500。'), 'README に前のアイコンの選びの文が残る');
  // 長さの分からない会議（計画 docs/plans/2026-12-27-minutes-import.md）で意図して変えた: 長さ 0 は出さない
  // 木に残る議事録の行に乗せたときの title（R104: 下書きの書き添えの「確かめていない」文をコードで確かめた）
  const app = read('src/renderer/app.html');
  assert.ok(/function rowTitle\(p\) \{[\s\S]{0,600}const parts = \[String\(p\.date \|\| ''\)\];\s*if \(Number\(p\.durationSec\) > 0\) parts\.push\(fmtDur\(Number\(p\.durationSec\)\)\);[^\n]*\s*if \(!p\.hasSummary\) parts\.push\('要約なし'\);[\s\S]{0,200}if \(def\) parts\.push\(def\.label\);/.test(app), '議事録の行の title が日付・長さ・要約なし・会議の種類でない');
  for (const m of rows.slice(db + 1, db + 4).concat(rows[at('- **行の編集の決まり（0.17.0 から）:**')]).join('\n').matchAll(/［([^］]+)］/g)) assert.ok(app.includes(m[1]), `README の［${m[1]}］がアプリに無い`);
  // ホットキーの表のキーと MCP
  const keys = readme.slice(readme.indexOf('### ホットキー'), readme.indexOf('\n## ', readme.indexOf('### ホットキー')));
  const ctrlW = keys.split('\n').find((l) => l.startsWith('- `Ctrl+W` …'));
  assert.ok(ctrlW && ctrlW.endsWith('も、同じ一覧にあります（0.16.0 から）。0.17.0 から、セルを書いている間の `Esc` は書いた文字を決め（日付の欄で打ちかけた日付も入ります）、続けて押すとセル → 行 → 選びなし の順に外れます。`Tab` は行の末で次の行の頭のセルへ移ります（書いている間も）。`Esc` で行を選んだ後も、`Ctrl+Z` で元に戻せ、↑↓ で上・下の行の頭のセルへ、`Enter` でその行の頭のセルへ移ります。'), 'README の Ctrl+W の行の末に 0.17.0 の表のキーの文が無い');
  assert.ok(readme.includes('ページの「···」の［リンクを写す］や、「議事録」の表で行の頭のチェックを入れて押す［リンクを写す］（0.17.0 から）で写したリンクを Claude への頼みに貼ると、その会議を読ませられます。'), 'README の MCP の節に「議事録」の表の［リンクを写す］が無い');
  assert.ok(!readme.includes('左の一覧の見出しの［···］の［ページを選ぶ］で選んだ会議の［リンクを写す］'), 'README に前のリンクを写す道が残る');
  // 答え 3: 画面の印は線のアイコンなので、README は字だけ
  for (const w of ['［🔍 検索］', '［⚙️ 設定］', '［🗑️ ゴミ箱］']) assert.ok(!readme.includes(w), `README に「${w}」が残る（答え 3: 字だけ）`);
  for (const w of ['［検索］（Ctrl+P）', '［設定］は、今のページの上に開きます。', '［検索］か `Ctrl+P` で開きます。', 'サイドバーに［ゴミ箱］が出て']) assert.ok(readme.includes(w), `README に「${w}」が無い`);
  assert.ok(!/notion/i.test(use + keys), 'README の 0.17.0 の文に参考にしたアプリの名前がある');
  // 計画: R104 と 2026-11-17 の答え
  const plan = read('docs/plans/2026-11-13-170.md');
  assert.strictEqual(plan.split('\n').filter((l) => l.startsWith('- **R104（')).length, 1, '計画に R104 が1つでない');
  assert.ok(plan.includes('\n## 問答の答え（2026-11-17。Task G の後半の画面・CHANGELOG と README の下書き・README の印の字・データベースの検索の欄の 🔍）\n'), '計画に 2026-11-17 の答えの節が無い');
});

// ---------------------------------------------------------------- 0.17.0 Task NB-1（第5部。計画 docs/plans/2026-11-13-170.md の決めたこと 90〜94・F215）
// notion-behavior に本物の Notion の結果（2026-11-14 の OB・2026-11-16 の OB2）を取り込む。今の行は消さず後ろへ足すだけ
const nbDoc = () => read('docs/plans/notion-behavior.md');
const nbRows = (nb, k) => nb.split('\n').filter((l) => l.startsWith(`| ${k} |`));
const nbRow = (nb, k) => { const xs = nbRows(nb, k); assert.strictEqual(xs.length, 1, `notion-behavior に ${k} の行が1つでない（${xs.length}）`); return xs[0]; };
const nbCells = (row) => row.split(' | ').map((c) => c.replace(/^\| | \|$/g, ''));

test('0.17.0 Task NB-1・F215: 出典（冒頭の決まりに画面の外から見て分かる動き・出典の一覧に OB と OB2）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const head = nb.slice(0, nb.indexOf('\n---\n'));
  assert.ok(head.includes('と、画面の外から見て分かる動き（設計書の決まりのとおり。実機で確かめた日と版は出典の一覧）'), '冒頭の出典の決まりに実機の字が無い（決めたこと 90）');
  assert.ok(head.includes('Notion のアプリのコードは落とさない・ほどかない・のぞかない。'), '冒頭の出典の決まりの今の字が消えた');
  const src = nb.slice(nb.indexOf('\n## 出典の一覧\n'), nb.indexOf('\n## 章と回の対応\n'));
  const ob = nbRows(src, 'OB');
  assert.strictEqual(ob.length, 1, '出典の一覧に OB の行が1つでない');
  assert.ok(ob[0].includes('`docs/plans/notion-behavior-observed-2026-11-14.md`') && ob[0].includes('7.43.1') && ob[0].includes('2026-11-14') && ob[0].includes('Windows'), 'OB の行に文書の名前・版・日が無い');
});

test('0.17.0 Task NB-1・F215: Q の答え（Q-01〜Q-19・Q-22〜Q-24 に実機 2026-11-14 の答え・Q-20・Q-21 は確かめていない）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const ids = Array.from({ length: 24 }, (_, i) => `Q-${String(i + 1).padStart(2, '0')}`);
  for (const id of ids) {
    const row = nbRow(nb, id);
    if (id === 'Q-20' || id === 'Q-21') assert.ok(row.includes('（実機では確かめていない: OB）'), `${id} に「実機では確かめていない」が無い`);
    else assert.ok(row.includes('（実機 2026-11-14: OB）'), `${id} に実機の答えが無い`);
  }
});

test('0.17.0 Task NB-1・F215: 足した項目（OB の 16 項目がちょうど1つずつで出典は OB・K-25 の出典に OB）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  for (const id of ['B-21', 'B-22', 'B-23', 'M-14', 'S-14', 'S-15', 'H-14', 'D-08', 'N-28', 'N-29', 'Q-S12', 'A-10', 'V-T39', 'V-T40', 'V-T41', 'R-26']) {
    const c = nbCells(nbRow(nb, id));
    assert.ok(c[c.length - 2].split(', ').includes('OB'), `${id} の出典の列に OB が無い`);
  }
  const k25 = nbCells(nbRow(nb, 'K-25'));
  assert.deepStrictEqual(k25[k25.length - 2].split(', '), ['KB', 'OB'], 'K-25 の出典に OB が無い');
});

test('0.17.0 Task NB-1・F215: 違いの行（20章の X が X-01〜X-38 で、X-16〜X-30 は D1〜D15 と NQ1 の答え。NB-5 の X-35〜X-38 はまだ比べていなかった動きで、持ち主に問う）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const c20 = nb.slice(nb.indexOf('\n## 20. '), nb.indexOf('\n## 21. '));
  const xs = [...c20.matchAll(/^\| (X-\d+) \|/gm)].map((m) => m[1]);
  // 0.17.0 Task NB-5 で X-35〜X-38 を足した（まだ比べていなかった Q-04・Q-05・Q-09・Q-17。Q-15 は同じだったので足さない）
  // 0.17.0 点検 4（rv61 軽い 5・R101）で意図して直した: V-T44 の末の文の X-39 を足した（意図「20章の X が番号の順にそろう」は残す）
  // 0.18.0 XN-6（計画 docs/plans/2026-11-18-180.md の決めたこと 67・「意図して変えるテスト」）で意図して直した: X-40〜X-44 を足した（意図「20章の X が番号の順にそろう」は残す）
  assert.deepStrictEqual(xs, Array.from({ length: 44 }, (_, i) => `X-${String(i + 1).padStart(2, '0')}`), '20章の X の行が X-01〜X-44 でない');
  for (const [id, q, code] of [['X-35', 'Q-04', '`TYPE_PAUSE_MS`'], ['X-36', 'Q-05', '`fromPlain`'], ['X-37', 'Q-09', '`stepRow`'], ['X-38', 'Q-17', '`app.html`']]) {
    const row = nbRow(nb, id);
    assert.ok(row.includes(`（${q}。`) && row.includes(code) && row.includes('持ち主に問う') && !row.includes('0.17.0 で直す'), `${id} に ${q}・今のコード・持ち主に問う、が無い（0.17.0 では直さない）`);
  }
  for (let n = 1; n <= 15; n++) {
    const row = nbRow(nb, `X-${n + 15}`);
    assert.ok(row.includes(`（D${n}。`), `X-${n + 15} に D${n} が無い`);
    assert.ok(row.includes('NQ1「編集と表のキーを直す（おすすめ）」'), `X-${n + 15} に NQ1 の答えが無い`);
    if ([8, 12, 13, 14, 15].includes(n)) assert.ok(row.includes('今のまま') && !row.includes('0.17.0 で直す'), `X-${n + 15}（D${n}）が「今のまま」でない`);
    else assert.ok(row.includes('0.17.0 で直す（2026-11-15 の持ち主の答え）'), `X-${n + 15}（D${n}）が「0.17.0 で直す」でない`);
  }
  assert.ok(nbRow(nb, 'X-26').includes('`app.html`') && nbRow(nb, 'X-30').includes('いつも出る'), 'X-26・X-30 に調べたコードの形が無い');
});

test('0.17.0 Task NB-1・F215: 2026-11-16 の確かめ（出典 OB2・Q の答え・13 の項目・X-31〜X-34）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const src = nb.slice(nb.indexOf('\n## 出典の一覧\n'), nb.indexOf('\n## 章と回の対応\n'));
  const ob2 = nbRows(src, 'OB2');
  assert.strictEqual(ob2.length, 1, '出典の一覧に OB2 の行が1つでない');
  assert.ok(ob2[0].includes('`docs/plans/notion-behavior-observed-2026-11-16.md`') && ob2[0].includes('2026-11-16'), 'OB2 の行に文書の名前と日が無い');
  for (const [id, s] of [['Q-01', 'S5・S12'], ['Q-02', 'S1〜S5'], ['Q-12', 'S6'], ['Q-14', 'S8'], ['Q-19', 'S7・S9〜S11']]) {
    assert.ok(nbRow(nb, id).includes(`（実機 2026-11-16: OB2 の ${s}`), `${id} に 2026-11-16 の答え（${s}）が無い`);
  }
  for (const id of ['D-09', 'D-10', 'D-11', 'T-06', 'B-24', 'B-25', 'B-26', 'P-08', 'V-T42', 'V-T43', 'V-T44', 'R-27', 'N-30']) {
    const c = nbCells(nbRow(nb, id));
    assert.ok(c[c.length - 2].split(', ').includes('OB2'), `${id} の出典の列に OB2 が無い`);
  }
  assert.ok(nbRow(nb, 'N-30').includes('2026-11-16 に確かめた'), 'N-30 に確かめた日が無い');
  for (const id of ['X-31', 'X-32', 'X-33', 'X-34']) nbRow(nb, id);
  assert.ok(nbRow(nb, 'X-32').includes('OQ1「今のまま表の外へ（おすすめ）」') && nbRow(nb, 'X-33').includes('OQ2「Notion と同じく打った日付を入れる（おすすめ）」') && nbRow(nb, 'X-34').includes('OQ3「今のままチェックなし（おすすめ）」'), 'X-32〜X-34 に OQ1〜OQ3 の答えが無い');
});

test('0.17.0 Task NB-1・F215: 項目の数（章ごとに行を数えた数・計・SC・X・Q が「項目の数」の節と同じ）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const sec = nb.slice(nb.indexOf('\n## 項目の数\n'));
  const line = sec.split('\n').find((l) => l.startsWith('- 動きの項目: '));
  assert.ok(line, '「項目の数」に動きの項目の行が無い');
  const said = [...line.slice(0, line.indexOf('で、')).matchAll(/(Q-S|V-T|[A-Z]) (\d+)/g)].map((m) => [m[1], Number(m[2])]);
  const keys = ['K', 'M', 'B', 'S', 'H', 'D', 'T', 'P', 'F', 'L', 'U', 'V', 'N', 'Q-S', 'A', 'V-T', 'R', 'J'];
  const rowRe = (k) => (k.includes('-') ? new RegExp(`^\\| ${k}\\d+ \\|`, 'gm') : new RegExp(`^\\| ${k}-\\d+ \\|`, 'gm'));
  const counted = keys.map((k) => [k, (nb.match(rowRe(k)) || []).length]);
  assert.deepStrictEqual(said, counted, '「項目の数」の章ごとの数が行の数と違う');
  const total = counted.reduce((a, [, n]) => a + n, 0);
  assert.ok(line.includes(`**計 ${total} 項目**`), `「項目の数」の計が行の数（${total}）と違う`);
  assert.strictEqual(total, 313, '動きの項目が決めたこと 94 の 313 でない');
  const count = (re) => (nb.match(re) || []).length;
  assert.ok(sec.includes(`SC ${count(/^\| SC-\d+ \|/gm)} 件`), 'SC の数が違う');
  assert.ok(sec.includes(`X ${count(/^\| X-\d+ \|/gm)} 件`), 'X の数が違う');
  assert.ok(sec.includes(`Q ${count(/^\| Q-\d+ \|/gm)} 件`), 'Q の数が違う');
});

test('0.17.0 Task NB-1・F215: 前の版の行を壊さない（0.15.0〜0.17.0 の Task G が見る行は 66c9686 の字が頭からそのまま残り、末の回の列も同じ・22章は1字も同じ）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const crypto = require('node:crypto');
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  // 66c9686 の docs/plans/notion-behavior.md から取った: [id, 末の列の前までの長さ, その字の sha256 の頭 16 字, 末の列]
  // アイコンの色（D243）で意図して変えた: X-14・A-02 は出典の列の前に書き添えたので、書き添えの前までの字を見る
  const OLD = [['X-02', 264, 'e145fd0ce7d8ef6d', ' | 3 |'], ['X-08', 232, 'daaa1691b8a9253d', ' | 2a・11a |'], ['X-10', 390, '3256eba72a619a0c', ' | 11a |'],
    ['X-11', 185, '057e51549ba74bda', ' | 11a |'], ['X-12', 219, '87cff620a35c41fa', ' | 11a |'], ['X-13', 489, 'd7bc243a40c25c05', ' | 11a・17 |'],
    ['X-14', 208, '44a236c01096a62e', ' | 0.17.0 |'], ['X-15', 174, '88b0b69b14730028', ' | 0.17.0 |'], ['Q-16', 456, '4a5253d0c3a41468', ' | 5・17 |'],
    ['Q-19', 443, '0cea5773e96da4f4', ' | 11a |'], ['Q-21', 176, 'c0899928d1ca6f76', ' | 3 |'], ['Q-24', 177, '2bc371b27e4cf368', ' | 17 |'],
    ['N-03', 42, 'b3e0db793293e801', ' | 17（プライベートの分は 0.15.1（D124・D125）） |'], ['N-04', 77, 'c95a7285f9581fc1', ' | 17（チームスペース・共有は 7b。プライベートの分は 0.15.1（D124・D125）） |'],
    ['N-05', 80, '34e0e81b35011949', ' | 17（並べ方と出す数のプライベートの分は 0.15.1（D124・D125）。セクションの上下の移動は 17 のまま） |'],
    ['N-06', 63, '99bf54b8acd11bfb', ' | 17（プライベートの分は 0.15.1（D124・D125）） |'], ['N-09', 69, 'a4f52eaa614a96f3', ' | 5（行の「…」のプライベートの分は 0.15.1（D124・D125）） |'],
    ['N-10', 46, '08239ba50fa5c099', ' | 5（プライベートの分は 0.15.1（D124・D125）） |'], ['N-25', 148, '55f8708fc89c71ca', ' | 17 |'], ['N-26', 153, '39c1b988a349dfba', ' | 11a |'],
    ['N-27', 162, '06816105b563212a', ' | 5・11a |'], ['A-02', 198, '9a7bd8e16012470a', ' | 3（画像は 16） |'],
    ['R-15', 54, 'fd89bc96030eaa76', ' | 11a（設計書 D4）→ 11b（2026-11-04 の 0.16.0 の DQ2「17種類を入れる（おすすめ）」。設計書 D128） |'],
    ['V-T37', 76, 'e0e02904ca0659e6', ' | 11a（0.17.0: 設計書 D144。NaTsu は［データベース］の1つ） |'], ['V-T38', 135, '222db62ede5057ed', ' | 12（0.17.0: 設計書 D150） |']];
  for (const [id, len, sha, tail] of OLD) {
    const row = nbRow(nb, id);
    assert.strictEqual(h(row.slice(0, len)).slice(0, 16), sha, `${id} の前の字が頭から残っていない`);
    assert.ok(row.endsWith(tail), `${id} の末の列が変わった`);
  }
  // 0.17.1 Task OD-4（計画 docs/plans/2026-11-18-171.md の「意図して変えるテスト」）で意図して直した: 23 章（OB3）を 22 章の後ろへ移したので、
  // 範囲の終わりを「項目の数」の前から 23 章の頭の前に（22 章の字と sha256 は変えない）
  const c22 = nb.slice(nb.indexOf('\n## 22. '), nb.indexOf('\n---\n\n## 23. '));
  assert.strictEqual(h(c22), '528c544f5b6515271523d5dcb810bbc663fb627478f8bcbb52cabc26d1158219', '22章の字が変わった（R66 の「確かめていないこと」の字も消さない）');
});

// ---------------------------------------------------------------- 0.17.0 Task NX-6（第4部。計画 docs/plans/2026-11-13-170.md の「設計書の直しの案」9〜11・F214）
test('0.17.0 Task NX-6: 設計書の D153〜D158（持ち主の言葉は計画の字のまま）・E4・E10 の書き添え・版の表の 0.17.0 の欄、notion-behavior の違いの行の 0.17.0 の形、ヘルプの記事に前の決まりの字が無い', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-13-170.md');
  const rowOf = (text, k) => { const xs = text.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.strictEqual(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  const h = '## 利用者が決めたこと（アイコンの版・データベースの作り方・テンプレートとタスク管理。2026-11-09〜11-15）';
  const at = d.indexOf(`\n${h}\n`);
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  for (let n = 153; n <= 158; n += 1) {
    const r = rowOf(sec, `D${n}`);
    assert.ok(r.includes('NQ1「編集と表のキーを直す（おすすめ）」') && r.includes('「0.17.0 にその直しも入れる」'), `D${n} に持ち主の言葉が無い`);
  }
  for (const [k, w] of [['D153', '決めたこと 78・79'], ['D154', '決めたこと 80'], ['D155', '決めたこと 81'], ['D156', '決めたこと 82'], ['D157', '決めたこと 83・84'], ['D158', '決めたこと 85〜87']]) assert.ok(rowOf(sec, k).includes(w), `${k} に計画の ${w} が無い`);
  assert.ok(rowOf(sec, 'D153').includes('コールアウトの末尾の Enter') && rowOf(sec, 'D158').includes('OQ1') && rowOf(sec, 'D158').includes('OQ2'), 'D153・D158 に第6版の答えが無い');
  for (const q of ['NQ1「編集と表のキーを直す（おすすめ）」', '「0.17.0 にその直しも入れる」']) assert.ok(plan.includes(q), `計画に ${q} が無い`);
  assert.ok(rowOf(d, 'E4').endsWith('2026-11-15・11-16 の持ち主の答えと Notion の画面の確かめ）** |') && rowOf(d, 'E4').includes('D154・D155: 0.17.0 から'), 'E4 に D154・D155 の書き添えが無い');
  assert.ok(rowOf(d, 'E4').includes('D153: 見出しの後はテキスト・コールアウトの末尾の Enter は中にテキストの行'), 'E4 に D153 の書き添えが無い');
  assert.ok(rowOf(d, 'E10').endsWith('**（D157: トグルをテキストに変えても子は中に残る）** |'), 'E10 に D157 の書き添えが無い');
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  assert.ok(ver.includes('2026-11-13 の持ち主の答え IQ1）（と、実機との違いの直し: D153〜D158。2026-11-15 の持ち主の答え）。') && ver.includes('D140〜D158） | 0.18.0（MCP の書く道具と残り。'), '版の表の 0.17.0 の欄に実機との違いの直しが無い');
  const nb = read('docs/plans/notion-behavior.md');
  for (const [k, ds] of [['X-16', 'D153'], ['X-17', 'D154'], ['X-18', 'D154'], ['X-19', 'D155'], ['X-20', 'D156'], ['X-21', 'D157'], ['X-22', 'D157'], ['X-24', 'D158'], ['X-25', 'D158'], ['X-26', 'D158'], ['X-31', 'D153・D154'], ['X-32', 'D158'], ['X-33', 'D158'], ['X-34', 'D153']]) {
    assert.ok(rowOf(nb, k).includes(`（0.17.0 の形: 設計書 ${ds}）`), `notion-behavior の ${k} に 0.17.0 の形（${ds}）が無い`);
  }
  for (const f of ['summary/edit-summary', 'settings/hotkeys', 'find/database']) {
    const t = read(`help/articles/${f}.md`);
    for (const old of ['見出しの後は箇条書き', '2回目はその行を', '書いた文字を捨てる', '区切り線は選べません', '区切り線にできません', 'もう一度押すとその行を選び']) assert.ok(!t.includes(old), `${f} に前の決まりの字「${old}」が残る`);
  }
  const es = read('help/articles/summary/edit-summary.md');
  assert.ok(es.includes('箇条書き・ToDo・番号付き・トグル・引用は、まずテキストの行に戻します。トグル見出しは、まずふつうの見出しに戻し、中の行はその下に並びます。見出し・コールアウト・テキストの行は、すぐ上の行の終わりにつなぎます。'), 'edit-summary の Backspace の文が OQ6 の承認の字でない');
  // 0.17.0 点検 4（rv61 軽い 6。計画 docs/plans/2026-11-13-170.md の R101）で意図して直した: 持ち主の答え「「文の途中や末尾で」と足す（おすすめ）」（2026-11-17）の字。
  // 文のあるコールアウトの頭の Enter は上の外に空の行ができる（R37 の形）ので「中で押すと」を「文の途中や末尾で押すと」にした（意図「Enter の文が承認の字」は残す）
  assert.ok(es.includes('後ろの行は同じ型です（見出しと引用の後はテキスト）。コールアウトの文の途中や末尾で押すと、コールアウトの中にテキストの行ができます。'), 'edit-summary の Enter の文が rv61 軽い 6 の承認の字でない');
  assert.ok(!es.includes('コールアウトの中で押すと'), 'edit-summary に前の Enter の字が残る');
  assert.ok(es.includes('1回目は行の文字を全部、2回目はページの行を全部選びます。空の行では、1回目でページの行を全部選びます。'), 'edit-summary の Ctrl+A の文が OQ7 の承認の字でない');
});

// ---------------------------------------------------------------- 0.17.0 点検 4（rv61。計画 docs/plans/2026-11-13-170.md の R101・「問答の答え（2026-11-17。点検 4 の rv61 の問いと XQ1〜XQ4）」）
test('0.17.0 点検 4（rv61 軽い 4・軽い 5・XQ1〜XQ4）: 設計書の D152 は R66 を確かめた形・D154 の題に決めたこと 96・後の版の D159〜D162（持ち主の言葉は計画の字のまま）、notion-behavior の X-39（V-T44 の末の文）と X-35〜X-38 の答え', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-13-170.md');
  const nb = read('docs/plans/notion-behavior.md');
  const rowOf = (text, k) => { const xs = text.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.strictEqual(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  // 軽い 4
  const d152 = rowOf(d, 'D152');
  assert.ok(d152.includes('親ごとゴミ箱へ入る今の動き（計画の R66）は、2026-11-16 に確かめ、今の形のまま（D158 の後・決めたこと 95）') && !d152.includes('確かめるまで変えない'), 'D152 が R66 を確かめた形でない');
  assert.ok(rowOf(d, 'D154').startsWith('| D154 | **行頭の Backspace の順は Notion の画面のとおり（確かめていない場面は NaTsu の決まり: 決めたこと 96）**（'), 'D154 の題に決めたこと 96 が無い');
  // XQ1〜XQ4（後の版）: 0.17.0 の節の後・「作り方」の前の節に D159〜D162
  const h = '## 利用者が決めたこと（後の版で Notion に合わせる編集の動きと検索の窓。2026-11-17）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > d.indexOf('\n| D158 |') && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), `設計書の節「${h}」が D158 の後・「作り方」の前に無い`);
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  // 0.18.0 の計画の初版（docs/plans/2026-11-18-180.md の「意図して変えるテスト」の末から2つ目の行）で意図して直した: 2026-11-18 の持ち主の答え
  // 「0.18.0 に一緒に入れる」を D163 としてこの節に足した（D159〜D162 の行の末の書き添えを足しても、各行の XQ の答え・X の番号・「後の版」は残る: 下の for）
  assert.deepStrictEqual([...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]), ['D159', 'D160', 'D161', 'D162', 'D163'], '後の版の節の D の行が D159〜D163 でない');
  assert.ok(rowOf(sec, 'D163').includes('「0.18.0 に一緒に入れる」') && rowOf(sec, 'D163').includes('`docs/plans/2026-11-18-180.md`'), 'D163 に 2026-11-18 の答えと 0.18.0 の計画が無い');
  for (const k of ['D159', 'D160', 'D161', 'D162']) assert.ok(rowOf(sec, k).endsWith('**（2026-11-18: 0.18.0 で作る: D163）** |'), `${k} に 0.18.0 の書き添えが無い`);
  const qa = plan.slice(plan.indexOf('\n## 問答の答え（2026-11-17。点検 4 の rv61 の問いと XQ1〜XQ4）\n'));
  assert.ok(qa.length > 100 && qa.indexOf('\n## ', 5) > 0, '計画に「問答の答え（2026-11-17。…）」の節が無い');
  const qsec = qa.slice(0, qa.indexOf('\n## ', 5));
  for (const [k, xq, ans, x] of [['D159', 'XQ1', '「約 0.5 秒にする」', 'X-35'], ['D160', 'XQ2', '「Notion と同じ 1 つの文にする」', 'X-36'], ['D161', 'XQ3', '「後の版で Notion に合わせる（おすすめ）」', 'X-37'], ['D162', 'XQ4', '「開いたままにする（おすすめ）」', 'X-38']]) {
    const r = rowOf(sec, k);
    assert.ok(r.includes(`${xq}${ans}`) && r.includes(x) && r.includes('後の版'), `${k} に ${xq} の答え・${x}・後の版が無い`);
    assert.ok(qsec.includes(ans), `計画の答えの節に ${xq} の答え ${ans} が無い`);
    assert.ok(rowOf(nb, x).includes(`**（2026-11-17 の持ち主の答え: ${xq}${ans}）**`) && rowOf(nb, x).includes(`設計書 ${k}`), `notion-behavior の ${x} に ${xq} の答えが無い`);
  }
  for (const q of ['「Enter と同じく中に作る（おすすめ）」', '「「文の途中や末尾で」と足す（おすすめ）」']) assert.ok(qsec.includes(q), `計画の答えの節に rv61 の答え ${q} が無い`);
  // 軽い 5: X-39（V-T44 の末の文）
  const x39 = rowOf(nb, 'X-39');
  assert.ok(x39.includes('V-T44') && x39.includes('`dbAddRow`') && x39.includes('後の版で持ち主に問う') && x39.endsWith(' | OB2 | 11a |'), 'X-39 に V-T44・今のコード・後の版で問う、が無い');
  // 0.18.0 XN-6（計画 docs/plans/2026-11-18-180.md の決めたこと 67・「意図して変えるテスト」）で意図して直した: X-40〜X-44 を足して「X 44 件」に（意図「項目の数が行の数と合う」は残す）
  assert.ok(nb.includes('X 44 件'), '項目の数の X が 44 件でない');
});

// ---------------------------------------------------------------- 0.17.1 Task OD-4（計画 docs/plans/2026-11-18-171.md の OD-4・M5）
// 0.17.1 Task OD-5（計画の第3版。N171-6 の結果）で意図して直した: 23 章に 2026-11-21 の MC-09・MC-10（出典 OB4）を足したので、行を MC-01〜MC-10・
// 出典を OB3（MC-01〜MC-08）と OB4（MC-09・MC-10）に、23 章の見出しの日を「2026-11-20・11-21」にし、出典の一覧の OB4 も見る
test('0.17.1 Task OD-4: notion-behavior の 23 章（OB3・OB4）は 22 章の後ろ・「項目の数」の前にあり、行が MC-01〜MC-10 で出典が OB3（MC-01〜MC-08）と OB4（MC-09・MC-10）。「項目の数」の MC の数が行の数と同じ・画像のファイルの名前が無い・出典の一覧に OB3 と OB4 が1つずつ。0.16.0 の計画の R78 に 0.17.1 の書き添え', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const a22 = nb.indexOf('\n## 22. 持ち主の PC の Notion の画面で確かめた動き（2026-11-14）\n');
  const a23 = nb.indexOf('\n## 23. 持ち主の PC の Notion の画面で確かめた動き（2026-11-20・11-21。メニューと窓の閉じ方）\n');
  const aCount = nb.indexOf('\n## 項目の数\n');
  assert.ok(a22 > 0 && a23 > a22 && aCount > a23, '23 章が 22 章の後ろ・「項目の数」の前に無い');
  assert.strictEqual(nb.indexOf('\n## ', a22 + 5), a23, '22 章と 23 章の間にほかの章がある');
  const c23 = nb.slice(a23, aCount);
  const rows = [...c23.matchAll(/^\| (MC-\d+) \|.*\| (\S+) \| 0\.17\.1 \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepStrictEqual(rows, Array.from({ length: 10 }, (_, i) => [`MC-${String(i + 1).padStart(2, '0')}`, i < 8 ? 'OB3' : 'OB4']), '23 章の行が MC-01〜MC-10（出典 OB3・OB4・回 0.17.1）でない');
  assert.strictEqual((nb.match(/^\| MC-\d+ \|/gm) || []).length, 10, '23 章の外に MC の行がある');
  assert.ok(nb.slice(aCount).includes(`MC ${rows.length} 件`), '「項目の数」の MC の数が行の数と違う');
  assert.ok(!/\.(png|jpe?g|gif|webp)\b/i.test(c23), '23 章に画像のファイルの名前がある');
  assert.ok(!c23.includes('**置き場所:**'), '23 章に「置き場所」の段落が残る（22 章の後ろへ移した）');
  const ob3 = nbRows(nb, 'OB3');
  assert.strictEqual(ob3.length, 1, '出典の一覧に OB3 の行が1つでない');
  assert.ok(ob3[0].includes('`docs/plans/notion-behavior-observed-2026-11-20.md`') && ob3[0].includes('2026-11-20'), 'OB3 の行に置き場所と日付が無い');
  const ob4 = nbRows(nb, 'OB4');
  assert.strictEqual(ob4.length, 1, '出典の一覧に OB4 の行が1つでない');
  assert.ok(ob4[0].includes('`docs/plans/notion-behavior-observed-2026-11-21.md`') && ob4[0].includes('2026-11-21'), 'OB4 の行に置き場所と日付が無い');
  assert.ok(nbRow(nb, 'MC-10').includes('`/` メニュー') && nbRow(nb, 'MC-10').includes('閉じて、押した所も動く'), 'MC-10 に / メニューの外の押しの形が無い');
  const r78 = read('docs/plans/2026-11-04-160.md').split('\n').filter((l) => l.startsWith('- **R78（DV-3）設定の窓:**'));
  assert.strictEqual(r78.length, 1, '0.16.0 の計画に R78 の行が1つでない');
  assert.ok(r78[0].includes('0.17.1 で替えた') && r78[0].includes('docs/plans/2026-11-18-171.md') && r78[0].includes('決めたこと 11'), 'R78 に 0.17.1 の書き添えが無い（M5）');
});

// ---------------------------------------------------------------- 0.17.1 Task G（計画 docs/plans/2026-11-18-171.md の Task G・R32・「問答の答え（2026-11-22。Task G）」）
// 設計書の版の表の 0.17.1 の書き添え（「計画。持ち主の承認待ち」を外し D164〜D171。置き場所は 0.17.0 の欄の「D140〜D158）」の前のまま）と、節「利用者が決めたこと（メニューと窓の閉じ方。…）」の
// D164〜D171（持ち主の言葉は計画の字のまま）、計画の答えの節と今の状態
// 0.17.1 Task OD-5（計画の第3版）で意図して直した: PQ171-11 の答えの D172（第3版の承認 PQ171-12 を添えた）を足したので、範囲を D164〜D172 に。計画の PQ171-11 の答えの節も見る
test('0.17.1 Task G: 設計書の版の表の 0.17.1 の書き添えに D164〜D172（承認待ちの字は無い）・節「利用者が決めたこと（メニューと窓の閉じ方。…）」の D164〜D172 は D162 の節の後と「作り方」の間に1つずつ並び、持ち主の言葉は計画の字のまま、計画に Task G と PQ171-11 の答えの節と今の状態', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-18-171.md');
  const rowOf = (text, k) => { const xs = text.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.strictEqual(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  // 版の表: 0.17.1 の書き添えは 0.17.0 の欄の「D140〜D158）」の前（0.17.0 Task G・NX-6 のテストが見る字は変えない）
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  assert.ok(ver.includes('直しの版 0.17.1: メニューと窓を、外を押すと閉じる・Esc で閉じる・開くのは1つにする（浮く窓の閉じ方を1つの仕組みにまとめる。`docs/plans/2026-11-18-171.md`。2026-11-18 の持ち主の報告。D164〜D172）。D140〜D158） | 0.18.0（MCP の書く道具と残り。'), '版の表の 0.17.1 の書き添えに D164〜D172 が無い');
  assert.ok(!ver.includes('承認待ち'), '版の表に「計画。持ち主の承認待ち」が残る');
  // 節と D の行
  const h = '## 利用者が決めたこと（メニューと窓の閉じ方。直しの版 0.17.1。2026-11-19〜11-22）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  assert.ok(d.indexOf('\n| D162 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.17.1 の節が D162 の後と「作り方」の間に無い');
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  const ids = [...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]);
  assert.deepStrictEqual(ids, Array.from({ length: 9 }, (_, i) => `D${164 + i}`), '0.17.1 の節の D の行が D164〜D172 でない');
  for (const id of ids) assert.strictEqual(d.split('\n').filter((l) => l.startsWith(`| ${id} |`)).length, 1, `設計書に ${id} の行が1つでない`);
  // 持ち主の言葉は計画にある字のまま（問いごとの行）
  for (const [k, qs] of [
    ['D164', ['PQ171-1「0.17.1 として先に出す（おすすめ）」']],
    ['D165', ['PQ171-2「1 つの仕組みで全部の窓（おすすめ）」']],
    ['D166', ['PQ171-3「Notion の画面で確かめて合わせる（おすすめ）」']],
    ['D167', ['PQ171-4「閉じる（おすすめ）」', 'PQ171-6「ほかのメニューと同じ「閉じるだけ」」']],
    ['D168', ['PQ171-7「「閉じるだけ」にそろえる（おすすめ）」']],
    ['D169', ['PQ171-8「確かめず仮の形に決める」']],
    ['D170', ['PQ171-10「捨てる（おすすめ）」']],
    ['D171', ['「このままでよい（おすすめ）」', '「G を今作り、出すのは N171-6 の後（おすすめ）」']],
    ['D172', ['PQ171-11「/ だけ Notion に合わせる（おすすめ）」', 'PQ171-12「この第3版でよい（おすすめ）」']],
  ]) {
    const r = rowOf(sec, k);
    for (const q of qs) {
      assert.ok(r.includes(q), `${k} に ${q} が無い`);
      const word = q.slice(q.indexOf('「'));
      assert.ok(plan.includes(`| ${word} |`), `${k} の ${word} が計画の答えの表の字に無い`);
    }
  }
  assert.ok(rowOf(sec, 'D165').includes('`popStack`') && rowOf(sec, 'D165').includes('`popPush`'), 'D165 が今のコードの帳面の名前（popStack・popPush）で書いていない（M16）');
  assert.ok(rowOf(sec, 'D167').includes('0.16.0 の計画の R78'), 'D167 に 0.16.0 の R78 を替えたことが無い');
  assert.ok(rowOf(sec, 'D168').includes('N171-6') && rowOf(sec, 'D171').includes('N171-6'), 'D168・D171 に N171-6 の後に出すことが無い');
  assert.ok(rowOf(sec, 'D172').includes('D168 の例外') && rowOf(sec, 'D172').includes('MC-10') && rowOf(sec, 'D172').includes('決めたこと 23'), 'D172 に D168 の例外・MC-10・決めたこと 23 が無い');
  const q11 = plan.indexOf('\n## 問答の答え（2026-11-22。PQ171-11）\n');
  assert.ok(q11 > plan.indexOf('\n## 問答の答え（2026-11-22。CHANGELOG の直し）\n') && q11 < plan.indexOf('\n## Notion の画面で確かめたこと（2026-11-21。N171-6）\n'), '計画に PQ171-11 の答えの節が CHANGELOG の直しの節の後に無い');
  // 計画: Task G の答えの節（言葉はそのまま）と今の状態・R32・M15
  const qh = '\n## 問答の答え（2026-11-22。Task G）\n';
  const qa = plan.indexOf(qh);
  assert.ok(qa > plan.indexOf('\n## 問答の答え（2026-11-22。PQ171-10）\n') && qa < plan.indexOf('\n## Notion の画面で確かめたこと（2026-11-20。N171-1〜N171-4）\n'), '計画に Task G の答えの節が PQ171-10 の節の後に無い');
  const qsec = plan.slice(qa, plan.indexOf('\n## ', qa + 5));
  for (const w of ['| 「このままでよい（おすすめ）」 |', '| 「G を今作り、出すのは N171-6 の後（おすすめ）」 |', '「0.17.1 の更新の説明（CHANGELOG）の下書きです。この字のままでよいですか？」', '「版を 0.17.1 に上げる作業（Task G）と、Notion の画面の確かめ N171-6 の順番はどうしますか？」', '「N171-6 を待たずに G もリリースもする」']) {
    assert.ok(qsec.includes(w), `計画の Task G の答えの節に ${w} が無い`);
  }
  assert.ok(plan.startsWith(plan.split('\n')[0] + '\n\n> **今の状態（2026-11-22）: Task G 済み'), '計画の頭の今の状態が Task G 済みでない');
  assert.ok(plan.includes('\n> **Task G の前の状態（2026-11-22。記録）: 第2版。持ち主が承認した'), '計画に Task G の前の状態の記録が無い');
  for (const k of ['R32', 'M15', 'M16']) assert.strictEqual(plan.split('\n').filter((l) => l.startsWith(`- **${k}（`)).length, 1, `計画に ${k} が1つでない`);
});

// ---------------------------------------------------------------- 0.18.0 CH-1（計画 docs/plans/2026-11-18-180.md の決めたこと 52・画面の文）
// 直した記事: Claude から読む・書き戻す（MCP）・全体像・ページを消す・戻す（Claude の変更の控え）・データベース（Claude から読む・足す・直す）・できること
const CH1_REFS = ['start/claude-mcp', 'start/overview', 'find/delete-and-backups', 'find/database', 'start/what-natsu-does'];
test('CH-1: 直した記事の ［…］ はアプリにある文字だけで、updated は 2026-11-23 から。pre は使わない。Notion の名前が無い。「読むだけで、書き換えません」がどの記事にも無い', { timeout: 5000 }, () => {
  const app = L.appLabelText(ROOT);
  for (const ref of CH1_REFS) {
    const a = articles.find((x) => x.ref === ref);
    assert.ok(a, `${ref} の記事が無い（site.json の分類にも）`);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-23', `${ref}: updated を直した日にしていない`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
    assert.ok(!/notion/i.test(a.text), `${ref}: Notion の名前がある`);
  }
  for (const a of articles) assert.ok(!/読むだけで、書き換えません|Claude はデータベースを読むだけ/.test(a.text), `${a.ref}: 書き換えないという前の文が残る`);
});

test('CH-1: start/claude-mcp の題は「Claude から議事録を読む・書き戻す（MCP）」。書き戻し・名前の直し・ToDo とタスク・白紙のページ・データベースの問い合わせと行・戻す・指示書・閉じているときは読むだけ・道具が増えたら起動し直す・許し・議事録の中の頼みでは書かない・消すことはしない・10 回分', { timeout: 5000 }, () => {
  const a = articles.find((x) => x.ref === 'start/claude-mcp');
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: 記事は Claude デスクトップと ChatGPT の両方の記事（題は「Claude や ChatGPT から…」）。書き戻しと戻しの字は「AI」（［AI の変更を戻す］・
  // 「NaTsu を閉じている間は、AI は読むだけ」・議事録の上の行「要約: AI（書き戻し）」（AQ2212-13・AQ2212-15 で絵文字なし））
  assert.strictEqual(metaOf(a).title, 'Claude や ChatGPT から議事録を読む・書き戻す（MCP）');
  const t = a.text;
  for (const w of ['write_summary', 'fix_names', 'update_action_item', 'make_task', 'create_page', 'append_to_page', 'query_database', 'add_database_row', 'update_database_row',
    'NaTsu を閉じている間は、AI は読むだけ', '消すことはしません', '［AI の変更を戻す］', '10 回分', '起動し直して', '許し', '議事録の文の中', '「＋」', '「要約: AI（書き戻し）」']) {
    assert.ok(t.includes(w), `start/claude-mcp に ${w} が無い`);
  }
  for (const id of ['write', 'undo', 'prompts', 'closed']) assert.ok(t.includes(`{#${id}}`), `start/claude-mcp に {#${id}} の節が無い`);
  assert.ok(!/後の版で/.test(t), 'start/claude-mcp に「後の版で」が残る');
  // 削除と戻すの記事・データベースの記事・全体像・できること
  const del = read(fileOf('find/delete-and-backups'));
  for (const w of ['［AI の変更を戻す］', '10 回分', '取り消した会議', 'ゴミ箱']) assert.ok(del.includes(w), `find/delete-and-backups に ${w} が無い`);   // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた
  assert.ok(del.includes('{#claude}'), 'find/delete-and-backups に {#claude} の節が無い');
  const db = read(fileOf('find/database'));
  assert.ok(db.includes('{#claude}') && db.includes('query_database') && db.includes('add_database_row') && db.includes('update_database_row'), 'find/database に Claude から読む・足す・直すの節が無い');
  assert.ok(read(fileOf('start/overview')).includes('頼んだときは書き戻します'), 'start/overview の Claude デスクトップの段が今の形でない');
  assert.ok(read(fileOf('start/what-natsu-does')).includes('頼んだときは書き戻します'), 'start/what-natsu-does の Claude の節が今の形でない');
  // site.json の「はじめに」の説明
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: 「はじめに」の説明は記事の題と同じく「Claude や ChatGPT から議事録を読む・書き戻す」
  assert.ok(site.categories.find((c) => c.id === 'start').description.includes('Claude や ChatGPT から議事録を読む・書き戻す'), 'site.json の「はじめに」の説明に Claude と ChatGPT の書き戻しが無い');
});

// ---------------------------------------------------------------- 0.18.0 Task XN-6（計画 docs/plans/2026-11-18-180.md の決めたこと 67・設計書の直しの案 6）
// notion-behavior の違いの行に 0.18.0 の形（X-23・X-27〜X-30・X-35〜X-38）・X-40〜X-44・24 章の OC の行の括弧を答えの形に。
// 設計書の第2回（E2・E3・E4・E5・E7・E8）・第3回の検索パレット（U1）・第5回の行のメニュー（H2）・第17回 L6 の書き添え。
// ヘルプの記事の ↑↓・/ メニュー・見出し4・貼り付け・Ctrl+Z・行のメニューと［複製］（字は計画の「画面の文」の XN-6 の行）
const plan180 = () => read('docs/plans/2026-11-18-180.md');
// 持ち主の答え（計画の「問答の答え」の字のまま）
const XN6_AQ = {
  AQ10: '保存は2秒のまま（おすすめ）', AQ11: '並びを合わせ、［複製］を足す（おすすめ）', AQ12: '4 段にする（おすすめ）', AQ13: 'Notion に合わせる（おすすめ）',
  AQ14: '外す（おすすめ）', AQ15: '乗せたとき・フォーカスだけ（おすすめ）', AQ17: '記録して後の版で問う（おすすめ）', AQ21: 'Notion と同じ（おすすめ）',
  AQ22: '今のまま（おすすめ）', AQ23: '区切らない（おすすめ）', AQ24: '確定ごとに区切る（おすすめ）', AQ25: 'Notion と同じ（おすすめ）', AQ26: '後ろに開く（おすすめ）',
  AQ27: '複製できるようにする（おすすめ）', AQ28: '0.18.0 では1つ（おすすめ）', AQ29: '5つ目で閉じる（おすすめ）', AQ30: 'Notion に合わせる（おすすめ）', AQ32: '外す（おすすめ）',
};
const aqWords = (k) => `${k} (a)「${XN6_AQ[k]}」`;

test('XN-6: 持ち主の答えの字（このテストが使う AQ の字）は計画の「問答の答え」の表の字のまま', { timeout: 5000 }, () => {
  const plan = plan180();
  for (const [k, w] of Object.entries(XN6_AQ)) {
    const rows = plan.split('\n').filter((l) => l.startsWith(`| ${k} `));
    assert.strictEqual(rows.length, 1, `計画の問答の答えに ${k} の行が1つでない`);
    assert.ok(rows[0].includes(`| 「${w}」 |`), `${k} の答えの字が計画と違う`);
  }
});

test('XN-6: notion-behavior の X-23・X-27〜X-30・X-35〜X-38 の行の末に「（0.18.0 の形: 設計書 D163・計画の決めたこと n）」と持ち主の答え。前の字は頭からそのまま・出典と回の列も同じ。X-28 に 2026-11-14 と 2026-11-21 の両方の記録と 5つ目', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const crypto = require('node:crypto');
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
  // [id, 決めたこと, 答え, 3485d22 の食い違いの列の長さ・sha256 の頭 16 字, 出典と回の列]
  const ROWS = [
    ['X-23', '61・62', ['AQ11', 'AQ27', 'AQ28'], 259, '17e8e84eaf142d66', ' | OB | 5・17 |'],
    ['X-27', '63', ['AQ12'], 118, 'e1beb2f83b6fbac9', ' | OB | 16 |'],
    ['X-28', '64', ['AQ13', 'AQ29'], 147, '6a30ecce59c06007', ' | OB | 2a |'],
    ['X-29', '65', ['AQ14', 'AQ30', 'AQ32'], 126, '699e0469d1356839', ' | OB | 2a |'],
    ['X-30', '66', ['AQ15'], 214, '2ed689af67fa9b4b', ' | OB | 17 |'],
    ['X-35', '57', ['AQ10', 'AQ23', 'AQ24'], 300, '7f6cbf89d6ed13d1', ' | OB | 2b |'],
    ['X-36', '58', ['AQ21', 'AQ22'], 280, 'df1b38c130d012ca', ' | OB | 2b |'],
    ['X-37', '59', ['AQ25'], 261, '7facf9244d1828ce', ' | OB | 2a |'],
    ['X-38', '60', ['AQ26'], 219, '6b096b62d96ff5bb', ' | OB | 3 |'],
  ];
  for (const [id, n, aqs, len, sha, tail] of ROWS) {
    const row = nbRow(nb, id);
    const cell = nbCells(row)[1];
    assert.strictEqual(h(cell.slice(0, len)), sha, `${id} の前の字が頭から残っていない`);
    assert.ok(row.endsWith(tail), `${id} の出典と回の列が変わった`);
    assert.ok(cell.endsWith(`（0.18.0 の形: 設計書 D163・計画の決めたこと ${n}）`), `${id} の末に 0.18.0 の形（決めたこと ${n}）が無い`);
    for (const k of aqs) assert.ok(cell.slice(len).includes(aqWords(k)), `${id} に ${k} の答えが無い`);
    assert.ok(!cell.includes('0.17.0 で直す'), `${id} に「0.17.0 で直す」がある`);
  }
  const x28 = nbCells(nbRow(nb, 'X-28'))[1];
  assert.ok(x28.includes('4つ続けて打つと閉じる') && x28.includes('OC-16') && x28.includes('4つまでは開いたままで、5つ目を確定した時に閉じる') && x28.includes('どちらの記録も直さずに残す'), 'X-28 に 2026-11-14 と 2026-11-21 の両方の記録が無い');
  assert.ok(x28.slice(147).includes('NaTsu 0.18.0 は5つ目で閉じる'), 'X-28 に 0.18.0 は5つ目で閉じる、が無い');
  assert.ok(nbCells(nbRow(nb, 'X-23'))[1].includes('X-44'), 'X-23 に「データなしで複製する」の違い（X-44）への指しが無い');
});

test('XN-6: notion-behavior の 20 章の X は X-01〜X-44。X-40 は Q-05 の Ctrl+Shift+V（AQ17・後の版で問う）、X-41〜X-44 は 24 章の OC と AQ の答え（出典 OB5・回 0.18.0）。「項目の数」は X 44 件', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const c20 = nb.slice(nb.indexOf('\n## 20. '), nb.indexOf('\n## 21. '));
  assert.deepStrictEqual([...c20.matchAll(/^\| (X-\d+) \|/gm)].map((m) => m[1]), Array.from({ length: 44 }, (_, i) => `X-${String(i + 1).padStart(2, '0')}`), '20章の X の行が X-01〜X-44 でない');
  const x40 = nbRow(nb, 'X-40');
  assert.ok(x40.includes('（Q-05。') && x40.includes('Ctrl+Shift+V') && x40.includes(aqWords('AQ17')) && x40.includes('後の版で問う') && x40.endsWith(' | OB | 2b |'), 'X-40 の形が違う');
  for (const [id, oc, aq, more] of [['X-41', 'OC-03', null, '後の版で問う'], ['X-42', 'OC-04', 'AQ22', '最後に貼った行の末'], ['X-43', 'OC-07', 'AQ24', 'ひらがな'], ['X-44', 'OC-12', 'AQ28', '後の版で問う']]) {
    const row = nbRow(nb, id);
    assert.ok(row.includes(`（${oc}。`) && row.includes(more) && row.endsWith(' | OB5 | 0.18.0 |'), `${id} に ${oc}・出典 OB5・回 0.18.0 が無い`);
    if (aq) assert.ok(row.includes(aqWords(aq)), `${id} に ${aq} の答えが無い`);
  }
  assert.ok(nbRow(nb, 'X-44').includes('データなしで複製する'), 'X-44 に「データなしで複製する」が無い');
  const sec = nb.slice(nb.indexOf('\n## 項目の数\n'));
  const xl = sec.split('\n').find((l) => l.startsWith('- 設計書との食い違い: '));
  assert.ok(xl && xl.startsWith('- 設計書との食い違い: X 44 件（') && xl.includes('0.18.0 の Task XN-6 で') && xl.includes('X-40〜X-44'), '「項目の数」の X が 44 件でない');
});

test('XN-6: notion-behavior の 24 章の頭に違いの行 X-41〜X-44 を足したこと（「答えの後に足す」は無い）。OC の行の末の括弧は答えの形（AQ は (a) 付き・「初版の計画は」が無い・0.18.0 の形と決めたこと）で、前の字と OC-01〜OC-18・出典 OB5 はそのまま', { timeout: 5000 }, () => {
  const nb = nbDoc();
  const crypto = require('node:crypto');
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
  const a24 = nb.indexOf('\n## 24. ');
  const c24 = nb.slice(a24, nb.indexOf('\n## 項目の数\n'));
  const head = c24.split('\n').find((l) => l.startsWith('**確かめた日と方法:**'));
  assert.ok(head && !head.includes('答えの後に足す') && head.includes('X-41〜X-44'), '24 章の頭が答えの後の形でない');
  const rows = [...c24.matchAll(/^\| (OC-\d+) \|.*\| (\S+) \| (\S+) \|$/gm)].map((m) => [m[1], m[2], m[3]]);
  assert.deepStrictEqual(rows, Array.from({ length: 18 }, (_, i) => [`OC-${String(i + 1).padStart(2, '0')}`, 'OB5', '0.18.0']), '24 章の行が OC-01〜OC-18（出典 OB5・回 0.18.0）でない');
  for (const [id] of rows) {
    const cell = nbCells(nbRow(nb, id))[1];
    assert.ok(!/AQ\d+(?!\d| \(a\))/.test(cell), `${id} に (a) の無い AQ の問いの形が残る`);
    assert.ok(!cell.includes('初版の計画は'), `${id} に「初版の計画は」が残る`);
  }
  // [id, 3485d22 の括弧の前までの長さ, sha256 の頭 16 字, 決めたこと]
  const OC = [['OC-01', 145, '72b2fc1404f7366f', '68'], ['OC-04', 134, '93d0152921fa76df', '58'], ['OC-05', 131, '0382d9469aa9b09a', '58'], ['OC-06', 147, 'f2f42b6a04c454eb', '57'],
    ['OC-07', 113, 'f5fabf6352426d34', '57'], ['OC-09', 116, 'aa5ca1d537a52579', '59'], ['OC-11', 170, 'd6d870d4b5a835bf', '60'], ['OC-12', 233, 'dffba1cfdc30f24f', '61・62'],
    ['OC-14', 91, '494e037bb73751d3', '62'], ['OC-16', 132, '42fc9ffd521de14d', '64'], ['OC-17', 128, '425b4c8412c1d176', '65']];
  for (const [id, len, sha, n] of OC) {
    const cell = nbCells(nbRow(nb, id))[1];
    assert.strictEqual(h(cell.slice(0, len)), sha, `${id} の括弧の前の字が変わった`);
    const tail = cell.slice(len);
    assert.ok(tail.startsWith('（') && tail.endsWith('）') && tail.includes('0.18.0') && /AQ\d+ \(a\)/.test(tail) && tail.includes(`決めたこと ${n}`), `${id} の末の括弧が答えの形（0.18.0・AQ の (a)・決めたこと ${n}）でない`);
  }
  assert.ok(nbCells(nbRow(nb, 'OC-06'))[1].includes('（「すぐ」の間は測っていない。') && nbCells(nbRow(nb, 'OC-16'))[1].includes('（2026-11-14 の Q-06 は「4つ続けて打つと閉じる」と記録していて、1つ違う。半角の字では確かめていない。'), 'OC-06・OC-16 の括弧の頭の記録の字が消えた');
  assert.ok(c24.includes('\n**確かめていないこと:** 版の番号・'), '24 章の「確かめていないこと」が消えた');
});

test('XN-6: 設計書の E2・E3・E4・E5・E7・E8・U1・H2・L6 に D163 の書き添え（0.18.0 の形）。書き添えを除くと 3485d22 の行と同じ。E4 と H2 の末は前のテストの見る形のまま。「見出しの段数 level を足すだけ」と保存の形の見出しの段数は変えない', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const crypto = require('node:crypto');
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
  const rowOf = (k) => { const xs = d.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.strictEqual(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  const ADD = / ?\*\*（[^*]*D163: 0\.18\.0 [^*]*）\*\*/g;
  const ROWS = [['E2', '35cc338da7778189', ['ひらがなの読み', '5つ目', '「リスト」']], ['E3', '72f791f92ca8dbb3', ['`#### `']], ['E4', '125da9a37551eae9', ['D161', '見た目の行', '区切り線と子ページの行は飛ばし', '題名の欄']],
    ['E5', 'c5a6f471fe0db5b1', ['見出し4', 'トグル見出し4', '要約の見出しは3段のまま']], ['E7', '58592daa63e1e748', ['D159', '約 0.5 秒', '確定', '2 秒']], ['E8', 'b349c6fc03569614', ['D160', '改行', 'すぐ下']],
    ['U1', 'e1557e768f4a728e', ['D162', '後ろに開き', '開いたまま']], ['H2', '46dfff88f96b603f', ['D8', '［複製］', 'Ctrl+D']], ['L6', 'bc11ef70fa0e00ec', ['［複製］', '議事録を含むページの複製は第17回']]];
  for (const [k, sha, ws] of ROWS) {
    const r = rowOf(k);
    const adds = r.match(ADD) || [];
    assert.strictEqual(adds.length, 1, `${k} に D163 の書き添えが1つでない`);
    assert.strictEqual(h(r.replace(ADD, '')), sha, `${k} の書き添えの外の字が変わった`);
    for (const w of ws) assert.ok(adds[0].includes(w), `${k} の書き添えに「${w}」が無い`);
  }
  assert.ok(rowOf('E4').endsWith('2026-11-15・11-16 の持ち主の答えと Notion の画面の確かめ）** |') && rowOf('H2').endsWith('**（D145）データベースの行を開くとビューの行** |'), 'E4・H2 の末が変わった');
  assert.ok(d.includes('見出しの段数 `level` を足すだけ'), '「出典の照合」の「見出しの段数 `level` を足すだけ」が消えた');
  assert.ok(d.includes('`#`→1、`##`→2、`###` 以下→3 とし、読み取りのテストを足す。'), '保存の形の見出しの段数（要約は3段のまま）が変わった');
});

// 「画面の文」の XN-6 の行の字（ヘルプの記事に、この字がそのままある）
const XN6_HELP = [
  ['summary/edit-summary', 'rows', '**[[↑]]・[[↓]]:** 行の中では、見た目の1行ずつ動きます。最初の見た目の行で [[↑]]、最後の見た目の行で [[↓]] を押すと、上・下の行へ移ります（横の位置はそのままです）。区切り線とページの行は飛ばし、本文の中のデータベースでは表の題名の欄に入ります。'],
  ['summary/edit-summary', 'slash', '続けて打った言葉で絞り込めます（「見出し」「todo」「h1」など）。型の名前か英語の語で探します（ひらがなの読みでは当たりません）。「トグル」で「トグル」と「トグル見出し1〜4」、「リスト」で箇条書き・番号付き・トグルが出ます。'],
  ['summary/edit-summary', 'slash', '当たらない字を5つ続けて打つと閉じます（4つまでは開いたままです）。打った言葉はそのまま残り、その行で `/` を打ち直すまで開きません。'],
  ['summary/edit-summary', 'markdown', '| `# `・`## `・`### `・`#### ` | 見出し1・見出し2・見出し3・見出し4 |'],
  ['summary/edit-summary', 'marks', '/ のメニューでも、`/赤`・`/red` のように色の名前を打つと、文字の色と背景の色が出ます。`/background` と打つと、背景の色だけが出ます。'],
  ['summary/edit-summary', 'nest', '見出しも「トグル見出し1〜4」にできます。'],
  ['summary/edit-summary', 'paste', '**ふつうの文:** 改行1つで分かれた行は、1つのテキストの行の中の改行になります。空の行の所で、別のテキストの行に分けます（空の行は行になりません）。'],
  ['summary/edit-summary', 'paste', '`#`〜`####` は見出し1〜4です（`#####` より多くても見出し4）。'],
  ['summary/edit-summary', 'paste', 'ふつうの文を何行か、文のあるテキストの行・箇条書き・ToDo の途中か終わりに貼ると、その行は変えずに、すぐ下に新しいテキストの行として入ります（空の箇条書き・ToDo でも同じで、その行は空のまま残ります）。'],
  ['summary/edit-summary', 'paste', 'そのほかで文の途中なら、行をそこで分け、貼った行を間に入れます。'],
  ['summary/edit-summary', 'paste', '貼った後は、最後に貼った行の終わりにカーソルがあります。'],
  // 0.18.0 点検 4（CR154・「意図して変えるテスト」）で意図して直した: 「すぐ続けた…飾りは、前に打った字と同じ1回で戻ります。」を外し、前と後ろの字だけを見る（替えた字は TK4_UNDO で見る）
  ['summary/edit-summary', 'undo', '打った文字は、打つ手が約 0.5 秒止まるたびと、日本語入力で変換を確定するたびに区切り、[[Ctrl+Z]] の1回で1つ分ずつ戻ります。'],
  ['summary/edit-summary', 'undo', '確定した言葉は、変換の前の字に戻らずに消えます。'],
  ['summary/edit-summary', 'undo', '打った文字は、打つ手が 2 秒止まるか、ほかの行やほかの所へ移るたびに保存します。打っている途中で [[Ctrl+Z]] を押すと、保存してから戻します。'],
  ['find/page-tree', 'tree', '（［リンクを写す］・［複製］・［名前を変える］・［移動先…］・［議事録にする…］（白紙のページだけ）・［削除］・［新しいタブで開く］・［中にページを作る］・［中にデータベースを作る］）'],
  ['find/page-tree', 'tree', '［複製］ か、行で [[Ctrl+D]] を押すと、そのページを、中のページ・本文・データベース（行・ビュー・テンプレート）ごと写します。写しの題名の後ろには「 (1)」が付き、開いている画面は元のページのままです。中のページの写しは元のページの次に並びます（いちばん上のページの写しは、作った新しい順なので、いちばん上に並びます）。'],
  ['find/page-tree', 'tree', 'ロックしたデータベースは、写しもロックしたままです。ロック中のデータベースの行のメニューには ［複製］ がありません。議事録・「議事録」・「タスク管理」を含むページは複製できません（［複製］ が灰色で、乗せると理由が出ます）。写すものが多すぎるときは「大きすぎて複製できません」と出ます。複製は [[Ctrl+Z]] では戻りません（要らなければ ［削除］ してください）。'],
  ['find/page-tree', 'library', '行のメニュー（右クリック・[[Shift+F10]]）と [[Ctrl+Shift+R]]・[[Ctrl+D]] は、サイドバーの行と同じです。'],
];

test('XN-6: ヘルプの記事の ↑↓・/ メニュー（5つ目・名前と英語の語・「リスト」）・見出し4・/赤・貼り付け（すぐ下・空の行で分ける・カーソル）・Ctrl+Z（約 0.5 秒と確定ごと・保存は 2 秒）・行のメニューの並びと［複製］（Ctrl+D・ロックしたまま写す）は「画面の文」の XN-6 の行の字のまま。前の字は無い', { timeout: 5000 }, () => {
  const plan = plan180();
  const scr = plan.slice(plan.indexOf('\n## 画面の文'), plan.indexOf('\n## 意図して変えるテスト'));
  const row = scr.split('\n').filter((l) => l.startsWith('| ヘルプの記事（XN-6 で直した字。'));
  assert.strictEqual(row.length, 1, '「画面の文」に XN-6 のヘルプの記事の行が1つでない');
  assert.ok(row[0].includes('持ち主の決まり「実装中の確かめは Notion に合わせるかおすすめを選ぶ（2026-11-23 の持ち主の言葉）」'), 'XN-6 の行に持ち主の決まりが無い');
  for (const [ref, id, s] of XN6_HELP) {
    assert.ok(ek7Sec(read(fileOf(ref)), id).includes(s), `${ref} の #${id} に「${s.slice(0, 30)}…」が無い`);
    // ［議事録にする…］（計画 docs/plans/2026-12-27-minutes-import.md）で意図して変えた: 後から足した項目は、0.18.0 の計画の行には無いので外して比べる
    const was = s.replace('［議事録にする…］（白紙のページだけ）・', '');
    if (!s.startsWith('| ')) assert.ok(row[0].includes(was), `「画面の文」の XN-6 の行に「${s.slice(0, 30)}…」が無い`);
  }
  assert.ok(row[0].includes('見出し4の記法の行'), '「画面の文」の XN-6 の行に記法の表の見出し4の行が無い');
  const t = read(fileOf('summary/edit-summary'));
  for (const old of ['「みだし」「todo」', '「とぐるみだし」', '`/あか`', 'あかいはいけい', '1行ずつテキストの行になります。空の行は詰めます。', '打つ手が 2 秒止まるか、ほかの行やほかの所へ移るたびに1つの操作になります', '行の頭で [[↑]]・行の終わりで [[↓]]', 'トグル見出し1〜3']) {
    assert.ok(!t.includes(old), `summary/edit-summary に前の字「${old}」が残る`);
  }
  const pt = read(fileOf('find/page-tree'));
  assert.ok(!pt.includes('（［リンクを写す］・［名前を変える］・［移動先…］・［中にページを作る］'), 'find/page-tree に前の行のメニューの並びが残る');
  const d = SHORTCUTS.find((x) => x.keys === 'Ctrl+D' && x.where === 'サイドバーのページの一覧');
  assert.ok(d && ek7Sec(pt, 'tree').includes(`| [[Ctrl+D]] | ${d.what} |`), 'find/page-tree の木のキーの表に Ctrl+D の行が無い（SHORTCUTS と同じ説明）');
  // 検索の窓の Ctrl+Enter（XE-4 で直した字: CR127）
  assert.ok(read(fileOf('find/search')).includes('[[Ctrl+Enter]] で新しいタブに開きます（後ろに開き、見ているページと検索の窓はそのままです）。'), 'find/search に後ろに開く形が無い');
  const app = L.appLabelText(ROOT);
  for (const ref of ['summary/edit-summary', 'find/page-tree', 'find/search', 'settings/hotkeys']) {
    const a = articles.find((x) => x.ref === ref);
    assert.deepStrictEqual(L.missingLabels(a.text, app), [], `${ref}: アプリに無い ［…］`);
    assert.ok(metaOf(a).updated >= '2026-11-24', `${ref}: updated を直した日にしていない`);
    assert.ok(!/notion/i.test(a.text), `${ref}: Notion の名前がある`);
    assert.ok(!/<pre|```/.test(a.text), `${ref}: pre の要素を使った`);
  }
});
// 点検 4（2026-11-24。CR154）: 元に戻すの節の、1回で戻る操作の並びと、打った字と同じ区切りになる操作（CR119 の形）。字は「画面の文」の点検 4 の行のまま
const TK4_UNDO = [
  '1回で戻るのは、1つの操作です（行を分ける・つなぐ・型を変える・何行かの貼り付け・並べ替え・複製・削除・字下げ・行の色・ToDo のチェック・担当と期限・選んだ行のまとめた操作）。',
  '行の中の改行（[[Shift+Enter]]）・1行の貼り付け・文字の飾りと色も、打った文字と同じ区切り方です。すぐ続けたときは前に打った字と同じ1回で戻り、約 0.5 秒止まった後なら新しい1つ分の頭になって、すぐ続けて打った字と一緒に戻ります。',
];
test('点検 4・CR154: summary/edit-summary の #undo は、1回で戻る操作に文字の飾りと色を入れず（行の色だけ）、改行・1行の貼り付け・飾りと色は打った字と同じ区切り（すぐ続けたら前の字と1回・約 0.5 秒の後なら新しい1つ分の頭: CR119）。字は「画面の文」の点検 4 の行のまま', { timeout: 5000 }, () => {
  const plan = plan180();
  const scr = plan.slice(plan.indexOf('\n## 画面の文'), plan.indexOf('\n## 意図して変えるテスト'));
  const row = scr.split('\n').filter((l) => l.startsWith('| ヘルプの記事（点検 4 で直した字。'));
  assert.strictEqual(row.length, 1, '「画面の文」に点検 4 のヘルプの記事の行が1つでない');
  assert.ok(row[0].includes('持ち主の決まり「実装中の確かめは Notion に合わせるかおすすめを選ぶ（2026-11-23 の持ち主の言葉）」'), '点検 4 の行に持ち主の決まりが無い');
  const sec = ek7Sec(read(fileOf('summary/edit-summary')), 'undo');
  for (const s of TK4_UNDO) {
    assert.ok(sec.includes(s), `#undo に「${s.slice(0, 30)}…」が無い`);
    assert.ok(row[0].includes(s), `「画面の文」の点検 4 の行に「${s.slice(0, 30)}…」が無い`);
  }
  for (const old of ['字下げ・飾りや色・ToDo', 'すぐ続けた行の中の改行（[[Shift+Enter]]）・1行の貼り付け・飾りは、前に打った字と同じ1回で戻ります。']) assert.ok(!sec.includes(old), `#undo に前の字「${old}」が残る`);
});

test('XN-6: 前の版のテストが見ている字は消えていない（X-35〜X-38 の XQ の答え・D159〜D162 の行の末・OC-01〜OC-18 の番号と出典・X-23・X-27〜X-30 の「今のまま」と NQ1 の答え）', { timeout: 5000 }, () => {
  const nb = nbDoc();
  for (const [id, w] of [['X-35', 'XQ1「約 0.5 秒にする」'], ['X-36', 'XQ2「Notion と同じ 1 つの文にする」'], ['X-37', 'XQ3「後の版で Notion に合わせる（おすすめ）」'], ['X-38', 'XQ4「開いたままにする（おすすめ）」']]) {
    assert.ok(nbRow(nb, id).includes(w) && nbRow(nb, id).includes('持ち主に問う'), `${id} の XQ の答えが消えた`);
  }
  for (const id of ['X-23', 'X-27', 'X-28', 'X-29', 'X-30']) assert.ok(nbRow(nb, id).includes('NQ1「編集と表のキーを直す（おすすめ）」') && nbRow(nb, id).includes('今のまま'), `${id} の NQ1 の答えが消えた`);
  const d = read('docs/plans/natsu-design.md');
  for (const k of ['D159', 'D160', 'D161', 'D162']) {
    const r = d.split('\n').filter((l) => l.startsWith(`| ${k} |`));
    assert.ok(r.length === 1 && r[0].endsWith('**（2026-11-18: 0.18.0 で作る: D163）** |'), `${k} の行の末が変わった`);
  }
  for (let i = 1; i <= 18; i += 1) assert.ok(nbRow(nb, `OC-${String(i).padStart(2, '0')}`).endsWith(' | OB5 | 0.18.0 |'), `OC-${i} の出典と回が変わった`);
});

// ---------------------------------------------------------------- 0.18.0 Task G の前半（計画 docs/plans/2026-11-18-180.md の Task G・CR155〜CR161）
// README の Claude の節に書き戻し・戻し方・指示書、「画面の使い方」に複製と見出し4。CHANGELOG の頭に日付の無い 0.18.0 の節（版を上げる前）。設計書の版の表の
// 0.18.0 の欄・D173〜D204（持ち主の答え AQ1〜AQ47 と 2026-11-23 の決まり）・直しの案 4・5・7・8 の書き添え。計画の CHANGELOG の下書きは「移した」の1行
test('0.18.0 Task G の前半: README の Claude の節と画面の使い方・CHANGELOG の 0.18.0 の節（Task G で日付つき）・設計書の 0.18.0 の欄と D173〜D204 と書き添え・計画の下書きは「移した」', { timeout: 5000 }, () => {
  const readme = read('README.md');
  const mcp = readme.slice(readme.indexOf('### Claude から議事録を読む（MCP）'), readme.indexOf('\n## ', readme.indexOf('### Claude から議事録を読む（MCP）')));
  for (const w of ['0.18.0 から、頼んだときは、Claude が要約・名前・ToDo・白紙のページ・データベースへ書き戻します（NaTsu が動いているときだけ）。',
    // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: 戻す項目は［AI の変更を戻す］、ヘルプの記事の題は「Claude や ChatGPT から議事録を読む・書き戻す（MCP）」
    '- **書き戻す（0.18.0 から）:**', '- **書き換えを戻す（0.18.0 から）:**', '- **指示書（0.18.0 から）:**', '［AI の変更を戻す］', '［この前に戻す］',
    'ページごとに 10 回分まで', '`Ctrl+Z` では、Claude の書き換えは戻りません。', 'ページ・行・列を消すことはしません', '「Claude や ChatGPT から議事録を読む・書き戻す（MCP）」']) {
    assert.ok(mcp.includes(w), `README の Claude の節に「${w}」が無い`);
  }
  for (const old of ['Claude は議事録を読むだけで、書き換えません。', 'Claude から行を絞り込んで読むことは後の版でできるようになります。', '詳しくはヘルプの記事「Claude から議事録を読む（MCP）」']) {
    assert.ok(!readme.includes(old), `README に前の字「${old}」が残る`);
  }
  const use = readme.slice(readme.indexOf('### 画面の使い方'), readme.indexOf('\n### 音声入力'));
  const rows = use.split('\n');
  const at = (head) => { const i = rows.findIndex((l) => l.startsWith(head)); assert.ok(i >= 0, `README の「画面の使い方」に「${head}」の行が無い`); return i; };
  assert.strictEqual(at('- **複製・行のメニューの並び（0.18.0 から）:**'), at('- **プライベート・ライブラリ・名前を変える（0.15.1 から）:**') + 1, '複製の行がプライベートの行の次に無い');
  assert.strictEqual(at('- **見出し4（0.18.0 から）:**'), at('- **行の編集の決まり（0.17.0 から）:**') + 1, '見出し4の行が行の編集の決まりの次に無い');
  for (const w of ['［複製］か、行で `Ctrl+D` を押すと', '「 (1)」', 'ロックしたデータベースは、写しもロックしたままです', '議事録・「議事録」・「タスク管理」を含むページは複製できません']) assert.ok(rows[at('- **複製・行のメニューの並び（0.18.0 から）:**')].includes(w), `README の複製の行に「${w}」が無い`);
  for (const w of ['`#### `', '「見出し4」', 'トグル見出し4', '当たらない字を5つ続けて打つと閉じ']) assert.ok(rows[at('- **見出し4（0.18.0 から）:**')].includes(w), `README の見出し4の行に「${w}」が無い`);
  const app = read('src/renderer/app.html');
  for (const m of [mcp, rows[at('- **複製・行のメニューの並び（0.18.0 から）:**')], rows[at('- **見出し4（0.18.0 から）:**')]].join('\n').matchAll(/［([^］]+)］/g)) {
    const n = m[1].replace(/^[^\p{L}\p{N}]+\s*/u, '');
    assert.ok(app.includes(n), `README の［${m[1]}］がアプリに無い`);
  }
  assert.ok(!/notion|aqua|typeless/i.test(mcp + rows[at('- **複製・行のメニューの並び（0.18.0 から）:**')] + rows[at('- **見出し4（0.18.0 から）:**')]), 'README の 0.18.0 の文に参考にしたアプリの名前がある');
  // CHANGELOG: 頭に日付の無い 0.18.0 の節（まだ出していない版）、そのすぐ下が 0.17.1
  const cl = read('CHANGELOG.md');
  const heads = cl.split('\n').filter((l) => l.startsWith('## '));
  // 0.18.0 Task G（AQ48・CR166）で意図して変えた: 版を 0.18.0 に上げ、見出しに日付を足した（字は 0.18.0 の identity のテストが一字ずつ見る）
  // 0.18.1 Task G（計画 docs/plans/2026-11-25-181.md の CR30）で意図して変えた: CHANGELOG の頭は 0.18.1 の節になったので、その下の2つが日付つきの 0.18.0 の節と 0.17.1 の節（0.18.1 の節は identity のテストが見る）
  // 0.18.2 Task G（計画 docs/plans/2026-11-28-182.md の CR11）で意図して変えた: CHANGELOG の頭は 0.18.2 の節・その下が 0.18.1 の節になったので、その下の2つ
  // 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の CR42）で意図して変えた: CHANGELOG の頭は 0.19.0 の節・その下が 0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.20.0 Task G（計画 docs/plans/2026-12-02-200.md の Task G）で意図して変えた: CHANGELOG の頭は 0.20.0 の節・その下が 0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.21.0 Task G（計画 docs/plans/2026-12-09-engine-auto.md の EA-2）で意図して変えた: CHANGELOG の頭は 0.21.0 の節・その下が 0.20.0・0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md のタスク 6）で意図して変えた: CHANGELOG の頭は 0.22.0 の節・その下が 0.21.0・0.20.0・0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.22.1 Task G（計画 docs/plans/2026-12-12-0.22.1.md のタスク 3）で意図して変えた: CHANGELOG の頭は 0.22.1 の節・その下が 0.22.0・0.21.0・0.20.0・0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G）で意図して変えた: CHANGELOG の頭は 0.22.2 の節・その下が 0.22.1・0.22.0・0.21.0・0.20.0・0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: CHANGELOG の頭は 0.22.3 の節・その下が 0.22.2・0.22.1・0.22.0・0.21.0・0.20.0・0.19.0・0.18.2・0.18.1 の節になったので、その下の2つ
  // 0.22.4（計画 docs/plans/2026-12-25-0.22.4.md）で意図して変えた: CHANGELOG の頭は 0.22.4 の節になったので、その下の2つ
  // 0.22.5（計画 docs/plans/2026-12-26-0.22.5.md）で意図して変えた: CHANGELOG の頭は 0.22.5 の節になったので、その下の2つ
  // 0.22.6（計画 docs/plans/2026-12-26-0.22.6.md）で意図して変えた: CHANGELOG の頭は 0.22.6 の節になったので、その下の2つ
  // 0.22.7（計画 docs/plans/2026-12-27-0.22.7.md）で意図して変えた: CHANGELOG の頭は 0.22.7 の節になったので、その下の2つ
  assert.deepStrictEqual(heads.slice(13, 15), ['## natsu-v0.18.0 （2026-11-25）', '## natsu-v0.17.1 （2026-11-21）'], 'CHANGELOG の 0.18.1 の節の下が日付つきの 0.18.0 の節と 0.17.1 の節でない');
  const sec = cl.slice(cl.indexOf('## natsu-v0.18.0'), cl.indexOf('## natsu-v0.17.1'));
  for (const w of ['Claude デスクトップから、NaTsu に書き戻せるようになりました。', 'Claude の変更を戻せます。', '［Claude の変更を戻す］', '🤖 要約: Claude（本人）',
    '約 0.5 秒', 'すぐ下に入ります', '見た目の1行ずつ', '新しいタブは後ろに開き', '［複製］（Ctrl+D）', '見出し4', '当たらない字を5つ続けて打つと閉じます', '文字の色のメニュー',
    '「プライベート」の横の印', '0.17.1 までの NaTsu に戻すと、議事録は読むことだけできます。', '「Claude から議事録を読む・書き戻す（MCP）」']) assert.ok(sec.includes(w), `CHANGELOG の 0.18.0 の節に「${w}」が無い`);
  assert.ok(!/（(?:CR|R)\d+）|AQ\d|XN-|XE-|<!--|承認|下書き/.test(sec), 'CHANGELOG の 0.18.0 の節に計画の番号か下書きの印がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), 'CHANGELOG の 0.18.0 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec), 'CHANGELOG の 0.18.0 の節に生の HTML がある');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `CHANGELOG の 0.18.0 の節の［${m[1]}］が src/ に無い`);
  // 計画の CHANGELOG の下書きは「移した」の1行
  const plan = read('docs/plans/2026-11-18-180.md');
  const d = plan.indexOf('\n## CHANGELOG の節（下書き。');
  const draft = plan.slice(d, plan.indexOf('\n## ', d + 2));
  assert.ok(!draft.includes('```') && draft.includes('移した'), '計画に下書きの本文が残っている');
  // 設計書
  const ds = read('docs/plans/natsu-design.md');
  const ver = ds.split('\n').find((l) => l.startsWith('| 版 |'));
  assert.ok(ver.includes('| 0.18.0（MCP の書く道具と残り。計画 `docs/plans/2026-11-18-180.md`（第3版。2026-11-22 に持ち主が承認: AQ20）。') && ver.includes('D173〜D204） |'), '版の表の 0.18.0 の欄が承認の字と D173〜D204 でない');
  assert.ok(!ds.includes('（初版・未承認）'), '設計書に「（初版・未承認）」が残る');
  const head = ds.indexOf('\n## 利用者が決めたこと（Claude の書く道具と編集の動きの直し。2026-11-18〜）\n');
  assert.ok(head > ds.indexOf('\n## 利用者が決めたこと（メニューと窓の閉じ方。直しの版 0.17.1。') && head < ds.indexOf('\n## 作り方（'), 'D173〜 の節が 0.17.1 の節と作り方の間に無い');
  // 0.18.1 Task G（計画 docs/plans/2026-11-25-181.md の CR31）で意図して変えた: この節の後ろ（作り方の前）に 0.18.1 の節（D205〜）を足したので、節の終わりは次の「## 」の見出し
  const dsec = ds.slice(head, ds.indexOf('\n## ', head + 5));
  const ids = [...dsec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]);
  assert.deepStrictEqual(ids, Array.from({ length: 32 }, (_, i) => `D${173 + i}`), 'D173〜D204 の行がそろわない');
  for (let n = 1; n <= 47; n += 1) {
    if (n === 18 || n === 20) continue;
    assert.ok(new RegExp(`AQ${n}「`).test(dsec), `D173〜 の節に AQ${n} の答えの字が無い`);
  }
  assert.ok(dsec.includes('「実装中の確かめは Notion に合わせるかおすすめを選ぶ」'), 'D204 に 2026-11-23 の持ち主の決まりが無い');
  for (const [k, w] of [['Q1', '（0.18.0 の形: 読む道具は'], ['Q5', '（0.18.0 の形: 「ロック中は断る」は'], ['MR2', '（0.18.0: 能力に `prompts`'], ['RF66', '（0.18.0 で書き直した'], ['RF75', '`natsu.door`'], ['D1', '（0.18.0）Claude（MCP）から絞り込んで読み'], ['K', '（0.18.0）Claude から ToDo とタスクを直し'], ['D31', '（D60・D101〜D104・D113 で 0.18.0 になった）']]) {
    const r = ds.split('\n').filter((l) => l.startsWith(`| ${k} |`));
    assert.ok(r.some((l) => l.includes(w)), `設計書の ${k} に 0.18.0 の書き添え「${w}」が無い`);
  }
  assert.ok(ds.includes('第15b回は書き込みの口（`mcp` の役・合い言葉）。**（0.18.0 の形:'), '設計書の SEC3 に 0.18.0 の形が無い');
  assert.ok(!/会議の中身・開いた ToDo）。［この会議は PC の中だけ］の会議は出さない。/.test(ds), '段階A の 15a の行に D57 の前の字が残る');
});

// ---------------------------------------------------------------- 0.18.1 Task G（計画 docs/plans/2026-11-25-181.md の Task G・CR31・M16）
// 設計書の版の表の 0.18.0 の欄に直しの版 0.18.1 の書き添え（「D173〜D204）」の前。0.17.1 と同じ形）と、0.18.0 の節の後・「作り方」の前の節に D205〜D210
// （計画が書いていた D200・D201 は 0.18.0 の行とぶつかるので D205 から: M16）。持ち主の言葉は計画の「問答の答え」の字のまま。計画の今の状態は Task G 済み・字の OK 待ち・リリースは合図の後
test('0.18.1 Task G: 設計書の版の表の 0.18.1 の書き添えに D205〜D210・節「利用者が決めたこと（PC の中の文字起こしの重さの直し。…）」の D205〜D210 は D204 の後と「作り方」の間に1つずつ並び、持ち主の言葉は計画の字のまま、計画の今の状態は Task G 済み', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-25-181.md');
  const rowOf = (text, k) => { const xs = text.split('\n').filter((l) => l.startsWith(`| ${k} |`)); assert.strictEqual(xs.length, 1, `${k} の行が1つでない`); return xs[0]; };
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  // 0.18.2 Task G（計画 docs/plans/2026-11-28-182.md の CR12）で意図して変えた: 0.18.1 の書き添えの後ろ（「D173〜D204）」の前）に直しの版 0.18.2 の書き添えを足した（0.18.2 の書き添えは 0.18.2 Task G のテストが見る）
  assert.ok(/直しの版 0\.18\.1: [^|]*`docs\/plans\/2026-11-25-181\.md`。2026-11-25 の持ち主の報告。D205〜D210）。直しの版 0\.18\.2: /.test(ver), '版の表の 0.18.0 の欄に 0.18.1 の書き添え（D205〜D210）が無い');
  const h = '## 利用者が決めたこと（PC の中の文字起こしの重さの直し。直しの版 0.18.1。2026-11-25〜11-27）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  assert.ok(d.indexOf('\n| D204 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.18.1 の節が D204 の後と「作り方」の間に無い');
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  const ids = [...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]);
  assert.deepStrictEqual(ids, Array.from({ length: 6 }, (_, i) => `D${205 + i}`), '0.18.1 の節の D の行が D205〜D210 でない');
  for (const id of ids) assert.strictEqual(d.split('\n').filter((l) => l.startsWith(`| ${id} |`)).length, 1, `設計書に ${id} の行が1つでない`);
  assert.ok(sec.includes('D205 からにした（計画の M16）'), '0.18.1 の節の頭に番号の食い違い（M16）が無い');
  // 持ち主の言葉は計画の「問答の答え」の字のまま
  for (const [k, qs, more] of [
    ['D205', ['AQ181-9「更新で直るための直しだけ入れる（おすすめ）」'], ['0.9.4 の計画 `docs/plans/2026-10-22-094.md` の決めたこと 9・10 を変える', '3 つ以上']],
    ['D206', ['AQ181-9「更新で直るための直しだけ入れる（おすすめ）」'], ['0.9.4 の計画の決めたこと 3 を変える', '3 回で保留', '要約を作る', 'CR22']],
    ['D207', ['AQ181-1\'「4 を上限にし、更新で移す（おすすめ）」', 'AQ181-14「最初の1回だけ移す（おすすめ）」'], ['D126 の VQ11', '通常より低い', '0.18.1 の初めの起動の1回だけ', '`defaultsMigrated: 1`']],
    ['D208', ['AQ181-8「30 秒にし、更新で移す（おすすめ）」', 'AQ181-14「最初の1回だけ移す（おすすめ）」'], ['75 秒から 30 秒', '15 秒のまま']],
    ['D209', ['AQ181-9「更新で直るための直しだけ入れる（おすすめ）」'], ['`AbortController`', 'engine-proc.json', '`tasklist.exe`']],
    ['D210', ['AQ181-6「0.18.1 に一緒に入れる」', 'AQ181-10「「オフライン 2」にする（おすすめ）」', 'AQ181-11「経路の名前だけ（おすすめ）」', 'AQ181-12「「要約: オフライン」にそろえる（おすすめ）」'], ['🖥 文字起こし: オフライン', '文字起こし中（この PC）']],
  ]) {
    const r = rowOf(sec, k);
    for (const q of qs) {
      assert.ok(r.includes(q), `${k} に ${q} が無い`);
      const word = q.slice(q.indexOf('「'));
      assert.ok(plan.includes(`| ${word} |`) || plan.includes(`| ${word}（おすすめと違う） |`), `${k} の ${word} が計画の答えの表の字に無い`);
    }
    for (const w of more) assert.ok(r.includes(w), `${k} に「${w}」が無い`);
  }
  assert.ok(rowOf(sec, 'D210').includes('持ち主の言葉「文字お越しをオフラインモードで行った場合は、「PC」→「オフライン」に名称を変えてもらえますか？」') && plan.includes('「文字お越しをオフラインモードで行った場合は、「PC」→「オフライン」に名称を変えてもらえますか？」'), 'D210 に持ち主の頼みの字が無い');
  assert.ok(!/notion/i.test(sec), '0.18.1 の節に参考にしたアプリの名前がある');
  // 計画: 今の状態は Task G 済み・字の OK 待ち・リリースは合図の後。決めたこと 6・7 に番号の書き添え
  // 0.18.1 AQ181-15（計画の CR34）で意図して変えた: 字は持ち主の OK をもらった（AQ181-16）ので、今の状態は「OK 待ち」でなく「AQ181-16 で OK・K5 は AQ181-15 で直した」。
  // Task G の後の状態（OK 待ち）は「AQ181-15 の前の状態」の記録の行に残る
  const now = plan.split('\n').find((l) => l.startsWith('> **今の状態（'));
  assert.ok(now && now.includes('Task G を作った') && now.includes('AQ181-16') && now.includes('K5') && now.includes('AQ181-15') && now.includes('持ち主のはっきりした合図の後だけ') && now.includes('D205〜D210'), '計画の今の状態が Task G 済み・字の OK（AQ181-16）・K5 の直し・リリースは合図の後でない');
  const was = plan.split('\n').find((l) => l.startsWith('> **AQ181-15 の前の状態（'));
  assert.ok(was && was.includes('Task G を作った') && was.includes('持ち主の OK 待ち'), '計画に Task G の後（OK 待ち）の状態の記録が無い');
  assert.ok(plan.includes('（D200 に書く）。**（Task G: D200 は 0.18.0 の行なので D205 に書いた: M16）**') && plan.includes('（D201 に書く）。**（Task G: D201 は 0.18.0 の行なので D206 に書いた: M16）**'), '計画の決めたこと 6・7 に番号の書き添えが無い');
});

// ---------------------------------------------------------------- 0.18.2 点検の直し（計画 docs/plans/2026-11-28-182.md の CR9）
// README の 0.17.0 の項も、ヘルプ find/tasks と同じく「「タスク管理」が無いとき」にできると書く（「初めて押したとき」は、消した後にもう一度押したときと Claude の make_task を言わない）
test('0.18.2 点検の直し: README の「ロック・タスク管理・行のテンプレート」の項は、「タスク管理」データベースが無いときに［タスクにする］を押すと（Claude にタスクを作らせたときも）「議事録」の下にできると書き、「初めて押したとき」と書かない', { timeout: 5000 }, () => {
  const line = read('README.md').split('\n').find((l) => l.startsWith('- **ロック・タスク管理・行のテンプレート（0.17.0 から）:**'));
  assert.ok(line, 'README に「ロック・タスク管理・行のテンプレート」の項が無い');
  // 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 7・AQ2212-7「「AI」と書く」・Task G）で意図して変えた: 「Claude にタスクを作らせたときも」→「AI にタスクを作らせたときも」
  assert.ok(line.includes('「タスク管理」データベースが無いときに［タスクにする］を押すと（AI にタスクを作らせたときも）、サイドバーの「議事録」の下にできます。'), `README の項の字: ${line.slice(0, 80)}`);
  assert.ok(!line.includes('初めて押したとき'), 'README の項に「初めて押したとき」が残る');
  assert.ok(line.includes('（担当と期限は ToDo に書いてあるときだけ入ります。タスクにした ToDo には［タスクを開く］）'), 'README の項の括弧の中を変えた');
});

// ---------------------------------------------------------------- 0.18.2 Task G（計画 docs/plans/2026-11-28-182.md の Task G・CR12）
// 設計書の版の表の 0.18.0 の欄に直しの版 0.18.2 の書き添え（0.18.1 の書き添えの後・「D173〜D204）」の前）と、0.18.1 の節の後・「作り方」の前の節に D211
// （0.17.0 の D148 の作る時を変える）。持ち主の言葉は計画の「問答の答え」と成り立ちの字のまま。計画の今の状態は Task G 済み・字の OK 待ち・リリースは合図の後
test('0.18.2 Task G: 設計書の版の表の 0.18.2 の書き添えに D211・節「利用者が決めたこと（「タスク管理」を初めからは作らない。…）」の D211 は 0.18.1 の節の後と「作り方」の間に1つだけあり、D148 を変えると書き、持ち主の言葉は計画の字のまま、計画の今の状態は Task G 済み', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-28-182.md');
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  assert.ok(/D205〜D210）。直しの版 0\.18\.2: [^|]*`docs\/plans\/2026-11-28-182\.md`。2026-11-28 の持ち主の頼み。D211）。D173〜D204） \| 0\.19\.0（/.test(ver), '版の表の 0.18.0 の欄に 0.18.2 の書き添え（D211）が無い');
  const h = '## 利用者が決めたこと（「タスク管理」を初めからは作らない。直しの版 0.18.2。2026-11-28）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  assert.ok(d.indexOf('\n| D210 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.18.2 の節が D210 の後と「作り方」の間に無い');
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]), ['D211'], '0.18.2 の節の D の行が D211 だけでない');
  const rows = d.split('\n').filter((l) => l.startsWith('| D211 |'));
  assert.strictEqual(rows.length, 1, '設計書に D211 の行が1つでない');
  const r = rows[0];
  assert.ok(r.includes('D148') && r.includes('TQ3'), 'D211 に D148（TQ3）を変えると書いていない');
  for (const q of ['AQ182-1「0.18.2 で先に出す（おすすめ）」', 'AQ182-2「そのまま残す（おすすめ）」', 'AQ182-3「今のまま（おすすめ）」', 'AQ182-4「作ったことも知らせる（おすすめ）」',
    'AQ182-5「「タスクは Ctrl+Z」と書く（おすすめ）」', 'AQ182-7「今のまま作る（おすすめ）」', 'AQ182-8「1行足す（おすすめ）」']) {
    assert.ok(r.includes(q), `D211 に ${q} が無い`);
    const word = q.slice(q.indexOf('「'));
    assert.ok(plan.includes(`| ${word} |`), `D211 の ${word} が計画の答えの表の字に無い`);
  }
  const ask = '「初めから作らないようにする（［タスクにする］を初めて押したときに作る）こともできます。→お願いします。次回の版でいいです。」';
  assert.ok(r.includes(`持ち主の言葉${ask}`) && plan.includes(ask), 'D211 に持ち主の頼みの字が無い');
  for (const w of ['「「タスク管理」を作って、タスクにしました（タスクは Ctrl+Z で戻せます）」', '「「タスク管理」を作りました（サイドバーの「議事録」の下）。」', '`madeDb`', '（あれば）']) assert.ok(r.includes(w), `D211 に「${w}」が無い`);
  assert.ok(!/notion/i.test(sec), '0.18.2 の節に参考にしたアプリの名前がある');
  // 計画: 今の状態は Task G 済み・字の OK 待ち・リリースは合図の後
  const now = plan.split('\n').find((l) => l.startsWith('> **今の状態（'));
  assert.ok(now && now.includes('Task G を作った') && now.includes('持ち主の OK 待ち') && now.includes('持ち主のはっきりした合図の後だけ') && now.includes('D211'), '計画の今の状態が Task G 済み・OK 待ち・リリースは合図の後でない');
});

// ---------------------------------------------------------------- 0.19.0 Task G（計画 docs/plans/2026-11-28-190.md の Task G・CR45）
// 設計書の版の表の 0.19.0 の欄（計画・D102〜D104・D212。M1 の「D101〜D104」を直す）と、0.18.2 の節の後・「作り方」の前の節に D212（D102 の形を決める）。
// 「Electron の版の守り方」は 45（44 の支えの字を替える）。D27 と D102 に、ソースのリポジトリを非公開にするのは後の作業と書き添える。持ち主の言葉は計画の「問答の答え」の字のまま
test('0.19.0 Task G: 設計書の版の表の 0.19.0 の欄に計画と D102〜D104・D212、節「利用者が決めたこと（配布用の公開リポジトリへの切り替えと Electron の入れ替え。0.19.0。…）」の D212 は 0.18.2 の節の後と「作り方」の間に1つだけあり、持ち主の答えは計画の字のまま。「Electron の版の守り方」は 45。D27 と D102 に非公開は後の作業の書き添え。計画の今の状態は Task G 済み', { timeout: 5000 }, () => {
  const d = read('docs/plans/natsu-design.md');
  const plan = read('docs/plans/2026-11-28-190.md');
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  // 0.20.0 Task G（D213）で意図して変えた: 0.19.0 の欄のすぐ後ろは 0.20.0 の欄（その後ろが 1.0.0）
  assert.ok(/ \| 0\.19\.0（配布用の公開リポジトリと Electron の入れ替え。計画 `docs\/plans\/2026-11-28-190\.md`[^|]*D102〜D104・D212） \| 0\.20\.0（[^|]*） \| 0\.21\.0（[^|]*） \| 0\.22\.0（[^|]*） \| 1\.0\.0 \|/.test(ver), '版の表の 0.19.0 の欄に計画と D102〜D104・D212 が無い');   // 0.21.0 Task G で意図して変えた: 0.21.0 の欄。0.22.0 Task G で意図して変えた: 0.22.0 の欄
  assert.ok(!ver.includes('Electron の入れ替え: D101〜D104'), '版の表の 0.19.0 の欄に D101〜D104 が残っている（M1）');
  const h = '## 利用者が決めたこと（配布用の公開リポジトリへの切り替えと Electron の入れ替え。0.19.0。2026-11-28〜11-30）';
  const at = d.indexOf(`\n${h}\n`);
  assert.ok(at > 0, `設計書に節「${h}」が無い`);
  assert.ok(d.indexOf('\n| D211 |') < at && at < d.indexOf('\n## 作り方（Superpowers の進め方。'), '0.19.0 の節が D211 の後と「作り方」の間に無い');
  const sec = d.slice(at, d.indexOf('\n## ', at + 5));
  assert.deepStrictEqual([...sec.matchAll(/^\| (D\d+) \| \*\*/gm)].map((m) => m[1]), ['D212'], '0.19.0 の節の D の行が D212 だけでない');
  const rows = d.split('\n').filter((l) => l.startsWith('| D212 |'));
  assert.strictEqual(rows.length, 1, '設計書に D212 の行が1つでない');
  const r = rows[0];
  assert.ok(r.includes('D102') && r.includes('natsu-releases') && r.includes('環境 `dist`') && r.includes('45.5.0'), 'D212 に D102・配る側・環境 dist・Electron の版が無い');
  const qs = ['AQ190-1「移り終えてから（おすすめ）」', 'AQ190-2「0.19.0 を両方に出す（おすすめ）」', 'AQ190-3「持ち主が作る・名前 natsu-releases（おすすめ）」', 'AQ190-4「45 の最新（おすすめ）」',
    'AQ190-5「配る側にも置く（おすすめ）」', 'AQ190-6「この版でも作らない（おすすめ）」', 'AQ190-7「0.19.0 だけ（おすすめ）」', 'AQ190-8「持ち主が写し、release の枝で（おすすめ）」',
    'AQ190-9「入れ直しの節を足す（おすすめ）」', 'AQ190-10「1 年（おすすめ）」', 'AQ190-12「足す（おすすめ）」', 'AQ190-13「今の場所にも出す（おすすめ）」',
    'AQ190-14「試しの commit で決める（おすすめ）」', 'AQ190-15「2 回に分ける（おすすめ）」', 'AQ190-16「オンにする（おすすめ）」', 'AQ190-18「このまま作る・記録する（おすすめ）」',
    'AQ190-19「0.19.1 から main が先（おすすめ）」', 'AQ190-20「コードを決めたこと 16 に合わせる（おすすめ）」'];
  for (const q of qs) {
    assert.ok(r.includes(q), `D212 に ${q} が無い`);
    const word = q.slice(q.indexOf('「'));
    assert.ok(plan.includes(`| ${word} |`), `D212 の ${word} が計画の答えの表の字に無い`);
  }
  assert.ok(!/notion/i.test(sec), '0.19.0 の節に参考にしたアプリの名前がある');
  // 「Electron の版の守り方」は 45
  const el = d.slice(d.indexOf('\n### Electron の版の守り方（第0c回から）'), d.indexOf('\n### 試し方と配り方'));
  assert.ok(el.includes('45 の支えは 2027-04-27 に切れる') && !el.includes('44 の支えは 2027-03-02 に切れ'), '「Electron の版の守り方」が 45 の字でない');
  // D27・D102 の書き添え
  for (const k of ['D27', 'D102']) {
    const row = d.split('\n').find((l) => l.startsWith(`| ${k} |`));
    assert.ok(row && row.includes('（2026-11-30。0.19.0 の書き添え）') && row.includes('ソースのリポジトリを非公開にするのは後の作業'), `${k} に非公開は後の作業の書き添えが無い`);
  }
  // 計画: 今の状態は Task G 済み・字と画面の OK 待ち・下書きの通しとリリースは言葉の後
  const now = plan.split('\n').find((l) => l.startsWith('> **今の状態（'));
  assert.ok(now && now.includes('Task G を作った') && now.includes('持ち主の OK 待ち') && now.includes('D212') && now.includes('AQ190-21'), '計画の今の状態が Task G 済み・OK 待ちでない');
});

// ハラスメントチェック（計画 docs/plans/2026-12-25-hc-inhouse.md・もとの計画のタスク 15・16）: 「音声は文字にしたら消す」「議事録だけが残る」と読める所に、例外を書く
test('ハラスメントチェック: 記事に、認定でない・伝える役目・残るもの・送るもの・議事録は消えない・渡し方がある。約束の文のある記事と README にも例外がある', { timeout: 5000 }, () => {
  const t = read(fileOf('record/harassment-check'));
  for (const w of ['認定ではありません', '無かったという意味ではありません', '参加者へ伝えるのは、録音する人の役目', '1 時間で約 230 MB', '全文をもう一度 Claude（Anthropic', '消すまで残ります', '議事録（要約・メモ・文字起こし）は消えません', '受け取り証を作った PC の NaTsu でしか開けない', 'だれが作ったかは、ファイルからは確かめられません', '届いたファイルは開けなくなります', '［この音声を削除する］', 'NaTsu は、どこへも送りません']) assert.ok(t.includes(w), `「${w}」が無い`);
  assert.ok(!/総合労働相談|法テラス|人権110番/.test(t), '社外の相談先の一覧は載せない（持ち主の答え 2026-12-24）');
  for (const ref of ['start/overview', 'start/getting-started', 'start/what-natsu-does', 'start/claude-mcp', 'find/delete-and-backups', 'record/start-stop', 'record/pc-only', 'trouble/slow-pc']) assert.ok(read(fileOf(ref)).includes('](record/harassment-check.md'), `${ref} に例外が無い`);
  assert.ok(read('docs/guides/tester-guide.md').includes('ハラスメントチェック'));
  const r = read('README.md');
  for (const w of ['`HC_ENABLED`', '`HC_PILOT`', '**止めるとき:**', '**会社のドメインを足す前に:**', '本人が消すまで残る']) assert.ok(r.includes(w), `README に「${w}」が無い`);
});

// スマートフォンのパスキー（計画 docs/plans/2026-12-26-passkey-help.md。2026-12-26 の持ち主の答え「できしだい出す」）
const section = (text, id) => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const at = lines.findIndex((l) => /^#{2,3} /.test(l) && l.endsWith(`{#${id}}`));
  assert.ok(at >= 0, `{#${id}} の節が無い`);
  const level = /^#+/.exec(lines[at])[0].length;
  const end = lines.findIndex((l, i) => i > at && /^#{2,3} /.test(l) && /^#+/.exec(l)[0].length <= level);
  return lines.slice(at, end < 0 ? undefined : end).join('\n');
};

test('PK-1: 登録の QR コードは決めた1枚（中身は中継の LOGIN_URL。2026-12-26 に読み取って確かめた図の指紋）。住所は src/relay.js の LOGIN_URL と同じ', { timeout: 5000 }, () => {
  const svg = read('help/assets/diagrams/passkey-qr.svg').replace(/\r\n?/g, '\n');
  assert.strictEqual(require('node:crypto').createHash('sha256').update(svg).digest('hex'), 'f07e94bd62c81768d45fa2fe1001b57ea586f334d1733cd4d4259f3c679fa18f', 'QR コードが変わった。読み取って中身を確かめてから指紋を直す');
  const { LOGIN_URL } = require('../src/relay');
  assert.strictEqual(LOGIN_URL, 'https://natsu-relay.natsu-code.workers.dev/auth/done', '中継の住所が変わった。QR コードも作り直す');
  assert.ok(section(read(fileOf('start/login')), 'passkey-add').includes(`](${LOGIN_URL})`), '登録の画面へのリンクが LOGIN_URL でない');
});

test('PK-2: ログインの記事に、スマートフォンのパスキーの用意・登録・使い方がある。登録はスマートフォンだけ・試していない物は断る。はじめかたと困ったときからたどれる', { timeout: 5000 }, () => {
  const t = read(fileOf('start/login'));
  const has = (s, words, where) => { for (const w of words) assert.ok(s.includes(w), `${where} に「${w}」が無い`); };
  has(section(t, 'steps'), ['](#passkey)'], '{#steps}');
  has(section(t, 'passkey'), ['使いたい人だけ', 'メールのコードで今までどおり', 'すぐ管理者に知らせて', '**Manage passkeys**'], '{#passkey}');
  has(section(t, 'passkey-need'), ['Android では、まだ確かめていません', 'Windows 10 の PC では、まだ確かめていません', 'Bluetooth', '会社のメールを読める PC'], '{#passkey-need}');
  has(section(t, 'passkey-add'), ['登録は、スマートフォンだけで行います', '**Sign in with a passkey**', "**Don't have a passkey? Set one up**", '**Add passkey**', '**Back to sign in**', 'リンクは押さないでください'], '{#passkey-add}');
  has(section(t, 'passkey-use'), ['［ログイン］', '**Sign in with a passkey**', 'QR コード'], '{#passkey-use}');
  has(read(fileOf('start/getting-started')), ['](start/login.md#passkey)'], 'はじめかた');
  has(section(read(fileOf('trouble/login-trouble')), 'passkey'), ['メールのコードで入れます', '](start/login.md#passkey-add)', 'Bluetooth', 'すぐ管理者に知らせて'], 'ログインできない');
});

test('PK-3: 人を止める手順は4つ（中継の止めたメール・Exclude は許可の決まり全部・パスキーの削除・Revoke）。「会社のメールを止めるのがいちばん確か」は、パスキーの人には正しくないので記事にも README にも無い', { timeout: 5000 }, () => {
  const t = read(fileOf('admin/stop-person'));
  const steps = section(t, 'block').split('\n').filter((l) => /^\d+\. /.test(l));
  assert.deepStrictEqual(steps.map((l) => /^\d+\. \*\*([^*]+):\*\*/.exec(l)[1]), ['中継の止めたメール', 'Exclude', 'パスキーを消す', 'Revoke']);
  assert.ok(section(t, 'block').includes('会社のメールを止めるだけでは止まりません'));
  assert.ok(steps[1].includes('Allow の決まり全部') && steps[1].includes('両方'), 'Exclude の先が足りない');
  assert.ok(section(t, 'lost-phone').includes('**Revoke**'), 'なくした人の Revoke が無い');
  assert.ok(read(fileOf('admin/seats')).includes('パスキーは残ることがあります'));
  const readme = read('README.md');
  const stop = readme.slice(readme.indexOf('### 取り消しと止め方'), readme.indexOf('### 鍵とトークンが漏れたかもしれないとき'));
  for (const w of ['会社のメールを止めるだけでは止まりません', 'Allow の決まり全部', '［Passkeys］', '［Delete］']) assert.ok(stop.includes(w), `README の「取り消しと止め方」に「${w}」が無い`);
  for (const [name, x] of [['stop-person', t], ['README', readme]]) assert.ok(!x.includes('いちばん確かなのは、会社のメール'), `${name} に古い文がある`);
});
