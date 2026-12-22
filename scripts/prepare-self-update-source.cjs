const fs = require('node:fs');
const path = require('node:path');
const { hash, inside, inventory, writeJson } = require('../electron/ailis-self-update-store.cjs');

function inspectSelfUpdateSource({ root, platform = process.platform, arch = process.arch }) {
    root = path.resolve(root);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'runtime/production-entrypoints.json'), 'utf8'));
    const selected = new Set(['package.json', 'runtime/production-entrypoints.json', ...Object.values(manifest.profiles.desktop.pages)]);
    function collect(relative, target = selected) {
        if (!fs.existsSync(path.join(root, relative))) return;
        for (const item of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
            if (item.name.startsWith('.') || item.name === 'node_modules') continue;
            const name = `${relative}/${item.name}`;
            if (fs.lstatSync(path.join(root, name)).isSymbolicLink()) throw new Error(`Source kit cannot include link: ${name}`);
            if (item.isDirectory()) collect(name, target);
            else if (/\.(cts|mts|tsx?|cjs|mjs|js|css|json|md|html|py|txt|png|jpg|webp|svg|woff2?|wasm)$/.test(item.name)) target.add(name);
        }
    }
    for (const directory of ['electron', 'src', 'shared', 'outer', 'runtime/outer-host']) collect(directory);
    for (const edge of manifest.edges) for (const file of edge.to || []) selected.add(file);
    const available = new Set(selected);
    for (const directory of ['scripts', 'vendor', 'installer']) collect(directory, available);
    const closure = require('./production-closure.cjs');
    const report = closure.assertValid(closure.audit({ root, manifest, files: [...available] }));
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const builtins = new Set(require('node:module').builtinModules.map(name => name.replace(/^node:/, '')));
    const external = new Set((manifest.externalPackages || []).map(item => item.name));
    const missing = [...new Set([...report.packages, 'vite'])].filter(name => name !== 'electron' && !builtins.has(name) && !external.has(name) && !pkg.dependencies?.[name]);
    if (missing.length) throw new Error(`Source rebuild dependencies must ship in production: ${missing.join(', ')}`);
    for (const file of report.files) selected.add(file);
    const files = [...selected].sort().map(relative => {
        const from = inside(root, relative), stat = fs.lstatSync(from);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Invalid source kit input: ${relative}`);
        return { path: relative, bytes: stat.size, sha256: hash(fs.readFileSync(from)) };
    });
    const content = { files, bytes: files.reduce((sum, file) => sum + file.bytes, 0), digest: hash(JSON.stringify(files)) };
    return { content, manifest: {
        version: 2, format: 'ailis-outer-v1', appVersion: pkg.version, sourceDigest: content.digest, files: content.files,
        editableRoots: ['src/', 'outer/', 'tests/'], readOnlyRoots: ['electron/', 'shared/', 'scripts/', 'runtime/'],
        dependencyFingerprint: hash(JSON.stringify({ dependencies: pkg.dependencies, electron: pkg.devDependencies?.electron,
            platform, arch, lock: fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? hash(fs.readFileSync(path.join(root, 'pnpm-lock.yaml'))) : null })),
        platform, arch, pages: manifest.profiles.desktop.pages, kernelEntry: 'electron/main.cjs'
    } };
}
function prepareSelfUpdateSource({ root, destination, platform = process.platform, arch = process.arch }) {
    root = path.resolve(root); destination = path.resolve(destination);
    if (destination === root || root.startsWith(destination + path.sep)) throw new Error('Source kit must not contain the repository');
    if (fs.existsSync(destination)) throw new Error('Source kit output must be a new directory');
    const plan = inspectSelfUpdateSource({ root, platform, arch });
    const source = path.join(destination, 'source');
    for (const file of plan.content.files) {
        const from = inside(root, file.path), to = inside(source, file.path);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
    }
    const content = inventory(source);
    if (content.digest !== plan.content.digest) throw new Error('Source changed while preparing the source kit; build again');
    writeJson(path.join(destination, 'manifest.json'), { ...plan.manifest, createdAt: new Date().toISOString() });
    return { destination, files: content.files.length, bytes: content.bytes, digest: content.digest };
}
function prepareDevelopmentSource(root = path.resolve(__dirname, '..')) {
    const plan = inspectSelfUpdateSource({ root });
    const relative = `outer-source-kits/${plan.content.digest}-${plan.manifest.dependencyFingerprint.slice(0, 12)}`;
    const destination = inside(path.join(root, 'tmp'), relative);
    if (!fs.existsSync(destination)) prepareSelfUpdateSource({ root, destination });
    const manifest = JSON.parse(fs.readFileSync(path.join(destination, 'manifest.json'), 'utf8'));
    if (manifest.sourceDigest !== plan.content.digest || manifest.dependencyFingerprint !== plan.manifest.dependencyFingerprint ||
        inventory(path.join(destination, 'source')).digest !== plan.content.digest) throw new Error('Development source kit differs from the current source');
    writeJson(path.join(root, 'tmp/outer-source-kit.current.json'), { relative, sourceDigest: plan.content.digest });
    return { destination, files: plan.content.files.length, digest: plan.content.digest };
}
module.exports = { prepareSelfUpdateSource, prepareDevelopmentSource, inspectSelfUpdateSource };
if (require.main === module) console.log(JSON.stringify(prepareSelfUpdateSource({ root: path.resolve(__dirname, '..'), destination: process.argv[2] }), null, 2));
