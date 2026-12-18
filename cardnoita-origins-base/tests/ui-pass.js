'use strict';
/* v1.1.1：允许空过（不放任何卡牌）；只有等待时可直接确认——等待占槽、消耗1时点、不结算。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9349, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=32; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[{uid:'p1',card:'shot'},{uid:'p2',card:'heal'}];
      s.you.deck=['shot','pierce','shield','heal','split','shot','pierce','shield'];
      s.foe.hand=[{uid:'f1',card:'shot'},{uid:'f2',card:'shield'},{uid:'f3',card:'shot'}];
      app.vitals={you:{hp:32,shield:0},foe:{hp:30,shield:0}};
      app._debug.renderAll();
    })()`);
    await b.sleep(250);

    // 空序列：确认按钮可用，提示空过
    let st = await b.evaluate(`(function(){var a=Cardnoita.app;return {disabled:document.getElementById('confirmBtn').disabled, hidden:document.getElementById('confirmBtn').classList.contains('hidden'), hint:document.getElementById('actionHint').textContent, preview:document.getElementById('previewBody').textContent, entries:Cardnoita.engine.boardEntries(a.board).length};})()`);
    console.log('empty state', JSON.stringify(st));
    assert.strictEqual(st.disabled, false);
    assert.strictEqual(st.entries, 0);
    assert.ok(st.hint.indexOf('空过') >= 0);
    assert.ok(st.preview.indexOf('空过') >= 0);
    await b.screenshot(path.join(OUT, 'v101-pass-ready-1440.png'));

    // 不装填任何牌，直接点击确认 → 空过
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(300);
    let ex = await b.evaluate(`(function(){var a=Cardnoita.app;return {view:a.view,status:a.state.status,youCards:a.exec.result.analyses.you.tokenCount,foeCards:a.exec.result.analyses.foe.tokenCount,frames:a.exec.frames.length,youHp:a.state.you.hp,foeHp:a.state.foe.hp};})()`);
    console.log('pass result', JSON.stringify(ex));
    assert.strictEqual(ex.view, 'exec');
    assert.strictEqual(ex.youCards, 0);
    assert.ok(ex.foeCards > 0);
    assert.ok(ex.frames > 0);

    await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled) x.click();})()`);
    await b.sleep(350);
    let after = await b.evaluate(`(function(){var a=Cardnoita.app,s=a.state;return {done:a.exec.done,status:s.status,youHand:s.you.hand.map(h=>h.uid),youDiscard:s.you.discard.slice(),youEnergy:s.you.energy,youHp:s.you.hp,youShield:s.you.shield,contHidden:document.getElementById('continueBtn').classList.contains('hidden'),resultOpen:!document.getElementById('resultModal').classList.contains('hidden'),hint:document.getElementById('actionHint').textContent};})()`);
    console.log('after pass', JSON.stringify(after));
    assert.strictEqual(after.done, true);
    assert.strictEqual(after.status, 'resolved');
    assert.deepStrictEqual(after.youHand, ['p1', 'p2']);
    assert.deepStrictEqual(after.youDiscard, []);
    assert.strictEqual(after.youEnergy, 20);
    assert.strictEqual(after.youShield, 0);
    assert.strictEqual(after.contHidden, false);
    await b.screenshot(path.join(OUT, 'v101-pass-resolved-1440.png'));

    // 进入下一回合：手牌保留 + 抽 3 张
    await b.evaluate(`document.getElementById('continueBtn').click()`);
    await b.sleep(350);
    st = await b.evaluate(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,phase:s.phase,hand:s.you.hand.map(h=>h.uid),energy:s.you.energy,confirmDisabled:document.getElementById('confirmBtn').disabled};})()`);
    console.log('next turn', JSON.stringify(st));
    assert.strictEqual(st.turn, 5);
    assert.strictEqual(st.hand.length, 5);
    assert.ok(st.hand.indexOf('p1') >= 0 && st.hand.indexOf('p2') >= 0);
    assert.strictEqual(st.energy, 5); // v1.1.4：成熟期能量上限 5
    assert.strictEqual(st.confirmDisabled, false);

    // 只有等待（点击未编程槽）也可确认；等待占 1 槽并产生 1 个等待事件，不耗能
    await b.evaluate(`document.querySelector('#mainSlots .slot.ghost').click()`);
    await b.sleep(120);
    st = await b.evaluate(`(function(){var a=Cardnoita.app;return {cells:a.board.cells.map(c=>c.type),disabled:document.getElementById('confirmBtn').disabled,hint:document.getElementById('actionHint').textContent,energy:document.getElementById('youEnergy').textContent};})()`);
    console.log('gap-only state', JSON.stringify(st));
    assert.deepStrictEqual(st.cells, ['gap']);
    assert.strictEqual(st.disabled, false);
    assert.ok(st.hint.indexOf('空过') >= 0);
    await b.screenshot(path.join(OUT, 'v101-pass-gap-only-1440.png'));
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(250);
    ex = await b.evaluate(`(function(){var a=Cardnoita.app;return {view:a.view,youCards:a.exec.result.analyses.you.tokenCount,youCap:a.exec.result.analyses.you.capacityUsed,youEnergy:a.state.you.energy,status:a.state.status};})()`);
    console.log('wait-only pass', JSON.stringify(ex));
    assert.strictEqual(ex.view, 'exec');
    assert.strictEqual(ex.youCards, 1); // 旧空指令现在是等待指令（计入 token）
    assert.strictEqual(ex.youCap, 1);
    assert.strictEqual(ex.youEnergy, 5);
    await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled) x.click();})()`);
    await b.sleep(300);
    console.log('ERRORS', JSON.stringify(b.errors));
    console.log('PASS OK');
  } finally { await b.close(); }
})().catch(err => { console.error('PASS UI FAIL', err); process.exit(1); });
