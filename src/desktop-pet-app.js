import { liveFeedback } from './live/pet.js';
import { createR12 } from './character/fixed-r12.js';
import { installAvatarDialogueBubble } from './avatar-dialogue-bubble.js';
import { installPetMouseHitTest } from './pet-mouse-hit-test.js';
import { installPetInteractions } from './pet-interactions.js';
import { R12PetPerformance } from './character/r12-pet-performance.js';
import { createPetHitTest } from './character/r12-pet-hit.js';
import { TTSAudioPlayer } from './tts-audio-player.js';
import { ChatTTSSystem } from './chat-tts-system.js';
import { createChatService } from './chat-service.js';
import { createSpeechProvider } from './speech-provider.js';
import { applyDesktopPreferencesToConfig } from './config.js';
import { setUiLanguage } from './i18n.js';

function emitDesktopChatEvent(payload) {
    window.ailisDesktop?.emitChatEvent?.(payload);
}

window.addEventListener('DOMContentLoaded', async () => {
    const petShellEl = document.getElementById('pet-shell');
    const canvasContainerEl = document.getElementById('canvas-container');
    const initialPreferences = window.ailisDesktop?.preferences || {};
    const runtimeUrl = new URL(window.location.href);
    let activeNativeVoiceId = runtimeUrl.searchParams.get('ttsVoice')?.trim() || '';
    applyDesktopPreferencesToConfig(initialPreferences);
    setUiLanguage(initialPreferences.uiLanguage || 'zh-CN');
    const avatar = createR12();
    installAvatarDialogueBubble({
        rootElement: petShellEl,
        variant: 'pet',
        avatarBoundsProvider: () => avatar.getAvatarHitTestBounds?.()
    });
    let chatService = createChatService(initialPreferences);
    const buildSpeechProvider = (speechMode = null, nativeVoiceId = activeNativeVoiceId) => createSpeechProvider({
        enableTTS: true,
        speechMode,
        nativeVoiceId
    });
    let speechProvider = buildSpeechProvider(initialPreferences.speechMode);
    const audioPlayer = new TTSAudioPlayer(avatar, {
        getPlaybackRate: () => speechProvider.mode === 'hosted' ? 0.9 : 1
    });
    const chatSystem = new ChatTTSSystem(avatar, audioPlayer, chatService, {
        speechProvider,
        chunkedTtsEnabled: initialPreferences.chunkedTtsEnabled
    });
    const live = liveFeedback(() => avatar, chatSystem);
    avatar.petPerformance = new R12PetPerformance(avatar, () => chatSystem.isBusy || live.busy);
    const mouseHitTest = installPetMouseHitTest({
            rootElement: petShellEl,
            canvasElement: canvasContainerEl,
            avatarBoundsProvider: () => avatar.getAvatarHitTestBounds?.(),
            preferences: initialPreferences
        });
    const removePetCursorPointListener = window.ailisDesktop?.onPetCursorPoint?.((payload = {}) => {
        mouseHitTest?.handleCursorPoint?.(payload);
        avatar.handleCursorPoint?.({ x: payload.clientX, y: payload.clientY });
    });

    window.addEventListener('ailis-chat-ui-event', (event) => {
        emitDesktopChatEvent(event.detail);
    });

    window.ailisDesktop?.onChatMessageRequest?.((payload = {}) => {
        void chatSystem.sendExternalMessage(payload.content || '', {
            attachments: payload.attachments || [],
            source: payload.source || ''
        });
    });

    window.ailisDesktop?.onChatControlRequest?.((payload = {}) => {
        if (payload.type === 'live-activity') live.update(payload);
        if (payload.type === 'avatar-input' && !chatSystem.isBusy && !live.busy) avatar.setAvatarActivity?.(payload.activity);
        if (payload.type === 'clear-conversation') {
            chatSystem.clearConversation();
        }
        if (payload.type === 'interrupt-conversation') {
            void chatSystem.interruptCurrentTurn();
        }
    });

    window.ailisDesktop?.onChatStateSyncRequest?.(() => {
        emitDesktopChatEvent({
            type: 'snapshot',
            messages: chatSystem.getTranscriptSnapshot(),
            isBusy: chatSystem.isBusy
        });
    });

    window.ailisDesktop?.onPreferencesUpdated?.(({ preferences = {} } = {}) => {
        applyDesktopPreferencesToConfig(preferences);
        setUiLanguage(preferences.uiLanguage || 'zh-CN');
        speechProvider?.dispose?.();
        speechProvider = buildSpeechProvider(preferences.speechMode);
        chatSystem.setSpeechProvider(speechProvider);
        const nextChatService = createChatService(preferences);
        if (nextChatService.conversationMode !== chatService.conversationMode) {
            chatService = nextChatService;
            chatSystem.setChatService(chatService);
            window.chatService = chatService;
        }
        chatSystem.applyRuntimePreferences(preferences);
        avatar.applyPreferences();
        mouseHitTest?.updatePreferences(preferences);
        window.speechProvider = speechProvider;
    });

    const disposeInteractions = installPetInteractions(petShellEl, avatar.petPerformance, createPetHitTest(avatar));

    window.avatar = avatar;
    window.audioPlayer = audioPlayer;
    window.chatService = chatService;
    window.chatSystem = chatSystem;
    window.speechProvider = speechProvider;
    window.setAilisSpeechVoice = ({ speechMode = 'server', nativeVoiceId = '' } = {}) => {
        activeNativeVoiceId = String(nativeVoiceId || '').trim();
        speechProvider?.dispose?.();
        speechProvider = buildSpeechProvider(speechMode, activeNativeVoiceId);
        chatSystem.setSpeechProvider(speechProvider);
        window.speechProvider = speechProvider;
        return {
            mode: speechProvider.mode,
            provider: speechProvider.getPrimaryModeLabel()
        };
    };

    const syncPetVisibility = () => {
        if (!avatar.isModelLoaded) return;
        if (document.hidden) avatar.app.ticker.stop();
        else avatar.app.ticker.start();
    };
    try {
        await avatar.mount('canvas-container');
        if (avatar.isModelLoaded) {
            document.addEventListener('visibilitychange', syncPetVisibility);
            syncPetVisibility();
        }
    } catch (error) {
        console.error('[R12] Character load failed', error);
        const warning = document.createElement('p');
        warning.setAttribute('role', 'alert');
        warning.textContent = 'AILIS R12 加载失败。请检查安装包是否完整。';
        canvasContainerEl.replaceChildren(warning);
    }

    emitDesktopChatEvent({
        type: 'snapshot',
        messages: chatSystem.getTranscriptSnapshot(),
        isBusy: chatSystem.isBusy
    });

    window.addEventListener('beforeunload', () => {
        disposeInteractions();
        document.removeEventListener('visibilitychange', syncPetVisibility);
        avatar.dispose?.();
        removePetCursorPointListener?.();
        mouseHitTest?.dispose?.();
        speechProvider?.dispose?.();
    });
});
