/**
 * stage226.release.test.js — 0.22.6 の版のまとめ（計画 docs/plans/2026-12-26-0.22.6.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_226 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **ページのアイコンに色を付けられるようにしました。** アイコンの選びの下の丸で、色なしと 9 色から選べます。アイコンは丸みのある線の絵（Lucide）にそろえました。近い絵に替わったものもあります。',
  '- **会議の種類のボタンを押すと、その種類のアイコンが議事録に付くようにしました。** 前に種類を選んであった議事録にも付きます。「自動」のままの議事録は、種類が決まってもマイクです。自分で選んだアイコンは変えません。「議事録」の表では、題名の頭にアイコンが出ます。',
  '- 絵文字のアイコンは、新しくは選べなくなりました。前に付けた絵文字はそのまま残りますが、別のアイコンに替えるか［アイコンと色をリセット］を押すと、同じ絵文字には戻せません。',
  '- 前の版に戻すと、色を付けたページは元のアイコン（マイクなど）で出ます（付けたアイコンは消えません）。',
  '- **新しい版が出ると、NaTsu を起動したままでも1時間ほどで、窓の左下に知らせるようにしました**（前は1日1回）。タスクトレイに残しているときは、窓を開くと見えます。録音中は確かめません。更新は、今までどおり［更新して再起動］を押したときだけです。',
  '- 左下の更新の知らせを ✕ で閉じた後、次の版の知らせも出なくなっていたのを直しました。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

test('0.22.6: 版は 0.22.6（Electron は 45.5.0 のまま。入れ直しは要らない）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.6', '45.5.0', '>=45.5.0']);
});

test('0.22.6: CHANGELOG の頭は日付つきの 0.22.6 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v');
  assert.strictEqual(at, cl.indexOf('\n## natsu-v0.22.6'), '0.22.6 の節が CHANGELOG の頭に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.5'));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.6 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_226);
  assert.ok(!/D2\d\d|iconType|meetingType|pickedType|peek|`|<[a-z]/i.test(sec), '0.22.6 の節に計画の番号かコードの名前がある');
});
