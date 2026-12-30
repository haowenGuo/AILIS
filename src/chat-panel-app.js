import { confirmButter } from './butter-dialog.js';
import { CONFIG } from './config.js';
import { createDesktopSpeechRecognitionService } from './desktop-speech-recognition.js';
import {
    MAX_VISION_ATTACHMENTS,
    getDefaultMessageForAttachments,
    normalizeChatAttachments,
    splitChatAttachments
} from './chat-attachments.js';
import { imageFileToAttachment, isImageFile } from './chat-image-input.js';
import { setMarkdownContent, setPlainTextContent } from './markdown-renderer.js';
import {
    getAsrLatencyPreset,
    isFastAsrMode,
    isVadRecognitionMode,
    normalizeAsrRecognitionMode
} from './realtime-voice/asr-latency-presets.js';
import { applyI18n, setUiLanguage, t } from './i18n.js';
import { installChatSearch } from './chat-search.js';
import { installChatCloudModel } from './chat-cloud-model.js';
import { installChatAppearance } from './chat-appearance.js';
import { installChatCompanion } from './r12-chat-companion.js';
import { TaskInteractionView } from './task-interaction-view.js';

function getMessageClassName(role) {
    if (role === 'user') {
        return 'message-item message-user';
    }
    if (role === 'assistant') {
        return 'message-item message-ai';
    }
    if (role === 'loading') {
        return 'message-loading';
    }
    return 'message-item message-system';
}

