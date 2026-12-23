<div align="center">

<img src="./icons/icon128.png" width="76" alt="Request Forwarder">

# Request Forwarder（リクエスト転送アシスタント）

**本番・ステージング環境へのリクエストをローカル環境や任意の URL へリアルタイム転送。**  
ローカル開発のために作られた、ミニマルな Chrome MV3 拡張機能です。

![Manifest V3](https://img.shields.io/badge/Manifest-V3-18181b?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-88%2B-18181b?style=flat-square)
[![Release](https://img.shields.io/badge/Release-v1.6.0-16a34a?style=flat-square)](https://github.com/WayenDD/chrome-request-forwarder/releases/tag/v1.6.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-52525b?style=flat-square)](./LICENSE)

[English](./README.md) | [简体中文](./README.zh-CN.md) | **日本語** | [한국어](./README.ko.md)

</div>

<p align="center">
  <img src="./docs/images/preview-overview.png" width="880" alt="Request Forwarder ライト / ダークモード">
</p>

## 概要

特定のマイクロサービスやフロントエンド資源だけをローカルで確認したいとき、プロキシツールを立ち上げたりコードを書き換える必要はありません。Chrome 標準の `declarativeNetRequest` API を使い、ブロッキングなし・外部通信なし・完全ローカルで動作します。

## 主な機能

- **2 つの転送モード**
  - **プレフィックス置換**：転送元プレフィックスと転送先を入力するだけで、パスとクエリパラメータを自動保持。
  - **正規表現置換**：`regexFilter` と `regexSubstitution` に対応（`$1` を入力しても自動で `\1` に変換）。
- **ルール命名**：各ルールに任意の名前（最大 40 文字）を設定でき、一覧・ゴミ箱・URL テスト結果に表示。旧バージョンの名前なしルールとも完全互換。
- **即座に切替 & 3 日間ゴミ箱**：個別スイッチとマスタースイッチで一括停止。削除したルールは 3 日間保持され、ワンクリックで復元可能。
- **URL テスト機能**：下部ドロワーに URL を貼り付けると、一致したルール名と転送先 URL をその場でシミュレーション。
- **エラー自動切り分け**：無効な正規表現などが Chrome に拒否された場合、該当ルールのみエラー表示し、他のルールは正常に動作。
- **洗練されたネイティブ UI**：ライトモード標準のモノクローム設計。`prefers-color-scheme: dark` でダークモードに自動対応。
- **完全ローカル・プライバシー重視**：データは `chrome.storage.local` のみに保存され、外部送信は一切ありません。

<p align="center">
  <img src="./docs/images/preview-features.png" width="880" alt="ルール編集と URL テスト">
</p>

## インストール

### 方法 1：リリース ZIP をダウンロード（推奨）

1. [GitHub Releases](https://github.com/WayenDD/chrome-request-forwarder/releases/latest) から `request-forwarder-v1.6.0.zip` をダウンロードし解凍します。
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
- **モード固定**：既存ルールの編集時はモード（プレフィックス / 正規表現）が固定され、不要なフィールドの残留を防ぎます。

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
| `storage` | ルール、全体スイッチ状態、3 日間ゴミ箱のローカル保存 |
| `<all_urls>` | ユーザーが指定した任意のドメイン・パスを対象にするため |

## ライセンス

[MIT](./LICENSE) © 2026 WayenDD
