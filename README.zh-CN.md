<p align="center"><sub><a href="README.md">English</a> · <strong>中文</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · 开源桌面 AI 伙伴">
</p>

<h3 align="center">开源桌面 AI 助手</h3>

<p align="center">支持语音对话、长期记忆、文件处理和工具调用，可接入自选模型。</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#快速开始">快速开始</a> · <a href="docs/README.md">使用手册</a> · <a href="#agent-评测结果">评测</a> · <a href="#参与贡献">参与贡献</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-zh-CN-still.webp">
    <img src="docs/assets/home/chat-zh-CN.webp" width="660" alt="AILIS 对比两版排期，找出演示从 5 月 14 日改到 16 日，并回答当时改期的原因。">
  </picture>
  <br><em>AILIS 1.8 聊天窗口 · 示例对话</em>
</p>

## 快速开始

1. 下载并安装对应系统的[桌面版](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)，无需单独安装 Node.js 或 Python。
2. 从系统托盘打开控制面板，登录 AILIS Cloud 或[配置自己的模型和工作目录](docs/guide/configuration.md)。
3. 双击桌面上的 Live2D 角色，打开聊天窗口。

使用在线模型或远程语音合成需要联网，服务商可能收费。对话、附件和工具结果可能发送给模型服务商。[首次使用](docs/guide/desktop.md) · [安装包校验](docs/engineering/distribution.md) · [版本说明](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>示例：对比两版排期</strong></summary>

在同一个聊天窗里依次发送：

```text
初稿：5 月 14 日演示，5 月 30 日上线。
修订稿：5 月 16 日演示，5 月 30 日上线。
改期是为了多留两天测试键盘操作。
两版排期里，哪个日期变了？
```

```text
为什么要改期？帮我写两句话通知团队，先别发送。
```

手边有两版文档？也可以直接附上文件，这样问：

> 帮我对比两版排期。只列出日期有变化的地方，贴出对应原文，保留两个文件的原样。

</details>

## 主要功能

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="AILIS 挥手、歪头思考、打哈欠。">
  </picture>
  <br><sub>三段内置 Live2D 动作节选，背景为演示设计。</sub>
</p>

**语音与角色**：支持本地语音识别。开启语音合成后，Live2D 角色的口型会随语音变化，完整回答保留在聊天窗口。[语音与动画](docs/design/media.md)

**长期记忆**：AILIS 会为长对话生成摘要，也可以检索历史消息，查看当时的原文。[记忆机制](docs/design/data.md)

**工具调用**：在聊天窗口里补充要求或处理授权请求，在 Agent Lab 中查看每一步的工具调用。权限由本地运行时检查。[Agent 运行机制](docs/design/agent-runtime.md)

## Agent 评测结果

以下是项目组在不同任务上的实验结果，不是官方排名，也不代表每次桌面操作的成功率。

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA 自动匹配 126 题（76.36%），Codex 离线复核后另确认 21 题（斜纹部分）。<br>\* Terminal-Bench 选取 89 题中的 78 题。Agents’ Last Exam 展示平均奖励，不是通过率。

<details>
<summary><strong>查看完整成绩、评分方式和实验报告</strong></summary>

| 评测 | 结果 | 统计口径 |
| --- | ---: | --- |
| [GAIA 验证集](docs/evaluation.zh-CN.md) | **89.09%** | 165 题中自动匹配 126 题，Codex 离线复核已保存的答复后共计 147 题正确 |
| [LoCoMo 常规问答](docs/evaluation-locomo-20261218.zh-CN.md) | **85.39%** | 盲评答对 1,315 / 1,540 题 |
| Terminal-Bench 2.1 子集 | **89.74%** | 78 题中 70 题通过，7 题未通过测试，1 题超时 |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49.35/100** | 98 道 Docker 任务的平均奖励，含部分得分 |

Terminal-Bench 2.1 共 89 题，出于安全考虑排除 11 题。基础设施故障中断的任务予以补测，每题取首次有效结果，超时计为失败。仅 `video-processing` 的 Node.js 老生代内存上限调为 1,408 MiB，容器内存上限仍为 2 GiB。

GAIA 输入 token 缓存占比为 **95.38%**（71,048,685 / 74,486,498）。早期的 94 / 122 覆盖较小的子集，评测条件也有差异。[复算 GAIA 成绩](evals/gaia-v3/README.md)

</details>

## 参与贡献

在本地运行和测试 AILIS，请参阅[开发指南](docs/engineering/development.md)。提交 PR 前，请阅读[贡献指南](CONTRIBUTING.md)。

[查看 Issues](https://github.com/haowenGuo/AILIS/issues) · [报告问题](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [功能建议](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## 许可证

AILIS 源代码采用 [MIT 许可证](LICENSE)。角色资源和 Live2D Cubism 的授权说明见[第三方声明](installer/R12-THIRD-PARTY-NOTICES.txt)。
