const { validateToolContract } = require('./ailis-tool-contracts.cjs');
const {
    AILIS_RUNTIME_TOOL_DEFINITIONS,
    AILIS_RUNTIME_TOOL_IDS,
    AILIS_TOOL_EXPOSURE,
    createAilisFunctionToolSpec
} = require('./ailis-tool-specs.cjs');
const {
    makeAilisToolError,
    makeAilisToolResult,
    normalizeAilisToolOutput
} = require('./ailis-tool-result.cjs');
const {
    createAilisDirectMcpToolSpec,
    normalizeAilisMcpCallArgs,
    parseAilisDirectMcpToolId
} = require('./ailis-mcp-adapter.cjs');
const {
    buildToolRoutingAdvice,
    rankToolSearchResults
} = require('./ailis-tool-routing.cjs');
// Artifact adapters are intentionally lazy.  The ALE adapter exposes only
// sandbox-bound execution tools, and loading the optional XLSX/PDF runtime
// eagerly makes a Linux/WLS launch pay for native workbook dependencies before
// the first model turn.  The normal desktop path still loads it on demand.
let createDefaultArtifactToolsRuntime;
function getArtifactToolsRuntime(runtime) {
    if (runtime?.artifactToolsRuntime) {
        return runtime.artifactToolsRuntime;
    }
    if (process.env.AILIS_ALE_DISABLE_ARTIFACT_TOOLS === '1') {
        return {
            async execute(args = {}) {
                return {
                    ok: false,
                    status: 'artifact_tools_disabled_for_ale',
                    action: args.action || '',
                    diagnostics: [{ code: 'ale_profile_disabled', severity: 'info' }]
                };
            }
        };
    }
    ({ createDefaultArtifactToolsRuntime } = require('./ailis-artifact-tools-runtime.cjs'));
    return createDefaultArtifactToolsRuntime();
}
const { summarizeForModel } = require('./ailis-runtime-budget.cjs');

const TOOL_EXPOSURE = AILIS_TOOL_EXPOSURE;
const CORE_RUNTIME_TOOL_DEFINITIONS = AILIS_RUNTIME_TOOL_DEFINITIONS;
const CORE_RUNTIME_TOOL_IDS = AILIS_RUNTIME_TOOL_IDS;

function normalizeString(value, fallback = '') {
    if (typeof value !== 'string') {
        return fallback;
    }
    const trimmed = value.trim();
    return trimmed || fallback;
}

function cloneJson(value) {
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return value;
    }
}

const parseDirectMcpToolId = parseAilisDirectMcpToolId;

function makeTextResult({ status = 'completed', text = '', details = {}, structuredContent = null, isError = false } = {}) {
    return makeAilisToolResult({ status, text, details, structuredContent, isError });
}

function makeAgentProtocolResult(value = {}, { silent = false } = {}) {
    const structuredContent = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
    const isError = structuredContent.isError === true || structuredContent.ok === false;
    return makeTextResult({
        status: isError ? normalizeString(structuredContent.status, 'tool_error') : 'completed',
        text: silent ? '' : JSON.stringify(structuredContent),
        details: structuredContent,
        structuredContent,
        isError
    });
}

function compactModelPath(value = '') {
    const text = String(value || '');
    if (!text || text.length <= 140) {
        return text;
    }
    const normalized = text.replace(/\\/g, '/');
    const slashIndex = normalized.lastIndexOf('/');
    const baseName = slashIndex >= 0 ? normalized.slice(slashIndex + 1) : normalized;
    return baseName.length <= 120 ? `.../${baseName}` : `.../${baseName.slice(0, 48)}...${baseName.slice(-48)}`;
}

