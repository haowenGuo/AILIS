# 对话中的用户询问工具

实现日期：2026-11-12。2026-11-13 整理为独立源码提交；未打包或部署，未通过能力升版门禁。

## 用户体验

模型缺少信息时，可以在当前对话里展示问题。用户选择选项或填写自己的回答，点击“确认回答”后，原任务继续执行。不会另开任务，也不会将答案伪装成新的用户消息。

- 没有默认自动提交的选项，每题都必须有回答。
- “取消询问”返回工具错误，由模型看到取消结果；“停止任务”则中断当前任务。
- 等待期间不轮询模型，不消耗新的模型请求；普通工具超时不用于等待人类回答。
- 界面更新保留选项、输入与焦点；提交失败保留草稿，可以重试。
- 刷新聊天页面可以重新展示宿主中的待回答问题。整个宿主重启则沿用既有中断恢复流程，不自动重跑任务或工具。

## 模型契约

工具名：`request_user_input`，直接暴露给模型，不放进 `exec`。

对照来源：[Codex 固定提交中的 schema](https://github.com/openai/codex/blob/c0cc9fc820f62e4dbdde68214dd6d792d6c8a7ee/codex-rs/core/src/tools/handlers/request_user_input_spec.rs)。使用 `strict: false`，不新增 `output_schema`，保留原字段和字段说明。

```json
{
  "questions": [{
    "id": "output_format",
    "header": "输出格式",
    "question": "报告需要哪种格式？",
    "options": [
      {"label": "Markdown (Recommended)", "description": "便于后续修改与分享。"},
      {"label": "PDF", "description": "保持固定的打印排版。"}
    ]
  }]
}
```

返回值使用原模型工具调用的 `call_id`：

```json
{"answers":{"output_format":{"answers":["Markdown (Recommended)"]}}}
```

问题数、选项数和标签长度沿用 Codex 的文字指引，不擅自增加 JSON Schema 的 `maxItems` / `maxLength`。执行侧拒绝空选项、重复或空问题 ID；界面自动提供自由回答，不要求模型生成“其他”选项。

唯一明确的可用性差异：AILIS 没有对应的 Plan 模式门禁，因此描述末句为 `This tool is only available in interactive desktop conversations.`。当前仅桌面交互任务暴露它，主动陪伴及无人工交互的评测入口不直接暴露。此版本不实现 `request_user_input_async`。

## 实现链路

1. `electron/ailis-request-user-input.cjs` 保存模型 schema 和问答校验。
2. `ailis-tool-specs.cjs` / `ailis-tool-runtime.cjs` 注册工具；`agent-loop/runner.cjs` 按交互场景直接暴露，排除嵌套 `exec`。
3. `ailis-gateway.cjs` 将调用交给 `ailis-task-interaction.cjs`，保持原调用等待。询问不经过执行权限确认，也不能改变执行权限。
4. 宿主将问题持久化，再通知 `src/task-interaction-view.js`。问题记录与普通工具状态记录使用不同 item ID，互不覆盖。
5. `ailis:task-answer-user-input` IPC 回传答案；宿主校验所属会话、任务和问题，先落盘，再完成等待中的 Promise。
6. `ailis-agent-object-model.cjs` 保留原生调用 ID，将答案 JSON 作为工具输出加入同一 Session。Chat Completions 和 Responses 均不添加状态说明包装。

IPC 的 `sessionId` / `runId` / `itemId` 属于宿主管理字段，不加入给模型看的输入 schema。同一回答重试是幂等的；过期或不同的二次回答会被拒绝。

答案写入磁盘失败不会报告成功，也不会让模型带着未保存的答案继续执行。任务停止、外部中断、宿主退出会解除等待；恢复孤立问题时标记中断，不猜测答案。

## 验证与边界

- `tests/ailis-request-user-input.test.mjs`：10 项通过。
- 包含真实 AILIS Gateway、Runner、HTTP 传输的两次模型请求集成测试，分别覆盖 Chat Completions 和 Responses；模型端为本地模拟服务，不是线上推理。
- 覆盖直接工具暴露、排除嵌套调用、原始 call ID、精确答案 JSON、无额外推理、等待超时豁免、取消、停止、重复提交、磁盘写入失败和重启恢复。
- `tests/request-user-input-browser-smoke.cjs`：真实 `chat.html` 和浏览器渲染，宿主桥接为模拟；1280/420 像素宽度通过选择、自由回答、刷新更新保留焦点、失败重试和取消检查。
- 相关六组 Node 测试：187 项，185 通过，2 项现有断言失败。失败分别为可视化提示词标记，以及旧测试仍期待 `tool_search` 出现在嵌套工具集合中。内存中撤去本次 Runner 增量后，这两项仍失败；本次不修改这两项既有行为或断言。
- 截图和本次日志位于 `tmp/request-user-input-smoke/` 及 `tmp/request-user-input-*.log`，不含用户凭据。

### 2026-11-13 复测

- 询问、任务交互、工具契约、模型输入组装和 provider 五组测试：118/118 通过。
- 浏览器 smoke 再次通过，覆盖桌面与窄窗口。
- 新增 `tests/request-user-input-native-smoke.cjs`：真实 Electron 沙箱 preload、IPC、聊天界面、Gateway 和 Runner；使用独立临时目录，不读取用户的设置或聊天记录。
- 本地 HTTP 模型验证两次调用、原始 tool call ID 和完整答案 JSON；刷新窗口后仍回答同一待处理问题，任务完成后界面恢复空闲。
- `--online` 真实连接 AILIS 服务验证通过：模型生成问题，选择 PDF 后继续原任务，最终回复“你刚选择了 **PDF** 格式的报告”。此测试只开放询问工具，不执行命令或生成任务文件。
- 原生本地结果：`tmp/request-user-input-native-nWqH4T/summary.json`；线上结果：`tmp/request-user-input-native-WGZKyG/summary.json`。线上旧版结果中的 `modelCalls: null` 表示该版本测试脚本未统计模型次数，不代表没有模型调用；测试脚本现已按 Gateway 事件统计。

未运行[可选的固定十题对照](tool-regression-10.md)，未发布安装包或部署线上。上述功能测试不代表实际任务得分。

### 2026-11-13 提交前隔离验证

本次提交仅包含询问工具、宿主等待/回答、桌面 IPC、问答界面与三份测试，不捎带共用文件中的上下文预算、视觉、语音、产物预览或后端改动。运行中的工作区文件没有回退或覆盖。

- 从 Git 暂存区导出源码到独立目录，复用已安装的 `node_modules`；不读取其他未提交源码。这是源码隔离验证，不是全新安装依赖的验收。
- 暂存版本的询问、任务交互、工具契约、模型输入和 provider 测试：110/110 通过。
- 同一组测试在完整本地工作树中：118/118 通过；数量差异来自未纳入此次提交的其他功能测试。
- 暂存版本的浏览器 smoke 通过，含 1280/420 像素窗口、自由回答、刷新保留焦点、提交失败重试和取消。
- 暂存版本的 Electron smoke 通过，使用真实沙箱 preload、IPC、Gateway 与 Runner，以及本地 HTTP 模型服务。两次模型请求，窗口刷新后继续同一任务，原始 call ID 与答案 JSON 校验通过。本次没有额外调用线上模型。
- 本地验证目录：`tmp/commit-audit-20261113/index-snapshot/`；日志、截图、临时用户目录不提交。

复测命令：

```powershell
node --test tests/ailis-request-user-input.test.mjs tests/ailis-task-interaction.test.mjs tests/ailis-tool-contracts.test.mjs tests/ailis-model-input-builder.test.mjs tests/desktop-llm-provider.test.mjs
# 浏览器 smoke 需要本机可用的 Playwright；可用 PLAYWRIGHT_MODULE 指定模块路径。
node tests/request-user-input-browser-smoke.cjs
# 默认只访问本地模拟模型，不使用用户设置或历史。
.\node_modules\electron\dist\electron.exe tests/request-user-input-native-smoke.cjs
```
