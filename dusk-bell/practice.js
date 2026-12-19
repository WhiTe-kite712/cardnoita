/* 工坊试打。使用固定种子轮换双方位置。两个决策器均从轮初的公开牌表出发。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'),require('./bot'));
  else root.Practice=factory(root.Bell,root.Conductor);
})(globalThis,function(B,A){
  'use strict';
  function overview(deck,core){
    const n=deck.length;
    const number=predicate=>deck.filter(id=>predicate(id,B.cards[id])).length;
    const blows=number((id,d)=>d.kind==='attack');
    const cover=number(B.isGuard);
    const sync=number(id=>id==='split'||id==='echo');
    const includes=k=>deck.includes(k);
    let tip='';
    if(n<25)tip='还需加入 '+(25-n)+' 张。';
    else if(core==='tide'&&cover<5)tip='潮镜依赖盾疗。试着补镜盾或晨曦，提高踩中钟点的机会。';
    else if((core==='binary'||includes('chorus'))&&sync<4)tip='双星或合击弹需要同刻多发。建议增加分裂或回声弹。';
    else if(blows<7)tip='主动攻击较少。普通子弹、陨星适合稳定输出。';
    else if(cover<3)tip='防守牌偏少。可以加入护盾，减少对方并行爆发的威胁。';
    else if(!includes('pierce'))tip='没有穿甲弹。对手积累护盾时可能难以突破。';
    else if(core==='ember'&&includes('fuse'))tip='引信后接一刻攻击。陨星需要两刻，直接接在引信后面会错过引爆。';
    else tip=B.lists[core].tip;
    // 首四张至少有一张手牌攻击的精确组合概率，基础弹和即时效果不计。
    let missed=1;
    for(let i=0;i<4&&n>=4;i++)missed*=Math.max(0,n-blows-i)/(n-i);
    return {blows,cover,sync,tip,chance:n===25?(100*(1-missed)).toFixed(1):null};
  }
  const randomFor=(seed,turn,i)=>A.rng((Math.imul(seed,2654435761)+turn*1597334677+i*141650939)>>>0);
  function single(seed,you,foe){
    const s=B.create(seed,you,foe);
    while(s.status!=='over'){
      const info=B.sides.map(k=>A.profile(s,k));
      const plans=B.sides.map((k,i)=>A.choose(s,k,'normal',randomFor(seed,s.turn,i),info[1-i]));
      B.play(s,...plans);
      if(s.status==='resolved')B.advance(s);
    }
    return {turn:s.turn,score:s.winner==='you'?1:s.winner==='draw'?.5:0};
  }
  function trial(spec,pairs=20,start=354001,group=B.lists){
    // 同一副牌无论经过何种编辑或导入路径，都按图鉴顺序洗牌。保证换边可比较。
    function normalize(d){
      const numbers=B.count(d.deck);
      return {core:d.core,deck:B.ids.flatMap(id=>Array(numbers[id]||0).fill(id))};
    }
    const candidate=normalize(spec);
    const keys=Object.keys(group);
    const opponents=Object.fromEntries(keys.map(key=>[key,normalize(group[key])]));
    let step=0;
    const results=keys.map(key=>({key,wins:0,draws:0,losses:0,turns:0}));
    const total=2*pairs*keys.length;
    const next=()=>{
      if(step===total)return false;
      const row=results[Math.floor(step/2)%keys.length];
      const swap=step%2;
      const other=opponents[row.key];
      const seed=start+Math.floor(step/(2*keys.length));
      const r=swap?single(seed,other,candidate):single(seed,candidate,other);
      const score=swap?1-r.score:r.score;
      if(score===.5)row.draws++;else if(score===1)row.wins++;else row.losses++;
      row.turns+=r.turn;
      step++;return true;
    };
    return {results,total,next,get done(){return step;}};
  }
  function summary(rows){
    const games=rows.reduce((n,r)=>n+r.wins+r.draws+r.losses,0);
    const points=rows.reduce((n,r)=>n+r.wins+.5*r.draws,0);
    return {games,points,pct:games?100*points/games:0};
  }
  function difference(source,updated){
    const a=B.count(source.deck),b=B.count(updated.deck),changes=[];
    if(source.core!==updated.core)changes.push(B.cores[source.core].name+' → '+B.cores[updated.core].name);
    for(const id of B.ids){
      const d=(b[id]||0)-(a[id]||0);
      if(d)changes.push(B.cards[id].name+' '+(d>0?'+':'')+d);
    }
    return changes.join('、')||'牌组未变';
  }
  return {overview,randomFor,single,trial,summary,difference};
});
