# chuni-force-calculator 要件定義書

## 1. システム概要

### 1.1 システム名
**CHUNIFORCE Calculator**

### 1.2 目的・背景
本システムは、音楽ゲーム「CHUNITHM」において、既存のレート計算とは異なる新しい実力指標「**CHUNIFORCE**」を算出・表示するWebアプリケーションである。

CHUNIFORCEとは、SOUND VOLTEX の「VOLFORCE」に着想を得た、プレイヤーの実力を数値化する指標である。従来のレートとは異なる計算式を用いることで、新たな角度からプレイヤーの実力を可視化する。

### 1.3 動作環境

| 項目 | 内容 |
|---|---|
| ホスティング | GitHub Pages（静的ファイル） |
| バックエンド | Cloudflare Workers（APIプロキシ・認証・ユーザーデータ管理） |
| データベース | Cloudflare D1（SQLite互換）|
| 実行環境 | モダンWebブラウザ（Chrome / Firefox / Safari / Edge 最新版） |
| 言語 | HTML / CSS / JavaScript（ESモジュール） |

---

## 2. 対象ユーザー

- CHUNITHMをプレイしており、**chunirec** または **ChuniSupport** にスコア・プレイヤーデータを**公開状態**で登録しているユーザー

---

## 3. 機能要件

### 3.1 計算機能

| 要素 | 仕様 |
|---|---|
| データ取得元セレクタ | `chunirec` / `ChuniSupport` の2択ラジオセグメントから取得元を選択（初期値は `chunirec`、選択状態と各ユーザーネームを `localStorage` に保持） |
| ユーザーネーム入力フィールド | 選択中のサービスで使用しているユーザーネームをテキスト入力する（ログイン中は連携済みの自身のユーザーネームを自動入力・読み取り専用固定） |
| 計算ボタン | クリックするとデータ取得・計算・画像生成処理を開始する |

- **APIキャッシュ**：計算結果はデータ取得元・ユーザーネーム単位（`chuniforce_cache_{source}_{username}`）でlocalStorageに最大5分間キャッシュする。キャッシュHit時はAPIを叩かず即座に結果を表示する。
- **クールダウン**：API呼び出し成功後は30秒間、計算ボタンをカウントダウン表示にして無効化する。
- **レートリミット対応**：
  - Worker からの `429` レスポンス時には、リトライ可能になるまでのカウントダウンを表示する。
  - 画像生成時などの大量リクエスト時は、通信を一定のチャンク（10件ごと等）に分割し、短時間での過剰なリクエストによる制限（429エラー）を回避する。

### 3.2 chunirec / ChuniSupport API連携

- **通信方法**：Fetch API + Cloudflare Workers プロキシ経由
- **取得対象**：ユーザーのMAS・ULT・EXP・ADV・BASスコア一覧、プロフィール（表示名・レーティング・称号等）
- **プロキシエンドポイント**：
  - chunirec：`https://chunirec-proxy.k-chunithm.workers.dev?path=...`
  - ChuniSupport：`https://chunirec-proxy.k-chunithm.workers.dev/chunisupport/users/{username}`（`GET /v1/users/:username` を中継）
- **取得難易度**：MASTER・ULTIMA・EXPERT・ADVANCED・BASIC（WORLD'S END等の特殊難易度は対象外）
- **APIトークン**：Cloudflare Workers の環境変数（`CHUNIREC_TOKEN` / `CHUNISUPPORT_TOKEN`）に保存。フロントエンドには記載しない
- **`const`・`img`フィールドの扱い**：reiwa.f5.si から取得した値（NFKC曲名正規化キーを含む）を最優先とし、次点で取得元APIの `const` / `img` 値を使用する

### 3.3 ユーザー認証・外部サービス連携

アカウント機能をオプションとして提供する。登録・ログインは任意であり、未ログイン状態でもCHUNIFORCEの計算は利用可能。

