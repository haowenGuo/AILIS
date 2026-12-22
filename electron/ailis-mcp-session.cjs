const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createHash, randomUUID } = require('node:crypto');
const { managementError, validateManagementRequest, parseMcpConfigFile } = require('./ailis-mcp-management.cjs');
const { validateAgainstSchema } = require('./ailis-tool-contracts.cjs');
const {
    buildAilisMcpToolCallArgs,
    buildAilisMcpToolDescriptionAddendum,
    createAilisDirectMcpToolSpec,
    enhanceAilisMcpToolSchema
} = require('./ailis-mcp-adapter.cjs');
const {
    rankToolSearchResults
} = require('./ailis-tool-routing.cjs');

const DEFAULT_MCP_PROTOCOL_VERSION = '2025-06-18';
const DEFAULT_MCP_TIMEOUT_MS = 30000;
const MAX_MCP_TIMEOUT_MS = Math.max(
    DEFAULT_MCP_TIMEOUT_MS,
    Number(process.env.AILIS_MCP_MAX_TIMEOUT_MS || 15 * 60 * 1000)
);
const DEFAULT_STDERR_LINES = 40;

function normalizeString(value, fallback = '') {
    if (typeof value !== 'string') {
        return fallback;
    }
    const trimmed = value.trim();
    return trimmed || fallback;
}

function normalizeArray(value) {
    if (!value) {
        return [];
    }
    return Array.isArray(value) ? value : [value];
}

function normalizeObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function parseJsonConfig(value) {
    if (!value || typeof value !== 'string') {
        return null;
    }
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function redactEnv(env = {}) {
    const result = {};
    for (const [key, value] of Object.entries(env || {})) {
        if (/token|password|secret|api[_-]?key|authorization|credential|pass/i.test(key)) {
            result[key] = '__REDACTED__';
        } else {
            result[key] = String(value);
        }
    }
    return result;
}

function redactHeaders(headers = {}) {
    const result = {};
    for (const [key, value] of Object.entries(headers || {})) {
        if (/authorization|token|password|secret|api[_-]?key|credential/i.test(key)) {
            result[key] = '__REDACTED__';
        } else {
            result[key] = String(value);
        }
    }
    return result;
}

function normalizeMcpServerEntries(value) {
    const parsed = typeof value === 'string' ? parseJsonConfig(value) : value;
    if (!parsed) {
        return [];
    }
    if (Array.isArray(parsed)) {
        return parsed
            .map((entry, index) => ({
                name: normalizeString(entry?.name || entry?.id, `mcp-${index + 1}`),
                config: normalizeObject(entry)
            }))
            .filter((entry) => entry.name && entry.config);
    }
    if (typeof parsed === 'object') {
        if (parsed.command || parsed.transport || parsed.url) {
            return [
                {
                    name: normalizeString(parsed.name || parsed.id, 'default'),
                    config: normalizeObject(parsed)
                }
            ];
        }
        return Object.entries(parsed)
            .map(([name, config]) => ({
                name: normalizeString(config?.name || config?.id || name),
                config: normalizeObject(config)
            }))
            .filter((entry) => entry.name && entry.config);
    }
    return [];
}

function publicServerConfig(name, config = {}, session = null) {
    const transport = normalizeString(config.transport || config.type, config.url ? 'http' : 'stdio');
    return {
        name,
        transport,
        command: transport === 'stdio' ? normalizeString(config.command) : undefined,
        args: transport === 'stdio' ? normalizeArray(config.args).map(String) : undefined,
        cwd: transport === 'stdio' ? normalizeString(config.cwd) : undefined,
        url: transport !== 'stdio' ? normalizeString(config.url) : undefined,
        headers: transport !== 'stdio' && config.headers ? redactHeaders(config.headers) : undefined,
        bearerTokenEnvVar: transport !== 'stdio' ? normalizeString(config.bearerTokenEnvVar || config.bearer_token_env_var) : undefined,
        env: config.env ? redactEnv(config.env) : undefined,
        disabled: config.disabled === true,
        status: session?.status || 'configured',
        startedAt: session?.startedAt || 0,
        lastUsedAt: session?.lastUsedAt || 0,
        exitCode: session?.exitCode ?? null,
        error: session?.lastError || '',
        stderrTail: session?.stderrTail || []
    };
}

function schemaPropertyNames(schema = {}) {
    const properties = normalizeObject(schema.properties);
    return Object.keys(properties).filter(Boolean);
}

function makeMcpToolSpec(serverName, tool = {}) {
    const server = normalizeString(serverName);
    const toolName = normalizeString(tool?.name || tool?.id);
    const rawInputSchema = normalizeObject(tool?.inputSchema || tool?.input_schema);
    const inputSchema = enhanceAilisMcpToolSchema({
        server,
        tool: toolName,
        inputSchema: rawInputSchema
    });
    const schemaProperties = schemaPropertyNames(inputSchema);
    const descriptionAddendum = buildAilisMcpToolDescriptionAddendum({
        server,
        tool: toolName,
        inputSchema
    });
    return createAilisDirectMcpToolSpec({
        server,
        tool: toolName,
        name: `${server}.${toolName}`,
        title: normalizeString(tool?.title),
        description: normalizeString(tool?.description),
        inputSchema,
        schemaProperties,
        descriptionAddendum,
        callPattern: {
            args: buildAilisMcpToolCallArgs({
                tool: toolName,
                schemaProperties,
                inputSchema
            })
        }
    });
}

function sanitizeServerConfig(config = {}) {
    const clean = normalizeObject(config);
    const next = { ...clean };
    delete next.status;
    delete next.startedAt;
    delete next.lastUsedAt;
    delete next.exitCode;
    delete next.error;
    delete next.stderrTail;
    return next;
}

function configFingerprint(config = {}) {
    return JSON.stringify({
        transport: config.transport || config.type || (config.url ? 'http' : 'stdio'),
        command: config.command || '',
        args: normalizeArray(config.args).map(String),
        cwd: config.cwd || '',
        url: config.url || '',
        headers: normalizeObject(config.headers),
        bearerTokenEnvVar: config.bearerTokenEnvVar || config.bearer_token_env_var || '',
        env: normalizeObject(config.env),
        envMode: config.envMode || ''
    });
}

function parseSseJson(text) {
    const events = [];
    let dataLines = [];
    for (const rawLine of String(text || '').split(/\r?\n/)) {
        const line = rawLine.trimEnd();
        if (!line) {
            if (dataLines.length) {
                events.push(dataLines.join('\n'));
                dataLines = [];
            }
            continue;
        }
        if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
        }
    }
    if (dataLines.length) {
        events.push(dataLines.join('\n'));
    }
    for (const eventText of events) {
        try {
            return JSON.parse(eventText);
        } catch {}
    }
    return null;
}

