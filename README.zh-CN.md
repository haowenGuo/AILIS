<div align="center">
  <img width="156" alt="AILIS" src="Resources/Emotes/ailis/wave.png">
  <h1>AILIS · 1.8.0</h1>
  <p><strong>住在桌面上的 AI 伙伴，能听你说话，也能帮你把事情做完。</strong></p>
  <p><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.0"><strong>下载安装包</strong></a> · <a href="docs/releases/v1.8.0.md">版本说明</a> · <a href="docs/README.md">使用手册</a></p>
  <p><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></p>
</div>

## 先聊一句，再交给她一件事

打开控制面板，选择可用的模型连接，设置一个允许 AILIS 操作的工作目录。第一件事可以很简单：

> 读一下我选中的两个文件，列出差异。先别修改，等我确认。

聊天窗保留完整回答。打开语音后，角色可以用适合朗读的短句回应。执行中可以补充要求；如果 AILIS 需要你选择，会在对话里提问。是否已经改动文件，以实际文件和工具回执为准。

## 1.8 带来了什么

| 变化 | 对你的意义 |
| --- | --- |
| R12 Live2D | 桌宠和聊天窗共用银发女仆角色，内置 21 段动作和 17 个表情。口型跟随实际音频，待机和说话有不同状态。 |
| V3 工具协议 | 兼容的 Codex 模型连接使用稳定的工具声明前缀。AILIS 保留独立人设，命令执行、文件写入和授权仍由本地运行时处理。 |
| 记忆 | 桌面默认按顺序追加会话，结合摘要与主动查询。可以追问“上次我们为什么改了这个决定？”重要细节仍需核对原话。 |
| 可编辑外围 | 保留 v1.7 的独立 TypeScript 应用层。通过托盘打开目录，先备份，再修改自己的界面或服务。 |

## 评测结果

| 测试 | AILIS | 评测口径 |
| --- | ---: | --- |
| [GAIA 验证集](docs/evaluation.zh-CN.md) | **89.09%** | 正文离线复核后答对 147 / 165 题 |
| [LoCoMo 常规问答](docs/evaluation-locomo-20261218.zh-CN.md) | **85.39%** | 独立盲评，答对 1,315 / 1,540 题 |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | 49.35 / 100 | 历史成绩：98 道 Docker 任务的平均奖励，含部分得分 |
| Terminal-Bench 2.1 | **89.74%** | 78 题中 70 题通过，7 题未通过测试，1 题超时 |

Terminal-Bench 2.1 共 89 题，本次出于安全考虑排除 11 题。因基础设施故障中断的题目予以补测，每题取首次有效结果，超时计为未通过。仅 `video-processing` 的 Node.js 老生代内存上限调整为 1,408 MiB，容器内存上限仍为 2 GiB。

GAIA 的输入缓存命中率为 **95.38%**（71,048,685 / 74,486,498 输入 token）。这是历史 V3 运行记录，不是新版安装包实测或官方排行榜成绩。旧版的 94 / 122 题集范围与评测条件不同，不能直接对比。[查看统计方法与复算方法](evals/gaia-v3/README.md)

## 安装与开发

- Windows x64：常用选 Setup，便携版选 Portable。Linux x64：AppImage、DEB 或 tar.gz。macOS：M 系列选 arm64，Intel 选 x64。
- 正式包包含角色、私有 Python 和 Whisper Small，本地语音识别无需自行配置 Python。在线模型和远程合成仍需联网，模型服务可能收费。
- [首次使用](docs/guide/desktop.md) · [连接与权限](docs/guide/configuration.md) · [从源码运行](docs/engineering/development.md) · [更新与校验](docs/engineering/distribution.md)

仅授权可信工作目录。发给模型的对话、附件与工具结果可能离开本机。本地语音识别不代表整个应用离线运行。

源码使用 [MIT 许可证](LICENSE)。角色、Cubism 和第三方组件分别遵循[资源声明](installer/R12-THIRD-PARTY-NOTICES.txt)和各自的许可证。
