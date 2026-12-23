# 売る前の直し — NaTsu のライセンスの名乗り・部品の著作権の行（第3版。2026-12-22）

> **今の状態（2026-12-22）: 第3版。持ち主が承認した（「この計画で作る」）。** 作った（下の「作りながら選んだこと」）。第2版までにあった「Claude の API キー」は、持ち主の答え「今のまま」で外した（第2版の全文は commit `338b3e76`）。

## 持ち主の頼みと答え（そのまま。どれも 2026-12-22）

- 「ちなみにこのNaTsuを商用として販売しても問題ないですか？OSSを使ってますが。」
- 「ライセンス表記、OSS の表記漏れ、Claude の API キーへの対応はこちらで直せます。進めますか？→お願いします」
- AQC-1（API キーなどのログインも使えるようにするか）: 「APIキーを使わないといけないというのはなんででしょうか?」→ わけを答えて問い直し → **「今のまま」**（API キーの対応は見送り、残り2つだけ進める）
- AQC-2（配布済みのエンジンの zip）: **「説明に書き足す」**
- AQC-3（入れる版）: **「3つとも 0.22.3」**（API キーを外したので、残り2つを 0.22.3 に入れる）

**読み方:** 直すのは2つ。(A) 配る物が自分を「MIT」と名乗るのをやめる。(B) 文字起こしのエンジンに入っている部品の、足りない著作権の行を足す。

**この計画に入れないこと:** ソースと配布のリポジトリを公開のままにするか・もう配った版の扱い・売るときの使用許諾（契約書）・Anthropic／OpenAI／Notion の規約の確かめ・Microsoft の実行の部品（同梱の `vcomp140.dll` と、エンジンに静的につないだ C/C++ の部品）を売る物に入れてよいか・API キーのログイン。**この2つを直しても「売ってよい」にはならない。**

## 調べた結果（`lane/220` の `32132103`）

| # | 調べたこと | 分かったこと |
| --- | --- | --- |
| F1 | NaTsu の名乗り | `package.json` の `"license": "MIT"`。配った 0.22.2 のインストーラーの中の `resources/app/package.json` にも同じ字（取り出して見た）。LICENSE のファイルは無い |
| F2 | 配る物に入る道 | インストーラーは `build.files` の `src/**/*` と `package.json`、更新の zip は `src` と `package.json` だけ（`release.yml`）。根元に置いた LICENSE はどちらにも入らない。`src/licenses/` に置けば両方に入る |
| F3 | エンジンの zip の表記 | `whisper-server.exe` に入る cpp-httplib と nlohmann/json は、名前と「MIT」だけで著作権の行が無い。MIT は著作権の行と許諾の文を写しに含めることを求める |
| F4 | whisper.cpp のソース（ピンの commit `d1be6fde`）を読み直した | 著作権の行が要る部品は2つより多い（下の「部品の表」）。最初の返事の「2件」は少なかった |
| F5 | エンジンの zip は直せるか | 配る側は公開した後に資産を置き換えられず、アプリは zip と中のファイルの SHA-256 を照らす。zip を直すには札とピンを新しくし、全員が約 20MB を落とし直す |
| F6 | PC に置く写し | `engine-install.js` の `writeNotices` が `THIRD-PARTY-NOTICES.txt` を書く。書くのは取り込みが済んだときだけなので、もう取り込んだ PC では、アプリを更新しても古いまま |
| F7 | アプリの中の更新で上げた PC | `updater.js` の `bumpVersion` は、入っている `package.json` の `version` だけを替える。`license` の「MIT」は、インストーラーで入れ直すまで残る。`src/` の下の `NaTsu.txt` は届く |
| F8 | 0.22.3 | 2つのリポジトリのどちらにも、まだ出ていない（CHANGELOG の節に日付はあるが、公開の前） |

**Notion の動き:** この頼みは Notion に寄せる話ではない。

