const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const { pickContextBudgetSettings } = require('./ailis-runtime-budget.cjs');
const {
    app,
    BrowserWindow,
    desktopCapturer,
    dialog,
    ipcMain,
    Menu,
    Tray,
    nativeImage,
    protocol,
    session,
    screen,
    WebContentsView,
    shell
} = require('electron');
const { DesktopASRManager } = require('./local-asr-manager.cjs');
const { synthesizeElevenLabsSpeech } = require('./desktop-elevenlabs-tts.cjs');
const { synthesizeHostedSpeech, normalizeHostedTtsBaseUrl } = require('./desktop-hosted-tts.cjs');
const { createQuickControls } = require('./quick-controls-window.cjs');
const {
    closeCosyVoice3TTS,
    configureCosyVoice3TTS,
    synthesizeCosyVoice3Speech,
    warmupCosyVoice3TTS
} = require('./desktop-cosyvoice3-tts.cjs');
const { VoiceRuntimeBootstrap } = require('./voice-runtime-bootstrap.cjs');
const {
    AILISGatewayBridgeManager,
    AILISAgentRuntimeSupervisor
} = require('./openclaw-runtime.cjs');
const { AILISGateway } = require('./ailis-gateway.cjs');
const { AILISChatHistoryStore } = require('./ailis-chat-history-store.cjs');
const { AILISTaskInteraction, dispatchTaskEvent } = require('./ailis-task-interaction.cjs');
const { createAILISDesktopPlatformAdapter } = require('./ailis-desktop-platform-adapter.cjs');
const {
    getOpenClawToolSurface: getAgentToolSurface,
    getOpenClawToolSurfaceSummary: getAgentToolSurfaceSummary,
    validateOpenClawToolSurface: validateAgentToolSurface
} = require('./openclaw-tool-surface.cjs');
const {
    callDesktopLlmProvider,
    listAilisCloudModels,
    openPairedAstraBrowser,
    checkDesktopLlmProvider,
    getDefaultProviderBaseUrl,
    getDefaultProviderModel,
    getProviderCapabilities
} = require('./desktop-llm-provider.cjs');
const { searchVllmModelCatalog } = require('./vllm-model-catalog.cjs');
const { searchOllamaModelCatalog } = require('./ollama-model-catalog.cjs');
const { RuntimeAssetManager } = require('./runtime-asset-manager.cjs');
const {
    VllmLocalDeployer,
    inspectDownloadTarget
} = require('./vllm-local-deployer.cjs');
const {
    OllamaLocalRuntime,
    describeOllamaLocalModelPath,
    normalizeOllamaTarget
} = require('./ollama-local-runtime.cjs');

const {
    BACKEND_MODE_OPTIONS,
    DEFAULT_AUTO_CHAT_ENABLED,
    DEFAULT_AUTO_CHAT_MAX_INTERVAL_SEC,
    DEFAULT_AUTO_CHAT_MIN_INTERVAL_SEC,
    DEFAULT_AVATAR_DIALOGUE_BUBBLE_EXTRA_TOP,
    DEFAULT_AVATAR_DIALOGUE_BUBBLE_EXTRA_WIDTH,
    DEFAULT_BACKEND_BASE_URL,
    DEFAULT_BACKEND_MODE,
    DEFAULT_CONVERSATION_MODE,
    DEFAULT_UI_LANGUAGE,
    DEFAULT_CAMERA_DISTANCE,
    DEFAULT_CAMERA_HEIGHT,
    DEFAULT_CAMERA_TARGET_Y,
    DEFAULT_COMPUTER_CONTROL_ENABLED,
    DEFAULT_EMBER_HARNESS_MODE,
    DEFAULT_RENDER_PROFILE_ID,
    DEFAULT_RENDER_LIGHT_YAW_DEG,
    DEFAULT_RENDER_KEY_LIGHT_SCALE,
    DEFAULT_RENDER_AMBIENT_FILL_SCALE,
    DEFAULT_RENDER_OUTLINE_SCALE,
    DEFAULT_RENDER_SHADOW_ENABLED,
    DEFAULT_RENDER_RESOLUTION_SCALE,
    DEFAULT_RENDER_FPS_LIMIT,
    DEFAULT_RENDER_SHADOW_QUALITY,
    DEFAULT_RENDER_OUTLINE_ENABLED,
    DEFAULT_RENDER_ANTIALIAS_ENABLED,
    DEFAULT_DESKTOP_NATIVE_TTS_PITCH,
    DEFAULT_DESKTOP_NATIVE_TTS_RATE,
    DEFAULT_DESKTOP_NATIVE_TTS_VOLUME,
    DEFAULT_CHUNKED_TTS_ENABLED,
    DEFAULT_LLM_BASE_URL,
    DEFAULT_LLM_MODEL,
    DEFAULT_LLM_PROVIDER,
    DEFAULT_LLM_REQUEST_TIMEOUT_MS,
    DEFAULT_LLM_TEMPERATURE,
    DEFAULT_VISION_LLM_ENABLED,
    DEFAULT_VISION_LLM_PROVIDER,
    DEFAULT_VISION_LLM_BASE_URL,
    DEFAULT_VISION_LLM_MODEL,
    DEFAULT_VISION_LLM_API_KEY,
    DEFAULT_VISION_LLM_REQUEST_TIMEOUT_MS,
    LLM_PROVIDER_DEFAULT_BASE_URLS,
    LLM_PROVIDER_DEFAULT_MODELS,
    DEFAULT_ELEVENLABS_API_BASE,
    DEFAULT_ELEVENLABS_API_KEY,
    DEFAULT_ELEVENLABS_LANGUAGE_CODE,
    DEFAULT_ELEVENLABS_MODEL_ID,
    DEFAULT_ELEVENLABS_OPTIMIZE_STREAMING_LATENCY,
    DEFAULT_ELEVENLABS_OUTPUT_FORMAT,
    DEFAULT_ELEVENLABS_SIMILARITY_BOOST,
    DEFAULT_ELEVENLABS_SPEED,
    DEFAULT_ELEVENLABS_STABILITY,
    DEFAULT_ELEVENLABS_STYLE,
    DEFAULT_ELEVENLABS_TIMEOUT_MS,
    DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST,
    DEFAULT_ELEVENLABS_VOICE_ID,
    DEFAULT_ELEVENLABS_VOICE_PROFILES,
    DEFAULT_AILIS_STATE_DIR,
    DEFAULT_AGENT_RUNTIME_GATEWAY_URL,
    DEFAULT_PET_SCALE,
    EMAIL_PROVIDER_OPTIONS,
    EMBER_HARNESS_MODE_OPTIONS,
    ELEVENLABS_LANGUAGE_CODES,
    LLM_PROVIDER_OPTIONS,
    PET_SCALE_OPTIONS,
    CONVERSATION_MODE_OPTIONS,
    UI_LANGUAGE_OPTIONS,
    RECOGNITION_MODE_OPTIONS,
    RENDER_PROFILE_OPTIONS,
    SPEECH_MODE_OPTIONS,
    getDefaultState,
    getScaledPetSize,
    loadDesktopState,
    createLlmApiKeyId,
    normalizeAutoChatEnabled,
    normalizeLlmConnectionProfiles,
    normalizeAutoChatMode,
    normalizeAutoChatMaxIntervalSec,
    normalizeAutoChatMinIntervalSec,
    normalizeAvatarDialogueBubbleExtraTop,
    normalizeAvatarDialogueBubbleExtraWidth,
    normalizeAvatarDialogueBubbleLeft,
    normalizeAvatarDialogueBubbleScale,
    normalizeAvatarDialogueBubbleTop,
    normalizeBackendBaseUrl,
    normalizeBackendMode,
    normalizeCameraDistance,
    normalizeCameraHeight,
    normalizeCameraTargetY,
    normalizeConversationMode,
    normalizeUiLanguage,
    normalizeComputerControlEnabled,
    normalizeEmberHarnessMode,
    normalizeRenderProfileId,
    normalizeRenderLightYawDeg,
    normalizeRenderKeyLightScale,
    normalizeRenderAmbientFillScale,
    normalizeRenderOutlineScale,
    normalizeRenderShadowEnabled,
    normalizeRenderResolutionScale,
    normalizeRenderFpsLimit,
    normalizeRenderShadowQuality,
    normalizeRenderOutlineEnabled,
    normalizeRenderAntialiasEnabled,
    normalizeDesktopNativeTTSPitch,
    normalizeDesktopNativeTTSRate,
    normalizeDesktopNativeTTSVolume,
    normalizeChunkedTtsEnabled,
    normalizeElevenLabsApiBase,
    normalizeElevenLabsApiKey,
    normalizeElevenLabsLanguageCode,
    normalizeElevenLabsModelId,
    normalizeElevenLabsOptimizeStreamingLatency,
    normalizeElevenLabsOutputFormat,
    normalizeElevenLabsSimilarityBoost,
    normalizeElevenLabsSpeed,
    normalizeElevenLabsStability,
    normalizeElevenLabsStyle,
    normalizeElevenLabsTimeoutMs,
    normalizeElevenLabsUseSpeakerBoost,
    normalizeElevenLabsVoiceProfiles,
    normalizeElevenLabsVoiceId,
    normalizeEmailProfiles,
    normalizeAILISStateDir,
    normalizeVoiceRuntimeRoot,
    normalizeLlmApiKey,
    normalizeLlmApiKeyProfiles,
    normalizeLlmBaseUrl,
    normalizeLlmModel,
    normalizeCloudModel,
    normalizeLlmProvider,
    normalizeLlmRequestTimeoutMs,
    normalizeLlmTemperature,
    normalizeAgentRuntimeGatewayUrl,
    normalizePetMouseHitTestDebug,
    normalizePetMouseHitTestEnabled,
    normalizePetMouseHitTestHeightRatio,
    normalizePetMouseHitTestOffsetXRatio,
    normalizePetMouseHitTestOffsetYRatio,
    normalizePetMouseHitTestShape,
    normalizePetMouseHitTestWidthRatio,
    normalizeRecognitionMode,
    normalizeSpeechMode,
    normalizePreferredMicDeviceId,
    normalizePetScale,
    resizePetBounds,
    saveDesktopState
} = require('./store.cjs');

const DEFAULT_DEV_SERVER_URL = 'http://127.0.0.1:5173';
const devServerUrl = process.env.AILIS_DESKTOP_DEV_URL || '';
const PET_MIN_SIZE = getScaledPetSize(PET_SCALE_OPTIONS[0]);
const CHAT_MIN_WIDTH = 360;
const CHAT_MIN_HEIGHT = 420;
const CONTROL_MIN_WIDTH = 760;
const CONTROL_MIN_HEIGHT = 620;
const AGENT_LAB_MIN_WIDTH = 1100;
const AGENT_LAB_MIN_HEIGHT = 760;
const PET_DIALOGUE_DEFAULT_EXTRA_TOP = DEFAULT_AVATAR_DIALOGUE_BUBBLE_EXTRA_TOP;
const PET_DIALOGUE_DEFAULT_EXTRA_WIDTH = DEFAULT_AVATAR_DIALOGUE_BUBBLE_EXTRA_WIDTH;
const PET_DIALOGUE_MAX_EXTRA_TOP = 360;
const PET_DIALOGUE_MAX_EXTRA_WIDTH = 520;
const COSYVOICE3_WARMUP_DELAY_MS = 6500;
const LOCAL_RESOURCE_PROTOCOL = 'ailis-resource';

const SPEECH_MODEL_PROTOCOL = 'ailis-model';
const SPEECH_MODEL_CACHE_DIRNAME = 'speech-models';
const VISION_CACHE_DIRNAME = 'vision-snapshots';
const AILIS_STATE_DIRNAME = '.ailis-state';
const VISION_CACHE_MAX_FILES = 40;
const CHAT_FILE_ATTACHMENT_LIMIT = 12;
const VISION_REGION_MIN_SIZE_DIP = 12;
const VISION_MODEL_MAX_EDGE = 1800;
const VISION_MODEL_JPEG_QUALITY = 88;
const UI_LANGUAGE_LABELS = Object.freeze({
    'zh-CN': '简体中文',
    en: 'English',
    ja: '日本語',
    ko: '한국어'
});
const MENU_I18N = Object.freeze({
    en: Object.freeze({
        openPeriphery: 'Open editable periphery folder',
        showPet: 'Show Avatar',
        hidePet: 'Hide Avatar',
        controlPanel: 'Control Panel',
        chat: 'Chat',
        language: 'Language',
        speechMode: 'Voice Mode',
        speechOff: 'Voice Off',
        speechHosted: 'Standard Voice Mode',
        speechServer: 'ElevenLabs Cloud Voice',
        speechCosyVoice3: 'CosyVoice3 Local High Quality',
        scale: 'Scale',
        showInTaskbar: 'Show avatar in taskbar',
        quit: 'Quit',
        undo: 'Undo',
        redo: 'Redo',
        cut: 'Cut',
        copy: 'Copy',
        paste: 'Paste',
        selectAll: 'Select All',
        trayTooltip: 'AILIS Avatar'
    }),
    ja: Object.freeze({
        openPeriphery: '編集可能な外部コードのフォルダーを開く',
        showPet: 'アバターを表示',
        hidePet: 'アバターを隠す',
        controlPanel: 'コントロールパネル',
        chat: 'チャット',
        language: '言語',
        speechMode: '音声モード',
        speechOff: '音声オフ',
        speechHosted: '通常音声モード',
        speechServer: 'ElevenLabs クラウド音声',
        speechCosyVoice3: 'CosyVoice3 ローカル高品質',
        scale: '倍率',
        showInTaskbar: 'アバターをタスクバーに表示',
        quit: '終了',
        undo: '元に戻す',
        redo: 'やり直し',
        cut: '切り取り',
        copy: 'コピー',
        paste: '貼り付け',
        selectAll: 'すべて選択',
        trayTooltip: 'AILIS アバター'
    }),
    ko: Object.freeze({
        openPeriphery: '편집 가능한 주변 코드 폴더 열기',
        showPet: '아바타 표시',
        hidePet: '아바타 숨기기',
        controlPanel: '제어판',
        chat: '채팅',
        language: '언어',
        speechMode: '음성 모드',
        speechOff: '음성 끄기',
        speechHosted: '일반 음성 모드',
        speechServer: 'ElevenLabs 클라우드 음성',
        speechCosyVoice3: 'CosyVoice3 로컬 고품질',
        scale: '크기',
        showInTaskbar: '작업 표시줄에 아바타 표시',
        quit: '종료',
        undo: '실행 취소',
        redo: '다시 실행',
        cut: '잘라내기',
        copy: '복사',
        paste: '붙여넣기',
        selectAll: '모두 선택',
        trayTooltip: 'AILIS 아바타'
    })
});
const SPEECH_MODEL_REMOTE_HOSTS = {
    modelscope: 'https://www.modelscope.cn/models/',
    huggingface: 'https://huggingface.co/'
};
const PET_CURSOR_TRACK_INTERVAL_MS = 50;
const APP_ICON_PATH = path.join(__dirname, 'assets', 'ailis-icon.png');
const APP_WINDOWS_ICON_PATH = path.join(__dirname, '..', 'build', 'icon.ico');
const APP_TRAY_ICON_PATH = path.join(__dirname, 'assets', 'ailis-tray.png');

function getExistingImagePath(...candidatePaths) {
    for (const candidatePath of candidatePaths) {
        if (candidatePath && fs.existsSync(candidatePath)) {
            return candidatePath;
        }
    }
    return '';
}

function getAppIconPath() {
    if (process.platform === 'win32') {
        // Windows taskbar/window icons are most reliable with .ico, especially in dev Electron runs.
        return getExistingImagePath(APP_WINDOWS_ICON_PATH, APP_ICON_PATH);
    }
    return getExistingImagePath(APP_ICON_PATH, APP_WINDOWS_ICON_PATH);
}

function getTrayIconPath() {
    return getExistingImagePath(APP_TRAY_ICON_PATH, APP_ICON_PATH);
}

app.setName('AILIS');
const taskInteractionPreview = process.env.AILIS_TASK_INTERACTION_PREVIEW === '1' && !app.isPackaged;
const taskInteractionPreviewRoot = path.resolve(__dirname, '..', 'tmp', 'task-interaction-profile');
if (taskInteractionPreview) {
    // Development preview never loads the user's live desktop settings/history.
    const profile = path.join(taskInteractionPreviewRoot, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);
}
// Optional headless world transport: use this source's unified Agent, settings and stores.
const worldServiceOnly = process.env.AILIS_WORLD_SERVICE_ONLY === '1';
if (worldServiceOnly && !taskInteractionPreview && process.env.AILIS_SHARED_USER_DATA_DIR) {
    app.setPath('userData', path.resolve(process.env.AILIS_SHARED_USER_DATA_DIR));
}
app.setAppUserModelId('com.ailis.desktop');

let petWindow = null;
let quickControls = null;
let liveChip = null;
let chatWindow = null;
let controlWindow = null;
let controlWindowLoadPromise = null;
let agentLabWindow = null;
let agentLabWindowLoadPromise = null;
let tray = null;
let isQuitting = false;
let desktopState = null;
let desktopASRManager = null;
let voiceRuntimeBootstrap = null;
let vllmLocalDeployer = null;
let ollamaLocalRuntime = null;

let runtimeAssetManager = null;
let assistantGateway = null;
let agentRuntimeSupervisor = null;
let ailisGateway = null;
let ailisGatewayStartPromise = null;
let ailisChatHistoryStore = null;
let runtimeComponentsInstallRun = null;
let lastRuntimeComponentsInstallRun = null;
let petDialogueCollapsedBounds = null;
let petDialogueExtraTop = 0;
let petDialogueExtraWidth = 0;
let petWindowLayout = null;
let petMousePassthroughEnabled = false;
let petDragState = null;
let petCursorTrackingTimer = null;
let petCursorTrackingLastSignature = '';
let visionRegionSelectionRequest = null;
const windowPersistTimers = new Map();
const speechModelDownloadTasks = new Map();
const desktopPlatformAdapter = createAILISDesktopPlatformAdapter({
    BrowserWindow,
    desktopCapturer,
    screen,
    icon: getAppIconPath(),
    preloadPath: path.join(__dirname, 'preload.cjs'),
    loadWindowContent
});

if (typeof protocol?.registerSchemesAsPrivileged === 'function') {
    protocol.registerSchemesAsPrivileged([
        {
            scheme: LOCAL_RESOURCE_PROTOCOL,
            privileges: {
                standard: true,
                secure: true,
                supportFetchAPI: true,
                corsEnabled: true,
                stream: true
            }
        },
        {

            scheme: SPEECH_MODEL_PROTOCOL,
            privileges: {
                standard: true,
                secure: true,
                supportFetchAPI: true,
                corsEnabled: true,
                stream: true
            }
        }
    ]);
}

function isDevMode() {
    return Boolean(devServerUrl);
}

function buildRendererUrl(pageName) {
    if (isDevMode()) {
        return `${devServerUrl || DEFAULT_DEV_SERVER_URL}/${pageName}`;
    }
    const unpackedRendererPath = process.resourcesPath
        ? path.join(process.resourcesPath, 'app.asar.unpacked', 'dist', pageName)
        : '';
    if (unpackedRendererPath && fs.existsSync(unpackedRendererPath)) {
        return unpackedRendererPath;
    }
    return path.join(__dirname, '..', 'dist', pageName);
}

function ensureSafePathSegments(rawValue, fieldName) {
    const segments = String(rawValue || '')
        .split('/')
        .map((segment) => segment.trim())
        .filter(Boolean);

    if (!segments.length) {
        throw new Error(`缺少 ${fieldName}`);
    }

    for (const segment of segments) {
        if (
            segment === '.' ||
            segment === '..' ||
            segment.includes('\\') ||
            segment.includes(':')
        ) {
            throw new Error(`${fieldName} 含有非法路径片段`);
        }
    }

    return segments;
}

function resolveSpeechModelFilePath(rootDir, { source, model, revision, filename }) {
    const rootPath = path.resolve(rootDir);
    const targetPath = path.resolve(
        rootPath,
        source,
        ...ensureSafePathSegments(model, 'model'),
        revision,
        ...ensureSafePathSegments(filename, 'filename')
    );

    if (!targetPath.startsWith(rootPath)) {
        throw new Error('语音模型路径越界');
    }

    return targetPath;
}

function getSpeechModelCacheRoot() {
    return path.join(app.getPath('userData'), SPEECH_MODEL_CACHE_DIRNAME);
}

function getVisionCacheRoot() {
    return path.join(app.getPath('userData'), VISION_CACHE_DIRNAME);
}

function getProjectRoot() {
    return path.resolve(__dirname, '..');
}

function readJsonFromCandidates(candidates = []) {
    const errors = [];
    for (const candidate of candidates.filter(Boolean)) {
        try {
            if (!fs.existsSync(candidate)) {
                continue;
            }
            return {
                ok: true,
                path: candidate,
                data: JSON.parse(fs.readFileSync(candidate, 'utf8')),
                error: ''
            };
        } catch (error) {
            errors.push(`${candidate}: ${error?.message || error}`);
        }
    }
    return {
        ok: false,
        path: '',
        data: null,
        error: errors.join('\n')
    };
}

function getRuntimeComponentManifest() {
    const candidates = [
        path.join(app.getAppPath(), 'installer', 'ailis-runtime-components.json'),
        path.join(getProjectRoot(), 'installer', 'ailis-runtime-components.json')
    ];
    const result = readJsonFromCandidates(candidates);
    const components = Array.isArray(result.data?.components) ? result.data.components : [];
    return {
        ok: result.ok && components.length > 0,
        path: result.path,
        schemaVersion: result.data?.schemaVersion || 0,
        product: result.data?.product || 'AILIS',
        installMode: result.data?.installMode || 'deferred-runtime-components',
        components,
        error: result.error
    };
}

function getRuntimeComponentSelection() {
    const candidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'ailis-runtime-components.selected.json') : '',
        app.isPackaged ? path.join(path.dirname(process.execPath), 'resources', 'ailis-runtime-components.selected.json') : '',
        path.join(getProjectRoot(), 'tmp', 'ailis-runtime-components.selected.json')
    ];
    const result = readJsonFromCandidates(candidates);
    const components = result.data?.components && typeof result.data.components === 'object'
        ? result.data.components
        : {};
    const selectedIds = Object.entries(components)
        .filter(([, selected]) => selected === true)
        .map(([id]) => id);

    return {
        ok: result.ok,
        path: result.path,
        source: result.data?.source || '',
        installMode: result.data?.installMode || '',
        components,
        selectedIds,
        error: result.error
    };
}

function normalizeRuntimeComponentIds(ids = []) {
    return [...new Set((Array.isArray(ids) ? ids : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean))];
}

function getRuntimeComponentById(id, manifest = getRuntimeComponentManifest()) {
    return (manifest.components || []).find((component) => component.id === id) || null;
}

function expandRuntimeComponentDependencies(ids = [], manifest = getRuntimeComponentManifest()) {
    const expanded = new Set();
    const visit = (id) => {
        if (!id || expanded.has(id)) {
            return;
        }
        const component = getRuntimeComponentById(id, manifest);
        for (const dependencyId of component?.dependsOn || []) {
            visit(dependencyId);
        }
        expanded.add(id);
    };
    normalizeRuntimeComponentIds(ids).forEach(visit);
    return [...expanded];
}

function resolveRuntimeComponentPackName(component = {}) {
    return String(component.packName || '').replace(/\$\{version\}/g, app.getVersion());
}

function getRuntimePackSearchDirs() {
    return [
        normalizeRuntimePackDir(process.env.AILIS_RUNTIME_PACK_DIR || ''),
        process.resourcesPath ? path.join(process.resourcesPath, 'runtime-packs') : '',
        app.isPackaged ? path.join(path.dirname(process.execPath), 'runtime-packs') : '',
        app.isPackaged ? path.join(path.dirname(process.execPath), 'resources', 'runtime-packs') : '',
        path.join(getProjectRoot(), 'runtime-packs'),
        path.join(getProjectRoot(), 'build-cache', 'runtime-packs')
    ].filter(Boolean);
}

function normalizeRuntimePackDir(value = '') {
    const text = String(value || '').trim();
    return text ? path.resolve(text) : '';
}

function resolveRuntimeComponentPack(component = {}) {
    const packName = resolveRuntimeComponentPackName(component);
    if (!packName) {
        return {
            available: false,
            path: '',
            packName,
            searchDirs: getRuntimePackSearchDirs()
        };
    }
    const searchDirs = getRuntimePackSearchDirs();
    const foundPath = searchDirs
        .map((dir) => path.join(dir, packName))
        .find((candidate) => {
            try {
                return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
            } catch {
                return false;
            }
        }) || '';
    return {
        available: Boolean(foundPath),
        path: foundPath,
        packName,
        searchDirs
    };
}

function resolveRuntimeExtractRoot(component = {}) {
    const extractTo = String(component.extractTo || 'resources').replace(/\\/g, '/').replace(/^\/+/, '');
    if (path.isAbsolute(extractTo)) {
        return extractTo;
    }
    if (extractTo === 'resources' || extractTo.startsWith('resources/')) {
        const rest = extractTo === 'resources' ? '' : extractTo.slice('resources/'.length);
        return app.isPackaged && process.resourcesPath
            ? path.join(process.resourcesPath, rest)
            : path.join(getProjectRoot(), rest);
    }
    return app.isPackaged && process.resourcesPath
        ? path.join(process.resourcesPath, extractTo)
        : path.join(getProjectRoot(), extractTo);
}

function resolveRuntimeComponentInstallRoot(component = {}) {
    const installRoot = String(component.installRoot || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!installRoot) {
        return '';
    }
    if (path.isAbsolute(installRoot)) {
        return installRoot;
    }
    if (installRoot === 'resources' || installRoot.startsWith('resources/')) {
        const rest = installRoot === 'resources' ? '' : installRoot.slice('resources/'.length);
        return app.isPackaged && process.resourcesPath
            ? path.join(process.resourcesPath, rest)
            : path.join(getProjectRoot(), rest);
    }
    return app.isPackaged && process.resourcesPath
        ? path.join(process.resourcesPath, installRoot)
        : path.join(getProjectRoot(), installRoot);
}

function runtimePathExists(targetPath = '') {
    try {
        return Boolean(targetPath && fs.existsSync(targetPath));
    } catch {
        return false;
    }
}

function runRuntimeProcess(command, args = [], options = {}) {
    return new Promise((resolve) => {
        const logs = [];
        const child = spawn(command, args, {
            cwd: options.cwd || getProjectRoot(),
            windowsHide: true,
            shell: false,
            env: {
                ...process.env,
                ...(options.env || {})
            }
        });
        const append = (chunk) => {
            const text = String(chunk || '');
            if (!text) {
                return;
            }
            text.split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
                .forEach((line) => logs.push(line));
            if (logs.length > 160) {
                logs.splice(0, logs.length - 160);
            }
        };
        child.stdout?.on('data', append);
        child.stderr?.on('data', append);
        child.on('error', (error) => {
            resolve({
                ok: false,
                code: -1,
                error: error?.message || String(error),
                logs
            });
        });
        child.on('close', (code) => {
            resolve({
                ok: code === 0,
                code,
                error: code === 0 ? '' : `${command} exited with code ${code}`,
                logs
            });
        });
    });
}

async function extractRuntimePack(component, pack) {
    const extractRoot = resolveRuntimeExtractRoot(component);
    await fsp.mkdir(extractRoot, { recursive: true });
    if (process.platform === 'win32') {
        const script = [
            '$ErrorActionPreference = "Stop"',
            `Expand-Archive -LiteralPath ${JSON.stringify(pack.path)} -DestinationPath ${JSON.stringify(extractRoot)} -Force`
        ].join('; ');
        return await runRuntimeProcess('powershell.exe', [
            '-NoProfile',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            script
        ], {
            cwd: getProjectRoot()
        });
    }
    const unzipResult = await runRuntimeProcess('unzip', ['-o', pack.path, '-d', extractRoot], {
        cwd: getProjectRoot()
    });
    if (unzipResult.ok) {
        return unzipResult;
    }
    return {
        ...unzipResult,
        error: unzipResult.error || 'unzip command failed; install unzip or provide an extracted runtime directory.'
    };
}

