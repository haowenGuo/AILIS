'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const { validateAgainstSchema } = require('./ailis-tool-contracts.cjs');
const { enabled, resources, controlTools } = require('./codex-cli-contract.cjs');
const definitions = require('./codex-cli-tools-0.178.0-alpha.5.json').flatMap(ns => ns.tools);
const dispatch = new AsyncLocalStorage();

// A plain HTTP context cannot attest that a call came from a validated model step.
function withControlStep(gateway, runId, tool, perform) {
    if (!enabled() || (!controlTools.has(tool) && !['wait_agent','spawn_agent','followup_task'].includes(tool))) return perform();
    return dispatch.run({ gateway, runId, tool }, perform);
}

function ownsStep(gateway, context, tool) {
    const owner = dispatch.getStore();
    return enabled() && owner?.gateway === gateway && owner.runId === context.runId && owner.tool === tool;
}

function result(data) {
    return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, details: data };
}

function clockTime() {
    return { current_time: new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC' };
}

async function resourceCall(gateway, tool, args, context) {
    if (!resources.includes(tool) || !context.codeModeNested) throw new Error('Invalid resource call');
    const { server, cursor, uri } = args;
    if (server != null && (typeof server !== 'string' || !server.trim())) throw new Error('Invalid MCP server');
    const read = tool === 'read_mcp_resource';
    if (read && (!server || typeof uri !== 'string' || !uri.trim())) throw new Error('Missing MCP server or uri');
    if (cursor != null && (!server || typeof cursor !== 'string')) throw new Error('MCP cursor requires server');
    // Only these read operations, never forward a user-supplied action or approval.
    const key = tool === 'list_mcp_resource_templates' ? 'resourceTemplates' : 'resources';
    const envelope = await gateway.callTool({ tool: 'mcp_bridge', context, args: read
        ? { action: 'read_resource', server, uri }
        : { action: 'list_resources', ...(server ? { server } : {}), params: { kind: key, ...(cursor ? { cursor } : {}) } } });
    if (!envelope?.ok) throw new Error(envelope?.error?.message || envelope?.error || 'MCP request failed');
    const details = envelope.result?.details || envelope.details;
    if (read) return details.result;
    const rows = details.resources;
    const errors = rows.filter(row => row.error).map(({ server, error }) => ({ server, error }));
    if (errors.length && errors.length === rows.length) throw new Error(errors[0].error);
    return { [key]: rows.flatMap(row => row[key].map(entry => ({ ...entry, server: row.server }))),
        ...(server && rows[0]?.nextCursor ? { nextCursor: rows[0].nextCursor } : {}),
        ...(errors.length ? { errors } : {}) };
}

async function callControl(gateway, tool, args, context) {
    const run = context.sessionId && context.runId && gateway.agentRunner?.findActiveRun(context);
    if (!ownsStep(gateway, context, tool) || !run || context.codeModeNested || run.signal.aborted) {
        throw new Error('CLI tool requires an active local model step');
    }
    const spec = definitions.find(t => t.name === tool);
    if (!spec || validateAgainstSchema(args, spec.parameters).length) throw new Error('Invalid arguments for ' + tool);
    const control = gateway.runtime.agent_control;
    if (tool === 'sleep' || tool === 'wait_agent') {
        const ms = tool === 'sleep' ? args.duration_ms : Math.max(10000, Math.min(args.timeout_ms ?? 30000, 3600000));
        if (!Number.isFinite(ms) || ms < 1 || ms > 43200000) throw new Error('Invalid duration');
        const start = Date.now();
        const changed = await control.input_queue.subscribe_mailbox(context, ms, {
            signal: run.signal, inputPending: () => gateway.agentRunner.findActiveRun(context)?.pendingInputs?.length > 0,
            ignoreMail: tool === 'sleep'
        });
        run.signal.throwIfAborted();
        if (tool === 'sleep') return result({ elapsed_ms: Date.now() - start });
        return result({ timed_out: !changed, message: changed === 'input' ? 'User input received.'
            : changed ? 'Mailbox updated.' : 'Wait timed out.' });
    }
    if (tool === 'list_agent_models') {
        const { model, reasoningEffort } = context.llmSettings || {};
        return result({ models: model ? [{ model, description: 'Current AILIS model', default: true,
            ...(reasoningEffort ? { default_reasoning_effort: reasoningEffort } : {}) }] : [] });
    }
    if (tool === 'interrupt_agent') return result(await control.interrupt_agent(args, context));
    if (tool === 'send_message') return result(await control.send_message(args, context));
    const ui = gateway.taskInteraction;
    const task = ui?.active.get(context.sessionId);
    if (!task || task.id !== context.runId || task.stopping) throw new Error('No interactive turn');
    if (tool === 'send_message_to_user_async') {
        if (!args.message.trim()) throw new Error('Empty message');
        ui.flush(task);
        ui.record(context.sessionId, { type: 'item', runId: task.id, item: {
            id: 'notice:' + context.callId, kind: 'progress', text: args.message, status: 'completed'
        } });
    } else if (tool === 'request_user_input_async') {
        const questions = args.questions.map(({ title, options = [] }, i) => {
            if (!title.trim() || options.some(s => !s.trim())) throw new Error('Empty question or option');
            return { id: 'q' + i, question: title, header: '', options: options.map(label => ({ label, description: '' })) };
        });
        ui.requestUserInput({ questions }, context, { asynchronous: true }).catch(() => {});
    } else throw new Error('Unsupported CLI tool');
    if (ui.storageErrors.has(context.sessionId)) throw new Error('Cannot persist interactive item');
    return result({ status: 'sent' });
}

module.exports = { withControlStep, ownsStep, callControl, clockTime, resourceCall };
