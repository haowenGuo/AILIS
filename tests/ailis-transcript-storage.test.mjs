import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { AILISRuntime } from '../electron/ailis-runtime.cjs';
import { AILISGateway } from '../electron/ailis-gateway.cjs';
import { AILISRawMemoryLedger } from '../electron/ailis-raw-memory-ledger.cjs';
import { readRows, readRef, digest } from '../electron/ailis-transcript-codec.cjs';

async function fixture(t) {
    const auditDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ailis-log-test-'));
    t.after(() => fs.rm(auditDir, { recursive: true, force: true }));
    const rootDir = path.join(auditDir, 'raw-memory');
    const ledger = new AILISRawMemoryLedger({ rootDir, workspaceRoot: auditDir });
    const runtime = new AILISRuntime({
        auditDir, workspaceRoot: auditDir, projectRoot: auditDir, rawMemoryLedger: ledger,
        builtinMcpServers: false, disableBuiltinAilisResearchMcp: true
    });
    return { runtime, ledger, rootDir };
}

test('mixed codecs: tail reconstructs v2 from v1 and v1 from v2 without text changes', async t => {
    const { runtime } = await fixture(t);
    const { transcriptPath } = await runtime.startRun({ runId: 'mixed', sessionId: 'test' });
    const expected = [];
    for (const n of [2000, 49000, 3000]) {
        expected.push(await runtime.appendItem('mixed', {
            type: 'agent.context_snapshot', payload: { items: [{ a: 'same' }, { b: '好'.repeat(n) }] }
        }));
    }
    const rows = (await fs.readFile(transcriptPath, 'utf8')).trim().split('\n').map(JSON.parse).filter(r => r.codec);
    assert.deepEqual(rows.map(r => r.codec.format), ['ailis.snapshot.v1', 'ailis.snapshot.v2', 'ailis.snapshot.v1']);
    assert.deepEqual(rows.map(r => r.codec.depth), [0, 1, 2]);
    assert.deepEqual(await readRows(transcriptPath, 2), expected.slice(-2));
});

test('audit references only matching saved state; preserves legacy inline records and malformed tails', async t => {
    const { runtime, rootDir } = await fixture(t);
    const auditDir = path.dirname(rootDir);
    const auditLogPath = path.join(auditDir, 'audit.jsonl');
    const gw = Object.assign(Object.create(AILISGateway.prototype), { runtime, auditDir, auditLogPath });
    const state = { history: '中文'.repeat(3000) };
    const context = { initialContextManagerCheckpoint: state };
    const ids = [];
    for (const runId of ['match', 'mismatch', 'absent']) {
        await runtime.startRun({ runId, sessionId: 'chat' });
        if (runId !== 'absent') ids.push((await runtime.appendItem(runId, {
            type: 'agent.context_snapshot', payload: { turnContext: { requestContext: context } }
        })).id);
        await gw.appendAudit({ type: 'agent.run', runId, context: runId === 'mismatch'
            ? { initialContextManagerCheckpoint: { history: 'different' } } : context });
    }
    const [matched, mismatch, absent] = await gw.readAuditEntries();
    assert.equal(matched.context.initialContextManagerCheckpointRef.itemId, ids[0]);
    assert.equal(matched.context.initialContextManagerCheckpoint, undefined);
    await runtime.appendItem('match', { type: 'agent.progress', payload: { text: 'later' } });
    const tail = await runtime.readTranscript('match', 1);
    assert.notEqual(tail.items[0].id, ids[0]);
    const saved = matched.context.initialContextManagerCheckpointRef;
    const item = readRef(tail.transcriptPath, saved.range);
    assert.equal(item.id, saved.itemId);
    const restored = item.payload.turnContext.requestContext.initialContextManagerCheckpoint;
    assert.deepEqual(restored, state);
    assert.equal(digest(JSON.stringify(restored)), saved.sha256);
    assert.throws(() => readRef(tail.transcriptPath, { ...saved.range, at: saved.range.at + 1 }));
    assert.equal(mismatch.context.initialContextManagerCheckpoint.history, 'different');
    assert.deepEqual(absent.context, context);
    assert.equal(runtime.auditCheckpoints.size, 0);
    await fs.appendFile(auditLogPath, '\r\n{"n":"中文"}\r\nbroken');
    assert.deepEqual(await gw.readAuditEntries(2), [{ n: '中文' }, { raw: 'broken' }]);
});

