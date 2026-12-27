# API詳細設計

## エンドポイント一覧

| メソッド | パス        | 認証    | 説明                         |
| -------- | ----------- | ------- | ---------------------------- |
| `GET`    | `/similar`  | APIキー | 類似記事取得                 |
| `GET`    | `/random`   | APIキー | ランダム記事 + 類似記事取得  |
| `GET`    | `/blogs`    | APIキー | 収集済みブログ一覧（管理用） |
| `GET`    | `/stats`    | APIキー | クロール統計情報（管理用）   |
| `GET`    | `/keywords` | APIキー | クローラーキーワード一覧（管理用） |

---

> 全エンドポイントで `Authorization: Bearer <API_KEY>` が必須。キーを持つのは Cloudflare Worker だけで、利用者は Cloudflare Access でログインし、Worker の `/api/similar` などを経由して呼び出す（`design-infrastructure.md` の「認証」）。
>
> キーが不正な場合、API はどのエンドポイントでも 401 `{"error":"unauthorized"}` を返す。Worker はこれを 502 `API_KEY_REJECTED` に変えて返す。

### Worker が返すエラー

| HTTPステータス | コード               | 説明                                        |
| -------------- | -------------------- | ------------------------------------------- |
| 403            | `ACCESS_REQUIRED`    | Cloudflare Access を通っていない            |
| 404            | `NOT_FOUND`          | 画面または中継対象の API が存在しない       |
| 405            | `METHOD_NOT_ALLOWED` | GET 以外                                    |
| 502            | `API_UNREACHABLE`    | API に接続できない（30秒でタイムアウト）    |
| 502            | `API_KEY_REJECTED`   | Worker と API の `API_KEY` が一致していない |
| 503            | `NOT_CONFIGURED`     | Worker の `API_ORIGIN` / `API_KEY` が未設定 |

---

## `GET /similar` — 類似記事取得

### クエリパラメータ

| パラメータ | 型     | 必須 | 説明                                |
| ---------- | ------ | ---- | ----------------------------------- |
| `url`      | string | ✅   | 類似記事を探したい対象記事のURL     |
| `limit`    | int    | ❌   | 返却件数（デフォルト: 10、最大: 20。20 を超える値は 20 に丸める。1 未満・非整数は 400） |

### 処理フロー

```
1. url パラメータを検証
2. DBにインデックス済みか確認
   a. インデックス済み: 既存のEmbeddingを使用
   b. 未登録: 記事URLをフェッチ → HTMLパース → Embedding生成 → DBにUPSERT
      （ブログが未登録なら blogs に status=pending で登録）
3. pgvectorでコサイン類似度検索（対象記事自身と同一ブログの記事を除外）。ベクトル索引は使わず全件比較し、上位 limit 件に絞ってから blogs と結合する
4. limit件数でレスポンスを返却
```

> 未登録記事の Embedding 入力は `<title>` + 本文先頭 `EMBED_MAX_CHARS` 文字（詳細は `design-function-crawler.md` の「Embedding の入力テキスト」）。

> オンデマンドで解析するため、未登録記事でも類似記事を返せる。
> UPSERTにより、次回以降は既存Embeddingを再利用して高速に応答する。

### レスポンス（200 OK）

```json
{
  "source": {
    "url": "https://example.hatenablog.com/entry/2024/01/01/post1",
    "title": "Goで始めるWebAPI開発",
    "blog_url": "https://example.hatenablog.com",
    "blog_name": "Example Blog"
  },
  "similar_articles": [
    {
      "url": "https://another.hatenablog.com/entry/2024/02/01/post2",
      "title": "GoのHTTPハンドラ設計パターン",
      "blog_url": "https://another.hatenablog.com",
      "blog_name": "Another Blog",
      "published_at": "2024-02-01T10:00:00+09:00",
      "tags": ["Go", "API"],
      "similarity": 0.91
    }
  ],
  "total": 4
}
```

> `blog_url` / `blog_name` / `published_at` は値が無い場合は省略される。`source.blog_url` は記事URLのスキーム+ホスト。

### エラーレスポンス

