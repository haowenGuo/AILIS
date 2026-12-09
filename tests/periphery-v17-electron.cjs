// Test-owned Electron bootstrap. No app flag, DevTools endpoint, IPC stub or host import.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { EventEmitter } = require('node:events');
const Module = require('node:module');
const electron = require('electron');
const { app, BrowserWindow, session } = electron;

const phase = process.env.PERIPHERY_SMOKE_PHASE;
const tmp = fs.realpathSync.native(process.cwd());
assert.ok(['clean', 'relaunch'].includes(phase) && path.basename(tmp).startsWith('ailis-periphery-v17-')
    && fs.realpathSync.native(process.env.HOME) === path.join(tmp, 'HOME'), 'Use the Node smoke launcher');
const product = path.join(tmp, 'product');
const profile = path.join(tmp, 'userData');
const editable = path.join(profile, 'workspace', 'outer', 'application');
assert.equal(fs.existsSync(profile), phase === 'relaunch', 'Unexpected starting profile');
app.setAppPath(product);
for (const [key, dir] of Object.entries({ userData: profile, sessionData: profile,
    appData: path.join(tmp, 'APPDATA'), crashDumps: path.join(tmp, 'crashes'), logs: path.join(tmp, 'logs') })) {
    fs.mkdirSync(dir, { recursive: true });
    app.setPath(key, dir);
}
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('autoplay-policy', 'user-gesture-required');
const offline = s => s.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_request, reply) => reply({ cancel: true }));
app.on('session-created', offline);
app.whenReady().then(() => offline(session.defaultSession));
app.on('web-contents-created', (_event, wc) => {
    wc.on('did-fail-load', (_e, code, reason, url) => console.error('Navigation failed:', code, reason, url));
});

