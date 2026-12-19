/* 单轮残局，沿用正式对局的编译、结算与手牌校验。 */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./rules'));
  else root.Studies=factory(root.Bell);
})(globalThis,function(B){
  'use strict';
  const items=[
    {title:'第二声钟',topic:'回声与合击',turn:1,core:'binary',hp:6,foe:15,op:'tide',
      hand:['chorus','shot','echo'],incoming:['comet'],
      tip:'让回声弹的余响与合击弹在第 2 刻相遇，双星还能抵挡一部分陨星伤害。',
      lesson:'回声先打 2。余响、合击弹和双星在第 2 刻合计打 13，双星的 2 点护盾让你活下来。'},
    {title:'镜中落星',topic:'反击时机',turn:1,core:'tide',hp:3,foe:4,op:'tide',
      hand:['mirror','heal','dawn'],incoming:['comet'],
      tip:'陨星要过两刻才命中。用等待或基础弹推迟镜盾，让潮镜和反击同时生效。',
      lesson:'镜盾在陨星落下的那一刻反击。潮镜加上镜盾共 5 盾，可以承受 7 点伤害。'},
    {title:'两条轨道',topic:'分裂与并行',turn:2,core:'binary',hp:1,foe:8,op:'tide',
      hand:['shot','split','shield'],incoming:['shot','shield'],
      tip:'在分裂的支线装一张牌，点「收束」再装主线。第 1 刻需要同时打出子弹和护盾。',
      lesson:'支线不占主线时间，两条线的首张速度 1 法术可以同刻生效。双星追加 3 点，刚好击破对方。'},
    {title:'穿过壁垒',topic:'破盾优先级',turn:2,core:'ember',hp:6,foe:9,ward:8,op:'tide',
      hand:['shot','pierce','split','heal'],incoming:['shot','shot'],
      tip:'把穿甲弹和普通子弹排在第 1 刻。无论两张牌的装填顺序如何，穿甲弹都会先结算。',
      lesson:'穿甲弹先破 8 盾，溢出 1 点。普通子弹打 5，余烬再打 3。同刻击破比第二刻再进攻更安全。'},
    {title:'引火',topic:'引爆、并行与防守',turn:1,core:'binary',hp:1,foe:20,ward:2,op:'ember',
      hand:['shield','chorus','fuse','echo','split'],incoming:['comet','shot'],
      tip:'把引信和回声弹分在两条线的开头。第二刻既需要挡住陨星，也需要让合击弹与余响一起引爆。',
      lesson:'第一刻引信和回声弹合计 4。第二刻余响、引爆、合击和双星合计 18，护盾与杖芯抵挡陨星。'},
    {title:'破界',topic:'成熟期 · 处理半血保护',turn:4,core:'binary',hp:11,foe:21,protected:true,op:'tide',
      hand:['split','pierce','shot','chorus','echo','shield'],incoming:['comet','shot'],
      tip:'对手只差 1 血就会触发保护。先用基础弹打出保护，再开分裂，把穿甲弹放到第 2 刻，主线用回声和合击。',
      lesson:'先用小伤害引出保护，在第 2 刻破掉 7 盾。让双星在第 3 刻启动，2 盾可以保住自己的最后 1 血。'},
    {title:'等到天明',topic:'死斗期 · 晨曦与侵蚀',turn:11,core:'tide',hp:1,foe:1,ward:30,op:'ember',
      hand:['shield','shield','mirror','dawn','heal','pierce'],incoming:['split','shot','shot','comet','shot','comet'],
      tip:'回合末双方都会失去 1 血，敌人只有 1 血。前两刻连续护盾，第 3 刻治疗，然后在钟点接住陨星。',
      lesson:'用两张护盾抵消多段伤害，第 3 刻先治疗。第 5 刻晨曦触发潮镜，剩余 2 血正好撑过侵蚀。'},
    {title:'终曲',topic:'成熟期 · 双支线合流',turn:8,core:'binary',hp:11,foe:20,ward:11,op:'tide',
      hand:['split','split','comet','chorus','echo','fuse'],incoming:['comet','shot'],
      tip:'先等一刻。两条支线分别以引信和回声弹开头，合击弹与基础弹作第二发。主线稍慢的陨星也会在第 3 刻到达。',
      lesson:'把引信和回声安排在第 2 刻，余响、合击弹、基础弹、陨星、引爆和双星于第 3 刻合计打出 27 点，一共 31 点。'}
  ];
  function open(index){
    const q=items[index],s=B.create(93620+index,B.lists[q.core],B.lists[q.op]);
    s.turn=q.turn;s.bell=B.bell(q.turn);
    const phase=B.E.phaseForTurn(s.turn);s.phase=phase.id;
    for(const k of B.sides){
      const p=s[k], ids=k==='you'?q.hand:q.incoming;
      p.hp=k==='you'?q.hp:q.foe;p.shield=k==='you'?0:q.ward||0;
      p.half=k==='foe'&&!!q.protected;p.handLimit=Math.max(phase.capacity+2,ids.length);
      p.energy=p.energyCap=phase.energy;
      p.deck=[];p.list=ids.slice();
      p.hand=ids.map(card=>({card,uid:'p'+s.nextUid++}));
    }
    return {s,locked:s.foe.hand.slice()};
  }
  return {items,open};
});
