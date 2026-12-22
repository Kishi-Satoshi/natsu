# 売る前の3つの直し — NaTsu のライセンスの名乗り・部品の著作権の行・Claude の API キー（第2版。2026-12-22）

> **今の状態（2026-12-22）: 第2版（別のモデルの点検を受けて直した。下の「点検の結果」）。持ち主の承認の前。** 落ちるテストを含め、まだ何も作らない。

## 持ち主の頼み（そのまま）

- 「ちなみにこのNaTsuを商用として販売しても問題ないですか？OSSを使ってますが。」（2026-12-22）
- 「ライセンス表記、OSS の表記漏れ、Claude の API キーへの対応はこちらで直せます。進めますか？→お願いします」（2026-12-22）

**読み方:** 直すのは3つだけ。(1) 配る物が自分を「MIT」と名乗るのをやめる。(2) 文字起こしのエンジンに入っている部品の、足りない著作権の行を足す。(3) Claude Code が API キーなどで動く設定の人も、要約を作れるようにする。

**この計画に入れないこと（持ち主がまだ決めていない）:** ソースと配布のリポジトリを公開のままにするか・もう配った版の扱い・売るときの使用許諾（契約書）・Anthropic／OpenAI／Notion の規約の確かめ（とくに下の F13）・`vcomp140.dll`（Microsoft の実行の部品）を売る物に入れてよいか・ChatGPT（Codex）の API キー。**この3つを直しても「売ってよい」にはならない。**

## 調べた結果（`lane/220` の `32132103`）

| # | 調べたこと | 分かったこと |
| --- | --- | --- |
| F1 | NaTsu の名乗り | `package.json` の `"license": "MIT"`。配った 0.22.2 のインストーラーの中の `resources/app/package.json` にも同じ字（取り出して見た）。LICENSE のファイルは無い |
| F2 | 配る物に入る道 | インストーラーは `build.files` の `src/**/*` と `package.json`、更新の zip は `src` と `package.json` だけ（`release.yml`）。根元に置いた LICENSE はどちらにも入らない。`src/licenses/` に置けば両方に入る |
| F3 | エンジンの zip の表記 | `whisper-server.exe` に入る cpp-httplib と nlohmann/json は、名前と「MIT」だけで著作権の行が無い。MIT は著作権の行と許諾の文を写しに含めることを求める |
| F4 | whisper.cpp のソース（ピンの commit `d1be6fde`）を読み直した | 著作権の行が要る部品は2つより多い（下の「部品の表」）。最初の返事の「2件」は少なかった |
| F5 | エンジンの zip は直せるか | 配る側は公開した後に資産を置き換えられず、アプリは zip と中のファイルの SHA-256 を照らす。zip を直すには札とピンを新しくし、全員が約 20MB を落とし直す |
| F6 | PC に置く写し | `engine-install.js` の `writeNotices` が `THIRD-PARTY-NOTICES.txt` を書く。書くのは取り込みが済んだときだけなので、もう取り込んだ PC では、アプリを更新しても古いまま |
| F7 | Claude Code の規約（https://code.claude.com/docs/en/legal-and-compliance 。2026-12-22 に読んだ） | 製品の中で動かすときは「本体に組み込まれたログインの方法（Claude のアカウント・利用者自身の API キーを含む）を外したり、止めたり、制限したりしてはならない」。使った分は利用者自身の契約で払う形に限る |
| F8 | 今の NaTsu | `childEnv` が `ANTHROPIC_`・`CLAUDE_CODE_USE_`・`CLAUDE_CODE_OAUTH_` で始まる変数を外し、`parseAuthStatus` が `claude.ai` のほかを断る（RF25）。F7 とぶつかる見込みが高い |
| F9 | 認証の順（https://code.claude.com/docs/en/authentication 。同日） | `-p` では `ANTHROPIC_API_KEY` があれば、確かめなしに必ずそれを使う。クラウドの提供元・`ANTHROPIC_AUTH_TOKEN`・API キー・`apiKeyHelper` は、どれも Claude のログインより先 |
| F10 | `claude auth status` の答え（2.1.355 を作業環境の空の設定で、偽の値を入れて試した） | `api_key`（`apiKeySource: "ANTHROPIC_API_KEY"`）・`api_key_helper`・`third_party`（`apiProvider: "bedrock"` など）・`oauth_token`。`ANTHROPIC_AUTH_TOKEN` と `CLAUDE_CODE_OAUTH_TOKEN` はどちらも `oauth_token` で、見分けられない。`~/.claude/settings.json` の `env` に置いたキーは、変数を外しても `api_key` になる |
| F11 | `--safe-mode`（https://code.claude.com/docs/en/cli-reference 。同日） | 「認証・モデルの選び・組み込みの道具・許可はふつうに働く」。API キーでも今の守りの引数をそのまま使える |
| F12 | つながりの確かめ | 要約の前に `https://api.anthropic.com/` へ届くかを見る（`summaryReach`）。Bedrock などや社内の窓口だけに通す PC では、届かずに「要約待ち」のままになる |
| F13 | F7 と同じ資料のほかの条件 | 製品の中で動かすには Anthropic の Commercial Terms of Service への同意が要る。第三者の製品が Claude.ai のログインを出すことや、プランの資格で要求を通すことは認めない、とある。NaTsu は本体を利用者が入れ、ログインの窓も本体のものだが、売る製品でこれが当てはまるかは資料だけでは決められない。Anthropic に問い合わせる（持ち主が受け持つ C4） |
| F14 | キーを作らない Console のログイン（F9 の資料。Claude Code 2.1.242 から） | プランでなく、API の従量課金。「Anthropic profile」という別のフォルダの札に入る。形を真似た偽の札で試すと `auth status` は `oauth_token`（`claude.ai` ではない）。`ANTHROPIC_CONFIG_DIR` を空のフォルダに向けると、この札は使われない（`none` になった） |
| F15 | プランのログインが切れたとき（F9 の資料） | ほかの札（F14 の札など）が残っていれば、要求はそちらで通り、請求もそちらへ行く。偽の札で試すと、`auth status` は切れた後も `claude.ai` と出た。**今の NaTsu にもある穴** |
| F16 | 窓口の住所（`ANTHROPIC_BASE_URL`） | 環境に置いても `settings.json` の `env` に置いても、`auth status` のどの欄にも出ない。`settings.json` に置いたキーも、環境のキーと同じ `apiKeySource: "ANTHROPIC_API_KEY"` |
| F17 | `runChild` の使い手 | `src/codex-cli.js` と `src/codex-mcp.js` も使う。中で必ず `childEnv`（Claude の変数を外す）を通る |

