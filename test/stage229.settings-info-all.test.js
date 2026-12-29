/*
 * stage229.settings-info-all.test.js — 設定の「アカウント」「一般」「録音」「ローカル AI」「更新」の説明も ⓘ に入れる
 * （計画 docs/plans/2026-12-27-settings-info-all.md。持ち主の答え（2026-12-27）:「お願いします」・SA-1「全部 ⓘ に入れて作る」）。
 * 最小 DOM（helpers/simrun.js）の上で app.html の <script> を本当に走らせる。main の答えは偽物。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load, RETURNS } = require('./helpers/simrun.js');
const { parseHTML } = require('./helpers/simdom');
const lib = require('../src/mainlib.js');

const APP = path.join(__dirname, '..', 'src', 'renderer', 'app.html');
const T = { timeout: 8000 };
const html = fs.readFileSync(APP, 'utf8');
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const doc = parseHTML(html).root;
const $ = (l, id) => l.document.getElementById(id);
const SECS = ['account', 'general', 'record', 'offline', 'update'];
const cardsOf = (root) => root.querySelector('#tabSettings').querySelector('.scroll').children.filter((k) => k.dataset && SECS.includes(k.dataset.sec));
// 説明ではなく、今の様子・結果の文（main の答えや入力で書く。初めは空か隠れている）
const STATE = ['accountMsg', 'onlineMsg', 'engineNote', 'engineFetchSummary', 'engineFetchMsg', 'vadState'];

test('SA-A: 5つの画面に、見える説明が無い（今の様子・結果・断りの文のほか）。空の頭も残っていない', T, () => {
  const cards = cardsOf(doc);
  for (const sec of SECS) assert.ok(cards.some((c) => c.dataset.sec === sec), `${sec} のカードが無い`);
  for (const c of cards) {
    const left = c.querySelectorAll('.desc, .d, .lhint, .scnote').filter((d) => !d.closest('.setpop') && !['ng', 'save-msg'].some((k) => d.classList.contains(k))
      && !STATE.includes(d.id) && !d.children.some((k) => STATE.includes(k.id)));
    assert.deepStrictEqual(left.map((d) => norm(d.textContent)), [], c.dataset.sec);
    assert.strictEqual(c.querySelectorAll('.setlead').length, 0, '空の頭が残っている');
  }
  // 使わなくなった飾りも残さない
  for (const x of ['.setlead', '.scnote', '#spkWarn {']) assert.ok(!html.includes(x), `${x} が残っている`);
});

// 吹き出し → [ⓘ の読み上げの名前, ヘルプの記事, 頭の文, 続きの文（全部でなく、移した文と新しい字）]
const POPS = {
  setPopLogin: ['ログイン', 'start/login', 'ログインすると、つながっている間はクラウドで文字起こしします。会社のメールアドレスでログインします。ログインの画面は Cloudflare（中継を守る仕組み）のもので、英語です。', []],
  setPopTheme: ['外観', 'settings/appearance', 'この PC の NaTsu の見た目です。', ['Ctrl+Shift+L で明暗を切り替えます。']],
  setPopKeys: ['ホットキー', 'dictation/dictation', '議事録ホットキーと、NaTsu の窓の中で使えるキーです。', ['NaTsu の音声入力は 0.15.1 でなくなりました。Windows の音声入力（Windows キー + H）を使えます。']],
  setPopHotkey: ['議事録ホットキー', 'settings/hotkeys', '押すたびに、議事録の開始と終了が切り替わります。', ['左右の Alt は区別しません。']],
  setPopAutoLaunch: ['Windowsサインイン時に自動起動', 'settings/appearance', 'インストーラー版でのみ動作します。', []],
  setPopTray: ['ウィンドウを閉じてもタスクトレイに残す', 'settings/appearance', 'オフなら、閉じると終了します（議事録のホットキーも使えません）。', []],
  setPopVault: ['パスワードの鍵の控え', 'find/database', 'PC が壊れた時に備えて、鍵のファイルを作ります。パスワードは入りません。', []],
  setPopDetect: ['会議の検出の通知', 'record/meeting-detect', '会議のアプリがマイクを使い始めたら、録音するか聞きます。NaTsu は音を聞きません。Windows の、マイクで録音しているアプリの情報だけを見ます。', []],
  setPopLeave: ['会議を出たら自動で止める', 'record/meeting-detect', '会議のアプリがマイクを使わなくなったら、録音を止めて議事録を作ります。会議を出たとみなして、聞かずに止めます。止まるのは出てから 10 秒ほど後で、止めた後に Windows の知らせを 1 回出します。', []],
  setPopPill: ['録音バーの置き場所', 'record/start-stop', '録音バーは、出ている間はドラッグでも動かせます。', []],
  setPopSpk: ['録音されるスピーカー', null, '※ 録音していることは、会議の参加者に伝えてください。', ['会議の相手の声を残すため、Windows の「既定の再生デバイス」の音も録ります。']],
  setPopQuiet: ['話し声が無いときに自動で止める', null, '話し声が続けて無いと「会議は終わりましたか？」と聞きます。聞いてから 5 分たっても答えが無ければ、録音を止めて議事録を作ります。', []],
  setPopStt: ['文字起こし', null, 'つながっているときはクラウド、つながっていないときは PC の中で文字起こしします。中継も OpenAI も、音声と文字を保存しません。', []],
  setPopDict: ['ユーザー辞書（認識ヒント）', 'settings/appearance', '固有名詞・社内用語をエンジンへ渡し、認識精度を上げます。', ['1行に1語ずつ書きます。']],
  setPopTerms: ['業務でよく使う言葉のヒントも渡す', null, '「不具合」「改修」「結合テスト」「今週」など、業務でよく使う言葉を認識ヒントとして渡します。', []],
  setPopOffline: ['ローカル AI', 'settings/offline', '文字起こしを PC の中でする AI です。まだなら起動時に自動で取り込みます。準備しなくても、インターネットにつながっていてログインしていれば、会議はそのまま使えます。', []],
  setPopWThreads: ['スレッド数とポート（文字起こし）', 'settings/offline', '通常は変更不要です。', []],
  setPopVad: ['VAD（無音スキップ）を使う', 'settings/offline', '無音を除いてから文字起こしするため高速化し、繰り返し誤認識も減ります。', []],
  setPopVadModel: ['VADモデル', 'settings/offline', '空欄なら、上のモデルと同じフォルダから自動で見つけます。', []],
  setPopNst: ['非発話トークンを抑制する', 'settings/offline', '咳・雑音が文字として出るのを抑えます。', []],
  setPopSegment: ['議事録の文字起こし間隔（秒）', 'settings/offline', '短いほど早く画面に出ますが、文の切れ目が増えます（既定30秒。最初は約8秒）。', []],
  setPopIdle: ['使わないエンジンを止めるまで', 'settings/offline', '使わない時間がこれを超えたらエンジンを止めます（0 で止めない）。', ['記録も要約もしていない時間を数えます。止めるとメモリが空き、次に使うとき起動し直します。']],
  setPopThrottle: ['文字起こしを省エネで遅くしない', 'settings/offline', '※ 電池の減りが早くなることがあります。会議のアプリが重いときは切ってください。', ['Windows の省エネの絞りから外します。次にエンジンが起きたときから効きます。']],
  setPopUpdate: ['アップデート', null, '更新するのはアプリ本体（約 1.5MB）だけです。議事録はそのままです。', ['エンジンやモデルもそのままです。']],
};
test('SA-A: 移した説明は、行か見出しの ⓘ の中にある。注意の「※」は吹き出しのいちばん上（太字）', T, () => {
  for (const [id, [name, help, head, lines]] of Object.entries(POPS)) {
    const p = doc.querySelector(`#${id}`);
    assert.ok(p, `#${id} が無い`);
    assert.ok(p.hasAttribute('hidden'), `${id}: 初めから開いている`);
    assert.strictEqual(norm(p.querySelector('.setpop-head').textContent), head, id);
    const li = p.querySelectorAll('li').map((x) => norm(x.textContent));
    for (const t of lines) assert.ok(li.includes(t), `${id} に「${t}」が無い: ${li.join(' / ')}`);
    const h = p.querySelector('.setpop-help').dataset.help;
    if (help) assert.strictEqual(h, help, id);
    assert.ok(lib.HELP_ARTICLES.includes(h), `${id}: 記事 ${h} が無い`);
    const bs = doc.querySelectorAll('.setinfo').filter((b) => b.getAttribute('aria-controls') === id);
    assert.strictEqual(bs.length, 1, `${id} の ⓘ が ${bs.length} 個`);
    assert.strictEqual(bs[0].getAttribute('aria-expanded'), 'false');
    assert.strictEqual(bs[0].getAttribute('aria-label'), `「${name}」の説明`);
    // ⓘ は名前の外（label の中に置くと、押したときに切り替わる）
    assert.ok(!bs[0].closest('label') && !p.closest('label'), `${id} が label の中にある`);
  }
});

test('SA-A: トグルの読み上げの説明は短い1文（吹き出しの中の文を指す）。ローカル AI の見出しは隠したまま', T, () => {
  const D = { meetingDetect: '会議のアプリがマイクを使い始めたら、録音するか聞きます。', autoStopLeave: '会議のアプリがマイクを使わなくなったら、録音を止めて議事録を作ります。',
    autoStopQuiet: '話し声が続けて無いと「会議は終わりましたか？」と聞きます。', useBuiltinTerms: POPS.setPopTerms[2], spkNow: POPS.setPopSpk[2],
    autoLaunch: POPS.setPopAutoLaunch[2], stayInTray: POPS.setPopTray[2], useVad: POPS.setPopVad[2], suppressNst: POPS.setPopNst[2], engineNoThrottle: POPS.setPopThrottle[2] };
  for (const [id, t] of Object.entries(D)) {
    const to = doc.querySelector(`#${id}`).getAttribute('aria-describedby');
    assert.ok(to, `${id} に aria-describedby が無い`);
    assert.strictEqual(norm(doc.querySelector(`#${to}`).textContent), t, id);
  }
  // 行を label で包まない形にしたトグルも、名前の label とトグルの label の両方から切り替わる
  for (const id of ['autoLaunch', 'stayInTray', 'useVad', 'suppressNst', 'engineNoThrottle']) {
    const box = doc.querySelector(`#${id}`);
    assert.ok(box.closest('label').classList.contains('check'), id);
    assert.strictEqual(box.closest('.checkrow').querySelector('.fname').querySelector('label').getAttribute('for'), id);
  }
  const h = cardsOf(doc).filter((c) => c.dataset.sec === 'offline')[0].querySelector('h2');
  assert.ok(h.hasAttribute('hidden') && norm(h.textContent) === 'ローカル AI');
  assert.ok(doc.querySelector('#engineState').closest('.fname').querySelector('.setinfo'), '状態の横に ⓘ が無い');
});

async function boot(returns = {}) {
  const l = await load(APP, { returns: { getSettings: () => RETURNS.getSettings(), saveSettings: () => ({ ok: true }), ...returns } });
  await l.drain();
  $(l, 'tabBtnSettings').dispatchEvent({ type: 'click', target: $(l, 'tabBtnSettings') });
  await l.drain();
  return l;
}
// 検索して、見えている [カードの見出し, 行…] と、印の付いた吹き出しの id
async function find(l, q) {
  $(l, 'setSearch').value = q;
  $(l, 'setSearch').dispatchEvent({ type: 'input', target: $(l, 'setSearch') });
  await l.drain();
  const cards = l.document.querySelector('#tabSettings').querySelector('.scroll').children.filter((c) => c.classList.contains('card') && !c.hidden);
  return { rows: cards.map((c) => [norm(c.querySelector('h2').textContent), ...c.querySelectorAll('[data-row]').filter((r) => !r.hidden && !r.classList.contains('set-miss')).map((r) => r.dataset.row)]),
    hits: l.document.querySelectorAll('.setinfo.hit').map((b) => b.getAttribute('aria-controls')) };
}

test('SA-B: 移した説明の言葉を検索すると、前と同じ行が出て、その ⓘ に印が付く（見出しの横の ⓘ でも）', T, async () => {
  const l = await boot();
  for (const [q, card, row, pop] of [['明暗', '外観', '外観', 'setPopTheme'], ['左右の Alt', 'ホットキー', '議事録ホットキー', 'setPopHotkey'], ['インストーラー', '起動と終了', 'Windowsサインイン時に自動起動', 'setPopAutoLaunch'],
    ['ドラッグ', '録音バー', '録音バーの置き場所', 'setPopPill'], ['参加者', 'マイクと相手の声', '録音されるスピーカー', 'setPopSpk'], ['固有名詞', 'ユーザー辞書（認識ヒント）', 'ユーザー辞書', 'setPopDict'],
    ['壊れた', 'パスワードの鍵の控え', 'パスワードの鍵の控え', 'setPopVault'], ['まだなら起動時', 'ローカル AI', 'ローカル AI', 'setPopOffline']]) {
    const r = await find(l, q);
    assert.deepStrictEqual(r, { rows: [[card, row]], hits: [pop] }, q);
  }
  // 名前で当たったら印は付けない
  assert.deepStrictEqual((await find(l, 'タスクトレイに残す')).hits, []);
});

test('SA-B: 見出しの ⓘ の中だけに当たったら、その見出しの行を全部出す（見出しだけを残さない）', T, async () => {
  const l = await boot();
  assert.deepStrictEqual(await find(l, '音声入力'), { rows: [['ホットキー', '議事録ホットキー']], hits: ['setPopKeys'] });
  const c = await find(l, 'つながっているときはクラウド');
  assert.deepStrictEqual(c, { rows: [['文字起こし', '認識言語', 'フィラー除去']], hits: ['setPopStt'] });
  const u = await find(l, '1.5MB');
  assert.strictEqual(u.rows.length, 1);
  assert.strictEqual(u.rows[0][0], 'アップデート');
  assert.ok(u.rows[0].length > 1, '更新の行が出ない');
  // 行の名前や行の ⓘ にも当たるときは、当たった行だけ
  assert.ok(norm($(l, 'setPopMcp').textContent).includes('OpenAI'), '前提: 見出しの ⓘ にも当たる語');
  assert.deepStrictEqual((await find(l, 'OpenAI')).rows.find((r) => r[0] === 'AI との連携（MCP）'), ['AI との連携（MCP）', 'ChatGPT から読む']);
});

test('SA-B: 見出しの ⓘ に当たっても、今は隠れている行は出さない', T, async () => {
  const l = await boot();
  const lang = l.document.querySelectorAll('[data-row]').find((r) => r.dataset.row === '認識言語');
  lang.hidden = true;
  assert.deepStrictEqual((await find(l, 'つながっているときはクラウド')).rows, [['文字起こし', 'フィラー除去']]);
});

test('SA-C: VAD の様子は見えたまま。説明の後ろに続けるための空きは付けない', T, async () => {
  for (const [st, want] of [[{ path: 'C:\\m\\vad.bin', auto: true }, '✓ 自動検出: vad.bin'], [{ path: 'C:\\m\\vad.bin', auto: false }, '✓ 指定パスを使用'],
    [{ path: '' }, '※ VADモデルが見つかりません（setup-local-engine.ps1 を再実行すると取得できます）']]) {
    const l = await boot({ vadStatus: () => st });
    assert.strictEqual($(l, 'vadState').textContent, want);
    assert.ok(!$(l, 'vadState').closest('.setpop'), '様子が吹き出しの中にある');
  }
});
