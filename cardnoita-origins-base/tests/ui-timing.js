'use strict';
/* 自然速度动画与确认框暂停检查。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
(async () => {
  const b = await launch({ port: 9341, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(250);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(350);
    // 必杀、1 个时刻：自然播完应自动弹结算
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=35; s.foe.hp=1; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[{uid:'z1',card:'shot'},{uid:'z2',card:'heal'}];
      s.foe.hand=[{uid:'fz1',card:'shot'}];
      app.vitals={you:{hp:35,shield:0},foe:{hp:1,shield:0}}; app._debug.renderAll();
    })()`);
    await b.evaluate(`document.querySelector('#hand .card[data-uid="z1"]').click()`);
    await b.sleep(100);
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    // 开始执行后立刻点重开 → 确认框，动画应暂停
    await b.sleep(80);
    const i0 = await b.evaluate(`Cardnoita.app.exec.idx`);
    await b.evaluate(`document.getElementById('restartBtn').click()`);
    await b.sleep(1800);
    const paused = await b.evaluate(`(function(){var a=Cardnoita.app;return {idx:a.exec.idx,open:!document.getElementById('confirmModal').classList.contains('hidden'),paused:!!a.exec.paused,resultOpen:!document.getElementById('resultModal').classList.contains('hidden')};})()`);
    console.log('confirm pause', JSON.stringify({ i0, paused }));
    assert.strictEqual(paused.open, true);
    assert.strictEqual(paused.idx, i0);
    assert.strictEqual(paused.paused, true);
    assert.strictEqual(paused.resultOpen, false);
    await b.evaluate(`document.getElementById('confirmCancelBtn').click()`);
    // 自然播放，不再跳过
    await b.sleep(4200);
    const done = await b.evaluate(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,winner:s.winner,done:a.exec.done,open:!document.getElementById('resultModal').classList.contains('hidden'),title:document.getElementById('resultTitle').textContent};})()`);
    console.log('natural finish', JSON.stringify(done));
    assert.strictEqual(done.open, true);
    assert.strictEqual(done.title, '胜利');
    assert.strictEqual(await b.evaluate(`document.getElementById('resultSub').textContent`), '你击穿了镜影术士的最后一道防线。');
    console.log('ERRORS', JSON.stringify(b.errors));
  } catch (err) {
    console.log('timing test exception:', err.message);
    process.exitCode = 1;
  } finally { await b.close(); }
})();
