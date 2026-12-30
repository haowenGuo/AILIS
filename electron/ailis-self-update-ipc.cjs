const path = require('node:path');
const { showButterDialog } = require('./butter-dialog.cjs');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { isTrustedExtensionsSender } = require('./ailis-mcp-management.cjs');
const S = require('./ailis-self-update-store.cjs');

function registerSelfUpdateIpc({ ipcMain, app, dialog, BrowserWindow, getChatWindow, getChatUrl, getManager, isBusy, markHealthy = () => {}, applyOuter }) {
    let pending = false;
    let restarting = false;
    const previews = new Set();
    ipcMain.handle('ailis:self-ready', async event => {
        if (!isTrustedExtensionsSender(event, getChatWindow(), getChatUrl())) return { ok: false };
        await markHealthy();
        return { ok: true };
    });
    ipcMain.handle('ailis:self-change-action', async (event, request) => {
        const trusted = () => isTrustedExtensionsSender(event, getChatWindow(), getChatUrl());
        if (!trusted()) return { ok: false, error: 'Only the active chat window can confirm an application change.' };
        if (pending || restarting) return { ok: false, error: 'Another application confirmation or restart is pending.' };
        pending = true;
        try {
            if (!request || !['preview', 'apply', 'rollback', 'import-regression', 'export-regression'].includes(request.action)
                || Object.keys(request).some(key => !['action', 'changeId', 'digest'].includes(key))) S.fail('invalid_request', 'Invalid application change request');
            const manager = getManager();
            if (!manager?.root) S.fail('desktop_required', 'Restart using the recovery launcher first.');
            const record = request.action === 'rollback' ? null : manager.checkedCandidate(request.changeId, request.digest);
            if (request.action === 'export-regression') {
                if (isBusy()) S.fail('task_running', 'Wait for the current task before exporting regression sources');
                const selected = await dialog.showOpenDialog(getChatWindow(), { title: '选择回归源码导出目录', properties: ['openDirectory', 'createDirectory'] });
                if (selected.canceled || !selected.filePaths?.[0]) return { ok: false, status: 'cancelled' };
                if (!trusted() || isBusy()) S.fail('state_changed', 'Task or window changed during export');
                return manager.exportRegressionInputs(record.id, request.digest, selected.filePaths[0]);
            }
            if (request.action === 'import-regression') {
                if (isBusy()) S.fail('task_running', 'Wait for the current task before reviewing regression evidence.');
                const selected = await dialog.showOpenDialog(getChatWindow(), { title: '选择官方回归报告',
                    properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
                if (selected.canceled || !selected.filePaths?.[0]) return { ok: false, status: 'cancelled' };
                if (!trusted() || isBusy()) S.fail('state_changed', 'Task or window changed during evidence selection');
                const reportPath = selected.filePaths[0];
                const review = manager.reviewRegression(record.id, request.digest, reportPath);
                const consent = await showButterDialog(getChatWindow(), { primaryId: 1, title: 'AILIS',
                    message: '确认这份官方回归记录的来源及逐题日志？',
                    detail: review.results.map(row => `${row.taskId}: ${row.baseline} → ${row.candidate}`).join('\n') +
                        '\n\n已校验题目、配置、源码绑定和文件哈希。日志来源及协议、状态检查仍需你确认；这不是远程签名认证。',
                    buttons: ['取消', '确认回归记录'], defaultId: 0, cancelId: 0, noLink: true });
                if (consent.response !== 1) return { ok: false, status: 'cancelled' };
                if (!trusted() || isBusy() || manager.busy) S.fail('state_changed', 'Task or window changed during evidence review');
                const change = manager.approveRegression(record.id, request.digest, reportPath, review.evidenceDigest);
                return { ok: true, status: 'regression_approved', change };
            }
            if (request.action === 'preview') {
                const file = path.join(manager.workspace(record.id), 'dist', record.pages[record.previewPage]);
                const url = pathToFileURL(file).href;
                const preview = new BrowserWindow({ width: 1100, height: 760, show: false, title: 'AILIS - Candidate preview',
                    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: `self-preview-${record.id}` } });
                previews.add(preview);
                preview.on('closed', () => previews.delete(preview));
                preview.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
                preview.webContents.on('will-navigate', (navigation, target) => { if (target !== url) navigation.preventDefault(); });
                preview.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
                preview.webContents.session.webRequest.onBeforeRequest((details, callback) => {
                    // Local visual preview has no host bridge and cannot contact a provider.
                    let allowed = false;
                    try {
                        const target = new URL(details.url);
                        allowed = ['data:', 'blob:', 'devtools:'].includes(target.protocol);
                        if (target.protocol === 'file:') {
                            const relative = path.relative(path.join(manager.workspace(record.id), 'dist'), fileURLToPath(target));
                            allowed = !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
                        }
                    } catch {}
                    callback({ cancel: !allowed });
                });
                try { await preview.loadURL(url); preview.show(); }
                catch (error) { preview.destroy(); throw error; }
                return { ok: true, status: 'preview_opened' };
            }
            if (isBusy()) S.fail('task_running', 'Wait for the current task to finish before switching the outer interface.');
            if (record?.requiresHarnessRegression && !manager.hasRegressionApproval?.(record)) S.fail('harness_regression_required', 'Official paired Harness regression is required before application.');
            const before = S.readActivation(manager.root);
            if (!record && !before.active) S.fail('no_previous_version', 'The installed base version is already active.');
            const result = await showButterDialog(getChatWindow(), {
                primaryId: 1,
                type: 'warning', title: 'AILIS',
                message: record ? `应用「${record.title}」并刷新界面？` : '恢复上一版界面？',
                detail: record ? `共 ${record.changes.length} 个外围源文件变更。Agent 内核不会替换或重启。\n界面会刷新，请先保存未发送的输入；对话和记忆不会回退。` : '仅切换外围版本，不重启 Agent，不回滚对话、记忆和用户文件。',
                buttons: ['取消', record ? '应用并刷新' : '恢复并刷新'], defaultId: 0, cancelId: 0, noLink: true
            });
            if (result.response !== 1) return { ok: false, status: 'cancelled', error: '已取消。' };
            if (!trusted() || isBusy() || manager.busy) S.fail('state_changed', 'The chat or task state changed during confirmation.');
            if (JSON.stringify(before) !== JSON.stringify(S.readActivation(manager.root))) S.fail('state_changed', 'The active version changed during confirmation.');
            if (typeof applyOuter !== 'function') S.fail('outer_host_missing', 'This host does not support outer-only activation');
            if (record) manager.prepareActivation(record.id, request.digest);
            else S.rollbackActivation(manager.root);
            const selected = S.readActivation(manager.root);
            S.writeJson(S.activationPath(manager.root), { ...selected, attempt: { healthy: false, startedAt: Date.now() } });
            restarting = true;
            try {
                await applyOuter();
                S.writeJson(S.activationPath(manager.root), { ...selected, attempt: null });
                return { ok: true, status: 'outer_applied' };
            } catch (error) {
                S.writeJson(S.activationPath(manager.root), before);
                if (record) { record.status = 'ready'; manager.save(record); }
                throw error;
            } finally { restarting = false; }
        } catch (error) { return { ok: false, status: error.code || 'self_update_failed', error: error.message }; }
        finally { pending = false; }
    });
}
module.exports = { registerSelfUpdateIpc };
