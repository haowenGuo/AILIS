import { setMarkdownContent } from './markdown-renderer.js';
import { createStaticHtmlPreview } from './html-preview.js';
import { classifyMarkdownHref } from '../shared/markdown.mjs';
import { InteractiveHtmlPreview } from './interactive-html-preview.js';
import { InlineVisualization } from './inline-visualization.js';
export { createStaticHtmlPreview } from './html-preview.js';

const node = (tag, className = '', text) => {
    const element = document.createElement(tag); element.className = className;
    if (text !== undefined) element.textContent = text; return element;
};
const button = (label, callback) => {
    const element = node('button', 'task-button', label); element.type = 'button'; element.addEventListener('click', callback); return element;
};
const rasterData = value => /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value || '');
export const resourceSize = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MiB` : `${Math.ceil(bytes / 1024)} KiB`;


export class TaskResourcePresenter {
    constructor({ api, session, showViewer, notice }) {
        Object.assign(this, { api, session, showViewer, notice }); this.cache = new Map(); this.downloads = new Map();
        this.visualizations = new Set(); this.visualizationState = new Map();
    }
    async read(run, ref, format = 'preview') {
        if (this.disposed || !ref?.id) throw new Error('资源不可用');
        const sessionId = this.session(); const key = `${sessionId}/${run.id}/${ref.id}/${format}`;
        let result = format === 'preview' && this.cache.get(key);
        if (!result) {
            result = this.api.resource({ sessionId, runId: run.id, resourceId: ref.id, format });
            if (format === 'preview') {
                this.cache.set(key, result);
                if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
                result.catch(() => this.cache.delete(key));
            }
        }
        const data = await result;
        if (this.disposed || this.session() !== sessionId) throw new Error('会话已切换，已取消读取');
        return data;
    }
    lookup(run, href) {
        const item = run.items.find(item => item.hrefs?.includes(href));
        if (!item?.artifactRef) throw new Error(item?.artifactError || '这个链接还没有可用的任务资源快照');
        return item;
    }
    markdownOptions(run, { interactive = true } = {}) {
        return {
            ...(interactive ? { runHtml: source => this.openInteractive(run, { source, name: 'HTML 页面' }),
                visualization: reference => this.inlineVisualization(run, reference) } : {}),
            previewWebsite: href => this.openWebsite(href),
            openResource: href => { try { void this.open(run, this.lookup(run, href)); } catch (error) { this.notice(error.message); } },
            readImage: async href => {
                const data = await this.read(run, this.lookup(run, href).artifactRef);
                if (!rasterData(data.dataUrl)) throw new Error('此文件不是支持的图片');
                return data.dataUrl;
            },
            previewImage: (src, label) => {
                const image = node('img'); image.src = src; image.alt = label; image.referrerPolicy = 'no-referrer';
                this.showViewer(label, image);
            }
        };
    }
    actions(run, item) {
        return [button('预览', () => this.open(run, item)), button('下载', () => this.download(run, item)),
            ...(item.artifactRef?.mime === 'text/html' ? [button('运行交互预览', () => this.openInteractive(run, item))] : [])];
    }
    async readHtml(run, item) {
        if (item.artifactRef?.mime !== 'text/html' || item.artifactRef.bytes > 1024 * 1024) throw new Error('交互 HTML 上限为 1 MiB');
        const data = await this.read(run, item.artifactRef, 'base64');
        if (data.mime !== 'text/html' || typeof data.base64 !== 'string' || data.base64.length > 1398104) throw new Error('HTML 快照无效或超过 1 MiB');
        const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
        if (bytes.length !== data.bytes || bytes.length > 1024 * 1024) throw new Error('HTML 快照字节数不符或超过限制');
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    }
    inlineVisualization(run, reference) {
        const item = run.items.find(item => item.visualizationHrefs?.includes(reference.path));
        const key = `${this.session()}/${run.id}/${item?.artifactRef?.id || reference.path}`;
        let state = this.visualizationState.get(key);
        if (!state) {
            state = {}; this.visualizationState.set(key, state);
            if (this.visualizationState.size > 100) this.visualizationState.delete(this.visualizationState.keys().next().value);
        }
        const view = new InlineVisualization({ reference, state, readSource: () => {
            if (!item?.artifactRef) throw new Error(item?.artifactError || '没有本任务的交互内容快照');
            return this.readHtml(run, item);
        } });
        this.visualizations.add(view); void view.start(); return view.element;
    }
    releaseVisualizations(root) {
        for (const view of this.visualizations) {
            if (root.contains(view.element)) { view.dispose(); this.visualizations.delete(view); }
        }
    }
    openInteractive(run, item) {
        if (this.disposed) return;
        const preview = new InteractiveHtmlPreview({ readSource: async () => {
            if (!item.artifactRef) return item.source;
            // Read complete, host-verified bytes; never execute a truncated text preview.
            if (item.artifactRef.mime !== 'text/html' || item.artifactRef.bytes > 1024 * 1024) throw new Error('交互 HTML 上限为 1 MiB，请下载完整文件');
            const data = await this.read(run, item.artifactRef, 'base64');
            if (data.mime !== 'text/html' || typeof data.base64 !== 'string' || data.base64.length > 1398104) throw new Error('HTML 快照无效或超过 1 MiB');
            const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
            if (bytes.length !== data.bytes) throw new Error('HTML 快照字节数不符');
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        },
            showSource: () => item.artifactRef ? this.open(run, item, { sourceView: true }) : this.showViewer('HTML 源码', node('pre', 'task-output', item.source)),
            download: () => item.artifactRef ? this.download(run, item) : this.downloadInline(item.source) });
        this.showViewer(`${item.name} · 交互预览`, preview.element);
        this.activePreview = preview; void preview.start();
    }
    downloadInline(source) {
        const url = URL.createObjectURL(new Blob([source], { type: 'application/octet-stream' }));
        const link = node('a'); link.href = url; link.download = 'ailis-preview.html'; document.body.append(link); link.click(); link.remove();
        this.downloads.set(url, setTimeout(() => { URL.revokeObjectURL(url); this.downloads.delete(url); }, 60000));
    }
    closePreview() { this.activePreview?.dispose(); this.activePreview = null; }
    openWebsite(href) {
        if (classifyMarkdownHref(href) !== 'remote') { this.notice('仅支持 HTTP/HTTPS 网页'); return; }
        const content = node('div', 'task-website-preview');
        const link = node('a', 'task-button', '在浏览器中打开');
        link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        const frame = node('iframe', 'task-html-preview'); frame.title = `网页预览：${new URL(href).hostname}`;
        // Deliberately no scripts, same-origin, forms, popups, downloads or host bridge.
        frame.setAttribute('sandbox', ''); frame.referrerPolicy = 'no-referrer';
        frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
        frame.src = href;
        content.append(node('p', 'task-receipt', href), link,
            node('p', 'task-receipt', '只读网页预览会联网，但禁用脚本、登录和表单。若页面空白、内容不完整或网站禁止嵌入，请在浏览器中打开。'), frame);
        this.showViewer('网页预览', content);
    }
    async open(run, item, { sourceView = false } = {}) {
        const content = node('div', 'task-artifact-preview');
        content.append(node('p', 'task-receipt', '正在读取成果快照…')); this.showViewer(item.name, content);
        try {
            const data = await this.read(run, item.artifactRef);
            if (!content.isConnected || !content.closest('dialog')?.open) return;
            const toolbar = node('div', 'task-artifact-toolbar');
            toolbar.append(node('span', 'task-receipt', `${item.artifactRef.mime} · ${resourceSize(data.bytes)} · 文件快照`), button('下载原文件', () => this.download(run, item)));
            if (item.artifactRef.mime === 'text/html') toolbar.append(button('运行交互预览', () => this.openInteractive(run, item)));
            const preview = node('div', 'task-artifact-body'); content.replaceChildren(toolbar, preview);
            const render = () => {
                preview.replaceChildren();
                if (rasterData(data.dataUrl)) { const image = node('img'); image.src = data.dataUrl; image.alt = item.name; preview.append(image); }
                else if (item.artifactRef.mime === 'text/html') {
                    preview.append(node('p', 'task-receipt', '静态预览：脚本、表单、跳转与外部资源已禁用。'), createStaticHtmlPreview(data.text || ''));
                } else if (item.artifactRef.mime === 'text/markdown') {
                    const markdown = node('div'); setMarkdownContent(markdown, data.text || '', this.markdownOptions(run)); preview.append(markdown);
                } else if (typeof data.text === 'string') preview.append(node('pre', 'task-output', data.text));
                else preview.append(node('p', '', '此格式暂不支持内嵌预览，请下载原文件查看。'));
                if (data.truncated) preview.prepend(node('p', 'task-receipt', '预览仅显示前 1 MiB；下载保留完整原文件。'));
            };
            const renderSource = () => {
                preview.replaceChildren(node('pre', 'task-output', data.text || ''));
                if (data.truncated) preview.prepend(node('p', 'task-receipt', '源码预览仅显示前 1 MiB；下载保留完整原文件。'));
            };
            if (['text/html', 'text/markdown'].includes(item.artifactRef.mime)) toolbar.prepend(button('预览', render), button('源码', renderSource));
            sourceView ? renderSource() : render();
        } catch (error) { content.replaceChildren(node('p', 'task-error', `预览失败：${error.message}`)); }
    }
    async download(run, item) {
        try {
            const data = await this.read(run, item.artifactRef, 'base64');
            if (typeof data.base64 !== 'string' || data.base64.length > 24 * 1024 * 1024) throw new Error('下载数据无效或超过限制');
            const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
            if (bytes.length !== data.bytes) throw new Error('下载字节数与记录不符');
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
            const link = node('a'); link.href = url; link.download = item.name; document.body.append(link); link.click(); link.remove();
            this.downloads.set(url, setTimeout(() => { URL.revokeObjectURL(url); this.downloads.delete(url); }, 60000));
        } catch (error) { if (!this.disposed) this.notice(`下载失败：${error.message}`); }
    }
    clear() {
        this.closePreview(); this.cache.clear();
        for (const view of this.visualizations) view.dispose();
        this.visualizations.clear(); this.visualizationState.clear();
    }
    dispose() {
        this.disposed = true; this.clear();
        for (const [url, timer] of this.downloads) { clearTimeout(timer); URL.revokeObjectURL(url); }
        this.downloads.clear();
    }
}
