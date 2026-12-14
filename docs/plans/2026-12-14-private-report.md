# 非公開と［バグを報告する］の実装計画 — ソースのリポジトリ natsu を非公開にし、アプリの［バグを報告する］で診断を持ち主の非公開の issue と Slack に届ける（2026-12-14 の持ち主の頼みと答え）

> **今の状態（2026-12-14）: 初版・未承認。** 持ち主の頼みと答え（下の「持ち主の言葉と答え」）から、(1) ソースのリポジトリ natsu を非公開にする形と、(2) アプリの［バグを報告する］（設定の左下の［状態をコピー］と［診断を書き出す］の2つを置き換える）を計画した。調べた結果（GitHub の文書・この作業環境から読める GitHub の API・`df45569` のコード）で、**非公開にすると Actions の費用がかかる（今の無料分は、ほかの非公開のリポジトリがすでに使い切っている）**ことと、**承認の一押し（環境 `dist` の Required reviewers）は非公開では Enterprise でしか効かない**ことが分かった。2026-12-08 の持ち主の言葉「Actions にお金はかけない」と食い違うので、形と費用を AQPR-2・AQPR-3 で問う。0.22.3 を先に出すかも AQPR-1 で問う。持ち主が承認するまで作らない（落ちるテストも書かない）。持ち主の手でする所（GitHub・Slack・Cloudflare の画面）は、答えと承認の後。
>
> **成り立ち:** 0.22.3 の字と画面の OK を待つ間の、持ち主の問い（2026-12-14）「ちなみにこのバグを報告してもらうために、ユーザーの画面にバグを報告するを押してもらうと私に届く仕組みにできませんか？」と、続く問答の答え（下の表）。最後の答え「先に非公開と報告の計画を書く」で、この計画は非公開と報告の両方を持つ。別に持ち主が選んだ「初めの数秒で文字起こしを確かめる」（(a)＋(b)）は、持ち越しとして短い節だけを置く（細かい設計は別の計画）。
>
> **前提（作る所）:** 枝 `lane/220` の `df45569`（0.22.3 の Task G まで。0.22.3 は作り終えたが出していない。字と画面の持ち主の OK 待ち）。**本文の「ファイル:行」は `df45569` を指す。** 作り始める枝と版は AQPR-1・AQPR-10 の答えで決める（0.22.3 を先に出すなら、出した後の `main` から作る）。
>
> **全体の決まり（この計画の）:** npm の依存を足さない・表の形（`src/db/schema.js`）と中継の D1 の表の形（`relay/schema.mjs` の v2）は変えない（数えは今の `counters` の表に足すだけ）・`natsu-update.json` の形（`schema: 1`）は変えない・議事録の題名と中身は外へ送らない・鍵の値（GitHub の鍵・Slack の Webhook の URL・Cloudflare の鍵）はリポジトリ・計画・チャット・記録のどこにも書かない・作り手（AI）は鍵を作らない・受け取らない・環境の設定と承認の API に触らない（0.19.0 の CR19 のまま）・`src/` のコメントに「Notion」と書かない・公開のリポジトリに勤め先の名前・ドメイン・メール・人の名前・Windows の利用者名・AI のモデルの ID を書かない（natsu が公開のうちは、この計画も公開される）。各 commit は落ちるテストから作り、変異で確かめる。`main` と `release/*` への push は、持ち主のはっきりした言葉の後だけ。

## 持ち主の言葉と答え（2026-12-14。そのまま）

| いつ・何について | 持ち主の言葉（そのまま） | この計画での形 |
| --- | --- | --- |
| 頼み | 「ちなみにこのバグを報告してもらうために、ユーザーの画面にバグを報告するを押してもらうと私に届く仕組みにできませんか？」 | 第2部の目的 |
| 入れる版（初め） | 「0.22.3 に一緒に入れる」 | **後の答え「先に非公開と報告の計画を書く」で置き換わった。** 0.22.3 を先に出すか・一緒か・後かは AQPR-1 で問い直す |
| 知らせ方 | 「Slackに伝える」 | 中継が Slack に1通（決めたこと R3。仕組みは AQPR-5） |
| 中身の置き場所 | 「Slackは通知するだけで、GitHubにバグ報告をアップロードできないですか？」 | 中継が GitHub の非公開の issue に上げ、Slack には知らせだけ（決めたこと R3） |
| 知らせに送った人のメールを載せるか | 「載せる（おすすめ）」 | Slack の知らせと issue の本文に、Access で確かめたメール（決めたこと R3・R9。題には載せない: 黙って決めた K11） |
| ボタン | 「状態をコピーはいらなくなる」、続けて「［バグを報告する］1 つだけにする（送れないときはファイルに書き出す）」 | ［状態をコピー］と［診断を書き出す］を外し、［バグを報告する］1つ（決めたこと R1・R4） |
| 送る前 | 「押したらすぐ送る」 | 見せる画面・一言の欄は作らない。送った後のトーストで、送った物を言う（決めたこと R2・R5） |
| GitHub のどこに | 「先に natsu を非公開にして、natsu に上げる」 | 第1部（非公開）の後に、natsu の issue に上げる。中継は natsu が非公開でなければ上げない（決めたこと R3 の守り） |
| 進め方 | 「先に非公開と報告の計画を書く」 | この計画。0.22.3 は待つ（出す順は AQPR-1） |
| 初めの数秒の確かめ（別の問い） | 問い「文字起こしがスタートしてから初回30秒間は文字起こしが出来ているかどうかが分からないので…はじめの数秒で確かめられる方法」、答え「(a)＋(b) エンジンの準備の知らせと、最初の区切りを短く（おすすめ）」 | 持ち越しの節「初めの数秒で文字起こしを確かめる」。入れる版は AQPR-10 |

問答の中で作り手が説明したこと（記録）: natsu が公開なのは D27・D102・D212（作り込む間は公開・非公開は 0.18 までの人が移り終え、持ち主が GitHub のプランと費用を確かめてから）だから。「承認の一押し」は、リリースのたびに持ち主が2回押す環境 `dist` の Required reviewers（鍵 `DIST_TOKEN` はそこにだけある。作り手は承認しない: CR19）。GitHub の文書では、非公開のリポジトリの Required reviewers は Enterprise だけ・環境の秘密は Pro・Team・Enterprise・非公開の Actions は無料分を越えると費用（下の B で文書の字と照らし直した）。

## 目的

1. **（第1部）** ソースのリポジトリ natsu を非公開にする（D102 の目的「計画書・開発の履歴・会社の事情を見せたくない」と、第2部の報告の置き場所）。非公開にした後も、(i) 0.19.0 からのアプリの更新・インストーラー・エンジンの取り込みが止まらない、(ii) リリースの鍵が持ち主の承認なしには使われない（AQ190-12・CR19 の守りを残す）、(iii) 中継とヘルプの出し直しが止まらない、(iv) Actions の費用と保存の量を持ち主が知った上で決める。
2. **（第2部）** アプリの［設定］の左下に［バグを報告する］を1つ置く。押すとすぐ、0.22.3 の［診断を書き出す］と同じ許した字（状態・文字起こしに関わる設定・0.22.3 からの許した頭の記録の行。場所と名前を伏せた物）を中継へ送り、中継が natsu（非公開）に issue を作り、Slack に「誰が・いつ・どの版・理由の符号・issue のリンク」を知らせる。送れないとき（ログインしていない・つながらない・中継や GitHub の誤り・回数の上限）は、0.22.3 と同じファイルをダウンロードのフォルダに書き出し、そう伝える。
3. 送った物を、送った直後のトーストで利用者に言う（押したらすぐ送るので、見せる画面の代わり）。議事録の題名と中身は送らない。メールは非公開の issue と持ち主の Slack にだけ出る。中継は本文とメールを記録に書かない。

## 調べた結果（2026-12-14。`df45569` のコードと、この作業環境から読める GitHub の API と、GitHub・Slack の文書で確かめた）

### A. 今の形

- **A1 ソースのリポジトリ:** API の `visibility` は `public`、持ち主は個人のアカウント（`owner.type` が `User`）、フォークは 0、GitHub Pages は無い（`has_pages` が偽）、Issues は使える（開いた issue 0・ラベルは既定の9つで `bug` がある）。作り手の許しは `permissions.admin` が真（0.19.0 の K12 と同じ: 作り手は持ち主のアカウントとして動く）。
- **A2 配る側のリポジトリ natsu-releases:** この作業環境からは読めない（API が「このセッションでは GitHub のこのリポジトリを使えない」の 403）。0.19.0 の持ち主の手順 1 の 9 で、配る側の Actions は「Disable actions」にしてある（計画 `2026-11-28-190.md`）。
- **A3 環境と鍵（コードで）:** 環境 `dist`（鍵 `DIST_TOKEN`。`release/*` の枝だけ・持ち主の承認）を使うのは `release.yml` の `publish` の仕事（`.github/workflows/release.yml:398`〜。`environment: dist` は `:401`）と `whisper-vulkan.yml` の置く仕事（`:230`〜`:232`・`:278`）。環境 `relay`（`main` だけ）を使うのは `relay-deploy.yml`（`CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`・`CF_ACCESS_CLIENT_ID`・`CF_ACCESS_CLIENT_SECRET`）と `help-deploy.yml`（前の2つ）。環境の設定の API（`repos/<ソース>/environments`）は、今日もこの場のプロキシが断った（403）。
- **A4 公開に頼っている所:** `release.yml` の `SOURCE_TOO: '0.19.0'`（`:83`）と「入れ直しの版の見張り」（Electron が変わる版は `SOURCE_TOO` に要る。publish の段）。0.18 までのアプリは `REPO` がソースのリポジトリ（`natsu-v0.18.2` の `src/updater.js:29`）で、更新の確かめ・`natsu-update.json`・エンジンの先行版を、ソースのリポジトリから鍵なしで読む。0.19.0 からのアプリは配る側だけを見る（`src/updater.js` の `REPO`・`src/engine-manifest.js:66`）。アプリ・ヘルプ・README・INSTALL のリンクは配る側だけで、ソースのリポジトリを指す所は無い（`grep` で確かめた。`tools/mutants.js` の変異の字だけ）。INSTALL.md と README.md はソースのリポジトリにあるので、非公開にすると持ち主のほかは読めなくなる（1.0.0 の計画の R6）。
- **A5 0.18 までの人がまだいる見込み:** ソースのリポジトリの 0.19.0（2026-12-06 に公開。`SOURCE_TOO`）の `natsu-update.json` は 9 回落とされた（インストーラー 2・zip 1）。0.18 までのアプリは、更新の確かめのたびに `natsu-update.json` を読む（`natsu-v0.18.2` の `src/updater.js:32`）。0.19.0 の公開の照らしで読んだ分も混ざるが、数人が 0.18 までのまま確かめ続けている見込み（AQPR-4）。
- **A6 この作業環境の GitHub の道:** プロキシが鍵を差し込み、「このセッションに付けたリポジトリ」だけに通す（ほかのリポジトリは 403）。natsu を非公開にした後・組織へ移した後も通るかは、ここからは分からない（確かでないこと U4）。

### B. 非公開にすると変わること（GitHub の文書の字で確かめた）

