// Calibrated on R12's painted toe contacts (2560 design pixels). In the
// working range Skip lifts the left shoe ~200u, Lift the right ~340u+400u².
// The composer uses .78 / .52 for equal-intent lifts. Map those to the
// same clearance, with room for an accent but not a straight-legged kick.
const clearance = effort => 105 * Math.tanh(1.25 * effort);
const rightLift = height => 2 * height / (340 + Math.sqrt(340 ** 2 + 1600 * height));

// Run once after choreography, not on the cached source clips or every draw.
export function fitFootwork(score) {
    const track = id => score.curves.find(c => c.Id === id);
    const left = track('ParamTouchSkip'), right = track('ParamTouchLift');
    if (!left && !right) return score;
    const hip = track('ParamWeight');
    const travelL=track('ParamTouchTravelL'),travelR=track('ParamTouchTravelR');
    const n = Math.round(score.seconds * 60) + 1;
    const lift = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        // One signed trajectory passes through double support at a change of foot.
        lift[i] = clearance((left?.samples[i] ?? 0) / .78 - (right?.samples[i] ?? 0) / .52);
    }
    // Preserve authored alignment of the wrists with fabric and palm contacts.
    const free = !track('ParamTouchHem') && !track('ParamTouchHeartFit');
    const curves = score.curves.map(c => {
        if (c !== left && c !== right && c !== travelL && c !== travelR && !(free && c === hip)) return c;
        const samples = c.samples.slice();
        for (let i = 0; i < n; i++) {
            if (c === left) samples[i] = Math.max(0, lift[i]) / 200;
            else if (c === right) samples[i] = rightLift(Math.max(0, -lift[i]));
            // Cancel lateral drift measured at the painted toe. Keep the
            // residual bounded so the correction never folds the stocking.
            else if(c===travelL || c===travelR){
                const drift=c===travelL ? .42*Math.max(0,lift[i]) : 742*rightLift(Math.max(0,-lift[i]));
                samples[i]=Math.max(-128,Math.min(128,samples[i]-drift));
            }
            else {
                // Start transferring weight five 60 Hz samples before lift-off.
                const support = (lift[i] + (lift[i + 5] ?? 0)) / 210;
                samples[i] += (.86 * Math.sign(support) - samples[i]) * Math.abs(support);
            }
        }
        return {...c, samples};
    });
    return {...score, curves};
}
