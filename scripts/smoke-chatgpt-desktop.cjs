'use strict';
// Explicit, quota-consuming Windows smoke test: electron scripts/smoke-chatgpt-desktop.cjs --live
// Add --agent to exercise real tool discovery, read-only file approval and two Agent turns.
// Use the desktop login and transport. No pasted keys, CLI auth, chat history or fallback provider.
if (!process.versions.electron || !process.argv.includes('--live')) throw Error('Requires Electron and --live');
const { app, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { randomInt } = require('node:crypto');
const { ASTRA } = require('../electron/chatgpt-plan.cjs');
const { registerPlan, getDesktopPlan } = require('../electron/chatgpt-desktop.cjs');
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'ailis-gpt-check-'));
app.setName('AILIS');
app.setPath('userData', path.join(app.getPath('appData'), 'ailis'));
// On Windows safeStorage depends on the existing profile's Local State.
app.setPath('sessionData', app.getPath('userData'));
app.disableHardwareAcceleration();

async function check() {
    registerPlan({ipcMain, trusted: () => false, windows: () => [], hasLegacyGrant: () => false});
    const plan = getDesktopPlan();
    const { registered, connected, model } = plan.status();
    console.log(JSON.stringify({registered, connected, astra: model?.id === ASTRA}));
    if (!registered || !connected || model?.id !== ASTRA) throw Error('desktop_plan_unavailable');
    if (process.argv.includes('--check-login')) return;
    const { callDesktopLlmProvider } = require('../electron/desktop-llm-provider.cjs');
    const { AILISGateway } = require('../electron/ailis-gateway.cjs');
    const { AILISTaskInteraction } = require('../electron/ailis-task-interaction.cjs');
    const { buildAgentDirectToolSpecs } = require('../electron/agent-loop/runner.cjs');
    const settings = { provider:'ailis-cloud', model:ASTRA, timeoutMs:45000 };
    const workspace = fs.mkdtempSync(path.join(root, 'task-'));
    const gateway = new AILISGateway({workspaceRoot:workspace, projectRoot:path.resolve(__dirname, '..'),
        auditDir:path.join(root, 'audit'), mcpServers:[], port:0, memorySummaryEnabled:false});
    let ui;
    const send = async (stage, payload) => {
        const start = Date.now();
        let deltas = 0, diagnostic;
        const result = await callDesktopLlmProvider(settings, {...payload, onTextDelta: () => { deltas++; },
            onProviderRequestEvent:record => { diagnostic = record; }});
        const { code, param, errorType, event, incompleteReason, serverRequestId, requestId, httpStatus } = result.details || diagnostic || {};
        console.log(JSON.stringify({stage, ok:result.ok, ms:Date.now()-start, deltas, calls:result.toolCalls?.length,
            code:code || result.code, param, errorType, event, incompleteReason, clientTrace:!!requestId,
            serverTrace:!!serverRequestId, httpStatus}));
        if (!requestId || !result.ok || result.model !== ASTRA || result.provider !== settings.provider) throw Error('request_failed');
        return result;
    };
    try {
        gateway.ensureAgentRunner();
        ui = new AILISTaskInteraction({gateway, rootDir:path.join(root, 'ui')});
        if (process.argv.includes('--agent')) {
            process.chdir(workspace);
            return await checkAgent(gateway, settings, workspace);
        }
        const tools = buildAgentDirectToolSpecs(gateway, {requestContext:{agentRole:'unified_agent',
            permissionProfile:'workspace-write', computerControlEnabled:false, userInputEnabled:true, memoryPolicy:'disabled'}});
        if (!tools.some(t => t.name === 'tool_search' && t.strict)) throw Error('missing_search_schema');
        const chat = await send('desktop-tools', {tools, messages:[{role:'user', content:'请只回答 17 加 24 的结果，使用阿拉伯数字，不要调用工具。'}]});
        if (chat.content !== '41' || chat.toolCalls.length) throw Error('unexpected_answer');
        if (process.argv.includes('--first-only')) return;
        const lookup = {name:'lookup_ticket', description:'Look up a test ticket by number.', strict:true,
            parameters:{type:'object', properties:{number:{type:'integer'}, note:{type:'string'}}, required:['number']}};
        const messages = [{role:'user',content:'用工具查询 35 号测试票的数值，不要备注。只回复查到的数字。'}];
        const act = await send('tool-call', {tools:[lookup], messages, toolChoice:{name:lookup.name}});
        const [call] = act.toolCalls;
        if (act.toolCalls.length !== 1 || !call?.id || call.name !== lookup.name ||
            call.arguments.number !== 35 || 'note' in call.arguments || JSON.parse(call.rawArguments).note !== null)
            throw Error('incorrect_tool_call');
        // This is the only executable capability: the answer cannot be guessed from the prompt.
        const tickets = new Map([[35, randomInt(101, 900)]]);
        const value = tickets.get(call.arguments.number);
        messages.push({role:'assistant', content:'', tool_calls:[{type:'function', id:call.id,
            function:{name:call.name, arguments:JSON.stringify(call.arguments)}}]},
            {role:'tool', tool_call_id:call.id, content:JSON.stringify({value})});
        const answer = await send('tool-result', {messages, tools:[lookup]});
        if (answer.content !== String(value)) throw Error('wrong_tool_result');
        messages.push({role:'assistant',content:answer.content},{role:'user',content:'把刚才的数值增加 7，只回复数字，不要调用工具。'});
        const follow = await send('follow-up', {messages, tools:[lookup]});
        if (follow.content !== String(value+7)) throw Error('wrong_followup');
    } finally {
        ui?.dispose();
        await gateway.stop();
    }
}
async function checkAgent(gateway, llmSettings, workspace) {
    const { randomUUID } = require('node:crypto');
    const sessionId = randomUUID();
    const ticket = randomInt(10000, 90000);
    fs.writeFileSync(path.join(workspace, 'ticket.txt'), String(ticket), {flag:'wx'});
    const history = [];
    const emit = gateway.emitGatewayEvent.bind(gateway);
    let calls = 0, routeOK = true, diagnostic;
    gateway.emitGatewayEvent = (name, event, ...rest) => {
        if (name === 'agent.llm_request') diagnostic = event.diagnostic;
        if (name === 'agent.llm_call.completed') {
            calls++;
            const {code, param, httpStatus, serverRequestId, requestId} = event.details || diagnostic || {};
            routeOK &&= event.ok && event.model === ASTRA && event.provider === 'ailis-cloud' && !!requestId;
            console.log(JSON.stringify({call:calls, ok:event.ok, astra:event.model === ASTRA,
                desktop:event.provider === 'ailis-cloud', action:event.action, code, param, httpStatus,
                ms:event.durationMs, clientTrace:!!requestId, serverTrace:!!serverRequestId}));
            diagnostic = undefined;
        }
        return emit(name, event, ...rest);
    };
    const turn = async (message, expected) => {
        const runId = randomUUID();
        const request = {runId, sessionId, message, messageHistory:history.slice(),
            llmSettings, agentLoop:'llm', planner:'llm', memoryPolicy:'disabled', directToolExecutor:true,
            nativeDirectTools:true, maxSteps:5, abortSignal:AbortSignal.timeout(90000),
            context:{runId, sessionId, workspace, llmSettings, agentRole:'unified_agent',
                memoryPolicy:'disabled', agentLoop:'llm', planner:'llm', directToolExecutor:true, nativeDirectTools:true,
                permissionProfile:'workspace-write', computerControlEnabled:false, allowOutsideWorkspace:false,
                allowComputerWideAccess:false, allowSystemMutation:false, enableWebTools:false, userInputEnabled:false}};
        let result = await gateway.runAgent(request);
        if (result.status === 'needs_approval' && result.approvalId && result.plan?.length === 1) {
            const step = result.plan[0];
            const input = step.args?.input;
            if (step.tool !== 'exec' || typeof input !== 'string' || Object.keys(step.args).length !== 1 ||
                !/^\s*text\(\s*await\s+tools\.read\(\s*\{\s*["']?path["']?\s*:\s*["'](?:\.\/)?ticket\.txt["']\s*\}\s*\)\s*\)\s*;?\s*$/.test(input)) {
                throw Error('unexpected_approval');
            }
            const approvalRunId = randomUUID();
            result = await gateway.runAgent({...request, runId:approvalRunId, context:{...request.context, runId:approvalRunId},
                message:'确认执行', approvalId:result.approvalId, confirmed:true});
        }
        const correct = routeOK && result.ok && result.status === 'completed' && result.displayText?.trim() === String(expected);
        console.log(JSON.stringify({turn:history.length/2+1, status:result.status, correct}));
        if (!correct) throw Error('agent_answer_failed');
        history.push({role:'user',content:message}, {role:'assistant',content:result.displayText});
    };
    await turn("请先搜索文件读取工具，再用 text(await tools.read({path:'ticket.txt'})) 读取当前目录的文件，只回复里面的数字。不要联网、修改文件或查看其他文件。", ticket);
    if (calls < 2) throw Error('no_tool_roundtrip');
    await turn('不用再读文件。将刚才的数值加上 17，只回复结果数字。', ticket+17);
}

app.whenReady().then(check).then(() => {
    console.log('PASS');
    app.exit(0);
}, error => {
    console.error('FAIL', /^[a-z_]+$/.test(error.message) ? error.message : error.name,
        error.code?.match?.(/^[A-Za-z_]+$/)?.[0], error.stack?.match(/[\w-]+\.cjs:\d+:\d+/g)?.slice(0,3).join(','));
    app.exit(1);
});
