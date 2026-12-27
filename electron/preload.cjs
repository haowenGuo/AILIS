const { contextBridge, ipcRenderer, webUtils } = require('electron');

function getCurrentPageName() {
    try {
        return String(window.location?.pathname || '').split('/').pop() || '';
    } catch {
        return '';
    }
}

const currentPageName = getCurrentPageName();
const shouldLoadPreferencesSynchronously = !new Set([
    'control.html',
    'agent-lab.html'
]).has(currentPageName);
const initialPreferences = shouldLoadPreferencesSynchronously
    ? ipcRenderer.sendSync('ailis:get-preferences-sync')
    : {};

function createResourceUrl(relativePath = '') {
    const cleanPath = String(relativePath || '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '')
        .split('/')
        .filter(Boolean)
        .map((segment) => encodeURIComponent(segment))
        .join('/');
    return `ailis-resource:///${cleanPath}`;
}

contextBridge.exposeInMainWorld('ailisDesktop', {
    platform: 'electron',
    preferences: initialPreferences,
    resourceUrl: createResourceUrl,
    versions: {
        chrome: process.versions.chrome,
        electron: process.versions.electron,
        node: process.versions.node
    },
    getControlPanelState: () => ipcRenderer.invoke('ailis:get-control-panel-state'),
    getPreferences: () => ipcRenderer.invoke('ailis:get-preferences'),
    savePreferences: (payload) => ipcRenderer.invoke('ailis:save-preferences', payload),
    restoreDefaultPreferences: () => ipcRenderer.invoke('ailis:restore-default-preferences'),
    chooseAILISStateDir: () => ipcRenderer.invoke('ailis:choose-ailis-state-dir'),
    toggleChatWindow: () => ipcRenderer.invoke('ailis:toggle-chat-window'),
    showChatWindow: () => ipcRenderer.invoke('ailis:show-chat-window'),
    ...(currentPageName === 'chat.html' ? {
        toggleLive: () => ipcRenderer.invoke('ailis-live:toggle'),
        liveState: () => ipcRenderer.invoke('ailis-live:state'),
        onLiveState: listener => ipcRenderer.on('ailis-live:state', (_, state) => listener(state))
    } : {}),
    hideChatWindow: () => ipcRenderer.invoke('ailis:hide-chat-window'),
    showControlPanel: () => ipcRenderer.invoke('ailis:show-control-panel'),
    showAgentLab: () => ipcRenderer.invoke('ailis:show-agent-lab'),
    showControlMenu: () => ipcRenderer.invoke('ailis:show-control-menu'),
    showTextEditMenu: (payload) => ipcRenderer.invoke('ailis:show-text-edit-menu', payload || {}),
    minimizeCurrentWindow: () => ipcRenderer.invoke('ailis:minimize-current-window'),
    toggleMaximizeCurrentWindow: () => ipcRenderer.invoke('ailis:toggle-maximize-current-window'),
    getCurrentWindowState: () => ipcRenderer.invoke('ailis:get-current-window-state'),
    closeCurrentWindow: () => ipcRenderer.invoke('ailis:close-current-window'),
    setSpeechMode: (mode) => ipcRenderer.invoke('ailis:set-speech-mode', mode),
    setRecognitionMode: (mode) => ipcRenderer.invoke('ailis:set-recognition-mode', mode),
    setPreferredMicDevice: (deviceId) => ipcRenderer.invoke('ailis:set-preferred-mic-device', deviceId),
    llm: {
        listCloudModels: () => ipcRenderer.invoke('ailis:cloud-models'),
        chatGPTPlan: action => ipcRenderer.invoke('ailis:chatgpt-plan', action),
        onChatGPTChanged: fn => {
            const update = () => fn();
            ipcRenderer.on('ailis:chatgpt-updated', update);
            return () => ipcRenderer.removeListener('ailis:chatgpt-updated', update);
        },
        openAstraBrowser: () => ipcRenderer.invoke('ailis:open-astra-browser'),
        chat: (payload) => ipcRenderer.invoke('ailis:llm-chat', payload || {}),
        healthCheck: (payload) => ipcRenderer.invoke('ailis:llm-health-check', payload || {}),
        visionHealthCheck: (payload) => ipcRenderer.invoke('ailis:vision-llm-health-check', payload || {}),
        searchVllmModels: (payload) => ipcRenderer.invoke('ailis:vllm-model-catalog-search', payload || {}),
        searchOllamaModels: (payload) => ipcRenderer.invoke('ailis:ollama-model-catalog-search', payload || {})
    },
    files: {
        choose: (payload) => ipcRenderer.invoke('ailis:chat-files-choose', payload || {}),
        describe: (payload) => ipcRenderer.invoke('ailis:chat-files-describe', payload || {}),
        getPathForFile: (file) => {
            try {
                if (webUtils?.getPathForFile && file) {
                    return webUtils.getPathForFile(file) || '';
                }
            } catch {
                return '';
            }
            return file?.path || '';
        }
    },

    memory: {
        getSnapshot: (payload) => ipcRenderer.invoke('ailis:memory-snapshot', payload || {}),
        search: (payload) => ipcRenderer.invoke('ailis:memory-search', payload || {}),
        updateBlock: (payload) => ipcRenderer.invoke('ailis:memory-update-block', payload || {}),
        resetAffinity: (payload) => ipcRenderer.invoke('ailis:memory-reset-affinity', payload || {}),
        clear: (payload) => ipcRenderer.invoke('ailis:memory-clear', payload || {}),
        forget: (payload) => ipcRenderer.invoke('ailis:memory-forget', payload || {}),
        saveSecret: (payload) => ipcRenderer.invoke('ailis:memory-save-secret', payload || {}),
        deleteSecret: (payload) => ipcRenderer.invoke('ailis:memory-delete-secret', payload || {})
    },
    rawMemory: {
        status: () => ipcRenderer.invoke('ailis:raw-memory-status'),
        replay: (payload) => ipcRenderer.invoke('ailis:raw-memory-replay', payload || {}),
        sessions: (payload) => ipcRenderer.invoke('ailis:raw-memory-sessions', payload || {})
    },
    memoryProfile: {
        state: () => ipcRenderer.invoke('ailis:memory-profile-state'),
        curate: (payload) => ipcRenderer.invoke('ailis:memory-profile-curate', payload || {}),
        rebuild: (payload) => ipcRenderer.invoke('ailis:memory-profile-rebuild', payload || {})
    },
    chatHistory: {
        load: (payload) => ipcRenderer.invoke('ailis:chat-history-load', payload || {}),
        save: (payload) => ipcRenderer.invoke('ailis:chat-history-save', payload || {}),
        clear: (payload) => ipcRenderer.invoke('ailis:chat-history-clear', payload || {}),
        status: () => ipcRenderer.invoke('ailis:chat-history-status')
    },
    vision: {
        capture: (payload) => ipcRenderer.invoke('ailis:vision-capture', payload || {}),
        finishRegionSelection: (payload) => {
            ipcRenderer.send('ailis:vision-region-selected', payload || {});
        },
        cancelRegionSelection: () => {
            ipcRenderer.send('ailis:vision-region-cancelled');
        }
    },
    tts: {
        diagnostic: (payload) => ipcRenderer.send('ailis:tts-diagnostic', payload || {}),
        prepareSpokenReply: (payload) => ipcRenderer.invoke('ailis:tts-prepare-spoken-reply', payload || {}),
        synthesize: (payload) => ipcRenderer.invoke('ailis:tts-synthesize', payload || {})
    },
    voiceRuntime: {
        diagnose: () => ipcRenderer.invoke('ailis:voice-runtime-diagnose'),
        getStatus: () => ipcRenderer.invoke('ailis:voice-runtime-status'),
        chooseInstallDir: () => ipcRenderer.invoke('ailis:voice-runtime-choose-install-dir'),
        bootstrap: (payload) => ipcRenderer.invoke('ailis:voice-runtime-bootstrap', payload || {})
    },
    runtimeComponents: {
        getStatus: () => ipcRenderer.invoke('ailis:runtime-components-status'),
        installSelected: (payload) => ipcRenderer.invoke('ailis:runtime-components-install', payload || {})
    },
    runtimeAssets: {
        scan: () => ipcRenderer.invoke('ailis:runtime-assets-scan'),
        delete: (payload) => ipcRenderer.invoke('ailis:runtime-assets-delete', payload || {}),
        chooseMigrationRoot: (payload) =>
            ipcRenderer.invoke('ailis:runtime-assets-choose-migration-root', payload || {}),
        migrate: (payload) => ipcRenderer.invoke('ailis:runtime-assets-migrate', payload || {})
    },
    vllmRuntime: {
        diagnose: (payload) => ipcRenderer.invoke('ailis:vllm-runtime-diagnose', payload || {}),
        getStatus: () => ipcRenderer.invoke('ailis:vllm-runtime-status'),
        deploy: (payload) => ipcRenderer.invoke('ailis:vllm-runtime-deploy', payload || {}),
        chooseLocalModelFolder: () => ipcRenderer.invoke('ailis:vllm-local-model-folder-choose'),
        describeLocalModelPath: (payload) => ipcRenderer.invoke('ailis:vllm-local-model-path-describe', payload || {}),
        chooseDownloadFolder: (payload) => ipcRenderer.invoke('ailis:vllm-download-folder-choose', payload || {}),
        cancel: () => ipcRenderer.invoke('ailis:vllm-runtime-cancel')
    },
    ollamaRuntime: {
        diagnose: (payload) => ipcRenderer.invoke('ailis:ollama-runtime-diagnose', payload || {}),
        getStatus: () => ipcRenderer.invoke('ailis:ollama-runtime-status'),
        inspectInstalledModels: (payload) => ipcRenderer.invoke('ailis:ollama-installed-models-inspect', payload || {}),
        deploy: (payload) => ipcRenderer.invoke('ailis:ollama-runtime-deploy', payload || {}),
        chooseLocalModelPath: () => ipcRenderer.invoke('ailis:ollama-local-model-path-choose'),
        describeLocalModelPath: (payload) => ipcRenderer.invoke('ailis:ollama-local-model-path-describe', payload || {}),
        cancel: () => ipcRenderer.invoke('ailis:ollama-runtime-cancel')
    },
    transcribeAudio: (audioBytes) => ipcRenderer.invoke('ailis:asr-transcribe', audioBytes),
    wake: {
        start: () => ipcRenderer.invoke('ailis:wake-start'),
        frame: payload => ipcRenderer.invoke('ailis:wake-frame', payload),
        stop: () => ipcRenderer.invoke('ailis:wake-stop')
    },
    beginDragPetWindow: () => {
        ipcRenderer.send('ailis:begin-drag-pet-window', {});
    },
    dragPetWindow: (payloadOrDeltaX = {}, deltaY = 0) => {
        if (payloadOrDeltaX && typeof payloadOrDeltaX === 'object') {
            ipcRenderer.send('ailis:drag-pet-window', payloadOrDeltaX);
            return;
        }
        ipcRenderer.send('ailis:drag-pet-window', { deltaX: payloadOrDeltaX, deltaY });
    },
    endDragPetWindow: () => {
        ipcRenderer.send('ailis:end-drag-pet-window', {});
    },
    setPetMousePassthrough: (enabled) => {
        ipcRenderer.send('ailis:set-pet-mouse-passthrough', { enabled: Boolean(enabled) });
    },
    setPetDialogueExpanded: (payload) =>
        ipcRenderer.invoke('ailis:set-pet-dialogue-expanded', payload || {}),
    sendChatMessage: (content, options = {}) => {
        if (content && typeof content === 'object') {
            ipcRenderer.send('ailis:chat-send-message', content);
            return;
        }
        ipcRenderer.send('ailis:chat-send-message', { content, ...(options || {}) });
    },
    sendChatControl: (payload) => {
        ipcRenderer.send('ailis:chat-control', payload || {});
    },
    emitChatEvent: (payload) => {
        ipcRenderer.send('ailis:pet-chat-event', payload || {});
    },
    requestChatStateSync: () => {
        ipcRenderer.send('ailis:chat-state-sync-request');
    },
    onChatMessageRequest: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:chat-send-message', wrapped);
        return () => ipcRenderer.removeListener('ailis:chat-send-message', wrapped);
    },
    onChatStateSyncRequest: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:chat-state-sync-request', wrapped);
        return () => ipcRenderer.removeListener('ailis:chat-state-sync-request', wrapped);
    },
    onChatControlRequest: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:chat-control', wrapped);
        return () => ipcRenderer.removeListener('ailis:chat-control', wrapped);
    },
    onPetWindowLayout: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:pet-window-layout', wrapped);
        return () => ipcRenderer.removeListener('ailis:pet-window-layout', wrapped);
    },
    onPetCursorPoint: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:pet-cursor-point', wrapped);
        return () => ipcRenderer.removeListener('ailis:pet-cursor-point', wrapped);
    },
    onChatEvent: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:chat-event', wrapped);
        return () => ipcRenderer.removeListener('ailis:chat-event', wrapped);
    },
    onPreferencesUpdated: (listener) => {
        const wrapped = (_event, payload = {}) => {
            if (payload?.preferences && typeof payload.preferences === 'object') {
                Object.assign(initialPreferences, payload.preferences);
            }
            listener(payload);
        };
        ipcRenderer.on('ailis:preferences-updated', wrapped);
        return () => ipcRenderer.removeListener('ailis:preferences-updated', wrapped);
    },
    onCharacterLabToggle: (listener) => {
        const wrapped = (_event, payload = {}) => listener(payload);
        ipcRenderer.on('ailis:character-lab-toggle', wrapped);
        return () => ipcRenderer.removeListener('ailis:character-lab-toggle', wrapped);
    },
    assistant: {
        isSupported: true,
        getStatus: () => ipcRenderer.invoke('ailis:assistant-status'),
        getToolSurface: () => ipcRenderer.invoke('ailis:assistant-tool-surface'),
        validateToolSurface: () => ipcRenderer.invoke('ailis:assistant-validate-tool-surface'),
        getHistory: (limit) => ipcRenderer.invoke('ailis:assistant-history', { limit }),
        sendMessage: (content, timeoutMs) =>
            ipcRenderer.invoke('ailis:assistant-send-message', { content, timeoutMs }),
        abortRun: (runId) => ipcRenderer.invoke('ailis:assistant-abort-run', { runId }),
        listSessions: (limit) => ipcRenderer.invoke('ailis:assistant-list-sessions', { limit }),
        setSessionKey: (sessionKey) =>
            ipcRenderer.invoke('ailis:assistant-set-session-key', { sessionKey }),
        patchSession: (patch) => ipcRenderer.invoke('ailis:assistant-patch-session', patch || {}),
        onEvent: (listener) => {
            const wrapped = (_event, payload = {}) => listener(payload);
            ipcRenderer.on('ailis:assistant-event', wrapped);
            return () => ipcRenderer.removeListener('ailis:assistant-event', wrapped);
        }
    },
    // Enabled by the desktop host independently of isolated preview profiles.
    tasks: initialPreferences?.taskInteractionEnabled === true ? {
        currentSession: payload => ipcRenderer.invoke('ailis:task-current-session', payload),
        sessionList: () => ipcRenderer.invoke('ailis:task-session-list'),
        switchSession: payload => ipcRenderer.invoke('ailis:task-switch-session', payload),
        proactive: payload => ipcRenderer.invoke('ailis:task-proactive', payload),
        snapshot: payload => ipcRenderer.invoke('ailis:task-snapshot', payload),
        receipt: payload => ipcRenderer.invoke('ailis:task-receipt', payload),
        submit: payload => ipcRenderer.invoke('ailis:task-submit', payload),
        stop: payload => ipcRenderer.invoke('ailis:task-stop', payload),
        answerUserInput: payload => ipcRenderer.invoke('ailis:task-answer-user-input', payload),
        confirmRecovery: payload => ipcRenderer.invoke('ailis:task-confirm-recovery', payload),
        resource: payload => ipcRenderer.invoke('ailis:task-resource', payload),
        toolOutput: payload => ipcRenderer.invoke('ailis:task-tool-output', payload),
        revealFile: payload => ipcRenderer.invoke('ailis:task-reveal-file', payload),
        onEvent: listener => {
            const wrapped = (_event, payload) => listener(payload);
            ipcRenderer.on('ailis:task-event', wrapped);
            return () => ipcRenderer.removeListener('ailis:task-event', wrapped);
        }
    } : undefined,
    gateway: {
        isSupported: true,
        getStatus: () => ipcRenderer.invoke('ailis:gateway-status'),
        listTools: () => ipcRenderer.invoke('ailis:gateway-tools-list'),
        callTool: (payload) => ipcRenderer.invoke('ailis:gateway-tools-call', payload || {}),
        runAgent: (payload) => ipcRenderer.invoke('ailis:gateway-agent-run', payload || {}),
        interruptAgentRun: (payload) => ipcRenderer.invoke('ailis:gateway-agent-interrupt', payload || {}),
        listAudit: (limit) => ipcRenderer.invoke('ailis:gateway-audit-list', { limit }),
        onEvent: (listener) => {
            const wrapped = (_event, payload = {}) => listener(payload);
            ipcRenderer.on('ailis:gateway-event', wrapped);
            return () => ipcRenderer.removeListener('ailis:gateway-event', wrapped);
        }
    },
    agentLab: {
        isSupported: true,
        listRuns: (payload) => ipcRenderer.invoke('ailis:agent-lab-runs', payload || {}),
        getRunAnalysis: (payload) => ipcRenderer.invoke('ailis:agent-lab-analysis', payload || {}),
        runTask: (payload) => ipcRenderer.invoke('ailis:agent-lab-run', payload || {}),
        continueTask: (payload) => ipcRenderer.invoke('ailis:agent-lab-continue', payload || {}),
        interruptTask: (payload) => ipcRenderer.invoke('ailis:agent-lab-interrupt', payload || {})
    }
});