function parseHttpJsonRpcResponse(text, contentType = '') {
    const raw = String(text || '').trim();
    if (!raw) {
        return null;
    }
    if (/text\/event-stream/i.test(contentType)) {
        return parseSseJson(raw);
    }
    try {
        return JSON.parse(raw);
    } catch {
        return parseSseJson(raw);
    }
}

class McpStdioSession {
    constructor({ name, config, workspaceRoot, projectRoot, emitGatewayEvent }) {
        this.name = name;
        this.config = config || {};
        this.workspaceRoot = workspaceRoot;
        this.projectRoot = projectRoot;
        this.emitGatewayEvent = typeof emitGatewayEvent === 'function' ? emitGatewayEvent : () => {};
        this.proc = null;
        this.stdoutBuffer = '';
        this.pending = new Map();
        this.requestSeq = 0;
        this.startPromise = null;
        this.initialized = false;
        this.status = 'configured';
        this.startedAt = 0;
        this.lastUsedAt = 0;
        this.exitCode = null;
        this.lastError = '';
        this.stderrTail = [];
        this.fingerprint = configFingerprint(config);
    }

    resolveCwd() {
        const cwd = normalizeString(this.config.cwd);
        if (!cwd) {
            return this.workspaceRoot || this.projectRoot || process.cwd();
        }
        return path.isAbsolute(cwd)
            ? path.resolve(cwd)
            : path.resolve(this.workspaceRoot || this.projectRoot || process.cwd(), cwd);
    }

    async ensureStarted() {
        if (this.proc && !this.proc.killed && this.initialized) {
            return this;
        }
        if (this.startPromise) {
            return await this.startPromise;
        }
        this.startPromise = this.start();
        try {
            await this.startPromise;
            return this;
        } finally {
            this.startPromise = null;
        }
    }