function getRuntimeComponentReadiness(component, voiceSummary = getVoiceRuntimeBootstrap().getFastSummary()) {
    const installRoot = resolveRuntimeComponentInstallRoot(component);
    const base = {
        id: component.id,
        title: component.title || component.id,
        kind: component.kind || 'runtime',
        selected: false,
        status: 'missing',
        ready: false,
        detail: component.description || '',
        estimatedUnpackedSize: component.estimatedUnpackedSize || '',
        installRoot,
        installRootExists: runtimePathExists(installRoot)
    };
    if (component.id === 'python-runtime') {
        const ready = Boolean(voiceSummary.preferredPython || base.installRootExists);
        return {
            ...base,
            ready,
            status: ready ? 'ready' : 'missing',
            detail: ready
                ? `Python 运行时可用：${voiceSummary.preferredPython || installRoot}`
                : '缺少 AILIS 私有 Python runtime。'
        };
    }
    if (component.id === 'cosyvoice3-runtime') {
        const ready = Boolean(voiceSummary.cosyVoice3?.ok);
        const partial = Boolean(voiceSummary.cosyVoice3?.sourceExists || voiceSummary.cosyVoice3?.modelExists || base.installRootExists);
        return {
            ...base,
            ready,
            status: ready ? 'ready' : partial ? 'partial' : 'missing',
            detail: ready
                ? 'CosyVoice3 已通过本地合成验证。'
                : partial
                    ? 'CosyVoice3 文件部分存在，需要继续诊断或验证。'
                    : '缺少 CosyVoice3 源码、依赖或模型。'
        };
    }
    if (component.id === 'asr-runtime') {
        const ready = Boolean(voiceSummary.asr?.ok);
        const partial = Boolean(voiceSummary.asr?.modelCached || base.installRootExists);
        return {
            ...base,
            ready,
            status: ready ? 'ready' : partial ? 'partial' : 'missing',
            detail: ready
                ? '本地 ASR 已通过模型加载验证。'
                : partial
                    ? 'ASR 模型或运行时部分存在，需要继续验证。'
                    : '缺少本地 ASR runtime 或模型缓存。'
        };
    }
    if (component.id === 'web-runtime') {
        const manifestPath = installRoot ? path.join(installRoot, 'manifest.json') : '';
        const ready = runtimePathExists(manifestPath) || base.installRootExists;
        return {
            ...base,
            ready,
            status: ready ? 'ready' : 'missing',
            detail: ready
                ? `Web/Search runtime 已存在：${manifestPath || installRoot}`
                : '缺少 AILIS Web/Search 本地运行时。'
        };
    }
    return base;
}

function getRuntimeComponentsState() {
    const manifest = getRuntimeComponentManifest();
    const selection = getRuntimeComponentSelection();
    const selectedIds = selection.selectedIds || [];
    const expandedSelectedIds = expandRuntimeComponentDependencies(selectedIds, manifest);
    const voiceSummary = getVoiceRuntimeBootstrap().getFastSummary();
    const components = (manifest.components || []).map((component) => {
        const pack = resolveRuntimeComponentPack(component);
        return {
            ...getRuntimeComponentReadiness(component, voiceSummary),
            selected: selectedIds.includes(component.id),
            selectedByDependency: !selectedIds.includes(component.id) && expandedSelectedIds.includes(component.id),
            dependsOn: component.dependsOn || [],
            pack
        };
    });
    return {
        manifest,
        selection,
        components,
        selectedIds,
        expandedSelectedIds,
        hasInstallerSelection: Boolean(selection.ok),
        installRun: runtimeComponentsInstallRun || lastRuntimeComponentsInstallRun || null
    };
}

function getGatewayWorkspaceRoot() {
    if (taskInteractionPreview) {
        const workspace = path.join(taskInteractionPreviewRoot, 'workspace');
        fs.mkdirSync(workspace, { recursive: true });
        return workspace;
    }
    if (app.isPackaged) {
        return path.join(app.getPath('userData'), 'workspace');
    }
    return getProjectRoot();
}

function getDefaultAILISStateDir() {
    if (app.isPackaged) {
        return path.join(app.getPath('userData'), AILIS_STATE_DIRNAME);
    }
    return path.join(getProjectRoot(), AILIS_STATE_DIRNAME);
}

function resolveAILISStateDir(value = '') {
    const normalized = normalizeAILISStateDir(value || DEFAULT_AILIS_STATE_DIR);
    if (!normalized) {
        return getDefaultAILISStateDir();
    }
    const relativeBaseDir = app.isPackaged ? app.getPath('userData') : getProjectRoot();
    return path.isAbsolute(normalized)
        ? path.resolve(normalized)
        : path.resolve(relativeBaseDir, normalized);
}

function getPersistedAILISStateDir() {
    if (taskInteractionPreview) return path.join(taskInteractionPreviewRoot, 'state');
    if (worldServiceOnly && process.env.AILIS_WORLD_SERVICE_STATE_DIR) {
        return path.resolve(process.env.AILIS_WORLD_SERVICE_STATE_DIR);
    }
    return resolveAILISStateDir(desktopState?.preferences?.ailisStateDir);
}

function ensureAILISChatHistoryStore() {
    const rootDir = path.join(getPersistedAILISStateDir(), 'chat-history');
    if (!ailisChatHistoryStore || ailisChatHistoryStore.rootDir !== path.resolve(rootDir)) {
        ailisChatHistoryStore = new AILISChatHistoryStore({ rootDir });
    }
    return ailisChatHistoryStore;
}

function getDefaultVoiceRuntimeRoot() {
    const packagedCandidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'models', 'voice-runtime') : '',
        app.isPackaged ? path.join(path.dirname(process.execPath), 'resources', 'models', 'voice-runtime') : ''
    ].filter(Boolean);
    const packagedRuntimeRoot = packagedCandidates.find((candidate) => {
        try {
            return Boolean(candidate && fs.existsSync(candidate) && fs.statSync(candidate).isDirectory());
        } catch {
            return false;
        }
    });
    if (packagedRuntimeRoot) {
        return packagedRuntimeRoot;
    }
    if (app.isPackaged) {
        return path.join(app.getPath('userData'), 'local-runtimes');
    }
    return path.join(getProjectRoot(), 'models', 'voice-runtime');
}

function resolveVoiceRuntimeRoot(value = '') {
    const normalized = normalizeVoiceRuntimeRoot(value);
    if (!normalized) {
        return getDefaultVoiceRuntimeRoot();
    }
    const relativeBaseDir = app.isPackaged ? app.getPath('userData') : getProjectRoot();
    return path.isAbsolute(normalized)
        ? path.resolve(normalized)
        : path.resolve(relativeBaseDir, normalized);
}

function getPersistedVoiceRuntimeRoot() {
    return resolveVoiceRuntimeRoot(desktopState?.preferences?.voiceRuntimeRoot);
}

function getVoiceRuntimeBootstrap() {
    if (!voiceRuntimeBootstrap) {
        voiceRuntimeBootstrap = new VoiceRuntimeBootstrap({
            projectRoot: getProjectRoot(),
            userDataPath: app.getPath('userData'),
            appDataPath: app.getPath('appData'),
            runtimeRoot: getPersistedVoiceRuntimeRoot(),
            platform: process.platform
        });
    }
    return voiceRuntimeBootstrap;
}

function configureCosyVoice3Runtime() {
    const runtime = getVoiceRuntimeBootstrap();
    const paths = runtime.getPaths();
    configureCosyVoice3TTS({
        projectRoot: getProjectRoot(),
        userDataPath: app.getPath('userData'),
        voiceRuntimeRoot: paths.localRuntimeRoot,
        cosyVoiceRoot: paths.cosyVoiceRoot,
        cosyVoice3ModelDir: paths.cosyVoice3ModelDir,
        pythonPath: ''
    });
}

function getVllmLocalDeployer() {
    if (!vllmLocalDeployer) {
        vllmLocalDeployer = new VllmLocalDeployer({
            projectRoot: getProjectRoot(),
            platform: process.platform
        });
    }
    return vllmLocalDeployer;
}

function getOllamaLocalRuntime() {
    if (!ollamaLocalRuntime) {
        ollamaLocalRuntime = new OllamaLocalRuntime({
            platform: process.platform
        });
    }
    return ollamaLocalRuntime;
}

function getOllamaRuntimeBusyResult(settings = {}) {
    if (normalizeLlmProvider(settings.provider || settings.llmProvider) !== 'ollama') {
        return null;
    }
    const runtime = getOllamaLocalRuntime().getStatus();
    if (!runtime?.running) {
        return null;
    }
    const phaseLabels = {
        diagnosing: '诊断环境',
        preparing: '准备运行时',
        starting_service: '启动服务',
        pulling: '下载模型',
        importing: '导入本地模型',
        verifying: '验证推理',
        switching_backend: '切换 GPU 后端'
    };
    const phase = phaseLabels[runtime.phase] || '配置本地模型';
    return {
        ok: false,
        provider: 'ollama',
        code: 'local_runtime_busy',
        status: 'local_runtime_busy',
        error: `Ollama 本地模型正在${phase}，请等部署完成后再开始对话。`,
        runtimeSetup: {
            status: runtime.status,
            phase: runtime.phase,
            modelId: runtime.modelId,
            baseUrl: runtime.baseUrl
        }
    };
}


function getRuntimeAssetManager() {
    if (!runtimeAssetManager) {
        runtimeAssetManager = new RuntimeAssetManager({
            projectRoot: getProjectRoot()
        });
    }
    return runtimeAssetManager;
}

async function bootstrapVoiceRuntime(payload = {}) {
    const result = await getVoiceRuntimeBootstrap().bootstrap(payload || {});
    if (result.ok) desktopASRManager?.close();
    configureCosyVoice3Runtime();
    return result;
}

function getVoiceBootstrapStepIdsForRuntimeComponents(componentIds = []) {
    const ids = new Set(normalizeRuntimeComponentIds(componentIds));
    const stepIds = new Set();
    if (ids.has('python-runtime') || ids.has('cosyvoice3-runtime') || ids.has('asr-runtime')) {
        stepIds.add('install_portable_python');
    }
    if (ids.has('cosyvoice3-runtime') || ids.has('asr-runtime')) {
        stepIds.add('install_voice_python_packages');
    }
    if (ids.has('cosyvoice3-runtime')) {
        stepIds.add('install_cosyvoice_source');
        stepIds.add('install_cosyvoice3_model');
        stepIds.add('verify_cosyvoice3_runtime');
    }
    if (ids.has('asr-runtime')) {
        stepIds.add('install_asr_model');
        stepIds.add('verify_asr_runtime');
    }
    return [...stepIds];
}

async function bootstrapVoiceRuntimeComponentSteps(componentIds = [], run) {
    const targetStepIds = getVoiceBootstrapStepIdsForRuntimeComponents(componentIds);
    const completed = new Set();
    const results = [];
    for (let pass = 0; pass < 4; pass += 1) {
        const snapshot = getVoiceRuntimeBootstrap().diagnose();
        const runnableIds = (snapshot.installPlan?.steps || [])
            .filter((step) => targetStepIds.includes(step.id) && !completed.has(step.id))
            .map((step) => step.id);
        if (!runnableIds.length) {
            break;
        }
        run.logs.push(`语音运行时安装 pass ${pass + 1}：${runnableIds.join(', ')}`);
        const result = await bootstrapVoiceRuntime({
            allowNetwork: true,
            includeOptional: false,
            stepIds: runnableIds
        });
        results.push(result);
        for (const step of result.steps || []) {
            if (step.status === 'completed' || step.status === 'skipped') {
                completed.add(step.id);
            }
            for (const entry of step.logs || []) {
                const text = String(entry.text || '').trim();
                if (text) {
                    run.logs.push(text);
                }
            }
            if (step.error) {
                run.logs.push(`${step.title || step.id}：${step.error}`);
            }
        }
        if (!result.ok && result.status !== 'completed_with_warnings') {
            return result;
        }
    }
    return results[results.length - 1] || {
        ok: true,
        status: 'completed',
        message: '选中的语音运行时组件已经就绪或没有需要执行的步骤。'
    };
}

async function installRuntimeComponents(payload = {}) {
    if (runtimeComponentsInstallRun?.status === 'running') {
        return {
            ...runtimeComponentsInstallRun,
            ok: false,
            error: 'runtime_components_install_already_running'
        };
    }
    const manifest = getRuntimeComponentManifest();
    const selection = getRuntimeComponentSelection();
    const requestedIds = normalizeRuntimeComponentIds(payload.componentIds || payload.components || []);
    const selectedIds = requestedIds.length ? requestedIds : normalizeRuntimeComponentIds(selection.selectedIds || []);
    const expandedIds = expandRuntimeComponentDependencies(selectedIds, manifest);
    const run = {
        id: `runtime-components-install-${Date.now()}`,
        ok: false,
        status: 'running',
        startedAt: new Date().toISOString(),
        requestedIds: selectedIds,
        expandedIds,
        steps: [],
        logs: []
    };
    runtimeComponentsInstallRun = run;
    lastRuntimeComponentsInstallRun = run;

    const finish = (ok, status = ok ? 'completed' : 'failed', error = '') => {
        run.ok = ok;
        run.status = status;
        run.error = error;
        run.finishedAt = new Date().toISOString();
        runtimeComponentsInstallRun = null;
        lastRuntimeComponentsInstallRun = run;
        return run;
    };

    try {
        if (!expandedIds.length) {
            return finish(true, 'completed', '');
        }
        const voiceIds = [];
        for (const id of expandedIds) {
            const component = getRuntimeComponentById(id, manifest);
            if (!component) {
                run.steps.push({ id, status: 'skipped', title: id, detail: 'manifest 中不存在该组件。' });
                continue;
            }
            const pack = resolveRuntimeComponentPack(component);
            const readinessBefore = getRuntimeComponentReadiness(component);
            if (readinessBefore.ready) {
                run.steps.push({
                    id,
                    title: component.title || id,
                    status: 'skipped',
                    detail: '组件已经就绪。'
                });
                continue;
            }
            if (pack.available) {
                const step = {
                    id,
                    title: `导入 ${component.title || id}`,
                    status: 'running',
                    packPath: pack.path,
                    installRoot: resolveRuntimeComponentInstallRoot(component),
                    startedAt: new Date().toISOString(),
                    logs: []
                };
                run.steps.push(step);
                run.logs.push(`导入 runtime pack：${pack.path}`);
                const result = await extractRuntimePack(component, pack);
                step.logs = result.logs || [];
                step.finishedAt = new Date().toISOString();
                if (!result.ok) {
                    step.status = 'failed';
                    step.error = result.error || 'runtime pack 解压失败。';
                    return finish(false, 'failed', step.error);
                }
                step.status = 'completed';
                continue;
            }
            if (['python-runtime', 'cosyvoice3-runtime', 'asr-runtime'].includes(id)) {
                voiceIds.push(id);
                run.steps.push({
                    id,
                    title: component.title || id,
                    status: 'queued',
                    detail: '未找到离线 runtime pack，将交给 Voice Runtime Installer 自动安装。'
                });
                continue;
            }
            const packName = resolveRuntimeComponentPackName(component);
            const error = `缺少 ${component.title || id} 的 runtime pack：${packName}。请把 runtime-packs 目录放在安装器旁边，或放到 ${process.resourcesPath || 'resources'}/runtime-packs。`;
            run.steps.push({
                id,
                title: component.title || id,
                status: 'failed',
                error,
                searched: pack.searchDirs
            });
            return finish(false, 'failed', error);
        }

        if (voiceIds.length) {
            const step = {
                id: 'voice-runtime-bootstrap',
                title: '自动安装选中的语音运行时组件',
                status: 'running',
                componentIds: voiceIds,
                startedAt: new Date().toISOString(),
                logs: []
            };
            run.steps.push(step);
            const result = await bootstrapVoiceRuntimeComponentSteps(voiceIds, run);
            step.status = result.ok || result.status === 'completed_with_warnings'
                ? 'completed'
                : 'failed';
            step.finishedAt = new Date().toISOString();
            step.resultStatus = result.status;
            step.error = result.ok ? '' : result.error || '语音运行时安装未完全通过。';
            step.logs = run.logs.slice(-80);
            if (!result.ok && result.status !== 'completed_with_warnings') {
                return finish(false, 'failed', step.error);
            }
        }

        configureCosyVoice3Runtime();
        const finalState = getRuntimeComponentsState();
        const unresolved = finalState.components.filter((component) =>
            expandedIds.includes(component.id) &&
            !component.ready &&
            component.id !== 'python-runtime'
        );
        if (unresolved.length) {
            run.unresolved = unresolved.map((component) => ({
                id: component.id,
                title: component.title,
                status: component.status,
                detail: component.detail
            }));
            return finish(false, 'completed_with_warnings', '部分组件已安装，但仍需要重新检查或完成验证。');
        }
        return finish(true);
    } catch (error) {
        return finish(false, 'failed', error?.message || String(error));
    }
}

function getVisionSnapshotLabel(target) {
    if (target === 'region') {
        return '矩形截图';
    }
    if (target === 'active-window') {
        return '当前窗口截图';
    }
    if (target === 'screen') {
        return '屏幕截图';
    }
    if (target === 'pet-window') {
        return '桌宠窗口截图';
    }
    if (target === 'control-window') {
        return '控制面板截图';
    }
    return '聊天窗口截图';
}

function resizeVisionImageForModel(image) {
    const size = image.getSize();
    const maxEdge = Math.max(size.width || 0, size.height || 0);
    if (!maxEdge || maxEdge <= VISION_MODEL_MAX_EDGE) {
        return image;
    }

    const scale = VISION_MODEL_MAX_EDGE / maxEdge;
    return image.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
        quality: 'best'
    });
}

function imageToJpegDataUrl(image, quality = VISION_MODEL_JPEG_QUALITY) {
    return `data:image/jpeg;base64,${image.toJPEG(quality).toString('base64')}`;
}

function normalizeVisionTarget(target) {
    const normalizedTarget = String(target || '').trim().toLowerCase();
    if (['screen', 'region', 'active-window', 'chat-window', 'pet-window', 'control-window'].includes(normalizedTarget)) {
        return normalizedTarget;
    }
    if (['active', 'window', 'current-window'].includes(normalizedTarget)) {
        return 'active-window';
    }
    return 'chat-window';
}

function normalizeChatFilePath(value = '') {
    const filePath = String(value || '').trim();
    if (!filePath) {
        return '';
    }
    return path.resolve(filePath);
}

function formatChatFileBytes(bytes) {
    const numericValue = Number(bytes);
    if (!Number.isFinite(numericValue) || numericValue < 0) {
        return '';
    }
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = numericValue;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }
    return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function inferChatFileMimeType(filePath) {
    const extension = path.extname(filePath).toLowerCase();
    const mimeTypes = {
        '.txt': 'text/plain',
        '.md': 'text/markdown',
        '.markdown': 'text/markdown',
        '.json': 'application/json',
        '.jsonl': 'application/x-ndjson',
        '.csv': 'text/csv',
        '.tsv': 'text/tab-separated-values',
        '.yaml': 'application/yaml',
        '.yml': 'application/yaml',
        '.toml': 'application/toml',
        '.xml': 'application/xml',
        '.html': 'text/html',
        '.htm': 'text/html',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.cjs': 'text/javascript',
        '.ts': 'text/typescript',
        '.tsx': 'text/typescript',
        '.jsx': 'text/javascript',
        '.py': 'text/x-python',
        '.java': 'text/x-java-source',
        '.c': 'text/x-c',
        '.cpp': 'text/x-c++',
        '.h': 'text/x-c',
        '.hpp': 'text/x-c++',
        '.cs': 'text/x-csharp',
        '.go': 'text/x-go',
        '.rs': 'text/x-rust',
        '.php': 'text/x-php',
        '.rb': 'text/x-ruby',
        '.sh': 'text/x-shellscript',
        '.ps1': 'text/x-powershell',
        '.bat': 'application/x-bat',
        '.css': 'text/css',
        '.scss': 'text/x-scss',
        '.less': 'text/x-less',
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.mp4': 'video/mp4',
        '.zip': 'application/zip'
    };
    return mimeTypes[extension] || '';
}

async function describeChatFilePath(rawPath) {
    const filePath = normalizeChatFilePath(rawPath);
    if (!filePath) {
        return {
            ok: false,
            path: '',
            error: 'empty_path'
        };
    }
    let stat;
    try {
        stat = await fsp.lstat(filePath);
    } catch (error) {
        return {
            ok: false,
            path: filePath,
            error: error?.code === 'ENOENT' ? 'not_found' : (error?.message || String(error))
        };
    }

    const kind = stat.isDirectory()
        ? 'directory'
        : stat.isFile()
            ? 'file'
            : stat.isSymbolicLink()
                ? 'symlink'
                : 'other';
    if (!['file', 'directory'].includes(kind)) {
        return {
            ok: false,
            path: filePath,
            error: `unsupported_${kind}`
        };
    }

    const name = path.basename(filePath) || filePath;
    const extension = stat.isFile() ? path.extname(filePath).toLowerCase() : '';
    return {
        ok: true,
        type: 'file',
        id: `file-${Buffer.from(filePath).toString('base64url').slice(0, 72)}`,
        source: 'local-file',
        label: name,
        name,
        path: filePath,
        kind,
        extension,
        mimeType: stat.isFile() ? inferChatFileMimeType(filePath) : '',
        size: stat.isFile() ? stat.size : 0,
        sizeText: stat.isFile() ? formatChatFileBytes(stat.size) : '文件夹',
        createdAt: stat.birthtime ? stat.birthtime.toISOString() : '',
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : ''
    };
}

async function describeChatFilePaths(rawPaths = []) {
    const paths = Array.isArray(rawPaths) ? rawPaths : [];
    const uniquePaths = [];
    const seen = new Set();
    for (const rawPath of paths) {
        const filePath = normalizeChatFilePath(rawPath);
        const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
        if (filePath && !seen.has(key)) {
            uniquePaths.push(filePath);
            seen.add(key);
        }
        if (uniquePaths.length >= CHAT_FILE_ATTACHMENT_LIMIT) {
            break;
        }
    }

    const described = await Promise.all(uniquePaths.map(describeChatFilePath));
    const files = described.filter((entry) => entry.ok);
    const skipped = described
        .filter((entry) => !entry.ok)
        .map((entry) => ({
            path: entry.path || '',
            error: entry.error || 'unknown'
        }));
    return {
        ok: true,
        files,
        skipped,
        limit: CHAT_FILE_ATTACHMENT_LIMIT,
        truncated: paths.length > uniquePaths.length
    };
}

async function cleanupVisionCache(cacheRoot) {
    try {
        const entries = await fsp.readdir(cacheRoot, { withFileTypes: true });
        const files = await Promise.all(
            entries
                .filter((entry) => entry.isFile() && /\.png$/i.test(entry.name))
                .map(async (entry) => {
                    const filePath = path.join(cacheRoot, entry.name);
                    const stat = await fsp.stat(filePath);
                    return {
                        filePath,
                        mtimeMs: stat.mtimeMs
                    };
                })
        );
        files
            .sort((a, b) => b.mtimeMs - a.mtimeMs)
            .slice(VISION_CACHE_MAX_FILES)
            .forEach((file) => {
                void fsp.unlink(file.filePath).catch(() => {});
            });
    } catch {
        // Cache cleanup is best effort.
    }
}

