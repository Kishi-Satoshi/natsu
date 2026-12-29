/**
 * stage230.release.test.js — 0.22.9 の版のまとめ（計画 docs/plans/2026-12-28-0.22.9.md）
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n?/g, '\n');
const T = { timeout: 5000 };

const CL_229 = [
  'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
  '- **行の多い一覧（「議事録」など）を捲ると、途中で一番下や一番上へ飛ぶことがあったのを直しました。**',
  '- **設定の［アカウント］［一般］［録音］［ローカル AI］［更新］も、説明を名前の横の ⓘ にまとめました。** 押すと読めます。「録音していることは、会議の参加者に伝えてください」などの注意も ⓘ の中です。',
  '- 設定の［録音］の「通知を出さないアプリ」は、アプリを1つも登録していない間は出しません。',
  '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
];

// 0.22.10（計画 docs/plans/2026-12-28-0.22.10.md）で意図して変えた: 版は stage232.release が見る。0.22.9 の節は頭から2つ目
test('0.22.9: CHANGELOG の 0.22.10 の節の下は日付つきの 0.22.9 の節で、字のまま。計画の番号・コードの名前を写さない', T, () => {
  const cl = read('CHANGELOG.md');
  const at = cl.indexOf('\n## natsu-v0.22.9');
  assert.strictEqual(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.10') + 1), at, '0.22.9 の節が 0.22.10 の節のすぐ下に無い');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.8'));
  assert.match(sec.split('\n')[0], /^## natsu-v0\.22\.9 （2026-\d\d-\d\d）$/);
  assert.deepStrictEqual(sec.split('\n').slice(1).filter((l) => l.trim()), CL_229);
  assert.ok(!/D2\d\d|overflow|scroll|innerHTML|`|<[a-z]/i.test(sec), '0.22.9 の節に計画の番号かコードの名前がある');
});
