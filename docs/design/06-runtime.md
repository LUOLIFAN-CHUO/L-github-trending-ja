# 実行環境設計書: GitHub トレンド・スワイプビューア

> V モデル: L4 詳細設計・インフラ・実行環境 / 確かめるもの: 単体テスト・結合テストを動かす環境
> どこで動き、どう届き、PC の上で何に触り、どこへつながるかを決める。値（秘密情報）は書かない。

ライトモード: 細部は AI の推奨として決め、「（AI 既定）」と付ける。

**実行の形**: local-only（本人の PC で手元のサーバーを起動し、同じ PC のブラウザで開く）
**デプロイ先・実行場所**: 本人の PC（Windows + WSL2 の Linux）。サーバーやホスティングは持たない（01 §6「実行場所」「費用」）
**技術スタック**: TypeScript（Node.js）、Web フレームワーク Hono（Node 用アダプタ `@hono/node-server`）、画面はフレームワークなしの HTML + TypeScript + CSS、テストは Vitest、翻訳は `@anthropic-ai/sdk` と zod、HTML の読み取りは cheerio、Markdown の字句解析は marked、画面の束ねは esbuild、書体は `lxgw-wenkai-screen-webfont`（01 §6。版は土台作成時に選び、ロックファイルと 01 §6「選定した版」に記録する）
**運用者**: 本人（起動・停止・更新・認証情報の設定をすべて行う）

## 構成図とコンポーネント

```mermaid
flowchart LR
    subgraph PC[本人の PC]
      B[Windows のブラウザ<br/>S-01] -- "http://localhost:{PORT}" --> S[手元のサーバー<br/>Node.js + Hono<br/>WSL2 の中・127.0.0.1]
    end
    S -- HTTPS --> GH[github.com / api.github.com]
    S -- HTTPS --> CL[Claude API]
    S -- 読み書き --> F[(保存ファイル<br/>snapshot.json)]
    B -. Enter .-> GHP[GitHub のページ（新しいタブ）]
```

| コンポーネント | 役割 | 形 | 対応する N- |
|--------------|------|----|-----------|
| 手元のサーバー | API-01〜API-04 を答え、JOB-01 を動かし、画面の HTML・JS・CSS と書体を配信する。外部への要求と保存ファイルの読み書きはすべてここから行う | Node.js のプロセス 1 つ。`src/server/main.ts` を Node が TypeScript のまま実行する（型を取り除く機能。Node 22.23 で動くことを 2026-12-10 に確認） | N-01, N-03, N-05, N-06 |
| 画面 | S-01。API を呼び、表示とキー操作を受け持つ | `src/client/` を esbuild で `dist/client/app.js` に束ね、`src/client/index.html` と CSS と一緒にサーバーが配信する | N-01, N-02, N-04 |
| 保存ファイル | T-01（04）。最新 1 回分の一覧・README の冒頭・訳文 | JSON ファイル 1 つ（§3） | N-06 |
| 書体 | LXGW WenKai Screen の woff2（文字範囲ごとに分かれ、使う範囲だけブラウザが読む） | `node_modules/lxgw-wenkai-screen-webfont/` の `style.css` と `files/` を `/fonts/` として配信する | N-04 |

**配信するパス**（API 以外）

| パス | 中身 |
|------|------|
| `/` | `src/client/index.html` |
| `/app.js` | `dist/client/app.js` |
| `/styles/tokens.css`、`/styles/app.css` | `src/client/styles/` の同名ファイル |
| `/fonts/style.css`、`/fonts/lxgwwenkai*.css`（style.css が読み込む 4 つ）、`/fonts/files/*.woff2` | `node_modules/lxgw-wenkai-screen-webfont/` の同名ファイル |

上の表に無いパスは 404 を返す（`/api/` 以下で一覧に無いものも同じ。本文は 05 の共通エラー形式で `E-NOT-FOUND`）。

## 1. 対応環境

| ID | OS / ランタイム | 版の下限 | アーキテクチャ | 検証する環境か | 対応する N- |
|----|---------------|---------|--------------|--------------|------------|
| ENV-01 | Windows 11（10.0.26300）+ WSL2（Ubuntu 24.04）で Node.js、ブラウザは Windows 側の Chrome または Edge | Node.js 22.18（TypeScript をそのまま実行できる版）。ブラウザは CSS の `backdrop-filter` と `mask-image` を扱える版 | x64 | 検証設計書で使う（本人の PC） | N-01〜N-07 |