function compactArtifactModelTextView(value = {}) {
    const view = cloneJson(value || {});
    if (view.artifact) {
        view.artifact = {
            ...view.artifact,
            sourcePath: compactModelPath(view.artifact.sourcePath)
        };
    }
    if (view.observation?.sourcePath) {
        view.observation.sourcePath = compactModelPath(view.observation.sourcePath);
    }
    if (view.plan) {
        view.plan = {
            format: view.plan.format || '',
            kind: view.plan.kind || '',
            adapterId: view.plan.adapterId || '',
            adapterStatus: view.plan.adapterStatus || '',
            route: {
                currentTool: view.plan.route?.currentTool || 'artifact_tools',
                actions: Array.isArray(view.plan.route?.actions) ? view.plan.route.actions.slice(0, 12) : [],
                note: view.plan.route?.note || ''
            },
            diagnostics: Array.isArray(view.plan.diagnostics) ? view.plan.diagnostics.slice(0, 8) : []
        };
    }
    if (Array.isArray(view.observation?.compactRows)) {
        view.observation.compactRows = view.observation.compactRows.map((row) => ({
            rowNumber: row.rowNumber,
            cells: Array.isArray(row.cells) ? row.cells.join(' | ') : row.cells
        }));
        view.observation.cellSeparator = ' | ';
    }
    if (Array.isArray(view.observation?.matrixRows) && view.observation.matrixRows.length) {
        const matrixRowCount = view.observation.matrixRows.length;
        const hasFormulas = view.observation.matrixRows.some((row) => Array.isArray(row.formulas) && row.formulas.some(Boolean));
        const hasErrors = view.observation.matrixRows.some((row) => Array.isArray(row.errors) && row.errors.some(Boolean));
        delete view.observation.matrixRows;
        view.observation.matrixRowsAvailable = {
            status: 'available_in_structuredContent_details_and_artifact_tools_materialize',
            rowCount: matrixRowCount,
            hasFormulas,
            hasErrors,
            rowSchema: 'rows[].{rowNumber, values[], fills[], formulas?, errors?}; ref = columns[index] + rowNumber'
        };
        view.observation.matrixRowsOmittedForModelText = 'raw matrixRows object omitted from visible text to keep the model workspace readable; compactRows remains the complete visible grid when truncated=false.';
    }
    return view;
}

function buildContinuationRange(observation = {}, rows = []) {
    const sheetName = normalizeString(observation.sheetName);
    const columns = Array.isArray(observation.columns) ? observation.columns.filter(Boolean) : [];
    if (!sheetName || columns.length === 0 || rows.length < 2) {
        return '';
    }
    const first = rows[0]?.rowNumber;
    const last = rows[rows.length - 1]?.rowNumber;
    if (!first || !last || last < first) {
        return '';
    }
    return `${sheetName}!${columns[0]}${first}:${columns[columns.length - 1]}${last}`;
}

function compactRowsHeadTail(rows = [], visibleLimit = 12) {
    if (!Array.isArray(rows) || rows.length <= visibleLimit) {
        return {
            rows,
            omittedCount: 0,
            omittedRows: [],
            omittedRange: ''
        };
    }
    const tailCount = Math.min(4, Math.max(1, Math.floor(visibleLimit / 3)));
    const headCount = Math.max(1, visibleLimit - tailCount);
    const head = rows.slice(0, headCount);
    const tail = rows.slice(-tailCount);
    const omittedRows = rows.slice(headCount, rows.length - tailCount);
    return {
        rows: [...head, ...tail],
        omittedCount: omittedRows.length,
        omittedRows,
        omittedRange: omittedRows.length
            ? `${omittedRows[0]?.rowNumber || ''}:${omittedRows[omittedRows.length - 1]?.rowNumber || ''}`
            : ''
    };
}

function addArtifactOmittedRangeMetadata(view = {}, omittedRows = []) {
    const observation = view.observation || {};
    const range = buildContinuationRange(observation, omittedRows);
    view.observation.omittedRange = range;
    return view;
}

function stringifyArtifactModelResult(result = {}) {
    const fallback = {
        ok: result?.ok === true,
        status: result?.status || (result?.ok === false ? 'failed' : 'completed'),
        action: result?.action || '',
        diagnostics: result?.diagnostics || []
    };
    let view = compactArtifactModelTextView(result?.modelView || result?.observation || fallback);
    const visibleTextLimit = 5600;
    let text = JSON.stringify(view, null, 2);
    if (text.length <= visibleTextLimit) {
        return text;
    }
    if (view.plan || view.protocol) {
        view = { ...view, protocol: undefined, plan: undefined };
        if (view.observation?.sourcePath) {
            delete view.observation.sourcePath;
        }
        text = JSON.stringify(view, null, 2);
        if (text.length <= visibleTextLimit) {
            return text;
        }
        const compactText = JSON.stringify(view);
        if (compactText.length <= 5900) {
            return compactText;
        }
    }
    const rows = view.observation?.compactRows;
    if (text.length > visibleTextLimit && Array.isArray(rows) && rows.length > 12) {
        const compacted = compactRowsHeadTail(rows, 12);
        view.observation.compactRows = compacted.rows;
        view.observation.omittedCompactRowCount = compacted.omittedCount;
        view.observation.omittedCompactRowRange = compacted.omittedRange;
        view.observation.visibleRowStrategy = 'head_tail';
        view.observation.compactRowsTruncatedForModelText = true;
        view.observation.truncatedForModelText = true;
        addArtifactOmittedRangeMetadata(view, compacted.omittedRows);
        text = JSON.stringify(view, null, 2);
    }
    if (text.length > visibleTextLimit) {
        text = JSON.stringify(view);
    }
    return text;
}

