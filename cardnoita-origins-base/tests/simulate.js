/* Bots 自对弈：检查完整对局能否稳定结束、AI 耗时与各难度胜率。用法：node tests/simulate.js [局数] */
'use strict';
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const N = parseInt(process.argv[2] || '12', 10);
const HP = parseInt(process.env.CARDNOITA_HP || '40', 10);

function playMatch(seed, youDiff, foeDiff) {
  const state = E.createDuel({ seed, maxHp: HP });
  const rngYou = AI.makeRng(seed * 7 + 11);
  const rngFoe = AI.makeRng(seed * 13 + 17);
  const think = { you: 0, foe: 0 };
  const empty = { you: 0, foe: 0 };
  let guard = 0;
  const phasesSeen = {};
  while (state.status !== 'over' && guard++ < 80) {
    phasesSeen[state.phase] = true;
    if (state.status === 'programming') {
      let t = performance.now();
      const y = AI.chooseProgram(state, youDiff, { rng: rngYou, side: 'you' });
      think.you += performance.now() - t;
      t = performance.now();
      const f = AI.chooseProgram(state, foeDiff, { rng: rngFoe, side: 'foe' });
      think.foe += performance.now() - t;
      // v1.1.0：释放即时法术后可能没有可写入魔杖的牌，此时返回空程序是合法空过。
      if (!y.length) empty.you++;
      if (!f.length) empty.foe++;
      E.playTurn(state, y, f);
    } else if (state.status === 'resolved') {
      E.advanceTurn(state);
    }
  }
  if (state.status !== 'over') throw new Error('对局未结束 seed=' + seed);
  return { winner: state.winner, turns: state.turn, hpYou: state.you.hp, hpFoe: state.foe.hp, winReason: state.winReason, think, phasesSeen, stats: state.stats, empty };
}

const matchups = process.argv[3] ? [process.argv[3].split(':')] : [['normal', 'normal'], ['easy', 'normal'], ['normal', 'easy'], ['hard', 'normal'], ['normal', 'hard'], ['easy', 'hard']];
for (const [yd, fd] of matchups) {
  const agg = { you: 0, foe: 0, draw: 0, turns: 0, minTurns: 999, maxTurns: 0, thinkYou: 0, thinkFoe: 0, emptyYou: 0, emptyFoe: 0, reasons: {}, phases: {} };
  let err = null;
  const t0 = performance.now();
  for (let s = 1; s <= N; s++) {
    try {
      const r = playMatch(1000 + s, yd, fd);
      agg[r.winner]++;
      agg.turns += r.turns; agg.minTurns = Math.min(agg.minTurns, r.turns); agg.maxTurns = Math.max(agg.maxTurns, r.turns);
      agg.thinkYou += r.think.you; agg.thinkFoe += r.think.foe;
      agg.emptyYou += r.empty.you; agg.emptyFoe += r.empty.foe;
      agg.reasons[r.winReason] = (agg.reasons[r.winReason] || 0) + 1;
      for (const p of Object.keys(r.phasesSeen)) agg.phases[p] = (agg.phases[p] || 0) + 1;
    } catch (e) { err = e; break; }
  }
  const wall = performance.now() - t0;
  if (err) { console.log(`${yd} vs ${fd}: ERROR ${err.stack}`); continue; }
  console.log(`HP${HP} ${yd.padEnd(6)} vs ${fd.padEnd(6)} | you ${agg.you} foe ${agg.foe} draw ${agg.draw} | turns avg ${(agg.turns / N).toFixed(1)} (${agg.minTurns}-${agg.maxTurns}) | think you ${(agg.thinkYou / N).toFixed(0)}ms foe ${(agg.thinkFoe / N).toFixed(0)}ms per match | wall ${wall.toFixed(0)}ms | emptyYou ${agg.emptyYou} emptyFoe ${agg.emptyFoe} | reasons ${JSON.stringify(agg.reasons)} | phases ${JSON.stringify(agg.phases)}`);
}
