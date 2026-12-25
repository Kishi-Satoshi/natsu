/**
 * stage225.release.test.js — 0.22.5 の版のまとめ（計画 docs/plans/2026-12-26-0.22.5.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_225 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **会議の種類を、ボタンの並びから選べるようにしました。** 前は一覧を開いて選びました。名前を短くし、自動、商談、定例、プレゼン、報告会、面接・面談、1on1、ブレストの順に並べています。種類の数と、要約の型・自動の判定は変わりません。',
  '- **商談のとき、お客様に聞くことの一覧をページの右に出せるようにしました。** 録音の前でも録音中でも見られ、聞けた項目にチェックを付けられます。会社が項目を用意していて、会社のメールでログインしている人だけに出ます。',
  '- 「聞くこと」の欄を出している間は、NaTsu の窓を画面の共有とスクリーンショットに写らないようにします（共有のアプリや Windows の版によっては写ることがあります）。NaTsu の画面を見せるときは、欄を［×］で閉じてください。',
  '- 商談の要約のいちばん下に、聞けなかった項目を並べます。チェックの無い項目は、要約を作る AI が文字起こしを読んで、聞けていれば外します。見出し「聞けなかった項目」の左の ⠿ を押して［削除］を選ぶと、中の項目も一緒に消えます。お客様に渡す前に消してください。',
  '- **ハラスメントチェックを、はじめはオフにしました。** ［設定］→「ハラスメントチェック」でオンにすると、短い注意事項が出ます。［OK］を押すと次の会議から働き、［キャンセル］を押すとオフのままです。ひとりでに出ていた説明はなくなりました。もうオンになっている方は、そのままです。',
  '- NaTsu の著作権と問い合わせ先を、［設定］→［更新］の［著作権と使用について］で読めるようにしました。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.5: 版は 0.22.5（Electron は 45.5.0 のまま。入れ直しは要らない）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.5', '45.5.0', '>=45.5.0']);
});

test('0.22.5: CHANGELOG の頭は日付つきの 0.22.5 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.5'), '0.22.5 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.4'));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.5 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_225);
  assert.ok(!/D2\d\d|HC_|SALES_ASKS|meetingType|`|<[a-z]/i.test(sec), '0.22.5 の節に計画の番号かコードの名前がある');
});
