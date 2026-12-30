# 履修の達人

同志社大学の情報系学科・専攻（インテリジェント情報工学科，情報システムデザイン学科，情報工学専攻）の学生を対象にした履修相談チャットボットです．
授業概要，得点分布と難易度ラベルの提示，卒業・修了までの不足単位数の算出，授業の推薦を行います．

知識情報処理特論 チーム4

## ドキュメント

- 仕様書：https://docs.google.com/document/d/1rxo8GHm_AvxBBaM_v_VoLE9em5exwdb14R7LZwspQ8U/edit?usp=sharing
- ガントチャート（担当とスケジュール）：https://docs.google.com/spreadsheets/d/16FlgSm3FGLMahdecMcx4Ed_eUxHZuQQ7fL5BUZhJexc/edit?usp=sharing

実装は仕様書に沿って行います．6章（関数一覧）だけでなく，担当に関係する章も必ず確認してください．

| 担当       | 特に確認する章                                                        |
| ---------- | --------------------------------------------------------------------- |
| logic      | 3章 機能詳細，4章 DBスキーマ，5章 卒業・修了必要単位数表              |
| store      | 3章 機能詳細（特に機能1），4章 DBスキーマ（ブラウザに保存するデータ） |
| components | 2章 アプリの画面構成，3章 機能詳細                                    |

## 技術構成

- Vue 3 + Pinia（状態管理）
- Vite（開発サーバー・ビルド）
- js-yaml（設定ファイルの読み込み）
- ブラウザ上のみで動作します（サーバーなし，ユーザーの状態はローカルストレージに保存）

## 必要な環境

- Node.js：**24.15.0以上の24系（LTS）を推奨**します．22系なら22.22.2以上，または26以上でも使えます（依存パッケージの条件）．`node -v` で確認できます．
- Git（クローンする場合）
- VS Code（推奨）：プロジェクトを開くと，おすすめの拡張機能（Vue，ESLint，Prettier など）の案内が出るので入れてください．

## はじめ方

コマンドは，ターミナル（Windows はコマンドプロンプトなど）で実行します．初回の依存パッケージのインストールには，インターネット接続が必要です．

### Git でクローンする場合

```bash
git clone https://github.com/sogawa10/rishu-no-tatsujin.git
cd rishu-no-tatsujin
npm install
npm run dev
```

### ZIP をダウンロードする場合

1. GitHub のリポジトリの「Code」→「Download ZIP」でダウンロードし，展開します．
2. ターミナルで，展開したフォルダ（`package.json` があるフォルダ）に移動します．
3. 次を実行します．`npm ci` は，`package-lock.json` に書かれたとおりの版の依存パッケージを入れます．

```bash
cd rishu-no-tatsujin-main
npm ci
npm run dev
```

ZIP には依存パッケージ（`node_modules`）が含まれないため，インストールが必要です．

### ブラウザで開く

`npm run dev` を実行したら，表示されたURL（http://localhost:5173 など）をブラウザで開きます．使っている間はターミナルを閉じないでください（終了は `Ctrl + C`）．

`node src/main.js` の実行や，`index.html` をダブルクリックして開く方法では起動できません．

### ビルドして確認する場合

依存パッケージをインストールしたあとで実行します．

```bash
npm run build
npm run preview
```

表示されたURL（http://localhost:4173 など）を開きます．ビルドでできる `dist/index.html` も，直接開くと表示されません．なお，入力したデータはURL（ポート番号を含む）ごとに別に保存されるため，`npm run dev` で入力した内容は引き継がれません．

### 起動できないとき

| 症状・エラー                                       | 対処                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `vite: command not found`（`vite` が認識されない） | `npm install`（ZIP の場合は `npm ci`）を実行する                             |
| `Cannot find package 'vue'`                        | 依存パッケージを入れたうえで，`main.js` ではなく `npm run dev` で起動する    |
| `Unknown file extension ".css"`                    | `main.js` を直接実行せず，`npm run dev` で起動する                           |
| `ENOENT` と `package.json` が表示される            | `package.json` があるフォルダに移動してから実行する                          |
| `EBADENGINE` の警告が出る                          | Node.js を「必要な環境」の版に更新し，依存パッケージを入れ直す               |
| 画面が真っ白になる                                 | `index.html` を直接開いていないか確認し，`npm run dev` で表示されたURLを開く |

