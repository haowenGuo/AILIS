const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { inventory, readJson, writeJson, inside } = require('./ailis-self-update-store.cjs');
const { checkOuterTypes, buildNativeServices } = require('./outer-host/compiler.cjs');

async function validate({ root, pages, tests = [], output }) {
    const checks = [];
    const before = inventory(root);
    for (const file of before.files.filter(file => file.path.endsWith('.cjs'))) {
        const source = fs.readFileSync(inside(root, file.path), 'utf8').replace(/^\uFEFF/, '').replace(/^#![^\n]*/, '');
        new vm.Script(require('node:module').wrap(source), { filename: file.path });
    }
    checks.push({ name: 'CommonJS syntax', ok: true });
    checks.push({ name: 'Outer TypeScript types', ...checkOuterTypes(root) });
    const { build } = await import(pathToFileURL(require.resolve('vite', { paths: [root] })).href);
    await build({
        root, configFile: false, base: './', publicDir: false, logLevel: 'warn',
        define: { __AILIS_BUILD_REVISION__: JSON.stringify(`local-${before.digest.slice(0, 12)}`) },
        build: { outDir: path.join(root, 'dist'), emptyOutDir: false,
            rolldownOptions: { input: Object.fromEntries(Object.entries(pages).map(([name, file]) => [name, inside(root, file)])) } }
    });
    checks.push({ name: 'Desktop renderer build', ok: true });
    checks.push({ name: 'Native outer TypeScript build', ...buildNativeServices(root) });
    if (tests.length) {
        const result = spawnSync(process.execPath, ['--test', ...tests.map(file => inside(root, file))], {
            cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true,
            encoding: 'utf8', timeout: 120000, maxBuffer: 2 * 1024 * 1024
        });
        checks.push({ name: 'Candidate tests', ok: result.status === 0, exitCode: result.status,
            output: `${result.stdout || ''}\n${result.stderr || ''}`.slice(-16000) });
    }
    const result = { ok: checks.every(check => check.ok), checks, digest: inventory(root).digest, completedAt: Date.now() };
    writeJson(output, result);
    return result;
}
module.exports = { validate };
if (require.main === module) {
    const request = readJson(process.argv[2], null);
    validate(request).catch(error => {
        writeJson(request.output, { ok: false, error: String(error.stack || error).slice(-16000), completedAt: Date.now() });
        process.exitCode = 1;
    });
}
