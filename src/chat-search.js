import { t } from './i18n.js';

export function installChatSearch({ list, onNavigate, searchRows }) {
    const bar = document.getElementById('chat-search-bar');
    const input = document.getElementById('chat-search-input');
    const count = document.getElementById('chat-search-count');
    let matches = [];
    let active = -1;
    let timer;
    function paint() {
        if (globalThis.CSS?.highlights && globalThis.Highlight) {
            CSS.highlights.set('chat-find', new Highlight(...matches.map(item => item.range).filter(Boolean)));
            CSS.highlights.set('chat-find-current', new Highlight(...(matches[active]?.range ? [matches[active].range] : [])));
        }
        count.textContent = input.value.trim() ? matches.length ? `${active + 1} / ${matches.length}${matches.length === 1000 ? '+' : ''}` : t('没有找到') : '';
        document.getElementById('chat-search-prev').disabled = !matches.length;
        document.getElementById('chat-search-next').disabled = !matches.length;
    }
    let generation = 0;
    async function search(navigate = false) {
        const id = ++generation;
        const found = [];
        matches = [];
        const query = input.value.trim();
        if (query) {
            // Literal search; regex metacharacters in the query have no special meaning.
            const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
            let deadline = performance.now() + 4;
            for (const row of searchRows?.() || Array.from(list.children, element => ({ element }))) {
                if (!row.element && performance.now() >= deadline) {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    if (generation !== id) return;
                    deadline = performance.now() + 4;
                }
                if (row.checkpoint) continue;
                const { element } = row;
                if (!element) {
                    for (const _ of row.text.matchAll(pattern)) {
                        found.push(row);
                        if (found.length === 1000) break;
                    }
                    if (found.length === 1000) break;
                    continue;
                }
                const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
                    acceptNode: node => node.parentElement.closest('.message-tools') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
                });
                const nodes = []; let text = ''; let node;
                while ((node = walker.nextNode())) { nodes.push({ node, start: text.length }); text += node.textContent; }
                for (const match of text.matchAll(pattern)) {
                    const start = match.index, end = start + match[0].length;
                    const first = nodes.find(item => item.start + item.node.length > start);
                    const last = nodes.find(item => item.start + item.node.length >= end);
                    if (!first || !last) continue;
                    const range = document.createRange();
                    range.setStart(first.node, start - first.start); range.setEnd(last.node, end - last.start);
                    found.push({ range, element });
                    if (found.length === 1000) break;
                }
                if (found.length === 1000) break;
            }
        }
        matches = found;
        active = matches.length ? Math.max(0, Math.min(active, matches.length - 1)) : -1;
        paint();
        if (navigate) void go(0);
    }
    async function go(direction) {
        if (!matches.length) return;
        active = (active + direction + matches.length) % matches.length;
        if (matches[active].reveal) {
            matches[active].reveal();
            await search();
            if (!matches[active]?.range) return;
        }
        paint(); onNavigate();
        const bounds = matches[active].range.getBoundingClientRect();
        list.scrollTop += bounds.top - list.getBoundingClientRect().top - list.clientHeight / 2;
    }
    function open() { bar.hidden = false; search(); input.focus(); input.select(); }
    function close() {
        generation++;
        bar.hidden = true; clearTimeout(timer); matches = []; active = -1;
        CSS.highlights?.delete('chat-find'); CSS.highlights?.delete('chat-find-current');
        document.getElementById('message-input').focus();
    }
    document.getElementById('search-chat-btn').addEventListener('click', open);
    document.getElementById('chat-search-close').addEventListener('click', close);
    document.getElementById('chat-search-prev').addEventListener('click', () => go(-1));
    document.getElementById('chat-search-next').addEventListener('click', () => go(1));
    input.addEventListener('input', () => { clearTimeout(timer); active = 0; void search(true); });
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(event.shiftKey ? -1 : 1); }
    });
    document.addEventListener('keydown', event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); open(); }
        if (event.key === 'Escape' && !bar.hidden) { event.preventDefault(); close(); }
    });
    const observer = new MutationObserver(() => {
        if (!bar.hidden) { clearTimeout(timer); timer = setTimeout(search, 150); }
    });
    observer.observe(list, { childList: true, characterData: true, subtree: true });
    return () => { generation++; observer.disconnect(); clearTimeout(timer); };
}
