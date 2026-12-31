/*
 * stage190.flow.test.js — 流れの段を、偽の gh で走らせて確かめる（計画 docs/plans/2026-11-28-190.md。CR24）
 *  - DS-3（決めたこと 8・F282）: whisper-vulkan.yml の置く仕事
 *  - release.yml の release の仕事の、動かせる枝と取り直し待ちの止め
 *  - 台そのもの（test/helpers/fake-gh.js・wf-sim.js）の形
 * release.yml の後ろの仕事（seal）と release-finish.yml は、release-flow.test.js が見る。
 * 鍵: 'src-token' は github.token（今のリポジトリに書ける）、'dist-token' は環境 dist の DIST_TOKEN（配る側に書ける）。
 * bash・jq・sha256sum を使うので、Windows ではファイルの頭で抜ける（test.skip にしない。ci.yml は飛ばしたテストを Linux で 0 件しか許さない）。
 * 題名や名前は作った物。実在の人名・社名は使わない。
 */
'use strict';
if (process.platform === 'win32') return;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { runJob, tmpDir } = require('./helpers/wf-sim');

const ROOT = path.join(__dirname, '..');
const YML = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
const SRC = 'Kishi-Satoshi/natsu';
const DIST = require('../src/updater').REPO;
const SHA = '0123456789abcdef0123456789abcdef01234567';
const T = { timeout: 120000 };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** 2つのリポジトリの最初の形（今のリポジトリに 0.18.2・配る側にエンジンの先行版） */
function world(o = {}) {
  const dir = tmpDir('rel');
  const blob = (name, buf) => { const f = path.join(dir, 'seed', name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); return f; };
  const asset = (name, buf) => ({ name, size: buf.length, digest: `sha256:${sha256(buf)}`, blob: blob(`${crypto.randomBytes(4).toString('hex')}-${name}`, buf) });
  const st = {
    tokens: { 'src-token': { write: [SRC] }, 'dist-token': { write: [DIST] }, 'expired-token': { expired: true, write: [] }, 'read-token': { write: [] } },
    repos: {
      [SRC]: { releases: [{ tag_name: 'natsu-v0.18.2', draft: false, prerelease: false, name: 'natsu-v0.18.2', target_commitish: 'main', body: '0.18.2', assets: [asset('natsu-src-0.18.2.zip', Buffer.from('z182'))] }],
        latest: 'natsu-v0.18.2', refs: { 'tags/natsu-v0.18.2': { type: 'commit', sha: 'a'.repeat(40) }, 'heads/main': { type: 'commit', sha: 'a'.repeat(40) } }, tagObjects: {}, immutable: false },
      [DIST]: { releases: [{ tag_name: 'whisper-vulkan-d1be6fd', draft: false, prerelease: true, name: 'whisper-vulkan-d1be6fd', target_commitish: 'main', body: 'エンジン', assets: [asset('whisper-vulkan-bin-x64-d1be6fd.zip', Buffer.from('engine'))] }],
        latest: null, refs: { 'tags/whisper-vulkan-d1be6fd': { type: 'commit', sha: 'b'.repeat(40) } }, tagObjects: {}, immutable: true },
    },
    log: [], anonLimited: true, latestFails: 0, noDigest: false, expiration: '',
  };
  if (o.distLatest) {
    const info = Buffer.from(JSON.stringify({ schema: 1, version: o.distLatest.version, electron: o.distLatest.electron, zip: `natsu-src-${o.distLatest.version}.zip`, sha256: '0'.repeat(64), size: 1 }));
    st.repos[DIST].releases.push({ tag_name: `natsu-v${o.distLatest.version}`, draft: false, prerelease: false, name: `natsu-v${o.distLatest.version}`, target_commitish: 'main', body: '前の版', assets: [asset('natsu-update.json', info)] });
    st.repos[DIST].latest = `natsu-v${o.distLatest.version}`;
  }
  const state = path.join(dir, 'state.json');
  fs.writeFileSync(state, JSON.stringify(st));
  return { dir, state, runs: 0, read: () => JSON.parse(fs.readFileSync(state, 'utf8')), write: (f) => { const s = JSON.parse(fs.readFileSync(state, 'utf8')); f(s); fs.writeFileSync(state, JSON.stringify(s)); } };
}

const rel = (s, repo, tag) => s.repos[repo].releases.find((x) => x.tag_name === tag);

