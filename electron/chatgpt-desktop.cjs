'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createPlan, failure, PlanError } = require('./chatgpt-plan.cjs');

let client;
function getDesktopPlan() { return client; }

function encryptedFile(app, safeStorage) {
    const file = path.join(app.getPath('userData'), 'chatgpt-plan.enc');
    function check() {
        if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
            throw new PlanError('系统凭据存储不可用，请先启用系统钥匙串。');
        }
    }
    return {
        read() {
            if (!fs.existsSync(file)) return null;
            check();
            try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); }
            catch { throw new PlanError('无法解密 ChatGPT 登录记录，请检查当前系统账号。'); }
        },
        write(state) {
            check();
            const temp = file + '.' + randomUUID();
            try {
                fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(state)), { flag: 'wx', mode: 0o600 });
                fs.renameSync(temp, file);
            } catch {
                fs.rmSync(temp, {force:true});
                throw new PlanError('无法保存 ChatGPT 登录状态，请检查本机存储。');
            }
        }
    };
}

function registerPlan({ ipcMain, trusted, windows, hasLegacyGrant }) {
    const { app, net, safeStorage, shell, BrowserWindow } = require('electron');
    const { showButterDialog } = require('./butter-dialog.cjs');
    client = createPlan({ ...encryptedFile(app, safeStorage),
        request: (url, init) => net.fetch(url, init),
        open: url => shell.openExternal(url) });
    const info = () => {
        const status = client.status();
        return { ...status, legacy: !status.registered && hasLegacyGrant() };
    };
    const changed = () => {
        for (const window of windows()) {
            if (window && !window.isDestroyed()) window.webContents.send('ailis:chatgpt-updated');
        }
    };
    let busy = false;
    ipcMain.handle('ailis:chatgpt-plan', async (event, action) => {
        if (!trusted(event)) return failure(new PlanError('请在 AILIS 桌面版操作。'));
        const window = BrowserWindow.fromWebContents(event.sender);
        const ask = async (message, detail, buttons, dangerId) => (await showButterDialog(window, {
            title: 'AILIS · ChatGPT', message, detail, buttons, primaryId: 0, dangerId,
            cancelId: buttons.length - 1, defaultId: 0
        })).response;
        try {
            if (action === 'usage') {
                await shell.openExternal('https://chatgpt.com/settings/usage');
                return {ok:true};
            }
            const state = info();
            if (action === 'status') return {ok:true, ...state};
            if (action === 'cancel') { client.cancel(); return {ok:true}; }
            if (!['manage','select'].includes(action) || busy) return failure(new PlanError('ChatGPT 授权正在进行中。'));
            busy = true;
            try {
                if (action === 'select' && state.connected) {
                    if (!state.model) await client.catalog();
                } else {
                    let another = false;
                    if (state.registered) {
                        const title = state.connected ? '已连接 ChatGPT' : '重新登录 ChatGPT';
                        const buttons = state.connected ? ['重新授权','管理用量','退出登录','关闭'] :
                            ['Continue with ChatGPT', '使用其他账号', '取消'];
                        const choice = await ask(title, state.connected
                            ? (state.model?.name || '当前账号未提供 Astra') + ' · 使用自己的 ChatGPT 套餐。'
                            : '使用原来的 ChatGPT 账号，或登录其他账号。', buttons, state.connected ? 2 : undefined);
                        if (state.connected && choice === 1) {
                            await shell.openExternal('https://chatgpt.com/settings/usage');
                            return {ok:true,...state};
                        }
                        if (state.connected && choice === 2) {
                            const revoked = await client.signOut();
                            if (!revoked) await ask('已在本机退出', '未能确认远程撤销，请到 ChatGPT 设置中断开 AILIS。', ['知道了']);
                            return {ok:true,...info()};
                        }
                        if (choice === buttons.length - 1) return {ok:true, cancelled:true, ...state};
                        another = !state.connected && choice === 1;
                    } else {
                        const choice = await ask('使用你的 ChatGPT 套餐',
                            'AILIS 将打开系统浏览器，登录后 Astra 的对话和任务请求将直接发送给 OpenAI，使用你的套餐或点数。无需填写 API Key。' +
                            (state.legacy ? ' 登录成功后将替代这台设备原有的 Astra 线路。' : ''),
                            ['Continue with ChatGPT','取消']);
                        if (choice !== 0) return {ok:true, cancelled:true, ...state};
                    }
                    const login = client.login(another);
                    changed();
                    const result = await login;
                    if (result.first) await ask('已连接你的 ChatGPT 套餐',
                        '选择 Astra 后，符合条件的请求将使用你的 ChatGPT 套餐。你可以在 ChatGPT 设置中管理用量。DeepSeek 不受影响。', ['知道了']);
                }
                const result = info();
                if (!result.model) return failure(new PlanError('当前账号未提供 Astra，未切换模型。你可以在「更多」中更换账号。'));
                return { ok:true, ...result };
            } finally {
                busy = false;
                changed();
            }
        } catch (error) { return failure(error); }
    });
    app.once('before-quit', () => client.cancel());
}

module.exports = { getDesktopPlan, registerPlan, encryptedFile };
