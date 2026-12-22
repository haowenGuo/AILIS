import { NativeServiceClient } from './service-client.cjs';
import { validatePresentation, WindowPresentation } from './presentation.cjs';
interface Options { root: string; entry(root: string): string; context(): unknown; nodePath?: string }
export class NativeServiceSupervisor {
    private client?: NativeServiceClient;
    private starting?: Promise<void>;
    private switching = false;
    private staged?: NativeServiceClient;
    private snapshot: unknown = null;
    private windows: Record<string, WindowPresentation> = {};
    constructor(private readonly options: Options) {}
    get busy(): boolean { return this.switching || Boolean(this.starting) || Boolean(this.client?.pending); }
    get assets(): unknown { return this.snapshot; }
    get presentation(): Record<string, WindowPresentation> { return this.windows; }
    async start(): Promise<void> {
        if (this.client?.unavailable) { await this.client.close(); this.client = undefined; }
        if (this.client) return;
        if (!this.starting) this.starting = (async () => {
            const next = await NativeServiceClient.open(this.options.entry(this.options.root), this.options.context(), this.options.nodePath);
            try {
                this.windows = validatePresentation(await next.request('native.presentation'));
                this.snapshot = await next.request('assets.snapshot'); this.client = next;
            }
            catch (error) { await next.close(); throw error; }
        })().finally(() => { this.starting = undefined; });
        return this.starting;
    }
    async call(method: string, payload: unknown = {}): Promise<any> {
        if (this.switching && this.staged && ['assets.resolve', 'assets.snapshot'].includes(method)) return this.staged.request(method, payload);
        if (this.switching) throw new Error('Outer services are switching; retry after the switch completes');
        await this.start();
        if (this.switching) throw new Error('Outer services are switching');
        const longRuntimeOperation = ['runtime.voice.bootstrap', 'runtime.components.install', 'runtime.assets.migrate', 'resources.speech'].includes(method);
        const value = await this.client!.request(method, payload, longRuntimeOperation ? 21600000 : ['voice.cosy', 'voice.asr'].includes(method) ? 650000 : method === 'voice.warmup' ? 330000 : 120000);
        if (method.startsWith('assets.') && value && typeof value === 'object' && 'snapshot' in value && 'result' in value) {
            this.snapshot = (value as { snapshot: unknown }).snapshot;
            return value.result;
        }
        return value;
    }
    async switchTo(root: string, activate: () => Promise<void>): Promise<void> {
        if (this.busy) throw new Error('Wait for in-flight outer operations to finish');
        this.switching = true;
        let next: NativeServiceClient | undefined;
        const previous = this.client, previousSnapshot = this.snapshot, previousWindows = this.windows;
        try {
            if (previous && !previous.unavailable) {
                const state = await previous.request('native.quiescence') as { busy?: boolean; reasons?: string[] };
                if (!state || state.busy !== false) throw new Error(`Outer services are still active: ${(state?.reasons || []).join(', ')}`);
            }
            next = await NativeServiceClient.open(this.options.entry(root), this.options.context(), this.options.nodePath);
            this.windows = validatePresentation(await next.request('native.presentation'));
            this.snapshot = await next.request('assets.snapshot');
            this.staged = next;
            await activate();
            this.client = next; this.options.root = root;
            await previous?.close();
        } catch (error) {
            this.snapshot = previousSnapshot;
            this.windows = previousWindows;
            await next?.close(); throw error;
        } finally { this.staged = undefined; this.switching = false; }
    }
    async close(): Promise<void> { await this.starting?.catch(() => {}); await this.client?.close(); this.client = undefined; }
}
