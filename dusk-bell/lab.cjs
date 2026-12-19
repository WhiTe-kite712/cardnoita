'use strict';
// 批量试算参数。工作线程只在内存调整参数，每次按相同种子、同一份牌库配对。
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const B=require('./rules'), {pair,specsFrom}=require('./balance.cjs');
const fs=require('node:fs');
if(!isMainThread){
  const base={...B.values}, cardBase=structuredClone(B.cards);
  const result=[];
  for(const task of workerData.jobs) {
    const {config,ti,start,n,tier}=task;
    Object.assign(B.values,base);
    for(const id of Object.keys(cardBase))Object.assign(B.cards[id],cardBase[id]);
    const specs=specsFrom(config), keys=Object.keys(specs);
    const pairs=config.pairs||keys.flatMap((k,i)=>keys.slice(i+1).map(j=>[k,j]));
    for(const [a,b] of pairs){
      const line={id:ti,a,b,w:0,l:0,d:0,ss:0,turns:0,early:0,late:0,rings:0,para:0,waits:0};
      for(let seed=start;seed<start+n;seed++){
        const [x,y]=pair(seed,specs[a],specs[b],tier,tier);
        line.ss+=((x.score+1-y.score)/2)**2;
        for(const p of [x.score,1-y.score]) {if(p===1)line.w++;else if(p===0)line.l++;else line.d++;}
        for(const p of [x,y]){
          line.turns+=p.turn;line.early+=Number(p.turn<=3);line.late+=Number(p.turn>=11);
          for(const stat of p.stats){line.rings+=stat.rings;line.para+=stat.parallels;line.waits+=stat.waits;}
        }
      }
      result.push(line);
    }
  }
  parentPort.postMessage(result);
}else{
  const configs=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const n=Number(process.argv[3]||100), start=Number(process.argv[4]||151001),tier=process.argv[5]||'plus', nw=Number(process.argv[6]||6);
  const jobs=Object.entries(configs).flatMap(([id,config])=>Array.from({length:nw},(_,j)=>({ti:id,config,n:Math.floor((j+1)*n/nw)-Math.floor(j*n/nw),start:start+Math.floor(j*n/nw),tier})));
  const rows={};let done=0;
  for(let i=0;i<nw;i++) new Worker(__filename,{workerData:{jobs:jobs.filter((_,j)=>j%nw===i)}}).on('message',lines=>{
    for(const l of lines){
      const id=l.id+':'+l.a+'-'+l.b;
      if(!rows[id])rows[id]={...l};
      else for(const [k,v] of Object.entries(l))if(typeof v==='number')rows[id][k]+=v;
    }
    if(++done===nw){
      const all=Object.values(rows).map(l=>{
        const pt=(l.w+l.d*.5)/(2*n), pct=f=>+(f*100).toFixed(2);
        return {test:l.id,a:l.a,b:l.b,score:pct(pt),ci:pct(1.96*Math.sqrt((l.ss/n-pt*pt)/(n-1))),
          turns:+(l.turns/n/2).toFixed(1),draw:pct(l.d/n/2),early:pct(l.early/n/2),late:pct(l.late/n/2),rings:pct(l.rings/l.turns/2),para:pct(l.para/l.turns/2),wait:pct(l.waits/l.turns/2)};
      });
      console.log('n/side',n,'tier',tier,'seed',start);
      for(const r of all)console.log(r.test, r.a,r.b,r.score,'±',r.ci,'turns',r.turns,'draw',r.draw,'early',r.early,'late',r.late);
      if(process.argv[7])fs.writeFileSync(process.argv[7],JSON.stringify({n,start,tier,all,configs},null,2)+'\n');
    }
  });
}
