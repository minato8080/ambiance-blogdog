# インフラ・実装設計

## 技術スタック

| 項目                       | 採用技術                                  |
| -------------------------- | ----------------------------------------- |
| 言語                       | Go 1.26+（`go.mod` の `go 1.26.2`）       |
| HTTPフレームワーク         | `net/http`（標準ライブラリ）              |
| DBドライバ                 | `github.com/jackc/pgx/v5`                 |
| ベクトル型                 | pgvector 0.7.0+（`halfvec`）/ `github.com/pgvector/pgvector-go` |
| マイグレーション           | `github.com/golang-migrate/migrate`       |
| RSSパーサー                | `github.com/mmcdole/gofeed`               |
| HTMLパーサー（クローラー） | `github.com/PuerkitoBio/goquery`          |
| OpenAI SDK                 | `github.com/sashabaranov/go-openai`       |
| ULID生成                   | `github.com/oklog/ulid/v2`                |
| テスト                     | `testing` + `github.com/stretchr/testify` |
| コンテナ                   | Docker / docker-compose                   |
| 画面・API の入口           | Cloudflare Workers（TypeScript、Wrangler） |
| 利用者のログイン           | Cloudflare Access                         |

---

## ディレクトリ構成

```
ambiance-blogdog/
├── cmd/
│   ├── api/
│   │   └── main.go                   # APIサーバー エントリポイント（Cloud Run）
│   ├── crawler/
│   │   └── main.go                   # クローラー エントリポイント（Cloud Run Jobs）
│   └── evalsearch/
│       └── *.go                      # 類似検索の改善案を既存データで評価する開発用ツール（docs/evaluation.md）
├── internal/
│   ├── handler/
│   │   ├── similar.go                # GET /similar
│   │   ├── random.go                 # GET /random
│   │   ├── blogs.go                  # GET /blogs（管理用）
│   │   ├── stats.go                  # GET /stats（管理用）
│   │   └── keywords.go               # GET /keywords（管理用）
│   ├── crawler/
│   │   ├── discovery.go              # はてなブログ公開ページからブログURL収集
│   │   ├── historical.go             # 過去記事の時間断面サンプリング
│   │   ├── recent.go                 # ブックマーク数0の最新エントリー収集
│   │   ├── indexer.go                # 記事インデックス構築
│   │   ├── syncer.go                 # 差分更新
│   │   ├── embed.go                  # indexer/syncer が使う Embedding 生成インターフェース
│   │   └── scheduler.go              # 全フェーズのインプロセス スケジューリング（開発用）
│   ├── rss/
│   │   └── fetcher.go                # RSSフィード取得・パース
│   ├── tfidf/
│   │   └── tfidf.go                  # TF-IDF によるキーワード抽出
│   ├── style/
│   │   └── style.go                  # 文体特徴量の抽出（現在は evalsearch のみが使用）
│   ├── embedding/
│   │   └── openai.go                 # OpenAI Embeddings APIクライアント（並列制限付き）
│   ├── repository/
│   │   ├── blog.go                   # blogs テーブル CRUD
│   │   ├── article.go                # articles テーブル CRUD + ベクトル検索
│   │   └── keyword.go                # crawler_keywords テーブル CRUD
│   ├── middleware/
│   │   ├── apikey.go                 # APIキー認証ミドルウェア
│   │   └── logger.go                 # リクエストログ
│   └── model/
│       ├── blog.go
│       ├── article.go
│       └── platform.go
├── migrations/
│   ├── 001_create_platforms.{up,down}.sql
│   ├── 002_create_blogs.{up,down}.sql
│   ├── 003_create_articles.{up,down}.sql
│   ├── 004_articles_fk_cascade.{up,down}.sql
│   ├── 005_create_crawler_keywords.{up,down}.sql
│   ├── 006_articles_embedding_halfvec.{up,down}.sql  # embedding を halfvec(512) に変換、IVFFlat 削除
│   ├── 007_articles_embedding_storage_main.{up,down}.sql  # embedding を行内保存（STORAGE MAIN）に変更
│   └── embed.go
├── worker/                           # 画面の配信と API の中継を行う Cloudflare Worker
│   ├── src/
│   │   ├── index.ts                  # エントリポイント（public/ のファイルを組み込む）
│   │   └── app.ts                    # ログイン検証・画面配信・/api/* の中継
│   ├── test/app.test.ts
│   ├── wrangler.jsonc
│   └── package.json
├── public/                           # Worker に組み込む画面のファイル
│   ├── admin.html                    # 管理画面
│   ├── viewer.html                   # ビューワー
│   ├── api.js                        # 両画面の共通処理: /api/* の呼び出し（ログイン期限切れ時は再読み込み）、外部由来の値のエスケープ
│   └── style.css
├── .github/
│   └── workflows/
│       └── deploy.yml                # CI/CD（master push → Cloud Run / Cloudflare Workers デプロイ）
├── open-api/
│   └── similar.yaml                  # OpenAPI仕様
├── config/
│   └── config.go
├── docs/                             # 要件定義・設計書・運用手順
├── docker-compose.yml
├── Dockerfile
├── Makefile
├── go.mod
├── go.sum
└── README.md
```

