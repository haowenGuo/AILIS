// Only for the pinned R12 model on its private WebGL2 stage. Cubism owns the
// textures and computes every pose. Topology and UVs belong to the .moc3 and
// never animate. Keep them on the device; update only deformed positions.
export const r12StageVao = Symbol('R12 active stage VAO');

export const r12FlushMeshes = Symbol('R12 finish consecutive meshes');

const vertexSource = `
    attribute vec2 position;
    attribute vec2 uv;
    uniform mat4 transform;
    varying vec2 texCoord;
    void main() {
        gl_Position = transform * vec4(position, 0.0, 1.0);
        texCoord = vec2(uv.x, 1.0 - uv.y);
    }`;
const fragmentSource = `
    precision mediump float;
    varying vec2 texCoord;
    uniform sampler2D atlas;
    uniform vec4 tint;
    uniform vec3 multiplyTint, screenTint;
    void main() {
        vec4 sampleColor = texture2D(atlas, texCoord);
        vec3 base = sampleColor.rgb * multiplyTint;
        vec3 rgb = (base + screenTint * sampleColor.a) - base * screenTint;
        gl_FragColor = tint * vec4(rgb, sampleColor.a);
    }`;

function makeProgram(gl) {
    const program = gl.createProgram();
    if (!program) return null;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
        const shader = gl.createShader(type);
        if (!shader) { gl.deleteProgram(program); return null; }
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program, 0, 'position');
    gl.bindAttribLocation(program, 1, 'uv');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return null; }
    return program;
}

function release(gl, mesh) {
    gl.deleteBuffer(mesh.xy);
    gl.deleteBuffer(mesh.uv);
    gl.deleteBuffer(mesh.index);
    gl.deleteVertexArray(mesh.vao);
}

function allocate(gl, positions, coords, indices) {
    const mesh = { vao: gl.createVertexArray(), xy: gl.createBuffer(), uv: gl.createBuffer(),
        index: gl.createBuffer(), bytes: positions.byteLength, coords, indices };
    if (!mesh.vao || !mesh.xy || !mesh.uv || !mesh.index) {
        release(gl, mesh);
        return null;
    }
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.uv);
    gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.xy);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.bytes, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return mesh;
}

export function createR12MeshCache(gl) {
    const program = makeProgram(gl);
    if (!program) return null;
    const location = key => gl.getUniformLocation(program, key);
    const transform = location('transform'), tint = location('tint');
    const multiply = location('multiplyTint'), screen = location('screenTint');
    const meshes = new Map();
    let active = false, lastTexture, lastCull;
    // Uniforms are private to this program. Cubism reuses mutable arrays and
    // colors, so remember numeric values, not object identities.
    const matrix = new Float32Array(16);
    let matrixSet = false;
    const lastTint = [], lastMul = [], lastScreen = [];
    function rgb(loc, prev, c) {
        if (prev[0] === c.r && prev[1] === c.g && prev[2] === c.b) return;
        gl.uniform3f(loc, c.r, c.g, c.b);
        prev[0] = c.r; prev[1] = c.g; prev[2] = c.b;
    }
    return {
        flush(stageVao) {
            if (!active) return;
            active = false;
            lastTexture = lastCull = undefined;
            gl.useProgram(null);
            gl.bindVertexArray(stageVao);
        },
        draw(renderer, model, id) {
            const texture = renderer.getBindedTextures().getValue(model.getDrawableTextureIndex(id));
            if (!texture) return false;
            const positions = model.getDrawableVertices(id), coords = model.getDrawableVertexUvs(id);
            const indices = model.getDrawableVertexIndices(id);
            if (!(indices instanceof Uint16Array) || !(positions instanceof Float32Array) ||
                !(coords instanceof Float32Array) || coords.length !== positions.length ||
                indices.length !== model.getDrawableVertexIndexCount(id)) return false;
            let mesh = meshes.get(id);
            if (mesh && (mesh.coords !== coords || mesh.indices !== indices || mesh.bytes !== positions.byteLength)) {
                release(gl, mesh);
                meshes.delete(id);
                mesh = null;
            }
            const color = renderer.getModelColorWithOpacity(model.getDrawableOpacity(id));
            const mul = model.getMultiplyColor(id), scr = model.getScreenColor(id);
            if (!mesh) {
                mesh = allocate(gl, positions, coords, indices);
                if (!mesh) return false;
                meshes.set(id, mesh);
            } else {
                gl.bindVertexArray(mesh.vao);
                gl.bindBuffer(gl.ARRAY_BUFFER, mesh.xy);
            }
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
            if (!active) {
                active = true;
                gl.frontFace(gl.CCW);
                gl.useProgram(program);
                gl.activeTexture(gl.TEXTURE0);
                gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            }
            const cull = !!renderer.isCulling();
            if (lastCull !== cull) {
                if (cull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
                lastCull = cull;
            }
            if (lastTexture !== texture) {
                gl.bindTexture(gl.TEXTURE_2D, texture);
                lastTexture = texture;
            }
            const mvp = renderer.getMvpMatrix().getArray();
            for (let i = 0; i < 16; i++) {
                if (matrixSet && matrix[i] === mvp[i]) continue;
                gl.uniformMatrix4fv(transform, false, mvp);
                matrix.set(mvp);
                matrixSet = true;
                break;
            }
            if (lastTint[0] !== color.r || lastTint[1] !== color.g || lastTint[2] !== color.b || lastTint[3] !== color.a) {
                gl.uniform4f(tint, color.r, color.g, color.b, color.a);
                lastTint[0] = color.r; lastTint[1] = color.g; lastTint[2] = color.b; lastTint[3] = color.a;
            }
            rgb(multiply, lastMul, mul);
            rgb(screen, lastScreen, scr);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
            return true;
        },
        dispose() {
            for (const mesh of meshes.values()) release(gl, mesh);
            meshes.clear();
            gl.deleteProgram(program);
        }
    };
}