| 項目 | 文書の字（要旨と出典） | natsu への効き目 |
| --- | --- | --- |
| Required reviewers | 「If you are on a GitHub Free, GitHub Pro, or GitHub Team plan, required reviewers are only available for public repositories.」（deployments-and-environments） | 非公開にすると、Enterprise でなければ承認の一押しが効かない（AQ190-12・CR19 の守りが消える） |
| 環境の秘密 | 「If you are using GitHub Free, environment secrets are only available in public repositories. For access to environment secrets in private or internal repositories, you must use GitHub Pro, GitHub Team, or GitHub Enterprise.」（同） | 無料のままだと `dist` と `relay` の鍵が使えない（リリース・エンジンを置く・中継とヘルプの出し直しが止まる） |
| 環境の枝の決まり | 「Deployment branches and tags are available for all public repositories. For users on GitHub Pro or GitHub Team plans, deployment branches and tags are also available for private repositories.」（同） | 無料のままだと `release/*`・`main` だけに鍵を渡す決まりも消える |
| 管理者の素通しを外す | 「Allowing administrators to bypass protection rules is only available for public repositories for users on GitHub Free, GitHub Pro, and GitHub Team plans.」（同） | Enterprise でなければ設定できない |
| 承認の前の鍵 | 「If the environment requires approval, a job cannot access environment secrets until one of the required reviewers approves it.」（同） | 公開のリポジトリの環境なら、今と同じ守りが効く（下の D の (a)） |
| 標準の作業機の費用 | 公開のリポジトリの標準の作業機は無料。非公開は、アカウントの「含まれる額」から引き、越えると1分ごとの単価（Linux 2 コア $0.006・Windows 2 コア $0.010。倍率は無く、種類ごとの単価）。ジョブごとに分を切り上げる。払い方が登録されていなければ、含まれる額を使い切った所で止まる（billing の github-actions・actions-runner-pricing） | 下の C |
| 含まれる額（非公開・1 か月） | Free $12・Pro $18・Team $18・Enterprise Cloud $300。成果物の保存は Free 500 MB・Pro 1 GB・Team 2 GB・Enterprise Cloud 50 GB（billing の github-actions） | アカウントごとの額。持ち主のほかの非公開のリポジトリと分け合う |
| 作業機の大きさ | 公開の `ubuntu-latest`・`windows-latest` は 4 CPU・16 GB、非公開は 2 CPU・8 GB（github-hosted-runners） | 変異確認（今 1 ジョブ約 26 分・時間切れ 40 分）と electron-smoke（約 17 分・30 分）が長くなる見込み（U2） |
| 自前の作業機 | 自前の作業機（self-hosted）は含まれる額を減らさず無料（billing の github-actions） | 下の D の (d) |
| 非公開にしたとき | 公開のフォークは別の網に切り離され公開のまま。無料のプランでは一部の機能が使えなくなり、Pages は取り下げ。GitHub Archive Program から外れる。スターとウォッチは消える（setting-repository-visibility） | フォークは 0。Pages は無い。**これまでに公開した履歴は、取り込まれた所（よそのクローン・アーカイブ・検索の写し）に残り、取り戻せない** |
| プランの値段 | Team は 1 人 月 $4・Enterprise は 1 人 月 $21（github.com/pricing）。Pro は公の値段の頁に行が無かった（持ち主が請求の画面で確かめる） | 下の C・D |

**12-08 の計画（`2026-12-08-ci.md`）の字との違い:** あの計画の R4 の「無料分の数え方では Windows は 2 倍」は、今の文書の「倍率は無く、種類ごとの単価（Windows $0.010・Linux $0.006）・含まれる分はお金の額」と違う（数え方の言い方の違いで、R1 の費用の計算は今の単価で合っている）。「食い違い」の D3。

### C. Actions の使う時間と費用の見積もり（natsu の実行の記録から。2026-11-14〜12-13 の 305 回・2,416 ジョブ。ジョブごとに分を切り上げて数えた）

| 何 | Linux（分） | Windows（分） | 今の単価で（非公開なら） |
| --- | --- | --- | --- |
| 12-08〜12-13 の 6 日（作業の枝の push で CI を動かさなくなった後。区切りの CI 45 回・リリース 13 回（下書きの通しを含む）・ヘルプ 11 回） | 1,959 | 1,612 | $11.8 + $16.1 = **約 $28（30 日で約 $140）** |
| 11-14〜12-13 の 30 日（12-08 の前は push ごとに CI） | 20,043 | 8,463 | $120 + $85 = 約 $205 |
| リリース 1 回（`full`。12 月の中央値: 変異確認 26.4 分 ×3・Linux のテスト 8.6・release 8.6・Windows のテスト 11.5・electron-smoke 約 17〜21・installer 1.9 ほか） | 約 100 | 約 32〜36 | 約 $1.0 |
| 区切りの CI 1 回（`full` なし） | 約 9 | 約 31 | 約 $0.37 |
| 静かな月の見込み（区切りの CI 30 回・リリース 4 回） | 約 670 | 約 1,060 | 約 $15 |

- 非公開の作業機は 2 CPU なので、長さは今の 1.0〜2.0 倍の見込み（確かでない: U2）。費用もその倍率で増える。変異確認の 3 つのジョブは 40 分の時間切れに当たる見込みがあり、分け方か時間切れを直す要がある（決めたこと P5）。
- **含まれる額で足りるか:** 個人のアカウント（Free $12・Pro $18）は、持ち主のほかの非公開のリポジトリと分け合う。12-08 の計画で、ほかの非公開のリポジトリが 12 月 7 日に無料分を使い切った。だから natsu の分はほぼ全部が「越えた分」になり、払い方が無ければ CI とリリースが止まり、あれば月 $15〜$140 ほど（2 CPU なら $15〜$280）を払う。組織の Enterprise Cloud（$300）なら、上のどの見込みも含まれる額の中。
- **成果物の保存:** 今の生きている成果物は約 4.19 GB（画面の `shots` 628 個 2.58 GB・保存 90 日、`installer` 13 個 1.59 GB・14 日、`release-files` 19 MB・14 日）。非公開の含まれる保存（Free 0.5・Pro 1・Team 2・Enterprise 50 GB）を大きく越えるので、非公開にする前に保存の日数を縮め、古い物を消す（決めたこと P4）。

### D. 承認の一押しと `DIST_TOKEN` の守りを、非公開で残す形の比べ（文書で確かめた）

前提（K12 のまま）: 作り手は持ち主のアカウントとして動く。だから「GitHub の誰か」で分ける守り（枝の守り・誰が Run workflow を押せるか）は、持ち主と作り手を分けられない。分けられるのは、(i) 持ち主が GitHub の画面で押す承認（承認の API は細かい権限の鍵なら「Deployments」の書き込み、classic なら `repo` で呼べるが、この場のプロキシは環境の API を断り、作り手は呼ばない決まり: CR19）と、(ii) この作業環境が触れないリポジトリ（A2・A6）だけ。

| 形 | どう | 費用 | 守り（CR19 と比べて） | 失うもの |
| --- | --- | --- | --- | --- |
| **(a) 承認を配る側へ移す（分ける形）** | natsu（非公開）は今どおり ci → release → installer まで作り、鍵を持たない「受け渡し」の仕事で成果物と `handoff.json`（版・commit・ファイルの名前・大きさ・SHA-256）を残して終わる。公開の natsu-releases に置いた公開の仕事 `publish.yml`（環境 `dist`・Required reviewers は持ち主・枝は `main` だけ・管理者の素通しを外す）を持ち主が Run workflow で起こし、承認の後に、natsu の実行の成果物を読む鍵（natsu だけ・「Actions」の読み取りだけ）で落とし、照らして、配る側の `GITHUB_TOKEN`（`contents: write`）で下書き → 公開する。エンジンを置く仕事も同じ形 | 承認は無料（公開のリポジトリ）。natsu の CI は C のとおり | **今より強い:** 書ける鍵（`DIST_TOKEN`）が要らなくなる（配る側の自分の `GITHUB_TOKEN` で書く）。残る長く生きる鍵は natsu の成果物と実行の記録を読むだけ。配る側のワークフローは持ち主が画面で入れ、作り手は配る側に触れない（A2） | 配る側に Actions を入れる（今は Disable）。仕事の組み替えが大きい（`release.yml` の publish の約 650 行を配る側へ）。公開の記録（配る側の Actions の記録は誰でも見られる）に何も漏らさない作りが要る。読む鍵が漏れると、natsu の実行の記録（テストの出力）と成果物が読める。リリースのたびに持ち主の手が1つ増える（Run workflow に札と実行の番号を入れる） |
| **(b) プランを上げる** | (b1) 個人の Pro: 環境の秘密と枝の決まりは効くが、承認は効かない（(a) か (c) と組む）。(b2) 組織の Team: 同じ（承認は効かない）。(b3) 組織の Enterprise Cloud: 承認・枝・素通しを外す設定が非公開でも効き、今の `release.yml` の形のまま | Pro は請求の画面で確かめる・Team 1 人 月 $4（含まれる額 $18）・Enterprise 1 人 月 $21（含まれる額 $300） | (b3) は今と同じ | (b3): natsu を新しい組織へ移す（URL が変わる。GitHub は前の URL から転送する）・組織の作り方と試用の手間・この作業環境の付け直し（U4）・1 席・月払いで買えるかは試用の画面で確かめる（U3） |
| **(c) ほかの持ち主だけの門に替える** | (c1) 承認を外し、配る側の `workflow_dispatch` だけにする（配る側はこの作業環境から触れない、で守る）。(c2) 鍵を GitHub に置かず、公開のたびに持ち主が手元で鍵を入れて動かす | 0 | (c1) は「この作業環境が配る側に触れない」だけが守りで、セッションに配る側を足せば作り手も押せる（承認の記録の一押しが消える）。(c2) は強いが、持ち主の手が重い | (c1): 明示の二つ目の人の一押し。(c2): 自動の公開 |
| **(d) 自前の作業機** | Linux と Windows の作業機を持ち主が用意し、natsu の CI をそこで動かす | 作業機の費用・電気・手入れ（GitHub の分は無料） | 承認は (a)〜(c) のどれかと組む | 持ち主の PC か別の PC がふさがる。Windows の作業機の手入れ。作業機の守り（非公開のリポジトリだけに付ける） |

**作り手の見立て:** 承認だけなら (a) で Enterprise なしに残せる（今より守りが強くなる）。ただし、どの形でも natsu の CI の費用が出る（C）。費用が定額で、仕事の組み替えも要らないのは (b3)。費用を出さないなら、非公開を待つしかない（AQPR-2 の (c)）。

### E. 中継・GitHub の issue・Slack（報告の道）

- **E1 中継の今:** 素の JS の Worker（`relay/worker.mjs`）。道は `/health`・`/auth/done`・`/v1/me`・`/v1/audio/transcriptions`・`/v1/text/tidy` の5つ（`:83`〜`:89`）。人の要求は Cloudflare Access の JWT を `requireAccess` が確かめ、確かめたメール（小文字・会社のドメインちょうど・止めたメールでない）を返す（`relay/access.mjs`）。記録は `logEvent` だけで、決まった欄の数と短い符号だけ（メール・本文は残らない: `relay/log.mjs`）。1日の数えは D1 の `counters`（鍵の頭 `a:`。2 日より古い行は数えるたびに消す: `relay/limits.mjs`）。秘密は持ち主が Cloudflare の画面で「Secret」の種類で入れ、出す台本は `keep_bindings: ['secret_text']` で残す（`tools/relay-deploy.js:14`〜`:15`・`:153`）。中継は Workers の無料の枠（1 回の CPU 10 ミリ秒・外への要求 50 まで: 第1d回の計画 `2026-10-19-1d.md:857`。D55 で Workers Paid を見送り）。会社の回線からは Cloudflare の画面での書き込みができない（README「管理者の手順」）。
- **E2 アプリから中継へ:** 住所は `src/relay.js:33` の `RELAY_BASE`。送り方は `stt-cloud.postForm`（`src/stt-cloud.js:145`。方法・見出し・本文・session・`redirect` を受ける）で、Access の札は `relay.ACCESS_PARTITION` の session（`src/main.js:2033` の `relayRequest`）。
- **E3 GitHub の issue:** 細かい権限の鍵の「Issues」の書き込みで `POST /repos/{owner}/{repo}/issues` と `…/issues/{n}/comments` を呼べる（permissions-required-for-fine-grained-personal-access-tokens）。**「Deployments」の書き込みは承認の API（`…/pending_deployments`）を呼べる**ので、報告の鍵に決して付けない。ラベルは「push の許しのある人だけが新しい issue に付けられ、ほかは黙って落とす」（REST の issues）。本文とコメントの長さの上限は文書に無いが、API は「body is too long (maximum is 65536 characters)」を返す（単位は字かバイトか分からない: U6）ので、1 つを 58,000 バイトまでにする。中身を作る要求は「1 分に 80・1 時間に 500 まで」の目安（rate-limits-for-the-rest-api）。細かい権限の鍵の期限は 1〜366 日か「無し」を選べる（managing-your-personal-access-tokens）。
- **E4 Slack の Incoming Webhook:** Slack のアプリを作って Incoming Webhooks を入れ、チャンネルを1つ選ぶと URL が出る。URL は秘密で、Slack は漏れた物を探して取り消す。送り先のチャンネル・名前・アイコンは変えられない。JSON の `{"text": …}` を POST し、通れば 200 と `ok`。`no_service`（取り消された）・`channel_is_archived` などの誤り。速さは「1 秒に 1 つ」（越えると 429 と `Retry-After`）（Slack の文書）。
- **E5 natsu の Issues:** 使える（A1）。ラベル `bug` がある。

### F. アプリの今の［状態をコピー］と［診断を書き出す］（0.22.3）