window.addEventListener('DOMContentLoaded', () => {
    setUiLanguage(window.ailisDesktop?.preferences?.uiLanguage || 'zh-CN');
    const messageListEl = document.getElementById('message-list');
    const inputEl = document.getElementById('message-input');
    const sendBtnEl = document.getElementById('send-btn');
    const chatShellEl = document.getElementById('chat-shell');
    const copyChatBtnEl = document.getElementById('copy-chat-btn');
    const clearChatBtnEl = document.getElementById('clear-chat-btn');
    const fileBtnEl = document.getElementById('file-btn');
    const filePreviewEl = document.getElementById('file-preview');
    const voiceBtnEl = document.getElementById('voice-btn');
    const liveButton = document.getElementById('ailis-live-btn');
    if (liveButton && window.ailisDesktop?.toggleLive) {
        const renderLive = ({open, sharing}) => {
            liveButton.setAttribute('aria-pressed', String(open));
            liveButton.dataset.sharing = String(sharing);
            liveButton.title = open ? '关闭 AILIS Live' : '开启 AILIS Live';
        };
        window.ailisDesktop.onLiveState(renderLive);
        void window.ailisDesktop.liveState().then(renderLive);
        liveButton.hidden = false;
        liveButton.onclick = async () => {
            liveButton.disabled = true;
            try { renderLive(await window.ailisDesktop.toggleLive()); }
            catch { showSystemNotice({level:'error', message:'AILIS Live 启动失败，请重试。'}); }
            finally { liveButton.disabled = false; }
        };
    }
    const visionBtnEl = document.getElementById('vision-btn');
    const visionMenuEl = document.getElementById('vision-menu');
    const visionPreviewEl = document.getElementById('vision-preview');
    const permissionEl = document.getElementById('chat-computer-control');
    const closeBtnEl = document.getElementById('close-btn');
    const maximizeBtnEl = document.getElementById('maximize-btn');
    const minimizeBtnEl = document.getElementById('minimize-btn');
    const settingsBtnEl = document.getElementById('settings-btn');
    const statusEl = document.getElementById('chat-status');
    const emptyStateEl = document.getElementById('chat-empty-state');
    const latestBtnEl = document.getElementById('scroll-to-latest');
    const moreActionsEl = document.getElementById('chat-more-actions');
    const composerHintEl = document.getElementById('composer-hint');
    let taskView = null;
    let taskSending = false;
    let taskStorageError = '';
    let taskSendError = '';
    const taskApi = window.ailisDesktop?.tasks;
    const companion = installChatCompanion({
        root: document.getElementById('companion-scene'),
        toggle: document.getElementById('chat-companion-motion'), translate: t
    });
    companion.state.setSession(localStorage.getItem('session_id') || '');
    let lastCompanionCue = '';
    const taskStop = document.createElement('button');
    taskStop.id = 'task-stop-button'; taskStop.className = 'task-button'; taskStop.type = 'button';
    taskStop.textContent = '■'; taskStop.title = '停止当前任务'; taskStop.setAttribute('aria-label', '停止当前任务'); taskStop.hidden = true;
    sendBtnEl.before(taskStop);
    if (taskApi) {
        const submitActions = document.createElement('div'); submitActions.className = 'task-composer-submit';
        sendBtnEl.before(submitActions); submitActions.append(taskStop, sendBtnEl);
    }
    taskStop.addEventListener('click', async () => {
        if (!taskView) return;
        taskStop.disabled = true;
        try { await taskView.stop(); } catch (error) { showSystemNotice({ level: 'error', message: error.message }); }
        updateComposerState();
    });
    if (taskApi?.sessionList) {
        const historyButton = document.createElement('button'); historyButton.type = 'button'; historyButton.textContent = '历史会话';
        historyButton.id = 'task-history-button'; historyButton.className = 'icon-btn'; clearChatBtnEl.after(historyButton);
        historyButton.addEventListener('click', () => taskView?.showHistory());
    }

    let isBusy = false;
    let interruptPending = false;
    let isRecording = false;
    let isTranscribing = false;
    let isCapturingVision = false;
    let pendingVisionAttachments = [];
    let pendingFileAttachments = [];
    let attachmentImports = 0;
    let attachmentQueue = Promise.resolve();
    let computerControlEnabled = window.ailisDesktop?.preferences?.computerControlEnabled;
    let permissionSaving = false;
    let fileDragDepth = 0;
    let currentMessages = [];
    let taskHasMessages = false, taskCanCopy = false;
    const messageElements = new Map();
    let followLatest = true;
    let scrollFrame = 0;
    let hasSnapshot = false;
    const disposeChatSearch = installChatSearch({ list: messageListEl, searchRows: () => taskView?.searchRows(), onNavigate: () => {
        followLatest = false;
        window.cancelAnimationFrame(scrollFrame);
        latestBtnEl.hidden = false;
    } });
    let speechStatusText = '';
    let systemNoticeText = '';
    let systemNoticeTimer = 0;
    let currentRecognitionMode = window.ailisDesktop?.preferences?.recognitionMode || 'auto-vad';
    let currentPreferredMicDeviceId = window.ailisDesktop?.preferences?.preferredMicDeviceId || '';
    let recorderController = null;
    let activeAsrPreset = null;
    let recordingTimeoutId = 0;
    let levelPollingId = 0;
    let continuousRestartId = 0;
    let continuousPausedUntil = 0;
    let voiceStarting = false;
    let voiceGeneration = 0;
    let avatarSpeaking = false;
    let activeContinuousRecording = false;
    const speechRecognition = createDesktopSpeechRecognitionService();
    applyI18n(document, { skipSelectors: ['#message-list', '#file-preview'] });
    installChatAppearance({ translate: t });
    const cloudModel = installChatCloudModel({
        input: inputEl,
        onChange: updateComposerState,
        notify: showSystemNotice
    });
    if (taskApi) {
        document.body.classList.add('task-interaction-enabled');
    }

    function scrollToBottom({ force = false } = {}) {
        if (force) followLatest = true;
        if (!followLatest) {
            latestBtnEl.hidden = false;
            return;
        }
        window.cancelAnimationFrame(scrollFrame);
        scrollFrame = window.requestAnimationFrame(() => {
            scrollFrame = 0;
            messageListEl.scrollTop = messageListEl.scrollHeight;
            latestBtnEl.hidden = true;
        });
    }

    // Chromium can grow the textarea without a write/read/write layout flush.
    const nativeSizing = window.CSS?.supports?.('field-sizing', 'content');
    if (nativeSizing) {
        inputEl.style.fieldSizing = 'content';
        inputEl.style.maxHeight = 'clamp(44px, 25vh, 160px)';
        inputEl.style.overflowY = 'auto';
    }
    function resizeInput() {
        if (nativeSizing) return;
        const maxHeight = Math.max(44, Math.min(160, window.innerHeight * 0.25));
        inputEl.style.height = 'auto';
        const height = inputEl.scrollHeight;
        inputEl.style.height = `${Math.max(44, Math.min(height, maxHeight))}px`;
        inputEl.style.overflowY = height > maxHeight ? 'auto' : 'hidden';
    }

    function getStatusText() {
        if (cloudModel.pending) return t('正在确认服务器模型权限…');
        if (isCapturingVision) {
            return t('AILIS 正在看截图...');
        }
        if (isRecording) {
            return speechStatusText || t('正在听你说话...');
        }
        if (isTranscribing) {
            return speechStatusText || t('正在本地识别语音...');
        }
        if (systemNoticeText) {
            return taskApi && systemNoticeText === taskStorageError ? '' : systemNoticeText;
        }
        if (speechStatusText) {
            return speechStatusText;
        }
        if (interruptPending) {
            return t('正在中断当前对话...');
        }
        if (isBusy) {
            const active = taskView?.snapshot?.runs.find(run => run.id === taskView.snapshot.activeRunId);
            if (active?.items.some(item => item.kind === 'request_user_input' && item.status === 'pending')) {
                return t('等待你的回答');
            }
            return t('AILIS 正在思考或说话...');
        }
        if (getRecognitionMode() === 'continuous') {
            return t('自动 ASR 已开启，等待你说话...');
        }
        if (getRecognitionMode() === 'fast-vad') {
            return t('快速 ASR 已就绪');
        }
        return t('已连接桌宠');
    }

    function setIconButtonLabel(button, label) {
        if (!button || (button.title === label && button.getAttribute('aria-label') === label)) {
            return;
        }
        button.setAttribute('aria-label', label);
        button.title = label;
        const screenReaderLabel = button.querySelector('.sr-only');
        if (screenReaderLabel) {
            screenReaderLabel.textContent = label;
        }
    }

    function updateComposerState() {
        cloudModel.setBusy(isBusy || taskSending || isTranscribing || isCapturingVision);
        companion.state.setActivity(isRecording ? 'listening' : (isBusy || isTranscribing || isCapturingVision) ? 'thinking' : 'idle');
        const hasDraft = Boolean(inputEl.value.trim() || pendingVisionAttachments.length || pendingFileAttachments.length);
        sendBtnEl.dataset.mode = !taskApi && isBusy ? 'interrupt' : 'send';
        setIconButtonLabel(sendBtnEl, taskApi ? t('发送') : isBusy ? (interruptPending ? t('正在中断') : t('中断对话')) : t('发送'));
        sendBtnEl.disabled = isRecording ||
            isTranscribing ||
            isCapturingVision ||
            interruptPending || Boolean(taskStorageError) ||
            taskSending || attachmentImports > 0 || permissionSaving || cloudModel.pending || (taskApi ? !hasDraft : (!isBusy && !hasDraft));
        taskStop.hidden = !taskApi || !isBusy;
        taskStop.disabled = interruptPending || Boolean(taskStorageError);
        const status = getStatusText();
        if (statusEl.textContent !== status) statusEl.textContent = status;
        if (statusEl.title !== status) statusEl.title = status;
        emptyStateEl.hidden = (taskApi ? taskHasMessages : currentMessages.length > 0) || isBusy;
        const hint = isBusy ? t('生成中，可随时停止') : t('Enter 发送 · Shift+Enter 换行');
        if (composerHintEl.textContent !== hint) composerHintEl.textContent = hint;

        if (voiceBtnEl) {
            voiceBtnEl.hidden = !speechRecognition.supportsRecognition;
            voiceBtnEl.disabled = !speechRecognition.supportsRecognition ||
                isTranscribing ||
                isCapturingVision ||
                (!isRecording && isBusy);
            voiceBtnEl.dataset.recording = isRecording ? 'true' : 'false';
            if (getRecognitionMode() === 'continuous') {
                voiceBtnEl.dataset.state = 'pause';
                setIconButtonLabel(voiceBtnEl, t('暂停自动听'));
            } else if (isRecording) {
                const isVadMode = isVadRecognitionMode(getRecognitionMode());
                voiceBtnEl.dataset.state = isVadMode ? 'cancel' : 'stop';
                setIconButtonLabel(voiceBtnEl, isVadMode ? t('取消语音输入') : t('停止录音'));
            } else {
                voiceBtnEl.dataset.state = 'mic';
                setIconButtonLabel(voiceBtnEl, isVadRecognitionMode(getRecognitionMode()) ? t('自动听') : t('语音输入'));
            }
        }

        if (visionBtnEl) {
            visionBtnEl.disabled = isBusy || isRecording || isTranscribing || isCapturingVision || taskSending || attachmentImports > 0 ||
                typeof window.ailisDesktop?.vision?.capture !== 'function';
        }

        if (fileBtnEl) {
            fileBtnEl.disabled = isBusy || isRecording || isTranscribing || isCapturingVision || taskSending || attachmentImports > 0 ||
                typeof window.ailisDesktop?.files?.choose !== 'function';
        }

        if (clearChatBtnEl) {
            clearChatBtnEl.disabled = isBusy || isRecording || isTranscribing || isCapturingVision || attachmentImports > 0;
            if (taskApi) {
                clearChatBtnEl.disabled ||= taskSending || Boolean(taskStorageError);
            }
        }

        if (copyChatBtnEl) {
            copyChatBtnEl.disabled = taskApi ? !taskCanCopy : !currentMessages.some(message => !message.pending);
        }
    }

    function renderPermission() {
        permissionEl.checked = computerControlEnabled === true;
        permissionEl.disabled = permissionSaving || typeof computerControlEnabled !== 'boolean' ||
            typeof window.ailisDesktop?.savePreferences !== 'function';
        document.getElementById('composer-permission-label').textContent = permissionSaving
            ? t('保存中…') : typeof computerControlEnabled !== 'boolean'
                ? t('权限未知') : computerControlEnabled ? t('完全访问') : t('默认权限');
    }

    renderPermission();
    if (typeof computerControlEnabled !== 'boolean' && window.ailisDesktop?.getPreferences) {
        void window.ailisDesktop.getPreferences().then(preferences => {
            computerControlEnabled = preferences.computerControlEnabled;
            renderPermission();
        }).catch(() => showSystemNotice({ level: 'error', message: t('无法读取权限设置') }));
    }
    permissionEl.addEventListener('change', async () => {
        const enabled = permissionEl.checked;
        permissionSaving = true;
        renderPermission();
        updateComposerState();
        try {
            const saved = await window.ailisDesktop.savePreferences({ computerControlEnabled: enabled });
            if (typeof saved?.computerControlEnabled !== 'boolean') throw new Error(t('未收到权限保存确认'));
            computerControlEnabled = saved.computerControlEnabled;
        } catch (error) {
            showSystemNotice({ level: 'error', message: t('权限设置保存失败：{reason}', { reason: error.message }) });
        } finally {
            permissionSaving = false;
            renderPermission();
            updateComposerState();
        }
    });

    function showSystemNotice(notice = {}) {
        const message = String(notice.message || '').trim();
        if (!message) {
            return;
        }
        window.clearTimeout(systemNoticeTimer);
        systemNoticeText = message;
        statusEl.dataset.noticeLevel = notice.level || 'info';
        updateComposerState();
        systemNoticeTimer = window.setTimeout(() => {
            systemNoticeText = '';
            delete statusEl.dataset.noticeLevel;
            updateComposerState();
        }, Math.max(2500, Number(notice.durationMs) || 8000));
    }

    function normalizeVisionAttachment(attachment) {
        if (!attachment?.dataUrl) {
            return null;
        }
        const mimeType = String(attachment.mimeType || 'image/png');
        if (!mimeType.startsWith('image/')) {
            return null;
        }
        return {
            type: 'vision',
            id: String(attachment.id || ''),
            source: String(attachment.source || ''),
            label: String(attachment.label || t('截图')),
            dataUrl: String(attachment.dataUrl || ''),
            thumbnailDataUrl: String(attachment.thumbnailDataUrl || attachment.dataUrl || ''),
            mimeType,
            width: Number(attachment.width) || 0,
            height: Number(attachment.height) || 0,
            createdAt: String(attachment.createdAt || '')
        };
    }


    function getVisionTargetLabel(target) {
        if (target === 'paste') return t('粘贴图片');
        if (target === 'drop') return t('拖入图片');
        if (target === 'region') {
            return t('矩形截图');
        }
        if (target === 'screen') {
            return t('全屏截图');
        }
        if (target === 'pet-window') {
            return t('桌宠截图');
        }
        if (target === 'control-window') {
            return t('控制面板截图');
        }
        return t('对话窗截图');
    }

    function formatVisionMeta(attachment) {
        const sizeText = attachment.width && attachment.height
            ? `${attachment.width} × ${attachment.height}`
            : t('已捕获');
        return `${getVisionTargetLabel(attachment.source)} · ${sizeText}`;
    }

    function renderVisionPreview() {
        visionPreviewEl.replaceChildren();
        visionPreviewEl.hidden = pendingVisionAttachments.length === 0;
        pendingVisionAttachments.forEach(attachment => {
            const card = document.createElement('figure');
            card.className = 'vision-preview-card';
            card.title = `${attachment.label} · ${formatVisionMeta(attachment)}`;
            const image = document.createElement('img');
            image.src = attachment.thumbnailDataUrl || attachment.dataUrl;
            image.alt = attachment.label;
            image.draggable = false;
            const caption = document.createElement('figcaption');
            caption.textContent = attachment.label;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.textContent = '×';
            remove.title = remove.ariaLabel = `${t('移除')} ${attachment.label}`;
            remove.addEventListener('click', () => {
                pendingVisionAttachments = pendingVisionAttachments.filter(item => item !== attachment);
                renderVisionPreview(); updateComposerState();
            });
            card.append(image, caption, remove);
            visionPreviewEl.append(card);
        });
    }

    function addVisionAttachment(attachment) {
        if (pendingVisionAttachments.some(item => item.dataUrl === attachment.dataUrl)) return;
        if (pendingVisionAttachments.length >= MAX_VISION_ATTACHMENTS) {
            throw new Error(t('每条消息最多添加 {count} 张图片', { count: MAX_VISION_ATTACHMENTS }));
        }
        pendingVisionAttachments.push(attachment);
        renderVisionPreview();
        updateComposerState();
    }

    function formatFileMeta(attachment) {
        const chunks = [
            attachment.kind === 'directory' ? t('文件夹') : (attachment.sizeText || t('文件')),
            attachment.extension || attachment.mimeType || '',
            attachment.path || ''
        ].filter(Boolean);
        return chunks.join(' · ');
    }

    function renderFilePreview() {
        if (!filePreviewEl) {
            return;
        }
        filePreviewEl.innerHTML = '';
        filePreviewEl.hidden = pendingFileAttachments.length === 0;
        pendingFileAttachments.forEach((attachment) => {
            const card = document.createElement('div');
            card.className = 'file-preview-card';

            const textWrap = document.createElement('div');
            textWrap.style.minWidth = '0';

            const title = document.createElement('div');
            title.className = 'file-preview-title';
            title.textContent = attachment.name || attachment.label || t('文件');
            textWrap.appendChild(title);

            const meta = document.createElement('div');
            meta.className = 'file-preview-meta';
            meta.title = attachment.path || '';
            meta.textContent = formatFileMeta(attachment);
            textWrap.appendChild(meta);

            const removeButton = document.createElement('button');
            removeButton.className = 'file-preview-remove';
            removeButton.type = 'button';
            removeButton.textContent = '×';
            removeButton.setAttribute('aria-label', `${t('移除')} ${attachment.name || t('文件')}`);
            removeButton.addEventListener('click', () => {
                pendingFileAttachments = pendingFileAttachments.filter((item) => item.path !== attachment.path);
                renderFilePreview();
                updateComposerState();
            });

            card.appendChild(textWrap);
            card.appendChild(removeButton);
            filePreviewEl.appendChild(card);
        });
    }

    function mergePendingFileAttachments(files = []) {
        const normalizedFiles = splitChatAttachments(files).files;
        if (!normalizedFiles.length) {
            return 0;
        }
        const byPath = new Map(pendingFileAttachments.map((attachment) => [attachment.path, attachment]));
        normalizedFiles.forEach((attachment) => {
            byPath.set(attachment.path, attachment);
        });
        pendingFileAttachments = [...byPath.values()].slice(0, 12);
        renderFilePreview();
        updateComposerState();
        return normalizedFiles.length;
    }

    async function addLocalFilePaths(paths = [], { source = 'drop' } = {}) {
        const cleanPaths = [...new Set((Array.isArray(paths) ? paths : [])
            .map((filePath) => String(filePath || '').trim())
            .filter(Boolean))];
        if (!cleanPaths.length || typeof window.ailisDesktop?.files?.describe !== 'function') {
            return 0;
        }
        try {
            const result = await window.ailisDesktop.files.describe({ paths: cleanPaths, source });
            const addedCount = mergePendingFileAttachments(result?.files || []);
            if (result?.skipped?.length) {
                setTransientStatus(t('有 {count} 个文件无法添加', { count: result.skipped.length }));
            } else if (addedCount > 0) {
                setTransientStatus(t('已添加 {count} 个文件', { count: addedCount }));
            }
            return addedCount;
        } catch (error) {
            console.error('添加文件失败：', error);
            setTransientStatus(t('添加文件失败：{reason}', { reason: error.message || t('无法读取文件路径') }));
            return 0;
        }
    }

    async function chooseLocalFiles() {
        if (typeof window.ailisDesktop?.files?.choose !== 'function') {
            return;
        }
        try {
            const result = await window.ailisDesktop.files.choose({});
            if (result?.canceled) {
                return;
            }
            mergePendingFileAttachments(result?.files || []);
            if (result?.files?.length) {
                setTransientStatus(t('已添加 {count} 个文件', { count: result.files.length }));
            }
        } catch (error) {
            console.error('选择文件失败：', error);
            setTransientStatus(t('选择文件失败：{reason}', { reason: error.message || t('系统文件选择器不可用') }));
        }
    }

    function hasDraggedFiles(event) {
        return Array.from(event?.dataTransfer?.types || []).includes('Files');
    }

    function getPathForDraggedFile(file) {
        if (!file) {
            return '';
        }
        try {
            const electronPath = window.ailisDesktop?.files?.getPathForFile?.(file);
            if (electronPath) {
                return electronPath;
            }
        } catch {
            // Fall through to legacy Electron file.path.
        }
        return file.path || '';
    }

    function addInputFiles(fileList, source) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        if (taskSending) {
            showSystemNotice({ message: t('消息正在发送，请稍后添加图片') });
            return;
        }
        attachmentImports++;
        updateComposerState();
        // Serialize imports so consecutive paste/drop events preserve selection order
        // and cannot race the per-message image limit or send a half-loaded draft.
        attachmentQueue = attachmentQueue.then(async () => {
            const paths = [];
            const errors = [];
            for (const file of files) {
                try {
                    if (isImageFile(file)) addVisionAttachment(await imageFileToAttachment(file, source));
                    else {
                        const path = getPathForDraggedFile(file);
                        if (!path) throw new Error(t('无法读取文件路径，请使用添加文件按钮'));
                        paths.push(path);
                    }
                } catch (error) { errors.push(`${file.name || t('图片')}：${error.message}`); }
            }
            if (paths.length) await addLocalFilePaths(paths, { source });
            if (errors.length) showSystemNotice({ level: 'error', message: errors.join('；') });
        }).catch(error => showSystemNotice({ level: 'error', message: error.message })).finally(() => {
            attachmentImports--;
            updateComposerState();
        });
    }

    function closeVisionMenu() {
        if (visionMenuEl) {
            visionMenuEl.hidden = true;
        }
    }

    function toggleVisionMenu() {
        if (!visionMenuEl || visionBtnEl?.disabled) {
            return;
        }
        visionMenuEl.hidden = !visionMenuEl.hidden;
    }

    function inferVisionTargetFromText(text) {
        const source = String(text || '').trim();
        if (!source) {
            return '';
        }

        const wantsVision = /(看一下|看看|帮我看|帮我瞧|识别|截图|屏幕|页面|窗口|报错)/.test(source) ||
            (/(这个|这里)/.test(source) && /(看|识别|屏幕|页面|窗口|截图|报错)/.test(source));
        if (!wantsVision) {
            return '';
        }
        if (/对话窗|聊天窗|这个窗口|窗口/.test(source)) {
            return 'chat-window';
        }
        if (/桌宠|人物/.test(source)) {
            return 'pet-window';
        }
        if (/控制面板|设置/.test(source)) {
            return 'control-window';
        }
        return 'screen';
    }

    async function captureVision(target = 'chat-window', { transientStatus = true } = {}) {
        if (isCapturingVision || typeof window.ailisDesktop?.vision?.capture !== 'function') {
            return null;
        }

        closeVisionMenu();
        isCapturingVision = true;
        updateComposerState();

        try {
            const payload = await window.ailisDesktop.vision.capture({ target });
            if (!payload?.ok || !payload.snapshot) {
                throw new Error(payload?.error || t('截图失败'));
            }

            const attachment = normalizeVisionAttachment(payload.snapshot);
            if (!attachment) {
                throw new Error(t('截图数据为空'));
            }

            addVisionAttachment(attachment);
            if (transientStatus) {
                setTransientStatus(t('截图已经准备好了，可以直接问我'));
            }
            return attachment;
        } catch (error) {
            console.error('视觉截图失败：', error);
            setTransientStatus(t('截图失败：{reason}', { reason: error.message || t('无法读取屏幕') }));
            return null;
        } finally {
            isCapturingVision = false;
            updateComposerState();
            syncContinuousAsr();
        }
    }

    function appendMessageAttachments(element, attachments = []) {
        const normalizedAttachments = normalizeChatAttachments(attachments);
        if (!normalizedAttachments.length) {
            return;
        }

        const wrapper = document.createElement('div');
        wrapper.className = 'message-attachments';

        const splitAttachments = splitChatAttachments(normalizedAttachments);

        splitAttachments.vision.forEach((attachment) => {
            const card = document.createElement('div');
            card.className = 'message-attachment-card';

            const image = document.createElement('img');
            image.alt = attachment.label || t('截图');
            image.src = attachment.thumbnailDataUrl || attachment.dataUrl;
            card.appendChild(image);

            const meta = document.createElement('div');
            meta.className = 'message-attachment-meta';
            meta.textContent = formatVisionMeta(attachment);
            card.appendChild(meta);

            wrapper.appendChild(card);
        });

        splitAttachments.files.forEach((attachment) => {
            const card = document.createElement('div');
            card.className = 'message-attachment-card';

            const title = document.createElement('div');
            title.className = 'message-attachment-meta';
            title.style.marginTop = '0';
            title.style.fontWeight = '600';
            title.textContent = attachment.name || attachment.label || t('文件');
            card.appendChild(title);

            const meta = document.createElement('div');
            meta.className = 'message-attachment-meta';
            meta.title = attachment.path || '';
            meta.textContent = formatFileMeta(attachment);
            card.appendChild(meta);

            wrapper.appendChild(card);
        });

        element.appendChild(wrapper);
    }

    function upsertMessage(message) {
        if (!message?.id) {
            return;
        }
        const index = currentMessages.findIndex((entry) => entry.id === message.id);
        const previous = currentMessages[index];
        if (index < 0) currentMessages.push(message);
        else currentMessages[index] = message;

        let element = messageElements.get(message.id);
        if (!element) {
            element = document.createElement('div');
            element.dataset.messageId = message.id;
            messageElements.set(message.id, element);
            messageListEl.appendChild(element);
        }

        const contentFormat = message.contentFormat || message.content_format || message.format || 'markdown';
        const attachments = message.attachments || [];
        const previousAttachments = previous?.attachments || [];
        const sameAttachments = attachments.length === previousAttachments.length && attachments.every((item, i) => {
            const oldItem = previousAttachments[i];
            return item === oldItem || (item && oldItem && Object.keys(item).length === Object.keys(oldItem).length &&
                Object.keys(item).every(key => item[key] === oldItem[key]));
        });
        // A focus-triggered snapshot must not replace unchanged text/selection.
        if (!previous || previous.content !== message.content || previous.role !== message.role ||
            element.dataset.contentFormat !== contentFormat || !sameAttachments) {
            element.className = getMessageClassName(message.role);
            element.dataset.messageRole = message.role || 'system';
            if (contentFormat === 'text') {
                setPlainTextContent(element, message.content || '');
            } else {
                setMarkdownContent(element, message.content || '');
            }
            appendMessageAttachments(element, attachments);
            if (['user', 'assistant'].includes(message.role)) {
                const actions = document.createElement('div'); actions.className = 'message-tools';
                const copy = document.createElement('button'); copy.type = 'button';
                copy.title = t('复制消息'); copy.setAttribute('aria-label', t('复制消息'));
                copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="10" height="10" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
                copy.addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(currentMessages.find(item => item.id === message.id)?.content || '');
                        showSystemNotice({ message: t('消息已复制') });
                    } catch (error) { showSystemNotice({ level: 'error', message: error.message }); }
                });
                actions.append(copy); element.append(actions);
            }
        }
        emptyStateEl.hidden = true;
        scrollToBottom();
    }

    function removeMessage(messageId) {
        const element = messageElements.get(messageId);
        if (!element) {
            return;
        }
        currentMessages = currentMessages.filter((message) => message.id !== messageId);
        messageElements.delete(messageId);
        element.remove();
        scrollToBottom();
        updateComposerState();
    }

    function renderSnapshot(messages = []) {
        const validMessages = messages.filter(message => message?.id);
        const nextIds = new Set(validMessages.map(message => message.id));
        for (const [id, element] of messageElements) {
            if (nextIds.has(id)) continue;
            element.remove();
            messageElements.delete(id);
        }
        validMessages.forEach((message, index) => {
            upsertMessage(message);
            const element = messageElements.get(message.id);
            if (messageListEl.children[index] !== element) {
                messageListEl.insertBefore(element, messageListEl.children[index] || null);
            }
        });
        currentMessages = validMessages;
        scrollToBottom({ force: !hasSnapshot || validMessages.length === 0 });
        hasSnapshot = true;
        updateComposerState();
    }

    function formatMessageForCopy(message) {
        if (message.pending) {
            return '';
        }
        const roleLabel = message.role === 'user'
            ? 'User'
            : message.role === 'assistant'
                ? 'AILIS'
                : message.role === 'system'
                    ? 'System'
                    : message.role || 'Message';
        const attachmentText = splitChatAttachments(message.attachments || []);
        const attachmentLines = [
            ...attachmentText.vision.map((attachment) => `- ${t('截图')}：${attachment.label || attachment.source || t('截图')}`),
            ...attachmentText.files.map((attachment) => `- ${t('文件')}：${attachment.name || attachment.label || t('文件')} ${attachment.path || ''}`.trim())
        ];
        return [
            `## ${roleLabel}`,
            String(message.content || '').trim(),
            attachmentLines.length ? [t('附件：'), ...attachmentLines].join('\n') : ''
        ].filter(Boolean).join('\n\n');
    }

    async function copyConversation() {
        // Assemble a full transcript only on explicit copy, never per keystroke/chunk.
        const messages = taskView ? taskView.snapshot.runs.flatMap(run => run.items
            .filter(item => item.kind === 'user' || item.kind === 'assistant')
            .map(item => ({ id: item.id, role: item.kind, content: item.text,
                pending: item.status !== 'final' && item.kind !== 'user' }))) : currentMessages;
        const text = messages
            .map(formatMessageForCopy)
            .filter(Boolean)
            .join('\n\n---\n\n')
            .trim();
        if (!text) {
            setTransientStatus(t('当前没有可复制的会话'));
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            setTransientStatus(t('会话已复制到剪贴板'));
        } catch (error) {
            console.error('复制会话失败：', error);
            setTransientStatus(t('复制失败：{reason}', { reason: error.message || t('剪贴板不可用') }));
        }
    }

    async function clearConversation() {
        if (taskView) {
            try { await taskView.newConversation(); } catch (error) { showSystemNotice({ level: 'error', message: error.message }); }
            return;
        }
        if (isBusy || isRecording || isTranscribing || isCapturingVision) {
            setTransientStatus(t('当前正在处理，稍后再清空'));
            return;
        }
        if (!await confirmButter(t('清空当前对话窗口？长期记忆不会被删除。'), '清空对话', { danger: true })) {
            return;
        }
        if (isBusy || isRecording || isTranscribing || isCapturingVision) return;
        pendingVisionAttachments = [];
        pendingFileAttachments = [];
        renderVisionPreview();
        renderFilePreview();
        window.ailisDesktop?.sendChatControl?.({ type: 'clear-conversation' });
    }

    async function sendCurrentMessage() {
        if (taskSending || attachmentImports > 0 || permissionSaving || cloudModel.pending) return;
        if (isBusy && !taskApi) {
            if (interruptPending) {
                return;
            }
            interruptPending = true;
            window.ailisDesktop?.sendChatControl?.({
                type: 'interrupt-conversation',
                source: 'chat-panel'
            });
            setTransientStatus(t('正在中断当前对话...'));
            updateComposerState();
            return;
        }
        const content = inputEl.value.trim();
        if (
            (!content && !pendingVisionAttachments.length && !pendingFileAttachments.length) ||
            isRecording ||
            isTranscribing ||
            isCapturingVision
        ) {
            return;
        }

        const attachments = normalizeChatAttachments([
            ...pendingVisionAttachments,
            ...pendingFileAttachments
        ]);
        if (taskView) {
            if (taskStorageError) { showSystemNotice({ level: 'error', message: taskStorageError }); return; }
            const draft = inputEl.value;
            taskSending = true; updateComposerState();
            try {
                await taskView.send(content || getDefaultMessageForAttachments(attachments), attachments);
                if (taskSendError && systemNoticeText === taskSendError) {
                    window.clearTimeout(systemNoticeTimer); systemNoticeText = ''; delete statusEl.dataset.noticeLevel;
                }
                taskSendError = '';
            } catch (error) {
                taskSendError = error.message;
                showSystemNotice({ level: 'error', message: error.message });
                return;
            } finally { taskSending = false; updateComposerState(); }
            // The user may have continued typing while the host acknowledged.
            if (inputEl.value !== draft) return;
        } else window.ailisDesktop?.sendChatMessage?.({
            content: content || getDefaultMessageForAttachments(attachments),
            attachments,
            source: 'chat-panel'
        });
        if (getRecognitionMode() === 'continuous') {
            continuousPausedUntil = Date.now() + 2500;
            clearContinuousRestart();
        }
        inputEl.value = '';
        resizeInput();
        scrollToBottom({ force: true });
        pendingVisionAttachments = [];
        pendingFileAttachments = [];
        renderVisionPreview();
        renderFilePreview();
        updateComposerState();
    }

    function clearRecordingTimeout() {
        if (recordingTimeoutId) {
            window.clearTimeout(recordingTimeoutId);
            recordingTimeoutId = 0;
        }
    }

    function clearLevelPolling() {
        if (levelPollingId) {
            window.clearInterval(levelPollingId);
            levelPollingId = 0;
        }
    }

    function clearContinuousRestart() {
        if (continuousRestartId) {
            window.clearTimeout(continuousRestartId);
            continuousRestartId = 0;
        }
    }

    function getRecognitionMode() {
        return normalizeAsrRecognitionMode(currentRecognitionMode);
    }

    function canStartContinuousAsr() {
        return speechRecognition.supportsRecognition &&
            getRecognitionMode() === 'continuous' &&
            !isBusy &&
            !isRecording &&
            !voiceStarting && !avatarSpeaking &&
            !inputEl.value.trim() &&
            !isTranscribing &&
            !isCapturingVision &&
            Date.now() >= continuousPausedUntil;
    }

    function scheduleContinuousAsr(delayMs = CONFIG.ASR_CONTINUOUS_RESTART_MS) {
        clearContinuousRestart();
        if (!canStartContinuousAsr()) {
            return;
        }

        continuousRestartId = window.setTimeout(() => {
            continuousRestartId = 0;
            if (canStartContinuousAsr()) {
                void startVoiceInput({ continuous: true });
            }
        }, delayMs);
    }

    function syncContinuousAsr(delayMs = CONFIG.ASR_CONTINUOUS_RESTART_MS) {
        if (getRecognitionMode() !== 'continuous') {
            clearContinuousRestart();
            return;
        }

        if ((isBusy || isCapturingVision || avatarSpeaking) && activeContinuousRecording && recorderController) {
            void stopVoiceInput({ cancel: true });
            return;
        }

        scheduleContinuousAsr(delayMs);
    }

    function pauseContinuousAsr(durationMs = 20000) {
        continuousPausedUntil = Date.now() + durationMs;
        clearContinuousRestart();
        if (recorderController) {
            void stopVoiceInput({ cancel: true });
        }
        setTransientStatus(t('自动 ASR 已暂停一小会儿'));
        window.setTimeout(() => {
            syncContinuousAsr(0);
        }, durationMs + 50);
    }

    function isLikelyTranscriptNoise(transcript, result = {}) {
        const text = String(transcript || '').trim();
        if (!text) {
            return true;
        }
        if (/(字幕|谢谢观看|订阅|转发|点赞|Amara\.org|明镜与点点)/i.test(text)) {
            return true;
        }
        const compact = text.replace(/[\s，。！？,.!?~～…、]/g, '');
        if (!compact) {
            return true;
        }
        const durationSeconds = Number(result.duration_seconds || result.durationSeconds || 0);
        if (durationSeconds > 0 && durationSeconds < 0.45 && compact.length <= 2) {
            return true;
        }
        if (/^(.)\1{2,}$/.test(compact)) {
            return true;
        }
        return false;
    }

    function setTransientStatus(text, timeoutMs = 2200) {
        speechStatusText = text;
        updateComposerState();

        if (!text) {
            return;
        }

        window.setTimeout(() => {
            if (speechStatusText === text) {
                speechStatusText = '';
                updateComposerState();
            }
        }, timeoutMs);
    }

    async function startVoiceInput({ continuous = false } = {}) {
        if (!speechRecognition.supportsRecognition || isBusy || isRecording || isTranscribing || voiceStarting) {
            return;
        }
        if (continuous && getRecognitionMode() !== 'continuous') {
            return;
        }

        const recognitionMode = getRecognitionMode();
        const asrPreset = getAsrLatencyPreset(recognitionMode, CONFIG);
        activeAsrPreset = asrPreset;
        const autoVadMode = asrPreset.autoVad;
        activeContinuousRecording = Boolean(continuous);
        speechStatusText = t('正在请求麦克风权限...');
        updateComposerState();

        voiceStarting = true;
        const generation = ++voiceGeneration;
        try {
            recorderController = await speechRecognition.createRecorder({
                preferredDeviceId: currentPreferredMicDeviceId,
                timesliceMs: asrPreset.recorderTimesliceMs,
                wake: continuous
            });
            if (generation !== voiceGeneration || (continuous && (getRecognitionMode() !== 'continuous' || isBusy || avatarSpeaking))) {
                await recorderController.cancel(); recorderController = null; return;
            }
            isRecording = true;
            speechStatusText = continuous
                ? t('自动 ASR 监听中...')
                : isFastAsrMode(recognitionMode)
                ? t('快速 ASR：我在听，直接说...')
                : autoVadMode
                ? t('我在听，直接开口就好...')
                : t('正在听你说话...');

            if (recorderController.usedFallbackDevice?.()) {
                currentPreferredMicDeviceId = '';
                setTransientStatus(t('已切回系统默认麦克风'), 2200);
            }

            updateComposerState();
            clearRecordingTimeout();
            clearLevelPolling();

            const listenStartedAt = Date.now();
            const speechLevel = asrPreset.speechLevel;
            const silenceLevel = asrPreset.silenceLevel;
            let speechStarted = false;
            let speechStartAt = 0;
            let lastVoiceAt = 0;
            let voicedFrameCount = 0;
            let stopQueued = false;

            const finishAutoVad = (options = {}) => {
                if (stopQueued) {
                    return;
                }
                stopQueued = true;
                void stopVoiceInput(options);
            };

            levelPollingId = window.setInterval(() => {
                if (!recorderController) {
                    return;
                }

                const voiceActivity = recorderController.getVoiceActivity?.();
                const currentLevel = voiceActivity?.level ?? recorderController.getLevel?.() ?? 0;
                if (continuous) {
                    const wake = recorderController.getWakeState();
                    if (wake.failure) { setTransientStatus(wake.failure.message); finishAutoVad({ cancel: true }); return; }
                    if (!wake.keyword) { speechStatusText = t('自动 ASR：等待唤醒'); updateComposerState(); return; }
                    if (!speechStarted) {
                        speechStarted = true; speechStartAt = Date.now(); lastVoiceAt = speechStartAt;
                        recordingTimeoutId = window.setTimeout(() => void stopVoiceInput(), asrPreset.maxRecordMs);
                    }
                }
                if (autoVadMode) {
                    const now = Date.now();
                    const voiceLike = voiceActivity
                        ? voiceActivity.voiceLike ||
                            (
                                currentLevel >= speechLevel * 1.35 &&
                                voiceActivity.voiceScore >= asrPreset.voiceScore - 0.08 &&
                                voiceActivity.highRatio <= 0.48
                            )
                        : currentLevel >= speechLevel;

                    if (!speechStarted) {
                        if (voiceLike) {
                            voicedFrameCount += 1;
                            if (voicedFrameCount >= asrPreset.voiceFrames) {
                                speechStarted = true;
                                speechStartAt = now;
                                lastVoiceAt = now;
                                speechStatusText = t('听到了，继续说...');
                            } else {
                                speechStatusText = continuous ? t('检测到疑似人声...') : t('听到一点声音了...');
                            }
                        } else {
                            voicedFrameCount = 0;
                            speechStatusText = currentLevel >= silenceLevel
                                ? (continuous ? t('自动 ASR：过滤环境声...') : t('我在听，声音有点小...'))
                                : (continuous ? t('自动 ASR 监听中...') : t('我在听，直接开口就好...'));
                        }

                        if (!speechStarted && now - listenStartedAt >= asrPreset.idleMs) {
                            if (!continuous) {
                                setTransientStatus(t('这次没有听到你说话'));
                            }
                            finishAutoVad({ cancel: true });
                            return;
                        }

                        updateComposerState();
                        return;
                    }

                    const stillVoiceLike = voiceLike ||
                        (
                            currentLevel >= silenceLevel &&
                            (!voiceActivity || voiceActivity.voiceScore >= 0.28)
                        );
                    if (stillVoiceLike) {
                        lastVoiceAt = now;
                    }

                    const speechDurationMs = now - speechStartAt;
                    const silenceDurationMs = now - lastVoiceAt;
                    if (
                        speechDurationMs >= asrPreset.minSpeechMs &&
                        silenceDurationMs >= asrPreset.silenceMs
                    ) {
                        speechStatusText = t('收到，我来识别...');
                        updateComposerState();
                        finishAutoVad();
                        return;
                    }

                    speechStatusText = silenceDurationMs >= asrPreset.pauseHintMs
                        ? t('检测到停顿，马上收尾...')
                        : t('正在听你说...');
                    updateComposerState();
                    return;
                }

                if (currentLevel >= 0.04) {
                    speechStatusText = t('正在听你说话... 音量正常');
                } else if (currentLevel >= CONFIG.ASR_MIN_INPUT_LEVEL) {
                    speechStatusText = t('正在听你说话... 声音有点小');
                } else {
                    speechStatusText = t('正在听你说话... 目前几乎没有收到声音');
                }
                updateComposerState();
            }, asrPreset.levelPollingMs);

            if (!continuous) recordingTimeoutId = window.setTimeout(() => {
                void stopVoiceInput({ cancel: autoVadMode && !speechStarted });
            }, asrPreset.maxRecordMs);
        } catch (error) {
            console.error('启动本地语音识别失败：', error);
            setTransientStatus(t('语音识别失败：{reason}', { reason: error.message || t('无法打开麦克风') }));
            activeContinuousRecording = false;
            activeAsrPreset = null;
            syncContinuousAsr(3000);
        } finally { voiceStarting = false; }
    }

    async function stopVoiceInput({ cancel = false } = {}) {
        voiceGeneration++;
        const generation = voiceGeneration;
        if (!recorderController) {
            return;
        }

        const activeRecorder = recorderController;
        const asrPreset = activeAsrPreset || getAsrLatencyPreset(getRecognitionMode(), CONFIG);
        const wasContinuousRecording = activeContinuousRecording;
        recorderController = null;
        activeAsrPreset = null;
        activeContinuousRecording = false;
        clearRecordingTimeout();
        clearLevelPolling();
        isRecording = false;
        isTranscribing = !cancel;

        if (!cancel) {
            speechStatusText = asrPreset.asrPreset === 'fast'
                ? t('快速 ASR 正在识别...')
                : t('正在本地识别语音，首次加载会稍慢...');
        } else {
            speechStatusText = '';
        }
        updateComposerState();

        try {
            const audioBlob = cancel
                ? await activeRecorder.cancel()
                : await activeRecorder.stop();

            if (cancel || !audioBlob) {
                speechStatusText = '';
                return;
            }

            const result = await speechRecognition.transcribeAudioBlob(audioBlob, {
                preset: asrPreset.asrPreset
            });
            if (generation !== voiceGeneration || (wasContinuousRecording && (getRecognitionMode() !== 'continuous' || avatarSpeaking || inputEl.value.trim()))) return;
            const transcript = String(result?.text || '').trim();
            console.info('[ASR] transcription finished', {
                preset: result?.preset || asrPreset.asrPreset,
                durationSeconds: result?.duration_seconds,
                timing: result?.timing || result?.client_timing || null
            });

            if (!transcript || isLikelyTranscriptNoise(transcript, result)) {
                if (!wasContinuousRecording) {
                    setTransientStatus(t('没有听清楚，再说一次吧'));
                }
                return;
            }

            const visionTarget = inferVisionTargetFromText(transcript);
            if (visionTarget) {
                speechStatusText = t('我先看一眼屏幕...');
                updateComposerState();
                await captureVision(visionTarget, { transientStatus: false });
            }

            inputEl.value = transcript;
            isTranscribing = false;
            speechStatusText = '';
            updateComposerState();
            sendCurrentMessage();
        } catch (error) {
            console.error('本地语音识别失败：', error);
            if (!wasContinuousRecording) {
                setTransientStatus(t('语音识别失败：{reason}', { reason: error.message || t('本地模型未完成识别') }));
            }
        } finally {
            isTranscribing = false;
            updateComposerState();
            syncContinuousAsr(wasContinuousRecording ? CONFIG.ASR_CONTINUOUS_RESTART_MS : 0);
        }
    }

    async function toggleVoiceInput() {
        if (getRecognitionMode() === 'continuous') {
            pauseContinuousAsr();
            return;
        }
        if (isRecording) {
            await stopVoiceInput({ cancel: isVadRecognitionMode(getRecognitionMode()) });
            return;
        }

        await startVoiceInput();
    }

    sendBtnEl.addEventListener('click', () => {
        sendCurrentMessage();
    });
    copyChatBtnEl?.addEventListener('click', () => {
        void copyConversation();
    });
    clearChatBtnEl?.addEventListener('click', clearConversation);
    fileBtnEl?.addEventListener('click', () => {
        void chooseLocalFiles();
    });
    visionBtnEl?.addEventListener('click', toggleVisionMenu);
    visionMenuEl?.addEventListener('click', (event) => {
        const button = event.target?.closest?.('[data-vision-target]');
        if (!button) {
            return;
        }
        void captureVision(button.dataset.visionTarget || 'chat-window');
    });
    document.addEventListener('pointerdown', (event) => {
        if (
            visionMenuEl?.hidden ||
            visionMenuEl?.contains(event.target) ||
            visionBtnEl?.contains(event.target)
        ) {
            return;
        }
        closeVisionMenu();
    });
    voiceBtnEl?.addEventListener('click', () => {
        void toggleVoiceInput();
    });
    inputEl.addEventListener('input', () => {
        resizeInput();
        updateComposerState();
    });
    inputEl.addEventListener('keydown', (event) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter' && !event.shiftKey && (!isBusy || taskApi)) {
            event.preventDefault();
            sendCurrentMessage();
        }
    });

    messageListEl.addEventListener('scroll', () => {
        followLatest = messageListEl.scrollHeight - messageListEl.clientHeight - messageListEl.scrollTop < 48;
        if (!followLatest) {
            window.cancelAnimationFrame(scrollFrame);
            scrollFrame = 0;
        }
        latestBtnEl.hidden = followLatest;
    }, { passive: true });
    latestBtnEl.addEventListener('click', () => scrollToBottom({ force: true }));
    messageListEl.addEventListener('load', () => scrollToBottom(), true);
    const viewportObserver = new ResizeObserver(() => scrollToBottom());
    viewportObserver.observe(messageListEl);
    window.addEventListener('resize', resizeInput);
    document.addEventListener('pointerdown', (event) => {
        if (!moreActionsEl.contains(event.target)) moreActionsEl.open = false;
    });
    moreActionsEl.addEventListener('click', (event) => {
        if (event.target.closest('button') && !event.target.closest('#chat-appearance')) moreActionsEl.open = false;
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (moreActionsEl.open) {
            moreActionsEl.open = false;
            moreActionsEl.querySelector('summary').focus();
        }
        if (!visionMenuEl.hidden) {
            closeVisionMenu();
            visionBtnEl.focus();
        }
    });

    window.addEventListener('dragenter', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        fileDragDepth += 1;
        if (chatShellEl) {
            chatShellEl.dataset.draggingFiles = 'true';
        }
    });
    window.addEventListener('dragover', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        fileDragDepth = Math.max(0, fileDragDepth - 1);
        if (fileDragDepth === 0 && chatShellEl) {
            chatShellEl.dataset.draggingFiles = 'false';
        }
    });
    window.addEventListener('drop', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        fileDragDepth = 0;
        if (chatShellEl) {
            chatShellEl.dataset.draggingFiles = 'false';
        }
        addInputFiles(event.dataTransfer?.files, 'drop');
    });

    inputEl.addEventListener('paste', event => {
        const files = Array.from(event.clipboardData?.files || []).filter(isImageFile);
        if (!files.length) return; // Plain-text paste and normal editor behavior stay native.
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain');
        if (text) {
            inputEl.setRangeText(text, inputEl.selectionStart, inputEl.selectionEnd, 'end');
            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
        addInputFiles(files, 'paste');
    });
    window.addEventListener('dragend', () => {
        fileDragDepth = 0;
        chatShellEl.dataset.draggingFiles = 'false';
    });

    function reportMissingWindowControlApi() {
        statusEl.textContent = '窗口控制接口尚未加载，请重启桌面版。';
    }

    minimizeBtnEl?.addEventListener('click', async () => {
        if (!window.ailisDesktop?.minimizeCurrentWindow) {
            reportMissingWindowControlApi();
            return;
        }
        await window.ailisDesktop.minimizeCurrentWindow();
    });

    maximizeBtnEl?.addEventListener('click', async () => {
        if (!window.ailisDesktop?.toggleMaximizeCurrentWindow) {
            reportMissingWindowControlApi();
            return;
        }
        const state = await window.ailisDesktop.toggleMaximizeCurrentWindow();
        if (state?.ok && maximizeBtnEl) {
            maximizeBtnEl.title = state.isMaximized ? '还原' : '最大化';
            maximizeBtnEl.setAttribute('aria-label', state.isMaximized ? '还原聊天窗' : '最大化聊天窗');
        }
    });

    closeBtnEl?.addEventListener('click', async () => {
        if (recorderController) {
            await stopVoiceInput({ cancel: true });
        }
        if (window.ailisDesktop?.hideChatWindow) {
            await window.ailisDesktop.hideChatWindow();
            return;
        }
        if (window.ailisDesktop?.closeCurrentWindow) {
            await window.ailisDesktop.closeCurrentWindow();
            return;
        }
        window.close();
    });

    settingsBtnEl?.addEventListener('click', () => {
        void window.ailisDesktop?.showControlPanel?.();
    });

    const unsubscribeChatEvent = window.ailisDesktop?.onChatEvent?.((payload = {}) => {
        if (payload.type === 'companion-cue' || payload.type === 'companion-voice') {
            companion.state.accept(payload);
            return;
        }
        if (payload.type === 'avatar-speech') {
            avatarSpeaking = payload.speaking === true;
            syncContinuousAsr(500);
            return;
        }
        if (taskApi) return; // Host task journal, not pet DOM, owns the desktop transcript.
        if (payload.type === 'system-notice') {
            showSystemNotice(payload.notice || {});
            return;
        }

        if (payload.type === 'snapshot') {
            renderSnapshot(payload.messages || []);
            if (typeof payload.isBusy === 'boolean') {
                isBusy = payload.isBusy;
                if (!isBusy) {
                    interruptPending = false;
                }
            }
            updateComposerState();
            syncContinuousAsr();
            return;
        }

        if (payload.type === 'message-added' || payload.type === 'message-updated') {
            upsertMessage(payload.message);
            updateComposerState();
            return;
        }

        if (payload.type === 'message-removed') {
            removeMessage(payload.id);
            return;
        }

        if (payload.type === 'state' && typeof payload.isBusy === 'boolean') {
            isBusy = payload.isBusy;
            if (!isBusy) {
                interruptPending = false;
            }
            updateComposerState();
            syncContinuousAsr();
        }
    });

    window.ailisDesktop?.onPreferencesUpdated?.(async ({ preferences = {} } = {}) => {
        if (typeof preferences.computerControlEnabled === 'boolean') {
            computerControlEnabled = preferences.computerControlEnabled;
            renderPermission();
        }
        if ('uiLanguage' in preferences) {
            setUiLanguage(preferences.uiLanguage || 'zh-CN');
            applyI18n(document, { skipSelectors: ['#message-list', '#file-preview'] });
        }
        cloudModel.sync(preferences);
        const nextMode = preferences.recognitionMode ?? currentRecognitionMode;
        const nextMic = preferences.preferredMicDeviceId ?? currentPreferredMicDeviceId;
        if (nextMode === currentRecognitionMode && nextMic === currentPreferredMicDeviceId) {
            updateComposerState();
            return;
        }
        const previousMode = getRecognitionMode();
        voiceGeneration++;
        currentRecognitionMode = nextMode || 'auto-vad';
        currentPreferredMicDeviceId = nextMic;
        if (previousMode === 'continuous' && recorderController) {
            await stopVoiceInput({ cancel: true });
        }
        updateComposerState();
        syncContinuousAsr(0);
    });

    window.addEventListener('focus', () => {
        if (taskView) void taskView.refresh();
        else window.ailisDesktop?.requestChatStateSync?.();
    });

    window.addEventListener('beforeunload', () => {
        companion.dispose();
        unsubscribeChatEvent?.();
        voiceGeneration++;
        taskView?.dispose();
        disposeChatSearch();
        window.cancelAnimationFrame(scrollFrame);
        viewportObserver.disconnect();
        window.clearTimeout(systemNoticeTimer);
        clearLevelPolling();
        clearContinuousRestart();
        if (recorderController) {
            void stopVoiceInput({ cancel: true });
        }
    });

    if (taskApi) taskView = new TaskInteractionView({
        api: taskApi, list: messageListEl, dock: document.getElementById('composer-dock'),
        notice: message => showSystemNotice({ level: 'error', message }),
        restoreDraft: text => { inputEl.value = inputEl.value ? `${inputEl.value}\n${text}` : text; resizeInput(); updateComposerState(); inputEl.focus(); },
        onState: (snapshot, textOnly) => {
            // Verified text deltas don't change controls, voice state or final
            // answers. Keep the normal scroll policy for readers in history.
            if (textOnly && hasSnapshot) {
                scrollToBottom({ force: false });
                return;
            }
            companion.state.setSession(snapshot.sessionId || taskView?.sessionId || '');
            taskStorageError = snapshot.storageError || '';
            isBusy = Boolean(snapshot.activeRunId);
            interruptPending = isBusy && snapshot.runs.findLast(run => run.id === snapshot.activeRunId)?.status === 'stopping';
            taskCanCopy = snapshot.runs.some(run => run.items.some(item => item.kind === 'user' ||
                (item.kind === 'assistant' && item.status === 'final')));
            taskHasMessages = taskCanCopy || snapshot.runs.some(run => run.items.some(item => item.kind === 'assistant'));
            updateComposerState();
            const isFinal = item => item.kind === 'assistant' && item.status === 'final';
            const final = snapshot.runs.findLast(run => run.items.some(isFinal))?.items.findLast(isFinal);
            const cueId = `${companion.state.sessionId}:${final?.id || ''}`;
            if (!window.ailisDesktop?.tts?.prepareSpokenReply && !isBusy && cueId !== lastCompanionCue) {
                lastCompanionCue = cueId; companion.state.cue(final?.surface);
            }
            scrollToBottom({ force: !hasSnapshot }); hasSnapshot = true; syncContinuousAsr();
        }
    });
    resizeInput();
    updateComposerState();
    syncContinuousAsr(700);
});