async function persistVisionSnapshot(image, target) {
    const cacheRoot = getVisionCacheRoot();
    await fsp.mkdir(cacheRoot, { recursive: true });
    const id = `vision-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const filePath = path.join(cacheRoot, `${id}.png`);
    const thumbnailPath = path.join(cacheRoot, `${id}.thumb.png`);
    const png = image.toPNG();
    await fsp.writeFile(filePath, png);
    void cleanupVisionCache(cacheRoot);

    const size = image.getSize();
    const modelImage = resizeVisionImageForModel(image);
    const modelSize = modelImage.getSize();
    const thumbnailWidth = Math.min(420, Math.max(1, size.width || 420));
    const thumbnail = image.resize({
        width: thumbnailWidth,
        quality: 'good'
    });
    await fsp.writeFile(thumbnailPath, thumbnail.toPNG());

    return {
        type: 'vision',
        id,
        source: target,
        label: getVisionSnapshotLabel(target),
        imagePath: filePath,
        thumbnailPath,
        dataUrl: imageToJpegDataUrl(modelImage),
        thumbnailDataUrl: thumbnail.toDataURL(),
        mimeType: 'image/jpeg',
        width: modelSize.width,
        height: modelSize.height,
        originalWidth: size.width,
        originalHeight: size.height,
        createdAt: new Date().toISOString()
    };
}

async function captureWindowSnapshot(target, sourceWindow) {
    let targetWindow = sourceWindow;
    if (target === 'active-window') {
        targetWindow = BrowserWindow.getFocusedWindow() || chatWindow || sourceWindow;
    } else if (target === 'pet-window') {
        targetWindow = petWindow;
    } else if (target === 'control-window') {
        targetWindow = controlWindow;
    } else if (target === 'chat-window') {
        targetWindow = chatWindow || sourceWindow;
    }

    if (!targetWindow || targetWindow.isDestroyed()) {
        throw new Error('要截图的窗口还没有打开。');
    }

    return await desktopPlatformAdapter.captureWindowSnapshot({
        targetWindow,
        emptyMessage: '窗口截图为空。'
    });
}

async function captureScreenSnapshot(display = desktopPlatformAdapter.getPrimaryDisplay()) {
    return await desktopPlatformAdapter.captureScreenSnapshot(display);
}

function destroyVisionRegionWindow(request) {
    const targetWindow = request?.window;
    if (targetWindow && !targetWindow.isDestroyed()) {
        targetWindow.destroy();
    }
}

function completeVisionRegionSelection(event, selection) {
    const request = visionRegionSelectionRequest;
    const sourceWindow = BrowserWindow.fromWebContents(event.sender);
    if (!request || request.window !== sourceWindow) {
        return;
    }

    visionRegionSelectionRequest = null;
    request.resolve(selection || {});
    destroyVisionRegionWindow(request);
}

function cancelVisionRegionSelection(event) {
    const request = visionRegionSelectionRequest;
    const sourceWindow = event ? BrowserWindow.fromWebContents(event.sender) : request?.window;
    if (!request || (sourceWindow && request.window !== sourceWindow)) {
        return;
    }

    visionRegionSelectionRequest = null;
    request.reject(new Error('已取消矩形截图。'));
    destroyVisionRegionWindow(request);
}

function requestVisionRegionSelection(display) {
    if (visionRegionSelectionRequest) {
        throw new Error('已有一个矩形截图正在进行。');
    }

    const selectionWindow = desktopPlatformAdapter.createRegionSelectionWindow(display, {
        title: 'AILIS Region Capture'
    });

    const request = {};
    const selectionPromise = new Promise((resolve, reject) => {
        Object.assign(request, {
            window: selectionWindow,
            resolve,
            reject
        });
    });

    visionRegionSelectionRequest = request;
    selectionWindow.once('closed', () => {
        if (visionRegionSelectionRequest !== request) {
            return;
        }
        visionRegionSelectionRequest = null;
        request.reject(new Error('已取消矩形截图。'));
    });

    void desktopPlatformAdapter.showRegionSelectionWindow(selectionWindow, 'vision-region.html')
        .catch((error) => {
            if (visionRegionSelectionRequest === request) {
                visionRegionSelectionRequest = null;
                request.reject(error);
            }
            destroyVisionRegionWindow(request);
        });

    return selectionPromise;
}

async function captureRegionSnapshot() {
    return await desktopPlatformAdapter.captureRegionSnapshot({
        display: desktopPlatformAdapter.getPrimaryDisplay(),
        requestSelection: requestVisionRegionSelection,
        minSize: VISION_REGION_MIN_SIZE_DIP
    });
}

async function captureVisionSnapshot(event, payload = {}) {
    const target = normalizeVisionTarget(payload.target || payload.source);
    const sourceWindow = BrowserWindow.fromWebContents(event.sender);
    const image = target === 'region'
        ? await captureRegionSnapshot()
        : target === 'screen'
        ? await captureScreenSnapshot()
        : await captureWindowSnapshot(target, sourceWindow);

    return {
        ok: true,
        snapshot: await persistVisionSnapshot(image, target)
    };
}

async function captureVisionSnapshotForTool(payload = {}) {
    const target = normalizeVisionTarget(payload.target || payload.source);
    const image = target === 'region'
        ? await captureRegionSnapshot()
        : target === 'screen'
        ? await captureScreenSnapshot()
        : await captureWindowSnapshot(target, BrowserWindow.getFocusedWindow() || chatWindow || petWindow);

    return await persistVisionSnapshot(image, target);
}

function getBundledSpeechModelRoots() {
    return [
        path.join(process.resourcesPath, 'speech-models'),
        path.join(app.getAppPath(), 'Resources', 'speech-models'),
        path.join(app.getAppPath(), 'dist', 'Resources', 'speech-models')
    ];
}

function guessSpeechModelMimeType(filename) {
    const ext = path.extname(filename).toLowerCase();

    if (ext === '.json') {
        return 'application/json; charset=utf-8';
    }
    if (ext === '.txt') {
        return 'text/plain; charset=utf-8';
    }
    if (ext === '.wasm') {
        return 'application/wasm';
    }
    if (ext === '.js' || ext === '.mjs') {
        return 'text/javascript; charset=utf-8';
    }
    return 'application/octet-stream';
}

function getSpeechAssetVariants(asset) {
    const orderedSources = [asset.source, ...Object.keys(SPEECH_MODEL_REMOTE_HOSTS)]
        .filter(Boolean)
        .filter((source, index, items) => items.indexOf(source) === index);

    return orderedSources.map((source) => ({
        ...asset,
        source
    }));
}

async function createFileResponse(filePath, stat) {
    stat ??= await fsp.stat(filePath);
    const stream = fs.createReadStream(filePath, stat.size ? {
        highWaterMark: Math.min(stat.size, 1024 * 1024), end: stat.size - 1
    } : {});
    // No Buffer -> Uint8Array copy in the Readable.toWeb adapter.
    const body = ReadableStream.from(stream);
    return new Response(body, {
        headers: {
            'content-type': guessSpeechModelMimeType(filePath),
            'content-length': String(stat.size)
        }
    });
}

function isPathInsideRoot(candidatePath, rootPath) {
    const relativePath = path.relative(rootPath, candidatePath);
    return relativePath === '' || (
        Boolean(relativePath) &&
        !relativePath.startsWith('..') &&
        !path.isAbsolute(relativePath)
    );
}

function getLocalResourceRoots() {
    const appRoot = path.resolve(__dirname, '..');
    return [
        !app.isPackaged && devServerUrl ? path.join(appRoot, '.ailis-runtime', 'r12-dev', 'Resources') : '',
        path.join(appRoot, 'Resources'),
        path.join(appRoot, 'dist', 'Resources'),
        process.resourcesPath ? path.join(process.resourcesPath, 'Resources') : ''
    ]
        .filter(Boolean)
        .map((rootPath) => path.resolve(rootPath))
        .filter((rootPath, index, roots) => roots.indexOf(rootPath) === index);
}

async function localResourceResponse(requestUrl) {
    const targetUrl = new URL(requestUrl);
    const rawPath = decodeURIComponent([
        targetUrl.hostname || '',
        targetUrl.pathname || ''
    ].join('/'))
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
        .replace(/^\/+/, '')
        .trim();

    if (!rawPath || rawPath.includes('\0')) {
        throw new Error('缺少本地资源路径');
    }

    const relativePath = rawPath
        .replace(/^resources\//i, '')
        .replace(/^\/+/, '');
    const roots = getLocalResourceRoots();

    for (const rootPath of roots) {
        const candidatePath = path.resolve(rootPath, relativePath);
        if (!isPathInsideRoot(candidatePath, rootPath)) {
            continue;
        }
        try {
            const stat = await fsp.stat(candidatePath);
            if (stat.isFile()) return createFileResponse(candidatePath, stat);
        } catch (error) {
            if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
        }
    }

    throw new Error(`本地资源不存在：${rawPath}`);
}

async function handleLocalResourceProtocol(request) {
    try {
        return await localResourceResponse(request.url);
    } catch (error) {
        return new Response(String(error.message || error), {
            status: 404,
            headers: {
                'content-type': 'text/plain; charset=utf-8'
            }
        });
    }
}


async function findBundledSpeechModelFile(asset) {
    for (const rootDir of getBundledSpeechModelRoots()) {
        for (const variant of getSpeechAssetVariants(asset)) {
            const candidatePath = resolveSpeechModelFilePath(rootDir, variant);
            if (fs.existsSync(candidatePath)) {
                return candidatePath;
            }
        }
    }

    return null;
}

function buildSpeechModelRemoteUrl({ source, model, revision, filename }) {
    const host = SPEECH_MODEL_REMOTE_HOSTS[source];
    if (!host) {
        throw new Error(`不支持的语音模型源：${source}`);
    }

    return new URL(
        `${model}/resolve/${encodeURIComponent(revision)}/${filename}`,
        host
    ).toString();
}

async function downloadSpeechModelAsset(asset) {
    const cachePath = resolveSpeechModelFilePath(getSpeechModelCacheRoot(), asset);
    const existingTask = speechModelDownloadTasks.get(cachePath);
    if (existingTask) {
        return existingTask;
    }

    const task = (async () => {
        if (fs.existsSync(cachePath)) {
            return createFileResponse(cachePath);
        }

        const remoteUrl = buildSpeechModelRemoteUrl(asset);
        const response = await fetch(remoteUrl);
        if (!response.ok) {
            return response;
        }

        const responseBuffer = Buffer.from(await response.arrayBuffer());
        await fsp.mkdir(path.dirname(cachePath), { recursive: true });
        await fsp.writeFile(cachePath, responseBuffer);

        return new Response(responseBuffer, {
            headers: {
                'content-type': response.headers.get('content-type') || guessSpeechModelMimeType(cachePath),
                'content-length': String(responseBuffer.byteLength)
            }
        });
    })();

    speechModelDownloadTasks.set(cachePath, task);
    try {
        return await task;
    } finally {
        speechModelDownloadTasks.delete(cachePath);
    }
}

async function downloadSpeechModelAssetWithFallback(asset) {
    const variants = getSpeechAssetVariants(asset);
    let lastResponse = null;
    let lastError = null;

    for (const variant of variants) {
        try {
            const response = await downloadSpeechModelAsset(variant);
            if (response.ok || variant.source === variants[variants.length - 1]?.source) {
                return response;
            }
            lastResponse = response;
        } catch (error) {
            lastError = error;
        }
    }

    if (lastResponse) {
        return lastResponse;
    }

    throw lastError || new Error('语音模型资源下载失败');
}

function parseSpeechModelAssetFromUrl(targetUrl) {
    const queryAsset = {
        source: targetUrl.searchParams.get('source') || '',
        model: targetUrl.searchParams.get('model') || '',
        revision: targetUrl.searchParams.get('revision') || 'main',
        filename: targetUrl.searchParams.get('filename') || ''
    };

    if (queryAsset.model && queryAsset.filename) {
        return {
            ...queryAsset,
            source: queryAsset.source || 'modelscope'
        };
    }

    const source = targetUrl.hostname || queryAsset.source || 'modelscope';
    const pathSegments = decodeURIComponent(targetUrl.pathname || '')
        .split('/')
        .map((segment) => segment.trim())
        .filter(Boolean);

    if (pathSegments.length < 3) {
        return {
            ...queryAsset,
            source
        };
    }

    const modelSegments = pathSegments.slice(0, 2);
    let revision = 'main';
    let filenameSegments = pathSegments.slice(2);

    if (pathSegments.length >= 4 && pathSegments[2] === 'main') {
        revision = pathSegments[2];
        filenameSegments = pathSegments.slice(3);
    }

    return {
        source,
        model: modelSegments.join('/'),
        revision,
        filename: filenameSegments.join('/')
    };
}

async function handleSpeechModelProtocol(request) {
    const targetUrl = new URL(request.url);
    const asset = parseSpeechModelAssetFromUrl(targetUrl);

    try {
        for (const variant of getSpeechAssetVariants(asset)) {
            const cachePath = resolveSpeechModelFilePath(getSpeechModelCacheRoot(), variant);
            if (fs.existsSync(cachePath)) {
                return createFileResponse(cachePath);
            }
        }

        const bundledPath = await findBundledSpeechModelFile(asset);
        if (bundledPath) {
            return createFileResponse(bundledPath);
        }

        return downloadSpeechModelAssetWithFallback(asset);
    } catch (error) {
        return new Response(String(error.message || error), {
            status: 500,
            headers: {
                'content-type': 'text/plain; charset=utf-8'
            }
        });
    }
}

function makeTrayIcon() {
    const trayIconPath = getTrayIconPath();
    if (trayIconPath) {
        const image = nativeImage.createFromPath(trayIconPath);
        if (!image.isEmpty()) {
            return image.resize({ width: 16, height: 16 });
        }
    }

    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
            <defs>
                <linearGradient id="ailis-bg" x1="0" x2="1" y1="0" y2="1">
                    <stop offset="0%" stop-color="#e8f6ff"/>
                    <stop offset="100%" stop-color="#ffefe5"/>
                </linearGradient>
            </defs>
            <rect width="64" height="64" rx="16" fill="url(#ailis-bg)"/>
            <circle cx="22" cy="48" r="18" fill="#73b8e5" opacity="0.55"/>
            <text x="50%" y="59%" text-anchor="middle" font-size="28" font-family="Segoe UI, Arial" font-weight="700" fill="#49606d">A</text>
        </svg>
    `;

    return nativeImage
        .createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
        .resize({ width: 16, height: 16 });
}

function clampBoundsToDisplay(bounds, minimumWidth = 320, minimumHeight = 320) {
    return desktopPlatformAdapter.clampBoundsToDisplay(bounds, minimumWidth, minimumHeight);
}

function normalizePetDialogueExtraTop(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return normalizeAvatarDialogueBubbleExtraTop(
            desktopState?.preferences?.avatarDialogueBubbleExtraTop ??
                PET_DIALOGUE_DEFAULT_EXTRA_TOP
        );
    }
    return Math.round(Math.min(
        Math.max(normalizeAvatarDialogueBubbleExtraTop(numericValue), 0),
        PET_DIALOGUE_MAX_EXTRA_TOP
    ));
}

function normalizePetDialogueExtraWidth(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return normalizeAvatarDialogueBubbleExtraWidth(
            desktopState?.preferences?.avatarDialogueBubbleExtraWidth ??
                PET_DIALOGUE_DEFAULT_EXTRA_WIDTH
        );
    }
    return Math.round(Math.min(
        Math.max(normalizeAvatarDialogueBubbleExtraWidth(numericValue), 0),
        PET_DIALOGUE_MAX_EXTRA_WIDTH
    ));
}

function getPetDialogueExpandedLayout(
    baseBounds,
    requestedExtraTop = PET_DIALOGUE_DEFAULT_EXTRA_TOP,
    requestedExtraWidth = PET_DIALOGUE_DEFAULT_EXTRA_WIDTH
) {
    return desktopPlatformAdapter.getExpandedWindowLayout({
        baseBounds,
        requestedExtraTop,
        requestedExtraWidth,
        normalizeExtraTop: normalizePetDialogueExtraTop,
        normalizeExtraWidth: normalizePetDialogueExtraWidth
    });
}

function applyPetWindowLayout(layout, { updateWindow = true } = {}) {
    petWindowLayout = layout;
    petDialogueCollapsedBounds = layout.baseBounds;
    petDialogueExtraTop = layout.extraTop;
    petDialogueExtraWidth = layout.extraWidth;
    desktopState.petWindow.bounds = layout.baseBounds;
    if (!petWindow || petWindow.isDestroyed() || !updateWindow) return;
    // setPosition round-trips the current native bounds and can accumulate
    // DIP rounding errors on Windows. Keep the canonical size, change x/y.
    petWindow.setBounds(layout.expandedBounds);
    // Moving the native window doesn't normally change the layout inside it.
    // Send the first drag sample, then only changes to the viewport/edge clip.
    if (petDragState) {
        const prev = petDragState.lastSentLayout;
        petDragState.lastSentLayout = layout;
        if (prev && prev.extraTop === layout.extraTop &&
            prev.reservedLeft === layout.reservedLeft && prev.reservedRight === layout.reservedRight &&
            prev.baseBounds.width === layout.baseBounds.width && prev.baseBounds.height === layout.baseBounds.height &&
            prev.visibleBounds.left === layout.visibleBounds.left && prev.visibleBounds.right === layout.visibleBounds.right &&
            prev.visibleBounds.top === layout.visibleBounds.top && prev.visibleBounds.bottom === layout.visibleBounds.bottom) return;
    }
    petWindow.webContents.send('ailis:pet-window-layout', layout);
}

// The renderer owns hit testing and the drag threshold. Once captured, follow
// native moves even when Live2D is busy and its pointermove IPC is delayed.
function onPetDragMouse(_event, mouse) {
    if (!petDragState?.moving) return;
    if (mouse.type === 'mouseUp' && mouse.button === 'left') {
        movePetWindow();
        finishPetDrag();
    } else if (mouse.type === 'mouseMove') {
        movePetWindow();
    }
}

function finishPetDrag() {
    if (!petDragState) return;
    petDragState = null;
    if (petWindow && !petWindow.isDestroyed()) updateWindowState('petWindow', petWindow);
}

function movePetWindow(payload = {}) {
    let deltaX = 0;
    let deltaY = 0;
    if (petDragState?.cursor && petDragState?.baseBounds) {
        const cursor = screen.getCursorScreenPoint();
        const last = petDragState.lastCursor;
        if (last && last.x === cursor.x && last.y === cursor.y) return;
        petDragState.lastCursor = cursor;
        deltaX = cursor.x - petDragState.cursor.x;
        deltaY = cursor.y - petDragState.cursor.y;
    } else {
        if (!payload.deltaX && !payload.deltaY) return;
        const rawDeltaX = Number(payload.deltaX || 0);
        const rawDeltaY = Number(payload.deltaY || 0);
        deltaX = Number.isFinite(rawDeltaX) ? rawDeltaX : 0;
        deltaY = Number.isFinite(rawDeltaY) ? rawDeltaY : 0;
    }

    if (petWindowLayout && petDialogueCollapsedBounds) {
        const baseBounds = petDragState?.baseBounds ?? petDialogueCollapsedBounds;
        const movedBaseBounds = {
            ...baseBounds,
            x: Math.round(baseBounds.x + deltaX),
            y: Math.round(baseBounds.y + deltaY)
        };
        const layout = getPetDialogueExpandedLayout(
            movedBaseBounds,
            petDragState?.extraTop ?? petDialogueExtraTop,
            petDragState?.extraWidth ?? petDialogueExtraWidth
        );

        if (
            petDragState?.lastAppliedExpandedBounds &&
            petDragState.lastAppliedExpandedBounds.x === layout.expandedBounds.x &&
            petDragState.lastAppliedExpandedBounds.y === layout.expandedBounds.y &&
            petDragState.lastAppliedExpandedBounds.width === layout.expandedBounds.width &&
            petDragState.lastAppliedExpandedBounds.height === layout.expandedBounds.height
        ) {
            return;
        }
        if (petDragState) {
            petDragState.lastAppliedBounds = { ...layout.baseBounds };
            petDragState.lastAppliedExpandedBounds = { ...layout.expandedBounds };
        }
        applyPetWindowLayout(layout);
        return;
    }

    const bounds = petDragState?.baseBounds
        ? { ...petDragState.baseBounds }
        : petWindow.getBounds();
    const nextBounds = desktopPlatformAdapter.clampPositionToDisplay({
        ...bounds,
        x: Math.round(bounds.x + deltaX),
        y: Math.round(bounds.y + deltaY)
    });

    if (
        petDragState?.lastAppliedBounds &&
        petDragState.lastAppliedBounds.x === nextBounds.x &&
        petDragState.lastAppliedBounds.y === nextBounds.y &&
        petDragState.lastAppliedBounds.width === nextBounds.width &&
        petDragState.lastAppliedBounds.height === nextBounds.height
    ) {
        return;
    }
    if (petDragState) {
        petDragState.lastAppliedBounds = { ...nextBounds };
    }
    petWindow.setBounds(nextBounds);
    desktopState.petWindow.bounds = nextBounds;
    desktopState.petWindow.visible = petWindow.isVisible();
}

function getCurrentPetScale() {
    return normalizePetScale(desktopState?.preferences?.petScale || DEFAULT_PET_SCALE);
}

function canonicalizePetBounds(bounds) {
    return clampBoundsToDisplay(
        resizePetBounds(bounds, getCurrentPetScale()),
        PET_MIN_SIZE.width,
        PET_MIN_SIZE.height
    );
}

function setPetMousePassthrough(enabled, options = {}) {
    if (!petWindow || petWindow.isDestroyed()) {
        return false;
    }

    const nextEnabled = Boolean(enabled);
    if (petMousePassthroughEnabled === nextEnabled && !options.force) {
        return true;
    }

    petMousePassthroughEnabled = nextEnabled;
    return desktopPlatformAdapter.setMousePassthrough(petWindow, nextEnabled, {
        forward: true
    });
}

function stopPetCursorTracking() {
    if (petCursorTrackingTimer) {
        clearInterval(petCursorTrackingTimer);
        petCursorTrackingTimer = null;
    }
    petCursorTrackingLastSignature = '';
}

function startPetCursorTracking() {
    stopPetCursorTracking();
    petCursorTrackingTimer = setInterval(() => {
        if (petDragState?.moving) return;
        if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible()) {
            return;
        }

        const bounds = petWindow.getBounds();
        const cursor = screen.getCursorScreenPoint();
        const inside =
            cursor.x >= bounds.x &&
            cursor.x <= bounds.x + bounds.width &&
            cursor.y >= bounds.y &&
            cursor.y <= bounds.y + bounds.height;

        const clientX = inside ? Math.round(cursor.x - bounds.x) : null;
        const clientY = inside ? Math.round(cursor.y - bounds.y) : null;
        const signature = inside ? `1:${clientX}:${clientY}` : '0';
        if (signature === petCursorTrackingLastSignature) {
            return;
        }
        petCursorTrackingLastSignature = signature;

        petWindow.webContents.send('ailis:pet-cursor-point', {
            inside,
            clientX,
            clientY,
            screenX: cursor.x,
            screenY: cursor.y
        });
    }, PET_CURSOR_TRACK_INTERVAL_MS);
}

function setPetDialogueWindowExpanded(
    expanded,
    requestedExtraTop = PET_DIALOGUE_DEFAULT_EXTRA_TOP,
    requestedExtraWidth = PET_DIALOGUE_DEFAULT_EXTRA_WIDTH
) {
    if (!petWindow || petWindow.isDestroyed()) {
        return {
            ok: false,
            expanded: false,
            extraTop: 0,
            reason: 'pet_window_unavailable'
        };
    }

    // The transparent WebGL window keeps one fixed dialogue envelope for its
    // lifetime. Resizing it when speech starts or ends makes Windows recreate
    // the surface and visibly flashes the avatar.
    const layout = petWindowLayout || getPetDialogueExpandedLayout(
        canonicalizePetBounds(desktopState.petWindow.bounds), requestedExtraTop, requestedExtraWidth
    );

    petDialogueCollapsedBounds = layout.baseBounds;
    petDialogueExtraTop = layout.extraTop;
    petDialogueExtraWidth = layout.extraWidth;
    desktopState.petWindow.bounds = layout.baseBounds;
    desktopState.petWindow.visible = petWindow.isVisible();

    return {
        ok: true,
        expanded: Boolean(expanded),
        fixedEnvelope: true,
        extraTop: layout.extraTop,
        extraWidth: layout.extraWidth,
        reservedLeft: layout.reservedLeft,
        reservedRight: layout.reservedRight,
        visibleBounds: layout.visibleBounds,
        bounds: layout.expandedBounds,
        baseBounds: layout.baseBounds
    };
}

function persistDesktopState(options = {}) {
    desktopState = saveDesktopState(app, desktopState, options);
    refreshTrayMenu();
}

function resolveDesktopBackendBaseUrl() {
    const envBackendBaseUrl = String(process.env.AILIS_BACKEND_BASE_URL || '').trim();
    if (envBackendBaseUrl) {
        return normalizeBackendBaseUrl(envBackendBaseUrl);
    }

    return DEFAULT_BACKEND_BASE_URL;
}

function resolveDesktopBackendMode() {
    return normalizeBackendMode(
        desktopState?.preferences?.backendMode || DEFAULT_BACKEND_MODE
    );
}

function resolveAgentRuntimeGatewayUrl() {
    const envGatewayUrl = String(
        process.env.AILIS_OPENCLAW_GATEWAY_URL ||
        process.env.OPENCLAW_GATEWAY_URL ||
        ''
    ).trim();
    if (envGatewayUrl) {
        return normalizeAgentRuntimeGatewayUrl(envGatewayUrl);
    }

    return normalizeAgentRuntimeGatewayUrl(
        desktopState?.preferences?.agentRuntimeGatewayUrl ||
        desktopState?.preferences?.openclawGatewayUrl ||
        DEFAULT_AGENT_RUNTIME_GATEWAY_URL
    );
}

