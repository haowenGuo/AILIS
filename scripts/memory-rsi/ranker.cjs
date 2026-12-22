'use strict';

// No dataset, question ID, category, labels, reader or filesystem in the ranker.
// The first eight of the native pool are also the exact production baseline.
const { rankMemoryEvents, memorySearchTokens, selectWithSoftSessionDiversity,
    SESSION_REPEAT_PENALTY } = require('../../electron/ailis-memory-lexical-retriever.cjs');

const K = 8;
const POOL = 48;
const BASE = Object.freeze({ coverage: 0, role: 0, length: 0, adjacency: 0,
    session: 0, recency: 0, diversity: SESSION_REPEAT_PENALTY });
const bounds = Object.freeze({
    coverage: [0, 1.5], role: [-0.7, 0.7], length: [-0.6, 0.6],
    adjacency: [0, 1], session: [0, 1], recency: [-0.2, 0.2], diversity: [0, 0.8]
});

function checkProfile(profile) {
    if (!profile || Object.keys(profile).length !== Object.keys(BASE).length) throw Error('Invalid ranking profile');
    for (const [key, [lo, hi]] of Object.entries(bounds)) {
        if (!Object.hasOwn(profile, key) || !Number.isFinite(profile[key]) || profile[key] < lo || profile[key] > hi)
            throw Error('Invalid parameter: ' + key);
    }
    return profile;
}

function prepare(events, query) {
    const pool = rankMemoryEvents(events, query, { limit: POOL }).events;
    const indexes = new Map(events.map((e, index) => [e.id, index]));
    if (indexes.size !== events.length || events.some(e => !e.id)) throw Error('Unique event IDs required');
    const native = pool.slice(0, K).map(e => indexes.get(e.id));
    const querySet = new Set(memorySearchTokens(query));
    const denom = Math.max(1, querySet.size);
    const rows = new Map();
    const sessions = new Map();
    function row(index) {
        if (!rows.has(index)) rows.set(index, { index, event: { sessionId: events[index].sessionId },
            strength: 0, coverage: 0, role: 0, length: 0, adjacency: 0, session: 0,
            recency: index / Math.max(1, events.length - 1) });
        return rows.get(index);
    }
    const peak = Math.max(1e-9, ...pool.map(e => e.retrieval.score));
    for (const e of pool) {
        const index = indexes.get(e.id);
        const hit = row(index);
        const user = memorySearchTokens(e.userText), assistant = memorySearchTokens(e.assistantText);
        const matches = words => new Set(words.filter(t => querySet.has(t)));
        const u = matches(user), a = matches(assistant);
        hit.strength = e.retrieval.score / peak;
        hit.coverage = new Set([...u, ...a]).size / denom;
        hit.role = (u.size - a.size) / denom;
        hit.length = Math.tanh(Math.log((user.length + assistant.length + 1) / 32));
        const session = sessions.get(e.sessionId) || { sum: 0, count: 0 };
        session.sum += hit.strength;
        session.count++;
        sessions.set(e.sessionId, session);
        // Adjacent context may resolve a reference even with no lexical overlap.
        for (const j of [index - 1, index + 1]) {
            if (events[j] && events[j].sessionId === e.sessionId) {
                const near = row(j);
                near.adjacency = Math.max(near.adjacency, hit.strength);
            }
        }
    }
    for (const hit of rows.values()) {
        const group = sessions.get(hit.event.sessionId);
        hit.session = (group.sum - hit.strength) / Math.max(1, group.count - 1);
    }
    return { native, rows: [...rows.values()] };
}

// Keep at least one result from every session found by the baseline. When the
// new Top-K drops a session, replace the last redundant slot, not an arbitrary
// turn. The constraint uses retrieved sessions only; it never sees labels.
function preserveSessions(features, scored, selected) {
    const required = new Set(features.native.map(i => features.rows.find(r => r.index === i).event.sessionId));
    const counts = new Map();
    for (const { event } of selected) counts.set(event.sessionId, (counts.get(event.sessionId) || 0) + 1);
    for (const session of required) {
        if (counts.has(session)) continue;
        const best = scored.filter(r => r.event.sessionId === session)
            .sort((a,b) => b.score - a.score || b.index - a.index)[0];
        const slot = selected.findLastIndex(({event:e}) => !required.has(e.sessionId) || counts.get(e.sessionId) > 1);
        if (!best || slot < 0) throw Error('verifier_failed: session coverage invariant');
        const removed = selected[slot].event.sessionId;
        counts.set(removed, counts.get(removed) - 1);
        counts.set(session, 1);
        selected[slot] = best;
    }
    return selected;
}

function rankPrepared(features, p) {
    if (Object.keys(BASE).every(k => p[k] === BASE[k])) return features.native;
    const scored = [];
    for (const r of features.rows) {
        const score = r.strength * (1 + p.coverage * r.coverage + p.role * r.role
            + p.length * r.length + p.session * r.session + p.recency * r.recency)
            + p.adjacency * r.adjacency;
        if (score > 0 || r.strength > 0) scored.push({ index: r.index, event: r.event, score: Math.max(1e-12, score) });
    }
    const selected = selectWithSoftSessionDiversity(scored, K, p.diversity);
    return preserveSessions(features, scored, selected).map(row => row.index);
}

// Opt-in experiment adapter. A profile is data, never executable code.
function rankWithProfile(events, query, profile) {
    checkProfile(profile);
    return rankPrepared(prepare(events, query), profile).map(i => events[i]);
}
module.exports = { BASE, bounds, K, POOL, checkProfile, prepare, rankPrepared, rankWithProfile };
