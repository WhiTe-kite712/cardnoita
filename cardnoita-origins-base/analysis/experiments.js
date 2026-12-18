/*
 * v1.0.0 试玩量化分析（非游戏运行所需）：
 *  - 能量约束到底有没有用
 *  - 每回合可选方案数、出牌数、阶段分布
 *  - 早段领先对胜负的预测度
 *  - 简单策略（单人贪心 / 多出牌 / 随机）与正式 AI 的差距
 * 用法：node analysis/experiments.js [N]
 */
'use strict';
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const N = parseInt(process.argv[2] || '120', 10);

function soloScore(state, side, seq) {
  const p = E.previewSolo(state, seq, side);
  let s = p.hpDamage * 1.0 + p.shieldDamage * 0.6 + p.shieldGain * 0.55 + p.heal * 0.85;
  if (p.lethal) s += 500;
  return s;
}

function toHandTokens(hand, seq) {
  const used = {};
  const out = [];
  for (const type of seq) {
    const pick = hand.find(h => h.card === type && !used[h.uid]);
    if (!pick) return null;
    used[pick.uid] = true;
    out.push(pick);
  }
  return out;
}

function chooseBot(state, side, kind, rng) {
  const hand = state[side].hand;
  const ph = E.phaseForTurn(state.turn);
  const energy = state[side].energy;
  const handTypes = hand.map(h => h.card);
  let cands = AI.generatePrograms(handTypes, energy, ph.capacity, kind === 'random' ? 120 : 320);
  if (!cands.length) return [];
  let chosen;
  if (kind === 'random') {
    chosen = cands[Math.floor(rng() * cands.length)];
  } else if (kind === 'maxCards') {
    const scored = cands.map(c => ({ c, n: c.seq.length, s: soloScore(state, side, c.seq) }));
    scored.sort((a, b) => (b.n - a.n) || (b.s - a.s));
    chosen = scored[0].c;
  } else {
    // greedySolo / damageOnly
    let best = -Infinity;
    for (const c of cands) {
      const p = E.previewSolo(state, c.seq, side);
      const s = kind === 'damageOnly'
        ? p.hpDamage + p.shieldDamage * 0.6 + (p.lethal ? 500 : 0)
        : soloScore(state, side, c.seq);
      if (s > best) { best = s; chosen = c; }
    }
  }
  if (!chosen) return [];
  return toHandTokens(hand, chosen.seq) || [];
}

function choose(state, side, kind, rng) {
  if (AI.DIFFICULTIES[kind]) return AI.chooseProgram(state, kind, { rng, side });
  return chooseBot(state, side, kind, rng);
}

function playMatch(seed, youKind, foeKind) {
  const state = E.createDuel({ seed });
  const rngYou = AI.makeRng(seed * 7 + 11);
  const rngFoe = AI.makeRng(seed * 13 + 17);
  let guard = 0;
  while (state.status !== 'over' && guard++ < 80) {
    if (state.status === 'programming') {
      const y = choose(state, 'you', youKind, rngYou);
      const f = choose(state, 'foe', foeKind, rngFoe);
      if (!y.length || !f.length) throw new Error('empty program ' + seed + ' turn ' + state.turn);
      E.playTurn(state, y, f);
    } else if (state.status === 'resolved') {
      E.advanceTurn(state);
    }
  }
  if (state.status !== 'over') throw new Error('unfinished ' + seed);
  return state;
}

function compare(youKind, foeKind, n) {
  let you = 0, foe = 0, draw = 0, turns = 0, maxT = 0;
  for (let s = 1; s <= n; s++) {
    const st = playMatch(2000 + s, youKind, foeKind);
    if (st.winner === 'you') you++; else if (st.winner === 'foe') foe++; else draw++;
    turns += st.turn; maxT = Math.max(maxT, st.turn);
  }
  return { label: `${youKind} vs ${foeKind}`, you, foe, draw, avgTurns: +(turns / n).toFixed(1), maxTurns: maxT };
}

