import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { AilisExecRuntime } = require('../electron/ailis-exec-runtime.cjs');
const { ComputerRuntime } = require('../electron/ailis-computer-tool.cjs');
const { AILISPlatformAdapter } = require('../electron/ailis-platform-adapter.cjs');
const { AILISCodeModeRuntime } = require('../electron/ailis-code-mode-runtime.cjs');
const { createExecToolSpec } = require('../electron/codex-code-mode-protocol.cjs');
const { getToolContract } = require('../electron/ailis-tool-contracts.cjs');

const fixture = fileURLToPath(new URL('./fixtures/codex-exec-child.cjs', import.meta.url));
const quote = text => "'" + text.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'";
function command(mode, ...args) {
    return (process.platform === 'win32' ? '& ' : '') +
        [process.execPath, fixture, mode, ...args.map(String)].map(quote).join(' ') +
        (process.platform === 'win32' ? '; exit $LASTEXITCODE' : '');
}
class TestPlatform extends AILISPlatformAdapter { protectedRoots() { return []; } }
const context = { approved: true, permissionProfile: 'danger-full-access', sessionId: 'native-contracts', runId: 'native-contracts' };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-native-contracts-'));
const platform = new TestPlatform({ platform: process.platform });

test('desktop and evaluation entry points do not require an external command server', () => {
    const base = new URL('../', import.meta.url);
    for (const name of ['electron/codex-exec-client.cjs', 'electron/codex-exec-runtime.cjs',
        'electron/codex-exec-release.json', 'scripts/install-codex-exec.cjs', 'scripts/bundle-codex-exec.cjs']) {
        assert.equal(fs.existsSync(new URL(name, base)), false, name);
    }
    for (const name of ['electron/ailis-exec-runtime.cjs', 'electron/ailis-computer-tool.cjs',
        'electron-builder.runtime.cjs', 'scripts/build-native-release.mjs', 'scripts/gaia-v3/worker.cjs',
        '.github/workflows/release-clean-install.yml']) {
        const source = fs.readFileSync(new URL(name, base), 'utf8');
        assert.doesNotMatch(source, /AILIS_(?:CODEX_EXEC_BINARY|EXEC_BACKEND)|codex\.exe|(?:install|bundle)-codex-exec|codex-exec-(?:runtime|client|release)/i, name);
    }
});

