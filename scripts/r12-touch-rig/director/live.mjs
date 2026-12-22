// Explicit, loopback-only opt-in; no credentials, model names, shell commands,
// voice commands or upstream URLs are accepted from the browser.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {direct,TrialError} from './direction.mjs';

export function synthesize(lines,signal){
    signal.throwIfAborted();
    const script=fileURLToPath(new URL('./voice.ps1',import.meta.url));
    const powershell=join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
    return new Promise((resolve,reject)=>{
        const child=spawn(powershell,['-NoProfile','-NonInteractive','-File',script],
            {windowsHide:true,signal,timeout:20000,stdio:['pipe','pipe','ignore']});
        let result='';
        child.once('error',reject);
        child.stdin.on('error',reject);
        child.stdout.setEncoding('ascii');
        child.stdout.on('data',chunk=>{
            result+=chunk;
            if(result.length>16000000)child.kill();
        });
        child.once('close',code=>{
            const wav=result.trim().split(/\r?\n/);
            if(code!==0||wav.length!==lines.length||!wav.every(s=>s.startsWith('UklGR')&&s.length>100))
                return reject(new Error('Speech synthesis failed'));
            resolve(wav);
        });
        child.stdin.end(Buffer.from(JSON.stringify(lines)).toString('base64'));
    });
}

export function makeLiveHandler(host,{generate=direct,voice=synthesize}={}){
    let busy=false,last=0;
    return async (req,res)=>{
        const send=(code,data)=>{if(!res.destroyed)res.writeHead(code,{'Content-Type':'application/json;charset=utf-8'}).end(JSON.stringify(data))};
        if(req.method!=='POST'||req.headers.host!==host||req.headers.origin!=='http://'+host||
            req.headers['sec-fetch-site']!=='same-origin'||req.headers['content-type']!=='application/json'||
            req.headers['x-ailis-trial']!=='1')
            return send(403,{error:'仅允许本机试演页提交。'});
        if(busy||Date.now()-last<1400)return send(429,{error:'已有请求进行中，请稍后再试。'});
        const size=Number(req.headers['content-length']);
        if(!Number.isInteger(size)||size<1||size>5600)return send(400,{error:'输入长度无效。'});
        const abort=new AbortController();
        res.on('close',()=>abort.abort());
        busy=true;
        try{
            const chunks=[];
            for await(const chunk of req)chunks.push(chunk);
            let input;
            try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{}
            if(!input || typeof input!=='object'||Object.keys(input).some(k=>!['mode','text'].includes(k)))
                return send(400,{error:'请检查输入格式。'});
            last=Date.now();
            const plan=await generate(input,abort.signal);
            const modelMs=Date.now()-last;
            let audio;
            try{audio=await voice(plan.beats.map(b=>b.text),abort.signal)}
            catch{throw new TrialError(503,'本地 Windows 语音合成失败，本次未播放。')}
            send(200,{...plan,modelMs,audio});
        }catch(e){
            if(e instanceof TrialError)send(e.status,{error:e.message});
            else send(502,{error:'试演未完成，请检查直连网络和本机语音。'});
        }finally{busy=false}
    };
}
