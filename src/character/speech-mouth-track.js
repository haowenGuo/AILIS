// Store one level per 10 ms of source audio, not a second copy of the PCM.
// A centered filter smooths short fluctuations without delaying every syllable.
export function createMouthTrack(buffer, { gain, noiseFloor, smoothingSeconds }) {
    const hop = Math.max(1, Math.round(buffer.sampleRate / 100));
    const count = Math.ceil(buffer.length / hop);
    const energy = new Float32Array(count);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const samples = buffer.getChannelData(channel);
        for (let i = 0; i < count; i++) {
            const start = i * hop, end = Math.min(start + hop, samples.length);
            let sum = 0;
            for (let j = start; j < end; j++) sum += samples[j] * samples[j];
            energy[i] += sum / ((end - start) * buffer.numberOfChannels);
        }
    }
    const hz = buffer.sampleRate / hop;
    const radius = Math.max(1, Math.round(smoothingSeconds * hz));
    const levels = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const rms = Math.sqrt(energy[i]);
        if (rms <= noiseFloor) continue;
        const value = Math.min(1, rms * gain);
        for (let j = Math.max(0, i - radius + 1); j < Math.min(count, i + radius); j++) {
            levels[j] += value * (radius - Math.abs(j - i)) / (radius * radius);
        }
    }
    const duration = buffer.duration;
    return seconds => {
        if (!Number.isFinite(seconds) || seconds < 0 || seconds >= duration) return 0;
        const position = seconds * hz - .5; // Each level is centered in its bin.
        const index = Math.floor(position), t = position - index;
        return (levels[index] ?? 0) * (1 - t) + (levels[index + 1] ?? 0) * t;
    };
}
