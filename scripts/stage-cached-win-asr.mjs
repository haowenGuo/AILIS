// Build only: reuse the checksummed Windows CPU package without copying local
// caches, user files or stale wheels from a developer's Python environment.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { includeAsrFile } from './asr-file-filter.mjs';
const project = fileURLToPath(new URL('../', import.meta.url));
const source = path.resolve(process.argv[2]);
const out = path.join(project,'build-cache/ailis-asr-runtime');
const read = async file => JSON.parse(await fs.readFile(file,'utf8'));
const sha = async file => {
    const h=createHash('sha256');
    for await (const chunk of createReadStream(file)) h.update(chunk);
    return h.digest('hex');
};
const manifest=await read(path.join(source,'manifest.json'));
if (process.platform!=='win32' || process.arch!=='x64' || manifest.platform!=='win32' ||
    manifest.arch!=='x64' || manifest.dependencies.python!=='3.12.10' || manifest.device!=='cpu' ||
    manifest.modelId!=='openai/whisper-small' || manifest.modelRevision!=='973afd24965f72e36ca33b3055d56a652f456b4d')
    throw Error('Expected frozen Windows x64 Whisper Small runtime');
const lock=await fs.readFile(path.join(project,'installer/asr-requirements-win-x64.lock'),'utf8');
const previous=await fs.readFile(path.join(source,'requirements.lock'),'utf8');
const entries=s=>s.replaceAll('\r','').split(/\n(?=[\w-]+==)/).filter(x=>x.includes('=='))
    .map(x=>x.split('\n').filter(y=>!y.trim().startsWith('#')).join('\n').trim());
const pins=entries(lock);
const original=new Set(entries(previous));
if (pins.length<10 || !pins.every(x=>original.has(x))) throw Error('Cache wheel hashes or versions differ');
const normalize=s=>s.toLowerCase().replaceAll('_','-');
const packages=Object.fromEntries(Object.entries(manifest.dependencies.packages)
    .filter(([name,ver])=>pins.some(pin=>normalize(pin.split(' ')[0])===normalize(name+'=='+ver))));
if (Object.keys(packages).length!==pins.length) throw Error('Cache dependency set incomplete');
const input=(await read(path.join(source,'files.sha256.json'))).files;
const model=(await read(path.join(project,'installer/asr-model-files.json'))).files;
const skip=/^(?:audioread|cloudpickle|decorator|joblib|lazy_loader|librosa|llvmlite|msgpack|narwhals|numba|platformdirs|pooch|scikit_learn|scipy|sklearn|soxr|threadpoolctl)(?:\/|\.libs\/|\.py$|-\d)/;
const rows=input.filter(({path:p})=>{
    if(!/^(?:python|site-packages|asr-cache)\//.test(p)) return false;
    if(p.includes('\\') || p.includes(':') || p.split('/').includes('..')) throw Error('Unsafe cache path');
    if(!p.startsWith('site-packages/')) return true;
    const sub=p.slice(14);
    return !skip.test(sub) && includeAsrFile(sub,'win32');
});
for(const file of model) {
    const item=rows.find(r=>r.path==='asr-cache/models--openai--whisper-small/snapshots/'+manifest.modelRevision+'/'+file.path);
    if(item?.sha256!==file.sha256 || item.bytes!==file.bytes) throw Error('Bad Whisper asset: '+file.path);
}
await fs.mkdir(out);
let offset=0;
await Promise.all(Array.from({length:6},async()=>{
    while(offset<rows.length){
        const row=rows[offset++],to=path.join(out,row.path);
        await fs.mkdir(path.dirname(to),{recursive:true});
        await fs.copyFile(path.join(source,row.path),to);
        if((await fs.stat(to)).size!==row.bytes || await sha(to)!==row.sha256) throw Error('Bad cached file: '+row.path);
    }
}));
manifest.dependencies.packages=packages;
manifest.preparedAt=new Date().toISOString();
const output=async(name,bytes)=>{
    const file=path.join(out,name);
    await fs.writeFile(file,bytes);
    rows.push({path:name,bytes:(await fs.stat(file)).size,sha256:await sha(file)});
};
await output('manifest.json',JSON.stringify(manifest,null,2));
await output('requirements.lock',lock);
for(const name of ['asr-third-party-notices.md','whisper-MIT-LICENSE.txt','whisper-Apache-2.0-LICENSE.txt','asr-platforms.json','asr-model-files.json'])
    await output(name,await fs.readFile(path.join(project,'installer',name)));
const totalBytes=rows.reduce((n,row)=>n+row.bytes,0);
await fs.writeFile(path.join(out,'files.sha256.json'),JSON.stringify({files:rows,totalBytes},null,2));
console.log({files:rows.length,totalBytes,packages:Object.keys(packages).length});
