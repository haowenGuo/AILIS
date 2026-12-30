'use strict';

// OpenAI Sign in with ChatGPT, open-source client flow. Secrets stay in Electron main.
const http = require('node:http');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { gptFailureDetails } = require('./ailis-provider-diagnostics.cjs');

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const ASTRA = 'gpt-6.3-astra';
const SCOPE = 'chatgpt.tokens.use.direct';
const LOGIN = '请从桌面对话框登录 ChatGPT，再使用 Astra。';
const random = () => randomBytes(32).toString('base64url');

class PlanError extends Error {
    constructor(message, code = 'chatgpt_plan', status, details) {
        super(message);
        this.code = code;
        this.status = status;
        if (details) this.details = details;
    }
}
function failure(error) {
    if (error instanceof PlanError) return { ok: false, code: error.code, error: error.message, status: error.status,
        ...(error.details ? {details: error.details} : {}) };
    if (error?.name === 'AbortError') return { ok: false, code: 'aborted', error: '已取消 ChatGPT 请求。' };
    if (error?.name === 'TimeoutError') return { ok: false, code: 'timeout', error: 'ChatGPT 请求超时，请重试。' };
    return { ok: false, code: 'provider_error', error: '无法连接 ChatGPT，请检查网络后重试。' };
}

function responseFailure(res, payload, event = 'http_error') {
    const details = gptFailureDetails(res, payload, event);
    const { code, errorType, param, incompleteReason } = details;
    const status = res.status >= 400 ? res.status : undefined;
    const matches = (...values) => values.includes(code) || values.includes(errorType);
    let message = 'ChatGPT 未完成回复，请稍后重试。';
    if (matches('subscription_sharing_usage_limit_exceeded', 'insufficient_quota', 'usage_limit_reached')) {
        message = 'ChatGPT 可用额度已达上限，请查看套餐用量。';
    } else if (status === 429 || matches('rate_limit_exceeded', 'rate_limit_error')) {
        message = 'ChatGPT 请求受到频率限制，请稍后重试。';
    } else if (status === 401 || status === 403 || matches('authentication_error', 'permission_denied', 'invalid_token')) {
        message = 'ChatGPT 未授权此请求，请检查账号或重新登录。';
    } else if (incompleteReason === 'max_output_tokens') {
        message = 'ChatGPT 本次回复达到输出长度上限，请分段处理。';
    } else if (incompleteReason === 'content_filter') {
        message = 'ChatGPT 本次回复被内容过滤中止。';
    } else if (matches('context_length_exceeded')) {
        message = 'ChatGPT 输入超过上下文上限，请缩短输入。';
    } else if (status === 400 || status === 422 || matches('invalid_request_error', 'invalid_function_parameters',
        'invalid_json_schema', 'invalid_value', 'unsupported_parameter', 'invalid_parameter')) {
        message = 'ChatGPT 拒绝了请求参数' + (param ? '（' + param + '）' : '') + '，请检查请求格式。';
    } else if (status >= 500 || matches('server_error', 'internal_server_error', 'overloaded_error')) {
        message = 'ChatGPT 服务暂时异常，请稍后重试。';
    } else if (status) message = 'ChatGPT 请求失败（HTTP ' + status + '）。';
    const reason = code || incompleteReason || errorType;
    return new PlanError(message + (reason ? ' [' + reason + ']' : ''),
        code || (event === 'response.incomplete' ? 'response_incomplete' : 'chatgpt_request'), status, details);
}

