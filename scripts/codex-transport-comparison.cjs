'use strict';

// Developer-only, explicitly invoked comparison. Never import this from the app.
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
    CODEX_BRIDGE_PROTOCOL_VERSION, CODEX_MODEL_BRIDGE_PROVIDER,
    DEFAULT_CODEX_MODEL, DEFAULT_CODEX_REASONING_EFFORT,
    buildCodexBridgeDecisionSchema, buildCodexBridgePrompt, buildCodexBridgeTurnInput,
    normalizeBridgeToolCalls, normalizeCodexUsage, parseCodexAppServerNotifications
} = require('../electron/codex-model-bridge.cjs');

const CODEX_HTTP_MODEL_PROVIDER = 'ailis-chatgpt-http';
const CODEX_CHATGPT_BACKEND_URL = 'https://chatgpt.com/backend-api/codex';
const CODEX_APP_SERVER_BASE_INSTRUCTIONS = [
    'You are a stateless language-model backend for the AILIS agent harness.',
    'Perform exactly one inference over the input supplied by AILIS.',
    'You have no tools, workspace task, memory, or independent agent lifecycle.',
    'Return only the response required by the supplied output schema.'
].join(' ');
const CODEX_APP_SERVER_DEVELOPER_INSTRUCTIONS = [
    'AILIS owns all context, tool selection contracts, tool execution, retries, evidence, and finalization.',
    'Never perform or simulate Codex harness actions. Decide only the next AILIS assistant response.'
].join(' ');
const CODEX_ENTRYPOINT_RELATIVE_PATH = path.join(
    'npm',
    'node_modules',
    '@openai',
    'codex',
    'bin',
    'codex.js'
);

function normalizeText(value, fallback = '') {
    if (typeof value !== 'string') {
        return fallback;
    }
    const normalized = value.trim();
    return normalized || fallback;
}

function resolveCodexEntrypoint(settings = {}) {
    const explicit = normalizeText(
        settings.codexEntrypoint ||
            process.env.AILIS_CODEX_ENTRYPOINT ||
            process.env.CODEX_JS_ENTRYPOINT
    );
    const appData = normalizeText(process.env.APPDATA);
    const candidates = [
        explicit,
        appData ? path.join(appData, CODEX_ENTRYPOINT_RELATIVE_PATH) : ''
    ].filter(Boolean);
    const entrypoint = candidates.find((candidate) => fs.existsSync(candidate));
    if (!entrypoint) {
        return {
            ok: false,
            code: 'codex_not_found',
            error: 'Codex CLI JavaScript entrypoint was not found. Install @openai/codex or set AILIS_CODEX_ENTRYPOINT.'
        };
    }
    return {
        ok: true,
        command: process.execPath,
        argsPrefix: [entrypoint],
        entrypoint
    };
}

