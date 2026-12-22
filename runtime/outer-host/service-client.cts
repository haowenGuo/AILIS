import path = require('node:path');
import { spawn, ChildProcess } from 'node:child_process';

type Pending = { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };
export class NativeServiceClient {
    private child: ChildProcess;
    private requests = new Map<number, Pending>();
    private sequence = 0;
    private closed = false;
    private constructor(entry: string, nodePath: string) {
        const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|home|userprofile|appdata|localappdata|lang)$/i.test(key)));
        this.child = spawn(nodePath, [path.join(__dirname, 'service-worker.cjs'), entry], {
            windowsHide: true, serialization: 'advanced',
            env: { ...env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.resolve(__dirname, '../../node_modules') }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        });
        this.child.on('message', (message: unknown) => {
            if (!message || typeof message !== 'object') return;
            const result = message as { id: number; ok: boolean; value?: unknown; error?: string };
            const pending = this.requests.get(result.id);
            if (!pending) return;
            this.requests.delete(result.id); clearTimeout(pending.timer);
            if (result.ok) pending.resolve(result.value);
            else pending.reject(new Error(String(result.error || 'Outer service failed').slice(0, 1000)));
        });
        this.child.on('error', error => this.fail(error));
        this.child.on('exit', () => this.fail(new Error('Outer service exited; the operation was not replayed')));
    }
    static async open(entry: string, context: unknown, nodePath = process.execPath): Promise<NativeServiceClient> {
        const client = new NativeServiceClient(entry, nodePath);
        try { await client.request('$init', context, 15000); return client; }
        catch (error) { await client.close(); throw error; }
    }
    get pending(): number { return this.requests.size; }
    get unavailable(): boolean { return this.closed; }
    private terminate(): void {
        if (process.platform !== 'win32' || !this.child.pid || this.child.exitCode !== null) { this.child.kill('SIGKILL'); return; }
        const killer = spawn('taskkill.exe', ['/PID', String(this.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => this.child.kill('SIGKILL'));
        killer.on('exit', code => { if (code && this.child.exitCode === null) this.child.kill('SIGKILL'); });
    }
    private fail(error: Error): void {
        this.closed = true;
        for (const item of this.requests.values()) { clearTimeout(item.timer); item.reject(error); }
        this.requests.clear();
    }
    request(method: string, payload: unknown = {}, timeoutMs = 120000): Promise<unknown> {
        if (this.closed || !this.child.connected) return Promise.reject(new Error('Outer service is unavailable'));
        if (this.requests.size >= 32) return Promise.reject(new Error('Outer service queue is full'));
        const id = ++this.sequence;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.fail(new Error('Outer service timed out; outcome unknown, not automatically retried'));
                this.terminate();
            }, timeoutMs);
            this.requests.set(id, { resolve, reject, timer });
            this.child.send({ id, method, payload }, error => { if (error) this.fail(error); });
        });
    }
    async close(): Promise<void> {
        if (!this.closed && this.child.connected) {
            try { await this.request('$dispose', {}, 6000); } catch { /* terminate below */ }
        }
        this.fail(new Error('Outer service closed'));
        if (!this.child.pid || this.child.exitCode !== null || this.child.signalCode !== null) return;
        await new Promise<void>(resolve => {
            const timer = setTimeout(() => { this.terminate(); }, 1500);
            this.child.once('exit', () => { clearTimeout(timer); resolve(); });
            if (this.child.connected) this.child.disconnect();
        });
    }
}