---

## 環境変数

### 共通

| 変数名                  | デフォルト              | 説明                                          |
| ----------------------- | ----------------------- | --------------------------------------------- |
| `PORT`                  | `8080`                  | サーバーポート                                |
| `DATABASE_URL`          | —（必須）               | PostgreSQL接続文字列                          |
| `OPENAI_API_KEY`        | —（必須）               | OpenAI APIキー                                |
| `OPENAI_EMBEDDING_MODEL`| `text-embedding-3-small`| 使用するEmbeddingモデル名。次元数は `embedding.Dimensions`（512）固定で API に指定するため、`dimensions` 指定に対応したモデル（text-embedding-3 系）に限る |
| `API_KEY`               | —（必須）               | 全エンドポイントの認証キー。Worker の Secret `API_KEY` と同じ値にする |
| `CRAWL_CONCURRENCY`     | `5`                     | OpenAI API 並列呼び出し数上限                 |
| `EMBED_MAX_CHARS`       | `1000`                  | `/similar` オンデマンド解析時に Embedding に使う本文の最大文字数（indexer/syncer は RSS 本文の先頭500文字固定で、この値は使わない） |
| `CORS_ALLOWED_ORIGINS`  | `*`                     | 許可CORSオリジン（カンマ区切り）              |
| `LOG_LEVEL`             | `info`                  | ログレベル（debug/info/warn/error）           |

### Cloudflare Worker

| 変数名       | 種類   | 説明                                                                    |
| ------------ | ------ | ----------------------------------------------------------------------- |
| `API_ORIGIN` | 変数   | Cloud Run の API の URL。デプロイ時に `--var` で渡す                    |
| `API_KEY`    | Secret | API の `API_KEY` と同じ値。`npx wrangler secret put API_KEY` で登録する |

### クローラー固有

| 変数名                        | デフォルト        | 対象フェーズ    | 説明                                                        |
| ----------------------------- | ----------------- | --------------- | ----------------------------------------------------------- |
| `CRAWLER_PHASE`               | `indexer`         | 共通            | 実行フェーズ（gather/indexer/syncer）。`gather` は discovery→historical→recent を順に実行。サブフェーズ（discovery/historical/recent）の単独指定も可 |
| `TFIDF_SAMPLE_SIZE`           | `500`             | discovery       | TF-IDF コーパスサイズ（記事数）                             |
| `TFIDF_KEYWORD_COUNT`         | `20`              | discovery       | TF-IDF 抽出キーワード数                                     |
| `INDEX_BATCH_SIZE`            | `50`              | indexer         | 1回あたりの処理ブログ数                                     |
| `INDEX_MAX_ERROR_COUNT`       | `3`               | indexer         | ブログ削除に移行するエラー連続回数                          |
| `MAX_ARTICLES_PER_BLOG`       | `5`               | indexer/syncer  | 1ブログあたりのインデックス上限記事数                       |
| `SYNC_STALENESS_DAYS`         | `30`              | syncer          | 差分チェック対象とする最終同期からの経過日数                |
| `SYNC_BATCH_SIZE`             | `50`              | syncer          | 1回あたりの処理ブログ数                                     |
| `SYNC_MAX_ERROR_COUNT`        | `3`               | syncer          | error 状態に移行するエラー連続回数                          |
| `CRAWL_DATE_FROM`             | `2010-01-01`      | historical      | 過去クロールの対象開始日                                    |
| `CRAWL_DATE_TO`               | `（1年前の日付）` | historical      | 過去クロールの対象終了日                                    |
| `HISTORICAL_BOOKMARK_MAX`     | `200`             | historical      | ブックマーク数検索の上限（0〜N のランダム）                 |
| `HISTORICAL_DATE_WINDOW_DAYS` | `7`               | historical      | 日付範囲検索のウィンドウ幅（日）                            |
| `HISTORICAL_DATE_USERS_MAX`   | `2`               | historical      | 日付範囲検索のブックマーク数上限（0〜N）                    |
| `CRAWL_INTERVAL_MIN`          | `360`             | Scheduler       | discovery フェーズの実行間隔（分）                          |
| `SYNC_INTERVAL_MIN`           | `60`              | Scheduler       | indexer フェーズの実行間隔（分）                            |
| `HISTORICAL_INTERVAL_MIN`     | `1440`            | Scheduler       | historical フェーズの実行間隔（分）                         |
| `RECENT_INTERVAL_MIN`         | `30`              | Scheduler       | recent フェーズの実行間隔（分）                             |

