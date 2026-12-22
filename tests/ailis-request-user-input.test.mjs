import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { AILISTaskInteraction } = require('../electron/ailis-task-interaction.cjs');
const { AILISGateway } = require('../electron/ailis-gateway.cjs');
const { requestUserInputSpec } = require('../electron/ailis-request-user-input.cjs');
const { createAilisFunctionToolSpec } = require('../electron/ailis-tool-specs.cjs');
const { validateToolContract } = require('../electron/ailis-tool-contracts.cjs');
const { buildAgentDirectToolSpecs } = require('../electron/agent-loop/runner.cjs');
const { normalizeToolOutput, toolOutputToResponseItems } = require('../electron/ailis-agent-object-model.cjs');
const questions = [{ id: 'output_format', header: 'Output', question: 'Which format?', options: [
    { label: 'Markdown (Recommended)', description: 'Editable text.' },
    { label: 'PDF', description: 'Fixed layout.' }
] }];
const answers = { output_format: { answers: ['Keep the original format instead.'] } };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
    for (let i = 0; i < 400; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 25)); }
    assert.fail('condition did not become true');
}
class Gateway extends EventEmitter {
    workspaceRoot = os.tmpdir();
    runAgent(input) { this.input = input; return new Promise(resolve => { this.finish = resolve; }); }
    async interruptAgentRun() {}
}
async function setup(t) {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-question-'));
    const gateway = new Gateway();
    const host = new AILISTaskInteraction({ rootDir, gateway });
    t.after(() => { host.dispose(); fs.rmSync(rootDir, { recursive: true, force: true }); });
    const receipt = await host.submit({ sessionId: 'session', clientMessageId: 'message-0001', text: 'Make a report.' });
    await tick();
    const context = { runId: receipt.runId, sessionId: 'session', callId: 'call-1' };
    const payload = { sessionId: 'session', runId: receipt.runId, itemId: 'request_user_input:call-1', answers };
    return { host, gateway, context, payload, rootDir };
}

test('Codex schema stays direct, strict:false, and never appears inside exec', () => {
    const spec = createAilisFunctionToolSpec({ id: 'request_user_input' });
    assert.deepEqual(spec, requestUserInputSpec);
    assert.equal(spec.parameters.properties.questions.minItems, undefined);
    assert.equal(spec.output_schema, undefined);
    const gateway = { taskInteraction: {}, gatewayToolRuntimeRegistry: { modelVisibleSpecs: () => [spec] } };
    const visible = buildAgentDirectToolSpecs(gateway, { requestContext: { userInputEnabled: true, agentRole: 'unified_agent' } });
    assert.deepEqual(visible.find(tool => tool.name === 'request_user_input'), spec);
    assert.doesNotMatch(visible.find(tool => tool.name === 'exec').description, /request_user_input/);
    const headless = buildAgentDirectToolSpecs(gateway, { requestContext: { agentRole: 'unified_agent' } });
    assert.equal(headless.some(tool => tool.name === 'request_user_input'), false);
});

test('schema rejects invented fields, string options, empty options and duplicate IDs', () => {
    assert.equal(validateToolContract('request_user_input', { questions }).ok, true);
    for (const args of [
        { questions, runId: 'invented' },
        { questions: [{ ...questions[0], options: ['PDF'] }] },
        { questions: [{ ...questions[0], options: [] }] },
        { questions: [questions[0], questions[0]] },
        { questions: [{ ...questions[0], id: 1 }] }
    ]) assert.equal(validateToolContract('request_user_input', args).ok, false);
});

