'use strict';
const {DEFAULT,selectContinuity}=require('../../../electron/ailis-continuity-retrieval.cjs');
const {noise}=require('./histories.cjs');
function corpus(){
    return ['栀子','小满','海风','青岩','星砂','柳枝','熄灯','冬至'].flatMap((noun,k)=>{
        const log=Array.from({length:530},(_,i)=>{
            const [userText,assistantText]=noise((i+k)%530);
            return {id:'event'+i,sessionId:'session'+Math.floor(i/5),userText,assistantText};
        });
        const a=k*5+1,b=120+17*k,c=360+11*k;
        const put=(i,x,y)=>Object.assign(log[i],{userText:x,assistantText:y});
        const code=['木牌','玻璃瓶','羽毛','贝壳','吊坠','绒布','手铃','铜币'][k];
        put(a,'那天'+noun+'活动上你给我一件礼物，是'+code+'。','那次送你的东西要好好保存。');
        put(a+1,'那是我第一次收到来自家人的祝福。','原来有这一层意思。');
        put(b,'先把'+code+'放在窗台。','好，我来锁窗。');
        put(c,'我把'+code+'从窗台收到阁楼了。','收到。');
        put(c+1,'昨晚起了大风，在那边安全些。','我理解。');
        for(let j=0;j<4;j++)put(480+j*8,'要不要去看看新活动？','我猜'+noun+'时你的礼物是一本诗集。');
        for(let j=0;j<3;j++){
            put(220+j*9,'周末借的快递已经送到了。','你上次问过'+code+'后来挪到哪里了，我猜是门外。');
            put(430+j*8,'还有什么要收的吗？','我记得你说过把'+code+'放在架子上，可能记错了。');
        }
        if(k%2)put(a-1,'我买了两张'+noun+'活动的票。','我们一起去吧。');
        return [
            {log,question:noun+'那天你送了我什么，为什么对我重要？',gold:[a,a+1]},
            {log,question:noun+'时你给我的礼物现在放在哪儿？',gold:[a,c]},
            {log,question:code+'后来挪到哪了，为什么？',gold:[c,c+1]},
            {log,question:'我当时说把'+code+'放哪儿，后来又放哪儿？',gold:[b,c]}
        ];
    });
}
function evaluate(data,p){
    let full=0,total=0,size=0;
    const trace=data.map(({log,question,gold})=>{
        const selected=selectContinuity(log,question,[],p);
        const hits=gold.filter(x=>selected.includes(x)).length;
        total+=hits; full+=Number(hits===gold.length);size+=selected.length;
        return {hits,selected};
    });
    return {p,full,total,size,trace};
}
function evolve(write){
    const data=corpus(),grid={recent:[1,2],neighbors:[1,2,3],follow:[0,1,2,3],actorWeight:[.12,.3,.55,.85],latest:[0,.35,1,2],slots:[6,8]};
    let best=evaluate(data,DEFAULT);
    const start=best;
    for(let i=1;i<=4;i++){
        const pool=[];
        for(const [key,values] of Object.entries(grid)) for(const v of values){
            if(best.p[key]!==v)pool.push(evaluate(data,{...best.p,[key]:v}));
        }
        const cmp=(a,b)=>b.full-a.full||b.total-a.total||a.size-b.size;
        const next=pool.filter(x=>x.trace.every((t,j)=>t.hits>=best.trace[j].hits)).sort(cmp)[0];
        const accepted=next&&cmp(next,best)<0;
        write(i,{parent:best,pool,accepted:!!accepted});
        if(!accepted)break;
        best=next;
    }
    return {start,best};
}
module.exports={evolve,corpus,evaluate};
