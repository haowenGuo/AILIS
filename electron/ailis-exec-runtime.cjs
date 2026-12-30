'use strict';

// AILIS owns the shell, output cursors and the lifetime of each command.
// All permission/workdir checks happen in ComputerRuntime before dispatch.
const { spawn } = require('node:child_process');
const { randomInt, randomBytes } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { performance } = require('node:perf_hooks');
const { constants } = require('node:os');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { getDefaultPlatformAdapter } = require('./ailis-platform-adapter.cjs');
const { shellArgsForExecutable } = require('./ailis-shell-launch.cjs');
const { HeadTailBuffer, truncatedOutput, responseText } = require('./ailis-exec-output.cjs');

function integer(value, fallback, name) {
    if (value == null) return fallback;
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(name + ' must be a non-negative integer');
    return value;
}

function execYield(value) {
    const ms = integer(value, 10000, 'yield_time_ms');
    return Math.min(30000, Math.max(process.platform === 'win32' ? 10000 : 250, ms));
}

function defaultShell(platform) {
    if (!platform.isWindows()) return platform.defaultShellExecutable();
    const env = platform.env;
    if (!env.AILIS_WINDOWS_SHELL && !env.AILIS_POWERSHELL && env.ProgramFiles) {
        const pwsh = path.join(env.ProgramFiles, 'PowerShell', '7', 'pwsh.exe');
        if (existsSync(pwsh)) return pwsh;
    }
    return platform.windowsPowerShellExecutable();
}

function waitForClose(record, timeout) {
    if (record.closed) return Promise.resolve();
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer);
            record.events.off('close', done);
            resolve();
        };
        const timer = setTimeout(done, timeout);
        record.events.once('close', done);
    });
}

class AilisExecRuntime {
    constructor(platform = getDefaultPlatformAdapter()) {
        this.platform = platform;
        this.records = new Map();
        this.closing = false;
    }

    start(record, args, workdir) {
        const shell = args.shell || defaultShell(this.platform);
        const argv = shellArgsForExecutable(shell, args.cmd || args.command, { login: args.login !== false });
        const output = chunk => record.pending.push(chunk);
        const close = (code, signal) => {
            if (record.closed) return;
            record.closed = true;
            const n = typeof signal === 'string' ? constants.signals[signal] : signal;
            record.exitCode = n ? 128 + n : Number.isInteger(code) ? code : 1;
            record.events.emit('close');
        };
        if (record.tty) {
            const spec = this.platform.ptySpawnOptions({ executable: shell, args: argv, cwd: workdir, env: args.env });
            const terminal = require('node-pty').spawn(spec.executable, spec.args, spec.options);
            record.terminal = terminal;
            terminal.onData(output);
            terminal.onExit(({exitCode, signal}) => {
                close(exitCode, signal);
                // Release the ConPTY relay, not a potentially reused PID.
                if (process.platform === 'win32') terminal._agent?._conoutSocketWorker?.dispose?.();
            });
            return;
        }
        const child = spawn(shell, argv, {
            ...this.platform.shellSpawnOptions({ cwd: workdir, env: args.env }),
            shell: false, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32'
        });
        record.child = child;
        const fail = error => { record.failure = error; };
        child.once('error', fail);
        for (const stream of [child.stdout, child.stderr]) {
            stream.setEncoding('utf8');
            stream.on('data', output);
            stream.once('error', fail);
        }
        // 'exit' can precede the last stderr/stdout chunks.
        child.once('close', close);
    }

