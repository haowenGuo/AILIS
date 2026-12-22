'use strict';

// The desktop and the offline reader call this same label-free function.
// Only the portable JS ranker is needed. No training corpus, Python or reader.
const { prepare, rankPrepared, checkProfile, K, POOL } = require('../scripts/memory-rsi/ranker.cjs');
const { rankMemoryEvents, memorySearchTokens } = require('./ailis-memory-lexical-retriever.cjs');

const RSI_STRATEGY = 'rsi_protected_set_v1';
// memory-rsi-20261213-campaign/gen-002/frozen.json. Training-only candidate,
// not the CUDA late-interaction model or an accuracy-certified winner.
const PROFILE = Object.freeze(checkProfile({
    coverage: 0, role: 0.4365, length: 0.0927, adjacency: 0.2729,
    session: 0.3396, recency: 0.0303, diversity: 0.2
}));

// Preserve the strongest native hit and every covered session and query
// token. This is a lexical leave-one-out guard, not a semantic fact judge.
function protectSet(events, query, native, proposed) {
    const selected = [...native];
    const wanted = new Set(memorySearchTokens(query));
    const cache = new Map();
    function keys(i) {
        if (!cache.has(i)) {
            const e = events[i];
            const terms = memorySearchTokens([e.userText, e.assistantText,
                ...(Array.isArray(e.tags) ? e.tags : [])].join(' '));
            cache.set(i, new Set(['session:' + e.sessionId, ...terms.filter(t => wanted.has(t))]));
        }
        return cache.get(i);
    }
    let blocked = 0;
    for (const candidate of proposed) {
        if (selected.includes(candidate)) continue;
        if (selected.length < K) {
            selected.push(candidate);
            continue;
        }
        const slot = selected.findLastIndex((id, pos) => pos > 0 && !proposed.includes(id) &&
            [...keys(id)].every(key => keys(candidate).has(key) ||
                selected.some(other => other !== id && keys(other).has(key))));
        if (slot >= 0) selected[slot] = candidate;
        else blocked++;
    }
    const priority = new Map(proposed.map((id, i) => [id, i]));
    if (native.length) priority.set(native[0], -1);
    selected.sort((a, b) => (priority.get(a) ?? K) - (priority.get(b) ?? K));
    return { selected, blocked };
}

function rankRsiMemoryEvents(events, query) {
    const start = performance.now();
    // Legacy ledgers can lack IDs. Never misattribute evidence in that case.
    if (!memorySearchTokens(query).length || events.some(e => !e.id) ||
            new Set(events.map(e => e.id)).size !== events.length) {
        const baseline = rankMemoryEvents(events, query, { limit: K });
        baseline.diagnostics.rsiFallback = 'no_terms_or_ambiguous_ids';
        return baseline;
    }
    const features = prepare(events, query);
    const proposed = rankPrepared(features, PROFILE);
    const { selected, blocked } = protectSet(events, query, features.native, proposed);
    return {
        ok: true, strategy: RSI_STRATEGY, query,
        events: selected.map(i => events[i]),
        diagnostics: {
            implementationVersion: RSI_STRATEGY, corpusEventCount: events.length,
            poolLimit: POOL, candidateCount: features.rows.length, protectedSwaps: blocked,
            expandedCount: features.rows.filter(row => !row.strength).length,
            changedSlots: selected.filter(i => !features.native.includes(i)).length,
            elapsedMs: performance.now() - start
        }
    };
}

module.exports = { RSI_STRATEGY, rankRsiMemoryEvents, protectSet };
