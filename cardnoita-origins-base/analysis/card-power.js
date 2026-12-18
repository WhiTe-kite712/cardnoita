'use strict';
/*
 * Cardnoita v1.0.1 卡牌强度分析（非游戏运行所需）
 * 用法：
 *   node analysis/card-power.js usage 200      # 自对弈中的出牌/可用/胜负关联
 *   node analysis/card-power.js arena 100      # 改牌组 vs 标准牌组的配对对战
 *   node analysis/card-power.js all 100
 */
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const MODE = process.argv[2] || 'usage';
const N = parseInt(process.argv[3] || '100', 10);
const STD = E.STANDARD_DECK.slice();
const TYPES = E.CARD_ORDER;

function deckFrom(counts) {
  const out = [];
  for (const t of TYPES) for (let i = 0; i < (counts[t] || 0); i++) out.push(t);
  if (out.length !== 20) throw new Error('deck must have 20 cards, got ' + out.length + ' ' + JSON.stringify(counts));
  return out;
}
function countsOf(deck) { const c = {}; for (const t of TYPES) c[t] = 0; for (const t of deck) c[t] = (c[t] || 0) + 1; return c; }
const STD_COUNTS = countsOf(STD);

/* ------------------------- 1) 自对弈使用与胜负关联 ------------------------- */
function usageStudy(n) {
  const S = {};
  TYPES.forEach(t => S[t] = { plays: 0, avail: 0, sideTurnsWith: 0, playedWins: 0, playedLosses: 0, playedDraws: 0, unplayedWins: 0, unplayedLosses: 0, unplayedDraws: 0 });
  let games = 0, turns = 0, splitPlays = 0, branchCards = 0, totalCards = 0, totalTurns = 0;
  const fillDist = [0, 0, 0];
  let passTurns = 0, gapOnlyTurns = 0;
  for (let seed = 1; seed <= n; seed++) {
    const state = E.createDuel({ seed: 7000 + seed });
    const rngYou = AI.makeRng((7000 + seed) * 7 + 11);
    const rngFoe = AI.makeRng((7000 + seed) * 13 + 17);
    const playedFlags = { you: {}, foe: {} };
    let guard = 0;
    while (state.status !== 'over' && guard++ < 80) {
      if (state.status === 'programming') {
        turns++;
        const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you' });
        const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe' });
        const picks = { you: y, foe: f };
        for (const side of ['you', 'foe']) {
          totalTurns++;
          const handCounts = {};
          state[side].hand.forEach(h => handCounts[h.card] = (handCounts[h.card] || 0) + 1);
          const chosen = {};
          const tokens = picks[side].filter(t => t && t.card);
          tokens.forEach(t => { chosen[t.card] = (chosen[t.card] || 0) + 1; playedFlags[side][t.card] = true; });
          for (const t of TYPES) {
            S[t].avail += handCounts[t] || 0;
            S[t].plays += chosen[t] || 0;
            if ((handCounts[t] || 0) > 0) S[t].sideTurnsWith++;
          }
          totalCards += tokens.length;
          if (!tokens.length) passTurns++;
          const an = E.analyzeProgram(picks[side]);
          splitPlays += chosen.split || 0;
          branchCards += an.branches.reduce((sum, b) => sum + b.cards.length, 0);
          an.branches.forEach(b => { fillDist[b.cards.length]++; });
        }
        E.playTurn(state, y, f);
      } else if (state.status === 'resolved') E.advanceTurn(state);
    }
    games++;
    for (const side of ['you', 'foe']) {
      for (const t of TYPES) {
        const st = S[t];
        const played = !!playedFlags[side][t];
        if (played) {
          st.playedGames = (st.playedGames || 0) + 1;
          if (state.winner === side) st.playedWins++; else if (state.winner === 'draw') st.playedDraws++; else st.playedLosses++;
        } else {
          st.unplayedGames = (st.unplayedGames || 0) + 1;
          if (state.winner === side) st.unplayedWins++; else if (state.winner === 'draw') st.unplayedDraws++; else st.unplayedLosses++;
        }
      }
    }
  }
  console.log('=== 自对弈使用统计：normal vs normal，' + games + ' 局 / ' + (turns * 2) + ' 个半回合 ===');
  console.log('平均每半回合出牌 ' + (totalCards / (turns * 2)).toFixed(2) + ' 张；空过半回合 ' + passTurns + ' 次；平均每分裂带支线牌 ' + (splitPlays ? (branchCards / splitPlays).toFixed(2) : '0') + ' 张（满编 2）');
  console.log('被选中的分裂支线装填数分布：0张=' + fillDist[0] + '，1张=' + fillDist[1] + '，2张=' + fillDist[2]);
  const rows = TYPES.map(t => {
    const st = S[t];
    const playedDecided = st.playedWins + st.playedLosses;
    const unplayedDecided = st.unplayedWins + st.unplayedLosses;
    return {
      card: E.CARDS[t].name,
      cost: E.CARDS[t].cost,
      plays: st.plays,
      playsPerGame: +(st.plays / games).toFixed(2),
      availableCopies: st.avail,
      usedRate: st.avail ? +(100 * st.plays / st.avail).toFixed(1) : null, // played / copies in hand over all side-turns
      winRateWhenPlayed_pct: playedDecided ? +(100 * st.playedWins / playedDecided).toFixed(1) : null,
      playedGames: st.playedGames,
      winRateWhenNotPlayed_pct: unplayedDecided ? +(100 * st.unplayedWins / unplayedDecided).toFixed(1) : null,
      unplayedGames: st.unplayedGames
    };
  });
  console.table(rows);
  console.log('注：usedRate = 出牌次数 / 手牌中该牌出现次数（同一张牌留手会重复计入可用）；胜率关联受局面（如残血才治疗）影响，不是因果。');
}