- ボタンは設定の左の列の下（`src/renderer/app.html:1632`〜`:1633`）。押すと `window.koeApp.statusCopy()`・`diagExport()`（`:2734`〜`:2749`）→ `preload.js:203`〜`:204` → main の `app:status-copy`・`app:diag-export`（`src/main.js:7214`〜`:7222`。本体の窓からだけ）。
- ［診断を書き出す］の字は `lib.diagExportText`（`src/mainlib.js:3298`。0.22.3 の決めたこと 12・AQ2213-12・裁定 DG-R21〜DG-R27）。状態は `lib.statusCopyText(await statusCopyValues())`（`src/main.js:6773`・`src/mainlib.js:520`。15 行）、設定は許した欄だけ、記録は `engine.log` の終わりの 4 MB のうち 0.22.3 からの許した頭の行（`DIAG_LOG_HEADS`）を、自由な字を切って（`DIAG_FREE_TAIL`）伏せ直した物を直近 7 日・2,000 行まで。書き出しは `diagExportRun`（`src/main.js:6829`。ダウンロードのフォルダへ `flag: 'wx'`・`shell.showItemInFolder`・画面には名前だけ）。
- ［状態をコピー］を名指しする字: アプリの知らせ `backupStale`（`src/main.js:294`「…設定の［状態をコピー］を押して、Teams の NaTsu のチャンネル…」）・ヘルプ 5 記事（`start/getting-started.md`・`settings/appearance.md`・`settings/offline.md`・`trouble/transcription-stops.md`・`trouble/slow-pc.md`）・`INSTALL.md:441`・CHANGELOG の 0.22.0 と 0.22.3 の節（過去の記録なので直さない）・テスト 11 ファイルと `tools/mutants.js`・`tools/shots/screens.js`（`grep` で数えた）。

### G. 初めの数秒の確かめ（コードの所だけ。持ち越しの節で使う）

- 録音バー `src/renderer/overlay.html` は最初の区間を **20 秒**に決めている（`FIRST_SEG_MS = 20000`: `:205`。マイク `:862`・相手の声 `:1003`）。途中の長さの変更（`overlay:segment-ms`）は 20〜300 秒に丸める（`SEG_MIN_MS`: `:264`・`:1344`）が、始めの `segmentSec` は丸めない（`:1302`）。`overlay.html` は sha256 で凍らせてある（`test/stage1b.look.test.js`。0.15.1 の WQ1「変えない」はその計画の決まりで、0.12.0・0.13.0 は計画で変えてハッシュをかけ直した）。
- main は会議の始めに区切りを決め（`src/main.js:5812`。`mainlib.segmentBaseMs`: PC の中は設定の 30 秒・中継は 15 秒: `src/mainlib.js:1139`〜`:1141`・`:1267`）、エンジンを先に起こす（`warmWhisper`: `:5819`・`:3123`）。準備ができた行（`mainlib.bootReadyLine`: `:2949`）と形の行（GPU か CPU だけか）は記録にだけ書き、利用者には知らせない。だから、PC の中の文字起こしの最初の字は「20 秒の区間 ＋ エンジンの起動（まだなら）＋ 計算」の後になる。

## 決めたこと（初版の案。答えで変わる所は「（AQPR-n）」と書いた）

### 第1部 非公開（頭 P）

- **P1 出す順（AQPR-1）:** おすすめは「0.22.3 を今の流れ（公開・環境 `dist` の承認）で先に出す → 第1部の準備 → 非公開 → 第2部を入れた版を新しい流れで出す」。第1部の準備のうちアプリに関わらない物（ワークフローと文書）は、0.22.3 の後の枝で作る。
- **P2 プランと形（AQPR-2・AQPR-3）:** おすすめは「組織の Enterprise Cloud（1 席）を試用で確かめ、natsu をその組織へ移して非公開にする。承認の一押しは今の環境 `dist` のまま」。試用で (i) 1 席・月払いで買える、(ii) 含まれる額 $300 が請求の画面に出る、(iii) 非公開のリポジトリの環境に Required reviewers と「Allow administrators to bypass」の外しが出る、の3つが確かめられなければ、「個人の Pro ＋ 承認を配る側へ移す（D の (a)）＋ 使った分を払う（予算で上限）」に切り替える（そのときは決めたこと P8〜P11 を作る）。
- **P3 0.18 までの人（AQPR-4）:** 非公開にする前に、持ち主が Teams のチャンネルで「0.19.0 以上に入れ直す」最後の呼びかけをし、1 週間待つ。作り手は、待つ間のソースのリポジトリの 0.19.0 の `natsu-update.json` の落とされた数を2回（呼びかけの日と 7 日後）読んで持ち主に知らせる。非公開にした後、0.18 までのアプリは更新の確かめが「確かめられない」のままになり、入れ直しの知らせも出なくなる（D102 の書き添えのとおり）。
- **P4 成果物の保存（どの形でも）:** `ci.yml` の `shots` の保存を 7 日に、`release.yml` の `release-files`・`installer` と `whisper-vulkan.yml` の成果物を 7 日にする（今 90 日・14 日）。非公開にする前に、持ち主の言葉の後、作り手が今の成果物を API で消す（`DELETE /repos/<ソース>/actions/artifacts/{id}`。消すのは成果物だけ。実行の記録は消さない）。
- **P5 2 CPU の作業機（どの形でも）:** 変異確認を 3 つから 5 つのジョブに分け（id の順に交互。今の分け方の延長）、時間切れを 40 分のままにする。electron-smoke の時間切れは 30 → 45 分。非公開にした直後に作り手が `full` の CI を手で1回動かし、ジョブごとの長さと分を持ち主に知らせる（2 CPU の倍率 U2 をここで確かめる）。
- **P6 `SOURCE_TOO` を外す（どの形でも。D102 の書き添えのとおり）:** `release.yml` の `SOURCE_TOO`・入力 `source_publish`・2回目の段・「今のリポジトリへも出す」段と、入れ直しの版の見張り（Electron が変わる版は `SOURCE_TOO` に要る）を外す。Electron を変える版は、配る側の本文と CHANGELOG で入れ直しを知らせる（0.19.0 からのアプリは配る側の `natsu-update.json` で入れ直しを知る）。ソースの札 `natsu-v<版>`（`risk.js` の基準）は残す。
- **P7 文書（どの形でも）:** README の「公開のリポジトリの決まり」の段と INSTALL.md の、持ち主のほかの人が読む所を、ヘルプか配る側の README へ移す必要があるかを Task PV-3 で一つずつ確かめ（ヘルプにすでにある物は移さない）、設計書の D27・D102・D212 に書き添える（答えの後。D の番号は設計書の次の番号）。`ci.yml` の「非公開のリポジトリの ubuntu-latest は CPU が 2 つ」の注は、非公開になると正しくなるので残す（12-08 の計画で古いとした注）。

**AQPR-2 が (b3) Enterprise のとき（おすすめ）:**

- **P-E1:** 持ち主が組織を作り、Enterprise Cloud の試用で P2 の3つを確かめ、natsu をその組織へ移す（「持ち主の手でする所」の手順 E）。配る側 natsu-releases は今の個人のアカウントのまま（アプリの `REPO` を変えない）。`DIST_TOKEN` は配る側だけに効く今の鍵のまま（持ち主が組織のリポジトリの環境 `dist` に入れ直す。移したときに環境と秘密が付いてくるかは U5）。
- **P-E2:** 環境 `dist` に Required reviewers（持ち主）・「Prevent self-review」は入れない・「Allow administrators to bypass configured protection rules」を外す・枝は `release/*`（0.19.0 の手順 3 と同じ）。環境 `relay` は `main` だけ。
- **P-E3:** 作り手のこの作業環境の付け直し（新しい場所のリポジトリをセッションに付ける）は持ち主の手（U4）。

**AQPR-2 が (b1) Pro か、AQPR-3 が (a) 分ける形のとき:**

- **P8 受け渡し（natsu 側）:** `release.yml` から `publish` の仕事と `environment: dist` と `secrets.DIST_TOKEN` を外し、鍵の無い `handoff` の仕事（`needs: [release, installer]`）を置く。`handoff` は `handoff.json`（`{ v: 1, tag, ver, commit, run, files: [{ name, size, sha256 }], electron }`）を作って成果物 `handoff`（7 日）に上げ、ソースの札 `natsu-v<版>`（注に資産の SHA-256。今と同じ形）を `github.token` で作り、要約に「配る側の Actions → publish → Run workflow（tag と run の番号）」を出して終わる。`whisper-vulkan.yml` の置く仕事も外し、成果物と `handoff.json` で終わる。
- **P9 配る側の公開（natsu-releases 側）:** 配る側に `.github/workflows/publish.yml` と `place-engine.yml` を置く（字は natsu の `tools/dist-repo/` に置いてテストで見張り、持ち主が配る側の画面で入れる。作り手は配る側に触れない）。`on: workflow_dispatch` だけ（入力 `tag`・`run`・`publish`）。仕事は1つで `environment: dist`（Required reviewers は持ち主・枝は `main` だけ・素通しを外す）・`permissions: contents: write`。取り出し・npm・テストは走らせない。他人の action は SHA で固定。入力は `env` で渡して形を照らす（`^natsu-v\d+\.\d+\.\d+$`・`^\d{1,20}$`）。段は、(1) 読む鍵で natsu の実行 `run` を読み、`path` が `.github/workflows/release.yml`・`head_branch` が `release/<tag>` か `release/try-<tag>`・`handoff` の仕事が success・`head_sha` が `handoff.json` の `commit` と同じ、を確かめる（出どころの照らし）、(2) `actions/download-artifact`（`github-token`・`repository`・`run-id`）で `handoff`・`release-files`・`installer` を落とし、大きさと SHA-256 を `handoff.json` と、zip の SHA-256 を `natsu-update.json` と照らす、(3) 今の publish と同じ決まり（公開済みは読むだけ・下書きの資産は上げ直さない・試しの枝なら下書きで止める・最初に添付した1組だけ）で、配る側の `GITHUB_TOKEN` で下書き → 照らし → 公開 → 外から latest を確かめる。
- **P10 公開の記録に漏らさない:** 配る側の記録は誰でも見られるので、`set -x` を使わない・`handoff.json` と本文（`notes.md`）を記録に出さない（下書きの本文は公開まで見せない）・出すのは札・ファイルの名前・大きさ・SHA-256 と、失敗の符号だけ。natsu の名前は環境の変数 `vars.SOURCE_REPO` に置き、ワークフローの字に書かない。
- **P11 鍵:** 配る側の環境 `dist` に `NATSU_ACTIONS_READ`（細かい権限の鍵。持ち主のアカウント・natsu だけ・「Actions」の読み取りだけ（「Metadata」の読み取りは自動）・366 日）だけを置く。`DIST_TOKEN` は要らなくなるので、natsu の環境 `dist` ごと持ち主が消し、鍵も取り消す。配る側の Actions は「Allow <持ち主>, and select non-<持ち主>, actions and reusable workflows」で、使う action（`actions/download-artifact`）だけを許す。ヘルプの出し直し（今の `help-redeploy`）は natsu の外から起こせないので、公開の後に作り手が natsu の `help-deploy` を Run workflow で起こす（natsu の中なので今の許しで足りる）。

### 第2部 ［バグを報告する］（頭 R）

- **R1 ボタン:** 設定の左の列の下の［状態をコピー］と［診断を書き出す］を外し、同じ所に［バグを報告する］を1つ置く（版の字の上）。字と印は Task BR-4 で持ち主に見せる。`app:status-copy`・`app:diag-export` の口と `preload` の `statusCopy`・`diagExport` は外し、`bugReport` の1つにする（本体の窓からだけ受ける）。`statusCopyValues`・`statusCopyText`・`diagExportText`・`diagExportRun` は残す（報告の字と、送れないときのファイルに使う）。
- **R2 送るもの（押したらすぐ）:** main が `lib.diagExportText` で 0.22.3 の診断の字をそのまま作り（同じ許した行・同じ伏せ方・同じ 7 日・2,000 行）、`lib.reportPayload` で次の JSON にする。**メールはアプリから送らない**（中継が Access の JWT から足す）。
  ```
  { "v": 1, "id": "<32 桁の16進。押すたびに作る>", "ver": "0.22.4", "build": "<7 桁の16進か空>",
    "reason": "<符号>", "lines": <記録の行>, "other": <入れていない行>, "parts": ["<診断の字の1つ目>", "…"] }
  ```
  `parts` は診断の字を行の切れ目で分けた物で、1つ 58,000 バイト（UTF-8）まで・8 つまで（1 行がそれを越えるときは符号位置の切れ目で切る）。合わせて 464,000 バイトに収まらなければ、記録の行を古い方から減らして作り直す（`maxLines` を半分ずつ。数は `lines` に出る）。`reason` は `lib.reportReason(values)`: 最後のエンジンの誤り（`engine-boot`・`engine-crash`・`engine-late`・`engine-stall`）→ 帯の符号（`SC_CODE` の形）→ ローカル AI の取り込みの誤り（`ai-<符号>`）→ `none` の順の最初の物。
