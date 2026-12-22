'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { Worker } = require('node:worker_threads');

function fixture(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-compiler-'));
    const root = path.join(fs.realpathSync.native(dir), 'app');
    fs.mkdirSync(root);
    const worker = new Worker(require.resolve('../electron/periphery/compiler.cjs'), {
        workerData: { applicationRoot: root }
    });
    t.after(async () => {
        await worker.terminate();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    return {
        root, dir,
        write(file, source) {
            const target = path.join(root, file);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, source);
        },
        async build(message = 'build') {
            const reply = once(worker, 'message');
            worker.postMessage(message);
            return (await reply)[0];
        }
    };
}

function run(bundle, styles) {
    return vm.runInNewContext('((__ailisStyle) => {\n' + bundle.code +
        '\nreturn __application;\n})(stage)', { stage: css => styles.push(css) });
}

test('worker bundles TS, re-exports, styles and raw assets with a callable mount', async t => {
    const app = fixture(t);
    app.write('main.ts', [
        'import "./first.css";',
        'import type { Marker } from "./late";',
        'import "./middle.css";',
        'import "./late";',
        'import { mount as start } from "./feature";',
        'import "./empty";',
        'export { start as mount };'
    ].join('\n'));
    app.write('empty.ts', '__ailisStyle(".direct {}");');
    app.write('late.ts', 'import "./late.css"; export type Marker = string;');
    app.write('middle.css', '.middle {}');
    app.write('late.css', '.late {}');
    app.write('feature/index.ts', [
        'import css from "../second.css";',
        'import "../first.css";',
        'import html from "../tpl.html?raw";',
        'import svg from "../icon.svg";',
        'import { current, bump } from "../state.ts";',
        'import type { Counter } from "../types";',
        'export function mount(): Counter { bump(); return [current, css, html, svg]; }'
    ].join('\n'));
    app.write('types.ts', 'throw Error("type-only module executed"); export type Counter = [number,string,string,string];');
    app.write('state.ts', 'export let current = 0; export const bump = () => ++current;');
    app.write('first.css', '.one {}');
    app.write('second.css', '.two {}');
    app.write('tpl.html', '<span>raw</span>');
    app.write('icon.svg', '<svg>"</svg>');
    const result = await app.build();
    assert.equal(result.error, undefined);
    assert.equal(result.service, null);
    const styles = [];
    const unit = run(result.ui, styles);
    assert.deepEqual(Array.from(unit.mount()), [1, '.two {}', '<span>raw</span>', '<svg>"</svg>']);
    assert.equal(unit.mount()[0], 2);
    assert.deepEqual(styles, ['.one {}', '.middle {}', '.late {}', '.two {}', '.direct {}']);
    assert.equal(result.ui.code.includes(app.root), false);
});

test('rebuilds reflect transitive edits only in affected entries', async t => {
    const app = fixture(t);
    app.write('main.ts', 'export { mount } from "./feature";');
    app.write('feature.ts', 'import text from "./tpl.html"; export const mount = () => text;');
    app.write('tpl.html', 'before');
    app.write('service.ts', 'export function mount() { return typeof document; }');
    const a = await app.build();
    assert.equal(a.error, undefined);
    app.write('unused.ts', 'throw Error("unreachable");');
    assert.deepEqual(await app.build(), a);
    app.write('tpl.html', 'after');
    const b = await app.build();
    assert.equal(b.error, undefined);
    assert.match(b.ui.revision, /^[a-f0-9]{64}$/);
    assert.notEqual(b.ui.revision, a.ui.revision);
    assert.deepEqual(b.service, a.service);
    assert.equal(run(b.service, []).mount(), 'undefined');
    assert.equal(run(b.ui, []).mount(), 'after');
    fs.unlinkSync(path.join(app.root, 'service.ts'));
    assert.deepEqual(await app.build(), { ui: b.ui, service: null });
});

test('invalid builds report one error, then the same worker can rebuild', async t => {
    const app = fixture(t);
    app.write('good.ts', 'export const present = 1;');
    app.write('bad.css', '@import "./more.css";');
    for (const [source, pattern] of [
        ['import "node:fs";', /relative import/],
        ['export * from "pkg";', /relative import/],
        ['import type { T } from "pkg";', /relative import/],
        ['import "https://invalid.test/script.js";', /relative import/],
        ['import "../foreign.ts";', /outside application/],
        ['import "./missing";', /Cannot resolve/],
        ['import "./good.ts?url";', /query/],
        ['import "./bad.css";', /CSS @import/],
        ['import { missing } from "./good";', /no exported member/],
        ['import obj = require("./good");', /static ES module/],
        ['export const mount = () => require("node:fs");', /CommonJS require/],
        ['export const mount = () => import("./good");', /static ES module/],
        ['export const mount = (p: string) => import(p);', /static ES module/],
        ['import "./good" with { type: "json" };', /attributes/],
        ['import defer * as good from "./good";', /phases/],
        ['export const mount = () => import.meta.url;', /static ES module/],
        ['await Promise.resolve(); export function mount() {}', /top.level.*await/i],
        ['export default function mount() {}', /named mount/],
        ['export const mount = 1;', /named mount/],
        ['export declare function mount(): void;', /ambient|named mount/],
        ['const f = () => 1; export type { f as mount };', /named mount/],
        ['// @ts-nocheck\nimport { missing } from "./good";', /suppression/],
        ['export const mount = (;', /main.ts:1/],
        ['/// <reference path="../outside.ts" />\nexport const mount = () => 1;', /reference directives/]
    ]) {
        app.write('main.ts', source);
        const result = await app.build();
        assert.deepEqual(Object.keys(result), ['error'], source);
        assert.match(result.error, pattern, source + ': ' + result.error);
    }
    app.write('main.ts', 'import "./other"; export const mount = () => 1;');
    app.write('other.ts', 'import "./main";');
    assert.match((await app.build()).error, /Circular/);
    app.write('other.ts', 'export {};');
    app.write('service.ts', 'export const x = 1;');
    assert.match((await app.build()).error, /service.ts.*mount/);
    fs.unlinkSync(path.join(app.root, 'service.ts'));
    assert.match((await app.build('other')).error, /Expected build/);
    const valid = await app.build();
    assert.equal(valid.error, undefined);
    assert.equal(run(valid.ui, []).mount(), 1);
});

test('rejects an import through a directory link outside the root', async t => {
    const app = fixture(t);
    const outside = path.join(app.dir, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'fragment.html'), 'outside');
    fs.symlinkSync(outside, path.join(app.root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
    app.write('main.ts', 'import text from "./linked/fragment.html"; export const mount = () => text;');
    assert.match((await app.build()).error, /outside application/);
});

test('building never executes application module bodies', async t => {
    const app = fixture(t);
    app.write('main.ts', 'export * from "./nested"; throw Error("browser only");');
    app.write('nested.ts', 'export function mount() {}');
    const result = await app.build();
    assert.equal(result.error, undefined);
    assert.throws(() => run(result.ui, []), /browser only/);
});
