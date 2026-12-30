/**
 * stage238.release.test.js — 0.22.14 の版のまとめ
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { cmpVersion } = require('../src/updater');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_2214 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **文字起こしを Ctrl+A で全部選べるようにしました。** サイドバーなどは選ばれません。マウスで引いたときに、最後の文が選べなかったのも直しました。コピーすると、1つの発言が1行になります。',
  '- ハラスメントチェックの設定から「参加者に伝える文」を外しました。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.14: 版は 0.22.14（Electron は 45.5.0 のまま。入れ直しは要らない）で、0.22.13 より新しいと読める', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.14', '45.5.0', '>=45.5.0']);
  assert.strictEqual(cmpVersion('natsu-v0.22.14', '0.22.13'), 1, '0.22.13 の PC に更新が出ない');
  assert.strictEqual(cmpVersion('0.22.13', 'natsu-v0.22.14'), -1);
});

test('0.22.14: CHANGELOG の頭は日付つきの 0.22.14 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.14 '), '0.22.14 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.13 '));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.14 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_2214);
  assert.ok(!/D2\d\d|mcpExt|mcpb|`|<[a-z]/i.test(sec), '0.22.14 の節に計画の番号かコードの名前がある');
});