- **R3 中継の口 `POST /v1/report`（新しい `relay/report.mjs`）:** 順は (1) 秘密がそろっている（`REPORT_GH_TOKEN`・`REPORT_REPO`（`<所有者>/<名前>` の形）・`REPORT_SLACK_URL`（`https://hooks.slack.com/services/` で始まる）。無ければ 503 `not-ready`）→ (2) `requireAccess`（人の JWT だけ。401・403・503）→ (3) `Content-Type: application/json`（415）→ (4) 本文を 512 KiB まで読む（413）→ (5) 形の照らし（知らない欄・形の違う値・`parts` の大きさと数・NUL と制御の字（タブ・改行のほかの C0）があれば 400 `bad-request`）→ (6) 報告の番号の取り置き（同じ `id` で済んだ物があれば同じ issue を返して何もしない・作っている途中なら 409 `busy`）→ (7) 1 日の回数（1 人・全体。AQPR-7。越えたら 429 `daily-cap` と `scope`）→ (8) `GET /repos/<REPORT_REPO>` で `private` が真・`full_name` が同じことを確かめる（違えば 503 `repo-public` で何も上げず、Slack に「非公開でないので上げなかった」の1通）→ (9) issue を作る（題・本文の頭・1 つ目の `parts`・ラベル。ラベルで 422 なら1回だけラベル無しで作り直す）→ (10) 2 つ目からをコメントで順に（1 つずつ・待ってから次）→ (11) 取り置きに issue の番号を書く → (12) Slack に1通（失敗しても報告は成り立つ）→ 200 `{ issue, parts, done, slack }`。GitHub の誤りは 401 → `gh-auth`・403 の上限 → `gh-rate`・5xx と時間切れ → `gh-down`・ほか → `gh-other`（どれも 502）。issue を作る前の誤りでは、取り置いた回数と番号を戻す。GitHub の誤り（`gh-*`）は Slack に「上げられなかった（符号）。本人の PC に書き出すよう伝えた」の1通。外への要求は `redirect: 'manual'`・GitHub は 1 回 10 秒・Slack は 5 秒で切る。見出しは `Accept: application/vnd.github+json`・`X-GitHub-Api-Version: 2022-11-28`・`User-Agent: natsu-relay`（決まった字）・`Authorization: Bearer <鍵>`。
- **R4 送れないとき（AQPR-6）:** アプリは、ログインしていない（札が無い）・つながらない（`netOnline()` が偽）なら送らずに、それ以外は送って 200 でなければ（時間切れ 45 秒を含む）、0.22.3 の `diagExportRun` と同じファイルをダウンロードのフォルダに書き出し、エクスプローラーで選んで開く。200 でも `done < parts`（一部だけ）なら、ファイルも書き出す。PC にためて後で送り直すことはしない（おすすめの形。AQPR-6）。
- **R5 送った後のトースト（字は Task BR-4 で持ち主に見せる。下の「字の下書き」）:** 送れたとき・一部だけ・送れずファイルに書いた・ファイルにも書けなかった、の4つ。送れたときは、受付の番号（issue の番号）と、送った物（版と状態・文字起こしに関わる設定・直近 7 日の文字起こしとエンジンの記録の行の数・ログインしているメール）と、送っていない物（議事録の題名と中身）を言う。
- **R6 秘密と鍵:** Worker の秘密 `REPORT_GH_TOKEN`（細かい権限の鍵: natsu だけ・「Issues」の読み書き・「Metadata」の読み取り（自動）・366 日。**「Deployments」「Contents」「Actions」は付けない**）・`REPORT_REPO`・`REPORT_SLACK_URL`。回数の上限は任意の変数 `DAILY_USER_REPORT`・`DAILY_ALL_REPORT`（`config.mjs` の `posInt`。既定は AQPR-7）。`/health` の `ready` に `report`（3 つがそろったか）を足す。持ち主が Cloudflare の画面で入れる（会社の外の回線で）。
- **R7 記録（アプリの engine.log）:** 「バグの報告を送った（受付 #123・分けた数 3・記録の行 812）」・「バグの報告の一部だけ送った（受付 #123・2/3）」・「バグの報告を送れなかった（login|offline|denied|daily-cap|net|server|<中継の符号>）」と、その後の 0.22.3 と同じ「診断を書き出した（…）」。メール・本文・場所は書かない。この行の頭「バグの報告」を `DIAG_LOG_HEADS` に足す（次の報告で、前に送れたかが分かる）。
- **R8 ヘルプ・README・INSTALL・CHANGELOG（AQPR-9）:** 下の「ヘルプと文書の直し」。
- **R9 守り（SEC5・SEC6 の延長）:** 中継は本文・メール・題・鍵・Webhook の URL を記録に書かない（`logEvent` の欄は `st`・`r`・`ms`・`n` だけ）。issue は非公開のリポジトリにだけ作る（R3 の (8)）。メールは issue の本文の頭と Slack にだけ（題には入れない）。診断の字は ```` ``` ```` より長い囲みの中に入れる（`@名前` の知らせと `#番号` のリンクを起こさない。字の中のいちばん長い「`」の並びより1つ長い囲み）。Slack の字に入れる値（メール・版・符号・番号）はどれも決まった形で照らした物だけで、`&`・`<`・`>` を Slack の決まりで置き換え、リンクの展開を切る（`unfurl_links: false`）。

### 黙って決めたこと（問いにしない。異があれば止めてもらう）

- **K1** 受付の番号は issue の番号を見せる（利用者が「#123 の件」と言える）。
- **K2** 送れた後 30 秒の間にもう一度押されたら、送らずに「さっき送りました（受付 #123）」。送っている途中の二度押しは、前の送りを待つ（2つ目は作らない。0.22.3 の `diagRunning` と同じ形）。
- **K3** 字の切り分けはアプリでする（中継の CPU 10 ミリ秒を JSON を読むことと照らしだけに使う）。中継は大きさを照らすだけ。
- **K4** 報告の番号の取り置きは今の `counters` の表に `a:r:id:<id>` の行で置く（`win` は日・`n` は issue の番号、作っている途中は 0）。表の形は変えない。2 日で消える（今の片付け）。回数は `a:r:u:<メールの sha256 の先頭 32 字>`・`a:r:all`。
- **K5** issue を作る前の誤りでは、回数と取り置きを戻す（利用者がもう一度押せる）。作った後の誤り（コメント・Slack）は戻さない。
- **K6** 報告の鍵の期限は 366 日（0.19.0 の AQ190-10「1 年」と同じ考え）。切れたら `gh-auth` になり、Slack の「上げられなかった」の知らせで持ち主が気づく。
- **K7** 時間切れは アプリ 45 秒・中継の GitHub 1 回 10 秒・Slack 5 秒。
- **K8** `/health` の `ready` に `report` を足す（`relay: 2` は変えない。足すだけ）。出す台本は `report` が偽でも止めない（報告は任意の機能。台本の最後の行で「報告の秘密がまだ」と知らせるだけ）。
- **K9** 一部だけ送れたときは、ファイルも書き出す（残りを持ち主に届ける道）。
- **K10** Slack に送れなくても、issue ができていれば 200 で成り立たせる（持ち主は issue の一覧でも見られる）。
- **K11** メールは題に入れない（issue の一覧と GitHub の知らせのメールに出ない方が、持ち主のほかの人に見せる時に安全）。題は AQPR-8。
- **K12** 0.22.2 までの版には何も変わらない（新しい道を足すだけ）。中継は今の5つの道を変えない。

## 字の下書き（持ち主に見せる字。BR-4 で直す）

**ボタン:** ［バグを報告する］

**issue の題（AQPR-8 のおすすめ）:** 「バグの報告: NaTsu 0.22.4・engine-crash・12/14 10:31」

**issue の本文の頭:**
```
バグの報告（NaTsu のアプリの［バグを報告する］から）

- 送った人: <Access で確かめたメール>
- 受けた時刻: 2026-12-14 10:31（+09:00）
- 版: NaTsu 0.22.4（build abc1234）
- 理由の符号: engine-crash
- 記録の行: 812（入れていない行 3401）
- 報告の番号: 3f2a9c1e04b7（先頭 12 字）
- 分けた数: 3（続きはこの下のコメント 2/3・3/3）

<診断の字の1つ目を、長い囲みの中に>
```
コメント: 「（続き 2/3）」の1行と、囲んだ字。

**Slack（送れたとき）:** 「バグの報告: <メール>・12/14 10:31・NaTsu 0.22.4・engine-crash・<issue の URL|#123>」（一部だけのときは末尾に「（2/3 だけ）」）

**Slack（GitHub に上げられなかったとき）:** 「バグの報告を GitHub に上げられませんでした（gh-auth）: <メール>・12/14 10:31・NaTsu 0.22.4。本人の PC にファイルを書き出すよう伝えました。」

**Slack（非公開でないので上げなかったとき）:** 「バグの報告を上げませんでした（報告の置き場所が非公開ではありません）: <メール>・12/14 10:31・NaTsu 0.22.4。中継の REPORT_REPO を確かめてください。」

**トースト（送れた）:** 「バグの報告を送りました（受付 #123）。送ったのは、NaTsu の版と今の状態・文字起こしに関わる設定・直近 7 日の文字起こしとエンジンの記録（812 行。場所と名前は伏せました）と、ログインしているメールアドレスです。議事録の題名と中身は送っていません。」

**トースト（一部だけ）:** 「バグの報告の一部（2/3）だけ送れました（受付 #123）。残りのために、ダウンロードのフォルダに natsu-diag-20261214-103105.txt も書き出しました。開いたフォルダのそのファイルを担当に送ってください。」

**トースト（送れずファイルに書いた）:** 「バグの報告を送れませんでした（<理由>）。代わりに、ダウンロードのフォルダに natsu-diag-20261214-103105.txt を書き出しました。開いたフォルダのそのファイルを担当に送ってください。」 <理由> は「ログインしていません」「インターネットにつながっていません」「このメールアドレスでは使えません」「今日の報告の回数の上限です」「中継につながりません」「中継が受け付けませんでした」。

**トースト（ファイルにも書けなかった）:** 「バグの報告を送れず、ファイルにも書き出せませんでした（<理由>・<nodir|write>）。」

**トースト（30 秒の内の二度目）:** 「さっき送りました（受付 #123）。」

**アプリの知らせ `backupStale`（`src/main.js:294`）:** 「…［設定］の左の列の下の［バグを報告する］を押してください。」（今の「［状態をコピー］を押して、Teams の NaTsu のチャンネル…」を置き換える。字は持ち主に見せる）

## 持ち主の手でする所（持ち主が画面でする。答えと承認の後）

作り手は鍵の値を見ない・受け取らない。どの手順も、鍵の値をチャット・計画・コードに書かない。終わったら「手順 ○ が終わった」とだけ知らせてもらう。

**手順 0（どの形でも。非公開の前）:** (1) Teams で 0.18 までの人への最後の呼びかけ（P3。字は作り手が下書き）。(2) 請求の画面（Settings → Billing and licensing）で、今の月の Actions の使った額と、払い方の登録と予算を見る。(3) 作り手が成果物を消すことに「はい」と言う（P4）。

**手順 E（AQPR-2 が (b3) のとき）:**
1. 右上の［＋］→［New organization］で組織を作る（名前に会社名・人の名前を入れない）。
2. 組織の Settings → Billing で Enterprise Cloud の試用（Start a free trial）を始め、P2 の (i)〜(iii) を画面で見る。だめなら作り手に知らせる（(b1) へ切り替える）。
3. natsu の Settings → General → Danger Zone →［Transfer］で組織へ移す。
4. 移した natsu の Settings → Environments で、`dist`（Required reviewers に自分・「Prevent self-review」は入れない・「Allow administrators to bypass configured protection rules」を外す・Deployment branches は `release/*`・鍵 `DIST_TOKEN`）と `relay`（`main`・4 つの鍵）がそろっているかを見て、無ければ入れ直す（鍵の値は前と同じ物を貼り直すか、作り直す）。
5. Claude の GitHub の許しで、移した natsu を使えるようにする（作業環境の付け直し: U4）。
6. Settings → General → Danger Zone →［Change visibility］→ Private（P1・P3・P4・P5・P6 の後。作り手の「準備が済んだ」の知らせの後）。

