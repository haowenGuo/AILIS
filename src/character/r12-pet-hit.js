// R12 has no vendor HitAreas. Use the deformed mesh, render order and
// texture alpha at the click, so e.g. a folded hand wins over the apron.
function zone(id) {
    if (id.startsWith('Touch')) return 'hand';
    if (id === 'Clip') return 'clip';
    if (/^(Roots|Bang|Side|Back|PitchCrown|Tendril)/.test(id)) return 'hair';
    if (/^(Face|White|Iris|Lash|Lid|Brow|Ear|Nose|Lips|Mouth|Teeth|Tongue|Jaw|Chin)/.test(id)) return 'face';
    if (/^(Bow|Collar|Neck)/.test(id)) return 'ribbon';
    if (/^(Bodice|Belt|Apron|Skirt|ShoulderTopBow)/.test(id)) return 'dress';
    if (/^(?:Rear)?(Thigh|Calf|Sock|Ruffle|Shoe)/.test(id)) return 'shoes';
    if (/^(Hand|Fore|Upper|Puff|Cuff|Approach|HalfOpen|Painted|Raised|Shelf|E\d)/.test(id)) return 'hand';
    return null;
}

function readAlpha(bitmap) {
    // One small CPU mask, lazy on first tap. Never read pixels from WebGL.
    const width = 512, height = Math.round(width * bitmap.height / bitmap.width);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4 * i + 3];
    return (u, v) => alpha[Math.floor(u * width) + Math.floor((1 - v) * height) * width] > 35;
}

// The illustrated hand is triangulated in R12 source pixels, not model units.
function coversHand(tri,{x,y}) {
    for(let j=0;j<tri.length;j+=3) {
        const a=tri[j], b=tri[j+1], c=tri[j+2];
        const det=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
        if(!det) continue;
        const s=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det;
        const t=((y-a.y)*(b.x-a.x)-(x-a.x)*(b.y-a.y))/det;
        if(s>=0 && t>=0 && s+t<=1 && (1-s-t)*(a.alpha??1)+s*(b.alpha??1)+t*(c.alpha??1)>.18) return true;
    }
    return false;
}

function covers(d, i, x, y, opaque, cloth) {
    const p = cloth?.vertices ?? d.vertexPositions[i], uv = cloth?.vertices ?? d.vertexUvs[i], indices = cloth?.indices ?? d.indices[i];
    const stride=cloth?5:2, offset=cloth?2:0;
    for (let j = 0; j < indices.length; j += 3) {
        const a = stride * indices[j], b = stride * indices[j + 1], c = stride * indices[j + 2];
        const ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
        if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) ||
            y < Math.min(ay, by, cy) || y > Math.max(ay, by, cy)) continue;
        const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (!det) continue;
        const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det;
        const t = ((y - ay) * (bx - ax) - (x - ax) * (by - ay)) / det;
        if (s < 0 || t < 0 || s + t > 1) continue;
        if (cloth && !opaque && (1-s-t)*p[a+4]+s*p[b+4]+t*p[c+4]<=.18) continue;
        const u = (1 - s - t) * uv[a+offset] + s * uv[b+offset] + t * uv[c+offset];
        const v = (1 - s - t) * uv[a+offset+1] + s * uv[b+offset+1] + t * uv[c+offset+1];
        if (!opaque || opaque(u, cloth?1-v:v)) return true;
    }
    return false;
}

