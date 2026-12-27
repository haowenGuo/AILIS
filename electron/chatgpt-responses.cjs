'use strict';

const { PlanError } = require('./chatgpt-plan.cjs');

// Plan access uses the stateless HTTP subset of Responses, not Chat Completions.
function planRequest({ model, input, instructions, tools, choice, text, effort }) {
    const body = {
        model, store: false, stream: true,
        input: input.map(item => {
            if (item.role === 'system') return {...item, role:'developer'};
            if (item.type === 'function_call') return {...item, namespace:'ailis'};
            return item;
        })
    };
    if (instructions) body.instructions = instructions;
    if (text) body.text = text;
    if (effort) body.reasoning = {effort};
    if (tools.length) {
        // A forced function is the only tool made available on that turn.
        const forced = choice?.name && choice.name !== 'required';
        const available = forced ? tools.filter(tool => tool.name === choice.name) : tools;
        if (!available.length) throw new PlanError('指定的工具不在本轮可用列表中。');
        body.tools = [{type:'namespace', name:'ailis', description:'Local AILIS tools',
            tools: available.map(tool => ({strict:false,...tool}))}];
        body.tool_choice = choice?.name ? 'required' : choice?.mode || 'auto';
    }
    return body;
}

async function readResponse(res, model, onDelta) {
    const { EventSourceParserStream } = require('eventsource-parser/stream');
    if (!res.body) throw new PlanError('ChatGPT 没有返回流。');
    const events = res.body.pipeThrough(new TextDecoderStream())
        .pipeThrough(new EventSourceParserStream({maxBufferSize:16 * 1024 * 1024}));
    const reader = events.getReader();
    try {
        for (;;) {
            const {done,value} = await reader.read();
            if (done || value.data === '[DONE]') break;
            const event = JSON.parse(value.data);
            const snapshot = event.response;
            if (snapshot?.model && snapshot.model !== model && !snapshot.model.startsWith(model + '-')) {
                throw new PlanError('ChatGPT 返回模型与所选模型不一致。');
            }
            if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
                await onDelta(event.delta);
            }
            if (event.type === 'response.completed' && Array.isArray(snapshot?.output)) return snapshot;
            if (['error','response.failed','response.incomplete'].includes(event.type)) {
                throw new PlanError('ChatGPT 未完成回复，请检查套餐用量或稍后重试。');
            }
        }
        throw new PlanError('ChatGPT 回复流提前中断。', 'stream_interrupted');
    } finally {
        await reader.cancel().catch(() => {});
    }
}
module.exports = { planRequest, readResponse };
