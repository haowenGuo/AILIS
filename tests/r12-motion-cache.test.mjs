import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {compileR12Motion} from '../scripts/compile-r12-motion.mjs';
import {loadMotionCache} from '../src/character/r12-motion-cache.js';
import {MaidPerformance} from '../src/character/live2d-model-system.js';
import {extensionIds} from '../src/character/r12-touch-boards.js';

test('R12 bank matches all clip samples and rejects damaged data',async t=>{
    const root=fileURLToPath(new URL('../Resources/AilisR12/',import.meta.url));
    const data=await compileR12Motion(root);
    const url='https://example.invalid/';
    const read=file=>readFileSync(join(root,file));
    const {FileReferences:{Motions:motions}}=JSON.parse(read('Ailis.model3.json'));
    const raw=new Map(Object.values(motions).map(([{File}])=>[url+File,read(File)]));
    const cacheUrl=url+'motions.f32';
    t.mock.method(globalThis,'fetch',async key=>new Response(String(key)===cacheUrl?data:raw.get(String(key))));
    const ids=new Set([...extensionIds,...JSON.parse(read('LivingIdle.motion3.json')).Curves.map(c=>c.Id)]);
    const params=new Map([...ids].map((id,i)=>[id,i]));
    const bounds={defaultValues:new Float32Array(ids.size),minimumValues:new Float32Array(ids.size).fill(-180),
        maximumValues:new Float32Array(ids.size).fill(180)};
    const cache=await loadMotionCache(cacheUrl);
    assert.equal(cache.size,21);
    const args=[url+'Ailis.model3.json',motions,params,bounds];
    const plain=await MaidPerformance.create(...args);
    const optimized=await MaidPerformance.create(...args,cache);
    assert.deepEqual(optimized.clips,plain.clips);
    if(process.env.AILIS_R12_BENCH) {
        const times=[[],[]];
        for(const which of [0,1,1,0,1,0,0,1,0,1,1,0]){
            const t0=performance.now();
            await MaidPerformance.create(...args, which?await loadMotionCache(cacheUrl):null);
            times[which].push(+(performance.now()-t0).toFixed(2));
        }
        console.log('motion prep (in-memory responses, ms)',times);
    }
    data[100]^=1;
    await assert.rejects(loadMotionCache(cacheUrl),/checksum mismatch/);
});
