'use strict';
// 交叉强度比较，或用三档策略逐关挑战连战。无需外部依赖。
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const B=require('./rules'),A=require('./bot'),C=require('./circuit'),P=require('./practice');
const {pair}=require('./balance.cjs');

function contest(seed,spec,opponent){
  const [a,b]=pair(seed,spec,spec,'plus',opponent);
  return {points:[a.score,1-b.score],rounds:a.turn+b.turn};
}
function playStage(run,level,retry){
  const {deck,enemy,tier,seed}=C.next(run);
  const s=B.create(seed,deck,enemy);
  while(s.status!=='over'){
    const publicInfo=A.profile(s,'foe');
    const foe=A.choose(s,'foe',tier,P.randomFor(seed,s.turn,1),A.profile(s,'you'));
    // 第二次挑战仍是同一手牌，挑战者改变决策采样，对手的开局与初次一致。
    const own=A.choose(s,'you',level,P.randomFor(seed+(retry?497:0),s.turn,0),publicInfo);
    B.play(s,own,foe);
    if(s.status==='resolved')B.advance(s);
  }
  return s.winner;
}
function attempt(seed,spec,level){
  let current=C.initial(String(seed).padStart(6,'0'),spec),retry=false;
  assert(current);
  const wins=[0,0,0],games=[0,0,0];
  for(let j=0;current;j++){
    assert(j<80,'too many consecutive draws');
    const outcome=playStage(current,level,retry);
    games[current.stage]++;
    if(outcome==='you')wins[current.stage]++;
    retry=outcome==='foe';
    current=C.after(current,outcome);
    if(current?.phase==='trade')current=C.change(current);
  }
  return {wins,games};
}
function evaluate(){
  if(!isMainThread){
    const {jobs,mode}=workerData;
    for(const [seed,k,level] of jobs){
      const spec=B.lists[k],d=mode==='tiers'?contest(seed,spec,level):attempt(seed,spec,level);
      parentPort.postMessage({k,seed,level,...d});
    }
    return;
  }
  const mode=process.argv[2]||'tiers',campaign=mode==='routes';
  assert(['routes','tiers'].includes(mode));
  const n=Number(process.argv[3]||(campaign?240:550)),start=Number(process.argv[4]||(campaign?510001:226051));
  assert(n>1&&n<50000&&start>0&&start+n<=1000000);
  const levels=campaign?['normal','hard','plus']:['easy','normal','hard'];
  const jobs=Array.from({length:n},(_,i)=>levels.flatMap(level=>B.keys.map(key=>[start+i,key,level]))).flat();
  let running=6;
  const out=[];
  for(let worker=0;worker<6;worker++){
    new Worker(__filename,{workerData:{mode,jobs:jobs.filter((_,j)=>j%6===worker)}})
      .on('message',item=>out.push(item))
      .on('exit',code=>{assert.equal(code,0);if(--running===0)report();});
  }
  function report(){
    assert.equal(out.length,jobs.length);
    const results=[],pct=v=>+(100*v).toFixed(3);
    for(const level of levels)for(const key of [...B.keys,'all']){
      const a=out.filter(r=>r.level===level&&(key==='all'||key===r.k));
      if(campaign){
        const stages=C.levels.map((enemy,i)=>{
          const entered=i===0?a.length:a.filter(r=>r.wins[i-1]).length;
          const victories=a.filter(r=>r.wins[i]).length;
          return {enemy,entered,victories,played:a.reduce((s,r)=>s+r.games[i],0),pct:entered?pct(victories/entered):0};
        });
        results.push({level,key,attempts:a.length,clears:stages[2].victories,rate:pct(stages[2].victories/a.length),stages});
      }else{
        const pts=a.flatMap(x=>x.points),wins=pts.filter(x=>x===1).length,losses=pts.filter(x=>x===0).length,draws=pts.length-wins-losses;
        const mean=(wins+draws*.5)/pts.length;
        const scores=Array.from({length:n},(_,i)=>{
          const bag=a.filter(x=>x.seed===start+i).flatMap(x=>x.points);
          return bag.reduce((s,j)=>s+j,0)/bag.length;
        });
        const ci=pct(1.96*Math.sqrt(scores.reduce((s,j)=>s+(j-mean)**2,0)/(n*(n-1))));
        results.push({opponent:level,key,games:pts.length,wins,losses,draws,score:pct(mean),margin:ci});
      }
    }
    const file=path.join(__dirname,mode+'.json');
    fs.writeFileSync(file,JSON.stringify({mode,n,start,results},null,2)+'\n');
    for(const row of results.filter(x=>x.key==='all'))console.log(JSON.stringify(row));
  }
}
if(require.main===module)evaluate();
module.exports={contest,playStage,attempt};
