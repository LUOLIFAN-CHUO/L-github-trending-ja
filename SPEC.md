# Spec: GitHub トレンド・スワイプビューア

> 進行モード: light / 開発モデル: ウォーターフォールモデル（設計凍結 2026-12-10、タグ `design-frozen`）
> この仕様は設計書（`docs/design/`）にリンクするだけで、画面・データ・契約の中身は書き写さない。食い違ったら設計書が正。

## Objective

本人 1 人が、自分の PC（Windows + WSL2）で、今日の GitHub トレンド（全言語）を TikTok のように 1 件ずつ送りながら読み、使えるものがあればすぐ GitHub で開けるようにする（P- と U-01 は [01-request.md](docs/design/01-request.md)）。

作るものは [02-requirements.md](docs/design/02-requirements.md) の F-01〜F-09 のすべて。受入基準は同じ文書の AC-01-1〜AC-09-6（58 件）、業務ルールは R-（58 件）、非機能要件は N-01〜N-07。

| F- | 機能 | 主な受入基準 |
|----|------|------------|
| F-01 | 更新を押したときだけ今日のトレンドを取得する | AC-01-1〜AC-01-4 |
| F-02 | 1 件ずつ表示する（取得時刻を含む） | AC-02-1〜AC-02-5 |
| F-03 | → / ← で送り、端で止める | AC-03-1〜AC-03-6 |
| F-04 | Enter で GitHub を新しいタブで開く | AC-04-1, AC-04-2 |
| F-05 | README の冒頭を表示する | AC-05-1〜AC-05-10 |
| F-06 | 読込中・失敗・再試行、更新の失敗の知らせ | AC-06-1〜AC-06-7 |
| F-07 | 説明と README の冒頭を中国語に訳し、T で原文と切り替える | AC-07-1〜AC-07-13 |
| F-08 | 更新ボタンと R キー | AC-08-1〜AC-08-5 |
| F-09 | 保存し、開き直し・起動し直しでも読める。更新の後に全件の README と訳を裏で取る | AC-09-1〜AC-09-6 |

## Design Documents

| 文書 | 決めていること | 持つ ID |
|------|--------------|--------|
| [docs/design/README.md](docs/design/README.md) | 索引、段、トレーサビリティ表、決定の記録 | — |
| [01-request.md](docs/design/01-request.md) | 課題・利用者・ジャーニー、§6 制約と技術前提 | P-, U-, J- |
| [02-requirements.md](docs/design/02-requirements.md) | 機能・業務ルール・受入基準・非機能要件・用語 | F-, R-, AC-, N- |
| [03-screens.md](docs/design/03-screens.md) | 画面 S-01 の全要素・状態・操作・文言・デザイントークン | S-, E-（要素） |
| [mocks/screens.html](docs/design/mocks/screens.html) | 見た目の正（タグ `mock-agreed`）。CSS とトークンはここから写す | — |
| [04-data-model.md](docs/design/04-data-model.md) | 保存ファイル（T-01 snapshot、T-02 readmes、T-03 translations）の形・不変条件・書き込み手順 | T- |
| [05-api-ipo.md](docs/design/05-api-ipo.md) | API-01〜API-04 と JOB-01 の入力・処理・出力・エラー、外部呼び出し（GitHub、Claude API の呼び方と system の文） | API-, JOB-, E-（エラーコード） |
| [06-runtime.md](docs/design/06-runtime.md) | 実行環境 ENV-01、起動・停止、環境変数、保存ファイルの場所、ログ | ENV- |
| [07-verification.md](docs/design/07-verification.md) | 全 AC を受け持つテストケース TC-01〜TC-66 と、テストの置き場所・偽の外部 | TC- |

## Tech Stack

[01-request.md §6 技術前提](docs/design/01-request.md) のとおり。版はここに書かない（土台作成のタスクで、レジストリと公式のリリース情報から互換性のある最新の安定版を選び、`package-lock.json` に残し、01 §6「選定した版」に書き戻す）。

