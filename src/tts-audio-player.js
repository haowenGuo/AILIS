import { CONFIG } from './config.js';

const TWO_PI = Math.PI * 2;

function base64ToBlob(base64Audio, mimeType) {
    const binaryString = window.atob(base64Audio);
    const bytes = new Uint8Array(binaryString.length);

    for (let index = 0; index < binaryString.length; index += 1) {
        bytes[index] = binaryString.charCodeAt(index);
    }

    return new Blob([bytes], { type: mimeType });
}


function getSafeAlignment(alignment, displayText) {
    if (!alignment?.characters?.length) {
        return null;
    }

    const joinedText = alignment.characters.join('');
    if (joinedText !== displayText) {
        return null;
    }

    return alignment;
}


function clamp(value, minimum, maximum) {
    return Math.min(Math.max(value, minimum), maximum);
}


function lerp(start, end, amount) {
    return start + (end - start) * amount;
}


export function mapAudioEnvelopeToMouthValue(envelope, articulationPulse = 1) {
    const safeEnvelope = clamp(Number(envelope) || 0, 0, 1);
    if (safeEnvelope <= CONFIG.AUDIO_LIP_SYNC_SILENCE_THRESHOLD) {
        return 0;
    }

    const gatedEnergy = clamp(
        (safeEnvelope - CONFIG.AUDIO_LIP_SYNC_SILENCE_THRESHOLD) /
            (1 - CONFIG.AUDIO_LIP_SYNC_SILENCE_THRESHOLD),
        0,
        1
    );
    const shapedEnergy = Math.pow(gatedEnergy, CONFIG.AUDIO_LIP_SYNC_RESPONSE_CURVE);
    const articulationMix = lerp(
        CONFIG.AUDIO_LIP_SYNC_SUSTAIN,
        1,
        clamp(Number(articulationPulse) || 0, 0, 1)
    );
    return clamp(
        shapedEnergy * CONFIG.AUDIO_LIP_SYNC_BOOST * articulationMix,
        0,
        CONFIG.MAX_MOUTH_OPEN
    );
}


export class TTSAudioPlayer {
    constructor(vrmSystem, { getPlaybackRate = () => 1 } = {}) {
        this.vrmSystem = vrmSystem;
        this.getPlaybackRate = getPlaybackRate;

        this.audioElement = new Audio();
        this.audioElement.preload = 'auto';

        this.audioContext = null;
        this.mediaSourceNode = null;
        this.analyserNode = null;
        this.timeDomainData = null;

        this.currentObjectUrl = null;
        this.syncRafId = 0;
        this.lipSyncEnvelope = 0;
        this.lipSyncPulsePhase = 0;
        this.lastLipSyncAudioTime = 0;
        this.activePlaybackStop = null;
    }

    async unlock() {
        try {
            await this.ensureAudioGraph();
            if (this.audioContext && this.audioContext.state === 'suspended') {
                await this.audioContext.resume();
            }
        } catch (error) {
            console.warn('⚠️ 音频上下文解锁失败，将继续尝试浏览器原生播放：', error);
        }
    }

