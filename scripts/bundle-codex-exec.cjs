const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const release = require('../electron/codex-exec-release.json');

async function nativePackage(context) {
    const arch = ['ia32', 'x64', 'armv7l', 'arm64', 'universal'][context.arch] || context.arch;
    const platform = release.platforms[`${context.electronPlatformName}-${arch}`];
    if (!platform) return null;
    const source = path.join(context.packager.projectDir, '.local/codex-exec', release.version, platform.directory);
    const binary = path.join(source, 'package/vendor', platform.target, 'bin', platform.executable);
    const hash = createHash('sha256').update(await fs.readFile(binary)).digest('hex');
    if (hash !== platform.sha256) throw new Error('Bundled Codex exec-server SHA256 mismatch');
    const metadata = JSON.parse(await fs.readFile(path.join(source, 'package/vendor', platform.target, 'codex-package.json'), 'utf8'));
    if (metadata.version !== release.version) throw new Error('Bundled Codex exec-server version mismatch');
    return { source, platform };
}

async function bundleCodexExec(context) {
    const prepared = await nativePackage(context);
    if (!prepared) return;
    const target = path.join(context.appOutDir, 'resources/codex-exec', release.version, prepared.platform.directory);
    await fs.mkdir(target, { recursive: true });
    await fs.cp(path.join(prepared.source, 'package'), path.join(target, 'package'), { recursive: true });
    for (const name of ['LICENSE', 'NOTICE']) {
        await fs.copyFile(path.join(context.packager.projectDir, 'vendor/codex-exec', name), path.join(target, name));
    }
}

module.exports = { nativePackage, bundleCodexExec };
