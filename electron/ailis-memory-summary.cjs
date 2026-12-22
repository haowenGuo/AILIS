'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { AILISSessionContextStore } = require('./ailis-session-context-store.cjs');
const { approxTokenCount } = require('./ailis-runtime-budget.cjs');
const { extractEpisode, consolidateEpisodes, redactMarkdown } = require('./ailis-memory-summary-agent.cjs');

const HOUR = 3600000;
const EPISODE_LIMIT = 32768;
const MERGE_BATCH = 8;

function freshState() {
    return { format: 1, epoch: randomUUID(), next: 1, cursor: 0, pending: [], episodes: [], unindexed: [],
        published: 0, version: 0, mergedAt: null, retryAt: 0, failures: 0 };
}

function indexTitle(text) {
    return [...text.slice(0, 480).replace(/\s+/g, ' ')].slice(0, 240).join('');
}

function write(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
        fs.writeFileSync(tmp, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data),
            { flag: 'wx', mode: 0o600 });
        fs.renameSync(tmp, file);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
}

function read(file) {
    if (!fs.lstatSync(file).isFile()) throw new Error('invalid_memory_file');
    return fs.readFileSync(file, 'utf8');
}

// Split even a single oversized paste without dropping the middle or breaking a surrogate pair.
function splitTurn(users, assistant) {
    const parts = [];
    for (const [role, text] of [...users.map(s => ['user', s]), ['assistant', assistant]]) {
        if (!text) continue;
        const value = redactMarkdown(text);
        let start = 0;
        while (start < value.length) {
            let end = Math.min(start + EPISODE_LIMIT * 4, value.length);
            while (approxTokenCount(JSON.stringify(value.slice(start, end))) > EPISODE_LIMIT - 256) {
                end = start + Math.floor((end - start) / 2);
            }
            if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
            parts.push({ role, content: value.slice(start, end) });
            start = end;
        }
    }
    return parts;
}

function batchFor(state, now) {
    const selected = [];
    let tokens = 0;
    for (const row of state.pending) {
        if (selected.length && (tokens + row.tokens > EPISODE_LIMIT ||
            row.at - selected.at(-1).at >= 2 * HOUR || row.session !== selected.at(-1).session)) return selected;
        selected.push(row);
        tokens += row.tokens;
        if (row.sealed || tokens >= EPISODE_LIMIT) return selected;
    }
    return selected.length && now - selected.at(-1).at >= 2 * HOUR ? selected : [];
}

class AILISMemorySummary {
    constructor({ rootDir, llmClient, isIdle = () => true, clock = Date.now, emit = () => {} }) {
        this.root = rootDir;
        this.statePath = path.join(rootDir, 'state.json');
        this.lock = new AILISSessionContextStore({ rootDir });
        this.clock = clock;
        this.llm = llmClient;
        this.isIdle = isIdle;
        this.emit = emit;
        if (!fs.existsSync(this.statePath)) this.update(() => {});
    }

    state() {
        const data = JSON.parse(read(this.statePath));
        if (data.format !== 1 || !Array.isArray(data.pending) || !Array.isArray(data.episodes) ||
            !Number.isSafeInteger(data.version) || !data.epoch) throw new Error('invalid_memory_state');
        data.unindexed ??= [];
        return data;
    }

    // A short writer lock does not block the foreground turn during model work.
    update(fn) {
        const release = this.lock.acquireSession('state');
        try {
            const state = fs.existsSync(this.statePath) ? this.state() : freshState();
            const value = fn(state);
            write(this.statePath, state);
            return value;
        } finally { release(); }
    }

    pendingPath(n) { return path.join(this.root, 'pending', n + '.json'); }
    historyPath(n) { return path.join(this.root, 'history', 'ep_' + n + '.jsonl.gz'); }
    episodePath(n) { return path.join(this.root, 'episodes', 'ep_' + n + '.md'); }
    versionPath(n) { return path.join(this.root, 'versions', String(n), 'memory_summary.md'); }

    snapshot(state = this.state()) {
        return { epoch: state.epoch, version: state.version,
            text: state.version ? read(this.versionPath(state.version)) : '' };
    }