## 持ち主の試作から参考にしたこと

`natsu-design.md` の「保存の土台」の2つの表と `2026-11-04-160.md` の表を読み直した。どれも保存・同期・画面の形の話で、この直しに使うものは無い。

## 決めたこと（案）

### A. NaTsu の名乗り

1. `package.json` の `license` を `"SEE LICENSE IN src/licenses/NaTsu.txt"` にする（独自の許諾を指す npm の書き方。npm の説明ではファイルはパッケージの根元に置く形だが、根元だと配る物に入らない。npm には出さないので害は無い）。
   失うもの: F7 のとおり、更新で上げた PC の `package.json` には「MIT」が残る。更新の道（壊すと更新できなくなる所）は触らない。売るときはインストーラーで配るので、買う人には残らない。
2. `src/licenses/NaTsu.txt` を新しく置く。F2 のとおり、インストーラーにも更新の zip にも入る。字の案:

   > NaTsu の使用について
   >
   > NaTsu のプログラム・画面・文書の権利は、NaTsu の権利者にあります。
   > 権利者または権利者が認めた配布元から NaTsu の使用を認められた方は、認められた範囲で使えます。それを超える複製・改変・再配布・販売には、権利者の許しが要ります。
   >
   > NaTsu に含まれる、または NaTsu が取り込む第三者のソフトウェア・モデル・素材には、それぞれのライセンスが当てはまります。この文は、それらのライセンスで認められた権利を狭めません。
   > この文は、これより前に別の条件で受け取った版に認められた権利を取り消すものではありません。

3. 権利者の名前は書かない（だれの物かがまだ確かでない。リポジトリに会社や人の名前を書かない決まりもある）。失うもの: この文だけでは、だれに許しを求めればよいかが分からない。売る前に、権利者が決まったら書き足す。`author` の字は今のまま。
4. README の終わりに「ライセンス」の節を足す（字は下の「足す字」）。
5. この文は契約書ではない。売るときの使用許諾は、弁護士が見た文に差し替える。

### B. 部品の著作権の行

6. `engine-manifest.js` の whisper のエンジンの項目に `parts`（名前・ライセンス・著作権の行の並び）を足す。`url`・`size`・`sha256`・`files` は変えない（落とし直しは起きない）。
7. `writeNotices` は、その項目の下に「中の部品」として `parts` を1つずつ書く。MIT・SPIRV-Headers・Apache License 2.0 の全文は、部品の `text` で要るものを決め、後ろに1回だけ足す（`license` の字の正規表現は部品には使わない）。miniaudio は MIT-0 で表示の条件が無いので、著作権の行だけを書く。
8. **もう取り込んだ PC:** 字を作る所を `noticesText(manifest)` に分け、`refreshNotices` を足す。窓を出した後に1回だけ、今の書く条件と同じく組の全部の項目が `ready` で、写しの字（BOM を含む全文）が違うか、写しが無いときに書く。`installed.json` が読めないときは書かない。書けなくても起動と録音は止めない（記録に符号だけ）。取り込みとは競わない（どちらも main の同期の書き込みで、2つ目の NaTsu は起きない）。写しの頭の「取り込みのたびに書き直します」は「取り込みのたびと、NaTsu の更新の後に書き直します」に直す。
9. `whisper-vulkan.yml` の表記の字にも同じ部品を足す（次に zip を作り直すときのため）。**今の zip は作り直さず、zip を配っているリリースのページの説明に足りない行を書き足す（AQC-2 の答え。字は下の「足す字」）。** 同じ zip は `natsu` と `natsu-releases` の2つのリポジトリの先行版にあり、両方に足す。公開のページなので、持ち主が字を承認してから、説明だけを直す（資産には触らない）。NaTsu を使う人の PC には、項目 7 の写しで全部の行がそろう。zip の中の写し（508 バイト）は足りないまま残る。

**部品の表**（字はソースの行のとおり。作るときに1字ずつ照らす）

