/*
 * stage094.app.test.js — 0.9.4 の本体の画面（計画 docs/plans/2026-10-22-094.md）。最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。
 *  S-3: ［文字起こしを後回しにして要約］（前の［文字起こしを打ち切って要約］。id liveSkipBtn のまま）と確かめの文
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'src', 'renderer', 'app.html');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
const T = { timeout: 5000 };
const 作成中 = (extra) => Object.assign({ active: true, finalizing: true, stopping: true, pending: 3, etaSec: 150, skipped: 0, micFallback: false, startedAt: Date.now() - 60000, stoppedAt: Date.now(), segments: [] }, extra);

test('S-3: 打ち切りのボタンは『文字起こしを後回しにして要約』・確かめの文・id liveSkipBtn のまま。後回しにした数の行', T, async () => {
  let st = 作成中();
  const l = await load(APP, { preloadSrc: PRELOAD, returns: { meetingStatus: () => st, meetingSkipPending: () => ({ ok: true, skipped: 3 }) } });
  l.fire('onMeetingUpdate', st);
  await l.drain();
  const btn = l.document.getElementById('liveSkipBtn');
  assert.ok(btn && !btn.hidden);
  assert.strictEqual(btn.textContent, '文字起こしを後回しにして要約');
  const asked = [];
  l.window.confirm = (m) => { asked.push(m); return true; };
  st = 作成中({ pending: 0, etaSec: null, skipped: 3 });
  btn.dispatchEvent({ type: 'click' });
  await l.drain();
  assert.deepStrictEqual(asked, ['残っている文字起こしを後回しにして、今ある分で議事録を作ります。残りの音声は消さずに残し、後で文字起こしします。よろしいですか？']);
  assert.strictEqual(l.called('meetingSkipPending').length, 1);
  assert.strictEqual(l.document.getElementById('liveSkipped').textContent, '3 区間の文字起こしを後回しにしました（音声は残してあります）');
  const html = fs.readFileSync(APP, 'utf8');
  assert.ok(!html.includes('打ち切って要約') && !html.includes('打ち切った区間の発言は議事録に入りません'), '前の名前と文が残っている');
});

test('Q3: ヘルプに PC の区切りは 90 秒まで（設定の画面は変えない: 「議事録の文字起こし間隔（秒）」の欄と説明は今のまま）', T, () => {
  const offline = fs.readFileSync(path.join(ROOT, 'help', 'articles', 'settings', 'offline.md'), 'utf8');
  assert.match(offline, /「議事録の文字起こし間隔（秒）」に 90 より大きい値を入れても、PC の中で文字起こしする区切りは 90 秒までです/);
  const line = fs.readFileSync(path.join(ROOT, 'help', 'articles', 'record', 'status-line.md'), 'utf8');
  assert.match(line, /長くても 90 秒/);
  const html = fs.readFileSync(APP, 'utf8');
  // 0.18.1 PF-2（計画 docs/plans/2026-11-25-181.md の決めたこと 4・「意図して変えるテスト」）で意図して変えた: 既定は 30 秒（前は 75 秒）
  // 0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R6。持ち主の答え AQ2213-18「「最初は約 8 秒」に直す（おすすめ）」）で意図して変えた: 最初の区間は約 8 秒（0.22.3 から）なので「（既定30秒。最初は約8秒）」（全角 40 字の内）
  assert.ok(html.includes('<p class="setpop-head">短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初は約8秒）。</p>'), '設定の画面の説明を変えた');
  // 計画 docs/plans/2026-12-27-settings-info-all.mdで意図して変えた: 文はそのまま、見える所から ⓘ の中へ
  assert.strictEqual(require('../src/mainlib').LOCAL_SEGMENT_MS_CAP, 90000);
});

// ---------------------------------------------------------------- S-4（決めたこと 11）: 遅い会議の「聞き取り中」の行
test('遅い会議の #liveTail は『音声を残しています（会議の後で文字起こしします）』（meeting:update の stt.slow で。クラウドで文字になっている間は今の「聞き取り中」）', T, async () => {
  const LIVE = (stt) => ({ active: true, startedAt: Date.now() - 60000, segments: [{ id: 's1', atMs: 0, text: '本日の議題です。' }], pauses: [], cloud: false, stt });
  const l = await load(APP, { preloadSrc: PRELOAD, returns: { pagesSearch: () => [], uiState: () => ({ sidebar: { width: 260, collapsed: false }, tabs: { open: [], active: '' } }), getSettings: () => ({}) } });
  await l.drain();
  const tail = () => l.document.getElementById('pScript').querySelectorAll('.livetail')[0] || null;
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  l.fire('onMeetingUpdate', LIVE({ route: 'local', lastTextAt: null, segSec: 75, problem: null, slow: true }));
  await l.drain();
  assert.strictEqual(norm(tail().textContent), '音声を残しています（会議の後で文字起こしします）');
  assert.ok(!tail().classList.contains('seg'));
  l.fire('onMeetingUpdate', LIVE({ route: 'cloud', lastTextAt: Date.now(), segSec: 15, problem: null, slow: true }));
  await l.drain();
  assert.strictEqual(norm(tail().textContent), '聞き取り中…（約 15 秒ごとに文字になります）');
  l.fire('onMeetingUpdate', LIVE({ route: 'local', lastTextAt: null, segSec: 75, problem: null }));
  await l.drain();
  assert.strictEqual(norm(tail().textContent), '聞き取り中…（約 75 秒ごとに文字になります）');
});
