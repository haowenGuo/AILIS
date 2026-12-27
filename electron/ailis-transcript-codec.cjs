'use strict';
// JSONL headers stay readable. Only the (already redacted) context snapshot
// payload changes format. Non-snapshot events and legacy lines stay plain.
const fs = require('node:fs');
const { createHash, hash } = require('node:crypto');
const { deflateRaw, inflateRawSync, brotliCompress, brotliDecompressSync, constants } = require('node:zlib');
const { promisify } = require('node:util');
const deflate = promisify(deflateRaw);
const brotli = promisify(brotliCompress);
const digest = hash ? value => hash('sha256', value) : value => createHash('sha256').update(value).digest('hex');
const FORMAT = 'ailis.snapshot.v1';
const BROTLI = 'ailis.snapshot.v2';
const MAX_BYTES = 32 * 1024 * 1024;
const KEY_INTERVAL = 16;
const SEP = '},{';
const boundary = Buffer.from(SEP);

// A structural boundary in serialized messages/tool definitions. Splitting
// and joining on the same delimiter also preserves literal text exactly.
async function encodeRow(item, previous) {
    if (item.type !== 'agent.context_snapshot') return { row: item };
    const text = JSON.stringify(item.payload);
    if (!text || text.length > MAX_BYTES) return { row: item, reset: true };
    const utf8 = Buffer.from(text);
    const size = utf8.length;
    if (size < 1024 || size > MAX_BYTES) return { row: item, reset: true };
    const prior = previous?.depth < KEY_INTERVAL - 1 ? previous : null;
    const seen = new Map();
    const delta = [];
    let dependent = false;
    // Retain fingerprints only. A substring would keep the full context alive.
    for (let at = 0; ; ) {
        if (delta.length >= 100000) return { row: item, reset: true };
        const end = utf8.indexOf(boundary, at);
        const part = utf8.subarray(at, end === -1 ? size : end);
        const key = digest(part);
        if (seen.has(key)) {
            delta.push(seen.get(key));
        } else {
            seen.set(key, delta.length);
            const old = prior?.index.get(key);
            if (old !== undefined) dependent = true;
            delta.push(old === undefined ? part.toString('utf8') : -1 - old);
        }
        if (end === -1) break;
        at = end + boundary.length;
    }
    const serialized = JSON.stringify(delta);
    // A model request can contain repeated text much farther apart than
    // DEFLATE's 32 KiB window. Keep small deltas on the cheap v1 path.
    const wide = serialized.length >= 32768;
    const compressed = wide
        ? await brotli(serialized, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
        : await deflate(serialized, { level: 1 });
    const depth = dependent ? prior.depth + 1 : 0;
    const codec = { format: wide ? BROTLI : FORMAT, size, sha256: digest(utf8), depth, ...(dependent ? { base: prior.ref } : {}) };
    const row = { ...item, payload: compressed.toString('base64'), codec };
    return { row, next: { index: seen, depth } };
}

function decodeRow(row, previous, materialize = true) {
    if (row?.type !== 'agent.context_snapshot' || !row.codec) return { item: row };
    const { codec, payload, ...meta } = row;
    const invalid = () => { throw Error('Invalid AILIS snapshot or missing base'); };
    if ((codec.format !== FORMAT && codec.format !== BROTLI) || !Number.isSafeInteger(codec.size) || codec.size < 0 ||
        codec.size > MAX_BYTES || !Number.isInteger(codec.depth) || codec.depth < 0 ||
        codec.depth >= KEY_INTERVAL || (codec.depth && previous?.depth !== codec.depth - 1)) invalid();
    const decompress = codec.format === BROTLI ? brotliDecompressSync : inflateRawSync;
    const inflated = decompress(Buffer.from(payload, 'base64'), { maxOutputLength: MAX_BYTES * 2 + 16 });
    const parts = JSON.parse(inflated.toString());
    if (!Array.isArray(parts) || parts.length > 100000) invalid();
    let total = 0;
    for (let i = 0; i < parts.length; i++) {
        // Positive indexes point backward within this snapshot, negative
        // indexes address the previous snapshot (-1 is its first segment).
        const value = parts[i];
        let part = value;
        if (Number.isInteger(value)) {
            if (value < 0 && codec.depth) part = previous.parts[-1 - value];
            else if (value >= 0 && value < i) part = parts[value];
        }
        if (typeof part !== 'string') invalid();
        total += part.length;
        if (total > codec.size) invalid();
        parts[i] = part;
    }
    const text = parts.join(SEP);
    if (Buffer.byteLength(text) !== codec.size || digest(text) !== codec.sha256) invalid();
    return {
        item: materialize ? { ...meta, payload: JSON.parse(text) } : undefined,
        next: { depth: codec.depth, parts }
    };
}

// Raw memory indexes the byte range, not a second copy. Relative offsets
// refer only to the owning, append-only transcript. No paths from the journal.
function checkedRow(fd, ref) {
    if (!Number.isSafeInteger(ref?.at) || ref.at < 0 || !Number.isSafeInteger(ref.bytes) ||
        ref.bytes <= 0 || ref.bytes > MAX_BYTES * 3) throw Error('Invalid transcript offset');
    const block = Buffer.allocUnsafe(ref.bytes);
    let pos = 0;
    while (pos<block.length) {
        const n = fs.readSync(fd, block, pos, block.length - pos, ref.at + pos);
        if (!n) throw Error('Truncated transcript');
        pos += n;
    }
    if (digest(block) !== ref.sha256) throw Error('Transcript reference mismatch');
    return JSON.parse(block.toString());
}

function readRef(file, ref, cache, materialize = true) {
    const fd = fs.openSync(file,'r');
    try {
        const row = checkedRow(fd, ref);
        if (cache?.budget  !==  undefined) {
            cache.budget -= Math.max(ref.bytes, Number(row.codec?.size) || 0);
            if (cache.budget < 0) throw Error('raw_replay_requires_paging: reduce limit');
        }
        if (!row.codec) return row;
        const chain = [row];
        let cur = row, prev, at = ref.at;
        while (cur.codec?.depth) {
            const base = cur.codec.base;
            if (chain.length >= KEY_INTERVAL || !base || base.at >= at) throw Error('Invalid snapshot chain');
            if (cache?.file === file && cache.key === base.sha256) {
                prev = cache.prev;
                break;
            }
            at = base.at;
            cur = checkedRow(fd, base);
            chain.push(cur);
        }
        let decoded;
        for (const snapshot of chain.reverse()) {
            decoded = decodeRow(snapshot, prev, materialize && snapshot === row);
            prev = decoded.next;
        }
        if (cache) Object.assign(cache, { file, key: ref.sha256, prev });
        return decoded.item;
    } finally { fs.closeSync(fd); }
}

// Locate the last N nonempty lines without materializing the prefix.
async function tailStart(file, limit) {
    const fd = await fs.promises.open(file, 'r');
    try {
        let end = (await fd.stat()).size;
        const block = Buffer.allocUnsafe(Math.min(end, 256 * 1024));
        let hasData = false;
        while (end > 0) {
            const start = Math.max(0, end - block.length);
            const { bytesRead } = await fd.read(block, 0, end - start, start);
            if (bytesRead !== end - start) throw Error('Transcript changed during read');
            let right = bytesRead;
            while (right > 0) {
                const pos = block.lastIndexOf(10, right - 1);
                if (right - pos > 2 || (right - pos === 2 && block[right - 1] !== 13)) hasData = true;
                if (pos < 0) break;
                if (hasData && --limit === 0) return start + pos + 1;
                hasData = false;
                right = pos;
            }
            end = start;
        }
        return 0;
    } finally {
        await fd.close();
    }
}

// Walk LF boundaries in bytes. A type/status query needs only the JSON
// header of an excluded row, not a UTF-16 copy of a multi-MiB snapshot.
async function scanLines(file, needsBody, visit, startAt = 0) {
    const stream = fs.createReadStream(file, { start: startAt, highWaterMark: 1024 * 1024 });
    let at = startAt, length = 0, header, chunks = [];
    function finish() {
        if (length) {
            const line = header ? null : (chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)).toString('utf8');
            if (line !== '\r') visit(line, header, at, length);
        }
        at += length + 1;
        length = 0;
        chunks = [];
        header = undefined;
    }
    for await (const buf of stream) {
        let start = 0;
        while (start < buf.length) {
            const nl = buf.indexOf(10, start);
            const part = buf.subarray(start, nl < 0 ? buf.length : nl);
            if (needsBody && !length) {
                const head = part.toString('utf8', 0, Math.min(1024, part.length));
                const end = head.indexOf(',"payload":');
                if (end > 0) {
                    let parsed;
                    try { parsed = JSON.parse(head.slice(0, end) + '}'); } catch { /* legacy line */ }
                    if (parsed?.type && !needsBody(parsed)) header = parsed;
                }
            }
            length += part.length;
            if (!header) chunks.push(part);
            if (nl < 0) break;
            finish();
            start = nl + 1;
        }
    }
    if (length) finish();
}