サーバーは `127.0.0.1` だけで待ち受ける（N-03）。WSL2 の中で 127.0.0.1 に待ち受けたポートに Windows のブラウザから `http://localhost:{PORT}` で届くことを 2026-12-10 に確認した。同じ LAN の他の機械からは届かない。

## 2. 配布・インストール・更新

| 項目 | 内容 |
|------|------|
| 配布形態 | このリポジトリそのもの（公開・パッケージ化はしない） |
| インストール手順 | WSL2 のシェルで `cd` してリポジトリに入り、`npm ci`（初回の土台作成時だけ `npm install`） |
| 起動 | `npm start` — esbuild で画面を束ねてから（`npm run build`）、`node src/server/main.ts` を動かす。起動すると `http://localhost:{PORT}` をターミナルに 1 行出す。Windows のブラウザでそれを開く。Windows のデスクトップのショートカット `GitHub 今日热榜`（図標は `scripts/github-trending.ico`。`scripts/install-windows-shortcut.ps1` が `scripts/github-trending.bat` と図標を `%LOCALAPPDATA%\github-trending-viewer` に写して作る。bat を変えたら作り直す）をダブルクリックしても起動できる: 窓を 1 つ開き、`scripts/windows-start.sh` が動いていれば（API-01 が一覧か E-NO-DATA を返せば）ブラウザを開くだけ、ポートを別のプログラムが使っていれば知らせて止まる、どちらでもなければ鍵を読んで（ファイルの権限が 600 でなければ知らせる）`npm start` し、つながるようになったら既定のブラウザで開く。`PORT` が数字でなければ知らせて止まる |
| 停止 | ターミナルで Ctrl+C。ダブルクリックで起動したときはその窓を閉じる |
| 更新の仕組み | `git pull` → `npm ci` → `npm start`。自動の更新確認は持たない |
| 版の表示 | 起動時の 1 行目に `package.json` の version を出す（例 `github-trending-viewer 0.1.0 — http://localhost:8787`） |
| 署名・検証 | なし（本人が自分のリポジトリから動かすため。依存はロックファイルと `npm ci` の整合確認に任せる） |

## 3. ローカルの資源

| 種類 | 場所 | 内容 | 権限 | 削除の方法 |
|------|------|------|------|-----------|
| 設定ファイル | なし | 設定は環境変数だけ（§4） | — | — |
| 保存データ | `${XDG_DATA_HOME:-$HOME/.local/share}/github-trending-viewer/snapshot.json`（書き込み中だけ同じ場所に `snapshot.json.tmp`）。WSL2 の Linux 側のホームに置く | T-01（04 §3）。1 MB 以下（N-06） | 本人だけが読み書き（ディレクトリ 0700、ファイル 0600。AI 既定） | `rm -r ~/.local/share/github-trending-viewer`（XDG_DATA_HOME を変えた場合はその下）。消すと次に開いたとき「还没有获取过热榜」になる |
| 束ねた画面 | リポジトリの `dist/client/` | `app.js` | 読み書き | リポジトリごと削除（`.gitignore` 対象） |
| 依存と書体 | リポジトリの `node_modules/` | npm の依存（書体を含む） | 読み書き | リポジトリごと削除 |
| ログ | 標準出力（ターミナル） | 起動の 1 行（保存ファイルの場所を含む）、外部への要求の失敗、翻訳ごとのトークン数（N-07）、保存ファイルが読めなかったこと・書けなかったこと、JOB-01 の開始と終了（済んだ件数・失敗した件数）。ファイルには書かない | — | — |
| セキュリティのヘッダ | 全応答 | `Content-Security-Policy: default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`（画面は自分のサーバーの資源だけを読み、他のページに埋め込ませない） | — | — |
| 認証情報 | 本人のホームの `~/.config/jobmkt/api_key`（ディレクトリ 700・ファイル 600。別のプロジェクトと共用）。起動するときだけ読んで環境変数 `ANTHROPIC_API_KEY` に入れる（`~/.bashrc` の alias `trending`） | Claude API の鍵 | — | このリポジトリには置かない。鍵を替えるときはこのファイルを書き換える |

## 4. 設定と秘密情報（値は書かない）

