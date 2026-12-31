// R12's Roots drawable is a 37 x 26 grid. Bind the band to the hair, not
// the screen: yaw compresses the far temple more than the top of the head.
const columns = 37, rows = 26;

export function headbandMesh(drawables, separateBows = false) {
    // The painted half-bows start at v=.64. End the back layer just
    // above them when the fringe carries complete bows of its own.
    return hairPatch(drawables, 'headband', 12, separateBows ? 4 : 6,
        -.17, -.26, 1.34, 1.11, {fit: taperBand, vMax: separateBows ? .62 : 1});
}

// Keep the central pleat full. Gather the sides towards the two knots
// (u = 1/6 and 5/6, v = .70), shortening the ribbon ends around each knot.
function taperBand(u, v) {
    const edge = Math.min(u, 1 - u);
    const side = Math.max(0, Math.min(1, (5/12 - edge) / .25));
    const inset = .32 * Math.max(0, 1/6 - edge);
    return [u < .5 ? u + inset : u - inset, v + (.70 - v) * .28 * side * side];
}

function bowMesh(drawables, side) {
    // The bow straddles the hair boundary. Follow the full row on both
    // sides of the knot so a turning fringe cannot stretch just one loop.
    const tilt = side * .20;
    return hairPatch(drawables, 'hairBow', 2, 2, .5 + side * .47, .45, .17, .255, {
        followRow: true, temple: side,
        fit: (u, v) => [u - .5 - tilt * (v - .45), v - .45 + tilt * (u - .5)]
    });
}

export function forelockMesh(drawables) {
    // Pivot the strand at the parting, not the centre of its texture.
    // The root of the SVG path is (148, 98) in a 160 x 106 viewBox.
    const width = .275, height = .355;
    return hairPatch(drawables, 'forelock', 6, 4,
        .516 - width * 148 / 160, .147 - height * 98 / 106, width, height);
}

function hairPatch(drawables, texture, across, down, x0, y0, width, height,
    {fit, vMax = 1, followRow = false, temple = 0} = {}) {
    const roots = drawables.ids.indexOf('Roots');
    if (drawables.vertexPositions[roots]?.length !== columns * rows * 2) return null;

    const vertices = new Float32Array((across + 1) * (down + 1) * 5);
    const triangles = [], bindings = [];
    for (let row = 0; row <= down; row++) {
        for (let col = 0; col <= across; col++) {
            const u = col / across, v = vMax * row / down;
            const [s, t] = fit ? fit(u, v) : [u, v];
            const x = (x0 + s * width) * (columns - 1);
            const y = (y0 + t * height) * (rows - 1);
            // Outside the temples, follow the span of the whole row. Extending
            // just its last cell magnifies small hair warps across the bows.
            const span = followRow || x < 0 || x > columns - 1 ? columns - 1 : 1;
            const left = Math.min(columns - 1 - span, Math.max(0, Math.floor(x)));
            const top = Math.max(0, Math.min(rows - 2, Math.floor(y)));
            const slot = bindings.length;
            bindings.push({base: 2 * (top * columns + left), stride: 2 * span, dx: (x - left) / span, dy: y - top});
            vertices.set([u, v, 1], slot * 5 + 2);
            if (row && col) {
                const above = slot - across - 1;
                triangles.push(above - 1, slot - 1, above, above, slot - 1, slot);
            }
        }
    }

    return {
        texture, vertices, indices: new Uint16Array(triangles),
        pose(core) {
            const hair = core.getDrawableVertices(roots);
            // Measure the parting's travel in the rotating hair's local frame.
            // The near knot comes forward, the far loop turns edge-on.
            let drift = 0, narrow = 0;
            if (temple) {
                const l = 2 * 12 * columns, r = l + 2 * (columns - 1), m = (l + r) / 2;
                const ax = hair[r] - hair[l], ay = hair[r+1] - hair[l+1];
                const turn = ((hair[m] - hair[l])*ax + (hair[m+1] - hair[l+1])*ay)
                    / Math.max(1e-8, ax*ax + ay*ay) - .5;
                drift = turn * .31 - temple * turn * turn * 1.35;
                narrow = Math.min(.26, Math.max(0, temple*turn) * 1.45);
                // The outermost Roots column includes clear atlas margin.
                // Tuck the far knot into the painted hair as the loop narrows.
                drift -= temple * narrow * .18;
            }
            for (let n = 0; n < bindings.length; n++) {
                const {base, stride, dx, dy} = bindings[n];
                const tx = temple ? dx + drift - (dx - x0) * narrow : dx;
                for (let axis = 0; axis < 2; axis++) {
                    const i = base + axis, j = i + columns * 2;
                    const a = hair[i] + (hair[i + stride] - hair[i]) * tx;
                    const b = hair[j] + (hair[j + stride] - hair[j]) * tx;
                    vertices[n * 5 + axis] = a + (b - a) * dy;
                }
            }
            return this;
        }
    };
}

export async function loadHeadband(drawables) {
    const backHair = drawables.ids.indexOf('BackR');
    const clip = drawables.ids.indexOf('Clip');
    const left = drawables.ids.indexOf('BangL'), right = drawables.ids.indexOf('BangR');
    const separateBows = left >= 0 && right >= 0;
    const mesh = headbandMesh(drawables, separateBows);
    if (backHair < 0 || !mesh) return;
    const image = new Image();
    image.src = new URL('./r12-headband.png', import.meta.url).href;
    const images = { headband: image };
    // Keep the ruffle behind the locks and the loose strand above the
    // pitch-dependent fringe. Clip is the last always-visible hair drawable.
    const layers = new Map([[backHair, {overlay: true, mesh, image, hitPart: 'hair'}]]);
    if (separateBows) {
        const bow = new Image();
        bow.src = new URL('./r12-hair-bow.png', import.meta.url).href;
        images.hairBow = bow;
        for (const [slot, side] of [[left, -1], [right, 1]]) {
            layers.set(slot, {overlay: true, mesh: bowMesh(drawables, side), image: bow, hitPart: 'hair'});
        }
    }
    if (clip >= 0) {
        const strand = new Image();
        strand.src = new URL('./r12-forelock.svg', import.meta.url).href;
        images.forelock = strand;
        layers.set(clip, {overlay: true, mesh: forelockMesh(drawables), image: strand, hitPart: 'hair'});
    }
    await Promise.all(Object.values(images).map(art => art.decode()));
    return {images, layers};
}
