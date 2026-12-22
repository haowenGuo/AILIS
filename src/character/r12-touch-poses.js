import { encores } from './r12-touch-encores.js';

// Local, silent touch responses, authored on the R12 Listen base. Times are
// seconds, values are absolute Cubism parameters. The rests intentionally
// leave the idle breath, finger rig and secondary hair motion in the player.
const softBlink = [.29, 1, .46, .03, .59, .03, .84, 1];
const smileEyes = [.38, 1, .68, .03, 1.38, .03, 1.75, .95, 2.12, 1];
const quiet = [.5, 0];
const forward = {
    AilisAngleX: quiet, AilisAngleY: quiet, AilisAngleZ: quiet,
    EyeBallX: quiet, EyeBallY: quiet, Lean: quiet, Weight: quiet,
    MouthOpenY: quiet, MouthForm: [.35, .22, 1.15, .55, 2.6, .32]
};

// StageNear and StageOffer move a whole articulated arm from rest. Do not
// stack Listen's elbow bend on top, or the fingers drift away from the ear.
const restR = { ShoulderR: quiet, ElbowR: quiet, WristR: quiet };
const restArms = { ...restR, ShoulderL: quiet, ElbowL: quiet, WristL: quiet };
const inFront = [.29, 0, .33, 1, 3.08, 1, 3.12, 0];
const handsFront = { ArmFrontL: inFront, ArmFrontR: inFront };

// Close the last finger-width between the StageNear pose and the side
// lock. The upper arm and forearm share the offset; the hand stays attached.
function touchLock(side, contact, release, reach) {
    const sign = side === 'R' ? 1 : -1;
    const hold = v => [contact - .38, 0, contact, v * reach, release, v * reach, release + .42, 0];
    return {
        ['ArcUC' + side]: hold(-.032), ['ArcUS' + side]: hold(.132 * sign),
        ['ArcFC' + side]: hold(-.024), ['ArcFS' + side]: hold(.026 * sign)
    };
}

// The default side is screen right. Eyes are named from the character's
// perspective, unlike the arms. The player reflects both when needed.
const added = Object.values(encores).flat();
// The ankle deformer uses canvas angles (not anatomical flexion).
export const mirroredAnkles = new Set(added.filter(item => item.mirror &&
    (item.score.AnkleL || item.score.AnkleR)).map(item => item.key));
