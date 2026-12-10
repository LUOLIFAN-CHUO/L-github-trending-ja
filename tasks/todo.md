# 公開版のタスク一覧

[実装計画](plan.md) · [SPEC](../SPEC.md) · [設計索引](../docs/design/README.md#6-公開版の設計)

この一覧のチェック欄は、各タスクの受入と検証が済んだ時点で記録する。対象ファイルは予定。各タスクの共通検査は npm run check。外部確認は承認・接続情報がそろう段階で実施し、保留理由を実行結果に残す。

## 段階 1　公開ランキングを読む

### T1　公開カタログを読めるようにする

- [x] 有効な 1〜2 日分のカタログを API-05 から読み、最新日を特定する。404 を初回未公開と判定し、通信失敗・不正な JSON・版不一致・サイズ超過を読込失敗として扱う。
- 依存　なし。
- 対応　J-02-1、F-10・F-15、S-02.E-03・E-12、API-05、T-04、TC-70・TC-78。
- 検証　npm test -- tests/public/catalog.test.ts。日付順、同日の重複、座標、版とサイズの上限を確認する。入力が正しければ最新日、404 なら空、不正値なら失敗になる。
- 主なファイル　src/public/catalog.ts、src/public/read-catalog.ts、tests/public/catalog.test.ts、tests/fixtures/public-catalog.json。

### T2　日付とカードを操作できるようにする

- [x] S-02 の構造で最新日の先頭を表示する。日付、前後のボタン、矢印キー、GitHub のリンクと Enter を実際に使える。読込中・初回未公開・失敗の表示を T1 の結果につなぐ。
- 依存　T1。
- 対応　J-02-1〜J-02-4、F-10・F-11・F-13・F-15、S-02.E-03〜E-09・E-11〜E-15、API-05、T-04、TC-71・TC-72・TC-74・TC-78・TC-80。 [凍結済み S-02](../docs/design/mocks/public.html#S-02)
- 検証　npm test -- tests/public/viewer.test.ts。先頭・末尾、別の日の先頭、リンク先、フォーカスを持つ別の操作、エラー後の読み直しを確認する。読み直しで JOB-02 を起動しないことを要求記録で確認する。
- 主なファイル　src/public/index.html、src/public/viewer.ts、src/public/assets/site.css、tests/public/viewer.test.ts。

### T3　三言語と原文を切り替えられるようにする

- [x] zh-CN・ja・en の画面文言と説明・README を切り替える。保存できないブラウザでもその場で反映し、日付とカードの位置を保つ。訳が無い件は原文とわかる形で表示する。
- 依存　T1、T2。
- 対応　J-02-2、F-12・F-15、S-02.E-02・E-07・E-09・E-10、API-06、T-04・T-05、TC-73・TC-77・TC-80・TC-83。 [凍結済み S-02](../docs/design/mocks/public.html#S-02)
- 検証　npm test -- tests/public/locale.test.ts tests/public/viewer.test.ts。保存の優先順、三言語、T キー、原文フォールバック、ストレージ拒否、HTML に見える入力を確認する。
- 主なファイル　src/public/locale.ts、src/public/messages.ts、src/public/viewer.ts、tests/public/locale.test.ts、tests/public/viewer.test.ts。

### チェックポイント 1　固定カタログの閲覧

- [x] API-05 の固定応答から、日付・カード・三言語・元の GitHub リンクを一通り操作できる。

## 段階 2　日次データを用意する

### T4　GitHub の一覧と README を読む

- [x] 既存の fetchTrending・fetchReadme・extractExcerpt を JOB-02 から使えるよう接続する。順位と座標を保ち、先頭 30 件に絞る。404 と読込不能を分ける。利用制限を受けたらその実行中の新規 README 要求を止める。
- 依存　T1。
- 対応　J-03-1・J-03-2、F-10・F-14・F-15、JOB-02、T-04、TC-70・TC-72・TC-75〜TC-77。
- 検証　npm test -- tests/public/upstream.test.ts tests/server/unit/trending.test.ts tests/server/unit/readme.test.ts。匿名取得、任意の読み取り用トークン、本文の上限、0 件、31 件以上での打ち切り、README なし、利用制限を固定応答で確認する。外部確認は許可後に同じ取得・抽出経路で現在の一覧と先頭の README を 1 件確かめ、公開版の準備記録に結果を書く。
- 主なファイル　src/public/upstream.ts、src/server/readme.ts、tests/public/upstream.test.ts。

許可済みの外部確認。ランキングの先頭と README の取得結果を 1 件分表示できれば、GitHub への入口を実データで確認できたことになる。

~~~sh
node --input-type=module -e 'import { fetchTrending } from "./src/server/trending.ts"; import { fetchReadme, extractExcerpt } from "./src/server/readme.ts"; const [repo] = await fetchTrending(fetch, console.info); const readme = await fetchReadme(fetch, repo.owner, repo.name, () => new Date(), console.info); console.log(repo.owner + "/" + repo.name, readme.status, readme.status === "ok" ? extractExcerpt(readme.markdown).paragraphs.length : 0);'
~~~

### T5　共有用の三言語の訳文を得る

- [x] Claude 境界で、必要な対象言語を 1 件の構造化出力にまとめる。同じ対象言語の文章をそのまま扱い、空・段落数・上限を検証する。応答不正や認証失敗を JOB-02 で判別できるようにする。
- 依存　T1。
- 対応　J-03-1・J-03-2、F-12・F-14・F-15、JOB-02、T-04、TC-73・TC-75・TC-77・TC-83。
- 検証　npm test -- tests/public/translate.test.ts tests/server/unit/translate.test.ts。三言語、再試行の対象と合計回数、認証失敗、応答不正、トークン使用量を偽のクライアントで確認する。JOB-02 が使う translateForLocales(client, original, locales) は訳文と利用量、認証失敗の区別を返す。
- 主なファイル　src/public/translate.ts、必要に応じて src/server/translate.ts、tests/public/translate.test.ts。

運営者が承認後、ANTHROPIC_API_KEY を設定済みの環境で行う外部確認。入力は短い例文 1 件のみ。出力に三言語の有効な値があり、英語は元の文と一致することを確認する。

~~~sh
node --input-type=module -e 'import { createClaudeClient } from "./src/server/translate.ts"; import { translateForLocales } from "./src/public/translate.ts"; const original = { description: "Send a file over Wi-Fi.", paragraphs: [] }; const { translations } = await translateForLocales(createClaudeClient(), original, ["zh-CN", "ja", "en"]); if (!translations["zh-CN"]?.description || !translations.ja?.description || translations.en?.description !== original.description) throw new Error("Incomplete translation"); console.log("zh-CN, ja, en: verified");'
~~~

### T6　再実行できる日次カタログ生成

- [x] 前回の正常版を読み、原文と版が同じ成功済みの訳を再利用する。日付を 3 日進めても最新 2 日を保ち、同日の再実行はスキップする。個別の取得失敗は部分成功、候補全体の失敗は旧版維持として返す。
- 依存　T1、T4、T5。
- 対応　J-03-1・J-03-2、F-10・F-14・F-15、API-05、JOB-02、T-04、TC-75〜TC-77・TC-82。
- 検証　npm test -- tests/public/publish.test.ts。日時と外部境界を差し替え、同日、日付またぎ、訳文再利用、認証失敗後の外部呼び出し停止、失敗時の前回版のハッシュを確認する。
- 主なファイル　src/public/publish.ts、tests/public/publish.test.ts、必要に応じて tests/fixtures/public-catalog.json。

### チェックポイント 2　生成と旧版の維持

- [x] 固定応答で正常・部分成功・同日スキップ・候補全体の失敗を再現し、T-04 として検証できる。GitHub と Claude の承認済み確認の結果、または保留理由が分かる。

## 段階 3　サイトをビルドして配信する

### T7　公開用の静的サイトを出力する

- [x] 有効なカタログ、HTML、CSS、バンドル、フォントを dist/site/ に集め、ローカルで開けるようにする。カタログが不正ならビルドを失敗させる。
- 依存　T1、T3。T6 をつなぐと実データからも組み立てられる。
- 対応　J-02-1、F-10・F-11・F-12、S-02、API-05、T-04、ENV-02、TC-70・TC-71・TC-78・TC-80・TC-83。 [凍結済み S-02](../docs/design/mocks/public.html#S-02)
- 検証　npm run build:site -- --catalog tests/fixtures/public-catalog.json の後、npm run preview:site で / と /data/catalog.json を確認する。npm test -- tests/public/site.test.ts で、src/public/assets/ から配信素材が入ることと、秘密情報やモックの確認メニューが配信物に無いことを確認する。
- 主なファイル　src/public/build-site.ts、src/public/preview-site.ts、tests/public/site.test.ts、package.json、SPEC.md。

### T8　Cloudflare の静的プレビューを検証する

- [x] Workers Static Assets として HTML とカタログを同じ版で届けられるようにする。静的パス、404、CSP とキャッシュ再検証を固定の配信物で確認する。
- 依存　T7。
- 対応　F-10・F-14・F-15、S-02、API-05、T-04、ENV-02、N-10、TC-70・TC-78・TC-81・TC-83。
- 検証　npm test -- tests/public/delivery.test.ts。提供元とレジストリの公式情報で Wrangler の版とコマンドを確認し、実装時に固定する。承認後の最初の Cloudflare 接続はプレビュー環境で実施し、配信版 ID とレスポンスを記録する。
- 主なファイル　wrangler.jsonc、src/public/assets/_headers、package.json、package-lock.json、tests/public/delivery.test.ts。

### T9　GitHub Actions から日次で更新する

- [x] 定時と運営者の手動起動を同じ JOB-02 に接続する。初回の明示実行、同じ配信先の排他、検証済み候補の配信、配信後の日付確認を行い、失敗時に前回版を残す。
- 依存　T6、T7、T8。
- 対応　J-03-1・J-03-2、F-10・F-14・F-15、API-05、JOB-02、T-04、ENV-02、N-09・N-11、TC-70・TC-75・TC-76・TC-81・TC-82。
- 検証　npm test -- tests/public/workflow.test.ts tests/public/publish.test.ts。定時の 08:17 日本時間、手動入力と排他、完了後の確認と失敗をテストする。GitHub Actions への最初の接続は運営者の許可したリポジトリ・プレビューで手動 1 回とし、次の定時実行と同日再実行は T11 で確認する。
- 主なファイル　.github/workflows/publish-site.yml、src/public/run-publish.ts、tests/public/workflow.test.ts、SPEC.md。

### チェックポイント 3　配信候補と運用の入口

- [x] ローカルの静的成果物を閲覧し、初回・日次・手動再実行の設定を確認する。承認済みプレビューへの接続結果または保留理由が分かる。

## 段階 4　運用と公開前の確認

### T10　更新状況と運用負担を確認できるようにする

- [x] Actions のサマリーで最終公開日、結果、件数、翻訳トークン数が分かる。ENV-02 の手順で月次の閲覧量、翻訳量、配信費用をそれぞれの提供元で確認できる。
- 依存　T8、T9。
- 対応　J-03-2・J-03-3、F-16、JOB-02、T-04、ENV-02、N-10、TC-79・TC-83。
- 検証　npm test -- tests/public/operations.test.ts。成功・部分成功・スキップ・失敗を確認し、ログと配信物にシークレットが無いことを確かめる。許可された環境で Web Analytics の集計と各提供元の利用量・費用の確認手順を一通り試す。
- 主なファイル　src/public/run-publish.ts、src/public/build-site.ts、src/public/assets/_headers、tests/public/operations.test.ts。

### T11　公開前の全範囲を検証する

- [x] 凍結済み S-02 と実装を Chromium で比較し、1280 × 800 と幅 360 px で三言語・操作・失敗時の表示を確認する。
- [ ] TC-80 のデスクトップ 100 ms 目標を実機で確認する。ヘッドレス Chromium の結果は検証設計の判定記録を参照。
- [ ] 初回の実データ、次の定時更新、同日再実行、プレビューのロールバックと運用情報を承認済み環境で実証する。
- 依存　T1〜T10。
- 対応　J-02・J-03、F-10〜F-16、S-02、API-05・API-06・JOB-02、T-04・T-05、ENV-02、N-08〜N-11、TC-70〜TC-83。 [凍結済み S-02](../docs/design/mocks/public.html#S-02)
- 検証　npm run check と Chromium で TC-71・TC-72・TC-73・TC-74・TC-80 の閲覧を確認する。実配信は承認済みプレビューで TC-70・TC-75・TC-79・TC-81・TC-82 を確認し、残りは対応する自動テストの結果と突き合わせる。未承認または未実施の実接続は区別して記録する。
- 主なファイル　検証記録は docs/design/07-verification.md の判定記録に追記する。検証で見つけた不一致は該当するタスクと設計 ID に戻す。

### チェックポイント 4　初回公開の判定

- [ ] 全機能と受入・非機能要件の結果が確認できる。実データ・定時更新・ロールバックの結果が揃った時点で、公開判断に進める。
