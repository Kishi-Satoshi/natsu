/*
 * stage190.flow.test.js — 0.19.0 DS-2（release.yml の publish の仕事）の流れを、偽の gh で段ごとに走らせて確かめる
 * （計画 docs/plans/2026-11-28-190.md の決めたこと 3〜5・14〜18・F268〜F286・CR2〜CR21。CR24）。
 * 本物の GitHub では下書きの通しまで動かせないので、publish の仕事の段（run）をそのまま bash で走らせ、gh だけを
 * test/helpers/fake-gh.js（2つのリポジトリのリリース・札・枝を JSON に持つ）に替える（test/helpers/wf-sim.js）。
 * DS-3（決めたこと 8・F282）: whisper-vulkan.yml の置く仕事も同じ台で走らせる。
 * 鍵: 'src-token' は github.token（今のリポジトリに書ける）、'dist-token' は環境 dist の DIST_TOKEN（配る側に書ける）。
 * bash・jq・sha256sum を使うので、Windows ではファイルの頭で抜ける（test.skip にしない。ci.yml は飛ばしたテストを Linux で 0 件しか許さない。
 * Windows の CI でも ubuntu の test の仕事が走る）。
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
const SHA2 = 'fedcba9876543210fedcba9876543210fedcba98';
const T = { timeout: 120000 };
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const sourceToo = () => (/^env:\n(?:  #[^\n]*\n)*  SOURCE_TOO: '([^']*)'$/m.exec(YML) || [])[1];

/** 2つのリポジトリの最初の形（今のリポジトリに 0.18.2・配る側にエンジンの先行版）。o.distLatest で配る側に出した版を足す */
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

/** release・installer の仕事が渡す物（artifact）を作る。exe は作るたびに違うバイト（本物も作るたびに変わる） */
function artifacts(w, o) {
  const at = path.join(w.dir, `art-${++w.runs}`);
  const rf = path.join(at, 'release-files'); fs.mkdirSync(rf, { recursive: true });
  const zip = Buffer.from(`zip ${o.ver} ${crypto.randomBytes(8).toString('hex')}`);
  fs.writeFileSync(path.join(rf, `natsu-src-${o.ver}.zip`), zip);
  fs.writeFileSync(path.join(rf, 'natsu-update.json'), `${JSON.stringify({ schema: 1, version: o.ver, electron: o.electron || '>=45.5.0', zip: `natsu-src-${o.ver}.zip`, sha256: sha256(zip), size: zip.length }, null, 2)}\n`);
  for (const f of ['get-installer.ps1', 'setup-local-engine.ps1']) fs.copyFileSync(path.join(ROOT, f), path.join(rf, f));
  fs.writeFileSync(path.join(rf, 'notes.md'), `- ${o.ver} で直したこと。\n`);
  const out = { 'release-files': rf };
  if (o.built !== false) {
    const ex = path.join(at, 'installer'); fs.mkdirSync(ex, { recursive: true });
    fs.writeFileSync(path.join(ex, `NaTsu-${o.ver}-setup.exe`), `exe ${crypto.randomBytes(8).toString('hex')}`);
    out.installer = ex;
  }
  return out;
}

