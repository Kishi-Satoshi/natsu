/*
 * stage3.dist.test.js — 第3段（v0.11.0）配布まわりの固定
 *
 *  #33 の公開の順序は、release-flow.test.js が見る（置くのは配る側の作業。ここでは札を付けるまで）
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