確かめていないこと: 本物の API キー・Bedrock・Vertex・Foundry・社内の窓口・Console のログインでの `auth status` と `-p`（F10・F14〜F16 は、偽の値を使った 2.1.355 の結果）。Windows での同じ試し。

**Notion の動き:** この頼みは Notion に寄せる話ではない。

## 持ち主の試作から参考にしたこと

`natsu-design.md` の「保存の土台」の2つの表と `2026-11-04-160.md` の表を読み直した。どれも保存・同期・画面の形の話で、この3つの直しに使うものは無い。

## 決めたこと（案）

### A. NaTsu の名乗り

1. `package.json` の `license` を `"SEE LICENSE IN src/licenses/NaTsu.txt"` にする（独自の許諾を指す npm の書き方。npm の説明ではファイルはパッケージの根元に置く形だが、根元だと配る物に入らない。npm には出さないので害は無い）。
2. `src/licenses/NaTsu.txt` を新しく置く。F2 のとおり、インストーラーにも更新の zip にも入る。字の案:

   > NaTsu の使用について
   >
   > NaTsu のプログラム・画面・文書の権利は、NaTsu の権利者にあります。
   > 権利者または権利者が認めた配布元から NaTsu の使用を認められた方は、認められた範囲で使えます。それを超える複製・改変・再配布・販売には、権利者の許しが要ります。
   >
   > NaTsu に含まれる、または NaTsu が取り込む第三者のソフトウェア・モデル・素材には、それぞれのライセンスが当てはまります。この文は、それらのライセンスで認められた権利を狭めません。
   > この文は、これより前に別の条件で受け取った版に認められた権利を取り消すものではありません。

