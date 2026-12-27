// Stage the same streaming model on every native runner. Never fetch at runtime.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const name = 'sherpa-onnx-streaming-zipformer-zh-int8-2025-06-30';
const url = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' + name + '.tar.bz2';
const cache = fileURLToPath(new URL('../build-cache/live-download/', import.meta.url));
const dest = fileURLToPath(new URL('../build-cache/ailis-live-asr/', import.meta.url));
const archive = join(cache, name + '.tar.bz2');
const expected = {
    'encoder.int8.onnx': '5ac51e27981bb4dab01bb9be4958453ba50c3b61c063ddda0eab23fd3671aa4f',
    'decoder.onnx': '06522ad63cec0fdf6809f4e1db9bb4f7d710c34582e3b35db62ac60eccafac7e',
    'joiner.int8.onnx': 'b34584dc6f561089e1d747fedebb3765f2caa72c927ef54d7ca55e5ae40a814b',
    'tokens.txt': '6193c7ea1c96d0d9a1e9652789b40d13a8a913b434a5451e93158f5a09fd6652',
    'README.md': '24a953594138ebd61a4e60637febcff1cecd4f79ed05632109a937b74f9ebcd7'
};
async function verify(file, value) {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(file)) h.update(chunk);
    if (h.digest('hex') !== value) throw Error('Live model hash mismatch: ' + file);
}
if (!process.argv.includes('--verify')) {
    await mkdir(cache, { recursive: true });
    await mkdir(dest, { recursive: true });
    execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl',
        ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--retry', '3', '--max-time', '300', '-o', archive, url]);
    await verify(archive, '5a2832047ea1f97dd0dc595b816c230c4bafad65cfc0341fa57517cadc50afd0');
    execFileSync('tar', ['-xf', archive, '-C', cache]);
    for (const file of Object.keys(expected)) await copyFile(join(cache,name,file), join(dest,file));
}
for (const [file, hash] of Object.entries(expected)) await verify(join(dest,file),hash);
console.log('Live ASR model verified:', name);
