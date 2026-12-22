'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { gunzip } = require('node:zlib');
const { createHash } = require('node:crypto');
const { validateAgainstSchema } = require('./ailis-tool-contracts.cjs');
const unzip = require('node:util').promisify(gunzip);

// Adapter for openai/codex codex-rs/ext/memories/src/{backend,tools/*}.rs.
// Keep the namespace separate until the CodeMode projection.
const string = { type: 'string' };
const boolean = { type: 'boolean' };
const positive = { type: 'integer', minimum: 1 };
const strings = { type: 'array', items: string, minItems: 1 };
const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
const object = (properties, required = Object.keys(properties)) =>
    ({ type: 'object', additionalProperties: false, properties, required });
const mode = { anyOf: [
    object({ type: { type: 'string', enum: ['any', 'all_on_same_line'] } }),
    object({ type: { type: 'string', enum: ['all_within_lines'] }, line_count: positive })
] };
const pageInput = { path: string, cursor: string, max_results: positive };
const pageOutput = { next_cursor: nullable(string), truncated: boolean };
const entry = object({ path: string, entry_type: { type: 'string', enum: ['file', 'directory'] } });
const match = object({ path: string, match_line_number: positive, content_start_line_number: positive,
    content: string, matched_queries: strings });
const noteFilename = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,79}\.md$/;
function tool(name, description, parameters, output_schema) {
    return { name, type: 'function', description, parameters, output_schema };
}

const memories = {
    type: 'namespace', name: 'memories', description: 'Local conversation memories.',
    tools: [
        tool('add_ad_hoc_note', 'Append a note only for an explicit request to remember, correct or forget information.',
            object({ filename: { ...string, minLength: 24, maxLength: 128, pattern: noteFilename.source,
                description: 'YYYY-MM-DDTHH-MM-SS-slug.md (lowercase ASCII letters, digits and hyphens).' },
                note: { ...string, minLength: 1, description: 'Markdown note.' } }), object({})),
        tool('list', 'List the immediate children of a memory directory.',
            object(pageInput, []), object({ path: nullable(string), entries: { type: 'array', items: entry }, ...pageOutput })),
        tool('read', 'Read a relative memory file from a 1-based line, optionally limiting the number of lines.',
            object({ path: string, line_offset: positive, max_lines: positive }, ['path']),
            object({ path: string, start_line_number: positive, content: string, truncated: boolean })),
        tool('search', 'Find substrings in memory files, optionally ignoring separators or combining terms on one line or across nearby lines.',
            object({ queries: strings, match_mode: mode, ...pageInput, context_lines: { type: 'integer', minimum: 0 },
                case_sensitive: boolean, normalized: boolean }, ['queries']),
            object({ queries: strings, match_mode: mode, path: nullable(string), matches: { type: 'array', items: match },
                ...pageOutput }))
    ]
};

function memoriesForTurn(writable) {
    return { ...memories, tools: memories.tools.filter(spec => writable || spec.name !== 'add_ad_hoc_note') };
}

const NOTES = 'extensions/ad_hoc/notes';
const MAX_FILES = 80;
const MAX_BYTES = 80000;

function documents(state, sessionId, store) {
    const files = new Map();
    const dirs = new Set(['', 'episodes', 'history', 'extensions', 'extensions/ad_hoc', NOTES]);
    const index = [];
    const metadata = row => ({
        n: row.n,
        session: !row.session ? 'unknown' : row.session === sessionId ? 'current' : 'other',
        time: row.at ? new Date(row.at).toISOString() : null
    });
    function history(row, pending = false) {
        const doc = { ...metadata(row), pending };
        const folder = 'history/' + doc.session;
        dirs.add(folder);
        const file = folder + '/' + (pending ? 'pending_' : 'ep_') + row.n + '.jsonl';
        files.set(file, () => loadDocument(store, doc, true));
        return file;
    }
    files.set('MEMORY.md', () => index.join('\n'));
    if (state.version) files.set('memory_summary.md', () => store.snapshot(state).text);
    for (const row of [...state.episodes].reverse()) {
        const doc = metadata(row);
        const file = 'episodes/ep_' + row.n + '.md';
        const note = row.noteFilename && NOTES + '/' + row.noteFilename;
        const get = () => loadDocument(store, doc, false);
        files.set(file, get);
        if (note) files.set(note, get);
        const source = row.archived ? history(row) : note;
        index.push([doc.time, doc.session, file, source, row.title].filter(Boolean).join(' | '));
    }
    for (const row of [...state.unindexed].reverse()) history(row);
    for (const row of [...state.pending].reverse()) history(row, true);
    return { files, dirs };
}

