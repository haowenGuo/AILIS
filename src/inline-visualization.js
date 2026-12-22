// A conversation content block. This is not the HTML file-preview dialog.
// The fragment runs in an opaque iframe, with no Electron/Node/tool bridge.
const styles = `
:root { color-scheme:light dark; --background:light-dark(#fff,#24242a); --foreground:light-dark(#202124,#eee);
 --muted:color-mix(in srgb,var(--foreground) 10%,transparent); --muted-foreground:color-mix(in srgb,var(--foreground) 55%,transparent);
 --border:color-mix(in srgb,var(--foreground) 12%,transparent); --primary:var(--foreground); --primary-foreground:var(--background);
 --viz-series-1:light-dark(#2c65cc,#83b1fa); --viz-series-2:#db8941; --viz-series-3:#56a875;
 --viz-series-4:#cd7cab; --viz-series-5:#997bd0; --viz-series-6:#54aaa2; --font-size-base:16px; }
html,body { margin:0; padding:0; background:transparent; color:var(--foreground); font:var(--font-size-base)/1.6 system-ui,sans-serif; }
* { box-sizing:border-box; } [hidden] { display:none!important; }
body { overflow-wrap:anywhere; } #ailis-visualization-root { display:flow-root; }
h1,h2,h3 { font-weight:500; line-height:1.4; margin:0 0 .3em; } h1 { font-size:1.5em; } h2 { font-size:1.3em; } h3 { font-size:1.1em; }
p { margin:.6em 0; } button,input,select,textarea { font:inherit; color:inherit; } button { cursor:pointer; }
button:focus-visible,input:focus-visible,select:focus-visible { outline:2px solid var(--viz-series-1); outline-offset:3px; }
.text-muted { color:var(--muted-foreground); } .text-small { font-size:.85em; } .tabular-nums { font-variant-numeric:tabular-nums; }
.viz-row { display:flex; flex-wrap:wrap; align-items:center; gap:12px 20px; }
.viz-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr)); gap:20px 32px; }
.nav { display:flex; flex-wrap:wrap; gap:4px; margin:20px 0; } .nav-link { background:transparent; border:0; border-radius:10px; padding:6px 12px; color:var(--muted-foreground); }
.nav-pills .nav-link.active { background:var(--muted); color:var(--foreground); } .nav-link:disabled { opacity:.45; cursor:default; }
.progress { background:var(--muted); height:8px; overflow:hidden; border:0; } .progress-bar { background:var(--viz-series-1); height:100%; border:0; }
.btn { border:1px solid var(--border); background:transparent; border-radius:8px; padding:6px 12px; }
.form-control { max-width:100%; background:transparent; border:1px solid var(--border); border-radius:6px; padding:6px 8px; }
.table { border-collapse:collapse; width:100%; } .table th,.table td { text-align:left; border-bottom:1px solid var(--border); padding:8px; }
.table-responsive { overflow-x:auto; } .sr-only { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; }
svg,canvas,img { max-width:100%; } @media(pointer:coarse) { .nav-link,.btn { min-height:44px; } }
`;

