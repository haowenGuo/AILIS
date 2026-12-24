// The catalog contains actual R12 scores, never LLM completions or private dialogue.
import { intentFaces, validPerformance, vocabulary, paintedHand } from '../../electron/r12-performance.mjs';
import { takes } from './r12-intent-poses.js';
import { reviewCycles, tapCycles, tapLibrary, idleStories } from './r12-pet-performance.js';
import { directionalBoard } from './r12-touch-boards.js';
import { directionalTouches } from './r12-touch-poses.js';
import scenes from './r12-directed-film.json' with {type:'json'};

const clips={Idle:'日常待机',Listen:'安静倾听',Think:'低头思考',Smile:'轻轻一笑',Welcome:'欢迎见面',
    Wink:'眨眼',Present:'摊手介绍',Cheer:'欢呼',Surprise:'惊讶',Curious:'好奇',Agree:'点头赞同',
    Decline:'摇头婉拒',Sleepy:'困了',Thanks:'致谢',Speak:'说话姿态',FarewellWave:'挥手告别',
    CompareSides:'左右比较',WarmThanks:'暖心感谢',SoftCheer:'小小庆祝',Yawn:'打哈欠',FormalBow:'鞠躬行礼'};
const faces={happy:'开心',shy:'害羞',love:'喜欢',neutral:'自然',relaxed:'放松',sad:'难过',angry:'生气',surprised:'惊讶',
    jealous:'吃醋',bored:'无聊',serious:'认真',suspicious:'疑惑',victory:'得意',sleep:'困倦',anxious:'紧张',
    tired:'疲惫',thinking:'思考',focused:'专注',comforting:'温柔'};
const idle={daydream:'出神一会儿',drowsy:'困得打哈欠',hello:'发现你了',delight:'意外惊喜',
    rhythm:'跟着节拍',stretch:'伸个懒腰',search:'左右找找',mischief:'偷偷逗你'};
