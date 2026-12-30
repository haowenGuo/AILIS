'use strict';
const path = require('node:path');
const active = new WeakSet();

// The chat renderer must not be able to approve a login or update on its own.
// Receive the answer only from this prompt's sandboxed main frame.
async function showButterDialog(parent, options) {
    const { BrowserWindow, screen } = require('electron');
    const { cancelId, buttons } = options;
    if (!parent || parent.isDestroyed() || active.has(parent)) return { response: cancelId };
    const { workArea } = screen.getDisplayMatching(parent.getBounds());
    const width = Math.min(464, workArea.width);
    const maxHeight = Math.min(620, workArea.height);
    const child = new BrowserWindow({
        parent, modal: true, show: false, frame: false, resizable: false, transparent: true,
        width, height: maxHeight, skipTaskbar: true, minimizable: false, maximizable: false,
        title: options.title, webPreferences: {
            sandbox: true, nodeIntegration: false, contextIsolation: true,
            preload: path.join(__dirname, 'butter-dialog-preload.cjs')
        }
    });
    const wc = child.webContents;
    const owner = parent.webContents;
    active.add(parent);
    try {
        return await new Promise(resolve => {
            let shown = false;
            const cancel = () => resolve({ response: cancelId });
            const timeout = setTimeout(cancel, 15000);
            const navigating = (_event, _url, inPlace, mainFrame) => {
                if (mainFrame && !inPlace) cancel();
            };
            parent.once('closed', cancel);
            parent.once('hide', cancel);
            owner.once('render-process-gone', cancel);
            owner.on('did-start-navigation', navigating);
            child.once('closed', () => {
                clearTimeout(timeout);
                parent.off('closed', cancel);
                parent.off('hide', cancel);
                owner.off('render-process-gone', cancel);
                owner.off('did-start-navigation', navigating);
                cancel();
            });
            wc.once('render-process-gone', cancel);
            wc.on('will-navigate', event => event.preventDefault());
            wc.setWindowOpenHandler(() => ({ action: 'deny' }));
            wc.ipc.once('butter:ready', (event, height) => {
                if (event.senderFrame !== wc.mainFrame || !Number.isFinite(height) || parent.isDestroyed()) return cancel();
                clearTimeout(timeout);
                height = Math.min(maxHeight, Math.max(200, Math.ceil(height)));
                const bounds = parent.getBounds();
                const center = (pos, size, extent, start, limit) =>
                    Math.max(start, Math.min(start + limit - extent, Math.round(pos + (size - extent) / 2)));
                child.setBounds({ width, height,
                    x: center(bounds.x, bounds.width, width, workArea.x, workArea.width),
                    y: center(bounds.y, bounds.height, height, workArea.y, workArea.height) });
                shown = true;
                child.show();
            });
            wc.ipc.once('butter:answer', (event, index) => {
                if (!shown || event.senderFrame !== wc.mainFrame || !Number.isInteger(index) ||
                    index < 0 || index >= buttons.length || parent.isDestroyed()) return cancel();
                resolve({ response: index });
            });
            // Only the previously validated chat/control origin in development.
            // Packaged prompts always load from the immutable application bundle.
            const dev = !require('electron').app.isPackaged && /^https?:/.test(owner.getURL());
            const load = dev ? child.loadURL(new URL('butter-dialog.html', owner.getURL()).href)
                : child.loadFile(path.join(__dirname, '..', 'dist', 'butter-dialog.html'));
            load.then(() => {
                if (!child.isDestroyed()) wc.send('butter:show', options);
            }).catch(cancel);
        });
    } finally {
        if (!child.isDestroyed()) child.destroy();
        active.delete(parent);
    }
}

module.exports = { showButterDialog };
