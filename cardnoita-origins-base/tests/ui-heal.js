'use strict';
/* v1.0.2：护盾 7；治疗成长（抽到4/持有0；新回合开始+1）与连续3回合未打出烧毁；动态治疗量参与结算与 UI。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

const handInfo = b => b.evaluate(`(function(){
  return [...document.querySelectorAll('#hand .card')].map(function(el){
    return {uid:el.dataset.uid, card:(el.className.match(/t-([a-z]+)/)||[])[1], title:el.querySelector('.card-title').textContent, kind:el.querySelector('.card-kind').textContent, healAmount:el.dataset.healAmount||null, held:el.dataset.healHeld||null, desc:el.querySelector('.card-desc').textContent};
  });
})()`);
async function skipExec(b) {
  await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled) x.click();})()`);
  await b.sleep(350);
}

(async () => {
  const b = await launch({ port: 9350, width: 1440, height: 900 });
  const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
  try {
    await b.goto(url);
    await b.sleep(300);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=20; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[
        {uid:'hA',card:'heal',healAmount:4,heldTurns:0},
        {uid:'hB',card:'heal',healAmount:5,heldTurns:1},
        {uid:'hC',card:'heal',healAmount:6,heldTurns:2},
        {uid:'hS',card:'shield'}
      ];
      s.you.deck=['shot','shot','heal'];
      s.you.discard=[];
      s.foe.hand=[{uid:'fS',card:'shield'}];
      app.vitals={you:{hp:20,shield:0},foe:{hp:30,shield:0}};
      app._debug.renderAll();
    })()`);
    await b.sleep(250);

    // 手牌正确显示成长值与持有回合
    let hand = await handInfo(b);
    const byUid = Object.fromEntries(hand.map(h => [h.uid, h]));
    console.log('hand', JSON.stringify(hand));
    assert.strictEqual(byUid.hA.title, '治疗 +4'); assert.strictEqual(byUid.hA.kind, '恢复 · 0/3');
    assert.strictEqual(byUid.hA.healAmount, '4'); assert.strictEqual(byUid.hA.held, '0');
    assert.strictEqual(byUid.hB.title, '治疗 +5'); assert.strictEqual(byUid.hB.kind, '恢复 · 1/3');
    assert.strictEqual(byUid.hC.title, '治疗 +6'); assert.strictEqual(byUid.hC.kind, '恢复 · 2/3');
    assert.strictEqual(byUid.hS.title, '护盾');
    assert.ok(byUid.hC.desc.indexOf('恢复 6 点生命') >= 0);
    assert.strictEqual(await b.evaluate(`document.getElementById('youBurnedCount').textContent`), '0');
    await b.screenshot(path.join(OUT, 'v102-heal-hand-1440.png'));

    // 点击 heal6：装填与预演使用 6 点（不是基础 4 点）；护盾在卡面/资料中已为 7
    await b.evaluate(`document.querySelector('#hand .card[data-uid="hC"]').click()`);
    await b.sleep(150);
    let mid = await b.evaluate(`(function(){var a=Cardnoita.app;return {cell:a.board.cells[0], preview:document.getElementById('previewSummary').textContent, slot:document.querySelector('#mainSlots .slot[data-uid="hC"] .slot-name').textContent, shieldGain:Cardnoita.engine.CARDS.shield.shieldGain, shieldDesc:Cardnoita.engine.CARDS.shield.desc};})()`);
    console.log('after click heal6', JSON.stringify(mid));
    assert.strictEqual(mid.cell.healAmount, 6);
    assert.strictEqual(mid.slot, '治疗 +6');
    assert.ok(mid.preview.indexOf('治疗 +6') >= 0);
    assert.strictEqual(mid.shieldGain, 7);
    assert.ok(mid.shieldDesc.indexOf('7') >= 0);
    await b.screenshot(path.join(OUT, 'v102-heal-loaded-1440.png'));

    // 清空、空过；对手也出牌，然后进入下一回合
    await b.evaluate(`document.getElementById('clearBtn').click()`);
    await b.sleep(120);
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(300);
    await skipExec(b);
    await b.evaluate(`document.getElementById('continueBtn').click()`);
    await b.sleep(300);

    const after = await b.evaluate(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,hand:s.you.hand.map(h=>({uid:h.uid,card:h.card,healAmount:h.healAmount,heldTurns:h.heldTurns})),burned:s.you.burned.map(h=>h.uid),burnInfo:s.turnInfo.healBurned.you.map(h=>h.uid),youBurned:document.getElementById('youBurnedCount').textContent,toast:document.getElementById('toast').textContent,burnedStat:document.querySelector('#youZone .pile-chip:nth-last-child(2)').textContent};})()`);
    console.log('after next turn', JSON.stringify(after));
    assert.strictEqual(after.turn, 5);
    const ah = Object.fromEntries(after.hand.map(h => [h.uid, h]));
    assert.strictEqual(ah.hA.healAmount, 5); assert.strictEqual(ah.hA.heldTurns, 1); // 抽到后的第 1 次新回合
    assert.strictEqual(ah.hB.healAmount, 6); assert.strictEqual(ah.hB.heldTurns, 2);
    assert.strictEqual(ah.hC, undefined); // 连续 3 回合未打出 → 烧毁
    assert.strictEqual(ah.hS.card, 'shield');
    const newHeal = after.hand.find(h => h.card === 'heal' && h.uid !== 'hA' && h.uid !== 'hB');
    assert.ok(newHeal, 'deck 顶的治疗应该被抽到');
    assert.strictEqual(newHeal.healAmount, 4); // 抽到回合不变
    assert.strictEqual(newHeal.heldTurns, 0);
    assert.deepStrictEqual(after.burned, ['hC']);
    assert.deepStrictEqual(after.burnInfo, ['hC']);
    assert.strictEqual(after.youBurned, '1');
    assert.ok(after.toast.indexOf('烧毁') >= 0);
    assert.ok(after.burnedStat.indexOf('烧毁') >= 0 && after.burnedStat.indexOf('1') >= 0);
    hand = await handInfo(b);
    const ahDom = Object.fromEntries(hand.map(h => [h.uid, h]));
    assert.strictEqual(ahDom.hA.title, '治疗 +5'); assert.strictEqual(ahDom.hA.kind, '恢复 · 1/3');
    assert.strictEqual(ahDom.hB.title, '治疗 +6'); assert.strictEqual(ahDom.hB.kind, '恢复 · 2/3');
    assert.strictEqual(ahDom[newHeal.uid].title, '治疗 +4'); assert.strictEqual(ahDom[newHeal.uid].kind, '恢复 · 0/3');
    await b.screenshot(path.join(OUT, 'v102-heal-after-turn-1440.png'));

    // --- 场景 2：治疗 6 点与护盾 7 点参与实际结算 ---
    await b.goto(url);
    await b.sleep(250);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=20; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[{uid:'x1',card:'heal',healAmount:6,heldTurns:2},{uid:'x2',card:'shield'}];
      s.you.deck=['shot','shot','shot'];
      s.foe.hand=[{uid:'f1',card:'shield'}];
      app.vitals={you:{hp:20,shield:0},foe:{hp:30,shield:0}};
      app._debug.renderAll();
    })()`);
    await b.sleep(200);
    await b.evaluate(`document.querySelector('#hand .card[data-uid="x1"]').click()`);
    await b.sleep(120);
    await b.evaluate(`document.querySelector('#hand .card[data-uid="x2"]').click()`);
    await b.sleep(150);
    const pv = await b.evaluate(`document.getElementById('previewSummary').textContent`);
    console.log('preview heal+shield', pv);
    assert.ok(pv.indexOf('治疗 +6') >= 0);
    assert.ok(pv.indexOf('护盾 +7') >= 0);
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(250);
    await skipExec(b);
    const res = await b.evaluate(`(function(){var a=Cardnoita.app,s=a.state;return {done:a.exec.done,status:s.status,youHp:s.you.hp,youShield:s.you.shield,youDiscard:s.you.discard.slice(),frames:a.exec.frames.length,groupText:document.getElementById('execGroups').textContent.replace(/\\s+/g,' ')};})()`);
    console.log('resolution result', JSON.stringify(res));
    assert.strictEqual(res.done, true);
    assert.strictEqual(res.youHp, 26);
    assert.strictEqual(res.youShield, 7);
    assert.deepStrictEqual(res.youDiscard, ['heal', 'shield']);
    assert.ok(res.groupText.indexOf('治疗 +6') >= 0);
    await b.screenshot(path.join(OUT, 'v102-heal-exec-1440.png'));

    console.log('ERRORS', JSON.stringify(b.errors));
    console.log('HEAL UI OK');
  } finally { await b.close(); }
})().catch(err => { console.error('HEAL UI FAIL', err); process.exit(1); });
