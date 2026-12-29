/*
 * stage190.el.test.js — 0.19.0 Electron の入れ替え（計画 docs/plans/2026-11-28-190.md の EL-1・EL-2。D104）
 * EL-1（決めたこと 10・R10）: Electron 45 の壊れる変更のうち、sandbox の preload から Node の代わりの物（require('events'|'timers'|'url')・
 *       Buffer・setImmediate・clearImmediate）が無くなる所に当たらないことを固定する。sandbox の窓の preload は3つ（本物の src/preload.js・
 *       撮る道具の tools/shots/preload.js・小さなアプリの tools/electron-smoke/preload.js）で、どれも require('electron') だけを読む。
 * 題名や名前は作った物。実在の人名・社名は使わない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// sandbox の窓（sandbox: true）に付ける preload の全部（src/main.js の3つの窓は src/preload.js。撮る道具と小さなアプリは自分の preload）
const PRELOADS = ['src/preload.js', 'tools/shots/preload.js', 'tools/electron-smoke/preload.js'];
// 45 の sandbox の preload から無くなった物（https://raw.githubusercontent.com/electron/electron/45-x-y/docs/breaking-changes.md の
// 「Removed: Node.js module shims and Buffer, setImmediate, clearImmediate globals in sandboxed preload scripts」）
const GONE_GLOBALS = ['Buffer', 'setImmediate', 'clearImmediate'];
const GONE_MODULES = ['events', 'timers', 'url'];

// 注（/* */ と //）を外した字。文字列（'・"・`）の中の // は残す（URL を注と見ない）
function codeOf(src) {
  let out = '';
  let q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      out += c;
      if (c === '\\') { out += src[++i] || ''; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e - 1; continue; }
    if (c === '\'' || c === '"' || c === '`') q = c;
    out += c;
  }
  return out;
}

// sandbox の preload と同じく、electron のほかを require できず、無くなった物の無い場で読み込む（読み込みの時に触れば投げる）
function loadInSandbox(src, file) {
  // 撮る道具の preload は読み込みの時に橋の名前と止めた時計を sendSync で取る
  const fakeIpc = { on() {}, once() {}, off() {}, send() {}, invoke: async () => ({}), removeListener() {}, sendSync: () => ({ apis: { koeApp: ['ping'] }, now: 0 }) };
  const electron = { contextBridge: { exposeInMainWorld() {}, executeInMainWorld() {} }, ipcRenderer: fakeIpc };
  const asked = [];
  const ctx = {
    require: (m) => { asked.push(m); if (m !== 'electron') throw new Error(`${file}: sandbox の preload で ${m} を読んだ`); return electron; },
    process: { sandboxed: true, env: {}, platform: 'win32', versions: {} }, global: {},
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, Promise, URL, URLSearchParams,
    EventTarget, Event, TextEncoder, TextDecoder, structuredClone, crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000000' },
  };
  vm.runInNewContext(src, ctx, { filename: file });
  for (const g of GONE_GLOBALS) assert.strictEqual(typeof ctx[g], 'undefined', `${file}: 読み込みの場に ${g} がある（確かめの場が 45 と違う）`);
  return asked;
}

