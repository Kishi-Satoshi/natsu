/**
 * stage236.release.test.js — 0.22.13 の版のまとめ（計画 docs/plans/2026-12-30-0.22.13.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { cmpVersion } = require('../src/updater');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_2213 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- Claude デスクトップに登録した後で［登録し直す］を押すと、つながっているのに「待っています」と出続けることがあったのを直しました。',
  '- Microsoft Store から入れた Claude デスクトップで、前の「natsu」が自動で消えないことがあったのを直しました。',
  '- 設定の「最後につながった日」と「最後に送った報告」に、年を入れました。',
  '- **起動したときに、マイクの絵の空の画面が一瞬出ないようにしました。** 読み込みが終わるまで本文の所は無地になり、3 秒より長くかかるときは「読み込んでいます…」と出ます。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.13: 版は 0.22.13（Electron は 45.5.0 のまま。入れ直しは要らない）で、0.22.12 より新しいと読める', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.13', '45.5.0', '>=45.5.0']);
  assert.strictEqual(cmpVersion('natsu-v0.22.13', '0.22.12'), 1, '0.22.12 の PC に更新が出ない');
  assert.strictEqual(cmpVersion('0.22.12', 'natsu-v0.22.13'), -1);
});

test('0.22.13: CHANGELOG の頭は日付つきの 0.22.13 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.13 '), '0.22.13 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.12 '));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.13 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_2213);
  assert.ok(!/D2\d\d|mcpExt|mcpb|`|<[a-z]/i.test(sec), '0.22.13 の節に計画の番号かコードの名前がある');
});
