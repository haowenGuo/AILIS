// Apache-2.0. Derived from openai/codex 687a119f0fcaace47e1f1abcc77cec6c813fd6da:
// core/src/unified_exec/head_tail_buffer.rs, tools/context.rs,
// utils/string/src/truncate.rs and utils/output-truncation/src/lib.rs.
// Pure JS output formatting; no external command runtime is involved.
const OUTPUT_MAX_BYTES = 1024 * 1024;

class HeadTailBuffer {
    constructor(maxBytes = OUTPUT_MAX_BYTES) {
        this.headBudget = Math.floor(maxBytes / 2);
        this.tailBudget = maxBytes - this.headBudget;
        this.head = Buffer.alloc(0);
        this.tail = [];
        this.tailBytes = 0;
        this.omittedBytes = 0;
    }

    get retainedBytes() { return this.head.length + this.tailBytes; }
    get totalBytes() { return this.retainedBytes + this.omittedBytes; }

    fillHead(chunk) {
        const count = Math.min(this.headBudget - this.head.length, chunk.length);
        if (count) this.head = Buffer.concat([this.head, chunk.subarray(0, count)]);
        return chunk.subarray(count);
    }

    pushTail(chunk) {
        let excess = Math.max(0, chunk.length - (this.tailBudget - this.tailBytes));
        this.omittedBytes += excess;
        while (excess && this.tail.length) {
            const first = this.tail[0];
            const remove = Math.min(first.length, excess);
            if (remove === first.length) this.tail.shift();
            else this.tail[0] = first.subarray(remove);
            this.tailBytes -= remove;
            excess -= remove;
        }
        const retained = chunk.subarray(excess);
        if (retained.length) this.tail.push(Buffer.from(retained));
        this.tailBytes += retained.length;
    }

    push(chunk) {
        this.pushTail(this.fillHead(Buffer.from(chunk)));
    }

    // The source buffer may already have a missing middle. Re-appending its
    // visible bytes alone would lose omission accounting and change its head.
    pushBuffer(source) {
        this.omittedBytes += source.omittedBytes;
        let overflow = Buffer.alloc(0);
        if (!this.head.length) this.head = source.head;
        else overflow = this.fillHead(source.head);
        if (source.tailBytes === this.tailBudget) {
            this.omittedBytes += this.tailBytes + overflow.length;
            this.tail = source.tail;
            this.tailBytes = source.tailBytes;
        } else {
            this.pushTail(overflow);
            if (!this.tailBytes) {
                this.tail = source.tail;
                this.tailBytes = source.tailBytes;
            } else {
                for (const chunk of source.tail) this.pushTail(chunk);
            }
        }
    }

    toBytes() {
        const middle = this.omittedBytes
            ? [Buffer.from(`\n... ${this.omittedBytes} bytes omitted ...\n`)] : [];
        return Buffer.concat([this.head, ...middle, ...this.tail]);
    }
}

function approxTokens(text) { return Math.ceil(Buffer.byteLength(text, 'utf8') / 4); }

function truncateMiddle(text, maxTokens) {
    const bytes = Buffer.byteLength(text, 'utf8');
    const budget = maxTokens * 4;
    if (!text || bytes <= budget) return text;
    const marker = `\u2026${Math.ceil(Math.max(0, bytes - budget) / 4)} tokens truncated\u2026`;
    if (!budget) return marker;
    const leftBudget = Math.floor(budget / 2);
    const rightStart = bytes - (budget - leftBudget);
    const left = [], right = [];
    let offset = 0;
    for (const char of text) {
        const end = offset + Buffer.byteLength(char, 'utf8');
        if (end <= leftBudget) left.push(char);
        else if (offset >= rightStart) right.push(char);
        offset = end;
    }
    return left.join('') + marker + right.join('');
}

function truncatedOutput(buffer, maxTokens) {
    const text = buffer.toBytes().toString('utf8');
    if (maxTokens === undefined) return text;
    if (!buffer.omittedBytes) {
        if (Buffer.byteLength(text) <= maxTokens * 4) return text;
        const lines = text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
        return `Warning: truncated output (original token count: ${approxTokens(text)})\nTotal output lines: ${lines}\n\n${truncateMiddle(text, maxTokens)}`;
    }
    if (Buffer.byteLength(text) <= maxTokens * 4) return text;
    const marker = `... ${buffer.omittedBytes} bytes omitted ...`;
    const truncated = truncateMiddle(text, maxTokens);
    const notice = truncated.includes(marker) ? '' : `${marker}\n`;
    return `Warning: truncated output (original token count: ${Math.ceil(buffer.totalBytes / 4)})\n${notice}\n${truncated}`;
}

function responseText(result) {
    const lines = [`Chunk ID: ${result.chunk_id}`, `Wall time: ${result.wall_time_seconds.toFixed(4)} seconds`];
    if (result.exit_code !== undefined) lines.push(`Process exited with code ${result.exit_code}`);
    if (result.session_id !== undefined) lines.push(`Process running with session ID ${result.session_id}`);
    if (result.original_token_count !== undefined) lines.push(`Original token count: ${result.original_token_count}`);
    lines.push('Output:', result.output);
    return lines.join('\n');
}

module.exports = { HeadTailBuffer, OUTPUT_MAX_BYTES, approxTokens, truncateMiddle, truncatedOutput, responseText };
