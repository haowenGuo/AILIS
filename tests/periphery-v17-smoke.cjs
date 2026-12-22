// Run after provisioning Electron and building the desktop renderer:
// node --test tests/periphery-v17-smoke.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const application = 'outer/application';

function childEnv(tmp) {
    const env = {};
    for (const key of ['PATH', 'SystemRoot', 'ComSpec', 'PATHEXT', 'WINDIR', 'SystemDrive',
        'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'LANG']) {
        if (process.env[key]) env[key] = process.env[key];
    }
    for (const key of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR',
        'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME']) {
        env[key] = path.join(tmp, key);
        fs.mkdirSync(env[key], { recursive: true });
    }
    env.AILIS_GATEWAY_PORT = '0';
    return env;
}

test('production main hosts editable periphery across live edits and a cold relaunch', () => {
    const runtimeFiles = require('../scripts/production-closure.cjs').desktopFiles()
        .filter(file => /^(scripts|shared|runtime)\//.test(file));
    const files = ['package.json', 'electron', ...runtimeFiles, 'dist',
        'installer/ailis-runtime-components.json', ...['context.ts', 'main.ts', 'service.ts', 'README.md'].map(f => application + '/' + f)];
    for (const f of [...files, 'dist/chat.html', 'dist/control.html', 'dist/pet.html']) {
        assert.ok(fs.existsSync(path.join(root, f)), 'Missing release prerequisite: ' + f);
    }
    const electron = require('electron');
    assert.ok(typeof electron === 'string' && fs.existsSync(electron), 'Install the release Electron binary first');
    // Some release machines redirect TEMP to a separate live installation volume.
    const drive = path.parse(root).root;
    const defaultTemp = process.platform === 'win32' && path.parse(os.tmpdir()).root !== drive
        ? path.dirname(root) : os.tmpdir();
    const parent = process.env.PERIPHERY_SMOKE_TMPDIR || defaultTemp;
    assert.ok(fs.existsSync(parent), 'Set PERIPHERY_SMOKE_TMPDIR to an existing disposable temp parent');
    const tmp = fs.mkdtempSync(path.join(parent, 'ailis-periphery-v17-'));
    const dependencyLink = path.join(tmp, 'product', 'node_modules');
    try {
        const product = path.join(tmp, 'product');
        for (const f of files) {
            fs.cpSync(path.join(root, f), path.join(product, f), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
        }
        fs.symlinkSync(path.join(root, 'node_modules'), dependencyLink, 'junction');
        const env = childEnv(tmp);
        const driver = path.join(__dirname, 'periphery-v17-electron.cjs');
        for (const phase of ['clean', 'relaunch']) {
            const r = spawnSync(electron, [driver], {
                cwd: tmp, env: { ...env, PERIPHERY_SMOKE_PHASE: phase },
                windowsHide: true, encoding: 'utf8', timeout: 130000, maxBuffer: 16 * 1024 * 1024
            });
            if (r.error) throw r.error;
            const output = (r.stdout || '') + '\n' + (r.stderr || '');
            assert.equal(r.status, 0, phase + ': ' + output.slice(-8000));
            const receipt = 'PERIPHERY_V17_PASS ' + phase;
            assert.ok(output.split(/\r?\n/).includes(receipt), 'No completion receipt: ' + output.slice(-3000));
            console.log(receipt);
        }
    } finally {
        if (fs.existsSync(dependencyLink)) fs.unlinkSync(dependencyLink);
        fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    }
});
