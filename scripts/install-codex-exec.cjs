// Build/preparation step only. Tool execution never downloads dependencies.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { execFileSync } = require('node:child_process');
const release = require('../electron/codex-exec-release.json');

async function main() {
    const key = process.argv[2] || `${process.platform}-${process.arch}`;
    const target = release.platforms[key];
    if (!target) throw new Error(`Unsupported platform: ${key}`);
    const directory = path.join(__dirname, '..', '.local', 'codex-exec', release.version, target.directory);
    const binary = path.join(directory, 'package', 'vendor', target.target, 'bin', target.executable);
    await fsp.mkdir(directory, { recursive: true });
    if (!fs.existsSync(binary)) {
        const archive = path.join(directory, 'codex-npm.tgz');
        if (!fs.existsSync(archive)) {
            const response = await fetch(target.tarball);
            if (!response.ok) throw new Error(`Download failed: ${response.status}`);
            await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(archive + '.partial'));
            await fsp.rename(archive + '.partial', archive);
        }
        const hash = createHash('sha512');
        for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
        if (`sha512-${hash.digest('base64')}` !== target.integrity) throw new Error('Release archive integrity mismatch');
        execFileSync('tar', ['-xzf', archive, '-C', directory], { stdio: 'inherit' });
    }
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(binary)) hash.update(chunk);
    if (hash.digest('hex') !== target.sha256) throw new Error('Extracted binary SHA256 mismatch');
    console.log(`Verified Codex ${release.version} (${key}): ${binary}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
