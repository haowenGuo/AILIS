import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { DesktopASRManager: RuntimeASRManager, probeAsrPython } = require('../electron/local-asr-manager.cjs');

// Unit fixtures must not discover the release payload left in build-cache.
// Real packaged discovery is covered separately by installer acceptance.
class DesktopASRManager extends RuntimeASRManager {
    getPackagedAsrRuntimeRoots() {
        return process.env.AILIS_ASR_RUNTIME_DIR ? [process.env.AILIS_ASR_RUNTIME_DIR] : [];
    }
}

let tempRoot;
let oldRuntimeDir;
let oldCacheDir;
let oldBundledCacheDir;

beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-local-asr-'));
    oldRuntimeDir = process.env.AILIS_ASR_RUNTIME_DIR;
    oldCacheDir = process.env.AILIS_ASR_CACHE_DIR;
    oldBundledCacheDir = process.env.AILIS_ASR_BUNDLED_CACHE_DIR;
    delete process.env.AILIS_ASR_RUNTIME_DIR;
    delete process.env.AILIS_ASR_CACHE_DIR;
    delete process.env.AILIS_ASR_BUNDLED_CACHE_DIR;
});

afterEach(() => {
    if (oldRuntimeDir === undefined) {
        delete process.env.AILIS_ASR_RUNTIME_DIR;
    } else {
        process.env.AILIS_ASR_RUNTIME_DIR = oldRuntimeDir;
    }
    if (oldCacheDir === undefined) {
        delete process.env.AILIS_ASR_CACHE_DIR;
    } else {
        process.env.AILIS_ASR_CACHE_DIR = oldCacheDir;
    }
    if (oldBundledCacheDir === undefined) {
        delete process.env.AILIS_ASR_BUNDLED_CACHE_DIR;
    } else {
        process.env.AILIS_ASR_BUNDLED_CACHE_DIR = oldBundledCacheDir;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
});

function createFakeApp() {
    return {
        isPackaged: true,
        getPath(name) {
            if (name === 'userData') {
                return path.join(tempRoot, 'user-data');
            }
            if (name === 'appData') {
                return path.join(tempRoot, 'app-data');
            }
            return tempRoot;
        }
    };
}

test('DesktopASRManager probes packaged ASR runtime before system Python, even with a ready manifest', async () => {
    const runtimeRoot = path.join(tempRoot, 'ailis-asr-runtime');
    fs.mkdirSync(runtimeRoot, { recursive: true });
    fs.writeFileSync(path.join(runtimeRoot, 'manifest.json'), JSON.stringify({
        asrPython: process.execPath,
        asrDependenciesReady: true,
        dependencies: {
            numpy: true,
            torch: true,
            transformers: true
        }
    }), 'utf8');
    process.env.AILIS_ASR_RUNTIME_DIR = runtimeRoot;

    const probes = [];
    const manager = new DesktopASRManager({ app: createFakeApp(), probePython: async (candidate) => {
        probes.push(candidate.command);
        return { ok: true };
    } });
    const resolved = await manager.resolvePythonCommand();

    assert.equal(path.resolve(resolved.command), path.resolve(process.execPath));
    assert.equal(resolved.source, 'packaged-asr-runtime');
    assert.deepEqual(probes, [process.execPath]);
});

test('self-contained ASR isolates Python and model caches from host environment', async () => {
    const runtimeRoot = path.join(tempRoot, 'bundled');
    fs.mkdirSync(runtimeRoot, { recursive: true });
    fs.writeFileSync(path.join(runtimeRoot, 'manifest.json'), JSON.stringify({
        selfContained: true, asrPython: process.execPath,
        pythonPath: ['site-packages'], asrCache: 'asr-cache'
    }));
    process.env.AILIS_ASR_RUNTIME_DIR = runtimeRoot;
    const keys = ['PYTHONHOME', 'PYTHONPATH', 'HF_HOME'];
    const saved = keys.map(key => process.env[key]);
    try {
        for (const key of keys) process.env[key] = path.join(tempRoot, 'missing-host-runtime');
        const manager = new DesktopASRManager({ app: createFakeApp(), probePython: async () => ({ ok: true }) });
        const { env } = await manager.resolvePythonCommand();
        assert.equal(env.PYTHONHOME, '');
        assert.equal(env.PYTHONNOUSERSITE, '1');
        assert.equal(env.PYTHONPATH, path.join(runtimeRoot, 'site-packages'));
        assert.equal(env.HF_HOME, path.join(runtimeRoot, 'asr-cache'));
        assert.equal(env.HF_HUB_OFFLINE, '1');
        assert.equal(env.TRANSFORMERS_OFFLINE, '1');
    } finally {
        keys.forEach((key, index) => saved[index] === undefined ? delete process.env[key] : process.env[key] = saved[index]);
    }
});

test('configured voice runtime and ASR cache are reused instead of global Python', async () => {
    const paths = { voiceVenvPython: process.execPath, asrCacheDir: path.join(tempRoot, 'saved-cache') };
    const manager = new DesktopASRManager({
        app: createFakeApp(),
        getRuntimePaths: () => paths,
        probePython: async () => ({ ok: true })
    });
    // This case models a configured runtime without a bundled installation.
    manager.getPackagedAsrRuntimeRoots = () => [];
    const python = await manager.resolvePythonCommand();
    assert.equal(python.source, 'configured-voice-runtime');
    assert.equal(python.env.PYTHONNOUSERSITE, '1');
    assert.equal(python.env.PYTHONPATH, '');
    assert.equal(manager.resolveCacheDir(), paths.asrCacheDir);
});

test('a working --version is not enough: broken DLL candidates are rejected', async () => {
    const probes = [];
    const manager = new DesktopASRManager({ app: createFakeApp(), probePython: async (candidate) => {
        probes.push(candidate.source);
        return candidate.source === 'py-3.12' ? { ok: true } : { ok: false, error: 'ImportError: DLL load failed while importing _C' };
    } });
    const python = await manager.resolvePythonCommand();
    assert.equal(python.source, 'py-3.12');
    assert.ok(probes.includes('python'));
});

test('all rejected runtimes report the interpreter and actual dependency error', async () => {
    const manager = new DesktopASRManager({ app: createFakeApp(), probePython: async () => ({
        ok: false, error: 'ImportError: DLL load failed while importing _C'
    }) });
    await assert.rejects(manager.resolvePythonCommand(), /python.*DLL load failed/);
    assert.equal(manager.pythonCommand, null);
});

test('a ready packaged manifest cannot bypass a failed native import', async () => {
    const runtimeRoot = path.join(tempRoot, 'broken-packaged');
    fs.mkdirSync(runtimeRoot, { recursive: true });
    fs.writeFileSync(path.join(runtimeRoot, 'manifest.json'), JSON.stringify({
        asrPython: process.execPath, asrDependenciesReady: true
    }));
    process.env.AILIS_ASR_RUNTIME_DIR = runtimeRoot;
    const manager = new DesktopASRManager({
        app: createFakeApp(),
        probePython: async (candidate) => candidate.source === 'packaged-asr-runtime'
            ? { ok: false, error: 'ImportError: native library missing' }
            : { ok: true }
    });
    assert.notEqual((await manager.resolvePythonCommand()).source, 'packaged-asr-runtime');
});

test('close rejects pending work immediately and resets warmup and selection', async () => {
    const manager = new DesktopASRManager({ app: createFakeApp() });
    let killed = false;
    manager.child = { killed: false, kill: () => { killed = true; } };
    manager.pythonCommand = { command: 'old-python' };
    manager.warmupPromise = Promise.resolve({ status: 'old' });
    const pending = new Promise((resolve, reject) => manager.pending.set('1', {
        resolve, reject, child: manager.child, timeoutId: setTimeout(() => {}, 10000)
    }));
    manager.close();
    await assert.rejects(pending, /已关闭或配置已变更/);
    assert.equal(killed, true);
    assert.equal(manager.child, null);
    assert.equal(manager.pythonCommand, null);
    assert.equal(manager.warmupPromise, null);
    assert.equal(manager.pending.size, 0);
});

test('runtime path changes invalidate cached selection and cancel an in-flight probe', async () => {
    let release;
    const manager = new DesktopASRManager({
        app: createFakeApp(),
        getRuntimePaths: () => ({ voiceVenvPython: process.execPath }),
        probePython: () => new Promise((resolve) => { release = resolve; })
    });
    manager.getPackagedAsrRuntimeRoots = () => [];
    const selection = manager.resolvePythonCommand();
    manager.close();
    release({ ok: true });
    await assert.rejects(selection, /configuration changed/);
    assert.equal(manager.pythonCommand, null);
    manager.probePython = async () => ({ ok: true });
    assert.equal((await manager.resolvePythonCommand()).command, process.execPath);
});

test('simultaneous warmup and recognition share worker startup', async () => {
    let starts = 0;
    let release;
    const manager = new DesktopASRManager({ app: createFakeApp() });
    manager.startWorker = () => {
        starts += 1;
        return new Promise((resolve) => { release = resolve; });
    };
    const first = manager.ensureWorker();
    const second = manager.ensureWorker();
    assert.equal(first, second);
    release({ pid: 42 });
    await first;
    assert.equal(starts, 1);
});

function bundledManager(replies) {
    const manager = new DesktopASRManager({ app: createFakeApp() });
    manager.getWorkerScriptPath = () => process.execPath;
    manager.getPackagedAsrRuntimeRoots = () => replies.map((_, i) => path.join(tempRoot, 'bundle-' + i));
    manager.getAsrRuntimeManifest = () => ({ selfContained: true, asrPython: process.execPath });
    const children = [];
    manager.spawnWorker = () => {
        const index = children.length;
        const child = {
            killed: false,
            kill() { this.killed = true; },
            stdin: { write(line) {
                const { action, id } = JSON.parse(line);
                assert.equal(action, 'check_dependencies');
                const result = replies[index];
                if (result === undefined) return;
                const pending = manager.pending.get(id);
                manager.pending.delete(id);
                clearTimeout(pending.timeoutId);
                if (result instanceof Error) pending.reject(result);
                else pending.resolve(result);
            } }
        };
        children.push(child);
        return child;
    };
    return { manager, children };
}

test('concurrent starts keep the same checked bundled worker without a second interpreter', async () => {
    const { manager, children } = bundledManager([{ verified: true }]);
    const pair = await Promise.all([manager.ensureWorker(), manager.ensureWorker()]);
    assert.equal(children.length, 1);
    assert.ok(pair.every(child => child === children[0]));
    assert.equal(await manager.ensureWorker(), children[0]);
    manager.close();
    assert.equal(children[0].killed, true);
});

test('native import failure and incomplete verification both discard the candidate', async () => {
    const { manager, children } = bundledManager([new Error('DLL import failed'), {}, { verified: true }]);
    const worker = await manager.ensureWorker();
    assert.equal(worker, children[2]);
    assert.deepEqual(children.map(c => c.killed), [true, true, false]);
    manager.close();
});

test('closing during the bundled probe cancels the child and pending request', async () => {
    const { manager, children } = bundledManager([undefined]);
    const started = manager.ensureWorker();
    manager.close();
    await assert.rejects(started, /configuration changed/);
    assert.ok(children[0].killed);
    assert.equal(manager.pending.size, 0);
    assert.equal(manager.child, null);
    assert.equal(manager.pythonCommand, null);
});

test('real async probe returns spawn errors without blocking or trusting a manifest', async () => {
    const result = await probeAsrPython({ command: path.join(tempRoot, 'missing-python.exe') });
    assert.equal(result.ok, false);
    assert.match(result.error, /ENOENT/);
});

test('DesktopASRManager resolves packaged HuggingFace ASR cache with hub layout', () => {
    const runtimeRoot = path.join(tempRoot, 'ailis-asr-runtime');
    const modelDir = path.join(runtimeRoot, 'asr-cache', 'hub', 'models--openai--whisper-small');
    fs.mkdirSync(modelDir, { recursive: true });
    fs.writeFileSync(path.join(runtimeRoot, 'manifest.json'), JSON.stringify({
        asrPython: process.execPath,
        asrCache: 'asr-cache',
        asrDependenciesReady: true
    }), 'utf8');
    process.env.AILIS_ASR_RUNTIME_DIR = runtimeRoot;

    const manager = new DesktopASRManager({ app: createFakeApp() });

    assert.equal(path.resolve(manager.resolveCacheDir()), path.resolve(path.join(runtimeRoot, 'asr-cache')));
});
