import { createR12 } from './character/fixed-r12.js';
import { installAvatarDialogueBubble } from './avatar-dialogue-bubble.js';
import { installPetMouseHitTest } from './pet-mouse-hit-test.js';
import { TTSAudioPlayer } from './tts-audio-player.js';
import { ChatTTSSystem } from './chat-tts-system.js';
import { createChatService } from './chat-service.js';
import { createSpeechProvider } from './speech-provider.js';
import { applyDesktopPreferencesToConfig } from './config.js';
import { setUiLanguage } from './i18n.js';

function emitDesktopChatEvent(payload) {
    window.ailisDesktop?.emitChatEvent?.(payload);
}

function installPetInteractions(rootElement) {
    let dragState = null;

    const resetDragState = () => {
        dragState = null;
    };

    rootElement.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) {
            return;
        }

        dragState = {
            pointerId: event.pointerId,
            startX: event.screenX,
            startY: event.screenY,
            moved: false
        };

        window.ailisDesktop?.beginDragPetWindow?.();
        rootElement.setPointerCapture?.(event.pointerId);
    });

    rootElement.addEventListener('pointermove', (event) => {
        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const totalDistance = Math.abs(event.screenX - dragState.startX) +
            Math.abs(event.screenY - dragState.startY);

        if (totalDistance > 4) {
            dragState.moved = true;
        }

        if (dragState.moved) {
            window.ailisDesktop?.dragPetWindow?.();
        }
    });

    rootElement.addEventListener('pointerup', async (event) => {
        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const wasClick = !dragState.moved;
        resetDragState();
        window.ailisDesktop?.endDragPetWindow?.();

        if (wasClick) {
            await window.ailisDesktop?.showChatWindow?.();
        }
    });

    rootElement.addEventListener('pointercancel', () => {
        resetDragState();
        window.ailisDesktop?.endDragPetWindow?.();
    });
    rootElement.addEventListener('contextmenu', async (event) => {
        event.preventDefault();
        resetDragState();
        await window.ailisDesktop?.showControlMenu?.();
    });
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
    const audioPlayer = new TTSAudioPlayer(avatar);
    let chatService = createChatService(initialPreferences);
    const buildSpeechProvider = (speechMode = null, nativeVoiceId = activeNativeVoiceId) => createSpeechProvider({
        enableTTS: true,
        speechMode,
        nativeVoiceId
    });
    let speechProvider = buildSpeechProvider(initialPreferences.speechMode);
    const chatSystem = new ChatTTSSystem(avatar, audioPlayer, chatService, {
        speechProvider,
        chunkedTtsEnabled: initialPreferences.chunkedTtsEnabled
    });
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
        if (payload.type === 'avatar-input' && !chatSystem.isBusy) avatar.setAvatarActivity?.(payload.activity);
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

    installPetInteractions(petShellEl);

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

    try {
        await avatar.init('canvas-container');
        await avatar.loadModel();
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
        avatar.dispose?.();
        removePetCursorPointListener?.();
        mouseHitTest?.dispose?.();
        speechProvider?.dispose?.();
    });
});
