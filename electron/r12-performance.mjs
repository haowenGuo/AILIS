// Pure data shared by the spoken adapter and both R12 renderers. No text classification.
const single = ['招手','摊掌','举拳','托腮','轻掩嘴','竖指','伸手','揉脸'];
export const sizeGain = Object.freeze({小幅:.65,中幅:1,大幅:1.22});
export const vocabulary = {
    hands: ['交叠裙前','抱臂','捂脸','捧脸','比心','捏裙角','猫爪','张开双臂','指脸颊','理领结','举拳欢呼'],
    leftHand: single, rightHand: single,
    gaze: ['注视','低垂','望向一旁','躲闪','偷看','抬眼'],
    eyes: ['轻眨','闭眼','眯眼','单眼眨','睁大'],
    head: ['歪头','低头','微抬','点头','摇头','侧看'],
    body: ['前倾','侧倾','缩肩','挺身','后缩'],
    legs: ['并膝','屈膝','抬脚','换重心'],
    rhythm: ['轻摆','扭动','轻颤','弹一下','双拍'],
    style: ['矜持','俏皮','优雅','慌张','慵懒','傲娇'],
    tempo: ['舒缓','轻快','迟疑','先快后慢'],
    size: Object.keys(sizeGain),
    side: ['左','右'],
    ending: ['自然收回','多停一拍','回望','轻点头']
};

// The value is the audition face, not an emotion override. The model owns the
// spoken emotion. No intent is inferred from the words or from the face.
export const intentFaces = Object.freeze({
    害羞回避:'shy',扭捏撒娇:'shy',故作镇定:'shy',含蓄喜悦:'happy',
    兴奋庆祝:'victory',表达亲近:'love',俏皮逗趣:'happy',得意炫耀:'victory',
    主动探询:'thinking',认真分析:'focused',恍然大悟:'surprised',犹豫斟酌:'thinking',
    傲娇抗议:'angry',小小委屈:'sad',惊讶意外:'surprised',紧张不安:'anxious',
    温柔安慰:'comforting',鼓励打气:'happy',认真倾听:'comforting',放松疲惫:'tired',
    欢迎见面:'happy',依依告别:'relaxed',真诚感谢:'happy',歉意反省:'sad',
    认同赞许:'happy',委婉拒绝:'serious',耐心讲解:'focused',提醒重点:'serious',
    悄悄分享:'happy',期待等待:'love',困惑质疑:'suspicious',安心释然:'relaxed'
});
export const validIntent = value => typeof value==='string' && Object.hasOwn(intentFaces,value);
const choices = key => vocabulary[key].join('/');
const poseMenu = ['gaze','eyes','head','body','legs','side','ending']
    .map(key=>key+'='+choices(key)).join('；');
export const performancePrompt = `
每拍只走以下一条路径，intent 和 performance 都是 beat 顶层可选字段：
1. 自然对话交给导演：选说话人此刻主要的交流意图，motion="none" 加 intent，不选具体动作，不写 performance。即使是很短的招呼、告别、欢庆、赞同、拒绝、道谢也是意图。intent 只选一个原词：
${Object.keys(intentFaces).join('、')}。
例如 {"beats":[{"text":"你来啦！","emotion":"happy","motion":"none","intensity":0.65,"intent":"欢迎见面"},{"text":"我们终于赢了！","emotion":"victory","motion":"none","intensity":0.9,"intent":"兴奋庆祝"}]}。道别选依依告别。真诚感谢仅限我感谢对方；回应别人的感谢不等于我在致谢。认真推理与权衡用认真分析，向对方解释过程用耐心讲解；只有主动索取信息才用主动探询，不因句末有问号就选它。
讲操作步骤选耐心讲解，不模仿操作；陈述自己累了、想歇歇选放松疲惫，不等于真的打哈欠。
2. 没有合适意图的普通陈述、信息播报、转述、假设、否定、引文，以及描述或劝阻别人的身体动作：motion="none"，不填 intent 或 performance。先认清主语，别演别人做的动作。状态通知用 neutral。不要为凑表演改台词。
例如回应别人的感谢：{"text":"不客气，很高兴帮上忙。","emotion":"happy","motion":"none","intensity":0.4,"intent":"含蓄喜悦"}。同一交流意图连续出现时合为一拍。
3. 只有原文明确说我本人正在做、要展示的具体身体动作，才绕过导演，不填 intent。优先用 motion="none" 加 performance 描述手势或姿势，整套固定动作才直接填 motion。只写原文明示的参数，不脑补表情动作或添加默认值。
手势（画面左右，二选一，也可不用手）：
双手整体用 hands=${choices('hands')}。这些词不能拆给单手。
单手用 leftHand 或 rightHand，值只能选 ${choices('leftHand')}，不能写在 hands。两手指向自己的脸颊是 hands="指脸颊"，不是单手词。
眼神与姿态：${poseMenu}。
style 是表演气质，只能选 ${choices('style')}。没有特殊气质就省略，不把人设形容词填进来。
size 是头身动作幅度，只能选 ${choices('size')}，默认中幅。段落的 intensity 是整体表现强度。
tempo 是动作快慢（${choices('tempo')}）；rhythm 是身体如何律动（${choices('rhythm')}），独立的律动也算动作，例如身体弹起或随节奏摆两拍分别给 rhythm="弹一下" 或 "双拍"。换重心属于 legs。style、size、tempo 仅在台词明确要求时填。
格式示例："performance":{"gaze":"偷看","hands":"交叠裙前","rhythm":"轻摆","style":"矜持"}。同时发生的姿态细节属于同一拍，ending、side、tempo、size 不能单独成拍。即使把多个动作合在一拍，也要完整保留口语原句。不要把动作、字段或旁白写进 text，不输出时间或关节数值。`;

