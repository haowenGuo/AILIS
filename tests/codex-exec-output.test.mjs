import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import test from 'node:test';
const require = createRequire(import.meta.url);
const { HeadTailBuffer, truncateMiddle } = require('../electron/ailis-exec-output.cjs');
const root = fileURLToPath(new URL('../', import.meta.url));

test('ported output algorithms match the untouched official Rust source', () => {
    const release = {
        "version": "0.159.0",
        "sourceSha256": {
            "codex-rs/core/src/unified_exec/head_tail_buffer.rs": "51773c7e340e8b3be3494d96e88ed6f6ec6d53845475d7ae167ccaff80297a1d",
            "codex-rs/utils/string/src/truncate.rs": "2a9b276c271c298e4f96c392b6abb9a3b1a7b77e823663fb743a64aaddcf0311"
        }
    };
    for (const [file, sha256] of Object.entries(release.sourceSha256)) {
        const source = fs.readFileSync(path.join(root, 'third_party', 'codex-exec', release.version, file));
        assert.equal(createHash('sha256').update(source).digest('hex'), sha256, `Upstream reference changed: ${file}`);
    }
    const outputDir = path.join(root, '.local', 'codex-exec-reference');
    fs.mkdirSync(outputDir, { recursive: true });
    const binary = path.join(outputDir, process.platform === 'win32' ? 'reference.exe' : 'reference');
    execFileSync('rustc', ['--edition=2024', '-A', 'dead_code', '-O',
        path.join(root, 'tests', 'fixtures', 'codex-exec-reference.rs'), '-o', binary], { timeout: 60000 });
    const inputs = [], expected = [];
    let seed = 20261026;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    for (const budget of [0, 1, 2, 8, 16, 32, 1048576]) {
        for (let iteration = 0; iteration < 30; iteration++) {
            const groups = [];
            const result = new HeadTailBuffer(budget);
            for (let group = 0; group < 3; group++) {
                const chunks = [], source = new HeadTailBuffer(budget);
                for (let i = 0; i < 5; i++) {
                    const bytes = Buffer.alloc(random() % 80);
                    for (let n = 0; n < bytes.length; n++) bytes[n] = random() & 255;
                    chunks.push(bytes.toString('hex'));
                    source.push(bytes);
                }
                groups.push(chunks.join(','));
                result.pushBuffer(source);
            }
            inputs.push(`buffer|${budget}|${groups.join(';')}`);
            expected.push(`${result.totalBytes}|${result.omittedBytes}|${result.toBytes().toString('hex')}`);
        }
    }
    for (const text of ['', 'ASCII\n'.repeat(80), '\u4e2d\u6587\ud83d\ude00\u00e9\n'.repeat(60)]) {
        for (let budget = 0; budget < 60; budget++) {
            inputs.push(`truncate|${budget}|${Buffer.from(text).toString('hex')}`);
            expected.push(Buffer.from(truncateMiddle(text, budget)).toString('hex'));
        }
    }
    const actual = execFileSync(binary, [], { input: inputs.join('\n') + '\n', encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
        .trimEnd().split(/\r?\n/);
    assert.deepEqual(actual, expected);
    console.log(`Verified ${inputs.length} same-input cases against unmodified Codex Rust source`);
});
