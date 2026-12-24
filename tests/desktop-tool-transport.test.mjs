import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {callDesktopLlmProvider:call}=createRequire(import.meta.url)('../electron/desktop-llm-provider.cjs');
const { isRetryableModelTransportFailure, isTerminalAgentDecisionFailure } =
    createRequire(import.meta.url)('../electron/agent-loop/runner.cjs');

const settings={provider:'ollama',baseUrl:'http://localhost:11434',model:'local'};
const tool={name:'inspect',description:'Inspect an object',parameters:{type:'object',properties:{id:{type:'string'}},required:['id']}};
const request={messages:[{role:'user',content:'Inspect the object'}],tools:[tool]};
function transport(t, respond){
    const requests=[];
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        const req={path:new URL(url).pathname,body:options.body&&JSON.parse(options.body),auth:options.headers.Authorization};
        requests.push(req);
        return respond(req,requests.length);
    });
    return requests;
}
const text=content=>Response.json({message:{role:'assistant',content},done:true});
const calls=(...args)=>Response.json({message:{role:'assistant',content:'',
    tool_calls:args.map(a=>({function:{name:'inspect',arguments:a}}))},done:true});

test('Ollama accepts tool-only messages and connects output to the native tool name', async t=>{
    const sent=transport(t,(_,i)=>i===1?calls({id:'one'},'{"id":"two"}'):text('verified'));
    const res=await call(settings,request);
    assert.equal(res.ok,true);
    assert.deepEqual(sent[0].body.tools,[{type:'function',function:tool}]);
    assert.equal(res.content,'');
    assert.equal(res.nativeToolCalls,true);
    assert.equal(new Set(res.toolCalls.map(c=>c.id)).size,2);
    assert.deepEqual(res.toolCalls.map(c=>c.arguments),[{id:'one'},{id:'two'}]);
    const again=await call(settings,{tools:[tool],input:[
        {type:'message',role:'user',content:'inspect'},
        ...res.toolCalls.flatMap(c=>[
            {type:'function_call',call_id:c.id,name:c.name,arguments:JSON.stringify(c.arguments)},
            {type:'function_call_output',call_id:c.id,output:'value-'+c.arguments.id}
        ])
    ]});
    assert.equal(again.content,'verified');
    const messages=sent[1].body.messages;
    assert.deepEqual(messages.map(m=>m.role),['user','assistant','tool','assistant','tool']);
    assert.deepEqual(messages[1].tool_calls[0].function,{name:'inspect',arguments:{id:'one'}});
    assert.deepEqual(messages[4],{role:'tool',tool_name:'inspect',content:'value-two'});
});
test('Ollama rejects an entire malformed batch and retries at most once before dispatch', async t=>{
    const sent=transport(t,(_,i)=>i===1?calls({id:'good'},'{"id"'):calls([]));
    const result=await call(settings,request);
    assert.equal(result.code,'invalid_tool_call');
    assert.equal(result.toolCalls,undefined);
    assert.equal(sent.length,2);
});
test('Ollama retries a native argument parser failure with the same offered function', async t=>{
    const sent=transport(t,(_,i)=>i===1?Response.json({error:'llama-server returned invalid tool call arguments'},{status:500}):calls({id:'fixed'}));
    const result=await call(settings,{...request,tools:[tool,{name:'other'}],toolChoice:{name:'inspect'}});
    assert.deepEqual(result.toolCalls[0].arguments,{id:'fixed'});
    assert.deepEqual(sent.map(s=>s.body.tools.map(t=>t.function.name)),[['inspect'],['inspect']]);
});
test('Ollama does not turn prose into a required action or a disabled tool into an execution', async t=>{
    const sent=transport(t,(_,i)=>i<3?text('done'):calls({id:'unexpected'}));
    const res=await call(settings,{...request,toolChoice:'required'});
    assert.equal(res.code,'tool_call_required');
    assert.equal(res.content,undefined);
    const disabled=await call(settings,{...request,toolChoice:'none'});
    assert.equal(disabled.code,'invalid_tool_call');
    assert.equal(sent.length,3);
    assert.equal(sent[2].body.tools,undefined);
});
test('managed cloud separates upstream rejection from an expired session without a personal key',async t=>{
    let token=0;
    const sent=transport(t,({path,auth})=>{
        if(path.endsWith('/session'))return Response.json({token:'test-'+(++token)});
        if(token===1)return Response.json({detail:'expired'},{status:401});
        assert.equal(auth,'Bearer test-2');
        return Response.json({detail:'AILIS Cloud 上游返回 HTTP 401。'},{status:502});
    });
    const result=await call({provider:'ailis-cloud',model:'ailis-cloud',baseUrl:'https://test.invalid/api/llm/v1'},{messages:request.messages});
    assert.equal(result.code,'cloud_upstream_auth');
    assert.equal(isRetryableModelTransportFailure(result), false);
    assert.equal(isRetryableModelTransportFailure({ status: 502, code: 'provider_error' }), true);
    assert.equal(isTerminalAgentDecisionFailure({ providerFailure: true, status: result.code, httpStatus: 502 }), true);
    assert.match(result.error,/无需填写个人 API Key/);
    assert.equal(sent.length,4);
});
test('a rejected refreshed cloud session is discarded and never replayed in a loop',async t=>{
    let token=0;
    const sent=transport(t,({path})=>path.endsWith('/session')
        ? Response.json({token:'test-'+(++token)}) : Response.json({detail:'expired'},{status:401}));
    const settings={provider:'ailis-cloud',model:'ailis-cloud',baseUrl:'https://expired.invalid/api/llm/v1'};
    for(let i=1;i<=2;i++){
        const result=await call(settings,{messages:request.messages});
        assert.equal(result.code,'cloud_session_rejected');
        assert.equal(token,2*i);
        assert.equal(sent.length,4*i);
    }
});

