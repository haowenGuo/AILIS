import { CompanionFrames, ILLUSTRATIONS, ILLUSTRATION_BASE, ILLUSTRATION_SIZE, FACE_ROI } from './companion-illustration-data.js';

const STATIC_KEY = 'ailis-chat-companion-motion';

// 只映射已有结构化枚举，不读取聊天文字猜情绪，也不新增模型调用。
export function illustrationExpression(surface = {}) {
    if (['wink', 'blinkRight', 'playful'].includes(surface?.expression)) return 'wink';
    const value = surface?.emotion || surface?.expression || surface?.taskState || surface?.task_state;
    if (['happy', 'joy', 'love', 'victory', 'happy_success'].includes(value)) return 'happy';
    if (['comforting', 'relaxed', 'caring', 'apologizing'].includes(value)) return 'caring';
    if (['sad', 'anxious', 'worried', 'concerned'].includes(value)) return 'concerned';
    if (['shy', 'embarrassed', 'blush'].includes(value)) return 'shy';
    if (['angry', 'jealous', 'pout'].includes(value)) return 'pout';
    if (['tired', 'sleep', 'sleepy', 'bored'].includes(value)) return 'sleepy';
    if (['surprised', 'curious'].includes(value)) return 'curious';
    if (['thinking', 'focused', 'serious', 'working', 'suspicious', 'puzzled'].includes(value)) return 'thinking';
    if (['wink', 'playful'].includes(value)) return 'wink';
    return 'calm';
}

export class CompanionSceneState {
    constructor() { this.sessionId = ''; this.reset(); }
    reset() { this.cueRevision = 0; this.surface = null; this.expression = 'calm'; this.activity = 'idle'; this.voiceId = ''; this.endedId = ''; this.level = 0; this.frameAt = 0; }
    setSession(id) { if (id !== this.sessionId) { this.sessionId = id || ''; this.reset(); } }
    setActivity(activity) {
        if (activity === 'thinking' && this.activity !== activity) this.expression = 'calm';
        this.activity = activity;
    }
    cue(surface) { this.cueRevision++; this.surface = surface ? { ...surface } : null; this.expression = illustrationExpression(surface); }
    accept(event, now = Date.now()) {
        if (!this.sessionId || event.sessionId !== this.sessionId) return false;
        if (event.type === 'companion-cue') { this.cue(event.surface); return true; }
        if (event.type !== 'companion-voice' || !event.id || !Number.isFinite(event.at) || Math.abs(now - event.at) > 2000) return false;
        if (event.phase === 'end') {
            if (event.id !== this.voiceId) return false;
            this.endedId = event.id; this.voiceId = ''; this.level = 0;
        } else if (event.phase === 'start' || event.phase === 'frame') {
            if (event.id === this.endedId || event.at < this.frameAt || !Number.isFinite(event.level)) return false;
            this.voiceId = event.id;
            this.level = Math.max(0, Math.min(1, event.level)); this.frameAt = event.at;
        } else return false;
        return true;
    }
    frame(now = Date.now()) {
        const level = this.voiceId && now - this.frameAt < 250 ? this.level : 0;
        const voiceActive = this.voiceId && now - this.frameAt < 500;
        return { expression: this.activity === 'thinking' && !voiceActive ? 'thinking' : this.expression, level };
    }
}