**手順 F（AQPR-2 が (b1)・AQPR-3 が (a) のとき）:**
1. Settings → Billing で Pro にし、予算（Actions の上限の額）を決める。
2. 細かい権限の鍵 `natsu-actions-read` を作る（Resource owner は自分・Only select repositories で natsu だけ・Repository permissions の Actions を Read-only・期限 366 日）。
3. natsu-releases の Settings → Actions → General で Actions を「Allow <自分>, and select non-<自分>, actions and reusable workflows」にし、`actions/download-artifact@<SHA>` だけを許す（SHA は作り手が知らせる）。「Workflow permissions」は「Read repository contents」のまま（仕事が自分で `contents: write` を頼む）。
4. natsu-releases の Settings → Environments →［New environment］`dist`: Required reviewers に自分・「Prevent self-review」は入れない・「Allow administrators to bypass」を外す・Deployment branches は「Selected branches」で `main`。Environment secrets に `NATSU_ACTIONS_READ`（2 の鍵）。Environment variables に `SOURCE_REPO`（`<自分>/natsu`）。
5. natsu-releases に `.github/workflows/publish.yml`・`place-engine.yml` を画面の［Add file］→［Create new file］で入れる（字は作り手が natsu の `tools/dist-repo/` に置いた物をそのまま。commit は main へ）。
6. natsu の環境 `dist` を消し、0.19.0 の `DIST_TOKEN`（`natsu-dist-release`）を取り消す（最初の新しい流れの公開が通った後）。
7. natsu を Private にする（手順 E の 6 と同じ所）。

**手順 R（報告。第2部の中継を出した後・アプリを出す前。会社の外の回線で）:**
1. **ラベル:** natsu の Issues → Labels →［New label］で AQPR-8 のラベル（おすすめは `from-app`）を作る（`bug` は今ある）。
2. **報告の鍵:** 右上のアイコン → Settings → Developer settings → Personal access tokens → Fine-grained tokens →［Generate new token］。名前 `natsu-report`・説明「NaTsu の中継が natsu にバグの報告の issue を作るため」・期限 366 日・Resource owner は natsu の持ち主（組織へ移したなら組織。組織は細かい権限の鍵を許す設定が要る）・Only select repositories で natsu だけ・Repository permissions は **Issues を Read and write だけ**（Metadata の Read-only は自動で付く。ほかは付けない）→［Generate token］。値はすぐ 4 に貼り、ほかに残さない。
3. **Slack:** Slack のアプリの管理の頁で［Create New App］→［From scratch］→ 名前（会社名を入れない。例「NaTsu の報告」）とワークスペース → 左の［Incoming Webhooks］をオン →［Add New Webhook to Workspace］→ 知らせを受けるチャンネル（持ち主だけの非公開のチャンネルがおすすめ）→［Allow］。出た Webhook の URL を 4 に貼る。
4. **Cloudflare（会社の外の回線で）:** ［Workers & Pages］→ `natsu-relay` →［Settings］→［Variables and Secrets］→［Add］。種類はどれも「Secret」: `REPORT_GH_TOKEN`（2）・`REPORT_REPO`（`<持ち主>/natsu`）・`REPORT_SLACK_URL`（3）。回数を変えるときだけ `DAILY_USER_REPORT`・`DAILY_ALL_REPORT`（数）。→［Deploy］。
5. 作り手が `relay-deploy` の記録と `/health` の `ready.report` を見て知らせる（作り手は値を見ない）。
6. **1 年後:** 鍵の期限の前に 2 を作り直して 4 を差し替える（Slack の「上げられなかった（gh-auth）」が出たら、切れている）。人が辞めたときは今の手順（Access の決まり・止めたメール）のまま。

## Review Focus（現実に起きそうで、まだテストの無い失敗。番号は RFPR-）

- **RFPR-1（漏らさない）:** 報告に議事録の題名・本文・場所・PC と利用者の名前・辞書の語・ほかの記録の行が混ざる。→ 0.22.3 の診断の照らし（DG-M3）と同じ混ぜた記録で、送る JSON の全部の字を照らす（RL-6）。
- **RFPR-2（メールの出どころ）:** アプリがメールを送る・中継が本文のメールを信じる。→ アプリの JSON にメールの欄が無いこと・中継は JWT のメールだけを使うこと（RL-4・RR-5）。
- **RFPR-3（公開の issue）:** natsu が公開のうち、または `REPORT_REPO` の入れ間違いで、公開のリポジトリにメールと診断を上げる。→ 毎回 `private` を確かめる（RR-4・変異 `br-private-check`）。
- **RFPR-4（二重の issue）:** 二度押し・時間切れの後の送り直し・同時の同じ番号で issue が2つできる。→ アプリの1本だけの送り・30 秒・中継の取り置き（RM-5・RR-7）。
- **RFPR-5（長さ）:** 長い診断で 65,536 を越えて 422、または多バイトの字の途中で切る。→ 58,000 バイト・符号位置の切れ目・8 つまで（RL-2・RL-3・RR-3）。
- **RFPR-6（知らせの乗っ取り）:** 診断の字の `@名前`・`#番号`・囲みの字、Slack の `<!channel>` で知らせが飛ぶ。→ 長い囲み・値の形の照らしと置き換え（RR-6・RR-11）。
- **RFPR-7（黙って失う）:** 送れないのに何も残らない（時間切れ・429・一部だけ・ファイルも書けない）。→ どの道でもトーストとファイルか、書けなかった理由（RM-2〜RM-6）。
- **RFPR-8（中継の CPU）:** 500 KB の JSON で 10 ミリ秒を越えて 1102。→ アプリで分け、中継は読むと照らすだけ（K3）。実機で Cloudflare の CPU の時間を見る（実機 8）。
- **RFPR-9（記録）:** 中継の記録にメール・題・本文・鍵・Webhook の URL が出る。→ どの場面でも `console` の出力を照らす（RR-12）。
- **RFPR-10（鍵の広さ）:** 報告の鍵や配る側の読む鍵に、承認の API を呼べる「Deployments」や書ける「Contents」を付ける。→ README の手順の字をテストで見張る（PV-T8・RT-3）。
- **RFPR-11（公開の記録・出どころ）:** 分ける形で、配る側の公開の記録に本文や natsu の中身が出る・natsu のほかの実行（作業の枝のワークフロー）の成果物を公開する。→ 字の見張りと出どころの照らし（PV-T5・変異 `pv-pub-*`）。
- **RFPR-12（2 CPU）:** 非公開にした後、変異確認と electron-smoke が時間切れで赤になりリリースが止まる。→ 5 つに分ける・時間切れ（PV-T3）と、非公開の直後の `full` の1回（P5）。
- **RFPR-13（古い字）:** ［状態をコピー］を名指しする知らせ・ヘルプが残る。→ `grep` のテスト（RT-1）。

## ファイルの地図

| ファイル | 第1部 | 第2部 |
| --- | --- | --- |
| `.github/workflows/release.yml` | P4・P6・（分ける形）P8 | — |
| `.github/workflows/ci.yml` | P4・P5 | — |
| `.github/workflows/whisper-vulkan.yml` | P4・（分ける形）P8 | — |
| `tools/dist-repo/publish.yml`・`place-engine.yml`（新・分ける形だけ） | P9・P10 | — |
| `relay/report.mjs`（新）・`relay/worker.mjs`・`relay/config.mjs` | — | R3・R6・K8 |
| `tools/relay-deploy.js` | — | K8（最後の行の知らせ） |
| `src/mainlib.js` | — | `reportReason`・`reportParts`・`reportFit`・`reportPayload`・`reportToast`・`DIAG_LOG_HEADS` に「バグの報告」 |
| `src/relay.js` | — | `sendReport({ request, session, payload, timeoutMs })`（`postForm` で JSON） |
| `src/main.js`・`src/preload.js`・`src/renderer/app.html` | — | R1・R4・R7・K2・`backupStale` |
| `help/articles/…`・`README.md`・`INSTALL.md`・`CHANGELOG.md`・`package.json` | P7 | R8・版 |
| `docs/plans/natsu-design.md` | D27・D102・D212 の書き添えと新しい D | 新しい D・SEC6 の書き添え |
| テスト | `test/stagepv.flow.test.js`（新）・`test/ci.test.js` ほか | `test/relay-report.test.js`（新）・`test/stage224.report.lib.test.js`・`test/stage224.report.main.test.js`（新。版が 0.22.4 でなければ名前を版に合わせる） |
| `tools/mutants.js`・`test/mutate.test.js` | 頭 `pv` | 頭 `br`（今の頭に無いことを確かめた。`rp` はある） |
| `tools/shots/screens.js` | — | RETAKE |

## タスク（承認の後。各タスクは落ちるテスト → 落ちるのを見る → 最小の実装 → 通るのを見る → commit の5手）

**第1部（アプリを変えない。0.22.3 を出した後の `main` から）**

- **PV-1（どの形でも）:** P4・P5・P6 と `ci.yml` の注。テスト（`test/stagepv.flow.test.js`）:
  - PV-T1 `release.yml` に `SOURCE_TOO`・`source_publish`・2回目の段・入れ直しの版の見張りが無く、ソースの札を作る段は残る。
  - PV-T2 `shots`・`release-files`・`installer`・`whisper-vulkan` の `retention-days` がどれも 7。
  - PV-T3 変異確認のジョブが `mutate-1`〜`mutate-5` で、`node tools/mutate.js --jobs 2 --part n/5`（今は `--part n/3`: `ci.yml:425`・`:453`・`:481`）で5つに分け、どれも `timeout-minutes: 40`。electron-smoke は 45。
  - PV-T7 `ci.yml` の動く時（`main` の push・PR・手・呼び出し）は今のまま（12-08 の F317）。
- **PV-2（分ける形のときだけ）:** P8〜P11。テスト:
  - PV-T4 natsu の `release.yml` に `environment: dist`・`secrets.DIST_TOKEN`・`publish` の仕事が無く、`handoff` の仕事は `permissions: contents: write` だけ・鍵を読まない・`handoff.json` の欄がちょうど決めた形。`whisper-vulkan.yml` も同じ。
  - PV-T5 `tools/dist-repo/publish.yml`: `on` は `workflow_dispatch` だけ・仕事は1つで `environment: dist`・`permissions` は `contents: write` だけ・`actions/checkout` も `npm` も無い・`uses:` はどれも 40 桁の SHA・入力は `env` で渡して正規表現で照らす・`set -x` が無い・`notes.md` と `handoff.json` を `cat`/`echo` しない・出どころの照らし（`path`・`head_branch`・`handoff` の success・`head_sha`）の段がある・鍵 `NATSU_ACTIONS_READ` は読む段の `env` にだけ・natsu の名前は `vars.SOURCE_REPO` から読み、字に書かない。
  - PV-T6 `place-engine.yml` も同じ見張り。
  - PV-T8 README の手順 F の鍵の権限の字が「Actions を Read-only」だけで、「Deployments」「Contents」を名指ししない。
  - 偽の `gh` を使う今の `test/stage190.dist.test.js` の形で、`publish.yml` の段を、公開済み・下書きあり・試しの枝・出どころ違い・SHA 違いの場面で通す。
- **PV-3（どの形でも）:** P7 の文書（README・INSTALL・設計書）。テストは `test/help-*`・`identity` の今の見張りのまま。
- **PV-4（非公開の後。持ち主の手順の後）:** 作り手が API で `visibility` が `private` を確かめ、`full` の CI を手で1回（P5）、`relay-deploy` と `help-deploy` を Run workflow で1回ずつ（持ち主の言葉の後）動かし、分と結果を知らせる。

**第2部（AQPR-1 の答えの版で）**

- **BR-1 中継（`relay/report.mjs`）:** テスト（`test/relay-report.test.js`。今の `test/relay-tidy.test.js` の偽の D1・偽の fetch・試しの時計の形）:
  - RR-1 秘密が欠ける・形が違う（`REPORT_REPO`・`REPORT_SLACK_URL`）と 503 `not-ready`、`/health` の `ready.report` が偽。そろえば真。
  - RR-2 JWT 無し 401・サービストークン 403・止めたメール 403（`requireAccess` をそのまま使う）。
  - RR-3 415・413（512 KiB）・知らない欄・`v`・`id`・`ver`・`build`・`reason`・`lines`・`other` の形・`parts` 0 か 9・1 つが 58,001 バイト（3 バイトの字で境目）・NUL と制御の字 → 400。
  - RR-4 `private: false`・`full_name` 違い → 503 `repo-public`、issue を作らない、Slack に1通。
  - RR-5 issue の題（メールが無い）・本文の頭（JWT のメール・`dayOffsetMin` の時刻・版・符号・番号の先頭 12 字・分けた数）・ラベル・見出し（`User-Agent`・`Accept`・版・`Bearer`）・コメントが順に1つずつ・答え `{ issue, parts, done, slack }`。
  - RR-6 字に ```` ``` ```` と ```` ```` ```` があると囲みが長くなる・`@名前`・`#12` は囲みの中。
  - RR-7 同じ `id` の二度目は同じ issue を返し、GitHub を呼ばない・同時の二つは片方が 409 `busy`。
  - RR-8 1 人 5 回目まで通り 6 回目 429（`scope: user`）・全体の上限・issue を作る前の GitHub の誤りで回数と取り置きが戻る。
  - RR-9 GitHub 401 → 502 `gh-auth` と Slack の知らせ・403 の上限 → `gh-rate`・500 と時間切れ → `gh-down`・ラベルで 422 → 1回だけラベル無し。
  - RR-10 3 つ目のコメントが落ちる → 200 `done: 2`・Slack に「（2/3 だけ）」。
  - RR-11 Slack の字がちょうど決めた形（置き換え・`<URL|#n>`・`unfurl_links: false`）。Slack の 404・`no_service`・時間切れでも 200 `slack: false` と記録 `r: slack-fail`。
  - RR-12 どの場面でも `console` の出力にメール・題・本文の字・鍵・Webhook の URL が無い。
  - RR-13 外への要求はどれも `redirect: 'manual'` と時間切れつき。
  - RR-14 今の5つの道の答えは変わらない（`test/relay-app.test.js` ほかが通る）。`test/relay-workers-compat.test.js` に `report.mjs` を足す。
