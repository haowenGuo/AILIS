'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AILISGateway } = require('../electron/ailis-gateway.cjs');
const { AILISTaskInteraction } = require('../electron/ailis-task-interaction.cjs');
const { buildAgentDirectToolSpecs } = require('../electron/agent-loop/runner.cjs');
const { buildCodexResponsesRequest } = require('../electron/codex-model-bridge.cjs');
const { localToolCalls } = require('../electron/codex-functions-contract.cjs');
const { getCodeModeProfile } = require('../electron/codex-code-mode-protocol.cjs');
const { AgentControl } = require('../electron/ailis-agent-control.cjs');
const { resourceCall } = require('../electron/codex-cli-runtime.cjs');
const before = process.env.AILIS_CODEX_TOOL_CONTRACT;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-contract-'));
const gateway = new AILISGateway({ workspaceRoot: root, auditDir: path.join(root, 'audit'),
    projectRoot: path.resolve(__dirname, '..'), port: 0, disableBuiltinAilisResearchMcp: true });
const runner = gateway.ensureAgentRunner();
const ui = new AILISTaskInteraction({ gateway, rootDir: path.join(root, 'ui') });
test.before(() => { process.env.AILIS_CODEX_TOOL_CONTRACT = 'codex-v2'; });
test.after(async () => {
    if (before == null) delete process.env.AILIS_CODEX_TOOL_CONTRACT;
    else process.env.AILIS_CODEX_TOOL_CONTRACT = before;
    ui.dispose();
    await gateway.stop();
    fs.rmSync(root, { recursive: true, force: true });
});

const context = { sessionId: 'test', runId: 'cli-test', workspace: root, permissionProfile: 'workspace-write',
    agentRole: 'unified_agent', cliContractProvider: 'codex-model-bridge', userInputEnabled: true };
const specs = (overrides = {}) => buildAgentDirectToolSpecs(gateway, { requestContext: { ...context, ...overrides } });
const user = { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'test' }] };
function request(tools = specs()) {
    return buildCodexResponsesRequest({ model: 'gpt-6.3-astra' },
        { tools, instructions: 'AILIS', input: [user], cacheSessionInstructions: true });
}
const invoke = (tool, args, ctx = context) => runner.executeAgentToolStep({
    runId: ctx.runId, step: { id: 'test-' + tool, tool, args }, toolContext: ctx,
    request: { llmSettings: { provider: 'codex-model-bridge', model: 'gpt-6.3-astra' } }, iteration: 1
});

test('V3 is the default for eligible bridge turns only; preserve persona and explicit overrides', () => {
    const restore = process.env.AILIS_CODEX_TOOL_CONTRACT;
    try {
        delete process.env.AILIS_CODEX_TOOL_CONTRACT;
        const current = request();
        assert.equal(current.input[0].type, 'additional_tools');
        assert.equal(current.input[1].content[0].text, 'AILIS');
        assert.equal(current.text.verbosity, 'low');
        assert.ok(!specs({ cliContractProvider: 'openai' }).some(t => t.name === 'sleep'));
        process.env.AILIS_CODEX_TOOL_CONTRACT = 'codex-v3';
        assert.deepEqual(request().input, current.input);
        process.env.AILIS_CODEX_TOOL_CONTRACT = 'codex-v2';
        assert.notDeepEqual(request().input, current.input);
        for (const mode of ['legacy', 'functions-v1']) {
            process.env.AILIS_CODEX_TOOL_CONTRACT = mode;
            assert.ok(!specs().some(t => t.name === 'sleep'), mode);
        }
    } finally {
        if (restore === undefined) delete process.env.AILIS_CODEX_TOOL_CONTRACT;
        else process.env.AILIS_CODEX_TOOL_CONTRACT = restore;
    }
});

test('clean CLI snapshot, separate extensions and intact local exec profile', () => {
    const tools = specs();
    const body = request(tools);
    assert.equal(body.tools, undefined);
    const [head, persona, ext, signatures] = body.input;
    assert.deepEqual(persona, { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'AILIS' }] });
    assert.equal(createHash('sha256').update(JSON.stringify(head.tools)).digest('hex'),
        'ae661729dd0c2df153947a350af34e42f9cbc6572ee23bfff43f67390b5812e2');
    assert.ok(ext.tools.some(t => t.name === 'tool_search'));
    assert.match(JSON.stringify(signatures), /update_plan/);
    const local = getCodeModeProfile(tools[0].x_ailis_code_mode_profile);
    for (const [, name] of head.tools[0].tools[0].description.matchAll(/declare const tools: \{ (\w+)\(/g)) {
        assert.ok(local.some(t => t.name === name), name);
    }
    assert.equal(request().input[0].id, head.id);
    assert.equal(body.parallel_tool_calls, false);
});