async function authorize(open, hostId, account, signal) {
    const state = random(), nonce = random(), verifier = random();
    let redirect, used = false;
    const { promise, resolve, reject } = Promise.withResolvers();
    const listener = http.createServer((req, res) => {
        const finish = (status, text) => {
            // Only fixed completion text. Never echo the URL, state, code or provider data.
            if (used && (status === 200 || status === 400)) {
                const nonce = random();
                res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
                    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
                    'Referrer-Policy': 'no-referrer' });
                const heading = status === 200 ? '已收到授权信息' : '未能完成登录';
                const next = status === 200 ? '请返回 AILIS 查看登录结果。现在可以关闭此页。' : '请返回 AILIS 重试，原来的模型选择已保留。';
                res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>AILIS · ChatGPT</title>
<style nonce="${nonce}">
body{margin:0;display:grid;min-height:100svh;place-items:center;color:#101931;background:radial-gradient(#1019311a 1px,transparent 1px) 0 0/18px 18px #fffef9;font:16px/1.6 system-ui,sans-serif}
main{width:min(440px,90vw);border:2px solid;border-radius:22px;box-shadow:0 4px,0 16px 42px #10193118;background:white;overflow:hidden}
header{background:linear-gradient(112deg,#ffcf24,#ffe26b 65%,#ffd340);padding:15px 24px;border-bottom:2px solid;font-weight:800;font-size:19px}
h1{margin:22px 24px 6px;font-size:21px}p{color:#495066;margin:0 24px 26px}
</style><main><header>AILIS ✦ · ChatGPT</header><h1>${heading}</h1><p>${next}</p></main></html>`);
                return;
            }
            res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
                'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer' });
            res.end(text);
        };
        if (used || req.method !== 'GET' || req.headers.host !== redirect.host ||
            req.url.split('?')[0] !== redirect.pathname) return finish(404, 'Not found');
        const params = new URL(req.url, redirect).searchParams;
        if (params.get('state') !== state) return finish(400, 'Invalid state');
        used = true;
        const client = params.get('client_id') || account?.client;
        if (params.has('error') || !params.get('code') || !client || client === 'dynamic_agent_client' ||
            (account && client !== account.client)) {
            finish(400, '授权未完成，请返回 AILIS。');
            reject(new PlanError('ChatGPT 授权未完成，已保留原选择。'));
            return;
        }
        finish(200, '授权信息已送达。请返回 AILIS 查看登录结果，可以关闭此页。');
        resolve({ code: params.get('code'), client, nonce, verifier, redirect: redirect.href });
    });
    const cancel = () => reject(signal.reason);
    try {
        await new Promise((ok, fail) => {
            listener.once('error', fail);
            listener.listen(0, '127.0.0.1', ok);
        });
        redirect = new URL('http://127.0.0.1:' + listener.address().port + '/auth/callback');
        const url = new URL('/api/accounts/authorize', ISSUER);
        url.search = new URLSearchParams({
            client_id: account?.client || 'dynamic_agent_client',
            ...(account ? {} : { agent_name_hint: 'AILIS' }),
            ext_agent_host_id: hostId, response_type: 'code', redirect_uri: redirect.href,
            scope: 'openid profile email offline_access resource.invoke ' + SCOPE,
            resource: RESOURCE, state, nonce, code_challenge_method: 'S256',
            code_challenge: createHash('sha256').update(verifier).digest('base64url')
        }).toString();
        signal.throwIfAborted();
        signal.addEventListener('abort', cancel, { once: true });
        Promise.resolve().then(() => open(url.href)).catch(reject);
        return await promise;
    } finally {
        signal.removeEventListener('abort', cancel);
        listener.close();
        listener.closeIdleConnections();
    }
}

function createPlan({ read, write, request, open, now = Date.now }) {
    let saved, active = new AbortController(), pending, renewing;
    function current() {
        if (saved) return saved;
        const existing = read();
        if (existing && (!existing.host || !Array.isArray(existing.accounts))) throw new PlanError('ChatGPT 本地登录记录无法读取。');
        saved = existing || {host: 'urn:uuid:' + randomUUID(), accounts: []};
        return saved;
    }
    function commit(next) {
        write(next);
        saved = next;
    }
    function forgetTokens() {
        active.abort();
        active = new AbortController();
        const { tokens, model, ...rest } = current();
        saved = rest;
        commit(rest);
    }
    function status() {
        const state = current();
        return { registered: Boolean(state.client), connected: Boolean(state.tokens),
            model: state.model || null, pending: Boolean(pending) };
    }
    async function send(url, init = {}, timeout = 15000) {
        const signal = AbortSignal.any([active.signal, init.signal, timeout && AbortSignal.timeout(timeout)].filter(Boolean));
        return request(url, { ...init, signal, credentials: 'omit', redirect: 'error', cache: 'no-store' });
    }
    async function exchange(fields, signal) {
        const res = await send(ISSUER + '/api/accounts/oauth/token', {
            method: 'POST', signal, headers: {'content-type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({ ...fields, resource: RESOURCE }).toString()
        });
        const data = await res.json().catch(() => ({}));
        signal.throwIfAborted();
        const rotating = fields.grant_type === 'refresh_token';
        if (!res.ok) {
            if (rotating && ['invalid_grant','invalid_refresh_token','token_expired','refresh_token_expired',
                'refresh_token_invalidated','refresh_token_reused'].includes(data.error)) {
                forgetTokens();
                throw new PlanError(LOGIN, 'needs_config', res.status, gptFailureDetails(res, data, 'refresh_failed'));
            }
            throw new PlanError('ChatGPT 授权未完成，请重新登录。', 'chatgpt_auth', res.status,
                gptFailureDetails(res, data, 'authorization_failed'));
        }
        const scopes = (data.scope ?? (rotating ? current().tokens.scope : '')).split(/\s+/);
        if (!scopes.includes(SCOPE) || !scopes.includes('resource.invoke')) {
            if (rotating) forgetTokens();
            throw new PlanError('未获得 ChatGPT 套餐使用权限，请重新授权。');
        }
        if (!data.access_token || !data.refresh_token || !(Number(data.expires_in) > 0) ||
            data.token_type?.toLowerCase() !== 'bearer') throw new PlanError('ChatGPT 返回的授权不完整。');
        return { access: data.access_token, refresh: data.refresh_token, id: data.id_token,
            scope: scopes.join(' '), expires: now() + Number(data.expires_in) * 1000 };
    }
    async function verify(tokens, attempt, signal) {
        const { createLocalJWKSet, jwtVerify } = await import('jose');
        const keys = await send(ISSUER + '/.well-known/jwks.json', { signal });
        if (!keys.ok) throw new PlanError('暂时无法验证 ChatGPT 身份，请稍后重试。');
        try {
            const { payload } = await jwtVerify(tokens.id, createLocalJWKSet(await keys.json()), {
                algorithms: ['RS256'], issuer: ISSUER, audience: attempt.client,
                requiredClaims: ['sub','exp','nonce']
            });
            if (!payload.sub || payload.nonce !== attempt.nonce || (payload.azp && payload.azp !== attempt.client)) throw Error();
            return payload.sub;
        } catch { throw new PlanError('ChatGPT 身份校验失败，已保留原账号。'); }
    }
    async function discover(tokens, signal) {
        const res = await send(RESOURCE + '/models', { signal, headers: { Authorization: 'Bearer ' + tokens.access } });
        if (!res.ok) throw new PlanError('无法获取 ChatGPT 模型列表，请稍后重试。', 'chatgpt_catalog', res.status,
            gptFailureDetails(res, await res.json().catch(() => null), 'catalog_failed'));
        const catalog = await res.json();
        if (!Array.isArray(catalog.models)) throw new PlanError('ChatGPT 模型列表格式异常。');
        const match = catalog.models.find(item => item.visibility === 'list' && item.slug === ASTRA);
        return match ? { id: ASTRA, name: match.display_name || 'Astra' } : null;
    }
    async function connect(newAccount, signal) {
        const initial = current();
        const account = !newAccount && initial.accounts.find(a => a.client === initial.client);
        if (!initial.client) commit(initial);
        const attempt = await authorize(open, initial.host, account, signal);
        const tokens = await exchange({ grant_type:'authorization_code', code:attempt.code,
            client_id:attempt.client, redirect_uri:attempt.redirect, code_verifier:attempt.verifier }, signal);
        const subject = await verify(tokens, attempt, signal);
        const known = initial.accounts.find(a => a.client === attempt.client);
        if (known && known.subject !== subject) throw new PlanError('ChatGPT 账号不匹配，请使用原账号登录。');
        const model = await discover(tokens, signal);
        signal.throwIfAborted();
        const accounts = known ? initial.accounts : [...initial.accounts, { client:attempt.client, subject }];
        if (!model && initial.model) throw new PlanError('新账号没有可用的 Astra，已保留原账号。');
        const first = !initial.welcomed;
        commit({ host: initial.host, accounts, client: attempt.client, model, tokens, welcomed: true });
        return { ...status(), first };
    }
    async function login(newAccount = false) {
        if (pending) return pending.promise;
        if (renewing) await renewing;
        if (pending) return pending.promise;
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
        const promise = connect(newAccount, signal).finally(() => { pending = null; });
        pending = { controller, promise };
        return promise;
    }
    async function refresh(stale) {
        if (renewing) return renewing;
        const {tokens, client} = current();
        if (!tokens) throw new PlanError(LOGIN, 'needs_config');
        if (tokens !== stale) return tokens;
        const signal = active.signal;
        renewing = exchange({grant_type:'refresh_token', client_id:client, refresh_token:tokens.refresh}, signal)
            .then(next => {
                signal.throwIfAborted();
                if (current().tokens !== tokens) throw new PlanError(LOGIN);
                const replacement = {...next, id:tokens.id};
                commit({...current(), tokens:replacement});
                return replacement;
            }).finally(() => { renewing = null; });
        return renewing;
    }
    async function readyTokens() {
        const {tokens} = current();
        if (!tokens) throw new PlanError(LOGIN, 'needs_config');
        return tokens.expires <= now() + 60000 ? refresh(tokens) : tokens;
    }
    async function catalog() {
        const tokens = await readyTokens();
        const signal = active.signal;
        const model = await discover(tokens, signal);
        signal.throwIfAborted();
        if (tokens !== current().tokens) throw new PlanError(LOGIN);
        commit({...current(), model});
        return model;
    }
    async function responses(body, signal, requestId = randomUUID()) {
        const identity = active.signal;
        const tokens = await readyTokens();
        identity.throwIfAborted();
        if (!current().model || body.model !== ASTRA) throw new PlanError('当前 ChatGPT 账号没有可用的 Astra，请选择 DeepSeek。');
        const post = token => send(RESOURCE + '/responses', { method:'POST', signal:AbortSignal.any([identity, signal].filter(Boolean)),
            headers: { Authorization:'Bearer ' + token.access, 'Content-Type':'application/json', Accept:'text/event-stream',
                'X-Client-Request-Id':requestId },
            body:JSON.stringify(body) }, 0);
        let res = await post(tokens);
        if (res.status === 401) {
            identity.throwIfAborted();
            await res.body?.cancel();
            res = await post(await refresh(tokens));
        }
        if (!res.ok) throw responseFailure(res, await res.json().catch(() => null));
        return res;
    }
    async function signOut() {
        pending?.controller.abort();
        await renewing?.catch(() => {});
        const {tokens, client} = current();
        forgetTokens();
        if (!tokens) return true;
        for (let i = 0; i < 2; i++) {
            try {
                const res = await send(ISSUER + '/api/accounts/oauth/revoke', {method:'POST',
                    headers:{'content-type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({
                        client_id:client, token:tokens.refresh, token_type_hint:'refresh_token'
                    }).toString()}, 5000);
                if (res.ok) return true;
                if (res.status < 500) break;
            } catch {}
            await delay(300);
        }
        return false;
    }
    return {status, login, catalog, responses, signOut, cancel: () => pending?.controller.abort()};
}

module.exports = { ASTRA, createPlan, PlanError, failure, responseFailure };
