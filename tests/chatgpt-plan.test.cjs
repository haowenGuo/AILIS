'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const appRequire = process.env.AILIS_TEST_ASAR
    ? require('node:module').createRequire(require('node:path').join(process.env.AILIS_TEST_ASAR, 'package.json'))
    : require('node:module').createRequire(require('node:path').resolve(__dirname, '../package.json'));
const { createHash, generateKeyPairSync } = require('node:crypto');
const { SignJWT, exportJWK } = appRequire('jose');
const { createPlan, ASTRA } = appRequire('./electron/chatgpt-plan.cjs');
const { readResponse } = appRequire('./electron/chatgpt-responses.cjs');
const {publicKey,privateKey} = generateKeyPairSync('rsa', {modulusLength:2048});
const auth = 'https://auth.openai.com';
const api = 'https://api.openai.com/v1';

function fixture() {
    let file, params, time = Date.now();
    const f = {subject:'alice', visible:true, messages:[], rotation:0, urls:[], catalog:0};
    const opts = {
        read: () => structuredClone(file), write: obj => { file = structuredClone(obj); },
        now: () => time,
        open: async url => {
            assert.equal(new URL(url).origin,auth);
            params = new URL(url).searchParams;
            f.urls.push(params);
            const callback = new URL(params.get('redirect_uri'));
            assert.equal(callback.hostname,'127.0.0.1');
            assert.equal(callback.pathname,'/auth/callback');
            callback.search = new URLSearchParams({state:'wrong',code:'fake'}).toString();
            assert.equal((await fetch(callback)).status,400);
            callback.searchParams.set('state',params.get('state'));
            if (params.get('client_id') === 'dynamic_agent_client') callback.searchParams.set('client_id','issued');
            if (f.reject) callback.searchParams.set('error','access_denied');
            const receipt = await fetch(callback);
            assert.equal(receipt.status, f.reject ? 400 : 200);
            assert.match(receipt.headers.get('content-type'), /^text\/html/);
            assert.match(receipt.headers.get('content-security-policy'), /default-src 'none'/);
            const page = await receipt.text();
            assert.match(page, /返回 AILIS/);
            assert.ok(!page.includes(params.get('state')) && !page.includes('fake') && !page.includes('<script'));
        },
        request: async (url, init) => {
            assert.equal(init.redirect,'error');
            assert.equal(init.credentials,'omit');
            if (url === auth + '/.well-known/jwks.json') return Response.json({keys:[await exportJWK(publicKey)]});
            if (url === auth + '/api/accounts/oauth/revoke') return new Response('', {status:200});
            if (url === auth + '/api/accounts/oauth/token') {
                const form = new URLSearchParams(init.body);
                assert.equal(form.get('client_id'),'issued');
                assert.equal(form.get('resource'),api);
                const rotating = form.get('grant_type') === 'refresh_token';
                if (rotating) {
                    assert.equal(form.get('refresh_token'),'refresh'+f.rotation);
                    f.rotation++;
                    if (f.revoked) return Response.json({error:'invalid_grant'},{status:400});
                } else {
                    assert.equal(form.get('redirect_uri'),params.get('redirect_uri'));
                    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),params.get('code_challenge'));
                }
                return Response.json({ token_type:'Bearer', expires_in:3600, scope:f.scope ?? params.get('scope'),
                    access_token:'access'+f.rotation, refresh_token:'refresh'+f.rotation,
                    id_token:rotating ? undefined : await new SignJWT({nonce:f.nonce || params.get('nonce')})
                        .setProtectedHeader({alg:'RS256'}).setIssuer(auth).setAudience('issued')
                        .setExpirationTime('1h').setSubject(f.subject).sign(privateKey) });
            }
            assert.equal(init.headers.Authorization,'Bearer access'+f.rotation);
            if (url === api+'/models') {
                f.catalog++;
                return Response.json({models:[{slug:ASTRA,display_name:'Astra',visibility:f.visible?'list':'hide'}]});
            }
            assert.equal(url,api+'/responses');
            f.messages.push(JSON.parse(init.body));
            const events = [
                {type:'response.output_text.delta',delta:'你'},
                {type:'response.output_text.delta',delta:'好'},
                {type:'response.completed',response:{model:ASTRA,usage:{output_tokens:2},output:[
                    {type:'message',content:[{type:'output_text',text:'你好'}]},
                    {type:'function_call',namespace:'ailis',name:'read',arguments:'{}',call_id:'call_b'}
                ]}}
            ];
            return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\r\n\r\n').join(''));
        }
    };
    f.create = () => createPlan(opts);
    f.age = () => {time += 3600000};
    return f;
}

