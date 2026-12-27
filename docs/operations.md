# 運用手順

## Cloudflare の初期設定と切り替え

Firebase Hosting から Cloudflare Workers に切り替えるときに1回だけ行う。1〜5 が終わるまで master にデプロイしないこと（GitHub の Secrets が未登録なら Worker のデプロイで止まり、API は更新されない）。

1. Worker を作成する。この時点では Access がないため、すべて 403 になる。

   ```powershell
   Set-Location worker
   npm ci
   npx wrangler login
   npx wrangler deploy --var "API_ORIGIN:$(gcloud run services describe blogdog-api --region=asia-northeast1 --project=ambiance-blogdog --format='value(status.url)')"
   ```

2. Cloud Run の `API_KEY` と同じ値を Worker に登録する（入力を求められるので貼り付ける）。

   ```powershell
   npx wrangler secret put API_KEY
   ```

3. Cloudflare ダッシュボードの Workers & Pages → `blogdog-web` → Access → **Protect this Worker behind Access** で **All traffic** を選び、許可する利用者を設定する。Zero Trust が未設定なら先に有効化する。個別のメールアドレスだけを許可する場合は、作成された Access アプリケーションを Zero Trust 側で編集する。
4. GitHub の Secrets に `CLOUDFLARE_API_TOKEN`（Workers の編集権限）と `CLOUDFLARE_ACCOUNT_ID` を登録する。
5. Worker の URL を開き、ログイン画面が出ること、ログイン後に検索と `/admin.html` が動くこと、許可していないアカウントが拒否されることを確認する。更新前の API でも動く。
6. master にデプロイする。以後は Cloud Run の URL を直接呼ぶと 401 になり、Firebase の旧画面は使えなくなる。
7. 問題がなければ Firebase Hosting を停止する。

   ```powershell
   npx firebase-tools@15.26.0 hosting:disable --project=ambiance-blogdog
   ```

元に戻す場合は、この変更を取り消すコミットを master にデプロイする（DB の変更はない）。

### `API_KEY` を変更する

Cloud Run の環境変数と Worker の Secret を続けて更新する。両方がそろうまで、画面からの呼び出しは 502 `API_KEY_REJECTED` になる。

---

## Cloud Scheduler ジョブ管理

クローラーの定期実行は Cloud Scheduler で管理している。以下のコマンドで一時停止・再開が可能。

### 前提

`gcloud` が Python 3.10 のクラッシュ問題を抱えている場合は、先頭に環境変数を設定する。

```powershell
$env:CLOUDSDK_PYTHON = "C:\Users\fujin\AppData\Local\Programs\Python\Python310\python.exe"
```

### ジョブ一覧確認

```powershell
gcloud scheduler jobs list --location=asia-northeast1 --project=ambiance-blogdog
```

### 全ジョブ停止

```powershell
foreach ($job in @("gather", "indexer", "syncer")) {
  gcloud scheduler jobs pause "blogdog-crawler-$job" --location=asia-northeast1 --project=ambiance-blogdog
}
```

### 全ジョブ再開

```powershell
foreach ($job in @("gather", "indexer", "syncer")) {
  gcloud scheduler jobs resume "blogdog-crawler-$job" --location=asia-northeast1 --project=ambiance-blogdog
}
```

### 個別ジョブの停止・再開

```powershell
# 停止
gcloud scheduler jobs pause blogdog-crawler-{フェーズ名} --location=asia-northeast1 --project=ambiance-blogdog

# 再開
gcloud scheduler jobs resume blogdog-crawler-{フェーズ名} --location=asia-northeast1 --project=ambiance-blogdog
```

フェーズ名: `gather` / `indexer` / `syncer`

---

## ジョブの手動実行

スケジュールを待たずに即時実行したい場合は Cloud Run Jobs を直接トリガーする。

```powershell
gcloud run jobs execute blogdog-crawler --update-env-vars CRAWLER_PHASE={フェーズ名} --region=asia-northeast1 --project=ambiance-blogdog
```

---

## コンソールリンク

- Cloud Scheduler: https://console.cloud.google.com/cloudscheduler?project=ambiance-blogdog
- Cloud Run Jobs: https://console.cloud.google.com/run/jobs?project=ambiance-blogdog
