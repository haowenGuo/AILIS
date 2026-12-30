'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const appRequire = process.env.AILIS_TEST_ASAR
    ? require('node:module').createRequire(require('node:path').join(process.env.AILIS_TEST_ASAR, 'package.json'))
    : require('node:module').createRequire(require('node:path').resolve(__dirname, '../package.json'));
const { ASTRA, createPlan } = appRequire('./electron/chatgpt-plan.cjs');
const { listToolContracts } = appRequire('./electron/ailis-tool-contracts.cjs');
const { codexNativeToolSpecs, normalizeBridgeToolCalls } = appRequire('./electron/codex-model-bridge.cjs');
const { sanitizeProviderDetails } = appRequire('./electron/ailis-provider-diagnostics.cjs');
const settings = {provider:'ailis-cloud', model:ASTRA};
const messages = [{role:'user',content:'private user text'}];
let respond;
const plan = createPlan({
    read: () => ({host:'fixture', accounts:[], client:'fixture', model:{id:ASTRA},
        tokens:{expires:Date.now()+3600000, access:'fixture-secret'}}),
    request: (url, init) => {
        assert.equal(url, 'https://api.openai.com/v1/responses');
        assert.ok(init.headers['X-Client-Request-Id']);
        return respond(JSON.parse(init.body), init.headers['X-Client-Request-Id']);
    }
});
// A separate test process: use the real plan, intercept only its network dependency.
appRequire('./electron/chatgpt-desktop.cjs').getDesktopPlan = () => plan;
const { callDesktopLlmProvider } = appRequire('./electron/desktop-llm-provider.cjs');
const stream = event => new Response('data: '+JSON.stringify(event)+'\n\n',
    {headers:{'x-request-id':'req_test-123'}});
const success = output => stream({type:'response.completed',response:{model:ASTRA,output}});

function checkStrict(schema) {
    if (schema.type === 'object') {
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(schema.required, Object.keys(schema.properties));
        Object.values(schema.properties).forEach(checkStrict);
    }
    schema.anyOf?.forEach(checkStrict);
    if (schema.items) checkStrict(schema.items);
}

test('all registered tool schemas survive the desktop wire adapter and match bridge functions', async () => {
    const tools = listToolContracts().map(t => ({name:t.id, parameters:t.schema, strict:true}));
    const original = structuredClone(tools);
    const expected = codexNativeToolSpecs(tools);
    let body;
    respond = request => {
        body = request;
        return success([{type:'message',content:[{type:'output_text',text:'ok'}]}]);
    };
    const result = await callDesktopLlmProvider(settings,{messages,tools});
    assert.equal(result.ok,true);
    const sent = body.tools[0].tools;
    assert.equal(sent.length,tools.length);
    for (const [index,tool] of sent.entries()) {
        assert.equal(tool.strict,true);
        assert.equal(tool.parameters.type,'object');
        checkStrict(tool.parameters);
        if (expected[index].type === 'function') assert.deepEqual(tool.parameters,expected[index].parameters);
    }
    const search = sent.find(t=>t.name === 'tool_search').parameters;
    assert.deepEqual(search.required,['query','limit']);
    assert.equal(search.properties.limit.anyOf.filter(s=>s.type === 'null').length,1);
    assert.deepEqual(tools, original);
});

test('strict optional nulls round trip; do not discard false, 0, arrays or explicit null', async () => {
    const row = {type:'object',properties:{note:{type:'string'},count:{type:'integer'},
        empty:{type:'array',items:{type:'string'}},active:{type:'boolean'},value:{type:['string','null']}},
        required:['value']};
    const tool = {type:'function',function:{name:'lookup', strict:true,
        parameters:{type:'object',properties:{rows:{type:'array',items:row}},required:['rows']}}};
    const loose = {name:'loose',strict:false,parameters:row};
    const input = {rows:[{note:null,count:0,empty:[],active:false,value:null}]};
    const call = {type:'function_call',name:'lookup',call_id:'test',arguments:JSON.stringify(input)};
    let body;
    respond = request => { body = request; return success([call]); };
    const result = await callDesktopLlmProvider(settings,{messages,tools:[tool,loose]});
    checkStrict(body.tools[0].tools[0].parameters);
    assert.deepEqual(body.tools[0].tools[1].parameters,row);
    assert.equal(body.tools[0].tools[1].strict,false);
    const expected = {rows:[{count:0,empty:[],active:false,value:null}]};
    assert.deepEqual(result.toolCalls[0].arguments,expected);
    assert.deepEqual(normalizeBridgeToolCalls([call],{tools:[tool]})[0].arguments,expected);
});

