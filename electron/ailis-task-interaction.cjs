'use strict';
// Presentation/lifecycle records only. The Session context remains the sole model history.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { AILISSessionContextStore } = require('./ailis-session-context-store.cjs');
const { lineDiff } = require('./ailis-task-file-diff.cjs');
const { validateToolContract } = require('./ailis-tool-contracts.cjs');
const { validateAnswers } = require('./ailis-request-user-input.cjs');
const hash = value => createHash('sha256').update(value).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const LIVE = new Set(['starting', 'running', 'stopping']);
const CATALOG = '__task_interaction_sessions_v1__';
const fail = (status, error) => ({ ok: false, status, error });

class AILISTaskInteraction extends EventEmitter {
    constructor({ rootDir, gateway, getSettings = () => ({}), getLegacyHistory = () => null, asyncJournal = false }) {
        super();
        this.asyncJournal = asyncJournal;
        this.writes = new Map();
        this.root = path.resolve(rootDir);
        this.gateway = gateway;
        this.getSettings = getSettings;
        this.getLegacyHistory = getLegacyHistory;
        this.sessions = new Map();
        this.replays = new Map();
        this.active = new Map();
        this.pendingUserInputs = new Map();
        this.serial = new Map();
        this.storageErrors = new Map();
        this.locks = new AILISSessionContextStore({ rootDir: path.join(this.root, 'owners') });
        this.listener = event => {
            const run = [...this.active.values()].find(run => run.id === event.payload?.runId);
            if (!run || this.storageErrors.has(run.sessionId)) return;
            try { this.observe(event); } catch (error) { this.storageFailure(run.sessionId, error); }
        };
        gateway.on('event', this.listener);
        // The gateway calls this only after its existing permission and safety gates.
        gateway.taskInteraction = this;
    }

