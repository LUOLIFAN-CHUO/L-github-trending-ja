# [![L-GitTok — 今日の GitHub Trending を、一枚ずつ読む。日本語・英語・中国語の索引箱から飛び出すカードの挿絵](assets/readme/hero.webp)](https://github-trending-preview.a72228937.workers.dev/)

**[今日のカードを読む ↗](https://github-trending-preview.a72228937.workers.dev/)** · [作品紹介](https://l-ibrary.pages.dev/library/l-github-trending-ja/)

毎朝、GitHub Trending の上位（最大 30 件）を取得し、説明と README の冒頭を日本語・英語・中国語のカードにします。ログインも API キーも要りません。

![カードを左右にめくる様子。リポジトリ名、当日の追加スター、日本語の説明、README の冒頭が 1 枚に並ぶ](assets/readme/swipe.gif)

| 操作 | キーボード | スマホ |
| --- | --- | --- |
| 次へ / 前へ | <kbd>→</kbd> / <kbd>←</kbd> | 上 / 下にスワイプ |
| GitHub で開く | <kbd>Enter</kbd> | 「GitHub で開く」をタップ |
| 原文と訳文を切り替える | <kbd>T</kbd> | 「原文を見る」をタップ |

## 同じカードを、三つの言語で

<p align="center">
  <img src="assets/readme/languages.webp" width="820" alt="スマホで見た同じリポジトリのカード。左から日本語、英語、中国語">
</p>

## 毎朝の流れ

1. **取得** — 08:17（日本時間）に GitHub Actions が動き、Trending と各 README の冒頭を集めます。
2. **翻訳** — Claude API で、足りない言語の訳を作ります。
3. **配信** — 静的サイトにまとめ、Cloudflare Workers で公開します。前回分のカードも残ります。

読む人の画面から翻訳 API を呼ばないので、閲覧が増えても翻訳の費用は増えません。

## 手元で動かす

Node.js 22.18 以上が必要です。

```sh
npm ci
npm run build:site -- --catalog tests/fixtures/public-catalog.json
npm run preview:site
```

`http://127.0.0.1:8788/` で開きます。テスト用のデータを使うので、API キーも外部への通信も要りません。

<details>
<summary>開いたカードをその場で中国語に訳す「自用版」を起動する</summary>

Claude API のキーが必要です。

```sh
npm ci
ANTHROPIC_API_KEY=... npm start
```

`http://localhost:8787` で開きます。ポートは環境変数 `PORT` で変えられます。

</details>

<details>
<summary>自分の環境に配信する</summary>

`.github/workflows/publish-site.yml` は、毎日 08:17（日本時間）に GitHub の `preview` 環境を使って配信します。手動起動も既定は `preview` です。配信先の GitHub 環境に次を設定します。

| 種類 | 名前 | 用途 |
| --- | --- | --- |
| 変数 | `PUBLIC_SITE_URL` | 配信先の URL。前回のカタログの取得と配信後の確認に使う |
| 変数 | `CLOUDFLARE_WORKER_NAME` | 配信先の Worker 名 |
| 変数 | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare のアカウント |
| シークレット | `CLOUDFLARE_API_TOKEN` | Wrangler の配信 |
| シークレット | `ANTHROPIC_API_KEY` | 翻訳 |
| シークレット | `TRENDING_READ_TOKEN` | 任意。README の取得で Actions の `GITHUB_TOKEN` より優先する読み取り用トークン |
| 変数 | `WEB_ANALYTICS_TOKEN` | 任意。配信先の Cloudflare Web Analytics |

新しい配信先に初めて配信するときは、手動起動で `initial` を有効にします。手順と復旧は [実行環境 §10](docs/design/06-runtime.md#10-公開版の実行環境) にあります。

当日の公開後に README の取得が失敗した場合は、同じ環境で手動起動し、`retry_readmes` を有効にします。失敗した分だけを再取得し、必要な翻訳を作ります。ランキングと前回分は変わりません。通常の実行では、公開済みの当日分を飛ばします。

</details>

## 開発

| 用途 | コマンド |
| --- | --- |
| コミット前の検査 | `npm run check` |
| 自動テスト | `npm test` |
| 型検査 | `npm run typecheck` |
| 書式検査 | `npm run format:check` |

仕様は [SPEC.md](SPEC.md)、設計は [docs/design/](docs/design/README.md) にあります。

## ライセンス

[MIT](LICENSE)。配信物に含むフォント「霞鹜文楷 Screen」は SIL Open Font License 1.1 です。
