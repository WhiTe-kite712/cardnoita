/* 暮钟回廊 · 无网络依赖的单人界面。只在确认时提交程序，结算回放不影响规则。
 * 快照只含玩家布置，瞬发效果生效后不可通过撤销重抽。 */
(function(B,A,Studies){
  'use strict';
  const {E,cards,ids,cores,keys,lists}=B;
  const C=window.Circuit,Q=window.PositionCode;
  const $=id=>document.getElementById(id), panel=$('panel');
  const icon=(name,more='')=>'<svg class="ic '+more+'" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
  const pad=x=>String(x).padStart(2,'0');
  const button=(act,text,klass='',attrs='')=>'<button class="'+klass+'" data-do="'+act+'" '+attrs+'>'+text+'</button>';
  const seq=Array.from({length:16},(_,i)=>ids[i]), emblems={ember:'comet',tide:'mirror',binary:'chorus'};
  const compact={ember:'钟点攻击 · 追加 3 伤',tide:'钟点盾疗 · 额外 2 盾',binary:'钟点双法术 · 追加 3 伤 2 盾'};
  function art(id) {
    const i=seq.indexOf(id==='spark'?'shot':id), x=[2.1,33.5,66,97.8][i%4],y=[2.3,33.4,64.4,96.2][i>>2];
    return '<i aria-hidden="true" class="art '+id+'" style="background-position:'+x+'% '+y+'%"></i>';
  }
  function trigger(key){
    return '<span class="core" style="--hue:'+cores[key].color+'">'+icon('star')+cores[key].name+'</span>';
  }
  const typeName={attack:'攻击',defense:'防御',support:'恢复',instant:'支线',quick:'即时'};
  const hName=h=>cards[E.cardIdOf(h)].name+(E.cardIdOf(h)==='heal'?' '+E.healAmountOf(h):'');
  function describe(h){
    const d=cards[E.cardIdOf(h)];
    return d.id==='heal'&&typeof h==='object' ? '恢复 '+E.healAmountOf(h)+' 点生命。'+(E.healAmountOf(h)>=6?'本轮不用将烧毁。':'留在手中每轮 +1，上限 6。') : d.desc;
  }
  const storageKey='cardnoita.vesper.v1';
  let selection='ember',tier='normal',opponent='random',audio=false,fast=false;
  let decks={},medals=[],record={win:0,loss:0,draw:0},noSave=false;
  let journey=null,planned=null,clears=0;
  let game=null,work=null,dialogMode='',soundCtx,msgTimer;
  const customKeys=['a','b','c'];
  const known=t=>Object.hasOwn(A.tiers,t);
  function init(){
    try{
      const data=JSON.parse(localStorage.getItem(storageKey)||'{}');
      journey=C.restore(data?.journey);
      if(Number.isSafeInteger(data?.clears)&&data.clears>0)clears=data.clears;
      for(const k of customKeys){
        const d=data?.decks?.[k];
        if(d&&keys.includes(d.core)&&!B.validate(d.deck))decks[k]={core:d.core,deck:d.deck.slice(),name:'自组 '+k.toUpperCase()};
      }
      if(Array.isArray(data.medals))medals=Studies.items.map((_,i)=>!!data.medals[i]);
      if(known(data.tier))tier=data.tier;
      if(options().includes(data.key))selection=data.key;
      if(options().includes(data.rival)||Object.hasOwn(C.elites,data.rival))opponent=data.rival;
      for(const k of Object.keys(record))if(Number.isSafeInteger(data.record?.[k])&&data.record[k]>=0)record[k]=data.record[k];
      audio=data.audio===true;fast=data.fast===true;
    }catch{noSave=true;}
    document.querySelectorAll('.motes').forEach(layer=>{
      const random=A.rng(47812);
      layer.innerHTML=Array.from({length:22},()=>'<i style="left:'+random()*98+'%;bottom:'+random()*70+'%;animation-delay:-'+random()*7+'s"></i>').join('');
    });
    soundLabel();home();
  }
  function persist(){
    try{
      localStorage.setItem(storageKey,JSON.stringify({decks,medals,tier,key:selection,rival:opponent,record,audio,fast,journey,clears}));
      noSave=false;
    }catch{noSave=true;}
  }
  function notify(text){
    const msg=$('msg');
    clearTimeout(msgTimer);
    msg.textContent=text;
    (panel.open?panel:document.body).append(msg);
    msg.classList.add('show');
    msgTimer=setTimeout(()=>msg.classList.remove('show'),2650);
  }
  function soundLabel(){
    for(const el of document.querySelectorAll('.sound')){
      el.innerHTML=icon(audio?'audio':'mute');el.title=audio?'关闭音效':'开启音效';
      el.setAttribute('aria-pressed',audio);
    }
  }
  function tone(freq=523,duration=.15,type='sine',delay=0,gain=.044){
    if(!audio)return;
    try{
      const ctx=soundCtx||(soundCtx=new (window.AudioContext||window.webkitAudioContext)());
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
      const o=ctx.createOscillator(),g=ctx.createGain(),now=ctx.currentTime+delay;
      o.type=type;o.frequency.value=freq;
      g.gain.setValueAtTime(.00001,now);g.gain.exponentialRampToValueAtTime(gain,now+.012);
      g.gain.exponentialRampToValueAtTime(.00001,now+duration);
      o.connect(g);g.connect(ctx.destination);o.start(now);o.stop(now+duration+.05);
    }catch{audio=false;soundLabel();}
  }
  function chime(){[660,990,1320].forEach((f,i)=>tone(f,.75,'sine',.072*i,.058));}
  function clearDialog(){
    if($('msg').parentNode===panel)document.body.append($('msg'));
    if(panel.open)panel.close();
    panel.replaceChildren();
    dialogMode='';hideTip();
  }
  function modal(mode,title,body,wide=false,force=false,foot=''){
    hideTip();
    if($('msg').parentNode===panel)document.body.append($('msg'));
    $('msg').classList.remove('show');
    dialogMode=mode;panel.className=wide?'wide':'';
    panel.innerHTML='<header><h2 id="heading">'+title+'</h2>'+(force?'':button('close',icon('close'),'x','aria-label="关闭"'))+'</header><div class="scrollbody">'+body+'</div>'+(foot?'<footer>'+foot+'</footer>':'');
    if(!panel.open)panel.showModal();
    panel.querySelector('.scrollbody').scrollTop=0;
  }
  function options(){return keys.concat(customKeys.filter(k=>decks[k]));}
  function load(key){return keys.includes(key)?lists[key]:decks[key]||C.elites[key];}
  function rivalTip(){
    const foe=C.elites[opponent];
    $('tierTip').innerHTML=foe?foe.tip+button('borrow','查看牌组','link'):A.tiers[tier].tip;
  }
  function home(){
    game=null;
    $('home').hidden=false;$('duel').hidden=true;
    $('tally').textContent=noSave?'当前仅临时保存':record.win+record.draw+record.loss ? record.win+' 胜　'+record.loss+' 负　'+record.draw+' 平':'';
    $('loadout').textContent=load(selection).name+'  ·  25 张';
    $('choices').innerHTML=options().map(k=>{
      const d=load(k),c=cores[d.core];
      return button('choose','<div class="emblem">'+art(emblems[d.core])+'</div><span class="choiceText"><strong>'+d.name+'<small>'+(d.style||'自组')+'</small></strong><span>'+trigger(d.core)+c.desc+'</span></span>'+icon('check','chosen'),
        'choice '+(k===selection?'picked':''),'style="--hue:'+c.color+'" aria-pressed="'+(k===selection)+'" data-key="'+k+'"');
    }).join('');
    $('rival').innerHTML='<option value="random">随机预设</option><optgroup label="预设和自组">'+options().map(k=>'<option value="'+k+'">对手 · '+load(k).name+'</option>').join('')+'</optgroup><optgroup label="进阶挑战">'+Object.entries(C.elites).map(([k,v])=>'<option value="'+k+'">挑战 · '+v.name+'</option>').join('')+'</optgroup>';
    $('rival').value=opponent;
    $('tiers').innerHTML=Object.entries(A.tiers).map(([k,t])=>button('tier',t.name,k===tier?'picked':'','data-key="'+k+'" aria-pressed="'+(tier===k)+'"')).join('');
    rivalTip();
    $('puzzleBtn').innerHTML=icon('book')+'残局研习 <small>'+medals.filter(Boolean).length+' / '+Studies.items.length+'</small>';
    $('routeBtn').innerHTML=icon('bell')+(journey?'继续连战':'三钟连战');
  }
  $('rival').onchange=()=>{opponent=$('rival').value;persist();rivalTip();};
  function studies(){
    modal('puzzles','残局研习','<p class="lead">看清对手的出招，在一轮内取胜。没有随机抽牌，可以无限次重试。</p><div class="studies">'+Studies.items.map((q,i)=>button('study','<b>'+pad(i+1)+'</b><span><strong>'+q.title+'</strong><small>'+q.topic+'</small></span>'+icon(medals[i]?'star':'arrow'),medals[i]?'done':'','data-id="'+i+'"')).join('')+'</div>',
      false,false,button('openCode','输入残局码','secondary')+button('close','返回','subtle'));
  }
  function importStudy(){
    modal('importStudy','好友残局','<p class="lead">粘贴以 Q1/ 开头的残局码。保留双方当时的血盾、能量和主槽，用一轮击败已知的对手。不会影响战绩或八关进度。</p>'+
      shareBox('','questionCode')+'<p>自己出题时，在战报重排出一套当轮获胜的指令，再点「生成残局码」。</p>',
      false,false,button('puzzles','回研习','subtle')+button('solve','开始解题','gold'));
    $('questionCode').focus();
  }

  const randomCode=()=>String(100000+Math.floor(Math.random()*900000));
  function shareBox(value,id){
    const q=id==='questionCode';
    return '<div class="codeBox"><input id="'+id+'" aria-label="'+(q?'残局码':'牌组码或挑战码')+'" type="text" maxlength="'+(q?180:60)+'" spellcheck="false" autocomplete="off" value="'+value+'">'+button('selectAll','全选','secondary','data-key="'+id+'"')+'</div>';
  }
  function exchange(){
    const spec=load(selection);
    modal('exchange','导入与分享牌组','<p class="lead">当前牌组　'+spec.name+'　'+trigger(spec.core)+'</p>'+shareBox(C.encode(spec),'deckCode')+
      '<p>复制上面的牌组码，或粘贴朋友的牌组码后进入工坊。只有点「保存并选用」才会写入本地。</p>',false,false,button('close','关闭','secondary')+button('import','在工坊打开','gold'));
  }
  function challenger(){
    const foe=C.elites[opponent];
    if(!foe)return;
    modal('challenge',foe.name+' · 进阶陪练','<p>'+trigger(foe.core)+cores[foe.core].desc+' 分享或导入这副牌可以练习同牌对局。</p>'+shareBox(foe.code,'deckCode')+deckView(foe.deck),true,false,button('close','返回','secondary')+button('import','复制到工坊','gold'));
  }
  function readDeck(){
    const d=C.decode($('deckCode').value);
    if(!d)return notify('牌组码无效，请检查版本、长度或卡牌数量');
    work={slot:customKeys.find(k=>!decks[k])||'a',counts:B.count(d.deck),core:d.core};
    workshop();
  }
  function routeCards(run){
    const stage=run.stage;
    return '<div class="routeCards">'+C.path(run).map((r,i)=>'<div class="'+(stage===i?'current':stage>i?'done':'')+'">'+art(emblems[r.core])+
      '<span><b>'+(stage>i?'✓ ':pad(i+1)+' ')+r.name+'</b><small>'+A.tiers[C.levels[i]].name+'</small></span></div>').join('')+'</div>';
  }
  function routeMenu(fresh=false,code=null){
    const saved=journey&&!fresh;
    const preview=saved?journey:C.initial(code||randomCode(),load(selection));
    const {enemy,deck}=C.next(preview);
    const tagline=saved?'已过 '+preview.stage+' 关　重试剩余 '+preview.lives+' 次　'+trigger(deck.core):'带一套牌连过三关，每关恢复至 40 血。关间可以换 1 张牌，全程有 1 次落败重试。平局免费再战。';
    const path=routeCards(preview);
    const initial='<p>下一位对手　'+enemy.name+'　'+enemy.tip+'</p>';
    const input=saved?'<p class="mono">初始挑战码　'+C.code(preview)+'</p>':
      shareBox(C.code(preview),'routeCode')+'<p>复制完整挑战码可分享同样的起始牌组与路线。也可输入 6 位数字搭配当前卡组。'+(fresh&&journey?'开启后将替换已有进度。':'')+'</p>';
    const footer=saved?button('fresh','换条路线','subtle')+button('enter',preview.phase==='trade'?'继续换牌':'继续第 '+(preview.stage+1)+' 关','gold'):
      button('reroll','随机路线','subtle')+button('loadRoute','确认挑战码','gold');
    modal('route','三钟连战'+(clears?' · 通关 '+clears+' 次':''),'<p class="lead">'+tagline+'</p>'+path+initial+input,false,false,footer);
  }
  function previewRoute(){
    const run=C.initial($('routeCode').value,load(selection));
    if(!run)return notify('请输入 6 位数字或完整挑战码');
    planned=run;
    const {deck,enemy}=C.next(run);
    modal('confirmRoute','确认连战','<p class="mono">'+C.code(run)+'</p>'+routeCards(run)+'<p class="lead">'+trigger(deck.core)+'　首关对手 '+enemy.name+'。'+(journey?'开始后将替换之前的连战进度。':'本次换牌仅在连战内生效。')+'</p><details><summary>查看起始牌组</summary>'+deckView(deck.deck)+'</details>',true,false,button('backRoute','返回','subtle')+button('beginRoute','开始第一关','gold'));
  }
  function enterRoute(){
    if(!journey)return;
    if(journey.phase==='trade'){tradeMenu();return;}
    start(null,false,journey);
  }
  function tradeMenu(){
    const {enemy,tier:level,deck}=C.next(journey);
    const choices=C.offers(journey);
    const head='<p>下一关　'+A.tiers[level].name+' · '+enemy.name+'　'+trigger(enemy.core)+'</p><p>'+enemy.tip+'</p><p class="lead">选一张加入，并用原牌组中的一张牌交换。也可以保留原牌组。</p>';
    const plans=choices.map(({take,give})=>'<div class="tradeLine">'+bookEntry(take)+'<div class="tradePick"><select id="give-'+take+'" aria-label="换出哪张牌">'+give.map(id=>'<option value="'+id+'">换出 '+cards[id].name+' ×'+B.count(deck.deck)[id]+'</option>').join('')+'</select>'+button('trade','换入','secondary','data-key="'+take+'"')+'</div></div>');
    modal('trade','关间换牌 · '+(journey.stage+1)+' / 3',head+plans.join('')+'<details><summary>查看当前牌组</summary>'+deckView(deck.deck)+'</details>',true,false,button('lobby','稍后继续','subtle')+button('keep','保持不变并出战','gold'));
  }
  function trade(take){
    const give=take?$('give-'+take).value:null;
    journey=C.change(journey,give,take);
    persist();enterRoute();
  }
  function campaignEnd(g,r){
    journey=C.after(g.route,r.winner);
    if(!journey&&r.winner==='you')clears++;
    persist();
  }
  function campaignResult(g,win,paragraph){
    const cleared=win&&!journey;
    const status=win?(cleared?'三钟齐鸣 · 连战通关':'第 '+(g.route.stage+1)+' 关胜利'):
      g.s.winner==='draw'?'平局 · 本关再战':journey?'落败 · 还有一次机会':'连战结束';
    const step=journey?button('enter',journey.phase==='trade'?'关间换牌':g.s.winner==='draw'?'再战一局':'重试本关','gold'):button('againRoute','再走一次','gold');
    const actions=button('lobby','返回大厅','subtle')+button('log','战报','secondary')+step;
    const text='<p class="mono">挑战码　'+C.code(g.route)+'</p>';
    modal('campaignResult',status,paragraph+text,false,false,actions);
  }
  function start(index=null,retry=false,route=null,code=null){
    const shared=code===null?null:Q.read(code);
    if(code!==null&&!shared)return notify('残局码无效，或随码提供的排法未能取胜');
    const study=shared?{title:'好友残局',code:shared.code,protected:shared.s.foe.half,
      tip:'看清对手的预告与半血保护。点金色钟点可以比较双方每一刻的剩余生命。',
      lesson:window.BattleNotes.line(shared.answer)}:index==null?null:Studies.items[index];
    const match=route?C.next(route):null;
    const seed=match?match.seed:retry?game.seed:Math.floor(Math.random()*0x7fffffff)+1;
    const foe=match?match.enemy.core:retry?game.foe:opponent==='random'?keys[Math.floor(Math.random()*keys.length)]:opponent;
    const {s,locked}=shared||(study?Studies.open(index):{s:B.create(seed,match?.deck||load(selection),match?.enemy||load(foe))});
    clearDialog();
    $('home').hidden=true;$('duel').hidden=false;
    $('duel').classList.toggle('study',!!study);
    $('effects').replaceChildren();
    document.querySelector('.duelHead [data-do="retry"]').hidden=!!route;
    game={s,seed,foe,locked,index,study,route,match,rank:match?.tier||tier,turns:[]};
    ready();chime();window.scrollTo(0,0);
  }
  function ready(){
    const g=game, {s}=g;
    if(!g.study){
      // 玩家操作之前锁定整轮，弃牌、撤销、查看战报都不会重算。
      const rng=window.Practice.randomFor(g.seed,s.turn,1);
      g.locked=A.choose(s,'foe',g.rank,rng,A.profile(s,'you'));
    }
    g.opPlan=B.compile(s,'foe',g.locked);
    g.mode='plan';g.board={cells:[]};g.history=[];g.frame=null;g.selected=null;g.swapping=false;
    g.peek=g.study||g.rank==='easy'?'all':g.rank==='normal'?'bell':'none';
    $('youactor').classList.remove('down');$('foeactor').classList.remove('down');
    $('duel').classList.remove('done');
    draw();$('board').scrollLeft=0;$('hand').scrollLeft=0;
    if(!g.study&&s.turn>1){
      const lost=s.turnInfo.burned.you,burned=s.turnInfo.healBurned?.you?.length;
      const notes=[];
      if(lost)notes.push('满手，'+lost+' 张转入回收区');
      if(burned)notes.push(burned+' 张治疗超过 6 已烧毁');
      if(s.turn===4)notes.push('成熟期 · 4 主槽，每轮抽 3 张');
      if(s.turn===11)notes.push('死斗期 · 回合末双方开始受到侵蚀');
      if(notes.length)notify(notes.join('　'));
    }
  }
  const editable=()=>game && game.mode==='plan'&&!game.s.you.pendingInstant;
  const capacity=()=>E.turnCapacity(game.s,'you');
  const pool=()=>game.s.you.hand.filter(h=>!E.isStaged(game.s.you,h.uid));
  const available=()=>game.s.you.energy-E.boardEnergyUsed(game.board);
  function spell(uid){
    return pool().concat(game.s.you.spark).find(h=>h.uid===uid&&!E.boardEntries(game.board).some(x=>x.uid===uid));
  }
  function cost(id){
    if(game.swapping&&game.selected!=null)return cards[id].cost;
    return id!=='split'&&!cards[id].quick&&E.boardFindOpenBranch(game.board)?0:cards[id].cost;
  }
  function reason(h){
    if(!editable()||!h)return '本轮已锁定';
    if(game.swapping){
      const target=game.board.cells[game.selected];
      if(!target)return '请先在魔杖上选择要换位的指令';
      if(target.type==='split'||h.card==='split'||cards[h.card].quick)return '支线只能整条换位，即时牌请退出换位后使用';
      return target.type==='gap'&&available()<cards[h.card].cost?'剩余能量不足':'';
    }
    if(cards[h.card].quick)return B.quickError(game.s,'you',h,E.boardEnergyUsed(game.board),E.boardSlotCount(game.board));
    if(cost(h.card)>available())return '剩余能量不足';
    if(h.card!=='split'&&!E.boardFindOpenBranch(game.board)&&E.boardSlotCount(game.board)>=capacity())return '主槽已满，可以先调整顺序或使用分裂';
    return '';
  }
  function update(board,undo=false){
    const g=game,p=g.s.you;
    if(!editable())return;
    try{B.validateProgram(g.s,'you',E.flattenBoard(board));}
    catch(e){notify(e.message);return;}
    const next=E.boardEntries(board).filter(h=>h.card!=='spark').map(h=>h.uid);
    // 回收操作完全可逆，满手时请先消耗手牌，防止撤销重抽或丢弃高价值的牌。
    if(p.hand.length-next.length>Math.max(E.actualHandCount(p),p.handLimit)){
      notify('手牌已满，先打出一张手牌再卸下指令');return;
    }
    if(undo)g.history.pop();
    else{
      if(g.history.length>=100)g.history.shift();
      g.history.push(g.board);
    }
    p.staged=next;g.board=board;
    g.selected=null;g.swapping=false;draw();
    tone(380+E.boardEntries(board).length*64,.17);
    if(!undo)$('board').scrollLeft=$('board').scrollWidth;
  }
  function cast(h){
    const g=game,{s,board}=g,p=s.you;
    const lost=s.turnInfo.burned.you;
    const result=B.instant(s,'you',h,E.boardEnergyUsed(board),E.boardSlotCount(board));
    g.history=[];g.selected=null;g.swapping=false;
    tone(780,.3);draw();
    if(result.needsChoice){
      const memory=h.card==='memory';
      modal('pick',cards[h.card].name,'<p class="lead">'+(memory?'从牌库顶选 1 张加入手牌，其他牌进入回收区。':'取回 1 张，其余牌按原先顺序回到回收区。')+'</p><div class="pickrow">'+p.pendingInstant.entries.map((x,i)=>card(x,i,'pick')).join('')+'</div>',false,true);
      return;
    }
    const n=s.turnInfo.burned.you-lost;
    const effects={meditate:'下轮多抽 2 张，手牌上限 +2',scripture:'抽取 '+(result.drawn?.length||0)+' 张',respite:'能量 +2，本轮主槽 −1'};
    notify(result.text||cards[h.card].name+' · '+effects[h.card]+(n?'，其中 '+n+' 张满手回收':''));
  }
  function place(uid,target=null,section=null){
    if(!editable())return;
    const h=spell(uid);
    if(!h)return;
    const err=reason(h);
    if(game.swapping&&target==null){
      if(err)return notify(err);
      target=game.selected;
    }
    if(cards[h.card].quick){
      if(err)return notify(err);
      return cast(h);
    }
    const b=E.cloneBoard(game.board),cell=b.cells[target];
    if(cell&&h.card!=='split'){
      if(cell.type==='split'&&section!=null)cell.branch[section]={...h};
      else if(cell.type!=='split')b.cells[target]={...h,type:'card'};
      else return notify('请拖到具体的支线格中');
    }else{
      const r=E.boardQuickAdd(b,h,{energy:game.s.you.energy,capacity:capacity()});
      if(!r.ok)return notify(r.message);
    }
    update(b);
  }
  function arrange(action,i,j){
    if(!editable())return;
    const b=E.cloneBoard(game.board);
    if(action==='clear')b.cells=[];
    else if(action==='undo'){
      if(game.history.length)update(game.history.at(-1),true);return;
    }else if(action==='wait'){
      if(E.boardSlotCount(b)>=capacity())return notify('没有空余的主槽');
      b.cells.push({type:'gap'});
    }else if(action==='toggle')E.boardToggleBranch(b,i);
    else if(action==='swap'){
      if(i===j||!b.cells[i]||!b.cells[j])return;
      [b.cells[i],b.cells[j]]=[b.cells[j],b.cells[i]];
    }else if(action==='remove'){
      if(!b.cells[i])return;
      if(j==null)b.cells.splice(i,1);else b.cells[i].branch[j]=null;
    }
    update(b);
  }
  function selectSwap(i){
    const g=game;
    if(!editable()||!g.swapping||!g.board.cells[i])return;
    if(g.selected===i){g.selected=null;}
    else if(g.selected==null){g.selected=i;tone(540,.15);}
    else return arrange('swap',g.selected,i);
    document.querySelectorAll('#board .socket').forEach(el=>el.classList.toggle('target',+el.dataset.i===g.selected));
    hand();
  }
  function pick(index){
    if(!game.s.you.pendingInstant)return;
    const r=E.resolveInstantChoice(game.s,'you',index);
    clearDialog();tone(910,.22);draw();notify('获得 '+cards[r.chosen].name);
  }
  function card(h,i,action='use'){
    const id=E.cardIdOf(h),d=cards[id],live=action==='use',problem=live?reason(h):'';
    const fee=live?cost(id):d.cost;
    const key=live?'<kbd>'+((i+1)%10)+'</kbd>':'';
    const speed=d.quick?'即时':id==='split'?'并行':d.speed+' 刻';
    const tag=live&&game.swapping?'替换':d.quick?'释放':id==='split'?'开支线':fee?'装填':'进支线';
    const attrs=live?'data-uid="'+h.uid+'" draggable="'+(editable()&&!d.quick)+'"':'data-id="'+i+'"';
    return button(action,'<div class="corners"><b>'+icon('zap')+fee+'</b><small>'+speed+'</small></div>'+art(id)+'<strong>'+hName(h)+'</strong><span class="desc">'+describe(h)+'</span><div class="cardBase">'+key+'<span>'+(live?tag:'选取')+'</span></div>',
      'card '+d.kind+(problem?' off':''),attrs+' data-card="'+id+'" aria-label="'+hName(h)+'，'+describe(h)+(problem?'，'+problem:'')+'"');
  }

  function hud(side,after){
    const {s,study,foe,mode}=game,p=s[side],u=side==='you',c=cores[p.core];
    const info=after||p;
    const label=u?'你':study?'守钟人':game.route?game.match.enemy.name:A.tiers[game.rank].name;
    const deck=study?(u?'研习':'残局'):game.route?(u?'连战 '+(game.route.stage+1)+'/3':A.tiers[game.rank].name):load(u?selection:foe).name;
    const guard=info.half?'<span class="guard" title="半血保护尚未触发">'+icon('star')+'</span>':'';
    const handN=u?E.actualHandCount(p):p.hand.length;
    const sideText=mode==='playing'?'':(' · 手牌 '+handN);
    const stagger=info.hp*100/s.maxHp;
    $('hud'+side).innerHTML='<div class="hudtitle"><strong>'+label+'</strong>'+trigger(p.core)+'<small>'+deck+sideText+'</small></div><div class="life"><span class="red" style="width:'+stagger+'%"></span><span class="lifeNum">'+info.hp+' / '+s.maxHp+'</span>'+guard+'</div><div class="status"><span class="ward">'+icon('shield')+info.shield+'</span><span class="coretip" data-tip="'+c.desc+'">'+compact[p.core]+'</span></div>';
  }
  function opText(plan,t){
    const r=plan.ticks[t];
    if(!r||!r.n)return '无施法';
    return r.labels.filter(x=>!['等待','分裂'].includes(x)).join('＋')+(r.ring?' ✦':'');
  }
  function hints(){
    const {s,opPlan,peek,study,mode,frame}=game;
    const title=study?button('clue',icon('book')+' 提示','subtle'):'';
    let txt='';
    if(mode==='playing'&&frame){
      txt=frame.erosion?'死斗侵蚀 · 双方 −'+frame.erosion:'第 '+frame.tick+' 刻　'+frameNames(frame.you)+'　 / 　'+frameNames(frame.foe);
    }else if(mode!=='plan'){
      const last=game.turns.at(-1);
      txt='本轮　敌方损失 '+last.dealt+' 生命  ·  我方损失 '+last.taken+' 生命';
    }else if(peek==='all'){
      const visible=opPlan.ticks.filter(r=>r&&r.n).map(r=>'第'+r.t+'刻 '+opText(opPlan,r.t));
      txt='对手预告　'+(visible.join('　')||'本轮空过');
    }else if(peek==='bell')txt='对手钟点　'+opText(opPlan,s.bell);
    else txt='对手已锁定　·　出招隐藏';
    $('hints').innerHTML='<span>'+txt+'</span>'+title;
  }
  function head(){
    const {s,study,index}=game, phase=E.phaseForTurn(s.turn);
    const next=s.turn>=11?'侵蚀 −'+(s.turn-10):study?(study.protected?'敌方有半血保护':'本轮取胜'):'下轮第 '+B.bell(s.turn+1)+' 刻';
    const title=study?(study.code?'好友 · 第 '+s.turn+' 轮':pad(index+1)+' · '+study.title):'第 '+s.turn+' 回合 <span>· '+phase.name+'</span>';
    $('round').innerHTML='<div>'+title+'</div><strong>'+icon('bell')+'第 '+s.bell+' 刻</strong><small>'+next+'</small>';
    hud('you');hud('foe');hints();
  }
  const sum=arr=>arr.reduce((m,v)=>m+v,0);
  function stamp(r){
    if(!r)return '<span class="blank">—</span>';
    const tips=[];
    const power=sum(r.raw);
    if(power)tips.push('<span class="strike">'+power+'伤</span>');
    if(r.pierce)tips.push('<span class="strike">穿×'+r.pierce+'</span>');
    if(r.ward)tips.push('<span class="defend">'+r.ward+'盾</span>');
    if(r.heal)tips.push('<span class="support">'+r.heal+'疗</span>');
    if(r.mirrors)tips.push('<span class="defend">反</span>');
    if(!tips.length&&r.labels.includes('等待'))tips.push('等待');
    return tips.join(' ')||'<span class="blank">—</span>';
  }
  function forecast(plan){
    const {s,peek,opPlan}=game,exact=peek==='all';
    // 仅完整预告模式可以参与精确推演。术士及以上一律只按对手空过估算。
    const foe=exact?opPlan:B.compile(s,'foe',[]);
    const result=B.duel(s,plan,foe);
    const loss=sum(result.frames.filter(f=>!f.erosion).map(f=>f.foe.lost));
    return {exact,result,loss};
  }
  function timings(){
    if(!editable())return;
    const g=game,{s,board}=g,plan=B.compile(s,'you',E.flattenBoard(board));
    const {exact,result}=forecast(plan);
    const details=result.frames.map(f=>{
      const cell=k=>{
        const event=f[k],r=event.row;
        const effect=f.erosion?'侵蚀 −'+f.erosion:(r.n?stamp(r):'');
        const change=eventText(event);
        return '<div><strong>'+frameNames(event)+'</strong><div>'+effect+'</div><small>'+change+'</small><span>'+event.hp+' 血　'+event.shield+' 盾</span></div>';
      };
      return '<div class="logrow">'+cell('you')+'<b>'+(f.erosion?'侵蚀':(f.tick===s.bell?icon('bell'):'')+f.tick+' 刻')+'</b>'+cell('foe')+'</div>';
    });
    const explanation=exact?'对手已完整预告，按双方当前排法逐刻计算。':'暂按对手空过计算，计入已有护盾、半血保护和死斗侵蚀。对手实际出招会改变结果。';
    const advice=trigger(s.you.core)+'　'+cores[s.you.core].desc;
    const table='<div class="logrow logtitle"><strong>我方</strong><b>时点</b><strong>对手'+(exact?'':'（假设空过）')+'</strong></div>';
    modal('timings','施放预演 · 第 '+s.turn+' 回合','<p class="lead">'+explanation+'</p><p>'+advice+'</p>'+table+(details.join('')||'<p>尚未装填法术。点手牌加入魔杖。</p>'),true,false,button('close','继续编排','gold'));
  }
  function preview(plan){
    const s=game.s;
    const count=Math.max(3,s.bell,plan.ticks.length-1,capacity());
    const {exact,result,loss}=forecast(plan);
    const rail=[];
    for(let i=1;i<=count;i++){
      const row=plan.ticks[i],special=i===s.bell;
      const info=row?[...row.labels,...row.bonus].join('、'):'没有安排法术';
      rail.push(button('timings','<b>'+(special?icon('bell'):'')+i+'</b><div>'+stamp(row)+'</div>','tick '+(special?'clock ':'')+(row?.ring?'lit':''),'data-tip="第 '+i+' 刻 · '+info+'　点击查看预演"'));
    }
    const hint=exact?'根据完整预告计算生命。两数分别是我方与对方的预计剩余生命。':'对手空过时预计打掉的生命，未计侵蚀和反击。';
    const score=exact?'<span class="defend">'+result.you.hp+'</span> / <span class="strike">'+result.foe.hp+'</span>':'伤血 '+loss;
    return button('timings','<span>'+(exact?'预演 · 余血':'对手空过时')+'</span><b>'+score+'</b>','summary','data-tip="'+hint+' 点击查看明细。"')+'<div class="ticks">'+rail.join('')+'</div>'+button('timings',icon('bell')+(plan.ring?'已对齐':'未对齐'),'align '+(plan.ring?'lit':''),'data-tip="'+cores[s.you.core].desc+'"');
  }
  function slot(cell,i,map,allow){
    const drag=allow===true?'draggable="true"':'';
    const off=allow?'':'disabled';
    const at='data-i="'+i+'" ';
    if(!cell)return '<div class="socket vacant" data-i="'+i+'">＋</div>';
    if(cell.type==='split'){
      const full=cell.branch.every(Boolean);
      const details=cell.branch.map((token,j)=>token?
        button('remove',art(token.card)+'<span>'+hName(token)+'</span><small>'+map.get(token.uid)+'刻</small>','branch filled',at+'data-j="'+j+'" '+off):
        '<div class="branch" '+at+'data-j="'+j+'">'+(cell.closed?'空位':'支线 '+(j+1))+'</div>').join('');
      return '<div class="fork socket" '+at+drag+'><div>'+button('remove',art('split')+'分裂 ×','forkTitle',at+off)+
        button('toggle',full?'已满':cell.closed?'展开':'收束','toggle',at+(full?'disabled':off))+'</div>'+details+'</div>';
    }
    const gap=cell.type==='gap';
    const inner=gap?icon('wait')+'<span>等待</span>':art(cell.card)+'<span>'+hName(cell)+'</span><small>'+map.get(cell.uid)+'刻</small>';
    return button('remove',inner,'socket spell '+(gap?'gap':cards[cell.card].kind),at+drag+' '+off+' aria-label="移除'+(gap?'等待':hName(cell))+'"');
  }
  function slots(plan,allow){
    const {board}=game,cells=board.cells.slice();
    const map=new Map(plan.analysis.events.map(ev=>[ev.uid,ev.tick]));
    for(let i=E.boardSlotCount(board);i<capacity();i++)cells.push(null);
    return '<div class="lane">'+(cells.length?cells.map((c,i)=>slot(c,i,map,allow)).join('<span class="join">›</span>'):'<div class="nomana">本轮无主槽 · 仍可分裂</div>')+'</div>';
  }
  function controls(){
    const {s,mode,board,history}=game, u=s.you;
    const can=mode==='plan',spark=spell(u.spark.uid);
    $('tools').innerHTML='<div class="meter" data-tip="能量每轮重置，支线牌少耗 1 点。">'+icon('zap')+'<strong>'+(can?available():u.energy)+'</strong><small> / '+u.energyCap+'</small><span>能量</span></div>'+
      (can?'<div class="pair">'+button('spark',art('spark')+'基础弹','util','data-tip="每轮提供一发 2 伤害的基础弹，主线耗 1 能量，支线免费。" '+(!spark?'disabled':''))+
      button('wait',icon('wait')+'等待','util','data-tip="不费能量，占一个主槽，让后面的主线延后一刻。" '+(E.boardSlotCount(board)===capacity()?'disabled':''))+'</div>':'<span class="caption">回合 '+s.turn+'</span>');
    const speed=button('speed',fast?'快速回放':'正常回放','subtle');
    if(can){
      $('buttons').innerHTML='<div class="pair">'+button('undo',icon('retry')+'撤销','subtle',history.length?'':'disabled')+
        button('clear','清空','subtle',board.cells.length?'':'disabled')+'</div>'+
        button('commit',icon('play')+(E.boardEntries(board).length?'施放':'空过'),'gold','id="fire"');
    }else if(mode==='playing')$('buttons').innerHTML=speed+button('skip','跳过演出','secondary');
    else $('buttons').innerHTML=speed+button(mode==='over'?'result':'next',mode==='over'?'查看结果':'下一回合 '+icon('arrow'),'gold','id="next"');
  }
  function hand(){
    const {s,mode,study,board}=game,p=s.you;
    const cardsInHand=pool(),n=cardsInHand.length;
    const open=E.boardFindOpenBranch(board);
    const guide=open?'下一张非即时法术进入支线 · 点收束回到主线':
      study?'目标 · 在这一轮击败对手并存活':
      mode!=='plan'?'战报可查看每一刻的结算':
      p.wandPenalty?'已冥想 · 下轮抽牌与上限 +2':
      '点牌装填 · 即时牌直接生效 · 点刻数看预演';
    $('handLabel').innerHTML='<b>手牌</b> '+n+' / '+p.handLimit+(n>2?'<span class="swipe">← 滑动 →</span>':'');
    const swap=mode==='plan'&&(board.cells.length>=2||board.cells.length&&cardsInHand.some(h=>!cards[h.card].quick&&h.card!=='split'));
    const swapping=swap&&game.swapping;
    $('tipline').innerHTML=(swapping?game.selected==null?'先点魔杖上的指令':'再点指令换位，或点手牌替换主线':guide)+
      (swap?button('reorder',swapping?'取消换位':'⇄ 换位','link','aria-pressed="'+swapping+'"'):'');
    $('piles').innerHTML=icon('stack')+(study?'残局牌面':'牌库 '+p.deck.length+'　回收 '+p.discard.length);
    $('hand').innerHTML=cardsInHand.map((h,i)=>card(h,i)).join('')||emptyHand();
    $('hand').style.setProperty('--n',Math.max(n,1));
  }
  function emptyHand(){
    const {s,mode,board}=game;
    if(mode!=='plan')return '<div class="emptyhand">'+(mode==='playing'?'正在逐刻结算…':button('log',icon('book')+' 查看战报与复盘','secondary'))+'</div>';
    const plan=B.compile(s,'you',E.flattenBoard(board));
    const list=plan.ticks.filter(r=>r?.n).map(r=>'<div><small>'+r.t+' 刻</small><strong>'+r.labels.filter(n=>n!=='分裂').join('＋')+'</strong><span>'+r.bonus.join(' · ')+'</span></div>');
    const hint=spell(s.you.spark.uid)&&!reason(s.you.spark)?'本轮还可装填基础弹。':'点已装填的牌即可卸下。';
    return '<section class="emptyplan"><div class="sequence">'+(list.join('')||'本轮未装填法术')+'</div><div>'+hint+button('timings','查看逐刻预演 '+icon('arrow'),'link')+'</div></section>';
  }
  function draw(){
    const {s,board}=game;
    const plan=B.compile(s,'you',E.flattenBoard(board));
    hideTip();head();
    $('rail').innerHTML=preview(plan);
    $('board').innerHTML=slots(plan,true);
    controls();hand();
  }

  function frameNames(item){
    return item.row.labels.concat(item.row.bonus,item.counter?['反击']:[],item.guard?['半血保护']:[]).join('＋')||'—';
  }
  function eventText(item){
    const bits=[];
    if(item.healed)bits.push('治疗 '+item.healed);
    if(item.row.ward)bits.push('得盾 '+item.row.ward);
    if(item.blocked)bits.push('耗盾 '+item.blocked);
    if(item.lost)bits.push('失血 '+item.lost);
    if(item.guard)bits.push('保护 +'+B.values.aftershield+' 盾');
    return bits.join(' · ');
  }
  function turnLog(turn){
    const names=side=>turn.quick[side].map(x=>x.name).join('、')||'—';
    const detail=item=>'<div><strong>'+frameNames(item)+'</strong><small>'+eventText(item)+'</small><span>'+item.hp+' 血　'+item.shield+' 盾</span></div>';
    const row=frame=>'<div class="logrow">'+detail(frame.you)+'<b>'+(frame.erosion?'侵蚀':frame.tick+' 刻')+'</b>'+detail(frame.foe)+'</div>';
    return '<details '+(turn===game.turns.at(-1)?'open':'')+'><summary>第 '+turn.turn+' 回合　<small>我方 −'+turn.taken+'　对手 −'+turn.dealt+'　钟点 '+turn.bell+'</small></summary>'+
      '<div class="logrow logtitle"><strong>我方</strong><b>时点</b><strong>对手</strong></div><div class="logrow"><div>'+names('you')+'</div><b>即时</b><div>'+names('foe')+'</div></div>'+
      (turn.frames.map(row).join('')||'<p>双方空过</p>')+button('inspect',icon('retry')+'用这手牌重排试算','secondary','data-id="'+game.turns.indexOf(turn)+'"')+'</details>';
  }
  function log(){
    const rows=game.turns.slice().reverse().map(turnLog);
    modal('log','回合战报',rows.join('')||'<p>还没有结算过的回合。施放后，可以在这里查看双方的指令和生命变化。</p>',true,false,rows.length?button('report','生成试玩记录','secondary')+button('close','返回','gold'):'');
  }
  function report(){
    const data=window.BattleNotes.make(game);
    if(!data)return;
    modal('report','试玩记录','<p class="lead">已结算回合的 Markdown 记录。全选后按 Ctrl+C，手机可以长按复制。不会自动发送。</p><textarea id="summaryText" aria-label="试玩记录" readonly></textarea>',true,false,
      button('log','回战报','secondary')+button('selectAll','全选文本','gold','data-key="summaryText"'));
    $('summaryText').value=data;
  }
  // 复盘使用独立棋盘。正式对局既不能回退，也不会重复发牌或计分。
  let trial=null;
  function inspect(index){
    const turn=game.turns[index];
    if(!turn||game.mode==='playing')return;
    const z=window.Rehearsal.open(turn.frozen);
    trial={...z,board:E.cloneBoard(z.old),answer:null,index};
    showTrial();
  }
  function showTrial(){
    const z=trial;
    const enemy=z.op.ticks.filter(r=>r?.n).map(r=>'第 '+r.t+' 刻 '+opText(z.op,r.t)).join('　');
    const intro='<p class="trialNote">对手原招　'+(enemy||'本轮空过')+'</p><div id="compare"></div><div id="labbar"></div><div id="tryBoard"></div><div id="tryHand"></div><p id="evalText"></p>';
    const foot=button('log','回战报','subtle')+button('restore','恢复原排法','secondary')+button('suggest','看参考排法','gold');
    modal('review','第 '+z.s.turn+' 回合 · 重排试算',intro,true,false,foot);
    rerun();
  }
  function rerun(note=''){
    const z=trial,b=z.board,{plan,result}=z.measure(b);
    const map=new Map(plan.analysis.events.map(ev=>[ev.uid,ev.tick]));
    const comparison=(label,r)=>{
      const rating=r.winner==='you'?'胜':r.winner==='foe'?'负':r.winner==='draw'?'平':'继续';
      return '<div><strong>'+label+'　'+rating+'</strong><span>我方 '+r.you.hp+' 血 / '+r.you.shield+' 盾</span><span>对手 '+r.foe.hp+' 血 / '+r.foe.shield+' 盾</span></div>';
    };
    $('compare').innerHTML=comparison('原局',z.real.result)+comparison('试算',result);
    const data=trigger(z.s.you.core)+'　钟点 '+z.s.bell+'　剩余能量 '+(z.energy-plan.energy)+'　主槽 '+plan.used+'/'+z.cap;
    const share=result.winner==='you'?button('shareStudy','生成残局码','link'):'';
    $('labbar').innerHTML='<span>'+data+'</span>'+share+button('wait','等待','util',plan.used>=z.cap?'disabled':'')+button('clear','清空','subtle');
    $('tryBoard').innerHTML='<div class="lane">'+(b.cells.map((c,i)=>slot(c,i,map,'trial')).join('<span class="join">›</span>')||'点下方卡牌重新装填')+'</div>';
    $('tryHand').innerHTML=z.unused(b).map(h=>button('trialCard',art(h.card)+hName(h),'util','data-uid="'+h.uid+'"')).join('');
    const summary=result.frames.filter(f=>f.you.row.n||f.foe.row.n||f.erosion).map(f=>{
      return '<span>'+(f.erosion?'侵蚀':f.tick+' 刻')+'　'+(f.you.row.bonus.join(' · ')||'')+' <b class="defend">我 −'+f.you.lost+'</b> <b class="strike">敌 −'+f.foe.lost+'</b></span>';
    });
    $('evalText').innerHTML='<span class="trialTicks">'+summary.join('')+'</span>'+ (note||'可卸下、重排法术。已生效的即时牌保持不变，试算不影响正式对局。');
  }
  function experiment(cmd,uid,i,j){
    const z=trial,b=E.cloneBoard(z.board);
    if(cmd==='shareStudy'){
      const code=Q.write(game.turns[z.index].frozen,E.flattenBoard(b));
      if(!code)return notify('需要一套能在本轮获胜的合法排法');
      modal('shareStudy','分享这一手','<p class="lead">这道题已经过胜负验证。复制下方残局码，朋友可在「残局研习 → 输入残局码」中挑战。</p>'+
        shareBox(code,'questionCode')+'<p>包含当时可装填的己方手牌、对手已公开的出招和你选定的一种解法。不会附带其他回合或自动发送。</p>',
        false,false,button('backTrial','回到试算','gold'));
      $('questionCode').readOnly=true;return;
    }
    if(cmd==='restore'){z.board=E.cloneBoard(z.old);rerun();return;}
    if(cmd==='suggest'){
      if(!z.answer)z.answer=z.suggest();
      z.board=E.cloneBoard(z.answer.board);
      rerun('已知对手出招，比较了 '+z.answer.visited+' 种排法。'+(z.answer.improved?'这是一种按本轮胜负、血盾差和用牌数筛选的排法，未考虑下轮抽牌。':'暂未找到比原排法更好的结果。'));return;
    }
    if(cmd==='trialCard'){
      const h=z.unused(b).find(v=>v.uid===uid);
      const r=E.boardQuickAdd(b,h,{capacity:z.cap,energy:z.energy});
      if(!r.ok)return notify(r.message);
    }else if(cmd==='remove'){
      if(j==null)b.cells.splice(i,1);else b.cells[i].branch[j]=null;
    }else if(cmd==='toggle')E.boardToggleBranch(b,i);
    else if(cmd==='clear')b.cells=[];
    else if(cmd==='wait'&&E.boardSlotCount(b)<z.cap)b.cells.push({type:'gap'});
    z.board=b;rerun();
  }
  function replayRail(){
    const {mode,frame,s}=game;
    const list=game.turns.at(-1);
    const ticks=list.frames.map((f,i)=>{
      const pending=mode==='playing'&&i>=game.marker;
      const label=pending?'等待结算':f.erosion?'侵蚀':frameNames(f.you)+' / '+frameNames(f.foe);
      const damage=pending?'…':'<span class="defend">'+(f.you.lost?'−'+f.you.lost:'·')+'</span> / <span class="strike">'+(f.foe.lost?'−'+f.foe.lost:'·')+'</span>';
      return '<div class="tick '+(f===frame?'lit ':'')+(f.tick===s.bell&&!f.erosion?'clock':'')+'" data-tip="'+label+'"><b>'+(f.erosion?'蚀':f.tick)+'</b><div>'+damage+'</div></div>';
    }).join('');
    $('rail').innerHTML='<div class="summary"><span>每刻失血</span><b><span class="defend">我方</span> / <span class="strike">对方</span></b></div><div class="ticks">'+(ticks||'双方空过')+'</div>'+button('log',mode==='playing'?'结算中':'看详情','align',''+(mode==='playing'?'disabled':''));
    const lit=$('rail').querySelector('.lit');
    if(lit)lit.parentNode.scrollLeft=lit.offsetLeft-lit.parentNode.clientWidth/2;
  }
  function rememberResult(g,r){
    if(g.route)return campaignEnd(g,r);
    if(g.study?.code)return;
    if(g.study){
      if(r.winner==='you')medals[g.index]=true;
    }else record[r.winner==='you'?'win':r.winner==='foe'?'loss':'draw']++;
    persist();
  }
  function commit(force=false){
    if(!editable())return;
    const g=game,{s,board}=g;
    const tokens=E.flattenBoard(board);
    if(!force&&!tokens.some(h=>h&&h.card!=='split')){
      modal('pass','确认空过本轮？','<p>当前没有装填有效法术。'+(spell(s.you.spark.uid)?'每轮都可以使用一次基础弹。':'')+'</p>',false,false,button('close','继续编排','secondary')+button('pass','确认空过','gold'));
      return;
    }
    clearDialog();
    const before={you:{...s.you},foe:{...s.foe}};
    g.swapping=false;g.selected=null;
    const plan=B.compile(s,'you',tokens);
    const frozen=window.Rehearsal.capture(s,board,g.locked);
    const r=B.play(s,tokens,g.locked);
    g.turns.push({turn:s.turn,bell:s.bell,frozen,frames:r.frames,quick:s.turnInfo.instantPlays,
      dealt:sum(r.frames.map(f=>f.foe.lost)),taken:sum(r.frames.map(f=>f.you.lost))});
    if(s.status==='over'||g.study)rememberResult(g,r);
    g.mode='playing';g.frame=null;g.marker=0;g.visible=before;
    $('board').innerHTML=slots(plan,false);
    $('duel').classList.add('done');
    hud('you',before.you);hud('foe',before.foe);controls();hand();replayRail();
    g.timer=setTimeout(()=>step(g),fast?0:80);
  }
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
  // 卡面与弹道复用同一张法术图集。命中时点取自结算帧，快放和跳过不重新算伤害。
  function stageEffects(frame,span,layer){
    const b=layer.getBoundingClientRect();
    function center(el){
      const r=el.getBoundingClientRect();
      return {x:r.left+r.width*.48-b.left,y:r.top+r.height*.58-b.top,h:r.height};
    }
    function effect(css,x,y,size,html=''){
      const e=document.createElement('div');
      e.className=css;e.style.left=x+'px';e.style.top=y+'px';
      e.style.width=size+'px';e.innerHTML=html;layer.append(e);return e;
    }
    function pulse(css,pos,html,delay=0){
      const e=effect('aura '+css,pos.x,pos.y,pos.h*.81,html);
      e.animate([{scale:'.35',opacity:0},{scale:'1',opacity:.97,offset:.3},{scale:'1.16',opacity:0}],
        {duration:span*(.88-delay),delay:span*delay,easing:'ease-out',fill:'both'});
    }
    for(const side of B.sides){
      const a=frame[side],self=$(side+'actor'),op=$(B.other(side)+'actor');
      const from=center(self),to=center(op),d=side==='you'?1:-1;
      if(!from.h)continue;
      if(a.row.ring)pulse('resonance',from,icon('star'));
      if(a.row.ward||a.blocked)pulse('wardFx',from,icon('shield'));
      if(a.guard)pulse('guardFx',from,icon('star'),.4);
      if(a.healed)pulse('recover',from,'+');
      const spells=a.row.labels.map(n=>n==='余响'?'echo':ids.concat('spark').find(id=>cards[id].name===n)).filter(id=>cards[id]?.kind==='attack');
      if(a.counter)spells.push('mirror');
      if(!spells.length&&a.row.raw.length)spells.push('shot');
      if(!spells.length)continue;
      self.animate([{translate:'0'},{translate:(d*10)+'px -3px',offset:.28},{translate:'0'}],{duration:span*.57,easing:'ease-out'});
      const big=spells.includes('comet');
      tone(big?245:418,.16,'triangle',0,.032);
      for(const [i,id] of spells.slice(0,4).entries()){
        const size=Math.min(54,Math.max(20,from.h*(id==='comet'?.39:id==='spark'?.18:.29)));
        const x=from.x+d*from.h*.24,dx=to.x-d*to.h*.15-x;
        const y=from.y-(id==='comet'?from.h*.44:0),dy=to.y-y;
        const h=Math.min(b.height*.16,Math.abs(dx)*.075)+12*i;
        const bolt=effect('bolt '+side,x,y,size,art(id));
        const sprite=bolt.firstElementChild;
        const base=({pierce:45,shot:45,spark:45,comet:-135,echo:45})[id]||0;
        if(base)sprite.style.transform='rotate('+base+'deg)';
        const frames=Array.from({length:13},(_,j)=>{
          const t=j/12,v=dy-4*h*(1-2*t);
          const angle=base?Math.atan2(v,dx):0;
          return {transform:'translate('+dx*t+'px,'+(dy*t-4*h*t*(1-t))+'px) rotate('+angle+'rad) scale('+(j===0?.38:1)+')',opacity:j===0||j===12?0:1};
        });
        bolt.animate(frames,{delay:span*.028*i,duration:span*(.44-.028*i),fill:'both'});
      }
      for(let n=0;n<6;n++){
        const theta=Math.PI*2*n/6,dist=to.h*(.24+.1*(n%2));
        const flake=effect('flare '+side,to.x-d*to.h*.1,to.y,5);
        flake.animate([{translate:'0px 0px',opacity:0,scale:1.3},{opacity:1,offset:.12},
          {translate:Math.cos(theta)*dist+'px '+(Math.sin(theta)*dist+11)+'px',scale:.3,opacity:0}],
          {duration:span*.46,delay:span*.4,easing:'ease-out',fill:'both'});
      }
    }
  }
  function step(g){
    if(game!==g||g.mode!=='playing')return;
    const frame=g.turns.at(-1).frames[g.marker++];
    if(!frame){finish();return;}
    g.frame=frame;
    hints();replayRail();
    const paced=!(fast||reduceMotion.matches);
    const span=paced?660:140;
    const effects=$('effects');
    effects.replaceChildren();
    if(frame.you.row.ring||frame.foe.row.ring)chime();
    if(paced)stageEffects(frame,span,effects);
    g.timer=setTimeout(()=>{
      for(const side of B.sides){
        const a=frame[side],item=g.visible[side];
        item.hp=a.hp;item.shield=a.shield;
        if(a.guard)item.half=false;
        hud(side,item);
        const lines=[a.guard?'半血保护':'',a.healed?'+'+a.healed:'',a.lost?'−'+a.lost:'',a.blocked?'挡 '+a.blocked:'',a.row.ward?'盾 +'+a.row.ward:''].filter(Boolean);
        if(lines.length){
          const mark=document.createElement('span');
          mark.className='popup '+side+(a.lost?' hurt':'');
          mark.textContent=lines.join(' · ');effects.append(mark);
        }
        if(a.lost){
          tone(134,.19,'triangle');
          if(paced)$(side+'actor').animate([{translate:'0'},{translate:'-5px 0',filter:'brightness(2)'},{translate:'5px 0'},{translate:'0'}],{duration:220});
        }
        if(!a.hp)$(side+'actor').classList.add('down');
      }
      g.timer=setTimeout(()=>step(g),span*.56);
    },span*.44);
  }
  function finish(){
    const g=game;
    if(!g||g.mode!=='playing')return;
    clearTimeout(g.timer);$('effects').replaceChildren();
    g.mode=g.s.status==='over'||g.study?'over':'review';
    g.frame=null;head();replayRail();controls();hand();
    if(g.mode==='over'){
      for(const side of B.sides)$(side+'actor').classList.toggle('down',!g.s[side].hp);
      if(g.s.winner==='you')[523,659,784,1047].forEach((x,i)=>tone(x,.45,'sine',.09*i));
      showResult();
    }
  }
  function showResult(){
    const {s,study,index,turns}=game,win=s.winner==='you';
    const title=study?(win?'研习完成':'未能破局'):win?'对决胜利':s.winner==='draw'?'同归于尽':'对决落败';
    const line=turns.at(-1),stats=s.stats.you;
    const last=line.frames.findLast(f=>f.you.lost||f.foe.lost);
    const detail=last?(last.erosion?'死斗侵蚀':('第 '+last.tick+' 刻　我方 '+frameNames(last.you)+' · 对手 '+frameNames(last.foe))):'';
    const copy=study?(win?'参考思路　'+study.lesson:study.tip):'共 '+s.turn+' 回合　·　'+(s.winReason==='erosion'?'死斗侵蚀':'生命归零');
    const paragraph='<p class="lead">'+copy+'</p><div class="results">'+[['剩余生命',s.you.hp],['造成伤害',stats.hpDamageDealt],['钟点触发',stats.rings||0],['使用卡牌',stats.cardsPlayed]].map(([k,n])=>'<div><b>'+n+'</b><span>'+k+'</span></div>').join('')+'</div><p>'+detail+'</p>';
    if(game.route)return campaignResult(game,win,paragraph);
    const next=study&&!study.code&&win&&index+1<Studies.items.length?button('study','下一题 '+icon('arrow'),'gold','data-id="'+(index+1)+'"'):
      study?button('retry','重试本题','gold'):button('rematch','再来一局','gold');
    const actions=button('exit','返回','subtle')+button('log','战报','secondary')+button('inspect','复盘','secondary','data-id="'+(turns.length-1)+'"')+(study?'':button('retry','同局重试','secondary'))+next;
    modal('result',title,paragraph,false,false,actions);
  }

  function bookEntry(id,n){
    const c=cards[id],txt=typeof n==='number'?'<b>× '+n+'</b>':'';
    return '<div class="entry '+c.kind+'">'+art(id)+'<div><strong>'+c.name+' <small>'+typeName[c.kind]+' · '+c.cost+' 能量'+(c.speed?' · '+c.speed+' 刻':'')+'</small></strong><span>'+c.desc+'</span></div>'+txt+'</div>';
  }
  function deckView(deck){
    const ct=B.count(deck);
    return '<div class="catalog">'+ids.filter(id=>ct[id]).map(id=>bookEntry(id,ct[id])).join('')+'</div>';
  }
  function piles(){
    const{study,s}=game;
    function status(k){
      const p=s[k];
      const text=study?'':('手牌 '+E.actualHandCount(p)+' · 牌库 '+p.deck.length+' · 回收 '+p.discard.length+' · 烧毁 '+p.burned.length);
      const disc=p.discard.slice().reverse().map(hName).join('、');
      return '<details '+(k==='you'?'open':'')+'><summary>'+(k==='you'?'我方':'对手')+'　'+trigger(p.core)+'　'+text+'</summary><p>'+cores[p.core].desc+'</p>'+
        (disc?'<p>回收区（最近在前）　'+disc+'</p>':'')+'<h3>'+(study?'残局初始手牌':'完整牌表')+'</h3>'+deckView(p.list)+'</details>';
    }
    modal('piles',study?'残局牌面':'双方牌组',status('you')+status('foe'),true);
  }
  function guide(){
    const stages=E.PHASES.map(p=>'<tr><td>'+p.range+'</td><td>'+p.capacity+'</td><td>'+p.energy+'</td><td>'+p.draw+'</td><td>'+(p.capacity+2)+'</td></tr>').join('');
    const intro='<div class="instructions"><section><b>01　排好主线</b><p>双方各 40 血。点手牌从左到右装填，点已装填的牌即可卸下。每张主线法术的生效时点等于前面累计刻数加上自身刻数。</p></section>'+
      '<section><b>02　对准钟点</b><p>每轮有一个金色钟点。在该刻满足杖芯条件即可领一次奖励。用等待推迟一刻，或用分裂让两条线同时生效。</p></section>'+
      '<section><b>03　同时施放</b><p>对手在你编排前就锁定了整轮。确认后逐刻同时结算，生命归零即结束。每轮另有 1 发基础弹，空手也能行动。</p></section></div>';
    const strategy='<h3>三种杖芯</h3>'+keys.map(k=>'<p>'+trigger(k)+'　'+cores[k].desc+' '+lists[k].tip+'</p>').join('')+
      '<p>例子　回声弹 → 合击弹。第 1 刻打 2，第 2 刻余响打 3、合击打 7。若该刻正是双星的钟点，还会再打 3 并获得 2 盾。</p>';
    const steps='<details><summary>分裂、等待与即时牌</summary><p>分裂消耗 1 能量，不占主槽。在当前主线时点开启两格支线，支线内也按顺序累加刻数。装一发后点「收束」，下一发就回到主线。两条线可同时发射，支线上的两张牌依次发射。</p>'+
      '<p>回合结束后点战报，展开任意一轮即可重排试算。对手出招和当时已释放的即时牌保持原样。可以自己尝试，也可以看一种参考排法。</p>'+
      '<p>等待占一个主槽、不耗能。基础弹也能装进支线。即时牌点击后立即生效，无法撤销。经文、记忆等不会进入时间轴。装填牌暂时不占手牌数，满手后无法直接卸下；超抽进入回收区，牌库用完时洗回。</p>'+
      '<p>点「换位」后选两条指令调换位置，也能先点一条普通主线再点手牌替换。桌面可拖动换位，或从手牌拖入特定格。数字 1–9、0 依次使用手牌，Z 撤销，空格使用基础弹，Enter 施放、跳过或进入下一轮。</p></details>';
    const dmg='<details><summary>伤害、护盾与半血保护</summary><p>每刻先治疗、获得护盾，再同时计算伤害。护盾可跨回合保留。每一张同刻生效的「护盾」还会令每段普通伤害减少 2。穿甲弹先于普通伤害扣盾，目标本刻结算前有盾时，每发打 9，每发溢出分别减半向上取整。没有盾则每发打 3。</p>'+
      '<p>镜盾需要对面在同刻有攻击法术才反击。余响能触发合击、引信及杖芯，分裂本身、等待、反击和额外奖励都不能再次触发。</p>'+
      '<p>双方各有 1 次半血保护（金色星标）。首次从 20 以上被打到 20 或更低时，本刻保留 20 生命，随后获得 '+B.values.aftershield+' 盾。下一刻仍可受伤。双方同时归零为平局。</p></details>';
    const phase='<details><summary>回合成长与死斗</summary><table><thead><tr><th>阶段</th><th>主槽</th><th>能量</th><th>抽牌</th><th>手牌上限</th></tr></thead><tbody>'+stages+'</tbody></table><p>开局双方各抽 4 张，以后每轮能量重置、手牌保留。第 11 回合起，回合末双方直接失去 1、2、3… 点生命，侵蚀无视护盾与半血保护。</p></details>';
    const book='<details><summary>完整图鉴 · 16 种法术与基础弹</summary><div class="catalog">'+ids.concat('spark').map(id=>bookEntry(id)).join('')+'</div></details>';
    const modes='<details><summary>训练方式与进阶对手</summary><p>新手可先选学徒查看完整预告，或在残局中按提示练习。三钟连战的三关分别为术士、宗师、强化陪练，胜利后可以交换一张牌。</p><p>想挑战更强的构筑，可在大厅的「随机预设」下拉框里选择日冕、静海或星落。它们使用合法的自组牌，不在随机预设中。点「查看牌组」也可以把它们复制到工坊。</p>'+
      '<p>在卡组工坊点「试打」可选常规或进阶对手。跑完后点「设为对照」，回工坊换牌再试打，可以看到同一组对手下的得分变化。</p>'+
      '<p>战报能生成文字记录。若在重排试算中找到了当轮的胜法，点「生成残局码」即可出题。朋友可从「残局研习」输入这串码，不会改动自己的战绩。</p></details>';
    modal('guide','回廊手册',intro+strategy+steps+dmg+phase+modes+book,true,false,(!game?button('puzzles','练习残局','secondary'):'')+button('close',game?'回到对决':'开始准备','gold'));
  }
  function craft(){
    const spec=load(selection);
    work={slot:customKeys.includes(selection)?selection:customKeys.find(k=>!decks[k])||'a',counts:B.count(spec.deck),core:spec.core};
    workshop();
  }
  function workshop(){
    const edit=w=>button('template',load(w).name,'subtle','data-key="'+w+'"');
    const text='<div class="workline"><b>套用牌表</b><div>'+options().map(edit).join('')+'</div></div>'+
      '<div class="workline"><b>选择杖芯</b><div>'+keys.map(k=>button('core',trigger(k),k===work.core?'picked':'','data-key="'+k+'"')).join('')+'</div></div>'+
      '<p class="workdesc">'+cores[work.core].desc+'</p><div id="advice"></div>'+
      '<div class="catalog edits">'+ids.map(id=>{
        return '<div class="edit" id="line-'+id+'">'+bookEntry(id)+'<div class="stepper">'+button('minus','−','','data-key="'+id+'" aria-label="减少'+cards[id].name+'"')+'<b></b>'+button('plus','＋','','data-key="'+id+'" aria-label="增加'+cards[id].name+'"')+'</div></div>';
      }).join('')+'</div>';
    const foot='<div id="counts"></div>'+button('bench','试打','secondary','id="benchDeck"')+'<select id="saveSlot" aria-label="保存位置">'+customKeys.map(k=>'<option value="'+k+'" '+(k===work.slot?'selected':'')+'>自组 '+k.toUpperCase()+(decks[k]?' · 已有':' · 空')+'</option>').join('')+'</select>'+button('save','保存并选用','gold','id="saveDeck"');
    modal('craft','卡组工坊',text,true,false,foot);
    $('saveSlot').onchange=()=>{work.slot=$('saveSlot').value;};
    refreshBuild();
  }
  function refreshBuild(){
    const counts=work.counts,deck=B.expand(counts),n=deck.length;
    const advice=window.Practice.overview(deck,work.core);
    const d=advice.cover,fastN=deck.filter(id=>cards[id].quick).length;
    const error=B.validate(deck);
    $('counts').innerHTML='<b>'+n+'/25 张　盾疗 '+d+'/8　即时 '+fastN+'/10</b><small>先减再加 · 同名最多 3 张，即时最多 2 张</small>';
    $('saveDeck').disabled=!!error;$('saveDeck').title=error;
    $('benchDeck').disabled=!!error;
    $('advice').innerHTML='<b>攻击 '+advice.blows+'　分裂与回声 '+advice.sync+(advice.chance?'　起手含攻击牌 '+advice.chance+'%':'')+'</b><span>'+advice.tip+'</span>';
    for(const id of ids){
      const v=counts[id]||0;
      const line=$('line-'+id);
      const ctrls=line.querySelector('.stepper');
      ctrls.querySelector('b').textContent=v;
      ctrls.firstElementChild.disabled=!v;
      ctrls.lastElementChild.disabled=n>=25||v>=(cards[id].quick?2:3)||(B.isGuard(id)&&d>=8)||(cards[id].quick&&fastN>=10);
      line.classList.toggle('owned',!!v);
    }
  }
  function bench(group=work.benchGroup||'starter'){
    const spec={deck:B.expand(work.counts),core:work.core};
    if(B.validate(spec.deck))return;
    const P=window.Practice,opponents=group==='elite'?C.elites:lists;
    work.benchGroup=group;
    work.targets??={};
    const test=P.trial(spec,20,354001,opponents);
    const selector=(key,name)=>button('benchGroup',name,group===key?'picked':'','data-key="'+key+'" aria-pressed="'+(group===key)+'"');
    const choices='<div class="workline"><b>对手牌组</b><div>'+selector('starter','常规预设')+selector('elite','进阶挑战')+'</div></div>';
    const note='<p class="lead">双方都由术士操控。与每个对手各打 40 局，使用固定的 20 个种子轮换位置。</p>';
    const footer='<p>每胜 1 分，平局半分。可设为对照，改牌后再试打同一组对手。对照只在本次工坊内保留。小样本不代表真人胜率，试打不计战绩。</p>';
    modal('bench','卡组试打',choices+note+'<div id="sim"></div><div id="benchDiff"></div>'+footer,false,false,
      button('markBench','设为对照','secondary','id="markBench" disabled')+button('craftBack','回到工坊','gold'));
    const wrap=$('sim');
    const mark=$('markBench');
    const signed=n=>(n>0?'+':'')+n.toFixed(1);
    const target=work.targets[group];
    mark.onclick=()=>{
      if(test.done!==test.total)return;
      work.targets[group]={spec,results:test.results};
      mark.disabled=true;mark.textContent='已设为对照';
      $('benchDiff').textContent='对照已更新。回到工坊换牌后，再试打这一组对手。';
      for(const d of wrap.querySelectorAll('.diff'))d.remove();
    };
    function paint(){
      if(!wrap.isConnected||dialogMode!=='bench')return;
      const begin=performance.now();
      while(performance.now()-begin<14&&test.next()){}
      const done=test.done===test.total;
      const table=test.results.map((r,i)=>{
        const {games:n,pct}=P.summary([r]);
        const changes=done&&target?'<small class="diff">'+signed(pct-P.summary([target.results[i]]).pct)+'</small>':'';
        return '<tr><td>'+opponents[r.key].name+'</td><td>'+r.wins+' / '+r.draws+' / '+r.losses+'</td><td>'+(n?pct.toFixed(1)+'%':'—')+changes+'</td><td>'+(n?(r.turns/n).toFixed(1):'—')+'</td></tr>';
      }).join('');
      const pct=P.summary(test.results).pct;
      wrap.innerHTML='<b>'+trigger(spec.core)+'　'+(done?'试打完成':'试打中')+'　'+test.done+' / '+test.total+'</b><progress value="'+test.done+'" max="'+test.total+'"></progress><table><tr><th>对手</th><th>我方胜 / 平 / 负</th><th>得分率</th><th>均回合</th></tr>'+table+'</table>'+(done?'<b>综合得分率　'+pct.toFixed(1)+'%</b>':'');
      if(!done){setTimeout(paint,8);return;}
      mark.disabled=false;
      if(target){
        const before=P.summary(target.results).pct;
        $('benchDiff').textContent='原得分率 '+before.toFixed(1)+'%，本次变化 '+signed(pct-before)+' 个百分点。表内金色数字为各组变化的百分点。改动　'+P.difference(target.spec,spec);
      }
    }
    paint();
  }
  function edit(key,delta){
    const v=(work.counts[key]||0)+delta;
    if(v>=0&&v<=3)work.counts[key]=v;
    refreshBuild();
  }
  function save(force=false){
    const deck=B.expand(work.counts),{slot,core}=work;
    const err=B.validate(deck);
    if(err)return notify(err);
    if(!force&&decks[slot]){
      modal('replace','覆盖自组 '+slot.toUpperCase()+'？','<p>该栏位已有一份牌组。可以回到工坊改选其他栏位。</p>',false,false,button('craftBack','回工坊','secondary')+button('overwrite','确认覆盖','gold'));return;
    }
    decks[slot]={name:'自组 '+slot.toUpperCase(),deck,core};
    selection=slot;persist();clearDialog();home();
    notify(noSave?'浏览器不允许持久保存，本次打开期间可用':'已保存并选用 '+decks[slot].name);
  }

  function leave(retry=false){
    if(game.mode==='playing')return;
    if(game.mode==='over')return returnFromGame(retry);
    if(game.route){
      modal('leave','暂离连战？','<p>本关内的对局不会保存，再次进入时从本关开局重来。'+(noSave?'浏览器无法保存进度，请保持页面打开。':'')+'</p>',false,false,button('close','继续','secondary')+button('lobby','返回大厅','gold'));return;
    }
    const label=retry?'重开本局':'返回大厅';
    modal('leave',label+'？','<p>'+(retry?'以相同起手重新挑战，当前进度会丢失。':'当前对局不会保留，也不计入战绩。')+'</p>',false,false,button('close','继续','secondary')+button(retry?'doRetry':'doExit',label,'gold'));
  }
  function returnFromGame(retry){
    const {study,index}=game||{};
    clearDialog();
    if(retry){start(index,true,null,study?.code??null);return;}
    home();window.scrollTo(0,0);
    if(study)studies();
  }
  function act(el){
    const {do:cmd,key,id,uid,i,j}=el.dataset;
    if(el.disabled||panel.open&&!panel.contains(el))return;
    if(game?.mode==='playing'&&!['speed','sound','skip'].includes(cmd))return;
    if(dialogMode==='pick'&&cmd!=='pick')return;
    if(dialogMode==='review'&&!['close','log'].includes(cmd))return experiment(cmd,uid,+i,j==null?null:+j);
    if(game?.swapping&&['remove','toggle'].includes(cmd))return selectSwap(+i);
    if(['remove','toggle','undo','clear','wait'].includes(cmd))return arrange(cmd,Number(i),j==null?null:Number(j));
    switch(cmd){
      case 'close':closeOverlay();break;
      case 'sound':audio=!audio;soundLabel();tone();persist();break;
      case 'choose':selection=key;home();tone();persist();break;
      case 'tier':tier=key;home();tone(440,.1);persist();break;
      case 'start':case 'rematch':start();break;
      case 'exit':leave();break;
      case 'retry':leave(true);break;
      case 'doRetry':returnFromGame(true);break;
      case 'doExit':returnFromGame(false);break;
      case 'puzzles':studies();break;
      case 'openCode':importStudy();break;
      case 'solve':start(null,false,null,$('questionCode').value);break;
      case 'backTrial':showTrial();break;
      case 'exchange':exchange();break;
      case 'borrow':challenger();break;
      case 'import':readDeck();break;
      case 'selectAll':$(key).select();break;
      case 'route':routeMenu();break;
      case 'fresh':case 'reroll':routeMenu(true);break;
      case 'backRoute':routeMenu(true,C.code(planned));break;
      case 'loadRoute':previewRoute();break;
      case 'beginRoute':journey=planned;persist();enterRoute();break;
      case 'enter':enterRoute();break;
      case 'trade':trade(key);break;
      case 'keep':trade(null);break;
      case 'lobby':returnFromGame(false);break;
      case 'againRoute':{
        const code=C.code(game.route);
        returnFromGame(false);routeMenu(true,code);break;
      }
      case 'study':start(+id);break;
      case 'clue':modal('clue',game.study.title,'<p>'+game.study.tip+'</p>'+
        (game.study.code?'<details><summary>查看出题人的排法</summary><p>'+game.study.lesson+'</p><p>分裂括号内的两项为支线。只有一张时，装填后点「收束」。</p></details>':''),false,false,button('close','继续尝试','gold'));break;
      case 'guide':guide();break;
      case 'craft':craft();break;
      case 'craftBack':workshop();break;
      case 'bench':bench();break;
      case 'benchGroup':if(key!==work.benchGroup)bench(key);break;
      case 'core':work.core=key;workshop();break;
      case 'template':work.core=load(key).core;work.counts=B.count(load(key).deck);workshop();break;
      case 'minus':edit(key,-1);break;
      case 'plus':edit(key,1);break;
      case 'save':save();break;
      case 'overwrite':save(true);break;
      case 'log':log();break;
      case 'report':report();break;
      case 'inspect':inspect(+id);break;
      case 'timings':timings();break;
      case 'piles':piles();break;
      case 'pick':pick(+id);break;
      case 'reorder':game.swapping=!game.swapping;game.selected=null;draw();break;
      case 'use':place(uid);break;
      case 'spark':place(game.s.you.spark.uid);break;
      case 'commit':commit();break;
      case 'pass':commit(true);break;
      case 'skip':finish();break;
      case 'speed':fast=!fast;persist();controls();break;
      case 'result':showResult();break;
      case 'next':if(game.mode==='review'){B.advance(game.s);ready();}break;
    }
  }
  document.addEventListener('click',ev=>{
    const el=ev.target.closest('button[data-do]');
    if(el){hideTip();act(el);}
  });
  function closeOverlay(){
    if(dialogMode==='pick')return;
    if(dialogMode==='replace'||dialogMode==='bench'){workshop();return;}
    clearDialog();
  }
  panel.addEventListener('cancel',ev=>{ev.preventDefault();closeOverlay();});
  panel.addEventListener('click',ev=>{
    if(ev.target!==panel)return;
    const b=panel.getBoundingClientRect();
    if(ev.clientX<b.left||ev.clientX>b.right||ev.clientY<b.top||ev.clientY>b.bottom)closeOverlay();
  });
  document.addEventListener('keydown',ev=>{
    if(!game||panel.open||ev.metaKey||ev.ctrlKey||ev.altKey||ev.target.matches('input,select,textarea'))return;
    const code=ev.key.toLowerCase();
    if(code==='escape'){
      if(game.swapping){game.swapping=false;game.selected=null;draw();return;}
      return leave();
    }
    if(ev.target.matches('button:focus-visible')&&['enter',' '].includes(code))return;
    if(!['enter',' ','z'].includes(code)&&!/^\d$/.test(code))return;
    ev.preventDefault();
    if(ev.repeat)return;
    if(code==='enter'){
      if(game.mode==='playing')finish();
      else if(game.mode==='over')showResult();
      else if(game.mode==='review'){B.advance(game.s);ready();}
      else commit();
    }else if(editable()){
      if(code==='z')arrange('undo');
      else if(code===' ')place(game.s.you.spark.uid);
      else place(pool()[(Number(code)+9)%10]?.uid);
    }
  });
  let drag=null;
  function stopDrag(){
    drag=null;
    document.querySelectorAll('.target').forEach(el=>el.classList.remove('target'));
  }
  document.addEventListener('dragstart',ev=>{
    const from=ev.target.closest('[draggable="true"]');
    if(!editable()||!from)return;
    drag=from.dataset.uid?{uid:from.dataset.uid}:{from:Number(from.dataset.i)};
    ev.dataTransfer.setData('text/plain','wand');
    ev.dataTransfer.effectAllowed='move';hideTip();
  });
  const dropPoint=ev=>ev.target.closest('#board [data-i],#board');
  $('board').addEventListener('dragover',ev=>{
    if(!drag)return;
    const to=dropPoint(ev);
    if(!to)return;
    ev.preventDefault();ev.dataTransfer.dropEffect='move';
    $('board').querySelectorAll('.target').forEach(el=>el.classList.remove('target'));
    if(to!==$('board'))to.classList.add('target');
  });
  $('board').addEventListener('drop',ev=>{
    const to=dropPoint(ev);
    if(!drag||!to||!editable())return;
    ev.preventDefault();
    const {uid,from}=drag,{i,j}=to.dataset;
    stopDrag();
    if(uid)place(uid,i==null?null:Number(i),j==null?null:Number(j));
    else arrange('swap',from,Number(i));
  });
  document.addEventListener('dragend',stopDrag);
  function hideTip(){$('hoverTip').hidden=true;}
  document.addEventListener('pointerover',ev=>{
    if(drag||panel.open||ev.pointerType==='touch')return;
    const el=ev.target.closest('[data-tip]');
    if(!el)return hideTip();
    const tip=$('hoverTip');
    tip.textContent=el.dataset.tip;tip.hidden=false;
    const b=el.getBoundingClientRect();
    tip.style.left=Math.max(8,Math.min(window.innerWidth-tip.offsetWidth-8,b.left+(b.width-tip.offsetWidth)/2))+'px';
    tip.style.top=(b.top<tip.offsetHeight+20?b.bottom+7:b.top-tip.offsetHeight-7)+'px';
  });
  document.addEventListener('pointerout',hideTip);
  document.addEventListener('scroll',hideTip,true);
  init();
})(window.Bell,window.Conductor,window.Studies);