/* ------------------------- 2) 牌组对照（配对换边） ------------------------- */
function playDeckMatch(seed, deckYou, deckFoe) {
  const state = E.createDuel({ seed, deck: deckYou, foeDeck: deckFoe });
  const rngYou = AI.makeRng(seed * 7 + 11), rngFoe = AI.makeRng(seed * 13 + 17);
  let guard = 0;
  while (state.status !== 'over' && guard++ < 80) {
    if (state.status === 'programming') {
      const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you', opponentDeck: deckFoe });
      const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe', opponentDeck: deckYou });
      if (!y.length || !f.length) throw new Error('empty program in variant match');
      E.playTurn(state, y, f);
    } else if (state.status === 'resolved') E.advanceTurn(state);
  }
  if (state.status !== 'over') throw new Error('unfinished deck match');
  return state.winner;
}
function arenaVariant(name, deck, seeds, baseline) {
  let vw = 0, vl = 0, vd = 0, sw = 0, sl = 0, sd = 0;
  for (let s = 1; s <= seeds; s++) {
    const seed = 9000 + s;
    // 方向 A：变体执 you，标准执 foe
    let w = playDeckMatch(seed, deck, baseline);
    if (w === 'you') vw++; else if (w === 'foe') vl++; else vd++;
    // 方向 B：标准执 you，变体执 foe（同种子换边）
    w = playDeckMatch(seed, baseline, deck);
    if (w === 'foe') vw++; else if (w === 'you') vl++; else vd++;
  }
  const n = vw + vl + vd;
  const p = (vw + 0.5 * vd) / n;
  const se = Math.sqrt(p * (1 - p) / n);
  return { name, n, variantWins: vw, variantLosses: vl, draws: vd, winPct: +(100 * p).toFixed(1), sePct: +(100 * se).toFixed(1), net: vw - vl };
}
function arenaStudy(seeds) {
  const variants = [
    ['标准（对照）', STD],
    ['去掉穿甲弹→普通子弹', deckFrom({ ...STD_COUNTS, pierce: 0, shot: STD_COUNTS.shot + STD_COUNTS.pierce })],
    ['去掉分裂→普通子弹', deckFrom({ ...STD_COUNTS, split: 0, shot: STD_COUNTS.shot + STD_COUNTS.split })],
    ['去掉护盾→普通子弹', deckFrom({ ...STD_COUNTS, shield: 0, shot: STD_COUNTS.shot + STD_COUNTS.shield })],
    ['去掉治疗→普通子弹', deckFrom({ ...STD_COUNTS, heal: 0, shot: STD_COUNTS.shot + STD_COUNTS.heal })],
    ['只放普通子弹（20张）', deckFrom({ shot: 20 })],
    ['+3 分裂（-3 子弹）', deckFrom({ ...STD_COUNTS, shot: 4, split: 6 })],
    ['+3 护盾（-3 子弹）', deckFrom({ ...STD_COUNTS, shot: 4, shield: 6 })],
    ['+3 穿甲弹（-3 子弹）', deckFrom({ ...STD_COUNTS, shot: 4, pierce: 7 })],
    ['+3 治疗（-3 子弹）', deckFrom({ ...STD_COUNTS, shot: 4, heal: 6 })],
    ['多枪少花（子弹13）', deckFrom({ shot: 13, pierce: 2, split: 2, shield: 2, heal: 1 })]
  ];
  console.log('=== 牌组对照竞技场：每个变体 vs 标准牌组，配对换边，seeds=' + seeds + '（每变体 ' + (seeds * 2) + ' 局） ===');
  console.log('列含义：变体胜/负/平、变体得分率（平算半胜）、净胜；普通 AI 双方、术士难度。');
  const rows = [];
  for (const [name, deck] of variants) {
    const r = arenaVariant(name, deck, seeds, STD);
    rows.push({ 牌组: r.name, 局数: r.n, 胜: r.variantWins, 负: r.variantLosses, 平: r.draws, '胜率%': r.winPct, '±SE': r.sePct, 净胜: r.net });
  }
  console.table(rows);
}

if (MODE === 'usage' || MODE === 'all') usageStudy(MODE === 'all' ? 200 : N);
if (MODE === 'arena' || MODE === 'all') arenaStudy(MODE === 'all' && N === 100 ? 80 : N);
