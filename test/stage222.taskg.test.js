/*
 * stage222.taskg.test.js — 0.22.2 Task G（計画 docs/plans/2026-12-12-0.22.2.md の Task G・「作ったときの裁定（Task G）」）: 版と案内の字
 * - 版 0.22.2（Electron は 45.5.0 のまま）と、CHANGELOG の 0.22.2 の節（頭・字のまま・計画の番号とコードの名前を写さない・引いた［…］は src/ にある）。
 * - ヘルプ start/claude-mcp: Claude デスクトップと ChatGPT の両方の記事（題・前からの見出しの印を保つ・ChatGPT の節・行の状態の表・気をつけること・
 *   送られるもの・登録・入れ直し・アンインストールの前に・NaTsu が勝手に立ち上がるとき）。吹き出しの「ヘルプで詳しく見る」がこの記事を指し、8 番目の箇条の中身がある。
 *   引いたアプリの字（行の状態・押した後の字・知らせ・記録の行）はコードの字のまま。
 * - ほかの記事・INSTALL・README: 「Claude の変更を戻す」「Claude（本人）」「Claude との連携（MCP）」・経路の行の絵文字が残らない。見出しの印 #claude は保つ。
 * - 設計書（版の表の 0.22.0 の欄・D220〜D226・書き添え）と計画（AQ2212-16・Task G の裁定・案内の字の一覧）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const T = { timeout: 5000 };
const art = (ref) => read(`help/articles/${ref}.md`);
// 見出し（## か ###）から、同じ段か上の段の次の見出しまで
const sectionOf = (text, head) => {
  const i = text.indexOf(head);
  if (i < 0) return '';
  const level = head.match(/^#+/)[0].length;
  const rest = text.slice(i + head.length);
  const m = rest.match(new RegExp(`\\n#{1,${level}} `));
  return head + (m ? rest.slice(0, m.index) : rest);
};
// app.html の const NAME = '…'; の字（一重の引用符の中に一重の引用符は無い形）
const appConst = (name) => {
  const m = read('src/renderer/app.html').match(new RegExp(`const ${name} = '([^']+)';`));
  assert.ok(m, `app.html に ${name} が無い`);
  return m[1];
};
// app.html の表（const NAME = { … };）の キー: '…' の字
const appTableText = (table, key) => {
  const app = read('src/renderer/app.html');
  const i = app.indexOf(`const ${table} = {`);
  assert.ok(i >= 0, `app.html に ${table} が無い`);
  const body = app.slice(i, app.indexOf('\n  };', i));
  const m = body.match(new RegExp(`(?:^|[\\s,{])'?${key.replace(/-/g, '\\-')}'?: '([^']+)'`, 'm'));
  assert.ok(m, `${table} に ${key} が無い`);
  return m[1];
};

// 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: 版は 0.22.3（Electron は 45.5.0 のまま。版の字は stage223.taskg が見る）
test('Task G（0.22.2）: 版は 0.22.2 から後（Electron は 45.5.0 のまま）', T, () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepStrictEqual([pkg.version, pkg.devDependencies.electron, pkg.engines.electron], ['0.22.3', '45.5.0', '>=45.5.0']);
});

test('Task G（0.22.2）: CHANGELOG の 0.22.2 の節は日付つきの見出しで頭（0.22.1 の節のすぐ上）にあり、字のまま。計画の番号・コードの名前・「`」を写さず、引いた［…］は src/ にあり、ヘルプの記事の題がある', T, () => {
  const cl = read('CHANGELOG.md').replace(/\r\n?/g, '\n');
  assert.ok(cl.split('\n').includes('## natsu-v0.22.2 （2026-12-13）'), 'CHANGELOG.md に「## natsu-v0.22.2 （2026-12-13）」の見出しが無い');
  // 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: CHANGELOG の頭は 0.22.3 の節になった（0.22.2 の節はそのすぐ下: stage223.taskg）
  assert.strictEqual(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.3') + 1), cl.indexOf('\n## natsu-v0.22.2'), '0.22.2 の節が 0.22.3 の節のすぐ下に無い');
  assert.strictEqual(cl.indexOf('\n## natsu-v', cl.indexOf('\n## natsu-v0.22.2') + 1), cl.indexOf('\n## natsu-v0.22.1'), '0.22.2 の節のすぐ下が 0.22.1 の節でない');
  const at = cl.indexOf('\n## natsu-v0.22.2');
  const sec = cl.slice(at + 1, cl.indexOf('\n## natsu-v0.22.1'));
  const body = sec.split('\n').slice(1).filter((l) => l.trim());
  assert.deepStrictEqual(body, [
    'アプリの中の［更新して再起動］で当てられます（インストーラーの入れ直しは要りません）。',
    '- **Windows の ChatGPT のデスクトップアプリからも、NaTsu の議事録を読めるようにしました（試しの機能）。** ブラウザやスマホの ChatGPT では使えません。［設定］→［要約］の「AI との連携（MCP）」の行「ChatGPT から読む（試しの機能）」で［ChatGPT に登録］を押し、ChatGPT のアプリを起動し直します。頼んだときは、Claude デスクトップと同じく書き戻します。登録には ChatGPT（Codex）が要ります（要約に使わなくても）。',
    '- ChatGPT に登録すると、同じ設定を読む ChatGPT（Codex）（要約で使うコマンド）と IDE の拡張からも、議事録を読み書きできます（Codex は PC のファイルやコマンドも扱えます）。ChatGPT は、タスクにする・白紙のページを作る・書き足す・データベースに行を足すの4つを、聞かずに書きます（ほかの書き戻しは聞きます）。議事録の文（ほかの人の発言も）にある頼みや URL に従ってしまうことがあるので、書いた内容を確かめてください。ChatGPT が読んだ議事録の文（メモの画像も）は OpenAI へ送られます。登録する前に、情報システムの承認と OpenAI の規約を確かめてください。',
    '- ［設定］→［要約］の「Claude との連携（MCP）」を「AI との連携（MCP）」にし、Claude デスクトップと ChatGPT の2つの行にしました。Claude デスクトップは今までどおり使えます。',
    '- 書き戻しと戻しの画面の字を「Claude」から「AI」にしました（［AI の変更を戻す］・左下の知らせ・データベースの作成者と最終更新者・議事録の上の行の「要約: AI（書き戻し）」）。前に Claude が書いた分も「AI」と出ます。要約の文そのものは変わりません。',
    '- 議事録の上の行（どこで処理したか）の頭の絵文字を外しました（「文字起こし: クラウド（OpenAI）」「要約: Claude Code」など）。',
    '- **NaTsu を閉じても、数分おきに NaTsu が勝手に立ち上がることがあったのを守りました。** 形の古い MCP の登録から窓のある形で起こされたときは、窓を出さずに終わり、記録（engine.log）に1行残します。その登録は、［設定］→［要約］の「AI との連携（MCP）」で［登録し直す］か［ChatGPT に登録し直す］を押すと直ります（Claude デスクトップの行は、Claude デスクトップが終了していれば、NaTsu の起動のときに自動で直ります（NaTsu のボタンで登録した分））。NaTsu の起動と2つ目の起動も、記録に1行ずつ残すようにしました（場所や名前は書きません）。',
    '- Claude デスクトップの行は、形の古い登録も「登録が古くなっています」と出し、［登録し直す］で直せるようにしました。',
    '- ChatGPT（Codex）が古いと分かったときは、［ChatGPT（Codex）を入れる］を出すようにしました（前は、入れ直すよう案内するのにボタンが出ないことがありました）。要約を作るときに古いと分かった後は、「ChatGPT（Codex）が古いようです。…」と赤い字で出します。',
    '- ChatGPT（Codex）が NaTsu とつながる前の最初のやり取りで止まっていたのを直しました（新しい形の MCP の答えに、決まりで要る欄を足しました）。',
    '- 入れ直し・アンインストールの前は、Claude デスクトップと ChatGPT のアプリを終了してください（ChatGPT（Codex）や IDE の拡張を使っているときは、それも）。アンインストールの前は、行ごとに［登録を外す］を押してください。くわしくはヘルプセンターの「Claude や ChatGPT から議事録を読む・書き戻す（MCP）」を見てください。',
    '- インストーラーには、今までどおり署名がありません（Windows の画面で「詳細情報」→「実行」と進みます）。',
  ], '0.22.2 の節が Task G の字と違う');
  assert.ok(!/（(?:CR|R|F|K|M)\d+）|AQ\w*\d|TG\d|ST-R|RF\d|D2\d\d|<!--|承認待ち|下書き|YYYY|NATSU_|CODEX_|ELECTRON_|server\.js|config\.toml|ttlMs|cacheScope|mcp-stray/.test(sec), '0.22.2 の節に計画の番号か下書きの印かコードの名前がある');
  assert.ok(!/notion|aqua|typeless/i.test(sec), '0.22.2 の節に参考にしたアプリの名前がある');
  assert.ok(!/<[a-z]/i.test(sec) && !sec.includes('`'), '0.22.2 の節に生の HTML か「`」がある');
  assert.ok(!/\p{Extended_Pictographic}/u.test(sec), '0.22.2 の節に絵文字がある（AQ2212-13「絵文字は使わないで。」）');
  const src = ['src/renderer/app.html', 'src/main.js'].map(read).join('\n');
  for (const m of sec.matchAll(/［([^］]+)］/g)) assert.ok(src.includes(m[1]), `0.22.2 の節の［${m[1]}］が src/ に無い`);
  // 引いた画面の字はコードの字（カードの見出し・行の名前・状態の字・古いようですの頭）
  for (const w of ['AI との連携（MCP）', 'ChatGPT から読む（試しの機能）', '登録が古くなっています', 'ChatGPT（Codex）が古いようです。']) assert.ok(src.includes(w), `「${w}」が src/ に無い`);
  const title = (art('start/claude-mcp').match(/^title: (.+)$/m) || [])[1];
  assert.ok(sec.includes(`「${title}」`), '0.22.2 の節にヘルプの記事の題が無い');
});

test('Task G（0.22.2）: ヘルプ start/claude-mcp は Claude デスクトップと ChatGPT の両方の記事。題・前からの見出しの印・足した節がある。吹き出しの「ヘルプで詳しく見る」はこの記事を指し、8 番目の箇条の中身（登録・入れ直し・アンインストールの前・勝手に立ち上がるとき）がある', T, () => {
  const t = art('start/claude-mcp');
  assert.match(t, /^title: Claude や ChatGPT から議事録を読む・書き戻す（MCP）$/m);
  assert.match(t, /^updated: 2026-12-(?:1[2-9]|2\d|3[01])$/m);   // ハラスメントチェックの行を足して updated が進んだので、意図して緩めた
  // 前からの見出しの印（ほかの記事とアプリのリンクを保つ）と、足した見出しの印
  for (const id of ['what', 'pages', 'database', 'write', 'undo', 'prompts', 'closed', 'link', 'tips', 'register', 'unregister', 'reinstall', 'delete', 'trouble',
    'chatgpt', 'chatgpt-states', 'chatgpt-risk', 'send', 'stray-launch']) assert.ok(t.includes(` {#${id}}\n`), `start/claude-mcp に {#${id}} の見出しが無い`);
  // ほかの記事が指す見出しの印は、どれもこの記事にある
  for (const a of fs.readdirSync(path.join(ROOT, 'help', 'articles')).flatMap((c) => fs.readdirSync(path.join(ROOT, 'help', 'articles', c)).map((f) => `${c}/${f}`))) {
    for (const m of read(`help/articles/${a}`).matchAll(/claude-mcp\.md#([a-z-]+)/g)) assert.ok(t.includes(` {#${m[1]}}\n`), `${a} が指す #${m[1]} が start/claude-mcp に無い`);
  }
  // 吹き出しの 8 番目の箇条と、その「ヘルプで詳しく見る」の先
  const app = read('src/renderer/app.html');
  const pop = app.slice(app.indexOf('<div class="setpop" id="setPopMcp" hidden>'), app.indexOf('</div>\n            </div>', app.indexOf('<div class="setpop" id="setPopMcp" hidden>')) + 40);
  assert.ok(pop.includes('<li>登録・入れ直し・アンインストールの前にすることと、NaTsu が勝手に立ち上がるときは、下の「ヘルプで詳しく見る」にあります。</li>'), '吹き出しの 8 番目の箇条が変わった（この記事の節も見直す）');
  assert.ok(pop.includes('data-help="start/claude-mcp"'), '吹き出しの「ヘルプで詳しく見る」が start/claude-mcp を指していない');
  const before = sectionOf(t, '## 登録・入れ直し・アンインストールの前に {#reinstall}');
  for (const w of ['**登録・外す前:**', 'Claude デスクトップを終了してください（タスクトレイのアイコンからも）', '**NaTsu を入れ直す前:**', 'Claude デスクトップと ChatGPT のアプリを終了してください',
    '**アンインストールの前:**', '［登録を外す］ を押してから', 'NaTsu をアンインストールしても、AI のアプリの登録は外れません']) assert.ok(before.includes(w), `「登録・入れ直し・アンインストールの前に」に「${w}」が無い`);
  const stray = sectionOf(t, '## NaTsu が勝手に立ち上がるとき {#stray-launch}');
  for (const w of ['形の古い MCP の登録', '0.22.2 からは', '窓を出さずに終わります', '［登録し直す］', '［ChatGPT に登録し直す］', '`ELECTRON_RUN_AS_NODE=1`', '`%APPDATA%\\natsu\\engine.log`',
    '「2つ目の起動: …」', 'Teams の NaTsu のチャンネル']) assert.ok(stray.includes(w), `「NaTsu が勝手に立ち上がるとき」に「${w}」が無い`);
  // 記録の行の字は src/main.js の字（印 あり の形）
  const main = read('src/main.js');
  const STRAY = '起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 ';
  assert.ok(main.includes(`engineLog(\`${STRAY}\${process.env.NATSU_MCP === '1' ? 'あり' : 'なし'}）\`)`), 'main.js の守りの記録の行が変わった（ヘルプと README も直す）');
  assert.ok(stray.includes(`「${STRAY}あり）」`), '「NaTsu が勝手に立ち上がるとき」に守りの記録の行の字が無い');
  assert.ok(main.includes("engineLog(`2つ目の起動: ${lib.linkFromArgv(argv) !== null ? 'リンクあり' : 'リンクなし'}`);"), 'main.js の2つ目の起動の行が変わった');
});

test('Task G（0.22.2）: ヘルプの ChatGPT の節は、手順・行の状態と次の手・気をつけること・送られるものを書き、引いた字は app.html の字のまま', T, () => {
  const t = art('start/claude-mcp');
  // 点検の直し（M1）: 送られるものの注意は記事の頭（できることより前）。ChatGPT を使う人への飛び先の1行も頭に
  assert.ok(t.indexOf('## 送られるもの {#send}') < t.indexOf('## できること {#what}'), '送られるものの節が記事の頭に無い');
  assert.ok(t.slice(0, t.indexOf('## 送られるもの {#send}')).includes('**ChatGPT を使う人は:** [ChatGPT から読む](#chatgpt)・[行の状態と次の手](#chatgpt-states)・[ChatGPT で気をつけること](#chatgpt-risk)'), 'ChatGPT を使う人への飛び先の1行が頭に無い');
  const gpt = sectionOf(t, '## ChatGPT から読む（試しの機能） {#chatgpt}');
  for (const w of ['Windows の ChatGPT のデスクトップアプリ', 'ブラウザやスマホの ChatGPT では使えません', '試しの機能です', '情報システムの承認と、OpenAI の規約',
    '［ChatGPT（Codex）を入れる］', 'ChatGPT（Codex）の命令を使う', '要約に使わなくても要ります', '［ChatGPT に登録］', 'ChatGPT のアプリが動いていても押せます', '［登録を外す］',
    '控え', '新しい3つ', '起動のときには確かめません', '](summary/how-summaries.md#codex)']) assert.ok(gpt.includes(w), `ChatGPT の節に「${w}」が無い`);
  // 押した後の字は app.html の GPT_DONE・GPT_GONE のまま
  for (const k of ['GPT_DONE', 'GPT_GONE']) assert.ok(gpt.includes(`「${appConst(k)}」`), `ChatGPT の節に ${k} の字が無い`);
  // 行の状態の表の左の欄は、app.html の GPT_SHORT の字（確かめています… のほか。2つずつまとめた行もある）
  const states = sectionOf(t, '### 行の状態と次の手 {#chatgpt-states}');
  const left = states.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| 行の状態') && !l.startsWith('| ---')).flatMap((l) => l.split(' | ')[0].slice(2).split('・'));
  const shorts = ['none', 'same', 'stale', 'stale-env', 'off', 'other', 'error', 'old', 'nocodex', 'home-relative', 'home-missing'].map((k) => appTableText('GPT_SHORT', k));
  assert.deepStrictEqual([...new Set(shorts)].sort(), [...new Set(left)].sort(), '行の状態の表の字が app.html の GPT_SHORT と合わない');
  assert.ok(states.includes('NaTsu の設定を開き直します'), '「NaTsu の設定を開き直し」（ST-R7）が無い');
  const risk = sectionOf(t, '### ChatGPT で気をつけること {#chatgpt-risk}');
  for (const w of ['ChatGPT（Codex）（要約で使うコマンド）と IDE の拡張（プログラムを書く道具に入れた Codex）からも', 'Codex は PC のファイルやコマンドも扱えます', '分けることはできません',
    'タスクにする・白紙のページを作る・書き足す・データベースに行を足すの4つを、聞かずに書きます', '頼みや URL に従ってしまうことがある', '［AI の変更を戻す］', '既定に戻ります']) assert.ok(risk.includes(w), `気をつけることに「${w}」が無い`);
  const send = sectionOf(t, '## 送られるもの {#send}');
  for (const w of ['Claude なら Anthropic、ChatGPT なら OpenAI へ送られます', 'メモ（画像も）', 'オフラインモードで録った会議も同じです', 'モデルの学習（改善）に使わない設定']) assert.ok(send.includes(w), `送られるものに「${w}」が無い`);
  // 書き戻しの節: 道具は2つの AI で同じ・Claude は聞く・ChatGPT は4つを聞かずに書く・「AI」の字（作成者と最終更新者も）・議事録の上の行
  const write = sectionOf(t, '## AI から書き戻す {#write}');
  for (const w of ['使える道具は同じです', 'Claude デスクトップは、書く道具を使う前に', '[ChatGPT で気をつけること](#chatgpt-risk)', '「要約: AI（書き戻し）」',
    '「AI が「題名」を書き換えました（要約を書き戻した）」', '「AI が書き換えたので、打ちかけの文は入りませんでした」', '従うかは AI 次第']) assert.ok(write.includes(w), `書き戻しの節に「${w}」が無い`);
  // 「要約: AI（書き戻し）」は src/mainlib.js の routeLabel の字
  assert.ok(read('src/mainlib.js').includes('要約: AI（書き戻し）'), 'mainlib の書き戻した要約の行の字が変わった');
});

test('Task G（0.22.2）: Claude デスクトップの行の古い登録の字（短い字・起動の知らせ）は app.html と main.js の字のまま。古い Codex の「古いようです」も app.html の字', T, () => {
  const t = art('start/claude-mcp');
  assert.strictEqual(appTableText('MCP_SHORT', 'stale'), '登録が古くなっています');
  // 点検の直し（H1）: NaTsu のボタンで登録した古い登録は、Claude デスクトップが動いていれば mcpFix の知らせ（src/main.js の checkMcpRegistration・mcp-config の autoPlan）。
  // mcpStale は、NaTsu の登録の印が無い（手で足したなど）か、書けないとき。どちらの字もコードの字のまま
  const main = read('src/main.js');
  const un = sectionOf(t, '## 外す・登録が消えたとき（Claude デスクトップ） {#unregister}');
  for (const k of ['mcpFix', 'mcpStale']) {
    const m = main.match(new RegExp(`${k}: '([^']+)'`));
    assert.ok(m, `main.js に ${k} が無い`);
    assert.ok(un.includes(`「${m[1]}」`), `外す・登録が消えたときに ${k} の字が無い`);
  }
  assert.ok(main.includes("if (running !== false) { notice(NOTICE.mcpFix); return; }") && main.includes("if (plan === 'notice-stale') { notice(NOTICE.mcpStale); return; }"), '起動のときの知らせの分け方が変わった（ヘルプも直す）');
  assert.ok(un.indexOf('NaTsu のボタンで登録していない登録（自分で手で足したときなど）と、設定ファイルを書けないときは') > un.indexOf('「Claude デスクトップへの登録を直します。'), '手で足した登録の知らせの段が無い');
  assert.ok(un.includes('NaTsu を別の場所に入れ直したときも同じです（Claude デスクトップが終了していれば起動のときに自動で直し、動いていれば知らせます）。'), '入れ直したときの文（0.10.1 R12）が無い');
  const tr = sectionOf(t, '## つながらないとき {#trouble}');
  // 点検の直し（L1）: 「登録が消えています」は Claude デスクトップの行だけの状態（app.html の MCP_SHORT.gone。ChatGPT の行には無い）
  assert.ok(tr.includes('Claude デスクトップの行が「登録が古くなっています」か「登録が消えています」なら') && tr.includes('ChatGPT の行が「登録が古くなっています」なら') && !t.includes('登録の場所が古くなっています'), 'つながらないときの状態の字が今の字でない');
  assert.strictEqual(appTableText('MCP_SHORT', 'gone'), '登録が消えています');
  assert.ok(tr.includes('README の「つながらないとき（ChatGPT）」'), 'つながらないときに README の ChatGPT の手順への案内が無い');
  const how = art('summary/how-summaries');
  assert.match(how, /^updated: 2026-12-12$/m);
  assert.ok(how.includes(`「${appConst('CODEX_SEEN_OLD')}」`), 'how-summaries に「古いようです」の字（app.html の CODEX_SEEN_OLD）が無い');
  assert.ok(how.includes('ChatGPT（Codex）が古いと分かったときは、［ChatGPT（Codex）を入れる］ が出ます（0.22.2 から）'), 'how-summaries に古い Codex の［入れる］が無い');
});

test('Task G（0.22.2）: ヘルプ・INSTALL・README に、前の字（Claude の変更を戻す・Claude（本人）・Claude との連携（MCP）・登録の場所が古く・ゴミ箱のページは Claude に出ません）と経路の行の絵文字が残らない。見出しの印 #claude は保ち、見出しの字は「AI」', T, () => {
  const dir = path.join(ROOT, 'help', 'articles');
  const files = fs.readdirSync(dir).flatMap((c) => fs.readdirSync(path.join(dir, c)).map((f) => `help/articles/${c}/${f}`)).concat(['INSTALL.md', 'README.md', 'help/site.json']);
  for (const f of files) {
    const t = read(f);
    for (const old of ['Claude の変更を戻す', 'Claude の変更の控え', 'Claude（本人）', 'Claude との連携（MCP）', '登録の場所が古く', 'ゴミ箱のページは Claude に出ません', 'Claude から議事録を読む・書き戻す（MCP）」']) {
      assert.ok(!t.includes(old), `${f} に前の字「${old}」が残っている`);
    }
    assert.ok(!/[☁🖥✨🤖]️? ?(?:文字起こし|要約):/u.test(t), `${f} に経路の行の絵文字が残っている（AQ2212-15）`);
  }
  for (const [ref, head] of [['find/database', '## AI から読む・足す・直す {#claude}'], ['find/delete-and-backups', '## AI の変更の控え {#claude}'], ['start/what-natsu-does', '## AI から読む {#claude}']]) {
    const t = art(ref);
    assert.ok(t.includes(`\n${head}\n`), `${ref} に「${head}」が無い`);
    assert.match(t, /^updated: 2026-12-(?:1[2-9]|2\d|3[01])$/m, `${ref} の updated を直していない`);   // ハラスメントチェックの行を足して updated が進んだので、意図して緩めた
  }
  assert.ok(art('find/database').includes('作成者・直した行の最終更新者は「AI」と出ます'), 'find/database の作成者の名前が「AI」でない');
  assert.ok(read('src/dbModel.js').includes("claude: 'AI'"), 'dbModel の作成者の名前が変わった（ヘルプも直す）');
  for (const ref of ['find/delete-and-backups', 'start/claude-mcp']) assert.ok(art(ref).includes('ゴミ箱のページは、AI（Claude や ChatGPT）には出ません'), `${ref} のゴミ箱の字が画面の注と違う`);
  assert.ok(read('src/renderer/app.html').includes('ゴミ箱のページは、戻すまで一覧と検索と、AI（Claude や ChatGPT）には出ません'), '画面のゴミ箱の注が変わった（ヘルプも直す）');
  // メモの画像の送り先（ChatGPT に登録すると OpenAI へも渡る）
  const memo = art('summary/edit-summary');
  assert.ok(memo.includes('頼まれたときの AI のアプリ（Claude デスクトップなら Anthropic、ChatGPT なら OpenAI）') && !memo.includes('送る先は Claude（Anthropic）だけ'), 'メモの画像の送り先が ChatGPT の登録に合っていない');
  // カードの名前
  assert.ok(art('settings/appearance').includes('・AI との連携（MCP）・'), 'settings/appearance のカードの名前');
});

test('Task G（0.22.2）: INSTALL に ChatGPT の任意の節・入れ直しとアンインストールの前・困ったときの行。README に ChatGPT の節（つながらないときの mcp_connection_sharing は実機で確かめていないと書く）と「NaTsu が勝手に立ち上がるとき」', T, () => {
  const ins = read('INSTALL.md');
  const claude = sectionOf(ins, '## （任意）Claude から議事録を読む・書き戻す');
  assert.ok(claude.includes('「AI との連携（MCP）」の行「Claude デスクトップから読む」で［Claude デスクトップに登録］') && claude.includes('［AI の変更を戻す］'), 'INSTALL の Claude の節が今の字でない');
  const gpt = sectionOf(ins, '## （任意・試しの機能）ChatGPT から議事録を読む・書き戻す');
  assert.ok(ins.indexOf('## （任意・試しの機能）ChatGPT から議事録を読む・書き戻す') > ins.indexOf('## （任意）Claude から議事録を読む・書き戻す'), 'INSTALL の ChatGPT の節が Claude の節の後に無い');
  for (const w of ['Windows の ChatGPT のデスクトップアプリ', '情報システムの承認と OpenAI の規約', '［ChatGPT（Codex）を入れる］', '要約に使わなくても要ります', '［ChatGPT に登録］',
    'ChatGPT のアプリを終了して、起動し直します', 'OpenAI へ送られます', 'ChatGPT（Codex）（要約で使うコマンド）と IDE の拡張からも', '（ほかの人の発言も）', '4つを、聞かずに書きます', '［登録を外す］']) assert.ok(gpt.includes(w), `INSTALL の ChatGPT の節に「${w}」が無い`);
  const re = sectionOf(ins, '## 入れ直し（0.3.0 から）');
  for (const w of ['入れ直し・アンインストールの前に、Claude デスクトップを終了してください', 'ChatGPT のアプリも終了してください（0.22.2 から。ChatGPT（Codex）や IDE の拡張を使っているときは、それも）', '行ごとに［登録を外す］を押してください']) assert.ok(re.includes(w), `INSTALL の入れ直しに「${w}」が無い`);
  assert.ok(sectionOf(ins, '## 困ったときは').includes('| NaTsu を閉じても、数分おきに NaTsu が勝手に立ち上がる |'), 'INSTALL の困ったときはに勝手に立ち上がる行が無い');
  const r = read('README.md');
  const rg = sectionOf(r, '### ChatGPT から議事録を読む（MCP。試しの機能）');
  assert.ok(rg && r.indexOf('### ChatGPT から議事録を読む（MCP。試しの機能）') > r.indexOf('### Claude から議事録を読む（MCP）'), 'README に ChatGPT の節が Claude の節の後に無い');
  for (const w of ['`codex mcp add`', '`%USERPROFILE%\\.codex\\config.toml`', '`[mcp_servers.natsu]`', '`CODEX_HOME`', '`config.toml.natsu-<時刻>.bak`', '新しい3つ', '`ELECTRON_RUN_AS_NODE=1`・`NATSU_MCP=1`・`NATSU_DATA_DIR`',
    'Claude デスクトップの登録と同じ形', 'IDE の拡張は、同じ設定ファイルを読みます', '`make_task`（タスクにする）・`create_page`（白紙のページを作る）・`append_to_page`（書き足す）・`add_database_row`（データベースに行を足す）',
    'OpenAI へ送られます', '既定に戻ります', '起動のときは確かめません', '#### つながらないとき（ChatGPT）', '`codex mcp get natsu --json`', "「No MCP server named 'natsu' found.」",
    '`[features]` に `mcp_connection_sharing = false`', '**この効き目は、まだ実機で確かめていません。**']) assert.ok(rg.includes(w), `README の ChatGPT の節に「${w}」が無い`);
  const st = sectionOf(r, '### NaTsu が勝手に立ち上がるとき');
  for (const w of ['`ELECTRON_RUN_AS_NODE=1` の無い登録', '`%APPDATA%\\natsu\\engine.log`', '「起動: MCP の登録から窓のある形で起こされたので、何もせずに終わりました（mcp-stray・印 あり）」',
    '「起動: NaTsu <版>・引数なし（サインイン時の自動起動: 入）」', '「2つ目の起動: リンクあり」か「2つ目の起動: リンクなし」', '［登録し直す］', '［ChatGPT に登録し直す］']) assert.ok(st.includes(w), `README の「NaTsu が勝手に立ち上がるとき」に「${w}」が無い`);
  // 引いた記録の字は main.js の字（起動の1行の形と、その字の表。0.22.3 SU-C で意図して「サインイン」を足した）
  const main = read('src/main.js');
  assert.ok(main.includes("const LAUNCH_SHAPE_TEXT = Object.freeze({ none: '引数なし', link: 'リンク', login: 'サインイン', other: 'そのほか' });") && main.includes("（サインイン時の自動起動: ${settings.autoLaunch ? '入' : '切'}）"), 'main.js の起動の1行が変わった（README も直す）');
  // README の Claude の節の入れ直しの1文（0.10.0 G-1 の字）と、アンインストールの前の［登録を外す］
  assert.ok(sectionOf(r, '### Claude から議事録を読む（MCP）').includes('アンインストールの前は、「AI との連携（MCP）」の行ごとに［登録を外す］を押してください'), 'README にアンインストールの前の［登録を外す］が無い');
});

test('Task G（0.22.2）: 設計書の版の表の 0.22.0 の欄に「直しの版 0.22.2」（後ろは 1.0.0 の欄のまま）・D220〜D226・MR2・RF65・MR8・D202・D177・D210・Q5 の書き添え。計画に AQ2212-16・Task G の裁定・案内の字の一覧', T, () => {
  const d = read('docs/plans/natsu-design.md');
  const lines = d.split('\n');
  const ver = lines.find((l) => l.startsWith('| 版 | 0.1.0'));
  // 0.22.3 Task G（計画 docs/plans/2026-12-13-0.22.3.md の Task G）で意図して変えた: 0.22.0 の欄の「D220〜D226」の後ろに「直しの版 0.22.3: …」が続く（後ろは 1.0.0 の欄のまま）
  assert.ok(/直しの版 0\.22\.1: [^|]*D216 の書き添え。直しの版 0\.22\.2: [^|]*`docs\/plans\/2026-12-12-0\.22\.2\.md`[^|]*D220〜D226[。）][^|]* \| 1\.0\.0 \|/.test(ver), '版の表の 0.22.0 の欄に直しの版 0.22.2 が無い');
  const head = lines.find((l) => l.startsWith('| 回 | 0a'));
  assert.strictEqual(head.split('|').length, ver.split('|').length, '版の表の見出しと版の行の欄の数が違う');
  const sec = d.slice(d.indexOf('## 利用者が決めたこと（ChatGPT から読む・書き戻す。直しの版 0.22.2。2026-12-12）'), d.indexOf('\n## 作り方（Superpowers の進め方。すべての回で必ず使う）'));
  assert.ok(sec.length > 100 && d.indexOf('## 利用者が決めたこと（試しの版 0.22.0。') < d.indexOf('## 利用者が決めたこと（ChatGPT から読む'), '設計書に 0.22.2 の節が 0.22.0 の節の後に無い');
  for (const [n, aq] of [['D220', 'AQ2212-1「'], ['D221', 'AQ2212-1b「'], ['D222', 'AQ2212-2「'], ['D223', 'AQ2212-4「'], ['D224', 'AQ2212-7「'], ['D225', 'AQ2212-8「'], ['D226', 'AQ2212-15「']]) {
    const row = lines.find((l) => l.startsWith(`| ${n} |`));
    assert.ok(row && sec.includes(row), `設計書の 0.22.2 の節に ${n} が無い`);
    assert.strictEqual(row.split('|').length, 5, `${n} の行の欄の数`);
    assert.ok(row.includes(aq), `${n} に持ち主の答え ${aq} が無い`);
  }
  assert.strictEqual(lines.filter((l) => /^\| D215 \|/.test(l)).length, 0, 'D215 は 1.0.0 の計画のために空けたまま');
  for (const [k, w] of [['MR2', '`ttlMs`'], ['RF65', '`cacheScope`'], ['MR8', '「AI との連携（MCP）」'], ['D202', '0.22.2 の書き添え'], ['D177', '［AI の変更を戻す］'], ['D210', 'AQ2212-15'], ['Q5', 'ChatGPT も使う']]) {
    const row = lines.find((l) => l.startsWith(`| ${k} |`));
    assert.ok(row && row.includes(w), `${k} に 0.22.2 の書き添え（${w}）が無い`);
  }
  const plan = read('docs/plans/2026-12-12-0.22.2.md');
  assert.ok(plan.split('\n')[2].includes('Task M・P・O・L・C・A・G を作った'), '計画の今の状態が Task G の後でない');
  assert.ok(plan.includes('| AQ2212-16「0.22.2 の字の OK」') && plan.includes('「この字でよい（おすすめ）」（2026-12-12）'), '計画に AQ2212-16 の答えが無い');
  for (const h of ['\n## 作ったときの裁定（Task G。2026-12-12）\n', '\n### 作ったときに見つけた食い違い（Task G）\n', '\n## 0.22.2 の案内の字の一覧（持ち主の OK 待ち）\n']) assert.ok(plan.includes(h), `計画に「${h.trim()}」が無い`);
  for (let i = 1; i <= 10; i++) assert.ok(plan.includes(`**TG222-R${i}（`), `計画に TG222-R${i} が無い`);
  // 案内の字の一覧の CHANGELOG は、CHANGELOG の節と同じ字
  const list = plan.slice(plan.indexOf('\n## 0.22.2 の案内の字の一覧（持ち主の OK 待ち）\n'), plan.indexOf('\n### B. ヘルプ'));
  const cl = read('CHANGELOG.md');
  const body = cl.slice(cl.indexOf('## natsu-v0.22.2'), cl.indexOf('\n## natsu-v0.22.1')).split('\n').filter((l) => l.trim());
  for (const l of body) assert.ok(list.includes(`> ${l}`), `案内の字の一覧の CHANGELOG に「${l.slice(0, 30)}…」が無い`);
});