    status() {
        const state = this.state();
        return { pending: state.pending.length, cursor: state.cursor, episodes: state.episodes.length,
            unpublished: state.episodes.length - state.published, version: state.version,
            mergedAt: state.mergedAt, retryAt: state.retryAt, running: Boolean(this.job) };
    }

    capture({ epoch, entry, users, assistant, compacted = false }) {
        if (!entry?.id || !users?.some(s => s?.trim())) return false;
        const parts = splitTurn(users, assistant);
        return this.update(state => {
            if (epoch !== state.epoch || entry.id === state.lastId ||
                state.pending.some(row => row.id === entry.id)) return false;
            const at = entry.ts || this.clock();
            for (const [index, part] of parts.entries()) {
                const n = state.next++;
                const value = { time: new Date(at).toISOString(), part: index + 1, ...part };
                write(this.pendingPath(n), value);
                state.pending.push({ n, id: entry.id, session: entry.sessionId, at,
                    tokens: approxTokenCount(value) + 1, sealed: compacted && index === parts.length - 1 });
            }
            state.lastId = entry.id;
            return true;
        });
    }

    // A note is one immutable source for the existing consolidation queue.
    // Only a host-generated sequence number is used as a filesystem path.
    appendNote({ epoch, sessionId, filename, note }) {
        return this.update(state => {
            if (epoch !== state.epoch) throw new Error('memory_read_unavailable');
            if (state.episodes.some(ep => ep.noteFilename === filename)) throw new Error('memory_note_exists');
            const n = state.next++;
            write(this.episodePath(n), note);
            state.episodes.push({ n, sources: [filename], session: sessionId, at: this.clock(),
                noteFilename: filename, title: indexTitle(note) });
            return {};
        });
    }

    // Invalidate the view before unlinking files. No import/rebuild from the raw ledger.
    forget(id = null) {
        this.job?.abort();
        const removed = this.update(state => {
            const old = { ...state };
            const all = [...old.episodes, ...old.unindexed];
            const target = all.find(ep => 'ep_' + ep.n === id);
            const sources = new Set(target?.sources || [id]);
            const pending = id ? old.pending.filter(row => sources.has(row.id)) : old.pending;
            const episodes = id ? all.filter(ep => ep.sources.some(source => sources.has(source))) : all;
            if (id && !pending.length && !episodes.length) return null;
            const removedIds = new Set(episodes.map(ep => ep.n));
            Object.assign(state, freshState(), { next: old.next, cursor: old.cursor,
                pending: old.pending.filter(row => !pending.includes(row)),
                unindexed: old.unindexed.filter(ep => !removedIds.has(ep.n)),
                episodes: old.episodes.filter(ep => !removedIds.has(ep.n)) });
            return [...pending.map(row => this.pendingPath(row.n)),
                ...episodes.flatMap(ep => [this.episodePath(ep.n), this.historyPath(ep.n)]),
                ...[old.version, old.version - 1].filter(v => v > 0).map(v => this.versionPath(v))];
        });
        if (!removed) return false;
        for (const file of removed) fs.rmSync(file, { force: true });
        return true;
    }

    start() {
        if (this.timer) return;
        this.timer = setInterval(() => {
            void this.tick().catch(() => this.emit('memory.summary.error', { phase: 'scheduler' }));
        }, 60000);
        this.timer.unref?.();
    }

    stop() {
        clearInterval(this.timer);
        this.timer = null;
        this.job?.abort();
    }

