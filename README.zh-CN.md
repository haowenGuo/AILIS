<div align="center">
  <img width="220" alt="AILIS 向你挥手" src="Resources/Emotes/ailis/wave.png">
  <h1>AILIS</h1>
  <p><strong>能看、能听、能记住，也能真正把事情做完的开源桌面 AI 伙伴。</strong></p>
  <p>
    <img alt="Version" src="https://img.shields.io/badge/version-1.4.9-2563eb?style=flat-square">
    <img alt="Desktop" src="https://img.shields.io/badge/desktop-Electron-0f172a?style=flat-square">
    <img alt="License" src="https://img.shields.io/badge/license-MIT-059669?style=flat-square">
  </p>
  <p>
    <a href="https://150.109.13.189/Test/"><strong>在线体验</strong></a> ·
    <a href="https://github.com/haowenGuo/AILIS/releases"><strong>下载桌面版</strong></a> ·
    <a href="docs/guide/desktop.md">快速开始</a> ·
    <a href="docs/README.md">文档</a>
  </p>
  <p>
    <a href="README.md">English</a> ·
    <a href="README.zh-CN.md">简体中文</a> ·
    <a href="README.ja.md">日本語</a> ·
    <a href="README.ko.md">한국어</a> ·
    <a href="README.fr.md">Français</a> ·
    <a href="README.de.md">Deutsch</a>
  </p>
</div>

## 不只是聊天窗口

AILIS 希望成为真正生活在桌面上的个人 AI。她有可见的 3D 角色、声音、表情和长期记忆，也有能够搜索资料、阅读文件、编写代码、整理内容和操作电脑的 Agent Runtime。

你可以像和伙伴说话一样自然地表达需求。需要做事时，AILIS 会理解屏幕与文件上下文，选择工具执行任务，并在下一次见面时记得真正重要的偏好。

## 核心体验

<table>
  <tr>
    <td width="33%" valign="top"><h3>有形象</h3>内置 R12 Live2D 角色支持分区点击互动，口播时同步表情、动作和口型，让 AI 不再只是空白输入框。</td>
    <td width="33%" valign="top"><h3>能交流</h3>支持语音输入与自然语音输出，也保留安静、快速的文字交互。</td>
    <td width="33%" valign="top"><h3>懂现场</h3>在获得许可后理解屏幕、窗口、区域截图和本地文件，不必让你反复解释上下文。</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><h3>会做事</h3>搜索、代码、文件、网页、邮件与电脑操作统一进入可审计的工具执行链。</td>
    <td width="33%" valign="top"><h3>记得你</h3>长期记忆保存偏好、项目背景和关系状态，让后续协作更自然、更准确。</td>
    <td width="33%" valign="top"><h3>可控制</h3>重要工具动作进入审批与记录流程，用户始终知道系统准备做什么、已经做了什么。</td>
  </tr>
</table>

## AILIS 如何工作

| 1. 说出需求 | 2. 理解现场 | 3. 调用工具 | 4. 记住重点 |
| :---: | :---: | :---: | :---: |
| 用自然语言描述目标 | 读取获准的屏幕与文件 | 搜索、代码、文件与电脑操作 | 保存有价值的偏好与项目背景 |

## 评测成绩

端到端 Agent 评测 · **更新于 2026-10-16** · 成绩单位 %。浅色突出 AILIS，每项成绩标注模型与推理档位。

![AILIS 与 Codex 评测矩阵：Terminal-Bench、ALE 98 题同模型对照、GAIA](docs/assets/benchmarks/ailis-evaluation-20261016.zh.svg)

**[1] Terminal-Bench：**65 / 87 有效题；Codex 为 89 题、每题 5 次均值。**[2] GAIA：**相同 122 道已完成题的答案复核，AILIS Max / 3000s 对照 Codex Medium / 600s。两项保留 9 月评测的原有预算。

**[3] ALE：**98 道同题对照，双方均为 **GPT-6 Luna / xhigh**，每题 9,000 秒。含部分分的平均得分：**AILIS 49.35% · Codex 48.53%**。这是本地单轮结果，不是官方 900 秒排行榜成绩。[逐题分数、Token、缓存率、时延与版本信息](docs/evaluation-ale-20261012.md)。

<details>
<summary>展开文本表格：成绩、样本量与缺失数据</summary>

| 能力 / 评测集 | AILIS | Codex | Codex<br>Luna Medium | Codex<br>GPT-5.5 Medium |
| :--- | ---: | ---: | ---: | ---: |
| **Coding · 编码** | | | | |
| **终端编码与环境任务**<br>Terminal-Bench 2.1 [1] | 74.71<br><sub>GPT-5.6 Luna · Max · 65 / 87</sub> | **75.73**<br><sub>GPT-5.6 Luna · Max<br>89 题 · 5 次均值 · ± 1.32 SE</sub> | — | — |
| **Agent · 通用任务** | | | | |
| **专业领域任务执行**<br>Agents' Last Exam [3] | **49.35**<br><sub>GPT-6 Luna · xhigh<br>98 题 · 平均得分</sub> | 48.53<br><sub>GPT-6 Luna · xhigh<br>98 题 · 平均得分</sub> | — | — |
| **通用任务执行**<br>GAIA · Overall [2] | 77.05<br><sub>GPT-5.6 Luna · Max · 94 / 122</sub> | — | 67.21<br><sub>82 / 122</sub> | **79.51**<br><sub>97 / 122</sub> |

