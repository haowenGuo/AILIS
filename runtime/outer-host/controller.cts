export interface OuterHostOptions {
    baseRoot: string;
    activeRoot: string;
    isBusy: () => boolean;
    reload: () => Promise<void>;
    healthTimeoutMs?: number;
}

export class OuterHostController {
    readonly baseRoot: string;
    private selectedRoot: string;
    private switching = false;
    private activated = false;
    private ready: (() => void) | undefined;
    constructor(private readonly options: OuterHostOptions) {
        this.baseRoot = options.baseRoot;
        this.selectedRoot = options.activeRoot;
    }
    get activeRoot(): string { return this.selectedRoot; }
    get pending(): boolean { return this.switching; }
    markHealthy(): void { this.activated = true; this.ready?.(); }
    recoverBeforeReady(root: string): void {
        if (this.activated || this.switching) throw new Error('Startup fallback is unavailable after activation');
        this.selectedRoot = root;
    }

    async switchTo(root: string): Promise<void> {
        if (this.switching || this.options.isBusy()) throw new Error('Wait for the current task or outer switch to finish');
        const previous = this.selectedRoot;
        this.switching = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            this.selectedRoot = root;
            const health = new Promise<void>((resolve, reject) => {
                this.ready = resolve;
                timer = setTimeout(() => reject(new Error('Outer renderer health check timed out')), this.options.healthTimeoutMs ?? 20000);
            });
            // Attach rejection handling before loading: a crashed renderer must not
            // leave an unhandled timeout rejection or restart the canonical Agent.
            await Promise.all([health, Promise.resolve().then(() => this.options.reload())]);
        } catch (error) {
            this.selectedRoot = previous;
            this.ready = undefined;
            let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
            try {
                await Promise.race([Promise.resolve().then(() => this.options.reload()), new Promise<void>((_resolve, reject) => {
                    fallbackTimer = setTimeout(() => reject(new Error('Fallback renderer failed to load')), this.options.healthTimeoutMs ?? 20000);
                })]);
            } catch { /* installed recovery remains available */ }
            finally { clearTimeout(fallbackTimer); }
            throw error;
        } finally {
            clearTimeout(timer);
            this.ready = undefined;
            this.switching = false;
        }
    }
}