| 名前 | 取得元と優先順 | 用途 | 秘密か | 由来 |
|------|--------------|------|--------|------|
| `ANTHROPIC_API_KEY` | 起動したシェルの環境変数（SDK が読む。サーバーのコードは値を読まず、出さない） | Claude API の認証（API-03） | はい | F-07、R-07-12、N-03 |
| `TRANSLATE_MODEL` | 環境変数。無ければ `claude-haiku-5-5` | 翻訳に使うモデル（05 §5） | いいえ | F-07、N-07 |
| `PORT` | 環境変数。無ければ `8787`（AI 既定） | 待ち受けるポート | いいえ | N-03 |
| `XDG_DATA_HOME` | 環境変数（Linux の標準）。無ければ `$HOME/.local/share` | 保存ファイルの置き場所の親（§3）。テストでは一時ディレクトリを指す | いいえ | F-09、N-06 |

`.env` ファイルは使わない（リポジトリの中に認証情報を置かないため）。鍵は上の表のとおり本人のホームの権限 600 のファイルから起動時に読む。`ANTHROPIC_API_KEY` が無いまま起動した場合も、一覧と README は使える。翻訳だけが E-TRANSLATE-AUTH で失敗し、起動時にターミナルへ「ANTHROPIC_API_KEY が設定されていないため、翻訳は失敗します」と 1 行出す（AI 既定）。

## 5. 外部への接続とオフライン

開くだけなら外へはつながらない。保存した一覧・README の冒頭・訳文はインターネットが無くても読める（AC-09-1）。外へつながるのは、更新を押したとき、その後の JOB-01、まだ保存されていない件を表示したとき（R-09-4）だけ。

| 接続先 | 何のために | 無いときの挙動 | タイムアウト | 由来 |
|--------|-----------|--------------|------------|------|
| `https://github.com/trending` | 一覧の更新（API-04） | 保存した一覧が無い: S-01 の失敗の札「连不上 GitHub（网络不通或超时）」、重试 で再試行。ある: 保存した一覧のまま「更新失败：…」 | 10 s | R-01-5, R-06-1, R-06-4 |
| `https://api.github.com` | README（API-02, JOB-01） | E-12「项目说明读取失败」。他の表示・操作は続けられる | 10 s | R-05-6, R-05-9 |
| `https://api.anthropic.com` | 翻訳（API-03, JOB-01） | E-20「翻译失败，显示原文 · 按 T 重试」。原文で読める | 30 s、再試行 1 回 | R-07-5, R-07-7, R-07-11 |
| `https://github.com/{owner}/{name}` | Enter で開く（ブラウザから直接） | ブラウザ自身のエラーページ。S-01 は残る | ブラウザに任せる | F-04 |

## 6. 診断とサポート

| 項目 | 内容 |
|------|------|
| 診断の手がかり | 起動時の 1 行（版・URL・保存ファイルの場所と、保存した一覧の取得時刻または「なし」）と、`ANTHROPIC_API_KEY` が無いときの警告。専用の診断コマンドは持たない（本人 1 人の道具のため。AI 既定） |
| ログの出し方 | 標準出力に 1 行ずつ: 外部への要求の失敗（呼ぶ先・エラーコード・ステータス）、翻訳ごとの owner/name とトークン数、保存ファイルの読み書きの失敗（理由）、JOB-01 の開始と終了。ログ自体は保持しない |
| 障害報告に含めるもの | ターミナルの出力。認証情報は出していないのでそのまま写してよい |
| 落ちたとき | ターミナルにエラーを出して止まる。何も外へ送らない。`npm start` で起動し直す |

## 7. ビルド・配布・ロールバック

| # | 手順 | 戻し方 |
|---|------|-------|
| 1 | `git pull` で新しいコミットを取る | `git checkout {前のコミット}` |
| 2 | `npm ci` | 手順 1 を戻してから `npm ci` |
| 3 | `npm start`（束ねてから起動） | Ctrl+C で止め、手順 1・2 を戻して `npm start` |

戻すのはコードだけ。保存ファイルはそのまま残す。古いコードが読めない版のファイルなら「还没有获取过热榜」になり、次の更新で書き直される（04 §5）。

## 8. 監視・ログ・アラート