3. 権利者の名前は書かない（だれの物かがまだ確かでない。リポジトリに会社や人の名前を書かない決まりもある）。失うもの: この文だけでは、だれに許しを求めればよいかが分からない。売る前に、権利者が決まったら書き足す。`author` の字は今のまま。
4. README に「ライセンス」の節（3行）を足し、`src/licenses/NaTsu.txt` と `page-icons.txt` を指す。
5. この文は契約書ではない。売るときの使用許諾は、弁護士が見た文に差し替える。

### B. 部品の著作権の行

6. `engine-manifest.js` の whisper のエンジンの項目に `parts`（名前・ライセンス・著作権の行の並び）を足す。`url`・`size`・`sha256`・`files` は変えない（落とし直しは起きない）。
7. `writeNotices` は、その項目の下に「中の部品」として `parts` を1つずつ書く。許諾の文（MIT）と Apache License 2.0 の全文は、今の「最後に1回だけ」の形で足す。Apache の部品があれば、項目が MIT でも全文を足す。
8. **もう取り込んだ PC:** 字を作る所を `noticesText(manifest)` に分け、`refreshNotices` を足す。起動の後、今のピンのエンジンが取り込み済みで、写しの字が違うときだけ書き直す。書けなくても起動と録音は止めない（記録に符号だけ）。
9. `whisper-vulkan.yml` の表記の字にも同じ部品を足す（次に zip を作り直すときのため）。**今の zip は作り直さず、zip を配っているリリースのページの説明に足りない行を書き足す（AQC-2 の答え）。**NaTsu を使う人の PC には、項目 7 の写しで全部の行がそろう。zip の中の写し（508 バイト）は足りないまま残る。

**部品の表**（字はソースの行のとおり。作るときに1字ずつ照らす）

| 部品 | ライセンス | 著作権の行 |
| --- | --- | --- |
| cpp-httplib 0.20.0 | MIT | Copyright (c) 2025 Yuji Hirose. All rights reserved. |
| nlohmann/json 3.11.2 | MIT | 2013-2022 Niels Lohmann／2008-2009 Björn Hoehrmann／2009 Florian Loitsch／2016-2021 Evan Nemerson／2018 The Abseil Authors |
| nlohmann/json の中の Abseil の部分 | Apache-2.0（ソースの注のとおり） | 2018 The Abseil Authors |
| YaRN（`ggml-cpu` の `ops.cpp`） | MIT | Copyright (c) 2023 Jeffrey Quesnelle and Bowen Peng |
| stb_vorbis | MIT かパブリック ドメイン | Copyright (c) 2017 Sean Barrett |
| miniaudio | MIT-0 かパブリック ドメイン | Copyright 2025 David Reid |
| Vulkan-Headers・Vulkan-Hpp（`ggml-vulkan.dll`） | Apache-2.0 か MIT（MIT を選ぶ） | Copyright 2015-2026 The Khronos Group Inc. |
| SPIRV-Headers の `spirv.hpp`（同じ） | MIT の形（許諾の文が標準の MIT と少し違う） | Copyright (c) 2015-2024 The Khronos Group Inc.（ファイルの頭は 2014-2024） |

- Khronos の3つは、zip を作った Vulkan SDK 1.4.357.0 の札（`vulkan-sdk-1.4.357.0`）のファイルで確かめた。
- SPIRV-Headers の許諾の文は `MIT.txt` では足りないので、`src/licenses/SPIRV-Headers.txt` に全文を置いて足す。
- ggml の半精度の数の変換は、ソースに参考にした先の URL だけがあり、著作権の行が無い。書ける行が無いので表に入れない。
- Mozilla の llamafile の部分は、既定で切られていて入っていない。

### C. Claude の API キー

