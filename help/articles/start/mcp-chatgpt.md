---
title: ChatGPT とつなぐ（試しの機能）
description: Windows の ChatGPT のデスクトップアプリに NaTsu を登録して、議事録を読んでもらう。登録・行の状態と次の手・気をつけること・つながらないとき
updated: 2027-01-01
sources: README.md, src/renderer/app.html, src/main.js, src/codex-mcp.js
related: start/claude-mcp, start/mcp-claude, start/mcp-hermes
---

0.22.2 から、Windows の ChatGPT のデスクトップアプリにも NaTsu を登録できます。ブラウザやスマホの ChatGPT では使えません。
試しの機能です。ChatGPT のアプリの中で NaTsu の道具がどう見えるかは、まだ確かめていません。うまくいかないときは、Teams の NaTsu のチャンネルで知らせてください。
この記事の「ChatGPT のアプリ」は Windows の ChatGPT のデスクトップアプリ、「要約に使う ChatGPT」は、アプリとは別に入れる OpenAI のソフト（正式な名前は Codex）のことです。

頼み方とできることは [Claude や ChatGPT から議事録を読む・書き戻す](start/claude-mcp.md) を見てください。

## 登録する {#register}

**登録する前に:** 情報システムの承認と、OpenAI の規約を確かめてください。ChatGPT が読んだ議事録の文は、OpenAI へ送られます（[送られるもの](start/claude-mcp.md#send)）。下の [気をつけること](#risk) も読んでください。

1. 「ChatGPT から読む（試しの機能）」の行に ［ChatGPT を入れる］ が出ていたら、押して入れます（入れ方は [ChatGPT で作る](summary/how-summaries.md#codex) と同じです）。
   NaTsu は ChatGPT への登録に、要約に使う ChatGPT の命令を使います。要約を Claude で作っていても要ります。
2. ［設定］→［要約］ の「AI との連携（MCP）」の行「ChatGPT から読む（試しの機能）」で ［ChatGPT に登録］ を押します。ChatGPT のアプリが動いていても押せます。
3. 「登録しました。ChatGPT のアプリを終了して、起動し直してください。」と出たら、ChatGPT のアプリを終了して起動し直します。

- 外すときは、同じ行の ［登録を外す］ を押し、ChatGPT のアプリを起動し直します（「登録を外しました。ChatGPT のアプリを起動し直すと、NaTsu の道具が消えます。」と出ます）。
- NaTsu は、登録を変える前に ChatGPT の設定ファイルの控えを同じフォルダに写します（新しい3つを残します）。控えを写せないときは、登録を変えません。
- NaTsu は、ChatGPT の登録を起動のときには確かめません。設定を開いたときに、行の状態を確かめます。

## 行の状態と次の手 {#states}

| 行の状態 | 次の手 |
| --- | --- |
| 登録していません | ［ChatGPT に登録］ を押します |
| 登録済み | 使えます。ChatGPT に NaTsu が出ないときは、ChatGPT のアプリを終了して起動し直します |
| 登録が古くなっています | ［ChatGPT に登録し直す］ を押します（NaTsu を別の場所に入れ直したときや、登録の形が古いときに出ます） |
| ChatGPT の設定でオフになっています | 使うときは、ChatGPT の設定でオンにしてから、NaTsu の設定を開き直します（NaTsu はオンに戻しません） |
| 別の「natsu」の登録があります | ChatGPT の設定でその登録を消すか名前を変えてから、［ChatGPT に登録］ を押します |
| 今は確かめられません | 少し待ってから、NaTsu の設定を開き直します。続くときは、理由の記録（`%APPDATA%\natsu\engine.log`）を見ます |
| 要約に使う ChatGPT が見つかりません・要約に使う ChatGPT が古いです | ［ChatGPT を入れる］ を押します |
| CODEX_HOME の設定を使えません・CODEX_HOME のフォルダがありません | 環境変数 CODEX_HOME を絶対の場所にするか、フォルダを作るか、CODEX_HOME を外します（ふつうの PC では出ません。分からなければ情報システムか、Teams の NaTsu のチャンネルに聞いてください） |

## 気をつけること {#risk}

- ChatGPT に登録すると、同じ設定を読む Codex（要約に使うソフト）と IDE の拡張（プログラムを書く道具に入れた Codex）からも、議事録を読み書きできます（Codex は PC のファイルやコマンドも扱えます）。ChatGPT のアプリだけに分けることはできません。
- ChatGPT は、タスクにする・白紙のページを作る・書き足す・データベースに行を足すの4つを、聞かずに書きます（ほかの書き戻しは聞きます）。
- 議事録の文（ほかの人の発言も）にある頼みや URL に従ってしまうことがあるので、書いた内容を確かめてください。書き換えは ［AI の変更を戻す］ で戻せ、作ったページと足した行は ［削除］ でゴミ箱へ入れられます。
- 登録し直すと、ChatGPT の側で natsu に決めた細かい設定は既定に戻ります。

## つながらないとき {#trouble}

- ［設定］→［要約］ の「AI との連携（MCP）」の行の状態を見ます。ChatGPT の行が「登録が古くなっています」なら ［ChatGPT に登録し直す］ を押します。
- 登録の後に、ChatGPT のアプリを終了して起動し直したかを確かめます。
- くわしい人向けの手順は README の「つながらないとき（ChatGPT）」にあります。
- ほかの手がかりは [NaTsu が勝手に立ち上がるとき](start/claude-mcp.md#stray-launch) と [見張りの道具が警告したとき](start/claude-mcp.md#trouble) にあります。
