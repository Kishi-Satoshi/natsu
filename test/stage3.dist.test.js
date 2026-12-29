/*
 * stage3.dist.test.js — 第3段（v0.11.0）配布まわりの固定
 *
 *  #33 公開の順序: exe が付く前に latest にしない（draft で作り、照らしてから公開する。0.19.0 から publish の仕事が公開する）
 *
 * GitHub Actions は手元で回せないので、YAML を文字列として読み、
 * 「どのジョブに・どの順で・どの旗が付いているか」を固定する。
 * YAML パーサは入れない（追加の npm 依存を増やさない）。
 * ジョブは 2 桁インデントのキー、ステップは 6 桁インデントの "- " で切る（test/helpers/yml.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const YML = '.github/workflows/release.yml';
const yml = read(YML);

const { jobsOf, stepsOf, nameOf } = require('./helpers/yml');
const jobs = () => jobsOf(yml);
const ifOf = (s) => (s.match(/^\s*if:\s*(.+)$/m) || [])[1] || '';
/** `gh release <sub>` のコマンド行を取り出す（"\" の継続行は 1 行に繋ぐ） */
function ghCommand(text, sub) {
  const joined = text.replace(/\\\n[ \t]*/g, ' ');
  return joined.match(new RegExp(`gh release ${sub}[^\\n]*`, 'g')) || [];
}

// 0.19.0 DS-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 4・5・16・CR3）で意図して変えた: 下書き・公開・一時ブランチの片付けは
// 新しい仕事 publish（環境 dist。取り出しも npm も無い）に移した。release と installer は鍵を持たず、作った物を artifact で渡す。
// 公開済みを draft に戻して上げ直す道（前の「作り直しの経路」）はやめた（配る物は最初に添付した1組だけ: F277）。以下の 5 つのテストは、その形で #33 を見る
test('release.yml が簡易に読める（タブ無し・ジョブは ci と release と installer と publish と help-redeploy・各ステップに名前）', () => {
  assert.ok(!/\t/.test(yml), 'YAML にタブがある');
  const j = jobs();
  assert.deepStrictEqual(Object.keys(j), ['ci', 'release', 'installer', 'publish', 'help-redeploy']);   // help-redeploy は help-relnotes の Ruling R-RN3
  for (const [name, body] of Object.entries(j)) {
    if (!body.includes('\n    steps:\n')) continue; // ci は ci.yml を呼ぶだけで、steps を持たない
    const names = stepsOf(body).map((s) => nameOf(s));
    names.forEach((n, k) => assert.ok(n, `${name} ジョブに名前の無いステップがある（${k + 1} 番目）`));
    assert.strictEqual(new Set(names).size, names.length, `${name} ジョブに同じ名前のステップが 2 つある（貼り間違い）: ${names.join(' / ')}`);
  }
  assert.match(j.installer, /^    needs:\s*release$/m, 'installer は release の後に走る');
  assert.match(j.publish, /^    needs:\s*\[release, installer\]$/m, 'publish は exe ができてから走る');
});

