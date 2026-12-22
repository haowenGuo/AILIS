import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { CodexExecRuntime } = require('../electron/codex-exec-runtime.cjs');
const { defaultBinary } = require('../electron/codex-exec-client.cjs');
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

test('real pinned Codex exec-server contracts', { timeout: 120000 }, async t => {
    assert.ok(fs.existsSync(defaultBinary()), 'Install the pinned binary before running real integration tests');
    const runtime = new CodexExecRuntime();
    const options = { workdir: root, nested: true, runId: 'native-contracts' };
    try {
        await t.test('starts official version without model authentication', async () => {
            const info = await runtime.client.start();
            assert.equal(info.executorVersion, '0.159.0');
            assert.notEqual(runtime.client.home, process.env.CODEX_HOME);
        });
        const pid = runtime.client.child.pid;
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
        await t.test('multiple calls reuse one exec-server process', async () => {
            assert.equal(runtime.client.child.pid, pid);
        });
        await t.test('parallel commands have isolated outputs', async () => {
            const values = await Promise.all(['order', 'utf8', 'cwd'].map(mode => runtime.execCommand({ cmd: command(mode) }, options)));
            assert.equal(values[0].output.replaceAll('\r', ''), 'A_STDOUT\nB_STDERR\nC_STDOUT\n');
            assert.equal(values[1].output, '\u4e2d');
            const normalize = value => process.platform === 'win32' ? fs.realpathSync.native(value.trim()).toLowerCase() : fs.realpathSync.native(value.trim());
            assert.equal(normalize(values[2].output), normalize(root));
        });
        await t.test('write_stdin returns new output, not the previous snapshot', async () => {
            const duration = process.platform === 'win32' ? 11200 : 1400;
            const first = await runtime.execCommand({ cmd: command('long', duration), yield_time_ms: 250 }, options);
            assert.match(first.output, /FIRST/);
            assert.ok(first.session_id);
            const second = await runtime.writeStdin({ session_id: first.session_id, yield_time_ms: 5000 }, options);
            assert.match(second.output, /LAST/);
            assert.ok(!second.output.includes('FIRST'));
            assert.equal(second.exit_code, 0);
            assert.ok(second.wall_time_seconds < 4, 'poll time must not be cumulative process age');
        });
        await t.test('ordinary input to a non-TTY session is rejected', async () => {
            const duration = process.platform === 'win32' ? 11200 : 1400;
            const first = await runtime.execCommand({ cmd: command('long', duration), yield_time_ms: 250 }, options);
            await assert.rejects(runtime.writeStdin({ session_id: first.session_id, chars: 'not writable' }, options), /stdin is closed/);
            await runtime.terminate(first.session_id);
        });
        await t.test('native PTY accepts stdin and reports the reply', async () => {
            const first = await runtime.execCommand({ cmd: command('echo'), tty: true, yield_time_ms: 250 }, options);
            assert.match(first.output, /READY/);
            assert.ok(first.session_id);
            const reply = await runtime.writeStdin({ session_id: first.session_id, chars: 'hello\n', yield_time_ms: 1000 }, options);
            assert.match(reply.output, /REPLY:hello/);
            assert.equal(reply.exit_code, 0);
        });
        await t.test('signal exit retains a numeric failure code', { skip: process.platform === 'win32' }, async () => {
            const r = await runtime.execCommand({ cmd: command('signal') }, options);
            assert.equal(r.exit_code, 143);
            assert.equal(r.session_id, undefined);
        });
        await t.test('rejects an unverified binary instead of falling back', async () => {
            const isolated = new CodexExecRuntime({ binary: fixture });
            try {
                await assert.rejects(isolated.client.start(), /SHA256 mismatch/);
                assert.equal(isolated.client.child, undefined);
            } finally { await isolated.shutdown(); }
        });
        await t.test('close during startup cannot launch a late server', async () => {
            const isolated = new CodexExecRuntime();
            const starting = isolated.client.start();
            await isolated.shutdown();
            await assert.rejects(starting, /closed during startup/);
            assert.equal(isolated.client.child, undefined);
        });
        await t.test('normal shutdown cleans up the owned native child process', async () => {
            const isolated = new CodexExecRuntime();
            try {
                const first = await isolated.execCommand({ cmd: command('hold'), yield_time_ms: 250 }, options);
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
                runtime.execCommand({ cmd: command('hold'), yield_time_ms: 250 }, { ...options, runId: 'owner-one' }),
                runtime.execCommand({ cmd: command('hold'), yield_time_ms: 250 }, { ...options, runId: 'owner-two' })
            ]);
            assert.ok(first.session_id && second.session_id);
            assert.equal(await runtime.stopOwnedRun('owner-one'), true);
            assert.equal(runtime.records.has(String(first.session_id)), false);
            const other = runtime.records.get(String(second.session_id));
            assert.ok(other && !other.exited);
            assert.equal(await runtime.stopOwnedRun('owner-two'), true);
        });
        await t.test('protocol failure is not silently retried or downgraded', async () => {
            const isolated = new CodexExecRuntime();
            try {
                await isolated.client.start();
                isolated.client.child.kill('SIGKILL');
                await isolated.client.closed;
                await assert.rejects(isolated.execCommand({ cmd: command('cwd') }, options), /exec-server/);
                assert.equal(isolated.client.nextId, 2, 'no command was replayed');
            } finally { await isolated.shutdown(); }
        });
    } finally { await runtime.shutdown(); }
});

test('AILIS permission and Code Mode integration', { timeout: 30000 }, async t => {
    const terminal = new ComputerRuntime({ workspaceRoot: root, platformAdapter: platform });
    assert.ok(terminal.nativeExec instanceof CodexExecRuntime, 'mainline must select native exec without an evaluation-only switch');
    const dispatchRuntime = { workspaceRoot: root, workspaceDir: root, platformAdapter: platform };
    const exec = new AILISCodeModeRuntime({ async dispatchTool({ tool, args, context: nestedContext }) {
        const ctx = { ...context, ...nestedContext };
        if (tool === 'exec_command') return terminal.execCommand(args, ctx, dispatchRuntime);
        if (tool === 'write_stdin') return terminal.writeStdin(args, ctx);
        throw new Error('Unexpected tool: ' + tool);
    } });
    try {
        await t.test('permission check happens before the native server starts', async () => {
            const blocked = await terminal.execCommand({ cmd: command('cwd'), workdir: root }, {}, dispatchRuntime);
            assert.equal(blocked.details.status, 'needs_approval');
            assert.equal(terminal.nativeExec.client.child, undefined);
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
            const args = { cmd: command('hold'), workdir: root, yield_time_ms: 250 };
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
