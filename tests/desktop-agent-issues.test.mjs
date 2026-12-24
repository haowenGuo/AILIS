import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { AILISGateway } from '../electron/ailis-gateway.cjs';
import { AILISTaskInteraction } from '../electron/ailis-task-interaction.cjs';

async function fixture(t, provider, reply) {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'ailis-lab-'));
    const calls = [];
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        calls.push(body);
        const message = { role: 'assistant', content: '', ...reply(calls.length, body) };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(provider === 'ollama'
            ? { message, done: true } : { choices: [{ message }] }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const llmSettings = {
        provider, model: 'stub', apiKey: provider === 'ollama' ? '' : 'test-key',
        baseUrl: 'http://127.0.0.1:' + server.address().port + (provider === 'ollama' ? '' : '/v1'),
        timeoutMs: 5000
    };
    const gateway = new AILISGateway({
        port: 0, workspaceRoot, projectRoot: process.cwd(), auditDir: path.join(workspaceRoot, '.audit')
    });
    t.after(async () => {
        server.close();
        await gateway.stop();
        await rm(workspaceRoot, { recursive: true, force: true, maxRetries: 3 });
    });
    await gateway.start();
    const runner = gateway.ensureAgentRunner();
    const request = {
        message: 'Test tool round trip', agentLoop: 'llm', planner: 'llm',
        maxAgentSteps: 4, sessionId: 'lab-test', llmSettings,
        context: { source: 'agent-analysis-lab', workspace: workspaceRoot,
            approved: false, autoConfirm: false, confirmationPolicy: 'manual' }
    };
    return { gateway, runner, calls, request };
}

function execTurn(n) {
    return { tool_calls: [{ id: 'tool-' + n, type: 'function',
        function: { name: 'exec', arguments: JSON.stringify({ input: 'text("marker-' + n + '")' }) }
    }] };
}

test('Agent Lab resumes only the displayed batch once and can deny the next batch', async t => {
    const { gateway, runner, calls, request } = await fixture(t, 'openai-compatible',
        n => n < 3 ? execTurn(n) : { content: 'done' });
    const result = await gateway.runAgentAnalysis(request);
    const { runId } = result;
    const { sessionId, llmSettings } = request;
    assert.equal(result.status, 'needs_approval', result.result.displayText);
    const pending = runner.getLabApproval(runId, sessionId);
    assert.equal(runner.findPendingAgentApprovalForSession(sessionId), null);
    assert.equal(pending.approvalId, result.result.approvalId);
    assert.deepEqual(pending.steps, [{ tool: 'exec', args: { input: 'text("marker-1")' } }]);
    assert.equal(calls.length, 1);
    const approve = { ...pending, decision: 'approve' };
    for (const mismatched of [{ runId: 'other' }, { sessionId: 'other' }, { decision: 'other' }]) {
        assert.equal((await runner.decideLabApproval({ ...approve, ...mismatched }, llmSettings)).status, 'approval_unavailable');
    }
    const forged = await gateway.runAgent({ ...request, runId, approvalId: pending.approvalId, confirmed: true });
    assert.equal(forged.status, 'approval_unavailable');
    const results = await Promise.all([1, 2].map(() => runner.decideLabApproval(approve, llmSettings)));
    assert.deepEqual(results.map(r => r.status).sort(), ['approval_unavailable', 'needs_approval'],
        results.map(r => r.displayText).join(' / '));
    assert.equal(calls.length, 2);
    assert.ok(calls[1].messages.some(m => m.role === 'tool' && m.content.includes('marker-1')));
    const next = runner.getLabApproval(runId, sessionId);
    assert.notEqual(next.approvalId, pending.approvalId);
    const deny = { ...next, decision: 'deny' };
    assert.equal((await runner.decideLabApproval(deny)).status, 'cancelled');
    assert.equal((await gateway.analyzeAgentRun(runId)).status, 'cancelled');
    const { items } = await gateway.runtime.readTranscript(runId);
    assert.equal(items.filter(i => i.type === 'thread.started').length, 1);
    assert.deepEqual(items.filter(i => i.type === 'approval.resolved').map(i => i.status), ['approve', 'deny']);
    assert.equal(new Set(items.map(i => i.seq)).size, items.length);
    assert.equal(items.at(-1).status, 'cancelled');
    assert.equal((await runner.decideLabApproval(deny)).status, 'approval_unavailable');
    assert.equal(runner.getLabApproval(runId, sessionId), null);
    assert.equal(calls.length, 2);
});

test('Agent Lab preview cannot turn into live execution and expired tickets disappear', async t => {
    const { gateway, runner, request } = await fixture(t, 'openai-compatible', execTurn);
    const result = await gateway.runAgentAnalysis({ ...request, dryRun: true });
    assert.equal(result.status, 'planned', result.result.displayText);
    const pending = runner.getLabApproval(result.runId, request.sessionId);
    assert.equal(pending.dryRun, true);
    assert.equal((await runner.decideLabApproval({ ...pending, decision: 'approve' })).status, 'approval_unavailable');
    runner.pendingAgentApprovals.get(pending.approvalId).expiresAt = Date.now() - 1;
    assert.equal(runner.getLabApproval(pending.runId, pending.sessionId), null);
});

