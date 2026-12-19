'use strict';
// 可选离线浏览器回归。需要 Playwright 与 Chromium，也可以通过 CHROME_PATH 指定 Chrome。
// 测试使用全新的临时上下文，不读取个人浏览器的记录或存档。
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {existsSync}=require('node:fs');
const {chromium}=require('playwright');
const B=require('./rules'),A=require('./bot'),C=require('./circuit'),P=require('./practice');
const E=B.E;
const main='指令魔杖·暮钟回廊.html',base='指令魔杖·起源（强化陪练）.html';
const action=k=>'[data-do="'+k+'"]';
const hand=k=>'#hand [data-card="'+k+'"]';
const url=name=>pathToFileURL(path.resolve(__dirname,'..',name)).href;
const code='632522/V1-E3323021210210320';
const errors=[];
let browser;
async function test(name,fn,{mobile=false,file=main}={}){
  const context=await browser.newContext({offline:true,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1366,height:768}});
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  const el=q=>page.locator(q).first();
  const click=async q=>mobile?el(q).tap():el(q).click();
  const doIt=k=>click(action(k)),modal=k=>click('#panel[open] '+action(k));
  const close=()=>page.keyboard.press('Escape');
  page.on('pageerror',e=>errors.push(name+' : '+e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(name+' external resource '+r.resourceType());});
  await page.goto(url(file));
  try{
    await fn({page,click,el,doIt,modal,close});
    assert.deepEqual(errors,[]);
    console.log('OK',name);
  }finally{await context.close();}
}

