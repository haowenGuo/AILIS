'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {openApplication} = require('./runtime.cjs');

const files = ['main.ts', 'service.ts', 'context.ts', 'README.md'];
const receipt = 'ailis-editable-periphery-v1\n';

function directory(parent, name) {
    const dest = path.join(parent, name);
    if (!fs.existsSync(dest)) fs.mkdirSync(dest);
    if (!fs.lstatSync(dest).isDirectory() || fs.realpathSync.native(dest) !== dest)
        throw Error('Expected a local directory: ' + dest);
    return dest;
}

function seedApplication(userData, factory) {
    const profile = fs.realpathSync.native(userData);
    const outer = directory(directory(profile, 'workspace'), 'outer');
    const root = path.join(outer, 'application');
    const marker = path.join(profile, 'periphery-v1.owner');
    if (fs.existsSync(marker)) {
        if (!fs.lstatSync(marker).isFile() || fs.readFileSync(marker, 'utf8') !== receipt)
            throw Error('Invalid editable periphery receipt: ' + marker);
        if (!fs.lstatSync(root).isDirectory() || fs.realpathSync.native(root) !== root)
            throw Error('Editable periphery moved or redirected: ' + root);
        return root;
    }
    if (fs.existsSync(root)) {
        // Recover an interrupted factory install, but never adopt an unrelated v1.6 project.
        if (!fs.lstatSync(root).isDirectory() || fs.realpathSync.native(root) !== root ||
            fs.readdirSync(root).sort().join('|') !== [...files].sort().join('|') ||
            !files.every(name => fs.lstatSync(path.join(root, name)).isFile() &&
                fs.readFileSync(path.join(root, name)).equals(fs.readFileSync(path.join(factory, name)))))
            throw Error('Existing project left untouched; cannot initialize editable periphery: ' + root);
    } else {
        const stage = fs.mkdtempSync(path.join(outer, '.factory-'));
        for (const name of files) fs.copyFileSync(path.join(factory, name), path.join(stage, name), fs.constants.COPYFILE_EXCL);
        fs.renameSync(stage, root);
    }
    fs.writeFileSync(marker, receipt, {flag: 'wx', mode: 0o600});
    return root;
}

function startPeriphery(app, WebContentsView) {
    const root = seedApplication(app.getPath('userData'), app.isPackaged ?
        path.join(process.resourcesPath, 'periphery-factory') : path.join(__dirname, '../../outer/application'));
    const problem = error => console.warn('[periphery]', String(error?.message || error));
    const runtime = openApplication({root, problem});
    const service = new WebContentsView({webPreferences: {
        sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    }});
    const wc = service.webContents;
    const shell = path.join(__dirname, 'service.html');
    wc.setWindowOpenHandler(() => ({action: 'deny'}));
    wc.on('will-navigate', (e, url) => {
        if (url !== pathToFileURL(shell).href) e.preventDefault();
    });
    wc.loadFile(shell).then(() => runtime.attach('service', wc,
        () => !wc.isDestroyed() && wc.getURL() === pathToFileURL(shell).href)).catch(problem);
    void runtime.reload();
    console.log('[periphery] Editable TS:', root);
    return {
        root,
        attach(role, contents, expectedUrl) {
            if (!['pet', 'chat', 'control'].includes(role)) return;
            const url = new URL(expectedUrl);
            if (!(url.protocol === 'file:' && !url.host) && !(['http:', 'https:'].includes(url.protocol) &&
                ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return;
            const frame = contents.mainFrame;
            const current = () => !contents.isDestroyed() && contents.mainFrame === frame &&
                frame.url.split(/[?#]/, 1)[0] === expectedUrl;
            if (current()) void runtime.attach(role, contents, current);
        },
        close() {
            // The unattached view itself needs a strong owner, not just its webContents.
            if (!service.webContents.isDestroyed()) service.webContents.close();
            return runtime.close();
        }
    };
}
module.exports = {seedApplication, startPeriphery};
