/* 只接收已经结算的一轮。记录编杖手牌和已公开的出招，不保存未抽的牌、对手剩余手牌或随机数。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'));
  else root.Rehearsal=factory(root.Bell);
})(globalThis,function(B){
  'use strict';
  const {E}=B;
  const clone=h=>h?{...h}:null;
  const available=s=>s.you.hand.filter(h=>!E.isQuickCard(h)).concat(s.you.spark);

  function capture(s,board,incoming){
    const side=p=>({hp:p.hp,shield:p.shield,core:p.core,energy:p.energy,half:p.half,
      wandPenalty:p.wandPenalty,respitePenalty:p.respitePenalty});
    const state={turn:s.turn,bell:s.bell,maxHp:s.maxHp,you:side(s.you),foe:side(s.foe)};
    state.you.hand=s.you.hand.filter(h=>!E.isQuickCard(h)).map(clone);
    state.you.spark=clone(s.you.spark);
    return {state,board:E.cloneBoard(board),incoming:incoming.map(clone)};
  }
  function open(data){
    const s=data.state,old=data.board;
    const op=B.compile(s,'foe',data.incoming);
    const cap=E.turnCapacity(s,'you'),energy=s.you.energy;
    const cards=available(s);
    function measure(board){
      const tokens=E.flattenBoard(board);
      const a=B.validateProgram(s,'you',tokens);
      const plan=B.compile(s,'you',tokens,a);
      const result=B.duel(s,plan,op);
      return {plan,result};
    }
    const real=measure(old);
    const unused=board=>{
      const used=new Set(E.boardEntries(board).map(c=>c.uid));
      return cards.filter(h=>!used.has(h.uid));
    };
    // 推荐只比较已公开这一轮的胜负、血差、盾差及用牌数。向玩家明示看到了出招。
    // 小手牌包括单格支线、并行启动与等待。长局搜索设定节点上限，避免卡住页面。
    const value=r=>(r.winner==='you'?1000:r.winner==='foe'?-1000:0)+
      r.you.hp-r.foe.hp+.36*(Math.min(r.you.shield,20)-Math.min(r.foe.shield,20));
    function suggest(limit=7500){
      const score=(r,ts)=>value(r)-ts.filter(Boolean).length*.015-ts.length*.001;
      let best=old,top=score(real.result,real.plan.tokens),visited=0;
      const todo=[{b:{cells:[]},remain:cards,slot:0,spent:0}];
      for(let n=0;n<todo.length&&n<limit;n++){
        const {b,remain,slot,spent}=todo[n];
        const ts=E.flattenBoard(b);
        const plan=B.compile(s,'you',ts);
        const r=B.duel(s,plan,op,false);
        visited++;
        const v=score(r,ts);
        if(v>top+.0001){best=b;top=v;}
        if(!remain.length||spent>=energy||todo.length>=limit)continue;
        const add=(item,taken,slots=1,cost=1)=>{
          if(todo.length>=limit)return;
          todo.push({b:{cells:[...b.cells,item]},remain:remain.filter(h=>!taken.includes(h)),
            slot:slot+slots,spent:spent+cost});
        };
        const unique=pool=>{
          const seen=new Set();
          return pool.filter(h=>{
            const key=h.card+(h.healAmount||'');
            if(seen.has(key))return false;
            seen.add(key);return true;
          });
        };
        const singles=remain.filter(h=>h.card!=='split');
        const firsts=unique(singles);
        if(slot<cap){
          for(const h of firsts)add({...h,type:'card'},[h]);
          if(singles.length&&slot+1<cap+Number(singles.length<remain.length))add({type:'gap'},[],1,0);
        }
        const fork=remain.find(h=>h.card==='split');
        if(fork)for(const first of firsts){
          for(const second of [null,...unique(singles.filter(h=>h!==first))]){
            add({...fork,type:'split',branch:[first,second],closed:!second},[fork,first,second],0);
          }
        }
      }
      return {board:E.cloneBoard(best),visited,improved:best!==old};
    }
    return {s,old,op,real,cap,energy,measure,suggest,unused};
  }
  return {capture,open};
});
