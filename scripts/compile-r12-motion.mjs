// Generate a runtime cache only from the pinned source motions, in file order.
import {readFile} from 'node:fs/promises';
import path from 'node:path';

export async function compileR12Motion(folder) {
    const {FileReferences}=JSON.parse(await readFile(path.join(folder,'Ailis.model3.json'),'utf8'));
    const header=[], tracks=[];
    for (const [{File}] of Object.values(FileReferences.Motions)) {
        if (!/^\w+\.motion3\.json$/.test(File)) throw Error('Unexpected motion name');
        const {Meta,Curves}=JSON.parse(await readFile(path.join(folder,File),'utf8'));
        const length=Meta.Duration*60;
        if (Meta.Fps!==60 || !Number.isInteger(length) || length<1 || length>3000) throw Error(File);
        header.push([File,Meta.Duration,Meta.Loop,Curves.map(c=>c.Id)]);
        for(const {Segments:s} of Curves){
            if (s.length!==length*3+2 || s[0]!==0) throw Error(File);
            const data=Buffer.alloc(4*(length+1));
            for(let i=0;i<=length;i++){
                const t=s[i*3], v=s[i*3+1];
                if ((i && s[i*3-1]!==0) || !Number.isFinite(t) || Math.abs(t-i/60)>1e-6 ||
                    !Number.isFinite(v) || Math.abs(v)>180) throw Error('Invalid motion key: '+File);
                data.writeFloatLE(v,i*4);
            }
            tracks.push(data);
        }
    }
    const meta=Buffer.from(JSON.stringify(header));
    const prefix=Buffer.alloc(4+Math.ceil(meta.length/4)*4);
    prefix.writeUInt32LE(meta.length);
    meta.copy(prefix,4);
    return Buffer.concat([prefix,...tracks]);
}
