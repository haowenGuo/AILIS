const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const hash = data => createHash('sha256').update(data).digest('hex');
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
function inside(root, relative) {
    if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || /[\\:\x00-\x1f<>"|?*]/.test(relative)
        || relative.split('/').some(part => !part || part === '..' || part === '.' || /[. ]$/.test(part)
            || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) fail('invalid_path', 'Invalid relative application path');
    return path.join(root, relative);
}
function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}
function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function inventory(root, { exclude = ['node_modules'], maxFiles = 15000, maxBytes = 1024 ** 3 } = {}) {
    if (fs.lstatSync(root).isSymbolicLink()) fail('linked_source', 'Application source root cannot be a filesystem link');
    const files = [];
    let bytes = 0;
    function walk(relative) {
        for (const item of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
            const name = relative ? `${relative}/${item.name}` : item.name;
            if (exclude.some(prefix => name === prefix || name.startsWith(`${prefix}/`))) continue;
            const absolute = inside(root, name);
            const stat = fs.lstatSync(absolute);
            if (stat.isSymbolicLink()) fail('linked_source', 'Application candidates cannot contain filesystem links');
            if (stat.isDirectory()) walk(name);
            else {
                if (!stat.isFile()) fail('invalid_source', 'Unsupported application file');
                bytes += stat.size;
                if (files.length >= maxFiles || bytes > maxBytes) fail('source_limit', 'Application source exceeds local iteration limits');
                files.push({ path: name, bytes: stat.size, sha256: hash(fs.readFileSync(absolute)) });
            }
        }
    }
    walk('');
    files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    return { files, digest: hash(JSON.stringify(files)), bytes };
}
function copyTree(source, destination, { exclude = ['node_modules'] } = {}) {
    fs.mkdirSync(destination, { recursive: true });
    for (const item of fs.readdirSync(source, { withFileTypes: true })) {
        if (exclude.includes(item.name)) continue;
        const from = path.join(source, item.name), to = path.join(destination, item.name);
        if (fs.lstatSync(from).isSymbolicLink()) fail('linked_source', 'Source tree contains a link');
        if (item.isDirectory()) copyTree(from, to, { exclude: [] });
        else {
            // read/write also works for files inside Electron ASAR archives.
            fs.writeFileSync(to, fs.readFileSync(from));
        }
    }
}
function diffInventory(before, after) {
    const left = new Map(before.files.map(file => [file.path, file]));
    const right = new Map(after.files.map(file => [file.path, file]));
    return [...new Set([...left.keys(), ...right.keys()])].sort().flatMap(name => left.get(name)?.sha256 === right.get(name)?.sha256 ? [] : [{
        path: name, kind: !left.has(name) ? 'added' : !right.has(name) ? 'deleted' : 'modified',
        beforeHash: left.get(name)?.sha256 || null, afterHash: right.get(name)?.sha256 || null
    }]);
}
function requiresHarnessRegression(changes) {
    // CSS-only presentation changes cannot alter the tool/session implementation.
    // Treat executable pages/scripts/configuration conservatively, including renderers.
    return changes.some(file => !file.path.startsWith('dist/') && !file.path.startsWith('tests/') && !file.path.endsWith('.css'));
}
function activationPath(root) { return path.join(root, 'activation.json'); }
function readActivation(root) {
    const state = readJson(activationPath(root), { version: 1, active: null, previous: null, attempt: null });
    if (state.version !== 1 || [state.active, state.previous].some(ref => ref && (!validId(ref.id) || !/^[a-f0-9]{64}$/.test(ref.digest)))) fail('activation_invalid', 'Application activation record is invalid');
    return state;
}
function verifyVersion(root, ref) {
    if (!ref || !validId(ref.id)) fail('version_missing', 'No candidate version selected');
    const directory = path.join(root, 'versions', ref.id);
    const manifest = readJson(path.join(directory, 'version.json'), null);
    const appRoot = path.join(directory, 'app');
    if (!manifest || manifest.digest !== ref.digest || inventory(appRoot).digest !== ref.digest) fail('version_changed', 'Candidate application changed after validation');
    if (manifest.version !== 2 || manifest.format !== 'ailis-outer-v1' || !manifest.pages?.chat) fail('version_invalid', 'Only split-kernel outer versions can be activated');
    for (const file of Object.values(manifest.pages)) {
        if (!fs.existsSync(inside(path.join(appRoot, 'dist'), file))) fail('version_invalid', 'Compiled outer page is missing');
    }
    return { appRoot, manifest };
}
function rollbackActivation(root) {
    const state = readActivation(root);
    const previous = state.previous;
    if (previous) verifyVersion(root, previous);
    writeJson(activationPath(root), { version: 1, active: previous, previous: state.active, attempt: null });
    return previous;
}

module.exports = { hash, fail, validId, inside, readJson, writeJson, inventory, copyTree, diffInventory, requiresHarnessRegression, readActivation, verifyVersion, rollbackActivation, activationPath };
