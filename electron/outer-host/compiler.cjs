"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkOuterTypes = checkOuterTypes;
exports.buildNativeServices = buildNativeServices;
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const node_crypto_1 = require("node:crypto");
function checkOuterTypes(root) {
    const files = [];
    function collect(directory) {
        if (!fs.existsSync(directory))
            return;
        for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
            const file = path.join(directory, item.name);
            if (item.isSymbolicLink())
                throw new Error('Outer source cannot contain links');
            if (item.isDirectory())
                collect(file);
            else if (/\.tsx?$/.test(item.name))
                files.push(file);
        }
    }
    for (const directory of ['src', 'outer'])
        collect(path.join(root, directory));
    if (!files.length)
        return { files: 0, ok: true };
    const program = ts.createProgram(files, {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true, noEmit: true, noEmitOnError: true, skipLibCheck: true,
        allowJs: true, checkJs: false, types: [], jsx: ts.JsxEmit.ReactJSX,
    });
    const errors = ts.getPreEmitDiagnostics(program);
    if (errors.length)
        throw new Error(ts.formatDiagnostics(errors, {
            getCanonicalFileName: file => file, getCurrentDirectory: () => root, getNewLine: () => '\n',
        }).slice(0, 24000));
    return { files: files.length, ok: true };
}
function buildNativeServices(root, output = path.join(root, 'dist/native')) {
    root = path.resolve(root);
    output = path.resolve(output);
    if (![path.join(root, 'dist/native'), path.join(root, 'tmp/outer-native-dev')].includes(output))
        throw new Error('Unexpected native build destination');
    for (let directory = output; directory !== root; directory = path.dirname(directory)) {
        if (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink())
            throw new Error('Native build destination contains a link');
    }
    const source = path.join(root, 'outer/native');
    if (!fs.existsSync(source)) {
        if (fs.existsSync(output))
            throw new Error('Native source was removed; refusing stale compiled services');
        return { files: 0, ok: true };
    }
    const staging = `${output}.${(0, node_crypto_1.randomUUID)()}.tmp`, backup = `${output}.${(0, node_crypto_1.randomUUID)()}.backup`;
    const files = ts.sys.readDirectory(source, ['.cts', '.ts'], ['**/legacy/**']);
    const program = ts.createProgram(files, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, noEmitOnError: true,
        skipLibCheck: true, types: [], rootDir: source, outDir: staging });
    const errors = ts.getPreEmitDiagnostics(program);
    if (errors.length)
        throw new Error(ts.formatDiagnostics(errors, {
            getCanonicalFileName: file => file, getCurrentDirectory: () => root, getNewLine: () => '\n',
        }).slice(0, 24000));
    let committed = false;
    try {
        if (program.emit().emitSkipped)
            throw new Error('Native outer TypeScript compilation failed');
        const legacy = path.join(source, 'legacy');
        if (fs.existsSync(legacy))
            fs.cpSync(legacy, path.join(staging, 'legacy'), { recursive: true });
        if (!fs.existsSync(path.join(staging, 'service.cjs')))
            throw new Error('Native service entry is missing');
        if (fs.existsSync(output))
            fs.renameSync(output, backup);
        try {
            fs.renameSync(staging, output);
            committed = true;
        }
        catch (error) {
            if (fs.existsSync(backup))
                fs.renameSync(backup, output);
            throw error;
        }
    }
    finally {
        // These create-new sibling paths were resolved under the checked build root.
        fs.rmSync(staging, { recursive: true, force: true });
        if (committed)
            fs.rmSync(backup, { recursive: true, force: true });
    }
    return { files: files.length, ok: true };
}
