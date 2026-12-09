'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const {seedApplication} = require('../electron/periphery/host.cjs');
const factory = path.resolve(__dirname, '../outer/application');

function profile(t) {
    const p = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-v17-seed-'));
    t.after(() => fs.rmSync(p, {recursive: true, force: true}));
    return p;
}
test('fresh profile gets just factory entry points; upgrade preserves edits and deleted optional service', t => {
    const p = profile(t), root = seedApplication(p, factory);
    assert.equal(root, path.join(fs.realpathSync.native(p), 'workspace/outer/application'));
    assert.deepEqual(fs.readdirSync(root).sort(), ['README.md', 'context.ts', 'main.ts', 'service.ts']);
    fs.writeFileSync(path.join(root, 'main.ts'), '// personal change');
    fs.unlinkSync(path.join(root, 'service.ts'));
    assert.equal(seedApplication(p, factory), root);
    assert.equal(fs.readFileSync(path.join(root, 'main.ts'), 'utf8'), '// personal change');
    assert.equal(fs.existsSync(path.join(root, 'service.ts')), false);
});
test('does not adopt an unrelated same-name project in a v1.6 workspace', t => {
    const p = profile(t), root = path.join(p, 'workspace/outer/application');
    fs.mkdirSync(root, {recursive: true});
    fs.writeFileSync(path.join(root, 'main.ts'), 'unrelated');
    assert.throws(() => seedApplication(p, factory), /left untouched/);
    assert.equal(fs.readFileSync(path.join(root, 'main.ts'), 'utf8'), 'unrelated');
    assert.equal(fs.existsSync(path.join(p, 'periphery-v1.owner')), false);
});
test('interrupted factory install can resume without overwriting source', t => {
    const p = profile(t), root = seedApplication(p, factory);
    fs.unlinkSync(path.join(p, 'periphery-v1.owner'));
    assert.equal(seedApplication(p, factory), root);
});