test('dispatch preserves IDs, validates tool type, namespace and exposure', () => {
    const body = request();
    for (const ns of body.input[0].tools) for (const tool of ns.tools) {
        const call = tool.type === 'custom' ? { type: 'custom_tool_call', input: 'text(1)' } :
            { type: 'function_call', arguments: tool.name === 'wait' ? '{"cell_id":"a"}' : '{}' };
        Object.assign(call, { namespace: ns.name, name: tool.name, call_id: 'id' });
        const local = localToolCalls(body, [call])[0];
        assert.equal(local.call_id, call.call_id);
        assert.equal(local.name, tool.name === 'wait' ? 'exec_wait' : tool.name);
        assert.equal(call.name, tool.name);
        assert.throws(() => localToolCalls(body, [{ ...call, namespace: 'other' }]));
        assert.throws(() => localToolCalls(body, [call, call]));
    }
    const call = { type: 'function_call', name: 'tool_search', arguments: '{}', call_id: 'other' };
    assert.equal(localToolCalls(body, [call])[0].name, 'tool_search');
    assert.throws(() => localToolCalls(body, [{ ...call, namespace: 'functions' }]));
    const headless = request(specs({ userInputEnabled: false }));
    assert.throws(() => localToolCalls(headless, [{ ...call, name: 'request_user_input_async' }]));
    assert.ok(request(specs({ cliContractProvider: 'deepseek' })).tools);
    const old = gateway.toolAllowlist;
    try {
        gateway.toolAllowlist = new Set(['exec','exec_wait','exec_command','write_stdin']);
        assert.ok(request().tools);
    } finally { gateway.toolAllowlist = old; }
});

test('real gateway control route, interruptible sleep and task-scoped asynchronous answers', async () => {
    const { runId, sessionId } = context;
    runner.setActiveRun(runId, { sessionId });
    const task = { id: runId, sessionId, controller: new AbortController(), tools: new Set() };
    ui.active.set(sessionId, task);
    ui.record(sessionId, { type: 'run.add', run: { id: runId, status: 'running', items: [] } });
    try {
        const raw = await gateway.callTool({ tool: 'sleep', args: { duration_ms: 1 }, context });
        assert.equal(raw.ok, false);
        const notice = await invoke('send_message_to_user_async', { message: 'Checking.' });
        assert.equal(notice.response.ok, true, JSON.stringify(notice.response.error));
        const ask = await invoke('request_user_input_async', { questions: [{ title: 'Which?' }] });
        assert.equal(ask.response.ok, true, JSON.stringify(ask.response.error));
        const [itemId] = ui.pendingUserInputs.keys();
        assert.ok(itemId);
        const sleeping = invoke('sleep', { duration_ms: 3500 });
        const answer = { sessionId, runId, itemId, answers: { q0: { answers: ['A'] } } };
        assert.equal((await ui.answerUserInput(answer)).ok, true);
        assert.equal((await ui.answerUserInput(answer)).ok, true);
        const slept = await sleeping;
        assert.equal(slept.response.ok, true, JSON.stringify(slept.response.error));
        assert.ok(slept.response.result.details.elapsed_ms < 3000);
        assert.deepEqual(runner.drainRunInputs(runId).map(i => i.message), ['Which?：A']);
        const models = await invoke('list_agent_models', {});
        assert.equal(models.response.result.details.models[0].model, 'gpt-6.3-astra');
        const listed = await invoke('list_agents', {});
        assert.equal(listed.response.ok, true, JSON.stringify(listed.response.error));
        const profile = specs()[0].x_ailis_code_mode_profile;
        const timed = await invoke('exec', { input: 'text(await tools.clock__curr_time({}))' },
            { ...context, codeModeProfileId: profile });
        assert.equal(timed.response.ok, true, JSON.stringify(timed.response.error));
        assert.match(JSON.stringify(timed.response.result.content), /current_time.*UTC/);
        await gateway.runtime.agent_control.send_inter_agent_communication(context, { content: 'sample' });
        const waiting = await invoke('wait_agent', { timeout_ms: 10000 });
        assert.equal(waiting.response.result.details.timed_out, false);
        assert.equal(gateway.runtime.drain_mailbox_input_items(context).length, 1);
        const mcp = gateway.runtime.mcpManager;
        const original = mcp.getSession;
        const seen = [];
        mcp.getSession = async name => ({ request: async (method, params) => {
            seen.push({ method, params, name });
            if (method === 'resources/read') return { contents: [{ uri: params.uri, text: 'test receipt' }] };
            return { resourceTemplates: [{ name: 'a', uriTemplate: 'test:{id}' }], nextCursor: 'b' };
        } });
        try {
            const mcpContext = { ...context, codeModeNested: true, permissionProfile: 'danger-full-access' };
            const templates = await resourceCall(gateway, 'list_mcp_resource_templates',
                { server: 'mock', cursor: 'a' }, mcpContext);
            assert.equal(templates.nextCursor, 'b');
            assert.deepEqual(seen[0], { method: 'resources/templates/list', params: { cursor: 'a' }, name: 'mock' });
            const data = await resourceCall(gateway, 'read_mcp_resource', { server: 'mock', uri: 'test:one' }, mcpContext);
            assert.equal(data.contents[0].text, 'test receipt');
            assert.equal(seen.length, 2);
        } finally { mcp.getSession = original; }
    } finally {
        task.controller.abort();
        ui.active.delete(sessionId);
        runner.activeRuns.delete(runId);
    }
});

