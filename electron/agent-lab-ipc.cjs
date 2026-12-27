// Run history is shared with Control Panel. Only the Lab's main frame can
// see the approval ticket or decide it; never expose it on the HTTP gateway.
function registerAgentLabIpc({ ipcMain, getGateway, getWindow, getPageUrl, resolveSettings }) {
    ipcMain.handle('ailis:agent-lab-runs', async (_event, payload = {}) =>
        getGateway().listAgentAnalysisRuns(Number(payload.limit) || 40)
    );
    const isLabFrame = (event) => {
        const agentLabWindow = getWindow();
        if (!agentLabWindow || agentLabWindow.isDestroyed() || event.sender !== agentLabWindow.webContents ||
            !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false;
        return event.senderFrame.url === getPageUrl();
    };
    ipcMain.handle('ailis:agent-lab-analysis', async (event, payload = {}) => {
        const gateway = getGateway();
        const analysis = await gateway.analyzeAgentRun(payload.runId || '', {
            transcriptLimit: Number(payload.transcriptLimit || payload.limit || 2000)
        });
        if (isLabFrame(event)) {
            analysis.pendingApproval = gateway.ensureAgentRunner().getLabApproval(analysis.runId, analysis.sessionId);
        }
        return analysis;
    });
    ipcMain.handle('ailis:agent-lab-approval', async (event, payload = {}) => {
        if (!isLabFrame(event)) throw new Error('请从 Agent Lab 窗口处理审批。');
        const { runId, sessionId, approvalId, decision } = payload;
        const result = await getGateway().ensureAgentRunner().decideLabApproval(
            { runId, sessionId, approvalId, decision }, resolveSettings()
        );
        return { runId, ok: result.ok, status: result.status, displayText: result.displayText };
    });
    ipcMain.handle('ailis:agent-lab-run', async (_event, payload = {}) =>
        getGateway().runAgentAnalysis({
            ...(payload || {}),
            llmSettings: resolveSettings(payload?.llmSettings)
        })
    );
    ipcMain.handle('ailis:agent-lab-continue', async (_event, payload = {}) =>
        getGateway().continueAgentAnalysis({
            ...(payload || {}),
            llmSettings: resolveSettings(payload?.llmSettings)
        })
    );
    ipcMain.handle('ailis:agent-lab-interrupt', async (_event, payload = {}) =>
        getGateway().interruptAgentRun({
            ...(payload || {}),
            source: payload?.source || 'agent-analysis-lab'
        })
    );
}

module.exports = { registerAgentLabIpc };