test('tool-incompatible Ollama models can chat but cannot fall back on a required call', async t => {
    const sent = transport(t, req => req.body.tools
        ? Response.json({ error: 'stub does not support tools' }, { status: 400 }) : text('hello'));
    const chat = await call(settings, request);
    assert.equal(chat.content, 'hello');
    assert.equal(sent[1].body.tools, undefined);
    const required = await call(settings, { ...request, toolChoice: 'required' });
    assert.equal(required.code, 'ollama_tools_unsupported');
    assert.equal(sent.length, 3);
});

test('concurrent rejections of the same expired cloud session share a refresh', async t => {
    let sessions = 0;
    const sent = transport(t, ({ path, auth }) => {
        if (path.endsWith('/session')) return Response.json({ token: 'token-' + ++sessions });
        if (auth === 'Bearer token-1') return Response.json({ detail: 'expired' }, { status: 401 });
        return Response.json({ choices: [{ message: { role: 'assistant', content: 'ok' } }] });
    });
    const config = { provider: 'ailis-cloud', baseUrl: 'https://parallel.invalid/api/llm/v1', model: 'ailis-cloud' };
    const replies = await Promise.all([1, 2].map(() => call(config, { messages: request.messages })));
    assert.ok(replies.every(r => r.ok));
    assert.equal(sessions, 2);
    assert.equal(sent.filter(s => s.auth === 'Bearer token-2').length, 2);
});

test('a truncated call cannot be replaced by an unverified success during repair', async t => {
    const sent = transport(t, (_, n) => n === 1 ? Response.json({
        message: { tool_calls: [{ function: { name: 'inspect', arguments: { id: 'x' } } }] },
        done_reason: 'length'
    }) : text('success'));
    const result = await call(settings, request);
    assert.equal(result.code, 'tool_call_required');
    assert.equal(sent.length, 2);
});

test('an empty tool output still closes the matching Ollama call', async t => {
    const sent = transport(t, () => text('done'));
    await call(settings, { ...request, messages: [...request.messages,
        { role: 'assistant', tool_calls: [{ id: 'one', function: { name: 'inspect', arguments: { id: 'x' } } }] },
        { role: 'tool', tool_call_id: 'one', content: '' }
    ] });
    assert.deepEqual(sent[0].body.messages.at(-1), { role: 'tool', content: '', tool_name: 'inspect' });
});
