// Cheek cradle, R12, 1536 x 2560 drawing coordinates. The rig is asymmetric.
// Control the elbow, then swing the forearm around it. Interpolating the
// two wrist positions directly would collapse the arm halfway to the face.
const deg = Math.PI / 180;
const direction = (x, y) => Math.atan2(y, x) / deg;
const rest = {
    L: [568, 724, 490, 930, 342, 1131, 150],
    R: [994, 726, 1072, 941, 1198, 1140, 34]
};

// Seconds, elbow x/y, forearm heading, projected forearm length, palm heading.
// R catches the weight first. L comes in below the jaw and lets go first.
// On the way down the wrists open away from the cheeks before the elbows drop.
const route = {
    R: [
        [.27, 1052, 944, 71, 220, 46],
        [.44, 1041, 931, 121, 178, 107],
        [.55, 1038, 908, 171, 145, 161],
        [.65, 1005, 880, 223, 178, 228],
        [.78, 951, 841, 247, 262, 280],
        [.93, 920, 814, 260, 331, 298],
        [1.15, 922, 819, 258.6, 343, 297],
        [1.42, 924, 812, 258.9, 341, 298],
        [1.88, 923, 817, 258.7, 342, 297],
        [2.23, 929, 823, 258, 340, 298],
        [2.56, 933, 835, 259, 330, 296],
        [2.76, 952, 863, 253, 291, 290],
        [2.97, 992, 907, 219, 202, 232],
        [3.13, 1030, 919, 170, 151, 171],
        [3.30, 1033, 939, 109, 180, 106],
        [3.57, 1072, 943, 53, 232, 35],
        [3.73, 1074, 940, 56, 236, 33]
    ],
    L: [
        [.39, 519, 941, 116, 229, 134],
        [.56, 525, 932, 67, 182, 84],
        [.7, 527, 905, 7, 146, 15],
        [.83, 565, 885, -47, 187, -57],
        [.98, 614, 850, -68, 275, -101],
        [1.2, 644, 836, -72, 327, -107],
        [1.48, 646, 830, -71.6, 325, -106],
        [1.91, 644, 835, -72, 326, -107],
        [2.16, 638, 847, -72.9, 322, -108],
        [2.38, 615, 866, -68, 295, -103],
        [2.58, 565, 899, -48, 190, -59],
        [2.74, 535, 923, 12, 151, 19],
        [2.9, 524, 934, 71, 177, 79],
        [3.16, 497, 942, 124, 235, 141],
        [3.39, 488, 929, 128, 249, 152]
    ]
};

// Monotone tangents: pass through breakdowns at speed, ease only when a
// component changes direction. No hand-size parameter, even in the passing pose.
function sample(points, i, t, j) {
    const a = points[i], b = points[i + 1], dt = b[0] - a[0], u = (t - a[0]) / dt;
    const slope = (x, y) => (y[j] - x[j]) / (y[0] - x[0]);
    const d = slope(a, b);
    const tangent = s => s * d <= 0 ? 0 : 2 * s * d / (s + d);
    const from = i ? tangent(slope(points[i - 1], a)) : 0;
    const to = points[i + 2] ? tangent(slope(b, points[i + 2])) : 0;
    return a[j] + (b[j] - a[j]) * u * u * (3 - 2 * u) +
        dt * u * (1 - u) * ((1 - u) * from - u * to);
}

export function cheekArcs() {
    const channels = {};
    for (const side of ['L', 'R']) {
        const [sx, sy, ex, ey, wx, wy, hand] = rest[side];
        const upper = direction(ex - sx, ey - sy), fore = direction(wx - ex, wy - ey);
        const uLen = Math.hypot(ex - sx, ey - sy), fLen = Math.hypot(wx - ex, wy - ey);
        const start = [ex, ey, fore, fLen, hand];
        const points = [[.17, ...start], ...route[side], [side === 'L' ? 3.6 : 3.9, ...start]];
        let i = 0;
        for (let frame = 1; frame <= Math.round(points.at(-1)[0] * 60); frame++) {
            const t = frame / 60;
            while (t > points[i + 1][0]) i++;
            const value = j => sample(points, i, Math.max(t, points[0][0]), j);
            const x = value(1) - sx, y = value(2) - sy;
            const record = (part, angle, length) => {
                const c = Math.cos(angle * deg), s = Math.sin(angle * deg);
                const key = (k, v) => (channels['Arc' + part + k + side] ??= []).push(t, v);
                key('C', (c - 1) / 2);
                key('S', s);
                if (part !== 'H') {
                    key('K', (length - 1) * c);
                    key('T', (length - 1) * s);
                }
            };
            record('U', direction(x, y) - upper, Math.hypot(x, y) / uLen);
            record('F', value(3) - fore, value(4) / fLen);
            record('H', value(5) - hand, 1);
        }
    }
    return channels;
}

// A spoken cue can cancel the pet and start Speak in the same tick. Keep
// only the outgoing arm route on the rig clock; the new face/voice starts now.
// Never crossfade a raised wrist straight through the centre of its rotation.
export function cheekExit(curves, time, clock) {
    if (time < .44 || time >= 3.9) return null;
    const lifting = time < 1.2;
    const start = lifting ? time : Math.max(time, 2.16);
    const end = lifting ? .17 : 3.9;
    const duration = Math.min(.62, Math.abs(end - start) * .55);
    const arms = curves.filter(c => c.Id.startsWith('ParamArc') || c.Id.startsWith('ParamArmFront'));
    return (now, pose, set) => {
        const dt = now - clock;
        if (dt >= duration) return false;
        const u = dt / duration;
        const frame = (start + (end - start) * u) * 60;
        const i = Math.floor(frame), f = frame - i;
        for (const { Id, samples } of arms) {
            const v = samples[i] + (samples[i + 1] - samples[i]) * f;
            // During the smile, settle into the first release key without
            // replaying the held expression or snapping to the exit pose.
            const hold = Math.max(0, 1 - dt / .09);
            const value = time < start ? v + (samples[Math.round(time * 60)] - samples[Math.round(start * 60)]) * hold : v;
            pose[Id] = value;
            set(Id, Id.startsWith('ParamArmFront') ? Number(value >= .5) : value);
        }
        return true;
    };
}
