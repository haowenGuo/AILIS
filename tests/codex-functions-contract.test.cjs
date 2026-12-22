'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCodexResponsesRequest, buildCodexV2CompactionRequest, buildCodexCompactionRequest } = require('../electron/codex-model-bridge.cjs');
const { createExecToolSpec, createExecWaitToolSpec } = require('../electron/codex-code-mode-protocol.cjs');
const { localToolCalls } = require('../electron/codex-functions-contract.cjs');

const config = { model: 'gpt-6.3-astra', codexToolContract: 'functions-v1' };
const user = { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'check' }] };
const tools = [createExecToolSpec([]), createExecWaitToolSpec(), { name: 'tool_search', type: 'function' }];
const make = (payload = {}, settings = {}) => buildCodexResponsesRequest({ ...config, ...settings }, {
    input: [user], tools, instructions: 'persona', cacheSessionInstructions: true, ...payload
});
const wait = { type: 'function_call', name: 'wait', call_id: 'one', arguments: '{"cell_id":"a","terminate":false}' };
const exec = { type: 'custom_tool_call', name: 'exec', call_id: 'two', input: 'text(1)' };

test('opt-in only; unchanged native declarations, non-EXEC and default requests', () => {
    const before = structuredClone(tools);
    const original = make({}, { codexToolContract: 'legacy' });
    assert.deepEqual(original.tools.map(t => t.name), ['exec', 'exec_wait', 'tool_search']);
    assert.equal(original.parallel_tool_calls, true);
    const request = make(), head = request.input[0];
    assert.equal(request.tools, undefined);
    assert.equal(head.type, 'additional_tools');
    assert.equal(head.role, 'developer');
    assert.deepEqual(head.tools.map(t => t.name), ['functions', 'tool_search']);
    assert.deepEqual(head.tools[0].tools.map(t => [t.name,t.type]), [['exec','custom'],['wait','function']]);
    const [js, w] = head.tools[0].tools;
    assert.deepEqual(js.format, original.tools[0].format);
    assert.deepEqual(w.parameters.required, ['cell_id']);
    assert.equal(w.parameters.properties.terminate.type, 'boolean');
    assert.equal(w.parameters.additionalProperties, false);
    assert(!w.description.includes('exec_wait'));
    assert.equal(request.parallel_tool_calls, false);
    assert.deepEqual(request.input.slice(1), original.input);
    assert.deepEqual(make({tools: [tools[2]]}).tools, [original.tools[2]]);
    assert.deepEqual(tools, before);
    assert.equal(make({ input: [user,user] }).input[0].id, head.id);
    assert.notEqual(make({ tools: tools.slice(0,2) }).input[0].id, head.id);
});

test('wire calls retain original namespace and call IDs; only dispatch uses local names', () => {
    const q = make();
    for (const call of [wait, exec]) {
        for (const wire of [call, { ...call, namespace: 'functions' }]) {
            const copy = structuredClone(wire);
            const [local] = localToolCalls(q,[wire]);
            assert.equal(local.name, call === wait ? 'exec_wait' : 'exec');
            assert.equal(local.call_id, call.call_id);
            assert.deepEqual(wire, copy);
        }
    }
    const special = { ...wait, name:'tool_search' };
    assert.deepEqual(localToolCalls(q,[special]), [special]);
    const output = {type:'function_call_output', call_id: wait.call_id, output:'ok'};
    const q2 = make({input:[user,{...wait,name:'exec_wait'},output]});
    assert.equal(q2.input.at(-2).name,'wait');
    assert.equal(q2.input.at(-1).call_id, wait.call_id);
    assert.throws(()=>localToolCalls(q2,[wait]));
    assert.equal(localToolCalls(make(),[wait]).length,1);
    for (const build of [buildCodexV2CompactionRequest, buildCodexCompactionRequest]) {
        const compact = build(config,{tools,input:[user,wait,output]});
        assert.deepEqual(compact.input[0],q.input[0]);
        assert.equal(compact.input.filter(x=>x.type==='additional_tools').length,1);
    }
});

test('wrong namespace, bad IDs, invalid waits and undeclared calls fail closed', () => {
    const q = make();
    for (const value of [
        { ...wait, namespace:'other' }, { ...wait, call_id:'' }, { ...wait, name:'exec_wait' },
        { ...exec, name:'wait' }, { ...exec, name:'read' }, { ...exec, input:'' },
        { ...wait, name:'tool_search', namespace:'functions' },
        ...['{','null','{}','{"cell_id":"a","terminate":"false"}','{"cell_id":"a","extra":2}'].map(args=>({...wait, arguments:args}))
    ]) assert.throws(()=>localToolCalls(q,[value]));
    assert.throws(()=>localToolCalls(q,[wait,exec]));
    assert.throws(()=>localToolCalls(make({tool_choice:'none'}),[exec]));
    assert.throws(()=>make({tools:[...tools,{type:'function',name:'wait'}]}));
    assert.throws(()=>make({input:[q.input[0],user]}));
    assert.throws(()=>make({tools:[...tools,tools[0]]}));
    assert.throws(()=>make({tool_choice:{type:'function', name:'exec_wait'}}));
});
