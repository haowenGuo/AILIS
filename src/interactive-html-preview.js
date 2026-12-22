import { createInteractiveHtmlPreview } from './html-preview.js';
const node = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls || ''; if (text !== undefined) e.textContent = text; return e; };
const button = (text, fn) => { const e = node('button', 'task-button', text); e.type = 'button'; e.addEventListener('click', fn); return e; };

export class InteractiveHtmlPreview {
    constructor({ readSource, showSource, download }) {
        this.readSource = readSource; this.generation = 0;
        this.element = node('section', 'task-interactive-preview'); const toolbar = node('div', 'task-artifact-toolbar');
        this.runButton = button('运行', () => this.start()); this.stopButton = button('停止', () => this.stop());
        this.resetButton = button('重置', () => { this.stop(); void this.start(); });
        toolbar.append(this.runButton, this.stopButton, this.resetButton, button('源码', showSource), button('下载 HTML', download));
        this.state = node('p', 'task-receipt', '未运行'); this.state.setAttribute('role', 'status');
        this.stage = node('div', 'task-interactive-stage', '点击运行后执行 HTML 页面');
        this.element.append(toolbar, node('p', 'task-receipt', '离线交互预览 · 页面无文件、联网或 AILIS 工具权限。外部库需内嵌；关闭或重置会丢弃页面状态。'), this.state, this.stage);
        this.unload = () => this.stop(); window.addEventListener('pagehide', this.unload);
        this.visibility = () => { if (document.hidden) this.stop(); }; document.addEventListener('visibilitychange', this.visibility);
        this.updateButtons();
    }
    updateButtons() {
        this.runButton.disabled = this.disposed || this.loading || Boolean(this.frame);
        this.stopButton.disabled = !this.frame && !this.loading; this.resetButton.disabled = this.disposed || this.loading;
    }
    async start() {
        if (this.disposed || this.loading || this.frame || !this.element.isConnected) return;
        const generation = ++this.generation; this.loading = true; this.state.textContent = '正在读取 HTML…'; this.updateButtons();
        try {
            const source = await this.readSource();
            if (this.disposed || generation !== this.generation || !this.element.isConnected) return;
            this.frame = createInteractiveHtmlPreview(source);
            this.frame.addEventListener('load', () => { if (this.frame && generation === this.generation) this.state.textContent = '运行中 · 本地页面交互，不调用模型'; }, { once: true });
            this.stage.replaceChildren(this.frame); this.state.textContent = '正在加载页面…';
        } catch (error) { if (!this.disposed && generation === this.generation) this.state.textContent = `无法运行：${error.message}`; }
        finally { if (generation === this.generation) { this.loading = false; this.updateButtons(); } }
    }
    stop() {
        ++this.generation; this.loading = false; this.frame?.remove(); this.frame = null;
        this.stage.textContent = '已停止，点击运行可重新开始'; this.state.textContent = '已停止'; this.updateButtons();
    }
    dispose() {
        if (this.disposed) return; this.disposed = true; this.stop();
        window.removeEventListener('pagehide', this.unload); document.removeEventListener('visibilitychange', this.visibility);
    }
}
