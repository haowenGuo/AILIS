import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { sameExecutable } = createRequire(import.meta.url)('../scripts/native-path-identity.cjs');
const { afterPack } = createRequire(import.meta.url)('../electron-builder.runtime.cjs');
const fixWindowsIcon = createRequire(import.meta.url)('../scripts/fix-windows-exe-icon.cjs');
const { checkPackage, archiveReader } = createRequire(import.meta.url)('../scripts/local-executor-policy.cjs');
const project = path.resolve(import.meta.dirname, '..');
async function packShellFixture(resources, extra = '') {
    const source = fs.mkdtempSync(path.join(path.dirname(resources), 'shell-fixture-'));
    try {
        for (const name of ['package.json', 'electron/ailis-exec-output.cjs', 'electron/ailis-exec-runtime.cjs',
            'electron/ailis-computer-tool.cjs', 'electron/codex-model-bridge.cjs', 'electron/agent-loop/core-loop.cjs']) {
            fs.mkdirSync(path.dirname(path.join(source, name)), { recursive: true });
            fs.copyFileSync(path.join(project, name), path.join(source, name));
        }
        if (extra) {
            fs.mkdirSync(path.dirname(path.join(source, extra)), {recursive:true});
            fs.writeFileSync(path.join(source, extra), 'fixture, not an executable');
        }
        await archiveReader().createPackage(source, path.join(resources, 'app.asar'));
    } finally { fs.rmSync(source, {recursive:true, force:true}); }
}
test('real ASAR and unpacked paths reject embedded, renamed-path and transitive CLI payloads', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-exec-archive-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const resources = path.join(root, 'resources');
    fs.mkdirSync(resources);
    await packShellFixture(resources);
    checkPackage(root, 'win32');
    for (const extra of ['vendor/deep/CoDeX.ExE', 'node_modules/@openai/codex/bin/codex.js',
        'electron/codex-exec-client.cjs', 'scripts/codex-transport-comparison.cjs']) {
        await packShellFixture(resources, extra);
        assert.throws(() => checkPackage(root, 'win32'), /Stale external command runtime/, extra);
    }
    await packShellFixture(resources);
    const bin = path.join(resources, 'app.asar.unpacked', 'vendor', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'codex'), 'not executable');
    assert.throws(() => checkPackage(root, 'linux'), /Stale external command runtime/);
});
test('Mac uses pinned archive extraction instead of copying an unpacked framework', async () => {
    const { electronDist } = createRequire(import.meta.url)('../electron-builder.runtime.cjs');
    assert.equal(await electronDist({platformName:'darwin'}), undefined);
    assert.match(await electronDist({platformName:'win32'}), /node_modules[\\/]electron[\\/]dist$/);
    assert.match(await electronDist({platformName:'linux'}), /node_modules[\\/]electron[\\/]dist$/);
});
test('icon hook respects target platform and never falls back to another package directory', () => {
    assert.doesNotThrow(() => fixWindowsIcon({electronPlatformName:'darwin'}));
    assert.throws(() => fixWindowsIcon({electronPlatformName:'win32'}), /Explicit package output directory/);
});
test('Mac signing ignores only verified framework aliases and rejects real or escaping payloads', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-signing-layout-'));
    const framework = path.join(root, 'out/AILIS.app/Contents/Frameworks/Electron Framework.framework');
    const context = {electronPlatformName:'darwin', appOutDir:path.join(root,'out'), packager:{projectDir:root}};
    try {
        fs.mkdirSync(path.join(framework,'Versions/A/Libraries'),{recursive:true});
        const resources = path.join(context.appOutDir, 'AILIS.app/Contents/Resources');
        fs.mkdirSync(resources, {recursive:true});
        await packShellFixture(resources);
        fs.symlinkSync(path.join(framework,'Versions/A/Libraries'),path.join(framework,'Libraries'),process.platform==='win32'?'junction':'dir');
        await afterPack(context);
        fs.unlinkSync(path.join(framework,'Libraries'));
        fs.mkdirSync(path.join(framework,'Libraries'));
        await assert.rejects(afterPack(context), /Expected framework signing alias to be a symlink/);
        fs.rmdirSync(path.join(framework,'Libraries'));
        fs.symlinkSync(root,path.join(framework,'Libraries'),process.platform==='win32'?'junction':'dir');
        await assert.rejects(afterPack(context), /escapes bundle/);
        fs.unlinkSync(path.join(framework,'Libraries'));
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
test('executable identity resolves directory aliases but rejects another executable', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-path-identity-'));
    try {
        const real = path.join(root, '真实 path');
        fs.mkdirSync(real);
        fs.writeFileSync(path.join(real, 'app'), 'one');
        fs.writeFileSync(path.join(real, 'other'), 'two');
        fs.symlinkSync(real, path.join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
        assert.equal(sameExecutable(path.join(real, 'app'), path.join(root, 'alias/app')), true);
        assert.equal(sameExecutable(path.join(real, 'app'), path.join(real, 'other')), false);
        assert.throws(() => sameExecutable(path.join(real, 'app'), path.join(real, 'missing')));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
