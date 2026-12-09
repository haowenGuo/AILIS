'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Script } = require('node:vm');
const { parentPort, workerData } = require('node:worker_threads');
const ts = require('typescript');

// Closed, static browser modules. No tsconfig, package resolution, plugins,
// file emission or evaluation of editable code on the compiler thread.
const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    verbatimModuleSyntax: true,
    allowSyntheticDefaultImports: false,
    moduleDetection: ts.ModuleDetectionKind.Force,
    types: [],
    strict: false,
    skipLibCheck: true,
    noUncheckedSideEffectImports: true,
    newLine: ts.NewLineKind.LineFeed
};

function entryExists(file) {
    return !!fs.lstatSync(file, { throwIfNoEntry: false });
}

function inside(root, file) {
    const rel = path.relative(root, file);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
        throw Error('Path outside application: ' + file);
    }
    return file;
}

function resolveImport(root, directory, spec) {
    if (!/^\.{1,2}\//.test(spec) || /[\\:#\x00-\x1f]/.test(spec)) {
        throw Error('Expected a local relative import: ' + spec);
    }
    const name = spec.replace(/(\.(?:html|svg))\?raw$/, '$1');
    if (name.includes('?')) throw Error('Unsupported import query: ' + spec);
    const file = inside(root, path.resolve(directory, name));
    const ext = path.extname(name);
    const candidates = ext ? [file] : [file + '.ts', path.join(file, 'index.ts')];
    for (const candidate of candidates) {
        inside(root, candidate);
        if (!entryExists(candidate)) continue;
        const real = inside(root, fs.realpathSync.native(candidate));
        if (!/\.(ts|css|html|svg)$/.test(real) || /\.d\.ts$/.test(real) ||
            path.extname(real) !== path.extname(candidate) || !fs.statSync(real).isFile()) {
            throw Error('Unsupported application module: ' + spec);
        }
        return real;
    }
    throw Error('Cannot resolve local module: ' + spec);
}

function checkSyntax(sf, add) {
    if (sf.commentDirectives?.length || sf.checkJsDirective?.enabled === false) {
        throw Error('TypeScript diagnostic suppression is not supported');
    }
    if (sf.referencedFiles.length || sf.typeReferenceDirectives.length || sf.libReferenceDirectives.length ||
        sf.amdDependencies.length || sf.moduleName || sf.hasNoDefaultLib) {
        throw Error('Compiler reference directives are not supported');
    }
    function visit(n, inFunction = false) {
        if (!inFunction && (ts.isAwaitExpression(n) || (ts.isForOfStatement(n) && n.awaitModifier))) {
            throw Error('Top-level await is not supported');
        }
        if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
            const phase = n.importClause?.phaseModifier;
            if (n.attributes || (phase && phase !== ts.SyntaxKind.TypeKeyword)) {
                throw Error('Import attributes and phases are not supported');
            }
            if (n.moduleSpecifier) {
                if (n.parent !== sf || !ts.isStringLiteral(n.moduleSpecifier)) throw Error('Invalid static import');
                add(n.moduleSpecifier.text);
            }
        }
        if (ts.isImportTypeNode(n) || ts.isImportEqualsDeclaration(n) ||
            (ts.isExportAssignment(n) && n.isExportEquals) || n.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isMetaProperty(n) && n.keywordToken === ts.SyntaxKind.ImportKeyword)) {
            throw Error('Only static ES module imports and exports are supported');
        }
        if (ts.isIdentifier(n) && ['require', 'exports'].includes(n.text) &&
            !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) &&
            !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) {
            throw Error('CommonJS ' + n.text + ' is not supported');
        }
        ts.forEachChild(n, child => visit(child, inFunction || ts.isFunctionLike(n)));
    }
    visit(sf);
}

function assetSource(file, text) {
    if (file.endsWith('.ts')) return text;
    const css = file.endsWith('.css');
    // CSS is staged verbatim. Do not delegate nested imports to Chromium.
    const atRule = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|@(?:import\b|[\w-]*\\)/gi;
    if (css && [...text.matchAll(atRule)].some(m => m[0][0] === '@')) {
        throw Error('CSS @import is not supported; import styles from TypeScript');
    }
    return 'const text = ' + JSON.stringify(text) + ';\n' +
        (css ? '__ailisStyle(text);\n' : '') + 'export default text;\n';
}

