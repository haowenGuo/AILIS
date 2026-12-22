'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();

function billingEnabled() {
    return process.env.AILIS_PLANS_ENABLED === '1';
}

function billingSettings(fallback, payload) {
    if (!billingEnabled()) return { ...fallback };
    const ticket = payload?._billing?.ticket || context.getStore()?.ticket;
    if (typeof ticket !== 'string' || ticket.length > 4096 || !ticket.includes('.')) {
        throw new Error('本次任务缺少账号额度授权，请重新登录。');
    }
    return {
        ...fallback,
        provider: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:8000/internal/billing',
        apiKey: ticket,
        model: 'deepseek-flash'
    };
}

function withBilling(payload, operation) {
    if (!billingEnabled()) return operation();
    billingSettings({}, payload);
    return context.run({ ticket: payload._billing.ticket }, operation);
}

module.exports = { billingSettings, withBilling };