// ================================================================ DS-3 whisper-vulkan.yml の置く仕事（決めたこと 8・CR13・F282）
const VKY = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'whisper-vulkan.yml'), 'utf8');
/** 置く仕事を1回走らせる。o: { short, ref, token, beforeStep } */
function place(w, o = {}) {
  const short = o.short || 'abc1234';
  const ref = o.ref || `release/whisper-vulkan-${short}`;
  const at = path.join(w.dir, `vk-${++w.runs}`); fs.mkdirSync(at, { recursive: true });
  const zip = `whisper-vulkan-bin-x64-${short}.zip`;
  const bytes = Buffer.from(`engine ${crypto.randomBytes(8).toString('hex')}`);
  fs.writeFileSync(path.join(at, zip), bytes);
  fs.writeFileSync(path.join(at, `${zip}.sha256`), `${sha256(bytes)}  ${zip}\n`);
  fs.writeFileSync(path.join(at, 'notes.md'), 'エンジン\n');
  const before = w.read().log.length;
  const r = runJob({
    yml: VKY, job: 'publish', dir: path.join(w.dir, `vkrun-${w.runs}`), state: w.state,
    github: { repository: SRC, sha: SHA, ref: `refs/heads/${ref}`, ref_name: ref, event_name: 'workflow_dispatch', run_id: 777, run_attempt: 1, token: 'src-token' },
    inputs: { whisper_ref: 'v1.9.5', whisper_commit: 'x' }, needs: { build: { outputs: { short } } }, secrets: { DIST_TOKEN: o.token || 'dist-token' },
    artifacts: { 'whisper-vulkan': at },
    beforeStep: o.beforeStep,
  });
  r.writes = w.read().log.slice(before);
  r.text = r.log.map((l) => `--- ${l.name} (${l.code})\n${l.out}`).join('\n');
  r.sha = sha256(bytes);
  return r;
}

test('DS-3 下書きを経て公開（F282）: 配る側に下書き（--target main・先行版・latest にしない）で作り、zip を照らしてから先行版として公開する。latest は変わらず、今のリポジトリには何も書かない', T, () => {
  const w = world({ distLatest: { version: '0.19.0', electron: '>=45.5.0' } });
  const r = place(w);
  assert.ok(r.ok, r.text);
  assert.deepStrictEqual(r.writes.map((x) => `${x.op} ${x.repo === DIST ? 'dist' : 'src'} ${x.draft}`), ['create dist true', 'upload dist undefined', 'upload dist undefined', 'edit dist false']);
  const s = w.read();
  const e = rel(s, DIST, 'whisper-vulkan-abc1234');
  assert.ok(e && e.draft === false && e.prerelease === true && e.target_commitish === 'main', JSON.stringify(e));
  assert.deepStrictEqual(e.assets.map((a) => a.name).sort(), ['whisper-vulkan-bin-x64-abc1234.zip', 'whisper-vulkan-bin-x64-abc1234.zip.sha256']);
  assert.strictEqual(e.assets.find((a) => a.name.endsWith('.zip')).digest, `sha256:${r.sha}`);
  assert.strictEqual(s.repos[DIST].latest, 'natsu-v0.19.0');
  assert.ok(r.summary.includes(`https://github.com/${DIST}/releases/download/whisper-vulkan-abc1234/whisper-vulkan-bin-x64-abc1234.zip`), r.summary);
});

test('DS-3 下書きを経て公開（F282）: 同じ札の先行版がもうあれば（公開済みでも下書きでも）資産を足さずに止まる。枝の名前と札が違えば止まる', T, () => {
  const w = world();
  const a = place(w, { short: 'd1be6fd' });
  assert.ok(!a.ok && /^先行版/.test(a.failedStep) && a.text.includes('公開済み'), a.text);
  assert.deepStrictEqual(a.writes, []);
  w.write((s) => { s.repos[DIST].releases.push({ tag_name: 'whisper-vulkan-abc1234', draft: true, prerelease: true, name: 'x', target_commitish: 'main', body: '', assets: [] }); });
  const b = place(w);
  assert.ok(!b.ok && /^先行版/.test(b.failedStep) && b.text.includes('下書き'), b.text);
  assert.deepStrictEqual(b.writes, []);
  const c = place(w, { short: 'abc1234', ref: 'release/whisper-vulkan-1234567' });
  assert.ok(!c.ok && /照らし直/.test(c.failedStep), c.text);
  assert.deepStrictEqual(c.writes, []);
});