| 見るもの | 方法 | 対応する N- | 誰に知らせる |
|---------|------|-----------|------------|
| 外部への要求の失敗 | 標準出力の 1 行 | N-05 | 本人（ターミナルを見る） |
| 保存ファイルの読み書きの失敗 | 標準出力の 1 行 | N-06 | 本人（ターミナルを見る） |
| 翻訳の利用量 | 標準出力のトークン数。Anthropic の Console の利用状況でも見られる | N-07 | 本人 |

アラートは持たない（本人が使うときだけ動かす道具のため）。

## 9. 検証環境

| ENV- | 用途 | どう用意するか |
|------|------|--------------|
| ENV-01 | 単体・結合テスト（`npm test`）、手動の確認、見た目の一致の確認 | 本人の PC の手元。単体・結合テストは github.com・api.github.com・Claude API の代わりに偽の応答を使い、外へつながらない。保存ファイルは `XDG_DATA_HOME` をテストごとの一時ディレクトリにして本人のファイルに触れない。手動の確認だけ実際の GitHub と Claude API を使う |

## 10. 公開版の実行環境

ENV-02 は Cloudflare Workers Static Assets を配信に、GitHub Actions の Node.js ジョブをビルドと日次更新に使う（AI 既定）。Workers に実行コードを置かない。ブラウザが開くのは HTTPS の公開サイトで、取得と翻訳は JOB-02 に集約する（N-09、N-10）。

| コンポーネント | 公開時の役割 | 由来 |
|----------------|--------------|------|
| ブラウザ | 静的 HTML・CSS・JS と T-04 を取得。カード操作と言語の切替は画面内で行う。 | F-10〜F-13、N-08〜N-10 |
| Cloudflare Workers Static Assets | <code>/</code>、ビルド済み JS・CSS、ローカルのフォント、<code>/data/catalog.json</code> を同じ配信版で返す。未定義のパスは 404。 | F-10、F-14〜F-15 |
| GitHub Actions | 既定ブランチのバッチを、定時または運営者の操作で実行する。Node.js 要件は既存の package.json に合わせ、依存はロックファイルで固定する。 | F-14〜F-16、N-09 |
| GitHub と Claude | ジョブから HTTPS で接続する。ランキングと README の取得先、翻訳の生成先として使う。 | F-14、N-09〜N-10 |

### 10.1 設定と秘密情報

| 名前 | 種別 | 必須の範囲と目的 |
|------|------|--------------------|
| PUBLIC_SITE_URL | 環境変数 | GitHub の環境ごとの配信元。API-05 を GET する HTTPS の origin。ローカル・自動テストでは用意したデータを使う。 |
| CLOUDFLARE_WORKER_NAME | 環境変数 | 配信先の Worker 名。Workers の名前は環境ごとに固定する。 |
| CLOUDFLARE_ACCOUNT_ID | 環境変数 | Wrangler が接続する対象のアカウント。 |
| CLOUDFLARE_API_TOKEN | GitHub の環境シークレット | 配信ステップだけに渡す。対象アカウントの Workers Scripts を編集できるトークン。 |
| ANTHROPIC_API_KEY | GitHub の環境シークレット | 翻訳ステップだけに渡す。公開初期は自用版と同じ Claude モデルを使う。 |
| GITHUB_TOKEN | Actions が供給するトークン | チェックアウトと公開 README 取得の既定値。<code>contents: read</code>。 |
| TRENDING_READ_TOKEN | 任意の GitHub 環境シークレット | 設定時は GITHUB_TOKEN より優先する。公開リポジトリの読み取り用に限定する。GitHub API 宛ての README 取得だけに渡す。 |
| WEB_ANALYTICS_TOKEN | 環境変数 | 本番の Cloudflare Web Analytics 用サイト識別子。公開タグ用の値で、配信用のシークレットとは別。 |

鍵は設定名だけを管理し、生成する静的ディレクトリ、公開カタログ、ログ、ジョブサマリーへ入れない。公開サイトは既存の `preview` 環境と Worker の URL を使う。公開デプロイは所有者が許可した既定ブランチからのみ実行する。

### 10.2 更新、配信、復旧

