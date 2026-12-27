// Run with Electron against built desktop pages, with an isolated profile and no external network.
const {app,protocol,BrowserWindow,ipcMain,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const payload=process.env.AILIS_R12_SMOKE_APP || root, dist=path.resolve(process.env.AILIS_R12_SMOKE_DIST || path.join(payload,'dist'));
const review=process.env.AILIS_R12_REVIEW_DIR;
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ailis-r12-'));
app.setPath('userData',scratch);
const staticCheck = process.env.AILIS_R12_NO_WEBGL === '1';
if (!staticCheck) app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const waveCheck=process.env.AILIS_R12_WAVE_HEART==='1';
const contactCheck=process.env.AILIS_R12_FOOT_CONTACT==='1';
const speechCheck=process.env.AILIS_R12_SPEECH_SYNC==='1';
const shuffleCheck=process.env.AILIS_R12_TAP_SHUFFLE==='1';
const maidCheck=process.env.AILIS_R12_MAID_CHECK==='1'||contactCheck;
if (process.env.AILIS_R12_PET_REACTIONS==='1'||waveCheck||maidCheck||speechCheck||shuffleCheck) {
    for (const option of ['disable-renderer-backgrounding','disable-backgrounding-occluded-windows','disable-background-timer-throttling'])
        app.commandLine.appendSwitch(option);
}
protocol.registerSchemesAsPrivileged([{scheme:'ailis-resource',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
ipcMain.on('ailis:get-preferences-sync',event=>{event.returnValue={characterAssets:{effective:{modelUrl:'ailis-asset://legacy/previous.vrm'}},autoChatMode:'off',speechMode:'server'};});
ipcMain.handle('ailis:chat-history-load',()=>[]);
ipcMain.handle('ailis:set-pet-dialogue-expanded',()=>true);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const errors=[],assetRequests=[];
async function checkPetReactions(win, js) {
    const calls = { chat: 0, menu: 0, drag: 0 };
    ipcMain.handle('ailis:show-chat-window', () => ++calls.chat);
    ipcMain.handle('ailis:show-control-menu', () => ++calls.menu);
    ipcMain.on('ailis:drag-pet-window', () => calls.drag++);
    const send = (type, x, y, button = 'left') => win.webContents.sendInputEvent({ type, x, y, button, clickCount: 1 });
    const click = (x, y, button) => {
        send('mouseMove', x, y);
        send('mouseDown', x, y, button);
        send('mouseUp', x, y, button);
    };
    const active = () => js('avatar.petPerformance.active?.name');
    const boards = [
        ['Roots','hair',.28,'D1'],['IrisR','face',.5,'D2'],['HandR','hand',.5,'D3'],['ShoeL','shoes',.5,'D4'],
        ['Roots','hair',.28,'E1'],['IrisR','face',.5,'E2'],['HandR','hand',.5,'E3'],['ShoeL','shoes',.5,'E4'],
        ['Roots','hair',.28,'F1'],['IrisR','face',.5,'F2'],['HandR','hand',.5,'F3'],['ShoeL','shoes',.5,'F4'],
        ['Roots','hair',.28,'G1'],['IrisR','face',.5,'G2'],['HandR','hand',.5,'G3'],
        ['Roots','hair',.28,'H1'],['IrisR','face',.5,'H2'],['HandR','hand',.5,'H3'],['ShoeL','shoes',.5,'H4'],
        ['IrisR','face',.5,'A2'],['Clip','clip',.5,'A3'],['Bow','ribbon',.5,'A4'],
        ['HandR','hand',.5,'B1'],['Apron','dress',.5,'B2'],['ShoeL','shoes',.5,'B3'],['HandR','hand',.5,'B4'],
        ['IrisR','face',.5,'C2'],['HandR','hand',.5,'C3'],['IrisR','face',.5,'C4']
    ];
    const crown = {D1:['shy','Drape','Fist'], E1:['happy','Point','Drape'],
        F1:['victory','Drape','Drape'], G1:['comforting','Fist','Fist'], H1:['love','Open','Open']};
    async function checkCrown(key) {
        const [face,near,far]=crown[key];
        const side=await js('avatar.petPerformance.active.side');
        assert.ok(['L','R'].includes(side));
        assert.equal(await js('avatar.debug.expression'),face);
        for(const hand of [near+side,far+(side==='L'?'R':'L')]){
            assert.equal(await js('avatar.performanceRig.pose.ParamTouch'+hand),1,key+' missing '+hand);
        }
    }
    const extensions = {D1:'HideR',D2:'DrapeL',D3:'OpenR',D4:'Skip',
        E1:'HideR',E2:'DrapeL',E3:'PointR',E4:'DrapeL',
        F1:'DrapeR',F2:'PointL',F3:'OfferR',F4:'PointL',
        G1:'FistR',G2:'DrapeL',G3:'OpenR',
        H1:'OpenR',H2:'PointL',H3:'OpenR',H4:'FistR',
        A1:'DrapeL',A2:'Puff',A3:'Sweep',A4:'Knot',B1:'OpenL',B2:'Hem',
        B3:'Lift',B4:'HeartR',C1:'FistL',C2:'DrapeR',C3:'PinkyL',C4:'Puff'};
    const zones = [['Roots','hair',.28,'D1'],['Clip','clip'],['IrisR','face',.5,'boop'],['Bow','ribbon'],
        ['HandR','hand',.5,'snatch'],['Apron','dress',.5,'hemCheck'],['ShoeL','shoes',.5,'windUp']];
    const repeat = [
        ...['E1','F1','G1','H1','D1','E1'].map(k=>['Roots','hair',.28,k]),

        ...['winkCode','noNo','faceFrame','sideEye','caught','cheek'].map(k=>['IrisR','face',.5,k]),
        ...['airCircle','palmBeat','afterYou','baton','thankYou','catchPalm'].map(k=>['HandR','hand',.5,k]),
        ...['frillShake','spotlight','encoreBow','taDa','curtsy','flourish'].map(k=>['Apron','dress',.5,k]),
        ['ShoeR','shoes',.5,'tickle'],['ShoeR','shoes',.5,'peek'],['Roots','hair',.28,'F1'],['Face','face',.74,'pout'],['ForeL','hand',.5,'ripple'],
        ['Roots','hair',.28,'G1'],['IrisR','face',.5,'squint'],['HandR','hand',.5,'offer'],
        ['Roots','hair',.28,'H1'],['Face','face',.74,'giggle'],['ForeL','hand',.5,'clasp'],
        ['HandR','hand',.5,'wave'],['ForeL','hand',.5,'highFive']];
    const samples = { D1:1.32,D2:1.25,D3:1.09,D4:.91, E1:1.54,E2:1.51,E3:1.13,E4:1.22,
        F1:1.32,F2:1.34,F3:1.27,F4:1.19,G1:1.14,G2:1.4,G3:1.84,
        H1:1.42,H2:1.57,H3:1.37,H4:1.39,
        A1:1.49, A2:1.52, A3:1.44, A4:1.35, B1:1.23, B2:1.55, B3:1.12, B4:1.55, C1:1.47, C2:1.65, C3:1.30, C4:1.32,
        highFive:.69, toe:.69, squint:.55, giggle:1.36, paws:1, tickle:.51,
        fluff:1.2, cheek:1.2, faceFrame:1.4, catchPalm:1.36, balance:.77, ripple:.88 };
    // Cubism restores the baseline after each update. Observe values in the
    // actual write pass, not the restored buffer between animation frames.
    await js(`(()=>{
        const a=avatar, write=a.writeFrame;
        const channels=['StageNearL','StageNearR','StageOfferL','StageOfferR','KneeL','KneeR','AnkleL','AnkleR'];
        channels.push(...[...a.parameters.keys()].filter(id=>id.startsWith("ParamTouch")).map(id=>id.slice(5)));
        const read=k=>a.core._model.parameters.values[a.parameters.get('Param'+k)];
        window.tapProbe={ contacts:[], released:false, dispose:()=>{a.writeFrame=write} };
        a.writeFrame=function(now){
            write.call(this,now);
            const {contact,clock}=this.performanceRig;
            if(contact?.name==='face' && !this.petPerformance.active)
                tapProbe.contacts.push([contact.side,clock-contact.start,read('EyeROpen'),read('EyeLOpen')]);
            tapProbe.released=channels.every(k=>read(k)===0);
        };
    })()`);
    // Background rendering can stall without advancing Cubism's clamped
    // motion clock. Still require zero residuals, within .68 model seconds.
    const waitForRelease = async () => {
        const start = await js('avatar.performanceRig.clock'), limit = performance.now()+5000;
        while (performance.now() < limit) {
            const [clock,clear] = await js('[avatar.performanceRig.clock,!avatar.performanceRig.cheekExit && tapProbe.released]');
            if(clear)return;
            if(clock-start>.68)break;
            await pause(20);
        }
        assert.fail('previous hand pose did not release');
    };
    for (const [id, expected, yRatio = .5, accent] of [...boards, ['ShoeL','shoes',.5,'footFlick'], ...zones, ...repeat]) {
        // Use the visible rest mesh, not a hidden base palm while the
        // preceding click is still unwinding on a slow offscreen renderer.
        await waitForRelease();
        const [x, y, alpha, exiting] = await js(`(()=>{
            const a=avatar, im=a.model.internalModel, rect=a.app.canvas.getBoundingClientRect();
            const b=im.getDrawableBounds(a.core._model.drawables.ids.indexOf('${id}'), {});
            const s=a.model.scale.x;
            return [Math.round(rect.left+rect.width/2+(b.x+b.width*.5-a.intrinsic.width/2)*s),
                Math.round(rect.top+rect.height/2+(b.y+b.height*${yRatio}-a.intrinsic.height/2)*s),
                a.core._model.drawables.opacities[a.core._model.drawables.ids.indexOf('${id}')],!!a.performanceRig.cheekExit];
        })()`);
        click(x,y);
        // Allow cold renderer input dispatch as well as the double-click delay.
        const deadline = performance.now() + 1800;
        while (performance.now() < deadline && !(await active())) await pause(40);
        assert.equal(await active(), expected, JSON.stringify({id,accent,x,y,alpha,exiting}));
        if (accent) {
            assert.equal(await js('avatar.performanceRig.accent'), accent);
            if (accent === 'boop') {
                const contact = await js('tapProbe.contacts');
                assert.ok(contact.some(([s,t,r,l])=>s==='L' && t>0 && t<.32 && r<.23 && l>.6),
                    JSON.stringify(contact));
                console.log('R12_TOUCH_REFLEX_PASS', JSON.stringify(contact.find(([,t,r,l])=>t<.32 && r<.23 && l>.6)));
            }
            // Wait on a monotonic deadline: a wall-clock resync can end the
            // wait several seconds before the renderer reaches its sample.
            const sampleBy = performance.now() + 5500 + 3000 * (samples[accent] || 0);
            while (samples[accent] && performance.now() < sampleBy &&
                await js('avatar.performanceRig.t < ' + samples[accent])) await pause(20);
            if (samples[accent]) {
                const state=await js('(()=>{const r=avatar.performanceRig;return [r.accent,r.t,r.owner,r.name,avatar.petPerformance.active?.name,avatar.app.ticker.started,document.hidden,avatar.debug.frames]})()');
                assert.ok(state[0]===accent && state[1]>=samples[accent],accent+' missed sample: '+JSON.stringify(state));
            }
            if (extensions[accent]) {
                const value = await js("avatar.performanceRig.pose.ParamTouch" + extensions[accent]);
                assert.ok(value > .5, accent + ' missing native channel: ' + value);
                if (expected === 'hair') await checkCrown(accent);
                if (accent === 'B2') {
                    assert.ok(await js('["PinchL","PinchR"].every(k=>avatar.performanceRig.pose["ParamTouch"+k]===1) && !avatar.performanceRig.pose.ParamTouchStep'));
                }
                if (accent === 'B2' || accent === 'B3' || accent === 'B4') {
                    await js('avatar.startAudioDrivenSpeech()');
                    assert.equal(await js('avatar.performanceRig.name'), 'Speak');
                    await waitForRelease();
                    assert.ok(await js('!avatar.performanceRig.cheekExit && tapProbe.released'), accent + ' did not release');
                    await js('avatar.stopSpeaking()');
                }
            } else if (accent === 'highFive') {
                assert.ok(await js('avatar.performanceRig.pose.ParamElbowL > 85 && avatar.performanceRig.pose.ParamElbowR < 30'));
            } else if (accent === 'squint') {
                assert.ok(await js('avatar.performanceRig.pose.ParamEyeROpen < .1 && avatar.performanceRig.pose.ParamEyeLOpen > .8'));
            } else if (accent === 'tickle') {
                assert.ok(await js('avatar.performanceRig.pose.ParamKneeL > .6 && !avatar.performanceRig.pose.ParamKneeR'));
            } else if (accent === 'cheek') {
                assert.ok(await js('avatar.performanceRig.pose.ParamStageNearL > .95 && avatar.performanceRig.pose.ParamArcUSL < 0'));
            } else if (accent === 'ripple') {
                assert.ok(await js('avatar.performanceRig.pose.ParamStageNearL > .72 && avatar.performanceRig.pose.ParamStageNearR < .3'));
            } else if (['toe', 'giggle', 'paws', 'fluff', 'balance', 'catchPalm', 'faceFrame'].includes(accent)) {
                if (accent === 'faceFrame') {
                    assert.ok(await js('avatar.performanceRig.pose.ParamEyeLOpen < .1 && avatar.performanceRig.pose.ParamArcFCL < -.9 && avatar.performanceRig.pose.ParamArcFCR < -.9'));
                }
                if (accent === 'toe') {
                    assert.ok(await js('avatar.performanceRig.pose.ParamAnkleR < -3 && avatar.performanceRig.pose.ParamKneeR > .5'));
                }
                if (accent === 'giggle') assert.ok(await js('avatar.performanceRig.pose.ParamYawnReach > .9'));
                if (accent === 'paws') assert.ok(await js('avatar.performanceRig.pawsWeight === 1'));
                if (accent === 'fluff') {
                    const snap=await js('(()=>{const r=avatar.performanceRig;return {t:r.t,accent:r.accent,l:r.pose.ParamStageNearL,r:r.pose.ParamStageNearR}})()');
                    console.log('R12_FLUFF_SAMPLE',JSON.stringify(snap));
                    assert.ok(snap.l>.9 && snap.r>.9,JSON.stringify(snap));
                }
                if (accent === 'catchPalm') assert.ok(await js('avatar.performanceRig.pose.ParamStageOfferR > .9'));
                if (accent === 'balance') assert.ok(await js('avatar.performanceRig.pose.ParamKneeL > .8 && avatar.performanceRig.pose.ParamStageOfferL > .6'));
                await js('avatar.startAudioDrivenSpeech()');
                assert.equal(await js('avatar.performanceRig.name'), 'Speak');
                assert.equal(await active(), undefined);
                await pause(660);
                await waitForRelease();
                if (accent === 'faceFrame') assert.ok(await js('!avatar.performanceRig.cheekExit && Math.abs(avatar.performanceRig.pose.ParamArcHCR) < .001'));
                assert.ok(await js('tapProbe.released'));
                assert.ok(await js('!avatar.performanceRig.pose.ParamAnkleR && !avatar.performanceRig.pose.ParamKneeR'));
                assert.ok(await js('!avatar.performanceRig.pawsWeight && !avatar.performanceRig.pose.ParamYawnReach'));
                await js('avatar.stopSpeaking()');
            }
        }
        await js('avatar.petPerformance.cancel()');
        await pause(680);
    }
    // A second click on the moving crown must not interrupt the brush.
    await waitForRelease();
    await js("avatar.petPerformance.unplayed.delete('hair')");
    const clickCrown=async()=>{
        const [x,y]=await js(`(()=>{
            const a=avatar, b=a.model.internalModel.getDrawableBounds(a.core._model.drawables.ids.indexOf('Roots'),{}),
                r=a.app.canvas.getBoundingClientRect(), s=a.model.scale.x;
            return [Math.round(r.left+r.width/2+(b.x+b.width*.5-a.intrinsic.width/2)*s),
                Math.round(r.top+r.height/2+(b.y+b.height*.28-a.intrinsic.height/2)*s)];
        })()`);
        click(x,y);
    };
    const waitCrown = async (target,at) => {
        const deadline=performance.now()+7000;
        const ready=()=>js(`avatar.performanceRig.accent==='${target}'&&avatar.performanceRig.t>=${at}`);
        while(performance.now()<deadline&&!await ready())await pause(30);
        assert.ok(await ready(), 'missed crown reaction: '+target);
    };
    await clickCrown();
    await waitCrown('D1',.92);
    await clickCrown();
    await pause(410);
    assert.equal(await js('avatar.performanceRig.accent'),'D1');
    const end=performance.now()+7000;
    while(performance.now()<end && await active())await pause(35);
    assert.equal(await active(),undefined);
    await waitForRelease();
    await clickCrown();
    await waitCrown('E1',1.48);
    await checkCrown('E1');
    assert.ok(await js('!avatar.performanceRig.cheekExit && !avatar.performanceRig.pose.ParamTouchFistL && !avatar.performanceRig.pose.ParamTouchFistR'));
    await js('avatar.petPerformance.cancel()');
    await waitForRelease();
    console.log('R12_CROWN_REPLY_PASS');
    await js('tapProbe.dispose()');
    click(140,55); await pause(85); click(140,55); await pause(430);
    assert.equal(await active(), undefined);
    send('mouseDown',140,55); send('mouseMove',167,72); send('mouseUp',167,72);
    await pause(420);
    assert.equal(await active(), undefined);
    click(140,55,'right'); await pause(150);
    assert.deepEqual(calls,{ chat: 1, menu: 1, drag: 1 });
    // Only skip the initial wait. The runtime driver must start a story,
    // advance into the next clip itself, then yield to native speech.
    await js('avatar.petPerformance.nextIdle=0; avatar.characterRuntime.nextIdleMotionMs=0');
    const startedBy = Date.now() + 1800;
    while (Date.now() < startedBy && !(await active())) await pause(40);
    assert.equal(await js('avatar.performanceRig.owner'), 'ambient');
    const name = await active();
    const limit = Date.now() + 6500;
    while (Date.now() < limit && await js('avatar.petPerformance.active?.index === 0')) await pause(100);
    assert.equal(await js('avatar.petPerformance.active?.index'), 1);
    await js('avatar.startAudioDrivenSpeech(); avatar.setLipSyncValue(.46)');
    await pause(200);
    assert.equal(await active(), undefined);
    assert.equal(await js('avatar.performanceRig.name'), 'Speak');
    assert.equal(await js('avatar.debug.mouth'), .46);
    await js('avatar.stopSpeaking()');
    console.log('R12_PET_REACTIONS_PASS', JSON.stringify({ boards: boards.length, zones: zones.length, repeat:repeat.length, calls, interrupted: name }));
}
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
    const petCheck = process.env.AILIS_R12_PET_REACTIONS === '1';
    const offscreen=petCheck || waveCheck || maidCheck || speechCheck || shuffleCheck;
    const win=new BrowserWindow({show:false,width:petCheck?280:520,height:petCheck?380:780,webPreferences:{webgl:!staticCheck,offscreen,preload:path.join(payload,'electron/preload.cjs'),backgroundThrottling:false}});
    if (offscreen) win.webContents.on('paint', () => {});
    win.webContents.on('console-message',(_event,...args)=>{let msg=args[0]?.message??args[1];if(msg&&/error|failed|Uncaught/i.test(msg))errors.push(String(msg).slice(0,500));});
    await win.loadFile(path.join(dist,'pet.html'));
    const js=expr=>win.webContents.executeJavaScript(expr);
    if (staticCheck) {
      const still = async selector => {
        const visible = `(() => {
          const img = document.querySelector('${selector}[data-renderer=static] img');
          return img?.naturalWidth >= 500 && img.clientHeight > 0 && img.complete;
        })()`;
        for(let n=0;n<100 && !await js(visible);n++) await pause(100);
        if(!await js(visible)) assert.fail(JSON.stringify({selector,errors,state:await js(`({
          kind:window.avatar?.kind, gl:!!document.createElement('canvas').getContext('webgl'),
          renderer:document.querySelector('${selector}')?.dataset.renderer,
          text:document.querySelector('${selector}')?.innerText?.slice(0,100)
        })`)}));
      };
      await still('#canvas-container');
      assert.equal(await js('avatar.kind'),'static');
      assert.equal(await js('avatar.isModelLoaded'),false);
      assert.ok(await js('avatar.getAvatarHitTestBounds().height>0'));
      const actions=[];
      for(const name of ['begin-drag-pet-window','drag-pet-window','end-drag-pet-window'])
        ipcMain.on('ailis:'+name,()=>actions.push(name));
      ipcMain.handle('ailis:show-chat-window',()=>{actions.push('chat');return true;});
      const mouse=(type,x)=>win.webContents.sendInputEvent({type,x,y:380,button:'left',clickCount:1});
      mouse('mouseDown',250);mouse('mouseMove',275);mouse('mouseUp',275);
      await pause(150);
      for(let i=0;i<2;i++){mouse('mouseDown',260);mouse('mouseUp',260);}
      for(let n=0;n<30 && !actions.includes('chat');n++) await pause(100);
      assert.ok(actions.includes('drag-pet-window') && actions.includes('end-drag-pet-window') && actions.includes('chat'),JSON.stringify(actions));
      win.setSize(1100,780);
      await win.loadFile(path.join(dist,'chat.html'));
      await still('#companion-avatar');
      assert.ok(await js("document.getElementById('chat-companion-motion').disabled && !document.getElementById('message-input').disabled"));
      console.log('R12_NO_WEBGL_PASS',JSON.stringify(actions));
      win.destroy();app.exit(0);return;
    }
    for(let n=0;n<150&&!await js('window.avatar?.isModelLoaded && window.avatar.debug.frames>2');n++)await pause(150);
    assert.ok(await js('window.avatar?.isModelLoaded'),JSON.stringify({errors,assets:assetRequests.slice(-6)}));
    assert.equal(await js('window.avatar.kind'),'live2d');
    if (speechCheck) {
        win.webContents.setAudioMuted(true);
        const wav=fs.readFileSync(path.join(__dirname,'fixtures/asr-install/chinese-instruction.wav'));
        const frames=await win.webContents.executeJavaScript(`(async()=>{
            const a=window.avatar, p=window.audioPlayer, frames=[], write=a.writeFrame;
            p.getPlaybackRate=()=>.9;
            a.writeFrame=function(now) {
                write.call(this,now);
                if (this.isSpeaking && this.readAudioMouth?.()!=null)
                    frames.push([p.audioElement.currentTime,this.core._model.parameters.values[this.parameters.get('ParamMouthOpenY')]]);
            };
            await p.playSpeech({audioBase64:'${wav.toString('base64')}',mimeType:'audio/wav',displayText:''});
            a.writeFrame=write;
            if (a.isSpeaking || a.readAudioMouth || a.externalLipSyncValue) throw Error('stale mouth');
            return frames;
        })()`,true);
        // Compare the drawn Cubism parameter with independent 30 ms PCM windows.
        const rate=wav.readUInt32LE(24), start=wav.indexOf('data')+8;
        const pcm=new Int16Array(wav.buffer,wav.byteOffset+start,(wav.length-start)/2);
        function error(ms) {
            let sum=0;
            for(const [seconds,level] of frames) {
                const center=Math.round((seconds+ms/1000)*rate), radius=Math.round(rate*.015);
                let energy=0;
                for(let j=center-radius;j<center+radius;j++) energy+=((pcm[j]||0)/32768)**2;
                const rms=Math.sqrt(energy/(2*radius));
                sum+=(level-(rms<=.006?0:Math.min(1,rms*6.4)))**2;
            }
            return sum/frames.length;
        }
        const offset=Array.from({length:41},(_,i)=>5*(i-20)).sort((a,b)=>error(a)-error(b))[0];
        console.log('R12_SPEECH_SYNC',JSON.stringify({frames:frames.length,offsetMs:offset,rmse:Math.sqrt(error(0))}));
        assert.ok(frames.length>30 && frames.some(([,v])=>v>.2) && frames.some(([,v])=>v===0));
        assert.ok(Math.abs(offset)<=15 && error(0)<error(-70));
        win.destroy();app.exit(0);return;
    }
    if (shuffleCheck) {
        const {tapCycles} = await import('../src/character/r12-pet-performance.js');
        const dress=await js(`(async()=>{
            const actor=avatar.petPerformance, rig=avatar.performanceRig;
            if(!actor.tap('dress')) throw Error('Dress tap rejected');
            const story=actor.active, end=performance.now()+12000;
            let taps=0, lastTime=0;
            while(actor.active && performance.now()<end) {
                if(actor.active!==story || actor.tap('dress') || actor.tap('hair'))
                    throw Error('Dress interrupted');
                if (rig.owner==='touch') {
                    if(rig.t<lastTime) throw Error('Dress timeline restarted');
                    lastTime=rig.t;
                }
                taps+=2;
                await new Promise(done=>setTimeout(done,100));
            }
            await new Promise(done=>setTimeout(done,400));
            if(actor.active) throw Error('Still active: '+JSON.stringify([rig.owner,rig.t,story.score?.seconds,taps,avatar.debug.frames]));
            if(!actor.tap('dress')) throw Error('New dress tap rejected: '+rig.owner);
            if(actor.active.beats===story.beats) throw Error('Repeated dress story');
            actor.cancel();
            actor.unplayed.clear();
            actor.lastTap.clear();
            return {taps,lastTime,duration:story.score.seconds};
        })()`);
        console.log('R12_DRESS_TOUCH',JSON.stringify(dress));
        assert.ok(dress.taps>2 && dress.lastTime>dress.duration-.35);
        for (const [zone, stories] of Object.entries(tapCycles)) {
            const expected = stories.map(([beat]) => beat.accent ?? beat.motion);
            const rounds = await js(`(()=>{
                const actor = avatar.petPerformance;
                return Array.from({length:3}, (_, round) => Array.from({length:${stories.length}}, (_, i) => {
                    if (!actor.tap('${zone}', i % 2 ? 'L' : 'R')) throw Error('Missed tap: ${zone}');
                    const [beat] = actor.active.beats;
                    if (actor.tap('${zone}') || actor.tap('dress')) throw Error('Interrupted touch: ${zone}');
                    actor.cancel();
                    return beat.accent ?? beat.motion;
                }));
            })()`);
            for (const [i, round] of rounds.entries()) {
                assert.deepEqual(new Set(round), new Set(expected), zone);
                if (i) assert.notEqual(round[0], rounds[i-1].at(-1), zone);
            }
            console.log('R12_SHUFFLE_PASS', zone, JSON.stringify(rounds));
        }
        win.destroy();app.exit(0);return;
    }
    // Screenshot probes target named poses. Keep only their touch draws deterministic.
    if (maidCheck || petCheck) await js('avatar.petPerformance.tapRandom = () => 0; true');
    if(contactCheck){
        const {catalog}=await import('../src/character/r12-catalog.js');
        const ids=catalog(await js('avatar.definition.FileReferences')).filter(i=>i.group!=='旧版对照').map(i=>i.id);
        const result={frames:0,lifts:0,takes:0,faults:[]};
        for(let i=0;i<ids.length;i+=30){
            const part=await js('('+measureShoeContacts.toString()+')('+JSON.stringify(ids.slice(i,i+30))+')');
            for(const name of ['frames','lifts','takes'])result[name]+=part[name];
            result.faults.push(...part.faults);
            console.log('R12_CONTACT_BATCH',i+1,i+30,part.frames);
        }
        console.log('R12_FOOT_CONTACT',result);
        assert.ok(result.frames>1000 && result.lifts>0);
        assert.deepEqual(result.faults,[]);
        win.destroy();app.exit(0);return;
    }
    if (process.env.AILIS_R12_CONTINUITY==='1') {
        const frames=await js('('+checkContinuity.toString()+')()');
        const evidence=process.env.AILIS_R12_CONTINUITY_DIR;
        if(evidence) {
            fs.mkdirSync(evidence,{recursive:true});
            for(const frame of frames) fs.writeFileSync(path.join(evidence,frame.name+'.png'), Buffer.from(frame.png,'base64'));
        }
        console.log('R12_CONTINUITY',frames.map(({png,...data})=>data));
        assert.ok(frames.every(f=>!f.glError && f.finite));
        for (const frame of frames.slice(0,-1)) assert.ok(frame.right, frame.name);
        for (const name of ['heart','speaking','face','idle']) {
            const frame=frames.find(f=>f.name===name);
            assert.ok(frame.left && frame.hands===2 && frame.held,name);
        }
        assert.equal(frames.find(f=>f.name==='speaking').mouth,.61);
        assert.equal(frames.find(f=>f.name==='idle').mouth,0);
        assert.equal(frames.at(-1).hands,0);
        assert.ok(!frames.at(-1).right && !frames.at(-1).left);
        win.destroy();app.exit(0);return;
    }
    if(maidCheck){
        await require('./r12-maid-smoke.cjs')({win,js,review:process.env.AILIS_R12_MAID_EVIDENCE,pause});
    }
    const checkSinglePlayer=async()=>{
      const status=await js(`(()=>{
        const a=window.avatar,m=a.model.internalModel.motionManager;
        return {custom:a.performanceRig.clips.has('Idle'),groups:Object.keys(m.definitions),
          active:m.state.currentGroup??null,pending:m.state.reservedIdleGroup??null};
      })()`);
      assert.deepEqual(status,{custom:true,groups:[],active:null,pending:null});
      assert.equal(assetRequests.filter(name=>name==='Resources/AilisR12/runtime/motions.f32').length,1,'Load exactly one packed motion bank');
      assert.deepEqual(assetRequests.filter(name=>name.endsWith('.motion3.json')),[],'Do not also load the individual clips');
      assert.equal(await js('window.avatar.performanceRig.clips.size'),21);
    };
    await checkSinglePlayer();
    if (petCheck) {
        await checkPetReactions(win, js);
        win.setSize(520,780);
        await pause(200);
    }
    const gaze=await js(`(()=>{
      const a=window.avatar, original=a.getAvatarHitTestBounds;
      const b=original.call(a);let reads=0;
      a.getAvatarHitTestBounds=()=>{reads++;return b;};
      try {
        for(let n=0;n<100;n++)a.handleCursorPoint({x:b.left+n/99*b.width,y:b.centerY});
        const during=reads;
        a.updateModel({deltaMS:0});
        return {during,reads,target:a.performanceRig.target[0]};
      }finally{a.getAvatarHitTestBounds=original;}
    })()`);
    assert.equal(gaze.during,0);assert.equal(gaze.reads,1);assert.ok(gaze.target>.999);
    if(process.env.AILIS_R12_FULL_IDLE==='1'){
      assert.equal(await js('window.avatar.definition.FileReferences.Motions.Idle[0].File'),'LivingIdle.motion3.json');
      const ready=await js(`(()=>{const a=window.avatar,r=a.performanceRig,t=r.clips.get('Idle');return {name:r.name,seconds:t.duration,unique:new Set(t.curves.map(x=>x.Id)).size,clips:r.clips.size,closed:t.curves.every(c=>c.samples.length===3001&&Math.abs(c.samples[0]-c.samples[3000])<1e-6)}})()`);
      assert.deepEqual(ready,{name:'Idle',seconds:50,unique:63,clips:21,closed:true});
      let prev=-1,wrapped=false,peak=0,first=null,frames=0,holdShot=false;
      const end=Date.now()+90000;
      while(Date.now()<end&&!wrapped){
        const s=await js('(()=>{const a=window.avatar,r=a.performanceRig,d=a.core._model.drawables;return [r.name,r.t,a.debug.frames,r.pose.ParamFoldL||0,d.opacities[d.ids.indexOf("PaintedCatch")]]})()');
        assert.equal(s[0],'Idle');first??=s[2];frames=s[2]-first;peak=Math.max(peak,s[3]);
        if(!holdShot&&s[3]>.98&&s[4]>.95){
          if(process.env.AILIS_R12_IDLE_EVIDENCE){const img=await win.webContents.capturePage();fs.writeFileSync(path.join(process.env.AILIS_R12_IDLE_EVIDENCE,'desktop-idle-hold.png'),img.toPNG());}
          holdShot=true;
        }
        wrapped=prev>49&&s[1]<1;prev=s[1];
        if(!wrapped){await win.webContents.capturePage();await pause(65);}
      }
      assert(wrapped&&holdShot&&peak>.98&&frames>100,JSON.stringify({wrapped,holdShot,peak,frames,prev}));
      // Seek to the hold for the interruption test only. The loop above wasn't fast-forwarded.
      await js('window.avatar.performanceRig.t=26.5');await win.webContents.capturePage();await pause(80);
      assert(await js('window.avatar.performanceRig.pose.ParamFoldL>.98'));
      await js('window.avatar.startAudioDrivenSpeech();window.avatar.setLipSyncValue(.38)');
      const cutoff=Date.now()+4500;let interrupted;
      do{await win.webContents.capturePage();interrupted=await js('(()=>{const a=window.avatar,r=a.performanceRig;return {name:r.name,fold:r.pose.ParamFoldL,curl:r.pose.ParamCurlL,mouth:a.debug.mouth}})()');
        if(interrupted.name==='Speak'&&interrupted.fold<.001&&interrupted.curl<.001&&interrupted.mouth>.37)break;
        await pause(35);
      }while(Date.now()<cutoff);
      assert.equal(interrupted.name,'Speak');assert(interrupted.fold<.001&&interrupted.curl<.001&&Math.abs(interrupted.mouth-.38)<.001);
      await js('window.avatar.stopSpeaking()');assert.equal(await js('window.avatar.performanceRig.name'),'Idle');
      console.log('R12_DEFAULT_IDLE_PASS',JSON.stringify({wrapped,frames,peak,holdShot,interrupted,returned:'Idle'}));
    }
    if(process.env.AILIS_R12_CONTROL_MOC){
      const before=fs.readFileSync(process.env.AILIS_R12_CONTROL_MOC).toString('base64');
      const after=fs.readFileSync(path.join(dist,'Resources/AilisR12/model/Ailis.moc3')).toString('base64');
      const comparison=await js(`(()=>{
        const C=window.Live2DCubismCore,a=window.avatar.performanceRig;
        const load=b=>{const bytes=Uint8Array.from(atob(b),c=>c.charCodeAt(0)),moc=C.Moc.fromArrayBuffer(bytes.buffer);return [moc,C.Model.fromMoc(moc)]};
        const [m1,b]=load(${JSON.stringify(before)}),[m2,n]=load(${JSON.stringify(after)});
        const pairs=b.drawables.ids.map((id,i)=>[i,n.drawables.ids.indexOf(id)]),ix=[b,n].map(m=>new Map(m.parameters.ids.map((v,i)=>[v,i])));
        let peak=0,alpha=0,cases=0;
        for(const [name,track] of a.clips){if(name==='Yawn'||name==='FormalBow')continue;
          for(const phase of [0,.33,.67]){
            [b,n].forEach((model,k)=>{for(const c of track.curves){const j=ix[k].get(c.Id);if(j!==undefined)model.parameters.values[j]=c.samples[Math.round((c.samples.length-1)*phase)];}model.update();});
            for(const [i,j] of pairs){
              if(j<0)throw Error('Lost original drawable');
              alpha=Math.max(alpha,Math.abs(b.drawables.opacities[i]-n.drawables.opacities[j]));
              const x=b.drawables.vertexPositions[i],y=n.drawables.vertexPositions[j];
              if(x.length!==y.length)throw Error('Changed old topology');
              for(let h=0;h<x.length;h++)peak=Math.max(peak,Math.abs(x[h]-y[h]));
            }
            for(let i=0;i<n.drawables.ids.length;i++)if(n.drawables.ids[i].startsWith('Raised')&&n.drawables.opacities[i]>.001)throw Error('Idle overlay visible');
            cases++;
          }}
        n.release();b.release();m2._release();m1._release();return {cases,peak,alpha};
      })()`);
      console.log('R12_RIG_NEUTRAL_CONTROL',comparison);
      assert.equal(comparison.cases,57);assert.ok(comparison.peak<.00001&&comparison.alpha<.0001,JSON.stringify(comparison));
    }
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
    if(process.env.AILIS_R12_SPOKEN_BEATS==='1') {
      // Fixed model decisions and silent PCM fixtures, but real preload, HTML
      // media playback, R12 curves and the outbound companion IPC.
      const {prepareSpokenReply}=require('../electron/ailis-spoken-reply.cjs');
      const directing=process.env.AILIS_R12_SPOKEN_DIRECTOR==='1';
      const joined=directing && await js('window.avatar.performanceRig.joined===true');
      const beats=directing ? [
        {text:'哪有啦。',emotion:'shy',motion:'none',intensity:.75,performance:joined?{hands:'轻轻贴脸',gaze:'偷看'}:{hands:'捂脸',gaze:'偷看',head:'低头'}},
        {text:'谢谢你！',emotion:'happy',motion:'none',intensity:.85,performance:{leftHand:'招手',rightHand:'举拳',style:'俏皮'}},
        {text:'再见。',emotion:'happy',motion:'FarewellWave',intensity:.7}
      ] : [{text:'介绍一件事。',emotion:'happy',motion:'Present',intensity:.95},
        {text:'比较两个选择。',emotion:'focused',motion:'CompareSides',intensity:.25}];
      ipcMain.handle('ailis:tts-prepare-spoken-reply',(_,input)=>prepareSpokenReply({text:input.text,
        persona:'fixture',painted:input.joinedArms===true,callModel:async()=>({ok:true,content:JSON.stringify({beats})})}));
      const maid=await js('!!avatar.performanceRig.maid');
      const requests=[], relay=[],takesSent=[], directedIds=[];
      let samples=8000;
      ipcMain.on('ailis:pet-chat-event',(_,event)=>{
        if(event.type==='companion-cue' && event.surface?.source==='r12-spoken-beat')relay.push(event.surface.performance ?? event.surface.action);
        if(event.type==='companion-cue' && event.surface?.waveHeart)takesSent.push(event.surface.waveHeart);
        if(event.type==='companion-cue' && event.surface?.variant)directedIds.push('intent-'+event.surface.intent+'-'+event.surface.variant);
      });
      ipcMain.handle('ailis:tts-synthesize',async(_,input)=>{
        requests.push(input.text); await pause(110);
        const bytes=Buffer.alloc(44+samples*2);
        bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
        bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);
        bytes.writeUInt32LE(32000,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
        bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);
        return {audioBase64:bytes.toString('base64'),mimeType:'audio/wav'};
      });
      if(directing) assert.equal(await js("setAilisSpeechVoice({speechMode:'hosted'}).mode"), 'hosted');
      const actual=await win.webContents.executeJavaScript(`(async()=>{
        const a=window.avatar,c=window.chatSystem,apply=c.executeAvatarCue,rows=[],faces=[];
        c.executeAvatarCue=function(p,e){
          const result=apply.call(c,p,e);
          if(p.surface?.source==='r12-spoken-beat'){
            const audio=c.audioPlayer.audioElement;
            const row={clip:a.performanceRig.name,playing:!audio.paused,rate:audio.playbackRate,preserve:audio.preservesPitch};rows.push(row);
            if(a.performanceRig.directed){
              const curves=a.performanceRig.directed.curves;
              row.palms=curves.filter(c=>/^ParamTouch(Drape|Open|Fist|Ink)[LR]$/.test(c.Id)&&c.samples.some(Boolean)).map(c=>c.Id).sort();
            }
            faces.push(Promise.resolve(a.facePending).then(()=>{row.face=a.debug.expression;}));
          }
          return result;
        };
        try { await c.startCommittedBubbleSpeech({display_text:'Fixture'}, {dataset:{messageId:'fixture'}});
          await Promise.all(faces); return {rows,ended:!a.spokenBeatActive};
        } finally {c.executeAvatarCue=apply;}
      })()`,true);
      assert.deepEqual(requests,beats.map(b=>b.text));
      assert.deepEqual(actual,{rows:beats.map((b,i)=>({
        clip:b.performance?'Listen':b.motion,playing:true,rate:directing ? .9 : 1,preserve:true,face:b.emotion,
        // touchCheek paints the supporting hand as well. The studio FarewellWave
        // owns just the right hand; unregistered combinations still use the composer.
        ...(b.performance?{palms:joined?['ParamTouchInkL','ParamTouchInkR']:
            i===0?['ParamTouchDrapeL','ParamTouchDrapeR']:['ParamTouchFistR','ParamTouchOpenL']}:
            maid?{palms:b.motion==='CompareSides'?['ParamTouchInkL','ParamTouchInkR']:['ParamTouchInkR']}:{})
      })),ended:true});
      assert.deepEqual(relay,beats.map(b=>b.performance??b.motion));
      if(directing){
        assert.equal(await js("setAilisSpeechVoice({speechMode:'server'}).mode"), 'server');
        const {takes}=await import('../src/character/r12-intent-poses.js');
        beats.splice(0,beats.length,...Array.from({length:2},()=>({
          text:'真是个好消息！',emotion:'happy',motion:'none',intensity:.78,intent:'兴奋庆祝'
        })));
        const startIndex=relay.length;
        const performed=await win.webContents.executeJavaScript(`(async()=>{
          const c=window.chatSystem, apply=c.executeAvatarCue, seen=[];
          c.executeAvatarCue=function(p,e){
            const result=apply.call(c,p,e);
            if(p.surface?.source==='r12-spoken-beat'){
              if(!window.avatar.performanceRig.directed || c.audioPlayer.audioElement.paused)
                throw Error('expected audio-synced directed pose');
              const r=window.avatar.performanceRig;
              if(r.maid && (r.maid.take('intent-'+p.surface.intent+'-'+p.surface.variant)!==r.directed || !r.directed.illustrated))
                throw Error('expected the resolved take on the audio clock');
              seen.push(p.surface.performance);
            }
            return result;
          };
          try{
            await c.startCommittedBubbleSpeech({display_text:'Second fixture'},{dataset:{messageId:'intent'}});
            return seen;
          }finally{c.executeAvatarCue=apply}
        })()`,true);
        assert.deepEqual(requests.slice(startIndex),beats.map(b=>b.text));
        assert.equal(performed.length,2);
        assert.equal(await js("audioPlayer.audioElement.playbackRate"), 1);
        assert.deepEqual(relay.slice(startIndex),performed);
        assert.notDeepEqual(performed[0],performed[1]);
        if(maid)assert.equal(directedIds.length,2);
        for(const pose of performed)assert.ok(takes['兴奋庆祝'].some(([,candidate])=>require('node:util').isDeepStrictEqual(candidate,pose)));
        console.log('R12_INTENT_AUDIO_RELAY_PASS',JSON.stringify(performed));
        if(waveCheck){
          assert.ok(joined && await js('!!window.avatar.waveHeart'),JSON.stringify({errors,assets:assetRequests.slice(-6)}));
          assert.equal(assetRequests.filter(f=>f.endsWith('/WaveHeart.png')).length,1);
          samples=34000; // 2.125 s, the exact registered wave span. Silent PCM still owns the jaw.
          const dir=process.env.AILIS_R12_WAVE_EVIDENCE;
          if(dir)fs.mkdirSync(dir,{recursive:true});
          for(const [emotion,take] of [['happy','playful'],['comforting','tender'],['shy','bashful']]){
            beats.splice(0,beats.length,
              {text:'我先招招手，',emotion,motion:'none',intensity:.8,performance:{rightHand:'招手'}},
              {text:'再给你比个心。',emotion:'love',motion:'none',intensity:.8,performance:{hands:'比心'}});
            const before=requests.length;
            const report=await win.webContents.executeJavaScript('('+exercisePair.toString()+')("'+take+'")',true);
            const {frames,...metrics}=report;
            if(dir)for(const [n,data] of Object.entries(frames))
                fs.writeFileSync(path.join(dir,take+'-'+n+'.png'),Buffer.from(data.split(',')[1],'base64'));
            console.log('Wave/heart',take,JSON.stringify(metrics),errors.slice(-2));
            assert.deepEqual(requests.slice(before),beats.map(b=>b.text));
            assert.deepEqual(takesSent.splice(0),[take,take]);
            assert.deepEqual(report.seen,[take,take]);
            assert.ok(report.counts.every(n=>n>3) && report.ink.every(n=>n>0));
            assert.equal(report.jaw,0);
            assert.equal(report.glError,0);
            assert.ok(report.idle);
            assert.equal(Object.keys(frames).length,2);
          }
          console.log('R12_WAVE_HEART_AUDIO_PASS');
          const stop=await win.webContents.executeJavaScript('('+exerciseWaveStop.toString()+')()',true);
          assert.ok(stop.frames>=3 && Math.abs(stop.jaw-.63)<.001 && stop.idle,JSON.stringify(stop));
          console.log('R12_WAVE_HEART_LIPSYNC_INTERRUPT_PASS',JSON.stringify(stop));
        }
      }

      console.log('R12_SPOKEN_BEATS_AUDIO_PASS',JSON.stringify(actual));
    }
    const cue=(gesture,intensity)=>js(`(async()=>{
      const a=window.avatar;
      window.chatSystem.executeAvatarCue({surface:{gestureIntent:${JSON.stringify(gesture)},emotion:${JSON.stringify(gesture==='sleepy'?'tired':gesture==='thanks'?'relaxed':'happy')},intensity:${intensity}}},{dataset:{}});
      await a.facePending; return a.performanceRig.name;
    })()`);
    for(const [gesture,strength,clip] of [['present',.5,'Present'],['thanks',.5,'Thanks'],['celebrate',.85,'Cheer'],
        ['farewell',.5,'FarewellWave'],['present',.8,'CompareSides'],['thanks',.8,'WarmThanks'],['celebrate',.5,'SoftCheer'],
        ['sleepy',.4,'Sleepy'],['sleepy',.85,'Yawn'],['thanks',.95,'FormalBow']]){
      assert.equal(await cue(gesture,strength),clip,gesture);
      const record=process.env.AILIS_R12_REVIEW_SET==='body'?['Yawn','FormalBow']:['FarewellWave','CompareSides','WarmThanks','SoftCheer'];
      if(review && record.includes(clip)){
        fs.mkdirSync(review,{recursive:true});
        const states=[];
        let end=Date.now()+18000;
        while(Date.now()<end){
          const s=await js('({name:window.avatar.performanceRig.name,time:window.avatar.performanceRig.t,frames:window.avatar.debug.frames,bow:window.avatar.performanceRig.pose.ParamFormalBow,reach:window.avatar.performanceRig.pose.ParamYawnReach,mouth:window.avatar.performanceRig.pose.ParamMouthOpenY})');
          const img=await win.webContents.capturePage();
          fs.writeFileSync(path.join(review,clip+'-'+String(states.length).padStart(3,'0')+'.png'),img.resize({height:600}).toPNG());
          states.push(s);
          if(s.name==='Idle')break;
          await pause(35);
        }
        assert.equal(states.at(-1).name,'Idle',clip+' did not return to idle');
        assert.ok(states.filter(s=>s.name===clip).length>=6 && states.at(-1).frames>states[0].frames,clip+' insufficient frames');
        if(clip==='Yawn')assert.ok(states.some(s=>s.reach>.97&&s.mouth>.90));
        if(clip==='FormalBow')assert.ok(states.some(s=>s.bow>.97));
        fs.writeFileSync(path.join(review,clip+'.json'),JSON.stringify(states));
        await pause(700);
        // Separate fixed-step replay for the preview video. The live trace above
        // is the evidence that the real ticker reaches idle without seeking.
        await js('window.avatar.app.ticker.stop()');
        assert.equal(await cue(gesture,strength),clip);
        const duration=await js(`(()=>{
          const a=window.avatar, native=a.writeFrame.bind(a), base=performance.now(), rig=a.performanceRig;
          let clock=base; rig.last=base;
          a.writeFrame=()=>native(clock);
          const canvas=document.createElement('canvas');canvas.height=720;
          canvas.width=2*Math.round(360*a.app.canvas.width/a.app.canvas.height);
          const ctx=canvas.getContext('2d',{alpha:false});
          window.r12FilmFrame=i=>{
            clock=base+i*1000/24; a.model.update(1000/24);a.app.renderer.render(a.app.stage);
            ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.drawImage(a.app.canvas,0,0,canvas.width,canvas.height);
            return canvas.toDataURL('image/png').split(',')[1];
          };
          window.r12EndFilm=()=>{a.writeFrame=native;rig.last=performance.now();a.app.ticker.start()};
          return rig.directed?.seconds ?? rig.clips.get(rig.name).duration;
        })()`);
        for(let i=0;i<Math.ceil((duration+.45)*24);i++){
          const frame=await js(`window.r12FilmFrame(${i})`);
          fs.writeFileSync(path.join(review,clip+'-film-'+String(i).padStart(3,'0')+'.png'),Buffer.from(frame,'base64'));
        }
        assert.equal(await js('window.avatar.performanceRig.name'),'Idle');
        await js('window.r12EndFilm()');
      }
    }
    await js('window.avatar.finishAvatarSpeech(true)');
    assert.equal(await cue('none',.95),'Idle');
    // Mid-action interruption: a real speech envelope owns the mouth, and
    // switching to an old 25-channel clip must release every added deformer.
    await js("window.addEventListener('error', e=>window.lastDrawError=e.error?.stack, {once:true})");
    const waitDraw=async condition=>{
      if(offscreen){
        // Offscreen window is already painting. Wait on its real frame
        // loop; taking screenshots can block IPC during a short gesture.
        const result=await js(`(async()=>{
          const a=window.avatar,r=a.performanceRig;
          const start=performance.now(), startClock=r.clock, startFrame=a.debug.frames, trace=[];
          let peak=0;
          while(performance.now()-start<9000){
            const val=r.pose.ParamYawnReach||0;
            peak=Math.max(peak,val);
            if(!trace.length||trace.at(-1)[0]!==r.name)trace.push([r.name,r.t]);
            if(${condition})return {seen:true,peak,trace};
            await new Promise(resolve=>setTimeout(resolve,16));
          }
          return {seen:false,peak,trace,t:r.t,clock:r.clock-startClock,frames:a.debug.frames-startFrame,exit:!!r.cheekExit,gesture:!!r.gesture,body:['YawnReach','FormalBow','GatherHands','ArmFrontL','ArmFrontR'].map(k=>{
            const id='Param'+k,curve=r.petCurves?.find(c=>c.Id===id);
            return [k,r.pose[id],curve?.samples[Math.floor(r.t*60)]];
          })}
        })()`);
        console.log('Observed',condition,JSON.stringify(result));
        if(!result.seen)console.log('Render errors',await js('window.lastDrawError'));
        assert.ok(result.seen,condition);
        return;
      }
      const end=Date.now()+9000;
      do {await win.webContents.capturePage();if(await js(condition))return;await pause(25);}while(Date.now()<end);
      assert.fail('Timed out: '+condition+' '+JSON.stringify(await js('({motion:window.avatar.performanceRig.name,t:window.avatar.performanceRig.t,frames:window.avatar.debug.frames})')));
    };
    assert.equal(await cue('sleepy',.85),'Yawn');
    const studioYawn=await js('window.avatar.performanceRig.directed?.illustrated?.id');
    if (studioYawn) {
        assert.equal(studioYawn,334);
        await waitDraw('window.avatar.performanceRig.pose.ParamTouchInkR>0 && window.avatar.performanceRig.pose.ParamMouthOpenY>.7');
    } else await waitDraw('window.avatar.performanceRig.pose.ParamYawnReach>.98');
    await js('window.avatar.startAudioDrivenSpeech();window.avatar.setLipSyncValue(.37)');
    await waitDraw('Math.abs(window.avatar.debug.mouth-.37)<.001 && window.avatar.performanceRig.pose.ParamMouthOpenY===0');
    await js('window.avatar.finishAvatarSpeech(true)');
    await waitDraw("window.avatar.performanceRig.name==='Idle' && ['YawnReach','FormalBow','GatherHands','ArmFrontL','ArmFrontR'].every(k=>window.avatar.performanceRig.pose['Param'+k]===0)");
    console.log('R12_YAWN_INTERRUPT_AND_LIPSYNC_PASS');
    await checkSinglePlayer();
    console.log('R12_SINGLE_MOTION_PLAYER_PASS');
    console.log('R12_CONVERSATION_MOTIONS_PASS');
    if(process.env.AILIS_R12_RENDER_CHECK==='1'){
      const check=await js(`(()=>{
        const a=window.avatar,rig=a.performanceRig,app=a.app,model=a.model;
        app.ticker.stop();
        const renderer=model.internalModel.renderer,gl=renderer.gl;
        const sibling=new app.stage.constructor();
        sibling.visible=false;
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        const stock=new Uint8Array(w*h*4),fast=new Uint8Array(stock.length);
        let frames=0,saves=0,peak=0,minVisible=Infinity,changed=0;
        const save=renderer.saveProfile;
        renderer.saveProfile=function(){saves++;return save.call(this);};
        const read=buffer=>{
          app.renderer.render(app.stage);
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buffer);
        };
        try {
          for(const [name,clip] of rig.clips){
            const phases=name==='Idle'?[.001,.097,.2,.33,.42,.45,.49,.52,.56,.62,.75,.92,.998]:[.12,.38,.59,.81];
            for(const phase of phases){
              rig.play(name);rig.cheekExit=rig.outgoing=rig.from=null;rig.returnTouch=[];
              rig.t=phase*(rig.directed?.seconds??clip.duration);rig.last=performance.now();
              // Update once. A sibling forces the SDK path for this exact pose.
              model.update(1000/30);
              app.stage.addChild(sibling);
              read(stock);
              app.stage.removeChild(sibling);
              read(fast);
              let visible=0;
              for(let i=0;i<stock.length;i++){
                if(i%4===3&&stock[i])visible++;
                if(stock[i]!==fast[i]){
                  changed++;
                  peak=Math.max(peak,Math.abs(stock[i]-fast[i]));
                }
              }
              minVisible=Math.min(minVisible,visible);
              frames++;
            }
          }
        }catch(error){
          return {failed:rig.name,phase:rig.t,message:error.message,stack:error.stack};
        }finally{
          renderer.saveProfile=save;
          if(sibling.parent)app.stage.removeChild(sibling);
          sibling.destroy();
        }
        return {frames,saves,peak,minVisible,changed,channels:frames*stock.length,error:gl.getError()};
      })()`);
      assert.equal(check.error,0,JSON.stringify(check));
      assert.equal(check.saves,check.frames,'only the shared stage must save the GL profile');
      assert.equal(check.frames,93);
      assert.ok(check.minVisible>1000);
      // On D3D11 even two stock MSAA passes can differ by one rounding unit.
      assert.ok(check.peak<=1 && check.changed/check.channels<.001,JSON.stringify(check));
      console.log('R12_RENDER_PARITY_PASS',JSON.stringify(check));
    }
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
// Runs inside the isolated desktop page. Observe the final saved parameters
// and real WebGL hand calls rather than drawing a second test character.
async function exerciseWaveStop(){
    const a=window.avatar,r=a.performanceRig,write=a.writeFrame;
    const mouth=a.parameters.get('ParamMouthOpenY');
    const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
    let frames=0,jaw=0,releaseJaw=0;
    try{
        a.writeFrame=function(now){
            write.call(this,now);
            if(a.waveHeart.current?.take!=='bashful' && a.waveHeart.current?.id!==3)return;
            const value=a.core._model.parameters.values[mouth];
            // The painted arm stays on screen during its exit; speech does not.
            if(!a.isSpeaking){releaseJaw=Math.max(releaseJaw,value);return;}
            frames++;
            jaw=value;
        };
        a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-beat',emotion:'shy',intensity:.8,
            performance:{rightHand:'招手'},armSpan:2.125,waveHeart:'bashful',sequence:'wave-bashful',beat:0}},{allowExpressiveMotion:true});
        a.startAudioDrivenSpeech();
        a.setLipSyncValue(.63);
        await wait(1100);
        a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-end',interrupted:true}});
        await wait(640);
        return {frames,jaw,releaseJaw,idle:!r.directed && r.name==='Idle' && !a.waveHeart.current &&
            !a.spokenBeatActive && !a.isSpeaking && !a.debug.mouth && releaseJaw<.001};
    }finally{
        a.writeFrame=write;
    }
}
async function checkContinuity(){
    const a=window.avatar, r=a.performanceRig, frames=[], write=a.writeFrame.bind(a);
    let now=r.last;
    a.app.ticker.stop();
    a.writeFrame=()=>write(now);
    const cue=async(performance,emotion='happy')=>{
        a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-beat',emotion,performance}},
            {allowExpressiveMotion:true});
        await a.facePending;
    };
    const sample=(name,count)=>{
        // Cubism emits the model update on render, not on every queued tick.
        for(let i=1;i<count;i++) write(now+=1000/30);
        now+=1000/30;
        a.model.update(1000/30);
        a.app.renderer.render(a.app.stage);
        frames.push({name, clip:r.name, time:r.t, left:r.pose.ParamTouchInkL||0,right:r.pose.ParamTouchInkR||0,
            hands:[...a.waveHeart.hands.values()].filter(Boolean).length,
            held:!!r.gesture?.arms.R?.settled, mouth:a.debug.mouth,
            finite:Object.values(r.pose).every(Number.isFinite), glError:a.app.renderer.gl.getError(),
            png:a.app.canvas.toDataURL().split(',')[1]});
    };
    a.startAudioDrivenSpeech();
    await cue({rightHand:'招手'});
    sample('wave',68);
    await cue({hands:'比心'});
    sample('bridge',10);
    sample('join',27);
    sample('heart',60);
    a.setLipSyncValue(.61);
    sample('speaking',60);
    await cue(undefined,'shy');
    sample('face',26);
    a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-end'}});
    a.finishAvatarSpeech();
    sample('idle',154);
    await cue({rightHand:'托腮'});
    sample('change',10);
    sample('cheek',94);
    a.finishAvatarSpeech(true);
    sample('cancel',90);
    return frames;
}

