'use strict';

// No model call unless --live-case is explicit. One fresh workspace per question.
// Keep the reference answers and scoring step out of this process.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const spec = require('../../evals/gaia-v3/manifest.json');
const projectRoot = path.resolve(__dirname, '../..');
const sha = data => createHash('sha256').update(data).digest('hex');

async function main() {
    const args = process.argv.slice(2);
    const live = args[0] === '--live-case';
    assert(!args.length || (live && args.length === 3),
        'Usage: node scripts/gaia-v3/worker.cjs [--live-case INPUT_DIR NEW_OUTPUT_DIR]');
    for (const k of Object.keys(process.env)) {
        if (/API_?KEY|SECRET|PASSWORD|ACCESS_TOKEN|^AILIS_|^CODEX_(?:APP_TOOLS|MCP_NODE|SESSION|THREAD|TOOL_CALL)/i.test(k))
            delete process.env[k];
    }
    const input = live ? path.resolve(args[1]) : null;
    const task = live ? JSON.parse(fs.readFileSync(path.join(input, 'input.json'), 'utf8'))
        : { question: 'Offline V3 contract check', file: '' };
    assert(typeof task.question === 'string' && task.question.trim());
    assert(!('final_answer' in task) && !('gold' in task));
    if (live) {
        assert.equal(sha(task.question), task.questionHash);
        assert.equal(process.platform + '-' + process.arch, 'win32-x64', 'Original run: Windows x64');
    }
    const dir = live ? path.resolve(args[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-gaia-v3-'));
    if (live) fs.mkdirSync(dir); // never resume or overwrite a previous attempt
    const workspace = path.join(dir, 'workspace'), temp = path.join(dir, 'temp');
    const log = path.join(dir, 'protocol.jsonl');
    fs.mkdirSync(workspace);
    fs.mkdirSync(temp);
    Object.assign(process.env, {
        TEMP: temp, TMP: temp, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1',
        AILIS_MANAGED_SEARXNG: '0', AILIS_CODEX_REASONING_EFFORT: spec.effort,
        AILIS_CODEX_MODEL_BRIDGE_MAX_ATTEMPTS: '1', AILIS_CODEX_PROTOCOL_AUDIT_MODE: 'summary',
        AILIS_CODEX_PROTOCOL_AUDIT_PATH: log
    });
    // The historical worker explicitly selected V3. The offline check tests the shipped default.
    if (live) process.env.AILIS_CODEX_TOOL_CONTRACT = spec.mode;
    const { atomic, hashFile } = require('../memory-rsi/job.cjs');
    const { AILISGateway } = require('../../electron/ailis-gateway.cjs');
    const { AILISTaskInteraction } = require('../../electron/ailis-task-interaction.cjs');
    const { buildAgentDirectToolSpecs } = require('../../electron/agent-loop/runner.cjs');
    const { buildCodexResponsesRequest } = require('../../electron/codex-model-bridge.cjs');
    const { buildPureAgentPayload } = await import('../run-gaia-pure-agent.mjs');
    const filePath = task.file ? path.join(workspace, task.file) : '';
    if (task.file) {
        assert(path.basename(task.file) === task.file && !/[:\\\/]/.test(task.file));
        const from = path.join(input, 'workspace', task.file);
        assert(fs.lstatSync(from).isFile());
        fs.copyFileSync(from, filePath, fs.constants.COPYFILE_EXCL);
        assert.equal(hashFile(filePath), task.attachmentSha);
    }
    const gateway = new AILISGateway({ workspaceRoot: workspace, projectRoot, auditDir: path.join(dir, 'audit'),
        port: 0, mcpServers: [], memorySummaryEnabled: true });
    let ui, timer;
    try {
        gateway.ensureAgentRunner();
        ui = new AILISTaskInteraction({ gateway, rootDir: path.join(dir, 'ui') });
        const llmSettings = {
            provider: 'codex-model-bridge', baseUrl: 'codex://chatgpt-oauth', authMode: 'chatgpt_oauth',
            model: spec.model, reasoningEffort: spec.effort, agentDecisionReasoningEffort: spec.effort,
            temperature: spec.temperature, contextWindowTokens: spec.contextWindowTokens,
            timeoutMs: spec.modelTimeoutMs, codexProtocolAuditMode: 'summary', codexProtocolAuditPath: log
        };
        const payload = buildPureAgentPayload({
            args: { isolatedWorkspace: true, agentRole: 'unified_agent', directToolExecutor: true },
            question: { question: task.question }, filePath, displayName: task.file, workspaceDir: workspace, llmSettings
        });
        payload.memoryPolicy = 'read_only';
        Object.assign(payload.context, {
            permissionProfile: 'workspace-write', computerControlEnabled: false, allowOutsideWorkspace: false,
            allowComputerWideAccess: false, allowSystemMutation: false, enableWebTools: true,
            userInputEnabled: true, memoryPolicy: 'read_only'
        });
        assert.equal(payload.message, task.question);
        assert.equal(payload.attachments.length, task.file ? 1 : 0);
        assert(gateway.appendOnlyMemory && gateway.memorySummary);
        const tools = buildAgentDirectToolSpecs(gateway, { requestContext: live ? payload.context
            : { ...payload.context, cliContractProvider: llmSettings.provider } });
        assert(tools.some(t => t.name === 'exec'));
        if (!live) {
            const body = buildCodexResponsesRequest(llmSettings, { tools, instructions: 'AILIS',
                cacheSessionInstructions: true,
                input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: task.question }] }] });
            assert.equal(body.input[0].type, 'additional_tools');
            assert.equal(sha(JSON.stringify(body.input[0].tools)), spec.toolHeadSha256);
            assert.equal(body.input[1].content[0].text, 'AILIS');
            const { ComputerRuntime } = require('../../electron/ailis-computer-tool.cjs');
            const terminal = new ComputerRuntime({workspaceRoot: workspace});
            try {
                let r = await terminal.execCommand({cmd:'echo AILIS_OFFLINE_READY'}, {approved:true},
                    {workspaceRoot:workspace,workspaceDir:workspace,platformAdapter:terminal.platformAdapter});
                let output = r.details.output || '';
                while (r.details.session_id) {
                    r = await terminal.writeStdin({session_id:r.details.session_id,chars:''}, {approved:true});
                    output += r.details.output || '';
                }
                assert.equal(r.details.exit_code, 0);
                assert.match(output, /AILIS_OFFLINE_READY/);
            } finally { await terminal.shutdown(); }
            console.log('Verified V3 tool prefix, persona slot and local AILIS shell (not a historical replay)');
            return;
        }
        process.chdir(workspace);
        const controller = new AbortController(), start = Date.now();
        timer = setTimeout(() => controller.abort(), spec.timeoutMs);
        payload.abortSignal = controller.signal;
        const { sessionId, runId } = payload;
        ui.active.set(sessionId, { id: runId, sessionId, controller, tools: new Set() });
        ui.record(sessionId, { type: 'run.add', run: { id: runId, kind: 'task', status: 'running', startedAt: start, items: [] } });
        const result = await gateway.runAgent(payload);
        const ms = Date.now() - start;
        assert(!controller.signal.aborted && ms <= spec.timeoutMs);
        assert(result.status === 'completed' && result.ok !== false && result.displayText?.trim());
        atomic(path.join(dir, 'response.json'), { id: task.id, sessionId, runId, ms, status: result.status, executor:'ailis-local',
            displayText: result.displayText, exactAnswerSubmission: result.exactAnswerSubmission ?? result.exact_answer_submission,
            exactAnswer: result.exactAnswer ?? result.exact_answer, taskResult: { exact_answer: result.taskResult?.exact_answer ?? result.task_result?.exact_answer },
            taskRunHandoff: { exactAnswer: result.taskRunHandoff?.exactAnswer ?? result.task_run_handoff?.exact_answer } });
    } finally {
        clearTimeout(timer);
        ui?.dispose();
        await gateway.stop();
    }
}
main().then(() => process.exit(0), error => { console.error(error.message); process.exit(1); });
