import fs = require('node:fs');
import path = require('node:path');
import {Worker} from 'node:worker_threads';
import type {WebContents} from 'electron';
type Bundle={revision:string;code:string};
type Application={ui:Bundle;service:Bundle|null};

const world=1709; // Separate JS globals from the factory renderer and its privileged preload.
type Target={role:string;wc:WebContents;current:()=>boolean;revision?:string};
type Settings={root:string;problem:(error:string)=>void;published?:(app:Application)=>void};

// Serialized into an isolated Chromium world. Only the revision lifecycle lives
// here; application code owns its tree, events, styles, services and composition.
async function stage(role:string,revision:string,load:(style:(css:string)=>void)=>any) {
    const host=globalThis as any;
    const controller=new AbortController();
    const cleanup:Function[]=[],effects:Function[]=[],published:Function[]=[];
    const stop=()=>{
        controller.abort();
        while(cleanup.length) {
            try {cleanup.pop()!();} catch(e) {console.error(e);}
        }
    };
    const state=structuredClone(host.__activeApplication?.state??{});
    const ctx={
        role,revision,state,signal:controller.signal,
        onDispose(fn:Function){if(typeof fn!=='function')throw Error('Expected disposer');cleanup.push(fn);},
        onActivate(fn:Function){if(typeof fn!=='function')throw Error('Expected activator');effects.push(fn);},
        onPublish(fn:Function){if(typeof fn!=='function')throw Error('Expected callback');published.push(fn);}
    };
    try {
        const application=load(css=>{
            const el=document.createElement('style');
            el.textContent=css;
            ctx.onActivate(()=>document.head.append(el));
            ctx.onDispose(()=>el.remove());
        });
        let deadline:ReturnType<typeof setTimeout>|undefined;
        const result=await Promise.race([
            Promise.resolve(application.mount(ctx)),
            new Promise<never>((_,reject)=>{
                deadline=setTimeout(()=>reject(Error('Application mount timed out')),8000);
            })
        ]).finally(()=>clearTimeout(deadline));
        if(typeof result==='function')ctx.onDispose(result);
        host.__pendingApplication={state,revision,stop,
        publish(){for(const fn of published)try {fn();}catch(e){console.error(e);}},
        start(){
            for(const fn of effects) {
                const done=fn();
                if(typeof done==='function')ctx.onDispose(done);
                else if(done?.then)throw Error('Prepare asynchronously in mount; activate synchronously');
            }
        }};
        return 'ready';
    } catch(error) {stop();return 'Failed to stage: '+String(error);}
}
function transition(op:'start'|'cancel'|'publish'|'remove') {
    const host=globalThis as any, next=host.__pendingApplication;
    try {
        if(op==='start') {next.start();return 'ready';}
        delete host.__pendingApplication;
        if(op==='cancel')next?.stop();
        else {
            const old=host.__activeApplication;
            host.__activeApplication=op==='publish'?next:undefined;
            old?.stop();
            if(op==='publish')next.publish();
        }
        return 'ready';
    } catch(error) {return 'Activation failed: '+String(error);}
}

export function openApplication(opts:Settings) {
    const root=path.resolve(opts.root);
    if(fs.realpathSync.native(root)!==root)throw Error('Invalid local application root');
    const targets=new Set<Target>();
    let closed=false,active:Application|undefined,dirty=0,timer:NodeJS.Timeout|undefined;
    let queue:Promise<void>=Promise.resolve(),worker:Worker|undefined;
    function enqueue(job:()=>Promise<void>){
        const work=queue.then(async()=>{if(!closed)await job();});
        queue=work.catch(e=>{if(!closed)opts.problem(String(e?.message||e));});
        return queue;
    }
    function compile():Promise<Application>{
        // Node workers cannot start from Electron's virtual app.asar path.
        const filename=path.join(__dirname,'compiler.cjs').replace(/([\\/])app\.asar([\\/])/,'$1app.asar.unpacked$2');
        const w=worker??=new Worker(filename,{workerData:{applicationRoot:root}});
        return new Promise((resolve,reject)=>{
            const clear=()=>{w.off('message',message);w.off('error',fail);w.off('exit',exit);};
            const fail=(e:Error)=>{clear();worker=undefined;reject(e);};
            const exit=()=>fail(Error('Application compiler exited'));
            const message=(value:Application&{error?:string})=>{clear();if(value.error)reject(Error(value.error));else resolve(value);};
            w.once('message',message);w.once('error',fail);w.once('exit',exit);
            w.postMessage('build');
        });
    }
    const live=(target:Target)=>!closed && targets.has(target) && !target.wc.isDestroyed() && target.current();
    async function run(target:Target,code:string) {
        if(!live(target))throw Error('Document retired');
        const result=await target.wc.executeJavaScriptInIsolatedWorld(world,[{code}]);
        if(result!=='ready')throw Error(target.role+': '+String(result));
    }
    const step=(target:Target,op:string)=>run(target,'('+transition.toString()+')('+JSON.stringify(op)+')');
    async function install(app:Application,epoch:number) {
        const changes:Array<{target:Target;unit:Bundle|null}>=[];
        try {
            for(const target of targets) {
                const unit=target.role==='service'?app.service:app.ui;
                if(!live(target)||target.revision===unit?.revision)continue;
                changes.push({target,unit});
                if(!unit)continue;
                const args=[target.role,unit.revision].map(s=>JSON.stringify(s)).join(',');
                await run(target,'('+stage.toString()+')('+args+',(__ailisStyle)=>{\n'+unit.code+'\nreturn __application;})');
            }
            if(dirty!==epoch)throw Error('Application changed while preparing');
            for(const {target,unit} of changes)if(unit)await step(target,'start');
            if(dirty!==epoch || changes.some(({target})=>!live(target)))throw Error('Application revision superseded');
        } catch(error) {
            for(const {target,unit} of changes)if(unit && live(target))await step(target,'cancel').catch(()=>{});
            throw error;
        }
        for(const {target,unit} of changes) {
            if(!live(target))continue;
            await step(target,unit?'publish':'remove');
            target.revision=unit?.revision;
        }
        active=app;
        opts.published?.(app);
    }
    function reload() {
        const epoch=++dirty;
        return enqueue(async()=>{
            if(epoch!==dirty)return;
            const app=await compile();
            if(!closed && epoch===dirty)await install(app,epoch);
        });
    }
    const watcher=fs.watch(root,{recursive:true,persistent:false},(_event,file)=>{
        if(closed || file?.split(path.sep).includes('.git'))return;
        dirty++;
        clearTimeout(timer);
        timer=setTimeout(()=>void reload(),220);
    });
    watcher.on('error',e=>opts.problem(e.message));
    return {
        reload,
        attach(role:string,wc:WebContents,current:()=>boolean) {
            const target={role,wc,current};
            targets.add(target);
            const retire=()=>{targets.delete(target);wc.off('destroyed',retire);wc.off('did-start-navigation',navigate);};
            function navigate(event:{isMainFrame:boolean;isSameDocument:boolean}){if(event.isMainFrame && !event.isSameDocument)retire();}
            wc.once('destroyed',retire);wc.on('did-start-navigation',navigate);
            return enqueue(async()=>{if(active && live(target))await install(active,dirty);});
        },
        async close() {
            closed=true;watcher.close();clearTimeout(timer);
            if(worker)await worker.terminate();
            targets.clear();
        }
    };
}