async function prepareIsolatedCodexHome(tempRoot, settings = {}) {
    const sourceHome = normalizeText(
        settings.codexHome ||
            process.env.CODEX_HOME ||
            (process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.codex') : '')
    );
    const sourceAuthPath = sourceHome ? path.join(sourceHome, 'auth.json') : '';
    if (!sourceAuthPath || !fs.existsSync(sourceAuthPath)) {
        return {
            ok: false,
            code: 'codex_auth_required',
            error: 'Codex ChatGPT OAuth credentials were not found in CODEX_HOME/auth.json.'
        };
    }
    const isolatedHome = path.join(tempRoot, 'codex-home');
    await fsPromises.mkdir(isolatedHome, { recursive: true });
    await fsPromises.copyFile(sourceAuthPath, path.join(isolatedHome, 'auth.json'));
    return {
        ok: true,
        codexHome: isolatedHome,
        sourceHome
    };
}

function classifyCodexFailure(stderr = '', exitCode = null) {
    const rawText = normalizeText(stderr);
    const text = rawText.toLowerCase();
    if (/not logged in|login required|authentication|unauthorized/.test(text)) {
        return { code: 'codex_auth_required', error: 'Codex is not logged in with ChatGPT.' };
    }
    if (/rate.?limit|usage.?limit|quota|credits?/.test(text)) {
        return { code: 'codex_usage_limited', error: 'Codex usage or rate limit was reached.' };
    }
    const diagnostic = rawText.length > 5000
        ? `${rawText.slice(0, 800)}\n... [stderr middle omitted] ...\n${rawText.slice(-4000)}`
        : rawText;
    return {
        code: 'codex_process_failed',
        error: normalizeText(diagnostic, `Codex exited with code ${exitCode ?? 'unknown'}.`),
        details: {
            exitCode,
            stderrTail: rawText.slice(-2000)
        }
    };
}

function buildCodexAppServerArgs(launch) {
    return [
        ...launch.argsPrefix,
        'app-server',
        '--stdio',
        '-c',
        `model_provider="${CODEX_HTTP_MODEL_PROVIDER}"`,
        '-c',
        `model_providers.${CODEX_HTTP_MODEL_PROVIDER}.name="AILIS ChatGPT OAuth HTTPS"`,
        '-c',
        `model_providers.${CODEX_HTTP_MODEL_PROVIDER}.base_url="${CODEX_CHATGPT_BACKEND_URL}"`,
        '-c',
        `model_providers.${CODEX_HTTP_MODEL_PROVIDER}.wire_api="responses"`,
        '-c',
        `model_providers.${CODEX_HTTP_MODEL_PROVIDER}.requires_openai_auth=true`,
        '-c',
        `model_providers.${CODEX_HTTP_MODEL_PROVIDER}.supports_websockets=false`,
        '-c',
        'web_search="disabled"',
        '-c',
        'mcp_servers={}',
        '--disable',
        'shell_tool',
        '--disable',
        'shell_snapshot',
        '--disable',
        'browser_use',
        '--disable',
        'in_app_browser',
        '--disable',
        'computer_use',
        '--disable',
        'apps',
        '--disable',
        'plugins',
        '--disable',
        'image_generation',
        '--disable',
        'goals',
        '--disable',
        'multi_agent',
        '--disable',
        'workspace_dependencies'
    ];
}

function buildProcessTreeTerminationPlan(pid, platform = process.platform) {
    const normalizedPid = Math.trunc(Number(pid));
    if (!Number.isFinite(normalizedPid) || normalizedPid <= 0) {
        return null;
    }
    if (platform === 'win32') {
        return {
            command: 'taskkill.exe',
            args: ['/pid', String(normalizedPid), '/t', '/f']
        };
    }
    return {
        signalPid: -normalizedPid,
        signal: 'SIGTERM'
    };
}

function terminateChildProcessTree(child, {
    platform = process.platform,
    spawnImpl = spawn
} = {}) {
    if (!child) {
        return false;
    }
    const fallback = () => {
        try {
            child.kill();
        } catch {}
    };
    const plan = buildProcessTreeTerminationPlan(child.pid, platform);
    if (!plan) {
        fallback();
        return false;
    }
    if (platform !== 'win32') {
        try {
            process.kill(plan.signalPid, plan.signal);
            return true;
        } catch {
            fallback();
            return false;
        }
    }
    try {
        const killer = spawnImpl(plan.command, plan.args, {
            windowsHide: true,
            stdio: 'ignore'
        });
        killer.once?.('error', fallback);
        killer.once?.('close', (exitCode) => {
            if (exitCode !== 0 && child.exitCode === null) {
                fallback();
            }
        });
        return true;
    } catch {
        fallback();
        return false;
    }
}

function runCodexAppServerInference(command, args, {
    cwd,
    codexHome,
    model,
    reasoningEffort,
    prompt,
    input,
    outputSchema,
    timeoutMs,
    signal
} = {}) {
    return new Promise((resolve) => {
        let child;
        try {
            child = spawn(command, args, {
                cwd,
                env: { ...process.env, CODEX_HOME: codexHome },
                windowsHide: true,
                detached: process.platform !== 'win32',
                stdio: ['pipe', 'pipe', 'pipe']
            });
        } catch (error) {
            resolve({
                ok: false,
                code: 'codex_spawn_failed',
                error: error?.message || String(error),
                stdout: '',
                stderr: ''
            });
            return;
        }

        let settled = false;
        let nextRequestId = 1;
        let stdout = '';
        let stderr = '';
        let lineBuffer = '';
        let activeThreadId = '';
        let activeTurnId = '';
        let threadStartResult = null;
        let resolved = false;
        const pendingRequests = new Map();
        const notifications = [];
        const serverRequests = [];

        const stop = () => {
            terminateChildProcessTree(child);
        };
        let timeout = null;
        const finish = (result) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timeout);
            if (typeof signal?.removeEventListener === 'function') {
                signal.removeEventListener('abort', onAbort);
            }
            const pendingError = new Error(
                result?.error || 'Codex app-server request finished before the pending RPC completed.'
            );
            for (const pending of pendingRequests.values()) {
                pending.reject(pendingError);
            }
            pendingRequests.clear();
            stop();
            const value = {
                ...result,
                stdout,
                stderr,
                notifications,
                serverRequests,
                threadStartResult
            };
            const resolveAfterClose = () => {
                if (resolved) {
                    return;
                }
                resolved = true;
                resolve(value);
            };
            if (child.exitCode !== null) {
                resolveAfterClose();
                return;
            }
            child.once('close', resolveAfterClose);
            setTimeout(resolveAfterClose, 5000).unref?.();
        };
        const onAbort = () => finish({
            ok: false,
            code: 'aborted',
            error: 'Codex model request was aborted.'
        });
        const send = (message) => {
            if (!settled && child.stdin.writable) {
                child.stdin.write(`${JSON.stringify(message)}\n`, 'utf8');
            }
        };
        const request = (method, params) => new Promise((requestResolve, requestReject) => {
            const id = nextRequestId++;
            pendingRequests.set(id, { resolve: requestResolve, reject: requestReject, method });
            send({ method, id, params });
        });
        const handleMessage = (message) => {
            if (message?.id !== undefined && !message?.method && pendingRequests.has(message.id)) {
                const pending = pendingRequests.get(message.id);
                pendingRequests.delete(message.id);
                if (message.error) {
                    const error = new Error(normalizeText(message.error?.message, `${pending.method} failed`));
                    error.code = message.error?.code;
                    error.data = message.error?.data;
                    pending.reject(error);
                } else {
                    pending.resolve(message.result);
                }
                return;
            }
            if (message?.id !== undefined && message?.method) {
                serverRequests.push(message);
                send({
                    id: message.id,
                    error: {
                        code: -32601,
                        message: 'AILIS model bridge does not expose Codex-side tools or callbacks.'
                    }
                });
                return;
            }
            if (!message?.method) {
                return;
            }
            notifications.push(message);
            if (message.method === 'turn/started' && message.params?.threadId === activeThreadId) {
                activeTurnId = normalizeText(message.params?.turn?.id);
            }
            if (message.method !== 'turn/completed' || message.params?.threadId !== activeThreadId) {
                return;
            }
            const completedTurn = message.params?.turn || {};
            const completedTurnId = normalizeText(completedTurn.id);
            if (activeTurnId && completedTurnId && completedTurnId !== activeTurnId) {
                return;
            }
            if (completedTurn.status !== 'completed') {
                finish({
                    ok: false,
                    code: 'codex_turn_failed',
                    error: normalizeText(
                        completedTurn.error?.message,
                        `Codex app-server turn ended with status ${completedTurn.status || 'unknown'}.`
                    ),
                    turn: completedTurn
                });
                return;
            }
            finish({ ok: true, turn: completedTurn });
        };
        const consumeLines = (chunk) => {
            stdout += chunk;
            lineBuffer += chunk;
            let newlineIndex = lineBuffer.indexOf('\n');
            while (newlineIndex >= 0) {
                const line = lineBuffer.slice(0, newlineIndex).trim();
                lineBuffer = lineBuffer.slice(newlineIndex + 1);
                if (line) {
                    try {
                        handleMessage(JSON.parse(line));
                    } catch {}
                }
                newlineIndex = lineBuffer.indexOf('\n');
            }
        };

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', consumeLines);
        child.stderr.on('data', (chunk) => {
            stderr += chunk;
        });
        child.on('error', (error) => finish({
            ok: false,
            code: 'codex_spawn_failed',
            error: error?.message || String(error)
        }));
        child.on('close', (exitCode) => {
            if (!settled) {
                finish({
                    ok: false,
                    code: 'codex_app_server_exited',
                    error: `Codex app-server exited before completing the inference (code ${exitCode ?? 'unknown'}).`,
                    exitCode
                });
            }
        });

        timeout = setTimeout(() => finish({
            ok: false,
            code: 'timeout',
            error: `Codex model request timed out after ${timeoutMs}ms.`
        }), Math.max(5000, Number(timeoutMs) || 120000));
        if (signal?.aborted) {
            onAbort();
            return;
        }
        if (typeof signal?.addEventListener === 'function') {
            signal.addEventListener('abort', onAbort, { once: true });
        }

        (async () => {
            await request('initialize', {
                clientInfo: {
                    name: 'ailis-model-bridge',
                    title: 'AILIS Model Bridge',
                    version: String(CODEX_BRIDGE_PROTOCOL_VERSION)
                },
                capabilities: {
                    experimentalApi: true,
                    requestAttestation: false,
                    mcpServerOpenaiFormElicitation: false,
                    optOutNotificationMethods: []
                }
            });
            send({ method: 'initialized' });
            threadStartResult = await request('thread/start', {
                model,
                modelProvider: CODEX_HTTP_MODEL_PROVIDER,
                cwd,
                runtimeWorkspaceRoots: [cwd],
                approvalPolicy: 'never',
                sandbox: 'read-only',
                config: {
                    web_search: 'disabled',
                    mcp_servers: {}
                },
                baseInstructions: CODEX_APP_SERVER_BASE_INSTRUCTIONS,
                developerInstructions: CODEX_APP_SERVER_DEVELOPER_INSTRUCTIONS,
                ephemeral: true,
                environments: [],
                dynamicTools: [],
                selectedCapabilityRoots: [],
                experimentalRawEvents: false
            });
            activeThreadId = normalizeText(threadStartResult?.thread?.id);
            if (!activeThreadId) {
                throw new Error('Codex app-server did not return a thread id.');
            }
            await request('turn/start', {
                threadId: activeThreadId,
                input: Array.isArray(input) && input.length
                    ? input
                    : [{ type: 'text', text: prompt, text_elements: [] }],
                cwd,
                runtimeWorkspaceRoots: [cwd],
                approvalPolicy: 'never',
                model,
                effort: reasoningEffort,
                summary: 'none',
                outputSchema,
                environments: []
            });
        })().catch((error) => finish({
            ok: false,
            code: 'codex_app_server_protocol_error',
            error: error?.message || String(error),
            details: {
                rpcCode: error?.code,
                rpcData: error?.data
            }
        }));
    });
}