成绩单位为 %；粗体仅表示本行最高观测值，不代表等条件排名。— 表示无对应证据，不是失败或 0 分。

</details>

### 记忆与拟人陪伴

![AILIS 历史记忆与陪伴评测：LongMemEval-S 问答准确率 71.60%，LoCoMo token-F1 24.69，Humanlike 78.46 / 100](docs/assets/benchmarks/ailis-memory-companion-20260907.zh.svg)

LongMemEval-S、LoCoMo 来自 **8 月 5 日记忆基线记录**；Humanlike 来自 **7 月 20 日内部长程评测汇总**。这些是独立的历史评测，不是上表 Luna Max 任务执行成绩，也不是当前统一 Agent 的重评测。LoCoMo 是 token-F1，不是题目通过率；Humanlike 是内部量表评分，不是外部榜单排名。

<details>
<summary>展开文本表格：记忆、有状态工具与陪伴体验</summary>

| 能力 | 评测集 | AILIS 历史成绩 | 指标 / 覆盖范围 |
| :--- | :--- | ---: | :--- |
| 长期记忆问答 | **LongMemEval-S** | **71.60%** | 问答准确率 · 358 / 500 |
| 对话记忆 | **LoCoMo** | **24.69** | token-F1，0–100 标度 · 1,986 题 |
| 拟人陪伴 | **Humanlike · 长程 Agent 评测** | **78.46 / 100** | 171 个已评分检查点 · 通过率 61.4% · 硬失败 16 个 |
| 有状态工具调用 | ToolSandbox | 71.51% | 冻结 holdout 均值 |
| 个性化记忆 | PersonaMem Balanced-140 | 65.71% | 92 / 140 |

Humanlike 检查点来自 30 天陪伴场景，不代表真实用户连续使用 30 天的实验。召回率、时延、体验分项及历史来源见[完整评测页](docs/evaluation.zh-CN.md#记忆与陪伴体验--历史基线)。这三项暂无同口径的 Codex 对照成绩。

</details>

<p align="center">
  <a href="docs/evaluation.zh-CN.md"><strong>完整成绩、效率、历史对照与评测口径 →</strong></a>
</p>

## 现在可以做什么

- [x] 在 Windows 桌面常驻运行 R12 Live2D 角色、聊天窗口与控制面板
- [x] 使用文字、语音、表情和动作进行实时互动
- [x] 在许可范围内读取屏幕、窗口、文件与代码上下文
- [x] 调用搜索、网页、代码、文件、邮件和电脑操作工具
- [x] 保存长期记忆、用户偏好、项目上下文和关系状态
- [x] 对有影响的工具动作进行审批、记录与恢复
- [ ] 进一步提升长程任务的稳定性、缓存效率和错误恢复
- [ ] 让实时语音、跨设备体验和插件生态更加完整

## 快速开始

### v1.4.9 更新

GPT-6 Luna 使用 272k 上下文窗口、244.8k 压缩点；未识别模型在无明确配置时使用 256k 兜底。提示词、工具和压缩算法保持不变。Windows、Linux 与两种 Mac 架构继续提供完整离线语音识别和唤醒词支持。[版本说明](docs/releases/v1.4.9.md)与 [v1.4.9 下载](https://github.com/haowenGuo/AILIS/releases/tag/v1.4.9)提供发布信息，v1.4.8 保留供回退。

### 直接使用

从 [Releases](https://github.com/haowenGuo/AILIS/releases) 下载桌面版，或先打开 [Web 体验](https://150.109.13.189/Test/) 认识 AILIS。

### 本地开发

```bash
pnpm install
pnpm desktop:dev
```

桌面构建、语音、验证、可选后端和打包说明统一放在 [快速开始文档](docs/guide/desktop.md)。

## 项目方向

AILIS 的目标不是做一个只会扮演角色的聊天应用，也不是把终端包上一层头像。我们希望把两种体验真正合在一起：

1. **有存在感的数字伙伴**：自然对话、声音、表情、关系与长期记忆。
2. **可靠的个人 Agent**：理解上下文，调用通用工具，完成长程任务。
3. **可理解、可控制的执行系统**：工具动作可审批，过程可追踪，失败可以恢复。

## 继续了解

<p align="center">
  <a href="docs/guide/desktop.md"><strong>安装与配置</strong></a> ·
  <a href="docs/README.md"><strong>中文文档中心</strong></a> ·
  <a href="docs/evaluation.zh-CN.md"><strong>完整评测成绩</strong></a>
</p>

## 参与项目

如果 AILIS 对你有帮助，可以 Star 仓库关注后续进展。欢迎通过 [Issues](https://github.com/haowenGuo/AILIS/issues) 提交 Bug、真实工作流和功能建议，代码贡献说明见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 隐私与控制

AILIS 面向个人桌面使用。视觉上下文需要用户许可；会影响文件、应用、账号或外部服务的动作进入审批流程；本地记忆与运行状态默认保存在用户机器上。发送给模型服务的内容以完成当前请求所需的上下文为限。

## License

AILIS 源代码采用 [MIT License](LICENSE) 开源。部分第三方模型、动作、语音和角色资源可能使用各自的许可协议。
