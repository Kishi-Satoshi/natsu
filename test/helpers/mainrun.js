'use strict';
const { titleAt } = require('./titles');
// main.js を偽の Electron の上で実際に動かし、記録 → 区間 → 文字起こし → 議事録の保存までを通す。
// 1 回の実行で 1 つの場面だけを試す（main.js はモジュールの中に状態を持つので、場面ごとに
// 別のプロセスにする）。結果は最後の行に JSON で出す。使い方:
//   node test/helpers/mainrun.js <FAKE_MODE> [--test] [--test-during] [--silent] [--vad] [--segs=N]
//     FAKE_MODE     … fake-whisper.js の答え方（text / empty / prompt-empty / mixed / err200 / probe500 など）
//     --test        … 記録の前に設定の［起動テスト］（app:test）を呼ぶ
//     --test-during … 最初の区間を送った直後（文字起こしの最中）に［起動テスト］を呼ぶ
//     --silent      … 区間の音声を無音にする（既定は 220Hz の音）。0.9.1 Q-2 から --recover の下書きの音声と音声入力の音声にも効く
//     --blip        … 0.9.1 Q-2: 区間の音声を「--blip-sec 秒（既定 15）の無音の真ん中に 0.6 秒の小さな音（振幅 261。窓の RMS 約 -45 dBFS）」にする
//                     （短い小さな発言。区間全体の RMS は -55 dBFS より小さい）。--recover の下書きの音声と音声入力の音声（3 秒）にも効く
//     --vad         … VAD のモデル（偽物）をモデルの隣に置く（エンジンが --vad 付きで起動する）
//     --open-help=<JSON> … 0.9.2 I-1: 起動の後に app:open-help を引数の並びの並び（例 [[],["record/pause"]]）で順に呼び、out.openHelp・out.external（shell.openExternal の住所）を書いて終わる
//     --open-link=<JSON> … 0.14.0 EB-5: 起動の後に app:open-link をこの JSON の並びの値で1つずつ順に呼び、out.openLink（答え）・out.external（shell.openExternal の住所）・
//                     out.linkSent（本体の窓へ送った page:open-link の中身）・out.engineLog を書いて終わる
//     --segs=N      … 送る区間の数（既定 2。1 つ目は 3 秒、2 つ目からは 2 秒）
//     --kotoba      … 偽のモデルの名前を kotoba-whisper のものにする（認識ヒントを渡さない場面）
//     --port=N      … 文字起こしエンジンのポート（並べて走らせるとき、呼ぶ側が重ならないように決めて渡す）
//     --discard-during … 最初の区間を送った直後に議事録を破棄する（返事を待つ間の破棄）
//     --discard-settled … --discard-during と組む。最初の区間が片付く（meeting:status の pending が 0）のを待ってから破棄する
//                        （第1d回 A-6 の点検: 止まりの見張りで控えた WAV が、破棄で消えるかを見る）
//     --after-retry … 議事録を写した後、会議の後の送り直し（認識に失敗した区間の待ち行列）が済むまで待ち、その後の区間・
//                     engine.log・要求を out.afterRetry（{ segments, engineLog, requests }）に写す（送り直しまで含めて数える場面）
//                     （0.18.1 AQ181-14 の CI の直し: 知らせ notices も写す。送り直しが済んだ後の知らせ（文字起こしの済み・要約）は DB の答えを待ってから
//                     届くので、知らせと engine.log の行が 300ms 増えなくなるまで待ってから写す（3 秒まで））
//     --after-dict  … 記録の後で辞書を保存し、認識ヒントの状態を聞き直す
//     --sum         … 要約エンジン（helpers/fake-llama.js）も置く。要約は文字起こしに無い担当・期限を混ぜて返す
//     --sum-port=N  … 要約エンジンのポート（--port と同じく、呼ぶ側が重ならないように渡す）
//     --set-type-during=T … 要約の途中で会議タイプを T に手で選び直す（要約は 1.5 秒かかる）
//     --text=…      … 偽の文字起こしエンジンが返す文（既定は「本日の議題は進捗の確認です。区間N」）
//     --managed     … 詳細設定を空にし、取り込んだ組で文字起こしする（第0b回 設計 B）。engine-small の小さな組を本物の
//                     installZip・recordInstalled で %LOCALAPPDATA%（一時フォルダ）の natsu\engine に置き、main からは
//                     engineRoot（取り込める PC か）と MANIFEST だけを差し替える。取り込んだ exe の代わりに偽の whisper を起動する
//     --managed-tamper … --managed と同じ組の whisper.dll を、大きさを変えずに書き換える（照らしで合わず、起動しない。RF3）
//     --recover     … 前回落ちた会議の下書き（文字起こし待ちの区間 1 つと、その音声）を置いて起動し、復旧の文字起こしを待って終える
//                     （記録はしない。--managed と組み合わせると、照らし終えた後に復旧が動くかを見る）
//     --slow-ack=<cmd>:<ms> … main の db.call(<cmd>) の答えを、DB が書き終えた後、main に返す前に ms だけ止める（CI の直し:
//                     混んだ機械では、復旧のページが DB に入ってから main が recovery.json を書くまでに間が空く。その間に「待ち行列が無い」を
//                     「済んだ」と読まないことを見る）
//     --hold-ack=<cmd> … 揺れるテストの直し（計画 docs/plans/2026-12-08-flaky.md の決めたこと 1）: main の db.call(<cmd>) の答えを、DB が書き終えた後、
//                     場面が手順 ["release-ack"] を呼ぶまで返さない（本物の時間で止める --slow-ack と違い、作業機の混み方に依らない）。一度放したら、
//                     後の同じ命令は止めない。--mic-feed の手順に足す: ["release-ack"]・["ipc-later", 口, ...引数]（受け口を呼び、答えを待たずに持つ）・
//                     ["ipc-join"]（持った答えを待って out.ipc に足す。10 秒来なければ決まった文を出して終了コード 4 で終わる）
//     --no-vc-runtime … --managed と組み合わせる。Visual C++ ランタイムが無い PC にする（RF4）。whenReady の後で System32 を
//                     空のフォルダに向け、Windows の外では process.platform を win32 と読ませる（main.js の engineRuntimeIssue は
//                     Windows でだけ DLL を読む）。記録はせず、engine:status・起動テスト・記録の開始の答えを見る。
//                     その後で System32 に 14.51 の DLL を置き（担当がランタイムを入れた）、起動し直さずに起動テストをもう一度押す
//     --verify-throws … --managed と組み合わせる。照らし（verifyCandidates）が例外を投げる。記録はしない
//     --repair      … --managed-tamper と組み合わせる。installed.json を同意済みにし、engine-small の偽のサーバーを開いたままにして、
//                     起動のときの照らしで壊れていた組を main が取り直し（fake-net の net.request で）、照らし直してから使うのを見る（Task 14）
//     （--sum-tamper は 0.10.0 LS-3（D59）で外した: 要約の組を取り込まない）
//     --notices=old|blocked … 0.22.3 売る前の直し（docs/plans/2026-12-22-commercial.md）: --idle --managed と組む。古い写し（old）・書けない写し（blocked）を置き、
//                     out.noticesText（起動の後の写しの字。フォルダなら null）と out.engineLog を出す
//     --retired-sum … 0.10.0 LS-4: 取り込みの置き場所（LOCALAPPDATA の下）に 0.9.x の形の要約の組（小さな表の llama-b11669 と gemma のモデル）を置き、
//                     engine-install.retireSum をその小さな表で呼ぶ。--idle のときは「要約のエンジンを消す」の記録が出るまで待ち、out.savedSettings を足す。
//                     --keep-user-data の2回目の起動では settings.json を置き直さない（retiredSumNotified を残す）
//     --no-engine=fetchable|unsupported … 詳細設定の文字起こしを空にし、何も取り込んでいない PC にする。fetchable は取り込める PC、
//                     unsupported は取り込めない PC（engineRoot だけを差し替える）。記録はしない
//                     （第1d2回 M-1: --relay・--offline・--signed-out・--local-only と組んだときは記録しない早い分かれ道に入らず、
//                     議事録・音声入力の場面を回す。エンジンの子は起こさない。会議が始まらなかったら（start.ok が偽）、区間を送らずに
//                     start・notices・engineLog・spawns と中継の写し（sttOut）を出して終える）
//     --kill-main-after-kept … 第1d2回 M-2: --relay-seq と組む。区間が片付くたびに下書きを見て、音声を残した区間（kept）が書かれていたら
//                     main ごと落ちる（process.exit(3)。結果は出さない）。--keep-user-data と組んで、次の起動の復旧を見る
//     （第1d2回 M-2: --relay-seq の場面は、区間ごとに片付くまで待った時間（ミリ秒）を out.segWaitMs に順に残す。--relay の場面の
//     out.pages[].keys は DB の発言の欄の名前（区間ごと。ページに kept の印が入っていないかを見る））
//   第1d2回 M-3（戻ったら文字起こしする）: 60 秒ごとの見回り（setInterval の名前 retryKeptWhenBack）を拾い、待たずに呼べるようにする（keptTicks）
//     --back-after … 議事録を写した後、中継の答えを c に・net.isOnline() を true にして見回りを1回呼び、待ち行列と要約が済むのを待って
//                     out.afterBack（{ pages, engineLog, relayCalls, notices, claudeCalls, files }）に写す
//     --ticks-offline=<n> … 議事録を写した後、net.isOnline() を false にして見回りを n 回呼び、増えた記録と中継への要求を out.ticksOffline に
//     --extra-queue=localonly … 起動の前に、PC の中だけの会議の下書き（draft-<開始時刻>.json。文字起こし待ちの区間 1 つと、その WAV）を置く。
//                     起動の復旧がページと待ち行列（localOnly: true）を作る。名前は --recover の draft.json より前に並ぶ（先に復旧される）
//     --extra-queue-late=localonly … --idle と組む。起動の片付けが済んだ後に、PC の中だけの待ち行列（WAV 1つと recovery.json）と、そのページ
//                     （main の DB の客で meeting.recover）を置く
//     --kept-ticks=<n> … --idle と組む。起動の片付けの後（--extra-queue-late の後）に見回りを n 回呼び、待ち行列が落ち着くのを待つ
//     --relay-req-text=<c|e|L の並び> … 中継に届いた文字起こしの要求の i 番目の答えを i 文字目にする（relay-local の setReqText。L は 0.13.2 点検の直しで足した 1日の上限の 429）
//     （0.13.2 LN-2: out.afterLogin に notices・claudeCalls・pending（page:pending の並び）を足し、待ち行列が済んだら要約が済むまで待つ。
//     --wait-queue-empty の out.afterQueue に pending・relayCalls を足す。pending の1つずつは page:pending の中身に、送ったときの recovery.json ごとの
//     区間の数 queueItems（segbuf の名前の順）を足したもの）
//     --login-after … 議事録を写した後、画面と同じ account:login でログインし、待ち行列が済むのを待って out.afterLogin
//                     （{ login, pages, engineLog, relayCalls, keptTicks（見回りを呼んだ数） }）に写す
//     （--idle の出力に engineLog・requests（偽の whisper の inference）・stt・relayCalls・files を足す）
//   第1d2回 M-4: --local-only-after=<n> … n 区間が片付いた後（n+1 区間目を送る前）に meeting:set-local-only を呼ぶ（out.localOnly に答え、
//     out.statusLocalOnly に押した後の meeting:status の localOnly・cloud、out.statusNeedsSetup に needsSetup）。--local-only も out.statusNeedsSetup を出す。
//     --back-after の out.afterBack に queues（segbuf の下の recovery.json ごとの { localOnly, items: 区間の数 }）を足す
//     --fetch-consent … 第1d2回 M-1: --no-engine=fetchable と組む。取り込み先の installed.json を consent: true（組は無い）で置く
//                     （取り込みのボタンを押したが、まだ何も取り込めていない PC。「選んだ」人）
//   第1d2回 M-1〜M-5 の点検で足した:
//     --installed-unreadable … --no-engine=fetchable と組む。installed.json を読めない（ウイルス対策が掴んでいる）PC にする
//   0.21.0 EA-1（計画 docs/plans/2026-12-09-engine-auto.md）:
//     --auto-fetch  … --no-engine=fetchable と組む。会議を始める前に、起動のときの自動の取り込み（10 秒後の時計。どの場面でも走らせずに覚える）を
//                     2回呼ぶ（2回目は次の起動の開始の形）。取り込みは通信せず、止められるまで待つ偽物にする。out.autoFetch に
//                     installed.json（installed）と取り込みの欄の写し（status）
//     --fetch-auto-consent … --no-engine=fetchable と組む。installed.json を consent・autoConsent が真（組は無い）で置く（前の起動で自動で始めた PC）
//     --fetch-steps=<JSON> … 0.22.0 AUDIT A6-7・A6-8: --no-engine=fetchable と組む（--relay・--offline などの議事録の場面とは組まない）。記録しない早い分かれ道で、
//                     起動の後に手順を順に呼び、手順ごとに { step, chosen（engine:status の chosen）, state（engine:fetch-status の state）,
//                     installed（installed.json の consent・autoConsent・declined。無ければ null）, active（手順の後の meeting:status の active） } を out.fetchSteps に積んで終える。取り込みは --auto-fetch と同じく
//                     通信せず止められるまで待つ偽物にし、空きの測りは足りる答えにする。手順: ["decline"]（engine:fetch-decline）・["start", 引数]（engine:fetch-start）・
//                     ["meeting"]（meeting:toggle）・["wait-state", 状態]（engine:fetch-status の state がそれになるまで 5 秒まで待つ。来なくても進む）
//                     （engine-install の readInstalled が印 unreadable の空の記録を返す。jsonfile の待ちは通さない）
//     --local-only-at-retry=<n> … --relay-seq と組む。n 区間目（1 から）の答え方を中継の前で 800 ミリ秒止め（delay-stt）、その区間が中継で
//                     文字になって並べ直した最初の残した区間の要求を main が出したところで（2つ目の並べ直しは segChain で待っている）
//                     meeting:set-local-only を押す（out.localOnly）
//     --extra-queue-late=cloud … --extra-queue-late=localonly と同じ形で、PC の中だけでない待ち行列を置く
//                     （--idle --kept-ticks の見回りの前に、--relay-seq の1文字目の答え方にする）
//     --fetch       … 何も取り込んでいない取り込める PC で、設定の［エンジンを取り込む］（engine:fetch-start）を押す（第0b回 Task 14）。
//                     engine-small の小さな組を 127.0.0.1 の偽のサーバーから、Electron の net.request の偽物（fake-net）で取り込み、
//                     組がそろうたびに main が照らして切り替えるのを見る（文字起こしのモデルだけ、大きさの床 50MB を超える本物の中身）。
//                     main からは engineRoot・MANIFEST と、係の http の許し（requireHttps: false）・空きの測り方だけを差し替える
//     --crash       … --managed と組み合わせる。照らし終えた組で起動した文字起こしエンジンが、ウイルス対策に DLL を消されて
//                     0xC0000135（3221225781）で落ちる（Linux のプロセスはこの番号で終われないので、最初の起動だけ 'exit' を
//                     その番号で出す偽の子にし、その前に whisper.dll を消す）。同意済みで偽のサーバーを開いたままにし、
//                     main が照らし直して使うのをやめ、取り直してから使い直すのを見る（第0b回 Task 14・RF3）
//     --crash-ok    … --crash と同じ落ち方だが、ファイルはそのまま（照らし直して合う: 落ちたときの案内のまま、組は使い続ける。
//                     0.15.1 GV-2b: --gpu-set と組むと、取り込んだ GPU 版の組（runtime: 'bundled'）の案内と記録の行にランタイムの字が無い）
//   0.15.1 GV-2（計画 docs/plans/2026-11-04-151.md の Task GV-2・D126。偽の whisper の GPU の型は fake-whisper.js の FAKE_GPU）:
//     --gpu-set     … --managed と組む。取り込んだ組を GPU 版の組に見立てる（engine-small の vk: 印 vulkan・runtime のある試験のピン）
//     --old-set     … --managed と組む。前のピンの組（印の無い engine-small）だけがそろった PC。main のピンは GPU 版の組（エンジンだけ違う）。
//                     engine-small の GPU 版の偽のサーバーは開いたまま。起動のときの自動の取り込み（10 秒後の時計）は走らせずに覚え、会議を始めた直後に呼ぶ
//                     （記録中は係が待つ）。写した後に、切り替えて GPU 版の組を起こすのを待ち、トレイの［エンジンを停止］と見回りで片付けを回して out.oldSet に
//     --old-consent=yes|none|paused|declined … --old-set の installed.json の同意（既定 yes。declined は 0.21.0 EA-1: 同意なしで断った PC）
//     --win32       … whenReady の後で process.platform を win32 と読ませ、System32 を 14.51 の偽の DLL のある一時フォルダに向ける
//                     （--gpu-set・--old-set は既定で付く）。終わりの片付けの前に元に戻す
//     --seg-settle  … 0.15.1 GV-2b: 区間（最後を除く）を送るたびに、片付く（meeting:status の pending が 0）のを待ってから 300 ミリ秒置く
//                     （区間の間が分の単位の本物の会議の形。落ちたエンジンの終わりを main が受けてから次の区間を送る）
//     --back-settle … 0.15.1 GV-2b: --back-after で、つながった後の見回りの待ち行列が片付くまで 15 秒まで待ってから写す
//     --warm-settle … 0.15.1 rv52 の直し（R51）: 会議を始める前に起動の先読みの、始めた後に会議の始めの先読みの起こしたエンジンが
//                     終わる（engine.log の「…が終了しました」の行が起こした数に届き、1 秒の間に新しく起こさない）のを待ち、
//                     そのときまでに起こした数を out.warmSpawns に [起動の先読みの後, 会議の始めの先読みの後] で残す
//                     （準備の前に落ちる偽の whisper で、先読みが最初の区間の待ちと重なるかで起こした数を時刻で変えない）。
//                     rv54 の直し（R53）: 写す前に、締めの後の文字起こし待ちが残して止まる（「復旧の文字起こしを保留」）のと、
//                     起こしたエンジンが全部終わるのを待ち、out.engineLog と out.spawns（写し）を同じときに取る
//     出力に served（fake-whisper の served の行）・engineRootFiles（取り込み先の頭のファイルとフォルダの名前）を足す。--old-set は
//     out.calcAtStop（記録を止める前の「文字起こしの計算:」の行）も
//   0.15.1 GV-2b（第9版）: --gpu-state・--driver（reg.exe の偽物）・--gpu-platform・--ng-ok-at-stop と、出力の gpuState・regCalls・gpuStateAtStop・
//     liveFailed を外した（印のファイル・ドライバの鍵・-ng の形を作らない）
//     --slow-load   … 画面の読み込みを、起動のときの照らしが済むまで終えない（読み込み中に送った知らせは画面に届かない。
//                     main は読み終えてから送る: noticeMainWin）
//     --json-scene=名前 … 第1a回の保存の守りの場面（helpers/json-scenes.js）。readyResolve() の直後に分かれ、場面が済んだら出力して終える。
//                     - 場面の files（userData からの相対パス → 中身。関数なら { base, userData } を受け取る。
//                       base = { localServerExe, localModelPath, localPort, sumPort }）を、ふだんの settings.json の代わりに置く。
//                       prepare(userData) があれば置いた後に呼ぶ。env があれば main.js を読む前に process.env に入れる。
//                     - engine が無い場面は --no-engine=unsupported と同じ（取り込めない PC。エンジンは起こさない: 手のパスがあっても
//                       偽の子を返すだけ）。engine が真なら、手で設定した偽の whisper を本当に起こし、起動を待つ。
//                     - 部品の待ち（jsonfile の sleepSync）を何もしない関数にする（読み直しの約1秒・名前の変更のやり直しの約0.5秒を、
//                       場面ごとに待たない。待ちの長さは jsonfile.test.js が見る）。
//                     - faults（helpers/faulty-fs.js の rules）があれば、src/ の中のファイルが読む fs にだけ faultyFs(faults) を渡す。
//                     - dbDelayMs があれば、main の db.call（DB の客）の答えをその分だけ遅らせる（DB のプロセスの返事がさらに遅いとき）。
//                     - setTimeout に渡された retrySettingsRead・retryHistoryRead・retryDraftRecovery は走らせずに timers[名前] に入れる。
//                     - 画面の読み込みは --slow-load と同じで、窓が2つ（録音バー・本体）できた後に読み終える（起動の知らせは
//                       did-finish-load で送られる）。
//                     - act(ctx) を呼ぶ。ctx = { handlers, listeners, app, wins, power, timers, clearedTimers, shortcuts, store, jsonfile, electron, userData,
//                       read(rel), waitFor(cond, ms), sleep, toneWav(sec), out, launches, launchPlan, closeLaunch（0.22.1: launchPlan の hold で持った窓を閉じる）, fakeKids }。fakeKids は engine の無い場面で
//                       main が起こそうとしたエンジンの偽の子（{ cmd, kills }。kill() を呼ばれた回数）。app・窓・power（powerMonitor）は on／once で受け口を覚え、
//                       emit(ev, …) で呼べる。窓は setPosition の値を getPosition で返し、作ったときに app の browser-window-created を
//                       出す。wins は作った順（createOverlay が先、createMainWindow が後）。read(rel) は無ければ null、あればバイト。
//                     - 出力（最後の行の JSON）: scene・notices（app:notice の文）・files（userData の下のファイルの相対パス。区切りは /。
//                       engine.log と segbuf の WAV も含む）・settingsText・historyText（無ければ null）・engineLog（時刻を落とした行）・
//                       spawns・themeSource・windows（作った窓の数）と、act が out に入れたもの（同じ名前なら act のもの）。
//                     - 第1b回 Task A-2: 場面の local（%LOCALAPPDATA%＝一時フォルダからの相対パス → 中身）を main.js を読む前に置き、
//                       displays（無ければ 1920×1080 が1つ）を偽の screen が返す。ctx に mainWin（本体の窓 = wins[1]）・
//                       readLocal(rel)・localAppData を足す。本体の窓は act が normal（getNormalBounds の値）・bounds（getBounds の値）・
//                       minimized を入れられ、webContents は on／once／emit で受け口を呼べる。出力に windowOpts（本体の窓を作ったときの
//                       x・y・width・height・minWidth・minHeight・backgroundColor）・maximizeCalls・zooms（setZoomFactor の値の順）・
//                       winStateText（<LOCALAPPDATA>/natsu/window-state.json の中身。無ければ null）・localFiles（区切りは /）を足す。
//                     - 第1b回 Task A-3: 録音バーの窓（wins[0]）の executeJavaScript は、main.js の PAUSE_ENSURE_ON・PAUSE_ENSURE_OFF と
//                       同じ文だけを受けて偽の録音バーで本物と同じに動く（場面の overlayPause: 'lost-once'・'late'）。ctx に releasePause()、
//                       出力に overlayJs（流された文の 'on'／'off' の順）・overlayPaused（偽の録音バーの状態）・balloons を足す。
//     --stt=<mode>  … 第1c回 A-4: オンラインの文字起こし。127.0.0.1 の偽の送り先（helpers/fake-stt.js）を mode の答え方で開き、
//                     secrets.json に偽の鍵（偽の safeStorage の暗号）を openai の名前で置く。0.7.0 U-1（設計書 D5）から送り先は OpenAI に
//                     固定なので、偽の Electron の net.request が https://api.openai.com/v1 を偽の送り先へ書き換える（out.netHosts に
//                     書き換える前の宛先のホストを残す）。mode が cert のときは、OpenAI への要求に
//                     net::ERR_CERT_AUTHORITY_INVALID を返す（makeFakeRequest の before。fake-stt の答え方は text）
//     --consent=ask|off … 前の版（0.6.0 まで）が書いた cloudTranscribe をその値で置く（--stt と組む。0.7.0 では読まれないことを見る）
//     --legacy-provider … 前の版が書いた送り先 sttProvider: 'custom'・sttBaseUrl: 偽の送り先・sttModel: 'whisper-large-v3' を置く（読まれないことを見る）
//     --key-for=<id> … 鍵を openai でなくその名前（groq・custom）で置く（ほかの送り先の鍵を OpenAI へ送らないことを見る）
//     --no-key      … secrets.json を置かない
//     --key-unreadable … 偽の safeStorage の decryptStringAsync が投げる（鍵のファイルはあるが復号できない）
//     --offline     … net.isOnline() が false
//   0.10.0 LS-2（D59・決めたこと 103〜105。要約は Claude Code だけ・要約待ち・つながったら自動で作る）
//     --summary-offline … Claude Code に届かない（net.isOnline() が false から始まる。--offline と同じ形で、文字起こしは手元）。
//                     届くかの覚え（online.js）は false の答えを覚えないので、戻したらすぐ届く
//     --summary-online-after=<ms> … --summary-offline と組む。議事録を写した後 ms 待って net.isOnline() を true にし、見回り（retryKeptWhenBack）を
//                     2回呼ぶ。それぞれの後の { pCalls（偽の claude の -p の数）, pages（議事録の場面のページの形） } を out.summaryBack に順に積む
//     --summary-reconnect … --summary-online-after と組む。続けて net.isOnline() を false にして見回りを1回、true に戻して見回りを1回呼び、
//                     その後の形を out.summaryBack に足す（つながり直し）
//     --summary-later[=trash] … 0.22.0 AUDIT AU-6: --summary-online-after と組む（--summary-reconnect の後）。つながったまま main の時計を 15 分の 1 秒前まで
//                     進めて見回りを1回、さらに 1 秒進めて見回りを1回呼び、それぞれの後の形を out.summaryBack に足す。=trash は2つ目の前にページをゴミ箱へ
//     --local-only  … 記録を始めた後、最初の区間の前に［この会議は PC の中だけ］を押す（画面と同じ IPC の meeting:set-local-only。
//                     out.localOnly にその返事、out.statusLocalOnly に押した後の meeting:status の localOnly と cloud）。
//                     --recover と組むと、置く下書きに localOnly: true を書く
//     （議事録の場面では、記録を始めた直後の meeting:status の cloud をいつも out.statusCloud に入れる）
//     --no-whisper  … 設定の whisper の実行ファイルを無いファイルにする
//     --no-whisper-after-start … 0.9.0 B-2（F14）: 議事録の記録を始めた直後に、偽のモデル（この場面が作ったもの）を消す（会議の途中で手元の
//                     エンジンが使えなくなった形。NATSU_E2E_MODEL の本物のモデルとは組めない: 消さずに止める）
//     --claude=<mode> … 第1c回 B-3: オンラインの要約。設定の claudeExe を偽の claude（helpers/fake-claude.js）に向け、FAKE_CLAUDE_MODE に
//                     mode を、FAKE_CLAUDE_LOG に記録のファイルを置く（spawn は偽の whisper と同じく node で台本を起こす）。
//                     mode が missing か、--claude が無ければ claudeExe を無いファイルに向ける（Claude Code が入っていない PC。PATH を探さない）。--stt と組むと、Anthropic へ
//                     届くかの確かめが偽の送り先に届いてオンラインになる（--stt が無ければ、確かめは fake-net の守りで死んで手元になる）
//     --claude-delay=<ms> … 0.10.0 LS-2: --claude=slow の偽の claude が -p に答えるまでの待ち（FAKE_CLAUDE_DELAY）
//     --claude-auth=<method> … 偽の claude の auth status が返す authMethod（FAKE_CLAUDE_AUTH。既定 claude.ai）
//     --set-type-live=<鍵|auto>[,…] … 0.11.0 M-4: 録音中（最初の区間の後）に meeting:set-type を呼ぶ（--live-memo=<文> があれば先に meeting:set-memo）
//     --quality=<all|on|off> … 0.11.0 Q-3: 設定 qualityScore。--resum-quality=<…> … 要約の後にその設定にして［要約を再生成］（out.qualityBefore・out.resum）
//     --resum-after-edit … 0.13.0 点検4: 要約の後に画面の役で行を1つ消して［要約を再生成］（out.editedBefore・out.resumEdit・out.editedAfter）
//     --legacy-general … 0.11.0 P-12: 要約の後、ページを前の版で手で一般・その他を選んだ形（meetingType 'general'・typeAuto 偽）にして［要約を再生成］（out.legacyGeneral）
//     --claude-stdin … 0.12.0 SP-4: 偽の claude の記録に標準入力の全文（stdinText）を書かせる（--claude と一緒に使う）
//     --live-memo-doc=<JSON> … 0.14.0 MB-3: 録音中（最初の区間の後）に meeting:set-memo へメモの行の並び（memoDoc）を送る（答えは out.liveMemoDoc。--live-memo の後）
//     --sum-md=<名前> … 0.11.0 M-3: 偽の claude が返す要約の Markdown を test/fixtures/summaries/<名前>.md にする（--claude と一緒に使う）
//     --db-down     … 第2a1回 M-2b: 議事録の DB のプロセス（偽の utilityProcess の中の本物の server.js）の SQLite が trigram を持たない
//                     （helpers/no-trigram.js を子の中で先に読む）。自分の確かめが通らず、DB は「使えない」で起きる。場面の dbDown でも同じ
//   第2a1回 M-3（録音と DB のつなぎ）の旗。どの場面でも、main の客の頼み（call: 'call'・'ack'・'fail'、send: 'send'）と、下書きを書くたび
//   （'draft'。pageId と区間の数）・clearDraft（'clearDraft'）を順に out.trace へ残す（--draft-trace はその場面の印。中身は同じ）
//     --kill-db-during … 最初の区間が文字起こしされて下書きに書かれ、写しとして DB に届いたら、DB の子を思わず落ちたことにする（fork.crash）。
//                        録音は続ける（客が起こし直す）
//     --kill-main-during … 同じ所で main ごと落ちる（process.exit(3)。結果は出さない。DB の子も一緒に止まる）
//   0.12.0 SP-3a（計画 docs/plans/2026-10-22-120.md）: 2つの流れの議事録（偽の録音バーがマイクと相手の声の区間を4つ目つきで送る）
//     --two-streams=<名前かパス> … test/fixtures/streams/<名前>.json（か JSON のパス）の並びで、偽の時計を1こま（既定 100ms）ずつ進め、
//                     main が overlay:level-ask を送ったこま（main の askLevel の setInterval は拾って本物の時計では回さない）だけ
//                     { mic, sys, warn, vMic, vSys, segMic, segSys, sysOk } を答え、overlay:cut（その流れの今の番号）か区間の時計（最初は 20 秒・
//                     その後は main が言った長さ）で、その流れの区間を締めて { buffer, durationMs, final, meta: { src, seg, t0, last } } を送る。
//                     区間の WAV は声ありのこまが 220Hz の音（振幅 amp）・声なしのこまが quietAmp（既定 0）で、末尾の3つの標本 [3, -3, 番号] に
//                     文の番号を入れる（--relay=tagged の偽の OpenAI はその番号の文を返す）。最後に止め、両方の流れの最後を送る（後の方に final）。
//                     並びの欄: tick・mic・sys（「v40 -10」のような声あり v・なし - のこまの数の並び）・amp・quietAmp・texts（{ mic: [...], loopback: [...] }。
//                     流れごとの区間の順の文。無ければ区間ごとに違う文）・sysLostAt（ms。その時に相手の声の取り込みが切れる: 先に overlay:source
//                     false、その後に相手の声の区間を last で送る）・drift（区間ごとに長さを短く言う ms）・noT0（t0 を送らない）・
//                     pauseAt・pauseMs（一時停止）・sysBack（一時停止の再開で相手の声をまた取り込めた）・killAt（その時に最初の区間が DB に入るのを
//                     待って main ごと落ちる）・badMeta（最初の区間の4つ目を壊す）・badLevel（奇数のこまの答えを壊す）・say（[{ src: 'mic'|'loopback', at, text }]。
//                     その流れの区間のうち at を含む区間の文。texts より先）・silentText（{ mic: true } ならその流れの区間の文を全部空に）・
//                     sourceSays（false なら、相手の声の区間を送るのに overlay:source は取り込めなかったと言う: main の照らしを見る）
//                     lastOrder（'mic-first' なら止めた後にマイクの最後を先に送り、lastGapMs（既定 500）待ってから相手の声の最後を送る。点検の直し C1）・
//                     dropLast（'loopback' なら相手の声の最後を送らない: main の締めの待ちの見張りを見る。main の twoFinalWait の時計は 2 秒で回し、
//                     言った長さを out.two.finalWaitMs に書く）
//                     出力に two（{ asks, asksPaused, cuts, meetingLevel, quietAsked, sent: [{ src, seg, t0, durationMs, bytes, last, final }] }）を足す
//     --sys-lost-at=<ms> … 並びの sysLostAt と同じ（並びより先に効く）
//     --kill-main-at-begin … 録音を始めて、始めたときの写し（meeting.begin）が DB に届いたら、区間を1つも送らずに main ごと落ちる
//                        （process.exit(3)。発言の無い下書きと空の写しが残る。M-3 の点検で足した）
//     --purge-save-fail-once … 取り消しの控え（purge-pending.json）の最初の書き込みを1回だけ EPERM にする（ウイルス対策が掴んだ。M-3 の点検で足した）
//     --keep-draft-after-finalize … 締めの返事（meeting.finalize の ack）の後の最初の clearDraft で、下書きの unlinkSync を1回だけ EPERM にする
//                        （ウイルス対策が掴んだ。store.clearDraft は失敗を黙って飲むので、下書きが残る）
//     --keep-user-data=<フォルダ> … userData をこのフォルダにし、終わっても消さない（2回の起動で同じ userData を使う）。フォルダに data/ が
//                        もうあれば --recover は下書きを置かず、そこにある下書きを復旧させる（out.draftPageIdBefore にその pageId）
//     --set-title-during=T … 要約の途中（1.5 秒）に、画面と同じ口（ctx.appCall）で題名を T に直す。--set-title-after-sum=T は要約の後に直す
//     --secret-text  … 偽の文字起こしが「秘密の語を含む発言です区間N」を返す。--discard-during と組むと、その語が写しとして DB に届くまで
//                      待ってから取り消す（out.secretSeen）。どの議事録の場面でも、出力の dbHas に終わる前の natsu.db と -wal のバイトに
//                      その語（「秘密の語」）があったか
//     --kill-db-at-discard … --discard-during と組む。取り消す直前に DB の子を落とし、取り消しの返事を待たずに（起こし直す前に）終える
//     --idle         … 記録しない。起動の片付け（取り消しの残りの送り直し・下書きの復旧・meeting.settle）が済むのを待って、ページと dbHas を出す
//   第1d回 A-9（RL16・RF41）: 更新の再起動の守りの場面
//     --restart-during=meeting|finalizing|idle|closing … 偽の app に relaunch（回数を out.relaunches、そのときの DB の客の状態を
//                        out.relaunchDb に残す）・exit（何もしない）・getAppPath（一時フォルダの下の書ける空のフォルダ）を足し、main の
//                        updater.apply（取り込み）を、回数を out.applyCalls に数えて { ok: true } を返すだけの偽物にする。
//                        meeting    … 議事録の最初の区間を送った直後（録音中）に app:restart（out.restart）と update:apply（out.apply）を呼ぶ。
//                                     録音はそのまま続けて締める（今の議事録の場面と同じ出力）
//                        finalizing … 偽の DB（fake-utility の holdReply）が締めの返事（meeting.finalize）を止める。止めている間に
//                                     録音の状態（out.stateHeld）・app:restart（out.restartHeld）・update:apply（out.applyHeld）を見て、離して
//                                     要約の結果まで待ってから app:restart（out.restartAfter）を呼んで終える（out.pages・engineLog）
//                        idle       … 記録せずに update:apply（out.apply）と app:restart（out.restart）を呼んで終える
//                        （0.22.0 AUDIT A2-3: update:apply は本体の窓の webContents を送り手にして呼ぶ。idle は先に update:check を呼ぶ。偽の取り込みは
//                        受けた住所と SHA-256 を out.applyArgs に、偽の確かめは --update-check の値を足した決まった更新（UPDATE_URL・UPDATE_SHA）を返す）
//                        closing    … （A-9 の点検）main の db.close を止めたまま app:restart を呼び、閉じている間に会議（meeting:toggle の答えを
//                                     out.startWhileClosing、会議のホットキーの後に会議中かを out.meetingWhileClosing）と音声入力のホットキー
//                                     （録音バーの overlay:start の回数を out.overlayStartsWhileClosing）を試す。離して out.restart まで待って終える
//   0.22.0 AUDIT（計画 docs/plans/2026-12-09-0.22.0.md の総点検の結果）:
//     --update-scene=guard|late … --restart-during と同じ偽の app と偽の updater（確かめ・取り込み）で、更新の当ての口を見る。
//                        guard … 確かめる前の update:apply（out.applyNoCheck）・update:check（out.check）・本体の窓でない送り手の update:apply（out.applyOther）・
//                                本体の窓から、画面が別の住所と SHA-256 を渡した update:apply（out.applyMain）・もう一度（out.applyAgain）を呼んで終える（A2-3・A3-6・A3-9）
//                        late  … 確かめて当てた（out.apply）後に会議を始め、app:restart（out.restart）と update:apply（out.applyLate）を呼んで終える（A3-4）
//     --update-check=<JSON> … 偽の確かめの答えに足す値（sha256 を空に・url を http に など）
//     --second-early=<JSON> … main の whenReady が動く前（起動の DB を待つ間より前）に、2つ目の起動（second-instance）をこの argv で出す（A2-2）。
//                        --mcp-steps の出力に winGuards（作った窓ごとに、作ったときに web-contents-created の受け口（security.install の守り）があったか）を足す
//   第1d回 A-2（RL10）: ログインの場面
//     --relay=<mode> … 本物の中継のコード（relay/）を 127.0.0.1 で動かす（helpers/relay-local.js。後ろの偽の OpenAI は fake-stt の mode）。
//                        偽の Electron の net.request が src/relay.js の RELAY_BASE を中継の口へ書き換え、書き換える前の道（/auth/start など）を
//                        順に覚える。場面の ctx に relay = { mail(local, domain), setFront(mode), db, calls() } を足す（codeFor は第1d回 W-6 で外した）
//                        （calls() は覚えた道の写し。setFront は relay-local の中継の前の答え方: '' ・'drop'・'html401'）
//     --no-store     … 偽の safeStorage の isAsyncEncryptionAvailable が false（暗号にできない PC。secrets.js は保存を断る）
//   第1d回 A-3（RL11）: 文字起こしを中継へ送る場面。--relay の議事録・音声入力・復旧の場面は、main を読む前にログインの種をまく
//   （A-11 から: 偽の Access が出した cookie を packCookies でまとめ、偽の safeStorage の暗号で secrets.json の relay に置く）。settings.json の
//   accountEmail にそのメールを書く。json の場面は scene.relaySeed のときだけ種をまく（access-ipc はログインしていない形から）
//     --relay=<mode> の mode は fake-stt の答え方（text・500・slow・429・429-long・quota・badjson・drop・drop-first）のほか、
//                        daily-cap（中継の DAILY_USER_SEC を 4）・daily-cap-all（DAILY_ALL_SEC を 4）・upstream-auth（偽の OpenAI が 401）・
//                        foreign401（中継の前が HTML の 401: setFront('html401')）・415（中継の前が文字起こしの口にだけ 415 not-wav）・
//                        cut-first（中継の前が最初の文字起こしの要求だけを返事せずに切る）・lag（第1d回 A-5: 中継の前が文字起こしの要求を
//                        300 ミリ秒止める。待ちが積もる背圧の場面）
//     --signed-out   … ログインの種をまかない（ログインしていない PC）
//     --revoked      … 種をまいた cookie の人を、main を読む前に偽の Access で取り消す（A-11 から。Access の前が 401: ログインが切れた PC）
//     --relay-env=<JSON> … 中継の設定の値を足す（計画 docs/plans/2026-12-25-hc-inhouse.md の HC_ENABLED など）
//     --relay-down   … RELAY_BASE を、だれも聞いていない 127.0.0.1 の口へ書き換える（中継が落ちている・届かない）
//     --relay-cert   … RELAY_BASE への要求は net::ERR_CERT_AUTHORITY_INVALID で死ぬ（会社の通信の検査が証明書を差し替えた）
//     --key-for=<id> … --relay と組むと、前の版の鍵（groq・openai・custom）も secrets.json に置く（中継へ送らないことを見る）
//   第1d回 A-4（F11・K2）
//     --old-keys     … secrets.json に 0.7.0 までの鍵（groq・openai・custom。平文は json-scenes.js の OLD_KEY_TEXT）を足し、
//                        退けた控え secrets.json.broken-2026-10-01T00-00-00-000Z も置く（起動のときに purgeOld が消すことを見る）
//   第1d回 A-11（RL10・F20・F21・F22・F26・F27）: ログインは Cloudflare Access の窓。--relay はいつも relay-local の偽の Access の前を置き
//   （startRelayLocal({ access: true })）、種まきは札でなく cookie: main を読む前に偽の Access が出した CF_Authorization を relay.packCookies で
//   まとめ、偽の safeStorage の暗号で secrets.json の relay に置く（--revoked は種の人を偽の Access で取り消す: rl.revokeAt）。
//   偽の Electron に session.fromPartition を足す（名前ごとに helpers/fake-net.js の makeFakeSession。setPermissionRequestHandler・
//   setPermissionCheckHandler・on('will-download') を覚える。名前が persist: で始まれば、本物と同じく userData の下に Partitions のフォルダを作る）。
//   窓を作ると app の 'web-contents-created' を出し（security.install の守りが付く）、webContents.session はその partition の偽の session。
//   ログインの partition の窓（偽のログインの窓）は loadURL で、そのときの動き（--access-login・ctx.access.mode）のとおりに出来事を起こす:
//     ok        … Access のホストへのフォームの送り（will-navigate）と /auth/done への転送（will-redirect）を起こし、偽の Access がその人
//                 （r.mail('kaigi')）に出した CF_Authorization と、しまってはいけない cookie（CF_AppSession・親のドメインの CF_Authorization・
//                 ほかのホストの cookie）を partition に置いてから did-navigate（/auth/done・200）
//     denied    … 同じだが、cookie は会社のドメインでない人のもの（/v1/me が 403 denied）
//     nocookie  … cookie を置かずに did-navigate 200
//     denied403・notready … did-navigate が 403・503
//     failload  … did-fail-load（-130 ERR_PROXY_CONNECTION_FAILED・本体の枠）
//     wander    … 許していないホスト（https://evil.example/phish）への will-navigate（本体の枠）
//     other-team … natsu-test.cloudflareaccess.com への will-navigate（通るはず。窓をそのホストに留める）の後、other-team.cloudflareaccess.com への
//                 will-redirect（本体の枠。止めるはず。止めなければ窓を閉じる）。出力の窓ごとの otherTeamPrevented
//     cancel    … 利用者が窓を閉じる（'closed'）
//     hold      … 何も起こさない（ctx.access.close() で閉じるまで開いたまま）
//     unreadable … 窓の動きは ok のまま、偽の safeStorage の復号が ctx.access.allowDecrypt() まで失敗する（起動のときに復号できない: F26）
//   0.13.2 LN-4（LR21 の台の決まり）: 偽の窓は ready-to-show を起こした後、main が show() を呼んだ窓（押して開いた窓）だけを上の動きで進める。
//   showInactive() だけで出た窓（自動で開いた窓）は --auto-login=<上の動き> が無ければ何もしない（後から show() が来たらそのとき進める）。
//   loginWins の窓ごとに inactive（showInactive の数）を足した
//   --relay-expired … 種の cookie の期限が切れている（起動で消して L3・B3: F19）、--old-token … 種が nt1_ の札（起動で消して記録1行）
//   出力に loginWins（作ったログインの窓ごとに { webPreferences, modal, parent, width, height, title, show, openHandler（新しい窓を頼んだ答え）,
//   accessFormAllowed, redirectAllowed, wanderPrevented, shown, closed }）・loginWin（最初の1つか null）・cookiesOnDisk（userData の下に Partitions が
//   あるか）・accessPerms（ログインの partition の権限の頼み・確かめ・ダウンロードの答え）を足す。ctx.access = { mode(m), wins(), close(), cookies(),
//   allowDecrypt(), mail, navProbe() }（navProbe は A-11 の点検: 本体の窓・録音バー・開いているログインの窓に、ログインの窓なら通す移動を起こし、通したかを返す）。ctx.relay.revoke() は偽の Access の取り消し、ctx.relay.block() は種の人を止めたメールにする
//   --relay の議事録・音声入力・復旧の場面の出力に、stt（中継の後ろの偽の OpenAI が受けた要求）・relayCalls（main が中継へ送った道の順）・
//   relayLog（中継の記録の行）・netHosts・secretsRaw・recoveryKept・decrypts・balloons を足す（--stt と同じ形）
//   ctx.relay に revoke()（A-11 から: 偽の Access で種の人を取り消す）・sttRequests()・seededMail・base（中継の口。場面から直に GET /auth/me を聞く）を、ctx に advanceClock(ms)（main の Date.now と
//   中継の試しの時計を ms だけ進める）を足す
//   ctx.setOnline(bool) … 偽の net.isOnline() の答えを場面の途中で変える（--offline の場面は false から始まる）
//   0.9.4 S-2（PC への要求の待ち時間）: 場面を起こす側が NATSU_TEST_LOCAL_TIME_SCALE（0〜1。待ち時間に掛ける）を渡す。
//     --seg-ms=<ミリ秒> … 議事録の区間の長さ（durationMs）をこの値にする（音声のバイトは今のまま）
//     --pace=<JSON> … 起動の前に data/local-pace.json を置く（model: "same" は偽のモデルの名前と大きさ、at: "now-<日>" は日数の前）
//   0.9.4 S-3（音声を失わない）:
//     --recover-again=<n> … 議事録を写した後（--after-retry の後）、設定の保存（settings:save。保留の復旧を引き直す）を n 回。そのたびに
//                     復旧の記録の行（止めました・保留）か待ち行列が無くなるのを 3 秒まで待ち、out.again に { pages, queue（recovery.json の中身）, wavs, requests（増えた要求の数）, log } を写す
//                     （0.18.1 点検の直し（CR22）: summaryStarts … その引き金の間に要約の走りを始めた数）
//     --delete-pages-then-recover … その後、議事録を全部消して（page.delete）設定を保存し、out.afterDelete に { queue, wavs }
//     --recovery-save-fail … 0.22.0 AUDIT A1-5: recovery.json の一時ファイルをいつも開けなくし、締めの答えの後の out.afterSaveFail に
//                        { drafts（残った下書きの名前）, queues（recovery.json の数）, wavs（segbuf の WAV の数）}
//     --skip-at-stop … 最後の区間を送った後、1 区間が文字になるのを待って meeting:skipPending（out.skip・out.skippedSegs）
//     --wait-queue-empty … 議事録を写した後、待ち行列が無くなるまで待ち、out.afterQueue に { pages, notices, chats（偽の llama の要求の数）, wavs }
//     --extra-queue=localonly3 … --extra-queue=localonly の形で、文字起こし待ちの区間 3 つ
//     out.chatsAtFinalize・out.summaryAtFinalize … 議事録の要約の欄が埋まった（か要約ができた）ときの偽の llama の要求の数と要約の欄。out.queueAfterRetry … --after-retry の後の待ち行列
//   第1d回 A-5（D16）: 区切りの長さの場面
//     --relay-seq=<並び> … 区間 i を送る前に、中継の答え方を並びの i 文字目にし（relay-local の setAnswer: c・n・5・l・u・a・e・L）、
//                        その区間が文字になるか失敗するまで（meeting:status の pending が 0）待ってから次を送る（区間と並びが1対1）。
//                        --relay が無ければ --relay=text と同じ。--segs が無ければ区間の数は並びの長さ
//     出力（議事録の場面と json の場面）に overlaySent（録音バーへ送った overlay:start の payload と overlay:segment-ms の値の、送った順）と
//     order（'overlay:start'・'overlay:segment-ms' と、中継へ送った要求 'relay <道>' の順）を足す。届くかの覚えの長さを縮めるのは、
//     main を起こす側が渡す試しだけの環境変数 NATSU_TEST_ONLINE_MEMO_SCALE（src/online.js）
//   第1d回 A-6（RL14・D17）: 文字起こしの状態の場面
//     出力（議事録の場面）に sttSeen（本体の窓へ送った meeting:update の stt の、前と違ったものだけの並び。会議の外の null は入れない）と sttAt（帯の符号 → その符号が
//     初めて帯になった meeting:update の区間 [{ id, text, failed, wav }]。wav はそのとき segbuf にその区間の WAV があるか）を足す
//     --retry-after=<n> … n 区間を送って片付いた後（n+1 区間目の答え方にしてから、送る前）に、画面と同じ IPC の meeting:retry を
//                        返事を待たずに2回続けて呼ぶ（out.retry に2つの返事）。並べ直した区間が片付く（pending 0）のを待ち、そのときの
//                        stt と区間（sttAt と同じ形）を out.retried に残してから、続きの区間を送る
//     --retry-at-stop … 最後の区間を送った直後（会議を止め、最後の区間を文字起こししている間）に meeting:retry を1回呼ぶ（out.retryAtStop に返事）。
//                        並べ直した区間は最後の区間の後ろに並ぶので、締めが［もう一度］の返事を待つかを見る（A-6 の点検で足した）
//     --relogin-after=<n> … n 区間を送って片付いた後に、画面と同じ IPC の account:login（偽のログインの窓は ok。第1d回 A-11 で
//                        account:start・account:verify から替えた）でログインし直す（out.relogin = { login }）。その直後の meeting:status の stt を out.reloginStt に残す
//   第1d回 A-8（RL15・D17）: 録音中のページが見えないときの Windows の知らせ。偽の Electron に Notification を足し、show() した
//   { title, body } を out.notifications に残す（議事録の場面）。本体の窓（wins[1]）は既定で見えていて前にあり（isVisible・isFocused が true）、
//   会議を始めた後に画面と同じ meeting:live-shown true を送る（録音中のタブを開いた画面と同じ）
//     --main-hidden    … 本体の窓が隠れている（isVisible が false。show() で見える）
//     --main-minimized … 本体の窓が最小化している（isMinimized が true。restore() で戻る）
//     --live-not-shown … 会議を始めた後に meeting:live-shown false を送る（窓は前でも、録音中のページを開いていない）
//     --no-notify      … Notification.isSupported() が false（出せない PC）
//     --click-notify   … 出した知らせを、出した直後に押す（click を起こす）
//     --reload-main    … meeting:live-shown true を送った後に、本体の窓の画面の読み込み直し（did-start-loading）を起こす
//     --main-unfocused … 本体の窓が見えていて最小化もしていないが、前にない（isFocused が false。ほかのアプリで作業している。focus() で前に）
//     --notify-throws  … 偽の Notification の show() が投げる（Windows の知らせが壊れていても、区間を落とさないことを見る）
//     出力に mainWinCalls（本体の窓の show・focus・restore の呼ばれた順。起動の後から）と showLive（本体の窓へ送った meeting:show-live の数）を足す
//   出力に足すもの（議事録の場面）: pages[].id・title・recovered、files（userData の下の相対パス）、dbStarts（DB の子を起こした回数）、trace
//   ctx.appCall(cmd, args) … 画面と同じ役 app の口（客の rendererPort() で作る偽の MessageChannelMain の口）で DB に頼む。書く命令には
//                      'a:' + randomUUID の tx を付ける。答えは result（失敗は Error に .code）。場面（act）にも渡す
//   第2a1回 M-2b: 偽の Electron の utilityProcess.fork と MessageChannelMain は helpers/fake-utility.js のもの（worker_threads の中で
//   本物の src/db/server.js が動き、<userData>/data/natsu.db に書く）。main の客（src/db/client.js の makeDbClient）を捕まえ、
//   場面は DB の用意（ready か down）を待ってから act を呼ぶ（場面の noDbWait なら待たない）。議事録の読み（ctx.store と、この台の store の listPages・getPage・
//   getTranscript）は helpers/dbpeek.js の読み取り専用の接続で natsu.db を見る（下書きなどほかの名前は本物の store のまま）。
//   ctx に dbMeta(key)（natsu.db の meta の値。無ければ undefined）・dbState()（客の state()）・dbCrash(code)（今の DB の子を思わず
//   落ちたことにする: fake-utility の fork.crash）・dbStarts()（DB の子を起こした回数）・mainSent()（本体の窓へ webContents.send した
//   channel の並び。読み込み中で届かなかったものも）を足す。本体の窓の webContents.postMessage
//   は出力の portsSent（{ win: 'main' | 'overlay', channel }）に残す。終わるときは客を閉じてから process.exit する（Windows で
//   一時フォルダの natsu.db を掴んだまま消さない）
//   第2a1回 M-4（移行の窓・毎日の控え）: 偽の Electron に dialog.showMessageBox を足す（場面の dialog: 無い = ［移す］、'quit' = ［今は移さずに
//   終える］、'hold' = ctx.answerDialog(i) まで答えない）。app.quit() は回数を数え、場面の quitEmits なら before-quit を出す。
//   setTimeout の checkDailySnapshot も timers に入れる（場面が自分で呼ぶ）。DB の用意を待つ場面は、main が用意の後に聞く起動の様子
//   （db.status）の返事も待ってから act を呼ぶ（その直後に送る知らせ D2〜D8 を出力に入れる）。ctx に dialogs()・answerDialog(i)・quitCalls()・trace()・
//   snapshotKinds()（snapshot.take を頼んだ kind の順）・mainState()（meeting:status から idle・meeting・meeting-finalizing）・overlayDone()
//   （録音バーの done の文の順）・mainProgress()（本体の窓へ送った meeting:progress の文の順）を足す。出力に dialogs・quitCalled・overlayDone・pages（{ id, title }。act が pages を入れたらそちら）を足す
//   0.7.0 の前の直し（第2a1回 M-4 の残り）: 偽の dialog.showMessageBoxSync（閉じる・終了の確かめ）は { message, detail, buttons } を
//   syncDialogs に順に残し、場面の closeAnswer（無ければ 1 = ［キャンセル］）を返す。ctx に syncDialogs()・powerBlocks()（省電力の抑止の
//   ['start', type, id]・['stop', id] の並び）を足す
//   main を読む前に、いつも process.env に ANTHROPIC_API_KEY と CLAUDE_CODE_OAUTH_TOKEN を置く（課金の変数が子に渡らないことを見る。RF25）。
//   出力に足すもの: claude（偽の claude の記録。無ければ []）・pages[].route・pages[].blocks（型と cites の数だけ）・pages[].citeStat
//   偽の Electron の net.request は、https://api.anthropic.com/ を偽の送り先の /anthropic へ書き換える（--stt と --claude を両方
//   付けたときだけ。--claude の無い場面は、要約の経路の確かめが fake-net の守りで死んで今どおり手元の llama になる。ほかの外の宛先は
//   書き換えず fake-net が死ぬ: 試験が外へ出たら赤）。Tray の displayBalloon は out.balloons に残す。
//   --stt のときの出力に足すもの: stt（偽の送り先の要求の一覧）・pages[].route・balloons・secretsRaw（secrets.json の中身）・
//   recoveryKept（segbuf の下に recovery.json と WAV が残っているか）・decrypts（偽の safeStorage で鍵を復号した回数）。--recover と組むと、復旧が済むか止まるのを待って同じ形で出す
//   0.9.0 B-2（BN2・F14）: オフラインの帯の見張り。main が setInterval に渡す名前 watchOffline の関数を拾い、本物の時計では回さない
//   （何もしない間隔を代わりに渡す: 場面の実際の時間で出し消しが揺れないため。clearInterval は数える）。出力の offlineWatch に
//   { started（拾った数）, cleared（その間隔を止めた数） }
//     --net-seq=<秒:on|off の並び> … 議事録の場面で、偽の時計（会議を始めた時刻 + 秒）を 1 秒ずつ進め、その秒の net.isOnline() の答えを並びの
//                        とおりにして（例 0:on,10:off,13:on。並びの間は前の値のまま）、拾った watchOffline をその偽の時刻で呼ぶ。区間 i は
//                        --net-seg-at の i 番目の秒（無ければ最初に off になる秒の 5 秒後から 5 秒ごと）に送り、片付く（pending 0）まで待つ。
//                        最後の区間は、並びの最後の秒の 12 秒後まで進めてから会議を止めて送る。--no-engine とも組める（記録を始める。
//                        始められなければ out.start を出して終える）。出力に netProblems（[秒, 帯の符号か null] の移り変わり。meeting:status の
//                        stt.problem）と netSegs（送った区間ごとに { s, problem }。片付いたときの帯の符号）を足す。議事録ができた後に
//                        watchOffline をもう1回呼ぶ（本物の間隔なら録音の後 1 秒以内に来る1回。録音していなければ見張りは自分で止まる）
//     --net-seg-at=<秒,秒> … --net-seq の区間を送る秒
//   0.9.0 レーン O（録音バー。計画 docs/plans/2026-10-20-090.md の O-1〜O-4。今の旗の動きは変えない）
//     --settings-json=<名前> … ふだんの settings.json に、json-scenes.js の PILL_SETTINGS[名前] を重ねて置く（前の版の録音バーの位置）。
//                        --keep-user-data のフォルダに settings.json がもうあれば置かない（2回目の起動）。out.settingsBefore に置いた値
//     --displays=<並び> … 偽の screen の画面（x,y,幅,高さ を ; で区切る。作業領域。画面の大きさは高さに 40 を足す）。場面の displays が先
//     --idle と組むと、出力に settings（終わりの settings.json の生の文字）・settingsGet（起動の直後に画面と同じ口で呼んだ settings:get）・
//     engineLog を足す
//     O-2: 録音（議事録）を始めた直後に、録音バーの画面と利用者の手の代わりをする（panelAct。旗が無ければ何もしない）
//     --panel-size=<w>x<h> … 録音バーの画面から overlay:size（{ w, h }）が来た形にする（--drag-steps が無ければ同じ大きさを2回）
//     --drag-to=<x>,<y> … 録音中に録音バーの窓の中心をその点へ動かし（move）、moved を送る（OS のドラッグの終わり）
//     --drag-steps   … --drag-to の動きを3回の move にし、2回目の後に --panel-size の大きさを送ってから moved
//     --cursor-to=<x>,<y> … 録音を始めた後に偽のカーソルをその点へ動かす（既定は 0,0）
//     出力に overlayBounds（録音バーの窓の setBounds の並び）・overlayForms（送った overlay:form）・overlaySent・panel（boundsAtStartList・afterSize・
//     duringDrag・afterMoved・slotAfter・settingsChanged・patched（本体の窓へ送った settings:patched の並び））を足す。録音バーの窓（wins[0]）は setBounds の大きさと位置を getSize・
//     getPosition・getBounds で返す（作ったときは作ったときの width・height）
//     O-4: --hide-panel … 録音の始めの後に録音バーから overlay:hide-panel を送り、panel.hide.afterHide（meeting:status の panelHidden・
//                        トレイの項目の名前・録音バーの窓の hide／show／showInactive と送った overlay:phase の並び）を写してから、画面から
//                        panel:show を送る（panel.hide.show・afterShow）
//          --hide-panel=error … 隠した後に録音バーからマイクのエラー（audio:error）を送り、panel.hide.afterError を写して終える（結果を出す）
//          --hide-panel=next  … 隠した後に議事録を破棄して（0.15.1 ND-2 まで音声入力の取り消し）、もう一度始め、panel.hide.afterNext を写す（その後は今の流れ）
//          --hover-panel      … 縦の形の見張り（watchPanelHover。名前で拾う）を偽のカーソルで回す。panel.hover に、横の形の間（ドラッグの前に
//                        カーソルを窓の中へ）の { sent, intervals }・縦の形にした後の intervals・送った overlay:hover の並び（sent）・
//                        隠した後に送った並び（afterHide）・隠した後の見回りで見張りを止めたか（cleared）
//   0.9.1 Q-4（話し声が無いときに自動で止める。計画 docs/plans/2026-10-21-091.md）
//     --quiet-seq=<並び> … 議事録の場面で、, で区切った字を順に行う（今の区間の並びの代わり）。区間: s（2 秒の無音）・t（2 秒の音）・b（3 秒の --blip の音）。
//                        区間の長さ（durationMs。会議の時計）は --quiet-seg-ms（既定 60000）。:<字> で中継の答え方（--relay-seq と同じ字。既定 c）、*<n> でくり返し。
//                        区間はそれぞれ片付く（meeting:status の pending が 0）まで待つ。動き: k（画面と同じ meeting:keep-going。答えは out.keepGoing）・
//                        x（手で止める。最後の区間は空）・X（手で止める。最後の区間は 60 秒の無音）・P（一時停止して偽の時計を 20 分進めて再開）・
//                        d（破棄して、その場で出力して終える）・S（無音の区間を送り、文字起こしが済む前に一時停止する。分けるのは一時停止の間）・R（再開）。main が自分で止めたら（overlay:stop を送ったら）、最後の空の区間を送って並びを止める（out.quietStopAt）。
//                        出力に quietTrace（字ごとに { i, tok, asked（meeting:status の quiet があるか）, active, stopping }）・quietText（初めの quiet.text）・
//                        stopCalls（overlay:stop を送った数）・overlaySeq（送った overlay:phase と overlay:stop の順。stop は { stop: true }）・
//                        notifyClosed（偽の Notification の close() の数）・pageDur（議事録の durationSec と pauses）を足す
//     --auto-stop=off・--auto-stop-min=<n> … 置く settings.json の autoStopQuiet: false・autoStopMin: n
//   0.9.3 M-2〜M-5（会議の検出と音の波。計画 docs/plans/2026-10-22-093.md）
//     --mic-feed=<JSON> … 会議の検出の場面。NATSU_TEST_MIC_WATCH を立て（Windows の外でも main が見張りを起こす）、main が起こす見張りの PowerShell
//                        （-Command の中身に CapabilityAccessManager がある powershell.exe）は本当には起こさず偽の子を返す（stdout に場面が行を書く）。
//                        起動の後に JSON の手順を順に行い、出力して終える（記録の今の流れは回さない）。手順:
//                        ["line", 文]（今の見張りの stdout に1行）・["sleep", ms]・["clock", ms]（偽の時計を進める）・["exit", code]（今の見張りが落ちる）・
//                        ["start"]（画面と同じ meeting:toggle で議事録を始める）・["stop"]（止めて最後の空の区間を送り、idle に戻るのを待つ）・
//                        ["save", 足す設定]（settings:save）・
//                        ["ipc", 名前, ...引数]（handle なら待って答えを out.ipc に、on なら送るだけ）・["theme", dark]（偽の nativeTheme を変えて updated）・
//                        ["live", bool]（画面の meeting:live-shown）・["quit"]（before-quit と will-quit）・["snap", 名前]（その時の見張りの数などを out.snaps に）・
//                        （0.13.0 ED-5: snap に escape（Escape が全体のホットキーか）・["focus-main"]・["blur-main"]（本体の窓の focus・blur））・
//                        0.9.4 D-1: ["hotkey-meeting"]（会議のホットキー）・["tray-start"]（トレイの［議事録の記録を開始］）・["bar-stop"]（録音バーの［停止］）・["finish"]（止めた後の最後の空の区間を送り、idle に戻るのを待つ）。
//                        ["wait-show", n]（パネルの窓の showInactive が n 回になるまで待つ）・["cursor", x, y]（偽のカーソル）・["minimize"]（本体の窓を最小化して minimize）。
//                        snap には録音バーへ聞いた overlay:level-ask の数（asks）も入る（M-5）
//                        出力: micSpawns（見張りの引数）・micKills・restartDelays（setTimeout の restartMicWatch の ms。5ms 後に本当に呼ぶ）・nudge（パネルの窓の
//                        作ったときの opts・呼んだ関数の並び calls・送った sent）・mainWinCalls・mainSentAll（本体の窓へ送った [channel, 中身]）・engineLog・
//                        notices・settingsText・state（meeting:status の active）
//     --detect=off・--detect-mute=<id,…> … 置く settings.json の meetingDetect: false・meetingDetectMute
//     --dark … 偽の nativeTheme.shouldUseDarkColors を真で始める
//   0.12.1 LV-2〜LV-3（会議を出たら止める。計画 docs/plans/2026-10-24-121.md）
//     --leave=off … 置く settings.json の autoStopLeave: false（設定「会議を出たら自動で止める」がオフ）
//     --mic-feed の手順に足す: ["pause", bool]（画面と同じ meeting:set-paused。偽の録音バーが答える）・["click-notice", n]（n 番目に show() した偽の Notification を押す）・
//                        ["discard"]（画面と同じ meeting:discard）・["db-fail", cmd]（main の客の次の1回のその命令を断る。点検の直し 3）。snap に sentN（本体の窓へ送った数）・notes（偽の Notification の数）。出力に notifications（{ title, body, closed }）・
//                        notifyClosed・pageDur（ページごとの { id, durationSec, pauses }）を足す
//   0.13.0 RDY-1（録音の前のページ。計画 docs/plans/2026-10-24-130.md の第2部）
//     --mic-feed の snap に足す: drafts（下書きのファイルの名前）・draft（最初の下書きの { memo, meetingType }。無ければ null）・dbSent（main の客が
//                        送った・呼んだ DB の命令の名前。中身は入れない）・status（meeting:status の { active, prep }。prep の欄が無ければ 'none'）。
//                        出力に pageMemos（ページごとの { id, memo, meetingType }）を足す
//   0.14.0 MB-3: snap の draft に memoDoc（下書きにあるときだけ）・snap に liveMemo（meeting:status の { memo, memoDoc }）・pageMemos に memoDoc（あるときだけ）。
//                        --idle の出力に dataFiles（data の直下の名前）・ページの形に memoDoc
//   0.13.2 LN-4（計画 docs/plans/2026-10-28-132.md）
//     --mic-feed の手順に足す: ["wait-login", n]（ログインの窓が n 個できるまで待つ）・["wait-login-closed", n]（閉じたログインの窓が n 個になるまで待つ）・
//                        ["online", bool]（偽の net.isOnline() を替える）・["tick"]（文字起こし待ちの見回りを1回）・["login-close"]（開いているログインの窓を利用者が × で閉じる）。
//                        snap に logins（作ったログインの窓の数）、出力に loginWins（窓ごとの記録の写し）を足す
//   0.13.2 LN-5: --mic-feed の手順に ["final-only"]（最後の空の区間を送り、待機に戻るまでだけ待つ）・["wait-finalized"]（締めの答えまで待つ）。
//     --idle の --extra-queue-late=held（held・失敗・止まった区間と音声の無い区間の待ち行列）と --retranscribe（［もう一度文字起こし］を押す。上の注）
//   0.13.2 点検の直し 5: --db-delay=<ms>（main の db.call の答えを毎回 ms 遅らせる。json-scenes の dbDelayMs と同じ。--mic-feed の場面で使う）
//   0.13.2 点検の直し 4: --retranscribe-during-tick（見回りの回が区間を送っている途中に［もう一度文字起こし］を押す。上の --retranscribe と組む）
//   0.13.2 点検の直し 2: --mic-feed の手順に ["wait-settled"]（起動の片付け＝下書きの復旧が済み、meeting.settle を頼むまで待つ）・snap に settled
//   0.13.2 点検の直し（重要 1）: --extra-queue-late=held-all（3区間とも held の待ち行列）・--retranscribe-ticks=<n>（押した回が止まった後に見回りを n 回。out.afterTicks）
//   0.15.1 ND-2（計画 docs/plans/2026-11-04-151.md・D114）: 音声入力の場面（--dictate・--dictate-twice・--dict-back・--dict-delete・--dict-clear・--old-dictwait・
//                        --done-dictwait・--wait-dictwait・--dict-rename-busy-once・--max-history・--focus-main-during-dictation・--after-dict-queue・--restart-during=dictation・
//                        手順 dictate・dictate-cancel・dictate-in-natsu と整えの手順）は音声入力と一緒に消した。足した旗: --history-file=ok|broken（正しい 500 件か壊れた
//                        JSON の history.json）・--dictwait=<n>（data/dictwait に WAV を n 個。8 日前・1 日前・1 分前の時刻の名前）・--old-settings（hotkey・autoPaste・
//                        aiTidy・maxHistory のある settings.json）・--refuse-keys=<キー,…>（偽の globalShortcut.register が断る）・--paster-log（常駐の PowerShell の
//                        偽の口に書けるようにして、送った行を out.pasterLines に）。--mic-feed の手順に ["seg", 秒]（会議の区間を1つ送り片付くまで待つ）・
//                        ["copy", 文]（画面の［コピー］。呼んだ手番の同期の間だけ win32 と読ませる）・["close-main"]（本体の窓の閉じるボタン。out.closes）・
//                        ["session-end"]・["save", 足す設定, 送らないキーの並び]。snap に keys（登録しているキー）・tray（[名前, 押せるか]）・tip（ツールチップ）・
//                        powerOn・dialogsN・relayN。出力に registerLog・escapeLog・pasterLines・clipWrites・overlaySent・relayCalls・handles・ons・
//                        userKeepBefore・userKeep（前の音声入力のファイルのバイト・更新の時刻・名前）・pageSegs
//   0.14.0 DQ-3（口述の整え。計画の決めたこと 47・52・55〜57・R63・BQ24 (a)・BQ35）: --relay の場面は、中継の整えの口 POST /v1/text/tidy を本物の中継へ渡さず、
//                        ここの偽の整えの口（127.0.0.1 の小さなサーバー。偽の Access の前は通らない）へ書き換える（relayPaths・order には数えない）。答え方は
//                        --tidy=<答え方>（既定 404 = 整えの口の無い前の版の中継）と、--mic-feed の手順 ["tidy", 答え方]（{ text, lines } の物は 200 でその答え。
//                        '401' login・'403' denied・'404'・'429' busy・'cap' 429 daily-cap・'503' not-ready・'502' upstream・'drop' 切る・'hold' 答えずに持つ）・
//                        ["tidy-release", 答え方]（持っている要求にその答え方で答える）・["wait-tidy", n]（整えの口が n 回受けるまで待つ）・
//                        ["tidy-time-up"]（main の 2 秒の待ちの時計 tidyTimeUp を今すぐ鳴らす。偽の時計: --relay の --mic-feed の場面は tidyTimeUp を走らせずに覚える。
//                        ほかの --relay の場面は本当の時計で鳴らす）・["wait-dict-end"]（["dictate-in-natsu", { hold: true }] で待たなかった終わりの合図を待つ）。
//   0.14.0 EK-6 直し2（R201）: --mic-feed の手順に ["ipc-from", 'overlay'|'main', 名前, …引数]（送り手の窓を決めて IPC を呼ぶ）。
//                        出力（--mic-feed と sttOut）に tidy（{ requests: [{ body, cookie, xrw, type }], waits: [tidyTimeUp の ms] }）と、--mic-feed に overlayPhases を足す。
//                        --relay-text=<文> … 中継の後ろの偽の OpenAI が返す文字起こしの文（既定は fake-stt の文。後ろに「区間<n>」が付く）。
//                        --settings-add=<JSON> … 置く settings.json に重ねる（aiTidy・removeFillers など）。キーに null を渡すと、そのキーを書かない
//                        （0.18.1 AQ181-14: --keep-user-data と組むと、2回目の起動ではフォルダの settings.json を置き直さず、1回目に main が書いた形を残して、
//                        この起動の一時フォルダの物（エンジン・モデル・ポート・claude）だけを差し替える。差し替えた後の中身を out.settingsPlaced に出す）
//   0.13.2 LN-1（LR14。計画 docs/plans/2026-10-28-132.md）
//     --finalize-delay=<ms> … 偽の DB の締め（meeting.finalize）の答えを ms 遅らせる。--mic-feed の出力に pageFinal（ページごとの { id, title, phase（meeting.phase） }）を足す
//     --quiet-mic … --quiet-seq の場面でも偽の見張りを起こし、字 T（見張りに mic teams:1）・L（mic -）を足す（どちらも偽の時計を 2 秒進める。Ruling R2）
//   0.10.0 C-2（Claude デスクトップへの MCP の登録。計画 docs/plans/2026-10-20-100.md）
//     app.getPath('appData') は一時フォルダ（日本語と 𠮷）の AppData-Roaming。MCP の場面（--claude-config・--mcp-steps）だけ app.getAppPath() がリポジトリの根
//     --claude-config=<場面> … 起動の前に Claude デスクトップの設定ファイルを置く（none: フォルダだけ・plain: 好みの設定だけ・others: 好みの設定と
//                        ほかのサーバー2つと利用者の控え .bak・bom: others を BOM 付きで・broken: 途中で切れた JSON・array: []・other-natsu: 印の無い natsu・
//                        readonly: others を読み取り専用で・msix: %APPDATA% はフォルダだけで、%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming\Claude に others・noclaude: どちらのフォルダも無い）
//                        0.10.1 CD-2 で足した場面（%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc = data・…\claude_zz9test0000aa = data2。Claude-Data の直の下に README.txt）:
//                        msix-only: 前の場所だけに others・data: 新しい場所に見本と、ほかの道具の控え .rea.backup。前の場所は印 .user-data-left.* だけ・
//                        data-msix: 新しい場所に見本（natsu 無し）・前の場所に others と今の NaTsu の natsu と印・data-two: data と data2 に見本・
//                        roaming-data: %APPDATA%\Claude に others と新しい場所に見本・data-broken: 新しい場所が壊れた JSON・前の場所に others・
//                        msix-broken: 新しい場所に見本・前の場所が壊れた JSON（見本は作った値で、JSON.stringify(v, null, 2)・終わりの改行なし）
//     --data-has-natsu … data-msix の新しい場所の見本にも今の NaTsu の natsu を置く（手で写した形）（0.10.1 CD-2）
//     --claude-race … NaTsu が Claude の設定ファイルを書いた直後に、preferences に鍵を1つ足して書き戻す（Claude が書き戻した形）（0.10.1 CD-2）
//     0.10.1 点検の直し: 場面 three（%APPDATA%\Claude と前の場所に others・新しい場所に見本）・--claude-fail-write=N（Claude の設定ファイルへの N 回目の書き込みを EBUSY）・
//                        --claude-fail-restore（NaTsu の戻しを EBUSY）・--claude-race-before（控えを写した直後・書く前に Claude が書く）・--claude-race-other（1つ目を書いた直後に
//                        前の場所の natsu を消す）・--claude-root=<フォルダ>（%APPDATA% と %LOCALAPPDATA% をその下に。2回目の起動では場面と、--keep-user-data の settings.json を置き直さない）・
//                        手順 ["claude-hide", 場所]・["claude-show", 場所]（Claude のフォルダを隠す・戻す）
//     0.10.1 2回目の点検の直し: 場面 data-link（新しい場所の子が %APPDATA%\Claude へのリンク。Windows はジャンクション）・stale-two（2つの場所に印のある古い natsu）・
//                        none-data（%APPDATA%\Claude はフォルダだけ）・--claude-race-before=N（N 番目の控えの後だけ）・--claude-future-bak・--claude-bak-exist・
//                        --claude-create-after-plan・--claude-race-plan=N・手順 ["claude-busy-reads", N]
//     0.10.1 3回目の点検の直し: 場面 stale-broken（古い natsu と壊れた JSON）・--claude-fail-restore-write（戻しの一時ファイルの書き込みを途中で EBUSY）
//     --mcp-gone  … 置く settings.json に、前に登録した印 mcpRegisteredFor（ファイル 1・版 0.9.4）を書く
//     拡張機能（計画 docs/plans/2026-12-29-claude-ext.md）: 場面 roaming-only（%APPDATA%\Claude に others と今の NaTsu の natsu）・--settings-extra=<JSON>（置く settings.json に足す）・
//                        手順 ["paper"]（場所の紙の中身を out.mcpPaper に）・["ext-file"]（写した拡張機能のファイルを out.extFile（base64）に）・["old-tick"]（前の登録を外す見回りを呼ぶ）・["old-tick-go"]（待たずに呼ぶ。D261）・["before-quit"]（終わり始める。D261。出力の tickMs は見回りの間隔）・
//                        ["mcp-server", 版, [method…]]（本物の MCP のサーバーを、この場面のデータの場所で起こして聞く。版が空なら拡張機能からでない形）。出力に openedNow・revealed
//     --open-fail … shell.openPath が誤りの字を返す
//     --mcp-stale … 置く設定ファイルの mcpServers の頭に、場所の違う NaTsu の登録（印あり）を足す
//     --tasklist=<running|stopped|fail> … 偽の execFile が tasklist.exe に答える（動いている・動いていない・失敗）。呼んだ引数を out.tasklistCalls に
//                        （0.10.1 CD-3: 「fail,running,fail」のように並べると呼ばれるたびに順に答える。MCP の場面で旗が無ければ stopped。D261: slow-stopped は 400ms 遅れて stopped）
//     --packaged・--protocol-default … app.isPackaged を真に・isDefaultProtocolClient を真に（LN-3。呼んだ口は out.protocolCalls）
//     --login-item=<JSON> … 0.22.3 SU-B: Windows の自動起動の登録の偽物に、起動の前から { args, enabled } の登録を置く（refuse は書けない形）。
//                        呼んだ setLoginItemSettings の引数は out.loginCalls、今の登録は out.loginItem（計画 docs/plans/2026-12-22-startup-on.md）
//     --argv=<JSON> … main を読む前の process.argv（[execPath, ...JSON]。LN-4 のリンクで起こされた形）
//   0.22.2 Task L（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・14・15）:
//     --default-app … main を読む前に process.defaultApp を真にする（開発の起動 electron . の形。--argv=["."] と組む）
//     --fresh       … settings.json を置かない（何も無い userData の初めての PC。--keep-user-data と組むと2回の起動で同じ userData）
//     --mcp-node-env=missing|0|empty … --claude-config（BODIES の形）の設定ファイルの頭に、今の場所の印のある natsu を、env の ELECTRON_RUN_AS_NODE を
//                        無い・'0'・空にして置く（形の古い登録。決めたこと 15）
//     main.js を読んだ後で、app.requestSingleInstanceLock が呼ばれていなければ（起動の守りに当たって頭の return で止まった）、場面を回さずに
//     { stray: true, lockCalls, whenReadyCalls, exitCalls（app.exit の番号の並び）, wins（窓の数）, trays, secondInstanceListeners, engineLog, files } を出して終える。
//     --mcp-steps の出力にも lockCalls・whenReadyCalls・exitCalls・trays・secondInstanceListeners・files を足す
//     --mcp-steps=<JSON> … 起動の後に手順を順に行い、出力して終える: ["status"]・["register"]・["unregister"]（mcp: の IPC。答えは out.ipc に）・
//                        ["claude-door", 命令, 引数, 待つ ms]（0.18.0 CU-1: 扉の客で DB に Claude の書き込みを頼む）・["db-event", 知らせ, 待つ ms]（main の客の onEvent へ直に。
//                        どちらも、その後に本体の窓へ送った claude:wrote と pages:updated（一覧は ID の並び）を out.wrote に1つずつ）・
//                        ["files", 名前]（その時の設定ファイルを out.snaps に）・["sleep", ms]・["save", 足す設定]（画面と同じ settings:save）・["second-instance", argv]（2つ目の起動）・["ipc-raw", 名前, 引数]。出力: bootConfigs（0.10.1 CD-4: 手順の前の claudeConfigs）・claudeConfigs（roaming・msix・data・data2 ごとに text（BOM も含む）・
//                        backups（NaTsu の控えの名前）・backupTexts・others（ほかのファイルの名前）。フォルダが無ければ null）・notices・engineLog・settingsText・dataDir
//   0.22.2 Task C（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 5・8）: ChatGPT への MCP の登録（偽の codex の mcp。helpers/fake-codex.js）
//     --codex-mcp=<ok|add-noop|add-fail|get-error|old|missing> … 設定の codexExe を偽の codex（missing は無いファイル）にし、偽の codex の答え方
//                        （FAKE_CODEX_MCP）を決める。main を読む前に HOME と USERPROFILE を一時フォルダ（日本語と 𠮷）に向け（本物の ~/.codex に触れない）、
//                        子に渡らないはずの OPENAI_API_KEY を置く
//     --codex-home=<default|custom|relative|missing> … CODEX_HOME を外す・一時フォルダ（ある）・相対の場所・無いフォルダにする
//     --codex-mcp-config=<empty|others|same|stale|stale-env|off-stale|other> … 起動の前に Codex の設定（config.toml。偽の codex だけが読む JSON）を置く
//                        （empty: 置かない・others: ほかのサーバー1つと好みの設定・same: others に今の NaTsu の natsu・stale: 場所の違う natsu・
//                        stale-env: ELECTRON_RUN_AS_NODE の無い natsu・off-stale: 場所が違ってオフの natsu・other: 印の無い natsu）
//     --mcp-steps の手順 ["gpt-status"]・["gpt-register"]・["gpt-unregister"]（mcp:chatgpt- の IPC。答えは out.ipc に）・["gpt-files", 名前]（その時の
//                        Codex の設定を out.snaps に）・["gpt-mode", 答え方]（FAKE_CODEX_MCP を変える）。出力に codexConfig（text・backups・backupTexts・dir）と
//                        codexCalls（偽の codex の記録）を足す
//   0.18.1 PF-1（計画 docs/plans/2026-11-25-181.md）:
//     --cpus=N      … main.js が読む os.cpus() の数を N にする（スレッドの既定と前の版の既定の移しを、機械の CPU の数に関わらず見る）
//   0.18.1 PF-4:
//     --start-when-recovering … 会議を始める前に、偽の whisper が区間（試しでない）の要求を受けるまで待つ（起動の片付けの会議の後の文字起こしの頼みが
//                     エンジンの中にある間に録音を始める。--extra-queue と hang-first・FAKE_HANG_N=1 で、その頼みが返らない形にする）
//     --start-in-again=<k> … 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR23）: --recover-again の k 回目（0 から）の引き金の前に、偽の whisper の起動を
//                     2.5 秒遅らせ（FAKE_START_MS）、その回で区間が 3 回目の時間切れで保留になり（CR22: 止めずに次の区間へ進む）、次の区間のためにエンジンを起こし直して
//                     まだ要求を受けていない間に録音を始める（会議の後の頼みがエンジンの起動を待つ間に切られる）。会議の後の文字起こしが止まる（理由: busy）のを待って
//                     out.cutCold（{ log: その回の engine.log・queue: その時の待ち行列・spawnsBefore・spawnsAfter: 録音を始める前と止まった後の起こした数 }）に写し、録音を止める
//     --orphan=same|other … 起動の前に、前の NaTsu が残したエンジンの形を置く: 文字起こしのポートを塞ぐ node のプロセスを起こし、その番号と
//                     偽の whisper の名前（fake-whisper.js）を <userData>/data/engine-proc.json に書く。偽の execFile は tasklist.exe の
//                     「PID eq <番号>」に、same なら fake-whisper.js、other なら other.exe の名前で答える。呼んだ引数を out.tasklistCalls に、
//                     塞ぐプロセスが終わりまで生きていたかを out.orphanAlive に、出力の時の engine-proc.json を out.engineProcFile に
//   0.18.1 PF-3: --pace の stamp が "same" なら、main がこの場面で使う印（{ set: 'manual', threads: 起こすときの数, prio: 2 }）にする
//     --prio=fail   … main.js の os.setPriority が EACCES で投げる。旗が無くても、main.js の os.setPriority は本物を呼ばずに
//                     out.prioCalls（{ pid, priority, kid: 起こした子の pid か }）に残す（試験の偽の whisper の優先度を下げない）
//   0.22.3 Task D2・D3（計画 docs/plans/2026-12-13-0.22.3.md の Task D2・D3 のテスト）:
//     --userinfo=<名前|throw> … main.js の os.userInfo() の username をその名前にする（throw なら投げる: 消す字の決まりの名前を読めない PC）
//     --paster-answers=<並び> … Windows の常駐の PowerShell の偽の口を書けるようにし（送った行は out.pasterLines・場面の ctx.pasterLines()）、
//                     cpu <番号> <pid> の命令に並びの順で答える（cpu:<数>・cpu:x・cpu:none（答えない）・cpu:other（違う番号で答える）。尽きたら答えない）
//                     0.22.3 Task Q: qos <番号> <pid> <名前> には qos:<符号>（ok・clm・err-5 など）・qos:none（答えない）・qos:other（違う番号）・qos:die（答えずに終わる）・
//                     qos:hold（場面の ctx.pasterRelease(符号, 番号) まで答えない。番号を省けば先に持った物）で、尽きたら答えない。qos-prep <番号> には prep:<符号>・
//                     prep:none で、尽きたら ready。標準入力を閉じると終わる（台本が $null を読んで終わる形）。起こした -Command の字は場面の ctx.pasterSpawns() に
//     --paster-quick-exit … 0.22.3 Task Q: 偽の常駐の PowerShell が起こして 10 ミリ秒で終わる（制約付き言語モードの PC の見込みの形）
//     --not-win32 … 0.22.3（裁定 DG-R36・DG-R37。Windows の CI run 49104764412・49166646090 の赤）: 場面でも、場面でない起動（--mic-feed など）でも、本物の Windows の上で main.js を読む前から終わりまで Windows でないと読ませる
//                     （「Windows でないとき」の場面を、どの OS の CI でも同じに見る）。場面の --win32 も、main.js を読む前は Windows でないと読ませ、act の前に Windows にする
//                     （最初のエンジンと起動のときの常駐の PowerShell を Windows と読ませる前に済ませる形を、Linux の CI と同じにする）。出力に platformAtStart・platformAtAct
//     --wevtutil=xml|fail|hang … 偽の execFile が wevtutil.exe に答える（xml: Display の 4101 を 2 件・fail: 終了コード 5・hang: 答えない）。
//                     旗が無ければ今の「not in test」の誤り。呼んだ引数と opts（shell・windowsHide・timeout）を out.wevtutilCalls・場面の ctx.wevtutilCalls() に
//   0.22.3 Task D5 の --downloads（［診断を書き出す］のファイルの置き場所）は、0.22.3 Task AN（計画 docs/plans/2026-12-14-private-report.md の AN-R2。持ち主の答え AQ2213-17）で
//     送れないときのファイルが無くなったので外した（偽の shell.showItemInFolder と out.revealed も）
//   0.22.3 BR-3（計画 docs/plans/2026-12-14-private-report.md の RM-1〜RM-11）:
//     --report      … --relay と組む。relay-local を report: true で起こす（偽の GitHub と偽の Slack・中継の env の REPORT_*）。場面の ctx.relay.report に偽物
//                     （issues・comments・gh・setGh・partsOf など: relay-local の頭の注釈）
//     --report-env=<JSON> … --report と組む。中継の env に重ねる値（{"DAILY_USER_REPORT":"1"} など）
// 画面へ送った知らせと進み具合は、送った順に out.seq へ残す。進み具合が初めて「使える」（whisperReady・sumReady）と
// 言ったときの engine:status を out.atReady に、壊れた知らせを送ったときの engine:status を out.atBroken に残す
// （画面はその知らせでエンジンの状態を聞き直すので、そのとき main の答えがもう新しいこと: 第0b回 Task 14・15）
// 本物のエンジンで試すときは NATSU_E2E_EXE・NATSU_E2E_MODEL・NATSU_E2E_WAVS（; 区切り）を渡す。
// 終わるときは、起動したエンジンを止め、一時フォルダを消す（npm test のたびに残さない）。

const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const FAKE = path.join(__dirname, 'fake-whisper.js');
const mode = process.argv[2] || 'text';
const flags = process.argv.slice(3);
const runTest = flags.includes('--test');
const testDuring = flags.includes('--test-during');
const silent = flags.includes('--silent');
const blip = flags.includes('--blip');   // 0.9.1 Q-2
const withVad = flags.includes('--vad');
const kotoba = flags.includes('--kotoba');
const fixedPort = Number((flags.find((f) => f.startsWith('--port=')) || '--port=0').slice(7)) || 0;
const discardDuring = flags.includes('--discard-during');
const discardSettled = flags.includes('--discard-settled');   // 第1d回 A-6 の点検
const afterDict = flags.includes('--after-dict');
const withSum = flags.includes('--sum');
const fixedSumPort = Number((flags.find((f) => f.startsWith('--sum-port=')) || '--sum-port=0').slice(11)) || 0;
const setTypeDuring = (flags.find((f) => f.startsWith('--set-type-during=')) || '').slice(18);
const WRITE_SETTLE_MS = 500;
const xyFlag = (v) => { if (!v) return null; const [x, y] = v.split(',').map(Number); return { x, y }; };   // 0.9.0 O-1: 設定のまとめ書き（main の BATCH_MS 350ms）が済むのを待つ長さ
const flagVal = (name) => { const f = flags.find((x) => x.startsWith(`${name}=`)); return f ? f.slice(name.length + 1) : ''; };
// 0.11.0 M-4: 録音中（最初の区間の後）に meeting:set-memo と meeting:set-type を呼ぶ（--set-type-live は , で区切って続けて選べる）
const setTypeLive = flagVal('--set-type-live') ? flagVal('--set-type-live').split(',') : [];
const liveMemo = flags.some((x) => x.startsWith('--live-memo=')) ? flagVal('--live-memo') : null;
const liveMemoDoc = flagVal('--live-memo-doc') ? JSON.parse(flagVal('--live-memo-doc')) : null;   // 0.14.0 MB-3
// 第2a1回 M-3: 録音と DB のつなぎの場面
const killDbDuring = flags.includes('--kill-db-during');
const killMainDuring = flags.includes('--kill-main-during');
const killMainAtBegin = flags.includes('--kill-main-at-begin');
const purgeSaveFailOnce = flags.includes('--purge-save-fail-once');
const keepDraftAfterFinalize = flags.includes('--keep-draft-after-finalize');
const keepUserData = flagVal('--keep-user-data');
const retiredSumNone = flags.includes('--retired-sum=none');   // 0.10.0 LS-4 の CI の直し: 取り込める PC で、消すものが無い（0.9.x の要約の組を置かない）
const retiredSum = flags.includes('--retired-sum') || retiredSumNone;
const noticesFlag = (flags.find((f) => f.startsWith('--notices=')) || '').slice('--notices='.length);   // 0.22.3 売る前の直し（old か blocked。--managed と組む）
const setTitleDuring = flagVal('--set-title-during');
const setTitleAfterSum = flagVal('--set-title-after-sum');
const secretText = flags.includes('--secret-text');
const killDbAtDiscard = flags.includes('--kill-db-at-discard');
const idleMode = flags.includes('--idle');
const restartDuring = flagVal('--restart-during');   // 第1d回 A-9
const updateScene = flagVal('--update-scene');   // 0.22.0 AUDIT A2-3・A3-4・A3-9
const updateCheckFlag = flagVal('--update-check') ? JSON.parse(flagVal('--update-check')) : {};
const secondEarly = flagVal('--second-early') ? JSON.parse(flagVal('--second-early')) : null;   // 0.22.0 AUDIT A2-2
const relaySeq = flagVal('--relay-seq');   // 第1d回 A-5
// 0.9.4 S-2: 区間の長さ（会議の時計の durationMs。音声のバイトは今の 3 秒・2 秒のまま）と、この PC の速さの覚え（local-pace.json）
const segMsFlag = Number(flagVal('--seg-ms')) || 0;
const paceFlag = flagVal('--pace');
// 0.18.1 PF-1: main.js が読む論理 CPU の数と、優先度の下げ方（頭の注釈）
const cpusFlag = Number(flagVal('--cpus')) || 0;
const prioFlag = flagVal('--prio');
const userInfoFlag = flagVal('--userinfo');   // 0.22.3 Task D2（頭の注釈）
const pasterAnswers = flagVal('--paster-answers') ? flagVal('--paster-answers').split(',').filter(Boolean) : null;   // 0.22.3 Task D3（頭の注釈）
const pasterQuickExit = flags.includes('--paster-quick-exit');   // 0.22.3 Task Q（頭の注釈）
const notWin32Flag = flags.includes('--not-win32');   // 0.22.3（頭の注釈。裁定 DG-R36）
const pasterSpawns = [];   // 0.22.3 Task Q: 起こした常駐の PowerShell の -Command の字
const pasterHeld = [];     // 0.22.3 Task Q: qos:hold で持った { id, p }
let pasterLast = null;
const wevtutilFlag = flagVal('--wevtutil');   // 0.22.3 Task D3（頭の注釈）
const wevtutilCalls = [];
const reportFlag = flags.includes('--report');   // 0.22.3 BR-3（頭の注釈）
const reportEnv = flagVal('--report-env') ? JSON.parse(flagVal('--report-env')) : {};
const prioCalls = [];
// 0.18.1 PF-4: 会議の後の文字起こしの頼みの間に録音を始める・前の NaTsu が残したエンジン（頭の注釈）
const startWhenRecovering = flags.includes('--start-when-recovering');
const startInAgain = flagVal('--start-in-again') === '' ? -1 : Number(flagVal('--start-in-again'));   // 0.18.1 点検の直し（CR23）
const orphanFlag = flagVal('--orphan');
let orphanKid = null;
// 0.9.4 S-5: --clock-seq=<i>:<ミリ秒>,… … i 番目（0 から）の区間を送る前に main の時計（と中継の試しの時計）をその分だけ進める
const clockSeq = new Map((flagVal('--clock-seq') || '').split(',').filter(Boolean).map((x) => x.split(':').map(Number)));
// 0.9.4 S-3: 会議の後の文字起こしを引き直す・ページを消して引き直す・止めた後に後回しにする・待ち行列が無くなるまで待つ
const recoverAgainN = Number(flagVal('--recover-again')) || 0;
const deletePagesThenRecover = flags.includes('--delete-pages-then-recover');
const recoverySaveFail = flags.includes('--recovery-save-fail');   // 0.22.0 AUDIT A1-5（頭の注釈）
const skipAtStop = flags.includes('--skip-at-stop');
const waitQueueEmpty = flags.includes('--wait-queue-empty');
// 0.9.0 B-2: オフラインの帯の場面（[秒, つながっているか] の並び・区間を送る秒）
const netSeq = flagVal('--net-seq') ? flagVal('--net-seq').split(',').map((x) => { const [sec, v] = x.split(':'); return [Number(sec), v === 'on']; }) : null;
const netSegAtFlag = flagVal('--net-seg-at') ? flagVal('--net-seg-at').split(',').map(Number) : null;
const retryAfterN = Number(flagVal('--retry-after')) || 0;   // 第1d回 A-6
const reloginAfterN = Number(flagVal('--relogin-after')) || 0;   // 第1d回 A-6
const retryAtStop = flags.includes('--retry-at-stop');   // 第1d回 A-6 の点検
const relayMode = flagVal('--relay') || (relaySeq ? 'text' : '');   // 第1d回 A-2
const noStore = flags.includes('--no-store');
// 第1d回 A-3（RL11）: 文字起こしを中継へ送る場面
const signedOut = flags.includes('--signed-out');
const revokedFlag = flags.includes('--revoked');
const relayDown = flags.includes('--relay-down');
const relayCert = flags.includes('--relay-cert');
const keyForFlag = flagVal('--key-for');
const oldKeys = flags.includes('--old-keys');   // 第1d回 A-4（F11・K2）
// 第1d回 A-11（RL10・F20・F21・F26・F27）: Cloudflare Access のログインの窓と、しまった cookie の場面
const accessLoginFlag = flagVal('--access-login');
const autoLoginMode = flagVal('--auto-login');   // 0.13.2 LN-4（LR21）: 自動で開いた窓（showInactive だけ）の動き。無ければ何もしない   // 偽のログインの窓の動き（ok・cancel・nocookie・denied・denied403・notready・failload・wander・other-team・hold）か unreadable
const relayExpired = flags.includes('--relay-expired');   // 種の cookie の期限が切れている
const oldToken = flags.includes('--old-token');   // 種が 0.8.0 の前の試しの札（nt1_）
const SEED_TTL_SEC = 30 * 24 * 3600;   // 種の cookie の長さ（Access の app のログインの長さの上限 1 か月。relay-day の 1 日進めても切れない）
// --relay の mode → 中継の前の答え方・中継の env・中継の後ろの偽の OpenAI の答え方
const RELAY_FRONT = { foreign401: 'html401', 415: 'not-wav', 'cut-first': 'cut-first', lag: 'lag-stt' };
const RELAY_ENV = { 'daily-cap': { DAILY_USER_SEC: '4' }, 'daily-cap-all': { DAILY_ALL_SEC: '4' } };
const RELAY_STT = { 'upstream-auth': '401' };
const relaySttMode = RELAY_STT[relayMode] || (RELAY_FRONT[relayMode] || RELAY_ENV[relayMode] ? 'text' : relayMode);
const UPDATE_URL = 'https://example.invalid/natsu-src-0.8.1.zip';   // 取り込みは偽物（out.applyCalls に数えるだけ）なので、どこへも行かない
const UPDATE_SHA = 'ab'.repeat(32);   // 0.22.0 AUDIT A2-3: 偽の確かめが返す SHA-256（偽の取り込みは受けた値を out.applyArgs に）
const SECRET = '秘密の語';
const fakeText = flagVal('--text') || (secretText ? `${SECRET}を含む発言です` : '');
const FAKE_SUM = path.join(__dirname, 'fake-llama.js');
const blipSec = Number(flagVal('--blip-sec')) || 15;   // 0.9.1 Q-2
// 0.9.2 I-1: 起動の後に app:open-help を、この JSON の引数の並びの並びで順に呼び、答え（out.openHelp）と shell.openExternal の住所（out.external）を書いて終わる
const openHelpCalls = flagVal('--open-help') ? JSON.parse(flagVal('--open-help')) : null;
// 0.14.0 EB-5: 起動の後に app:open-link を、この JSON の並びの値で順に呼ぶ（画面の行のリンクを開く口）
const openLinkCalls = flagVal('--open-link') ? JSON.parse(flagVal('--open-link')) : null;
// 0.9.3 M-2〜M-5: 会議の検出の場面（頭の注釈）
const micSteps = flagVal('--mic-feed') ? JSON.parse(flagVal('--mic-feed')) : null;
if (micSteps) process.env.NATSU_TEST_MIC_WATCH = '1';
const detectFlag = flagVal('--detect');
const detectMuteFlag = flagVal('--detect-mute');
const leaveFlag = flagVal('--leave');   // 0.12.1 LV-2: --leave=off（置く settings.json の autoStopLeave: false）
const quietMic = flags.includes('--quiet-mic');   // 0.12.1 LV-3: --quiet-seq の場面でも偽の見張りを起こす（字 T・L）
if (quietMic) process.env.NATSU_TEST_MIC_WATCH = '1';
const darkFlag = flags.includes('--dark');
// 0.10.0 C-2: Claude デスクトップへの MCP の登録の場面（頭の注釈）
const claudeConfigFlag = flagVal('--claude-config');
const mcpGoneFlag = flags.includes('--mcp-gone');
const settingsExtraFlag = flagVal('--settings-extra') ? JSON.parse(flagVal('--settings-extra')) : {};
const mcpStaleFlag = flags.includes('--mcp-stale');
const tasklistFlag = flagVal('--tasklist');
// 0.10.1 CD-2: --data-has-natsu（data-msix の新しい場所にも今の NaTsu の natsu）・--claude-race（NaTsu が書いた直後に Claude が書き戻した形）
const dataHasNatsuFlag = flags.includes('--data-has-natsu');
const claudeRaceFlag = flags.includes('--claude-race');
// 0.10.1 点検の直し（計画の Ruling R7〜R12）: 書く途中の失敗・戻しの失敗・計画の後の書き込み・書かなかったファイルへの書き込み・2回の起動で同じ場所
const claudeFailWrite = Number(flagVal('--claude-fail-write') || 0);   // Claude の設定ファイルへの N 回目の writeJsonFile を EBUSY にする（書かない）
const claudeFailRestore = flags.includes('--claude-fail-restore');     // NaTsu の戻し（.natsu-restore の一時ファイルの名前の変更）を EBUSY にする
// NaTsu の控えを写した直後（書く前）に、Claude が好みの設定を1つ足して書く。=N なら N 番目の控えの後だけ（2回目の点検の直し: 旗だけなら毎回）
const claudeRaceBeforeVal = flags.find((f) => f === '--claude-race-before' || f.startsWith('--claude-race-before='));
const claudeRaceBefore = Boolean(claudeRaceBeforeVal);
const claudeRaceBeforeNth = claudeRaceBeforeVal && claudeRaceBeforeVal.includes('=') ? Number(claudeRaceBeforeVal.split('=')[1]) : 0;
// 0.10.1 2回目の点検の直し（計画の Ruling R15〜R20）
const claudeFutureBak = flags.includes('--claude-future-bak');          // %APPDATA%\Claude に、今より後の時刻の名前の NaTsu の控えを3つ置く
const claudeBakExist = flags.includes('--claude-bak-exist');            // NaTsu の控えを写すたびに EEXIST（20 回続けて名前がある形）
const claudeCreateAfterPlan = flags.includes('--claude-create-after-plan'); // NaTsu が計画した後（無かったファイルを書く直前の確かめ）に、Claude が %APPDATA%\Claude の設定ファイルを作る
const claudeRacePlan = Number(flagVal('--claude-race-plan') || 0);
// 0.10.1 3回目の点検の直し（計画の Ruling R21）: NaTsu の戻しの一時ファイル（.natsu-restore-）への書き込みを、ファイルを作って途中まで書いてから EBUSY にする
const claudeFailRestoreWrite = flags.includes('--claude-fail-restore-write');     // J.isReadOnly の N 回目（計画の終わり）の直後に、Claude がそのファイルに好みの設定を1つ足して書く
const claudeRaceOther = flags.includes('--claude-race-other');         // NaTsu が1つ目のファイルを書いた直後に、前の場所（msix）の natsu を消す（ほかのプログラム）
const claudeRootFlag = flagVal('--claude-root');                       // %APPDATA% と %LOCALAPPDATA% をこのフォルダの下にし、2回目の起動では場面を置き直さない
const mcpSteps = flagVal('--mcp-steps') ? JSON.parse(flagVal('--mcp-steps')) : null;
const mcpScene = Boolean(claudeConfigFlag || mcpSteps);
// 0.10.1 CD-3: tasklist.exe への答えの並び（--tasklist=running・stopped・fail か「a,b,c」。MCP の場面で旗が無ければ stopped）
const tasklistPlan = String(tasklistFlag || (mcpScene ? 'stopped' : '')).split(',').filter(Boolean);
// 0.10.0 LN-3: --packaged（app.isPackaged が真）・--protocol-default（isDefaultProtocolClient が真）。呼んだ口を out.protocolCalls に
const packagedFlag = flags.includes('--packaged');
const protocolDefaultFlag = flags.includes('--protocol-default');
const protocolCalls = [];
// 0.22.3 SU-B（計画 docs/plans/2026-12-22-startup-on.md）: 偽の自動起動の登録（利用者の側の Run の値1つ。名前はアプリの ID）
const loginItemFlag = flagVal('--login-item');
const loginCalls = [];
let loginItem = loginItemFlag && loginItemFlag !== 'refuse' ? { name: 'local.natsu.app', scope: 'user', path: process.execPath, enabled: true, args: [], ...JSON.parse(loginItemFlag) } : null;
// 0.10.0 LN-4: --argv=<JSON>（main を読む前の process.argv の後ろ。起動の引数にリンクを渡す形）
const argvFlag = flagVal('--argv') ? JSON.parse(flagVal('--argv')) : null;
// ハラスメントチェックの試し版（計画 docs/plans/2026-12-22-harassment-check-plan.md）: --argv に --hc-trial があれば、場面の userData を
// main が移す先（<appData>/natsu-hc-trial）に置き、main が setPath するまでは別のフォルダを答える。出力に hc を足す（置き場の中・呼んだ setPath・LOCALAPPDATA）。
// --mic-feed の手順に足す: ["hc-wait", 本当になる式の名前, 引数]（下の hcWaits）・["dialog-answer", n]（次からの showMessageBox の答え）・["raw-seg", 秒, final]（片付くのを待たずに送る）・["hc-tick"]（見回り hcSweep を1回）・["hc-asked", n]（n 回頼むまで見回りをくり返す）
const hcTrialFlag = Boolean(argvFlag) && argvFlag.includes('--hc-trial') && !flags.includes('--packaged');
// 0.22.2 Task L（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 12・14・15。頭の注釈）
const defaultAppFlag = flags.includes('--default-app');   // process.defaultApp を真に（開発の起動 electron . の形）
const freshFlag = flags.includes('--fresh');               // settings.json を置かない（何も無い userData。初めての PC）
const codexMcpFlag = flagVal('--codex-mcp');                // 0.22.2 Task C（頭の注釈）: ok・add-noop・add-fail・get-error・old・missing
const codexMcpConfigFlag = flagVal('--codex-mcp-config') || 'empty';
const codexHomeFlag = flagVal('--codex-home') || 'default';
const mcpNodeEnvFlag = flagVal('--mcp-node-env');          // missing・0・empty: 今の場所の印のある natsu の env の ELECTRON_RUN_AS_NODE を無い・'0'・空に
// 0.9.1 Q-4: 話し声が無いときに自動で止める場面（頭の注釈）
const quietSeq = flagVal('--quiet-seq') ? flagVal('--quiet-seq').split(',').flatMap((t) => {
  const m = /^([stbkxXPdSRTL])(?::(.))?(?:\*(\d+))?$/.exec(t);
  if (!m) { process.stderr.write(`mainrun: --quiet-seq の ${t} が読めない\n`); process.exit(1); }
  return Array.from({ length: Number(m[3] || 1) }, () => ({ k: m[1], ans: m[2] || 'c', tok: t }));
}) : null;
const quietSegMs = Number(flagVal('--quiet-seg-ms')) || 60000;
const autoStopFlag = flagVal('--auto-stop');
const autoStopMinFlag = Number(flagVal('--auto-stop-min')) || 0;
const segCount = Number((flags.find((f) => f.startsWith('--segs=')) || `--segs=${relaySeq ? relaySeq.length : 2}`).slice(7)) || 2;
const managedMode = flags.includes('--managed') ? 'ok' : (flags.includes('--managed-tamper') ? 'tamper' : '');
// 0.15.1 GV-2（頭の注釈）
const gpuSet = flags.includes('--gpu-set');
const oldSet = flags.includes('--old-set');
const oldConsent = flagVal('--old-consent') || 'yes';
const win32Flag = flags.includes('--win32') || gpuSet || oldSet;
const segSettle = flags.includes('--seg-settle');   // 0.15.1 GV-2b（頭の注釈）
const backSettle = flags.includes('--back-settle');   // 0.15.1 GV-2b（頭の注釈）
const warmSettle = flags.includes('--warm-settle');   // 0.15.1 rv52 の直し（R51。頭の注釈）
let autoFetchFn = null;   // 起動のときの自動の取り込みの時計（走らせずに覚える。--old-set・--auto-fetch が呼ぶ）
const wayLines = (p) => [...(p.sttText ? [`文字起こし: ${p.sttText}`] : []), ...(p.routeText || [])];   // D263
const recoverMode = flags.includes('--recover');
// 0.13.2 LN-1（LR14）: --finalize-delay=<ms> … 偽の DB の締め（meeting.finalize）の答えだけを ms 遅らせる（呼んだ印 call を残した後、DB へ渡す前に待つ。
// CI が混んで DB の書き込みが遅れた形。試験の台の中だけで、src/ には足さない）
const finalizeDelayMs = Number(flagVal('--finalize-delay')) || 0;
const dbDelayFlag = Number(flagVal('--db-delay')) || 0;   // 0.13.2 点検の直し 5: 場面の dbDelayMs と同じ遅らせ方を --mic-feed の場面でも
const slowAck = (() => { const m = /^([\w.]+):(\d+)$/.exec(flagVal('--slow-ack') || ''); return m ? { cmd: m[1], ms: Number(m[2]) } : null; })();
// --hold-ack: 放すまで止める門（一度放したら開いたまま）
const holdAck = (() => {
  const cmd = flagVal('--hold-ack');
  if (!cmd) return null;
  let open = false;
  const waiters = [];
  return {
    cmd,
    wait: () => (open ? null : new Promise((r) => { waiters.push(r); })),
    release() { open = true; for (const r of waiters.splice(0)) r(); },
  };
})();
const JOIN_WAIT_MS = 10000;   // ipc-join の見張り
const afterRetry = flags.includes('--after-retry');
const noVcRuntime = flags.includes('--no-vc-runtime');
const verifyThrows = flags.includes('--verify-throws');
const noEngine = (flags.find((f) => f.startsWith('--no-engine=')) || '').slice(12);
const fetchConsent = flags.includes('--fetch-consent');   // 第1d2回 M-1
const installedUnreadable = flags.includes('--installed-unreadable');   // 第1d2回 M-1 の点検
const autoFetchFlag = flags.includes('--auto-fetch');   // 0.21.0 EA-1（頭の注釈）
const fetchAutoConsent = flags.includes('--fetch-auto-consent');   // 0.21.0 EA-1（頭の注釈）
const fetchSteps = flagVal('--fetch-steps') ? JSON.parse(flagVal('--fetch-steps')) : null;   // 0.22.0 AUDIT A6-7・A6-8（頭の注釈）
let autoFetchRoot = null;   // --auto-fetch: 取り込み先（installed.json を読む）
const killMainAfterKept = flags.includes('--kill-main-after-kept');   // 第1d2回 M-2
// 第1d2回 M-3
const backAfter = flags.includes('--back-after');
const ticksOffline = Number(flagVal('--ticks-offline')) || 0;
const extraQueue = flagVal('--extra-queue');
const extraQueueLate = flagVal('--extra-queue-late');
const keptTickN = Number(flagVal('--kept-ticks')) || 0;
const relayReqText = flagVal('--relay-req-text');
const loginAfter = flags.includes('--login-after');
const tidyFlag = /^\{/.test(flagVal('--tidy') || '') ? JSON.parse(flagVal('--tidy')) : (flagVal('--tidy') || '404');   // 0.14.0 DQ-3: 偽の整えの口の始めの答え方（{ で始まれば答えの JSON）
const relayTextFlag = flagVal('--relay-text');   // 0.14.0 DQ-3: 偽の OpenAI の文字起こしの文
const settingsAdd = flagVal('--settings-add') ? JSON.parse(flagVal('--settings-add')) : null;   // 0.14.0 DQ-3
let settingsPlacedText = null;   // 0.18.1 AQ181-14: --settings-add と --keep-user-data の2回目の起動で、差し替えた後の settings.json の中身
// 0.15.1 ND-2（計画 docs/plans/2026-11-04-151.md）: 利用者の前の音声入力のファイル（history.json・data/dictwait の WAV）と settings.json の前の4つのキーを置く
const historyFileFlag = flagVal('--history-file');   // ok（正しい 500 件）| broken（壊れた JSON）
const dictwaitN = Number(flagVal('--dictwait')) || 0;   // data/dictwait に n 個の WAV（と、history.json があればそれを指す行）
const oldSettings = flags.includes('--old-settings');   // hotkey・autoPaste・aiTidy・maxHistory のある settings.json
const OLD_SETTINGS = { hotkey: 'Control+Shift+Space', autoPaste: false, aiTidy: false, maxHistory: 300 };
const pasterLog = flags.includes('--paster-log');   // Windows の常駐の PowerShell の偽の口に書けるようにし、送った行を out.pasterLines に
const retranscribe = flags.includes('--retranscribe');   // 0.13.2 LN-5
const retranscribeTicks = Number(flagVal('--retranscribe-ticks')) || 0;   // 0.13.2 点検の直し（重要 1）
const retranscribeDuringTick = flags.includes('--retranscribe-during-tick');   // 0.13.2 点検の直し 4
const localOnlyAfterN = Number(flagVal('--local-only-after')) || 0;   // 第1d2回 M-4
const localOnlyAtRetryN = Number(flagVal('--local-only-at-retry')) || 0;   // 第1d2回 M-3・M-4 の点検
// 第1d2回 M-5（音声入力の音声を残す）
const fetchMode = flags.includes('--fetch');
const repairMode = flags.includes('--repair');
const crashMode = flags.includes('--crash') ? 'broken' : (flags.includes('--crash-ok') ? 'ok' : '');
const slowLoad = flags.includes('--slow-load');
// 第1c回 A-4: オンラインの文字起こしの場面
const sttMode = (flags.find((f) => f.startsWith('--stt=')) || '').slice(6);
const consentFlag = (flags.find((f) => f.startsWith('--consent=')) || '').slice(10);
const noKey = flags.includes('--no-key');
const legacyProvider = flags.includes('--legacy-provider');
const keyFor = (flags.find((f) => f.startsWith('--key-for=')) || '').slice(10) || 'openai';
const OPENAI_BASE = 'https://api.openai.com/v1';   // src/stt-cloud.js の PRESETS.openai.base（0.7.0 U-1 で固定の送り先）
const keyUnreadable = flags.includes('--key-unreadable');
const summaryOffline = flags.includes('--summary-offline');
const summaryOnlineAfter = flagVal('--summary-online-after') === undefined || flagVal('--summary-online-after') === '' ? -1 : Number(flagVal('--summary-online-after'));
const summaryReconnect = flags.includes('--summary-reconnect');
const summaryLater = flags.includes('--summary-later') ? 'on' : (flagVal('--summary-later') || '');   // 0.22.0 AUDIT AU-6
const offline = flags.includes('--offline') || summaryOffline;
const localOnlyFlag = flags.includes('--local-only');
// 第1d2回 M-1: 何も取り込んでいない PC（--no-engine）を、議事録・音声入力の場面として回す（早い分かれ道に入らない）
const noEngineScene = Boolean(noEngine) && (Boolean(relayMode) || offline || signedOut || localOnlyFlag);
const noWhisper = flags.includes('--no-whisper');
const noWhisperAfterStart = flags.includes('--no-whisper-after-start');   // 0.9.0 B-2
// 第1d回 A-8: Windows の知らせの場面
const mainHidden = flags.includes('--main-hidden');
const mainMinimized = flags.includes('--main-minimized');
const liveNotShown = flags.includes('--live-not-shown');
// 0.12.0 SP-3a: 2つの流れの議事録の並び（頭の注釈）
const twoStreamsFlag = flagVal('--two-streams');
const twoFx = twoStreamsFlag ? JSON.parse(fs.readFileSync(path.isAbsolute(twoStreamsFlag) ? twoStreamsFlag : path.join(__dirname, '..', 'fixtures', 'streams', `${twoStreamsFlag}.json`), 'utf8')) : null;
if (twoFx && flagVal('--sys-lost-at')) twoFx.sysLostAt = Number(flagVal('--sys-lost-at'));
const streamTexts = [];   // 偽の OpenAI（--relay=tagged）と偽の whisper（FAKE_TAG_FILE）が返す文（WAV の末尾の番号で引く）
const twoFinalWaitMs = [];   // 点検の直し C1: main の twoFinalWait が言った長さ
const tagFile = twoFx ? path.join(os.tmpdir(), `natsu-tags-${process.pid}.json`) : '';
if (tagFile) { process.env.FAKE_TAG_FILE = tagFile; fs.writeFileSync(tagFile, '[]'); process.on('exit', () => { try { fs.rmSync(tagFile, { force: true }); } catch (_) { /* 消えている */ } }); }
// 文の並びは別のファイルに書いてから名前を替える（その場で書き直すと、別のプロセスの偽の whisper が読んだときに空や途中のファイルを読み、
// 番号の文でなく既定の文を返す: CI run 40173107746 の ubuntu の SP-3b の場面。R31）。Windows で読まれている間に替えられなければ少し待って替え直す
let tagSeq = 0;
function writeTags() {
  const tmpTag = `${tagFile}.${++tagSeq}.tmp`;
  fs.writeFileSync(tmpTag, JSON.stringify(streamTexts));
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmpTag, tagFile); return; } catch (e) {
      if (i >= 50 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}
const streamTextOf = (wav) => {
  if (!wav || wav.length < 50) return null;
  const n = Math.floor((wav.length - 44) / 2);
  const at = (k) => wav.readInt16LE(44 + (n - k) * 2);
  return at(3) === 3 && at(2) === -3 && Object.hasOwn(streamTexts, at(1)) ? streamTexts[at(1)] : null;
};
const noNotify = flags.includes('--no-notify');
const clickNotify = flags.includes('--click-notify');
const reloadMain = flags.includes('--reload-main');
const mainUnfocused = flags.includes('--main-unfocused');   // 第1d回 A-8 の点検で足した（0.9.0 U-1 の旗も前にない形で始める）
const notifyThrows = flags.includes('--notify-throws');     // 第1d回 A-8 の点検で足した
// 第1c回 B-3: オンラインの要約の場面（偽の claude）
const claudeMode = (flags.find((f) => f.startsWith('--claude=')) || '').slice(9);
const claudeAuth = (flags.find((f) => f.startsWith('--claude-auth=')) || '').slice(14);
const FAKE_CLAUDE = path.join(__dirname, 'fake-claude.js');
// 0.22.0 CX-1（計画 docs/plans/2026-12-09-0.22.0.md の決めたこと 4）: 要約に使う AI を ChatGPT（Codex）にした場面（偽の codex。helpers/fake-codex.js）
//   --codex=<mode> … 設定の summaryAi を codex、codexExe を偽の codex にし、FAKE_CODEX_MODE に mode を、FAKE_CODEX_LOG に記録のファイルを置く。
//                    mode が missing なら codexExe を無いファイルに向ける。偽の Electron の net.request は https://chatgpt.com/ を偽の送り先の
//                    /anthropic（404。何かの返事があれば届く）へ書き換える。出力に codex（偽の codex の記録）を足す。
//                    process.env に OPENAI_API_KEY・Codex_Api_Key（大小の混ざった名前）を置く（子に渡らないことを記録の envKeys で見る）
//   --codex-login=<chatgpt|apikey|none|old> … 偽の codex の login status の答え（FAKE_CODEX_LOGIN）
const codexMode = (flags.find((f) => f.startsWith('--codex=')) || '').slice(8);
const codexLoginFlag = (flags.find((f) => f.startsWith('--codex-login=')) || '').slice(14);
// 0.22.2 Task O（計画 docs/plans/2026-12-12-0.22.2.md の決めたこと 10）:
//   --codex-status-after=<chatgpt|apikey|none|old> … 要約の後（codex の記録を取った後）に、偽の codex の login status をこの答えにして
//                    codex:status を1回聞き、出力の codexStatusAfter に置く（要約で「古い版」を見たことを main が覚えたかを見る）
const codexStatusAfter = (flags.find((f) => f.startsWith('--codex-status-after=')) || '').slice(21);
const FAKE_CODEX = path.join(__dirname, 'fake-codex.js');
const STT_KEY = 'gsk_test_0123456789';   // stage1c.main.test.js の KEY と同じ（どこにも漏れていないかを試験が探す）
const sceneName = (flags.find((f) => f.startsWith('--json-scene=')) || '').slice(13);
// 0.9.0 O-1: 置く settings.json の上に重ねる録音バーの前の位置（json-scenes の PILL_SETTINGS）と、偽の画面の並び
const settingsJsonName = flagVal('--settings-json');
const pillSettings = settingsJsonName ? require('./json-scenes').PILL_SETTINGS[settingsJsonName] : null;
if (settingsJsonName && !pillSettings) { process.stderr.write(`mainrun: --settings-json=${settingsJsonName} が json-scenes.js の PILL_SETTINGS に無い\n`); process.exit(1); }
const displaysFlag = flagVal('--displays') ? flagVal('--displays').split(';').map((t, i) => {
  const [x, y, width, height] = t.split(',').map(Number);
  return { id: i + 1, bounds: { x, y, width, height: height + 40 }, workArea: { x, y, width, height } };
}) : null;
// 0.9.0 O-2: 録音バーの大きさの知らせ・ドラッグ・カーソル
const panelSizeFlag = flagVal('--panel-size') ? (([w, h]) => ({ w, h }))(flagVal('--panel-size').split('x').map(Number)) : null;
// G-2（統合）: --panel-size-form=<h|v> … --panel-size の知らせに form を付ける（今の形でない形の古い大きさ）。--self-move … 録音の始めの後に、
// main が置いた所のまま録音バーの窓に move・moved を出し、置き直した数を panel.selfMove に（ドラッグでない move は数えない）
const panelSizeForm = flagVal('--panel-size-form') || '';
const selfMove = flags.includes('--self-move');
if (panelSizeFlag && panelSizeForm) panelSizeFlag.form = panelSizeForm;
const dragTo = xyFlag(flagVal('--drag-to'));
const dragSteps = flags.includes('--drag-steps');
const cursorTo = xyFlag(flagVal('--cursor-to'));
// 0.9.0 O-4: 録音バーを隠す・出し直す（頭の注釈）。--hide-panel だけなら 'show'
const hidePanelMode = flags.includes('--hide-panel') ? 'show' : flagVal('--hide-panel') || '';
const hoverPanel = flags.includes('--hover-panel');
const scene = sceneName ? require('./json-scenes')[sceneName] : null;
if (sceneName && (!scene || typeof scene !== 'object')) { process.stderr.write(`mainrun: 場面 ${sceneName} が json-scenes.js に無い\n`); process.exit(1); }
// 第2a1回 M-2b: 議事録の DB を使えない（SQLite が trigram を持たない）
const dbDown = flags.includes('--db-down') || Boolean(scene && scene.dbDown);
const { fakeFork, FakeChannel } = require('./fake-utility');
const dbpeek = require('./dbpeek');
const SCENE_TIMERS = new Set(['retrySettingsRead', 'retryHistoryRead', 'retryDraftRecovery', 'checkDailySnapshot']);
const serveSet = repairMode || Boolean(crashMode);   // engine-small の偽のサーバーを開いたままにし、同意済みにする
const REAL_PLATFORM = process.platform;
// --no-vc-runtime が main の中だけ空のフォルダに向ける環境の変数の、元の値。エンジン（子のプロセス）には元の値を渡す
// （本物のエンジンは本物の Windows の中で動く。Windows の node は SystemRoot が違うと Winsock を始められず code 134 で落ちる）
const REAL_WINENV = { SystemRoot: process.env.SystemRoot, windir: process.env.windir };
const childEnv = (env) => {
  const out = { ...(env || process.env) };
  for (const [k, v] of Object.entries(REAL_WINENV)) {
    for (const key of Object.keys(out)) if (key.toLowerCase() === k.toLowerCase()) delete out[key];   // Windows は大文字と小文字を区別しない
    if (v !== undefined) out[k] = v;
  }
  return out;
};
// 偽の claude は process.execPath で起こす。claude-cli は子の環境から ELECTRON_RUN_AS_NODE を外す（本物の claude に
// 渡さないため）ので、Electron の Node でテストを回すとき（ci.yml の electron-smoke）は戻す。戻さないと electron.exe が
// 偽の claude を Electron のアプリとして起こし、Windows では標準入力が届かない（D2 の stdinHasTranscript が false になる）
const fakeClaudeEnv = (env) => (process.versions.electron ? { ...childEnv(env), ELECTRON_RUN_AS_NODE: '1' } : childEnv(env));

// 偽のエンジン（子のプロセス）に渡す空いたポート（helpers/port-claims.js。選び方の理由はそのファイルの頭）
const { freePort } = require('./port-claims');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 0.14.0 DQ-3: 偽の中継の整えの口（POST /v1/text/tidy。頭の注）。受けた要求の本文（JSON）・Cookie に CF_Authorization があったか・X-Requested-With・Content-Type を覚える
async function startFakeTidy(mode0) {
  const http = require('node:http');
  let mode = mode0;
  const requests = [];
  const held = [];
  const answer = (res, m) => {
    if (res.destroyed || res.writableEnded) return;
    const send = (st, body, h = {}) => { res.writeHead(st, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(body)); };
    if (m && typeof m === 'object') send(200, m);
    else if (m === '401') send(401, { error: 'login' });
    else if (m === '403') send(403, { error: 'denied' });
    else if (m === '404') send(404, { error: 'not-found' });
    else if (m === '429') send(429, { error: 'busy', retryAfter: 2 }, { 'retry-after': '2' });
    else if (m === 'cap') send(429, { error: 'daily-cap', scope: 'user', retryAfter: 3600 }, { 'retry-after': '3600' });
    else if (m === '503') send(503, { error: 'not-ready' });
    else if (m === '502') send(502, { error: 'upstream' });
    else if (m === 'drop') res.socket.destroy();
    else throw new Error(`mainrun: 偽の整えの口の答え方 ${JSON.stringify(m)} が読めない`);
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { body = null; }
      requests.push({ path: req.url, body, cookie: /(?:^|;\s*)CF_Authorization=/.test(String(req.headers.cookie || '')), xrw: String(req.headers['x-requested-with'] || ''),
        type: String(req.headers['content-type'] || '') });
      if (mode === 'hold') held.push(res); else answer(res, mode);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.unref();
  return {
    base: `http://127.0.0.1:${server.address().port}`, requests,
    set(m) { mode = m; },
    release(m) { for (const res of held.splice(0)) answer(res, m); },
  };
}
// 場面が「終わった」と言える条件を待つ上限。条件が揃えばすぐ進むので、通る場面は速いまま。上限は、負荷のある遅い機械
// （Windows の CI で、他の場面・他のテストのファイルと CPU を取り合う）でも届く長さにする。固定の短い上限（4 秒）では、
// 51MB の偽のモデルの取り込みと照らしが間に合わず、場面が途中の写しを返していた（文字起こしの組までしか取れていない）
const WAIT_MS = Number(process.env.NATSU_E2E_WAIT_MS || 60000);
const waitFor = async (cond, ms = WAIT_MS) => {
  const until = Date.now() + ms;
  while (Date.now() < until && !cond()) await sleep(20);
  return cond();
};
// on／once で受け口を覚え、emit(ev, …) で呼べる小さな受け手（偽の app・窓・powerMonitor）
function makeEmitter(target = {}) {
  const ls = {};
  const add = (ev, cb, once) => { (ls[ev] || (ls[ev] = [])).push({ cb, once }); return target; };
  target.on = (ev, cb) => add(ev, cb, false);
  target.once = (ev, cb) => add(ev, cb, true);
  target.removeListener = (ev, cb) => { ls[ev] = (ls[ev] || []).filter((x) => x.cb !== cb); return target; };
  target.off = target.removeListener;
  target.emit = (ev, ...a) => {
    const l = ls[ev] || [];
    ls[ev] = l.filter((x) => !x.once);
    for (const x of l) x.cb(...a);
    return l.length > 0;
  };
  target.listenerCount = (ev) => (ls[ev] || []).length;
  return target;
}

// 版（VS_FIXEDFILEINFO）だけを持つ DLL の偽物（main.js の vcRuntimeVersions が読む印 0xFEEF04BD と、その後の版）
function peWithVersion(a, b, c, d) {
  const x = Buffer.alloc(4096);
  x.writeUInt32LE(0xFEEF04BD, 1000); x.writeUInt32LE(0x00010000, 1004);
  x.writeUInt32LE(((a << 16) | b) >>> 0, 1008); x.writeUInt32LE(((c << 16) | d) >>> 0, 1012);
  return x;
}

// 220Hz の正弦波の WAV（16kHz・モノラル・16bit。amp=0 で無音）。区間になるには 4000 バイト以上が要る
function toneWav(sec, amp = 8000) {
  const n = 16000 * sec;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(amp * Math.sin(2 * Math.PI * 220 * i / 16000)), 44 + i * 2);
  return b;
}

// 0.9.1 Q-2: sec 秒の無音の真ん中に 0.6 秒の小さな音（振幅 261 の 220Hz。RMS 約 -45 dBFS）
function blipWav(sec) {
  const b = toneWav(sec, 0);
  const from = Math.round(16000 * (sec / 2 - 0.3));
  for (let i = from; i < from + 9600; i++) b.writeInt16LE(Math.round(261 * Math.sin(2 * Math.PI * 220 * i / 16000)), 44 + i * 2);
  return b;
}
// 旗（--silent・--blip）のとおりの音声。区間・音声入力・復旧の下書きが使う
function audioWav(sec) {
  if (blip) return blipWav(sec);
  return toneWav(sec, silent ? 0 : 8000);
}

// 何を聞かれても、それらしい値か自分自身を返す（使わない Electron の API を丸ごと受け流す）
function anyProxy() {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, k) {
      if (k === 'then') return undefined;
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'isDestroyed' || k === 'isVisible') return () => false;
      return anyProxy();
    },
    apply() { return anyProxy(); },
    construct() { return anyProxy(); },
  });
}
const withFallback = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : anyProxy()) });

// 終わり方: 起動したエンジンを止め、一時フォルダを消す。process.exit の前に必ず通る
const kids = [];
let tmp = '';
process.on('exit', () => {
  for (const k of kids) { try { k.kill(); } catch (_) { /* noop */ } }
  if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch (_) { /* 消せなくても結果は出す */ } }
});

(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'natsu-e2e-'));
  // userData は日本語と 𠮷 の名前（利用者名が日本語の PC と同じ。計画の決まり）。偽のエンジンの置き場（engine）は英数字のまま
  // （whisper は英数字以外のパスを読めない: RF1。main はそのとき起動しない）
  // --keep-user-data: 呼び手のフォルダ（日本語と 𠮷 の名前）を使い、終わっても消さない。data/ がもうあれば前の起動の続き
  const userData = keepUserData || (hcTrialFlag ? path.join(tmp, 'AppData-Roaming-設定𠮷', 'natsu-hc-trial') : path.join(tmp, 'userData-日本語𠮷'));
  fs.mkdirSync(userData, { recursive: true });
  const reuseData = Boolean(keepUserData) && fs.existsSync(path.join(userData, 'data'));
  // 前の起動が残した下書き（data/draft*.json）。今の中身を返す（無い・読めないなら null）
  const draftNames = () => { try { return fs.readdirSync(path.join(userData, 'data')).filter((n) => /^draft.*\.json$/.test(n)).sort(); } catch (_) { return []; } };
  const currentDraft = () => {
    for (const n of draftNames()) {
      try { const d = JSON.parse(fs.readFileSync(path.join(userData, 'data', n), 'utf8')); if (d && typeof d === 'object') return d; } catch (_) { /* 書きかけ・読めない */ }
    }
    return null;
  };
  const draftBefore = reuseData ? currentDraft() : null;
  const engDir = path.join(tmp, 'engine');
  fs.mkdirSync(engDir);
  // 偽の文字起こしの送り先（--stt）。終わるときに閉じなくても、process.exit で消える
  const fakeStt = sttMode ? await require('./fake-stt').startFakeStt({ mode: sttMode === 'cert' ? 'text' : sttMode, key: STT_KEY }) : null;
  // 0.10.0 LS-2: --claude があって --stt も --relay も無い場面（手元の文字起こしの場面）も、Anthropic へ届くかの確かめが届くように、
  // 届くかの確かめだけに答える偽の送り先を置く（要約は Claude Code だけになったので、要約を作る場面は Claude Code に届く形が要る）
  const claudeReach = (claudeMode || codexMode) && !sttMode && !relayMode ? await require('./fake-stt').startFakeStt({ mode: 'text', key: STT_KEY }) : null;
  const fakeEnc = (s) => Buffer.from(`ENC1:${Buffer.from(s, 'utf8').toString('hex')}`);
  // 本物の中継のコードを 127.0.0.1 で（--relay。第1d回 A-2）。終わるときに閉じなくても、process.exit で消える
  const relayLocal = relayMode ? await require('./relay-local').startRelayLocal({ stt: { mode: relaySttMode, ...(relayMode === 'tagged' ? { textOf: streamTextOf } : {}), ...(relayTextFlag ? { text: relayTextFlag } : {}) }, env: { ...(RELAY_ENV[relayMode] || {}), ...reportEnv, ...JSON.parse(flagVal('--relay-env') || '{}') }, access: true, report: reportFlag }) : null;
  // 0.14.0 DQ-3: 偽の中継の整えの口（頭の注。--relay の場面だけ）
  const tidyFake = relayLocal ? await startFakeTidy(tidyFlag) : null;
  const tidyWaits = [];   // main の tidyTimeUp の時計に渡した ms
  const tidyTimers = [];   // --mic-feed の場面で走らせずに覚えた tidyTimeUp（["tidy-time-up"] で鳴らす）
  const { RELAY_BASE, ACCESS_PARTITION, LOGIN_URL, packCookies } = require(path.join(ROOT, 'src', 'relay.js'));
  const RELAY_HOST = new URL(RELAY_BASE).hostname;
  // rl.cookieFor の形（cookies.set に渡す形）→ cookies.get が返す形（packCookies が読む）
  const jarShape = (c) => ({ name: c.name, value: c.value, domain: RELAY_HOST, hostOnly: true, path: '/', secure: c.secure, httpOnly: c.httpOnly,
    sameSite: c.sameSite, expirationDate: c.expirationDate });
  const relayPaths = [];   // 中継へ送った要求の道（書き換える前の RELAY_BASE の後ろ。/auth/start など）
  // 第1d回 A-3・A-11: ログインの種まき（main を読む前に、偽の Access がその人に出した cookie を packCookies でまとめてしまう）。
  // main からの要求ではないので relayPaths に数えない
  let seededMail = '';
  const seedKeys = {};
  if (relayLocal && !signedOut && (!scene || scene.relaySeed)) {
    seededMail = require('./relay-run').mail('kaigi');
    if (oldToken) seedKeys.relay = fakeEnc(`nt1_${'A'.repeat(43)}`).toString('base64');
    else {
      const c = await relayLocal.cookieFor(seededMail, { ttlSec: relayExpired ? -60 : SEED_TTL_SEC });
      const pack = packCookies([jarShape(c)], { exp: c.expirationDate });
      if (!pack) throw new Error('mainrun: cookie の種まきに失敗');
      seedKeys.relay = fakeEnc(pack).toString('base64');
    }
    if (revokedFlag) relayLocal.revokeAt(seededMail);
  }
  if (fakeStt && !noKey) seedKeys[keyFor] = fakeEnc(STT_KEY).toString('base64');
  if (relayLocal && keyForFlag) seedKeys[keyForFlag] = fakeEnc(STT_KEY).toString('base64');
  // --old-keys: 0.7.0 までの鍵（groq・openai・custom）と、前の鍵の暗号の文字が残る退けた控え secrets.json.broken-* を置く
  if (oldKeys) {
    const { OLD_KEY_TEXT } = require('./json-scenes');
    for (const [id, k] of Object.entries(OLD_KEY_TEXT)) seedKeys[id] = fakeEnc(k).toString('base64');
    fs.writeFileSync(path.join(userData, 'secrets.json.broken-2026-10-01T00-00-00-000Z'), `{"schema":1,"keys":{"openai":"${seedKeys.openai}"`);
  }
  if (Object.keys(seedKeys).length) fs.writeFileSync(path.join(userData, 'secrets.json'), JSON.stringify({ schema: 1, keys: seedKeys }));
  if (relayLocal && RELAY_FRONT[relayMode]) relayLocal.setFront(RELAY_FRONT[relayMode]);
  if (relayLocal && relayReqText) relayLocal.setReqText(relayReqText);   // 第1d2回 M-3
  // --relay-down: RELAY_BASE をだれも聞いていない口へ（書き換えの先）
  const relayTarget = relayLocal ? (relayDown ? `http://127.0.0.1:${await freePort()}` : relayLocal.base) : '';
  // 偽のモデル。中身は見られず、大きさの床（50MB）だけを超えればよい。残りは疎にして場所を取らない。
  // 先頭だけは実際に書く（全部が疎だと blocks が 0 になり、OneDrive のプレースホルダと見なされる）
  let model = process.env.NATSU_E2E_MODEL;
  if (!model) {
    model = path.join(engDir, kotoba ? 'ggml-kotoba-whisper-v2.0-q5_0.bin' : 'ggml-fake.bin');
    const fd = fs.openSync(model, 'w');
    fs.writeSync(fd, Buffer.alloc(8192, 1));
    fs.ftruncateSync(fd, 51 * 1024 * 1024);
    fs.closeSync(fd);
  }
  if (withVad) fs.writeFileSync(path.join(path.dirname(model), 'ggml-silero-v6.2.0.bin'), Buffer.alloc(1024, 1));
  // 0.9.4 S-2: --pace=<JSON> … 起動の前に <userData>/data/local-pace.json を置く。model が "same" なら偽のモデルの名前と大きさにする
  // （at が "now-<日>" なら今からその日数の前の時刻にする）
  if (paceFlag) {
    const pace = JSON.parse(paceFlag);
    if (pace.model === 'same') pace.model = { name: path.basename(model), size: fs.statSync(model).size };
    // 0.18.1 PF-3: stamp が "same" なら、main がこの場面で使う印（手のパスの組 manual・起こすときのスレッドの数・優先度の版 2）にする
    if (pace.stamp === 'same') {
      const L = require(path.join(ROOT, 'src', 'mainlib'));
      const n = cpusFlag > 0 ? cpusFlag : os.cpus().length;
      const t0 = settingsAdd && Number.isInteger(settingsAdd.localThreads) ? settingsAdd.localThreads : L.defaultThreads(n);
      const t = L.oldDefaultsPatch({ localThreads: t0 }, n).localThreads || t0;
      pace.stamp = { set: 'manual', threads: t, prio: 2 };   // 手のパスの場面だけ（--managed の組の名前は作らない）
    }
    if (typeof pace.at === 'string' && /^now-\d+$/.test(pace.at)) pace.at = Date.now() - Number(pace.at.slice(4)) * 24 * 3600 * 1000;
    fs.mkdirSync(path.join(userData, 'data'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'data', 'local-pace.json'), JSON.stringify(pace));
  }
  const exe = process.env.NATSU_E2E_EXE || FAKE;
  // 偽の claude（--claude）。記録は1行ずつの JSON
  const claudeLog = path.join(tmp, 'claude.log');
  // --claude が無い場面（と missing）は無いファイルに向ける。PATH の上の本物の claude を探さないため（計画の決まり）。
  // 経路が誤って Claude Code へ行っても、時間切れで待たずに「見つからない」ですぐ赤になる
  const claudeExe = claudeMode && claudeMode !== 'missing' ? FAKE_CLAUDE : path.join(tmp, 'no-such-claude.exe');
  const codexLog = path.join(tmp, 'codex.log');
  const codexExe = codexMode && codexMode !== 'missing' ? FAKE_CODEX : path.join(tmp, 'no-such-codex.exe');
  if (codexMode) {
    process.env.FAKE_CODEX_MODE = codexMode;
    process.env.FAKE_CODEX_LOG = codexLog;
    process.env.FAKE_CODEX_EXPECT = fakeText || '本日の議題は進捗の確認です';
    process.env.FAKE_CODEX_EXPECT_ASK = '上記から、次の構成のMarkdown議事録を作成してください。';
    if (codexLoginFlag) process.env.FAKE_CODEX_LOGIN = codexLoginFlag;
    process.env.OPENAI_API_KEY = 'sk-test-codex';
    process.env.Codex_Api_Key = 'sk-test-codex-2';
  }
  // 0.22.2 Task C（頭の注釈）: ChatGPT への MCP の登録の場面。HOME と USERPROFILE を一時フォルダに向けてから、Codex の設定を置く
  const codexHomeDir = path.join(tmp, 'Home-利用者𠮷', '.codex');
  const codexCustomDir = path.join(tmp, 'CodexHome-設定𠮷');
  const codexDirNow = () => (codexHomeFlag === 'custom' ? codexCustomDir : codexHomeDir);
  if (codexMcpFlag) {
    process.env.HOME = path.dirname(codexHomeDir);
    process.env.USERPROFILE = path.dirname(codexHomeDir);
    for (const k of Object.keys(process.env)) if (k.toUpperCase() === 'CODEX_HOME') delete process.env[k];
    if (codexHomeFlag === 'custom') { fs.mkdirSync(codexCustomDir, { recursive: true }); process.env.CODEX_HOME = codexCustomDir; }
    else if (codexHomeFlag === 'relative') process.env.CODEX_HOME = 'codex-home-rel';
    else if (codexHomeFlag === 'missing') process.env.CODEX_HOME = path.join(tmp, 'no-such-codex-home');
    else if (codexHomeFlag !== 'default') { process.stderr.write(`mainrun: --codex-home=${codexHomeFlag} が読めない\n`); process.exit(1); }
    process.env.FAKE_CODEX_MCP = codexMcpFlag === 'missing' ? 'ok' : codexMcpFlag;
    if (!codexMode) process.env.FAKE_CODEX_LOG = codexLog;
    process.env.OPENAI_API_KEY = 'sk-test-codex-mcp';
    process.env.Codex_Api_Key = 'sk-test-codex-mcp-2';
    const natsuNow = { command: process.execPath, args: [path.join(ROOT, 'src', 'mcp', 'server.js')], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: path.join(userData, 'data') } };
    const others = { model: '見本のモデル', mcp_servers: { memory: { command: 'node', args: ['mem.js'], env: { K: 'v' } } } };
    const old = { ...natsuNow, command: 'D:\\old\\NaTsu.exe' };
    const CONFIGS = {
      empty: null,
      others,
      same: { ...others, mcp_servers: { ...others.mcp_servers, natsu: natsuNow } },
      stale: { ...others, mcp_servers: { natsu: old, ...others.mcp_servers } },
      'stale-env': { ...others, mcp_servers: { ...others.mcp_servers, natsu: { ...natsuNow, env: { NATSU_MCP: '1', NATSU_DATA_DIR: natsuNow.env.NATSU_DATA_DIR } } } },
      'off-stale': { ...others, mcp_servers: { ...others.mcp_servers, natsu: { ...old, enabled: false } } },
      other: { ...others, mcp_servers: { ...others.mcp_servers, natsu: { command: 'other.exe', args: [], env: { K: 'v' } } } },
    };
    if (!Object.hasOwn(CONFIGS, codexMcpConfigFlag)) { process.stderr.write(`mainrun: --codex-mcp-config=${codexMcpConfigFlag} が読めない\n`); process.exit(1); }
    if (CONFIGS[codexMcpConfigFlag]) {
      fs.mkdirSync(codexDirNow(), { recursive: true });
      fs.writeFileSync(path.join(codexDirNow(), 'config.toml'), JSON.stringify(CONFIGS[codexMcpConfigFlag], null, 2));
    }
  }
  const codexConfigNow = () => {
    const dir = codexDirNow();
    if (!fs.existsSync(dir)) return null;
    const names = fs.readdirSync(dir).sort();
    const backups = names.filter((n) => n.startsWith('config.toml.natsu-') && n.endsWith('.bak'));
    const read = (n) => { try { return fs.readFileSync(path.join(dir, n), 'utf8'); } catch (_) { return null; } };
    return { text: read('config.toml'), backups, backupTexts: Object.fromEntries(backups.map((n) => [n, read(n)])), dir };
  };
  if (claudeMode) {
    process.env.FAKE_CLAUDE_MODE = claudeMode;
    if (flagVal('--claude-delay')) process.env.FAKE_CLAUDE_DELAY = flagVal('--claude-delay');   // 0.10.0 LS-2: --claude=slow の待ち（ミリ秒）
    process.env.FAKE_CLAUDE_LOG = claudeLog;
    process.env.FAKE_CLAUDE_EXPECT = fakeText || '本日の議題は進捗の確認です';
    // 手元の1回の要約と同じ指示文（mainlib.buildClaudeInput。F9）を標準入力で受けたか
    process.env.FAKE_CLAUDE_EXPECT_ASK = '上記から、次の構成のMarkdown議事録を作成してください。';
    if (claudeAuth) process.env.FAKE_CLAUDE_AUTH = claudeAuth;
    if (flags.includes('--claude-stdin')) process.env.FAKE_CLAUDE_STDIN = '1';   // 0.12.0 SP-4: 偽の claude の記録に標準入力の全文（stdinText）
    // 0.11.0 M-3: --sum-md=<名前> … 偽の claude が返す要約を test/fixtures/summaries/<名前>.md にする
    if (flagVal('--sum-md')) process.env.FAKE_CLAUDE_MD = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'summaries', `${flagVal('--sum-md')}.md`), 'utf8');
  }
  // 課金の変数（子に渡らないことを偽の claude の記録の envKeys で見る。大小の混ざった名前は claude-cli.test.js が見る）
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test';
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'o';
  const flog = path.join(tmp, 'fake.log');
  fs.writeFileSync(flog, '');
  process.env.FAKE_MODE = mode;
  process.env.FAKE_LOG = flog;
  const localPort = fixedPort || await freePort();
  const sumPort = fixedSumPort || await freePort();
  // 0.18.1 PF-4（--orphan）: 文字起こしのポートを塞ぐプロセス（前の NaTsu が残したエンジンの代わり）を起こし、口が開くまで待つ
  if (orphanFlag) {
    orphanKid = cp.spawn(process.execPath, ['-e', `require('net').createServer().listen(${localPort}, '127.0.0.1', () => console.log('up'))`], { stdio: ['ignore', 'pipe', 'ignore'] });
    kids.push(orphanKid);
    await new Promise((resolve, reject) => { orphanKid.stdout.once('data', resolve); orphanKid.once('exit', () => reject(new Error('mainrun: --orphan のプロセスが起きない'))); });
    fs.mkdirSync(path.join(userData, 'data'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'data', 'engine-proc.json'), JSON.stringify({ schema: 1, pid: orphanKid.pid, exe: 'fake-whisper.js' }));
  }
  if (fakeText) process.env.FAKE_TEXT = fakeText;
  // 偽の要約モデル。大きさの床（300MB）だけを超えればよい（残りは疎）
  let sumModel = '';
  if (withSum) {
    sumModel = path.join(engDir, 'fake-sum.gguf');
    const fd = fs.openSync(sumModel, 'w');
    fs.writeSync(fd, Buffer.alloc(8192, 1));
    fs.ftruncateSync(fd, 301 * 1024 * 1024);
    fs.closeSync(fd);
    if (setTypeDuring || setTitleDuring) process.env.FAKE_SUM_DELAY = '1500';
  }
  // 取り込んだ組（--managed）。置き場所は main と同じ LOCALAPPDATA の下（日本語と 𠮷 の名前。RF1）
  const localAppData = path.join(claudeRootFlag || tmp, 'LocalAppData-取込𠮷');
  // 0.10.0 C-2: %APPDATA%（app.getPath('appData')）と Claude デスクトップの設定ファイル（--claude-config。頭の注釈）
  const appDataDir = hcTrialFlag && keepUserData ? path.dirname(keepUserData) : path.join(claudeRootFlag || tmp, 'AppData-Roaming-設定𠮷');
  // 0.10.1 点検の直し: --claude-root の2回目の起動では、置いた場面のファイルをそのまま使う（印 .scene-placed）
  const claudeScenePlaced = Boolean(claudeRootFlag) && fs.existsSync(path.join(claudeRootFlag, '.scene-placed'));
  fs.mkdirSync(appDataDir, { recursive: true });
  const CLAUDE_CONFIG = 'claude_desktop_config.json';
  // 0.10.1 CD-2: data・data2 は新しい Store 版の場所（%LOCALAPPDATA%\Claude-Data\claude_<符号>。data2 の符号は作ったもの）
  const claudeDataRoot = path.join(localAppData, 'Claude-Data');
  const claudeDirs = {
    roaming: path.join(appDataDir, 'Claude'), msix: path.join(localAppData, 'Packages', 'Claude_pzs8sxrjxfjjc', 'LocalCache', 'Roaming', 'Claude'),
    data: path.join(claudeDataRoot, 'claude_pzs8sxrjxfjjc'), data2: path.join(claudeDataRoot, 'claude_zz9test0000aa'),
  };
  // 0.10.1 CD-2 の場面（頭の注釈）。今の NaTsu の登録（main の mcpPaths と同じ形）・新しい場所の形の見本（作った値。JSON.stringify(v, null, 2)・終わりの改行なし）
  const NEW_CLAUDE_SCENES = new Set(['msix-only', 'data', 'data-msix', 'data-other', 'data-two', 'roaming-data', 'data-broken', 'msix-broken', 'three', 'data-link', 'stale-two', 'none-data', 'stale-broken', 'roaming-only']);
  if (claudeScenePlaced) {
    // 2回目の起動（--claude-root）: 何も置かない
  } else if (claudeConfigFlag && NEW_CLAUDE_SCENES.has(claudeConfigFlag)) {
    const OTHERS = {
      globalShortcut: 'Ctrl+Space',
      mcpServers: { filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\docs'] }, memory: { command: 'node', args: ['mem.js'], env: { K: 'v' } } },
      theme: 'dark',
    };
    const natsuNow = { command: process.execPath, args: [path.join(ROOT, 'src', 'mcp', 'server.js')], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: path.join(userData, 'data') } };
    const sample = (withNatsu) => ({
      mcpServers: { 'sample-tool': { command: 'node', args: ['tool.js'] }, ...(withNatsu ? { natsu: natsuNow } : {}) },
      sampleFolder: 'C:\\見本\\𠮷',
      preferences: {
        menuBarEnabled: true, sidebarMode: 'wide', allowedOrigins: [], trustedFolders: ['C:\\見本'],
        folderGrants: { '00000000-0000-4000-8000-000000000001': { path: 'C:\\見本', ok: true }, '00000000-0000-4000-8000-000000000002': { path: 'D:\\作業', ok: false } },
        paneWidth: 320, nudgeSeen: false, userDataOutsidePackageAnswer: true,
        nested: { 'starred.sessions': {}, 'mode.00000000-0000-4000-8000-000000000003': 'auto', count: 3 },
      },
    });
    const put = (dir, name, body) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), body); };
    const js = (v) => JSON.stringify(v, null, 2);
    const LEFT = '.user-data-left.claude_pzs8sxrjxfjjc';
    const BROKEN = '{\n  "mcpServers": {\n    "filesystem": {';
    const sc = claudeConfigFlag;
    if (sc === 'data' || sc === 'data-two' || sc === 'data-msix' || sc === 'msix-broken' || sc === 'roaming-data' || sc === 'three' || sc === 'none-data') {
      fs.mkdirSync(claudeDataRoot, { recursive: true });
      fs.writeFileSync(path.join(claudeDataRoot, 'README.txt'), 'sample');
      put(claudeDirs.data, CLAUDE_CONFIG, js(sample(sc === 'data-msix' && dataHasNatsuFlag)));
    }
    if (sc === 'data') {
      fs.writeFileSync(path.join(claudeDirs.data, `${CLAUDE_CONFIG}.rea.backup`), '{"ほかの道具の控え": true}');
      put(claudeDirs.msix, LEFT, '');
    }
    if (sc === 'data-two') put(claudeDirs.data2, CLAUDE_CONFIG, js(sample(false)));
    if (sc === 'data-msix') { put(claudeDirs.msix, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { ...OTHERS.mcpServers, natsu: natsuNow } })); put(claudeDirs.msix, LEFT, ''); }
    if (sc === 'data-other') { put(claudeDirs.data2, CLAUDE_CONFIG, js(sample(false))); put(claudeDirs.msix, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { ...OTHERS.mcpServers, natsu: natsuNow } })); }   // 名前の違う2つの Store 版（0.22.13）
    if (sc === 'msix-only') put(claudeDirs.msix, CLAUDE_CONFIG, js(OTHERS));
    if (sc === 'roaming-data') put(claudeDirs.roaming, CLAUDE_CONFIG, js(OTHERS));
    if (sc === 'roaming-only') put(claudeDirs.roaming, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { ...OTHERS.mcpServers, natsu: natsuNow } }));
    if (sc === 'data-broken') { put(claudeDirs.data, CLAUDE_CONFIG, BROKEN); put(claudeDirs.msix, CLAUDE_CONFIG, js(OTHERS)); }
    if (sc === 'msix-broken') put(claudeDirs.msix, CLAUDE_CONFIG, BROKEN);
    // 0.10.1 点検の直し: 3つの場所（%APPDATA%\Claude・新しい場所・前の場所）。書く順は roaming → data → msix
    if (sc === 'three') { put(claudeDirs.roaming, CLAUDE_CONFIG, js(OTHERS)); put(claudeDirs.msix, CLAUDE_CONFIG, js(OTHERS)); }
    // 0.10.1 2回目の点検の直し: data-link（新しい場所の子が %APPDATA%\Claude へのリンク。Windows はジャンクション）・stale-two（%APPDATA%\Claude と前の場所の両方に
    // 印のある古い natsu）・none-data（%APPDATA%\Claude はフォルダだけ・新しい場所に見本）
    if (sc === 'data-link') {
      put(claudeDirs.roaming, CLAUDE_CONFIG, js(OTHERS));
      fs.mkdirSync(claudeDataRoot, { recursive: true });
      fs.symlinkSync(claudeDirs.roaming, claudeDirs.data, 'junction');
    }
    // 0.10.1 3回目の点検の直し: stale-broken（%APPDATA%\Claude に印のある古い natsu・前の場所が壊れた JSON。悪い方は broken）
    if (sc === 'stale-broken') {
      const oldNatsu = { command: 'D:\\old\\NaTsu.exe', args: ['D:\\old\\resources\\app\\src\\mcp\\server.js'], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: 'D:\\old\\data' } };
      put(claudeDirs.roaming, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { natsu: oldNatsu, ...OTHERS.mcpServers } }));
      put(claudeDirs.msix, CLAUDE_CONFIG, BROKEN);
    }
    if (sc === 'stale-two') {
      const oldNatsu = { command: 'D:\\old\\NaTsu.exe', args: ['D:\\old\\resources\\app\\src\\mcp\\server.js'], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: 'D:\\old\\data' } };
      put(claudeDirs.roaming, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { natsu: oldNatsu, ...OTHERS.mcpServers } }));
      put(claudeDirs.msix, CLAUDE_CONFIG, js({ ...OTHERS, mcpServers: { natsu: oldNatsu, ...OTHERS.mcpServers } }));
    }
    if (sc === 'none-data') fs.mkdirSync(claudeDirs.roaming, { recursive: true });
    if (claudeFutureBak) for (const d of ['01', '02', '03']) put(claudeDirs.roaming, `${CLAUDE_CONFIG}.natsu-2099-01-${d}T00-00-00-000Z.bak`, '{"未来の控え": true}');
  } else if (claudeConfigFlag) {
    const OTHERS = {
      globalShortcut: 'Ctrl+Space',
      mcpServers: { filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\docs'] }, memory: { command: 'node', args: ['mem.js'], env: { K: 'v' } } },
      theme: 'dark',
    };
    const withStale0 = (cfg) => (mcpStaleFlag
      ? { ...cfg, mcpServers: { natsu: { command: 'D:\\old\\NaTsu.exe', args: ['D:\\old\\resources\\app\\src\\mcp\\server.js'], env: { ELECTRON_RUN_AS_NODE: '1', NATSU_MCP: '1', NATSU_DATA_DIR: 'D:\\old\\data' } }, ...cfg.mcpServers } }
      : cfg);
    // 0.22.2 Task L（決めたこと 15）: --mcp-node-env。今の場所の印のある natsu で、ELECTRON_RUN_AS_NODE だけが '1' でない（形の古い登録）
    const nodeEnvOf = { missing: {}, 0: { ELECTRON_RUN_AS_NODE: '0' }, empty: { ELECTRON_RUN_AS_NODE: '' } };
    if (mcpNodeEnvFlag && !Object.hasOwn(nodeEnvOf, mcpNodeEnvFlag)) { process.stderr.write(`mainrun: --mcp-node-env=${mcpNodeEnvFlag} が読めない\n`); process.exit(1); }
    const withStale = (cfg) => (mcpNodeEnvFlag
      ? { ...cfg, mcpServers: { natsu: { command: process.execPath, args: [path.join(ROOT, 'src', 'mcp', 'server.js')], env: { ...nodeEnvOf[mcpNodeEnvFlag], NATSU_MCP: '1', NATSU_DATA_DIR: path.join(userData, 'data') } }, ...cfg.mcpServers } }
      : withStale0(cfg));
    const text = (v) => JSON.stringify(withStale(v), null, 2);
    const BODIES = {
      none: null,
      plain: JSON.stringify({ theme: 'light' }, null, 2),
      others: text(OTHERS),
      bom: `\uFEFF${text(OTHERS)}`,
      broken: '{\n  "mcpServers": {\n    "filesystem": {',
      array: '[]',
      'other-natsu': text({ ...OTHERS, mcpServers: { ...OTHERS.mcpServers, natsu: { command: 'other.exe', args: [] } } }),
      readonly: text(OTHERS),
      msix: null,
    };
    if (claudeConfigFlag !== 'noclaude') {
      if (!Object.hasOwn(BODIES, claudeConfigFlag)) { process.stderr.write(`mainrun: --claude-config=${claudeConfigFlag} が読めない\n`); process.exit(1); }
      fs.mkdirSync(claudeDirs.roaming, { recursive: true });
      const body = BODIES[claudeConfigFlag];
      const file = path.join(claudeDirs.roaming, CLAUDE_CONFIG);
      if (body !== null) fs.writeFileSync(file, body);
      if (claudeConfigFlag === 'others') fs.writeFileSync(`${file}.bak`, '{"利用者の控え": true}');
      if (claudeConfigFlag === 'readonly') fs.chmodSync(file, 0o444);
      if (claudeConfigFlag === 'msix') {
        fs.mkdirSync(claudeDirs.msix, { recursive: true });
        fs.writeFileSync(path.join(claudeDirs.msix, CLAUDE_CONFIG), text(OTHERS));
      }
    }
  }
  if (claudeRootFlag && !claudeScenePlaced) { fs.mkdirSync(claudeRootFlag, { recursive: true }); fs.writeFileSync(path.join(claudeRootFlag, '.scene-placed'), ''); }
  // その時の設定ファイル（場所ごと。フォルダが無ければ null）
  const claudeConfigsNow = () => Object.fromEntries(Object.entries(claudeDirs).map(([k, dir]) => {
    if (!fs.existsSync(dir)) return [k, null];
    const names = fs.readdirSync(dir).sort();
    const isBk = (n) => n.startsWith(`${CLAUDE_CONFIG}.natsu-`) && n.endsWith('.bak');
    const backups = names.filter(isBk);
    const read = (n) => { try { return fs.readFileSync(path.join(dir, n), 'utf8'); } catch (_) { return null; } };
    return [k, { text: read(CLAUDE_CONFIG), backups, backupTexts: Object.fromEntries(backups.map((n) => [n, read(n)])), others: names.filter((n) => n !== CLAUDE_CONFIG && !isBk(n)) }];
  }));
  let managedExe = '';
  const managedExes = new Set();   // 0.15.1 GV-2: 偽の whisper で起こす取り込んだ exe（--old-set は前の組と GPU 版の組の2つ）
  let managedRoot = '';
  let managedMods = null;
  let fetchSet = null;   // 開いたままの engine-small の偽のサーバー（--fetch・--repair）
  let verifyCalls = 0;   // 取り込んだ組の照らし（verifyCandidates）の回数
  if (managedMode) {
    const I = require(path.join(ROOT, 'src', 'engine-install.js'));
    const realManifest = require(path.join(ROOT, 'src', 'engine-manifest.js'));
    const { smallSet } = require('./engine-small');
    const set = await smallSet({ vk: gpuSet && !oldSet });   // 0.15.1 GV-2: --gpu-set は GPU 版の組に見立てる
    if (serveSet) fetchSet = set;   // 取り直しを見る: 偽のサーバーは終わるまで開いておく
    else await set.close();   // 通信はしない（中身だけ使う）
    // 0.15.1 GV-2（--old-set）: main のピンは GPU 版の組。偽のサーバーは開いたまま（起動のときの自動の取り込みが取る）
    const vkSet = oldSet ? await smallSet({ vk: true }) : null;
    if (vkSet) fetchSet = vkSet;
    // 文字起こしのモデルは大きさの床（50MB）を超える疎のファイル（モデルは大きさと更新時刻で照らすので中身は見ない）。
    // VAD は本物の名前にして、モデルの隣の自動の発見（resolveVadModel）が取り込んだ models の中で効くかを見る
    const shape = (list) => list.map((it) => {
      if (it.id === 'whisper-model') return { ...it, size: 51 * 1024 * 1024 };
      if (it.id === 'whisper-vad') return { ...it, dest: 'models/ggml-silero-v6.2.0.bin' };
      return it;
    });
    const items = shape(set.manifest.items);
    managedRoot = path.join(localAppData, 'natsu', 'engine');
    const home = { supported: true, root: managedRoot, reason: '' };
    // 組は文字起こしだけ（0.10.0 LS-3 で要約の組を外した）
    for (const it of items.filter((i) => i.group === 'whisper')) {
      if (it.kind === 'zip') {
        const zip = path.join(tmp, `${it.id}.zip`);
        fs.writeFileSync(zip, set.bodies[it.id]);
        I.recordInstalled(home, it, await I.installZip(it, zip, managedRoot));
        continue;
      }
      const out = path.join(managedRoot, ...it.dest.split('/'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (it.id === 'whisper-model') {
        const fd = fs.openSync(out, 'w');
        fs.writeSync(fd, Buffer.alloc(8192, 1));
        fs.ftruncateSync(fd, it.size);
        fs.closeSync(fd);
      } else {
        fs.writeFileSync(out, set.bodies[it.id]);
      }
      I.recordInstalled(home, it, { file: out });
    }
    managedExe = path.join(managedRoot, gpuSet && !oldSet ? 'whisper-1.0.0-vk' : 'whisper-1.0.0', 'whisper-server.exe');
    managedExes.add(managedExe);
    if (oldSet) {
      managedExes.add(path.join(managedRoot, 'whisper-1.0.0-vk', 'whisper-server.exe'));
      const instFile = path.join(managedRoot, 'installed.json');
      I.setActive(home, { schema: 1, items }, 'whisper');
      I.writeInstalled(instFile, { ...I.readInstalled(instFile), consent: !['none', 'declined'].includes(oldConsent), userPaused: oldConsent === 'paused',
        declined: oldConsent === 'declined' });   // 0.21.0 EA-1: declined（［取り込まない］を押した PC）
    }
    const tamper = (dir, name) => {
      const dll = path.join(managedRoot, dir, name);
      fs.writeFileSync(dll, Buffer.alloc(fs.statSync(dll).size, 7));   // 大きさは同じ・中身だけ違う
      // 記録の更新時刻も今のファイルに合わせる（大きさと更新時刻では見分けられない。SHA-256 の照らしだけが見つける）
      const instFile = path.join(managedRoot, 'installed.json');
      const inst = I.readInstalled(instFile);
      for (const rec of Object.values(inst.items)) {
        for (const f of rec.files || []) if (f.name === name) f.mtimeMs = fs.statSync(dll).mtimeMs;
      }
      I.writeInstalled(instFile, inst);
    };
    if (managedMode === 'tamper') tamper('whisper-1.0.0', 'whisper.dll');
    // 0.22.3 売る前の直し: --notices=old は古いライセンスの写し、--notices=blocked は書けない写し（同じ名前のフォルダ）を置いておく
    if (noticesFlag === 'old') fs.writeFileSync(path.join(managedRoot, 'THIRD-PARTY-NOTICES.txt'), '古い写し');
    if (noticesFlag === 'blocked') fs.mkdirSync(path.join(managedRoot, 'THIRD-PARTY-NOTICES.txt'));
    if (serveSet) {
      // 利用者は前に［エンジンを取り込む］を押している（同意済み）
      const instFile = path.join(managedRoot, 'installed.json');
      I.writeInstalled(instFile, { ...I.readInstalled(instFile), consent: true });
    }
    // --managed --recover: 第2a1回 M-4 から、起動の復旧の文字起こしは起動の片付け（DB の用意）の後に回り、照らしは片付けを
    // STARTUP_DB_WAIT_MS（3 秒）まで待ってから始まる。DB の用意がそれより遅いと、照らしが先に終わって「確かめています」の保留を
    // 通らない（CI run 39240983508 の Windows）。照らしを、復旧が保留になったと engine.log に出るまで（15 秒まで）待たせ、場面を決まった順にする
    const holdVerifyForRecover = async () => {
      if (!recoverMode) return;
      const elog = path.join(userData, 'engine.log');
      await waitFor(() => { try { return fs.readFileSync(elog, 'utf8').includes('復旧の文字起こしを保留'); } catch (_) { return false; } }, 15000);
    };
    managedMods = {
      install: { ...I, engineRoot: () => home,
        verifyCandidates: verifyThrows ? async () => { verifyCalls += 1; throw new Error('照らしの試験の失敗𠮷'); }
          : async (...a) => { verifyCalls += 1; await holdVerifyForRecover(); return I.verifyCandidates(...a); },
        ...(serveSet || oldSet ? { makeRunner: (deps) => I.makeRunner({ ...deps, fetchOpts: { requireHttps: false }, statfs: async () => ({ bavail: 1e6, bsize: 1e6 }) }) } : {}) },
      manifest: { ...realManifest, MANIFEST: Object.freeze({ schema: 1, items: oldSet ? shape(vkSet.manifest.items) : items }) },
    };
  }
  // 0.10.0 LS-4（--retired-sum）: 0.9.x の要約の組（小さな表）を置き、retireSum をその表で呼ぶ
  if (retiredSum && !managedMods) {
    const I = require(path.join(ROOT, 'src', 'engine-install.js'));
    const home = { supported: true, root: path.join(localAppData, 'natsu', 'engine'), reason: '' };
    const SMALL_RETIRED = { dir: 'llama-b11669', files: [['llama-server.exe', 900], ['llama.dll', 2500], ['LICENSE-LLVM-OpenMP', 70]],
      model: { dest: 'models/gemma-4-E4B-it-Q4_K_M.gguf', size: 6000 }, ids: ['sum-engine', 'sum-model'] };
    if (!retiredSumNone) for (const [n, size] of SMALL_RETIRED.files) { const f = path.join(home.root, SMALL_RETIRED.dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(size, 7)); }
    if (!retiredSumNone) { const mf = path.join(home.root, ...SMALL_RETIRED.model.dest.split('/')); fs.mkdirSync(path.dirname(mf), { recursive: true }); fs.writeFileSync(mf, Buffer.alloc(SMALL_RETIRED.model.size, 7)); }
    managedMods = { install: { ...I, engineRoot: () => home, retireSum: (h, o) => I.retireSum(h, { ...o, table: SMALL_RETIRED }) },
      manifest: require(path.join(ROOT, 'src', 'engine-manifest.js')) };
  }
  // 何も取り込んでいない PC（取り込める・取り込めない）。置き場所だけを決め、フォルダは作らない
  if (noEngine || (scene && !scene.engine)) {
    const I = require(path.join(ROOT, 'src', 'engine-install.js'));
    const home = noEngine === 'fetchable' ? { supported: true, root: path.join(localAppData, 'natsu', 'engine'), reason: '' }
      : I.engineRoot({}, 'linux', 'x64');
    managedMods = { install: { ...I, engineRoot: () => home }, manifest: require(path.join(ROOT, 'src', 'engine-manifest.js')) };
    // 第1d2回 M-1 の点検: installed.json を読めない（掴まれている）PC。readInstalled と同じ形（印 unreadable の空の記録）を返す
    if (installedUnreadable) managedMods.install.readInstalled = (f) => Object.defineProperty(I.readInstalled(path.join(f, '..', 'なし𠮷.json')), 'unreadable', { value: true });
    // 第1d2回 M-1: 取り込みのボタンを押した（同意）が、まだ何も取り込めていない
    if ((fetchConsent || fetchAutoConsent) && home.supported) {
      const instFile = I.layout(home.root, managedMods.manifest.MANIFEST).installed;
      fs.mkdirSync(path.dirname(instFile), { recursive: true });
      I.writeInstalled(instFile, { ...I.readInstalled(instFile), consent: true, ...(fetchAutoConsent ? { autoConsent: true } : {}) });
    }
    // 0.21.0 EA-1（--auto-fetch）: 取り込みは通信せず、止められる（終了の一時停止）まで待つ
    if (autoFetchFlag || fetchSteps) {
      const mk = managedMods.install.makeRunner;
      // 0.22.0 AUDIT A6-8: --fetch-steps は空きの測りを足りる答えにする（一時フォルダの空きで space に止まらず、記録中の待ち（held）まで進む）
      const more = fetchSteps ? { statfs: async () => ({ bavail: 1e6, bsize: 1e6 }) } : {};
      managedMods.install.makeRunner = (deps) => mk({ ...deps, ...more, fetchFile: (_it, o) => new Promise((_, rej) => {
        const stop = () => rej(Object.assign(new Error('試験: 止めた'), { code: 'cancelled' }));
        if (o.signal.aborted) stop(); else o.signal.addEventListener('abort', stop, { once: true });
      }) });
      autoFetchRoot = home.root;
    }
  }
  // 取り込みを押す PC（--fetch）。置き場所だけを決め、フォルダは作らない（作るのは main の取り込みの係）。
  // 偽のサーバーは終わるまで開いておく
  let fetchManifest = null;
  if (fetchMode) {
    const I = require(path.join(ROOT, 'src', 'engine-install.js'));
    const realManifest = require(path.join(ROOT, 'src', 'engine-manifest.js'));
    const { smallSet } = require('./engine-small');
    fetchSet = await smallSet();
    // 文字起こしのモデルは大きさの床（50MB）を超える中身にする（取り込んだ後の engineCheck を通り、エンジンが起動する）
    const big = Buffer.alloc(51 * 1024 * 1024, 1);
    fetchSet.bodies['whisper-model'] = big;
    const items = fetchSet.manifest.items.map((it) => (it.id === 'whisper-model'
      ? { ...it, size: big.length, sha256: require('crypto').createHash('sha256').update(big).digest('hex') } : it));
    fetchManifest = Object.freeze({ schema: 1, items });
    managedRoot = path.join(localAppData, 'natsu', 'engine');
    managedExe = path.join(managedRoot, 'whisper-1.0.0', 'whisper-server.exe');
    const home = { supported: true, root: managedRoot, reason: '' };
    managedMods = {
      install: { ...I, engineRoot: () => home,
        makeRunner: (deps) => I.makeRunner({ ...deps, fetchOpts: { requireHttps: false }, statfs: async () => ({ bavail: 1e6, bsize: 1e6 }) }) },
      manifest: { ...realManifest, MANIFEST: fetchManifest },
    };
  }
  // 前回落ちた会議の下書き（main は起動のときに復旧ページを作り、残った音声を文字起こしし直す）
  // 0.15.1 ND-2（F152）: 前の音声入力の履歴（正しい 500 件か壊れた JSON）と残した音声（8 日前・1 日前・1 分前の時刻の名前。履歴が正しければ行が指す）。
  // main は読まない・書かない・消さない・退けない。起動の前と終わりのバイト・更新の時刻・名前を out.userKeepBefore・out.userKeep に写す
  const snapUserKeep = () => {
    const one = (f) => { try { const b = fs.readFileSync(f); return { sha: require('crypto').createHash('sha256').update(b).digest('hex'), size: b.length, mtimeMs: fs.statSync(f).mtimeMs }; } catch (_) { return null; } };
    const dw = path.join(userData, 'data', 'dictwait');
    let names = [];
    try { names = fs.readdirSync(dw).sort(); } catch (_) { names = []; }
    let root = [];
    try { root = fs.readdirSync(userData).filter((n) => /^history\.json/.test(n)).sort(); } catch (_) { root = []; }
    return { history: one(path.join(userData, 'history.json')), historyNames: root, dictwait: Object.fromEntries(names.map((n) => [n, one(path.join(dw, n))])) };
  };
  if (historyFileFlag || dictwaitN) {
    const dw = path.join(userData, 'data', 'dictwait');
    const ats = [Date.now() - 8 * 86400000, Date.now() - 86400000, Date.now() - 60000];
    const waits = [];
    if (dictwaitN) fs.mkdirSync(dw, { recursive: true });
    for (let i = 0; i < dictwaitN; i++) {
      const at = ats[i % ats.length] + i;
      const name = `${at}-hkeep${i + 1}.wav`;
      fs.writeFileSync(path.join(dw, name), toneWav(1));
      waits.push({ id: `hkeep${i + 1}`, at, name });
    }
    if (historyFileFlag === 'broken') fs.writeFileSync(path.join(userData, 'history.json'), '[{"id":"h1","text":"途中');
    else if (historyFileFlag === 'ok') {
      const rows = waits.map((w) => ({ id: w.id, text: '（文字起こし待ち: 音声は残してあります）', raw: '', createdAt: new Date(w.at).toISOString(), durationSec: 1, procMs: 0, chars: 0, wait: w.name }));
      for (let i = rows.length; i < 500; i++) rows.push({ id: `hok${i}`, text: `前の音声入力の文 ${i}`, raw: `前の音声入力の文 ${i}`, createdAt: new Date(Date.now() - (i + 2) * 3600000).toISOString(), durationSec: 2, procMs: 100, chars: 10 });
      fs.writeFileSync(path.join(userData, 'history.json'), JSON.stringify(rows, null, 2));
    }
    // 更新の時刻を前へずらす（書き直されると今の時刻になって分かる）
    const old = new Date(Date.now() - 3 * 86400000);
    for (const f of [path.join(userData, 'history.json'), ...waits.map((w) => path.join(dw, w.name))]) { try { fs.utimesSync(f, old, old); } catch (_) { /* 無い */ } }
  }
  const userKeepBefore = (historyFileFlag || dictwaitN) ? snapUserKeep() : null;
  // 第1d2回 M-3: PC の中だけの会議の下書き（--recover の draft.json より前の名前・前の時刻のフォルダ）
  if (extraQueue === 'localonly') {
    const startedAt = Date.now() - 900000;
    const wav = path.join(userData, 'data', 'segbuf', String(startedAt), '0001.wav');
    fs.mkdirSync(path.dirname(wav), { recursive: true });
    fs.writeFileSync(wav, toneWav(3));
    fs.writeFileSync(path.join(userData, 'data', `draft-${startedAt}.json`), JSON.stringify({ startedAt, memo: '', offsetMs: 3000, savedAt: startedAt + 3000,
      segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav, text: '' }], localOnly: true }));
  }
  if (extraQueue === 'localonly3') {   // 0.9.4 S-3
    const startedAt = Date.now() - 900000;
    const segs = [1, 2, 3].map((i) => {
      const wav = path.join(userData, 'data', 'segbuf', String(startedAt), `000${i}.wav`);
      fs.mkdirSync(path.dirname(wav), { recursive: true });
      fs.writeFileSync(wav, toneWav(3));
      return { id: `s${i}`, atMs: (i - 1) * 3000, durationMs: 3000, pending: true, wav, text: '' };
    });
    fs.writeFileSync(path.join(userData, 'data', `draft-${startedAt}.json`), JSON.stringify({ startedAt, memo: '', offsetMs: 9000, savedAt: startedAt + 9000, segments: segs, localOnly: true }));
  }
  if (recoverMode && !reuseData) {
    const startedAt = Date.now() - 600000;
    const wav = path.join(userData, 'data', 'segbuf', String(startedAt), '0001.wav');
    fs.mkdirSync(path.dirname(wav), { recursive: true });
    fs.writeFileSync(wav, audioWav(3));
    fs.writeFileSync(path.join(userData, 'data', 'draft.json'), JSON.stringify({ startedAt, memo: '', offsetMs: 3000, savedAt: startedAt + 3000,
      segments: [{ id: 's1', atMs: 0, durationMs: 3000, pending: true, wav, text: '' }], ...(localOnlyFlag ? { localOnly: true } : {}) }));
  }
  if (scene) {
    // 場面のファイルを、ふだんの settings.json の代わりに置く
    const base = { localServerExe: exe, localModelPath: model, localPort, sumPort, claudeExe };   // claudeExe: 0.10.0 LS-2（--claude の偽の claude か無いファイル）
    for (const [rel, body] of Object.entries(scene.files || {})) {
      const file = path.join(userData, ...rel.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, typeof body === 'function' ? body({ base, userData }) : body);
    }
    // 第1b回 Task A-2: %LOCALAPPDATA%（一時フォルダ）に置くもの（画面の覚え書きなど）
    for (const [rel, body] of Object.entries(scene.local || {})) {
      const file = path.join(localAppData, ...rel.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    }
    if (typeof scene.prepare === 'function') scene.prepare(userData);
    for (const [k, v] of Object.entries(scene.env || {})) process.env[k] = String(v);
    // 第1d回 A-3: 種をまいた場面は、ログイン中のメールを settings.json にも書く（main がログインしたときと同じ形）
    if (seededMail) {
      const f = path.join(userData, 'settings.json');
      const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
      fs.writeFileSync(f, JSON.stringify({ ...cur, accountEmail: seededMail }));
    }
  } else if (settingsAdd && keepUserData && fs.existsSync(path.join(userData, 'settings.json'))) {
    // 0.18.1 AQ181-14: 2回目の起動。1回目に main が書いた settings.json（移した値と印）を残し、1回目の一時フォルダの物だけを差し替える
    const f = path.join(userData, 'settings.json');
    const cur = JSON.parse(fs.readFileSync(f, 'utf8'));
    fs.writeFileSync(f, JSON.stringify({ ...cur, ...(managedMode || noEngine || fetchMode ? {} : { localServerExe: exe, localModelPath: model }), localPort, sumPort, claudeExe }, null, 2));
    settingsPlacedText = fs.readFileSync(f, 'utf8');
  } else if (!freshFlag && !((pillSettings || retiredSum || claudeScenePlaced) && keepUserData && fs.existsSync(path.join(userData, 'settings.json')))) {
    fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
      ...(managedMode || noEngine || fetchMode ? {} : { localServerExe: exe, localModelPath: model }), localPort, sumPort, autoLaunch: false,
      stayInTray: false, startupOnMigrated: 1,   // 0.22.3 SU-A で意図して足した: 「起動と終了」の1回だけの移しを済ませ、✕ で終わる形（移しは stage223.startup の場面だけ）
      ...(withSum ? { sumServerExe: FAKE_SUM, sumModelPath: sumModel } : {}),
      ...((fakeStt || relayLocal) && consentFlag ? { cloudTranscribe: consentFlag } : {}),
      ...((fakeStt || relayLocal) && legacyProvider ? { sttProvider: 'custom', sttBaseUrl: (fakeStt || relayLocal.stt).base, sttModel: 'whisper-large-v3' } : {}),
      ...(seededMail ? { accountEmail: seededMail } : {}),
      ...(noWhisper ? { localServerExe: path.join(tmp, 'no-such-whisper-server.exe') } : {}),
      ...(autoStopFlag === 'off' ? { autoStopQuiet: false } : {}),   // 0.9.1 Q-4
      ...(flagVal('--quality') ? { qualityScore: flagVal('--quality') } : {}),   // 0.11.0 Q-3
      ...(autoStopMinFlag ? { autoStopMin: autoStopMinFlag } : {}),
      ...(detectFlag === 'off' ? { meetingDetect: false } : {}),   // 0.9.3 M-2
      ...(detectMuteFlag ? { meetingDetectMute: detectMuteFlag.split(',') } : {}),
      ...(leaveFlag === 'off' ? { autoStopLeave: false } : {}),   // 0.12.1 LV-2
      ...settingsExtraFlag,
      ...(mcpGoneFlag ? { mcpRegisteredFor: { files: 1, version: '0.9.4' } } : {}),   // 0.10.0 C-2
      claudeExe,
      ...(codexMode ? { summaryAi: 'codex', codexExe } : {}),   // 0.22.0 CX-1
      ...(codexMcpFlag ? { codexExe: codexMcpFlag === 'missing' ? path.join(tmp, 'no-such-codex.exe') : FAKE_CODEX } : {}),   // 0.22.2 Task C（要約に使う AI は Claude Code のまま）
      ...(pillSettings || {}),
      ...(settingsAdd || {}),   // 0.14.0 DQ-3
      ...(oldSettings ? OLD_SETTINGS : {}),   // 0.15.1 ND-2
    }, (k, v) => (v === null && settingsAdd && Object.hasOwn(settingsAdd, k) ? undefined : v)));
  }
  const settingsBefore = pillSettings ? JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')) : null;

  const handlers = {}, listeners = {}, sent = [];
  // 第1d回 A-5: 録音バーへ送った区切りの長さ（overlay:start の payload と overlay:segment-ms の値）と、それと中継への要求の順
  const overlaySent = [];
  // 0.9.0 O-2: 録音バーの窓の setBounds の並びと、送った overlay:form。偽のカーソルの点
  const overlayBounds = [];
  const overlayForms = [];
  // 0.9.0 O-4: 録音バーの窓の hide／show／showInactive と送った overlay:phase の並び（panelCalls）・送った overlay:hover（hoverSent）・トレイの項目
  const panelCalls = [];
  const hoverSent = [];
  let trayItems = [];
  let trayTip = '';   // 0.15.1 ND-2
  let trayIcon = '';   // 0.15.1 ND-1（点検の軽い指摘 M4）: 今のトレイのアイコンのファイルの名前（偽の nativeImage が覚えた名前）
  let cursorAt = { x: 0, y: 0 };
  const order = [];
  // 第1d回 A-6: meeting:update の stt の、前と違ったものだけの並びと、帯の符号ごとの初めのときの区間（WAV が残っているか）
  const sttSeen = [];
  const sttAt = {};
  const liveSrc = new Set();   // 0.22.4: 録音中に本体の窓へ送った区間の src（文のある区間だけ。無ければ 'none'）
  const segWavExists = (id) => {
    const root = path.join(userData, 'data', 'segbuf');
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch (_) { return false; }
    return dirs.some((d) => fs.existsSync(path.join(root, d, `${String(id).slice(1)}.wav`)));
  };
  const segSnap = (segs) => (Array.isArray(segs) ? segs : []).map((x) => ({ id: x.id, text: x.text, failed: Boolean(x.failed), wav: segWavExists(x.id) }));
  const watchStt = (p) => {
    if (!p || typeof p !== 'object' || !p.stt || typeof p.stt !== 'object') return;   // 会議の外（stt: null）は並べない
    for (const x of Array.isArray(p.segments) ? p.segments : []) if (x && x.text) liveSrc.add(x.src || 'none');
    const j = JSON.stringify(p.stt);
    if (sttSeen.length && JSON.stringify(sttSeen[sttSeen.length - 1]) === j) return;
    sttSeen.push(JSON.parse(j));
    const code = p.stt && p.stt.problem ? p.stt.problem.code : '';
    if (code && !(code in sttAt)) sttAt[code] = segSnap(p.segments);
  };
  const shortcuts = {};   // globalShortcut.register の受け口（キー → 関数）。場面がホットキーを押す
  const registered = new Set();   // 0.9.0 U-1: 今登録している鍵（globalShortcut.isRegistered の答え）
  const escapeLog = [];           // 0.9.0 U-1: Escape の付け外しの順（'register'・'unregister'）
  const registerLog = [];         // 0.15.1 ND-2: globalShortcut.register に渡したキーの順（断ったキーも）
  const refuseKeys = (flagVal('--refuse-keys') || '').split(',').filter(Boolean);   // 0.15.1 ND-2: 偽の register が断るキー（ほかのアプリが使用中）
  // 画面へ送った知らせと進み具合の順。進み具合が初めて組を「使える」と言ったとき・壊れた知らせを送ったときの engine:status
  const seq = [];
  const atReady = {};
  let atBroken = null;
  const watch = (ch, p) => {
    if (ch === 'app:notice') {
      seq.push({ notice: p });
      if (atBroken === null && /ファイルが消えたか変わっていました/.test(p) && handlers['engine:status']) atBroken = handlers['engine:status']().whisper;
    }
    if (ch === 'engine:fetch-progress' && p && typeof p === 'object') {
      seq.push({ state: p.state, w: Boolean(p.whisperReady), checking: p.checking });   // 0.10.0 LS-3 で要約の組（sumReady）を外した
      for (const [g, k] of [['whisper', 'whisperReady']]) {
        if (p[k] && !(g in atReady) && handlers['engine:status']) atReady[g] = handlers['engine:status']()[g];
      }
    }
  };
  // 知らせ re を送った後に、組 key（w = whisperReady・s = sumReady）を「使える」と言う進み具合の写しが届いたか。main は
  // 切り替えて知らせた後で、空きの測り（非同期）を挟んでからこの写しを送るので、知らせだけを見て終えると写しを取り逃がす
  const switchedAfter = (re, key) => {
    const at = seq.findIndex((x) => x.notice && re.test(x.notice));
    return at >= 0 && seq.slice(at + 1).some((x) => !x.notice && x[key]);
  };
  // 画面の読み込み（--slow-load のときだけ、finishLoad まで読み込み中）。読み込み中に送ったものは画面に届かない（lost）
  let loading = slowLoad || Boolean(scene);
  const loadWaiters = [];
  const lost = [];
  const finishLoad = () => { loading = false; for (const cb of loadWaiters.splice(0)) cb(); };
  const wins = [];   // 作った窓の順（createOverlay が先、createMainWindow が後）
  const appMenuCalls = [];   // 0.14.0 EB-3: Menu.setApplicationMenu の呼び出し（{ menu: null | 'menu', wins: その時の窓の数 }）
  const appEvents = makeEmitter();
  const zooms = [];   // setZoomFactor の値の順（第1b回 Task A-2）
  const portsSent = [];   // webContents.postMessage の窓と channel（第2a1回 M-2b）
  const utilFork = fakeFork({
    ...(dbDown ? { preload: path.join(__dirname, 'no-trigram.js') } : {}),
    ...(restartDuring === 'finalizing' ? { holdReply: 'meeting.finalize' } : {}),   // 第1d回 A-9: 締めの返事を場面が離すまで止める
  });   // 偽の utilityProcess.fork（場面が dbCrash で子を落とす）
  const mainProtect = [];
  const mainWinCalls = [];   // 第1d回 A-8: 本体の窓の show・focus・restore の順
  // 0.9.3 M-2〜M-5: 会議の検出の見張りの偽の子（起こした引数・止めた数）・パネルの窓・本体の窓へ送った [channel, 中身]・起こし直しの時計の ms
  const micSpawns = [];
  const micKids = [];
  let micKills = 0;
  const nudgeWins = [];
  const mainSentAll = [];
  // 0.14.0 EK-6: 貼り付けの真似（simulatePaste）。Linux は xdotool、Windows は常駐の PowerShell が書けないときの SendKeys の PowerShell を
  // execFile で呼ぶ（0.14.0 EK-6 直し: 常駐の偽の子は stdin が書けない形なので、Windows でも execFile の道を通る。R193）
  const pasteSims = [];
  // 0.13.2 LN-2（LR10）: 本体の窓へ送った page:pending と、送ったときの recovery.json ごとの区間の数（segbuf の名前の順）
  const pendingSeen = [];
  let latePageId = '';   // 0.13.2 LN-5: --extra-queue-late で置いたページの ID
  const queueItemCounts = () => {
    const root = path.join(userData, 'data', 'segbuf');
    let names = [];
    try { names = fs.readdirSync(root).sort(); } catch (_) { return []; }
    const out = [];
    for (const n of names) {
      try { const j = JSON.parse(fs.readFileSync(path.join(root, n, 'recovery.json'), 'utf8')); out.push(Array.isArray(j.items) ? j.items.length : -1); } catch (_) { /* 無い */ }
    }
    return out;
  };
  const restartDelays = [];
  const notifications = [];   // 第1d回 A-8: 偽の Notification の show() の { title, body }
  let notifyClosed = 0;       // 0.9.1 Q-4: 偽の Notification の close() の数
  // 偽の Electron の Notification（第1d回 A-8）。on('click') の受け口を覚え、--click-notify なら show() の直後に押す
  const noticeObjs = [];   // 0.12.1 LV-3: show() した偽の Notification（["click-notice", n] で n 番目を押す）
  class FakeNotification {
    static isSupported() { return !noNotify; }
    constructor(o) { makeEmitter(this); this.o = o || {}; }
    show() {
      if (notifyThrows) throw new Error('偽の知らせが壊れている');
      notifications.push({ title: this.o.title, body: this.o.body });
      noticeObjs.push(this);
      if (clickNotify) setTimeout(() => this.emit('click', {}), 0);
    }
    close() { notifyClosed += 1; this.closed = true; }
  }
  const mainSent = [];   // 本体の窓（wins[1]）の webContents.send の channel（読み込み中で届かなかったものも。第2a1回 M-2b の db:lost）
  // 第1b回 Task A-3: 録音バー（wins[0]）の［一時停止］の真似。main.js の2つの定数（PAUSE_ENSURE_ON・PAUSE_ENSURE_OFF）と同じ文だけを受け、
  // 本物の録音バーと同じく文が見る印のとおりに押す（'on' は止まっていなければ止める、'off' は止まっていれば再開する。同じなら何もしない）。
  // 状態が変わったときだけ、次の番で overlay:pause を返す。場面の overlayPause が 'lost-once' なら最初の1回は何もしない（眠る前に
  // 届かなかった）。'late' なら最初の1回は偽の録音バーの状態だけ変え、返事は場面が ctx.releasePause() を呼ぶまで出さない。
  // ほかの文（window.__koeStart など）は今どおり断る（main は IPC へ落ちる）。会議の始めの頼み（__koeStart の中身）は koeStarts に残す（相手の声をいつも録る: D239）
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const constOf = (name) => { const mm = mainSrc.match(new RegExp(`const ${name} = (".*");`)); return mm ? JSON.parse(mm[1]) : null; };
  const PAUSE_ON = constOf('PAUSE_ENSURE_ON');
  const PAUSE_OFF = constOf('PAUSE_ENSURE_OFF');
  const overlayMode = (scene && scene.overlayPause) || '';
  const overlayJs = [];
  let overlayPaused = false;
  let overlayCalls = 0;
  let heldPause = null;
  const replyPause = (paused) => setImmediate(() => { if (listeners['overlay:pause']) listeners['overlay:pause'](null, { paused }); });
  const releasePause = () => { if (heldPause) { const p = heldPause; heldPause = null; replyPause(p.paused); } };
  const koeStarts = [];
  const overlayExec = (win, code) => {
    const ks = typeof code === 'string' && /^window\.__koeStart\((\{.*\})\)$/.exec(code);
    if (win === wins[0] && ks) koeStarts.push(JSON.parse(ks[1]));
    if (win !== wins[0] || typeof code !== 'string' || (code !== PAUSE_ON && code !== PAUSE_OFF)) return Promise.reject(new Error('no renderer'));
    overlayJs.push(code === PAUSE_ON ? 'on' : 'off');
    overlayCalls += 1;
    if (overlayCalls === 1 && overlayMode === 'lost-once') return Promise.resolve();
    // 文が見る印のとおりに押す（文が印を見ないで押すだけなら、本物と同じく押すたびに切り替わる: 変異 mp-suspend-ensure を赤にする）
    const press = /!p\.classList\.contains\('paused'\)\)/.test(code) ? !overlayPaused
      : (/p\.classList\.contains\('paused'\)\)/.test(code) ? overlayPaused : true);
    if (press) {
      overlayPaused = !overlayPaused;
      if (overlayCalls === 1 && overlayMode === 'late') heldPause = { paused: overlayPaused };
      else replyPause(overlayPaused);
    }
    return Promise.resolve();
  };
  // 第1d回 A-11: 偽の session（partition ごと。fake-net の makeFakeSession に、権限の受け口・will-download・clearStorageData の記録を足す）。
  // 名前が persist: で始まれば、本物と同じく userData の下に Partitions のフォルダを作る（cookie をディスクに置く形を試験が見つける）
  const { makeFakeSession } = require('./fake-net');
  const fakeSessions = new Map();
  // D239: 相手の声の受け口（setDisplayMediaRequestHandler）だけは覚えておき、終わりに askDisplayMedia が画面と OS を替えて聞く
  let displayMediaHandler = null;
  const defaultSes = new Proxy(anyProxy(), { get: (t, k) => (k === 'setDisplayMediaRequestHandler' ? (f) => { displayMediaHandler = f; } : t[k]) });
  const askDisplayMedia = (platform, page) => {
    if (!displayMediaHandler) return 'no-handler';
    const real = Object.getOwnPropertyDescriptor(process, 'platform');
    let got = 'no-answer';
    try {
      Object.defineProperty(process, 'platform', { value: platform, configurable: true });
      displayMediaHandler({ frame: { url: `file:///c/app/src/renderer/${page}` } }, (s) => { got = s ? s.audio : s; });
    } finally { Object.defineProperty(process, 'platform', real); }
    return got;
  };
  const fromPartition = (name) => {
    const key = String(name);
    if (fakeSessions.has(key)) return fakeSessions.get(key);
    if (key.startsWith('persist:')) fs.mkdirSync(path.join(userData, 'Partitions', key.slice(8) || 'x'), { recursive: true });
    const ses = makeEmitter(makeFakeSession());
    ses.perm = {};
    ses.setPermissionRequestHandler = (f) => { ses.perm.req = f; };
    ses.setPermissionCheckHandler = (f) => { ses.perm.check = f; };
    const clear = ses.clearStorageData;
    ses.clears = [];
    ses.clearStorageData = async (o) => { ses.clears.push(o === undefined ? 'all' : ((o && o.storages) || []).join(',')); return clear(); };
    fakeSessions.set(key, ses);
    return ses;
  };
  // ログインの partition の権限の頼み・確かめ・ダウンロードの答え（main が守りを付けたか）
  const accessPerms = () => {
    const ses = fakeSessions.get(ACCESS_PARTITION);
    if (!ses) return null;
    let req = null;
    try { if (ses.perm.req) ses.perm.req(null, 'media', (g) => { req = g; }, { mediaTypes: ['audio'] }); } catch (_) { req = 'threw'; }
    let check = null;
    try { check = ses.perm.check ? ses.perm.check(null, 'media', '', { mediaType: 'audio' }) : null; } catch (_) { check = 'threw'; }
    let downloadPrevented = false;
    ses.emit('will-download', { preventDefault() { downloadPrevented = true; } });
    return { req, check, downloadPrevented };
  };
  // 偽のログインの窓（ログインの partition の BrowserWindow）。動きは loginMode（--access-login・ctx.access.mode）
  let loginMode = accessLoginFlag && accessLoginFlag !== 'unreadable' ? accessLoginFlag : 'ok';
  const loginRecs = [];
  const loginWinsList = [];
  const loginMail = () => seededMail || require('./relay-run').mail('kaigi');
  const fireNav = (wc, kind, url, isMainFrame = true) => {
    const ev = { url, isMainFrame, prevented: false, preventDefault() { ev.prevented = true; } };
    wc.emit(kind, ev);
    return !ev.prevented;
  };
  // 第1d回 A-11 の点検（F25）: 本体の窓（wins[1]）・録音バー（wins[0]）・開いているログインの窓の webContents に、ログインの窓なら通す移動
  // （中継の /auth/done と Access のログインの画面。本体の枠と中の枠）を起こし、通したか（true）を窓ごとの並びで返す（will-redirect は
  // 起こさない: 全体の守りは移動の始まりを止めるので、ほかの窓に転送は来ない）。
  // 本体の窓と録音バーは main の isLoginContents が偽で、全体の「必ず止める」のまま（全部 false）であること
  const NAV_PROBE = [['will-navigate', 'relay', true], ['will-navigate', 'access', true], ['will-frame-navigate', 'access', true],
    ['will-frame-navigate', 'access', false]];
  const navProbe = () => {
    const url = (k) => (k === 'relay' ? LOGIN_URL : 'https://natsu-test.cloudflareaccess.com/cdn-cgi/access/login/natsu');
    const probe = (wc) => (wc ? NAV_PROBE.map(([kind, k, main]) => fireNav(wc, kind, url(k), main)) : null);
    const lw = loginWinsList.filter((x) => !x.destroyed).pop();
    return { overlay: probe(wins[0] && wins[0].webContents), main: probe(wins[1] && wins[1].webContents), login: probe(lw && lw.webContents) };
  };
  async function runLogin(win, rec, mode) {
    if (win.destroyed) return;
    const wc = win.webContents;
    rec.openHandler = typeof wc.openHandler === 'function' ? wc.openHandler({ url: 'https://evil.example/popup' }) : null;
    win.emit('ready-to-show');
    // 0.13.2 LN-4（LR21 の台の決まり）: showInactive() だけで出た窓（自動で開いた窓）は、場面の --auto-login=<mode> が無ければ何もしない
    // （利用者がまだ触っていない形。hold と同じ）。後から show() が来たら（帯や設定の［ログイン］）、そのとき loginMode で進める
    if (!rec.shown && rec.inactive > 0) {
      if (!autoLoginMode) { rec.waiting = true; return; }
      mode = autoLoginMode;
    }
    await runLoginSteps(win, rec, mode);
  }
  async function runLoginSteps(win, rec, mode) {
    if (win.destroyed) return;
    const wc = win.webContents;
    const nav = (code) => wc.emit('did-navigate', {}, LOGIN_URL, code, '');
    if (mode === 'hold') return;
    if (mode === 'cancel') { win.close(); return; }
    if (mode === 'wander') { rec.wanderPrevented = !fireNav(wc, 'will-navigate', 'https://evil.example/phish'); return; }
    // 第1d回 A-11 の点検: 最初に着いた Access のホスト（natsu-test）に窓を留める。そこからほかのチームの Access へ転送されたら止める。
    // 止めなければ（留めていない）窓を利用者が閉じた形にする（場面が待ち続けない。答えは cancel になり、試験が赤になる）
    if (mode === 'other-team') {
      rec.accessFormAllowed = fireNav(wc, 'will-navigate', 'https://natsu-test.cloudflareaccess.com/cdn-cgi/access/login/natsu');
      rec.otherTeamPrevented = !fireNav(wc, 'will-redirect', 'https://other-team.cloudflareaccess.com/cdn-cgi/access/login/natsu');
      if (!rec.otherTeamPrevented && !win.destroyed) win.close();
      return;
    }
    if (mode === 'failload') { wc.emit('did-fail-load', {}, -130, 'ERR_PROXY_CONNECTION_FAILED', LOGIN_URL, true); return; }
    if (mode === 'denied403') { nav(403); return; }
    if (mode === 'notready') { nav(503); return; }
    if (mode === 'nocookie') { nav(200); return; }
    // ok・denied: Cloudflare のログインの画面へのフォームの送りと、/auth/done への転送（どちらも守りが通すはず）
    rec.accessFormAllowed = fireNav(wc, 'will-navigate', 'https://natsu-test.cloudflareaccess.com/cdn-cgi/access/login/natsu');
    rec.redirectAllowed = fireNav(wc, 'will-redirect', LOGIN_URL);
    const ses = wc.session;
    const mail = mode === 'denied' ? require('./relay-run').mail('kaigi', 'other.example') : loginMail();
    await ses.cookies.set(await relayLocal.cookieFor(mail, { ttlSec: SEED_TTL_SEC }));
    // しまってはいけない cookie（Access の CSRF 用・親のドメイン・ほかのホスト）
    await ses.cookies.set({ url: RELAY_BASE, name: 'CF_AppSession', value: 'app-session-cookie', secure: true, httpOnly: true, sameSite: 'no_restriction' });
    await ses.cookies.set({ url: `https://${RELAY_HOST.split('.').slice(1).join('.')}/`, domain: RELAY_HOST.split('.').slice(1).join('.'), name: 'CF_Authorization', value: 'parent-domain-cookie', secure: true, sameSite: 'no_restriction' });
    await ses.cookies.set({ url: 'https://other.example/', name: 'CF_Authorization', value: 'other-host-cookie', secure: true, sameSite: 'no_restriction' });
    if (!win.destroyed) nav(200);
  }
  function makeLoginWin(win) {
    const o = win.opts;
    const rec = { webPreferences: { ...(o.webPreferences || {}) }, modal: o.modal, parent: o.parent && o.parent === wins[1] ? 'main' : (o.parent ? 'other' : 'none'),
      width: o.width, height: o.height, title: o.title, show: o.show, openHandler: null, accessFormAllowed: null, redirectAllowed: null,
      wanderPrevented: null, otherTeamPrevented: null, shown: false, focused: 0, closed: false, inactive: 0 };
    loginRecs.push(rec);
    loginWinsList.push(win);
    win.destroyed = false;
    win.isDestroyed = () => win.destroyed;
    win.show = () => {
      rec.shown = true;
      // 0.13.2 LN-4: 待っていた自動の窓に show() が来た（押して開いた窓になった）ら、そのとき loginMode で進める
      if (rec.waiting) { rec.waiting = false; const mode = loginMode; setTimeout(() => { runLoginSteps(win, rec, mode).catch((e) => { rec.error = String((e && e.message) || e); }); }, 0); }
    };
    win.showInactive = () => { rec.inactive += 1; };   // 0.13.2 LN-4: 自動で開いた窓（フォーカスを取らずに出す）
    win.focus = () => { rec.focused += 1; };
    win.close = () => { if (win.destroyed) return; win.destroyed = true; rec.closed = true; setImmediate(() => win.emit('closed')); };
    win.loadURL = (url) => {
      rec.url = String(url);
      const mode = loginMode;
      setTimeout(() => { runLogin(win, rec, mode).catch((e) => { rec.error = String((e && e.message) || e); }); }, 0);
      return Promise.resolve();
    };
  }
  let maximizeCalls = 0;
  class Win {
    constructor(opts) {
      makeEmitter(this);
      this.opts = opts || {};
      this.pos = [0, 0];
      this.normal = null;      // 場面が入れる getNormalBounds の値（無ければ作ったときの値）
      this.bounds = null;      // 場面が入れる getBounds の値（無ければ今までの固定の値）
      this.maximized = false;
      this.minimized = false;
      this.zoom = 1;
      // 受け口つきの webContents（on／once／emit）。読み込み中の once('did-finish-load') は今までどおり読み終えたときに呼ぶ
      const wc = makeEmitter({
        send: (ch, p) => {
          if (wins.indexOf(this) === 0 && (ch === 'overlay:start' || ch === 'overlay:segment-ms')) { overlaySent.push(p); order.push(ch); }
          if (wins.indexOf(this) === 0 && ch === 'overlay:form') overlayForms.push(p);
          if (wins.indexOf(this) === 0 && ch === 'overlay:phase') panelCalls.push(`phase:${p && p.phase}`);
          if (wins.indexOf(this) === 0 && ch === 'overlay:hover') hoverSent.push(p);
          if (wins.indexOf(this) === 1 && ch === 'meeting:update') watchStt(p);
          if (wins.indexOf(this) >= 2 && this.nudge) this.nudge.sent.push([ch, p]);   // 0.9.3 M-3: パネルの窓へ送ったもの
          if (wins.indexOf(this) === 1) mainSentAll.push([ch, p]);
          if (wins.indexOf(this) === 1 && ch === 'page:pending') pendingSeen.push({ ...p, queueItems: queueItemCounts() });   // 0.13.2 LN-2（LR10）
          if (wins.indexOf(this) === 1) mainSent.push(ch); if (loading) { lost.push([ch, p]); return; } sent.push([ch, p]); watch(ch, p); },
        isLoading: () => loading,
        setWindowOpenHandler(f) { wc.openHandler = f; }, executeJavaScript: (code) => overlayExec(this, code),
        setZoomFactor: (z) => { zooms.push(z); this.zoom = z; },
        // 第2a1回 M-2b: DB の口を渡した窓と channel（口はこの台では誰も使わない）
        postMessage: (ch) => { portsSent.push({ win: wins.indexOf(this) === 0 ? 'overlay' : 'main', channel: ch }); },
        getZoomFactor: () => this.zoom,
      });
      // 第1d回 A-11: webContents の session（ログインの窓はその partition の偽の session。ほかは既定の session）
      const part = this.opts.webPreferences && typeof this.opts.webPreferences.partition === 'string' ? this.opts.webPreferences.partition : '';
      wc.session = part ? fromPartition(part) : defaultSes;
      const emitterOnce = wc.once;
      wc.once = (ev, cb) => { if (ev === 'did-finish-load' && loading) { loadWaiters.push(cb); return wc; } return emitterOnce(ev, cb); };
      this.webContents = withFallback(wc);
    }
    isDestroyed() { return false; }
    // 第1d回 A-8: 本体の窓（wins[1]）だけ --main-hidden で隠れ、--main-minimized で最小化した形で始まる。show・focus・restore は順に覚える
    isVisible() { return !(this.isMain() && (mainHidden || this.opts.show === false) && !this.shown); }   // 0.22.3 SU-C: 隠して作った窓は出すまで見えない
    isFocused() { return !(this.isMain() && mainUnfocused && !this.focused); }
    isMinimized() { return this.minimized || (this.isMain() && mainMinimized && !this.restored); }
    isMain() { return wins.indexOf(this) === 1; }
    show() { this.rec('show'); if (this.isMain()) { this.shown = true; mainWinCalls.push('show'); } else if (this.isOverlay()) panelCalls.push('show'); }
    // 0.9.0 O-4: 録音バーの窓の出し隠しを順に覚える（本体の窓は今までどおり何もしない）
    showInactive() { this.rec('showInactive'); if (this.isOverlay()) panelCalls.push('showInactive'); }
    hide() { this.rec('hide'); if (this.isOverlay()) panelCalls.push('hide'); }
    focus() { this.rec('focus'); if (this.isMain()) { this.focused = true; mainWinCalls.push('focus'); } }
    // 0.9.3 M-3: 3つ目からの窓（パネル）の呼び出しを順に覚える（ログインの窓は数えない）
    rec(name, arg) { if (this.nudge) this.nudge.calls.push(arg === undefined ? name : [name, arg]); }
    setContentProtection(on) { this.rec('setContentProtection', on); if (this.isMain()) mainProtect.push(on); }   // 本体の窓は「聞くこと」の欄（計画 2026-12-25-type-asks）
    setAlwaysOnTop(on, level) { this.rec('setAlwaysOnTop', [on, level || '']); }
    isVisibleNudge() { return Boolean(this.nudgeVisible); }
    restore() { if (this.isMain()) { this.restored = true; mainWinCalls.push('restore'); } }
    isMaximized() { return this.maximized; }
    maximize() { maximizeCalls += 1; this.maximized = true; if (this.isMain()) { this.shown = true; mainWinCalls.push('maximize'); } }   // 0.22.3 SU-C: 本物も隠れた窓を出す
    // 0.9.0 O-2: 録音バーの窓（wins[0]）だけ、作ったときの大きさと setBounds の大きさを返す（本体の窓は今までどおり）
    getSize() { return this.isOverlay() ? this.panelSize() : [316, 72]; }
    setPosition(x, y) { this.pos = [x, y]; }
    getPosition() { return this.pos.slice(); }
    getBounds() {
      if (this.bounds) return { ...this.bounds };
      if (this.isOverlay()) { const [width, height] = this.panelSize(); return { x: this.pos[0], y: this.pos[1], width, height }; }
      return { x: 0, y: 0, width: 316, height: 72 };
    }
    isOverlay() { return wins.indexOf(this) === 0; }
    panelSize() { return this.size ? this.size.slice() : [this.opts.width || 316, this.opts.height || 72]; }
    setBounds(b) {
      if (this.nudge) { this.rec('setBounds', { x: b.x, y: b.y, width: b.width, height: b.height }); this.nb = { ...b }; }
      if (!this.isOverlay()) return;
      overlayBounds.push({ x: b.x, y: b.y, width: b.width, height: b.height });
      this.pos = [b.x, b.y];
      this.size = [b.width, b.height];
    }
    getNormalBounds() {
      if (this.normal) return { ...this.normal };
      const o = this.opts;
      return { x: Number.isFinite(o.x) ? o.x : 0, y: Number.isFinite(o.y) ? o.y : 0, width: o.width || 800, height: o.height || 600 };
    }
  }
  for (const m of ['setVisibleOnAllWorkspaces', 'loadFile',
    'setIgnoreMouseEvents', 'setSkipTaskbar', 'close',
    'destroy', 'setMenuBarVisibility', 'removeMenu', 'moveTop', 'setBackgroundColor', 'setTitle', 'setIcon']) {
    Win.prototype[m] = function () {};
  }
  // 作った窓を順に覚え、app の browser-window-created を出す（main が窓ごとに受け口を付ける所を確かめる）
  class TrackedWin extends Win {
    constructor(...a) {
      super(...a);
      wins.push(this);
      if (this.opts.webPreferences && this.opts.webPreferences.partition === ACCESS_PARTITION) makeLoginWin(this);
      else if (wins.length >= 3) { this.nudge = { opts: JSON.parse(JSON.stringify(this.opts)), calls: [], sent: [] }; nudgeWins.push(this); }   // 0.9.3 M-3
      appEvents.emit('browser-window-created', {}, this);
      // 第1d回 A-11: security.install の守りを付ける。0.22.0 AUDIT A2-2: そのときに守りの受け口があったかを覚える（out.winGuards）
      this.guarded = appEvents.emit('web-contents-created', {}, this.webContents);
    }
  }
  let readyResolve;
  const ready = new Promise((r) => { readyResolve = r; });
  let ipcReady;
  const ipcReadyP = new Promise((r) => { ipcReady = r; });
  // 省電力の抑止（取り込み中は眠らせない: 第0b回 Task 14）と、［取り込み先を開く］の記録
  const power = [];
  let powerId = 0;
  const opened = [];
  const revealed = [];
  const external = [];   // 0.9.2 I-1: shell.openExternal に渡した住所
  const powerMonitor = withFallback(makeEmitter());
  // トレイ（第1c回 A-4: displayBalloon の文を残す。ほかの呼び出しは今までどおり受け流す）
  const balloons = [];
  // 0.15.1 ND-1（点検の軽い指摘 M4）: 偽の nativeImage。読んだファイルの名前を持つ像を返し、トレイの setImage でその名前を覚える
  const fakeImage = (file) => { const img = { trayFile: path.basename(String(file)), isEmpty: () => false, resize: () => img }; return img; };
  class FakeTray {
    constructor(img) {
      trayCount += 1;   // 0.22.2 Task L
      trayIcon = img && img.trayFile ? img.trayFile : '';
      return withFallback(makeEmitter({
        setImage: (i) => { trayIcon = i && i.trayFile ? i.trayFile : ''; },
        displayBalloon: (o) => { balloons.push(String((o && o.content) || '')); },
        // 0.9.0 O-4: 今のトレイの項目（Menu.buildFromTemplate の偽物が項目をそのまま持つ）
        setContextMenu: (menu) => { trayItems = menu && Array.isArray(menu.items) ? menu.items : []; },
        setToolTip: (t) => { trayTip = String(t); },   // 0.15.1 ND-2: 今のトレイのツールチップ
      }));
    }
  }
  // 偽の safeStorage（secrets.test.js の偽物と同じ形。暗号の代わりに印を付けた hex）。復号の回数は out.decrypts に残す
  // （同意が ask・［PC の中だけ］では鍵を復号しない。Linux・macOS では復号でキーリングの確かめが出ることがある）
  let decrypts = 0;
  let decryptBlocked = accessLoginFlag === 'unreadable';   // 第1d回 A-11（F26）: ctx.access.allowDecrypt() まで復号できない
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => !noStore,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptStringAsync: async (str) => fakeEnc(str),
    decryptStringAsync: async (b) => {
      decrypts += 1;
      if (keyUnreadable || decryptBlocked) throw Object.assign(new Error('safeStorage: 一時的に使えない（試験）'), { code: 'ERR_TEST_UNAVAILABLE' });
      return { result: Buffer.from(String(b).slice(5), 'hex').toString('utf8'), shouldReEncrypt: false };
    },
  };
  // 外の宛先の書き換え: Anthropic へ届くかの確かめだけを偽の送り先へ（ほかは書き換えず、127.0.0.1 でなければ fake-net が死ぬ）。
  // 偽の claude を置く場面（--claude）だけ。--stt だけの場面（第1c回 A-4）で書き換えると、要約が Claude Code の道へ行き、
  // PATH の上の claude を探してしまう（起こすのは mainrun の spawn が止めるが、返事の来ない子を待って場面が時間切れになる）
  // 0.7.0 U-1: OpenAI（固定の送り先）への要求は、偽の送り先（--stt）か、場面が setOpenAiBase で決めた 127.0.0.1 の口へ書き換える。
  // 書き換える前の宛先のホストは out.netHosts に残す（前の版の「そのほか」の URL へ直に送っていないことを見る）
  let openAiBase = fakeStt ? fakeStt.base : '';
  // 第1d回 A-3: main の時計（Date.now）を場面が進める分（ctx.advanceClock）。中継の試しの時計も同じだけ進める
  const realDateNow = Date.now;
  let clockOffset = 0;
  const advanceClock = (ms) => {
    clockOffset += ms;
    Date.now = () => realDateNow() + clockOffset;
    if (relayLocal) relayLocal.clock.advance(ms);
  };
  // 0.9.4 CI-1: --real-now=<ミリ秒> … 本当の時刻をその時刻とみなす（main と中継の試しの時計をその分だけずらす。日付の変わり目の近くで走らせた形を試す）
  const realNowFlag = Number(flagVal('--real-now'));
  if (Number.isFinite(realNowFlag) && realNowFlag > 0) advanceClock(realNowFlag - realDateNow());
  // 0.9.4 CI-1: 時計を進める場面（json-scenes の noonJst: true）は、時計の始まりをその日の日本時間の正午にする（11 分・1 日を進めても日付の変わり目の近くに来ない）
  if (scene && scene.noonJst === true) {
    const jst = new Date(Date.now() + 9 * 3600 * 1000);
    advanceClock(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate(), 3, 0, 0) - Date.now());
  }
  let netUp = !offline;   // 偽の net.isOnline() の答え（場面の ctx.setOnline で変えられる）
  const netHosts = [];
  const rewrite = (u) => {
    const s = String(u);
    try { netHosts.push(new URL(s).host); } catch (_) { netHosts.push(''); }
    if (tidyFake && s === `${RELAY_BASE}/v1/text/tidy`) return `${tidyFake.base}/v1/text/tidy`;   // 0.14.0 DQ-3: 偽の整えの口（relayPaths に数えない）
    if (relayLocal && s.startsWith(`${RELAY_BASE}/`)) { relayPaths.push(s.slice(RELAY_BASE.length)); order.push(`relay ${s.slice(RELAY_BASE.length)}`); return relayTarget + s.slice(RELAY_BASE.length); }
    if (openAiBase && s.startsWith(`${OPENAI_BASE}/`)) return `${openAiBase}${s.slice(OPENAI_BASE.length)}`;
    const anth = fakeStt || (relayLocal && relayLocal.stt) || claudeReach;   // 第1d回 A-3: --relay の場面は中継の後ろの偽の OpenAI の /anthropic
    if (anth && codexMode && s.startsWith('https://chatgpt.com/')) return anth.url('/anthropic');   // 0.22.0 CX-1: Codex へ届くかの確かめ
    return anth && claudeMode && s.startsWith('https://api.anthropic.com/') ? anth.url('/anthropic') : u;
  };
  // --stt=cert: OpenAI への要求は、証明書が差し替えられたときの失敗で死ぬ（会社の通信の検査。RF26）。
  // --relay-cert（第1d回 A-3・RF36）: 中継（RELAY_BASE）への要求が同じ失敗で死ぬ
  const certFor = sttMode === 'cert' ? `${OPENAI_BASE}/` : (relayCert ? `${RELAY_BASE}/` : '');
  const before = certFor ? (_n, o) => (o && String(o.url).startsWith(certFor) ? { error: 'net::ERR_CERT_AUTHORITY_INVALID' } : null) : null;
  // 偽の screen（第1b回 Task A-2）。並びは場面の displays（既定は 1920×1080 が1つ。作業領域は下のタスクバーを除いた 1920×1040）
  const displays = (scene && scene.displays) || displaysFlag || [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  const inRect = (p, r) => p && p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
  const screen = {
    getAllDisplays: () => displays.map((d) => JSON.parse(JSON.stringify(d))),
    getPrimaryDisplay: () => JSON.parse(JSON.stringify(displays[0])),
    getDisplayNearestPoint: (p) => JSON.parse(JSON.stringify(displays.find((d) => inRect(p, d.bounds)) || displays[0])),
    getCursorScreenPoint: () => ({ ...cursorAt }),
  };
  // 第2a1回 M-4: 偽の dialog.showMessageBox（移行の窓 D0）。出した窓の { message, detail, buttons, defaultId, cancelId } を dialogs に順に残し、
  // 場面の dialog が 'quit' なら 2 番目（［今は移さずに終える］）、'hold' なら ctx.answerDialog(i) まで答えず、それ以外（無い）なら
  // 1 番目（［移す］）を押す（JSON のページを置く今の場面は、そのまま移されてから動く）。ほかの dialog の関数は今どおり何でも返す
  const dialogs = [];
  const heldDialogs = [];
  let dialogAnswer = null;   // ハラスメントチェック: 手順 ["dialog-answer", n]
  const syncDialogs = [];
  const dialog = withFallback({
    showMessageBox: (...a) => {
      const o = a.find((x) => x && typeof x === 'object' && Array.isArray(x.buttons)) || a[a.length - 1] || {};
      dialogs.push({ message: String(o.message || ''), detail: String(o.detail || ''), buttons: Array.isArray(o.buttons) ? o.buttons.slice() : [], defaultId: o.defaultId, cancelId: o.cancelId });
      const pick = scene ? scene.dialog : undefined;
      if (dialogAnswer === 'hold') return new Promise((resolve) => { heldDialogs.push(resolve); });
      if (dialogAnswer !== null) return Promise.resolve({ response: dialogAnswer, checkboxChecked: false });
      if (pick === 'hold') return new Promise((resolve) => { heldDialogs.push(resolve); });
      return Promise.resolve({ response: pick === 'quit' ? 1 : 0, checkboxChecked: false });
    },
    showMessageBoxSync: (...a) => {
      const o = a.find((x) => x && typeof x === 'object' && Array.isArray(x.buttons)) || {};
      syncDialogs.push({ message: String(o.message || ''), detail: String(o.detail || ''), buttons: Array.isArray(o.buttons) ? o.buttons.slice() : [] });
      return scene && Number.isInteger(scene.closeAnswer) ? scene.closeAnswer : 1;
    },
  });
  const answerDialog = (i) => { const r = heldDialogs.shift(); if (r) r({ response: i, checkboxChecked: false }); return Boolean(r); };
  // app.quit() の呼ばれた回数（第2a1回 M-4）。場面の quitEmits なら本物と同じく before-quit を出す（main は DB を閉じてから app.quit() をもう一度呼ぶ）
  let quitCalls = 0;
  // 0.22.2 Task L: 鍵（requestSingleInstanceLock）と whenReady を求めた回数・app.exit の番号・作ったトレイの数
  let lockCalls = 0;
  let whenReadyCalls = 0;
  const exitCalls = [];
  let trayCount = 0;
  // 第1d回 A-9: 再起動（relaunch）の回数と、そのときの DB の客の状態（閉じてから再起動したか）。取り込み（updater.apply）の回数
  let relaunches = 0;
  const relaunchDb = [];
  let updateChecks = 0;   // 0.22.3 SU-F: 偽の更新の確かめの回数
  let updateNext = '';     // 0.22.3 SU-F: 次からの確かめの版（fail は失敗）
  let peekNext = '';       // 0.22.6 UN-A: 次からの軽い確かめの答え（fail は失敗・same は新しい版なし・空は偽の確かめと同じ版）
  let updatePeeks = 0;
  const relaunchOpts = [];   // 0.22.3 SU-C: app.relaunch に渡したもの
  let applyCalls = 0;
  const applyArgs = [];   // 0.22.0 AUDIT A2-3: 偽の取り込みが受けた { url, sha256 }
  let releaseClose = null;   // --restart-during=closing: 止めている main の db.close を始める
  const restartApp = (restartDuring || updateScene) ? {
    relaunch(o) { relaunches += 1; relaunchOpts.push(o === undefined ? null : o); relaunchDb.push(dbClient ? dbClient.state() : 'none'); },
    getAppPath() { const d = path.join(tmp, 'アプリ𠮷'); fs.mkdirSync(d, { recursive: true }); return d; },
  } : {};
  // 0.9.3 M-3: 偽の nativeTheme（--dark で暗い。場面の ["theme", dark] で変えて updated を出す）
  const nativeTheme = makeEmitter({ shouldUseDarkColors: darkFlag, themeSource: 'system' });
  // 第1d2回 M-1: 偽のクリップボード。書いた文字を順に覚える（音声入力の文字を貼り付けに回したか。out.pastes）
  const clipWrites = [];
  const pasterLines = [];   // 0.15.1 ND-2: 常駐の PowerShell の偽の口へ送った行（--paster-log）
  let clipText = '';
  let clipHtml = '';   // 0.22.0 AUDIT AU-8: write（ClipboardItem の並び）で置いた HTML。read が ClipboardItem の形で返す（readClipRows で読める）
  class FakeClipboardItem {
    constructor(data) { this.data = { ...data }; this.types = Object.keys(this.data); }
    async getType(type) { if (!(type in this.data)) throw new Error(`no ${type}`); return { text: async () => String(this.data[type]) }; }
  }
  const clipboard = withFallback({ writeText: (t) => { clipText = String(t); clipHtml = ''; clipWrites.push(clipText); }, readText: () => clipText,
    write: async (items) => {
      const d = (Array.isArray(items) && items[0] && items[0].data) || {};
      clipText = String(d['text/plain'] ?? ''); clipHtml = String(d['text/html'] ?? ''); clipWrites.push(clipText);
    },
    read: async () => [new FakeClipboardItem(clipHtml ? { 'text/plain': clipText, 'text/html': clipHtml } : { 'text/plain': clipText })] });
  const setPaths = {};   // --hc-trial: main が替えた置き場
  const electron = withFallback({
    screen,
    dialog,
    clipboard,
    ClipboardItem: FakeClipboardItem,
    app: withFallback(Object.assign(appEvents, {
      getPath: (name) => (name === 'appData' ? appDataDir : hcTrialFlag && !setPaths.userData ? path.join(tmp, 'before-set-path') : userData),
      setPath: (name, p) => { setPaths[name] = p; },   // 0.10.0 C-2: appData
      whenReady: () => { whenReadyCalls += 1; return ready; }, requestSingleInstanceLock: () => { lockCalls += 1; return true; },   // 0.22.2 Task L: 数える
      exit(code) { exitCalls.push(code); },   // 0.22.2 Task L: 番号を覚える（終わらない。第1d回 A-9 の再起動の場面も同じ）
      getVersion: () => require(path.join(ROOT, 'package.json')).version, isPackaged: packagedFlag,   // 0.10.0 LN-3: --packaged
      isDefaultProtocolClient: (...a) => { protocolCalls.push(['isDefaultProtocolClient', ...a]); return protocolDefaultFlag; },
      setAsDefaultProtocolClient: (...a) => { protocolCalls.push(['setAsDefaultProtocolClient', ...a]); return true; },
      quit() { quitCalls += 1; if (scene && scene.quitEmits) appEvents.emit('before-quit', { preventDefault() {} }); },
      setLoginItemSettings(o) {
        loginCalls.push(JSON.parse(JSON.stringify(o)));
        if (loginItemFlag === 'refuse') return;
        loginItem = o.openAtLogin ? { name: 'local.natsu.app', scope: 'user', path: o.path || process.execPath, args: o.args || [], enabled: o.enabled !== false } : null;
      },
      getLoginItemSettings: (o = {}) => ({ openAtLogin: Boolean(loginItem && JSON.stringify(loginItem.args) === JSON.stringify(o.args || [])), launchItems: loginItem ? [{ ...loginItem }] : [] }),
      setAppUserModelId() {}, getName: () => 'natsu',
      ...(mcpScene ? { getAppPath: () => ROOT } : {}),   // 0.10.0 C-2: MCP の場面だけ（src/mcp/server.js の場所）
      ...restartApp,
    })),
    BrowserWindow: TrackedWin,
    session: withFallback({ defaultSession: defaultSes, fromPartition }),   // 第1d回 A-11
    powerMonitor,
    // engine:status を付けたら（setupIpc）、その同じ手番が済んだ直後のマイクロタスクで ipcReady を解く（第2a1回 M-2b。起動は復旧の
    // DB の書き込みを待ってから setupIpc に来るので、ready からマイクロタスクを数えるだけでは届かない）
    ipcMain: { handle: (ch, f) => { handlers[ch] = f; if (ch === 'engine:status') queueMicrotask(ipcReady); }, on: (ch, f) => { listeners[ch] = f; }, removeHandler() {} },
    // 0.9.0 U-1: 登録している鍵を覚え（isRegistered が答える）、Escape の付け外しを out.escape に順に残す（--focus-main-during-dictation）
    globalShortcut: {
      register: (acc, cb) => { registerLog.push(acc); if (refuseKeys.includes(acc)) return false; shortcuts[acc] = cb; registered.add(acc); if (acc === 'Escape') escapeLog.push('register'); return true; },
      unregister: (acc) => { if (registered.delete(acc) && acc === 'Escape') escapeLog.push('unregister'); },
      unregisterAll: () => { if (registered.has('Escape')) escapeLog.push('unregister'); registered.clear(); },
      isRegistered: (acc) => registered.has(acc),
    },
    nativeTheme,
    // 取り込みの通信は Electron の net.request（第0b回 RF2）。テストでは同じ振る舞いの偽物（127.0.0.1 の偽のサーバーへ）
    net: { request: require('./fake-net').makeFakeRequest({ before, rewrite }), isOnline: () => netUp },
    Tray: FakeTray,
    nativeImage: withFallback({ createFromPath: fakeImage }),
    // 0.9.0 O-4: トレイの項目を読めるように。0.14.0 EB-3: アプリのメニューを替えた呼び出しを、その時の窓の数と一緒に覚える（場面の appMenu）
    Menu: { buildFromTemplate: (items) => ({ items }), setApplicationMenu: (m) => { appMenuCalls.push({ menu: m === null ? null : 'menu', wins: wins.length }); } },
    safeStorage,
    powerSaveBlocker: { start: (type) => { powerId += 1; power.push(['start', type, powerId]); return powerId; }, stop: (id) => { power.push(['stop', id]); }, isStarted: () => false },
    shell: withFallback({ openPath: (p) => { opened.push(p); return Promise.resolve(flags.includes('--open-fail') ? 'fail' : ''); }, showItemInFolder: (p) => { revealed.push(p); }, openExternal: (u) => { external.push(String(u)); return Promise.resolve(); } }),
    // 第2a1回 M-2b: 議事録の DB のプロセス（worker_threads の中の本物の server.js）と口
    utilityProcess: { fork: utilFork },
    MessageChannelMain: FakeChannel,
    Notification: FakeNotification,
  });
  // エンジンの spawn だけを本物にする（.js なら node で起動）。それ以外（貼り付け用の PowerShell など）は起動しない
  const realSpawn = cp.spawn;
  const spawns = [];   // エンジンの起動（実行ファイル・引数・作業フォルダ）
  const fakeKids = [];   // エンジンを持たない場面で返した偽の子（{ cmd, kills }。第2a1回 M-1: 終了でエンジンを止めたかを見る）
  // 第1b回の続き Lane F-c・F-d: scene.claude の場面で main が起こす powershell.exe -EncodedCommand（見える窓を開く隠した PowerShell）は本当には起こさず、
  // launches に { cmd, args, exe（環境の NATSU_CLAUDE_EXE）, shell, windowsHide, ansiKeys（課金の変数の名前） } で覚え、
  // launchPlan の先頭の終わりの番号（無ければ 0）で 20ms 後に閉じる偽の子を返す（act が launchPlan に積む）
  // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 4）: launchPlan の先頭が 'hold' なら閉じずに持ち、act が closeLaunch(code) で閉じる（窓が開いている間を見る）
  const launches = [];
  const launchPlan = [];
  const heldLaunches = [];
  const closeLaunch = (code = 0) => { const p = heldLaunches.shift(); if (p) p.emit('close', code); return Boolean(p); };
  let crashed = false;  // --crash・--crash-ok: 最初の起動だけ 0xC0000135 で落とした
  const tasklistCalls = [];   // 0.10.0 C-2: --tasklist で答えた tasklist.exe の呼び出し
  const childProcess = {
    ...cp,
    spawn(cmd, args, opts) {
      // 0.14.0 EK-6 直し（R193）: Windows の貼り付けの常駐 PowerShell（-Command の中身が mainlib.pasterScript）は本当には起こさず、stdin が
      // 書けない偽の子を返す（常駐が起動中・居ないときの形）。前は下の偽の子（stdin が null）で、main の simulatePaste の p.stdin.writable が
      // 投げ、貼り付けの真似（SendKeys の execFile）まで行かなかった（Windows の CI だけ pasteSims が 0）
      if (/(^|[\\/])powershell\.exe$/i.test(String(cmd)) && Array.isArray(args) && String(args[args.length - 1]).includes('KoeFg')) {
        const EventEmitter = require('events');
        const p = new EventEmitter();
        p.stdin = { writable: false, write() { return false; }, end() {} }; p.stdout = new EventEmitter(); p.stderr = null; p.kill = () => {};
        // 0.15.1 ND-2: --paster-log なら書ける口にして、送った行を残す（答えは返さない: copy は読み返しが合わず Electron でも書く）
        if (pasterLog) p.stdin = { writable: true, write(line) { pasterLines.push(String(line)); return true; }, end() {} };
        pasterSpawns.push(String(args[args.length - 1]));   // 0.22.3 Task Q
        pasterLast = p;
        let ended = false;
        const end = () => { if (ended) return; ended = true; p.stdin.writable = false; setImmediate(() => p.emit('exit', 0)); };
        // 0.22.3 Task D3・Q: --paster-answers（頭の注釈）。cpu・qos・qos-prep の命令に番号を付けて答える（標準出力へ1行）
        if (pasterAnswers) {
          const take = (kind, dflt) => { const i = pasterAnswers.findIndex((a) => a.startsWith(`${kind}:`)); return i < 0 ? dflt : pasterAnswers.splice(i, 1)[0].slice(kind.length + 1); };
          const say = (text) => setImmediate(() => { if (!ended) p.stdout.emit('data', Buffer.from(`${text}\r\n`)); });
          p.stdin = { writable: true, end,
            write(line) {
              if (ended) return false;
              pasterLines.push(String(line));
              const m = /^cpu (\d+) (\d+)/.exec(String(line));
              const q = /^qos (\d+) (\d+) (\S+)/.exec(String(line));
              const pr = /^qos-prep (\d+)/.exec(String(line));
              if (m) {
                const v = take('cpu', 'none');
                if (v !== 'none') say(`cpu ${v === 'other' ? Number(m[1]) + 1000 : m[1]} ${v === 'other' ? 5 : v}`);
              } else if (q) {
                const v = take('qos', 'none');
                if (v === 'die') end();
                else if (v === 'hold') pasterHeld.push({ id: Number(q[1]), p, say });
                else if (v !== 'none') say(`qos ${v === 'other' ? Number(q[1]) + 1000 : q[1]} ${v === 'other' ? 'ok' : v}`);
              } else if (pr) {
                const v = take('prep', 'ready');
                if (v !== 'none') say(`qos ${pr[1]} ${v}`);
              }
              return true;
            } };
        }
        if (pasterQuickExit) setTimeout(end, 10);   // 0.22.3 Task Q: --paster-quick-exit
        p.kill = () => end();
        return p;
      }
      // 0.9.3 M-2: 会議の検出の見張り（本当には起こさない。場面が stdout に行を書く）
      if ((micSteps || quietMic) && /(^|[\\/])powershell\.exe$/i.test(String(cmd)) && Array.isArray(args) && String(args[args.length - 1]).includes('CapabilityAccessManager')) {
        const EventEmitter = require('events');
        const p = new EventEmitter();
        p.stdin = null; p.stdout = new EventEmitter(); p.stderr = null;
        p.kill = () => { micKills += 1; setTimeout(() => p.emit('exit', null, 'SIGTERM'), 1); };
        micSpawns.push({ cmd: String(cmd), args: args.slice(), opts: { windowsHide: Boolean(opts && opts.windowsHide) } });
        micKids.push(p);
        return p;
      }
      if (scene && scene.claude && cmd === FAKE_CLAUDE) {
        // 偽の claude を使う場面（scene.claude。設定の［Claude Code を確かめる］）: 偽の claude を node で起こす
        const k = realSpawn(process.execPath, [FAKE_CLAUDE, ...args], { ...opts, env: fakeClaudeEnv(opts && opts.env) });
        kids.push(k);
        return k;
      }
      // 窓を開く PowerShell だけ（-EncodedCommand）。Windows で起動のときに起こす貼り付けの常駐 PowerShell（-Command）は今までどおり下の偽の子
      if (scene && (scene.claude || scene.codex) && /(^|[\\/])powershell\.exe$/i.test(String(cmd)) && Array.isArray(args) && args.includes('-EncodedCommand')) {
        const env = (opts && opts.env) || {};
        launches.push({ cmd, args, exe: env.NATSU_CLAUDE_EXE || '', shell: opts && opts.shell, windowsHide: opts && opts.windowsHide,
          billingKeys: Object.keys(env).filter((k) => /^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_)/i.test(k)),
          // 0.22.0 CX-1: Codex の窓（NATSU_CODEX_EXE）と、子に渡った API キーの変数の名前
          ...(scene.codex ? { codexExe: env.NATSU_CODEX_EXE || '', openaiKeys: Object.keys(env).filter((k) => /^(OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|OPENAI_BASE_URL)$/i.test(k)) } : {}),
          // 0.22.1（計画 docs/plans/2026-12-12-0.22.1.md の決めたこと 1・8）: 入れる窓の PowerShell 7 の場所（NATSU_PWSH_EXE）と、台本の問いを出さない印（CODEX_NON_INTERACTIVE）
          pwshExe: env.NATSU_PWSH_EXE || '', nonInteractive: env.CODEX_NON_INTERACTIVE || '', kills: 0 });
        const rec = launches[launches.length - 1];
        const EventEmitter = require('events');
        const p = new EventEmitter();
        p.pid = 4242; p.stdin = { on: () => {}, end: () => {} }; p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => { rec.kills += 1; };
        const code = launchPlan.length ? launchPlan.shift() : 0;
        if (code === 'hold') heldLaunches.push(p);
        else setTimeout(() => p.emit('close', code), 20);
        return p;
      }
      if (scene && scene.claude && cmd === path.join(userData, 'bin', 'claude.exe')) {
        // 見える窓の場面の claude.exe（中身は空のファイル。findClaude と窓の組み立てが claude.exe を求める）: 偽の claude を node で起こす
        const k = realSpawn(process.execPath, [FAKE_CLAUDE, ...args], { ...opts, env: fakeClaudeEnv(opts && opts.env) });
        kids.push(k);
        return k;
      }
      if (scene && scene.codex && cmd === path.join(userData, 'bin', 'codex.exe')) {
        // 0.22.0 CX-1: 見える窓の場面の codex.exe（中身は空のファイル）: 偽の codex を node で起こす
        const k = realSpawn(process.execPath, [FAKE_CODEX, ...args], { ...opts, env: fakeClaudeEnv(opts && opts.env) });
        kids.push(k);
        return k;
      }
      if (scene && scene.claude && cmd === path.join(userData, 'claude-noexec.exe')) {
        // 場所のファイルはあるが起こせない（実行できない中身）。本当に起こそうとして 'error' を受ける
        const k = realSpawn(cmd, args, opts);
        kids.push(k);
        return k;
      }
      if (scene && !scene.engine && !(claudeMode && cmd === FAKE_CLAUDE) && !(scene.codex && cmd === FAKE_CODEX)) {   // 0.10.0 LS-2: --claude の偽の claude は下で起こす
        // エンジンを持たない場面: 手のパスが設定にあっても起こさない（偽の子を返す）。起こそうとした実行ファイルと止めた回数を fakeKids に残す
        const EventEmitter = require('events');
        const p = new EventEmitter();
        const rec = { cmd: String(cmd), kills: 0 };
        fakeKids.push(rec);
        p.stdin = null; p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => { rec.kills += 1; };
        return p;
      }
      if (crashMode && !crashed && managedExe && cmd === managedExe) {
        // 照らし終えた後で、ウイルス対策が DLL を消した（--crash）。起動した exe は DLL が見つからず 0xC0000135 で落ちる
        crashed = true;
        spawns.push({ cmd, args, cwd: (opts && opts.cwd) || '', crash: true });
        if (crashMode === 'broken') fs.rmSync(path.join(managedRoot, 'whisper-1.0.0', 'whisper.dll'));
        const EventEmitter = require('events');
        const p = new EventEmitter();
        p.stdin = null; p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => {};
        setTimeout(() => p.emit('exit', 3221225781, null), 30);
        return p;
      }
      if ((codexMode || codexMcpFlag || (scene && scene.codex)) && cmd === FAKE_CODEX) {   // 0.22.2 Task C: --codex-mcp も
        // 0.22.0 CX-1: 偽の codex を node で起こす（env は main が API キーの変数を外したもの）
        const k = realSpawn(process.execPath, [FAKE_CODEX, ...args], { ...opts, env: fakeClaudeEnv(opts && opts.env) });
        kids.push(k);
        return k;
      }
      if (claudeMode && cmd === FAKE_CLAUDE) {
        // 偽の claude を node で起こす（env は main が課金の変数を外したもの。Windows の SystemRoot だけ元に戻す）
        const k = realSpawn(process.execPath, [FAKE_CLAUDE, ...args], { ...opts, env: fakeClaudeEnv(opts && opts.env) });
        kids.push(k);
        return k;
      }
      if (cmd === exe || (withSum && cmd === FAKE_SUM) || (managedExe && cmd === managedExe) || managedExes.has(cmd)) {
        spawns.push({ cmd, args, cwd: (opts && opts.cwd) || '' });
        // 取り込んだ exe（中身は試験のバイト列）の代わりに、偽の whisper を node で起動する
        const js = (managedExe && cmd === managedExe) || managedExes.has(cmd) ? FAKE : cmd;
        const o = { ...opts, env: childEnv(opts && opts.env) };
        const k = /\.js$/i.test(js) ? realSpawn(process.execPath, [js, ...args], o) : realSpawn(js, args, o);
        kids.push(k);
        return k;
      }
      const EventEmitter = require('events');
      const p = new EventEmitter();
      p.stdin = null; p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => {};
      return p;
    },
    execFile(_cmd, _args, _opts, cb) {
      const done = typeof _opts === 'function' ? _opts : cb;
      if (/(^|[\\/])xdotool$/.test(String(_cmd))) pasteSims.push(_args);   // 0.14.0 EK-6: 貼り付けの真似（Linux）
      if (/(^|[\\/])osascript$/.test(String(_cmd)) && Array.isArray(_args) && String(_args[_args.length - 1]).includes('keystroke "v"')) pasteSims.push(_args);   // 同じ（macOS）
      // 0.14.0 EK-6 直し（R193）: Windows の貼り付けの真似（常駐が書けないときの SendKeys の PowerShell）。本物と同じく誤り無しで答える（'ok'）
      if (/(^|[\\/])powershell\.exe$/i.test(String(_cmd)) && Array.isArray(_args) && String(_args[_args.length - 1]).includes("SendWait('^v')")) {
        pasteSims.push(_args);
        if (done) setImmediate(() => done(null, '', ''));
        return anyProxy();
      }
      // 0.18.1 PF-4（--orphan）: tasklist.exe の「PID eq <番号>」に、残ったエンジンの名前（same）かほかのアプリの名前（other）で答える
      if (orphanFlag && /(^|[\\/])tasklist\.exe$/i.test(String(_cmd)) && Array.isArray(_args) && _args.some((a) => /^PID eq \d+$/.test(String(a)))) {
        tasklistCalls.push({ cmd: _cmd, args: _args, opts: typeof _opts === 'function' ? null : _opts });
        const pid = /^PID eq (\d+)$/.exec(String(_args.find((a) => /^PID eq \d+$/.test(String(a)))))[1];
        const name = orphanFlag === 'same' ? 'fake-whisper.js' : 'other.exe';
        if (done) setImmediate(() => done(null, `"${name}","${pid}","Console","1","12,345 K"\r\n`, ''));
        return anyProxy();
      }
      // 0.10.0 C-2: --tasklist のときは tasklist.exe に答える（頭の注釈）。0.10.1 CD-3 で意図して変えた: MCP の場面では旗が無ければ stopped。
      // 「a,b,c」なら呼ばれるたびに順に答え、尽きたら最後の答えのまま
      if (tasklistPlan.length && /(^|[\\/])tasklist\.exe$/i.test(String(_cmd))) {
        tasklistCalls.push({ cmd: _cmd, args: _args, opts: typeof _opts === 'function' ? null : _opts });
        const kind = tasklistPlan[Math.min(tasklistCalls.length - 1, tasklistPlan.length - 1)];
        const answer = kind === 'running' ? '"claude.exe","1234","Console","1","123,456 K"\r\n' : 'INFO: No tasks are running which match the specified criteria.\r\n';
        if (done && kind === 'slow-stopped') setTimeout(() => done(null, answer, ''), 400);
        else if (done) setImmediate(() => (kind === 'fail' ? done(new Error('tasklist failed')) : done(null, answer, '')));
        return anyProxy();
      }
      // 0.22.3 Task D3: --wevtutil（頭の注釈）。旗が無ければ下の「not in test」
      if (/(^|[\\/])wevtutil\.exe$/i.test(String(_cmd))) {
        const o = typeof _opts === 'function' ? {} : (_opts || {});
        wevtutilCalls.push({ cmd: String(_cmd), args: Array.isArray(_args) ? _args.slice() : _args, shell: o.shell, windowsHide: o.windowsHide, timeout: o.timeout });
        if (wevtutilFlag === 'hang') return anyProxy();
        if (wevtutilFlag === 'xml') {
          const ev = (t) => `<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Display'/><EventID Qualifiers='0'>4101</EventID><TimeCreated SystemTime='${t}'/></System><EventData><Data>igfx</Data></EventData></Event>`;
          if (done) setImmediate(() => done(null, `${ev('2026-12-13T01:29:00.5000000Z')}\r\n${ev('2026-12-13T01:31:05.1234567Z')}\r\n`, ''));
          return anyProxy();
        }
        if (wevtutilFlag === 'fail') { const e = new Error('Command failed: wevtutil.exe'); e.code = 5; if (done) setImmediate(() => done(e, '', '')); return anyProxy(); }
      }
      if (done) setImmediate(() => done(new Error('not in test')));
      return anyProxy();
    },
  };
  // 第1d回 A-9 の点検: main が起こした子（エンジン・貼り付けなど）の kill() の回数を数える（断った再起動が何も止めないことを見る）
  let killCalls = 0;
  const spawnInner = childProcess.spawn;
  childProcess.spawn = (...a) => {
    const k = spawnInner(...a);
    if (k && typeof k.kill === 'function') {
      const kill = k.kill;
      k.kill = function (...x) { killCalls += 1; return kill.apply(this, x); };
    }
    return k;
  };
  // 0.15.1 GV-2: 出力に足す GPU の写し（偽の whisper の served の行・取り込み先の頭の名前。GV-2b で gpu-state.json と reg.exe の数を外した）
  const gpuOut = () => {
    let served = [];
    try { served = fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('served')); } catch (_) { served = []; }
    // 0.22.0 AUDIT A2-1: 偽の whisper が合い言葉の道の外で受けた要求（outside の行）
    let outside = [];
    try { outside = fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('outside')); } catch (_) { outside = []; }
    let engineRootFiles = [];
    try { engineRootFiles = managedRoot ? fs.readdirSync(managedRoot).sort() : []; } catch (_) { engineRootFiles = []; }
    return { served, outside, engineRootFiles };
  };
  const stopEnginesFromTrayItem = () => { const it = trayItems.find((x) => x && /^エンジンを停止/.test(x.label)); if (it) it.click(); };
  // いま動いているエンジンの子（本物の node の子で、まだ終わっていない）の数
  const liveEngines = () => kids.filter((k) => k.exitCode === null && k.signalCode === null).length;
  // 断った後に本体の窓の閉じるボタンを押す（quitting が立ったままなら確かめを飛ばして閉じる: closeConfirm）。
  // 返すのは preventDefault の回数と、出た確かめの文（偽の showMessageBoxSync は［キャンセル］を返す）
  // 0.22.0 AUDIT A2-3: 本体の窓の画面から来た IPC の形（送り手が本体の窓の webContents。main の fromMainWin が見る）
  const mainEv = () => ({ sender: wins[1] ? wins[1].webContents : null });
  const pressClose = () => {
    let prevented = 0;
    const asked0 = syncDialogs.length;
    wins[1].emit('close', { preventDefault() { prevented += 1; } });
    return { prevented, asked: syncDialogs.slice(asked0).map((d) => d.message) };
  };
  const orig = Module._load;
  let dbClient = null;   // main の客（第2a1回 M-2b）
  let dbOnEvent = null;   // 0.18.0 CU-1: main が客に渡した onEvent（--mcp-steps の ["db-event", 知らせ] で、DB の知らせを直に渡す）
  const trace = [];   // 第2a1回 M-3: 客の頼みと下書きの書き消しの順（out.trace）
  // 0.10.1 CD-2: --claude-race。NaTsu が Claude デスクトップの設定ファイルを書いた直後に、Claude が好みの設定を1つ足して書き戻した形にする
  // 0.10.1 2回目の点検の直し: 手順 claude-busy-reads で決めた回数だけ、Claude の設定ファイルの readFileSync を EBUSY にする
  const claudeBusyReads = { left: 0 };
  {
    const origRead = fs.readFileSync;
    fs.readFileSync = function readBusy(p, ...rest) {
      if (claudeBusyReads.left > 0 && path.basename(String(p)) === 'claude_desktop_config.json') {
        claudeBusyReads.left -= 1;
        const e = new Error('EBUSY: 場面が読みを止めた'); e.code = 'EBUSY'; throw e;
      }
      return origRead.call(this, p, ...rest);
    };
  }
  // 0.10.1 点検の直し: --claude-fail-write=N（N 回目を EBUSY）・--claude-race-other（1つ目を書いた直後に前の場所の natsu を消す）も同じ包みで
  if (claudeRaceFlag || claudeFailWrite || claudeRaceOther) {
    const Jm = require(path.join(ROOT, 'src', 'jsonfile.js'));
    const origWrite = Jm.writeJsonFile;
    let claudeWrites = 0;
    let otherDone = false;
    Jm.writeJsonFile = function writeRaced(file, value, opts) {
      const isClaude = path.basename(String(file)) === 'claude_desktop_config.json';
      if (isClaude) {
        claudeWrites += 1;
        if (claudeWrites === claudeFailWrite) { const e = new Error('EBUSY: 場面が書き込みを止めた'); e.code = 'EBUSY'; throw e; }
      }
      const r = origWrite.call(this, file, value, opts);
      if (isClaude && claudeRaceFlag) {
        const v = JSON.parse(fs.readFileSync(file, 'utf8'));
        v.preferences = { ...(v.preferences || {}), raceWrittenByClaude: true };
        fs.writeFileSync(file, JSON.stringify(v, null, 2));
      }
      if (isClaude && claudeRaceOther && !otherDone) {
        otherDone = true;
        const other = path.join(claudeDirs.msix, 'claude_desktop_config.json');
        if (path.resolve(String(file)) !== path.resolve(other) && fs.existsSync(other)) {
          const v = JSON.parse(fs.readFileSync(other, 'utf8'));
          if (v.mcpServers) delete v.mcpServers.natsu;
          fs.writeFileSync(other, JSON.stringify(v, null, 2));
        }
      }
      return r;
    };
  }
  // 0.10.1 点検の直し: --claude-race-before（控えを写した直後に Claude が書く）・--claude-fail-restore（NaTsu の戻しの名前の変更を EBUSY に）
  if (claudeRaceBefore || claudeBakExist) {
    const origCopy = fs.copyFileSync;
    let bakCopies = 0;
    fs.copyFileSync = function copyRaced(src, dest, ...rest) {
      const isBak = /claude_desktop_config\.json\.natsu-.*\.bak$/.test(String(dest));
      if (isBak && claudeBakExist) { const e = new Error('EEXIST: 場面が名前をふさいだ'); e.code = 'EEXIST'; throw e; }
      const r = origCopy.call(this, src, dest, ...rest);
      if (isBak) bakCopies += 1;
      if (isBak && claudeRaceBefore && (!claudeRaceBeforeNth || bakCopies === claudeRaceBeforeNth)) {
        const v = JSON.parse(fs.readFileSync(src, 'utf8'));
        v.preferences = { ...(v.preferences || {}), raceBeforeNaTsu: true };
        fs.writeFileSync(src, JSON.stringify(v, null, 2));
      }
      return r;
    };
  }
  if (claudeCreateAfterPlan) {
    const origExists = fs.existsSync;
    let created = false;
    const target = path.join(claudeDirs.roaming, 'claude_desktop_config.json');
    fs.existsSync = function existsCreating(p) {
      if (!created && path.resolve(String(p)) === path.resolve(target)) { created = true; fs.writeFileSync(target, '{\n  "createdByClaude": true\n}'); }
      return origExists.call(this, p);
    };
  }
  if (claudeRacePlan) {
    const Jm = require(path.join(ROOT, 'src', 'jsonfile.js'));
    const origRo = Jm.isReadOnly;
    let roCalls = 0;
    Jm.isReadOnly = function isReadOnlyRaced(file, ...rest) {
      const r = origRo.call(this, file, ...rest);
      if (path.basename(String(file)) === 'claude_desktop_config.json') {
        roCalls += 1;
        if (roCalls === claudeRacePlan) {
          const v = JSON.parse(fs.readFileSync(file, 'utf8'));
          v.preferences = { ...(v.preferences || {}), raceAfterPlan: true };
          fs.writeFileSync(file, JSON.stringify(v, null, 2));
        }
      }
      return r;
    };
  }
  if (claudeFailRestoreWrite) {
    const origWrite = fs.writeFileSync;
    fs.writeFileSync = function writeFailing(p, data, ...rest) {
      if (String(p).includes('.natsu-restore')) { origWrite.call(this, p, '{"途中'); const e = new Error('EBUSY: 場面が戻しの書き込みを止めた'); e.code = 'EBUSY'; throw e; }
      return origWrite.call(this, p, data, ...rest);
    };
  }
  if (claudeFailRestore) {
    const origRename = fs.renameSync;
    fs.renameSync = function renameFailing(src, dest) {
      if (String(src).includes('.natsu-restore')) { const e = new Error('EBUSY: 場面が戻しを止めた'); e.code = 'EBUSY'; throw e; }
      return origRename.call(this, src, dest);
    };
  }
  const MAIN = path.join(ROOT, 'src', 'main.js');
  const SRC = path.join(ROOT, 'src') + path.sep;
  // 0.18.1 PF-1: main.js の os（論理 CPU の数と優先度の下げ方だけを差し替える）
  const mainOs = { ...os,
    cpus: () => (cpusFlag > 0 ? Array.from({ length: cpusFlag }, () => ({ model: 'test', speed: 1000, times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } })) : os.cpus()),
    setPriority: (pid, priority) => {
      prioCalls.push({ pid, priority, kid: kids.some((k) => k.pid === pid) });
      if (prioFlag === 'fail') { const e = new Error('EACCES: 場面が優先度の変更を断った'); e.code = 'EACCES'; throw e; }
    },
    // 0.22.3 Task D2: --userinfo（頭の注釈）
    userInfo: (...a) => {
      if (userInfoFlag === 'throw') { const e = new Error('A system error occurred: uv_os_get_passwd returned ENOENT'); e.code = 'ERR_SYSTEM_ERROR'; throw e; }
      return userInfoFlag ? { ...os.userInfo(...a), username: userInfoFlag } : os.userInfo(...a);
    } };
  // 場面の faults: src/ の中のファイル（main・store・jsonfile など）が読む fs にだけ効く
  // 0.22.0 AUDIT A1-5: --recovery-save-fail は、文字起こし待ちの記録（recovery.json）の一時ファイルをいつも開けなくする（議事録の場面でも）
  const faultRules = (scene && scene.faults) || (recoverySaveFail ? [{ op: 'open', match: /recovery\.json\.\d+-[0-9a-z]+\.tmp$/, code: 'EACCES', times: Infinity }] : null);
  const sceneFs = faultRules ? require('./faulty-fs').faultyFs(faultRules) : null;
  Module._load = function (req, ...rest) {
    if (req === 'electron') return electron;
    if (req === 'child_process') return childProcess;
    if ((req === 'os' || req === 'node:os') && rest[0] && rest[0].filename === MAIN) return mainOs;   // 0.18.1 PF-1
    if (sceneFs && (req === 'fs' || req === 'node:fs') && rest[0] && typeof rest[0].filename === 'string' && rest[0].filename.startsWith(SRC)) return sceneFs;
    // main の客（第2a1回 M-2b）を捕まえる（場面は DB の用意を待ってから act を呼ぶ・終わるときに閉じる）。場面の dbDelayMs は、main の
    // db.call の答えを毎回その分だけ遅らせる（DB のプロセスの返事がさらに遅いときの待ち方を見る。第2a1回 M-1 の before-quit）
    if (req === './db/client' && rest[0] && rest[0].filename === MAIN) {
      const mod = orig.call(this, req, ...rest);
      return { ...mod, makeDbClient: (...a) => {
        dbOnEvent = a[0] && typeof a[0].onEvent === 'function' ? a[0].onEvent : null;
        const c = mod.makeDbClient(...a);
        dbClient = c;
        const delayMs = scene && scene.dbDelayMs ? scene.dbDelayMs : dbDelayFlag;
        // 答えを受けた印（ack）は、main の await が先へ進む前に残る（下書きを消したのが返事の後かを順で見る）
        // 0.13.2 点検の直し 5（LR40）: 呼び出しの印は遅らせる前に残す（遅らせている間に、締めの待ち（finalized）が「呼び出し 0・答え 0」で済んだと読まない）
        const call = async (cmd, args, o) => {
          trace.push({ kind: 'call', cmd, ...(cmd === 'snapshot.take' && args ? { snap: args.kind } : {}) });
          if (delayMs) await sleep(delayMs);
          // 0.22.0 AUDIT AU-3（helpers/audit-b-scenes.js）: 場面の dbAnswer[命令] が値を返したら、DB へ送らずにその答えにする（undefined なら本物へ）
          if (scene && scene.dbAnswer && typeof scene.dbAnswer[cmd] === 'function') {
            const fake = scene.dbAnswer[cmd](args);
            if (fake !== undefined) { trace.push({ kind: 'ack', cmd }); return fake; }
          }
          try {
            if (finalizeDelayMs && cmd === 'meeting.finalize') await sleep(finalizeDelayMs);   // 0.13.2 LN-1: --finalize-delay
            const r = await c.call(cmd, args, o);
            if (slowAck && slowAck.cmd === cmd) await sleep(slowAck.ms);   // --slow-ack: DB は書き終えた・main はまだ答えを受けていない
            if (holdAck && holdAck.cmd === cmd) { const w = holdAck.wait(); if (w) await w; }   // --hold-ack: 場面が放すまで
            trace.push({ kind: 'ack', cmd });
            return r;
          } catch (e) {
            trace.push({ kind: 'fail', cmd, code: (e && e.code) || '' });
            throw e;
          }
        };
        // 第1d回 A-9 の点検（--restart-during=closing）: main の db.close は、場面が releaseClose() を呼ぶまで閉じ始めない
        const close = restartDuring === 'closing' ? (o) => new Promise((r) => { releaseClose = () => r(c.close(o)); }) : c.close;
        // 0.18.0 CS-2: 要約を作っている間の知らせ（setMaking）も trace に残す（{ kind: 'making', ids }。頼みとの順を見る）
        const setMaking = (ids) => { trace.push({ kind: 'making', ids: Array.isArray(ids) ? [...ids] : ids }); return c.setMaking(ids); };
        // 0.18.0 AQ41: 設定「打ち合わせの質」の知らせ（setQualityScore）も trace に残す（{ kind: 'quality', setting }。頼みとの順を見る）
        const setQualityScore = (v) => { trace.push({ kind: 'quality', setting: v }); return c.setQualityScore(v); };
        return { ...c, call, close, setMaking, setQualityScore, send: (cmd, args) => { trace.push({ kind: 'send', cmd }); return c.send(cmd, args); } };
      } };
    }
    // 第1d回 A-9: 取り込みは数えるだけ（本当には取りに行かない・アプリのフォルダを書き換えない）
    if ((restartDuring || updateScene) && req === './updater' && rest[0] && rest[0].filename === MAIN) {
      const mod = orig.call(this, req, ...rest);
      // 0.22.0 AUDIT A2-3: 確かめは決まった更新（https の住所と SHA-256）を返し（--update-check の値を足す）、取り込みは受けた住所と SHA-256 を覚える
      return { ...mod,
        peek: async () => { updatePeeks += 1; const v = peekNext || updateNext || '0.8.1'; await new Promise((r) => setTimeout(r, 5)); return v === 'fail' ? { ok: false } : v === 'same' ? { ok: true, newer: false, version: '0.0.1' } : { ok: true, newer: true, version: v }; },
        check: async () => { updateChecks += 1; if (updateNext === 'fail') return { ok: false, error: '確かめられません（試験）' }; return ({ ok: true, update: true, version: '0.8.1', notes: '', url: UPDATE_URL, size: 2000, publishedAt: '', reinstall: false, requires: '', sha256: UPDATE_SHA, test: false, ...updateCheckFlag, ...(updateNext ? { version: updateNext } : {}) }); },   // 0.22.3 SU-F: 手順 update-next
        apply: async (url, _root, _ud, _p, o) => { applyCalls += 1; applyArgs.push({ url, sha256: (o && o.sha256) || '' }); return { ok: true }; } };
    }
    if (managedMods && rest[0] && rest[0].filename === MAIN) {
      if (req === './engine-install') return managedMods.install;
      if (req === './engine-manifest') return managedMods.manifest;
    }
    return orig.call(this, req, ...rest);
  };

  // 取り込んだエンジンの置き場所（%LOCALAPPDATA%\natsu\engine）は main.js を読んだときに決まるので、その前に一時フォルダへ向ける。
  // Windows の CI で本当のプロファイルの natsu\engine を見ない（フォルダは作らない。main も作らない）。
  // この場面の settings.json は手のパスを持つので、文字起こしは手の設定の道を通る
  process.env.LOCALAPPDATA = localAppData;
  // 60 秒ごとの見回り（releaseIdleEngines）を拾い、待たずに呼べるようにする（本物の setInterval にも渡す）
  const ticks = [];
  const winStateText = () => { try { return fs.readFileSync(path.join(localAppData, 'natsu', 'window-state.json'), 'utf8'); } catch (_) { return null; } };   // 0.22.3 SU-C
  const tickMs = {};   // 見回りの間隔（D261）
  const oldMcpTicks = [];   // 前の形の MCP の登録を外す見回り（retireOldMcp）
  const updateTicks = [];   // 0.22.3 SU-F: 更新の確かめの見回り（updateTick）
  // 0.9.0 O-4: 録音バーのカーソルの見張り（watchPanelHover）を始めた数と、それを止めた（clearInterval）か。場面は関数を偽のカーソルで直に呼ぶ
  const hoverIntervals = [];
  const hoverHandles = new Set();
  let hoverCleared = 0;
  let hoverFn = null;
  const realSetInterval = global.setInterval;
  const keptTicks = [];   // 第1d2回 M-3: 文字起こし待ちの見回り（retryKeptWhenBack）
  // 0.9.0 B-2: オフラインの帯の見張り（watchOffline）も拾う。本物の時計では回さず（何もしない間隔を渡す）、場面（--net-seq）が偽の時刻で呼ぶ
  const offTicks = [];
  const offHandles = new Set();
  let offCleared = 0;
  const realClearInterval = global.clearInterval;
  const askLevels = new Map();   // 0.12.0 SP-3a: 2つの流れの場面では main の askLevel を本物の時計で回さず、場面がこまごとに呼ぶ
  global.setInterval = function (fn, ms, ...a) {
    if (twoFx && fn && fn.name === 'askLevel') {
      const h = realSetInterval.call(this, () => {}, ms);
      askLevels.set(h, fn);
      return h;
    }
    if (fn && fn.name === 'watchOffline') {
      offTicks.push(fn);
      const h = realSetInterval.call(this, () => {}, ms);
      offHandles.add(h);
      return h;
    }
    if (fn && (fn.name === 'retireOldMcp' || fn.name === 'updateTick')) tickMs[fn.name] = ms;
    if (fn && fn.name === 'retireOldMcp') oldMcpTicks.push(fn);
    if (fn && fn.name === 'updateTick') updateTicks.push(fn);   // 0.22.3 SU-F
    if (fn && fn.name === 'releaseIdleEngines') ticks.push(fn);
    if (fn && fn.name === 'retryKeptWhenBack') keptTicks.push(fn);
    if (fn && fn.name === 'hcSweep') hcTicks.push(fn);
    const h = realSetInterval.call(this, fn, ms, ...a);
    if (fn && fn.name === 'watchPanelHover') { hoverIntervals.push(ms); hoverHandles.add(h); hoverFn = fn; }   // 0.9.0 O-4
    return h;
  };
  global.clearInterval = function (h) {
    askLevels.delete(h);
    if (offHandles.delete(h)) offCleared++;
    if (hoverHandles.delete(h)) hoverCleared += 1;
    return realClearInterval.call(this, h);
  };
  const hcTicks = [];   // ハラスメントチェックの見回り
  let keptTicksCalled = 0;
  const keptTick = async () => { keptTicksCalled += 1; for (const t of keptTicks) await t(); };
  // 0.15.1 GV-2（--old-set）: 起動のときの自動の取り込み（main の 10 秒後の時計）は走らせずに覚える（会議を始めた直後に呼ぶ）。
  // 0.21.0 EA-1 で意図して変えた: どの場面でも覚える（自動の開始が何も取り込んでいない PC でも同意を書いて取り込むようになったので、
  // 10 秒を超えた場面が時間の具合で取り込みを始めない）。呼ぶのは --old-set と --auto-fetch だけ
  {
    const st3 = global.setTimeout;
    global.setTimeout = function (fn, ms, ...a) {
      if (fn && String(fn).includes('start({ auto: true })')) { autoFetchFn = fn; return st3.call(this, () => {}, 0); }
      return st3.call(this, fn, ms, ...a);
    };
  }
  // 0.9.3 M-2: 会議の検出の見張りの起こし直し（restartMicWatch）は、ms を覚えて 5ms 後に本当に呼ぶ（30 秒・2 分・10 分を待たない）
  if (micSteps) {
    const st0 = global.setTimeout;
    global.setTimeout = function (fn, ms, ...a) {
      if (fn && fn.name === 'restartMicWatch') { restartDelays.push(ms); return st0.call(this, fn, 5, ...a); }
      return st0.call(this, fn, ms, ...a);
    };
  }
  // 0.14.0 DQ-3: main の整えの 2 秒の待ち（tidyTimeUp）の偽の時計。--mic-feed の場面は走らせずに覚え（["tidy-time-up"] で鳴らす）、ほかは本当の時計（ms を覚えるだけ）
  if (tidyFake) {
    const st2 = global.setTimeout;
    global.setTimeout = function (fn, ms, ...a) {
      if (fn && fn.name === 'tidyTimeUp') {
        tidyWaits.push(ms);
        if (!micSteps) return st2.call(this, fn, ms, ...a);
        const h = st2.call(this, () => {}, 600000);
        tidyTimers.push({ fn, h, args: a, cleared: false });
        return h;
      }
      return st2.call(this, fn, ms, ...a);
    };
    const ct2 = global.clearTimeout;
    global.clearTimeout = function (h) {
      for (const t of tidyTimers) if (t.h === h) t.cleared = true;
      return ct2.call(this, h);
    };
  }
  const jsonfile = require(path.join(ROOT, 'src', 'jsonfile.js'));
  const timers = {};
  const clearedTimers = {};   // 場面の時計のうち clearTimeout で止められた数（名前ごと）。待っている数 = timers[名前].length - clearedTimers[名前]
  if (scene) {
    // 部品の待ちを縮める（読み直しの約1秒・名前の変更のやり直しの約0.5秒を待たない）
    jsonfile.sleepSync = () => {};
    // 読み直しなどの時計は走らせずに覚える（場面が自分で呼ぶ）
    const realSetTimeout = global.setTimeout;
    global.setTimeout = function (fn, ms, ...a) {
      // 0.22.0 AUDIT AU-1: 場面の sceneTimers（名前の並び）にある時計も同じく覚える（締めの待ちの見張り finalWait など）
      if (fn && (SCENE_TIMERS.has(fn.name) || (Array.isArray(scene.sceneTimers) && scene.sceneTimers.includes(fn.name)))) {
        (timers[fn.name] || (timers[fn.name] = [])).push(fn);
        return { unref() { return this; }, ref() { return this; }, hasRef: () => false, sceneTimer: fn.name, cleared: false };
      }
      return realSetTimeout.call(this, fn, ms, ...a);
    };
    const realClearTimeout = global.clearTimeout;
    global.clearTimeout = function (h) {
      if (h && h.sceneTimer) {
        if (!h.cleared) { h.cleared = true; clearedTimers[h.sceneTimer] = (clearedTimers[h.sceneTimer] || 0) + 1; }
        return undefined;
      }
      return realClearTimeout.call(this, h);
    };
  }
  // 点検の直し C1: 2つの流れの会議の締めの待ちの見張り（main の twoFinalWait。60 秒）は、言った長さを覚えて 2 秒で回す（場面の最後の2つの間 lastGapMs より長く）
  if (twoFx) {
    const st1 = global.setTimeout;
    global.setTimeout = function (fn, ms, ...a) {
      // 0.22.0 AUDIT AU-1: main の見張りの名前は finalWait（マイクだけの会議も同じ見張り）
      if (fn && fn.name === 'finalWait') { twoFinalWaitMs.push(ms); return st1.call(this, fn, 2000, ...a); }
      return st1.call(this, fn, ms, ...a);
    };
  }
  if (argvFlag) process.argv = [process.execPath, ...argvFlag];   // 0.10.0 LN-4: 起動の引数（フラグは読み終えている）
  if (defaultAppFlag) process.defaultApp = true;   // 0.22.2 Task L: 開発の起動（electron .）の形
  // 0.22.3（頭の注釈の --not-win32。裁定 DG-R36）: 場面の --not-win32 と --win32 は、main.js を読む前は Windows でないと読ませる（Linux では何も変わらない）
  if (!managedMode && (notWin32Flag || (scene && win32Flag)) && process.platform === 'win32') Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
  const platformAtStart = process.platform;
  require(path.join(ROOT, 'src', 'main.js'));
  // 0.22.2 Task L（決めたこと 12）: 鍵を求めずに main.js が返った（起動の守りに当たり、頭の return で止まった）。場面を回さずに出して終える
  const filesOf = (root) => {
    const files = [];
    const walk = (dir, rel) => {
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of ents) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else files.push(r); }
    };
    walk(root, '');
    return files.sort();
  };
  const launchOut = () => {
    let log = '';
    try { log = fs.readFileSync(path.join(userData, 'engine.log'), 'utf8'); } catch (_) { log = ''; }
    return { lockCalls, whenReadyCalls, exitCalls: exitCalls.slice(), trays: trayCount, secondInstanceListeners: appEvents.listenerCount('second-instance'),
      engineLog: log.split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')), files: filesOf(userData) };
  };
  if (lockCalls === 0) {
    await sleep(50);
    process.stdout.write(`\n${JSON.stringify({ mode, stray: true, wins: wins.length, ...launchOut() })}\n`, () => process.exit(0));
    return;
  }
  // 議事録の読みは natsu.db を読み取り専用で見る（第2a1回 M-2b。main は議事録を DB のプロセスに書き、元の JSON の索引を読まない）。
  // 読むたびに開いて閉じる（DB のプロセスが閉じた後・戻した後でも今のファイルを見る。掴んだままにしない）。下書きなどは本物の store
  const realStore = require(path.join(ROOT, 'src', 'store.js'));
  const dataDir = path.join(userData, 'data');
  // 用意の前（表を作る前・移行の途中）と使えない DB（表の無いファイル）は「まだ何も無い」。用意ができた後の失敗はそのまま投げる
  const peekDb = (fn, none) => {
    if (!fs.existsSync(path.join(dataDir, 'natsu.db'))) return none;
    try {
      const h = dbpeek.open(dataDir);
      try { return fn(h); } finally { h.close(); }
    } catch (e) {
      if (['ready', 'read-only'].includes(dbState())) throw e;
      return none;
    }
  };
  const dbView = {
    // 0.17.0 MG-2（計画 docs/plans/2026-11-13-170.md の決めたこと 47）: 起動のたびに「議事録」データベースができる（初めての起動で作る）。場面の議事録の読みは
    // 今の JSON の store.listPages と同じ会議と白紙のページの一覧なので、データベースのページは数えない（場面はデータベースを作らない）
    listPages: () => peekDb((h) => h.listPages().filter((p) => p.kind !== 'database'), []),
    getPage: (id) => peekDb((h) => h.getPage(id), null),
    getTranscript: (id) => peekDb((h) => h.getTranscript(id), []),
    rawPage: (id) => peekDb((h) => h.rawPage(id), null),   // 0.11.0 Q-3: DB の行の attrs（DB が作る欄 qualityView が書かれていないか）
  };
  const store = new Proxy(realStore, { get: (t, k) => (Object.hasOwn(dbView, k) ? dbView[k] : t[k]) });
  const dbMeta = (key) => peekDb((h) => h.meta(key), undefined);
  const dbState = () => (dbClient ? dbClient.state() : 'none');
  // 終わるときは DB の客を閉じてから（子の close でチェックポイントして natsu.db を離す）。結果はもう書いてある
  const exitClean = async (code) => {
    Object.defineProperty(process, 'platform', { value: REAL_PLATFORM, configurable: true });   // 0.15.1 GV-2: --win32 の後も片付けは今の OS で
    try { if (dbClient) await dbClient.close({ timeoutMs: 2000 }); } catch (_) { /* 閉じられなくても終える */ }
    // 0.13.0（ED-7 の全体のテストの赤で見つけた: 0.12.0 の SP-3a・F25 の出力の JSON が 120155 文字目で切れた）: 管（pipe）の標準出力は書き切れない分を
    // 後で書くので、書き終わる前に process.exit すると、親が混んで読むのが遅いときに出力が切れる。先に書いた分が出たのを待ってから終える
    await new Promise((r) => process.stdout.write('', () => r()));
    process.exit(code);
  };
  // 第2a1回 M-3: 下書きを書くたび・消すたびを trace に残す（main は store.writeDraft・store.clearDraft を呼ぶたびに引く）。
  // --keep-draft-after-finalize: 締めの返事の後の最初の clearDraft だけ、下書きの unlinkSync を EPERM にする
  {
    const writeDraft = realStore.writeDraft;
    realStore.writeDraft = function (d, ...a) {
      trace.push({ kind: 'draft', pageId: d && d.pageId, segs: d && Array.isArray(d.segments) ? d.segments.length : 0 });
      return writeDraft.call(this, d, ...a);
    };
    const clearDraft = realStore.clearDraft;
    let eperm = keepDraftAfterFinalize;
    // --purge-save-fail-once: 取り消しの控えの最初の書き込み（一時ファイルを開くところ）を1回だけ EPERM にする
    if (purgeSaveFailOnce) {
      const open = fs.openSync;
      let failed = false;
      fs.openSync = function (f, ...r) {
        if (!failed && r[0] === 'wx' && path.basename(String(f)).startsWith('purge-pending.json')) {   // 読み（readFileSync も openSync を通る）は止めない
          failed = true;
          trace.push({ kind: 'purgeSaveFail' });
          throw Object.assign(new Error('EPERM: operation not permitted, open (試験)'), { code: 'EPERM' });
        }
        return open.call(this, f, ...r);
      };
    }
    realStore.clearDraft = function (name, ...a) {
      trace.push({ kind: 'clearDraft', name });
      if (!eperm || !trace.some((t) => t.kind === 'ack' && t.cmd === 'meeting.finalize')) return clearDraft.call(this, name, ...a);
      eperm = false;
      const unlink = fs.unlinkSync;
      fs.unlinkSync = function (f, ...r) {
        if (path.basename(String(f)) === (name || 'draft.json')) throw Object.assign(new Error('EPERM: operation not permitted, unlink (試験)'), { code: 'EPERM' });
        return unlink.call(this, f, ...r);
      };
      try { return clearDraft.call(this, name, ...a); } finally { fs.unlinkSync = unlink; }
    };
  }
  // 画面と同じ役 app の口（第2a1回 M-3。客の rendererPort() が作る偽の MessageChannelMain の口）。main はもう画面のページの口を中継しない
  const DBC = require(path.join(ROOT, 'src', 'db', 'commands.js'));
  let appPort = null;
  let appSeq = 0;
  const appWait = new Map();
  const appCall = (cmd, args = {}) => new Promise((resolve, reject) => {
    if (!appPort) {
      const p = dbClient ? dbClient.rendererPort() : null;
      if (!p) { reject(Object.assign(new Error('db-down'), { code: 'db-down' })); return; }
      appPort = p;
      p.on('message', (ev) => {
        const m = ev ? ev.data : null;
        const w = m && appWait.get(m.id);
        if (!w) return;
        appWait.delete(m.id);
        if (m.ok === true) w.resolve(m.result);
        else w.reject(Object.assign(new Error(String(m.code)), { code: m.code }));
      });
      p.on('close', () => {
        if (appPort === p) appPort = null;
        for (const [id, w] of [...appWait]) { appWait.delete(id); w.reject(Object.assign(new Error('retry'), { code: 'retry' })); }
      });
      p.start();
    }
    appSeq += 1;
    const req = { id: appSeq, cmd, args };
    if (Object.hasOwn(DBC.COMMANDS, cmd) && DBC.COMMANDS[cmd].write) req.tx = `a:${require('crypto').randomUUID()}`;
    appWait.set(appSeq, { resolve, reject });
    appPort.postMessage(req);
  });
  // userData の下のファイルの相対パス（区切りは /）
  const listFiles = (root) => {
    const files = [];
    const walk = (dir, rel) => {
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of ents) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(path.join(dir, e.name), r);
        else files.push(r);
      }
    };
    walk(root, '');
    return files.sort();
  };
  // natsu.db と -wal のバイトに text（UTF-8）があるか。接続は開かない（DB のプロセスのチェックポイントを起こさない）
  const dbBytesHave = (text) => {
    const needle = Buffer.from(String(text), 'utf8');
    const f = path.join(dataDir, 'natsu.db');
    return [f, `${f}-wal`].some((x) => { try { return fs.readFileSync(x).indexOf(needle) >= 0; } catch (_) { return false; } });
  };
  // 今の下書きの文字起こしの済んだ区間（want を含む）が、写しとして DB に届いたか
  const settledInDb = (want = '') => {
    const d = currentDraft();
    const seg = d && Array.isArray(d.segments) ? d.segments.find((x) => x && !x.pending && x.text && x.text.includes(want)) : null;
    if (!seg || typeof d.pageId !== 'string') return false;
    return peekDb((h) => h.getTranscript(d.pageId).some((x) => x.id === seg.id && x.text === seg.text), false);
  };
  const finalizeFailed = () => trace.some((t) => t.kind === 'fail' && t.cmd === 'meeting.finalize');
  // 議事録の場面の出力に足すもの（第2a1回 M-3）
  const m3Out = (o) => {
    o.files = listFiles(userData);
    o.loginWins = loginRecs.slice();   // 第1d回 A-11
    o.cookiesOnDisk = fs.existsSync(path.join(userData, 'Partitions'));
    o.dbStarts = utilFork.starts();
    o.trace = trace.slice();
    o.dbHas = { [SECRET]: dbBytesHave(SECRET) };   // 秘密の語（--secret-text の語）が natsu.db か -wal に残っているか
    if (draftBefore) o.draftPageIdBefore = draftBefore.pageId || null;
    return o;
  };
  readyResolve();
  // 0.22.0 AUDIT A2-2: main の whenReady の続き（起動の DB を待つ・IPC と守りを付ける）より前に、2つ目の起動を出す
  if (secondEarly) appEvents.emit('second-instance', {}, secondEarly, '');
  const out = { mode, platformAtStart };   // 0.22.3: main.js を読んだときの OS（頭の注釈の --not-win32）
  const readUser = (rel) => { try { return fs.readFileSync(path.join(userData, ...rel.split('/'))); } catch (_) { return null; } };
  const engineLogLines = () => {
    const t = readUser('engine.log');
    return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
  };
  if (scene) {
    // 窓が2つ（録音バー・本体）できるのを待ってから、画面の読み込みを終える（起動の知らせは did-finish-load で送られる）
    if (!await waitFor(() => wins.length >= 2, 15000)) throw new Error(`場面 ${sceneName}: 窓ができない（whenReady の途中で止まった）`);
    finishLoad();
    // 議事録の DB の用意（ready・read-only か、使えない down）を待つ（第2a1回 M-2b。起動の移行と取り込みが済んでから act）
    if (!scene.noDbWait && !await waitFor(() => !['none', 'starting', 'migrating'].includes(dbState()), 15000)) throw new Error(`場面 ${sceneName}: 議事録の DB の用意ができない（${dbState()}）`);
    // 用意ができたら、main が最初の用意の後に聞く起動の様子（db.status。知らせ D2〜D8 の材料）の返事を待つ（第2a1回 M-4。知らせは返事の直後に送る）
    if (!scene.noDbWait && ['ready', 'read-only'].includes(dbState())) {
      await waitFor(() => trace.some((t) => (t.kind === 'ack' || t.kind === 'fail') && t.cmd === 'db.status'), 5000);
      await sleep(10);
    }
    // engine: 'lazy'（第1d回 A-3）は起動の先読みを待たない（ログインした PC は起動のときに whisper を起こさない。手元に落ちた区間で起こす）
    if (scene.engine && scene.engine !== 'lazy') await waitFor(() => spawns.length > 0, 15000);
    // 0.22.3 Task D3: 場面でも --win32 を効かせる（act の前に Windows と読ませる。常駐の PowerShell の cpu・wevtutil の場面）
    if (win32Flag && !managedMode) toWin32();
    const actOut = { platformAtStart, platformAtAct: process.platform };   // 0.22.3（裁定 DG-R36）
    const readLocal = (rel) => { try { return fs.readFileSync(path.join(localAppData, ...rel.split('/'))); } catch (_) { return null; } };
    if (typeof scene.act === 'function') {
      await scene.act({ handlers, listeners, app: electron.app, wins, mainWin: wins[1], power: powerMonitor, timers, clearedTimers, shortcuts, store, jsonfile, electron, userData,
        localAppData, read: readUser, readLocal, waitFor, sleep, toneWav, releasePause, out: actOut, launches, launchPlan, closeLaunch, fakeKids, dbMeta, dbState,
        loginCalls: () => loginCalls.slice(),   // 0.22.3 SU-B
        pasterLines: () => pasterLines.slice(), wevtutilCalls: () => wevtutilCalls.slice(), spawnsNow: () => spawns.slice(),   // 0.22.3 Task D2・D3
        overlaySentNow: () => overlaySent.slice(), sttSeenNow: () => sttSeen.slice(),   // 0.22.3 最初の数秒（Task FT-2）: 録音バーへ送った始めの合図と、本体の窓へ送った stt の並び
        // 0.22.3 Task Q: 常駐の PowerShell の偽物（起こした台本・持った qos の答えを返す・今の物を終わらせる）とトレイの［エンジンを停止］
        pasterSpawns: () => pasterSpawns.slice(), pasterHeldIds: () => pasterHeld.map((h) => h.id),
        pasterRelease: (code, id) => { const i = id === undefined ? 0 : pasterHeld.findIndex((h) => h.id === id); if (i < 0 || !pasterHeld[i]) return false; const h = pasterHeld.splice(i, 1)[0]; h.say(`qos ${h.id} ${code}`); return true; },
        pasterKill: () => { if (pasterLast) pasterLast.kill(); }, trayStop: () => stopEnginesFromTrayItem(), prioCalls: () => prioCalls.slice(),
        kidsNow: () => kids.map((k) => ({ pid: k.pid, killed: Boolean(k.killed), exitCode: k.exitCode })),   // 0.22.3 Task D3: 起こした子（止めたか）
        claudeCalls: () => (fs.existsSync(claudeLog) ? fs.readFileSync(claudeLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),   // 0.10.0 LS-2
        dbCrash: (code) => utilFork.crash(code), dbStarts: () => utilFork.starts(), mainSent: () => mainSent.slice(), appCall,
        dialogs: () => dialogs.slice(), answerDialog, quitCalls: () => quitCalls, trace: () => trace.slice(),
        syncDialogs: () => syncDialogs.slice(), powerBlocks: () => power.slice(),
        snapshotKinds: () => trace.filter((t) => t.kind === 'call' && t.cmd === 'snapshot.take').map((t) => t.snap),
        mainState: () => { const st = handlers['meeting:status'] ? handlers['meeting:status']() : null; return !st ? 'none' : !st.active ? 'idle' : st.finalizing ? 'meeting-finalizing' : 'meeting'; },
        // 0.22.0 AUDIT（AUDIT-C）: 偽の whisper が受けた区間の要求の行（inference …。busy= はそのとき答えていない要求の数）
        whisperRequests: () => { try { return fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('inference')); } catch (_) { return []; } },
        overlayDone: () => sent.filter(([ch, p]) => ch === 'overlay:phase' && p && p.phase === 'done').map(([, p]) => p.message),
        // 0.9.4 P-1: データベースを待つ文は録音バーでなく本体の窓の知らせ（app:notice）で出す
        mainNotices: () => sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p),
        mainProgress: () => sent.filter(([ch]) => ch === 'meeting:progress').map(([, p]) => (p ? p.message : undefined)),
        setOnline: (on) => { netUp = Boolean(on); },
        relay: relayLocal ? { mail: require('./relay-run').mail, setFront: (m) => relayLocal.setFront(m), db: relayLocal.db,
          calls: () => relayPaths.slice(), seededMail, base: relayLocal.base, sttRequests: () => relayLocal.stt.requests.slice(), logs: () => relayLocal.logs.slice(),
          report: relayLocal.report,   // 0.22.3 BR-3: --report の偽の GitHub と Slack（無ければ null）
          // 第1d回 A-11: 取り消しは偽の Access で（Zero Trust の Revoke）。block は種の人を止めたメールにする（中継は 403 denied）
          revoke: async () => { relayLocal.revokeAt(loginMail()); },
          block: () => relayLocal.db.prepare('INSERT OR IGNORE INTO blocked_emails (email, at) VALUES (?1, ?2)').bind(loginMail(), 0).run() } : null,
        access: { mode: (m) => { loginMode = m; }, wins: () => loginRecs.map((r) => ({ ...r })), close: () => { const w = loginWinsList.filter((x) => !x.destroyed).pop(); if (w) w.close(); },
          cookies: async () => { const ses = fakeSessions.get(ACCESS_PARTITION); return ses ? ses.cookies.get({}) : []; },
          clears: () => { const ses = fakeSessions.get(ACCESS_PARTITION); return ses ? ses.clears.slice() : []; },
          allowDecrypt: () => { decryptBlocked = false; }, mail: () => loginMail(), perms: accessPerms, navProbe },
        advanceClock });
    }
    const files = listFiles(userData);
    const localFiles = [];
    {
      const walkLocal = (dir, rel) => {
        let ents = [];
        try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const e of ents) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) walkLocal(path.join(dir, e.name), r);
          else localFiles.push(r);
        }
      };
      walkLocal(localAppData, '');
    }
    const text = (rel) => { const b = readUser(rel); return b ? b.toString('utf8') : null; };
    const mainOpts = (wins[1] && wins[1].opts) || {};
    const winStateBuf = readLocal('natsu/window-state.json');
    const result = {
      scene: sceneName,
      notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p),
      files,
      settingsText: text('settings.json'),
      historyText: text('history.json'),
      engineLog: engineLogLines(),
      spawns: spawns.slice(),
      themeSource: electron.nativeTheme.themeSource,
      windows: wins.length,
      windowOpts: Object.fromEntries(['x', 'y', 'width', 'height', 'minWidth', 'minHeight', 'backgroundColor'].map((k) => [k, mainOpts[k]])),
      maximizeCalls,
      zooms: zooms.slice(),
      winStateText: winStateBuf ? winStateBuf.toString('utf8') : null,
      localFiles: localFiles.sort(),
      overlayJs: overlayJs.slice(),
      overlayPaused,
      balloons: balloons.slice(),
      portsSent: portsSent.slice(),
      dialogs: dialogs.slice(),
      quitCalled: quitCalls > 0,
      overlayDone: sent.filter(([ch, p]) => ch === 'overlay:phase' && p && p.phase === 'done').map(([, p]) => p.message),
      pages: dbView.listPages().map((p) => ({ id: p.id, title: p.title })),
      overlaySent: overlaySent.slice(),
      order: order.slice(),
      loginWins: loginRecs.slice(),
      loginWin: loginRecs[0] || null,
      cookiesOnDisk: fs.existsSync(path.join(userData, 'Partitions')),
      accessPerms: accessPerms(),
      appMenu: appMenuCalls.slice(),   // 0.14.0 EB-3
      ...actOut,
    };
    process.stdout.write(`\n${JSON.stringify(result)}\n`);
    await exitClean(0);
  }
  if (fetchMode) {
    await waitFor(() => handlers['engine:fetch-start']);
    out.managedRoot = managedRoot;
    out.manifestShas = { whisper: fetchManifest.items.filter((i) => i.group === 'whisper').map((i) => i.sha256) };   // 0.10.0 LS-3 で要約の組を外した
    // 起動のときの照らし（何も取り込んでいないので候補は無い）が済み、画面へ今の写しを送るのを待ってから押す
    await waitFor(() => sent.some(([ch]) => ch === 'engine:fetch-progress'));
    out.statusBefore = handlers['engine:status']();
    out.fetchStart = await handlers['engine:fetch-start']({}, {});
    // 取り込みの途中で記録を始めようとする（文字起こしの組はまだ。未設定の文に「取り込み中」）
    out.startDuring = await handlers['meeting:toggle']();
    // 組（0.10.0 LS-3 から文字起こしだけ）がそろって切り替わり、係が止まって（省電力の抑止を外して）、文字起こしエンジンが起動し、
    // 切り替えた後の写し（組を「使える」と言う進み具合）が届くのを待つ
    await waitFor(() => switchedAfter(/^文字起こしが使えるようになりました。/, 'w') && power.some(([k]) => k === 'stop') && spawns.length);
    await sleep(100);
    out.seq = seq;
    out.atReady = atReady;
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.progress = sent.filter(([ch]) => ch === 'engine:fetch-progress').map(([, p]) => p && p.state);
    out.lastProgress = sent.filter(([ch]) => ch === 'engine:fetch-progress').map(([, p]) => p).pop() || null;
    out.power = power.slice();
    out.spawns = spawns.slice();
    out.engineStatus = handlers['engine:status']();
    out.engineFetchStatus = await handlers['engine:fetch-status']();
    out.installed = JSON.parse(fs.readFileSync(path.join(managedRoot, 'installed.json'), 'utf8'));
    out.hits = fetchSet.hits().map((h) => h.id);
    out.pause = await handlers['engine:fetch-pause']();
    out.openDir = await handlers['engine:open-dir']();
    out.opened = opened.slice();
    out.savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    const elog = path.join(userData, 'engine.log');
    out.engineLog = fs.existsSync(elog) ? fs.readFileSync(elog, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
    await fetchSet.close();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.15.1 GV-2（--win32）: whenReady の後で Windows と読ませ、System32 を 14.51 の偽の DLL のある一時フォルダに向ける
  function toWin32() {
    const s32 = path.join(tmp, 'Windows-GPU𠮷', 'System32');
    fs.mkdirSync(s32, { recursive: true });
    for (const d of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']) fs.writeFileSync(path.join(s32, d), peWithVersion(14, 51, 36247, 0));
    process.env.SystemRoot = path.dirname(s32);
    process.env.windir = path.dirname(s32);
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  }
  if (win32Flag && !managedMode) { await ipcReadyP; toWin32(); }
  if (managedMode) {
    // 照らしは本物のファイルの読み（イベントループを回す）。受け口を付けた手番の直後のマイクロタスクの今は、まだ照らし終えていない
    await ipcReadyP;
    out.statusChecking = handlers['engine:status']();
    out.spawnsBeforeVerify = spawns.length;
    out.managedRoot = managedRoot;
    if (win32Flag && !noVcRuntime) toWin32();   // 0.15.1 GV-2
    if (noVcRuntime) {
      // whenReady（トレイ・貼り付け・窓）は今の OS のまま済んだ。照らし終える前に、ランタイムの無い Windows にする
      const winDir = path.join(tmp, 'Windows-空𠮷');
      fs.mkdirSync(winDir);   // System32 は作らない（DLL は exe のフォルダにも System32 にも無い）
      process.env.SystemRoot = winDir;
      process.env.windir = winDir;
      if (process.platform !== 'win32') Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    }
    // 起動のときの照らしの途中に、60 秒ごとの見回り（releaseIdleEngines）が来る。照らしの結果を待ち、二重に照らさない（Task 14）
    out.ticksDuringCheck = ticks.length;
    for (const t of ticks) t();
    // 照らし終えるのを待つ
    await waitFor(() => !/確かめています/.test(handlers['engine:status']().whisper));
    // --slow-load: 画面の読み込みはここで終わる（読み込み中に送った分は lost。main が読み終えるのを待って送る分は、ここで届く）
    out.lostWhileLoading = lost.map(([ch, p]) => (ch === 'app:notice' ? p : ch));
    finishLoad();
  }
  if (crashMode) {
    // 文字起こしエンジンが 0xC0000135 で落ちた後（--crash・--crash-ok）
    const elogFile = path.join(userData, 'engine.log');
    const elog = () => (fs.existsSync(elogFile) ? fs.readFileSync(elogFile, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []);
    const noticed = (re) => sent.some(([ch, p]) => ch === 'app:notice' && re.test(p));
    if (crashMode === 'broken') {
      // 照らし直して使うのをやめ、取り直し、照らし直してから使い直す。切り替えた後の写しまで待つ（0.10.0 LS-3 で要約の組を外した）
      await waitFor(() => noticed(/^文字起こしが使えるようになりました。/) && switchedAfter(/^文字起こしが使えるようになりました。/, 'w') && spawns.length >= 2);
      await sleep(100);
    } else {
      // 照らし直して合う: 組は使い続け、［起動テスト］で起動し直せる
      await waitFor(() => elog().some((l) => l.includes('落ちた後に取り込んだファイルを照らし直しました')));
      await sleep(100);
      out.engineStatusAfterCrash = handlers['engine:status']();
      out.fetchStatusAfterCrash = await handlers['engine:fetch-status']();
      out.testAfterCrash = await handlers['app:test']();
    }
    out.seq = seq;
    out.atBroken = atBroken;
    out.atReady = atReady;
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.hits = fetchSet.hits().map((h) => h.id);
    out.spawns = spawns.slice();
    out.verifyCalls = verifyCalls;
    out.engineStatus = handlers['engine:status']();
    out.engineFetchStatus = await handlers['engine:fetch-status']();
    out.engineLog = elog();
    await fetchSet.close();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  await waitFor(() => handlers['meeting:toggle']);
  // 0.9.0 O-1: 起動の直後に画面と同じ口で読む設定（前の位置の直しが、画面の最初の settings:get より前に済んでいるか: F18）
  const settingsGetAtStart = pillSettings ? await handlers['settings:get']() : null;
  // 第2a1回 M-3: 画面と同じ役 app の口で読む（main はもう page:get を中継しない）。DB を使えなければ null
  // D263: 文字起こしの方法は sttText、要約の経路は routeText。議事録の上の行の並びとして1つにして返す
  const pageRouteText = async (id) => { let r = null; try { r = await appCall('page.get', { id }); } catch (_) { r = null; } return r && r.page ? wayLines(r.page) : null; };
  // ページの形（議事録の場面の出力。第2a1回 M-3 で id・title・recovered を足した）
  const pageOut = async (p) => {
    const page = store.getPage(p.id);
    return {
      id: p.id, title: page.title, recovered: Boolean(page.recovered),
      summaryError: page.summaryError, summaryWait: page.summaryWait === true,
      segments: store.getTranscript(p.id).map((s) => ({ text: s.text, failed: Boolean(s.failed) })),
      meetingType: page.meetingType, typeAuto: page.typeAuto, actionStat: page.actionStat,
      route: page.route, routeText: await pageRouteText(p.id), citeStat: page.citeStat || null,
      blocks: (page.blocks || []).map((b) => ({ type: b.type, cites: Array.isArray(b.cites) ? b.cites.length : 0 })),
      todos: (page.blocks || []).filter((b) => b.type === 'todo').map((b) => ({ text: b.text, assignee: b.assignee || '', due: b.due || '', dueRaw: b.dueRaw || '' })),
      // 0.11.0 M-3: 要約のブロックの文と印（足すだけ。上の blocks の形は変えない）
      sumBlocks: (page.blocks || []).map((b) => ({ type: b.type, text: b.text, mark: b.mark, unconfirmed: b.unconfirmed, citeState: b.citeState, cites: Array.isArray(b.cites) ? b.cites.length : 0, ...(b.level !== undefined ? { level: b.level } : {}) })),   // 0.13.0 ED-3: 見出しの段
      autoType: page.autoType, autoSlot: page.autoSlot, quality: page.quality, stateLog: page.stateLog, memo: page.memo,
      memoDoc: page.memoDoc,   // 0.14.0 MB-3: メモの行（無ければ出ない）
      // 0.11.0 Q-3: 画面の役で読んだ qualityView（DB が作る欄）・DB の行に qualityView が書かれていないか
      viewQuality: await (async () => { try { const g = await appCall('page.get', { id: p.id }); return g && g.page ? g.page.qualityView : undefined; } catch (_) { return undefined; } })(),
      rawHasQualityView: (() => { const raw = store.rawPage(p.id); return Boolean(raw && Object.hasOwn(raw, 'qualityView')); })(),
      // 0.12.0 SP-3a: 発言の時刻・長さ・入口（DB の extra）と、ページの長さ・止めていた時間の印
      segs: store.getTranscript(p.id).map((s) => ({ id: s.id, atMs: s.atMs, durationMs: s.durationMs, text: s.text, src: s.src, parts: s.parts, failed: Boolean(s.failed) })),
      durationSec: page.durationSec, pauses: page.pauses || [],
    };
  };
  if (idleMode) {
    // 記録しない。起動の片付け（取り消しの残り → 下書きの復旧 → meeting.settle）が済むのを待つ
    await waitFor(() => trace.some((t) => (t.kind === 'ack' || t.kind === 'fail') && t.cmd === 'meeting.settle'), 15000);
    await sleep(100);
    // 第1d2回 M-3: 起動の片付けの後に、PC の中だけの待ち行列とそのページを置く
    if (extraQueueLate === 'localonly' || extraQueueLate === 'cloud') {
      const lateLocal = extraQueueLate === 'localonly';
      const startedAt = Date.now() - 300000;
      const dir = path.join(userData, 'data', 'segbuf', String(startedAt));
      fs.mkdirSync(dir, { recursive: true });
      const wav = path.join(dir, '1.wav');
      fs.writeFileSync(wav, toneWav(3));
      const pageId = `plate${startedAt}`;
      latePageId = pageId;
      await dbClient.call('meeting.recover', { pageId, segments: [{ id: 's1', atMs: 0, durationMs: 3000, text: '（復旧中: 文字起こし待ち）', failed: true }],
        page: { title: `${titleAt(startedAt)}（復旧）`, date: '2026-10-20', durationSec: 3, memo: '', blocks: [], createdAt: new Date(startedAt).toISOString(), recovered: true,
          route: { stt: { cloud: 0, local: 0, provider: 'openai' }, localOnly: lateLocal }, summaryError: '' } });
      fs.writeFileSync(path.join(dir, 'recovery.json'), JSON.stringify({ pageId, items: [{ id: 's1', wav, durationMs: 3000 }], retry: false, localOnly: lateLocal }));
    }
    // 0.13.2 LN-5（PQ4）: --extra-queue-late=held … 3回失敗して自動では試さなくなった区間（held）・失敗した区間（tries 1）・止まった区間と、音声の無い区間の待ち行列
    // 0.13.2 点検の直し（重要 1）: --extra-queue-late=held-all … 3つの区間がどれも 3回失敗して自動では試さなくなった（held）待ち行列
    if (extraQueueLate === 'held' || extraQueueLate === 'held-all') {
      const all = extraQueueLate === 'held-all';
      const startedAt = Date.now() - 300000;
      const dir = path.join(userData, 'data', 'segbuf', String(startedAt));
      fs.mkdirSync(dir, { recursive: true });
      const w = (n) => { const f = path.join(dir, `${n}.wav`); fs.writeFileSync(f, toneWav(3)); return f; };
      const pageId = `plate${startedAt}`;
      latePageId = pageId;
      const segs = [
        { id: 's1', atMs: 0, durationMs: 3000, text: '（この区間の認識に失敗: 見本。音声は残してあります）', failed: true },
        { id: 's2', atMs: 3000, durationMs: 3000, text: all ? '（この区間の認識に失敗: 見本。音声は残してあります）' : '（この区間の認識に失敗: 見本）', failed: true },
        { id: 's3', atMs: 6000, durationMs: 3000, text: all ? '（この区間の認識に失敗: 見本。音声は残してあります）' : '（音はありましたが、文字になりませんでした）', failed: true },
      ];
      await dbClient.call('meeting.recover', { pageId, segments: segs,
        page: { title: `${titleAt(startedAt)}（復旧）`, date: '2026-10-20', durationSec: 9, memo: '', blocks: [], createdAt: new Date(startedAt).toISOString(), recovered: true,
          route: { stt: { cloud: 0, local: 0, provider: 'openai' }, localOnly: false }, summaryError: '' } });
      const H = { tries: 3, held: true };
      fs.writeFileSync(path.join(dir, 'recovery.json'), JSON.stringify({ pageId, retry: true, localOnly: false, items: all
        ? [{ id: 's1', wav: w(1), durationMs: 3000, ...H }, { id: 's2', wav: w(2), durationMs: 3000, ...H }, { id: 's3', wav: w(3), durationMs: 3000, ...H }]
        : [{ id: 's1', wav: w(1), durationMs: 3000, ...H }, { id: 's2', wav: w(2), durationMs: 3000, tries: 1 }, { id: 's3', wav: w(3), durationMs: 3000 },
          { id: 's4', wav: path.join(dir, 'gone.wav'), durationMs: 3000 }] }));
    }
    // 0.13.2 LN-5（LA4・PQ4）: --retranscribe … 置いた待ち行列のページの残り（page:pending）を聞き、［もう一度文字起こし］（page:retranscribe）を押して、
    // 待ち行列が無くなるか 10 秒まで待ち、out.pendingBefore・out.retranscribe・out.afterRetranscribe（{ pages, engineLog, relayCalls, pending, pendingAfter }）に写す
    if (retranscribe && latePageId) {
      out.pendingBefore = await handlers['page:pending']({}, { id: latePageId });
      const seen0 = pendingSeen.length;
      // 0.13.2 点検の直し 4: --retranscribe-during-tick … 見回り（クラウドだけの回）を中継の答えを 300 ミリ秒遅らせて回し始め、その回が区間を送っている途中で押す。
      // 見回りの済むのを待ってから、中継の答えを元に戻す
      let tickRun = null;
      if (retranscribeDuringTick) {
        relayLocal.setFront('lag-stt');
        tickRun = keptTick();
        await waitFor(() => engineLogLines().includes('文字起こし待ち: 始めた（patrol）') && relayPaths.includes('/v1/audio/transcriptions'), 5000);
      }
      out.retranscribe = await handlers['page:retranscribe']({}, { id: latePageId });
      if (tickRun) { await tickRun; relayLocal.setFront(''); }
      const qn = () => listFiles(userData).filter((f) => /^data\/segbuf\/[^/]+\/recovery\.json$/.test(f)).length;
      // 0.13.2 点検の直し（重要 1）: --retranscribe-ticks は、押した回が止まる（page:pending の running: false）までを待つ（待ち行列は残る）
      await waitFor(() => qn() === 0 || (retranscribeTicks > 0 && pendingSeen.slice(seen0).some((p) => p.id === latePageId && !p.running)), 10000);
      await sleep(200);
      // 0.15.0 PH-2 直し 2（計画 docs/plans/2026-11-03-150.md の R20。CI run 41689878468 の test ubuntu）: 待ち行列のファイルが消えた後も、回した回が
      // 終わる（page:pending の running: false を窓へ送る）までは止まりかけ。込んだ CI の台では 200 ミリ秒で足りないので、その知らせも待つ（足すだけ）
      await waitFor(() => pendingSeen.slice(seen0).some((p) => p.id === latePageId && !p.running), 5000);
      out.afterRetranscribe = { pages: store.listPages().map((p) => ({ id: p.id, segments: store.getTranscript(p.id).map((x) => ({ id: x.id, text: x.text, failed: Boolean(x.failed) })) })),
        engineLog: engineLogLines(), relayCalls: relayPaths.slice(), pending: pendingSeen.slice(), pendingAfter: await handlers['page:pending']({}, { id: latePageId }), queues: qn() };
      // 0.13.2 点検の直し（重要 1）: --retranscribe-ticks=<n> … 押した回が止まった後に見回りを n 回呼び、増えた中継への文字起こしの要求・知らせと、
      // ディスクの待ち行列（recovery.json の区間の { id, held }）を out.afterTicks に写す（押した印が見回りに残って held を外さないか）
      if (retranscribeTicks > 0) {
        const queueNow = () => listFiles(userData).filter((f) => /^data\/segbuf\/[^/]+\/recovery\.json$/.test(f))
          .map((f) => JSON.parse(readUser(f).toString('utf8')).items.map((it) => ({ id: it.id, held: it.held === true, tries: it.tries })));
        const r0 = relayPaths.length;
        const n0 = sent.filter(([ch]) => ch === 'app:notice').length;
        const queueBefore = queueNow();
        for (let k = 0; k < retranscribeTicks; k++) { await keptTick(); await sleep(100); }
        await sleep(200);
        out.afterTicks = { queueBefore, queue: queueNow(), relayAdded: relayPaths.slice(r0), noticesAdded: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p).slice(n0),
          engineLog: engineLogLines() };
      }
    }
    if (keptTickN) {
      // 待ち行列が落ち着く（クラウドで送れる待ち行列の区間が文字になる）まで待つ（PC の中だけの区間は残る）。起動の復旧が回っている間の
      // 見回りは何もしないので、見回りの前にも待つ
      // （--extra-queue-late=cloud のページは、見回りが送れない形にした場面なので待たない。見回りは済むまで await する）
      const settledCloud = () => store.listPages().every((p) => { const pg = store.getPage(p.id); return (pg.route && pg.route.localOnly) || (extraQueueLate === 'cloud' && p.id.startsWith('plate')) || store.getTranscript(p.id).every((x) => !x.failed); });
      await waitFor(settledCloud, 5000);
      await sleep(100);
      if (relaySeq) await relayLocal.setAnswer(relaySeq[0]);   // 第1d2回 M-3 の点検: 見回りの前の中継の答え方
      // 点検の直し（2026-10-25。R35）: 見回りは起動の復旧が回っている間は何もしない（engine.log の「文字起こし待ち: 見回り（…・running）」）。
      // 決まった時間（100ms）待つだけだと、CI の機械が混んだときに見回りが2回とも空振りし、F2 の「保留の行は1行」を見張る変異 op-hold-log-once が
      // 生き残った（CI run 40184873051 の mutate-3）。空振りした見回りは数えず、少し待って呼び直す（見回りの「なぜ」は変わったときだけ書かれるので、
      // 最後の見回りの行が running なら今も回っている）
      const lastWatch = () => { const l = engineLogLines().filter((x) => x.startsWith('文字起こし待ち: 見回り（')); return l.length ? l[l.length - 1] : ''; };
      for (let k = 0; k < keptTickN; k++) {
        for (let t = 0; t < 50; t++) { await keptTick(); if (!/・running）$/.test(lastWatch())) break; await sleep(100); }
      }
      await waitFor(settledCloud, 5000);
      await sleep(200);
    }
    out.pages = await Promise.all(store.listPages().map(pageOut));
    out.dataFiles = (() => { try { return fs.readdirSync(path.join(userData, 'data')).sort(); } catch (_) { return []; } })();   // 0.14.0 MB-3: data の直下の名前
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.engineLog = engineLogLines();
    out.requests = fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('inference'));
    if (relayLocal) { out.stt = relayLocal.stt.requests.slice(); out.relayCalls = relayPaths.slice(); }
    { const hb = readUser('history.json'); out.historyText = hb ? hb.toString('utf8') : null; }   // 0.15.1 ND-2: 前の音声入力の履歴のファイル（main は読まない・書かない）
    if (noticesFlag) {   // 0.22.3 売る前の直し
      await waitFor(() => engineLogLines().some((l) => l.includes('ライセンスの写し')), 10000).catch(() => {});
      const nf = path.join(managedRoot, 'THIRD-PARTY-NOTICES.txt');
      out.engineLog = engineLogLines();
      out.noticesText = fs.statSync(nf).isFile() ? fs.readFileSync(nf, 'utf8') : null;
      out.windows = sent.length;
    }
    if (retiredSum) {   // 0.10.0 LS-4
      await waitFor(() => engineLogLines().some((l) => l.startsWith('要約のエンジンを消す')) || readUser('settings.json').toString('utf8').includes('"retiredSumNotified": true'), 10000).catch(() => {});
      await sleep(WRITE_SETTLE_MS);
      out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
      out.engineLog = engineLogLines();
      out.savedSettings = JSON.parse(readUser('settings.json').toString('utf8'));
    }
    if (pillSettings) {
      await sleep(WRITE_SETTLE_MS);   // まとめ書き（350ms）が済んでから写す
      const t = readUser('settings.json');
      Object.assign(out, { settings: t ? t.toString('utf8') : null, settingsBefore, settingsGet: settingsGetAtStart, engineLog: engineLogLines() });
    }
    process.stdout.write(`\n${JSON.stringify(m3Out(out))}\n`);
    await exitClean(0);
  }
  // 第1c回 A-4 の出力（--stt のとき）。segbuf の下に recovery.json と WAV が残っているか
  const segbufLeft = () => {
    const root = path.join(userData, 'data', 'segbuf');
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch (_) { return { queue: false, wav: false }; }
    let queue = false; let wav = false;
    for (const d of dirs) {
      let names = [];
      try { names = fs.readdirSync(path.join(root, d)); } catch (_) { continue; }
      if (names.includes('recovery.json')) queue = true;
      if (names.some((n) => /\.wav$/i.test(n))) wav = true;
    }
    return { queue, wav };
  };
  const claudeLines = () => {
    const t = fs.existsSync(claudeLog) ? fs.readFileSync(claudeLog) : null;
    return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  };
  const codexLines = () => {
    const t = fs.existsSync(codexLog) ? fs.readFileSync(codexLog) : null;
    return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  };
  const elogLines = () => { const t = readUser('engine.log'); return t ? t.toString('utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : []; };
  // 0.9.4 S-3: 待ち行列（recovery.json）・区間の WAV・偽の whisper の区間の要求・偽の llama の要求の数・議事録の写し
  const queueFilesNow = () => listFiles(userData).filter((f) => /^data\/segbuf\/[^/]+\/recovery\.json$/.test(f));
  const queueNow = () => queueFilesNow().map((f) => { try { return JSON.parse(readUser(f).toString('utf8')); } catch (_) { return null; } });
  const segWavFiles = () => listFiles(userData).filter((f) => /^data\/segbuf\/.*\.wav$/i.test(f));
  const segRequests = () => fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('inference') && !/probe=true/.test(l)).length;
  // 作った要約の数（0.10.0 LS-2 で意図して直した: 要約は Claude Code だけなので、偽の llama の要求に偽の claude の -p を足して数える）
  const chatCount = () => fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('chat #')).length + claudeLines().filter((c) => c.kind === 'p').length;
  // 0.10.0 LS-2: main が画面へ送る summary:running（走っている要約のページ）の最後が空 = 要約の走りが一度は始まって終わった
  const summaryRunDone = () => { const r = sent.filter(([ch]) => ch === 'summary:running'); return r.length > 0 && Array.isArray(r[r.length - 1][1]) && r[r.length - 1][1].length === 0; };
  const snapPages = () => store.listPages().map((p) => ({ id: p.id, summaryError: store.getPage(p.id).summaryError,
    segments: store.getTranscript(p.id).map((x) => ({ text: x.text, failed: Boolean(x.failed) })) }));
  // 引き金を1回引き、復旧の記録の行（止めました・保留）か待ち行列が無くなるのを 3 秒まで待つ（何も起きない引き金は 3 秒で写す）
  // 0.16.0 の CI 直し（計画 docs/plans/2026-11-04-160.md の R112。run 42735635201 の mutate-3 の元のままの赤）: 記録の行（保留）は回が終わる前に
  // 書かれ、その後に page.get などを待つ。込んだ台では前の回が終わらないうちに次の引き金（設定の保存）を引き、「回している途中」で捨てられて
  // 3 秒待ち切った（2回目の引き直しが tries 2 のまま）。引く前と記録の後に、回が終わる（page:pending の running: false。PH-2 直し 2 の R20 と
  // 同じ知らせ）まで待つ（足すだけ）
  const recoveryIdle = () => {
    const ids = store.listPages().map((p) => p.id);
    return waitFor(() => ids.every((id) => !handlers['page:pending']({}, { id }).running), 5000);
  };
  const recoverOnce = async (pull, mid) => {
    await recoveryIdle();
    const log0 = elogLines().length;
    const req0 = segRequests();
    const sent0 = sent.length;
    const runAt0 = (sent.filter(([ch]) => ch === 'summary:running').pop() || [null, []])[1] || [];
    await pull();
    if (mid) await mid(log0);
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      if (elogLines().slice(log0).some((l) => /^復旧の文字起こしを(止めました|保留)/.test(l)) || !queueFilesNow().length) break;
      await sleep(50);
    }
    await recoveryIdle();
    await sleep(200);
    // 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR22）: summaryStarts … この引き金の間に要約の走りを始めた数（summary:running の知らせで、走るページが増えた回）
    let starts = 0;
    let prev = runAt0.length;
    for (const [ch, ids] of sent.slice(sent0)) if (ch === 'summary:running' && Array.isArray(ids)) { if (ids.length > prev) starts++; prev = ids.length; }
    return { pages: snapPages(), queue: queueNow(), wavs: segWavFiles(), requests: segRequests() - req0, log: elogLines().slice(log0), summaryStarts: starts };
  };
  // 画面に渡る経路の行（page:get の返事の routeText）と、最後の page:updated で送った routeText（第1c回 C-3）
  // 第2a1回 M-1（ST1）: ページの口は async（中身は await db.call）。答えを待ってから見る
  const lastUpdatedRouteText = () => {
    const u = sent.filter(([ch]) => ch === 'page:updated').pop();
    return u && u[1] && u[1].page ? wayLines(u[1].page) : null;
  };
  const sttOut = async () => {
    if (!fakeStt && !relayLocal) return;
    out.stt = (fakeStt || relayLocal.stt).requests.slice();
    if (relayLocal) {
      out.relayCalls = relayPaths.slice();
      out.relayLog = relayLocal.logs.slice();
      // 第1d回 A-11: 中継の口（偽の Access の前）が受けた要求の形（線の上の Cookie に CF_Authorization があるか・Authorization の見出し・X-Requested-With）
      out.relayWire = relayLocal.received.map((x) => ({ path: x.path, cookie: /(?:^|;\s*)CF_Authorization=/.test(String(x.headers.cookie || '')),
        authorization: 'authorization' in x.headers, xrw: String(x.headers['x-requested-with'] || '') }));
      out.loginWins = loginRecs.slice();
    }
    out.netHosts = netHosts.slice();
    if (tidyFake) out.tidy = { requests: tidyFake.requests.slice(), waits: tidyWaits.slice() };   // 0.14.0 DQ-3
    out.balloons = balloons.slice();
    out.decrypts = decrypts;
    const sec = readUser('secrets.json');
    out.secretsRaw = sec ? sec.toString('utf8') : null;
    const left = segbufLeft();
    out.recoveryKept = left.queue && left.wav;
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.engineLog = elogLines();
    out.spawns = spawns.slice();
    out.savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    out.pages = await Promise.all(store.listPages().map(async (p) => {
      const page = store.getPage(p.id);
      return {
        summaryError: page.summaryError, route: page.route, routeText: await pageRouteText(p.id),
        segments: store.getTranscript(p.id).map((x) => ({ text: x.text, failed: Boolean(x.failed) })),
        keys: store.getTranscript(p.id).map((x) => Object.keys(x).sort()),   // 第1d2回 M-2
      };
    }));
  };
  // 送り直し（復旧の待ち行列）が済むか、残して止まるまで待つ（--stt・--after-retry のとき）
  const recoverySettled = () => elogLines().some((l) => /復旧の文字起こしを(保留|止めました)/.test(l)) || !segbufLeft().queue;
  if (recoverMode && (fakeStt || relayLocal)) {
    const recovered = () => { const p = store.listPages()[0]; return p ? store.getTranscript(p.id) : []; };
    // 済んだ（成功した区間がある・待ち行列が片付いた）か、残して止まった（保留・止めました）まで
    // CI の直し（run 39583796615 の Windows の OL2）: 復旧のページは DB に入った後、main が答えを受けてから下書きを消し、同じ手番で recovery.json を
    // 書く。下書きが残っている間の「待ち行列が無い」は「まだ書いていない」なので、済んだと読まない（下書きの復旧に失敗したら、そこで終わり）
    const draftTaken = () => !draftNames().length || elogLines().some((l) => /^下書き（.+）の復旧に失敗/.test(l));
    await waitFor(() => store.listPages().length > 0 && draftTaken() && (recovered().some((x) => !x.failed) || recoverySettled()));
    await sleep(100);
    await sttOut();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.9.0 O-2: 録音を始めた直後の録音バーの画面と利用者の手（旗が無ければ何もしない。頭の注釈の --panel-size ほか）
  const panelAct = async () => {
    out.overlayBounds = overlayBounds;
    out.overlayForms = overlayForms;
    if (!out.overlaySent) out.overlaySent = overlaySent;   // 音声入力の場面の出力にも録音の始めの合図を入れる
    if (!(panelSizeFlag || dragTo || cursorTo || hidePanelMode || hoverPanel || selfMove)) return;
    const ov = wins[0];
    const p = { boundsAtStartList: overlayBounds.slice() };
    out.panel = p;
    // 0.9.0 O-4: 横の形の間にカーソルを窓の中へ（見張りを始めていない・送らないことを見る）
    const centerOfPanel = () => { const b = ov.getBounds(); return { x: b.x + Math.floor(b.width / 2), y: b.y + Math.floor(b.height / 2) }; };
    if (hoverPanel) {
      cursorAt = centerOfPanel();
      if (hoverFn) hoverFn();
      await sleep(200);
      p.hover = { horizontal: { sent: hoverSent.slice(), intervals: hoverIntervals.length } };
      cursorAt = { x: 0, y: 0 };
    }
    const settingsNow = () => { const b = readUser('settings.json'); return b ? b.toString('utf8') : null; };
    const sendSize = () => listeners['overlay:size']({}, { ...panelSizeFlag });
    await sleep(120);   // main が自分で置いた直後（80ms）の move は数えないので、録音の始めの置き直しから間を置く
    if (cursorTo) cursorAt = { ...cursorTo };
    if (dragTo) {
      const before = settingsNow();
      const [w, h] = ov.getSize();
      const [x0, y0] = ov.getPosition();
      const x1 = Math.round(dragTo.x - w / 2); const y1 = Math.round(dragTo.y - h / 2);
      const n0 = overlayBounds.length;
      const steps = dragSteps ? 3 : 1;
      for (let i = 1; i <= steps; i++) {
        ov.setPosition(Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps));
        ov.emit('move');
        if (dragSteps && i === 2 && panelSizeFlag) sendSize();
      }
      p.duringDrag = overlayBounds.length - n0;
      ov.emit('moved');
      p.afterMoved = overlayBounds.slice(n0);
      await sleep(WRITE_SETTLE_MS);   // まとめ書き（350ms）の後に読む
      p.settingsChanged = settingsNow() !== before;
      try { p.slotAfter = JSON.parse(settingsNow()).pillSlot; } catch (_) { p.slotAfter = null; }
      // 本体の画面へ送った置き場所の知らせ（O-2・O-4 の点検の直し: 画面の欄を今の値にする。読み込み中で届かなかったものも数える）
      p.patched = [...lost, ...sent].filter(([ch]) => ch === 'settings:patched').map(([, x]) => x);
    }
    if (selfMove) {
      const before = settingsNow();
      const n0 = overlayBounds.length;
      ov.emit('move');
      ov.emit('moved');
      await sleep(WRITE_SETTLE_MS);
      p.selfMove = overlayBounds.length - n0;
      p.settingsChanged = settingsNow() !== before;
    }
    if (panelSizeFlag && !dragSteps) {
      const n0 = overlayBounds.length;
      sendSize();
      sendSize();
      p.afterSize = overlayBounds.slice(n0);
    }
    // 0.9.0 O-4: 縦の形にした後のカーソルの出入りと、隠した後（見張りが止まる）
    if (hoverPanel) {
      const hv = p.hover;
      hv.intervals = hoverIntervals.length;
      const n0 = hoverSent.length;
      const tick = () => { if (hoverFn) hoverFn(); };
      cursorAt = centerOfPanel(); tick(); tick();
      cursorAt = { x: 5, y: 5 }; tick(); tick();
      hv.sent = hoverSent.slice(n0);
      const cleared0 = hoverCleared;
      listeners['overlay:hide-panel']({});
      cursorAt = centerOfPanel(); tick(); await sleep(300);
      cursorAt = { x: 5, y: 5 }; tick();
      hv.afterHide = hoverSent.slice(n0);
      hv.cleared = hoverCleared > cleared0;
    }
    // 0.9.0 O-4: 隠す・出し直す（頭の注釈の --hide-panel）
    if (hidePanelMode) {
      const trayLabels = () => trayItems.filter((i) => i && i.label).map((i) => i.label);
      const snap = () => ({ panelHidden: handlers['meeting:status']().panelHidden, tray: trayLabels(), calls: panelCalls.slice() });
      const h = {};
      p.hide = h;
      listeners['overlay:hide-panel']({});
      h.afterHide = snap();
      if (hidePanelMode === 'show') {
        h.show = await handlers['panel:show']({});
        h.afterShow = snap();
      } else if (hidePanelMode === 'error') {
        listeners['audio:error']({}, { message: 'マイクが見つかりません' });
        await sleep(50);
        h.afterError = snap();
        process.stdout.write(`\n${JSON.stringify(out)}\n`);
        await exitClean(0);
      } else if (hidePanelMode === 'next') {
        // 0.15.1 ND-2 で意図して変えた: 音声入力の取り消しと次の音声入力を、議事録の破棄と次の議事録（画面と同じ meeting:discard・meeting:toggle）にした
        await handlers['meeting:discard']();
        await sleep(20);
        h.afterCancel = snap();   // G-2（統合）: 録音していない間の meeting:status の panelHidden
        await handlers['meeting:toggle']();
        await sleep(20);
        h.afterNext = snap();
      }
    }
  };
  // 0.15.1 ND-2（D114）: 音声入力を1回（--dictate・--dictate-twice）の場面は、音声入力と一緒に消した（会議の場面に乗せ替えた: 計画の F154）
  if (recoverMode) {
    // 復旧の文字起こしが済むのを待つ
    const recovered = () => { const p = store.listPages()[0]; return p ? store.getTranscript(p.id) : []; };
    // 下書きが片付く（復旧の頼みの返事が来た）まで待つ（第2a1回 M-3: 締め済みのページの下書きは知らせずに片付ける）
    // 上限は 15 秒（下書きが残ったときに、呼び手の見張り（25 秒）より前に結果を出して、テストの確かめの文で赤にする: M-3 の点検）
    await waitFor(() => recovered().some((x) => !x.failed) && !draftNames().length, 15000);
    out.recovered = recovered().map((x) => ({ text: x.text, failed: Boolean(x.failed) }));
    out.pages = await Promise.all(store.listPages().map(pageOut));
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    m3Out(out);
    out.spawns = spawns;
    const elog = path.join(userData, 'engine.log');
    out.engineLog = fs.existsSync(elog) ? fs.readFileSync(elog, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  if (repairMode) {
    // 壊れていた組の取り直しと、照らし直した後の切り替えと、切り替えた後の写しを待つ（0.10.0 LS-3 で要約の組を外した）
    await waitFor(() => switchedAfter(/^文字起こしが使えるようになりました。/, 'w') && spawns.length);
    await sleep(100);
    out.seq = seq;
    out.atReady = atReady;
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.hits = fetchSet.hits().map((h) => h.id);
    out.spawns = spawns.slice();
    out.engineStatus = handlers['engine:status']();
    out.engineFetchStatus = await handlers['engine:fetch-status']();
    const elog = path.join(userData, 'engine.log');
    out.engineLog = fs.existsSync(elog) ? fs.readFileSync(elog, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
    await fetchSet.close();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  if (managedMode === 'tamper' || noVcRuntime || verifyThrows || (noEngine && !noEngineScene && !netSeq)) {
    // 使えない組は使わない。記録も始めない（区間を送らずに終える）
    await sleep(300);
    // 0.22.0 AUDIT A6-7・A6-8（--fetch-steps。頭の注釈）: 取り込みの欄の手順を順に呼び、手順ごとの「選んだ」・係の状態・installed.json を残して終える
    if (fetchSteps) {
      const instFile = path.join(localAppData, 'natsu', 'engine', 'installed.json');
      const inst = () => { try { const o = JSON.parse(fs.readFileSync(instFile, 'utf8')); return { consent: o.consent, autoConsent: o.autoConsent, declined: o.declined }; } catch (_) { return null; } };
      const fetchState = async () => (await handlers['engine:fetch-status']()).state;
      out.fetchSteps = [{ step: 'boot', chosen: handlers['engine:status']().chosen, state: await fetchState(), installed: inst() }];
      for (const [k, ...a] of fetchSteps) {
        if (k === 'decline') await handlers['engine:fetch-decline']({});
        else if (k === 'start') await handlers['engine:fetch-start']({}, a[0]);
        else if (k === 'meeting') await handlers['meeting:toggle']();
        else if (k === 'wait-state') { const until = Date.now() + 5000; while (Date.now() < until && (await fetchState()) !== a[0]) await sleep(20); }
        else throw new Error(`mainrun: --fetch-steps の手順 ${k} が読めない`);
        await sleep(30);
        out.fetchSteps.push({ step: k, chosen: handlers['engine:status']().chosen, state: await fetchState(), installed: inst(), active: Boolean(handlers['meeting:status']().active) });
      }
      out.engineLog = elogLines();
      process.stdout.write(`\n${JSON.stringify(out)}\n`);
      await exitClean(0);
    }
    out.engineStatus = handlers['engine:status']();
    out.engineFetchStatus = await handlers['engine:fetch-status']();
    out.start = await handlers['meeting:toggle']();
    out.test = await handlers['app:test']();
    out.spawns = spawns.slice();
    await sleep(100);
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);   // 第1d2回 M-1: 始めた会議の知らせ（「未設定」の語が無いか）
    if (managedMode === 'tamper') {
      // 60 秒ごとの見回りを 2 回呼ぶ。壊れた組は、取り直されるか触られるまで照らし直さない（Task 14）
      out.noticesBeforeTicks = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
      out.verifyCallsBeforeTicks = verifyCalls;
      out.ticks = ticks.length;
      for (let k = 0; k < 2; k++) { for (const t of ticks) t(); await sleep(150); }
      out.verifyCallsAfterTicks = verifyCalls;
      out.noticesAfterTicks = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
      out.spawnsAfterTicks = spawns.slice();
    }
    if (noVcRuntime) {
      // 情報システムの担当がランタイムを入れた（System32 に 14.51 の DLL を置く）。NaTsu を起動し直さずに［起動テスト］を押す
      const s32 = path.join(process.env.SystemRoot, 'System32');
      fs.mkdirSync(s32);
      for (const d of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']) fs.writeFileSync(path.join(s32, d), peWithVersion(14, 51, 36247, 0));
      out.engineStatusBeforeRetest = handlers['engine:status']();
      out.testAfterInstall = await handlers['app:test']();
      out.engineStatusAfterInstall = handlers['engine:status']();
      out.spawnsAfterInstall = spawns.slice();
    }
    if (gpuSet || oldSet) Object.assign(out, gpuOut());   // 0.15.1 GV-2
    // 終わりの片付け（一時フォルダを消す）は今の OS のままで行う
    Object.defineProperty(process, 'platform', { value: REAL_PLATFORM, configurable: true });
    const elog = path.join(userData, 'engine.log');
    out.engineLog = fs.existsSync(elog) ? fs.readFileSync(elog, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  if (runTest) out.test = await handlers['app:test']();
  // 0.10.0 C-2: Claude デスクトップへの MCP の登録の場面（--mcp-steps。頭の注釈）。手順を順に行い、出力して終える
  if (mcpSteps) {
    await sleep(50);
    out.bootConfigs = claudeConfigsNow();   // 0.10.1 CD-4: 起動の後（手順の前）の設定ファイル
    out.ipc = [];
    out.snaps = {};
    const CH = { status: 'mcp:status', register: 'mcp:register', unregister: 'mcp:unregister',
      'gpt-status': 'mcp:chatgpt-status', 'gpt-register': 'mcp:chatgpt-register', 'gpt-unregister': 'mcp:chatgpt-unregister' };   // 0.22.2 Task C
    for (const step of mcpSteps) {
      const [k, ...a] = step;
      if (Object.hasOwn(CH, k)) out.ipc.push([CH[k], handlers[CH[k]] ? await handlers[CH[k]]({}) : 'no-such-channel']);
      else if (k === 'files') out.snaps[a[0]] = claudeConfigsNow();
      else if (k === 'gpt-files') out.snaps[a[0]] = codexConfigNow();   // 0.22.2 Task C
      else if (k === 'gpt-mode') process.env.FAKE_CODEX_MCP = a[0];
      // 0.10.1 点検の直し: Claude のフォルダを隠す・戻す（見つけた場所が無い noclaude の押しを作る）
      else if (k === 'claude-hide') fs.renameSync(claudeDirs[a[0]], `${claudeDirs[a[0]]}.hidden`);
      // 0.10.1 2回目の点検の直し: 次の N 回の Claude の設定ファイルの読み（readFileSync）を EBUSY にする（先に見る読みだけが掴まれた形）
      else if (k === 'claude-busy-reads') claudeBusyReads.left = a[0];
      else if (k === 'claude-show') fs.renameSync(`${claudeDirs[a[0]]}.hidden`, claudeDirs[a[0]]);
      else if (k === 'save') { const st = await handlers['settings:get'](); out.ipc.push(['settings:save', await handlers['settings:save']({}, { ...st, ...a[0] })]); await sleep(WRITE_SETTLE_MS); }
      else if (k === 'sleep') await sleep(a[0]);
      // 0.22.3 SU-C・SU-F: トレイの項目を押す・本体の窓の様子を snaps に・✕・時計を進める・更新の見回りを呼ぶ
      else if (k === 'tray') { const it = trayItems.find((x) => x && x.label === a[0]); if (!it) throw new Error(`トレイに ${a[0]} が無い`); it.click(); await sleep(50); }
      else if (k === 'win') out.snaps[a[0]] = { show: wins[1].opts.show, visible: wins[1].isVisible(), maximizeCalls, calls: mainWinCalls.slice(), wins: wins.length, notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p), winState: winStateText() };
      else if (k === 'load') { finishLoad(); await sleep(30); }   // --slow-load と一緒に。読み終えてから送る知らせのため
      else if (k === 'resize-main') { wins[1].emit('resize', {}); await sleep(WRITE_SETTLE_MS); }
      else if (k === 'close-main') { out.closes = [...(out.closes || []), pressClose()]; await sleep(30); }
      else if (k === 'clock') advanceClock(a[0]);
      else if (k === 'update-next') updateNext = a[0];
      else if (k === 'peek-next') peekNext = a[0];
      else if (k === 'paper') out.mcpPaper = (readUser('data/natsu.mcp-app') || null) && readUser('data/natsu.mcp-app').toString('utf8');
      else if (k === 'ext-file') out.extFile = (readUser('claude/NaTsu.mcpb') || null) && readUser('claude/NaTsu.mcpb').toString('base64');
      else if (k === 'old-tick') { const from = sent.length; for (const t of oldMcpTicks) await t(); out.oldTold = [...(out.oldTold || []), ...sent.slice(from).filter(([ch]) => ch === 'mcp:ext-seen').map(([, p]) => p)]; }
      else if (k === 'old-tick-go') { for (const t of oldMcpTicks) t(); }
      else if (k === 'before-quit') { appEvents.emit('before-quit', { preventDefault() {} }); }
      else if (k === 'mcp-server') {
        const D = require(path.join(ROOT, 'src', 'mcp', 'door'));
        for (let i = 0; i < 200 && !D.readDoor(path.join(userData, 'data')); i += 1) await sleep(50);
        const { mcpRun } = require('./mcprun');
        const m = mcpRun({ dataDir: path.join(userData, 'data'), env: { NATSU_MCP_EXT: a[0] } });
        for (const [i, method] of a[1].entries()) { m.send({ jsonrpc: '2.0', id: i + 1, method, params: {} }); await m.next(); }
        await sleep(500);
        await m.close();
      }
      else if (k === 'update-tick') { for (const t of updateTicks) await t(); await sleep(30); }
      else if (k === 'update-tick2') { await Promise.all(updateTicks.flatMap((t) => [t(), t()])); await sleep(30); }   // 0.22.6 UN-A: 見回りが重なる
      else if (k === 'update-apply') { out.ipc.push(['update:apply', await handlers['update:apply']({ sender: wins[1].webContents }, '')]); }   // 0.22.6 UN-B: 本体の窓から当てる
      else if (k === 'reload-main') { wins[1].webContents.emit('did-finish-load'); await sleep(30); }   // 0.22.6 UN-B: 画面の読み込み直し
      // 0.10.0 LN-4: 2つ目の起動（Windows がリンクで NaTsu を起こした）と、引数の付いた IPC
      else if (k === 'second-instance') { appEvents.emit('second-instance', {}, a[0], ''); await sleep(20); }
      else if (k === 'ipc-raw') out.ipc.push([a[0], handlers[a[0]] ? await handlers[a[0]]({}, a[1]) : 'no-such-channel']);
      // 0.18.0 CU-1: Claude の書き込み（MCP のプロセスと同じ扉の客 src/mcp/door.js で、DB のプロセスの扉へ頼む。役 mcp・actor claude）と、
      // DB の知らせを main の客の onEvent へ直に渡す（actor me・system の changed）。その後に本体の窓へ送ったもの（claude:wrote・pages:updated）を out.wrote に
      else if (k === 'claude-door' || k === 'db-event') {
        const from = sent.length;
        if (k === 'claude-door') {
          const D = require(path.join(ROOT, 'src', 'mcp', 'door'));
          for (let i = 0; i < 200 && !D.readDoor(path.join(userData, 'data')); i += 1) await sleep(50);   // DB の用意と扉の紙を待つ（10 秒まで）
          out.ipc.push(['door', await D.callDoor({ dataDir: path.join(userData, 'data'), cmd: a[0], args: a[1], tx: D.newTx() })]);
        } else dbOnEvent(a[0]);
        await sleep(a[k === 'claude-door' ? 2 : 1] || 200);
        out.extSeen = (out.extSeen || 0) + sent.slice(from).filter(([ch]) => ch === 'mcp:ext-seen').length;   // 0.22.13: 拡張機能からつながった知らせの数
        (out.wrote = out.wrote || []).push(sent.slice(from).filter(([ch]) => ch === 'claude:wrote' || ch === 'pages:updated')
          .map(([ch, p]) => (ch === 'pages:updated' ? [ch, Array.isArray(p) ? p.map((x) => x && x.id) : null] : [ch, p])));
      }
      else throw new Error(`mainrun: --mcp-steps の手順 ${k} が読めない`);
    }
    await sleep(30);
    Object.assign(out, {
      claudeConfigs: claudeConfigsNow(), notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p), engineLog: elogLines(),
      settingsText: (readUser('settings.json') || '').toString('utf8'), dataDir: path.join(userData, 'data'), tasklistCalls, tickMs, protocolCalls,
      openedNow: opened.slice(), revealed,
      mainSent: sent.filter(([ch]) => ch === 'page:open-link'), mainWinCalls: mainWinCalls.slice(),
      qualityTrace: trace.filter((t) => t.kind === 'quality'),   // 0.18.0 AQ41
      winGuards: wins.map((w) => w.guarded === true),   // 0.22.0 AUDIT A2-2
      loginCalls, loginItem, relaunchOpts, updateTickN: updateTicks.length, updateSent: sent.filter(([ch]) => ch === 'update:available').map(([, p]) => p.version), updateChecks, updatePeeks,   // 0.22.3 SU
      ...launchOut(),   // 0.22.2 Task L（engineLog は上と同じ行）
      ...(codexMcpFlag ? { codexConfig: codexConfigNow(), codexCalls: codexLines() } : {}),   // 0.22.2 Task C
    });
    for (const dir of Object.values(claudeDirs)) { try { for (const n of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, n), 0o644); } catch (_) { /* 無ければ飛ばす */ } }
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.14.0 EB-5: 場面 open-link（画面の行のリンクを開く口。開くのは決まった頭だけ・NaTsu のリンクはページを開く・開かなければ記録に符号だけ）
  if (openLinkCalls) {
    out.openLink = [];
    for (const url of openLinkCalls) out.openLink.push(await handlers['app:open-link']({}, url));
    await sleep(50);
    out.external = external.slice();
    out.linkSent = sent.filter(([ch]) => ch === 'page:open-link').map(([, p]) => p);
    out.engineLog = engineLogLines();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.9.2 I-1: 場面 open-help（ヘルプセンターを開く口。記録しない）
  if (openHelpCalls) {
    out.openHelp = [];
    for (const args of openHelpCalls) out.openHelp.push(await handlers['app:open-help']({}, ...args));
    await sleep(50);
    out.external = external.slice();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }

  // 0.9.3 M-2〜M-5: 会議の検出の場面（--mic-feed。頭の注釈）。手順を順に行い、出力して終える
  if (micSteps) {
    await sleep(30);
    out.ipc = [];
    out.snaps = {};
    const lastKid = () => micKids[micKids.length - 1];
    const isActive = () => Boolean(handlers['meeting:status']().active);
    // 0.13.2 LN-1（LR14）: 止める・終えるは、待機に戻ったうえで締めの呼び出しの数と答え（ack・fail）の数が同じになるまで待つ。main は締めの返事を
    // 待たずに待機に戻る（F9）ので、!isActive() だけでは CI が混むと締めの書き込みの前にページを読んでいた。締めを呼ばない場面（取り消し）は 0 と 0
    const finalizeN = (kinds) => trace.filter((t) => t.cmd === 'meeting.finalize' && kinds.includes(t.kind)).length;
    const finalized = () => !isActive() && finalizeN(['call']) === finalizeN(['ack', 'fail']);
    const overlayAsks = () => sent.filter(([ch]) => ch === 'overlay:level-ask').length;   // 0.9.3 M-5: 録音バーへ聞いた数
    // 0.13.2 点検の直し 2: 起動の片付け（startupWork）が済んだか。下書きの復旧（recoverDraftIfAny）が返ると、同じ手番で meeting.settle を頼む
    const settledNow = () => trace.some((t) => t.kind === 'call' && t.cmd === 'meeting.settle');
    let later = null;   // --hold-ack の ipc-later が持つ答え
    // ハラスメントチェックの置き場の中（会議ごとの区間の数・印の有無）
    const hcRoot = path.join(userData, 'data', 'hc');
    const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch (_) { return null; } };
    const hcFiles = () => { const all = ls(hcRoot); return all && all.filter((n) => /^[0-9a-f]{16}/.test(n)).map((id) => ({ id, segs: (ls(path.join(hcRoot, id)) || []).filter((n) => /^\d+\.hc$/.test(n)).length, names: ls(path.join(hcRoot, id)) })); };
    const hcWaits = {
      segs: (n) => (hcFiles() || []).some((m) => m.segs >= n),
      meetings: (n) => (hcFiles() || []).length === n,
    };
    for (const step of micSteps) {
      const [k, ...a] = step;
      if (k === 'release-ack') { if (holdAck) holdAck.release(); await sleep(15); }
      else if (k === 'ipc-later') {
        // 受け口は同じ手番で呼ぶ（meeting:start は受け口から meetingStarting += 1 まで同期で進む）。答えは待たない
        const [ch, ...args] = a;
        later = handlers[ch] ? Promise.resolve(handlers[ch]({}, ...args)).then((r) => [ch, r]) : Promise.resolve([ch, 'no-such-channel']);
        await sleep(15);
      } else if (k === 'ipc-join') {
        const ch = later ? null : 'なし';
        const got = later ? await Promise.race([later, sleep(JOIN_WAIT_MS).then(() => null)]) : null;
        if (!got) {
          process.stderr.write(`mainrun: ipc-join: ${JOIN_WAIT_MS / 1000} 秒待っても ${ch || micSteps.find((x) => x[0] === 'ipc-later')[1]} の答えが無い（--hold-ack を放し忘れ？）\n`);
          process.exit(4);
        }
        out.ipc.push(got);
        later = null;
        await sleep(30);
      }
      else if (k === 'line') { const kid = lastKid(); if (kid) kid.stdout.emit('data', Buffer.from(`${a[0]}\n`)); await sleep(15); }
      else if (k === 'sleep') await sleep(a[0]);
      else if (k === 'clock') advanceClock(a[0]);
      else if (k === 'exit') { const kid = lastKid(); if (kid) kid.emit('exit', a[0] === undefined ? 1 : a[0], null); await sleep(30); }
      else if (k === 'start') { out.ipc.push(['start', await handlers['meeting:toggle']()]); await sleep(30); }
      else if (k === 'stop') {
        out.ipc.push(['stop', await handlers['meeting:toggle']()]);
        listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
        await waitFor(finalized, 15000);
        await sleep(50);
      }
      // 0.9.4 D-1: 会議のホットキー（始める・止める）・トレイの［議事録の記録を開始］・録音バーの［停止］（overlay:confirm）
      else if (k === 'hotkey-meeting') { const st = await handlers['settings:get'](); await shortcuts[st.meetingHotkey](); await sleep(30); }
      else if (k === 'tray-start') { const it = trayItems.find((i) => i && i.label === '議事録の記録を開始'); if (it) it.click(); await sleep(30); }
      else if (k === 'bar-stop') { listeners['overlay:confirm']({}); await sleep(30); }
      else if (k === 'finish') { listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true }); await waitFor(finalized, 15000); await sleep(50); }
      else if (k === 'app-call') out.ipc.push([a[0], await appCall(a[0], { id: store.listPages()[0].id, ...a[1] })]);   // 画面と同じ口で、初めの議事録に DB の命令
      // 0.14.0 EK-6 直し2（R201）: 送り手の窓を決めて IPC を呼ぶ（'overlay' 録音バー・'main' 本体の窓）。答えは out.ipc へ
      else if (k === 'ipc-from') {
        const [who, ch, ...rest] = a;
        const args = JSON.parse(JSON.stringify(rest), (_k, x) => (x === '@page' ? store.listPages()[0].id : /^@attend\d$/.test(x) ? out.ipc.filter(([c]) => c === 'attend:get')[x.slice(7)][1].key : x));   // 初めの議事録の ID・n 番目の attend:get の会議の印
        const w = who === 'overlay' ? wins[0] : wins[1];
        const ev = { sender: w && w.webContents };
        if (handlers[ch]) out.ipc.push([ch, await handlers[ch](ev, ...args)]);
        else if (listeners[ch]) { listeners[ch](ev, ...args); out.ipc.push([ch, 'sent']); }
        else out.ipc.push([ch, 'no-such-channel']);
        await sleep(30);
      }
      // 0.15.1 ND-2: a[1] は送らないキーの並び（画面が保存で送らない前の音声入力のキー）
      else if (k === 'save') { const st = { ...(await handlers['settings:get']()) }; for (const key of a[1] || []) delete st[key]; out.ipc.push(['save', await handlers['settings:save']({}, { ...st, ...a[0] })]); await sleep(30); }
      else if (k === 'ipc') {
        const [ch, ...args] = a;
        if (handlers[ch]) out.ipc.push([ch, await handlers[ch]({}, ...args)]);
        else if (listeners[ch]) { listeners[ch]({}, ...args); out.ipc.push([ch, 'sent']); }
        else out.ipc.push([ch, 'no-such-channel']);
        await sleep(30);
      } else if (k === 'theme') { nativeTheme.shouldUseDarkColors = Boolean(a[0]); nativeTheme.emit('updated'); await sleep(15); }
      else if (k === 'live') { listeners['meeting:live-shown']({}, Boolean(a[0])); await sleep(15); }
      else if (k === 'cursor') cursorAt = { x: a[0], y: a[1] };
      else if (k === 'quit') { appEvents.emit('before-quit', { preventDefault() {} }); appEvents.emit('will-quit', {}); await sleep(30); }
      else if (k === 'session-end') { for (const w of wins) w.emit('session-end', {}); await sleep(30); }   // 0.15.1 ND-2: Windows の書き出しの合図
      // 0.13.0（RDY-4 の確かめが負荷の下で揺れた直し）: 議事録のページが n 件 DB に入るまで待つ（締めの書き込みは DB の側で後から終わる。stop の後すぐ読むと 0 件のことがある）
      else if (k === 'wait-pages') await waitFor(() => store.listPages().length >= a[0], 15000);
      // 0.15.1 ND-2: 会議の区間を1つ送り（a[0] 秒の音。既定 2）、片付く（pending が 0）まで待つ
      else if (k === 'seg') {
        listeners['audio:segment']({}, { buffer: new Uint8Array(audioWav(a[0] || 2)), durationMs: (a[0] || 2) * 1000, final: false });
        await sleep(30);
        await waitFor(() => !handlers['meeting:status']().pending, 15000);
      }
      // 0.15.1 ND-2（F153）: 画面の［コピー］（clipboard:copy）。Windows の常駐の口を通るかを見るため、呼んだ手番の同期の間だけ process.platform を win32 と読ませる
      // （copyPrivate は同期の間に常駐の口を起こして copy の行を書き、その後で待つ）
      else if (k === 'copy') {
        const was = process.platform;
        Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
        let pr;
        try { pr = handlers['clipboard:copy']({}, a[0]); } finally { Object.defineProperty(process, 'platform', { value: was, configurable: true }); }
        out.ipc.push(['copy', await pr]);
        await sleep(30);
      }
      // 0.15.1 ND-2（F148）: 本体の窓の閉じるボタン（close の事象。偽の確かめは［キャンセル］を返す）。out.closes に preventDefault の回数
      else if (k === 'close-main') {
        let prevented = 0;
        wins[1].emit('close', { preventDefault() { prevented += 1; } });
        (out.closes = out.closes || []).push(prevented);
        await sleep(30);
      }
      else if (k === 'wait-show') await waitFor(() => nudgeWins.length > 0 && nudgeWins[0].nudge.calls.filter((c) => c === 'showInactive').length >= a[0], 5000);
      // 0.13.2 LN-4: ログインの窓が n 個できるまで待つ・閉じた窓が n 個になるまで待つ・ネットワークを替える・見回りを1回・開いているログインの窓を利用者が × で閉じる
      else if (k === 'wait-login') { await waitFor(() => loginRecs.length >= a[0], 5000); await sleep(20); }
      else if (k === 'wait-login-closed') { await waitFor(() => loginRecs.filter((r) => r.closed).length >= a[0], 5000); await sleep(50); }
      else if (k === 'online') { netUp = Boolean(a[0]); await sleep(15); }
      else if (k === 'tick') { await keptTick(); await sleep(30); }
      // 0.13.2 点検の直し 2: 起動の片付け（下書きの復旧の後の meeting.settle の頼み）まで待つ
      else if (k === 'wait-settled') { await waitFor(settledNow, 20000); await sleep(30); }
      // 0.13.2 LN-5（LR13）: 止めた後の最後の空の区間を送り、待機に戻るまでだけ待つ（締めの答えは待たない）・締めの答えまで待つ
      else if (k === 'final-only') { listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true }); await waitFor(() => !isActive(), 15000); }
      else if (k === 'wait-finalized') { await waitFor(finalized, 15000); await sleep(50); }
      else if (k === 'login-close') { const w = loginWinsList.filter((x) => !x.destroyed).pop(); if (w) w.close(); await sleep(50); }
      else if (k === 'main-emit') { const [on, ev, arg] = a; (on === 'web' ? wins[1].webContents : wins[1]).emit(ev, arg); await sleep(15); }   // 本体の窓か、その webContents の事象
      else if (k === 'minimize') { wins[1].minimized = true; wins[1].emit('minimize'); await sleep(15); }
      // 0.15.1 ND-2（D114）: 音声入力の手順（dictate-in-natsu・dictate・dictate-cancel）と、口述の整えの手順（tidy・tidy-release・wait-tidy・tidy-time-up・wait-dict-end）・
      // NaTsu の中の音声入力の手順（loading・relay-answer・ipc-later）は、音声入力と一緒に消した
      else if (k === 'snap') {
        out.snaps[a[0]] = { spawns: micSpawns.length, kills: micKills, active: isActive(), nudgeCalls: nudgeWins.length ? nudgeWins[0].nudge.calls.length : 0, asks: overlayAsks(), sentN: mainSentAll.length, notes: notifications.length,
          logins: loginRecs.length, settled: settledNow() };   // 0.13.2 LN-4: その時までに作ったログインの窓の数（点検の直し 2: 起動の片付けが済んだか）
        // 0.13.0 RDY-1: 下書きのファイルの名前と最初の下書きのメモと種類・DB へ送った命令の名前（中身は入れない）・meeting:status の active と prep
        const drafts = store.draftFiles();
        const d0 = drafts.length ? store.readDraftFile(drafts[0]) : null;
        const dv = d0 && d0.state === 'ok' && d0.value ? d0.value : null;
        const st = handlers['meeting:status']();
        Object.assign(out.snaps[a[0]], { drafts, draft: dv ? { memo: dv.memo, meetingType: dv.meetingType === undefined ? null : dv.meetingType, ...(dv.memoDoc !== undefined ? { memoDoc: dv.memoDoc } : {}), ...(dv.asked !== undefined ? { asked: dv.asked } : {}), ...(dv.attendees !== undefined ? { attendees: dv.attendees } : {}) } : null,
          dbSent: trace.filter((t) => t.kind === 'call' || t.kind === 'send').map((t) => t.cmd), status: { active: Boolean(st.active), prep: st.prep === undefined ? 'none' : st.prep },
          liveMemo: { memo: st.memo, memoDoc: st.memoDoc } });   // 0.14.0 MB-3: 下書きのメモの行（あるときだけ）・meeting:status の録音中のメモ
        // 0.13.0 ED-5（RF9・決めたこと 32）: その時に Escape が全体のホットキーに付いているか
        out.snaps[a[0]].escape = registered.has('Escape');
        // 0.15.1 ND-2: 登録しているキー・トレイの項目（名前と押せるか）とツールチップ・眠らせない印が付いているか・出た確かめの数
        const powerOn = new Set();
        for (const ev of power) { if (ev[0] === 'start') powerOn.add(ev[2]); else powerOn.delete(ev[1]); }
        Object.assign(out.snaps[a[0]], { keys: [...registered].sort(), tray: trayItems.filter((i) => i && i.label).map((i) => [i.label, i.enabled !== false]), tip: trayTip, icon: trayIcon,
          panelHidden: Boolean(handlers['meeting:status']().panelHidden), powerOn: powerOn.size > 0, dialogsN: dialogs.length + syncDialogs.length, relayN: relayPaths.length });
      }
      // 0.13.0 ED-5（RF9）: 本体の窓へ focus・窓から blur（偽の窓の isFocused を合わせてから事象を出す。--main-unfocused と組む）
      else if (k === 'focus-main' || k === 'blur-main') { const mw = wins[1]; mw.focused = k === 'focus-main'; mw.emit(k === 'focus-main' ? 'focus' : 'blur'); await sleep(15); }
      // 0.12.1 LV-3: 一時停止（画面と同じ meeting:set-paused。偽の録音バーが答える）・n 番目の偽の Windows の知らせを押す
      else if (k === 'pause') { out.ipc.push(['pause', await handlers['meeting:set-paused']({}, Boolean(a[0]))]); await sleep(40); }
      else if (k === 'click-notice') { const n = noticeObjs[a[0]]; if (n) n.emit('click', {}); await sleep(30); }
      else if (k === 'dialog-answer') dialogAnswer = a[0];                                   // 'hold' なら ['dialog-free', n] まで答えない
      else if (k === 'dialog-free') { answerDialog(a[0]); await sleep(60); }
      else if (k === 'ipc-held') { const [ch, ...args] = a; handlers[ch]({ sender: wins[1].webContents }, ...args).then((r) => out.ipc.push([ch, r])); await sleep(30); }   // 答えを待たずに進む
      else if (k === 'hc-key') { const on = registered.has('Alt+K'); (out.hcKeys = out.hcKeys || []).push(on); if (on) { shortcuts['Alt+K'](); await sleep(60); } }   // 近道のキー（登録していれば押す）
      else if (k === 'hc-tick') { for (const t of hcTicks) await t(); }
      else if (k === 'hc-asked') {   // 判定を a[0] 回頼むまで、見回りをくり返す（会議の締めと要約が済む時刻は PC の速さで変わるので、決まった時間を待たない）
        const n = () => (fs.existsSync(claudeLog) ? fs.readFileSync(claudeLog, 'utf8').split('\n').filter((l) => l.includes('"kind":"hc"')).length : 0);
        const until = Date.now() + 15000;
        while (n() < a[0] && Date.now() < until) { for (const t of hcTicks) await t(); await sleep(50); }
        if (n() < a[0]) out.hcTimeout = ['asked', a[0]];
      }
      else if (k === 'ipc-later-hc') { for (const t of hcTicks) t(); await sleep(600); }   // 見回りを起こし、待たずに進む
      else if (k === 'hc-wait') { if (!await waitFor(() => hcWaits[a[0]](a[1]), 15000)) out.hcTimeout = a; await sleep(30); }
      else if (k === 'raw-seg') listeners['audio:segment']({}, { buffer: new Uint8Array(audioWav(a[0])), durationMs: a[0] * 1000, final: Boolean(a[1]) });
      else if (k === 'tray-discard') { const it = trayItems.find((i) => i && i.label === '議事録を破棄'); if (it) it.click(); await sleep(60); }
      else if (k === 'hc-files') (out.hcFiles = out.hcFiles || []).push(hcFiles());
      else if (k === 'discard') { out.ipc.push(['discard', await handlers['meeting:discard']()]); await sleep(30); }
      // 0.12.1 点検の直し 3: main の客の次の1回のその命令（cmd）を断る（締めの後の pages.list が投げた形）
      else if (k === 'db-fail') { const c = dbClient; const call = c.call; c.call = function (cmd, ...rest) { if (cmd === a[0]) { c.call = call; return Promise.reject(Object.assign(new Error('偽の失敗'), { code: 'test' })); } return call.call(this, cmd, ...rest); }; }
      else throw new Error(`mainrun: --mic-feed の手順 ${k} が読めない`);
    }
    await sleep(30);
    Object.assign(out, {
      micSpawns, micKills, restartDelays, nudge: nudgeWins.length ? nudgeWins[0].nudge : null, nudgeWindows: nudgeWins.length,
      mainProtect: mainProtect.slice(), mainWinCalls: mainWinCalls.slice(), mainSentAll: mainSentAll.filter(([ch]) => !/^(db:|update:)/.test(ch)), engineLog: elogLines(),
      notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p), settingsText: (readUser('settings.json') || '').toString('utf8'),
      // 0.10.0 K-1: 議事録のページの経過（stateLog）
      pageStateLogs: store.listPages().map((p) => ({ id: p.id, stateLog: (store.getPage(p.id) || {}).stateLog || null })),
      active: isActive(), status: handlers['meeting:status'](), overlayAsks: overlayAsks(),
      // 0.12.1 LV-3: 偽の Windows の知らせ（閉じたか）・議事録の所要時間と一時停止の印
      notifications: noticeObjs.map((n) => ({ title: n.o.title, body: n.o.body, closed: Boolean(n.closed) })), notifyClosed,
      pageDur: store.listPages().map((p) => { const pg = store.getPage(p.id) || {}; return { id: p.id, durationSec: pg.durationSec, pauses: pg.pauses || [] }; }),
      loginWins: loginRecs.map((r) => ({ ...r })),   // 0.13.2 LN-4
      external: external.slice(),   // 0.14.0 EB-5 直し（R209）: shell.openExternal に渡した住所（["ipc-from", 窓, 'app:open-link', 住所] の場面）
      // 0.14.0 DQ-3: 偽の整えの口が受けた要求・main の整えの待ちの時計の ms・録音バーへ送った overlay:phase
      tidy: tidyFake ? { requests: tidyFake.requests.slice(), waits: tidyWaits.slice(), sttPosts: relayPaths.filter((x) => x === '/v1/audio/transcriptions').length } : null, overlayPhases: sent.filter(([ch]) => ch === 'overlay:phase').map(([, p]) => p),
      // 0.13.0 RDY-1: 議事録のページのメモと種類
      pageMemos: store.listPages().map((p) => { const pg = store.getPage(p.id) || {}; return { id: p.id, memo: pg.memo, meetingType: pg.meetingType === undefined ? null : pg.meetingType, ...(pg.memoDoc !== undefined ? { memoDoc: pg.memoDoc } : {}), ...(pg.asked !== undefined ? { asked: pg.asked } : {}), ...(pg.attendees !== undefined ? { attendees: pg.attendees } : {}) }; }),   // 0.14.0 MB-3: メモの行
      // 0.13.2 LN-1（LR14）: 締めの後の形（題名・meeting.phase）
      pageFinal: store.listPages().map((p) => { const pg = store.getPage(p.id) || {}; return { id: p.id, title: pg.title, phase: pg.meeting && pg.meeting.phase ? pg.meeting.phase : null }; }),
      // 0.15.1 ND-2: 全体のキーの登録の順・Escape の付け外し・常駐の口へ送った行・クリップボードへ書いた文・録音バーへ送った overlay:start・中継へ送った道・
      // main が受ける IPC の名前・利用者の前の音声入力のファイル（起動の前と終わり）
      panelCalls: panelCalls.slice(), registerLog: registerLog.slice(), escapeLog: escapeLog.slice(), pasterLines: pasterLines.slice(), clipWrites: clipWrites.slice(), overlaySent: overlaySent.slice(),
      relayCalls: relayPaths.slice(), handles: Object.keys(handlers).sort(), ons: Object.keys(listeners).sort(),
      userKeepBefore, userKeep: userKeepBefore ? snapUserKeep() : null,
      hc: { root: ls(hcRoot), files: hcFiles(), setPaths, localAppData: process.env.LOCALAPPDATA, log: (() => { try { return fs.readFileSync(path.join(hcRoot, 'hc.log'), 'utf8').split('\n').filter(Boolean); } catch (_) { return null; } })(),
        appData: appDataDir, claude: fs.existsSync(claudeLog) ? fs.readFileSync(claudeLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [] }, dbCmds: trace.filter((t) => t.kind === 'call' || t.kind === 'send').map((t) => t.cmd), dialogs,
      pageSegs: store.listPages().map((p) => store.getTranscript(p.id).map((x) => x.text)),   // 0.15.1 ND-2: 議事録の区間の文
    });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 第1d回 A-9: 何もしていないときの取り込みと再起動（記録しない）
  if (restartDuring === 'idle') {
    await sleep(100);
    out.check = await handlers['update:check']();   // 0.22.0 AUDIT A2-3: 当てるのは確かめた更新だけ
    out.apply = await handlers['update:apply'](mainEv(), UPDATE_URL);
    out.restart = await handlers['app:restart']();
    Object.assign(out, { relaunches, relaunchDb, relaunchOpts, applyCalls, applyArgs, engineLog: elogLines() });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.22.0 AUDIT A2-3・A3-6・A3-9（--update-scene=guard）: 確かめる前・本体の窓でない送り手・画面が渡した別の住所と SHA-256・2回目の当て
  if (updateScene === 'guard') {
    await sleep(100);
    out.applyNoCheck = await handlers['update:apply'](mainEv(), UPDATE_URL);
    out.check = await handlers['update:check']();
    out.applyOther = await handlers['update:apply']({}, UPDATE_URL);
    out.applyMain = await handlers['update:apply'](mainEv(), 'https://example.invalid/other.zip', 'cd'.repeat(32));
    out.applyAgain = await handlers['update:apply'](mainEv(), UPDATE_URL);
    Object.assign(out, { applyCalls, applyArgs, engineLog: elogLines() });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 0.22.0 AUDIT A3-4（--update-scene=late）: 当て終えた後に会議を始めてから、再起動と当て直しを頼む（断る文が「次の起動で使われます」か）
  if (updateScene === 'late') {
    await sleep(100);
    out.check = await handlers['update:check']();
    out.apply = await handlers['update:apply'](mainEv(), UPDATE_URL);
    out.start = await handlers['meeting:toggle']();
    out.restart = await handlers['app:restart']();
    out.applyLate = await handlers['update:apply'](mainEv(), UPDATE_URL);
    Object.assign(out, { relaunches, applyCalls, applyArgs, engineLog: elogLines() });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 第1d回 A-9 の点検: 再起動を受けて DB を閉じている間（最大 DB_CLOSE_MS）に、会議（画面のボタン・ホットキー）を始めようとする（0.15.1 ND-2 で音声入力を外した）。
  // 始まると relaunch で録音が切れるので、始めないこと（out.startWhileClosing・meetingWhileClosing・overlayStartsWhileClosing）を見る
  if (restartDuring === 'closing') {
    await sleep(100);
    const restartP = handlers['app:restart']();
    await waitFor(() => releaseClose !== null, 5000);
    out.closeHeld = releaseClose !== null;
    const overlayStarts = () => sent.filter(([ch]) => ch === 'overlay:start').length;
    const o0 = overlayStarts();
    out.startWhileClosing = await handlers['meeting:toggle']();
    const st = await handlers['settings:get']();
    if (shortcuts[st.meetingHotkey]) await shortcuts[st.meetingHotkey]();
    out.meetingWhileClosing = Boolean(handlers['meeting:status']().active);
    out.overlayStartsWhileClosing = overlayStarts() - o0;
    out.hotkeysFound = Boolean(shortcuts[st.meetingHotkey]);   // 0.15.1 ND-2: 音声入力のキーは登録しない
    if (releaseClose) releaseClose();
    out.restart = await restartP;
    Object.assign(out, { relaunches, relaunchDb, applyCalls, engineLog: elogLines() });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  // 第1d回 A-9: 議事録の締めの返事（meeting.finalize）を偽の DB が止めている間に、再起動と取り込みを頼む。離した後にもう一度頼む
  if (restartDuring === 'finalizing') {
    out.start = await handlers['meeting:toggle']();
    listeners['audio:segment']({}, { buffer: new Uint8Array(toneWav(3)), durationMs: 3000, final: false });
    await sleep(50);
    out.stop = await handlers['meeting:toggle']();
    listeners['audio:segment']({}, { buffer: new Uint8Array(toneWav(2)), durationMs: 2000, final: true });
    await waitFor(() => trace.some((t) => t.kind === 'call' && t.cmd === 'meeting.finalize'), 15000);
    await sleep(100);   // 頼みが偽の DB に届いて、返事が止まっている
    const st = handlers['meeting:status']();
    out.stateHeld = !st.active ? 'idle' : st.finalizing ? 'meeting-finalizing' : 'meeting';
    out.restartHeld = await handlers['app:restart']();
    out.applyHeld = await handlers['update:apply'](mainEv(), UPDATE_URL);
    out.heldAcked = trace.some((t) => t.kind === 'ack' && t.cmd === 'meeting.finalize');   // 止めている間に返事が来ていない（場面の前提）
    utilFork.release();
    // 締めの返事（DB を閉じてしまったなら断り）が来るまで待つ
    await waitFor(() => trace.some((t) => (t.kind === 'ack' || t.kind === 'fail') && t.cmd === 'meeting.finalize'), 15000);
    // 要約（エンジンの無いこの場面では、すぐ理由を書いて終わる）まで待つ。要約中は summary で断るため。締めが断られたら待たない
    await waitFor(() => { const p = store.listPages()[0]; const page = p && store.getPage(p.id); return finalizeFailed() || Boolean(page && ((page.blocks && page.blocks.length) || page.summaryError || summaryRunDone())); }, 15000);
    await sleep(200);
    out.pages = (await Promise.all(store.listPages().map(pageOut))).map((p) => ({ id: p.id, segments: p.segments }));
    out.restartAfter = await handlers['app:restart']();
    Object.assign(out, { relaunches, relaunchDb, applyCalls, engineLog: elogLines() });
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }

  const wavs = process.env.NATSU_E2E_WAVS
    ? process.env.NATSU_E2E_WAVS.split(';').map((f) => ({ buf: fs.readFileSync(f), ms: Math.round((fs.statSync(f).size - 44) / 32) }))
    : Array.from({ length: segCount }, (_, i) => (blip ? { buf: blipWav(blipSec), ms: blipSec * 1000 } : { buf: toneWav(i ? 2 : 3, silent ? 0 : 8000), ms: segMsFlag || (i ? 2000 : 3000) }));
  // 0.9.4 の版を上げる commit で足した（CI run 39874347478 の test (ubuntu-latest) の D21）: 0.9.4 P-1 で「議事録は準備ができしだい作ります」（DB の用意を
  // 待つ文）を録音バーでなく本体の窓の知らせにしたので、DB の用意の前に会議を始めて止めると知らせの数が時間の具合で変わる。場面（scene）と同じく、
  // 始める前に DB の用意（ready・read-only か down）を待つ（--no-db-wait なら待たない。DB の用意の前の会議を試す場合）
  if (!flags.includes('--no-db-wait')) await waitFor(() => !['none', 'starting', 'migrating'].includes(dbState()), 15000);
  // 0.15.1 rv52 の直し（R51）: 起こしたエンジンが全部終わり、1 秒の間に新しく起こさないまで待つ（先読みの待ちが片付く）
  const settleWarm = async (min) => {
    const exits = () => elogLines().filter((l) => l.startsWith('文字起こしエンジンが終了しました')).length;
    for (let i = 0; i < 20; i++) {
      await waitFor(() => spawns.length >= min && exits() >= spawns.length, 15000);
      const n = spawns.length;
      await sleep(1000);
      if (spawns.length >= min && spawns.length === n && exits() >= n) return;   // rv54 の軽い 1（R53）: 時間切れの後も min に届くまで戻らない
    }
  };
  if (warmSettle) { await settleWarm(1); out.warmSpawns = [spawns.length]; }
  if (startWhenRecovering) await waitFor(() => fs.readFileSync(flog, 'utf8').split('\n').some((l) => l.startsWith('served ')), 15000);   // 0.18.1 PF-4
  // 0.21.0 EA-1（--auto-fetch）: 起動のときの自動の開始を2回（2回目は次の起動の形）。係が状態を知らせ、main が書き写すのを少し待つ
  if (autoFetchFlag) {
    await waitFor(() => autoFetchFn, 5000);
    autoFetchFn(); autoFetchFn();
    await sleep(100);
    out.autoFetch = { installed: JSON.parse(fs.readFileSync(path.join(autoFetchRoot, 'installed.json'), 'utf8')), status: await handlers['engine:fetch-status']() };
  }
  out.start = await handlers['meeting:toggle']();
  if (warmSettle) { await settleWarm(out.warmSpawns[0] + 1); out.warmSpawns.push(spawns.length); }
  if (oldSet && autoFetchFn) { autoFetchFn(); await sleep(50); }   // 0.15.1 GV-2: 記録中に起動のときの自動の取り込みを始める（係は記録が終わるまで待つ）
  // 0.9.0 B-2（--no-whisper-after-start）: 始めた直後に偽のモデルを消す（engineValid(whisperEng) が偽になる）
  if (noWhisperAfterStart) {
    if (process.env.NATSU_E2E_MODEL) throw new Error('--no-whisper-after-start は NATSU_E2E_MODEL と組めない（本物のモデルを消さない）');
    fs.rmSync(model, { force: true });
  }
  await panelAct();
  // 第1d回 A-8: 画面は会議が始まると録音中のタブを開き、main へ知らせる（--live-not-shown は開いていない形）
  if (listeners['meeting:live-shown']) listeners['meeting:live-shown']({}, !liveNotShown);
  if (reloadMain) wins[1].webContents.emit('did-start-loading');
  out.statusCloud = handlers['meeting:status']().cloud;   // C-3: 会議の状態の「クラウドで処理する PC か」（0.7.0 U-1 から: OpenAI の鍵があるときだけ true）
  // 第1d2回 M-1: 何も取り込んでいない PC の場面で会議が始まらなかった。区間を送らずに出して終える（ページを待たない）
  if (noEngineScene && !(out.start && out.start.ok)) {
    await sleep(100);
    await sttOut();
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.engineLog = elogLines();
    out.spawns = spawns.slice();
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  if (killMainAtBegin) {
    // 始めたときの写し（下書きの pageId の行）が DB に届くまで待ち、区間を送らずに main ごと落ちる。結果は出さない
    await waitFor(() => { const d = currentDraft(); return Boolean(d && typeof d.pageId === 'string' && peekDb((h) => h.getPage(d.pageId), null)); }, 15000);
    process.exit(3);
  }
  // 0.9.0 B-2（--net-seq）: 偽の時計を 1 秒ずつ進め、net.isOnline() の答えを並びのとおりにして watchOffline を呼ぶ
  const netT0 = Date.now();
  let netSec = 0;
  const netProblems = [];
  const netSegs = [];
  const netValueAt = (sec) => { let v = true; for (const [t, on] of netSeq || []) if (t <= sec) v = on; return v; };
  const netNote = (sec) => {
    const st = handlers['meeting:status']();
    const code = st && st.stt && st.stt.problem ? st.stt.problem.code : null;
    if (!netProblems.length || netProblems[netProblems.length - 1][1] !== code) netProblems.push([sec, code]);
    return code;
  };
  const netRunTo = (until) => {
    for (; netSec <= until; netSec++) {
      netUp = netValueAt(netSec);
      for (const f of offTicks) f(netT0 + netSec * 1000);
      netNote(netSec);
    }
  };
  const netEnd = netSeq ? netSeq[netSeq.length - 1][0] + 12 : 0;
  const firstOff = netSeq ? (netSeq.find(([, on]) => !on) || [0])[0] : 0;
  const netSegAt = (i) => (netSegAtFlag && Number.isFinite(netSegAtFlag[i]) ? netSegAtFlag[i] : firstOff + 5 + 5 * i);
  if (netSeq && !(out.start && out.start.ok)) {
    out.engineLog = elogLines();
    out.netProblems = netProblems;
    out.netSegs = netSegs;
    out.sttSeen = sttSeen.slice();
    out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
    out.notifications = notifications.slice();
    out.offlineWatch = { started: offTicks.length, cleared: offCleared };
    process.stdout.write(`\n${JSON.stringify(out)}\n`);
    await exitClean(0);
  }
  if (localOnlyFlag) {
    out.localOnly = await handlers['meeting:set-local-only']({}, true);
    const st = handlers['meeting:status']();
    out.statusLocalOnly = { localOnly: st.localOnly, cloud: st.cloud };
    out.statusNeedsSetup = st.needsSetup;   // 第1d2回 M-4
    // 下書き（draft.json）にも印が書かれたか（落ちて復旧した会議の送り直しも手元にするため）
    try { out.draftLocalOnly = JSON.parse(readUser('data/draft.json').toString('utf8')).localOnly; } catch (_) { out.draftLocalOnly = null; }
  }
  // 0.9.1 Q-4（--quiet-seq）: 字を順に行う（今の区間の並びの代わり）
  if (quietSeq) {
    const stopsSent = () => sent.filter(([ch]) => ch === 'overlay:stop').length;
    const settled = async () => { await sleep(30); await waitFor(() => handlers['meeting:status']().pending === 0, 15000); await sleep(30); };
    const sendSeg = (buf, final) => listeners['audio:segment']({}, { buffer: new Uint8Array(buf), durationMs: quietSegMs, final });
    const bufOf = (k) => (k === 's' ? toneWav(2, 0) : k === 'b' ? blipWav(3) : toneWav(2));
    out.quietTrace = [];
    let stopped = false;
    for (let i = 0; i < quietSeq.length && !stopped; i++) {
      const { k, ans, tok } = quietSeq[i];
      if ('stb'.includes(k)) {
        if (relayLocal) await relayLocal.setAnswer(ans);
        const s0 = stopsSent();
        sendSeg(bufOf(k), false);
        await settled();
        if (stopsSent() > s0) {
          // main が自分で止めた: 録音バーの代わりに最後の空の区間を送る
          out.quietStopAt = i;
          stopped = true;
          listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
        }
      } else if (k === 'T' || k === 'L') {
        // 0.12.1 LV-3（--quiet-mic。R2）: 偽の見張りに1行（T は mic teams:1・L は mic -）を書いて偽の時計を 2 秒進める。main が自分で止めたら、
        // 偽の時計を 10 分進めてから（0.9.1 がもう一度止めようとしないことを見る）最後の空の区間を送る
        const s0 = stopsSent();
        const kid = micKids[micKids.length - 1];
        if (kid) kid.stdout.emit('data', Buffer.from(`${k === 'T' ? 'mic teams:1' : 'mic -'}\n`));
        advanceClock(2000);
        await sleep(20);
        if (stopsSent() > s0) {
          out.quietStopAt = i;
          stopped = true;
          advanceClock(600000);
          await sleep(20);
          listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
        }
      } else if (k === 'S') {
        sendSeg(toneWav(2, 0), false);
        listeners['overlay:pause']({}, { paused: true });   // 区間を分ける前（segChain の次の番）に一時停止にする
        await settled();
        if (stopsSent() > 0 && !out.quietStopAt) out.quietStopAt = i;
      } else if (k === 'R') {
        listeners['overlay:pause']({}, { paused: false });
        await sleep(30);
      } else if (k === 'k') {
        out.keepGoing = await handlers['meeting:keep-going']();
      } else if (k === 'P') {
        listeners['overlay:pause']({}, { paused: true });
        await sleep(30);
        advanceClock(20 * 60000);
        listeners['overlay:pause']({}, { paused: false });
        await sleep(30);
      } else if (k === 'x' || k === 'X') {
        out.stop = await handlers['meeting:toggle']();
        stopped = true;
        if (relayLocal) await relayLocal.setAnswer('c');
        if (k === 'X') sendSeg(toneWav(2, 0), true);
        else listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
        await sleep(100);
      } else if (k === 'd') {
        out.seqAtDiscard = sent.filter(([ch]) => ch === 'overlay:phase' || ch === 'overlay:stop').length;
        out.discard = await handlers['meeting:discard']();
        await sleep(3500);   // 録音バーへの送り直し（3 秒）が残っていないことを見る
        Object.assign(out, { notifications: notifications.slice(), notifyClosed, engineLog: elogLines(),
          overlaySeq: sent.filter(([ch]) => ch === 'overlay:phase' || ch === 'overlay:stop').map(([ch, p]) => (ch === 'overlay:stop' ? { stop: true } : p)) });
        const st0 = handlers['meeting:status']();
        out.quietTrace.push({ i, tok, asked: Boolean(st0.quiet), active: Boolean(st0.active), stopping: Boolean(st0.stopping) });
        process.stdout.write(`\n${JSON.stringify(out)}\n`);
        await exitClean(0);
      }
      const st = handlers['meeting:status']();
      if (st.quiet && !out.quietText) out.quietText = st.quiet.text;
      out.quietTrace.push({ i, tok, asked: Boolean(st.quiet), active: Boolean(st.active), stopping: Boolean(st.stopping) });
    }
    if (!stopped) {
      out.stop = await handlers['meeting:toggle']();
      listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
    }
    wavs.length = 0;   // 今の区間の並びは回さない
  }
  // 0.12.0 SP-3a（--two-streams）: 偽の録音バーが2つの流れの区間を送る（頭の注釈）
  if (twoFx) {
    await runTwoStreams();
    wavs.length = 0;   // 今の区間の並びは回さない
  }
  async function runTwoStreams() {
    const fx = twoFx;
    const tick = Number(fx.tick) || 100;
    const runs = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).flatMap((tok) => {
      const mm = /^([v-])(\d+)$/.exec(tok);
      if (!mm) throw new Error(`mainrun: --two-streams の並び ${tok} が読めない`);
      return Array(Number(mm[2])).fill(mm[1] === 'v');
    });
    const frames = { mic: runs(fx.mic), loopback: runs(fx.sys) };
    const total = Math.max(frames.mic.length, frames.loopback.length);
    const amp = Number.isFinite(fx.amp) ? fx.amp : 8000;
    const quietAmp = Number(fx.quietAmp) || 0;
    const drift = Number(fx.drift) || 0;
    const lanes = { mic: { seg: 0, fr: [], t0: 0, first: true, src: 'mic', n: 0 }, loopback: { seg: 0, fr: [], t0: 0, first: true, src: 'loopback', n: 0 } };
    let sysAlive = fx.sysOk !== false;
    let sim = 0;
    let finalSent = false;
    let bad = Boolean(fx.badMeta);
    const two = { asks: 0, asksPaused: 0, cuts: 0, meetingLevel: 0, quietAsked: false, sent: [], finalWaitMs: twoFinalWaitMs };
    out.two = two;
    const segMsNow = () => { for (let k = overlaySent.length - 1; k >= 0; k--) { const pv = overlaySent[k]; if (typeof pv === 'number') return pv; if (pv && pv.segmentSec) return pv.segmentSec * 1000; } return 15000; };
    const wavOf = (fr, idx) => {
      const per = Math.round(16 * tick);
      const n = Math.max(fr.length * per, 3);
      const b = Buffer.alloc(44 + n * 2);
      b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii');
      b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
      b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
      b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
      for (let k = 0; k < fr.length * per; k++) {
        const a = fr[Math.floor(k / per)] ? amp : quietAmp;
        if (a) b.writeInt16LE(Math.round(a * Math.sin((2 * Math.PI * 220 * k) / 16000)), 44 + k * 2);
      }
      b.writeInt16LE(3, 44 + (n - 3) * 2); b.writeInt16LE(-3, 44 + (n - 2) * 2); b.writeInt16LE(idx, 44 + (n - 1) * 2);
      return b;
    };
    const textFor = (key, k, L) => {
      if (fx.silentText && fx.silentText[key]) return '';
      const said = (fx.say || []).find((x) => x.src === key && x.at >= L.t0 && x.at < L.t0 + L.fr.length * tick);
      if (said) return said.text;
      const list = fx.texts && Array.isArray(fx.texts[key]) ? fx.texts[key] : null;
      if (list && typeof list[k] === 'string') return list[k];
      if (fx.sentences) return key === 'mic' ? `わたしから一つ目の${k + 1}を話します。二つ目に予定を決めます。三つ目に担当を決めます。` : `そちら側の${k + 1}番を聞かせてください。工程も教えてください。`;
      // 流れごとに違う言い回し（既定の文どうしが回り込みに見えない: 文字の3つ組がほとんど重ならない）
      return key === 'mic' ? `わたしから${['見積', '在庫', '納期', '契約', '採用', '予算', '品質', '体制'][k % 8]}をご説明します${k + 1}`
        : `そちら側で${['売上', '工程', '発注', '保守', '研修', '広報', '設計', '監査'][k % 8]}はどうお考えでしょう${k + 1}`;
    };
    const send = (key, { last = false } = {}) => {
      const L = lanes[key];
      const fr = L.fr;
      const idx = streamTexts.push(textFor(key, L.n, L)) - 1;
      writeTags();
      L.n += 1;
      const buf = fr.length ? wavOf(fr, idx) : Buffer.alloc(0);
      const durationMs = Math.max(0, fr.length * tick - (fr.length ? drift : 0));
      const other = lanes[key === 'mic' ? 'loopback' : 'mic'];
      if (last) L.done = true;
      const final = last && Boolean(other.done) && !finalSent;
      if (final) finalSent = true;
      const voiced = fr.some(Boolean);
      const meta = bad && voiced ? { src: 'mic', seg: -5, t0: 'x', last: 'no' } : { src: key === 'loopback' ? 'loopback' : L.src, seg: L.seg, t0: fx.noT0 ? null : L.t0, last };
      if (voiced) bad = false;   // 壊すのは声のある最初の区間（無音の区間は1本の道でも除かれて行にならない）
      two.sent.push({ src: meta.src, seg: L.seg, t0: L.t0, durationMs, bytes: buf.length, last, final });
      listeners['audio:segment']({}, { buffer: new Uint8Array(buf), durationMs, final, meta });
      L.seg += 1; L.t0 = sim; L.fr = []; L.first = false;
      if (key === 'mic') L.src = sysAlive ? 'mic' : '';
    };
    const answer = (k) => (fx.badLevel && k % 2 ? [{ mic: 'x', sys: -1, warn: '', vMic: 1e9, vSys: 0, segMic: 1.5, segSys: -7, sysOk: 'yes' }, null, 'x', { mic: 0.1 }][k % 4 === 1 ? 0 : (k % 8 === 3 ? 1 : 3)] : {
      mic: 0.1, sys: sysAlive ? 0.1 : 0, warn: '',
      vMic: frames.mic[k] ? 0.2 : 0, vSys: sysAlive && frames.loopback[k] ? 0.2 : 0,
      segMic: lanes.mic.seg, segSys: sysAlive ? lanes.loopback.seg : -1, sysOk: sysAlive });
    lanes.loopback.done = !sysAlive;
    // PC の側の場面は、偽の whisper が口を開くまで待ってから録り始める（偽の時計は本物より速く進むので、起動の前に区間が届いてしまう）
    if (!relayMode) {
      // 0.22.0 AUDIT A2-1: 偽の whisper は合い言葉の道（最後に起こしたときの --request-path）の下だけで答える
      const reqPathNow = () => { const sp = spawns[spawns.length - 1]; const a = (sp && sp.args) || []; const i = a.indexOf('--request-path'); return i >= 0 ? String(a[i + 1]) : ''; };
      const up = () => new Promise((r) => { const q = require('http').get({ host: '127.0.0.1', port: localPort, path: `${reqPathNow()}/health`, timeout: 500 }, (res) => { res.resume(); r(res.statusCode === 200); }); q.on('error', () => r(false)); q.on('timeout', () => { q.destroy(); r(false); }); });
      for (let i = 0; i < 100 && !(await up()); i++) await sleep(50);
      await sleep(1000);   // main の起動の見張り（/health を間を置いて聞く）が済むまで。偽の時計を進めると、その見張りの期限が先に切れる
    }
    listeners['overlay:source']({}, { systemAudio: fx.sourceSays === false ? false : sysAlive, wanted: true });
    await sleep(10);
    for (let k = 0; k < total; k++) {
      if (fx.pauseAt && sim === fx.pauseAt) {
        // 一時停止: 両方の流れの区間を締めて送り（最後ではない）、止めていた間は時計だけ進める。再開で両方の流れが新しい区間を始める
        send('mic'); if (sysAlive) send('loopback');
        listeners['overlay:pause']({}, { paused: true });
        await sleep(30);
        { const p0 = sent.length; for (const f of [...askLevels.values()]) f(); two.asksPaused += sent.slice(p0).filter(([ch]) => ch === 'overlay:level-ask').length; }
        advanceClock(Number(fx.pauseMs) || 0);
        listeners['overlay:pause']({}, { paused: false });
        if (fx.sysBack && !sysAlive) { sysAlive = true; lanes.loopback.done = false; lanes.mic.src = 'mic'; }
        listeners['overlay:source']({}, { systemAudio: sysAlive, wanted: true });   // 再開の openStream は取り込みの有無を言い直す
        await sleep(30);
        lanes.mic.t0 = sim; lanes.loopback.t0 = sim;
      }
      advanceClock(tick);
      sim += tick;
      lanes.mic.fr.push(Boolean(frames.mic[k]));
      if (sysAlive) lanes.loopback.fr.push(Boolean(frames.loopback[k]));
      const s0 = sent.length;
      for (const f of [...askLevels.values()]) f();
      const now = sent.slice(s0);
      if (now.some(([ch]) => ch === 'overlay:level-ask')) { two.asks += 1; listeners['overlay:level']({}, answer(k)); }
      const after = sent.slice(s0);
      two.meetingLevel += after.filter(([ch]) => ch === 'meeting:level').length;
      for (const [ch, pv] of after) {
        if (ch !== 'overlay:cut' || !pv) continue;
        const L = lanes[pv.src];
        if (!L || L.seg !== pv.seg || (pv.src === 'loopback' && !sysAlive)) continue;
        two.cuts += 1;
        send(pv.src);
      }
      for (const key of ['mic', 'loopback']) {
        if (key === 'loopback' && !sysAlive) continue;
        if (lanes[key].fr.length * tick >= (lanes[key].first ? 20000 : segMsNow())) send(key);
      }
      if (fx.sysLostAt && sim === fx.sysLostAt && sysAlive) {
        sysAlive = false;
        listeners['overlay:source']({}, { systemAudio: false, wanted: true });   // 知らせが先に届き、相手の声の最後の区間は後から届く（A16）
        send('loopback', { last: true });
      }
      if (fx.killAt && sim === fx.killAt) {
        out.firstInDb = await waitFor(() => settledInDb(), 15000);
        process.exit(3);
      }
      if (k % 50 === 0 && handlers['meeting:status']().quiet) two.quietAsked = true;
      if (k % 4 === 0) await new Promise((r) => setImmediate(r));
    }
    if (handlers['meeting:status']().quiet) two.quietAsked = true;
    await sleep(50);
    out.stop = await handlers['meeting:toggle']();
    // 点検の直し C1（決めたこと 130 の改め）: 最後の2つの届く順と間（録音バーの2つの録音は別々に止まる）。後に送った方に final
    if (fx.lastOrder === 'mic-first') {
      send('mic', { last: true });
      await sleep(Number(fx.lastGapMs) || 500);
      if (sysAlive && fx.dropLast !== 'loopback') send('loopback', { last: true });
    } else {
      if (sysAlive && fx.dropLast !== 'loopback') send('loopback', { last: true });
      send('mic', { last: true });
    }
  }
  for (let i = 0; i < wavs.length; i++) {
    // 取り消す場面（--discard-during）は最初の区間の後で取り消すので、止めない（--segs=1 でも録音中のまま取り消す）
    const last = i === wavs.length - 1 && !discardDuring;
    // 第1d回 A-6: n 区間の後にログインし直す（区間を待たずに帯 login が消えるか）
    if (reloginAfterN && i === reloginAfterN) {
      relayLocal.clock.advance(61000);   // 取り消した人は 1 分ほどログインし直せない（Access）。偽の Access は取り消した時より後に出した cookie を通す
      out.relogin = { login: await handlers['account:login']({}) };
      out.reloginStt = handlers['meeting:status']().stt;
    }
    // 第1d2回 M-4: n 区間が片付いた後に［この会議は PC の中だけ］を押す
    if (localOnlyAfterN && i === localOnlyAfterN) {
      out.localOnly = await handlers['meeting:set-local-only']({}, true);
      const st = handlers['meeting:status']();
      out.statusLocalOnly = { localOnly: st.localOnly, cloud: st.cloud };
      out.statusNeedsSetup = st.needsSetup;
    }
    if (clockSeq.has(i)) advanceClock(clockSeq.get(i));   // 0.9.4 S-5
    if (relaySeq) await relayLocal.setAnswer(relaySeq[i] || 'c');   // 第1d回 A-5: この区間の中継の答え方
    // 第1d2回 M-3・M-4 の点検: この区間の答えを止め、文字になって並べ直した最初の要求を main が出したら［この会議は PC の中だけ］を押す
    const atRetry = localOnlyAtRetryN && i === localOnlyAtRetryN - 1;
    const sttSentNow = () => relayPaths.filter((x) => x === '/v1/audio/transcriptions').length;
    const sttSent0 = sttSentNow();
    if (atRetry) relayLocal.setFront('delay-stt');
    if (netSeq) netRunTo(last ? Math.max(netEnd, netSec) : netSegAt(i));   // 0.9.0 B-2: この区間を送る秒まで（最後は並びの後まで）進める
    // 第1d回 A-6: n 区間の後（この区間の答え方にしてから）に［もう一度］を返事を待たずに2回
    if (retryAfterN && i === retryAfterN) {
      const r1 = handlers['meeting:retry']();
      const r2 = handlers['meeting:retry']();
      out.retry = [await r1, await r2];
      await sleep(50);
      await waitFor(() => handlers['meeting:status']().pending === 0, 15000);
      const st = handlers['meeting:status']();
      out.retried = { stt: st.stt, segments: segSnap(st.segments) };
    }
    // 0.15.1 GV-2: --old-set（記録中の取り込みと、前の組で書いた記録の行）
    if (last && oldSet) {
      await waitFor(() => handlers['meeting:status']().pending === 0, 15000);
      out.hitsAtStop = fetchSet.hits().map((h) => h.id);
      out.calcAtStop = elogLines().filter((l) => l.startsWith('文字起こしの計算:'));
    }
    if (last) out.stop = await handlers['meeting:toggle']();
    listeners['audio:segment']({}, { buffer: new Uint8Array(wavs[i].buf), durationMs: wavs[i].ms, final: last });
    if (last && skipAtStop) {   // 0.9.4 S-3: 1 区間が文字になったら、残りを後回しにする
      await waitFor(() => (handlers['meeting:status']().segments || []).some((x) => !x.pending && !x.failed), 10000);
      out.skip = await handlers['meeting:skipPending']();
      // 締めは裏で進む（meeting は先に空になる）ので、後回しにした直後の下書きの区間を写す
      const d = currentDraft();
      out.skippedSegs = (d && Array.isArray(d.segments) ? d.segments : []).filter((x) => x && x.failed).map((x) => ({ id: x.id, text: x.text, failed: true, wav: Boolean(x.wav && fs.existsSync(x.wav)) }));
    }
    if (last && retryAtStop) out.retryAtStop = await handlers['meeting:retry']();
    if (atRetry) {
      await waitFor(() => sttSentNow() >= sttSent0 + 2, 5000);   // この区間と、並べ直した1つ目
      out.localOnly = await handlers['meeting:set-local-only']({}, true);
      out.sttSentAtLocalOnly = sttSentNow() - sttSent0;
    }
    await sleep(50);
    if (segSettle && !last) { await waitFor(() => handlers['meeting:status']().pending === 0, 15000); await sleep(300); }   // 0.15.1 GV-2b
    if (relaySeq) {
      const t0 = Date.now();
      await waitFor(() => handlers['meeting:status']().pending === 0, 15000);   // 文字になるか失敗するまで（区間と並びが1対1）
      (out.segWaitMs || (out.segWaitMs = [])).push(Date.now() - t0);   // 第1d2回 M-2
      // 第1d2回 M-2: 音声を残した区間が下書きに書かれたら、main ごと落ちる（結果は出さない）
      if (killMainAfterKept) { const d = currentDraft(); if (d && Array.isArray(d.segments) && d.segments.some((x) => x && x.kept)) process.exit(3); }
    }
    if (netSeq && !last) {
      // 0.9.0 B-2: その秒のつながり方のまま、区間が片付くまで待ち、そのときの帯を残す
      await waitFor(() => handlers['meeting:status']().pending === 0, 15000);
      netSegs.push({ s: netSec - 1, problem: netNote(netSec - 1) });
    }
    if (i === 0 && liveMemo !== null) out.liveMemo = await handlers['meeting:set-memo']({}, liveMemo);
    if (i === 0 && liveMemoDoc !== null) out.liveMemoDoc = await handlers['meeting:set-memo']({}, liveMemoDoc);   // 0.14.0 MB-3
    if (i === 0 && setTypeLive.length) { out.setTypeLive = []; for (const k of setTypeLive) out.setTypeLive.push(await handlers['meeting:set-type']({}, k)); out.liveStatusType = handlers['meeting:status']().meetingType; }
    if (i === 0 && testDuring) out.testDuring = await handlers['app:test']();
    // 第1d回 A-9: 会議の録音中に再起動と取り込みを頼む（断られて、録音はそのまま続く）
    if (i === 0 && restartDuring === 'meeting') {
      // 断る前後で子の kill() を数え（out.killsAtRefusal）、そのときエンジンが動いていたか（out.enginesAtRefusal）を残す。
      // 断った後も録音中の閉じるボタンは確かめで止まるか（quitting を立てていないか。out.closeAfterRefusal）
      const kills0 = killCalls;
      out.enginesAtRefusal = liveEngines();
      out.restart = await handlers['app:restart']();
      out.apply = await handlers['update:apply'](mainEv(), UPDATE_URL);
      out.killsAtRefusal = killCalls - kills0;
      out.closeAfterRefusal = pressClose();
    }
    if (i === 0 && (killDbDuring || killMainDuring)) {
      // 最初の区間が文字起こしされて下書きに書かれ、写しとして DB に届いてから落とす
      out.firstInDb = await waitFor(() => settledInDb(), 15000);
      if (killMainDuring) process.exit(3);   // main ごと（DB の子も一緒に止まる）。結果は出さない
      utilFork.crash(1);
    }
    if (i === 0 && discardDuring) {
      if (secretText) out.secretSeen = await waitFor(() => settledInDb(SECRET), 15000);
      else if (discardSettled) out.settledBeforeDiscard = await waitFor(() => handlers['meeting:status']().pending === 0, 15000);
      else await sleep(300);
      if (killDbAtDiscard) utilFork.crash(1);   // 取り消しの頼みは起こし直しを待つ。その前に終える
      out.discard = await handlers['meeting:discard']();
      break;
    }
  }
  // 破棄の後にやり直しが送られないことを、返事が来るまで待って確かめる。秘密の語の場面は、DB の取り消し（purge）の返事まで待つ
  if (discardDuring && !killDbAtDiscard) {
    if (secretText) await waitFor(() => trace.some((t) => (t.kind === 'ack' || t.kind === 'fail') && t.cmd === 'meeting.discard'), 10000);
    else await sleep(3000);
  }
  const deadline = Date.now() + (discardDuring ? 0 : Number(process.env.NATSU_E2E_WAIT_MS || 60000));
  // 締めが DB に断られた（--db-down）ら、ページを待たない（下書きに残る）
  while (Date.now() < deadline && !store.listPages().length && !finalizeFailed()) await sleep(50);
  // 要約の途中で会議タイプ・題名を手で直す（画面と同じ役 app の口。第2a1回 M-3 から main は中継しない）
  if ((setTypeDuring || setTitleDuring) && store.listPages().length) {
    await sleep(300);
    const id = store.listPages()[0].id;
    if (setTypeDuring) out.setType = await appCall('page.setType', { id, type: setTypeDuring });
    if (setTitleDuring) out.setTitle = await appCall('page.setTitle', { id, title: setTitleDuring });
  }
  // 要約まで済むのを待つ: 要約のブロックができるか、要約欄に理由が書かれるまで
  // （新しいページは summaryError を空で持っているので、空かどうかでは決められない）
  while (Date.now() < deadline) {
    const p = store.listPages()[0];
    const page = p && store.getPage(p.id);
    if (page && ((page.blocks && page.blocks.length) || page.summaryError)) break;
    if (page && summaryRunDone()) break;   // 0.10.0 LS-2: 文字起こしが空のページは要約の欄に理由を書かない（要約の走りが終わったかで見る）
    if (!p && finalizeFailed()) break;
    await sleep(50);
  }
  {   // 0.9.4 S-3: 要約の欄が埋まったときの要約の数
    const p0 = store.listPages()[0];
    out.chatsAtFinalize = chatCount();
    out.summaryAtFinalize = p0 ? store.getPage(p0.id).summaryError : null;
  }
  await sleep(200);
  // 0.11.0 Q-3: 要約の後に打ち合わせの質の設定を替えて［要約を再生成］（--resum-quality=<all|on|off>）
  if (flagVal('--resum-quality') && store.listPages().length) {
    out.qualityBefore = (store.getPage(store.listPages()[0].id) || {}).quality;
    await handlers['settings:save']({}, { qualityScore: flagVal('--resum-quality') });
    out.resum = await handlers['page:summarize']({}, store.listPages()[0].id);
  }
  // 0.13.0 点検4（2026-10-26 の持ち主の答え）: 要約の後に画面の役で行を1つ消し（ページの印 summaryEdited が付く）、［要約を再生成］すると印が消える（--resum-after-edit）
  if (flags.includes('--resum-after-edit') && store.listPages().length) {
    const id = store.listPages()[0].id;
    const pg = (await appCall('page.get', { id })).page;
    await appCall('block.remove', { pageId: id, blockId: pg.blocks[pg.blocks.length - 1].id });
    out.editedBefore = (await appCall('page.get', { id })).page.summaryEdited;
    out.resumEdit = await handlers['page:summarize']({}, id);
    out.editedAfter = (await appCall('page.get', { id })).page.summaryEdited;
  }
  // 0.13.1 NE-3（計画 docs/plans/2026-10-27-131.md の F54・NR3・決めたこと 35）: 要約の後に画面の役で入れ子とトグルを作り（最後の行の下に子を足し、
  // 子のあるトグルを足して閉じる）、main の小さな書き戻し（mainlib.saveIfExists。要約待ちの印を付けて外す）の後も子が残るかと、
  // ［要約を再生成］で子もトグルも消え、summaryEdited も消えるかを見る（--nest-after-sum）。形は [id, [子…]] の木
  if (flags.includes('--nest-after-sum') && store.listPages().length) {
    const id = store.listPages()[0].id;
    const shapeOf = (bs) => (Array.isArray(bs) ? bs : []).map((b) => (b.children && b.children.length ? [b.id, shapeOf(b.children)] : b.id));
    const pg = (await appCall('page.get', { id })).page;
    const last = pg.blocks.filter((b) => b.type !== 'heading' && b.type !== 'divider').pop().id;   // 子を持てる最後の行
    const kidIns = await appCall('block.insert', { pageId: id, afterBlockId: '', type: 'bullet', parentId: last });
    const tg = await appCall('block.insert', { pageId: id, afterBlockId: last, type: 'toggle' });
    await appCall('block.insert', { pageId: id, afterBlockId: '', type: 'todo', parentId: tg.blockId });
    await appCall('block.setOpen', { pageId: id, blockId: tg.blockId, open: false });
    out.nest = { kid: kidIns.blockId, toggle: tg.blockId, last };
    out.nest.before = shapeOf((await appCall('page.get', { id })).page.blocks);
    const { saveIfExists } = require('../../src/mainlib');
    await saveIfExists(dbClient, id, (p) => { p.summaryWait = true; p.summaryError = '要約待ち（見本）'; });
    await saveIfExists(dbClient, id, (p) => { p.summaryWait = false; p.summaryError = ''; });
    const mid = (await appCall('page.get', { id })).page;
    out.nest.afterWait = shapeOf(mid.blocks);
    out.nest.editedBefore = mid.summaryEdited;
    out.nest.resum = await handlers['page:summarize']({}, id);
    const after = (await appCall('page.get', { id })).page;
    out.nest.afterResum = shapeOf(after.blocks);
    out.nest.toggles = JSON.stringify(after.blocks).includes('"toggle"');
    out.nest.editedAfter = after.summaryEdited;
  }
  // 0.11.0 P-12（R4）: 前の版で手で一般・その他を選んだページにして（page.put で attrs を書く）、［要約を再生成］（--legacy-general）
  if (flags.includes('--legacy-general') && store.listPages().length) {
    const id = store.listPages()[0].id;
    const cur = await dbClient.call('page.get', { id });
    const pg = cur && cur.page ? cur.page : cur;
    const { rev, ...rest } = pg;
    await dbClient.call('page.put', { page: { ...rest, meetingType: 'general', typeAuto: false }, baseRev: rev });
    const before = store.getPage(id) || {};
    out.legacyGeneral = { before: { meetingType: before.meetingType, typeAuto: before.typeAuto } };
    out.legacyGeneral.resum = await handlers['page:summarize']({}, id);
  }
  // 要約の直後の page:updated の qualityView（0.11.0 Q-3）
  { const u = sent.filter(([ch]) => ch === 'page:updated').pop(); out.updatedQualityView = u && u[1] && u[1].page ? u[1].page.qualityView : undefined; }
  // 要約の後に画面で題名を直す（--set-title-after-sum）
  if (setTitleAfterSum && store.listPages().length) out.setTitleAfter = await appCall('page.setTitle', { id: store.listPages()[0].id, title: setTitleAfterSum });
  const pages = await Promise.all(store.listPages().map(pageOut));
  out.pages = pages;
  out.updatedRouteText = lastUpdatedRouteText();
  // 文字起こしの行を直したときの返事（segment:update）も経路の行を持つか（画面はその返事で curPage を差し替える）。
  // 要約まで済んだ --claude=ok の場面だけ、1つ目の行を同じ文で直す（失敗の印を外すので、ほかの場面では触らない）
  if (claudeMode === 'ok' && store.listPages().length) {
    const pid = store.listPages()[0].id;
    const sg = store.getTranscript(pid)[0];
    const r = sg ? await appCall('segment.update', { pageId: pid, segId: sg.id, patch: { text: sg.text } }) : null;
    out.segUpdateRouteText = r && r.page ? wayLines(r.page) : null;
  }
  // 0.10.0 LS-2: つながったら見回りで要約待ちのページを作る（--summary-online-after・--summary-reconnect）
  if (summaryOffline && summaryOnlineAfter >= 0) {
    const snapBack = async () => ({ pCalls: claudeLines().filter((c) => c.kind === 'p').length, xCalls: codexLines().filter((c) => c.kind === 'exec').length, pages: await Promise.all(store.listPages().map(pageOut)) });
    await sleep(summaryOnlineAfter);
    out.summaryBack = [];
    netUp = true;
    await keptTick(); await sleep(200); out.summaryBack.push(await snapBack());
    await keptTick(); await sleep(200); out.summaryBack.push(await snapBack());
    if (summaryReconnect) {
      netUp = false;
      await keptTick();
      netUp = true;
      await keptTick(); await sleep(200); out.summaryBack.push(await snapBack());
    }
    // 0.22.0 AUDIT AU-6: つながったまま main の時計を 15 分の 1 秒前まで進めて見回り（まだ試さない）、さらに 1 秒進めて見回り（もう一度試す）。
    // =trash は2つ目の見回りの前にページをゴミ箱に入れる（要約待ちでなくなったページは試さない）
    if (summaryLater) {
      advanceClock(15 * 60 * 1000 - 1000);
      await keptTick(); await sleep(200); out.summaryBack.push(await snapBack());
      if (summaryLater === 'trash') for (const p of store.listPages()) await appCall('page.delete', { id: p.id });
      advanceClock(1000);
      await keptTick(); await sleep(200); out.summaryBack.push(await snapBack());
    }
  }
  out.claude = claudeLines();
  out.codex = codexLines();   // 0.22.0 CX-1
  if (codexStatusAfter && handlers['codex:status']) {   // 0.22.2 Task O
    process.env.FAKE_CODEX_LOGIN = codexStatusAfter;
    out.codexStatusAfter = await handlers['codex:status']({});
  }
  out.mainProgress = sent.filter(([ch]) => ch === 'meeting:progress').map(([, p]) => (p ? p.message : undefined));
  out.notices = sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p);
  out.overlaySent = overlaySent.slice();
  out.koeStarts = koeStarts.slice();
  out.displayMedia = { overlay: askDisplayMedia('win32', 'overlay.html'), app: askDisplayMedia('win32', 'app.html'), linux: askDisplayMedia('linux', 'overlay.html') };
  out.cutsSent = sent.filter(([ch]) => ch === 'overlay:cut').length;   // 0.12.0 SP-3a
  out.order = order.slice();
  out.liveSrc = [...liveSrc].sort();
  out.sttSeen = sttSeen.slice();
  out.sttAt = sttAt;
  // 0.9.0 B-2: 会議が終わった後の見張りの1回（本物の間隔なら 1 秒以内に来る）。録音していなければ自分で止まる
  if (netSeq) { for (const f of offTicks) f(netT0 + (netSec + 1) * 1000); Object.assign(out, { netProblems, netSegs }); }
  out.offlineWatch = { started: offTicks.length, cleared: offCleared };
  out.notifications = notifications.slice();
  out.notifyClosed = notifyClosed;   // 0.9.1 Q-4
  if (quietSeq) {
    out.stopCalls = sent.filter(([ch]) => ch === 'overlay:stop').length;
    out.overlaySeq = sent.filter(([ch]) => ch === 'overlay:phase' || ch === 'overlay:stop').map(([ch, p]) => (ch === 'overlay:stop' ? { stop: true } : p));
    const p0 = store.listPages()[0];
    const pg = p0 && store.getPage(p0.id);
    out.pageDur = pg ? { durationSec: pg.durationSec, pauses: pg.pauses || [], stateLog: pg.stateLog || null } : null;   // 0.10.0 K-1: 経過も
  }
  out.mainWinCalls = mainWinCalls.slice();
  out.showLive = mainSent.filter((ch) => ch === 'meeting:show-live').length;
  const elog = path.join(userData, 'engine.log');
  // 0.15.1 rv54 の重要 1（R53）: --warm-settle は、締めの後の文字起こし待ち（meeting-end）がエンジンを起こして残して止まる
  // （「復旧の文字起こしを保留」の行。recoverySettled と同じ）のと、起こしたエンジンが全部終わる（「…が終了しました」の行が起こした数に届く）のを待ち、
  // 記録と起こした数を同じときに写す（上の sleep(200) の間に締めの後の起こしが済むことに頼らない）
  let warmSnap = null;
  if (warmSettle) {
    const exits = () => elogLines().filter((l) => l.startsWith('文字起こしエンジンが終了しました')).length;
    await waitFor(() => recoverySettled() && exits() >= spawns.length, 15000);
    warmSnap = { engineLog: elogLines(), spawns: spawns.slice() };
  }
  out.engineLog = warmSnap ? warmSnap.engineLog
    : fs.existsSync(elog) ? fs.readFileSync(elog, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
  out.requests = fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('inference'));
  out.spawnArgs = (fs.readFileSync(flog, 'utf8').split('\n').find((l) => l.startsWith('spawn ')) || '').slice(6);
  { const t = readUser('data/local-pace.json'); out.paceFile = t ? t.toString('utf8') : null; }   // 0.9.4 S-4: この PC の速さの覚え
  out.promptInfo = await handlers['prompt:info']();
  out.engineStatus = await handlers['engine:status']();
  out.engineFetchStatus = handlers['engine:fetch-status'] ? await handlers['engine:fetch-status']() : null;   // 第0b回 Task 13
  out.spawns = warmSnap ? warmSnap.spawns : spawns;
  out.prioCalls = prioCalls.slice();   // 0.18.1 PF-1
  // 0.18.1 PF-4（--orphan）: tasklist の呼び出し・塞ぐプロセスが生きているか・今の engine-proc.json
  if (orphanFlag) {
    out.tasklistCalls = tasklistCalls.slice();
    out.orphanAlive = orphanKid.exitCode === null && orphanKid.signalCode === null;
    const t = readUser('data/engine-proc.json');
    out.engineProcFile = t ? t.toString('utf8') : null;
  }
  out.seq = seq;
  out.atReady = atReady;
  out.savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
  if (settingsPlacedText != null) out.settingsPlaced = settingsPlacedText;   // 0.18.1 AQ181-14
  if (afterDict) {
    out.saved = await handlers['settings:save']({}, { dictionary: ['検収'] });
    out.promptInfoAfterDict = await handlers['prompt:info']();
  }
  if (afterRetry) {
    await waitFor(recoverySettled, 15000);
    await sleep(100);
    // 0.18.1 AQ181-14 の CI の直し（計画 docs/plans/2026-11-25-181.md の CR29）: 待ち行列のファイルを消した後に、DB の答えを待ってから知らせ（文字起こしの済み・
    // 要約）が届く。知らせと engine.log の行が 300ms 増えなくなるまで待つ（3 秒まで）
    {
      const noticeN = () => sent.filter(([ch]) => ch === 'app:notice').length;
      const mark = () => `${noticeN()}:${elogLines().length}`;
      let last = mark(), quietFrom = Date.now();
      const until = Date.now() + 3000;
      while (Date.now() < until && Date.now() - quietFrom < 300) {
        await sleep(50);
        const m = mark();
        if (m !== last) { last = m; quietFrom = Date.now(); }
      }
    }
    const p = store.listPages()[0];
    out.afterRetry = {
      notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p),
      segments: p ? store.getTranscript(p.id).map((x) => ({ text: x.text, failed: Boolean(x.failed), parts: x.parts, src: x.src })) : [],   // 0.12.0 SP-3b: parts・src
      engineLog: elogLines(),
      requests: fs.readFileSync(flog, 'utf8').split('\n').filter((l) => l.startsWith('inference')),
    };
    out.queueAfterRetry = queueNow();   // 0.9.4 S-3
  }
  // 0.9.4 S-3: 設定の保存で会議の後の文字起こしを引き直す
  if (recoverAgainN) {
    out.again = [];
    // 0.18.1 点検の直し（計画 docs/plans/2026-11-25-181.md の CR23）: --start-in-again の回は、保留の後の区間がエンジンの起動を待つ間に録音を始める（頭の注釈）
    const startDuringColdStart = async (log0) => {
      const fl = () => fs.readFileSync(flog, 'utf8').split('\n');
      const lastAt = (a, re) => { for (let i = a.length - 1; i >= 0; i--) if (re.test(a[i])) return i; return -1; };
      const heldNow = () => elogLines().slice(log0).some((l) => /^復旧の文字起こし: 時間切れが 3 回の区間 s\d+ は/.test(l));
      await waitFor(() => { const a = fl(); return heldNow() && lastAt(a, /^spawn /) > lastAt(a, /^inference /); }, 15000);
      const spawnsBefore = spawns.length;
      { const a = fl(); if (lastAt(a, /^served /) > lastAt(a, /^spawn /)) throw new Error('--start-in-again: 録音を始める前に起こし直したエンジンが要求を受けた'); }
      const start = await handlers['meeting:toggle']();
      await waitFor(() => elogLines().slice(log0).some((l) => l.startsWith('復旧の文字起こしを止めました（理由: busy）')), 15000);
      delete process.env.FAKE_START_MS;
      await sleep(300);
      out.cutCold = { start, log: elogLines().slice(log0), queue: queueNow(), spawnsBefore, spawnsAfter: spawns.length };
      const fin = (kinds) => trace.filter((t) => t.cmd === 'meeting.finalize' && kinds.includes(t.kind)).length;
      const fin0 = fin(['call']);
      await handlers['meeting:toggle']();
      listeners['audio:segment']({}, { buffer: new Uint8Array(0), durationMs: 0, final: true });
      await waitFor(() => !handlers['meeting:status']().active && fin(['call']) > fin0 && fin(['call']) === fin(['ack', 'fail']), 15000);
      await sleep(50);
    };
    for (let k = 0; k < recoverAgainN; k++) {
      if (k === startInAgain) process.env.FAKE_START_MS = '2500';
      out.again.push(await recoverOnce(() => handlers['settings:save']({}, {}), k === startInAgain ? startDuringColdStart : null));
    }
  }
  if (recoverySaveFail) {
    // 締めの答えを受けてから（下書きを消すかを決めた後）、下書き・待ち行列・音声を写す
    await waitFor(() => trace.some((t) => t.kind === 'ack' && t.cmd === 'meeting.finalize'), 10000);
    await sleep(200);
    out.afterSaveFail = { drafts: store.draftFiles(), queues: queueFilesNow().length, wavs: segWavFiles().length };
  }
  if (deletePagesThenRecover) {
    for (const p of store.listPages()) await appCall('page.delete', { id: p.id });
    const r = await recoverOnce(() => handlers['settings:save']({}, {}));
    out.afterDelete = { queue: r.queue, wavs: r.wavs };
  }
  if (waitQueueEmpty) {
    await waitFor(() => !queueFilesNow().length, 15000);
    // 待ち行列の後の自動の要約（要約の欄が文字起こし待ちの文から替わり、ブロックか理由が入る）まで
    const WAIT_RE = /文字起こし待ちの音声があります。/;
    await waitFor(() => store.listPages().every((p) => { const pg = store.getPage(p.id); return !WAIT_RE.test(pg.summaryError || '') && ((pg.blocks || []).length > 0 || pg.summaryError); }), 10000).catch(() => {});
    await waitFor(() => chatCount() > (out.chatsAtFinalize || 0), 1500);   // 待ち行列の後に要約を作ったか（作らない場面は 1.5 秒見る）
    await sleep(300);
    out.afterQueue = { pages: snapPages(), notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p), chats: chatCount(), wavs: segWavFiles(), log: elogLines(),
      pending: pendingSeen.slice(), relayCalls: relayPaths.slice() };   // 0.13.2 LN-2
  }
  if (fakeStt || relayLocal) {
    // 会議の後の送り直し（失敗した区間の待ち行列）が済むか、残して止まるまで待ってから写す
    await waitFor(recoverySettled, 15000);
    await sleep(100);
    const pagesBefore = out.pages;
    await sttOut();
    // 今までの欄（要約・会議タイプなど）も残す
    out.pages = out.pages.map((p, i) => ({ ...(pagesBefore[i] || {}), ...p }));
  }
  if (restartDuring) Object.assign(out, { relaunches, relaunchDb, applyCalls });
  // 0.15.1 GV-2（--old-set）: 写した後、係が GPU 版の組を取り、手が空いたら切り替えて起こすのを待ち、トレイの［エンジンを停止］と見回りで片付けを回す
  if (oldSet) {
    const vkExe = path.join(managedRoot, 'whisper-1.0.0-vk', 'whisper-server.exe');
    if (oldConsent === 'yes') {
      await waitFor(() => spawns.some((x) => x.cmd === vkExe), 20000);
      await waitFor(() => elogLines().some((l) => l.startsWith('文字起こしの計算: GPU')), 10000);
      await sleep(200);
      stopEnginesFromTrayItem();
      await sleep(100);
      for (const t of ticks) t();
      await waitFor(() => !fs.existsSync(path.join(managedRoot, 'whisper-1.0.0')), 10000);
    } else await sleep(800);
    out.oldSet = { hits: fetchSet.hits().map((h) => h.id), spawns: spawns.map((x) => ({ dir: path.basename(path.dirname(x.cmd)), ng: x.args.includes('-ng') })),
      oldDir: fs.existsSync(path.join(managedRoot, 'whisper-1.0.0')), newDir: fs.existsSync(path.join(managedRoot, 'whisper-1.0.0-vk')), engineLog: elogLines() };
    await fetchSet.close();
  }
  if (gpuSet || oldSet || win32Flag) Object.assign(out, gpuOut());
  // 第1d2回 M-3: 写した後の見回り・戻り・ログイン
  const pagesNow = () => store.listPages().map((p) => {
    const page = store.getPage(p.id);
    return { id: p.id, summaryError: page.summaryError, blocks: (page.blocks || []).length,
      segments: store.getTranscript(p.id).map((x) => ({ text: x.text, failed: Boolean(x.failed) })) };
  });
  const S3_RE = /^(この会議は PC の中だけです。)?文字起こし待ちの音声があります。/;
  if (ticksOffline) {
    netUp = false;
    const log0 = elogLines().length;
    const rel0 = relayPaths.length;
    for (let k = 0; k < ticksOffline; k++) await keptTick();
    await sleep(200);
    out.ticksOffline = { ticks: keptTicksCalled, logAdded: elogLines().slice(log0), relayAdded: relayPaths.slice(rel0) };
  }
  if (backAfter) {
    await relayLocal.setAnswer('c');
    netUp = true;
    await keptTick();
    if (backSettle) await waitFor(() => !segbufLeft().queue, 15000);   // 0.15.1 GV-2b
    // 待ち行列が片付いたら、要約の欄が S3 から替わり、要約が済む（ブロックか理由）まで待つ。見回りは文字起こしを待って返すので、
    // 待ち行列が残っていれば（PC の中だけの待ち行列は送らない）待たない
    if (!segbufLeft().queue) await waitFor(() => pagesNow().every((p) => !S3_RE.test(p.summaryError || '') && (p.blocks > 0 || p.summaryError)), 10000);
    await sleep(200);
    out.afterBack = { pages: pagesNow(), engineLog: elogLines(), relayCalls: relayPaths.slice(), notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p),
      claudeCalls: claudeLines().filter((c) => c.kind === 'p').length, files: listFiles(userData),
      queues: listFiles(userData).filter((f) => /^data\/segbuf\/[^/]+\/recovery\.json$/.test(f)).map((f) => {
        const j = JSON.parse(readUser(f).toString('utf8'));
        return { localOnly: j.localOnly === true, items: Array.isArray(j.items) ? j.items.length : 0 };
      }) };
  }
  if (loginAfter) {
    const login = await handlers['account:login']({});
    await waitFor(() => !segbufLeft().queue && pagesNow().every((p) => p.segments.every((x) => !x.failed)), 10000);
    // 0.13.2 LN-2: 待ち行列が済んだら、要約の欄が S3 から替わり要約が済む（ブロックか理由）まで待つ（待ち行列が残っていれば待たない）
    if (!segbufLeft().queue) await waitFor(() => pagesNow().every((p) => !S3_RE.test(p.summaryError || '') && (p.blocks > 0 || p.summaryError)), 10000);
    await sleep(200);
    out.afterLogin = { login, pages: pagesNow(), engineLog: elogLines(), relayCalls: relayPaths.slice(), keptTicks: keptTicksCalled,
      notices: sent.filter(([ch]) => ch === 'app:notice').map(([, p]) => p), claudeCalls: claudeLines().filter((c) => c.kind === 'p').length, pending: pendingSeen.slice() };
  }
  process.stdout.write(`\n${JSON.stringify(m3Out(out))}\n`);
  await exitClean(0);
})().catch((e) => { process.stderr.write(`mainrun: ${e.stack || e}\n`); process.exit(1); });