| 部品 | ライセンス | 著作権の行 |
| --- | --- | --- |
| cpp-httplib 0.20.0 | MIT | Copyright (c) 2025 Yuji Hirose. All rights reserved. |
| nlohmann/json 3.11.2 | MIT | 2013-2022 Niels Lohmann／2008-2009 Björn Hoehrmann／2009 Florian Loitsch／2016-2021 Evan Nemerson／2018 The Abseil Authors |
| nlohmann/json の中の Abseil の部分 | Apache-2.0（ソースの注のとおり） | 2018 The Abseil Authors |
| YaRN（`ggml-cpu` の `ops.cpp`） | MIT | Copyright (c) 2023 Jeffrey Quesnelle and Bowen Peng |
| stb_vorbis | MIT かパブリック ドメイン | Copyright (c) 2017 Sean Barrett |
| miniaudio | MIT-0 かパブリック ドメイン | Copyright 2025 David Reid |
| Vulkan-Headers・Vulkan-Hpp（`ggml-vulkan.dll`） | Apache-2.0 か MIT（MIT を選ぶ） | Copyright 2015-2026 The Khronos Group Inc.／Copyright 2014-2026 The Khronos Group Inc.（`vk_platform.h`） |
| SPIRV-Headers の `spirv.hpp`（同じ） | MIT の形（許諾の文が標準の MIT と少し違う） | Copyright (c) 2015-2024 The Khronos Group Inc.（ファイルの頭は 2014-2024） |

- Khronos の3つは、zip を作った Vulkan SDK 1.4.357.0 の札（`vulkan-sdk-1.4.357.0`）のファイルで確かめた。
- SPIRV-Headers の許諾の文は `MIT.txt` では足りないので、`src/licenses/SPIRV-Headers.txt` に、SPIRV-Headers の LICENSE の最初の節（`spirv.hpp` に当たる分）をそのまま置いて足す。
- ggml の半精度の数の変換は、ソースに参考にした先の URL だけがあり、著作権の行が無い。書ける行が無いので表に入れない。
- Mozilla の llamafile の部分は、既定で切られていて入っていない。

### 足す字（承認していただく字）

**README の「ライセンス」の節**

> NaTsu の権利と使用の条件は `src/licenses/NaTsu.txt` に、ページのアイコンの出典は `src/licenses/page-icons.txt` にあります。
> 文字起こしのエンジンとモデルのライセンスは、取り込んだ PC の `%LOCALAPPDATA%\natsu\engine\THIRD-PARTY-NOTICES.txt` に書きます。

**CHANGELOG（0.22.3 の節に1行）**

> - 文字起こしのエンジンに入っている第三者のソフトウェアの著作権の表示を、足りない分まで書くようにしました（すでに取り込んだ PC でも、更新の後に書き直します）。NaTsu の使用についての文も入れました。

**エンジンの zip の先行版の説明（今の説明の後ろに足す。2つのリポジトリに同じ字）**

> この zip の中の THIRD-PARTY-NOTICES.txt に書かれていなかった著作権の表示です。
>
> - cpp-httplib 0.20.0（MIT）: Copyright (c) 2025 Yuji Hirose. All rights reserved.
> - nlohmann/json 3.11.2（MIT）: Copyright 2013-2022 Niels Lohmann／2008-2009 Björn Hoehrmann／2009 Florian Loitsch／2016-2021 Evan Nemerson／2018 The Abseil Authors（Abseil の部分は Apache-2.0）
> - YaRN（MIT）: Copyright (c) 2023 Jeffrey Quesnelle and Bowen Peng
> - stb_vorbis（MIT）: Copyright (c) 2017 Sean Barrett
> - miniaudio（MIT-0）: Copyright 2025 David Reid
> - Vulkan-Headers・Vulkan-Hpp（MIT）: Copyright 2015-2026 The Khronos Group Inc.／Copyright 2014-2026 The Khronos Group Inc.（`vk_platform.h`）
> - SPIRV-Headers（MIT の形。文は後ろに載せます）: Copyright (c) 2015-2024 The Khronos Group Inc.