// ================================================================ 台の確かめ（0.19.0 の実装の後の点検 M6。計画の「別のモデルの点検（実装の後、2026-11-30）」・CR36）
const { spawnSync } = require('node:child_process');
const FAKE = path.join(__dirname, 'helpers', 'fake-gh.js');
/** 偽の gh を1回だけ呼ぶ */
function fakeGh(state, token, args) {
  const r = spawnSync(process.execPath, [FAKE, ...args], { env: { ...process.env, FAKE_GH_STATE: state, GH_TOKEN: token }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test('台 M6 偽の gh: gh api の失敗は、本物と同じく stdout に JSON の本文を出し（--jq を当てない）、stderr に「gh: … (HTTP n)」を出して 1 で終わる。-i なら頭に状態の行と見出しを付ける', T, () => {
  const w = world();
  const a = fakeGh(w.state, 'src-token', ['api', `repos/${DIST}/releases/latest`, '--jq', '.tag_name']);
  assert.strictEqual(a.code, 1);
  assert.deepStrictEqual(JSON.parse(a.out), { message: 'Not Found', documentation_url: 'https://docs.github.com/rest', status: '404' });
  assert.match(a.err, /^gh: Not Found \(HTTP 404\)$/m);
  const b = fakeGh(w.state, 'expired-token', ['api', '-i', `repos/${DIST}`]);
  assert.strictEqual(b.code, 1);
  assert.match(b.out, /^HTTP\/2\.0 401 Unauthorized\n/);
  assert.ok(b.out.includes('"message":"Bad credentials"'), b.out);
  assert.match(b.err, /HTTP 401/);
  const c = fakeGh(w.state, '', ['api', `repos/${DIST}/releases/latest`]);
  assert.strictEqual(c.code, 1);
  assert.ok(c.out.includes('"status":"403"') && /HTTP 403/.test(c.err), `${c.out}${c.err}`);
  // gh release の失敗は本文を出さない（本物の gh release view の「無い」は「release not found」）
  const d = fakeGh(w.state, 'dist-token', ['release', 'view', 'natsu-v9.9.9', '--repo', DIST, '--json', 'isDraft']);
  assert.strictEqual(d.code, 1);
  assert.strictEqual(d.out, '');
  assert.match(d.err, /release not found/);
});

test('台 M6 偽の gh: --latest=false の公開は latest にならず、付けなければ先行版でない公開は latest になる（GitHub の既定）。先行版と下書きは --latest でも latest にならない', T, () => {
  const w = world();
  const f = path.join(w.dir, 'a.txt'); fs.writeFileSync(f, 'a');
  const latest = () => w.read().repos[DIST].latest;
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'create', 'natsu-v0.1.0', f, '--repo', DIST, '--latest=false']).code, 0);
  assert.strictEqual(latest(), null, '--latest=false でも latest になった');
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'create', 'natsu-v0.1.1', f, '--repo', DIST]).code, 0);
  assert.strictEqual(latest(), 'natsu-v0.1.1', '--latest を付けない公開が latest にならない');
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'create', 'pre-1', f, '--repo', DIST, '--prerelease', '--latest']).code, 0);
  assert.strictEqual(latest(), 'natsu-v0.1.1', '先行版が latest になった');
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'edit', 'pre-1', '--repo', DIST, '--latest']).code, 0);
  assert.strictEqual(latest(), 'natsu-v0.1.1', '先行版を --latest で latest にできた');
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'create', 'natsu-v0.1.2', f, '--repo', DIST, '--draft']).code, 0);
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'edit', 'natsu-v0.1.2', '--repo', DIST, '--draft=false', '--latest=false']).code, 0);
  assert.strictEqual(latest(), 'natsu-v0.1.1', '下書きを --latest=false で公開したら latest になった');
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'create', 'natsu-v0.1.3', f, '--repo', DIST, '--draft']).code, 0);
  assert.strictEqual(fakeGh(w.state, 'dist-token', ['release', 'edit', 'natsu-v0.1.3', '--repo', DIST, '--draft=false']).code, 0);
  assert.strictEqual(latest(), 'natsu-v0.1.3', '下書きを --latest なしで公開しても latest にならない');
});

