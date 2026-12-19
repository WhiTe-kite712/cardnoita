/*
 * Cardnoita · 指令魔杖 — v1.1.5 规则引擎
 * 纯 JavaScript，无依赖：浏览器里挂到 window.Cardnoita.engine，Node 里 module.exports。
 *
 * v1.1.1 编程模型（可编辑序列，等待指令占槽并消耗 1 个时点；允许空过）：
 *   cell = { type:'card', uid, card }              主指令（占 1 个编程槽）
 *        | { type:'gap' }                          等待（内部仍名为 gap：占 1 个槽，使主时间 +1，本时点不结算）
 *        | { type:'split', uid, card:'split',
 *            branch:[token|null, token|null],     支线 2 格（可为空位）
 *            closed:boolean }                     是否已「提前结算支线」
 *   「分裂」是瞬发法术（速度 0）；开启支线，不占主指令槽，不推进主时间轴。
 *   读取时把 Board 压平成扁平令牌序列：普通主牌 → 令牌；等待 → null；
 *   分裂 → [分裂令牌, 支线第1格(或 null), 支线第2格(或 null)]。
 *   时刻(tick)：主指令结算时刻从 t1 起 = 之前主指令与自身的速度之和；
 *   分裂的瞬发事件落在当前主时间（可能是 t0、也可能与上一张主牌同刻），
 *   支线第 j 张在其开启点 base 之后累加自身速度。
 *   治疗牌在当前基础版：每回合结束时，仍停留在手牌中的治疗各自治疗量永久 +1
 *   （单卡独立、不互通）；已成长的治疗离手时保留治疗量，healAmount > 6 时该卡永久烧毁。
 * v1.1.0：新增「即时法术」（kind:'quick'）。它不能写入魔杖，而是在编程阶段
 *   直接由手牌释放（castInstant）：经文抽 2；冥想令下回合抽牌数改为 4；
 *   记忆从牌库顶 3 张选 1；回流从回收区最近 3 张选 1。后两者会挂起一个
 *   pendingInstant，由 resolveInstantChoice 完成选择；它不占编程槽、不推进时间轴。
 * v1.1.1：冥想重做——下回合手牌上限 +2/+3/+4（按下回合阶段），并抽牌至该上限；
 *   本回合法杖长度 −1/−2/−3（按当前阶段）；多次冥想可叠加。阶段编程上限改为
 *   2/4/6。所有旧「空指令」现在都是「等待」：占 1 槽、不耗能，推进主时间 1 并
 *   在该时点留下无效果的等待事件；支线里的无牌空位仍只是空位，不耗时。
 * v1.1.2：基础手牌上限 = 该阶段魔杖长度上限（不含冥想惩罚）+ 2，即 4 / 6 / 8；
 *   冥想的下回合手牌上限加成仍在该基础上叠加。手牌上限不再固定为 8。
 * v1.1.3：全部 10 张卡牌设为「根源卡」，法力消耗固定为 1（喘息卡面明示 0 消耗，
 *   作为特例）；能量上限改为魔杖基础长度 +2（不计冥想）= 4 / 6 / 8。新增即时法术
 *   「喘息」：本回合能量 +2，但本回合法杖最后一个时点无法编译（有效法杖长度 −1）。
 * v1.1.4 补丁：喘息额外抽 1 张牌；分裂的支线牌能耗 −1（最低 0）；穿甲弹击碎护盾时
 *   溢出生命伤害改为除以 3 向上取整；能量上限改为法杖基础长度 +1（死斗期 +2）= 3 / 5 / 8。
 * v1.1.5：同一时点穿甲弹绝对优先攻击护盾（先于所有普通攻击；多张穿甲弹之间仍按时间轴顺序）。
 * 基础版补丁（2026-12-19）：侧边状态新增 staged（魔杖暂存 uid），actualHandCount 不计暂存牌；
 *   drawOne 与 hasAnyLegalProgram 只看真正手牌；牌组必须正好满配 25 张。取消施法时满手进回收区
 *   由 app.js 的 syncWandStaging 处理（引擎维持原 hand 数组以便 playTurn）。
 * 基础版补丁后续：同刻所有穿甲弹优先于普通攻击分配护盾（多张穿甲弹均触发 ×3），
 *   带盾触发 ×3 的溢出伤害 ÷2↑（不再 ÷3；无盾仍 3 点）；
 *   护盾同刻每张使受到的非穿甲弹伤害 −2；手牌中的治疗在回合结束时单卡永久 +1，
 *   离手保留，> 6 的单卡永久烧毁。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Cardnoita = root.Cardnoita || {};
  root.Cardnoita.engine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.1.5';
  var HAND_LIMIT = 8;           // 旧的固定上限（等于死斗期基础手牌上限）；v1.1.2 起仅作兼容导出
  var HAND_LIMIT_OFFSET = 2;    // v1.1.2：基础手牌上限 = 该阶段基础上限 + 2（不计算冥想惩罚）
  var DUEL_DISTANCE = 6; // 决斗场中双方相距的格数
  var MAX_HP = 40;
  var CARD_ORDER = ['shot', 'pierce', 'split', 'shield', 'heal', 'scripture', 'meditate', 'memory', 'recall', 'respite'];
  var QUICK_IDS = ['scripture', 'meditate', 'memory', 'recall', 'respite'];
  var HEAL_BURN_AFTER = 3; // 旧版按持有回合数烧毁；基础版补丁改为治疗量上限判定
  var HEAL_AMOUNT_LIMIT = 6; // 治疗量 > 6（即到 7）时永久烧毁
  var SHIELD_NONPIERCE_REDUCTION = 2; // 同一时点每张护盾使受到的非穿甲弹伤害 −2
  var PIERCE_OVERFLOW_DIVISOR = 2; // 基础版补丁后续：穿甲弹带盾触发的溢出伤害 ÷2↑
  var DECK_LIMIT = 25;
  var QUICK_LIMIT = 10;        // 卡组中所有即时法术合计上限
  var QUICK_COPY_LIMIT = 2;    // 单种即时法术在卡组中上限
  var DECK_SLOT_LIMIT = 5;     // 最多保存的卡组数量（界面卡组槽位）
  var MEDITATE_HAND_BONUS = [2, 3, 4];   // 发育 / 成熟 / 死斗：下回合手牌上限加成（按下回合阶段）
  var MEDITATE_WAND_PENALTY = [1, 2, 3]; // 发育 / 成熟 / 死斗：本回合法杖长度缩减（按当前阶段）
  var ROOT_CARD_COST = 1;                // v1.1.3：根源卡的固定法力消耗（除卡面明示 0 消耗的喘息）
  var RESPITE_ENERGY_GAIN = 2;           // 喘息：本回合额外获得 2 点能量
  var RESPITE_CAPACITY_PENALTY = 1;      // 喘息：本回合最后一个时点无法编译（有效法杖长度 −1）
  var BRANCH_ENERGY_DISCOUNT = 1;        // v1.1.4：分裂的支线牌能耗 −1（最低 0）
  var ENERGY_LIMIT_OFFSET = 1;           // v1.1.4：通常能量上限 = 魔杖基础长度 +1
  var DEATHMATCH_ENERGY_OFFSET = 2;      // v1.1.4：死斗期能量上限 = 魔杖基础长度 +2

  /** 等待：不是卡组里的卡牌，是填充编程槽的内置指令（0 费、速度 1、本时点不结算）。 */
  var WAIT_INSTRUCTION = {
    id: 'wait', name: '等待', en: 'WAIT', kind: 'wait', kindLabel: '等待指令',
    glyph: '…', cost: 0, speed: 1, power: 0, range: 0, spread: 0,
    armorMult: 1, shieldGain: 0, heal: 0,
    desc: '跳过本时点，不进行结算。等待占 1 个编程槽，不耗能；主时间照常前进 1。',
    flavor: 'wait(); // 时点照常流逝，只是不结算',
    accent: '#9aa7bf'
  };

  /* ------------------------------------------------------------------ *
   * 卡牌数据（v1.1.0）
   * 设计稿指定的数值：普通子弹 5 伤害；穿甲弹 3 伤害、对有护甲目标 ×3；
   * 护盾 +7；治疗基础 4 且留手成长、连续 3 回合未打出烧毁；分裂开启长度 2 的支线。
   * v1.0.1：分裂改为瞬发法术（施法速度 0）；v1.0.2：分裂暂不修改，护盾 6→7。
   * 设计稿未指定的数值（v1.0.0 已裁定，后续沿用）：能量消耗、射程、扩散、
   * 生命上限、牌组构成。
   * v1.1.0 的新增卡牌设计稿也没有给能耗：四张即时法术统一裁定为 1 点能量。
   * 它们「即时」但不是「瞬发法术」：kind:'quick'，不能写入魔杖，直接从手牌释放。
   * ------------------------------------------------------------------ */
  var CARDS = {
    shot: {
      id: 'shot', name: '普通子弹', en: 'PULSE', kind: 'attack', kindLabel: '攻击',
      glyph: '✦', cost: 1, speed: 1, power: 5, range: 8, spread: 1,
      armorMult: 1, shieldGain: 0, heal: 0,
      desc: '造成 5 点伤害。',
      flavor: 'println!("hello, world"); // 最朴素的一行输出',
      accent: '#f3b955'
    },
    pierce: {
      id: 'pierce', name: '穿甲弹', en: 'PIERCE', kind: 'attack', kindLabel: '攻击',
      glyph: '➤', cost: 1, speed: 1, power: 3, range: 6, spread: 0,
      armorMult: 3, shieldGain: 0, heal: 0, pierceOverflowDivisor: PIERCE_OVERFLOW_DIVISOR,
      desc: '造成 3 点伤害。若目标拥有护盾，本次伤害 ×3（9 点）；同一时点穿甲弹优先于普通攻击分配护盾；带盾触发的溢出伤害 ÷2 并向上取整后计入生命（无盾时仍为 3）。',
      flavor: 'if (target.armor > 0) damage *= 3; // 专破护甲',
      accent: '#ff7a7a'
    },
    split: {
      id: 'split', name: '分裂', en: 'FORK', kind: 'instant', kindLabel: '瞬发法术',
      glyph: '⑂', cost: 1, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, branchLength: 2,
      desc: '瞬发：不耗时。在当前位置开启 2 格并行支线，不占主指令槽；支线内卡牌的能耗 −1（最低 0，当前根源卡均为 1 费，因此支线牌实际 0 费）。',
      flavor: 'fork(); // instant · 不计时间',
      accent: '#b690ff'
    },
    shield: {
      id: 'shield', name: '护盾', en: 'AEGIS', kind: 'defense', kindLabel: '防御',
      glyph: '⬡', cost: 1, speed: 1, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 7, heal: 0,
      desc: '获得 7 点护盾，持续到被伤害耗尽。同一时点，每张护盾使自身受到的非穿甲弹伤害 −2（可叠加，最低 0）。',
      flavor: 'ward += 7; // 最便宜的安全感',
      accent: '#5bd3f2'
    },
    heal: {
      id: 'heal', name: '治疗', en: 'MEND', kind: 'support', kindLabel: '恢复',
      glyph: '✚', cost: 1, speed: 1, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 4,
      desc: '恢复当前治疗量（基础 4），不超过生命上限。回合结束时治疗量永久 +1；治疗量大于 6 时永久烧毁并移出本局。',
      flavor: 'hp = min(hp + healAmount, maxHp); // 每回合永久成长，别让它超过 6',
      accent: '#7ee08b'
    },
    scripture: {
      id: 'scripture', name: '经文', en: 'SCRIPTURE', kind: 'quick', kindLabel: '即时法术',
      glyph: '≡', cost: 1, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, quick: true,
      desc: '即时：抽 2 张牌。直接在编程阶段从手牌释放，不占魔杖槽位。',
      brief: '抽 2 张牌。',
      flavor: 'draw(2); // 不经过魔杖，立刻读出下两行',
      accent: '#f0c674'
    },
    meditate: {
      id: 'meditate', name: '冥想', en: 'MEDITATE', kind: 'quick', kindLabel: '即时法术',
      glyph: '◉', cost: 1, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, quick: true,
      desc: '即时：下回合手牌上限 +2/+3/+4（按下回合阶段），并抽牌至该手牌上限；本回合法杖长度 −1/−2/−3（按当前阶段），法杖后方对应槽位无法使用。直接在编程阶段释放，不占魔杖槽位。',
      brief: '下回合手牌上限提高，并补抽至该上限；本回合法杖变短。',
      flavor: 'nextTurn.handLimit += 2|3|4; thisTurn.capacity -= 1|2|3;',
      accent: '#9fb8ff'
    },
    memory: {
      id: 'memory', name: '记忆', en: 'MEMORY', kind: 'quick', kindLabel: '即时法术',
      glyph: '❐', cost: 1, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, quick: true,
      desc: '即时：从牌库顶至多 3 张牌中选择 1 张加入手牌，其余放入回收区。直接在编程阶段释放，不占魔杖槽位。',
      brief: '牌库顶至多 3 张，选 1 张。',
      flavor: 'pick(deck.top(3)); // 只留下一段记忆',
      accent: '#67d6c4'
    },
    recall: {
      id: 'recall', name: '回流', en: 'RECALL', kind: 'quick', kindLabel: '即时法术',
      glyph: '↩', cost: 1, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, quick: true,
      desc: '即时：从回收区最近的至多 3 张牌中选择 1 张加入手牌，其余放回回收区。直接在编程阶段释放，不占魔杖槽位。',
      brief: '回收区最近至多 3 张，选 1 张。',
      flavor: 'recover(discard.top(3)); // 回收，也是一种记忆',
      accent: '#ff9fbc'
    },
    respite: {
      id: 'respite', name: '喘息', en: 'RESPITE', kind: 'quick', kindLabel: '即时法术',
      glyph: '≈', cost: 0, speed: 0, power: 0, range: 0, spread: 0,
      armorMult: 1, shieldGain: 0, heal: 0, quick: true,
      desc: '即时（卡面特例：0 消耗）：抽 1 张牌，本回合能量额外 +2，并令本回合编译长度 −1（有效法杖长度 −1）。直接在编程阶段释放，不占魔杖槽位。',
      brief: '抽 1 张牌；本回合能量 +2；法杖最后 1 格不可用。',
      flavor: 'draw(1); energy += 2; capacity -= 1; // 喘口气，但来不及写完最后一行',
      accent: '#9de3c0'
    }
  };

  // v1.1.3：全部 10 张卡牌都是「根源卡」，法力消耗固定为 1（喘息卡面明示 0 消耗，按特例处理）。
  Object.keys(CARDS).forEach(function (id) {
    CARDS[id].root = true;
    CARDS[id].rootCard = true;
  });

  var STANDARD_DECK = [
    'shot', 'shot', 'shot', 'shot', 'shot', 'shot',
    'pierce', 'pierce', 'pierce', 'pierce',
    'split', 'split', 'split',
    'shield', 'shield', 'shield',
    'heal', 'heal', 'heal',
    'scripture', 'scripture', 'meditate', 'memory', 'recall', 'respite'
  ];

  /** 读取一张治疗牌的当前治疗量；旧手牌对象缺省时回退到卡面基础值 4。 */
  function healAmountOf(entry) {
    if (!entry) return 0;
    var card = typeof entry === 'string' ? entry : entry.card;
    if (card !== 'heal') return 0;
    if (typeof entry === 'object' && entry.healAmount != null) return Math.max(0, entry.healAmount);
    return CARDS.heal.heal;
  }

  /** 牌库 / 回收区里可能是卡牌 id 字符串，也可能是带治疗量的治疗牌对象。 */
  function cardIdOf(entry) {
    return typeof entry === 'string' ? entry : (entry && entry.card);
  }

  /**
   * 治疗的成长是单卡永久的：打出的治疗若已成长（治疗量 ≠ 基础 4），
   * 进入回收区时保留为一个简化对象；基础 4 点仍存字符串「heal」以保持兼容。
   */
  function discardEntryForCard(entry) {
    var id = cardIdOf(entry);
    if (id === 'heal') {
      var amount = healAmountOf(entry);
      if (amount !== CARDS.heal.heal) {
        return { card: 'heal', healAmount: amount, heldTurns: Math.max(0, amount - CARDS.heal.heal) };
      }
    }
    return id;
  }

  /** 治疗牌已连续持有（未打出）的回合数；刚抽到时为 0。 */
  function healHeldTurnsOf(entry) {
    if (!entry || entry.card !== 'heal') return 0;
    return entry.heldTurns != null ? entry.heldTurns : 0;
  }

  /** 即时法术：kind:'quick'，只能在编程阶段直接从手牌释放，不能写进魔杖。 */
  function isQuickCard(cardOrId) {
    var id = typeof cardOrId === 'string' ? cardOrId : (cardOrId && cardOrId.card);
    return !!(id && CARDS[id] && CARDS[id].quick === true);
  }

  /**
   * 魔杖暂存：side.staged 是当前已装填在魔杖 / 支线中的手牌 uid 列表。
   * 这些牌仍保存在 side.hand 数组里（便于确认回合时沿用原有结算流程），
   * 但逻辑上「不计入手牌」——抽牌上限、手牌数量与 AI 的对手手牌估计都要减去它们。
   */
  function isStaged(s, uid) {
    return !!(s && Array.isArray(s.staged) && s.staged.indexOf(uid) >= 0);
  }

  function actualHandCount(s) {
    if (!s || !Array.isArray(s.hand)) return 0;
    if (!Array.isArray(s.staged) || !s.staged.length) return s.hand.length;
    var set = {};
    s.staged.forEach(function (uid) { set[uid] = true; });
    var n = 0;
    s.hand.forEach(function (h) { if (!set[h.uid]) n++; });
    return n;
  }

  /** v1.1.4：卡牌实际能耗。支线内卡牌能耗 −1（最低 0）；即时法术不装填支线，不受此函数影响。 */
  function cardEnergyCost(cardOrId, inBranch) {
    var id = typeof cardOrId === 'string' ? cardOrId : (cardOrId && cardOrId.card);
    var def = CARDS[id];
    if (!def) return 0;
    return Math.max(0, def.cost - (inBranch ? BRANCH_ENERGY_DISCOUNT : 0));
  }

  /**
   * 校验一套用于卡组构筑/出战的牌库。
   * v1.1.0 限制：牌库 1–25 张；即时法术合计 ≤10；单种即时法术 ≤2。
   * @returns {{ok:boolean,count:number,quickCount:number,quickCounts:Object,errors:Array<{code:string,message:string}>}}
   */
  function validateDeck(cards) {
    var list = Array.isArray(cards) ? cards : [];
    var errors = [];
    var quickCount = 0;
    var quickCounts = {};
    var counts = {};
    list.forEach(function (c) {
      var id = typeof c === 'string' ? c : (c && c.card);
      counts[id] = (counts[id] || 0) + 1;
    });
    QUICK_IDS.forEach(function (id) {
      if (counts[id]) quickCounts[id] = counts[id];
    });
    if (list.length === 0) errors.push({ code: 'EMPTY', message: '牌组必须满配 ' + DECK_LIMIT + ' 张，当前 0 张' });
    else if (list.length < DECK_LIMIT) errors.push({ code: 'DECK_SIZE', message: '牌组必须满配 ' + DECK_LIMIT + ' 张，当前 ' + list.length + ' 张' });
    else if (list.length > DECK_LIMIT) errors.push({ code: 'DECK_LIMIT', message: '牌组必须满配 ' + DECK_LIMIT + ' 张，当前 ' + list.length + ' 张（超出上限）' });
    Object.keys(counts).forEach(function (id) {
      if (!CARDS[id]) errors.push({ code: 'UNKNOWN', message: '未知的卡牌：' + id });
      else if (CARDS[id].quick) quickCount += counts[id];
    });
    if (quickCount > QUICK_LIMIT) errors.push({ code: 'QUICK_LIMIT', message: '即时法术合计不超过 ' + QUICK_LIMIT + ' 张，当前 ' + quickCount + ' 张' });
    QUICK_IDS.forEach(function (id) {
      if ((counts[id] || 0) > QUICK_COPY_LIMIT) errors.push({ code: 'QUICK_COPIES', message: CARDS[id].name + ' 最多携带 ' + QUICK_COPY_LIMIT + ' 张' });
    });
    return { ok: errors.length === 0, count: list.length, quickCount: quickCount, quickCounts: quickCounts, errors: errors };
  }

  var PHASES = [
    {
      id: 'develop', name: '发育期', en: 'DEVELOP', range: '1–3 回合',
      from: 1, to: 3, capacity: 2, energy: 3, draw: 2, erosion: 0,
      blurb: '魔杖尚未长成。每回合抽 2 张牌，编程上限 2，能量上限 3（法杖长度 +1）。'
    },
    {
      id: 'mature', name: '成熟期', en: 'MATURE', range: '4–10 回合',
      from: 4, to: 10, capacity: 4, energy: 5, draw: 3, erosion: 0,
      blurb: '魔杖扩容。每回合抽 3 张牌，编程上限 4，能量上限 5（法杖长度 +1）。'
    },
    {
      id: 'deathmatch', name: '死斗期', en: 'DEATHMATCH', range: '11 回合起',
      from: 11, to: Infinity, capacity: 6, energy: 8, draw: 6, erosion: 1,
      blurb: '魔杖彻底解放。每回合抽 6 张牌，编程上限 6，能量上限 8（法杖长度 +2）。双方每回合结束时受到 1 点死斗侵蚀，并逐回合 +1。'
    }
  ];

  function phaseForTurn(turn) {
    if (turn <= 3) return PHASES[0];
    if (turn <= 10) return PHASES[1];
    return PHASES[2];
  }

  function phaseIndexForTurn(turn) {
    var id = phaseForTurn(turn).id;
    return id === 'develop' ? 0 : (id === 'mature' ? 1 : 2);
  }

  /** v1.1.2：某回合的基础手牌上限 = 该阶段魔杖长度上限（不算任何冥想影响）+ 2。 */
  function baseHandLimitForTurn(turn) {
    return phaseForTurn(turn).capacity + HAND_LIMIT_OFFSET;
  }

  /** v1.1.2：某回合的实际手牌上限 = 基础手牌上限 + 冥想的下回合手牌加成（可为 0）。 */
  function handLimitForTurn(turn, bonus) {
    return baseHandLimitForTurn(turn) + (bonus || 0);
  }

  /** v1.1.4：某回合的能量上限 = 该阶段魔杖基础长度 +1（死斗期 +2；不计冥想，也不被喘息临时改写）。 */
  function baseEnergyLimitForTurn(turn) {
    var ph = phaseForTurn(turn);
    var offset = ph.id === 'deathmatch' ? DEATHMATCH_ENERGY_OFFSET : ENERGY_LIMIT_OFFSET;
    return ph.capacity + offset;
  }

  /** 冥想：下回合的手牌上限加成（按下回合所处阶段）。 */
  function meditateHandBonusFor(turn) {
    return MEDITATE_HAND_BONUS[phaseIndexForTurn(turn)];
  }

  /** 冥想：本次释放导致的本回合法杖长度缩减（按当前阶段）。 */
  function meditateWandPenaltyFor(turn) {
    return MEDITATE_WAND_PENALTY[phaseIndexForTurn(turn)];
  }

  /** 当前回合某一方的有效编程上限（阶段上限 − 本回合冥想惩罚 − 喘息惩罚，最低 0）。 */
  function turnCapacity(state, side) {
    side = side === 'foe' ? 'foe' : 'you';
    var s = state[side] || {};
    var penalty = (s.wandPenalty || 0) + (s.respitePenalty || 0);
    return Math.max(0, phaseForTurn(state.turn).capacity - penalty);
  }

  function expandDeck(list) {
    return (list || STANDARD_DECK).slice();
  }

  /* ------------------------------ RNG ------------------------------ */

  function hashSeed(seed) {
    if (typeof seed === 'number' && isFinite(seed)) return (seed >>> 0) || 1;
    var str = String(seed == null ? Date.now() : seed);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 1;
  }

  // mulberry32：state.rngState 为 uint32
  function nextRandom(state) {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function shuffle(state, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(nextRandom(state) * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  /* --------------------------- 编译 / 时间轴 --------------------------- */

  /* ------------------------ 可编辑序列（Board） ------------------------ */

  function boardOf(board) { return board && Array.isArray(board.cells) ? board : { cells: [] }; }
  function cloneToken(t) {
    if (!t) return null;
    var out = { uid: t.uid, card: t.card };
    if (t.card === 'heal') out.healAmount = healAmountOf(t);
    return out;
  }

  /** 把 Board 压平成引擎分析用的扁平令牌序列（空位 = null；分裂后面紧跟两个支线格）。 */
  function flattenBoard(board) {
    var cells = boardOf(board).cells;
    var out = [];
    cells.forEach(function (c) {
      if (!c) { out.push(null); return; }
      if (c.type === 'gap') { out.push(null); return; }
      if (c.type === 'card') { out.push(cloneToken(c)); return; }
      if (c.type === 'split') {
        out.push({ uid: c.uid, card: 'split' });
        out.push(cloneToken(c.branch && c.branch[0]));
        out.push(cloneToken(c.branch && c.branch[1]));
        return;
      }
      out.push(cloneToken(c));
    });
    return out;
  }

  function cloneBoard(board) {
    var cells = boardOf(board).cells;
    return {
      cells: cells.map(function (c) {
        if (!c) return { type: 'gap' };
        if (c.type === 'gap') return { type: 'gap' };
        if (c.type === 'card') {
          var clonedCard = { type: 'card', uid: c.uid, card: c.card };
          if (c.card === 'heal') clonedCard.healAmount = healAmountOf(c);
          return clonedCard;
        }
        if (c.type === 'split') {
          return {
            type: 'split', uid: c.uid, card: 'split',
            branch: [cloneToken(c.branch && c.branch[0]), cloneToken(c.branch && c.branch[1])],
            closed: !!c.closed
          };
        }
        return cloneToken(c);
      })
    };
  }

  /** Board 中所有已装填的牌（主指令 + 分裂 + 支线），按装填位置收集。 */
  function boardEntries(board) {
    var out = [];
    boardOf(board).cells.forEach(function (c) {
      if (!c) return;
      if (c.type === 'card' || c.type === 'split') {
        out.push(c);
        if (c.type === 'split' && c.branch) {
          if (c.branch[0]) out.push(c.branch[0]);
          if (c.branch[1]) out.push(c.branch[1]);
        }
      }
    });
    return out;
  }

  /** 主指令占用（分裂与支线不计）。 */
  function boardMainCount(board) {
    var n = 0;
    boardOf(board).cells.forEach(function (c) { if (c && c.type === 'card') n++; });
    return n;
  }

  /** 已占用的槽位：主指令 + 等待指令（等待同样占槽，并使主时间 +1）；分裂与支线不计。 */
  function boardSlotCount(board) {
    var n = 0;
    boardOf(board).cells.forEach(function (c) { if (c && (c.type === 'card' || c.type === 'gap')) n++; });
    return n;
  }

  function boardEnergyUsed(board) {
    var sum = 0;
    boardOf(board).cells.forEach(function (c) {
      if (!c) return;
      if (c.type === 'card') sum += cardEnergyCost(c.card, false);
      else if (c.type === 'split') {
        sum += CARDS.split.cost;
        (c.branch || []).forEach(function (t) { if (t) sum += cardEnergyCost(t.card, true); });
      }
    });
    return sum;
  }

  /** 第一处仍可装填（未提前结算且有空格）的支线；没有则返回 null。 */
  function boardFindOpenBranch(board) {
    var cells = boardOf(board).cells;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (c && c.type === 'split' && !c.closed && c.branch && (c.branch[0] == null || c.branch[1] == null)) {
        return { cell: c, cellIndex: i, slot: c.branch[0] == null ? 0 : 1 };
      }
    }
    return null;
  }

  /**
   * 点击手牌时的「快速装填」：
   *   - 分裂：总是追加到序列末尾，开启一条新的开放支线；
   *   - 其他牌：若有开放支线，先填最早开放支线的第一个空格；否则追加到主指令序列末尾。
   * 不修改手牌；只修改传入的 board。
   */
  function boardQuickAdd(board, entry, opts) {
    opts = opts || {};
    if (!entry || !CARDS[entry.card]) return { ok: false, code: 'UNKNOWN', message: '未知的指令牌' };
    var energy = opts.energy == null ? Infinity : opts.energy;
    var capacity = opts.capacity == null ? Infinity : opts.capacity;
    var def = CARDS[entry.card];
    if (def.quick) {
      return { ok: false, code: 'QUICK_NOT_WAND', message: def.name + ' 是即时法术：请直接从手牌释放，不能装填魔杖' };
    }
    var open = boardFindOpenBranch(board);
    var addedCost = entry.card === 'split' ? def.cost : cardEnergyCost(entry.card, !!open);
    if (boardEnergyUsed(board) + addedCost > energy) {
      return { ok: false, code: 'ENERGY', message: '能量不足：' + def.name + ' 需要 ' + addedCost + ' 点能量' };
    }
    if (entry.card === 'split') {
      board.cells.push({ type: 'split', uid: entry.uid, card: 'split', branch: [null, null], closed: false });
      return { ok: true, action: 'new-fork', cellIndex: board.cells.length - 1 };
    }
    if (open) {
      open.cell.branch[open.slot] = cloneToken(entry);
      return { ok: true, action: 'branch', cellIndex: open.cellIndex, slot: open.slot };
    }
    if (boardSlotCount(board) >= capacity) {
      var hasGap = boardOf(board).cells.some(function (c) { return c && c.type === 'gap'; });
      return {
        ok: false, code: 'CAPACITY',
        message: hasGap ? '槽位已满：点击等待可移除，或把卡牌拖到等待上替换' : '主指令槽已满'
      };
    }
    var newCard = { type: 'card', uid: entry.uid, card: entry.card };
    if (entry.card === 'heal') newCard.healAmount = healAmountOf(entry);
    board.cells.push(newCard);
    return { ok: true, action: 'append-main', cellIndex: board.cells.length - 1 };
  }

  /** 移除一张已装填的牌：主指令 → 留下一条等待；支线牌 → 该格置空；分裂 → 连整条支线一并卸下。 */
  function boardRemoveUid(board, uid) {
    var cells = boardOf(board).cells;
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (!c) continue;
      if (c.type === 'card' && c.uid === uid) { cells[i] = { type: 'gap' }; return true; }
      if (c.type === 'split') {
        if (c.uid === uid) { cells.splice(i, 1); return true; }
        if (c.branch[0] && c.branch[0].uid === uid) { c.branch[0] = null; return true; }
        if (c.branch[1] && c.branch[1].uid === uid) { c.branch[1] = null; return true; }
      }
    }
    return false;
  }

  /** 切换某条支线的「提前结算」状态；结算后剩余空位被跳过，不再参与自动装填。 */
  function boardToggleBranch(board, cellIndex) {
    var c = boardOf(board).cells[cellIndex];
    if (!c || c.type !== 'split') return false;
    c.closed = !c.closed;
    return true;
  }

  /* --------------------------- 编译 / 时间轴 --------------------------- */

  var LINE_ORDER = { main: 0, wait: 1, instant: 2, branch: 3 };

  /**
   * 把令牌序列（或 Board）编译成时间轴。
   * @param {Array|object} tokens 卡牌 id 字符串 / {uid, card} / null（主序列中的「等待」；支线上下文中则是空位），或 {cells:[...]} 的 Board
   * @param {{capacity?:number, energy?:number, allowPartialBranch?:boolean}} [options]
   */
  function analyzeProgram(tokens, options) {
    options = options || {};
    if (tokens && !Array.isArray(tokens) && Array.isArray(tokens.cells)) tokens = flattenBoard(tokens);
    var capacity = options.capacity == null ? Infinity : options.capacity;
    var energyBudget = options.energy == null ? Infinity : options.energy;
    var list = (tokens || []).map(function (t) {
      if (t == null) return null; // 主序列中表示「等待」；支线中表示空位（由分支解析器区分）
      if (typeof t === 'string') {
        var strToken = { uid: null, card: t };
        if (t === 'heal') strToken.healAmount = CARDS.heal.heal;
        return strToken;
      }
      if (t.gap === true) return null;
      var normToken = { uid: t.uid != null ? t.uid : null, card: t.card };
      if (t.card === 'heal') normToken.healAmount = healAmountOf(t);
      return normToken;
    });

    var errors = [];
    var main = [];
    var branches = [];
    var instants = [];
    var waits = [];
    var energyUsed = 0;
    var tokenCount = 0;
    // v1.1.4：分裂后面的两个扁平令牌是支线牌，支线牌能耗 −1（最低 0）。
    var branchTokens = {};
    for (var bt0 = 0; bt0 < list.length; bt0++) {
      if (list[bt0] && list[bt0].card === 'split') {
        if (bt0 + 1 < list.length) branchTokens[bt0 + 1] = true;
        if (bt0 + 2 < list.length) branchTokens[bt0 + 2] = true;
      }
    }
    list.forEach(function (t, ti) {
      if (!t) return;
      tokenCount++;
      if (CARDS[t.card]) energyUsed += cardEnergyCost(t.card, !!branchTokens[ti]);
    });

    var i = 0;
    var mainTime = 0;
    var emptyMain = 0;
    while (i < list.length) {
      var tk = list[i];
      // 等待（旧的空指令槽）：占据一个编程槽位、不耗能；主时间前进 1，
      // 在这个时点留下一个无结算的等待事件（不会跳过对方的同刻指令）。
      if (!tk) {
        emptyMain += 1;
        tokenCount += 1;
        mainTime += WAIT_INSTRUCTION.speed;
        waits.push({ uid: null, card: 'wait', tick: mainTime, line: 'wait', wait: true, tokenIndex: i });
        i += 1;
        continue;
      }
      var def = CARDS[tk.card];
      if (!def) {
        errors.push({ code: 'UNKNOWN_CARD', message: '未知的指令牌', tokenIndex: i });
        i += 1;
        continue;
      }
      if (def.quick) {
        errors.push({ code: 'QUICK_NOT_WAND', message: '即时法术不能写入魔杖，请在编程阶段直接释放', tokenIndex: i });
        i += 1;
        continue;
      }
      if (def.id === 'split') {
        // 分裂是瞬发法术：不占主指令槽、不推进时间；在当前位置留下一个瞬发事件。
        instants.push({ uid: tk.uid, card: 'split', tick: mainTime, line: 'instant', instant: true, tokenIndex: i });
        var branch = {
          index: branches.length, afterMain: main.length, baseTick: mainTime,
          complete: true, cards: [], slots: [null, null], missing: 0
        };
        var bt = mainTime;
        for (var j = 0; j < 2; j++) {
          var bi = i + 1 + j;
          if (bi >= list.length) {
            branch.complete = false;
            branch.missing += 1;
            continue;
          }
          var btk = list[bi]; // 允许为 null（显式空位），读取时跳过
          if (!btk) continue;
          var bd = CARDS[btk.card];
          if (!bd) {
            errors.push({ code: 'UNKNOWN_CARD', message: '未知的指令牌', tokenIndex: bi });
            continue;
          }
          if (bd.quick) {
            errors.push({ code: 'QUICK_NOT_WAND', message: '即时法术不能写入魔杖，请在编程阶段直接释放', tokenIndex: bi });
            continue;
          }
          if (bd.id === 'split') {
            errors.push({ code: 'NESTED_SPLIT', message: '分裂不能写入支线', tokenIndex: bi });
            continue;
          }
          bt += bd.speed; // 空位不耗时；第 2 张牌继续在已用支线时间上累加
          var be = {
            uid: btk.uid, card: bd.id, tick: bt, line: 'branch',
            branchIndex: branch.index, slot: j, tokenIndex: bi,
            healAmount: healAmountOf(btk)
          };
          branch.slots[j] = be;
          branch.cards.push(be);
        }
        if (branch.missing > 0 && !options.allowPartialBranch) {
          errors.push({
            code: 'INCOMPLETE_BRANCH',
            message: '分裂支线还缺 ' + branch.missing + ' 个位置（可用空位补齐）',
            tokenIndex: i, missing: branch.missing
          });
        }
        branches.push(branch);
        i += 3; // 分裂 + 两个支线格（即使越界也直接越过末尾）
      } else {
        mainTime += def.speed;
        main.push({
          uid: tk.uid, card: def.id, tick: mainTime,
          line: 'main', mainIndex: main.length, tokenIndex: i,
          healAmount: healAmountOf(tk)
        });
        i += 1;
      }
    }

    var capacityUsed = main.length + emptyMain;
    if (capacityUsed > capacity) {
      errors.push({ code: 'CAPACITY', message: '主指令与等待指令占用 ' + capacityUsed + ' 格，超过魔杖编程上限 ' + capacity + ' 格' });
    }
    if (energyUsed > energyBudget) {
      errors.push({ code: 'ENERGY', message: '能量不足：需要 ' + energyUsed + ' 点，当前只有 ' + energyBudget + ' 点' });
    }

    var events = [];
    main.forEach(function (e) { events.push(Object.assign({}, e)); });
    waits.forEach(function (e) { events.push(Object.assign({}, e)); });
    instants.forEach(function (e) { events.push(Object.assign({}, e)); });
    branches.forEach(function (b) { b.cards.forEach(function (c) { events.push(Object.assign({}, c)); }); });
    events.sort(function (a, b) {
      if (a.tick !== b.tick) return a.tick - b.tick;
      if (a.line !== b.line) return LINE_ORDER[a.line] - LINE_ORDER[b.line];
      return a.tokenIndex - b.tokenIndex;
    });

    var maxTick = mainTime;
    events.forEach(function (e) { if (e.tick > maxTick) maxTick = e.tick; });
    var ticks = [];
    for (var t = 0; t <= maxTick; t++) {
      var evs = events.filter(function (e) { return e.tick === t; });
      if (evs.length) ticks.push({ tick: t, events: evs });
    }

    var prefixOk = errors.every(function (e) { return e.code === 'INCOMPLETE_BRANCH'; });
    var missing = 0;
    branches.forEach(function (b) { if (b.missing > missing) missing = b.missing; });

    return {
      ok: errors.length === 0,
      prefixOk: prefixOk,
      errors: errors,
      main: main,
      branches: branches,
      events: events,
      ticks: ticks,
      maxTick: maxTick,
      capacityUsed: capacityUsed,
      emptyInstructions: emptyMain,
      waitCount: emptyMain,
      energyUsed: energyUsed,
      tokenCount: tokenCount,
      splitCount: branches.length,
      pendingBranchMissing: missing
    };
  }

  /** 旧版辅助：在扁平令牌序列末尾追加一张牌并检查是否仍是可修复的前缀。 */
  function canAppendProgram(tokens, cardOrEntry, options) {
    var token = typeof cardOrEntry === 'string' ? { card: cardOrEntry } : cardOrEntry;
    var a = analyzeProgram((tokens || []).concat([token]), options);
    return { ok: a.prefixOk, analysis: a };
  }

  /* ----------------------------- 回合状态 ----------------------------- */

  function freshTurnInfo() {
    return {
      drawn: { you: 0, foe: 0 },
      burned: { you: 0, foe: 0 },
      healBurned: { you: [], foe: [] },
      drawCount: { you: 0, foe: 0 },
      baseDraw: { you: 0, foe: 0 },
      handLimit: { you: HAND_LIMIT, foe: HAND_LIMIT },
      handLimitBonus: { you: 0, foe: 0 },
      instantPlays: { you: [], foe: [] }
    };
  }

  function makeSideState(state, name, deckIds) {
    return {
      name: name,
      hp: state.maxHp,
      shield: 0,
      energy: 0,
      energyCap: 0,
      hand: [],
      staged: [],                // 已装填在魔杖/支线中暂存的卡牌 uid（不计入手牌）
      deck: shuffle(state, deckIds),
      discard: [],
      burned: [],
      program: [],
      handLimit: HAND_LIMIT,     // 当前回合的手牌上限；startTurn 会设为 baseHandLimitForTurn(turn) + 冥想加成
      nextTurnHandBonus: 0,      // 冥想：下回合手牌上限的加成；在下一个回合开始时消耗并清空
      wandPenalty: 0,            // 冥想：本回合法杖长度的缩减；在下个回合开始时清空
      respitePenalty: 0,         // 喘息：本回合法杖最后 1 个时点无法编译；下回合开始清空
      pendingInstant: null       // 记忆 / 回流等待选择的目标
    };
  }

  function createDuel(opts) {
    opts = opts || {};
    var seed = opts.seed == null ? (Date.now() >>> 0) : opts.seed;
    var state = {
      version: VERSION,
      seed: seed,
      rngState: hashSeed(seed),
      turn: 1,
      maxHp: opts.maxHp || MAX_HP,
      distance: DUEL_DISTANCE,
      status: 'programming',
      phase: 'develop',
      winner: null,
      winReason: null,
      nextUid: 1,
      turnInfo: freshTurnInfo(),
      stats: {
        you: { hpDamageDealt: 0, shieldGained: 0, healed: 0, cardsPlayed: 0, shieldsBroken: 0 },
        foe: { hpDamageDealt: 0, shieldGained: 0, healed: 0, cardsPlayed: 0, shieldsBroken: 0 }
      },
      lastResult: null,
      durationMs: 0
    };
    state.you = makeSideState(state, '你', opts.deck || STANDARD_DECK);
    state.foe = makeSideState(state, '镜影术士', opts.foeDeck || STANDARD_DECK);
    startTurn(state);
    return state;
  }

  function drawOne(state, side) {
    var s = state[side];
    var info = state.turnInfo;
    if (s.deck.length === 0) {
      if (s.discard.length === 0) return null;
      s.deck = shuffle(state, s.discard);
      s.discard = [];
    }
    if (s.deck.length === 0) return null;
    var cardEntry = s.deck.pop();
    var card = cardIdOf(cardEntry);
    if (actualHandCount(s) < (s.handLimit == null ? baseHandLimitForTurn(state.turn) : s.handLimit)) {
      var drawnCard = newHandCard(state, cardEntry);
      s.hand.push(drawnCard);
      info.drawn[side] += 1;
      return { card: card, burned: false };
    }
    // 手牌已满：抽到的牌直接洗入回收区。
    s.discard.push(cardEntry);
    info.burned[side] += 1;
    return { card: card, burned: true };
  }

  function startTurn(state) {
    var phase = phaseForTurn(state.turn);
    state.phase = phase.id;
    state.status = 'programming';
    state.winner = null;
    state.winReason = null;
    state.turnInfo = freshTurnInfo();
    ['you', 'foe'].forEach(function (side) {
      var s = state[side];
      if (!s.burned) s.burned = [];
      s.staged = []; // 新回合开始，上一回合的魔杖暂存已随结算清空
      var handBonus = s.nextTurnHandBonus || 0;
      s.nextTurnHandBonus = 0;
      s.wandPenalty = 0; // 冥想惩罚只持续到本回合结束
      s.respitePenalty = 0; // 喘息惩罚也只持续到本回合结束
      // v1.1.2：基础手牌上限取“该阶段魔杖基础长度 +2”，不计算当前回合冥想惩罚；
      // 冥想带来的下回合手牌上限加成仍在此之上叠加。
      s.handLimit = phase.capacity + HAND_LIMIT_OFFSET + handBonus;
      state.turnInfo.baseDraw[side] = phase.draw;
      state.turnInfo.handLimit[side] = s.handLimit;
      state.turnInfo.handLimitBonus[side] = handBonus;
      // 基础版补丁：治疗成长改为回合结束时的 endTurnHeals 处理（不再在新回合开始成长）。
      s.energyCap = phase.energy;
      s.energy = phase.energy; // 每回合开始，能量回满至当前阶段上限
      s.program = [];
      // 冥想生效的回合：直接抽牌至提高后的手牌上限（不再另做常规抽牌）；
      // 没有冥想加成时按阶段常规抽牌数抽牌。
      if (handBonus > 0) {
        var safety = 0;
        while (s.hand.length < s.handLimit && safety++ < 40) {
          if (!drawOne(state, side)) break;
        }
      } else {
        for (var k = 0; k < phase.draw; k++) drawOne(state, side);
      }
      state.turnInfo.drawCount[side] = state.turnInfo.drawn[side];
      s.energy = phase.energy;
    });
    // 「无可编写的卡牌」：抽牌后找不出任何一套非空且合法的程序，立即判负。
    var youCan = hasAnyLegalProgram(state, 'you');
    var foeCan = hasAnyLegalProgram(state, 'foe');
    if (!youCan || !foeCan) {
      state.status = 'over';
      state.winReason = 'no_playable';
      state.winner = (!youCan && !foeCan) ? 'draw' : (!youCan ? 'foe' : 'you');
    }
  }

  /** 从手牌出发，是否存在至少一张能编入魔杖的牌（能量足够且不违反上限）。 */
  function hasAnyLegalProgram(state, side) {
    var s = state[side];
    var hand = s.hand.filter(function (h) { return !isStaged(s, h.uid); });
    if (!hand.length) return false;
    var capacity = turnCapacity(state, side);
    for (var i = 0; i < hand.length; i++) {
      // 即时法术不写入魔杖，但只要有足够的能量释放，就不算「无牌可编」。
      var hd = CARDS[hand[i].card];
      if (hd && hd.quick && s.energy >= hd.cost) return true;
      // 单张牌能成立的条件：能量足够；分裂单独写入时支线留空也合法。
      var a = analyzeProgram([hand[i]], {
        capacity: capacity, energy: s.energy, allowPartialBranch: true
      });
      if (a.ok) return true;
    }
    return false;
  }

  /** 生成一张进入手牌的新实例：治疗沿用该卡存于牌库/回收区中的永久成长值；其余牌只需 uid 与 card。 */
  function newHandCard(state, cardOrEntry) {
    var id = cardIdOf(cardOrEntry);
    var entry = { uid: 't' + (state.nextUid++), card: id };
    if (id === 'heal') {
      entry.healAmount = healAmountOf(cardOrEntry);
      entry.heldTurns = typeof cardOrEntry === 'object' && cardOrEntry && cardOrEntry.heldTurns != null
        ? cardOrEntry.heldTurns : Math.max(0, entry.healAmount - CARDS.heal.heal);
    }
    return entry;
  }

  /**
   * 基础版补丁：回合结束时，只有仍停留在手牌中的治疗牌各自永久 +1（单卡独立，不互通）。
   * 已经打出的治疗会带着当前治疗量进入回收区；以后从牌库/回收区再次抽到仍保持该值。
   * 某张治疗成长后治疗量 > 6（即 7）时，只有这张牌永久烧毁并移出本局。
   * 返回本回合烧毁记录，供下一回合开始后 UI 提示。
   */
  function endTurnHeals(state) {
    var report = { you: [], foe: [] };
    ['you', 'foe'].forEach(function (side) {
      var s = state[side];
      if (!s) return;
      var kept = [];
      s.hand.forEach(function (h) {
        if (h && h.card === 'heal') {
          var nextAmount = healAmountOf(h) + 1;
          if (nextAmount > HEAL_AMOUNT_LIMIT) {
            var burned = { uid: h.uid, card: 'heal', healAmount: nextAmount, heldTurns: (h.heldTurns || 0) + 1, zone: 'hand' };
            s.burned = s.burned || [];
            s.burned.push(burned);
            report[side].push({ uid: h.uid, card: 'heal', healAmount: nextAmount, zone: 'hand' });
            return;
          }
          h.healAmount = nextAmount;
          h.heldTurns = (h.heldTurns || 0) + 1;
        }
        kept.push(h);
      });
      s.hand = kept;
    });
    return report;
  }

  function instantCardOfHand(s, uid) {
    for (var i = 0; i < s.hand.length; i++) {
      if (s.hand[i].uid === uid) return { index: i, entry: s.hand[i] };
    }
    return null;
  }

  /**
   * v1.1.0：在编程阶段直接从手牌释放一张即时法术。
   * 立即扣除能量并移出手牌（结算完成后才进入回收区，所以「回流」不会选到它自己）。
   * 经文 / 冥想立即结算完毕；记忆 / 回流会返回 needsChoice:true，并在
   * state[side].pendingInstant 中挂起候选牌，须调用 resolveInstantChoice 完成选择。
   * 牌库与回收区都空（没有候选）时，记忆 / 回流会空发并直接进回收区。
   * @returns {{ok:boolean,side:string,uid:string,card:string,name:string,needsChoice:boolean,options:string[],source?:string,fizzled?:boolean,drawn?:string[],nextTurnHandBonus?:number,nextTurnHandLimit?:number,wandPenalty?:number,respitePenalty?:number,energyGain?:number,energy?:number,capacity?:number}}
   */
  function castInstant(state, side, uid) {
    side = side === 'foe' ? 'foe' : (side === 'you' ? 'you' : null);
    if (!side || !state[side]) throw new Error('不存在的施法者');
    if (state.status !== 'programming') throw new Error('只能在自己的编程阶段释放即时法术');
    var s = state[side];
    if (s.pendingInstant) throw new Error('请先完成上一个即时法术的选择');
    var found = instantCardOfHand(s, uid);
    if (!found) throw new Error('这张牌不在手牌中');
    if (isStaged(s, uid)) throw new Error('这张牌正暂存在魔杖中，不能直接释放');
    var card = found.entry.card;
    var def = CARDS[card];
    if (!def || !def.quick) throw new Error('这不是即时法术，不能直接释放');
    if (s.energy < def.cost) throw new Error('能量不足：' + def.name + ' 需要 ' + def.cost + ' 点能量');

    s.hand.splice(found.index, 1);
    s.energy -= def.cost;
    state.stats[side].cardsPlayed += 1;
    if (!state.turnInfo) state.turnInfo = freshTurnInfo();
    if (!state.turnInfo.instantPlays) state.turnInfo.instantPlays = { you: [], foe: [] };
    state.turnInfo.instantPlays[side].push({ uid: uid, card: card, name: def.name });

    var result = {
      ok: true, side: side, uid: uid, card: card, name: def.name,
      needsChoice: false, options: []
    };

    if (card === 'scripture') {
      result.drawn = [];
      for (var d = 0; d < 2; d++) {
        var drew = drawOne(state, side);
        if (drew) result.drawn.push(drew.card);
      }
      s.discard.push(card);
      return result;
    }

    if (card === 'meditate') {
      // v1.1.1 重做：下回合手牌上限 +2/+3/+4（按下回合阶段），并抽牌至该上限；
      // 本回合法杖长度 −1/−2/−3（按当前阶段）。多次冥想叠加。
      var handBonus = meditateHandBonusFor(state.turn + 1);
      var wandPenalty = meditateWandPenaltyFor(state.turn);
      s.nextTurnHandBonus = (s.nextTurnHandBonus || 0) + handBonus;
      s.wandPenalty = (s.wandPenalty || 0) + wandPenalty;
      result.nextTurnHandBonus = handBonus;
      result.nextTurnHandLimit = baseHandLimitForTurn(state.turn + 1) + s.nextTurnHandBonus;
      result.wandPenalty = wandPenalty;
      result.capacity = turnCapacity(state, side);
      s.discard.push(card);
      return result;
    }

    if (card === 'respite') {
      // v1.1.4：0 消耗；抽 1 张牌；本回合能量 +2（可超过能量上限）；本回合法杖最后一个时点无法编译。
      result.drawn = [];
      var drewRespite = drawOne(state, side);
      if (drewRespite) result.drawn.push(drewRespite.card);
      s.energy += RESPITE_ENERGY_GAIN;
      s.respitePenalty = (s.respitePenalty || 0) + RESPITE_CAPACITY_PENALTY;
      result.energyGain = RESPITE_ENERGY_GAIN;
      result.energy = s.energy;
      result.respitePenalty = RESPITE_CAPACITY_PENALTY;
      result.capacity = turnCapacity(state, side);
      s.discard.push(card);
      return result;
    }

    if (card === 'memory') {
      var top = [];
      while (top.length < 3 && s.deck.length > 0) top.push(s.deck.pop());
      // 牌库不足 3 张时按抽牌惯例把回收区洗回补足；刚打出的这张「记忆」尚未进入回收区。
      if (top.length < 3 && s.discard.length > 0) {
        s.deck = shuffle(state, s.discard);
        s.discard = [];
        while (top.length < 3 && s.deck.length > 0) top.push(s.deck.pop());
      }
      if (!top.length) {
        s.discard.push(card);
        result.fizzled = true;
        result.text = '牌库与回收区都没有牌，记忆没有读到任何牌。';
        return result;
      }
      var topIds = top.map(cardIdOf);
      s.pendingInstant = { uid: uid, card: card, source: 'deck', options: topIds, entries: top };
      result.needsChoice = true;
      result.source = 'deck';
      result.options = topIds.slice();
      return result;
    }

    if (card === 'recall') {
      var pulled = [];
      for (var j = s.discard.length - 1; j >= 0 && pulled.length < 3; j--) pulled.push(s.discard[j]);
      if (!pulled.length) {
        s.discard.push(card);
        result.fizzled = true;
        result.text = '回收区没有牌，回流没有取回任何牌。';
        return result;
      }
      // 从回收区尾部取出这三张；未选中的会在 resolveInstantChoice 中按原顺序放回。
      s.discard.splice(s.discard.length - pulled.length, pulled.length);
      var pulledIds = pulled.map(cardIdOf);
      s.pendingInstant = { uid: uid, card: card, source: 'discard', options: pulledIds, entries: pulled };
      result.needsChoice = true;
      result.source = 'discard';
      result.options = pulledIds.slice();
      return result;
    }

    // 未知的即时法术（预留）：直接进回收区，不产生效果。
    s.discard.push(card);
    return result;
  }

  /**
   * 完成「记忆 / 回流」的候选选择。
   * options 的顺序：记忆 = 牌库顶开始（接下来会抽到的第一张在前）；回流 = 回收区最近的一张在前。
   * @returns {{ok:boolean,card:string,choiceIndex:number,chosen:string,options:string[],chosenUid?:string}}
   */
  function resolveInstantChoice(state, side, index) {
    side = side === 'foe' ? 'foe' : (side === 'you' ? 'you' : null);
    if (!side || !state[side]) throw new Error('不存在的施法者');
    var s = state[side];
    var pending = s.pendingInstant;
    if (!pending) throw new Error('当前没有等待选择的即时法术');
    if (typeof index !== 'number' || index % 1 !== 0 || index < 0 || index >= pending.options.length) throw new Error('请选择一个有效的候选牌');

    var options = pending.options.slice();
    var entries = Array.isArray(pending.entries) ? pending.entries.slice() : options.slice();
    var chosenEntry = entries[index];
    var rest = entries.filter(function (_, i) { return i !== index; });
    var handCard = newHandCard(state, chosenEntry);
    s.hand.push(handCard);

    if (pending.card === 'memory') {
      // 其余牌从牌库顶进入回收区。
      rest.forEach(function (c) { s.discard.push(c); });
    } else {
      // 回收区：把剩余候选按原顺序放回尾部（options 是尾部倒序，因此反转后恢复）。
      rest.reverse().forEach(function (c) { s.discard.push(c); });
    }
    s.pendingInstant = null;
    s.discard.push(pending.card);
    return {
      ok: true, card: pending.card, choiceIndex: index, chosen: cardIdOf(chosenEntry),
      options: options.slice(), chosenUid: handCard.uid
    };
  }

  /* ------------------------------ 结算 ------------------------------ */

  function shotHits(state, def) {
    var d = state.distance == null ? DUEL_DISTANCE : state.distance;
    if (def.kind !== 'attack') return false;
    if (def.range >= d) return true;
    return d - def.range <= def.spread;
  }

  /**
   * 同时结算双方的指令时间轴。纯函数（不修改 state；但会读取 state 的当前回合/生命/护盾/距离）。
   * @returns {{frames:Array, winner:null|'you'|'foe'|'draw', winReason:null|'hp'|'erosion', final:object, maxTick:number, analyses:object, phase:string}}
   */
  function resolveDuel(state, youTokens, foeTokens, opts) {
    opts = opts || {};
    var phase = phaseForTurn(state.turn);
    var hpMax = state.maxHp || MAX_HP;
    var analyses = {
      you: analyzeProgram(youTokens),
      foe: analyzeProgram(foeTokens)
    };
    var cur = {
      you: { hp: state.you.hp, shield: state.you.shield },
      foe: { hp: state.foe.hp, shield: state.foe.shield }
    };
    var frames = [];
    var winner = null;
    var winReason = null;
    var maxTick = Math.max(analyses.you.maxTick, analyses.foe.maxTick, 0);

    function eventsOf(side, tick) {
      var out = [];
      analyses[side].events.forEach(function (e) { if (e.tick === tick) out.push(e); });
      return out;
    }

    // 从 t0 开始：瞬发法术在读取起点（主时间 0）就可能结算。
    for (var tick = 0; tick <= maxTick; tick++) {
      var yEv = eventsOf('you', tick);
      var fEv = eventsOf('foe', tick);
      if (!yEv.length && !fEv.length) continue;

      var frame = {
        index: frames.length, tick: tick, type: 'cast',
        before: { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } },
        events: [],
        shieldGained: { you: 0, foe: 0 },
        healed: { you: 0, foe: 0 },
        rawDamage: { you: 0, foe: 0 },
        applied: { you: { shieldLost: 0, hpLost: 0 }, foe: { shieldLost: 0, hpLost: 0 } },
        after: null
      };

      // 等待：本时点不结算，但在时间轴上留下无效果的「等待」事件（时点本身仍存在）。
      ['you', 'foe'].forEach(function (side) {
        eventsOf(side, tick).forEach(function (ev) {
          if (ev.card !== 'wait') return;
          frame.events.push({
            side: side, card: 'wait', kind: 'wait', line: 'wait', tick: tick,
            outcome: { type: 'wait' }
          });
        });
      });

      // ⓪ 瞬发法术（分裂）：不改变数值，只在时间轴上留下同刻标记。
      ['you', 'foe'].forEach(function (side) {
        eventsOf(side, tick).forEach(function (ev) {
          var def = CARDS[ev.card];
          if (def && def.kind === 'instant') {
            frame.events.push({
              side: side, card: ev.card, kind: 'instant', line: ev.line, tick: tick,
              outcome: { type: 'instant' }
            });
          }
        });
      });

      // ① 同一时刻先结算护盾 / 治疗（双方）。治疗不能超过生命上限。
      ['you', 'foe'].forEach(function (side) {
        eventsOf(side, tick).forEach(function (ev) {
          var def = CARDS[ev.card];
          if (!def) return;
          if (def.id === 'shield') {
            cur[side].shield += def.shieldGain;
            frame.shieldGained[side] += def.shieldGain;
            frame.events.push({
              side: side, card: ev.card, kind: 'shield', line: ev.line, tick: tick,
              outcome: { type: 'shield', shield: def.shieldGain, nonPierceReduction: SHIELD_NONPIERCE_REDUCTION }
            });
          } else if (def.id === 'heal') {
            var beforeHp = cur[side].hp;
            var healValue = ev.healAmount != null ? ev.healAmount : def.heal;
            cur[side].hp = Math.min(hpMax, beforeHp + healValue);
            var amount = cur[side].hp - beforeHp;
            frame.healed[side] += amount;
            frame.events.push({
              side: side, card: ev.card, kind: 'heal', line: ev.line, tick: tick,
              outcome: { type: 'heal', healed: amount, nominal: healValue }
            });
          }
        });
      });

      // ② 再结算攻击：以护盾 / 治疗结算后的护盾是否 > 0 统一判定穿甲 ×3。
      //    穿甲判定统一看「防御结算后、伤害扣除前」的护盾是否 >0：同刻多张穿甲弹均触发 ×3。
      //    分配护盾时所有穿甲弹优先于普通攻击（组内按时间轴显示顺序）；
      //    带盾触发 ×3 的溢出部分 ÷2↑（无盾时仍 3 点）。
      //    同刻每张护盾使该侧受到的非穿甲弹伤害 −2（可叠加，最低 0）。
      var shieldCasts = { you: 0, foe: 0 };
      ['you', 'foe'].forEach(function (side) {
        eventsOf(side, tick).forEach(function (ev) {
          var sd = CARDS[ev.card];
          if (sd && sd.id === 'shield') shieldCasts[side] += 1;
        });
      });
      var armorAtStart = { you: cur.you.shield, foe: cur.foe.shield };
      var attacksByTarget = { you: [], foe: [] };
      ['you', 'foe'].forEach(function (side) {
        var target = side === 'you' ? 'foe' : 'you';
        eventsOf(side, tick).forEach(function (ev) {
          var def = CARDS[ev.card];
          if (!def || def.kind !== 'attack') return;
          var hasArmor = armorAtStart[target] > 0;
          var mult = hasArmor ? (def.armorMult || 1) : 1;
          var hit = shotHits(state, def);
          var damage = hit ? def.power * mult : 0;
          var reduction = 0;
          if (hit && ev.card !== 'pierce' && shieldCasts[target] > 0) {
            reduction = Math.min(damage, SHIELD_NONPIERCE_REDUCTION * shieldCasts[target]);
            damage -= reduction;
          }
          var outcome = {
            type: 'attack', hit: hit, damage: damage, nominal: def.power, mult: mult,
            armorTriggered: hasArmor && mult > 1, shieldBefore: armorAtStart[target],
            shieldReduction: reduction
          };
          frame.events.push({
            side: side, card: ev.card, kind: 'attack', line: ev.line, tick: tick, target: target,
            outcome: outcome
          });
          attacksByTarget[target].push({ side: side, card: ev.card, def: def, damage: damage, outcome: outcome });
        });
      });

      ['you', 'foe'].forEach(function (target) {
        var attacks = attacksByTarget[target];
        var rawTotal = 0;
        attacks.forEach(function (atk) { rawTotal += atk.damage; });
        frame.rawDamage[target] = rawTotal;

        var shieldRemain = cur[target].shield;
        var shieldLost = 0;
        // 护盾分配顺序：同刻所有穿甲弹优先于普通攻击；穿甲弹之间、普通攻击之间
        // 仍保持时间轴显示顺序（主指令先于支线，同线保持原顺序），用原始下标稳定排序。
        var shieldOrder = attacks.map(function (atk, oi) { return { atk: atk, oi: oi }; })
          .sort(function (a, b) {
            var pa = a.atk.def.pierceOverflowDivisor ? 0 : 1;
            var pb = b.atk.def.pierceOverflowDivisor ? 0 : 1;
            return pa !== pb ? pa - pb : a.oi - b.oi;
          })
          .map(function (x) { return x.atk; });
        shieldOrder.forEach(function (atk) {
          var beforeHit = shieldRemain;
          var absorbed = Math.min(shieldRemain, atk.damage);
          shieldRemain -= absorbed;
          shieldLost += absorbed;
          atk.outcome.shieldBeforeHit = beforeHit;
          atk.outcome.shieldAbsorbed = absorbed;
          atk.outcome.overflowRaw = atk.damage - absorbed;
          atk.hpDamage = atk.outcome.overflowRaw; // 先按全额溢出，下面处理穿甲弹的 ÷2↑
        });
        // 本时点开始有盾、结算完盾为 0 ⇒ 护盾被击碎（仅作诊断字段）。
        var shieldBroken = armorAtStart[target] > 0 && shieldRemain === 0;
        var hpDamageTotal = 0;
        shieldOrder.forEach(function (atk) {
          // 穿甲弹触发 ×3 后的溢出伤害 ÷2 向上取整；
          // 无盾时（armorTriggered=false）仍为 3 点。
          if (atk.outcome.armorTriggered && atk.def.pierceOverflowDivisor && atk.outcome.overflowRaw > 0) {
            atk.hpDamage = Math.ceil(atk.outcome.overflowRaw / atk.def.pierceOverflowDivisor);
            atk.outcome.overflowReduced = atk.hpDamage < atk.outcome.overflowRaw;
            atk.outcome.overflowDivisor = atk.def.pierceOverflowDivisor;
          }
          atk.outcome.shieldBroken = shieldBroken;
          atk.outcome.hpDamage = atk.hpDamage;
          hpDamageTotal += atk.hpDamage;
        });

        cur[target].shield = shieldRemain;
        var hpLoss = Math.min(cur[target].hp, hpDamageTotal);
        cur[target].hp -= hpLoss;
        frame.applied[target].shieldLost = shieldLost;
        frame.applied[target].hpLost = hpLoss;
      });

      frame.after = { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } };
      frames.push(frame);

      if (cur.you.hp <= 0 || cur.foe.hp <= 0) {
        winner = (cur.you.hp <= 0 && cur.foe.hp <= 0) ? 'draw' : (cur.you.hp <= 0 ? 'foe' : 'you');
        winReason = 'hp';
        frame.lethal = true;
        break;
      }
    }

    // 死斗期：每回合结束时双方受到「回合数 − 10」点死斗侵蚀，无视护盾，逐回合 +1。
    if (!winner && !opts.skipErosion && phase.id === 'deathmatch') {
      var amount = state.turn - 10;
      var before = { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } };
      cur.you.hp = Math.max(0, cur.you.hp - amount);
      cur.foe.hp = Math.max(0, cur.foe.hp - amount);
      var ero = {
        index: frames.length, tick: maxTick + 1, type: 'erosion', amount: amount,
        before: before,
        after: { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } },
        events: [],
        shieldGained: { you: 0, foe: 0 }, healed: { you: 0, foe: 0 },
        rawDamage: { you: amount, foe: amount },
        applied: { you: { shieldLost: 0, hpLost: before.you.hp - cur.you.hp }, foe: { shieldLost: 0, hpLost: before.foe.hp - cur.foe.hp } }
      };
      ero.after = { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } };
      frames.push(ero);
      if (cur.you.hp <= 0 || cur.foe.hp <= 0) {
        winner = (cur.you.hp <= 0 && cur.foe.hp <= 0) ? 'draw' : (cur.you.hp <= 0 ? 'foe' : 'you');
        winReason = 'erosion';
        ero.lethal = true;
      }
    }

    return {
      frames: frames,
      winner: winner,
      winReason: winReason,
      final: { you: { hp: cur.you.hp, shield: cur.you.shield }, foe: { hp: cur.foe.hp, shield: cur.foe.shield } },
      maxTick: maxTick,
      analyses: analyses,
      phase: phase.id,
      turn: state.turn
    };
  }

  /** 只预演「一方指令、另一方不行动」的结果，用于编程台的编译预演与 AI 评估。 */
  function previewSolo(state, tokens, side) {
    side = side === 'foe' ? 'foe' : 'you';
    var opp = side === 'you' ? 'foe' : 'you';
    var res = side === 'you'
      ? resolveDuel(state, tokens, [], { skipErosion: true })
      : resolveDuel(state, [], tokens, { skipErosion: true });
    var f = res.final;
    return {
      analysis: res.analyses[side],
      frames: res.frames,
      hpDamage: Math.max(0, state[opp].hp - f[opp].hp),
      shieldDamage: Math.max(0, state[opp].shield - f[opp].shield),
      shieldGain: Math.max(0, f[side].shield - state[side].shield),
      heal: Math.max(0, f[side].hp - state[side].hp),
      lethal: res.winner === side,
      winner: res.winner
    };
  }

  function checkTokens(state, side, tokens) {
    var s = state[side];
    if (!Array.isArray(tokens)) throw new Error('程序格式不正确');
    var entries = tokens.filter(function (t) { return t && t.card; });
    // 允许空过——不放任何卡牌（甚至只放等待）也是合法程序。
    var a = analyzeProgram(tokens, { capacity: turnCapacity(state, side), energy: s.energy, allowPartialBranch: true });
    if (!a.ok) throw new Error('无效的程序：' + a.errors.map(function (e) { return e.message; }).join('；'));
    var seen = {};
    entries.forEach(function (t) {
      if (!t || t.uid == null) throw new Error('指令牌缺少手牌标识');
      if (seen[t.uid]) throw new Error('同一张手牌被重复编入');
      seen[t.uid] = true;
    });
    var handUids = {};
    s.hand.forEach(function (h) { handUids[h.uid] = h; });
    entries.forEach(function (t) {
      var h = handUids[t.uid];
      if (!h || h.card !== t.card) throw new Error('指令牌不在手牌中');
    });
    return a;
  }

  /**
   * 确认双方编程并立刻结算本回合（状态变为 resolved 或 over；不会自动进入下一回合）。
   */
  function playTurn(state, youTokens, foeTokens) {
    if (state.status !== 'programming') throw new Error('当前不在编程阶段');
    if (state.you.pendingInstant || state.foe.pendingInstant) throw new Error('请先完成即时法术的选择，再确认编程');
    checkTokens(state, 'you', youTokens);
    checkTokens(state, 'foe', foeTokens);

    var result = resolveDuel(state, youTokens, foeTokens);

    ['you', 'foe'].forEach(function (side) {
      var toks = side === 'you' ? youTokens : foeTokens;
      var entries = toks.filter(function (t) { return t && t.card; });
      var s = state[side];
      var used = {};
      entries.forEach(function (t) { used[t.uid] = true; });
      s.hand = s.hand.filter(function (h) { return !used[h.uid]; });
      s.staged = [];
      s.program = entries.map(function (t) { return { uid: t.uid, card: t.card }; });
      entries.forEach(function (t) { s.discard.push(discardEntryForCard(t)); });
      s.energy = Math.max(0, s.energy - result.analyses[side].energyUsed);
    });

    // 基础版补丁：治疗量在回合结束时永久 +1；> 6 永久烧毁。提示记录留到下一回合开始后展示。
    state.endTurnHealBurned = endTurnHeals(state);

    result.frames.forEach(function (frame) {
      if (frame.type === 'cast') {
        ['you', 'foe'].forEach(function (side) {
          var st = state.stats[side];
          st.shieldGained += frame.shieldGained[side];
          st.healed += frame.healed[side];
          st.hpDamageDealt += frame.applied[side === 'you' ? 'foe' : 'you'].hpLost;
          st.shieldsBroken += frame.applied[side === 'you' ? 'foe' : 'you'].shieldLost;
        });
      }
    });
    state.stats.you.cardsPlayed += youTokens.filter(function (t) { return t && t.card; }).length;
    state.stats.foe.cardsPlayed += foeTokens.filter(function (t) { return t && t.card; }).length;

    state.you.hp = result.final.you.hp;
    state.you.shield = result.final.you.shield;
    state.foe.hp = result.final.foe.hp;
    state.foe.shield = result.final.foe.shield;
    state.lastResult = result;

    if (result.winner) {
      state.winner = result.winner;
      state.winReason = result.winReason;
      state.status = 'over';
    } else {
      state.status = 'resolved';
    }
    return result;
  }

  /** 从 resolved 进入下一回合：回合数 +1，清空上回合程序与结果，回能、抽牌。 */
  function advanceTurn(state) {
    if (state.status !== 'resolved') throw new Error('当前无法进入下一回合');
    if (state.you.pendingInstant || state.foe.pendingInstant) throw new Error('请先完成即时法术的选择');
    state.turn += 1;
    state.you.program = [];
    state.foe.program = [];
    state.lastResult = null;
    var carriedHealBurned = state.endTurnHealBurned || { you: [], foe: [] };
    startTurn(state);
    state.turnInfo.healBurned = carriedHealBurned;
    state.endTurnHealBurned = null;
    return state;
  }

  /** 判断某一方在当前时刻（编程中）追加一张牌后的可用性，给界面用。 */
  function appendInfo(state, side, tokens, handEntry) {
    var s = state[side];
    var res = canAppendProgram(tokens, handEntry, { capacity: turnCapacity(state, side), energy: s.energy });
    return res;
  }

  return {
    VERSION: VERSION,
    HAND_LIMIT: HAND_LIMIT,
    HAND_LIMIT_OFFSET: HAND_LIMIT_OFFSET,
    DUEL_DISTANCE: DUEL_DISTANCE,
    MAX_HP: MAX_HP,
    HEAL_BURN_AFTER: HEAL_BURN_AFTER,
    HEAL_AMOUNT_LIMIT: HEAL_AMOUNT_LIMIT,
    SHIELD_NONPIERCE_REDUCTION: SHIELD_NONPIERCE_REDUCTION,
    PIERCE_OVERFLOW_DIVISOR: PIERCE_OVERFLOW_DIVISOR,
    endTurnHeals: endTurnHeals,
    CARD_ORDER: CARD_ORDER,
    QUICK_IDS: QUICK_IDS,
    DECK_LIMIT: DECK_LIMIT,
    QUICK_LIMIT: QUICK_LIMIT,
    QUICK_COPY_LIMIT: QUICK_COPY_LIMIT,
    DECK_SLOT_LIMIT: DECK_SLOT_LIMIT,
    MEDITATE_HAND_BONUS: MEDITATE_HAND_BONUS,
    MEDITATE_WAND_PENALTY: MEDITATE_WAND_PENALTY,
    ROOT_CARD_COST: ROOT_CARD_COST,
    RESPITE_ENERGY_GAIN: RESPITE_ENERGY_GAIN,
    RESPITE_CAPACITY_PENALTY: RESPITE_CAPACITY_PENALTY,
    BRANCH_ENERGY_DISCOUNT: BRANCH_ENERGY_DISCOUNT,
    ENERGY_LIMIT_OFFSET: ENERGY_LIMIT_OFFSET,
    DEATHMATCH_ENERGY_OFFSET: DEATHMATCH_ENERGY_OFFSET,
    WAIT_INSTRUCTION: WAIT_INSTRUCTION,
    CARDS: CARDS,
    STANDARD_DECK: STANDARD_DECK,
    healAmountOf: healAmountOf,
    healHeldTurnsOf: healHeldTurnsOf,
    cardIdOf: cardIdOf,
    discardEntryForCard: discardEntryForCard,
    isQuickCard: isQuickCard,
    isStaged: isStaged,
    actualHandCount: actualHandCount,
    cardEnergyCost: cardEnergyCost,
    validateDeck: validateDeck,
    PHASES: PHASES,
    phaseForTurn: phaseForTurn,
    baseHandLimitForTurn: baseHandLimitForTurn,
    handLimitForTurn: handLimitForTurn,
    baseEnergyLimitForTurn: baseEnergyLimitForTurn,
    meditateHandBonusFor: meditateHandBonusFor,
    meditateWandPenaltyFor: meditateWandPenaltyFor,
    turnCapacity: turnCapacity,
    expandDeck: expandDeck,
    analyzeProgram: analyzeProgram,
    canAppendProgram: canAppendProgram,
    flattenBoard: flattenBoard,
    cloneBoard: cloneBoard,
    boardEntries: boardEntries,
    boardMainCount: boardMainCount,
    boardSlotCount: boardSlotCount,
    boardEnergyUsed: boardEnergyUsed,
    boardFindOpenBranch: boardFindOpenBranch,
    boardQuickAdd: boardQuickAdd,
    boardRemoveUid: boardRemoveUid,
    boardToggleBranch: boardToggleBranch,
    shotHits: shotHits,
    createDuel: createDuel,
    startTurn: startTurn,
    drawOne: drawOne,
    hasAnyLegalProgram: hasAnyLegalProgram,
    castInstant: castInstant,
    resolveInstantChoice: resolveInstantChoice,
    resolveDuel: resolveDuel,
    previewSolo: previewSolo,
    playTurn: playTurn,
    advanceTurn: advanceTurn,
    appendInfo: appendInfo
  };
});