test('snapshot chains, restart, byte offsets and random access preserve redacted JSON', async t => {
    const { runtime, rootDir, ledger } = await fixture(t);
    const runId = 'snapshot';
    const { transcriptPath } = await runtime.startRun({ runId, sessionId: 'chat 中文' });
    const history = [{ text: 'a' }, { text: '好🦉'.repeat(1200) }, { text: '},{' }];
    const expected = [];
    for (let i = 0; i < 21; i++) {
        const input = [...history, { content: '新增' + i }];
        const event = await runtime.appendItem(runId, {
            type: 'agent.context_snapshot',
            payload: { input, prompt: { input }, apiKey: 'not-a-key', i }
        });
        assert.equal(event.payload.apiKey, '__REDACTED__');
        expected.push(event);
        await runtime.appendItem(runId, { type: 'agent.progress', payload: { i } });
    }
    const text = await fs.readFile(transcriptPath, 'utf8');
    const rows = text.trim().split('\n').map(JSON.parse).filter(row => row.codec);
    assert.equal(rows.length, expected.length);
    assert.deepEqual(rows.map(row => row.codec.depth), expected.map((_, i) => i % 16));
    assert.ok(Buffer.byteLength(text) < Buffer.byteLength(JSON.stringify(expected)) / 4);
    assert.deepEqual((await runtime.readTranscript(runId, 100)).items.filter(x => x.type === 'agent.context_snapshot'), expected);
    assert.deepEqual((await runtime.readTranscript(runId, 2)).items[0], expected.at(-1));
    assert.deepEqual((await runtime.readTranscript(runId, 12)).items[0], expected[15]);
    const fresh = new AILISRawMemoryLedger({ rootDir });
    const query = { runId, limit: 2 };
    assert.deepEqual(fresh.replay(query).entries[0].payload, expected.at(-1));
    assert.deepEqual(await fresh.replayPage(query), fresh.replay(query));
    assert.deepEqual((await fresh.replayPage({ runId, limit: 100 })).entries
        .map(e => e.payload).filter(e => e.type === 'agent.context_snapshot'), expected);
    const journal = await fs.readFile(ledger.listEntryFiles()[0], 'utf8');
    assert.ok(!journal.includes('not-a-key') && !journal.includes('新增'));
    assert.ok(journal.includes('transcriptRefV1'));
    const broken = text.replace(rows[16].payload, 'x'.repeat(rows[16].payload.length));
    await fs.writeFile(transcriptPath, broken);
    await assert.rejects(fresh.replayPage(query), /reference mismatch/);
    assert.equal((await runtime.readTranscript(runId)).ok, false);
    assert.equal((await fresh.replayPage({ ...query, includePayload: false })).entries.length, 2);
});

test('normal completion pairs in memory, resumed jobs scan beyond the old tail', async t => {
    const { runtime } = await fixture(t);
    const runId = 'pairs';
    const { transcriptPath } = await runtime.startRun({ runId });
    await Promise.all([
        runtime.appendItem(runId, { type: 'tool.call', payload: { callId: 'done', tool: 'exec' } }),
        runtime.appendItem(runId, { type: 'tool.result', payload: { callId: 'done' } }),
        runtime.appendItem(runId, { type: 'tool.call', payload: { toolCallId: 'pending', tool: 'exec' } })
    ]);
    const read = runtime.readTranscript;
    runtime.readTranscript = () => assert.fail('must not rescan a fresh transcript');
    assert.equal((await runtime.completeRun(runId)).repair.repaired, 1);
    runtime.readTranscript = read;
    const [last, summary] = await readRows(transcriptPath, 2);
    assert.deepEqual(summary.payload.repairedToolResults, ['pending']);
    assert.equal(last.payload.callId, 'pending');
    assert.equal(last.payload.tool, 'exec');
    assert.equal(last.status, 'repaired_missing_result');
    await fs.appendFile(transcriptPath, '{"type":"tool.call","id":"old","payload":{}}\r\n' +
        '{"type":"other","payload":{}}\n'.repeat(2001) + 'invalid line\n');
    assert.equal((await readRows(transcriptPath, 1))[0].type, 'transcript.unparseable');
    assert.deepEqual(await readRows(transcriptPath, 500, { types: ['tool.call'] }), []);
    await runtime.startRun({ runId });
    assert.equal((await runtime.completeRun(runId)).repair.repaired, 1);
    assert.equal((await readRows(transcriptPath, 2))[0].payload.callId, 'old');
    assert.deepEqual((await readRows(transcriptPath, 1))[0].payload.repairedToolResults, ['old']);
});