この後ろに、MIT License・SPIRV-Headers の許諾の文・Apache License 2.0 の全文を、`src/licenses/` のファイルのとおりに載せる。

## Review Focus（テストを持たせる、起きそうな失敗）

| # | 失敗 | 持たせるテスト |
| --- | --- | --- |
| R1 | もう取り込んだ PC の表記が古いまま | 古い写しを置いて起動 → 新しい字。同じ字なら書かない |
| R2 | 書き直しの失敗で起動が止まる | 書けない写し → 起動も録音も続き、記録に符号だけが残る |
| R3 | まだ取り込んでいない PC に、写しだけが先にできる | エンジンの無い PC・一部だけの PC・`installed.json` が読めない PC では何も書かない |
| R4 | 部品を足したせいで、エンジンの落とし直しが起きる | `url`・`size`・`sha256`・`files` が前と同じで、取り込み済みの組が「新しい版」にならない |
| R5 | 更新の zip に NaTsu の文が入らない | `package.json` の指す先が実在し、`src/` の下にある |
| R6 | 部品の行がマニフェスト・`whisper-vulkan.yml` で食い違う | 2か所の著作権の行が1字ずつ同じ |

## タスク（どれも、落ちるテスト → 実装 → 変異の確認 → commit）

| タスク | 中身 | ファイル |
| --- | --- | --- |
| A | 名乗り | `package.json`・`src/licenses/NaTsu.txt`（新）・`README.md`・`test/repo.test.js` |
| B | 部品の行と書き直し | `src/engine-manifest.js`・`src/engine-install.js`・`src/licenses/SPIRV-Headers.txt`（新）・`src/main.js`（起動の後に1回呼ぶ）・`.github/workflows/whisper-vulkan.yml`・`test/engine-install.test.js`・`test/whisper-vulkan.test.js` |
| G | CHANGELOG・設計書（新しい D 番号は入れる順で付ける）・変異の表。その後、先行版の説明を直す | `CHANGELOG.md`・`docs/plans/natsu-design.md`・`tools/mutants.js` |

**受け渡す形:** `noticesText(manifest)` → 文字。`refreshNotices(home, manifest)` → `'written'`・`'same'`・`'none'`（取り込んでいない）。投げるのは書けないときだけで、呼ぶ側の `main.js` が受けて符号を記録する。部品は `{ name, license, copyrights: [文字], text: 'mit' | 'spirv' | 'apache' | '' }`。

**意図して変えるテスト:** `test/engine-install.test.js` の写しの字の照らし（頭の文も）・`test/whisper-vulkan.test.js` の表記の字の照らし。

**変異の表（頭 `lic-`。`cm-` はセルのコメントの変異が先に使っていた）:** `parts` を書かない（写しの字のテスト）・`refreshNotices` を呼ばない（R1）・同じ字でも書く（R1）・失敗を受けない（R2）・取り込み前でも書く（R3）・`package.json` の指す先を無いファイルにする（R5）。

**ゲート:** `npm test`・変異の確認・`node tools/risk.js --staged` の BLOCK 0・CI。画面は変わらないので、画像の撮り直しは要らない。

**進行中のほかの作業との重なり:** PR 2〜5 が `src/main.js`・README・CHANGELOG・設計書を触る。後に入る方が当て直す。

## 点検の結果（2026-12-22。作り手とは別のモデル）

第2版: A と B への指摘（cpp-httplib の行の後ろ半分・Khronos の行と許諾の文・権利者が書かれていないこと・npm の書き方・zip を直さない費用）は、どれも入れた。API キーへの指摘は、見送りで対象が無くなった。

第3版（API キーを外した後にもう一度）: 重大 0・重要 4・軽微 8。

