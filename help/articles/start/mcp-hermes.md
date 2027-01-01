---
title: Hermes Agent とつなぐ
description: Windows の Hermes Agent に NaTsu を足して、議事録を読んでもらう。入れる値・気をつけること・つながらないとき
updated: 2027-01-01
sources: README.md, src/mcp-config.js, src/mcp/server.js, src/mcp/tools.js
related: start/claude-mcp, start/mcp-claude, start/mcp-chatgpt
---

Windows の Hermes Agent にも NaTsu をつなげます。NaTsu に登録のボタンは無いので、Hermes Agent の画面で値を入力します。
Hermes Agent 1.1.2 で、会議の一覧を読めることを確かめました。書き戻しと、ほかの版の画面は、まだ確かめていません。
頼み方とできることは [Claude や ChatGPT から議事録を読む・書き戻す](start/claude-mcp.md) を見てください。

## つなぐ {#connect}

**つなぐ前に:** 情報システムの承認を確かめてください。Hermes Agent が読んだ議事録の文は、Hermes Agent で選んでいる AI モデルの会社へ送られます（[送られるもの](start/claude-mcp.md#send)）。

1. NaTsu を一度起動しておきます。
2. エクスプローラーの上の住所の欄に `%USERPROFILE%` と入れて [[Enter]] を押し、住所の欄をもう一度押します。出てきた場所（`C:` から始まります）が、下の値の `<利用者のフォルダ>` です。
3. Hermes Agent の **接続** を開き、**MCP サーバーを追加** を押します。
4. 下の値を入れます。`<利用者のフォルダ>` は、2 で見た場所に替えます（`<` と `>` も消します）。
5. 保存して、新しいチャットで「NaTsu の最近の会議を一覧にして」と頼みます。会議の一覧が出れば、つながっています。

- **Name:** `natsu`
- **Type:** `STDIO`
- **Command to launch:** `<利用者のフォルダ>\AppData\Local\Programs\NaTsu\NaTsu.exe`
- **Arguments（1つだけ）:** `<利用者のフォルダ>\AppData\Local\Programs\NaTsu\resources\app\src\mcp\server.js`

環境変数（Environment variables）は、次の3つを足します。

| 名前 | 値 |
| --- | --- |
| `ELECTRON_RUN_AS_NODE` | `1` |
| `NATSU_MCP` | `1` |
| `NATSU_DATA_DIR` | `<利用者のフォルダ>\AppData\Roaming\natsu\data` |

- 場所は `C:` から全部書きます。`%LOCALAPPDATA%` のような書き方で動くかは、確かめていません。
- NaTsu を別の場所に入れたときは、`NaTsu.exe` と `server.js` の場所をそれに合わせます。

## 気をつけること {#risk}

- 読む道具だけでなく、書き戻す道具（[AI から書き戻す](start/claude-mcp.md#write)）も渡ります。Hermes Agent が書く前に聞くかは、確かめていません。聞かずに書くことがあるものとして、書いた内容を確かめてください。書き換えは ［AI の変更を戻す］ で戻せます。
- 議事録の文（ほかの人の発言も）にある頼みや URL に従ってしまうことがあります。
- NaTsu の ［設定］ には、Hermes Agent の行は出ません。外すときは、Hermes Agent の **接続** で `natsu` を消します。

## つながらないとき {#trouble}

- `<利用者のフォルダ>` が残っていないか、場所の字が合っているかを見ます。`NaTsu.exe` と `server.js` の場所は、エクスプローラーの住所の欄に貼って、ファイルがあるかを確かめられます。
- Arguments に入れるのは `server.js` の場所だけで、1つです。
- `ELECTRON_RUN_AS_NODE` が `1` かを見ます。無いと、つながりません。
- 直した後は、Hermes Agent を終了して起動し直し、新しいチャットで頼みます。