- **BR-2 アプリの純粋な関数（`src/mainlib.js`）:** テスト（`test/stage224.report.lib.test.js`）:
  - RL-1 `reportReason` の順と、形の違う値は次へ・何も無ければ `none`。
  - RL-2 `reportParts`: 行の切れ目・1 つ 58,000 バイトまで・8 つまで・1 行が越えるときは符号位置の切れ目（サロゲートの対を割らない）・空の字。
  - RL-3 `reportFit`: 464,000 バイトを越える診断で `maxLines` を半分ずつ減らし、同じ入力から同じ答え・`lines` が合う。
  - RL-4 `reportPayload`: 欄がちょうど `v`・`id`・`ver`・`build`・`reason`・`lines`・`other`・`parts`・メールの欄が無い・`id` は 32 桁の16進。
  - RL-5 `reportToast`: 4 つと二度目の字・理由の字の表・ファイルの名前だけ（場所は無い）。
  - RL-6 0.22.3 の DG-M3 の混ぜた記録（題名・本文・場所・名前・メール・辞書の語）から作った JSON の全部の字に、どれも無い。
- **BR-3 アプリ（main・preload・画面）:** テスト（`test/stage224.report.main.test.js`。`test/helpers/mainrun.js` の場面と偽の中継）:
  - RM-1 本体の窓からだけ・押すと `RELAY_BASE` の `/v1/report` に1回だけ、Access の session で。
  - RM-2 札が無い → 送らずファイル・理由 login。RM-3 つながらない → ファイル。
  - RM-4 401・403・429・500・時間切れ・HTML の答え → ファイルと決めた理由。
  - RM-5 送っている間の二度押し → 1 回・送れた後 30 秒の内 → 送らない。
  - RM-6 一部だけ → ファイルも。ファイルも書けない → その字。
  - RM-7 engine.log の行（R7）にメールと本文が無い。次の報告の診断にその行が入る。
  - RM-8 `preload` の口は `bugReport` だけで `statusCopy`・`diagExport` が無い。`app:status-copy`・`app:diag-export` が無い。
  - RM-9 `backupStale` の字。
- **BR-4（Task G）:** 版・CHANGELOG・ヘルプ・README（利用者の節と管理者の手順 R）・INSTALL・設計書。字の一覧を持ち主に見せる。取り直しの画面。
  - RT-1 `src/`・`help/articles/`・`INSTALL.md`・`README.md` の利用者の所に「［状態をコピー］」「［診断を書き出す］」が残らない（AQPR-9 の答えで、旧版の人向けの1行を残すなら、その字だけを許す）。
  - RT-3 README の手順 R の鍵の権限が「Issues を Read and write だけ」で、「Deployments」「Contents」「Actions」を付けない字。

## 変異の表（案。頭 `pv`・`br`。殺すテストを決めて作る。作るときに数え直す）

| 変異 | 戻すもの | 殺すテスト |
| --- | --- | --- |
| `pv-source-too` | `SOURCE_TOO` の段を戻す | PV-T1 |
| `pv-retention` | `shots` の保存を 90 日に | PV-T2 |
| `pv-mutate-split` | 変異確認を 3 つに | PV-T3 |
| `pv-smoke-timeout` | electron-smoke を 30 分に | PV-T3 |
| `pv-dist-in-source`（分ける形） | natsu に `environment: dist` を戻す | PV-T4 |
| `pv-handoff-shape`（分ける形） | `handoff.json` から `sha256` を外す | PV-T4・偽の gh の場面 |
| `pv-pub-provenance`（分ける形） | 出どころの照らしの `path` を外す | PV-T5・偽の gh の場面 |
| `pv-pub-branch`（分ける形） | `head_branch` の照らしを外す | PV-T5・偽の gh の場面 |
| `pv-pub-echo`（分ける形） | `notes.md` を `cat` する | PV-T5 |
| `pv-pub-perm`（分ける形） | `permissions` に `actions: write` を足す | PV-T5 |
| `pv-pub-sha`（分ける形） | `download-artifact` を版の札で呼ぶ | PV-T5 |
| `pv-pub-input`（分ける形） | 入力を `run:` に直に展開する | PV-T5 |
| `br-ready` | 秘密の照らしを外す | RR-1 |
| `br-access-any` | `need: 'any'` で通す | RR-2 |
| `br-unknown-key` | 知らない欄を許す | RR-3 |
| `br-part-bytes` | 1 つの大きさを字で数える | RR-3 |
| `br-ctrl` | 制御の字を許す | RR-3 |
| `br-private-check` | `private` の照らしを外す | RR-4 |
| `br-title-email` | 題にメールを入れる | RR-5 |
| `br-fence` | 囲みをいつも 3 つにする | RR-6 |
| `br-idem` | 取り置きを見ない | RR-7 |
| `br-cap-user` | 1 人の上限を見ない | RR-8 |
| `br-refund` | 作る前の誤りで戻さない | RR-8 |
| `br-label-retry` | 422 で作り直さない | RR-9 |
| `br-partial` | 一部だけでも `done` を `parts` にする | RR-10 |
| `br-slack-escape` | Slack の置き換えを外す | RR-11 |
| `br-slack-fail` | Slack の失敗を 502 にする | RR-11 |
| `br-log-email` | 記録に `email` を足す | RR-12 |
| `br-redirect` | `redirect: 'manual'` を外す | RR-13 |
| `br-app-split` | 1 つの大きさを字で数える | RL-2 |
| `br-app-surrogate` | サロゲートの対を割る | RL-2 |
| `br-app-fit` | 収まらなくても減らさない | RL-3 |
| `br-app-email` | JSON にメールを足す | RL-4 |
| `br-app-login` | 札が無くても送る | RM-2 |
| `br-app-timeout` | 時間切れでファイルを書かない | RM-4 |
| `br-app-single` | 二度押しで2回送る | RM-5 |
| `br-app-cooldown` | 30 秒を見ない | RM-5 |
| `br-app-partial-file` | 一部だけのときファイルを書かない | RM-6 |
| `br-app-mainwin` | 本体の窓の照らしを外す | RM-1 |
| `br-toast-what` | 送れたトーストから「議事録の題名と中身は送っていません」を外す | RL-5 |

## ゲート

各 commit: `pgrep -af 'node --test|mutate.js'` が空、`npm test` が `# fail 0`・`# skipped 0`、`node tools/risk.js --staged` が BLOCK 0、変えた所の変異（`--only`）が全部殺される。タスクの区切り: 手で動かす CI（`full` なし）の5つが緑（12-08 の AQCI-5）。中継の変更は `relay-deploy` の中のテスト（`test/relay-*.test.js`）も緑。リリース: `full` で全部が緑（PV-1 の後は変異確認が5つになり、数え直す）。非公開の後の最初のリリースの前に、下書きの通し（試しの枝）を必ず1回。

## 意図して変えるテスト（作るときに `grep` で一つずつ確かめ、見つけた物を足して理由を書く）

- 第1部: `test/stage190.dist.test.js`（publish の仕事・`SOURCE_TOO`・2回目・入れ直しの見張り・環境 `dist`）・`test/ci.test.js`（変異確認のジョブの数と名前・時間切れ）・`test/actions.test.js`（action の SHA の一覧）・`test/mutate.test.js` と `tools/mutants.js`（publish の字に当てていた `ds-wf-*` などの変異が当たらなくなる。戻すもの・殺すテストを新しい形に移すか、外して理由を書く）。
- 第2部: `test/stage220.hb.test.js`・`test/stage220.audit-b.test.js`・`test/stage220.audit-c.test.js`・`test/stage220.taskg.test.js`・`test/stage221.taskg.test.js`・`test/stage223.export.test.js`・`test/stage223.diag.main.test.js`・`test/stage223.taskg.test.js`・`test/identity.test.js`・`test/shots.test.js`（［状態をコピー］・［診断を書き出す］のボタン・口・字）・`test/relay-health.test.js`（`ready` に `report`）・`test/relay-deploy.test.js`（最後の行）・`preload` の口の一覧を見るテスト（`test/stage151.app.test.js` ほか）・ヘルプの字を見るテスト。`diagExportText` の字そのものは変えない（ファイルの字は 0.22.3 のまま）。

## 取り直す画面（RETAKE）

設定の左の列が写る `settings-` の画面（0.22.3 の RETAKE_223 と同じ 26 枚の見込み）は、左下のボタンが2つから1つになるので取り直す。トーストの画面を撮るか（送れた・ファイルに書いた）は、今の撮り方でトーストを撮れるかを BR-4 で確かめて決める。持ち主の OK の後に基準にして RETAKE を空にしてから出す（`release.yml` の止め: CR44・CR49）。

## ヘルプと文書の直し（BR-4。字は持ち主に見せる）

- `help/articles/start/getting-started.md` の困ったときの節: 「［設定］の左の列のいちばん下の［バグを報告する］を押すと、担当（持ち主）に届きます」と、送る物・送らない物・送れないときのファイル。起動しないときの段落は「［バグを報告する］が押せません」に。
- `help/articles/trouble/transcription-stops.md` の「遅い・できないときに送ってほしいもの」と `#diag-export` の節: ［バグを報告する］の節に書き換え（アンカーは残す: リンク切れを出さない）。0.22.3 までの版の人の道（［状態をコピー］と［診断を書き出す］・engine.log）は AQPR-9 の答えで1段残す。
- `help/articles/trouble/slow-pc.md`・`help/articles/settings/appearance.md`・`help/articles/settings/offline.md`（「省エネの絞り 外した」は報告の中の状態の行で分かる、に）。
- 管理者の記事（`help/articles/admin/`）に「バグの報告の受け口」を足すか: 足す（README の手順 R の要約。鍵の値は書かない）。
- README: 利用者の節（送る物・送らない物）と「管理者の手順」に手順 R。第1部の形の後、「公開のリポジトリの決まり」の段（P7）。INSTALL.md:441 の表の行。
- CHANGELOG の新しい節（下書きは BR-4）。

## 公開の順番（それぞれ持ち主のはっきりした言葉の後だけ）

1. 0.22.3 の字と画面の OK → 0.22.3 を今の流れで出す（AQPR-1 が (a) のとき）。
2. この計画の答え → 第2版 → 問答 → 承認。
3. 第1部の PV-1〜PV-3 を作る（0.22.3 の後の `main` から。`release.yml` が変わるので、次のリリースの前に下書きの通しを1回）。
4. 持ち主の手順 0 と E（か F）。作り手は成果物を消し（P4）、0.18 までの数を知らせる（P3）。
5. 持ち主が natsu を Private にする。PV-4。
6. 第2部の BR-1（中継）を `main` へ → `relay-deploy`（設計書「更新の順番」の「サーバーを先に出す」。中継は非公開の確かめを持つので、手順 R の前でも何も上げない）。持ち主の手順 R。作り手が `ready.report` を確かめる。
7. BR-2〜BR-4 → 下書きの通し → 実機 → 公開（新しい流れの初めての公開なら、承認の場所が変わったことを持ち主に先に伝える）。

## 実機で見てもらうこと（持ち主の PC で。下書きの通しの資産で）