    async execCommand(args, { workdir, runId = '', nested = false } = {}) {
        if (this.closing) throw new Error('AILIS command runtime is closed');
        const maxTokens = integer(args.max_output_tokens, nested ? undefined : 10000, 'max_output_tokens');
        const waitMs = execYield(args.yield_time_ms);
        // Never evict or replay a running command to make space for another one.
        if (this.records.size >= 64) throw new Error('Too many command sessions; poll or stop an existing session');
        let id;
        do { id = String(randomInt(10000, 100000)); } while (this.records.has(id));
        const record = {
            id, runId, tty: args.tty === true, closed: false, pending: new HeadTailBuffer(),
            events: new EventEmitter(), lock: Promise.resolve()
        };
        this.records.set(id, record);
        try {
            this.start(record, args, workdir);
            return await this.readResult(record, waitMs, maxTokens);
        } catch (error) {
            if (!record.closed && (record.child || record.terminal)) await this.terminate(id);
            this.records.delete(id);
            throw error;
        }
    }

    async readResult(record, waitMs, maxTokens) {
        const start = performance.now();
        await waitForClose(record, waitMs);
        if (record.closed) this.records.delete(record.id);
        if (record.failure) throw record.failure;
        const output = record.pending;
        record.pending = new HeadTailBuffer();
        return {
            chunk_id: randomBytes(3).toString('hex'),
            wall_time_seconds: (performance.now() - start) / 1000,
            original_token_count: Math.ceil(output.totalBytes / 4),
            output: truncatedOutput(output, maxTokens),
            ...(record.closed ? { exit_code: record.exitCode } : { session_id: Number(record.id) })
        };
    }

    async writeStdin(args, { nested = false } = {}) {
        const record = this.records.get(String(args.session_id));
        if (!record) throw new Error('Unknown process: ' + args.session_id);
        const input = args.chars ?? '';
        if (typeof input !== 'string') throw new TypeError('chars must be a string');
        const maxTokens = integer(args.max_output_tokens, nested ? undefined : 10000, 'max_output_tokens');
        const requested = integer(args.yield_time_ms, 250, 'yield_time_ms');
        const waitMs = input ? Math.min(30000, Math.max(250, requested)) : Math.min(300000, Math.max(5000, requested));
        // Serialize consumers of one cursor; unrelated commands remain parallel.
        const previous = record.lock;
        let unlock;
        record.lock = new Promise(resolve => { unlock = resolve; });
        await previous;
        try {
            if (this.records.get(record.id) !== record) throw new Error('Unknown process: ' + record.id);
            if (input) {
                if (record.closed) throw new Error('Process has already exited');
                // ConPTY expects Enter as CR; a bare LF can echo without submitting.
                if (record.tty) record.terminal.write(process.platform === 'win32' ? input.replace(/\r?\n/g, '\r') : input);
                else if (input === '\x03') await this.signal(record, 'SIGINT');
                else throw new Error('stdin is closed; rerun with tty=true for interactive input');
            }
            return await this.readResult(record, waitMs, maxTokens);
        } finally { unlock(); }
    }

    async signal(record, signal) {
        if (record.closed) return;
        if (record.tty) return record.terminal.kill();
        const child = record.child;
        if (!child?.pid) return;
        if (process.platform === 'win32') {
            if (child.exitCode == null && child.signalCode == null) await this.platform.killProcessTree(child, signal);
        } else {
            // Each pipe command leads its own POSIX process group.
            try { process.kill(-child.pid, signal); }
            catch (error) { if (error.code !== 'ESRCH') throw error; }
        }
    }

    async terminate(id) {
        const record = this.records.get(String(id));
        if (!record) throw new Error('Unknown process: ' + id);
        if (!record.stopping) record.stopping = (async () => {
            await this.signal(record, 'SIGKILL');
            await waitForClose(record, 15000);
            if (!record.closed) throw new Error('Command did not stop: ' + record.id);
            this.records.delete(record.id);
            return { killed: true };
        })();
        return record.stopping;
    }

    async stopOwnedRun(runId) {
        const owned = [...this.records.values()].filter(r => r.runId === runId);
        const results = await Promise.allSettled(owned.map(r => this.terminate(r.id)));
        return results.every(r => r.status === 'fulfilled');
    }

    async shutdown() {
        this.closing = true;
        await Promise.all([...this.records.keys()].map(id => this.terminate(id)));
    }
}

module.exports = { AilisExecRuntime, execYield, responseText };
