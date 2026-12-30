import { applyI18n, setUiLanguage, t } from './i18n.js';

const api = window.ailisQuickControls;
const speech = document.getElementById('quick-speech');
const scale = document.getElementById('quick-scale');
const language = document.getElementById('quick-language');
const status = document.getElementById('quick-status');
let busy = false;

function render(state) {
    if (!state) return;
    setUiLanguage(state.uiLanguage);
    applyI18n(document, { skipSelectors: ['#quick-speech', '#quick-scale', '#quick-language', '#quick-status'] });
    for (const [select, group] of [[speech, state.speech], [scale, state.scale], [language, state.language]]) {
        select.replaceChildren(...group.options.map(item => {
            const option = document.createElement('option'); option.value = item.value; option.textContent = item.label; return option;
        }));
        select.value = String(group.value);
    }
    if (!busy && status.dataset.error !== 'true') status.textContent = t('选择后立即生效');
}

async function apply(action) {
    if (busy) return;
    busy = true; status.dataset.error = 'false'; status.textContent = t('正在应用…');
    status.setAttribute('aria-busy', 'true');
    const focused = document.activeElement;
    document.querySelectorAll('[data-action], #quick-speech, select').forEach(el => el.disabled = true);
    try {
        const result = await api.apply(action);
        render(result.state);
        if (!result.ok) throw new Error(result.error);
        status.textContent = t('已应用');
    } catch (error) { status.textContent = error.message; status.dataset.error = 'true'; }
    finally {
        busy = false;
        status.removeAttribute('aria-busy');
        document.querySelectorAll('[data-action], #quick-speech, select').forEach(el => el.disabled = false);
        if (document.activeElement === document.body && document.hasFocus()) focused?.focus({ preventScroll: true });
    }
}

document.querySelectorAll('[data-action]').forEach(el => el.addEventListener('click', () => apply({ id: el.dataset.action })));
speech.addEventListener('change', () => apply({ id: 'speech', value: speech.value }));
scale.addEventListener('change', () => apply({ id: 'scale', value: Number(scale.value) }));
language.addEventListener('change', () => apply({ id: 'language', value: language.value }));
document.getElementById('dismiss').addEventListener('click', () => api.hide());
document.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); api.hide(); } });
api.onState(render);
api.onFocus(() => {
    if (!busy) {
        status.textContent = t('选择后立即生效');
        status.dataset.error = 'false';
    }
    document.querySelector('.quick-body').scrollTop = 0;
    document.getElementById('quick-chat').focus({ preventScroll: true, focusVisible: false });
});
api.getState().then(render).catch(error => { status.textContent = error.message; status.dataset.error = 'true'; });
