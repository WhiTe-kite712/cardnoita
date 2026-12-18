'use strict';
/* 用真实 DOM 点击走一遍对局：选牌→确认→执行（含跳过）→下一回合，抓关键截图并检查状态。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9335, width: 1440, height: 900 });
  const log = [];
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(500);

    for (let turn = 1; turn <= 14; turn++) {
      const st = await b.evaluate(`(function(){var s=window.Cardnoita.app.state;return {turn:s.turn,status:s.status,phase:s.phase,youHp:s.you.hp,foeHp:s.foe.hp,youShield:s.you.shield,foeShield:s.foe.shield,hand:s.you.hand.map(h=>h.card)};})()`);
      console.log('TURN', turn, JSON.stringify(st));
      if (st.status === 'over') break;
      if (st.turn !== turn) { console.log('turn mismatch'); break; }

      // 点击直到没有可用牌
      let picked = 0, shotBeforeConfirm = false;
      for (let guard = 0; guard < 48; guard++) {
        // v1.1.0：优先点普通魔杖牌；没有可装填的普通牌时释放一张可用的即时法术。
        const pick = await b.evaluate(`(function(){
          var c=document.querySelector('#hand .card:not(.is-disabled):not(.quick-card)');
          if(c) return {uid:c.dataset.uid,quick:false};
          c=document.querySelector('#hand .card:not(.is-disabled).quick-card');
          if(c) return {uid:c.dataset.uid,quick:true};
          return null;
        })()`);
        if (!pick) break;
        const nextUid = pick.uid;
        if (!nextUid) break;
        await b.evaluate(`document.querySelector('#hand .card[data-uid="${nextUid}"]').click()`);
        await b.sleep(120);
        if (pick.quick) {
          // 记忆 / 回流 弹出三选一：选第 1 张；经文 / 冥想没有弹窗。
          const hasChoice = await b.evaluate(`!document.getElementById('instantChoiceModal').classList.contains('hidden')`);
          if (hasChoice) {
            await b.evaluate(`document.querySelector('#instantChoiceOptions .instant-option[data-choice-index="0"]').click()`);
            await b.sleep(120);
          }
        }
        const dbg = await b.evaluate(`(function(){var a=Cardnoita.app,E=Cardnoita.engine;return {uid:${JSON.stringify(nextUid)},stateEnergy:a.state.you.energy,used:E.boardEnergyUsed(a.board),slots:E.boardSlotCount(a.board),cap:E.turnCapacity(a.state,'you'),board:E.boardEntries(a.board).map(t=>t.card),toast:document.getElementById('toast').textContent};})()`);
        if (dbg.used > dbg.stateEnergy) console.log('  OVER-BUDGET AFTER CLICK', JSON.stringify(dbg));
        picked++;
        const hasSplit = await b.evaluate(`(function(){var a=window.Cardnoita.app;return Cardnoita.engine.boardEntries(a.board).some(function(t){return t.card==='split';});})()`);
        if (hasSplit && !shotBeforeConfirm) {
          await b.screenshot(path.join(OUT, 'duel-programming-split-1440.png'));
          shotBeforeConfirm = true;
        }
        if (picked === 2 && !shotBeforeConfirm) await b.screenshot(path.join(OUT, 'duel-programming-1440.png'));
      }
      if (picked === 0) console.log('  当前没有可用牌，直接确认空过');
      if (!shotBeforeConfirm && picked === 1) await b.screenshot(path.join(OUT, 'duel-programming-1440.png'));
      const pendingInfo = await b.evaluate(`(function(){var a=window.Cardnoita.app;var E=Cardnoita.engine;var an=E.analyzeProgram(E.flattenBoard(a.board),{capacity:E.turnCapacity(a.state,'you'),energy:a.state.you.energy,allowPartialBranch:true});return {pending:E.boardEntries(a.board).map(t=>t.card),confirmDisabled:document.getElementById('confirmBtn').disabled,energy:document.getElementById('youEnergy').textContent,energyState:a.state.you.energy,energyUsed:E.boardEnergyUsed(a.board),cap:document.getElementById('capMeter').textContent,errors:an.errors.map(e=>e.code),preview:document.getElementById('previewSummary').textContent};})()`);
      console.log('  pending', JSON.stringify(pendingInfo));
      // 确认
      await b.evaluate(`document.getElementById('confirmBtn').click()`);
      await b.sleep(250);
      const exStart = await b.evaluate(`(function(){var a=window.Cardnoita.app;return {view:a.view,status:a.state.status,idx:a.exec&&a.exec.idx,frames:a.exec&&a.exec.frames.length,hasExec:document.querySelectorAll('#execGroups .tick-group').length>0,confirmHidden:document.getElementById('confirmBtn').classList.contains('hidden')};})()`);
      console.log('  exec start', JSON.stringify(exStart));
      await b.screenshot(path.join(OUT, 'duel-exec-start-1440.png'));
      await b.sleep(1000);
      await b.screenshot(path.join(OUT, 'duel-exec-mid-1440.png'));
      // 跳过
      await b.evaluate(`(function(){var b=document.getElementById('execSkipBtn'); if(b&&!b.disabled) b.click();})()`);
      await b.sleep(1200);
      const afterSkip = await b.evaluate(`(function(){var a=window.Cardnoita.app,s=a.state;return {status:s.status,winner:s.winner,reason:s.winReason,turn:s.turn,youHp:s.you.hp,foeHp:s.foe.hp,youShield:s.you.shield,foeShield:s.foe.shield,execDone:a.exec&&a.exec.done,continueHidden:document.getElementById('continueBtn').classList.contains('hidden'),resultOpen:!document.getElementById('resultModal').classList.contains('hidden')};})()`);
      console.log('  after skip', JSON.stringify(afterSkip));
      if (afterSkip.status === 'resolved') await b.screenshot(path.join(OUT, 'duel-resolved-1440.png'));
      if (afterSkip.status === 'over') {
        await b.screenshot(path.join(OUT, 'duel-result-1440.png'));
        console.log('  result title:', await b.evaluate(`document.getElementById('resultTitle').textContent + ' | ' + document.getElementById('resultSub').textContent`));
        break;
      }
      await b.evaluate(`document.getElementById('continueBtn').click()`);
      await b.sleep(450);
      const next = await b.evaluate(`(function(){var a=window.Cardnoita.app,s=a.state;return {turn:s.turn,phase:s.phase,status:s.status,hand:s.you.hand.length,energy:s.you.energy,cap:document.getElementById('capMeter').textContent};})()`);
      console.log('  next', JSON.stringify(next));
      if (next.turn === turn) { console.log('FAILED TO ADVANCE'); break; }
    }
    console.log('ERRORS:', JSON.stringify(b.errors));
  } finally {
    await b.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