test('AILIS command sessions', { timeout: 120000 }, async t => {
    const runtime = new AilisExecRuntime();
    const options = { workdir: root, nested: true, runId: 'native-contracts' };
    try {
        await t.test('no external EXEC dependency even with a stale override', async t => {
            const before = process.env.AILIS_CODEX_EXEC_BINARY;
            const backend = process.env.AILIS_EXEC_BACKEND;
            process.env.AILIS_EXEC_BACKEND = 'codex';
            process.env.AILIS_CODEX_EXEC_BINARY = path.join(root, 'missing', 'codex.exe');
            t.after(() => {
                if (backend === undefined) delete process.env.AILIS_EXEC_BACKEND;
                else process.env.AILIS_EXEC_BACKEND = backend;
                if (before === undefined) delete process.env.AILIS_CODEX_EXEC_BINARY;
                else process.env.AILIS_CODEX_EXEC_BINARY = before;
            });
            const terminal = new ComputerRuntime({workspaceRoot:root});
            try {
                const r = await terminal.execCommand({cmd:command('cwd')}, context,
                    {workspaceRoot:root,workspaceDir:root,platformAdapter:platform});
                assert.equal(r.details.exit_code, 0, r.content[0].text);
                assert.equal(fs.realpathSync.native(r.details.output.trim()), fs.realpathSync.native(root));
                assert.equal(terminal.commands.records.size, 0);
            } finally { await terminal.shutdown(); }
        });
        await t.test('merges stdout and stderr without regrouping streams', async () => {
            const r = await runtime.execCommand({ cmd: command('order') }, options);
            assert.equal(r.output.replaceAll('\r', ''), 'A_STDOUT\nB_STDERR\nC_STDOUT\n');
            assert.equal(r.exit_code, 0);
        });
        await t.test('preserves UTF8 characters across native chunks', async () => {
            const r = await runtime.execCommand({ cmd: command('utf8') }, options);
            assert.equal(r.output, '\u4e2d');
        });
        await t.test('explicit token cap retains the final diagnostic and exit status', async () => {
            const r = await runtime.execCommand({ cmd: command('large'), max_output_tokens: 500 }, options);
            assert.equal(r.exit_code, 42);
            assert.match(r.output, /HEAD/);
            assert.match(r.output, /FINAL_DIAGNOSTIC/);
            assert.match(r.output, /tokens truncated/);
        });
        await t.test('omitted nested budget leaves inner output intact', async () => {
            const r = await runtime.execCommand({ cmd: command('large') }, options);
            assert.equal(r.output.length, 6023);
            assert.ok(!r.output.includes('truncated'));
        });
        await t.test('collection cap preserves original head and actual tail', async () => {
            const r = await runtime.execCommand({ cmd: command('buffer-cap') }, options);
            assert.match(r.output, /^HEAD/);
            assert.match(r.output, /FINAL_DIAGNOSTIC\n$/);
            assert.match(r.output, /bytes omitted/);
        });
        await t.test('parallel commands have isolated outputs', async () => {
            const values = await Promise.all(['order', 'utf8', 'cwd'].map(mode => runtime.execCommand({ cmd: command(mode) }, options)));
            assert.equal(values[0].output.replaceAll('\r', ''), 'A_STDOUT\nB_STDERR\nC_STDOUT\n');
            assert.equal(values[1].output, '\u4e2d');
            const normalize = value => process.platform === 'win32' ? fs.realpathSync.native(value.trim()).toLowerCase() : fs.realpathSync.native(value.trim());
            assert.equal(normalize(values[2].output), normalize(root));
        });
        await t.test('write_stdin returns new output, not the previous snapshot', async () => {
            const duration = process.platform === 'win32' ? 11200 : 2500;
            const first = await runtime.execCommand({ cmd: command('long', duration), yield_time_ms: 1500 }, options);
            assert.match(first.output, /FIRST/);
            assert.ok(first.session_id);
            const second = await runtime.writeStdin({ session_id: first.session_id, yield_time_ms: 5000 }, options);
            assert.match(second.output, /LAST/);
            assert.ok(!second.output.includes('FIRST'));
            assert.equal(second.exit_code, 0);
            assert.ok(second.wall_time_seconds < 4, 'poll time must not be cumulative process age');
        });
        await t.test('ordinary input to a non-TTY session is rejected', async () => {
            const duration = process.platform === 'win32' ? 11200 : 2500;
            const first = await runtime.execCommand({ cmd: command('long', duration), yield_time_ms: 1500 }, options);
            await assert.rejects(runtime.writeStdin({ session_id: first.session_id, chars: 'not writable' }, options), /stdin is closed/);
            await runtime.terminate(first.session_id);
        });
        await t.test('native PTY accepts stdin and reports the reply', async () => {
            const first = await runtime.execCommand({ cmd: command('echo'), tty: true, yield_time_ms: 1500 }, options);
            assert.match(first.output, /READY/);
            assert.ok(first.session_id);
            const reply = await runtime.writeStdin({ session_id: first.session_id, chars: 'hello\n', yield_time_ms: 4000 }, options);
            assert.match(reply.output, /REPLY:hello/);
            assert.equal(reply.exit_code, 0);
        });
        await t.test('signal exit retains a numeric failure code', { skip: process.platform === 'win32' }, async () => {
            const r = await runtime.execCommand({ cmd: command('signal') }, options);
            assert.equal(r.exit_code, 143);
            assert.equal(r.session_id, undefined);
        });
        await t.test('failure to spawn is reported once, without replay', async () => {
            await assert.rejects(runtime.execCommand({cmd:command('cwd'), shell:path.join(root,'missing-shell')},options), /ENOENT/);
            assert.equal(runtime.records.size,0);
        });
        await t.test('shutdown rejects subsequent starts', async () => {
            const isolated = new AilisExecRuntime();
            await isolated.shutdown();
            await assert.rejects(isolated.execCommand({cmd:command('cwd')},options), /closed/);
        });
        await t.test('normal shutdown cleans up the owned native child process', async () => {
            const isolated = new AilisExecRuntime();
            try {
                const first = await isolated.execCommand({ cmd: command('hold'), yield_time_ms: 1500 }, options);
                const pid = Number(first.output.match(/PID:(\d+)/)?.[1]);
                assert.ok(pid > 0 && pid !== process.pid);
                await isolated.shutdown();
                let alive = true;
                for (let i = 0; i < 40 && alive; i++) {
                    try {
                        process.kill(pid, 0);
                        if (process.platform === 'linux' && /\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'))) alive = false;
                    } catch (error) {
                        if (error.code === 'ESRCH' || error.code === 'ENOENT') alive = false;
                        else throw error;
                    }
                    if (alive) await new Promise(resolve => setTimeout(resolve, 50));
                }
                assert.equal(alive, false, 'native exec child must not survive normal backend shutdown');
            } finally { await isolated.shutdown(); }
        });
        await t.test('run cleanup terminates only that run, not another session', async () => {
            const [first, second] = await Promise.all([
                runtime.execCommand({ cmd: command('hold'), yield_time_ms: 1500 }, { ...options, runId: 'owner-one' }),
                runtime.execCommand({ cmd: command('hold'), yield_time_ms: 1500 }, { ...options, runId: 'owner-two' })
            ]);
            assert.ok(first.session_id && second.session_id);
            assert.equal(await runtime.stopOwnedRun('owner-one'), true);
            assert.equal(runtime.records.has(String(first.session_id)), false);
            const other = runtime.records.get(String(second.session_id));
            assert.ok(other && !other.closed);
            assert.equal(await runtime.stopOwnedRun('owner-two'), true);
        });
    } finally { await runtime.shutdown(); }
});

test('AILIS permission and Code Mode integration', { timeout: 30000 }, async t => {
    const terminal = new ComputerRuntime({ workspaceRoot: root, platformAdapter: platform });
    assert.ok(terminal.commands instanceof AilisExecRuntime, 'mainline must use local command sessions');
    const dispatchRuntime = { workspaceRoot: root, workspaceDir: root, platformAdapter: platform };
    const exec = new AILISCodeModeRuntime({ async dispatchTool({ tool, args, context: nestedContext }) {
        const ctx = { ...context, ...nestedContext };
        if (tool === 'exec_command') return terminal.execCommand(args, ctx, dispatchRuntime);
        if (tool === 'write_stdin') return terminal.writeStdin(args, ctx);
        throw new Error('Unexpected tool: ' + tool);
    } });
    try {
        await t.test('permission check happens before the shell starts', async () => {
            const blocked = await terminal.execCommand({ cmd: command('cwd'), workdir: root }, {}, dispatchRuntime);
            assert.equal(blocked.details.status, 'needs_approval');
            assert.equal(terminal.commands.records.size, 0);
        });
        const tool = createExecToolSpec(['exec_command', 'write_stdin'].map(name => ({
            type: 'function', name, parameters: getToolContract(name).schema
        })));
        await t.test('real exec worker preserves the tail through both output layers', async () => {
            const args = { cmd: command('large'), workdir: root, max_output_tokens: 500 };
            let result = await exec.execute({ profileId: tool.x_ailis_code_mode_profile, context,
                input: '// @exec: {"yield_time_ms": 1000, "max_output_tokens": 1000}\n' +
                    'const r = await tools.exec_command(' + JSON.stringify(args) + '); text(r);' });
            for (let i = 0; result.status === 'running' && i < 15; i++) {
                result = await exec.wait({ cell_id: result.details.cell_id, yield_time_ms: 1000, max_tokens: 1000 });
            }
            assert.equal(result.status, 'completed', result.text);
            assert.match(result.text, /HEAD/);
            assert.match(result.text, /FINAL_DIAGNOSTIC/);
            assert.match(result.text, /"exit_code":42/);
        });
        await t.test('real exec worker sees a rejected stdin operation as an error', async () => {
            const args = { cmd: command('hold'), workdir: root, yield_time_ms: 1500 };
            let result = await exec.execute({ profileId: tool.x_ailis_code_mode_profile, context,
                input: '// @exec: {"yield_time_ms": 1000, "max_output_tokens": 1000}\n' +
                    'const r = await tools.exec_command(' + JSON.stringify(args) + '); ' +
                    'try { await tools.write_stdin({session_id:r.session_id,chars:"x"}); ' +
                    'text("WRONG_SUCCESS"); } catch(e) { text("EXPECTED_REJECTION:"+e.message); }' });
            for (let i = 0; result.status === 'running' && i < 20; i++) {
                result = await exec.wait({ cell_id: result.details.cell_id, yield_time_ms: 1000, max_tokens: 1000 });
            }
            assert.equal(result.status, 'completed', result.text);
            assert.match(result.text, /EXPECTED_REJECTION:.*stdin is closed/);
            assert.ok(!result.text.includes('WRONG_SUCCESS'));
        });
    } finally { exec.shutdown(); await terminal.shutdown(); }
});
