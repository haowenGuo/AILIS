const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function buildOuterRuntime(root = path.resolve(__dirname, '..')) {
    const source = path.join(root, 'runtime/outer-host');
    const files = fs.readdirSync(source).filter(file => file.endsWith('.cts')).map(file => path.join(source, file));
    const program = ts.createProgram(files, {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
        strict: true, noEmitOnError: true, skipLibCheck: true, types: ['node'],
        rootDir: source, outDir: path.join(root, 'electron/outer-host'),
    });
    const diagnostics = ts.getPreEmitDiagnostics(program);
    if (diagnostics.length) throw new Error(ts.formatDiagnostics(diagnostics, {
        getCanonicalFileName: file => file, getCurrentDirectory: () => root, getNewLine: () => '\n',
    }));
    const result = program.emit(undefined, process.argv.includes('--check') ? (file, source) => {
        if (fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== source.replace(/\r\n/g, '\n')) {
            throw Error('Stale compiled runtime: ' + path.basename(file));
        }
    } : undefined);
    if (result.emitSkipped) throw new Error('Outer host TypeScript build failed');
    return { files: files.length, output: 'electron/outer-host' };
}
module.exports = { buildOuterRuntime };
if (require.main === module) console.log(JSON.stringify(buildOuterRuntime()));
