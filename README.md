# GitHub トレンド・スワイプビューア

GitHub のトレンドを 1 件ずつカードで読むビューア。説明と README の冒頭を中国語（簡体字）・日本語・英語で表示する。

- **公開版** — 毎日 1 回、トレンドの先頭 30 件を取得して訳し、静的サイトとして配信する。閲覧にログインと API キーは要らない。
- **自用版** — 手元で起動するビューア。開いたカードをその場で中国語に訳す。

## 必要なもの

- Node.js 22.18 以上
- 翻訳には Claude API のキー（環境変数 `ANTHROPIC_API_KEY`）

## 公開版をローカルで見る

固定のカタログからサイトを組み立てて開く。外部への通信と API キーは要らない。

```sh
npm ci
npm run build:site -- --catalog tests/fixtures/public-catalog.json
npm run preview:site
```

`http://127.0.0.1:8788/` で開く。

## 公開版を配信する

公開版は [GitHub トレンド・スワイプビューア](https://github-trending-preview.a72228937.workers.dev/) で読める。`.github/workflows/publish-site.yml` は毎日 08:17（日本時間）に GitHub の `preview` 環境を使い、同じ URL へ配信する。手動起動も既定は `preview`。配信先の GitHub 環境に次を設定する。

| 種類         | 名前                     | 用途                                                |
| ------------ | ------------------------ | --------------------------------------------------- |
| 変数         | `PUBLIC_SITE_URL`        | 配信先の URL。前回のカタログの取得と配信後の確認    |
| 変数         | `CLOUDFLARE_WORKER_NAME` | 配信先の Worker 名                                  |
| 変数         | `CLOUDFLARE_ACCOUNT_ID`  | Cloudflare のアカウント                             |
| シークレット | `CLOUDFLARE_API_TOKEN`   | Wrangler の配信                                     |
| シークレット | `ANTHROPIC_API_KEY`      | 翻訳                                                |
| シークレット | `TRENDING_READ_TOKEN`    | 任意。README 取得時に Actions の `GITHUB_TOKEN` より優先する読み取り用トークン |
| 変数         | `WEB_ANALYTICS_TOKEN`    | 任意。配信先の Cloudflare Web Analytics              |

新しい配信先に初めて配信するときは、手動起動で `initial` を有効にする。手順と復旧は [実行環境 §10](docs/design/06-runtime.md#10-公開版の実行環境) を参照。

当日の公開後に README の取得が失敗した場合は、同じ環境で手動起動し、`retry_readmes` を有効にする。失敗した分だけを再取得し、必要な翻訳を生成する。ランキングと前回分は保持する。通常の実行では公開済みの当日分をスキップする。

## 自用版を起動する

```sh
npm ci
ANTHROPIC_API_KEY=... npm start
```

`http://localhost:8787` で開く。ポートは環境変数 `PORT` で変えられる。

## 開発

| 用途               | コマンド            |
| ------------------ | ------------------- |
| コミット前の検査   | `npm run check`     |
| 自動テスト         | `npm test`          |
| 型検査             | `npm run typecheck` |
| 書式検査           | `npm run format:check` |

仕様は [SPEC.md](SPEC.md)、設計は [docs/design/](docs/design/README.md) にある。

## ライセンス

[MIT](LICENSE)。配信物に含むフォント「霞鹜文楷 Screen」は SIL Open Font License 1.1。
