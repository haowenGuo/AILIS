// Usage: node tests/asr-latency-replay.cjs <resources> [original|current] [pairs]
// Identical private interpreter, CPU model and WAVs for both paths. No live mic.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const os = require('node:os');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const resources = path.resolve(process.argv[2] || 'release/win-unpacked/resources');
const original = process.argv[3] === 'original';
const root = original ? path.join(resources,'app.asar.unpacked') : path.join(__dirname,'..');
const fixtures = path.join(__dirname, 'fixtures/asr-install');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'ailis-asr-replay-'));
const runtime = path.join(resources,'ailis-asr-runtime');
const clock = () => Math.round(performance.now());
let started, workerSpawnMs, seen = 0;
const spawn = cp.spawn;
cp.spawn = (cmd, args, opts) => {
    if (args.at(-1)?.endsWith('desktop_asr_worker.py')) {
        assert.equal(path.resolve(cmd),path.join(runtime,'python/python.exe'));
        workerSpawnMs = clock() - started;
        seen++;
    }
    return spawn(cmd, args, opts);
};
for (const key of Object.keys(process.env)) {
    if (/^(AILIS|PYTHON|OMP_|MKL_|HF_|TRANSFORMERS_)/.test(key)) delete process.env[key];
}
Object.assign(process.env,{AILIS_ASR_RUNTIME_DIR:runtime, AILIS_ASR_LOCAL_ONLY:'1',
    AILIS_ASR_CACHE_DIR:path.join(runtime,'asr-cache'), HF_HUB_OFFLINE:'1', TRANSFORMERS_OFFLINE:'1',
    APPDATA:profile, LOCALAPPDATA:profile, USERPROFILE:profile});
const {DesktopASRManager}=require(path.join(root,'electron/local-asr-manager.cjs'));
const manager=new DesktopASRManager({app:{isPackaged:false,getPath:()=>profile}});
const data=JSON.parse(fs.readFileSync(path.join(fixtures,'fixtures.json'),'utf8').replace(/^\uFEFF/,''));
(async()=>{
    started=clock();
    await manager.warmup();
    const warmupMs=clock()-started;
    assert.equal(seen,1);
    assert.equal(manager.pythonCommand.source,'packaged-asr-runtime');
    const times=[];
    console.log('COLD',JSON.stringify({original,workerSpawnMs,warmupMs,afterSpawnMs:warmupMs-workerSpawnMs}));
    for(let i=0;i<Number(process.argv[4]||1);i++) for(const {file} of data.cases){
        const audioBytes=fs.readFileSync(path.join(fixtures,file));
        const start=clock();
        const r=await manager.transcribeAudioBytes({audioBytes,preset:'fast'});
        assert.equal(r.model_id,'openai/whisper-small');
        assert.ok(r.text);
        times.push({file,ms:clock()-start,modelMs:Math.round(1000*r.timing.model_seconds),text:r.text});
    }
    console.log('ASR',JSON.stringify(times));
    const exit=once(manager.child,'close');
    manager.child.stdin.end();
    assert.equal((await exit)[0],0);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>manager.close());
