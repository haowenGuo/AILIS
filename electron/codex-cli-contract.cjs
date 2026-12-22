'use strict';

// Wire declarations from OpenAI Codex CLI 0.178.0-alpha.5 (Apache-2.0).
// Captured from a clean CLI request, without instructions, credentials or user data.
// The snapshot is data, never a source of permission or a dispatch registry.
const snapshot = require('./codex-cli-tools-0.178.0-alpha.5.json');
const { createHash } = require('node:crypto');
const { createExecToolSpec, createExecWaitToolSpec, getCodeModeProfile,
    normalizeCodeModeIdentifier, renderCodeModeToolDefinition } = require('./codex-code-mode-protocol.cjs');

// The runner only offers CLI specs to codex-model-bridge. Preserve explicit
// alternate contracts (including the legacy opt-out) for controlled comparisons.
const compact = () => (process.env.AILIS_CODEX_TOOL_CONTRACT ?? 'codex-v3') === 'codex-v3';
const enabled = () => compact() || process.env.AILIS_CODEX_TOOL_CONTRACT === 'codex-v2';
const builtins = ['apply_patch', 'exec_command', 'write_stdin', 'view_image'];
const resources = ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'];
const nestedNames = new Set([...builtins, ...resources, 'clock__curr_time']);
const controlTools = new Set(['sleep', 'send_message_to_user_async', 'request_user_input_async',
    'list_agent_models', 'interrupt_agent', 'send_message']);

function makeNested(name) {
    const read = name === 'read_mcp_resource';
    const properties = name === 'clock__curr_time' ? {} : {
        server: { type: 'string' }, [read ? 'uri' : 'cursor']: { type: 'string' }
    };
    return { name, x_ailis_dispatch_tool: name, type: 'function', description: name, parameters: {
        type: 'object', properties, additionalProperties: false, ...(read ? { required: ['server','uri'] } : {})
    } };
}

function cliSpecs(gateway, nested, direct, suppressed, discovered = new Set()) {
    const allowed = id => !suppressed.has(id) && (!gateway.toolAllowlist || gateway.toolAllowlist.has(id));
    const runtime = gateway.runtime;
    const has = id => allowed(id) && runtime?.toolRuntimeRegistry?.has(id);
    const active = gateway.agentRunner?.findActiveRun && runtime?.agent_control?.input_queue?.subscribe_mailbox;
    if (!enabled() || !active || !allowed('exec') || !allowed('exec_wait') ||
        !builtins.every(id => allowed(id) && nested.some(t => t.name === id && (!t.x_ailis_dispatch_tool || t.x_ailis_dispatch_tool === id))) ||
        !has('mcp_bridge') || !runtime.mcpManager?.listResources || !runtime.mcpManager?.readResource ||
        nested.some(t => resources.includes(t.name) || t.name === 'clock__curr_time')) return null;
    const supported = new Set(['sleep']);
    const ui = gateway.taskInteraction;
    if (direct.some(t => t.name === 'request_user_input') && allowed('request_user_input') &&
        ui?.requestUserInput && ui.record) {
        supported.add('request_user_input_async');
        supported.add('send_message_to_user_async');
    }
    if (runtime.agent_control?.execute_agent) {
        for (const id of ['spawn_agent','followup_task','wait_agent','list_agents']) {
            if (has(id)) supported.add(id);
        }
        if (has('spawn_agent')) supported.add('list_agent_models');
        if (has('close_agent')) supported.add('interrupt_agent');
        if (has('followup_task')) supported.add('send_message');
    }
    const specs = snapshot.flatMap(ns => ns.tools).filter(t => supported.has(t.name) && allowed(t.name));
    if (!specs.some(t => t.name === 'sleep')) return null;
    const hasAsync = specs.some(t => t.name === 'request_user_input_async');
    const profile = [...nested, ...resources.map(makeNested), makeNested('clock__curr_time')];
    const tagged = compact() ? profile.map(t => nestedNames.has(t.name) ? t : {
        ...t, x_ailis_cli_reference: true, x_ailis_cli_discovered: discovered.has(t.name),
        ...(t.type === 'namespace' ? { tools: t.tools.map(child => ({ ...child, x_ailis_cli_reference: true,
            x_ailis_cli_discovered: discovered.has(t.name) })) } : {})
    }) : profile;
    return [
        createExecToolSpec(tagged),
        createExecWaitToolSpec(), ...structuredClone(specs),
        ...direct.filter(t => !hasAsync || t.name !== 'request_user_input')
    ];
}

function block(tools) {
    const id = 'at_' + createHash('sha256').update(JSON.stringify(tools)).digest('hex').slice(0, 36);
    return { type: 'additional_tools', role: 'developer', id, tools };
}

// Only memoize text already projected for this conversation. No callable schemas
// or dispatch decisions live here. An empty observation must also stay empty.
const discoveryHistory = new Map();
function clearDiscoveryHistory(key) {
    for (const [scope, record] of discoveryHistory) {
        if (!key || record.key === key) discoveryHistory.delete(scope);
    }
}