| 機能 | 仕様 |
|---|---|
| アカウント登録 | データ取得元（`chunirec` / `chunisupport`）・外部ユーザーネーム・パスワードで登録（`POST /auth/register`）。同名アカウントIDが別サービスユーザーに取得済みの場合は任意のCHUNIFORCEアカウントIDを指定して登録可能 |
| ログイン | アカウントID（または連携済みユーザーネーム）・パスワードでJWT取得（`POST /auth/login`） |
| 外部サービス連携変更 | 設定画面（`setting.html`）から `chunirec` / `ChuniSupport` 両方のユーザーネームを追加・変更可能（`POST /user/settings`） |
| ログアウト | JWTをlocalStorageから削除 |
| パスワードリセット | メールアドレスを入力してリセット用リンクを受信（`POST /auth/reset-request`）、リンク先でパスワード更新（`POST /auth/reset-password`） |
| アカウント削除 | ログイン状態で自分のアカウントを削除（`DELETE /user`） |

- **JWT**：発行・検証はWorker内で実施。フロントエンド側でもトークンの `exp`（有効期限: 30日）をデコードしてチェックし、期限切れの場合は自動的にローカルストレージから破棄しログアウト状態へ遷移させる。
- **パスワード**：bcrypt相当のハッシュ化を行い、平文はDBに保存しない
- **リセットトークン**：有効期限あり（1時間）。使用後は無効化

### 3.4 マイページ機能

ログイン済みのユーザーのみが持つ公開可能なプロフィールページ（URL: `/user/#ユーザーネーム`）。

| 機能 | 仕様 |
|---|---|
| ユーザー情報取得 | `GET /user?name={username}` でユーザーデータを取得。ブラウザキャッシュによる反映遅れを防ぐため、`cache: 'no-cache'` を指定する |
| ユーザーデータ保存 | 計算実行時に自動で `POST /user` を呼び出し保存する。画面遷移による通信キャンセル（レースコンディション）を防ぐため通信完了を待機し、JSON配列（ベスト枠等）は明示的に文字列化（Stringify）してD1の型エラーを防ぐ |
| ページ公開設定 | `is_public` フラグで公開/非公開を切り替え可能 |
| URL共有 | マイページのURLをコピーするボタンを提供 |

**保存データ（`users` テーブル）：**

| フィールド | 内容 |
|---|---|
| `username` | CHUNIFORCEアカウントID（主キー） |
| `chunirec_username` | 連携済み chunirec ユーザーネーム（任意） |
| `chunisupport_username` | 連携済み ChuniSupport ユーザーネーム（任意） |
| `primary_source` | 直近使用したデータ取得元（`'chunirec'` / `'chunisupport'`） |
| `display_name` | 表示名（取得元サービスのプレイヤー名） |
| `chuniforce` | 最新のCHUNIFORCE値 |
| `best_avg` | ベスト枠50曲平均 |
| `ajc_avg` | 理論値枠50曲平均 |
| `ajc_bonus` | 理論値数ボーナス |
| `best_json` | ベスト枠50曲データ（JSON） |
| `ajc_json` | 理論値枠50曲データ（JSON） |
| `updated_at` | 最終更新日時 |
| `is_public` | 公開フラグ |

**更新頻度制限**：`users` テーブルへの更新は1時間に1回まで（レートリミット）。ただしプレイヤー履歴（後述）は制限なしで毎回記録される。

### 3.5 プレイヤー履歴記録

計算実行のたびに、ログインユーザーのデータを時系列で記録する。

**保存データ（`user_history` テーブル）：**

| フィールド | 内容 |
|---|---|
| `username` | ユーザーネーム |
| `chuniforce` | CHUNIFORCE値 |
| `best_avg` | ベスト枠50曲平均 |
| `ajc_avg` | 理論値枠50曲平均 |
| `ajc_bonus` | 理論値数ボーナス |
| `timestamp` | 記録日時（ISO 8601） |

> **備考**：履歴データはマイページの `GET /user` レスポンスに含まれる。グラフ表示機能は現時点では非実装（将来の拡張候補）。

### 3.6 ランキング機能

アカウント登録済みの全ユーザーを対象としたランキング機能。

