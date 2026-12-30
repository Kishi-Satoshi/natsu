/*
 * release-flow.test.js — 配る物を作って札を作るまで（release.yml の seal の仕事）と、公開した後の片付け（release-finish.yml）
 * 段を手元の bash で、gh だけを偽物に替えて走らせる（test/helpers/wf-sim.js・fake-gh.js）。
 * 置く側（承認・下書き・公開）は、配る側のリポジトリの tools/publish.mjs とそのテストにある。
 * bash・jq・sha256sum を使うので、Windows ではファイルの頭で抜ける（test.skip にしない。stage190.flow.test.js と同じ）。
 */
'use strict';
if (process.platform === 'win32') return;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { runJob, tmpDir } = require('./helpers/wf-sim');
const { jobsOf, stepsOf, nameOf } = require('./helpers/yml');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8');
const REL = read('release.yml');
const FIN = read('release-finish.yml');
const codeOf = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const SRC = 'Kishi-Satoshi/natsu';
const DIST = require('../src/updater').REPO;
const SHA = '0123456789abcdef0123456789abcdef01234567';
const SHA2 = 'fedcba9876543210fedcba9876543210fedcba98';
const V = '1.2.3';
const TAG = `natsu-v${V}`;
const T = { timeout: 120000 };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function world() {
  const dir = tmpDir('flow');
  const repo = () => ({ releases: [], latest: null, refs: {}, tagObjects: {}, immutable: false });
  const state = path.join(dir, 'state.json');
  fs.writeFileSync(state, JSON.stringify({ tokens: { 'src-token': { write: [SRC] }, 'bad-token': { expired: true, write: [] } }, repos: { [SRC]: repo(), [DIST]: repo() }, log: [], anonLimited: true }));
  const w = { dir, state, n: 0, read: () => JSON.parse(fs.readFileSync(state, 'utf8')), files: made() };
  w.write = (f) => { const s = w.read(); f(s); fs.writeFileSync(state, JSON.stringify(s)); };
  return w;
}
function made(extra = {}) {
  const zip = Buffer.from(`zip ${crypto.randomBytes(8).toString('hex')}`);
  return {
    'release-files': { [`natsu-src-${V}.zip`]: zip, 'natsu-update.json': Buffer.from(JSON.stringify({ version: V, zip: `natsu-src-${V}.zip`, sha256: sha256(zip), size: zip.length, ...extra })),
      'get-installer.ps1': Buffer.from('a'), 'setup-local-engine.ps1': Buffer.from('b'), 'notes.md': Buffer.from('- 直した\n') },
    installer: { [`NaTsu-${V}-setup.exe`]: Buffer.from('exe') },
  };
}
const github = (o) => ({ repository: SRC, sha: SHA, ref: `refs/heads/${o.ref_name}`, event_name: 'push', run_id: 4242, run_attempt: 1, token: 'src-token', ...o });
function seal(w, o = {}) {
  const at = path.join(w.dir, `run-${++w.n}`);
  const artifacts = {};
  for (const [n, fsOf] of Object.entries(w.files)) {
    artifacts[n] = path.join(at, `in-${n}`);
    fs.mkdirSync(artifacts[n], { recursive: true });
    for (const [f, b] of Object.entries(fsOf)) fs.writeFileSync(path.join(artifacts[n], f), b);
  }
  const before = w.read().log.length;
  const r = runJob({ yml: REL, job: 'seal', dir: path.join(at, 'job'), state: w.state, artifacts, needs: { release: { outputs: { tag: TAG } } },
    github: github({ ref_name: `release/${TAG}`, ...o }) });
  r.writes = w.read().log.slice(before).map((x) => `${x.op} ${x.ref || x.tag}`);
  r.text = r.log.map((l) => l.out).join('\n');
  return r;
}
const tagOf = (w, mark) => { const s = w.read().repos[SRC]; const f = s.refs[`tags/${mark}`]; return f ? s.tagObjects[f.sha] : null; };
const lines = (msg) => msg.split('\n').filter((l) => /^\S+ \d+ [0-9a-f]{64}$/.test(l));

test('RF-1 配る枝: 6つのファイルを dist-files にまとめ、この commit を指す注釈つきの札に、名前・大きさ・SHA-256 を書く', T, () => {
  const w = world();
  const r = seal(w);
  assert.ok(r.ok, r.text);
  const all = { ...w.files['release-files'], ...w.files.installer };
  assert.deepStrictEqual(Object.keys(r.uploaded['dist-files']).sort(), Object.keys(all).sort());
  const t = tagOf(w, TAG);
  assert.strictEqual(t.object.sha, SHA);
  assert.deepStrictEqual(lines(t.message).sort(), Object.entries(all).map(([n, b]) => `${n} ${b.length} ${sha256(b)}`).sort());
  assert.ok(r.summary.includes('4242') && r.summary.includes(V) && r.summary.includes('まだ、どこにも公開していません'), r.summary);
  assert.strictEqual(w.read().repos[DIST].releases.length, 0);
});