function normalizeToolOutput(result = {}, { toolId = '' } = {}) {
    return normalizeAilisToolOutput(result, { toolId });
}

function createToolSpec(definition = {}) {
    return createAilisFunctionToolSpec(definition);
}

function shouldIncludeDirectToolInSearch(entry, query, includeDirect) {
    return includeDirect === true || entry.exposure !== TOOL_EXPOSURE.DIRECT;
}

class AILISRuntimeTool {
    constructor({ definition, handle }) {
        this.definition = Object.freeze({ ...definition });
        this.id = this.definition.id;
        this.exposure = this.definition.exposure || TOOL_EXPOSURE.DIRECT;
        this.handle = handle;
    }

    spec() {
        return createToolSpec(this.definition);
    }

    searchInfo() {
        return {
            id: this.id,
            exposure: this.exposure,
            text: [
                this.definition.id,
                this.definition.label,
                this.definition.description,
                this.definition.sectionId
            ].filter(Boolean).join(' ')
        };
    }

    validate(args = {}) {
        return validateToolContract(this.id, args);
    }

    async dispatch(args = {}, context = {}) {
        const validation = this.validate(args);
        if (!validation.ok) {
            return makeAilisToolError({
                status: validation.status || 'invalid_tool_args',
                errorCode: validation.status || 'invalid_tool_args',
                message: `tool arguments failed contract validation: ${(validation.errors || []).join('; ')}`,
                details: {
                    tool: this.id,
                    errors: validation.errors || [],
                    contract: validation.contract || null
                }
            });
        }
        return normalizeToolOutput(await this.handle(validation.args || args, context), { toolId: this.id });
    }
}

class AILISToolRuntimeRegistry {
    constructor({ runtime }) {
        this.runtime = runtime;
        this.tools = new Map();
    }

    register(tool) {
        if (!tool?.id) {
            throw new Error('tool runtime requires id');
        }
        if (this.tools.has(tool.id)) {
            throw new Error(`duplicate tool runtime: ${tool.id}`);
        }
        this.tools.set(tool.id, tool);
        return tool;
    }

    has(toolId) {
        return this.tools.has(toolId) || Boolean(parseDirectMcpToolId(toolId));
    }

    toolIds() {
        return [...this.tools.keys()];
    }

    definition(toolId) {
        const tool = this.tools.get(toolId);
        return tool ? { ...tool.definition, spec: tool.spec() } : null;
    }

    listDefinitions() {
        return [...this.tools.values()].map((tool) => ({
            ...tool.definition,
            spec: tool.spec()
        }));
    }

    modelVisibleSpecs({ includeDeferred = false } = {}) {
        return [...this.tools.values()]
            .filter((tool) => includeDeferred || tool.exposure === TOOL_EXPOSURE.DIRECT)
            .map((tool) => tool.spec());
    }

    search(query = '', limit = 8, { includeHidden = false } = {}) {
        const terms = normalizeString(query).toLowerCase().split(/\s+/).filter(Boolean);
        const entries = [...this.tools.values()]
            .filter((tool) => includeHidden || tool.exposure !== TOOL_EXPOSURE.HIDDEN)
            .map((tool) => ({
                ...tool.searchInfo(),
                spec: tool.spec()
            }));
        const scored = entries.map((entry) => {
            const text = normalizeString(entry.text).toLowerCase();
            const score = terms.length
                ? terms.reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0)
                : 1;
            return { entry, score };
        });
        return scored
            .filter(({ score }) => score > 0)
            .sort((left, right) => right.score - left.score || left.entry.id.localeCompare(right.entry.id))
            .slice(0, Math.max(1, Math.min(Number(limit || 8), 50)))
            .map(({ entry }) => entry);
    }

    async dispatch(toolId, args = {}, context = {}) {
        const directMcp = parseDirectMcpToolId(toolId);
        if (directMcp) {
            return await this.dispatchDirectMcpTool(directMcp, args, context);
        }
        const tool = this.tools.get(toolId);
        if (!tool) {
            return makeTextResult({
                status: 'not_materialized',
                isError: true,
                details: {
                    tool: toolId
                }
            });
        }
        const result = await tool.dispatch(args, context);
        return this.runtime.boundToolOutput
            ? await this.runtime.boundToolOutput(result, { toolId, callId: context.callId })
            : result;
    }

    async dispatchDirectMcpTool(directMcp, args = {}, context = {}) {
        const { toolArgs, meta } = normalizeAilisMcpCallArgs(args, { tool: directMcp.tool });
        const output = await this.runtime.executeMcpBridge(
            {
                action: 'call_tool',
                server: directMcp.server,
                tool: directMcp.tool,
                args: toolArgs,
                ...(meta !== undefined ? { meta } : {})
            },
            context
        );
        const bounded = this.runtime.boundToolOutput
            ? await this.runtime.boundToolOutput(output, { toolId: directMcp.id, callId: context.callId })
            : output;
        return normalizeToolOutput(bounded, { toolId: directMcp.id });
    }
}

