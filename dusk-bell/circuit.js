/* 三钟连战。挑战码携带初始牌表、杖芯与路线种子。所有编码均为白名单字段。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'),require('./bot'));
  else root.Circuit=factory(root.Bell,root.Conductor);
})(globalThis,function(B,A){
  'use strict';
  const symbols=['E','T','B'];
  const levels=['normal','hard','plus'];
  const rivals={
    ember:{name:'炽垒',tip:'陨星多，起手可能只打第二刻。注意把穿甲弹留给厚盾。',
      counts:{mirror:2,dawn:2,split:3,shield:3,comet:3,pierce:3,memory:2,heal:1,recall:2,fuse:1,meditate:1,scripture:1,echo:1}},
    tide:{name:'叠浪',tip:'同时带盾疗和穿甲弹。它有 2 张喘息，留意补牌后的爆发。',
      counts:{mirror:2,shield:3,dawn:2,recall:1,comet:3,pierce:2,split:3,heal:1,scripture:2,respite:2,memory:1,shot:1,fuse:1,meditate:1}},
    binary:{name:'星链',tip:'回声弹与分裂都能启动合击。用护盾挡住同刻的多段伤害。',
      counts:{split:3,shield:3,echo:2,comet:3,memory:2,fuse:2,chorus:3,shot:2,scripture:2,pierce:1,dawn:1,respite:1}}
  };
  for(const core of B.keys){
    const foe=rivals[core];foe.core=core;foe.deck=B.expand(foe.counts);
    if(B.validate(foe.deck))throw Error('非法试炼牌组');
  }
  function encode(spec){
    if(!spec||!B.keys.includes(spec.core)||B.validate(spec.deck))return '';
    const counts=B.count(spec.deck);
    return 'V1-'+symbols[B.keys.indexOf(spec.core)]+B.ids.map(id=>counts[id]||0).join('');
  }
  function decode(text){
    if(typeof text!=='string')return null;
    const m=/^V1-([ETB])([0-3]{16})$/.exec(text.trim().toUpperCase());
    if(!m)return null;
    const deck=B.ids.flatMap((id,i)=>Array(Number(m[2][i])).fill(id));
    if(B.validate(deck))return null;
    return {deck,core:B.keys[symbols.indexOf(m[1])]};
  }
  // 自组选拔结果作为可单独指定的挑战对手。全部使用公开、可导入的牌组。
  const elites={
    sun:{name:'日冕',code:'V1-E0323121220310113',tip:'余烬与晨曦，能攻能守。'},
    sea:{name:'静海',code:'V1-T0323121211301113',tip:'潮镜拖入死斗，注意穿甲时机。'},
    fall:{name:'星落',code:'V1-B1333021010332102',tip:'双星密集爆发，警惕分裂。'}
  };
  for(const spec of Object.values(elites)){
    const cards=decode(spec.code);
    if(!cards)throw Error('挑战牌组无效');
    Object.assign(spec,cards);
  }
  function initial(text,fallback){
    if(typeof text!=='string')return null;
    const code=text.trim().toUpperCase().replaceAll(' ','');
    const m=/^(\d{6})(?:\/(V1-[ETB][0-3]{16}))?$/.exec(code);
    if(!m)return null;
    const origin=m[2]||encode(fallback);
    if(!decode(origin))return null;
    return {seed:m[1],origin,current:origin,stage:0,lives:1,draws:0,phase:'ready'};
  }
  function restore(v){
    if(!v||typeof v.seed!=='string'||typeof v.origin!=='string'||!/^\d{6}$/.test(v.seed))return null;
    const a=decode(v.origin),b=decode(v.current);
    if(!a||!b||a.core!==b.core||![0,1,2].includes(v.stage)||![0,1].includes(v.lives)||
      !Number.isSafeInteger(v.draws)||v.draws<0||v.draws>100000||!['ready','trade'].includes(v.phase)||
      (v.phase==='trade'&&!v.stage))return null;
    const {seed,origin,current,stage,lives,draws,phase}=v;
    return {seed,origin,current,stage,lives,draws,phase};
  }
  const code=v=>v.seed+'/'+v.origin;
  function path(v){return A.shuffled(B.keys,A.rng((Number(v.seed)+1)*2311)).map(k=>rivals[k]);}
  function next(v){
    const enemy=path(v)[v.stage];
    const seed=(Number(v.seed)+1+1000003*v.stage+126593*v.draws)>>>0;
    return {enemy,deck:decode(v.current),tier:levels[v.stage],seed};
  }
  // 各场独立。一次落败可以重试该场，平局换种子再战，不消耗重试。
  function after(v,winner){
    if(v.phase!=='ready'||!['you','foe','draw'].includes(winner))throw Error('尚未结束本关');
    if(winner==='draw')return {...v,draws:v.draws+1};
    if(winner==='foe')return v.lives?{...v,lives:0}:null;
    if(v.stage===2)return null;
    return {...v,stage:v.stage+1,draws:0,phase:'trade'};
  }
  function exchange(spec,give,take){
    if(!B.ids.includes(take)||give===take||!spec.deck.includes(give))return null;
    const deck=spec.deck.slice();
    deck[deck.indexOf(give)]=take;
    if(B.validate(deck))return null;
    return {deck,core:spec.core};
  }
  function offers(v){
    if(v.phase!=='trade')return [];
    const d=decode(v.current);
    const priority={ember:'pierce',tide:'pierce',binary:'shield'}[path(v)[v.stage].core];
    const roll=A.rng((Number(v.seed)+1)*1459+v.stage*727);
    const names=A.shuffled(B.ids.filter(id=>id!==priority),roll);
    return [priority,...names].map(take=>({take,give:B.ids.filter(give=>exchange(d,give,take))}))
      .filter(x=>x.give.length).slice(0,3);
  }
  function change(v,give=null,take=null){
    if(v.phase!=='trade')throw Error('当前无法换牌');
    if(!give&&!take)return {...v,phase:'ready'};
    if(!offers(v).some(x=>x.take===take&&x.give.includes(give)))throw Error('这次交换不符合组牌规则');
    return {...v,current:encode(exchange(decode(v.current),give,take)),phase:'ready'};
  }
  return {levels,rivals,elites,encode,decode,initial,restore,code,path,next,after,offers,change};
});