test('#33 release と installer の仕事は gh release を持たず、publish の仕事が draft で作る（--draft・--latest 無し）。公開済みを draft に戻す道は無い', () => {
  const j = jobs();
  for (const n of ['release', 'installer']) assert.ok(!/gh release/.test(j[n].replace(/^[ \t]*#[^\n]*\n/gm, '')), `${n} に gh release がある`);
  const creates = ghCommand(j.publish, 'create');
  assert.strictEqual(creates.length, 2, 'publish の gh release create は配る側と今のリポジトリの 2 箇所');
  for (const c of creates) {
    assert.ok(/--draft(\s|$)/.test(c), 'gh release create に --draft が無い（照らす前に見えてしまう）');
    assert.ok(!/--latest/.test(c), 'gh release create に --latest がある（照らす前に latest になる）');
  }
  const edits = ghCommand(j.publish, 'edit');
  assert.ok(edits.length >= 2, '公開（gh release edit --draft=false）が無い');
  for (const e of edits) assert.ok(/--draft=false/.test(e) && !/--draft(\s|$)/.test(e), `公開済みを draft に戻す・公開でない edit: ${e}`);
  assert.ok(!/--clobber "\$ZIP"|upload[^\n]*--clobber/.test(j.publish), '添付を上げ直している');
  // installer に渡すために cleanup を出力する（release の出力を publish が直に読む）
  assert.match(j.release, /^\s+cleanup:\s*\$\{\{\s*steps\.ver\.outputs\.cleanup\s*\}\}/m, 'release ジョブが cleanup を outputs に出していない');
  assert.ok(/echo "cleanup=\$CLEANUP" >> "\$GITHUB_OUTPUT"/.test(j.release), 'cleanup を GITHUB_OUTPUT に書いていない');
});

test('#33 publish の仕事は、配る側の zip と情報・2か所の同じバイトを照らしてから、ソースの札 → 配る側の公開（--draft=false --latest）→ latest の確かめ → 今のリポジトリの公開の順。exe は installer が作ったときだけ受け取る', () => {
  const j = jobs();
  assert.match(j.installer, /^    permissions:\n(?:      [^\n]*\n)*?      contents:\s*read/m, 'installer の権限が読むだけでない');
  assert.match(j.publish, /^    permissions:\n(?:      [^\n]*\n)*?      contents:\s*write/m, 'publish ジョブに contents: write が無い（今のリポジトリの公開と一時ブランチの削除に要る）');
  const st = stepsOf(j.publish);
  const at = (re) => st.findIndex((s) => re.test(nameOf(s)));
  const i = [at(/zip と natsu-update\.json を照らす/), at(/同じバイト/), at(/^ソースの札を作る/), at(/^配る側を公開する$/), at(/latest を確かめる/), at(/^今のリポジトリを公開する/)];
  assert.ok(i[0] >= 0 && i.every((v, k) => k === 0 || v > i[k - 1]), `順が違う: ${i.join(',')}`);
  const pub = st[i[3]];
  assert.ok(ghCommand(pub, 'edit').some((c) => /--draft=false/.test(c) && /--latest/.test(c) && /--title "\$TAG"/.test(c)), '配る側を --draft=false --latest で公開しない');
  assert.ok(!/failure\(\)|always\(\)/.test(ifOf(pub)), '失敗しても公開してしまう');
  const exe = st.find((s) => /name: installer/.test(s));
  assert.ok(exe && ifOf(exe) === "needs.installer.outputs.built == 'true'", 'exe を作らなかった実行でも落としにいく');
});

test('#33 一時ブランチ release/natsu-v* の削除は公開を終えた後（publish の仕事の終わり・その実行が最後のとき）で、取り出しが無いので API で消す', () => {
  const j = jobs();
  const st = stepsOf(j.publish);
  const iPublish = st.findIndex((s) => /--draft=false/.test(s));
  const iDel = st.findIndex((s) => /git\/refs\/heads\/\$CLEANUP/.test(s));
  assert.ok(iDel >= 0, 'publish ジョブに一時ブランチの削除が無い');
  assert.ok(iDel > iPublish, '公開の前にブランチを消している');
  const cond = ifOf(st[iDel]);
  assert.ok(/steps\.last\.outputs\.last == 'true'/.test(cond) && /env\.CLEANUP != ''/.test(cond), `削除の条件: ${cond}`);
  assert.match(j.publish, /^      CLEANUP: \$\{\{ needs\.release\.outputs\.cleanup \}\}$/m, '消すブランチ名を release ジョブから受け取っていない');
  assert.ok(!/actions\/checkout@/.test(j.publish), 'publish が取り出している');
  assert.ok(!/git push origin --delete/.test(yml), 'git push で消している（取り出しが無い）');
});

test('#33 publish が失敗したら draft のまま残し、要約に赤い見出しを出す', () => {
  const j = jobs();
  const st = stepsOf(j.publish);
  const fail = st.find((s) => /^\s*if:\s*failure\(\)\s*$/m.test(s));
  assert.ok(fail, 'if: failure() のステップが無い');
  assert.ok(/::error::/.test(fail), '失敗の要約に ::error:: が無い（Actions の一覧で赤くならない）');
  assert.ok(/## ❌ 公開されていません（draft のまま）/.test(fail), '失敗の要約に見出し「## ❌ 公開されていません（draft のまま）」が無い');
  assert.ok(/GITHUB_STEP_SUMMARY/.test(fail), '失敗の要約を $GITHUB_STEP_SUMMARY に書いていない');
  // draft を消す・公開するといった後始末を failure() の経路でやらない
  assert.ok(!/gh release (delete|edit)/.test(fail), '失敗時に release を消したり公開したりしている');
  // draft の間はアプリの更新確認に前の版が出続ける、という注意が YAML に書いてある
  assert.ok(/releases\/latest/.test(yml) && /前の版/.test(yml), 'draft の間は前の版が latest のまま、という注意が無い');
});

// ---------------------------------------------------------------- #34 互換ゲート
test('#34 package.json の engines.electron が devDependencies.electron と揃い、updater が読める形である', () => {
  const pkg = JSON.parse(read('package.json'));
  const range = pkg.engines && pkg.engines.electron;
  assert.ok(range, 'package.json に engines.electron が無い（更新 zip が必要とする Electron を誰も見ない）');
  const m = String(range).match(/^>=(\d+\.\d+\.\d+)$/);
  assert.ok(m, `engines.electron は ">=x.y.z" の形にする（updater.satisfiesRange が読める形）: ${range}`);
  const dev = String(pkg.devDependencies.electron).replace(/^\^/, '');
  assert.strictEqual(m[1], dev, 'engines.electron と devDependencies.electron の版が揃っていない');
  const { satisfiesRange } = require('../src/updater');
  assert.strictEqual(satisfiesRange(dev, range), true, '同梱している Electron 自身が engines を満たさない');
});

// ---------------------------------------------------------------- 文書（#29 / #58）
/** Markdown の "## 見出し" から次の "## " までを返す（無ければ ''） */
function section(md, heading) {
  const i = md.indexOf(`\n${heading}\n`);
  if (i < 0) return '';
  const rest = md.slice(i + 1);
  const j = rest.indexOf('\n## ');
  return j < 0 ? rest : rest.slice(0, j);
}

// 保存先は <userData>/data だけ（第0a回 R6）。移す案内は消し、Roaming の同期の注意は1行だけ残す（Q10）
test('README の「データ保存先」は %APPDATA%\\natsu\\ だけを案内し、保存先の変更を書いていない', () => {
  const sec = section(read('README.md'), '## データ保存先');
  assert.ok(sec.includes('%APPDATA%\\natsu\\'));
  assert.ok(!/保存先を変更/.test(sec));
  assert.ok(!/%LOCALAPPDATA%[^\n]*data/.test(sec));
  assert.ok(!/設定で変えられる/.test(sec), 'data/ の行に「設定で変えられる」が残っている');
  assert.ok(/Roaming[^\n]*同期|同期[^\n]*Roaming/.test(sec), 'Roaming の同期の注意（1行）が無い');
});

test('INSTALL の「データの保存先とバックアップ」は %APPDATA%\\natsu\\ だけを案内し、保存先の変更を書いていない', () => {
  const sec = section(read('INSTALL.md'), '## データの保存先とバックアップ');
  assert.ok(sec.includes('%APPDATA%\\natsu\\'));
  assert.ok(!/保存先を変更/.test(sec));
  assert.ok(!/%LOCALAPPDATA%[^\n]*data/.test(sec));
  assert.ok(/Roaming[^\n]*同期|同期[^\n]*Roaming/.test(sec), 'Roaming の同期の注意（1行）が無い');
});

// 0.10.0 LS-5（D59）で意図して変えた: 要約は Claude Code なので「要約時に約 3GB」を外し、要約の分は増えないと書く
test('#58 INSTALL に「常駐メモリの目安」がある（whisper 0.8〜1.2GB・要約の分は増えない・既定 10 分でアイドル解放・設定名）', () => {
  const sec = section(read('INSTALL.md'), '## 常駐メモリの目安');
  assert.ok(sec, 'INSTALL に「## 常駐メモリの目安」が無い');
  assert.ok(/0\.8\s*[〜~～-]\s*1\.2\s*GB/.test(sec), 'whisper 常駐 0.8〜1.2GB が書いていない');
  assert.ok(!/約\s*3\s*GB/.test(sec) && /要約の分は増えません/.test(sec), '要約の分のメモリの書き方が古い');
  assert.ok(/使わないエンジンを止めるまで/.test(sec), '設定「使わないエンジンを止めるまで」の名前が無い');
  assert.ok(/既定[^\n]*10\s*分/.test(sec), '既定 10 分でアイドル解放が書いていない');
  assert.ok(/0[^\n]*止めない/.test(sec), '0 で止めない、が書いていない');
  assert.ok(/エンジンを停止（メモリを解放）/.test(sec), 'トレイの「エンジンを停止（メモリを解放）」が書いていない');
});

// 第0a回 R6: エンジンのカードは1枚になり、細かい欄は［詳細設定］の中。起動テストもカードに1つ
// 第0b回 Task 17: パスを貼る手順は「手で入れる（詳しい人向け）」の節へ移した（ふつうの手順はアプリの取り込み）
// 第1d回 A-13（D19）で意図して変えた: カード「エンジン」は「オフライン」になったので、詳細設定の場所の案内も［設定］→［オフライン］→［詳細設定］
// 0.9.3 M-0（D54）で意図して変えた: 項目「オフライン」は「ローカル AI」
test('INSTALL の手で入れる節は ［設定］→［ローカル AI］→［詳細設定］ を案内し、2枚のカードと「それぞれの起動テスト」を前提にしていない', () => {
  const sec = section(read('INSTALL.md'), '## 手で入れる（詳しい人向け）');
  assert.ok(sec, 'INSTALL に「## 手で入れる（詳しい人向け）」が無い');
  assert.ok(sec.includes('［設定］→［ローカル AI］→［詳細設定］'), '詳細設定の場所を案内していない');
  assert.ok(!sec.includes('それぞれの［起動テスト］'), '起動テストが2つある前提のまま');
  assert.ok(!/\*\*(文字起こし|要約)エンジン（/.test(sec), '消えたカードの名前を案内している');
});
