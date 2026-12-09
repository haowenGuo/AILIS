// 经用户确认的分帧原样打包；运行时不访问 output/ 或生成服务。
export const ILLUSTRATION_SIZE = [1122, 1402];
export const FACE_ROI = [490, 400, 290, 230];
export const ILLUSTRATION_BASE = new URL('./assets/chat/expressions/base.webp', import.meta.url).href;
export const ILLUSTRATIONS = {
    calm: { url: new URL('./assets/chat/expressions/00-neutral.webp', import.meta.url).href, count: 1, duration: 340,
        blink: new URL('./assets/chat/expressions/00-neutral-blink.webp', import.meta.url).href, blinkCount: 6 },
    happy: { url: new URL('./assets/chat/expressions/03-delighted.webp', import.meta.url).href, count: 6, duration: 340,
        blink: new URL('./assets/chat/expressions/03-delighted-blink.webp', import.meta.url).href, blinkCount: 6 },
    caring: { url: new URL('./assets/chat/expressions/04-reassuring.webp', import.meta.url).href, count: 3, duration: 340,
        blink: new URL('./assets/chat/expressions/04-reassuring-blink.webp', import.meta.url).href, blinkCount: 4 },
    curious: { url: new URL('./assets/chat/expressions/05-curious.webp', import.meta.url).href, count: 6, duration: 340,
        blink: new URL('./assets/chat/expressions/05-curious-blink.webp', import.meta.url).href, blinkCount: 6 },
    sleepy: { url: new URL('./assets/chat/expressions/06-sleepy.webp', import.meta.url).href, count: 5, duration: 340,
        blink: new URL('./assets/chat/expressions/06-sleepy-blink.webp', import.meta.url).href, blinkCount: 2 },
    shy: { url: new URL('./assets/chat/expressions/07-shy.webp', import.meta.url).href, count: 6, duration: 380 },
    thinking: { url: new URL('./assets/chat/expressions/08-puzzled.webp', import.meta.url).href, count: 6, duration: 380 },
    concerned: { url: new URL('./assets/chat/expressions/09-concerned.webp', import.meta.url).href, count: 6, duration: 380 },
    pout: { url: new URL('./assets/chat/expressions/10-pout.webp', import.meta.url).href, count: 6, duration: 380 },
    wink: { url: new URL('./assets/chat/expressions/11-wink.webp', import.meta.url).href, count: 6, duration: 240 },
    wave: { count: 4, duration: 500, frames: [ILLUSTRATION_BASE,
        new URL('./assets/chat/expressions/01-welcome-01.png', import.meta.url).href,
        new URL('./assets/chat/expressions/01-welcome-02.png', import.meta.url).href,
        new URL('./assets/chat/expressions/01-welcome.png', import.meta.url).href] },
    turn: { count: 4, duration: 500, frames: [ILLUSTRATION_BASE,
        new URL('./assets/chat/expressions/02-thinking-01.png', import.meta.url).href,
        new URL('./assets/chat/expressions/02-thinking-02.png', import.meta.url).href,
        new URL('./assets/chat/expressions/02-thinking.png', import.meta.url).href] }
};

// 状态切换从当前实际显示帧退回共同自然态，再走向新表情，不混合两张脸。
export class CompanionFrames {
    constructor() { this.current = { name: 'calm', index: 0 }; this.target = 'calm'; this.queue = []; }
    sample(now) {
        while (this.queue.length && this.queue[0].at <= now) {
            const { name, index } = this.queue.shift();
            this.current = { name, index };
        }
        return this.current;
    }
    select(name, now, instant = false) {
        if (!ILLUSTRATIONS[name]) name = 'calm';
        this.sample(now);
        if (!instant && name === this.target) return;
        this.target = name;
        this.queue = [];
        if (instant) { this.current = { name, index: ILLUSTRATIONS[name].count - 1 }; return; }
        let at = now;
        const previous = ILLUSTRATIONS[this.current.name];
        for (let index = this.current.index - 1; index >= 0; index--) {
            at += previous.duration / Math.max(1, previous.count - 1);
            this.queue.push({ name: this.current.name, index, at });
        }
        this.queue.push({ name, index: 0, at });
        for (let index = 1; index < ILLUSTRATIONS[name].count; index++) {
            at += ILLUSTRATIONS[name].duration / (ILLUSTRATIONS[name].count - 1);
            this.queue.push({ name, index, at });
        }
        this.sample(now);
    }
}
