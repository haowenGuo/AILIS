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
