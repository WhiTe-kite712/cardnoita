'use strict';
// node balance.cjs [每对种子数] [起点] [难度] [并发] [自定义配置 JSON 文件] [报告 JSON 文件]
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const B=require('./rules'), A=require('./bot'),fs=require('node:fs');
const {randomFor}=require('./practice');
const assert=require('node:assert/strict');
const sides=B.sides;
const sum=xs=>xs.reduce((a,b)=>a+b,0),mean=xs=>sum(xs)/xs.length;
const round=x=>Math.round(x*100)/100, pct=x=>round(100*x);
const inc=(obj,k,n=1)=>obj[k]=(obj[k]||0)+n;

function play(seed, specs, tier, foeFirst=false){
  const s=B.create(seed,...specs);
  const stats=sides.map(()=>({rings:0,waits:0,empty:0,extra:0,parallels:0,stuck:0,casts:{},lost:0,quick:0}));
  while(s.status!=='over'){
    assert(s.turn<55,'turn limit reached');
    const pub=sides.map(side=>A.profile(s,side));
    // 额外的盲测中按网页实际顺序由对手先锁招，两方仍然只看开局的公开信息。
    const tokens=[];
    for(const i of foeFirst?[1,0]:[0,1]){
      const side=sides[i];
      const a=stats[i];
      const free=s[side].hand.filter(h=>!B.E.isQuickCard(h)).length;
      if(!free)a.stuck++;
      const rng=randomFor(seed,s.turn,i);
      const seq=A.choose(s,side,Array.isArray(tier)?tier[i]:tier,rng,pub[1-i]);
      if(!seq.some(Boolean))a.empty++;
      const used=seq.filter(Boolean);
      for(const h of used)inc(a.casts,h.card);
      for(const h of s.turnInfo.instantPlays[side]){inc(a.casts,h.card);a.quick++;}
      a.lost+=s.turnInfo.burned[side];
      tokens[i]=seq;
    }
    const res=B.play(s,...tokens);
    for(const [i,side] of sides.entries()){
      const a=stats[i], p=s[side];
      a.extra+=p.energy;
      if(res.frames.some(frame=>frame[side].row.labels.includes('等待')))a.waits++;
      if(res.frames.some(frame=>frame[side].row.n>=2))a.parallels++;
      if(res.frames.some(frame=>frame[side].row.ring))a.rings++;
      if(!res.winner){
        const total=p.hand.length+p.discard.length+p.deck.length+p.burned.length;
        assert.equal(total,25,'deck conservation '+seed+' '+side);
      }
    }
    if(s.status==='resolved')B.advance(s);
  }
  return {turn:s.turn,score:s.winner==='you'?1:s.winner==='draw' ? .5 : 0,stats};
}
function pair(seed,l,r,tier,secondTier,foeFirst=false) {
  const a=play(seed,[l,r],[tier,secondTier],foeFirst),b=play(seed,[r,l],[secondTier,tier],foeFirst);
  return [a,b];
}
function options(path) {
  if(!path||path==='-')return {};
  return JSON.parse(fs.readFileSync(path,'utf8'));
}
function specsFrom(config) {
  if(config.numbers) Object.assign(B.values,config.numbers);
  if(config.cards)for(const [id,data] of Object.entries(config.cards)) Object.assign(B.cards[id],data);
  const defs=config.lists||B.lists;
  const result={};
  for(const [key,c] of Object.entries(defs)) {
    const spec=typeof c==='string'?{base:c}:c;
    const ref=B.lists[spec.base||key];
    const counts={...(spec.counts||ref.counts),...spec.replace};
    for(const [id,n] of Object.entries(spec.delta||{}))counts[id]=(counts[id]||0)+n;
    const deck=B.expand(counts);
    assert.equal(B.validate(deck),'',key+' '+B.validate(deck));
    result[key]={core:spec.core||ref.core,deck};
  }
  return result;
}
if(!isMainThread && require.main===module) {
  const {jobs,config,tier}=workerData;
  const specs=specsFrom(config);
  const out=[];
  for(const task of jobs) {
    const [id,left,right,seed]=task;
    out.push([id,seed,pair(seed,specs[left],specs[right],tier,config.tier2||tier,config.foeFirst)]);
    if(out.length>=32) parentPort.postMessage(out.splice(0));
  }
  parentPort.postMessage(out);
} else if(require.main===module) {
  const n=Number(process.argv[2]||160),start=Number(process.argv[3]||412000),tier=process.argv[4]||'plus',
    workers=Number(process.argv[5]||4),config=options(process.argv[6]),target=process.argv[7];
  assert(n>0 && n<=50000 && workers>=1 && workers<=12 && A.tiers[tier]);
  const specs=specsFrom(config);
  const deckKeys=Object.keys(specs);
  const pairs=config.pairs||deckKeys.flatMap((a,i)=>deckKeys.slice(i+1).map(b=>[a,b]));
  const jobs=pairs.flatMap(([a,b],i)=>Array.from({length:n},(_,j)=>[i,a,b,start+j]));
  const received=[];
  const begin=Date.now();let done=0;
  for(let i=0;i<workers;i++)new Worker(__filename,{workerData:{jobs:jobs.filter((_,j)=>j%workers===i),tier,config}})
    .on('message',items=>{for(const row of items)received.push(row);})
    .on('exit',code=>{assert.equal(code,0);if(++done===workers)report();});
  function report(){
    assert.equal(received.length,jobs.length);
    received.sort(([i,a],[j,b])=>i-j||a-b);
    const totals={};for(const k of deckKeys)totals[k]={turns:0,games:0,points:0,casts:{}};
    const allTurns=[],result=[];
    function addDeck(key,data,pts,turns){
      const total=totals[key];total.games++;total.turns+=turns;total.points+=pts;
      for(const [k,v] of Object.entries(data))if(k==='casts'){
        for(const [card,n] of Object.entries(v))inc(total.casts,card,n);
      }else inc(total,k,v);
    }
    for(const [i,[left,right]] of pairs.entries()){
      let wins=0,losses=0,draws=0,first=0;
      const scores=[],lengths=[];
      for(const [idx,seed,[a,b]] of received){
        if(idx!==i)continue;
        scores.push((1+a.score-b.score)/2);
        first+=a.score+b.score;
        for(const [x,offset] of [[a,0],[b,1]]) {
          const p=offset?1-x.score:x.score;
          if(p===1)wins++;else if(p===0)losses++;else draws++;
          lengths.push(x.turn);allTurns.push(x.turn);
          addDeck(left,x.stats[offset],p,x.turn);
          addDeck(right,x.stats[1-offset],1-p,x.turn);
        }
      }
      const avg=mean(scores);
      const ci=n===1?null:round(196*Math.sqrt(sum(scores.map(p=>(p-avg)**2))/(n*(n-1))));
      result.push({left,right,wins,losses,draws,pct:pct(avg),ci,turns:round(mean(lengths)),first:pct(first/(2*n)),early:pct(lengths.filter(t=>t<=3).length/lengths.length),late:pct(lengths.filter(t=>t>=11).length/lengths.length)});
    }
    const data={n,start,tier,config,results:result,decks:{},turns:{},summaries:[]};
    for(const t of allTurns)inc(data.turns,t);
    for(const [key,item] of Object.entries(totals)) {
      if(!item.turns)continue;
      const summary={deck:key,n:item.games,points:pct(item.points/item.games),turns:round(item.turns/item.games),
        rings:pct(item.rings/item.turns),parallel:pct(item.parallels/item.turns),wait:pct(item.waits/item.turns),
        empty:pct(item.empty/item.turns),noSpell:pct(item.stuck/item.turns),overflow:round(item.lost/item.games),
        leftover:round(item.extra/item.turns),instant:round(item.quick/item.games)};
      data.decks[key]={...specs[key],...item};
      data.summaries.push(summary);
    }
    console.table(result);console.table(data.summaries);
    console.log(JSON.stringify(data.turns),'games',allTurns.length,'mean',round(mean(allTurns)),'sec',(Date.now()-begin)/1000);
    if(target)fs.writeFileSync(target,JSON.stringify(data,null,2)+'\n','utf8');
  }
}
module.exports={play,pair,specsFrom};