/** publish の仕事を1回走らせる。o: { ref, event, publish, source_publish, built, token, ver, sha, electron } */
function publish(w, o = {}) {
  const ver = o.ver || '0.19.0';
  const tag = `natsu-v${ver}`;
  const ref = o.ref || `release/${tag}`;
  const event = o.event || (o.publish === undefined && !o.source_publish ? 'push' : 'workflow_dispatch');
  const built = o.built !== false;
  const inputs = event === 'push' ? {} : { tag, notes: '', publish: o.publish !== false, source_publish: o.source_publish === true };
  // 動かす枝は push してある（release/<札> の枝は、最後の実行の片付けで消える）
  w.write((s) => { s.repos[SRC].refs[`heads/${ref}`] = s.repos[SRC].refs[`heads/${ref}`] || { type: 'commit', sha: o.sha || SHA }; });
  const before = w.read().log.length;
  const r = runJob({
    yml: YML, job: 'publish', dir: path.join(w.dir, `run-${w.runs + 1}`), state: w.state,
    workEnv: { SOURCE_TOO: o.sourceToo === undefined ? sourceToo() : o.sourceToo },
    github: { repository: SRC, sha: o.sha || SHA, ref: `refs/heads/${ref}`, ref_name: ref, event_name: event, run_id: 4242, run_attempt: w.runs + 1, token: 'src-token' },
    inputs,
    needs: { release: { outputs: { tag, cleanup: ref === `release/${tag}` ? ref : '', dist_repo: DIST } }, installer: { outputs: { built: built ? 'true' : 'false' } } },
    secrets: { DIST_TOKEN: o.token || 'dist-token' },
    artifacts: artifacts(w, { ver, built, electron: o.electron }),
  });
  r.writes = w.read().log.slice(before);
  r.text = r.log.map((l) => `--- ${l.name} (${l.code})\n${l.out}`).join('\n');
  return r;
}
// 試しの段の札と枝（作ってすぐ消す）を除いた書き込み
const real = (writes) => writes.filter((x) => !/rehearsal-/.test(`${x.ref || ''}${x.tag || ''}`));
const rel = (s, repo, tag) => s.repos[repo].releases.find((x) => x.tag_name === tag);
const sums = (r) => r.assets.map((a) => `${a.name} ${a.size} ${a.digest}`).sort();
const tagMsg = (s, tag) => { const ref = s.repos[SRC].refs[`tags/${tag}`]; return ref && ref.type === 'tag' ? s.repos[SRC].tagObjects[ref.sha] : null; };
const FIVE = (v) => [`NaTsu-${v}-setup.exe`, 'get-installer.ps1', `natsu-src-${v}.zip`, 'natsu-update.json', 'setup-local-engine.ps1'].sort();

// ---------------------------------------------------------------- 下書きの通し（試しの枝）
test('DS-2 下書きの通し（release/try-<札>・publish を外す）: 配る側に先に下書き（--target main・題に commit・本文は CHANGELOG の節のまま）、今のリポジトリへは配る側から落とした5つを写し（本文の頭に配る側への1行）、試しの段が札と枝を作って消し、公開しない', T, () => {
  const w = world();
  const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: false });
  assert.ok(r.ok, r.text);
  const s = w.read();
  const d = rel(s, DIST, 'natsu-v0.19.0');
  assert.ok(d && d.draft === true, '配る側の下書きが無い');
  assert.strictEqual(d.target_commitish, 'main');
  assert.strictEqual(d.name, `natsu-v0.19.0（下書き: ${SHA}）`);
  assert.strictEqual(d.body, '- 0.19.0 で直したこと。\n');
  assert.deepStrictEqual(d.assets.map((a) => a.name).sort(), FIVE('0.19.0'));
  const c = rel(s, SRC, 'natsu-v0.19.0');
  assert.ok(c && c.draft === true, '今のリポジトリの下書きが無い');
  assert.strictEqual(c.target_commitish, SHA);
  assert.strictEqual(c.body, `0.19.0 から、インストーラーと更新は配る場所（https://github.com/${DIST}/releases/latest ）から配ります。\n\n- 0.19.0 で直したこと。\n`);
  assert.deepStrictEqual(sums(c), sums(d), '2か所の資産が同じバイトでない');
  // 配る側の下書きが、今のリポジトリのどの書き込みよりも前（F273）
  const iDist = r.writes.findIndex((x) => x.op === 'create' && x.repo === DIST);
  const iSrc = r.writes.findIndex((x) => x.repo === SRC && /^(create|upload)$/.test(x.op));
  assert.ok(iDist >= 0 && iSrc > iDist, JSON.stringify(r.writes));
  // 試しの段: 札（注釈つき）と枝を作って消した。何も残らない。ソースの札 natsu-v0.19.0 は無い
  const reh = r.writes.filter((x) => /rehearsal-4242-1/.test(`${x.ref || ''}${x.tag || ''}`)).map((x) => `${x.op} ${x.ref || x.tag}`);
  assert.deepStrictEqual(reh, ['tag-object rehearsal-4242-1', 'ref tags/rehearsal-4242-1', 'delete-ref tags/rehearsal-4242-1', 'ref heads/rehearsal-4242-1', 'delete-ref heads/rehearsal-4242-1']);
  assert.deepStrictEqual(Object.keys(s.repos[SRC].refs).filter((k) => /rehearsal|^tags\/natsu-v0\.19\.0$/.test(k)), []);
  assert.ok(r.summary.includes('今のリポジトリの latest: natsu-v0.18.2') && r.summary.includes('配る側の latest: まだ無い（404）'), r.summary);
  // 公開しない・一時ブランチもヘルプも触らない。要約に5つの資産
  assert.ok(!r.writes.some((x) => x.op === 'edit'), JSON.stringify(r.writes));
  assert.strictEqual(s.repos[DIST].latest, null);
  assert.strictEqual(r.outputs.finished, '');
  assert.ok(r.summary.includes('下書きのまま止めました') && r.summary.includes('手で公開しない'), r.summary);
  for (const n of FIVE('0.19.0')) assert.match(r.summary, new RegExp(`^- ${n.replace(/\./g, '\\.')} \\d+ [0-9a-f]{64}$`, 'm'), n);
});