test('台 M6 wf-sim: 段は本物と同じ殻で走る（shell が無ければ bash -e、shell: bash なら bash --noprofile --norc -eo pipefail）', T, () => {
  const yml = ['name: t', 'jobs:', '  j:', '    runs-on: ubuntu-latest', '    steps:',
    '      - name: 殻の指定なし', '        id: a', '        run: |', '          false | true', '          echo "ok=1" >> "$GITHUB_OUTPUT"',
    '      - name: shell が bash', '        id: b', '        shell: bash', '        run: |', '          false | true', '          echo "ok=1" >> "$GITHUB_OUTPUT"',
    ''].join('\n');
  const w = world();
  const r = runJob({ yml, job: 'j', dir: path.join(w.dir, 'shell'), state: w.state, github: { repository: SRC, sha: SHA, ref: 'refs/heads/x', ref_name: 'x', event_name: 'push', run_id: 1, run_attempt: 1 } });
  assert.deepStrictEqual(r.log.map((l) => [l.name, l.code]), [['殻の指定なし', 0], ['shell が bash', 1]], JSON.stringify(r.log));
});

test('DS-2 動かせる枝（M3）: release の仕事の「バージョンとタグを決める」は、枝が release/<札> か release/try-<札> のときだけ通る（ほかの release/* の枝からは、配る側の下書きを作る前に止まる）', T, () => {
  const VER = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const tag = `natsu-v${VER}`;
  const w = world();
  const seed = (ws) => {
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(ws, 'package.json'));
    fs.mkdirSync(path.join(ws, 'src'));
    for (const f of ['updater.js', 'jsonfile.js']) fs.copyFileSync(path.join(ROOT, 'src', f), path.join(ws, 'src', f));
  };
  let n = 0;
  const ver = (ref, event, inputTag) => runJob({
    yml: YML, job: 'release', only: /^バージョンとタグを決める$/, seed, dir: path.join(w.dir, `ver-${++n}`), state: w.state,
    github: { repository: SRC, sha: SHA, ref: `refs/heads/${ref}`, ref_name: ref, event_name: event, run_id: 1, run_attempt: 1, token: 'src-token' },
    inputs: event === 'push' ? {} : { tag: inputTag || '', notes: '' },
  });
  const p = ver(`release/${tag}`, 'push');
  assert.ok(p.ok, p.log.map((l) => l.out).join('\n'));
  assert.strictEqual(p.outputs.tag, tag);
  for (const t of [tag, '']) {
    const q = ver(`release/try-${tag}`, 'workflow_dispatch', t);
    assert.ok(q.ok, q.log.map((l) => l.out).join('\n'));
    assert.strictEqual(q.outputs.tag, tag);
  }
  assert.ok(ver(`release/${tag}`, 'workflow_dispatch', tag).ok);
  for (const ref of ['release/foo', 'release/whisper-vulkan-abc1234', `release/try-${tag}-x`, `release/x-${tag}`, `release/try/${tag}`]) {
    const r = ver(ref, 'workflow_dispatch', tag);
    assert.ok(!r.ok, `${ref} で通った`);
    assert.ok(r.log[0].out.includes(`release/${tag} か release/try-${tag} の枝で動かす`), r.log[0].out);
  }
  assert.ok(!ver('lane/190', 'workflow_dispatch', tag).ok);
});

test('DS-3 先行版があるかの読み（M4）: 鍵が期限切れ（401）なら鍵の作り直しを知らせ、「無い」のほかの読めない答えなら、どちらも作らずに止まる', T, () => {
  const w = world();
  const a = place(w, { token: 'expired-token' });
  assert.ok(!a.ok && /^先行版/.test(a.failedStep) && a.text.includes('鍵の期限が切れたか、取り消されています。持ち主の手順 4 で作り直してください'), a.text);
  assert.deepStrictEqual(a.writes, []);
  w.write((s) => { s.viewFails = 1; });
  const b = place(w);
  assert.ok(!b.ok && /^先行版/.test(b.failedStep) && b.text.includes('があるかを読めません'), b.text);
  assert.deepStrictEqual(b.writes, []);
  // 「無い」（release not found）なら作る
  const c = place(w);
  assert.ok(c.ok, c.text);
});

