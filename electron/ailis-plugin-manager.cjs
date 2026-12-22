const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { inspectPluginPackage } = require('./ailis-plugin-package.cjs');
const { ailisMcpToolId, sanitizeAilisMcpNamePart } = require('./ailis-mcp-adapter.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);

function validatePluginRequest(payload) {
    const fields = {
        'plugin/list': [], 'plugin/install': ['previewToken', 'expectedRevision'],
        'plugin/setEnabled': ['pluginId', 'enabled', 'expectedRevision'],
        'plugin/uninstall': ['pluginId', 'expectedRevision']
    };
    if (!object(payload) || !fields[payload.action] || Object.keys(payload).some(key => !['action', 'params'].includes(key))) fail('invalid_request', '插件操作无效。');
    const params = payload.params || {};
    if (!object(params) || Object.keys(params).some(key => !fields[payload.action].includes(key))
        || fields[payload.action].some(key => !(key in params))) fail('invalid_request', '插件操作参数无效。');
    if (params.pluginId !== undefined && !/^[a-f0-9]{16}$/.test(params.pluginId)) fail('invalid_request', '插件标识无效。');
    if (params.enabled !== undefined && typeof params.enabled !== 'boolean') fail('invalid_request', '启用状态无效。');
    if (params.expectedRevision !== undefined && !/^(missing|[a-f0-9]{64})$/.test(params.expectedRevision)) fail('invalid_request', '插件配置版本无效。');
    if (params.previewToken !== undefined && !/^[a-f0-9-]{36}$/.test(params.previewToken)) fail('invalid_request', '插件预览已失效。');
    return { action: payload.action, params };
}

class AILISPluginManager {
    constructor({ root, mcpManager, emitGatewayEvent = () => {}, nodePath = process.execPath }) {
        this.root = path.resolve(root);
        this.packages = path.join(this.root, 'packages');
        this.profilePath = path.join(this.root, 'profile.json');
        this.mcpManager = mcpManager;
        this.nodePath = nodePath;
        this.emit = emitGatewayEvent;
        this.records = [];
        this.states = new Map();
        this.revision = 'missing';
        this.storeError = '';
        this.inFlight = false;
        this.startPromise = null;
    }

    readProfile() {
        if (!fs.existsSync(this.profilePath)) return { revision: 'missing', plugins: [] };
        if (fs.statSync(this.profilePath).size > 256 * 1024) fail('plugin_profile_invalid', '插件配置过大。');
        const raw = fs.readFileSync(this.profilePath);
        const value = JSON.parse(raw.toString('utf8'));
        if (value.version !== 1 || !Array.isArray(value.plugins) || value.plugins.length > 32) fail('plugin_profile_invalid', '插件配置无效。');
        const ids = new Set();
        for (const record of value.plugins) {
            if (!object(record) || !/^[a-f0-9]{16}$/.test(record.id) || !/^[a-f0-9]{64}$/.test(record.contentHash)
                || typeof record.enabled !== 'boolean' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.name)
                || hash(record.name).slice(0, 16) !== record.id || ids.has(record.id)) fail('plugin_profile_invalid', '插件配置无效。');
            ids.add(record.id);
        }
        return { revision: hash(raw), plugins: value.plugins };
    }

    directory(record) { return path.join(this.packages, `${record.id}-${record.contentHash}`); }
    serverIds(record) { return [...this.mcpManager.ownedSources].filter(([, owner]) => owner === record.id).map(([name]) => name); }
    assertIdle(record) {
        if (this.serverIds(record).some(name => this.mcpManager.activeCalls.get(name) > 0)) fail('server_busy', '插件仍有工具调用正在执行，请稍后重试。');
    }
    snapshot() {
        return { revision: this.revision, storeError: this.storeError, plugins: this.records.map(record => {
            const state = this.states.get(record.id) || { status: record.enabled ? 'pending' : 'disabled' };
            const ids = this.serverIds(record);
            const failed = ids.some(id => ['exited', 'error'].includes(this.mcpManager.sessions.get(id)?.status));
            return { pluginId: record.id, name: record.name, version: record.version, enabled: record.enabled,
                contentHash: record.contentHash, ...state, ...(failed ? { status: 'failed', error: '插件进程已退出，请停用后重新启用。' } : {}),
                serverIds: ids, toolCount: ids.reduce((sum, id) => sum + (this.mcpManager.directoryCache.get(id)?.tools.length || 0), 0) };
        }) };
    }

    async start() {
        if (this.startPromise) return this.startPromise;
        this.startPromise = (async () => {
            try {
                const profile = this.readProfile();
                this.records = profile.plugins;
                this.revision = profile.revision;
                let cursor = 0;
                const next = async () => {
                    while (cursor < this.records.length) {
                        const record = this.records[cursor++];
                        if (record.enabled) await this.activate(record);
                    }
                };
                const workers = Array.from({ length: Math.min(4, this.records.length) }, next);
                await Promise.all(workers);
            } catch { this.storeError = '插件配置无法读取；未加载任何新插件，原文件保持不变。'; }
            return this.snapshot();
        })();
        return this.startPromise;
    }

    async activate(record) {
        this.states.set(record.id, { status: 'loading' });
        try {
            const { preview, runtime } = await inspectPluginPackage(this.directory(record), { includeFiles: true });
            if (preview.contentHash !== record.contentHash || preview.compatibility !== 'supported') fail('package_changed', '插件文件与已确认版本不一致，请卸载后重新安装。');
            const configs = {};
            if (runtime.entry || preview.skills.length) configs[`plugin_${record.id}_runtime`] = {
                displayName: preview.name,
                transport: 'stdio', command: this.nodePath,
                args: [path.join(__dirname, 'ailis-plugin-worker.cjs'), this.directory(record), record.contentHash],
                cwd: this.directory(record), envMode: 'minimal', env: { ELECTRON_RUN_AS_NODE: '1' },
                gracefulShutdown: true, timeoutMs: 8000
            };
            if (Object.keys(runtime.serverConfigs).length > 16) fail('package_limit', '单个插件最多声明 16 个 MCP 连接。');
            for (const [name, config] of Object.entries(runtime.serverConfigs)) configs[`plugin_${record.id}_${hash(name).slice(0, 8)}`] = { ...config, displayName: `${preview.name} / ${name}` };
            await this.mcpManager.replaceOwnedServers(record.id, configs);
            for (const name of Object.keys(configs)) {
                if (!configs[name].disabled) {
                    const tools = await this.mcpManager.loadDirectory(name, 8000, false);
                    const names = new Set();
                    for (const tool of tools) {
                        const id = ailisMcpToolId({ server: name, tool: tool.name });
                        if (id.length > 64 || sanitizeAilisMcpNamePart(tool.name) !== tool.name || names.has(id)) fail('plugin_tool_name', '插件工具名过长、重复或包含不支持的字符。');
                        names.add(id);
                    }
                }
            }
            this.states.set(record.id, { status: 'active', skillCount: preview.skills.length });
        } catch (error) {
            await this.mcpManager.replaceOwnedServers(record.id, {}).catch(() => {});
            this.states.set(record.id, { status: 'failed', error: ['package_changed', 'plugin_tool_name'].includes(error.code) ? error.message : '插件启动失败；请检查入口、依赖与 MCP 地址。', code: error.code || 'plugin_start_failed' });
        }
        this.emit('plugin.changed', { pluginId: record.id, status: this.states.get(record.id).status });
    }

    async mutate(expectedRevision, operation, changingId = '') {
        await this.start();
        if (this.inFlight) fail('server_busy', '另一个插件操作尚未完成。');
        this.inFlight = true;
        let lock;
        let temporary;
        const lockPath = `${this.profilePath}.lock`;
        try {
            fs.mkdirSync(this.packages, { recursive: true });
            lock = fs.openSync(lockPath, 'wx', 0o600);
            const disk = this.readProfile();
            if (this.storeError || disk.revision !== this.revision || expectedRevision !== this.revision) fail('config_conflict', '插件配置已变化或无法读取，请重启后检查。');
            if (changingId) {
                this.assertIdle({ id: changingId });
                this.mcpManager.lockedOwners.add(changingId);
            }
            const next = structuredClone(this.records);
            const afterCommit = await operation(next);
            const raw = `${JSON.stringify({ version: 1, plugins: next }, null, 2)}\n`;
            temporary = `${this.profilePath}.${randomUUID()}.tmp`;
            fs.writeFileSync(temporary, raw, { flag: 'wx', mode: 0o600 });
            fs.renameSync(temporary, this.profilePath);
            this.records = next;
            this.revision = hash(raw);
            // The profile commit is synchronous; no new call can enter the old configuration.
            if (changingId) await this.mcpManager.replaceOwnedServers(changingId, {});
            this.mcpManager.lockedOwners.delete(changingId);
            await afterCommit?.();
            this.emit('plugin.changed', { revision: this.revision });
            return this.snapshot();
        } finally {
            if (temporary && fs.existsSync(temporary)) fs.unlinkSync(temporary);
            if (lock !== undefined) { fs.closeSync(lock); fs.unlinkSync(lockPath); }
            this.inFlight = false;
            this.mcpManager.lockedOwners.delete(changingId);
        }
    }

    async install(source, contentHash, expectedRevision) {
        return this.mutate(expectedRevision, async next => {
            const { preview, files } = await inspectPluginPackage(source, { includeFiles: true });
            if (preview.contentHash !== contentHash) fail('package_changed', '插件内容已变化，请重新预览并确认。');
            if (preview.compatibility !== 'supported') fail('package_incompatible', '请先解决插件兼容性问题。');
            const id = hash(preview.name).slice(0, 16);
            if (next.some(record => record.id === id)) fail('plugin_exists', '已安装同名插件；请先卸载旧版本。');
            if (next.length >= 32) fail('package_limit', '最多安装 32 个插件。');
            const record = { id, name: preview.name, version: preview.version, contentHash, enabled: true };
            const target = this.directory(record);
            const staging = path.join(this.packages, `.install-${randomUUID()}`);
            try {
                for (const [relative, data] of files) {
                    const destination = path.join(staging, relative);
                    fs.mkdirSync(path.dirname(destination), { recursive: true });
                    fs.writeFileSync(destination, data, { flag: 'wx', mode: 0o600 });
                }
                const copied = await inspectPluginPackage(staging);
                if (copied.contentHash !== contentHash) fail('package_changed', '插件复制校验失败。');
                if (fs.existsSync(target)) {
                    if ((await inspectPluginPackage(target)).contentHash !== contentHash) fail('package_changed', '安装目录中已有不同内容，未覆盖。');
                } else fs.renameSync(staging, target);
            } finally {
                this.removePackageDirectory(staging);
            }
            next.push(record);
            return () => this.activate(record);
        });
    }

    async setEnabled(id, enabled, revision) {
        return this.mutate(revision, async next => {
            const record = next.find(item => item.id === id);
            if (!record) fail('plugin_missing', '插件不存在。');
            this.assertIdle(record);
            record.enabled = enabled;
            return async () => {
                await this.mcpManager.replaceOwnedServers(id, {});
                if (enabled) await this.activate(record);
                else this.states.set(id, { status: 'disabled' });
            };
        }, id);
    }

    async uninstall(id, revision) {
        return this.mutate(revision, async next => {
            const index = next.findIndex(item => item.id === id);
            if (index < 0) fail('plugin_missing', '插件不存在。');
            const [record] = next.slice(index, index + 1);
            this.assertIdle(record);
            next.splice(index, 1);
            return async () => {
                await this.mcpManager.replaceOwnedServers(id, {});
                this.states.delete(id);
                this.removePackageDirectory(this.directory(record));
            };
        }, id);
    }

    removePackageDirectory(directory) {
        const resolved = path.resolve(directory);
        if (path.dirname(resolved) !== path.resolve(this.packages) || !/^(?:\.install-[a-f0-9-]+|[a-f0-9]{16}-[a-f0-9]{64})$/.test(path.basename(resolved))) throw new Error('Invalid plugin cleanup target');
        if (!fs.existsSync(resolved)) return;
        if (fs.lstatSync(resolved).isSymbolicLink()) throw new Error('Plugin cleanup target is a link');
        if (path.dirname(fs.realpathSync(resolved)) !== fs.realpathSync(this.packages)) throw new Error('Plugin cleanup target escapes package storage');
        fs.rmSync(resolved, { recursive: true, force: true });
    }

    async shutdown() {
        await this.startPromise;
        for (const record of this.records) await this.mcpManager.replaceOwnedServers(record.id, {});
        this.states.clear();
        this.startPromise = null;
    }
}

module.exports = { AILISPluginManager, validatePluginRequest };