| 役割 | 使うもの | 出どころ |
|------|---------|---------|
| 実行環境 | Node.js（22.18 以上。`.ts` をそのまま動かす） | 06 §1 |
| 言語 | TypeScript（サーバーも画面も） | 01 §6 |
| サーバー | Hono、`@hono/node-server` | 01 §6 |
| trending の HTML の読み取り | cheerio | 05 API-04（AI 既定） |
| README の Markdown の字句解析 | marked | 05 API-02（AI 既定） |
| 翻訳 | `@anthropic-ai/sdk`、zod（構造化出力） | 05 §5 |
| 画面の束ね | esbuild | 06 §2 |
| 書体 | `lxgw-wenkai-screen-webfont`（手元のサーバーから `/fonts/` で配信） | 01 §6、06 §3 |
| テスト | Vitest、happy-dom（画面の結合テスト） | 07 |
| 型の検査 | TypeScript（`tsc`、出力しない） | この仕様（AI 既定） |
| 書式の検査 | Prettier（検査モードのみ） | この仕様（AI 既定） |

画面はフレームワークも部品キットも使わない（HTML + TypeScript + 手書きの CSS）。

## Commands

毎コミット前に `npm run check` を通す（中身は下の型・書式・テスト）。どれも検査モードで、ファイルを書き換えない。

```
Install:      npm ci                     # 初回の土台作成だけ npm install
Start:        npm start                  # = npm run build してから node src/server/main.ts
Build:        npm run build              # esbuild で src/client/main.ts を dist/client/app.js に束ねる
Typecheck:    npm run typecheck          # tsc --noEmit
Format check: npm run format:check       # prettier --check .
Test:         npm test                   # vitest run
Every commit: npm run check              # typecheck → format:check → test
Format (手で): npx prettier --write {変更したファイル}   # 検査ではない。触ったファイルだけに使う
```

- `.prettierignore` に `docs/design/mocks/`、`dist/`、`package-lock.json`、`tests/fixtures/`、`*.md` を入れる。凍結したモック、保存した外部のページ、設計書・仕様・計画の文書は書式の道具が絶対に書き換えないようにする。
- これらのコマンドは土台作成のタスク（T1）で `package.json` に入る。それまでは動かない。
- esbuild・tsc・Vitest のフラグと設定の書き方は、土台作成のときに各公式文書で確かめ、確かめた URL をコミットメッセージに残す。

## Project Structure

```
src/
  server/
    main.ts          → 起動（PORT・127.0.0.1 で待ち受け、起動の 1 行、保存の読み込み）
    app.ts           → Hono のアプリ。API-01〜API-04 と静的ファイルの配信。テストはこれを app.request() で呼ぶ
    errors.ts        → 共通エラー形式と E- コード（05 冒頭）
    trending.ts      → API-04 の取得と HTML の読み取り（05 API-04 Process 2〜5）
    readme.ts        → README の取得と冒頭の取り出し（05 API-02）
    translate.ts     → 中国語の判定と Claude API の呼び出し（05 API-03、§5）
    store.ts         → T-01 の読み込み・書き込みの列・一時ファイル経由の置き換え（04 §5・§6）
    job.ts           → JOB-01（同時 3 件、止められる）
  client/
    index.html       → モックの HTML から写す（03「実装への転記」）
    main.ts          → 状態・キー操作・描画（モックの script から写す）
    api.ts           → API-01〜API-04 の呼び出し
    styles/
      tokens.css     → 03 のトークン
      app.css        → モックの CSS
tests/
  fixtures/          → trending の HTML、README の Markdown（07 前提環境）
  server/unit/       → TC-01〜TC-09, TC-57
  server/api/        → TC-10〜TC-29
  client/            → TC-30〜TC-49
dist/client/         → 束ねた app.js（git に入れない）
docs/design/         → 設計書（正）
```

## Code Style