test('DS-2 公開は release/<札> の枝だけ（F274）: 試しの枝で publish を入れたままでも、ソースの札・公開・片付けをせず、下書きのまま止める', T, () => {
  const w = world();
  const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: true });
  assert.ok(r.ok, r.text);
  const s = w.read();
  assert.ok(rel(s, DIST, 'natsu-v0.19.0').draft && rel(s, SRC, 'natsu-v0.19.0').draft);
  assert.ok(!r.writes.some((x) => x.op === 'edit' || x.op === 'tag-object' && x.tag === 'natsu-v0.19.0' || x.op === 'delete-ref' && /^heads\/release\//.test(x.ref)), JSON.stringify(r.writes));
  assert.strictEqual(r.outputs.finished, '');
  assert.ok(r.summary.includes('下書きのまま止めました'), r.summary);
});

// ---------------------------------------------------------------- 1回目・2回目（AQ190-15 の (a)）
function rehearsed() { const w = world(); const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: false }); assert.ok(r.ok, r.text); return w; }

test('DS-2 2回に分ける（F280）・ソースの札（F276）・配る側を先に: 1回目（release/<札> の push）は、ソースの札 → 配る側を公開して latest を確かめ、今のリポジトリは下書きのまま・一時ブランチを残し・finished を出さない', T, () => {
  const w = rehearsed();
  const before = w.read();
  const r = publish(w);
  assert.ok(r.ok, r.text);
  const s = w.read();
  const d = rel(s, DIST, 'natsu-v0.19.0');
  assert.ok(d.draft === false && d.name === 'natsu-v0.19.0', '配る側が公開されていない・題が札でない');
  assert.strictEqual(s.repos[DIST].latest, 'natsu-v0.19.0');
  assert.strictEqual(rel(s, SRC, 'natsu-v0.19.0').draft, true, '1回目で今のリポジトリを公開した');
  assert.strictEqual(s.repos[SRC].latest, 'natsu-v0.18.2');
  // ソースの札: 注釈つきで、この commit を指し、注に配る側の5つの資産の「名前 バイト SHA-256」
  const m = tagMsg(s, 'natsu-v0.19.0');
  assert.ok(m && m.object.sha === SHA, 'ソースの札が無いか、別の commit を指す');
  const lines = m.message.split('\n').filter((l) => /^\S+ \d+ [0-9a-f]{64}$/.test(l)).sort();
  assert.deepStrictEqual(lines, sums(d).map((x) => x.replace(' sha256:', ' ')));
  assert.ok(m.message.startsWith(`NaTsu 0.19.0（配る側: ${DIST}）`), m.message);
  // 順: ソースの札 → 配る側の公開。配る物は下書きの通しの1組のまま（作り直した exe は捨てた: F277・F268）
  const order = r.writes.map((x) => `${x.op} ${x.repo === DIST ? 'dist' : 'src'}`);
  assert.ok(order.indexOf('tag-object src') >= 0 && order.indexOf('tag-object src') < order.indexOf('edit dist'), order.join(','));
  assert.deepStrictEqual(sums(d), sums(rel(before, DIST, 'natsu-v0.19.0')), '配る側の資産が変わった');
  assert.ok(!r.writes.some((x) => x.op === 'upload' || x.op === 'create'), `下書きの資産を上げ直した: ${JSON.stringify(r.writes)}`);
  assert.ok(!r.writes.some((x) => x.op === 'delete-ref' && x.ref === 'heads/release/natsu-v0.19.0'), '1回目で一時ブランチを消した');
  assert.strictEqual(r.outputs.finished, '', '1回目で finished を出した');
  assert.ok(r.summary.includes('配る側だけ公開しました'), r.summary);
});

