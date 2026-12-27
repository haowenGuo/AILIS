'use strict';
// Local renderer integration only: a synthetic window, fake model and no user microphone.
const {app,BrowserWindow,desktopCapturer,ipcMain,session}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {setTimeout:pause}=require('node:timers/promises');
const repo=path.resolve(__dirname,'..');
const root=path.resolve(process.env.AILIS_LIVE_TEST_APP || repo);
const dist=path.join(root, process.env.AILIS_LIVE_TEST_DIST || 'dist');
const scratch=fs.mkdtempSync(path.join(app.getPath('temp'),'ailis-chip-test-'));
app.setPath('userData',scratch);
app.setPath('sessionData',scratch);
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const prefs={autoChatMode:'off',speechMode:'server',computerControlEnabled:false,llmProvider:'ailis-cloud',llmModel:'deepseek-flash'};
ipcMain.on('ailis:get-preferences-sync',e=>{e.returnValue=prefs;});
let allowAstra=false, selections=0;
ipcMain.handle('ailis:chatgpt-plan',(_event, action)=>{
    if (action==='select') {
        selections++;
        return allowAstra ? {ok:true,model:{id:'gpt-6.3-astra'}} : {cancelled:true};
    }
    return {ok:true,connected:false};
});
ipcMain.handle('ailis:save-preferences',(_event, patch)=>Object.assign(prefs,patch));
ipcMain.handle('ailis:chat-history-load',()=>[]);
ipcMain.handle('ailis:get-preferences',()=>prefs);
const js=(w,s)=>w.webContents.executeJavaScript(s,true);
const until=async (what,fn)=>{
    const end=Date.now()+13000;
    while(!await fn()) {
        if(Date.now()>end)throw Error('timeout '+what);
        await pause(65);
    }
};
async function shot(w,file,rect) {
    await pause(250);
    const pic=await w.webContents.capturePage(rect);
    const dir=path.join(repo,'release','evidence','live-chip-shots');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,file+'.png'),pic.toPNG());
}
app.whenReady().then(async()=>{
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
    const source=new BrowserWindow({show:false,width:720,height:450,webPreferences:{backgroundThrottling:false}});
    await source.loadURL('data:text/html,'+encodeURIComponent('<body style="background:#eee"><h1>Offline AILIS</h1></body>'));
    let listed=0,calls=0;
    desktopCapturer.getSources=async()=>{
        listed++;
        // WebFrameMain is a supported video source for display media.
        const frame=source.webContents.mainFrame;
        Object.defineProperty(frame,'name',{value:'Offline AILIS', configurable:true});
        return [frame];
    };
    const director=require(path.join(root,'electron/live/director.cjs'));
    director.createConnection=()=>({warm(){}, close(){}});
    director.infer=async({frame})=>{
        assert(frame.startsWith('data:image/jpeg;base64,'));
        calls++;
        await pause(240);
        return {plan:{say:'测试窗口',point:[500,500]}};
    };
    const chat=new BrowserWindow({width:420,height:620,frame:false,show:false,webPreferences:{
        sandbox:true,contextIsolation:true,backgroundThrottling:false,preload:path.join(root,'electron/preload.cjs')
    }});
    const activity=[];
    let chip;
    const host=require(path.join(root,'electron/live/host.cjs')).installLiveChip({
        loadWindowContent(w,file){
            chip=w;
            w.webContents.on('console-message',e=>{ if (['warning','error'].includes(e.level))console.log('chip',e.message.slice(0,130)); });
            return w.loadFile(path.join(dist,file));
        },
        getChat:()=>chat, onActivity:x=>activity.push(x.phase)
    });
    await chat.loadFile(path.join(dist,'chat.html'));
    const toggle=()=>js(chat,'document.querySelector("#ailis-live-btn").click()');
    const pressed=()=>js(chat,'document.querySelector("#ailis-live-btn").getAttribute("aria-pressed")');
    await until('button',()=>js(chat,'document.querySelector("#ailis-live-btn")?.offsetWidth>0'));
    assert(await js(chat,'document.querySelector("#chat-model-btn").offsetWidth > 0 && document.querySelector("#chat-model-name").textContent === "DeepSeek"'));
    const permission=()=>js(chat,'document.getElementById("chat-computer-control").click()');
    await permission();
    await until('permission on',async()=>prefs.computerControlEnabled && await js(chat,'!document.getElementById("chat-computer-control").disabled'));
    await permission();
    await until('permission off',async()=>!prefs.computerControlEnabled && await js(chat,'!document.getElementById("chat-computer-control").disabled'));
    const layout=await js(chat,'["voice-btn","ailis-live-btn","send-btn"].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.left,r.right,r.top]})');
    console.log('layout',layout);
    assert(layout[1][0]>=layout[0][1] && layout[1][1]<=layout[2][0] && layout[2][1]<=420);
    await shot(chat,'composer',{x:0,y:480,width:420,height:140});
    const choose=async id=>{
        await js(chat,'document.getElementById("chat-model-btn").click()');
        assert(await js(chat,'!document.getElementById("chat-model-menu").hidden'));
        await js(chat,`document.querySelector('[data-model="${id}"]').click()`);
    };
    const selected=name=>js(chat,`!document.getElementById("chat-model-btn").disabled && document.getElementById("chat-model-name").textContent === "${name}"`);
    await choose('gpt-6.3-astra');
    await until('cancel preserves current model',()=>selections===1 && selected('DeepSeek'));
    assert.equal(prefs.llmModel,'deepseek-flash');
    allowAstra=true;
    await choose('gpt-6.3-astra');
    await until('authorized model selected',()=>selected('Astra'));
    assert.equal(prefs.llmModel,'gpt-6.3-astra');
    await choose('deepseek-flash');
    await until('back to DeepSeek',()=>selected('DeepSeek'));
    await toggle();
    await until('pressed',async()=>await pressed()==='true');
    assert.equal(listed,0);
    const compact = () => chip.getSize().every((d,i)=>Math.abs(d-[216,93][i])<=2); // DPI rounding
    assert(compact());
    await shot(chip,'idle');
    const act=s=>js(chip,s);
    await act('document.getElementById("expand").click()');
    await until('fixture listed',()=>act('document.querySelector("#sources").options.length===2'));
    await act('document.querySelector("#sources").selectedIndex=1;document.querySelector("#goal").value="帮我看下一步";document.querySelector("#goal").dispatchEvent(new Event("input"));');
    assert.equal(calls,0);
    await shot(chip,'menu');
    assert(await act('document.body.scrollHeight<=innerHeight'));
    chip.focus();
    await act(`(function(){
        const get=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getDisplayMedia=async opts=>{
            try {const s=await get(opts); console.warn('test capture ready');return s;}
            catch(e){console.warn(e.name+': '+e.message);throw e;}
        };
        document.querySelector("#begin").click();
    })()`);
    await until('result',()=>activity.includes('result') || act('document.querySelector("#state").textContent.includes("失败")'));
    console.log('after grant',await act('document.querySelector("#state").textContent'),activity);
    assert(activity.includes('result'));
    assert(compact());
    await shot(chip,'watch');
    await act('document.querySelector("#expand").click()');
    await shot(chip,'view');
    assert(await act('document.body.scrollHeight<=innerHeight'));
    assert.equal(calls,1);
    await act('document.querySelector("#stop").click()');
    await until('off',async()=>chip.isDestroyed() && await pressed()==='false');
    await toggle();
    await until('reopen',async()=>await pressed()==='true' && await js(chat,'!document.getElementById("ailis-live-btn").disabled'));
    assert.equal(listed,1);
    await toggle();
    await until('toggle off',async()=>chip.isDestroyed() && await pressed()==='false');
    host.dispose();
    console.log('LIVE_CHIP_PASS');
    app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
