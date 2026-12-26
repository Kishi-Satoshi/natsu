---
title: 人を止める・取り消す
description: 管理者向け。ある人を今すぐログアウトさせる・使えなくする・戻す。中継の止めたメール・Exclude・パスキーの削除・Revoke の4つを使う
updated: 2026-12-26
sources: README.md, docs/plans/2026-10-20-help.md, relay/access.mjs, src/main.js, src/mainlib.js, docs/plans/2026-12-26-passkey-help.md
related: admin/seats, admin/relay-limits, trouble/login-trouble
---

人を止めるのは管理者の仕事です。Cloudflare の画面だけで行います（PowerShell は使いません）。
ここでは、会社のメールの `@` より後ろを `<会社のドメイン>` と書きます。

## 今すぐログアウトさせる {#revoke}

**Zero Trust** → **Team & Resources** → **Users** → その人に印 → **Action** → **Revoke**。

- その人の全部の app のログインが切れます。app は、文字起こしの中継（音声を OpenAI へ取り次ぐ NaTsu のサーバー）とこのヘルプです。
- **Revoke** だけでは、その人はまたログインできます。止めるには次の「使えなくする」をします。
- 取り消された人の PC は、次の区間（文字起こしのために録音を区切ったひとまとまりの音声）で「ログインが切れたため…」と ［ログインし直す］ を出し、PC の中で文字起こしを続けます。ローカル AI の準備をしていない PC は、音声を残して ［ログイン］ の帯を出します（外へは送りません）。

## 使えなくする {#block}

**会社のメールを止めるだけでは止まりません。** パスキーを登録した人は、メールが届かなくてもログインできます。
次の4つを全部します（パスキーの分は Cloudflare の資料で確かめた手順です。4つを通しては、まだ試していません）。

1. **中継の止めたメール:** Cloudflare の画面で **Storage & Databases** → **D1** → `natsu-relay` → **Console** を開き、下の命令を入れて **Execute** します。これだけで、中継とこのヘルプは、ログインの方法に関係なくその人を断ります。2 から 4 は、ログインそのものを止める守りです。
2. **Exclude:** **Access controls** → **Applications** で、`natsu-relay` と `natsu-help` の**両方**の app の **Configure** →「Policies」にある、Allow の決まり全部に、**Add exclude** で「Emails」→ その人のメールを足して **Save** します。決まりは、メールのコード用とパスキー用に分かれています。パスキー用は2つの app で共通なので、1回足せば両方に効きます。
3. **パスキーを消す:** **Zero Trust** → **Team & Resources** → **Users** → その人の名前 → **User identity** → **Passkeys** の **…** → **Delete** → 確かめの画面でもう一度 **Delete**。2つ以上あれば全部消します。
4. **Revoke:** 上の「今すぐログアウトさせる」をします。パスキーを消しただけでは、開いているログインは切れません。

1 で入れる命令:

```
INSERT INTO blocked_emails (email, at) VALUES ('<メール（小文字）>', CAST(strftime('%s','now') AS INTEGER));
```

`'<…>'` の所は、引用符を残して、中をその人のメールアドレス（小文字）に替えてください。

> [!NOTE]
> Access の Exclude はメールちょうどしか見ません。だから中継の止めたメールにも必ず入れます。`+` の付いた別名（`名前+何か@<会社のドメイン>`）は、中継がいつも断ります。

## スマートフォンをなくした人 {#lost-phone}

上の「使えなくする」の 3 と 4 だけをします。なくしたスマートフォンのブラウザにもログインが残っていることがあるので、**Revoke** も必ずします。
その人の PC のログインも切れるので、メールのコードで入り直してもらい、新しいスマートフォンで登録し直してもらいます（[登録する](start/login.md#passkey-add)）。

## 戻す {#unblock}

両方の app の Exclude を、足した決まり全部から消し、D1 の **Console** で次を **Execute** します。

```
DELETE FROM blocked_emails WHERE email = '<メール>';
```

消したパスキーは戻りません。使うときは、その人に登録し直してもらいます。

## 覚えておくこと {#notes}

- 辞めた人は、会社のメールも止まっていることを確かめてください。コードが届くと、新しいパスキーを登録できます。
- 全員を一度ログアウトさせるときは、**Applications** → app の **Configure** → **Revoke existing tokens**。
- Worker 単位の Access は外さないでください。外しても、もう出たログインは期限（1 か月）まで中継で通ります。
