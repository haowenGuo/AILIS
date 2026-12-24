// Run with Electron after build:desktop. Hidden window, isolated profile, no model or external tools.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { mkdtempSync, rmSync } = require('node:fs');
const { registerAgentLabIpc } = require('../electron/agent-lab-ipc.cjs');

const profile = mkdtempSync(path.join(app.getPath('temp'), 'ailis-lab-smoke-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.on('quit', () => {
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium may still hold its cache. */ }
});

async function smoke() {
    const page = path.resolve(__dirname, '../dist/agent-lab.html');
    const lab = new BrowserWindow({ show: false, width: 1200, height: 850, webPreferences: {
        preload: path.resolve(__dirname, '../electron/preload.cjs'), contextIsolation: true
    } });
    const run = { runId: 'lab-original', sessionId: 'lab-test', status: 'needs_approval' };
    let ticket = 1;
    const decisions = [];
    const gateway = {
        listAgentAnalysisRuns: () => ({ runs: [run] }),
        analyzeAgentRun: () => ({ ok: true, ...run, summary: { status: run.status }, rounds: [] }),
        ensureAgentRunner: () => ({
            getLabApproval: () => run.status === 'needs_approval' ? {
                ...run, approvalId: 'ticket-' + ticket, expiresAt: Date.now() + 60000,
                steps: [{ tool: 'exec', args: { input: '<b>literal</b> ' + ticket } }]
            } : null,
            decideLabApproval: input => {
                decisions.push(input);
                if (input.decision === 'approve') ticket++;
                else run.status = 'cancelled';
                return { ...run, ok: true };
            }
        })
    };
    registerAgentLabIpc({ ipcMain, getGateway: () => gateway, getWindow: () => lab,
        getPageUrl: () => pathToFileURL(page).href, resolveSettings: () => ({}) });
    const js = expr => lab.webContents.executeJavaScript(expr);
    async function waitFor(expr) {
        for (let i = 0; i < 100; i++) {
            if (await js(expr)) return;
            await new Promise(resolve => setTimeout(resolve, 30));
        }
        throw new Error(expr + ': ' + await js("document.getElementById('status-text').textContent"));
    }
    await lab.loadFile(page);
    await waitFor("!document.querySelector('#approval-box').hidden && !document.querySelector('#approve-btn').disabled");
    assert.equal(await js("document.querySelector('#approval-steps b') === null"), true);
    assert.equal(await js("document.querySelector('#approve-btn').getBoundingClientRect().height > 0"), true);
    await js("document.querySelector('#session-input').value = 'different'; document.querySelector('#approve-btn').click()");
    await waitFor("document.querySelector('#approval-steps').textContent.includes('literal</b> 2') && !document.querySelector('#deny-btn').disabled");
    await js("document.querySelector('#deny-btn').click()");
    await waitFor("document.querySelector('#approval-box').hidden && document.querySelector('#status-text').textContent.includes('已结束')");
    assert.deepEqual(decisions, ['approve', 'deny'].map((decision, i) => ({
        sessionId: run.sessionId, runId: run.runId, approvalId: 'ticket-' + (i + 1), decision
    })));
    console.log('Agent Lab built renderer + preload + main IPC: approve, refresh, deny passed');
}
app.whenReady().then(smoke).then(() => app.exit(0), e => { console.error(e); app.exit(1); });