10. **決まりを改める（AQC-1。持ち主の決定 D2 を変える）。** D2（2026-10-18 の持ち主の決定）は「各自の Claude のサブスクリプションで行う・API キーなどの環境変数を子に渡さない」。これと RF25・C4・「全体を通して守ること」を、「**知らないうちに従量課金にしない**。利用者がはっきり選べば、Claude Code のどのログインの方法でも要約を作る」に替える。守りの目的は残す。
11. **順は「Claude のプランが先」**（AQC-1）。`resolveClaudeAuth` を足し、要約・確かめのどちらも同じ道を通す。
    1. 今と同じく変数を外して `auth status` を読む。`claude.ai` なら**プランの道**で作る。この道では、`auth status` にも `-p` にも `ANTHROPIC_CONFIG_DIR` を NaTsu の空のフォルダ（`userData/claude-noprofile`）に向けて渡し、従量課金の札へ落ちないようにする（F15 の穴を塞ぐ）。このとき、残っている印（項目 13）を消す。
    2. 従量課金の側を見に行くのは、**答えの JSON が読めて、`loggedIn` が `false` か、`authMethod` が `claude.ai` のほかの字だったときだけ**。見つからない・時間切れ・古い版・読めない答えは、終わりの番号が何でも、その理由で終わる。
    3. 見に行くときは、変数も `ANTHROPIC_CONFIG_DIR` も利用者のままで、もう一度 `auth status` を読む。ログインしていなければ、今の「ログインしていない」。ここで `claude.ai` と出たら、おかしい答えとして `unknown` で終わる。
    4. ほかの方法なら印と照らす。同じなら `-p` を同じ環境で呼ぶ。違うか無ければ、呼ばずに `paid-confirm` を返す。
12. **プランで失敗しても、従量課金へは回さない。** 上限・ログイン切れ・混み合いは、今の文のまま。プランのログインが外れたときも、前の印は項目 11-1 で消えているので、必ず聞き直す。
13. **印:** 設定に `claudePaidOk`（文字。既定 `''`。main だけが書く）を足す。中身は `authMethod`・`apiProvider`・`apiKeySource` と、窓口の住所の変数（名前が `ANTHROPIC_` で始まり `_BASE_URL` で終わるもの）の名前とホスト名を合わせた SHA-256 の先頭 16 字を `|` でつないだもの。キー・キーの一部・キーのハッシュ・住所そのものは持たない。どれかが変われば聞き直す。`authMethod` などは外のプロセスの字なので、英数字と `._-` の 40 字までに限り、外れる字は `other` にする（記録に書くときも同じ）。
    失うもの: 同じ置き場所のキーが別のキーに替わったこと、キーの置き場所が環境から `settings.json` に替わったこと、`settings.json` の中の住所が替わったことは、分からない（F16）。
14. **受け付ける方法:** `api_key`・`api_key_helper`・`oauth_token`・`third_party` と、これから増える知らない方法も、ログイン済み（終わりの番号 0・`loggedIn` が真）なら同じ扱い（聞いてから使う）。`oauth_token` は、`claude setup-token` のプランの札のことも、従量課金の札のこともあり、見分けられない。字でもそう言う。
15. **外し続ける変数:** `CLAUDE_CODE_SIMPLE` と `ELECTRON_RUN_AS_NODE` は、どの道でも外す（ログインの方法ではない）。ログインの窓と入れる窓も、今のまま変数を外す。
16. **つながりの確かめ**（要約の前と、要約待ちの見回りの2か所。`claudeReach()` の1つに寄せる。Codex を選んだ人は今のまま）
    1. 印があれば、`net.isOnline()`（PC がネットにつながっているか）だけを見る。
    2. 印が無ければ、今のとおり `api.anthropic.com` へ届くかを見る。
    3. 届かないのに PC はネットにつながっているときは、項目 11-1 の `auth status` を読む（15 分覚える）。`claude.ai` でないと分かれば「届く」として先へ進め、`paid-confirm` か「ログインしていない」の字を出す。今は、社内の窓口だけの PC で理由が出ないまま「要約待ち」が続く。
    失うもの: 印のある人は、窓口が落ちているとき「要約待ち」でなく失敗の字になり、自動では作り直さない。
17. **失敗の分け方（従量課金の道だけ）:** 401・「Invalid API key」・「disabled API key」は `key-bad`、「Credit balance is too low」・「monthly spend limit」は `credit`、429 は `rate`。どれも要約待ちに戻さず、理由の字を出して止める（15 分ごとに試し続けて料金や回数を使わない）。「Overloaded」（混み合い）だけは今の道。プランの道の分け方は変えない。
18. **記録:** `engine.log` には道（プラン／プランのほか）と、項目 13 で絞った方法の名前だけ。キーと窓口の住所は書かない。
19. **NaTsu にキーを入れる欄は作らない。** キーは Claude Code の側で持つ。NaTsu は読まない・しまわない。
20. **受け渡す形:**
    - `claude-cli.js`: `resolveClaudeAuth({ cmd, spawn, cwd, env, paidOk, emptyConfigDir })` → `{ ok: true, lane: 'plan' | 'paid', method, env, mark }` か `{ ok: false, code, method, mark }`。
    - `runChild` に `keepEnv`（既定 `false`）を足す。`true` のときだけ、渡した `env` をそのまま使う。Codex の側は渡さないので、今のまま変数が外れる（F17）。
    - IPC: `claude:paid-allow`（引数なし。main がその場で読み直した方法だけを印にする。画面から方法の字を受け取らない）と `claude:paid-clear`（引数なし）。`claude:status` の答えに `lane` と `paidLabel` を足す。