async function loadDocument(store, doc, history) {
    // Paths always come from the local manifest. Never resolve a model-supplied
    // path, nor expose the raw event log or configuration to the worker.
    if (!Number.isSafeInteger(doc.n) || doc.n < 1) throw new Error('invalid_memory_id');
    const file = !history ? store.episodePath(doc.n) :
        doc.pending ? store.pendingPath(doc.n) : store.historyPath(doc.n);
    const dir = await fs.lstat(path.dirname(file));
    const stat = await fs.lstat(file);
    if (!dir.isDirectory() || !stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error('invalid_memory_file');
    const bytes = await fs.readFile(file);
    if (!history) return bytes.toString('utf8');
    const source = doc.pending ? bytes : await unzip(bytes, { maxOutputLength: 1024 * 1024 });
    const text = source.toString('utf8');
    if (source.length <= MAX_BYTES) return text;
    // Old JSONL archives can contain a whole 32k-token turn in one line.
    // Keep the original on disk; both list-of-hits and read use this same view.
    return text.split('\n').flatMap(line => {
        if (Buffer.byteLength(line) <= MAX_BYTES) return [line];
        const { content, ...record } = JSON.parse(line);
        const chunks = [];
        // JSON escapes need at most six bytes per UTF-16 unit.
        for (let start = 0; start < content.length;) {
            let end = Math.min(start + 12000, content.length);
            if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1])) end--;
            chunks.push(JSON.stringify({ ...record, chunk: chunks.length + 1, content: content.slice(start, end) }));
            start = end;
        }
        return chunks;
    }).join('\n');
}

function paginate(items, args, signature, max) {
    const [start] = decodeCursor(args.cursor, signature);
    if (start > items.length) throw new Error('invalid_memory_cursor');
    const page = items.slice(start, start + Math.min(max, args.max_results ?? max));
    const more = start + page.length < items.length;
    return { entries: page, truncated: more, next_cursor: more ? signature + ':' + (start + page.length) + ':0' : null };
}

function decodeCursor(cursor, signature) {
    if (cursor === undefined) return [0, 0];
    const [key, index, line, ...extra] = cursor.split(':');
    if (signature !== key || extra.length || !/^\d{1,10}$/.test(index) || !/^\d{1,10}$/.test(line)) {
        throw new Error('invalid_memory_cursor');
    }
    return [Number(index), Number(line)];
}

function list({ files, dirs }, args, signature) {
    const dir = args.path ?? '';
    if (!dirs.has(dir)) throw new Error('invalid_memory_directory');
    const entries = [];
    const prefix = dir ? dir + '/' : '';
    for (const file of [...dirs, ...files.keys()]) {
        if (file !== dir && file.startsWith(prefix) && !file.slice(prefix.length).includes('/')) {
            entries.push({ path: file, entry_type: dirs.has(file) ? 'directory' : 'file' });
        }
    }
    entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
    return { path: dir || null, ...paginate(entries, args, signature, 2000) };
}

function linesOf(text) {
    const lines = text.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    return lines;
}

async function readFile({ files }, { path, line_offset = 1, max_lines }) {
    if (!files.has(path)) throw new Error('invalid_memory_reference');
    const lines = linesOf(await files.get(path)());
    if (line_offset > Math.max(1, lines.length)) throw new Error('invalid_memory_line_offset');
    const start = line_offset - 1;
    const end = Math.min(lines.length, start + (max_lines ?? lines.length));
    let i = start, bytes = 0;
    while (i < end && (bytes += Buffer.byteLength(lines[i]) + (i === start ? 0 : 1)) <= MAX_BYTES) i++;
    if (i === start && i < end) throw new Error('invalid_memory_oversize_line');
    return { path, start_line_number: line_offset, content: lines.slice(start, i).join('\n'), truncated: i < lines.length };
}

// Keep only minimal windows. At each end line, latest[q] is the latest
// occurrence of q; the earliest of those occurrences starts the shortest hit.
function* windows(lines, queries, mode, compare) {
    const latest = new Array(queries.length).fill(-1);
    let previousStart = -1;
    for (let end = 0; end < lines.length; end++) {
        const line = compare(lines[end]);
        const found = [];
        for (let q = 0; q < queries.length; q++) {
            if (line.includes(queries[q])) {
                latest[q] = end;
                found.push(q);
            }
        }
        if (!found.length) continue;
        if (mode.type === 'all_within_lines') {
            const start = Math.min(...latest);
            if (start > previousStart && end - start < mode.line_count) {
                previousStart = start;
                yield [start, end, queries.map((_, i) => i)];
            }
        } else if (mode.type === 'any' || found.length === queries.length) {
            yield [end, end, found];
        }
    }
}