解決しないときは，実行したコマンド，エラーメッセージの全文，OS，`node -v` の結果をチームに共有してください．

## よく使うコマンド

| コマンド          | 内容                             |
| ----------------- | -------------------------------- |
| `npm run dev`     | 開発サーバーを起動する           |
| `npm run lint`    | コードの間違いをチェックする     |
| `npm run format`  | コードの書き方を自動でそろえる   |
| `npm test`        | 結合テストを実行する             |
| `npm run build`   | 本番用にビルドする               |
| `npm run preview` | ビルドした結果を表示して確認する |

## ディレクトリ構成

```
src/
├── main.js       アプリの起動
├── App.vue       画面全体の配置
├── data/         学科・専攻ごとのデータベース（JSON）
│   ├── intelligent.json     インテリジェント情報工学科
│   ├── systemDesign.json    情報システムデザイン学科
│   ├── infoEngineering.json 情報工学専攻
│   └── doshisha.json        同志社科目（インテリと情シスで共有）
├── config/       学科・専攻ごとの設定ファイル（YAML）
│   ├── intelligent.yaml     インテリジェント情報工学科
│   ├── systemDesign.yaml    情報システムデザイン学科
│   └── infoEngineering.yaml 情報工学専攻
├── components/   画面の部品
│   ├── SetupDialog.vue      初回設定画面
│   ├── Header.vue           ヘッダー
│   ├── Timetable.vue        時間割エリア
│   ├── SlotDialog.vue       空きコマの科目一覧
│   ├── NextTermDialog.vue   修得状況の入力（次の学期へ）
│   ├── ChatPanel.vue        履修相談チャットエリア
│   └── ManualCourseForm.vue データベースにない科目の入力
├── styles/       共通のデザイン（CSS）
│   ├── theme.css            色・文字・余白などの共通設定
│   └── components.css       ボタン・入力欄などの部品の見た目
├── store/        ユーザーの状態とローカルストレージへの保存
│   └── index.js             storeのデータと関数
└── logic/        計算・検索・回答文の作成
    ├── courseData.js        科目データの読み込み・検索・ラベル判定
    ├── credits.js           単位の計算
    ├── timetable.js         時間割の処理
    ├── planner.js           時間割の作成・確認
    └── chat.js              チャットの回答の作成

tests/
├── run.js               テストの起動
├── helpers.js           画面の操作と読み取り
├── data.test.js         データベースと設定ファイル
├── setup.test.js        初回設定と過去の科目の登録
├── timetable.test.js    時間割の登録と登録上限
├── credits.test.js      不足単位数
├── chat-course.test.js  授業概要・得点分布・授業の推薦
├── chat-plan.test.js    時間割の作成・確認と案の登録
├── term.test.js         次の学期への移動と保存データの復元
└── scenario.test.js     入学から最終学年までの通し
```

各ファイルの担当者はガントチャートを見てください．

## 結合テスト

`tests/` に，画面を操作して，実際のデータベースと設定ファイルで動作を確かめるテストがあります（Vitest を使用）．

```bash
npm test                 # すべて実行
npm test -- chat-plan    # ファイル名で絞って実行
```

- 初めて実行する前と，`package.json` が変わったときは，`npm install` を実行してください．
- 正しい結果は，アプリの出力ではなく仕様書から決めます．失敗したら仕様書を読み，アプリの間違いならアプリを，仕様書が変わったならテストを直してください．
- `npx vitest` ではなく `npm test` で実行してください（Windows では，ターミナルによって `npx vitest` が動かないことがあります）．

## 作業の進め方

main ブランチには直接 push できません．必ず次の流れで作業してください．

### 1. 作業用のブランチを作る

```bash
git switch main
git pull
git switch -c feature/courseData
```

ブランチ名は `feature/` のあとに作業内容を付けます．

