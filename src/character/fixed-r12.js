import { Live2DModelSystem } from './live2d-model-system.js';
import { connectMaid } from './r12-maid.js';

// The desktop pet and chat share this loader. Only a missing WebGL device
// should select the still; never mask corrupt assets or runtime errors.
class DesktopR12 extends Live2DModelSystem {
    async mount(id) {
        try {
            await this.init(id);
            // Pixi can silently select Canvas2D. Cubism then fails on the
            // first asynchronous draw, after loadModel() has reported ready.
            if (!this.app.renderer?.gl) throw new Error('R12 needs a WebGL renderer');
        } catch (error) {
            if (!this.app || this.app.renderer?.gl) throw error;
            const probe = document.createElement('canvas');
            const gl = probe.getContext('webgl2') || probe.getContext('webgl');
            if (gl) {
                gl.getExtension('WEBGL_lose_context')?.loseContext();
                throw error;
            }
            console.warn('[R12] WebGL unavailable; using bundled still', error);
            if (this.app.renderer) this.app.ticker.stop();
            const image = new Image();
            image.alt = 'AILIS R12';
            image.draggable = false;
            image.src = new URL('./r12-idle.png', import.meta.url).href;
            image.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;object-position:center;pointer-events:none';
            await image.decode();
            if (this.disposed) return;
            this.kind = 'static';
            this.container.replaceChildren(image);
            this.container.dataset.renderer = this.kind;
            this.still = image;
            return;
        }
        if (this.disposed) return;
        await this.loadModel();
        if (!this.disposed) this.container.dataset.renderer = this.kind;
    }

    getAvatarHitTestBounds() {
        if (!this.still) return super.getAvatarHitTestBounds();
        const {naturalWidth, naturalHeight} = this.still;
        const box = this.still.getBoundingClientRect();
        const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight);
        const width = naturalWidth * scale, height = naturalHeight * scale;
        const centerX = box.left + box.width / 2, centerY = box.top + box.height / 2;
        return {width, height, centerX, centerY, source: 'static',
            left: centerX - width / 2, right: centerX + width / 2,
            top: centerY - height / 2, bottom: centerY + height / 2};
    }

    dispose() {
        this.still?.remove();
        this.still = null;
        super.dispose();
    }
}

export function createR12() {
    const resource = name => window.ailisDesktop.resourceUrl('Resources/AilisR12/'+name);
    return new DesktopR12({dedicatedCanvas:true,character:{modelUrl:resource('model/Ailis.model3.json'),
        motionCacheUrl:resource('runtime/motions.f32'),
        waveHeartUrl:resource('model/WaveHeart.png'),
        connectMaid,
        live2dRuntime:{coreUrl:resource('runtime/core.js'),vendorUrl:resource('runtime/vendor.js')}}});
}
