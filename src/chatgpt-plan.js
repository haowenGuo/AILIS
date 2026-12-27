// Renderer receives only the connection state and the displayable model, never credentials.
export function installPlanControls() {
    const api = window.ailisDesktop?.llm;
    const settings = document.getElementById('chatgpt-account');
    const status = document.getElementById('chatgpt-feedback');
    const usage = document.getElementById('chatgpt-usage');
    const browser = document.getElementById('open-web-chat-btn');
    let selected, state = {}, revision = 0;
    function render() {
        const astra = selected === 'gpt-6.3-astra';
        const enabled = state.connected && state.model;
        if (browser) browser.hidden = !(astra && api?.openAstraBrowser && (!api.chatGPTPlan || state.legacy));
        if (usage) {
            usage.hidden = !astra || !enabled;
            usage.title = (state.model?.name || 'Astra') + ' · 查看和管理 ChatGPT 用量';
        }
        if (!settings || !api?.chatGPTPlan) return;
        settings.hidden = usage ? !selected : false;
        const label = state.pending ? '取消 ChatGPT 登录' : state.registered ? '管理 ChatGPT 账号' : '登录 ChatGPT';
        settings.querySelector('span').textContent = label;
        settings.title = state.connected ? state.model?.name || '当前账号未提供 Astra' : label;
        settings.toggleAttribute('data-oai-siwc-button', !state.registered && !state.pending);
    }
    async function refresh() {
        if (!api?.chatGPTPlan) return;
        const id = ++revision;
        const result = await api.chatGPTPlan('status').catch(() => null);
        if (id !== revision) return;
        if (result?.ok) state = result;
        render();
    }
    api?.onChatGPTChanged?.(refresh);
    settings?.addEventListener('click', async () => {
        if (!api?.chatGPTPlan) return;
        const result = await api.chatGPTPlan(state.pending ? 'cancel' : 'manage').catch(() => null);
        if (status) status.textContent = result?.ok ? '' : result?.error || '暂时无法连接 ChatGPT。';
        await refresh();
    });
    usage?.addEventListener('click', () => api.chatGPTPlan('usage'));
    void refresh();
    return id => { selected = id; render(); };
}