| 要素 | 仕様 |
|---|---|
| ランキング種別 | CHUNIFORCE, ベスト枠平均, 理論値枠平均, 理論値数ボーナス の4カテゴリ |
| 表示人数 | 各カテゴリ上位 100名 |
| 更新タイミング | 1時間おき に自動集計・更新。Worker の Cron Trigger を使用 |
| キャッシュ | `ranking_cache` テーブルに計算済みデータを保持し、高速な閲覧を可能にする |
| 抽出対象 | パスワードが設定されている全登録ユーザー（非公開ユーザーも含む） |

---

## 4. CHUNIFORCE 計算ロジック

### 4.1 最終計算式

```
CHUNIFORCE = (ベスト枠50曲の単曲FORCE値の平均)
              + (理論値枠上位50曲の単曲AJC-FORCE値の平均)
              + (MAS & ULT の理論値総数 ÷ 10000)
```

ユーザーの実際のスコアに基づく値と、全曲理論値（1,010,000点）を仮定した場合の最大値（CHUNIFORCE理論値）の両方を算出する。

---

### 4.2 単曲 FORCE 値の計算

```
単曲FORCE値 = 譜面定数 + スコア補正値 + ランプ補正値
```

**譜面定数の取得優先順位：**

1. `reiwa.f5.si`（`chunirec_all.json`）から曲名で検索した `const` 値
2. chunirec API の `const` フィールド（`is_const_unknown: true` でも使用）
3. chunirec API の `level` フィールド（保険用フォールバック）

---

### 4.3 スコア補正値

スコアに応じて「譜面定数」を元にレーティング値を算出する。
各ランク境界値を基準に、10点または15点ごとに一定量加算される。

| ランク | スコア区間 | レーティング値 |
|---|---|---|
| SSS+ | 1,010,000（理論値） | 譜面定数 + 2.25 |
| SSS+ | 1,010,000 〜 1,009,000 | 1点ごとに +0.0001（加算） |
| SSS+ | 1,009,000 | 譜面定数 + 2.15 |
| SSS | 1,009,000 〜 1,007,500 | 1点ごとに +0.0001 |
| SSS | 1,007,500 | 譜面定数 + 2.0 |
| SS+ | 1,007,500 〜 1,005,000 | 1点ごとに +0.0002 |
| SS+ | 1,005,000 | 譜面定数 + 1.5 |
| SS | 1,005,000 〜 1,000,000 | 1点ごとに +0.0001 |
| SS | 1,000,000 | 譜面定数 + 1.0 |
| S+ | 1,000,000 〜 990,000 | 10点ごとに +0.0004 |
| S+ | 990,000 | 譜面定数 + 0.6 |
| S | 990,000 〜 975,000 | 10点ごとに +0.0004 |
| S | 975,000 | 譜面定数（+0） |
| AAA | 975,000 〜 950,000 | 15点ごとに +0.001 |
| AAA | 950,000 | 譜面定数 − 1.67 |
| AA | 950,000 〜 925,000 | 15点ごとに +0.001 |
| AA | 925,000 | 譜面定数 − 3.34 |
| A | 925,000 〜 900,000 | 15点ごとに +0.001 |
| A | 900,000 | 譜面定数 − 5.0 |
| BBB | 900,000 〜 800,000 | (2000 ÷ (譜面定数 − 5)) 点ごとに +0.01 |
| BBB | 800,000 | (譜面定数 − 5.0) ÷ 2 |
| C | 800,000 〜 500,000 | (6000 ÷ (譜面定数 − 5)) 点ごとに +0.01 |
| C | 500,000 | 0 |

---

### 4.4 ランプ補正値

| ランプ | 補正値 |
|---|---|
| AJC（All Justice Critical） | **3.1** |
| AJ（All Justice） | **3** |
| FC（Full Combo） | **2** |
| CLEAR（CLR） | **1.5** |

---

### 4.5 ベスト枠の選定

1. 取得した全楽曲（MAS・ULT・EXP・ADV・BAS）について単曲FORCE値を算出する
2. 算出値を降順にソートする
3. 上位 **50曲** をベスト枠として採用する

**ベスト枠テーブルに含まれる情報：**

