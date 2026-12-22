const { validateAgainstSchema } = require('./ailis-tool-contracts.cjs');

const serverId = { type: 'string', minLength: 1, maxLength: 80, pattern: '^[A-Za-z0-9][A-Za-z0-9_.-]*$' };
const revision = { type: 'string', minLength: 1, maxLength: 80 };
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const MCP_MANAGEMENT_SCHEMAS = Object.freeze({
    'mcpServerStatus/list': schema({}),
    'config/mcpServer/reload': schema({}),
    'config/mcpServer/write': schema({ serverId, config: { type: 'object' }, expectedRevision: revision }, ['serverId', 'config', 'expectedRevision']),
    'config/mcpServer/setEnabled': schema({ serverId, enabled: { type: 'boolean' }, expectedRevision: revision }, ['serverId', 'enabled', 'expectedRevision']),
    'config/mcpServer/remove': schema({ serverId, expectedRevision: revision }, ['serverId', 'expectedRevision']),
    'mcpServer/test': schema({ serverId }, ['serverId']),
    'mcpServer/tools/list': schema({ serverId }, ['serverId'])
});

function managementError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function normalizeManagedMcpConfig(input) {
    const allowed = new Set(['transport', 'type', 'command', 'args', 'cwd', 'url', 'disabled']);
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.has(key))) {
        throw managementError('invalid_config', '配置含不支持的字段。此阶段不导入凭据、环境变量或安装脚本。');
    }
    const transport = input.transport || input.type || (input.url ? 'http' : 'stdio');
    if (input.disabled !== undefined && typeof input.disabled !== 'boolean') throw managementError('invalid_config', 'disabled 必须为布尔值。');
    const config = { transport, disabled: input.disabled !== false, managed: true, timeoutMs: 5000 };
    if (transport === 'stdio') {
        if (typeof input.command !== 'string' || !input.command.trim() || input.command.length > 4096 || /[\r\n\0]/.test(input.command)) {
            throw managementError('invalid_config', '请填写有效的可执行文件或命令。');
        }
        if (input.url !== undefined || (input.args !== undefined && (!Array.isArray(input.args) || input.args.length > 100 || input.args.some(arg => typeof arg !== 'string' || arg.length > 8192 || arg.includes('\0'))))) {
            throw managementError('invalid_config', 'STDIO 参数必须是字符串数组，不能同时设置 URL。');
        }
        if (input.cwd !== undefined && (typeof input.cwd !== 'string' || input.cwd.length > 4096 || input.cwd.includes('\0'))) throw managementError('invalid_config', '工作目录无效。');
        Object.assign(config, { command: input.command.trim(), args: input.args || [], cwd: input.cwd || '', envMode: 'minimal' });
    } else if (transport === 'http' || transport === 'streamable-http') {
        let url;
        try { url = new URL(input.url); } catch { throw managementError('invalid_config', '请填写有效的 MCP 地址。'); }
        const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) {
            throw managementError('invalid_config', '使用 HTTPS，或本机 HTTP 地址；不要在地址中放入凭据、查询参数或片段。');
        }
        if (input.command !== undefined || input.args !== undefined || input.cwd !== undefined) throw managementError('invalid_config', 'HTTP 连接不能包含本地启动命令。');
        Object.assign(config, { transport: 'http', url: url.href });
    } else {
        throw managementError('invalid_config', '仅支持 STDIO 或 Streamable HTTP。');
    }
    return config;
}

function validateManagementRequest(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(key => !['action', 'params'].includes(key))) {
        throw managementError('invalid_request', '无效的扩展管理请求。');
    }
    const contract = MCP_MANAGEMENT_SCHEMAS[payload.action];
    if (!contract || !Object.hasOwn(MCP_MANAGEMENT_SCHEMAS, payload.action)) throw managementError('invalid_action', '不支持此扩展管理操作。');
    const params = payload.params || {};
    if (JSON.stringify(params).length > 131072 || validateAgainstSchema(params, contract).length
        || (params.serverId !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(params.serverId))
        || ['__proto__', 'constructor', 'prototype'].includes(params.serverId)) {
        throw managementError('invalid_request', '扩展管理参数无效。');
    }
    if (payload.action === 'config/mcpServer/write') return { action: payload.action, params: { ...params, config: normalizeManagedMcpConfig(params.config) } };
    return { action: payload.action, params };
}

function parseMcpConfigFile(raw) {
    const state = JSON.parse(raw);
    if (!state || typeof state !== 'object') throw managementError('config_invalid', 'MCP 配置必须是对象。');
    const entries = state.servers ?? state.mcpServers ?? state;
    // Older configurations can contain one server instead of a named map.
    if (!Array.isArray(entries) && entries && typeof entries === 'object'
        && ['command', 'transport', 'url'].some(key => typeof entries[key] === 'string' && entries[key])) return entries;
    if (!entries || typeof entries !== 'object' || Object.values(entries).some(value => !value || typeof value !== 'object' || Array.isArray(value))) {
        throw managementError('config_invalid', 'MCP 服务配置格式无效。');
    }
    return entries;
}

function isTrustedExtensionsSender(event, window, expectedUrl) {
    if (!window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return false;
    try {
        const actual = new URL(event.senderFrame.url);
        const expected = new URL(expectedUrl);
        actual.hash = ''; actual.search = ''; expected.hash = ''; expected.search = '';
        return actual.href === expected.href;
    } catch { return false; }
}

module.exports = { MCP_MANAGEMENT_SCHEMAS, managementError, validateManagementRequest, normalizeManagedMcpConfig, isTrustedExtensionsSender, parseMcpConfigFile };
