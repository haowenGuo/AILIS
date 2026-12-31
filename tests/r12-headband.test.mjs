import test from 'node:test';
import assert from 'node:assert/strict';
import { headbandMesh, forelockMesh, loadHeadband } from '../src/character/r12-headband.js';

function makeRoots() {
    const roots = new Float32Array(37 * 26 * 2);
    for (let i = 0; i < roots.length / 2; i++) {
        roots[i * 2] = (i % 37) / 36;
        roots[i * 2 + 1] = 1 - Math.floor(i / 37) / 25;
    }
    return roots;
}

test('the R12 headband follows deformed hair without editing Cubism vertices', () => {
    const roots = makeRoots();
    const mesh = headbandMesh({ids:['Roots'], vertexPositions:[roots]});
    const core = {getDrawableVertices: index => {
        assert.equal(index, 0);
        return roots;
    }};
    const before = mesh.pose(core).vertices.slice();
    assert.ok(before[0] < 0 && before[1] > 1, 'bow and lace extend beyond the hair');
    for (let i = 0; i < roots.length; i += 2) {
        const x = roots[i], y = roots[i + 1];
        roots[i] = 2 - y;
        roots[i + 1] = x - 1;
    }
    const snapshot = roots.slice();
    const {vertices} = mesh.pose(core);
    assert.deepEqual(roots, snapshot);
    for (let i = 0; i < vertices.length; i += 5) {
        assert.ok(Math.abs(vertices[i] - (2 - before[i + 1])) < 1e-5);
        assert.ok(Math.abs(vertices[i + 1] - (before[i] - 1)) < 1e-5);
        assert.deepEqual(vertices.subarray(i + 2, i + 5), before.subarray(i + 2, i + 5));
    }
});

test('the crown stays full while both sides taper into shorter, symmetric bows', () => {
    const roots = makeRoots();
    const mesh = headbandMesh({ids:['Roots'], vertexPositions:[roots]});
    const {vertices} = mesh.pose({getDrawableVertices: () => roots});
    const at = (col, row) => {
        const i = (13 * row + col) * 5;
        return {x: vertices[i], y: vertices[i + 1]};
    };
    const height = col => at(col, 0).y - at(col, 6).y;
    assert.ok(Math.abs(height(6) - 1.11) < 1e-5);
    assert.ok(height(6) > height(4) && height(4) > height(3) && height(3) > height(2));
    assert.ok(height(2) < .8 * height(6));
    assert.ok(at(2, 4).x - at(0, 4).x < .8 * (at(4, 4).x - at(2, 4).x));
    for (let col = 0; col < 6; col++) {
        assert.ok(Math.abs(height(col) - height(12 - col)) < 1e-5);
        assert.ok(Math.abs(at(col, 4).x + at(12 - col, 4).x - 1) < 1e-5);
    }
});

test('a local temple crease does not stretch the outer ends of the bows', () => {
    const roots = makeRoots();
    const mesh = headbandMesh({ids:['Roots'], vertexPositions:[roots]});
    const core = {getDrawableVertices: () => roots};
    const before = mesh.pose(core).vertices.slice();
    for (let row = 0; row < 26; row++) {
        roots[2 * (37 * row + 1)] += .015;
        roots[2 * (37 * row + 35)] -= .015;
    }
    const {vertices} = mesh.pose(core);
    for (let i = 0; i < vertices.length; i += 5) {
        const u = vertices[i + 2];
        if (u === 0 || u === 1) assert.equal(vertices[i], before[i]);
    }
});

test('the ruffle and forelock follow the same crown on opposite sides of the fringe', async t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'Image', original);
        else delete globalThis.Image;
    });
    globalThis.Image = class { async decode() { this.ready = true; } };
    const roots = makeRoots();
    const rig = {ids: ['BackR', 'Roots', 'BangC', 'Clip', 'BangL', 'BangR'], vertexPositions: [null, roots]};
    const {images, layers} = await loadHeadband(rig);
    const core = {getDrawableVertices: i => rig.vertexPositions[i]};
    assert.equal(layers.get(4).image, layers.get(5).image);
    const rear = layers.get(0).mesh.vertices;
    for (let i = 3; i < rear.length; i += 5) assert.ok(rear[i] < .64, 'old half bows are cropped out');
    const [left, right] = [4, 5].map(i => layers.get(i).mesh.pose(core).vertices.slice());
    for (let i = 0; i < left.length; i += 5) {
        const mirror = i + (1 - (i / 5) % 3) * 10;
        assert.ok(Math.abs(left[i] + right[mirror] - 1) < 1e-5);
        assert.ok(Math.abs(left[i + 1] - right[mirror + 1]) < 1e-5);
    }
    for (let row = 0; row < 26; row++) {
        roots[2 * (37 * row + 1)] += .02;
        roots[2 * (37 * row + 35)] -= .02;
    }
    assert.deepEqual(layers.get(4).mesh.pose(core).vertices, left);
    assert.deepEqual(layers.get(5).mesh.pose(core).vertices, right);
    for (const [index, texture] of [[0, 'headband'], [3, 'forelock'], [4, 'hairBow'], [5, 'hairBow']]) {
        const {mesh, image, hitPart, overlay} = layers.get(index);
        assert.equal(mesh.texture, texture);
        assert.equal(image, images[texture]);
        assert.ok(image.ready && overlay);
        assert.equal(hitPart, 'hair');
        const before = mesh.pose(core).vertices.slice();
        for (let i = 0; i < roots.length; i += 2) roots[i] += .125;
        const after = mesh.pose(core).vertices;
        for (let i = 0; i < before.length; i += 5) {
            assert.ok(Math.abs(after[i] - before[i] - .125) < 1e-5);
            assert.equal(after[i + 1], before[i + 1]);
        }
    }
    const fallback = await loadHeadband({...rig, ids: rig.ids.slice(0, 4)});
    assert.deepEqual([...fallback.layers.keys()], [0, 3]);
    assert.equal(fallback.layers.get(0).mesh.vertices.at(-2), 1);
});

test('unrelated models or a different Roots topology skip the accessory', () => {
    assert.equal(headbandMesh({ids:[], vertexPositions:[]}), null);
    assert.equal(forelockMesh({ids:[], vertexPositions:[]}), null);
    assert.equal(headbandMesh({ids:['Roots'], vertexPositions:[new Float32Array(8)]}), null);
});
