# AILIS

[v1.7.0 候補版](docs/releases/v1.7.0.md) は画面とバックグラウンドサービス用に編集可能な TypeScript テンプレートを追加します。Whisper Small によるオフライン音声認識は引き続き同梱されます。

AILIS は、テキスト・音声対話、ツールを使うタスク、継続的なコンテキスト、R12 Live2D アバターを備えたデスクトップアプリです。

## 起動

リポジトリのルートで pnpm 10.33.0 を使用します。

```powershell
pnpm install --frozen-lockfile
pnpm desktop:dev
```

コントロールパネルでモデルサービスを設定してください。音声、画像、外部ツールにはそれぞれ追加の設定や依存関係が必要です。

[中国語マニュアル](docs/README.md) · [English](README.md) · [贡献约定](CONTRIBUTING.md) · [License](LICENSE)

技術マニュアルは中国語で一元管理しています。外部のモデルや素材には個別の利用条件があります。
