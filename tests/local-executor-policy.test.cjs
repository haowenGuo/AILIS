'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkSource } = require('../scripts/local-executor-policy.cjs');

test('release requires source, archived and installed GPT and local executor checks', () => {
    const read = name => fs.readFileSync(path.resolve(__dirname, '..', name), 'utf8');
    const pkg = JSON.parse(read('package.json'));
    const flow = read('.github/workflows/release-clean-install.yml');
    assert.ok(flow.includes('name: ailis-v' + pkg.version + '-${{ matrix.target }}-${{ github.sha }}'));
    assert.match(flow, /run: pnpm test:desktop-llm/);
    for (const file of ['chatgpt-plan.test.cjs','chatgpt-tools.test.cjs']) {
        assert.ok(pkg.scripts['test:desktop-llm'].includes('tests/' + file));
    }
    assert.match(read('scripts/build-native-release.mjs'), /verify-packaged-gpt\.cjs/);
    assert.match(read('scripts/validate-clean-install.ps1'), /verify-packaged-gpt\.cjs'\) \$installRoot/);
    assert.match(read('scripts/publish-native-release.py'), /nsis\/installed-gpt\.json/);
});
const root = path.resolve(__dirname, '..');

test('rejects alternate CLI launch paths and installer/dependency regressions', () => {
    for (const [file, code] of [
        ['electron/tools/runner.cjs', 'spawn("codex", args)'],
        ['electron/helpers/start.js', 'execFileSync("CoDeX.ExE", args)'],
        ['electron/bridge.cjs', "require('../scripts/codex-transport-comparison.cjs')"],
        ['scripts/gaia-v3/worker.cjs', 'process.env.AILIS_CODEX_EXEC_BINARY = pin'],
        ['scripts/boot.cjs', 'process.env.AILIS_EXEC_BACKEND'],
        ['scripts/bundle-codex-exec.cjs', ''],
        ['package.json', '{"dependencies":{"@openai/codex":"latest"}}'],
        ['pnpm-lock.yaml', '  @openai/codex-win32-x64@1.0.0:'],
        ['.github/workflows/release.yml', 'run: node scripts/install-codex-exec.cjs'],
        ['electron/main.cjs', "const argv = ['exec-server'];"]
    ]) assert.throws(() => checkSource(file, code), /External CLI|Stale external/, file);
    checkSource('electron/codex-model-bridge.cjs', 'https://chatgpt.com/backend-api/codex/responses');
    checkSource('electron/codex-cli-contract.cjs', 'const CODEX_EXEC_COMMAND_DESCRIPTION = "exec_command"');
});

test('both desktop configurations inherit the checked build hooks', () => {
    for (const file of ['electron-builder.yml', 'electron-builder.voice.yml']) {
        const config = fs.readFileSync(path.join(root, file), 'utf8');
        assert.match(config, /^extends: \.\/electron-builder\.runtime\.cjs\s*$/m);
        assert.doesNotMatch(config, /^(beforePack|afterPack):/m);
    }
    const hooks = fs.readFileSync(path.join(root, 'electron-builder.runtime.cjs'), 'utf8');
    assert.match(hooks, /executorPolicy\.checkCheckout\(/);
    assert.match(hooks, /executorPolicy\.checkPackage\(/);
    const release = fs.readFileSync(path.join(root, 'scripts/build-native-release.mjs'), 'utf8');
    assert.match(release, /executorPolicy\.checkPackage\(/);
});

test('a new process runs a shell with a system-only PATH and stale backend settings', () => {
    const { spawnSync } = require('node:child_process');
    const windows = process.platform === 'win32';
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    const env = {
        PATH: windows ? path.join(systemRoot, 'System32') : '/bin:/usr/bin',
        ...(windows ? { SystemRoot: systemRoot, WINDIR: systemRoot } : {}),
        AILIS_EXEC_BACKEND: 'codex',
        AILIS_CODEX_EXEC_BINARY: path.join(root, 'nonexistent', 'codex.exe')
    };
    const result = spawnSync(process.execPath, ['-e', `
        const { AilisExecRuntime } = require('./electron/ailis-exec-runtime.cjs');
        const shell = new AilisExecRuntime();
        // A cold Windows shell can return a live session at the first yield.
        // Collect incremental output without launching the command a second time.
        async function probe() {
            let result = await shell.execCommand({ cmd: 'echo AILIS_SELF_HOSTED', login: false }, {workdir: process.cwd()});
            let output = result.output;
            for (let polls = 0; result.session_id && polls < 6; polls++) {
                result = await shell.writeStdin({ session_id: result.session_id, chars: '', yield_time_ms: 5000 });
                output += result.output;
            }
            if (result.session_id) throw Error('Shell probe still running after six polls');
            if (result.exit_code !== 0 || output.trim() !== 'AILIS_SELF_HOSTED') {
                throw Error('Shell probe failed: exit=' + result.exit_code + ', output bytes=' + Buffer.byteLength(output));
            }
            process.stdout.write(output.trim());
        }
        probe().finally(() => shell.shutdown());
    `], { cwd: root, env, windowsHide: true, timeout: 50000, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'AILIS_SELF_HOSTED');
});
