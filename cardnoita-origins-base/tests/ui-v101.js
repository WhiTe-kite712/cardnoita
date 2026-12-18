'use strict';
/* v1.0.1 新交互验收：点击卸下、任意位置拖放、空位跳过、提前结算支线、方框结算。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

async function fireDrag(b, sourceSel, targetSel) {
  return b.evaluate(`(function(){
    var src=document.querySelector(${JSON.stringify(sourceSel)});
    var tgt=document.querySelector(${JSON.stringify(targetSel)});
    if(!src) return 'NO_SRC';
    if(!tgt) return 'NO_TGT';
    var dt=new DataTransfer();
    function fire(el,type){ el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt})); }
    fire(src,'dragstart');
    fire(tgt,'dragenter');
    fire(tgt,'dragover');
    fire(tgt,'drop');
    fire(src,'dragend');
    return 'OK';
  })()`);
}

const getBoard = b => b.evaluate(`(function(){
  var app=Cardnoita.app;
  return app.board.cells.map(function(c){
    if(c.type==='gap') return 'gap';
    if(c.type==='card') return c.card;
    if(c.type==='split') return 'split['+c.branch.map(function(x){return x?x.card:'_';}).join(',')+']'+(c.closed?'(closed)':'');
  });
})()`);

(async () => {
  const b = await launch({ port: 9346, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(400);
    await b.screenshot(path.join(OUT, 'v101-title-1440.png'));

    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(400);
    // 注入确定性手牌与状态（只用于 UI 验收）
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=31; s.foe.hp=27; s.you.shield=6; s.foe.shield=6;
      s.you.hand=[
        {uid:'h1',card:'shot'},{uid:'h2',card:'split'},{uid:'h3',card:'pierce'},{uid:'h4',card:'shield'},
        {uid:'h5',card:'heal'},{uid:'h6',card:'shot'},{uid:'h7',card:'shot'},{uid:'h8',card:'split'}
      ];
      s.you.deck=[];
      s.foe.hand=s.foe.hand.slice(0,3);
      app.vitals={you:{hp:31,shield:6},foe:{hp:27,shield:6}};
      app._debug.renderAll();
    })()`);
    await b.sleep(300);
    assert.strictEqual(await b.evaluate(`document.querySelectorAll('#mainSlots .slot.ghost').length`), 4); // v1.1.1 成熟期 4 槽
    await b.screenshot(path.join(OUT, 'v101-program-empty-1440.png'));

    // 点击 → 撤销 → 再点击
    const clickUid = async uid => { await b.evaluate(`document.querySelector('#hand .card[data-uid="${uid}"]').click()`); await b.sleep(90); };
    await clickUid('h1');
    assert.deepStrictEqual(await getBoard(b), ['shot']);
    await b.evaluate(`document.getElementById('undoBtn').click()`);
    await b.sleep(120);
    assert.deepStrictEqual(await getBoard(b), []);
    await clickUid('h1');

    // 点击快速装填：split → pierce/shield 进支线 → heal 回主序列末尾
    for (const uid of ['h2', 'h3', 'h4', 'h5']) await clickUid(uid);
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shield]', 'heal']);
    await b.screenshot(path.join(OUT, 'v101-program-full-1440.png'));

    // 点击已装填主牌 → 留下空位
    await b.evaluate(`document.querySelector('#mainSlots .slot.filled[data-drag-source="main"]').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['gap', 'split[pierce,shield]', 'heal']);
    await b.screenshot(path.join(OUT, 'v101-gap-1440.png'));

    // 拖手牌 shot(h6) 到空位 → 填满空位；解析时不再有 gap
    let r = await fireDrag(b, '#hand .card[data-uid="h6"]', '#mainSlots .slot.gap');
    await b.sleep(140);
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shield]', 'heal']);

    // 拖手牌 shot(h7) 到已装填的「治疗」上 → 插在它前面
    r = await fireDrag(b, '#hand .card[data-uid="h7"]', '#mainSlots .slot[data-uid="h5"]');
    await b.sleep(140);
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shield]', 'shot', 'heal']);
    await b.screenshot(path.join(OUT, 'v101-drag-insert-1440.png'));

    // 点击支线里的护盾卸下 → 支线留下空格
    await b.evaluate(`document.querySelector('#branchArea .bslot.filled[data-bslot="1"]').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,_]', 'shot', 'heal']);

    // 拖手牌 shot(h1) 到支线空格 → 填入支线第二格
    r = await fireDrag(b, '#hand .card[data-uid="h1"]', '#branchArea .bslot.empty[data-bslot="1"]');
    await b.sleep(140);
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal']);

    // 点击 split(h8) → 末尾开启新支线；「提前结算」→ 再点击手牌会回到主序列末尾；可恢复
    await clickUid('h8');
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal', 'split[_,_]']);
    await b.evaluate(`document.getElementById('branchArea').querySelector('button[data-action="toggle-branch"]').click()`);
    await b.sleep(150);
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal', 'split[_,_](closed)']);
    const stateText = await b.evaluate(`[...document.querySelectorAll('#branchArea .branch-row')].map(e=>e.querySelector('.branch-state').textContent)`);
    console.log('branch states after early close:', JSON.stringify(stateText));
    await b.screenshot(path.join(OUT, 'v101-branch-closed-1440.png'));
    // 恢复后又提前结算一次
    await b.evaluate(`document.getElementById('branchArea').querySelector('button[data-action="toggle-branch"]').click()`);
    await b.sleep(100);
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal', 'split[_,_]']);
    await b.evaluate(`document.getElementById('branchArea').querySelector('button[data-action="toggle-branch"]').click()`);
    await b.sleep(100);
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal', 'split[_,_](closed)']);
    // 此时点击剩余的 shield(h4)：没有开放支线，追加到主序列末尾
    await clickUid('h4');
    assert.deepStrictEqual(await getBoard(b), ['shot', 'split[pierce,shot]', 'shot', 'heal', 'split[_,_](closed)', 'shield']);
    const info = await b.evaluate(`(function(){
      var app=Cardnoita.app,E=Cardnoita.engine;
      var a=E.analyzeProgram(E.flattenBoard(app.board),{capacity:E.turnCapacity(app.state,'you'),energy:app.state.you.energy,allowPartialBranch:true});
      return {main:E.boardMainCount(app.board), energy:E.boardEnergyUsed(app.board), ok:a.ok, events:a.events.map(e=>[e.card,e.tick,e.line])};
    })()`);
    console.log('before confirm', JSON.stringify(info));
    assert.strictEqual(info.main, 4);
  assert.strictEqual(info.energy, 6); // v1.1.4：按含支线能耗 −1 的实际能耗
    assert.strictEqual(info.ok, true);
    await b.screenshot(path.join(OUT, 'v101-program-final-1440.png'));

    // 确认 → 新结算视图（方框按时刻分组）
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(250);
    const ex = await b.evaluate(`(function(){
      var boxes=[...document.querySelectorAll('#execGroups .tick-group')];
      return {count:boxes.length, hasTickStrip:!!document.getElementById('execTickStrip'), texts:boxes.map(b=>b.querySelector('.tick-group-head').innerText.replace(/\\s+/g,' ')), firstSides:[...boxes[0].querySelectorAll('.tick-side')].map(e=>e.querySelector('.tick-side-label').textContent+':'+e.querySelector('.tick-instructions').innerText.replace(/\\s+/g,' ')), active:boxes.filter(b=>b.classList.contains('active')).length};
    })()`);
    console.log('exec boxes', JSON.stringify(ex));
    assert.ok(ex.count >= 3);
    assert.strictEqual(ex.hasTickStrip, false);
    await b.sleep(950);
    await b.screenshot(path.join(OUT, 'v101-exec-active-1440.png'));

    // 2× → 跳过 → 查看所有方框结果
    await b.evaluate(`document.getElementById('execSpeedBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled) x.click();})()`);
    await b.sleep(320);
    const done = await b.evaluate(`(function(){
      var a=Cardnoita.app;
      var boxes=[...document.querySelectorAll('#execGroups .tick-group')];
      return {done:a.exec.done, filled:boxes.map(b=>b.querySelector('.tick-result').getAttribute('data-filled')), results:boxes.map(b=>b.querySelector('.tick-result').innerText.replace(/\\s+/g,' ')), active:boxes.filter(b=>b.classList.contains('active')).length, doneCount:boxes.filter(b=>b.classList.contains('done')).length, status:a.state.status, modal:!document.getElementById('resultModal').classList.contains('hidden')};
    })()`);
    console.log('exec done', JSON.stringify(done));
    assert.strictEqual(done.done, true);
    assert.ok(done.filled.every(x => x === '1'));
    assert.ok(done.results.every(x => x.length > 0));
    assert.strictEqual(done.active, 0);
    assert.strictEqual(done.doneCount, ex.count);
    await b.screenshot(path.join(OUT, 'v101-exec-done-1440.png'));
    console.log('ERRORS', JSON.stringify(b.errors));
  } finally { await b.close(); }
})().catch(err => { console.error('V101 FAIL', err); process.exit(1); });
