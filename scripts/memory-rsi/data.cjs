'use strict';
const { createHash } = require('node:crypto');
const { AILISMemoryRuntime } = require('../../electron/ailis-memory-store.cjs');
const { prepare } = require('./ranker.cjs');

const digest = input => createHash('sha256').update(input).digest('hex');
const suites = ['locomo', 'longmemeval'];
const requireField = (check, message) => { if (!check) throw Error('schema_failed: ' + message); };

function stamp(s) {
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+\([^)]+\))?\s+(\d{1,2}):(\d{2})$/.exec(s);
    requireField(m, 'invalid timestamp');
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

// Group whole dialogues, not individual questions. For LongMemEval, link questions
// sharing an evidence session or an abstention variant before assigning a split.
function partition(rows, suite, seed) {
    const parent = rows.map((_, i) => i);
    const root = i => parent[i] === i ? i : (parent[i] = root(parent[i]));
    const owners = new Map(), seen = new Set();
    rows.forEach((row, i) => {
        requireField(typeof row.question_id === 'string' && row.question_id && !seen.has(row.question_id), 'missing/duplicate question ID');
        seen.add(row.question_id);
        requireField(Array.isArray(row.answer_session_ids), 'missing evidence session IDs');
        if (suite === 'locomo') requireField(row.locomo?.sample_id && row.locomo.original_question, 'missing original LoCoMo question');
        const keys = suite === 'locomo' ? [row.locomo.sample_id]
            : ['q:' + row.question_id.replace(/_abs$/, ''), ...row.answer_session_ids.map(s => 's:' + s)];
        for (const key of keys) {
            if (owners.has(key)) parent[root(i)] = root(owners.get(key));
            else owners.set(key, i);
        }
    });
    const groups = new Map();
    rows.forEach((r, i) => {
        const k = root(i);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
    });
    const names = [...groups.values()].map(group => {
        const name = suite === 'locomo' ? group[0].locomo.sample_id : group.map(r => r.question_id).sort()[0];
        return { group, hash: digest(seed + ':' + suite + ':' + name) };
    }).sort((a,b) => a.hash.localeCompare(b.hash));
    requireField(names.length >= 5, 'too few independent groups');
    const split = new Map();
    names.forEach(({ group, hash }, i) => {
        const fold = i < Math.floor(names.length * 0.6) ? 'train' : i < Math.floor(names.length * 0.8) ? 'validation' : 'test';
        for (const row of group) split.set(row.question_id, { fold, group: hash });
    });
    return split;
}

function pair(messages) {
    const turns = [];
    for (const m of messages) {
        requireField(['user','assistant'].includes(m.role) && typeof m.content === 'string'
            && (m.has_answer == null || typeof m.has_answer === 'boolean'), 'invalid message');
        const text = m.content.trim();
        if (!text) continue;
        if (m.role === 'user' || !turns.length) turns.push({ userMessage: '', assistantMessage: '', relevant: false });
        const turn = turns.at(-1);
        if (m.role === 'user') turn.userMessage = text;
        else turn.assistantMessage = [turn.assistantMessage, text].filter(Boolean).join('\n\n');
        turn.relevant ||= m.has_answer === true;
    }
    return turns;
}

function toCase(row, suite, cache = new Map()) {
    const { haystack_session_ids: ids, haystack_sessions: sessions, haystack_dates: dates } = row;
    requireField(Array.isArray(ids) && ids.length && sessions?.length === ids.length && dates?.length === ids.length, 'misaligned history');
    const query = suite === 'locomo' ? row.locomo.original_question : row.question;
    requireField(typeof query === 'string' && query.trim(), 'empty question');
    const sorted = ids.map((id, i) => ({ id, i, time: stamp(dates[i]), turns: pair(sessions[i]) }))
        .sort((a,b) => a.time - b.time || a.i - b.i);
    const targets = [], history = [], sessionMap = new Map();
    for (const { id, time, turns } of sorted) {
        if (!sessionMap.has(id)) sessionMap.set(id, 's' + sessionMap.size);
        const sessionId = sessionMap.get(id);
        turns.forEach(({ userMessage, assistantMessage, relevant }, i) => {
            if (relevant) targets.push(history.length);
            history.push({ sessionId, userMessage, assistantMessage, time: time + i * 1000 });
        });
    }
    // Labels stay here. No answer, original session ID, category or annotation
    // is passed into AILIS or into feature computation.
    const targetsSession = [...new Set(row.answer_session_ids.map(id => sessionMap.get(id)).filter(Boolean))];
    const key = suite === 'locomo' ? digest(JSON.stringify(history)) : null;
    let events = key && cache.get(key);
    if (!events) {
        const memory = Object.create(AILISMemoryRuntime.prototype);
        memory.state = { events: [], stats: { turnCount: 0 } };
        history.forEach(({ time, ...turn }, i) => {
            const e = memory.buildTurnEvent(turn);
            requireField(e, 'empty turn');
            e.id = 't' + i;
            e.ts = new Date(time).toISOString();
            memory.addTurnToState(e);
        });
        events = memory.state.events;
        if (key) cache.set(key, events);
    }
    // Count evicted evidence as misses rather than removing difficult questions.
    const first = history.length - events.length;
    return { events, query, gold: targets.map(i => i - first), goldSessions: targetsSession };
}

function pack(rows, suite, seed, tick = () => {}) {
    const splits = partition(rows, suite, seed);
    const cache = new Map(), data = { train: [], validation: [], test: [] };
    const excluded = { adversarial: 0, abstention: 0, noTurnEvidence: 0 };
    for (const [i, row] of rows.entries()) {
        if (i % 50 === 0) tick(i, rows.length);
        if (suite === 'locomo' && Number(row.locomo.category) === 5) { excluded.adversarial++; continue; }
        if (suite === 'longmemeval' && row.question_id.endsWith('_abs')) { excluded.abstention++; continue; }
        const { events, query, gold, goldSessions } = toCase(row, suite, cache);
        if (!gold.length) { excluded.noTurnEvidence++; continue; }
        requireField(goldSessions.length > 0, 'missing positive session: ' + row.question_id);
        const { fold, group } = splits.get(row.question_id);
        const features = prepare(events, query);
        data[fold].push({ id: row.question_id, group, category: row.question_type, gold, goldSessions, features });
    }
    for (const part of Object.values(data)) requireField(part.length, 'empty split');
    return { data, excluded, total: rows.length };
}
module.exports = { digest, suites, partition, pair, toCase, pack };