test('loopback sign-in validates state, nonce, granted scopes and returning identity',async()=>{
    const f=fixture(), plan=f.create();
    f.reject=true;
    await assert.rejects(plan.login(),/授权未完成/);
    f.reject=false;
    f.nonce='not-from-this-attempt';
    await assert.rejects(plan.login(),/身份校验失败/);
    f.nonce=null; f.scope='openid';
    await assert.rejects(plan.login(),/未获得/);
    assert.equal(plan.status().registered,false);
    f.scope=null;
    const result=await plan.login();
    assert.equal(result.first,true);
    assert.equal(result.model.id,ASTRA);
    assert.ok(!JSON.stringify(result).includes('access0'));
    f.subject='different-account';
    await assert.rejects(plan.login(),/账号不匹配/);
    assert.equal(plan.status().connected,true);
    const next=f.create();
    assert.equal(await next.signOut(),true);
    await assert.rejects(next.responses({model:ASTRA}),/登录/);
    f.subject='alice';
    assert.equal((await next.login()).first,false);
    assert.equal(f.urls.at(-1).get('client_id'),'issued');
    assert.equal(f.urls.at(-1).get('agent_name_hint'),null);
    assert.equal(f.urls.at(-1).get('ext_agent_host_id'),f.urls[0].get('ext_agent_host_id'));
});

test('hidden Astra cannot be used; refresh is single-flight and revocation stops calls',async()=>{
    const f=fixture(), plan=f.create();
    f.visible=false;
    assert.equal((await plan.login()).model,null);
    await assert.rejects(plan.responses({model:ASTRA}),/没有可用/);
    f.visible=true;
    await plan.catalog();
    f.age();
    await Promise.all([plan.responses({model:ASTRA}),plan.responses({model:ASTRA})]);
    assert.equal(f.rotation,1);
    f.age();
    f.revoked=true;
    await assert.rejects(plan.responses({model:ASTRA}),/登录/);
    assert.equal(f.create().status().connected,false);
    assert.equal(f.messages.length,2);
});

test('desktop provider uses local plan, carries tool history, streams and never falls back',async t=>{
    const f=fixture(), plan=f.create();
    await plan.login();
    t.mock.method(appRequire('./electron/chatgpt-desktop.cjs'),'getDesktopPlan',()=>plan);
    const {callDesktopLlmProvider}=appRequire('./electron/desktop-llm-provider.cjs');
    const network=t.mock.method(global,'fetch',async()=>{throw Error('unexpected network')});
    const chunks=[];
    const settings={provider:'ailis-cloud',model:ASTRA};
    const payload={messages:[{role:'system',content:'be brief'},{role:'user',content:'hello'},
        {role:'assistant',tool_calls:[{id:'a',type:'function',function:{name:'read',arguments:'{}'}}]},
        {role:'tool',tool_call_id:'a',content:'result'}],
        tools:[{type:'function',function:{name:'read',parameters:{type:'object',properties:{}}}}],
        temperature:0.5,max_output_tokens:100,onTextDelta:delta=>chunks.push(delta)};
    const result=await callDesktopLlmProvider(settings,payload);
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.equal(result.content,'你好');
    assert.equal(result.toolCalls[0].name,'read');
    assert.deepEqual(chunks,['你','好']);
    const [body]=f.messages;
    assert.equal(body.stream,true);
    assert.equal(body.store,false);
    assert.equal(body.temperature,undefined);
    assert.equal(body.max_output_tokens,undefined);
    assert.equal(body.tools[0].type,'namespace');
    assert.equal(body.input.find(i=>i.type==='function_call').namespace,'ailis');
    assert.equal(body.input.find(i=>i.type==='function_call_output').call_id,'a');
    const next = await callDesktopLlmProvider(settings, { instructions:'use local tools', input:[
        {type:'message',role:'user',content:[{type:'input_text',text:'search'}]},
        {type:'tool_search_call',call_id:'s',arguments:{query:'read'}},
        {type:'tool_search_output',call_id:'s',tools:[{name:'read'}],status:'completed'}
    ],tools:[{name:'tool_search'},{name:'read'}] });
    assert.equal(next.ok,true);
    const history=f.messages[1].input;
    assert.deepEqual(history.map(i=>i.type),['message','function_call','function_call_output']);
    assert.equal(history[1].name,'tool_search');
    assert.equal(history[1].call_id,history[2].call_id);
    assert.equal(JSON.parse(history[2].output).tools[0].name,'read');
    await plan.signOut();
    assert.equal((await callDesktopLlmProvider(settings,payload)).ok,false);
    assert.equal(network.mock.callCount(),0);
});
test('partial output does not count as completion',async()=>{
    const partial = new Response('data: {"type":"response.output_text.delta","delta":"a"}\n\n');
    await assert.rejects(readResponse(partial,ASTRA,()=>{}),/提前中断/);
});
