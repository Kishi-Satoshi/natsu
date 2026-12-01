/*
 * stage190.dist.test.js — 0.19.0 配る物だけを置く公開のリポジトリへの切り替え（計画 docs/plans/2026-11-28-190.md の DS-1〜DS-3。D102）
 * DS-1（決めたこと 2・7・F266・F272）: アプリの確かめ先・［ダウンロード］・get-installer.ps1・エンジンのピンを、配る側のリポジトリ
 *       （natsu-releases）に向ける。エンジンは URL の持ち主の所だけを替え、大きさ・SHA-256・置き場所・id は前のまま。
 * DS-2（決めたこと 3〜5・14〜18・F267〜F286）: release.yml の形（流れの動きは test/stage190.flow.test.js）。
 * DS-3（決めたこと 8・F275・F282）: whisper-vulkan.yml の置く仕事の形（動きは test/stage190.flow.test.js）。
 * 題名や名前は作った物。実在の人名・社名は使わない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const updater = require('../src/updater');
const I = require('../src/engine-install');
const { MANIFEST } = require('../src/engine-manifest');

// 今の（ソースの）リポジトリ。0.18.x までのアプリはここを見る
const SOURCE = 'Kishi-Satoshi/natsu';
const ENG = () => MANIFEST.items.find((i) => i.id === 'whisper-engine');
const ENGINE_FILE = 'whisper-vulkan-d1be6fd/whisper-vulkan-bin-x64-d1be6fd.zip';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-配る𠮷-'));

// ---------------------------------------------------------------- DS-1 配る側の名前（決めたこと 2）
test('DS-1 配る側: updater.REPO は配る側（今のリポジトリと同じ持ち主の natsu-releases）で、今のリポジトリと違う。確かめ先の既定も REPO から作る', () => {
  assert.notStrictEqual(updater.REPO, SOURCE);
  const [owner, name] = updater.REPO.split('/');
  assert.strictEqual(owner, SOURCE.split('/')[0]);
  assert.strictEqual(name, 'natsu-releases');
  assert.deepStrictEqual(updater.readFeed({}), { kind: 'default', api: `https://api.github.com/repos/${owner}/natsu-releases/releases/latest`, test: false });
});

test('DS-1 エンジンは配る側: エンジンの URL の持ち主は REPO（配る側の先行版 whisper-vulkan-d1be6fd）。大きさ・SHA-256・置き場所・id・版は前のまま', () => {
  const e = ENG();
  assert.strictEqual(e.url, `https://github.com/${updater.REPO}/releases/download/${ENGINE_FILE}`);
  assert.strictEqual(e.url, `https://github.com/${SOURCE.split('/')[0]}/natsu-releases/releases/download/${ENGINE_FILE}`);
  assert.ok(!e.url.startsWith(`https://github.com/${SOURCE}/`), e.url);
  assert.deepStrictEqual([e.id, e.version, e.size, e.sha256, e.dir, e.kind],
    ['whisper-engine', '1.9.5', 20440811, 'd3d6957113b179667eb770592a544ebc290518c30f29c7952b2b58e8f2614510', 'whisper-1.9.5-vk', 'zip']);
  // ほかの項目（VAD とモデル）は Hugging Face のまま
  for (const it of MANIFEST.items.filter((i) => i !== e)) assert.match(it.url, /^https:\/\/huggingface\.co\//, it.id);
});

test('DS-1 get-installer.ps1 は配る側: $repo は REPO と同じで、頭の注の -Version の例は配る側にある版（0.19.0 から）', () => {
  const ps = fs.readFileSync(path.join(ROOT, 'get-installer.ps1'), 'utf8');
  assert.strictEqual((ps.match(/\$repo = "([^"]+)"/) || [])[1], updater.REPO);
  const ex = [...ps.matchAll(/get-installer\.ps1 -Version (\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  assert.ok(ex.length > 0, '頭の注に -Version の例が無い');
  for (const v of ex) assert.ok(updater.cmpVersion(v, '0.19.0') >= 0, `配る側に無い版の例: ${v}`);
});

// ---------------------------------------------------------------- F266 配る側の latest が natsu-v の札でない
// check() は Electron の外ではグローバルの fetch を使う（pickFetch）。決まった答えを返す偽物に替えて、要求の URL も記録する
async function checkWith(answer) {
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => { seen.push(String(url)); return answer(String(url)); };
  try {
    const r = await updater.check('0.19.0', tmp(), { env: {}, electronVersion: '45.0.0' });
    return { r, seen };
  } finally { globalThis.fetch = orig; }
}
const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) });

test('DS-1・F266 配る側の latest がエンジンの先行版（natsu-v の札でない）なら、check() は落ちずに理由を返し、起動の知らせも［更新して再起動］も出ない', async () => {
  const { r, seen } = await checkWith(() => json(200, {
    tag_name: 'whisper-vulkan-d1be6fd', body: 'エンジン',
    assets: [{ name: 'whisper-vulkan-bin-x64-d1be6fd.zip', browser_download_url: `https://github.com/${updater.REPO}/releases/download/${ENGINE_FILE}`, size: 20440811 }],
  }));
  assert.deepStrictEqual(seen, [`https://api.github.com/repos/${SOURCE.split('/')[0]}/natsu-releases/releases/latest`]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'リリースのタグ（whisper-vulkan-d1be6fd）が natsu-v<版> の形ではありません');
  // 起動の確かめは r.ok && r.update のときだけ知らせを送る（src/main.js）。画面の知らせも「最新」の形（何も出さない）
  assert.ok(!(r.ok && r.update));
  assert.strictEqual(updater.updateNotice(r).action, 'latest');
});

test('DS-1・F266 配る側にまだ公開した版が無い（latest が 404）なら、check() は「リリースが見つかりません」を返し、起動の知らせは出ない', async () => {
  const { r, seen } = await checkWith(() => json(404, { message: 'Not Found' }));
  assert.strictEqual(seen.length, 1);
  assert.ok(seen[0].startsWith(`https://api.github.com/repos/${updater.REPO}/`), seen[0]);
  assert.deepStrictEqual(r, { ok: false, error: 'リリースが見つかりません（まだ公開されていない可能性があります）' });
  assert.strictEqual(updater.updateNotice(r).action, 'latest');
});

// ---------------------------------------------------------------- F272 前の版で取り込んだ PC は落とし直さない（R12）
// 本物のピンの記録を、ファイルを置かずに statFn で見せる（recordMatches は大きさと更新時刻だけを見る。stage151.gv.test.js の fakePc と同じ形）
function takenPc(root) {
  const stats = new Map();
  const MT = 1700000000000;
  const put = (rel, size) => { stats.set(path.join(root, ...rel.split('/')), { size, mtimeMs: MT, isFile: () => true }); };
  const statFn = (p) => { const s = stats.get(p); if (!s) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return s; };
  const items = {};
  for (const it of MANIFEST.items) {
    if (it.kind === 'zip') {
      for (const f of it.files) put(`${it.dir}/${f.name}`, f.size);
      items[it.sha256] = { id: it.id, role: 'engine', place: it.dir, size: it.size, mtimeMs: 0,
        files: it.files.map((f) => ({ name: f.name, size: f.size, mtimeMs: MT, sha256: f.sha256 })) };
    } else {
      put(it.dest, it.size);
      items[it.sha256] = { id: it.id, role: it.role, place: it.dest, size: it.size, mtimeMs: MT };
    }
  }
  return { statFn, inst: { schema: 1, consent: true, userPaused: false, items, active: { whisper: MANIFEST.items.filter((i) => i.group === 'whisper').map((i) => i.sha256) } } };
}

test('DS-1・F272 エンジンの URL だけを配る側に替えても、前の版（今のリポジトリの URL のピン）で取り込んだ PC は「済み」のまま落とし直さない', () => {
  const root = path.join(os.tmpdir(), 'natsu-無い𠮷', 'engine');
  const pc = takenPc(root);
  // 0.18.x のピン（URL の持ち主が今のリポジトリ。ほかは同じ）
  const before = { ...MANIFEST, items: MANIFEST.items.map((it) => (it.id === 'whisper-engine' ? { ...it, url: `https://github.com/${SOURCE}/releases/download/${ENGINE_FILE}` } : it)) };
  assert.notStrictEqual(before.items.find((i) => i.id === 'whisper-engine').url, ENG().url);
  const st = (m) => I.planInstall(m, pc.inst, pc.statFn, root).map((p) => [p.id, p.state]);
  assert.deepStrictEqual(st(before), [['whisper-engine', 'ready'], ['whisper-vad', 'ready'], ['whisper-model', 'ready']]);
  assert.deepStrictEqual(st(MANIFEST), st(before));
  const home = { supported: true, root };
  const c = I.managedCandidates(home, MANIFEST, pc.inst, pc.statFn).whisper;
  assert.ok(c && c.current === true, '今のピンの組にならない');
  assert.strictEqual(c.exe, path.join(root, 'whisper-1.9.5-vk', 'whisper-server.exe'));
  const s = I.statusOf({ home, manifest: MANIFEST, plan: I.planInstall(MANIFEST, pc.inst, pc.statFn, root),
    candidates: I.managedCandidates(home, MANIFEST, pc.inst, pc.statFn), manual: { whisper: false }, installed: pc.inst });
  assert.deepStrictEqual([s.state, s.updateBytes, s.whisperReady], ['ready', 0, true]);
});

// ================================================================ DS-2 release.yml（決めたこと 3〜5・14〜18・CR2〜CR21）
// GitHub Actions は手元で回せないので、YAML を文字のまま切って形を見る（test/helpers/yml.js）。流れの動きは test/stage190.flow.test.js が
// 偽の gh で段ごとに走らせて見る（CR24）
const { jobsOf, stepsOf, nameOf } = require('./helpers/yml');
const REL = () => fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
const VK = () => fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'whisper-vulkan.yml'), 'utf8');
const codeOf = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const ifOf = (s) => (s.match(/^\s*if:\s*(.+)$/m) || [])[1] || '';
const runOf = (s) => { const i = s.search(/^\s*run:/m); return i >= 0 ? s.slice(i) : ''; };
const permsOf = (job) => { const m = /^    permissions:\n((?:      [^\n]*\n)+)/m.exec(job); return m ? m[1].split('\n').filter(Boolean).map((l) => l.replace(/\s+#.*$/, '').trim()) : null; };
const needsOf = (job) => { const m = /^    needs:\s*(.+)$/m.exec(job); return m ? m[1].replace(/[[\]]/g, '').split(',').map((x) => x.trim()).filter(Boolean) : []; };
const stepNamed = (job, re) => { const s = stepsOf(job).find((x) => re.test(nameOf(x))); assert.ok(s, `段が無い: ${re}`); return s; };
const indexNamed = (job, re) => { const i = stepsOf(job).findIndex((x) => re.test(nameOf(x))); assert.ok(i >= 0, `段が無い: ${re}`); return i; };

test('DS-2 起こし方と札: release/* の枝の上だけで動き、配る側の名前は src/updater.js の REPO から読んで出力 dist_repo で渡し、今のリポジトリと同じなら止める。一時ブランチは release/<札> の枝のときだけ', () => {
  const j = jobsOf(REL()).release;
  const ver = runOf(stepNamed(j, /^バージョンとタグを決める$/));
  assert.ok(ver.includes(`DIST_REPO="$(node -p "require('./src/updater').REPO")"`), ver);
  assert.ok(ver.includes('if [ "${GITHUB_REF#refs/heads/release/}" = "$GITHUB_REF" ]; then'), 'release/* の枝でないときに止めない');
  assert.ok(ver.includes('[ "$DIST_REPO" = "$GITHUB_REPOSITORY" ]'), '配る側が今のリポジトリと同じでも止めない');
  assert.ok(ver.includes('if [ "$GITHUB_REF_NAME" = "release/$TAG" ]; then\n            CLEANUP="$GITHUB_REF_NAME"'), '一時ブランチの決め方');
  assert.ok(!/refs\/tags/.test(ver), 'タグの ref を受ける道が残っている');
  assert.match(j, /^      dist_repo: \$\{\{ steps\.ver\.outputs\.dist_repo \}\}/m);
  assert.ok(ver.includes('echo "dist_repo=$DIST_REPO" >> "$GITHUB_OUTPUT"'));
});

test('DS-2 鍵を読む仕事: 環境 dist は publish の仕事だけ。仕事は ci・release・installer・publish・help-redeploy で、publish は contents: write、release と installer は contents: read', () => {
  const j = jobsOf(REL());
  assert.deepStrictEqual(Object.keys(j), ['ci', 'release', 'installer', 'publish', 'help-redeploy']);
  assert.match(j.publish, /^    environment: dist$/m);
  for (const [n, body] of Object.entries(j)) if (n !== 'publish') assert.ok(!/^\s*environment:/m.test(codeOf(body)), `${n} に環境がある`);
  assert.deepStrictEqual(permsOf(j.publish), ['contents: write']);
  assert.deepStrictEqual(permsOf(j.release), ['contents: read']);
  assert.deepStrictEqual(permsOf(j.installer), ['contents: read']);
});

test('DS-2 鍵は publish の仕事だけ（F275）: secrets.DIST_TOKEN を読むのは publish の仕事の段だけ。release・installer・help-redeploy・ci とワークフローの頭は秘密を読まない', () => {
  const y = REL();
  const j = jobsOf(y);
  for (const [n, body] of Object.entries(j)) if (n !== 'publish') assert.ok(!/secrets\./.test(codeOf(body)), `${n} が秘密を読む`);
  assert.ok(!/secrets\./.test(codeOf(y.slice(0, y.indexOf('\njobs:\n')))), 'ワークフローの頭が秘密を読む');
  assert.ok(/secrets\.DIST_TOKEN/.test(j.publish));
});

test('DS-2 鍵は gh の段だけ（F267）: DIST_TOKEN は publish の段の env の「DIST_TOKEN: ${{ secrets.DIST_TOKEN }}」だけにあり、その段は鍵で配る側を読む・書く（dgh）。仕事の env・GH_TOKEN には置かない', () => {
  const y = REL();
  const lines = y.split('\n').filter((l) => /secrets\./.test(l) && !/^\s*#/.test(l));
  assert.ok(lines.length > 0);
  for (const l of lines) assert.strictEqual(l, '          DIST_TOKEN: ${{ secrets.DIST_TOKEN }}', `段の env の外か、ほかの秘密: ${l.trim()}`);
  const pub = jobsOf(y).publish;
  const jobEnv = /^    env:\n((?:      [^\n]*\n)+)/m.exec(pub);
  assert.ok(jobEnv && !/secrets|DIST_TOKEN/.test(jobEnv[1]), '仕事の env に鍵がある');
  for (const s of stepsOf(pub)) if (/secrets\.DIST_TOKEN/.test(s)) assert.match(runOf(s), /\bdgh\b/, `「${nameOf(s)}」は鍵を読むのに配る側に gh を呼ばない`);
  assert.ok(!/GH_TOKEN: \$\{\{ secrets/.test(y), 'GH_TOKEN に鍵を置いている');
  // dgh は、呼ぶ段の env の DIST_TOKEN を使う（段で使う関数）
  assert.ok(runOf(stepNamed(pub, /^段で使う関数を置く$/)).includes('dgh() { GH_TOKEN="$DIST_TOKEN" gh "$@"; }'));
});

test('DS-2 publish の仕事は他人のコードを走らせない（F275）: 取り出し・setup-node・npm・node・npx の段が無く、uses は download-artifact だけ', () => {
  const pub = codeOf(jobsOf(REL()).publish);
  assert.ok(!/actions\/checkout|actions\/setup-node|\bnpm\b|\bnpx\b|\bnode\b/.test(pub), 'publish の仕事が取り出しや npm・node を走らせる');
  const uses = [...pub.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1].replace(/@.*/, ''));
  assert.deepStrictEqual([...new Set(uses)], ['actions/download-artifact']);
});

