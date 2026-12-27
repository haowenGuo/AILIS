import { AVATAR_SPEECH_EVENT_NAME } from '../avatar-dialogue-bubble.js';

export function liveFeedback(getAvatar, chat) {
    let timer, busy = false;
    const bubble = (phase, text) => window.dispatchEvent(new CustomEvent(AVATAR_SPEECH_EVENT_NAME, {
        detail: {id:'live-chip', phase, text}
    }));
    function clear() {
        if (timer) bubble('end');
        clearTimeout(timer);
        timer = null;
    }
    return {
        get busy() {return busy;},
        update({phase, text}) {
            clear();
            const wasBusy = busy;
            busy = !chat.isBusy && ['listening','thinking'].includes(phase);
            if (chat.isBusy) return;
            if (busy || wasBusy) getAvatar().setAvatarActivity?.(busy ? phase : 'idle');
            if (phase === 'result' && text) {
                bubble('start', text);
                timer = setTimeout(clear, Math.min(12000, 2800 + text.length * 85));
            }
        }
    };
}
