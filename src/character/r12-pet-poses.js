import { isBoard, directionalBoard, boardCurves, extensionIds } from './r12-touch-boards.js';
import { directionalTouches, mirroredAnkles, touchScores } from './r12-touch-poses.js';

// Absolute R12 keyforms [seconds, value, ...]. The base clip supplies the
// unlisted channels, including the finger deformers. L/R here are screen sides.
const shut = [.42, 1, .64, .04, .98, .04, 1.32, .95, 1.64, 1];
const stretchEyes = [.87, .9, 1.28, .02, 2.18, .02, 2.7, .92, 3.21, 1];
const scores = {
    ...touchScores,
    cuddle: {
        EyeLOpen: shut, EyeROpen: shut,
        AilisAngleZ: [.58, 3.6, .92, 4.3, 1.55, -3.9, 2.2, -.4],
        Lean: [.69, 2.45, 1.64, -2.25, 2.29, 0],
        ShoulderL: [.65, -5, 1.14, -9, 1.62, -4, 2.21, -10],
        ShoulderR: [.71, -4, 1.23, -8, 1.67, -6, 2.24, -10],
        FringeFollow: [.78, -.23, 1.23, .29, 1.76, -.21, 2.22, 0]
    },
    sparkle: {
        EyeBallX: [.34, .49, 1.14, .48, 1.43, 0], EyeBallY: [.35, .52, 1.08, .48, 1.52, .02],
        AilisAngleZ: [.86, 3.9, 1.6, 2.2, 2.15, 0],
        ShoulderR: [.57, -2, .94, 7, 1.56, 5, 2.18, -8],
        ElbowR: [.42, 40, .89, 112, 1.48, 110, 2.17, 22],
        WristR: [.71, -7, 1.02, 15, 1.33, -9, 1.6, 11, 2.12, 3]
    },
    peekAway: {
        EyeBallX: [.29, -.64, .95, -.61, 1.31, .37, 1.75, 0],
        AilisAngleZ: [.64, -4.6, 1.03, -4.1, 1.67, 2.7, 2.17, .2],
        Lean: [.71, -3.1, 1.68, 2.2, 2.24, .3], Weight: [.77, -.48, 1.72, .24, 2.22, 0],
        HairFollow: [.81, .19, 1.39, -.28, 1.98, .14, 2.21, 0]
    },
    highFive: {
        ShoulderR: [.35, -6, .8, 10, 1.08, 6, 1.37, 9, 1.97, -8],
        ElbowR: [.28, 16, .73, 106, .97, 115, 1.28, 101, 1.57, 105, 2.11, 17],
        WristR: [.52, -9, .85, 13, 1.12, -6, 1.38, 9, 1.93, 3],
        ElbowL: [.8, 19, 1.6, 12, 2.05, 5], EyeBallX: [.36, .48, .87, .46, 1.3, 0],
        Lean: [.48, -1, .92, 3.3, 1.46, 1.7, 2.1, 0],
        AilisAngleZ: [.78, -2.6, 1.32, -1.8, 1.96, 0], Weight: [.94, .43, 1.97, .02]
    },
    showSkirt: {
        ShoulderL: [.53, -12, 1.14, 1, 2.21, -2, 2.9, -10],
        ShoulderR: [.64, -12, 1.31, -1, 2.3, 2, 3, -10],
        ElbowL: [.43, 4, .99, 27, 2.19, 17, 2.9, 5], ElbowR: [.6, 4, 1.21, 18, 2.14, 29, 3, 5],
        WristL: [1.15, -14, 2.18, -6, 2.93, 3], WristR: [1.21, -8, 2.13, -14, 2.95, 3],
        Weight: [.91, -.57, 1.29, -.48, 2.13, .55, 2.91, 0],
        Lean: [.96, -2.6, 2.14, 2.4, 2.92, 0], AilisAngleZ: [1.01, 3.6, 2.21, -3.2, 2.95, 0],
        EyeBallY: [.51, -.48, 1.9, -.33, 2.32, 0], SkirtFollow: [1.1, .37, 2.27, -.42, 2.78, .09, 3, 0]
    },
    toe: {
        EyeBallY: [.33, -.56, 1.53, -.54, 1.96, 0], EyeBallX: [.39, .32, 1.48, .34, 1.87, 0],
        AilisAngleY: [.63, -5.8, 1.46, -5.3, 2.05, 0], AilisAngleZ: [.85, 3.7, 1.76, 2, 2.25, 0],
        Lean: [.62, -2.4, 1.42, -2.1, 2.24, 0], Weight: [.62, -.58, 1.59, -.55, 2.22, 0],
        KneeR: [.29, 0, .72, .78, 1.03, .16, 1.35, .7, 1.83, 0],
        AnkleR: [.36, 0, .76, -4.6, 1.07, .8, 1.43, -4.2, 1.87, 0],
        ElbowL: [.78, 25, 1.42, 21, 2.07, 5], WristL: [.82, -12, 1.56, -6, 2.16, 3]
    },
    stretch: {
        EyeLOpen: stretchEyes, EyeROpen: stretchEyes,
        ShoulderL: [.46, -12, 1.37, 14, 2.34, 11, 3.36, -10],
        ShoulderR: [.49, -12, 1.5, 12, 2.43, 14, 3.47, -10],
        ElbowL: [.52, 10, 1.43, 47, 2.35, 38, 3.4, 4], ElbowR: [.51, 8, 1.61, 39, 2.41, 47, 3.49, 4],
        WristL: [1.55, -15, 2.42, -9, 3.42, 3], WristR: [1.67, -11, 2.47, -16, 3.51, 3],
        AilisAngleY: [.47, -1.8, 1.58, 3.1, 2.42, 2.4, 3.22, -1],
        AilisAngleZ: [1.37, -2.6, 2.54, 2.5, 3.43, 0], Lean: [1.32, -2, 2.42, 2.1, 3.36, 0]
    },
    rhythm: {
        Weight: [.65, -.51, 1.4, .52, 2.15, -.48, 2.9, .46, 3.56, 0],
        Lean: [.67, -3.1, 1.42, 3.1, 2.17, -3, 2.92, 2.7, 3.63, 0],
        AilisAngleZ: [.76, -2.5, 1.51, 2.4, 2.26, -2.3, 3.01, 2.1, 3.67, 0],
        ElbowL: [.69, 52, 1.44, 12, 2.19, 57, 2.94, 10, 3.66, 3],
        ElbowR: [.62, 12, 1.37, 56, 2.12, 14, 2.87, 52, 3.65, 3],
        KneeR: [.66, .49, 1.37, 0, 2.14, .5, 2.89, 0], KneeL: [.63, 0, 1.38, .47, 2.13, 0, 2.88, .47, 3.57, 0],
        HairFollow: [.85, .22, 1.6, -.22, 2.35, .21, 3.1, -.2, 3.71, 0],
        SkirtFollow: [.81, .33, 1.56, -.33, 2.31, .3, 3.06, -.28, 3.69, 0]
    }
};