async function exercisePair(take){
    const a=window.avatar,c=window.chatSystem,r=a.performanceRig,gl=a.app.renderer.gl;
    const write=a.writeFrame,draw=gl.drawArrays,frames={},seen=[],counts=[0,0],ink=[0,0];
    const mouth=a.parameters.get('ParamMouthOpenY');
    let jaw=0;
    const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
    // The 50s idle test may have made a random story due. Isolate just
    // this two-beat cue; an outgoing hand is not a new audio beat.
    const nextIdle=a.petPerformance?.nextIdle;
    if(a.petPerformance)a.petPerformance.nextIdle=Infinity;
    a.finishAvatarSpeech(true);
    await wait(580);
    try{
        gl.drawArrays=function(mode,first,count){
            const part=a.waveHeart.current;
            if(part && !r.outgoing && r.directed && mode===gl.TRIANGLES && count>100)ink[r.sequenceBeat??part.beat]++;
            return draw.call(this,mode,first,count);
        };
        a.writeFrame=function(now){
            write.call(this,now);
            const part=a.waveHeart.current;
            if(!part || r.outgoing || !r.directed)return;
            const b=r.sequenceBeat??part.beat;
            if(a.isSpeaking && !c.audioPlayer.audioElement.paused){
                seen[b]=part.take??['playful','tender','bashful','original'][part.id-1];counts[b]++;
                if(r.maid && (part!==r.directed.illustrated || b===0 && r.t>r.holdAt))
                    throw Error('Unexpected continuous gesture or early heart');
                jaw=Math.max(jaw,Math.abs(a.core._model.parameters.values[mouth]));
            }
            if(!frames[b] && r.t/r.directed.seconds>=(b ? .65 : .32)){
                frames[b]='pending';
                requestAnimationFrame(()=>{frames[b]=a.app.canvas.toDataURL()});
            }
        };
        await c.startCommittedBubbleSpeech({display_text:'Wave heart '+take},{dataset:{messageId:take}});
        for(let i=0;i<70 && (r.directed || a.waveHeart.current);i++)await wait(50);
        return {seen,counts,ink,jaw,frames,glError:gl.getError(),idle:!r.directed&&!a.waveHeart.current&&!a.spokenBeatActive};
    }finally{
        a.writeFrame=write;
        gl.drawArrays=draw;
        if(a.petPerformance)a.petPerformance.nextIdle=nextIdle;
    }
}
// Optional offline pass: AILIS_R12_FOOT_CONTACT=1. Evaluate the actual Cubism
// deformers and painted footwear, not a second copy of the curve-fit formula.
function measureShoeContacts(ids){
    const a=window.avatar, model=a.core._model, params=model.parameters, d=model.drawables;
    const feet=['ShoeL','ShoeR'].map(name=>a.outfit.shoeAt(d.ids.indexOf(name)));
    const result={frames:0,lifts:0,takes:0,faults:[]};
    a.app.ticker.stop();
    for(const id of ids){
        const score=a.performanceRig.maid.take(id);
        const moving=score.curves.some(c=>/^Param(Touch(Lift|Step|Skip|Hem)|Ankle[LR])$/.test(c.Id) &&
            c.samples.some(Boolean));
        if(!moving&&!score.curves.some(c=>/^Param(TouchDip|Knee[LR])$/.test(c.Id) && c.samples.some(Boolean)))continue;
        const tracks=score.curves.map(c=>[a.parameters.get(c.Id),c.samples]).filter(([j])=>j!==undefined);
        const planted=id.startsWith('touch-dress-')||['legs-换重心','legs-并膝','legs-屈膝'].includes(id);
        result.takes++;
        for(let i=0;i<Math.round(score.seconds*60);i+=moving||planted?2:10){
            params.values.set(params.defaultValues);
            for(const [j,samples] of tracks)
                params.values[j]=Math.max(params.minimumValues[j],Math.min(params.maximumValues[j],samples[i]));
            model.update();
            const heights=feet.map(foot=>Math.min(...foot.pose().contacts.map(pt=>1247+pt.y*2560-pt.depth)));
            result.frames++;
            if(Math.max(...heights)>30)result.lifts++;
            if(!heights.every(Number.isFinite) || Math.min(...heights)>12 || Math.max(...heights)>(planted?12:115)){
                result.faults.push({id,frame:i,heights});
                break;
            }
        }
    }
    return result;
}
setTimeout(()=>{console.error('R12 desktop smoke timeout',errors);app.exit(1);},(contactCheck?300000:review?125000:45000)+
    (waveCheck?40000:0)+
    (process.env.AILIS_R12_PET_REACTIONS==='1'?250000:0)+(process.env.AILIS_R12_FULL_IDLE==='1'?90000:0)).unref();