export const touchScores = {
    ...Object.fromEntries(added.map(item => [item.key, item.score])),
    // Smooth the two side locks, one after the other. Release the fringe
    // after the hands move away, not as soon as the eyes open.
    fluff: {
        ...forward, ...restArms, ...handsFront,
        ...touchLock('R', 1.03, 2.28, 1.05), ...touchLock('L', 1.21, 2.49, 1.12),
        StageNearR: [.2, 0, 1.02, 1, 1.49, .91, 1.87, .995, 2.33, .94, 3.36, 0],
        StageNearL: [.31, 0, 1.21, .98, 1.68, .93, 2.1, 1, 2.54, .94, 3.55, 0],
        EyeBallY: [.39, .56, .98, .39, 2.15, 0],
        EyeLOpen: [.61, 1, .98, .02, 2.16, .02, 2.58, .94, 3.42, 1],
        EyeROpen: [.71, 1, 1.04, .03, 2.24, .02, 2.67, .97, 3.42, 1],
        AilisAngleY: [.51, 1.3, 1.37, -4.7, 2.09, -2.9, 2.74, 1.7, 3.51, 0],
        AilisAngleZ: [1.19, 2.6, 2.04, -3.1, 2.87, 1.8, 3.71, 0],
        LockFollowR: [.76, 0, 1.25, .61, 1.76, -.24, 2.29, .37, 2.74, -.39, 3.47, 0],
        LockFollowL: [.97, 0, 1.51, -.55, 1.94, .2, 2.41, -.51, 3.02, .32, 3.64, 0],
        FringeFollow: [1.48, .41, 2.04, -.18, 2.85, -.28, 3.55, 0],
        MouthOpenY: [1.95, 0, 2.57, .22, 3.13, 0]
    },
    peekOut: {
        ...forward, ...restArms, ...handsFront,
        GatherHands: [.17, 0, .87, -.98, 1.87, -1, 2.45, -.94, 3.38, 0],
        Lean: [.49, -2.3, 1.32, 5.4, 1.91, 5.1, 2.67, -2.3, 3.43, 0],
        Weight: [.51, -.29, 1.27, .7, 1.98, .64, 2.64, -.26, 3.41, 0],
        AilisAngleY: [.56, -5.6, 1.24, -.55, 2.33, -1.1, 3.29, 0],
        AilisAngleZ: [.56, -2.4, 1.48, 5.1, 2.02, 4.3, 2.74, -1.9, 3.44, 0],
        EyeLOpen: [.24, 1, .43, .03, .93, .03, 1.3, 1, 2.5, 1, 2.7, 0, 2.95, 1],
        EyeROpen: [.2, 1, .45, .02, 1.52, .02, 1.81, 1, 2.5, 1, 2.73, 0, 2.98, 1],
        EyeBallX: [.76, -.26, 1.82, .08, 2.34, 0], EyeBallY: [.76, -.26, 1.46, .27, 2.25, 0],
        MouthForm: [.68, -.05, 1.8, .74, 3.26, .24],
        SkirtFollow: [.71, .21, 1.57, -.42, 2.03, .07, 2.82, .31, 3.52, 0]
    },
    cheek: {
        ...forward, ...restR, ...touchLock('R', 1.11, 1.99, 1.38),
        ArmFrontR: [.22, 0, .26, 1, 2.61, 1, 2.65, 0],
        StageNearR: [.21, 0, 1.03, 1, 2.07, 1, 2.94, 0],
        Lean: [.35, -2.4, 1.2, 3.7, 1.89, 3.3, 2.62, -.95, 3.21, 0],
        AilisAngleZ: [.31, -3.7, 1.2, 5.4, 1.76, 4.8, 2.63, -1.43, 3.2, 0],
        EyeBallX: [.24, .64, .77, .36, 1.8, 0], EyeBallY: [.59, -.16, 1.87, .07, 2.29, 0],
        EyeLOpen: [.29, .02, .56, .97, .89, .91, 1.22, .02, 1.91, .02, 2.37, 1],
        EyeROpen: [.39, 1, .98, .88, 1.29, .04, 1.88, .03, 2.29, 1],
        MouthOpenY: [.28, .31, .61, 0, 1.52, 0, 2.18, .16, 2.7, 0],
        MouthForm: [.28, -.55, 1.11, .25, 1.96, .64, 2.82, .31],
        ElbowL: [.45, 36, 1.12, 8, 1.96, 5, 2.47, 22, 3.18, 4],
        HairFollow: [.49, .37, 1.4, -.38, 1.99, -.15, 2.73, .21, 3.2, 0]
    },
    // A brief mock pout, two open palms, then the smile breaks through.
    pout: {
        ...forward, ...restArms,
        StageOfferR: [.61, 0, 1.46, .99, 1.91, .91, 2.31, .98, 3.19, 0],
        StageOfferL: [.72, 0, 1.64, .97, 2.06, .9, 2.42, 1, 3.38, 0],
        EyeLOpen: [.41, .57, 1.02, .61, 1.48, 1, 2, .96, 2.27, .03, 2.63, .04, 3, 1],
        EyeROpen: [.4, .59, 1.08, .58, 1.64, .98, 2, .97, 2.32, .02, 2.65, .02, 3.07, 1],
        BrowLY: [.36, -.69, 1.08, -.58, 1.56, .65, 2.38, .26, 3.27, 0],
        BrowRY: [.4, -.64, 1.19, -.67, 1.56, -.19, 2.44, .26, 3.36, 0],
        EyeBallX: [.48, -.78, .95, -.76, 1.42, .3, 1.91, 0],
        AilisAngleZ: [.5, -4, .93, -3.1, 1.71, 4.4, 2.64, -1.8, 3.45, 0],
        AilisAngleY: [.64, 1.83, 1.52, -2.3, 2.37, -4.21, 2.79, .9, 3.48, 0],
        MouthForm: [.36, -.97, 1.2, -.91, 1.94, -.31, 2.34, .63, 3.38, .41],
        MouthOpenY: [1.99, 0, 2.39, .28, 2.81, 0]
    },
    catchPalm: {
        ...forward, ...restR,
        StageOfferR: [.45, 0, 1.39, .98, 1.72, .84, 1.99, .96, 2.36, .92, 3.36, 0],
        ShoulderL: [.45, -14, 1.43, -8, 2.14, -5, 3.41, -11],
        ElbowL: [1.25, 21, 2.15, 37, 2.74, 14, 3.38, 4],
        AilisAngleZ: [.63, 3.8, 1.42, 1.4, 2.18, -4.35, 3.31, 0],
        AilisAngleY: [.46, -4.63, 1.31, 1.29, 1.72, -2.29, 2.03, 1.69, 2.7, 0],
        EyeBallX: [.24, .81, 1.36, .69, 1.99, 0], EyeBallY: [.36, -.67, 1.38, .22, 2.04, 0],
        EyeLOpen: [.55, 1, .71, 0, .95, 1, 2.01, 1, 2.22, .04, 2.55, .02, 2.83, 1],
        EyeROpen: [.54, 1, .72, 0, .94, 1, 2.11, .99, 2.61, 1],
        Lean: [.55, 3.2, 1.47, 2.2, 1.79, .79, 2.15, 2.97, 3.21, 0],
        Weight: [.65, .38, 1.38, .49, 1.8, .17, 2.27, .38, 3.33, 0],
        MouthOpenY: [.96, 0, 1.4, .21, 1.83, 0]
    },
    ripple: {
        ...forward, ...restArms,
        StageNearR: [.17, 0, .91, .81, 1.77, .18, 2.56, .79, 3.56, 0],
        StageNearL: [.66, 0, 1.69, .81, 2.27, .29, 2.79, .76, 3.68, 0],
        EyeBallX: [.31, .67, .74, .46, 1.34, -.63, 1.72, -.45, 2.23, 0],
        Lean: [.69, 3.9, 1.52, -3.85, 2.38, 1.89, 2.96, -.93, 3.58, 0],
        Weight: [.68, .52, 1.57, -.47, 2.41, .19, 3.34, 0],
        AilisAngleZ: [.83, 3.1, 1.61, -3.39, 2.66, 2.7, 3.55, 0],
        EyeLOpen: [.9, 1, 1.08, .03, 1.27, 1, 2.28, .97, 2.57, .02, 2.9, .02, 3.19, 1],
        EyeROpen: [.91, 1, 1.09, .02, 1.29, 1, 2.28, .97, 2.55, .02, 2.93, .01, 3.24, 1],
        MouthOpenY: [2.13, 0, 2.63, .33, 3.21, 0],
        SkirtFollow: [.81, -.42, 1.76, .52, 2.59, -.33, 3.36, 0]
    },
    tidy: {
        ...forward, ...restArms, ...handsFront,
        GatherHands: [.13, 0, .91, .8, 1.43, .55, 1.92, .74, 2.54, .5, 2.88, .54, 3.71, 0],
        EyeBallX: [.31, .62, 1.02, .51, 1.72, -.49, 2.32, -.46, 2.81, 0],
        EyeBallY: [.37, -.72, 2.31, -.65, 2.85, .23, 3.41, 0],
        AilisAngleY: [.65, -6.43, 1.51, -5.1, 2.28, -6.28, 2.99, 1.73, 3.66, 0],
        AilisAngleZ: [.83, 3.47, 1.34, 2.3, 2.17, -3.85, 3.24, 1.57, 3.81, 0],
        Lean: [.85, 2.89, 1.36, 2.19, 2.25, -3.25, 3.16, .55, 3.74, 0],
        Weight: [1.12, .46, 2.28, -.51, 3.18, .13, 3.76, 0],
        SkirtFollow: [.74, -.16, 1.46, .64, 1.93, .08, 2.57, -.72, 3.17, .26, 3.74, 0],
        EyeLOpen: [1.16, .88, 1.44, .03, 1.67, 1, 2.72, .97, 3.07, .04, 3.56, 1],
        EyeROpen: [1.16, .86, 1.42, .03, 1.69, 1, 2.67, .98, 3.02, .02, 3.55, 1],
        FringeFollow: [.85, .24, 1.69, -.12, 2.45, .19, 3.17, -.26, 3.8, 0]
    },
    taDa: {
        ...forward, ...restArms,
        StageOfferR: [.59, 0, 1.29, .82, 1.91, .63, 2.39, .51, 2.71, .54, 3.57, 0],
        StageOfferL: [.71, 0, 1.51, .52, 1.78, .49, 2.41, .79, 2.76, .7, 3.71, 0],
        AilisAngleY: [.48, -5.68, 1.31, 1.94, 2.07, -.62, 2.68, 1.14, 3.41, 0],
        AilisAngleZ: [.52, -1.35, 1.27, 4.3, 2.37, -4.9, 3.23, 1.01, 3.72, 0],
        EyeLOpen: [.21, 1, .46, .02, .7, .04, 1.12, 1, 2.11, 1, 2.36, 0, 2.79, 1],
        EyeROpen: [.22, 1, .47, .03, .72, .04, 1.11, 1, 2.62, 1],
        Lean: [.61, -1.4, 1.32, 4.12, 2.4, -4.14, 3.27, .66, 3.71, 0],
        Weight: [.56, -.21, 1.24, .87, 2.28, -.81, 3.18, .14, 3.68, 0],
        KneeL: [.46, .57, 1.19, 0, 2.38, .39, 3.07, 0], KneeR: [.5, .56, 1.22, .37, 1.88, 0],
        SkirtFollow: [.48, .25, 1.09, -.89, 1.61, .75, 2.15, .97, 2.68, -.84, 3.26, .29, 3.79, 0],
        HairFollow: [.72, .17, 1.5, -.49, 2.68, .51, 3.38, -.13, 3.81, 0],
        MouthOpenY: [.67, 0, 1.14, .35, 1.73, .04, 2.34, .19, 2.77, 0]
    },
    balance: {
        ...forward, ...restArms,
        KneeR: [.27, 0, .79, .97, 1.24, .78, 1.71, .95, 2.36, 0],
        AnkleR: [.3, 0, .87, -5.7, 1.42, 3.2, 1.89, -4.47, 2.34, 0],
        KneeL: [.45, .38, .95, .12, 2.21, .08, 2.53, .34, 2.97, 0],
        Lean: [.65, -5.3, 1.25, 2.73, 1.83, -3.72, 2.51, 1.8, 3.29, 0],
        Weight: [.62, -.91, 1.2, -.38, 1.86, -.77, 2.49, .19, 3.27, 0],
        AilisAngleZ: [.78, 4.97, 1.39, -3.52, 2.01, 3.9, 2.62, -.82, 3.21, 0],
        AilisAngleY: [.53, -5.37, 1.33, .92, 2.38, -2.32, 2.96, 1.45, 3.41, 0],
        StageOfferR: [.13, 0, .84, .7, 1.33, .34, 1.88, .65, 2.53, .31, 3.17, 0],
        StageOfferL: [.18, 0, .74, .36, 1.39, .67, 1.96, .32, 2.51, .48, 3.33, 0],
        EyeBallX: [.34, .67, 1.21, -.4, 1.94, .28, 2.39, 0], EyeBallY: [.31, -.71, .82, -.24, 1.32, .09, 2.14, 0],
        EyeLOpen: [.82, 1, 1.12, .06, 1.39, 1, 2.34, 1, 2.58, .03, 2.92, 1],
        EyeROpen: [.8, 1, 1.11, .05, 1.38, 1, 2.31, 1, 2.59, .03, 2.93, 1],
        MouthForm: [.39, -.83, 1.77, -.62, 2.62, .52], MouthOpenY: [.41, .36, 1, .11, 1.63, .24, 2.27, 0],
        SkirtFollow: [.84, .68, 1.51, -.53, 2.06, .4, 2.64, -.29, 3.29, 0]
    },
    doubleDip: {
        ...forward, ...restArms, ...handsFront,
        GatherHands: [.11, 0, .74, -.96, 1.08, -.79, 1.61, -1, 2.05, -.82, 2.45, -.96, 3.28, 0],
        KneeR: [.32, 0, .73, .96, 1.15, 0, 1.61, .94, 2.08, 0, 2.43, .26, 2.89, 0],
        KneeL: [.35, 0, .78, .96, 1.21, 0, 1.67, .94, 2.13, 0, 2.47, .29, 2.9, 0],
        AnkleR: [.78, 3.35, 1.19, .07, 1.64, 3.32, 2.16, 0], AnkleL: [.78, -3.35, 1.19, -.07, 1.64, -3.32, 2.16, 0],
        FormalBow: [.34, 0, .8, .29, 1.21, .01, 1.7, .34, 2.11, 0],
        AilisAngleY: [.82, -5.33, 1.25, 1.87, 1.69, -5.64, 2.15, 1.94, 2.54, -1.76, 3.12, 0],
        AilisAngleZ: [.79, 2.47, 1.66, -3.42, 2.41, 1.9, 3.17, 0],
        EyeBallY: [.42, -.72, .85, -.52, 1.27, 0],
        EyeLOpen: [.54, .97, .79, .03, 1.12, 1, 1.42, .97, 1.7, .04, 2.23, .02, 2.61, 1],
        EyeROpen: [.52, .97, .76, .01, 1.1, 1, 1.42, .96, 1.71, .02, 2.21, .02, 2.62, 1],
        FringeFollow: [.93, .47, 1.34, -.34, 1.86, .49, 2.26, -.32, 2.64, .16, 3.17, 0],
        MouthOpenY: [1.65, 0, 2.02, .25, 2.51, 0]
    },
    // Lift both wrists in loose, staggered little paws. Lead the spring with
    // the elbows and trail the head bounce with the fringe.
    paws: {
        ...forward, EyeLOpen: smileEyes, EyeROpen: smileEyes,
        AilisAngleY: [.32, -3.8, .83, 1.8, 1.19, -2.4, 1.61, 1.4, 2.25, 0],
        AilisAngleZ: [.58, 3.8, 1.42, -3.7, 2.23, 1.4, 2.83, 0],
        Lean: [.68, 2.1, 1.51, -2.2, 2.6, 0],
        ShoulderR: [.46, -3, .8, 0, 1.95, 0, 2.67, -10],
        ShoulderL: [.49, -3, .86, 0, 2.08, 0, 2.73, -11],
        ElbowR: [.32, 23, .84, 120, 1.16, 115, 1.52, 120, 1.91, 113, 2.68, 5],
        ElbowL: [.38, 23, .95, 120, 1.27, 115, 1.65, 120, 2.04, 113, 2.74, 4],
        WristR: [.48, 2, .93, 32, 1.21, 15, 1.63, 32, 2.05, 17, 2.54, 3],
        WristL: [.55, 3, 1.04, 32, 1.33, 15, 1.75, 32, 2.17, 17, 2.61, 3],
        ArmFrontL: [.48, 0, .52, 1, 2.37, 1, 2.41, 0],
        ArmFrontR: [.41, 0, .45, 1, 2.28, 1, 2.32, 0],
        FringeFollow: [.51, .28, 1, -.22, 1.37, .22, 1.89, -.16, 2.4, 0],
        MouthOpenY: [.45, 0, .83, .24, 1.27, .03, 1.57, .18, 2, 0]
    },
    doze: {
        ...forward,
        EyeLOpen: [.28, .86, .85, .02, 1.66, 0, 1.97, .94, 2.39, 1, 2.51, .04, 2.67, 1],
        EyeROpen: [.31, .9, .89, .02, 1.69, 0, 2.05, 1, 2.38, 1, 2.53, .04, 2.72, 1],
        AilisAngleY: [.52, -1.8, 1.39, -6.5, 1.76, -7, 2.1, 2.2, 2.62, -.8, 3.18, 0],
        AilisAngleZ: [.8, 3.2, 1.67, 5.3, 2.2, -2.9, 2.78, .8, 3.31, 0],
        Weight: [1.52, .44, 2.26, -.18, 3.21, 0], Lean: [1.58, 3.1, 2.17, -1.9, 3.2, 0],
        BrowLY: [1.43, -.24, 2.03, .54, 2.8, .09], BrowRY: [1.39, -.22, 2.06, .51, 2.75, .05],
        ElbowL: [1.63, 4, 2.13, 38, 2.84, 7], ElbowR: [1.59, 3, 2.08, 43, 2.73, 6],
        FringeFollow: [1.57, .21, 2.2, -.32, 2.7, .1, 3.1, 0],
        MouthForm: [.83, .4, 1.68, .12, 2.03, -.23, 2.75, .48],
        MouthOpenY: [1.72, 0, 2.08, .24, 2.56, 0]
    },
    squint: {
        ...forward,
        EyeLOpen: [.12, 1, .32, 0, 1.06, .01, 1.35, 1, 1.72, 1, 1.91, 0, 2.19, .98],
        EyeROpen: [.25, .83, .55, 1, 1.71, 1, 1.92, .04, 2.2, 1],
        BrowLY: [.32, -.52, 1.02, -.43, 1.48, .3, 2.56, 0], BrowRY: [.34, .47, 1.42, .16, 2.53, 0],
        EyeBallX: [.28, .48, 1.19, .34, 1.66, 0], AilisAngleZ: [.44, -5, 1.02, -3.9, 1.65, 3.4, 2.56, 0],
        Lean: [.47, -2.7, 1.14, -1.9, 1.83, 1.65, 2.6, 0], Weight: [.56, -.35, 1.81, .2, 2.61, 0],
        ElbowR: [.58, 61, 1.04, 53, 1.72, 18, 2.53, 6], WristR: [.74, -17, 1.32, 12, 2.14, 3],
        MouthForm: [.32, -.38, .87, -.15, 1.55, .61, 2.38, .43],
        HairFollow: [.64, .26, 1.68, -.24, 2.33, .07, 2.65, 0]
    },
    // YawnReach follows the calibrated screen-right palm-to-mouth path.
    // The hand stays there for two short laughs, without using the yawn mouth.
    giggle: {
        ...forward, ShoulderR: quiet, ElbowR: quiet, WristR: quiet,
        YawnReach: [.24, 0, .59, .24, .94, .64, 1.28, .98, 2.23, .98, 2.61, .61, 3, .23, 3.47, 0],
        ArmFrontR: [.58, 0, .61, 1, 2.99, 1, 3.02, 0],
        EyeLOpen: [.62, 1, 1.18, .05, 2.02, .02, 2.48, 1], EyeROpen: [.7, 1, 1.2, .05, 2.08, .02, 2.53, 1],
        AilisAngleY: [1.03, -.8, 1.36, -3.9, 1.59, -.6, 1.92, -3.8, 2.24, -.6, 3.21, 0],
        AilisAngleZ: [1, -2.2, 2.4, -2.7, 3.38, 0],
        MouthOpenY: [.91, 0, 1.32, .36, 1.58, .03, 1.87, .34, 2.21, .02, 2.48, 0],
        ElbowL: [1.1, 12, 1.42, 25, 1.71, 14, 2, 22, 2.88, 4],
        FringeFollow: [1.13, 0, 1.5, .18, 1.75, -.12, 2.06, .17, 2.5, 0]
    },
    offer: {
        ...forward, EyeLOpen: softBlink, EyeROpen: softBlink,
        EyeBallX: [.43, .44, .97, .51, 1.36, .02], EyeBallY: [.57, -.45, 1.04, -.36, 1.44, .07],
        Weight: [.91, .5, 1.94, .49, 2.89, 0], Lean: [.94, 3.5, 1.93, 3.1, 2.91, 0],
        AilisAngleZ: [.55, 1.6, 1.4, -3.8, 2.18, -2.7, 2.91, 0],
        ShoulderR: [.41, -12, 1.03, 13, 2.02, 11, 2.93, -10],
        ElbowR: [.38, 19, .9, 51, 1.47, 44, 1.94, 49, 2.72, 6],
        WristR: [.54, -12, 1.04, 17, 1.43, -3, 1.76, 15, 2.14, -1, 2.83, 3],
        ElbowL: [.86, 8, 1.64, 14, 2.56, 5], SkirtFollow: [1.14, -.24, 1.83, 0, 2.72, .21, 3.06, 0]
    },
    clasp: {
        ...forward, ShoulderL: quiet, ShoulderR: quiet, ElbowL: quiet, ElbowR: quiet, WristL: quiet, WristR: quiet,
        GatherHands: [.2, 0, .82, .94, 1.14, 1, 2.29, 1, 2.96, .21, 3.31, 0],
        ArmFrontL: [.3, 0, .34, 1, 3.02, 1, 3.06, 0], ArmFrontR: [.3, 0, .34, 1, 3.02, 1, 3.06, 0],
        EyeBallY: [.41, -.43, 1.05, -.45, 1.55, .13, 2.72, 0],
        EyeLOpen: [.6, 1, .96, .11, 1.31, .94, 2.07, .91, 2.27, 0, 2.6, 1],
        EyeROpen: [.62, 1, 1, .1, 1.33, .94, 2.09, .9, 2.3, 0, 2.63, 1],
        AilisAngleY: [.84, -4.8, 1.59, .5, 2.32, -2.1, 3.2, 0],
        AilisAngleZ: [.92, -2.2, 1.72, 4.3, 2.24, 3.6, 3.13, 0],
        Weight: [.91, -.26, 1.84, .35, 3.12, 0], Lean: [.95, -1.1, 1.86, 1.4, 3.1, 0]
    },
    curtsy: {
        ...forward, EyeLOpen: smileEyes, EyeROpen: smileEyes,
        FormalBow: [.44, 0, 1.1, .46, 1.39, .45, 2.12, 0],
        AilisAngleY: [.49, 0, 1.1, -6.3, 1.42, -6.3, 2.14, 1.1, 2.68, 0],
        AilisAngleZ: [.95, 1.7, 1.46, 2.3, 2.52, 0],
        KneeL: [.42, 0, 1.08, .57, 1.43, .54, 2.07, 0], KneeR: [.42, 0, 1.13, .76, 1.45, .73, 2.19, 0],
        ShoulderL: [.59, -6, 1.14, -9, 1.86, -5, 2.71, -11], ShoulderR: [.68, -6, 1.19, -9, 1.9, -5, 2.77, -10],
        ElbowL: [.58, 18, 1.31, 7, 2.06, 20, 2.68, 5], ElbowR: [.61, 17, 1.37, 6, 2.13, 21, 2.82, 4],
        WristL: [.64, -19, 1.53, -17, 2.38, 4], WristR: [.7, -19, 1.57, -17, 2.43, 4],
        HairFollow: [1.19, .18, 2.22, -.17, 2.7, 0], FringeFollow: [1.21, .24, 2.19, -.2, 2.62, 0]
    },
    flourish: {
        ...forward, EyeLOpen: softBlink, EyeROpen: softBlink,
        EyeBallX: [.37, .46, .97, .39, 1.59, -.38, 2.13, -.42, 2.69, 0],
        EyeBallY: [.55, -.4, 1.45, -.31, 2, .14, 2.69, 0],
        AilisAngleZ: [.72, -3.5, 1.93, 4.2, 2.53, 2.7, 3.34, 0],
        Lean: [.8, 3.3, 1.88, -3.9, 2.39, -2.8, 3.29, 0], Weight: [.78, .64, 1.83, -.67, 2.45, -.52, 3.22, 0],
        ShoulderR: [.71, -10, 1.94, 9, 2.37, 7, 3.26, -10], ElbowR: [.61, 9, 1.85, 44, 2.29, 36, 3.2, 5],
        ShoulderL: [.91, 4, 1.97, 8, 2.58, 1, 3.28, -11], ElbowL: [.71, 29, 1.76, 101, 2.24, 93, 3.23, 3],
        WristL: [.83, -16, 1.89, 17, 2.29, -12, 3.13, 4], WristR: [.68, -13, 1.96, 15, 2.63, -6, 3.16, 3],
        SkirtFollow: [.98, -.58, 2.04, .67, 2.64, -.28, 3.12, .13, 3.37, 0],
        HairFollow: [.95, -.18, 2.01, .29, 2.68, -.12, 3.27, 0]
    },
    tickle: {
        ...forward, EyeLOpen: softBlink, EyeROpen: softBlink,
        EyeBallY: [.35, -.59, 1.35, -.53, 1.84, .02], EyeBallX: [.38, .39, 1.43, .34, 1.87, 0],
        BrowLY: [.38, .62, .89, .39, 1.84, -.05], BrowRY: [.4, .52, .97, .28, 1.78, .05],
        AilisAngleY: [.36, 1.4, .91, -5.1, 1.45, -3.7, 2.36, 0],
        AilisAngleZ: [.6, 4.4, 1.42, 2.8, 2.08, -1.5, 2.61, 0],
        Weight: [.54, -.75, 1.2, -.67, 1.89, .12, 2.52, 0], Lean: [.51, -3.9, 1.29, -2.65, 1.89, 1.38, 2.51, 0],
        KneeR: [.16, 0, .46, .93, .81, .74, 1.04, .95, 1.69, 0],
        AnkleR: [.19, 0, .51, 5.4, 1.04, 3.9, 1.54, -1.3, 1.86, 0],
        ElbowL: [.58, 70, 1.09, 47, 1.91, 9, 2.36, 4], ElbowR: [.5, 31, 1.22, 23, 2.21, 5],
        WristL: [.67, 15, 1.18, -11, 1.93, 3], SkirtFollow: [.72, .38, 1.73, -.22, 2.39, 0],
        MouthOpenY: [.36, .28, .71, .07, 1.02, 0], MouthForm: [.37, -.51, .74, -.22, 1.54, .49, 2.36, .35]
    },
    shuffle: {
        ...forward,
        EyeLOpen: [.31, .93, .91, .89, 1.22, .06, 1.72, .06, 2.04, 1],
        EyeROpen: [.34, .94, .93, .87, 1.19, .05, 1.69, .06, 2.01, 1],
        EyeBallY: [.41, -.58, .92, -.51, 1.44, 0], AilisAngleY: [.53, -4.1, 1.31, 1.3, 1.81, -.8, 2.42, 0],
        Weight: [.47, -.52, 1, .53, 1.55, -.55, 2.08, .46, 2.71, 0],
        Lean: [.52, -2.8, 1.06, 2.81, 1.6, -2.6, 2.13, 2.36, 2.78, 0],
        AilisAngleZ: [.64, 2.92, 1.18, -2.5, 1.73, 2.7, 2.29, -2.1, 2.8, 0],
        KneeR: [.54, .87, .97, 0, 1.6, .82, 2.06, 0], AnkleR: [.58, -4.9, 1, 0, 1.63, -4.8, 2.12, 0],
        KneeL: [.54, 0, 1.05, .81, 1.51, 0, 2.12, .77, 2.67, 0], AnkleL: [.59, 0, 1.11, 4.7, 1.56, 0, 2.17, 4.6, 2.71, 0],
        ElbowL: [.56, 28, 1.03, 69, 1.6, 27, 2.1, 67, 2.87, 4], ElbowR: [.5, 65, 1.05, 31, 1.57, 68, 2.1, 27, 2.79, 5],
        SkirtFollow: [.68, .39, 1.21, -.37, 1.75, .38, 2.28, -.32, 2.85, 0]
    }
};