    newState(sessionId, release) {
        if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 200) throw new Error('无效会话标识');
        const file = path.join(this.root, `${hash(sessionId)}.jsonl`);
        return { sessionId, seq: 0, runs: [], byId: new Map(), changed: new Map(), dynamic: new Set(), receipts: {}, file,
            release: release || this.locks.acquireSession(sessionId) };
    }

    load(sessionId) {
        if (this.sessions.has(sessionId)) return this.sessions.get(sessionId);
        // A synchronous producer can overtake a cold IPC read. Transfer the
        // original lease, never publish a partly reduced state or wait on IPC.
        const pending = this.replays.get(sessionId);
        const state = this.newState(sessionId, pending?.state.release);
        if (pending) {
            this.replays.delete(sessionId);
            pending.stream.destroy();
        }
        const {file, release} = state;
        try {
            if (fs.existsSync(file)) {
                const data = fs.readFileSync(file, 'utf8');
                // Do not silently erase a damaged or interrupted journal write.
                for (const line of data.split('\n').filter(Boolean)) this.reduce(state, JSON.parse(line));
            }
        } catch (error) { release(); throw error; }
        return this.activate(state);
    }

    activate(state) {
        const {sessionId, release} = state;
        try {
            this.sessions.set(sessionId, state);
            state.activating = true;
            if (state.seq === 0 && sessionId !== CATALOG) {
                const legacy = this.getLegacyHistory(sessionId)?.messages || [];
                if (legacy.length) this.record(sessionId, { type: 'run.add', run: {
                    id: `history_${hash(sessionId)}`, kind: 'history', status: 'completed',
                    startedAt: Date.now(), endedAt: Date.now(), items: legacy.filter(item => ['user', 'assistant'].includes(item.role)).map((item, index) => ({
                        id: `legacy_${index}`, kind: item.role, text: String(item.content || ''), status: item.role === 'user' ? 'included' : 'final',
                        attachments: (item.attachments || []).map(a => ({ name: a.name || a.label || '历史附件（原图未保存）', path: a.path || '' }))
                    }))
                } });
            }
            for (const run of state.runs.filter(run => LIVE.has(run.status))) {
                for (const item of run.items.filter(item => item.kind === 'request_user_input' && item.status === 'pending')) {
                    this.record(sessionId, { type: 'item', runId: run.id,
                        item: { id: item.id, status: 'interrupted', resolvedAt: Date.now() } });
                }
                this.record(sessionId, { type: 'run.patch', runId: run.id,
                    patch: { status: 'unknown', endedAt: Date.now(), error: '宿主已重启，无法确认旧任务是否退出。未处理的追加没有自动重放。' } });
            }
            state.activating = false;
            return state;
        } catch (error) { this.sessions.delete(sessionId); release(); throw error; }
    }

    // IPC readers share one cold replay. A list preview of an unopened
    // session neither imports legacy history nor changes recovery records.
    prepare(sessionId, preview = false) {
        if (this.disposed) return Promise.reject(new Error('任务宿主已关闭'));
        if (this.sessions.has(sessionId)) return Promise.resolve(this.sessions.get(sessionId));
        let job = this.replays.get(sessionId);
        if (!job) {
            const state = this.newState(sessionId);
            const stream = fs.createReadStream(state.file, { encoding: 'utf8', highWaterMark: 128 * 1024 });
            job = { state, stream, preview };
            this.replays.set(sessionId, job);
            job.promise = this.replay(job);
        } else if (!preview) job.preview = false;
        return job.promise;
    }

    async replay(job) {
        const {state, stream} = job;
        const {sessionId} = state;
        let tail = '', failure;
        const owns = () => this.replays.get(sessionId) === job;
        try {
            let deadline = performance.now() + 4;
            for await (const chunk of stream) {
                if (!owns()) break;
                const lines = chunk.split('\n');
                lines[0] = tail + lines[0];
                tail = lines.pop();
                for (const line of lines) if (line) this.reduce(state, JSON.parse(line));
                if (performance.now() >= deadline) {
                    await new Promise(resolve => setImmediate(resolve));
                    deadline = performance.now() + 4;
                }
            }
            if (tail && owns()) this.reduce(state, JSON.parse(tail));
        } catch (error) {
            if (error.code !== 'ENOENT' || stream.bytesRead) failure = error;
        }
        if (!owns()) {
            if (!this.disposed && this.sessions.has(sessionId)) return this.sessions.get(sessionId);
            throw failure || new Error('会话读取已中断');
        }
        this.replays.delete(sessionId);
        if (failure || job.preview) {
            state.release();
            if (failure) throw failure;
            return state;
        }
        return this.activate(state);
    }

    reduce(state, event) {
        if (event.sessionId !== state.sessionId || event.seq !== state.seq + 1) throw new Error('任务记录序号不连续');
        state.visualSeq ||= new WeakMap();
        if (event.type === 'run.add') {
            state.runs.push(event.run);
            state.byId.set(event.run.id, event.run);
            state.changed.set(event.run, event.seq);
            state.visualSeq.set(event.run, event.seq);
            if (event.run.items.some(item => item.kind === 'self_change')) state.dynamic.add(event.run);
        }
        if (event.type === 'session.select') {
            state.currentSessionId = event.targetSessionId;
            state.sessionIds ||= [];
            if (!state.sessionIds.includes(event.targetSessionId)) state.sessionIds.push(event.targetSessionId);
        }
        if (event.type === 'receipt' || event.type === 'input') state.receipts[event.receipt.clientMessageId] = event.receipt;
        const run = state.byId.get(event.runId);
        if (run) state.changed.set(run, event.seq);
        if (run && event.type === 'run.patch') Object.assign(run, event.patch);
        const tool = event.type === 'item' && event.item?.kind === 'tool';
        state.lastTool = null;
        const wasExecuting = tool && run?.items.some(item => item.kind === 'tool' && item.status === 'running');
        if (run && (event.type === 'item' || event.type === 'input')) {
            const old = run.items.find(item => item.id === event.item.id);
            if (old) Object.assign(old, event.item); else run.items.push(event.item);
            if (tool) state.lastTool = { run, item: old || event.item };
            if (event.item.kind === 'self_change') state.dynamic.add(run);
        }
        if (run && event.type === 'draft.delta') {
            let item = run.items.find(item => item.id === event.streamId);
            if (!item) { item = { id: event.streamId, kind: 'draft', text: '', status: 'streaming' }; run.items.push(item); }
            // Offsets only. A missing cursor, intervening event or stream switch
            // falls back to the ordinary full run, never a guessed text splice.
            if (state.tail?.item !== item) {
                state.tail = { run, item, offsets: new Map() };
                state.visualSeq.set(run, event.seq);
            }
            const offsets = state.tail.offsets;
            offsets.set(state.seq, item.text.length);
            if (offsets.size > 128) offsets.delete(offsets.keys().next().value);
            item.text += event.delta;
        } else {
            state.tail = null;
            if (run && (!tool || wasExecuting !== run.items.some(i => i.kind === 'tool' && i.status === 'running'))) {
                state.visualSeq.set(run, event.seq);
            }
        }
        state.seq = event.seq;
    }

    record(sessionId, body, preceding = null) {
        const events = this.recordBatch(sessionId, preceding ? [preceding, body] : [body]);
        return events.at(-1);
    }

    // Only combine records already available in the same synchronous operation.
    // Do not buffer across operations, acknowledge early or change the JSONL schema.
    recordBatch(sessionId, bodies) {
        if (this.storageErrors.has(sessionId)) throw new Error(this.storageErrors.get(sessionId));
        if (!bodies.length) return [];
        const state = this.load(sessionId);
        const start = state.reservedSeq ?? state.seq;
        const events = bodies.map((body, i) => ({ ...body, sessionId, seq: start + i + 1, ts: Date.now() }));
        // Durable before broadcast/receipt. A journal error must not look like acceptance.
        let lines;
        try {
            lines = events.map(event => JSON.stringify(event));
            // Import/recovery and the session catalog have synchronous readers.
            // Live desktop jobs reserve sequence numbers but never expose the
            // corresponding rows or receipts until FileHandle.sync succeeds.
            if (this.asyncJournal && !state.activating && sessionId !== CATALOG) {
                this.enqueueWrite(state, lines);
                return events;
            }
            // Acquiring the session lease has already created root/owners.
            const fd = fs.openSync(state.file, 'a');
            try { fs.writeFileSync(fd, lines.join('\n') + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        } catch (error) { this.storageFailure(sessionId, error); throw error; }
        // The journal already contains the canonical serialized value. Parse it
        // once so mutations by subscribers cannot alter persisted state.
        for (const line of lines) this.reduce(state, JSON.parse(line));
        for (const event of events) this.emit('event', event);
        return events;
    }

    async appendDurable(file, text) {
        const fd = await fs.promises.open(file, 'a');
        try {
            await fd.writeFile(text, 'utf8');
            await fd.sync();
        } finally { await fd.close(); }
    }

    enqueueWrite(state, lines) {
        const { sessionId } = state;
        state.reservedSeq = (state.reservedSeq ?? state.seq) + lines.length;
        const prior = this.writes.get(sessionId) || Promise.resolve();
        const pending = prior.then(async () => {
            if (this.storageErrors.has(sessionId)) return;
            await this.appendDurable(state.file, lines.join('\n') + '\n');
            const committed = lines.map(line => JSON.parse(line));
            for (const event of committed) this.reduce(state, event);
            // A draft contributes a string only. Other events may contain
            // objects retained by the reducer; isolate those from subscribers.
            for (const [i, event] of committed.entries()) {
                this.emit('event', event.type === 'draft.delta' ? event : JSON.parse(lines[i]));
            }
        }).catch(error => this.storageFailure(sessionId, error)).finally(() => {
            if (this.writes.get(sessionId) === pending) this.writes.delete(sessionId);
        });
        this.writes.set(sessionId, pending);
    }

    async drain(sessionId) {
        const pending = this.writes.get(sessionId);
        if (pending) await pending;
        if (this.storageErrors.has(sessionId)) throw new Error(this.storageErrors.get(sessionId));
    }

    async drainAll() {
        while (this.writes.size) await Promise.all([...this.writes.values()]);
    }

    storageFailure(sessionId, error) {
        if (this.storageErrors.has(sessionId)) return;
        const message = `任务记录写入失败：${error.message}。已关闭后续执行入口；请检查磁盘和旧进程，修复后重启。现有文件修改不会回滚。`;
        this.storageErrors.set(sessionId, message);
        const run = this.active.get(sessionId);
        if (run) {
            clearTimeout(run.timer); run.timer = null; run.stopping = true;
            run.controller.abort('task_storage_failure');
            void Promise.resolve().then(() => this.gateway.interruptAgentRun({ runId: run.id, sessionId, source: 'task-storage-failure' })).catch(() => {});
            void Promise.resolve().then(() => this.gateway.computerTool?.runtime?.stopOwnedRun?.(run.id)).catch(() => {});
        }
        // This is explicitly an in-memory fault, not a successfully persisted terminal event.
        this.emit('storage-error', { sessionId, error: message });
    }

    snapshot(sessionId, since) {
        return copy(this.snapshotForIPC(sessionId, since));
    }

    // Borrowed read-only projection, only for a synchronous ipcMain return:
    // Electron structured-clones it across the process boundary. In-process
    // readers must use snapshot() above to obtain an independent object.
    snapshotForIPC(sessionId, since, summarizeChange, incremental = false) {
        const { seq, runs, changed, dynamic, visualSeq, tail, byId, lastTool } = this.load(sessionId);
        const active = this.active.get(sessionId);
        // The terminal notification can reach a reader before drain() releases
        // ownership. Never expose an already-finished turn as still running.
        const activeRunId = active && (!active.finishing || LIVE.has(byId.get(active.id)?.status)) ? active.id : '';
        const storageError = this.storageErrors.get(sessionId) || '';
        // Keep the journal and full snapshot API authoritative. Only readers with
        // a matching session cursor may request changed turns. Self-change cards
        // have extra host state that can change independently of journal events.
        const delta = !storageError && Number.isSafeInteger(since) && since >= 0 && since <= seq;
        // A tool completion should not retransmit a long draft. Only send the
        // merged item if the reader has every event before it.
        if (incremental && delta && !dynamic.size && lastTool && since === seq - 1) {
            return { sessionId, seq, baseSeq: since, activeRunId, storageError, runs: [],
                revisions: [visualSeq.get(lastTool.run)], toolPatch: { runId: lastTool.run.id, item: lastTool.item } };
        }
        if (incremental && delta && !dynamic.size && tail?.offsets.has(since)) {
            const offset = tail.offsets.get(since);
            if (offset > 0 && tail.item.status === 'streaming') {
                return { sessionId, seq, baseSeq: since, activeRunId,
                    storageError, runs: [], draftPatch: { runId: tail.run.id, id: tail.item.id,
                        offset, text: tail.item.text.slice(offset) } };
            }
        }
        let selected = delta ? runs.filter(run => changed.get(run) > since || dynamic.has(run)) : runs;
        if (storageError || (summarizeChange && dynamic.size)) {
            selected = selected.map(run => {
                let row = run;
                if (storageError && LIVE.has(run.status)) row = { ...run, status: 'unknown', storageError, error: storageError };
                if (!summarizeChange || !dynamic.has(run)) return row;
                return { ...row, items: row.items.map(item => {
                    if (item.kind !== 'self_change' || !item.change?.id) return item;
                    try { return { ...item, change: summarizeChange(item.change.id) }; } catch { return item; }
                }) };
            });
        }
        return { sessionId, seq, activeRunId, storageError,
            ...(delta ? { baseSeq: since } : {}),
            ...(incremental && !storageError ? { revisions: selected.map(run =>
                dynamic.has(run) ? null : visualSeq?.get(run) ?? null) } : {}), runs: selected };
    }

    receipt({ sessionId, clientMessageId }) {
        if (this.storageErrors.has(sessionId)) return fail('storage_error', this.storageErrors.get(sessionId));
        return copy(this.load(sessionId).receipts[clientMessageId] || { ok: false, status: 'not_received' });
    }

    currentSession({ sessionId } = {}) {
        return this.exclusive(CATALOG, async () => {
            const catalog = this.load(CATALOG);
            if (!catalog.currentSessionId) {
                const target = sessionId && sessionId !== CATALOG ? sessionId : `user_${randomUUID()}`;
                await this.prepare(target);
                this.record(CATALOG, { type: 'session.select', targetSessionId: target });
            }
            return { sessionId: catalog.currentSessionId };
        });
    }

    sessionEntry({sessionId, runs}) {
        const isUser = item => item.kind === 'user';
        const first = runs.find(run => run.items.some(isUser))?.items.find(isUser);
        return { sessionId, title: first?.text.slice(0, 70) || '新对话',
            updatedAt: runs.at(-1)?.endedAt || runs.at(-1)?.startedAt || 0, runCount: runs.filter(run => run.kind !== 'history').length };
    }

    sessionList() {
        const catalog = this.load(CATALOG);
        return { currentSessionId: catalog.currentSessionId || '', sessions: [...(catalog.sessionIds || [])].reverse()
            .map(sessionId => this.sessionEntry(this.load(sessionId))) };
    }

    async sessionListForIPC() {
        const catalog = this.load(CATALOG);
        const sessions = [];
        for (const id of [...(catalog.sessionIds || [])].reverse()) {
            sessions.push(this.sessionEntry(await this.prepare(id, true)));
        }
        return { currentSessionId: catalog.currentSessionId || '', sessions };
    }

    switchSession({ expectedSessionId, targetSessionId, createNew = false }) {
        return this.exclusive(CATALOG, async () => {
            const catalog = this.load(CATALOG);
            if (!catalog.currentSessionId || expectedSessionId !== catalog.currentSessionId) return fail('session_conflict', '会话已切换，请刷新后重试');
            const current = await this.prepare(expectedSessionId);
            const busy = () => this.active.size || this.writes.size || this.gateway.activeUnifiedTurns?.size || this.storageErrors.has(expectedSessionId) || current.runs.some(run => run.status === 'unknown');
            if (busy())
                return fail('session_busy', '请先等待当前任务结束，或停止并确认退出，再切换会话');
            const target = createNew ? `user_${randomUUID()}` : targetSessionId;
            if (!createNew && !(catalog.sessionIds || []).includes(target)) return fail('invalid_session', '目标不在本地会话列表中');
            await this.prepare(target);
            if (busy()) return fail('session_busy', '请先等待当前任务结束，或停止并确认退出，再切换会话');
            this.record(CATALOG, { type: 'session.select', targetSessionId: target });
            return { ok: true, sessionId: target };
        });
    }

    exclusive(sessionId, operation) {
        const prior = this.serial.get(sessionId) || Promise.resolve();
        const next = prior.catch(() => {}).then(operation).then(async result => {
            if (this.writes.has(sessionId)) await this.drain(sessionId);
            return result;
        });
        this.serial.set(sessionId, next);
        next.finally(() => { if (this.serial.get(sessionId) === next) this.serial.delete(sessionId); }).catch(() => {});
        return next;
    }

    submit(input = {}) {
        return this.exclusive(input.sessionId, async () => {
            const { sessionId, clientMessageId, expectedRunId = '' } = input;
            if (sessionId === CATALOG) return fail('invalid_session', '不能在会话目录中执行任务');
            const selected = this.sessions.get(CATALOG)?.currentSessionId;
            if (selected && selected !== sessionId) return fail('session_conflict', '会话已切换，消息未执行，草稿已保留');
            if (this.storageErrors.has(sessionId)) return fail('storage_error', this.storageErrors.get(sessionId));
            const state = this.load(sessionId);
            if (typeof clientMessageId !== 'string' || !/^[\w-]{8,100}$/.test(clientMessageId)) return fail('invalid_input', '缺少消息标识');
            const text = typeof input.text === 'string' ? input.text.trim() : '';
            const attachments = Array.isArray(input.attachments) ? input.attachments : [];
            if (!text || text.length > 200000) return fail('invalid_input', '消息为空或超过 200,000 字符');
            const fingerprint = hash(JSON.stringify({ text, attachments, expectedRunId, kind: input.kind || 'task', ephemeralDeveloperMessage: input.ephemeralDeveloperMessage || '' }));
            const old = state.receipts[clientMessageId];
            if (old) return old.fingerprint === fingerprint ? copy(old) : fail('message_id_conflict', '消息标识已用于其他内容');
            const active = this.active.get(sessionId);
            const proactive = input.kind === 'proactive';
            if (proactive && (active || expectedRunId)) return fail('session_busy', '用户任务正在执行，本次主动搭话已跳过');
            if (active && (active.id !== expectedRunId || active.stopping || active.finishing)) return fail('run_conflict', '任务状态已改变，草稿已保留，请刷新后重试');
            if (active && [...this.pendingUserInputs.values()].some(pending => pending.run === active && !pending.asynchronous)) {
                return fail('user_input_required', '请先在问题下方回答或取消；当前输入已保留');
            }
            if (active && attachments.length) return fail('attachments_while_running', '运行中仅支持追加文字；附件和草稿已保留');
            let savedAttachments;
            try { savedAttachments = attachments.map(a => this.persistAttachment(a)); }
            catch (error) { return fail('invalid_attachment', error.message); }
            if (!active && this.gateway.activeUnifiedTurns?.has(sessionId)) return fail('session_busy', '此会话已有其他入口正在执行，请等待其结束');
            // Unknown recovery requires explicit user confirmation, never side-effect replay.
            if (!active && state.runs.some(run => run.status === 'unknown')) return fail('recovery_required', '旧任务状态未知，请先确认旧任务及其进程已经退出');
            const id = active?.id || `agent_${randomUUID()}`;
            const receipt = { ok: true, status: active ? 'queued' : 'accepted', sessionId, runId: id,
                clientMessageId, fingerprint, startsNewRun: !active, followedEndedRun: !active && Boolean(expectedRunId) };
            const begin = active ? null : { type: 'run.add', run: { id, kind: proactive ? 'proactive' : 'task', status: 'starting', startedAt: Date.now(), items: [] } };
            // Message body and receipt are one durable record: a lost IPC reply
            // can never acknowledge an input whose body was not persisted.
            this.record(sessionId, { type: 'input', receipt, runId: id, item: { id: clientMessageId, kind: proactive ? 'progress' : 'user', text: proactive ? '主动搭话 · 使用当前会话' : text,
                status: active ? 'queued' : 'accepted', attachments: savedAttachments, createdAt: Date.now() } }, begin);
            if (this.asyncJournal) await this.drain(sessionId);
            const request = { sessionId, runId: id, message: text, attachments: attachments.map(({ dataUrl, ...metadata }) => metadata),
                modelImageAttachments: attachments.filter(a => /^data:image\//.test(a.dataUrl || '')).map(a => ({ image_url: a.dataUrl, detail: 'original' })),
                agentLoop: 'llm', directToolExecutor: true,
                context: { workspace: this.gateway.workspaceRoot, runtimeKind: 'desktop', agentLoop: 'llm',
                    userInputEnabled: !proactive,
                    directToolExecutor: true, agentRole: 'unified_agent', unifiedAgent: true, taskAgentRoutingOwned: false },
                llmSettings: this.getSettings() };
            if (proactive) {
                request.suppressCurrentUserMessage = true;
                request.ephemeralDeveloperMessage = String(input.ephemeralDeveloperMessage || '');
                Object.assign(request.context, { suppressCurrentUserMessage: true, ephemeralDeveloperMessage: request.ephemeralDeveloperMessage });
            }
            if (active) {
                let result;
                try { result = await this.gateway.runAgent({ ...request, expectedRunId: id, clientMessageId }); }
                catch (error) { result = fail('rejected', error.message); }
                if (!result?.steerAccepted) {
                    const rejected = { ...receipt, ...fail('rejected', result?.displayText || result?.error || '此轮已关闭追加入口，消息未执行') };
                    this.record(sessionId, { type: 'input', receipt: rejected, runId: id, item: { id: clientMessageId, status: 'rejected', error: rejected.error } });
                    return rejected;
                }
                return receipt;
            }
            const running = { id, sessionId, stopping: false, controller: new AbortController(), tools: new Set() };
            this.active.set(sessionId, running);
            running.promise = Promise.resolve().then(async () => {
                let result;
                try {
                    result = await this.gateway.runAgent({ ...request, interactionStart: true, abortSignal: running.controller.signal,
                        onTextDelta: (delta, metadata) => this.delta(running, delta, metadata),
                        onTextStreamEvent: event => this.stream(running, event) });
                } catch (error) { result = fail('failed', error.message); }
                if (running.stopping) {
                    // A wrapper timeout is not proof that the underlying operation exited.
                    while (running.tools.size) await Promise.allSettled([...running.tools]);
                    try { running.exitConfirmed = await this.gateway.computerTool?.runtime?.stopOwnedRun?.(id) ?? true; }
                    catch { running.exitConfirmed = false; }
                }
                this.flush(running);
                running.finishing = true;
                if (this.asyncJournal) await this.drain(sessionId);
                const stopped = running.stopping || result?.status === 'interrupted';
                const status = stopped ? (running.exitConfirmed === false ? 'unknown' : 'stopped') : result?.ok === true && result?.status === 'completed' ? 'completed' : 'failed';
                const finalText = result?.displayText || result?.text || '';
                if (!stopped && finalText) {
                    this.record(sessionId, { type: 'item', runId: id,
                        item: { id: `${id}:final`, kind: 'assistant', text: finalText, status: 'final', speechText: result.speechText || finalText,
                            ...(result.surface ? { surface: result.surface } : {}) } });
                    // Explicit Markdown references only; never scan attachments/stdout or alter the reply.
                    await require('./ailis-task-artifacts.cjs').registerFinalArtifacts(this, sessionId, id, finalText);
                }
                for (const item of this.load(sessionId).runs.find(run => run.id === id).items.filter(item => item.kind === 'user' && ['queued', 'accepted'].includes(item.status))) {
                    this.record(sessionId, { type: 'item', runId: id, item: { id: item.id, status: 'unprocessed' } });
                }
                for (const pending of this.pendingUserInputs.values()) {
                    if (pending.run === running && pending.asynchronous) pending.finish(null, 'cancelled');
                }
                this.record(sessionId, { type: 'run.patch', runId: id, patch: { status, endedAt: Date.now(),
                    error: status === 'unknown' ? '无法确认本任务的命令进程已经退出，请人工检查。' : status === 'failed' ? result?.error?.message || result?.error || finalText || `执行未完成：${result?.status || 'unknown'}` : '' } });
                if (this.asyncJournal) await this.drain(sessionId);
                this.active.delete(sessionId);
            }).catch(error => {
                // Keep ownership blocked if durable terminal-state recording fails.
                this.active.set(sessionId, running);
                this.storageFailure(sessionId, error);
            });
            return receipt;
        });
    }

    async proactive(input) {
        // Same pre-existing proactive context, gates and unified Agent; no user-message forgery.
        const receipt = await this.submit({ ...input, kind: 'proactive', text: input.message, expectedRunId: '' });
        if (!receipt.ok) return receipt;
        await this.active.get(input.sessionId)?.promise;
        const run = this.snapshot(input.sessionId).runs.find(run => run.id === receipt.runId);
        const final = run?.items.find(item => item.kind === 'assistant' && item.status === 'final');
        return { ok: run?.status === 'completed', status: run?.status, text: final?.text || '', displayText: final?.text || '',
            model: run?.model || '', hostOwned: true, error: run?.error || '' };
    }

    requestUserInput(args, context = {}, { asynchronous = false } = {}) {
        const sessionId = context.sessionId || context.sessionKey;
        const run = this.active.get(sessionId);
        if (!run || run.id !== context.runId || run.stopping || this.disposed) {
            throw new Error('request_user_input requires an active interactive desktop task');
        }
        // The async adapter has already validated its own schema (free text is legal).
        const validation = asynchronous ? { ok: true } : validateToolContract('request_user_input', args);
        if (!validation.ok) throw new Error(validation.errors.join('; '));
        // Keep the question distinct from the tool telemetry item with the same callId.
        const id = `request_user_input:${context.callId}`;
        if (!context.callId || this.pendingUserInputs.has(id)) throw new Error('request_user_input requires a unique call id');
        const questions = copy(args.questions);
        // The answer is journaled before waking the original tool call. A renderer
        // reload only reads this journal; it never replays the task or the tool.
        return new Promise((resolve, reject) => {
            const signals = [...new Set([run.controller.signal, this.gateway.agentRunner?.getRunAbortSignal?.(run.id)].filter(Boolean))];
            let settled = false;
            const finish = (response, status = 'answered') => {
                if (settled) return;
                settled = true;
                this.pendingUserInputs.delete(id);
                signals.forEach(signal => signal.removeEventListener('abort', abort));
                try {
                    this.record(sessionId, { type: 'item', runId: run.id, item: {
                        id, status, resolvedAt: Date.now(), ...(response ? { response } : {})
                    } });
                } catch (error) { reject(error); return; }
                const settle = () => {
                    if (response) resolve(response);
                    else reject(new Error('request_user_input was cancelled before receiving a response'));
                };
                if (this.asyncJournal) this.drain(sessionId).then(settle, reject);
                else settle();
            };
            const abort = () => finish(null, 'cancelled');
            this.pendingUserInputs.set(id, { run, questions, finish, asynchronous });
            signals.forEach(signal => signal.addEventListener('abort', abort, { once: true }));
            try {
                this.flush(run);
                this.record(sessionId, { type: 'item', runId: run.id, item: {
                    id, callId: context.callId, kind: 'request_user_input', questions, status: 'pending', createdAt: Date.now(),
                    ...(asynchronous ? { asynchronous: true } : {})
                } });
                if (signals.some(signal => signal.aborted)) abort();
            } catch (error) {
                settled = true;
                this.pendingUserInputs.delete(id);
                signals.forEach(signal => signal.removeEventListener('abort', abort));
                reject(error);
            }
        });
    }

    answerUserInput({ sessionId, runId, itemId, answers, cancel = false } = {}) {
        return this.exclusive(sessionId, () => {
            if (this.storageErrors.has(sessionId)) return fail('storage_error', this.storageErrors.get(sessionId));
            const item = this.load(sessionId).runs.find(run => run.id === runId)?.items
                .find(item => item.id === itemId && item.kind === 'request_user_input');
            if (!item) return fail('request_conflict', '此问题不属于当前任务');
            const response = cancel ? null : { answers };
            if (!cancel && !validateAnswers(item.questions, answers)) return fail('invalid_answers', '请回答每个问题');
            // Lost IPC responses may be retried, but a second, different answer
            // must never resume the loop again or overwrite the recorded answer.
            if ((item.status === 'answered' && !cancel && JSON.stringify(item.response) === JSON.stringify(response)) ||
                (item.status === 'cancelled' && cancel)) return { ok: true };
            const pending = this.pendingUserInputs.get(itemId);
            if (!pending || pending.run !== this.active.get(sessionId) || pending.run.id !== runId || pending.run.stopping) {
                return fail('request_conflict', '问题已结束或任务已中断，请刷新后查看');
            }
            if (pending.asynchronous && response) {
                const message = item.questions.map(q => q.question + '：' + answers[q.id].answers.join('、')).join('\n');
                if (!this.gateway.agentRunner.enqueueRunInput({ runId, sessionId, message, clientMessageId: itemId })) {
                    return fail('request_conflict', '本轮已停止接收消息，请在对话框中重新发送');
                }
            }
            pending.finish(response ? copy(response) : null, cancel ? 'cancelled' : 'answered');
            return this.storageErrors.has(sessionId)
                ? fail('storage_error', this.storageErrors.get(sessionId)) : { ok: true };
        });
    }

    stop({ sessionId, expectedRunId }) {
        return this.exclusive(sessionId, async () => {
            const run = this.active.get(sessionId);
            if (!run || !expectedRunId || run.id !== expectedRunId) return fail('run_conflict', '目标任务已经改变，未停止其他任务');
            if (!run.stopping) {
                this.record(sessionId, { type: 'run.patch', runId: run.id, patch: { status: 'stopping' } });
                run.stopping = true;
                run.controller.abort('user_interrupt');
                await this.gateway.interruptAgentRun({ runId: run.id, sessionId, source: 'task-interaction' });
                void this.gateway.computerTool?.runtime?.stopOwnedRun?.(run.id).catch(() => {});
            }
            return { ok: true, status: 'stopping', runId: run.id };
        });
    }
    confirmRecovery({ sessionId, expectedRunId, confirmedExited }) {
        return this.exclusive(sessionId, () => {
            if (this.storageErrors.has(sessionId)) return fail('storage_error', this.storageErrors.get(sessionId));
            const run = this.load(sessionId).runs.find(run => run.id === expectedRunId);
            if (confirmedExited !== true || run?.status !== 'unknown' || this.active.has(sessionId) || this.gateway.activeUnifiedTurns?.has(sessionId)) return fail('run_conflict', '无法确认此任务的恢复状态');
            this.record(sessionId, { type: 'run.patch', runId: run.id, patch: { status: 'stopped', recoveredByUser: true,
                error: '用户确认旧进程已退出。未处理消息没有重放。' } });
            return { ok: true };
        });
    }

    observe({ type, payload = {} }) {
        const run = [...this.active.values()].find(run => run.id === payload.runId);
        if (!run) return;
        const record = body => this.record(run.sessionId, { runId: run.id, ...body });
        if (type === 'self_evolution.change' && payload.change?.id) record({ type: 'item', item: {
            id: `self-change:${payload.change.id}`, kind: 'self_change', change: payload.change
        } });
        if (type === 'self_evolution.rollback_requested') record({ type: 'item', item: {
            id: `${run.id}:self-rollback`, kind: 'self_rollback', available: payload.available === true
        } });
        if (type === 'agent.run.started') {
            if (run.stopping) { void this.gateway.interruptAgentRun({ runId: run.id, sessionId: run.sessionId }); return; }
            record({ type: 'run.patch', patch: { status: 'running' } });
        }
        if (type === 'agent.llm_call.started') {
            const events = [{ type: 'run.patch', runId: run.id, patch: { activity: '等待模型响应', model: payload.model || '', provider: payload.provider || '' } }];
            const first = this.load(run.sessionId).byId.get(run.id).items.find(item => item.kind === 'user' && item.status === 'accepted');
            if (first) events.push({ type: 'item', runId: run.id, item: { id: first.id, status: 'included' } });
            this.recordBatch(run.sessionId, events);
        }
        if (type === 'agent.input.included') this.recordBatch(run.sessionId, (payload.clientMessageIds || []).map(id =>
            ({ type: 'item', runId: run.id, item: { id, status: 'included' } })));
        if (type === 'agent.progress.note') {
            this.flush(run);
            record({ type: 'item', item: { id: payload.streamId || randomUUID(), kind: 'progress', text: payload.note || payload.text || '', status: 'observed' } });
        }
        if (type === 'agent.plan.updated') record({ type: 'item', item: {
            id: `${run.id}:plan`, kind: 'plan', plan: payload.plan || [], explanation: payload.explanation || ''
        } });
        if (type === 'tool.call.started') record({ type: 'item', item: { id: payload.callId, kind: 'tool', tool: payload.tool, status: 'running', startedAt: Date.now() } });
        if (type === 'tool.call.finished') {
            const ref = this.resource(Buffer.from(JSON.stringify(payload, null, 2)), 'application/json');
            record({ type: 'item', item: { id: payload.callId, kind: 'tool', tool: payload.tool,
                status: payload.ok ? 'completed' : 'failed', durationMs: payload.durationMs, outputRef: ref,
                fullOutputId: payload.result?.details?.outputId || payload.result?.details?.outputStore?.outputId || payload.result?.outputId || '',
                error: payload.ok ? '' : payload.error?.message || payload.error || '工具执行失败' } });
            for (const content of payload.result?.content || []) {
                if (content.type !== 'image' || !content.data) continue;
                try {
                    const attachment = this.persistAttachment({ dataUrl: `data:${content.mimeType};base64,${content.data}` });
                    if (attachment.imageRef) record({ type: 'item', item: { id: randomUUID(), kind: 'image', imageRef: attachment.imageRef, name: payload.tool } });
                } catch (error) { record({ type: 'item', item: { id: randomUUID(), kind: 'progress', text: `图片未保存：${error.message}` } }); }
            }
        }
    }

    trackTool(context, execute) {
        const run = [...this.active.values()].find(run => run.id === context.runId);
        if (!run) return execute();
        if (run.stopping) throw new Error('任务正在停止，未启动后续工具调用');
        const pending = Promise.resolve().then(execute);
        run.tools.add(pending);
        pending.finally(() => run.tools.delete(pending)).catch(() => {});
        return pending;
    }

    delta(run, delta, metadata = {}) {
        if (run.stopping || !delta) return;
        const id = metadata.streamId || `${run.id}:buffered`;
        if (run.discardedStreams?.has(id)) return;
        try {
            if (run.streamId !== id) { this.flush(run); run.streamId = id; }
            run.pendingText = (run.pendingText || '') + String(delta);
            if (!run.timer) run.timer = setTimeout(() => {
                try { this.flush(run); } catch (error) { this.storageFailure(run.sessionId, error); }
            }, 100);
        } catch (error) { this.storageFailure(run.sessionId, error); }
    }
    flush(run) {
        clearTimeout(run.timer); run.timer = null;
        if (run.pendingText && run.streamId) {
            this.record(run.sessionId, { type: 'draft.delta', runId: run.id, streamId: run.streamId, delta: run.pendingText });
            run.pendingText = '';
        }
    }
    stream(run, event) {
        if (event.type === 'response.output_text.progress') {
            const id = event.streamId || run.streamId;
            if (!id || run.stopping || run.discardedStreams?.has(id)) return;
            try {
                this.flush(run);
                this.record(run.sessionId, { type: 'item', runId: run.id,
                    item: { id, kind: 'progress', text: event.text || '', status: 'observed' } });
            } catch (error) { this.storageFailure(run.sessionId, error); }
        }
        if (event.type === 'response.output_text.discarded') {
            const id = event.streamId || run.streamId;
            if (!id) return;
            (run.discardedStreams ||= new Set()).add(id);
            if (run.streamId === id) { clearTimeout(run.timer); run.timer = null; run.pendingText = ''; }
            try { this.record(run.sessionId, { type: 'item', runId: run.id, item: { id, kind: 'draft', text: '', status: 'discarded' } }); }
            catch (error) { this.storageFailure(run.sessionId, error); }
        }
    }

    resource(bytes, mime = 'text/plain') {
        const id = hash(bytes);
        const dir = path.join(this.root, 'resources'); fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, id);
        if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: 'wx' });
        return { id, mime, bytes: bytes.length };
    }
    readBeforeWrite(context, target) {
        if (![...this.active.values()].some(run => run.id === context.runId)) return null;
        try {
            const stat = fs.lstatSync(target);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) return { data: null, uncertain: true };
            return { data: fs.readFileSync(target), uncertain: false };
        } catch (error) { return { data: null, uncertain: error.code !== 'ENOENT' }; }
    }
    fileChange(context, { target, before, after, uncertain = false }) {
        const run = [...this.active.values()].find(run => run.id === context.runId);
        if (!run) return;
        try {
            const textRef = bytes => bytes !== null && bytes.length <= 2 * 1024 * 1024 && !bytes.includes(0) ? this.resource(bytes, 'text/plain') : null;
            const beforeRef = uncertain ? null : textRef(before), afterRef = textRef(after);
            const diff = !uncertain && (before === null || beforeRef) && (after === null || afterRef)
                ? lineDiff(before?.toString('utf8') ?? null, after?.toString('utf8') ?? null) : null;
            this.record(run.sessionId, { type: 'item', runId: run.id, item: {
                id: `file_${randomUUID()}`, kind: 'file', path: target, name: path.basename(target),
                action: uncertain ? 'observed' : before === null ? 'add' : after === null ? 'delete' : 'edit',
                beforeHash: before === null ? null : hash(before), afterHash: after === null ? null : hash(after),
                beforeRef, afterRef, diffRef: diff ? this.resource(Buffer.from(JSON.stringify(diff)), 'application/json') : null,
                added: diff?.added ?? null, removed: diff?.removed ?? null,
                beforeBytes: before?.length ?? null, afterBytes: after?.length ?? null, uncertain,
                note: '仅表示本次受控写入，不包含此前已有的修改；任意命令产生的文件不自动归属。'
            } });
            const mime = after?.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
                : after?.[0] === 255 && after?.[1] === 216 && after?.[2] === 255 ? 'image/jpeg'
                : after?.subarray(0, 4).toString() === 'RIFF' && after?.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
            if (mime && after.length <= 12 * 1024 * 1024) this.record(run.sessionId, { type: 'item', runId: run.id,
                item: { id: `image_${randomUUID()}`, kind: 'image', imageRef: this.resource(after, mime), name: path.basename(target) } });
        } catch (error) {
            // A recording failure must never turn an already completed write into an apparent rollback.
            this.emit('storage-error', { sessionId: run.sessionId, error: `文件已写入，但成果记录失败：${error.message}` });
        }
    }
    locateFile({ sessionId, runId, itemId }) {
        const item = this.load(sessionId).runs.find(run => run.id === runId)?.items.find(item => item.id === itemId && item.kind === 'file');
        if (!item) throw new Error('文件不属于此任务');
        // Resolve using the existing workspace permission policy; no arbitrary renderer path.
        const target = this.gateway.resolveToolPath(item.path, this.gateway.workspaceRoot, 'path', {});
        const stat = fs.lstatSync(target);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('文件已不存在或已变成链接');
        return { path: target, changedSince: stat.size > 2 * 1024 * 1024 || hash(fs.readFileSync(target)) !== item.afterHash };
    }
    persistAttachment(attachment) {
        const safe = { name: String(attachment.name || attachment.label || '附件'), path: String(attachment.path || '') };
        const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(attachment.dataUrl || '');
        if (match) {
            const bytes = Buffer.from(match[2], 'base64');
            if (bytes.length > 12 * 1024 * 1024) throw new Error('图片超过 12 MiB');
            const valid = match[1] === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
                : match[1] === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
                : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
            if (!valid) throw new Error('图片内容与声明格式不符');
            safe.imageRef = this.resource(bytes, match[1]);
        }
        return safe;
    }
    resourceInfo({ sessionId, runId, resourceId, format = 'preview' }) {
        if (!['preview', 'base64'].includes(format)) throw new Error('不支持的资源读取格式');
        if (!/^[a-f0-9]{64}$/.test(resourceId || '')) throw new Error('无效资源标识');
        const run = this.load(sessionId).byId.get(runId);
        const refs = run ? [...run.items.map(item => item.artifactRef), ...run.items.flatMap(item => [item.outputRef, item.beforeRef, item.afterRef, item.diffRef, item.imageRef, ...(item.attachments || []).map(a => a.imageRef)])].filter(Boolean) : [];
        const ref = refs.find(ref => ref.id === resourceId);
        if (!ref) throw new Error('资源不属于此任务');
        const resourcePath = path.join(this.root, 'resources', resourceId);
        const text = ref.mime.startsWith('text/') || ref.mime === 'application/json';
        const short = format === 'preview' && text && run.items.some(item => item.artifactRef?.id === resourceId);
        return { ref, resourcePath, format, text, limit: short ? 1024 * 1024 : 16 * 1024 * 1024 };
    }
    readResource(request) {
        const info = this.resourceInfo(request);
        const { resourcePath, ref } = info;
        const stat = fs.lstatSync(resourcePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('此资源过大或不可读取');
        const data = fs.readFileSync(resourcePath);
        if (hash(data) !== ref.id) throw new Error('资源校验失败');
        if (data.length > 16 * 1024 * 1024) throw new Error('此资源过大，不能内联预览');
        return this.formatResource(info, data.subarray(0, info.limit), data.length);
    }
    formatResource({ref, format, text, limit}, data, size) {
        if (format === 'base64') return { ...ref, base64: data.toString('base64') };
        if (/^image\/(png|jpeg|webp|gif)$/.test(ref.mime)) return { ...ref, dataUrl: `data:${ref.mime};base64,${data.toString('base64')}` };
        if (text) return { ...ref, text: data.toString('utf8'), truncated: size > limit };
        return { ...ref, previewUnavailable: true };
    }
    async readResourceForIPC(request) {
        await this.prepare(request.sessionId);
        const info = this.resourceInfo(request);
        const stat = await fs.promises.lstat(info.resourcePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('此资源过大或不可读取');
        // Verify all bytes, but retain only the requested preview.
        const data = Buffer.allocUnsafe(Math.min(stat.size, info.limit));
        const digest = createHash('sha256');
        let offset = 0;
        for await (const chunk of fs.createReadStream(info.resourcePath, {highWaterMark: 256 * 1024})) {
            if (offset + chunk.length > stat.size) throw new Error('资源校验失败');
            digest.update(chunk);
            if (offset < data.length) chunk.copy(data, offset);
            offset += chunk.length;
        }
        if (offset !== stat.size || digest.digest('hex') !== info.ref.id) throw new Error('资源校验失败');
        return this.formatResource(info, data, offset);
    }
    async readToolOutput({ sessionId, runId, itemId, offset = 0 }) {
        const item = this.load(sessionId).runs.find(run => run.id === runId)?.items.find(item => item.id === itemId && item.kind === 'tool');
        if (!item?.fullOutputId) throw new Error('此工具没有完整输出存档');
        const store = this.gateway.runtime.outputStore;
        const metadata = await store.loadMetadata(item.fullOutputId);
        if (!metadata || (metadata.callId !== item.id && metadata.runId !== runId)) throw new Error('输出存档与任务的归属不符');
        const result = await store.read({ outputId: item.fullOutputId, offset, limit: 16384 });
        if (!result.ok) throw new Error(result.error);
        return { text: result.text, offset: result.offset, nextOffset: result.nextOffset, hasMore: result.hasMore, totalBytes: result.totalBytes };
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        for (const job of this.replays.values()) {
            job.stream.destroy();
            job.state.release();
        }
        this.replays.clear();
        for (const pending of [...this.pendingUserInputs.values()]) pending.run.controller.abort('host_disposed');
        this.gateway.off('event', this.listener);
        for (const run of this.active.values()) clearTimeout(run.timer);
        for (const state of this.sessions.values()) {
            const pending = this.writes.get(state.sessionId);
            if (pending) void pending.then(() => state.release());
            else state.release();
        }
    }
}
// Chat pulls an authoritative delta using its own cursor. The pet handles
// lifecycle cues and speech, never raw tool records or provisional text.
function dispatchTaskEvent(chatWindow, petWindow, event) {
    const {type, sessionId, seq} = event;
    const notice = {type, sessionId, seq};
    if (type === 'storage-error') notice.error = event.error;
    if (chatWindow && !chatWindow.isDestroyed()) chatWindow.webContents.send('ailis:task-event', notice);
    if (!petWindow || petWindow.isDestroyed()) return;
    let payload = notice;
    if (type === 'run.add') {
        const {id, kind, status} = event.run;
        payload = {...notice, run:{id,kind,status}};
    } else if (type === 'run.patch' && event.patch.status) {
        payload = {...notice,runId:event.runId,patch:{status:event.patch.status}};
    } else if ((type === 'input' || type === 'item') && event.item?.text &&
        ['user','assistant'].includes(event.item.kind)) {
        payload = {...notice,runId:event.runId,item:event.item};
    } else if (type !== 'session.select' && type !== 'storage-error') return;
    petWindow.webContents.send('ailis:task-event',payload);
}
module.exports = { AILISTaskInteraction, dispatchTaskEvent };
