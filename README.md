<div align="center">
  <img width="156" alt="AILIS" src="Resources/Emotes/ailis/wave.png">
  <h1>AILIS · 1.8.0</h1>
  <p><strong>A desktop AI companion for conversations and hands-on work.</strong></p>
  <p><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.0"><strong>Download for desktop</strong></a> · <a href="docs/releases/v1.8.0.md">Release notes</a> · <a href="docs/README.md">Handbook</a></p>
  <p><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></p>
</div>

## From a conversation to a task

Choose a model connection and a workspace in the control panel. Try a read-only request first:

> Compare the two files I selected. Show me what changed and wait before editing either one.

The chat keeps the full answer. With speech enabled, the character can deliver a shorter spoken version. Add a correction during a task or answer a question in the conversation. Verify changes in the actual files before relying on them.

## What's new in 1.8

| Feature | What it does |
| --- | --- |
| R12 Live2D | The desktop companion and chat share one character with 21 motions and 17 expressions. Mouth movement follows playback; idle motion and speaking gestures respond to different events. |
| V3 tool protocol | Compatible Codex connections use stable initial tool declarations. AILIS retains its persona, local execution, file handling and approval checks. |
| Conversation memory | The desktop app appends turns in order and uses summaries and on-demand recall. Ask why you made a decision last time, then check the original conversation for important details. |
| Editable periphery | Keep the TypeScript application layer introduced in 1.7. Open the folder from the tray and back up your changes before editing. |

## Evaluation results

| Benchmark | AILIS | Evaluation scope |
| --- | ---: | --- |
| [GAIA validation](docs/evaluation.md) | **89.09%** | 147 / 165 correct after offline answer review |
| [LoCoMo regular QA](docs/evaluation-locomo-20261218.md) | **85.39%** | 1,315 / 1,540 correct, blind grading |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | 49.35 / 100 | Historical run: mean reward on 98 Docker tasks, including partial credit |
| Terminal-Bench 2.1 | **89.74%** | 70 / 78 tasks passed (7 test failures, 1 timeout) |

We excluded 11 of 89 Terminal-Bench tasks for safety. We retried infrastructure failures and counted the first valid result per task, treating timeouts as failures. Only `video-processing` used a 1,408 MiB Node.js old-space limit. Its container limit stayed at 2 GiB.

GAIA cached **95.38%** of input tokens (71,048,685 / 74,486,498). These are project runs, not official rankings or tests of the 1.8 installers. The earlier GAIA result (94 / 122) covered only a subset and used a different evaluation setup. [Reproduction and limitations](evals/gaia-v3/README.md)

## Install or build

- Windows x64: choose Setup or Portable. Linux x64: AppImage, DEB or tar.gz. macOS: arm64 for Apple Silicon, x64 for Intel.
- Release packages bundle the character, private Python and Whisper Small for local speech recognition. Online models and hosted speech synthesis require a network connection. Provider charges may apply.
- [First run](docs/guide/desktop.md) · [Connections and permissions](docs/guide/configuration.md) · [Development](docs/engineering/development.md) · [Distribution](docs/engineering/distribution.md)

Grant access only to trusted workspaces. Conversations, attachments and tool results may leave your computer when sent to a model. Local transcription does not make the entire application offline.

Source code: [MIT](LICENSE). Character assets, Cubism and third-party components have [separate terms](installer/R12-THIRD-PARTY-NOTICES.txt).