// Contact-specific motions can be reflected; the calibrated mouth reach and
// two-handed poses intentionally keep their authored orientation.
export const directionalTouches = new Set([
    ...added.filter(item => item.mirror).map(item => item.key),
    'squint', 'offer', 'flourish', 'tickle', 'shuffle',
    'peekOut', 'cheek', 'catchPalm', 'ripple', 'tidy', 'taDa', 'balance'
]);

// The elbow track ends at 120°. Finish the bend on R12's independent arc
// deformers. Apply a difference of rotations AFTER blending the joint angles:
// crossfading two projected hands directly would shrink them on interruption.
export function bendPaws(pose, weight, set) {
    for (const side of ['L', 'R']) {
        const elbow = pose['ParamElbow' + side];
        const bend = Math.max(0, (elbow - 84) / 36) * weight;
        if (!bend) continue;
        const wrist = pose['ParamWrist' + side];
        const forearm = pose['ParamShoulder' + side] + elbow;
        const rad = (side === 'L' ? 1 : -1) * Math.PI / 180;
        for (const joint of ['F', 'H']) {
            const a = (joint === 'F' ? forearm : forearm + wrist) * rad;
            const b = a + (joint === 'F' ? 34 : 34 + wrist * .55) * bend * rad;
            const c = 'ParamArc' + joint + 'C' + side, s = 'ParamArc' + joint + 'S' + side;
            set(c, pose[c] + (Math.cos(b) - Math.cos(a)) / 2);
            set(s, pose[s] + Math.sin(b) - Math.sin(a));
        }
    }
}