// Executed before untrusted fragment scripts: capture the small, one-way bridge.
function bootstrap(nonce, theme, savedTabs) {
    const post = parent.postMessage.bind(parent);
    const report = data => post({ channel: 'ailis-visualization', nonce, ...data }, '*');
    for (const [name, value] of Object.entries(theme)) document.documentElement.style.setProperty(name, value);
    const root = document.getElementById('ailis-visualization-root');
    let queued = false;
    const measure = () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            report({ type: 'height', height: Math.ceil(root.getBoundingClientRect().height) });
        });
    };
    const select = tab => {
        const list = tab.closest('[role="tablist"]');
        const panelId = tab.getAttribute('aria-controls');
        for (const candidate of list.querySelectorAll('[role="tab"]')) {
            const active = candidate === tab;
            candidate.classList.toggle('active', active); candidate.setAttribute('aria-selected', String(active));
            const panel = document.getElementById(candidate.getAttribute('aria-controls'));
            if (panel) { panel.hidden = panel.id !== panelId; if (!panel.hidden) panel.setAttribute('aria-labelledby', tab.id); }
        }
        measure();
    };
    const state = () => {
        const tabs = [...root.querySelectorAll('[role="tab"][aria-selected="true"]')].map(tab => tab.id).filter(id => id.length <= 250).slice(0, 32);
        report({ type: 'tabs', tabs });
    };
    const disabled = tab => tab.matches(':disabled,[aria-disabled="true"]');
    document.addEventListener('click', event => {
        const tab = event.target.closest?.('.nav[role="tablist"] [role="tab"]');
        if (tab && !disabled(tab) && !event.defaultPrevented) { select(tab); state(); }
        // Local fragment links do not acquire navigation capability.
        if (event.target.closest?.('a[href]')) event.preventDefault();
    });
    document.addEventListener('keydown', event => {
        const tab = event.target.closest?.('.nav[role="tablist"] [role="tab"]');
        if (!tab || disabled(tab) || event.defaultPrevented) return;
        const tabs = [...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')].filter(tab => !disabled(tab));
        const current = tabs.indexOf(tab);
        const next = { ArrowRight: (current + 1) % tabs.length, ArrowDown: (current + 1) % tabs.length,
            ArrowLeft: (current + tabs.length - 1) % tabs.length, ArrowUp: (current + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault(); tabs[next].focus(); select(tabs[next]); state();
    });
    document.addEventListener('DOMContentLoaded', () => {
        for (const list of root.querySelectorAll('.nav[role="tablist"]')) {
            const tabs = [...list.querySelectorAll('[role="tab"]')].filter(tab => !disabled(tab));
            const selected = tabs.find(tab => savedTabs.includes(tab.id)) || tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0];
            if (selected) select(selected);
        }
        new ResizeObserver(measure).observe(root);
        new MutationObserver(measure).observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
        document.fonts.ready.then(measure); measure();
    }, { once: true });
}

const scriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c');
export class InlineVisualization {
    constructor({ reference, readSource, state }) {
        Object.assign(this, { reference, readSource, state });
        this.element = document.createElement('div'); this.element.className = 'markdown-visualization';
        this.element.textContent = '正在读取交互内容…';
    }
    async start() {
        try {
            const source = await this.readSource();
            if (this.disposed) return;
            if (!source || new TextEncoder().encode(source).length > 1024 * 1024) throw new Error('HTML 片段上限为 1 MiB');
            if (/<!doctype\s|<\s*(?:html|head|body)(?:\s|>)/i.test(source)) throw new Error('这里需要 HTML 片段，不是完整网页');
            const frame = this.frame = document.createElement('iframe');
            frame.className = 'markdown-visualization-frame'; frame.title = this.reference.title || '交互内容';
            frame.setAttribute('sandbox', 'allow-scripts'); frame.referrerPolicy = 'no-referrer';
            frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'");
            frame.style.height = `${this.state.height || 80}px`;
            const nonce = crypto.randomUUID();
            this.receive = event => {
                if (this.disposed || event.source !== frame.contentWindow || event.data?.nonce !== nonce || event.data?.channel !== 'ailis-visualization') return;
                const { type, height, tabs } = event.data;
                if (type === 'height' && Number.isFinite(height) && height >= 0 && height <= 20000) {
                    this.state.height = Math.max(1, height); frame.style.height = `${this.state.height}px`;
                } else if (type === 'tabs' && Array.isArray(tabs) && tabs.length <= 32 && tabs.every(id => typeof id === 'string' && id.length <= 250)) {
                    this.state.tabs = tabs;
                }
            };
            window.addEventListener('message', this.receive);
            const style = getComputedStyle(this.element.closest('.message-ai') || document.body);
            const theme = { '--foreground': style.color, '--font-size-base': style.fontSize };
            const colorScheme = style.colorScheme;
            const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
            frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${styles}${['dark', 'light'].includes(colorScheme) ? `:root{color-scheme:${colorScheme}}` : ''}</style></head><body><div id="ailis-visualization-root"><script>(${bootstrap.toString()})(${scriptJson(nonce)},${scriptJson(theme)},${scriptJson(this.state.tabs || [])})</script>${source}</div></body></html>`;
            this.element.replaceChildren(frame);
        } catch (error) {
            if (!this.disposed) { this.element.classList.add('markdown-visualization-error'); this.element.textContent = `交互内容不可用：${error.message}`; }
        }
    }
    dispose() { this.disposed = true; window.removeEventListener('message', this.receive); this.frame?.remove(); }
}