test('waits, persists, maps free text, rejects stale answers and resumes only once', async t => {
    const { host, gateway, context, payload } = await setup(t);
    let resolved = false;
    const pending = host.requestUserInput({ questions }, context).then(value => { resolved = true; return value; });
    await tick(); assert.equal(resolved, false);
    const item = host.snapshot('session').runs[0].items.at(-1);
    assert.equal(item.status, 'pending'); assert.deepEqual(item.questions, questions);
    assert.equal((await host.answerUserInput({ ...payload, runId: 'other' })).ok, false);
    assert.equal((await host.answerUserInput({ ...payload, answers: {} })).ok, false);
    assert.equal((await host.submit({ sessionId: 'session', expectedRunId: context.runId, clientMessageId: 'message-0002', text: 'not an answer' })).status, 'user_input_required');
    assert.equal((await host.answerUserInput(payload)).ok, true);
    assert.deepEqual(await pending, { answers });
    assert.equal((await host.answerUserInput(payload)).ok, true);
    assert.equal((await host.answerUserInput({ ...payload, answers: { output_format: { answers: ['PDF'] } } })).ok, false);
    gateway.emit('event', { type: 'tool.call.finished', payload: { ...context, tool: 'request_user_input', ok: true } });
    assert.equal(host.snapshot('session').runs[0].items.find(i => i.id === payload.itemId).status, 'answered');
    assert.equal(host.snapshot('session').runs[0].items.filter(i => i.kind === 'user').length, 1);
    gateway.finish({ ok: true, status: 'completed' }); await tick();
});

test('cancel returns an error, not an invented answer', async t => {
    const { host, gateway, context, payload } = await setup(t);
    const pending = host.requestUserInput({ questions }, context);
    const rejection = assert.rejects(pending, /cancelled before receiving a response/);
    assert.equal((await host.answerUserInput({ ...payload, cancel: true })).ok, true);
    await rejection;
    assert.equal(host.pendingUserInputs.size, 0);
    gateway.finish({ ok: true, status: 'completed' }); await tick();
});

test('a journal write failure cannot acknowledge or resume an answer', async t => {
    const { host, gateway, context, payload } = await setup(t);
    const pending = host.requestUserInput({ questions }, context);
    const rejection = assert.rejects(pending, /ENOSPC/);
    const write = t.mock.method(fs, 'writeFileSync', () => { throw new Error('ENOSPC: synthetic journal failure'); });
    const response = await host.answerUserInput(payload);
    write.mock.restore();
    assert.equal(response.ok, false);
    assert.equal(response.status, 'storage_error');
    await rejection;
    assert.equal(host.pendingUserInputs.size, 0);
    assert.equal(host.snapshot('session').runs[0].items.find(i => i.id === payload.itemId).response, undefined);
    gateway.finish({ status: 'interrupted' }); await tick();
});

test('stop settles a tracked question without waiting for a human', async t => {
    const { host, gateway, context } = await setup(t);
    const pending = host.trackTool(context, () => host.requestUserInput({ questions }, context));
    const rejection = assert.rejects(pending, /cancelled/); await tick();
    await host.stop({ sessionId: 'session', expectedRunId: context.runId });
    await rejection;
    gateway.finish({ status: 'interrupted' }); await tick();
    assert.equal(host.snapshot('session').runs[0].status, 'stopped');
    assert.equal(host.pendingUserInputs.size, 0);
});

test('crash recovery retains a pending question but cannot accept an orphaned answer or replay a task', async t => {
    const { host, gateway, context, payload, rootDir } = await setup(t);
    const pending = host.requestUserInput({ questions }, context);
    const rejection = assert.rejects(pending, /cancelled/);
    // Snapshot the durable journal before graceful disposal cancels the live waiter.
    const crashDir = path.join(rootDir, 'crash-copy'); fs.mkdirSync(crashDir);
    const journal = host.load('session').file;
    fs.copyFileSync(journal, path.join(crashDir, path.basename(journal)));
    host.dispose(); await rejection;
    const nextGateway = new Gateway();
    const restored = new AILISTaskInteraction({ rootDir: crashDir, gateway: nextGateway });
    try {
        const snapshot = restored.snapshot('session');
        assert.equal(snapshot.runs[0].status, 'unknown');
        assert.deepEqual(snapshot.runs[0].items.find(i => i.id === payload.itemId).questions, questions);
        assert.equal(snapshot.runs[0].items.find(i => i.id === payload.itemId).status, 'interrupted');
        assert.equal((await restored.answerUserInput(payload)).ok, false);
        assert.equal(nextGateway.input, undefined);
    } finally { restored.dispose(); }
});

test('canonical answer preserves native call_id and exact JSON without wrappers', () => {
    const output = normalizeToolOutput({ tool: 'request_user_input', args: { questions },
        nativeToolCall: { id: 'model-call-123', name: 'request_user_input', arguments: { questions } },
        response: { ok: true, callId: 'gateway-call-456', result: { content: [{ type: 'text', text: JSON.stringify({ answers }) }] } } });
    const items = toolOutputToResponseItems(output, { toolOutputChars: 10 });
    assert.equal(items[0].call_id, 'model-call-123');
    assert.equal(items[1].call_id, 'model-call-123');
    assert.equal(items[1].output.body.value, JSON.stringify({ answers }));
});

