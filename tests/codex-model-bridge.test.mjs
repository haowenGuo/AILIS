import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { buildProcessTreeTerminationPlan, resolveCodexEntrypoint } = require('../scripts/codex-transport-comparison.cjs');
const {
    buildCodexBridgeDecisionSchema,
    buildCodexBridgePrompt,
    buildCodexBridgeTurnInput,
    buildCodexCompactionRequest,
    buildCodexV2CompactionRequest,
    buildCodexResponsesRequest,
    codexNativeToolSpecs,
    codexResponsesInputItems,
    codexResponsesCanonicalItems,
    clearCodexTurnState,
    normalizeBridgeToolCalls,
    normalizeCodexUsage,
    parseCodexAppServerNotifications,
    parseCodexJsonlEvents,
    parseCodexResponsesSse,
    parseWindowsProxyServer,
    runCodexResponsesInference,
    retainedCodexV2CompactionMessages,
    resolveCodexBridgeMaxAttempts,
    resolveCodexBridgeRetryDelayMs,
    shouldRetryCodexBridgeFailure
} = require('../electron/codex-model-bridge.cjs');
const { CODE_MODE_FREEFORM_GRAMMAR } = require('../electron/codex-code-mode-protocol.cjs');
const {
    getDefaultProviderBaseUrl,
    getDefaultProviderModel,
    getProviderCapabilities
} = require('../electron/desktop-llm-provider.cjs');

const visibleTools = [
    {
        name: 'read_document',
        description: 'Read a document through the AILIS harness.',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                path: { type: 'string' }
            },
            required: ['path']
        }
    },
    {
        name: 'web_search',
        description: 'Search through the AILIS web backend.',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                query: { type: 'string' }
            },
            required: ['query']
        }
    }
];

describe('Codex model bridge process lifecycle', () => {
    it('enforces an absolute model deadline even while the SSE connection stays active', async () => {
        const response = new EventEmitter();
        response.statusCode = 200;
        response.setEncoding = () => {};
        const request = new EventEmitter();
        let responseHandler = null;
        let activityTimer = null;
        let requestDestroyed = false;
        let agentDestroyed = false;
        let idleTimeoutMs = 0;
        request.setTimeout = (value) => {
            idleTimeoutMs = value;
        };
        request.destroy = (error) => {
            requestDestroyed = true;
            request.emit('error', error);
        };
        request.end = () => {
            responseHandler(response);
            activityTimer = setInterval(() => response.emit('data', 'event: ping\ndata: {}\n\n'), 5);
        };

        const startedAt = Date.now();
        const result = await runCodexResponsesInference(
            {},
            { accessToken: 'test-token', accountId: 'test-account' },
            { model: 'test-model', input: [] },
            {
                timeoutMs: 40,
                createAgent: async () => ({
                    agent: { destroy: () => { agentDestroyed = true; } },
                    proxy: ''
                }),
                requestImpl: (_options, callback) => {
                    responseHandler = callback;
                    return request;
                }
            }
        );
        clearInterval(activityTimer);

        assert.equal(result.ok, false);
        assert.equal(result.code, 'timeout');
        assert.match(result.error, /absolute deadline/i);
        assert.equal(idleTimeoutMs, 40);
        assert.equal(requestDestroyed, true);
        assert.equal(agentDestroyed, true);
        assert.ok(Date.now() - startedAt < 500, 'absolute deadline should not wait for stream inactivity');
    });

    it('terminates the full Windows process tree for ephemeral app-server inference', () => {
        assert.deepEqual(buildProcessTreeTerminationPlan(4242, 'win32'), {
            command: 'taskkill.exe',
            args: ['/pid', '4242', '/t', '/f']
        });
    });

    it('uses a detached process-group signal on POSIX and rejects invalid pids', () => {
        assert.deepEqual(buildProcessTreeTerminationPlan(4242, 'linux'), {
            signalPid: -4242,
            signal: 'SIGTERM'
        });
        assert.equal(buildProcessTreeTerminationPlan(0, 'win32'), null);
    });

    it('retries only transient model-only transport failures and caps attempts', () => {
        assert.equal(shouldRetryCodexBridgeFailure({ code: 'timeout' }), true);
        assert.equal(shouldRetryCodexBridgeFailure({
            code: 'codex_process_failed',
            error: 'Codex exited with code 1.'
        }), true);
        assert.equal(shouldRetryCodexBridgeFailure({
            code: 'codex_usage_limited',
            error: 'Usage limit reached.'
        }), false);
        assert.equal(shouldRetryCodexBridgeFailure({
            code: 'codex_process_failed',
            error: 'Authentication required.'
        }), false);
        assert.equal(shouldRetryCodexBridgeFailure({ code: 'cancelled' }), false);
        assert.equal(shouldRetryCodexBridgeFailure({ code: 'invalid_codex_bridge_output' }), false);
        assert.equal(resolveCodexBridgeMaxAttempts({}), 2);
        assert.equal(resolveCodexBridgeMaxAttempts({ codexBridgeMaxAttempts: 9 }), 3);
        assert.equal(resolveCodexBridgeMaxAttempts({ codexBridgeMaxAttempts: 3 }), 3);
        assert.equal(resolveCodexBridgeMaxAttempts({ codexBridgeMaxAttempts: 1 }), 1);
        assert.equal(resolveCodexBridgeRetryDelayMs({}, 1), 2000);
        assert.equal(resolveCodexBridgeRetryDelayMs({}, 2), 4000);
        assert.equal(resolveCodexBridgeRetryDelayMs({ codexBridgeRetryBaseDelayMs: 0 }, 2), 0);
        assert.equal(resolveCodexBridgeRetryDelayMs({ codexBridgeRetryBaseDelayMs: 99999 }, 9), 15000);
    });
});

