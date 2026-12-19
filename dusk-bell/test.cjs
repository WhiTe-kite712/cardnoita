'use strict';
// node dusk-bell/test.cjs   不需要额外 npm 包。
const assert=require('node:assert/strict');
const {test}=require('node:test');
const B=require('./rules'),A=require('./bot'),S=require('./puzzles'),R=require('./review');
const P=require('./practice'),C=require('./circuit'),{E}=B;
const Notes=require('./report');
const Q=require('./challenge');
const build=(arr,prefix)=>arr.map((card,i)=>card===null?null:typeof card==='string'?{card,uid:prefix+i}:{uid:prefix+i,...card});
function match(y=[],f=[],t=1,options={}){
  const s=B.create(3471);
  s.turn=t;s.bell=B.bell(t);
  for(const [i,key] of B.sides.entries()){
    const p=s[key],step=E.phaseForTurn(t);
    p.hand=build(i?f:y,key).filter(Boolean);
    p.energy=p.energyCap=step.energy;p.handLimit=step.capacity+2;
    p.core='tide';p.half=false;
    Object.assign(p,options[key]);
  }
  return s;
}
function run(y,f=[],turn=1,opts={}){
  const s=match(y,f,turn,opts);return B.play(s,build(y,'you'),build(f,'foe'));
}
test('卡组、三枚杖芯、公共基础弹与 16 种可收集法术',()=>{
  assert.equal(B.ids.length,16);assert.equal(new Set(B.ids).size,16);
  assert.equal(B.cards.spark.power,2);
  const all=new Set();
  for(const k of B.keys){
    assert.equal(B.validate(B.lists[k].deck),'');
    assert.equal(B.validate(C.rivals[k].deck),'');
    for(const id of B.lists[k].deck)all.add(id);
  }
  assert.equal(all.size,16);
  const deck=B.lists.ember.deck;
  assert(B.validate(deck.slice(1)));
  assert(B.validate(['spark',...deck.slice(1)]));assert(B.validate([...deck,'echo']));
  assert(B.validate(Array(25).fill('heal')));
  const dark=B.lists.tide.deck.slice();dark[0]='mirror';assert.match(B.validate(dark),/盾/);
  const over=deck.slice();over[0]='memory';assert(B.validate(over));
  assert.throws(()=>B.create(1,{deck:['spark'],core:'binary'}));
});
test('双方起手、阶段能量、手牌上限、钟点和固有手牌',()=>{
  const s=B.create(114411);
  for(let i=1;i<=12;i++){
    const p=s.you;
    const stage=i<=3?0:i<=10?1:2;
    assert.equal(s.turn,i);assert.equal(s.bell,[2,1,2,3,2,4,1,3,4,2,5,3][i-1]);
    assert.equal(p.energy,[3,5,8][stage]);assert.equal(p.handLimit,[4,6,8][stage]);
    assert.equal(E.turnCapacity(s,'you'),[2,4,6][stage]);
    if(i===1){assert.equal(p.hand.length,4);assert.equal(s.foe.hand.length,4);}
    assert.equal(s.turnInfo.baseDraw.you,i===1?4:[2,3,6][stage]);
    const token=p.spark;
    B.play(s,[token],[s.foe.spark]);
    assert(!p.discard.includes('spark'));
    if(i<12){B.advance(s);assert.notEqual(p.spark.uid,token.uid);}
  }
  assert.equal(B.bell(17),5);
});
test('等待、分裂、空支线及主线速度',()=>{
  const seq=['split','shot',null,'comet'];
  const s=match(seq);
  const p=B.compile(s,'you',build(seq,'you'));
  assert.equal(p.energy,2);assert.equal(p.used,1);
  assert.deepEqual(p.ticks[1].raw,[5]);assert.deepEqual(p.ticks[2].raw,[7]);
  const r=run([null,'shot'],['mirror']);
  assert.equal(r.you.hp,40);assert.equal(r.foe.hp,38);
  assert.throws(()=>run([null,null,null]));
  assert.throws(()=>run(['split','split','shot']));
});
test('即时牌不能装填，基础弹不能重复，伪造牌和非法治疗无效',()=>{
  const s=match(['heal','meditate']);const p=s.you;
  assert.throws(()=>B.play(s,[p.hand[1]],[]));
  assert.throws(()=>B.play(s,[p.spark,p.spark],[]));
  assert.throws(()=>B.play(s,[{...p.hand[0],healAmount:99}],[]));
  assert.throws(()=>B.play(s,[{...p.spark,card:'shot'}],[]));
  assert.throws(()=>B.play(s,[],[{card:'shot',uid:'fake'}]));
  assert.equal(s.status,'programming');assert.equal(s.foe.hp,40);
});
test('双星与合击含余响，只触发一次，等待和分裂不计',()=>{
  const yn={you:{core:'binary'}};
  const a=run(['echo','chorus'],[],1,yn);
  assert.equal(a.foe.hp,25);assert.equal(a.you.shield,2);
  const b=run(['chorus','split',null,null,null],[],1,yn);
  assert.equal(b.foe.hp,37);assert.equal(b.you.shield,0);
  const c=run(['split','shot','chorus','echo','chorus'],[],1,yn);
  assert.equal(c.frames.filter(f=>f.you.row.ring).length,1);
});
test('引信只增强下一刻的攻击，镜盾不循环反弹',()=>{
  assert.equal(run(['fuse','shot']).foe.hp,28);
  assert.equal(run(['fuse','comet']).foe.hp,31);
  assert.equal(run(['fuse',null,'shot'],[],4).foe.hp,33);
  assert.equal(run(['fuse','mirror'],['comet']).foe.hp,34);
  const mirrors=run(['mirror'],['mirror']);
  assert.equal(mirrors.you.hp,40);assert.equal(mirrors.foe.hp,40);
  const d=run(['mirror'],['shot']);
  assert.equal(d.you.hp,38);assert.equal(d.foe.hp,36);
});
test('穿甲优先、按发向上取整，普通护盾减伤逐段计算',()=>{
  const ward={foe:{shield:7}};
  const q=run(['split','shot',null,'pierce'],[],1,ward);
  assert.equal(q.foe.hp,34);
  assert.equal(run(['split','pierce',null,'shot'],[],1,ward).foe.hp,34);
  const z=run(['split','pierce',null,'pierce'],[],1,{foe:{shield:8}});
  assert.equal(z.foe.hp,34);
  assert.equal(run(['pierce']).foe.hp,37);
  const defended=run(['split','shot',null,'shot'],['shield']);
  assert.equal(defended.foe.hp,40);assert.equal(defended.foe.shield,1);
});
test('半血保护逐刻生效，保护一次，两边对称',()=>{
  const low={hp:21,half:true};
  const s=match(['shot','shot'],['shot','shot'],1,{you:low,foe:low});
  const r=B.play(s,s.you.hand,s.foe.hand);
  assert.equal(r.frames[0].you.guard,true);assert.equal(r.frames[0].foe.shield,7);
  assert.equal(r.you.half,false);assert.equal(r.you.hp,20);assert.equal(r.foe.shield,2);
  B.advance(s);s.you.hp=21;s.you.shield=0;s.foe.hand=build(['shot'],'x');
  B.play(s,[],s.foe.hand);assert.equal(s.you.hp,16);
});
test('晨曦与治疗先于伤害，生命不超上限，余盾结转',()=>{
  const r=run(['dawn'],['comet'],1,{you:{hp:39}});
  assert.equal(r.you.hp,39);assert.equal(r.frames.at(-1).you.healed,1);
  const s=match(['heal','shield'],['shot'],1,{you:{hp:2}});
  B.play(s,s.you.hand,s.foe.hand);
  assert.equal(s.you.hp,1);B.advance(s);assert.equal(s.you.shield,9);
});
test('死斗无视护盾与保护，不重复结算，双方可以打平',()=>{
  const r=run([],[],12,{you:{hp:21,shield:50,half:true}});
  assert.equal(r.you.hp,19);assert.equal(r.you.shield,50);
  const t=run([],[],13,{you:{hp:2},foe:{hp:1}});
  assert.equal(t.winner,'draw');assert.equal(t.reason,'erosion');
  const x=run(['shot'],['shot'],11,{you:{hp:5},foe:{hp:5}});
  assert.equal(x.winner,'draw');assert.equal(x.frames.length,1);assert.equal(x.reason,'hp');
});
test('即时牌预留已装填费用，冥想仅一次，跨阶段仍按新阶段多抽两张',()=>{
  const s=match(['meditate','meditate'],[],3);
  assert(B.quickError(s,'you',s.you.hand[0],3,0));assert(B.quickError(s,'you',s.you.hand[0],0,2));
  B.instant(s,'you',s.you.hand[0]);assert.equal(E.turnCapacity(s,'you'),1);
  assert(B.quickError(s,'you',s.you.hand[0]));
  B.play(s,[],[]);B.advance(s);
  assert.equal(s.you.handLimit,8);assert.equal(s.turnInfo.drawn.you,5);
  assert.equal(s.you.hand.length,6);assert.equal(E.turnCapacity(s,'you'),4);
});
test('喘息、经文、回流、记忆、烧毁与暂存',()=>{
  const s=match(['respite','scripture','recall','memory']);
  B.instant(s,'you',s.you.hand[0]);assert.equal(E.turnCapacity(s,'you'),1);
  assert.equal(s.you.energy,5);
  B.instant(s,'you',s.you.hand[0]);assert.equal(s.turnInfo.burned.you,1);
  B.instant(s,'you',s.you.hand[0]);assert(s.you.pendingInstant);
  assert.throws(()=>B.play(s,[],[]));assert.throws(()=>E.resolveInstantChoice(s,'you',-1));
  E.resolveInstantChoice(s,'you',0);
  const m=B.instant(s,'you',s.you.hand[0]);assert.equal(m.options.length,3);
  E.resolveInstantChoice(s,'you',1);
  assert.equal(s.you.hand.length,4);
  const t=match([{card:'heal',healAmount:6},{card:'heal',healAmount:5},'shot','scripture']);
  t.you.staged=[t.you.hand[2].uid];B.instant(t,'you',t.you.hand[3],1,1);
  assert.equal(t.turnInfo.burned.you,0);assert.equal(E.actualHandCount(t.you),4);
  B.play(t,[t.you.hand[2]],[]);assert.equal(t.you.burned.length,1);assert.equal(t.you.hand[0].healAmount,6);
});
test('AI 只需要公开信息，无法读取对手真实手牌或牌序',()=>{
  for(const tier of Object.keys(A.tiers))for(let i=1;i<=16;i++){
    const s=B.create(8331+i),copy=structuredClone(s);
    const size=s.you.hand.length;
    const block=()=>{throw Error('读取了私有牌面');};
    s.you.hand=new Proxy({length:size},{get:(obj,key)=>key==='length'?size:block()});
    for(const key of ['deck','staged','program','pendingInstant'])Object.defineProperty(s.you,key,{get:block});
    const r=A.choose(s,'foe',tier,A.rng(i));
    assert.deepEqual(r,A.choose(copy,'foe',tier,A.rng(i)));
    B.validateProgram(s,'foe',r);
  }
});
test('八个残局的参考排法均能获胜，重排不改原局',()=>{
  const solutions=[[2,0],[null,0],[1,0,null,2],[2,0,null,1],[4,2,0,3,1],
    ['spark',0,1,2,4,3],[0,1,4,3],[null,0,5,3,1,4,'spark',2]];
  assert.equal(solutions.length,S.items.length);
  for(const [i,arr] of solutions.entries()){
    const {s,locked}=S.open(i);
    const data=R.capture(s,{cells:[]},locked);
    const r=B.play(s,arr.map(x=>x===null?null:x==='spark'?s.you.spark:s.you.hand[x]),locked);
    assert.equal(r.winner,'you');
    assert.equal(r.you.hp,1);
    assert(!data.state.foe.hand&&!data.state.you.deck&&!data.state.rngState);
    const before=structuredClone(data),snapshot=structuredClone(s),trial=R.open(data);
    const answer=trial.suggest();
    assert(answer.visited<=7500);assert(answer.improved);
    assert.equal(trial.measure(answer.board).result.winner,'you');
    assert.deepEqual(before,data);assert.deepEqual(snapshot,s);
  }
});
test('试玩记录仅含已公开的排法，识别即时牌、等待、分裂和空过',()=>{
  assert.equal(Notes.line(build([null,'split','shot',null,'echo'],'a')),'等待 → 分裂〔普通子弹、空〕 → 回声弹');
  assert.equal(Notes.line([]),'空过');
  const s=match(['meditate','shot'],['comet']);
  const g={s,rank:'plus',turns:[],mode:'plan'};
  assert.equal(Notes.make(g),'');
  B.instant(s,'you',s.you.hand[0]);
  const board={cells:[{...s.you.hand[0],type:'card'}]};
  const frozen=R.capture(s,board,[]);
  const {frames}=B.play(s,E.flattenBoard(board),[]);
  g.turns.push({turn:1,bell:2,quick:s.turnInfo.instantPlays,frozen,frames});
  g.mode='playing';assert.equal(Notes.make(g),'');
  g.mode='plan';B.advance(s);
  const block=()=>{throw Error('试图导出未揭示的信息');};
  for(const key of ['deck','hand','program'])Object.defineProperty(s.foe,key,{get:block});
  Object.defineProperty(g,'locked',{get:block});
  const txt=Notes.make(g);
  assert.match(txt,/即时〔冥想〕 普通子弹 \| 空过 \| 40 \/ 35/);
  assert.match(txt,/强化陪练/);assert.doesNotMatch(txt,/陨星|undefined|\[object/);
});
test('好友残局验证给出的胜法，不接受越界数据、重复基础弹或错误解答',()=>{
  for(const [i,q] of S.items.entries()){
    const {s,locked}=S.open(i),snapshot=R.capture(s,{cells:[]},locked);
    const solution=E.flattenBoard(R.open(snapshot).suggest().board);
    const code=Q.write(snapshot,solution);
    assert.ok(code,q.title);
    const copy=Q.read(code.toLowerCase());
    assert.equal(copy.code,code);
    assert.deepEqual(B.play(copy.s,copy.answer,copy.locked),B.play(s,solution,locked));
  }
  const initial='Q1/1/B6.0.0.3.2/T15.0.0.3.2/GAF/E/';
  for(const invalid of [null,0,{},'',initial,initial+'GF',initial+'GG',initial+'SS',initial+'-',
    initial+'FG/',initial+'FG<script>',initial+'X',initial+'0'.repeat(180),
    initial.replace('B6','B41')+'FG',initial.replace('0.3.2','0.9.2')+'FG',
    initial.replace('GAF','GAFS')+'FG',initial.replace('GAF','GAF0')+'FG',
    initial.replace('/E/','/C/')+'FG',initial.replace('/E/','/SS/')+'FG']){
    assert.equal(Q.read(invalid),null,JSON.stringify(invalid));
  }
  const {s,locked}=S.open(0);
  assert.equal(Q.write(R.capture(s,{cells:[]},locked),[s.you.hand[1]]),null);
});
test('普通对局获胜回合导出后重现同一组逐刻结果，不含未用的对手牌',()=>{
  let checks=0;
  for(let seed=363501;seed<=363574;seed++){
    const s=B.create(seed,B.lists[B.keys[seed%3]],C.elites[['sea','fall','sun'][seed%3]]);
    while(s.status!=='over'){
      const info=B.sides.map(k=>A.profile(s,k));
      const [act,locked]=B.sides.map((k,i)=>A.choose(s,k,i?'easy':'hard',P.randomFor(seed,s.turn,i),info[1-i]));
      const snapshot=R.capture(s,{cells:[]},locked);
      const result=B.play(s,act,locked);
      if(result.winner==='you'){
        const code=Q.write(snapshot,act);
        assert.ok(code,'无法生成残局 '+seed);
        const x=Q.read(code);
        assert.equal(x.s.foe.hand.length,locked.filter(h=>h&&h.card!=='spark').length);
        assert.deepEqual(B.play(x.s,x.answer,x.locked),result);
        checks++;
      }
      if(s.status==='resolved')B.advance(s);
    }
  }
  assert(checks>20);
});
test('战报留存的出招与真实结算相同，预览无状态污染',()=>{
  for(let seed=21;seed<110;seed++){
    const s=B.create(seed);
    const locked=A.choose(s,'foe','normal',A.rng(seed));
    const board={cells:[]};
    for(const h of [...s.you.hand,s.you.spark])E.boardQuickAdd(board,h,{capacity:2,energy:s.you.energy});
    const review=R.open(R.capture(s,board,locked)),before=structuredClone(s);
    const fast=B.duel(s,review.real.plan,review.op,false);
    assert.deepEqual(s,before);
    const real=B.play(s,E.flattenBoard(board),locked);
    assert.deepEqual(review.real.result,real);
    for(const key of ['winner','you','foe','reason'])assert.deepEqual(real[key],fast[key]);
    assert.throws(()=>B.play(s,[],[]));
  }
});
test('工坊起手概率、固定种子和对称换边',()=>{
  const x=B.lists.ember;
  assert.equal(P.overview(x.deck,x.core).chance,'92.1');
  assert.equal(P.overview(x.deck.slice(1),x.core).chance,null);
  const get=()=>{const trial=P.trial(x,3);while(trial.next()){}assert.equal(trial.done,18);return trial.results;};
  const d=get();
  const reversed=P.trial({core:x.core,deck:x.deck.slice().reverse()},3);
  while(reversed.next()){}
  assert.deepEqual(d,reversed.results);
  assert.equal(d[0].wins,d[0].losses);
  for(const k of d)assert.equal(k.wins+k.draws+k.losses,6);
  assert.deepEqual(d,get());
  const {play}=require('./balance.cjs');
  for(let i=1;i<=18;i++){
    const actual=play(i,[x,B.lists.binary],'normal');
    assert.deepEqual(P.single(i,x,B.lists.binary),{turn:actual.turn,score:actual.score});
  }
});
test('工坊进阶试打和牌表对照分开计算，改变杖芯或单卡会列出差异',()=>{
  const preset=B.lists.tide;
  const deck=preset.deck.slice();deck[deck.indexOf('shot')]='fuse';
  const changed={core:'ember',deck};
  assert.equal(P.difference(preset,preset),'牌组未变');
  assert.equal(P.difference(preset,changed),'潮镜 → 余烬、普通子弹 -1、引信 +1');
  assert.deepEqual(P.summary([{wins:3,losses:1,draws:1},{wins:0,losses:1,draws:4}]),{games:10,points:5.5,pct:55});
  const test=P.trial(C.elites.sun,6,354001,C.elites);
  while(test.next()){}
  assert.equal(test.done,36);
  assert.equal(P.summary(test.results).games,36);
  assert.equal(P.summary([test.results[0]]).pct,50);
  assert.deepEqual(test.results.map(r=>r.key),Object.keys(C.elites));
});
test('牌组码只接受合法牌组，断档与无效输入可恢复',()=>{
  for(const key of B.keys){
    const spec=B.lists[key],encoded=C.encode(spec),load=C.decode(encoded);
    assert.equal(C.encode(load),encoded);assert.deepEqual(B.count(load.deck),spec.counts);
    assert.equal(load.core,key);
    assert.equal(C.code(C.initial('005291',spec)),'005291/'+encoded);
  }
  for(const x of ['','0','abcdef','V1-C3333333333333333','123456/V1-E9999999999999999','<div>',23,null,undefined,{},'123456/']){
    assert.equal(C.decode(x),null);assert.equal(C.initial(x),null);
  }
  assert.equal(C.restore({seed:'666666',stage:0}),null);
});
test('三个进阶陪练可以使用相同的 25 张牌镜像练习',()=>{
  const opponents=Object.values(C.elites);
  assert.equal(opponents.length,3);
  assert.deepEqual(opponents.map(d=>d.core),B.keys);
  for(const source of opponents){
    const copy=C.decode(source.code);
    assert.deepEqual(copy.deck,source.deck);
    assert.equal(B.validate(copy.deck),'');
    assert.equal(C.encode(copy),source.code);
    const s=B.create(315,copy,source);
    s.you.list.pop();
    assert.equal(s.foe.list.length,25);
    assert.equal(source.deck.length,25);
  }
});
test('三钟连战种子、换牌上限、平局、落败重试与进度恢复',()=>{
  for(let seed=111111;seed<111171;seed++){
    let v=C.initial(String(seed),B.lists[B.keys[seed%3]]);
    assert.deepEqual(v,C.initial(C.code(v)));
    assert.equal(new Set(C.path(v)).size,3);
    assert.deepEqual(C.restore(JSON.parse(JSON.stringify(v))),v);
    const first=C.after(v,'foe');
    assert.equal(first.lives,0);assert.equal(C.after(first,'foe'),null);
    const draw=C.after(v,'draw');assert.equal(draw.lives,1);
    assert.notEqual(C.next(v).seed,C.next(draw).seed);
    for(let i=0;i<2;i++){
      const trade=C.after(v,'you');
      assert.throws(()=>C.change(trade,'spark','split'));
      assert.equal(C.change(trade).current,trade.current);
      const offers=C.offers(trade);assert.equal(offers.length,3);
      const opt=offers[i];v=C.change(trade,opt.give[0],opt.take);
      assert.equal(v.stage,i+1);assert.equal(v.phase,'ready');
      assert.equal(B.validate(C.next(v).deck.deck),'');
      assert.equal(C.next(v).tier,i?'plus':'hard');
      assert.equal(C.code(v),C.code(trade));
    }
    assert.equal(C.after(v,'you'),null);
  }
});
test('多种牌组和四档难度从开局到胜负的守恒性',()=>{
  let rounds=0;
  for(let seed=1771;seed<=1842;seed++){
    const tier=Object.keys(A.tiers)[seed%4],s=B.create(seed,B.lists[B.keys[seed%3]],C.rivals[B.keys[seed%3]]);
    for(;s.status!=='over';){
      assert(s.turn<51);
      const visible=B.sides.map(k=>A.profile(s,k));
      const plans=B.sides.map((k,i)=>A.choose(s,k,tier,P.randomFor(seed,s.turn,i),visible[1-i]));
      B.play(s,...plans);rounds++;
      for(const k of B.sides){
        const p=s[k];
        assert.equal(p.pendingInstant,null);
        const actual=[...p.hand,...p.discard,...p.deck,...p.burned].map(E.cardIdOf);
        assert.deepEqual(B.count(actual),B.count(p.list));
        assert(p.hp>=0&&p.hp<=40&&p.shield>=0&&p.energy>=0);
      }
      if(s.status==='resolved')B.advance(s);
    }
    assert(['you','foe','draw'].includes(s.winner));
    assert.throws(()=>B.advance(s));
  }
  assert(rounds>200);
});