for (const apiFormat of ['openai_chat_completions', 'openai_responses']) test(`real Gateway plus HTTP ${apiFormat}: question -> answer -> second request`, { timeout: 45000 }, async t => {
    const requests = [];
    const server = http.createServer(async (req, res) => {
        let raw = ''; for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw); requests.push(body);
        const answer = body.messages?.find(message => message.role === 'tool') || body.input?.find(item => item.type === 'function_call_output');
        res.writeHead(200, { 'content-type': 'application/json' });
        if (apiFormat === 'openai_responses') {
            res.end(JSON.stringify({ id: `response-${requests.length}`, object: 'response', status: 'completed', model: 'test-model',
                output: answer
                    ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Answer received. Continuing the same task.' }] }]
                    : [{ type: 'function_call', call_id: 'model-question-1', name: 'request_user_input', arguments: JSON.stringify({ questions }) }],
                usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 } }));
            return;
        }
        res.end(JSON.stringify({ choices: [{ message: answer
            ? { role: 'assistant', content: 'Answer received. Continuing the same task.' }
            : { role: 'assistant', content: null, tool_calls: [{ id: 'model-question-1', type: 'function',
                function: { name: 'request_user_input', arguments: JSON.stringify({ questions }) } }] },
            finish_reason: answer ? 'stop' : 'tool_calls' }], usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 } }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-question-gateway-'));
    const gateway = new AILISGateway({ port: 0, workspaceRoot: rootDir, projectRoot: path.resolve('.'),
        auditDir: path.join(rootDir, 'audit'), profileCurationEnabled: false, emberHarnessEnabled: false });
    const host = new AILISTaskInteraction({ rootDir: path.join(rootDir, 'interaction'), gateway,
        getSettings: () => ({ provider: apiFormat === 'openai_responses' ? 'openai-responses' : 'openai',
            baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'test-key', model: 'test-model', timeoutMs: 10000 }) });
    t.after(async () => {
        for (const run of host.active.values()) await host.stop({ sessionId: run.sessionId, expectedRunId: run.id });
        host.dispose(); await gateway.stop();
        server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
        fs.rmSync(rootDir, { recursive: true, force: true });
    });
    await gateway.start();
    await assert.rejects(gateway.gatewayToolRuntimeRegistry.dispatch('request_user_input', { questions }, { codeModeNested: true }), /direct tool/);
    const callTool = gateway.callTool.bind(gateway);
    t.mock.method(gateway, 'callTool', request => callTool({ ...request, timeoutMs: 10 }));
    const receipt = await host.submit({ sessionId: 'integration', clientMessageId: 'integration-1', text: 'Ask me which output format to use.' });
    await until(() => host.pendingUserInputs.size || !host.active.size);
    assert.equal(host.pendingUserInputs.size, 1, JSON.stringify(host.snapshot('integration')));
    assert.equal(requests.length, 1);
    const nativeSpec = requests[0].tools.map(tool => tool.function || tool).find(tool => tool.name === 'request_user_input');
    assert.deepEqual(nativeSpec.parameters, requestUserInputSpec.parameters);
    assert.equal(nativeSpec.strict, false);
    const item = host.snapshot('integration').runs[0].items.find(i => i.kind === 'request_user_input');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(requests.length, 1, 'no inference while waiting for a human');
    assert.equal(host.pendingUserInputs.size, 1, 'human wait must outlive the ordinary tool timeout');
    assert.equal((await host.answerUserInput({ sessionId: 'integration', runId: receipt.runId, itemId: item.id, answers })).ok, true);
    await until(() => !host.active.size);
    assert.equal(requests.length, 2);
    const toolAnswer = requests[1].messages?.find(message => message.role === 'tool') || requests[1].input.find(item => item.type === 'function_call_output');
    assert.equal(toolAnswer.tool_call_id || toolAnswer.call_id, 'model-question-1');
    assert.equal(toolAnswer.content || toolAnswer.output, JSON.stringify({ answers }));
    assert.equal(host.snapshot('integration').runs[0].status, 'completed');
});
