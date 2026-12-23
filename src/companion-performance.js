// 只传递表现层数据，不进入模型上下文。口型信号来自现有 TTS 播放链路。
export const COMPANION_MOUTH_EVENT = 'ailis-companion-mouth';

export function publishCompanionMouth(level) {
    const target = globalThis.window;
    if (!target?.dispatchEvent || typeof CustomEvent !== 'function') return;
    target.dispatchEvent(new CustomEvent(COMPANION_MOUTH_EVENT, {
        detail: { level: Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0 }
    }));
}

export function createCompanionRelay({ target = globalThis.window, send, session, now = Date.now }) {
    let active = null;
    let lastFrame = -Infinity;
    let lastLevel = 0;
    let sequence = 0;
    function emit(phase, level = 0) {
        if (active) send({ type: 'companion-voice', ...active, phase, level, at: now() });
    }
    function stop() { emit('end'); active = null; }
    function mouth(event) {
        if (!active) return;
        // Let a 30 FPS avatar relay every frame, including both edges of a pause.
        const level = event.detail?.level;
        if (!Number.isFinite(level) || (level === 0 && lastLevel === 0) ||
            (level > 0 && lastLevel > 0 && now() - lastFrame < 30)) return;
        if (active.sessionId !== session()) { stop(); return; }
        lastFrame = now();
        lastLevel = level;
        emit('frame', Math.max(0, Math.min(1, level)));
    }
    target?.addEventListener?.(COMPANION_MOUTH_EVENT, mouth);
    function dispose() {
        stop();
        target?.removeEventListener?.(COMPANION_MOUTH_EVENT, mouth);
        target?.removeEventListener?.('beforeunload', dispose);
    }
    target?.addEventListener?.('beforeunload', dispose, { once: true });
    return {
        speech(payload) {
            if (payload.phase === 'start') {
                stop();
                active = { id: `${payload.id || 'speech'}:${++sequence}`, messageId: payload.id || '', sessionId: session() };
                lastFrame = -Infinity;
                lastLevel = 0;
                emit('start');
            } else if (payload.phase === 'end' && (!payload.id || payload.id === active?.messageId)) stop();
        },
        cue(surface) { send({ type: 'companion-cue', sessionId: session(), surface }); },
        stop, dispose
    };
}
