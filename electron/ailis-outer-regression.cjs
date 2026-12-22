const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const S = require('./ailis-self-update-store.cjs');
const suite = require('../runtime/tool-regression-10.json');
function read(file, limit = 4 * 1024 * 1024) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) throw new Error('Invalid regression evidence file');
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function fileInside(root, relative) {
    const file = S.inside(root, relative);
    let current = file;
    while (current !== root) {
        if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Linked regression evidence is not accepted');
        current = path.dirname(current);
    }
    return file;
}
function digestFile(file) {
    const fd = fs.openSync(file, 'r'), hash = crypto.createHash('sha256'), buffer = Buffer.alloc(1024 * 1024);
    try { let length; while ((length = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, length)); }
    finally { fs.closeSync(fd); }
    return hash.digest('hex');
}
function assert(condition, message) { if (!condition) throw new Error(message); }
function verifyEvidence(reportPath, record) {
    const root = path.dirname(path.resolve(reportPath)), report = read(reportPath);
    assert(report.schema === 'ailis.official-outer-regression.v1' && report.suiteId === suite.suiteId && report.selectionSha256 === suite.selectionSha256, 'Wrong fixed regression suite');
    assert(report.changeId === record.id && report.candidateDigest === record.validation.digest && report.baselineDigest === record.baselineDigest, 'Regression evidence is for a different source version');
    assert(Array.isArray(report.trials) && report.trials.length === 20, 'Exactly twenty fresh paired trials are required');
    const artifacts = [], seen = new Set(), resultIds = new Set(), jobIds = new Set(), scores = new Map(), checksums = new Map();
    const bundles = {};
    for (const arm of ['baseline', 'candidate']) {
        const bundle = report.bundles?.[arm];
        assert(bundle && /^[a-f0-9]{64}$/.test(bundle.sha256), 'Missing frozen runtime bundle');
        const file = fileInside(root, bundle.path);
        assert(fs.statSync(file).isFile(), 'Invalid runtime bundle');
        const hash = digestFile(file);
        assert(hash === bundle.sha256, 'Runtime bundle hash mismatch');
        bundles[arm] = hash; artifacts.push({ path: bundle.path, sha256: hash });
    }
    const job = read(fileInside(root, report.jobConfig));
    assert(job.n_attempts === 1 && job.orchestrator?.n_concurrent_trials <= 5 && job.orchestrator?.n_concurrent_trials >= 1,
        'The official job must use one attempt and at most five concurrent trials');
    assert(!job.orchestrator?.retry?.max_retries && !job.environment?.import_path && !(job.environment?.extra_docker_compose || []).length,
        'Retries or a custom environment are not allowed');
    const jobTasks = (job.tasks || []).map(task => String(task.path || '').replaceAll('\\', '/').split('/').pop()).sort();
    assert(JSON.stringify(jobTasks) === JSON.stringify([...suite.selectedTaskIds].sort()) && job.agents?.length === 2,
        'The official job must contain exactly the fixed ten tasks and two AILIS arms');
    const jobArms = new Set();
    for (const agent of job.agents) {
        const arm = ['baseline', 'candidate'].find(arm => agent.kwargs?.bundle_sha256 === bundles[arm]);
        assert(arm && !jobArms.has(arm) && agent.import_path === 'ailis_agent:AilisAgent' && agent.model_name === suite.runProtocol.model &&
            agent.kwargs.reasoning_effort === suite.runProtocol.effort && agent.kwargs.outer_source_digest ===
                (arm === 'candidate' ? record.validation.digest : record.baselineDigest), 'Job agent configuration does not match both frozen arms');
        jobArms.add(arm);
    }
    artifacts.push({ path: report.jobConfig, sha256: digestFile(fileInside(root, report.jobConfig)) });
    for (const task of suite.tasks) {
        const taskRoot = fileInside(root, report.taskRoots?.[task.taskId]);
        const inventory = S.inventory(taskRoot, { exclude: [] });
        assert(inventory.files.length === Object.keys(task.files).length && inventory.files.every(file => task.files[file.path] === file.sha256),
            `Official task files differ: ${task.taskId}`);
        artifacts.push({ path: report.taskRoots[task.taskId], sha256: inventory.digest });
    }
    for (const trial of report.trials) {
        assert(['baseline', 'candidate'].includes(trial.arm) && suite.selectedTaskIds.includes(trial.taskId), 'Unexpected trial');
        const key = `${trial.arm}:${trial.taskId}`;
        assert(!seen.has(key), 'Duplicate trial or selected rerun'); seen.add(key);
        const resultFile = fileInside(root, trial.result), result = read(resultFile);
        const config = result.config || {}, agent = config.agent || {}, kwargs = agent.kwargs || {};
        assert(Object.keys(kwargs).every(key => ['bundle_path', 'bundle_sha256', 'outer_source_digest', 'reasoning_effort'].includes(key)), 'Unexpected adapter override');
        const taskId = String(result.task_id?.path || '').replaceAll('\\', '/').split('/').pop();
        assert(taskId === trial.taskId && result.id && config.job_id, 'Trial task identity mismatch');
        assert(!resultIds.has(result.id) && !config.source_trial && !config.install_only, 'Reused or install-only trial is not accepted');
        resultIds.add(result.id); jobIds.add(config.job_id);
        const started = Date.parse(result.started_at), ended = Date.parse(result.finished_at);
        assert(Number.isFinite(started) && Number.isFinite(ended) && started >= record.createdAt && ended >= started, 'Historical, pending or invalid trial');
        assert(!result.exception_info && result.verifier_result && !config.verifier?.disable, 'Invalid or unverified trial');
        assert(agent.import_path === 'ailis_agent:AilisAgent' && agent.model_name === suite.runProtocol.model && kwargs.reasoning_effort === suite.runProtocol.effort,
            'Non-official AILIS execution profile');
        const expectedDigest = trial.arm === 'candidate' ? record.validation.digest : record.baselineDigest;
        assert(kwargs.bundle_sha256 === bundles[trial.arm] && kwargs.outer_source_digest === expectedDigest &&
            result.agent_result?.metadata?.bundle_sha256 === bundles[trial.arm] && result.agent_result?.metadata?.outer_source_digest === expectedDigest,
        'Executed bundle is not bound to this baseline/candidate source');
        assert(config.environment?.type === job.environment?.type && !config.environment?.import_path && !(config.environment?.extra_docker_compose || []).length && config.timeout_multiplier === 1 &&
            !config.agent_timeout_multiplier && !config.verifier_timeout_multiplier && !agent.override_timeout_sec && !agent.max_timeout_sec &&
            !config.verifier?.override_timeout_sec && !config.verifier?.max_timeout_sec && !(config.extra_instructions || []).length && !(config.extra_instruction_paths || []).length,
        'Custom environment, instructions or timeouts are not accepted');
        assert(typeof result.task_checksum === 'string' && result.task_checksum.length >= 32, 'Missing official task checksum');
        const previous = checksums.get(taskId);
        assert(!previous || previous === result.task_checksum, 'Paired trials used different tasks'); checksums.set(taskId, result.task_checksum);
        const reward = result.verifier_result.rewards?.reward;
        assert(reward === 0 || reward === 1, 'Missing native verifier reward'); scores.set(key, reward);
        assert(trial.taskFilesSha256 === suite.tasks.find(task => task.taskId === taskId).taskFilesSha256, 'Task file manifest mismatch');
        assert(trial.protocolStateReview === 'no-errors', 'Protocol/state review is incomplete');
        const events = fileInside(root, trial.events);
        assert(fs.statSync(events).isFile() && fs.statSync(events).size > 0, 'Native model/tool logs are required');
        artifacts.push({ path: trial.result, sha256: digestFile(resultFile) }, { path: trial.events, sha256: digestFile(events) });
    }
    assert(jobIds.size === 1, 'Evidence must come from one fresh paired official job, not selected runs');
    const results = suite.selectedTaskIds.map(taskId => ({ taskId, baseline: scores.get(`baseline:${taskId}`), candidate: scores.get(`candidate:${taskId}`) }));
    assert(results.every(row => !(row.baseline === 1 && row.candidate === 0)), 'Observed pass-to-fail regression blocks promotion');
    return { changeId: record.id, digest: record.validation.digest, baselineDigest: record.baselineDigest, suiteId: suite.suiteId,
        evidenceDigest: S.hash(JSON.stringify({ report, artifacts })), results, reportPath: path.resolve(reportPath) };
}
function key(root, create = false) {
    const file = path.join(root, 'regression-approval.key');
    if (!fs.existsSync(file) && create) { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(file, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 }); }
    const value = fs.readFileSync(file); if (value.length !== 32) throw new Error('Invalid local approval key'); return value;
}
function approve(root, evidence) {
    const data = { ...evidence, approvedAt: Date.now() };
    const mac = crypto.createHmac('sha256', key(root, true)).update(JSON.stringify(data)).digest('hex');
    S.writeJson(path.join(root, 'regression-approvals', `${data.changeId}.json`), { data, mac });
}
function approved(root, record) {
    try {
        const receipt = read(path.join(root, 'regression-approvals', `${record.id}.json`));
        const expected = crypto.createHmac('sha256', key(root)).update(JSON.stringify(receipt.data)).digest('hex');
        return receipt.mac === expected && receipt.data.changeId === record.id && receipt.data.digest === record.validation?.digest &&
            receipt.data.baselineDigest === record.baselineDigest && receipt.data.suiteId === suite.suiteId;
    } catch { return false; }
}
function verifyApproval(root, record) {
    if (!approved(root, record)) return false;
    const receipt = read(path.join(root, 'regression-approvals', `${record.id}.json`));
    return verifyEvidence(receipt.data.reportPath, record).evidenceDigest === receipt.data.evidenceDigest;
}
module.exports = { verifyEvidence, approve, approved, verifyApproval };