// Production startup normally schedules provider checks and local voice workers.
// Neither providers, local daemons nor optional executables are part of this test.
const denied = () => { throw Error('External I/O disabled in periphery acceptance'); };
const net = require('node:net');
net.Socket.prototype.connect = denied;
globalThis.fetch = async () => denied();
const cp = require('node:child_process');
for (const method of ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']) cp[method] = denied;
Module.syncBuiltinESMExports();

// Use actual native windows and webContents, but never present windows or a tray.
// Keep their original preload, isolation, protocol handling, IPC and navigation.
const HiddenWindow = new Proxy(BrowserWindow, {
    construct(Target, [options = {}]) {
        const w = new Target({ ...options, show: false, skipTaskbar: true, focusable: false,
            webPreferences: { ...options.webPreferences, backgroundThrottling: false } });
        w.show = w.showInactive = w.focus = () => {};
        return w;
    }
});
class QuietTray extends EventEmitter { setContextMenu() {} setToolTip() {} }
const facade = new Proxy(electron, { get(target, key) {
    if (key === 'BrowserWindow') return HiddenWindow;
    if (key === 'Tray') return QuietTray;
    return target[key];
} });
const load = Module._load;
Module._load = function (id, ...rest) {
    return id === 'electron' || id === 'electron/main' ? facade : load.call(this, id, ...rest);
};
electron.dialog.showErrorBox = (title, detail) => fail(Error(title + ': ' + detail));
const messages = [];
for (const level of ['log', 'warn', 'error']) {
    const output = console[level];
    console[level] = (...args) => {
        const line = args.map(String).join(' ');
        if (line.includes('[periphery]')) messages.push(line);
        output(...args);
    };
}
function fail(error) {
    console.error('PERIPHERY_V17_FAIL', phase, error?.stack || error, messages.slice(-5));
    app.exit(1);
}
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
setTimeout(() => fail(Error('Electron test deadline exceeded')), 118000).unref();

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(label, fn, timeout = 18000) {
    const end = Date.now() + timeout;
    do {
        const value = await fn();
        if (value) return value;
        await pause(100);
    } while (Date.now() < end);
    throw Error('Timed out: ' + label);
}
const js = (contents, expr) => contents.executeJavaScript(expr);
async function page(file) {
    const url = pathToFileURL(path.join(product, file)).href;
    return until(file, () => electron.webContents.getAllWebContents().find(w =>
        w.getURL() === url && !w.isLoadingMainFrame()));
}

// The fixture is just a hidden lifecycle witness. No page or app implementation
// is loaded by the test in the renderer, and it never dispatches host callbacks.
function probe(version, failChat = false) {
    return `import type { Context } from './context';
export function mount(ctx: Context) {
    const el = document.createElement('i');
    el.hidden = true;
    el.dataset.peripheryProbe = ctx.role + ':${version}';
    const ping = () => document.documentElement.dataset.peripheryHits =
        String(Number(document.documentElement.dataset.peripheryHits || 0) + 1);
    ctx.onDispose(() => { el.remove(); document.removeEventListener('periphery-test-ping', ping); });
    ctx.onActivate(() => {
        document.body.append(el);
        document.addEventListener('periphery-test-ping', ping);
        ${failChat ? "if (ctx.role === 'chat') throw Error('V17_REJECT_CANDIDATE');" : ''}
    });
}
`;
}
const markers = 'Array.from(document.querySelectorAll("[data-periphery-probe]"), el => el.dataset.peripheryProbe)';
async function verifyRoles(windows, ui, service) {
    for (const [role, w] of Object.entries(windows)) {
        const expected = role + ':' + (role === 'service' ? service : ui);
        await until(expected, async () => {
            const got = await js(w, markers);
            return got.length === 1 && got[0] === expected;
        });
        assert.equal(await js(w, `(() => {
            document.documentElement.dataset.peripheryHits = '0';
            document.dispatchEvent(new Event('periphery-test-ping'));
            return Number(document.documentElement.dataset.peripheryHits);
        })()`), 1, expected + ': leaked or inactive listener');
        assert.ok(!BrowserWindow.fromWebContents(w)?.isVisible());
        assert.deepEqual(electron.webContents.getAllWebContents().filter(other => other.getURL() === w.getURL())
            .map(other => other.id), [w.id], expected + ': duplicate product document');
    }
}
const draft = 'R12 unsent draft - keep this selection';
async function exercise() {
    const chat = await page('dist/chat.html');
    BrowserWindow.fromWebContents(chat).setSize(1200, 780);
    await until('native R12 chat, preload and Live2D canvas', () => js(chat,
        `Boolean(window.ailisDesktop && document.querySelector('#message-input') &&
            document.querySelector('#companion-scene')?.dataset.ready === 'true' &&
            document.querySelectorAll('#companion-avatar canvas').length === 1)`), 35000);
    await js(chat, 'window.ailisDesktop.showControlPanel().then(() => true)');
    const windows = { chat, pet: await page('dist/pet.html'), control: await page('dist/control.html') };
    if (phase === 'relaunch') {
        windows.service = await page('electron/periphery/service.html');
        await verifyRoles(windows, 'final', 'worker');
        return;
    }

    const file = name => path.join(editable, name);
    const edit = (name, text) => {
        const target = file(name);
        const stat = fs.lstatSync(target);
        assert.ok(stat.isFile() && stat.nlink === 1 && fs.realpathSync.native(target) === target,
            'Refusing to edit redirected or shared source: ' + target);
        fs.writeFileSync(target, text);
    };
    for (const name of ['main.ts', 'service.ts']) {
        assert.deepEqual(fs.readFileSync(file(name)), fs.readFileSync(path.join(product, 'outer/application', name)),
            'Clean launch must seed the unmodified factory ' + name);
    }
    for (const w of Object.values(windows)) assert.deepEqual(await js(w, markers), []);
    let navigations = 0;
    for (const w of Object.values(windows)) w.on('did-navigate', () => navigations++);
    await js(chat, `(() => {
        const input = document.querySelector('#message-input');
        window.__v17Native = { input, canvas: document.querySelector('#companion-avatar canvas') };
        input.focus();
    })()`);
    await chat.insertText(draft);
    await js(chat, 'window.__v17Native.input.setSelectionRange(4, 10)');
    async function nativeIntact() {
        const actual = await js(chat, `(() => {
            const s = window.__v17Native, i = document.querySelector('#message-input');
            return [s?.input === i, s?.canvas === document.querySelector('#companion-avatar canvas'),
                i.value, i.selectionStart, i.selectionEnd, document.querySelector('#companion-scene').dataset.ready];
        })()`);
        assert.deepEqual(actual, [true, true, draft, 4, 10, 'true']);
        assert.equal(navigations, 0, 'A live edit navigated a product window');
    }
    await nativeIntact();
    for (const version of ['one', 'two']) {
        edit('main.ts', probe(version));
        await verifyRoles(windows, version, 'worker');
        await nativeIntact();
    }
    let before = messages.length;
    edit('main.ts', probe('broken') + '\nconst invalid: V17_UNKNOWN_TYPE = 0;\n');
    await until('host rejected invalid TypeScript', () => messages.slice(before).some(m => m.includes('V17_UNKNOWN_TYPE')));
    await verifyRoles(windows, 'two', 'worker');
    await nativeIntact();
    before = messages.length;
    edit('main.ts', probe('invalid', true));
    await until('host rejected the invalid activation', () => messages.slice(before).some(m => m.includes('V17_REJECT_CANDIDATE')));
    await verifyRoles(windows, 'two', 'worker');
    await nativeIntact();
    edit('main.ts', probe('final'));
    await verifyRoles(windows, 'final', 'worker');
    await nativeIntact();
    console.log('R12_UI_PASS: two hot revisions, compile rejection, activation rollback and recovery; original draft and canvas intact');
    windows.service = await page('electron/periphery/service.html');
    assert.deepEqual(await js(windows.service, markers), []);
    windows.service.on('did-navigate', () => navigations++);
    edit('service.ts', probe('worker'));
    await verifyRoles(windows, 'final', 'worker');
    await nativeIntact();
}

require(path.join(product, 'electron/main.cjs'));
app.whenReady().then(exercise).then(() => {
    console.log('PERIPHERY_V17_PASS ' + phase);
    app.quit();
}).catch(fail);
