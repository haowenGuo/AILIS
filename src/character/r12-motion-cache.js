// The desktop build also ships the original motion files for compatibility.
// SHA-256 pins both the metadata and the exact Float32 samples. No code is
// loaded from the cache. Each model instance owns its writable backing store.
import {readLive2DResource} from './live2d-resource.js';

const digest='1494168ff73bd301ba1ab0173a0cc22e0a033051dd1c70ba73620f5cb206d4ad';

export async function loadMotionCache(url) {
    if (!url || new Uint8Array(new Uint32Array([1]).buffer)[0]!==1) return null;
    let bytes;
    try {
        bytes=await readLive2DResource(url,'R12 motion cache',r=>r.arrayBuffer());
    } catch (error) {
        if (error.message==='R12 motion cache HTTP 404') return null;
        throw error;
    }
    const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    if (Array.from(sum,b=>b.toString(16).padStart(2,'0')).join('')!==digest)
        throw Error('R12 motion cache checksum mismatch');
    const length=new DataView(bytes).getUint32(0,true);
    const table=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,length)));
    let offset=4+Math.ceil(length/4)*4;
    const files=new Map();
    for (const [file,Duration,Loop,ids] of table) {
        const Curves=ids.map(Id=>{
            const packed=new Float32Array(bytes,offset,Duration*60+1);
            offset+=packed.byteLength;
            return {Id,packed};
        });
        files.set(file,{Meta:{Duration,Loop,Fps:60},Curves});
    }
    return files;
}