    async playSpeech({
        audioBase64,
        audioBlob,
        mimeType,
        displayText,
        alignment,
        onTextProgress,
        onPlaybackStart,
        onPlaybackEnd,
        isCurrent = () => true
    }) {
        if (!isCurrent()) return;
        await this.stop();
        if (!isCurrent()) return;
        await this.unlock();
        if (!isCurrent()) return;
        this.resetLipSyncState();

        const safeAlignment = getSafeAlignment(alignment, displayText);
        let visibleCharCount = 0;

        if (!(audioBlob instanceof Blob) && !audioBase64) {
            throw new Error('缺少可播放的音频数据');
        }
        const blob = audioBlob instanceof Blob ? audioBlob : base64ToBlob(audioBase64, mimeType);
        this.currentObjectUrl = URL.createObjectURL(blob);

        this.audioElement.defaultPlaybackRate = this.getPlaybackRate();
        this.audioElement.preservesPitch = true;
        this.audioElement.src = this.currentObjectUrl;
        this.audioElement.currentTime = 0;
        this.audioElement.load();
        this.audioElement.playbackRate = this.audioElement.defaultPlaybackRate;

        if (!safeAlignment && onTextProgress) {
            onTextProgress(displayText);
        }

        return new Promise((resolve, reject) => {
            let settled = false;
            let mouthTrack = null;
            // Decode this utterance alongside native playback. Long recordings
            // stay on the live analyser to bound the extra decoded buffer.
            const context = this.audioContext;
            if (this.analyserNode && context?.decodeAudioData && this.vrmSystem.createAudioLipSyncTrack &&
                blob.size <= 4 * 1024 * 1024) {
                void blob.arrayBuffer().then(bytes => settled ? null : context.decodeAudioData(bytes))
                    .then(buffer => {
                        if (!settled && buffer && isCurrent())
                            mouthTrack = this.vrmSystem.createAudioLipSyncTrack(buffer);
                    })
                    .catch(() => { /* Unsupported codec: keep the live analyser. */ });
            }
            const cleanupListeners = () => {
                this.audioElement.onended = null;
                this.audioElement.onerror = null;
            };

            const settlePlayback = (callback) => {
                if (settled) {
                    return;
                }
                settled = true;
                cleanupListeners();
                this.activePlaybackStop = null;
                callback();
            };

            const finalizePlayback = () => {
                settlePlayback(() => {
                    this.stop({ settlePlayback: false }).finally(() => {
                        if (onTextProgress) {
                            onTextProgress(displayText);
                        }
                        if (onPlaybackEnd) {
                            onPlaybackEnd();
                        }
                        resolve();
                    });
                });
            };

            this.activePlaybackStop = () => {
                settlePlayback(() => resolve());
            };

            this.audioElement.onerror = () => {
                settlePlayback(() => {
                    this.stop({ settlePlayback: false }).finally(() => reject(new Error('音频资源播放失败')));
                });
            };

            this.audioElement.onended = () => {
                finalizePlayback();
            };

            this.audioElement.play()
                .then(() => {
                    if (settled) {
                        return;
                    }
                    if (this.analyserNode) {
                        this.vrmSystem.startAudioDrivenSpeech(() => {
                            const media = this.audioElement;
                            if (settled || media.paused || media.ended || media.seeking) return 0;
                            // currentTime already accounts for the selected playback rate.
                            return mouthTrack ? mouthTrack(media.currentTime) : null;
                        });
                    } else {
                        this.vrmSystem.startFallbackSpeech();
                    }
                    if (onPlaybackStart) {
                        // Gestures use elapsed seconds; subtitle alignment stays on media time.
                        onPlaybackStart(this.audioElement.duration / this.audioElement.playbackRate);
                    }

                    const syncFrame = () => {
                        if (settled || (mouthTrack && !(safeAlignment && onTextProgress))) return;
                        this.syncRafId = window.requestAnimationFrame(syncFrame);
                        if (!mouthTrack) this.updateLipSyncFromAudio();

                        if (safeAlignment && onTextProgress) {
                            visibleCharCount = this.findVisibleCharCount(
                                safeAlignment,
                                this.audioElement.currentTime,
                                visibleCharCount
                            );
                            onTextProgress(safeAlignment.characters.slice(0, visibleCharCount).join(''));
                        }
                    };

                    syncFrame();
                })
                .catch((error) => {
                    settlePlayback(() => {
                        this.stop({ settlePlayback: false }).finally(() => reject(error));
                    });
                });
        });
    }

    async stop({ settlePlayback = true } = {}) {
        if (settlePlayback && this.activePlaybackStop) {
            this.activePlaybackStop();
        }

        if (this.syncRafId) {
            window.cancelAnimationFrame(this.syncRafId);
            this.syncRafId = 0;
        }

        if (!this.audioElement.paused) {
            this.audioElement.pause();
        }

        this.audioElement.currentTime = 0;
        this.vrmSystem.stopSpeaking();
        this.resetLipSyncState();

        if (this.currentObjectUrl) {
            URL.revokeObjectURL(this.currentObjectUrl);
            this.currentObjectUrl = null;
        }
    }