| カラム | 内容 |
|---|---|
| 順位（id） | 1〜50 の順位番号 |
| 曲名 | 楽曲タイトル |
| 難易度 | MAS / ULT / EXP / ADV / BAS |
| レベル（譜面定数） | 難易度レベル（例：15.7, 15.6, 15.5 など） |
| スコア | 取得スコア |
| ランプ | AJC / AJ / FC / CLR |
| ランク | SSS+ / SSS / SS+ など |
| 基準値 | 譜面定数をもとに算出した基準値 |
| スコア補正 | スコアに応じた加算値 |
| ランプ補正 | 該当ランプの補正値（3.1 / 3 / 2 / 1.5） |
| 単曲 FORCE 値 | 上記を合算した最終的な単曲FORCE値 |

### 4.6 理論値枠の計算

1. 難易度を問わず（MAS・ULT・EXP・ADV・BASすべて）、スコアが **理論値（1,010,000点）** の楽曲を抽出する。
2. 抽出した理論値楽曲のうち、**譜面定数（Const）が高い順の上位50曲** を対象（理論値ベスト枠）とする。
3. 対象となった各楽曲について、計算式 `単曲AJC-FORCE値 = (Const ÷ 15.0)^2 * 2` で**単曲AJC-FORCE値**を算出する。
    > ※ この式により、Const 15.0 の楽曲で単曲AJC-FORCE値が丁度 `2.000` となり、50曲平均時も総合値に対し `+2.000` の加算となる。
4. **最終的な理論値枠（理論値枠 average）** = 対象50曲の単曲AJC-FORCE値の **平均値**（CHUNIFORCEの総合値に加算される）

**理論値枠テーブルに含まれる情報：**

| カラム | 内容 |
|---|---|
| 順位 | 理論値枠（対象上位50曲）の中での順位 |
| 曲名 | 楽曲のタイトル |
| 難易度 | MASTER / ULTIMA / EXPERT / ADVANCED / BASIC |
| レベル（譜面定数） | 譜面定数（例：15.0） |
| 単曲AJC-FORCE値 | 上記の累乗計算によって算出された単曲AJC-FORCE値 |

---

## 5. 表示要件

### 5.1 CHUNIFORCE 総合値・内訳の表示

| 表示項目 | 内容 |
|---|---|
| 暫定 CHUNIFORCE 値 | ユーザーの実際のスコアに基づくCHUNIFORCE値（小数点第3位まで） |
| CHUNIFORCE 理論値 | 全曲理論値（1,010,000点、かつMAS/ULT全曲制覇）を仮定した場合の最大CHUNIFORCE値（小数点第3位まで） |
| ベスト枠 average | ベスト枠50曲の単曲FORCE値の平均値（小数点第4位まで） |
| 理論値枠 average | 理論値枠（AJC Bonus）50曲の単曲AJC-FORCE値の平均値（小数点第4位まで） |
| 理論値数ボーナス | MAS・ULTの全理論値楽曲数 ÷ 10000 の加算分（小数点第4位まで） |

### 5.2 ベスト枠テーブル（上記 4.5 参照）

### 5.3 理論値枠テーブル（上記 4.6 参照）

---

### 5.4 CHUNIFORCE CLASS エンブレム

CHUNIFORCE の値に応じて **CLASS 1〜10** のエンブレム情報が割り当てられる。
各 CLASS は **☆〜☆☆☆☆ の 4段階** に分かれており、CHUNIFORCE 値の上昇とともに星が増加する。
エンブレムは画像ファイルを使用せず、SVGおよびCSSのテキストシャドウ（ネオン効果）を用いて、ローマ数字（Ⅰ〜Ⅹ）と星のテキストで動的に描画・表現される。

#### CLASS 一覧

| CLASS | テーマカラー | CHUNIFORCE 区分 |
|---|---|---|
| Ⅰ | グレー | 0.000 〜 9.999 |
| Ⅱ | ブルー | 10.000 〜 11.999 |
| Ⅲ | グリーン | 12.000 〜 13.999 |
| Ⅳ | オレンジ | 14.000 〜 14.999 |
| Ⅴ | レッド | 15.000 〜 15.999 |
| Ⅵ | ピンク紫 | 16.000 〜 16.999 |
| Ⅶ | シルバー | 17.000 〜 17.999 |
| Ⅷ | ゴールド | 18.000 〜 18.999 |
| Ⅸ | パープル | 19.000 〜 19.999 |
| Ⅹ | 虹色 | 20.000 〜 |