async function search({ files, dirs }, args, signature) {
    const { path = null, queries, match_mode = { type: 'any' }, context_lines = 0,
        case_sensitive = true, normalized = false } = args;
    const compare = value => {
        const text = case_sensitive ? value : value.toLowerCase();
        return normalized ? text.replace(/[^\p{L}\p{N}]/gu, '') : text;
    };
    const terms = queries.map(compare);
    if (terms.some(q => !q.trim())) throw new Error('invalid_memory_queries');
    if (path && !files.has(path) && !dirs.has(path)) throw new Error('invalid_memory_reference');
    const targets = files.has(path) ? [path] : [...files.keys()].filter(p => !path || p.startsWith(path + '/'));
    const [first, resume] = decodeCursor(args.cursor, signature);
    if (first > targets.length) throw new Error('invalid_memory_cursor');
    const matches = [];
    const page = (next_cursor = null) => ({ queries, match_mode, path, matches, next_cursor, truncated: next_cursor !== null });
    let size = 0;
    for (let i = first; i < targets.length; i++) {
        if (i - first >= MAX_FILES) return page(signature + ':' + i + ':0');
        const file = targets[i];
        const lines = linesOf(await files.get(file)());
        for (const [start, end, ids] of windows(lines, terms, match_mode, compare)) {
            if (i === first && start < resume) continue;
            const left = Math.max(0, start - context_lines);
            const content = lines.slice(left, end + context_lines + 1).join('\n');
            size += Buffer.byteLength(content);
            if (matches.length >= Math.min(200, args.max_results ?? 200) || (matches.length && size > MAX_BYTES)) {
                return page(signature + ':' + i + ':' + start);
            }
            if (size > MAX_BYTES) throw new Error('invalid_memory_match_too_large_reduce_context');
            matches.push({ path: file, match_line_number: start + 1, content_start_line_number: left + 1,
                content, matched_queries: ids.map(q => queries[q]) });
        }
    }
    return page();
}

async function recall(store, { tool, args, sessionId, epoch, isActive, writable = false }) {
    const state = store.state();
    if (!isActive() || epoch !== state.epoch) throw new Error('memory_read_unavailable');
    const spec = memories.tools.find(s => tool === memories.name + '.' + s.name);
    if (!spec) throw new Error('invalid_memory_tool');
    const errors = validateAgainstSchema(args, spec.parameters);
    if (errors.length) throw new Error('invalid_memory_arguments: ' + errors.join('; '));
    if (spec.name === 'add_ad_hoc_note') {
        if (!writable) throw new Error('memory_write_unavailable');
        if (!noteFilename.test(args.filename) || !args.note.trim() || Buffer.byteLength(args.note) > MAX_BYTES) {
            throw new Error('invalid_memory_note');
        }
        const { redactMarkdown } = require('./ailis-memory-summary-agent.cjs');
        if (redactMarkdown(args.note) !== args.note) throw new Error('invalid_memory_note_secret');
        return store.appendNote({ epoch, sessionId, filename: args.filename, note: args.note });
    }
    const { cursor, max_results, ...bound } = args;
    const signature = createHash('sha256').update(JSON.stringify([epoch, state.next, state.cursor, state.version,
        sessionId, tool, Object.entries(bound).sort(([a], [b]) => a.localeCompare(b))])).digest('hex').slice(0, 20);
    const tree = documents(state, sessionId, store);
    let output;
    try {
        output = spec.name === 'list' ? list(tree, args, signature) :
            spec.name === 'read' ? await readFile(tree, args) : await search(tree, args, signature);
    } catch (error) {
        if (error.message?.startsWith('invalid_memory_')) throw error;
        throw new Error('memory_document_unavailable');
    }
    if (!isActive() || epoch !== store.state().epoch) throw new Error('memory_read_unavailable');
    return output;
}

// These tags live alongside the checkpoint, never in model-facing response items.
function restoreReads(checkpoint, trace) {
    const prior = checkpoint?.memoryReads;
    if (!prior) return checkpoint;
    if (trace && trace.epoch === prior.epoch) {
        trace.reads = new Set(prior.ids);
        return checkpoint;
    }
    const ids = new Set(prior.ids);
    const { callIdOf } = require('./ailis-response-model.cjs');
    const { memoryReads, token_usage_anchor, token_info, ...rest } = checkpoint;
    return { ...rest, items: rest.items.filter(item => !ids.has(callIdOf(item))) };
}

function stampReads(checkpoint, trace) {
    if (!trace?.reads.size) return checkpoint;
    const { callIdOf } = require('./ailis-response-model.cjs');
    const ids = [...new Set(checkpoint.items.map(callIdOf).filter(id => trace.reads.has(id)))];
    return ids.length ? { ...checkpoint, memoryReads: { epoch: trace.epoch, ids } } : checkpoint;
}

module.exports = { memories, memoriesForTurn, recall, restoreReads, stampReads };