test('DS-2 action は SHA で固定（F275）: release.yml の action は全部 commit の SHA（40 桁）で、右の注に版。whisper-vulkan.yml と同じ upload・download の SHA', () => {
  const y = REL();
  const uses = [...y.matchAll(/^\s*(?:- )?uses:\s*(\S+)(.*)$/gm)].map((m) => [m[1], m[2]]).filter(([u]) => !u.startsWith('./'));
  assert.ok(uses.length >= 8, uses.join('\n'));
  for (const [u, rest] of uses) {
    assert.match(u, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${u} が SHA で固定されていない`);
    assert.match(rest, /^ # v\d+\.\d+\.\d+$/, `${u} の版の注が無い`);
  }
  const vk = VK();
  for (const a of ['upload-artifact', 'download-artifact']) {
    const want = new RegExp(`actions/${a}@([0-9a-f]{40})`).exec(vk)[1];
    for (const [u] of uses.filter(([x]) => x.startsWith(`actions/${a}@`))) assert.strictEqual(u, `actions/${a}@${want}`);
  }
});

test('DS-2 同時に走らない（F279）: release.yml の頭に concurrency（組 release・走っている物は消さない）', () => {
  assert.match(REL(), /^concurrency:\n  group: release\n  cancel-in-progress: false$/m);
});

test('DS-2 needs は直の依存（F283）: release.yml と whisper-vulkan.yml のどの仕事も、仕事の字のどこか（if・env・with・run・outputs）で読む needs.<仕事>. を自分の needs に直に挙げる。publish は [release, installer]、help-redeploy は publish', () => {
  for (const y of [REL(), VK()]) {
    for (const [n, body] of Object.entries(jobsOf(y))) {
      const used = [...new Set([...codeOf(body).matchAll(/needs\.([\w-]+)\./g)].map((m) => m[1]))];
      const direct = needsOf(body);
      assert.deepStrictEqual(used.filter((u) => !direct.includes(u)), [], `${n} が直に挙げない仕事の出力を読む`);
    }
  }
  const j = jobsOf(REL());
  assert.deepStrictEqual(needsOf(j.publish), ['release', 'installer']);
  assert.deepStrictEqual(needsOf(j['help-redeploy']), ['publish']);
  assert.deepStrictEqual(needsOf(j.installer), ['release']);
});

test('DS-2 help-redeploy の門は publish の出力（F283・CR16）: help-redeploy は finished が true のときだけ。finished=true を出す段は1つで、その実行の最後（last）のときだけ', () => {
  const j = jobsOf(REL());
  assert.match(j['help-redeploy'], /^    if: success\(\) && needs\.publish\.outputs\.finished == 'true'$/m);
  assert.match(j.publish, /^      finished: \$\{\{ steps\.finish\.outputs\.finished \}\}/m);
  const fin = stepNamed(j.publish, /^終わりを知らせる$/);
  assert.match(fin, /^\s*id: finish$/m);
  assert.strictEqual(ifOf(fin), "steps.last.outputs.last == 'true'");
  assert.strictEqual((codeOf(REL()).match(/finished=true/g) || []).length, 1);
  const last = stepNamed(j.publish, /^この実行で終わりかを決める$/);
  assert.ok(runOf(last).includes('if source_too && [ "$SOURCE_PUBLISH" != "true" ]; then\n            echo "last=false"'), runOf(last));
  // 一時ブランチの片付けも最後のときだけ、API で
  const del = stepNamed(j.publish, /^一時ブランチを片付ける$/);
  assert.strictEqual(ifOf(del), "steps.last.outputs.last == 'true' && env.CLEANUP != ''");
  assert.ok(runOf(del).includes('gh api -X DELETE "repos/$GITHUB_REPOSITORY/git/refs/heads/$CLEANUP"'));
  assert.ok(!/git push/.test(codeOf(REL())), 'git push が残っている');
});

test('DS-2 公開は release/<札> の枝だけ（F274・CR2）: 公開してよいかの段は publish が入っていて枝が release/<札> のときだけ。公開の段はどれもその答えで走り、段の中でも枝を照らす', () => {
  const pub = jobsOf(REL()).publish;
  const go = stepNamed(pub, /^公開してよいかを決める/);
  assert.strictEqual(ifOf(go), "env.PUBLISH == 'true' && github.ref_name == format('release/{0}', needs.release.outputs.tag)");
  assert.match(go, /^\s*id: go$/m);
  assert.ok(runOf(go).includes('on_release_ref'));
  const lib = runOf(stepNamed(pub, /^段で使う関数を置く$/));
  assert.ok(lib.includes('if [ "$PUBLISH" != "true" ] || [ "$GITHUB_REF_NAME" != "release/$TAG" ]; then'), '段の中の照らし（on_release_ref）');
  for (const re of [/^ソースの札を作る/, /^配る側を公開する$/, /^外から見える配る側の latest/, /^今のリポジトリを公開する/, /^この実行で終わりかを決める$/]) {
    const s = stepNamed(pub, re);
    assert.ok(ifOf(s).startsWith("steps.go.outputs.go == 'true'"), `${nameOf(s)} の if`);
    assert.ok(runOf(s).includes('on_release_ref'), `${nameOf(s)} が段の中で枝を照らさない`);
  }
  assert.strictEqual(ifOf(stepNamed(pub, /^下書きのまま止める/)), "steps.go.outputs.go != 'true'");
  assert.match(REL(), /^  PUBLISH: |^      PUBLISH: \$\{\{ \(github\.event_name != 'workflow_dispatch' \|\| inputs\.publish\) && 'true' \|\| 'false' \}\}$/m);
});

test('DS-2 配る側を先に（公開の順）: 鍵の確かめ → 試しの段 → 見張り → 配る側の下書き → 照らし → 今のリポジトリの下書き → 同じバイト → 公開してよいか → ソースの札 → 配る側の公開 → latest → 今のリポジトリの公開 → 終わり → 片付け → finished', () => {
  const pub = jobsOf(REL()).publish;
  const order = [/^配る側の鍵を確かめる/, /^2回目の前提を照らす/, /^試しの段/, /^入れ直しの版の見張り/, /^配る側に下書きを作る/, /^配る側の資産を落とし/,
    /^今のリポジトリの下書きを/, /^2か所の資産が同じバイト/, /^公開してよいかを決める/, /^ソースの札を作る/, /^配る側を公開する$/, /^外から見える配る側の latest/,
    /^今のリポジトリを公開する/, /^この実行で終わりかを決める$/, /^一時ブランチを片付ける$/, /^終わりを知らせる$/].map((re) => indexNamed(pub, re));
  assert.ok(order.every((v, k) => k === 0 || v > order[k - 1]), order.join(','));
});

test('DS-2 書けることの確かめは今のリポジトリより前（F273・CR9）: 鍵の確かめは 401 を「期限切れ・取り消し」として止め、期限の見出しを 30 日前から要約に出す。配る側の下書きの段は今のリポジトリに書かない', () => {
  const pub = jobsOf(REL()).publish;
  const key = runOf(stepNamed(pub, /^配る側の鍵を確かめる/));
  assert.ok(key.includes('dgh api -i "repos/$DIST_REPO"'));
  assert.ok(key.includes('鍵の期限が切れたか、取り消されています。持ち主の手順 4 で作り直してください'));
  assert.ok(/github-authentication-token-expiration/i.test(key) && key.includes('-le 30') && key.includes('配る側の鍵の期限が近い'));
  const dist = runOf(stepNamed(pub, /^配る側に下書きを作る/));
  assert.ok(!/GITHUB_REPOSITORY"? |rel_of gh /.test(dist.replace(/\$GITHUB_REPOSITORY" \]/g, '')), '配る側の下書きの段が今のリポジトリを触る');
  assert.ok(!/(^|[^d])gh release (create|upload|edit)/m.test(dist), '配る側の下書きの段で github.token の gh が書く');
});

test('DS-2 配る側の札は main・下書きで作る: gh release create は publish の仕事の2か所だけ（配る側は --target main・今のリポジトリは --target "$GITHUB_SHA"）。どちらも --draft で --latest が無い。release・installer に gh release は無い', () => {
  const j = jobsOf(REL());
  for (const n of ['release', 'installer']) assert.ok(!/gh release /.test(codeOf(j[n])), `${n} に gh release がある`);
  const joined = codeOf(j.publish).replace(/\\\n[ \t]*/g, ' ');
  const creates = joined.match(/d?gh release create[^\n]*/g) || [];
  assert.strictEqual(creates.length, 2, creates.join('\n'));
  const [d, s] = creates;
  assert.ok(d.startsWith('dgh release create "$TAG" --repo "$DIST_REPO"') && d.includes('--target main') && /--draft(\s|$)/.test(d) && !/--latest/.test(d), d);
  assert.ok(d.includes('--title "$TAG（下書き: $GITHUB_SHA）"') && d.includes('--notes-file out/notes.md'), d);
  assert.ok(s.startsWith('gh release create "$TAG" --repo "$GITHUB_REPOSITORY"') && s.includes('--target "$GITHUB_SHA"') && /--draft(\s|$)/.test(s) && !/--latest/.test(s), s);
  assert.ok(s.includes('--notes-file "$RUNNER_TEMP/source-notes.md"'), s);
  // 公開済みを下書きに戻す道・上げ直し（--clobber）は無い（F277）
  assert.ok(!/--draft(\s|$)/.test(joined.replace(/d?gh release create[^\n]*/g, '')), '公開済みを下書きに戻す道がある');
  assert.ok(!/--clobber/.test(codeOf(REL()).replace(/--pattern natsu-update\.json --dir "\$RUNNER_TEMP\/latest" --clobber/, '')), '資産を上げ直す（--clobber）');
});

test('DS-2 別の commit の下書き: 配る側の下書きの題が「<札>（下書き: <commit>）」でなければ止め、今のリポジトリの下書きは targetCommitish で照らす', () => {
  const pub = jobsOf(REL()).publish;
  const dist = runOf(stepNamed(pub, /^配る側に下書きを作る/));
  assert.ok(dist.includes('if [ "$TITLE" != "$TAG（下書き: $GITHUB_SHA）" ]; then'), dist);
  const src = runOf(stepNamed(pub, /^今のリポジトリの下書きを/));
  assert.ok(src.includes(`if [ "$(jq -r .draft <<<"$S")" = "true" ] && [ "$(jq -r .target_commitish <<<"$S")" != "$GITHUB_SHA" ]; then`), src);
  assert.match(src, /::error::下書き \$TAG は別の commit/);
});

test('DS-2 今のリポジトリへ出す版: SOURCE_TOO はワークフローの頭の env で 0.19.0 だけ（AQ190-7・AQ190-13）。今のリポジトリの下書き・同じバイトの照らしは SOURCE_TOO の版だけ', () => {
  const y = REL();
  assert.match(y, /^env:\n(?:  #[^\n]*\n)*  SOURCE_TOO: '0\.19\.0'$/m);
  const lib = runOf(stepNamed(jobsOf(y).publish, /^段で使う関数を置く$/));
  assert.ok(lib.includes('source_too() { case " $SOURCE_TOO " in *" $VER "*) return 0 ;; *) return 1 ;; esac; }'));
  for (const re of [/^今のリポジトリの下書きを/, /^2か所の資産が同じバイト/]) assert.match(runOf(stepNamed(jobsOf(y).publish, re)), /if ! source_too; then/);
});

test('DS-2 外から見える latest: 配る側を公開した後、github.token で配る側の releases/latest がその札になるまで読む。latest の読みは鍵でなく github.token の gh で、上限（403・429）と 5xx を 10 秒おきに 6 回まで読み直す', () => {
  const pub = jobsOf(REL()).publish;
  const s = stepNamed(pub, /^外から見える配る側の latest/);
  assert.match(s, /^\s*GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  assert.ok(!/DIST_TOKEN/.test(s));
  assert.ok(runOf(s).includes('latest_of "$DIST_REPO" "$TAG"'));
  const lib = runOf(stepNamed(pub, /^段で使う関数を置く$/));
  assert.ok(lib.includes('if out="$(gh api "repos/$1/releases/latest" --jq .tag_name'), 'latest を github.token の gh で読まない');
  assert.ok(lib.includes("grep -Eq 'HTTP (403|429|5[0-9][0-9])'") && lib.includes('for i in 1 2 3 4 5 6; do') && lib.includes('sleep 10'));
});

test('DS-2 2回目の早い確かめ（CR17・M13）: release の仕事の、テストの前に、source_publish のときだけ github.token で読むだけの確かめ（SOURCE_TOO・publish・配る側が公開済み）', () => {
  const j = jobsOf(REL()).release;
  const i = indexNamed(j, /^2回目の前提を早めに確かめる/);
  assert.ok(i < indexNamed(j, /^テスト$/));
  const s = stepsOf(j)[i];
  assert.strictEqual(ifOf(s), 'inputs.source_publish');
  assert.match(s, /^\s*GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  const r = runOf(s);
  assert.ok(r.includes('*" $VER "*) ;;') && r.includes('if [ "$PUBLISH" != "true" ]; then') && r.includes('gh api "repos/$DIST_REPO/releases/tags/$TAG" --jq .draft'), r);
  assert.ok(!/gh release (create|edit|upload)|-X DELETE|git\/refs/.test(r), '早い確かめが書く');
});

test('DS-2 試しの段（F285・CR18）: 試しの枝 release/try-<札> だけで走り、github.token で rehearsal-<実行の番号>-<試みの番号> の札と枝を作って消し、latest を版に依らない形で読む。片付けは always()', () => {
  const pub = jobsOf(REL()).publish;
  const s = stepNamed(pub, /^試しの段/);
  assert.strictEqual(ifOf(s), "github.ref_name == format('release/try-{0}', needs.release.outputs.tag)");
  assert.match(s, /^\s*GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  assert.ok(!/DIST_TOKEN/.test(s));
  const r = runOf(s);
  assert.ok(r.includes('NAME="rehearsal-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"'));
  for (const x of ['gh api "repos/$GITHUB_REPOSITORY/git/tags" -f tag="$NAME"', 'gh api -X DELETE "repos/$GITHUB_REPOSITORY/git/refs/tags/$NAME"',
    'gh api "repos/$GITHUB_REPOSITORY/git/refs" -f ref="refs/heads/$NAME" -f sha="$GITHUB_SHA"', 'gh api -X DELETE "repos/$GITHUB_REPOSITORY/git/refs/heads/$NAME"',
    'SRC="$(latest_of "$GITHUB_REPOSITORY")"', 'DST="$(latest_of "$DIST_REPO")"', 'if [ "$DST" != "none" ] && ! [[ "$DST" =~ ^natsu-v']) assert.ok(r.includes(x), x);
  assert.ok(!/0\.18\.|natsu-v0\./.test(r), '試しの段が版を決め打ちにしている');
  assert.strictEqual(ifOf(stepNamed(pub, /^試しの札と枝を片付ける/)), "always() && github.ref_name == format('release/try-{0}', needs.release.outputs.tag)");
});

test('DS-2 下書きのまま止める要約（CR20）: 手で公開しない（公開は release/<札> の枝の push）と書き、5つの資産の名前・バイト・SHA-256 を書く。gh release edit で公開せよとは書かない', () => {
  const y = REL();
  assert.ok(!y.includes('--draft=false --latest で公開する'), '手で公開する道を勧めている');
  const s = runOf(stepNamed(jobsOf(y).publish, /^下書きのまま止める/));
  assert.ok(s.includes('公開は release/$TAG の枝の push で行う（手で公開しない）'), s);
  assert.ok(s.includes('sums_of dgh "$DIST_REPO" "$(rel_of dgh "$DIST_REPO")"'), s);
});

test('DS-2 release.yml の書き方: タブが無い・引用符の無い値に「: 」が無い・段の名前は 200 バイトまで・publish の run の中に ${{ }} の式を書かない', () => {
  const y = REL();
  assert.ok(!/\t/.test(y));
  const bad = [];
  let inRun = false; let runInd = 0;
  y.split('\n').forEach((line, i) => {
    const ind = line.length - line.trimStart().length;
    if (inRun) { if (!line.trim() || ind > runInd) return; inRun = false; }
    const r = /^(\s*)(?:- )?run: \|$/.exec(line);
    if (r) { inRun = true; runInd = line.indexOf('run:'); return; }
    const m = /^\s*(?:- )?[A-Za-z0-9_-]+:[ ]+(.+)$/.exec(line);
    if (!m || /^\s*#/.test(line)) return;
    const v = m[1].replace(/\s+#.*$/, '');
    if (/^['"|>{[&*!#$]/.test(v)) return;
    if (/: /.test(v) || /:$/.test(v)) bad.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepStrictEqual(bad, []);
  for (const m of y.matchAll(/^\s*- name: (.+)$/gm)) assert.ok(Buffer.byteLength(m[1], 'utf8') <= 200, m[1]);
  for (const s of stepsOf(jobsOf(y).publish)) assert.ok(!/\$\{\{/.test(runOf(s)), `「${nameOf(s)}」の run の中に式`);
});

// ================================================================ DS-3 whisper-vulkan.yml（決めたこと 8・CR13）
test('DS-3 配る側へ置く: 置く仕事の置き先 DIST_REPO は src/updater.js の REPO と同じで、gh の書き込みはどれも --repo "$DIST_REPO"（今のリポジトリへは置かない）', () => {
  const pub = jobsOf(VK()).publish;
  assert.match(pub, new RegExp(`^      DIST_REPO: ${updater.REPO.replace(/[.]/g, '\\.')}(?:\\s+#.*)?$`, 'm'));
  const lines = codeOf(pub).replace(/\\\n[ \t]*/g, ' ').split('\n').filter((l) => /gh release (create|edit|upload|download|view)|gh api/.test(l));
  assert.ok(lines.length >= 5, lines.join('\n'));
  for (const l of lines) assert.ok(/--repo "\$DIST_REPO"|repos\/\$DIST_REPO\//.test(l) && !/GITHUB_REPOSITORY/.test(l), `配る側でない: ${l.trim()}`);
});

test('DS-3 置く枝: 置く仕事は release/whisper-vulkan-<頭7桁> の枝の上だけ（main の commit でだけ置く形はやめた: AQ190-8）。枝の名前と札が同じことも照らす', () => {
  const pub = jobsOf(VK()).publish;
  assert.match(pub, /^    if: startsWith\(github\.ref, 'refs\/heads\/release\/whisper-vulkan-'\)(?:\s+#.*)?$/m);
  assert.ok(!/refs\/heads\/main/.test(codeOf(VK())), 'main の commit でだけ置く形が残っている');
  const chk = runOf(stepNamed(pub, /照らし直/));
  assert.ok(chk.includes('[ "$GITHUB_REF_NAME" = "release/whisper-vulkan-$SHORT" ] || {'), chk);
});

test('DS-3 鍵は置く段だけ（F275・CR13）: 置く仕事は環境 dist・permissions: {}。secrets.DIST_TOKEN は置く段の env の GH_TOKEN だけにあり、仕事の env・作る仕事・latest を読む段には無い', () => {
  const y = VK();
  const j = jobsOf(y);
  assert.match(j.publish, /^    environment: dist$/m);
  assert.match(j.publish, /^    permissions: \{\}$/m);
  assert.ok(!/environment:|secrets\./.test(codeOf(j.build)), '作る仕事が鍵を読む');
  const lines = y.split('\n').filter((l) => /secrets\./.test(l) && !/^\s*#/.test(l));
  assert.deepStrictEqual(lines, ['          GH_TOKEN: ${{ secrets.DIST_TOKEN }}']);
  const jobEnv = /^    env:\n((?:      [^\n]*\n)+)/m.exec(j.publish);
  assert.ok(jobEnv && !/GH_TOKEN|secrets|DIST_TOKEN/.test(jobEnv[1]), '仕事の env に鍵がある');
  assert.ok(/secrets\.DIST_TOKEN/.test(stepNamed(j.publish, /^先行版/)), '置く段に鍵が無い');
  for (const re of [/latest を読む/, /latest が変わっていない/]) assert.match(stepNamed(j.publish, re), /^\s*GH_TOKEN: \$\{\{ github\.token \}\}$/m);
});

test('DS-3 下書きを経て公開（F282・CR13）: 先行版は --draft --prerelease --latest=false で作り、下書きの zip を照らしてから --draft=false で公開する。同じ札がもうあれば（下書きでも公開済みでも）資産を足さずに止める', () => {
  const pub = runOf(stepNamed(jobsOf(VK()).publish, /^先行版/));
  const create = pub.indexOf('gh release create "$TAG" "$ZIP" "$ZIP.sha256" --repo "$DIST_REPO" --target main --draft --prerelease --latest=false');
  const check = pub.indexOf('gh release download "$TAG" --repo "$DIST_REPO" --pattern "$ZIP"');
  const edit = pub.indexOf('gh release edit "$TAG" --repo "$DIST_REPO" --draft=false --prerelease --latest=false');
  assert.ok(create > 0 && check > create && edit > check, `${create},${check},${edit}`);
  const stop = pub.slice(0, create);
  assert.ok(stop.includes('gh release view "$TAG" --repo "$DIST_REPO" --json isDraft --jq .isDraft'), '同じ札があるかを、作る前に見ない');
  // 実装の後の点検 M4（計画の「意図して変えるテスト」）で意図して変えた: 止める道は2つ（下書き・公開済み）から4つ（と、「無い」のほかの読めない答え: 401 と一時の失敗）に。
  // 「無い」と読むのは gh release view の「release not found」のときだけ
  assert.strictEqual((stop.match(/; exit 1/g) || []).length, 4, '下書き・公開済み・鍵の期限切れ（401）・ほかの読めない答えのどれでも止める');
  assert.ok(stop.includes(`elif ! grep -q 'release not found' "$RUNNER_TEMP/view.err"; then`) && stop.includes(`grep -q 'HTTP 401' "$RUNNER_TEMP/view.err"`), '「無い」のほかの答えを「無い」と読む');
  assert.ok(!stop.includes('2>/dev/null'), 'gh release view の答えを捨てている');
  assert.ok(!/gh release upload/.test(pub), '公開済みの先行版に資産を足す道がある');
});

// ---------------------------------------------------------------- DS-4 字（決めたこと 13・AQ190-9・AQ190-12・AQ190-15・CR10・CR12・CR20）
const readText = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const LATEST = () => `https://github.com/${updater.REPO}/releases/latest`;
// 見出し（## か ###）から、同じか上の段の次の見出しまで
const sectionOf = (t, head) => {
  const i = t.indexOf(`\n${head}`);
  if (i < 0) return '';
  const lv = head.match(/^#+/)[0].length;
  const rest = t.slice(i + head.length + 1);
  const m = new RegExp(`\\n#{1,${lv}} `).exec(rest);
  return t.slice(i + 1, m ? i + head.length + 1 + m.index : t.length);
};

test('DS-4 リンク: ヘルプ・INSTALL・README・試験利用のお願いのインストーラーの取り先は配る側の最新版のページ（REPO から作る住所）で、今の（ソースの）リポジトリのリリースのページを指さない', () => {
  for (const f of ['help/articles/start/install-update.md', 'help/articles/start/getting-started.md', 'INSTALL.md', 'README.md', 'docs/guides/tester-guide.md']) {
    const t = readText(f);
    assert.ok(t.includes(LATEST()), `${f} に配る側の最新版のページ（${LATEST()}）が無い`);
    assert.ok(!t.includes(`github.com/${SOURCE}/releases`), `${f} が今のリポジトリのリリースのページを指している`);
  }
});

test('DS-4 README のいちばん上（CR12）: 題のすぐ下の1行が「0.19.0 から、インストーラーと更新は natsu-releases から配ります」と配る側へのリンク', () => {
  const lines = readText('README.md').split('\n');
  assert.strictEqual(lines[0], '# NaTsu');
  assert.strictEqual(lines[1], '');
  assert.ok(lines[2].startsWith('0.19.0 から、インストーラーと更新は') && lines[2].includes(`[natsu-releases](${LATEST()})`) && lines[2].includes('から配ります'), lines[2]);
});

test('DS-4 入れ直しの節（AQ190-9・CR48）: ヘルプ「インストールと更新」と README に、0.19.0 の入れ直しの訳・残るもの・0.18 までの版に先の更新が届かないこと・新しい配る場所がある。0.19.0 の入れ直しの字のどれにも、Claude デスクトップを先に終了すること', () => {
  const help = readText('help/articles/start/install-update.md');
  const hs = sectionOf(help, '## 0.19.0 の入れ直し（0.18 までの版から） {#reinstall-019}');
  const rs = sectionOf(readText('README.md'), '### 0.19.0 の入れ直し（0.18 までの版から）');
  for (const [n, s] of [['ヘルプ', hs], ['README', rs]]) {
    assert.ok(s, `${n} に 0.19.0 の入れ直しの節が無い`);
    for (const w of ['インストーラーで一度入れ直して', 'アプリの土台', '［ダウンロード］', 'NaTsu-0.19.0-setup.exe', '議事録・設定・取り込んだエンジンとモデルはそのまま残り',
      '取り込み直しは要りません', 'これから先の更新は届きません', 'natsu-releases', '会社の接続先の許可']) assert.ok(s.includes(w), `${n} の 0.19.0 の入れ直しの節に「${w}」が無い`);
  }
  assert.ok(/^updated: 2026-11-(29|30)$|^updated: 2026-12-\d\d$/m.test(help), 'ヘルプの updated を直していない');
  // Task G の後の点検（2026-11-30。計画の「別のモデルの点検（Task G の後、2026-11-30）」の TG1・CR48）で意図して変えた: 0.19.0 の入れ直しの字のどれにも、
  // Claude デスクトップに NaTsu を登録しているときは先に Claude デスクトップを終了すること（タスクトレイのアイコンからも）を書く。動いたままだと、インストーラーが
  // 「NaTsu が起動しています」「NaTsu が終了できません」と止まる（INSTALL の「入れ直し（0.3.0 から）」の頭とヘルプの {#reinstall} と同じ）。ヘルプは手順 2 の中で
  // {#reinstall} と同じく「Claude から議事録を読む」の #reinstall へつなぐ
  const CLAUDE = ['Claude デスクトップに NaTsu を登録している', '先に Claude デスクトップを終了して', '（タスクトレイのアイコンからも'];
  const step2 = hs.split('\n').find((l) => l.startsWith('2. ')) || '';
  const install = readText('INSTALL.md');
  const ii = install.indexOf('- **0.19.0 の入れ直し（0.18 までの版から）:**');
  const item = ii < 0 ? '' : install.slice(ii, install.indexOf('\n- ', ii + 1));
  const cl = readText('CHANGELOG.md');
  const ci = cl.indexOf('\n## natsu-v0.19.0 ');
  const lead = ci < 0 ? '' : cl.slice(ci + 1).split('\n').slice(1).find((l) => l.trim()) || '';
  const plan = readText('docs/plans/2026-11-28-190.md');
  const ti = plan.indexOf('**Teams で知らせる**');
  const teams = ti < 0 ? '' : plan.slice(ti, plan.indexOf('\n10. ', ti));
  for (const [n, s] of [['ヘルプの手順 2', step2], ['README', rs], ['INSTALL の項', item], ['CHANGELOG の頭の段落', lead], ['計画の Teams の下書き', teams]]) {
    assert.ok(s, `${n} が読めない`);
    for (const w of CLAUDE) assert.ok(s.includes(w), `${n} に「${w}」が無い（Claude デスクトップを先に終了すること）`);
  }
  assert.ok(step2.includes('](start/claude-mcp.md#reinstall)'), 'ヘルプの手順 2 が「Claude から議事録を読む」の #reinstall へつないでいない');
});

test('DS-4 リリースの手順（AQ190-12・AQ190-15・CR10・CR20）: release/natsu-v<版> の枝の push で起こし（タグで起こさない）、承認の一押し・2回の公開（source_publish）・待ちの実行を先に止める・札は gh api か持ち主の画面で消す・下書きの通し・鍵とエンジンの枝を書く', () => {
  const s = sectionOf(readText('README.md'), '### リリース手順');
  assert.ok(s, 'README に「### リリース手順」が無い');
  for (const w of ['git push origin HEAD:refs/heads/release/natsu-v', 'タグの push では起こしません', '環境 `dist`', '［Approve and deploy］', 'source_publish',
    'gh workflow run release.yml --ref release/natsu-v', 'SOURCE_TOO', '承認を待つ実行', '［Cancel workflow］', '［Reject］',
    'gh api -X DELETE repos/', '/git/refs/tags/natsu-v', 'release/try-natsu-v', 'publish` を外', 'DIST_TOKEN', 'release/whisper-vulkan-',
    '[設定] → [更新] に表示されます。', '[設定] → [更新] → [更新を確認] で検出します。']) assert.ok(s.includes(w), `README のリリースの手順に「${w}」が無い`);
  for (const ng of ['git tag -a natsu-v', 'git push origin natsu-v', 'git push origin --delete natsu-v']) assert.ok(!s.includes(ng), `README のリリースの手順に「${ng}」が残っている`);
});

// 0.19.0 Task G（CR47・M27）: INSTALL.md の 0.19.0 の入れ直しの項は「入れ直し（0.3.0 から）」の節の中（CR34。DS-4 では「Visual C++ ランタイム」の節に入っていた）
test('DS-4 INSTALL の入れ直しの項（CR34・CR47）: 0.19.0 の入れ直しの項は「入れ直し（0.3.0 から）」の節の箇条の中にあり、「Visual C++ ランタイム」の節には無い', () => {
  const t = readText('INSTALL.md');
  const item = '- **0.19.0 の入れ直し（0.18 までの版から）:**';
  assert.strictEqual(t.split(item).length, 2, 'INSTALL の 0.19.0 の入れ直しの項が1つでない');
  const re = sectionOf(t, '## 入れ直し（0.3.0 から）');
  assert.ok(re.includes(item), '0.19.0 の入れ直しの項が「入れ直し（0.3.0 から）」の節に無い');
  assert.ok(!sectionOf(t, '## Visual C++ ランタイム（情報システムの担当へ）').includes(item), '0.19.0 の入れ直しの項が「Visual C++ ランタイム」の節にある');
  // 「上の 1〜3」は同じ節の手順を指す
  assert.ok(re.indexOf('\n3. NaTsu を起動し') < re.indexOf(item), '0.19.0 の入れ直しの項が、節の手順 1〜3 より前にある');
});

// 実装の後の点検（2026-11-30）: I1（AQ190-19）と I2
test('DS-4 main を push する時（AQ190-19）: README のリリースの手順が、SOURCE_TOO に無い版（0.19.1 から）は release/natsu-v<版> の push の前に main、SOURCE_TOO の版（2回に分けて出す版。0.19.0 を含む）は1回目の後・2回目の前に main と書く', () => {
  const s = sectionOf(readText('README.md'), '### リリース手順');
  const step = s.split('\n').find((l) => /^\d+\. \*\*`main` を push する時（AQ190-19）:\*\*/.test(l));
  assert.ok(step, 'リリースの手順に「`main` を push する時」の項が無い');
  const i = s.indexOf(step);
  const next = s.slice(i + 1).search(/\n\d+\. /);
  const body = next < 0 ? s.slice(i) : s.slice(i, i + 1 + next);
  for (const w of ['`SOURCE_TOO` に無い版（0.19.1 から）は', '`release/natsu-v<版>` を push する前に `git push origin HEAD:main`',
    '`SOURCE_TOO` の版（2回に分けて出す版。0.19.0 を含む）は、1回目の後・2回目の前に']) assert.ok(body.includes(w), `「${w}」が無い: ${body}`);
  // 1回目の項より前に置く（読む人が push する前に目に入る）
  assert.ok(i < s.indexOf('**1回目（公開）:**'), '「main を push する時」が1回目の後にある');
});

// 0.19.0 Task G（CR41）: SOURCE_TOO に無い版（0.19.1 から）の main の push は、下書きの通しと実機の確かめが通った後・release/natsu-v<版> の push の直前
// （main の push でヘルプが出し直されるので、確かめていない版のヘルプを main に載せない）。計画の「リリース手順」の頭の注も同じ
test('DS-4 main を push する時（CR41）: SOURCE_TOO に無い版は、下書きの通し（5）と実機の確かめが通った後、1回目（7）の push の直前に main を push すると書き、計画のリリース手順の注も同じ', () => {
  const s = sectionOf(readText('README.md'), '### リリース手順');
  const step = s.split('\n').find((l) => /^\d+\. \*\*`main` を push する時（AQ190-19）:\*\*/.test(l));
  assert.ok(step, 'リリースの手順に「`main` を push する時」の項が無い');
  const i = s.indexOf(step);
  const next = s.slice(i + 1).search(/\n\d+\. /);
  const body = (next < 0 ? s.slice(i) : s.slice(i, i + 1 + next)).replace(/\n\s*/g, '');
  for (const w of ['下書きの通し（5）と実機の確かめが通った後、7 の push の直前', '確かめていない版のヘルプを `main` に載せない']) assert.ok(body.includes(w), `「${w}」が無い: ${body}`);
  // 下書きの通しの項（5）が先、1回目（7）が後
  assert.ok(s.indexOf('**下書きの通し（公開しない）:**') < i && i < s.indexOf('**1回目（公開）:**'), '「main を push する時」が下書きの通しと1回目の間に無い');
  assert.ok(/^5\. \*\*下書きの通し（公開しない）:\*\*/m.test(s) && /^7\. \*\*1回目（公開）:\*\*/m.test(s), '下書きの通しが 5・1回目が 7 でない');
  const plan = readText('docs/plans/2026-11-28-190.md');
  const at = plan.indexOf('\n## リリース手順（');
  const note = plan.slice(at, plan.indexOf('\n1. ', at));
  assert.ok(note.includes('下書きの通しと実機の確かめが通った後、`release/natsu-v<版>` の push の直前に main'), '計画のリリース手順の頭の注に CR41 の順が無い');
});

test('DS-4 止まったとき（I2）: README は、配る側の公開の前に止まれば両方とも draft、後なら配る側は公開済み、どちらかは要約の見出し（読めなければ両方の Releases ページ）と書く', () => {
  const s = sectionOf(readText('README.md'), '### リリース手順');
  assert.ok(!s.includes('途中で止まったときは、どちらも **draft** のままで'), '止まったら必ず両方とも draft、という古い字が残っている');
  for (const w of ['配る側の公開より前に止まったときは、どちらも **draft** のままで', '配る側の公開より後に止まったときは、配る側は公開済みで',
    'Actions の要約の赤い見出し', '両方の Releases ページ']) assert.ok(s.includes(w), `「${w}」が無い`);
});

// ================================================================ Task G の後の点検（2026-11-30。計画の「別のモデルの点検（Task G の後、2026-11-30）」の TG2・CR49）
// CR44 の F14 の許し（取り直し待ちが撮る画面の全部のまま版を 0.19.0 にした）の間、取り直し待ちのまま出さない守りが手順だけだった。release.yml の release の仕事に、
// RETAKE（tools/shots/screens.js）が空でなければ止める段を置く。試しの枝（release/try-<札>）でも止める（下書きの資産が、そのまま公開される: 決めたこと 16）。
// 段の動きは test/stage190.flow.test.js の同じ題のテストが走らせて見る
test('Task G 取り直し待ちのまま出さない（CR49）: release の仕事は、取り出しと Node の用意の後・テストより前に、if の無い段で tools/shots/screens の RETAKE の数を読み、0 でなければ止める（試しの枝 release/try-<札> でも・2回目でも）', () => {
  const j = jobsOf(REL()).release;
  const st = stepsOf(j);
  const i = indexNamed(j, /^取り直し待ちの画面が残っていれば止める/);
  const s = st[i];
  assert.strictEqual(ifOf(s), '', '取り直し待ちの止めに if がある（どの枝・どの入力でも走らせる）');
  assert.ok(!/continue-on-error/.test(s), '取り直し待ちの止めが赤でも先へ進む');
  assert.ok(i > st.findIndex((x) => /^uses: actions\/checkout@/m.test(x)) && i > st.findIndex((x) => /^uses: actions\/setup-node@/m.test(x)), '取り出しと Node の用意より前にある');
  assert.ok(i < indexNamed(j, /^テスト$/) && i < indexNamed(j, /^2回目の前提を早めに確かめる/), 'テストか2回目の早い確かめより後にある');
  const r = runOf(s);
  assert.ok(r.includes(`require('./tools/shots/screens').RETAKE.size`), r);
  assert.ok(/if \[ "\$N" != "0" \]; then\n[^\n]*::error::[^\n]*\n\s*exit 1\n/.test(r), r);
  // ほかの仕事（installer・publish）には置かない（release の仕事が止まれば、後の仕事は走らない）
  for (const [name, job] of Object.entries(jobsOf(REL()))) if (name !== 'release') assert.ok(!job.includes('tools/shots/screens'), `${name} の仕事が取り直し待ちを読む`);
});