test('desktop failures keep status, safe upstream metadata and distinct client/server IDs',async () => {
    const param = 'tools[0].tools[3].parameters';
    const secret = 'Bearer fixture-secret private user text sk-example-secret';
    const invalid = {code:'invalid_function_parameters',type:'invalid_request_error',param,message:secret};
    for (const [reply, expected, pattern] of [
        [()=>stream({type:'error',error:invalid}),{event:'error',code:invalid.code,param,errorType:invalid.type},/参数/],
        [()=>stream({type:'error',...invalid,type:'error'}),{event:'error',code:invalid.code,param},/参数/],
        [()=>stream({type:'response.failed',response:{error:{code:'server_error',message:secret}}}),
            {code:'server_error',event:'response.failed'},/服务暂时异常/],
        [()=>stream({type:'response.incomplete',response:{incomplete_details:{reason:'max_output_tokens'}}}),
            {event:'response.incomplete',incompleteReason:'max_output_tokens'},/长度/],
        ...[[400,invalid.code,/参数/],[403,'permission_denied',/未授权/],[429,'rate_limit_exceeded',/频率/],
            [429,'subscription_sharing_usage_limit_exceeded',/额度/],[502,'server_error',/服务暂时异常/]]
            .map(([status,code,pattern])=>[()=>Response.json({error:{message:secret,code,param}},
                {status,headers:{'x-request-id':'req_test-123'}}),{event:'http_error',httpStatus:status,code,param},pattern])
    ]) {
        const events = [];
        let clientId;
        respond = (_,id) => {clientId=id;return reply();};
        const result = await callDesktopLlmProvider(settings,{messages,onProviderRequestEvent:e=>events.push(e)});
        assert.equal(result.ok,false);
        assert.match(result.error,pattern);
        assert.equal(events.at(-1).event,'failed');
        assert.equal(events.at(-1).requestId,clientId);
        const details = sanitizeProviderDetails(result.details);
        assert.equal(details.requestId,clientId);
        assert.equal(details.serverRequestId,'req_test-123');
        for (const [key,value] of Object.entries(expected)) assert.equal(details[key],value);
        assert.doesNotMatch(JSON.stringify({result,events}),/fixture-secret|private user text|sk-example-secret/);
    }
});

test('reject suspicious metadata, do not invent a server request ID',async () => {
    respond = () => new Response('data: '+JSON.stringify({type:'error',code:'sk-fake-secret',
        param:'input.private user text',message:'echoed text'})+'\n\n',{headers:{'x-request-id':'Bearer fixture-secret'}});
    const result = await callDesktopLlmProvider(settings,{messages});
    assert.ok(result.details.requestId);
    assert.ok(!result.details.serverRequestId);
    assert.doesNotMatch(JSON.stringify(result),/secret|private user text|echoed/);
});