| 指摘 | 扱い |
| --- | --- |
| 更新で上げた PC には「MIT」が残る | 計画に書き（F7・決めたこと 1）、CHANGELOG の字を弱めた。`bumpVersion` で写す形は、更新の道を触るうえ効くのが次の次の更新からなので、入れない |
| MIT-0 の全文の扱いが決まっていない | 直した（7） |
| 写しを書き直す条件が、今の書く条件と違う | 直した（8・R3） |
| CHANGELOG の 0.22.3 に日付がある | まだ出ていないことを確かめた（F8） |
| 軽微（SPIRV の範囲・説明の字・呼ぶ時・Microsoft の部品など） | 直した。Vulkan のほかのヘッダーの行も札のファイルで確かめた |

**自己点検:** 決めたこと 1〜9 はどれもタスク A・B・G のどれかにあり、R1〜R6 はどれもテストの形がある。

## 見送った API キーと、残ること

- 断る作り（D2・RF25）は変えない。規約とぶつかる見込みは残る。売ると決めたときに、もう一度問う。
- 調べる途中で、**今の NaTsu にもある弱いところ**を見つけた。Claude のプランのログインが切れ、同じ PC に「キーを作らない Console のログイン」の札が残っていると、Claude Code の資料では要求がそちらで通り、従量課金になる。NaTsu は `auth status` で先に確かめるが、偽の札で試すと切れた後も `claude.ai` と出た。塞ぐ形（札の置き場所 `ANTHROPIC_CONFIG_DIR` を空のフォルダに向ける）は第2版にある。この計画には入れず、別に持ち主に知らせる。

## 作りながら選んだこと（2026-12-22）

- **次に作る zip の中の全文:** `whisper-vulkan.yml` に、部品の行のほか、SPIRV-Headers の許諾の文と、SHA-256 を照らした Apache License 2.0 の全文も足した。理由: 行だけでは次の zip にも全文が欠ける。失うもの: apache.org に届かないと zip を作れない（手で押すときだけ動く仕事）。GitHub の Windows の作業機ではまだ動かしていない。
- **今のテストで意図して変えたもの:** `engine-install.test.js` の「本物の表に Apache-2.0 が無い」は、部品の Abseil が Apache-2.0 なので「全文を最後に1回だけ足す」に変えた。MIT の許諾の文の数え方は、頭の1行でなく全文で数える形にした（SPIRV-Headers の文の頭が同じなので）。
- **CHANGELOG の字:** 承認の字から「（`src/licenses/NaTsu.txt`）」を外した。CHANGELOG の節に「`」を入れない決まり（`stage223.taskg.test.js`）に当たるため。
- **先行版の説明:** この作業環境からはリリースの説明を書き換えられない（403）。貼り付ける文を用意し、持ち主が貼る。
- **撮影の道具の直し（統合の前の CI で見つけた）:** 「送っています…」の画面の返さない答え（`__hang`）を誰も持たず、GC で片づくと送信の失敗に変わっていた。手元で再現し、終わるまで持つようにした（`tools/shots/screens.js` の `hangForever`、変異 `lic-shots-hang`）。アプリの動きは変わらない。失うもの: なし。
- **記録の字:** 「ライセンスの写し（THIRD-PARTY-NOTICES.txt）を書き直しました」「…を書き直せませんでした（符号）」。
- **D 番号:** PR 3 が D236、PR 5 が D237 を使っているので D238 にした。

## 計画書・設計書とコードの食い違い

- 点検の「`cm-` は使われていない」は違っていた（セルのコメントの変異が使っている）。`lic-` に替えた。

## 持ち主に問うこと

- **AQC-4（計画の承認）: 答え（2026-12-22）「この計画で作る」（おすすめ）。** `NaTsu.txt`・README・CHANGELOG・先行版の説明の字を含めて、この計画で作ってよいか。
