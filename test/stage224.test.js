/**
 * stage224.test.js — 0.22.4 の版のまとめ（計画 docs/plans/2026-12-25-0.22.4.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_224 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **議事録で、会議の相手の声（パソコンから出ている音）をいつも録るようにしました。** ［設定］→［録音］の「議事録で相手の声も録る」はなくなりました。オフにしていた方も録るようになります。通知音や動画の音も入ります。録音していることを会議の参加者に伝えてください。声が二重に入るのを避けるため、イヤホンをおすすめします。',
  '- 対面の会議など、相手の声が一度も入らなかった議事録には、「自分」の札を付けないようにしました。',
  '- オンラインの文字起こしに使う OpenAI のモデルを、新しいものに替えました（前のモデルが 2027 年 2 月 26 日に終わるため）。操作は変わりません。',
  '- **会議の後に AI が文字起こしを読み、ハラスメントに当たるかもしれない発言を挙げて、その前後の音声を残せるようにしました（ハラスメントチェック）。** 会社のメールでログインしている人が使えます。会社が使えるようにすると説明が1回出て、［使わない］を押さなければ、次の会議から働きます。やめるときは［設定］→「ハラスメントチェック」で切り替えます。',
  '- ハラスメントチェックは、文字起こしの全文を、要約とは別にもう一度 Claude へ送ります。残した音声と結果は、この PC だけに暗号で置き、自分で削除するまで残ります。AI が読み終えるまでは会議の音声を丸ごと残し、読めなかった会議の音声も残ります。会社にも NaTsu の担当にも届きません。オフラインモードの会議と、要約に Claude を使わない会議は調べません。AI は見落とすことも、問題の無い発言を挙げることもあります。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.4: 版は 0.22.4（Electron は 45.5.0 のまま。入れ直しは要らない）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.4', '45.5.0', '>=45.5.0']);
});

test('0.22.4: CHANGELOG の頭は日付つきの 0.22.4 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.4'), '0.22.4 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.3'));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.4 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_224);
  assert.ok(!/D2\d\d|HC_|useSystemAudio|gpt-|`|<[a-z]/i.test(sec), '0.22.4 の節に計画の番号かコードの名前がある');
});

test('0.22.4: 画面に文字起こしのモデルの名前を出さない（次に替えたとき、画面の字がずれないため。D240）', T, () => {
  const app = read('src/renderer/app.html');
  assert.ok(!/gpt-(?:4o-)?(?:mini-)?transcribe/.test(app), 'app.html にモデルの名前がある');
  assert.ok(app.includes('会議の音声を文字起こしの中継に送り、OpenAI で文字起こしします。'));
});
