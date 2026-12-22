// Local rehearsal only. The browser never receives provider credentials or a
// general-purpose chat endpoint. Do not read chat history, identity or memory.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {prepareSpokenReply}=require('../../../electron/ailis-spoken-reply.cjs');
const {callDesktopLlmProvider}=require('../../../electron/desktop-llm-provider.cjs');

export const model='deepseek-v4-flash';
const persona='你是 AILIS，性格亲切、活泼，偶尔俏皮，有自己的想法。像平时聊天一样说话，不刻意卖萌。';
const dialogue=persona+'这是独立的单轮桌宠对话试演，没有工具和历史。请用对方的语言简短自然地回应，只写你会说出口的回答，不写动作旁白、括号提示、表情符号或控制字段。回应具体手势邀请时，可以用一句自然的台词说清你正在做什么。不要虚构执行了现实中的任务。';
export class TrialError extends Error {
    constructor(status,message){super(message);this.status=status;}
}
export async function getDirectSettings(){
    let key=process.env.DEEPSEEK_API_KEY?.trim();
    if(!key && process.env.APPDATA){
        const file=join(process.env.APPDATA,'ailis','desktop-state.json');
        const state=JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
        const profile=state.preferences?.llmApiKeyProfiles?.deepseek;
        key=profile?.keys?.find(k=>k.id===profile.activeKeyId)?.value?.trim();
    }
    if(!key)throw new TrialError(503,'没有可用的 DeepSeek 直连配置。仍可使用手动试演。');
    return {provider:'deepseek',model,baseUrl:'https://api.deepseek.com',apiKey:key,temperature:0};
}
export async function direct({mode,text},signal,{settings=getDirectSettings,invoke=callDesktopLlmProvider}={}){
    if(!['chat','line'].includes(mode)||typeof text!=='string'||!text.trim()||text.length>800)
        throw new TrialError(400,'请输入 1–800 个字符。');
    let config;
    try{config=await settings()}catch{throw new TrialError(503,'未找到可用的 DeepSeek 直连配置。请检查 AILIS 设置里的 DeepSeek 密钥。')}
    const warnings=[];
    async function call(payload,spoken){
        signal.throwIfAborted();
        const result=await invoke(config,{...payload,recordMemory:false,includeAilisMemory:false,
            abortSignal:signal,tools:[],temperature:spoken?0:.65,thinking:{type:'disabled'},
            maxTokens:spoken?1100:320,timeoutMs:30000,...(spoken?{responseFormat:{type:'json_object'}}:{})});
        signal.throwIfAborted();
        if(!result?.ok){
            const status=Number(result?.status);
            const msg=({401:'密钥未通过验证',402:'余额不足',403:'请求被拒绝',429:'请求频率受限'})[status];
            throw new TrialError(502,(spoken?'口播':'对话')+'请求失败：'+(msg||'请检查直连网络或稍后重试')+'。');
        }
        if(!result.content?.trim() || result.toolCalls?.length || result.finishReason==='length')
            throw new TrialError(502,'模型没有给出完整文本。');
        return result;
    }
    const answer=mode==='line'?text.trim():(await call({messages:[
        {role:'system',content:dialogue},{role:'user',content:text.trim()}
    ]},false)).content.trim();
    let plan;
    try{
        plan=await prepareSpokenReply({text:answer,persona,painted:true,
            trace:(stage,info)=>{if(stage==='performance_rejected')warnings.push(info)},
            callModel:req=>call(req,true)});
    }catch(e){
        if(e instanceof TrialError || signal.aborted)throw e;
        throw new TrialError(502,'口播模型返回的表演格式无效，本次没有播放。');
    }
    if(!plan.beats?.length || plan.text.length>1200)
        throw new TrialError(502,'模型未返回可用的分段，或台词过长。');
    return {model,answer,beats:plan.beats,warnings};
}