// Retain the opt-in speech flag; the new implementation is a native arm
// gesture. Eye, gaze and leg channels still belong to the R12 rig.
export const paintedHand = '轻轻贴脸';
export const paintedOptions = {
    hands:[paintedHand], side:vocabulary.side, eyes:vocabulary.eyes, gaze:vocabulary.gaze,
    legs:vocabulary.legs, tempo:vocabulary.tempo, ending:['自然收回','多停一拍']
};
export const paintedPrompt = `
先排动作顺序，再写各拍的 text；不要按句号或情绪数决定拍数。只安排 AILIS 本人此刻实际演示的动作（包括展示手型、做准备、向人示意），排除他人、引文、否定、假设和只谈及的动作。没有具体手势的自然表达沿用 intent，平静说明不强加表演。
按时间顺序为每次明确动作各保留一个 beat，最多三拍。一个动作连同它的目的算一拍；有第二个身体动作就另起一拍，即使都是双手、情绪不变、只隔一个逗号。把衔接词放到后一个动作的 text 开头，原台词逐段拼回，不漏掉收尾动作。只在确实同时做两种单手手势时才合用 leftHand 和 rightHand。整体手势只用 hands，不能和单手字段混用。明确手势用对应 performance 和 motion="none"，不能用泛化的 Welcome、Cheer、Present、Smile 或 intent 代替。
同一句里的两个整体手势示例（只参考分拍）：
{"beats":[{"text":"让我先捂住脸，","emotion":"shy","motion":"none","intensity":0.6,"performance":{"hands":"捂脸"}},{"text":"再比个心送给你。","emotion":"shy","motion":"none","intensity":0.6,"performance":{"hands":"比心"}}]}
对照：左右分工不是先后。只要描述同一姿势，一只手和另一只手的两半台词必须写进同一个 text，左右手字段也必须写进同一个 performance。例如：
{"beats":[{"text":"我一手举拳，一手向你招手。","emotion":"happy","motion":"none","intensity":0.6,"performance":{"leftHand":"举拳","rightHand":"招手"}}]}
否定和澄清必须拆拍，不能让后面的手势提前：
{"beats":[{"text":"我不是在托腮，","emotion":"neutral","motion":"none","intensity":0.3},{"text":"我是在掩嘴。","emotion":"neutral","motion":"none","intensity":0.5,"performance":{"rightHand":"轻掩嘴"}}]}
第三人称即使说“一边…一边…”也不能套用左右手示例。讲解中的先后步骤不是表演动作，不能拿词表动作代替实际操作。
特殊手势：仅 emotion="shy" 且 motion="none" 可用 "performance":{"hands":"${paintedHand}"}。贴脸姿态和幅度已固定，不能写 style、size、head、body、rhythm；只可额外选 side、eyes、gaze、legs、tempo 或 ending=自然收回/多停一拍。其他情绪不能贴脸。不要在 text 中补写动作、舞台提示或控制字段。`;

export function validPerformance(value, {painted=false,emotion}={}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    if (value.hands===paintedHand) {
        return painted && emotion==='shy' && keys.includes('hands') &&
            keys.every(key=>Object.hasOwn(paintedOptions,key) && paintedOptions[key].includes(value[key]));
    }
    if (!keys.length || keys.length>Object.keys(vocabulary).length) return false;
    if (Object.hasOwn(value,'hands') && (Object.hasOwn(value,'leftHand') || Object.hasOwn(value,'rightHand'))) return false;
    return keys.every(key => Object.hasOwn(vocabulary,key) && vocabulary[key].includes(value[key]))
        && keys.some(key => !['side','tempo','size','ending'].includes(key));
}
