// Material/face cue for one authored two-beat transition. Only consult
// existing structured choices; never resolve a future intent, add an
// action, change speech text or play anything before its audio starts.
export function waveHeartTake(wave,heart){
    const a=wave?.performance,b=heart?.performance;
    if(wave?.motion!=='none' || heart?.motion!=='none' || a?.rightHand!=='招手' ||
        a.leftHand || a.hands || b?.hands!=='比心' || b.leftHand || b.rightHand)return;
    // Preserve explicit gaze, eyelid and head direction. The hands still
    // get the approved material when the face is owned by another cue.
    if(b.gaze || a.eyes || b.eyes || a.head || b.head)return 'original';
    // The shy take already averts the eyes as the waving hand comes down.
    if(a.gaze)return a.gaze==='躲闪' && wave.emotion==='shy' ? 'bashful' : 'original';
    const style=b.style ?? a.style;
    if(style)return ({俏皮:'playful',矜持:'bashful',优雅:'tender'})[style] ?? 'original';
    const expressions={shy:'bashful',happy:'playful',victory:'playful',love:'tender',comforting:'tender',relaxed:'tender'};
    if([wave,heart].some(x=>x.emotion!=='neutral'&&!Object.hasOwn(expressions,x.emotion)))return 'original';
    // The tender take has the longest, softest timing of the four.
    if(wave.emotion!=='shy' && heart.emotion!=='shy' && (a.tempo??b.tempo)==='舒缓')return 'tender';
    return expressions[wave.emotion] ?? expressions[heart.emotion] ?? 'original';
}

// One synthesis per authored span; prefetch at most one while the current
// audio plays. Never estimate a boundary from text length or a wall clock.
export async function playSpokenBeats({ beats, synthesize, play, isCurrent, onBeat, director, joined=false }) {
    const prepare = text => Promise.resolve().then(() => isCurrent() && synthesize(text))
        .then(audio => ({ audio }), error => ({ error }));
    let pending = prepare(beats[0].text);
    let heartTake;
    for (let i = 0; i < beats.length; i++) {
        const { audio, error } = await pending;
        if (!isCurrent()) return;
        if (error || !audio) throw error || new Error('No spoken audio');
        let started = false;
        await play(audio, beats[i].text, duration => {
            if (started || !isCurrent()) return;
            started = true;
            const seconds=duration??audio.duration, next=beats[i+1];
            const beat=director ? director.resolve(beats[i], {
                duration:seconds,hasNext:!!next,joined,index:i
            }) : beats[i];
            // No speculative gesture selection or text-based timing. Carry the known
            // span of this audio when another directed beat is due to follow.
            const armSpan=joined && beat.performance && (next?.performance || next?.intent) &&
                Number.isFinite(seconds) && seconds>0 ? seconds : undefined;
            const take=heartTake;
            heartTake=armSpan ? waveHeartTake(beat,next) : undefined;
            onBeat(beat, i, armSpan, take ?? heartTake);
            director?.remember(beat);
            if (i + 1 < beats.length && isCurrent()) pending = prepare(beats[i + 1].text);
        }, isCurrent);
        if (!isCurrent()) return;
        if (!started) throw new Error('Spoken audio did not start');
    }
}