test('RF-2 試しの枝: 札は try- が付き、作るたびに置き換える。配る版の札は作らない', T, () => {
  const w = world();
  for (const sha of [SHA, SHA2]) {
    w.files = made();
    const r = seal(w, { ref_name: `release/try-${TAG}`, sha });
    assert.ok(r.ok, r.text);
    assert.strictEqual(tagOf(w, `try-${TAG}`).object.sha, sha);
    assert.strictEqual(tagOf(w, TAG), null);
  }
});

test('RF-3 札がもうある: 同じ commit と同じ物なら使い回す。別の commit・別の物・注釈の無い札なら、書かずに止まる', T, () => {
  const w = world();
  assert.ok(seal(w).ok);
  const again = seal(w);
  assert.ok(again.ok, again.text);
  assert.deepStrictEqual(again.writes, []);
  const other = seal(w, { sha: SHA2 });
  assert.ok(!other.ok && other.text.includes('別の commit か別の SHA-256'), other.text);
  w.files = made();
  const rebuilt = seal(w);
  assert.ok(!rebuilt.ok && rebuilt.text.includes('別の commit か別の SHA-256'), rebuilt.text);
  assert.deepStrictEqual([...other.writes, ...rebuilt.writes], []);
  w.write((s) => { s.repos[SRC].refs[`tags/${TAG}`] = { type: 'commit', sha: SHA }; });
  assert.ok(!seal(w).ok);
});

test('RF-4 物がそろわない・zip と情報が合わない・ほかの枝・札が読めないなら、札を作らずに止まる', T, () => {
  const cases = {
    exe無し: (w) => { w.files.installer = {}; },
    余分: (w) => { w.files.installer['x.exe'] = Buffer.from('x'); },
    別の版の情報: (w) => { w.files = made({ version: '1.2.4' }); },
    大きさ違い: (w) => { w.files = made({ size: 1 }); },
    SHA違い: (w) => { w.files = made({ sha256: '0'.repeat(64) }); },
    名前違い: (w) => { w.files = made({ zip: 'natsu-src-1.2.4.zip' }); },
  };
  for (const [why, f] of Object.entries(cases)) {
    const w = world(); f(w);
    const r = seal(w);
    assert.ok(!r.ok, why);
    assert.deepStrictEqual([r.writes, r.uploaded], [[], {}], why);
  }
  for (const o of [{ ref_name: 'release/other' }, { ref_name: 'main' }, { token: 'bad-token' }]) {
    const w = world();
    const r = seal(w, o);
    assert.ok(!r.ok, JSON.stringify(o));
    assert.deepStrictEqual(r.writes, []);
    if (o.token) assert.match(JSON.stringify(r), /があるかを読めません/);   // 「無い」と取り違えて先へ進んでいない
  }
});

test('RF-5 公開済みの版は、時間のかかる段の前に止める。まだ無ければ進み、読めなければ止める', T, () => {
  const go = (w, token) => {
    const r = runJob({ yml: REL, job: 'release', only: /^この版がまだ公開されていないこと/, dir: path.join(w.dir, `p-${++w.n}`), state: w.state, workEnv: { DIST_REPO: DIST, TAG },
      github: github({ ref_name: `release/${TAG}`, token }) });
    assert.strictEqual(r.ran.length, 1);
    return r;
  };
  const w = world();
  assert.ok(go(w, 'src-token').ok);
  assert.ok(!go(w, 'bad-token').ok);
  w.write((s) => { s.repos[DIST].releases.push({ tag_name: TAG, draft: false, prerelease: false, assets: [] }); });
  const r = go(w, 'src-token');
  assert.ok(!r.ok && r.log[0].out.includes('公開済みです'), r.log[0].out);
  const st = stepsOf(jobsOf(REL).release).map(nameOf);
  assert.ok(st.findIndex((n) => /^この版がまだ公開/.test(n)) < st.indexOf('テスト'));
});