function maskLlmApiKey(value = '') {
    const key = normalizeLlmApiKey(value);
    if (!key) {
        return '';
    }
    if (key.length <= 8) {
        return `****${key.slice(-2)}`;
    }
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function getPersistedLlmApiKeyProfiles(preferences = desktopState?.preferences || {}) {
    return normalizeLlmApiKeyProfiles(preferences.llmApiKeyProfiles, {
        provider: preferences.llmProvider || DEFAULT_LLM_PROVIDER,
        apiKey: preferences.llmApiKey || '',
        label: '默认 Key'
    });
}

function getLlmApiKeyProfileForProvider(provider = DEFAULT_LLM_PROVIDER, preferences = desktopState?.preferences || {}) {
    const normalizedProvider = normalizeLlmProvider(provider);
    const profiles = getPersistedLlmApiKeyProfiles(preferences);
    return profiles[normalizedProvider] || { activeKeyId: '', keys: [] };
}

function getActiveLlmApiKeyEntry(provider = DEFAULT_LLM_PROVIDER, preferences = desktopState?.preferences || {}) {
    const profile = getLlmApiKeyProfileForProvider(provider, preferences);
    return profile.keys.find((entry) => entry.id === profile.activeKeyId) || profile.keys[0] || null;
}

function getPersistedLlmApiKeyForProvider(provider = DEFAULT_LLM_PROVIDER, preferences = desktopState?.preferences || {}) {
    return normalizeLlmApiKey(getActiveLlmApiKeyEntry(provider, preferences)?.value || '');
}

function getPersistedLlmApiKeyById(provider = DEFAULT_LLM_PROVIDER, keyId = '', preferences = desktopState?.preferences || {}) {
    const profile = getLlmApiKeyProfileForProvider(provider, preferences);
    const requestedKeyId = String(keyId || '').trim();
    return normalizeLlmApiKey(profile.keys.find((entry) => entry.id === requestedKeyId)?.value || '');
}

function getActiveLlmApiKeyFromProfiles(profiles = {}, provider = DEFAULT_LLM_PROVIDER) {
    const normalizedProvider = normalizeLlmProvider(provider);
    const normalizedProfiles = normalizeLlmApiKeyProfiles(profiles);
    const profile = normalizedProfiles[normalizedProvider] || { activeKeyId: '', keys: [] };
    return normalizeLlmApiKey(
        (profile.keys.find((entry) => entry.id === profile.activeKeyId) || profile.keys[0] || {}).value || ''
    );
}

function getRendererLlmApiKeyProfiles(preferences = desktopState?.preferences || {}) {
    const profiles = getPersistedLlmApiKeyProfiles(preferences);
    return Object.fromEntries(Object.entries(profiles).map(([provider, profile]) => [
        provider,
        {
            activeKeyId: profile.activeKeyId || '',
            keys: (profile.keys || []).map((entry) => ({
                id: entry.id,
                label: entry.label || '默认 Key',
                masked: maskLlmApiKey(entry.value),
                createdAt: entry.createdAt || '',
                updatedAt: entry.updatedAt || '',
                lastUsedAt: entry.lastUsedAt || ''
            }))
        }
    ]));
}

function upsertLlmApiKeyProfile(profiles = {}, provider = DEFAULT_LLM_PROVIDER, apiKey = '', label = '') {
    const normalizedProvider = normalizeLlmProvider(provider);
    const cleanKey = normalizeLlmApiKey(apiKey);
    if (!cleanKey) {
        return normalizeLlmApiKeyProfiles(profiles);
    }
    const nextProfiles = normalizeLlmApiKeyProfiles(profiles);
    const profile = nextProfiles[normalizedProvider] || { activeKeyId: '', keys: [] };
    const keyId = createLlmApiKeyId(normalizedProvider, cleanKey);
    const now = new Date().toISOString();
    const existing = profile.keys.find((entry) => entry.id === keyId || entry.value === cleanKey);
    if (existing) {
        existing.label = String(label || existing.label || '默认 Key').trim().slice(0, 80) || '默认 Key';
        existing.value = cleanKey;
        existing.updatedAt = now;
        existing.lastUsedAt = now;
        profile.activeKeyId = existing.id;
    } else {
        profile.keys.unshift({
            id: keyId,
            label: String(label || `${llmProviderLabelsForLog(normalizedProvider)} Key`).trim().slice(0, 80) || '默认 Key',
            value: cleanKey,
            createdAt: now,
            updatedAt: now,
            lastUsedAt: now
        });
        profile.activeKeyId = keyId;
    }
    nextProfiles[normalizedProvider] = normalizeLlmApiKeyProfiles({ [normalizedProvider]: profile })[normalizedProvider];
    return nextProfiles;
}

function selectLlmApiKeyProfile(profiles = {}, provider = DEFAULT_LLM_PROVIDER, keyId = '') {
    const normalizedProvider = normalizeLlmProvider(provider);
    const nextProfiles = normalizeLlmApiKeyProfiles(profiles);
    const profile = nextProfiles[normalizedProvider] || { activeKeyId: '', keys: [] };
    const requestedKeyId = String(keyId || '').trim();
    if (profile.keys.some((entry) => entry.id === requestedKeyId)) {
        profile.activeKeyId = requestedKeyId;
        const selected = profile.keys.find((entry) => entry.id === requestedKeyId);
        if (selected) {
            selected.lastUsedAt = new Date().toISOString();
        }
    }
    nextProfiles[normalizedProvider] = profile;
    return nextProfiles;
}

function removeLlmApiKeyProfile(profiles = {}, provider = DEFAULT_LLM_PROVIDER, keyId = '') {
    const normalizedProvider = normalizeLlmProvider(provider);
    const nextProfiles = normalizeLlmApiKeyProfiles(profiles);
    const profile = nextProfiles[normalizedProvider] || { activeKeyId: '', keys: [] };
    const removeId = String(keyId || profile.activeKeyId || '').trim();
    profile.keys = profile.keys.filter((entry) => entry.id !== removeId);
    profile.activeKeyId = profile.keys[0]?.id || '';
    nextProfiles[normalizedProvider] = profile;
    return nextProfiles;
}

function llmProviderLabelsForLog(provider = DEFAULT_LLM_PROVIDER) {
    return {
        'ailis-cloud': 'AILIS Cloud',
        'openai-compatible': 'OpenAI-compatible',
        doubao: 'Doubao',
        deepseek: 'DeepSeek',
        qwen: 'DashScope',
        kimi: 'Kimi',
        zhipu: 'Zhipu',
        openrouter: 'OpenRouter',
        'openai-responses': 'OpenAI',
        anthropic: 'Anthropic',
        gemini: 'Gemini',
        ollama: 'Ollama'
    }[normalizeLlmProvider(provider)] || 'LLM';
}

function getPersistedLlmSettings() {
    const preferences = desktopState?.preferences || {};
    const provider = normalizeLlmProvider(preferences.llmProvider || DEFAULT_LLM_PROVIDER);
    return {
        provider,
        baseUrl: normalizeLlmBaseUrl(
            preferences.llmBaseUrl || getDefaultProviderBaseUrl(provider) || DEFAULT_LLM_BASE_URL
        ),
        model: normalizeLlmModel(
            preferences.llmModel || getDefaultProviderModel(provider) || DEFAULT_LLM_MODEL
        ),
        apiKey: getPersistedLlmApiKeyForProvider(provider, preferences) ||
            normalizeLlmApiKey(preferences.llmApiKey || ''),
        temperature: normalizeLlmTemperature(
            preferences.llmTemperature ?? DEFAULT_LLM_TEMPERATURE
        ),
        timeoutMs: normalizeLlmRequestTimeoutMs(
            preferences.llmRequestTimeoutMs || DEFAULT_LLM_REQUEST_TIMEOUT_MS
        )
    };
}

function getEnvironmentLlmApiKey(provider = DEFAULT_LLM_PROVIDER) {
    const normalizedProvider = normalizeLlmProvider(provider);
    if (normalizedProvider === 'ailis-cloud') {
        return '';
    }
    if (normalizedProvider === 'ollama') {
        return normalizeLlmApiKey(
            process.env.OLLAMA_API_KEY ||
                process.env.AILIS_OLLAMA_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'vllm') {
        return normalizeLlmApiKey(
            process.env.VLLM_API_KEY ||
                process.env.AILIS_VLLM_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'openai-responses') {
        return normalizeLlmApiKey(
            process.env.OPENAI_API_KEY ||
                process.env.AILIS_OPENAI_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'anthropic') {
        return normalizeLlmApiKey(
            process.env.ANTHROPIC_API_KEY ||
                process.env.CLAUDE_API_KEY ||
                process.env.AILIS_ANTHROPIC_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'gemini') {
        return normalizeLlmApiKey(
            process.env.GEMINI_API_KEY ||
                process.env.GOOGLE_API_KEY ||
                process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
                process.env.AILIS_GEMINI_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'deepseek') {
        return normalizeLlmApiKey(
            process.env.DEEPSEEK_API_KEY ||
                process.env.AILIS_DEEPSEEK_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'qwen') {
        return normalizeLlmApiKey(
            process.env.DASHSCOPE_API_KEY ||
                process.env.QWEN_API_KEY ||
                process.env.AILIS_DASHSCOPE_API_KEY ||
                process.env.AILIS_QWEN_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'kimi') {
        return normalizeLlmApiKey(
            process.env.MOONSHOT_API_KEY ||
                process.env.KIMI_API_KEY ||
                process.env.AILIS_MOONSHOT_API_KEY ||
                process.env.AILIS_KIMI_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'zhipu') {
        return normalizeLlmApiKey(
            process.env.ZHIPU_API_KEY ||
                process.env.GLM_API_KEY ||
                process.env.AILIS_ZHIPU_API_KEY ||
                ''
        );
    }
    if (normalizedProvider === 'openrouter') {
        return normalizeLlmApiKey(
            process.env.OPENROUTER_API_KEY ||
                process.env.AILIS_OPENROUTER_API_KEY ||
                ''
        );
    }
    return normalizeLlmApiKey(
        process.env.DOUBAO_API_KEY ||
        process.env.ARK_API_KEY ||
        process.env.VOLCENGINE_API_KEY ||
        process.env.OPENAI_COMPATIBLE_API_KEY ||
        process.env.OPENAI_API_KEY ||
        ''
    );
}

function isLocalLlmProvider(provider = DEFAULT_LLM_PROVIDER) {
    const normalizedProvider = normalizeLlmProvider(provider);
    return normalizedProvider === 'ollama' || normalizedProvider === 'vllm';
}

function getResolvedLlmSettings() {
    const persistedSettings = getPersistedLlmSettings();
    const environmentApiKey = getEnvironmentLlmApiKey(persistedSettings.provider);
    const apiKey = persistedSettings.apiKey || environmentApiKey;
    const apiKeySource = apiKey && persistedSettings.apiKey
        ? 'saved'
        : apiKey
        ? 'environment'
        : 'none';

    return {
        ...persistedSettings,
        apiKey,
        apiKeySource
    };
}

function parseOptionalBoolean(value) {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(normalized)) {
        return true;
    }
    if (['0', 'false', 'no', 'off'].includes(normalized)) {
        return false;
    }
    return null;
}

function getPersistedVisionLlmSettings() {
    const preferences = desktopState?.preferences || {};
    const provider = normalizeLlmProvider(
        preferences.visionLlmProvider || DEFAULT_VISION_LLM_PROVIDER
    );
    return {
        enabled: Boolean(preferences.visionLlmEnabled ?? DEFAULT_VISION_LLM_ENABLED),
        provider,
        baseUrl: normalizeLlmBaseUrl(
            preferences.visionLlmBaseUrl ||
            getDefaultProviderBaseUrl(provider) ||
            DEFAULT_VISION_LLM_BASE_URL
        ),
        model: String(preferences.visionLlmModel || DEFAULT_VISION_LLM_MODEL).trim(),
        apiKey: normalizeLlmApiKey(
            preferences.visionLlmApiKey ||
            getPersistedLlmApiKeyForProvider(provider, preferences) ||
            DEFAULT_VISION_LLM_API_KEY
        ),
        temperature: 0.2,
        timeoutMs: normalizeLlmRequestTimeoutMs(
            preferences.visionLlmRequestTimeoutMs || DEFAULT_VISION_LLM_REQUEST_TIMEOUT_MS
        )
    };
}

function getResolvedVisionLlmSettings() {
    // Managed-server mode hides auxiliary settings in the UI. Do not silently
    // send images to an old personal/local provider retained in preferences.
    if (getResolvedLlmSettings().provider === 'ailis-cloud') return null;
    const persisted = getPersistedVisionLlmSettings();
    const envProvider = String(process.env.AILIS_VISION_PROVIDER || '').trim();
    const envBaseUrl = String(process.env.AILIS_VISION_BASE_URL || '').trim();
    const envModel = String(process.env.AILIS_VISION_MODEL || '').trim();
    const envApiKey = normalizeLlmApiKey(process.env.AILIS_VISION_API_KEY || '');
    const envTimeout = Number(process.env.AILIS_VISION_REQUEST_TIMEOUT_MS || 0);
    const envEnabled = parseOptionalBoolean(process.env.AILIS_VISION_ENABLED);
    const hasEnvironmentConfiguration = Boolean(
        envProvider || envBaseUrl || envModel || envApiKey || envTimeout
    );
    const enabled = envEnabled ?? (hasEnvironmentConfiguration || persisted.enabled);
    if (!enabled) {
        return null;
    }

    const provider = normalizeLlmProvider(envProvider || persisted.provider);
    const model = String(envModel || persisted.model).trim();
    const apiKey = envApiKey || persisted.apiKey;
    return {
        enabled: true,
        provider,
        baseUrl: normalizeLlmBaseUrl(
            envBaseUrl ||
            (envProvider ? '' : persisted.baseUrl) ||
            getDefaultProviderBaseUrl(provider) ||
            DEFAULT_VISION_LLM_BASE_URL
        ),
        model,
        apiKey,
        apiKeySource: apiKey
            ? (envApiKey ? 'environment' : 'saved')
            : 'none',
        temperature: 0.2,
        timeoutMs: normalizeLlmRequestTimeoutMs(
            envTimeout || persisted.timeoutMs || DEFAULT_VISION_LLM_REQUEST_TIMEOUT_MS
        )
    };
}

function buildTemporaryVisionLlmSettings(settings = {}) {
    const persisted = getPersistedVisionLlmSettings();
    const resolved = getResolvedVisionLlmSettings();
    const provider = normalizeLlmProvider(
        settings.provider || settings.visionLlmProvider || resolved?.provider || persisted.provider
    );
    return {
        enabled: true,
        provider,
        baseUrl: normalizeLlmBaseUrl(
            settings.baseUrl ||
            settings.visionLlmBaseUrl ||
            resolved?.baseUrl ||
            persisted.baseUrl ||
            getDefaultProviderBaseUrl(provider)
        ),
        model: String(
            settings.model ||
            settings.visionLlmModel ||
            resolved?.model ||
            persisted.model ||
            ''
        ).trim(),
        apiKey: normalizeLlmApiKey(
            settings.apiKey ||
            settings.visionLlmApiKey ||
            resolved?.apiKey ||
            persisted.apiKey ||
            ''
        ),
        temperature: 0.2,
        timeoutMs: normalizeLlmRequestTimeoutMs(
            settings.timeoutMs ||
            settings.visionLlmRequestTimeoutMs ||
            resolved?.timeoutMs ||
            persisted.timeoutMs ||
            DEFAULT_VISION_LLM_REQUEST_TIMEOUT_MS
        )
    };
}

function buildTemporaryLlmSettings(settings = {}) {
    const provider = normalizeLlmProvider(settings.provider || settings.llmProvider || DEFAULT_LLM_PROVIDER);
    return {
        ...pickContextBudgetSettings(settings),
        provider,
        baseUrl: normalizeLlmBaseUrl(
            settings.baseUrl ||
                settings.llmBaseUrl ||
                getDefaultProviderBaseUrl(provider) ||
                DEFAULT_LLM_BASE_URL
        ),
        model: normalizeLlmModel(
            settings.model ||
                settings.llmModel ||
                getDefaultProviderModel(provider) ||
                DEFAULT_LLM_MODEL
        ),
        apiKey: normalizeLlmApiKey(
            settings.apiKey ||
                settings.llmApiKey ||
                getPersistedLlmApiKeyForProvider(provider) ||
                getEnvironmentLlmApiKey(provider) ||
                ''
        ),
        temperature: normalizeLlmTemperature(settings.temperature ?? settings.llmTemperature ?? DEFAULT_LLM_TEMPERATURE),
        timeoutMs: normalizeLlmRequestTimeoutMs(
            settings.timeoutMs ||
                settings.requestTimeoutMs ||
                settings.llmRequestTimeoutMs ||
                DEFAULT_LLM_REQUEST_TIMEOUT_MS
        )
    };
}

function resolveAgentRunLlmSettings(settings) {
    const persisted = getResolvedLlmSettings();
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return persisted;
    }
    const provider = normalizeLlmProvider(settings.provider || settings.llmProvider || persisted.provider);
    if (provider === 'ailis-cloud') {
        return buildTemporaryLlmSettings({
            ...pickContextBudgetSettings(settings),
            provider,
            baseUrl: getDefaultProviderBaseUrl(provider),
            model: normalizeCloudModel(settings.model || settings.llmModel || persisted.model),
            apiKey: ''
        });
    }
    const inherited = persisted.provider === provider ? persisted : {};
    return buildTemporaryLlmSettings({ ...inherited, ...settings, provider });
}

function getPersistedEmailProfiles() {
    return normalizeEmailProfiles(desktopState?.preferences?.emailProfiles || {});
}

function getPersistedComputerControlEnabled() {
    return normalizeComputerControlEnabled(
        desktopState?.preferences?.computerControlEnabled ?? DEFAULT_COMPUTER_CONTROL_ENABLED
    );
}

function getAILISDefaultContext() {
    if (getPersistedComputerControlEnabled()) {
        return {
            computerControlEnabled: true,
            permissionProfile: 'danger-full-access',
            approvalPolicy: 'auto',
            confirmationPolicy: 'auto',
            visionPermissionPolicy: 'auto',
            approved: true,
            autoConfirm: true,
            executeExternal: true,
            allowOutsideWorkspace: true,
            allowComputerWideAccess: true,
            allowSystemMutation: false
        };
    }

    return {
        computerControlEnabled: false,
        permissionProfile: 'workspace-write',
        approvalPolicy: 'on-request',
        confirmationPolicy: 'on-request',
        visionPermissionPolicy: 'auto',
        requireApprovalForMutations: true
    };
}

function getRendererEmailProfiles() {
    const profiles = getPersistedEmailProfiles();
    return Object.fromEntries(
        EMAIL_PROVIDER_OPTIONS.map((providerId) => {
            const profile = profiles[providerId] || {};
            return [
                providerId,
                {
                    account: profile.account || '',
                    authType: profile.authType || 'password',
                    secretConfigured: Boolean(profile.secret),
                    secretSource: profile.secret ? 'saved' : 'none'
                }
            ];
        })
    );
}

function getRendererLlmPreferences() {
    const settings = getResolvedLlmSettings();
    return {
        llmProvider: settings.provider,
        llmBaseUrl: settings.baseUrl,
        llmModel: settings.model,
        llmConnectionProfiles: normalizeLlmConnectionProfiles(
            desktopState.preferences.llmConnectionProfiles, desktopState.preferences
        ),
        llmApiKeyConfigured: Boolean(settings.apiKey),
        llmApiKeySource: settings.apiKeySource,
        llmApiKeyProfiles: getRendererLlmApiKeyProfiles(),
        llmActiveApiKeyId: getActiveLlmApiKeyEntry(settings.provider)?.id || '',
        llmTemperature: settings.temperature,
        llmRequestTimeoutMs: settings.timeoutMs,
        llmCapabilities: getProviderCapabilities(settings)
    };
}

function getRendererVisionLlmPreferences() {
    const persisted = getPersistedVisionLlmSettings();
    const resolved = getResolvedVisionLlmSettings();
    const visible = resolved || persisted;
    return {
        visionLlmEnabled: Boolean(resolved),
        visionLlmProvider: visible.provider,
        visionLlmBaseUrl: visible.baseUrl,
        visionLlmModel: visible.model,
        visionLlmApiKeyConfigured: Boolean(visible.apiKey),
        visionLlmApiKeySource: resolved?.apiKeySource || (persisted.apiKey ? 'saved' : 'none'),
        visionLlmRequestTimeoutMs: visible.timeoutMs,
        visionLlmCapabilities: visible.model
            ? getProviderCapabilities(visible)
            : { vision: false, source: 'vision_model_not_selected' }
    };
}

function ollamaSourceToLegacyMode(source = '') {
    if (source === 'local_import') {
        return 'local';
    }
    if (source === 'online_pull') {
        return 'online';
    }
    return 'installed';
}

function getRendererOllamaTargetPreferences(preferences = desktopState?.preferences || {}) {
    const target = normalizeOllamaTarget({
        target: preferences.ollamaTarget,
        ollamaDeploymentMode: preferences.ollamaDeploymentMode,
        modelId: preferences.llmModel || LLM_PROVIDER_DEFAULT_MODELS.ollama,
        localModelPath: preferences.ollamaLocalModelPath
    });
    return {
        ollamaTarget: target,
        ollamaDeploymentMode: ollamaSourceToLegacyMode(target.source),
        ollamaLocalModelPath: target.localPath || String(preferences.ollamaLocalModelPath || '').trim(),
        ollamaInstalledModels: Array.isArray(preferences.ollamaInstalledModels)
            ? preferences.ollamaInstalledModels
            : [],
        ollamaUsedModels: Array.isArray(preferences.ollamaUsedModels)
            ? preferences.ollamaUsedModels
            : []
    };
}

function detectElevenLabsLanguageFromText(text) {
    const source = String(text || '');
    const kanaCount = (source.match(/[\u3040-\u30ff]/g) || []).length;
    if (kanaCount > 0) {
        return 'ja';
    }

    const hangulCount = (source.match(/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g) || []).length;
    if (hangulCount > 0) {
        return 'ko';
    }

    const cjkCount = (source.match(/[\u3400-\u9fff]/g) || []).length;
    if (cjkCount > 0) {
        return 'zh';
    }

    const latinCount = (source.match(/[A-Za-z]/g) || []).length;
    if (latinCount > 0) {
        return 'en';
    }

    return '';
}

function normalizeRequestedElevenLabsLanguage(payload = {}, preferences = {}) {
    const requestedLanguage = String(
        payload.languageCode || payload.language_code || payload.language || ''
    ).trim().toLowerCase();
    if (ELEVENLABS_LANGUAGE_CODES.includes(requestedLanguage)) {
        return requestedLanguage;
    }

    const detectedLanguage = detectElevenLabsLanguageFromText(payload.text);
    if (detectedLanguage) {
        return detectedLanguage;
    }

    return normalizeElevenLabsLanguageCode(
        preferences.elevenLabsLanguageCode || DEFAULT_ELEVENLABS_LANGUAGE_CODE
    );
}

function getPersistedElevenLabsVoiceProfiles() {
    const preferences = desktopState?.preferences || {};
    return normalizeElevenLabsVoiceProfiles(preferences.elevenLabsVoiceProfiles, preferences);
}

function getPersistedElevenLabsSettings(payload = {}) {
    const preferences = desktopState?.preferences || {};
    const voiceProfiles = getPersistedElevenLabsVoiceProfiles();
    const languageCode = normalizeRequestedElevenLabsLanguage(payload, preferences);
    const selectedProfile = voiceProfiles[languageCode] || voiceProfiles.zh || DEFAULT_ELEVENLABS_VOICE_PROFILES.zh;

    return {
        apiBase: normalizeElevenLabsApiBase(
            preferences.elevenLabsApiBase || DEFAULT_ELEVENLABS_API_BASE
        ),
        apiKey: normalizeElevenLabsApiKey(preferences.elevenLabsApiKey || DEFAULT_ELEVENLABS_API_KEY),
        voiceId: normalizeElevenLabsVoiceId(
            selectedProfile.voiceId || preferences.elevenLabsVoiceId || DEFAULT_ELEVENLABS_VOICE_ID
        ),
        modelId: normalizeElevenLabsModelId(
            selectedProfile.modelId || preferences.elevenLabsModelId || DEFAULT_ELEVENLABS_MODEL_ID
        ),
        languageCode,
        outputFormat: normalizeElevenLabsOutputFormat(
            selectedProfile.outputFormat || preferences.elevenLabsOutputFormat || DEFAULT_ELEVENLABS_OUTPUT_FORMAT
        ),
        timeoutMs: normalizeElevenLabsTimeoutMs(
            preferences.elevenLabsTimeoutMs || DEFAULT_ELEVENLABS_TIMEOUT_MS
        ),
        enableLogging: true,
        optimizeStreamingLatency: normalizeElevenLabsOptimizeStreamingLatency(
            selectedProfile.optimizeStreamingLatency ??
                preferences.elevenLabsOptimizeStreamingLatency ??
                DEFAULT_ELEVENLABS_OPTIMIZE_STREAMING_LATENCY
        ),
        stability: normalizeElevenLabsStability(
            selectedProfile.stability ?? preferences.elevenLabsStability ?? DEFAULT_ELEVENLABS_STABILITY
        ),
        similarityBoost: normalizeElevenLabsSimilarityBoost(
            selectedProfile.similarityBoost ??
                preferences.elevenLabsSimilarityBoost ??
                DEFAULT_ELEVENLABS_SIMILARITY_BOOST
        ),
        style: normalizeElevenLabsStyle(
            selectedProfile.style ?? preferences.elevenLabsStyle ?? DEFAULT_ELEVENLABS_STYLE
        ),
        speed: normalizeElevenLabsSpeed(
            selectedProfile.speed ?? preferences.elevenLabsSpeed ?? DEFAULT_ELEVENLABS_SPEED
        ),
        useSpeakerBoost: normalizeElevenLabsUseSpeakerBoost(
            selectedProfile.useSpeakerBoost ??
                preferences.elevenLabsUseSpeakerBoost ??
                DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST
        ),
        voiceProfiles,
        selectedLanguageCode: languageCode
    };
}

function getRendererElevenLabsPreferences() {
    const settings = getPersistedElevenLabsSettings();
    return {
        elevenLabsApiBase: settings.apiBase,
        elevenLabsVoiceId: settings.voiceId,
        elevenLabsModelId: settings.modelId,
        elevenLabsLanguageCode: settings.languageCode,
        elevenLabsOutputFormat: settings.outputFormat,
        elevenLabsTimeoutMs: settings.timeoutMs,
        elevenLabsOptimizeStreamingLatency: settings.optimizeStreamingLatency,
        elevenLabsStability: settings.stability,
        elevenLabsSimilarityBoost: settings.similarityBoost,
        elevenLabsStyle: settings.style,
        elevenLabsSpeed: settings.speed,
        elevenLabsUseSpeakerBoost: settings.useSpeakerBoost,
        elevenLabsVoiceProfiles: settings.voiceProfiles,
        elevenLabsApiKeyConfigured: Boolean(settings.apiKey),
        elevenLabsApiKeySource: settings.apiKey ? 'saved' : 'none'
    };
}

function extractTextFromLlmContent(content) {
    if (typeof content === 'string') {
        return content;
    }
    if (!Array.isArray(content)) {
        return '';
    }
    return content
        .map((part) => {
            if (typeof part === 'string') {
                return part;
            }
            if (part?.type === 'text' || part?.type === 'input_text') {
                return part.text || part.content || '';
            }
            return '';
        })
        .filter(Boolean)
        .join('\n');
}

function extractLatestUserTextFromLlmPayload(payload = {}) {
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        if (messages[index]?.role === 'user') {
            return extractTextFromLlmContent(messages[index].content);
        }
    }
    return '';
}

function attachAilisMemoryToLlmPayload(payload = {}) {
    if (payload.includeAilisMemory !== true) {
        return payload;
    }
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    if (!messages.length) {
        return payload;
    }

    let memoryContext = '';
    try {
        memoryContext = ensureAILISGateway().memoryRuntime?.compileContext?.({
            sessionId: payload.sessionId || payload.sessionKey || 'main',
            message: payload.memoryUserMessage || extractLatestUserTextFromLlmPayload(payload),
            messageHistory: payload.messageHistory || []
        }) || '';
    } catch (error) {
        console.warn('[ailis-memory] 直连 LLM 注入记忆失败：', error.message || error);
    }

    if (!memoryContext) {
        return payload;
    }

    const memoryMessage = {
        role: 'developer',
        content: [
            '以下是 AILIS 的本地长期记忆上下文，只作为辅助参考。',
            '若与用户当前明确指令冲突，以当前指令为准；不要主动暴露内部好感度数值。',
            '',
            memoryContext
        ].join('\n')
    };
    const nextMessages = messages.slice();
    const firstNonSystemIndex = nextMessages.findIndex((message) => message?.role !== 'system');
    if (firstNonSystemIndex === -1) {
        nextMessages.push(memoryMessage);
    } else {
        nextMessages.splice(firstNonSystemIndex, 0, memoryMessage);
    }
    return {
        ...payload,
        messages: nextMessages
    };
}

async function callDesktopLlm(payload = {}) {
    const settings = getResolvedLlmSettings();
    const busy = getOllamaRuntimeBusyResult(settings);
    if (busy) {
        return busy;
    }
    const startedAt = Date.now();
    const shouldRecordMemory = payload.recordMemory !== false;
    const enrichedPayload = attachAilisMemoryToLlmPayload(payload);
    const result = await callDesktopLlmProvider(settings, enrichedPayload);
    if (shouldRecordMemory) {
        try {
            ensureAILISGateway().rawMemoryLedger?.recordChatTurn?.({
                sessionId: payload.sessionId || payload.sessionKey || 'main',
                source: payload.memorySource || 'direct_llm',
                requestPayload: payload,
                enrichedPayload,
                result,
                durationMs: Date.now() - startedAt
            });
        } catch (error) {
            console.warn('[ailis-raw-memory] 写入原始对话账本失败：', error.message || error);
        }
    }
    if (payload.includeAilisMemory === true && shouldRecordMemory && payload.recordLongTermMemory !== false) {
        try {
            ensureAILISGateway().memoryRuntime?.recordTurn?.({
                sessionId: payload.sessionId || payload.sessionKey || 'main',
                userMessage: payload.memoryUserMessage || extractLatestUserTextFromLlmPayload(payload),
                assistantMessage: result?.content || result?.error || '',
                source: payload.memorySource || 'direct_llm',
                result,
                messageHistory: payload.messageHistory || [],
                attachments: payload.memoryAttachments || []
            });
        } catch (error) {
            console.warn('[ailis-memory] 直连 LLM 写入记忆失败：', error.message || error);
        }
    }
    return result;
}

async function callDesktopElevenLabsTts(payload = {}) {
    return synthesizeElevenLabsSpeech(getPersistedElevenLabsSettings(payload), payload);
}

async function callDesktopTts(payload = {}) {
    if (payload.provider === 'hosted') {
        return synthesizeHostedSpeech({ baseUrl: desktopState.preferences.hostedTtsBaseUrl }, payload);
    }
    if (payload?.provider === 'cosyvoice3') {
        const runtime = getVoiceRuntimeBootstrap();
        const summary = runtime.getFastSummary();
        if (!summary.cosyVoice3?.ok) {
            const requiredStepCount = (summary.installPlan?.steps || []).filter((step) => !step.optional).length;
            return {
                ok: false,
                provider: 'cosyvoice3',
                code: 'voice_runtime_needs_setup',
                error: `CosyVoice3 本地运行时尚未就绪，需要完成 ${requiredStepCount} 个 TTS 必需步骤。`,
                runtimeSetup: summary
            };
        }
        return synthesizeCosyVoice3Speech({}, payload);
    }
    if (payload?.provider && payload.provider !== 'elevenlabs' && payload.provider !== 'server') {
        return {
            ok: false,
            provider: payload.provider,
            code: 'unsupported_tts_provider',
            error: '当前支持普通语音模式、ElevenLabs 和 CosyVoice3。'
        };
    }
    return callDesktopElevenLabsTts(payload);
}

function warmupDesktopSpeechMode(mode, { delayMs = 0, waitForCompletion = false, reason = '' } = {}) {
    const normalizedMode = normalizeSpeechMode(mode);
    const runWarmup = async () => {
        if (normalizedMode === 'cosyvoice3') {
            const runtime = getVoiceRuntimeBootstrap();
            const summary = runtime.getFastSummary();
            if (!summary.cosyVoice3?.ok) {
                const requiredStepCount = (summary.installPlan?.steps || []).filter((step) => !step.optional).length;
                console.warn(`[cosyvoice3] 本地运行时尚未就绪，需要 ${requiredStepCount} 个 TTS 必需步骤。`);
                return {
                    ok: false,
                    provider: 'cosyvoice3',
                    skipped: true,
                    reason: 'voice_runtime_needs_setup',
                    requiredStepCount
                };
            }
            try {
                const result = await warmupCosyVoice3TTS({ timeoutMs: 300000 });
                if (!result?.ok) {
                    console.warn('[cosyvoice3] 后台预热失败：', result?.error || result);
                    return result || {
                        ok: false,
                        provider: 'cosyvoice3',
                        error: 'CosyVoice3 预热失败'
                    };
                }
                const elapsedText = result.alreadyWarm
                    ? '已是热状态'
                    : `${result.elapsedSeconds}s`;
                console.log(`[cosyvoice3] 后台预热完成：${elapsedText}${reason ? ` (${reason})` : ''}`);
                return result;
            } catch (error) {
                console.warn('[cosyvoice3] 后台预热失败：', error.message || error);
                return {
                    ok: false,
                    provider: 'cosyvoice3',
                    error: error.message || String(error)
                };
            }
        }

        return {
            ok: true,
            skipped: true,
            provider: normalizedMode,
            reason: 'speech_mode_not_cosyvoice3'
        };
    };

    if (delayMs > 0) {
        const delayedWarmup = new Promise((resolve) => {
            setTimeout(() => {
                resolve(runWarmup());
            }, delayMs);
        });
        if (waitForCompletion) {
            return delayedWarmup;
        }
        void delayedWarmup;
        return Promise.resolve({
            ok: true,
            scheduled: true,
            provider: normalizedMode,
            delayMs
        });
    }
    const warmupPromise = runWarmup();
    if (waitForCompletion) {
        return warmupPromise;
    }
    void warmupPromise;
    return Promise.resolve({
        ok: true,
        scheduled: true,
        provider: normalizedMode
    });
}

function getOpenWindows() {
    return [petWindow, chatWindow, controlWindow].filter(
        (window) => window && !window.isDestroyed()
    );
}

function broadcastAssistantEvent(payload) {
    if (!payload) {
        return;
    }

    for (const window of getOpenWindows()) {
        window.webContents.send('ailis:assistant-event', payload);
    }
}

function broadcastHumanGatewayEvent(payload) {
    if (!payload) {
        return;
    }

    for (const window of getOpenWindows()) {
        window.webContents.send('ailis:gateway-event', payload);
    }
}

let taskInteraction = null;
function ensureTaskInteraction() {
    if (!taskInteraction) {
        taskInteraction = new AILISTaskInteraction({ rootDir: path.join(getPersistedAILISStateDir(), 'task-interaction'),
            asyncJournal: true,
            gateway: ensureAILISGateway(), getSettings: getResolvedLlmSettings,
            getLegacyHistory: sessionId => ensureAILISChatHistoryStore().getSession(sessionId) });
        taskInteraction.on('event', event => {
            dispatchTaskEvent(chatWindow, petWindow, event);
        });
        taskInteraction.on('storage-error', event => {
            dispatchTaskEvent(chatWindow, petWindow, { ...event, type: 'storage-error' });
        });
    }
    return taskInteraction;
}

function ensureAILISGateway() {
    if (ailisGateway) {
        return ailisGateway;
    }

    const emberHarnessMode = normalizeEmberHarnessMode(
        desktopState?.preferences?.emberHarnessMode || DEFAULT_EMBER_HARNESS_MODE
    );
    ailisGateway = new AILISGateway({
        app,
        memorySummaryEnabled: !worldServiceOnly && !taskInteractionPreview,
        ...(taskInteractionPreview ? { port: 0 } : {}),
        ...(worldServiceOnly ? {
            toolAllowlist: [], mcpServers: [], disableBuiltinAilisResearchMcp: true,
            profileCurationEnabled: false
        } : {}),
        projectRoot: getProjectRoot(),
        workspaceRoot: getGatewayWorkspaceRoot(),
        initializeOwnedWorkspace: app.isPackaged === true,
        auditDir: getPersistedAILISStateDir(),
        emberHarnessEnabled: emberHarnessMode !== 'off',
        emberHarnessMode: emberHarnessMode === 'enforce' ? 'enforce' : 'observe',
        emberHarnessLexiconPath: path.join(
            getPersistedAILISStateDir(),
            'safety',
            'sensitive-words.json'
        ),
        getDefaultContext: () => getAILISDefaultContext(),
        getEmailProfiles: () => getPersistedEmailProfiles(),
        profileCurationLlm: (payload) => callDesktopLlmProvider(getResolvedLlmSettings(), payload || {}),
        visionServices: {
            permissionPolicy: 'manual',
            getLlmSettings: () => getResolvedLlmSettings(),
            getVisionLlmSettings: () => getResolvedVisionLlmSettings(),
            capture: (payload) => captureVisionSnapshotForTool(payload)
        }
    });
    ailisGateway.on('event', (event) => {
        broadcastHumanGatewayEvent(event);
    });
    return ailisGateway;
}

async function ensureAILISGatewayStarted(reason = 'manual') {
    const gateway = ensureAILISGateway();
    if (gateway.server) {
        return gateway.getStatus({ includeAgentRunner: false });
    }
    if (!ailisGatewayStartPromise) {
        ailisGatewayStartPromise = gateway.start()
            .catch((error) => {
                console.warn(`[ailis-gateway] ${reason} 启动失败：`, error.message || error);
                throw error;
            })
            .finally(() => {
                ailisGatewayStartPromise = null;
            });
    }
    return ailisGatewayStartPromise;
}

async function getAILISGatewayStatusEnsuringStarted(reason = 'status') {
    try {
        await ensureAILISGatewayStarted(reason);
        return ensureAILISGateway().getStatus();
    } catch (error) {
        return {
            ...ensureAILISGateway().getStatus({ includeAgentRunner: false }),
            startError: error?.message || String(error)
        };
    }
}

function ensureAgentRuntimeSupervisor() {
    if (agentRuntimeSupervisor) {
        return agentRuntimeSupervisor;
    }

    agentRuntimeSupervisor = new AILISAgentRuntimeSupervisor({
        app,
        gatewayUrl: resolveAgentRuntimeGatewayUrl()
    });
    agentRuntimeSupervisor.on('status', (status) => {
        broadcastAssistantEvent({
            type: 'operator.runtime',
            payload: status
        });
    });

    return agentRuntimeSupervisor;
}

function ensureAssistantGateway() {
    if (assistantGateway) {
        return assistantGateway;
    }

    assistantGateway = new AILISGatewayBridgeManager({
        app,
        clientVersion: app.getVersion(),
        enabled: true,
        gatewayUrl: resolveAgentRuntimeGatewayUrl()
    });
    assistantGateway.on('status', (status) => {
        broadcastAssistantEvent({
            type: 'status',
            payload: status
        });
    });
    assistantGateway.on('event', (event) => {
        broadcastAssistantEvent(event);
    });

    return assistantGateway;
}

async function resetAssistantBridge() {
    if (assistantGateway) {
        await assistantGateway.shutdown().catch(() => {});
        assistantGateway = null;
    }
}

function getAssistantStatusSnapshot() {
    const gateway = ensureAssistantGateway();
    const supervisor = ensureAgentRuntimeSupervisor();
    const status = {
        ...gateway.getStatus(),
        selectedBackendMode: resolveDesktopBackendMode()
    };

    status.managedRuntime = supervisor.getStatus();
    status.toolSurface = getAgentToolSurfaceSummary();
    status.toolSurfaceValidation = validateAgentToolSurface().summary;
    status.humanGateway = ensureAILISGateway().getStatus();

    return status;
}

async function syncAgentRuntimeSelection({ ensureReady = false } = {}) {
    const gatewayUrl = resolveAgentRuntimeGatewayUrl();
    const backendMode = resolveDesktopBackendMode();
    const supervisor = ensureAgentRuntimeSupervisor();

    supervisor.configure({
        gatewayUrl
    });

    const currentGatewayUrl = assistantGateway?.getStatus?.()?.gatewayCandidates?.[0] || '';
    if (assistantGateway && currentGatewayUrl !== gatewayUrl) {
        await resetAssistantBridge();
    }

    const gateway = ensureAssistantGateway();

    broadcastAssistantEvent({
        type: 'status',
        payload: gateway.getStatus()
    });
    broadcastAssistantEvent({
        type: 'operator.runtime',
        payload: supervisor.getStatus()
    });

    if (backendMode !== 'openclaw') {
        if (assistantGateway) {
            await resetAssistantBridge();
        }
        await supervisor.shutdown().catch(() => {});
        broadcastAssistantEvent({
            type: 'status',
            payload: ensureAssistantGateway().getStatus()
        });
        broadcastAssistantEvent({
            type: 'operator.runtime',
            payload: supervisor.getStatus()
        });
        return getAssistantStatusSnapshot();
    }

    if (ensureReady) {
        await supervisor.ensureReady();
        await gateway.ensureConnected();
    }

    return getAssistantStatusSnapshot();
}

function getRendererPreferences() {
    return {
        petSkipTaskbar: Boolean(desktopState?.preferences?.petSkipTaskbar),
        petScale: normalizePetScale(desktopState?.preferences?.petScale || DEFAULT_PET_SCALE),
        speechMode: normalizeSpeechMode(desktopState?.preferences?.speechMode),
        hostedTtsBaseUrl: desktopState.preferences.hostedTtsBaseUrl,
        recognitionMode: normalizeRecognitionMode(desktopState?.preferences?.recognitionMode),
        wakeWords: require('./wake-word-catalog.cjs').normalizeWakeWords(desktopState?.preferences?.wakeWords),
        conversationMode: normalizeConversationMode(
            desktopState?.preferences?.conversationMode || DEFAULT_CONVERSATION_MODE
        ),
        uiLanguage: getCurrentUiLanguage(),
        preferredMicDeviceId: normalizePreferredMicDeviceId(desktopState?.preferences?.preferredMicDeviceId),
        backendBaseUrl: resolveDesktopBackendBaseUrl(),
        backendMode: resolveDesktopBackendMode(),
        agentRuntimeGatewayUrl: resolveAgentRuntimeGatewayUrl(),
        openclawGatewayUrl: resolveAgentRuntimeGatewayUrl(),
        ailisStateDir: normalizeAILISStateDir(desktopState?.preferences?.ailisStateDir),
        ailisResolvedStateDir: getPersistedAILISStateDir(),
        ailisDefaultStateDir: getDefaultAILISStateDir(),
        voiceRuntimeRoot: normalizeVoiceRuntimeRoot(desktopState?.preferences?.voiceRuntimeRoot),
        voiceRuntimeResolvedRoot: getPersistedVoiceRuntimeRoot(),
        voiceRuntimeDefaultRoot: getDefaultVoiceRuntimeRoot(),
        characterAssets: { effective: { id: 'ailis.silver-maid.companion-r12', renderer: 'live2d', displayName: 'AILIS R12' } },
        ...getRendererLlmPreferences(),
        ...getRendererVisionLlmPreferences(),
        ...getRendererOllamaTargetPreferences(),
        ...getRendererElevenLabsPreferences(),
        computerControlEnabled: getPersistedComputerControlEnabled(),
        emberHarnessMode: normalizeEmberHarnessMode(
            desktopState?.preferences?.emberHarnessMode || DEFAULT_EMBER_HARNESS_MODE
        ),
        emailProfiles: getRendererEmailProfiles(),
        cameraDistance: normalizeCameraDistance(
            desktopState?.preferences?.cameraDistance || DEFAULT_CAMERA_DISTANCE
        ),
        cameraHeight: normalizeCameraHeight(
            desktopState?.preferences?.cameraHeight || DEFAULT_CAMERA_HEIGHT
        ),
        cameraTargetY: normalizeCameraTargetY(
            desktopState?.preferences?.cameraTargetY || DEFAULT_CAMERA_TARGET_Y
        ),
        renderProfileId: normalizeRenderProfileId(
            desktopState?.preferences?.renderProfileId || DEFAULT_RENDER_PROFILE_ID
        ),
        renderLightYawDeg: normalizeRenderLightYawDeg(
            desktopState?.preferences?.renderLightYawDeg ?? DEFAULT_RENDER_LIGHT_YAW_DEG
        ),
        renderKeyLightScale: normalizeRenderKeyLightScale(
            desktopState?.preferences?.renderKeyLightScale ?? DEFAULT_RENDER_KEY_LIGHT_SCALE
        ),
        renderAmbientFillScale: normalizeRenderAmbientFillScale(
            desktopState?.preferences?.renderAmbientFillScale ?? DEFAULT_RENDER_AMBIENT_FILL_SCALE
        ),
        renderOutlineScale: normalizeRenderOutlineScale(
            desktopState?.preferences?.renderOutlineScale ?? DEFAULT_RENDER_OUTLINE_SCALE
        ),
        renderShadowEnabled: normalizeRenderShadowEnabled(
            desktopState?.preferences?.renderShadowEnabled ?? DEFAULT_RENDER_SHADOW_ENABLED
        ),
        renderResolutionScale: normalizeRenderResolutionScale(
            desktopState?.preferences?.renderResolutionScale ?? DEFAULT_RENDER_RESOLUTION_SCALE
        ),
        renderFpsLimit: normalizeRenderFpsLimit(
            desktopState?.preferences?.renderFpsLimit ?? DEFAULT_RENDER_FPS_LIMIT
        ),
        renderShadowQuality: normalizeRenderShadowQuality(
            desktopState?.preferences?.renderShadowQuality ?? DEFAULT_RENDER_SHADOW_QUALITY
        ),
        renderOutlineEnabled: normalizeRenderOutlineEnabled(
            desktopState?.preferences?.renderOutlineEnabled ?? DEFAULT_RENDER_OUTLINE_ENABLED
        ),
        renderAntialiasEnabled: normalizeRenderAntialiasEnabled(
            desktopState?.preferences?.renderAntialiasEnabled ?? DEFAULT_RENDER_ANTIALIAS_ENABLED
        ),
        desktopNativeTtsRate: normalizeDesktopNativeTTSRate(
            desktopState?.preferences?.desktopNativeTtsRate || DEFAULT_DESKTOP_NATIVE_TTS_RATE
        ),
        desktopNativeTtsPitch: normalizeDesktopNativeTTSPitch(
            desktopState?.preferences?.desktopNativeTtsPitch || DEFAULT_DESKTOP_NATIVE_TTS_PITCH
        ),
        desktopNativeTtsVolume: normalizeDesktopNativeTTSVolume(
            desktopState?.preferences?.desktopNativeTtsVolume || DEFAULT_DESKTOP_NATIVE_TTS_VOLUME
        ),
        chunkedTtsEnabled: normalizeChunkedTtsEnabled(
            desktopState?.preferences?.chunkedTtsEnabled ?? DEFAULT_CHUNKED_TTS_ENABLED
        ),
        autoChatMode: normalizeAutoChatMode(
            desktopState?.preferences?.autoChatMode,
            desktopState?.preferences?.autoChatEnabled ?? DEFAULT_AUTO_CHAT_ENABLED
        ),
        autoChatEnabled: ['companion', 'cowork'].includes(normalizeAutoChatMode(
            desktopState?.preferences?.autoChatMode,
            desktopState?.preferences?.autoChatEnabled ?? DEFAULT_AUTO_CHAT_ENABLED
        )),
        autoChatMinIntervalSec: normalizeAutoChatMinIntervalSec(
            desktopState?.preferences?.autoChatMinIntervalSec || DEFAULT_AUTO_CHAT_MIN_INTERVAL_SEC
        ),
        autoChatMaxIntervalSec: normalizeAutoChatMaxIntervalSec(
            desktopState?.preferences?.autoChatMaxIntervalSec || DEFAULT_AUTO_CHAT_MAX_INTERVAL_SEC,
            normalizeAutoChatMinIntervalSec(
                desktopState?.preferences?.autoChatMinIntervalSec || DEFAULT_AUTO_CHAT_MIN_INTERVAL_SEC
            )
        ),
        avatarDialogueBubbleLeft: normalizeAvatarDialogueBubbleLeft(
            desktopState?.preferences?.avatarDialogueBubbleLeft
        ),
        avatarDialogueBubbleTop: normalizeAvatarDialogueBubbleTop(
            desktopState?.preferences?.avatarDialogueBubbleTop
        ),
        avatarDialogueBubbleScale: normalizeAvatarDialogueBubbleScale(
            desktopState?.preferences?.avatarDialogueBubbleScale
        ),
        avatarDialogueBubbleExtraWidth: normalizeAvatarDialogueBubbleExtraWidth(
            desktopState?.preferences?.avatarDialogueBubbleExtraWidth
        ),
        avatarDialogueBubbleExtraTop: normalizeAvatarDialogueBubbleExtraTop(
            desktopState?.preferences?.avatarDialogueBubbleExtraTop
        ),
        petMouseHitTestEnabled: normalizePetMouseHitTestEnabled(
            desktopState?.preferences?.petMouseHitTestEnabled
        ),
        petMouseHitTestShape: normalizePetMouseHitTestShape(
            desktopState?.preferences?.petMouseHitTestShape
        ),
        petMouseHitTestWidthRatio: normalizePetMouseHitTestWidthRatio(
            desktopState?.preferences?.petMouseHitTestWidthRatio
        ),
        petMouseHitTestHeightRatio: normalizePetMouseHitTestHeightRatio(
            desktopState?.preferences?.petMouseHitTestHeightRatio
        ),
        petMouseHitTestOffsetXRatio: normalizePetMouseHitTestOffsetXRatio(
            desktopState?.preferences?.petMouseHitTestOffsetXRatio
        ),
        petMouseHitTestOffsetYRatio: normalizePetMouseHitTestOffsetYRatio(
            desktopState?.preferences?.petMouseHitTestOffsetYRatio
        ),
        petMouseHitTestDebug: normalizePetMouseHitTestDebug(
            desktopState?.preferences?.petMouseHitTestDebug
        )
    };
}

function getControlPanelState() {
    return {
        preferences: getRendererPreferences(),
        options: {
            petScaleOptions: PET_SCALE_OPTIONS,
            speechModeOptions: SPEECH_MODE_OPTIONS,
            recognitionModeOptions: RECOGNITION_MODE_OPTIONS,
            conversationModeOptions: CONVERSATION_MODE_OPTIONS,
            uiLanguageOptions: UI_LANGUAGE_OPTIONS,
            backendModeOptions: BACKEND_MODE_OPTIONS,
            llmProviderOptions: LLM_PROVIDER_OPTIONS,
            llmProviderDefaultBaseUrls: LLM_PROVIDER_DEFAULT_BASE_URLS,
            llmProviderDefaultModels: LLM_PROVIDER_DEFAULT_MODELS,
            llmProviderCapabilities: Object.fromEntries(
                LLM_PROVIDER_OPTIONS.map((provider) => [
                    provider,
                    getProviderCapabilities({
                        provider,
                        model: getDefaultProviderModel(provider)
                    })
                ])
            ),
            renderProfileOptions: RENDER_PROFILE_OPTIONS,
            emberHarnessModeOptions: EMBER_HARNESS_MODE_OPTIONS,
            emailProviderOptions: EMAIL_PROVIDER_OPTIONS
        },
        environment: {
            version: app.getVersion(),
            isPackaged: app.isPackaged,
            userDataPath: app.getPath('userData'),
            projectRoot: getProjectRoot()
        }
    };
}

function broadcastPreferencesUpdated() {
    const payload = {
        preferences: getRendererPreferences()
    };

    petWindow?.webContents.send('ailis:preferences-updated', payload);
    chatWindow?.webContents.send('ailis:preferences-updated', payload);
    controlWindow?.webContents.send('ailis:preferences-updated', payload);
}

function getWindowMinimumSize(key) {
    if (key === 'petWindow') {
        return PET_MIN_SIZE;
    }
    if (key === 'controlWindow') {
        return {
            width: CONTROL_MIN_WIDTH,
            height: CONTROL_MIN_HEIGHT
        };
    }

    return {
        width: CHAT_MIN_WIDTH,
        height: CHAT_MIN_HEIGHT
    };
}

function updateWindowState(key, window, options = {}) {
    if (key === 'petWindow' && petDragState?.moving && !options.immediate) return;
    if (!window || !desktopState?.[key]) {
        return;
    }

    const minimumSize = getWindowMinimumSize(key);
    if (key === 'petWindow' && petWindowLayout) {
        if (petDialogueCollapsedBounds) {
            desktopState[key].bounds = { ...petDialogueCollapsedBounds };
        }
        desktopState[key].visible = window.isVisible();
        if (options.immediate) {
            persistDesktopState();
        } else {
            clearTimeout(windowPersistTimers.get(key));
            windowPersistTimers.set(key, setTimeout(() => {
                persistDesktopState();
                windowPersistTimers.delete(key);
            }, 120));
        }
        return;
    }

    desktopState[key].bounds = clampBoundsToDisplay(
        window.getBounds(),
        minimumSize.width,
        minimumSize.height
    );
    desktopState[key].visible = window.isVisible();

    if (options.immediate) {
        persistDesktopState();
        return;
    }

    clearTimeout(windowPersistTimers.get(key));
    windowPersistTimers.set(key, setTimeout(() => {
        persistDesktopState();
        windowPersistTimers.delete(key);
    }, 120));
}

function hookWindowPersistence(key, window) {
    window.on('move', () => updateWindowState(key, window));
    window.on('resize', () => updateWindowState(key, window));
    window.on('show', () => updateWindowState(key, window, { immediate: true }));
    window.on('hide', () => updateWindowState(key, window, { immediate: true }));
    window.on('closed', () => {
        clearTimeout(windowPersistTimers.get(key));
        windowPersistTimers.delete(key);
    });
}

function openExternalLinks(window) {
    window.webContents.setWindowOpenHandler(({ url }) => {
        void shell.openExternal(url);
        return { action: 'deny' };
    });
}

let editablePeriphery;
function hookRendererDiagnostics(window, label) {
    const webContents = window?.webContents;
    if (!webContents || webContents.__ailisDiagnosticsHooked) {
        return;
    }

    webContents.__ailisDiagnosticsHooked = true;
    webContents.on('console-message', (_event, level, message, line, sourceId) => {
        console.log(`[renderer:${label}] console(${level}) ${message} (${sourceId || 'unknown'}:${line || 0})`);
    });
    webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
        console.error(`[renderer:${label}] did-fail-load ${errorCode}: ${errorDescription} ${validatedURL || ''}`);
    });
    webContents.on('render-process-gone', (_event, details = {}) => {
        console.error(`[renderer:${label}] render-process-gone`, details);
    });
    webContents.on('unresponsive', () => {
        console.error(`[renderer:${label}] unresponsive`);
    });
    webContents.on('dom-ready', () => {
        console.log(`[renderer:${label}] dom-ready`);
    });
    webContents.on('did-finish-load', () => {
        console.log(`[renderer:${label}] did-finish-load ${webContents.getURL()}`);
        if (editablePeriphery && ['pet', 'chat', 'control'].includes(label)) {
            const expected = buildRendererUrl(label + '.html');
            editablePeriphery.attach(label, webContents, isDevMode() ? expected : pathToFileURL(expected).href);
        }
    });
}

function hookWindowContextMenu(window, label) {
    const webContents = window?.webContents;
    if (!webContents || webContents.__ailisContextMenuHooked) {
        return;
    }

    webContents.__ailisContextMenuHooked = true;
    webContents.on('context-menu', (event, params = {}) => {
        const sourceWindow = BrowserWindow.fromWebContents(webContents) || window;
        const inputFieldType = String(params.inputFieldType || 'none');
        const isEditable = Boolean(params.isEditable || inputFieldType !== 'none');
        const hasSelection = Boolean(String(params.selectionText || '').trim());

        if (isEditable || hasSelection) {
            event.preventDefault();
            showTextEditMenu(sourceWindow, {
                isEditable,
                hasSelection,
                editFlags: params.editFlags || {}
            });
            return;
        }

        if (label === 'chat') {
            event.preventDefault();
            showControlMenu(sourceWindow);
        }
    });
}

function loadWindowContent(window, pageName) {
    if (isDevMode()) {
        return window.loadURL(buildRendererUrl(pageName));
    }
    return window.loadURL(pathToFileURL(buildRendererUrl(pageName)).toString());
}

function registerMediaPermissionHandlers() {
    const defaultSession = session.defaultSession;
    if (!defaultSession) {
        return;
    }

    defaultSession.setPermissionCheckHandler((_webContents, permission) => {
        return permission === 'media';
    });

    defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
        const requestsAudio = Array.isArray(details?.mediaTypes) && details.mediaTypes.includes('audio');
        callback(permission === 'media' && requestsAudio);
    });
}

function showChatWindow() {
    if (!chatWindow) {
        createChatWindow();
    }

    if (!chatWindow.isVisible()) {
        chatWindow.show();
    }

    chatWindow.focus();
}

function hideChatWindow() {
    if (chatWindow?.isVisible()) {
        chatWindow.hide();
    }
}

function toggleChatWindow() {
    if (!chatWindow || !chatWindow.isVisible()) {
        showChatWindow();
        return true;
    }

    hideChatWindow();
    return false;
}

function showControlPanel() {
    if (!controlWindow) {
        createControlWindow({ showWhenReady: true });
        return true;
    }

    controlWindow.__ailisShowWhenReady = true;
    const isControlLoaded = Boolean(controlWindow.__ailisDidFinishLoad);
    if (!controlWindow.isVisible()) {
        controlWindow.show();
    }

    controlWindow.focus();
    if (!isControlLoaded) {
        controlWindowLoadPromise?.then(() => {
            if (!controlWindow || controlWindow.isDestroyed()) {
                return;
            }
            if (controlWindow.__ailisShowWhenReady && !controlWindow.isVisible()) {
                controlWindow.show();
            }
        }).catch((error) => {
            console.error('[window] 控制面板延迟显示失败：', error);
        });
    }
    return true;
}

function showAgentLabWindow() {
    if (!agentLabWindow) {
        createAgentLabWindow({ showWhenReady: true });
        return true;
    }

    agentLabWindow.__ailisShowWhenReady = true;
    const isLoaded = Boolean(agentLabWindow.__ailisDidFinishLoad);
    if (!agentLabWindow.isVisible() && isLoaded) {
        agentLabWindow.show();
    }

    if (isLoaded) {
        agentLabWindow.focus();
    } else {
        agentLabWindowLoadPromise?.then(() => {
            if (!agentLabWindow || agentLabWindow.isDestroyed()) {
                return;
            }
            if (agentLabWindow.__ailisShowWhenReady && !agentLabWindow.isVisible()) {
                agentLabWindow.show();
            }
            agentLabWindow.focus();
        }).catch((error) => {
            console.error('[window] Agent 分析台延迟显示失败：', error);
        });
    }
    return true;
}

function quitApplication() {
    isQuitting = true;
    app.quit();
}

function getWindowFromIpcEvent(event) {
    return BrowserWindow.fromWebContents(event.sender);
}

function getWindowControlState(window) {
    if (!window || window.isDestroyed()) {
        return {
            ok: false,
            isMaximized: false,
            isMinimized: false,
            isFullScreen: false
        };
    }
    return {
        ok: true,
        isMaximized: window.isMaximized(),
        isMinimized: window.isMinimized(),
        isFullScreen: window.isFullScreen()
    };
}

function minimizeWindowFromEvent(event) {
    const sourceWindow = getWindowFromIpcEvent(event);
    if (!sourceWindow || sourceWindow.isDestroyed()) {
        return getWindowControlState(sourceWindow);
    }
    sourceWindow.minimize();
    return getWindowControlState(sourceWindow);
}

function toggleMaximizeWindowFromEvent(event) {
    const sourceWindow = getWindowFromIpcEvent(event);
    if (!sourceWindow || sourceWindow.isDestroyed()) {
        return getWindowControlState(sourceWindow);
    }
    if (sourceWindow.isMaximized()) {
        sourceWindow.unmaximize();
    } else {
        sourceWindow.maximize();
    }
    return getWindowControlState(sourceWindow);
}

function applyPreferencesPatch(partialPreferences = {}) {
    if (!desktopState?.preferences || !partialPreferences || typeof partialPreferences !== 'object') {
        return getRendererPreferences();
    }

    const rendererPreferences = getRendererPreferences();
    const currentLlmSettings = getPersistedLlmSettings();
    const currentVisionLlmSettings = getPersistedVisionLlmSettings();
    const currentElevenLabsSettings = getPersistedElevenLabsSettings();
    const nextPreferences = {
        petSkipTaskbar: rendererPreferences.petSkipTaskbar,
        petScale: rendererPreferences.petScale,
        speechMode: rendererPreferences.speechMode,
        hostedTtsBaseUrl: rendererPreferences.hostedTtsBaseUrl,
        recognitionMode: rendererPreferences.recognitionMode,
        wakeWords: rendererPreferences.wakeWords,
        conversationMode: rendererPreferences.conversationMode,
        uiLanguage: rendererPreferences.uiLanguage,
        preferredMicDeviceId: rendererPreferences.preferredMicDeviceId,
        backendBaseUrl: resolveDesktopBackendBaseUrl(),
        backendMode: rendererPreferences.backendMode,
        agentRuntimeGatewayUrl: rendererPreferences.agentRuntimeGatewayUrl || rendererPreferences.openclawGatewayUrl,
        openclawGatewayUrl: rendererPreferences.openclawGatewayUrl || rendererPreferences.agentRuntimeGatewayUrl,
        ailisStateDir: rendererPreferences.ailisStateDir,
        voiceRuntimeRoot: rendererPreferences.voiceRuntimeRoot,
        llmProvider: currentLlmSettings.provider,
        llmBaseUrl: currentLlmSettings.baseUrl,
        llmModel: currentLlmSettings.model,
        llmConnectionProfiles: rendererPreferences.llmConnectionProfiles,
        ...getRendererOllamaTargetPreferences(rendererPreferences),
        llmApiKey: currentLlmSettings.apiKey,
        llmApiKeyProfiles: getPersistedLlmApiKeyProfiles(),
        llmTemperature: currentLlmSettings.temperature,
        llmRequestTimeoutMs: currentLlmSettings.timeoutMs,
        visionLlmEnabled: currentVisionLlmSettings.enabled,
        visionLlmProvider: currentVisionLlmSettings.provider,
        visionLlmBaseUrl: currentVisionLlmSettings.baseUrl,
        visionLlmModel: currentVisionLlmSettings.model,
        visionLlmApiKey: currentVisionLlmSettings.apiKey,
        visionLlmRequestTimeoutMs: currentVisionLlmSettings.timeoutMs,
        elevenLabsApiBase: currentElevenLabsSettings.apiBase,
        elevenLabsApiKey: currentElevenLabsSettings.apiKey,
        elevenLabsVoiceId: currentElevenLabsSettings.voiceId,
        elevenLabsModelId: currentElevenLabsSettings.modelId,
        elevenLabsLanguageCode: currentElevenLabsSettings.languageCode,
        elevenLabsOutputFormat: currentElevenLabsSettings.outputFormat,
        elevenLabsTimeoutMs: currentElevenLabsSettings.timeoutMs,
        elevenLabsOptimizeStreamingLatency: currentElevenLabsSettings.optimizeStreamingLatency,
        elevenLabsStability: currentElevenLabsSettings.stability,
        elevenLabsSimilarityBoost: currentElevenLabsSettings.similarityBoost,
        elevenLabsStyle: currentElevenLabsSettings.style,
        elevenLabsSpeed: currentElevenLabsSettings.speed,
        elevenLabsUseSpeakerBoost: currentElevenLabsSettings.useSpeakerBoost,
        elevenLabsVoiceProfiles: currentElevenLabsSettings.voiceProfiles,
        computerControlEnabled: rendererPreferences.computerControlEnabled,
        emberHarnessMode: rendererPreferences.emberHarnessMode,
        emailProfiles: getPersistedEmailProfiles(),
        cameraDistance: rendererPreferences.cameraDistance,
        cameraHeight: rendererPreferences.cameraHeight,
        cameraTargetY: rendererPreferences.cameraTargetY,
        renderProfileId: rendererPreferences.renderProfileId,
        desktopNativeTtsRate: rendererPreferences.desktopNativeTtsRate,
        desktopNativeTtsPitch: rendererPreferences.desktopNativeTtsPitch,
        desktopNativeTtsVolume: rendererPreferences.desktopNativeTtsVolume,
        chunkedTtsEnabled: rendererPreferences.chunkedTtsEnabled,
        autoChatMode: rendererPreferences.autoChatMode,
        autoChatEnabled: rendererPreferences.autoChatEnabled,
        autoChatMinIntervalSec: rendererPreferences.autoChatMinIntervalSec,
        autoChatMaxIntervalSec: rendererPreferences.autoChatMaxIntervalSec,
        avatarDialogueBubbleLeft: rendererPreferences.avatarDialogueBubbleLeft,
        avatarDialogueBubbleTop: rendererPreferences.avatarDialogueBubbleTop,
        avatarDialogueBubbleScale: rendererPreferences.avatarDialogueBubbleScale,
        avatarDialogueBubbleExtraWidth: rendererPreferences.avatarDialogueBubbleExtraWidth,
        avatarDialogueBubbleExtraTop: rendererPreferences.avatarDialogueBubbleExtraTop,
        petMouseHitTestEnabled: rendererPreferences.petMouseHitTestEnabled,
        petMouseHitTestShape: rendererPreferences.petMouseHitTestShape,
        petMouseHitTestWidthRatio: rendererPreferences.petMouseHitTestWidthRatio,
        petMouseHitTestHeightRatio: rendererPreferences.petMouseHitTestHeightRatio,
        petMouseHitTestOffsetXRatio: rendererPreferences.petMouseHitTestOffsetXRatio,
        petMouseHitTestOffsetYRatio: rendererPreferences.petMouseHitTestOffsetYRatio,
        petMouseHitTestDebug: rendererPreferences.petMouseHitTestDebug
    };

    if ('petSkipTaskbar' in partialPreferences) {
        nextPreferences.petSkipTaskbar = Boolean(partialPreferences.petSkipTaskbar);
    }
    if ('petScale' in partialPreferences) {
        nextPreferences.petScale = normalizePetScale(partialPreferences.petScale);
    }
    if ('speechMode' in partialPreferences) {
        nextPreferences.speechMode = normalizeSpeechMode(partialPreferences.speechMode);
    }
    if ('hostedTtsBaseUrl' in partialPreferences) {
        const baseUrl = normalizeHostedTtsBaseUrl(partialPreferences.hostedTtsBaseUrl);
        if (!baseUrl) throw new Error('语音服务地址无效，请填写 HTTP/HTTPS 地址。');
        nextPreferences.hostedTtsBaseUrl = baseUrl;
    }
    if ('recognitionMode' in partialPreferences) {
        nextPreferences.recognitionMode = normalizeRecognitionMode(partialPreferences.recognitionMode);
    }
    if ('wakeWords' in partialPreferences) {
        const words = require('./wake-word-catalog.cjs').normalizeWakeWords(partialPreferences.wakeWords);
        if (!words.length) throw new Error('请至少选择一个唤醒词');
        nextPreferences.wakeWords = words;
    }
    if ('conversationMode' in partialPreferences) {
        nextPreferences.conversationMode = normalizeConversationMode(partialPreferences.conversationMode);
    }
    if ('uiLanguage' in partialPreferences) {
        nextPreferences.uiLanguage = normalizeUiLanguage(partialPreferences.uiLanguage);
    }
    if ('preferredMicDeviceId' in partialPreferences) {
        nextPreferences.preferredMicDeviceId = normalizePreferredMicDeviceId(
            partialPreferences.preferredMicDeviceId
        );
    }
    nextPreferences.backendBaseUrl = resolveDesktopBackendBaseUrl();
    if ('backendMode' in partialPreferences) {
        nextPreferences.backendMode = normalizeBackendMode(partialPreferences.backendMode);
    }
    if ('agentRuntimeGatewayUrl' in partialPreferences || 'openclawGatewayUrl' in partialPreferences) {
        const gatewayUrl = normalizeAgentRuntimeGatewayUrl(
            partialPreferences.agentRuntimeGatewayUrl || partialPreferences.openclawGatewayUrl
        );
        nextPreferences.agentRuntimeGatewayUrl = gatewayUrl;
        nextPreferences.openclawGatewayUrl = gatewayUrl;
    }
    if ('ailisStateDir' in partialPreferences) {
        nextPreferences.ailisStateDir = normalizeAILISStateDir(partialPreferences.ailisStateDir);
    }
    if ('voiceRuntimeRoot' in partialPreferences) {
        nextPreferences.voiceRuntimeRoot = normalizeVoiceRuntimeRoot(partialPreferences.voiceRuntimeRoot);
    }
    if ('llmProvider' in partialPreferences) {
        nextPreferences.llmConnectionProfiles = normalizeLlmConnectionProfiles({
            ...normalizeLlmConnectionProfiles(nextPreferences.llmConnectionProfiles, nextPreferences),
            ...normalizeLlmConnectionProfiles(partialPreferences.llmConnectionProfiles)
        });
        nextPreferences.llmProvider = normalizeLlmProvider(partialPreferences.llmProvider);
    }
    if ('llmBaseUrl' in partialPreferences) {
        nextPreferences.llmBaseUrl = normalizeLlmBaseUrl(partialPreferences.llmBaseUrl);
    }
    if ('llmModel' in partialPreferences) {
        nextPreferences.llmModel = normalizeLlmModel(partialPreferences.llmModel);
    }
    if ('ollamaTarget' in partialPreferences) {
        const target = normalizeOllamaTarget({
            target: partialPreferences.ollamaTarget,
            modelId: nextPreferences.llmModel,
            localModelPath: nextPreferences.ollamaLocalModelPath,
            ollamaDeploymentMode: nextPreferences.ollamaDeploymentMode
        });
        nextPreferences.ollamaTarget = target;
        nextPreferences.ollamaDeploymentMode = ollamaSourceToLegacyMode(target.source);
        nextPreferences.ollamaLocalModelPath = target.localPath || nextPreferences.ollamaLocalModelPath || '';
    }
    if ('ollamaDeploymentMode' in partialPreferences) {
        const target = normalizeOllamaTarget({
            target: nextPreferences.ollamaTarget,
            ollamaDeploymentMode: partialPreferences.ollamaDeploymentMode,
            modelId: nextPreferences.llmModel,
            localModelPath: nextPreferences.ollamaLocalModelPath
        });
        nextPreferences.ollamaTarget = target;
        nextPreferences.ollamaDeploymentMode = ollamaSourceToLegacyMode(target.source);
    }
    if ('ollamaLocalModelPath' in partialPreferences) {
        nextPreferences.ollamaLocalModelPath = String(partialPreferences.ollamaLocalModelPath || '').trim();
        nextPreferences.ollamaTarget = normalizeOllamaTarget({
            target: nextPreferences.ollamaTarget,
            modelId: nextPreferences.llmModel,
            localModelPath: nextPreferences.ollamaLocalModelPath,
            ollamaDeploymentMode: nextPreferences.ollamaDeploymentMode
        });
        nextPreferences.ollamaDeploymentMode = ollamaSourceToLegacyMode(nextPreferences.ollamaTarget.source);
    }
    if ('ollamaInstalledModels' in partialPreferences && Array.isArray(partialPreferences.ollamaInstalledModels)) {
        nextPreferences.ollamaInstalledModels = partialPreferences.ollamaInstalledModels
            .map((model) => String(model || '').trim())
            .filter(Boolean)
            .slice(0, 80);
    }
    if ('ollamaUsedModels' in partialPreferences && Array.isArray(partialPreferences.ollamaUsedModels)) {
        nextPreferences.ollamaUsedModels = partialPreferences.ollamaUsedModels
            .map((model) => String(model || '').trim())
            .filter(Boolean)
            .slice(0, 80);
    }
    if ('llmApiKeySelectedId' in partialPreferences) {
        nextPreferences.llmApiKeyProfiles = selectLlmApiKeyProfile(
            nextPreferences.llmApiKeyProfiles,
            nextPreferences.llmProvider,
            partialPreferences.llmApiKeySelectedId
        );
    }
    if ('llmApiKey' in partialPreferences) {
        const nextApiKey = normalizeLlmApiKey(partialPreferences.llmApiKey);
        if (nextApiKey) {
            nextPreferences.llmApiKeyProfiles = upsertLlmApiKeyProfile(
                nextPreferences.llmApiKeyProfiles,
                nextPreferences.llmProvider,
                nextApiKey,
                partialPreferences.llmApiKeyLabel || ''
            );
        }
    }
    if (partialPreferences.llmApiKeyAction === 'clear') {
        nextPreferences.llmApiKey = '';
        nextPreferences.llmApiKeyProfiles = removeLlmApiKeyProfile(
            nextPreferences.llmApiKeyProfiles,
            nextPreferences.llmProvider,
            partialPreferences.llmApiKeySelectedId || ''
        );
    }
    if ('llmProvider' in partialPreferences ||
        'llmApiKeySelectedId' in partialPreferences ||
        'llmApiKey' in partialPreferences ||
        partialPreferences.llmApiKeyAction === 'clear') {
        nextPreferences.llmApiKey = getActiveLlmApiKeyFromProfiles(
            nextPreferences.llmApiKeyProfiles,
            nextPreferences.llmProvider
        );
    }
    if ('llmTemperature' in partialPreferences) {
        nextPreferences.llmTemperature = normalizeLlmTemperature(partialPreferences.llmTemperature);
    }
    if ('llmRequestTimeoutMs' in partialPreferences) {
        nextPreferences.llmRequestTimeoutMs = normalizeLlmRequestTimeoutMs(
            partialPreferences.llmRequestTimeoutMs
        );
    }
    if ('visionLlmEnabled' in partialPreferences) {
        nextPreferences.visionLlmEnabled = Boolean(partialPreferences.visionLlmEnabled);
    }
    if ('visionLlmProvider' in partialPreferences) {
        nextPreferences.visionLlmProvider = normalizeLlmProvider(partialPreferences.visionLlmProvider);
    }
    if ('visionLlmBaseUrl' in partialPreferences) {
        nextPreferences.visionLlmBaseUrl = normalizeLlmBaseUrl(partialPreferences.visionLlmBaseUrl);
    }
    if ('visionLlmModel' in partialPreferences) {
        nextPreferences.visionLlmModel = String(partialPreferences.visionLlmModel || '').trim();
    }
    if ('visionLlmApiKey' in partialPreferences) {
        const nextVisionApiKey = normalizeLlmApiKey(partialPreferences.visionLlmApiKey);
        if (nextVisionApiKey) {
            nextPreferences.visionLlmApiKey = nextVisionApiKey;
        }
    }
    if (partialPreferences.visionLlmApiKeyAction === 'clear') {
        nextPreferences.visionLlmApiKey = '';
    }
    if ('visionLlmRequestTimeoutMs' in partialPreferences) {
        nextPreferences.visionLlmRequestTimeoutMs = normalizeLlmRequestTimeoutMs(
            partialPreferences.visionLlmRequestTimeoutMs
        );
    }
    if ('elevenLabsApiBase' in partialPreferences) {
        nextPreferences.elevenLabsApiBase = normalizeElevenLabsApiBase(partialPreferences.elevenLabsApiBase);
    }
    if ('elevenLabsVoiceId' in partialPreferences) {
        nextPreferences.elevenLabsVoiceId = normalizeElevenLabsVoiceId(partialPreferences.elevenLabsVoiceId);
    }
    if ('elevenLabsModelId' in partialPreferences) {
        nextPreferences.elevenLabsModelId = normalizeElevenLabsModelId(partialPreferences.elevenLabsModelId);
    }
    if ('elevenLabsLanguageCode' in partialPreferences) {
        nextPreferences.elevenLabsLanguageCode = normalizeElevenLabsLanguageCode(
            partialPreferences.elevenLabsLanguageCode
        );
    }
    if ('elevenLabsOutputFormat' in partialPreferences) {
        nextPreferences.elevenLabsOutputFormat = normalizeElevenLabsOutputFormat(
            partialPreferences.elevenLabsOutputFormat
        );
    }
    if ('elevenLabsTimeoutMs' in partialPreferences) {
        nextPreferences.elevenLabsTimeoutMs = normalizeElevenLabsTimeoutMs(
            partialPreferences.elevenLabsTimeoutMs
        );
    }
    if ('elevenLabsOptimizeStreamingLatency' in partialPreferences) {
        nextPreferences.elevenLabsOptimizeStreamingLatency = normalizeElevenLabsOptimizeStreamingLatency(
            partialPreferences.elevenLabsOptimizeStreamingLatency
        );
    }
    if ('elevenLabsStability' in partialPreferences) {
        nextPreferences.elevenLabsStability = normalizeElevenLabsStability(partialPreferences.elevenLabsStability);
    }
    if ('elevenLabsSimilarityBoost' in partialPreferences) {
        nextPreferences.elevenLabsSimilarityBoost = normalizeElevenLabsSimilarityBoost(
            partialPreferences.elevenLabsSimilarityBoost
        );
    }
    if ('elevenLabsStyle' in partialPreferences) {
        nextPreferences.elevenLabsStyle = normalizeElevenLabsStyle(partialPreferences.elevenLabsStyle);
    }
    if ('elevenLabsSpeed' in partialPreferences) {
        nextPreferences.elevenLabsSpeed = normalizeElevenLabsSpeed(partialPreferences.elevenLabsSpeed);
    }
    if ('elevenLabsUseSpeakerBoost' in partialPreferences) {
        nextPreferences.elevenLabsUseSpeakerBoost = normalizeElevenLabsUseSpeakerBoost(
            partialPreferences.elevenLabsUseSpeakerBoost
        );
    }
    if ('elevenLabsVoiceProfiles' in partialPreferences) {
        nextPreferences.elevenLabsVoiceProfiles = normalizeElevenLabsVoiceProfiles(
            partialPreferences.elevenLabsVoiceProfiles,
            nextPreferences
        );
    }
    if ('elevenLabsApiKey' in partialPreferences) {
        const nextApiKey = normalizeElevenLabsApiKey(partialPreferences.elevenLabsApiKey);
        if (nextApiKey) {
            nextPreferences.elevenLabsApiKey = nextApiKey;
        }
    }
    if (partialPreferences.elevenLabsApiKeyAction === 'clear') {
        nextPreferences.elevenLabsApiKey = '';
    }
    if (
        'elevenLabsVoiceId' in partialPreferences ||
        'elevenLabsModelId' in partialPreferences ||
        'elevenLabsLanguageCode' in partialPreferences ||
        'elevenLabsOutputFormat' in partialPreferences ||
        'elevenLabsOptimizeStreamingLatency' in partialPreferences ||
        'elevenLabsStability' in partialPreferences ||
        'elevenLabsSimilarityBoost' in partialPreferences ||
        'elevenLabsStyle' in partialPreferences ||
        'elevenLabsSpeed' in partialPreferences ||
        'elevenLabsUseSpeakerBoost' in partialPreferences ||
        'elevenLabsVoiceProfiles' in partialPreferences
    ) {
        const activeLanguageCode = normalizeElevenLabsLanguageCode(nextPreferences.elevenLabsLanguageCode);
        const nextProfiles = normalizeElevenLabsVoiceProfiles(nextPreferences.elevenLabsVoiceProfiles, nextPreferences);
        nextProfiles[activeLanguageCode] = {
            ...nextProfiles[activeLanguageCode],
            voiceId: normalizeElevenLabsVoiceId(nextPreferences.elevenLabsVoiceId),
            modelId: normalizeElevenLabsModelId(nextPreferences.elevenLabsModelId),
            languageCode: activeLanguageCode,
            outputFormat: normalizeElevenLabsOutputFormat(nextPreferences.elevenLabsOutputFormat),
            optimizeStreamingLatency: normalizeElevenLabsOptimizeStreamingLatency(
                nextPreferences.elevenLabsOptimizeStreamingLatency
            ),
            stability: normalizeElevenLabsStability(nextPreferences.elevenLabsStability),
            similarityBoost: normalizeElevenLabsSimilarityBoost(nextPreferences.elevenLabsSimilarityBoost),
            style: normalizeElevenLabsStyle(nextPreferences.elevenLabsStyle),
            speed: normalizeElevenLabsSpeed(nextPreferences.elevenLabsSpeed),
            useSpeakerBoost: normalizeElevenLabsUseSpeakerBoost(nextPreferences.elevenLabsUseSpeakerBoost)
        };
        nextPreferences.elevenLabsVoiceProfiles = normalizeElevenLabsVoiceProfiles(nextProfiles, nextPreferences);
    }
    if ('computerControlEnabled' in partialPreferences) {
        nextPreferences.computerControlEnabled = normalizeComputerControlEnabled(
            partialPreferences.computerControlEnabled
        );
    }
    if ('emberHarnessMode' in partialPreferences) {
        nextPreferences.emberHarnessMode = normalizeEmberHarnessMode(
            partialPreferences.emberHarnessMode
        );
    }
    if (partialPreferences.emailProfiles && typeof partialPreferences.emailProfiles === 'object') {
        const currentProfiles = getPersistedEmailProfiles();
        const incomingProfiles = partialPreferences.emailProfiles;
        for (const providerId of EMAIL_PROVIDER_OPTIONS) {
            const incoming = incomingProfiles[providerId];
            if (!incoming || typeof incoming !== 'object') {
                continue;
            }
            const currentProfile = currentProfiles[providerId] || {};
            const nextProfile = {
                ...currentProfile,
                account: String(incoming.account || '').trim(),
                authType: String(incoming.authType || currentProfile.authType || 'password').trim().toLowerCase()
            };
            const nextSecret = normalizeLlmApiKey(incoming.secret || '');
            if (nextSecret) {
                nextProfile.secret = nextSecret;
            }
            if (incoming.secretAction === 'clear') {
                nextProfile.secret = '';
            }
            currentProfiles[providerId] = nextProfile;
        }
        nextPreferences.emailProfiles = normalizeEmailProfiles(currentProfiles);
    }
    if ('cameraDistance' in partialPreferences) {
        nextPreferences.cameraDistance = normalizeCameraDistance(partialPreferences.cameraDistance);
    }
    if ('cameraHeight' in partialPreferences) {
        nextPreferences.cameraHeight = normalizeCameraHeight(partialPreferences.cameraHeight);
    }
    if ('cameraTargetY' in partialPreferences) {
        nextPreferences.cameraTargetY = normalizeCameraTargetY(partialPreferences.cameraTargetY);
    }
    if ('renderProfileId' in partialPreferences) {
        nextPreferences.renderProfileId = normalizeRenderProfileId(partialPreferences.renderProfileId);
    }
    if ('renderLightYawDeg' in partialPreferences) {
        nextPreferences.renderLightYawDeg = normalizeRenderLightYawDeg(partialPreferences.renderLightYawDeg);
    }
    if ('renderKeyLightScale' in partialPreferences) {
        nextPreferences.renderKeyLightScale = normalizeRenderKeyLightScale(partialPreferences.renderKeyLightScale);
    }
    if ('renderAmbientFillScale' in partialPreferences) {
        nextPreferences.renderAmbientFillScale = normalizeRenderAmbientFillScale(
            partialPreferences.renderAmbientFillScale
        );
    }
    if ('renderOutlineScale' in partialPreferences) {
        nextPreferences.renderOutlineScale = normalizeRenderOutlineScale(partialPreferences.renderOutlineScale);
    }
    if ('renderShadowEnabled' in partialPreferences) {
        nextPreferences.renderShadowEnabled = normalizeRenderShadowEnabled(partialPreferences.renderShadowEnabled);
    }
    if ('renderResolutionScale' in partialPreferences) {
        nextPreferences.renderResolutionScale = normalizeRenderResolutionScale(partialPreferences.renderResolutionScale);
    }
    if ('renderFpsLimit' in partialPreferences) {
        nextPreferences.renderFpsLimit = normalizeRenderFpsLimit(partialPreferences.renderFpsLimit);
    }
    if ('renderShadowQuality' in partialPreferences) {
        nextPreferences.renderShadowQuality = normalizeRenderShadowQuality(partialPreferences.renderShadowQuality);
    }
    if ('renderOutlineEnabled' in partialPreferences) {
        nextPreferences.renderOutlineEnabled = normalizeRenderOutlineEnabled(partialPreferences.renderOutlineEnabled);
    }
    if ('renderAntialiasEnabled' in partialPreferences) {
        nextPreferences.renderAntialiasEnabled = normalizeRenderAntialiasEnabled(partialPreferences.renderAntialiasEnabled);
    }
    delete nextPreferences.renderShadowStrength;
    delete nextPreferences.renderShadowRange;
    if ('desktopNativeTtsRate' in partialPreferences) {
        nextPreferences.desktopNativeTtsRate = normalizeDesktopNativeTTSRate(
            partialPreferences.desktopNativeTtsRate
        );
    }
    if ('desktopNativeTtsPitch' in partialPreferences) {
        nextPreferences.desktopNativeTtsPitch = normalizeDesktopNativeTTSPitch(
            partialPreferences.desktopNativeTtsPitch
        );
    }
    if ('desktopNativeTtsVolume' in partialPreferences) {
        nextPreferences.desktopNativeTtsVolume = normalizeDesktopNativeTTSVolume(
            partialPreferences.desktopNativeTtsVolume
        );
    }
    if ('chunkedTtsEnabled' in partialPreferences) {
        nextPreferences.chunkedTtsEnabled = normalizeChunkedTtsEnabled(partialPreferences.chunkedTtsEnabled);
    }
    if ('autoChatEnabled' in partialPreferences) {
        nextPreferences.autoChatEnabled = normalizeAutoChatEnabled(partialPreferences.autoChatEnabled);
    }
    if ('autoChatMode' in partialPreferences) {
        nextPreferences.autoChatMode = normalizeAutoChatMode(
            partialPreferences.autoChatMode,
            nextPreferences.autoChatEnabled
        );
        nextPreferences.autoChatEnabled = ['companion', 'cowork'].includes(nextPreferences.autoChatMode);
    }
    if ('avatarDialogueBubbleLeft' in partialPreferences) {
        nextPreferences.avatarDialogueBubbleLeft = normalizeAvatarDialogueBubbleLeft(
            partialPreferences.avatarDialogueBubbleLeft
        );
    }
    if ('avatarDialogueBubbleTop' in partialPreferences) {
        nextPreferences.avatarDialogueBubbleTop = normalizeAvatarDialogueBubbleTop(
            partialPreferences.avatarDialogueBubbleTop
        );
    }
    if ('avatarDialogueBubbleScale' in partialPreferences) {
        nextPreferences.avatarDialogueBubbleScale = normalizeAvatarDialogueBubbleScale(
            partialPreferences.avatarDialogueBubbleScale
        );
    }
    if ('avatarDialogueBubbleExtraWidth' in partialPreferences) {
        nextPreferences.avatarDialogueBubbleExtraWidth = normalizeAvatarDialogueBubbleExtraWidth(
            partialPreferences.avatarDialogueBubbleExtraWidth
        );
    }
    if ('avatarDialogueBubbleExtraTop' in partialPreferences) {
        nextPreferences.avatarDialogueBubbleExtraTop = normalizeAvatarDialogueBubbleExtraTop(
            partialPreferences.avatarDialogueBubbleExtraTop
        );
    }
    if ('petMouseHitTestEnabled' in partialPreferences) {
        nextPreferences.petMouseHitTestEnabled = normalizePetMouseHitTestEnabled(
            partialPreferences.petMouseHitTestEnabled
        );
    }
    if ('petMouseHitTestShape' in partialPreferences) {
        nextPreferences.petMouseHitTestShape = normalizePetMouseHitTestShape(
            partialPreferences.petMouseHitTestShape
        );
    }
    if ('petMouseHitTestWidthRatio' in partialPreferences) {
        nextPreferences.petMouseHitTestWidthRatio = normalizePetMouseHitTestWidthRatio(
            partialPreferences.petMouseHitTestWidthRatio
        );
    }
    if ('petMouseHitTestHeightRatio' in partialPreferences) {
        nextPreferences.petMouseHitTestHeightRatio = normalizePetMouseHitTestHeightRatio(
            partialPreferences.petMouseHitTestHeightRatio
        );
    }
    if ('petMouseHitTestOffsetXRatio' in partialPreferences) {
        nextPreferences.petMouseHitTestOffsetXRatio = normalizePetMouseHitTestOffsetXRatio(
            partialPreferences.petMouseHitTestOffsetXRatio
        );
    }
    if ('petMouseHitTestOffsetYRatio' in partialPreferences) {
        nextPreferences.petMouseHitTestOffsetYRatio = normalizePetMouseHitTestOffsetYRatio(
            partialPreferences.petMouseHitTestOffsetYRatio
        );
    }
    if ('petMouseHitTestDebug' in partialPreferences) {
        nextPreferences.petMouseHitTestDebug = normalizePetMouseHitTestDebug(
            partialPreferences.petMouseHitTestDebug
        );
    }

    const nextAutoChatMinIntervalSec = 'autoChatMinIntervalSec' in partialPreferences
        ? normalizeAutoChatMinIntervalSec(partialPreferences.autoChatMinIntervalSec)
        : rendererPreferences.autoChatMinIntervalSec;
    const nextAutoChatMaxIntervalSec = 'autoChatMaxIntervalSec' in partialPreferences
        ? normalizeAutoChatMaxIntervalSec(
            partialPreferences.autoChatMaxIntervalSec,
            nextAutoChatMinIntervalSec
        )
        : normalizeAutoChatMaxIntervalSec(
            rendererPreferences.autoChatMaxIntervalSec,
            nextAutoChatMinIntervalSec
        );

    nextPreferences.autoChatMinIntervalSec = nextAutoChatMinIntervalSec;
    nextPreferences.autoChatMaxIntervalSec = nextAutoChatMaxIntervalSec;

    const petScaleChanged = nextPreferences.petScale !== rendererPreferences.petScale;
    const ailisStateDirChanged =
        resolveAILISStateDir(nextPreferences.ailisStateDir) !== rendererPreferences.ailisResolvedStateDir;
    const voiceRuntimeRootChanged =
        resolveVoiceRuntimeRoot(nextPreferences.voiceRuntimeRoot) !== rendererPreferences.voiceRuntimeResolvedRoot;

    desktopState.preferences = {
        ...desktopState.preferences,
        ...nextPreferences
    };

    if (petScaleChanged) {
        const referenceBounds = petDialogueCollapsedBounds ||
            (petWindow ? petWindow.getBounds() : desktopState.petWindow.bounds);
        const nextBounds = clampBoundsToDisplay(
            resizePetBounds(referenceBounds, nextPreferences.petScale),
            PET_MIN_SIZE.width,
            PET_MIN_SIZE.height
        );

        desktopState.petWindow.bounds = nextBounds;
        if (petWindow) {
            const layout = getPetDialogueExpandedLayout(
                nextBounds,
                nextPreferences.avatarDialogueBubbleExtraTop,
                nextPreferences.avatarDialogueBubbleExtraWidth
            );
            applyPetWindowLayout(layout);
        }
    }

    if (
        !petScaleChanged &&
        petWindow &&
        (
            'avatarDialogueBubbleExtraTop' in partialPreferences ||
            'avatarDialogueBubbleExtraWidth' in partialPreferences
        )
    ) {
        const layout = getPetDialogueExpandedLayout(
            petDialogueCollapsedBounds || desktopState.petWindow.bounds,
            nextPreferences.avatarDialogueBubbleExtraTop,
            nextPreferences.avatarDialogueBubbleExtraWidth
        );
        applyPetWindowLayout(layout);
    }

    if (petWindow) {
        petWindow.setSkipTaskbar(nextPreferences.petSkipTaskbar);
    }

    const allowBlankCredentials = [];
    if (partialPreferences.llmApiKeyAction === 'clear') {
        allowBlankCredentials.push('llmApiKey');
        allowBlankCredentials.push('llmApiKeyProfiles');
    }
    if (partialPreferences.elevenLabsApiKeyAction === 'clear') {
        allowBlankCredentials.push('elevenLabsApiKey');
    }
    if (partialPreferences.visionLlmApiKeyAction === 'clear') {
        allowBlankCredentials.push('visionLlmApiKey');
    }
    for (const [providerId, profile] of Object.entries(partialPreferences.emailProfiles || {})) {
        if (profile?.secretAction === 'clear') {
            allowBlankCredentials.push(`emailProfiles.${providerId}.secret`);
        }
    }

    persistDesktopState({ allowBlankCredentials });
    broadcastPreferencesUpdated();

    if ('emberHarnessMode' in partialPreferences && ailisGateway && !ailisStateDirChanged) {
        ailisGateway.configureEmberHarness({
            enabled: nextPreferences.emberHarnessMode !== 'off',
            mode: nextPreferences.emberHarnessMode === 'enforce' ? 'enforce' : 'observe'
        });
    }

    if (voiceRuntimeRootChanged) {
        voiceRuntimeBootstrap = null;
        desktopASRManager?.close();
        closeCosyVoice3TTS();
        configureCosyVoice3Runtime();
    }

    if ('speechMode' in partialPreferences) {
        void warmupDesktopSpeechMode(nextPreferences.speechMode, {
            reason: 'preferences_changed'
        });
    }

    if (
        'backendMode' in partialPreferences ||
        'agentRuntimeGatewayUrl' in partialPreferences ||
        'openclawGatewayUrl' in partialPreferences
    ) {
        void syncAgentRuntimeSelection({
            ensureReady: nextPreferences.backendMode === 'openclaw'
        }).catch((error) => {
            console.warn('[agent-runtime] 运行链路切换失败：', error.message || error);
        });
    }

    if (ailisStateDirChanged) {
        ailisChatHistoryStore = null;
    }

    if (ailisStateDirChanged && ailisGateway) {
        const oldGateway = ailisGateway;
        ailisGateway = null;
        ailisGatewayStartPromise = null;
        void oldGateway.stop()
            .catch((error) => {
                console.warn('[ailis-gateway] 状态目录切换时关闭旧 Gateway 失败：', error.message || error);
            })
            .finally(() => {
                void ensureAILISGatewayStarted('state_dir_changed').catch((error) => {
                    console.warn('[ailis-gateway] 状态目录切换后启动失败：', error.message || error);
                });
            });
    }

    quickControls?.refresh();
    return getRendererPreferences();
}

function applyPetScale(scale) {
    return applyPreferencesPatch({
        petScale: scale
    });
}

function buildPetScaleMenu() {
    const currentScale = normalizePetScale(desktopState?.preferences?.petScale || DEFAULT_PET_SCALE);

    return PET_SCALE_OPTIONS.map((scale) => ({
        label: `${Math.round(scale * 100)}%`,
        type: 'radio',
        checked: currentScale === scale,
        click: () => applyPetScale(scale)
    }));
}

function getCurrentUiLanguage() {
    return normalizeUiLanguage(desktopState?.preferences?.uiLanguage || DEFAULT_UI_LANGUAGE);
}

function menuText(key) {
    const language = getCurrentUiLanguage();
    return MENU_I18N[language]?.[key] || {
        openPeriphery: '打开可编辑外围目录',
        showPet: '显示桌宠',
        hidePet: '隐藏桌宠',
        controlPanel: '控制面板',
        chat: '聊天',
        language: '语言',
        speechMode: '语音模式',
        speechOff: '关闭语音',
        speechHosted: '普通语音模式',
        speechServer: 'ElevenLabs 云端语音',
        speechCosyVoice3: 'CosyVoice3 本地高质量',
        scale: '缩放',
        showInTaskbar: '桌宠显示在任务栏',
        quit: '退出',
        undo: '撤销',
        redo: '重做',
        cut: '剪切',
        copy: '复制',
        paste: '粘贴',
        selectAll: '全选',
        trayTooltip: 'AILIS 桌宠'
    }[key] || key;
}

function updateUiLanguage(nextLanguage) {
    return applyPreferencesPatch({
        uiLanguage: nextLanguage
    });
}

function buildUiLanguageMenu() {
    const currentLanguage = getCurrentUiLanguage();
    return UI_LANGUAGE_OPTIONS.map((language) => ({
        label: UI_LANGUAGE_LABELS[language] || language,
        type: 'radio',
        checked: currentLanguage === language,
        click: () => updateUiLanguage(language)
    }));
}

function getSpeechModeLabel(mode) {
    if (mode === 'off') {
        return menuText('speechOff');
    }
    if (mode === 'server') {
        return menuText('speechServer');
    }
    if (mode === 'hosted') {
        return menuText('speechHosted');
    }
    if (mode === 'cosyvoice3') {
        return menuText('speechCosyVoice3');
    }
    return menuText('speechOff');
}

function buildControlMenuTemplate({ includeTaskbarToggle = false } = {}) {
    const template = [
        {
            label: menuText('controlPanel'),
            click: () => showControlPanel()
        },
        {
            label: menuText('chat'),
            click: () => showChatWindow()
        },
        {
            label: menuText('language'),
            submenu: buildUiLanguageMenu()
        },
        {
            label: menuText('speechMode'),
            submenu: SPEECH_MODE_OPTIONS.map((mode) => ({
                label: getSpeechModeLabel(mode),
                type: 'radio',
                checked: getRendererPreferences().speechMode === mode,
                click: () => updateSpeechMode(mode)
            }))
        },
        {
            label: menuText('scale'),
            submenu: buildPetScaleMenu()
        }
    ];

    if (includeTaskbarToggle) {
        template.push(
            { type: 'separator' },
            {
                label: menuText('showInTaskbar'),
                type: 'checkbox',
                checked: !desktopState.preferences.petSkipTaskbar,
                click: (menuItem) => {
                    applyPreferencesPatch({
                        petSkipTaskbar: !menuItem.checked
                    });
                }
            }
        );
    }

    template.push(
        { type: 'separator' },
        {
            label: menuText('quit'),
            click: () => quitApplication()
        }
    );

    return template;
}

function buildPetContextMenu() {
    return Menu.buildFromTemplate(buildControlMenuTemplate());
}

function getQuickControlsState() {
    const preferences = getRendererPreferences();
    return {
        uiLanguage: getCurrentUiLanguage(),
        speech: { value: preferences.speechMode, options: SPEECH_MODE_OPTIONS.map(value => ({ value, label: getSpeechModeLabel(value) })) },
        scale: { value: preferences.petScale, options: PET_SCALE_OPTIONS.map(value => ({ value, label: `${Math.round(value * 100)}%` })) },
        language: { value: getCurrentUiLanguage(), options: UI_LANGUAGE_OPTIONS.map(value => ({ value, label: UI_LANGUAGE_LABELS[value] || value })) }
    };
}

function applyQuickControlAction(action = {}) {
    if (action.id === 'chat') return showChatWindow();
    if (action.id === 'controlPanel') return showControlPanel();
    if (action.id === 'quit') return quitApplication();
    // Preference persistence already schedules voice warmup; do not lock the popup during model loading.
    if (action.id === 'speech' && SPEECH_MODE_OPTIONS.includes(action.value)) return applyPreferencesPatch({ speechMode: action.value });
    if (action.id === 'scale' && PET_SCALE_OPTIONS.includes(action.value)) return applyPetScale(action.value);
    if (action.id === 'language' && UI_LANGUAGE_OPTIONS.includes(action.value)) return updateUiLanguage(action.value);
    throw new Error('Unsupported quick control action');
}

function showControlMenu(targetWindow = petWindow) {
    if (!targetWindow || targetWindow.isDestroyed()) {
        return false;
    }

    quickControls ||= createQuickControls({ BrowserWindow, ipcMain, screen,
        loadContent: loadWindowContent, getState: getQuickControlsState, applyAction: applyQuickControlAction });
    void quickControls.show().catch(error => {
        console.warn('[quick-controls] Popup unavailable:', error.message);
        if (!targetWindow.isDestroyed()) buildPetContextMenu().popup({ window: targetWindow });
    });
    return true;
}

function buildTextEditMenuTemplate({ isEditable = false, hasSelection = false, editFlags = {} } = {}) {
    const editable = Boolean(isEditable);
    const selection = Boolean(hasSelection);
    const flags = editFlags && typeof editFlags === 'object' ? editFlags : {};
    const hasFlag = (key, fallback) => (
        Object.prototype.hasOwnProperty.call(flags, key)
            ? Boolean(flags[key])
            : fallback
    );
    const template = [];

    if (editable) {
        template.push(
            { label: menuText('undo'), role: 'undo', enabled: hasFlag('canUndo', true) },
            { label: menuText('redo'), role: 'redo', enabled: hasFlag('canRedo', true) },
            { type: 'separator' },
            { label: menuText('cut'), role: 'cut', enabled: hasFlag('canCut', selection) },
            { label: menuText('copy'), role: 'copy', enabled: hasFlag('canCopy', selection) },
            { label: menuText('paste'), role: 'paste', enabled: hasFlag('canPaste', true) }
        );
    } else {
        template.push({
            label: menuText('copy'),
            role: 'copy',
            enabled: hasFlag('canCopy', selection)
        });
    }

    template.push(
        { type: 'separator' },
        { label: menuText('selectAll'), role: 'selectAll', enabled: hasFlag('canSelectAll', true) }
    );

    return template;
}

function showTextEditMenu(targetWindow, context = {}) {
    if (!targetWindow || targetWindow.isDestroyed()) {
        return false;
    }

    const menu = Menu.buildFromTemplate(buildTextEditMenuTemplate(context));
    menu.popup({ window: targetWindow });
    return true;
}

function createPetWindow() {
    const petState = desktopState.petWindow;
    const petBounds = canonicalizePetBounds(petState.bounds);
    const dialogueLayout = getPetDialogueExpandedLayout(
        petBounds,
        desktopState.preferences.avatarDialogueBubbleExtraTop,
        desktopState.preferences.avatarDialogueBubbleExtraWidth
    );
    desktopState.petWindow.bounds = petBounds;
    applyPetWindowLayout(dialogueLayout, { updateWindow: false });
    persistDesktopState();

    console.log('[window:pet] create', {
        bounds: dialogueLayout.expandedBounds,
        avatarBounds: dialogueLayout.baseBounds,
        visible: Boolean(petState.visible),
        skipTaskbar: desktopState.preferences.petSkipTaskbar
    });
    petWindow = desktopPlatformAdapter.createWindow({
        bounds: dialogueLayout.expandedBounds,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        movable: true,
        alwaysOnTop: true,
        skipTaskbar: desktopState.preferences.petSkipTaskbar,
        show: Boolean(petState.visible),
        title: 'AILIS Pet'
    });

    desktopPlatformAdapter.applyWindowBehavior(petWindow, {
        alwaysOnTop: true,
        alwaysOnTopLevel: 'screen-saver',
        visibleOnAllWorkspaces: true,
        visibleOnFullScreen: true
    });
    openExternalLinks(petWindow);
    hookRendererDiagnostics(petWindow, 'pet');
    hookWindowPersistence('petWindow', petWindow);
    petWindow.webContents.on('before-mouse-event', onPetDragMouse);
    petWindow.webContents.on('render-process-gone', finishPetDrag);
    petWindow.on('blur', finishPetDrag);
    petWindow.on('hide', finishPetDrag);
    petWindow.on('hide', stopPetCursorTracking);
    petWindow.on('show', startPetCursorTracking);

    petWindow.on('close', (event) => {
        console.log('[window:pet] close', { isQuitting });
        if (isQuitting) {
            return;
        }
        event.preventDefault();
        petWindow.hide();
        hideChatWindow();
    });

    petWindow.on('closed', () => {
        console.log('[window:pet] closed');
        petWindow = null;
        petWindowLayout = null;
        petDialogueCollapsedBounds = null;
        petDialogueExtraTop = 0;
        petDialogueExtraWidth = 0;
        petMousePassthroughEnabled = false;
        petDragState = null;
        stopPetCursorTracking();
    });

    void loadWindowContent(petWindow, 'pet.html').catch((error) => {
        console.error('[window] 桌宠窗口加载失败：', error);
    });
    setPetMousePassthrough(true, { force: true });
    if (petWindow.isVisible()) startPetCursorTracking();
    if (!desktopState.petWindow.visible) {
        petWindow.hide();
    }
}

function createChatWindow() {
    const chatState = desktopState.chatWindow;
    const chatBounds = clampBoundsToDisplay(chatState.bounds, CHAT_MIN_WIDTH, CHAT_MIN_HEIGHT);

    chatWindow = desktopPlatformAdapter.createWindow({
        bounds: chatBounds,
        frame: false,
        transparent: false,
        backgroundColor: '#f8fbff',
        hasShadow: true,
        resizable: true,
        show: false,
        skipTaskbar: false,
        alwaysOnTop: true,
        title: 'AILIS Chat'
    });

    openExternalLinks(chatWindow);
    hookRendererDiagnostics(chatWindow, 'chat');
    hookWindowContextMenu(chatWindow, 'chat');
    hookWindowPersistence('chatWindow', chatWindow);

    chatWindow.on('close', (event) => {
        console.log('[window:chat] close', { isQuitting });
        if (isQuitting) {
            return;
        }
        event.preventDefault();
        chatWindow.hide();
    });

    chatWindow.on('closed', () => {
        console.log('[window:chat] closed');
        chatWindow = null;
    });

    void loadWindowContent(chatWindow, 'chat.html')
        .then(() => {
            if (desktopState.chatWindow.visible || taskInteractionPreview || process.argv.includes('--show-chat')) {
                chatWindow.show();
            }
        })
        .catch((error) => {
            console.error('[window] 聊天窗口加载失败：', error);
        });
}

function createControlWindow(options = {}) {
    const controlState = desktopState.controlWindow;
    const controlBounds = clampBoundsToDisplay(
        controlState.bounds,
        CONTROL_MIN_WIDTH,
        CONTROL_MIN_HEIGHT
    );
    const showWhenReady = Boolean(options.showWhenReady || controlState.visible);

    controlWindow = desktopPlatformAdapter.createWindow({
        bounds: controlBounds,
        minWidth: CONTROL_MIN_WIDTH,
        minHeight: CONTROL_MIN_HEIGHT,
        frame: false,
        transparent: false,
        backgroundColor: '#f4f6f8',
        hasShadow: true,
        resizable: true,
        show: showWhenReady,
        skipTaskbar: false,
        title: 'AILIS Control Panel'
    });
    controlWindow.__ailisDidFinishLoad = false;
    controlWindow.__ailisShowWhenReady = showWhenReady;
    console.log('[window:control] create', {
        bounds: controlBounds,
        showWhenReady
    });
    if (showWhenReady) {
        controlWindow.focus();
    }

    openExternalLinks(controlWindow);
    hookRendererDiagnostics(controlWindow, 'control');
    hookWindowContextMenu(controlWindow, 'control');
    hookWindowPersistence('controlWindow', controlWindow);

    controlWindow.on('close', (event) => {
        console.log('[window:control] close', { isQuitting });
        if (isQuitting) {
            return;
        }
        event.preventDefault();
        controlWindow.hide();
    });

    controlWindow.on('closed', () => {
        console.log('[window:control] closed');
        controlWindow = null;
        controlWindowLoadPromise = null;
    });

    controlWindowLoadPromise = loadWindowContent(controlWindow, 'control.html')
        .then(() => {
            if (!controlWindow || controlWindow.isDestroyed()) {
                return;
            }
            controlWindow.__ailisDidFinishLoad = true;
            if (controlWindow.__ailisShowWhenReady) {
                if (!controlWindow.isVisible()) {
                    controlWindow.show();
                }
            }
        })
        .catch((error) => {
            console.error('[window] 控制面板加载失败：', error);
        });
}

function createAgentLabWindow(options = {}) {
    const display = screen.getPrimaryDisplay();
    const workArea = display.workArea;
    const width = Math.min(Math.max(1280, AGENT_LAB_MIN_WIDTH), Math.max(AGENT_LAB_MIN_WIDTH, workArea.width - 48));
    const height = Math.min(Math.max(840, AGENT_LAB_MIN_HEIGHT), Math.max(AGENT_LAB_MIN_HEIGHT, workArea.height - 48));
    const bounds = clampBoundsToDisplay(
        {
            x: Math.round(workArea.x + (workArea.width - width) / 2),
            y: Math.round(workArea.y + (workArea.height - height) / 2),
            width,
            height
        },
        AGENT_LAB_MIN_WIDTH,
        AGENT_LAB_MIN_HEIGHT
    );
    const showWhenReady = Boolean(options.showWhenReady);

    agentLabWindow = desktopPlatformAdapter.createWindow({
        bounds,
        minWidth: AGENT_LAB_MIN_WIDTH,
        minHeight: AGENT_LAB_MIN_HEIGHT,
        frame: false,
        transparent: false,
        backgroundColor: '#0f172a',
        hasShadow: true,
        resizable: true,
        show: false,
        skipTaskbar: false,
        title: 'AILIS Agent Analysis Lab'
    });
    agentLabWindow.__ailisDidFinishLoad = false;
    agentLabWindow.__ailisShowWhenReady = showWhenReady;
    console.log('[window:agent-lab] create', {
        bounds,
        showWhenReady
    });

    openExternalLinks(agentLabWindow);
    hookRendererDiagnostics(agentLabWindow, 'agent-lab');
    hookWindowContextMenu(agentLabWindow, 'agent-lab');

    agentLabWindow.on('close', (event) => {
        console.log('[window:agent-lab] close', { isQuitting });
        if (isQuitting) {
            return;
        }
        event.preventDefault();
        agentLabWindow.hide();
    });

    agentLabWindow.on('closed', () => {
        console.log('[window:agent-lab] closed');
        agentLabWindow = null;
        agentLabWindowLoadPromise = null;
    });

    agentLabWindowLoadPromise = loadWindowContent(agentLabWindow, 'agent-lab.html')
        .then(() => {
            if (!agentLabWindow || agentLabWindow.isDestroyed()) {
                return;
            }
            agentLabWindow.__ailisDidFinishLoad = true;
            if (agentLabWindow.__ailisShowWhenReady) {
                agentLabWindow.show();
                agentLabWindow.focus();
            }
        })
        .catch((error) => {
            console.error('[window] Agent 分析台加载失败：', error);
        });
}

function refreshTrayMenu() {
    if (!tray) {
        return;
    }

    const menu = Menu.buildFromTemplate([
        {
            label: petWindow?.isVisible() ? menuText('hidePet') : menuText('showPet'),
            click: () => {
                if (!petWindow) {
                    createPetWindow();
                    return;
                }
                if (petWindow.isVisible()) {
                    petWindow.hide();
                    hideChatWindow();
                } else {
                    petWindow.show();
                    petWindow.focus();
                }
            }
        },
        ...buildControlMenuTemplate({ includeTaskbarToggle: true }),
        ...(editablePeriphery ? [{label: menuText('openPeriphery'), click: () => {
            void shell.openPath(editablePeriphery.root).then(error => { if (error) console.warn('[periphery]', error); });
        }}] : [])
    ]);

    tray.setContextMenu(menu);
    tray.setToolTip(menuText('trayTooltip'));
}

function createTray() {
    tray = new Tray(makeTrayIcon());
    tray.on('double-click', () => {
        if (!petWindow) {
            createPetWindow();
            return;
        }
        petWindow.show();
        petWindow.focus();
    });
    refreshTrayMenu();
}

async function updateSpeechMode(nextMode) {
    const preferences = applyPreferencesPatch({
        speechMode: nextMode
    });
    const normalizedMode = normalizeSpeechMode(nextMode);
    if (normalizedMode !== 'cosyvoice3') {
        return preferences;
    }
    const voiceWarmup = await warmupDesktopSpeechMode(normalizedMode, {
        waitForCompletion: true,
        reason: 'speech_mode_enabled'
    });
    return {
        ...preferences,
        voiceWarmup
    };
}

function updatePreferredMicDevice(nextDeviceId) {
    return applyPreferencesPatch({
        preferredMicDeviceId: nextDeviceId
    });
}

function updateRecognitionMode(nextMode) {
    return applyPreferencesPatch({
        recognitionMode: nextMode
    });
}

function restoreDefaultPreferences() {
    return applyPreferencesPatch({
        ...getDefaultState().preferences,
        llmApiKeyAction: 'clear',
        visionLlmApiKeyAction: 'clear',
        elevenLabsApiKeyAction: 'clear'
    });
}

async function chooseAILISStateDir() {
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择 AILIS 本地状态目录',
        defaultPath: getPersistedAILISStateDir(),
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    return {
        ok: true,
        path: result.filePaths[0]
    };
}

async function chooseVoiceRuntimeRoot() {
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择 CosyVoice3 本地语音安装目录',
        defaultPath: getPersistedVoiceRuntimeRoot(),
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    const selectedPath = path.resolve(result.filePaths[0]);
    return {
        ok: true,
        path: selectedPath,
        runtimeRoot: selectedPath
    };
}

async function chooseRuntimeAssetMigrationRoot(payload = {}) {
    const assetId = String(payload?.assetId || '').trim();
    const manager = getRuntimeAssetManager();
    const definition = manager.getDefinition(assetId);
    const roots = manager.getRoots();
    const sourcePath = definition ? manager.resolveAssetPath(definition) : '';
    const recommendedRoot = definition
        ? roots.recommended[definition.preferredRoot || 'runtimes'] || roots.recommended.runtimes
        : roots.recommended.runtimes;
    const defaultPath = sourcePath
        ? path.dirname(path.join(recommendedRoot, path.basename(sourcePath)))
        : recommendedRoot;
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择运行时资产迁移目录',
        defaultPath,
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    const targetRoot = path.resolve(result.filePaths[0]);
    return {
        ok: true,
        path: targetRoot,
        targetRoot,
        plan: assetId ? await getRuntimeAssetManager().planMigration(assetId, targetRoot) : null
    };
}

async function describeVllmLocalModelPath(modelPath) {
    const normalizedPath = String(modelPath || '').trim();
    const result = {
        ok: false,
        path: normalizedPath,
        name: normalizedPath ? path.basename(normalizedPath) : '',
        suggestedModelName: '',
        format: 'unknown',
        canUseVllm: false,
        complete: false,
        weightFiles: [],
        blockers: [],
        warnings: []
    };
    if (!normalizedPath) {
        result.blockers.push('没有选择模型目录。');
        return result;
    }
    const stat = await fsp.stat(normalizedPath).catch(() => null);
    if (!stat?.isDirectory()) {
        result.blockers.push('请选择一个模型文件夹。');
        return result;
    }
    const entries = await fsp.readdir(normalizedPath, { withFileTypes: true }).catch(() => []);
    const fileNames = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    const lowerNames = new Set(fileNames.map((name) => name.toLowerCase()));
    const hasConfig = lowerNames.has('config.json');
    const hasTokenizer = fileNames.some((name) => /^(tokenizer|vocab|merges|sentencepiece|spiece).*\.?(json|txt|model)?$/i.test(name));
    const weightFiles = fileNames
        .filter((name) => /\.(safetensors|bin|pt|gguf)$/i.test(name))
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 12);
    const hasGguf = weightFiles.some((name) => /\.gguf$/i.test(name));
    const hasTransformersWeights = weightFiles.some((name) => /\.(safetensors|bin|pt)$/i.test(name));
    if (hasGguf && !hasTransformersWeights) {
        result.format = 'GGUF（更适合 Ollama）';
        result.blockers.push('这个目录看起来是 GGUF；vLLM 不适合直接部署，建议改用 Ollama。');
    } else if (hasConfig && hasTransformersWeights) {
        result.format = hasTokenizer ? 'HF/ModelScope Transformers' : 'HF/ModelScope 权重目录';
        if (!hasTokenizer) {
            result.blockers.push('缺少 tokenizer/vocab/merges/sentencepiece 等分词器文件，请确认选择的是完整模型根目录。');
        } else {
            result.complete = true;
            result.canUseVllm = true;
        }
    } else if (hasTransformersWeights) {
        result.format = '权重目录';
        result.blockers.push('检测到权重文件，但没有看到 config.json；请确认选择的是完整 HF/ModelScope 模型根目录。');
    } else {
        result.blockers.push('没有检测到 safetensors/bin/pt/gguf 权重文件，请确认选择的是模型根目录。');
    }
    const safeBaseName = (result.name || 'local-model')
        .replace(/[_\s]+/g, '-')
        .replace(/[^A-Za-z0-9./-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '') || 'local-model';
    result.suggestedModelName = `local-${safeBaseName}`.slice(0, 120);
    result.weightFiles = weightFiles;
    result.ok = result.blockers.length === 0;
    return result;
}

async function chooseVllmLocalModelFolder() {
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择本地 vLLM 模型目录',
        properties: ['openDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    return describeVllmLocalModelPath(result.filePaths[0]);
}

async function chooseVllmDownloadFolder(payload = {}) {
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择 vLLM 模型安装目录',
        defaultPath: payload.defaultPath || 'F:\\models',
        properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    return {
        ok: true,
        ...inspectDownloadTarget({
            downloadDir: result.filePaths[0],
            modelId: payload.modelId || '',
            modelSizeBytes: payload.modelSizeBytes || 0
        })
    };
}

async function chooseOllamaLocalModelPath() {
    const result = await dialog.showOpenDialog(controlWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择 Ollama 本地模型文件或目录',
        properties: ['openFile', 'openDirectory'],
        filters: [
            { name: 'Ollama / HF 模型', extensions: ['gguf', 'safetensors', 'json'] },
            { name: '所有文件', extensions: ['*'] }
        ]
    });
    if (result.canceled || !result.filePaths?.[0]) {
        return {
            ok: false,
            canceled: true
        };
    }
    return describeOllamaLocalModelPath(result.filePaths[0]);
}

async function chooseChatFiles(sourceWindow = null) {
    const result = await dialog.showOpenDialog(sourceWindow || chatWindow || BrowserWindow.getFocusedWindow() || petWindow, {
        title: '选择要交给 AILIS 的文件',
        properties: ['openFile', 'multiSelections'],
        filters: [
            { name: '所有文件', extensions: ['*'] }
        ]
    });
    if (result.canceled || !result.filePaths?.length) {
        return {
            ok: false,
            canceled: true,
            files: []
        };
    }
    return describeChatFilePaths(result.filePaths);
}


function registerIpc() {
    ipcMain.on('ailis:get-preferences-sync', (event) => {
        event.returnValue = { ...getRendererPreferences(), taskInteractionPreview, taskInteractionEnabled: true };
    });

    ipcMain.handle('ailis:get-preferences', () => getRendererPreferences());
    ipcMain.handle('ailis:get-control-panel-state', () => getControlPanelState());
    ipcMain.handle('ailis:save-preferences', async (_event, payload = {}) => {
        // The chat picker may have been waiting for permission while another window changed providers.
        if (_event.sender === chatWindow?.webContents && payload?.llmModel &&
            getResolvedLlmSettings().provider !== 'ailis-cloud') {
            return getRendererPreferences();
        }
        const preferences = applyPreferencesPatch(payload);
        if ('speechMode' in (payload || {}) && normalizeSpeechMode(payload.speechMode) === 'cosyvoice3') {
            const voiceWarmup = await warmupDesktopSpeechMode('cosyvoice3', {
                waitForCompletion: true,
                reason: 'preferences_saved'
            });
            return {
                ...preferences,
                voiceWarmup
            };
        }
        return preferences;
    });
    ipcMain.handle('ailis:restore-default-preferences', () => restoreDefaultPreferences());
    ipcMain.handle('ailis:choose-ailis-state-dir', () => chooseAILISStateDir());
    ipcMain.handle('ailis:voice-runtime-choose-install-dir', () => chooseVoiceRuntimeRoot());
    ipcMain.handle('ailis:chat-files-choose', (event) =>
        chooseChatFiles(BrowserWindow.fromWebContents(event.sender))
    );
    ipcMain.handle('ailis:chat-files-describe', async (_event, payload = {}) =>
        describeChatFilePaths(payload?.paths || payload?.filePaths || [])
    );

    ipcMain.handle('ailis:toggle-chat-window', () => toggleChatWindow());
    ipcMain.handle('ailis:show-chat-window', () => {
        showChatWindow();
        return true;
    });
    ipcMain.handle('ailis:hide-chat-window', () => {
        hideChatWindow();
        return false;
    });
    ipcMain.handle('ailis:show-control-panel', () => showControlPanel());
    ipcMain.handle('ailis:show-agent-lab', () => showAgentLabWindow());
    ipcMain.handle('ailis:show-control-menu', (event) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        return showControlMenu(sourceWindow || petWindow);
    });
    ipcMain.handle('ailis:show-text-edit-menu', (event, payload = {}) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        return showTextEditMenu(sourceWindow || BrowserWindow.getFocusedWindow(), payload || {});
    });
    ipcMain.handle('ailis:minimize-current-window', (event) => minimizeWindowFromEvent(event));
    ipcMain.handle('ailis:toggle-maximize-current-window', (event) => toggleMaximizeWindowFromEvent(event));
    ipcMain.handle('ailis:get-current-window-state', (event) => getWindowControlState(getWindowFromIpcEvent(event)));
    ipcMain.handle('ailis:close-current-window', (event) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        sourceWindow?.hide();
        return true;
    });
    ipcMain.handle('ailis:set-speech-mode', (_event, mode) => updateSpeechMode(mode));
    ipcMain.handle('ailis:set-recognition-mode', (_event, mode) => updateRecognitionMode(mode));
    ipcMain.handle('ailis:set-preferred-mic-device', (_event, deviceId) => updatePreferredMicDevice(deviceId));
    ipcMain.handle('ailis:voice-runtime-diagnose', async () =>
        getVoiceRuntimeBootstrap().diagnose()
    );
    ipcMain.handle('ailis:voice-runtime-status', async () =>
        getVoiceRuntimeBootstrap().getBootstrapStatus()
    );
    ipcMain.handle('ailis:voice-runtime-bootstrap', async (_event, payload = {}) =>
        bootstrapVoiceRuntime(payload || {})
    );
    ipcMain.handle('ailis:runtime-components-status', async () =>
        getRuntimeComponentsState()
    );
    ipcMain.handle('ailis:runtime-components-install', async (_event, payload = {}) =>
        installRuntimeComponents(payload || {})
    );
    ipcMain.handle('ailis:runtime-assets-scan', async () =>
        getRuntimeAssetManager().scan()
    );
    ipcMain.handle('ailis:runtime-assets-delete', async (_event, payload = {}) =>
        getRuntimeAssetManager().deleteAsset(payload?.assetId || payload?.id || '', payload || {})
    );
    ipcMain.handle('ailis:runtime-assets-choose-migration-root', async (_event, payload = {}) =>
        chooseRuntimeAssetMigrationRoot(payload || {})
    );
    ipcMain.handle('ailis:runtime-assets-migrate', async (_event, payload = {}) => {
        const result = await getRuntimeAssetManager().migrateAsset(
            payload?.assetId || payload?.id || '',
            payload?.targetRoot || payload?.path || '',
            payload || {}
        );
        if (result?.preferencePatch && Object.keys(result.preferencePatch).length) {
            applyPreferencesPatch(result.preferencePatch);
        }
        return result;
    });
    ipcMain.handle('ailis:set-pet-dialogue-expanded', (_event, payload = {}) =>
        setPetDialogueWindowExpanded(
            Boolean(payload.expanded),
            payload.extraTop,
            payload.extraWidth
        )
    );
    ipcMain.handle('ailis:vision-capture', async (event, payload = {}) =>
        captureVisionSnapshot(event, payload)
    );
    ipcMain.handle('ailis:cloud-models', () => listAilisCloudModels());
    require('./chatgpt-desktop.cjs').registerPlan({
        ipcMain, hasLegacyGrant: require('./desktop-llm-provider.cjs').hasLegacyGrant,
        windows: () => [chatWindow, controlWindow],
        trusted: event => [[chatWindow,'chat.html'], [controlWindow,'control.html']].some(([window, page]) => {
            if (!window || window.isDestroyed() || event.sender !== window.webContents ||
                event.senderFrame !== event.sender.mainFrame) return false;
            const target = buildRendererUrl(page);
            const url = path.isAbsolute(target) ? pathToFileURL(target).href : target;
            return event.senderFrame.url.split(/[?#]/)[0] === url;
        })
    });
    ipcMain.handle('ailis:open-astra-browser', async event => {
        if (!chatWindow || chatWindow.isDestroyed() || event.sender !== chatWindow.webContents ||
            event.senderFrame !== event.sender.mainFrame) return false;
        const page = buildRendererUrl('chat.html');
        const expected = path.isAbsolute(page) ? pathToFileURL(page).href : page;
        if (event.senderFrame.url.split(/[?#]/)[0] !== expected) return false;
        try {
            return await openPairedAstraBrowser(url => shell.openExternal(url));
        } catch {
            return false;
        }
    });
    ipcMain.handle('ailis:llm-health-check', async (_event, payload = {}) => {
        const currentSettings = getResolvedLlmSettings();
        const incomingSettings = payload?.settings || {};
        const incomingProvider = normalizeLlmProvider(
            incomingSettings.provider ||
                incomingSettings.llmProvider ||
                currentSettings.provider
        );
        const incomingApiKey = normalizeLlmApiKey(
            incomingSettings.apiKey ||
                incomingSettings.llmApiKey ||
                ''
        );
        const selectedApiKey = getPersistedLlmApiKeyById(
            incomingProvider,
            incomingSettings.apiKeySelectedId || incomingSettings.llmApiKeySelectedId || ''
        );
        const fallbackApiKey = isLocalLlmProvider(incomingProvider)
            ? selectedApiKey || getPersistedLlmApiKeyForProvider(incomingProvider) || getEnvironmentLlmApiKey(incomingProvider)
            : selectedApiKey || getPersistedLlmApiKeyForProvider(incomingProvider) || getEnvironmentLlmApiKey(incomingProvider);
        const settings = payload?.settings
            ? buildTemporaryLlmSettings({
                ...currentSettings,
                ...incomingSettings,
                provider: incomingProvider,
                apiKey: incomingApiKey || fallbackApiKey || ''
            })
            : getResolvedLlmSettings();
        return checkDesktopLlmProvider(settings, {
            includeToolCall: payload?.includeToolCall !== false,
            includeVision: payload?.includeVision !== false,
            timeoutMs: payload?.timeoutMs || settings.timeoutMs
        });
    });
    ipcMain.handle('ailis:vision-llm-health-check', async (_event, payload = {}) => {
        const settings = buildTemporaryVisionLlmSettings(payload?.settings || {});
        if (!settings.model) {
            return {
                ok: false,
                summary: '请先填写支持图片输入的视觉模型 ID。',
                checks: {},
                capabilities: getProviderCapabilities(settings)
            };
        }
        const result = await checkDesktopLlmProvider(settings, {
            includeToolCall: false,
            includeVision: true,
            forceVision: true,
            timeoutMs: Math.min(
                Number(payload?.timeoutMs || settings.timeoutMs) || DEFAULT_VISION_LLM_REQUEST_TIMEOUT_MS,
                30000
            )
        });
        result.ok = Boolean(result.ok && result.checks?.vision?.ok);
        if (!result.ok && result.checks?.vision?.skipped) {
            result.summary = '当前 Provider/模型未声明视觉能力，请选择明确支持图片输入的模型。';
        } else if (!result.ok) {
            result.summary = `视觉模型未通过图片输入测试：${result.summary || '请检查模型、地址和 Key。'}`;
        }
        return result;
    });
    ipcMain.handle('ailis:vllm-model-catalog-search', async (_event, payload = {}) =>
        searchVllmModelCatalog(payload || {})
    );
    ipcMain.handle('ailis:ollama-model-catalog-search', async (_event, payload = {}) =>
        searchOllamaModelCatalog(payload || {})
    );
    ipcMain.handle('ailis:vllm-runtime-diagnose', async (_event, payload = {}) =>
        getVllmLocalDeployer().diagnose(payload || {})
    );
    ipcMain.handle('ailis:vllm-runtime-status', async () =>
        getVllmLocalDeployer().getStatus()
    );
    ipcMain.handle('ailis:vllm-runtime-deploy', async (_event, payload = {}) =>
        getVllmLocalDeployer().start(payload || {})
    );
    ipcMain.handle('ailis:vllm-runtime-cancel', async () =>
        getVllmLocalDeployer().cancel()
    );
    ipcMain.handle('ailis:vllm-local-model-folder-choose', async () =>
        chooseVllmLocalModelFolder()
    );
    ipcMain.handle('ailis:vllm-local-model-path-describe', async (_event, payload = {}) =>
        describeVllmLocalModelPath(payload?.path || payload?.modelPath || payload || '')
    );
    ipcMain.handle('ailis:vllm-download-folder-choose', async (_event, payload = {}) =>
        chooseVllmDownloadFolder(payload || {})
    );
    ipcMain.handle('ailis:ollama-runtime-diagnose', async (_event, payload = {}) =>
        getOllamaLocalRuntime().diagnose(payload || {})
    );
    ipcMain.handle('ailis:ollama-local-model-path-choose', async () =>
        chooseOllamaLocalModelPath()
    );
    ipcMain.handle('ailis:ollama-local-model-path-describe', async (_event, payload = {}) =>
        describeOllamaLocalModelPath(payload?.path || payload?.modelPath || payload || '')
    );
    ipcMain.handle('ailis:ollama-runtime-status', async () =>
        getOllamaLocalRuntime().getStatus()
    );
    ipcMain.handle('ailis:ollama-installed-models-inspect', async (_event, payload = {}) =>
        getOllamaLocalRuntime().inspectInstalledModels(payload || {})
    );
    ipcMain.handle('ailis:ollama-runtime-deploy', async (_event, payload = {}) =>
        getOllamaLocalRuntime().start(payload || {})
    );
    ipcMain.handle('ailis:ollama-runtime-cancel', async () =>
        getOllamaLocalRuntime().cancel()
    );
    ipcMain.handle('ailis:memory-snapshot', async (_event, payload = {}) =>
        ensureAILISGateway().getMemorySnapshot(payload || {})
    );
    ipcMain.handle('ailis:memory-search', async (_event, payload = {}) =>
        ensureAILISGateway().searchMemory(payload.query || payload.text || '', payload || {})
    );
    ipcMain.handle('ailis:memory-update-block', async (_event, payload = {}) =>
        ensureAILISGateway().updateMemoryBlock(payload.key || '', payload.value || payload.content || '')
    );
    ipcMain.handle('ailis:memory-reset-affinity', async (_event, payload = {}) =>
        ensureAILISGateway().resetMemoryAffinity(payload.score)
    );
    ipcMain.handle('ailis:memory-clear', async (_event, payload = {}) =>
        ensureAILISGateway().clearMemory(payload || {})
    );
    ipcMain.handle('ailis:memory-forget', async (_event, payload = {}) =>
        ensureAILISGateway().forgetMemory(payload || {})
    );
    ipcMain.handle('ailis:memory-save-secret', async (_event, payload = {}) =>
        ensureAILISGateway().saveMemorySecret(payload || {})
    );
    ipcMain.handle('ailis:memory-delete-secret', async (_event, payload = {}) =>
        ensureAILISGateway().deleteMemorySecret(payload.name || payload.id || '')
    );
    ipcMain.handle('ailis:raw-memory-status', async () =>
        ensureAILISGateway().getRawMemoryStatus()
    );
    ipcMain.handle('ailis:raw-memory-replay', async (_event, payload = {}) =>
        ensureAILISGateway().replayRawMemory(payload || {})
    );
    ipcMain.handle('ailis:raw-memory-sessions', async (_event, payload = {}) =>
        ensureAILISGateway().listRawMemorySessions(Number(payload.limit) || 100)
    );
    ipcMain.handle('ailis:memory-profile-state', async () =>
        ensureAILISGateway().getUserProfileCurationState()
    );
    ipcMain.handle('ailis:memory-profile-curate', async (_event, payload = {}) =>
        ensureAILISGateway().curateUserProfile(payload || {})
    );
    ipcMain.handle('ailis:memory-profile-rebuild', async (_event, payload = {}) =>
        ensureAILISGateway().rebuildUserProfile(payload || {})
    );
    ipcMain.handle('ailis:chat-history-load', async (_event, payload = {}) =>
        ensureAILISChatHistoryStore().getSession(payload.sessionId || payload.sessionKey || 'main')
    );
    ipcMain.handle('ailis:chat-history-save', async (_event, payload = {}) =>
        ensureAILISChatHistoryStore().saveSession(
            payload.sessionId || payload.sessionKey || 'main',
            payload.messages || []
        )
    );
    ipcMain.handle('ailis:chat-history-clear', async (_event, payload = {}) =>
        ensureAILISChatHistoryStore().clearSession(payload.sessionId || payload.sessionKey || 'main')
    );
    ipcMain.handle('ailis:chat-history-status', async () =>
        ensureAILISChatHistoryStore().getStatus()
    );
    ipcMain.on('ailis:vision-region-selected', (event, payload = {}) => {
        completeVisionRegionSelection(event, payload.selection || payload);
    });
    ipcMain.on('ailis:vision-region-cancelled', (event) => {
        cancelVisionRegionSelection(event);
    });
    ipcMain.handle('ailis:llm-chat', async (_event, payload = {}) => callDesktopLlm(payload));
    ipcMain.handle('ailis:tts-prepare-spoken-reply', async (_event, payload = {}) => {
        const { appendSpeechDiagnostic } = require('./ailis-speech-diagnostics.cjs');
        const trace = (stage, data = {}) => appendSpeechDiagnostic(getPersistedAILISStateDir(), { ...data, stage, traceId: payload.traceId });
        try {
            const { prepareSpokenReply } = require('./ailis-spoken-reply.cjs');
            const persona = ensureAILISGateway().memoryRuntime?.state?.blocks?.persona?.value || '';
            return await prepareSpokenReply({
                text: payload.text,
                persona,
                trace,
                painted: payload.joinedArms === true,
                callModel: (request) => callDesktopLlmProvider(getResolvedLlmSettings(), request)
            });
        } catch (error) {
            trace('request_failed', { reason: 'rewrite_exception' });
            return { ok: false, error: error?.message || String(error) };
        }
    });
    ipcMain.on('ailis:tts-diagnostic', (_event, payload = {}) => {
        require('./ailis-speech-diagnostics.cjs').appendSpeechDiagnostic(getPersistedAILISStateDir(), payload);
    });
    ipcMain.handle('ailis:tts-synthesize', async (_event, payload = {}) => callDesktopTts(payload));
    const stopWakeListeners = require('./wake-word-host.cjs').registerWakeWord({
        ipcMain,
        getMode: () => normalizeRecognitionMode(desktopState?.preferences?.recognitionMode),
        getWords: () => desktopState?.preferences?.wakeWords,
        root: app.isPackaged ? path.join(process.resourcesPath, 'ailis-wake-model') : path.join(__dirname, '..', 'build-cache', 'ailis-wake-model')
    });
    app.once('before-quit', stopWakeListeners);
    ipcMain.handle('ailis:asr-transcribe', async (_event, audioBytes) => {
        if (!desktopASRManager) {
            throw new Error('本地语音识别管理器尚未初始化');
        }

        return desktopASRManager.transcribeAudioBytes(audioBytes);
    });
    ipcMain.handle('ailis:assistant-status', async () => getAssistantStatusSnapshot());
    ipcMain.handle('ailis:assistant-tool-surface', async () => getAgentToolSurface());
    ipcMain.handle('ailis:assistant-validate-tool-surface', async () => validateAgentToolSurface());
    ipcMain.handle('ailis:assistant-history', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().getHistory(Number(payload.limit) || 200);
    });
    ipcMain.handle('ailis:assistant-send-message', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().sendMessage(payload.content || '', {
            timeoutMs: Number(payload.timeoutMs) || undefined
        });
    });
    ipcMain.handle('ailis:assistant-abort-run', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().abortRun(payload.runId || '');
    });
    ipcMain.handle('ailis:assistant-list-sessions', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().listSessions(Number(payload.limit) || 20);
    });
    ipcMain.handle('ailis:assistant-set-session-key', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().setSessionKey(payload.sessionKey || '');
    });
    ipcMain.handle('ailis:assistant-patch-session', async (_event, payload = {}) => {
        await syncAgentRuntimeSelection({ ensureReady: true });
        return ensureAssistantGateway().patchSession(payload || {});
    });
    ipcMain.handle('ailis:gateway-status', async () =>
        getAILISGatewayStatusEnsuringStarted('status_request')
    );
    ipcMain.handle('ailis:gateway-tools-list', async () => {
        await ensureAILISGatewayStarted('tools_list');
        return ensureAILISGateway().listTools();
    });
    ipcMain.handle('ailis:gateway-tools-call', async (_event, payload = {}) => {
        await ensureAILISGatewayStarted('tool_call');
        return ensureAILISGateway().callTool(payload || {});
    });
    ipcMain.handle('ailis:gateway-agent-run', async (_event, payload = {}) => {
        await ensureAILISGatewayStarted('agent_run');
        return ensureAILISGateway().runAgent({
            ...(payload || {}),
            llmSettings: resolveAgentRunLlmSettings(payload?.llmSettings)
        });
    });
    ipcMain.handle('ailis:task-current-session', (_event, payload = {}) => ensureTaskInteraction().currentSession(payload));
    ipcMain.handle('ailis:task-session-list', () => ensureTaskInteraction().sessionListForIPC());
    ipcMain.handle('ailis:task-switch-session', (_event, payload = {}) => ensureTaskInteraction().switchSession(payload));
    ipcMain.handle('ailis:task-proactive', async (_event, payload = {}) => {
        await ensureAILISGatewayStarted('task_interaction_proactive');
        return ensureTaskInteraction().proactive(payload);
    });
    ipcMain.handle('ailis:task-snapshot', async (_event, payload = {}) => {
        const host = ensureTaskInteraction();
        await host.prepare(payload.sessionId);
        return host.snapshotForIPC(payload.sessionId, payload.since, undefined, payload.incremental === true);
    });
    ipcMain.handle('ailis:task-receipt', (_event, payload = {}) => ensureTaskInteraction().receipt(payload));
    ipcMain.handle('ailis:task-submit', async (_event, payload = {}) => {
        await ensureAILISGatewayStarted('task_interaction');
        return ensureTaskInteraction().submit(payload);
    });
    ipcMain.handle('ailis:task-stop', (_event, payload = {}) => ensureTaskInteraction().stop(payload));
    ipcMain.handle('ailis:task-answer-user-input', (_event, payload = {}) => ensureTaskInteraction().answerUserInput(payload));
    ipcMain.handle('ailis:task-confirm-recovery', (_event, payload = {}) => ensureTaskInteraction().confirmRecovery(payload));
    ipcMain.handle('ailis:task-resource', (_event, payload = {}) => ensureTaskInteraction().readResourceForIPC(payload));
    ipcMain.handle('ailis:task-tool-output', (_event, payload = {}) => ensureTaskInteraction().readToolOutput(payload));
    ipcMain.handle('ailis:task-reveal-file', (_event, payload = {}) => {
        const result = ensureTaskInteraction().locateFile(payload);
        shell.showItemInFolder(result.path);
        return { ok: true, changedSince: result.changedSince };
    });
    ipcMain.handle('ailis:gateway-agent-interrupt', async (_event, payload = {}) =>
        ensureAILISGateway().interruptAgentRun(payload || {})
    );
    ipcMain.handle('ailis:gateway-audit-list', async (_event, payload = {}) => ({
        ok: true,
        entries: await ensureAILISGateway().readAuditEntries(Number(payload.limit) || 100)
    }));
    ipcMain.handle('ailis:agent-lab-runs', async (_event, payload = {}) =>
        ensureAILISGateway().listAgentAnalysisRuns(Number(payload.limit) || 40)
    );
    ipcMain.handle('ailis:agent-lab-analysis', async (_event, payload = {}) =>
        ensureAILISGateway().analyzeAgentRun(payload.runId || '', {
            transcriptLimit: Number(payload.transcriptLimit || payload.limit || 2000)
        })
    );
    ipcMain.handle('ailis:agent-lab-run', async (_event, payload = {}) =>
        ensureAILISGateway().runAgentAnalysis({
            ...(payload || {}),
            llmSettings: resolveAgentRunLlmSettings(payload?.llmSettings)
        })
    );
    ipcMain.handle('ailis:agent-lab-continue', async (_event, payload = {}) =>
        ensureAILISGateway().continueAgentAnalysis({
            ...(payload || {}),
            llmSettings: resolveAgentRunLlmSettings(payload?.llmSettings)
        })
    );
    ipcMain.handle('ailis:agent-lab-interrupt', async (_event, payload = {}) =>
        ensureAILISGateway().interruptAgentRun({
            ...(payload || {}),
            source: payload?.source || 'agent-analysis-lab'
        })
    );

    ipcMain.on('ailis:begin-drag-pet-window', (event) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        if (!petWindow || sourceWindow !== petWindow) {
            return;
        }

        const cursor = screen.getCursorScreenPoint();
        const baseBounds = petDialogueCollapsedBounds
            ? { ...petDialogueCollapsedBounds }
            : petWindow.getBounds();
        petDragState = {
            cursor,
            baseBounds,
            lastAppliedBounds: { ...baseBounds },
            lastAppliedExpandedBounds: null,
            extraTop: petDialogueExtraTop,
            extraWidth: petDialogueExtraWidth
        };
    });

    ipcMain.on('ailis:drag-pet-window', (event, payload = {}) => {
        if (!petWindow) {
            return;
        }
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        if (sourceWindow && sourceWindow !== petWindow) {
            return;
        }

        if (petDragState) petDragState.moving = true;
        movePetWindow(payload);
    });

    ipcMain.on('ailis:end-drag-pet-window', (event) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        if (sourceWindow && sourceWindow !== petWindow) {
            return;
        }
        finishPetDrag();
    });

    ipcMain.on('ailis:set-pet-mouse-passthrough', (event, payload = {}) => {
        const sourceWindow = BrowserWindow.fromWebContents(event.sender);
        if (!petWindow || sourceWindow !== petWindow) {
            return;
        }
        setPetMousePassthrough(Boolean(payload.enabled));
    });

    ipcMain.on('ailis:chat-send-message', (_event, payload = {}) => {
        petWindow?.webContents.send('ailis:chat-send-message', payload);
        showChatWindow();
    });

    ipcMain.on('ailis:chat-control', (_event, payload = {}) => {
        petWindow?.webContents.send('ailis:chat-control', payload);
    });

    ipcMain.on('ailis:pet-chat-event', (_event, payload = {}) => {
        if (chatWindow) {
            chatWindow.webContents.send('ailis:chat-event', payload);
        }
    });

    ipcMain.on('ailis:chat-state-sync-request', () => {
        petWindow?.webContents.send('ailis:chat-state-sync-request', {});
    });
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (petWindow) {
            petWindow.show();
            petWindow.focus();
        }
        showChatWindow();
    });
}

