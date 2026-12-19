/* 暮钟回廊。调用起源 v1.1.5 的编译、手牌、抽取、能量与即时法术模块。
 * 在独立页面 / 进程中注册拓展卡。双方共用同一套结算函数，推演只省略日志。 */
(function (root, factory) {
  if (typeof module==='object' && module.exports)
    module.exports=factory(require('../releases/v1.1.5/cardnoita-origins-base/js/engine'));
  else root.Bell=factory(root.Cardnoita.engine);
})(globalThis, function (E) {
  'use strict';
  const sides=['you','foe'];
  const values={ember:3,tide:2,binaryShot:3,binaryWard:2,chorus:7,copyLimit:3,guardLimit:8,
    echo:3,fuse:5,counter:4,opening:4,shieldLimit:Infinity,mirrorLimit:4,
    half:true,aftershield:7,startShield:0};
  const other=s=>s==='you'?'foe':'you';
  const bells=[2,1,2,3,2,4,1,3,4,2,5,3,6,2,4,1];
  function bell(t){return t<=10?bells[t-1]:bells[10+(t-11)%6];}
  const cores={
    ember:{name:'余烬',icon:'ember',color:'#ffae69',desc:'钟点打出攻击，追加 3 点普通伤害。'},
    tide:{name:'潮镜',icon:'tide',color:'#74dfeb',desc:'钟点施放护盾或治疗，额外获得 2 点护盾。'},
    binary:{name:'双星',icon:'binary',color:'#d0a0ff',desc:'钟点有两道法术同时生效，追加 3 点普通伤害和 2 点护盾。'}
  };
  const extra=[
    ['comet','陨星','attack',2,7,0,0,'延迟一刻，造成 7 点伤害。'],
    ['echo','回声弹','attack',1,2,0,0,'本刻打 2，下一刻再打 3。回声也能触发钟点。'],
    ['chorus','合击弹','attack',1,3,0,0,'造成 3 点伤害。同刻有另一道己方法术时改为 7 点。'],
    ['mirror','镜盾','defense',1,0,3,0,'获得 3 盾。对方同刻有攻击时，反击 4 点。'],
    ['fuse','引信','attack',1,2,0,0,'造成 2 点伤害。紧接着的下一刻若有己方攻击，追加 5 点。'],
    ['dawn','晨曦','support',2,0,4,3,'延迟一刻，获得 4 盾并恢复 3 点生命。'],
    ['spark','基础弹','attack',1,2,0,0,'每轮一发，造成 2 点伤害。不计入手牌，不进回收区。']
  ];
  const cards=E.CARDS;
  for(const [id,name,kind,speed,power,shieldGain,heal,desc] of extra){
    cards[id]={id,name,kind,speed,power,shieldGain,heal,desc,cost:1,range:8,spread:0};
    if(id!=='spark') E.CARD_ORDER.push(id);
  }
  const ids=E.CARD_ORDER;
  const text={
    shot:'造成 5 点普通伤害。',
    pierce:'无盾打 3，有盾打 9。优先破盾，溢出减半向上取整。',
    split:'不占主槽。开启两格并行支线，支线牌免费。',
    shield:'获得 7 盾。此刻每段普通伤害再减 2。',
    heal:'起始恢复 4。在手中每轮成长 1，超过 6 烧毁。',
    scripture:'立刻抽 2 张。超出手牌上限的牌进回收区。',
    meditate:'本轮少 1 主槽，下轮多抽 2 张，手牌上限加 2。每轮限一次。',
    recall:'从最近回收的 3 张牌中，选 1 张取回。',
    memory:'看牌库顶 3 张，选 1 张加入手牌，其余回收。',
    respite:'抽 1 张，获得 2 能量。本轮少 1 主槽。'
  };
  for (const [id,desc] of Object.entries(text)) cards[id].desc=desc;
  E.MEDITATE_HAND_BONUS.fill(2);
  E.MEDITATE_WAND_PENALTY.fill(1);
  const lists={
    ember:{name:'追日',style:'快攻',tip:'用引信接普通子弹。陨星能从第 1 格直接命中第二刻。',counts:{
      shot:3,pierce:3,comet:2,echo:1,fuse:2,shield:3,split:2,scripture:2,memory:2,meditate:1,recall:1,mirror:3
    }},
    tide:{name:'回潮',style:'反击',tip:'镜盾对准攻击，晨曦补回生命。留一张穿甲弹应对厚盾。',counts:{
      shot:3,pierce:3,shield:3,mirror:2,dawn:2,heal:1,comet:3,scripture:2,meditate:1,recall:1,memory:2,split:2
    }},
    binary:{name:'星轨',style:'并行',tip:'分裂开支线，用回声与合击弹对齐钟点。基础弹也可加入支线。',counts:{
      shot:1,pierce:2,split:3,chorus:3,echo:3,mirror:2,shield:3,scripture:2,meditate:1,memory:1,recall:1,respite:1,comet:2
    }}
  };
  const keys=Object.keys(lists);
  const expand=counts=>Object.entries(counts).flatMap(([id,n])=>Array(n).fill(id));
  const count=deck=>deck.reduce((obj,id)=>{obj[id]=(obj[id]||0)+1;return obj;},{});
  const isGuard=id=>['defense','support'].includes(cards[id].kind);
  function validate(deck) {
    if(!Array.isArray(deck)||deck.some(id=>!ids.includes(id)))return '牌组含不可用卡牌';
    const check=E.validateDeck(deck);
    if(!check.ok)return check.errors[0].message;
    for(const [id,n] of Object.entries(count(deck)))if(n>values.copyLimit)return cards[id].name+' 最多携带 '+values.copyLimit+' 张';
    if(deck.filter(isGuard).length>values.guardLimit)return '护盾与恢复类法术合计最多 '+values.guardLimit+' 张';
    return '';
  }
  for(const key of keys) {
    const spec=lists[key];spec.deck=expand(spec.counts);spec.core=key;
    const problem=validate(spec.deck);if(problem)throw Error(spec.name+problem);
  }
  function prep(s,side,extraDraw) {
    const a=s[side], phase=E.phaseForTurn(s.turn);
    if(s.turn===1){a.half=values.half;a.shield=values.startShield;}
    else a.shield=Math.min(a.shield,values.shieldLimit);
    const bonus=extraDraw?2:0;
    a.energy=a.energyCap=phase.energy;
    a.handLimit=E.baseHandLimitForTurn(s.turn)+bonus;
    a.nextTurnHandBonus=a.wandPenalty=a.respitePenalty=0;
    a.staged=[];a.program=[];a.pendingInstant=null;
    const draw=s.turn===1?values.opening:phase.draw+bonus;
    s.turnInfo.baseDraw[side]=draw;s.turnInfo.handLimit[side]=a.handLimit;
    s.turnInfo.handLimitBonus[side]=bonus;
    for(let i=s.turn===1?2:0;i<draw;i++)E.drawOne(s,side);
    s.turnInfo.drawCount[side]=s.turnInfo.drawn[side];
    a.spark={card:'spark',uid:'spark-'+side+'-'+s.turn};
  }
  function create(seed,you=lists.ember,foe=lists.binary) {
    for(const v of [you,foe]) {
      const err=validate(v.deck);
      if(err || !keys.includes(v.core))throw Error(err||'未知杖芯');
    }
    const s=E.createDuel({seed,deck:you.deck,foeDeck:foe.deck});
    s.you.core=you.core;s.foe.core=foe.core;
    s.you.list=you.deck.slice();s.foe.list=foe.deck.slice();
    s.bell=bell(1);
    for(const side of sides)prep(s,side,false);
    return s;
  }
  function advance(s) {
    if(s.status!=='resolved')throw Error('请先结算本轮');
    s.turn++;s.bell=bell(s.turn);s.phase=E.phaseForTurn(s.turn).id;s.status='programming';
    s.lastResult=null;
    const counts=()=>({you:0,foe:0});
    s.turnInfo={drawn:counts(),burned:counts(),drawCount:counts(),baseDraw:counts(),handLimit:counts(),
      handLimitBonus:counts(),instantPlays:{you:[],foe:[]},healBurned:s.endTurnHealBurned};
    for(const side of sides)prep(s,side,s[side].nextTurnHandBonus>0);
    return s;
  }
  function quickError(s,side,h,spent=0,used=0) {
    const p=s[side];
    if(!h||!E.isQuickCard(h)||s.status!=='programming'||p.pendingInstant)return '当前不能释放';
    if(p.energy-spent<cards[h.card].cost) return '剩余能量不足，已装填的法术需要预留能量';
    if(h.card==='meditate' && p.wandPenalty)return '本轮已冥想';
    if(h.card==='recall'&&!p.discard.length)return '回收区暂时没有牌';
    if(['meditate','respite'].includes(h.card) && used>=E.turnCapacity(s,side))return '请先空出一个主槽';
    return '';
  }
  function instant(s,side,h,spent=0,used=0) {
    const err=quickError(s,side,h,spent,used);
    if(err)throw Error(err);
    return E.castInstant(s,side,h.uid);
  }
  function validateProgram(s,side,tokens) {
    const me=s[side];
    const a=E.analyzeProgram(tokens,{capacity:E.turnCapacity(s,side),energy:me.energy,allowPartialBranch:true});
    if(!a.ok)throw Error(a.errors[0].message);
    const owned=new Map([...me.hand,me.spark].map(h=>[h.uid,h]));
    for(const h of tokens) {
      if(!h)continue;
      const item=owned.get(h.uid);
      if(!item || item.card!==h.card || E.healAmountOf(item)!==E.healAmountOf(h))throw Error('不能使用重复、篡改或不在手中的牌');
      owned.delete(h.uid);
    }
    return a;
  }
  // 先将每个时点独立编译为进攻、防御、治疗与反击。回声加入下一刻，
  // 引信只看紧接着的一刻；附加伤害不产生新的触发，避免镜盾互相反弹。
  function row(t) {
    return {t,n:0,ward:0,heal:0,deflect:0,mirrors:0,atk:0,raw:[],pierce:0,fuse:0,
      chorus:0,labels:[],bonus:[],ring:false,defending:false};
  }
  function compile(s,side,tokens,a=E.analyzeProgram(tokens,{allowPartialBranch:true})) {
    const core=s[side].core, ticks=[];
    const at=t=>ticks[t]||(ticks[t]=row(t));
    for(const ev of a.events){
      const id=ev.card, def=cards[id], r=at(ev.tick);
      if(id==='wait'||id==='split'){
        r.labels.push(id==='wait'?'等待':'分裂');continue;
      }
      r.n++;
      r.labels.push(def.name);
      if(def.kind==='attack') r.atk++;
      if(def.kind==='support'||def.kind==='defense') r.defending=true;
      if(id==='shield') r.deflect++;
      if(id==='mirror') r.mirrors++;
      if(id==='pierce')r.pierce++;
      else if(id==='chorus')r.chorus++;
      else if(def.power)r.raw.push(def.power);
      if(id==='fuse')r.fuse++;
      if(id==='echo'){
        const after=at(ev.tick+1);
        after.n++;after.atk++;after.raw.push(values.echo);after.labels.push('余响');
      }
      r.ward+=def.shieldGain||0;
      r.heal+=id==='heal'?ev.healAmount:(def.heal||0);
    }
    let ring=false;
    for(const r of ticks){
      if(!r)continue;
      for(let i=0;i<r.chorus;i++) r.raw.push(r.n>=2?values.chorus:cards.chorus.power);
      if(r.chorus && r.n>=2)r.bonus.push('合击');
      const f=ticks[r.t-1]?.fuse||0;
      if(f && r.atk){
        for(let i=0;i<f;i++)r.raw.push(values.fuse);
        r.bonus.push('引爆');
      }
      if(r.t!==s.bell)continue;
      if(core==='ember' && r.atk){r.raw.push(values.ember);ring=true;}
      if(core==='tide' && r.defending){r.ward+=values.tide;ring=true;}
      if(core==='binary' && r.n>=2){r.raw.push(values.binaryShot);r.ward+=values.binaryWard;ring=true;}
      if(ring){r.ring=true;r.bonus.push(cores[core].name);}
    }
    return {tokens,ticks,ring,energy:a.energyUsed,used:a.capacityUsed,analysis:a};
  }
  const zero=row(-1);
  // 穿甲按发优先扣盾，每次分别对溢出向上取整。同刻盾减伤只影响普通伤害。
  function damage(attack,defense,ward) {
    const piercePower=ward?9:3;
    let damage=0;
    for(let i=0;i<attack.pierce;i++) {
      const through=piercePower-ward;
      ward=Math.max(0,-through);
      if(through>0) damage+=piercePower===9?Math.ceil(through/2):through;
    }
    let ordinary=0;
    const reduce=defense.deflect*2;
    for(const hit of attack.raw)ordinary+=Math.max(0,hit-reduce);
    if(attack.mirrors && defense.atk)ordinary+=Math.min(values.mirrorLimit,attack.mirrors)*Math.max(0,values.counter-reduce);
    // 返回正值为生命损失，负值为剩余护盾。不同时存在正伤害与残盾。
    return damage+ordinary-ward;
  }
  function duel(s,y,f,verbose=true) {
    const max=Math.max(y.ticks.length,f.ticks.length);
    let yh=s.you.hp,fh=s.foe.hp,ys=s.you.shield,fs=s.foe.shield;
    let end=0,reason=null,yGuard=s.you.half,fGuard=s.foe.half;
    const threshold=Math.floor(s.maxHp/2);
    const frames=verbose?[]:null;
    for(let i=0;i<max;i++){
      const a=y.ticks[i]||zero,b=f.ticks[i]||zero;
      if(a===zero && b===zero)continue;
      const ay=Math.min(s.maxHp-yh,a.heal), af=Math.min(s.maxHp-fh,b.heal);
      yh+=ay;fh+=af;ys+=a.ward;fs+=b.ward;
      const toY=damage(b,a,ys), toF=damage(a,b,fs);
      const ty=!!yGuard && yh>threshold && yh-toY<=threshold;
      const tf=!!fGuard && fh>threshold && fh-toF<=threshold;
      if(ty)yGuard=false;
      if(tf)fGuard=false;
      const hurtY=ty?yh-threshold:Math.min(yh,Math.max(0,toY)),hurtF=tf?fh-threshold:Math.min(fh,Math.max(0,toF));
      yh-=hurtY;fh-=hurtF;
      const newYs=Math.max(0,-toY),newFs=Math.max(0,-toF);
      if(verbose)frames.push({tick:i,
        you:{row:a,hp:yh,shield:newYs+(ty?values.aftershield:0),healed:ay,lost:hurtY,blocked:ys-newYs,counter:!!(a.mirrors&&b.atk),guard:ty},
        foe:{row:b,hp:fh,shield:newFs+(tf?values.aftershield:0),healed:af,lost:hurtF,blocked:fs-newFs,counter:!!(b.mirrors&&a.atk),guard:tf}});
      ys=newYs+(ty?values.aftershield:0);fs=newFs+(tf?values.aftershield:0);end=i;
      if(!yh||!fh){reason='hp';break;}
    }
    if(!reason && s.turn>=11){
      const amount=s.turn-10,dy=Math.min(yh,amount),df=Math.min(fh,amount);
      yh-=dy;fh-=df;
      if(verbose)frames.push({tick:end+1,erosion:amount,
        you:{hp:yh,shield:ys,healed:0,lost:dy,blocked:0,row:zero},
        foe:{hp:fh,shield:fs,healed:0,lost:df,blocked:0,row:zero}});
      if(!yh||!fh)reason='erosion';
    }
    const winner=yh&&fh?null:yh?'you':fh?'foe':'draw';
    return {you:{hp:yh,shield:ys,half:yGuard},foe:{hp:fh,shield:fs,half:fGuard},winner,reason,frames,end};
  }
  function play(s,yt,ft){
    if(s.status!=='programming'||s.you.pendingInstant||s.foe.pendingInstant)throw Error('请完成本轮编程与选牌');
    const tokens={you:yt,foe:ft},plans={};
    for(const side of sides)plans[side]=compile(s,side,tokens[side],validateProgram(s,side,tokens[side]));
    const result=duel(s,plans.you,plans.foe);
    for(const side of sides) {
      const p=s[side], played=tokens[side].filter(Boolean);
      const used=new Set(played.map(x=>x.uid));
      p.hand=p.hand.filter(h=>!used.has(h.uid));p.staged=[];
      p.program=played;
      for(const h of played) if(h.card!=='spark')p.discard.push(E.discardEntryForCard(h));
      p.energy-=plans[side].energy;
      p.hp=result[side].hp;p.shield=result[side].shield;p.half=result[side].half;
      const stats=s.stats[side];
      stats.cardsPlayed+=played.length;
      for(const frame of result.frames) {
        if(frame.erosion)continue;
        const item=frame[side],target=frame[other(side)];
        stats.hpDamageDealt+=target.lost;stats.healed+=item.healed;stats.shieldGained+=item.row.ward;
        stats.shieldsBroken+=target.blocked;
        if(item.row.ring)stats.rings=(stats.rings||0)+1;
      }
    }
    s.endTurnHealBurned=E.endTurnHeals(s);
    s.winner=result.winner;s.winReason=result.reason;s.status=result.winner?'over':'resolved';s.lastResult=result;
    return result;
  }
  return {E,values,ids,cards,cores,lists,keys,bell,other,sides,expand,count,isGuard,validate,create,advance,
    quickError,instant,compile,validateProgram,duel,play};
});