1. ログインして［バグを報告する］→ すぐトースト（送れた）。natsu に issue（題・本文の頭のメール・囲み・ラベル・分けた数）、Slack に1通（メール・時刻・版・符号・リンク）。issue のリンクは持ち主のほかの人には開けない。
2. 記録の多い PC（会議を何度かした後）で押す → コメントに分かれ、字が切れずにつながる。
3. ネットを切って押す → ファイルとトースト。ログアウトして押す → ファイルとトースト（ログインしていません）。
4. 6 回目（上限を既定にしたまま）→ 上限のトーストとファイル。
5. 二度押し・30 秒の内の二度目 → issue は1つ。
6. 中継の `REPORT_SLACK_URL` を一時に外したとき（持ち主が画面で） → issue はでき、トーストは送れた。戻す。
7. 会社の回線の PC で押す（会社の通信の検査を通るか。中継への POST の JSON が通るか）。
8. Cloudflare の画面（Workers → natsu-relay → Metrics）で `/v1/report` の CPU の時間が 10 ミリ秒の内か（RFPR-8）。越えるなら、分けた数の上限を下げるか Workers Paid（D55 の見直し）を問う。
9. 非公開の後の最初のリリースで、承認の一押しが前と同じ所（(b3)）か配る側の Actions（分ける形）に出て、押すまで公開されない。
10. 非公開の後、0.22.x のアプリの［更新を確認］が今どおり（配る側を見る）。

## 持ち越し: 初めの数秒で文字起こしを確かめる（(a)＋(b)。細かい設計は別の計画。版は AQPR-10）

持ち主の問い（2026-12-14。そのまま）: 「文字起こしがスタートしてから初回30秒間は文字起こしが出来ているかどうかが分からないので…はじめの数秒で確かめられる方法」。答え: 「(a)＋(b) エンジンの準備の知らせと、最初の区切りを短く（おすすめ）」。

- **(a) エンジンの準備の知らせ:** 録音を始めたら、PC の中の文字起こしになる会議では、エンジンの準備ができた時に「文字起こしの準備ができました（GPU）」（CPU だけなら「（CPU）」）を、できなければ理由を、数秒の内に出す。コードの所: 会議の始め `src/main.js:5812`〜`:5830`（`warmWhisper` `:5819` → `ensureEngineReady`）・準備の行 `mainlib.bootReadyLine`（`src/mainlib.js:2949`）・形の行（GPU か CPU だけか。0.22.3 の決めたこと 5）・知らせの道（`STT_NOTICE`: `src/main.js:2045`・`noticeOnce`）。出す所（本体の窓の帯か録音バーか Windows の知らせか）は別の計画で問う。
- **(b) 最初の区切りを短く:** 最初の区間だけ 8 秒ほどにし、最初の字が 10〜15 秒で出るようにする。コードの所: 録音バーの `FIRST_SEG_MS = 20000`（`src/renderer/overlay.html:205`・`:862`・`:1003`）は凍らせた `overlay.html`（sha256: `test/stage1b.look.test.js`）の中にあるので、変えるには凍結のハッシュのかけ直しが要る（0.15.1 の WQ1 の「変えない」は 0.15.1 の決まり。0.12.0・0.13.0 は計画で変えた）。始めの `segmentSec` は丸められない（`:1302`）が、最初の区間は `FIRST_SEG_MS` が決める（`:862`）ので、main の値だけでは変わらない。短い区間は文脈が少なく精度が落ちる見込み・エンジンの最初の起動（GPU の下ごしらえ）が長い PC では 10〜15 秒に収まらない見込み（0.22.3 の調べた結果）。
- 0.22.3 の Task D3 の「区切りの行」（`文字起こしの状態: 区切り …`）に最初の区間の長さを書くかも、別の計画で。

## この回でやらないこと

- 送る前に見せる画面・一言の欄（持ち主の答え「押したらすぐ送る」）。画面の写しや録音の添付。
- PC や中継にためて後で送り直す（AQPR-6 のおすすめでない方。選ばれれば次の版で）。
- 落ちたときに自動で報告する（押したときだけ）。中身が同じ報告をまとめる（回数の上限と番号の取り置きだけ）。
- GitHub App の鍵（期限が無く強いが、中継に RS256 の署名を足す）。Slack のボット（AQPR-5 のおすすめでない方）。
- 0.22.2 までの版に報告の道を足す（新しい版だけ）。
- 公開した履歴を消す・書き換える（できない。B の表）。計画書を別のリポジトリへ移す。
- 配る側 natsu-releases を非公開にする（アプリが鍵なしで読むので、できない）。
- 初めの数秒の確かめの細かい設計（持ち越し）。Workers Paid（実機 8 の後に問う）。

## 確かでないこと・前提（正直に）

- **U1** 非公開の Actions の実際の費用。見積もり（C）は過去 30 日と 6 日の実行の記録と今の単価からで、今後の作業の量で大きく変わる。
- **U2** 非公開の 2 CPU の作業機で、変異確認・テストがどれだけ長くなるか（1.0〜2.0 倍の見込み）。PV-4 の `full` の1回で確かめる。
- **U3** Enterprise Cloud を 1 席・月払いで買えるか、試用の間に含まれる額と Required reviewers が画面に出るか、Pro の値段（公の値段の頁に Pro の行が無かった）。持ち主が画面で確かめる。
- **U4** natsu を非公開にした後・組織へ移した後に、この作業環境（プロキシと付けたリポジトリ）から natsu を読み書きできるか。できなければ持ち主にリポジトリを付け直してもらう。
- **U5** リポジトリを組織へ移したとき、環境・環境の秘密・環境の決まりが付いてくるか（文書で確かめていない）。手順 E の 4 で持ち主が画面で見る。
- **U6** issue の本文とコメントの上限 65,536 の単位（字かバイトか）は文書に無い。58,000 バイトにしてどちらでも収める。
- **U7** 中継の `/v1/report` の CPU の時間が無料の枠（10 ミリ秒）に収まるか（実機 8）。
- **U8** Cloudflare Workers から GitHub の API と Slack への要求が止められないか（ふつうは通る）。会社の通信の検査が、アプリから中継への 500 KB ほどの JSON を通すか（実機 7。今の音声は通っている）。
- **U9** 新しいラベルを issue を作るときに付けると、無いラベルを GitHub が作るか（文書に無い）。手順 R の 1 で先に作り、422 なら1回だけラベル無しで作り直す。
- **U10** 0.18 までの人の数（A5 の 9 回には、0.19.0 の公開の照らしの分が混ざる）。
- **U11** 分ける形の `actions/download-artifact` で、非公開のリポジトリの別の実行の成果物を、細かい権限の鍵の「Actions」の読み取りで落とせる（action の README の字）。配る側の Actions を「Disable」から変えたとき、ほかに効く設定が無いか。
- **U12** 持ち主の試作のファイルそのものは、この作業環境に無かった（`find` で探した）。前の計画と設計書の記録で読み直した。

## 計画書・設計書とコードの食い違い（CLAUDE.md の 2026-10-25 の決まり。コードに従って書き、ここに挙げた）

- **D1** 0.22.3 の計画の「［診断を書き出す］の中身」は `o = { statusText, settings, logTail, now, names, dictionary, sinceVersion, maxDays, maxLines }` と書くが、コードは `tzMin` と `secret`（`whisperEng.reqPath`）も渡す（`src/main.js:6840`〜`:6845`・`src/mainlib.js:3295` の注）。この計画はコードの形で書いた。
- **D2** `ci.yml` の「非公開のリポジトリの ubuntu-latest は CPU が 2 つ」の注は、12-08 の計画で「今は公開なので古い」とされたが、非公開にすると正しくなる（文書: 非公開は 2 CPU）。直さない（P7）。
- **D3** 12-08 の計画の R4「無料分の数え方では Windows は 2 倍」は、今の GitHub の文書（倍率は無く種類ごとの単価・含まれる分はお金の額）と違う。計画は過去の記録なので直さず、この計画は今の文書の形で書いた。
- **D4** 持ち主の言葉「初回30秒間」と、コードの最初の区間 20 秒（`FIRST_SEG_MS`）は違う（PC の中の 2 つ目からは設定の 30 秒）。体感は「20 秒の区間 ＋ エンジンの起動と計算」で 30 秒ほどになる見込み。持ち越しの節に書いた。
- **D5** `CLAUDE.md` は持ち主の試作（2026-10-17 の5つのファイル）を「読み直す」とするが、この作業環境にファイルは無い（U12）。

## 持ち主の決定との食い違い（問う）

- **KP1** 「先に natsu を非公開にして、natsu に上げる」（2026-12-14）と、2026-12-08 の頼み「Actions にお金はかけない」（`2026-12-08-ci.md` の成り立ち）。非公開にすると、どの形でも Actions の費用か作業機の手間が出る（C・D）→ AQPR-2。
- **KP2** D27・D212・AQ190-1「移り終えてから」と、0.18 までの人がまだいる見込み（A5）→ AQPR-4。
- **KP3** AQ190-12「足す（おすすめ）」（鍵を使う仕事に持ち主の承認）を、非公開でどう残すか → AQPR-2・AQPR-3。
- **KP4** 「0.22.3 に一緒に入れる」は、後の「先に非公開と報告の計画を書く」で置き換わった → AQPR-1。
- **KP5** 0.22.3 の案内（AQ2213-17 の答え待ち）とヘルプは「［状態をコピー］をチャンネルに貼る・診断のファイルを担当に送る」。この計画で［バグを報告する］に替わる → AQPR-9。
- **KP6** 持ち越しの (b) は、0.15.1 の WQ1（`overlay.html` は凍結のまま）の後で、`overlay.html` を変える → 別の計画で問う（AQPR-10 の答えの後）。

## 持ち主の試作から参考にしたこと

2026-12-14 に、失われた試作の代わりの記録（設計書「保存の土台」の「採るもの」の表と「試作で見つかった弱いところ」と、`docs/plans/2026-11-04-160.md` の表）を読み直した（U12）。名前と値は持ち込まない。

| 試作の考え（記録のどこ） | この計画での使い方 | 今のコードとの関わり |
| --- | --- | --- |
| **同じ命令を送り直しても1回しか効かない（試作では「書けたのに返事が届かない」が実際に起きた）**（「採るもの」5） | 報告の番号 `id` をアプリが作り、中継が取り置いて、時間切れの後の送り直しや同時の二つで issue を2つ作らない（K4・RR-7）。アプリの時間切れでファイルを書いた後に中継が作り終えていても、同じ番号なら次の押しは同じ issue を返す | DB の命令の送り直し（`oplog` の形）・0.22.3 の `diagRunning` |
| **命令の一覧（ホワイトリスト）。引数は型・形・長さ・件数の上限まで照らす。エラーにパスを出さない。記録には件数と符号だけ（`engine.log` は Teams に貼られることがある）**（「採るもの」6） | アプリが送る字は 0.22.3 の許した行の一覧だけ（R2）。中継は知らない欄を断り、欄ごとに形と大きさを照らす（R3 の (5)）。中継の記録は符号と数だけ（R9）。アプリの記録の新しい行も符号と数だけ（R7） | `DIAG_LOG_HEADS`・`DIAG_FREE_TAIL`・`relay/log.mjs` |
| **引数を照らさず、件数の上限も無い**（「試作で見つかった弱いところ」） | 1 人と全体の 1 日の回数（AQPR-7）・分けた数の上限 8・本文の上限 512 KiB | `relay/limits.mjs` の先に数えてから比べる形 |
| **別のプロセスが落ちると、待ちが永遠に返らない**（「試作で見つかった弱いところ」） | どの外への要求にも時間切れ（K7）を置き、どの失敗もトーストとファイルに落とす（R4・RFPR-7） | `postForm` の時間切れ・`AbortSignal.timeout` |
| **起動のたびに初めに戻す一時の項目と、残す項目を分ける**（`state-store.js` の表） | 送れた時刻と受付の番号（30 秒の二度押しの見張り）はメモリだけ。報告を PC にためない（AQPR-6 のおすすめ） | 0.22.3 の「最後の会議」などのメモリだけの値 |
| **読めた項目は残し、戻した項目の名前を知らせる**（0.16.0 の表・`state-store.js`） | 理由の符号は、形の違う項目を飛ばして次を見る（RL-1）。状態の行は 0.22.3 のまま項目ごとに「分からない」 | `statusCopyText` |
| **その場かぎりの設定を、残す設定と分けて書く**（`main.js` と `README.md`） | 中継の回数の上限は、コードの既定と Worker の変数（任意）に分け、秘密（鍵・URL）と分けて README に書く | `relay/config.mjs` の `posInt` |

**使わなかったもの:** 試作の表・欄・状態の名前と値。

## Notion の動き

この計画は Notion に寄せる動きを作らない（`notion-behavior.md` と実機の結果の項目に当たらない。リポジトリの見え方・リリースの流れ・中継の口・設定の左下のボタン1つ）。