test('DS-2 2回目の前提（F284）・exe は作ったときだけ落とす: 2回目（source_publish）は配る側に何も書かず、今のリポジトリを公開し、一時ブランチを消して finished を出す（installer は exe を作らない）', T, () => {
  const w = rehearsed();
  assert.ok(publish(w).ok);
  const before = w.read();
  const r = publish(w, { publish: true, source_publish: true, built: false });
  assert.ok(r.ok, r.text);
  const s = w.read();
  assert.deepStrictEqual(r.writes.filter((x) => x.repo === DIST), [], '2回目で配る側に書いた');
  assert.deepStrictEqual(sums(rel(s, DIST, 'natsu-v0.19.0')), sums(rel(before, DIST, 'natsu-v0.19.0')));
  assert.strictEqual(rel(s, SRC, 'natsu-v0.19.0').draft, false);
  assert.strictEqual(s.repos[SRC].latest, 'natsu-v0.19.0');
  assert.ok(r.writes.some((x) => x.op === 'delete-ref' && x.ref === 'heads/release/natsu-v0.19.0'), '一時ブランチを消していない');
  assert.strictEqual(r.outputs.finished, 'true');
});

test('DS-2 2回目の前提（F284）: 配る側が下書きのまま・publish を外した・ソースの札が無いなら、何も書かずに赤で止まる', T, () => {
  const w = rehearsed();
  const a = publish(w, { publish: true, source_publish: true, built: false });
  assert.ok(!a.ok && /2回目の前提を照らす/.test(a.failedStep), a.text);
  assert.deepStrictEqual(a.writes, []);
  assert.ok(publish(w).ok);
  const b = publish(w, { publish: false, source_publish: true, built: false });
  assert.ok(!b.ok && /2回目の前提を照らす/.test(b.failedStep), b.text);
  assert.deepStrictEqual(b.writes, []);
  w.write((s) => { delete s.repos[SRC].refs['tags/natsu-v0.19.0']; });
  const c = publish(w, { publish: true, source_publish: true, built: false });
  assert.ok(!c.ok && /2回目の前提を照らす/.test(c.failedStep), c.text);
  assert.deepStrictEqual(c.writes, []);
});

test('DS-2 公開済みは読むだけ（F277・F268）: 1回目が配る側の公開の後で止まったのを同じ commit でやり直すと、配る側を下書きに戻さず上げ直さず、今のリポジトリは下書きのまま進む', T, () => {
  const w = rehearsed();
  assert.ok(publish(w).ok);
  const before = w.read();
  const r = publish(w, { built: false });
  assert.ok(r.ok, r.text);
  assert.deepStrictEqual(r.writes.filter((x) => x.repo === DIST), []);
  assert.deepStrictEqual(sums(rel(w.read(), DIST, 'natsu-v0.19.0')), sums(rel(before, DIST, 'natsu-v0.19.0')));
  assert.strictEqual(rel(w.read(), SRC, 'natsu-v0.19.0').draft, true);
});

test('DS-2 今のリポジトリへは配る側から写す（F277）: 今のリポジトリの下書きだけを消してやり直すと、作り直した exe でなく配る側の下書きの資産を写す', T, () => {
  const w = rehearsed();
  w.write((s) => { s.repos[SRC].releases = s.repos[SRC].releases.filter((x) => x.tag_name !== 'natsu-v0.19.0'); });
  const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: false });
  assert.ok(r.ok, r.text);
  const s = w.read();
  assert.deepStrictEqual(sums(rel(s, SRC, 'natsu-v0.19.0')), sums(rel(s, DIST, 'natsu-v0.19.0')));
});

