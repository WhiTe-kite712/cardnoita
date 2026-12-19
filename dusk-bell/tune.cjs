'use strict';
// 在合法构筑内反复替换卡牌，寻找能同时压制三套预设的反例。
// 每轮选拔使用新种子。复选后锁定牌表再进入留出测试，留出结果不参与选牌。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');
const B=require('./rules'),A=require('./bot'),C=require('./circuit'),{pair}=require('./balance.cjs');
const rounds=8,width=18,shortlist=4;
function check(code,n,start){
  const spec=C.decode(code),vs={},totals=Array(n).fill(0);
  for(const key of B.keys){
    let wins=0,losses=0,draws=0,turns=0,early=0,max=0;
    for(let i=0;i<n;i++){
      const [a,b]=pair(start+i,spec,B.lists[key],'plus','plus');
      for(const x of [a.score,1-b.score]){
        if(x===1)wins++;else if(x===0)losses++;else draws++;
        totals[i]+=x;
      }
      early+=Number(a.turn<=3)+Number(b.turn<=3);
      max=Math.max(max,a.turn,b.turn);turns+=a.turn+b.turn;
    }
    vs[key]={wins,losses,draws,score:(wins+.5*draws)/(2*n),mean:turns/(2*n),early,max};
  }
  const score=totals.reduce((a,b)=>a+b,0)/(6*n),floor=Math.min(...Object.values(vs).map(x=>x.score));
  const interval=1.96*Math.sqrt(totals.reduce((s,j)=>s+(j/6-score)**2,0)/(n*(n-1)));
  return {code,core:spec.core,vs,score,interval,floor,fitness:.8*score+.2*floor};
}
function alter(code,r){
  const spec=C.decode(code),deck=spec.deck.slice();
  for(let i=0;i<50;i++){
    const pos=Math.floor(r()*deck.length),id=B.ids[Math.floor(r()*B.ids.length)];
    if(deck[pos]===id)continue;
    const attempt=deck.slice();attempt[pos]=id;
    if(!B.validate(attempt))return C.encode({deck:attempt,core:spec.core});
  }
  return code;
}
if(!isMainThread){
  parentPort.on('message',({codes,n,start})=>parentPort.postMessage(codes.map(c=>check(c,n,start))));
}else{
  const agents=Array.from({length:6},()=>new Worker(__filename));
  const random=A.rng(348191);
  async function score(list,n,start){
    const parts=await Promise.all(agents.map((w,i)=>new Promise((resolve,reject)=>{
      const failed=e=>reject(e);
      w.once('message',s=>{w.removeListener('error',failed);resolve(s);});
      w.once('error',failed);
      w.postMessage({codes:list.filter((_,k)=>k%agents.length===i),n,start});
    })));
    const rows=parts.flat();
    assert.equal(rows.length,list.length);
    return rows.sort((a,b)=>b.fitness-a.fitness||a.code.localeCompare(b.code));
  }
  async function main(){
    const seeds=require('./stress.json').validation.results.map(x=>x.spec);
    const data={rounds,width,shortlist,initial:[],history:[]};
    let pool=B.keys.flatMap(core=>{
      const seedsForCore=seeds.filter(d=>d.core===core);
      return [...new Set([B.lists[core],C.rivals[core],...seedsForCore].map(C.encode))];
    });
    data.initial=pool;
    for(let generation=0;generation<rounds;generation++){
      const batch=B.keys.flatMap(core=>{
        const keep=pool.filter(c=>C.decode(c).core===core);
        const candidate=new Set(keep);
        for(let i=0;i<5000&&candidate.size<width;i++){
          let next=alter(keep[i%keep.length],random);
          if(i%2)next=alter(next,random);
          candidate.add(next);
        }
        assert.equal(candidate.size,width);
        return [...candidate];
      });
      const start=601051+generation*101,n=36;
      const ranking=await score(batch,n,start);
      pool=B.keys.flatMap(k=>ranking.filter(d=>d.core===k).slice(0,shortlist).map(e=>e.code));
      data.history.push({generation,start,n,selected:pool});
      console.log('Round',generation+1,'complete',pool[0],pool[shortlist],pool[shortlist*2]);
    }
    data.selection={n:260,start:622051};
    const results=await score(pool,data.selection.n,data.selection.start);
    data.selection.results=results;
    const frozen=B.keys.map(k=>results.find(x=>x.core===k).code);
    data.holdout={n:1050,start:641051};
    const final=await score(frozen,data.holdout.n,data.holdout.start);
    data.holdout.results=final;
    for(const d of final)console.log(d.code,'score',d.score.toFixed(4),'±',d.interval.toFixed(4),Object.values(d.vs).map(x=>x.score.toFixed(4)));
    fs.writeFileSync(path.join(__dirname,'tuned-decks.json'),JSON.stringify(data,(k,v)=>typeof v==='number'?+v.toFixed(6):v,2)+'\n');
  }
  main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>agents.forEach(w=>w.terminate()));
}