test('DS-3 latest の前後（M5）: 置く間に NaTsu の版（natsu-v）が公開されて latest が進んでも通り、先行版が latest になれば止まる', T, () => {
  const w = world({ distLatest: { version: '0.19.0', electron: '>=45.5.0' } });
  const a = place(w, { beforeStep: (n) => {
    if (!/latest が変わっていない/.test(n)) return;
    w.write((s) => {
      s.repos[DIST].releases.push({ tag_name: 'natsu-v0.19.1', draft: false, prerelease: false, name: 'natsu-v0.19.1', target_commitish: 'main', body: '', assets: [] });
      s.repos[DIST].latest = 'natsu-v0.19.1';
    });
  } });
  assert.ok(a.ok, a.text);
  assert.ok(a.summary.includes('natsu-v0.19.1'), a.summary);
  const b = place(w, { short: 'abc1235', beforeStep: (n) => {
    if (!/latest が変わっていない/.test(n)) return;
    w.write((s) => { const e = rel(s, DIST, 'whisper-vulkan-abc1235'); e.prerelease = false; s.repos[DIST].latest = 'whisper-vulkan-abc1235'; });
  } });
  assert.ok(!b.ok && /latest が変わっていない/.test(b.failedStep), b.text);
});

// Task G の後の点検（2026-11-30。計画の「別のモデルの点検（Task G の後、2026-11-30）」の TG2・CR49）: release の仕事の「取り直し待ちの画面が残っていれば止める」を、
// 偽の tools/shots/screens.js（RETAKE の中身だけを替える）と今のコードの tools/shots/screens.js で走らせる。今のコード（取り直し待ちが撮る画面の全部）では止まり、
// 基準にして RETAKE を空にした後は通る（0.19.0 の取り直し待ちを空にする commit（AQ190-21・CR50）からは、今のコードでも通る形を見る。テストの形は変えていない）
test('Task G 取り直し待ちのまま出さない（CR49）: 段を走らせると、RETAKE が空なら通り、1 枚でも残れば（読めなくても）止まる。今のコードの RETAKE でも、その数で答えが合う', T, () => {
  const w = world();
  let n = 0;
  const gate = (body, ref) => runJob({
    yml: YML, job: 'release', only: /^取り直し待ちの画面が残っていれば止める/, dir: path.join(w.dir, `retake-${++n}`), state: w.state,
    seed: (ws) => {
      if (body === null) { fs.cpSync(path.join(ROOT, 'tools'), path.join(ws, 'tools'), { recursive: true }); fs.cpSync(path.join(ROOT, 'src'), path.join(ws, 'src'), { recursive: true }); return; }
      fs.mkdirSync(path.join(ws, 'tools', 'shots'), { recursive: true });
      fs.writeFileSync(path.join(ws, 'tools', 'shots', 'screens.js'), body);
    },
    github: { repository: SRC, sha: SHA, ref: `refs/heads/${ref}`, ref_name: ref, event_name: 'push', run_id: 1, run_attempt: 1, token: 'src-token' },
    inputs: {},
  });
  for (const ref of ['release/natsu-v0.19.0', 'release/try-natsu-v0.19.0']) {
    const ok = gate("module.exports = { RETAKE: new Set() };\n", ref);
    assert.ok(ok.ok, ok.log.map((l) => l.out).join('\n'));
    assert.deepStrictEqual(ok.ran, ['取り直し待ちの画面が残っていれば止める（試しの枝でも）']);
    const ng = gate("module.exports = { RETAKE: new Set(['settings-info-stt-dark']) };\n", ref);
    assert.ok(!ng.ok, `${ref}: 取り直し待ちが 1 枚あるのに通った`);
    assert.ok(ng.log[0].out.includes('::error::取り直し待ちの画面が 1 枚残っています'), ng.log[0].out);
    assert.ok(!gate("throw new Error('読めない');\n", ref).ok, `${ref}: 取り直し待ちを読めないのに通った`);
    assert.ok(!gate("module.exports = {};\n", ref).ok, `${ref}: RETAKE が無いのに通った`);
  }
  // 今のコードの tools/shots/screens.js（と、それが読む src/）で走らせる
  const size = require('../tools/shots/screens').RETAKE.size;
  const real = gate(null, 'release/try-natsu-v0.19.0');
  assert.strictEqual(real.ok, size === 0, real.log.map((l) => l.out).join('\n'));
  if (size) assert.ok(real.log[0].out.includes(`::error::取り直し待ちの画面が ${size} 枚残っています`), real.log[0].out);
});
