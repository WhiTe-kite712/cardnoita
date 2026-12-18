'use strict';
/*
 * v1.1.1 实际界面试玩（无头 Chrome，真实 DOM 点击）。
 * 玩家侧与对手都用 normal 策略，但玩家侧通过真实手牌点击、确认、跳过裁定、下一回合按钮完成；
 * 用于检查一局整体的节奏、手牌/能量手感与界面流程。不是排位或真人玩家数据。
 * 用法：node analysis/play-ui-v111.js [局数]
 */
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { launch } = require('../tests/cdp.js');
const GAMES = parseInt(process.argv[2] || '3', 10);
const OUT = path.join(__dirname, '..', 'screenshots');
const LOG = path.join(__dirname, 'play-v111.txt');

(async () => {
  const b = await launch({ port: 9361, width: 1440, height: 900 });
  const js = expr => b.evaluate(expr);
  const out = [];
  const say = line => { out.push(line); console.log(line); };
  async function click(sel) {
    return js(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true;})()`);
  }
  async function waitFor(expr, tries = 60) {
    for (let i = 0; i < tries; i++) {
      if (await js(expr)) return true;
      await b.sleep(100);
    }
    return false;
  }
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(350);
    await click('#startBtn');
    await b.sleep(500);
    const engineVersion = await js('Cardnoita.engine.VERSION');
    say('Cardnoita v' + engineVersion + ' 实际界面试玩：无头 Chrome 1440×900；玩家与对手都用 normal 策略；玩家侧由真实 DOM 点击完成。');
    for (let g = 1; g <= GAMES; g++) {
      const gameSeed = 341 + g * 101;
      await js(`window.__playRng = Cardnoita.ai.makeRng(${gameSeed});`);
      say('\n===== 第 ' + g + ' 局 =====');
      let guard = 0;
      while (guard++ < 35) {
        const st = await js(`(function(){var a=Cardnoita.app,s=a.state;if(!s)return null;return {status:s.status,turn:s.turn,phase:s.phase,hpYou:s.you.hp,hpFoe:s.foe.hp,shieldYou:s.you.shield,shieldFoe:s.foe.shield,resultOpen:!document.getElementById('resultModal').classList.contains('hidden'),view:a.view,done:!!(a.exec&&a.exec.done)};})()`);
        if (!st) break;
        if (st.status === 'over') {
          await waitFor(`!document.getElementById('resultModal').classList.contains('hidden')`, 30);
          break;
        }
        if (st.status !== 'programming') {
          if (st.done) {
            await click('#continueBtn');
            await b.sleep(420);
          } else {
            await click('#execSkipBtn');
            await b.sleep(500);
          }
          continue;
        }
        if (st.view !== 'program') { await b.sleep(200); continue; }
        const before = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,phase:s.phase,hpYou:s.you.hp,hpFoe:s.foe.hp,shieldYou:s.you.shield,shieldFoe:s.foe.shield,energy:s.you.energy,hand:s.you.hand.map(h=>h.card),handLimit:s.you.handLimit,cap:Cardnoita.engine.turnCapacity(s,'you'),wandPenalty:s.you.wandPenalty||0,handBonus:s.turnInfo.handLimitBonus.you};})()`);
        await js(`(function(){var a=Cardnoita.app,s=a.state;window.__playTokens=Cardnoita.ai.chooseProgram(s,'normal',{rng:window.__playRng,side:'you',opponentDeck:Cardnoita.engine.STANDARD_DECK});a._debug.renderAll();})()`);
        const mid = await js(`(function(){var a=Cardnoita.app,s=a.state;return {tokens:(window.__playTokens||[]).map(t=>t.card),uids:(window.__playTokens||[]).map(t=>t.uid),quick:s.turnInfo.instantPlays.you.map(p=>p.card),afterEnergy:s.you.energy,hand:s.you.hand.map(h=>h.card),cap:Cardnoita.engine.turnCapacity(s,'you'),penalty:s.you.wandPenalty||0};})()`);
        for (const uid of mid.uids) {
          const ok = await click('#hand .card[data-uid="' + uid + '"]');
          if (!ok) { say('  !! 找不到手牌按钮 ' + uid); break; }
          await b.sleep(65);
        }
        const board = await js(`(function(){var a=Cardnoita.app;return {cells:Cardnoita.engine.boardEntries(a.board).map(t=>t.card),slot:Cardnoita.engine.boardSlotCount(a.board),ok:!document.getElementById('confirmBtn').disabled,energyUsed:Cardnoita.engine.boardEnergyUsed(a.board)};})()`);
        await click('#confirmBtn');
        await b.sleep(280);
        // 跳过动画并等计时器结束；若对局在此结束，等待结果弹窗
        await js(`(function(){var x=document.getElementById('execSkipBtn');if(x&&!x.disabled)x.click();})()`);
        await b.sleep(860);
        const after = await js(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,turn:s.turn,hpYou:s.you.hp,hpFoe:s.foe.hp,shieldYou:s.you.shield,shieldFoe:s.foe.shield,resultOpen:!document.getElementById('resultModal').classList.contains('hidden'),winner:s.winner,reason:s.winReason};})()`);
        say(`T${String(before.turn).padStart(2,'0')} ${before.phase} | HP ${before.hpYou}/${before.hpFoe} 盾 ${before.shieldYou}/${before.shieldFoe} | 能量 ${before.energy}→${mid.afterEnergy} | 手牌 ${before.hand.length}/${before.handLimit}（上限）| 杖 ${before.cap}（冥想扣${before.wandPenalty}）`);
        say(`    即时 ${mid.quick.length ? mid.quick.join('、') : '—'}；魔杖：${mid.tokens.length ? mid.tokens.join('→') : '空过'}；占槽 ${board.slot}/${mid.cap}；终 HP ${after.hpYou}/${after.hpFoe} 盾 ${after.shieldYou}/${after.shieldFoe}${after.winner ? ' | 胜者 '+after.winner+'（'+after.reason+'）' : ''}`);
        if (st.turn === 1 || after.winner) await b.screenshot(path.join(OUT, 'v111-play-ui-' + g + '-t' + before.turn + '.png'));
        if (after.winner) break;
      }
      const res = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,winner:s.winner,reason:s.winReason,youHp:s.you.hp,foeHp:s.foe.hp,youShield:s.you.shield,foeShield:s.foe.shield,death:s.phase==='deathmatch'||s.turn>=11,statsYou:s.stats.you,statsFoe:s.stats.foe,title:document.getElementById('resultTitle').textContent};})()`);
      say('局终：' + JSON.stringify({ turn: res.turn, winner: res.winner, reason: res.reason, youHp: res.youHp, foeHp: res.foeHp, deathmatch: res.death, hpDamageYou: res.statsYou.hpDamageDealt, healYou: res.statsYou.healed, shieldYou: res.statsYou.shieldGained }));
      await b.sleep(600);
      if (g < GAMES) {
        await click('#resultAgainBtn');
        await b.sleep(550);
      }
    }
    say('\nERRORS ' + JSON.stringify(b.errors));
    fs.writeFileSync(LOG, out.join('\n') + '\n', 'utf8');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('PLAY UI FAIL', err); process.exit(1); });