### 画面に新しく出す字（案）

〈方法〉は `auth status` から出す: 「API キー」（`api_key`・`api_key_helper`）・「Amazon Bedrock」「Google Cloud」「Microsoft Foundry」（`third_party` の提供元）・「トークン」（`oauth_token`）・「Claude のプランのほかのログイン」（どれでもないとき）。

| 所 | 字 |
| --- | --- |
| 設定の状態（選ぶ前） | Claude Code は〈方法〉で動く設定です。使った分の料金がかかることがあります。［このログインで要約を作る］を押すと、録音の後の自動の要約と［Claude Code を確かめる］にも、このログインを使います。Claude のプランで作るときは［Claude Code にログイン］を押してください。 |
| 設定の状態（選ぶ前。トークンのとき） | Claude Code はトークンで動く設定です。Claude のプランの分か、使った分の料金がかかるかは、NaTsu からは分かりません。（この後は上と同じ） |
| 設定のボタン（選ぶ前だけ） | ［このログインで要約を作る］ |
| 設定の状態（選んだ後） | 〈方法〉で要約を作ります。使った分の料金がかかることがあります。 |
| 設定のボタン（選んだ後だけ） | ［このログインを使うのをやめる］ |
| 要約の欄（選ぶ前） | Claude Code が〈方法〉で動く設定のため、要約をまだ作っていません。使った分の料金がかかることがあります。［設定］→［要約］でどのログインで作るかを選んでから、［要約を生成］を押してください。 |
| 要約の欄（`key-bad`） | 〈方法〉のログインが使えないため、要約を作れませんでした。キーやログインの設定を確かめてから、［要約を生成］を押してください。 |
| 要約の欄（`credit`） | Claude の API の残高が足りないか、支払いの上限に達したため、要約を作れませんでした。支払いの設定を確かめてから、［要約を生成］を押してください。 |
| 要約の欄（`rate`） | 〈方法〉の利用の回数か量の上限に達したため、要約を作れませんでした。しばらく待ってから、［要約を生成］を押してください。 |
| ⓘ の説明（1行足す） | Claude のプランでログインしていれば、プランを使います。ほかのログインは、選んだときだけ使います。 |
| ヘルプ（1行足す） | ［Claude Code にログイン］をしても API キーのままのときは、Claude Code の設定ファイル（`settings.json`）にキーが書かれています。そのキーを消すと、プランで動きます。 |

## Review Focus（テストを持たせる、起きそうな失敗）

| # | 失敗 | 持たせるテスト |
| --- | --- | --- |
| R1 | プランの人の環境に `ANTHROPIC_API_KEY` があり、更新したら黙って従量課金になる | 偽の claude に渡った変数の名前が、今と同じく空のまま |
| R2 | プランの上限・ログイン切れで、黙って従量課金へ回る | 上限・ログイン切れの答えで `-p` は1回だけ、変数は渡らない |
| R3 | 選ぶ前に要約の文や確かめの1語が送られる | `paid-confirm` のとき `-p` が1回も呼ばれない |
| R4 | 別のログインや別の窓口に替わったのに、前の「使う」で動く | 方法・提供元・出どころ・住所を1つずつ変えて、どれも聞き直す |
| R5 | キーが設定・記録・画面・バグの報告に漏れる | 目印の字を入れたキーで一通り動かし、どこにも出ないことを見る |
| R6 | もう取り込んだ PC の表記が古いまま／書き直しの失敗で起動が止まる | 古い写しを置いて起動 → 新しい字。書けない写し → 起動は続く |
| R7 | 更新の zip に NaTsu の文が入らない | `package.json` の指す先が実在し、`src/` の下にあること |

