'use strict';
// 変更危険度ゲートそのものを検査する。
// 「落ちるべきものが落ち、落ちてはいけないもので落ちない」を機械が確かめ続ける。
// これが無いと、ゲートは静かに空振りしはじめる（過去に正規表現検査で実際に起きた）。
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const H = require('../tools/lib/htmltree');
const E = require('../tools/hedit');
const HTMLS = ['src/renderer/app.html', 'src/renderer/overlay.html'];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hasGit = (() => { try { cp.execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, stdio: 'ignore' }); return true; } catch { return false; } })();

test('HTML が木として正しい（閉じ忘れ・相手のいない閉じタグが無い）', () => {
  for (const f of HTMLS) {
    const r = H.parse(read(f), f);
    assert.deepStrictEqual(r.errors, [], `${f}: ${JSON.stringify(r.errors)}`);
    assert.ok(H.elements(r).length > 20, `${f} の要素が少なすぎる（検査が空振りしている）`);
  }
});

test('hedit の自己検査が、要素を落とす編集を必ず拒む', () => {
  const src = read('src/renderer/app.html');
  // 「最後のカードより後ろを切り落とす」= v0.10.3 の事故そのもの
  const cut = src.replace(/<span class="save-msg" id="saveMsg"><\/span>/, '');
  const { bad } = E.verify(src, cut, 'app.html');
  assert.ok(bad.some((b) => b.includes('要素が増減した')), '要素の消失を拒めていない: ' + JSON.stringify(bad));
});

test('hedit の自己検査が、閉じタグの道連れを必ず拒む', () => {
  const S = require('../tools/lib/sel');
  const src = read('src/renderer/app.html');
  const root = H.parse(src, 'app.html');
  const scroll = S.matches(root, '#tabSettings > .scroll')[0];
  const card1 = S.matches(root, '#tabSettings > .scroll > .card')[0];
  assert.ok(scroll && card1 && scroll.closeStart != null);
  // 枠を閉じる </div> を1枚目のカードの直後へ動かす（v0.10.2 の事故そのもの）。
  // 開閉の総数は変わらないので、数を数える検査では捕まらない。
  const close = src.slice(scroll.closeStart, scroll.end);
  const broken = src.slice(0, card1.end) + close
    + src.slice(card1.end, scroll.closeStart) + src.slice(scroll.end);
  assert.strictEqual((broken.match(/<div/g) || []).length, (src.match(/<div/g) || []).length);
  assert.strictEqual((broken.match(/<\/div>/g) || []).length, (src.match(/<\/div>/g) || []).length);
  const { bad, moved } = E.verify(src, broken, 'app.html');
  assert.ok(bad.length || moved.length, '枠からの離脱を拒めていない');
  assert.ok(moved.some((m) => m.includes('div.scroll')), '離脱した枠を名指しできていない: ' + JSON.stringify(moved.slice(0, 2)));
});

// 壊れ方の見本: 今のファイルを小さな git に写し、わざと壊した版を commit して、その範囲をゲートにかける（このリポジトリの過去の commit に頼らない）
const scratch = (() => {
  let dir = null; let base = '';
  const g = (...a) => cp.execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t', ...a], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).toString().trim();
  const start = () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-gate-'));
    process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* 一時フォルダなので残ってもよい */ } });
    const files = cp.execFileSync('git', ['ls-files'], { cwd: ROOT }).toString().split('\n').filter((f) => /^(src|relay|tools|\.github)\/|^[^/]+$/.test(f) && /\.(js|cjs|mjs|html|css|json|ps1|yml|bat)$/.test(f) && fs.existsSync(path.join(ROOT, f)));
    for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f)); }
    g('init', '-q'); g('add', '-A'); g('commit', '-q', '-m', 'base'); base = g('rev-parse', 'HEAD');
  };
  // edits: { ファイル: (前の中身 か null) => 後の中身 }
  return (edits) => {
    if (!dir) start();
    g('reset', '-q', '--hard', base); g('clean', '-qfd');
    for (const [f, fn] of Object.entries(edits)) {
      const p = path.join(dir, f); const before = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; const after = fn(before);
      assert.notStrictEqual(after, before, `${f}: 見本の壊し方が当たっていない`);
      fs.writeFileSync(p, after);
    }
    g('add', '-A'); g('commit', '-q', '-m', 'edit');
    return { dir, base, head: g('rev-parse', 'HEAD'), risk: require(path.join(dir, 'tools', 'risk.js')) };
  };
})();
const swap = (from, to) => (s) => { assert.strictEqual(s.split(from).length, 2, `見本の元の字が1つでない: ${from.slice(0, 60)}`); return s.split(from).join(to); };

test('ゲートが、実機で起きた5件のデグレと同じ壊し方を止める', { skip: !hasGit && 'git が無い' }, () => {
  const S = require('../tools/lib/sel');
  const cardOut = (src) => {
    const root = H.parse(src, 'app.html');
    const scroll = S.matches(root, '#tabSettings > .scroll')[0]; const card1 = S.matches(root, '#tabSettings > .scroll > .card')[0];
    return src.slice(0, card1.end) + src.slice(scroll.closeStart, scroll.end) + src.slice(card1.end, scroll.closeStart) + src.slice(scroll.end);
  };
  const OV = 'src/renderer/overlay.html'; const APP = 'src/renderer/app.html';
  const cases = [
    { edits: { 'src/main.js': swap('    frame: false, transparent: true, resizable: false, movable: true,\n', '    frame: false, transparent: true, resizable: false, movable: true, backgroundThrottling: false,\n') }, want: ['透過ウィンドウの地雷'], why: '透過破壊（backgroundThrottling）' },
    { edits: { [APP]: cardOut, [OV]: (h) => swap('.pbtn.ng:hover { color: #fff; }', '.pbtn.ng:hover { color: #1b1e25; }')(swap('    background: #262626;\n    border: 1px solid rgba(255, 255, 255, 0.14);\n', '    background: #262626; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38); backdrop-filter: blur(24px);\n    border: 1px solid rgba(255, 255, 255, 0.14);\n')(h)) }, want: ['HTML-枠からの離脱', '透過ウィンドウの地雷', '地とインクの向き'], why: '暗色の地と影・カードの枠外' },
    { edits: { [APP]: (s) => s.replace(/<span class="save-msg" id="saveMsg"><\/span>/, '') }, want: ['HTML-要素の消失', 'HTML-参照の破れ'], why: '画面の部品の切り落とし' },
  ];
  for (const c of cases) {
    const x = scratch(c.edits);
    const rules = new Set(x.risk.analyze(x.base, x.head).findings.filter((f) => f.level === 'BLOCK').map((f) => f.rule));
    for (const w of c.want) assert.ok(rules.has(w), `${c.why}で「${w}」が出ていない。出たのは ${[...rules].join(', ')}`);
  }
});

// 0.16.0 R121: 30 件の検査に予算を置く（越えたら、何件目のどの commit までを見たかと commit ごとの時間を言って落ちる。黙って止まらない）。
// analyze の1回は今 1 秒ほど（R121 の前は git の起動が約 390 回で 2〜3 秒・CI の Linux で 30 件 104 秒・Windows で 493 秒）。
// 1回の git が止まったときは risk.js の git の見張り（GIT_TIMEOUT_MS）が、その git の引数を言って落とす（同期の analyze の間は test の timeout が効かない）
const GATE_30_BUDGET_MS = 300000;
test('ゲートが、健全なコミットでは鳴らない（誤検知の実測）', { skip: !hasGit && 'git が無い' }, () => {
  const R = require('../tools/risk');
  const log = cp.execFileSync('git', ['log', '--format=%h', '-30'], { cwd: ROOT }).toString().trim().split('\n');
  let checked = 0;
  const t0 = Date.now();
  const took = [];
  for (const h of log) {
    let b;
    try { b = cp.execFileSync('git', ['rev-parse', '--short', h + '^'], { cwd: ROOT }).toString().trim(); } catch { continue; }
    const t = Date.now();
    const news = R.analyze(b, h).findings.filter((f) => f.level === 'BLOCK' && f.rule !== '復旧の導線' && f.rule !== '配布-ps1');
    took.push(`${h} ${((Date.now() - t) / 1000).toFixed(1)}秒`);
    assert.deepStrictEqual(news.map((f) => f.rule + ': ' + f.msg.split('\n')[0]), [], `健全な ${h} で鳴った`);
    checked++;
    assert.ok(Date.now() - t0 <= GATE_30_BUDGET_MS, `健全なコミットの検査が ${GATE_30_BUDGET_MS / 1000} 秒を越えた（${checked} 件目の ${h} まで。commit ごと: ${took.join('・')}）`);
  }
  // 履歴が 30 件より短い間は、あるだけ全部を見る（親の無い最初の commit は除く）
  const roots = cp.execFileSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: ROOT }).toString().trim().split('\n').length;
  assert.ok(checked >= Math.min(20, log.length - roots), `検査したコミットが ${checked} 件しかない（空振り）`);
});

