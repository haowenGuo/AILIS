'use strict';

const fs = require('node:fs/promises');
const { CODEX_MODELS, PUBLIC_MODEL } = require('./cloud-models.cjs');

function unavailable() {
    return Object.assign(new Error('所选服务器模型未就绪，未切换到其他模型。'), { statusCode: 503 });
}

// Only the authenticated API can set _cloudModel. Endpoints and credentials never come from a turn.
async function resolveCloudRoute(fallback, model, env = process.env) {
    if (model == null) return fallback;
    if (model === PUBLIC_MODEL) {
        if (fallback.model !== PUBLIC_MODEL) throw unavailable();
        return fallback;
    }
    const enabled = (env.AILIS_CLOUD_CODEX_MODELS || '').split(',').map(key => key.trim());
    if (!CODEX_MODELS.includes(model) || !enabled.includes(model) || !env.AILIS_HOSTED_RUNTIME_INTERNAL_TOKEN ||
        env.AILIS_PLANS_ENABLED === '1' || !env.AILIS_CLOUD_CODEX_TOKEN_FILE) throw unavailable();

    const port = model === 'gpt-6.3-astra' ? env.AILIS_CLOUD_ASTRA_PORT : env.AILIS_CLOUD_LUNA_PORT;
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw unavailable();
    const baseUrl = `http://127.0.0.1:${Number(port)}/v1`;
    try {
        const apiKey = (await fs.readFile(env.AILIS_CLOUD_CODEX_TOKEN_FILE, 'utf8')).trim();
        if (!apiKey) throw unavailable();
        // Each existing native relay serves just one fixed model, irrespective of the POST body.
        const check = await fetch(baseUrl + '/models', {
            headers: { Authorization: 'Bearer ' + apiKey }, redirect: 'error', signal: AbortSignal.timeout(3000)
        });
        if (!check.ok) throw unavailable();
        const { data } = await check.json();
        if (!Array.isArray(data) || data.length !== 1 || data[0]?.id !== model) throw unavailable();
        return { ...fallback, provider: 'openai-compatible', baseUrl, model, apiKey };
    } catch {
        throw unavailable();
    }
}

module.exports = { resolveCloudRoute };