async function callCodexAppServerBridgeOnce(settings = {}, payload = {}, messages = []) {
    const launch = resolveCodexEntrypoint(settings);
    if (!launch.ok) {
        return launch;
    }
    if (!Array.isArray(messages) || !messages.length) {
        return { ok: false, code: 'empty_messages', error: 'AILIS model messages are empty.' };
    }
    const model = normalizeText(settings.model, DEFAULT_CODEX_MODEL);
    const reasoningEffort = normalizeText(
        settings.reasoningEffort || process.env.AILIS_CODEX_REASONING_EFFORT,
        DEFAULT_CODEX_REASONING_EFFORT
    ).toLowerCase();
    const timeoutMs = Math.max(5000, Number(settings.timeoutMs) || 120000);
    const tempRoot = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'ailis-codex-model-bridge-'));
    const workspace = path.join(tempRoot, 'workspace');
    await fsPromises.mkdir(workspace, { recursive: true });
    const isolatedHome = await prepareIsolatedCodexHome(tempRoot, settings);
    if (!isolatedHome.ok) {
        await fsPromises.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
        return isolatedHome;
    }
    const schema = buildCodexBridgeDecisionSchema(payload.tools, payload);
    const prompt = buildCodexBridgePrompt(messages, payload.tools, payload);
    const args = buildCodexAppServerArgs(launch);
    try {
        const input = await buildCodexBridgeTurnInput({
            prompt,
            messages,
            workspace
        });
        const processResult = await runCodexAppServerInference(launch.command, args, {
            cwd: workspace,
            codexHome: isolatedHome.codexHome,
            model,
            reasoningEffort,
            prompt,
            input,
            outputSchema: schema,
            timeoutMs,
            signal: payload.signal
        });
        if (!processResult.ok) {
            const classified = processResult.code === 'codex_app_server_exited'
                ? classifyCodexFailure(processResult.stderr, processResult.exitCode)
                : null;
            return {
                ...processResult,
                ...(classified || {}),
                ok: false
            };
        }
        const eventAudit = parseCodexAppServerNotifications(
            processResult.notifications,
            processResult.serverRequests
        );
        const instructionSources = Array.isArray(processResult.threadStartResult?.instructionSources)
            ? processResult.threadStartResult.instructionSources
            : [];
        if (instructionSources.length) {
            eventAudit.contamination.push({
                itemType: 'instruction_sources',
                sources: instructionSources
            });
        }
        if (eventAudit.contamination.length) {
            return {
                ok: false,
                code: 'codex_backend_contamination',
                error: 'Codex attempted to use its own harness tools during a model-only AILIS inference.',
                contamination: eventAudit.contamination
            };
        }
        let decision;
        try {
            decision = JSON.parse(eventAudit.agentText);
        } catch (error) {
            return {
                ok: false,
                code: 'invalid_codex_bridge_output',
                error: `Codex did not return valid bridge JSON: ${error.message}`,
                outputPreview: eventAudit.agentText.slice(0, 2000),
                transportErrors: eventAudit.transportErrors
            };
        }
        const toolCalls = normalizeBridgeToolCalls(decision.tool_calls, {
            ephemeralWorkspace: workspace
        });
        const finishReason = toolCalls.length ? 'tool_calls' : 'stop';
        return {
            ok: true,
            provider: CODEX_MODEL_BRIDGE_PROVIDER,
            model,
            content: normalizeText(decision.content),
            toolCalls,
            nativeToolCalls: toolCalls.length > 0,
            usage: normalizeCodexUsage(eventAudit.usage),
            providerMessage: {
                bridge: 'codex_app_server_ephemeral',
                protocolVersion: CODEX_BRIDGE_PROTOCOL_VERSION,
                authMode: 'chatgpt_oauth',
                transport: 'https',
                ephemeralPerInference: true,
                baseInstructionsOverridden: true,
                instructionSourcesLoaded: 0,
                codexToolsUsed: false,
                reasoningEffort,
                finishReason,
                transportErrors: eventAudit.transportErrors
            }
        };
    } finally {
        await fsPromises.rm(tempRoot, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 200
        }).catch(() => {});
    }
}

module.exports = { callCodexAppServerBridgeOnce, resolveCodexEntrypoint, buildProcessTreeTerminationPlan };
