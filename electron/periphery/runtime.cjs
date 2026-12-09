"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openApplication = openApplication;
const fs = require("node:fs");
const path = require("node:path");
const node_worker_threads_1 = require("node:worker_threads");
const world = 1709; // Separate JS globals from the factory renderer and its privileged preload.
// Serialized into an isolated Chromium world. Only the revision lifecycle lives
// here; application code owns its tree, events, styles, services and composition.
async function stage(role, revision, load) {
    const host = globalThis;
    const controller = new AbortController();
    const cleanup = [], effects = [], published = [];
    const stop = () => {
        controller.abort();
        while (cleanup.length) {
            try {
                cleanup.pop()();
            }
            catch (e) {
                console.error(e);
            }
        }
    };
    const state = structuredClone(host.__activeApplication?.state ?? {});
    const ctx = {
        role, revision, state, signal: controller.signal,
        onDispose(fn) { if (typeof fn !== 'function')
            throw Error('Expected disposer'); cleanup.push(fn); },
        onActivate(fn) { if (typeof fn !== 'function')
            throw Error('Expected activator'); effects.push(fn); },
        onPublish(fn) { if (typeof fn !== 'function')
            throw Error('Expected callback'); published.push(fn); }
    };
    try {
        const application = load(css => {
            const el = document.createElement('style');
            el.textContent = css;
            ctx.onActivate(() => document.head.append(el));
            ctx.onDispose(() => el.remove());
        });
        let deadline;
        const result = await Promise.race([
            Promise.resolve(application.mount(ctx)),
            new Promise((_, reject) => {
                deadline = setTimeout(() => reject(Error('Application mount timed out')), 8000);
            })
        ]).finally(() => clearTimeout(deadline));
        if (typeof result === 'function')
            ctx.onDispose(result);
        host.__pendingApplication = { state, revision, stop,
            publish() { for (const fn of published)
                try {
                    fn();
                }
                catch (e) {
                    console.error(e);
                } },
            start() {
                for (const fn of effects) {
                    const done = fn();
                    if (typeof done === 'function')
                        ctx.onDispose(done);
                    else if (done?.then)
                        throw Error('Prepare asynchronously in mount; activate synchronously');
                }
            } };
        return 'ready';
    }
    catch (error) {
        stop();
        return 'Failed to stage: ' + String(error);
    }
}
function transition(op) {
    const host = globalThis, next = host.__pendingApplication;
    try {
        if (op === 'start') {
            next.start();
            return 'ready';
        }
        delete host.__pendingApplication;
        if (op === 'cancel')
            next?.stop();
        else {
            const old = host.__activeApplication;
            host.__activeApplication = op === 'publish' ? next : undefined;
            old?.stop();
            if (op === 'publish')
                next.publish();
        }
        return 'ready';
    }
    catch (error) {
        return 'Activation failed: ' + String(error);
    }
}
function openApplication(opts) {
    const root = path.resolve(opts.root);
    if (fs.realpathSync.native(root) !== root)
        throw Error('Invalid local application root');
    const targets = new Set();
    let closed = false, active, dirty = 0, timer;
    let queue = Promise.resolve(), worker;
    function enqueue(job) {
        const work = queue.then(async () => { if (!closed)
            await job(); });
        queue = work.catch(e => { if (!closed)
            opts.problem(String(e?.message || e)); });
        return queue;
    }
    function compile() {
        // Node workers cannot start from Electron's virtual app.asar path.
        const filename = path.join(__dirname, 'compiler.cjs').replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
        const w = worker ??= new node_worker_threads_1.Worker(filename, { workerData: { applicationRoot: root } });
        return new Promise((resolve, reject) => {
            const clear = () => { w.off('message', message); w.off('error', fail); w.off('exit', exit); };
            const fail = (e) => { clear(); worker = undefined; reject(e); };
            const exit = () => fail(Error('Application compiler exited'));
            const message = (value) => { clear(); if (value.error)
                reject(Error(value.error));
            else
                resolve(value); };
            w.once('message', message);
            w.once('error', fail);
            w.once('exit', exit);
            w.postMessage('build');
        });
    }
    const live = (target) => !closed && targets.has(target) && !target.wc.isDestroyed() && target.current();
    async function run(target, code) {
        if (!live(target))
            throw Error('Document retired');
        const result = await target.wc.executeJavaScriptInIsolatedWorld(world, [{ code }]);
        if (result !== 'ready')
            throw Error(target.role + ': ' + String(result));
    }
    const step = (target, op) => run(target, '(' + transition.toString() + ')(' + JSON.stringify(op) + ')');
    async function install(app, epoch) {
        const changes = [];
        try {
            for (const target of targets) {
                const unit = target.role === 'service' ? app.service : app.ui;
                if (!live(target) || target.revision === unit?.revision)
                    continue;
                changes.push({ target, unit });
                if (!unit)
                    continue;
                const args = [target.role, unit.revision].map(s => JSON.stringify(s)).join(',');
                await run(target, '(' + stage.toString() + ')(' + args + ',(__ailisStyle)=>{\n' + unit.code + '\nreturn __application;})');
            }
            if (dirty !== epoch)
                throw Error('Application changed while preparing');
            for (const { target, unit } of changes)
                if (unit)
                    await step(target, 'start');
            if (dirty !== epoch || changes.some(({ target }) => !live(target)))
                throw Error('Application revision superseded');
        }
        catch (error) {
            for (const { target, unit } of changes)
                if (unit && live(target))
                    await step(target, 'cancel').catch(() => { });
            throw error;
        }
        for (const { target, unit } of changes) {
            if (!live(target))
                continue;
            await step(target, unit ? 'publish' : 'remove');
            target.revision = unit?.revision;
        }
        active = app;
        opts.published?.(app);
    }
    function reload() {
        const epoch = ++dirty;
        return enqueue(async () => {
            if (epoch !== dirty)
                return;
            const app = await compile();
            if (!closed && epoch === dirty)
                await install(app, epoch);
        });
    }
    const watcher = fs.watch(root, { recursive: true, persistent: false }, (_event, file) => {
        if (closed || file?.split(path.sep).includes('.git'))
            return;
        dirty++;
        clearTimeout(timer);
        timer = setTimeout(() => void reload(), 220);
    });
    watcher.on('error', e => opts.problem(e.message));
    return {
        reload,
        attach(role, wc, current) {
            const target = { role, wc, current };
            targets.add(target);
            const retire = () => { targets.delete(target); wc.off('destroyed', retire); wc.off('did-start-navigation', navigate); };
            function navigate(event) { if (event.isMainFrame && !event.isSameDocument)
                retire(); }
            wc.once('destroyed', retire);
            wc.on('did-start-navigation', navigate);
            return enqueue(async () => { if (active && live(target))
                await install(active, dirty); });
        },
        async close() {
            closed = true;
            watcher.close();
            clearTimeout(timer);
            if (worker)
                await worker.terminate();
            targets.clear();
        }
    };
}