// ---------------------------------------------------------------- EL-1 preload（決めたこと 10・R10）
test('EL-1 preload: sandbox の窓の3つの preload は require(\'electron\') だけを読み、Buffer・setImmediate・clearImmediate と require(\'events\'|\'timers\'|\'url\') を使わない（Electron 45 の sandbox の preload に無い）', () => {
  // 前提: 3つの preload を付ける窓は、どれも sandbox: true（sandbox: false の preload なら 45 でも Node がそろうので、この確かめの外）
  const main = read('src/main.js');
  const wins = main.match(/webPreferences: \{ preload: path\.join\(__dirname, 'preload\.js'\)[^}]*\}/g) || [];
  assert.ok(wins.length >= 3, `src/main.js の preload を付ける窓が ${wins.length}`);
  for (const w of wins) assert.match(w, /sandbox: true/, `sandbox でない窓: ${w}`);
  assert.match(read('tools/electron-smoke/main.js'), /preload: path\.join\(__dirname, 'preload\.js'\), sandbox: true/);
  assert.match(read('tools/shots/main.js'), /preload: path\.join\(__dirname, 'preload\.js'\)/);
  assert.doesNotMatch(read('tools/shots/main.js'), /sandbox: false/, '撮る道具の窓が sandbox でない');
  for (const file of PRELOADS) {
    const src = read(file);
    const code = codeOf(src);
    const reqs = [...code.matchAll(/\brequire\s*\(\s*(['"`])([^'"`]*)\1\s*\)/g)].map((m) => m[2]);
    assert.deepStrictEqual([...new Set(reqs)], ['electron'], `${file} の require: ${reqs.join(', ')}`);
    assert.strictEqual((code.match(/\brequire\b/g) || []).length, reqs.length, `${file}: 字でない名前を require している`);
    for (const m of GONE_MODULES) assert.ok(!reqs.includes(m) && !reqs.includes(`node:${m}`), `${file} が ${m} を読む`);
    for (const g of GONE_GLOBALS) assert.doesNotMatch(code, new RegExp(`\\b${g}\\b`), `${file} が ${g} を使う`);
    // 読み込んだ時にも、electron のほかを読まず、無くなった物に触らない
    assert.deepStrictEqual([...new Set(loadInSandbox(src, file))], ['electron'], file);
  }
});

// ---------------------------------------------------------------- EL-2 版（決めたこと 9・CR1・F270）
// 45 の最新のパッチ（2026-11-30 に npm view electron versions で見た 45.x の最新。CR1）。Task G で見直して上げたら、ここも上げる
const ELECTRON = '45.5.0';
const pkg = () => JSON.parse(read('package.json'));

test('EL-2 版: devDependencies.electron は 45 の最新のパッチにきっちり固定し、engines.electron は >= その版。electron-builder は 26.17.0 のまま。案内と注の版も同じ', () => {
  const p = pkg();
  assert.strictEqual(p.devDependencies.electron, ELECTRON);
  assert.strictEqual(ELECTRON.split('.')[0], '45');
  assert.strictEqual(p.engines.electron, `>=${p.devDependencies.electron}`);
  assert.strictEqual(p.devDependencies['electron-builder'], '26.17.0');
  // README のソースから動かす人の案内（Node.js の版は Electron の包みが求める版）と、CI の注（M3: 決まった版の字を書かない）
  assert.ok(read('README.md').includes('ソースから動かすには **Node.js 22.12 以上**が要ります（Electron 45 の包みが求める版。'), 'README の Node.js の行');
  const ci = read('.github/workflows/ci.yml');
  assert.ok(!/Electron 3\d の net\.request/.test(ci), 'ci.yml の electron-net の注が前の版を書いている');
  assert.ok(ci.includes('  # package.json の版の本物の Electron の net.request が、'), 'ci.yml の electron-net の注');
  assert.ok(ci.includes('アプリの Node（Electron 45 の 24.22）'), 'ci.yml の Electron の Node の注');
});

test('EL-2 入れ直しの知らせが出る（F270）: 今の package.json から作る natsu-update.json は、0.18.x の Electron 44 では満たさず（入れ直しと［ダウンロード］）、固定した 45 では満たす', () => {
  const updater = require('../src/updater');
  const { buildUpdateInfo } = require('../tools/update-info');
  const p = pkg();
  const raw = buildUpdateInfo({ pkg: p, zipName: `natsu-src-${p.version}.zip`, zipBytes: Buffer.from('zip') });
  const info = updater.parseUpdateInfo(JSON.stringify(raw), { version: p.version, zipName: `natsu-src-${p.version}.zip` });
  assert.strictEqual(info.electron, `>=${ELECTRON}`);
  for (const old of ['44.9.0', '44.11.6', '45.4.1']) assert.strictEqual(updater.needsReinstall(info, old), true, `${old} で入れ直しの知らせが出ない`);
  for (const now of [ELECTRON, '45.6.0']) assert.strictEqual(updater.needsReinstall(info, now), false, `${now} で入れ直しになる`);
  assert.deepStrictEqual(updater.updateNotice({ ok: true, update: true, reinstall: true }), { action: 'download', message: updater.REINSTALL_MESSAGE, button: 'ダウンロード' });
});
