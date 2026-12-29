/*
 * stage223.qos.test.js — 0.22.3 Task Q（計画 docs/plans/2026-12-13-0.22.3.md の決めたこと 14・15・AQ2213-5・AQ2213-11〜AQ2213-14・「Task Q のテスト」）
 * DG-9 台本の字（pasterScript(o) の qos・qos-prep の枝と KoeQos）・DG-9b parsePasterLine と命令の字・DG-10 設定（engineNoThrottle）・
 * DG-M11 main の場面（--win32 --paster-answers。偽の常駐の PowerShell は命令の番号を付けて答える）・DG-S3 設定の画面・electron-smoke の 24 の判定。
 * 見本の名前・場所は作った物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/mainlib');
const S = require('../src/settings');
const { execScene, sceneTimeout } = require('./helpers/scene-slots');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const RUN = path.join(__dirname, 'helpers', 'mainrun.js');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
const SCENE = { timeout: sceneTimeout(60000) };
const T = { timeout: 15000 };
const fmt = (e) => `${e.constructor.name}: ${e.message}`;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------------------------------------------------------------- DG-9 台本の字
test('DG-9: 引数の無い pasterScript() は今の字のまま。qos の枝は copyh（と cpu）の後ろで、設定が切の台本には qos・KoeQos・kernel32・SetProcessInformation・OpenProcess の字が無い', () => {
  const base = L.pasterScript();
  assert.strictEqual(L.pasterScript({}), base);
  assert.strictEqual(L.pasterScript({ cpu: false, qos: false }), base);
  const head = base.slice(0, -2);
  const off = L.pasterScript({ cpu: true, qos: false });
  const on = L.pasterScript({ cpu: true, qos: true });
  const qosOnly = L.pasterScript({ qos: true });
  for (const t of [off, on, qosOnly]) { assert.ok(t.startsWith(head), '今の命令の字が変わった'); assert.ok(t.endsWith(' } }')); }
  for (const w of ['qos', 'KoeQos', 'kernel32', 'SetProcessInformation', 'OpenProcess']) { assert.ok(!off.includes(w), `切の台本に ${w}`); assert.ok(!base.includes(w), `今の台本に ${w}`); }
  assert.ok(on.includes(" elseif($l.StartsWith('cpu ')){") && on.indexOf("StartsWith('cpu ')") < on.indexOf("StartsWith('qos')"), 'cpu の枝の後ろに qos の枝が無い');
  assert.ok(!qosOnly.includes("StartsWith('cpu ')") && qosOnly.includes("StartsWith('qos')"));
  // 二重引用符と改行が無い（-Command の引数）・switch を使わない（PS5.1）
  for (const t of [off, on]) { assert.ok(!/["\r\n]/.test(t), '二重引用符か改行がある'); assert.ok(!/\bswitch\b/.test(t)); }
  // 頭の Add-Type の数は今と同じで、-ErrorAction Stop の Add-Type は qos の枝の中だけ
  const branch = on.slice(on.indexOf(" elseif($l.StartsWith('qos')){"));
  assert.strictEqual(on.split('Add-Type').length - 1, base.split('Add-Type').length - 1 + 1);
  assert.strictEqual(branch.split('Add-Type -TypeDefinition').length - 1, 1);
  assert.ok(branch.includes('-ErrorAction Stop') && !on.slice(0, on.indexOf(branch)).includes('-ErrorAction Stop'));
});

test('DG-9: KoeQos は Apply(int pid) の static の関数1つ。OpenProcess は 0x0200 だけ・SetProcessInformation に 4・Version 1・ControlMask 1・StateMask 0・12・finally で CloseHandle・GetLastWin32Error', () => {
  const on = L.pasterScript({ cpu: true, qos: true });
  const cs = on.slice(on.indexOf('using System;', on.indexOf('KoeFg') + 10));
  assert.ok(/public static class KoeQos \{/.test(cs));
  assert.strictEqual((cs.match(/public static int /g) || []).length, 1);
  assert.ok(cs.includes('public static int Apply(int pid)'));
  assert.ok(cs.includes('OpenProcess(0x0200, false, pid)') && !/0x1F0FFF|0x001F0FFF|PROCESS_ALL_ACCESS/.test(cs), 'OpenProcess の手が 0x0200 だけでない');
  assert.ok(cs.includes('s.Version = 1; s.ControlMask = 1; s.StateMask = 0;'), '印が HighQoS（ControlMask 1・StateMask 0）でない');
  assert.ok(cs.includes('SetProcessInformation(h, 4, ref s, 12)'));
  assert.ok(/finally \{ CloseHandle\(h\); \}/.test(cs), 'finally で CloseHandle していない');
  assert.strictEqual((cs.match(/SetLastError = true/g) || []).length, 3);
  assert.ok(cs.includes('Marshal.GetLastWin32Error()'));
  assert.ok(/public uint Version; public uint ControlMask; public uint StateMask;/.test(cs), '形が ULONG 3 つ（12 バイト）でない');
  // 型は KoeFg と同じく $q で二重引用符を作る
  assert.ok(on.includes("[DllImport('+$q+'kernel32.dll'+$q+', SetLastError = true)]"));
});

test('DG-9: qos の枝は LanguageMode を照らし（clm）・型を作れなければ type・プロセスが無ければ gone・名前が違えば name・Apply の答え 0 なら ok、ほかは err-<数>・投げたら x。qos-prep は ready。答えはどれも命令の番号つき', () => {
  const on = L.pasterScript({ cpu: true, qos: true });
  const br = on.slice(on.indexOf(" elseif($l.StartsWith('qos')){"));
  for (const k of ["$ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage'){ $o='clm' }", "catch { $o='type' }", "if($a[0] -eq 'qos-prep'){ $o='ready' }",
    '[System.Diagnostics.Process]::GetProcessById([int]$a[2])', "if($null -eq $p){ $o='gone' }", "$p.ProcessName -ne [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($a[3]))){ $o='name' }",
    "$r=[KoeQos]::Apply([int]$a[2]); if($r -eq 0){ $o='ok' } else { $o='err-'+$r }", "} catch { $o='x' }; [Console]::Out.WriteLine('qos '+$a[1]+' '+$o) }"]) {
    assert.ok(br.includes(k), k);
  }
  // 答えの字（qos <番号> <符号>・cpu <番号> <数>|x）のほかを書かない
  const outs = [...on.matchAll(/\[Console\]::Out\.WriteLine\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(outs.includes("'qos '+$a[1]+' '+$o") && outs.includes("'cpu '+$a[0]+' '+$o"), JSON.stringify(outs));
});

test('DG-9・裁定 DG-R37: 足した cpu・qos の枝は、今の命令（fg・paste・copy・copyh）が使う変数（$t・$d・$z・$h・$q・$l）に書かず、copy・copyh の枝の字はどの台本でも同じで先に来る', () => {
  const base = L.pasterScript();
  const on = L.pasterScript({ cpu: true, qos: true });
  const added = on.slice(base.length - 2, -2);
  assert.ok(added.startsWith(" elseif($l.StartsWith('cpu ')){"), added.slice(0, 40));
  for (const v of ['$t', '$d', '$z', '$h', '$q', '$l']) assert.ok(!new RegExp(`\\${v}\\s*=(?!=)`).test(added), `足した枝が ${v} に書く`);
  for (const t of [L.pasterScript({ cpu: true }), L.pasterScript({ qos: true }), on]) {
    for (const k of [" elseif($l.StartsWith('copy ')){", " elseif($l.StartsWith('copyh ')){"]) assert.strictEqual(t.indexOf(k), base.indexOf(k), k);
  }
});

// ---------------------------------------------------------------- DG-9b 答えの読みと命令の字
test('DG-9b: parsePasterLine は番号つきの qos の答えを読み（形の違う符号は x）、番号の無い答えは読まない。cpu と今の答えの読みは変わらない', () => {
  const P = L.parsePasterLine;
  assert.deepStrictEqual(P('qos 7 ok'), { kind: 'qos', id: 7, code: 'ok' });
  assert.deepStrictEqual(P('qos 7 ready\r'), { kind: 'qos', id: 7, code: 'ready' });
  assert.deepStrictEqual(P('qos 7 err-5'), { kind: 'qos', id: 7, code: 'err-5' });
  for (const c of ['clm', 'type', 'gone', 'name', 'x']) assert.deepStrictEqual(P(`qos 9 ${c}`), { kind: 'qos', id: 9, code: c });
  assert.deepStrictEqual(P('qos 7 zzz'), { kind: 'qos', id: 7, code: 'x' });
  assert.deepStrictEqual(P('qos 7 err-'), { kind: 'qos', id: 7, code: 'x' });
  assert.strictEqual(P('qos ok'), null);
  assert.strictEqual(P('qos 12345678901 ok'), null);
  assert.deepStrictEqual(P('cpu 8 1234'), { kind: 'cpu', id: 8, ms: 1234 });
  assert.deepStrictEqual(P('cpu 8 x'), { kind: 'cpu', id: 8, ms: null });
  assert.strictEqual(P('cpu 8 -1'), null);
  assert.deepStrictEqual(P('ok'), { kind: 'ok' });
  assert.deepStrictEqual(P('123'), { kind: 'hwnd', value: '123' });
  assert.strictEqual(P('x'), null);
});

test('DG-9b: qosCommand・qosPrepCommand は整数でない番号・空の名前で null。名前は場所を外し .exe を外した最後の名前の base64', () => {
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  assert.strictEqual(L.qosCommand(3, 4120, 'whisper-server.exe'), `qos 3 4120 ${b64('whisper-server')}`);
  assert.strictEqual(L.qosCommand(3, 4120, 'C:\\Users\\TaroYamada\\AppData\\Local\\natsu\\engine\\whisper-server.EXE'), `qos 3 4120 ${b64('whisper-server')}`);
  assert.strictEqual(L.qosCommand(3, 4120, '/opt/x/whisper-server'), `qos 3 4120 ${b64('whisper-server')}`);
  assert.ok(!L.qosCommand(3, 4120, 'C:\\Users\\TaroYamada\\w.exe').includes(b64('TaroYamada')));
  for (const [id, pid, name] of [[0, 1, 'a'], [1.5, 1, 'a'], ['1', 1, 'a'], [1, 0, 'a'], [1, 2, ''], [1, 2, '.exe'], [1, 2, 'C:\\x\\'], [1, 2, null]]) {
    assert.strictEqual(L.qosCommand(id, pid, name), null, JSON.stringify([id, pid, name]));
  }
  assert.strictEqual(L.qosPrepCommand(4), 'qos-prep 4');
  for (const id of [0, -1, 1.2, '4', null]) assert.strictEqual(L.qosPrepCommand(id), null);
});

// ---------------------------------------------------------------- DG-10 設定
test('DG-10: engineNoThrottle は 36 のキーの1つ・既定は入・無いキーは黙って入・false は切・"false" は入のまま falseLike・保存の許可の一覧に入る', () => {
  assert.strictEqual(S.SETTING_KEYS.length, 36);   // D239 で useSystemAudio を外した（36 → 35）。初めからオン（計画 docs/plans/2026-12-24-hc-default-on.md）で hcTold を足した（35 → 36）。ハラスメントチェック（計画 docs/plans/2026-12-22-harassment-check-plan.md の「意図して変えるテスト」）で意図して変えた: hcOn を足した（34 → 35）
  assert.ok(S.SETTING_KEYS.includes('engineNoThrottle'));
  assert.deepStrictEqual(S.SETTING_RULES.engineNoThrottle, { label: '文字起こしを省エネで遅くしない', kind: 'bool', notFalse: true });
  const D = S.defaultSettings(8);
  assert.strictEqual(D.engineNoThrottle, true);
  const none = S.readSettings({ language: 'ja' }, D);
  assert.strictEqual(none.settings.engineNoThrottle, true);
  assert.deepStrictEqual([none.repaired, none.falseLike], [[], []], '無いキーを直した印にした');
  assert.strictEqual(S.readSettings({ engineNoThrottle: false }, D).settings.engineNoThrottle, false);
  const str = S.readSettings({ engineNoThrottle: 'false' }, D);
  assert.strictEqual(str.settings.engineNoThrottle, true);
  assert.ok((str.falseLike || []).some((f) => f.key === 'engineNoThrottle'), JSON.stringify(str.falseLike));
  assert.deepStrictEqual(S.pickSavable({ engineNoThrottle: false, accountEmailX: 1 }), { engineNoThrottle: false });
  // 記録中に前の値に留めるエンジンのキー（main）にも、画面で止める欄（ENGINE_KEYS）にも、起こし直しの印（engineSignature）にも入れない（次のエンジンの起動から効く）
  assert.ok(!L.ENGINE_SETTING_KEYS.includes('engineNoThrottle'));
  const sig = MAIN.slice(MAIN.indexOf('function engineSignature('), MAIN.indexOf('\n}\n', MAIN.indexOf('function engineSignature(')));
  assert.ok(sig.length > 20 && !sig.includes('engineNoThrottle'), sig);
  const app = fs.readFileSync(APP, 'utf8');
  const keys = app.slice(app.indexOf('const ENGINE_KEYS = ['), app.indexOf('];', app.indexOf('const ENGINE_KEYS = [')));
  assert.ok(keys.length > 20 && !keys.includes('engineNoThrottle'), keys);
});

// ---------------------------------------------------------------- DG-M11 main の場面（--win32 --paster-answers）
function scene(name, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R2）で意図して変えた: 状態の字は［バグを報告する］で送った報告から読む（helpers/diag-scenes.js の statusCopy）ので、
    // 本物の中継のコードと偽の GitHub（--relay=text --report）で起こす（ログインは押す前だけ。起動と会議はログインしていない形のまま）
    execScene(process.execPath, [RUN, 'text', '--relay=text', '--report', ...args, `--json-scene=${name}`],
      { env: { ...process.env, ...env }, timeout: 55000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) { reject(new Error(`場面 ${name} が失敗: ${err.message}\n${stderr}`)); return; }
        const last = stdout.trim().split('\n').pop();
        try { resolve(JSON.parse(last)); } catch (e) { reject(new Error(`場面 ${name} の出力を読めない: ${last.slice(0, 400)}\n${stderr}`)); }
      });
  });
}
const memo = {};
const once = (k, f) => (memo[k] || (memo[k] = f()));
const W = (answers, extra = []) => ['--win32', `--paster-answers=${answers}`, ...extra];
const Q = {
  ok: () => once('ok', () => scene('dg-qos', W('prep:none,qos:ok'))),
  clm: () => once('clm', () => scene('dg-qos', W('qos:clm'))),
  err: () => once('err', () => scene('dg-qos', W('qos:err-5'))),
  die: () => once('die', () => scene('dg-qos', W('qos:die'))),
  hold: () => once('hold', () => scene('dg-qos-hold', W('qos:hold'), { NATSU_TEST_READY_SCALE: '0.3' })),
  off: () => once('off', () => scene('dg-qos-off', W('qos:ok,qos:ok'))),
  live: () => once('live', () => scene('dg-qos-live', W('qos:ok,qos:ok'))),
  reload: () => once('reload', () => scene('dg-qos-reload', W('qos:ok'))),
  later: () => once('later', () => scene('dg-qos-later', W('cpu:none,cpu:none,qos:ok'))),
  late: () => once('late', () => scene('dg-qos-late', W('qos:hold,qos:hold'))),
  stale: () => once('stale', () => scene('dg-qos-stale', W('qos:hold,qos:hold,qos:hold,qos:hold'), { NATSU_TEST_READY_SCALE: '0.5' })),
  backoff: () => once('backoff', () => scene('dg-qos-backoff', ['--win32', '--paster-answers=qos:ok', '--paster-quick-exit'])),
  plain: () => once('plain', () => scene('dg-qos', ['--not-win32'])),
};
const QOS = '文字起こしエンジン: 省エネの絞りから外す → ';
const qosOf = (log) => log.filter((l) => l.startsWith(QOS)).map((l) => l.slice(QOS.length));
const engLine = (status) => String(status || '').split('\n')[7] || '';
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

test('DG-M11 (1)(4)(9): 起こすたびに setPriority の後に qos <番号> <pid> <名前の base64> を1回（手のパスでも）。常駐の PowerShell を起こした直後に qos-prep。答えは番号で受け（qos-prep が答えなくても qos の答えを取り違えない）、1行「→ ok」と［状態をコピー］の「外した」', SCENE, async () => {
  const r = await Q.ok();
  assert.deepStrictEqual(qosOf(r.before), [], '最初の起動（Windows と読ませる前）で qos の行を書いた');
  assert.deepStrictEqual([r.platformAtStart, r.platformAtAct], ['linux', 'win32'], '最初のエンジンを Windows と読ませる前に起こしていない（裁定 DG-R36）');
  assert.deepStrictEqual(qosOf(r.log), ['ok'], JSON.stringify(r.log.slice(-20), null, 1));
  const lines = r.paster.filter((l) => /^qos/.test(l));
  assert.strictEqual(lines.length, 2, JSON.stringify(r.paster));
  const prep = /^qos-prep (\d+)\n$/.exec(lines[0]);
  const qos = /^qos (\d+) (\d+) (\S+)\n$/.exec(lines[1]);
  assert.ok(prep && qos && Number(qos[1]) > Number(prep[1]), JSON.stringify(lines));
  const kid = r.kids[r.kids.length - 1];
  assert.strictEqual(Number(qos[2]), kid.pid, 'qos の pid が今のエンジンでない');
  assert.strictEqual(qos[3], b64(path.basename(r.exe).replace(/\.exe$/i, '')), '名前が exe の名前でない');
  assert.ok(!Buffer.from(qos[3], 'base64').toString('utf8').includes(path.sep), '場所を送った');
  // setPriority の後（コードの並び）・答えを待たずに engineChanged へ
  const se = MAIN.slice(MAIN.indexOf('function startEngine('), MAIN.indexOf('\nfunction stopEngine('));
  assert.ok(se.indexOf('os.setPriority(p.pid') < se.indexOf('engineQos(eng, p);') && se.indexOf('engineQos(eng, p);') < se.indexOf('engineChanged();\n    // 以下のハンドラ'), '順が setPriority → qos → engineChanged でない');
  assert.ok(!/await\s+engineQos|engineQos\([^)]*\)\.then/.test(se), '印の答えを待つ');
  assert.match(engLine(r.status), /・省エネの絞り 外した）/, r.status);
  assert.ok(r.spawns.length === 1 && r.spawns[0].includes('KoeQos'), '常駐の PowerShell を qos のある台本で起こしていない');
});

test('DG-M11 (2): 答え clm・err-5・答えずに終わる（no-ps）で、それぞれ1行と［状態をコピー］の「外せなかった（符号）」', SCENE, async () => {
  const [c, e, d] = await Promise.all([Q.clm(), Q.err(), Q.die()]);
  assert.deepStrictEqual(qosOf(c.log), ['clm']);
  assert.deepStrictEqual(qosOf(e.log), ['err-5']);
  assert.deepStrictEqual(qosOf(d.log), ['no-ps']);
  assert.match(engLine(c.status), /省エネの絞り 外せなかった（clm）/);
  assert.match(engLine(e.status), /省エネの絞り 外せなかった（err-5）/);
  assert.match(engLine(d.status), /省エネの絞り 外せなかった（no-ps）/);
});

test('DG-M11 (2)・RF2213-3: 答えが来なくても準備と区間は待たない（準備の行が 10 秒の「→ timeout」より先）。時間切れは1行で、［状態をコピー］は「外せなかった（timeout）」', SCENE, async () => {
  const r = await Q.hold();
  const ready = r.log.map((l, i) => (l.startsWith('文字起こしエンジン: 準備ができました') ? i : -1)).filter((i) => i >= 0);
  const to = r.log.indexOf(`${QOS}timeout`);
  assert.ok(ready.length >= 2 && to > 0 && ready[1] < to, `準備の行 ${ready}・時間切れ ${to}\n${JSON.stringify(r.log.slice(-20), null, 1)}`);
  assert.ok(r.testOk, '［ローカル AI で試す］が印の答えを待って失敗した');
  assert.deepStrictEqual(qosOf(r.log), ['timeout']);
  assert.match(engLine(r.status), /省エネの絞り 外せなかった（timeout）/);
});

test('DG-M11 (3): 設定を切って起動した: qos も qos-prep も送らず「→ off（設定）」。常駐の PowerShell の台本に KoeQos が無い。［状態をコピー］は「外していない（設定で切った）」', SCENE, async () => {
  const r = await Q.off();
  assert.deepStrictEqual(qosOf(r.log), ['off（設定）']);
  assert.deepStrictEqual(r.paster.filter((l) => /^qos/.test(l)), []);
  assert.ok(r.spawns.length >= 1 && r.spawns.every((s) => !s.includes('KoeQos') && !s.includes('kernel32')), '切の台本に KoeQos がある');
  assert.match(engLine(r.status), /省エネの絞り 外していない（設定で切った）/);
});

test('DG-M11 (11)・AQ2213-13: 会議の間でも、設定を変えても動いているエンジンには何も送らない。入 → 切は次に起こしたとき「→ off（設定）」', SCENE, async () => {
  const r = await Q.live();
  assert.deepStrictEqual(r.qosAfterSave, ['ok'], '設定を変えたときに行を書いた');
  assert.strictEqual(r.qosSentAfterSave, r.qosSentBeforeSave, '設定を変えたときに動いているエンジンへ qos を送った');
  assert.deepStrictEqual(qosOf(r.log), ['ok', 'off（設定）']);
});

test('DG-M11 (11)・K8: 切で起動して入にした: 動いているエンジンには送らず、次に起こすときに常駐の PowerShell を qos のある台本で起こし直して qos-prep と qos を送る。古いプロセスが終わっても新しい待ちは no-ps にならない', SCENE, async () => {
  const r = await Q.reload();
  assert.strictEqual(r.spawns.length, 2, JSON.stringify(r.spawns.map((s) => s.length)));
  assert.ok(!r.spawns[0].includes('KoeQos') && r.spawns[1].includes('KoeQos'), '2つ目を qos のある台本で起こしていない');
  assert.deepStrictEqual(r.qosSentAfterSave, [], '入にしたときに動いているエンジンへ送った');
  assert.deepStrictEqual(qosOf(r.log), ['off（設定）', 'ok'], JSON.stringify(r.log.slice(-20), null, 1));
  const q = r.paster.filter((l) => /^qos/.test(l));
  assert.ok(q.length === 2 && /^qos-prep \d+\n$/.test(q[0]) && /^qos \d+ \d+ \S+\n$/.test(q[1]), JSON.stringify(q));
  assert.match(engLine(r.status), /省エネの絞り 外した）/);
});

test('DG-M11 (11): 切 → 入の後、古い常駐の PowerShell に答えを待つ人が居れば起こし直さず「→ later（次のエンジンの起動から）」', SCENE, async () => {
  const r = await Q.later();
  assert.ok(qosOf(r.log).includes('later（次のエンジンの起動から）'), JSON.stringify(r.log.slice(-30), null, 1));
  assert.strictEqual(r.spawns.length, 1, '待つ人が居るのに起こし直した');
});

test('DG-M11 (10)・点検 M3: 10 秒で「→ timeout」、その後 60 秒の内の答えは2行目「→ ok（遅れて 23 秒）」と［状態をコピー］を直す。61 秒より後の答えは捨てる（行も無い）', SCENE, async () => {
  const r = await Q.late();
  assert.deepStrictEqual(qosOf(r.log), ['timeout', 'ok（遅れて 23 秒）', 'timeout'], JSON.stringify(r.log.slice(-20), null, 1));
  assert.match(engLine(r.statusAfterLate), /省エネの絞り 外した）/, r.statusAfterLate);
  assert.match(engLine(r.status), /省エネの絞り 外せなかった（timeout）/, r.status);
  assert.ok(r.released2, '2つ目の答えを返せなかった（場面の誤り）');
});

test('DG-M11 (5)・RF2213-4: 古いプロセスの答え（間に合った答えも遅れた答えも）は行に書くが、［状態をコピー］は今のプロセスの値のまま', SCENE, async () => {
  const r = await Q.stale();
  assert.ok(qosOf(r.log).includes('err-5'), JSON.stringify(r.log.slice(-30), null, 1));
  assert.ok(qosOf(r.log).some((l) => /^err-7（遅れて \d+ 秒）$/.test(l)), JSON.stringify(r.log.slice(-30), null, 1));
  assert.match(engLine(r.status1), /省エネの絞り 外した）/, r.status1);
  assert.match(engLine(r.status2), /省エネの絞り 外した）/, r.status2);
});

test('DG-M11 (12)・点検 M2: 起こしてすぐ終わる常駐の PowerShell は 3 回の後 10 分起こさず（qos は no-ps・記録に1行）、10 分の後にもう1回だけ起こす', SCENE, async () => {
  const r = await Q.backoff();
  assert.strictEqual(r.spawnsAfter4, 3, '3 回の後も起こした');
  assert.ok(qosOf(r.log).includes('no-ps'), JSON.stringify(r.log.slice(-20), null, 1));
  assert.strictEqual(r.notesAfter4, 1);
  assert.strictEqual(r.spawnsAfterWait, 4, '10 分の後にもう1回起こさない');
  assert.strictEqual(r.spawnsEnd, 4, '10 分の後の1回がまたすぐ終わったのに起こした');
  assert.ok(r.copies.every((x) => x === true), '［コピー］が Electron で書けていない');
});

test('DG-M11 (7): Windows でなければ常駐の PowerShell に送らず、省エネの行を書かない。［状態をコピー］は「この起動ではまだ」', SCENE, async () => {
  const r = await Q.plain();
  assert.strictEqual(r.platformAtAct, 'linux', 'Windows でない場面になっていない（裁定 DG-R36）');
  assert.deepStrictEqual(qosOf(r.log), []);
  assert.deepStrictEqual(r.spawns, []);
  assert.match(engLine(r.status), /省エネの絞り この起動ではまだ）/);
});

// ---------------------------------------------------------------- DG-S3 設定の画面
const $ = (l, id) => l.document.getElementById(id);
const saves = (l) => l.called('saveSettings').map((c) => c.args[0]);
const open = (settings = {}, version = { version: '0.22.3', repo: 'x/y', build: '' }) => load(APP, { preloadSrc: PRELOAD,
  returns: { pagesSearch: () => [], uiState: () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' } }), getSettings: () => ({ autoLaunch: false, ...settings }), appVersion: () => version } });
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
test('DG-S3: ［詳細設定］の終わりに見出し「電池と省エネ」と1行。ⓘ の中に「電池の減りが早くなることがあります」「次にエンジンが起きたときから効きます」。既定は入、切って保存すると engineNoThrottle: false', T, async () => {
  const l = await open({});
  await l.drain();
  const adv = $(l, 'engineAdv');
  const kids = adv.children;
  const row = $(l, 'engineNoThrottleRow');
  const head = $(l, 'engineNoThrottleHead');
  assert.ok(row && head && row.parentNode === adv && head.parentNode === adv);
  assert.strictEqual(kids.indexOf(head), kids.length - 2);
  assert.strictEqual(kids.indexOf(row), kids.length - 1);
  assert.strictEqual(norm(head.textContent), '電池と省エネ');
  assert.ok(row.classList.contains('checkrow') && row.querySelector('input').id === 'engineNoThrottle');
  const text = norm(row.textContent);
  assert.ok(text.startsWith('文字起こしを省エネで遅くしない'), text);
  for (const s of ['電池の減りが早くなることがあります', '次にエンジンが起きたときから効きます', '会議のアプリが重いときは切ってください', '省エネ']) assert.ok(text.includes(s), s);
  // 計画 docs/plans/2026-12-27-settings-info-all.md（持ち主の答え SA-1）で意図して変えた: 説明も注意も ⓘ の中。注意は吹き出しの頭
  assert.strictEqual(row.querySelectorAll('.d, .warn').length, 0);
  assert.ok(norm(row.querySelector('.setpop-head').textContent).startsWith('※ 電池の減りが早くなることがあります。'));
  assert.strictEqual($(l, 'engineNoThrottle').checked, true, '既定で入でない');
  assert.ok(!row.hidden && !head.hidden);
  $(l, 'engineNoThrottle').checked = false;
  $(l, 'tabSettings').dispatchEvent({ type: 'change' });
  await l.drain();
  assert.strictEqual(saves(l).pop().engineNoThrottle, false);
  const off = await open({ engineNoThrottle: false });
  await off.drain();
  assert.strictEqual($(off, 'engineNoThrottle').checked, false);
  assert.deepStrictEqual([...l.errors, ...off.errors].map(fmt), []);
});

test('DG-S3・点検 L6: app:version の答えが win: false なら行と見出しを隠す。win: true と win の無い答えでは出す。main の app:version に win を足した', T, async () => {
  for (const [v, hidden] of [[{ version: '0.22.3', win: false }, true], [{ version: '0.22.3', win: true }, false], [{ version: '0.22.3' }, false]]) {
    const l = await open({}, v);
    await l.drain();
    assert.strictEqual(Boolean($(l, 'engineNoThrottleRow').hidden), hidden, JSON.stringify(v));
    assert.strictEqual(Boolean($(l, 'engineNoThrottleHead').hidden), hidden, JSON.stringify(v));
    assert.deepStrictEqual(l.errors.map(fmt), []);
  }
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R3）で意図して変えた: 答えに最後に送った報告の行（reportLast）を足した
  // 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.md）で意図して変えた: 答えに注意書きの全文（notice）を足した
  assert.ok(MAIN.includes("ipcMain.handle('app:version', () => ({ version: app.getVersion(), repo: updater.REPO, build: BUILD_MARK, win: process.platform === 'win32', reportLast: reportLastNow(), notice: APP_NOTICE }));"));
});

test('DG-S3・AQ2213-11: 設定の検索で「省エネ」と「電池」が［詳細設定］の行に当たる（今の検索の仕組みのまま）', T, async () => {
  const l = await open({});
  await l.drain();
  $(l, 'tabBtnSettings').dispatchEvent({ type: 'click' });
  await l.drain();
  const visible = (el) => { for (let n = el; n && n.tagName && !n.tagName.startsWith('#'); n = n.parentNode) { if (n.id === 'settingsModal') return true; if (n.hidden || n.classList.contains('set-miss')) return false; } return true; };
  for (const q of ['省エネ', '電池']) {
    const b = $(l, 'setSearch');
    b.value = q;
    b.dispatchEvent({ type: 'input', target: b });
    await l.drain();
    const rows = l.byId.get('tabSettings').querySelectorAll('[data-row]').filter(visible).map((r) => r.dataset.row);
    assert.ok(rows.includes('詳細設定'), `${q}: ${rows}`);
  }
  assert.deepStrictEqual(l.errors.map(fmt), []);
});

// ---------------------------------------------------------------- electron-smoke の 24（Windows だけ。判定は純粋な qosResults）
test('electron-smoke の 24: qosResults はヘッダーの値・qos-prep・印・読み返し・gone・name・cpu・切の台本がそろったときだけ OK。誤り 87 は「読み返せない」で OK。Windows のほかは OK', { timeout: 5000 }, () => {
  const E = require('../tools/electron-smoke/main.js');
  const good = {
    header: { version: '10.0.26100.0', cls: 4, ver: 1, speed: 1, set: 0x200, query: 0x1000 },
    prep: 'qos 1 ready', apply: 'qos 2 ok', read: { err: 0, control: 1, state: 0 }, gone: 'qos 3 gone', name: 'qos 4 name', cpu: 'cpu 5 1234',
    off: { answer: null, read: { err: 0, control: 0, state: 0 } }, copyh: { ok: true, ms: 120, got: '' },
    copyhOff: { ok: true, ms: 110, got: '' }, copyhBase: { ok: true, ms: 100, got: '' },
  };
  assert.deepStrictEqual(E.qosResults(good, 'win32').map((r) => [r.n, r.ok]), [[24, true]]);
  assert.strictEqual(E.qosResults({ ...good, read: { err: 87 } }, 'win32')[0].ok, true);
  assert.match(E.qosResults({ ...good, read: { err: 87 } }, 'win32')[0].note, /読み返せない/);
  assert.strictEqual(E.qosResults({ ...good, header: null }, 'win32')[0].ok, true);   // ヘッダーが無ければ「読めない」で OK（DG-9 の字の照らしが残る）
  assert.match(E.qosResults({ ...good, header: null }, 'win32')[0].note, /ヘッダー 読めない/);
  const bads = [
    { header: { ...good.header, cls: 5 } }, { header: { ...good.header, set: 0x1fffff } }, { prep: 'qos 1 type' }, { apply: 'qos 2 err-5' }, { apply: null },
    { read: { err: 0, control: 1, state: 1 } }, { read: { err: 0, control: 0, state: 0 } }, { read: { err: 5 } }, { gone: 'qos 3 ok' }, { name: 'qos 4 ok' },
    { cpu: 'cpu 5 x' }, { off: { answer: 'qos 6 ok', read: { err: 0, control: 1, state: 0 } } }, { off: { answer: null, read: { err: 0, control: 1, state: 0 } } }, { copyh: { ok: false, ms: 10000, got: '前の字' } }, { copyh: true }, { copyh: null }, { error: 'x' },
  ];
  for (const bad of bads) assert.strictEqual(E.qosResults({ ...good, ...bad }, 'win32')[0].ok, false, JSON.stringify(bad));
  assert.deepStrictEqual(E.qosResults({}, 'linux').map((r) => [r.n, r.ok]), [[24, true]]);
  const m = fs.readFileSync(path.join(ROOT, 'tools', 'electron-smoke', 'main.js'), 'utf8');
  const boot = m.slice(m.indexOf('function boot()'), m.indexOf('\n}\n', m.indexOf('function boot()')));
  assert.ok(boot.indexOf('htmlCheck(') < boot.indexOf('qosCheck(') && boot.indexOf('qosCheck(') < boot.indexOf('finish(app, results)'), '24 の場所（23 の後・finish の前）');
  const fn = m.slice(m.indexOf('async function qosCheck('), m.indexOf('\n}\n', m.indexOf('async function qosCheck(')));
  for (const k of ['qosPaster(lib.pasterScript({ cpu: true, qos: true }))', 'qosPaster(lib.pasterScript({ cpu: true, qos: false }))', 'lib.qosPrepCommand(1)', 'lib.qosCommand(2, ', 'lib.cpuCommand(5, ',
    'QOS_READ_PS(kid.pid)', 'qosCopy(ps, clipboard', 'qosCopy(off, clipboard', 'qosCopy(base, clipboard', 'lib.pasterScript()', 'qosHeader()']) assert.ok(fn.includes(k), k);
  // copyh の結果は3つの台本の分を出す（切り分け: 裁定 DG-R37）
  assert.match(E.qosResults({ ...good, copyh: { ok: false, ms: 10000, got: '前の字' } }, 'win32')[0].note, /copyh（qos・切・今まで） \[\{"ok":false/);
  const qp = m.slice(m.indexOf('function qosPaster('), m.indexOf('\n}\n', m.indexOf('function qosPaster(')));
  assert.ok(qp.includes("'-STA'") && qp.includes("'-NoProfile'") && qp.includes("'-NonInteractive'"), '本物の常駐の台本を main と同じ引数で起こさない');
  assert.ok(m.includes('OpenProcess(0x1000') && m.includes('GetProcessInformation'), '読み返しを 0x1000 の手の GetProcessInformation でしない');
});