1. GitHub Actions の定時起動は日本時間 08:17（UTC 前日 23:17）、実行全体の上限は 15 分（AI 既定）。定時は `preview` と `initial: false` を使う。手動起動も同じ既定値を使い、配信設定を追加した場合は `production` も選べる。同じ配信先に対して実行中のジョブを重ねず、中断して次を始めない。
2. ジョブは公開済みの JSON を検証し、JOB-02 の候補を作る。ロックファイルからインストールし、既存バンドル工程を使って公開用の CSS・JS・フォントと JSON を <code>dist/site/</code> に集める。モックの確認用メニューは配信物に含めない。
3. 新しい配信先への初回配信では、実際のランキング 1〜2 日分を確認する。対象の環境で明示した初回フラグが true のときだけ現在のカタログの 404 を許す。既存の正常な版を初回フラグで消さない。
4. Workers Static Assets のディレクトリとして Wrangler で 1 版に配信する。HTML、JSON、同じ名前で差し替える JS・CSS は <code>Cache-Control: no-cache</code> とし、取得時は再検証させる。配信後、対象環境の URL のカタログと日付が候補と一致することを最大 60 秒確認する。公開版を確認できない場合、配信版 ID を残して失敗として報告する。
5. 生成中または配信前の失敗では旧版をそのまま配信する。新しい配信版の破損時は、運営者が Cloudflare のデプロイ履歴から直前の正常版へロールバックし、サイトと JSON の日付を確認する。自動更新の障害が継続する場合は運営者が定時タスクを停止できる。

公開時のカタログや画面に API のキーを配信しない。<code>_headers</code> で <code>X-Content-Type-Options: nosniff</code> と CSP を付ける。スクリプトと接続先は同一サイトと Web Analytics に必要な Cloudflare のオリジンに限り、インラインスクリプトは使わない。壁紙に使うデータ画像と同一サイトのフォントを許可する。<code>Referrer-Policy: strict-origin-when-cross-origin</code> を使用し、外部リポジトリのリンクは <code>noopener noreferrer</code> とする。

### 10.3 運用と検証環境

- GitHub が README の取得を制限したときはサマリーに利用制限を明記する。当日分の取得失敗は同じ環境で手動起動し、`retry_readmes` を有効にして補う。翌日以降は補完できない。
- 運営者は Actions の実行サマリーから最新の結果、公開日、失敗件数、翻訳要求回数と入出力トークン数を確認する。定時実行の遅延や欠落があれば手動で再実行する。公開 GitHub リポジトリで無活動により定時が止まった場合は、運営者が再度有効にする。
- 月次は Cloudflare Web Analytics のページビュー、Claude の使用量・請求、Cloudflare と GitHub の請求、手元で記録した運用時間を確認する（F-16）。Web Analytics の本番タグは提供元の手動タグを使い、利用者別の記録はアプリで保存しない。アクセス増加だけを課金の条件にせず、費用と時間を見て判断する。
- ローカルと自動テストは GitHub・Claude・配信境界を固定応答に差し替える。実際の外部接続、最初の公開日、定時の次回更新、配信のロールバックは、運営者が公開を承認した環境で確認する。

### 10.4 月次の記録

| 項目 | 確認方法 |
|------|----------|
| 閲覧量 | Cloudflare の Web Analytics で公開サイトを選び、対象月の Page views を控える。手動タグ用の公開サイト識別子を配信先の GitHub 環境変数 `WEB_ANALYTICS_TOKEN` に設定する。 [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/) |
| 翻訳量・費用 | Actions の各回の翻訳 API 要求数と入出力トークン数を把握する。Claude Console の Usage と Cost で対象のワークスペース・月を選び、実際の使用量と費用を確認する。 [Claude Usage and Cost](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api) |
| 配信・実行費用 | Cloudflare の Billing で対象月の Workers の利用額を確認する。GitHub の Billing & Licensing で Actions の額を確認する。同じ対象月の運用作業時間も控える。 [Cloudflare の従量課金](https://developers.cloudflare.com/billing/understand/usage-based-billing/) · [GitHub の利用額](https://docs.github.com/en/billing/how-tos/products/estimate-spending) |

### 10.5 参照した公式資料

[Cloudflare 静的アセット](https://developers.cloudflare.com/workers/static-assets/) · [静的配信の料金と上限](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [GitHub Actions からの配信](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) · [ロールバック](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) · [Web Analytics](https://developers.cloudflare.com/web-analytics/about/) · [CSP の設定](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/content-security-policies/) · [GitHub Actions の定時実行](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [GitHub README の API](https://docs.github.com/en/rest/repos/contents#get-a-repository-readme) · [GitHub のトークン権限](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) · [Claude API 認証](https://platform.claude.com/docs/en/manage-claude/authentication)
