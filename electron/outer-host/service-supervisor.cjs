"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeServiceSupervisor = void 0;
const service_client_cjs_1 = require("./service-client.cjs");
const presentation_cjs_1 = require("./presentation.cjs");
class NativeServiceSupervisor {
    options;
    client;
    starting;
    switching = false;
    staged;
    snapshot = null;
    windows = {};
    constructor(options) {
        this.options = options;
    }
    get busy() { return this.switching || Boolean(this.starting) || Boolean(this.client?.pending); }
    get assets() { return this.snapshot; }
    get presentation() { return this.windows; }
    async start() {
        if (this.client?.unavailable) {
            await this.client.close();
            this.client = undefined;
        }
        if (this.client)
            return;
        if (!this.starting)
            this.starting = (async () => {
                const next = await service_client_cjs_1.NativeServiceClient.open(this.options.entry(this.options.root), this.options.context(), this.options.nodePath);
                try {
                    this.windows = (0, presentation_cjs_1.validatePresentation)(await next.request('native.presentation'));
                    this.snapshot = await next.request('assets.snapshot');
                    this.client = next;
                }
                catch (error) {
                    await next.close();
                    throw error;
                }
            })().finally(() => { this.starting = undefined; });
        return this.starting;
    }
    async call(method, payload = {}) {
        if (this.switching && this.staged && ['assets.resolve', 'assets.snapshot'].includes(method))
            return this.staged.request(method, payload);
        if (this.switching)
            throw new Error('Outer services are switching; retry after the switch completes');
        await this.start();
        if (this.switching)
            throw new Error('Outer services are switching');
        const longRuntimeOperation = ['runtime.voice.bootstrap', 'runtime.components.install', 'runtime.assets.migrate', 'resources.speech'].includes(method);
        const value = await this.client.request(method, payload, longRuntimeOperation ? 21600000 : ['voice.cosy', 'voice.asr'].includes(method) ? 650000 : method === 'voice.warmup' ? 330000 : 120000);
        if (method.startsWith('assets.') && value && typeof value === 'object' && 'snapshot' in value && 'result' in value) {
            this.snapshot = value.snapshot;
            return value.result;
        }
        return value;
    }
    async switchTo(root, activate) {
        if (this.busy)
            throw new Error('Wait for in-flight outer operations to finish');
        this.switching = true;
        let next;
        const previous = this.client, previousSnapshot = this.snapshot, previousWindows = this.windows;
        try {
            if (previous && !previous.unavailable) {
                const state = await previous.request('native.quiescence');
                if (!state || state.busy !== false)
                    throw new Error(`Outer services are still active: ${(state?.reasons || []).join(', ')}`);
            }
            next = await service_client_cjs_1.NativeServiceClient.open(this.options.entry(root), this.options.context(), this.options.nodePath);
            this.windows = (0, presentation_cjs_1.validatePresentation)(await next.request('native.presentation'));
            this.snapshot = await next.request('assets.snapshot');
            this.staged = next;
            await activate();
            this.client = next;
            this.options.root = root;
            await previous?.close();
        }
        catch (error) {
            this.snapshot = previousSnapshot;
            this.windows = previousWindows;
            await next?.close();
            throw error;
        }
        finally {
            this.staged = undefined;
            this.switching = false;
        }
    }
    async close() { await this.starting?.catch(() => { }); await this.client?.close(); this.client = undefined; }
}
exports.NativeServiceSupervisor = NativeServiceSupervisor;