export function installChatCompanion({ root, toggle, translate = text => text } = {}) {
    const state = new CompanionSceneState();
    if (!root) return { state, dispose() {} };
    const canvas = document.createElement('canvas');
    canvas.className = 'companion-performance';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    const [width, height] = ILLUSTRATION_SIZE;
    const [x, y, w, h] = FACE_ROI;
    canvas.width = width; canvas.height = height;
    root.append(canvas);
    const ctx = canvas.getContext('2d');
    const status = root.querySelector('#companion-status');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const narrow = window.matchMedia('(max-width: 799px)');
    const images = new Map(), pending = new Map();
    let enabled = true, disposed = false, ready = false, loading = null, timer = 0;
    let frames = new CompanionFrames(), lastSession = '', lastCue = -1, lastDraw = '', presentationRevision = 0;
    let nextBlink = 0, blinkAt = 0, action = '', actionHoldAt = 0, mouthLayers = [];
    try { enabled = localStorage.getItem(STATIC_KEY) !== 'off'; } catch { /* 不阻塞当前用户。 */ }
    const moving = () => enabled && !reduced.matches && !document.hidden && !narrow.matches;
    const voiceActive = now => Boolean(state.voiceId && now - state.frameAt < 500);

    function loadImage(url) {
        if (images.has(url)) return Promise.resolve(images.get(url));
        if (pending.has(url)) return pending.get(url);
        const promise = (async () => {
            const image = new Image(); image.src = url;
            await image.decode();
            if (!disposed) images.set(url, image);
            return image;
        })().finally(() => pending.delete(url));
        pending.set(url, promise);
        return promise;
    }
    function available(name) {
        const item = ILLUSTRATIONS[name];
        return item.frames ? item.frames.every(url => images.has(url)) : images.has(item.url);
    }
    function paintFrame({ name, index }) {
        const item = ILLUSTRATIONS[name];
        if (item.frames) ctx.drawImage(images.get(item.frames[index]), 0, 0, width, height);
        else {
            ctx.drawImage(images.get(ILLUSTRATION_BASE), 0, 0, width, height);
            ctx.drawImage(images.get(item.url), index * w, 0, w, h, x, y, w, h);
        }
    }
    function buildMouthLayers() {
        const image = images.get(ILLUSTRATIONS.happy.url);
        if (!image) return;
        mouthLayers = Array.from({ length: 6 }, (_, index) => {
            const layer = document.createElement('canvas'); layer.width = w; layer.height = h;
            const context = layer.getContext('2d');
            // 仅羽化嘴部贴片边缘，不对前后帧进行透明度混合。
            context.save(); context.translate(668 - x, 574 - y); context.rotate(-20 * Math.PI / 180); context.scale(55, 37);
            const mask = context.createRadialGradient(0, 0, 0, 0, 0, 1.2);
            mask.addColorStop(0, 'white'); mask.addColorStop(.83, 'white'); mask.addColorStop(1, 'transparent');
            context.fillStyle = mask; context.fillRect(-1.2, -1.2, 2.4, 2.4); context.restore();
            context.globalCompositeOperation = 'source-in';
            context.drawImage(image, index * w, 0, w, h, 0, 0, w, h);
            return layer;
        });
    }
    function resetPresentation(now) {
        presentationRevision++;
        frames = new CompanionFrames();
        action = ''; actionHoldAt = 0; blinkAt = 0; lastDraw = '';
        lastSession = state.sessionId; lastCue = state.cueRevision;
        nextBlink = now + 3500;
    }
    function requestGesture(now) {
        if (lastCue === state.cueRevision) return;
        lastCue = state.cueRevision;
        action = ''; actionHoldAt = 0;
        const gesture = state.surface?.gestureIntent;
        const name = ['greeting', 'farewell'].includes(gesture) ? 'wave' : gesture === 'thinking' ? 'turn' : '';
        if (!name || !moving() || voiceActive(now)) return;
        const session = state.sessionId, revision = state.cueRevision, presentation = presentationRevision;
        Promise.all(ILLUSTRATIONS[name].frames.map(loadImage)).then(() => {
            // 资源加载期间可能已经换会话、换动作或开始说话；旧请求不能覆盖新状态。
            if (disposed || !moving() || presentation !== presentationRevision || session !== state.sessionId || revision !== state.cueRevision || voiceActive(Date.now())) return;
            action = name; actionHoldAt = 0; blinkAt = 0;
        }).catch(() => { /* 可选动作缺失不影响表情和聊天。 */ });
    }
    function draw() {
        if (disposed || !ready || !enabled || document.hidden || narrow.matches) return;
        const now = Date.now(), animate = moving();
        if (lastSession !== state.sessionId) resetPresentation(now);
        requestGesture(now);
        const signal = state.frame(now);
        const expression = available(signal.expression) ? signal.expression : 'calm';
        if (action && (!animate || voiceActive(now))) {
            action = ''; actionHoldAt = 0;
            frames.select(expression, now, true);
        }
        const target = action || expression;
        if (frames.target !== target) { blinkAt = 0; nextBlink = now + 3500; }
        frames.select(target, now, !animate);
        const frame = frames.sample(now), item = ILLUSTRATIONS[frame.name];
        const settled = frames.queue.length === 0;
        if (action && settled) {
            if (!actionHoldAt) actionHoldAt = now + 650;
            if (now >= actionHoldAt) { action = ''; actionHoldAt = 0; }
        }
        let blink = -1;
        if (animate && settled && !item.frames && item.blink && images.has(item.blink)) {
            if (!blinkAt && now >= nextBlink) { blinkAt = now; nextBlink = now + 3800 + Math.random() * 2400; }
            if (blinkAt) {
                const elapsed = now - blinkAt, end = item.blinkCount - 1;
                if (elapsed < 110) blink = Math.min(end, Math.floor(elapsed / 110 * item.blinkCount));
                else if (elapsed < 150) blink = end;
                else if (elapsed < 330) blink = Math.max(0, Math.ceil(end * (1 - (elapsed - 150) / 180)));
                else blinkAt = 0;
            }
        } else blinkAt = 0;
        const mouth = animate && !item.frames && signal.level > .08 && mouthLayers.length
            ? Math.max(1, Math.min(5, Math.round(signal.level * 5))) : 0;
        const key = [frame.name, frame.index, blink, mouth].join(':');
        if (key !== lastDraw) {
            ctx.clearRect(0, 0, width, height); paintFrame(frame);
            if (blink >= 0) ctx.drawImage(images.get(item.blink), blink * w, 0, w, h, x, y, w, h);
            if (mouth) ctx.drawImage(mouthLayers[mouth], x, y);
            lastDraw = key;
        }
        Object.assign(root.dataset, { expression, action: item.frames ? frame.name : '', frame: String(frame.index),
            playing: String(!settled), blink: String(blink > 0), mouth: mouth ? 'open' : 'closed',
            mouthFrame: String(mouth), activity: state.activity });
        timer = window.setTimeout(draw, 40);
    }
    async function load() {
        if (disposed || narrow.matches || document.hidden) return;
        if (loading) return loading;
        loading = (async () => {
            try {
                await Promise.all([loadImage(ILLUSTRATION_BASE), loadImage(ILLUSTRATIONS.calm.url)]);
                // 表情图集先加载；较大的全身动作只在明确要求播放时加载。
                await Promise.allSettled(Object.values(ILLUSTRATIONS).filter(item => !item.frames)
                    .flatMap(item => [item.url, item.blink].filter(Boolean)).map(loadImage));
                if (disposed || !ctx) return;
                buildMouthLayers();
                ready = true; root.dataset.ready = 'true'; root.dataset.renderer = 'illustration';
                if (status) status.hidden = true;
                wake();
            } catch {
                if (disposed) return;
                root.dataset.ready = 'error';
                if (status) { status.hidden = false; status.textContent = translate('人物加载失败，请重新打开聊天窗'); }
            }
        })();
        return loading;
    }
    function wake() {
        window.clearTimeout(timer);
        presentationRevision++; lastCue = state.cueRevision;
        lastDraw = ''; blinkAt = 0; nextBlink = Date.now() + 3500;
        action = ''; actionHoldAt = 0;
        // 恢复可见时直接呈现当前表情，避免补播窗口隐藏期间积压的动作。
        const expression = ready && available(state.frame().expression) ? state.frame().expression : 'calm';
        frames.select(expression, Date.now(), true);
        canvas.hidden = !enabled || !ready;
        root.dataset.motion = moving() ? 'on' : 'off';
        root.dataset.blink = 'false'; root.dataset.mouth = 'closed';
        if (toggle) toggle.checked = enabled;
        if (ready) draw(); else void load();
    }
    function change() {
        enabled = toggle.checked;
        try { localStorage.setItem(STATIC_KEY, enabled ? 'on' : 'off'); } catch { /* 仍应用当前开关。 */ }
        wake();
    }
    toggle?.setAttribute('aria-label', translate('人物动态'));
    toggle?.addEventListener('change', change);
    document.addEventListener('visibilitychange', wake);
    reduced.addEventListener('change', wake); narrow.addEventListener('change', wake);
    wake();
    return {
        state, get loaded() { return loading; },
        dispose() {
            disposed = true; window.clearTimeout(timer); canvas.remove(); images.clear(); mouthLayers = [];
            toggle?.removeEventListener('change', change);
            document.removeEventListener('visibilitychange', wake);
            reduced.removeEventListener('change', wake); narrow.removeEventListener('change', wake);
        }
    };
}
