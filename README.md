# 面接AI — AIアバター面接コーチ

> Perxona Connect Kit × Claude API を使ったハッカソン作品

3Dアバターが面接官として質問し、Claude APIがリアルタイムでフィードバックを提供する面接練習アプリです。

## デモ画面

```
[ AIアバター面接官 ]    |  面接の種類を選ぶ
  (Perxona 3D Avatar)  |   🎓 新卒就活
                       |   💼 中途転職
  「自己紹介を           |   💻 技術面接
    お願いします」       |   🌐 英語面接
                       |
                       |  [面接を開始する →]
```

## 機能

- **AIアバター面接官**: Perxona Connect Kitの`<sv-presenter>`を使った3D喋るアバター
- **4種類の面接モード**: 新卒、中途転職、エンジニア技術面接、英語面接
- **リアルタイムフィードバック**: Claude AIが回答を即座に評価・改善点を提示
- **スコアリング**: 各回答を5段階評価、最後に総合評価レポートを表示

## 使い方

### 1. セットアップ

```bash
git clone <このリポジトリ>
cd <リポジトリ名>
cp .env.example .env
npm install
```

### 2. 環境変数を設定

`.env` ファイルを編集:

```env
# Perxona Console (console.perxona.ai) で取得
# アバターメニュー → Management → Integration → Connect API keys
PERXONA_CONNECT_SECRET_KEY=sk_...
PERXONA_CONNECT_PUBLISHABLE_KEY=pk_...

# Anthropic Console (console.anthropic.com) で取得
ANTHROPIC_API_KEY=sk-ant-...
```

### 3. 起動

```bash
npm run dev
```

ブラウザで http://localhost:8083 を開く。

## API エンドポイント

| エンドポイント | 説明 |
|---|---|
| `GET /api/config` | Perxona Presenter CDN URL を返す |
| `GET /api/connect-key` | ブラウザ用の公開キーを返す |
| `GET /api/avatars` | アバター一覧 |
| `GET /api/scenes` | シーン一覧 |
| `POST /api/present` | サーバーサイドでアバターに喋らせる |
| `POST /api/interview` | Claude APIで面接質問・フィードバック生成 |

## アーキテクチャ

```
ブラウザ
  └── <sv-presenter> (Perxona Web Component)
       └── アバター描画 + 音声再生
  └── app.js
       ├── /api/connect-key → アバター初期化
       └── /api/interview  → 質問取得・フィードバック

サーバー (server.mjs)
  ├── Perxona Connect API (アバター・シーン管理)
  └── Claude API (面接AI: 質問生成 + 回答評価)
```

## Perxona Connect Kit について

- SDK: `<sv-presenter>` Web Component
- 認証: 2つのキー (Secret: サーバー用 / Publishable: ブラウザ用)
- 機能: 3Dアバター描画、リップシンク、テキスト読み上げ、モーション再生
- リポジトリ: https://github.com/XRSPACE-Inc/perxona-connect-kit
