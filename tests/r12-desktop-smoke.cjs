// Run with Electron against built desktop pages, with an isolated profile and no external network.
const {app,protocol,BrowserWindow,ipcMain,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const payload=process.env.AILIS_R12_SMOKE_APP || root, dist=path.join(payload,'dist');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ailis-r12-'));
app.setPath('userData',scratch);
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
protocol.registerSchemesAsPrivileged([{scheme:'ailis-resource',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
ipcMain.on('ailis:get-preferences-sync',event=>{event.returnValue={characterAssets:{effective:{modelUrl:'ailis-asset://legacy/previous.vrm'}},autoChatMode:'off'};});
ipcMain.handle('ailis:chat-history-load',()=>[]);
ipcMain.handle('ailis:set-pet-dialogue-expanded',()=>true);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const errors=[],assetRequests=[];
app.whenReady().then(async()=>{
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
    protocol.handle('ailis-resource',request=>{
        const u=new URL(request.url), tail=decodeURIComponent([u.hostname,u.pathname].join('/')).replace(/^\/+|\/{2,}/g,'/').replace(/^\/?resources\//i,'');
        const name='Resources/'+tail;
        assetRequests.push(name);
        const file=path.resolve(dist,name);
        if(!file.startsWith(dist+path.sep)||!fs.existsSync(file))return new Response(null,{status:404});
        return new Response(fs.readFileSync(file),{headers:{'Content-Type':file.endsWith('.png')?'image/png':file.endsWith('.json')?'application/json':'application/octet-stream'}});
    });
    const win=new BrowserWindow({show:false,width:520,height:780,webPreferences:{preload:path.join(payload,'electron/preload.cjs'),backgroundThrottling:false}});
    win.webContents.on('console-message',(_event,...args)=>{let msg=args[0]?.message??args[1];if(msg&&/error|failed|Uncaught/i.test(msg))errors.push(String(msg).slice(0,500));});
    await win.loadFile(path.join(dist,'pet.html'));
    const js=expr=>win.webContents.executeJavaScript(expr);
    for(let n=0;n<150&&!await js('window.avatar?.isModelLoaded && window.avatar.debug.frames>2');n++)await pause(150);
    assert.ok(await js('window.avatar?.isModelLoaded'),JSON.stringify({errors,assets:assetRequests.slice(-6)}));
    assert.equal(await js('window.avatar.kind'),'live2d');
    const result=await js(`(async()=>{
        const a=window.avatar, frames=a.debug.frames;const c=window.chatSystem;
        c.executeAvatarCue({surface:{emotion:'happy',gestureIntent:'greeting',intensity:.8}}, {dataset:{}});
        await a.facePending;
        const limit=performance.now()+6000;
        while(a.debug.frames-frames<2 && performance.now()<limit)await new Promise(r=>setTimeout(r,50));
        return {motion:a.performanceRig.name,expression:a.debug.expression,frames:a.debug.frames-frames,kind:a.kind};
    })()`);
    assert.equal(result.motion,'Welcome');assert.equal(result.expression,'happy');assert.ok(result.frames>0,JSON.stringify({result,errors}));
    assert.ok(!assetRequests.some(name=>/\.vrma?(?:\.gz)?$/i.test(name)));
    console.log('R12_DESKTOP_PASS '+JSON.stringify({...result,offline:true,legacyPreferenceIgnored:true,files:new Set(assetRequests).size}));
    // Exercise the chat page too, with the same built files and a freshly opened window.
    // The renderer exposes readiness only after Cubism loads the real model.
    win.setSize(1200,780);
    await win.loadFile(path.join(dist,'chat.html'));
    for(let n=0;n<100&&!await js("document.querySelector('#companion-scene')?.dataset.ready==='true'");n++)await pause(150);
    assert.equal(await js("document.querySelector('#companion-scene')?.dataset.ready"),'true',JSON.stringify(errors));
    assert.equal(await js("document.querySelectorAll('#companion-avatar canvas').length"),1);
    console.log('R12_CHAT_PASS');
    win.destroy();app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
setTimeout(()=>{console.error('R12 desktop smoke timeout',errors);app.exit(1);},45000).unref();
