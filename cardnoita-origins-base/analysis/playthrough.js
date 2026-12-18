'use strict';
/* 用“人类直觉策略”通过真实 DOM 点击试玩一局，记录每回合决策与观感。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require(path.join(__dirname, '..', 'tests', 'cdp.js'));
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const OUT = path.join(__dirname, 'screenshots');

function soloScore(state, side, seq) {
  const p = E.previewSolo(state, seq, side);
  let s = p.hpDamage * 1.0 + p.shieldDamage * 0.6 + p.shieldGain * 0.65 + p.heal * 0.85;
  if (p.lethal) s += 500;
  return s;
}
function humanPick(state) {
  const hand = state.you.hand;
  const ph = E.phaseForTurn(state.turn);
  const cands = AI.generatePrograms(hand.map(h => h.card), state.you.energy, ph.capacity, 320);
  const scored = cands.map(c => ({ c, s: soloScore(state, 'you', c.seq) })).sort((a, b) => b.s - a.s);
  const chosen = scored[0].c;
  // map to hand tokens
  const used = {}; const tokens = [];
  for (const t of chosen.seq) { const h = hand.find(x => x.card === t && !used[x.uid]); used[h.uid] = true; tokens.push(h); }
  const p = E.previewSolo(state, chosen.seq, 'you');
  return { tokens, preview: p, score: scored[0].s };
}

(async () => {
  const b = await launch({ port: 9345, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    await b.evaluate(`document.querySelector('#difficultySeg button[data-diff="normal"]').click()`);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(400);
    let shotExec = false;
    for (let turn = 1; turn <= 20; turn++) {
      const st = await b.evaluate(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,status:s.status,phase:s.phase,youHp:s.you.hp,foeHp:s.foe.hp,youShield:s.you.shield,foeShield:s.foe.shield,energy:s.you.energy,hand:s.you.hand.map(h=>h.card),cap:Cardnoita.engine.phaseForTurn(s.turn).capacity};})()`);
      console.log('\n--- TURN', turn, JSON.stringify(st));
      if (st.status === 'over') break;
      // 用页面中的引擎/AI 对象做决策，但随后通过点击真实手牌来写入
      const plan = await b.evaluate(`(function(){
        var app=Cardnoita.app,s=app.state,E=Cardnoita.engine,AI=Cardnoita.ai;
        var hand=s.you.hand, ph=E.phaseForTurn(s.turn);
        var cands=AI.generatePrograms(hand.map(h=>h.card), s.you.energy, ph.capacity, 320);
        function score(seq){
          var p=E.previewSolo(s,seq,'you');
          var v=p.hpDamage*1.0+p.shieldDamage*0.65+p.shieldGain*0.7+p.heal*0.85+(p.lethal?500:0);
          return v;
        }
        var scored=cands.map(function(c){return {c:c,s:score(c.seq)};}).sort(function(a,b){return b.s-a.s;});
        var seq=scored[0].c.seq; var used={}; var uids=[];
        for(var i=0;i<seq.length;i++){var h=hand.find(function(x){return x.card===seq[i]&&!used[x.uid];});used[h.uid]=true;uids.push(h.uid);}
        var p=E.previewSolo(s,seq,'you');
        return {uids:uids,seq:seq,score:scored[0].s,lethal:p.lethal,hpDamage:p.hpDamage,shieldGain:p.shieldGain,heal:p.heal,alternatives:scored.length};
      })()`);
      console.log('  decision:', JSON.stringify({ seq: plan.seq, lethal: plan.lethal, hpDamage: plan.hpDamage, shieldGain: plan.shieldGain, heal: plan.heal, legalPrograms: plan.alternatives }));
      for (const uid of plan.uids) {
        await b.evaluate(`document.querySelector('#hand .card[data-uid="${uid}"]').click()`);
        await b.sleep(80);
      }
      await b.sleep(200);
      if (turn === 1) await b.screenshot(path.join(OUT, 'playthrough-t1-program.png'));
      await b.evaluate(`document.getElementById('confirmBtn').click()`);
      await b.sleep(150);
      if (!shotExec) {
        await b.screenshot(path.join(OUT, 'playthrough-exec.png'));
        shotExec = true;
        // 自然播放 2×，不跳过，观察
        await b.evaluate(`document.getElementById('execSpeedBtn').click()`);
      }
      // 等到动画结束（最多 8 秒）或直接到 done
      for (let i = 0; i < 80; i++) {
        const done = await b.evaluate(`(function(){var a=Cardnoita.app;return !!(a.exec&&a.exec.done);})()`);
        if (done) break;
        await b.sleep(100);
      }
      await b.sleep(900);
      const after = await b.evaluate(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,winner:s.winner,reason:s.winReason,youHp:s.you.hp,foeHp:s.foe.hp,youShield:s.you.shield,foeShield:s.foe.shield,resultOpen:!document.getElementById('resultModal').classList.contains('hidden'),title:document.getElementById('resultTitle').textContent,feed:[...document.querySelectorAll('#execGroups .tick-group .tick-result')].map(e=>e.innerText.replace(/\\s+/g,' ')).join(' | ')};})()`);
      console.log('  result:', JSON.stringify({status:after.status,winner:after.winner,reason:after.reason,youHp:after.youHp,foeHp:after.foeHp,youShield:after.youShield,foeShield:after.foeShield}));
      console.log('  feed tail:', after.feed.replace(/\n/g, ' | ').slice(0, 240));
      if (after.resultOpen) { await b.screenshot(path.join(OUT, 'playthrough-result.png')); break; }
      await b.evaluate(`document.getElementById('continueBtn').click()`);
      await b.sleep(350);
    }
    console.log('ERRORS', JSON.stringify(b.errors));
  } finally { await b.close(); }
})().catch(err => { console.error(err); process.exit(1); });