// ---------------------------------------------------------------- 止まる場面
test('DS-2 書けることの確かめは今のリポジトリより前（F273）: 期限切れの鍵・書けない鍵では、どちらのリポジトリにも何も書かずに止まる', T, () => {
  const w = world();
  const a = publish(w, { token: 'expired-token' });
  assert.ok(!a.ok && /鍵を確かめる/.test(a.failedStep), a.text);
  assert.ok(a.text.includes('鍵の期限が切れたか、取り消されています'), a.text);
  assert.deepStrictEqual(a.writes, []);
  const b = publish(w, { token: 'read-token' });
  assert.ok(!b.ok, b.text);
  assert.deepStrictEqual(b.writes.filter((x) => x.repo === SRC), [], '書けない鍵で、今のリポジトリにだけ下書きができた');
});

test('DS-2 別の commit の下書き: 配る側の下書きの題が別の commit なら、今のリポジトリに何も書かずに止まる', T, () => {
  const w = rehearsed();
  w.write((s) => { s.repos[SRC].releases = s.repos[SRC].releases.filter((x) => x.tag_name !== 'natsu-v0.19.0'); });
  const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: false, sha: SHA2 });
  assert.ok(!r.ok && /配る側に下書きを作る/.test(r.failedStep), r.text);
  assert.deepStrictEqual(real(r.writes), []);
});

test('DS-2 zip と情報（F269）: 配る側の zip が配る側の natsu-update.json と合わなければ、今のリポジトリに書かず公開しない', T, () => {
  const w = world();
  w.write((s) => {
    const f = path.join(w.dir, 'seed-bad-zip'); fs.writeFileSync(f, 'other zip');
    const g = path.join(w.dir, 'seed-bad-info'); fs.writeFileSync(g, JSON.stringify({ schema: 1, version: '0.19.0', electron: '>=45.5.0', zip: 'natsu-src-0.19.0.zip', sha256: '1'.repeat(64), size: 9 }));
    s.repos[DIST].releases.push({ tag_name: 'natsu-v0.19.0', draft: true, prerelease: false, name: `natsu-v0.19.0（下書き: ${SHA}）`, target_commitish: 'main', body: '', assets: [
      { name: 'natsu-src-0.19.0.zip', size: 9, digest: `sha256:${sha256('other zip')}`, blob: f },
      { name: 'natsu-update.json', size: fs.statSync(g).size, digest: `sha256:${sha256(fs.readFileSync(g))}`, blob: g }] });
  });
  const r = publish(w);
  assert.ok(!r.ok && /zip と natsu-update\.json を照らす/.test(r.failedStep), r.text);
  assert.deepStrictEqual(r.writes.filter((x) => x.repo === SRC || x.op === 'edit'), []);
});

test('DS-2 同じバイト（F269）: 今のリポジトリの下書きの exe が配る側と違えば、ソースの札を作らず公開しない', T, () => {
  const w = rehearsed();
  w.write((s) => {
    const c = rel(s, SRC, 'natsu-v0.19.0');
    const f = path.join(w.dir, 'seed-other-exe'); fs.writeFileSync(f, 'other exe');
    c.assets = c.assets.map((a) => (/-setup\.exe$/.test(a.name) ? { ...a, size: 9, digest: `sha256:${sha256('other exe')}`, blob: f } : a));
  });
  const r = publish(w);
  assert.ok(!r.ok && /同じバイト/.test(r.failedStep), r.text);
  assert.ok(!r.writes.some((x) => x.op === 'edit' || x.op === 'tag-object'), JSON.stringify(r.writes));
});

test('DS-2 同じバイト: digest が空のときは、落として sha256sum で照らす', T, () => {
  const w = world();
  w.write((s) => { s.noDigest = true; });
  const r = publish(w, { ref: 'release/try-natsu-v0.19.0', publish: false });
  assert.ok(r.ok, r.text);
  const s = w.read();
  assert.ok(rel(s, SRC, 'natsu-v0.19.0').assets.every((a) => a.digest === null));
  assert.match(r.summary, /^- natsu-src-0\.19\.0\.zip \d+ [0-9a-f]{64}$/m);
});

