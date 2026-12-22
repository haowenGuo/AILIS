"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeServiceClient = void 0;
const path = require("node:path");
const node_child_process_1 = require("node:child_process");
class NativeServiceClient {
    child;
    requests = new Map();
    sequence = 0;
    closed = false;
    constructor(entry, nodePath) {
        const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|home|userprofile|appdata|localappdata|lang)$/i.test(key)));
        this.child = (0, node_child_process_1.spawn)(nodePath, [path.join(__dirname, 'service-worker.cjs'), entry], {
            windowsHide: true, serialization: 'advanced',
            env: { ...env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.resolve(__dirname, '../../node_modules') }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        });
        this.child.on('message', (message) => {
            if (!message || typeof message !== 'object')
                return;
            const result = message;
            const pending = this.requests.get(result.id);
            if (!pending)
                return;
            this.requests.delete(result.id);
            clearTimeout(pending.timer);
            if (result.ok)
                pending.resolve(result.value);
            else
                pending.reject(new Error(String(result.error || 'Outer service failed').slice(0, 1000)));
        });
        this.child.on('error', error => this.fail(error));
        this.child.on('exit', () => this.fail(new Error('Outer service exited; the operation was not replayed')));
    }
    static async open(entry, context, nodePath = process.execPath) {
        const client = new NativeServiceClient(entry, nodePath);
        try {
            await client.request('$init', context, 15000);
            return client;
        }
        catch (error) {
            await client.close();
            throw error;
        }
    }
    get pending() { return this.requests.size; }
    get unavailable() { return this.closed; }
    terminate() {
        if (process.platform !== 'win32' || !this.child.pid || this.child.exitCode !== null) {
            this.child.kill('SIGKILL');
            return;
        }
        const killer = (0, node_child_process_1.spawn)('taskkill.exe', ['/PID', String(this.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => this.child.kill('SIGKILL'));
        killer.on('exit', code => { if (code && this.child.exitCode === null)
            this.child.kill('SIGKILL'); });
    }
    fail(error) {
        this.closed = true;
        for (const item of this.requests.values()) {
            clearTimeout(item.timer);
            item.reject(error);
        }
        this.requests.clear();
    }
    request(method, payload = {}, timeoutMs = 120000) {
        if (this.closed || !this.child.connected)
            return Promise.reject(new Error('Outer service is unavailable'));
        if (this.requests.size >= 32)
            return Promise.reject(new Error('Outer service queue is full'));
        const id = ++this.sequence;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.fail(new Error('Outer service timed out; outcome unknown, not automatically retried'));
                this.terminate();
            }, timeoutMs);
            this.requests.set(id, { resolve, reject, timer });
            this.child.send({ id, method, payload }, error => { if (error)
                this.fail(error); });
        });
    }
    async close() {
        if (!this.closed && this.child.connected) {
            try {
                await this.request('$dispose', {}, 6000);
            }
            catch { /* terminate below */ }
        }
        this.fail(new Error('Outer service closed'));
        if (!this.child.pid || this.child.exitCode !== null || this.child.signalCode !== null)
            return;
        await new Promise(resolve => {
            const timer = setTimeout(() => { this.terminate(); }, 1500);
            this.child.once('exit', () => { clearTimeout(timer); resolve(); });
            if (this.child.connected)
                this.child.disconnect();
        });
    }
}
exports.NativeServiceClient = NativeServiceClient;