#### CLASS 区分（星レベル）

各 CLASS の中でも CHUNIFORCE 値によって ☆ の数が変化する（☆ → ☆☆ → ☆☆☆ → ☆☆☆☆）。

| CLASS | ☆ | ☆☆ | ☆☆☆ | ☆☆☆☆ |
|---|---|---|---|---|
| Ⅰ | 0.000 | 2.500 | 5.000 | 7.500 |
| Ⅱ | 10.000 | 10.500 | 11.000 | 11.500 |
| Ⅲ | 12.000 | 12.500 | 13.000 | 13.500 |
| Ⅳ | 14.000 | 14.250 | 14.500 | 14.750 |
| Ⅴ | 15.000 | 15.250 | 15.500 | 15.750 |
| Ⅵ | 16.000 | 16.250 | 16.500 | 16.750 |
| Ⅶ | 17.000 | 17.250 | 17.500 | 17.750 |
| Ⅷ | 18.000 | 18.250 | 18.500 | 18.750 |
| Ⅸ | 19.000 | 19.250 | 19.500 | 19.750 |
| Ⅹ | 20.000 | 21.000 | 22.000 | 23.000 |

> ※ 上記の数値は仮設定。ゲームバランス・ユーザーフィードバックに応じて調整する。

---

### 5.5 ランキングの表示

`/ranking.html` にて、上位ユーザーの一覧を表示する。

- **タブUI**：4つの算出カテゴリをタブボタンで切り替え可能。
- **非公開ユーザーの保護**：公開設定がオフのユーザー（`is_public = 0`）は、名前の横に 🔒 アイコンを表示し、リンクを無効化する。
- **特別な演出**：1位〜3位のユーザーにはメダル色（金・銀・銅）の装飾を適用する。
- **CHUNIFORCEタブ**：スコアの横に、現在の CLASS エンブレムと星を表示する。

---

## 6. 非機能要件

### 6.1 パフォーマンス
- chunirec API からのデータ取得中はローディング表示を行う
- API レスポンス受信後、可能な限り即座に計算・表示を完了する
- 計算結果はlocalStorageにキャッシュし、短期間の重複APIコールを防止する

### 6.2 エラーハンドリング

| ケース | 対応 |
|---|---|
| ユーザーネーム未入力 | 入力を促すメッセージを表示 |
| 存在しないユーザーネーム | エラーメッセージを表示 |
| スコアが非公開 | 非公開である旨を通知 |
| API通信エラー（ネットワーク・タイムアウト） | エラーメッセージを表示 |
| reiwa.f5.si 取得失敗 | 警告ログを出力し、chunirec の `const` 値で代替計算を続行 |
| レートリミット（429） | 再試行可能になるまでのカウントダウンを表示 |
| 無効なJWT・未認証 | ログインページにリダイレクト |
| 無効なパスワードリセットトークン | エラーメッセージを表示し再申請を案内 |

### 6.3 セキュリティ
- **APIキーの隠蔽**：APIトークンはフロントエンドのコードに記載せず、Cloudflare Workers の環境変数（Secret）として管理する
- **パスワード**：bcrypt相当のハッシュ化を行い、DBには平文を保存しない
- **JWT**：`JWT_SECRET` で署名・検証。フロントエンドのlocalStorageに保存
- **プロキシによるCORS制御**：chunirec API へのリクエストはすべてWorker経由。`Access-Control-Allow-Origin` を許可オリジン（`ALLOWED_ORIGIN`環境変数）に限定。複数オリジン対応済み
- reiwa.f5.si はトークン不要のため直接アクセス

### 6.4 ユーザビリティ
- PC・スマートフォン両方での表示に対応（レスポンシブデザイン）
- 行数の多いテーブルはスクロール可能にする

### 6.5 動作確認
- 実際の動作確認は、chunirecユーザー **k_chunithm** のアカウントで実施する