test('RF-6 release.yml: 鍵も環境も持たない。書けるのは seal の札だけで、seal は取り出し・npm・node を走らせない。リリースを作る段が無い', () => {
  const code = codeOf(REL);
  assert.ok(!/secrets\.|environment:|gh release /.test(code));
  assert.match(code, /^permissions:\n  contents: read$/m);
  assert.deepStrictEqual((code.match(/^.*: write.*$/gm) || []).map((l) => l.replace(/\s+#.*/, '')), ['      contents: write']);
  const j = jobsOf(REL);
  assert.deepStrictEqual(Object.keys(j), ['ci', 'release', 'installer', 'seal']);
  assert.match(j.seal, /^      contents: write/m);
  assert.ok(!/actions\/(checkout|setup-node)|\b(npm|npx|node)\b/.test(codeOf(j.seal)));
  for (const [n, job] of Object.entries(j)) if (n !== 'ci') { const names = stepsOf(job).filter((s) => !/^uses: actions\/(checkout|setup-node)@/.test(s)).map(nameOf); assert.ok(names.every(Boolean) && new Set(names).size === names.length, n); }
  // 配る側が受け取る名前と、物を先に・札を後に
  const st = stepsOf(j.seal);
  const up = st.findIndex((s) => /name: dist-files\n/.test(s));
  assert.ok(up >= 0 && up < st.findIndex((s) => /^name: 札を作る/.test(s)));
});

function published(w) {
  const r = seal(w);
  assert.ok(r.ok, r.text);
  const all = { ...w.files['release-files'], ...w.files.installer };
  w.write((s) => {
    s.repos[SRC].refs[`heads/release/${TAG}`] = { type: 'commit', sha: SHA };
    s.repos[DIST].releases.push({ tag_name: TAG, draft: false, prerelease: false, assets: Object.entries(all).filter(([n]) => n !== 'notes.md').map(([name, b]) => ({ name, size: b.length, digest: `sha256:${sha256(b)}` })) });
  });
}
function finish(w, version = V) {
  const before = w.read().log.length;
  const r = runJob({ yml: FIN, job: 'finish', dir: path.join(w.dir, `f-${++w.n}`), state: w.state, inputs: { version }, github: github({ ref_name: 'main', event_name: 'workflow_dispatch' }) });
  r.writes = w.read().log.slice(before).map((x) => `${x.op} ${x.ref || ''} ${x.file || ''}`.trim());
  r.text = r.log.map((l) => l.out).join('\n');
  return r;
}

test('RF-7 片付け: 公開された物が札と同じなら、一時の枝を消してヘルプを出し直す。もう一度動かしてもよい。進んだ枝は消さない', T, () => {
  const w = world(); published(w);
  const r = finish(w);
  assert.ok(r.ok, r.text);
  assert.deepStrictEqual(r.writes, [`delete-ref heads/release/${TAG}`, 'workflow main help-deploy.yml']);
  const again = finish(w);
  assert.ok(again.ok, again.text);
  assert.deepStrictEqual(again.writes, ['workflow main help-deploy.yml']);
  w.write((s) => { s.repos[SRC].refs[`heads/release/${TAG}`] = { type: 'commit', sha: SHA2 }; });
  assert.deepStrictEqual(finish(w).writes, ['workflow main help-deploy.yml']);
});

test('RF-8 片付け: 公開されていない・資産が札と違う・足りない・多い・版の形が違うなら、何もせずに赤', T, () => {
  const break_ = {
    無い: (r) => { r.releases = []; },
    下書き: (r) => { r.releases[0].draft = true; },
    違う: (r) => { r.releases[0].assets[0].digest = `sha256:${'0'.repeat(64)}`; },
    足りない: (r) => { r.releases[0].assets.pop(); },
    多い: (r) => { r.releases[0].assets.push({ name: 'x', size: 1, digest: `sha256:${'0'.repeat(64)}` }); },
  };
  for (const [why, f] of Object.entries(break_)) {
    const w = world(); published(w); w.write((s) => f(s.repos[DIST]));
    const r = finish(w);
    assert.ok(!r.ok, why);
    assert.deepStrictEqual(r.writes, [], why);
  }
  const w = world(); published(w);
  for (const v of ['natsu-v1.2.3', '1.2', '1.2.3 x']) assert.ok(!finish(w, v).ok, v);
});

test('RF-9 release-finish.yml: 手で始めるだけ。秘密を読まず、配る側の名前は src/updater.js の REPO と同じ', () => {
  const code = codeOf(FIN);
  assert.match(code, /^on:\n  workflow_dispatch:\n/m);
  assert.ok(!/^  (push|pull_request|schedule|workflow_call):/m.test(code) && !/secrets\.|actions\/checkout/.test(code));
  assert.match(code, new RegExp(`^      DIST_REPO: ${DIST.replace('.', '\\.')}(?: #.*)?$`, 'm'));
  assert.match(code, /^concurrency:\n  group: release\n  cancel-in-progress: false$/m);
  for (const s of stepsOf(jobsOf(FIN).finish)) assert.ok(!/\$\{\{/.test(s.slice(s.search(/^\s*run:/m))), nameOf(s));
});

test('RF-10 README のリリースの手順: 作る → 下書きを置く → main → 公開 → 片付け の順で、承認・札の消し方・鍵の置き場所がある', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const s = readme.slice(readme.indexOf('### リリース手順'), readme.indexOf('### 入れ直しが要る版の知らせ'));
  const at = ['4. **作る:**', '5. **下書きを置く:**', '6. **`main` を push する時:**', '7. **公開する:**', '8. **片付ける:**'].map((x) => s.indexOf(x));
  assert.ok(at[0] > 0 && at.every((v, k) => k === 0 || v > at[k - 1]), at.join(','));
  for (const x of ['git push origin HEAD:refs/heads/release/natsu-v', 'release/try-natsu-v', '［Approve and deploy］', 'release-finish', 'SOURCE_READ_TOKEN',
    'gh api -X DELETE repos/', '確かめていない版のヘルプを `main` に載せない', '手で公開はしません']) assert.ok(s.includes(x), x);
  for (const ng of ['SOURCE_TOO', 'source_publish', 'git tag -a natsu-v', 'git push origin natsu-v']) assert.ok(!s.includes(ng), ng);
});
