<div align="center">

<img src="./icons/icon128.png" width="76" alt="Request Forwarder">

# Request Forwarder（リクエスト転送アシスタント）

**本番・ステージング環境へのリクエストをローカル環境や任意の URL へリアルタイム転送。**  
ローカル開発のために作られた、ミニマルな Chrome MV3 拡張機能です。

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v2.1.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v2.1.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

[English](./README.md) | [简体中文](./README.zh-CN.md) | **日本語** | [한국어](./README.ko.md)

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="Request Forwarder ライト / ダークモード">
</p>

## 概要

特定のマイクロサービスやフロントエンド資源だけをローカルで確認したいとき、プロキシツールを立ち上げたりコードを書き換える必要はありません。Chrome 標準の `declarativeNetRequest` API を使い、ブロッキングなし・外部通信なし・完全ローカルで動作します。

## 主な機能

- **3 つのルールモード**
  - **プレフィックス置換**：転送元プレフィックスと転送先を入力するだけで、パスとクエリパラメータを自動保持。
  - **正規表現置換**：`regexFilter` と `regexSubstitution` に対応（`$1` を入力しても自動で `\1` に変換）。
  - **リクエストヘッダー変更**：`modifyHeaders` により指定 URL プレフィックスのヘッダーを追加・上書き・削除。
- **グループ・検索・ドラッグ優先順位**：コンボボックスによるグループ分類、上部タブ絞り込み、グループ／全体の一括停止・削除、名前・グループ・URL・ヘッダーでのリアルタイム検索、ドラッグ＆ドロップによる優先順位変更。
- **必須ルール名 & ワンクリック複製**：各ルールに必須の短い名前（最大 16 文字、省略表示でレイアウト崩れ防止）を設定し、ワンクリックで複製可能。
- **ツールバーバッジ表示**：MV3 バックグラウンド (`background.js`) が有効なルール数を拡張機能アイコンにリアルタイム表示。
- **現在のタブから簡単入力**：エディタでのオリジン入力と URL テストでの完全 URL 入力をワンクリック実行（`activeTab`）。
- **統一モーダル UI**：
  - **ルール詳細インスペクター**：目のアイコンから複数ヘッダーや長い URL を構造化ビューまたは整形 JSON で確認。
  - **URL テスト**：一致するルール名と転送先 URL をその場でシミュレーション。
  - **JSON インポート／エクスポート**：ファイルまたは貼り付けによるバックアップ移行（マージ／上書き）。
  - **常設 3 日間ゴミ箱**：空の状態でもアクセス可能で、削除したルールを 3 日間復元可能。
- **560px ワイドの Lark 風 UI & テーマ切替**：白基調のヘッダー・モーダルとブルーアクセント、縦フローラインとモード別カラーバーを備えた 3 行カード、必須 `*` 統一フォーム表示、ライト／ダーク／システム連動の手動切替に対応。
- **エラー自動切り分け & 完全ローカル**：無効な正規表現などが拒否されても該当ルールのみ表示。データは `chrome.storage.local` のみに保存され外部送信は一切ありません。

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="ルールエディタと詳細インスペクター">
</p>

## インストール

### 方法 1：リリース ZIP をダウンロード（推奨）

1. [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest) から `request-forwarder-v2.1.0.zip` をダウンロードし解凍します。
2. Chrome（または Edge / Brave などの Chromium 系ブラウザ）で `chrome://extensions/` を開きます。
3. 右上の **デベロッパー モード** をオンにします。
4. **パッケージ化されていない拡張機能を読み込む** をクリックし、`manifest.json` を含むフォルダを選択します。

### 方法 2：ソースから読み込む

```bash
git clone https://github.com/WayenDD/chrome-request-forwarder.git
```

上記の手順 2〜4 に従い、クローンしたディレクトリを選択してください。

> 更新時はファイルを上書きして `chrome://extensions/` で「更新」ボタンを押すだけで、保存済みルールは維持されます。

## 使い方・設定例

ツールバーアイコンをクリックするとルール一覧が表示されます。右上のボタンから新規作成、編集アイコンまたは**行のダブルクリック**で編集画面を開けます。

- **ショートカット**：`Enter` で保存、`Esc` でキャンセル／戻る。
- **モード固定**：既存ルールの編集時はモード（プレフィックス / 正規表現 / ヘッダー）が固定され、不要なフィールドの残留を防ぎます。

### プレフィックス置換

| 転送元 URL | 転送先 URL |
| --- | --- |
| `https://test.example.com/api` | `http://localhost:8080/api` |
| `https://admin.example.com` | `http://localhost:8090` |
| `https://cdn.example.com/assets` | `http://localhost:5173/assets` |

例：`https://test.example.com/api/user/1?x=2` → `http://localhost:8080/api/user/1?x=2`

### パスプレフィックス書き換え（正規表現不要）

| 転送元 URL | 転送先 URL |
| --- | --- |
| `https://staging.example.com/api-v1` | `http://localhost:8081/api` |

例：`https://staging.example.com/api-v1/order/list` → `http://localhost:8081/api/order/list`

### 正規表現置換

`regexSubstitution` ではキャプチャグループに `\1`・`\2` を使用します（`$1` は `\1` に自動変換）。

- **`regexFilter`**：`^https://test\.example\.com/api/v(\d+)/(.*)$`
- **`regexSubstitution`**：`http://localhost:8080/api/v\1/\2`

## よくある質問

**Q：`https://` ページから `http://localhost` への転送がブロックされる**  
ブラウザの混在コンテンツ（Mixed Content）制限によるものです。ローカルサーバーを HTTPS で起動するか、HTTP サイト上で検証してください。

**Q：CORS エラーが出る**  
本拡張機能はリクエスト URL のみを書き換えます。レスポンスヘッダーはローカルサーバー側で CORS を許可してください。

**Q：正規表現ルールが Chrome に拒否された**  
`declarativeNetRequest` は RE2 を採用しているため、先読み `(?=...)`・後読み `(?<=...)`・後方参照マッチは使用できません。拒否されたルールは一覧上で元のエラーメッセージ付きで表示されます。

## 権限について

| 権限 | 用途 |
| --- | --- |
| `declarativeNetRequest` | Chrome 標準機能によるリクエスト転送の適用 |
| `storage` | ルール、全体スイッチ状態、テーマ設定、3 日間ゴミ箱のローカル保存 |
| `activeTab` | ユーザー操作時に現在のタブのオリジンまたは URL を自動入力するため |
| `<all_urls>` | ユーザーが指定した任意のドメイン・パスに対して転送やヘッダー変更を行うため |

## ライセンス

[MIT](./LICENSE) © 2026 WayenDD
