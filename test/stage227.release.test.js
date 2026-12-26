/**
 * stage227.release.test.js — 0.22.7 の版のまとめ（計画 docs/plans/2026-12-27-0.22.7.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_227 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **ハラスメントチェックの相談用のファイルと、PC を替える時のファイルから、合い言葉をなくしました。** 窓口の人（または新しい PC）が作った「受け取り証」を選ぶと、その人の NaTsu だけが開けるファイルになります。開く人の PC にも、この版か、これより新しい NaTsu が要ります。NaTsu の無い人には渡せません。',
  '- 窓口の人は、先に ［設定］→「ハラスメントチェック」→［窓口の人の画面へ］ で受け取り証を作って配ってください。受け取り証が届くまで、相談用のファイルは作れません。',
  '- 前の版で作った、合い言葉で開く相談用のファイルは、今までどおりブラウザで開けます。前の版の移すファイルも、合い言葉で読み込めます。',
  '- ログインの説明に、スマートフォンのパスキーで入る方法を足しました。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.7: 版は 0.22.7（Electron は 45.5.0 のまま。入れ直しは要らない）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.7', '45.5.0', '>=45.5.0']);
});

test('0.22.7: CHANGELOG の頭は日付つきの 0.22.7 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.7'), '0.22.7 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.6'));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.7 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_227);
  assert.ok(!/D2\d\d|uke|safeStorage|X25519|HPKE|NHM|`|<[a-z]/i.test(sec), '0.22.7 の節に計画の番号かコードの名前がある');
});
