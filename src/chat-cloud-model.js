import { CLOUD_MODELS, cloudModelId, desktopCloudModelAccessError } from './cloud-models.js';
import { t } from './i18n.js';
import { installPlanControls } from './chatgpt-plan.js';

export function installChatCloudModel({ input, onChange, notify }) {
    const desktop = window.ailisDesktop;
    const picker = installCloudModelPicker({
        input, onChange, notify, translate: t,
        checkAccess: desktopCloudModelAccessError,
        onSelected: installPlanControls(),
        save: desktop?.savePreferences && (async id => {
            const saved = await desktop.savePreferences({ llmModel: id });
            return saved?.llmProvider === 'ailis-cloud' ? saved.llmModel : null;
        })
    });
    let provider, model;
    const browser = document.getElementById('open-web-chat-btn');
    browser.addEventListener('click', async () => {
        if (browser.disabled || browser.hidden) return;
        browser.disabled = true;
        try {
            if (!await desktop.llm.openAstraBrowser()) throw new Error();
        } catch {
            notify({ level: 'error', message: t('无法打开网页版，请检查设备授权或服务器连接。') });
        } finally {
            browser.disabled = false;
        }
    });
    function sync(preferences = {}) {
        provider = preferences.llmProvider ?? provider;
        model = preferences.llmModel ?? model;
        picker.sync(provider === 'ailis-cloud' ? cloudModelId(model) : null);
    }
    sync(desktop?.preferences);
    return { sync, setBusy: picker.setBusy, get pending() { return picker.pending; } };
}

export function installCloudModelPicker({ input, onChange, notify, translate, checkAccess, save, onSelected }) {
    const root = document.getElementById('chat-cloud-model');
    const trigger = document.getElementById('chat-model-btn');
    const name = document.getElementById('chat-model-name');
    const menu = document.getElementById('chat-model-menu');
    const floating = !root.contains(menu);
    let selected = '';
    let pending = null;

    const items = CLOUD_MODELS.map(({ id, label }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.model = id;
        button.setAttribute('role', 'menuitemradio');
        button.tabIndex = -1;
        button.textContent = label;
        button.addEventListener('click', () => select(id));
        menu.append(button);
        return button;
    });

    function positionMenu() {
        if (menu.hidden) return;
        // Clear the entire draft, but keep the options reachable with tall attachment previews.
        const anchor = root.getBoundingClientRect();
        const top = document.getElementById('composer').getBoundingClientRect().top;
        if (floating) {
            // The web chat dock scrolls and clips its children. Its menu lives on the page.
            const view = window.visualViewport;
            const left = view?.offsetLeft || 0;
            const right = left + (view?.width || window.innerWidth);
            menu.style.left = Math.max(left + 8, Math.min(anchor.right, right - 8) - menu.offsetWidth) + 'px';
            menu.style.top = Math.max((view?.offsetTop || 0) + 8, top - menu.offsetHeight - 8) + 'px';
        } else {
            menu.style.bottom = Math.min(anchor.bottom - top + 8, anchor.bottom - menu.offsetHeight - 8) + 'px';
        }
    }

    function toggle(open) {
        menu.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
        if (!open) return;
        positionMenu();
        items.find(item => item.dataset.model === selected)?.focus({ preventScroll: true });
    }

    function sync(next) {
        const confirmed = pending?.id === next;
        if (selected !== next) {
            // A control-panel change supersedes any outstanding access check.
            pending = null;
            toggle(false);
            selected = next;
            onSelected?.(next);
        }
        root.hidden = !next;
        if (!next) return;
        const model = CLOUD_MODELS.find(item => item.id === selected);
        name.textContent = model.label;
        trigger.dataset.compact = model.compact || model.label;
        menu.setAttribute('aria-label', translate('服务器模型'));
        menu.querySelector('.chat-model-heading').textContent = translate('AILIS 服务器');
        trigger.title = translate('服务器模型') + ': ' + model.label;
        trigger.setAttribute('aria-label', trigger.title);
        for (const item of items) {
            item.setAttribute('aria-checked', String(item.dataset.model === selected));
        }
        if (confirmed) notify({ message: trigger.title, durationMs: 2500 });
    }

    async function select(id) {
        if (items.find(item => item.dataset.model === id)?.getAttribute('aria-disabled') === 'true') return;
        toggle(false);
        if (floating && window.matchMedia('(pointer: coarse)').matches) trigger.focus({ preventScroll: true });
        else input.focus({ preventScroll: true });
        if (!selected || id === selected || pending || trigger.disabled) return;
        const request = { id };
        pending = request;
        onChange();
        try {
            const error = await checkAccess(id);
            if (pending !== request) return;
            if (error) return notify({ level: 'error', message: translate(error) });
            const saved = await save(id);
            if (pending !== request) return;
            if (saved !== id) return notify({ level: 'error', message: translate('模型切换失败，已保留原选择。') });
            sync(saved);
        } catch {
            if (pending === request) notify({ level: 'error', message: translate('模型切换失败，已保留原选择。') });
        } finally {
            if (pending === request) pending = null;
            onChange();
        }
    }

    trigger.addEventListener('click', () => toggle(menu.hidden));
    trigger.addEventListener('keydown', event => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        toggle(true);
    });
    menu.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            toggle(false);
            trigger.focus();
            return;
        }
        const visible = items.filter(item => !item.hidden);
        const i = visible.indexOf(document.activeElement);
        const n = visible.length;
        const target = { ArrowDown: (i + 1) % n, ArrowUp: (i + n - 1) % n, Home: 0, End: n - 1 }[event.key];
        if (Number.isInteger(target)) {
            event.preventDefault();
            visible[target].focus();
        }
    });
    const outside = target => !root.contains(target) && !menu.contains(target);
    document.addEventListener('pointerdown', event => {
        if (!menu.hidden && outside(event.target)) toggle(false);
    });
    const blur = event => {
        if (!menu.hidden && outside(event.relatedTarget)) toggle(false);
    };
    root.addEventListener('focusout', blur);
    if (floating) {
        menu.addEventListener('focusout', blur);
        new ResizeObserver(positionMenu).observe(menu);
        window.visualViewport?.addEventListener('resize', positionMenu);
        document.addEventListener('scroll', positionMenu, true);
    }
    window.addEventListener('resize', positionMenu);

    return {
        sync,
        get pending() { return Boolean(pending); },
        setBusy(busy) {
            trigger.disabled = busy || Boolean(pending) || !save;
            trigger.setAttribute('aria-busy', String(Boolean(pending)));
            if (trigger.disabled && !menu.hidden) toggle(false);
        }
    };
}
