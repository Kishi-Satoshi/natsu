---
title: Claude を入れてログインする
description: 要約に使う Claude を、［設定］の「要約」のボタンで入れてログインする
updated: 2026-12-27
sources: README.md, INSTALL.md, src/renderer/app.html, src/main.js, src/claude-cli.js
related: start/getting-started, start/what-natsu-does, start/login
---

要約は、ご自分の Claude のアカウントで作ります。
要約に使うのは、この PC に入れる Anthropic の公式のソフト（正式な名前は Claude Code）です。Claude デスクトップとは別に入れます。
Claude の有料のプラン（Pro・Max・Team・Enterprise）が要ります。
PowerShell を打たなくても、［設定］→［要約］のボタンで用意できます（サイドバーの ［設定］ を押し、左の列の ［要約］ を押します）。

## 入れてログインする {#steps}

1. 要約に使う Claude が見つからないときは ［Claude を入れる］ が出ます。押すと PowerShell の窓が開き、Anthropic の公式の入れ方 `irm https://claude.ai/install.ps1 | iex` を実行します（管理者の権限は要りません）。終わったら窓を閉じてください。NaTsu が確かめ直します。入れられなかったときは、窓に元の理由が赤い字で出て、その下に「NaTsu: 要約に使う Claude を入れられませんでした。上の赤い字が理由です。この窓を閉じて、NaTsu の画面の案内を見てください。」と出ます（0.22.1 から）。続くときは、赤い字を写して、Teams の NaTsu のチャンネルで担当に渡してください。
2. ［Claude にログイン］ を押すと、ログインの窓が開きます。案内に従って claude.ai のアカウントでログインします。NaTsu はログインの情報を読みません。
3. 「ログイン済み」か「ログイン済み（確かめ済み）」と出れば使えます。

> [!NOTE]
> 入れる窓とログインの窓を閉じると、NaTsu は決まった1語だけの小さな要求を1つ送って、要約を頼めるかを確かめます。ご自分のプランの上限をほんの少し使います。文字起こしは送りません。

## 自分で入れるとき {#manual}

1. PowerShell で `irm https://claude.ai/install.ps1 | iex` を実行します（管理者の権限は要りません）。
2. PowerShell を開き直して `claude` と打ち、claude.ai のアカウントでログインします。終わったら `/exit` で閉じます。
3. `claude auth status` を実行し、`"authMethod": "claude.ai"` と出ることを確かめます。
4. NaTsu の ［設定］→［要約］ を開き直し、「ログイン済み」と出れば使えます。

## 気をつけること {#notes}

- Claude が API キー（従量課金）で動く設定のときは、NaTsu は要約を作らずに知らせます（各自の Claude のプランだけを使うため）。
- 入れる窓とログインの窓が開いている間は、［設定］→［要約］のボタンは押せません（設定を開き直しても同じです）。窓を閉じると、NaTsu が確かめ直してボタンが戻ります（0.22.1 から）。
- ［Claude を入れる］ は、インターネットから取った Anthropic の入れる命令をそのまま実行します。会社の PC で決まりがあるときは、情報システムに確かめてから押してください。
- 要約は、ご自分の Claude のプランの上限（5時間ごと・週ごと。Claude のチャットと同じ上限）を使います。