- サーバーのコードは Node の型の取り除きでそのまま動く書き方だけを使う（enum・namespace・コンストラクタ引数のプロパティを使わない。型だけの import は `import type`、相対 import は `.ts` まで書く）。
- 名前: 変数・関数は camelCase、型は PascalCase、ファイルは kebab-case か 1 語。エラーコードは設計書の `E-…` の文字列をそのまま使う。
- 画面に出す文字は設計書の文言（03）をそのまま使い、言い換えない。外から来た文字（説明・README・訳文）は `textContent` で入れ、`innerHTML` に入れない（R-05-2, R-07-9）。
- 外部（`fetch`、Claude のクライアント、時刻、保存の置き場所）は引数で渡し、テストで差し替えられるようにする。
- コメントは「なぜ」だけ。設計書の ID を書いてよい。

```ts
import type { Context } from "hono";

export type ErrorCode = "E-NO-DATA" | "E-UPSTREAM-UNREACHABLE" | "E-UPSTREAM-STATUS"; // 抜粋

export function errorResponse(
  c: Context,
  status: 400 | 404 | 500 | 502 | 503,
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
) {
  // 05 冒頭の共通エラー形式。details は表にあるときだけ付ける
  return c.json({ error: { code, message, ...(details ? { details } : {}) } }, status);
}
```

## Testing Strategy

[07-verification.md](docs/design/07-verification.md) が正。要点だけ:

- 自動（`npm test`）: TC-01〜TC-49 と TC-57。サーバーは Node 環境、画面は happy-dom 環境で動かす。
- 自動のテストは外へつながらない。github.com と api.github.com は `fetch` を差し替え、Claude API は偽のクライアントにする。保存ファイルは `XDG_DATA_HOME` をテストごとの一時ディレクトリにする。
- テストを先に書く（失敗を確かめてから実装する）。各タスクは自分の受け持つ TC が通ってから終わる。
- 手動（本人）: TC-50〜TC-56, TC-58 は ENV-01 で実際の GitHub と Claude API を使う。見た目の一致 TC-60〜TC-66 はモックと並べて比べる。
- 固定データ・偽の応答・偽のクライアントで通っただけでは、完成とは数えない。手動の確認が済むまで「確認待ち」と報告する。

## Boundaries

- **Always:**
  - コミット前に `npm run check` を通す。
  - 設計書と食い違う形（画面・契約・保存の形）を作るときは、同じコミットで設計書を直し、索引 §5 に 1 行足す（設計パリティ）。
  - 認証情報は環境変数 `ANTHROPIC_API_KEY` から SDK に読ませるだけにする。ログ・応答・保存ファイル・束ねた JS に出さない。
  - `git add` と `git commit` は別々の素のコマンドで実行する。
- **Ask first:**
  - Tech Stack の表に無い依存を足すとき。
  - 本人に見える形が変わる設計の変更（`/bootcamp-design` に戻る）。
  - 実際の Claude API を呼ぶ確認（費用が掛かる。手動の TC で本人が行う）。
  - 新しいブランチを切るとき。
- **Never:**
  - API キーや `.env` をコミットする。キーの値を書く。
  - 自動のテストで実際の GitHub・Claude API を呼ぶ。本人の保存ファイル（`~/.local/share/github-trending-viewer/`）に触る。
  - 凍結したモックを書式の道具や手作業で書き換える（変えるのは設計パリティ経由だけ）。
  - push、マージ。
  - 失敗するテストを、本人の了承なしに消す・飛ばす。

## Success Criteria

- `npm run check` が通り、自動の TC-01〜TC-49, TC-57 がすべて成功する。
- 02 の F-01〜F-09 がすべて実装され、モックの代わりの仮の処理が残っていない。
- 本人が ENV-01 で手動の TC-50〜TC-56, TC-58 を行い、すべて基準を満たす（特に TC-50: 「获取」から 5 秒以内に 1 件目、全件を 5 分以内に見終える。TC-55: 起動し直してネットワークを切っても前回の内容が読める）。
- 見た目の一致 TC-60〜TC-66 で、実装がモックと一致する（不一致は実装の誤りかモックの穴かを切り分けて直す）。
- 01 §6 の「選定した版」が埋まっている。

## Open Questions

なし（設計凍結の時点で未決定の点は無い）。