app.whenReady().then(async () => {
    desktopState = loadDesktopState(app);
    process.env.AILIS_PROJECT_ROOT = getProjectRoot();
    process.env.AILIS_USER_DATA = app.getPath('userData');
    if (worldServiceOnly) {
        const { startUnifiedWorldService } = require(process.env.AILIS_WORLD_SERVICE_MODULE);
        // Do not start the general HTTP gateway, GUI, ASR/TTS warmups or config writer.
        await startUnifiedWorldService({
            gateway: ensureAILISGateway(), sourceRoot: getProjectRoot(),
            stateDir: getPersistedAILISStateDir(), getLlmSettings: getResolvedLlmSettings,
            shutdown: () => app.quit()
        });
        return;
    }
    configureCosyVoice3Runtime();
    if (!desktopState.preferences.llmBaseUrl || desktopState.preferences.llmBaseUrl === 'https://api.openai.com/v1') {
        desktopState.preferences.llmBaseUrl = DEFAULT_LLM_BASE_URL;
    }
    if (!desktopState.preferences.llmModel) {
        desktopState.preferences.llmModel = DEFAULT_LLM_MODEL;
    }
    desktopState.preferences.backendBaseUrl = resolveDesktopBackendBaseUrl();
    desktopState.preferences.backendMode = normalizeBackendMode(
        desktopState.preferences.backendMode || DEFAULT_BACKEND_MODE
    );
    desktopState.preferences.conversationMode = normalizeConversationMode(
        desktopState.preferences.conversationMode || DEFAULT_CONVERSATION_MODE
    );
    desktopState.preferences.agentRuntimeGatewayUrl = normalizeAgentRuntimeGatewayUrl(
        desktopState.preferences.agentRuntimeGatewayUrl ||
        desktopState.preferences.openclawGatewayUrl ||
        DEFAULT_AGENT_RUNTIME_GATEWAY_URL
    );
    desktopState.preferences.openclawGatewayUrl = normalizeAgentRuntimeGatewayUrl(
        desktopState.preferences.openclawGatewayUrl ||
        desktopState.preferences.agentRuntimeGatewayUrl ||
        DEFAULT_AGENT_RUNTIME_GATEWAY_URL
    );
    desktopState.preferences.llmProvider = normalizeLlmProvider(
        desktopState.preferences.llmProvider || DEFAULT_LLM_PROVIDER
    );
    desktopState.preferences.llmBaseUrl = normalizeLlmBaseUrl(
        desktopState.preferences.llmBaseUrl || DEFAULT_LLM_BASE_URL
    );
    desktopState.preferences.llmModel = normalizeLlmModel(
        desktopState.preferences.llmModel || DEFAULT_LLM_MODEL
    );
    desktopState.preferences.llmApiKey = normalizeLlmApiKey(
        desktopState.preferences.llmApiKey || ''
    );
    desktopState.preferences.llmTemperature = normalizeLlmTemperature(
        desktopState.preferences.llmTemperature ?? DEFAULT_LLM_TEMPERATURE
    );
    desktopState.preferences.llmRequestTimeoutMs = normalizeLlmRequestTimeoutMs(
        desktopState.preferences.llmRequestTimeoutMs || DEFAULT_LLM_REQUEST_TIMEOUT_MS
    );
    desktopState.preferences.elevenLabsApiBase = normalizeElevenLabsApiBase(
        desktopState.preferences.elevenLabsApiBase || DEFAULT_ELEVENLABS_API_BASE
    );
    desktopState.preferences.elevenLabsApiKey = normalizeElevenLabsApiKey(
        desktopState.preferences.elevenLabsApiKey || DEFAULT_ELEVENLABS_API_KEY
    );
    desktopState.preferences.elevenLabsVoiceId = normalizeElevenLabsVoiceId(
        desktopState.preferences.elevenLabsVoiceId || DEFAULT_ELEVENLABS_VOICE_ID
    );
    desktopState.preferences.elevenLabsModelId = normalizeElevenLabsModelId(
        desktopState.preferences.elevenLabsModelId || DEFAULT_ELEVENLABS_MODEL_ID
    );
    desktopState.preferences.elevenLabsLanguageCode = normalizeElevenLabsLanguageCode(
        desktopState.preferences.elevenLabsLanguageCode || DEFAULT_ELEVENLABS_LANGUAGE_CODE
    );
    desktopState.preferences.elevenLabsOutputFormat = normalizeElevenLabsOutputFormat(
        desktopState.preferences.elevenLabsOutputFormat || DEFAULT_ELEVENLABS_OUTPUT_FORMAT
    );
    desktopState.preferences.elevenLabsTimeoutMs = normalizeElevenLabsTimeoutMs(
        desktopState.preferences.elevenLabsTimeoutMs || DEFAULT_ELEVENLABS_TIMEOUT_MS
    );
    desktopState.preferences.elevenLabsOptimizeStreamingLatency = normalizeElevenLabsOptimizeStreamingLatency(
        desktopState.preferences.elevenLabsOptimizeStreamingLatency ?? DEFAULT_ELEVENLABS_OPTIMIZE_STREAMING_LATENCY
    );
    desktopState.preferences.elevenLabsStability = normalizeElevenLabsStability(
        desktopState.preferences.elevenLabsStability ?? DEFAULT_ELEVENLABS_STABILITY
    );
    desktopState.preferences.elevenLabsSimilarityBoost = normalizeElevenLabsSimilarityBoost(
        desktopState.preferences.elevenLabsSimilarityBoost ?? DEFAULT_ELEVENLABS_SIMILARITY_BOOST
    );
    desktopState.preferences.elevenLabsStyle = normalizeElevenLabsStyle(
        desktopState.preferences.elevenLabsStyle ?? DEFAULT_ELEVENLABS_STYLE
    );
    desktopState.preferences.elevenLabsSpeed = normalizeElevenLabsSpeed(
        desktopState.preferences.elevenLabsSpeed ?? DEFAULT_ELEVENLABS_SPEED
    );
    desktopState.preferences.elevenLabsUseSpeakerBoost = normalizeElevenLabsUseSpeakerBoost(
        desktopState.preferences.elevenLabsUseSpeakerBoost ?? DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST
    );
    desktopState.preferences.elevenLabsVoiceProfiles = normalizeElevenLabsVoiceProfiles(
        desktopState.preferences.elevenLabsVoiceProfiles,
        desktopState.preferences
    );
    desktopState.preferences.computerControlEnabled = normalizeComputerControlEnabled(
        desktopState.preferences.computerControlEnabled ?? DEFAULT_COMPUTER_CONTROL_ENABLED
    );
    desktopState.preferences.chunkedTtsEnabled = normalizeChunkedTtsEnabled(
        desktopState.preferences.chunkedTtsEnabled ?? DEFAULT_CHUNKED_TTS_ENABLED
    );
    desktopState = saveDesktopState(app, desktopState);
    desktopASRManager = new DesktopASRManager({
        app,
        getRuntimePaths: () => getVoiceRuntimeBootstrap().getPaths()
    });
    Menu.setApplicationMenu(null);
    registerMediaPermissionHandlers();
    protocol.handle(LOCAL_RESOURCE_PROTOCOL, handleLocalResourceProtocol);

    protocol.handle(SPEECH_MODEL_PROTOCOL, handleSpeechModelProtocol);
    try {
        editablePeriphery = require('./periphery/host.cjs').startPeriphery(app, WebContentsView);
    } catch (error) {
        console.warn('[periphery] Not started:', error.message);
    }
    registerIpc();
    liveChip = require('./live/host.cjs').installLiveChip({
        loadWindowContent,
        getChat: () => chatWindow,
        onActivity: payload => {
            if (petWindow && !petWindow.isDestroyed() && !petWindow.webContents.isDestroyed())
                petWindow.webContents.send('ailis:chat-control', { type:'live-activity', ...payload });
        }
    });
    void ensureAILISGatewayStarted('app_ready').catch((error) => {
        console.warn('[ailis-gateway] 启动失败：', error.message || error);
    });
    createPetWindow();
    createChatWindow();
    if (desktopState.controlWindow?.visible) {
        createControlWindow();
    }
    createTray();

    const initialSpeechMode = normalizeSpeechMode(desktopState?.preferences?.speechMode);
    warmupDesktopSpeechMode(initialSpeechMode, {
        delayMs: COSYVOICE3_WARMUP_DELAY_MS
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createPetWindow();
            createChatWindow();
            if (desktopState.controlWindow?.visible) {
                createControlWindow();
            }
            if (!tray) {
                createTray();
            }
        } else if (petWindow) {
            petWindow.show();
        }
    });
});