test('MCP aliases preserve the gateway guard, limit cursor to selected server, never forward action', async () => {
    const seen = [];
    const stub = { async callTool(call) {
        seen.push(call);
        return { ok: true, result: { details: { resources: [
            { server: 'srv', resources: [{ uri: 'test:data' }], nextCursor: 'next' }
        ] } } };
    } };
    const nested = { ...context, codeModeNested: true };
    const res = await resourceCall(stub, 'list_mcp_resources', {
        server: 'srv', cursor: 'here', action: 'call_tool', approved: true
    }, nested);
    assert.equal(res.nextCursor, 'next');
    assert.equal(res.resources[0].server, 'srv');
    assert.deepEqual(seen[0], { tool: 'mcp_bridge', context: nested, args: {
        action: 'list_resources', server: 'srv', params: { kind: 'resources', cursor: 'here' }
    } });
    await assert.rejects(resourceCall(stub, 'list_mcp_resources', { cursor: 'x' }, nested));
    await assert.rejects(resourceCall(stub, 'read_mcp_resource', { server: 'srv', uri: 'test:data' }, context));
    assert.equal(seen.length, 1);
});

test('agent operations: session isolation, non-triggering delivery, interrupt only one target', async () => {
    const control = new AgentControl();
    const target = { agent_path: '/root/test', id: 'id', agent_status: 'running',
        controller: new AbortController(), pending_inputs: [] };
    const child = { ...target, agent_path: '/root/test/child', id: 'child', controller: new AbortController() };
    control.state.insert(target, context);
    control.state.insert(child, context);
    await assert.rejects(control.send_message({ target: 'test', message: 'data' }, { sessionId: 'other' }));
    await control.send_message({ target: 'test', message: 'data' }, context);
    assert.deepEqual(target.pending_inputs, ['data']);
    assert.equal(target.run_promise, undefined);
    const r = await control.interrupt_agent({ target: 'test' }, context);
    assert.equal(r.previous_status, 'running');
    assert.equal(target.controller.signal.aborted, true);
    assert.equal(child.controller.signal.aborted, false);
    assert.equal(control.state.find('test', context), target);
});

