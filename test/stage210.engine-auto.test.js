/*
 * stage210.engine-auto.test.js — 0.21.0 EA-1（計画 docs/plans/2026-12-09-engine-auto.md の決めたこと 1〜5・F331〜F335）:
 * ローカル AI を最初の起動で自動で取り込む。
 *  - 係（engine-install の makeRunner）: 起動のときの自動の開始で、記録が読めて同意も断りも手の組も無い PC だけ consent・autoConsent を書いて始める（F331・F334）。
 *    ［取り込まない］（decline）は止めて declined を書く。次の起動で始めない（F333）。ボタンから始めると autoConsent・declined を消す（F335）。
 *  - 判断（mainlib.offlineChosen）: 自動の同意・自動の取り込みの途中は「選んでいない」。照らし終えた組があれば「選んだ」（F332）。
 *  - main・preload・画面: 知らせは自動で始めたときだけ（1回）・engine:fetch-decline・［取り込まない］。
 *  - 通し（helpers/mainrun.js の --auto-fetch）: 自動で始めた PC は、オフラインでも会議を断らずに始めて音声を残す（F332）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../src/engine-install');
const L = require('../src/mainlib');
const { MANIFEST } = require('../src/engine-manifest');
const { load } = require('./helpers/simrun.js');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (t) => String(t).replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const fnBody = (src, from, to) => {
  const i = src.indexOf(from);
  assert.ok(i >= 0, `${from} が無い`);
  const j = src.indexOf(to, i);
  assert.ok(j > i, `${from} の終わり（${to}）が無い`);
  return src.slice(i, j);
};
const T = { timeout: 20000 };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-EA𠮷-'));
// AQEA-8（2026-12-09）で意図して変えた: 「約 600MB」を、ほかの所と同じ「約 0.6GB」に
const EA_NOTICE = 'インターネットが切れても PC の中で文字起こしできるよう、ローカル AI（約 0.6GB）を取り込み始めました。設定の［ローカル AI］から止められます。';

// ---------------------------------------------------------------- 係
const homeOf = () => ({ supported: true, root: path.join(tmp(), 'engine') });
const fileOf = (home) => path.join(home.root, 'installed.json');
const put = (home, flags) => {
  fs.mkdirSync(home.root, { recursive: true });
  I.writeInstalled(fileOf(home), { ...I.readInstalled(fileOf(home)), ...flags });
};
const rec = (home) => I.readInstalled(fileOf(home));
// 取り込みは通信しない偽物: 取った項目の id を覚え、hang なら止められるまで待つ（止められたら係と同じ cancelled）、でなければ gone で止まる
const runOf = (home, more = {}, { hang = false } = {}) => {
  const got = [];
  const logs = [];
  const r = I.makeRunner({ home, manifest: MANIFEST, request: () => { throw new Error('通信しない'); }, sleep: async () => {}, waitMs: 1,
    statfs: async () => ({ bavail: 1e6, bsize: 1e6 }), log: (l) => logs.push(l),
    fetchFile: (it, o) => {
      got.push(it.id);
      if (!hang) return Promise.reject(Object.assign(new Error('試験: ここで止める'), { code: 'gone' }));
      return new Promise((_, rej) => {
        const stop = () => rej(Object.assign(new Error('止めた'), { code: 'cancelled' }));
        if (o.signal.aborted) stop(); else o.signal.addEventListener('abort', stop, { once: true });
      });
    }, ...more });
  return { r, got, logs };
};
const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((res) => setTimeout(res, 5)); assert.ok(f(), '待っても起きない'); };

test('EA-1・F331: 記録が読めて、同意も断りも手の組も無い PC は、起動のときの自動の開始で consent・autoConsent を書いて取り込みを始める。写しに autoBegan（知らせを出す印）。次の起動は印を出さない', T, async () => {
  const home = homeOf();
  const a = runOf(home);
  const s = a.r.start({ auto: true });
  assert.strictEqual(s.autoBegan, true, '自動で始めた印が無い');
  assert.deepStrictEqual([s.consent, s.autoConsent, s.declined], [true, true, false]);
  await a.r.done();
  assert.deepStrictEqual(a.got, ['whisper-engine'], '取り込みを始めていない');
  assert.deepStrictEqual([rec(home).consent, rec(home).autoConsent, rec(home).declined, rec(home).userPaused], [true, true, false, false]);
  assert.ok(a.logs.some((l) => l.includes('自動で取り込みを始めます')), a.logs.join('\n'));
  // 次の起動（自動で同意した記録）: 続きは取るが、知らせの印は出さない（知らせは1回だけ）
  const b = runOf(home);
  const s2 = b.r.start({ auto: true });
  assert.notStrictEqual(s2.autoBegan, true, '2回目の起動でも知らせの印を出した');
  await b.r.done();
  assert.deepStrictEqual(b.got, ['whisper-engine']);
  // 動いていない係の写し（status）には印が無い
  assert.strictEqual(b.r.status().autoBegan, undefined);
});

test('EA-1・F334: 読めない記録・手で設定した組・一時停止・断った・取り込めない PC では、自動で同意を書かず何も取らない', T, async () => {
  // 読めない（installed.json がフォルダ。ほかのプログラムが掴んでいるのと同じ「読めない」）
  const u = homeOf();
  fs.mkdirSync(fileOf(u), { recursive: true });
  const ru = runOf(u);
  assert.notStrictEqual(ru.r.start({ auto: true }).autoBegan, true);
  await ru.r.done();
  assert.deepStrictEqual(ru.got, [], '読めない記録で始めた');
  assert.ok(fs.statSync(fileOf(u)).isDirectory());
  // 確かめたときは読めず、書くときには読める記録（掴んでいたプログラムが離した）: 押した同意に自動の印を上書きしない
  const u2 = homeOf();
  fs.mkdirSync(fileOf(u2), { recursive: true });
  const release = () => {
    if (!fs.statSync(fileOf(u2)).isDirectory()) return;
    fs.rmSync(fileOf(u2), { recursive: true });
    I.writeInstalled(fileOf(u2), { ...I.readInstalled(fileOf(u2)), consent: true });
  };
  const ru2 = runOf(u2, { isManual: () => { release(); return false; } });
  assert.notStrictEqual(ru2.r.start({ auto: true }).autoBegan, true, '読めなかった記録に自動の同意を書いた');
  await ru2.r.done();
  release();
  assert.deepStrictEqual([rec(u2).consent, rec(u2).autoConsent], [true, false], '押した同意に自動の印を上書きした');
  // 手で設定した組
  const m = homeOf();
  const rm = runOf(m, { isManual: () => true });
  assert.notStrictEqual(rm.r.start({ auto: true }).autoBegan, true);
  await rm.r.done();
  assert.deepStrictEqual(rm.got, [], '手の組で始めた');
  assert.strictEqual(fs.existsSync(fileOf(m)) && rec(m).consent, false, '手の組の PC に同意を書いた');
  // 一時停止（同意は残る）・断った
  for (const flags of [{ consent: true, userPaused: true }, { declined: true }, { consent: false, userPaused: true }]) {
    const h = homeOf(); put(h, flags);
    const x = runOf(h);
    assert.notStrictEqual(x.r.start({ auto: true }).autoBegan, true, JSON.stringify(flags));
    await x.r.done();
    assert.deepStrictEqual(x.got, [], `取った: ${JSON.stringify(flags)}`);
    assert.strictEqual(rec(h).autoConsent, false, `自動の同意を書いた: ${JSON.stringify(flags)}`);
  }
  // 取り込めない PC（置き場所が無い）
  const n = runOf({ supported: false, root: null });
  assert.notStrictEqual(n.r.start({ auto: true }).autoBegan, true);
  await n.r.done();
  assert.deepStrictEqual(n.got, []);
  // 起動のとき以外（取り直し・印なし）では、自動の同意を書かない
  const q = homeOf();
  const rq = runOf(q);
  rq.r.start({}); await rq.r.done();
  assert.deepStrictEqual(rq.got, []);
  assert.strictEqual(fs.existsSync(fileOf(q)) && rec(q).consent, false);
});

test('EA-1・F333: ［取り込まない］（decline）は動いている取り込みを止め、declined を書き、consent・autoConsent を消す。止めた後は一時停止でない。次の起動で始めない。［ローカル AI を使う］で取り込める', T, async () => {
  const home = homeOf();
  const a = runOf(home, {}, { hang: true });
  a.r.start({ auto: true });
  await until(() => a.got.length === 1);
  const d = a.r.decline();
  assert.strictEqual(d.declined, true);
  await a.r.done();
  assert.deepStrictEqual([rec(home).declined, rec(home).consent, rec(home).autoConsent, rec(home).userPaused], [true, false, false, false]);
  assert.notStrictEqual(a.r.status().state, 'paused', '断ったのに一時停止の欄（［続きから取り込む］）になる');
  assert.strictEqual(a.r.running(), false);
  // 次の起動: 始めない・知らせの印も出さない（催促しない）
  const b = runOf(home);
  assert.notStrictEqual(b.r.start({ auto: true }).autoBegan, true);
  await b.r.done();
  assert.deepStrictEqual(b.got, []);
  // 動いていないときに押しても書く（起動の前の欄・失敗の欄）
  const h2 = homeOf();
  const c = runOf(h2);
  assert.strictEqual(c.r.decline().declined, true);
  assert.deepStrictEqual([rec(h2).declined, rec(h2).consent], [true, false]);
  // 失敗して止まった後に押す: 失敗の欄（［もう一度］）のまま残さない
  const h3 = homeOf();
  const f = runOf(h3);
  f.r.start({ auto: true }); await f.r.done();
  assert.strictEqual(f.r.status().state, 'error');
  const fd = f.r.decline();
  assert.notStrictEqual(fd.state, 'error', '断った後も失敗の欄が残る');
  assert.strictEqual(f.r.status().state, 'missing');
  // ［ローカル AI を使う］: declined を消して取り込む
  const e = runOf(home);
  const s = e.r.start({ user: true });
  assert.deepStrictEqual([s.declined, s.consent, s.autoConsent], [false, true, false]);
  await e.r.done();
  assert.deepStrictEqual(e.got, ['whisper-engine']);
  assert.deepStrictEqual([rec(home).declined, rec(home).consent, rec(home).autoConsent], [false, true, false]);
  // 取り込めない PC では何もしない
  assert.doesNotThrow(() => runOf({ supported: false, root: null }).r.decline());
});

test('EA-1・F335: ボタンから始めると autoConsent を消す。自動で始めた仕事は userJob() が偽、ボタンが押されたら（足されても）真', T, async () => {
  const home = homeOf();
  const a = runOf(home, {}, { hang: true });
  a.r.start({ auto: true });
  await until(() => a.got.length === 1);
  assert.strictEqual(a.r.userJob(), false, '自動の仕事をボタンの仕事と言う');
  const s = a.r.start({ user: true });
  assert.strictEqual(a.r.userJob(), true, 'ボタンが足されたのにボタンの仕事と言わない');
  assert.deepStrictEqual([s.consent, s.autoConsent], [true, false]);
  assert.strictEqual(rec(home).autoConsent, false);
  a.r.pause('quit'); await a.r.done();
  assert.strictEqual(a.r.userJob(), false, '仕事が無いのにボタンの仕事と言う');
  // ボタンから始めた仕事は初めから真
  const b = runOf(homeOf(), {}, { hang: true });
  b.r.start({ user: true });
  assert.strictEqual(b.r.userJob(), true);
  b.r.pause('quit'); await b.r.done();
});

test('EA-1・AQEA-7: 自動で始めた PC で、欄の続ける・試し直すボタン（keep）から頼むと、autoConsent を残し、その仕事をボタンの仕事に数えない。自動の印の無い PC では今どおり', T, async () => {
  // 動いている自動の仕事に足す
  const home = homeOf();
  const a = runOf(home, {}, { hang: true });
  a.r.start({ auto: true });
  await until(() => a.got.length === 1);
  const s = a.r.start({ user: true, keep: true });
  assert.deepStrictEqual([s.consent, s.autoConsent], [true, true], '続けるボタンで自動の印を消した');
  assert.strictEqual(a.r.userJob(), false, '続けるボタンの仕事をボタンの仕事に数えた');
  a.r.pause('quit'); await a.r.done();
  // 失敗して止まった後の［もう一度］: 新しい仕事もボタンの仕事に数えない
  const h2 = homeOf();
  const b = runOf(h2);
  b.r.start({ auto: true }); await b.r.done();
  const c = runOf(h2, {}, { hang: true });
  c.r.start({ user: true, keep: true });
  await until(() => c.got.length === 1);
  assert.deepStrictEqual([rec(h2).consent, rec(h2).autoConsent], [true, true]);
  assert.strictEqual(c.r.userJob(), false);
  c.r.pause('quit'); await c.r.done();
  // 一時停止の後の［続きから取り込む］: 一時停止を消し、自動の印は残す
  const h3 = homeOf(); put(h3, { consent: true, autoConsent: true, userPaused: true });
  const d = runOf(h3, {}, { hang: true });
  d.r.start({ user: true, keep: true });
  await until(() => d.got.length === 1);
  assert.deepStrictEqual([rec(h3).userPaused, rec(h3).autoConsent], [false, true]);
  d.r.pause('quit'); await d.r.done();
  // 自動の印の無い（押して同意した）PC: keep でも今どおりボタンの仕事
  const h4 = homeOf(); put(h4, { consent: true });
  const e = runOf(h4, {}, { hang: true });
  e.r.start({ user: true, keep: true });
  assert.strictEqual(e.r.userJob(), true);
  e.r.pause('quit'); await e.r.done();
  // ［ローカル AI を使う］（keep なし）は今どおり autoConsent を消す
  const f = runOf(h2);
  f.r.start({ user: true }); await f.r.done();
  assert.strictEqual(rec(h2).autoConsent, false);
});

test('EA-1: installed.json の記録の形に autoConsent・declined（どちらも真のときだけ真）。写し（statusOf）にも出す', () => {
  const d = tmp(); const f = path.join(d, 'installed.json');
  assert.deepStrictEqual(I.readInstalled(f), { schema: 1, consent: false, userPaused: false, autoConsent: false, declined: false, items: {}, active: { whisper: null } });
  fs.writeFileSync(f, JSON.stringify({ schema: 1, consent: true, autoConsent: 'yes', declined: 1 }));
  assert.deepStrictEqual([I.readInstalled(f).autoConsent, I.readInstalled(f).declined], [false, false]);
  fs.writeFileSync(f, JSON.stringify({ schema: 1, consent: true, autoConsent: true, declined: true }));
  assert.deepStrictEqual([I.readInstalled(f).autoConsent, I.readInstalled(f).declined], [true, true]);
  const s = runOf({ supported: true, root: d }).r.status();
  assert.deepStrictEqual([s.consent, s.autoConsent, s.declined], [true, true, true]);
});

test('EA-1・AQEA-10: 係の写しの spaceBytes は、係が取り込む前に求める空き（spaceShort と同じ: 残り＋zip を開いた後＋ゆとり 1GB か残りの 5%）。取り込み済みなら 0', T, async () => {
  const home = homeOf();
  const s = runOf(home).r.status();
  const zipUnpacked = MANIFEST.items.reduce((a, it) => a + (it.kind === 'zip' ? it.files.reduce((b, f) => b + f.size, 0) : 0), 0);
  const total = MANIFEST.items.reduce((a, it) => a + it.size, 0);
  assert.strictEqual(s.spaceBytes, total + zipUnpacked + Math.max(1e9, total * 0.05));
  assert.strictEqual(I.spaceNeedBytes(MANIFEST.items, () => 0), s.spaceBytes, '係の計算と写しの数が違う');
  assert.ok(s.spaceBytes > 1.6e9 && s.spaceBytes < 1.8e9, String(s.spaceBytes));
  assert.strictEqual(I.spaceNeedBytes([], () => 0), 0);
  // 取り込み途中の分（held）は残りから引く
  const eng = MANIFEST.items.find((i) => i.id === 'whisper-model');
  assert.strictEqual(I.spaceNeedBytes([eng], () => 1000), eng.size - 1000 + Math.max(1e9, (eng.size - 1000) * 0.05));
});

// ---------------------------------------------------------------- 判断
test('EA-1・F332: offlineChosen — 自動の同意（autoConsent）は数えない（候補の組も、照らし終えるまで数えない）。自動の取り込みの途中も数えない。照らし終えた組（managedOk）・手の組・押した同意・ボタンの取り込みは今どおり', () => {
  const none = { manual: false, managedCand: false, managedOk: false, consent: false, autoConsent: false, fetching: false, autoFetch: false };
  const C = (o) => L.offlineChosen({ ...none, ...o });
  assert.strictEqual(C({}), false);
  // 今どおり（押した人）
  for (const k of ['manual', 'managedCand', 'managedOk', 'consent', 'fetching']) assert.strictEqual(C({ [k]: true }), true, `${k} だけ`);
  // 自動の同意・自動の取り込み: 「選んでいない」
  assert.strictEqual(C({ consent: true, autoConsent: true }), false, '自動の同意を数えた');
  assert.strictEqual(C({ consent: true, autoConsent: true, fetching: true, autoFetch: true }), false, '自動の取り込みの途中を数えた');
  assert.strictEqual(C({ consent: true, autoConsent: true, managedCand: true }), false, '照らす前の候補を数えた');
  // 照らし終えたら「選んだ」
  assert.strictEqual(C({ consent: true, autoConsent: true, managedCand: true, managedOk: true }), true);
  // 自動の同意の PC でも、手の組・ボタンの取り込みは「選んだ」
  assert.strictEqual(C({ consent: true, autoConsent: true, manual: true }), true);
  assert.strictEqual(C({ consent: true, autoConsent: true, fetching: true, autoFetch: false }), true);
  // 古い呼び手（autoConsent・autoFetch・managedOk が無い）は今と同じ答え
  for (const k of ['manual', 'managedCand', 'consent', 'fetching']) assert.strictEqual(L.offlineChosen({ [k]: true }), true, k);
  assert.strictEqual(L.offlineChosen({}), false);
});

// ---------------------------------------------------------------- main・preload（文で見る）
test('EA-1: main — 「選んだ」の判断に自動の同意・照らし終えた組・ボタンの取り込みかを渡す。起動で autoConsent を読み、状態の知らせで同意と断りを書き写す', () => {
  const m = code(read('src/main.js'));
  const ch = fnBody(m, 'function isOfflineChosen()', '\n}');
  assert.ok(ch.includes('autoConsent: offlineAuto'), ch);
  assert.ok(ch.includes('managedOk: Boolean(managed.whisper)'), ch);
  assert.ok(ch.includes('autoFetch: !engineFetchByUser()'), ch);
  assert.ok(m.includes('function engineFetchByUser() { return Boolean(engineFetch && engineFetch.userJob()); }'));
  assert.ok(m.includes('offlineAuto = Boolean(ENGINE_HOME.supported && installedRec.autoConsent === true && !installedRec.unreadable);'), '起動で autoConsent を読まない');
  const note = fnBody(m, 'function noteFetchFlags(s)', '\n}');
  assert.ok(note.includes('if (s.declined === true) { offlineConsent = false; offlineAuto = false; return; }'), note);
  assert.ok(note.includes('if (s.consent === true) offlineConsent = true;'), note);
  assert.ok(note.includes('offlineAuto = s.autoConsent === true;'), note);
  assert.ok(fnBody(m, 'function onEngineFetchState(s)', '\n}').includes('noteFetchFlags(s);'));
});

test('EA-1・F331: 起動のときの自動の開始は、係が自動で始めたと言ったとき（autoBegan）だけ、決めた文で1回知らせる。断る受け口 engine:fetch-decline と preload の名前', () => {
  const m = code(read('src/main.js'));
  const t = fnBody(m, 'setTimeout(() => {\n      ', '\n    }, ENGINE_FETCH_AUTO_MS);');
  assert.ok(t.includes('const s = getEngineFetch().start({ auto: true });'), t);
  assert.ok(t.includes('if (s && s.autoBegan === true) noticeMainWin(ENGINE_AUTO_NOTICE);'), t);
  assert.ok(m.includes(`const ENGINE_AUTO_NOTICE = '${EA_NOTICE}';`), '知らせの文が計画と違う');
  assert.strictEqual(m.split('noticeMainWin(ENGINE_AUTO_NOTICE)').length, 2, '知らせを出す所が1つでない');
  assert.ok(m.includes("ipcMain.handle('engine:fetch-decline', () => { const s = getEngineFetch().decline(); noteFetchFlags(s); return s; });"));
  // AQEA-7: 欄の続ける・試し直すボタンの印 keep を係へ渡す
  assert.ok(m.includes("ipcMain.handle('engine:fetch-start', (_e, o) => { const s = getEngineFetch().start({ all: Boolean(o && o.all), keep: Boolean(o && o.keep), user: true }); noteFetchFlags(s); return s; });"));
  // 係の包み（画面へ返す写しの見え方）に decline も入る
  assert.ok(fnBody(m, 'function getEngineFetch()', '\n}').includes('decline: () => fetchView(r.decline())'));
  assert.ok(read('src/preload.js').includes("engineFetchDecline: () => ipcRenderer.invoke('engine:fetch-decline'),"));
});

// ---------------------------------------------------------------- 画面
const FETCH = (o = {}) => ({ ok: true, supported: true, mode: { whisper: 'managed' }, state: 'missing', totalBytes: 583854933, doneBytes: 0,
  needBytes: 583854933, whisperBytes: 583854933, freeBytes: 120e9, whisperReady: false, runtime: null, askIt: false, report: '', consent: false,
  autoConsent: false, declined: false,
  items: MANIFEST.items.map((i) => ({ id: i.id, group: i.group, label: i.label, version: i.version, file: (i.dest || i.dir).split('/').pop(), url: i.url,
    host: new URL(i.url).hostname, sha256: i.sha256, size: i.size, done: 0, state: 'missing', license: i.license, place: '%LOCALAPPDATA%\\natsu\\engine\\…' })), error: null, ...o });
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const ENG = () => ({ ok: true, whisper: '', sum: '', chosen: false });
const open = (st, more = {}) => load(APP, { returns: { engineStatus: ENG, engineFetchStatus: () => st, accountStatus: () => ({ ok: true, signedIn: true, email: '', method: 'access', until: null, canStore: true, online: { up: true, why: 'ok' } }), ...more } });
const $ = (l, id) => l.document.getElementById(id);
const fmt = (e) => `${e.constructor.name}: ${e.message}`;

test('EA-1・F333: ［取り込まない］は、動いている・待っている・止めている・一時停止・失敗・取り込み済みでない間に出る。断った後・取り込み済み・新しい版・取り込めない PC・全部が手の組では出ない', T, async () => {
  const shown = [FETCH({ state: 'running', consent: true, autoConsent: true, current: 'whisper-engine' }), FETCH({ state: 'waiting', consent: true }),
    FETCH({ state: 'held', consent: true }), FETCH({ state: 'paused', consent: true, userPaused: true }),
    FETCH({ state: 'error', consent: true, error: { code: 'space', message: '空きが足りません' } }),
    FETCH({ state: 'missing' }), FETCH({ state: 'missing', consent: true }), FETCH({ state: 'partial', consent: true, doneBytes: 1e8 })];
  const hidden = [FETCH({ state: 'missing', declined: true }), FETCH({ state: 'ready', whisperReady: true, consent: true }),
    FETCH({ state: 'update', consent: true, updateBytes: 2e7, whisperReady: true }), FETCH({ state: 'unsupported', supported: false }),
    FETCH({ state: 'missing', mode: { whisper: 'manual' } })];
  for (const [list, want] of [[shown, false], [hidden, true]]) {
    for (const st of list) {
      const l = await open(st);
      await l.drain();
      const b = $(l, 'engineFetchDecline');
      assert.ok(b, '［取り込まない］のボタンが無い');
      assert.strictEqual(b.hidden, want, JSON.stringify([st.state, st.declined, st.mode]));
      assert.strictEqual(b.textContent, '取り込まない');
      assert.deepStrictEqual(l.errors.map(fmt), []);
    }
  }
});

test('EA-1・F333: ［取り込まない］を押すと engine:fetch-decline を1回呼び、返った写しで欄を描き直す（断った後は［ローカル AI を使う］の欄・［取り込まない］は隠れる）', T, async () => {
  const l = await open(FETCH({ state: 'running', consent: true, autoConsent: true, current: 'whisper-engine' }),
    { engineFetchDecline: () => FETCH({ state: 'missing', declined: true }) });
  await l.drain();
  const n = l.called('engineFetchDecline').length;
  $(l, 'engineFetchDecline').dispatchEvent({ type: 'click' });
  await l.drain();
  assert.strictEqual(l.called('engineFetchDecline').length, n + 1);
  assert.strictEqual($(l, 'engineFetchDecline').hidden, true);
  assert.strictEqual($(l, 'engineFetchBtn').textContent, 'ローカル AI を使う（約 0.6GB を取り込む）');
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// 0.22.0 Task G（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 6）で意図して変えた: カード「ローカル AI」と知らせの「PC の中の文字起こし」を「ローカル AI」に（ほかの字の直しも同じ Task G）
test('EA-1・AQEA-7: 欄の続ける・試し直すボタン（［もう一度］・［続きから取り込む］・［今すぐ試す］・［ローカル AI を取り込む］）は keep を付けて頼む。［ローカル AI を使う］は今どおり何も付けない', T, async () => {
  const cases = [
    [FETCH({ state: 'error', consent: true, autoConsent: true, error: { code: 'net', message: 'つながりません' } }), 'もう一度'],
    [FETCH({ state: 'paused', consent: true, autoConsent: true, userPaused: true }), '続きから取り込む'],
    [FETCH({ state: 'waiting', consent: true, autoConsent: true }), '今すぐ試す'],
    [FETCH({ state: 'missing', consent: true, autoConsent: true }), 'ローカル AI を取り込む'],
  ];
  for (const [st, label] of cases) {
    const l = await open(st);
    await l.drain();
    assert.strictEqual($(l, 'engineFetchBtn').textContent, label);
    $(l, 'engineFetchBtn').dispatchEvent({ type: 'click' });
    await l.drain();
    assert.deepStrictEqual(l.called('engineFetchStart').pop().args, [{ keep: true }], label);
    assert.deepStrictEqual(l.errors.map(fmt), []);
  }
  const o = await open(FETCH({ state: 'missing', declined: true }));
  await o.drain();
  $(o, 'engineFetchBtn').dispatchEvent({ type: 'click' });
  await o.drain();
  assert.deepStrictEqual(o.called('engineFetchStart').pop().args, [], '［ローカル AI を使う］に keep を付けた');
});

test('EA-1・AQEA-10: まだ押していない人の欄の「かかるもの: ディスクの空き」は写しの spaceBytes（無い古い写しは今どおり needBytes）。ボタンの数は取り込む大きさのまま', T, async () => {
  const l = await open(FETCH({ spaceBytes: 1.66e9, freeBytes: 20e9 }));
  await l.drain();
  const lines = $(l, 'engineFetchSummary').children.map((d) => d.textContent);
  assert.strictEqual(lines[1], 'かかるもの: ディスクの空き 約 1.7GB（今の空き 約 20.0GB）・取り込みの時間 10Mbps の回線で約 8 分。議事録の記録中は、Web 会議の回線を守るため取り込みを止めます。');
  assert.strictEqual($(l, 'engineFetchBtn').textContent, 'ローカル AI を使う（約 0.6GB を取り込む）');
  const o = await open(FETCH({ freeBytes: 20e9 }));
  await o.drain();
  assert.match($(o, 'engineFetchSummary').children[1].textContent, /^かかるもの: ディスクの空き 約 0\.6GB（/);
  assert.deepStrictEqual([...l.errors, ...o.errors].map(fmt), []);
});

// ---------------------------------------------------------------- 通し（main を偽の Electron で動かす）
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const ENV = { ...process.env, NATSU_TEST_STT_SLEEP_SCALE: '0.01', NATSU_TEST_ONLINE_MEMO_SCALE: '0.001' };
const run = (args) => new Promise((resolve, reject) => {
  execScene(process.execPath, [RUN, ...args], { env: ENV, maxBuffer: 1 << 24, timeout: 20000 },
    (err, stdout, stderr) => {
      if (err) { reject(new Error(`mainrun ${args.join(' ')} が失敗: ${err.message}\n${stderr}`)); return; }
      resolve(JSON.parse(stdout.trim().split('\n').pop()));
    });
});
const textOf = (n) => (typeof n === 'string' ? n : (n && typeof n.text === 'string' ? n.text : ''));
const ST = { timeout: sceneTimeout(20000) };

test('EA-1・F331・F332（通し）: 何も取り込んでいない PC は、起動のときの自動の開始で取り込みを始め、知らせは1回（2回目の起動の開始では出さない）。取り込みの途中にオフラインで会議を始めても断らずに始め、音声を残す', ST, async () => {
  const o = await run(['text', '--relay=text', '--offline', '--no-engine=fetchable', '--auto-fetch', '--segs=1']);
  const dump = JSON.stringify({ start: o.start, notices: o.notices, autoFetch: o.autoFetch, engineLog: o.engineLog });
  assert.deepStrictEqual([o.autoFetch.installed.consent, o.autoFetch.installed.autoConsent], [true, true], dump);
  assert.strictEqual(o.autoFetch.status.state, 'running', dump);
  assert.strictEqual(o.notices.map(textOf).filter((t) => t === EA_NOTICE).length, 1, dump);
  assert.strictEqual(o.start.ok, true, dump);
  assert.ok(!o.notices.map(textOf).some((t) => t.includes('未設定')), dump);
  assert.ok(o.files.some((f) => /^data\/segbuf\/[^/]+\/\d+\.wav$/.test(f)), '音声を残していない');
  assert.deepStrictEqual(o.spawns, [], '手元のエンジンを起こした');
});

test('EA-1・F332（通し）: 前の起動で自動で始めた（consent・autoConsent が真で組の無い）PC は、起動で「選んでいない」と読み、オフラインでも会議を断らずに始めて音声を残す', ST, async () => {
  const o = await run(['text', '--relay=text', '--offline', '--no-engine=fetchable', '--fetch-auto-consent', '--segs=1']);
  const dump = JSON.stringify({ start: o.start, notices: o.notices, engineLog: o.engineLog });
  assert.strictEqual(o.start.ok, true, dump);
  assert.strictEqual(o.engineLog.filter((l) => l === '起動: オフラインの準備 選んでいない').length, 1, dump);
  assert.ok(o.files.some((f) => /^data\/segbuf\/[^/]+\/\d+\.wav$/.test(f)), '音声を残していない');
});

test('EA-1・F335（通し）: 押して同意した PC（--fetch-consent）は、起動のときの自動の開始で知らせず、オフラインでは今どおり「未設定」で始めない', ST, async () => {
  const o = await run(['text', '--relay=text', '--offline', '--no-engine=fetchable', '--fetch-consent', '--auto-fetch', '--segs=1']);
  const dump = JSON.stringify({ start: o.start, notices: o.notices, autoFetch: o.autoFetch });
  assert.deepStrictEqual([o.autoFetch.installed.consent, o.autoFetch.installed.autoConsent], [true, false], dump);
  assert.strictEqual(o.notices.map(textOf).filter((t) => t === EA_NOTICE).length, 0, dump);
  assert.strictEqual(o.start.ok, false, dump);
});
