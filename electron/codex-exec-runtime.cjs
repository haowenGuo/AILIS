// The subprocess/PTY implementation is the unmodified official Codex binary.
// Collection semantics are ported from unified_exec/process_manager.rs at
// 687a119f0fcaace47e1f1abcc77cec6c813fd6da (Apache-2.0).
const { EventEmitter } = require('node:events');
const { randomBytes, randomInt, randomUUID } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { performance } = require('node:perf_hooks');
const { CodexExecClient } = require('./codex-exec-client.cjs');
const { HeadTailBuffer, truncatedOutput, responseText } = require('./codex-exec-output.cjs');

function integer(value, fallback, name) {
    if (value === undefined) return fallback;
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`${name} must be a non-negative integer`);
    return value;
}

function execYield(value) {
    const ms = integer(value, 10000, 'yield_time_ms');
    return Math.min(30000, Math.max(process.platform === 'win32' ? 10000 : 250, ms));
}

function shellArgv(shell, command, login = true) {
    const name = path.basename(shell).toLowerCase();
    if (['pwsh', 'pwsh.exe', 'powershell', 'powershell.exe'].includes(name)) {
        return [shell, ...(!login ? ['-NoProfile'] : []), '-Command', command];
    }
    if (['cmd', 'cmd.exe'].includes(name)) return [shell, '/c', command];
    return [shell, login ? '-lc' : '-c', command];
}

function waitForChange(record, version, timeout) {
    return new Promise(resolve => {
        const done = () => { clearTimeout(timer); record.events.removeListener('change', done); resolve(); };
        const timer = setTimeout(done, Math.max(0, timeout));
        record.events.once('change', done);
        if (record.version !== version) done();
    });
}

async function collectOutput(record, deadline) {
    const collected = new HeadTailBuffer();
    let postExitDeadline;
    for (;;) {
        const pending = record.pending;
        record.pending = new HeadTailBuffer();
        if (pending.totalBytes) {
            collected.pushBuffer(pending);
            if (performance.now() >= deadline) break;
            continue;
        }
        if (record.failure) throw new Error(record.failure);
        if (record.exited && record.closed) break;
        const now = performance.now();
        if (now >= deadline) break;
        if (record.exited) {
            postExitDeadline ??= Math.min(deadline, now + 50);
            if (now >= postExitDeadline) break;
        }
        await waitForChange(record, record.version, (postExitDeadline ?? deadline) - now);
    }
    return collected;
}

class CodexExecRuntime {
    constructor(options = {}) {
        this.client = options.client || new CodexExecClient(options);
        this.records = new Map();
        this.client.on('notification', (method, params) => {
            const record = this.records.get(String(params?.processId));
            if (!record) return;
            // Serialize event recovery with notifications already in flight.
            record.eventsTail = record.eventsTail.then(() => this.onEvent(record, method, params))
                .catch(error => { record.failure = error.message; this.changed(record); });
        });
        this.client.on('failure', error => {
            for (const record of this.records.values()) {
                record.failure = error.message;
                this.changed(record);
            }
        });
    }

    changed(record) { record.version++; record.events.emit('change'); }

    append(record, chunk) {
        record.pending.push(chunk);
        record.transcript.push(chunk);
        this.changed(record);
    }

    async onEvent(record, method, params) {
        if (!Number.isSafeInteger(params.seq)) throw new Error('exec-server event has no sequence number');
        if (params.seq <= record.seq) return;
        if (params.seq > record.seq + 1) {
            const recovered = await this.client.request('process/read', {
                processId: record.id, afterSeq: record.seq, maxBytes: null, waitMs: 0
            });
            for (const chunk of recovered.chunks) {
                if (chunk.seq > record.seq) {
                    this.append(record, Buffer.from(chunk.chunk, 'base64'));
                    record.seq = chunk.seq;
                }
            }
            record.seq = Math.max(record.seq, recovered.nextSeq - 1);
            record.exited ||= recovered.exited;
            record.closed ||= recovered.closed;
            if (recovered.exitCode !== null) record.exitCode = recovered.exitCode;
            record.failure ||= recovered.failure;
            this.changed(record);
            if (params.seq <= record.seq) return;
        }
        record.seq = params.seq;
        if (method === 'process/output') this.append(record, Buffer.from(params.chunk, 'base64'));
        else if (method === 'process/exited') { record.exited = true; record.exitCode = params.exitCode; }
        else if (method === 'process/closed') {
            record.closed = true;
            if (record.returnedExit) this.records.delete(record.id);
        }
        else throw new Error(`Unexpected exec-server process event: ${method}`);
        this.changed(record);
    }

    async prune() {
        if (this.records.size < 64) return;
        const candidates = [...this.records.values()].filter(record => !record.activeCalls)
            .sort((a, b) => Number(b.exited) - Number(a.exited) || a.lastUsed - b.lastUsed);
        const record = candidates[0];
        if (record) {
            if (!record.closed) await this.client.request('process/terminate', { processId: record.id });
            this.records.delete(record.id);
        }
    }