// ---------------- 1) AI 自对弈的量化指标 ----------------
function collectMetrics(n) {
  const M = {
    games: 0, turns: 0, entersDeathmatch: 0, endedByErosion: 0,
    sides: 0, energyBindingSides: 0, energyBindingDevelop: 0, energyBindingMature: 0, energyBindingDeath: 0,
    fullEnergySides: 0, fullEnergyByPhase: { develop: 0, mature: 0, deathmatch: 0 },
    sidesByPhase: { develop: 0, mature: 0, deathmatch: 0 },
    candTotal: 0, candByPhase: { develop: [0, 0], mature: [0, 0], deathmatch: [0, 0] },
    handTotal: 0, handMax: 0, handCapSides: 0,
    tokenTotal: 0, tokenMax: 0, mainTotal: 0, capTotal: 0,
    usageBuckets: { underOneThird: 0, oneToTwoThirds: 0, overTwoThirds: 0, full: 0 },
    cardPlays: {}, cardCost: {},
    turnCounts: []
  };
  for (let s = 1; s <= n; s++) {
    const state = E.createDuel({ seed: 3000 + s });
    const rngYou = AI.makeRng((3000 + s) * 7 + 11);
    const rngFoe = AI.makeRng((3000 + s) * 13 + 17);
    let guard = 0;
    while (state.status !== 'over' && guard++ < 80) {
      if (state.status === 'programming') {
        M.turns++;
        if (state.turn === 11) M.entersDeathmatch++;
        M.sidesByPhase[state.phase] += 2;
        const sides = ['you', 'foe'];
        const picks = {};
        for (const side of sides) {
          const hand = state[side].hand;
          const ph = E.phaseForTurn(state.turn);
          const energy = state[side].energy;
          const types = hand.map(h => h.card);
          M.sides++; M.handTotal += hand.length; M.handMax = Math.max(M.handMax, hand.length);
          if (hand.length >= 8) M.handCapSides++;
          const actual = AI.generatePrograms(types, energy, ph.capacity, 600);
          const noE = AI.generatePrograms(types, 999, ph.capacity, 600);
          const maxCost = noE.reduce((m, c) => Math.max(m, c.analysis.energyUsed), 0);
          const binding = maxCost > energy;
          if (binding) {
            M.energyBindingSides++;
            M['energyBinding' + (ph.id === 'develop' ? 'Develop' : ph.id === 'mature' ? 'Mature' : 'Death')]++;
          }
          M.candTotal += actual.length;
          M.candByPhase[ph.id][0] += actual.length; M.candByPhase[ph.id][1]++;
          picks[side] = side === 'you' ? AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you' }) : AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe' });
        }
        for (const side of sides) {
          const toks = picks[side];
          const a = E.analyzeProgram(toks);
          const ph = E.phaseForTurn(state.turn);
          M.tokenTotal += toks.length; M.tokenMax = Math.max(M.tokenMax, toks.length);
          M.mainTotal += a.main.length; M.capTotal += ph.capacity;
          const ur = a.main.length / ph.capacity;
          if (ur < 1 / 3) M.usageBuckets.underOneThird++;
          else if (ur < 2 / 3) M.usageBuckets.oneToTwoThirds++;
          else if (ur < 0.999) M.usageBuckets.overTwoThirds++;
          else M.usageBuckets.full++;
          if (a.energyUsed >= state[side].energy) { M.fullEnergySides++; M.fullEnergyByPhase[state.phase]++; }
          for (const t of toks) { M.cardPlays[t.card] = (M.cardPlays[t.card] || 0) + 1; M.cardCost[t.card] = (M.cardCost[t.card] || 0) + E.CARDS[t.card].cost; }
        }
        E.playTurn(state, picks.you, picks.foe);
      } else if (state.status === 'resolved') {
        E.advanceTurn(state);
      }
    }
    M.games++;
    M.turnCounts.push(state.turn);
    if (state.winReason === 'erosion') M.endedByErosion++;
  }
  return M;
}

