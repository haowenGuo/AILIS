"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OuterHostController = void 0;
class OuterHostController {
    options;
    baseRoot;
    selectedRoot;
    switching = false;
    activated = false;
    ready;
    constructor(options) {
        this.options = options;
        this.baseRoot = options.baseRoot;
        this.selectedRoot = options.activeRoot;
    }
    get activeRoot() { return this.selectedRoot; }
    get pending() { return this.switching; }
    markHealthy() { this.activated = true; this.ready?.(); }
    recoverBeforeReady(root) {
        if (this.activated || this.switching)
            throw new Error('Startup fallback is unavailable after activation');
        this.selectedRoot = root;
    }
    async switchTo(root) {
        if (this.switching || this.options.isBusy())
            throw new Error('Wait for the current task or outer switch to finish');
        const previous = this.selectedRoot;
        this.switching = true;
        let timer;
        try {
            this.selectedRoot = root;
            const health = new Promise((resolve, reject) => {
                this.ready = resolve;
                timer = setTimeout(() => reject(new Error('Outer renderer health check timed out')), this.options.healthTimeoutMs ?? 20000);
            });
            // Attach rejection handling before loading: a crashed renderer must not
            // leave an unhandled timeout rejection or restart the canonical Agent.
            await Promise.all([health, Promise.resolve().then(() => this.options.reload())]);
        }
        catch (error) {
            this.selectedRoot = previous;
            this.ready = undefined;
            let fallbackTimer;
            try {
                await Promise.race([Promise.resolve().then(() => this.options.reload()), new Promise((_resolve, reject) => {
                        fallbackTimer = setTimeout(() => reject(new Error('Fallback renderer failed to load')), this.options.healthTimeoutMs ?? 20000);
                    })]);
            }
            catch { /* installed recovery remains available */ }
            finally {
                clearTimeout(fallbackTimer);
            }
            throw error;
        }
        finally {
            clearTimeout(timer);
            this.ready = undefined;
            this.switching = false;
        }
    }
}
exports.OuterHostController = OuterHostController;
