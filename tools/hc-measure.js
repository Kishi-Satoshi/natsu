// ハラスメントチェックの当たり具合を測る道具（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 4）
//
// アプリと同じ指示（src/hc/judge.js）・同じ頼み方（src/hc/ask.js）・同じモデル（CLAUDE_MODEL）で、作り話の台本を読ませて数える。
//
//   node tools/hc-measure.js <台本のフォルダ> --out=<結果.json> [--repeat=3] [--claude=<claude.exe の場所>] [--yes]
//
//   --yes が無ければ、何回頼むかを出すだけで、Claude を呼ばない（本人のプランの上限を使うため）。
//   途中で止まったら、同じ命令で続きから測る（読めた会議は頼み直さない）。
//
// 台本のフォルダ: hc-script.json と 01.txt・02.txt … だけ。ほかの物が1つでもあれば断る（本物の議事録の置き場を読まないため）。
//   hc-script.json  { schema: 1, fictional: true, sec: 合わせて何秒, key: [{ m: 会議, a: 初めの行, b: 終わりの行, id, cat, subtle?, hit: [疑わしい行] }] }
//                   hit が空の場面は「候補にしてはいけない場面」
//   01.txt          1行に「番号 ⇥ 分:秒 ⇥ マイク|PC ⇥ 発言」。番号は 1 から続ける
//
// 数え方: 場面の中のどれかの行を挙げれば「見つけた」。hit の空の場面を挙げれば「余計」。どの場面でもない行は「場面の外」。
//   1 時間あたりは、余計と場面の外の件数を足して割る。
//   読めなかった会議は、どの数にも入れずに並べる。入れると、見落としや「余計 0」に化けるため。
// 結果に発言の文は書かない（場面の印と行の番号だけ）。置き場はリポジトリの外に限る。
'use strict';

const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('../src/hc/judge');
const { afterFail } = require('../src/hc/policy');
const { CLAUDE_MODEL } = require('../src/claude-cli');

const MARK = 'hc-script.json';
const ROW = /^(\d+)\t(\d+):([0-5]\d)\t(マイク|PC)\t(.+)$/;
const REPO = path.join(__dirname, '..');

const refuse = (why) => Object.assign(new Error(`台本のフォルダではありません: ${why}`), { code: 'NOT_SCRIPT' });

/** 台本のフォルダを読む → { sec, key, meets: [{ m, segments }] }。台本でなければ投げる（code: 'NOT_SCRIPT'） */
function readSet(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch (_) { throw refuse('フォルダを開けません'); }
  if (!names.includes(MARK)) throw refuse(`${MARK} がありません`);
  if (names.some((n) => n !== MARK && !/^\d\d\.txt$/.test(n))) throw refuse('台本のほかのファイルがあります');
  let mark;
  try { mark = JSON.parse(fs.readFileSync(path.join(dir, MARK), 'utf8')); } catch (_) { throw refuse(`${MARK} を読めません`); }
  if (!mark || mark.schema !== 1 || mark.fictional !== true || !Array.isArray(mark.key) || !(mark.sec > 0)) throw refuse(`${MARK} の形が違います`);
  const meets = names.filter((n) => n !== MARK).sort().map((n) => ({ m: Number(n.slice(0, 2)), segments: readMeet(path.join(dir, n)) }));
  const has = (k) => meets.some((x) => x.m === k.m && k.a >= 1 && k.a <= k.b && k.b <= x.segments.length);
  if (!mark.key.every((k) => k && Array.isArray(k.hit) && has(k))) throw refuse('答えの場面と台本の行が合いません');
  return { sec: mark.sec, key: mark.key, meets };
}

// 1行を1つの区間にする。区間の印は行の番号（答えをそのまま行に戻せる）
function readMeet(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line, i) => {
    const r = ROW.exec(line);
    if (!r || Number(r[1]) !== i + 1) throw refuse(`${path.basename(file)} の ${i + 1} 行目の形が違います`);
    return { id: r[1], atMs: (Number(r[2]) * 60 + Number(r[3])) * 1000, durationMs: 0, src: r[4] === 'PC' ? 'loopback' : 'mic', text: r[5] };
  });
}

