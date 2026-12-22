'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const base = path.join(__dirname, '../electron/periphery/runtime');
const input = fs.readFileSync(base + '.cts', 'utf8');
const { outputText } = ts.transpileModule(input, { fileName: 'runtime.cts', compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, newLine: ts.NewLineKind.LineFeed
}});
if (process.argv.includes('--check')) {
    if (fs.readFileSync(base + '.cjs', 'utf8').replace(/\r\n/g, '\n') !== outputText)
        throw Error('Periphery runtime is stale: node scripts/compile-periphery-runtime.cjs');
} else {
    fs.writeFileSync(base + '.cjs', outputText);
}