| 作業                            | ブランチ名の例                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| logic・store・components の開発 | `feature/courseData`，`feature/store`，`feature/Timetable`                                               |
| DB作成                          | `feature/db-intelligent`，`feature/db-systemDesign`，`feature/db-infoEngineering`，`feature/db-doshisha` |
| 不具合修正                      | `fix/内容`（例：`fix/shortage-calc`）                                                                    |

### 2. 作業してコミットする

```bash
npm run lint
npm run format
npm test
git add .
git commit -m "getShortageを実装"
```

- コミットする前に，`npm run lint`，`npm run format`，`npm test` を実行してください．
- `npm run format` は `src/` と `tests/` の中だけを整形します．それ以外のファイル（`index.html` など）を変更した場合は，`npx prettier --write <ファイル名>` も実行してください．
- コミットメッセージは，何をしたかが分かるように日本語で書いて構いません．

### 3. push してプルリクエストを出す

```bash
git push -u origin feature/courseData
```

GitHub で「Compare & pull request」を押し，プルリクエストを作ります．

- レビュアー：小川（小川のプルリクエストは，ほかのメンバーがレビューする）
- 説明欄には，何を作ったか・何を確認したかを書いてください．

### 4. レビューを受けてマージする

- 承認（Approve）されたらマージしてください．
- 修正を頼まれたら，同じブランチで直して push すれば，プルリクエストに反映されます．
- マージ後は `git switch main` → `git pull` で手元の main を最新にしてから，次の作業のブランチを作ってください．

## 開発のルール

- **関数名と入力・出力は仕様書に合わせる**．
- **データのキー名は仕様書の名前をそのまま使う**．例：`meta.現在の学年`，`records` の `学年`・`学期`・`科目コード`・`クラス`・`修得状況`，`courseData` の `データベース`・`設定ファイル`・`課程`・`配当年次の有無`．
- **科目コードはクラスと組で扱う**．仕様書6章で「科目コード」と書いてある箇所は，クラスがある科目では科目コードとクラスの組を指します．組は `{ 科目コード, クラス }` で表し，クラスがない科目は `クラス: null` とします．データベースにない科目は（学年，学期，科目名）の組で区別し，`科目コード` は `null` とします．
- **出力が複数ある関数は，出力の名前をキーにした辞書（オブジェクト）で返す**．例：`getRegisteredCredits` は `{ 登録単位数, 上限, 残り登録可能単位数, 登録不足 }` を返します．
- **値がない・見つからないときは `null` にする**．`undefined` や空文字（`''`）は使いません．例：getCourseContent で科目が見つからない場合，データベースにない科目の `科目コード`．
- **まだ開発途中の関数を呼び出す必要がある場合は，モックを使って開発を進める**．相手の関数ができたら，本物に差し替えてください．
- **役割を守る**．components は表示と操作の受け付けのみを行い，状態の変更は store の関数を通して行います．logic は計算・検索・回答文の作成のみを行い，store のデータは変更しません（仕様書6章）．
- **担当の作業が終わって手が空いた人は，遅れている作業を手伝う**．
- **仕様書にない機能は勝手に追加しない**．必要だと思ったら，まずグループで相談してください．

## DB作成について

- `src/data/` にある各学科・専攻のJSONファイルに書き込んでください．
- 属性名・型・値の書き方は，仕様書4章（DBスキーマ）の表に合わせてください．
- 概要には，シラバスの概要をそのまま入れます．改行は `\n` で表します（空行は `\n\n`）．
- データがない項目は `null` にします（登録者数・得点分布・評点平均値，開講コマのうち集中・インターネットの組の講時（例：`[["集中", null]]`），成績評価基準の割合・注意事項）．
- 情報工学専攻には配当年次・科目区分3～4がなく，代わりに `科目区分2`（情報分野，知能分野，専攻共通特殊講義）と `備考` を入れます．得点分布は A+～F です．
- 同志社科目は `src/data/doshisha.json` に入れます（インテリと情シスで共有する1ファイル）．科目区分1～4は「選択」「B」「Ⅲ」「同志社科目」とします．