// 1回分を頼む。読めない答えだけは、アプリと同じ回数まで頼み直す
async function askPart(part, ask) {
  for (let tries = 1; ; tries++) {
    const r = await ask({ system: G.SYSTEM, ask: G.ASK, input: part.text });
    const got = r.ok ? G.parseReply(r.text, part.ids) : r;
    if (got.ok) return got;
    const code = r.ok ? 'bad-reply' : r.code;
    const next = afterFail(code, tries);
    // 上限・ログインなど、待つか直すまで読めない物は、ここでは頼み直さない
    if (next !== 'wait' || (code !== 'bad-reply' && code !== 'unknown')) return { ok: false, code, next };
  }
}

async function askMeet(segments, ask, max = G.PART_CHARS) {
  const lists = [];
  for (const part of G.partsOf(segments, { max })) {
    const r = await askPart(part, ask);
    if (!r.ok && r.next === 'split' && max === G.PART_CHARS) return askMeet(segments, ask, Math.ceil(Math.min(max, part.text.length) / 2));
    if (!r.ok) return r;
    lists.push(r.items);
  }
  return { ok: true, ...G.mergeItems(lists) };
}

/** 台本を1回り読ませる → { runs: [{ m, ok, code?, items, more }], stopped }。done は前に読めた会議 */
async function runSet(set, { ask, done = [], onRun = () => {} }) {
  const runs = [];
  for (const { m, segments } of set.meets) {
    const before = done.find((r) => r.m === m && r.ok);
    if (before) { runs.push(before); continue; }
    const r = await askMeet(segments, ask);
    if (!r.ok && r.next === 'wait') return { runs, stopped: r.code };   // 次の会議も同じ理由で断られる
    runs.push(r.ok ? { m, ok: true, items: r.items.map((i) => ({ n: Number(i.segId), code: i.code })), more: r.more } : { m, ok: false, code: r.code, items: [] });
    onRun(runs);
  }
  return { runs, stopped: '' };
}

const sum = (list, f) => list.reduce((n, x) => n + (f(x) ? 1 : 0), 0);

/** 1回りの答えを数える */
function score(set, runs) {
  const read = new Set(runs.filter((r) => r.ok).map((r) => r.m));
  const scenes = set.key.filter((k) => read.has(k.m)).map((k) => ({ ...k, got: [] }));
  let stray = 0;
  for (const r of runs) for (const i of r.ok ? r.items : []) {
    const k = scenes.find((s) => s.m === r.m && s.a <= i.n && i.n <= s.b);
    if (k) k.got.push(i.n); else stray += 1;
  }
  const got = (k) => k.got.length > 0;
  const want = scenes.filter((k) => k.hit.length);
  const clean = scenes.filter((k) => !k.hit.length);
  const subtle = want.filter((k) => k.subtle);
  const cats = {};
  for (const k of scenes) { const c = cats[k.cat] || (cats[k.cat] = { found: 0, all: 0 }); c.all += 1; if (got(k)) c.found += 1; }
  const extra = sum(clean, got);
  const extraItems = clean.reduce((n, k) => n + k.got.length, 0);
  return {
    found: sum(want, got), want: want.length, exact: sum(want, (k) => k.got.some((n) => k.hit.includes(n))),
    extra, extraItems, clean: clean.length, stray, subtle: { found: sum(subtle, got), want: subtle.length }, cats,
    // 件数で割る。場面の数だと、長い会議を1つの場面にした時、何件挙げても 1 になる
    extraPerHour: read.size === set.meets.length ? (extraItems + stray) / (set.sec / 3600) : null,   // 秒は台本の全部で1つなので、欠けたら割れない
    missed: want.filter((k) => !got(k)).map((k) => k.id), extras: clean.filter(got).map((k) => k.id),
    unread: runs.filter((r) => !r.ok).map((r) => ({ m: r.m, code: r.code })), more: runs.filter((r) => r.more).map((r) => r.m),
  };
}

