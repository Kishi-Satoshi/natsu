/*
 * whisper-vulkan.test.js — 文字起こしの比べ用に whisper.cpp（Vulkan 版）を作るワークフロー
 * （.github/workflows/whisper-vulkan.yml。計画 docs/plans/2026-10-27-stt-bench.md の「1-1」。持ち主の答え GQ1〜GQ3）の形を固定する。
 *
 *  - 手で押すときだけ動く（push・pull_request・schedule・workflow_call で動かない）
 *  - 権限はどちらの仕事も空。置く仕事だけが環境 dist の鍵を置く段に持つ。他人の action は commit の SHA で固定する
 *  - whisper.cpp の commit と Vulkan SDK の SHA-256 を照らしてから使う
 *  - 置くのは配る側のリポジトリ（src/updater.js の REPO）の先行版（prerelease）で latest にしない。アプリの札（natsu-v）と release.yml には触らない
 *    （0.19.0 DS-3（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 8）で意図して変えた: 置く先を今のリポジトリから配る側に、
 *    置く枝を main から release/whisper-vulkan-<頭7桁> に、権限を contents: write から環境 dist の鍵に）
 *
 * GitHub Actions は手元で回せないので、YAML を文字列として読む（test/helpers/yml.js）。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { jobsOf, stepsOf, nameOf } = require('./helpers/yml');

const ROOT = path.join(__dirname, '..');
const WF = '.github/workflows/whisper-vulkan.yml';
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const runOf = (st) => { const i = st.search(/^\s*run: \|$/m); return i >= 0 ? st.slice(i) : ''; };
const stepNamed = (st, re) => { const s = st.find((x) => re.test(nameOf(x))); assert.ok(s, `段が無い: ${re}`); return s; };

test('whisper-vulkan.yml: 手で押すときだけ動き、入力は whisper.cpp のタグと commit（既定は NaTsu のピン v1.9.5 = d1be6fde）', () => {
  const y = read(WF);
  assert.ok(!/\t/.test(y), 'YAML にタブがある');
  const on = y.slice(y.indexOf('\non:\n'), y.indexOf('\npermissions:'));
  assert.match(on, /^on:\n  workflow_dispatch:\n    inputs:\n/m);
  assert.deepStrictEqual([...on.matchAll(/^  ([a-z_]+):/gm)].map((m) => m[1]), ['workflow_dispatch'], 'workflow_dispatch のほかの起こし方がある');
  assert.ok(!/^\s+(push|pull_request|pull_request_target|schedule|workflow_call|workflow_run|release):/m.test(y), 'push などで動く');
  assert.match(on, /^      whisper_ref:\n(?: {8}.+\n)*? {8}default: 'v1\.9\.5'$/m);
  assert.match(on, /^      whisper_commit:\n(?: {8}.+\n)*? {8}default: 'd1be6fde11ac6e0407606b4e42fe72d34add8037'$/m);
  // 既定の commit は、アプリが今取り込む whisper.cpp（engine-manifest.js の頭の注）と同じ
  assert.ok(read('src/engine-manifest.js').includes('whisper.cpp v1.9.5（commit d1be6fde11ac6e0407606b4e42fe72d34add8037）'), 'アプリのピンが変わった（既定の入力を見直す）');
});

// 0.19.0 DS-3（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 8・AQ190-8・CR13）で意図して変えた: 置く仕事は main でなく
// release/whisper-vulkan-<頭7桁> の枝で動き、権限は空（permissions: {}）で、配る側の鍵 secrets.DIST_TOKEN を環境 dist から置く段の env にだけ読む
test('whisper-vulkan.yml: 権限は頭とどちらの仕事も空。置く仕事（release/whisper-vulkan-<頭7桁> の枝のときだけ）は環境 dist で、秘密は置く段の DIST_TOKEN だけ', () => {
  const y = read(WF);
  assert.match(y, /^permissions: \{\}$/m);
  const jobs = jobsOf(y);
  assert.deepStrictEqual(Object.keys(jobs), ['build', 'publish']);
  assert.match(jobs.build, /^    permissions: \{\}$/m);
  assert.match(jobs.publish, /^    permissions: \{\}\n    env:/m);
  assert.match(jobs.publish, /^    environment: dist$/m);
  assert.match(jobs.publish, /^    needs: build$/m);
  assert.match(jobs.publish, /^    if: startsWith\(github\.ref, 'refs\/heads\/release\/whisper-vulkan-'\)(?:\s+#.*)?$/m);
  assert.strictEqual((y.match(/^\s+[a-z-]+: write\b/gm) || []).length, 0, 'write の権限がある');
  assert.deepStrictEqual([...y.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]), ['DIST_TOKEN'], '置く段の鍵のほかに秘密を読む');
  assert.ok(!/GH_TOKEN: \$\{\{ secrets[^\n]*\n\s+(?:SHORT|DIST_REPO):/.test(y) && !/^      GH_TOKEN:/m.test(jobs.publish), '仕事の env に鍵がある');
  assert.match(y, /^concurrency:\n  group: whisper-vulkan\n  cancel-in-progress: false$/m);
});

test('whisper-vulkan.yml: 他人の action は commit の SHA（40 桁）で固定し、版を注に書く。このリポジトリは checkout しない', () => {
  const y = read(WF);
  const uses = [...y.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)].map((m) => [m[1], m[2]]);
  assert.deepStrictEqual(uses.map((u) => u[0]), [
    'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02',
    'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093',
  ]);
  for (const [u, rest] of uses) {
    assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${u} が SHA で固定されていない`);
    assert.match(rest, /^ # v\d+\.\d+\.\d+$/, `${u} の版の注が無い`);
  }
  assert.ok(!/actions\/checkout/.test(y), 'checkout している');
});

test('whisper-vulkan.yml: run の中に ${{ }} の式を書かず、入力は env で渡して決まった形だけを通す', () => {
  const y = read(WF);
  const jobs = jobsOf(y);
  for (const [name, job] of Object.entries(jobs)) {
    for (const st of stepsOf(job)) assert.ok(!/\$\{\{/.test(runOf(st)), `${name} の「${nameOf(st)}」の run の中に式`);
  }
  assert.ok(!/github\.event\./.test(y), 'github.event を読む');
  const inputs = y.split('\n').filter((l) => /inputs\./.test(l));
  assert.deepStrictEqual(inputs.map((l) => l.trim()), [
    'WHISPER_REF: ${{ inputs.whisper_ref }}',
    'WHISPER_COMMIT: ${{ inputs.whisper_commit }}',
  ]);
  const chk = runOf(stepNamed(stepsOf(jobs.build), /^入力を確かめる$/));
  // PowerShell の -match は大文字小文字を区別しないので、-cnotmatch で照らす
  assert.ok(chk.includes("$env:WHISPER_REF -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$'"), chk);
  assert.ok(chk.includes("$env:WHISPER_COMMIT -cnotmatch '^[0-9a-f]{40}$'"), chk);
  const pub = runOf(stepNamed(stepsOf(jobs.publish), /照らし直す/));
  assert.ok(pub.includes('[[ "$SHORT" =~ ^[0-9a-f]{7}$ ]]'), '置く仕事が受け取った頭7桁を照らさない');
});

test('whisper-vulkan.yml: whisper.cpp の commit と Vulkan SDK（llama.cpp と同じ 1.4.357.0）の SHA-256 を、使う前に照らす', () => {
  const jobs = jobsOf(read(WF));
  const b = jobs.build;
  assert.match(b, /^    runs-on: windows-2025(?:\s+#.*)?$/m);
  assert.match(b, /^      VULKAN_VERSION: 1\.4\.357\.0$/m);
  assert.match(b, /^      VULKAN_SHA256: 81f474711e9042f4cd22b31b2f7a8870db2e428b21586fb43dd80150be97310d(?:\s+#.*)?$/m);
  const st = stepsOf(b);
  const src = runOf(stepNamed(st, /^whisper\.cpp を取り/));
  assert.ok(src.indexOf('git -C src checkout -q --detach FETCH_HEAD') < src.indexOf('if ($head -cne $env:WHISPER_COMMIT) { throw'), 'commit を照らしていない');
  const vk = runOf(stepNamed(st, /^Vulkan SDK/));
  const iHash = vk.indexOf('if ($got -cne $env:VULKAN_SHA256) { throw');
  const iRun = vk.indexOf("Start-Process -FilePath $f -ArgumentList '--accept-licenses', '--default-answer', '--confirm-command', 'install' -Wait -PassThru");
  assert.ok(iHash > 0 && iRun > iHash, 'SHA-256 を照らす前に入れている');
  assert.ok(vk.includes('https://sdk.lunarg.com/sdk/download/$($env:VULKAN_VERSION)/windows/vulkansdk-windows-X64-$($env:VULKAN_VERSION).exe'));
  // 天然のコマンドの失敗で止まる（pwsh は既定では exe の終了コードで止まらない）
  for (const s of st) if (runOf(s) && !/煙テスト/.test(nameOf(s))) assert.match(runOf(s), /^\s+\$PSNativeCommandUseErrorActionPreference = \$true$/m, nameOf(s));
});

test('whisper-vulkan.yml: GGML_VULKAN と静的な実行の部品で whisper-cli・whisper-server を作り、再頒布の包みが要らないことを照らし、--help の煙テストを通してから zip と SHA-256 を出す', () => {
  const st = stepsOf(jobsOf(read(WF)).build);
  const names = st.map(nameOf);
  const build = runOf(stepNamed(st, /^作る/));
  for (const f of ['-DGGML_VULKAN=ON', '-DBUILD_SHARED_LIBS=ON', '-DGGML_BACKEND_DL=ON', '-DGGML_CPU_ALL_VARIANTS=ON', '-DGGML_NATIVE=OFF',
    '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded']) assert.ok(build.includes(f), f);
  assert.ok(build.includes('cmake --build build --config Release --parallel --target whisper-cli whisper-server'));
  const deps = runOf(stepNamed(st, /読む DLL を照らす/));
  assert.ok(deps.includes("if ($k -match '^(msvcp|vcruntime|concrt|ucrtbased)') { throw"), '動的な実行の部品を読んでも止まらない');
  assert.ok(deps.includes("elseif ($k -eq 'vulkan-1.dll') { $how = 'GPU のドライバのもの（同梱しない）' }"));
  assert.ok(/else \{ throw "\$name が読む \$d が、同梱にも Windows にもありません" \}/.test(deps), '知らない DLL を通す');
  for (const w of ['whisper.dll', 'ggml-vulkan.dll', 'ggml-cpu-alderlake.dll', 'ggml-cpu-x64.dll']) assert.ok(deps.includes(`'${w}'`), w);
  const smoke = runOf(stepNamed(st, /^煙テスト/));
  assert.ok(smoke.includes('& .\\whisper-cli.exe --help'), 'whisper-cli --help を回していない');
  assert.ok(smoke.includes('& .\\whisper-server.exe --help'), 'whisper-server --help を回していない');
  assert.ok(!/\.bin\b|-m |ggml-tiny|jfk\.wav/.test(smoke), '作業機に GPU は無いので、文字起こしは試さない');
  const zip = runOf(stepNamed(st, /zip にして SHA-256/));
  for (const f of ["Copy-Item 'src\\LICENSE' (Join-Path $env:PKG 'LICENSE-whisper.cpp.txt')", 'THIRD-PARTY-NOTICES.txt', 'Get-FileHash -Algorithm SHA256 $zip',
    '[IO.File]::WriteAllText("$zip.sha256"', '$env:GITHUB_STEP_SUMMARY']) assert.ok(zip.includes(f), f);
  // 0.22.3 売る前の直し（計画 docs/plans/2026-12-22-commercial.md の決めたこと 9・R6）: zip の中の表記の部品と著作権の行は、engine-manifest.js の parts と1字ずつ同じ
  const { MANIFEST } = require('../src/engine-manifest');
  for (const p of MANIFEST.items.find((i) => i.id === 'whisper-engine').parts) {
    assert.ok(zip.includes(`'${p.name}: ${p.license}',\n`), p.name);
    for (const c of p.copyrights) assert.ok(zip.includes(`'  ${c}',\n`), c);
  }
  // 許諾の文: MIT は LICENSE-whisper.cpp.txt、SPIRV-Headers は表記の後ろ、Apache-2.0 は SHA-256 を照らした全文
  for (const l of read('src/licenses/SPIRV-Headers.txt').trimEnd().split('\n')) assert.ok(zip.includes(`            '${l}'`), l);
  const iGet = zip.indexOf("$apache = Join-Path $env:PKG 'LICENSE-Apache-2.0.txt'");
  const iHash = zip.indexOf("-cne 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30') { throw");
  assert.ok(iGet > 0 && iHash > iGet && zip.indexOf('Compress-Archive') > iHash, 'Apache License 2.0 の全文を照らしてから詰めていない');
  const order = [/^入力を確かめる$/, /^whisper\.cpp/, /^Vulkan SDK/, /^作る/, /読む DLL/, /^煙テスト/, /zip にして/, /^作ったものを次の仕事へ渡す$/]
    .map((re) => names.findIndex((n) => re.test(n)));
  assert.ok(order.every((v, k) => v >= 0 && (k === 0 || v > order[k - 1])), names.join(' / '));
});

// 0.19.0 DS-3（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・決めたこと 8・CR13・F282）で意図して変えた: 置く先は配る側（--repo "$DIST_REPO"・
// --target main）で、下書き（--draft）で作ってから --draft=false で公開する（Immutable releases）。latest の前後の確かめは github.token で読む別の段に分けた
test('whisper-vulkan.yml: 置くのは配る側の whisper-vulkan-<頭7桁> の先行版（prerelease・latest にしない）。下書きで作って公開し、latest が変わらないことを確かめ、アプリの札と release.yml に触らない', () => {
  const y = read(WF);
  const st = stepsOf(jobsOf(y).publish);
  const verify = runOf(stepNamed(st, /照らし直/));
  assert.ok(verify.includes('sha256sum -c "${ZIP}.sha256"'));
  assert.ok(verify.includes('echo "TAG=whisper-vulkan-$SHORT" >> "$GITHUB_ENV"'));
  const pub = runOf(stepNamed(st, /^先行版/));
  const rel = pub.split('\n').filter((l) => /gh release (create|edit)/.test(l));
  assert.strictEqual(rel.length, 2, rel.join('\n'));
  for (const l of rel) assert.ok(l.includes('--prerelease --latest=false') && l.includes('--repo "$DIST_REPO"'), l);
  assert.ok(rel[0].includes('--target main --draft') && rel[1].includes('--draft=false'), '下書きを経ずに公開する');
  const after = runOf(stepNamed(st, /latest が変わっていない/));
  // 実装の後の点検 M5（計画の「意図して変えるテスト」）で意図して変えた: 置く間に NaTsu の版が公開されて latest が natsu-v の札に進むのは通す（別の組の
  // release.yml が同時に走りうる）。決まりは「先行版を latest にしない」だけ
  const KEEP = '[ "$AFTER" = "$BEFORE" ] || [[ "$AFTER" =~ ^natsu-v[0-9]+\\.[0-9]+\\.[0-9]+$ ]] || {';
  assert.ok(after.includes(KEEP), 'latest が先行版になっていないことを確かめない');
  assert.ok(pub.includes('--json isPrerelease --jq .isPrerelease)" = "true" ]'), '先行版になったことを確かめない');
  // M5 で意図して変えた: natsu-v の字は、latest の後の確かめ（KEEP の行。読んで比べるだけ）のほかに無い
  const code = y.split('\n').filter((l) => !/^\s*#/.test(l) && !l.includes(KEEP)).join('\n');
  assert.ok(!/natsu-v|--latest(?!=false)|make_latest/.test(code), 'アプリの札や latest に触る');
  assert.ok(!/release\.yml|ci\.yml/.test(code), 'ほかのワークフローを呼ぶ');
  // release.yml・ci.yml の側も、このワークフローを知らない（アプリのリリースと CI は変わらない）
  for (const f of ['.github/workflows/release.yml', '.github/workflows/ci.yml']) assert.ok(!/whisper-vulkan/.test(read(f)), f);
});

test('whisper-vulkan.yml の YAML の書き方（引用符の無い値に「: 」が無い・段の名前は 200 バイトまで）', () => {
  const bad = [];
  read(WF).split(/\r?\n/).forEach((line, i) => {
    const m = /^\s*(?:- )?[A-Za-z0-9_-]+:[ ]+(.+)$/.exec(line);
    if (!m) return;
    const v = m[1].replace(/\s+#.*$/, '');
    if (/^['"|>{[&*!#]/.test(v)) return;
    if (/: /.test(v) || /:$/.test(v)) bad.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepStrictEqual(bad, []);
  for (const m of read(WF).matchAll(/^\s*- name: (.+)$/gm)) assert.ok(Buffer.byteLength(m[1], 'utf8') <= 200, m[1]);
});

// 0.15.1 GV-3（計画 docs/plans/2026-11-04-151.md の Task GV-3・決めたこと 43・F171・VR7）: 0.15.1 から NaTsu の［ローカル AI を使う］がこの資産を取り込むので、
// 押し直しで同じ札の資産を置き換えない（作り直すと zip の中の時刻で SHA-256 が変わり、全員の取り込みが止まる）。前の決まりはそのまま
// 0.19.0 DS-3（計画 docs/plans/2026-11-28-190.md の「意図して変えるテスト」・CR13）で意図して変えた: 同じ札があれば、資産があるかを見る前に、下書きでも
// 公開済みでも止める（公開済みの先行版に無い資産を足す道 gh release upload をやめた）
test('GV-3・F171: ワークフローは配っている資産を置き換えない（--clobber が無い・同じ札があれば作る前に ::error:: で止める・注釈）', () => {
  const y = read(WF);
  const st = stepsOf(jobsOf(y).publish);
  const step = stepNamed(st, /^先行版/);
  const pub = runOf(step);
  assert.ok(!/--clobber/.test(y), '--clobber で置き換える');
  assert.ok(!/gh release upload/.test(pub), '公開済みの先行版に資産を足す');
  const stop = pub.indexOf('gh release view "$TAG" --repo "$DIST_REPO" --json isDraft');
  assert.ok(stop > 0 && stop < pub.indexOf('gh release create'), '同じ札があるかを、置く前に見ない');
  assert.match(pub.slice(stop, pub.indexOf('gh release create')), /echo "::error::[^"]*置き換えない[^"]*"; exit 1/);
  assert.ok(y.includes('0.15.1 から NaTsu が取り込む資産なので置き換えない'), '注釈が無い');
  assert.ok(!/資産を置き換える/.test(y), '段の名前・注釈に「資産を置き換える」が残っている');
});
