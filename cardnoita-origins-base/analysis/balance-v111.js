'use strict';
/*
 * 卡牌平衡与节奏分析（非游戏运行所需；以当前 engine/ai 版本为准）。
 * 用法：
 *   node analysis/balance-v111.js usage 200
 *   node analysis/balance-v111.js bias 400
 *   node analysis/balance-v111.js arena 80
 *
 * usage：normal vs normal 自对弈，统计每张牌的平均出牌数、起手在场率、即时法术选用与对局节奏。
 * bias ：标准牌组 vs 标准牌组，只改变座位与 RNG，估计先手/后手或决策顺序是否带来偏差。
 * arena：单轴改牌组 vs 标准牌组，配对换边（每 seed 两局），变体胜率（平算半胜）± 标准误。
 */
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const MODE = process.argv[2] || 'usage';
const N = parseInt(process.argv[3] || '200', 10);
const STD = E.STANDARD_DECK.slice();
const CARD_IDS = E.CARD_ORDER.slice();
const QUICK_IDS = E.QUICK_IDS.slice();

function addCounts(target, id, n) { target[id] = (target[id] || 0) + n; }
function countsOf(list) { const c = {}; for (const id of list) addCounts(c, id, 1); return c; }
function pretty(x) { return (Math.round(x * 10) / 10).toFixed(1); }

