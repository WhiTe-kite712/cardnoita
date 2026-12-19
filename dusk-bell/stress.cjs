'use strict';
// node stress.cjs [每对初筛种子数，默认 64] [独立复测种子数，默认 360]
// 每种杖芯生成 4 类各 8 套合法自组牌。每组初筛第一名用不同的随机种子再测。
// 定向抽样只用于寻找反例，不能估计玩家实战胜率。
const B=require('./rules'),A=require('./bot'),assert=require('node:assert/strict');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const {pair}=require('./balance.cjs'),fs=require('node:fs'),path=require('node:path');
const picks={
  burst:['shot','comet','pierce','fuse','echo','split','chorus','scripture','memory'],
  guard:['shield','mirror','heal','dawn','comet','pierce','recall','memory','split'],
  flow:['scripture','meditate','memory','recall','respite','shield','pierce','split','comet'],
  parallel:['chorus','echo','split','shield','comet','fuse','shot','memory','scripture']
};
const groups=Object.keys(picks);
function create(core,kind,seed){
  const r=A.rng(seed),pool=B.ids.flatMap(id=>Array(B.cards[id].quick?2:3).fill(id));
  const bias=picks[kind];
  const seq=pool.map(id=>({id,value:r()+(bias.includes(id)?.72:0)})).sort((a,b)=>b.value-a.value);
  const deck=[];
  for(const {id} of seq){
    if(B.isGuard(id)&&deck.filter(B.isGuard).length===8)continue;
    deck.push(id);if(deck.length===25)break;
  }
  assert.equal(B.validate(deck),'');
  return {core,kind,seed,deck};
}
if(!isMainThread){
  const {jobs,n,start}=workerData;
  for(const spec of jobs){
    const vs={};
    let points=0,turns=0,max=0,early=0;
    for(const k of B.keys){
      let wins=0,losses=0,draws=0;
      for(let seed=start;seed<start+n;seed++){
        const [a,b]=pair(seed,spec,B.lists[k],'plus','plus');
        for(const score of [a.score,1-b.score]){
          if(score===1)wins++;else if(score===0)losses++;else draws++;
          points+=score;
        }
        turns+=a.turn+b.turn;max=Math.max(max,a.turn,b.turn);early+=Number(a.turn<=3)+Number(b.turn<=3);
      }
      vs[k]={wins,losses,draws,score:+(100*(wins+draws*.5)/(2*n)).toFixed(2)};
    }
    const games=6*n;
    parentPort.postMessage({spec,score:+(100*points/games).toFixed(2),average:+(turns/games).toFixed(2),max,early,vs});
  }
}else if(require.main===module){
  const n=Number(process.argv[2]||64),hold=Number(process.argv[3]||360);
  const list=B.keys.flatMap((core,k)=>groups.flatMap((name,i)=>Array.from({length:8},(_,j)=>create(core,name,75061+1009*(32*k+8*i+j)))));
  async function run(items,n,start){
    const all=[];
    await Promise.all(Array.from({length:6},(_,slot)=>new Promise((resolve,reject)=>{
      const w=new Worker(__filename,{workerData:{n,start,jobs:items.filter((_,i)=>i%6===slot)}});
      w.on('message',r=>all.push(r)).on('error',reject).on('exit',code=>code?reject(new Error('worker failed')):resolve());
    })));
    assert.equal(all.length,items.length);
    return all.sort((a,b)=>b.score-a.score||a.spec.seed-b.spec.seed);
  }
  (async()=>{
    const first=await run(list,n,210101), winners=[];
    for(const k of B.keys)for(const g of groups)winners.push(first.find(row=>row.spec.core===k&&row.spec.kind===g).spec);
    const last=await run(winners,hold,265101);
    const output={simulation:'plus',screen:{start:210101,n,size:first.length,results:first.map(row=>[row.spec.seed,row.score])},
      validation:{start:265101,n:hold,size:last.length,results:last}};
    fs.writeFileSync(path.join(__dirname,'stress.json'),JSON.stringify(output,null,2)+'\n');
    for(const v of last)console.log(v.spec.core,v.spec.kind,v.spec.seed,v.score,v.average,...Object.values(v.vs).map(x=>x.score));
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
module.exports={create};
