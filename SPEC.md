# Spec: GitHub トレンド・スワイプビューア公開版

> 進行モード: light / 開発モデル: ウォーターフォールモデル / 設計タグ: `public-design-frozen` / モックタグ: `public-mock-agreed`

## Objective

ふだん GitHub をあまり使わない人（U-02）が、公開 Web サイトでトレンドを 1 件ずつ読み、試したいツールを見つけられるようにする。運営者（U-03）も日々利用し、共通の日次データの更新と運用負担を確認できる。[要求定義 §7](docs/design/01-request.md#7-公開版の要求定義) の J-02・J-03 を対象にする。

初回公開の対象は、[要件定義 §6](docs/design/02-requirements.md#6-公開版の要件定義) の F-10〜F-16 と N-08〜N-11 の全体。閲覧は無料で、ログインと利用者による API キーの設定は不要。既存の自用版の操作と検査は、[設計索引 §1〜§5](docs/design/README.md) を参照する。

## Design Documents

公開版に適用する設計と対応 ID は以下のとおり。画面要素、データ型、操作の契約、判定手順はリンク先を正とする。

| 文書 | 対象 |
|------|------|
| [設計索引 §6](docs/design/README.md#6-公開版の設計) | 凍結タグ、各設計段、機能と検証の対応 |
| [要求定義 §7](docs/design/01-request.md#7-公開版の要求定義) | P-04〜P-06、U-02・U-03、J-02・J-03、技術前提 |
| [要件定義 §6](docs/design/02-requirements.md#6-公開版の要件定義) | F-10〜F-16、AC 18 件、業務ルール R、N-08〜N-11 |
| [画面設計 §4](docs/design/03-screens.md#4-公開版の画面構成) · [凍結済みモック](docs/design/mocks/public.html) | S-02 と E-01〜E-15。外観は承認済みモックに合わせる |
| [実行トリガと実行単位](docs/design/08-execution-triggers.md) | JOB-02 の初回準備、定時起動、手動再実行 |
| [データモデル §7](docs/design/04-data-model.md#7-公開版のデータモデル) | T-04、T-05 |
| [API・IPO 契約 §7](docs/design/05-api-ipo.md#7-公開版の契約) | API-05、API-06、JOB-02 |
| [実行環境 §10](docs/design/06-runtime.md#10-公開版の実行環境) | ENV-02。配信、ジョブ、設定、復旧と運用 |
| [検証設計 §6](docs/design/07-verification.md#6-公開版の検証設計) | TC-70〜TC-83 |

## Tech Stack

- 公開画面は HTML、TypeScript、手書き CSS。既存の esbuild と霞鹜文楷のフォント素材を使う。
- 日次処理は Node.js と TypeScript。GitHub 取得、README 抽出、Claude 連携は、既存の cheerio、marked、Anthropic SDK、zod と関連コードを再利用する。
- 公開は GitHub Actions と Cloudflare Workers Static Assets。配信に Wrangler を使う。設定と構成は [実行環境 §10](docs/design/06-runtime.md#10-公開版の実行環境) に従う。
- 既存の実行要件と依存の版は `package.json` と `package-lock.json` を正とする。追加ツールの版は導入時に公式情報と互換性を確かめ、固定する。

## Commands

現時点で実行できるコマンドは、リポジトリの既存スクリプトに従う。

| 用途 | コマンド | 現在の対象 |
|------|----------|------------|
| 依存の復元 | `npm ci` | ロックファイルの依存 |
| 自用版の起動 | `npm start` | ローカルの既存ビューア |
| 自用版の画面ビルド | `npm run build` | `dist/client/app.js` |
| 公開版のビルド | `npm run build:site -- --catalog tests/fixtures/public-catalog.json` | 有効なカタログと静的ファイルを `dist/site/` に出力 |
| 公開版のローカルプレビュー | `npm run preview:site` | ビルド済みのサイトを `http://127.0.0.1:8788/` で配信 |
| 公開版の日次生成と配信確認 | `npm run publish:site -- <prepare\|verify\|report>` | GitHub Actions の JOB-02。生成、公開先の確認、結果の記録 |
| 型検査 | `npm run typecheck` | TypeScript の型検査 |
| 書式検査 | `npm run format:check` | Prettier の検査モード |
| 自動テスト | `npm test` | Vitest |
| コミット前の検査 | `npm run check` | 型検査、書式検査、自動テストの順 |

公開版の日次生成と配信は [実行環境 §10](docs/design/06-runtime.md#10-公開版の実行環境) と JOB-02 に従う。実際の配信は GitHub Actions の `.github/workflows/publish-site.yml` から行う。凍結済みモックは既存の `.prettierignore` の `docs/design/mocks/` で書式検査の対象から外す。

## Project Structure

| 場所 | 役割 |
|------|------|
| `src/client/`、`src/server/` | 自用版の既存入口と実装。閲覧、取得、抽出、翻訳のうち公開版に共通する処理を再利用する |
| `src/public/`（追加） | S-02 の入口、T-04 の検証、公開カタログを生成する JOB-02。ブラウザ入口と日次処理入口を分ける |
| `.github/workflows/`（追加） | [実行トリガ](docs/design/08-execution-triggers.md) から JOB-02 を実行する定義 |
| `tests/` | 自用版の回帰テストと公開版の自動検証。外部応答の固定データは `tests/fixtures/` に置く |
| `dist/site/`（生成物） | ENV-02 に配信する静的成果物 |
| `docs/design/` | 公開版の設計と、承認済みの `mocks/public.html` |

`src/public/` は公開版の入口の置き場所として選んだ実装上の既定。既存の実装に適した共通処理は、インターフェースを保って使う。

## Code Style

- 変数・関数は camelCase、型は PascalCase、ファイルは kebab-case。Node.js で直接実行する TypeScript は既存と同じ型の書き方を使い、型だけのインポートは `import type` にする。
- 外部から来る説明・README・訳文はプレーンテキストとして描画する。画面文言とスタイルは S-02 と凍結済みモックに合わせる。
- 外部通信、Claude クライアント、時計、配信をテストで差し替えられる境界に置く。カタログは読み込みと公開前の両方で T-04 と照合する。

[既存のカード描画](src/client/render.ts) での表示例。

```ts
$("repo-owner").textContent = `${r.owner} /`;
$("repo-name").textContent = r.name;
```

## Testing Strategy

- `npm run check` で自用版の回帰と、実装済みの公開版の自動検証を実行する。既存の Vitest と happy-dom を使い、画面の見た目と操作は Chromium でも確かめる。
- 自動テストでは GitHub、Claude、配信境界を固定応答にする。データ検証、カード描画、日次処理、旧版の維持は [TC-70〜TC-83](docs/design/07-verification.md#6-公開版の検証設計) の対応ケースを判定する。
- 実データの初回配信、定時動作、集計の確認とロールバックは、承認済みの ENV-02 プレビューで確認する。未実施の外部検証は、未実施として記録する。

## Boundaries

- **Always:** コミット前に `npm run check` を通し、公開版の変更を F・AC・TC に対応づける。凍結済みの画面・データ・契約・実行条件を変える提案は設計に戻して記録する。`git add` と `git commit` は別々の素のコマンドとして実行する。
- **Ask first:** 設計で合意した技術に含まれない依存の追加、実際に費用が発生する Claude API 呼び出し、外部環境への公開・設定変更、合意した仕様の変更、新しいブランチの作成。
- **Never:** API キーを成果物・ログ・リポジトリに出す。自動テストで実サービスや本人の保存ファイルに触る。凍結済みモックを書式ツールで変更する。本人の了承なしに失敗したテストを削除・スキップする。push、マージを行う。

## Success Criteria

- F-10〜F-16 を実装し、[設計索引 §6.1](docs/design/README.md#61-公開版の追跡表) に沿って 18 件の AC と N-08〜N-11 を確認する。
- 実装した公開画面が `public-mock-agreed` の S-02 と一致する。TC-70〜TC-83 のうち、検証設計が自動と手動に割り当てた手順をそれぞれ実行する。
- 実際のランキングでの初回公開、運用情報と配信の復旧を、承認済みプレビューで TC-70、TC-79、TC-81 に沿って確認する。定時更新と手動再実行は TC-75、TC-82 の実行環境での確認も行う。
- `npm run check` が通り、公開版と既存の自用版の確認結果を区別して報告できる。

## Open Questions

公開版の設計判断は凍結済み。公開に必要なアカウント・設定値と外部サービスを使う検証は、[ENV-02](docs/design/06-runtime.md#10-公開版の実行環境) の公開準備として扱う。
