// Invoked by r12-desktop-smoke in an isolated offline Electron profile.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
module.exports=async({win,js,review,pause})=>{
    const query=code=>js('(async()=>{const a=window.avatar,r=a.performanceRig,p=a.petPerformance;'+code+'})()');
    async function settled() {
        const frames=await query('return a.debug.frames');
        const until=Date.now()+7000;
        while(Date.now()<until) {
            if(await query('return !r.cheekExit && a.debug.frames>='+ (frames+3)))return;
            await pause(45);
        }
        assert.fail('No settled R12 frames: '+await query('return JSON.stringify([a.debug.frames,r.clock,r.t,r.owner])'));
    }
    const shot=async(name)=>{
        await settled();
        await pause(65);
        const image=await win.webContents.capturePage();
        assert(!image.isEmpty());
        if(review)fs.writeFileSync(path.join(review,'maid-'+name+'.png'),image.toPNG());
        assert(await query('return Object.values(r.pose).every(Number.isFinite) && !a.app.renderer.gl.getError()'),name);
    };
    const state=await query('return [r.maid?.size,!!a.outfit,r.owner,r.petCurves===r.maid?.clip("Idle").curves,!!p]');
    assert.deepEqual(state,[408,true,'idle',true,true]);
    await shot('idle');
    // Exercise the real desktop driver at subframes and mid-gesture cuts,
    // without changing the visible player's clock or its selected story.
    const {catalog}=await import('../src/character/r12-catalog.js');
    const refs=await query('return a.definition.FileReferences');
    const ids=catalog(refs).filter(i=>i.group!=='旧版对照').map(i=>i.id);
    const probe=await query(`
        const rig=new r.constructor(r.clips);
        rig.joined=true;rig.maid=r.maid;
        let ticks=0,exits=0,continuous=0,cuts=0,bad=null;
        const set=(key,v)=>{if(!Number.isFinite(v))bad=key};
        const step=(dt=1/30)=>{rig.step(rig.last+dt*1000,set,false);ticks++;};
        for(const id of ${JSON.stringify(ids)}){
            const take=rig.maid.take(id);
            const overlap=!!(rig.gesture && take.armMode);
            if(id==='clip-Idle')rig.play('Idle');
            else rig.play('Listen','cue',null,null,take);
            if(rig.outgoing)exits++;
            if(overlap){
                if(rig.cheekExit || !rig.gesture)return {id,blockedBridge:true};
                continuous++;
            }
            // Only a mechanical release can delay entry. Check it separately
            // from the body clock instead of seeking past the gesture clock.
            const limit=rig.gesture?.releasing ? 90 : rig.outgoing ? 25 : 17;
            for(let i=0;i<limit && rig.cheekExit;i++)step();
            if(rig.cheekExit||bad)return {id,bad,locked:!!rig.cheekExit};
            if(take.armMode && !rig.gesture)return {id,missedLayer:true};
            for(let i=0;i<17;i++)step();
            const target=take.seconds*.412;
            for(let i=0;i<220 && rig.t<target-.001;i++)step(Math.min(.1,target-rig.t));
            if(rig.t<target-.001)return {id,stalled:rig.t};
            step();
            if(bad)return {id,bad};
            cuts++;
        }
        return {ticks,exits,continuous,cuts};
    `);
    assert.equal(probe.cuts,state[0],JSON.stringify(probe));
    assert(probe.ticks>=probe.cuts*18 && probe.exits>0 && probe.continuous>0);
    console.log('R12_MAID_CUTS_PASS',JSON.stringify(probe));
    assert.deepEqual(await query(`
        if(!p.tap('hair','L'))return p.available();
        r.t=r.directed.seconds*.41;
        return [r.owner,r.directed.illustrated.id];
    `),['touch',171]);
    await shot('touch');
    assert.deepEqual(await query(`
        const last=r.directed;
        return [r.owner,p.tap('hair','R'),p.tap('dress'),r.directed===last];
    `),['touch',false,false,true]);
    await settled();
    assert.deepEqual(await query(`
        a.startAudioDrivenSpeech();a.setLipSyncValue(.54);
        a.writeFrame(performance.now());
        return [r.name,r.owner,!!p.active,Math.round(a.core._model.parameters.values[a.parameters.get('ParamMouthOpenY')]*100)];
    `),['Speak','speech',false,54]);
    assert.deepEqual(await query(`
        a.stopSpeaking();p.nextIdle=0;p.remaining=['daydream'];p.onIdle();
        r.t=3.5;p.update();
        return [r.owner,r.directed?.illustrated.id];
    `),['ambient',307]);
    await shot('ambient');
    await query('p.cancel();');
    await settled();
    const item=await query(`
        a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-beat',intent:'歉意反省',variant:'低头致歉',
            performance:{head:'低头',gaze:'躲闪',body:'缩肩',size:'小幅'},emotion:'sad',intensity:.7}},
            {allowExpressiveMotion:true});
        await a.facePending;
        r.t=r.directed.seconds*.46;
        return r.directed.illustrated?.id;
    `);
    assert.equal(item,126);
    await shot('126');
    assert.equal(await query(`
        a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-beat',emotion:'victory',intensity:.8}});
        await a.facePending;
        r.t=r.directed.seconds*.41;
        return r.directed.illustrated?.id;
    `),413);
    await shot('413');
    await query("a.applyPersonaSurfacePayload({surface:{source:'r12-spoken-end',interrupted:true}});");
    await settled();
    assert.deepEqual(await query('return [r.name,r.owner,!!r.directed,!!r.outgoing,!!a.waveHeart.current]'),
        ['Idle','idle',false,false,false]);
    // Use real pointer events on the painted geometry in this offscreen window.
    for(const name of ['shoes','hand']){
        const [x,y]=await query(`
            const rect=a.app.canvas.getBoundingClientRect(), scale=a.model.scale.x;
            const xy=(x,y)=>[Math.round(rect.left+rect.width/2+(x-a.intrinsic.width/2)*scale),
                Math.round(rect.top+rect.height/2+(y-a.intrinsic.height/2)*scale)];
            if('${name}'==='shoes'){
                const shoe=a.outfit.shoeAt(a.core._model.drawables.ids.indexOf('ShoeL'));
                const v=shoe.vertices,j=30*20;
                return xy(768+2560*(.75*v[j+5]+.25*v[j+10]),1280-2560*v[j+6]);
            }
            const tri=[...a.waveHeart.hands.values()].find(t=>t?.length);
            if(!tri)throw Error('missing painted hand');
            const part=tri.slice(0,60);
            return xy(...['x','y'].map(axis=>part.reduce((n,p)=>n+p[axis],0)/part.length));
        `);
        for(const type of ['mouseMove','mouseDown','mouseUp'])
            win.webContents.sendInputEvent({type,x,y,button:'left',clickCount:1});
        const limit=Date.now()+2500;
        while(Date.now()<limit && await query('return p.active?.name')!==name)await pause(45);
        assert.equal(await query('return p.active?.name'),name,'painted '+name+' at '+x+','+y);
        await query('p.cancel();');
        await settled();
        if(name==='shoes'){
            // Expose the painted hand using an interruptible ambient preview.
            // The same pose owned by a touch must not accept another click.
            assert.ok(await query(`
                if (!p.start('preview',p.lastTap.get('hair'),'ambient','L')) return false;
                r.t=r.directed.seconds*.38;
                return true;
            `));
            await settled();
        }
    }
    console.log('R12_MAID_DESKTOP_PASS',JSON.stringify({state,touch:171,ambient:307,intent:item,face:413,hits:['shoes','hand']}));
};
