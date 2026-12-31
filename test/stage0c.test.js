/*
 * stage0c.test.js — 第0c回（土台の入れ替え）の形を固定する
 * 実行して確かめられるものは別のファイル（clipboard / update-info / update-app / launch / sqlite-probe / electron-smoke）。
 * ここは、ファイルの形と結線（注釈を落としてから見る）だけを見る。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { productNames } = require('./helpers/other-names');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const tracked = () => execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);
// 注釈に一致して素通りしないよう、注釈を落としてから見る（loopback.test.js と同じ）
const code = (s) => String(s).replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const fnBody = (src, head, end) => { const i = src.indexOf(head); return i < 0 ? '' : src.slice(i, src.indexOf(end, i) + end.length); };

// ---------------------------------------------------------------- EL0
test('EL0: 台帳（.superpowers/）を git に入れない', () => {
  const lines = read('.gitignore').split(/\r?\n/).map((l) => l.trim());
  assert.ok(lines.includes('.superpowers/'), '.gitignore に .superpowers/ が無い');
  assert.deepStrictEqual(tracked().filter((f) => f.startsWith('.superpowers/')), []);
});

test('EL0: src/ のコードと注釈に、ほかの製品の名前を書かない', () => {
  const hits = [];
  for (const f of tracked().filter((x) => /^src\/.*\.(js|html|css|json)$/.test(x))) {
    read(f).split('\n').forEach((line, i) => { if (productNames(line)) hits.push(`${f}:${i + 1}`); });
  }
  assert.deepStrictEqual(hits, []);
});

test('EL0: userData の databases という名前のフォルダを使わない（Electron 32 から Chromium が消す）', () => {
  for (const f of tracked().filter((x) => /^src\/.*\.js$/.test(x))) assert.ok(!/['"`]databases['"`]/.test(read(f)), f);
});

// ---------------------------------------------------------------- EL2
test('EL2: 画面の取り込みの受け口は、断るときに null を渡し、枠の読み取りと callback の例外で main を落とさない', () => {
  const m = code(read('src/main.js'));
  const i = m.indexOf('setDisplayMediaRequestHandler(');
  assert.ok(i > 0);
  const body = m.slice(i, m.indexOf('\n    });', i));
  assert.match(body, /const streams = chooseDisplayMedia\(\{/);
  assert.match(body, /try \{ callback\(streams\); \} catch \(e\) \{/);
  assert.match(body, /try \{ frame = \(request && request\.frame\) \|\| null;/);
  assert.ok(!/callback\(\{\}\)/.test(body), '{} を渡している');
  const lb = code(read('src/loopback.js'));
  assert.ok(!/return \{\};/.test(lb), 'loopback.js が {} を返している');
});

// ---------------------------------------------------------------- EL3
test('EL3: pickDefaultPath は、今のファイルのフォルダ → 前に選んだフォルダ → エンジンの置き場所の順で、あるものを返す', () => {
  const { pickDefaultPath, PICK_KEYS } = require('../src/mainlib');
  const W = path.win32;
  const dirs = new Set(['C:\\tools\\whisper', 'D:\\前に選んだ', 'E:\\試験𠮷\\AppData\\Local\\natsu\\engine']);
  const o = { isDir: (d) => dirs.has(d), p: W, lastDir: 'D:\\前に選んだ', engineRoot: 'E:\\試験𠮷\\AppData\\Local\\natsu\\engine' };
  assert.deepStrictEqual(PICK_KEYS, ['localServerExe', 'localModelPath', 'vadModelPath']);   // 0.10.0 LS-3（D59）で要約の2つを外した
  assert.strictEqual(pickDefaultPath('localServerExe', { localServerExe: 'C:\\tools\\whisper\\whisper-server.exe' }, o), 'C:\\tools\\whisper');
  // 今のファイルのフォルダが無い（消した・別の PC の設定）→ 前に選んだフォルダ
  assert.strictEqual(pickDefaultPath('localModelPath', { localModelPath: 'Z:\\無い\\m.bin' }, o), 'D:\\前に選んだ');
  // 外した要約のキーは知らないキー（設定の値を読まない。0.10.0 LS-3）
  assert.strictEqual(pickDefaultPath('sumModelPath', { sumModelPath: 'C:\\tools\\whisper\\m.gguf' }, o), 'D:\\前に選んだ');
  // 空 → 前に選んだ → それも無ければエンジンの置き場所
  assert.strictEqual(pickDefaultPath('vadModelPath', { vadModelPath: '' }, o), 'D:\\前に選んだ');
  assert.strictEqual(pickDefaultPath('vadModelPath', {}, { ...o, lastDir: '' }), 'E:\\試験𠮷\\AppData\\Local\\natsu\\engine');
  // どれも無ければ undefined（Electron の既定に任せる）
  assert.strictEqual(pickDefaultPath('vadModelPath', {}, { ...o, isDir: () => false }), undefined);
  // 知らないキーでは設定の値を読まない（画面から任意のキーで設定の中身を開かせない）
  assert.strictEqual(pickDefaultPath('dataDir', { dataDir: 'C:\\tools\\whisper\\x' }, o), 'D:\\前に選んだ');
  assert.strictEqual(pickDefaultPath('__proto__', {}, { ...o, lastDir: '' }), 'E:\\試験𠮷\\AppData\\Local\\natsu\\engine');
});

test('EL3: 設定の値が相対パスやファイル名だけなら、そのフォルダ（作業フォルダ）では開かない', () => {
  const { pickDefaultPath } = require('../src/mainlib');
  const W = path.win32;
  // '.' や 'models' も「ある」と答える isDir にして、相対の候補を絶対かどうかだけで外すことを確かめる
  const o = { isDir: () => true, p: W, lastDir: 'D:\\前に選んだ', engineRoot: 'E:\\試験𠮷\\engine' };
  assert.strictEqual(pickDefaultPath('localServerExe', { localServerExe: 'whisper-server.exe' }, o), 'D:\\前に選んだ');
  assert.strictEqual(pickDefaultPath('localModelPath', { localModelPath: 'models\\m.bin' }, o), 'D:\\前に選んだ');
  assert.strictEqual(pickDefaultPath('vadModelPath', { vadModelPath: 'x.bin' }, { ...o, lastDir: '.' }), 'E:\\試験𠮷\\engine');
  assert.strictEqual(pickDefaultPath('vadModelPath', { vadModelPath: 'x.bin' }, { ...o, lastDir: '', engineRoot: 'engine' }), undefined);
  // 絶対パスなら今までどおり、そのフォルダ
  assert.strictEqual(pickDefaultPath('localServerExe', { localServerExe: 'C:\\tools\\w\\whisper-server.exe' }, o), 'C:\\tools\\w');
});

test('EL3: 画面はキーの名前だけを送り、main は defaultPath を渡し、選んだフォルダを覚える', () => {
  const preload = read('src/preload.js');
  assert.ok(preload.includes("  pickFile: (kind, key) => ipcRenderer.invoke('dialog:pick', kind, key),"));
  const app = read('src/renderer/app.html');
  assert.ok(app.includes('const p = await window.koeApp.pickFile(kind, target);'));
  const m = code(read('src/main.js'));
  const pick = fnBody(m, "ipcMain.handle('dialog:pick'", '\n  });');
  assert.match(pick, /async \(_e, kind, key\) =>/);
  assert.match(pick, /pickDefaultPath\(String\(key \|\| ''\), settings,/);
  assert.match(pick, /\.\.\.\(defaultPath \? \{ defaultPath \} : \{\}\)/);
  assert.match(pick, /lastPickDir = path\.dirname\(res\.filePaths\[0\]\);/);
});

test('EL3: 画面の［選ぶ］ボタンが、それぞれのキーの名前を送る（simrun）', async () => {
  const { load } = require('./helpers/simrun.js');
  const l = await load(path.join(ROOT, 'src', 'renderer', 'app.html'));
  // 0.10.0 LS-3（D59）で意図して直した: 要約の2つの［選ぶ］を外した
  for (const [btn, kind, key] of [['pickExeBtn', 'exe', 'localServerExe'], ['pickModelBtn', 'model', 'localModelPath'], ['pickVadBtn', 'model', 'vadModelPath']]) {
    l.byId.get(btn).dispatchEvent({ type: 'click' });
    await l.drain();
    const c = l.called('pickFile').pop();
    assert.deepStrictEqual(c.args, [kind, key], btn);
  }
});

// ---------------------------------------------------------------- EL4（main）
// 0.22.0 AUDIT A2-3・A3-6（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）で意図して変えた: 前は SHA-256 が無ければ照らさずに当てていた
// （トレイは r.sha256 || ''、設定は画面の住所から引いた値 || ''）。今は確かめた更新（mainlib.updateOfferOf: https の住所と SHA-256 が要る）だけを、
// 同じ当ての係（applyCheckedUpdate）で当てる。SHA-256 が無い更新は当てない（test/stage220.audit-a.test.js）
test('EL4: main は3か所（設定・起動時・トレイ）とも updater.updateNotice の文を使い、当てるときに SHA-256 を渡す', () => {
  const m = code(read('src/main.js'));
  const wn = fnBody(m, 'function withNotice(r)', '\n}');
  assert.ok(wn.includes('notice: updater.updateNotice(r, t)'));
  assert.ok(wn.includes('applyable: Boolean(t.ok && !(r && (r.reinstall || r.test)))'), '入れ直しが要る版・テスト用の取得先で「更新して再起動」を出しうる');
  assert.match(fnBody(m, "ipcMain.handle('update:check'", '\n  });'), /return withNotice\(r\);/);
  assert.match(m, /sendToMainWin\('update:available', withNotice\(r\)\)/);
  const tray = fnBody(m, 'async function checkUpdateFromTray()', '\n}');
  assert.ok(tray.includes('const n = withNotice(r).notice;'), 'トレイが同じ文を使っていない');
  assert.ok(tray.includes("if (n.action === 'download')"));
  assert.ok(tray.includes('const offer = lib.updateOfferOf(r);') && tray.includes('await applyCheckedUpdate(offer, target.root, () => {})'));
  assert.ok(fnBody(m, "ipcMain.handle('update:apply'", '\n  });').includes('return applyCheckedUpdate(offer, t.root,'));
  assert.ok(fnBody(m, 'function applyCheckedUpdate(offer, root, onProgress)', '\n}').includes('{ sha256: offer.sha256 }'));
  assert.ok(!/sha256: [^\n]*\|\| ''/.test(m), 'SHA-256 が無いときに空で当てる形が残っている');
});

// ---------------------------------------------------------------- EL4（release.yml）
// 0.19.0 DS-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 5・CR2・CR3）で意図して変えた: 下書きを作るのは release の仕事から
// publish の仕事に移した（release は zip → 情報 → artifact）。下書きの守り（targetCommitish）は publish の今のリポジトリの下書きの段に残し、配る側の下書きの題の守りを足した。
// 公開の段の if は「公開してよいか」の段（publish を入れた release/<札> の枝だけ: F274）で、下書きのまま止める段はその答えが true でないとき
test('EL4: release.yml は natsu-update.json を作って添え、Run workflow の入力で下書きのまま止められる', () => {
  const { jobsOf, stepsOf } = require('./helpers/yml');
  const y = read('.github/workflows/release.yml');
  const j = jobsOf(y);
  const st = stepsOf(j.release);
  const iZip = st.findIndex((s) => s.includes('zip -q -r -X'));
  const iInfo = st.findIndex((s) => s.includes('node tools/update-info.js "release/natsu-src-${VER}.zip" "$RUNNER_TEMP/notes.md" > release/natsu-update.json'));
  const iArt = st.findIndex((s) => /uses: actions\/upload-artifact@/.test(s) && s.includes('name: release-files') && s.includes('path: release/'));
  assert.ok(iZip >= 0 && iInfo > iZip && iArt > iInfo, `順が違う（zip → 情報 → artifact）: ${iZip},${iInfo},${iArt}`);
  const pst = stepsOf(j.publish);
  const dist = pst.find((s) => s.includes('dgh release create'));
  assert.ok(dist && dist.includes('--draft "$ZIP" out/natsu-update.json'), '配る側の下書きに natsu-update.json を添えていない');
  assert.ok(dist.includes('dgh release upload "$TAG" --repo "$DIST_REPO" "$ZIP" out/natsu-update.json'), '下書きに zip と情報が無いときに添えていない');
  assert.ok(dist.includes('if [ "$TITLE" != "$TAG（下書き: $GITHUB_SHA）" ]; then'), '配る側の下書きの題（commit）を照らしていない');
  // 別の commit を指す下書きを使い回さない（exe が作り直されず、古い commit にタグが付く）
  const src = pst.find((s) => s.includes('gh release create "$TAG" --repo "$GITHUB_REPOSITORY"'));
  assert.ok(src && src.indexOf('jq -r .target_commitish') > 0 && src.indexOf('jq -r .target_commitish') > src.indexOf('gh release create'), '今のリポジトリの既存の下書きの commit を照らしていない');
  assert.ok(src.includes('!= "$GITHUB_SHA" ]; then') && /::error::下書き \$TAG は別の commit/.test(src));
  assert.match(y, /^      publish:\n        description: '[^']+'\n        required: false\n        type: boolean\n        default: true$/m);
  assert.match(j.publish, /^      PUBLISH: \$\{\{ \(github\.event_name != 'workflow_dispatch' \|\| inputs\.publish\) && 'true' \|\| 'false' \}\}$/m);
  const go = pst.find((s) => /^\s*id: go$/m.test(s));
  assert.match(go, /^\s*if: env\.PUBLISH == 'true' && github\.ref_name == format\('release\/\{0\}', needs\.release\.outputs\.tag\)$/m);
  assert.ok(pst.some((s) => /^\s*if: steps\.go\.outputs\.go != 'true'$/m.test(s) && s.includes('GITHUB_STEP_SUMMARY')));
  assert.strictEqual(require('../src/updater').INFO_ASSET, 'natsu-update.json');
});

// ---------------------------------------------------------------- EL6
// 0.10.0 PB-1 で意図して変えた（D76）: ポータブル版を作らない（NSIS だけ）
// 0.19.0 EL-2（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 9・CR1）で意図して変えた: Electron は 45 の最新のパッチ 45.5.0、engines.electron は >=45.5.0
test('EL6: Electron は 45.5.0、electron-builder は 26.17.0 にきっちり固定し、engines.electron は >=45.5.0。asar は使わず、NSIS を作る', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.devDependencies.electron, '45.5.0');
  assert.strictEqual(pkg.devDependencies['electron-builder'], '26.17.0');
  for (const [k, v] of Object.entries(pkg.devDependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, `${k} が ${v}（package-lock.json が無いので、^ や ~ だと出す日で版が変わる）`);
  assert.strictEqual(pkg.engines.electron, '>=45.5.0');
  assert.strictEqual(pkg.build.asar, false);
  assert.deepStrictEqual(pkg.build.win.target, ['nsis']);
  assert.strictEqual(pkg.build.portable, undefined, 'build.portable が残っている');
  assert.strictEqual(pkg.scripts.dist, undefined, 'npm の dist（ポータブル版を作る）が残っている');
});

// ---------------------------------------------------------------- 案内（Task 9・16。0.3.0 で1つの版にまとめた）
test('案内: ソースから起動する人に Node.js 22.12 以上と本体の取り込みを、配る人に入れ直しのしかたを書いている', () => {
  const readme = read('README.md');
  assert.ok(readme.includes('Node.js 22.12 以上'));
  assert.ok(readme.includes('NODE_USE_SYSTEM_CA') && readme.includes('22.19'));
  assert.ok(/^## 入れ直し（0\.3\.0 から）$/m.test(read('INSTALL.md')));
});
