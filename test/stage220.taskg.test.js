/*
 * stage220.taskg.test.js — 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md のタスク 6）: 案内の字
 * - HB-1・F352（変異 hb-help-text）: ［ヘルプ］はサイドバーへ移した（決めたこと 7）ので、ヘルプの記事・INSTALL・README に
 *   「設定の左の列のいちばん下の［ヘルプ］」の案内を残さない。前の置き場所は「0.21.0 まで」と断るときだけ書く。
 * - 決めたこと 6: ［ローカル AI］の言い方。カードの中・知らせ・ヘルプ・INSTALL に「PC の中の文字起こし」を残さない。
 *   録音中の「文字起こし中（この PC）」は今のまま（AQ181-11）。
 * - 総点検の字（A5-1〜A5-4・A5-6・A5-7・A5-9・A5-12・A3-15）: 今のコードの動きと案内が合う。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T = { timeout: 5000 };
const ARTICLES = (() => {
  const out = [];
  const dir = path.join(ROOT, 'help', 'articles');
  for (const d of fs.readdirSync(dir)) for (const f of fs.readdirSync(path.join(dir, d))) if (f.endsWith('.md')) out.push(`help/articles/${d}/${f}`);
  return out.sort();
})();
const code = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n').replace(/<!--[\s\S]*?-->/g, '');

test('HB-1・F352: ヘルプの記事・INSTALL・README に「設定の左の列のいちばん下の［ヘルプ］」の案内が無く、［ヘルプ］はサイドバー（［設定］のすぐ上）と書く', T, () => {
  const OLD = [/左の列のいちばん下の ?［ヘルプ］/, /［ヘルプ］ ?は、?［設定］ ?の左の列のいちばん下にあります/, /［設定］ ?の左下の ?［ヘルプ］/, /設定の左下の［ヘルプ］/];
  const bad = [];
  for (const f of [...ARTICLES, 'INSTALL.md', 'README.md']) {
    read(f).split('\n').forEach((l, i) => {
      if (OLD.some((re) => re.test(l)) && !l.includes('0.21.0 まで')) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 80)}`);
    });
  }
  assert.deepStrictEqual(bad, [], '前の置き場所の［ヘルプ］の案内が残っている');
  for (const f of ['help/articles/start/getting-started.md', 'help/articles/start/what-natsu-does.md', 'help/articles/settings/appearance.md']) {
    assert.ok(read(f).includes('サイドバーの ［ヘルプ］（［設定］ のすぐ上）'), `${f} に今の［ヘルプ］の置き場所が無い`);
  }
  assert.ok(read('help/articles/start/overview.md').includes('［ゴミ箱］ の下・［設定］ の上には ［ヘルプ］ があります'), 'start/overview のサイドバーの説明に［ヘルプ］が無い');
  // ［状態をコピー］は設定の左の列のいちばん下（決めたこと 7）。困ったときに Teams へ貼る（決めたこと 8）
  // 0.22.3 Task G2（計画 docs/plans/2026-12-14-private-report.md の R1・R8・AQPR-9）で意図して変えた: 設定の左の列のいちばん下は［バグを報告する］になった（押すと担当に届く）
  const gs = read('help/articles/start/getting-started.md');
  assert.ok(gs.includes('［設定］ の左の列のいちばん下の ［バグを報告する］ を押してください'), 'はじめかたの困ったときに［バグを報告する］が無い');
  assert.ok(read('help/articles/settings/appearance.md').includes('左の列のいちばん下の ［バグを報告する］ を押すと'), '設定の画面の使い方に［バグを報告する］が無い');
});

test('決めたこと 6: カード「ローカル AI」の頭の1行は「文字起こしを PC の中でする AI です」。カード・知らせ・ヘルプ・INSTALL・README に「PC の中の文字起こし」が無く、録音中の「文字起こし中（この PC）」は今のまま', T, () => {
  const app = read('src/renderer/app.html');
  assert.ok(app.includes('<div class="desc">文字起こしを PC の中でする AI です。まだなら起動時に自動で取り込みます。'), 'カードの頭の1行');
  for (const s of ["'ローカル AI：使えます'", '`ローカル AI：使えません（${why}）`', "'ローカル AI：まだ準備できていません'", '>ローカル AI で試す</button>',
    '>ローカル AI を取り込む</button>', "'取り込んだローカル AI に切り替える'"]) assert.ok(app.includes(s), s);
  const files = { 'src/renderer/app.html': code(app), 'src/main.js': code(read('src/main.js')), 'src/mainlib.js': code(read('src/mainlib.js')) };
  for (const f of [...ARTICLES, 'INSTALL.md', 'README.md', 'get-installer.ps1']) files[f] = read(f);
  const bad = [];
  for (const [f, t] of Object.entries(files)) t.split('\n').forEach((l, i) => { if (/PC の中の文字起こし|PC の中で試す/.test(l)) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 80)}`); });
  assert.deepStrictEqual(bad, [], '「PC の中の文字起こし」「PC の中で試す」が残っている');
  // 変えない所（AQ181-11）
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R5）で意図して変えた: 場所の字を where に分けた（字は同じ）
  assert.ok(app.includes("const where = s.route === 'cloud' ? 'クラウド' : 'この PC';") && app.includes('const head = `文字起こし中（${where}）`;'), '録音中の状態の行を変えた');
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R12。持ち主の答え「「ローカル AI」と「取り込んでいない」にそろえる（おすすめ）」）で意図して変えた: 字を今の言い方に
test('総点検の字: 無くなった「設定タブ」と設定の「オンライン」を指さない（A5-2・A5-3）。ログインしていないときの説明はローカル AI が無い PC の動きも書く（A5-1）', T, () => {
  const main = code(read('src/main.js'));
  assert.ok(!main.includes('設定タブ'), 'main の文に「設定タブ」が残っている');
  assert.ok(!code(read('src/claude-cli.js')).includes('設定の「オンライン」'), 'Claude Code の文に設定の「オンライン」が残っている');
  const app = read('src/renderer/app.html');
  const NOLOGIN = 'ログインしていないときと、つながっていないときは、PC の中（ローカル AI）で文字起こしします（ローカル AI を取り込んでいない PC は音声を残し、ログインしてつながると文字起こしします）。';
  assert.ok(app.includes(NOLOGIN), 'ログインの ⓘ');
  assert.strictEqual(require('../src/mainlib').accountMessage('logout'), 'ログアウトしました。これからは、PC の中（ローカル AI）で文字起こしします（ローカル AI を取り込んでいない PC は音声を残し、ログインすると文字起こしします）。');
  assert.ok(read('README.md').includes('ログインしていないときと、つながっていないときは、PC の中（ローカル AI）で文字起こしします（ローカル AI を取り込んでいない PC は音声を残し、ログインしてつながると文字起こしします）。'), 'README');
});

test('総点検の字: ［データ保存先を開く］は data のフォルダ（A5-4）・更新の記録の場所（A5-6）・取り込みの接続先（A5-7）・［更新を確認］の場所（A5-12）・［起動テスト］（A5-9）・更新の大きさ（A3-15）', T, () => {
  const ins = read('INSTALL.md');
  assert.ok(ins.includes('［設定］の［データ保存先を開く］からは、この中の `data` のフォルダ（`%APPDATA%\\natsu\\data`。'), 'INSTALL の［データ保存先を開く］');
  assert.ok(!ins.includes('バックアップはこのフォルダをコピーするだけです。'), 'INSTALL に前のバックアップの1行が残っている');
  assert.ok(read('help/articles/find/delete-and-backups.md').includes('（`%APPDATA%\\natsu\\data`。保存のファイル・メモの画像・毎日の控え）を開けます'), 'ヘルプの［データ保存先を開く］');
  assert.ok(read('help/articles/find/delete-and-backups.md').includes('\n## PC を替えるとき {#move}\n'), 'ヘルプに PC を替えるときの節が無い');
  const up = code(read('src/updater.js'));
  assert.ok(up.includes("'ネットワークに接続できません（理由は %APPDATA%\\\\natsu\\\\update.log に残ります）'") && !up.includes('データ保存先の update.log'), '更新の記録の場所');
  assert.ok(up.includes('少し待ってから［更新を確認］を押してください。続くときは、会社の通信の検査で api.github.com が止められていないかを情報システムに確かめてください'), '更新の確かめの失敗に次の手が無い');
  const ef = read('src/engine-fetch.js');
  assert.ok(ef.includes('huggingface.co・*.hf.co への接続') && ins.includes('`huggingface.co`、`*.hf.co`'), '取り込みの接続先が INSTALL と画面で違う');
  assert.ok(ef.includes('［設定］→［更新］の［更新を確認］を押し、'), '［更新を確認］の場所');
  assert.ok(!ins.includes('［起動テスト］'), 'INSTALL に画面に無い［起動テスト］');
  for (const f of ['README.md', 'INSTALL.md', 'get-installer.ps1', 'src/renderer/app.html', 'help/articles/start/install-update.md']) assert.ok(!read(f).includes('数百KB'), `${f} に「数百KB」`);
  for (const w of ['api.github.com', 'natsu-help.natsu-code.workers.dev', 'chatgpt.com']) assert.ok(ins.includes(`\`${w}\``), `INSTALL の接続先に ${w} が無い`);
});

test('設計書: 0.22.0 の節に D216〜D219 がちょうど1つずつ（D214 の後・「作り方」の前）、D215 は 1.0.0 の計画のために空け、版の表に 0.22.0 の欄。D59・D62・D133・保存の土台の 8 に 2026-12-10 の書き添え。1.0.0 の計画の頭に第4版で書き直す注', T, () => {
  const d = read('docs/plans/natsu-design.md');
  const h = '## 利用者が決めたこと（試しの版 0.22.0。2026-12-09〜12-10）';
  const at = d.indexOf(`\n${h}\n`);
  const end = d.indexOf('\n## 作り方（Superpowers の進め方。');
  assert.ok(at > d.indexOf('\n| D214 |') && at < end, '0.22.0 の節が D214 の後と「作り方」の間に無い');
  const sec = d.slice(at, end);
  for (const n of [216, 217, 218, 219]) assert.strictEqual(d.split(`\n| D${n} |`).length, 2, `D${n} が1つでない`), assert.ok(sec.includes(`\n| D${n} |`), `D${n} が 0.22.0 の節に無い`);
  assert.ok(!d.includes('\n| D215 |'), 'D215 は 1.0.0 の計画の Task G で足す');
  assert.ok(sec.includes('Q-S08・K-34') && sec.includes('D133'), 'D217 に Notion との違いと前の決まりの読み替えが無い');
  for (const w of ['AU-1', 'AU-2', 'AU-5', 'AU-6']) assert.ok(sec.includes(`**${w}「`), `0.22.0 の節に ${w} の改めが無い`);
  const ver = d.split('\n').find((l) => l.startsWith('| 版 | 0.1.0'));
  assert.ok(/ \| 0\.22\.0（試しの版: 計画 `docs\/plans\/2026-12-09-0\.22\.0\.md`[^|]*D216〜D219[^|]*） \| 1\.0\.0 \|/.test(ver), '版の表に 0.22.0 の欄が無い');
  const head = d.split('\n').find((l) => l.startsWith('| 回 | 0a'));
  assert.strictEqual(head.split('|').length, ver.split('|').length, '版の表の見出しと版の行の欄の数が違う');
  for (const id of ['D59', 'D62', 'D133']) {
    const row = d.split('\n').find((l) => l.startsWith(`| ${id} |`));
    assert.ok(row && row.includes('（2026-12-10。0.22.0 の書き添え'), `${id} に 0.22.0 の書き添えが無い`);
  }
  assert.ok(d.split('\n').find((l) => l.startsWith('| 8 | **控え（スナップショット）と壊れたとき**')).includes('AU-4'), '保存の土台の 8 に AU-4 の書き添えが無い');
  assert.ok(read('docs/plans/2026-12-09-1.0.0.md').split('\n').slice(0, 4).join('\n').includes('0.22.x の後に第4版で書き直す'), '1.0.0 の計画の頭に注が無い');
  const plan = read('docs/plans/2026-12-09-0.22.0.md');
  assert.ok(!plan.split('\n')[2].includes('次は NT-1'), '0.22.0 の計画の今の状態が古い');
  assert.ok(plan.includes('\n## Task G の字の一覧（持ち主の OK 待ち）\n'), '0.22.0 の計画に字の一覧が無い');
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R9。持ち主の答え「0.22.0 で直す（おすすめ）」）: ［参照…］で選んだパスは、欄の値を書き替えるだけで
// change の事象が来ない（自動の保存は change で動く）。選んで値が変わったら、その場で保存する（A5-5 の議事録ホットキーと同じ形）
test('TG-R9: ［設定］→［ローカル AI］の詳細設定の［参照…］で選ぶと、その場で1回保存する。同じパス・選ばなかったときは保存しない', { timeout: 20000 }, async () => {
  const { load } = require('./helpers/simrun.js');
  const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
  const picked = { exe: 'C:\\x\\whisper-server.exe', model: 'C:\\x\\ggml-model.bin' };
  const l = await load(APP, { returns: { pickFile: (kind) => picked[kind] } });
  await l.drain();
  for (const [btn, key] of [['pickExeBtn', 'localServerExe'], ['pickModelBtn', 'localModelPath'], ['pickVadBtn', 'vadModelPath']]) {
    const n0 = l.called('saveSettings').length;
    l.byId.get(btn).dispatchEvent({ type: 'click' });
    await l.drain();
    const saved = l.called('saveSettings').slice(n0);
    assert.strictEqual(saved.length, 1, `${btn}: 選んでも保存しない`);
    assert.strictEqual(saved[0].args[0][key], l.byId.get(key).value, `${btn}: 選んだパスを保存しない`);
    assert.ok(l.byId.get(key).value.startsWith('C:\\x\\'), btn);
    l.byId.get(btn).dispatchEvent({ type: 'click' });
    await l.drain();
    assert.strictEqual(l.called('saveSettings').length, n0 + 1, `${btn}: 同じパスで保存した`);
  }
  const l2 = await load(APP, { returns: { pickFile: () => null } });
  await l2.drain();
  const m0 = l2.called('saveSettings').length;
  l2.byId.get('pickExeBtn').dispatchEvent({ type: 'click' });
  await l2.drain();
  assert.strictEqual(l2.called('saveSettings').length, m0, '選ばなかった（取り消した）のに保存した');
  assert.ok(read('INSTALL.md').includes('［参照…］からファイルを選んでも構いません（選んだときに保存されます）。'), 'INSTALL の［参照…］の保存の案内');
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の TG-R11・TG-R12。持ち主の答え「説明に条件とヘルプを足す（おすすめ）」「「ローカル AI」と「取り込んでいない」にそろえる（おすすめ）」）
test('TG-R11・TG-R12: Codex の行の ⓘ に条件とヘルプ。帯のボタンは［ローカル AI を確かめる］、ローカル AI の無い PC は「取り込んでいない」、未設定の文は「ローカル AI …」で始め「未設定」の語を残す', T, () => {
  const app = read('src/renderer/app.html');
  assert.ok(app.includes('aria-controls="codexHelp"') && app.includes('<div class="setpop" id="codexHelp" hidden>'), 'Codex の行に ⓘ が無い');
  assert.ok(app.includes("engine: 'ローカル AI を確かめる'"), '帯のボタン');
  const main = code(read('src/main.js'));
  for (const s of ["'ローカル AI を取り込んでいません（未設定）。［設定］→［ローカル AI］から取り込んでください。'",
    "'ローカル AI の場所が未設定です。［設定］→［ローカル AI］の詳細設定でパスを指定してください。'",
    "'ローカル AI を取り込んでいません。［設定］→［ローカル AI］から取り込んでください'",
    '新しい版のローカル AI（約 ${(s.updateBytes / 1e9).toFixed(1)} GB）があります。［設定］→［ローカル AI］の［新しい版を取り込む］から取り込めます。今のローカル AI はそのまま使えます。',
    "'ローカル AI を取り込んでいないので、音声を残しています。", 'ローカル AI も取り込んでいないため、']) assert.ok(main.includes(s), s);
  for (const [f, t] of [['src/main.js', main], ['src/mainlib.js', code(read('src/mainlib.js'))], ['src/renderer/app.html', code(app)], ['README.md', read('README.md')]]) {
    assert.ok(!/ローカル AI が無い|ローカル AI が入っていない|ローカル AI も準備していない|エンジンを確かめる|新しい版のエンジン|文字起こしエンジンが未設定/.test(t), `${f} に前の言い方が残っている`);
  }
});
