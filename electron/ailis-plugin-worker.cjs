const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Console } = require('node:console');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { AjvJsonSchemaValidator } = require('@modelcontextprotocol/sdk/validation/ajv');
const { inspectPluginPackage } = require('./ailis-plugin-package.cjs');

// stdout belongs exclusively to MCP. Ordinary plugin logs go to stderr.
global.console = new Console({ stdout: process.stderr, stderr: process.stderr });
let dispose = async () => {};

async function main() {
    const [directory, approvedHash] = process.argv.slice(2);
    const { preview, runtime, files } = await inspectPluginPackage(directory, { includeFiles: true });
    if (preview.compatibility !== 'supported' || preview.contentHash !== approvedHash) throw new Error('Plugin integrity check failed');
    const { Context, Service } = await import('@deepseek-ai/cordis');
    const ctx = new Context();
    dispose = () => ctx.fiber.dispose();
    const tools = new Map();
    const validator = new AjvJsonSchemaValidator();
    const server = new Server({ name: preview.name, version: preview.version || '0.0.0' }, { capabilities: { tools: { listChanged: true } } });
    const changed = () => { void server.sendToolListChanged().catch(() => {}); };
    class ToolsService extends Service {
        constructor(context) { super(context, 'tools'); }
        register(definition) {
            const { name, description, parameters, execute, output } = definition || {};
            if (typeof name !== 'string' || name.length > 26 || !/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(name) || tools.has(name) || tools.size >= 128
                || typeof description !== 'string' || !description.trim() || description.length > 4096
                || parameters?.type !== 'object' || typeof execute !== 'function') throw new Error('Invalid or duplicate plugin tool');
            if (output && (typeof output.render !== 'function' || !output.schema)) throw new Error('Invalid tool output contract');
            const inputValidator = validator.getValidator(parameters);
            const outputValidator = output ? validator.getValidator(output.schema) : null;
            const spec = { name, description, inputSchema: parameters, ...(output ? { outputSchema: output.schema } : {}) };
            return this.ctx.effect(() => {
                tools.set(name, { spec, execute, inputValidator, outputValidator, output });
                changed();
                return () => { tools.delete(name); changed(); };
            }, `tools.register(${name})`);
        }
    }
    await ctx.plugin(ToolsService);
    await ctx.plugin({
        name: 'packaged-skills', inject: ['tools'], apply(context) {
            for (const [index, skill] of preview.skills.entries()) {
                context.tools.register({
                    name: `read_skill_${index + 1}`,
                    description: `Read the ${skill.name} skill instructions. ${skill.description}${skill.allowImplicitInvocation ? '' : ' Use only when the user explicitly asks for this skill.'}`,
                    parameters: { type: 'object', properties: {}, additionalProperties: false },
                    execute: async () => ({ name: skill.name, instructions: files.get(skill.path).toString('utf8') })
                });
            }
        }
    });
    if (runtime.entry) {
        const loaded = await import(pathToFileURL(path.join(directory, runtime.entry)).href);
        const plugin = loaded.default || loaded;
        if (typeof plugin.apply !== 'function') throw new Error('Plugin must export apply(ctx, config)');
        const fiber = await ctx.plugin(plugin, runtime.config);
        // Cordis exports FiberState as a const enum: ACTIVE = 2.
        if (fiber.state !== 2) throw new Error(`Plugin dependencies unavailable: ${fiber.state}`);
    }
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...tools.values()].map(tool => tool.spec) }));
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
        const tool = tools.get(request.params.name);
        if (!tool) throw new Error('Plugin tool is not registered');
        const input = tool.inputValidator(request.params.arguments || {});
        if (!input.valid) return { isError: true, content: [{ type: 'text', text: `Invalid arguments: ${input.errorMessage}` }] };
        try {
            const result = await tool.execute(input.data, { signal: extra.signal, requestId: extra.requestId });
            if (tool.outputValidator && !tool.outputValidator(result).valid) throw new Error('Plugin returned an invalid output schema');
            const text = tool.output ? tool.output.render(result) : typeof result === 'string' ? result : JSON.stringify(result ?? null);
            if (typeof text !== 'string' || Buffer.byteLength(text) > 512 * 1024) throw new Error('Plugin output must be text no larger than 512 KiB');
            return { content: [{ type: 'text', text }], ...(tool.output && result && typeof result === 'object' && !Array.isArray(result) ? { structuredContent: result } : {}) };
        } catch (error) {
            return { isError: true, content: [{ type: 'text', text: String(error.message || 'Plugin execution failed').slice(0, 4096) }] };
        }
    });
    let stopping = false;
    async function stop() {
        if (stopping) return;
        stopping = true;
        const timer = setTimeout(() => process.exit(1), 1500);
        try { await ctx.fiber.dispose(); await server.close(); }
        finally { clearTimeout(timer); process.exit(0); }
    }
    process.stdin.on('end', stop);
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    await server.connect(new StdioServerTransport());
}

main().catch(async error => {
    console.error(error);
    const timer = setTimeout(() => process.exit(1), 1500);
    try { await dispose(); }
    finally { clearTimeout(timer); process.exit(1); }
});