const zones={hair:'摸头',face:'摸脸',hand:'摸手',shoes:'摸脚',dress:'裙摆',clip:'发卡',ribbon:'领结'};
const boardNames={
    A1:'摸头后回味',A2:'单眼鼓腮',A3:'拨发展示发卡',A4:'低头理领结',B1:'迎上来击掌',B2:'提裙行礼',B3:'单脚躲开',B4:'歪头比心',
    C1:'小猫爪',C2:'遮脸偷看',C3:'伸小指拉钩',C4:'叉腰抗议',
    D1:'理理小碎发',D2:'贴掌眨眼',D3:'接住手心',D4:'怕痒缩脚',E1:'这里，再一下',E2:'花开托腮',E3:'眨眼晃手指',E4:'小飞机',
    F1:'兔耳接收中',F2:'小声嘘',F3:'摊开手心',F4:'指指鞋尖',G1:'小猫揉揉脸',G2:'掩嘴偷笑',G3:'石头变布',
    H1:'给你大抱抱',H2:'双指鼓腮',H3:'挥手招呼',H4:'举拳欢呼',
    headSpring:'弹一下',earFlick:'晃晃耳边',morePlease:'还要摸摸',sleepCatch:'打个盹',tinySneeze:'小喷嚏',sunStretch:'伸展',
    fluff:'蓬松发梢',peekOut:'探头偷看',paws:'小爪爪',doze:'迷糊犯困',nuzzle:'蹭蹭微笑',cuddle:'依偎歪头',
    boop:'轻碰鼻尖',winkCode:'眨眼暗号',noNo:'不要啦',faceFrame:'双手框脸',sideEye:'斜眼瞄瞄',caught:'被发现了',
    cheek:'碰碰脸颊',pout:'嘟嘴',squint:'眯眼',giggle:'咯咯笑',peekAway:'躲开视线',
    snatch:'缩回手',airCircle:'空中画圈',palmBeat:'掌心打拍',afterYou:'请你先来',baton:'挥手指挥',thankYou:'手势致谢',
    catchPalm:'接掌',ripple:'手腕波浪',offer:'递出手心',clasp:'双手交握',wave:'挥手点头',highFive:'击掌庆祝',
    hemCheck:'看看裙边',fanSkirt:'扇动裙摆',frillShake:'抖抖花边',teaTray:'托茶盘',spotlight:'闪亮登场',encoreBow:'谢幕鞠躬',
    tidy:'整理裙摆',taDa:'亮相',curtsy:'屈膝礼',flourish:'摆裙展示',showSkirt:'展示裙摆',
    footFlick:'轻踢一下',windUp:'蓄力',quietFeet:'轻手轻脚',
    balance:'保持平衡',tickle:'脚尖怕痒',peek:'低头看鞋',toe:'脚尖点地',
    sparkle:'亮晶晶',bounce:'雀跃'
};
const labelPose=p=>Object.entries(p).map(([k,v])=>(k==='leftHand'?'左手':k==='rightHand'?'右手':'')+v).join(' · ');
export const tags=['手型自然','表情生动','节奏舒服','很可爱','手腕别扭','衔接生硬','表情不搭','穿模','幅度太大','动作太小'];
// Artwork, corrections and saved reviews key off the original take numbers.
// Never give a deleted take's number to the next item in the catalog.
const retiredNumbers=new Set([137,254,255,262,263,264,265,266,267,272,275,276]);
export function catalog(refs){
    const items=[];
    const add=(group,section,id,title,detail,play)=>items.push({group,section,id,title,detail,play});
    function sequence(section,id,title,frames,take,link=false){
        const beats=frames.map(([at,emotion,performance],i)=>{
            if(!validPerformance(performance,{painted:true,emotion}))throw Error('Invalid performance '+id);
            const span=link&&frames[i+1]?(frames[i+1][0]-at)/24:undefined;
            return {at:(at-frames[0][0])/24,emotion,performance,...(span?{armSpan:span}:{}),...(take?{waveHeart:take}:{})};
        });
        add('连续动作',section,id,title,beats.map(b=>labelPose(b.performance)).join(' → '),{beats});
    }
    const wave={rightHand:'招手'},heart={hands:'比心'};
    for(const [take,title,emotion] of [['playful','俏皮眨眼','happy'],['tender','温柔浅笑','comforting'],['bashful','害羞脸红','shy'],['original','原表情对照','happy']])
        sequence('挥手比心','wave-'+take,title,[[0,emotion,wave],[51,'love',heart]],take,true);
    sequence('手势衔接','hands-1','比心再遮脸',[[0,'love',heart],[45,'shy',{hands:'捂脸'}]],null,true);
    sequence('手势衔接','hands-2','理领结再欢迎',[[0,'neutral',{hands:'理领结'}],[58,'happy',{hands:'张开双臂'}]],null,true);
    sequence('手势衔接','hands-3','比心后告别',[[0,'love',heart],[62,'happy',wave]],null,true);
    sequence('手势衔接','hands-4','托腮挥手',[[0,'relaxed',{leftHand:'托腮',rightHand:'招手'}]]);
    sequence('三拍表演','scene-P12','说着说着害羞了',[[0,'shy',{gaze:'偷看',head:'低头',style:'矜持'}],
        [54,'shy',{hands:paintedHand,side:'左',gaze:'低垂'}],[111,'happy',{leftHand:'招手',gaze:'注视',style:'俏皮'}]],null,true);
    const single=(group,section,id,title,emotion,performance,armDetail)=>{
        if(!validPerformance(performance,{painted:true,emotion}))throw Error('Invalid pose '+id);
        add(group,section,id,title,faces[emotion]+' · '+(armDetail==='apron'?'单手拂裙 · ':'')+labelPose(performance),
            {beats:[{at:0,emotion,performance,...(armDetail?{armDetail}:{})}]});
    };
    for(const [,title,,key,,beats] of scenes){
        if(beats.length>1) sequence('三拍表演','scene-'+key,title,beats,null,true);
        else single('手势与姿态','姿态组合','scene-'+key,title,...beats[0].slice(1));
    }
    for(const [name,poses] of Object.entries(takes))for(const [title,pose,detail] of poses)
        single('口播动作',name,'intent-'+name+'-'+title,title,intentFaces[name],pose,detail);
    for(const [field,type] of Object.entries({hands:'双手',leftHand:'画面左手',rightHand:'画面右手',eyes:'眼睛',gaze:'视线',head:'头部',body:'身体',legs:'腿部',rhythm:'律动'}))
        for(const v of vocabulary[field])single('手势与姿态',type,field+'-'+v,v,'neutral',{[field]:v});
    single('手势与姿态','双手','scene-P11',paintedHand,'shy',{hands:paintedHand});
    for(const zone of Object.keys(zones))for(const beats of tapLibrary[zone]){
        const key=beats[0].accent||beats[0].motion;
        const title=boardNames[key]||beats.map(b=>clips[b.motion]).join('、');
        const mirrored=beats.some(({accent:k})=>directionalBoard(k)||directionalTouches.has(k)||['highFive','wave','toe'].includes(k));
        // Group order determines the permanent take numbers and rating history.
        const active=reviewCycles[zone].includes(beats);
        const published=tapCycles[zone].includes(beats);
        for(const side of mirrored?['L','R']:['R']){
            const id='touch-'+zone+'-'+key;
            add(active?'点击互动':'旧版对照',zones[zone],mirrored?id+'-'+side:id,title,
                beats.map(b=>faces[b.face]).join(' → ')+' · '+beats.reduce((t,b)=>t+b.until,0).toFixed(1)+' 秒'+(published?'':' · 不在桌宠轮播中'),
                {story:beats,zone,side,...(mirrored?{pair:id}:{})});
        }
    }
    for(const [key,story] of Object.entries(idleStories))
        add('待机组合','随机待机','idle-'+key,idle[key],story.map(b=>clips[b.motion]).join(' → '),{story});
    for(const key of Object.keys(refs.Motions))
        add('基础动作','内置动作','clip-'+key,clips[key],key==='Idle'?'完整 50 秒待机循环':key,{clip:key});
    for(const {Name:key} of refs.Expressions)add('单独表情','基础表情','face-'+key,faces[key],'自然站姿 · '+key,{face:key});
    if(new Set(items.map(r=>r.id)).size!==items.length||items.some(i=>!i.title||!i.detail))throw Error('Unexpected R12 catalog');
    const order=['连续动作','口播动作','点击互动','待机组合','基础动作','手势与姿态','单独表情','旧版对照'];
    let number=0;
    return items.sort((a,b)=>order.indexOf(a.group)-order.indexOf(b.group)).map(item=>{
        do { number++; } while(retiredNumbers.has(number));
        return {...item,number:String(number).padStart(3,'0')};
    });
}
