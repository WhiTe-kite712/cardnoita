'use strict';
/* v1.1.1：旧空指令改为等待（占槽、主时间+1、本时点不结算）；点击未编程槽填入等待。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

const getBoard = b => b.evaluate(`(function(){
  return Cardnoita.app.board.cells.map(function(c){
    if(c.type==='gap') return 'gap';
    if(c.type==='card') return c.uid+':'+c.card;
    if(c.type==='split') return 'split['+c.branch.map(function(x){return x?x.uid+':'+x.card:'_';}).join(',')+']';
  });
})()`);
const slotInfo = b => b.evaluate(`(function(){
  var a=Cardnoita.app, E=Cardnoita.engine, cells=a.board.cells;
  var an=E.analyzeProgram(E.flattenBoard(a.board),{capacity:6,energy:a.state.you.energy,allowPartialBranch:true});
  return {slot:E.boardSlotCount(a.board), main:E.boardMainCount(a.board), gaps:cells.filter(c=>c.type==='gap').length,
    ghosts:document.querySelectorAll('#mainSlots .slot.ghost').length, capMeter:document.getElementById('capMeter').textContent,
    capacityUsed:an.capacityUsed, ok:an.ok, confirmDisabled:document.getElementById('confirmBtn').disabled,
    energy:E.boardEnergyUsed(a.board), energyText:document.getElementById('youEnergy').textContent,
    toast:document.getElementById('toast').textContent};
})()`);
async function fireDrag(b, sourceSel, targetSel) {
  return b.evaluate(`(function(){
    var src=document.querySelector(${JSON.stringify(sourceSel)});
    var tgt=document.querySelector(${JSON.stringify(targetSel)});
    if(!src) return 'NO_SRC'; if(!tgt) return 'NO_TGT';
    var dt=new DataTransfer();
    function fire(el,type){ el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt})); }
    fire(src,'dragstart'); fire(tgt,'dragenter'); fire(tgt,'dragover'); fire(tgt,'drop'); fire(src,'dragend');
    return 'OK';
  })()`);
}

(async () => {
  const b = await launch({ port: 9348, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=11; s.phase='deathmatch'; s.you.energy=40; s.you.energyCap=40; // 死斗期 6 槽，沿用本脚本的 6 槽流程
      s.you.hand=[{uid:'h1',card:'shot'},{uid:'h2',card:'pierce'},{uid:'h3',card:'shield'},{uid:'h4',card:'heal'},{uid:'h5',card:'shot'},{uid:'h6',card:'shot'}];
      app._debug.renderAll();
    })()`);
    await b.sleep(200);

    // 初始：6 个未编程槽
    let s = await slotInfo(b);
    assert.strictEqual(s.ghosts, 6);
    assert.strictEqual(s.slot, 0);
    assert.match(s.capMeter, /^占槽 0\/6/);

    // 点击未编程处 → 填入等待（占槽、消耗 1 个时点、不结算）
    await b.evaluate(`document.querySelector('#mainSlots .slot.ghost').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['gap']);
    s = await slotInfo(b);
    console.log('after 1 empty instruction', JSON.stringify(s));
    assert.strictEqual(s.gaps, 1);
    assert.strictEqual(s.slot, 1);
    assert.strictEqual(s.ghosts, 5);
    assert.strictEqual(s.energy, 0);
    assert.strictEqual(s.confirmDisabled, false); // 允许空过：没有可结算的牌也可以确认
    assert.strictEqual(s.capacityUsed, 1);
    await b.screenshot(path.join(OUT, 'v101-empty-instruction-1440.png'));

    // 再点 4 次未编程槽 → 共 5 条等待
    for (let i = 0; i < 4; i++) { await b.evaluate(`document.querySelector('#mainSlots .slot.ghost').click()`); await b.sleep(80); }
    assert.deepStrictEqual(await getBoard(b), ['gap', 'gap', 'gap', 'gap', 'gap']);
    s = await slotInfo(b);
    assert.strictEqual(s.ghost, undefined);
    assert.strictEqual(s.ghosts, 1);
    assert.strictEqual(s.slot, 5);
    assert.strictEqual(s.capacityUsed, 5);

    // 点击手牌 shot → 占最后一个槽位，追加在末尾；这是快速装填可用的最后一个槽
    await b.evaluate(`document.querySelector('#hand .card[data-uid="h1"]').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['gap', 'gap', 'gap', 'gap', 'gap', 'h1:shot']);
    s = await slotInfo(b);
    console.log('after fill last slot', JSON.stringify(s));
    assert.strictEqual(s.slot, 6);
    assert.strictEqual(s.ghosts, 0);
    assert.strictEqual(s.energy, 1); // v1.1.3：普通子弹 1 费
    assert.strictEqual(s.ok, true);
    assert.strictEqual(s.confirmDisabled, false);
    assert.match(s.capMeter, /占槽 6\/6/);
    assert.match(s.capMeter, /等待 5/);
    await b.screenshot(path.join(OUT, 'v101-empty-slot-full-1440.png'));

    // 槽位已满（等待也占槽）：再点击手牌不能追加 → 提示包含「等待」，棋盘不变
    await b.evaluate(`document.querySelector('#hand .card[data-uid="h2"]').click()`);
    await b.sleep(180);
    const afterClick = await slotInfo(b);
    console.log('after blocked click', JSON.stringify(afterClick));
    assert.deepStrictEqual(await getBoard(b), ['gap', 'gap', 'gap', 'gap', 'gap', 'h1:shot']);
    assert.ok(afterClick.toast.indexOf('等待') >= 0);

    // 把 h2 拖到第 1 条等待上 → 替换等待（不增加占槽数）
    let r = await fireDrag(b, '#hand .card[data-uid="h2"]', '#mainSlots .slot.gap');
    await b.sleep(150);
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['h2:pierce', 'gap', 'gap', 'gap', 'gap', 'h1:shot']);
    s = await slotInfo(b);
    assert.strictEqual(s.slot, 6);
    assert.strictEqual(s.gaps, 4);
    assert.strictEqual(s.energy, 2); // 穿甲弹 1 + 普通子弹 1（均根源卡）

    // 点击最后一条等待 → 移除并释放 1 个槽位；未编程槽重新出现
    await b.evaluate(`document.querySelectorAll('#mainSlots .slot.gap')[3].click()`);
    await b.sleep(140);
    s = await slotInfo(b);
    assert.strictEqual(s.slot, 5);
    assert.strictEqual(s.ghosts, 1);
    assert.strictEqual(s.gaps, 3);

    // 再点击手牌 shield → 可追加到末尾（占用最后一个槽位）
    await b.evaluate(`document.querySelector('#hand .card[data-uid="h3"]').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['h2:pierce', 'gap', 'gap', 'gap', 'h1:shot', 'h3:shield']);
    s = await slotInfo(b);
    assert.strictEqual(s.slot, 6);
    assert.strictEqual(s.ghosts, 0);
    assert.strictEqual(s.energy, 3); // 穿甲弹 + 普通子弹 + 护盾 各 1

    // 未编程槽点击填入等待后，再移除等待：总显示长度始终 = 容量（6）
    const shown = await b.evaluate(`document.querySelectorAll('#mainSlots > .slot').length`);
    assert.strictEqual(shown, 6);

    console.log('ERRORS', JSON.stringify(b.errors));
    console.log('EMPTY-INSTRUCTION OK');
  } finally { await b.close(); }
})().catch(err => { console.error('EMPTY-INSTRUCTION FAIL', err); process.exit(1); });