> Scheduler 系の変数はインプロセス スケジューリング（`scheduler.go`）用。本番の Cloud Run Jobs では Cloud Scheduler がトリガーを担うため不要。

---

## デプロイ・運用

### 環境構成

- **開発環境**: Docker Compose（Go + PostgreSQL + pgvector）
- **本番環境**:
  - Cloudflare Workers — 画面の配信と API の中継（`blogdog-web`、無料枠）。URL は `https://blogdog-web.minato8080-apps.workers.dev`
  - Cloudflare Access — 利用者のログイン（無料枠、50人まで）。許可するのは Cloudflare アカウントのメンバーだけで、ログインの有効期間は24時間
  - Cloud Run — Go API（`blogdog-api`、asia-northeast1）。全エンドポイントが APIキー必須で、Worker からのみ呼び出す
  - Cloud Run Jobs — Goクローラー 3ジョブ（毎週日曜 JST、パイプライン順に実行）
    - `blogdog-crawler-gather` — 毎週日曜 3:00 JST（discovery → historical → recent を順次実行）
    - `blogdog-crawler-indexer` — 毎週日曜 4:00 JST
    - `blogdog-crawler-syncer` — 毎週日曜 5:00 JST
    - `blogdog-crawler-gather` は作成済み（2026-11-02 のデプロイで確認）。スケジューラーと旧 discovery / historical / recent ジョブの整理状況は未確認（`docs/tasks.md` §10）
  - Cloud Scheduler — 各ジョブのトリガー（`CRAWLER_PHASE` 環境変数でフェーズ選択）。無料枠3ジョブ以内に収まる。運用コマンドは `docs/operations.md` を参照
  - Neon — PostgreSQL + pgvector（無料枠）

### 認証

```
ブラウザ → Cloudflare Access（ログイン） → Worker（blogdog-web） → Cloud Run（blogdog-api） → Neon
```

1. Access が Worker 全体を保護し、許可した利用者だけを通す
2. Worker は `ctx.access` でログイン済みかを確かめ、なければ画面も含めて 403 を返す（Access の設定漏れで公開されないようにするため）
3. Worker は `/api/similar` などを API の `/similar` などに中継し、`API_KEY` を付ける。ブラウザの Cookie や JWT は API に渡さない
4. API は `API_KEY` のないリクエストを 401 で拒否する。Cloud Run の URL を直接呼んでもログインは回避できない

> 画面は Workers の Static Assets ではなく Text モジュールとして Worker に組み込む。Static Assets を使うと `ctx.access` が Worker に渡らないため。画面のファイルを追加するときは `worker/src/index.ts` の `pages` にも追加する。
>
> Workers の無料枠（1日10万リクエスト）と Access の人数枠は Cloudflare アカウント全体で共有する。DB とクローラーを Cloudflare に移していないのも、無料枠を他のプロジェクトと共有しているため。

### 監視・ログ

- ログ: 構造化JSONログ（`log/slog`）を標準出力に出力。Cloud Run のログエクスプローラーで参照。
- アラート: Cloud Run の障害通知（Cloud Monitoring）

### CI/CD

- `master` push → GitHub Actions が自動デプロイ
  1. Docker イメージをビルドして Artifact Registry（asia-northeast1）に push
  2. Cloudflare Worker をデプロイ（API の URL は Cloud Run から取得）
  3. Cloud Run（API）をデプロイ
  4. 全クローラー Jobs のイメージを更新
- 必要な GitHub Secrets:
  - `GCP_SA_KEY`（サービスアカウントJSONのbase64）
  - `CLOUDFLARE_API_TOKEN`（Workers の編集権限を持つトークン）
  - `CLOUDFLARE_ACCOUNT_ID`
- 初回の設定手順は `docs/operations.md` の「Cloudflare の初期設定と切り替え」を参照