| R8 | 前に「使う」を選んだ人が、後でプランに替え、プランが外れると黙って従量課金になる | 印あり → プランで1回作る（印が消える）→ プランが外れる → `-p` は 0 回で `paid-confirm` |
| R9 | `auth status` が壊れた答えや時間切れのとき、従量課金の側へ進む | 印があっても、`auth status` は1回だけ・`-p` は 0 回 |
| R10 | プランの札が切れた後、残っていた Console の札で課金される | プランの道の子に `ANTHROPIC_CONFIG_DIR` が空のフォルダで渡る。従量課金の道では利用者のまま |
| R11 | 社内の窓口だけの PC が「要約待ち」で止まり続ける | `api.anthropic.com` に届かず、ネットはつながり、プランでない → `paid-confirm` の字が出る。印あり → 要約ができる |
| R12 | 429 で 15 分ごとに試し続ける | 従量課金の道の 429 の後、ページが要約待ちにならない |
| R13 | Codex の子に、外していた変数が渡るようになる | Codex の3つの道で、渡る変数の名前が今と同じ |

## タスク（どれも、落ちるテスト → 実装 → 変異の確認 → commit）

| タスク | 中身 | 主なファイル |
| --- | --- | --- |
| A | 名乗り | `package.json`・`src/licenses/NaTsu.txt`（新）・README・`test/repo.test.js` |
| B | 部品の行と書き直し | `src/engine-manifest.js`・`src/engine-install.js`・`src/licenses/SPIRV-Headers.txt`（新）・`src/main.js`・`whisper-vulkan.yml`・`test/engine-install.test.js`・`test/whisper-vulkan.test.js` |
| C-1 | ログインの決め方・変数・失敗の分け方 | `src/claude-cli.js`・`test/claude-cli.test.js`・`test/helpers/fake-claude.js`（見えた変数で答えを替える・`apiProvider`・`apiKeySource` を返す、を足す） |
| C-2 | 要約・確かめ・つながりの確かめ・設定の印 | `src/main.js`・`src/settings.js`・`src/preload.js`・`test/stage1c.*.test.js` |
| C-3 | 設定の画面 | `src/renderer/app.html`・撮る画面の定義 |
| G | 設計書（D2・RF25・C4・新しい D 番号は入れる順で付ける）・ヘルプ（`start/claude-code`・`trouble/claude-summary-fails`）・README（ログインの3か所も）・INSTALL・CHANGELOG・変異の表 | `docs/`・`help/`・`tools/mutants.js` |

**意図して変えるテスト:** `claude-cli.test.js` の RF25（`claude.ai` のほかを断る）・`api-billing` の文、`stage1c.ipc.test.js` の `api-billing` の記録、`stage1c.main.test.js` の API キーの文、`stage1c.app.test.js` の OL5（［確かめる］の文）。CI の electron-smoke も今までどおり回す。

## 変異の表（案。頭 `cm-`）

| 変異 | 落ちるはずのテスト |
| --- | --- |
| プランの道で変数を外さない | R1 |
| プランが通っても印を消さない | R8 |
| 読めない答えでも従量課金の側へ進む | R9 |
| 印を照らさずに `-p` を呼ぶ | R3 |
| 印から提供元・出どころ・住所を1つずつ落とす | R4 |
| `ANTHROPIC_CONFIG_DIR` を渡さない | R10 |
| 429 を `overloaded` にする | R12 |
| `keepEnv` の既定を `true` にする | R13 |
| 印があっても `api.anthropic.com` を見る | R11 |
| `parts` を書かない・`refreshNotices` を呼ばない | R6 |
| `package.json` の指す先を無いファイルにする | R7 |

当て直す今の変異: `cl-strip-prefix`・`cl-cwd`・`lf-auth-401`・`mn-offline-local`・`cx-reach`（どれも書き換える行を指している）。

**ゲート:** `npm test`・変異の確認・`node tools/risk.js --staged` の BLOCK 0・CI。設定の画面が変わるので、撮り直した画像の持ち主の OK も要る。

**進行中のほかの作業との重なり:** 全幅（PR 3）・起動と終了（PR 4）・会議の検出（PR 2・PR 5）が `src/main.js`・`src/settings.js`・README・CHANGELOG・設計書を触る。後に入る方が当て直す。