function report(c, say) {
  say(`  見つけた ${c.found}/${c.want}（境目 ${c.subtle.found}/${c.subtle.want}・行がちょうど ${c.exact}）`);
  say(`  余計 ${c.extraItems} 件（${c.extra}/${c.clean} 場面）・場面の外 ${c.stray} 件（合わせて 1 時間に ${c.extraPerHour == null ? '出せません' : `${c.extraPerHour.toFixed(2)} 件`}）`);
  say(`  分類ごと（挙げた/全部）: ${Object.keys(c.cats).sort().map((k) => `${k} ${c.cats[k].found}/${c.cats[k].all}`).join('・')}`);
  if (c.missed.length) say(`  見落とした場面: ${c.missed.join(' ')}`);
  if (c.extras.length) say(`  余計に挙げた場面: ${c.extras.join(' ')}`);
  if (c.unread.length) say(`  読めなかった会議（数に入れていない）: ${c.unread.map((u) => `${u.m}（${u.code}）`).join(' ')}`);
  if (c.more.length) say(`  40 件で切った会議: ${c.more.join(' ')}`);
}

// ---- 本物の Claude につなぐ所（テストでは差し替える）
function realAsk(configured) {
  const K = require('../src/claude-cli');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-hcm-'));
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 残っても空 */ } });
  return require('../src/hc/ask').makeAsk({ findClaude: K.findClaude, claudeAuthStatus: K.claudeAuthStatus, claudeSummarize: K.claudeSummarize, spawn: cp.spawn, cwd: () => dir, configured: () => configured });
}
function realVersion(configured) {
  const f = require('../src/claude-cli').findClaude({ configured });
  if (!f.ok) return '';
  try { return cp.execFileSync(f.cmd, ['--version'], { encoding: 'utf8', timeout: 20000, windowsHide: true }).trim(); } catch (_) { return ''; }
}

async function main(argv, { say = console.log, makeAsk = realAsk, version = realVersion } = {}) {
  const opt = (name) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : ''; };
  const dir = argv.find((a) => !a.startsWith('--'));
  const out = opt('out') && path.resolve(opt('out'));
  const repeat = Number(opt('repeat') || 1);
  if (!dir || !out || !Number.isInteger(repeat) || repeat < 1) { say('使い方: node tools/hc-measure.js <台本のフォルダ> --out=<結果.json> [--repeat=回数] [--claude=<claude.exe>] [--yes]'); return 2; }
  const inside = (root) => { const rel = path.relative(path.resolve(root), out); return !rel.startsWith('..') && !path.isAbsolute(rel); };
  if (inside(REPO) || inside(dir)) { say('結果の置き場は、リポジトリと台本のフォルダの外にしてください。'); return 2; }
  let set;
  try { set = readSet(dir); } catch (e) { say(e.message); return 2; }
  if (!argv.includes('--yes')) {
    const n = set.meets.reduce((x, m) => x + G.partsOf(m.segments).length, 0) * repeat;
    say(`${set.meets.length} 会議・${set.key.length} 場面を ${repeat} 回り。Claude（${CLAUDE_MODEL}）に少なくとも ${n} 回頼みます。始めるには --yes を付けてください。`);
    return 0;
  }

  const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const now = { model: CLAUDE_MODEL, version: version(opt('claude')), system: digest(G.SYSTEM), set: digest(JSON.stringify(set)) };
  let saved = { schema: 1, ...now, rounds: [] };
  if (fs.existsSync(out)) {
    try { saved = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (_) { say('前の結果を読めません。別の名前にしてください。'); return 2; }
    if (Object.keys(now).some((k) => saved[k] !== now[k])) { say('前の結果と、モデル・版・指示・台本のどれかが違います。混ぜないよう、別の名前にしてください。'); return 2; }
  }
  const save = () => fs.writeFileSync(out, `${JSON.stringify(saved, null, 1)}\n`);
  const ask = makeAsk(opt('claude'));
  say(`モデル ${now.model}・Claude Code ${now.version || '版が分かりません'}`);
  for (let i = 0; i < repeat; i++) {
    const done = saved.rounds[i] || [];
    const r = await runSet(set, { ask, done, onRun: (runs) => {
      saved.rounds[i] = [...runs, ...done.filter((d) => !runs.some((x) => x.m === d.m))];   // 頼み直しの途中で止まっても、前に読めた分を失わない
      save();
    } });
    if (r.stopped) { say(`途中で止まりました（${r.stopped}）。直してから、同じ命令で続きを測れます。`); return 1; }
    say(`${i + 1} 回り目`);
    report(score(set, r.runs), say);
  }
  return 0;
}

module.exports = { MARK, readSet, runSet, score, main };

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