test('truncated Responses text is not a successful chat or an executable tool call', async t => {
    const data = { status:'incomplete', output_text:'partial', incomplete_details:{reason:'max_output_tokens'} };
    t.mock.method(globalThis,'fetch',async () => Response.json(data));
    const api = {provider:'openai-responses',model:ASTRA,apiKey:'fixture-secret',baseUrl:'https://provider.invalid/v1'};
    const chat = await callDesktopLlmProvider(api, {messages});
    assert.equal(chat.ok,false);
    assert.equal(chat.details.incompleteReason,'max_output_tokens');
    const summary = await callDesktopLlmProvider(api, {messages,inspectIncompleteText:true});
    assert.equal(summary.incomplete,true);
    assert.equal(summary.finishReason,'max_output_tokens');
    assert.equal(summary.details.incompleteReason,'max_output_tokens');
    data.output = [{type:'function_call', name:'exec', call_id:'incomplete', arguments:'{}'}];
    const mixed = await callDesktopLlmProvider(api, {messages,inspectIncompleteText:true});
    assert.equal(mixed.ok,false);
    assert.ok(!mixed.toolCalls?.length);
});

test('GPT API-key transports send equivalent strict parameters and redact failures', async t => {
    const tool = {name:'tool_search',parameters:listToolContracts().find(t => t.id === 'tool_search').schema,strict:true};
    const params = codexNativeToolSpecs([tool])[0].parameters;
    const error = {code:'invalid_function_parameters', param:'tools[0].parameters',message:'private user text'};
    let body;
    t.mock.method(globalThis,'fetch',async (_,init) => {
        body = JSON.parse(init.body);
        if (body.stream) return stream({error});
        return Response.json({error},{status:400,headers:{'x-request-id':'req_test-123'}});
    });
    for (const [provider,streaming] of [['openai-responses',false],['openai-compatible',false],['openai-compatible',true]]) {
        const events=[];
        const result = await callDesktopLlmProvider({provider,model:ASTRA,apiKey:'fixture-secret',
            baseUrl:'https://provider.invalid/v1'}, {messages,tools:[tool],onProviderRequestEvent:e=>events.push(e),
            ...(streaming ? {onTextDelta:()=>{}} : {})});
        assert.equal(result.ok,false);
        assert.deepEqual((body.tools[0].function || body.tools[0]).parameters,params);
        assert.equal(result.details.code,error.code);
        assert.equal(result.details.param,error.param);
        assert.equal(result.details.serverRequestId,'req_test-123');
        assert.equal(events.at(-1).event,'failed');
        assert.doesNotMatch(JSON.stringify({result,events}),/private user text|fixture-secret/);
    }
});

test('evaluation HTTP and SSE failures retain metadata only, even for partial output',async () => {
    const { EventEmitter } = require('node:events');
    const {runCodexResponsesInference} = appRequire('./electron/codex-model-bridge.cjs');
    const error = {code:'invalid_function_parameters',param:'tools[2].parameters',message:'private user text'};
    for (const [status,payload] of [[400,{error}],[200,{type:'response.failed',response:{error}}],
        [200,{type:'response.incomplete',response:{incomplete_details:{reason:'max_output_tokens'}}}]]) {
        let id;
        const result = await runCodexResponsesInference({}, {accessToken:'fixture-secret',accountId:'fixture'},
            {model:ASTRA,input:[]},{timeoutMs:3000,createAgent:async()=>({agent:{destroy(){}}}),
            requestImpl:(options,callback)=>{
                id=options.headers['x-client-request-id'];
                const req = new EventEmitter();
                req.setTimeout=()=>{};
                req.end=()=>{
                    const res = Object.assign(new EventEmitter(),{statusCode:status,
                        headers:{'x-request-id':'req_test-123'},setEncoding(){}});
                    callback(res);
                    res.emit('data',(status === 200 ? 'data: ' : '')+JSON.stringify(payload)+'\n\n');
                    res.emit('end');
                };
                return req;
            }});
        assert.equal(result.ok,false);
        assert.ok(id);
        assert.equal(result.details.requestId,id);
        assert.equal(result.details.serverRequestId,'req_test-123');
        if (payload.type === 'response.incomplete') assert.equal(result.details.incompleteReason,'max_output_tokens');
        else {
            assert.equal(result.details.code,error.code);
            assert.equal(result.details.param,error.param);
        }
        assert.doesNotMatch(JSON.stringify(result),/private user text|fixture-secret/);
    }
});
