'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const executions = new AsyncLocalStorage();
const MAX_CHECKPOINT = 1024 * 1024;

// Only the supervised executor creates this scope. Never read a recovery
// object from a HTTP payload, user context, or a tool response.
function withRecovery({ runId, sessionId, resume, notify }, execute) {
    if (!runId || !sessionId) throw new Error('missing_execution_identity');
    if (resume && (resume.runId !== runId || resume.sessionId !== sessionId ||
        !Number.isSafeInteger(resume.iteration) || resume.iteration < 1 ||
        !resume.checkpoint || !Array.isArray(resume.events) || !Array.isArray(resume.steps))) {
        throw new Error('invalid_execution_checkpoint');
    }
    return executions.run({ runId, sessionId, resume, notify, active: false }, execute);
}

function getRecovery(runId, sessionId) {
    const scope = executions.getStore();
    return scope && scope.runId === runId && scope.sessionId === sessionId ? scope : null;
}

function takeResume(runId, sessionId) {
    const scope = executions.getStore();
    if (!scope?.resume) return null;
    if (!getRecovery(runId, sessionId)) throw new Error('execution_identity_changed');
    const resume = scope.resume;
    scope.resume = null;
    return resume;
}

function encodeSnapshot(runId, sessionId, snapshot) {
    try {
        const state = snapshot();
        if (!state?.checkpoint || !state.steps?.length) return null;
        // A live code cell, background task or uncertain tool outcome cannot
        // be reconstructed from its text observation in another process.
        if (!state.steps.every(({ response }) => response?.ok === true &&
            !response.details?.running && !response.result?.details?.running &&
            !response.backgroundTask && !response.result?.backgroundTask &&
            [response.status, response.result?.status].every(status =>
                !status || ['ok', 'success', 'completed'].includes(status)))) return null;
        const encoded = JSON.stringify({ ...state, runId, sessionId });
        return Buffer.byteLength(encoded) <= MAX_CHECKPOINT ? encoded : null;
    } catch {
        return null;
    }
}

// Only the model wait after a completed batch is restartable. In particular,
// revoke the snapshot AND wait for the supervisor's ACK before dispatching
// any decision, even if the model failed, timed out or asked for another tool.
async function guardedDecision(runId, sessionId, snapshot, decide) {
    const scope = getRecovery(runId, sessionId);
    if (!scope || scope.active) return decide();
    const encoded = encodeSnapshot(runId, sessionId, snapshot);
    if (!encoded) return decide();
    scope.active = true;
    try {
        await scope.notify('checkpoint', encoded);
        return await decide();
    } finally {
        await scope.notify('revoke');
        scope.active = false;
    }
}

module.exports = { withRecovery, takeResume, guardedDecision, MAX_CHECKPOINT };
