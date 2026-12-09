'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { Worker } = require('node:worker_threads');
const { host, factory } = require('../runtime/production-entrypoints.json').profiles.desktop.periphery;
const sourceFiles = [...host, ...factory.map(name => 'outer/application/' + name)];

function checkLayout(resources, rows) {
    // macOS may stage the real app under /var -> /private/var. Resolve that
    // ancestor, but still reject links at Resources and periphery-factory.
    assert.ok(fs.lstatSync(resources).isDirectory(), 'Expected a regular resources directory');
    resources = fs.realpathSync.native(resources);
    const unpacked = path.join(resources, 'app.asar.unpacked');
    const templates = path.join(resources, 'periphery-factory');
    const packaged = path.join(resources, 'app.asar');
    assert.ok(fs.lstatSync(templates).isDirectory(), 'Factory must be a regular resource directory');
    assert.deepEqual(fs.readdirSync(templates).sort(), [...factory].sort(), 'Unexpected factory payload');
    assert.ok(!fs.existsSync(path.join(packaged, 'outer/application')), 'Duplicate editable sources in ASAR');
    const hashes = new Map(rows.map(row => [row.file, row.sha256]));
    for (const file of sourceFiles) {
        const target = host.includes(file) ? path.join(unpacked, file) : path.join(templates, path.basename(file));
        assert.ok(fs.lstatSync(target).isFile(), 'Expected a regular file: ' + target);
        assert.equal(createHash('sha256').update(fs.readFileSync(target)).digest('hex'), hashes.get(file), file);
    }
    const compiler = path.join(unpacked, 'electron/periphery/compiler.cjs');
    const workerRequire = createRequire(compiler);
    for (const [id, name] of [['typescript', 'lib/typescript.js'], ['typescript/package.json', 'package.json']]) {
        const physical = path.join(unpacked, 'node_modules/typescript', name);
        assert.ok(fs.lstatSync(physical).isFile(), physical);
        assert.equal(fs.realpathSync(workerRequire.resolve(id)), fs.realpathSync(physical), id);
    }
    return { compiler, templates };
}

async function verify(resources, rows) {
    const { compiler, templates } = checkLayout(resources, rows);
    // Electron loads the host and service document by their virtual ASAR names.
    for (const file of host) {
        assert.deepEqual(fs.readFileSync(path.join(resources, 'app.asar', file)),
            fs.readFileSync(path.join(resources, 'app.asar.unpacked', file)), file);
    }
    const worker = new Worker(compiler, { workerData: { applicationRoot: templates } });
    let timer;
    try {
        const result = await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(Error('Packaged factory compile timed out')), 30000);
            worker.once('message', resolve);
            worker.once('error', reject);
            worker.once('exit', code => reject(Error('Compiler exited before reply: ' + code)));
            worker.postMessage('build');
        });
        assert.ok(!result.error, result.error);
        for (const unit of [result.ui, result.service]) assert.match(unit?.revision, /^[a-f0-9]{64}$/);
        return { factoryFiles: factory, uiRevision: result.ui.revision, serviceRevision: result.service.revision };
    } finally {
        clearTimeout(timer);
        await worker.terminate();
    }
}

module.exports = { sourceFiles, checkLayout, verify };
