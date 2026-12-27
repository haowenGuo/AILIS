export const CLOUD_MODELS = [
    { id: 'deepseek-flash', label: 'DeepSeek' },
    { id: 'gpt-6.3-astra', label: 'Astra' }
];

export function cloudModelId(value) {
    return CLOUD_MODELS.find(entry => entry.id === value)?.id || CLOUD_MODELS[0].id;
}

export function fillCloudModels(select, selected) {
    select.replaceChildren(...CLOUD_MODELS.map(({ id, label }) => new Option(label, id)));
    select.value = cloudModelId(selected);
}

// Only check restricted routes on explicit selection, never on opening a window.
export async function desktopCloudModelAccessError(id) {
    if (id === CLOUD_MODELS[0].id) return '';
    try {
        const plan = window.ailisDesktop.llm.chatGPTPlan;
        if (id === 'gpt-6.3-astra' && plan) {
            const result = await plan('select');
            if (result.cancelled) return '已取消登录，保留原模型。';
            return result.ok && result.model?.id === id ? '' : result.error || '当前 ChatGPT 账号未提供 Astra。';
        }
        const available = await window.ailisDesktop.llm.listCloudModels();
        if (Array.isArray(available)) {
            return available.includes(id) ? '' : '当前设备没有该模型的权限，已保留原选择。';
        }
    } catch {
        // Missing or unreachable server catalog is distinct from denied access.
    }
    return '无法确认服务器模型，已保留原选择。';
}

const WEB_MODEL_KEY = 'ailis.web.cloud-model.v1';

export async function listWebCloudModels(backend = location.origin) {
    if (new URL(backend, location.href).origin !== location.origin) return null;
    try {
        const response = await fetch('/api/llm/v1/models', {
            cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000)
        });
        const catalog = response.ok ? await response.json() : null;
        if (Array.isArray(catalog?.data)) return new Set(catalog.data.map(item => item.id));
    } catch {
        // Keep the public model available if the private catalog cannot be verified.
    }
    return null;
}

export async function webCloudModelAccessError(id, backend) {
    if (id === CLOUD_MODELS[0].id) return '';
    const allowed = await listWebCloudModels(backend);
    if (!allowed) return '无法确认服务器模型，已保留原选择。';
    return allowed.has(id) ? '' : '当前设备没有该模型的权限，已保留原选择。';
}

export function readWebCloudModel() {
    try { return cloudModelId(localStorage.getItem(WEB_MODEL_KEY)); }
    catch { return CLOUD_MODELS[0].id; }
}

// Old public gateways accepted unknown fields. Never submit a private choice
// to a server that cannot explicitly confirm it, including after a rollback.
export async function webAgentRequest(payload, baseUrl) {
    const cloudModel = readWebCloudModel();
    const headers = { accept: 'text/event-stream' };
    if (cloudModel !== CLOUD_MODELS[0].id) {
        const error = await webCloudModelAccessError(cloudModel, baseUrl);
        if (error) throw new Error(error);
        const csrf = document.cookie.split('; ').find(row => row.startsWith('ailis_csrf='));
        if (csrf) headers['x-csrf-token'] = decodeURIComponent(csrf.slice('ailis_csrf='.length));
    }
    return { method: 'POST', headers, body: JSON.stringify({ ...payload, cloudModel }) };
}

export function saveWebCloudModel(model) {
    localStorage.setItem(WEB_MODEL_KEY, cloudModelId(model));
    window.dispatchEvent(new Event('ailis:web-model-changed'));
}

export function watchWebCloudModel(sync) {
    window.addEventListener('ailis:web-model-changed', sync);
    window.addEventListener('storage', event => {
        if (event.key === WEB_MODEL_KEY || event.key === null) sync();
    });
}
