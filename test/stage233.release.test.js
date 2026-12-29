/**
 * stage233.release.test.js — 0.22.11 の版のまとめ（計画 docs/plans/2026-12-29-0.22.11.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { cmpVersion } = require('../src/updater');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_2211 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **議事録のページに、出席者の欄が初めから出ます。** 会議を始める画面と同じ欄です。前の議事録にも、相手方の社名と氏名、当社側の氏名をすぐ入れられます。今まで出ていた［出席者を足す］のボタンは無くなりました。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.11: 版は 0.22.11（Electron は 45.5.0 のまま。入れ直しは要らない）で、0.22.10 より新しいと読める', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.11', '45.5.0', '>=45.5.0']);
  assert.strictEqual(cmpVersion('natsu-v0.22.11', '0.22.10'), 1, '0.22.10 の PC に更新が出ない');
  assert.strictEqual(cmpVersion('0.22.10', 'natsu-v0.22.11'), -1);
});

test('0.22.11: CHANGELOG の頭は日付つきの 0.22.11 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.11 '), '0.22.11 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.10 '));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.11 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_2211);
  assert.ok(!/D2\d\d|attendees|attDraw|`|<[a-z]/i.test(sec), '0.22.11 の節に計画の番号かコードの名前がある');
});
