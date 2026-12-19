/* 仅根据已结算回合生成可复制的 Markdown。没有网络请求，也不自动写剪贴板。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'),require('./bot'),require('./circuit'));
  else root.BattleNotes=factory(root.Bell,root.Conductor,root.Circuit);
})(globalThis,function(B,A,C){
  'use strict';
  const {E,cards}=B;
  const describe=h=>!h?'空':cards[h.card].name+(h.card==='heal'?'('+E.healAmountOf(h)+')':'');
  function line(tokens){
    const actions=[];
    for(let i=0;i<tokens.length;i++){
      const h=tokens[i];
      if(!h)actions.push('等待');
      else if(h.card==='split')actions.push('分裂〔'+describe(tokens[++i])+'、'+describe(tokens[++i])+'〕');
      else actions.push(describe(h));
    }
    return actions.join(' → ')||'空过';
  }
  function program(turn,side){
    const cmds=turn.quick[side].map(x=>x.name).join('、');
    const tokens=side==='you'?E.flattenBoard(turn.frozen.board):turn.frozen.incoming;
    return (cmds?'即时〔'+cmds+'〕 ':'')+line(tokens);
  }
  function make(g){
    if(!g.turns.length||g.mode==='playing')return '';
    const {s,turns,study,route}=g;
    const name=study?'残局研习 · '+study.title:route?'三钟连战 · 第 '+(route.stage+1)+' 关':'普通对决';
    const winner=s.winner==='you'?'胜利':study?'未通过':s.winner==='foe'?'落败':s.winner==='draw'?'平局':'进行中';
    const output=['## 暮钟回廊 · '+name,'','- 结果　'+winner+'，已结算 '+turns.length+' 回合'];
    if(!study){
      output.push('- 对手强度　'+A.tiers[g.rank].name);
      for(const key of B.sides){
        const p=s[key];
        output.push('- '+(key==='you'?'我方':'对方')+'牌组　'+B.cores[p.core].name+'　'+C.encode({core:p.core,deck:p.list}));
      }
      if(route)output.push('- 初始挑战码　'+C.code(route));
    }
    output.push('','| 回合 | 钟点 | 我方指令 | 对手指令 | 结束余血（我 / 敌） |','| --- | --- | --- | --- | --- |');
    for(const turn of turns){
      const final=turn.frames.at(-1)||turn.frozen.state;
      output.push('| '+turn.turn+' | '+turn.bell+' | '+program(turn,'you')+' | '+program(turn,'foe')+' | '+final.you.hp+' / '+final.foe.hp+' |');
    }
    const last=turns.at(-1);
    output.push('','### 最后一轮逐刻结果','');
    for(const f of last.frames){
      const key=f.erosion?'死斗侵蚀':'第 '+f.tick+' 刻';
      function item(side){
        const h=f[side];
        const triggers=[...h.row.bonus,h.guard?'半血保护':'',h.counter?'反击':''].filter(Boolean);
        return (side==='you'?'我方':'对手')+(triggers.length?'触发'+triggers.join('、')+'，':' ')+h.hp+' 血 '+h.shield+' 盾';
      }
      output.push('- '+key+'　'+item('you')+'，'+item('foe'));
    }
    if(!last.frames.length)output.push('- 双方空过。');
    return output.join('\n');
  }
  return {make,line};
});
