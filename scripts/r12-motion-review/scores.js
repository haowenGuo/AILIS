// One writer per item. Every save carries its own stable ID, never the
// currently selected row after a network round trip.
export function editor(initial,notify,put=body=>fetch('/api/rating',{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true
}).then(r=>r.json())){
    const saved=new Map(Object.entries(initial)),drafts=new Map(),active=new Map(),errors=new Map();
    const get=id=>drafts.get(id)??saved.get(id)??{score:null,at:null,tags:[],note:''};
    function write(item){
        const {id,fingerprint}=item;
        if(active.has(id))return active.get(id);
        errors.delete(id);
        const task=Promise.resolve().then(async()=>{
            while(drafts.has(id)){
                const draft=drafts.get(id);
                const result=await put({id,fingerprint,revision:saved.get(id)?.revision??0,rating:draft});
                if(!result.rating)throw Error(result.error||'保存失败');
                saved.set(id,result.rating);
                if(drafts.get(id)===draft)drafts.delete(id);
            }
        }).catch(e=>errors.set(id,e.message)).finally(()=>{
            active.delete(id);notify();
        });
        active.set(id,task);
        notify();
        return task;
    }
    return {
        get,errors,dirty:()=>drafts.size,
        change(item,patch){
            drafts.set(item.id,{...get(item.id),...patch});
            return write(item);
        },
        retry:write,
        async flush(){
            await Promise.all([...active.values()]);
            return !drafts.size;
        }
    };
}
