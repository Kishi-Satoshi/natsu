/**
 * stage239.release.test.js — 0.22.15 の版のまとめ
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { cmpVersion } = require('../src/updater');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_2215 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **Claude デスクトップをタスクトレイのアイコンからも終了すると、前の「natsu」が1分ほどで消えるようにしました。** 今までは、NaTsu の起動などと重ならないと消えませんでした。',
  '- **ページを開いても、サイドバーの関係のない枝が開いたままにならないようにしました。** 別のページを開くと、自動で開いた枝は閉じます。自分で開いた枝は今までどおり覚えます。更新した後の最初の起動で1回だけ、開いている枝を全部閉じます。',
  '- 更新の確認の仕方を変えました。回数の上限に当たって、新しい版を確かめられないことがなくなります。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

// 0.22.16 で意図して変えた: 版は stage240.release が見る。0.22.15 の節は頭から2つ目
test('0.22.15: 0.22.14 より新しいと読める', T, () => {
  assert.strictEqual(cmpVersion('natsu-v0.22.15', '0.22.14'), 1, '0.22.14 の PC に更新が出ない');
  assert.strictEqual(cmpVersion('0.22.14', 'natsu-v0.22.15'), -1);
});

test('0.22.15: CHANGELOG の 0.22.16 の節の下は日付つきの 0.22.15 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v0.22.15 ');
  assert.strictEqual(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.16 ') + 1), at, '0.22.15 の節が 0.22.16 の節のすぐ下に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.14 '));
  assert.strictEqual(sec.split('\n')[0], '## natsu-v0.22.15 （2026-12-31）');
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_2215);
  assert.ok(!/D2\d\d|mcpExt|mcpb|`|<[a-z]/i.test(sec), '0.22.15 の節に計画の番号かコードの名前がある');
});
