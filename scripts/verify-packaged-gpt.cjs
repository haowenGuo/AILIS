'use strict';
// Run from build Node. Test bodies run under the target binary and load the
// production modules from its ASAR. No profile, network account, or CLI needed.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { checkPackage, archiveReader } = require('./local-executor-policy.cjs');
const [dir, manifest, report] = process.argv.slice(2).map(p => path.resolve(p));
const identity = JSON.parse(fs.readFileSync(manifest, 'utf8'));
assert.equal(identity.platform, process.platform);
assert.equal(identity.arch, process.arch);
checkPackage(dir, process.platform);
const mac = process.platform === 'darwin';
const archive = path.join(dir, mac ? 'Contents/Resources' : 'resources', 'app.asar');
const executable = path.join(dir, mac ? 'Contents/MacOS/AILIS' : process.platform === 'win32' ? 'AILIS.exe' : 'ailis');
const meta = JSON.parse(archiveReader().extractFile(archive, 'package.json'));
assert.equal(meta.ailisSourceCommit, identity.commit);
assert.equal(meta.version, identity.version);
const tests = {};
for (const [key, min] of [['plan', 4], ['tools', 7]]) {
    const suite = path.resolve(__dirname, '../tests/chatgpt-' + key + '.test.cjs');
    const tap = execFileSync(executable, ['--test-reporter=tap', suite], {
        cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 90000,
        env: {...process.env, ELECTRON_RUN_AS_NODE: '1', AILIS_TEST_ASAR: archive, NODE_PATH: '', NODE_OPTIONS: ''}
    });
    tests[key] = Number(tap.match(/^# pass (\d+)/m)?.[1]);
    assert.ok(tests[key] >= min && /^# fail 0\s*$/m.test(tap) &&
        !/^# (cancelled|skipped|todo) [1-9]/m.test(tap), 'Incomplete packaged GPT suite: ' + key);
}
const evidence = {success:true, commit:identity.commit, version:meta.version, tests,
    localExecutorOnly:true, asarSha256:createHash('sha256').update(fs.readFileSync(archive)).digest('hex'),
    login:'loopback fixtures', realProviderRequests:false};
fs.writeFileSync(report, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence));