async function executeToolSearch(registry, args = {}) {
    const query = normalizeString(args.query || args.q);
    const limit = Math.max(1, Math.min(Number(args.limit ?? 8), 50));
    const includeMcp = args.includeMcp !== false;
    const includeDirect = args.includeDirect === true;
    const local = registry.search(query, limit)
        .filter((entry) => shouldIncludeDirectToolInSearch(entry, query, includeDirect))
        .map((entry) => ({
            id: entry.id,
            type: 'runtime_tool',
            exposure: entry.exposure,
            spec: entry.spec
        }));
    let mcp = [];
    if (includeMcp && registry.runtime?.mcpManager?.searchToolSpecs) {
        try {
            mcp = (await registry.runtime.mcpManager.searchToolSpecs({
                query,
                limit,
                timeoutMs: args.timeoutMs
            }))
                .map((spec) => createAilisDirectMcpToolSpec({
                    id: spec.id,
                    server: spec.server,
                    tool: spec.tool || spec.name,
                    name: spec.name,
                    title: spec.title,
                    description: spec.description || spec.title || '',
                    inputSchema: spec.inputSchema || spec.input_schema || spec.parameters || {},
                    schemaProperties: spec.schemaProperties || spec.schema_properties,
                    callPattern: spec.callPattern || spec.call_pattern
                }))
                .filter((spec) => spec.callable !== false && spec.modelFacing !== false);
        } catch (error) {
            mcp = [{
                type: 'mcp_tool_search_error',
                error: error?.message || String(error)
            }];
        }
    }
    const tools = rankToolSearchResults([...local, ...mcp], query, limit);
    const publicTools = tools.map((entry) => {
        const spec = entry.spec && typeof entry.spec === 'object' ? entry.spec : {};
        const schema = entry.input_schema || entry.inputSchema || entry.parameters || spec.parameters || {};
        const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
        const compactProperties = Object.fromEntries(Object.entries(properties).slice(0, 16).map(([name, property]) => [
            name,
            {
                ...(property?.type ? { type: property.type } : {}),
                ...(Array.isArray(property?.enum) ? { enum: property.enum.slice(0, 16) } : {}),
                ...(property?.description ? { description: summarizeForModel(property.description, 240) } : {})
            }
        ]));
        const id = normalizeString(entry.id || entry.name || spec.name);
        const searchError = normalizeString(entry.type).endsWith('_search_error');
        const callable = Boolean(id) &&
            !searchError &&
            entry.callable !== false &&
            spec.callable !== false;
        const availability = normalizeString(
            entry.availability ||
            entry.health ||
            entry.status ||
            spec.availability ||
            spec.health ||
            spec.status,
            callable ? 'available' : 'unavailable'
        );
        return {
            id,
            name: normalizeString(entry.name || spec.name || id),
            description: summarizeForModel(entry.description || spec.description || entry.summary || entry.title || id, 420),
            input_schema: {
                type: 'object',
                properties: compactProperties,
                required: (Array.isArray(schema.required) ? schema.required : []).filter((name) => name in compactProperties),
                additionalProperties: schema.additionalProperties === true
            },
            strict: entry.strict === true || spec.strict === true || schema.additionalProperties === false,
            callable,
            availability,
            spec_ref: `tool_registry:${id}`
        };
    });
    const recommendedTool = publicTools.find((entry) => entry.callable) || null;
    const routingAdvice = recommendedTool ? buildToolRoutingAdvice(query, tools) : '';
    const discovery = {
        status: 'completed',
        query,
        routing_advice: routingAdvice,
        recommended_tool: recommendedTool
            ? {
                  id: recommendedTool.id,
                  name: recommendedTool.name,
                  callable: true,
                  availability: recommendedTool.availability
              }
            : null,
        tools: publicTools
    };
    const result = makeTextResult({
        status: 'completed',
        text: JSON.stringify(discovery, null, 2),
        details: {
            ...discovery
        }
    });
    Object.defineProperty(result, '__ailisRawToolSearchTools', {
        value: tools,
        enumerable: false,
        configurable: true
    });
    return result;
}