// 0.16.0 R121（f58b2bb の CI の mutate-2 が元のままの確かめの 600 秒で切られた）: 上の「健全なコミット」の 30 件は、analyze の1回で git を約 390 回
// 起動していた（checkPs1 が .js を1つずつ git show で読む）。CI の Linux で 104 秒・Windows で 493 秒かかり、テストの中でいちばん長い。
// .js は writeFileSync の字のあるものだけを git grep の1回で選んでから読む（決まりは同じ）
test('R121: analyze の1回は git を 40 回までしか起動しない（.js を1つずつ git show で読まない）', { skip: !hasGit && 'git が無い', timeout: 60000 }, () => {
  const code = "const cp = require('child_process'); const o = cp.execFileSync; let n = 0;"
    + "cp.execFileSync = function (f, ...a) { if (f === 'git') n += 1; return o.call(this, f, ...a); };"
    + "require('./tools/risk').analyze('HEAD^', 'HEAD'); console.log(n);";
  const x = scratch({ 'src/mainlib.js': (s) => `${s}\n// 見本\n` });
  const r = cp.spawnSync(process.execPath, ['-e', code], { cwd: x.dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const n = Number(r.stdout.trim());
  assert.ok(n > 0 && n <= 40, `analyze の1回で git を ${n} 回起動した`);
});
test('R121: risk.js の git はどれも見張り（timeout）付きで起動し、止まった git（ETIMEDOUT）は「読めない」に飲まずに、その git の引数を言って落ちる', { skip: !hasGit && 'git が無い', timeout: 60000 }, () => {
  const code = "const cp = require('child_process'); const o = cp.execFileSync; const seen = []; let stalled = false;"
    + "cp.execFileSync = function (f, a, opt) { if (f === 'git') { seen.push(opt && opt.timeout); if (!stalled && a[0] === 'show') { stalled = true; const e = new Error('spawnSync git ETIMEDOUT'); e.code = 'ETIMEDOUT'; throw e; } } return o.call(this, f, a, opt); };"
    + "let msg = ''; let flag = false; try { require('./tools/risk').analyze('HEAD^', 'HEAD'); } catch (e) { msg = e.message; flag = Boolean(e.gitStall); }"
    + "console.log(JSON.stringify({ msg, flag, n: seen.length, untimed: seen.filter((t) => !(t > 0)).length }));";
  const x = scratch({ 'src/mainlib.js': (s) => `${s}\n// 見本\n` });
  const r = cp.spawnSync(process.execPath, ['-e', code], { cwd: x.dir, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout.trim());
  assert.ok(got.n > 0 && got.untimed === 0, `見張りの無い git がある: ${JSON.stringify(got)}`);
  assert.ok(got.flag && /^git show .* 秒で終わらない（止まった git）$/.test(got.msg), `止まった git を名前付きで落とさない: ${JSON.stringify(got)}`);
});
test('R121: ps1WriterCandidates は writeFileSync と .ps1 の字の両方がある .js・.cjs・.mjs（今の ls-files にあるもの。tools/write-ps1 を除く）を、1つずつ読んだときと同じだけ選ぶ', { skip: !hasGit && 'git が無い', timeout: 30000 }, () => {
  const R = require('../tools/risk');
  const tracked = cp.execFileSync('git', ['ls-files'], { cwd: ROOT }).toString().split('\n');
  const want = tracked.filter((f) => /\.(js|cjs|mjs)$/.test(f) && !f.startsWith('tools/write-ps1') && fs.existsSync(path.join(ROOT, f)) && [fs.readFileSync(path.join(ROOT, f), 'utf8')].every((t) => t.includes('writeFileSync') && t.includes('.ps1')));
  assert.ok(want.length >= 1, '見本が無い（このテストの前提が崩れた）');
  assert.deepStrictEqual([...R.ps1WriterCandidates(null)].sort(), want.sort(), '作業ツリーの候補が1つずつ読んだときと違う');
  const head = R.ps1WriterCandidates('HEAD');
  // 0.17.0 NX-7 の CI（run 43981672801）の直し: tools/mutants.js が 1 MiB を越え、execFileSync の既定の maxBuffer（1 MiB）で git show が ENOBUFS で落ちた。
  // 読む物は risk.js の gitBuf と同じ 64 MiB まで受ける（意図「HEAD の候補はどれも writeFileSync と .ps1 の字がある」は変えない）
  assert.ok(head.length >= 1 && head.every((f) => [cp.execFileSync('git', ['show', `HEAD:${f}`], { cwd: ROOT, maxBuffer: 64 << 20 }).toString()].every((t) => t.includes('writeFileSync') && t.includes('.ps1'))), 'HEAD の候補に writeFileSync か .ps1 の無いファイルがある');
  assert.ok(R.ps1WriterCandidates('INDEX').length >= 1, 'コミット予定の候補が無い');
  assert.ok(!head.includes('tools/write-ps1.js'), 'tools/write-ps1 を候補にした');
});

// 0.16.0 R122（rv55 軽い 4）: 持ち主の git の設定が color.ui=always（か color.grep=always）だと、git grep の名前に色の字が付き、候補が 0 になって
// .ps1 の書き出し口の決まりが黙って外れていた。--no-color で色を付けさせない（設定は GIT_CONFIG_* の環境の変数で子の git にだけ渡す）
test('R122・rv55 軽い 4: color.ui=always・color.grep=always の git の設定でも、ps1WriterCandidates は色の無いときと同じ候補を選ぶ（作業ツリー・HEAD・コミット予定）', { skip: !hasGit && 'git が無い', timeout: 30000 }, () => {
  const R = require('../tools/risk');
  const want = [null, 'HEAD', 'INDEX'].map((rev) => [...R.ps1WriterCandidates(rev)].sort());
  assert.ok(want.every((w) => w.length >= 1), '見本が無い（このテストの前提が崩れた）');
  const env = { ...process.env, GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'color.ui', GIT_CONFIG_VALUE_0: 'always', GIT_CONFIG_KEY_1: 'color.grep', GIT_CONFIG_VALUE_1: 'always' };
  delete env.NODE_TEST_CONTEXT;
  const code = "const R = require('./tools/risk'); console.log(JSON.stringify([null, 'HEAD', 'INDEX'].map((rev) => [...R.ps1WriterCandidates(rev)].sort())));";
  const r = cp.spawnSync(process.execPath, ['-e', code], { cwd: ROOT, encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout.trim()), want, '色を付ける git の設定で候補が変わる（git grep に --no-color が無い）');
});
// 0.16.0 R122（rv55 軽い 5）: --base-tag（リリースのとき）の git describe・git rev-list は見張りの無い execFileSync だった。gitBuf を通して見張りを付け、
// 止まった git は rev-list へ落ちずに、その git の引数を言って落ちる
const baseTagRun = (mode) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-basetag-'));
  const pre = path.join(dir, 'pre.js');
  fs.writeFileSync(pre, "'use strict';\nconst cp = require('child_process'); const o = cp.execFileSync; const seen = [];\n"
    + "cp.execFileSync = function (f, a, opt) { if (f === 'git') { seen.push([a[0], opt && opt.timeout]);"
    + (mode === 'stall' ? " if (a[0] === 'describe') { const e = new Error('spawnSync git ETIMEDOUT'); e.code = 'ETIMEDOUT'; throw e; }" : '')
    + " } return o.call(this, f, a, opt); };\n"
    + "process.on('exit', () => { process.stderr.write('\\nGITSEEN ' + JSON.stringify(seen) + '\\n'); });\n");
  try {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = cp.spawnSync(process.execPath, ['-r', pre, path.join('tools', 'risk.js'), '--base-tag', '--staged'], { cwd: ROOT, encoding: 'utf8', env, timeout: 120000 });
    const m = /GITSEEN (.*)/.exec(r.stderr || '');
    return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', seen: m ? JSON.parse(m[1]) : null };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
test('R122・rv55 軽い 5: --base-tag の git もどれも見張り（timeout）付き。止まった git describe は rev-list へ落ちずに、その git の引数を言って落ちる', { skip: !hasGit && 'git が無い', timeout: 120000 }, () => {
  const ok = baseTagRun('ok');
  assert.ok(ok.seen && ok.seen.length > 0, `git の起動が見えない: ${ok.stderr.slice(-400)}`);
  assert.ok(/基準=\S+/.test(ok.stdout), `--base-tag の基準が出ない: ${ok.stdout.slice(0, 400)}`);
  assert.deepStrictEqual(ok.seen.filter(([, t]) => !(t > 0)).map(([c]) => c), [], '見張りの無い git がある');
  const stall = baseTagRun('stall');
  assert.notStrictEqual(stall.status, 0, '止まった git describe で落ちない');
  assert.match(stall.stderr, /git describe --tags --abbrev=0 が \d+ 秒で終わらない（止まった git）/, '止まった git の引数を言わない');
  assert.ok(stall.seen && !stall.seen.some(([c]) => c === 'rev-list'), '止まった git describe を rev-list の道へ飲んだ');
});

test('N2・F9: 台帳にある意図した移動だけ WARN「意図した移動」。台帳に無い id・枠・ファイルの離脱は今までどおり BLOCK', () => {
  const R = require('../tools/risk');
  const before = '<section id="tabNotes" class="tab active"><div class="notes"><aside class="side"><input id="searchBox"><div id="plist"></div><button id="mtToggleBtn"></button><button id="mtDiscardBtn"></button><button id="fltAll"></button><button id="fltActions"></button><button id="fltFull"></button></aside><div class="page" id="pageWrap"><div id="pTitle"></div></div></div></section>';
  const moved = '<aside class="side"><input id="searchBox"><div id="plist"></div><button id="mtToggleBtn"></button><button id="mtDiscardBtn"></button><button id="fltAll"></button><button id="fltActions"></button><button id="fltFull"></button></aside><section id="tabNotes" class="tab active"><div class="notes"><div class="page" id="pageWrap"><div id="pTitle"></div></div></div></section>';
  const rules = (b, a, f = 'src/renderer/app.html') => R.htmlFindings(f, b, a).map((x) => `${x.level} ${x.rule}`);
  assert.deepStrictEqual(rules(before, moved), ['WARN 意図した移動']);
  const alsoTitle = moved.replace('<div id="pTitle"></div></div></div></section>', '</div></div></section><div id="pTitle"></div>');
  assert.ok(rules(before, alsoTitle).includes('BLOCK HTML-枠からの離脱'), '台帳に無い id（pTitle）まで通した');
  assert.ok(rules(before, moved, 'src/renderer/other.html').includes('BLOCK HTML-枠からの離脱'), 'ほかのファイルまで通した');
  // 同じ枠を失った組に台帳に無い id が1つでも混ざれば BLOCK（失った枠の並びだけで通さない。pTitle は失う枠の並びが違うので、これとは別に見る）
  const stray = (h) => h.replace('</aside>', '</aside><b id="stray"></b>');
  assert.ok(rules(stray(before), stray(moved)).includes('BLOCK HTML-枠からの離脱'), '台帳に無い id（stray）が同じ枠を失ったのに通した');
  for (const m of require('../tools/lib/moves')) assert.ok(m.why && m.file && m.ids.length && m.lost.length, '台帳の行に理由が無い');
  // 台帳を広げるには、このテストも直す（点検で必ず目に入る。黙ってほかの離脱を通す口にしない）
  assert.deepStrictEqual(require('../tools/lib/moves').map((m) => `${m.file} ${m.lost.join(' / ')}: ${m.ids.join(',')}`),
    ['src/renderer/app.html section#tabNotes.tab.active / div.notes: mtToggleBtn,mtDiscardBtn,searchBox,fltAll,fltActions,fltFull,plist',
      'src/renderer/app.html aside#side.side: searchBox,fltAll,fltActions,fltFull',
      'src/renderer/app.html section#tabNotes.tab.active / div.notes / div#pageWrap.page / div.phead / div.pcol: pActs,pMore,pMenu',
      'src/renderer/app.html section#tabNotes.tab.active / div.notes / aside.side: searchBox,fltAll,fltActions,fltFull',
      'src/renderer/app.html section#tabNotes.tab.active / div.notes / div#pageWrap.page / div.phead: pActs',
      // 0.9.0 U-1（SP1・D24）で足した: 設定の section を設定のポップアップへ移す（中の id は全部そのまま）
      `src/renderer/app.html div.app / div.col: ${['tabSettings', 'appearanceCard', 'appearanceTitle', 'themeSel', 'accountCard', 'accountTitle', 'accountOut', 'accountSignIn', 'accountIn', 'accountWho', 'accountLogout', 'accountMsg', 'verNow', 'chkUpdBtn', 'applyUpdBtn', 'updMsg', 'updNotes', 'hotkey', 'hotkeyWarn', 'meetingHotkey', 'meetingHotkeyWarn', 'pillPos', 'micSelect', 'micReloadBtn', 'useSystemAudio', 'spkField', 'spkNow', 'spkReloadBtn', 'spkSettingsBtn', 'language', 'autoPaste', 'removeFillers', 'soundFeedback', 'autoLaunch', 'stayInTray', 'dictionary', 'dictWarn', 'useBuiltinTerms', 'claudeState', 'claudeTest', 'claudeLogin', 'claudeInstall', 'claudeHelp', 'claudeExe', 'onlineMsg', 'engineState', 'testBtn', 'testMsg', 'testSumMsg', 'engineNote', 'engineFetch', 'engineFetchSummary', 'engineFetchBar', 'engineFetchBtn', 'engineFetchPause', 'engineFetchSwitch', 'engineDirBtn', 'engineFetchCopy', 'engineFetchMsg', 'engineFetchList', 'engineFetchRows', 'engineAdv', 'localServerExe', 'pickExeBtn', 'localModelPath', 'pickModelBtn', 'localThreads', 'localPort', 'useVad', 'vadState', 'vadModelPath', 'pickVadBtn', 'suppressNst', 'sumServerExe', 'pickSumExeBtn', 'sumModelPath', 'pickSumModelBtn', 'sumThreads', 'sumPort', 'sumCtx', 'testSumBtn', 'segmentSec', 'engineIdleMin', 'saveMsg', 'openDataBtn'].join(',')}`,
      // 0.14.0 DQ-3 直し3（R203）で足した: 「口述の文を AI で整える」の説明と注意を label.check の外の .ctext へ出した（R202 の div.checkrow の形）
      'src/renderer/app.html label.check: aiTidyDesc,aiTidyWarn',
      // D243 で足した: ［アイコンと色をリセット］を窓の下へ移した
      'src/renderer/app.html div.icbar: iconClear',
      // D250 で足した: 設定の説明を同じ行の ⓘ の吹き出しへ移し、「VAD（無音スキップ）を使う」の行を div.checkrow の形にした
      'src/renderer/app.html span.ctext: meetingDetectDesc,autoStopLeaveDesc,autoStopQuietDesc,useBuiltinTermsDesc',
      'src/renderer/app.html label.check: vadState',
      // 0.9.0 O-3 で足した: 録音バーの作り直しで、状態の文を真ん中の列からピルの直の子へ移した（D25）
      'src/renderer/overlay.html div.center: status']);
});

// 第1b回の「台帳にある意図した移動だけ WARN」と同じ形の rules(before, after)（あちらはテストの中の const なので、ここでも作る）
test('1b2 L-1・G1: 検索の欄と「…」の移動は、1つ前の版からでも natsu-v0.5.0 からでも台帳に当たって WARN。台帳に無い id を混ぜると BLOCK', () => {
  const R = require('../tools/risk');
  const rules = (b, a, f = 'src/renderer/app.html') => R.htmlFindings(f, b, a).map((x) => `${x.level} ${x.rule}`);
  const filters = '<div class="filters"><button id="fltAll"></button><button id="fltActions"></button><button id="fltFull"></button></div>';
  const v050 = `<section id="tabNotes" class="tab active"><div class="notes"><aside class="side"><input id="searchBox">${filters}<div id="plist"></div></aside>`
    + '<div class="page" id="pageWrap"><div class="phead"><div class="pacts" id="pActs"></div><div id="pTitle"></div></div></div></div></section>';
  const b1b = `<div class="app"><aside class="side" id="side"><input id="searchBox">${filters}<div id="plist"></div></aside><div class="col"><div class="topbar"></div><main>`
    + '<section id="tabNotes" class="tab active"><div class="notes"><div class="page" id="pageWrap"><div class="phead"><div class="pcol"><div class="pacts" id="pActs"><button id="pMore"></button><div id="pMenu"></div></div><div id="pTitle"></div></div></div></div></div></section></main></div></div>';
  const now = (extra = '') => '<div class="app"><aside class="side" id="side"><div id="plist"></div></aside><div class="col"><div class="topbar"></div>'
    + '<div class="pagebar"><div class="crumb" id="crumb"></div><div class="pacts" id="pActs"><button id="pMore"></button><div id="pMenu"></div></div></div><main>'
    + '<section id="tabNotes" class="tab active"><div class="notes"><div class="page" id="pageWrap"><div class="phead"><div class="pcol"><div id="pTitle"></div></div></div></div></div></section></main></div>'
    + `<div class="palette" id="palette"><div class="palbox"><input id="searchBox"><div class="palopts">${filters}</div>${extra}</div></div></div>`;
  for (const before of [v050, b1b]) {
    const r = rules(before, now());
    assert.ok(!r.includes('BLOCK HTML-枠からの離脱'), r.join('\n'));
    assert.ok(r.includes('WARN 意図した移動'), r.join('\n'));
  }
  // 台帳に無い id（stray）が検索の欄と同じ枠を失ったら BLOCK のまま
  const strayBefore = b1b.replace('<input id="searchBox">', '<input id="searchBox"><b id="stray"></b>');
  assert.ok(rules(strayBefore, now('<b id="stray"></b>')).includes('BLOCK HTML-枠からの離脱'), '台帳に無い id まで通した');
});

test('RF2: main 側に外向きのグローバル fetch を足すと BLOCK。127.0.0.1・net.fetch・net.request・画面は通す', () => {
  const R = require('../tools/risk');
  const base = 'async function a() { await fetch(url, {}); }\n';
  assert.deepStrictEqual(R.fetchFindings('src/x.js', base, base), []);
  assert.strictEqual(R.fetchFindings('src/x.js', base, base + "await fetch('https://example.invalid/a');\n").length, 1);
  assert.deepStrictEqual(R.fetchFindings('src/x.js', base, base + 'await fetch(`http://127.0.0.1:${p}/health`);\n'), []);
  assert.deepStrictEqual(R.fetchFindings('src/x.js', base, base + 'await net.fetch(u); electronNet.request(o);\n'), []);
  assert.deepStrictEqual(R.fetchFindings('src/renderer/app.html', '', "fetch('https://example.invalid')"), []);
  assert.strictEqual(R.fetchFindings('src/new.js', null, 'fetch(u)\n').length, 1);
  // 今ある呼び出しの同じ行の他の所を直しても鳴らない（第1引数で数える）
  assert.deepStrictEqual(R.fetchFindings('src/x.js', base, 'async function a() { await fetch(url, { signal: s }); }\n'), []);
  // 注釈の中は数えない
  assert.deepStrictEqual(R.fetchFindings('src/x.js', base, base + "// fetch('https://example.invalid')\n"), []);
  assert.ok(R.SCOPE.sees.some((s) => s.includes('グローバルの fetch')));
});

test('RF2: analyze が変わった src の .js を fetchFindings に渡して BLOCK にする。globalThis.fetch と 127.0.0.1 に似た名前も数える', () => {
  const R = require('../tools/risk');
  const src = read('tools/risk.js');
  const at = src.indexOf('function analyze(');
  const body = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(body, /fetchFindings\(f, at\(base, f\), at\(head, f\)\)/, 'analyze が fetchFindings を呼んでいない');
  assert.match(body, /add\('BLOCK', 'main の外向き通信'/, '見つけても BLOCK にしていない');
  assert.strictEqual(R.fetchFindings('src/x.js', '', "globalThis.fetch('https://example.invalid/a');\n").length, 1);
  assert.strictEqual(R.fetchFindings('src/x.js', '', "fetch('http://127.0.0.1.example.invalid/');\n").length, 1);
  // 画面（src/renderer/）は main ではないので、.js でも数えない
  assert.deepStrictEqual(R.fetchFindings('src/renderer/x.js', null, "fetch('https://example.invalid')\n"), []);
  // 127.0.0.1 の後に userinfo の @ が来るものは、本当のホストが別なので数える。ポートを足し算で作る形は今までどおり通す
  assert.strictEqual(R.fetchFindings('src/x.js', '', "fetch('http://127.0.0.1:80@10.0.0.2/');\n").length, 1);
  assert.deepStrictEqual(R.fetchFindings('src/x.js', '', "fetch('http://127.0.0.1:' + port + '/health');\n"), []);
  // 足し算の後ろの文字に @ があるものも、本当のホストが別になりうるので数える
  assert.strictEqual(R.fetchFindings('src/x.js', '', "fetch('http://127.0.0.1:' + port + '@example.invalid/');\n").length, 1);
});

test('RF2: 新しい src の .js がある範囲をゲートにかけても、git の fatal の行を出さない（リリースのゲートの記録が失敗に見えない）', { skip: !hasGit && 'git が無い' }, () => {
  // 基準の版に無いファイルを git show で読むと、git が stderr に fatal の行を出す。結果は BLOCK 0 でも、記録では失敗に見える
  const x = scratch({ 'src/gate-sample.js': () => "'use strict';\nmodule.exports = 1;\n" });
  const r = cp.spawnSync(process.execPath, ['tools/risk.js', '--base', x.base, '--head', x.head], { cwd: x.dir, encoding: 'utf8' });
  assert.match(r.stdout, /結果: BLOCK 0 件/, r.stdout + r.stderr);
  assert.ok(!/fatal:/.test(r.stderr), `git の fatal の行が出た:\n${r.stderr}`);
});

test('新しい .ps1 を足した範囲をゲートにかけても、git の fatal の行を出さない（基準の版に無い .ps1 を読みに行かない）', { skip: !hasGit && 'git が無い' }, () => {
  const x = scratch({ 'gate-sample.ps1': () => '\ufeffWrite-Host 1\r\n' });
  // 足す前の版どうしを比べる。今の索引にある .ps1 は、どちらの版にも無い
  const r = cp.spawnSync(process.execPath, ['tools/risk.js', '--base', x.base, '--head', x.base], { cwd: x.dir, encoding: 'utf8' });
  assert.match(r.stdout, /結果: BLOCK 0 件/, r.stdout + r.stderr);
  assert.ok(!/fatal:/.test(r.stderr), `git の fatal の行が出た:\n${r.stderr}`);
});

test('RF2: チェックリストに、ゲートが見る範囲（SCOPE.sees）が1行ずつ全部出る（main の外向きの通信を含む）', { skip: !hasGit && 'git が無い' }, () => {
  const R = require('../tools/risk');
  assert.ok(R.SCOPE.sees.includes('main プロセスの外向きの通信（グローバルの fetch）'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-取込𠮷-'));
  try {
    const out = path.join(dir, 'RELEASE-CHECK.md');
    cp.execFileSync(process.execPath, ['tools/risk.js', '--base', 'HEAD', '--head', 'HEAD', '--checklist', out], { cwd: ROOT });
    const lines = fs.readFileSync(out, 'utf8').split('\n');
    for (const s of R.SCOPE.sees) {
      assert.ok(lines.some((l) => l.startsWith(`- [x] ${s}: `) || l.startsWith(`- [ ] ${s}: `)), `チェックリストに「${s}」の行が無い`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('復旧の導線が、画面を経由せずに main 側から到達できる', () => {
  const R = require('../tools/risk');
  const bad = R.analyze('HEAD', null).findings.filter((f) => f.rule === '復旧の導線');
  assert.deepStrictEqual(bad.map((f) => f.msg), []);
});

test('.ps1 は BOM 付きで、生成器を通さない書き出しが無い', () => {
  const R = require('../tools/risk');
  const bad = R.analyze('HEAD', null).findings.filter((f) => f.rule === '配布-ps1');
  assert.deepStrictEqual(bad.map((f) => f.file + ': ' + f.msg), []);
});

test('G8・JS5: src の JSON の直書き（writeFileSync・writeFile と JSON.stringify が同じ行）を足すと BLOCK。jsonfile.js・画面・WAV・記録の追記・前からある行は通す', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const base = 'const a = 1;\n';
  assert.strictEqual(R.jsonWriteFindings('src/x.js', base, `${base}fs.writeFileSync(f, JSON.stringify(o), 'utf8');\n`).length, 1);
  assert.strictEqual(R.jsonWriteFindings('src/x.js', base, `${base}await fsp.writeFile(tmp, JSON.stringify({ a }));\n`).length, 1);
  assert.strictEqual(R.jsonWriteFindings('src/x.js', base, `${base}await fs.promises.writeFile(p, JSON.stringify(v, null, 2));\n`).length, 1);
  assert.deepStrictEqual(R.jsonWriteFindings('src/jsonfile.js', base, `${base}fs.writeFileSync(fd, JSON.stringify(v));\n`), []);
  assert.deepStrictEqual(R.jsonWriteFindings('src/renderer/app.html', '', 'fs.writeFileSync(f, JSON.stringify(o))'), []);
  assert.deepStrictEqual(R.jsonWriteFindings('src/x.js', base, `${base}fs.writeFileSync(\`\${file}.tmp\`, buffer);\n`), []);
  assert.deepStrictEqual(R.jsonWriteFindings('src/x.js', base, `${base}fs.appendFileSync(log, JSON.stringify(o));\n`), []);
  assert.deepStrictEqual(R.jsonWriteFindings('src/x.js', base, `${base}// fs.writeFileSync(f, JSON.stringify(o));\n`), [], '注釈の中で鳴った');
  const old = "fs.writeFileSync(f, JSON.stringify(o), 'utf8');\n";
  assert.deepStrictEqual(R.jsonWriteFindings('src/x.js', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
  assert.deepStrictEqual(R.jsonWriteFindings('src/x.js', old, ''), [], '消したら鳴った');
});

test('G8・JS5: analyze が JSON の直書きの検査を呼ぶ（BLOCK の名前は「JSON の直書き」）', { timeout: 5000 }, () => {
  const src = read('tools/risk.js');
  assert.ok(src.includes("add('BLOCK', 'JSON の直書き', f,") && src.includes('jsonWriteFindings(f, at(base, f), at(head, f))'));
});

test('JS5: src の中で JSON を直接書く行は、jsonfile.js のほかに 0 件（全部の書き手を部品に移した）', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const files = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js') && f !== 'jsonfile.js').map((f) => `src/${f}`);
  for (const f of files) assert.deepStrictEqual(R.jsonWriteFindings(f, '', read(f)), [], f);
});

// ---------- 外への送り方と Claude Code の呼び方（第1c回 Task D-1。G8・OL8） ----------
test('OL8: src の --bare・.credentials.json・同期の safeStorage・claude-cli.js のほかでの claude の起動を止める', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['src/main.js', "const args = ['--bare', '-p'];"],
    ['src/main.js', "fs.readFileSync(path.join(home, '.claude', '.credentials.json'))"],
    ['src/secrets.js', 'const b = safeStorage.encryptString(key);'],
    ['src/secrets.js', 'const s = safeStorage.decryptString(buf);'],
    ['src/main.js', "spawn('claude', ['-p'])"],
    ['src/main.js', "cp.execFile(claudePath, ['auth', 'status'], cb)"],
    ['src/claude-cli.js', "const args = ['--bare', '-p'];"],
  ];
  for (const [file, line] of bad) assert.ok(R.onlineFindings(file, '', `${line}\n`).length > 0, line);
  assert.deepStrictEqual(R.onlineFindings('src/claude-cli.js', '', "const child = spawn(cmd, [...preArgs, ...args], { shell: false });\n"), []);
  assert.deepStrictEqual(R.onlineFindings('test/claude-cli.test.js', '', "spawn('claude', ['--bare'])\n"), [], 'テストまで止めた');
  // 非同期の形・注釈・前からある行・ほかの子の起動では鳴らない
  assert.deepStrictEqual(R.onlineFindings('src/secrets.js', '', 'const buf = await safeStorage.encryptStringAsync(key);\nconst out = await safeStorage.decryptStringAsync(b);\n'), []);
  assert.deepStrictEqual(R.onlineFindings('src/main.js', '', '// --bare は使わない（.credentials.json も読まない）\n'), [], '注釈の中で鳴った');
  assert.deepStrictEqual(R.onlineFindings('src/main.js', '', "const child = spawn(whisperExe, args, { windowsHide: true });\n"), []);
  const old = "const args = ['--bare'];\n";
  assert.deepStrictEqual(R.onlineFindings('src/main.js', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
});

test('OL8: analyze が外への送り方と Claude Code の呼び方の検査を呼び、射程に載る。今の src には1件も無い', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const src = read('tools/risk.js');
  assert.ok(src.includes("add('BLOCK', '外への送り方と Claude Code の呼び方', f,") && src.includes('onlineFindings(f, at(base, f), at(head, f))'));
  assert.ok(R.SCOPE.sees.includes('Claude Code の呼び方と鍵のしまい方（--bare・.credentials.json・同期の safeStorage・claude-cli.js のほかでの claude の起動）'));
  const files = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`);
  for (const f of files) assert.deepStrictEqual(R.onlineFindings(f, '', read(f)), [], f);
});

// ---------- 中継と直の送り先（第1d回 Task G-1。RL12・RF38・F6） ----------
// 鍵の見かけの文字は、このファイルにも書かない（実行のときに組み立てる）
const fakeKey = (head) => head + 'proj-' + 'A1b2C3d4'.repeat(3);
const fakeMailKey = () => 're' + '_' + 'Z9y8X7w6'.repeat(3);

test('RL12・RF38: src/（画面を除く）に OpenAI・Groq・Resend へ直に送る行を足すと BLOCK。画面・注釈・前からある行・消した行・src の外は通す', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['src/main.js', "const u = 'https://api.openai.com/v1/audio/transcriptions';"],
    ['src/stt-cloud.js', "  { id: 'groq', base: 'https://api.groq.com/openai/v1' },"],
    ['src/relay.js', "const MAIL = 'https://api.resend.com/emails';"],
    ['src/new-part.js', 'const host = `api.openai.com`;'],
    // 逆引用符の中の ${…} のすぐ後ろの // は注釈ではない（注釈と見て宛先を落とさない）
    ['src/new-part.js', 'const u = `${scheme}//api.openai.com/v1`;'],
  ];
  for (const [file, line] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line}`);
    assert.match(got[0], /中継を通す/, got[0]);
  }
  assert.strictEqual(R.relayFindings('src/x.js', null, "fetchVia('https://api.openai.com/v1');\n").length, 1, '新しいファイルで鳴らない');
  assert.deepStrictEqual(R.relayFindings('src/renderer/app.html', '', '<p>api.openai.com</p>\n'), [], '画面まで止めた');
  assert.deepStrictEqual(R.relayFindings('src/main.js', '', '// api.openai.com へは直に送らない（中継を通す）\n'), [], '注釈の中で鳴った');
  assert.deepStrictEqual(R.relayFindings('test/x.test.js', '', "const u = 'https://api.openai.com/v1';\n"), [], 'テストまで止めた');
  assert.deepStrictEqual(R.relayFindings('relay/stt.mjs', '', "const OPENAI = 'https://api.openai.com/v1';\n"), [], '中継の本物の宛先まで止めた');
  const old = "const u = 'https://api.openai.com/v1';\n";
  assert.deepStrictEqual(R.relayFindings('src/x.js', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
  assert.deepStrictEqual(R.relayFindings('src/x.js', old, 'const b = 2;\n'), [], '消したら鳴った');
  assert.strictEqual(R.relayFindings('src/x.js', old, old + old).length, 1, '同じ行を2つにしたのに鳴らない');
  assert.deepStrictEqual(R.relayFindings('src/x.js', old, null), [], '消したファイルで鳴った');
});

test('RL12・RF38: 鍵の見かけの文字（sk-・re_ で始まる 20 字以上）を src/ の全部（画面も・注釈も）・relay/・出し方に足すと BLOCK', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const sk = fakeKey('sk-'), re = fakeMailKey();
  const bad = [
    ['src/main.js', `const k = '${sk}';`],
    ['src/main.js', `// 試し: ${sk}`],
    ['src/renderer/app.html', `<input value="${sk}">`],
    ['src/renderer/app.html', `<!-- ${re} -->`],
    ['src/secrets.js', `const r = "${re}";`],
    ['src/main.js', `const k = 'sk-${'Ab12'.repeat(5)}';`],
    ['relay/config.mjs', `const KEY = '${sk}';`],
    ['tools/relay-deploy.js', `const RESEND = '${re}';`],
    ['.github/workflows/relay-deploy.yml', `      OPENAI_API_KEY: ${sk}`],
  ];
  for (const [file, line] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line}`);
    assert.match(got[0], /鍵の見かけ/, got[0]);
  }
  // 短いもの・ほかの語の途中・鍵の欄の名前・テストは通す
  const ok = [
    ['src/main.js', "const k = 'sk-ant-x';"],
    ['src/main.js', `const t = 'task-${'Ab12'.repeat(6)}';`],
    ['src/main.js', `const t = 'pre_${'Ab12'.repeat(6)}';`],
    ['src/main.js', "const n = 'OPENAI_API_KEY';"],
    ['src/renderer/app.html', '<div class="disk-usage-indicator-panel-wide"></div>'],
    ['test/x.test.js', `const k = '${sk}';`],
  ];
  for (const [file, line] of ok) assert.deepStrictEqual(R.relayFindings(file, '', `${line}\n`), [], `${file}: ${line}`);
  const old = `const k = '${sk}';\n`;
  assert.deepStrictEqual(R.relayFindings('src/x.js', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
});

test('RL12・RL1: relay/ で console を relay/log.mjs のほかで使う行・node: の読み込み・require(・Buffer を足すと BLOCK。log.mjs の console.log は通る', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['relay/auth.mjs', "console.log('code', code);", /log\.mjs/],
    ['relay/stt.mjs', 'console.error(e);', /log\.mjs/],
    ['relay/http.mjs', "import { createHash } from 'node:crypto';", /Web の標準/],
    ['relay/http.mjs', 'import fs from "node:fs";', /Web の標準/],
    ['relay/http.mjs', "const m = await import('node:crypto');", /Web の標準/],
    ['relay/limits.mjs', "const crypto = require('crypto');", /Web の標準/],
    ['relay/mail.mjs', "const b64 = Buffer.from(s).toString('base64');", /Web の標準/],
  ];
  for (const [file, line, why] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.ok(got.length >= 1, `${file}: ${line}`);
    assert.ok(got.some((g) => why.test(g)), got.join('\n'));
  }
  assert.deepStrictEqual(R.relayFindings('relay/log.mjs', '', '  console.log(JSON.stringify(out));\n'), [], 'log.mjs の console.log まで止めた');
  assert.deepStrictEqual(R.relayFindings('relay/auth.mjs', '', '// console.log は使わない（Buffer も node: も無し）\n'), [], '注釈の中で鳴った');
  assert.deepStrictEqual(R.relayFindings('relay/auth.mjs', '', "import { logEvent } from './log.mjs';\n"), []);
  assert.deepStrictEqual(R.relayFindings('src/main.js', '', "const { Buffer } = require('node:buffer'); console.log(1);\n"), [], 'src まで中継の決まりで止めた');
  assert.deepStrictEqual(R.relayFindings('tools/relay-deploy.js', '', "const fs = require('node:fs'); console.log('ok');\n"), [], '出す台本（Node で動く）まで止めた');
  const old = 'console.warn(x);\n';
  assert.deepStrictEqual(R.relayFindings('relay/stt.mjs', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
});

test('RL12・F6: relay/・tools/relay-deploy.js・relay-deploy.yml で ALLOWED_EMAIL_DOMAINS・MAIL_FROM に値を書く行を足すと BLOCK。名前を読む行は通る', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['relay/config.mjs', "const env = { ALLOWED_EMAIL_DOMAINS: 'example.test' };"],
    ['relay/config.mjs', "e.x = 1; const MAIL_FROM = 'NaTsu <no-reply＠example.test>';"],
    ['relay/deploy-config.json', '  "ALLOWED_EMAIL_DOMAINS": "example.test",'],
    ['tools/relay-deploy.js', "  bindings.push({ type: 'plain_text', name: 'x', MAIL_FROM: process.env.MAIL_FROM });"],
    ['.github/workflows/relay-deploy.yml', '          ALLOWED_EMAIL_DOMAINS: ${{ secrets.ALLOWED_EMAIL_DOMAINS }}'],
    ['.github/workflows/relay-deploy.yml', '        run: MAIL_FROM=x node tools/relay-deploy.js'],
    ['relay/worker.mjs', "  env.MAIL_FROM = 'x';"],
    // 角かっこで書く形と、読めなかったときの既定の値（|| と ??）で会社のドメインを混ぜる形も止める
    ['relay/worker.mjs', "  env['MAIL_FROM'] = 'x';"],
    ['relay/config.mjs', '  env["ALLOWED_EMAIL_DOMAINS"]=x;'],
    ['relay/config.mjs', "  const domains = text(e.ALLOWED_EMAIL_DOMAINS || 'example.test');"],
    ['relay/config.mjs', '  const mailFrom = text(e.MAIL_FROM ?? `NaTsu <no-reply＠example.test>`);'],
    ['relay/config.mjs', "  const d = e['ALLOWED_EMAIL_DOMAINS'] ?? \"example.test\";"],
  ];
  for (const [file, line] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line}`);
    assert.match(got[0], /秘密の欄/, got[0]);
  }
  const ok = [
    ['relay/config.mjs', '  const domains = new Set(text(e.ALLOWED_EMAIL_DOMAINS).split(\',\'));'],
    ['relay/config.mjs', '  const mailFrom = text(env.MAIL_FROM);'],
    ['relay/config.mjs', '  if (env.MAIL_FROM === undefined) return null;'],
    ['tools/relay-deploy.js', "const SECRET_NAMES = { openai: 'OPENAI_API_KEY', mail: 'RESEND_API_KEY・MAIL_FROM', domains: 'ALLOWED_EMAIL_DOMAINS' };"],
    ['relay/config.mjs', '// ALLOWED_EMAIL_DOMAINS: Cloudflare の画面で入れる'],
    ['.github/workflows/relay-deploy.yml', '      # MAIL_FROM: 利用者が Cloudflare の画面で入れる'],
    ['relay/config.mjs', "const MAIL_FROM_NAME = 'NaTsu';"],
    ['relay/config.mjs', "const SMTP_MAIL_FROM = 'x';"],
    ['test/relay-auth.test.js', "const env = { ALLOWED_EMAIL_DOMAINS: 'example.test' };"],
    ['src/main.js', "const env = { MAIL_FROM: 'x' };"],
    ['relay/config.mjs', "  if (env['MAIL_FROM'] === undefined) return null;"],
    ['relay/config.mjs', "  const mailFrom = text(e.MAIL_FROM || '');"],
    ['relay/config.mjs', '  const mailFrom = text(e.MAIL_FROM ?? fallback);'],
  ];
  for (const [file, line] of ok) assert.deepStrictEqual(R.relayFindings(file, '', `${line}\n`), [], `${file}: ${line}`);
  const old = "const env = { MAIL_FROM: 'x' };\n";
  assert.deepStrictEqual(R.relayFindings('relay/config.mjs', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
});

// 第1d回 Task G-3（作り替え。RL12・D18・F17・F23）: チームの名前（<チーム>.cloudflareaccess.com）は Cloudflare の設定と Worker の秘密の欄
// （TEAM_DOMAIN）にだけ置き、アプリ・中継・出し方には書かない。Access の秘密の欄（TEAM_DOMAIN・POLICY_AUD・CF_ACCESS_CLIENT_ID・
// CF_ACCESS_CLIENT_SECRET）は名前を読むだけにし、値を書かない（ワークフローが同じ名前の GitHub の秘密を渡す行だけは通す）。
// テストの中の名前（natsu-test）は、テストの外の決まりを見るための見本
test('RL12・D18: src/・relay/・出し方にチームのドメインの字面（<名前>.cloudflareaccess.com）を書いた行を足すと BLOCK（注釈の中も・大文字も）。終わりの照らし・*.・<チーム>.・正規表現の形は通る', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['src/relay.js', "const TEAM = 'natsu-test.cloudflareaccess.com';"],
    ['src/main.js', "  if (host === 'other-team.cloudflareaccess.com') return true;"],
    ['src/renderer/app.html', '<p>https://natsu-test.cloudflareaccess.com のログインの画面</p>'],
    ['relay/config.mjs', "const CERTS = 'https://natsu-test.cloudflareaccess.com/cdn-cgi/access/certs';"],
    ['relay/access.mjs', '// 試しに https://natsu-test.cloudflareaccess.com/cdn-cgi/access/certs で見た'],
    ['tools/relay-deploy.js', "const url = 'https://Natsu-Test.CloudflareAccess.com/cdn-cgi/access/certs';"],
    ['.github/workflows/relay-deploy.yml', '          TEAM: x1.cloudflareaccess.com'],
    ['relay/worker.mjs', "const t = 'a.b.cloudflareaccess.com';"],
    // 正規表現に \\. で書いた名前も字面（G-3 の点検）
    ['src/stt-cloud.js', 'const ACCESS_HOST = /^natsu-test\\.cloudflareaccess\\.com$/;'],
    ['relay/config.mjs', 'const TEAM_RE = /^https:\\/\\/Natsu-Test\\.cloudflareaccess\\.com$/i;'],
  ];
  for (const [file, line] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line} → ${got.join(' / ')}`);
    assert.match(got[0], /チームの名前/, got[0]);
  }
  const ok = [
    ['src/relay.js', "  return host.endsWith('.cloudflareaccess.com');"],
    ['src/stt-cloud.js', 'const ACCESS_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.cloudflareaccess\\.com$/;'],
    ['relay/config.mjs', 'const TEAM_RE = /^https:\\/\\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.cloudflareaccess\\.com$/;'],
    ['src/security.js', ' *  - 行き先は中継のホストか <チーム>.cloudflareaccess.com（チームの名前はアプリに書かない）'],
    ['relay/config.mjs', '// TEAM_DOMAIN（https://<チームの名前>.cloudflareaccess.com の形のときだけ）'],
    ['src/main.js', '// *.cloudflareaccess.com への転送は Access のログインの画面'],
    ['src/stt-cloud.js', '/** cloudflareaccess.com そのもの・後ろに続くホストは偽 */'],
    ['test/stage1d.ipc.test.js', "const team = 'https://natsu-test.cloudflareaccess.com';"],
    ['README.md', '`https://<チームの名前>.cloudflareaccess.com/cdn-cgi/access/certs`'],
  ];
  for (const [file, line] of ok) assert.deepStrictEqual(R.relayFindings(file, '', `${line}\n`), [], `${file}: ${line}`);
  const old = "const TEAM = 'natsu-test.cloudflareaccess.com';\n";
  assert.deepStrictEqual(R.relayFindings('src/relay.js', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
  assert.strictEqual(R.relayFindings('src/relay.js', old, old + old).length, 1, '同じ行を2つにしたのに鳴らない');
});

test('RL12・F23: src/・relay/・出し方で TEAM_DOMAIN・POLICY_AUD・CF_ACCESS_CLIENT_ID・CF_ACCESS_CLIENT_SECRET に値を書く行を足すと BLOCK。名前を読む行と、ワークフローが同じ名前の秘密を渡す行は通る', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['relay/config.mjs', "const env = { TEAM_DOMAIN: 'https://x.example' };"],
    ['relay/config.mjs', "  const aud = text(e.POLICY_AUD || 'ab'.repeat(32));"],
    ['relay/worker.mjs', "  env['POLICY_AUD'] = x;"],
    ['relay/access.mjs', '  const team = e["TEAM_DOMAIN"] ?? `https://x.example`;'],
    ['tools/relay-deploy.js', "  const svcId = env.CF_ACCESS_CLIENT_ID ?? '0123abcd.access';"],
    ['tools/relay-deploy.js', "const CF_ACCESS_CLIENT_SECRET = 'x';"],
    ['src/relay.js', "const TEAM_DOMAIN = 'https://x.example';"],
    ['src/main.js', "  process.env.CF_ACCESS_CLIENT_ID = 'x';"],
    ['.github/workflows/relay-deploy.yml', '          TEAM_DOMAIN: ${{ secrets.TEAM_DOMAIN }}'],
    ['.github/workflows/relay-deploy.yml', '          POLICY_AUD: ${{ vars.POLICY_AUD }}'],
    ['.github/workflows/relay-deploy.yml', '          CF_ACCESS_CLIENT_ID: ${{ secrets.OTHER_ID }}'],
    ['.github/workflows/relay-deploy.yml', '          CF_ACCESS_CLIENT_SECRET: abc123'],
    ['.github/workflows/relay-deploy.yml', '        run: CF_ACCESS_CLIENT_SECRET=x node tools/relay-deploy.js'],
  ];
  for (const [file, line] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line} → ${got.join(' / ')}`);
    assert.match(got[0], /Access の秘密の欄/, got[0]);
  }
  const ok = [
    ['relay/config.mjs', "  const teamDomain = TEAM_RE.test(text(e.TEAM_DOMAIN)) ? text(e.TEAM_DOMAIN) : '';"],
    ['relay/config.mjs', "  const policyAud = AUD_RE.test(text(e.POLICY_AUD)) ? text(e.POLICY_AUD) : '';"],
    ['relay/config.mjs', '// TEAM_DOMAIN: Cloudflare の画面で入れる'],
    ['relay/config.mjs', 'const TEAM_DOMAIN_RE = /x/;'],
    ['tools/relay-deploy.js', "  const svcId = typeof env.CF_ACCESS_CLIENT_ID === 'string' ? env.CF_ACCESS_CLIENT_ID.trim() : '';"],
    ['tools/relay-deploy.js', '    if (j.ready.access !== true) say(`Cloudflare の画面で TEAM_DOMAIN と POLICY_AUD を入れてください`);'],
    ['tools/relay-deploy.js', "  const need = 'GitHub の Environments → relay に CF_ACCESS_CLIENT_ID と CF_ACCESS_CLIENT_SECRET を入れてください';"],
    ['.github/workflows/relay-deploy.yml', '          CF_ACCESS_CLIENT_ID: ${{ secrets.CF_ACCESS_CLIENT_ID }}'],
    ['.github/workflows/relay-deploy.yml', '          CF_ACCESS_CLIENT_SECRET: ${{ secrets.CF_ACCESS_CLIENT_SECRET }}'],
    ['.github/workflows/relay-deploy.yml', '# CF_ACCESS_CLIENT_ID・CF_ACCESS_CLIENT_SECRET は Access のサービストークン'],
    ['src/main.js', "const NOTE = 'POLICY_AUD は 64 字';"],
    ['test/relay-access.test.js', 'const env = { TEAM_DOMAIN: fa.teamDomain, POLICY_AUD: fa.aud };'],
  ];
  for (const [file, line] of ok) assert.deepStrictEqual(R.relayFindings(file, '', `${line}\n`), [], `${file}: ${line}`);
  const old = "const env = { POLICY_AUD: 'x' };\n";
  assert.deepStrictEqual(R.relayFindings('relay/config.mjs', old, `${old}const b = 2;\n`), [], '前からある行で鳴った');
});

test('RL12: analyze が中継と直の送り先の検査を呼んで BLOCK にし、射程とチェックリストに載る。今の src・relay・出し方には1件も無い', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const src = read('tools/risk.js');
  const at = src.indexOf('function analyze(');
  const body = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(body, /\.filter\(relayTarget\)/, 'analyze が変わったファイルを relayTarget で選んでいない');
  // 選ぶ元は、base と head の間で変わったファイルの全部（changed）。空の並びや一部に替えると、どの commit も止まらない
  assert.match(body, /\n  for \(const f of \[\.\.\.changed\]\.filter\(relayTarget\)\) \{\n/, 'analyze が変わったファイル（changed）の全部を中継の検査に渡していない');
  assert.match(body, /const changed = new Set\(\n\s*\(head === null \? git\(\['diff', '--name-only', base\]\)/, 'changed が base からの差分で作られていない');
  assert.match(body, /relayFindings\(f, at\(base, f\), at\(head, f\)\)/, 'analyze が relayFindings を呼んでいない');
  assert.match(body, /add\('BLOCK', '中継と直の送り先', f,/, '見つけても BLOCK にしていない');
  // 第1d回 G-3 で意図して変えた: チームのドメインの字面と Access の秘密の欄に値を書く行も見る
  const sees = '中継と直の送り先（src/ から OpenAI・Groq・Resend へ直に送る行・鍵の見かけの文字・relay/ の console と node: と Buffer・中継と出し方の中で秘密の欄に値を書く行・チームのドメインの字面・Access の秘密の欄に値を書く行）';
  assert.ok(R.SCOPE.sees.includes(sees), '射程に載っていない');
  assert.ok(R.scopeNote(new Set()).includes('中継と直の送り先'), '射程の但し書きに出ない');
  for (const f of ['src/main.js', 'src/relay.js', 'relay/log.mjs', 'tools/relay-deploy.js', '.github/workflows/relay-deploy.yml', 'relay/deploy-config.json']) assert.ok(R.relayTarget(f), f);
  for (const f of ['test/gate.test.js', 'tools/risk.js', 'docs/plans/natsu-design.md', '.github/workflows/ci.yml']) assert.ok(!R.relayTarget(f), f);
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]);
  const files = [...walk('src'), ...walk('relay'), 'tools/relay-deploy.js', '.github/workflows/relay-deploy.yml'];
  assert.ok(files.length > 30 && files.includes('relay/log.mjs') && files.includes('src/renderer/app.html'), '見たファイルが少ない（空振り）');
  for (const f of files) assert.deepStrictEqual(R.relayFindings(f, '', read(f)), [], f);
});

test('RL12・RF38: ゲートが、src/ に OpenAI と Groq の直の宛先を足した commit を、その commit で止める', { skip: !hasGit && 'git が無い' }, () => {
  const hosts = ['groq', 'openai'].map((n) => `api.${n}.com`);   // 宛先の字をこのファイルに書かない
  const x = scratch({ 'src/stt-cloud.js': () => `'use strict';\nmodule.exports = { ${hosts.map((h, i) => `u${i}: 'https://${h}/v1/audio/transcriptions'`).join(',\n  ')} };\n` });
  const got = x.risk.analyze(x.base, x.head).findings.filter((f) => f.level === 'BLOCK').map((f) => `${f.file} ${f.msg}`);
  for (const h of hosts) assert.ok(got.some((m) => m.includes(h) && m.includes('src/stt-cloud.js')), `${h} の宛先が止まらない: ${got.join(' / ')}`);
});

// ---------------------------------------------------------------- ヘルプセンター H-5（G8・D18・RF51）
const helpTeam = () => ['natsu', 'test.cloudflareaccess.com'].join('-');
const helpAud = () => '0f'.repeat(32);
const helpWinPath = () => ['C:', 'Users', 'taro', 'AppData'].join('\\');

test('G8: help/ の記事・site.json・help/assets/ に足した行で、チームのドメインの字面・64 字の16進・個人の Windows のパスを BLOCK。書体・作った出力・<チームの名前> の形は見ない', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const bad = [
    ['help/articles/admin/stop-person.md', `Zero Trust の画面で https://${helpTeam()}/ を開きます`, /チームの名前/],
    ['help/articles/admin/seats.md', `AUD は ${helpAud()} です`, /ヘルプ/],
    ['help/site.json', `  "askNote": "${helpAud()}",`, /ヘルプ/],
    ['help/articles/start/install-update.md', `${helpWinPath()} を開きます`, /ヘルプ/],
    ['help/articles/start/install-update.md', `${helpWinPath().replace(/\\/g, '\\\\')} を開きます`, /ヘルプ/],
    ['help/assets/help.css', `/* ${helpAud()} */`, /ヘルプ/],
    ['help/assets/search.js', `// ${helpTeam()}`, /チームの名前/],
    ['help/assets/icons/start.svg', `<svg><!-- ${helpAud().toUpperCase()} --></svg>`, /ヘルプ/],
  ];
  for (const [file, line, why] of bad) {
    const got = R.relayFindings(file, '', `${line}\n`);
    assert.strictEqual(got.length, 1, `${file}: ${line} → ${got.join(' / ')}`);
    assert.match(got[0], why, got[0]);
  }
  const ok = [
    ['help/articles/admin/stop-person.md', '`https://<チームの名前>.cloudflareaccess.com` を開きます'],
    ['help/articles/admin/seats.md', `AUD は 64 字の16進です（例: ${'0f'.repeat(31)}…）`],
    ['help/articles/start/install-update.md', 'C:\\Users\\<あなたの名前>\\AppData を開きます'],
    ['help/articles/start/install-update.md', '%USERPROFILE%\\AppData を開きます'],
    ['help/articles/admin/stop-person.md', '中継の秘密の欄 TEAM_DOMAIN: Cloudflare の画面で入れる'],   // Access の秘密の欄の決まりは src・中継・出し方だけ
    ['help/assets/fonts/ibm-plex-mono-400.woff2', `wOF2\0${helpAud()}`],
    ['help/dist/index.html', helpAud()],
    ['docs/guides/tester-guide.md', helpAud()],
  ];
  for (const [file, line] of ok) assert.deepStrictEqual(R.relayFindings(file, '', `${line}\n`), [], `${file}: ${line}`);
  const old = `${helpAud()}\n`;
  assert.deepStrictEqual(R.relayFindings('help/articles/admin/seats.md', old, `${old}次の行\n`), [], '前からある行で鳴った');
  for (const f of ['help/site.json', 'help/articles/start/login.md', 'help/assets/help.css', 'help/assets/search.js', 'help/assets/icons/start.svg', 'help/assets/fonts/OFL.txt']) assert.ok(R.relayTarget(f), f);
  for (const f of ['help/assets/fonts/ibm-plex-mono-400.woff2', 'help/dist/index.html', 'help/dist/search-index.json', 'test/help-content.test.js']) assert.ok(!R.relayTarget(f), f);
  // 今の help/ には1件も無い
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]);
  const files = walk('help').filter((f) => R.relayTarget(f));
  assert.ok(files.includes('help/site.json') && files.includes('help/assets/help.css'), '見たファイルが少ない（空振り）');
  for (const f of files) assert.deepStrictEqual(R.relayFindings(f, '', read(f)), [], f);
});

test('G8: tools/help-deploy.js・tools/lib/cf-api.js・.github/workflows/help-deploy.yml にも中継の出し方と同じ決まり（鍵の見かけ・秘密の欄に値を書く行・Access の秘密の欄・チームのドメインの字面）を当てる。射程に載る', { timeout: 5000 }, () => {
  const R = require('../tools/risk');
  const key = 's' + 'k-proj-' + 'A1b2C3d4'.repeat(3);
  for (const f of ['tools/help-deploy.js', 'tools/lib/cf-api.js', '.github/workflows/help-deploy.yml']) {
    assert.ok(R.relayTarget(f), f);
    const lines = [
      [`const k = '${key}';`, /鍵の見かけ/],
      ["const env = { ALLOWED_EMAIL_DOMAINS: 'example.com' };", /ALLOWED_EMAIL_DOMAINS/],
      ["const env = { POLICY_AUD: 'x' };", /Access の秘密の欄/],
      [`const host = '${helpTeam()}';`, /チームの名前/],
    ];
    for (const [line, why] of lines) {
      const got = R.relayFindings(f, '', `${line}\n`);
      assert.strictEqual(got.length, 1, `${f}: ${line} → ${got.join(' / ')}`);
      assert.match(got[0], why);
    }
  }
  assert.ok(R.SCOPE.sees.some((s) => s.startsWith('ヘルプの公開前の確認')), '射程に載っていない');
  assert.ok(R.scopeNote(new Set()).includes('ヘルプの公開前の確認'));
});
