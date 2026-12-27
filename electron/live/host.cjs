'use strict';
const { app, BrowserWindow, ipcMain, desktopCapturer, screen } = require('electron');
const { randomUUID } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const { Latest, infer, createConnection } = require('./director.cjs');
const budget = 10;
const modelDir = () => [process.env.AILIS_LIVE_ASR_DIR,
    path.join(app.getPath('userData'), 'ailis-live-asr'),
    path.join(process.resourcesPath, 'ailis-live-asr'),
    path.join(__dirname, '../../build-cache/ailis-live-asr')
].find(dir => dir && ['encoder.int8.onnx','decoder.onnx','joiner.int8.onnx','tokens.txt']
    .every(name => fs.existsSync(path.join(dir,name))));

function installLiveChip({ loadWindowContent, getChat, onActivity }) {
    let win, turn, opening, choices = new Map();
    const latest = new Latest();
    const channels = [];
    const state = () => ({ open: !!win && !win.isDestroyed(), sharing: !!turn });
    const update = () => {
        const chat = getChat();
        if (chat && !chat.isDestroyed() && !chat.webContents.isDestroyed())
            chat.webContents.send('ailis-live:state',state());
    };
    const owner = (e,w) => !!w && !w.isDestroyed() && e.sender === w.webContents &&
        e.senderFrame === e.sender.mainFrame;
    function handle(name, fn, from = () => win) {
        const key = 'ailis-live:' + name;
        channels.push(key);
        ipcMain.handle(key, async (event,...args) => {
            if (!owner(event,from())) throw new Error('not_allowed');
            try { return await fn(...args); }
            catch (err) {
                return { error: err.name === 'AbortError' ? 'cancelled' : 'unavailable' };
            }
        });
    }
    function end(notice) {
        const old = turn;
        turn = null;
        choices = new Map();
        latest.cancel();
        if (old) {
            clearTimeout(old.timer);
            old.connection.close();
            old.worker?.terminate();
            if (notice && state().open) win.webContents.send('ailis-live:ended',old.id,notice);
            onActivity({phase:'idle'});
        }
        update();
    }
    function valid(id) {
        return turn && id === turn.id && Date.now() < turn.until;
    }
    function size(w, expanded) {
        const area = screen.getDisplayMatching(w.getBounds()).workArea;
        const rect = w.getBounds();
        const width = expanded ? 334 : 216, height = expanded ? 378 : 93;
        w.setBounds({width,height,
            x: Math.min(area.x+area.width-width,Math.max(area.x, Math.round(rect.x+(rect.width-width)/2))),
            y: Math.min(area.y+area.height-height,Math.max(area.y,rect.y))});
    }
    async function open() {
        const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
        const w = win = new BrowserWindow({
            width:216,height:93,x:Math.round(area.x+(area.width-216)/2),y:area.y+6,
            transparent:true, backgroundColor:'#00000000', hasShadow:false, frame:false,
            title:'AILIS Live', show:false, alwaysOnTop:true, skipTaskbar:true,
            resizable:false, maximizable:false, fullscreenable:false, minimizable:false,
            webPreferences:{preload:path.join(__dirname,'preload.cjs'), sandbox:true, nodeIntegration:false,
                contextIsolation:true,partition:'ailis-live-chip',backgroundThrottling:false}
        });
        const wc = w.webContents;
        wc.setWindowOpenHandler(() => ({action:'deny'}));
        wc.on('will-navigate', e => e.preventDefault());
        const ses = wc.session;
        ses.setPermissionRequestHandler((sender,type,done,details) => {
            const display = turn?.pending && (type==='display-capture' ||
                (type==='media' && details.mediaTypes?.length===0));
            const mic = turn?.voice && type==='media' && details.mediaTypes?.length===1 &&
                details.mediaTypes[0]==='audio';
            done(Boolean(sender===wc && valid(turn?.id) && (display || mic)));
        });
        ses.setDisplayMediaRequestHandler((req,done) => {
            if (req.frame!==wc.mainFrame || !valid(turn?.id) || !turn.pending || !req.userGesture ||
                !req.videoRequested || req.audioRequested) return done({});
            turn.pending = false;
            done({video:turn.source});
        });
        wc.on('did-start-navigation',()=>{ if(win===w && (turn || choices.size)) end(); });
        wc.on('render-process-gone',()=>{ if(!w.isDestroyed()) w.destroy(); });
        w.on('closed',()=>{
            if(win!==w) return;
            win=null;
            end();
            ses.setPermissionRequestHandler(null);
            ses.setDisplayMediaRequestHandler(null);
        });
        try {
            await loadWindowContent(w,'live-chip.html');
            if (win===w && !w.isDestroyed()) { w.showInactive(); update(); }
        } catch(error) {
            if (!w.isDestroyed()) w.destroy();
            throw error;
        }
    }
    const close = () => { if (state().open) win.destroy(); };
    handle('state',state,getChat);
    handle('toggle', async () => {
        if (state().open) close();
        else if (!opening) {
            opening = open().finally(()=>{ opening=null; });
            await opening;
        }
        return state();
    }, getChat);
    handle('close',close);
    handle('expand', enlarged => size(win,enlarged===true));
    handle('list', async () => {
        if (turn) return {error:'active'};
        const current = choices = new Map();
        const list = await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0}});
        if (choices!==current || turn) return {error:'cancelled'};
        const own = new Set(BrowserWindow.getAllWindows().map(w=>w.getMediaSourceId()));
        for (const s of list) if (!own.has(s.id) && s.name) current.set(randomUUID(),s);
        return { voice: !!modelDir(), items: Array.from(current,([id,s])=>({id,name:s.name.slice(0,100)})) };
    });
    handle('begin', (key,voice) => {
        const source = choices.get(key);
        if (!source || turn || typeof voice!=='boolean') return {error:'invalid_source'};
        const dir = voice && modelDir();
        if (voice && !dir) return {error:'asr_unavailable'};
        choices.clear();
        const id=randomUUID(), until=Date.now()+180000;
        const session=turn={id,until,source,voice,pending:true,remaining:budget,connection:createConnection(),history:[],
            timer:setTimeout(()=>end('本次授权已结束'),180000)};
        if (voice) {
            const fail=()=>{ if (turn===session) end('语音识别不可用'); };
            try {
                const worker=session.worker=new Worker(path.join(__dirname,'stream-asr.cjs'),{workerData:dir});
                worker.once('error',fail);
                worker.once('exit',fail);
                worker.on('message',data=>{
                    if (!valid(id)) return;
                    if (data.ready) session.ready=true;
                    else win.webContents.send('ailis-live:words',id,data);
                });
            } catch { fail(); return {error:'asr_unavailable'}; }
        }
        void session.connection.warm();
        update();
        return {id,until,remaining:budget};
    });
    handle('ready',id=>!!(valid(id) && turn.ready));
    handle('end',id=>{ if(valid(id)) end(); });
    handle('cancel',(id,listening)=>{
        if (!valid(id)) return;
        latest.cancel();
        onActivity({phase:listening && turn.voice?'listening':'idle'});
    });
    function audio(event,id,data) {
        if (!owner(event,win) || !valid(id) || !turn.ready || !Number.isSafeInteger(data?.id) ||
            !(data.samples instanceof Float32Array) || data.samples.length>4096) return;
        turn.worker.postMessage({id:data.id,start:!!data.start,final:!!data.final,samples:data.samples});
    }
    ipcMain.on('ailis-live:audio',audio);
    handle('ask',async(id,question,frame)=>{
        if (!valid(id) || turn.pending || turn.remaining<=0 || typeof frame!=='string' ||
            frame.length>3000000 || !frame.startsWith('data:image/jpeg;base64,') ||
            typeof question!=='string' || !question.trim() || question.length>500) return {error:'invalid_turn'};
        const session=turn;
        session.remaining--;
        onActivity({phase:'thinking'});
        try {
            const {plan}=await latest.run(signal=>infer({question, frame, signal, connection:session.connection,
                history:session.history}));
            if (!valid(id)) return {error:'cancelled'};
            session.history.push({question,reply:plan.say});
            session.history=session.history.slice(-4);
            onActivity({phase:'result',text:plan.say});
            return {plan,remaining:session.remaining};
        } catch (err) {
            if (err.name!=='AbortError' && valid(id)) onActivity({phase:'idle'});
            throw err;
        }
    });
    return {dispose() {
        close();
        channels.forEach(name=>ipcMain.removeHandler(name));
        ipcMain.removeListener('ailis-live:audio',audio);
    }};
}
module.exports={installLiveChip};