test('Agent Lab restores its approval after runner restart and delivers a final result on the original run', async t => {
    const { gateway, request } = await fixture(t, 'openai-compatible', n =>
        n === 1 ? execTurn(n) : { content: 'Test completed' });
    const first = await gateway.runAgentAnalysis(request);
    assert.equal(first.status, 'needs_approval');
    gateway.agentRunner = null;
    const runner = gateway.ensureAgentRunner();
    const pending = runner.getLabApproval(first.runId, request.sessionId);
    assert.equal(pending.approvalId, first.result.approvalId);
    assert.ok(!JSON.stringify(pending).includes('test-key'));
    const result = await runner.decideLabApproval({ ...pending, decision: 'approve' }, request.llmSettings);
    assert.equal(result.runId, first.runId);
    assert.equal(result.status, 'completed', result.displayText);
    assert.equal((await gateway.analyzeAgentRun(first.runId)).status, 'completed');
});

test('Ollama receives actual command output via native tools in the desktop unified loop', async t => {
    const { gateway, calls, request } = await fixture(t, 'ollama', n => n === 1
        ? { tool_calls: [{ function: { name: 'exec_command', arguments: { cmd: 'echo ailis-tool-marker' } } }] }
        : { content: 'Received the command output.' });
    const result = await gateway.runAgent({
        ...request, message: 'Run the test command.', requireToolAction: true,
        context: { ...request.context, source: 'chat-panel', agentRole: 'unified_agent',
            unifiedAgent: true, approved: true, autoConfirm: true, executeExternal: true }
    });
    const names = calls[0].tools?.map(t => t.function.name);
    assert.ok(names?.includes('exec_command'), JSON.stringify(names));
    assert.ok(!names.includes('exec'));
    assert.match(calls[0].messages[0].content, /Never invent output/);
    assert.equal(result.status, 'completed', result.displayText);
    assert.equal(result.steps.length, 1);
    assert.equal(result.steps[0].tool, 'exec_command');
    assert.equal(result.steps[0].response.ok, true);
    const observation = calls[1].messages.find(m => m.role === 'tool');
    assert.match(calls[0].messages[0].content, /receipts[^\n]*: \[\]/);
    assert.match(calls[1].messages[0].content, /"name":"exec_command","ok":true/);
    assert.equal(observation?.tool_name, 'exec_command');
    assert.match(observation.content, /ailis-tool-marker/);
    assert.equal(calls.length, 2);
});

test('Ollama cannot complete an explicit tool-only request with plain text', async t => {
    const { gateway, calls, request } = await fixture(t, 'ollama', () => ({ content: 'fake output' }));
    const result = await gateway.runAgent({ ...request, requireToolAction: true });
    assert.notEqual(result.status, 'completed');
    assert.match(result.displayText, /没有调用所需工具/);
    assert.doesNotMatch(result.displayText, /fake output/);
    assert.equal(result.steps.length, 0);
    assert.equal(calls.length, 2);
});

test('desktop Ollama tool receipts are based on per-turn gateway events, not previous assistant prose', async t => {
    const { gateway, request, calls } = await fixture(t, 'ollama', n => n === 2
        ? { tool_calls: [{ function: { name: 'exec_command', arguments: { cmd: 'echo observed-marker' } } }] }
        : { content: n === 1 ? 'Unverified claim' : 'Second answer' });
    gateway.getDefaultToolContext = () => ({ approved: true, executeExternal: true });
    const host = new AILISTaskInteraction({
        gateway, rootDir: path.join(gateway.workspaceRoot, '.interaction'), getSettings: () => request.llmSettings
    });
    const sessionId = 'chat-receipt';
    try {
        for (const [index, text] of ['Ask about this device', 'Check again'].entries()) {
            const receipt = await host.submit({ sessionId, clientMessageId: 'chat-input-' + index, text });
            assert.equal(receipt.status, 'accepted', receipt.error);
            await host.active.get(sessionId).promise;
            const run = host.snapshot(sessionId).runs.find(r => r.id === receipt.runId);
            assert.equal(run.provider, 'ollama');
            assert.equal(run.status, 'completed', run.error);
            const tools = run.items.filter(item => item.kind === 'tool');
            if (index === 1) {
                assert.ok(tools.some(item => item.tool === 'exec_command' && item.status === 'completed'));
            } else {
                assert.equal(tools.length, 0);
            }
        }
        assert.equal(calls.length, 3);
        assert.match(calls[1].messages[0].content, /receipts[^\n]*: \[\]/);
    } finally {
        host.dispose();
    }
});