test('v3 preserves the original prefix on discovery and exposes the full live declaration on demand', async () => {
    process.env.AILIS_CODEX_TOOL_CONTRACT = 'codex-v3';
    runner.setActiveRun(context.runId, { sessionId: context.sessionId });
    try {
        const { cliSpecs } = require('../electron/codex-cli-contract.cjs');
        const tools = specs({ enableWebTools: true });
        const first = request(tools);
        assert.equal(first.text.verbosity, 'low');
        assert.equal(first.input[1].content[0].text, 'AILIS');
        assert.match(JSON.stringify(first.input), /ALL_TOOLS/);
        const profile = tools[0].x_ailis_code_mode_profile;
        const result = await invoke('exec', { input: 'text(ALL_TOOLS.find(t=>t.name==="web_run").description.includes("declare const tools"))' },
            { ...context, codeModeProfileId: profile });
        assert.equal(result.response.ok, true);
        assert.match(JSON.stringify(result.response.result.content), /true/);
        const extra = { name: 'test_lookup', type: 'function', parameters: {
            type: 'object', properties: { query: { type: 'string' } }, required: ['query']
        } };
        const profileBase = getCodeModeProfile(profile).filter(t =>
            !['list_mcp_resources','list_mcp_resource_templates','read_mcp_resource','clock__curr_time'].includes(t.name));
        const direct = [{ name: 'request_user_input' }, tools.find(t=>t.name === 'tool_search')];
        const activated = cliSpecs(gateway, [...profileBase,extra], direct, new Set(), new Set([extra.name]));
        const search = { type: 'tool_search_output', call_id: 'a', status: 'completed', execution: 'client',
            tools: [extra, { name: 'not_permitted' }] };
        const extend = tools => buildCodexResponsesRequest({ model: 'gpt-6.3-astra' }, {
            tools, input: [user, search], instructions: 'AILIS', cacheSessionInstructions: true
        });
        const second = extend(activated);
        assert.deepEqual(second.input.slice(0,first.input.length), first.input);
        assert.match(JSON.stringify(second.input.at(-1)), /test_lookup/);
        assert.doesNotMatch(JSON.stringify(second.input), /not_permitted/);
        assert.doesNotMatch(JSON.stringify(extend(tools).input), /test_lookup/);
        assert.equal(extend(tools).input[0].id, first.input[0].id);
        // In a real session, expiration must not edit a message already sent.
        const { clearCodexTurnState } = require('../electron/codex-model-bridge.cjs');
        const follow = (live, input, key = 'history-test', session = 'one') =>
            buildCodexResponsesRequest({ model: 'gpt-6.3-astra' }, {
                tools: live, input: structuredClone(input), instructions: 'AILIS', cacheSessionInstructions: true,
                prompt_cache_key: key, client_metadata: { session_id: session }
            });
        const sent = follow(activated, [user, search]);
        const after = follow(tools, [user, search, user]);
        assert.deepEqual(after.input, [...sent.input, user]);
        assert(!getCodeModeProfile(profile).some(t => t.name === extra.name));
        assert.doesNotMatch(JSON.stringify(follow(tools, [user, search], 'other').input), /test_lookup/);
        assert.doesNotMatch(JSON.stringify(follow(tools, [user, search], 'history-test', 'two').input), /test_lookup/);
        assert.deepEqual(follow(tools, [user, search]).input, sent.input);
        // Later discovery cannot retroactively add text to an empty earlier observation.
        const later = { ...search, call_id: 'later' };
        const earlier = follow(activated, [user, search, user, later], 'other');
        assert.deepEqual(earlier.input.slice(0, -3), extend(tools).input);
        assert.match(JSON.stringify(earlier.input.at(-1)), /test_lookup/);
        assert.doesNotMatch(JSON.stringify(follow(tools, [user, { ...search, tools: [] }]).input), /test_lookup/);
        follow(activated, [user, search]);
        follow(tools, [user]); // compaction
        assert.doesNotMatch(JSON.stringify(follow(tools, [user, search]).input), /test_lookup/);
        clearCodexTurnState('other');
        assert.doesNotMatch(JSON.stringify(follow(tools, [user, search, user, later], 'other').input), /test_lookup/);
        clearCodexTurnState('history-test');
    } finally {
        runner.activeRuns.delete(context.runId);
        process.env.AILIS_CODEX_TOOL_CONTRACT = 'codex-v2';
    }
});

test('CLI children inherit workspace boundaries and cannot carry a one-time approval', async () => {
    const original = runner.runMessage;
    let child;
    runner.runMessage = async request => { child = request; return { ok: true, status: 'completed' }; };
    try {
        const args = { message: 'mock', model: 'model-a', reasoning_effort: 'high' };
        const agent = { childRunId: 'child', childSessionId: 'child-session', task: 'mock' };
        const bounded = gateway.runtime.buildAgentContext(agent, args, { ...context, approved: true,
            distinctAgentTasks: true, llmSettings: { provider: 'codex-model-bridge', model: 'parent' } });
        await gateway.executeTaskAgent({ agent, args, context: bounded });
        assert.equal(child.context.permissionProfile, 'workspace-write');
        assert.equal(child.context.approved, false);
        assert.equal(child.context.allowOutsideWorkspace, false);
        assert.equal(child.context.allowSystemMutation, false);
        assert.equal(child.llmSettings.model, 'model-a');
        assert.equal(child.llmSettings.reasoningEffort, 'high');
    } finally { runner.runMessage = original; }
});
