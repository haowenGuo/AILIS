// Real R12 on the bundled desktop pet; synthetic state changes, no audio or network.
const {app, BrowserWindow, protocol, session, ipcMain} = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const dist = path.join(root, 'dist');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'ailis-frame-replay-'));
app.setPath('userData', tmp);
// Exercise the host's actual reader, without starting another desktop singleton.
const source=fs.readFileSync(path.join(root,'electron/main.cjs'),'utf8');
const fileResponse=new Function('fs','fsp','require','guessSpeechModelMimeType',
    source.slice(source.indexOf('async function createFileResponse('),source.indexOf('function isPathInsideRoot('))+
    '\nreturn createFileResponse;')(fs,fs.promises,require,file=>file.endsWith('.png')?'image/png':
        file.endsWith('.json')?'application/json':'application/octet-stream');
protocol.registerSchemesAsPrivileged([{scheme:'ailis-resource',privileges:{
    standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true
}}]);
ipcMain.on('ailis:get-preferences-sync', event => {
    event.returnValue = {autoChatMode:'off',speechMode:'off',recognitionMode:'manual'};
});
ipcMain.handle('ailis:chat-history-load',()=>[]);
ipcMain.handle('ailis:set-pet-dialogue-expanded',()=>true);
const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function measureFile() {
    const file=path.join(dist,'Resources/AilisR12/model/Ailis.moc3');
    const digest=()=>require('node:crypto').createHash('sha256');
    const t=performance.now();
    const response=await fileResponse(file);
    const reader=response.body.getReader();
    const first=await reader.read(), firstMs=performance.now()-t;
    const sha=digest().update(first.value);
    let bytes=first.value.length;
    for (;;) {
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.length; sha.update(value);
    }
    const totalMs=performance.now()-t;
    assert.equal(Number(response.headers.get('content-length')),bytes);
    assert.equal(sha.digest('hex'),require('../runtime/r12-inventory.json').files['model/Ailis.moc3']);
    return {firstMs:+firstMs.toFixed(2),totalMs:+totalMs.toFixed(2),firstBytes:first.value.length,bytes};
}
// Test-only instrumentation, installed after model load on the isolated pet.
function installCoreProbe() {
    const { model, core, app } = avatar;
    const probe = window.coreProbe = {};
    const seen=new Set(), values=core._model.parameters.values, parts=core._model.parts.opacities;
    const a=values.slice(), b=parts.slice();
    const read=core.getDrawableVertices;
    probe.repeatedPose={calls:0,ms:0};
    probe.repeatedMesh={calls:0,ms:0};
    probe.mesh={calls:0,ms:0};
    core.getDrawableVertices=function(id) {
        const t=performance.now(), result=read.call(this,id);
        const row=seen.has(id)?probe.repeatedMesh:probe.mesh;
        row.calls++;row.ms+=performance.now()-t;
        seen.add(id);
        return result;
    };
    for (const [obj, key, label] of [
        [model,'update','tickerUpdate'],[model.internalModel,'update','internal'],
        [core,'update','sdk'],[core._model,'update','native'],[avatar,'writeFrame','rig'],
        [model.internalModel.renderer,'drawModel','draw']
    ]) {
        const original=obj[key];
        if (typeof original !== 'function') throw Error('missing '+label);
        const row=probe[label]={calls:0,ms:0};
        obj[key]=function(...args) {
            if (label==='native') {
                if (values.every((v,i)=>a[i]===v) && parts.every((v,i)=>b[i]===v)) probe.repeatedPose.calls++;
                a.set(values);b.set(parts);
                seen.clear();
            }
            row.calls++;
            const t=performance.now();
            try { return original.apply(this,args); }
            finally { row.ms+=performance.now()-t; }
        };
    }
    probe.frames={calls:0,ms:0};
    app.ticker.add(()=>probe.frames.calls++);
}
function installCounters() {
    const gl = avatar.app.renderer.gl;
    const kinds = new WeakMap(), seen = new WeakSet();
    for (let i=0; i<avatar.core.getDrawableCount(); i++) {
        kinds.set(avatar.core.getDrawableVertexUvs(i), 'uv');
        kinds.set(avatar.core.getDrawableVertexIndices(i), 'indices');
        kinds.set(avatar.core.getDrawableVertices(i), 'xy');
    }
    const stats = window.perfCounters = {calls:{}, uploads:{}, frames:0, draw:[], update:[]};
    for (const name of ['bufferData','bufferSubData','getParameter','readPixels','getError','drawElements',
        'useProgram','bindTexture','uniform1i','uniform3f','uniform4f','uniformMatrix4fv','vertexAttribPointer','bindBuffer','bindVertexArray']) {
        const original=gl[name];
        gl[name]=function(...args) {
            stats.calls[name]=(stats.calls[name]||0)+1;
            if (name==='bufferData' || name==='bufferSubData') {
                const src=args[name==='bufferData'?1:2];
                if (ArrayBuffer.isView(src)) {
                    const key=kinds.get(src) || 'other';
                    const data=stats.uploads[key]??={bytes:0,n:0,reused:0};
                    data.bytes+=src.byteLength; data.n++;
                    if (seen.has(src)) data.reused++;
                    seen.add(src);
                }
            }
            return original.apply(this,args);
        };
    }
    for (const [obj,key,list] of [[avatar.model.internalModel.renderer,'drawModel',stats.draw],
        [avatar,'writeFrame',stats.update]]) {
        const original=obj[key];
        obj[key]=function(...args) {
            const t=performance.now();
            const result=original.apply(this,args);
            list.push(performance.now()-t);
            return result;
        };
    }
    avatar.app.ticker.add(()=>stats.frames++);
}
app.whenReady().then(async()=>{
    if(process.argv.includes('--file')) {
        await measureFile();
        const rows=[];
        for(let i=0;i<7;i++) rows.push(await measureFile());
        const median=key=>rows.map(r=>r[key]).sort((a,b)=>a-b)[3];
        console.log('RESOURCE',JSON.stringify({...rows[0],firstMs:median('firstMs'),totalMs:median('totalMs')}));
        app.exit(0);return;
    }
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
    protocol.handle('ailis-resource',req=>{
        const u=new URL(req.url);
        const tail=decodeURIComponent(u.hostname+'/'+u.pathname).replace(/^\/+|\/{2,}/g,'/').replace(/^\/?resources\//i,'');
        const folder=path.resolve(dist,'Resources');
        const file=path.resolve(folder,tail);
        if (!file.startsWith(folder+path.sep) || !fs.existsSync(file)) return new Response(null,{status:404});
        return fileResponse(file);
    });
    const win=new BrowserWindow({show:false,width:360,height:540,webPreferences:{
        offscreen:true,preload:path.join(root,'electron/preload.cjs'),backgroundThrottling:false
    }});
    win.webContents.on('paint',()=>{});
    await win.loadFile(path.resolve(process.env.AILIS_R12_SMOKE_DIST || dist,'pet.html'));
    const js=expr=>win.webContents.executeJavaScript(expr);
    for(let i=0;i<120 && !await js('window.avatar?.isModelLoaded');i++) await pause(100);
    assert.ok(await js('window.avatar?.isModelLoaded'),'R12 not loaded');
    await js("window.samples=0;avatar.app.ticker.add(()=>window.samples++);avatar.app.ticker.start()");
    await pause(2900);
    if (process.argv.includes('--parity')) {
        const frames = await js(`(()=>{
            const { app, model } = avatar;
            const r = model.internalModel.renderer, gl = app.renderer.gl;
            const key = Object.getOwnPropertySymbols(r).find(k => k.description === 'R12 active stage VAO');
            if (!key) throw Error('missing dedicated stage');
            let enabled = true, vao = null;
            Object.defineProperty(r,key,{get(){ return enabled ? vao : null; },set(v){vao=v;}});
            app.ticker.stop();
            const render = flag => {
                enabled = flag;
                app.render();
                const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
                const pixels=new Uint8Array(w*h*4);
                gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
                return pixels;
            };
            return Array.from({length:10},(_,i)=>{
                if (i===5) {
                    avatar.startAudioDrivenSpeech();
                    avatar.setLipSyncValue(.45);
                }
                app.ticker.update(app.ticker.lastTime+34);
                const a=render(false),b=render(true);
                let changed=0,peak=0,visible=0;
                for(let j=0;j<a.length;j++) {
                    if(j%4===3 && a[j]) visible++;
                    if(a[j]!==b[j]) { changed++; peak=Math.max(peak,Math.abs(a[j]-b[j])); }
                }
                return {visible,changed,peak,error:gl.getError()};
            });
        })()`);
        console.log('PARITY',JSON.stringify(frames));
        for(const f of frames) assert.ok(f.visible>1000 && f.peak<=1 && f.error===0);
        win.destroy();app.exit(0);return;
    }
    if (process.argv.includes('--core')) {
        await js('('+installCoreProbe.toString()+')()');
        for (const state of ['idle','speech']) {
            if(state==='speech') await js('avatar.startAudioDrivenSpeech();avatar.setLipSyncValue(.45)');
            await js('for(const r of Object.values(coreProbe)) r.calls=r.ms=0');
            await pause(4000);
            const data=await js('coreProbe');
            const n=data.frames.calls;
            console.log(state,JSON.stringify(Object.fromEntries(Object.entries(data).map(([k,v])=>
                [k,[v.calls,Math.round(v.ms*1000/n)]]))));
            assert.ok(n>0);
            for(const key of ['rig','internal','native','draw','sdk','tickerUpdate']) assert.equal(data[key].calls,n,key);
        }
        win.destroy();app.exit(0);return;
    }
    await js(`(()=>{
        const renderer = avatar.model.internalModel.renderer, draw = renderer.drawModel;
        window.drawMs = 0;
        renderer.drawModel = function() {
            const t=performance.now();
            draw.call(this);
            window.drawMs += performance.now()-t;
        };
    })()`);
    if (process.argv.includes('--profile')) {
        const dbg=win.webContents.debugger;
        dbg.attach('1.3');
        await dbg.sendCommand('Profiler.enable');
        await dbg.sendCommand('Profiler.setSamplingInterval',{interval:250});
        await dbg.sendCommand('Profiler.start');
        await pause(4800);
        const {profile}=await dbg.sendCommand('Profiler.stop');
        dbg.detach();
        console.log('CPU',profile.nodes.sort((a,b)=>b.hitCount-a.hitCount).slice(0,23)
            .map(({hitCount:n,callFrame:f})=>[n,f.functionName,f.url.split('/').pop()?.slice(0,18),f.columnNumber]));
        await js('('+installCounters.toString()+')()');
        await pause(2600);
        const {calls,uploads,frames,draw,update}=await js('window.perfCounters');
        const norm=v=>+(v/frames).toFixed(2);
        console.log('GL/frame',JSON.stringify({frames,calls:Object.fromEntries(Object.entries(calls).map(([k,v])=>[k,norm(v)])),
            uploads:Object.fromEntries(Object.entries(uploads).map(([k,v])=>[k,[norm(v.n),norm(v.bytes),norm(v.reused)]])),
            drawMs:norm(draw.reduce((a,b)=>a+b,0)),updateMs:norm(update.reduce((a,b)=>a+b,0))}));
        win.destroy();app.exit(0);return;
    }
    const cpu = ()=>app.getAppMetrics().filter(p=>p.type==='Tab'||p.type==='GPU')
        .reduce((n,p)=>n+p.cpu.cumulativeCPUUsage,0);
    if (process.argv.includes('--ab')) {
        await js(`(()=>{
            const renderer=avatar.model.internalModel.renderer;
            const key=Object.getOwnPropertySymbols(renderer).find(s=>s.description==='R12 active stage VAO');
            if(!key)throw Error('no dedicated stage');
            let current=null;
            Object.defineProperty(renderer,key,{get(){return window.useCache ? current : null},set(value){current=value}});
        })()`);
        for (const state of ['idle','speech']) {
            if(state==='speech')await js('avatar.startAudioDrivenSpeech();avatar.setLipSyncValue(.45)');
            const groups=[[],[]];
            for(const which of [0,1,1,0,1,0,0,1,0,1,1,0]){
                await js('window.useCache='+which+';window.samples=window.drawMs=0');
                const c=cpu();
                await pause(1200);
                const [n,ms]=await js('[window.samples,window.drawMs]');
                groups[which].push([Math.round(ms*1000/n),Math.round((cpu()-c)*1e6/n),n]);
            }
            for(const [k,g] of groups.entries()) {
                const avg=i=>Math.round(g.reduce((s,t)=>s+t[i],0)/g.length);
                console.log(state,k,{drawUs:avg(0),coreUs:avg(1),frames:avg(2),draws:g.map(t=>t[0])});
            }
        }
        win.destroy();app.exit(0);return;
    }
    const measure=async (label,ms)=>{
        const before=cpu(), start=performance.now();
        await js('window.samples=window.drawMs=0');
        await pause(ms);
        const elapsed=performance.now()-start;
        const stats=await js('({frames:window.samples,limit:avatar.app.ticker.maxFPS,owner:avatar.performanceRig.owner,drawMs:+(window.drawMs/window.samples).toFixed(3)})');
        console.log('R12',JSON.stringify({label,...stats,fps:+(1000*stats.frames/elapsed).toFixed(1),
            corePct:+((cpu()-before)*100000/elapsed).toFixed(1)}));
        assert.ok(stats.frames > 0);
        assert.equal(Math.round(stats.limit),30);
    };
    await measure('idle',6000);
    await js('avatar.startAudioDrivenSpeech();avatar.setLipSyncValue(.45)');
    await measure('speech',2600);
    await js('avatar.stopSpeaking()');
    win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
