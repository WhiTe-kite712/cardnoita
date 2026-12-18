'use strict';
/*
 * 1.0.2 调参假设实验（非游戏运行所需）。
 * 用法示例：
 *   node analysis/whatif.js split.cost 1 "+3 分裂" 80
 *   node analysis/whatif.js shield.cost 1 "+3 护盾" 80
 *   node analysis/whatif.js heal.gain 6 "+3 治疗" 80   （用 heal.heal 改治疗量）
 * 只修改本进程内的 E.CARDS 数值，然后让「变体牌组 vs 标准牌组」配对换边对战；
 * 输出变体胜率。对照：未改数值时 +3分裂=5.2%、+3护盾=32.3%、+3治疗=30.0%、只放普通子弹=99.5%。
 */
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'js', 'ai.js'));
const spec = process.argv[2] || '';
const val = Number(process.argv[3]);
const variantName = process.argv[4] || '+3 分裂';
const seeds = parseInt(process.argv[5] || '80', 10);
const TYPES = E.CARD_ORDER;

// 先按标准数值记录 deck 构成（数值修改不影响 id 列表）
const STD = E.STANDARD_DECK.slice();
function countsOf(deck) { const c = {}; for (const t of TYPES) c[t] = 0; for (const t of deck) c[t] = (c[t] || 0) + 1; return c; }
const C = countsOf(STD);
function deckFrom(c) { const out = []; for (const t of TYPES) for (let i = 0; i < (c[t] || 0); i++) out.push(t); return out; }

const variants = {
  '+3 分裂': deckFrom({ ...C, shot: C.shot - 3, split: C.split + 3 }),
  '+3 护盾': deckFrom({ ...C, shot: C.shot - 3, shield: C.shield + 3 }),
  '+3 治疗': deckFrom({ ...C, shot: C.shot - 3, heal: C.heal + 3 }),
  '+3 穿甲弹': deckFrom({ ...C, shot: C.shot - 3, pierce: C.pierce + 3 }),
  '只放普通子弹（20张）': deckFrom({ shot: 20 }),
  '去掉分裂→普通子弹': deckFrom({ ...C, split: 0, shot: C.shot + C.split }),
  '去掉护盾→普通子弹': deckFrom({ ...C, shield: 0, shot: C.shot + C.shield })
};
const deck = variants[variantName];
if (!deck) { console.error('未知变体：' + Object.keys(variants).join(' / ')); process.exit(2); }

if (spec) {
  const [cardId, field] = spec.split('.');
  if (!E.CARDS[cardId]) throw new Error('no card ' + cardId);
  E.CARDS[cardId][field] = val;
}
if (process.env.WHATIF_MODS) {
  // 额外的多项修改：WHATIF_MODS="shield.shieldGain=7,heal.heal=5"
  process.env.WHATIF_MODS.split(',').forEach(function (pair) {
    const [k, v] = pair.split('=');
    const [cardId, field] = k.split('.');
    E.CARDS[cardId][field] = Number(v);
  });
  console.log('额外修改：' + process.env.WHATIF_MODS);
}
console.log('修改：' + (spec || '无') + ' = ' + val + '；变体：' + variantName + '（' + seeds + ' seeds，配对换边）');

function playDeckMatch(seed, deckYou, deckFoe) {
  const state = E.createDuel({ seed, deck: deckYou, foeDeck: deckFoe });
  const rngYou = AI.makeRng(seed * 7 + 11), rngFoe = AI.makeRng(seed * 13 + 17);
  let guard = 0;
  while (state.status !== 'over' && guard++ < 80) {
    if (state.status === 'programming') {
      const y = AI.chooseProgram(state, 'normal', { rng: rngYou, side: 'you', opponentDeck: deckFoe });
      const f = AI.chooseProgram(state, 'normal', { rng: rngFoe, side: 'foe', opponentDeck: deckYou });
      if (!y.length || !f.length) throw new Error('empty program');
      E.playTurn(state, y, f);
    } else if (state.status === 'resolved') E.advanceTurn(state);
  }
  if (state.status !== 'over') throw new Error('unfinished');
  return state.winner;
}
let vw = 0, vl = 0, vd = 0, turnsSum = 0;
for (let s = 1; s <= seeds; s++) {
  const seed = 9000 + s;
  let w = playDeckMatch(seed, deck, STD);
  if (w === 'you') vw++; else if (w === 'foe') vl++; else vd++;
  w = playDeckMatch(seed, STD, deck);
  if (w === 'foe') vw++; else if (w === 'you') vl++; else vd++;
}
const n = vw + vl + vd, p = (vw + 0.5 * vd) / n;
console.log(JSON.stringify({ spec, val, variant: variantName, games: n, wins: vw, losses: vl, draws: vd, winPct: +(100 * p).toFixed(1) }));