// Bake only the altered channels once on first use. Curves are immutable and
// share the original player's 60 Hz sampler, wrist delay and interruption fade.
const variants = new WeakMap();
// Mirroring a rotation negates its sine but preserves its cosine.
const reverse = new Set(['AilisAngleZ', 'Lean', 'Weight', 'EyeBallX', 'HairFollow', 'SkirtFollow',
    'ArcUSR', 'ArcUSL', 'ArcFSR', 'ArcFSL']);
const reflect = key => key.replace(/([LR])(?=Open$|Y$|$)/, side => side === 'R' ? 'L' : 'R');
// These R12 deformers are not present on the standard motion tracks. Keep
// their release times with their ids so even interrupted releases are tracked.
export const touchRelease = {
    ParamTouchTravelL: .32, ParamTouchTravelR: .32,
    ...Object.fromEntries(extensionIds.map(id => [id,.32])),
    ParamKneeL: .36, ParamKneeR: .36, ParamAnkleL: .36, ParamAnkleR: .36,
    ParamStageNearL: .55, ParamStageNearR: .55, ParamStageOfferL: .55, ParamStageOfferR: .55
};

function bake(track, keys, sign, duration) {
    const samples = new Float32Array(duration * 60 + 1);
    const start = track?.samples[0] ?? 0;
    let at = 0, lastTime = 0, lastValue = start;
    for (let i = 0; i < samples.length; i++) {
        const t = i / 60;
        while (at < keys.length && t >= keys[at]) {
            lastTime = keys[at];
            lastValue = sign * keys[at + 1];
            at += 2;
        }
        if (at === keys.length) samples[i] = lastValue;
        else {
            const u = (t - lastTime) / (keys[at] - lastTime);
            samples[i] = lastValue + (sign * keys[at + 1] - lastValue) * u * u * (3 - 2 * u);
        }
    }
    return samples;
}

export function petCurves(clip, key, side) {
    const mirror = side === 'L' && (directionalBoard(key) || directionalTouches.has(key) || key === 'highFive' || key === 'toe' || key === 'wave');
    if (!isBoard(key) && !scores[key] && !(key === 'wave' && mirror)) return null;
    if (!variants.has(clip)) variants.set(clip, new Map());
    const cache = variants.get(clip), id = key + (mirror ? ':L' : '');
    if (cache.has(id)) return cache.get(id);
    if (isBoard(key)) {
        const curves = boardCurves(clip,key,side);
        cache.set(id,curves);
        return curves;
    }
    const tracks = new Map(clip.curves.map(c => [c.Id, c]));
    if (key === 'wave') {
        for (const channel of ['Shoulder', 'Elbow', 'Wrist']) {
            const l = tracks.get('Param' + channel + 'L'), r = tracks.get('Param' + channel + 'R');
            tracks.set(l.Id, { ...l, samples: r.samples });
            tracks.set(r.Id, { ...r, samples: l.samples });
        }
    } else {
        for (const [channel, keys] of Object.entries(scores[key])) {
            const Id = 'Param' + (mirror ? reflect(channel) : channel);
            const source = tracks.get(Id);
            const flip = mirror && (reverse.has(channel) ||
                (mirroredAnkles.has(key) && channel.startsWith('Ankle')));
            const samples = bake(source, keys, flip ? -1 : 1, clip.duration);
            tracks.set(Id, { Id, samples, lag: source?.lag ?? 0, span: source?.span ?? touchRelease[Id] ?? .36 });
        }
    }
    const curves = [...tracks.values()];
    cache.set(id, curves);
    return curves;
}