    async execCommand(args, { workdir, runId = '', nested = false } = {}) {
        if (args.args?.length || args.arguments?.length) {
            throw new Error('Codex exec_command accepts a shell command in cmd, not a separate args array');
        }
        const maxTokens = integer(args.max_output_tokens, nested ? undefined : 10000, 'max_output_tokens');
        const waitMs = execYield(args.yield_time_ms);
        const info = await this.client.start();
        await this.prune();
        let id;
        do { id = String(randomInt(10000, 100000)); } while (this.records.has(id));
        const record = {
            id, runId, tty: args.tty === true, exited: false, closed: false, exitCode: undefined,
            failure: null, seq: 0, version: 0, events: new EventEmitter(), eventsTail: Promise.resolve(),
            pending: new HeadTailBuffer(), transcript: new HeadTailBuffer(),
            activeCalls: 1, lock: Promise.resolve(), lastUsed: performance.now()
        };
        this.records.set(id, record);
        try {
            await this.client.request('process/start', {
                processId: id,
                argv: shellArgv(args.shell || info.shell.path, args.cmd || args.command, args.login !== false),
                cwd: pathToFileURL(workdir).href,
                env: { ...process.env, ...args.env },
                tty: record.tty, pipeStdin: false, arg0: null
            });
            // Codex checks an early exit for up to 150ms before starting the
            // model-visible output collection timer.
            const earlyDeadline = performance.now() + 150;
            while (!record.exited && !record.failure && performance.now() < earlyDeadline) {
                await waitForChange(record, record.version, earlyDeadline - performance.now());
            }
            return await this.readResult(record, waitMs, maxTokens);
        } catch (error) {
            // If start's acknowledgement was lost, never retry that command.
            // Keep the record for shutdown so a possibly started child is owned.
            record.failure = error.message;
            throw error;
        } finally { record.activeCalls--; }
    }

    async readResult(record, waitMs, maxTokens) {
        const start = performance.now();
        const output = await collectOutput(record, start + waitMs);
        const result = {
            chunk_id: randomBytes(3).toString('hex'),
            wall_time_seconds: (performance.now() - start) / 1000,
            original_token_count: Math.ceil(output.totalBytes / 4),
            output: truncatedOutput(output, maxTokens)
        };
        if (record.exited) {
            if (Number.isInteger(record.exitCode)) result.exit_code = record.exitCode;
            record.returnedExit = true;
            if (record.closed) this.records.delete(record.id);
        } else result.session_id = Number(record.id);
        record.lastUsed = performance.now();
        return result;
    }

    async writeStdin(args, { nested = false } = {}) {
        const record = this.records.get(String(args.session_id));
        if (!record) throw new Error(`Unknown process: ${args.session_id}`);
        const input = args.chars ?? '';
        if (typeof input !== 'string') throw new TypeError('chars must be a string');
        const maxTokens = integer(args.max_output_tokens, nested ? undefined : 10000, 'max_output_tokens');
        const requested = integer(args.yield_time_ms, 250, 'yield_time_ms');
        const waitMs = input ? Math.min(30000, Math.max(250, requested)) : Math.min(300000, Math.max(5000, requested));
        record.activeCalls++;
        const previous = record.lock;
        let unlock;
        record.lock = new Promise(resolve => { unlock = resolve; });
        await previous;
        try {
            if (input) {
                if (!record.tty) {
                    if (input !== '\x03') throw new Error('stdin is closed; rerun with tty=true for interactive input');
                    await this.client.request('process/signal', { processId: record.id, signal: 'interrupt' });
                } else {
                    const response = await this.client.request('process/write', {
                        processId: record.id, chunk: Buffer.from(input).toString('base64'), writeId: randomUUID()
                    });
                    if (response.status !== 'accepted') throw new Error(`stdin write rejected: ${response.status}`);
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            }
            return await this.readResult(record, waitMs, maxTokens);
        } finally { record.activeCalls--; unlock(); }
    }

    async terminate(id) { return this.client.request('process/terminate', { processId: String(id) }); }

    async stopOwnedRun(runId) {
        const owned = [...this.records.values()].filter(record => record.runId === runId && !record.closed);
        for (const record of owned) await this.terminate(record.id);
        const deadline = performance.now() + 15000;
        for (const record of owned) {
            while (!record.closed && !record.failure && performance.now() < deadline) {
                await waitForChange(record, record.version, Math.min(50, deadline - performance.now()));
            }
            if (record.closed) this.records.delete(record.id);
        }
        return owned.every(record => record.closed);
    }

    async shutdown() { await this.client.close(); this.records.clear(); }
}

module.exports = { CodexExecRuntime, collectOutput, execYield, shellArgv, responseText };
