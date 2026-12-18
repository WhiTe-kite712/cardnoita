/*
 * Cardnoita · 指令魔杖 — 对手 AI
 * 思路：
 *   1. 用束搜索枚举当前手牌能写出的合法程序（考虑能量、编程上限、分裂的 2 格支线）。
 *   2. 先按「对手木桩」的收益给程序打分（伤害、护盾、治疗、斩杀）。
 *   3. 普通/宗师难度再抽样若干「对手可能的手牌 → 可能写出的程序」，
 *      与每个候选程序做一次完整的时间轴对局模拟，选期望收益最高的一手。
 * v1.1.0：即时法术由 useInstants 在编程阶段直接从手牌释放；它们不进入束搜索的
 * 魔杖程序，但会真实改变能量、手牌、牌库与下回合抽牌数。AI 同样只用公开信息。
 * 所有决策只用公开信息：对手手牌数量与回收区，不读取对手手牌内容。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine.js'));
  } else {
    root.Cardnoita = root.Cardnoita || {};
    root.Cardnoita.ai = factory(root.Cardnoita.engine);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  var DIFFICULTIES = {
    easy: {
      key: 'easy', name: '学徒', en: 'APPRENTICE',
      tagline: '刚学会读指令的学徒，偶尔会写错一行。',
      beam: 56, topN: 40, samples: 0, pick: 'noisy'
    },
    normal: {
      key: 'normal', name: '术士', en: 'WARLOCK',
      tagline: '会计算护盾与穿透的术士，认真对待每一回合。',
      beam: 220, topN: 150, samples: 3, pick: 'best'
    },
    hard: {
      key: 'hard', name: '宗师', en: 'ARCHMAGE',
      tagline: '把你的每一种出牌都算进时间轴的宗师。',
      beam: 520, topN: 280, samples: 6, pick: 'best'
    }
  };

  function makeRng(seed) {
    var s = (seed == null ? (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) : seed) >>> 0;
    if (s === 0) s = 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function countsOf(handTypes) {
    var counts = {};
    for (var i = 0; i < handTypes.length; i++) counts[handTypes[i]] = (counts[handTypes[i]] || 0) + 1;
    return counts;
  }

  /** 给「记忆 / 回流」的候选牌做一个粗略的静态估值（牌库里只有卡牌 id，没有实例）。 */
  function quickCardValue(card) {
    var c = E.CARDS[card];
    if (!c) return 0;
    if (c.id === 'shot') return 5;
    if (c.id === 'pierce') return 4.2;
    if (c.id === 'shield') return 4.4;
    if (c.id === 'heal') return 4.8;
    if (c.id === 'split') return 3.6;
    if (c.quick) return 3.8;
    return 1;
  }

  function pickBestQuickOption(options) {
    var best = 0, bestValue = -Infinity;
    for (var i = 0; i < options.length; i++) {
      var v = quickCardValue(options[i]);
      if (v > bestValue) { bestValue = v; best = i; }
    }
    return best;
  }

  /**
   * 在编程阶段有节制地释放即时法术（直接修改 state[side]）。
   * 策略：优先经文 → 记忆 → 回流 → 冥想 → 喘息；每次至少为手中最便宜的魔杖牌保留能量，
   * 避免把能量全部花在过牌上却无牌可写。v1.1.1：冥想每回合最多用 1 张
   * （多次叠罚对 AI 不划算），用后按新版规则缩短本回合法杖、提高下回合手牌上限。
   * v1.1.3：喘息（0 耗、本回合能量 +2、法杖最后 1 格不可用）作为最后手段：
   * 只在能量不足以填满本回合剩余槽位、且罚后仍有至少 1 个可用槽时使用，每回合最多 1 张。
   * @returns {Array<{uid:string,card:string,chosen?:string}>} 已释放的即时法术记录
   */
  function useInstants(state, side, rng) {
    side = side === 'you' ? 'you' : 'foe';
    var s = state[side];
    var played = [];
    if (!s || state.status !== 'programming') return played;
    for (var guard = 0; guard < 48; guard++) {
      if (s.pendingInstant) break;
      var quick = s.hand.filter(function (h) { return E.isQuickCard(h); });
      if (!quick.length) break;
      var minWandCost = Infinity;
      s.hand.forEach(function (h) { if (!E.isQuickCard(h) && E.CARDS[h.card]) minWandCost = Math.min(minWandCost, E.CARDS[h.card].cost); });
      if (!isFinite(minWandCost)) minWandCost = 0;
      function affordable(h) {
        var d = E.CARDS[h.card];
        return d && d.quick && s.energy >= d.cost + minWandCost;
      }
      var pick = null;
      // 1) 经文：现在抽 2
      for (var i = 0; i < quick.length; i++) if (quick[i].card === 'scripture' && affordable(quick[i])) { pick = quick[i]; break; }
      // 2) 记忆：从牌库顶选 1（未选中的进回收区）
      if (!pick) for (var j = 0; j < quick.length; j++) if (quick[j].card === 'memory' && affordable(quick[j])) { pick = quick[j]; break; }
      // 3) 回流：从回收区最近 3 张选 1
      if (!pick) for (var k = 0; k < quick.length; k++) if (quick[k].card === 'recall' && affordable(quick[k])) { pick = quick[k]; break; }
      // 4) 冥想（v1.1.1 重做）：每回合最多 1 张；若本回合已用过（wandPenalty>0）则不再叠加。
      if (!pick) {
        for (var m = 0; m < quick.length; m++) {
          if (quick[m].card === 'meditate' && affordable(quick[m]) && !(s.wandPenalty > 0)) { pick = quick[m]; break; }
        }
      }
      // 5) 喘息：只在能量不足（< 当前有效长度）时用；失去最后 1 格换 +2 能量，每回合最多 1 张。
      if (!pick) {
        var capBeforeRespite = E.turnCapacity(state, side);
        if (capBeforeRespite - E.RESPITE_CAPACITY_PENALTY >= 1 && s.energy < capBeforeRespite && !(s.respitePenalty > 0)) {
          for (var rr = 0; rr < quick.length; rr++) {
            if (quick[rr].card === 'respite') { pick = quick[rr]; break; }
          }
        }
      }
      if (!pick) break;
      var res;
      try { res = E.castInstant(state, side, pick.uid); }
      catch (err) { break; }
      var log = { uid: pick.uid, card: pick.card };
      if (res.needsChoice) {
        var choice = pickBestQuickOption(res.options);
        var done = E.resolveInstantChoice(state, side, choice);
        log.chosen = done.chosen;
        log.choiceIndex = choice;
      }
      played.push(log);
    }
    return played;
  }

  /** 只用于束搜索剪枝的静态分：不依赖对手状态，粗略估计牌面价值。 */
  function staticScore(analysis, healValue) {
    var s = 0;
    for (var i = 0; i < analysis.events.length; i++) {
      var c = E.CARDS[analysis.events[i].card];
      if (!c) continue;
      if (c.kind === 'attack') s += c.power * (c.armorMult > 1 ? 1.6 : 1);
      else if (c.id === 'shield') s += c.shieldGain * 0.6;
      else if (c.id === 'heal') s += (healValue != null ? healValue : c.heal) * 0.9;
    }
    if (analysis.pendingBranchMissing > 0) s += 12 * analysis.pendingBranchMissing; // 未填的支线还值好牌
    return s;
  }

  /**
   * 束搜索：给出一组手牌（卡牌 id 数组）能写出的所有「完整且合法」的程序。
   * @returns {Array<{seq:string[], analysis:object, staticScore:number, key:string}>}
   */
  function generatePrograms(handTypes, energy, capacity, beamWidth, healValue) {
    handTypes = (handTypes || []).filter(function (t) { return !E.isQuickCard(t); });
    var counts = countsOf(handTypes);
    var types = Object.keys(counts);
    var opts = { capacity: capacity, energy: energy, allowPartialBranch: true };
    var complete = [];
    var beam = [{ seq: [], remain: counts }];
    var total = handTypes.length;

    for (var depth = 0; depth < total && beam.length; depth++) {
      var next = [];
      for (var b = 0; b < beam.length; b++) {
        var node = beam[b];
        for (var t = 0; t < types.length; t++) {
          var type = types[t];
          if ((node.remain[type] || 0) <= 0) continue;
          var seq = node.seq.concat([type]);
          var a = E.analyzeProgram(seq, opts);
          if (!a.prefixOk) continue;
          var remain = {};
          for (var k in node.remain) remain[k] = node.remain[k];
          remain[type] -= 1;
          var child = { seq: seq, remain: remain, analysis: a, staticScore: staticScore(a, healValue), key: seq.join(',') };
          if (a.ok) complete.push(child);
          next.push(child);
        }
      }
      next.sort(function (x, y) {
        return (y.staticScore - x.staticScore) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0);
      });
      if (next.length > beamWidth) next.length = beamWidth;
      beam = next;
    }
    return complete;
  }

  function soloScore(state, side, preview) {
    // preview.hpDamage / shieldDamage 是「对对手」的伤害
    var s = preview.hpDamage * 1.0 + preview.shieldDamage * 0.6 + preview.shieldGain * 0.55 + preview.heal * 0.85;
    if (preview.lethal) s += 500 + (state.maxHp - (side === 'foe' ? state.you.hp : state.foe.hp)) * 0.2;
    return s;
  }

  function evaluationScore(state, side, seq) {
    var p = E.previewSolo(state, seq, side);
    return soloScore(state, side, p);
  }

  function sampleHand(pool, size, rng) {
    var arr = pool.slice();
    var out = [];
    for (var i = 0; i < size && arr.length; i++) {
      var j = Math.floor(rng() * arr.length);
      out.push(arr[j]);
      arr.splice(j, 1);
    }
    return out;
  }

  /** 对手可能的牌池：先扣掉公开的回收区，再从剩余牌里抽手牌。 */
  function opponentPool(state, oppSide, deckGuess) {
    var pool = (deckGuess && deckGuess.length ? deckGuess : E.STANDARD_DECK).slice();
    var discard = state[oppSide].discard || [];
    var burned = (state[oppSide].burned || []).map(function (b) { return typeof b === 'string' ? b : b.card; });
    var removed = discard.concat(burned);
    for (var i = 0; i < removed.length; i++) {
      var idx = pool.indexOf(removed[i]);
      if (idx >= 0) pool.splice(idx, 1);
    }
    return pool;
  }

  /** 用较低宽度的束搜索模拟对手：拿到某手牌时会写出什么。 */
  function buildOpponentModels(state, count, rng, beamWidth, oppSide, opponentDeck) {
    oppSide = oppSide === 'foe' ? 'foe' : 'you';
    var phase = E.phaseForTurn(state.turn);
    var models = [];
    var seen = {};
    var handCount = state[oppSide].hand.length;
    var pool = opponentPool(state, oppSide, opponentDeck);
    for (var trial = 0; trial < count * 3 && models.length < count; trial++) {
      var hand = sampleHand(pool, Math.min(handCount, pool.length), rng);
      if (hand.length < handCount) hand = hand.concat(sampleHand(opponentDeck && opponentDeck.length ? opponentDeck : E.STANDARD_DECK, handCount - hand.length, rng));
    var progs = generatePrograms(hand, phase.energy, E.turnCapacity(state, oppSide), beamWidth);
      if (!progs.length) continue;
      var best = null, bestScore = -Infinity;
      for (var i = 0; i < progs.length; i++) {
        var sc = evaluationScore(state, oppSide, progs[i].seq);
        if (sc > bestScore) { bestScore = sc; best = progs[i]; }
      }
      if (!best) continue;
      var key = best.key;
      if (seen[key]) continue;
      seen[key] = true;
      models.push({ seq: best.seq, analysis: best.analysis, score: bestScore });
    }
    return models;
  }

  /** 从 side 的视角评估一局模拟结果。 */
  function duelUtility(state, res, side) {
    side = side === 'foe' ? 'foe' : 'you';
    var other = side === 'you' ? 'foe' : 'you';
    var f = res.final;
    if (res.winner === side) return 100 + f[side].hp + f[side].shield * 0.3;
    if (res.winner === 'draw') return 0;
    if (res.winner) return -100 + f[other].hp + f[other].shield * 0.3;
    var mine = f[side].hp + f[side].shield * 0.6;
    var theirs = f[other].hp + f[other].shield * 0.6;
    return mine - theirs;
  }

  /** 把卡牌 id 序列映射回真实手牌对象（按出现次序取尚未使用的同名牌）。 */
  function toHandTokens(hand, seq) {
    var used = {};
    var tokens = [];
    for (var i = 0; i < seq.length; i++) {
      var pick = null;
      for (var j = 0; j < hand.length; j++) {
        var h = hand[j];
        if (h.card !== seq[i] || used[h.uid]) continue;
        if (seq[i] !== 'heal') { pick = h; break; }
        // 治疗牌各有成长值：优先使用治疗量最高的；同值则优先即将烧毁（持有更久）的。
        if (!pick || E.healAmountOf(h) > E.healAmountOf(pick) ||
            (E.healAmountOf(h) === E.healAmountOf(pick) && E.healHeldTurnsOf(h) > E.healHeldTurnsOf(pick))) pick = h;
      }
      if (!pick) return null;
      used[pick.uid] = true;
      tokens.push(pick);
    }
    return tokens;
  }

  /** 兜底：深度优先找任意一个合法完整程序（极少数极端手牌下使用）。 */
  function findAnyLegal(handTypes, energy, capacity) {
    handTypes = (handTypes || []).filter(function (t) { return !E.isQuickCard(t); });
    var counts = countsOf(handTypes);
    var types = Object.keys(counts);
    var opts = { capacity: capacity, energy: energy, allowPartialBranch: true };
    var total = handTypes.length;
    var answer = null;
    function dfs(seq) {
      if (answer) return true;
      if (seq.length) {
        var a = E.analyzeProgram(seq, opts);
        if (a.ok) { answer = seq.slice(); return true; }
        if (!a.prefixOk) return false;
      }
      if (seq.length >= total) return false;
      for (var i = 0; i < types.length; i++) {
        var t = types[i];
        if (counts[t] <= 0) continue;
        counts[t] -= 1;
        seq.push(t);
        var found = dfs(seq);
        seq.pop();
        counts[t] += 1;
        if (found) return true;
      }
      return false;
    }
    dfs([]);
    return answer;
  }

  /**
   * 为一方选择这一回合要写进魔杖的程序（正式对局里是 state.foe）。
   * v1.1.0 起会先在 state[side] 上释放即时法术（useInstants），再为剩余的魔杖牌
   * 选择程序；因此会真实修改该方的能量、手牌与牌库，返回的只是魔杖令牌。
   * 若释放即时法术后再没有可写的魔杖牌，返回 []（合法空过）。
   * @param {object} state 当前对局状态（必须是 programming 阶段）
   * @param {'easy'|'normal'|'hard'} [difficulty]
   * @param {{rng?:Function, side?:'you'|'foe'}} [opts]
   * @returns {Array<{uid:string, card:string}>} 手牌对象数组
   */
  function chooseProgram(state, difficulty, opts) {
    opts = opts || {};
    var diff = DIFFICULTIES[difficulty] || DIFFICULTIES.normal;
    var rng = opts.rng || Math.random;
    var side = opts.side === 'you' ? 'you' : 'foe';
    var oppSide = side === 'you' ? 'foe' : 'you';
    var quickPlays = useInstants(state, side, rng);
    var hand = state[side].hand;
    var phase = E.phaseForTurn(state.turn);
    var energy = state[side].energy;
    var capacity = E.turnCapacity(state, side);
    var handTypes = hand.filter(function (h) { return !E.isQuickCard(h); }).map(function (h) { return h.card; });
    var healSum = 0, healCount = 0;
    hand.forEach(function (h) { if (h.card === 'heal') { healSum += E.healAmountOf(h); healCount += 1; } });
    var averageHeal = healCount ? healSum / healCount : E.CARDS.heal.heal;

    var candidates = generatePrograms(handTypes, energy, capacity, diff.beam, averageHeal);
    if (!candidates.length) {
      var fallback = findAnyLegal(handTypes, energy, capacity);
      if (!fallback) return [];
      var fbTokens = toHandTokens(hand, fallback);
      return fbTokens || [];
    }

    // 把类型序列映射回真实手牌实例（保留治疗牌的当前成长值），再做单人木桩评分。
    for (var i = 0; i < candidates.length; i++) {
      candidates[i].tokens = toHandTokens(hand, candidates[i].seq);
      candidates[i].solo = candidates[i].tokens ? evaluationScore(state, side, candidates[i].tokens) : -Infinity;
    }
    candidates.sort(function (a, b) { return (b.solo - a.solo) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });

    var pool = candidates.slice(0, Math.max(1, Math.min(diff.topN, candidates.length)));
    var scored = [];

    if (diff.samples > 0) {
      var models = buildOpponentModels(state, diff.samples, rng, 60, oppSide, opts.opponentDeck || null);
      if (models.length) {
        for (var c = 0; c < pool.length; c++) {
          var cand = pool[c];
          var total = 0;
          for (var m = 0; m < models.length; m++) {
            var youSeq = side === 'you' ? cand.tokens : models[m].seq;
            var foeSeq = side === 'you' ? models[m].seq : cand.tokens;
            var res = E.resolveDuel(state, youSeq, foeSeq);
            total += duelUtility(state, res, side);
          }
          cand.match = total / models.length;
          cand.total = cand.match + cand.solo * 0.002 + (rng() - 0.5) * 0.01;
          scored.push(cand);
        }
      }
    }
    if (!scored.length) {
      // 学徒难度，或没有采样到对手模型：只在单人评分上做带噪声的有限理性选择
      scored = pool.map(function (cand) {
        cand.total = cand.solo + (rng() - 0.5) * 4;
        return cand;
      });
    }
    scored.sort(function (a, b) { return (b.total - a.total) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });

    var chosen;
    if (diff.pick === 'noisy') {
      // 学徒：在前几名里带权重随机，偶尔错过最优解（但不会选到离谱的牌）
      var k = Math.min(4, scored.length);
      var weights = [];
      var wsum = 0;
      for (var w = 0; w < k; w++) { var ww = Math.pow(0.55, w); weights.push(ww); wsum += ww; }
      var r = rng() * wsum, acc = 0, idx = 0;
      for (var q = 0; q < k; q++) { acc += weights[q]; if (r <= acc) { idx = q; break; } }
      chosen = scored[idx];
    } else {
      chosen = scored[0];
    }
    return chosen.tokens || toHandTokens(hand, chosen.seq) || [];
  }

  return {
    DIFFICULTIES: DIFFICULTIES,
    chooseProgram: chooseProgram,
    generatePrograms: generatePrograms,
    makeRng: makeRng,
    findAnyLegal: findAnyLegal,
    duelUtility: duelUtility,
    useInstants: useInstants
  };
});
