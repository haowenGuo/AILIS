"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validatePresentation = validatePresentation;
function validatePresentation(value) {
    if (!value || typeof value !== 'object')
        throw new Error('Invalid native presentation');
    const result = {};
    for (const name of ['pet', 'chat', 'control', 'agentLab']) {
        const row = value[name];
        if (!row || typeof row !== 'object')
            throw new Error(`Missing window presentation: ${name}`);
        const data = row;
        if (Object.keys(data).some(key => !['title', 'backgroundColor', 'resizable', 'alwaysOnTop'].includes(key))
            || typeof data.title !== 'string' || !data.title || data.title.length > 100
            || typeof data.backgroundColor !== 'string' || !/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(data.backgroundColor)
            || typeof data.resizable !== 'boolean' || typeof data.alwaysOnTop !== 'boolean')
            throw new Error(`Invalid window presentation: ${name}`);
        result[name] = data;
    }
    return result;
}
