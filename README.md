<p align="center"><sub><strong>English</strong> · <a href="README.zh-CN.md">中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · Open-source desktop AI companion">
</p>

<h3 align="center">Open-source AI assistant for your desktop</h3>

<p align="center">Talk to AILIS, work with local files and pick up past conversations using the model of your choice.</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#quick-start">Quick start</a> · <a href="docs/README.md">Guide</a> · <a href="#how-does-the-agent-perform">Results</a> · <a href="#contributing">Contribute</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-en-still.webp">
    <img src="docs/assets/home/chat-en.webp" width="660" alt="AILIS compares two schedules and recalls why the demo moved from May 14 to May 16.">
  </picture>
  <br><em>AILIS 1.8 · Sample conversation in the desktop app</em>
</p>

## Quick start

1. Install the [desktop app](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2) for your platform. No separate Node.js or Python installation is required.
2. Open the control panel from the system tray. Sign in to AILIS Cloud or [configure your own model and workspace](docs/guide/configuration.md).
3. Double-click the Live2D character to open chat.

Online models and hosted speech need a connection and may incur charges. Your provider may receive messages, attachments and tool results. [First run](docs/guide/desktop.md) · [Verify a download](docs/engineering/distribution.md) · [Release notes](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>Example: compare two versions of a schedule</strong></summary>

Send these two messages in order in the same chat.

```text
Draft: demo May 14, launch May 30.
Revision: demo May 16, launch May 30.
We need two more days for keyboard testing.
Which date changed?
```

```text
Why did we move it? Draft a two-line update for the team.
Do not send it.
```

If you have two documents, attach them instead and try this:

> Compare the dates in these two drafts. Quote the lines that changed and leave both files untouched.

</details>

## Features

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="AILIS waves, pauses to think, then yawns.">
  </picture>
  <br><sub>Three clips from the built-in Live2D motions. The backdrops are for this demo.</sub>
</p>

**Voice and Live2D.** Speech recognition runs locally. With speech synthesis enabled, the character lip-syncs to spoken replies while the full text stays in chat. [Voice and animation](docs/design/media.md)

**Memory.** AILIS summarizes long conversations and can retrieve earlier messages to check a decision or find the original wording. [Memory architecture](docs/design/data.md)

**Tool use.** Add instructions and review permission requests in chat. Inspect individual tool calls in Agent Lab. The local runtime enforces permissions. [Agent runtime](docs/design/agent-runtime.md)

## How does the agent perform?

These are separate project experiments, not official rankings or release tests.

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA: 126 automatic matches (76.36%) plus 21 answers accepted in offline Codex review (striped).<br>\* Terminal-Bench covers 78 of 89 tasks. Agents’ Last Exam shows mean reward, not a pass rate.

<details>
<summary><strong>Show results, grading notes and source reports</strong></summary>

| Evaluation | Result | What counted |
| --- | ---: | --- |
| [GAIA validation](docs/evaluation.md) | **89.09%** | 147 of 165 after Codex reviewed saved answers offline. Automatic matching found 126. |
| [LoCoMo regular QA](docs/evaluation-locomo-20261218.md) | **85.39%** | 1,315 of 1,540 conversation questions, graded blind. |
| Terminal-Bench 2.1 subset | **89.74%** | 70 of 78 passed, 7 failed tests, 1 timed out. |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49.35/100** | Mean reward across 98 Docker tasks, including partial credit. |

We excluded 11 of 89 Terminal-Bench tasks for safety, retried infrastructure failures and counted the first valid result per task. Timeouts count as failures. Only `video-processing` used a 1,408 MiB Node.js old-space limit. Its container limit stayed at 2 GiB.

GAIA cached **95.38%** of input tokens (71,048,685 / 74,486,498). The earlier 94 / 122 run used a smaller subset and a different setup. [Reproduce the GAIA results](evals/gaia-v3/README.md)

</details>

## Contributing

See the [contributing guide](CONTRIBUTING.md) for pull request requirements and the [development guide](docs/engineering/development.md) to build AILIS locally.

[Open issues](https://github.com/haowenGuo/AILIS/issues) · [Report a bug](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [Request a feature](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## License

AILIS source code is available under the [MIT License](LICENSE). See the [third-party notices](installer/R12-THIRD-PARTY-NOTICES.txt) for the character assets and Live2D Cubism.