export function createPetHitTest(avatar) {
    let opaque;
    const masks=new WeakMap();
    function maskFor(image) {
        if (!masks.has(image)) {
            try { masks.set(image,readAlpha(image)); } catch { masks.set(image,null); }
        }
        return masks.get(image);
    }
    return (clientX, clientY) => {
        if (!avatar.isModelLoaded || !avatar.performanceRig) return null;
        const { model, app, intrinsic } = avatar, im = model.internalModel;
        const rect = app.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const point = model.toModelPosition({
            x: (clientX - rect.left) * app.screen.width / rect.width,
            y: (clientY - rect.top) * app.screen.height / rect.height
        }, {});
        const x = (point.x - intrinsic.width / 2) / im.pixelsPerUnit;
        const y = (intrinsic.height / 2 - point.y) / im.pixelsPerUnit;
        const d = avatar.core._model.drawables;
        const sideOf = id => {
            const center = im.getDrawableBounds(d.ids.indexOf(id), {});
            return point.x < center.x + center.width / 2 ? 'L' : 'R';
        };
        if (opaque === undefined) {
            try { opaque = readAlpha(model.textures[0].source.resource); }
            catch { opaque = null; } // mesh only on renderers without a readable atlas
        }
        const outfit=avatar.outfit?.current;
        const overlayHit = i => {
            const layer = avatar.outfit?.overlayAt?.(i);
            if (!layer) return;
            const mask = maskFor(layer.image);
            if (mask && covers(d, i, x, y, mask, layer.mesh))
                return {part: layer.hitPart, side: sideOf('Nose')};
        };
        const z=i=>outfit&&d.ids[i]==='Skirt'?17.5:d.renderOrders[i];
        const order = Array.from(d.ids.keys()).sort((a, b) => z(b) - z(a));
        for (const i of order) {
            if (d.opacities[i] < .18) continue;
            if (avatar.performanceRig.maid) {
                const overlay = overlayHit(i);
                if (overlay) return overlay;
                const hand=avatar.waveHeart?.hands?.get(i);
                if(hand!==undefined) {
                    if(hand && coversHand(hand,point)) return {part:'hand',side:d.ids[i].at(-1)};
                    continue;
                }
                const shoe=avatar.outfit?.shoeAt?.(i);
                if(shoe) {
                    if(covers(d,i,x,y,null,shoe)) return {part:'shoes',side:d.ids[i].at(-1)};
                    continue;
                }
            }
            const cloth=outfit?.hits.get(i);
            if(cloth===null)continue;
            if(cloth){
                const hand=/^(Ink|Touch)/.test(d.ids[i]);
                if(covers(d,i,x,y,maskFor(outfit.image),cloth)){
                    const part=hand?'hand':zone(d.ids[i]);
                    const side=part==='dress'?(x<0?'L':'R'):d.ids[i].at(-1);
                    return {part,side};
                }
                if(!hand)continue; // Illustrated fingers remain on the native sheet.
            }
            // The lettering and ribbon loops have tiny holes at desktop size.
            // Count the whole accessory, but only at its real depth.
            if (d.ids[i] === 'Clip' || d.ids[i] === 'Bow') {
                const b = im.getDrawableBounds(i, {});
                const margin = d.ids[i] === 'Clip' ? 12 : 0;
                if (point.x >= b.x - margin && point.x <= b.x + b.width + margin &&
                    point.y >= b.y - margin && point.y <= b.y + b.height + margin) {
                    // A visible hair bow takes precedence over the lettering's
                    // enlarged tap target, but not over actual lettering ink.
                    if (margin && avatar.performanceRig.maid && !covers(d, i, x, y, opaque)) {
                        for (const fringe of ['BangL', 'BangR']) {
                            const slot = d.ids.indexOf(fringe);
                            if (slot < 0 || d.opacities[slot] < .18) continue;
                            const bow = overlayHit(slot);
                            if (bow) return bow;
                        }
                    }
                    return { part: d.ids[i] === 'Clip' ? 'clip' : 'ribbon' };
                }
            }
            const part = zone(d.ids[i]);
            if (part && covers(d, i, x, y, opaque)) {
                // The raised hand can cross the center line. Trust its mesh
                // identity when available, then the local position for shared art.
                const id = d.ids[i];
                if (part === 'face' || part === 'hair' || part === 'dress') {
                    // Facial left/right is anatomical in this model. Compare
                    // against the live midline instead of the drawable suffix.
                    return { part, side: sideOf(part === 'dress' ? 'Belt' : 'Nose') };
                }
                const isLeftHand = ['ApproachFingers', 'HalfOpenReach', 'PaintedCatch'].includes(id);
                const side = isLeftHand || id.endsWith('L') ? 'L' : id.endsWith('R') ? 'R' : x < 0 ? 'L' : 'R';
                return { part, side };
            }
        }
        return null;
    };
}