| HTTPステータス | コード                  | 説明                                |
| -------------- | ----------------------- | ----------------------------------- |
| 400            | `INVALID_PARAMS`        | パラメータ不正                      |
| 422            | `ARTICLE_FETCH_FAILED`  | 対象記事URLのフェッチ・パースに失敗 |
| 500            | `INTERNAL_ERROR`        | 類似記事検索（DB）に失敗            |
| 503            | `EMBEDDING_UNAVAILABLE` | Embedding API呼び出し失敗           |

---

## `GET /random` — ランダム記事 + 類似記事取得

インデックス済み記事からランダムに1件選び、その類似記事一覧を返す。`/similar` と同一レスポンス形式。

### クエリパラメータ

| パラメータ | 型  | 必須 | 説明                                |
| ---------- | --- | ---- | ----------------------------------- |
| `limit`    | int | ❌   | 返却件数（デフォルト: 10、最大: 20） |

### 処理フロー

```
1. embedding を持つ記事からランダムに1件取得（id だけで並べ替えて選び、主キーで全列を取得）
2. pgvector でコサイン類似度検索（対象記事自身・同一ブログを除外、全件比較）
3. source + similar_articles を返却
```

### レスポンス（200 OK）

`/similar` と同形式。

```json
{
  "source": {
    "url": "https://example.hatenablog.com/entry/2024/01/01/post1",
    "title": "Goで始めるWebAPI開発",
    "blog_url": "https://example.hatenablog.com",
    "blog_name": "Example Blog"
  },
  "similar_articles": [...],
  "total": 4
}
```

### エラーレスポンス

| HTTPステータス | コード           | 説明                             |
| -------------- | ---------------- | -------------------------------- |
| 400            | `INVALID_PARAMS` | パラメータ不正                   |
| 503            | `NO_ARTICLES`    | インデックス済み記事が存在しない |
| 500            | `INTERNAL_ERROR` | DB取得失敗                       |

---

## `GET /blogs` — 収集済みブログ一覧

> APIキー認証必須（`Authorization: Bearer <API_KEY>`）

### クエリパラメータ

なし

### レスポンス（200 OK）

```json
{
  "blogs": [
    {
      "id": "01J...",
      "blog_url": "https://example.hatenablog.com",
      "name": "Example Blog",
      "status": "ready",
      "error_count": 0,
      "last_synced_at": "2024-03-01T12:00:00+09:00",
      "discovered_at": "2024-01-01T00:00:00+09:00"
    }
  ],
  "total": 1
}
```

#### `status` の値

| 値         | 説明                               |
| ---------- | ---------------------------------- |
| `pending`  | クロール待ち                       |
| `indexing` | インデックス構築中                 |
| `ready`    | インデックス済み（検索対象）       |
| `error`    | エラー状態（連続失敗によりスキップ）|

### エラーレスポンス

| HTTPステータス | コード           | 説明             |
| -------------- | ---------------- | ---------------- |
| 401            | `UNAUTHORIZED`   | APIキー不正      |
| 500            | `INTERNAL_ERROR` | DB取得失敗       |

---

## `GET /stats` — クロール統計情報

> APIキー認証必須（`Authorization: Bearer <API_KEY>`）

### クエリパラメータ

なし

### レスポンス（200 OK）

```json
{
  "blogs": {
    "total": 120,
    "by_status": {
      "pending": 10,
      "indexing": 3,
      "ready": 105,
      "error": 2
    }
  },
  "articles": {
    "total": 498
  }
}
```

### エラーレスポンス

| HTTPステータス | コード           | 説明             |
| -------------- | ---------------- | ---------------- |
| 401            | `UNAUTHORIZED`   | APIキー不正      |
| 500            | `INTERNAL_ERROR` | DB取得失敗       |

---

## `GET /keywords` — クローラーキーワード一覧

> APIキー認証必須（`Authorization: Bearer <API_KEY>`）

### クエリパラメータ

なし

### レスポンス（200 OK）

```json
{
  "keywords": ["実体験", "Go言語", "機械学習"],
  "total": 3
}
```

> クローラーが未実行の場合は `keywords` が空配列になる。

### エラーレスポンス

| HTTPステータス | コード           | 説明             |
| -------------- | ---------------- | ---------------- |
| 401            | `UNAUTHORIZED`   | APIキー不正      |
| 500            | `INTERNAL_ERROR` | DB取得失敗       |
