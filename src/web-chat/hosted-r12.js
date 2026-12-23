// Runs inside pet.html. The existing hosted chat service and desktop audio player share
// their avatar contract; character switches construct another instance of this class.
import { Live2DModelSystem } from '../character/live2d-model-system.js';
import { connectMaid } from '../character/r12-maid.js';
import { createPetHitTest } from '../character/r12-pet-hit.js';
import { R12PetPerformance } from '../character/r12-pet-performance.js';
import { installPetInteractions } from '../pet-interactions.js';

export { TTSAudioPlayer } from '../tts-audio-player.js';

const resource = name => new URL('../r12-3ff8a007/' + name, import.meta.url).href;
const digest = '7cefbf4dea1a3fccda153a610af95160c529542407216e04414fae46b816af4f';

// The shared gateway serves .moc3 as uncompressed binary. Keep the native
// resource for older browsers, but download just the gzip on modern devices.
async function fetchPackedModel() {
    if (!globalThis.DecompressionStream || !crypto.subtle) return null;
    try {
        const url = new URL('./r12-' + digest.slice(0,12) + '.gz', import.meta.url);
        const res = await fetch(url,{signal:AbortSignal.timeout(30000)});
        if (!res.ok || !res.body) return null;
        const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
        const bytes = await new Response(stream).arrayBuffer();
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        if (Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('') !== digest) return null;
        return bytes;
    } catch {
        return null;
    }
}

export class HostedR12 extends Live2DModelSystem {
    constructor() {
        super({dedicatedCanvas:true, character:{
            modelUrl:resource('model/Ailis.model3.json'),
            waveHeartUrl:resource('model/WaveHeart.png'), connectMaid,
            live2dRuntime:{coreUrl:resource('runtime/core.js'), vendorUrl:resource('runtime/vendor.js')}
        }});
        this.activity = '';
        this.visibility = () => {
            cancelAnimationFrame(this.frameId);
            this.frameTime = null;
            if (!document.hidden && !this.disposed) this.frameId = requestAnimationFrame(this.renderFrame);
        };
        // Pixi's FPS limiter rounds each interval down to integer milliseconds.
        // Use the refresh timestamp for both the model clock and the renderer.
        this.renderFrame = now => {
            if (this.disposed || document.hidden) return;
            this.frameId = requestAnimationFrame(this.renderFrame);
            if (this.frameTime !== null && now - this.frameTime < 1000 / 64) return;
            if (this.frameTime === null) {
                this.performanceRig.last = now;
                this.app.ticker.lastTime = now;
            }
            this.frameTime = now;
            this.app.ticker.update(now);
        };
    }

    async init(id) {
        try {
            this.packed = fetchPackedModel();
            await super.init(id);
        } catch (err) {
            this.failed(err);
            throw err;
        }
    }

    layout() {
        super.layout();
        if (!this.ground || !this.intrinsic) return;
        // R12's artwork is 2560 units high; its contact plane is 1243
        // below centre. Use the scaled art, never the parent panel's height.
        const h = this.intrinsic.height * this.model.scale.y;
        this.ground.style.width = (h * .5) + 'px';
        this.ground.style.height = (h * .065) + 'px';
        this.ground.style.top = (this.model.y + h * 1243 / 2560) + 'px';
    }

    writeFrame(now) {
        super.writeFrame(this.frameTime ?? now);
    }

    validateReferences(refs) {
        super.validateReferences(refs);
        // Only substitute our own verified bytes, after checking the original
        // relative asset paths. No external URL from model metadata is allowed.
        if (this.localMoc && refs.Moc === 'Ailis.moc3') refs.Moc = this.localMoc;
    }

    async loadModel() {
        try {
            const packed = await this.packed;
            this.packed = null;
            if (this.disposed) return;
            if (packed) this.localMoc = URL.createObjectURL(new Blob([packed]));
            try {
                await super.loadModel();
            } finally {
                if (this.localMoc) {
                    URL.revokeObjectURL(this.localMoc);
                    this.localMoc = null;
                    if (this.definition) this.definition.FileReferences.Moc = 'Ailis.moc3';
                }
            }
            if (this.disposed) return;
            this.petPerformance = new R12PetPerformance(this, () => Boolean(window.chatSystem?.isBusy));
            const canvas = this.app.canvas;
            this.ground = document.createElement('div');
            this.ground.setAttribute('aria-hidden','true');
            this.ground.className = 'r12-ground';
            this.ground.style.cssText = `
                position:absolute; left:50%; transform:translate(-46%, -50%); pointer-events:none;
                background:radial-gradient(ellipse closest-side at 44% 52%, rgba(39,28,53,.28), rgba(47,32,58,.18) 40%, transparent 90%),
                  radial-gradient(ellipse closest-side at 55% 44%, rgba(43,41,75,.19), transparent 100%);`;
            canvas.before(this.ground);
            canvas.style.position = 'relative';
            canvas.style.filter = 'drop-shadow(5px 8px 7px rgba(44,26,54,.15))';
            this.layout();
            this.app.ticker.stop();
            this.app.ticker.maxFPS = 0;
            this.stopInteractions = installPetInteractions(this.container, this.petPerformance, createPetHitTest(this));
            document.addEventListener('visibilitychange', this.visibility);
            this.visibility();
            this.app.ticker.add(() => {
                const state = window.chatSystem?.isBusy ? 'thinking' : 'idle';
                if (this.activity !== state && !this.isSpeaking) {
                    this.activity = state;
                    this.setAvatarActivity(state);
                }
            });
            window.dispatchEvent(new CustomEvent('modelLoaded', {detail:{kind:this.kind}}));
        } catch (err) {
            this.failed(err);
            throw err;
        }
    }

    failed(err) {
        if (!window.__ailisPublicAvatarHost) {
            window.dispatchEvent(new CustomEvent('modelLoadError', {detail:{kind:'live2d'}}));
            console.error('[R12] character load failed:', err.message);
        }
    }

    dispose() {
        if (this.disposed) return;
        cancelAnimationFrame(this.frameId);
        this.ground?.remove();
        this.readAudioMouth = null;
        document.removeEventListener('visibilitychange', this.visibility);
        this.stopInteractions?.();
        super.dispose();
    }
}