## 自己点検

1. 持ち主の言葉（頼み・Slack・GitHub・メール・ボタン1つ・すぐ送る・natsu を先に非公開・計画を先に）は、決めたこと R1〜R9・P1〜P11 のどこかに当たる。「0.22.3 に一緒に入れる」は置き換わったので AQPR-1 で問い直す。
2. 非公開で失う物（承認・環境の秘密・枝の決まり・無料の作業機・4 CPU・保存・0.18 までの人・公開の履歴は戻らない）を B・C・D に挙げ、どれにも決めたことか問いを付けた。
3. 送る字は 0.22.3 で持ち主が決めた範囲（AQ2213-12）を広げない。メールは中継が足し、出る所は非公開の issue と Slack だけ。
4. 新しい鍵は2つまで（報告の鍵・分ける形の読む鍵）。どちらも1つのリポジトリだけ・最小の権限で、承認の API を呼べる「Deployments」を付けない。作り手は鍵を作らず、環境の設定と承認の API に触らない（CR19）。
5. 公開のリポジトリに書いてはいけない字（勤め先の名前・ドメイン・メール・人の名前・Windows の利用者名・AI のモデルの ID）を書いていない（リポジトリの持ち主の名前は `<持ち主>` と書いた）。
6. 変異の表の行は、どれも殺すテストを挙げた。分ける形の `pv-pub-*` は、AQPR-3 が (a) のときだけ作る。

## 出典

- 環境と保護の決まり: https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
- プラン: https://docs.github.com/en/get-started/learning-about-github/githubs-plans ・値段: https://github.com/pricing
- Actions の費用・含まれる額・保存・止まる時: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- 作業機の単価と分の切り上げ: https://docs.github.com/en/billing/reference/actions-runner-pricing
- 作業機の大きさ（公開 4 CPU・非公開 2 CPU）: https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- 見え方を変えたとき: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
- ルールセット（Team と Enterprise）: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
- 細かい権限の鍵の権限（Issues・Actions・Deployments の承認の API）: https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- 鍵の期限（1〜366 日か無し）: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- issue の API（ラベルは push の許しのある人だけ）: https://docs.github.com/en/rest/issues/issues
- REST の上限（中身を作る要求 1 分 80・1 時間 500）: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- 本文の上限 65,536 の報告（文書でない）: https://github.com/github/rest-api-description/issues/5399 ・ https://github.community/t/maximum-length-for-the-comment-body-in-issues-and-pr/148867
- 別のリポジトリ・実行の成果物を落とす: https://github.com/actions/download-artifact
- Slack の Incoming Webhook: https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/ ・速さの上限: https://docs.slack.dev/apis/web-api/rate-limits/
- natsu の実行の記録（`gh api repos/<ソース>/actions/runs` と `…/jobs`。2026-11-14〜12-13）・成果物の一覧（`…/actions/artifacts`）・リリースの資産の落とされた数（`…/releases`）。どれも 2026-12-14 に読んだ。
- 前の計画: `2026-11-28-190.md`（決めたこと・持ち主の手順 1〜5・CR19・K12・AQ190-12）・`2026-12-08-ci.md`（R1〜R5・AQCI-1〜5）・`2026-12-13-0.22.3.md`（決めたこと 12・AQ2213-12・裁定 DG-R21〜DG-R27）・`2026-12-09-1.0.0.md`（R6・R10）・`2026-10-19-1d.md`（Workers の枠）・設計書 D27・D102・D212・D229・SEC5・SEC6・「更新の順番」・「作り方」

## 持ち主への問い（選択式。おすすめを先頭に。理由と失うもの）

- **AQPR-1（0.22.3 を出す順）**
  - **(a) 0.22.3 を先に、今の流れで出す（おすすめ）。** 理由: 0.22.3 は作り終えて字と画面の OK を待つだけで、試している人が待つ直し（省エネの絞りから外す）と［診断を書き出す］がすぐ届く。非公開はプランの決めと持ち主の画面の手順と流れの組み替えで日がかかる。今の流れ（公開・環境 `dist`）で出せる最後の機会でもある。失うもの: ［状態をコピー］・［診断を書き出す］のヘルプと字が、次の版でまた変わる（試している人には2回の変化）。
  - (b) 0.22.3 を待ち、報告と一緒に出す。失うもの: 0.22.3 の直しが、非公開と報告の準備（数日〜）を待つ。0.22.3 の字と画面を作り直す。
  - (c) 報告の後に出す。失うもの: (b) と同じで、さらに遅い。

- **AQPR-2（非公開にするプランと費用）** 前提: 非公開にすると、natsu の CI の費用が出る（今の 6 日の速さなら 30 日で約 $140、静かな月で約 $15。2 CPU で増える見込み）。個人のアカウントの含まれる額（Free $12・Pro $18）は、ほかの非公開のリポジトリが 12 月に使い切っている。2026-12-08 の言葉「Actions にお金はかけない」と食い違う。
  - **(a) 組織を作って Enterprise Cloud（1 人 月 $21・含まれる額 $300）にし、natsu を移して非公開にする。まず試用で確かめる（おすすめ）。** 理由: 定額で、上のどの見込みも含まれる額の中。承認の一押し（Required reviewers）・環境の秘密・枝の決まりが非公開でもそのまま効き、`release.yml` の組み替えが要らない（P4〜P7 だけ）。失うもの: 月 $21。組織を作る手間と、natsu の URL が変わる（GitHub が転送する。アプリは配る側を見るので変わらない）。この作業環境の付け直し。1 席・月払いで買えるかは試用で確かめる（だめなら (b)）。
  - (b) 個人の Pro にし、承認は配る側へ移し（AQPR-3 の (a)）、Actions は使った分を払う（予算で上限）。理由: 個人のアカウントのまま。書ける鍵が要らなくなり守りが強くなる。失うもの: 月の費用が作業の量で変わる（見込み $15〜$140 と Pro の値段。予算に当たると月の途中で CI とリリースが止まる）。流れの組み替えが大きい（P8〜P11）。
  - (c) 今は非公開にしない（D27 のまま）。報告は、Issues だけの新しい非公開のリポジトリに上げ、natsu の非公開は費用を決めてから。理由: 費用が 0 で、報告をすぐ作れる（中継の `REPORT_REPO` を後で natsu に替えるだけ。issue は同じ持ち主のリポジトリの間で移せる）。失うもの: 計画書と開発の履歴が公開のまま続く（D102 の目的が遅れる）。持ち主の答え「natsu に上げる」と違う。
  - (d) 自前の作業機（Linux と Windows）で CI を動かし、無料の個人のアカウントのまま非公開にする（承認は AQPR-3 の (a)）。失うもの: 作業機を用意して手入れする手間と、その PC がふさがること。無料のプランでは環境の秘密が効かないので、中継とヘルプの出し直しの鍵をリポジトリの秘密へ移し、`main` だけの決まりを失う。

- **AQPR-3（承認の一押しの形。AQPR-2 が (b) か (d) のとき。(a) なら今のまま）**
  - **(a) 承認を配る側 natsu-releases へ移す（分ける形。おすすめ）。** 理由: 公開のリポジトリの Required reviewers は無料で効く。書ける鍵 `DIST_TOKEN` が要らなくなり、残る鍵は natsu の成果物を読むだけ。配る側は作り手が触れない。失うもの: 配る側の Actions を入れる。リリースのたびに、持ち主が配る側の［Run workflow］に札と実行の番号を入れる手が1つ増える。公開の記録に漏らさない作りの手間。
  - (b) 承認をやめ、配る側の［Run workflow］だけにする。失うもの: 二つ目の人の一押しと承認の記録。守りは「この作業環境が配る側に触れない」だけになる。
  - (c) 鍵を GitHub に置かず、公開のたびに持ち主が手元で動かす。失うもの: 自動の公開。持ち主の手が重い。

- **AQPR-4（0.18 までの版の人）**
  - **(a) 最後の呼びかけをして 1 週間待ち、落とされた数を見てから非公開にする（おすすめ）。** 理由: 0.19.0 の `natsu-update.json` が 12-06 から 9 回読まれ、まだ数人いる見込み（A5）。非公開の後は、その人に入れ直しの知らせが届かなくなる。失うもの: 非公開が 1 週間遅れる。
  - (b) 呼びかけだけして、すぐ非公開にする。失うもの: 残った人は更新が止まったまま気づかない（持ち主が個別に知らせる）。
  - (c) 数を見ずに非公開にする。失うもの: (b) と同じで、呼びかけも無い。

- **AQPR-5（Slack の仕組み）**
  - **(a) Incoming Webhook（おすすめ）。** 理由: 秘密は URL 1 つで、中継は1回 POST するだけ。送れる先は選んだ1つのチャンネルに決まるので、鍵が漏れても他のチャンネルや読み取りに使えない。失うもの: チャンネルを変えるには Webhook を作り直す。知らせの後から書き換え・スレッドにはできない。
  - (b) Slack のアプリのボットの鍵（`chat:write`）で `chat.postMessage`。失うもの: 鍵が強く（入ったチャンネルのどこにでも書ける）、中継のコードが増える。得るもの: スレッドに続けて書ける。

- **AQPR-6（GitHub や Slack が止まっているとき）**
  - **(a) その場でファイルに書き出し、トーストで伝える。GitHub が止まっていれば Slack に「上げられなかった」の1通（おすすめ）。** 理由: 0.22.3 と同じ道で、何も PC や中継にためない（メールと診断を長く持たない）。持ち主は Slack で気づける。失うもの: 利用者がファイルを送る手間（止まっているときだけ）。
  - (b) PC にためて、後で送り直す。失うもの: 診断が PC に残り、送り直しのコードと見張りが増える。古い状態が後で届く。
  - (c) 中継にためる（D1 か R2）。失うもの: 本文を中継に置く（今は本文を中継に残さない決まり: SEC6）。

- **AQPR-7（報告の回数の上限）**
  - **(a) 1 人 1 日 5 回・全体 1 日 30 回（おすすめ）。** 理由: 押し間違いと連打で issue と Slack があふれない。50 人ほどの使い方で足りる見込み。越えたらファイルに書き出す（失わない）。失うもの: 1 日に何度も困った人の 6 回目からはファイルになる。
  - (b) 1 人 1 日 3 回・全体 1 日 20 回。失うもの: より早くファイルになる。
  - (c) 上限なし（番号の取り置きと 30 秒だけ）。失うもの: 連打や壊れたアプリで issue があふれる。

- **AQPR-8（issue の題とラベル）**
  - **(a) 題「バグの報告: NaTsu <版>・<理由の符号>・<月/日 時:分>」、ラベル `bug` と `from-app`（おすすめ）。** 理由: 一覧で版と理由で見分けられ、アプリから来た物を絞れる。メールは題に入れない（本文と Slack にだけ）。失うもの: 題で誰からかは分からない（開けば分かる）。
  - (b) 題にメールも入れる。失うもの: 一覧と GitHub の知らせのメールにメールが並ぶ。
  - (c) ラベルは `bug` だけ。失うもの: 持ち主が手で作った issue と分けにくい。

- **AQPR-9（ヘルプの［状態をコピー］・［診断を書き出す］の字）**
  - **(a) 全部［バグを報告する］に置き換え、「0.22.3 までの版では［状態をコピー］と［診断を書き出す］を使う」を1段だけ残す（おすすめ）。** 理由: 古い版の人がヘルプを読んでも迷わない。失うもの: ヘルプに古いボタンの名前が1段残る。
  - (b) 全部消す。失うもの: 0.22.3 までの人が、ヘルプで自分のボタンを見つけられない。
  - (c) そのまま残し、［バグを報告する］を足す。失うもの: 今の版に無いボタンの案内が残る。

- **AQPR-10（初めの数秒の確かめを入れる版）**
  - **(a) 別の小さな計画で、0.22.3 の次の版（0.22.4）に入れる。報告はその次（0.22.5）（おすすめ）。** 理由: アプリだけの直しで、非公開・GitHub・Slack・Cloudflare の準備を待たない。持ち主が困っている「30 秒分からない」が早く直る。失うもの: 版が1つ増える（ヘルプと CHANGELOG の節も）。`overlay.html` の凍結を変える問い（KP6）が先に来る。
  - (b) 報告と同じ版に入れる。失うもの: 報告の準備（非公開ほか）を待つ。
  - (c) 0.22.3 に入れる。失うもの: 0.22.3 がさらに遅れ、作り直しと字の見せ直しが要る。

- **AQPR-11（この計画の承認）:** AQPR-1〜AQPR-10 の答えを入れた第2版で、問答の後に問う（「この第2版で作る（おすすめ）」・「計画を直す」）。初版では問わない。