async function preview({page,doIt,click,modal,el,close}){
  // 让同一轮对手在第 1 刻打基础弹。非公开难度的预演必须忽略这发攻击。
  await page.evaluate(()=>{window.Conductor.choose=s=>[s.foe.spark];});
  for(const level of ['plus','normal','hard','easy']){
    await click('[data-do="tier"][data-key="'+level+'"]');
    await doIt('start');await doIt('spark');await doIt('timings');
    const str=await el('#panel').textContent();
    if(level==='easy'){
      assert.doesNotMatch(str,/假设空过/);
      assert.equal(await page.locator('.logrow:last-child span').filter({hasText:'38 血'}).count(),2);
    }else{
      assert.match(str,/假设空过/);
      assert.equal(await page.locator('.logrow:last-child span').filter({hasText:'40 血'}).count(),1);
    }
    await close();await doIt('commit');await doIt('skip');
    assert.equal(await el('#hudyou .lifeNum').textContent(),'38 / 40');
    await doIt('exit');await modal('doExit');
  }
}
async function studies({page,click,doIt,modal,close,el}){
  await doIt('puzzles');await modal('study');
  const answers=[['echo','chorus'],['wait','mirror'],['split','shot','toggle','shield'],['split','pierce','toggle','shot'],
    ['split','fuse','shield','echo','chorus'],['spark','split','pierce','shot','echo','chorus'],['shield','shield','heal','dawn'],
    ['wait','split','fuse','chorus','split','echo','spark','comet']];
  for(const [i,seq] of answers.entries()){
    if(i===0){
      await doIt('clue');await close();
      await click(hand('shot'));await doIt('reorder');await click('#board .spell');await click(hand('echo'));
      assert.match(await el('#board .spell').textContent(),/回声弹/);
      await doIt('undo');await doIt('undo');assert.equal(await page.locator('.lane .spell').count(),0);
    }
    for(const k of seq)if(['toggle','wait','spark'].includes(k))await doIt(k);else await click(hand(k));
    if(i===0){
      await doIt('reorder');await click('#board .socket[data-i="0"]');await click('#board .socket[data-i="1"]');
      assert.match(await el('#board .spell').textContent(),/合击/);
      await doIt('undo');assert.match(await el('#board .spell').textContent(),/回声弹/);
    }
    await doIt('timings');
    assert.match(await el('#panel').textContent(),/完整预告/);
    assert.match(await el('.logrow:last-child').textContent(),/1 血/);
    assert.match(await el('.logrow:last-child').textContent(),/0 血/);
    await close();await doIt('commit');await doIt('skip');
    assert.equal(await el('#heading').textContent(),'研习完成');
    if(i<answers.length-1)await modal('study');
  }
  await modal('log');await modal('report');
  assert.match(await el('#summaryText').inputValue(),/分裂〔引信、合击弹〕/);
  await modal('selectAll');
  assert(await el('#summaryText').evaluate(e=>e.selectionStart===0&&e.selectionEnd===e.value.length));
  await close();await click('#next');await modal('exit');
  assert.equal(await page.locator('.studies .done').count(),answers.length);
  await page.reload();await doIt('puzzles');assert.equal(await page.locator('.studies .done').count(),answers.length);
}
async function review({page,el,doIt,modal,close,click}){
  await doIt('puzzles');await click('[data-do=study][data-id="4"]');
  await click(hand('shield'));await doIt('commit');await doIt('skip');
  assert.equal(await el('#heading').textContent(),'未能破局');
  await modal('inspect');await modal('suggest');
  assert.match(await el('#compare').textContent(),/试算\s*胜/);
  await modal('clear');assert.equal(await page.locator('#tryHand button').count(),6);
  await modal('trialCard');await modal('restore');await modal('log');
  assert.equal(await page.locator('details').count(),1);
  await modal('report');
  const txt=await el('#summaryText').inputValue();
  assert.match(txt,/残局研习 · 引火/);assert.match(txt,/最后一轮逐刻结果/);
  assert.match(txt,/未通过/);assert.doesNotMatch(txt,/undefined|NaN|\[object/);
  await modal('log');
  await close();await click('#next');
  assert.equal(await el('#heading').textContent(),'未能破局');
  await modal('exit');assert.equal(await page.locator('.studies .done').count(),0);
}
async function share({page,el,doIt,modal,close,click}){
  await doIt('puzzles');await click('[data-do=study][data-id="4"]');
  await click(hand('shield'));await doIt('commit');await doIt('skip');
  await modal('inspect');assert.equal(await page.locator(action('shareStudy')).count(),0);
  await modal('suggest');await modal('shareStudy');
  const code=await el('#questionCode').inputValue();
  assert.match(code,/^Q1\//);
  await modal('backTrial');assert.match(await el('#compare').textContent(),/试算\s*胜/);
  await close();await click('#next');await modal('exit');
  await modal('openCode');await page.fill('#questionCode','Q1/invalid');await modal('solve');
  assert(await el('#questionCode').isVisible());
  await page.fill('#questionCode',code);await modal('solve');
  assert.match(await el('#round').textContent(),/好友/);
  await doIt('clue');assert.match(await el('#panel details').textContent(),/引信/);await close();
  for(const id of ['split','fuse','shield','echo','chorus'])await click(hand(id));
  await doIt('commit');await doIt('skip');
  assert.equal(await el('#heading').textContent(),'研习完成');
  await modal('retry');assert.match(await el('#round').textContent(),/好友/);
  assert.equal(await page.locator('#hand .card').count(),5);
  await doIt('exit');await modal('doExit');
  assert.equal(await page.locator('.studies .done').count(),0);
  await close();assert.equal(await el('#tally').textContent(),'');
}
async function builder({page,click,el,doIt,modal,close}){
  await doIt('exchange');await page.fill('#deckCode','bad-value');await modal('import');
  assert(await el('#deckCode').isVisible());
  await page.fill('#deckCode',code.split('/')[1]);await modal('import');
  await click('[data-do=core][data-key=binary]');
  await click('[data-do=minus][data-key=pierce]');assert(await el('#saveDeck').isDisabled());
  await click('[data-do=plus][data-key=echo]');assert(await el('#saveDeck').isEnabled());
  const tip=await el('#advice').textContent();
  await modal('bench');
  await page.waitForFunction(()=>document.getElementById('sim').textContent.includes('试打完成'),null,{timeout:30000});
  assert.match(await el('#sim').textContent(),/120 \/ 120/);
  await close();assert.equal(await el('#advice').textContent(),tip);
  await modal('save');await page.reload();
  assert.equal(await el('.choice.picked').getAttribute('data-key'),'a');
  await doIt('craft');await modal('save');assert.match(await el('#heading').textContent(),/覆盖/);
  await close();await modal('save');await modal('overwrite');
  await page.selectOption('#rival','a');
  await doIt('start');await doIt('piles');assert.equal(await page.locator('#panel details').count(),2);
  await close();
  const s1=await el('#hand').textContent();
  await doIt('retry');await modal('doRetry');assert.equal(await el('#hand').textContent(),s1);
  await doIt('commit');await modal('pass');await doIt('skip');await doIt('speed');await doIt('next');
  assert.match(await el('#round').textContent(),/第 2 回合/);
  await doIt('log');await modal('report');
  const txt=await el('#summaryText').inputValue();
  assert.match(txt,/普通对决/);assert.match(txt,/已结算 1 回合/);
  assert.match(txt,/对方牌组/);assert.doesNotMatch(txt,/undefined|NaN|\[object/);
}
async function challenger({page,el,doIt,modal,click,close}){
  await page.selectOption('#rival','sun');await doIt('borrow');
  assert.equal(await el('#deckCode').inputValue(),C.elites.sun.code);
  await modal('import');await modal('save');
  await click('[data-do=tier][data-key=plus]');
  await page.reload();assert.equal(await el('#rival').inputValue(),'sun');
  await doIt('start');assert.match(await el('#hudfoe').textContent(),/日冕/);
  await doIt('piles');
  const table=page.locator('#panel .catalog');
  assert.equal(await table.nth(0).textContent(),await table.nth(1).textContent());
  await close();
}
async function workshopTrials({page,el,doIt,modal,click}){
  const finish=()=>page.waitForFunction(()=>document.getElementById('sim').textContent.includes('试打完成'),null,{timeout:35000});
  await doIt('craft');await modal('bench');await finish();
  assert.match(await el('#sim').textContent(),/追日/);
  await modal('markBench');await modal('craftBack');
  await click('[data-do=minus][data-key=shot]');await click('[data-do=plus][data-key=dawn]');
  await modal('bench');await finish();
  assert.match(await el('#benchDiff').textContent(),/普通子弹 -1、晨曦 \+1/);
  assert.equal(await page.locator('#sim .diff').count(),3);
  await click('[data-do=benchGroup][data-key=elite]');await finish();
  assert.match(await el('#sim').textContent(),/日冕/);
  assert.equal(await page.locator('#sim .diff').count(),0);
  await modal('markBench');
  await click('[data-do=benchGroup][data-key=starter]');await modal('craftBack');
  await modal('bench');await finish();
  assert.match(await el('#benchDiff').textContent(),/普通子弹 -1、晨曦 \+1/);
}
function stage(v){
 const {deck,enemy,seed,tier}=C.next(v),s=B.create(seed,deck,enemy);
 const rounds=[];
 const cast=E.castInstant,choose=E.resolveInstantChoice;
 while(s.status!=='over'){
  const info=A.profile(s,'foe');
  const locked=A.choose(s,'foe',tier,P.randomFor(seed,s.turn,1),A.profile(s,'you'));
  const moves=[];
  E.castInstant=(s,k,uid)=>{moves.push('hand:'+uid);return cast(s,k,uid)};
  E.resolveInstantChoice=(s,k,i)=>{moves.push('pick:'+i);return choose(s,k,i)};
  const act=A.choose(s,'you','plus',P.randomFor(seed,s.turn,0),info);
  E.castInstant=cast;E.resolveInstantChoice=choose;
  const move=h=>moves.push(!h?'wait':h.card==='spark'?'spark':'hand:'+h.uid);
  for(let i=0;i<act.length;i++){
    const h=act[i];move(h);
    if(h&&h.card==='split'){move(act[++i]);const last=act[++i];if(last)move(last);else moves.push('toggle');}
  }
  rounds.push({moves,turn:s.turn});
  B.play(s,act,locked);
  if(s.status==='resolved')B.advance(s);
 }
 return {rounds,winner:s.winner};
}

async function routeTest({page,el,doIt,modal,close,click}){
  let v=C.initial(code);
  await doIt('route');await page.fill('#routeCode',code);
  await modal('loadRoute');await modal('beginRoute');
  await doIt('exit');await modal('lobby');await page.reload();
  await doIt('route');await modal('enter');
  for(let idx=0;idx<3;idx++){
    const {winner,rounds}=stage(v);
    assert.equal(winner,'you');
    for(const {moves,turn} of rounds){
      await page.evaluate(moves=>{
        const go=sel=>{const e=document.querySelector(sel);if(!e||e.disabled)throw Error('action failed '+sel);e.click();};
        for(const item of moves){
          const [act,id]=item.split(':');
          const sel=act==='hand'?'#hand [data-uid="'+id+'"]':
            act==='pick'?'#panel[open] [data-do=pick][data-id="'+id+'"]':
            act==='toggle'?'#board [data-do=toggle]:not(:disabled)':'[data-do="'+act+'"]';
          go(sel);
        }
        go('#fire');document.querySelector('#panel[open] [data-do=pass]')?.click();
        go('[data-do=skip]');
      },moves);
      if(turn<rounds.length)await page.evaluate(()=>document.querySelector('[data-do=next]').click());
    }
    v=C.after(v,winner);
    if(idx===0){
      await modal('enter');await modal('lobby');await page.reload();
      await doIt('route');await modal('enter');await modal('trade');
      const offer=C.offers(v)[0];v=C.change(v,offer.give[0],offer.take);
    }else if(idx===1){await modal('enter');await modal('keep');v=C.change(v);}
  }
  assert.match(await el('#heading').textContent(),/连战通关/);
  await modal('log');await modal('report');
  const txt=await el('#summaryText').inputValue();
  assert.match(txt,/三钟连战 · 第 3 关/);assert(txt.includes('初始挑战码　'+code));
  assert.doesNotMatch(txt,/undefined|NaN|\[object/);
  await close();await click('#next');
  await modal('lobby');await doIt('route');assert.match(await el('#heading').textContent(),/通关 1 次/);
}
async function dragAndKeys({page,doIt,el,click}){
  await doIt('puzzles');await click('[data-do=study][data-id="0"]');
  // 装填后剩余手牌重新编号，回声弹从 3 号移到 2 号。
  await page.keyboard.press('1');await page.keyboard.press('2');
  const spells=page.locator('#board .spell');
  await spells.first().dragTo(spells.nth(1));
  assert.match(await spells.first().textContent(),/回声/);
  await page.keyboard.press('z');assert.match(await spells.first().textContent(),/合击/);
  await doIt('clear');await doIt('wait');
  await el(hand('echo')).dragTo(el('.gap'));await click(hand('chorus'));
  await page.keyboard.press('Enter');await page.waitForSelector('#heading',{timeout:7000});
  assert.equal(await el('#heading').textContent(),'研习完成');
}
async function basic({page,el,click}){
  assert.equal(await page.locator('#difficultySeg button').count(),5);
  assert.equal(await page.evaluate(()=>Cardnoita.app.difficulty),'plus');
  assert.equal(await el('#openingSize').inputValue(),'3');
  await click('#copyDeck');await page.selectOption('#openingSize','4');await page.reload();
  assert(await el('#copyDeck').isChecked());assert.equal(await el('#openingSize').inputValue(),'4');
  await click('#startBtn');await page.waitForSelector('#hand .card');
  assert.equal(await el('#foeDiffTag').innerText(),'强化陪练');
  assert(await page.evaluate(()=>{
    const s=Cardnoita.app.state,all=p=>p.deck.concat(p.hand.map(h=>h.card)).sort().join('/');
    return s.foe.hand.length===4&&s.you.hand.length===4&&all(s.you)===all(s.foe);
  }));
  for(let i=1;i<40;i++){
    if(await page.evaluate(()=>Cardnoita.app.state.status==='over'))break;
    await page.evaluate(()=>{
      for(let j=0;j<15;j++){
        const e=document.querySelector('#hand .card:not(.is-disabled):not(.quick-card)')||document.querySelector('#hand .card:not(.is-disabled)');
        if(!e)break;
        e.click();
        if(!document.querySelector('#instantChoiceModal').classList.contains('hidden'))document.querySelector('.instant-option').click();
      }
      document.getElementById('confirmBtn').click();
    });
    await page.waitForFunction(()=>!!Cardnoita.app.exec);
    await page.evaluate(()=>document.getElementById('execSkipBtn').click());
    await page.waitForFunction(()=>Cardnoita.app.exec.done);
    if(await page.evaluate(()=>Cardnoita.app.state.status==='over'))break;
    await page.evaluate(()=>document.getElementById('continueBtn').click());
  }
  await page.waitForSelector('#resultModal');await click('#resultBackBtn');
  await click('#copyDeck');await page.selectOption('#openingSize','2');await click('[data-diff=champion]');await click('#startBtn');
  assert.equal(await el('#foeDiffTag').innerText(),'最强陪练');
  assert.equal(await page.evaluate(()=>Cardnoita.app.state.you.hand.length),2);
  await page.reload();await page.selectOption('#openingSize','3');await click('#startBtn');
  assert(await page.evaluate(()=>['you','foe'].every(k=>Cardnoita.app.state[k].hand.length===3)));
}
(async()=>{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,
    args:['--disable-extensions','--disable-background-networking','--no-first-run']});
  try{
    // 独立的起源强化版是可选的对照，单独下载拓展包时也能跑完全部回廊测试。
    if(existsSync(new URL(url(base))))await test('base',basic,{file:base});
    await test('public and private forecasts',preview);
    await test('mobile puzzles',studies,{mobile:true});
    await test('review',review);
    await test('shared position',share,{mobile:true});
    await test('builder',builder,{mobile:true});
    await test('starter and challenge benchmarks',workshopTrials,{mobile:true});
    await test('challenge deck',challenger);
    await test('three rounds',routeTest);
    await test('drag, undo, keyboard and animation',dragAndKeys);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
