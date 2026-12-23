/* help-edge.test.js — Edge でインストーラーを落とすときの案内（2026-12-14。計画 docs/plans/2026-12-14-help-edge.md）
 *
 * 持ち主の頼み（2026-12-14）: 「EdgeでダウンロードをしようとするとDfenderに引っ掛かるようです。保存（保持するというボタン）はできますが、
 * 案内がないと分からないので、添付したキャプチャを加工してもらって、ヘルプサイトを更新してもらえますか？」
 * 「添付したチャットのように、手順を伝えれるようにしてもらえると助かります。」
 * ヘルプ「インストールと更新」の #install に、Edge の節（#edge）・2枚の写真の図・1→4 の手順を置き、はじめかた・INSTALL・README・試験利用のお願いから1行で導く。
 * Edge のボタンの名前は NaTsu の画面の言葉でないので、［…］でなく太字で書く（R9）。字は持ち主の Edge の写真のとおり。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n');
/** 見出し head（行の全部）から、同じか上の段の次の見出しの前まで */
const sectionOf = (t, head) => {
  const i = t.indexOf(`\n${head}\n`);
  if (i < 0) return '';
  const lv = head.match(/^#+/)[0].length;
  const rest = t.slice(i + head.length + 2);
  const m = new RegExp(`\\n#{1,${lv}} `).exec(rest);
  return t.slice(i + 1, m ? i + head.length + 2 + m.index : t.length);
};

const FLOW = '**･･･** → **保存** → **削除** の横の **∨** → **保持する**';

test('HE-3: ヘルプ「インストールと更新」の #install の手順 2 に、Edge で止められたときの1行と #edge へのリンクがあり、SmartScreen の 詳細情報 → 実行 の行は今のまま。updated は 2026-12-14 か後', { timeout: 5000 }, () => {
  const t = read('help/articles/start/install-update.md');
  // 0.22.3 SU-D で意図して変えた: 「1日1回、新しい版を確かめる」を足して updated が進んだ（同じ日か後）
  assert.ok(((t.match(/^updated: (\d{4}-\d\d-\d\d)$/m) || [])[1] || '') >= '2026-12-14');
  const install = sectionOf(t, '## インストールする {#install}');
  assert.ok(install, '#install の節が無い');
  const step2 = install.slice(install.indexOf('\n2. '), install.indexOf('\n3. '));
  assert.ok(step2.includes('   - Microsoft Edge で落とすと、「…は一般的にダウンロードされていません。」と出て、そのままでは保存されないことがあります。下の [Edge で落とすとき](#edge) の手順で保存してください。'), '手順 2 に Edge の1行が無い');
  assert.ok(step2.includes('   - 「Windows によって PC が保護されました」と出たら、**詳細情報** → **実行** で進めます（署名を付けていないため出ます）。'), 'SmartScreen の行が変わった');
});

test('HE-3: #install の中に「### Edge で落とすとき {#edge}」があり、何が出るか・なぜ出るか・手順のまとめ（･･･ → 保存 → 削除 の横の ∨ → 保持する）・2枚の写真の図と 1〜4 の手順・その後の 詳細情報 → 実行・Chrome の一言が順にある', { timeout: 5000 }, () => {
  const t = read('help/articles/start/install-update.md');
  const install = sectionOf(t, '## インストールする {#install}');
  const edge = sectionOf(t, '### Edge で落とすとき {#edge}');
  assert.ok(edge && install.includes(edge), '#edge の節が #install の中に無い');
  const want = [
    'Microsoft Edge でインストーラーを落とすと、右上のダウンロードの一覧に「NaTsu-<版>-setup.exe は一般的にダウンロードされていません。」と出て、そのままでは保存されないことがあります。',
    'NaTsu のインストーラーには署名を付けておらず、落とす人もまだ少ないため、Windows の守り（Microsoft Defender SmartScreen）がこう知らせます。ファイルが壊れているわけではありません。',
    `次の 1〜4 の順に押すと保存できます（${FLOW}）。`,
    '![Edge のダウンロードの一覧。ファイル名の右の ･･･ を押すとメニューが開き、その中に 保存 がある](assets/photos/edge-menu.svg)',
    '1. ダウンロードの一覧で、ファイル名の右の **･･･** を押します。メニューが開きます（写真では、**･･･** はメニューの陰になっています）。',
    '2. メニューの **保存** を押します。',
    '![「…を開く前に、信頼できることを確認してください」の画面。削除 の横の ∨ を押すと、下に 保持する が出る](assets/photos/edge-keep.svg)',
    '3. 「NaTsu-<版>-setup.exe を開く前に、信頼できることを確認してください」と出たら、**削除** の横の **∨** を押します。**削除** そのものは押しません。',
    '4. 出てきた **保持する** を押します。インストーラーが保存されます。',
    '保存したら、ダウンロードの一覧でファイル名を押して開きます。「Windows によって PC が保護されました」と出たら、**詳細情報** → **実行** で進めます。',
    '- Google Chrome で落とすと、この知らせが出ないか、少ないことがあります。どちらのブラウザーで落としても、インストーラーは同じものです。',
    '- 写真は、Edge で 0.22.2 のインストーラーを落としたときの画面です。ファイル名の `(1)` は、同じ名前のファイルを2回落としたときに付きます。',
  ];
  let at = -1;
  for (const w of want) {
    const i = edge.indexOf(`\n${w}\n`);
    assert.ok(i > at, `#edge の節に「${w.slice(0, 40)}…」が無いか、順が違う`);
    at = i;
  }
  // 手順の言葉は Edge の写真の字のまま（保存・削除・保持する）。［…］は NaTsu の画面の言葉だけなので使わない（R9）
  assert.ok(!/［(?:･･･|保存|削除|∨|保持する)］/.test(edge), 'Edge のボタンを［…］で書いた（R9: NaTsu の画面の言葉でなければ太字）');
});

test('HE-4: はじめかたの手順1・INSTALL の手順1・README のインストーラーの節・試験利用のお願いに、Edge で止められたときの1行（ヘルプの #edge へ）がある', { timeout: 5000 }, () => {
  const LINE = `Microsoft Edge で落として「一般的にダウンロードされていません」と出たときは、${FLOW} の順に押すと保存できます`;
  const gs = sectionOf(read('help/articles/start/getting-started.md'), '## 手順1. インストールする {#install}');
  assert.ok(gs.includes(`   - ${LINE}（[Edge で落とすとき](start/install-update.md#edge)）。`), 'はじめかたの手順1に Edge の1行が無い');
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の R8・裁定 G2-R2・G2-R10）で意図して変えた: 困ったときの節を［バグを報告する］に直して updated を 2026-12-15 にした（2026-12-14 から後なら通す）
  assert.ok(((read('help/articles/start/getting-started.md').match(/^updated: (\d{4}-\d\d-\d\d)$/m) || [])[1] || '') >= '2026-12-14', 'はじめかたの updated を直していない');
  const install = sectionOf(read('INSTALL.md'), '## 手順1. インストーラーを取得する');
  assert.ok(install.includes(`${LINE}（くわしくはヘルプの「インストールと更新」の「Edge で落とすとき」）。`), 'INSTALL の手順1に Edge の1行が無い');
  const readme = sectionOf(read('README.md'), '### インストーラー（配布するならこれ）');
  assert.ok(readme.includes(`${LINE}（くわしくはヘルプの「インストールと更新」の「Edge で落とすとき」）。`), 'README のインストーラーの節に Edge の1行が無い');
  const tg = sectionOf(read('docs/guides/tester-guide.md'), '## 手順1. インストールする');
  assert.ok(tg.includes(`   - ${LINE}（くわしくはヘルプの「インストールと更新」の「Edge で落とすとき」）。`), '試験利用のお願いの手順1に Edge の1行が無い');
});
