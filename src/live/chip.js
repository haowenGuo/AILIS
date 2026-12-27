import {FrameGate, SpeechGate, track} from './signals.js';
import tapURL from './pcm.js?url&no-inline';
const api = window.chip;
const $ = id => document.getElementById(id);
const now = () => performance.now();
const status = text => { $('state').textContent = text; };
let session, expanded=false, epoch=0, loaded=false;
const terms = $('info').textContent;
function pin(point,estimate=false) {
    $('pin').hidden = !point;
    if (!point) return;
    $('pin').classList.toggle('estimate',estimate);
    $('pin').style.left=point[0]/10+'%';
    $('pin').style.top=point[1]/10+'%';
}
async function list() {
    const n=++epoch;
    $('begin').disabled=true;
    $('sources').replaceChildren(new Option('正在读取窗口…',''));
    const result=await api.list();
    if (n!==epoch || session) return;
    loaded=!result.error;
    $('sources').replaceChildren(new Option(result.items?.length?'选择要共享的窗口':'暂无窗口，请刷新',''));
    for (const item of result.items||[]) $('sources').add(new Option(item.name,item.id));
    $('mic').disabled=!result.voice;
    $('mic').checked=false;
    $('voice-label').textContent=result.voice?'同时开麦，开口即可打断':'本机未安装实时语音模型';
    $('info').textContent=terms;
}
function expand(value) {
    expanded=value;
    $('expand').setAttribute('aria-expanded',String(value));
    $('expand').title=value?'收起':'展开 AILIS Live';
    $('details').hidden=!value;
    void api.expand(value);
    if (value && !loaded && !session) void list();
}
function validate() {
    $('begin').disabled=!!session || !$('sources').value || !$('goal').value.trim();
}
class Session {
    gate=new FrameGate();
    voiceId=0;
    token=0;
    lastStart=-Infinity;
    get alive(){ return session===this; }
    async start() {
        this.goal=$('goal').value.trim();
        this.voice=$('mic').checked;
        const grant=await api.begin($('sources').value,this.voice);
        if (!this.alive) {if (grant.id) void api.end(grant.id);return;}
        if (!grant.id) return this.finish('请重新选择窗口');
        Object.assign(this,grant);
        await this.share();
        if (!this.alive) return;
        if (this.voice) await this.listen();
        if (!this.alive) return;
        $('start').hidden=true;
        $('active').hidden=false;
        $('reply').textContent=this.goal;
        document.body.classList.add('sharing');
        this.ready=true;
        this.timer=setInterval(()=>this.tick(),150);
        status('等待画面');
        expand(false);
        this.tick();
    }
    cancel(listening=false) {
        this.token++;
        this.running=false;
        this.anchor=null;
        pin(null);
        if (this.id) void api.cancel(this.id,listening);
    }
    async share() {
        const screen=await navigator.mediaDevices.getDisplayMedia({audio:false,video:{frameRate:{max:6}}});
        if (!this.alive) return screen.getTracks().forEach(t=>t.stop());
        this.screen=screen;
        const track=screen.getVideoTracks()[0];
        track.onended=()=>this.finish('窗口共享已结束');
        track.onmute=()=>this.finish('窗口画面不可用');
        const v=this.video=document.createElement('video');
        v.muted=true;
        v.srcObject=screen;
        const tiny=document.createElement('canvas');
        tiny.width=256;
        tiny.height=144;
        this.small=tiny.getContext('2d',{willReadFrequently:true});
        await v.play();
        if (!this.alive) return;
        this.auto=true;
        this.lastFrame=now();
        const observe=()=>{
            if (!this.alive) return;
            if (now()-this.lastFrame>120 && v.videoWidth>0 && v.videoHeight>0) {
                this.lastFrame=now();
                this.observe(v);
            }
            this.callback=v.requestVideoFrameCallback(observe);
        };
        this.callback=v.requestVideoFrameCallback(observe);
        // A static source may not produce another video frame. Sample the
        // displayed frame too; no new network call unless its content changes.
        this.poll=setInterval(()=>{
            if (this.alive && v.readyState>=2 && now()-this.lastFrame>200) this.observe(v);
        },180);
    }
    observe(v) {
        const w=v.videoWidth,h=v.videoHeight;
        if (!w || !h) return;
        this.small.drawImage(v,0,0,256,144);
        const pixels=this.small.getImageData(0,0,256,144).data;
        const event=this.gate.sample(pixels,w+'x'+h,now());
        if (event==='changed') {
            $('pin').hidden=true;
            if (this.running) {
                this.cancel();
                status('画面有变化');
                this.auto=true;
            }
            return;
        }
        if (event!=='stable' && event!=='restored') return;
        if (event==='stable') {
            const canvas=document.createElement('canvas');
            const factor=Math.min(1,1280/w,960/h);
            canvas.width=Math.max(1,Math.round(w*factor));
            canvas.height=Math.max(1,Math.round(h*factor));
            canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);
            this.frame=canvas.toDataURL('image/jpeg',.82);
            $('preview').src=this.frame;
            $('pin').hidden=true;
            this.auto=true;
        }
        if (!this.busyVoice && !this.manualPause) {
            const point=track(this.anchor,pixels,this.gate.size);
            if (point) {
                pin(point,true);
            }
        }
        this.tick();
    }
    tick() {
        if (!this.alive || !this.ready) return;
        const sec=Math.ceil((this.until-Date.now())/1000);
        if (sec<=0) return this.finish('本次授权已结束');
        $('limit').textContent=sec+' 秒 · 剩 '+this.remaining+' 次';
        if (this.running || this.busyVoice || this.manualPause || !this.frame || this.gate.dirty) return;
        if (!this.remaining) return this.finish('本次额度已用完');
        if (!this.pending && (!this.auto || now()-this.lastStart<3000)) return;
        if (this.pending) this.goal=this.pending;
        this.auto=false;
        this.pending='';
        this.running=true;
        this.lastStart=now();
        status('正在看…');
        const token=++this.token;
        this.remaining--;
        api.ask(this.id,this.goal,this.frame).then(({plan,error})=>{
            if (!this.alive || token!==this.token) return;
            this.running=false;
            if (!plan || error) return this.finish('请求失败，请检查 Astra 登录或连接');
            this.anchor=plan.point?{point:plan.point,pixels:this.gate.stable,size:this.gate.stableSize}:null;
            pin(plan.point);
            $('reply').textContent=plan.say;
            status(this.voice?'正在听 · 观察中':'观察中');
            if (!this.remaining) this.finish('已完成 10 次，已停止共享',plan.say);
        }).catch(()=>{if (token===this.token) this.finish('连接中断');});
    }
    async listen() {
        status('准备语音…');
        const start=now();
        while (this.alive && !(await api.ready(this.id))) {
            if (now()-start>12000) throw new Error('asr_timeout');
            await new Promise(r=>setTimeout(r,80));
        }
        if (!this.alive) return;
        const sound=await navigator.mediaDevices.getUserMedia({audio:{
            channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true
        },video:false});
        if (!this.alive) return sound.getTracks().forEach(t=>t.stop());
        this.sound=sound;
        sound.getAudioTracks()[0].onended=()=>this.finish('麦克风已断开');
        const context=this.context=new AudioContext({sampleRate:16000});
        await context.audioWorklet.addModule(tapURL);
        if (!this.alive) return;
        this.input=context.createMediaStreamSource(sound);
        this.tap=new AudioWorkletNode(context,'input-tap');
        this.speech=new SpeechGate((event,data)=>this.audio(event,data));
        this.tap.port.onmessage=e=>{
            if (this.alive && this.ready && !this.manualPause) {
                this.speech.push(e.data);
            }
        };
        this.tap.onprocessorerror=()=>this.finish('语音输入异常，已结束');
        this.input.connect(this.tap).connect(context.destination);
        await context.resume();
    }
    audio(event,samples) {
        if (event==='noise' || event==='overflow') {
            this.busyVoice=false;
            this.cancel();
            status(event==='noise'?'正在听':'请分句说');
            return;
        }
        if (event==='speech') {
            this.busyVoice=true;
            this.pending='';
            this.auto=false;
            this.voiceId++;
            this.cancel(true);
            status('正在听…');
        }
        if (event==='utterance') status('识别中…');
        api.audio(this.id,{id:this.voiceId,samples,start:event==='speech',final:event==='utterance'});
    }
    words({id,text,final}) {
        if (!this.busyVoice || this.voiceId!==id) return;
        if (text) $('reply').textContent=text;
        if (!final) return;
        this.busyVoice=false;
        if (!text) { this.cancel(); status('请再说一次'); return; }
        this.pending=text;
        this.tick();
    }
    finish(reason,answer='') {
        if (!this.alive) return;
        session=null;
        loaded=false;
        clearInterval(this.timer);
        clearInterval(this.poll);
        if (this.callback) this.video.cancelVideoFrameCallback(this.callback);
        this.input?.disconnect();
        this.tap?.disconnect();
        this.tap?.port.close();
        this.context?.close();
        for (const stream of [this.screen,this.sound]) stream?.getTracks().forEach(t=>t.stop());
        if (this.video) this.video.srcObject=null;
        if (this.id) void api.end(this.id);
        document.body.classList.remove('sharing');
        $('goal').value=$('correction').value='';
        $('mic').checked=false;
        $('sources').replaceChildren(new Option('请刷新窗口列表',''));
        $('preview').removeAttribute('src');
        $('reply').textContent='';
        $('active').hidden=true;
        $('start').hidden=false;
        $('limit').textContent='已停止共享';
        $('begin').disabled=true;
        $('info').textContent=answer || terms;
        status(reason);
    }
}
api.onWords((id,data)=>{ if (session?.id===id) session.words(data); });
api.onEnd((id,msg)=>{ if (session?.id===id) session.finish(msg); });
$('expand').onclick=()=>expand(!expanded);
$('stop').onclick=()=>{ session?.finish('已停止'); void api.close(); };
$('refresh').onclick=list;
$('sources').onchange=validate;
$('goal').oninput=validate;
$('start').onsubmit=async e=>{
    e.preventDefault();
    if (session || $('begin').disabled) return;
    status('连接中…');
    const s=session=new Session();
    $('begin').disabled=true;
    $('refresh').disabled=$('mic').disabled=$('sources').disabled=$('goal').disabled=true;
    try { await s.start(); }
    catch { s.finish('共享失败，请重新选择'); }
    finally { $('refresh').disabled=$('mic').disabled=$('sources').disabled=$('goal').disabled=false; }
};
$('correction').oninput=()=>{
    if (!session) return;
    session.cancel();
    session.busyVoice=false;
    session.auto=false;
    session.pending='';
    session.speech?.reset();
    session.manualPause=!!$('correction').value;
    status(session.manualPause?'正在输入':'观察中');
};
$('active').onsubmit=e=>{
    e.preventDefault();
    if (!session || !$('correction').value.trim()) return;
    session.pending=$('correction').value.trim();
    $('correction').value='';
    session.manualPause=false;
    session.tick();
};
addEventListener('keydown',e=>{ if (e.key==='Escape') $('stop').click(); });
addEventListener('pagehide',()=>session?.finish('已停止'));
