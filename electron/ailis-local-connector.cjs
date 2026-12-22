'use strict';
const { randomUUID, randomBytes } = require('node:crypto');
const ACTIONS = Object.freeze(['file.list', 'file.read', 'file.write', 'file.mkdir', 'screen.capture', 'mouse.click', 'keyboard.text', 'keyboard.key']);
const failure = (code) => Object.assign(new Error(code), { statusCode: 409 });
class LocalConnectorHub {
    constructor({ now = Date.now, timeoutMs = 45000 } = {}) { this.leases = new Map(); this.now = now; this.timeoutMs = timeoutMs; }
    require(tenant, id) {
        const lease = this.leases.get(id);
        if (!lease || lease.tenant !== tenant) throw failure('local_connector_not_connected');
        if (lease.expires < this.now() || lease.seen + 30000 < this.now()) { this.close(tenant, id); throw failure('local_connector_disconnected'); }
        return lease;
    }
    open(tenant, payload) {
        for (const [id, lease] of this.leases) {
            if (lease.expires < this.now() || lease.seen + 30000 < this.now() || lease.tenant === tenant) this.close(lease.tenant, id);
        }
        if (this.leases.size >= 32) throw failure('local_connector_capacity');
        const id = randomBytes(32).toString('base64url'), expires = Math.min(this.now() + 15 * 60000, Date.parse(payload.expiresAt));
        if (!Number.isFinite(expires) || expires <= this.now()) throw failure('local_grant_expired');
        this.leases.set(id, { tenant, expires, seen: this.now(), pending: null, lastCompleted: '', grant: {
            root: String(payload.root || '').slice(0, 1024), write: payload.write === true, screen: payload.screen === true
        } });
        return { leaseId: id, expiresAt: new Date(expires).toISOString() };
    }
    close(tenant, id) {
        const lease = this.leases.get(id);
        if (!lease || lease.tenant !== tenant) return { stopped: true };
        if (lease.pending) { clearTimeout(lease.pending.timer); lease.pending.reject(failure('local_connector_stopped_outcome_may_be_unknown')); }
        this.leases.delete(id); return { stopped: true };
    }
    handle(tenant, payload = {}) {
        if (payload.operation === 'open') return this.open(tenant, payload);
        if (payload.operation === 'close') return this.close(tenant, payload.leaseId);
        const lease = this.require(tenant, payload.leaseId); lease.seen = this.now();
        if (payload.operation === 'poll') return { call: lease.pending?.call || null };
        if (payload.operation === 'result') {
            if (payload.id === lease.lastCompleted) return { accepted: true };
            if (!lease.pending || payload.id !== lease.pending.call.id) throw failure('local_call_mismatch');
            if (!payload.result || typeof payload.result !== 'object' || Buffer.byteLength(JSON.stringify(payload.result)) > 9 * 1024 * 1024) throw failure('local_result_invalid');
            const pending = lease.pending; lease.pending = null; lease.lastCompleted = payload.id;
            clearTimeout(pending.timer); pending.resolve(payload.result); return { accepted: true };
        }
        throw failure('invalid_local_connector_operation');
    }
    call(tenant, leaseId, args) {
        const lease = this.require(tenant, leaseId);
        if (!ACTIONS.includes(args?.action) || !args.args || typeof args.args !== 'object' || Array.isArray(args.args)) throw failure('invalid_local_operation');
        if (Buffer.byteLength(JSON.stringify(args)) > 6 * 1024 * 1024) throw failure('local_request_too_large');
        if (lease.pending) throw failure('local_operation_busy_use_sequential_calls');
        if (args.action.startsWith('file.') && !lease.grant.root) throw failure('local_folder_not_authorized');
        if (['file.write', 'file.mkdir'].includes(args.action) && !lease.grant.write) throw failure('local_write_not_authorized');
        if (!args.action.startsWith('file.') && !lease.grant.screen) throw failure('local_screen_not_authorized');
        return new Promise((resolve, reject) => {
            const call = { id: randomUUID(), action: args.action, args: args.args };
            const timer = setTimeout(() => {
                if (lease.pending?.call.id === call.id) { lease.pending = null; reject(failure('local_operation_timeout_outcome_unknown_do_not_repeat_blindly')); }
            }, this.timeoutMs);
            timer.unref?.(); lease.pending = { call, resolve, reject, timer };
        });
    }
}
function createLocalConnectorTool(hub, tenant) {
    const description = 'Operate the user computer connected to this web conversation, not the server filesystem. Requires an active locally approved lease. Paths are relative to the user-approved folder. file.read/write use base64 data (max 4 MiB); overwrite must be explicit. Read returns SHA256. screen.capture returns PNG plus frameId and virtual-screen coordinates. Each mouse/keyboard input needs a fresh frameId from the preceding capture (10s TTL, single use). Capture again to verify UI results. Call sequentially. If disconnected or denied, report that condition; server tools cannot access this user computer. Shell execution, deletion and background persistence are not available in this preview.';
    const definition = { id: 'local_computer', label: 'User computer', description, sectionId: 'local-connector', route: 'paired-browser', exposure: 'direct', materialized: true, status: 'available' };
    return {
        id: definition.id, definition, exposure: 'direct',
        searchInfo: () => ({ id: definition.id, exposure: 'direct', text: description }),
        spec: () => ({ type: 'function', function: { name: definition.id, description, parameters: {
            type: 'object', required: ['action', 'args'], additionalProperties: false,
            properties: { action: { type: 'string', enum: ACTIONS }, args: { type: 'object', properties: {
                path: { type: 'string' }, data: { type: 'string', description: 'base64 bytes for file.write' }, overwrite: { type: 'boolean' },
                frameId: { type: 'string' }, x: { type: 'integer' }, y: { type: 'integer' }, text: { type: 'string' },
                key: { type: 'string', enum: ['enter','tab','escape','backspace','delete','left','up','right','down','space','a','c','v','s','z'] }, ctrl: { type: 'boolean' }
            }, additionalProperties: false } }
        } } }),
        async dispatch(args, context) {
            try {
                const response = await hub.call(tenant, context?.localConnectorLease, args);
                const image = response.ok && args.action === 'screen.capture' && response.result?.mimeType === 'image/png' ? response.result.data : null;
                const content = [{ type: 'text', text: JSON.stringify(image ? { ...response, result: { ...response.result, data: '[PNG image attached]' } } : response) }];
                if (image) content.push({ type: 'image', data: image, mimeType: 'image/png' });
                return { isError: response.ok !== true, content, structuredContent: image ? { ...response, result: { ...response.result, data: undefined } } : response };
            } catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }], structuredContent: { ok: false, error: error.message } }; }
        }
    };
}
module.exports = { LocalConnectorHub, createLocalConnectorTool, ACTIONS };
