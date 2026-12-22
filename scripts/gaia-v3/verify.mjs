// Offline only. Read data from an existing job, never execute code from its directory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeCodexUsage } from '../../electron/codex-model-bridge.cjs';
import { scoreVisibleAnswer } from '../gaia-answer-adapter.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hashFile = file => sha(fs.readFileSync(file));
const spec = read(path.join(root, 'evals/gaia-v3/manifest.json'));

function verifyFiles(base, manifest, normalize) {
    for (const [name, digest] of Object.entries(manifest)) {
        const bytes = fs.readFileSync(path.join(base, name));
        const actual = normalize ? sha(bytes.toString('utf8').replaceAll('\r\n', '\n')) : sha(bytes);
        assert.equal(actual, digest, 'Source mismatch: ' + name);
    }
    return Object.keys(manifest).length;
}

function auditProtocol(dir, result) {
    const events = fs.readFileSync(path.join(dir, 'protocol.jsonl'), 'utf8')
        .split(/\r?\n/).filter(Boolean).map(JSON.parse);
    const requests = events.filter(e => e.event === 'request');
    const replies = events.filter(e => e.event === 'response');
    const responses = new Map(replies.map(e => [e.requestId, e]));
    assert(requests.length > 0 && requests.length === result.calls);
    assert.equal(new Set(requests.map(e => e.requestId)).size, requests.length);
    assert.equal(responses.size, replies.length);
    const total = { input: 0, cached: 0, output: 0 };
    for (const req of requests) {
        const r = responses.get(req.requestId);
        assert(req.requestId && r?.ok === true && r.status === 200);
        assert.equal(req.model, spec.model);
        assert.equal(req.reasoning?.effort, spec.effort);
        assert.equal(req.initialToolsSha256, spec.toolHeadSha256);
        assert(req.additionalToolCount > 0);
        const usage = normalizeCodexUsage(r.usage);
        const input = usage.prompt_tokens, output = usage.completion_tokens;
        const cached = r.usage?.input_tokens_details?.cached_tokens ?? r.usage?.prompt_tokens_details?.cached_tokens;
        assert(Number.isSafeInteger(input) && input > 0 && Number.isSafeInteger(output) && output > 0);
        assert(Number.isSafeInteger(cached) && cached >= 0 && cached <= input);
        total.input += input;
        total.output += output;
        total.cached += cached;
    }
    for (const key of Object.keys(total)) assert.equal(total[key], result[key]);
    return total;
}

function replay(job, questionsFile, referencesFile) {
    assert.equal(hashFile(questionsFile), spec.questionsSha256);
    assert.equal(hashFile(referencesFile), spec.referencesSha256);
    const questions = read(questionsFile);
    const gold = new Map(read(referencesFile).score.per_task.map(t => [t.task_id, String(t.final_answer)]));
    assert.equal(questions.length, 165);
    assert.equal(new Set(questions.map(q => q.id)).size, 165);
    const sessions = new Set(), hashes = [];
    const stats = { accepted: 0, autoMatches: 0, review: 0, input: 0, cached: 0, output: 0 };
    let attachments = 0;
    for (const [index, q] of questions.entries()) {
        const base = path.join(job, 'cases', String(index).padStart(3, '0') + '_' + spec.mode);
        const selected = fs.readdirSync(base).filter(name =>
            /^attempt-\d+$/.test(name) && fs.existsSync(path.join(base, name, 'verified.json')));
        assert.equal(selected.length, 1, 'Expected one accepted attempt: ' + index);
        const dir = path.join(base, selected[0]);
        const resultFile = path.join(dir, 'result.json');
        const digest = hashFile(resultFile);
        const receipt = read(path.join(dir, 'verified.json'));
        assert.equal(digest, receipt.sha);
        hashes.push(digest);
        const r = read(resultFile), session = read(path.join(dir, 'session.json'));
        assert.equal(q.index, index);
        assert.equal(sha(q.question), q.questionHash);
        assert.deepEqual(read(path.join(dir, 'input.json')), q);
        assert(r.id === q.id && r.index === index && session.id === q.id && session.questionHash === q.questionHash);
        assert(r.runId && r.runId === session.runId && r.session && r.session === session.session);
        assert(!sessions.has(r.session));
        sessions.add(r.session);
        assert(r.ok === true && r.status === 'completed' && r.arm === spec.mode && r.response.displayText.trim());
        assert(r.ms >= 0 && r.ms <= spec.timeoutMs);
        if (q.file) {
            assert.equal(path.basename(q.file), q.file);
            assert.equal(hashFile(path.join(dir, 'workspace', q.file)), q.attachmentSha);
            attachments++;
        }
        const usage = auditProtocol(dir, r);
        for (const key of Object.keys(usage)) stats[key] += usage[key];
        assert(gold.has(q.id));
        const score = scoreVisibleAnswer({ response: r.response, gold: gold.get(q.id), question: q.question });
        assert.equal(score.ok, receipt.match, 'Score mismatch: ' + index);
        assert.equal(score.needsManualReview, receipt.review, 'Review mismatch: ' + index);
        stats.accepted++;
        if (score.ok) stats.autoMatches++;
        if (score.needsManualReview) stats.review++;
    }
    assert.equal(sha(JSON.stringify(hashes)), spec.resultsSha256);
    assert.equal(attachments, 38);
    stats.visibleAutoPct = Number((100 * stats.autoMatches / stats.accepted).toFixed(2));
    stats.cachePct = Number((100 * stats.cached / stats.input).toFixed(2));
    assert.deepEqual(stats, spec.historical);
    return { ...stats, attachments };
}

const args = process.argv.slice(2);
assert(args.length === 0 || args.length === 1 || args.length === 3,
    'Usage: node scripts/gaia-v3/verify.mjs [JOB_DIR [QUESTIONS_JSON REFERENCES_JSON]]');
// Preserve the original manifest; the public desktop is a separate build.
const overlay = read(path.join(root, 'evals/gaia-v3/desktop-v1.8.json'));
const checkout = { ...spec.checkoutLfSha256 };
for (const [name, hash] of Object.entries(overlay)) {
    assert(Object.hasOwn(checkout, name), 'Unknown original file: ' + name);
    if (hash === null) {
        assert(!fs.existsSync(path.join(root, name)), 'Unexpected excluded file: ' + name);
        delete checkout[name];
    } else {
        assert.match(hash, /^[a-f0-9]{64}$/);
        checkout[name] = hash;
    }
}
const summary = { checkoutFiles: verifyFiles(root, checkout, true),
    unchangedFromV3: Object.keys(spec.checkoutLfSha256).length - Object.keys(overlay).length,
    releaseChanges: Object.values(overlay).filter(Boolean).length,
    omitted: Object.values(overlay).filter(v => v === null).length };
if (args.length) summary.frozenFiles = verifyFiles(path.join(args[0], 'runtime'), spec.frozenRawSha256, false);
if (args.length === 3) summary.replayed = replay(...args);
console.log(JSON.stringify(summary, null, 2));
