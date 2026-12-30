// Run with Electron against pnpm build:desktop. No login, browser, account data or model requests.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { showButterDialog } = require('../electron/butter-dialog.cjs');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ailis-butter-test-'));
app.setPath('userData', temp);
app.whenReady().then(async () => {
    let external = 0;
    session.defaultSession.webRequest.onBeforeRequest((request, done) => {
        const cancel = /^https?:/.test(request.url);
        if (cancel) external++;
        done({ cancel });
    });
    const parent = new BrowserWindow({ show: false });
    await parent.loadURL('about:blank');
    const desktop = require('../electron/chatgpt-desktop.cjs');
    let handle;
    desktop.registerPlan({ ipcMain: { handle: (_, fn) => { handle = fn; } }, trusted: () => true,
        windows: () => [], hasLegacyGrant: () => false });
    const plan = desktop.getDesktopPlan();
    let logins = 0, logouts = 0;
    let state = {};
    plan.status = () => state;
    plan.login = async () => {
        logins++;
        state = { registered: true, connected: true, model: { name: 'GPT <Astra>' } };
        return { first: true };
    };
    plan.signOut = async () => { logouts++; return false; };
    const ask = () => handle({ sender: parent.webContents }, 'manage');
    async function view(name, count, click) {
        for (let i = 0; i < 150; ++i) {
            const prompt = parent.getChildWindows().find(w => w.isVisible());
            if (!prompt) { await wait(30); continue; }
            const wc = prompt.webContents;
            await wait(140);
            const info = await wc.executeJavaScript(`(() => {
                const d = document.querySelector('dialog');
                return { count: d.querySelectorAll('.butter-actions button').length,
                    isolated: !window.ailisDesktop && !window.require,
                    fit: d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 1,
                    text: d.innerText, focus: document.activeElement.innerText };
            })()`);
            assert.equal(info.count, count);
            assert.ok(info.isolated && info.fit, name);
            fs.writeFileSync(path.join(temp, name + '.png'), (await wc.capturePage()).toPNG());
            if (click === 'close') prompt.close();
            else if (click === 'escape') {
                wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
                wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
            } else if (click !== 'destroy') {
                await wc.executeJavaScript(`document.querySelectorAll('.butter-actions button')[${click}].click()`);
            }
            await wait(80);
            return info;
        }
        throw Error('Missing prompt: ' + name);
    }
    const first = ask();
    await view('login', 2, 'escape');
    assert.equal((await first).cancelled, true);
    assert.equal(logins, 0);
    const login = ask();
    await view('continue', 2, 0);
    await view('success', 1, 0);
    assert.ok((await login).connected);
    assert.equal(logins, 1);
    const account = ask();
    assert.match((await view('manage', 4, 'close')).text, /GPT <Astra>/);
    assert.equal((await account).cancelled, true);
    assert.equal(logouts, 0);
    const logout = ask();
    await view('sign-out', 4, 2);
    await view('revocation', 1, 0);
    await logout;
    assert.equal(logouts, 1);
    state = {registered:true};
    const again = ask();
    await view('reconnect', 3, 2);
    assert.equal((await again).cancelled, true);
    const options = { title: 'AILIS', message: '应用更新？', detail: '模拟说明'.repeat(400),
        buttons: ['取消', '应用并刷新'], cancelId: 0, defaultId: 0, primaryId: 1 };
    const update = showButterDialog(parent, options);
    assert.equal((await showButterDialog(parent, options)).response, 0);
    assert.equal((await view('update', 2, 'destroy')).focus, '取消');
    parent.destroy();
    assert.equal((await update).response, 0);
    assert.equal(external, 0);
    console.log(JSON.stringify({ ok: true, logins, logouts, external, temp }));
    app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
