'use strict';
// Run using the bundled Electron in Node mode. Do not import native addons
// from the project: only the packaged workers should be able to resolve them.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { once } = require('node:events');
const resources = process.platform === 'darwin'
    ? path.resolve(path.dirname(process.execPath), '../Resources')
    : path.join(path.dirname(process.execPath), 'resources');
const app = path.join(resources, 'app.asar');
const timeout = setTimeout(() => { throw Error('Packaged ASR worker timed out'); }, 40000);
async function probe(script, workerData, test) {
    const worker = new Worker(path.join(app,'electron',script), {workerData});
    try {
        const [first]=await once(worker,'message');
        assert.equal(first.ready,true);
        await test(worker);
    } finally { await worker.terminate(); }
}
async function verify() {
    assert(!fs.existsSync(path.join(app,'node_modules/stockfish/bin/stockfish.wasm')));
    assert(fs.existsSync(path.join(app,'node_modules/stockfish/bin/stockfish-18-lite-single.wasm')));
    for (const name of ['sharp','@xenova/transformers','onnxruntime-web']) {
        assert(!fs.existsSync(path.join(app,'node_modules',name)),name);
    }
    await probe('wake-word-worker.cjs',{root:path.join(resources,'ailis-wake-model')},async worker=>{
        worker.postMessage({id:1,sampleRate:16000,samples:new Float32Array(16000)});
        const [result]=await once(worker,'message');
        assert.equal(result.keyword,'');
        console.log('Wake engine: silence passed');
    });
    await probe('live/stream-asr.cjs',path.join(resources,'ailis-live-asr'),async worker=>{
        const wav=fs.readFileSync(path.join(__dirname,'fixtures/asr-install/chinese-basic.wav'));
        assert.equal(wav.readUInt32LE(24),16000);
        const start=wav.indexOf('data')+8;
        const samples=Float32Array.from(new Int16Array(wav.buffer,wav.byteOffset+start,wav.readUInt32LE(start-4)/2),n=>n/32768);
        const done=new Promise((resolve,reject)=>{
            worker.once('error',reject);
            worker.on('message',msg=>{if(msg.final)resolve(msg.text);});
        });
        for(let i=0;i<samples.length;i+=320) worker.postMessage({id:7,start:i===0,final:i+320>=samples.length,samples:samples.slice(i,i+320)});
        const text=await done;
        console.log('Live audio:',text);
        assert.match(text,/磁盘/);
    });
}
verify().then(()=>clearTimeout(timeout),err=>{clearTimeout(timeout);console.error(err);process.exitCode=1;});
