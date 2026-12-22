---
id: self_evolution
label: 自我进化 Skill
description: Conversation-driven self-evolution loop for AILIS preference learning, tool bottleneck analysis, capability proposals, and gated self-improvement.
when: 用户要求 AILIS 优化自己、持续学习偏好、修复 Tool/MCP/Skill、拉取新能力、或改进前端/人物渲染体验时。
tools:
  - self_evolution
  - self_debugger
  - capability_manager
  - tool_doctor
triggers:
  - 优化你自己
  - 记住我的偏好
  - 自我进化
  - 自我迭代
  - 修复工具
  - 接入新的 MCP
  - 改进人物渲染
---

# 自我进化 Skill

这个 Skill 让 AILIS 通过对话和任务执行来优化自己，而不是要求用户去控制面板里手动找入口。

## 工作方式

用户明确要求修改 AILIS 界面、功能或 Harness 时，使用程序候选链路：

1. `get_environment` 检查源码工具包；`create_change` 建立候选，传入用户要求的 `taskText` 和简短标题。
2. 用 `read_change_file` / `search_change` 读取真实代码，再用 `patch_change` 修改候选文件。沿用同一个 `changeId` 修正问题。
3. `validate_change` 构建候选，并用 `tests` 指定已编写的相关测试文件。验证进程执行本地代码，受现有工具权限管理。
4. `request_apply` 展示聊天中的预览和应用入口。预览只有界面，没有宿主工具桥接；用户在原生弹窗确认后刷新外围界面，不重启或替换 Agent 内核。
5. Harness 改动必须通过官方固定十题 baseline/candidate 回归才可推广；本地构建成功不是回归通过。没有此证据时明确报告待回归，不能改激活文件绕过门禁。
6. `request_rollback` 请求恢复上一版程序。对话、记忆、密钥和用户文件不随程序回退。

下面是偏好和能力分析流程，不代表已经修改了程序：

1. 用 `self_evolution.analyze` 汇总近期长期偏好、工具健康瓶颈、MCP/Skill/外部能力缺口，生成可审查的提案。
2. 将提案解释成人类容易理解的版本：发现了什么、证据是什么、风险多高、推荐下一步是什么。
3. 如果用户要采纳某个提案，先用 `mark_proposal` 记录审批或拒绝，再用 `apply_proposal` 执行。
4. 偏好类提案只写入长期记忆；程序修改进入上面的独立候选流程；诊断和能力安装可使用 `self_debugger` / `capability_manager`。
5. 应用失败或权限不足时，要保留提案和审计记录，向用户说明当前卡点和可继续的下一步。

## 边界

- 不把用户引导去控制面板打开自我进化中心。
- 不把 proposal JSON 原样回复给用户。
- 不绕过审批应用提案。
- 新增外围代码优先使用 TypeScript；`outer/` 是桌面页面入口，`src/` 兼容现有界面实现。候选中的 `electron/`、`shared/`、`scripts/`、`runtime/` 和依赖声明只是只读参考，不能修改或通过普通文件工具绕过。模型调用、上下文、工具协议和调度仍属于固定内核。
- 不直接裸改自身代码、前端或渲染资源；必须先有提案、证据、验证和回滚路径。
- 不把密钥、完整 transcript 或原始日志暴露给用户；只输出脱敏摘要。