// 为了把“第3回合后的领先”和实际胜负对上，用单独一遍记录
function leadStudy(n) {
  const rows = [];
  for (let s = 1; s <= n; s++) {
    const state = E.createDuel({ seed: 4000 + s });
    const rngYou = AI.makeRng((4000 + s) * 7 + 11);
    const rngFoe = AI.makeRng((4000 + s) * 13 + 17);
    let lead = null, guard = 0;
    while (state.status !== 'over' && guard++ < 80) {
      if (state.status === 'programming') {
        if (state.turn === 4 && lead === null) lead = (state.you.hp + 0.6 * state.you.shield) - (state.foe.hp + 0.6 * state.foe.shield);
        const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you' });
        const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe' });
        E.playTurn(state, y, f);
      } else E.advanceTurn(state);
    }
    rows.push({ lead, winner: state.winner, turns: state.turn });
  }
  const decide = rows.filter(r => r.winner !== 'draw' && r.lead !== null);
  const leadPos = decide.filter(r => r.lead > 0.5), leadNeg = decide.filter(r => r.lead < -0.5), even = decide.filter(r => Math.abs(r.lead) <= 0.5);
  const rate = arr => arr.length ? +(100 * arr.filter(r => (r.lead > 0 && r.winner === 'you') || (r.lead < 0 && r.winner === 'foe')).length / arr.length).toFixed(1) : null;
  const big = decide.filter(r => Math.abs(r.lead) >= 8);
  return {
    n, decided: decide.length,
    leaderWinsWhenLeadPositive: rate(leadPos), gamesPos: leadPos.length,
    leaderWinsWhenLeadNegative: rate(leadNeg), gamesNeg: leadNeg.length,
    leaderWinsWhenEven: even.length ? +(100 * even.filter(r => r.winner === 'you').length / even.length).toFixed(1) : null, gamesEven: even.length,
    leaderWinsWhenBigLead: big.length ? +(100 * big.filter(r => (r.lead > 0 && r.winner === 'you') || (r.lead < 0 && r.winner === 'foe')).length / big.length).toFixed(1) : null, bigGames: big.length,
    leadRange: [Math.min(...decide.map(r => r.lead)).toFixed(1), Math.max(...decide.map(r => r.lead)).toFixed(1)]
  };
}

const mode = process.argv[3] || 'all';

if (mode === 'metrics' || mode === 'all') {
  const M = collectMetrics(N);
  const byPhase = {};
  for (const p of ['develop', 'mature', 'deathmatch']) {
    const [total, count] = M.candByPhase[p];
    byPhase[p] = { sides: M.sidesByPhase[p], avgCandidates: count ? +(total / count).toFixed(1) : 0 };
  }
  console.log('=== AI self-play metrics (normal vs normal, games=' + N + ') ===');
  console.log(JSON.stringify({
    games: M.games, avgTurns: +(M.turnCounts.reduce((a, b) => a + b, 0) / N).toFixed(1),
    minTurns: Math.min(...M.turnCounts), maxTurns: Math.max(...M.turnCounts),
    enteredDeathmatchGames: M.entersDeathmatch, endedByErosion: M.endedByErosion,
    sidesTotal: M.sides, avgHandSize: +(M.handTotal / M.sides).toFixed(2), maxHand: M.handMax,
    sidesWithFullHand: M.handCapSides, sidesWithFullHandPct: +(100 * M.handCapSides / M.sides).toFixed(2),
    avgTokensPerTurn: +(M.tokenTotal / M.sides).toFixed(2), maxTokens: M.tokenMax,
    avgMainUsageRatio: +(M.mainTotal / M.capTotal).toFixed(2),
    mainUsageBuckets: M.usageBuckets,
    candidatesByPhase: byPhase,
    avgCandidates: +(M.candTotal / M.sides).toFixed(1),
    energyBindingSides: M.energyBindingSides, energyBindingPct: +(100 * M.energyBindingSides / M.sides).toFixed(2),
    energyBindingByPhase: { develop: M.energyBindingDevelop, mature: M.energyBindingMature, death: M.energyBindingDeath },
    fullEnergySides: M.fullEnergySides, fullEnergyPct: +(100 * M.fullEnergySides / M.sides).toFixed(2), fullEnergyByPhase: M.fullEnergyByPhase,
    cardPlays: M.cardPlays
  }, null, 2));
  console.log('lead study:', JSON.stringify(leadStudy(Math.min(N, 120)), null, 2));
}

if (mode === 'strategy' || mode === 'all') {
  console.log('=== simple policies vs normal AI (normal as foe; higher is better for listed bot) ===');
  for (const kind of ['greedySolo', 'maxCards', 'random', 'damageOnly']) {
    console.log(JSON.stringify(compare(kind, 'normal', N)));
  }
  console.log(JSON.stringify(compare('normal', 'normal', N)));
  console.log(JSON.stringify(compare('greedySolo', 'hard', N)));
}
