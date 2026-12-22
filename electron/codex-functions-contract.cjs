'use strict';

const { createHash } = require('node:crypto');

// A wire view only. Do not register aliases in the gateway or grant new tools.
// Declarations and call IDs are scoped to this request, not process/session globals.
function supportsFunctions(settings, request) {
    return (settings.codexToolContract ?? process.env.AILIS_CODEX_TOOL_CONTRACT) === 'functions-v1'
        && request.tools.some(t => t.name === 'exec' && t.type === 'custom')
        && request.tools.some(t => t.name === 'exec_wait' && t.type === 'function');
}

function projectFunctions(request) {
    const { tools, input, ...body } = request;
    const exec = tools.find(t => t.name === 'exec');
    const wait = tools.find(t => t.name === 'exec_wait');
    if (new Set(tools.map(t => t.name)).size !== tools.length ||
        tools.some(t => ['wait', 'functions'].includes(t.name)) ||
        input.some(item => item.type === 'additional_tools')) {
        throw new Error('Ambiguous functions-v1 declarations');
    }
    if (typeof body.tool_choice === 'object' && ['exec', 'exec_wait'].includes(body.tool_choice.name)) {
        throw new Error('Named core tool choice is not supported by functions-v1');
    }
    const fields = wait.parameters.properties;
    const param = (key, type) => ({ type, description: fields[key].description });
    const core = {
        type: 'namespace',
        name: 'functions',
        description: 'Run JavaScript and wait for yielded cells.',
        tools: [
            { ...exec, description: exec.description.replaceAll('`exec_wait`', '`wait`') },
            {
                type: 'function', name: 'wait', strict: false,
                description: wait.description.replaceAll('`exec_wait`', '`wait`'),
                parameters: {
                    type: 'object',
                    properties: {
                        cell_id: param('cell_id', 'string'),
                        max_tokens: param('max_tokens', 'number'),
                        terminate: param('terminate', 'boolean'),
                        yield_time_ms: param('yield_time_ms', 'number')
                    },
                    required: ['cell_id'], additionalProperties: false
                }
            }
        ]
    };
    const declarations = [core, ...tools.filter(t => t !== exec && t !== wait)];
    const id = 'at_' + createHash('sha256').update(JSON.stringify(declarations)).digest('hex').slice(0, 36);
    const head = { type: 'additional_tools', role: 'developer', id, tools: declarations };
    // Canonical provider items already have wire names. Locally reconstructed
    // histories may instead contain exec_wait. Never rewrite arguments or IDs.
    const history = input.map(item => (
        item.type === 'function_call' && item.name === 'exec_wait' && item.namespace == null
            ? { ...item, name: 'wait' } : item
    ));
    return { ...body, input: [head, ...history], parallel_tool_calls: false };
}

function validateWait(raw) {
    const args = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!args || typeof args.cell_id !== 'string' || !args.cell_id.trim() ||
        Object.keys(args).some(k => !['cell_id', 'max_tokens', 'yield_time_ms', 'terminate'].includes(k)) ||
        ('max_tokens' in args && !Number.isFinite(args.max_tokens)) ||
        ('yield_time_ms' in args && !Number.isFinite(args.yield_time_ms)) ||
        ('terminate' in args && typeof args.terminate !== 'boolean')) {
        throw new Error('Invalid functions.wait arguments');
    }
}

// Provider history stays on the wire contract. Only the dispatch view is local.
function localToolCalls(request, items) {
    const calls = items.filter(it => it.type === 'custom_tool_call' || it.type === 'function_call');
    if (request.tools || request.input[0]?.type !== 'additional_tools') return calls;
    const cli = request.input[0].tools.some(t => t.type === 'namespace' && t.name === 'clock');
    const blocks = cli ? request.input.filter(t => t.type === 'additional_tools') : [request.input[0]];
    const entries = blocks.flatMap(t => t.tools).flatMap(t => t.type === 'namespace'
        ? t.tools.map(n => ({ namespace: t.name, name: n.name, type: n.type }))
        : [{ name: t.name, type: t.type }]);
    const seen = new Set(request.input.map(t => t.call_id).filter(Boolean));
    if (calls.length > 1 || (calls.length && request.tool_choice === 'none')) {
        throw new Error('Unexpected functions-v1 call count');
    }
    return calls.map(call => {
        const id = call.call_id;
        if (typeof id !== 'string' || !id.trim() || id !== id.trim() || seen.has(id)) {
            throw new Error('Missing or reused functions-v1 call ID');
        }
        seen.add(id);
        const type = call.type === 'custom_tool_call' ? 'custom' : 'function';
        const matches = entries.filter(t => t.name === call.name && t.type === type &&
            (call.namespace == null || t.namespace === call.namespace));
        if (matches.length !== 1) throw new Error('Unknown or ambiguous functions-v1 call');
        const target = matches[0];
        if (target.namespace == null) return call;
        if (target.namespace === 'functions' && call.name === 'exec' &&
            type === 'custom' && typeof call.input === 'string' && call.input.trim()) return call;
        if (target.namespace === 'functions' && call.name === 'wait' && type === 'function') {
            validateWait(call.arguments);
            return { ...call, name: 'exec_wait' };
        }
        const ns = cli && require('./codex-cli-tools-0.178.0-alpha.5.json').find(n => n.name === target.namespace);
        if (type === 'function' && ns && ns.tools.some(t => t.name === call.name && t.type === type)) return call;
        throw new Error('Unsupported functions-v1 call');
    });
}

module.exports = { supportsFunctions, projectFunctions, localToolCalls };