// Preserve the tail limit before type filtering. A repair consumer instead
// scans all call IDs, including unmatched calls older than the returned tail.
async function readRows(file, limit = Infinity, { types, consume, strict = false } = {}) {
    const wanted = types && new Set(types);
    const items = [];
    const startAt = !consume && Number.isFinite(limit) ? await tailStart(file, limit) : 0;
    let previous, count = 0, sawSnapshot = false;
    await scanLines(file, wanted && (header => wanted.has(header.type)), (line, skipped) => {
        const slot = count++ % limit;
        if (!consume) items[slot] = null;
        if (skipped) return;
        let row;
        try {
            row = JSON.parse(line);
        } catch (error) {
            if (strict) throw error;
            row = { type: 'transcript.unparseable', raw: line };
        }
        if (wanted && !wanted.has(row?.type)) return;
        if (row?.type === 'agent.context_snapshot') {
            if (!sawSnapshot && startAt && (row.codec?.format === FORMAT || row.codec?.format === BROTLI) && row.codec.depth) {
                const cache = {};
                readRef(file, row.codec.base, cache, false);
                previous = cache.prev;
            }
            sawSnapshot = true;
        }
        const { item, next } = decodeRow(row, previous);
        if (row?.type === 'agent.context_snapshot') previous = next;
        if (consume) consume(item);
        else items[slot] = item;
    }, startAt);
    const start = count > limit ? count % limit : 0;
    return items.slice(start).concat(items.slice(0, start)).filter(item => item !== null);
}

module.exports = { encodeRow, decodeRow, readRows, readRef, digest, scanLines, tailStart };