test('large legacy journal: payload-free projection, same-time cursor and UTF-8 across blocks', async t => {
    const { ledger } = await fixture(t);
    const iso = '2026-01-02T10:00:00.000Z';
    ledger.appendEntry({ id: 'big', iso, type: 'chat.llm_turn', payload: { text: '你'.repeat(3000000) } });
    ledger.appendEntry({ id: 'next', iso, type: 'chat.llm_turn', payload: { text: 'hello' } });
    assert.throws(() => ledger.replay(), /requires_paging/);
    const page = await ledger.replayPage({ since: iso, afterId: 'big' });
    assert.equal(page.count, 1);
    assert.equal(page.entries[0].payload.text, 'hello');
    assert.equal((await ledger.replayPage({ limit: 1, tail: false })).entries[0].payload.text.length, 3000000);
    const meta = await ledger.replayPage({ includePayload: false });
    assert.equal(meta.count, 2);
    assert.ok(meta.entries.every(x => !('payload' in x)));
});

test('byte tail spans multi-block UTF-8 records, CRLF, empty lines and no final LF', async t => {
    const { runtime } = await fixture(t);
    const { transcriptPath } = await runtime.startRun({ runId: 'range' });
    const rows = [1, 2, 3].map(n => ({ type: 'test', payload: { text: '你'.repeat(100000), n } }));
    await fs.writeFile(transcriptPath, ['bad', ...rows.map(row => JSON.stringify(row))].join('\r\n\r\n'));
    assert.deepEqual(await readRows(transcriptPath, 2), rows.slice(-2));
    await fs.appendFile(transcriptPath, '\r\n\r\n');
    assert.deepEqual(await readRows(transcriptPath, 3), rows);
    await assert.rejects(readRows(transcriptPath + '.missing'), { code: 'ENOENT' });
});

test('old full journal items and new references coexist; missing and unsafe references fail closed', async t => {
    const { runtime, ledger } = await fixture(t);
    const runId = 'mixed';
    const legacy = { runId, id: 'first', type: 'tool.result', sessionId: 'main', seq: 1, payload: { ok: true } };
    ledger.recordRuntimeItem(legacy);
    const { transcriptPath } = await runtime.startRun({ runId });
    const fresh = await runtime.appendItem(runId, { type: 'tool.result', payload: { text: 'hello' } });
    const query = { runId, limit: 20 };
    const entries = (await ledger.replayPage(query)).entries;
    assert.deepEqual(entries[0].payload, legacy);
    assert.deepEqual(entries.at(-1).payload, fresh);
    assert.deepEqual(ledger.replay(query).entries, entries);
    const stub = ledger.normalizeEntry(ledger.buildRuntimeItemEntry(fresh, {
        at: 0, bytes: 120, folder: '..', file: 'other.jsonl'
    }));
    assert.throws(() => ledger.restoreRuntimeEntry(stub, {}), /Invalid transcript reference/);
    await fs.rename(transcriptPath, transcriptPath + '.offline');
    await assert.rejects(ledger.replayPage(query), { code: 'ENOENT' });
    assert.equal((await ledger.replayPage({ ...query, includePayload: false })).count, entries.length);
    assert.deepEqual((await ledger.replayPage({ ...query, tail: false, limit: 1 })).entries[0].payload, legacy);
});
