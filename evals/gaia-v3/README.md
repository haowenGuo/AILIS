# GAIA 165 · V3 FINAL 复现

基准是 `gaia165-v3-final-20261221` 的运行目录，而不是当时的 Git HEAD。原评测在 Windows x64 上显式选择 `codex-v3`。现在同一协议默认启用，显式选择旧协议仍有效。模型协议和工具调度由 AILIS 处理。原任务在启动时校验旧版命令服务器；当前桌面和 worker 由 AILIS 自行启动系统 Shell，不能把历史成绩当作新执行器的实测分数。评测使用统一 Agent、每题新工作区、只读记忆、摘要服务、直接工具执行；不是跨题共享记忆的实验。

## 1. 从干净检出验证程序

以下为 Windows x64 复算步骤。在仓库根目录运行，使用 Node 22.17.1、pnpm 10.33.0。不要设置指向旧主仓的 NODE_PATH。以下命令不发起模型请求。首次安装需要项目依赖和 Electron，命令运行不再下载或查找外部 CLI。

```powershell
pnpm install --frozen-lockfile
pnpm build:outer-host
node scripts/gaia-v3/worker.cjs
node --test tests/codex-cli-contract.test.cjs tests/codex-functions-contract.test.cjs tests/ailis-memory-summary.test.mjs tests/ailis-unified-agent.test.mjs tests/ailis-exec-runtime.test.mjs
```

如果采用禁用安装脚本的离线安装（`pnpm install --offline --frozen-lockfile --ignore-scripts`），需另运行 `node node_modules/electron/install.js`，然后继续构建。离线必须已缓存对应发行包。不要复制旧仓库的 node_modules。构建生成 electron/outer-host 下的九个模块，源文件在 runtime/outer-host。

- `manifest.json` 的 frozenRawSha256 按原始字节固定全部 632 个文件，包括原目录内被一并复制的其他实验、发布和部署脚本。这是历史清单，不代表每个文件都曾被模型请求加载。
- manifest.json 保留最初 364 个文件的指纹。v1.8 的 [差异清单](desktop-v1.8.json) 单列新版桌面入口、发布构建、命令兼容和非公开运维文件等变动。字符串为新版哈希，null 表示未引入。验证时逐一核对，绝不把发行版当成原始快照。历史得分仅来自完整运行档案。
- 无参数 worker 在独立临时目录构造探测请求，检查网关、append-only、摘要、EXEC 和首段工具声明哈希。不会向模型发送，不能证明回答质量。

## 2. 对已完成的 165 题做离线复算

仅核查旧任务对命令工具的使用，运行 `node scripts/gaia-v3/audit-exec.mjs "JOB_DIR"`。此命令检查 632 个冻结文件和 165 个验收结果的摘要，按各题已验收尝试的 audit.jsonl 统计工具调用（审计日志本身不在结果摘要内）。2026-12-21 这批任务中，44 题有调用，121 题无调用；594 次调用中 567 次工具完成、27 次参数无效。工具完成不等于命令退出码为零或答题正确。

下面的 `verify.mjs` 另要求检出目录匹配历史版本清单，不能在已替换命令执行器的工作树中通过；请在原始匹配版本运行。不要用当前源码覆盖历史指纹。

原始数据、模型应答、账号信息和附件均不进 Git。需要原运行档案；传入绝对路径，不依赖历史机器的盘符。第一项参数是含 runtime、cases 的目录；第二项为历史匿名输入列表 questions.json；第三项为含 score.per_task 的原 validation 参考文件。

```powershell
node scripts/gaia-v3/verify.mjs "JOB_DIR"
node scripts/gaia-v3/verify.mjs "JOB_DIR" "QUESTIONS_JSON" "REFERENCES_JSON"
```

只传 JOB_DIR 时增加核对 632 个文件的原始 SHA-256。三个参数时验证题单、参考文件、唯一已验收尝试、会话、附件、结果和请求日志，再使用仓库的 gaia-answer-adapter.mjs 重算自动分与用量。结果文件总摘要按题序固定。缺失数据、重复结果或不一致均报错退出。不会运行档案内的程序。

原始运行：165 个有效会话，38 题带附件；自动匹配 126 题（76.36%），另有 39 题标记为需复核。输入 74,486,498，缓存 71,048,685（95.38%），输出 333,390。

### 正文复核：147 / 165（89.09%）

[复核记录](answer-review.json)与 manifest.json 的 job、resultsSha256 对应。Codex 对照参考答案检查了 39 份保存的可见答复，未修改原始记录。以上验证脚本只复算原始自动评分，不能代替正文判断。

按原题单从 0 编号。三个分组中的索引互不重复，合起来应与原始 39 个复核标记完全一致。将自动命中的 126 题加上 `match` 中的 19 题、`equivalent` 中的 2 题，得到 147 题；`miss` 中的 18 题仍计入分母。详见[判分依据与分级结果](../../docs/evaluation.zh-CN.md)。

## 3. 可选：授权后单题实跑

`node scripts/gaia-v3/worker.cjs --live-case INPUT_DIR NEW_OUTPUT_DIR` 会使用当前用户的 Codex 登录与模型配额，并可能在题目工作区执行命令。仅对受信任、已获授权的输入使用。INPUT_DIR 只需 input.json 和 workspace/ 内的原附件，不要放答案；输出目录必须不存在。请在隔离环境中运行。输入含 id、index、question、questionHash（UTF-8 SHA-256）、file，若有附件还需 attachmentSha。

单题实跑使用原模型、推理等级、温度、超时、工作区限制和只读策略。落盘 response.json 与日志供独立审计，不写回原档案、不自动判为有效、不提交排行榜。它不是原控制器的并发调度或重试系统。重新调用模型不保证得到历史答案、耗时或缓存率。