let drainingTaskLog = false;
app.on('before-quit', event => {
    if (taskInteraction?.writes.size) {
        event.preventDefault();
        if (!drainingTaskLog) {
            drainingTaskLog = true;
            void taskInteraction.drainAll().finally(() => {
                drainingTaskLog = false;
                app.quit();
            });
        }
        return;
    }
    console.log('[app] before-quit');
    if (editablePeriphery) {
        void editablePeriphery.close().catch(error => console.warn('[periphery]', error.message));
        editablePeriphery = null;
    }
    isQuitting = true;
    liveChip?.dispose();
    quickControls?.dispose();
    if (visionRegionSelectionRequest) {
        cancelVisionRegionSelection();
    }
    desktopASRManager?.close?.();
    const gatewayShutdown = assistantGateway?.shutdown?.();
    gatewayShutdown?.catch?.(() => {});
    const runtimeShutdown = agentRuntimeSupervisor?.shutdown?.();
    runtimeShutdown?.catch?.(() => {});
    const humanGatewayShutdown = ailisGateway?.stop?.();
    humanGatewayShutdown?.catch?.(() => {});
    closeCosyVoice3TTS();
});

app.on('will-quit', () => {
    console.log('[app] will-quit');
});

app.on('quit', (_event, exitCode) => {
    console.log('[app] quit', { exitCode });
});

app.on('window-all-closed', () => {
    console.log('[app] window-all-closed');
    // 托盘常驻形态下，窗口全部关闭并不等于退出应用。
});