/* --------------------------- 1) usage / pacing --------------------------- */
function usageStudy(n) {
  const stats = {
    games: 0, turns: 0, minTurns: 999, maxTurns: 0, draws: 0, you: 0, foe: 0,
    deathmatchGames: 0, winnerReasons: {}, unfinished: 0,
    plays: {}, handCopies: {}, turnsWith: {}, quickPlays: {}, quickTurnsWith: {},
    passHalfturns: 0, emptyPrograms: 0, overflowDraws: 0,
    handAtStart: [], leftover: { you: [], foe: [] },
    leftoverByPhase: { develop: { you: [], foe: [] }, mature: { you: [], foe: [] }, deathmatch: { you: [], foe: [] } },
    statsTotals: { you: {}, foe: {} }
  };
  for (const id of CARD_IDS) { stats.plays[id] = 0; stats.handCopies[id] = 0; stats.turnsWith[id] = 0; stats.quickPlays[id] = 0; stats.quickTurnsWith[id] = 0; }
  const quickChoices = { memory: { total: 0, chosen: {} }, recall: { total: 0, chosen: {} } };
  const origResolve = E.resolveInstantChoice;
  E.resolveInstantChoice = function (state, side, index) {
    const res = origResolve.apply(this, arguments);
    if (quickChoices[res.card]) {
      quickChoices[res.card].total++;
      quickChoices[res.card].chosen[res.chosen] = (quickChoices[res.card].chosen[res.chosen] || 0) + 1;
    }
    return res;
  };

  for (let seed = 1; seed <= n; seed++) {
    const state = E.createDuel({ seed: 7000 + seed });
    const rngYou = AI.makeRng((7000 + seed) * 7 + 11);
    const rngFoe = AI.makeRng((7000 + seed) * 13 + 17);
    let guard = 0;
    while (state.status !== 'over' && guard++ < 80) {
      if (state.status === 'programming') {
        stats.overflowDraws += state.turnInfo.burned.you + state.turnInfo.burned.foe;
        // 起手可用：手牌里出现的张数（在 AI 释放即时法术之前记录）。
        const snapshot = {};
        for (const side of ['you', 'foe']) {
          const c = {};
          for (const h of state[side].hand) addCounts(c, h.card, 1);
          snapshot[side] = c;
          for (const id of CARD_IDS) {
            stats.handCopies[id] += c[id] || 0;
            if (c[id]) stats.turnsWith[id]++;
          }
        }
        const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you', opponentDeck: STD });
        const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe', opponentDeck: STD });
        const picks = { you: y, foe: f };
        for (const side of ['you', 'foe']) {
          for (const t of picks[side]) if (t && t.card) addCounts(stats.plays, t.card, 1);
          for (const p of state.turnInfo.instantPlays[side]) {
            if (QUICK_IDS.includes(p.card)) {
              addCounts(stats.quickPlays, p.card, 1);
              // 只要即时牌曾在起手，就记一次“有即时可用”的半回合（用于粗略使用率）。
            }
          }
          for (const id of QUICK_IDS) if (snapshot[side][id]) stats.quickTurnsWith[id]++;
          stats.handAtStart.push(state[side].hand.length);
          if (!picks[side].length) stats.emptyPrograms++;
          if (!picks[side].length && !state.turnInfo.instantPlays[side].length) stats.passHalfturns++;
        }
        E.playTurn(state, y, f);
        stats.turns += 1;
        for (const side of ['you', 'foe']) {
          stats.leftover[side].push(state[side].energy);
          stats.leftoverByPhase[state.phase][side].push(state[side].energy);
        }
      } else if (state.status === 'resolved') {
        E.advanceTurn(state);
      }
    }
    stats.games++;
    for (const side of ['you', 'foe']) {
      const st = state.stats[side];
      for (const k of Object.keys(st)) stats.statsTotals[side][k] = (stats.statsTotals[side][k] || 0) + st[k];
    }
    if (state.phase === 'deathmatch' || state.turn >= 11) stats.deathmatchGames++;
    if (state.status !== 'over') { stats.unfinished++; continue; }
    stats.minTurns = Math.min(stats.minTurns, state.turn);
    stats.maxTurns = Math.max(stats.maxTurns, state.turn);
    if (state.winner === 'you') stats.you++; else if (state.winner === 'foe') stats.foe++; else stats.draws++;
    stats.winnerReasons[state.winReason] = (stats.winnerReasons[state.winReason] || 0) + 1;
  }
  E.resolveInstantChoice = origResolve;

  const halfTurns = stats.turns * 2;
  console.log('=== Cardnoita v' + E.VERSION + ' 自对弈使用与节奏：normal vs normal，' + stats.games + ' 局 ===');
  console.log('结果（you:foe:draw） ' + stats.you + ':' + stats.foe + ':' + stats.draws + '；胜因 ' + JSON.stringify(stats.winnerReasons) + '；未结束 ' + stats.unfinished);
  console.log('回合数 平均 ' + (stats.turns / stats.games).toFixed(1) + '（' + stats.minTurns + '–' + stats.maxTurns + '）；进入死斗期 ' + stats.deathmatchGames + '/' + stats.games + ' 局。');
  console.log('半回合数 ' + halfTurns + '；完全空过（无魔杖牌且无即时法术） ' + stats.passHalfturns + ' 次；有即时法术但无魔杖牌 ' + (stats.emptyPrograms - stats.passHalfturns) + ' 次；溢出抽牌合计 ' + stats.overflowDraws + ' 张。');
  console.log('起手平均手牌 ' + (stats.handAtStart.reduce((a, b) => a + b, 0) / stats.handAtStart.length).toFixed(2));
  for (const side of ['you', 'foe']) {
    const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
    console.log(side + ' 平均回合结束剩余能量 ' + avg(stats.leftover[side]).toFixed(2) + '；平均造成生命伤害 ' + (stats.statsTotals[side].hpDamageDealt / stats.games).toFixed(2) + '；平均削盾 ' + (stats.statsTotals[side].shieldsBroken / stats.games).toFixed(2) + '；平均治疗 ' + (stats.statsTotals[side].healed / stats.games).toFixed(2) + '；平均出牌(含即时) ' + (stats.statsTotals[side].cardsPlayed / stats.games).toFixed(2));
  }
  console.log('\n按阶段：回合结束平均剩余能量（可用上限 − 实际花费）');
  for (const ph of ['develop', 'mature', 'deathmatch']) {
    const arr = stats.leftoverByPhase[ph];
    const all = arr.you.concat(arr.foe);
    if (!all.length) continue;
    const cap = E.PHASES.find(p => p.id === ph).energy;
    console.log(ph + '：样本 ' + all.length + ' 个半回合，平均剩余 ' + (all.reduce((a, b) => a + b, 0) / all.length).toFixed(2) + ' / 上限 ' + cap + '（平均花费 ' + (cap - all.reduce((a, b) => a + b, 0) / all.length).toFixed(2) + '）');
  }
  console.log('\n每张牌（双方合计 / 每局）：出牌数 | 起手出现次数/局 | 起手在场率(该牌出现在起手的半回合占比)');
  const rows = CARD_IDS.map(id => {
    const plays = (stats.plays[id] || 0) + (stats.quickPlays[id] || 0);
    return {
      card: E.CARDS[id].name,
      kind: E.CARDS[id].kindLabel,
      playsPerGame: +(plays / stats.games).toFixed(2),
      handCopiesPerGame: +(stats.handCopies[id] / stats.games).toFixed(2),
      presentTurnPct: +(100 * stats.turnsWith[id] / halfTurns).toFixed(1)
    };
  });
  console.table(rows);
  console.log('\n记忆 / 回流选牌结果：');
  for (const card of ['memory', 'recall']) {
    const q = quickChoices[card];
    const parts = Object.keys(q.chosen).sort((a, b) => q.chosen[b] - q.chosen[a]).map(k => E.CARDS[k].name + ' ' + q.chosen[k] + ' (' + (100 * q.chosen[k] / q.total).toFixed(0) + '%)');
    console.log((card === 'memory' ? '记忆' : '回流') + ' 共 ' + q.total + ' 次：' + parts.join('，'));
  }
}

