'use strict';
/* 死斗期界面：12 槽、紧凑主指令、侵蚀帧与结算。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const OUT = path.join(__dirname, '..', 'screenshots');
const assert = require('assert');
(async () => {
  const b = await launch({ port: 9342, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(250);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(300);
    await b.evaluate(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=11; s.phase='deathmatch';
      s.you.energy=40; s.you.energyCap=40; s.foe.energy=40; s.foe.energyCap=40;
      s.you.hp=20; s.foe.hp=18; s.you.shield=6; s.foe.shield=0;
      s.you.hand=[{uid:'e1',card:'shot'},{uid:'e2',card:'shot'},{uid:'e3',card:'shot'},{uid:'e4',card:'shot'},{uid:'e5',card:'shield'},{uid:'e6',card:'heal'},{uid:'e7',card:'pierce'},{uid:'e8',card:'split'}];
      app.vitals={you:{hp:20,shield:6},foe:{hp:18,shield:0}}; app._debug.renderAll();
    })()`);
    await b.sleep(400);
    await b.screenshot(path.join(OUT, 'duel-deathmatch-empty-1440.png'));
    console.log('empty stats text:', await b.evaluate(`document.getElementById('phaseStats').textContent`));
    for (const uid of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8']) {
      await b.evaluate(`document.querySelector('#hand .card[data-uid="${uid}"]').click()`);
      await b.sleep(90);
    }
    await b.sleep(300);
    const st = await b.evaluate(`(function(){return {cap:document.getElementById('capMeter').textContent,main:[...document.querySelectorAll('#mainSlots .slot-name')].map(e=>e.textContent),branch:document.querySelectorAll('#branchArea .bslot.empty').length,preview:document.getElementById('previewSummary').textContent,confirmDisabled:document.getElementById('confirmBtn').disabled,slotW:document.querySelector('#mainSlots .slot').getBoundingClientRect().width};})()`);
    console.log('deathmatch program', JSON.stringify(st));
    await b.screenshot(path.join(OUT, 'duel-deathmatch-program-1440.png'));
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(300);
    await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled) x.click();})()`);
    await b.sleep(1400);
    const after = await b.evaluate(`(function(){var a=Cardnoita.app;return {status:a.state.status,winner:a.state.winner,reason:a.state.winReason,turn:a.state.turn,youHp:a.state.you.hp,foeHp:a.state.foe.hp,youShield:a.state.you.shield,frameTypes:a.exec.result.frames.map(f=>f.type),resultOpen:!document.getElementById('resultModal').classList.contains('hidden')};})()`);
    console.log('deathmatch after', JSON.stringify(after));
    await b.screenshot(path.join(OUT, 'duel-deathmatch-after-1440.png'));
    console.log('ERRORS', JSON.stringify(b.errors));
  } finally { await b.close(); }
})().catch(err => { console.error('DM FAIL', err); process.exit(1); });