describe('Codex model bridge', () => {
    it('builds a native Responses request from canonical AILIS items and real tools', () => {
        const input = [
            {
                type: 'message',
                role: 'user',
                content: [{ type: 'input_text', text: 'Find two independent sources.' }]
            },
            {
                type: 'function_call',
                call_id: 'call_previous',
                name: 'web_search',
                arguments: '{"query":"prior"}',
                provider_metadata: { private: true }
            },
            {
                type: 'function_call_output',
                call_id: 'call_previous',
                output: 'prior result'
            }
        ];
        const request = buildCodexResponsesRequest({
            model: 'gpt-5.5',
            reasoningEffort: 'medium'
        }, {
            instructions: 'AILIS system instructions',
            input,
            tools: visibleTools,
            toolChoice: 'auto',
            parallel_tool_calls: true
        });

        assert.equal(request.instructions, 'AILIS system instructions');
        assert.equal(request.input.length, 3);
        assert.equal(request.input[1].type, 'function_call');
        assert.equal(Object.hasOwn(request.input[1], 'provider_metadata'), false);
        assert.equal(request.tools.length, 2);
        assert.equal(request.tools[0].type, 'function');
        assert.equal(request.tools[0].name, 'read_document');
        assert.equal(request.parallel_tool_calls, true);
        assert.equal(request.tool_choice, 'auto');
        assert.equal(request.stream, true);
        assert.equal(request.store, false);
        assert.deepEqual(request.include, ['reasoning.encrypted_content']);
        assert.match(request.prompt_cache_key, /^ailis-[a-f0-9]{48}$/);
        assert.match(request.client_metadata['x-codex-installation-id'], /^[a-f0-9-]{36}$/);
        assert.match(request.client_metadata['x-codex-window-id'], /^[a-f0-9-]{36}$/);
        assert.match(request.client_metadata.session_id, /^[a-f0-9-]{36}$/);
        assert.equal(request.client_metadata.thread_id, request.client_metadata.session_id);
        assert.equal(Object.hasOwn(request, 'text'), false);
        assert.equal(Object.hasOwn(request, 'output_schema'), false);
    });

    it('maps apply_patch to a freeform custom Responses tool', () => {
        const [tool] = codexNativeToolSpecs([{
            type: 'function',
            name: 'apply_patch',
            description: 'Apply a patch.',
            strict: true,
            parameters: {
                type: 'object',
                properties: { input: { type: 'string' } },
                required: ['input'],
                additionalProperties: false
            }
        }]);
        assert.deepEqual(tool, {
            type: 'custom',
            name: 'apply_patch',
            description: 'Apply a patch.'
        });

        const request = buildCodexResponsesRequest({ model: 'gpt-5.5' }, {
            instructions: 'test',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'patch it' }] }],
            tools: [{
                name: 'apply_patch',
                description: 'Apply a patch.',
                parameters: {
                    type: 'object',
                    properties: { input: { type: 'string' } },
                    required: ['input'],
                    additionalProperties: false
                }
            }]
        });
        assert.equal(request.tools[0].type, 'custom');
        assert.equal(Object.hasOwn(request.tools[0], 'parameters'), false);
    });

    it('builds a native Codex compaction request without inference-only fields', () => {
        const request = buildCodexCompactionRequest({ model: 'gpt-5.6-luna' }, {
            instructions: 'stable instructions',
            prompt_cache_key: 'ailis-compact-chain',
            input: [
                {
                    type: 'message',
                    role: 'user',
                    content: [{ type: 'input_text', text: 'Continue the task.' }]
                },
                {
                    type: 'compaction',
                    encrypted_content: 'opaque-prior-memory'
                }
            ]
        });

        assert.equal(request.model, 'gpt-5.6-luna');
        assert.equal(request.instructions, 'stable instructions');
        assert.equal(request.prompt_cache_key, 'ailis-compact-chain');
        assert.equal(request.input[1].type, 'compaction');
        assert.equal(request.input[1].encrypted_content, 'opaque-prior-memory');
        assert.deepEqual(request.tools, []);
        assert.equal(request.parallel_tool_calls, true);
        assert.deepEqual(request.reasoning, { effort: 'medium', summary: 'auto' });
        assert.equal(Object.hasOwn(request, 'stream'), false);
        assert.equal(Object.hasOwn(request, 'store'), false);
        assert.equal(Object.hasOwn(request, 'client_metadata'), false);
    });

    it('builds current Codex compaction as an ordinary Responses turn with one trigger', () => {
        const request = buildCodexV2CompactionRequest({ model: 'gpt-5.6-luna' }, {
            instructions: 'stable instructions',
            prompt_cache_key: 'ailis-compact-v2-chain',
            input: [{
                type: 'message',
                role: 'user',
                content: [{ type: 'input_text', text: 'Continue.' }]
            }],
            tools: visibleTools
        });

        assert.equal(request.input.at(-1).type, 'compaction_trigger');
        assert.equal(request.stream, true);
        assert.equal(request.store, false);
        assert.equal(request.tools.length, 2);
    });

    it('retains user/developer instructions and replaces execution history with opaque memory', () => {
        const retained = retainedCodexV2CompactionMessages([
            { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'constraint' }] },
            { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'goal' }] },
            { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'old reasoning' }] },
            { type: 'function_call', call_id: 'call_1', name: 'exec', arguments: '{}' }
        ]);

        assert.deepEqual(retained.map((item) => item.role), ['developer', 'user']);
        assert.doesNotMatch(JSON.stringify(retained), /old reasoning|call_1/);
    });

    it('keeps Codex client metadata stable for one cache chain and isolates another chain', () => {
        const base = {
            instructions: 'stable instructions',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'one' }] }],
            tools: visibleTools,
            prompt_cache_key: 'ailis-run-one'
        };
        const first = buildCodexResponsesRequest({ codexHome: 'D:/codex-home' }, base);
        const second = buildCodexResponsesRequest({ codexHome: 'D:/codex-home' }, {
            ...base,
            input: [...base.input, { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'two' }] }]
        });
        const other = buildCodexResponsesRequest({ codexHome: 'D:/codex-home' }, {
            ...base,
            prompt_cache_key: 'ailis-run-two'
        });
        assert.deepEqual(first.client_metadata, second.client_metadata);
        assert.equal(
            first.client_metadata['x-codex-installation-id'],
            other.client_metadata['x-codex-installation-id']
        );
        assert.notEqual(
            first.client_metadata['x-codex-window-id'],
            other.client_metadata['x-codex-window-id']
        );
        assert.equal(first.client_metadata.session_id, second.client_metadata.session_id);
        assert.equal(first.client_metadata.thread_id, first.client_metadata.session_id);
        assert.notEqual(first.client_metadata.session_id, other.client_metadata.session_id);
    });

    it('replays x-codex-turn-state on the next HTTP request in the same prompt cache chain', async () => {
        const promptCacheKey = 'ailis-turn-state-test';
        clearCodexTurnState(promptCacheKey);
        const requestHeaders = [];
        let responseIndex = 0;
        const requestImpl = (options, callback) => {
            requestHeaders.push(options.headers);
            const request = new EventEmitter();
            request.setTimeout = () => {};
            request.destroy = (error) => request.emit('error', error);
            request.end = () => {
                responseIndex += 1;
                const response = new EventEmitter();
                response.statusCode = 200;
                response.headers = { 'x-codex-turn-state': `sticky-${responseIndex}` };
                response.setEncoding = () => {};
                callback(response);
                queueMicrotask(() => {
                    response.emit('data', `data: ${JSON.stringify({
                        type: 'response.completed',
                        response: { id: `response-${responseIndex}`, output: [], usage: {} }
                    })}\n\n`);
                    response.emit('end');
                });
            };
            return request;
        };
        const options = {
            timeoutMs: 1000,
            createAgent: async () => ({ agent: { destroy: () => {} }, proxy: '' }),
            requestImpl
        };
        const body = buildCodexResponsesRequest({ model: 'gpt-5.6-luna' }, {
            instructions: 'stable',
            input: [],
            tools: [],
            prompt_cache_key: promptCacheKey
        });
        const first = await runCodexResponsesInference({}, { accessToken: 't', accountId: 'a' }, body, options);
        const second = await runCodexResponsesInference({}, { accessToken: 't', accountId: 'a' }, body, options);
        assert.equal(first.ok, true);
        assert.equal(second.ok, true);
        assert.equal(first.turnStateReused, false);
        assert.equal(first.turnStateReceived, true);
        assert.equal(second.turnStateReused, true);
        assert.equal(requestHeaders[0]['session-id'], body.client_metadata.session_id);
        assert.equal(requestHeaders[0]['thread-id'], body.client_metadata.thread_id);
        assert.equal(requestHeaders[1]['session-id'], requestHeaders[0]['session-id']);
        assert.equal(requestHeaders[1]['thread-id'], requestHeaders[0]['thread-id']);
        assert.equal(requestHeaders[0]['x-codex-turn-state'], undefined);
        assert.equal(requestHeaders[1]['x-codex-turn-state'], 'sticky-1');
        clearCodexTurnState(promptCacheKey);
    });

    it('writes opt-in protocol diagnostics without changing the outbound request', async () => {
        const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ailis-codex-protocol-audit-'));
        const auditPath = path.join(tempDir, 'audit.jsonl');
        const sentBodies = [];
        const requestImpl = (_options, callback) => {
            const request = new EventEmitter();
            request.setTimeout = () => {};
            request.destroy = (error) => request.emit('error', error);
            request.end = (body) => {
                sentBodies.push(body);
                const response = new EventEmitter();
                response.statusCode = 200;
                response.headers = {};
                response.setEncoding = () => {};
                callback(response);
                queueMicrotask(() => {
                    response.emit('data', `data: ${JSON.stringify({
                        type: 'response.completed',
                        response: {
                            id: 'response-audit',
                            output: [],
                            usage: {
                                input_tokens: 100,
                                input_tokens_details: { cached_tokens: 64 },
                                output_tokens: 2
                            }
                        }
                    })}\n\n`);
                    response.emit('end');
                });
            };
            return request;
        };
        const body = {
            model: 'gpt-5.6-luna',
            instructions: 'stable',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello' }] }],
            tools: [],
            prompt_cache_key: 'audit-test'
        };
        try {
            const result = await runCodexResponsesInference({}, { accessToken: 'secret', accountId: 'account' }, body, {
                timeoutMs: 1000,
                createAgent: async () => ({ agent: { destroy: () => {} }, proxy: '' }),
                requestImpl,
                protocolAuditPath: auditPath,
                protocolAuditMode: 'full'
            });
            assert.equal(result.ok, true);
            assert.deepEqual(JSON.parse(sentBodies[0]), body);
            const allRecords = (await fs.readFile(auditPath, 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
            const records = allRecords.filter(record => record.event !== 'transport');
            assert.equal(records.length, 2);
            assert.equal(records[0].event, 'request');
            assert.deepEqual(records[0].requestBody, body);
            assert.equal(JSON.stringify(allRecords).includes('secret'), false);
            assert.ok(allRecords.some(record => record.event === 'transport' && record.stage === 'attempt_finished'));
            assert.equal(records[1].event, 'response');
            assert.equal(records[1].usage.input_tokens_details.cached_tokens, 64);
        } finally {
            await fs.rm(tempDir, { recursive: true, force: true });
        }
    });

    it('preserves the Codex exec custom-tool grammar on the Responses wire', () => {
        const request = buildCodexResponsesRequest({ model: 'gpt-5.6-luna' }, {
            instructions: 'native Codex instructions',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'inspect it' }] }],
            tools: [{
                type: 'custom',
                name: 'exec',
                description: 'Run JavaScript code to orchestrate/compose tool calls',
                format: {
                    type: 'grammar',
                    syntax: 'lark',
                    definition: CODE_MODE_FREEFORM_GRAMMAR
                },
                parameters: {
                    type: 'object',
                    required: ['input'],
                    properties: { input: { type: 'string' } },
                    additionalProperties: false
                }
            }]
        });
        assert.deepEqual(request.tools[0], {
            type: 'custom',
            name: 'exec',
            description: 'Run JavaScript code to orchestrate/compose tool calls',
            format: {
                type: 'grammar',
                syntax: 'lark',
                definition: CODE_MODE_FREEFORM_GRAMMAR
            }
        });
    });

    it('drops response item ids at the native wire boundary like stateless Codex requests', () => {
        const items = codexResponsesInputItems([
            {
                type: 'web_search_call',
                id: 'call_1_web_search',
                status: 'completed',
                action: { type: 'search', query: 'alpha' }
            },
            {
                type: 'web_search_call',
                id: 'ws_native_1',
                status: 'completed',
                action: { type: 'search', query: 'beta' }
            },
            {
                type: 'function_call',
                call_id: 'call_1',
                name: 'web_run',
                arguments: '{}'
            }
        ]);

        assert.equal(items[0].id, undefined);
        assert.equal(items[1].id, undefined);
        assert.equal(items[2].call_id, 'call_1');
    });

    it('hydrates compact AILIS tool search history with native loadable tool specs', () => {
        const nativeTools = [{
            type: 'function',
            name: 'transcribe_audio',
            description: 'Transcribe audio.',
            strict: true,
            parameters: {
                type: 'object',
                properties: { path: { type: 'string' } },
                required: ['path'],
                additionalProperties: false
            }
        }];
        const items = codexResponsesInputItems([{
            type: 'tool_search_output',
            call_id: 'call_search',
            status: 'completed',
            execution: 'client',
            tools: [{
                id: 'transcribe_audio',
                name: 'transcribe_audio',
                required: ['path'],
                properties: ['path'],
                spec_ref: 'tool_registry:transcribe_audio'
            }]
        }], nativeTools);

        assert.equal(items[0].tools.length, 1);
        assert.deepEqual(items[0].tools[0], nativeTools[0]);
        assert.equal(Object.hasOwn(items[0].tools[0], 'spec_ref'), false);
    });

    it('projects AILIS web viewport extensions onto standard Responses actions', () => {
        const source = {
            type: 'web_search_call',
            id: 'call_1_open_page',
            status: 'completed',
            action: {
                type: 'open_page',
                url: 'https://example.com',
                ref_id: 'turn0search0',
                lineno: 301
            }
        };
        const [wire] = codexResponsesInputItems([source]);

        assert.deepEqual(wire.action, {
            type: 'open_page',
            url: 'https://example.com'
        });
        assert.equal(source.action.lineno, 301);
        assert.equal(source.action.ref_id, 'turn0search0');
    });

    it('compiles optional strict tool arguments as required nullable wire fields', () => {
        const request = buildCodexResponsesRequest({ model: 'gpt-5.5' }, {
            instructions: 'test',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'write' }] }],
            tools: [{
                type: 'function',
                name: 'write',
                description: 'Write a file.',
                strict: true,
                parameters: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        path: { type: 'string' },
                        content: { type: 'string' },
                        encoding: { type: 'string' }
                    },
                    required: ['path']
                }
            }]
        });
        const schema = request.tools[0].parameters;

        assert.deepEqual(schema.required, ['path', 'content', 'encoding']);
        assert.equal(schema.properties.path.type, 'string');
        assert.equal(schema.properties.content.anyOf.at(-1).type, 'null');
        assert.equal(schema.properties.encoding.anyOf.at(-1).type, 'null');
    });

    it('keeps stable prompt cache keys for the same prefix and tool surface', () => {
        const first = buildCodexResponsesRequest({ model: 'gpt-5.5' }, {
            instructions: 'stable prefix',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'A' }] }],
            tools: visibleTools
        });
        const second = buildCodexResponsesRequest({ model: 'gpt-5.5' }, {
            instructions: 'stable prefix',
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'B' }] }],
            tools: visibleTools
        });

        assert.equal(first.prompt_cache_key, second.prompt_cache_key);
    });

    it('parses every native function call and canonical reasoning item from SSE', () => {
        const raw = [
            'data: {"type":"response.created","response":{"id":"resp_1"}}',
            'data: {"type":"response.output_item.done","item":{"id":"rs_1","type":"reasoning","summary":[],"encrypted_content":"sealed"}}',
            'data: {"type":"response.output_item.done","item":{"id":"fc_1","type":"function_call","call_id":"call_1","name":"web_search","arguments":"{\\"query\\":\\"alpha\\"}"}}',
            'data: {"type":"response.output_item.done","item":{"id":"fc_2","type":"function_call","call_id":"call_2","name":"web_search","arguments":"{\\"query\\":\\"beta\\"}"}}',
            'data: {"type":"response.completed","response":{"id":"resp_1","usage":{"input_tokens":100,"output_tokens":20,"total_tokens":120}}}',
            'data: [DONE]'
        ].join('\n\n');
        const parsed = parseCodexResponsesSse(raw);
        const canonical = codexResponsesCanonicalItems(parsed.outputItems);
        const calls = normalizeBridgeToolCalls(
            canonical.filter((item) => item.type === 'function_call').map((item) => ({
                id: item.call_id,
                name: item.name,
                arguments: item.arguments
            }))
        );

        assert.equal(parsed.responseId, 'resp_1');
        assert.equal(canonical[0].encrypted_content, 'sealed');
        assert.deepEqual(calls.map((call) => call.id), ['call_1', 'call_2']);
        assert.deepEqual(calls.map((call) => call.arguments.query), ['alpha', 'beta']);
        assert.deepEqual(parsed.usage, {
            input_tokens: 100,
            output_tokens: 20,
            total_tokens: 120
        });
    });

    it('preserves custom apply_patch calls as freeform input', () => {
        const raw = [
            'data: {"type":"response.output_item.done","item":{"id":"ct_1","type":"custom_tool_call","call_id":"call_patch","name":"apply_patch","input":"*** Begin Patch\\n*** End Patch"}}',
            'data: {"type":"response.completed","response":{"id":"resp_patch"}}',
            'data: [DONE]'
        ].join('\n\n');
        const parsed = parseCodexResponsesSse(raw);
        const [item] = codexResponsesCanonicalItems(parsed.outputItems);
        const [call] = normalizeBridgeToolCalls([{
            id: item.call_id,
            type: 'custom',
            name: item.name,
            arguments: { input: item.input }
        }]);
        assert.equal(item.type, 'custom_tool_call');
        assert.equal(call.type, 'custom');
        assert.equal(call.arguments.input, '*** Begin Patch\n*** End Patch');
    });

    it('keeps opaque compaction items in canonical Responses history', () => {
        const [item] = codexResponsesCanonicalItems([{
            id: 'cmp_1',
            type: 'compaction',
            encrypted_content: 'opaque-continuation-memory'
        }]);

        assert.deepEqual(item, {
            id: 'cmp_1',
            type: 'compaction',
            encrypted_content: 'opaque-continuation-memory'
        });
    });

    it('parses Windows HTTPS proxy forms without changing protocol semantics', () => {
        assert.equal(parseWindowsProxyServer('127.0.0.1:7890'), 'http://127.0.0.1:7890/');
        assert.equal(
            parseWindowsProxyServer('http=127.0.0.1:8080;https=127.0.0.1:7890'),
            'http://127.0.0.1:7890/'
        );
    });

    it('constrains required decisions to the AILIS-visible tool schema', () => {
        const schema = buildCodexBridgeDecisionSchema(visibleTools, {
            toolChoice: { name: 'read_document' }
        });

        assert.equal(schema.properties.tool_calls.minItems, 1);
        assert.deepEqual(schema.properties.tool_calls.items.properties.name.enum, ['read_document']);
        assert.equal(schema.properties.tool_calls.items.properties.arguments.type, 'object');
        assert.deepEqual(schema.properties.tool_calls.items.properties.arguments.required, ['path']);
        assert.match(schema.properties.tool_calls.items.properties.arguments.description, /do not emit an empty object/i);
        assert.deepEqual(
            schema.properties.tool_calls.items.required,
            ['id', 'name', 'arguments']
        );
    });

    it('uses per-tool argument branches and preserves tools that legitimately accept empty input', () => {
        const schema = buildCodexBridgeDecisionSchema([
            ...visibleTools,
            {
                name: 'handoff_task',
                description: 'Handoff with no model-authored fields.',
                parameters: {
                    type: 'object',
                    properties: {},
                    additionalProperties: false
                }
            }
        ]);
        const branches = schema.properties.tool_calls.items.anyOf;
        const webSearch = branches.find((branch) => branch.properties.name.enum[0] === 'web_search');
        const handoff = branches.find((branch) => branch.properties.name.enum[0] === 'handoff_task');

        assert.deepEqual(webSearch.properties.arguments.required, ['query']);
        assert.deepEqual(handoff.properties.arguments.properties, {});
        assert.match(handoff.properties.arguments.description, /empty object is allowed/i);
    });

    it('compiles optional and minProperties fields into the Codex structured-output subset', () => {
        const schema = buildCodexBridgeDecisionSchema([{
            name: 'web_run',
            parameters: {
                type: 'object',
                minProperties: 1,
                properties: {
                    search_query: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            required: ['q'],
                            properties: {
                                q: { type: 'string', minLength: 1 },
                                recency: { type: 'integer', minimum: 0 }
                            },
                            additionalProperties: false
                        }
                    },
                    open: { type: 'array', items: { type: 'string' } }
                },
                additionalProperties: false
            }
        }]);
        const argumentsSchema = schema.properties.tool_calls.items.properties.arguments;

        assert.equal(argumentsSchema.minProperties, undefined);
        assert.equal(argumentsSchema.anyOf.length, 2);
        assert.deepEqual(argumentsSchema.anyOf[0].required, ['search_query', 'open']);
        assert.equal(argumentsSchema.anyOf[0].properties.search_query.type, 'array');
        assert.equal(argumentsSchema.anyOf[0].properties.open.anyOf[1].type, 'null');
        assert.match(argumentsSchema.anyOf[0].properties.open.anyOf[1].description, /Prefer null unless/i);
        assert.deepEqual(argumentsSchema.anyOf[0].properties.search_query.items.required, ['q', 'recency']);
        assert.equal(
            argumentsSchema.anyOf[0].properties.search_query.items.properties.recency.anyOf[1].type,
            'null'
        );
    });

    it('repairs incomplete array items and object anyOf requirements for dynamic tools', () => {
        const schema = buildCodexBridgeDecisionSchema([{
            name: 'paper_lookup',
            parameters: {
                type: 'object',
                anyOf: [
                    { required: ['title'] },
                    { required: ['author'] }
                ],
                properties: {
                    title: { type: 'string' },
                    author: { type: 'string' },
                    queries: { type: 'array' },
                    mode: { enum: ['exact', 'fuzzy'] }
                },
                additionalProperties: false
            }
        }]);
        const argumentsSchema = schema.properties.tool_calls.items.properties.arguments;

        assert.equal(argumentsSchema.type, 'object');
        assert.equal(argumentsSchema.anyOf, undefined);
        assert.deepEqual(argumentsSchema.required, ['title', 'author', 'queries', 'mode']);
        assert.equal(argumentsSchema.properties.title.anyOf[0].type, 'string');
        assert.equal(argumentsSchema.properties.author.anyOf[1].type, 'null');
        assert.equal(argumentsSchema.properties.queries.anyOf[0].items.type, 'string');
        assert.equal(argumentsSchema.properties.mode.anyOf[0].type, 'string');
    });

    it('preserves type-scrambled fields as model-selected JSON scalars', () => {
        const schema = buildCodexBridgeDecisionSchema([{
            name: 'search_holiday',
            parameters: {
                type: 'object',
                properties: {
                    holiday_name: {
                        description: 'Name of the holiday'
                    },
                    year: {
                        description: 'Optional year to search'
                    }
                },
                required: ['holiday_name']
            }
        }]);
        const argumentsSchema = schema.properties.tool_calls.items.properties.arguments;

        assert.deepEqual(
            argumentsSchema.properties.holiday_name.anyOf.map((branch) => branch.type),
            ['string', 'number', 'boolean']
        );
        assert.deepEqual(
            argumentsSchema.properties.year.anyOf.map((branch) => branch.type),
            ['string', 'number', 'boolean', 'null']
        );
        assert.match(
            argumentsSchema.properties.year.anyOf.at(-1).description,
            /runtime context and plausible defaults are not evidence/i
        );
    });

    it('serializes AILIS-owned messages, tool history, and tool contracts into one inference', () => {
        const prompt = buildCodexBridgePrompt([
            { role: 'system', content: 'AILIS system prompt' },
            {
                role: 'assistant',
                content: '',
                toolCalls: [{ id: 'call_1', name: 'web_search', arguments: { query: 'test' } }]
            },
            { role: 'tool', toolCallId: 'call_1', content: '{"results":["evidence"]}' }
        ], visibleTools, {});

        assert.match(prompt, /AILIS, not Codex, owns context, memory, tool execution/);
        assert.match(prompt, /Do not call or simulate any Codex tool/);
        assert.match(prompt, /AILIS system prompt/);
        assert.match(prompt, /call_1/);
        assert.match(prompt, /evidence/);
        assert.match(prompt, /read_document/);
        assert.match(prompt, /Never emit an empty object/);
        assert.match(prompt, /Do not fill optional fields from runtime dates/i);
        assert.match(prompt, /copy the exact literal text into the first lookup/i);
    });

    it('sends image bytes through native app-server image input instead of embedding base64 in the prompt', async () => {
        const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ailis-codex-vision-'));
        try {
            const dataUrl = `data:image/png;base64,${Buffer.from('not-a-real-png-but-valid-bytes').toString('base64')}`;
            const messages = [{
                role: 'user',
                content: [
                    { type: 'text', text: 'Describe this image.' },
                    { type: 'image_url', image_url: { url: dataUrl }, detail: 'high' }
                ]
            }];
            const prompt = buildCodexBridgePrompt(messages, [], {});
            const input = await buildCodexBridgeTurnInput({ prompt, messages, workspace });

            assert.doesNotMatch(prompt, /bm90LWEtcmVhbC1wbmc/);
            assert.match(prompt, /image_attachment/);
            assert.equal(input[0].type, 'text');
            assert.equal(input[1].type, 'localImage');
            assert.equal(input[1].detail, 'high');
            assert.equal(path.dirname(input[1].path), workspace);
            assert.equal((await fs.stat(input[1].path)).isFile(), true);
        } finally {
            await fs.rm(workspace, { recursive: true, force: true });
        }
    });

    it('rejects Codex harness activity while accepting reasoning and the final model message', () => {
        const audit = parseCodexJsonlEvents([
            JSON.stringify({ type: 'item.completed', item: { id: 'r1', type: 'reasoning' } }),
            JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message' } }),
            JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 4 } }),
            JSON.stringify({ type: 'item.started', item: { id: 'c1', type: 'command_execution' } })
        ].join('\n'));

        assert.deepEqual(audit.usage, { input_tokens: 10, output_tokens: 4 });
        assert.deepEqual(audit.contamination, [{
            eventType: 'item.started',
            itemType: 'command_execution',
            itemId: 'c1'
        }]);
    });

    it('audits app-server turns as model-only and records server-side callbacks as contamination', () => {
        const audit = parseCodexAppServerNotifications([
            {
                method: 'item/completed',
                params: { item: { id: 'u1', type: 'userMessage', content: [] } }
            },
            {
                method: 'item/completed',
                params: { item: { id: 'r1', type: 'reasoning', summary: [], content: [] } }
            },
            {
                method: 'item/completed',
                params: { item: { id: 'm1', type: 'agentMessage', text: '{"content":"OK"}' } }
            },
            {
                method: 'thread/tokenUsage/updated',
                params: { tokenUsage: { last: { inputTokens: 42, outputTokens: 7 } } }
            }
        ], [{ id: 9, method: 'item/tool/call' }]);

        assert.equal(audit.agentText, '{"content":"OK"}');
        assert.deepEqual(audit.usage, { inputTokens: 42, outputTokens: 7 });
        assert.deepEqual(audit.contamination, [{
            method: 'item/tool/call',
            requestId: 9,
            itemType: 'server_request'
        }]);
    });

    it('normalizes bridge decisions to the existing AILIS provider contract', () => {
        const calls = normalizeBridgeToolCalls([
            {
                id: 'bridge_1',
                name: 'web_search',
                arguments: {
                    query: 'GAIA',
                    recency: null,
                    domains: [],
                    nested: { optional: null },
                    artifactHandle: {}
                }
            }
        ]);

        assert.equal(calls[0].id, 'bridge_1');
        assert.equal(calls[0].name, 'web_search');
        assert.deepEqual(calls[0].arguments, { query: 'GAIA' });
        assert.equal(calls[0].rawArguments, '{"query":"GAIA"}');
        assert.equal(calls[0].provider, 'codex-model-bridge');
    });

    it('removes the ephemeral Codex backend cwd from AILIS tool arguments', () => {
        const ephemeralWorkspace = path.join(os.tmpdir(), 'ailis-codex-model-bridge-test', 'workspace');
        const calls = normalizeBridgeToolCalls([
            {
                id: 'bridge_exec',
                name: 'exec',
                arguments: {
                    command: 'python',
                    args: ['script.py'],
                    workdir: ephemeralWorkspace
                }
            },
            {
                id: 'bridge_read',
                name: 'read_document',
                arguments: {
                    path: 'F:\\workspace\\report.docx',
                    cwd: 'F:\\workspace'
                }
            }
        ], { ephemeralWorkspace });

        assert.deepEqual(calls[0].arguments, {
            command: 'python',
            args: ['script.py']
        });
        assert.equal(calls[1].arguments.cwd, 'F:\\workspace');
    });

    it('maps app-server token usage into the existing provider usage contract', () => {
        assert.deepEqual(normalizeCodexUsage({
            totalTokens: 100,
            inputTokens: 70,
            cachedInputTokens: 20,
            outputTokens: 30,
            reasoningOutputTokens: 12
        }), {
            prompt_tokens: 70,
            completion_tokens: 30,
            total_tokens: 100,
            prompt_tokens_details: { cached_tokens: 20 },
            completion_tokens_details: { reasoning_tokens: 12 }
        });
    });

    it('maps Responses API nested cache usage into the existing provider usage contract', () => {
        assert.deepEqual(normalizeCodexUsage({
            total_tokens: 100,
            input_tokens: 70,
            input_tokens_details: { cached_tokens: 24 },
            output_tokens: 30,
            output_tokens_details: { reasoning_tokens: 14 }
        }), {
            prompt_tokens: 70,
            completion_tokens: 30,
            total_tokens: 100,
            prompt_tokens_details: { cached_tokens: 24 },
            completion_tokens_details: { reasoning_tokens: 14 }
        });
    });

    it('registers ChatGPT OAuth defaults without exposing Codex as an AILIS tool executor', () => {
        const capabilities = getProviderCapabilities({
            provider: 'codex-model-bridge',
            model: 'gpt-5.5'
        });

        assert.equal(getDefaultProviderBaseUrl('codex-model-bridge'), 'codex://chatgpt-oauth');
        assert.equal(getDefaultProviderModel('codex-model-bridge'), 'gpt-5.6-luna');
        assert.equal(capabilities.transport, 'codex-responses-native');
        assert.equal(capabilities.nativeToolCalling, true);
        assert.equal(capabilities.vision, true);
        // Test entrypoint resolution without requiring a developer's CLI installation.
        const entrypoint = fileURLToPath(import.meta.url);
        const resolved = resolveCodexEntrypoint({ codexEntrypoint: entrypoint });
        assert.equal(resolved.ok, true);
        assert.equal(resolved.entrypoint, entrypoint);
        assert.deepEqual(resolved.argsPrefix, [entrypoint]);
    });
});
