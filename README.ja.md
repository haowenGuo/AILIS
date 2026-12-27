<p align="center"><sub><a href="README.md">English</a> · <a href="README.zh-CN.md">中文</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · オープンソースのデスクトップ AI パートナー">
</p>

<h3 align="center">オープンソースのデスクトップ AI アシスタント</h3>

<p align="center">好みのモデルを接続し、音声での対話、過去の会話の検索、ファイルの操作ができます。</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#クイックスタート">始め方</a> · <a href="docs/README.md">ガイド</a> · <a href="#評価結果">評価</a> · <a href="#開発への参加">参加</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-ja-still.webp">
    <img src="docs/assets/home/chat-ja.webp" width="660" alt="AILIS が予定表を比較し、デモを5月14日から16日に延期した理由を説明する様子。">
  </picture>
  <br><em>AILIS 1.8 のチャット画面と会話例</em>
</p>

## クイックスタート

1. 上のボタンからお使いの OS に合うパッケージを選びます。[配布ページ](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)にはポータブル版、DEB、ZIP と SHA-256 チェックサムもあります。
2. トレイからコントロールパネルを開き、[モデルと権限](docs/guide/configuration.md)を設定します。接続を確認して、作業用のフォルダーを選びます。
3. デスクトップの Live2D キャラクターをダブルクリックすると、チャットが開きます。

ローカル音声認識用の Whisper Small を同梱しています。オンラインモデルや外部の音声合成には通信が必要で、料金がかかる場合があります。会話、添付ファイル、ツールの出力がモデルの提供元に送信されることがあります。[初期設定](docs/guide/desktop.md) · [リリースノート](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>例：二つの予定表を比較する</strong></summary>

同じチャットに順番に送ってください。

```text
初稿：デモは5月14日、公開は5月30日。
改訂稿：デモは5月16日、公開は5月30日。
キーボード操作のテストにあと二日必要です。
どの日付が変わった？
```

```text
なぜ変更したの？ チーム向けに二文でまとめて。まだ送らないで。
```

資料が二つあれば、添付してこう聞いてみてください。

> 予定表を比較して、日付が変わった箇所だけ原文を引用して。ファイルはそのままにしておいて。

</details>

## 主な機能

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="手を振る、考え込む、あくびをする AILIS。">
  </picture>
  <br><sub>内蔵 Live2D モーションの抜粋です。背景はデモ用です。</sub>
</p>

**音声と表情。** 短い返事を音声で聞きながら、全文をチャットで読めます。Live2D R12 は 21 種類のモーションと 17 種類の表情を持ち、音声に合わせて口が動きます。

**会話の続き。** 長い会話は要約し、必要に応じて過去のやり取りを検索します。作業中にも質問に答えたり、追加の指示を出したりできます。

**ツールの実行。** 対応する Codex 接続では V3 プロトコルでツールを追加します。権限はローカルで確認し、Agent Lab で実行履歴を追えます。[仕組み](docs/design/agent-runtime.md)

## 評価結果

プロジェクト内の実験結果です。配布パッケージの検証や公式ランキングとは評価条件が異なります。

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA の自動照合で 126 問（76.36%）、保存済みの回答を Codex がオフラインで再確認し、さらに 21 問（斜線部分）を正解としました。<br>\* Terminal-Bench は全 89 問中 78 問が対象です。Agents’ Last Exam は合格率ではなく平均報酬です。

<details>
<summary><strong>採点方法と実験レポートを開く</strong></summary>

| 評価 | 結果 | 対象 |
| --- | ---: | --- |
| [GAIA](docs/evaluation.md) | **89.09%** | 自動照合で 126 問、Codex が回答をオフラインで再確認した結果 147 / 165 問正解 |
| [LoCoMo](docs/evaluation-locomo-20261218.md) | **85.39%** | 通常の質問 1,540 問中 1,315 問正解、ブラインド評価 |
| [Terminal-Bench 2.1](README.md#how-does-the-agent-perform) | **89.74%** | 89 問から安全上の理由で 11 問を除外し、78 問中 70 問成功 |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49.35/100** | Docker タスク 98 件の部分点を含む平均報酬 |

</details>

## 開発への参加

ビルドとテストの手順は[開発ガイド](docs/engineering/development.md)をご覧ください。PR を送る前に[貢献ガイド](CONTRIBUTING.md)をご確認ください。

[Issue 一覧](https://github.com/haowenGuo/AILIS/issues) · [不具合の報告](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [機能の提案](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## ライセンス

ソースコードは [MIT ライセンス](LICENSE) です。キャラクター素材と Live2D Cubism については[第三者ライセンス](installer/R12-THIRD-PARTY-NOTICES.txt)をご覧ください。
