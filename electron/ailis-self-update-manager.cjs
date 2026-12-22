const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { applyLocalPatch, parseLocalPatch, patchBodyToText, applyUpdatePatchText } = require('./ailis-local-patch.cjs');
const S = require('./ailis-self-update-store.cjs');
const { OUTER_FORMAT, isEditable, assertOuterChanges, sourceRole } = require('./outer-host/policy.cjs');
const regression = require('./ailis-outer-regression.cjs');

const ACTIONS = Object.freeze(['get_environment', 'create_change', 'list_changes', 'inspect_change', 'read_change_file', 'search_change', 'patch_change', 'validate_change', 'request_apply', 'request_rollback']);
const TEXT = /\.(cts|mts|tsx?|cjs|mjs|js|css|json|md|html|py|txt)$/;

class AILISSelfUpdateManager {
    constructor(options = {}) {
        this.root = options.root ? path.resolve(options.root) : '';
        this.sourceKitRoot = options.sourceKitRoot || '';
        this.baseAppRoot = options.baseAppRoot || '';
        this.activeAppRoot = options.activeAppRoot || this.baseAppRoot;
        this.packaged = options.packaged === true;
        this.nodePath = options.nodePath || process.execPath;
        this.emit = options.emitGatewayEvent || (() => {});
        this.busy = false;
    }
    environment() {
        const kit = this.sourceKitRoot ? S.readJson(path.join(this.sourceKitRoot, 'manifest.json'), null) : null;
        const available = Boolean(this.root && kit?.version === 2 && kit?.format === OUTER_FORMAT);
        return { ok: true, status: available ? 'available' : 'source_kit_missing', packaged: this.packaged,
            available, activeSourceRoot: this.activeAppRoot, format: OUTER_FORMAT,
            kernelRoot: this.baseAppRoot,
            message: available ? 'Create a candidate, inspect/read/search its files, patch it, validate, then request user preview/application.'
                : 'This installation has no editable source kit. Install a build that includes the self-iteration source kit; do not modify app.asar in place.',
            boundaries: ['One existing AILIS Agent authors changes; no separate planner or semantic router.',
                'Only src/, outer/, desktop HTML pages and tests/ are editable. electron/, shared/, scripts/, runtime/ and dependency declarations are read-only references.',
                'Model calls, canonical Session/context, tool protocol/dispatch and permissions always run from the installed kernel.',
                'Applying requires native user confirmation. Executable changes require official paired regression.'] };
    }
    folder(id) {
        if (!S.validId(id)) S.fail('invalid_change', 'Invalid change id');
        const directory = path.join(this.root, 'changes', id);
        for (const candidate of [path.join(this.root, 'changes'), directory, path.join(directory, 'app')]) {
            if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) S.fail('linked_source', 'Candidate workspace cannot be a filesystem link');
        }
        return directory;
    }
    load(id) {
        const record = S.readJson(path.join(this.folder(id), 'change.json'), null);
        if (!record || record.id !== id) S.fail('change_missing', 'Candidate change not found');
        return record;
    }
    workspace(id) { return path.join(this.folder(id), 'app'); }
    save(record, context = {}) {
        record.updatedAt = Date.now();
        S.writeJson(path.join(this.folder(record.id), 'change.json'), record);
        this.emit('self_evolution.change', { runId: context.runId, sessionId: context.sessionId, change: this.summary(record) });
    }
    summary(record) {
        return { id: record.id, title: record.title, status: record.status, workspace: this.workspace(record.id),
            digest: record.validation?.digest || '', previewPage: record.previewPage, changes: record.changes || [],
            requiresHarnessRegression: record.requiresHarnessRegression === true,
            validation: record.validation ? { ok: record.validation.ok, checks: record.validation.checks, error: record.validation.error } : null,
            canApply: record.status === 'ready' && (!record.requiresHarnessRegression || this.hasRegressionApproval(record)),
            canPreview: ['ready', 'regression_required', 'applied'].includes(record.status), createdAt: record.createdAt };
    }
    target(id, relative, write = false) {
        const root = this.workspace(id), target = S.inside(root, relative);
        if (!TEXT.test(relative) || relative.startsWith('node_modules/') || relative.startsWith('dist/')) S.fail('protected_source', 'This path is not a readable application source file');
        if (write && !isEditable(relative, this.load(id).pages)) S.fail('protected_source', 'The installed kernel and build inputs are read-only; change an outer source file instead');
        let ancestor = target;
        while (ancestor !== root) {
            if (fs.existsSync(ancestor) && fs.lstatSync(ancestor).isSymbolicLink()) S.fail('linked_source', 'Candidate path contains a link');
            ancestor = path.dirname(ancestor);
        }
        return target;
    }
    hasRegressionApproval(record) { return regression.approved(this.root, record); }
    exportRegressionInputs(id, digest, destination) {
        const record = this.checkedCandidate(id, digest);
        if (this.busy) S.fail('self_update_busy', 'Another change operation is running');
        if (JSON.stringify(record.baseActivation || null) !== JSON.stringify(S.readActivation(this.root).active)) S.fail('base_changed', 'Create a candidate from the current active version before exporting');
        const output = path.join(fs.realpathSync(destination), `ailis-regression-${id}-${randomUUID().slice(0, 8)}`);
        for (const source of [this.workspace(id), path.join(this.sourceKitRoot, 'source'), path.join(this.activeAppRoot, 'dist')]) {
            const relative = path.relative(path.resolve(source), output);
            if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)) S.fail('invalid_export', 'Export outside the application source trees');
        }
        const baseline = path.join(output, 'baseline/ailis'), candidate = path.join(output, 'candidate/ailis');
        if (record.baseActivation) S.copyTree(S.verifyVersion(this.root, record.baseActivation).appRoot, baseline);
        else {
            S.copyTree(path.join(this.sourceKitRoot, 'source'), baseline);
            if (fs.existsSync(path.join(this.activeAppRoot, 'dist'))) S.copyTree(path.join(this.activeAppRoot, 'dist'), path.join(baseline, 'dist'), { exclude: [] });
        }
        S.copyTree(this.workspace(id), candidate);
        const baselineInventory = S.inventory(baseline), candidateInventory = S.inventory(candidate);
        if (baselineInventory.digest !== record.baselineDigest || candidateInventory.digest !== digest) S.fail('source_changed', 'Exported source does not match the frozen baseline/candidate; export was not approved');
        S.writeJson(path.join(baseline, 'outer-source-inventory.json'), baselineInventory);
        S.writeJson(path.join(candidate, 'outer-source-inventory.json'), candidateInventory);
        const suite = require('../runtime/tool-regression-10.json');
        S.writeJson(path.join(output, 'source-binding.json'), { schema: 'ailis.outer-regression-inputs.v1', changeId: id,
            candidateDigest: digest, baselineDigest: record.baselineDigest, suiteId: suite.suiteId, selectionSha256: suite.selectionSha256,
            createdAt: record.createdAt, runProtocol: suite.runProtocol, taskIds: suite.selectedTaskIds,
            note: 'Source export only. Build frozen installed-agent archives, then run the unmodified official Harbor paired profile. This is not regression evidence.' });
        return { ok: true, status: 'regression_sources_exported', path: output };
    }
    reviewRegression(id, digest, reportPath) {
        const record = this.checkedCandidate(id, digest);
        return regression.verifyEvidence(reportPath, record);
    }
    approveRegression(id, digest, reportPath, expectedEvidenceDigest) {
        const record = this.checkedCandidate(id, digest);
        const evidence = regression.verifyEvidence(reportPath, record);
        if (evidence.evidenceDigest !== expectedEvidenceDigest) S.fail('evidence_changed', 'Regression evidence changed during review');
        regression.approve(this.root, evidence);
        record.status = 'ready'; this.save(record);
        return this.summary(record);
    }
    attachDependencies(destination) {
        let dependencies = path.join(this.baseAppRoot, 'node_modules');
        if (this.packaged) {
            const manifest = S.readJson(path.join(this.sourceKitRoot, 'manifest.json'), null);
            if (!/^[a-f0-9]{64}$/.test(manifest?.dependencyFingerprint || '')) S.fail('source_kit_invalid', 'Invalid bundled dependency fingerprint');
            dependencies = path.join(this.root, 'dependencies', manifest.dependencyFingerprint, 'node_modules');
            if (!fs.existsSync(path.join(dependencies, '.complete'))) {
                const staging = `${dependencies}.${randomUUID()}.tmp`;
                S.copyTree(path.join(this.baseAppRoot, 'node_modules'), staging, { exclude: [] });
                fs.writeFileSync(path.join(staging, '.complete'), manifest.dependencyFingerprint);
                fs.mkdirSync(path.dirname(dependencies), { recursive: true });
                fs.renameSync(staging, dependencies);
            }
        }
        if (!fs.existsSync(dependencies)) S.fail('build_dependencies_missing', 'Bundled application/build dependencies are missing');
        fs.symlinkSync(path.resolve(dependencies), path.join(destination, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    }
    async create(args, context) {
        if (!this.environment().available) S.fail('source_kit_missing', this.environment().message);
        if (typeof args.taskText !== 'string' || !args.taskText.trim() || args.taskText.length > 16000) S.fail('invalid_request', 'create_change requires the user-requested change in taskText');
        const kit = S.readJson(path.join(this.sourceKitRoot, 'manifest.json'), null);
        if (kit.version !== 2 || kit.format !== OUTER_FORMAT || S.inventory(path.join(this.sourceKitRoot, 'source')).digest !== kit.sourceDigest) S.fail('source_kit_changed', 'Install/regenerate the split-kernel source kit; legacy whole-application candidates are not supported');
        const id = randomUUID(), workspace = this.workspace(id);
        const active = S.readActivation(this.root).active;
        if (active) {
            const version = S.verifyVersion(this.root, active);
            if (path.resolve(version.appRoot) !== path.resolve(this.activeAppRoot) || version.manifest.baseKitDigest !== kit.sourceDigest) S.fail('base_changed', 'Active outer version does not match this host; return to the installed outer version first');
            S.copyTree(version.appRoot, workspace);
        }
        else {
            S.copyTree(path.join(this.sourceKitRoot, 'source'), workspace);
            if (fs.existsSync(path.join(this.activeAppRoot, 'dist'))) S.copyTree(path.join(this.activeAppRoot, 'dist'), path.join(workspace, 'dist'), { exclude: [] });
        }
        this.attachDependencies(workspace);
        const baseline = S.inventory(workspace);
        S.writeJson(path.join(this.folder(id), 'baseline.json'), baseline);
        const record = { id, title: String(args.title || args.taskText).slice(0, 100), taskText: args.taskText,
            sessionId: context.sessionId || '', createdAt: Date.now(), status: 'draft', previewPage: args.previewPage || 'chat',
            format: OUTER_FORMAT, pages: kit.pages, baseVersion: kit.appVersion, baseKitDigest: kit.sourceDigest,
            baseActivation: S.readActivation(this.root).active, baselineDigest: baseline.digest, changes: [] };
        this.save(record, context);
        return { ok: true, status: 'draft', change: this.summary(record), sourceFiles: baseline.files.filter(file => !file.path.startsWith('dist/')).map(file => file.path),
            sourceMap: baseline.files.filter(file => !file.path.startsWith('dist/')).map(file => ({ path: file.path, role: sourceRole(file.path, kit.pages) })),
            next: 'Read/search the actual candidate source. Author patches with patch_change, then validate_change. Do not change the installed application or claim changes are active yet.' };
    }
    inspect(id) {
        const record = this.load(id);
        const current = S.inventory(this.workspace(id));
        const baseline = S.readJson(path.join(this.folder(id), 'baseline.json'), null);
        record.changes = S.diffInventory(baseline, current).filter(file => !file.path.startsWith('dist/'));
        record.requiresHarnessRegression = S.requiresHarnessRegression(record.changes);
        if (record.validation?.digest && record.validation.digest !== current.digest) record.status = 'draft';
        return { record, current };
    }
    async validate(id, args, context) {
        const { record } = this.inspect(id);
        if (!record.changes.length) S.fail('no_changes', 'No application source change found');
        if (record.format !== OUTER_FORMAT) S.fail('legacy_candidate', 'Create a new outer-only candidate');
        assertOuterChanges(record.changes, record.pages);
        const tests = args.tests || [];
        if (!Array.isArray(tests) || tests.length > 12 || tests.some(file => !/^tests\/[^\\:]+\.(cjs|mjs|js)$/.test(file))) S.fail('invalid_tests', 'tests must contain up to 12 candidate tests/*.js paths');
        for (const file of tests) this.target(id, file);
        record.status = 'validating'; record.validation = null; this.save(record, context);
        const workspace = this.workspace(id), directory = this.folder(id);
        const sourceDigest = S.inventory(workspace, { exclude: ['node_modules', 'dist'] }).digest;
        const output = path.join(directory, 'validation-result.json');
        const request = path.join(directory, 'validation-request.json');
        S.writeJson(request, { root: workspace, pages: record.pages, tests, output });
        if (fs.existsSync(output)) fs.unlinkSync(output);
        const logs = [];
        const exit = await new Promise(resolve => {
            const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|pathext|systemroot|windir|comspec|temp|tmp|home|userprofile|appdata|localappdata|lang)$/i.test(key)));
            const child = spawn(this.nodePath, [path.join(__dirname, 'ailis-self-update-worker.cjs'), request], {
                cwd: workspace, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
            });
            let size = 0, timedOut = false;
            const capture = data => { size += data.length; if (size <= 128 * 1024) logs.push(data.toString()); };
            child.stdout.on('data', capture); child.stderr.on('data', capture);
            const timer = setTimeout(() => { timedOut = true; child.kill(); }, 180000);
            child.on('error', error => { logs.push(error.message); });
            child.on('close', code => { clearTimeout(timer); resolve({ code, timedOut }); });
        });
        fs.writeFileSync(path.join(directory, 'validation.log'), logs.join(''));
        const result = S.readJson(output, { ok: false, error: exit.timedOut ? 'Validation timed out' : 'Validation worker failed', checks: [] });
        if (exit.code !== 0 || S.inventory(workspace, { exclude: ['node_modules', 'dist'] }).digest !== sourceDigest) {
            result.ok = false; result.error ||= 'Candidate source changed during validation';
        }
        record.validation = result;
        record.status = !result.ok ? 'validation_failed' : record.requiresHarnessRegression && !this.hasRegressionApproval(record) ? 'regression_required' : 'ready';
        this.save(record, context);
        return { ok: result.ok, status: record.status, change: this.summary(record), logPath: path.join(directory, 'validation.log'),
            error: result.error || '', gate: record.requiresHarnessRegression ? 'Fresh baseline/candidate official Harbor fixed-ten results are required before promotion. Local checks do not satisfy this gate.' : '' };
    }
    checkedCandidate(id, digest) {
        const { record, current } = this.inspect(id);
        if (record.format !== OUTER_FORMAT) S.fail('legacy_candidate', 'Whole-application activation is no longer supported');
        assertOuterChanges(record.changes, record.pages);
        if (!record.validation?.ok || !digest || record.validation.digest !== digest || current.digest !== digest) S.fail('candidate_changed', 'Candidate is unvalidated or has changed; validate again');
        return record;
    }
    prepareActivation(id, digest) {
        const record = this.checkedCandidate(id, digest);
        if (record.requiresHarnessRegression && !regression.verifyApproval(this.root, record)) S.fail('harness_regression_required', 'Harness changes need fresh official paired regression evidence before application');
        if (this.busy) S.fail('self_update_busy', 'Another change operation is running');
        const previous = S.readActivation(this.root);
        if (JSON.stringify(record.baseActivation || null) !== JSON.stringify(previous.active)) S.fail('base_changed', 'Another version was applied since this candidate was created; create a new candidate from the active version.');
        const versionRoot = path.join(this.root, 'versions', id);
        if (!fs.existsSync(versionRoot)) {
            S.copyTree(this.workspace(id), path.join(versionRoot, 'app'));
            this.attachDependencies(path.join(versionRoot, 'app'));
            if (S.inventory(path.join(versionRoot, 'app')).digest !== digest) S.fail('candidate_changed', 'Candidate changed while freezing the version');
            S.writeJson(path.join(versionRoot, 'version.json'), { version: 2, format: OUTER_FORMAT, pages: record.pages, id, digest, baseVersion: record.baseVersion, baseKitDigest: record.baseKitDigest, title: record.title, validation: record.validation });
        }
        S.verifyVersion(this.root, { id, digest });
        S.writeJson(S.activationPath(this.root), { version: 1, active: { id, digest }, previous: previous.active, attempt: null });
        record.status = 'applied'; this.save(record);
        return { ok: true, status: 'outer_reload_required', id, digest };
    }
    async execute(action, args = {}, context = {}) {
        if (action === 'get_environment') return this.environment();
        if (!this.root) return { ok: false, status: 'desktop_required', error: 'Local self-iteration requires the desktop host' };
        if (this.busy) return { ok: false, status: 'self_update_busy', error: 'Another change operation is running' };
        this.busy = true;
        try {
            if (action === 'create_change') return await this.create(args, context);
            if (action === 'list_changes') {
                const directory = path.join(this.root, 'changes');
                const changes = fs.existsSync(directory) ? fs.readdirSync(directory).filter(S.validId).map(id => this.summary(this.load(id))) : [];
                return { ok: true, status: 'completed', changes: changes.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30) };
            }
            if (action === 'request_rollback') {
                const available = Boolean(S.readActivation(this.root).active);
                this.emit('self_evolution.rollback_requested', { runId: context.runId, sessionId: context.sessionId, available });
                return { ok: true, status: 'needs_user_confirmation', rollbackAvailable: available, requestRollback: true };
            }
            const id = args.changeId;
            const record = this.load(id);
            if (action === 'read_change_file') {
                const file = this.target(id, args.path), data = fs.readFileSync(file);
                if (data.length > 4 * 1024 * 1024 || data.includes(0)) S.fail('file_too_large', 'Use a smaller text source file');
                const lines = data.toString('utf8').split(/\r?\n/), offset = Math.max(0, Number(args.offset) || 0), limit = Math.max(1, Math.min(200, Number(args.limit) || 100));
                return { ok: true, status: 'completed', path: args.path, sha256: S.hash(data), totalLines: lines.length, offset,
                    text: lines.slice(offset, offset + limit).map((line, index) => `${offset + index + 1}: ${line}`).join('\n').slice(0, 24000) };
            }
            if (action === 'search_change') {
                if (typeof args.query !== 'string' || !args.query || args.query.length > 200) S.fail('invalid_query', 'Provide a non-empty literal source search query');
                const matches = [];
                for (const file of S.inventory(this.workspace(id), { exclude: ['node_modules', 'dist'] }).files) {
                    if (!TEXT.test(file.path) || file.bytes > 1024 * 1024) continue;
                    const lines = fs.readFileSync(S.inside(this.workspace(id), file.path), 'utf8').split(/\r?\n/);
                    for (let index = 0; index < lines.length && matches.length < 50; index++) if (lines[index].includes(args.query)) matches.push({ path: file.path, line: index + 1, text: lines[index].slice(0, 500) });
                    if (matches.length === 50) break;
                }
                return { ok: true, status: 'completed', matches, capped: matches.length === 50 };
            }
            if (action === 'patch_change') {
                if (typeof args.patch !== 'string' || args.patch.length > 256 * 1024) S.fail('invalid_patch', 'patch must be an apply_patch-format text under 256 KiB');
                const result = await applyLocalPatch({ operations: parseLocalPatch(args.patch),
                    resolveTarget: relative => this.target(id, relative, true), addText: patchBodyToText, updateText: applyUpdatePatchText });
                const updated = this.inspect(id).record;
                updated.validation = null; updated.status = 'draft'; this.save(updated, context);
                return { ok: true, status: 'completed', result, change: this.summary(updated) };
            }
            if (action === 'validate_change') return await this.validate(id, args, context);
            if (action === 'inspect_change' || action === 'request_apply') {
                const inspected = this.inspect(id).record; this.save(inspected, context);
                return { ok: true, status: action === 'request_apply' ? 'needs_user_confirmation' : inspected.status, change: this.summary(inspected) };
            }
            S.fail('invalid_action', 'Unknown application change action');
        } catch (error) { return { ok: false, status: error.code || 'self_update_failed', error: error.message }; }
        finally { this.busy = false; }
    }
}

module.exports = { AILISSelfUpdateManager, SELF_UPDATE_ACTIONS: ACTIONS };