    async start() {
        const transport = normalizeString(this.config.transport || this.config.type, 'stdio');
        if (transport !== 'stdio') {
            throw new Error(`MCP server ${this.name} uses unsupported transport: ${transport}`);
        }
        const command = normalizeString(this.config.command);
        if (!command) {
            throw new Error(`MCP server ${this.name} is missing command`);
        }

        const args = normalizeArray(this.config.args).map(String);
        const cwd = this.resolveCwd();
        const inheritedEnv = this.config.envMode === 'minimal'
            ? Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|home|userprofile|appdata|localappdata|lang|lc_all)$/i.test(key)))
            : process.env;
        const env = {
            ...inheritedEnv,
            ...Object.fromEntries(
                Object.entries(normalizeObject(this.config.env)).map(([key, value]) => [key, String(value)])
            )
        };

        this.status = 'starting';
        this.lastError = '';
        this.emitGatewayEvent('mcp.server.starting', {
            server: this.name,
            command,
            args,
            cwd
        });

        const child = spawn(command, args, {
            cwd,
            env,
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true
        });
        this.proc = child;
        this.startedAt = Date.now();
        this.exitCode = null;

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk) => this.handleStdout(chunk));
        child.stderr.on('data', (chunk) => this.handleStderr(chunk));
        child.on('error', (error) => this.handleProcessError(error));
        child.on('exit', (code, signal) => this.handleExit(code, signal));

        await new Promise((resolve, reject) => {
            const onError = (error) => {
                child.off('spawn', onSpawn);
                reject(error);
            };
            const onSpawn = () => {
                child.off('error', onError);
                resolve();
            };
            child.once('error', onError);
            child.once('spawn', onSpawn);
        });

        const init = await this.sendRequest(
            'initialize',
            {
                protocolVersion: normalizeString(this.config.protocolVersion, DEFAULT_MCP_PROTOCOL_VERSION),
                capabilities: {},
                clientInfo: {
                    name: 'AILIS',
                    version: '1.0.1'
                }
            },
            Number(this.config.timeoutMs || DEFAULT_MCP_TIMEOUT_MS)
        );
        this.sendNotification('notifications/initialized', {});
        this.initialized = true;
        this.status = 'running';
        this.emitGatewayEvent('mcp.server.started', {
            server: this.name,
            protocolVersion: init?.protocolVersion || DEFAULT_MCP_PROTOCOL_VERSION,
            serverInfo: init?.serverInfo || null
        });
        return init;
    }

    handleStdout(chunk) {
        this.stdoutBuffer += chunk;
        let index = this.stdoutBuffer.indexOf('\n');
        while (index >= 0) {
            const line = this.stdoutBuffer.slice(0, index).trim();
            this.stdoutBuffer = this.stdoutBuffer.slice(index + 1);
            if (line) {
                this.handleMessageLine(line);
            }
            index = this.stdoutBuffer.indexOf('\n');
        }
    }

    handleStderr(chunk) {
        const lines = String(chunk)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
        this.stderrTail.push(...lines);
        if (this.stderrTail.length > DEFAULT_STDERR_LINES) {
            this.stderrTail = this.stderrTail.slice(-DEFAULT_STDERR_LINES);
        }
        if (lines.length) {
            this.emitGatewayEvent('mcp.server.stderr', {
                server: this.name,
                lines: lines.slice(-5)
            });
        }
    }

    handleMessageLine(line) {
        let message = null;
        try {
            message = JSON.parse(line);
        } catch {
            this.emitGatewayEvent('mcp.server.stdout.unparseable', {
                server: this.name,
                preview: line.slice(0, 500)
            });
            return;
        }

        if (message && Object.prototype.hasOwnProperty.call(message, 'id')) {
            const pending = this.pending.get(String(message.id));
            if (!pending) {
                return;
            }
            this.pending.delete(String(message.id));
            clearTimeout(pending.timer);
            if (message.error) {
                const error = new Error(message.error.message || 'MCP request failed');
                error.details = message.error;
                pending.reject(error);
            } else {
                pending.resolve(message.result);
            }
            return;
        }

        this.emitGatewayEvent('mcp.server.notification', {
            server: this.name,
            method: message?.method || '',
            params: message?.params || null
        });
    }

    handleProcessError(error) {
        this.status = 'error';
        this.lastError = error?.message || String(error);
        this.rejectPending(error);
        this.emitGatewayEvent('mcp.server.error', {
            server: this.name,
            error: this.lastError
        });
    }

    handleExit(code, signal) {
        this.status = 'exited';
        this.exitCode = code;
        this.initialized = false;
        this.proc = null;
        const error = new Error(`MCP server ${this.name} exited with code ${code ?? 'null'} signal ${signal || 'none'}`);
        this.rejectPending(error);
        this.emitGatewayEvent('mcp.server.exited', {
            server: this.name,
            code,
            signal
        });
    }

    rejectPending(error) {
        for (const [id, pending] of this.pending.entries()) {
            clearTimeout(pending.timer);
            pending.reject(error);
            this.pending.delete(id);
        }
    }

    async request(method, params = {}, timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        await this.ensureStarted();
        return await this.sendRequest(method, params, timeoutMs);
    }

    sendRequest(method, params = {}, timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        if (!this.proc?.stdin?.writable) {
            throw new Error(`MCP server ${this.name} is not writable`);
        }
        const id = String(++this.requestSeq);
        const message = {
            jsonrpc: '2.0',
            id,
            method,
            params
        };
        const boundedTimeout = Math.max(1000, Math.min(Number(timeoutMs) || DEFAULT_MCP_TIMEOUT_MS, MAX_MCP_TIMEOUT_MS));
        this.lastUsedAt = Date.now();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`MCP ${this.name}.${method} timed out after ${boundedTimeout}ms`));
            }, boundedTimeout);
            this.pending.set(id, { resolve, reject, timer, method });
            this.proc.stdin.write(`${JSON.stringify(message)}\n`, 'utf8', (error) => {
                if (error) {
                    clearTimeout(timer);
                    this.pending.delete(id);
                    reject(error);
                }
            });
        });
    }

    sendNotification(method, params = {}) {
        if (!this.proc?.stdin?.writable) {
            return;
        }
        this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`, 'utf8');
    }

    async shutdown() {
        if (!this.proc) {
            return;
        }
        const child = this.proc;
        this.status = 'closing';
        const closed = new Promise((resolve) => {
            const timer = setTimeout(resolve, 2000);
            child.once('close', () => { clearTimeout(timer); resolve(); });
        });
        try {
            child.stdin.end();
        } catch {}
        if (this.config.gracefulShutdown === true) await closed;
        try {
            if (child.exitCode === null && child.signalCode === null) child.kill();
        } catch {}
        await closed;
        this.proc = null;
        this.initialized = false;
    }
}

class McpHttpSession {
    constructor({ name, config, workspaceRoot, projectRoot, emitGatewayEvent }) {
        this.name = name;
        this.config = config || {};
        this.workspaceRoot = workspaceRoot;
        this.projectRoot = projectRoot;
        this.emitGatewayEvent = typeof emitGatewayEvent === 'function' ? emitGatewayEvent : () => {};
        this.requestSeq = 0;
        this.initialized = false;
        this.status = 'configured';
        this.startedAt = 0;
        this.lastUsedAt = 0;
        this.exitCode = null;
        this.lastError = '';
        this.stderrTail = [];
        this.sessionId = '';
        this.serverInfo = null;
        this.fingerprint = configFingerprint(config);
    }

    resolveUrl() {
        const url = normalizeString(this.config.url);
        if (!url) {
            throw new Error(`MCP HTTP server ${this.name} is missing url`);
        }
        return url;
    }

    buildHeaders() {
        const headers = {
            'Accept': 'application/json, text/event-stream',
            'Content-Type': 'application/json',
            'MCP-Protocol-Version': normalizeString(this.config.protocolVersion, DEFAULT_MCP_PROTOCOL_VERSION),
            ...Object.fromEntries(
                Object.entries(normalizeObject(this.config.headers)).map(([key, value]) => [key, String(value)])
            )
        };
        const bearerTokenEnvVar = normalizeString(this.config.bearerTokenEnvVar || this.config.bearer_token_env_var);
        const bearerToken = bearerTokenEnvVar ? normalizeString(process.env[bearerTokenEnvVar]) : '';
        if (bearerToken && !headers.Authorization && !headers.authorization) {
            headers.Authorization = `Bearer ${bearerToken}`;
        }
        if (this.sessionId) {
            headers['Mcp-Session-Id'] = this.sessionId;
        }
        return headers;
    }

    async ensureStarted() {
        if (this.initialized) {
            return this;
        }
        await this.start();
        return this;
    }

    async start() {
        const url = this.resolveUrl();
        this.status = 'starting';
        this.startedAt = Date.now();
        this.lastError = '';
        this.emitGatewayEvent('mcp.server.starting', {
            server: this.name,
            transport: normalizeString(this.config.transport || this.config.type, 'http'),
            url
        });
        const init = await this.sendRequest(
            'initialize',
            {
                protocolVersion: normalizeString(this.config.protocolVersion, DEFAULT_MCP_PROTOCOL_VERSION),
                capabilities: {},
                clientInfo: {
                    name: 'AILIS',
                    version: '1.0.1'
                }
            },
            Number(this.config.timeoutMs || this.config.startupTimeoutMs || DEFAULT_MCP_TIMEOUT_MS)
        );
        await this.sendNotification('notifications/initialized', {});
        this.initialized = true;
        this.status = 'running';
        this.serverInfo = init?.serverInfo || null;
        this.emitGatewayEvent('mcp.server.started', {
            server: this.name,
            transport: 'http',
            protocolVersion: init?.protocolVersion || DEFAULT_MCP_PROTOCOL_VERSION,
            serverInfo: this.serverInfo
        });
        return init;
    }

    async request(method, params = {}, timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        await this.ensureStarted();
        return await this.sendRequest(method, params, timeoutMs);
    }

    async sendRequest(method, params = {}, timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        const id = String(++this.requestSeq);
        const message = {
            jsonrpc: '2.0',
            id,
            method,
            params
        };
        return await this.postJsonRpc(message, timeoutMs);
    }

    async sendNotification(method, params = {}) {
        await this.postJsonRpc(
            {
                jsonrpc: '2.0',
                method,
                params
            },
            Number(this.config.timeoutMs || DEFAULT_MCP_TIMEOUT_MS),
            { notification: true }
        ).catch((error) => {
            this.emitGatewayEvent('mcp.server.notification_error', {
                server: this.name,
                method,
                error: error?.message || String(error)
            });
        });
    }

    async postJsonRpc(message, timeoutMs = DEFAULT_MCP_TIMEOUT_MS, { notification = false } = {}) {
        const boundedTimeout = Math.max(1000, Math.min(Number(timeoutMs) || DEFAULT_MCP_TIMEOUT_MS, MAX_MCP_TIMEOUT_MS));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), boundedTimeout);
        this.lastUsedAt = Date.now();
        try {
            const response = await fetch(this.resolveUrl(), {
                method: 'POST',
                headers: this.buildHeaders(),
                body: JSON.stringify(message),
                signal: controller.signal
            });
            const sessionId = response.headers.get('mcp-session-id') || response.headers.get('Mcp-Session-Id');
            if (sessionId) {
                this.sessionId = sessionId;
            }
            const text = await response.text().catch(() => '');
            if (notification && (response.status === 202 || !text.trim())) {
                return null;
            }
            if (!response.ok) {
                const error = new Error(`MCP HTTP ${this.name}.${message.method} failed with status ${response.status}`);
                error.details = {
                    status: response.status,
                    body: text.slice(0, 2000)
                };
                throw error;
            }
            const parsed = parseHttpJsonRpcResponse(text, response.headers.get('content-type') || '');
            if (!parsed) {
                if (notification) {
                    return null;
                }
                throw new Error(`MCP HTTP ${this.name}.${message.method} returned empty response`);
            }
            if (parsed.error) {
                const error = new Error(parsed.error.message || 'MCP request failed');
                error.details = parsed.error;
                throw error;
            }
            return parsed.result;
        } catch (error) {
            this.status = this.initialized ? 'running' : 'error';
            this.lastError = error?.name === 'AbortError'
                ? `MCP ${this.name}.${message.method} timed out after ${boundedTimeout}ms`
                : error?.message || String(error);
            throw new Error(this.lastError);
        } finally {
            clearTimeout(timer);
        }
    }

    async shutdown() {
        this.status = 'closed';
        this.initialized = false;
    }
}

class AILISMcpManager {
    constructor({ workspaceRoot, projectRoot, emitGatewayEvent, builtinServers, defaultServers, configPath } = {}) {
        this.workspaceRoot = workspaceRoot;
        this.projectRoot = projectRoot;
        this.emitGatewayEvent = typeof emitGatewayEvent === 'function' ? emitGatewayEvent : () => {};
        this.serverConfigs = new Map();
        this.sessions = new Map();
        this.toolSchemaCache = new Map();
        this.directoryCache = new Map();
        this.directoryLoads = new Map();
        this.activeCalls = new Map();
        this.managementChecks = new Map();
        this.configRevision = 'missing';
        this.initialSources = [builtinServers, process.env.AILIS_MCP_SERVERS_JSON || process.env.AILIS_MCP_SERVERS, defaultServers];
        this.ownedSources = new Map();
        this.lockedOwners = new Set();
        this.protectedServerNames = new Set(this.initialSources.flatMap(source => normalizeMcpServerEntries(source).map(entry => entry.name)));
        this.configPath = normalizeString(configPath || process.env.AILIS_MCP_CONFIG_PATH);
        this.configStoreStatus = this.configPath ? 'not_loaded' : 'disabled';
        this.configStoreError = '';
        this.registerServers(builtinServers);
        this.builtinResearchConfig = this.serverConfigs.get('ailis_research');
        this.loadConfigFile();
        this.registerServers(process.env.AILIS_MCP_SERVERS_JSON || process.env.AILIS_MCP_SERVERS);
        this.registerServers(defaultServers);
    }

    loadConfigFile() {
        if (!this.configPath) {
            return;
        }
        this.configStoreStatus = 'missing';
        try {
            if (!fs.existsSync(this.configPath)) {
                return;
            }
            const raw = fs.readFileSync(this.configPath, 'utf8');
            this.registerServers(parseMcpConfigFile(raw), { persist: false });
            this.configRevision = createHash('sha256').update(raw).digest('hex');
            this.configStoreStatus = 'loaded';
            this.configStoreError = '';
        } catch (error) {
            this.configStoreStatus = 'load_error';
            this.configStoreError = 'MCP 配置文件无法读取或解析；原文件未修改。';
            this.emitGatewayEvent('mcp.config.error', {
                action: 'load',
                path: this.configPath,
                error: this.configStoreError
            });
        }
    }

    saveConfigFile(reason = 'update', { configs = this.serverConfigs, expectedRevision = this.configRevision } = {}) {
        if (!this.configPath) {
            return {
                ok: false,
                status: 'config_store_disabled'
            };
        }
        let lockFd;
        let tmpPath;
        const lockPath = `${this.configPath}.lock`;
        try {
            if (this.configStoreStatus === 'load_error') throw managementError('config_invalid', this.configStoreError);
            fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
            lockFd = fs.openSync(lockPath, 'wx', 0o600);
            const diskRevision = fs.existsSync(this.configPath) ? createHash('sha256').update(fs.readFileSync(this.configPath)).digest('hex') : 'missing';
            if (expectedRevision !== this.configRevision || diskRevision !== this.configRevision) throw managementError('config_conflict', '配置已改变，请刷新后重试。');
            const servers = {};
            for (const [name, config] of configs.entries()) {
                if (this.protectedServerNames.has(name)) continue;
                Object.defineProperty(servers, name, { value: sanitizeServerConfig(config), enumerable: true });
            }
            const state = {
                version: 1,
                reason,
                updatedAt: Date.now(),
                updatedAtIso: new Date().toISOString(),
                servers
            };
            tmpPath = `${this.configPath}.${randomUUID()}.tmp`;
            const serialized = `${JSON.stringify(state, null, 2)}\n`;
            fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
            fs.renameSync(tmpPath, this.configPath);
            this.configRevision = createHash('sha256').update(serialized).digest('hex');
            this.configStoreStatus = 'saved';
            this.configStoreError = '';
            this.emitGatewayEvent('mcp.config.saved', {
                path: this.configPath,
                serverCount: this.serverConfigs.size,
                reason
            });
            return {
                ok: true,
                status: 'saved',
                path: this.configPath
            };
        } catch (error) {
            if (this.configStoreStatus !== 'load_error') this.configStoreStatus = 'save_error';
            this.configStoreError = error.code === 'config_conflict' ? error.message : '配置未保存；请检查文件权限、配置格式或其他正在保存的窗口。';
            this.emitGatewayEvent('mcp.config.error', {
                action: 'save',
                path: this.configPath,
                error: this.configStoreError
            });
            return {
                ok: false,
                status: 'save_error',
                code: error.code || 'save_error',
                error: this.configStoreError
            };
        } finally {
            if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            if (lockFd !== undefined) {
                fs.closeSync(lockFd);
                fs.unlinkSync(lockPath);
            }
        }
    }

    registerServers(raw, options = {}) {
        const entries = normalizeMcpServerEntries(raw);
        for (const { name, config } of entries) {
            if (this.ownedSources.has(name) && options.owner !== this.ownedSources.get(name)) throw managementError('protected_server', '插件连接只能由所属插件管理。');
            if (this.serverConfigs.has(name) && JSON.stringify(this.serverConfigs.get(name)) === JSON.stringify({ ...config, name })) continue;
            this.serverConfigs.set(name, {
                ...config,
                name
            });
            this.toolSchemaCache.delete(name);
            this.directoryCache.delete(name);
        }
        if (entries.length && options.persist === true) {
            this.saveConfigFile('register_servers');
        }
        return entries.map((entry) => entry.name);
    }

    removeServer(serverName, options = {}) {
        const name = normalizeString(serverName);
        if (this.ownedSources.has(name) && options.owner !== this.ownedSources.get(name)) throw managementError('protected_server', '插件连接只能由所属插件管理。');
        if (!name) {
            return false;
        }
        const removed = this.serverConfigs.delete(name);
        this.toolSchemaCache.delete(name);
        this.directoryCache.delete(name);
        const session = this.sessions.get(name);
        if (session) {
            session.shutdown().catch(() => {});
            this.sessions.delete(name);
        }
        if (removed && options.persist === true) {
            this.saveConfigFile('remove_server');
        }
        return removed;
    }

    registerRuntimeConfigs(args = {}, context = {}) {
        this.registerServers(context.mcpServers || context.mcp || context.mcpServerConfigs);
        this.registerServers(args.servers || args.mcpServers || args.mcp || args.serverConfigs);
    }

    async replaceOwnedServers(owner, configs) {
        const existing = [...this.ownedSources].filter(([, value]) => value === owner).map(([name]) => name);
        const next = normalizeMcpServerEntries(configs);
        for (const { name } of next) {
            if (this.serverConfigs.has(name) && this.ownedSources.get(name) !== owner) throw managementError('protected_server', '插件连接名称与已有配置冲突。');
        }
        for (const name of existing) {
            if (this.activeCalls.get(name) > 0) throw managementError('server_busy', '插件仍有工具调用正在执行，请稍后重试。');
        }
        for (const name of existing) {
            await this.shutdown(name);
            this.removeServer(name, { owner });
            this.ownedSources.delete(name);
            this.protectedServerNames.delete(name);
        }
        for (const { name, config } of next) {
            this.ownedSources.set(name, owner);
            this.protectedServerNames.add(name);
            this.registerServers([{ name, ...config }], { owner });
        }
    }

    getStatus() {
        return {
            serverCount: this.serverConfigs.size,
            activeSessionCount: this.sessions.size,
            configPath: this.configPath || '',
            configStoreStatus: this.configStoreStatus,
            configStoreError: this.configStoreError,
            servers: [...this.serverConfigs.entries()].map(([name, config]) =>
                publicServerConfig(name, config, this.sessions.get(name))
            )
        };
    }

    listServers() {
        return [...this.serverConfigs.entries()].map(([name, config]) =>
            publicServerConfig(name, config, this.sessions.get(name))
        );
    }

    managementSnapshot() {
        return {
            revision: this.configRevision,
            storeStatus: this.configStoreStatus,
            storeError: this.configStoreError,
            servers: [...this.serverConfigs].map(([name, config]) => {
                const session = this.sessions.get(name);
                const directory = this.directoryCache.get(name);
                let endpoint = config.command || '';
                if (config.url) {
                    try { const url = new URL(config.url); endpoint = `${url.origin}${url.pathname}`; }
                    catch { endpoint = '(invalid URL)'; }
                }
                return {
                    serverId: name,
                    displayName: config.displayName || name,
                    ownerId: this.ownedSources.get(name) || '',
                    transport: config.transport || config.type || (config.url ? 'http' : 'stdio'),
                    enabled: config.disabled !== true,
                    managed: !this.protectedServerNames.has(name),
                    endpoint,
                    status: config.disabled ? 'disabled' : session?.status || 'configured',
                    activeCalls: this.activeCalls.get(name) || 0,
                    toolCount: directory?.tools.length ?? null,
                    checkedAt: this.managementChecks.get(name)?.at || 0,
                    check: this.managementChecks.get(name)?.status || '',
                    hasCredentials: Boolean(Object.keys(config.env || {}).some(key => key !== 'ELECTRON_RUN_AS_NODE') || Object.keys(config.headers || {}).length || config.bearerTokenEnvVar || config.bearer_token_env_var),
                    editableConfig: config.managed ? {
                        transport: config.transport, disabled: config.disabled === true,
                        ...(config.url ? { url: config.url } : { command: config.command, args: config.args, cwd: config.cwd })
                    } : null
                };
            })
        };
    }

    async manage(payload) {
        const { action, params } = validateManagementRequest(payload);
        const name = params.serverId;
        if (action === 'mcpServerStatus/list') return this.managementSnapshot();
        if (action === 'config/mcpServer/reload') {
            if ([...this.activeCalls.values()].some(count => count > 0)) throw managementError('server_busy', '有 MCP 调用正在执行，请稍后刷新配置。');
            let state = {};
            let raw = '';
            try {
                if (this.configPath && fs.existsSync(this.configPath)) {
                    raw = fs.readFileSync(this.configPath, 'utf8');
                    state = parseMcpConfigFile(raw);
                }
            } catch { throw managementError('config_invalid', '配置文件无法读取或解析，已保留当前连接与原文件。'); }
            const entries = normalizeMcpServerEntries(state);
            const configs = new Map();
            for (const source of [this.initialSources[0], entries.map(entry => ({ ...entry.config, name: entry.name })), ...this.initialSources.slice(1)]) {
                for (const entry of normalizeMcpServerEntries(source)) configs.set(entry.name, { ...entry.config, name: entry.name });
            }
            for (const name of this.ownedSources.keys()) configs.set(name, this.serverConfigs.get(name));
            const old = this.serverConfigs;
            this.serverConfigs = configs;
            this.configRevision = raw ? createHash('sha256').update(raw).digest('hex') : 'missing';
            this.configStoreStatus = raw ? 'loaded' : 'missing';
            this.configStoreError = '';
            for (const [id, config] of old) {
                if (JSON.stringify(config) !== JSON.stringify(configs.get(id))) {
                    this.directoryCache.delete(id);
                    this.toolSchemaCache.delete(id);
                    this.managementChecks.delete(id);
                    await this.shutdown(id);
                } else configs.set(id, config);
            }
            return this.managementSnapshot();
        }
        if (action === 'mcpServer/tools/list') {
            return { serverId: name, tools: this.directoryCache.get(name)?.tools || [], cached: this.directoryCache.has(name) };
        }
        if (action === 'mcpServer/test') {
            try {
                await this.shutdownIfIdle(name);
                const tools = await this.loadDirectory(name, 5000, false);
                this.managementChecks.set(name, { at: Date.now(), status: 'ready' });
                return { ok: true, serverId: name, toolCount: tools.length, snapshot: this.managementSnapshot() };
            } catch (error) {
                this.managementChecks.set(name, { at: Date.now(), status: 'error' });
                return { ok: false, code: ['server_disabled', 'server_busy'].includes(error.code) ? error.code : 'connection_failed',
                    error: error.code === 'server_disabled' ? '连接已停用。' : '连接或工具目录检查失败，请核对服务地址、启动命令与授权。', snapshot: this.managementSnapshot() };
            }
        }
        if (this.protectedServerNames.has(name)) throw managementError('protected_server', '此连接由应用或启动环境配置，不能在面板覆盖。');
        const old = this.serverConfigs.get(name);
        if (action !== 'config/mcpServer/write' && !old) throw managementError('server_missing', '连接不存在，请刷新。');
        if ((this.activeCalls.get(name) || 0) > 0 && !(action === 'config/mcpServer/setEnabled' && params.enabled === false)) {
            throw managementError('server_busy', '连接有正在执行的调用，暂时不能修改或删除。');
        }
        const configs = new Map(this.serverConfigs);
        if (action === 'config/mcpServer/write') configs.set(name, { ...params.config, name });
        else if (action === 'config/mcpServer/setEnabled') configs.set(name, { ...old, disabled: !params.enabled });
        else if (action === 'config/mcpServer/remove') configs.delete(name);
        const saved = this.saveConfigFile(action, { configs, expectedRevision: params.expectedRevision });
        if (!saved.ok) throw managementError(saved.code || saved.status, saved.error || '配置不可写。');
        this.serverConfigs = configs;
        this.directoryCache.delete(name);
        this.toolSchemaCache.delete(name);
        this.managementChecks.delete(name);
        if (!(this.activeCalls.get(name) > 0)) await this.shutdown(name);
        this.emitGatewayEvent('mcp.management.changed', { serverId: name, revision: this.configRevision });
        return this.managementSnapshot();
    }

    async shutdownIfIdle(name) {
        if (this.activeCalls.get(name) > 0) throw managementError('server_busy', '连接有正在执行的调用。');
        await this.shutdown(name);
    }

    resolveServerName(value) {
        const server = normalizeString(value);
        if (server) {
            return server;
        }
        if (this.enabledServerNames().length === 1) {
            return this.enabledServerNames()[0];
        }
        return '';
    }

    async getSession(serverName) {
        const name = this.resolveServerName(serverName);
        if (this.lockedOwners.has(this.ownedSources.get(name))) throw managementError('server_busy', '插件状态正在改变，请稍后重试。');
        if (!name) {
            throw new Error('mcp_bridge requires server when multiple MCP servers are configured');
        }
        const config = this.serverConfigs.get(name);
        if (!config) {
            throw new Error(`MCP server is not configured: ${name}`);
        }
        if (config.disabled === true) throw managementError('server_disabled', 'MCP 连接已停用。');
        const fingerprint = configFingerprint(config);
        let session = this.sessions.get(name);
        if (session && session.fingerprint !== fingerprint) {
            await session.shutdown().catch(() => {});
            this.sessions.delete(name);
            session = null;
        }
        if (!session) {
            const transport = normalizeString(config.transport || config.type, config.url ? 'http' : 'stdio');
            const SessionClass = transport === 'stdio' ? McpStdioSession : McpHttpSession;
            session = new SessionClass({
                name,
                config,
                workspaceRoot: this.workspaceRoot,
                projectRoot: this.projectRoot,
                emitGatewayEvent: (type, event) => {
                    if (type === 'mcp.server.notification' && event.method === 'notifications/tools/list_changed') {
                        this.directoryCache.delete(name);
                        this.toolSchemaCache.delete(name);
                    }
                    this.emitGatewayEvent(type, event);
                }
            });
            this.sessions.set(name, session);
        }
        await session.ensureStarted();
        if (this.serverConfigs.get(name) !== config || config.disabled === true) throw managementError('config_changed', 'MCP 配置已改变，请重新发起调用。');
        return session;
    }

    enabledServerNames() {
        return [...this.serverConfigs].filter(([, config]) => config.disabled !== true).map(([name]) => name);
    }

    async listTools(serverName = '', timeoutMs = DEFAULT_MCP_TIMEOUT_MS, { useCache = false } = {}) {
        const names = serverName ? [serverName] : this.enabledServerNames();
        const results = new Array(names.length);
        let next = 0;
        const worker = async () => {
            while (next < names.length) {
                const index = next++;
                const name = names[index];
                try { results[index] = { server: name, tools: await this.loadDirectory(name, timeoutMs, useCache) }; }
                catch (error) {
                    if (serverName) throw error;
                    results[index] = { server: name, tools: [], error: 'MCP directory unavailable' };
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(4, names.length) }, worker));
        return results;
    }

    async loadDirectory(name, timeoutMs, useCache) {
        const config = this.serverConfigs.get(name);
        if (!config || config.disabled === true) throw managementError('server_disabled', 'MCP 连接不存在或已停用。');
        const cached = this.directoryCache.get(name);
        if (useCache && cached?.config === config && Date.now() - cached.at < 30000) return cached.tools;
        const previous = this.directoryLoads.get(name);
        if (previous?.config === config) return previous.promise;
        const load = { config };
        load.promise = (async () => {
            const session = await this.getSession(name);
            const tools = [];
            const cursors = new Set();
            let cursor;
            do {
                if (cursors.size >= 100) throw managementError('directory_limit', 'MCP 工具目录分页过多。');
                const result = await session.request('tools/list', cursor ? { cursor } : {}, timeoutMs);
                if (!Array.isArray(result?.tools)) throw managementError('invalid_directory', 'MCP 工具目录格式错误。');
                tools.push(...result.tools);
                cursor = result.nextCursor;
                if (cursor && (typeof cursor !== 'string' || cursors.has(cursor))) throw managementError('invalid_cursor', 'MCP 工具目录游标重复或无效。');
                if (cursor) cursors.add(cursor);
            } while (cursor);
            if (this.serverConfigs.get(name) !== config || config.disabled) throw managementError('config_changed', 'MCP 配置已改变。');
            this.cacheToolSchemas(name, tools);
            this.directoryCache.set(name, { config, tools, at: Date.now() });
            return tools;
        })();
        this.directoryLoads.set(name, load);
        try { return await load.promise; }
        finally { if (this.directoryLoads.get(name) === load) this.directoryLoads.delete(name); }
    }

    async listToolSpecs(serverName = '', timeoutMs = DEFAULT_MCP_TIMEOUT_MS, options = {}) {
        const grouped = await this.listTools(serverName, timeoutMs, options);
        return grouped.flatMap((entry) =>
            (Array.isArray(entry.tools) ? entry.tools : [])
                .map((tool) => makeMcpToolSpec(entry.server, tool))
                .filter((spec) => spec.server && spec.tool)
        );
    }

    bundledResearchSpecs(server) {
        // Only the hosted, unmodified bundled server has a static tools/list.
        // Never import a script selected by an MCP configuration.
        const name = 'ailis_research';
        const config = this.builtinResearchConfig;
        if (!process.env.AILIS_HOSTED_DATA_ROOT || !config || config.disabled ||
            this.serverConfigs.get(name) !== config || this.sessions.has(name) ||
            (server ? server !== name : this.serverConfigs.size !== 1) ||
            config.transport !== 'stdio' || config.command !== process.execPath ||
            config.env?.AILIS_RESEARCH_MCP_BUILTIN !== '1' || config.args?.length !== 1 ||
            config.args[0] !== path.resolve(__dirname, '../scripts/mcp-ailis-research-server.cjs')) {
            return null;
        }
        try {
            const { TOOLS } = require('../scripts/mcp-ailis-research-server.cjs');
            if (!Array.isArray(TOOLS) || !TOOLS.length) return null;
            // Match the stdio JSON boundary; no schema objects are shared across tenants.
            return JSON.parse(JSON.stringify(TOOLS)).map(tool => makeMcpToolSpec(name, tool))
                .filter(spec => spec.server && spec.tool);
        } catch {
            return null;
        }
    }

    async searchToolSpecs({ query = '', server = '', limit = 8, timeoutMs = DEFAULT_MCP_TIMEOUT_MS } = {}) {
        const specs = this.bundledResearchSpecs(server) ?? await this.listToolSpecs(server, timeoutMs, { useCache: true });
        const needle = normalizeString(query).toLowerCase();
        const boundedLimit = Math.max(1, Math.min(Number(limit) || 8, 50));
        if (!needle) {
            return rankToolSearchResults(specs, 'specific document pdf media file api tool', boundedLimit);
        }
        return rankToolSearchResults(specs, query, boundedLimit);
    }

    cacheToolSchemas(serverName, tools = []) {
        const name = normalizeString(serverName);
        if (!name) {
            return;
        }
        const cache = new Map();
        for (const tool of Array.isArray(tools) ? tools : []) {
            const toolName = normalizeString(tool?.name || tool?.id);
            if (toolName) {
                cache.set(toolName, tool?.inputSchema || tool?.input_schema || {});
            }
        }
        this.toolSchemaCache.set(name, cache);
    }

    async getToolInputSchema(serverName, toolName, timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        const server = this.resolveServerName(serverName);
        const tool = normalizeString(toolName);
        if (!server || !tool) {
            return null;
        }
        let cache = this.toolSchemaCache.get(server);
        if (!cache || !cache.has(tool)) {
            await this.listTools(server, timeoutMs).catch(() => []);
            cache = this.toolSchemaCache.get(server);
        }
        return cache?.get(tool) || null;
    }

    async listResources(serverName = '', timeoutMs = DEFAULT_MCP_TIMEOUT_MS, options = {}) {
        const names = serverName ? [serverName] : this.enabledServerNames();
        const results = [];
        for (const name of names) {
            const session = await this.getSession(name);
            const params = typeof options?.cursor === 'string' ? { cursor: options.cursor } : {};
            const resourcesResult = options?.kind === 'resourceTemplates' ? {} :
                await session.request('resources/list', params, timeoutMs).catch((error) => ({
                resources: [],
                error: error.message || String(error)
            }));
            const templatesResult = options?.kind === 'resources' ? {} :
                await session.request('resources/templates/list', params, timeoutMs).catch(error => ({
                resourceTemplates: [], error: options?.kind === 'resourceTemplates' ? error.message : ''
            }));
            results.push({
                server: name,
                resources: Array.isArray(resourcesResult?.resources) ? resourcesResult.resources : [],
                resourceTemplates: Array.isArray(templatesResult?.resourceTemplates)
                    ? templatesResult.resourceTemplates
                    : [],
                ...(options?.kind && (resourcesResult.nextCursor || templatesResult.nextCursor)
                    ? { nextCursor: resourcesResult.nextCursor || templatesResult.nextCursor } : {}),
                error: resourcesResult?.error || templatesResult?.error || ''
            });
        }
        return results;
    }

    async readResource({ server, uri, timeoutMs }) {
        const session = await this.getSession(server);
        return await session.request('resources/read', { uri }, timeoutMs || DEFAULT_MCP_TIMEOUT_MS);
    }

    async listPrompts(serverName = '', timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
        const names = serverName ? [serverName] : this.enabledServerNames();
        const results = [];
        for (const name of names) {
            const session = await this.getSession(name);
            const result = await session.request('prompts/list', {}, timeoutMs).catch((error) => ({
                prompts: [],
                error: error.message || String(error)
            }));
            results.push({
                server: name,
                prompts: Array.isArray(result?.prompts) ? result.prompts : [],
                error: result?.error || ''
            });
        }
        return results;
    }

    async getPrompt({ server, prompt, args, timeoutMs }) {
        const session = await this.getSession(server);
        return await session.request(
            'prompts/get',
            {
                name: prompt,
                arguments: args || {}
            },
            timeoutMs || DEFAULT_MCP_TIMEOUT_MS
        );
    }

    async healthCheck(serverName = '', timeoutMs = 5000) {
        const names = serverName ? [serverName] : this.enabledServerNames();
        const results = [];
        for (const name of names) {
            const startedAt = Date.now();
            try {
                const session = await this.getSession(name);
                const tools = await session.request('tools/list', {}, timeoutMs).catch((error) => ({
                    tools: [],
                    error: error.message || String(error)
                }));
                results.push({
                    server: name,
                    ok: !tools?.error,
                    status: tools?.error ? 'degraded' : 'healthy',
                    latencyMs: Date.now() - startedAt,
                    transport: normalizeString(session.config.transport || session.config.type, session.config.url ? 'http' : 'stdio'),
                    toolCount: Array.isArray(tools?.tools) ? tools.tools.length : 0,
                    error: tools?.error || ''
                });
            } catch (error) {
                results.push({
                    server: name,
                    ok: false,
                    status: 'error',
                    latencyMs: Date.now() - startedAt,
                    error: error?.message || String(error)
                });
            }
        }
        return results;
    }

    async callTool({ server, tool, args, meta, timeoutMs }) {
        const name = this.resolveServerName(server);
        this.activeCalls.set(name, (this.activeCalls.get(name) || 0) + 1);
        try {
            const session = await this.getSession(server);
            const inputSchema = await this.getToolInputSchema(server, tool, timeoutMs || DEFAULT_MCP_TIMEOUT_MS);
            if (inputSchema && Object.keys(inputSchema).length) {
                const errors = validateAgainstSchema(args || {}, inputSchema);
                if (errors.length) {
                    const error = new Error(`MCP tool arguments failed inputSchema validation: ${errors.join('; ')}`);
                    error.details = {
                        status: 'invalid_mcp_tool_args',
                        server,
                        tool,
                        errors,
                        inputSchema
                    };
                    throw error;
                }
            }
            const params = {
                name: tool,
                arguments: args || {}
            };
            if (meta !== undefined) {
                params._meta = meta;
            }
            if (this.serverConfigs.get(name) !== session.config || session.config.disabled === true) throw managementError('config_changed', 'MCP 配置已改变，请重新发起调用。');
            return await session.request('tools/call', params, timeoutMs || DEFAULT_MCP_TIMEOUT_MS);
        } finally {
            const remaining = (this.activeCalls.get(name) || 1) - 1;
            if (remaining) this.activeCalls.set(name, remaining);
            else {
                this.activeCalls.delete(name);
                if (this.serverConfigs.get(name)?.disabled) await this.shutdown(name);
            }
        }
    }

    async shutdown(serverName = '') {
        const names = serverName ? [serverName] : [...this.sessions.keys()];
        for (const name of names) {
            const session = this.sessions.get(name);
            if (session) {
                await session.shutdown().catch(() => {});
                this.sessions.delete(name);
            }
        }
    }
}

module.exports = {
    AILISMcpManager,
    normalizeMcpServerEntries
};
