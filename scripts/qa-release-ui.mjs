import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {CdpClient,findFreePort,fetchJson} from './validate-clean-agent-turn.mjs';

const [kind,exe]=process.argv.slice(2);
assert.ok(['setup','portable','deb','appimage','tar'].includes(kind));
assert.ok(path.isAbsolute(exe) && (await fs.stat(exe)).isFile());
const windows=process.platform==='win32';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ailis-qa-'));
const out=path.resolve('proof',kind);
const env={};
for(const key of ['SystemRoot','WINDIR','COMSPEC','SystemDrive','ProgramFiles','ProgramFiles(x86)',
    'CommonProgramFiles','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','ProgramData','PATHEXT','OS',
    'USERNAME','USERDOMAIN','PUBLIC','DISPLAY','XAUTHORITY','DBUS_SESSION_BUS_ADDRESS','USER','LANG','XDG_RUNTIME_DIR'])
    if(process.env[key]) env[key]=process.env[key];
const tmp=path.join(dir,'Temp');
Object.assign(env,{HOME:dir,USERPROFILE:dir,TMP:tmp,TEMP:tmp,TMPDIR:tmp,
    APPDATA:path.join(dir,'AppData','Roaming'),LOCALAPPDATA:path.join(dir,'AppData','Local'),
    XDG_CONFIG_HOME:path.join(dir,'.config'),XDG_CACHE_HOME:path.join(dir,'.cache'),
    PATH:windows?[env.SystemRoot+'\\System32',env.SystemRoot,env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0'].join(';'):'/usr/bin:/bin'});
for(const folder of [out,tmp,env.APPDATA,env.LOCALAPPDATA,env.XDG_CONFIG_HOME,env.XDG_CACHE_HOME,path.join(dir,'Documents'),path.join(dir,'Desktop')])
    await fs.mkdir(folder,{recursive:true});
const port=await findFreePort();
const start=Date.now();
const profile=path.join(dir,'全新用户 profile');
const report={kind,platform:process.platform,start:new Date(start),ok:false};
// Xvfb only provides a display. A desktop window manager handles maximize / restore.
const wm=!windows && spawn('/usr/bin/openbox',['--sm-disable'],{env,stdio:'ignore'});
if(wm) await sleep(800);
// CI-only control: the hosted VM has no usable GPU. Never ship these flags.
const driver=!windows && process.env.QA_SOFTWARE_GL==='1'?['--use-gl=angle','--use-angle=swiftshader']:[];
report.driverArgs=driver;
const child=spawn(exe,[...driver,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,
    '--user-data-dir='+profile,'--mute-audio'],{cwd:dir,env,windowsHide:true,detached:!windows,stdio:['ignore','ignore','pipe']});
let diagnostics='';
child.stderr.on('data',d=>{diagnostics=(diagnostics+d).slice(-7000);});
child.on('error',e=>{diagnostics+=e.message;});
const clients=[];
async function until(label,fn,limit=60000) {
    const end=Date.now()+limit;
    while(Date.now()<end){
        const value=await fn();
        if(value) return value;
        if(child.exitCode!==null || child.signalCode) throw Error(label+': process exited '+(child.exitCode??child.signalCode));
        await sleep(300);
    }
    throw Error('Timeout: '+label);
}
async function connect(page,timeout) {
    const target=await until(page,async()=>{
        const pages=await fetchJson('http://127.0.0.1:'+port+'/json/list').catch(()=>[]);
        return pages.find(p=>p.type==='page' && p.url.startsWith('file:') && new URL(p.url).pathname.endsWith('/'+page+'.html'));
    },timeout);
    const c=new CdpClient(target.webSocketDebuggerUrl);
    clients.push(c);
    await c.connect();
    return c;
}
async function capture(c,name) {
    const {data}=await c.send('Page.captureScreenshot',{format:'png'},20000);
    await fs.writeFile(path.join(out,name+'.png'),Buffer.from(data,'base64'));
    // A running process and a loaded model do not guarantee a painted window.
    const count=await c.evaluate(`(async()=>{
        const img=new Image(); img.src='data:image/png;base64,${data}'; await img.decode();
        const canvas=document.createElement('canvas'); canvas.width=img.width; canvas.height=img.height;
        const ctx=canvas.getContext('2d'); ctx.drawImage(img,0,0);
        const p=ctx.getImageData(0,0,img.width,img.height).data, colors=new Set();
        for(let i=0;i<p.length;i+=4) if(p[i+3]>60) colors.add((p[i]<<16)|(p[i+1]<<8)|p[i+2]);
        return colors.size;
    })()`);
    assert.ok(count>80,'Blank '+name+' window: '+count+' colors');
    report[name+'Colors']=count;
}
try {
    const pet=await connect('pet',kind==='portable'?300000:90000);
    report.graphics=await pet.evaluate(`(()=>{
        const el=document.createElement('canvas'), gl=el.getContext('webgl2') || el.getContext('webgl');
        if(!gl) return {webgl:false};
        const ext=gl.getExtension('WEBGL_debug_renderer_info');
        const renderer=gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL || gl.RENDERER);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return {webgl:true,renderer};
    })()`);
    console.log(kind,'graphics',JSON.stringify(report.graphics));
    const dynamic=report.graphics.webgl;
    if(windows || driver.length) assert.ok(dynamic,'Expected a WebGL device on this runner');
    const stillReady=`window.avatar?.kind==='static' && avatar.still?.complete &&
        avatar.still.naturalHeight>500 && avatar.getAvatarHitTestBounds()?.width>20`;
    const ready=await until('R12 startup',()=>pet.evaluate(dynamic?`window.avatar?.isModelLoaded && avatar.debug.frames>3 && ({
        name:avatar.definition.AilisPerformance,kind:avatar.kind,frame:avatar.debug.frames,
        contextLost:avatar.app.renderer.gl.isContextLost()
    })`:`${stillReady} && ({name:avatar.still.alt,kind:avatar.kind,src:avatar.still.src.split('/').at(-1)})`));
    report.readyMs=Date.now()-start;
    report.avatar=ready;
    assert.equal(ready.kind,dynamic?'live2d':'static');
    assert.equal(ready.name,dynamic?'silver-maid-05':'AILIS R12');
    if (dynamic) assert.equal(ready.contextLost,false);
    else assert.match(ready.src,/^r12-idle-.*\.png$/);
    await capture(pet,'pet');
    if (dynamic) await until('animation advances',()=>pet.evaluate('avatar.debug.frames>'+ (ready.frame+3)),15000);
    console.log(kind,ready.kind,'ready',report.readyMs,'ms');
    await pet.evaluate('window.ailisDesktop.showChatWindow()');
    const chat=await connect('chat');
    await until('chat input',()=>chat.evaluate("!!document.querySelector('#message-input')?.clientWidth"));
    report.defaultWidth=await chat.evaluate('innerWidth');
    const answerSelector='#message-list .message-ai[data-message-role=assistant]:not(.task-progress)';
    const nonce='r12'+randomBytes(5).toString('hex');
    const answered=`[...document.querySelectorAll('${answerSelector}')].some(e=>e.innerText.includes('${nonce}') && !e.querySelector('.task-receipt'))`;
    await chat.evaluate("document.querySelector('#message-input').focus()");
    await chat.send('Input.insertText',{text:'Please reply with this exact code only: '+nonce});
    await until('send enabled',()=>chat.evaluate("!document.querySelector('#send-btn').disabled"));
    const sent=Date.now();
    await chat.evaluate("document.querySelector('#send-btn').click()");
    await until('assistant reply in chat',()=>chat.evaluate(answered),150000);
    report.replyMs=Date.now()-sent;
    report.nonceMatched=true;
    await capture(chat,'compact');
    // #companion-scene is intentionally hidden below 800 CSS pixels.
    if(report.defaultWidth<800) await chat.evaluate("document.querySelector('#maximize-btn').click()");
    report.wideWidth=await until('maximize',()=>chat.evaluate('innerWidth>=800 && innerWidth'),15000);
    const scene=dynamic?'canvas':'img';
    await until('chat character',()=>chat.evaluate(`document.querySelector('#companion-scene')?.dataset.ready==='true' &&
        document.querySelector('#companion-avatar')?.dataset.renderer==='${ready.kind}' &&
        document.querySelector('#companion-avatar ${scene}')?.clientWidth>0`));
    report.chatReady=true;
    await sleep(800);
    await capture(chat,'chat');
    if(report.defaultWidth<800) {
        await chat.evaluate("document.querySelector('#maximize-btn').click()");
        await until('restore',()=>chat.evaluate('innerWidth<800'),15000);
    }
    await chat.evaluate("document.querySelector('#close-btn').click()");
    await until('hide',()=>chat.evaluate('document.hidden'),15000);
    await sleep(1200);
    await pet.evaluate('window.ailisDesktop.showChatWindow()');
    const reopened=await connect('chat');
    await until('reopen keeps chat',()=>reopened.evaluate('!document.hidden && '+answered));
    assert.ok(await pet.evaluate(dynamic?'avatar.isModelLoaded && !avatar.app.renderer.gl.isContextLost()':stillReady));
    report.reopened=true;
    report.ok=true;
    console.log(JSON.stringify(report));
} catch(e) {
    report.failure=e.message;
    for(const [i,c] of clients.entries()){
        try {
            const {data}=await c.send('Page.captureScreenshot',{format:'png'},6000);
            await fs.writeFile(path.join(out,'failure-'+i+'.png'),Buffer.from(data,'base64'));
        }catch{}
    }
    console.error(diagnostics.split('\n').filter(l=>/error|fatal|sandbox|failed|not found|fuse|denied/i.test(l) && !/auth|token|secret|key/i.test(l)).slice(-10).map(l=>l.slice(0,240)).join('\n'));
    throw e;
} finally {
    for(const c of clients) c.close();
    if(child.pid && child.exitCode===null){
        if(windows) spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
        else try {process.kill(-child.pid,'SIGTERM');} catch{}
    }
    if(wm?.pid) wm.kill();
    await fs.writeFile(path.join(out,'result.json'),JSON.stringify(report,null,2));
}
