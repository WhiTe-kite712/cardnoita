/* 单回合残局码。来源是一手已结算的牌和一份能活着获胜的排法。
 * 不读出牌堆、对方未使用的手牌、玩家名称、原局种子或存档。
 * 导入时只接受固定符号表，并用本地规则重新检查双方合法性与解法。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'));
  else root.PositionCode=factory(root.Bell);
})(globalThis,function(B){
  'use strict';
  const {E}=B;
  const spells={A:'shot',B:'pierce',C:'split',D:'shield',E:'comet',F:'echo',G:'chorus',
    H:'mirror',J:'fuse',K:'dawn',S:'spark',4:'heal',5:'heal',6:'heal'};
  const symbol=Object.fromEntries(Object.entries(spells).map(([k,id])=>[id,k]));
  const cores={E:'ember',T:'tide',B:'binary'};
  const encodeOne=h=>!h?'0':h.card==='heal'?String(E.healAmountOf(h)):symbol[h.card];
  const tokens=arr=>arr.map(encodeOne).join('')||'-';
  function position(s,side){
    const p=s[side],c=Object.keys(cores).find(k=>cores[k]===p.core);
    return c+[p.hp,p.shield,Number(!!p.half),p.energy,E.turnCapacity(s,side)].join('.');
  }
  // 输入只需要 Rehearsal.capture 的快照，解法可以是复盘时重新排出的程序。
  function write(snapshot,answer){
    const s=snapshot.state;
    const code=['Q1',s.turn,position(s,'you'),position(s,'foe'),
      tokens(s.you.hand),tokens(snapshot.incoming),tokens(answer)].join('/');
    return read(code)?code:null;
  }
  function valid(ok){if(!ok)throw Error('无效的残局码');}
  function parse(source){
    valid(typeof source==='string'&&source.length<=180);
    const code=source.trim().toUpperCase();
    const fields=code.split('/');
    const [tag,t,y,f,stock,enemy,answer]=fields;
    valid(fields.length===7&&tag==='Q1'&&/^[1-9][0-9]?$/.test(t)&&+t<=50);
    const s=B.create(1);
    s.turn=+t;s.bell=B.bell(s.turn);
    const stage=E.phaseForTurn(s.turn);
    s.phase=stage.id;
    function load(k,str){
      valid(/^[ETB][1-9]\d?\.\d{1,4}\.[01]\.\d{1,2}\.[0-6]$/.test(str));
      const [hp,shield,half,energy,cap]=str.slice(1).split('.').map(Number);
      valid(hp<=s.maxHp&&cap<=stage.capacity&&energy<=stage.energy+2*(stage.capacity-cap));
      const p=s[k];
      Object.assign(p,{hp,shield,half:!!half,energy,energyCap:Math.max(stage.energy,energy),
        core:cores[str[0]],deck:[],hand:[],list:[],respitePenalty:stage.capacity-cap});
      p.spark={card:'spark',uid:k+'-spark'};
    }
    load('you',y);load('foe',f);
    function list(str){
      if(str==='-')return [];
      valid(str.length<=32&&/^[0A-HJKS456]+$/.test(str));
      return [...str];
    }
    function add(p,c){
      valid(Object.hasOwn(spells,c)&&c!=='S'&&p.hand.length<25);
      const card=spells[c],item={uid:'q'+s.nextUid++,card};
      if(card==='heal')item.healAmount=Number(c);
      p.hand.push(item);p.list.push(card);
      return item;
    }
    for(const c of list(stock))add(s.you,c);
    const pool=s.you.hand.slice();
    function program(k,str){
      const p=s[k],labels=list(str);
      const line=labels.map((c,i)=>{
        if(c==='0')return null;
        if(c==='S')return p.spark;
        if(c==='C')valid(i+2<labels.length);
        if(k==='foe')return add(p,c);
        const n=pool.findIndex(h=>encodeOne(h)===c);
        valid(n>=0);
        return pool.splice(n,1)[0];
      });
      p.handLimit=Math.max(stage.capacity+2,p.hand.length);
      const plan=B.compile(s,k,line,B.validateProgram(s,k,line));
      return {line,plan};
    }
    const foe=program('foe',enemy),you=program('you',answer);
    valid(B.duel(s,you.plan,foe.plan,false).winner==='you');
    return {code,s,locked:foe.line,answer:you.line};
  }
  function read(input){
    try{return parse(input);}catch{return null;}
  }
  return {write,read};
});