/* --------------------------- 2) seat bias --------------------------- */
function playDeckMatch(seed, deckYou, deckFoe) {
  const state = E.createDuel({ seed, deck: deckYou, foeDeck: deckFoe });
  const rngYou = AI.makeRng(seed * 7 + 11), rngFoe = AI.makeRng(seed * 13 + 17);
  let guard = 0;
  while (state.status !== 'over' && guard++ < 80) {
    if (state.status === 'programming') {
      const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you', opponentDeck: deckFoe });
      const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe', opponentDeck: deckYou });
      E.playTurn(state, y, f);
    } else if (state.status === 'resolved') E.advanceTurn(state);
  }
  if (state.status !== 'over') throw new Error('unfinished deck match seed=' + seed);
  return state;
}
function biasStudy(n) {
  let you = 0, foe = 0, draw = 0, turns = 0;
  for (let s = 1; s <= n; s++) {
    const st = playDeckMatch(9000 + s, STD, STD);
    turns += st.turn;
    if (st.winner === 'you') you++; else if (st.winner === 'foe') foe++; else draw++;
  }
  const p = (you + 0.5 * draw) / n;
  const se = Math.sqrt(p * (1 - p) / n);
  console.log('=== 座位/顺序偏差：标准 vs 标准，normal，' + n + ' 局（v' + E.VERSION + '） ===');
  console.log('you ' + you + ' : foe ' + foe + ' : draw ' + draw + '；you 得分率 ' + (100 * p).toFixed(1) + '% ± ' + (100 * se).toFixed(1) + '%；平均回合 ' + (turns / n).toFixed(1));
}

