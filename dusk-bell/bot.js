/* 暮钟回廊的对手。每轮先在隐藏手牌前确定程序。模拟只接收公开统计与抽样牌，不接收对方真实的牌序。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'));
  else root.Conductor=factory(root.Bell);
})(globalThis,function(B){
  'use strict';
  const {E,cards}=B;
  const tiers={
    easy:{name:'学徒',samples:1,breadth:7,noise:6.5,show:'完整预告',tip:'能看到对手整轮安排，适合练习。'},
    normal:{name:'术士',samples:4,breadth:15,noise:2.2,show:'钟点预告',tip:'仅公开对手在钟点的动向。'},
    hard:{name:'宗师',samples:8,breadth:28,noise:.55,show:'隐藏',tip:'仅公开对手的牌组、手牌数与状态。'},
    plus:{name:'强化陪练',samples:16,breadth:60,noise:0,show:'隐藏',tip:'重点推演钟点攻防、并行斩杀与下轮资源。'}
  };
  function rng(seed){
    let x=(seed>>>0)||1;
    return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};
  }
  function shuffled(list,r){
    const out=list.slice();
    for(let i=out.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
    return out;
  }
  function profile(s,side) {
    const me=s[side], pool=me.list.slice();
    for(const item of [...me.discard,...me.burned]){
      const i=pool.indexOf(E.cardIdOf(item));if(i>=0)pool.splice(i,1);
    }
    return {pool,n:me.hand.length,energy:me.energy,cap:E.turnCapacity(s,side),core:me.core,hp:me.hp,shield:me.shield};
  }
  function rate(id,me,op) {
    switch(id){
      case 'shot':return 5;
      case 'spark':return 2;
      case 'pierce':return op.shield?9:4;
      case 'echo':return 5.5;
      case 'comet':return 6.4;
      case 'shield':return me.shield>10?3.9:5.9;
      case 'mirror':return 4.3;
      case 'heal':return Math.min(4.5,40-me.hp);
      case 'dawn':return me.hp>36?3.2:6;
      case 'chorus':return me.core==='binary'?5.3:3.5;
      case 'fuse':return 4.9;
      case 'split':return 3.2;
      default:return 2;
    }
  }
  function choice(h,me,op,turn,active) {
    const c=E.cardIdOf(h);
    if(c==='scripture' && active<E.turnCapacity({turn,you:me},'you') && me.energy>1) return 8.2;
    if(c==='meditate' && !me.wandPenalty && me.hp+me.shield>12 && turn<10 && !me.hand.some(x=>x.card==='meditate'))return 6.8;
    if(c==='heal')return Math.min(E.healAmountOf(h),40-me.hp)+.3;
    if(c==='split')return active>=3 && !me.hand.some(x=>x.card==='split')?6.5:1;
    return rate(c,me,op);
  }
  function draw(s,side,publicRival,tier,r) {
    const me=s[side];
    for(let i=0;i<20;i++){
      const qs=me.hand.filter(h=>E.isQuickCard(h)&&!B.quickError(s,side,h));
      if(!qs.length)break;
      const cap=E.turnCapacity(s,side);
      const active=me.hand.filter(h=>!E.isQuickCard(h)&&h.card!=='split'&&(h.card!=='heal'||me.hp<38)).length;
      const forks=me.hand.filter(h=>h.card==='split').length;
      const reserve=Math.min(active-Math.min(forks,Math.floor(active/2)),cap+forks);
      const spare=me.energy-reserve;
      const find=id=>qs.find(h=>h.card===id);
      let selected;
      if(spare>0 && E.actualHandCount(me)<me.handLimit)selected=find('scripture');
      if(!selected && spare>0)selected=find('memory')||find('recall');
      if(!selected && cap>1 && (cap>me.energy || active<cap || forks>0 && active<=cap+1))selected=find('respite');
      if(!selected)break;
      const result=B.instant(s,side,selected);
      if(result.needsChoice){
        let high=-Infinity, best=0;
        me.pendingInstant.entries.forEach((entry,i)=>{
          const score=choice(entry,me,publicRival,s.turn,active)+r()*tier.noise*.35;
          if(score>high){best=i;high=score;}
        });
        E.resolveInstantChoice(s,side,best);
      }
    }
  }

  // 每条支线按两格编译，故意留空的第二格也写入 null，避免吞掉主线的牌。
  function layout(order,forks,cap,energy,k,start=0,delay=0,single=false) {
    if(k>energy||k>forks.length||delay>cap)return null;
    const n=Math.min(order.length,2*k-(single?1:0));
    if(n<k||n<0)return null;
    const main=Math.min(order.length-n,cap-delay,energy-k);
    const line=[];
    if(delay)line.push(null);
    let at=0;
    for(let i=0;i<Math.min(start,main);i++)line.push(order[at++]);
    for(let i=0;i<k;i++) {
      line.push(forks[i],order[at++]);
      line.push(i<n-k?order[at++]:null);
    }
    for(let i=start;i<main;i++)line.push(order[at++]);
    return line;
  }
  function proposals(s,side,cap,energy,op,r,tier) {
    const me=s[side], forks=me.hand.filter(c=>c.card==='split');
    const all=me.hand.filter(h=>!E.isQuickCard(h)&&h.card!=='split').concat(me.spark);
    const rating=h=>rate(h.card,me,op);
    const first=all.slice().sort((a,b)=>rating(b)-rating(a));
    const k=Math.min(forks.length,Math.floor(all.length/2),energy);
    const plans=[],seen=new Set();
    function offer(seq) {
      if(!seq || !seq.length)return;
      const key=seq.map(h=>h?h.card==='heal'?E.healAmountOf(h):h.card:'_').join('/');
      if(seen.has(key))return;
      seen.add(key);
      plans.push(B.compile(s,side,seq));
    }
    const attacks=first.slice().sort((a,b)=>(cards[b.card].kind==='attack')-(cards[a.card].kind==='attack'));
    const types=[first,attacks,first.slice().sort((a,b)=>(cards[a.card].kind==='attack')-(cards[b.card].kind==='attack')),
      first.slice().sort((a,b)=>cards[a.card].speed-cards[b.card].speed)];
    for(const order of types.slice(0,tier===tiers.easy?1:4)){
      for(let j=0;j<=k;j++){
        offer(layout(order,forks,cap,energy,j));
        if(j)offer(layout(order,forks,cap,energy,j,1,0,true));
        if(s.bell>1&&cap>1)offer(layout(order,forks,cap,energy,j,0,1));
      }
    }
    for(let i=0;i<tier.breadth;i++){
      const sorted=shuffled(all,r);
      const j=k ? (i%3===0?Math.floor(r()*(k+1)):k) : 0;
      const shift=j && i%2 ? Math.floor(r()*Math.max(1,Math.min(s.bell,cap+1))) : 0;
      const delay=cap>1 && s.bell>1 && i%5===1?1:0;
      offer(layout(sorted,forks,cap,energy,j,shift,delay,j && i%4===0));
    }
    if(!plans.length)offer([]);
    if(!plans.length)plans.push(B.compile(s,side,[]));
    return plans;
  }

  // 估计本轮对方可能排出的攻击与盾。上轮公开信息取样后不再更改。
  function predict(s,rival,info,tier,r) {
    const models=[];
    const op=s[B.other(rival)];
    for(let i=0;i<tier.samples;i++){
      const hand=shuffled(info.pool,r).slice(0,info.n);
      const a=hand.filter(id=>!cards[id].quick && id!=='split').concat('spark');
      const forks=hand.filter(id=>id==='split');
      const k=Math.min(forks.length,Math.floor(a.length/2),info.energy);
      const order=a.map(card=>({card,v:rate(card,info,op)+r()*5})).sort((x,y)=>y.v-x.v);
      const seq=layout(order,forks,info.cap,info.energy,k,i%2,0,false);
      models.push(B.compile(s,rival,seq||[]));
    }
    return models;
  }
  function value(p,t) {
    const health=p.hp+Math.min(p.shield,20)*.71;
    return health-.72*Math.max(0,10-health)-2*Math.max(0,t-9-p.hp);
  }
  function future(s,side,plan,med) {
    const me=s[side], spent=new Set(plan.tokens.filter(Boolean).map(h=>h.uid));
    let saved=0,held=0,fork=0;
    for(const h of me.hand){
      if(spent.has(h.uid)||h===med||h.card==='heal'&&E.healAmountOf(h)>=6)continue;
      held++;
      if(h.card==='split'){fork++;if(fork===1)saved+=.36;}
      else saved+=cards[h.card].quick ? .9 : 1;
    }
    const phase=E.phaseForTurn(s.turn+1);
    const raw=phase.draw+saved+(med?2:0);
    const over=Math.max(0,held+phase.draw-phase.capacity-2);
    const usable=Math.min(raw,phase.capacity+1);
    const discount=s.turn>=10 ? .6 : 1;
    return discount*((usable-phase.draw)*2.8+(raw-usable)*1.1-1.4*Math.max(0,fork-1)-over*3.1);
  }
  function choose(s,side,key,random,visible) {
    const r=random||rng(s.turn*15485863), tier=tiers[key]||tiers.normal;
    const me=s[side], rival=B.other(side), info=visible||profile(s,rival);
    if(s.status!=='programming'||me.pendingInstant)throw Error('不能在结算中编程');
    draw(s,side,info,tier,r);
    const models=predict(s,rival,info,tier,r);
    const med=me.hand.find(h=>h.card==='meditate' && !B.quickError(s,side,h));
    let choice=null, best=-Infinity, prepare=false;
    for(const prep of med?[null,med]:[null]){
      const cap=E.turnCapacity(s,side)-(prep?1:0), budget=me.energy-(prep?1:0);
      const candidates=proposals(s,side,cap,budget,info,r,tier);
      for(const p of candidates) {
        let score=0;
        const reserve=future(s,side,p,prep);
        for(const q of models) {
          const res=side==='you'?B.duel(s,p,q,false):B.duel(s,q,p,false);
          if(res.winner){
            score+=res.winner==='draw'?0:res.winner===side?90+.12*res[side].hp:-90-.12*res[rival].hp;
          }else{
            score+=value(res[side],s.turn)-value(res[rival],s.turn)+reserve;
          }
        }
        score=score/models.length+(r()-.5)*tier.noise-.002*p.tokens.length;
        if(score>best){best=score;choice=p;prepare=prep;}
      }
    }
    if(prepare)B.instant(s,side,prepare);
    return choice.tokens;
  }
  return {tiers,profile,choose,rng,shuffled,layout};
});
