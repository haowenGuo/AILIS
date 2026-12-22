# 固定十题工具回归集（按需运行）

这组对照用于检查工具改动前后，同一批任务的表现有无下降。它不是合并、发布、部署或运行其他评测的前置条件。以下流程只适用于明确要求运行本套件的情况。

固定清单：[tool-regression-10.json](../runtime/tool-regression-10.json)。

套件 ID：`tb4-tool-regression-10-v1`。选择完成后不按候选表现换题。

## 固定题目

| Task ID | 主要观察能力 | AILIS 选择依据 | Codex 历史成功次数 |
| --- | --- | ---: | ---: |
| mvcc-lsm-compaction | C++ 修复、状态转换、测试反馈 | 有效零分 | 2/5 |
| react-lead-form | TypeScript 补丁、业务契约、测试反馈 | 有效零分 | 4/5 |
| fin-saccr-rwa | 搜索证据、CSV、Excel 计算产物 | 有效零分 | 4/5 |
| biped-contact-dynamics | 科学求解器、轨迹生成与验证 | 有效零分 | 3/5 |
| sound-change-cascade | 规则归纳、反复试验、结构化数据 | 有效零分 | 2/5 |
| risk-scorer-replay | 黑盒 CLI 探测、回放、确定性产物 | 有效零分 | 2/5 |
| batched-eval-parity | Python 修复、批处理语义、差分测试 | 有效零分 | 1/5 |
| freecad-spring-clip | 参数化 CAD、几何产物检查 | 有效零分 | 1/5 |
| hof-topology-interpenetration | 晶体数据、拓扑分析、科学计算 | 有效零分 | 1/5 |
| kv-live-surgery | 长进程、会话、在线服务反馈 | 有效零分 | 1/5 |

每题都有 AILIS reward=0、nativeStatus=completed、无终局异常的结果，以及 Codex reward=1 的原始结果。任务 ID、结果路径、SHA256、Codex trial ID、成功次数、官方镜像 digest 和任务文件哈希均在 JSON 中。

不再把 `freecad-platform-drawing` 和 `photonic-waveguide-routing` 算作当前“AILIS 做错”的选择依据，因为最近一次基线已通过这两题。相关旧成绩仍保留，不覆盖。

Codex 是用于选题的历史 `gpt-6-luna/max` 记录；本套件未来做的是 AILIS 原版/候选的同配置 A/B。历史 Codex 不是每题都稳定通过，也不是每轮新运行的第三个实验组。

## 对照评测的运行方式

1. 读取固定清单，不重新抽题。明确本次比较的工具实现、说明/Schema、反馈封装、截断或进程会话行为差异。
2. 使用官方 Harbor 执行配置（需另备评测环境）：Codex 用内置适配器，AILIS 只保留安装、启动和用量上报接口。调度、环境、超时、重试及评分均由官方 Harbor 管理；不再复用历史自写控制器、离线 Codex 安装替代器或网络兼容层。两组保持各自冻结的产品运行包及内部断线恢复逻辑不变。
3. 对这十题分别运行修改前基线和候选：共 20 个 trial，一题每组一次，隔离环境，总并发上限 5。只修改本次声明的工具内容。
4. 固定 `gpt-6-luna/xhigh`、512,000 窗口及 400,000 / 460,800 / 486,400 阈值；保持提示词、非本次工具改动、恢复机制、任务和评分器一致。采用各题官方 timeout，不另加命令杀进程期限。
5. 保存候选源码差异、包哈希、清单 ID/选择哈希、任务文件哈希、工具 Schema 哈希、原生调用日志和模型实际可见反馈。
6. 按题报告 baseline/candidate 的分数、失败断言、输入/输出/缓存 Token、请求峰值、模型/工具调用和时长，不只报总分或平均耗时。

## 结果处理

- 基线本轮通过而候选失败，明确记为观察到的回退，不能用其他题的收益掩盖。
- 单独列出新的协议错误、状态错配或 infrastructure-invalid。确需补测时保留原记录，并说明重跑原因，不挑最好的一次。
- 十题未全部取得可解释结果时，只报告阶段性结果。评测不自动触发升版或部署。
- 不能只运行候选，再与选题时的历史十个零分对比。必须有同轮新基线，避免把采样差异当成工具收益。
- 这是工具专项改进集，不是整体能力分数，也不覆盖所有已通过任务的回归风险。它不能证明全量一定不回退。

## 验证与当前状态

`node --test tests/terminal-bench-tool-regression.test.mjs` 校验题单、固定配置和证据元数据；它不执行 benchmark，也不替代上述二十个 trial。

当前仅完成固定选题和证据核验，**尚未启动这十题的新一轮 A/B**。原五题工具候选已撤下，基线 runtime 未被候选覆盖。没有因本次选题修改任务、评分器或生产运行时。
