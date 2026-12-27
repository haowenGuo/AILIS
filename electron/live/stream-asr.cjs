'use strict';
const {parentPort} = require('node:worker_threads');
const path=require('node:path');
const dir=require('node:worker_threads').workerData;
const file=name=>path.join(dir,name);
const sherpa=require('sherpa-onnx-node');
const engine=new sherpa.OnlineRecognizer({
    featConfig:{sampleRate:16000,featureDim:80},
    modelConfig:{tokens:file('tokens.txt'),numThreads:2,provider:'cpu',debug:0,
        transducer:{encoder:file('encoder.int8.onnx'),decoder:file('decoder.onnx'),joiner:file('joiner.int8.onnx')}},
    decodingMethod:'greedy_search',enableEndpoint:false
});
let stream, id, last='';
parentPort.postMessage({ready:true});
parentPort.on('message',msg=>{
    if (msg.start) {
        stream=engine.createStream();
        last='';
        id=msg.id;
    }
    if (!stream || id!==msg.id) return;
    if (msg.samples?.length) stream.acceptWaveform({samples:msg.samples,sampleRate:16000});
    if (msg.final) {
        stream.acceptWaveform({samples:new Float32Array(6400),sampleRate:16000});
        stream.inputFinished();
    }
    while (engine.isReady(stream)) engine.decode(stream);
    const text=engine.getResult(stream).text.trim().slice(0,500);
    if (text!==last || msg.final) parentPort.postMessage({id,text,final:!!msg.final});
    last=text;
    if (msg.final) stream=null;
});
