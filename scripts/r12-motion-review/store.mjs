import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {tags} from './catalog.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,20);
export function openRatings(folder,items,version){
    const file=path.join(folder,'ratings.json');
    const saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{schema:1,records:{}};
    if(saved.schema!==1 || !saved.records || Array.isArray(saved.records) || typeof saved.records!=='object')
        throw Error('Cannot load '+file+'; existing file left intact');
    const byId=new Map(items.map(item=>[item.id,item]));
    for(const item of items)item.fingerprint=hash([version,item.id,item.play]);
    const read=item=>saved.records[item.fingerprint]?.rating;
    const all=()=>Object.fromEntries(items.filter(read).map(item=>[item.id,read(item)]));
    function save(data){
        const item=byId.get(data?.id),r=data?.rating;
        if(!item || !r || item.fingerprint!==data.fingerprint ||
           !(r.score===null || (Number.isInteger(r.score)&&r.score>=1&&r.score<=5)) ||
           typeof r.note!=='string' || r.note.length>600 ||
           !Array.isArray(r.tags) || r.tags.length>tags.length || r.tags.some(t=>!tags.includes(t)) ||
           !(r.at===null || (Number.isFinite(r.at)&&r.at>=0&&r.at<=60)))
            return {status:400,error:'评分内容无效，请刷新后重试'};
        const old=read(item);
        if((old?.revision??0)!==data.revision)return {status:409,error:'另一页修改过此项，请先复制备注，再刷新核对。'};
        const rating={score:r.score,tags:[...new Set(r.tags)],note:r.note,at:r.at,revision:data.revision+1,updated:new Date().toISOString()};
        const record={version,item,rating};
        // Same-directory atomic replacement. Retain prior choreography revisions by fingerprint.
        const next={...saved.records,[item.fingerprint]:record};
        const tmp=file+'.'+process.pid+'.tmp';
        fs.mkdirSync(folder,{recursive:true});
        fs.writeFileSync(tmp,JSON.stringify({schema:1,records:next},null,2),{flush:true,mode:0o600});
        fs.renameSync(tmp,file);
        saved.records=next;
        return {status:200,rating};
    }
    return {all,save,file,export:()=>({version,exported:new Date().toISOString(),total:items.length,
        records:items.filter(read).map(item=>({item,rating:read(item)}))})};
}
