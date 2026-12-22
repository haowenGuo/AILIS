import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import packaged from '../scripts/verify-packaged-periphery.cjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const pkg = require('../package.json');
const spec = require('../runtime/production-entrypoints.json').profiles.desktop.periphery;
const factory = ['README.md', 'context.ts', 'main.ts', 'service.ts'];
const typescript = 'node_modules/typescript/';

test('both desktop variants ship only the factory templates and unpack the worker dependencies', () => {
    assert.deepEqual([...spec.factory].sort(), factory);
    assert.deepEqual([...spec.host].sort(), ['compiler.cjs', 'host.cjs', 'runtime.cjs', 'service.html'].map(n => 'electron/periphery/' + n));
    assert.ok(pkg.dependencies.typescript && !pkg.dependencies.vite);
    assert.match(pkg.scripts['build:desktop'], /node scripts\/compile-periphery-runtime\.cjs --check &&/);
    for (const name of ['electron-builder.yml', 'electron-builder.voice.yml']) {
        const yaml = read(name).replaceAll('\r\n', '\n');
        const rule = yaml.match(/^  - from: outer\/application\n    to: periphery-factory\n    filter: (\[.*\])$/m);
        assert.ok(rule, name);
        assert.deepEqual(JSON.parse(rule[1]).sort(), factory);
        const unpack = yaml.match(/^asarUnpack:\n((?:  - [^\n]+\n)+)/m)[1].trimEnd().split('\n').map(line => line.slice(4).replaceAll('"', ''));
        for (const file of spec.host)
            assert.ok(unpack.some(pattern => path.posix.matchesGlob(file, pattern)), name + ': ' + file);
        for (const file of ['package.json', 'lib/typescript.js', 'lib/lib*.d.ts'])
            assert.ok(unpack.includes('**/' + typescript + file), name + ': ' + file);
    }
    assert.ok(read('.github/workflows/release-clean-install.yml').includes('name: ailis-v' + pkg.version + '-${{ matrix.target }}-${{ github.sha }}'));
});

test('package probe requires exact factory contents, physical worker dependencies and matching source hashes', t => {
    const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis layout '));
    t.after(() => fs.rmSync(resources, { recursive: true, force: true }));
    const unpacked = path.join(resources, 'app.asar.unpacked');
    const write = (file, text) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    };
    const templates = path.join(resources, 'periphery-factory');
    const rows = packaged.sourceFiles.map(file => {
        write(spec.host.includes(file) ? path.join(unpacked, file) : path.join(templates, path.basename(file)), file);
        return { file, sha256: createHash('sha256').update(file).digest('hex') };
    });
    write(path.join(unpacked, typescript, 'package.json'), '{"main":"./lib/typescript.js"}');
    const lib = path.join(unpacked, typescript, 'lib/typescript.js');
    write(lib, '');
    const check = () => packaged.checkLayout(resources, rows);
    assert.doesNotThrow(check);
    const aliases = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis layout alias '));
    const alias = path.join(aliases, 'parent');
    fs.symlinkSync(path.dirname(resources), alias, process.platform === 'win32' ? 'junction' : 'dir');
    try {
        const viaAlias = path.join(alias, path.basename(resources));
        assert.equal(packaged.checkLayout(viaAlias, rows).templates, fs.realpathSync.native(templates));
    } finally {
        fs.unlinkSync(alias);
        fs.rmdirSync(aliases);
    }
    write(path.join(templates, 'unlisted.ts'), '');
    assert.throws(check, /Unexpected factory payload/);
    fs.unlinkSync(path.join(templates, 'unlisted.ts'));
    fs.unlinkSync(lib);
    assert.throws(check, /typescript\.js/);
    write(lib, '');
    write(path.join(templates, 'main.ts'), 'changed');
    assert.throws(check, /outer\/application\/main\.ts/);
    fs.unlinkSync(path.join(templates, 'README.md'));
    assert.throws(check, /Unexpected factory payload/);
});