    resetLipSyncState() {
        this.lipSyncEnvelope = 0;
        this.lipSyncPulsePhase = 0;
        this.lastLipSyncAudioTime = 0;
    }

    async ensureAudioGraph() {
        if (this.analyserNode) {
            return;
        }

        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
            return;
        }

        this.audioContext = new AudioContextClass();
        this.mediaSourceNode = this.audioContext.createMediaElementSource(this.audioElement);
        this.analyserNode = this.audioContext.createAnalyser();
        this.analyserNode.fftSize = 1024;
        this.analyserNode.smoothingTimeConstant = CONFIG.AUDIO_LIP_SYNC_ANALYSER_SMOOTHING;
        this.timeDomainData = new Uint8Array(this.analyserNode.fftSize);

        this.mediaSourceNode.connect(this.analyserNode);
        this.analyserNode.connect(this.audioContext.destination);
    }

    updateLipSyncFromAudio() {
        if (!this.analyserNode || !this.timeDomainData) {
            return;
        }

        this.analyserNode.getByteTimeDomainData(this.timeDomainData);

        let totalSquares = 0;
        for (const value of this.timeDomainData) {
            const sample = (value - 128) / 128;
            totalSquares += sample * sample;
        }

        const rms = Math.sqrt(totalSquares / this.timeDomainData.length);
        if (this.vrmSystem.updateAudioLipSync) {
            // Use the real audio clock, not a synthetic syllable pulse or frame count.
            const now = this.audioContext.currentTime;
            const elapsed = this.lastLipSyncAudioTime > 0 ? now - this.lastLipSyncAudioTime : 1 / 60;
            this.lastLipSyncAudioTime = now;
            this.vrmSystem.updateAudioLipSync(rms, elapsed);
            return;
        }
        const rawEnergy = clamp(
            (rms - CONFIG.AUDIO_LIP_SYNC_NOISE_FLOOR) * CONFIG.AUDIO_LIP_SYNC_GAIN,
            0,
            1
        );
        const envelopeRate = rawEnergy > this.lipSyncEnvelope
            ? CONFIG.AUDIO_LIP_SYNC_ATTACK
            : CONFIG.AUDIO_LIP_SYNC_RELEASE;
        this.lipSyncEnvelope = lerp(this.lipSyncEnvelope, rawEnergy, envelopeRate);

        const audioTime = this.audioElement.currentTime || 0;
        let deltaTime = this.lastLipSyncAudioTime > 0
            ? audioTime - this.lastLipSyncAudioTime
            : 1 / 60;
        if (!Number.isFinite(deltaTime) || deltaTime <= 0 || deltaTime > 0.12) {
            deltaTime = 1 / 60;
        }
        this.lastLipSyncAudioTime = audioTime;

        const cadence = lerp(
            CONFIG.AUDIO_LIP_SYNC_MIN_CADENCE,
            CONFIG.AUDIO_LIP_SYNC_MAX_CADENCE,
            this.lipSyncEnvelope
        );
        this.lipSyncPulsePhase = (this.lipSyncPulsePhase + deltaTime * cadence) % 1;
        const articulationPulse = Math.pow(
            0.5 - 0.5 * Math.cos(this.lipSyncPulsePhase * TWO_PI),
            CONFIG.AUDIO_LIP_SYNC_PULSE_SHAPE
        );

        this.vrmSystem.setLipSyncValue(
            mapAudioEnvelopeToMouthValue(this.lipSyncEnvelope, articulationPulse)
        );
    }

    findVisibleCharCount(alignment, currentTime, lastVisibleCharCount) {
        const charStartTimes = alignment.character_start_times_seconds || [];
        let nextVisibleCharCount = lastVisibleCharCount;

        while (
            nextVisibleCharCount < charStartTimes.length &&
            charStartTimes[nextVisibleCharCount] <= currentTime + CONFIG.TEXT_SYNC_LEAD_SECONDS
        ) {
            nextVisibleCharCount += 1;
        }

        return nextVisibleCharCount;
    }
}