    async tick() {
        if (this.job || !this.llm || !this.isIdle()) return 'idle';
        const initial = this.state();
        if (initial.retryAt > this.clock()) return 'backoff';
        if (!batchFor(initial, this.clock()).length && !this.canMerge(initial)) return 'idle';
        const release = this.lock.acquireSession('background');
        const controller = new AbortController();
        this.job = controller;
        const { signal } = controller;
        const timeout = setTimeout(() => controller.abort(), 180000);
        timeout.unref?.();
        let phase = 'extract';
        let calls = 0;
        const check = state => {
            signal.throwIfAborted();
            if (!this.isIdle() || state.epoch !== initial.epoch) throw new Error('memory_interrupted');
        };
        const call = async payload => {
            check(this.state());
            calls++;
            const start = this.clock();
            let result;
            try {
                result = await this.llm({ ...payload, abortSignal: signal, signal, timeoutMs: 90000 });
            } finally {
                const usage = result?.usage || {};
                this.emit('memory.summary.request', {
                    phase, call: calls, durationMs: this.clock() - start,
                    received: Boolean(result && result.ok !== false),
                    inputTokens: usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokens ?? null,
                    outputTokens: usage.completion_tokens ?? usage.output_tokens ?? usage.completionTokens ?? null,
                    cachedTokens: usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ??
                        usage.input_tokens_details?.cached_tokens ?? null
                });
            }
            check(this.state());
            return result;
        };
        try {
            let state = this.state();
            check(state);
            const batch = batchFor(state, this.clock());
            if (batch.length) {
                const turns = batch.map(row => JSON.parse(read(this.pendingPath(row.n))));
                const summary = await extractEpisode(call, turns);
                const last = batch.at(-1);
                this.update(current => {
                    check(current);
                    if (current.pending[0]?.n !== batch[0].n) throw new Error('stale_memory_batch');
                    // Archive only the same redacted, visible messages used for
                    // extraction. An empty summary is not a missing transcript.
                    const ep = { n: last.n, sources: [...new Set(batch.map(row => row.id))],
                        first: batch[0].n, last: last.n, session: last.session, at: last.at, archived: true };
                    const jsonl = turns.map(turn => JSON.stringify(turn)).join('\n') + '\n';
                    write(this.historyPath(ep.n), gzipSync(jsonl, { level: 1 }));
                    if (summary) {
                        ep.title = indexTitle(summary);
                        write(this.episodePath(ep.n), '# ep_' + ep.n + '\n' + turns[0].time +
                            ' → ' + turns.at(-1).time + '\n\n' + summary + '\n');
                        current.episodes.push(ep);
                    } else {
                        current.unindexed.push(ep);
                    }
                    current.cursor = last.n;
                    current.pending.splice(0, batch.length);
                    current.retryAt = 0;
                });
                for (const row of batch) fs.rmSync(this.pendingPath(row.n), { force: true });
                state = this.state();
                this.emit('memory.summary.extracted', { cursor: state.cursor, skipped: !summary, count: batch.length });
            }

            // Finish sealed backlog first, so an older partial view doesn't
            // postpone an already-recorded correction for six hours.
            if (batchFor(state, this.clock()).length || !this.canMerge(state)) return batch.length ? 'extracted' : 'idle';
            phase = 'merge';
            const end = Math.min(state.published + MERGE_BATCH, state.episodes.length);
            const episodes = state.episodes.slice(0, end).map(({ n, noteFilename, at }) =>
                ['episodes/ep_' + n + '.md', () => (noteFilename
                    ? '# ep_' + n + ' · 用户记忆变更记录 · ' + new Date(at).toISOString() + '\n\n' : '') +
                    read(this.episodePath(n))]);
            const changes = { baseVersion: state.version, added: episodes.slice(state.published).map(([file]) => file) };
            const previous = this.snapshot(state).text;
            const candidate = await consolidateEpisodes(call, { previous, changes, episodes, signal });
            this.update(current => {
                check(current);
                if (current.published !== state.published || current.version !== state.version) throw new Error('stale_merge');
                if (candidate !== previous) write(this.versionPath(++current.version), candidate);
                current.published = end;
                current.mergedAt = this.clock();
                current.retryAt = current.failures = 0;
            });
            if (candidate !== previous && state.version > 1) fs.rmSync(this.versionPath(state.version - 1), { force: true });
            this.emit('memory.summary.merged', { calls, changed: candidate !== previous, count: changes.added.length });
            return 'merged';
        } catch {
            if (this.state().epoch !== initial.epoch || !this.isIdle()) return 'interrupted';
            const retryAt = this.update(current => {
                if (current.epoch === initial.epoch) {
                    current.retryAt = this.clock() + Math.min(HOUR, 60000 * 2 ** current.failures++);
                }
                return current.retryAt;
            });
            this.emit('memory.summary.error', { phase, calls, retryAt });
            return 'failed';
        } finally {
            clearTimeout(timeout);
            this.job = null;
            release();
        }
    }

    canMerge(state) {
        return state.episodes.length > state.published &&
            (state.mergedAt === null || this.clock() - state.mergedAt >= 6 * HOUR);
    }
}

module.exports = { AILISMemorySummary, batchFor, EPISODE_LIMIT };