---

## 7. 画面構成

| 画面 | URL | 説明 |
|---|---|---|
| トップ / 計算機 | `/` (`index.html`) | ユーザーネーム入力・CHUNIFORCE計算・結果表示 |
| ログイン | `/login.html` | ユーザー認証。パスワードを忘れた場合のリンクあり |
| パスワードリセット申請 | `/reset-password.html` | メールアドレスを入力してリセットメールを送信 |
| パスワード再設定 | `/new-password.html` | メール内リンクから遷移。新しいパスワードを設定 |
| マイページ | `/user/#{username}` | ユーザーのCHUNIFORCEデータ・ベスト枠・理論値枠を表示 |
| ランキング | `/ranking.html` | ユーザーランキング（TOP100）を表示。4つのカテゴリで切り替え可能 |
| 計算方法 | `/calc.html` | CHUNIFORCEの計算方法の解説 |
| CLASSとエンブレム | `/class.html` | CLASSの一覧とエンブレムの説明 |

---

## 8. 外部連携

### 8.1 chunirec API

| 項目 | 内容 |
|---|---|
| サービス名 | chunirec（https://chunirec.net/） |
| APIドキュメント | https://developer.chunirec.net/docs/v2.0/methods-records |
| 使用エンドポイント | `records/showall`、`records/profile` |
| プロキシ経由リクエスト例 | `https://chunirec-proxy.k-chunithm.workers.dev?path=records/showall.json&region=jp2&user_name={username}` |
| APIトークン | Cloudflare Workers の環境変数 `CHUNIREC_TOKEN` に保存。フロントエンドには非公開 |
| 取得データ | ユーザーのMAS・ULT・EXP・ADV・BASスコア一覧 |
| 認証 | Cloudflare Workers がサーバー側でトークンを付与 |

**使用するフィールド：**

| フィールド | 用途 |
|---|---|
| `diff` | 難易度カテゴリ（MAS / ULT / EXP / ADV / BAS）。特殊難易度を除外する際に使用 |
| `title` | 曲名の表示、および reiwa.f5.si からの譜面定数検索キーに使用 |
| `const` | 譜面定数の第2候補（reiwa で引けなかった場合のフォールバック） |
| `score` | スコア。スコア補正値の算出に使用。1,010,000の場合はAJC判定にも使用 |
| `is_fullcombo` | FCかどうか。ただし `is_alljustice` の結果が優先 |
| `is_alljustice` | AJかどうか。AJCとAJの区別は `score === 1010000` で判定 |

---

### 8.1.2 ChuniSupport API

| 項目 | 内容 |
|---|---|
| サービス名 | ChuniSupport（https://chunisupport.net/） |
| APIドキュメント | https://docs.chunisupport.net/api/ |
| 使用エンドポイント | `GET /v1/users/:username` |
| プロキシ経由リクエスト例 | `https://chunirec-proxy.k-chunithm.workers.dev/chunisupport/users/{username}` |
| APIトークン | Cloudflare Workers の環境変数 `CHUNISUPPORT_TOKEN`（`read` スコープ）に保存。フロントエンドには非公開 |
| 取得データ | ユーザーのプロフィール（表示名・RATING・称号）および通常譜面（BAS〜ULT）のプレイ済みレコード一覧 |
| 認証 | Cloudflare Workers がサーバー側で `Authorization: Bearer <CHUNISUPPORT_TOKEN>` を付与 |

---

### 8.2 reiwa.f5.si（譜面定数データソース）

| 項目 | 内容 |
|---|---|
| サービス名 | reiwa.f5.si |
| エンドポイント | `https://reiwa.f5.si/chunirec_all.json` |
| 用途 | chunirec API より正確な譜面定数（`const`）を取得するために使用 |
| 検索キー | 曲名（`meta.title`）で照合する |
| 認証 | 不要 |

**譜面定数の取得ロジック：**

```
getConstant(record):
  1. reiwa の byTitle[record.title][record.diff] が存在すれば → その値を使用
  2. chunirec の record.const が存在すれば         → その値を使用
  3. chunirec の record.level が存在すれば         → その値を使用（保険）
```

