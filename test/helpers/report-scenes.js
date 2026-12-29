'use strict';
// report-scenes.js — 0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の Task BR-3 のテスト RM-1〜RM-10）の main の場面
// （helpers/mainrun.js の --json-scene=名前。json-scenes.js の終わりで足す。形は json-scenes.js の頭の注釈と同じ）。
// 場面は --relay=text --report（本物の中継のコードと偽の GitHub・Slack: relay-local）で起こす。ログインした形は relaySeed。
// 0.22.3 Task AN（計画の AN-R1・AN-R2。持ち主の答え AQ2213-17「ファイルは書かず…」）で意図して変えた: 送れないときのファイル（--downloads）は無くなったので、
// ダウンロードのフォルダを見ない。代わりに、最後に送った報告の覚え（data/report-last.json）と app:version の答えの reportLast を見る
// engine.log には 0.22.3 の起動の行と、許した頭の行（3 つの部分に分かれる大きさ）を、NaTsu の起動の 1〜2 時間前の時刻で置く。見本の字は作った物。
const fs = require('node:fs');
const path = require('node:path');

const engineLog = (c) => { const t = c.read('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
const SETTINGS = ({ base, userData }) => JSON.stringify({ ...base, autoLaunch: false, claudeExe: path.join(userData, 'no-such-claude.exe') });
const tsAgo = (ms) => new Date(Date.now() - ms).toISOString();
// 約 270 バイトの行を 600 行（3 つの部分）
const BR_LOG = () => [
  `[${tsAgo(2 * 3600000)}] 起動: NaTsu 0.22.3・ふつうの起動（サインイン時の自動起動: 切）`,
  ...Array.from({ length: 600 }, (_, i) => `[${tsAgo(2 * 3600000 - (i + 1) * 1000)}] 文字起こしの速さ: 音声 30 秒・処理 25 秒（0.84 倍）行 ${String(i).padStart(3, '0')} ${'あ'.repeat(60)}`),
  '',
].join('\n');
const FILES = { 'settings.json': SETTINGS, 'engine.log': BR_LOG };
const press = (c, sender) => c.handlers['app:bug-report']({ sender: sender === undefined ? c.mainWin.webContents : sender });
// userData の下に診断のファイル（natsu-diag-）が無いこと（前の版はダウンロードのフォルダに書いた。この台のダウンロードは userData）
const dlFiles = (c) => { try { return fs.readdirSync(c.userData).filter((n) => n.startsWith('natsu-diag-')).sort(); } catch (_) { return []; } };
const lastOf = (c) => { const t = c.read('data/report-last.json'); try { return t ? JSON.parse(t.toString('utf8')) : null; } catch (_) { return 'broken'; } };
// 偽の GitHub が受けた要求（体は issue の本文の「送信の ID」（0.22.3 Task AN の L7 で「報告の番号」から変えた）とコメントの「（続き k/n）」だけ写す）
const ghOf = (c) => c.relay.report.gh.map((r) => ({
  method: r.method, path: r.path, at: r.at,
  id: r.body && typeof r.body.body === 'string' && /- 送信の ID: ([0-9a-f]{12})/.test(r.body.body) ? /- 送信の ID: ([0-9a-f]{12})/.exec(r.body.body)[1] : '',
  k: r.body && typeof r.body.body === 'string' && /^（続き (\d)\/(\d)）/.test(r.body.body) ? /^（続き (\d)\/(\d)）/.exec(r.body.body).slice(1).map(Number) : null,
}));
const repOut = async (c) => ({
  gh: ghOf(c),
  issues: c.relay.report.issues.map((x) => ({ number: x.number, title: x.title, labels: x.labels, body: x.body })),
  comments: c.relay.report.comments.map((x) => ({ issue: x.issue, head: String(x.body).split('\n')[0] })),
  slack: c.relay.report.slack.length,
  calls: c.relay.calls().filter((p) => p.startsWith('/v1/report')),
  seededMail: c.relay.seededMail,
  files: dlFiles(c),
  last: lastOf(c),
  reportLast: (await c.handlers['app:version']()).reportLast,
  log: engineLog(c),
});
const hang = (re) => (rec) => (rec.method === 'POST' && re.test(rec.path) ? 'hang' : null);
const ISSUES = /\/issues$/;
const COMMENTS = /\/comments$/;

module.exports = {
  // RM-1・RM-5（main）・RM-7: 本体の窓からだけ・3 つの部分を順に（間は 1 秒）・30 秒の内の二度目は送らない・30 秒の後は新しい報告で、その 1 つ目に前の報告の行
  'br-send': { relaySeed: true, files: FILES,
    act: async (c) => {
      c.out.other = await press(c, {});
      c.out.ghAfterOther = c.relay.report.gh.length;
      const [a, a2] = await Promise.all([press(c), press(c)]);   // 送っている途中の二度目は同じ答え（2つ目を送らない）
      c.out.a = a; c.out.a2 = a2;
      c.out.parts1 = c.relay.report.partsOf(1);
      c.out.ghAfterA = c.relay.report.gh.length;
      c.out.b = await press(c);
      c.out.ghAfterB = c.relay.report.gh.length;
      c.advanceClock(31000);
      c.out.c = await press(c);
      c.out.parts2 = c.relay.report.partsOf(2);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-2: ログインしていない → 送らずにファイル（理由 login）
  'br-login': { files: FILES,
    act: async (c) => {
      c.out.a = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-3: つながっていない → 送らずにファイル（理由 offline）
  'br-offline': { relaySeed: true, files: FILES,
    act: async (c) => {
      c.setOnline(false);
      c.out.a = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-4: 中継・Access・GitHub の誤りと HTML の答え → どれもファイルと決めた理由（作る前の誤りは 1 人の数えを戻すので、続けて押せる）
  'br-fail': { relaySeed: true, files: FILES,
    act: async (c) => {
      const R = c.relay.report;
      c.out.answers = [];
      const one = async (label, setup, undo) => { await setup(); c.out.answers.push({ label, r: await press(c) }); await undo(); };
      await one('gh-401', () => R.setGh((rec) => (rec.method === 'POST' ? { status: 401, json: { message: 'Bad credentials' } } : null)), () => R.setGh(null));
      await one('gh-500', () => R.setGh((rec) => (rec.method === 'POST' ? { status: 500, json: {} } : null)), () => R.setGh(null));
      await one('repo-public', () => R.setRepo({ private: false, visibility: 'public' }), () => R.setRepo({}));
      await one('access401', () => c.relay.setFront('access401'), () => c.relay.setFront(''));
      await one('html401', () => c.relay.setFront('html401'), () => c.relay.setFront(''));
      await one('access403', () => c.relay.setFront('access403'), () => c.relay.setFront(''));
      await one('redirect-other', () => c.relay.setFront('redirect-other'), () => c.relay.setFront(''));
      await one('drop', () => c.relay.setFront('drop'), () => c.relay.setFront(''));
      await one('denied', () => c.relay.block(), async () => {});
      Object.assign(c.out, await repOut(c));
    } },
  // RM-4: 1 日の回数の上限（DAILY_USER_REPORT=1。--report-env で渡す）
  'br-cap': { relaySeed: true, files: FILES,
    act: async (c) => {
      c.out.a = await press(c);
      c.advanceClock(31000);
      c.out.b = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-4・RM-10: 1 つ目の時間切れ（NATSU_TEST_REPORT_WAIT_SCALE で 1 秒）→ ファイル。2 分の後（中継の作っている途中の取り置きが切れる）・10 分の内の押し直しは
  // 同じ番号で 1 つ目から送り、issue は1つ。もう一度 1 つ目を時間切れにして 10 分を過ぎてから押すと、新しい番号
  'br-timeout': { relaySeed: true, files: FILES, env: { NATSU_TEST_REPORT_WAIT_SCALE: '0.05' },
    act: async (c) => {
      const R = c.relay.report;
      R.setGh(hang(ISSUES));
      c.out.a = await press(c);
      R.setGh(null);
      c.advanceClock(121000);
      c.out.b = await press(c);
      c.advanceClock(31000);
      R.setGh(hang(ISSUES));
      c.out.c = await press(c);
      R.setGh(null);
      c.advanceClock(601000);
      c.out.d = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-6・RM-10: 2 つ目の時間切れ → 一部だけ（ファイルも）。2 分の後・10 分の内の押し直しは同じ番号で 2 つ目から（issue は1つ・コメントは k ごとに1つ）
  'br-partial': { relaySeed: true, files: FILES, env: { NATSU_TEST_REPORT_WAIT_SCALE: '0.05' },
    act: async (c) => {
      const R = c.relay.report;
      R.setGh(hang(COMMENTS));
      c.out.a = await press(c);
      c.out.lastAfterA = lastOf(c);
      R.setGh(null);
      c.advanceClock(121000);
      c.out.b = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-6: 2 つ目が 500（送り直さない誤り）→ 一部だけ（受付の番号は覚える）
  'br-partial-500': { relaySeed: true, files: FILES,
    act: async (c) => {
      c.relay.report.setGh((rec) => (rec.method === 'POST' && COMMENTS.test(rec.path) ? { status: 500, json: {} } : null));
      c.out.a = await press(c);
      Object.assign(c.out, await repOut(c));
    } },
  // RM-12（0.22.3 Task AN: AN-R3）: 前に覚えた最後の報告（data/report-last.json）は、起動し直した後の app:version の reportLast に出る。壊れた・形の違う覚えは出さない
  'br-last-seed': { files: { ...FILES, 'data/report-last.json': JSON.stringify({ schema: 1, issue: 41, at: Date.parse('2026-12-14T00:05:00Z') }) },
    act: async (c) => {
      c.out.v = await c.handlers['app:version']();
      c.out.tz = -new Date(Date.parse('2026-12-14T00:05:00Z')).getTimezoneOffset();
    } },
  'br-last-broken': { files: { ...FILES, 'data/report-last.json': '{"schema":1,"issue":' },
    act: async (c) => { c.out.v = await c.handlers['app:version'](); } },
  'br-last-shape': { files: { ...FILES, 'data/report-last.json': JSON.stringify({ schema: 1, issue: 'C:\\x', at: 1 }) },
    act: async (c) => { c.out.v = await c.handlers['app:version'](); } },
};
