'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { digest, suites } = require('./data.cjs');
const { K, checkProfile } = require('./ranker.cjs');

// On Windows a short-lived reader can deny replacement of an open progress
// file. Retry only that rename; never delete the previous good checkpoint.
function replace(tmp, file, rename = fs.renameSync) {
    for (let attempt = 0; ; attempt++) {
        try { return rename(tmp, file); }
        catch (err) {
            if (!['EPERM','EACCES','EBUSY'].includes(err.code) || attempt >= 6) throw err;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** attempt);
        }
    }
}
function atomic(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + randomUUID() + '.tmp';
    const fd = fs.openSync(tmp, 'wx');
    try {
        fs.writeFileSync(fd, typeof value === 'string' ? value : JSON.stringify(value) + '\n');
        fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    replace(tmp, file);
}
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hashFile = file => digest(fs.readFileSync(file));
const exists = fs.existsSync;
const now = () => new Date().toISOString();
function alive(pid) {
    if (!Number.isSafeInteger(pid) || pid < 1) throw Error('orchestration_failed: invalid lock');
    try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}

function lock(dir) {
    const file = path.join(dir, 'controller.lock.json');
    const token = randomUUID(), claim = file + '.' + token;
    atomic(claim, { pid: process.pid, token, at: now() });
    try {
        if (exists(file)) {
            // Serialize stale-lock recovery. Never take over a live PID.
            const owner = read(file);
            if (alive(owner.pid)) throw Error('controller already running: ' + owner.pid);
            const guard = file + '.recover';
            const fd = fs.openSync(guard, 'wx');
            try {
                if (exists(file) && read(file).token === owner.token) fs.unlinkSync(file);
            } finally { fs.closeSync(fd); fs.unlinkSync(guard); }
        }
        fs.linkSync(claim, file);
    } finally { fs.unlinkSync(claim); }
    return () => { if (exists(file) && read(file).token === token) fs.unlinkSync(file); };
}

function config(dir) {
    const policy = read(path.join(dir, 'loop-policy.json'));
    for (const key of ['iterations', 'patience', 'durationMinutes', 'heartbeatSeconds', 'maxRepairAttemptsPerIssue']) {
        if (!Number.isSafeInteger(policy[key]) || policy[key] < 1) throw Error('schema_failed: invalid ' + key);
    }
    if (policy.version !== 1 || !policy.seed || policy.maxConcurrentHeavyRuns !== 1
        || !Number.isFinite(policy.minGain) || policy.minGain <= 0 || policy.minGain > 1
        || !Number.isFinite(policy.maxRegression) || policy.maxRegression < 0 || policy.maxRegression > 1)
        throw Error('schema_failed: invalid policy');
    if (policy.mode !== undefined && policy.mode !== 'development') throw Error('schema_failed: unsupported mode');
    if (policy.mode === 'development') {
        if (!policy.parent?.source || !policy.searchSeed) throw Error('schema_failed: missing development origin');
        checkProfile(policy.parent.profile);
    } else if (policy.parent || policy.searchSeed) throw Error('schema_failed: invalid experiment origin');
    for (const s of suites) {
        const input = policy.inputs?.[s];
        if (!input?.path || !/^[a-f0-9]{64}$/.test(input.sha256) || !Number.isInteger(input.count) || input.count < 5)
            throw Error('schema_failed: missing dataset pin: ' + s);
    }
    return policy;
}

function signature(dir) {
    const scripts = ['job.cjs', 'data.cjs', 'ranker.cjs', 'search.cjs', 'controller.cjs',
        '../../electron/ailis-memory-lexical-retriever.cjs', '../../electron/ailis-memory-store.cjs'];
    const hashes = Object.fromEntries(scripts.map(s => [s, hashFile(path.join(__dirname, s))]));
    for (const name of ['mission.md','acceptance.md','loop-policy.json']) hashes[name] = hashFile(path.join(dir, name));
    return { id: digest(JSON.stringify(hashes)), hashes, K, node: process.version };
}

// Only for historical measurements and training branches. A different
// controller or file writer can never grant approval to a previous run.
function checkOrigin(dir, source, replay = false) {
    const current = signature(dir);
    const stored = read(path.join(dir, 'fingerprint.json'));
    if (stored.id !== source || digest(JSON.stringify(stored.hashes)) !== source || stored.K !== K)
        throw Error('verifier_failed: corrupt experiment fingerprint');
    const changed = Object.keys(current.hashes).filter(k => current.hashes[k] !== stored.hashes[k]);
    if (source !== current.id && (!replay || changed.some(k => !['job.cjs','controller.cjs'].includes(k))
        || Object.keys(stored.hashes).length !== Object.keys(current.hashes).length))
        throw Error('verifier_failed: source or contract drift');
    return { source, changed };
}

function audit(dir) {
    const log = path.join(dir, 'event-log.jsonl');
    if (!exists(log)) return [];
    const raw = fs.readFileSync(log, 'utf8');
    const events = [];
    for (const line of raw.split('\n').filter(Boolean)) {
        let event;
        try { event = JSON.parse(line); }
        catch { throw Error('orchestration_failed: incomplete or corrupt event log; inspect before resuming'); }
        if (event.sequence !== events.length + 1) throw Error('orchestration_failed: event sequence mismatch');
        events.push(event);
    }
    return events;
}

function journal(dir) {
    const events = audit(dir);
    const state = { jobId: path.basename(dir), status: 'running', iteration: 0, activeAgentRuns: 0,
        completedSteps: 0, failedSteps: events.filter(e => e.type === 'FAILURE_CLASSIFIED').length,
        nextAction: 'verify pinned inputs', risk: 'offline retrieval only', latestArtifactPath: '', latestEvidence: '' };
    const progress = (action, extra = {}) => {
        Object.assign(state, extra, { currentAction: action, pid: process.pid, lastUpdateAt: now(), lastUpdateAgeSeconds: 0 });
        atomic(path.join(dir, 'progress.json'), state);
    };
    const event = (type, summary, extra = {}) => {
        const item = { at: now(), jobId: state.jobId, sequence: events.length + 1,
            iteration: state.iteration, type, summary, artifactPaths: [], failureCategory: null, ...extra };
        const fd = fs.openSync(path.join(dir, 'event-log.jsonl'), 'a');
        try { fs.writeFileSync(fd, JSON.stringify(item) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        events.push(item);
        progress(summary, { latestArtifactPath: item.artifactPaths[0] || state.latestArtifactPath });
        atomic(path.join(dir, 'state.json'), { ...state, sequence: item.sequence, lastEvent: type });
    };
    return { events, state, progress, event };
}

function status(dir) {
    const progressFile = path.join(dir,'progress.json');
    const progress = exists(progressFile) ? read(progressFile) : { status: 'created' };
    const owner = path.join(dir,'controller.lock.json');
    const pid = exists(owner) ? read(owner).pid : null;
    const age = progress.lastUpdateAt ? Math.floor((Date.now() - Date.parse(progress.lastUpdateAt)) / 1000) : null;
    return { ...progress, pid, alive: !!pid && alive(pid), lastUpdateAgeSeconds: age,
        stale: ['running','verifying'].includes(progress.status) && (!pid || !alive(pid) || age > config(dir).heartbeatSeconds * 3) };
}
module.exports = { atomic, replace, read, hashFile, exists, now, lock, config, signature, checkOrigin, audit, journal, status };