---

### 8.3 Resend（メール送信サービス）

| 項目 | 内容 |
|---|---|
| サービス名 | Resend（https://resend.com/） |
| 用途 | パスワードリセットメールの送信 |
| APIキー | Cloudflare Workers の環境変数 `RESEND_API_KEY` に保存 |
| 送信タイミング | `POST /auth/reset-request` 実行時 |
| メール内容 | パスワードリセット用リンク（有効期限1時間のトークン付き） |

---

### 8.4 Cloudflare Workers / D1

**エンドポイント一覧：**

| メソッド | パス | 認証 | 説明 |
|---|---|---|---|
| GET | `/chunisupport/users/:username` | 不要 | ChuniSupport API プロキシ |
| GET | `/user?name=` | 任意（本人のみ追加情報を取得） | ユーザーデータ取得 |
| POST | `/user` | JWT必須（登録済みの場合） | ユーザーデータ登録・更新・履歴記録 |
| POST | `/user/settings` | JWT必須 | 公開設定・メールアドレス・連携ユーザーネーム・パスワード更新 |
| DELETE | `/user` | JWT必須 | アカウント削除 |
| POST | `/auth/register` | 不要 | アカウント登録 |
| POST | `/auth/login` | 不要 | ログイン・JWT発行 |
| POST | `/auth/reset-request` | 不要 | パスワードリセットメール送信 |
| POST | `/auth/reset-password` | 不要（トークン検証あり） | パスワード更新 |
| GET | `/ranking` | 不要 | 集計済みのランキング情報を取得 |
| POST | `/ranking/update` | 不要（内部/管理用） | ランキングキャッシュを手動で再構築 |

**D1 テーブル一覧：**

| テーブル | 主な用途 |
|---|---|
| `users` | ユーザー情報・最新CHUNIFORCEデータ |
| `user_history` | CHUNIFORCE推移の時系列記録 |
| `ranking_cache` | カテゴリごとの集計済みランキングデータ |

**環境変数（Secrets）：**

| 変数名 | 内容 |
|---|---|
| `CHUNIREC_TOKEN` | chunirec APIトークン |
| `CHUNISUPPORT_TOKEN` | ChuniSupport APIトークン（`read` 権限） |
| `JWT_SECRET` | JWT署名・検証キー |
| `RESEND_API_KEY` | Resend APIキー |
| `ALLOWED_ORIGIN` | CORSで許可するオリジン（複数対応） |

---

## 9. 将来の拡張候補

- **CHUNIFORCEプレイヤー履歴グラフ**：`user_history` テーブルのデータをもとに、マイページ上でCHUNIFORCE推移をグラフ表示する（データ収集基盤は実装済み）

---

## 10. 参考資料
- [ChuniSupport API ドキュメント - docs.chunisupport.net](https://docs.chunisupport.net/api/)
- [API v2.0 ドキュメント - chunirec.net](https://developer.chunirec.net/docs/v2.0/methods-records)
- [楽曲情報API - reiwa.f5.si](https://reiwa.f5.si/api.html)
- [VOLFORCEとは？ - p.eagate.573.jp](https://p.eagate.573.jp/game/sdvx/vi/howto/volforce.html)
- [VOLFORCE - bemaniwiki.com](https://bemaniwiki.com/?SOUND+VOLTEX+EXCEED+GEAR/VOLFORCE)
- [レーティングシステム - オンゲキ攻略wiki](https://wikiwiki.jp/gameongeki/%E3%83%AC%E3%83%BC%E3%83%86%E3%82%A3%E3%83%B3%E3%82%B0%E3%82%B7%E3%82%B9%E3%83%86%E3%83%A0)
- [レーティング・OVER POWER - チュウニズム攻略wiki](https://wikiwiki.jp/chunithmwiki/%E3%83%AC%E3%83%BC%E3%83%86%E3%82%A3%E3%83%B3%E3%82%B0%E3%83%BBOVER%20POWER)
- [Resend - メール送信サービス](https://resend.com/)

---

*本要件定義書は 2026年3月15日 時点の仕様に基づく。*