// ---------------------------------------------------------------- ソースの札（CR6・CR20）
test('DS-2 札は同じ commit（F276・CR20）: ソースの札が別の commit を指す・注の SHA-256 が配る側と違う・配る側が札なしで公開されている、のどれでも止まる', T, () => {
  // SOURCE_TOO に無い版（配る側だけ）で、今のリポジトリの下書きの守りに先に止められないようにする
  const w = world({ distLatest: { version: '0.19.0', electron: '>=45.5.0' } });
  const ok = publish(w, { ver: '0.19.1' });
  assert.ok(ok.ok, ok.text);
  const a = publish(w, { ver: '0.19.1', sha: SHA2, built: false });
  assert.ok(!a.ok && /ソースの札/.test(a.failedStep), a.text);
  w.write((s) => { const m = tagMsg(s, 'natsu-v0.19.1'); m.message = m.message.replace(/[0-9a-f]{64}/, '9'.repeat(64)); });
  const b = publish(w, { ver: '0.19.1', built: false });
  assert.ok(!b.ok && /ソースの札/.test(b.failedStep), b.text);
  w.write((s) => { delete s.repos[SRC].refs['tags/natsu-v0.19.1']; });
  const c = publish(w, { ver: '0.19.1', built: false });
  assert.ok(!c.ok && /ソースの札/.test(c.failedStep) && c.text.includes('ソースの札なしで公開されています'), c.text);
});

// ---------------------------------------------------------------- SOURCE_TOO と入れ直しの版の見張り（決めたこと 18・CR21）
test('DS-2 今のリポジトリへ出す版: SOURCE_TOO に無い版は配る側だけに出し、1回で公開・一時ブランチの片付け・finished まで終える', T, () => {
  const w = world({ distLatest: { version: '0.19.0', electron: '>=45.5.0' } });
  const r = publish(w, { ver: '0.19.1' });
  assert.ok(r.ok, r.text);
  const s = w.read();
  assert.strictEqual(rel(s, SRC, 'natsu-v0.19.1'), undefined, 'SOURCE_TOO に無い版を今のリポジトリへ出した');
  assert.strictEqual(s.repos[DIST].latest, 'natsu-v0.19.1');
  assert.ok(r.writes.some((x) => x.op === 'delete-ref' && x.ref === 'heads/release/natsu-v0.19.1'));
  assert.strictEqual(r.outputs.finished, 'true');
});

test('DS-2 入れ直しの版の見張り（F281）: Electron が配る側の最新と違う版を SOURCE_TOO に足し忘れたら、下書きの前に止まる。配る側の latest が 404 なら 0.19.0 のときだけ見張りを飛ばす', T, () => {
  const w = world({ distLatest: { version: '0.19.0', electron: '>=45.5.0' } });
  const a = publish(w, { ver: '0.19.1', electron: '>=46.0.0' });
  assert.ok(!a.ok && /入れ直しの版の見張り/.test(a.failedStep) && a.text.includes('SOURCE_TOO に足してください'), a.text);
  assert.deepStrictEqual(a.writes, []);
  const b = publish(w, { ver: '0.19.1', electron: '>=46.0.0', sourceToo: '0.19.0 0.19.1' });
  assert.ok(b.ok, b.text);
  const n = world();
  const c = publish(n, { ver: '0.19.1' });
  assert.ok(!c.ok && /入れ直しの版の見張り/.test(c.failedStep), c.text);
  assert.deepStrictEqual(c.writes, []);
  const d = publish(n, { ref: 'release/try-natsu-v0.19.0', publish: false });
  assert.ok(d.ok && d.summary.includes('入れ直しの版の見張りを飛ばしました'), d.text);
});

// ---------------------------------------------------------------- latest の確かめ（CR8）
test('DS-2 latest は github.token で（F278）: 鍵の無い要求が IP の上限に当たっていても、外から見える latest を github.token で読み、5xx は読み直す', T, () => {
  const w = rehearsed();
  w.write((s) => { s.latestFails = 2; });
  const r = publish(w);
  assert.ok(r.ok, r.text);
  assert.strictEqual(w.read().repos[DIST].latest, 'natsu-v0.19.0');
});

// ================================================================ DS-3 whisper-vulkan.yml の置く仕事（決めたこと 8・CR13・F282）
const VKY = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'whisper-vulkan.yml'), 'utf8');
/** 置く仕事を1回走らせる。o: { short, ref } */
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
    inputs: { whisper_ref: 'v1.9.5', whisper_commit: 'x' }, needs: { build: { outputs: { short } } }, secrets: { DIST_TOKEN: 'dist-token' },
    artifacts: { 'whisper-vulkan': at },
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