/* --------------------------- 3) deck variant arena --------------------------- */
function makeVariant(name, removeIds, addIds, note) {
  const cards = STD.slice();
  for (const id of removeIds) {
    const i = cards.indexOf(id);
    if (i < 0) throw new Error('variant missing ' + id);
    cards.splice(i, 1);
  }
  cards.push(...addIds);
  const v = E.validateDeck(cards);
  if (!v.ok) throw new Error('invalid variant ' + name + ': ' + JSON.stringify(v.errors));
  return { name, cards, note: note || '' };
}
const ARENA1 = [
    makeVariant('无治疗（3 治疗→3 子弹）', ['heal', 'heal', 'heal'], ['shot', 'shot', 'shot']),
    makeVariant('无护盾（3 护盾→3 子弹）', ['shield', 'shield', 'shield'], ['shot', 'shot', 'shot']),
    makeVariant('无穿甲（4 穿甲→4 子弹）', ['pierce', 'pierce', 'pierce', 'pierce'], ['shot', 'shot', 'shot', 'shot']),
    makeVariant('无分裂（3 分裂→3 子弹）', ['split', 'split', 'split'], ['shot', 'shot', 'shot']),
    makeVariant('无即时法术（6→6 子弹）', ['scripture', 'scripture', 'meditate', 'memory', 'recall', 'respite'], ['shot', 'shot', 'shot', 'shot', 'shot', 'shot']),
    makeVariant('即时满编 10 张（移除4 子弹）', ['shot', 'shot', 'shot', 'shot'], ['meditate', 'memory', 'recall', 'respite'])
];
const ARENA2 = [
    makeVariant('无冥想（1 冥想→1 子弹）', ['meditate'], ['shot']),
    makeVariant('无经文（2 经文→2 子弹）', ['scripture', 'scripture'], ['shot', 'shot']),
    makeVariant('无记忆（1 记忆→1 子弹）', ['memory'], ['shot']),
    makeVariant('无回流（1 回流→1 子弹）', ['recall'], ['shot']),
    makeVariant('多带冥想（1 子弹→1 冥想）', ['shot'], ['meditate']),
    makeVariant('多带记忆（1 子弹→1 记忆）', ['shot'], ['memory']),
    makeVariant('多带回流（1 子弹→1 回流）', ['shot'], ['recall']),
    makeVariant('无喘息（1 喘息→1 子弹）', ['respite'], ['shot']),
    makeVariant('多带喘息（1 子弹→1 喘息）', ['shot'], ['respite'])
];
function arenaStudy(pairs, variants) {
  console.log('=== 改牌组对照竞技场（v' + E.VERSION + '）：变体 vs 标准，normal 双方，配对换边，pairs=' + pairs + '（每变体 ' + (pairs * 2) + ' 局） ===');
  const rows = [];
  for (const v of variants) {
    let w = 0, l = 0, d = 0, turns = 0;
    for (let s = 1; s <= pairs; s++) {
      const seed = 9500 + s;
      // A: 变体为 you；B: 变体为 foe（同 seed，消除座位与发牌顺序差）
      let st = playDeckMatch(seed, v.cards, STD);
      turns += st.turn;
      if (st.winner === 'you') w++; else if (st.winner === 'foe') l++; else d++;
      st = playDeckMatch(seed, STD, v.cards);
      turns += st.turn;
      if (st.winner === 'foe') w++; else if (st.winner === 'you') l++; else d++;
    }
    const n = pairs * 2;
    const p = (w + 0.5 * d) / n;
    const se = Math.sqrt(p * (1 - p) / n);
    rows.push({ 变体: v.name, 局数: n, 胜: w, 负: l, 平: d, '得分率%': +(100 * p).toFixed(1), '±SE': +(100 * se).toFixed(1), 净胜: w - l, 平均回合: +(turns / n).toFixed(1) });
  }
  console.table(rows);
  console.log('说明：得分率 = (胜 + 0.5×平) / 局数；±SE 为二项近似标准误；变体与标准均为 25 张，差异轴见变体名（即时满编会同时加倍四种即时法术）。');
}

if (MODE === 'usage') usageStudy(N);
else if (MODE === 'bias') biasStudy(N);
else if (MODE === 'arena') arenaStudy(N, ARENA1);
else if (MODE === 'arena2') arenaStudy(N, ARENA2);
else { console.log('用法：node analysis/balance-v111.js usage 200 | bias 400 | arena 80 | arena2 80'); process.exit(1); }
