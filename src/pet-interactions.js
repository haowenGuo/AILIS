const DOUBLE_CLICK_MS = 320;
const DRAG_DISTANCE = 4;

export function installPetInteractions(root, actor, hitTest, host = window) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const desktop = host.ailisDesktop;
    let press = null, pending = null;
    function clearTap() {
        if (pending) host.clearTimeout(pending.timer);
        if (pending?.hit) actor.endContact?.();
        pending = null;
    }
    function finishPress() {
        if (!press) return;
        press = null;
        actor.pressed = false;
        desktop?.endDragPetWindow?.();
    }
    function cancel() {
        clearTap();
        finishPress();
    }
    const position = e => ({ x: e.screenX, y: e.screenY, localX: e.clientX, localY: e.clientY });
    const distance = (e, p) => Math.max(
        Math.abs(e.screenX - p.x) + Math.abs(e.screenY - p.y),
        Math.abs(e.clientX - p.localX) + Math.abs(e.clientY - p.localY)
    );
    root.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.isPrimary === false || press ||
            e.target.closest?.('.avatar-dialogue-bubble')) return;
        // Reserve a possible double click at the second down, even when
        // release falls just outside the interval. Dragging still wins.
        const double = pending && distance(e, pending) <= 10 && pending.type === e.pointerType;
        clearTap();
        // Don't turn a press during a reaction into a queued tap if the
        // reaction ends before release. Drag and double-click still work.
        press = { id: e.pointerId, ...position(e), moved: false, double, canTap: actor.available() };
        actor.pressed = true;
        desktop?.beginDragPetWindow?.();
        root.setPointerCapture?.(e.pointerId);
    }, options);
    root.addEventListener('pointermove', e => {
        if (press?.id !== e.pointerId) return;
        if (distance(e, press) > DRAG_DISTANCE) press.moved = true;
        if (press.moved) desktop?.dragPetWindow?.();
    }, options);
    root.addEventListener('pointerup', e => {
        if (press?.id !== e.pointerId) return;
        const start = press;
        finishPress();
        if (start.moved || distance(e, start) > DRAG_DISTANCE) return;
        if (start.double) {
            void desktop?.showChatWindow?.();
            return;
        }
        // Resolve before waiting: the hand or head can move during the delay.
        const hit = start.canTap && actor.available() ? hitTest(e.clientX, e.clientY) : null;
        // A brief eye reaction can precede single-click confirmation. It
        // takes no motion slot and is dropped on double-click or cancellation.
        if (hit) actor.contact?.(hit.part, hit.side);
        const timer = host.setTimeout(() => {
            pending = null;
            if (hit) {
                if (!actor.tap(hit.part, hit.side)) actor.endContact?.();
            }
        }, DOUBLE_CLICK_MS);
        pending = { timer, hit, ...position(e), type: e.pointerType };
    }, options);
    for (const type of ['lostpointercapture', 'pointercancel']) {
        root.addEventListener(type, e => {
            if (press?.id === e.pointerId) cancel();
        }, options);
    }
    root.addEventListener('contextmenu', e => {
        e.preventDefault();
        cancel();
        void desktop?.showControlMenu?.();
    }, options);
    host.addEventListener('blur', cancel, options);
    return () => {
        cancel();
        listeners.abort();
    };
}
