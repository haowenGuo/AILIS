const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const YAML = require('yaml');
const { normalizeManagedMcpConfig } = require('./ailis-mcp-management.cjs');

const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';
const LIMITS = Object.freeze({ files: 2048, entries: 4096, depth: 16, fileBytes: 8 * 1024 * 1024, totalBytes: 32 * 1024 * 1024, metadataBytes: 256 * 1024 });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const boundedText = (value, max) => typeof value === 'string' && value.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value);

function validatePluginReadRequest(payload) {
    if (!object(payload) || payload.action !== 'plugin/read' || Object.keys(payload).some(key => !['action', 'params'].includes(key))
        || (payload.params !== undefined && (!object(payload.params) || Object.keys(payload.params).length))) fail('invalid_request', '插件预览不接受路径或执行参数，请通过目录选择器打开。');
}

function relativePackagePath(value) {
    if (!boundedText(value, 512) || !value.startsWith('./') || value.includes('\\') || value.includes(':')) fail('package_path', '包内路径必须是以 ./ 开头的相对路径。');
    const relative = value.slice(2).replace(/\/$/, '');
    if (!relative || relative.split('/').some(part => !part || part === '.' || part === '..')) fail('package_path', '包内路径不能越界或包含空路径段。');
    return relative;
}

function inside(root, target) {
    const relative = path.relative(root, target);
    return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

async function checkedPath(root, target) {
    const stat = await fs.promises.lstat(target);
    const real = await fs.promises.realpath(target);
    if (stat.isSymbolicLink() || !inside(root, real) || path.relative(target, real) !== '') fail('package_link', '插件目录不能包含链接、重定向或越界路径。');
    return stat;
}

async function readChecked(root, absolute, maxBytes) {
    const expected = await checkedPath(root, absolute);
    if (!expected.isFile() || expected.size > maxBytes) fail('package_limit', '插件文件类型或大小超出支持范围。');
    const handle = await fs.promises.open(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
        const before = await handle.stat();
        await checkedPath(root, absolute);
        if (before.dev !== expected.dev || before.ino !== expected.ino || before.size !== expected.size) fail('package_changed', '检查期间插件文件发生变化，请重试。');
        const buffer = Buffer.alloc(expected.size + 1);
        let offset = 0;
        while (offset < buffer.length) {
            const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
            if (!bytesRead) break;
            offset += bytesRead;
        }
        const after = await handle.stat();
        if (offset !== expected.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) fail('package_changed', '检查期间插件文件发生变化，请重试。');
        return buffer.subarray(0, offset);
    } finally { await handle.close(); }
}

async function scanPackage(root) {
    const files = new Map();
    const directories = new Set(['']);
    const names = new Set();
    let totalBytes = 0;
    let entries = 0;
    async function walk(relative, depth) {
        if (depth > LIMITS.depth) fail('package_limit', '插件目录层级过深。');
        const absolute = path.join(root, relative);
        if (!(await checkedPath(root, absolute)).isDirectory()) fail('package_path', '插件目录无效。');
        for await (const entry of await fs.promises.opendir(absolute)) {
            if (++entries > LIMITS.entries) fail('package_limit', '插件包含过多目录项。');
            if (/[\\:\x00-\x1f]/.test(entry.name) || /[. ]$/.test(entry.name)) fail('package_path', '插件含不兼容的文件名。');
            const rel = relative ? `${relative}/${entry.name}` : entry.name;
            const folded = rel.toLowerCase();
            if (names.has(folded)) fail('package_collision', '插件包含大小写冲突的路径。');
            names.add(folded);
            const target = path.join(root, rel);
            const stat = await checkedPath(root, target);
            if (stat.isDirectory()) { directories.add(rel); await walk(rel, depth + 1); }
            else {
                if (files.size >= LIMITS.files || stat.size + totalBytes > LIMITS.totalBytes) fail('package_limit', '插件文件数量或总大小超出支持范围。');
                const data = await readChecked(root, target, LIMITS.fileBytes);
                totalBytes += data.length;
                files.set(rel, { path: rel, bytes: data.length, sha256: hash(data) });
            }
        }
    }
    await walk('', 0);
    const inventory = [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    return { files, directories, totalBytes, contentHash: hash(JSON.stringify(inventory)) };
}

function parseYaml(text) {
    try {
        const document = YAML.parseDocument(text, { uniqueKeys: true, prettyErrors: false, strict: true, stringKeys: true, logLevel: 'silent' });
        if (document.errors.length || document.warnings.length) fail('package_metadata', '插件元数据格式无效。');
        return document.toJS({ maxAliasCount: 0 });
    } catch { fail('package_metadata', '插件元数据无效，或包含不支持的 YAML 别名/标签。'); }
}

async function inspectPluginPackage(directory, { includeFiles = false } = {}) {
    if (!boundedText(directory, 4096) || !path.isAbsolute(directory)) fail('package_path', '请选择本地插件目录。');
    if ((await fs.promises.lstat(directory)).isSymbolicLink()) fail('package_link', '不能以链接作为插件目录。');
    const root = await fs.promises.realpath(directory);
    const scan = await scanPackage(root);
    const { files, directories } = scan;
    const issues = [];
    const issue = (code, message, component = '') => issues.push({ code, message, component, severity: 'blocked' });
    async function textFile(relative) {
        const record = files.get(relative);
        if (!record) fail('package_missing', '插件声明的文件不存在。');
        const buffer = await readChecked(root, path.join(root, relative), LIMITS.metadataBytes);
        if (hash(buffer) !== record.sha256) fail('package_changed', '检查期间插件文件发生变化，请重试。');
        return buffer.toString('utf8').replace(/^\uFEFF/, '');
    }
    async function jsonFile(relative) {
        const text = await textFile(relative);
        let value;
        try { value = JSON.parse(text); } catch { fail('package_metadata', '插件 JSON 格式无效。'); }
        parseYaml(text); // Reject duplicate JSON keys instead of silently taking the last value.
        if (!object(value)) fail('package_metadata', '插件 JSON 必须是对象。');
        return value;
    }
    const portable = files.has('plugin.json');
    const legacy = files.has('.codex-plugin/plugin.json');
    const standalone = !portable && !legacy && files.has('SKILL.md');
    if (!portable && !legacy && !standalone) fail('package_missing', '未找到 plugin.json、兼容清单或 SKILL.md。');
    const format = portable ? 'agent-plugins-1.0' : legacy ? 'codex-compatibility' : 'standalone-skill';
    const manifestPath = portable ? 'plugin.json' : legacy ? '.codex-plugin/plugin.json' : 'SKILL.md';
    const manifest = standalone ? {} : await jsonFile(manifestPath);
    const allowed = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions', ...(!portable ? ['skills', 'mcpServers', 'apps', 'hooks', 'interface', 'onboardingSkill'] : [])]);
    if (Object.keys(manifest).some(key => !allowed.has(key))) issue('unsupported_manifest', '清单包含尚不支持的字段。');
    if (portable && manifest.$schema !== PLUGIN_SCHEMA) issue('unsupported_schema', '插件清单 Schema 版本不受支持。');
    if (!standalone && (!boundedText(manifest.name, 80) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name)
        || !boundedText(manifest.version, 80) || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)*$/.test(manifest.version))) fail('package_metadata', '插件需要有效的名称和版本号。');
    if (manifest.description !== undefined && !boundedText(manifest.description, 2048)) fail('package_metadata', '插件描述无效或过长。');
    let overlay = portable ? {} : manifest;
    if (portable) {
        if (manifest.extensions !== undefined && !object(manifest.extensions)) fail('package_metadata', '插件扩展元数据无效。');
        if (manifest.extensions && Object.keys(manifest.extensions).some(key => !['com.openai', 'org.ailis'].includes(key))) issue('unsupported_extension', '插件声明了其他平台扩展。');
        if (object(manifest.extensions?.['com.openai'])) overlay = manifest.extensions['com.openai'];
        else if (manifest.extensions?.['com.openai'] !== undefined) fail('package_metadata', '插件扩展元数据无效。');
        else if (legacy) overlay = await jsonFile('.codex-plugin/plugin.json');
    }
    if (Object.keys(overlay).some(key => !['name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'skills', 'mcpServers', 'interface', 'apps', 'hooks', 'onboardingSkill'].includes(key))) issue('unsupported_overlay', '兼容层包含尚不支持的字段。');
    if (overlay.hooks !== undefined || files.has('hooks/hooks.json')) issue('unsupported_hooks', '插件包含尚不支持的生命周期 Hooks。');
    if (overlay.apps !== undefined || files.has('.app.json')) issue('unsupported_apps', '插件依赖平台专属连接器。');
    if (overlay.onboardingSkill !== undefined) {
        relativePackagePath(overlay.onboardingSkill);
        issue('unsupported_onboarding', '插件声明了尚未接入的初始化 Skill。');
    }
    const native = manifest.extensions?.['org.ailis'];
    let entry = '';
    if (native !== undefined) {
        if (!object(native) || native.apiVersion !== 1 || Object.keys(native).some(key => !['apiVersion', 'entry', 'config'].includes(key))
            || (native.config !== undefined && !object(native.config))) fail('package_metadata', 'AILIS 插件需要 apiVersion: 1、entry 和可选 config 对象。');
        entry = relativePackagePath(native.entry);
        if (!files.has(entry) || !/\.(cjs|mjs|js)$/.test(entry)) fail('package_missing', 'AILIS 插件入口必须是包内已有的 JavaScript 文件。');
    }
    const skills = [];
    async function readSkill(relative) {
        const text = await textFile(relative);
        const lines = text.split(/\r?\n/);
        const end = lines.findIndex((line, index) => index > 0 && line === '---');
        if (lines[0] !== '---' || end < 2) fail('package_metadata', 'SKILL.md 缺少有效的 YAML 元数据。');
        const meta = parseYaml(lines.slice(1, end).join('\n'));
        if (!object(meta) || !boundedText(meta.name, 64) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.name)
            || !boundedText(meta.description, 2048) || !meta.description.trim() || !lines.slice(end + 1).join('\n').trim()) fail('package_metadata', 'Skill 需要有效的名称、描述和正文。');
        if (skills.some(skill => skill.name === meta.name)) issue('duplicate_skill', '同一插件中存在同名 Skill。', relative);
        const agentPath = path.posix.join(path.posix.dirname(relative), 'agents/openai.yaml');
        let implicit = true;
        if (files.has(agentPath)) {
            const agent = parseYaml(await textFile(agentPath));
            if (!object(agent)) fail('package_metadata', 'Skill 的 agents/openai.yaml 格式无效。');
            if (agent.dependencies !== undefined) issue('skill_dependencies', 'Skill 的依赖需要单独配置。', relative);
            if (agent.policy?.allow_implicit_invocation !== undefined) {
                if (typeof agent.policy.allow_implicit_invocation !== 'boolean') fail('package_metadata', 'Skill 的调用策略无效。');
                implicit = agent.policy.allow_implicit_invocation;
            }
            if (Object.keys(agent).some(key => !['interface', 'policy', 'dependencies'].includes(key))
                || (agent.policy !== undefined && (!object(agent.policy) || Object.keys(agent.policy).some(key => key !== 'allow_implicit_invocation')))) issue('unsupported_skill_policy', 'Skill 包含尚不支持的策略。', relative);
        }
        skills.push({ name: meta.name, description: meta.description, path: relative, contentHash: files.get(relative).sha256, allowImplicitInvocation: implicit });
    }
    if (standalone) await readSkill('SKILL.md');
    else {
        const declaredRoots = portable ? ['./skills/'] : overlay.skills === undefined ? ['./skills/'] : Array.isArray(overlay.skills) ? overlay.skills : [overlay.skills];
        for (const declared of declaredRoots) {
            const skillRoot = relativePackagePath(declared);
            if (!directories.has(skillRoot)) {
                if (!portable && overlay.skills !== undefined) fail('package_missing', '清单声明的 Skill 目录不存在。');
                continue;
            }
            for (const file of [...files.keys()].sort()) {
                if (file.startsWith(`${skillRoot}/`) && file.endsWith('/SKILL.md') && file.slice(skillRoot.length + 1).split('/').length === 2) await readSkill(file);
            }
        }
    }
    const servers = [];
    const serverConfigs = {};
    let mcpPath = portable ? (files.has('mcp.json') ? 'mcp.json' : '') : files.has('.mcp.json') ? '.mcp.json' : '';
    if (!portable && overlay.mcpServers !== undefined) mcpPath = relativePackagePath(overlay.mcpServers);
    if (mcpPath) {
        const mcp = await jsonFile(mcpPath);
        if (!object(mcp.mcpServers)) fail('package_metadata', 'MCP 清单需要 mcpServers 对象。');
        if (portable && mcp.$schema !== MCP_SCHEMA) issue('unsupported_mcp_schema', 'MCP 清单 Schema 版本不受支持。');
        if (Object.keys(mcp).some(key => !['$schema', 'mcpServers'].includes(key))) issue('unsupported_mcp_manifest', 'MCP 清单包含尚不支持的字段。');
        for (const [serverId, config] of Object.entries(mcp.mcpServers)) {
            if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(serverId) || ['constructor', 'prototype', '__proto__'].includes(serverId) || !object(config)) fail('package_metadata', 'MCP 服务标识或配置无效。');
            const auth = config.extensions?.['com.openai']?.auth;
            const needsCredentials = config.env !== undefined || config.headers !== undefined || config.bearerTokenEnvVar !== undefined || config.bearer_token_env_var !== undefined || (auth !== undefined && auth?.type !== 'none');
            if (needsCredentials) issue('credentials_required', 'MCP 凭据或授权需要单独配置。', serverId);
            if (config.extensions !== undefined) issue('unsupported_mcp_extension', 'MCP 扩展声明尚未接入。', serverId);
            const allowedConfig = ['transport', 'type', 'command', 'args', 'cwd', 'url', 'disabled'];
            const knownConfig = [...allowedConfig, 'env', 'headers', 'bearerTokenEnvVar', 'bearer_token_env_var', 'extensions'];
            if (Object.keys(config).some(key => !knownConfig.includes(key))) issue('unsupported_mcp_config', 'MCP 包含尚不支持的配置字段。', serverId);
            let normalized;
            try { normalized = normalizeManagedMcpConfig(Object.fromEntries(Object.entries(config).filter(([key]) => allowedConfig.includes(key)))); }
            catch { issue('unsupported_mcp_config', 'MCP 地址或启动配置尚不兼容。', serverId); }
            if (normalized?.command) issue('local_runtime_required', '本地 MCP 需通过 org.ailis 入口打包工具，或在 MCP 连接页单独配置。', serverId);
            if (normalized?.url) serverConfigs[serverId] = { ...normalized, disabled: config.disabled === true };
            servers.push({ serverId, transport: normalized?.transport || 'unknown', endpoint: normalized?.url || '', command: normalized?.command ? path.basename(normalized.command) : '', needsCredentials });
        }
    }
    if (!skills.length && !servers.length && !entry) issue('empty_package', '未发现可用的入口、Skill 或 MCP 声明。');
    const name = standalone ? skills[0].name : manifest.name;
    const preview = {
        status: 'preview', installed: false, format, name, version: standalone ? null : manifest.version,
        description: standalone ? skills[0].description : manifest.description || '',
        source: { kind: 'local', location: root },
        pluginId: `${hash(process.platform === 'win32' ? root.toLowerCase() : root).slice(0, 16)}:${name}`,
        contentHash: scan.contentHash, fileCount: files.size, totalBytes: scan.totalBytes,
        compatibility: issues.length ? 'blocked' : 'supported', skills, servers, issues, entry
    };
    if (!includeFiles) return preview;
    const contents = new Map();
    for (const [relative, record] of files) {
        const data = await readChecked(root, path.join(root, relative), LIMITS.fileBytes);
        if (hash(data) !== record.sha256) fail('package_changed', '插件文件发生变化，请重新确认。');
        contents.set(relative, data);
    }
    return { preview, runtime: { entry, config: native?.config || {}, serverConfigs }, files: contents };
}

module.exports = { inspectPluginPackage, validatePluginReadRequest, relativePackagePath, PLUGIN_SCHEMA, MCP_SCHEMA, LIMITS };