// Rebuild live capabilities from the current turn's profile, not the transcript.
function projectCli(request, specs, original = [], sessionScoped = false) {
    if (!enabled()) return null;
    const exec = specs?.find(t => t.name === 'exec' && t.type === 'custom');
    if (!exec || !specs.some(t => t.name === 'exec_wait') || !specs.some(t => t.name === 'sleep')) return null;
    const local = getCodeModeProfile(exec.x_ailis_code_mode_profile);
    if (![...nestedNames].every(name => local.some(t => t.name === name && t.x_ailis_dispatch_tool === name))) return null;
    const { tools, input, ...body } = request;
    const byName = new Map(tools.map(t => [t.name, t]));
    if (byName.size !== tools.length || byName.has('wait') || input.some(t => t.type === 'additional_tools') ||
        (body.tool_choice && typeof body.tool_choice === 'object')) {
        throw new Error('Ambiguous codex-v2 declarations or named tool choice');
    }
    const core = structuredClone(snapshot).map(ns => ({ ...ns, tools: ns.tools.filter(t => {
        const id = t.name === 'wait' ? 'exec_wait' : t.name;
        if (byName.get(id)?.type !== t.type) return false;
        byName.delete(id);
        return true;
    }) })).filter(ns => ns.tools.length);
    const history = input.map(t => t.type === 'function_call' && t.name === 'exec_wait' && t.namespace == null
        ? { ...t, name: 'wait', namespace: 'functions' } : t);
    const extensions = local.filter(t => !nestedNames.has(t.name));
    const extras = [];
    if (byName.size) extras.push(block([...byName.values()]));
    if (compact() && extensions.every(t => t.x_ailis_cli_reference)) {
        const note = text => ({ type: 'message', role: 'developer', content: [{ type: 'input_text', text }] });
        const name = t => normalizeCodeModeIdentifier(t.name);
        // Keep the full definition available through the current cell's ALL_TOOLS.
        // Never re-register a tool or its schema from a past provider message.
        const fixed = extensions.filter(t => !t.x_ailis_cli_discovered);
        const compactSignature = t => {
            const properties = t.parameters?.properties || {};
            const required = new Set(t.parameters?.required || []);
            const keys = Object.keys(properties).map(k => k + (required.has(k) ? '' : '?'));
            return name(t) + '({' + keys.join(', ') + '})';
        };
        extras.push(note('Additional AILIS tools in functions.exec: ' + fixed.map(compactSignature).join('; ') +
            '. Full signatures and currently available tools, including tools added by tool_search: text(ALL_TOOLS.find(t => t.name === "TOOL_NAME")?.description).'));
        const current = new Map(extensions.filter(t => t.x_ailis_cli_discovered).map(t => [t.name,t]));
        const observations = new Map((Array.isArray(original) ? original : [])
            .filter(t => t.type === 'tool_search_output' && t.call_id && Array.isArray(t.tools))
            .map(t => [t.call_id, t]));
        const { session_id, thread_id } = body.client_metadata || {};
        const key = body.prompt_cache_key;
        const scope = sessionScoped && session_id && key
            ? JSON.stringify([key, session_id, thread_id]) : null;
        const previous = scope && discoveryHistory.get(scope)?.notes;
        const notes = new Map();
        const projected = [];
        for (const item of history) {
            projected.push(item);
            if (item.type !== 'tool_search_output') continue;
            const observation = observations.get(item.call_id);
            if (!observation) continue;
            const id = createHash('sha256').update(JSON.stringify(observation)).digest('hex');
            let added = previous?.get(id);
            if (!added) {
                added = new Map();
                for (const entry of observation.tools) {
                    const tool = current.get(entry?.name || entry?.id);
                    if (tool) added.set(tool.name, compactSignature(tool));
                }
            }
            notes.set(id, added);
            for (const name of added.keys()) current.delete(name);
            if (added.size) projected.push(note('Discovered in functions.exec: ' + [...added.values()].join('; ')));
        }
        if (scope) {
            // Drop observations removed by compaction. Bound inactive sessions.
            discoveryHistory.delete(scope);
            if (notes.size) discoveryHistory.set(scope, { key, notes });
            while (discoveryHistory.size > 256) discoveryHistory.delete(discoveryHistory.keys().next().value);
        }
        // Environment, permissions and user messages retain their relative order.
        const pos = projected[0]?.role === 'developer' ? 1 : 0;
        projected.splice(pos, 0, ...extras);
        return { ...body, input: [block(core), ...projected], parallel_tool_calls: false,
            text: { verbosity: 'low', ...body.text } };
    }
    if (extensions.length) extras.push({ type: 'message', role: 'developer',
        content: [{ type: 'input_text', text: 'Additional AILIS tools in functions.exec:\n\n' +
            extensions.map(renderCodeModeToolDefinition).join('\n\n') }] });
    // Only stable developer input can precede the AILIS extension block.
    let pos = 0;
    while (history[pos]?.role === 'developer' && history[pos]?.type === 'message') pos++;
    history.splice(pos, 0, ...extras);
    return { ...body, input: [block(core), ...history], parallel_tool_calls: false };
}

module.exports = { enabled, cliSpecs, projectCli, clearDiscoveryHistory, controlTools, resources };