function createAILISToolRuntimeRegistry(runtime) {
    const registry = new AILISToolRuntimeRegistry({ runtime });
    const definitionById = Object.fromEntries(CORE_RUNTIME_TOOL_DEFINITIONS.map((definition) => [definition.id, definition]));
    const artifactToolsRuntime = getArtifactToolsRuntime(runtime);
    runtime.artifactToolsRuntime = artifactToolsRuntime;
    registry.register(new AILISRuntimeTool({
        definition: definitionById.request_user_input,
        handle: async () => { throw new Error('request_user_input requires an interactive desktop conversation'); }
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.update_plan,
        handle: async (args, context) => runtime.updatePlan({
            runId: context.runId || args.runId,
            sessionId: context.sessionId || context.sessionKey || args.sessionId || 'main',
            plan: args.plan || args.items || args.steps || args.todos || [],
            explanation: args.explanation || args.summary || ''
        })
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.tool_search,
        handle: async (args) => executeToolSearch(registry, args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.artifact_tools,
        handle: async (args) => {
            const result = await artifactToolsRuntime.execute(args);
            const modelResult = result?.modelView || result?.observation || {
                ok: result?.ok === true,
                status: result?.status || (result?.ok === false ? 'failed' : 'completed'),
                action: result?.action || args.action || '',
                diagnostics: result?.diagnostics || []
            };
            return makeTextResult({
                status: result.status || (result.ok === false ? 'failed' : 'completed'),
                text: stringifyArtifactModelResult({ ...result, modelView: modelResult }),
                details: result,
                structuredContent: result,
                isError: result.ok === false
            });
        }
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.artifact_query,
        handle: async (args) => runtime.queryContextArtifact(args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.artifact_compute,
        handle: async (args) => runtime.computeContextArtifact(args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.output_read,
        handle: async (args) => runtime.readExecOutput(args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.output_tail,
        handle: async (args) => runtime.tailExecOutput(args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.output_search,
        handle: async (args) => runtime.searchExecOutput(args)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.request_permissions,
        handle: async (args, context) => runtime.requestPermissions(args, context)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.spawn_agent,
        handle: async (args, context) => makeAgentProtocolResult(
            await runtime.agent_control.spawn_agent_with_metadata(args, context)
        )
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.followup_task,
        handle: async (args, context) => makeAgentProtocolResult(
            await runtime.agent_control.followup_task(args, context),
            { silent: true }
        )
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.wait_agent,
        handle: async (args, context) => makeAgentProtocolResult(
            await runtime.agent_control.wait_agent(args, context)
        )
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.list_agents,
        handle: async (args, context) => makeAgentProtocolResult(
            runtime.agent_control.list_agents(args, context)
        )
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.close_agent,
        handle: async (args, context) => makeAgentProtocolResult(
            await runtime.agent_control.close_agent(args, context)
        )
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.mcp_bridge,
        handle: async (args, context) => runtime.executeMcpBridge(args, context)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.tool_doctor,
        handle: async (args, context) => runtime.toolDoctor.execute(args, context)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.capability_manager,
        handle: async (args, context) => runtime.capabilityManager.execute(args, context)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.self_debugger,
        handle: async (args, context) => runtime.selfDebugger.execute(args, context)
    }));
    registry.register(new AILISRuntimeTool({
        definition: definitionById.self_evolution,
        handle: async (args, context) => runtime.executeSelfEvolution(args, context)
    }));
    return registry;
}

module.exports = {
    TOOL_EXPOSURE,
    CORE_RUNTIME_TOOL_DEFINITIONS,
    CORE_RUNTIME_TOOL_IDS,
    AILISRuntimeTool,
    AILISToolRuntimeRegistry,
    createAILISToolRuntimeRegistry,
    parseDirectMcpToolId,
    normalizeToolOutput
};