## 点検の結果（2026-12-22。作り手とは別のモデル）

重大 2・重要 6・軽微 13 ほど。1つずつコード・資料・手元の試しで確かめた。

| 指摘 | 扱い |
| --- | --- |
| 前の「使う」の印が残り、プランが外れると黙って従量課金になる。壊れた答えでも進む | 直した（決めたこと 11・12、R8・R9） |
| キーを作らない Console のログインが `claude.ai` と出るなら、聞かずに課金する | 偽の札で試し、`oauth_token` と出た（F14）。調べる途中で、切れたプランから Console の札へ落ちる穴（F15）を見つけ、塞ぐ形を足した（11-1、R10）。本物の Console では確かめていない |
| 窓口の住所が印に入らず、送り先が替わっても気づかない | 直した（13、R4）。`settings.json` の中の住所は見えないまま |
| 社内の窓口だけの PC が「要約待ち」で止まる | 直した（16、R11） |
| 選ぶ字が、自動の要約にも使うこと・方法の名前を言っていない | 直した（画面の字） |
| 従量課金の道の 429 で試し続ける | 直した（17、R12） |
| 持ち主の決定 D2 を変えることと、zip を直さない費用が問いに出ていない | 直した（10・9、AQC-1・AQC-2） |
| 計画の形（受け渡す形・変異の表・点検の結果）と、変えるテスト・変異の漏れ | 足した（20・変異の表・タスク） |
| 軽微（部品の表・許諾の文・外の字を絞る・`vcomp140.dll`・偽の claude・誤字） | 直した |
| 案の追加「プランが先。設定で API キーを先にできる」 | **入れない。** 設定が1つ増え、両方を持つ人だけの話。求められたら後の版で足せる |

**自己点検:** 決めたこと 1〜20 はどれもタスク A・B・C-1〜C-3・G のどれかにあり、R1〜R13 はどれもテストの形がある。残る前提は「確かめていないこと」に挙げた。

## 計画書・設計書とコードの食い違い

見つかっていない。持ち主の決定 D2 と規約（F7）の食い違いは AQC-1 で問う。

## 持ち主に問うこと（選択式。おすすめが先頭）

- **AQC-1（API キーなどのログインを認めるか・順）: 答え待ち。** 持ち主の問い（2026-12-22）「APIキーを使わないといけないというのはなんででしょうか?」に、プランのままで使えること、断る作りが規約に当たる見込みであることを答え、もう一度問うた。
  - 「プランを先に。無ければ1回確かめてから使う（おすすめ）」— 今プランで使っている人の動きも料金も変わらない。失うもの: 両方ある人が API キーで作りたいときは、プランからログアウトが要る。
  - 「API キーを先に。1回確かめてから使う」— Claude Code の決めた順と同じで、規約の字にいちばん近い。失うもの: プランで使っていて PC に API キーもある人は、更新の後に一度止まって選び直す。
  - 「今のまま断る」— D2 のまま。失うもの: 規約（F7）とぶつかる見込みの作りが残り、売る妨げになる。
- **AQC-2（もう配った文字起こしのエンジンの zip）: 答え（2026-12-22）「説明に書き足す」（おすすめ）。** zip は作り直さない。配布のページの説明の字は、書き足す前に持ち主に見せる。
  - 「作り直さず、リリースのページに行を足す（おすすめ）」— 落とし直しが起きない。アプリの側の写しは全部そろう。失うもの: zip の中の写しは、次にエンジンの版を上げるまで足りないまま。
  - 「今回作り直す」— zip の中もそろう。失うもの: 全員が約 20MB を落とし直し、エンジンの確かめもやり直す。
- **AQC-3（入れる版）: 答え（2026-12-22）「3つとも 0.22.3」（おすすめ）。**
  - 「3つとも 0.22.3（おすすめ）」— 次に配る版から MIT と名乗らない。撮り直しの OK も全幅の分と一度で済む。失うもの: 0.22.3 が遅れる。
  - 「名乗りと部品だけ 0.22.3、API キーは次の版」— 0.22.3 は早く出る。失うもの: 規約とぶつかる見込みの作りが、もう1版残る。
- **AQC-4（計画の承認）:** 上の3つの答えを入れて直した後に、画面の字と `NaTsu.txt` の字を含めて問う。
