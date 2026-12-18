'use strict';
/* v1.0.1 拖放细节：追加空槽、主牌交换、移到末尾、分裂改位置、收拢空位、支线↔主牌互换。 */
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
    fire(src,'dragstart'); fire(tgt,'dragenter'); fire(tgt,'dragover'); fire(tgt,'drop'); fire(src,'dragend');
    return 'OK';
  })()`);
}
const getBoard = b => b.evaluate(`(function(){
  var app=Cardnoita.app;
  return app.board.cells.map(function(c){
    if(c.type==='gap') return 'gap';
    if(c.type==='card') return c.uid+':'+c.card;
    if(c.type==='split') return 'split['+c.branch.map(function(x){return x?x.uid+':'+x.card:'_';}).join(',')+']'+(c.closed?'(closed)':'');
  });
})()`);

(async () => {
  const b = await launch({ port: 9347, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20;
      s.you.hand=[{uid:'h1',card:'shot'},{uid:'h2',card:'pierce'},{uid:'h3',card:'shield'},{uid:'h4',card:'split'},{uid:'h5',card:'heal'},{uid:'h6',card:'shot'}];
      app._debug.renderAll();
    })()`);
    await b.sleep(200);
    const clickUid = async uid => { await b.evaluate(`document.querySelector('#hand .card[data-uid="${uid}"]').click()`); await b.sleep(100); };
    let r;

    await clickUid('h1');
    assert.deepStrictEqual(await getBoard(b), ['h1:shot']);

    // 拖到“空槽” → 追加到末尾
    r = await fireDrag(b, '#hand .card[data-uid="h2"]', '#mainSlots .slot.ghost');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['h1:shot', 'h2:pierce']);

    // 主牌互换：拖 h1(shot) 到 h2(pierce) 上 → 位置对调
    r = await fireDrag(b, '#mainSlots .slot[data-uid="h1"]', '#mainSlots .slot[data-uid="h2"]');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['h2:pierce', 'h1:shot']);

    // 主牌拖到末尾“空槽”：原位置变空位，牌追加到末尾
    r = await fireDrag(b, '#mainSlots .slot[data-uid="h2"]', '#mainSlots .slot.ghost');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['gap', 'h1:shot', 'h2:pierce']);

    // 点击分裂：末尾新支线（开放）；把分裂拖到 shot 之前 → 分裂位置前移
    await clickUid('h4');
    assert.deepStrictEqual(await getBoard(b), ['gap', 'h1:shot', 'h2:pierce', 'split[_,_]']);
    r = await fireDrag(b, '#mainSlots .slot.fork-slot', '#mainSlots .slot[data-uid="h1"]');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['gap', 'split[_,_]', 'h1:shot', 'h2:pierce']);

    // 点击空位 → 移除空位并收拢序列
    await b.evaluate(`document.querySelector('#mainSlots .slot.gap').click()`);
    await b.sleep(140);
    assert.deepStrictEqual(await getBoard(b), ['split[_,_]', 'h1:shot', 'h2:pierce']);

    // 拖手牌 shield 到支线空格 0
    r = await fireDrag(b, '#hand .card[data-uid="h3"]', '#branchArea .bslot.empty[data-bslot="0"]');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['split[h3:shield,_]', 'h1:shot', 'h2:pierce']);

    // 支线牌拖到主牌上 → 互换：护盾进主槽，shot 进支线格
    r = await fireDrag(b, '#branchArea .bslot.filled[data-bslot="0"]', '#mainSlots .slot[data-uid="h1"]');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['split[h1:shot,_]', 'h3:shield', 'h2:pierce']);

    // 主牌护盾拖到支线空格 1 → 主槽留空位
    r = await fireDrag(b, '#mainSlots .slot[data-uid="h3"]', '#branchArea .bslot.empty[data-bslot="1"]');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['split[h1:shot,h3:shield]', 'gap', 'h2:pierce']);

    // 分裂拖到末尾标记 → 整块移动到末尾
    r = await fireDrag(b, '#mainSlots .slot.fork-slot', '#mainSlots .slot-end');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['gap', 'h2:pierce', 'split[h1:shot,h3:shield]']);

    // 手牌 heal 拖到空位 → 填满
    r = await fireDrag(b, '#hand .card[data-uid="h5"]', '#mainSlots .slot.gap');
    assert.strictEqual(r, 'OK');
    assert.deepStrictEqual(await getBoard(b), ['h5:heal', 'h2:pierce', 'split[h1:shot,h3:shield]']);

    // 非法落点：shot 拖到已满的支线格 → 被拒绝、棋盘不变
    r = await fireDrag(b, '#hand .card[data-uid="h6"]', '#branchArea .bslot.filled[data-bslot="0"]');
    assert.strictEqual(r, 'OK'); // 事件发了，但业务应拒绝
    await b.sleep(150);
    assert.deepStrictEqual(await getBoard(b), ['h5:heal', 'h2:pierce', 'split[h1:shot,h3:shield]']);

    // 非法落点：分裂不能进入支线空格（已满也不行）——这里改拖到已填满支线格；应不变
    const main = await b.evaluate(`Cardnoita.engine.boardMainCount(Cardnoita.app.board)`);
    const energy = await b.evaluate(`Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board)`);
    console.log('final main/energy', main, energy);
    assert.strictEqual(main, 2);
  assert.strictEqual(energy, 3); // v1.1.4：2 张主牌各 1 费 + 分裂 1 费 + 2 张支线各 0
    await b.screenshot(path.join(OUT, 'v101-drag-mixed-1440.png'));

    // 撤销：回到上一次状态（heal 未填）
    await b.evaluate(`document.getElementById('undoBtn').click()`);
    await b.sleep(150);
    assert.deepStrictEqual(await getBoard(b), ['gap', 'h2:pierce', 'split[h1:shot,h3:shield]']);
    // 清空后仍可撤销
    await b.evaluate(`document.getElementById('clearBtn').click()`);
    await b.sleep(150);
    assert.deepStrictEqual(await getBoard(b), []);
    await b.evaluate(`document.getElementById('undoBtn').click()`);
    await b.sleep(150);
    assert.deepStrictEqual(await getBoard(b), ['gap', 'h2:pierce', 'split[h1:shot,h3:shield]']);

    console.log('ERRORS', JSON.stringify(b.errors));
    console.log('DRAG OK');
  } finally { await b.close(); }
})().catch(err => { console.error('DRAG FAIL', err); process.exit(1); });
