'use strict';

const CODEX_MODELS = Object.freeze(['gpt-6.3-astra', 'gpt-6-luna']);
const PUBLIC_MODEL = 'deepseek-flash';

function normalizeCloudModel(value) {
    return value === PUBLIC_MODEL || CODEX_MODELS.includes(value) ? value : 'ailis-cloud';
}

module.exports = { CODEX_MODELS, PUBLIC_MODEL, normalizeCloudModel };
