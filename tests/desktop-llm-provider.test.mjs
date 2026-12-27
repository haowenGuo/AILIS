import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
    buildAnthropicMessagesUrl,
    buildChatCompletionsUrl,
    buildGeminiGenerateContentUrl,
    buildOllamaChatUrl,
    buildResponsesCompactUrl,
    buildResponsesUrl,
    callDesktopLlmProvider,
    classifyFetchFailure,
    compactDesktopLlmProvider,
    checkDesktopLlmProvider,
    getDefaultProviderBaseUrl,
    getProviderCapabilities
} = require('../electron/desktop-llm-provider.cjs');

let server;
let serverUrl;
let receivedRequest;
const receivedRequests = [];

function readRequestBody(request) {
    return new Promise((resolve, reject) => {
        let body = '';
        request.setEncoding('utf8');
        request.on('data', (chunk) => {
            body += chunk;
        });
        request.on('end', () => resolve(body));
        request.on('error', reject);
    });
}

describe('desktop LLM provider', () => {
    before(async () => {
        server = http.createServer(async (request, response) => {
            const body = await readRequestBody(request);
            const parsedBody = body ? JSON.parse(body) : {};
            receivedRequest = {
                method: request.method,
                url: request.url,
                authorization: request.headers.authorization,
                xApiKey: request.headers['x-api-key'],
                contentType: request.headers['content-type'],
                body: parsedBody
            };
            receivedRequests.push(receivedRequest);

            if (request.url === '/api/llm/session' && request.method === 'GET') {
                response.writeHead(200, { 'content-type': 'application/json' });
                response.end(JSON.stringify({
                    ok: true,
                    token: 'signed-ailis-session',
                    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                    runtime: 'ailis-cloud'
                }));
                return;
            }

            if (request.url.endsWith('/chat/completions') && parsedBody.stream === true) {
                if (Array.isArray(parsedBody.tools) && parsedBody.tools.length) {
                    response.writeHead(200, {
                        'content-type': 'text/event-stream; charset=utf-8',
                        'cache-control': 'no-cache'
                    });
                    if (parsedBody.thinking?.type !== 'disabled') {
                        response.write('data: {"choices":[{"delta":{"role":"assistant","reasoning_content":"think "}}]}\n\n');
                        response.write('data: {"choices":[{"delta":{"reasoning_content":"before-tool"}}]}\n\n');
                    }
                    response.write('data: {"choices":[{"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"call-stream-tool","function":{"name":"task_","arguments":"{\\\"mode\\\":"}}]}}]}\n\n');
                    response.write('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"route","arguments":"\\\"chat\\\"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":5,"completion_tokens":3,"total_tokens":8}}\n\n');
                    response.end('data: [DONE]\n\n');
                    return;
                }
                response.writeHead(200, {
                    'content-type': 'text/event-stream; charset=utf-8',
                    'cache-control': 'no-cache'
                });
                response.write('data: {"choices":[{"delta":{"role":"assistant","content":"你好"}}]}\n\n');
                response.write('data: {"choices":[{"delta":{"content":" 呀"},"finish_reason":"stop"}]}\n\n');
                response.write('data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n');
                response.end('data: [DONE]\n\n');
                return;
            }

            response.writeHead(200, {
                'content-type': 'application/json'
            });
            const portableCompactionRequest = JSON.stringify(parsedBody)
                .includes('<ailis_semantic_compaction_request>');
            const portableCompactionMemory = [
                '<ailis_semantic_task_memory>',
                '## Objective',
                'Continue the original long-running task without repeating completed work.',
                '## Current state',
                'The first verified step is complete and one final verification remains.',
                '## Completed work and evidence',
                'The repository was inspected and the relevant source file was identified.',
                '## Remaining work',
                'Apply the pending change, run the focused test, and report the verified result.',
                '## Exact continuation point',
                'Open the identified source file and make the smallest safe edit.',
                '</ailis_semantic_task_memory>'
            ].join('\n');

            if (request.url === '/v1/responses/compact') {
                response.end(JSON.stringify({
                    id: 'cmp-response-1',
                    object: 'response.compaction',
                    output: [
                        ...parsedBody.input.filter((item) => item.type === 'message'),
                        {
                            id: 'cmp-item-1',
                            type: 'compaction',
                            encrypted_content: 'opaque-semantic-memory'
                        }
                    ],
                    usage: { input_tokens: 120, output_tokens: 15, total_tokens: 135 }
                }));
                return;
            }

            if (request.url === '/v1/responses') {
                if (portableCompactionRequest) {
                    response.end(JSON.stringify({
                        id: 'portable-response-1',
                        output_text: portableCompactionMemory,
                        usage: { input_tokens: 120, output_tokens: 60, total_tokens: 180 }
                    }));
                    return;
                }
                if (Array.isArray(parsedBody.tools) && parsedBody.tools.length) {
                    response.end(JSON.stringify({
                        output: [
                            {
                                type: 'function_call',
                                call_id: 'call-resp-1',
                                name: parsedBody.tools[0].name,
                                arguments: JSON.stringify({ ok: true, kind: 'tool' })
                            }
                        ],
                        usage: { total_tokens: 8 }
                    }));
                    return;
                }
                response.end(JSON.stringify({
                    output_text: parsedBody.text ? '{"ok":true,"kind":"json"}' : 'OK',
                    usage: { total_tokens: 6 }
                }));
                return;
            }

            if (request.url === '/v1/messages') {
                if (portableCompactionRequest) {
                    response.end(JSON.stringify({
                        content: [{ type: 'text', text: portableCompactionMemory }],
                        usage: { input_tokens: 120, output_tokens: 60 }
                    }));
                    return;
                }
                if (Array.isArray(parsedBody.tools) && parsedBody.tools.length) {
                    response.end(JSON.stringify({
                        content: [
                            {
                                type: 'tool_use',
                                id: 'toolu_1',
                                name: parsedBody.tools[0].name,
                                input: { ok: true, kind: 'tool' }
                            }
                        ],
                        usage: { input_tokens: 4, output_tokens: 4 }
                    }));
                    return;
                }
                response.end(JSON.stringify({
                    content: [
                        {
                            type: 'text',
                            text: parsedBody.system?.includes('JSON') ? '{"ok":true,"kind":"json"}' : 'OK'
                        }
                    ],
                    usage: { input_tokens: 4, output_tokens: 4 }
                }));
                return;
            }

            if (request.url.startsWith('/v1beta/models/gemini-demo:generateContent')) {
                if (portableCompactionRequest) {
                    response.end(JSON.stringify({
                        candidates: [{ content: { parts: [{ text: portableCompactionMemory }] } }],
                        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 60, totalTokenCount: 180 }
                    }));
                    return;
                }
                if (Array.isArray(parsedBody.tools) && parsedBody.tools.length) {
                    response.end(JSON.stringify({
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        {
                                            functionCall: {
                                                name: parsedBody.tools[0].functionDeclarations[0].name,
                                                args: { ok: true, kind: 'tool' }
                                            }
                                        }
                                    ]
                                }
                            }
                        ],
                        usageMetadata: { totalTokenCount: 8 }
                    }));
                    return;
                }
                response.end(JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    {
                                        text: parsedBody.generationConfig?.responseMimeType === 'application/json'
                                            ? '{"ok":true,"kind":"json"}'
                                            : 'OK'
                                    }
                                ]
                            }
                        }
                    ],
                    usageMetadata: { totalTokenCount: 6 }
                }));
                return;
            }

            if (request.url === '/api/chat') {
                if (parsedBody.tools?.[0]?.function?.name === 'ailis_health_echo') {
                    response.end(JSON.stringify({ done: true, message: {
                        role: 'assistant', content: '', tool_calls: [{ function: {
                            name: 'ailis_health_echo', arguments: { ok: true, kind: 'tool' }
                        } }]
                    } }));
                    return;
                }
                response.end(JSON.stringify({
                    message: {
                        role: 'assistant',
                        content: portableCompactionRequest
                            ? portableCompactionMemory
                            : parsedBody.format === 'json'
                            ? '{"ok":true,"kind":"json"}'
                            : '本地 Ollama OK'
                    },
                    prompt_eval_count: 3,
                    eval_count: 4,
                    done: true
                }));
                return;
            }

            if (portableCompactionRequest) {
                response.end(JSON.stringify({
                    choices: [{ message: { content: portableCompactionMemory } }],
                    usage: { prompt_tokens: 120, completion_tokens: 60, total_tokens: 180 }
                }));
                return;
            }

            if (Array.isArray(parsedBody.tools) && parsedBody.tools.length) {
                response.end(JSON.stringify({
                    choices: [
                        {
                            message: {
                                tool_calls: [
                                    {
                                        id: 'call-chat-1',
                                        type: 'function',
                                        function: {
                                            name: parsedBody.tools[0].function.name,
                                            arguments: JSON.stringify({ ok: true, kind: 'tool' })
                                        }
                                    }
                                ],
                                reasoning_content: 'think-before-tool',
                                content: ''
                            }
                        }
                    ],
                    usage: { total_tokens: 9 }
                }));
                return;
            }

            response.end(JSON.stringify({
                choices: [
                    {
                        message: {
                            content: parsedBody.response_format
                                ? '{"ok":true,"kind":"json"}'
                                : '[action:wave][expression:happy]你好呀'
                        }
                    }
                ],
                usage: {
                    total_tokens: 12
                }
            }));
        });

        await new Promise((resolve) => {
            server.listen(0, '127.0.0.1', resolve);
        });
        const address = server.address();
        serverUrl = `http://127.0.0.1:${address.port}`;
    });

    after(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    it('calls an OpenAI-compatible chat completions endpoint', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            messages: [
                { role: 'system', content: 'persona' },
                { role: 'user', content: '你好' }
            ],
            temperature: 0.7
        });

        assert.equal(result.ok, true);
        assert.equal(result.content, '[action:wave][expression:happy]你好呀');
        assert.equal(result.model, 'demo-model');
        assert.equal(receivedRequest.method, 'POST');
        assert.equal(receivedRequest.url, '/v1/chat/completions');
        assert.equal(receivedRequest.authorization, 'Bearer test-secret-key');
        assert.equal(receivedRequest.contentType, 'application/json');
        assert.equal(receivedRequest.body.model, 'demo-model');
        assert.equal(receivedRequest.body.temperature, 0.7);
        assert.deepEqual(receivedRequest.body.messages, [
            { role: 'system', content: 'persona' },
            { role: 'user', content: '你好' }
        ]);
        assert.equal(JSON.stringify(result).includes('test-secret-key'), false);
    });

    it('preserves developer roles in chat and canonical inputs on the actual request body', async () => {
        const messages = [
            { role: 'system', content: 'Fixed system rules.' },
            { role: 'developer', content: '<memory_context>Historical background.</memory_context>' },
            { role: 'developer', content: '<permissions instructions>Current host permissions.</permissions instructions>' },
            { role: 'user', content: 'Continue.' }
        ];
        for (const provider of ['openai-compatible']) {
            for (const canonical of [false, true]) {
                const request = canonical ? {
                    instructions: messages[0].content,
                    input: messages.slice(1).map(message => ({
                        type: 'message', role: message.role,
                        content: [{ type: 'input_text', text: message.content }]
                    }))
                } : { messages };
                const result = await callDesktopLlmProvider({
                    provider,
                    baseUrl: `${serverUrl}${provider === 'ailis-cloud' ? '/api/llm/v1' : '/v1'}`,
                    apiKey: 'test-secret-key',
                    model: 'demo-model',
                    timeoutMs: 5000
                }, request);
                assert.equal(result.ok, true, `${provider}, canonical=${canonical}`);
                assert.deepEqual(receivedRequest.body.messages, messages);
            }
        }
    });

    it('adapts DeepSeek developer roles without promoting recalled memory to system', async () => {
        const messages = [
            { role: 'system', content: 'Fixed rules.' },
            { role: 'developer', content: '<permissions instructions>Host permissions.</permissions instructions>' },
            { role: 'developer', content: '<memory_context>Old assistant claim.</memory_context>' },
            { role: 'developer', content: '<ailis_semantic_task_memory schema="v1">Summary.</ailis_semantic_task_memory>' },
            { role: 'user', content: 'Current request.' }
        ];
        const result = await callDesktopLlmProvider({
            provider: 'deepseek', baseUrl: `${serverUrl}/v1`,
            model: 'deepseek-v4-flash', apiKey: 'test-key', timeoutMs: 5000
        }, { messages });
        assert.equal(result.ok, true);
        assert.deepEqual(receivedRequest.body.messages.map(m => m.role), ['system', 'system', 'user', 'user', 'user']);
        assert.deepEqual(receivedRequest.body.messages.map(m => m.content), messages.map(m => m.content));
        assert.deepEqual(messages.map(m => m.role), ['system', 'developer', 'developer', 'developer', 'user']);
        const { projectChatRole } = require('../electron/ailis-provider-role-policy.cjs');
        assert.equal(projectChatRole(messages[1], { provider: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1' }), 'system');
        assert.equal(projectChatRole(messages[1], { provider: 'openai-compatible', baseUrl: 'https://api.deepseek.com.example.org' }), 'developer');
    });

    it('streams OpenAI-compatible text deltas without changing the final result', async () => {
        const deltas = [];
        const result = await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-chat',
            timeoutMs: 5000
        }, {
            messages: [
                { role: 'system', content: 'persona' },
                { role: 'user', content: '你好' }
            ],
            onTextDelta: (delta) => deltas.push(delta)
        });

        assert.equal(result.ok, true);
        assert.equal(result.content, '你好 呀');
        assert.deepEqual(deltas, ['你好', ' 呀']);
        assert.equal(result.usage.total_tokens, 7);
        assert.equal(receivedRequest.body.stream, true);
        assert.deepEqual(receivedRequest.body.stream_options, { include_usage: true });
    });

    it('uses AILIS Cloud without a user API key and keeps streaming tool calls compatible', async () => {
        const before = receivedRequests.length;
        const result = await callDesktopLlmProvider({
            provider: 'ailis-cloud',
            baseUrl: `${serverUrl}/api/llm/v1`,
            model: 'ailis-cloud',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: 'route this turn' }],
            tools: [{
                name: 'task_route',
                description: 'Route this turn.',
                parameters: {
                    type: 'object',
                    required: ['mode'],
                    properties: { mode: { type: 'string', enum: ['chat', 'execute'] } }
                }
            }],
            toolChoice: { name: 'task_route' },
            onTextDelta: () => {}
        });

        const cloudRequests = receivedRequests.slice(before);
        assert.equal(result.ok, true);
        assert.equal(result.provider, 'ailis-cloud');
        assert.equal(result.toolCalls[0].name, 'task_route');
        assert.equal(cloudRequests[0].url, '/api/llm/session');
        assert.equal(cloudRequests[1].url, '/api/llm/v1/chat/completions');
        assert.equal(cloudRequests[1].authorization, 'Bearer signed-ailis-session');
    });

    it('preserves developer memory and permission roles through the cloud adapter', async () => {
        const messages = [
            { role: 'system', content: 'Fixed system rules.' },
            { role: 'developer', content: '<memory_context>Historical background.</memory_context>' },
            { role: 'developer', content: '<permissions instructions>Host permissions.</permissions instructions>' },
            { role: 'user', content: 'Continue.' }
        ];
        for (const canonical of [false, true]) {
            const result = await callDesktopLlmProvider({
                provider: 'ailis-cloud', baseUrl: `${serverUrl}/api/llm/v1`,
                model: 'ailis-cloud', timeoutMs: 5000
            }, canonical ? {
                instructions: messages[0].content,
                input: messages.slice(1).map(message => ({
                    type: 'message', role: message.role,
                    content: [{ type: 'input_text', text: message.content }]
                }))
            } : { messages });
            assert.equal(result.ok, true);
            assert.deepEqual(receivedRequest.body.messages, messages);
        }
    });

    it('assembles OpenAI-compatible native tool calls from streamed deltas', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-chat',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: 'route this turn' }],
            tools: [{
                name: 'task_route',
                description: 'Route this turn.',
                parameters: {
                    type: 'object',
                    required: ['mode'],
                    properties: { mode: { type: 'string', enum: ['chat', 'execute'] } }
                }
            }],
            toolChoice: { name: 'task_route' },
            onTextDelta: () => {}
        });

        assert.equal(result.ok, true);
        assert.equal(result.toolCalls.length, 1);
        assert.equal(result.toolCalls[0].name, 'task_route');
        assert.deepEqual(result.toolCalls[0].arguments, { mode: 'chat' });
        assert.deepEqual(result.providerMessage, {
            reasoning_content: 'think before-tool'
        });
        assert.equal(receivedRequest.body.stream, true);
    });

    it('round-trips empty reasoning_content after a DeepSeek thinking-disabled tool call', async () => {
        const first = await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-v4-flash',
            timeoutMs: 5000
        }, {
            thinking: { type: 'disabled' },
            messages: [{ role: 'user', content: 'route this turn' }],
            tools: [{
                name: 'task_route',
                description: 'Route this turn.',
                parameters: {
                    type: 'object',
                    required: ['mode'],
                    properties: { mode: { type: 'string', enum: ['chat', 'execute'] } }
                }
            }],
            toolChoice: 'auto',
            onTextDelta: () => {}
        });

        assert.equal(first.ok, true);
        assert.deepEqual(first.providerMessage, { reasoning_content: '' });

        await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-v4-flash',
            timeoutMs: 5000
        }, {
            messages: [{
                role: 'assistant',
                content: '',
                providerMetadata: first.providerMessage,
                toolCalls: [{
                    id: first.toolCalls[0].id,
                    type: 'function',
                    function: {
                        name: first.toolCalls[0].name,
                        arguments: JSON.stringify(first.toolCalls[0].arguments)
                    }
                }]
            }, {
                role: 'tool',
                toolCallId: first.toolCalls[0].id,
                content: '{"ok":true}'
            }, {
                role: 'user',
                content: 'continue'
            }]
        });

        assert.equal(
            Object.prototype.hasOwnProperty.call(receivedRequest.body.messages[0], 'reasoning_content'),
            true
        );
        assert.equal(receivedRequest.body.messages[0].reasoning_content, '');
    });

    it('round-trips DeepSeek reasoning_content for native tool-call history', async () => {
        const first = await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-v4-flash',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: 'inspect file' }],
            tools: [{
                name: 'inspect_file',
                description: 'inspect',
                parameters: { type: 'object', properties: {} }
            }]
        });

        assert.equal(first.ok, true);
        assert.equal(first.providerMessage.reasoning_content, 'think-before-tool');
        assert.equal(first.toolCalls[0].name, 'inspect_file');

        await callDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-secret',
            model: 'deepseek-v4-flash',
            timeoutMs: 5000
        }, {
            messages: [
                {
                    role: 'assistant',
                    content: '',
                    providerMetadata: first.providerMessage,
                    toolCalls: [{
                        id: 'call-chat-1',
                        type: 'function',
                        function: {
                            name: 'inspect_file',
                            arguments: JSON.stringify({ ok: true })
                        }
                    }]
                },
                {
                    role: 'tool',
                    toolCallId: 'call-chat-1',
                    content: 'Status: completed\nOutput:\n{}'
                },
                { role: 'user', content: 'continue' }
            ]
        });

        assert.equal(receivedRequest.body.messages[0].reasoning_content, 'think-before-tool');
    });

    it('does not send provider reasoning metadata to unrelated OpenAI-compatible endpoints', async () => {
        await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            messages: [
                {
                    role: 'assistant',
                    content: '',
                    providerMetadata: { reasoning_content: 'do-not-send' },
                    toolCalls: [{
                        id: 'call-chat-1',
                        type: 'function',
                        function: {
                            name: 'inspect_file',
                            arguments: '{}'
                        }
                    }]
                },
                {
                    role: 'tool',
                    toolCallId: 'call-chat-1',
                    content: 'Status: completed\nOutput:\n{}'
                },
                { role: 'user', content: 'continue' }
            ]
        });

        assert.equal(Object.prototype.hasOwnProperty.call(receivedRequest.body.messages[0], 'reasoning_content'), false);
    });

    it('accepts a full chat completions URL without duplicating the path', () => {
        assert.equal(
            buildChatCompletionsUrl('https://example.test/v1/chat/completions'),
            'https://example.test/v1/chat/completions'
        );
    });

    it('returns a config error before any network call when settings are incomplete', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            model: 'demo-model'
        }, {
            messages: [{ role: 'user', content: '你好' }]
        });

        assert.equal(result.ok, false);
        assert.equal(result.code, 'needs_config');
    });

    it('classifies low-level fetch failures as transient network errors', () => {
        const result = classifyFetchFailure(Object.assign(new Error('fetch failed'), {
            cause: { code: 'ECONNRESET', message: 'socket hang up' }
        }));

        assert.equal(result.code, 'transient_network_error');
        assert.equal(result.details.causeCode, 'ECONNRESET');
    });

    it('calls a vLLM OpenAI-compatible endpoint without requiring an API key', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'vllm',
            baseUrl: `${serverUrl}/v1`,
            model: 'demo-local-model',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: '你好' }],
            temperature: 0.2,
            parallel_tool_calls: false,
            reasoning_effort: 'low',
            max_completion_tokens: 128,
            service_tier: 'default'
        });

        assert.equal(result.ok, true);
        assert.equal(result.provider, 'vllm');
        assert.equal(result.content, '[action:wave][expression:happy]你好呀');
        assert.equal(receivedRequest.url, '/v1/chat/completions');
        assert.equal(receivedRequest.authorization, undefined);
        assert.equal(receivedRequest.body.model, 'demo-local-model');
        assert.equal(receivedRequest.body.temperature, 0.2);
        assert.equal('parallel_tool_calls' in receivedRequest.body, false);
        assert.equal('reasoning_effort' in receivedRequest.body, false);
        assert.equal('max_completion_tokens' in receivedRequest.body, false);
        assert.equal('service_tier' in receivedRequest.body, false);
    });

    it('calls an Ollama /api/chat endpoint without requiring an API key', async () => {
        assert.equal(
            buildOllamaChatUrl('http://127.0.0.1:11434'),
            'http://127.0.0.1:11434/api/chat'
        );
        assert.equal(
            buildOllamaChatUrl('http://127.0.0.1:11434/api'),
            'http://127.0.0.1:11434/api/chat'
        );
        const result = await callDesktopLlmProvider({
            provider: 'ollama',
            baseUrl: serverUrl,
            model: 'llama3.2',
            timeoutMs: 5000
        }, {
            messages: [
                { role: 'system', content: 'persona' },
                { role: 'user', content: '你好' }
            ],
            temperature: 0.3
        });

        assert.equal(result.ok, true);
        assert.equal(result.provider, 'ollama');
        assert.equal(result.content, '本地 Ollama OK');
        assert.equal(receivedRequest.url, '/api/chat');
        assert.equal(receivedRequest.authorization, undefined);
        assert.equal(receivedRequest.body.model, 'llama3.2');
        assert.equal(receivedRequest.body.stream, false);
        assert.equal(receivedRequest.body.think, false);
        assert.deepEqual(receivedRequest.body.messages, [
            { role: 'system', content: 'persona' },
            { role: 'user', content: '你好' }
        ]);
        assert.equal(receivedRequest.body.options.temperature, 0.3);
    });

    it('limits Ollama output when maxTokens or max_tokens is provided', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'ollama',
            baseUrl: serverUrl,
            model: 'qwen3.5:4b',
            timeoutMs: 5000
        }, {
            messages: [
                { role: 'user', content: 'OK' }
            ],
            temperature: 0,
            maxTokens: 16
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/api/chat');
        assert.equal(receivedRequest.body.think, false);
        assert.equal(receivedRequest.body.options.num_predict, 16);

        const snakeCaseResult = await callDesktopLlmProvider({
            provider: 'ollama',
            baseUrl: serverUrl,
            model: 'qwen3.5:4b',
            timeoutMs: 5000
        }, {
            messages: [
                { role: 'user', content: 'OK' }
            ],
            temperature: 0,
            max_tokens: 24
        });

        assert.equal(snakeCaseResult.ok, true);
        assert.equal(receivedRequest.body.options.num_predict, 24);
    });

    it('passes image inputs through as OpenAI-compatible content parts', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: '请看这张截图。' },
                        {
                            type: 'image_url',
                            image_url: {
                                url: 'data:image/png;base64,AAAA'
                            }
                        }
                    ]
                }
            ]
        });

        assert.equal(result.ok, true);
        assert.deepEqual(receivedRequest.body.messages, [
            {
                role: 'user',
                content: [
                    { type: 'text', text: '请看这张截图。' },
                    {
                        type: 'image_url',
                        image_url: {
                            url: 'data:image/png;base64,AAAA'
                        }
                    }
                ]
            }
        ]);
    });

    it('passes response_format for OpenAI-compatible JSON mode', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            jsonMode: true,
            messages: [{ role: 'user', content: 'Return JSON.' }]
        });

        assert.equal(result.ok, true);
        assert.equal(result.content, '{"ok":true,"kind":"json"}');
        assert.deepEqual(receivedRequest.body.response_format, { type: 'json_object' });
    });

    it('passes low-latency reasoning controls for OpenAI-compatible requests when explicitly provided', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: 'Return OK.' }],
            temperature: 0,
            reasoning_effort: 'minimal',
            thinking: { type: 'disabled' },
            max_tokens: 2048,
            parallel_tool_calls: true
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.body.temperature, 0);
        assert.equal(receivedRequest.body.reasoning_effort, 'minimal');
        assert.deepEqual(receivedRequest.body.thinking, { type: 'disabled' });
        assert.equal(receivedRequest.body.max_tokens, 2048);
        assert.equal(receivedRequest.body.parallel_tool_calls, true);
    });

    it('passes tool_choice none while preserving tool schemas for finalization', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            messages: [{ role: 'user', content: 'Finalize from current evidence.' }],
            tools: [{
                name: 'web_fetch',
                description: 'Fetch a page.',
                parameters: {
                    type: 'object',
                    properties: { url: { type: 'string' } },
                    required: ['url'],
                    additionalProperties: false
                }
            }],
            toolChoice: 'none'
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.body.tool_choice, 'none');
        assert.equal(receivedRequest.body.tools[0].function.name, 'web_fetch');
    });

    it('extracts OpenAI-compatible native tool calls', async () => {
        const result = await callDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'test-secret-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            tools: [
                {
                    name: 'demo_tool',
                    description: 'demo',
                    parameters: {
                        type: 'object',
                        properties: {
                            ok: { type: 'boolean' }
                        }
                    }
                }
            ],
            toolChoice: { name: 'demo_tool', required: true },
            messages: [{ role: 'user', content: 'Use tool.' }]
        });

        assert.equal(result.ok, true);
        assert.equal(result.nativeToolCalls, true);
        assert.equal(result.toolCalls[0].name, 'demo_tool');
        assert.deepEqual(result.toolCalls[0].arguments, { ok: true, kind: 'tool' });
    });

    it('supports OpenAI Responses adapter request and function-call extraction', async () => {
        assert.equal(buildResponsesUrl(`${serverUrl}/v1`), `${serverUrl}/v1/responses`);
        const result = await callDesktopLlmProvider({
            provider: 'openai-responses',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'openai-test-key',
            model: 'gpt-demo',
            timeoutMs: 5000
        }, {
            tools: [{ name: 'demo_tool', description: 'demo', parameters: { type: 'object' } }],
            toolChoice: { name: 'demo_tool', required: true },
            messages: [
                { role: 'system', content: 'system' },
                { role: 'user', content: 'Use tool.' }
            ]
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/v1/responses');
        assert.equal(receivedRequest.authorization, 'Bearer openai-test-key');
        assert.equal(receivedRequest.body.instructions, 'system');
        assert.equal(result.toolCalls[0].name, 'demo_tool');
    });

    it('uses portable semantic compaction by default while preserving the original request prefix', async () => {
        const originalInput = [
            {
                type: 'message',
                role: 'user',
                content: [{ type: 'input_text', text: 'Long-running task.' }]
            },
            {
                type: 'function_call',
                call_id: 'call-compact-1',
                name: 'demo_tool',
                arguments: '{"path":"source.txt"}'
            },
            {
                type: 'function_call_output',
                call_id: 'call-compact-1',
                output: 'source inspected'
            }
        ];
        const result = await compactDesktopLlmProvider({
            provider: 'openai-responses',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'openai-test-key',
            model: 'gpt-demo',
            timeoutMs: 5000
        }, {
            instructions: 'stable instructions',
            prompt_cache_key: 'portable-compact-test',
            reasoning_effort: 'xhigh',
            parallel_tool_calls: true,
            tools: [{ name: 'demo_tool', description: 'demo', parameters: { type: 'object' } }],
            input: originalInput
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/v1/responses');
        assert.equal(receivedRequest.body.instructions, 'stable instructions');
        assert.equal(receivedRequest.body.prompt_cache_key, 'portable-compact-test');
        assert.equal(receivedRequest.body.reasoning.effort, 'xhigh');
        assert.equal(receivedRequest.body.parallel_tool_calls, true);
        assert.equal(receivedRequest.body.tool_choice, 'none');
        assert.equal(receivedRequest.body.input.length, originalInput.length + 1);
        assert.deepEqual(receivedRequest.body.input.slice(0, originalInput.length), originalInput);
        assert.match(JSON.stringify(receivedRequest.body.input.at(-1)), /ailis_semantic_compaction_request/);
        assert.equal(result.providerMessage.transport, 'portable_semantic_summary');
        assert.equal(result.providerMessage.opaque, false);
        assert.equal(result.outputItems[0].role, 'developer');
        assert.match(JSON.stringify(result.outputItems[0]), /ailis_semantic_task_memory/);
        assert.deepEqual(result.outputItems.at(-1), originalInput[0]);
    });

    it('runs the same portable semantic compaction flow through DeepSeek chat completions', async () => {
        const result = await compactDesktopLlmProvider({
            provider: 'deepseek',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'deepseek-test-key',
            model: 'deepseek-chat',
            timeoutMs: 5000
        }, {
            instructions: 'stable task instructions',
            tools: [{ name: 'demo_tool', description: 'demo', parameters: { type: 'object' } }],
            input: [
                {
                    type: 'message',
                    role: 'user',
                    content: [{ type: 'input_text', text: 'Keep this exact current request.' }]
                },
                {
                    type: 'function_call',
                    call_id: 'call-ds-compact-1',
                    name: 'demo_tool',
                    arguments: '{"path":"source.txt"}'
                },
                {
                    type: 'function_call_output',
                    call_id: 'call-ds-compact-1',
                    output: 'source inspected'
                }
            ]
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/v1/chat/completions');
        assert.equal(receivedRequest.body.tool_choice, 'none');
        assert.deepEqual(receivedRequest.body.messages.slice(0, 4).map((message) => message.role), [
            'system',
            'user',
            'assistant',
            'tool'
        ]);
        assert.match(receivedRequest.body.messages.at(-1).content, /ailis_semantic_compaction_request/);
        assert.equal(result.providerMessage.transport, 'portable_semantic_summary');
        assert.match(JSON.stringify(result.outputItems[0]), /Apply the pending change/);
        assert.match(JSON.stringify(result.outputItems.at(-1)), /Keep this exact current request/);
    });

    it('can explicitly request OpenAI native opaque compaction as an optional optimization', async () => {
        assert.equal(buildResponsesCompactUrl(`${serverUrl}/v1`), `${serverUrl}/v1/responses/compact`);
        assert.equal(buildResponsesCompactUrl(`${serverUrl}/v1/responses`), `${serverUrl}/v1/responses/compact`);
        const result = await compactDesktopLlmProvider({
            provider: 'openai-responses',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'openai-test-key',
            model: 'gpt-demo',
            timeoutMs: 5000
        }, {
            compactionMode: 'native',
            instructions: 'stable instructions',
            prompt_cache_key: 'semantic-compact-test',
            input: [
                {
                    type: 'message',
                    role: 'user',
                    content: [{ type: 'input_text', text: 'Long-running task.' }]
                }
            ]
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/v1/responses/compact');
        assert.equal(receivedRequest.authorization, 'Bearer openai-test-key');
        assert.equal(receivedRequest.body.instructions, 'stable instructions');
        assert.equal(receivedRequest.body.prompt_cache_key, 'semantic-compact-test');
        assert.deepEqual(receivedRequest.body.tools, []);
        assert.equal(receivedRequest.body.parallel_tool_calls, true);
        assert.equal(result.outputItems.at(-1).type, 'compaction');
        assert.equal(result.outputItems.at(-1).encrypted_content, 'opaque-semantic-memory');
    });

    it('supports Anthropic adapter request and tool-use extraction', async () => {
        assert.equal(buildAnthropicMessagesUrl(`${serverUrl}/v1`), `${serverUrl}/v1/messages`);
        const result = await callDesktopLlmProvider({
            provider: 'anthropic',
            baseUrl: serverUrl,
            apiKey: 'anthropic-test-key',
            model: 'claude-demo',
            timeoutMs: 5000
        }, {
            tools: [{ name: 'demo_tool', description: 'demo', parameters: { type: 'object' } }],
            toolChoice: { name: 'demo_tool', required: true },
            messages: [
                { role: 'system', content: 'system' },
                { role: 'user', content: 'Use tool.' }
            ]
        });

        assert.equal(result.ok, true);
        assert.equal(receivedRequest.url, '/v1/messages');
        assert.equal(receivedRequest.xApiKey, 'anthropic-test-key');
        assert.equal(receivedRequest.body.system, 'system');
        assert.equal(result.toolCalls[0].name, 'demo_tool');
    });

    it('supports Gemini adapter request and functionCall extraction', async () => {
        assert.equal(
            buildGeminiGenerateContentUrl(`${serverUrl}/v1beta`, 'gemini-demo', 'gemini-test-key'),
            `${serverUrl}/v1beta/models/gemini-demo:generateContent?key=gemini-test-key`
        );
        const result = await callDesktopLlmProvider({
            provider: 'gemini',
            baseUrl: `${serverUrl}/v1beta`,
            apiKey: 'gemini-test-key',
            model: 'gemini-demo',
            timeoutMs: 5000
        }, {
            tools: [{ name: 'demo_tool', description: 'demo', parameters: { type: 'object' } }],
            toolChoice: { name: 'demo_tool', required: true },
            messages: [
                { role: 'system', content: 'system' },
                { role: 'user', content: 'Use tool.' }
            ]
        });

        assert.equal(result.ok, true);
        assert.ok(receivedRequest.url.startsWith('/v1beta/models/gemini-demo:generateContent'));
        assert.deepEqual(receivedRequest.body.systemInstruction, { parts: [{ text: 'system' }] });
        assert.equal(result.toolCalls[0].name, 'demo_tool');
    });

    it('runs provider health checks without exposing API keys', async () => {
        const result = await checkDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'secret-health-key',
            model: 'demo-model',
            timeoutMs: 5000
        }, {
            includeVision: false
        });

        assert.equal(result.ok, true);
        assert.equal(result.checks.basic.ok, true);
        assert.equal(result.checks.json.ok, true);
        assert.equal(result.checks.toolCalling.ok, true);
        assert.equal(JSON.stringify(result).includes('secret-health-key'), false);
    });

    it('can force a real image-input health check for an explicitly configured auxiliary model', async () => {
        const requestStart = receivedRequests.length;
        const result = await checkDesktopLlmProvider({
            provider: 'openai-compatible',
            baseUrl: `${serverUrl}/v1`,
            apiKey: 'auxiliary-vision-key',
            model: 'vendor-custom-multimodal-model',
            timeoutMs: 5000
        }, {
            includeToolCall: false,
            includeVision: true,
            forceVision: true
        });

        assert.equal(result.checks.vision.ok, true);
        assert.ok(
            receivedRequests.slice(requestStart).some((entry) =>
                entry.body.messages?.some((message) =>
                    Array.isArray(message.content) &&
                    message.content.some((part) => part?.type === 'image_url')
                )
            )
        );
        assert.equal(JSON.stringify(result).includes('auxiliary-vision-key'), false);
    });

    it('probes native tool support on the selected Ollama model', async () => {
        const result = await checkDesktopLlmProvider({
            provider: 'ollama',
            baseUrl: serverUrl,
            model: 'llama3.2',
            timeoutMs: 5000
        }, {
            includeVision: false
        });

        assert.equal(result.ok, true);
        assert.equal(result.checks.basic.ok, true);
        assert.equal(result.checks.json.ok, true);
        assert.equal(result.checks.toolCalling.ok, true);
        assert.equal(receivedRequest.body.tools[0].function.name, 'ailis_health_echo');
    });

    it('reports model capability heuristics', () => {
        const caps = getProviderCapabilities({
            provider: 'gemini',
            model: 'gemini-2.0-flash'
        });
        assert.equal(caps.nativeToolCalling, true);
        assert.equal(caps.vision, true);
        assert.equal(caps.lowLatency, true);
    });

    it('keeps OpenAI-compatible preset providers distinct while using chat completions', () => {
        const providers = [
            ['doubao', 'https://ark.cn-beijing.volces.com/api/v3'],
            ['deepseek', 'https://api.deepseek.com'],
            ['qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
            ['kimi', 'https://api.moonshot.cn/v1'],
            ['zhipu', 'https://open.bigmodel.cn/api/paas/v4'],
            ['openrouter', 'https://openrouter.ai/api/v1']
        ];

        for (const [provider, baseUrl] of providers) {
            const caps = getProviderCapabilities({
                provider,
                model: provider === 'deepseek' ? 'deepseek-v4-flash' : 'qwen-turbo'
            });
            assert.equal(caps.provider, provider);
            assert.equal(caps.transport, 'chat-completions');
            assert.equal(getDefaultProviderBaseUrl(provider), baseUrl);
        }
    });

    it('reports local provider capabilities as model-dependent without native tool forcing', () => {
        const ollamaCaps = getProviderCapabilities({
            provider: 'ollama',
            model: 'llama3.2'
        });
        const vllmCaps = getProviderCapabilities({
            provider: 'vllm',
            model: 'Qwen/Qwen2.5-7B-Instruct'
        });

        assert.equal(ollamaCaps.chat, true);
        assert.equal(ollamaCaps.jsonMode, true);
        assert.equal(ollamaCaps.nativeToolCalling, true);
        assert.equal(vllmCaps.chat, true);
        assert.equal(vllmCaps.jsonMode, true);
        assert.equal(vllmCaps.nativeToolCalling, false);
    });
});
