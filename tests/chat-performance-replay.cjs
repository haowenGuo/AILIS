// Replay on the built chat page, real Electron IPC, synthetic records. No model or user profile.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const { AILISTaskInteraction } = require(path.join(root, 'electron/ailis-task-interaction.cjs'));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ailis-chat-budget-'));
app.setPath('userData', path.join(scratch, 'profile'));
app.disableHardwareAcceleration();
const count = Number(process.argv[3] || 600);
const streamSteps = Number(process.env.AILIS_REPLAY_STEPS || 80);
const linkStress = process.env.AILIS_REPLAY_LINKS === '1';
const codeStress = process.env.AILIS_REPLAY_LINKS === 'code';
const sessionId = 'replay';
const host = new AILISTaskInteraction({ rootDir: scratch, gateway: new EventEmitter() });
const state = host.load(sessionId);
const add = event => host.reduce(state, { ...event, sessionId, seq: state.seq + 1 });
const sample = '前面检查的逻辑和结果如下。 **下一步** 先测响应，然后对比。\n\n- 记录环境与耗时\n- 再次检查结果\n\n'.repeat(3);
if (count === 43) {
    add({type:'run.add',run:{id:'r0',kind:'history',status:'completed',
        items:Array.from({length:95},(_,i)=>({id:'old'+i,kind:i%2?'user':'assistant',text:i === 0 ? '**最早记录**' : sample,status:i%2?'included':'final'}))}});
}
for (let i = state.runs.length; i < count; i++) {
    add({ type: 'run.add', run: { id: 'r' + i, status: 'completed', items: [
        { id: 'u' + i, kind: 'user', status: 'included', text: i === 0 ? '最早记录' : '测试第' + i + '条' },
        { id: 't' + i, kind: 'tool', status: 'completed', text: 'data'.repeat(220) },
        { id: 'a' + i, kind: 'assistant', status: 'final', text: sample }
    ] } });
}
add({ type: 'run.add', run: { id: 'live', status: 'running', items: [{id:'q', kind:'user', text:'继续'}] } });
// run.add replays the durable event; live ownership is normally set by drain().
host.active.set(sessionId, { id: 'live' });
let lastBytes;
const times = [];
ipcMain.on('ailis:get-preferences-sync', event => { event.returnValue = {
    uiLanguage:'zh-CN', recognitionMode:'manual', speechMode:'off', taskInteractionEnabled:true
}; });
ipcMain.handle('ailis:get-current-window-state', () => ({isMaximized:false}));
ipcMain.handle('ailis-live:state', () => ({sharing:false}));
ipcMain.handle('ailis:chatgpt-plan', () => ({connected:false}));
ipcMain.handle('ailis:get-preferences', () => ({recognitionMode:'manual',speechMode:'off'}));
ipcMain.handle('ailis:self-ready', () => ({ok:true}));
ipcMain.handle('ailis:task-current-session', () => ({sessionId}));
ipcMain.handle('ailis:task-snapshot', (_event, p) => {
    const start = performance.now();
    const result = host.snapshotForIPC(p.sessionId, p.since, undefined, p.incremental === true);
    times.push(performance.now() - start);
    // Only measure the last reply. The synchronous IPC projection borrows
    // host records; retaining it would report the final size for every step.
    if (result.seq === count + 1 + streamSteps) lastBytes = Buffer.byteLength(JSON.stringify(result));
    return result;
});
const percentile = (arr, q=.5) => Number([...arr].sort((a,b)=>a-b)[Math.ceil(arr.length*q)-1].toFixed(3));
app.whenReady().then(async () => {
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true}));
    const makeWindow = () => new BrowserWindow({ show:false, width:720, height:820, webPreferences: {
        preload: path.join(root, 'electron/preload.cjs'), backgroundThrottling:false, sandbox:true, offscreen:true
    } });
    const w = makeWindow();
    const peer = process.env.AILIS_REPLAY_PEER ? makeWindow() : null;
    const peerSteps = [], pairs = [];
    const js = code => w.webContents.executeJavaScript(code);
    const started = performance.now();
    await w.loadFile(path.join(process.argv[4] ? path.resolve(process.argv[4]) : path.join(root, 'dist'), 'chat.html'));
    await js(`new Promise((resolve,reject) => {const check=()=>document.querySelector('.task-run[data-run-id="live"]')?resolve(true):setTimeout(check,15);check();setTimeout(()=>reject(Error('initial load timeout')),20000)})`);
    if (peer) {
        await peer.loadFile(path.resolve(process.env.AILIS_REPLAY_PEER,'chat.html'));
        await peer.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
            const poll=()=>document.querySelector('.task-run[data-run-id="live"]')?resolve(true):setTimeout(poll,15);
            poll(); setTimeout(()=>reject(Error('peer not ready')),20000);
        })`);
    }
    const mounted = await js("document.querySelectorAll('.task-run').length");
    // Diagnostic switches are scoped to this offscreen replay only.
    const variants = {
        fixedRows: '.task-run{flex:none!important}',
        fixedAnswer: '.task-run .task-answer{width:100%}',
        isolate: '.task-run .task-answer{contain:layout style}',
        fixedBoth: '.task-run{flex:none!important}.task-run .task-answer{width:100%}'
    };
    const variant = variants[process.env.AILIS_REPLAY_LAYOUT];
    if (variant) await w.webContents.insertCSS(variant);
    const first = await js("document.querySelector('#message-list').scrollHeight");
    const initialMs = Math.round(performance.now()-started);
    const selection = await js(`Array.from({length:60},()=>{
        const start=performance.now();
        document.dispatchEvent(new Event('selectionchange'));
        return performance.now()-start;
    })`);
    const steps = [], beforeLayout = [], layout = [];
    times.length=0;
    const watch = `window.controlChanges = 0; new MutationObserver(entries => {
        window.controlChanges += entries.filter(e => !document.querySelector('#message-list').contains(e.target)).length;
    }).observe(document.body, {subtree:true, childList:true, attributes:true}); true`;
    await js(watch);
    if (peer) await peer.webContents.executeJavaScript(watch);
    const prefix = codeStress ? '```javascript\n' + 'const x = "流式代码示例";\n'.repeat(300)
        : linkStress ? '[资料](https://example.org/) 和 `a[0]`，见 [补充][ref]。\n\n' + sample.repeat(22)
        : process.env.AILIS_REPLAY_LINKS === 'plain' ? '资料与补充。\n\n' + sample.repeat(22) : '';
    for (let i = 0; i < streamSteps; i++) {
        add({type:'draft.delta',runId:'live',streamId:'s',delta:(i ? '' : prefix)+'继续'+i+'。'});
        const measure = win => win.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
            const list=document.querySelector('#message-list'), t=performance.now();
            const observer=new MutationObserver(()=>{
                if(list.dataset.taskSeq!=='${state.seq}')return;
                observer.disconnect();
                clearTimeout(timer);
                const dirty = performance.now();
                void list.scrollHeight;
                const end = performance.now();
                resolve([end - t, dirty - t, end - dirty]);
            });
            observer.observe(list,{attributes:true,attributeFilter:['data-task-seq']});
            const timer = setTimeout(()=>reject(Error('update timeout')),5000);
            window.dispatchEvent(new Event('focus'));
        })`);
        // Alternate which renderer receives the exact same update first.
        if (peer && i%2) peerSteps.push((await measure(peer))[0]);
        const parts = await measure(w);
        if (peer && !(i%2)) peerSteps.push((await measure(peer))[0]);
        if (peer) pairs.push(parts[0]-peerSteps[i]);
        steps.push(parts[0]); beforeLayout.push(parts[1]); layout.push(parts[2]);
        if (i === 0) await js("window.replayHead=document.querySelector('.task-run:last-child .task-answer').firstChild; true");
    }
    const retained = await js("window.replayHead===document.querySelector('.task-run:last-child .task-answer').firstChild");
    const bounds = await js("Array.from(document.querySelectorAll('.task-run:last-child .task-answer, .task-run:nth-last-child(2) .task-answer'),e=>[e.offsetWidth,e.offsetHeight])");
    if (peer) {
        const state = await peer.webContents.executeJavaScript(`({
            text:document.querySelector('.task-run:last-child .task-answer').textContent,
            controls:window.controlChanges,
            bounds:Array.from(document.querySelectorAll('.task-run:last-child .task-answer, .task-run:nth-last-child(2) .task-answer'),e=>[e.offsetWidth,e.offsetHeight])
        })`);
        assert.equal(state.text, await js("document.querySelector('.task-run:last-child .task-answer').textContent"));
        assert.deepEqual(state.bounds,bounds);
        console.log('PAIRED',JSON.stringify({
            median:[percentile(peerSteps),percentile(steps)],
            p95:[percentile(peerSteps,.95),percentile(steps,.95)],
            medianDelta:percentile(pairs),controls:[state.controls,await js('window.controlChanges')],
            overFrame:[peerSteps,steps].map(arr=>arr.filter(ms=>ms>1000/60).length)
        }));
        peer.destroy();
    }
    const last = '继续' + (streamSteps - 1) + '。';
    assert.equal(await js(`document.querySelector('.task-run:last-child .task-answer').textContent.includes('${last}')`),true);
    console.log('REPLAY', JSON.stringify({count,initialMs,mounted,height:first,selectionMs:percentile(selection),selectionP95:percentile(selection,.95),
        hostPrepareMs:percentile(times),lastIpcBytes:lastBytes,streamSteps,linkStress,retained,codeStress,
        controlChanges: await js('window.controlChanges'),
        bounds,beforeLayoutMs:percentile(beforeLayout),layoutMs:percentile(layout),
        beforeLayoutP95:percentile(beforeLayout,.95),layoutP95:percentile(layout,.95),
        updateMs:percentile(steps),updateP95:percentile(steps,.95),overFrame:steps.filter(ms=>ms>1000/60).length}));
    if (codeStress && process.env.AILIS_EXPECT_CODE_REUSE === '1') assert.ok(retained, 'code node remounted');
    const input = await js(`(()=>{
        const box = document.getElementById('message-input');
        const edit = text => { box.value=text; box.dispatchEvent(new Event('input')); };
        const height = text => {edit(text);return box.offsetHeight;};
        const sizes = [height('测试'),height('一行\\n'.repeat(20)),height('')];
        const t=performance.now();
        for(let i=1;i<=100;i++) edit('输入'.repeat(i));
        const burstMs=performance.now()-t;
        edit('');
        return {sizes,burstMs};
    })()`);
    console.log('INPUT',JSON.stringify(input));
    assert.ok(input.sizes[1] > input.sizes[0] && input.sizes[1] <= 160 && input.sizes[2] === input.sizes[0]);
    await js(`getSelection().selectAllChildren(document.querySelector('.task-run:last-child .task-answer'))`);
    add({type:'draft.delta',runId:'live',streamId:'s',delta:'末尾'+(linkStress ? '\n\n[ref]: https://example.org/late' : '')});
    await js(`new Promise(resolve=>{
        const list=document.querySelector('#message-list');
        const watcher=new MutationObserver(()=>{ if(list.dataset.taskSeq==='${state.seq}') {watcher.disconnect();resolve(true);} });
        watcher.observe(list,{attributes:true}); window.dispatchEvent(new Event('focus'));
    })`);
    assert.equal(await js(`getSelection().toString().includes('${last}') && !getSelection().toString().includes('末尾')`),true);
    await js("getSelection().removeAllRanges(); document.dispatchEvent(new Event('selectionchange'))");
    assert.equal(await js("document.querySelector('.task-run:last-child .task-answer').textContent.includes('末尾')"),true);
    if (codeStress) {
        // Don't touch the user's clipboard; exercise the actual copy handler.
        const copied = await js(`(()=>{
            let copy;
            Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>{copy=t;}}});
            const block=document.querySelector('.task-run:last-child .markdown-code-block');
            block.querySelector('button').click();
            return copy===block.querySelector('code').textContent && copy.includes('末尾');
        })()`);
        assert.equal(copied,true);
        add({type:'draft.delta',runId:'live',streamId:'s',delta:'\n```\n\n```html\n<p>检查</p>\n```'});
        await js(`new Promise(resolve=>{
            const list=document.querySelector('#message-list');
            const watcher=new MutationObserver(()=>{ if(list.dataset.taskSeq==='${state.seq}') {watcher.disconnect();resolve(true);} });
            watcher.observe(list,{attributes:true}); window.dispatchEvent(new Event('focus'));
        })`);
        assert.equal(await js(`(()=>{
            const blocks=document.querySelectorAll('.task-run:last-child .markdown-code-block');
            if (blocks.length!==2 || !blocks[0].querySelector('code').textContent.includes('末尾')) return false;
            blocks[1].querySelectorAll('button')[1].click();
            return !!blocks[1].querySelector('.markdown-html-panel');
        })()`),true);
    }
    if (linkStress) {
        assert.equal(await js("document.querySelector('.task-run:last-child .task-answer').textContent.includes('[ref]')"),false);
        assert.equal(await js("document.querySelector('.task-run:last-child .task-answer a:last-of-type[href=\"https://example.org/late\"]')?.textContent"),'补充');
        if (process.env.AILIS_EXPECT_REUSE === '1') assert.ok(retained, 'unchanged head must not be remounted');
    }
    if (mounted < count + 1) {
        const shift = await js(`(()=>{
            const list=document.querySelector('#message-list'), anchor=list.firstElementChild;
            list.scrollTop=50;
            const top=anchor.getBoundingClientRect().top;
            list.dispatchEvent(new Event('scroll'));
            return [Math.abs(anchor.getBoundingClientRect().top - top), list.children.length];
        })()`);
        assert.ok(shift[0] < 2 && shift[1] > mounted,JSON.stringify(shift));
    }
    assert.ok(lastBytes > 0 && lastBytes < 500, 'Expected a draft delta: ' + lastBytes);
    const beforeFind = await js("document.querySelectorAll('.task-run').length");
    await js("document.querySelector('#search-chat-btn').click()");
    assert.equal(await js("document.querySelectorAll('.task-run').length"), beforeFind);
    const found = await js(`new Promise((resolve,reject)=>{
        const input=document.querySelector('#chat-search-input');
        input.value='测试'; input.dispatchEvent(new Event('input'));
        input.value='最早记录'; input.dispatchEvent(new Event('input'));
        const poll=()=>{
            const ids=Array.from(document.querySelectorAll('.task-run'), e => e.dataset.runId);
            if(ids[0]==='r0' && document.querySelector('#chat-search-count').textContent==='1 / 1')
                return resolve({rows:ids.length,unique:new Set(ids).size});
            setTimeout(poll,20);
        };
        poll(); setTimeout(()=>reject(Error('history search timeout')),4000);
    })`);
    assert.equal(found.rows, found.unique);
    if (count >= 100) assert.ok(found.rows < count);
    console.log('HISTORY_OK', JSON.stringify(found));
    host.dispose(); w.destroy(); app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