function bundle(root, entry) {
    const files = new Map();
    const virtual = new Map();
    function collect(file) {
        if (files.has(file)) return files.get(file);
        const id = files.size;
        const name = '/application/' + id + '.ts';
        const text = fs.readFileSync(file, 'utf8');
        const label = path.relative(root, file).split(path.sep).join('/');
        const mod = { id, label, text, deps: new Map() };
        files.set(file, mod);
        virtual.set(name, mod);
        try {
            mod.sf = ts.createSourceFile(name, assetSource(file, text) + '\nexport {};\n', options.target, true);
            checkSyntax(mod.sf, spec => {
                if (!mod.deps.has(spec)) mod.deps.set(spec, collect(resolveImport(root, path.dirname(file), spec)));
            });
        } catch (e) {
            throw Error(label + ': ' + e.message);
        }
        return mod;
    }
    const main = collect(resolveImport(root, root, './' + entry));
    const hostTypes = '/application/host.d.ts';
    virtual.set(hostTypes, { sf: ts.createSourceFile(hostTypes,
        'declare function __ailisStyle(css: string): void;', options.target, true) });

    // The only non-application inputs the TS checker may read are its own
    // bundled standard library declarations. Never discover ambient @types.
    const base = ts.createCompilerHost(options);
    const libDir = path.resolve(path.dirname(ts.getDefaultLibFilePath(options)));
    const library = file => path.resolve(path.dirname(file)) === libDir &&
        /^lib(?:\.[\w.-]+)?\.d\.ts$/.test(path.basename(file));
    const host = {
        ...base,
        getCurrentDirectory: () => '/',
        getSourceFile: (f, ...args) => virtual.get(f)?.sf || (library(f) ? base.getSourceFile(f, ...args) : undefined),
        fileExists: f => virtual.has(f) || (library(f) && base.fileExists(f)),
        readFile: f => virtual.get(f)?.sf.text ?? (library(f) ? base.readFile(f) : undefined),
        directoryExists: () => false,
        getDirectories: () => [],
        resolveModuleNames: (specs, f) => specs.map(spec => {
            const dep = virtual.get(f)?.deps?.get(spec);
            return dep && { resolvedFileName: dep.sf.fileName, extension: ts.Extension.Ts };
        })
    };
    const program = ts.createProgram([...virtual.keys()], options, host);
    function report(diagnostics) {
        const d = diagnostics.find(item => item.category === ts.DiagnosticCategory.Error);
        if (!d) return;
        const pos = d.file && d.file.getLineAndCharacterOfPosition(d.start || 0);
        const where = pos ? (virtual.get(d.file.fileName)?.label || d.file.fileName) + ':' + (pos.line + 1) : entry;
        throw Error(where + ': ' + ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    }
    report(program.getSyntacticDiagnostics());
    report(program.getSemanticDiagnostics());
    const checker = program.getTypeChecker();
    for (const mod of files.values()) {
        for (const exp of checker.getExportsOfModule(checker.getSymbolAtLocation(mod.sf))) {
            const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
            if (sym.flags & ts.SymbolFlags.Value && !checker.getTypeOnlyAliasDeclaration(exp)) {
                if (exp.name === '__esModule' || sym.declarations?.every(d => d.flags & ts.NodeFlags.Ambient)) {
                    throw Error(mod.label + ': unsupported reserved or ambient value export ' + exp.name);
                }
            }
        }
    }
    const mount = checker.getExportsOfModule(checker.getSymbolAtLocation(main.sf)).find(s => s.name === 'mount');
    if (!mount || checker.getTypeOnlyAliasDeclaration(mount) ||
        !checker.getTypeOfSymbolAtLocation(mount, main.sf).getCallSignatures().length) {
        throw Error(entry + ' requires a callable named mount export');
    }

    // First emit ES modules so TS erases types and preserves value-import
    // order. Lower those modules to synchronous factories with live bindings;
    // each factory receives only its already-initialized local imports.
    const chunks = [];
    const done = new Set(), pending = new Set();
    function emit(mod) {
        if (done.has(mod)) return;
        if (pending.has(mod)) throw Error('Circular runtime import: ' + mod.label);
        pending.add(mod);
        let esm;
        report(program.emit(mod.sf, (_, output) => { esm = output; }).diagnostics);
        const refs = new Map();
        const lowered = ts.transpileModule(esm, {
            fileName: 'unit.js',
            compilerOptions: { target: options.target, module: ts.ModuleKind.CommonJS,
                newLine: options.newLine },
            reportDiagnostics: true,
            transformers: { before: [() => sf => {
                for (const s of sf.statements) {
                    if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier) continue;
                    const spec = s.moduleSpecifier.text;
                    const dep = mod.deps.get(spec);
                    if (!dep) throw Error('Unexpected emitted dependency: ' + spec);
                    refs.set(spec, dep);
                }
                return sf;
            }] }
        });
        report(lowered.diagnostics);
        const bindings = [];
        for (const [spec, dep] of refs) {
            emit(dep);
            bindings.push(JSON.stringify(spec) + ': units[' + dep.id + ']');
        }
        chunks.push('(function(require, exports) {\n' + lowered.outputText +
            '\n})(local({' + bindings.join(', ') + '}), units[' + mod.id + ']);');
        done.add(mod);
        pending.delete(mod);
    }
    emit(main);
    const code = 'const __application = (() => {\n"use strict";\nconst units = Array.from({ length: ' +
        files.size + ' }, () => Object.create(null));\nconst local = table => spec => table[spec];\n' +
        chunks.join('\n') + '\nreturn units[0];\n})();';
    new Script(code, { filename: entry }); // Parse only; user code runs in the isolated world.
    const revision = createHash('sha256').update(code);
    for (const { label, text } of files.values()) revision.update(JSON.stringify([label, text]));
    return { code, revision: revision.digest('hex') };
}

function build(applicationRoot) {
    const root = fs.realpathSync.native(applicationRoot);
    if (path.relative(root, path.resolve(applicationRoot)) !== '') throw Error('Linked application root');
    const ui = bundle(root, 'main.ts');
    const service = entryExists(path.join(root, 'service.ts')) ? bundle(root, 'service.ts') : null;
    return { ui, service };
}

if (parentPort && workerData?.applicationRoot) {
    parentPort.on('message', message => {
        try {
            if (message !== 'build') throw Error('Expected build message');
            parentPort.postMessage(build(workerData.applicationRoot));
        } catch (e) {
            parentPort.postMessage({ error: e.message });
        }
    });
}
