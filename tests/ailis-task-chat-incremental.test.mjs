import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter, once } from 'node:events';
import { AILISTaskInteraction } from '../electron/ailis-task-interaction.cjs';

function setup(t) {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-chat-incremental-'));
    const gateway = new EventEmitter();
    gateway.interruptAgentRun = async () => ({ ok: true });
    const host = new AILISTaskInteraction({ rootDir, gateway, asyncJournal: true });
    const sessionId = 'chat';
    host.load(sessionId);
    t.after(async () => {
        await host.drainAll();
        host.dispose();
        fs.rmSync(rootDir, { recursive: true, force: true });
    });
    const send = () => host.submit({ sessionId, text: 'hello', clientMessageId: 'message-001' });
    const get = since => structuredClone(host.snapshotForIPC(sessionId, since, undefined, true));
    return { host, sessionId, gateway, send, get, rootDir };
}

test('desktop journal keeps receipts, effects and notifications behind sync; restart replays exactly', async t => {
    const { host, sessionId, gateway, send, get, rootDir } = setup(t);
    const events = [];
    let onTerminal;
    host.on('event', event => {
        events.push(event.seq);
        if (event.patch?.status === 'completed') onTerminal = get().activeRunId;
    });
    const barrier = Promise.withResolvers();
    const write = host.appendDurable.bind(host);
    host.appendDurable = async (...args) => { await barrier.promise; await write(...args); };
    const finish = Promise.withResolvers();
    let request;
    gateway.runAgent = input => { request = input; return finish.promise; };
    const sending = send();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(request, undefined);
    assert.equal(get().seq, 0);
    assert.equal(host.receipt({ sessionId, clientMessageId: 'message-001' }).ok, false);
    assert.deepEqual(events, []);
    barrier.resolve();
    const ack = await sending;
    assert.ok(ack.ok && request);
    const run = host.active.get(sessionId);
    for (const s of ['你', '好', '🌐']) {
        request.onTextDelta(s, { streamId: 'answer' });
        host.flush(run);
    }
    finish.resolve({ ok: true, status: 'completed', displayText: '你好🌐' });
    await run.promise;
    const restored = host.snapshot(sessionId);
    assert.equal(onTerminal, '');
    assert.equal(restored.runs[0].status, 'completed');
    assert.equal(restored.runs[0].items.find(i => i.kind === 'draft').text, '你好🌐');
    assert.deepEqual(events, Array.from({ length: restored.seq }, (_, i) => i + 1));
    host.dispose();
    const cold = new AILISTaskInteraction({ rootDir, gateway, asyncJournal: true });
    try { assert.deepEqual(cold.snapshot(sessionId), restored); } finally { cold.dispose(); }
});

test('failed write blocks queued batches without acknowledgement or task execution', async t => {
    const { host, sessionId, gateway, send, get } = setup(t);
    const writes = [], events = [];
    gateway.runAgent = () => assert.fail('must not execute');
    host.appendDurable = async (_, line) => { writes.push(line); throw Error('ENOSPC'); };
    host.on('event', e => events.push(e.seq));
    const fault = once(host, 'storage-error');
    await assert.rejects(send(), /ENOSPC/);
    await fault;
    assert.equal(writes.length, 1);
    assert.deepEqual(events, []);
    assert.equal(get().seq, 0);
    assert.equal((await send()).status, 'storage_error');
    assert.throws(() => host.record(sessionId, { type: 'item' }), /ENOSPC/);
});

test('only acknowledged draft suffix crosses IPC and invisible tool output preserves the row version', async t => {
    const { host, sessionId, get } = setup(t);
    const runId = 'run';
    const delta = text => ({ type: 'draft.delta', runId, streamId: 'answer', delta: text });
    host.recordBatch(sessionId, [
        { type: 'run.add', run: { id: runId, status: 'running', items: [] } },
        delta('a'.repeat(12000))
    ]);
    await host.drain(sessionId);
    const first = get();
    host.recordBatch(sessionId, [delta('😀'), delta('你好')]);
    await host.drain(sessionId);
    const update = get(first.seq);
    assert.equal(update.draftPatch.offset, 12000);
    assert.equal(update.draftPatch.text, '😀你好');
    assert.ok(JSON.stringify(update).length < 250);
    assert.equal(host.snapshot(sessionId, first.seq).runs[0].items[0].text, 'a'.repeat(12000) + '😀你好');
    host.record(sessionId, { type: 'item', runId, item: { id: 't', kind: 'tool', status: 'completed' } });
    await host.drain(sessionId);
    assert.deepEqual(get().revisions, first.revisions);
    const tool = get(update.seq);
    assert.equal(tool.toolPatch.item.id, 't');
    assert.equal(tool.toolPatch.item.status, 'completed');
    assert.ok(JSON.stringify(tool).length < 300);
    assert.equal(get(update.seq - 1).runs[0].items[1].id, 't');
    host.recordBatch(sessionId, Array.from({ length: 130 }, () => delta('b')));
    await host.drain(sessionId);
    assert.ok(get(update.seq + 1).runs[0].items[0].text.endsWith('b'.repeat(130)));
    assert.ok(!get(update.seq).draftPatch);
    const before = get();
    host.record(sessionId, { type: 'item', runId, item: { id: 'next', kind: 'tool', status: 'running', startedAt: 10 } });
    await host.drain(sessionId);
    const started = get(before.seq);
    assert.notDeepEqual(started.revisions, before.revisions);
    host.record(sessionId, { type: 'item', runId, item: { id: 'next', kind: 'tool', status: 'completed' } });
    await host.drain(sessionId);
    const finished = get(started.seq);
    assert.notDeepEqual(finished.revisions, started.revisions);
    assert.equal(finished.toolPatch.item.startedAt, 10);
    assert.equal(finished.toolPatch.item.status, 'completed');
    assert.deepEqual(get(before.seq).runs, get().runs);
});
