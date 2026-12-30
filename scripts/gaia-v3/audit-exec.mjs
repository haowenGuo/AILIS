// Read-only provenance check. Never loads code or shell commands from an old job.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const job = process.argv[2];
assert(job && process.argv.length === 3, 'Usage: node scripts/gaia-v3/audit-exec.mjs JOB_DIR');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const spec = read(new URL('../../evals/gaia-v3/manifest.json', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
for (const [name, digest] of Object.entries(spec.frozenRawSha256)) {
    assert.equal(sha(fs.readFileSync(path.join(job, 'runtime', name))), digest, name);
}
const results = [];
const counts = { tasksWithExec: 0, tasksWithCompletedExec: 0, calls: 0, statuses: Object.create(null) };
for (let i = 0; i < spec.historical.accepted; i++) {
    const base = path.join(job, 'cases', String(i).padStart(3, '0') + '_' + spec.mode);
    const selected = fs.readdirSync(base).filter(name =>
        /^attempt-\d+$/.test(name) && fs.existsSync(path.join(base, name, 'verified.json')));
    assert.equal(selected.length, 1, 'Expected one accepted attempt: ' + i);
    const folder = path.join(base, selected[0]);
    const result = fs.readFileSync(path.join(folder, 'result.json'));
    const digest = sha(result);
    assert.equal(digest, read(path.join(folder, 'verified.json')).sha);
    assert.equal(JSON.parse(result).index, i);
    results.push(digest);
    const lines = fs.readFileSync(path.join(folder, 'audit/audit.jsonl'), 'utf8');
    const calls = lines.split(/\r?\n/).filter(Boolean).map(JSON.parse).filter(e => e.tool === 'exec_command');
    if (calls.length) counts.tasksWithExec++;
    if (calls.some(e => e.status === 'completed')) counts.tasksWithCompletedExec++;
    for (const e of calls) {
        counts.calls++;
        counts.statuses[e.status] = (counts.statuses[e.status] ?? 0) + 1;
    }
}
assert.equal(sha(JSON.stringify(results)), spec.resultsSha256);
console.log(JSON.stringify({
    scope: 'historical only; command counts from audit logs, not a benchmark rerun',
    frozenFiles: Object.keys(spec.frozenRawSha256).length, verifiedResults: results.length,
    resultsSha256: spec.resultsSha256, ...counts, tasksWithoutExec: results.length - counts.tasksWithExec
}, null, 2));
