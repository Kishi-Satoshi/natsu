/*
 * stage190.dist.test.js — 0.19.0 配る物だけを置く公開のリポジトリへの切り替え（計画 docs/plans/2026-11-28-190.md の DS-1〜DS-3。D102）
 * DS-1（決めたこと 2・7・F266・F272）: アプリの確かめ先・［ダウンロード］・get-installer.ps1・エンジンのピンを、配る側のリポジトリ
 *       （natsu-releases）に向ける。エンジンは URL の持ち主の所だけを替え、大きさ・SHA-256・置き場所・id は前のまま。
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
