/* Cardnoita v1.0.0 — 规则引擎单测（零依赖，node tests/engine.test.js） */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failures.push({ name, err }); console.log('FAIL  ' + name + '\n      ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n      ') : err)); }
}
function eq(a, b) { assert.deepStrictEqual(a, b); }
function ok(v, msg) { assert.ok(v, msg); }
function close(a, b, eps = 1e-9) { assert.ok(Math.abs(a - b) < eps, a + ' !== ' + b); }

// 用 createDuel 造一个状态，再改成指定血量/护盾的小工具
function fresh(extra) {
  const s = E.createDuel({ seed: 7 });
  if (extra) extra(s);
  return s;
}
function dmgState(youHp, foeHp, youShield, foeShield, turn) {
  const s = fresh(s => {
    s.you.hp = youHp; s.foe.hp = foeHp; s.you.shield = youShield; s.foe.shield = foeShield;
    if (turn) s.turn = turn;
  });
  s.maxHp = 30; // 伤害/治疗类单测固定用 30 上限，便于验证数值
  return s;
}

console.log('\n[1] 卡牌数据与牌组');
test('十张根源卡存在且设计稿数值正确（统一 1 费，喘息 0 费特例）', () => {
  eq(E.CARD_ORDER.length, 10);
  eq(E.CARDS.shot.power, 5);
  eq(E.CARDS.shot.speed, 1);
  eq(E.CARDS.pierce.power, 3);
  eq(E.CARDS.pierce.armorMult, 3);
  eq(E.CARDS.pierce.speed, 1);
  eq(E.CARDS.shield.shieldGain, 7); // v1.0.2：护盾 6 → 7
  eq(E.CARDS.heal.heal, 4);
  eq(E.CARDS.split.branchLength, 2);
  eq(E.CARDS.split.speed, 0); // v1.0.1：分裂改为瞬发法术
  // v1.1.0：四张「即时法术」是独立于分裂（瞬发法术）的新机制。
  eq(E.QUICK_IDS, ['scripture', 'meditate', 'memory', 'recall', 'respite']);
  for (const id of E.QUICK_IDS) {
    eq(E.CARDS[id].kind, 'quick');
    eq(E.CARDS[id].kindLabel, '即时法术');
    eq(E.CARDS[id].quick, true);
    eq(E.CARDS[id].cost, id === 'respite' ? 0 : 1);
    eq(E.CARDS[id].speed, 0);
    eq(E.isQuickCard(id), true);
  }
  eq(E.CARDS.split.kind, 'instant'); // 分裂仍是走魔杖的瞬发法术，不是即时法术
  eq(E.isQuickCard('split'), false);
  for (const id of ['shot', 'pierce', 'split', 'shield', 'heal']) eq(E.CARDS[id].cost, 1);
  eq(E.CARDS.respite.name, '喘息');
  eq(E.CARDS.respite.root, true);
  for (const id of E.CARD_ORDER) eq(E.CARDS[id].root, true);
  eq(E.ROOT_CARD_COST, 1);
  for (const id of E.CARD_ORDER) {
    const c = E.CARDS[id];
    for (const key of ['cost', 'speed', 'power', 'range', 'spread']) assert.strictEqual(typeof c[key], 'number', id + '.' + key);
    assert.ok(c.cost >= 0 && c.speed >= 0 && c.power >= 0 && c.range >= 0 && c.spread >= 0);
  }
});
test('v1.1.3 标准牌组 25 张：经典 19 张 + 即时 6 张', () => {
  eq(E.STANDARD_DECK.length, 25);
  const c = {};
  E.STANDARD_DECK.forEach(x => c[x] = (c[x] || 0) + 1);
  eq(c, { shot: 6, pierce: 4, split: 3, shield: 3, heal: 3, scripture: 2, meditate: 1, memory: 1, recall: 1, respite: 1 });
  eq(E.validateDeck(E.STANDARD_DECK).ok, true);
  eq(E.validateDeck(E.STANDARD_DECK).quickCount, 6);
});
test('阶段划分：1-3 发育，4-10 成熟，11+ 死斗', () => {
  eq(E.phaseForTurn(1).id, 'develop');
  eq(E.phaseForTurn(3).id, 'develop');
  eq(E.phaseForTurn(4).id, 'mature');
  eq(E.phaseForTurn(10).id, 'mature');
  eq(E.phaseForTurn(11).id, 'deathmatch');
  eq(E.phaseForTurn(99).id, 'deathmatch');
  eq([E.phaseForTurn(1).capacity, E.phaseForTurn(1).energy, E.phaseForTurn(1).draw], [2, 3, 2]);
  eq([E.phaseForTurn(4).capacity, E.phaseForTurn(4).energy, E.phaseForTurn(4).draw], [4, 5, 3]);
  eq([E.phaseForTurn(11).capacity, E.phaseForTurn(11).energy, E.phaseForTurn(11).draw], [6, 8, 6]);
  eq([E.baseEnergyLimitForTurn(1), E.baseEnergyLimitForTurn(4), E.baseEnergyLimitForTurn(11)], [3, 5, 8]);
});

console.log('\n[2] 编译示例（设计稿 6.3）');
test('示例 9 张牌 → 恰好在 1..6 时刻结算', () => {
  const tokens = ['shot', 'split', 'pierce', 'shield', 'shot', 'shot', 'shot', 'shot', 'heal'];
  const a = E.analyzeProgram(tokens, { capacity: 6, energy: 20 });
  ok(a.ok, '应该合法：' + JSON.stringify(a.errors));
  eq(a.capacityUsed, 6);          // 主指令只占 6 格；分裂 + 2 张支线不占
  eq(a.tokenCount, 9);
  eq(a.energyUsed, 7); // v1.1.4：主牌与分裂 1 费，2 张支线牌各减 1 → 0 费；6 主牌+分裂+2支线=7
  eq(a.main.length, 6);
  eq(a.branches.length, 1);
  eq(a.branches[0].cards.map(c => c.card), ['pierce', 'shield']);
  eq(a.branches[0].baseTick, 1);
  eq(a.maxTick, 6);
  const at = t => a.events.filter(e => e.tick === t).map(e => e.card).sort();
  eq(at(1), ['shot', 'split']); // 分裂为瞬发事件，落在 t1（不推进时间）
  eq(at(2), ['pierce', 'shot']);
  eq(at(3), ['shield', 'shot']);
  eq(at(4), ['shot']);
  eq(at(5), ['shot']);
  eq(at(6), ['heal']);
  // 逐时刻对照设计稿：2 穿甲弹 + 普通子弹2；3 护盾 + 普通子弹3
  eq(a.events.filter(e => e.tick === 2 && e.line === 'branch').map(e => e.card), ['pierce']);
  eq(a.events.filter(e => e.tick === 2 && e.line === 'main').map(e => e.card), ['shot']);
  eq(a.events.filter(e => e.tick === 3 && e.line === 'branch').map(e => e.card), ['shield']);
  eq(a.events.filter(e => e.tick === 3 && e.line === 'main').map(e => e.card), ['shot']);
  eq(a.events.filter(e => e.line === 'main').map(e => e.card), ['shot', 'shot', 'shot', 'shot', 'shot', 'heal']);
});

test('分裂在开头：支线从 0 起算，与主指令首牌在同一时刻结算', () => {
  const a = E.analyzeProgram(['split', 'shot', 'heal', 'shield'], { capacity: 3, energy: 20 });
  ok(a.ok);
  eq(a.capacityUsed, 1);
  eq(a.events.filter(e => e.tick === 1).map(e => e.card).sort(), ['shield', 'shot']);
  eq(a.events.filter(e => e.tick === 2).map(e => e.card).sort(), ['heal']);
  eq(a.maxTick, 2);
});

test('分裂在末尾：支线可以比主线更晚结束', () => {
  const a = E.analyzeProgram(['shot', 'split', 'heal', 'shield'], { capacity: 2, energy: 20 });
  ok(a.ok);
  eq(a.main.length, 1);
  eq(a.maxTick, 3);
  eq(a.events.filter(e => e.tick === 3).map(e => e.card), ['shield']);
});

test('多个分裂各自独立计时', () => {
  const a = E.analyzeProgram(['shot', 'split', 'shot', 'shot', 'shot', 'split', 'pierce', 'heal', 'shot'], { capacity: 3, energy: 30 });
  ok(a.ok);
  eq(a.capacityUsed, 3);
  eq(a.branches.length, 2);
  eq(a.branches[0].baseTick, 1);
  eq(a.branches[1].baseTick, 2); // 分裂前已有 2 张主指令（shot, shot）
  eq(a.main.map(e => e.tick), [1, 2, 3]);
  eq(a.branches[0].cards.map(c => c.tick), [2, 3]);
  eq(a.branches[1].cards.map(c => c.tick), [3, 4]);
  eq(a.maxTick, 4);
});

console.log('\n[3] 编译校验');
test('容量上限：多一张主指令即报 CAPACITY', () => {
  const a = E.analyzeProgram(['shot', 'shot', 'shot', 'shot'], { capacity: 3, energy: 20 });
  ok(!a.ok);
  ok(a.errors.some(e => e.code === 'CAPACITY'));
  eq(a.capacityUsed, 4);
});
test('分裂的 3 张牌不占编程槽位', () => {
  // 3 个主槽被 3 张 shot 占满，仍可加入 1 组分裂（+2 支线牌）；但支线牌本身不额外占主槽
  const a = E.analyzeProgram(['shot', 'shot', 'shot', 'split', 'heal', 'shield'], { capacity: 3, energy: 30 });
  ok(a.ok, JSON.stringify(a.errors));
  eq(a.capacityUsed, 3);
  eq(a.branches.length, 1);
});
test('能量不足报 ENERGY；分裂仍付费、支线牌各减 1（最低 0）', () => {
  const a = E.analyzeProgram(['shot', 'split', 'heal', 'shield'], { capacity: 6, energy: 1 });
  ok(!a.ok);
  eq(a.energyUsed, 2); // shot 1 + split 1 + 支线两张（各 1−1=0）；v1.1.4 支线能耗减 1
  ok(a.errors.some(e => e.code === 'ENERGY'));
});
test('未填满的支线：前缀可以继续，但还不是完整程序', () => {
  const tokens = ['shot', 'split', 'pierce'];
  const a = E.analyzeProgram(tokens, { capacity: 6, energy: 20 });
  ok(!a.ok);
  ok(a.prefixOk);
  eq(a.errors[0].code, 'INCOMPLETE_BRANCH');
  eq(a.errors[0].missing, 1);
  const append = E.canAppendProgram(tokens, 'shield', { capacity: 6, energy: 20 });
  ok(append.ok);
  ok(append.analysis.ok);
  eq(append.analysis.branches[0].cards.map(c => c.card), ['pierce', 'shield']);
});
test('分裂之后不能再把分裂写进支线', () => {
  const a = E.analyzeProgram(['split', 'split', 'shot'], { capacity: 6, energy: 20 });
  ok(!a.ok);
  ok(!a.prefixOk);
  ok(a.errors.some(e => e.code === 'NESTED_SPLIT'));
});
test('分裂必须正好吞掉后两张牌，之后的牌回到主指令', () => {
  const a = E.analyzeProgram(['split', 'shot', 'heal', 'shield'], { capacity: 2, energy: 20 });
  ok(a.ok);
  eq(a.branches[0].cards.map(c => c.card), ['shot', 'heal']);
  eq(a.main.map(e => e.card), ['shield']);
  eq(a.main[0].tick, 1);
});
test('空程序合法但没有内容', () => {
  const a = E.analyzeProgram([], { capacity: 3, energy: 10 });
  ok(a.ok);
  eq(a.tokenCount, 0);
  eq(a.maxTick, 0);
});
test('手牌对象（带 uid）的引用会保留在编译结果里', () => {
  const a = E.analyzeProgram([{ uid: 't1', card: 'shot' }, { uid: 't2', card: 'split' }, { uid: 't3', card: 'heal' }, { uid: 't4', card: 'shield' }], { capacity: 3, energy: 20 });
  ok(a.ok);
  eq(a.main.length, 1);
  eq(a.main[0].uid, 't1');
  eq(a.branches[0].cards[0].uid, 't3');
  eq(a.branches[0].cards[1].uid, 't4');
});

console.log('\n[4] 伤害、护盾与时点规则');
test('普通子弹命中 6 格外的对手：5 伤害', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['shot'], []);
  eq(r.winner, null);
  eq(r.final.foe, { hp: 25, shield: 0 });
  eq(r.final.you, { hp: 30, shield: 0 });
});
test('穿甲弹对无护盾目标只造成 3 伤害', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe.hp, 27);
  eq(r.frames[0].events[0].outcome.armorTriggered, false);
});
test('v1.1.4 对手护盾 6：穿甲弹 ×3=9，破盾后溢出 3 ÷3 向上取整 = 1 点生命', () => {
  const s = dmgState(30, 30, 0, 6);
  const r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe, { hp: 29, shield: 0 });
  const ev = r.frames[0].events[0].outcome;
  eq([ev.damage, ev.armorTriggered, ev.mult], [9, true, 3]);
  eq([ev.shieldBroken, ev.shieldAbsorbed, ev.overflowRaw, ev.hpDamage], [true, 6, 3, 1]);
});
test('同一时刻对手新加的护盾已能触发穿甲弹加成（先防御后攻击）', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['pierce'], ['shield']);
  // 时刻1：对手先 +7 盾 → 穿甲弹 9 → 盾清空，溢出 2 ÷3 向上取整 = 1，生命 29
  eq(r.final.foe, { hp: 29, shield: 0 });
  const ev = r.frames[0].events.find(e => e.side === 'you');
  eq(ev.outcome.damage, 9);
  eq(ev.outcome.armorTriggered, true);
  eq([ev.outcome.shieldBroken, ev.outcome.overflowRaw, ev.outcome.hpDamage], [true, 2, 1]);
});
test('同一时刻的普通子弹吃不到「同刻才加上」的护盾（已按有盾判断）——普通子弹无倍数，但会被盾吸收', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['shield', 'shot'], ['shot']);
  // 时刻1：你 +7 盾；对手普通子弹 5 → 你的盾 7→2，生命 30；你的 shot 命中对手 5 → 25
  eq(r.final.you, { hp: 30, shield: 2 });
  eq(r.final.foe, { hp: 25, shield: 0 });
});
test('同一时刻双方攻击同时结算，可同归于尽（平局）', () => {
  const s = dmgState(5, 5, 0, 0);
  const r = E.resolveDuel(s, ['shot'], ['shot']);
  eq(r.winner, 'draw');
  eq(r.winReason, 'hp');
  eq(r.final.you.hp, 0);
  eq(r.final.foe.hp, 0);
  eq(r.frames.length, 1);
});
test('同一时刻多段伤害按护盾结算前状态判断穿甲；v1.1.4 穿甲破盾溢出 ÷3，生命伤害一同扣减', () => {
  const s = dmgState(30, 30, 0, 6);
  // 程序 [split, shot, heal, pierce]：主指令 pierce 与支线 shot 均在 t1（主指令事件先抵扣护盾）。
  // 盾 6：穿甲 9 先吸收 6，溢出 3 ÷3↑ = 1；普通子弹 5 再打生命 → 共 -6，生命 24。
  const a = E.analyzeProgram(['split', 'shot', 'heal', 'pierce'], { capacity: 6, energy: 20 });
  ok(a.ok);
  const r = E.resolveDuel(s, ['split', 'shot', 'heal', 'pierce'], []);
  eq(r.final.foe, { hp: 24, shield: 0 });
  const tick1 = r.frames.find(f => f.tick === 1);
  eq(tick1.rawDamage.foe, 14);
  eq(tick1.applied.foe, { shieldLost: 6, hpLost: 6 });
  eq(tick1.events.find(e => e.card === 'pierce').outcome.hpDamage, 1);
  eq(tick1.events.find(e => e.card === 'shot').outcome.hpDamage, 5);
  eq(tick1.events.every(e => e.side === 'you'), true);
});
test('穿透弹只有命中护盾（护盾 > 0）才翻倍，护盾为 0 时不翻倍', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['pierce', 'pierce'], []);
  eq(r.final.foe.hp, 24); // 3 + 3
});
test('治疗不超过生命上限，过量治疗不生效', () => {
  const s = dmgState(28, 30, 0, 0);
  const r = E.resolveDuel(s, ['heal', 'heal'], []);
  eq(r.final.you.hp, 30);
  eq(r.frames[0].healed.you, 2);
  eq(r.frames[1].healed.you, 0);
});
test('护盾可以叠加且跨回合保留', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, ['shield'], []);
  eq(r.final.you.shield, 7);
  const r2 = E.resolveDuel({ ...s, you: { ...s.you, shield: 7 } }, ['shield'], []);
  eq(r2.final.you.shield, 14);
});
test('穿甲弹打穿大盾：护盾 10 → 1，生命不变', () => {
  const s = dmgState(30, 30, 0, 10);
  const r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe, { hp: 30, shield: 1 });
});

console.log('\n[5] 死斗期');
test('第 11 回合结束双方受 1 点侵蚀，无视护盾', () => {
  const s = dmgState(30, 30, 30, 30, 11);
  const r = E.resolveDuel(s, ['shot'], ['shield']);
  // 时刻1：对手护盾 30+7=37，被你的 shot 打掉 5 → 32；你没有加盾，仍为 30
  eq(r.final.you.shield, 30);
  eq(r.final.foe.shield, 32);
  eq(r.final.you.hp, 29);
  eq(r.final.foe.hp, 29);
  const last = r.frames[r.frames.length - 1];
  eq(last.type, 'erosion');
  eq(last.amount, 1);
  eq(last.applied.you.hpLost, 1);
});
test('第 12 回合侵蚀 2 点，逐回合 +1', () => {
  const s = dmgState(30, 30, 0, 0, 12);
  const r = E.resolveDuel(s, ['shield'], ['shield']);
  eq(r.frames[r.frames.length - 1].amount, 2);
  eq(r.final.you.hp, 28);
  eq(r.final.foe.hp, 28);
});
test('死斗侵蚀致死：胜因 erosion', () => {
  const s = dmgState(1, 10, 0, 0, 11);
  const r = E.resolveDuel(s, ['shield'], ['shield']);
  eq(r.winner, 'foe');
  eq(r.winReason, 'erosion');
});
test('攻击已分胜负时不再结算侵蚀', () => {
  const s = dmgState(30, 5, 0, 0, 11);
  const r = E.resolveDuel(s, ['shot'], ['shot']);
  eq(r.winner, 'you');
  eq(r.winReason, 'hp');
  ok(!r.frames.some(f => f.type === 'erosion'));
});
test('发育期/成熟期不结算侵蚀', () => {
  const s = dmgState(30, 30, 0, 0, 10);
  const r = E.resolveDuel(s, ['shield'], ['shield']);
  eq(r.final.you.hp, 30);
  eq(r.final.foe.hp, 30);
});

console.log('\n[6] 回合流程、牌库与手牌');
test('v1.1.4 新对局：第1回合发育期，双方抽2张、能量3、牌库23', () => {
  const s = E.createDuel({ seed: 12345 });
  eq(s.turn, 1); eq(s.phase, 'develop'); eq(s.status, 'programming');
  eq(s.you.hand.length, 2); eq(s.foe.hand.length, 2);
  eq(s.you.deck.length, 23); eq(s.foe.deck.length, 23);
  eq(s.you.energy, 3); eq(s.you.energyCap, 3);
  eq(s.you.hp, 40); eq(s.maxHp, 40);
  eq(s.you.shield, 0);
});
test('同种子可复现，不同种子不同', () => {
  const a = E.createDuel({ seed: 99 }), b = E.createDuel({ seed: 99 }), c = E.createDuel({ seed: 100 });
  eq(a.you.hand.map(h => h.card), b.you.hand.map(h => h.card));
  eq(a.foe.hand.map(h => h.card), b.foe.hand.map(h => h.card));
  ok(a.you.hand.map(h => h.card).join() !== c.you.hand.map(h => h.card).join() || a.foe.hand.map(h => h.card).join() !== c.foe.hand.map(h => h.card).join());
});
test('playTurn：消耗手牌、扣除能量、所用牌进入回收区，状态变为 resolved', () => {
  const s = E.createDuel({ seed: 3 });
  s.you.hand = [{ uid: 'a1', card: 'shot' }, { uid: 'a2', card: 'heal' }];
  s.foe.hand = [{ uid: 'b1', card: 'shield' }, { uid: 'b2', card: 'shot' }];
  s.you.energy = 10; s.foe.energy = 10; s.you.hp = 30; s.foe.hp = 30; s.you.shield = 0; s.foe.shield = 0;
  const res = E.playTurn(s, [s.you.hand[0]], [s.foe.hand[0]]);
  eq(s.status, 'resolved');
  eq(s.you.hand.map(h => h.uid), ['a2']);
  eq(s.foe.hand.map(h => h.uid), ['b2']);
  eq(s.you.discard, ['shot']);
  eq(s.foe.discard, ['shield']);
  eq(s.you.energy, 9); // v1.1.3：普通子弹 1 费
  eq(s.foe.energy, 9); // 护盾 1 费
  // 时刻1：对手盾 +7；你的 shot 5 → 盾 2，生命 30
  eq(s.foe.shield, 2); eq(s.foe.hp, 30); eq(s.you.hp, 30);
  eq(s.lastResult, res);
  eq(s.stats.you.hpDamageDealt, 0);
  eq(s.stats.you.shieldsBroken, 5);
});
test('playTurn 拒绝非法程序 / 非手牌 / 重复手牌（空程序现已合法，见空过测试）', () => {
  const s = E.createDuel({ seed: 4 });
  s.you.hand = [{ uid: 'a1', card: 'shot' }];
  s.foe.hand = [{ uid: 'b1', card: 'shot' }];
  s.you.energy = 10; s.foe.energy = 10;
  assert.throws(() => E.playTurn(s, [s.you.hand[0]], [s.foe.hand[0], s.foe.hand[0]]));
  assert.throws(() => E.playTurn(s, [s.you.hand[0], s.you.hand[0]], [s.foe.hand[0]]));
  const fake = { uid: 'zzz', card: 'shot' };
  assert.throws(() => E.playTurn(s, [fake], [s.foe.hand[0]]));
  eq(s.status, 'programming');
  // 非法后状态不应被改变
  eq(s.you.hand.length, 1);
});
test('advanceTurn：回合+1、清空程序、重新回能、按阶段抽牌', () => {
  const s = E.createDuel({ seed: 5 });
  // 伪造到第 3 回合结束前：直接设置手牌让流程可控
  s.turn = 3; s.status = 'resolved'; s.you.program = [{ uid: 'x', card: 'shot' }]; s.foe.program = [{ uid: 'y', card: 'shot' }];
  s.you.energy = 3; s.foe.energy = 3;
  const hb = s.you.hand.length;
  const db = s.you.deck.length;
  E.advanceTurn(s);
  eq(s.turn, 4); eq(s.phase, 'mature'); eq(s.status, 'programming');
  eq(s.you.program, []); eq(s.foe.program, []);
  eq(s.you.energy, 5); eq(s.you.energyCap, 5);
  eq(s.you.hand.length, Math.min(6, hb + 3));
  eq(s.you.deck.length, db - Math.min(3, Math.max(0, 6 - hb)));
});
test('第 10 回合结束进入死斗：抽 6、能量 8、编程上限 6', () => {
  const s = E.createDuel({ seed: 6 });
  s.turn = 10; s.status = 'resolved'; s.you.hand = []; s.foe.hand = []; s.you.energy = 0; s.foe.energy = 0;
  E.advanceTurn(s);
  eq(s.turn, 11); eq(s.phase, 'deathmatch');
  eq(s.you.energy, 8); eq(s.foe.energy, 8);
  eq(E.phaseForTurn(s.turn).capacity, 6);
  eq(s.you.hand.length, 6); eq(s.foe.hand.length, 6);
});
test('牌库抽空时，回收区洗回牌库', () => {
  const s = E.createDuel({ seed: 8 });
  s.you.deck = []; s.you.discard = ['shot', 'heal', 'shield']; s.you.hand = [];
  const r = E.drawOne(s, 'you');
  ok(r && !r.burned);
  eq(s.you.hand.length, 1); eq(s.you.deck.length, 2); eq(s.you.discard.length, 0);
});
test('牌库与回收区都空则抽不到（不报错）', () => {
  const s = E.createDuel({ seed: 8 });
  s.you.deck = []; s.you.discard = []; s.you.hand = [];
  eq(E.drawOne(s, 'you'), null);
});
test('成熟期基础手牌上限 6：第 7 张直接进入回收区（爆牌）', () => {
  const s = E.createDuel({ seed: 9 });
  s.turn = 4; s.you.handLimit = E.baseHandLimitForTurn(4);
  eq(s.you.handLimit, 6);
  s.you.hand = []; for (let i = 0; i < 6; i++) s.you.hand.push({ uid: 'h' + i, card: 'shot' });
  s.you.deck = ['heal']; s.you.discard = [];
  const r = E.drawOne(s, 'you');
  eq(r.burned, true); eq(s.you.hand.length, 6); eq(s.you.discard, ['heal']);
});
test('支线允许留空（allowPartialBranch）：分裂单独写入也可执行', () => {
  const a = E.analyzeProgram(['shot', 'split', 'heal'], { capacity: 6, energy: 20, allowPartialBranch: true });
  ok(a.ok, JSON.stringify(a.errors));
  eq(a.pendingBranchMissing, 1);
  eq(a.branches[0].cards.map(c => c.card), ['heal']);
  const strict = E.analyzeProgram(['shot', 'split', 'heal'], { capacity: 6, energy: 20 });
  ok(!strict.ok);
  // playTurn 允许支线留空
  const s = E.createDuel({ seed: 21 });
  s.turn = 4; s.you.energy = 20; s.foe.energy = 20;
  s.you.hand = [{ uid: 'a', card: 'split' }, { uid: 'b', card: 'heal' }];
  s.foe.hand = [{ uid: 'c', card: 'shield' }];
  s.you.hp = 20; s.foe.hp = 30;
  ok(E.analyzeProgram(s.you.hand, { capacity: 6, energy: 20 }).errors.length > 0);
  E.playTurn(s, [s.you.hand[0]], [s.foe.hand[0]]); // 只写 1 张分裂，支线空 2 格
  eq(s.status, 'resolved');
  eq(s.you.discard, ['split']);
  eq(s.foe.hp, 30); // 空支线不产生任何效果
  eq(s.foe.shield, 7);
});
test('无可编写的卡牌：能量不足或手牌为空', () => {
  const s = E.createDuel({ seed: 10 });
  s.turn = 4; s.you.energy = 20; s.you.hand = [{ uid: 'x', card: 'split' }, { uid: 'y', card: 'split' }, { uid: 'z', card: 'split' }];
  eq(E.hasAnyLegalProgram(s, 'you'), true); // 单独一张分裂也可以写（支线留空）
  s.you.hand = [{ uid: 'x', card: 'split' }, { uid: 'y', card: 'heal' }, { uid: 'z', card: 'shield' }];
  eq(E.hasAnyLegalProgram(s, 'you'), true);
  s.you.hand = [{ uid: 'x', card: 'shot' }];
  s.you.energy = 0; // v1.1.3：普通子弹 1 费，0 能量才不可写
  eq(E.hasAnyLegalProgram(s, 'you'), false);
  s.you.hand = [];
  s.you.energy = 20;
  eq(E.hasAnyLegalProgram(s, 'you'), false);
});
test('抽牌后无可编写的卡牌 → 立即判负（winReason no_playable）', () => {
  const s = E.createDuel({ seed: 11 });
  s.turn = 5; s.status = 'resolved';
  s.you.hand = []; s.you.deck = []; s.you.discard = [];
  s.foe.hand = []; s.foe.deck = []; s.foe.discard = ['shot', 'shot', 'shot'];
  E.advanceTurn(s);
  eq(s.status, 'over');
  eq(s.winner, 'foe');
  eq(s.winReason, 'no_playable');
});
test('previewSolo：不推进回合、不结算侵蚀、给出预计数值', () => {
  const s = dmgState(30, 30, 0, 6, 11);
  const p = E.previewSolo(s, ['pierce', 'shot']);
  eq(p.shieldDamage, 6);
  eq(p.hpDamage, 6); // v1.1.4：穿甲9破6盾，溢出3÷3↑=1，随后 shot 5 → 共 6 点生命
  eq(p.lethal, false);
  eq(s.foe.hp, 30); eq(s.you.hp, 30); eq(s.turn, 11);
  eq(p.frames.some(f => f.type === 'erosion'), false);
});
test('previewSolo：护盾、治疗与击杀预测', () => {
  const s = dmgState(28, 5, 0, 0);
  const p = E.previewSolo(s, ['shot', 'shield', 'heal', 'heal']);
  eq(p.lethal, true); // 第一击就把 5 血的对手打死，后续不再发生
  eq(p.hpDamage, 5);
  eq(p.shieldGain, 0);
  eq(p.heal, 0);
});
test('appendInfo 判断能否追加', () => {
  const s = E.createDuel({ seed: 12 });
  s.turn = 4; s.you.energy = 5; s.you.energyCap = 20;
  const a = E.appendInfo(s, 'you', [], { uid: 'q', card: 'split' });
  ok(a.ok); ok(!a.analysis.ok); // 可以先写分裂，等待补支线
  const b = E.appendInfo(s, 'you', [{ uid: 'q', card: 'split' }], { uid: 'r', card: 'split' });
  ok(!b.ok);
  const c = E.appendInfo(s, 'you', [{ uid: 'q', card: 'split' }], { uid: 'r', card: 'pierce' });
  ok(c.ok);
});

console.log('\n[7] v1.0.1：瞬发分裂、空位跳过、提前结算、可编辑序列');
test('分裂在 t0 瞬发：无主牌时出现 tick0 的 instant 事件', () => {
  const a = E.analyzeProgram(['split'], { capacity: 6, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.events.filter(e => e.line === 'instant').map(e => [e.tick, e.card]), [[0, 'split']]);
  eq(a.maxTick, 0);
  eq(a.main.length, 0);
  const r = E.resolveDuel(dmgState(30, 30, 0, 0), ['split'], []);
  eq(r.frames.length, 1);
  eq(r.frames[0].tick, 0);
  ok(r.frames[0].events.some(e => e.outcome.type === 'instant'));
  eq([r.final.you.hp, r.final.foe.hp], [30, 30]);
});
test('分裂瞬发与主牌同刻：不推迟后面的指令', () => {
  const a = E.analyzeProgram(['shot', 'split', 'pierce', 'shield'], { capacity: 6, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.events.filter(e => e.line === 'instant').map(e => e.tick), [1]);
  eq(a.events.filter(e => e.line === 'main').map(e => [e.card, e.tick]), [['shot', 1]]);
  eq(a.events.filter(e => e.line === 'branch').map(e => [e.card, e.tick]), [['pierce', 2], ['shield', 3]]);
  const r = E.resolveDuel(dmgState(30, 30, 0, 0), ['shot', 'split', 'pierce', 'shield'], []);
  eq(r.frames.map(f => f.tick), [1, 2, 3]);
  ok(r.frames[0].events.some(e => e.outcome.type === 'instant'));
  eq(r.final.foe.hp, 22);
  eq(r.final.you.shield, 7);
});
test('等待占槽并消耗 1 个时点：主时间前进、本时点不结算、不耗能', () => {
  const a = E.analyzeProgram([null, 'shot', null, null, 'shot', null], { capacity: 6, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.events.map(e => [e.card, e.tick]), [['wait', 1], ['shot', 2], ['wait', 3], ['wait', 4], ['shot', 5], ['wait', 6]]);
  eq(a.capacityUsed, 6); // 2 张主指令 + 4 条等待 = 6 个槽位
  eq(a.emptyInstructions, 4);
  eq(a.waitCount, 4);
  eq(a.energyUsed, 2); // 两张根源卡各 1 费
  eq(a.maxTick, 6);
  eq(a.tokenCount, 6); // 2 张主牌 + 4 条等待
  eq(a.main.map(e => [e.card, e.tick]), [['shot', 2], ['shot', 5]]);
  const over = E.analyzeProgram([null, 'shot', null, null, 'shot', null], { capacity: 5, energy: 20, allowPartialBranch: true });
  ok(!over.ok);
  ok(over.errors.some(e => e.code === 'CAPACITY'));
  eq(over.capacityUsed, 6);
});
test('支线空格被跳过：后面的牌接着从已用时间起算', () => {
  // flat: split + 支线格 [null, pierce] + 主牌 shot
  const a = E.analyzeProgram(['split', null, 'pierce', 'shot'], { capacity: 6, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.branches[0].slots[0], null);
  eq(a.branches[0].cards.map(e => [e.card, e.slot, e.tick]), [['pierce', 1, 1]]);
  eq(a.main.map(e => [e.card, e.tick]), [['shot', 1]]);
  eq(a.events.filter(e => e.tick === 0).map(e => e.card), ['split']);
  eq(a.events.filter(e => e.tick === 1).map(e => e.card).sort(), ['pierce', 'shot']);
});
test('Board 快速装填：开放支线优先，随后回到主序列末尾', () => {
  const s = E.createDuel({ seed: 31 }); s.turn = 4; s.you.energy = 20;
  s.you.hand = [{ uid: 'a', card: 'shot' }, { uid: 'b', card: 'split' }, { uid: 'c', card: 'pierce' }, { uid: 'd', card: 'shield' }, { uid: 'e', card: 'heal' }];
  const board = { cells: [] };
  eq(E.boardQuickAdd(board, s.you.hand[0], { capacity: 6, energy: 20 }).action, 'append-main');
  eq(E.boardQuickAdd(board, s.you.hand[1], { capacity: 6, energy: 20 }).action, 'new-fork');
  eq(E.boardQuickAdd(board, s.you.hand[2], { capacity: 6, energy: 20 }).action, 'branch');
  eq(E.boardQuickAdd(board, s.you.hand[3], { capacity: 6, energy: 20 }).action, 'branch');
  eq(E.boardQuickAdd(board, s.you.hand[4], { capacity: 6, energy: 20 }).action, 'append-main');
  eq(board.cells.map(c => c.type), ['card', 'split', 'card']);
  eq(board.cells[1].branch.map(t => t && t.card), ['pierce', 'shield']);
  eq(E.boardMainCount(board), 2);
  eq(E.boardEnergyUsed(board), 3); // v1.1.4：shot 1 + split 1 + 支线 pierce/shield 各 0 + heal 1 = 3
});
test('提前结算支线：剩余空位被跳过且不再自动装填，可恢复', () => {
  const board = { cells: [{ type: 'split', uid: 's', card: 'split', branch: [{ uid: 'a', card: 'shot' }, null], closed: false }] };
  eq(E.boardFindOpenBranch(board).slot, 1);
  eq(E.boardToggleBranch(board, 0), true);
  eq(board.cells[0].closed, true);
  eq(E.boardFindOpenBranch(board), null);
  eq(E.boardQuickAdd(board, { uid: 'n', card: 'heal' }, { capacity: 6, energy: 20 }).action, 'append-main');
  eq(board.cells.map(c => c.type), ['split', 'card']);
  E.boardToggleBranch(board, 0);
  eq(E.boardFindOpenBranch(board).slot, 1);
  eq(E.boardQuickAdd(board, { uid: 'm', card: 'shield' }, { capacity: 6, energy: 20 }).action, 'branch');
  eq(board.cells[0].branch.map(t => t && t.card), ['shot', 'shield']);
});
test('卸下：主牌 → 空位，支线牌 → 清空，分裂 → 连同支线删格', () => {
  const board = { cells: [{ type: 'card', uid: '1', card: 'shot' }, { type: 'split', uid: '2', card: 'split', branch: [{ uid: '3', card: 'heal' }, { uid: '4', card: 'pierce' }], closed: false }, { type: 'card', uid: '5', card: 'shot' }] };
  eq(E.boardRemoveUid(board, '1'), true); eq(board.cells[0].type, 'gap');
  eq(E.boardRemoveUid(board, '3'), true); eq(board.cells[1].branch[0], null);
  eq(E.boardRemoveUid(board, '4'), true); eq(board.cells[1].branch[1], null);
  eq(E.boardRemoveUid(board, '2'), true); eq(board.cells.length, 2);
});
test('等待占槽：主指令 + 等待 ≤ 上限；分裂与支线不计', () => {
  const board = { cells: [
    { type: 'card', uid: 'a', card: 'shot' },
    { type: 'gap' }, { type: 'gap' },
    { type: 'split', uid: 's', card: 'split', branch: [{ uid: 'b', card: 'pierce' }, null], closed: false }
  ] };
  eq(E.boardSlotCount(board), 3);
  eq(E.boardMainCount(board), 1);
  const a = E.analyzeProgram(board, { capacity: 3, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.capacityUsed, 3);
  eq(a.emptyInstructions, 2);
  const over = E.analyzeProgram(board, { capacity: 2, energy: 20, allowPartialBranch: true });
  ok(!over.ok);
  ok(over.errors.some(e => e.code === 'CAPACITY'));
});
test('等待占满槽位后点击追加会被拒绝；有开放支线时仍可填支线', () => {
  const board = { cells: [{ type: 'card', uid: 'a', card: 'shot' }, { type: 'gap' }, { type: 'gap' }] };
  const res = E.boardQuickAdd(board, { uid: 'n', card: 'heal' }, { capacity: 3, energy: 20 });
  eq(res.ok, false);
  eq(res.code, 'CAPACITY');
  const board2 = { cells: [
    { type: 'gap' }, { type: 'gap' }, { type: 'gap' },
    { type: 'split', uid: 's', card: 'split', branch: [null, null], closed: false }
  ] };
  const res2 = E.boardQuickAdd(board2, { uid: 'n', card: 'heal' }, { capacity: 3, energy: 20 });
  ok(res2.ok);
  eq(res2.action, 'branch');
  eq(E.boardSlotCount(board2), 3); // 支线不占槽
});
test('等待使后续主牌晚 1 个时刻且产生无结算等待帧；伤害总和不变', () => {
  const s = dmgState(30, 30, 0, 0);
  const a = E.resolveDuel(s, [null, 'shot', null, 'shot', null], []);
  const b = E.resolveDuel(s, ['shot', 'shot'], []);
  eq(a.frames.map(f => f.tick), [1, 2, 3, 4, 5]);
  eq(b.frames.map(f => f.tick), [1, 2]);
  eq(a.analyses.you.events.filter(e => e.card === 'shot').map(e => e.tick), [2, 4]);
  eq(a.frames[0].events.map(e => e.outcome.type), ['wait']);
  eq(a.frames[0].after, a.frames[0].before);
  eq(a.frames[1].events.map(e => e.card), ['shot']);
  eq(a.final, b.final);
  eq(a.final.foe.hp, 20);
});
test('Board 主指令计数不含分裂与支线；flattenBoard 回放编译', () => {
  const board = { cells: [
    { type: 'card', uid: '1', card: 'shot' },
    { type: 'split', uid: '2', card: 'split', branch: [{ uid: '3', card: 'pierce' }, { uid: '4', card: 'shield' }], closed: false },
    { type: 'card', uid: '5', card: 'shot' }
  ] };
  eq(E.boardMainCount(board), 2);
  eq(E.boardEntries(board).map(t => t.card), ['shot', 'split', 'pierce', 'shield', 'shot']);
  eq(E.flattenBoard(board).length, 5); // card + split + 2 branch slots + card
  const a = E.analyzeProgram(board, { capacity: 2, energy: 20, allowPartialBranch: true });
  ok(a.ok);
  eq(a.capacityUsed, 2);
  eq(a.events.filter(e => e.line === 'instant').length, 1);
  eq(a.events.filter(e => e.line === 'branch').map(e => e.card), ['pierce', 'shield']);
});
test('等待 + 提前结算 + 卸下后的 Board 仍可结算并进入回收区', () => {
  const board = { cells: [{ type: 'gap' }, { type: 'card', uid: 'x1', card: 'shot' }, { type: 'gap' }] };
  const s = E.createDuel({ seed: 32 }); s.turn = 4; s.you.energy = 20; s.foe.energy = 20;
  s.you.hand = [{ uid: 'x1', card: 'shot' }, { uid: 'y1', card: 'shot' }];
  s.foe.hand = [{ uid: 'f1', card: 'shield' }];
  s.you.hp = 30; s.foe.hp = 30; s.you.shield = 0; s.foe.shield = 0;
  const flat = E.flattenBoard(board);
  const r = E.playTurn(s, flat, [s.foe.hand[0]]);
  eq(s.status, 'resolved');
  eq(r.analyses.you.maxTick, 3); // 等待 t1、子弹 t2、等待 t3
  eq(r.frames.map(f => f.tick), [1, 2, 3]);
  eq(s.you.hand.map(h => h.uid), ['y1']);
  eq(s.you.discard, ['shot']);
  eq(s.foe.shield, 2); // 护盾 +7 - 普通子弹 5
});

console.log('\n[8] 允许空过（不放任何卡牌）');
test('空过：双方都不装填任何牌合法，无结算帧，手牌与能量不变', () => {
  const s = E.createDuel({ seed: 41 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 20; s.foe.energy = 20;
  s.you.hand = [{ uid: 'a', card: 'shot' }];
  s.foe.hand = [{ uid: 'b', card: 'shield' }];
  const r = E.playTurn(s, [], []);
  eq(s.status, 'resolved');
  eq(r.winner, null);
  eq(r.frames.length, 0);
  eq(r.maxTick, 0);
  eq(s.you.energy, 20);
  eq(s.foe.energy, 20);
  eq(s.you.hand.map(h => h.uid), ['a']);
  eq(s.foe.hand.map(h => h.uid), ['b']);
  eq(s.you.discard, []);
  eq(s.foe.discard, []);
  eq(s.stats.you.cardsPlayed, 0);
  E.advanceTurn(s);
  eq(s.turn, 5);
  eq(s.status, 'programming');
});
test('空过：己方不放任何牌，对手的指令照常结算', () => {
  const s = E.createDuel({ seed: 42 });
  s.you.energy = 10; s.foe.energy = 10;
  s.you.hand = [{ uid: 'a', card: 'shot' }];
  s.foe.hand = [{ uid: 'b', card: 'shield' }];
  s.you.hp = 40; s.foe.hp = 40; s.you.shield = 0; s.foe.shield = 0;
  const r = E.playTurn(s, [], [s.foe.hand[0]]);
  eq(s.status, 'resolved');
  eq(r.frames.length, 1);
  eq(r.final.you, { hp: 40, shield: 0 });
  eq(r.final.foe, { hp: 40, shield: 7 });
  eq(s.you.hand.length, 1);
  eq(s.you.discard, []);
  eq(s.you.energy, 10);
  eq(s.foe.discard, ['shield']);
  eq(s.foe.energy, 9); // v1.1.3：护盾 1 费
});
test('只有等待的序列：占槽、每张消耗 1 个时点、不结算、不耗手牌与能量', () => {
  const s = E.createDuel({ seed: 43 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 20; s.foe.energy = 20;
  s.you.hand = [{ uid: 'a', card: 'shot' }];
  s.foe.hand = [{ uid: 'b', card: 'shot' }];
  s.you.hp = 40; s.foe.hp = 40; s.you.shield = 0; s.foe.shield = 0;
  const r = E.playTurn(s, [null, null], []);
  eq(s.status, 'resolved');
  eq(r.frames.length, 2);
  eq(r.frames.map(f => f.tick), [1, 2]);
  eq(r.frames.every(f => f.events.length === 1 && f.events[0].outcome.type === 'wait'), true);
  eq(r.frames[1].after, r.frames[0].after);
  eq(r.analyses.you.capacityUsed, 2);
  eq(r.analyses.you.emptyInstructions, 2);
  eq(r.analyses.you.waitCount, 2);
  eq(r.analyses.you.energyUsed, 0);
  eq(r.analyses.you.maxTick, 2);
  eq(r.final.you, { hp: 40, shield: 0 });
  eq(r.final.foe, { hp: 40, shield: 0 });
  eq(s.you.energy, 20);
  eq(s.you.discard, []);
  eq(s.you.hand.map(h => h.uid), ['a']);
});
test('死斗期双方空过：仍然在回合结束时结算侵蚀', () => {
  const s = E.createDuel({ seed: 44 });
  s.turn = 11; s.phase = 'deathmatch'; s.you.energy = 40; s.foe.energy = 40;
  s.you.hand = [{ uid: 'a', card: 'shot' }];
  s.foe.hand = [{ uid: 'b', card: 'shot' }];
  s.you.hp = 20; s.foe.hp = 20; s.you.shield = 0; s.foe.shield = 0;
  const r = E.playTurn(s, [], []);
  eq(r.frames.length, 1);
  eq(r.frames[0].type, 'erosion');
  eq(r.frames[0].amount, 1);
  eq(r.final.you.hp, 19);
  eq(r.final.foe.hp, 19);
  eq(s.status, 'resolved');
});

console.log('\n[9] v1.0.2：护盾 7、治疗成长与烧毁');
test('治疗牌抽到时 4/持有0；之后每个回合开始 5/1、6/2；第三次未打出则烧毁', () => {
  const s = E.createDuel({ seed: 51 });
  s.turn = 4; s.status = 'resolved';
  s.you.hand = [{ uid: 'h1', card: 'heal', healAmount: 4, heldTurns: 0 }];
  s.you.deck = ['shot', 'shot', 'heal']; s.you.discard = [];
  s.foe.hand = []; s.foe.deck = Array(20).fill('shot'); s.foe.discard = [];
  E.advanceTurn(s); // 第 5 回合，抽 3
  let h = s.you.hand.find(x => x.uid === 'h1');
  ok(h); eq(h.healAmount, 5); eq(h.heldTurns, 1);
  let drawn = s.you.hand.find(x => x.uid !== 'h1' && x.card === 'heal');
  ok(drawn); eq(drawn.healAmount, 4); eq(drawn.heldTurns, 0); // 抽到当回合不成长
  eq(s.turnInfo.healBurned.you.length, 0);
  // 让 h1 继续留手；清掉其他手牌、补牌库，模拟又过一回合
  s.you.hand = [h]; s.you.deck = ['shot', 'shot', 'shot']; s.you.discard = []; s.status = 'resolved';
  E.advanceTurn(s); // 第 6 回合
  h = s.you.hand.find(x => x.uid === 'h1'); ok(h);
  eq(h.healAmount, 6); eq(h.heldTurns, 2);
  s.you.hand = [h]; s.you.deck = ['shot', 'shot', 'shot']; s.you.discard = []; s.status = 'resolved';
  E.advanceTurn(s); // 第 7 回合：连续 3 回合未打出（5、6、7 回合开始各计一次）
  eq(s.you.hand.some(x => x.uid === 'h1'), false);
  eq(s.you.burned.map(x => x.uid), ['h1']);
  eq(s.turnInfo.healBurned.you.length, 1);
  eq(s.turnInfo.healBurned.you[0].uid, 'h1');
  eq(s.you.discard.length, 0); // 烧毁不进回收区
  // 烧毁的牌不会通过洗回牌库重新出现
  s.you.deck = []; s.you.discard = []; s.you.hand = [];
  eq(E.drawOne(s, 'you'), null);
  eq(s.you.burned.map(x => x.uid), ['h1']);
});
test('治疗按实例当前治疗量结算，Board / 扁平化 / 预览都不丢成长值', () => {
  const s = E.createDuel({ seed: 52 });
  s.turn = 4; s.you.energy = 20; s.you.hp = 30; s.foe.hp = 30; s.you.shield = 0; s.foe.shield = 0;
  const r = E.resolveDuel(s, [{ uid: 'hx', card: 'heal', healAmount: 6 }], []);
  eq(r.final.you.hp, 36);
  eq(r.frames[0].events.find(e => e.card === 'heal').outcome.nominal, 6);
  const p = E.previewSolo(s, [{ uid: 'hy', card: 'heal', healAmount: 5 }], 'you');
  eq(p.heal, 5);
  const board = { cells: [{ type: 'gap' }, { type: 'card', uid: 'hb', card: 'heal', healAmount: 6 }] };
  eq(E.boardEntries(board)[0].healAmount, 6);
  eq(E.flattenBoard(board)[1].healAmount, 6);
  eq(E.cloneBoard(board).cells[1].healAmount, 6);
  eq(E.resolveDuel(s, E.flattenBoard(board), []).final.you.hp, 36);
  const legacy = E.resolveDuel(s, [{ uid: 'legacy', card: 'heal' }], []); // 旧手牌缺省 → 基础值 4
  eq(legacy.final.you.hp, 34);
  const board2 = { cells: [] };
  E.boardQuickAdd(board2, { uid: 'hq', card: 'heal', healAmount: 5 }, { capacity: 6, energy: 20 });
  eq(board2.cells[0].healAmount, 5);
  // playTurn：按手牌当前治疗量结算，并正常进入回收区
  s.you.hand = [{ uid: 'hh', card: 'heal', healAmount: 6, heldTurns: 2 }];
  s.foe.hand = [];
  const res = E.playTurn(s, [s.you.hand[0]], []);
  eq(res.final.you.hp, 36);
  eq(s.you.discard, ['heal']);
  eq(s.you.burned, []);
});
test('治疗在本回合被打出后，不会在回合开始成长或烧毁；新抽到的治疗重新从 4 开始', () => {
  const s = E.createDuel({ seed: 53 });
  s.turn = 4; s.you.energy = 20; s.foe.energy = 20;
  s.you.hp = 20; s.foe.hp = 30;
  s.you.hand = [{ uid: 'h0', card: 'heal', healAmount: 6, heldTurns: 2 }];
  s.foe.hand = [{ uid: 'f0', card: 'shot' }];
  E.playTurn(s, [s.you.hand[0]], [s.foe.hand[0]]);
  eq(s.you.discard, ['heal']);
  eq(s.you.burned, []);
  const before = s.you.hp;
  E.advanceTurn(s); // 新回合：回收区洗回牌库后可能再抽到治疗，但应是新的 4/0 实例
  eq(s.turnInfo.healBurned.you.length, 0);
  s.you.hand.filter(h => h.card === 'heal').forEach(h => {
    eq(h.heldTurns, 0);
    eq(h.healAmount, 4);
  });
  ok(s.you.hp >= before); // 没有因上一张治疗再成长而额外变化（此年龄不计）
});

console.log('\n[10] v1.1.0：即时法术、牌库 25、卡组限制');
test('牌库限制：25 张上限、单种即时法术最多 2 张、卡组槽 5 个', () => {
  eq(E.DECK_LIMIT, 25);
  eq(E.QUICK_LIMIT, 10);
  eq(E.QUICK_COPY_LIMIT, 2);
  eq(E.DECK_SLOT_LIMIT, 5);
  const tooMany = E.validateDeck(Array(26).fill('shot'));
  ok(!tooMany.ok);
  ok(tooMany.errors.some(e => e.code === 'DECK_LIMIT'));
  eq(tooMany.count, 26);
  const copies = E.validateDeck(Array(20).fill('shot').concat(['scripture', 'scripture', 'scripture']));
  ok(!copies.ok);
  ok(copies.errors.some(e => e.code === 'QUICK_COPIES'));
  eq(copies.quickCount, 3);
  const empty = E.validateDeck([]);
  ok(!empty.ok);
  ok(empty.errors.some(e => e.code === 'EMPTY'));
  const unknown = E.validateDeck(['shot', 'nope']);
  ok(!unknown.ok);
  ok(unknown.errors.some(e => e.code === 'UNKNOWN'));
  const good = E.validateDeck(Array(17).fill('shot').concat(['scripture', 'scripture', 'meditate', 'meditate', 'memory', 'memory', 'recall', 'recall']));
  ok(good.ok, JSON.stringify(good.errors));
  eq(good.count, 25);
  eq(good.quickCount, 8);
  eq(good.quickCounts, { scripture: 2, meditate: 2, memory: 2, recall: 2 });
});

test('即时法术不能写入魔杖；可支付时不会被判「无牌可编」', () => {
  const s = E.createDuel({ seed: 61 });
  s.you.hand = [{ uid: 'q1', card: 'scripture' }, { uid: 'q2', card: 'memory' }];
  s.you.energy = 10;
  eq(E.hasAnyLegalProgram(s, 'you'), true);
  const a = E.analyzeProgram([s.you.hand[0]], { capacity: 3, energy: 10, allowPartialBranch: true });
  ok(!a.ok);
  ok(a.errors.some(e => e.code === 'QUICK_NOT_WAND'));
  const add = E.boardQuickAdd({ cells: [] }, s.you.hand[0], { capacity: 3, energy: 10 });
  eq(add.ok, false);
  eq(add.code, 'QUICK_NOT_WAND');
  eq(E.hasAnyLegalProgram(s, 'you'), true); // 仍能直接释放任意一张
  s.you.energy = 0;
  eq(E.hasAnyLegalProgram(s, 'you'), false);
});

test('经文：即时抽 2、耗 1 能量、随后进回收区，卡牌实例不进入魔杖', () => {
  const s = E.createDuel({ seed: 62 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'q', card: 'scripture' }, { uid: 'h', card: 'shot' }];
  s.you.deck = ['shot', 'shield', 'pierce']; // 顶牌 pierce，下一张 shield
  s.you.discard = [];
  const r = E.castInstant(s, 'you', 'q');
  ok(r.ok); eq(r.needsChoice, false); eq(r.card, 'scripture');
  eq(r.drawn, ['pierce', 'shield']);
  eq(s.you.energy, 9);
  eq(s.you.hand.map(h => h.card), ['shot', 'pierce', 'shield']);
  eq(s.you.deck, ['shot']);
  eq(s.you.discard, ['scripture']);
  eq(s.stats.you.cardsPlayed, 1);
  eq(s.turnInfo.instantPlays.you.map(x => x.card), ['scripture']);
  eq(s.turnInfo.instantPlays.foe, []);
  // 已释放的牌不在手牌、不能再次释放
  assert.throws(() => E.castInstant(s, 'you', 'q'));
  // 非即时牌不能直接释放
  assert.throws(() => E.castInstant(s, 'you', 'h'));
});

test('经文抽牌受当前手牌上限约束（发育期 4）：溢出牌进回收区', () => {
  const s = E.createDuel({ seed: 63 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'q', card: 'scripture' }].concat(Array.from({ length: 3 }, (_, i) => ({ uid: 's' + i, card: 'shot' })));
  s.you.deck = ['pierce', 'shield']; // 顶 shield → 手牌，pierce 溢出
  s.you.discard = [];
  s.turnInfo.drawn.you = 0; s.turnInfo.burned.you = 0;
  const r = E.castInstant(s, 'you', 'q');
  eq(r.drawn, ['shield', 'pierce']);
  eq(s.you.hand.length, 4);
  eq(s.you.hand.map(h => h.card).slice(-1), ['shield']);
  eq(s.you.discard, ['pierce', 'scripture']);
  eq(s.turnInfo.drawn.you, 1);
  eq(s.turnInfo.burned.you, 1);
});

test('冥想 v1.1.1：下回合手牌上限 +2（发育）、本回合法杖 2→1；多张叠加', () => {
  const s = E.createDuel({ seed: 64 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'm1', card: 'meditate' }, { uid: 'm2', card: 'meditate' }];
  s.you.deck = Array(10).fill('shot');
  s.you.discard = [];
  const r1 = E.castInstant(s, 'you', 'm1');
  eq(r1.nextTurnHandBonus, 2); eq(r1.nextTurnHandLimit, 6); // 下回合仍发育：4 + 2
  eq(r1.wandPenalty, 1); eq(r1.capacity, 1);
  eq(s.you.nextTurnHandBonus, 2); eq(s.you.wandPenalty, 1);
  eq(E.turnCapacity(s, 'you'), 1);
  eq(s.you.energy, 9);
  const r2 = E.castInstant(s, 'you', 'm2');
  eq(r2.nextTurnHandBonus, 2); eq(r2.nextTurnHandLimit, 8); // 4 + 4
  eq(r2.wandPenalty, 1); eq(r2.capacity, 0);
  eq(s.you.nextTurnHandBonus, 4); eq(s.you.wandPenalty, 2);
  eq(E.turnCapacity(s, 'you'), 0); // 2 − 2×1
  eq(s.you.energy, 8);
  s.status = 'resolved';
  s.you.hand = [];
  s.you.deck = Array(20).fill('shot');
  s.you.discard = [];
  s.foe.hand = [{ uid: 'fs', card: 'shield' }];
  s.foe.deck = ['shot'];
  s.foe.discard = [];
  E.advanceTurn(s); // 第 2 回合仍处发育期：手牌上限 4 + 4 = 8，抽至 8
  eq(s.turn, 2);
  eq(s.you.hand.length, 8);
  eq(s.you.deck.length, 12);
  eq(s.turnInfo.handLimitBonus.you, 4);
  eq(s.turnInfo.handLimit.you, 8);
  eq(s.turnInfo.drawCount.you, 8);
  eq(s.turnInfo.baseDraw.you, 2);
  eq(s.you.nextTurnHandBonus, 0);
  eq(s.you.wandPenalty, 0);
  eq(E.turnCapacity(s, 'you'), 2); // 冥想后的下一回合法杖长度恢复
  // 再下一回合恢复正常：手牌上限回到基础上限 4、常规抽 2（这里先把手牌清空以观察抽牌）
  s.status = 'resolved';
  s.you.hand = [];
  s.you.deck = Array(10).fill('shot');
  s.you.discard = [];
  E.advanceTurn(s);
  eq(s.turn, 3);
  eq(s.you.hand.length, 2);
  eq(s.turnInfo.drawCount.you, 2);
  eq(s.turnInfo.handLimit.you, 4);
  eq(s.turnInfo.handLimitBonus.you, 0);
});

test('冥想随阶段：成熟 +3 / 杖−2，死斗 +4 / 杖−3；手牌加成按下回合阶段', () => {
  // 成熟期施放：本回合法杖 4→2，下回合仍为成熟期 → 手牌上限 +3
  const s = E.createDuel({ seed: 641 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 20;
  s.you.hand = [{ uid: 'm', card: 'meditate' }];
  s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  const r = E.castInstant(s, 'you', 'm');
  eq(r.nextTurnHandBonus, 3); eq(r.nextTurnHandLimit, 9); // 成熟：6 + 3
  eq(r.wandPenalty, 2); eq(r.capacity, 2);
  eq(E.turnCapacity(s, 'you'), 2);
  s.status = 'resolved'; s.you.hand = []; s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  s.foe.hand = [{ uid: 'fs', card: 'shield' }]; s.foe.deck = ['shot']; s.foe.discard = [];
  E.advanceTurn(s); // 第 5 回合成熟期
  eq(s.you.hand.length, 9);
  eq(s.turnInfo.handLimitBonus.you, 3);
  eq(s.turnInfo.drawCount.you, 9);
  eq(s.turnInfo.baseDraw.you, 3);
  eq(E.turnCapacity(s, 'you'), 4);
  // 死斗期施放：本回合法杖 6→3，下回合死斗 → 手牌上限 +4
  const d = E.createDuel({ seed: 642 });
  d.turn = 11; d.phase = 'deathmatch'; d.you.energy = 40;
  d.you.hand = [{ uid: 'md', card: 'meditate' }];
  d.you.deck = Array(20).fill('shot'); d.you.discard = [];
  const dr = E.castInstant(d, 'you', 'md');
  eq(dr.nextTurnHandBonus, 4); eq(dr.nextTurnHandLimit, 12);
  eq(dr.wandPenalty, 3); eq(dr.capacity, 3);
  eq(E.turnCapacity(d, 'you'), 3);
  // 第 3 回合（发育）施放：惩罚按当前发育 −1，但下回合是成熟 → 基础上限 6 + 3
  const c = E.createDuel({ seed: 643 });
  c.turn = 3; c.phase = 'develop'; c.you.energy = 10;
  c.you.hand = [{ uid: 'mc', card: 'meditate' }];
  c.you.deck = Array(20).fill('shot'); c.you.discard = [];
  const cr = E.castInstant(c, 'you', 'mc');
  eq(cr.nextTurnHandBonus, 3); eq(cr.nextTurnHandLimit, 9);
  eq(cr.wandPenalty, 1); eq(cr.capacity, 1);
});

test('记忆：查看牌库顶 3 张，选 1 张进手，其余进回收区；治疗的实例重置为 4/0', () => {
  const s = E.createDuel({ seed: 65 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'm', card: 'memory' }];
  s.you.deck = ['shot', 'pierce', 'shield', 'heal']; // 顶牌依次：heal, shield, pierce
  s.you.discard = [];
  const r = E.castInstant(s, 'you', 'm');
  eq(r.needsChoice, true); eq(r.source, 'deck'); eq(r.options, ['heal', 'shield', 'pierce']);
  eq(s.you.pendingInstant.options, ['heal', 'shield', 'pierce']);
  eq(s.you.energy, 9);
  eq(s.you.hand, []); // 已移出手牌，但尚未进回收区
  eq(s.you.discard, []);
  // 挂起期间不能确认 programming，也不能再释放第二张
  s.you.hand = [{ uid: 's', card: 'shot' }];
  assert.throws(() => E.playTurn(s, [s.you.hand[0]], []));
  s.you.hand = [];
  assert.throws(() => E.castInstant(s, 'you', 'm'));
  const done = E.resolveInstantChoice(s, 'you', 0);
  eq(done.chosen, 'heal');
  eq(s.you.pendingInstant, null);
  eq(s.you.hand.length, 1);
  eq(s.you.hand[0].card, 'heal');
  eq(s.you.hand[0].healAmount, 4);
  eq(s.you.hand[0].heldTurns, 0);
  eq(s.you.discard, ['shield', 'pierce', 'memory']); // 其余 2 张进回收区，最后才是「记忆」自己
  eq(s.you.deck, ['shot']); // 未被看到的底牌不动
});

test('记忆：牌库不足 3 张时洗回回收区补足；两者都空则空发', () => {
  const s = E.createDuel({ seed: 66 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'm', card: 'memory' }];
  s.you.deck = ['heal'];
  s.you.discard = ['shot', 'shield'];
  const r = E.castInstant(s, 'you', 'm');
  ok(r.needsChoice);
  eq(r.options.length, 3);
  eq(r.options[0], 'heal'); // 原牌库顶先取；回收区洗入后补足另外两张
  eq(r.options.slice(1).sort(), ['shield', 'shot']);
  eq(s.you.deck.length, 0);
  eq(s.you.discard.length, 0);
  const done = E.resolveInstantChoice(s, 'you', 0);
  eq(done.chosen, 'heal');
  eq(s.you.hand.map(h => h.card), ['heal']);
  eq(s.you.discard.slice().sort(), ['memory', 'shield', 'shot']);
  // 牌库和回收区都空：空发并进回收区
  const t = E.createDuel({ seed: 67 });
  t.you.energy = 10;
  t.you.hand = [{ uid: 'm2', card: 'memory' }];
  t.you.deck = [];
  t.you.discard = [];
  const fr = E.castInstant(t, 'you', 'm2');
  eq(fr.fizzled, true); eq(fr.needsChoice, false);
  eq(t.you.discard, ['memory']);
  eq(t.you.energy, 9);
  eq(t.you.pendingInstant, null);
});

test('回流：从回收区最近 3 张选 1 张，其余按原顺序放回；回流自身不会被选到', () => {
  const s = E.createDuel({ seed: 68 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'r', card: 'recall' }];
  s.you.deck = ['shot'];
  s.you.discard = ['shot', 'pierce', 'shield', 'heal'];
  const r = E.castInstant(s, 'you', 'r');
  eq(r.needsChoice, true); eq(r.source, 'discard'); eq(r.options, ['heal', 'shield', 'pierce']);
  eq(s.you.discard, ['shot']); // 候选已暂时取出；更早的回收区牌不动
  eq(s.you.energy, 9);
  const done = E.resolveInstantChoice(s, 'you', 1); // 选 shield
  eq(done.chosen, 'shield');
  eq(s.you.hand.map(h => h.card), ['shield']);
  eq(s.you.discard, ['shot', 'pierce', 'heal', 'recall']); // 其余放回：先 pierce、heal，再回流自己
  eq(s.you.pendingInstant, null);
});

test('回流取回治疗时为全新实例 4/0；回收区为空则空发', () => {
  const s = E.createDuel({ seed: 69 });
  s.you.energy = 10;
  s.you.hand = [{ uid: 'r', card: 'recall' }];
  s.you.deck = ['shot', 'shot'];
  s.you.discard = ['heal'];
  const r = E.castInstant(s, 'you', 'r');
  eq(r.options, ['heal']);
  const done = E.resolveInstantChoice(s, 'you', 0);
  eq(done.chosen, 'heal');
  eq(s.you.hand[0].healAmount, 4);
  eq(s.you.hand[0].heldTurns, 0);
  eq(s.you.discard, ['recall']);
  const t = E.createDuel({ seed: 70 });
  t.you.energy = 10;
  t.you.hand = [{ uid: 'r2', card: 'recall' }];
  t.you.discard = [];
  const fr = E.castInstant(t, 'you', 'r2');
  eq(fr.fizzled, true); eq(fr.needsChoice, false);
  eq(t.you.discard, ['recall']);
});

test('释放即时法术后仍可正常确认：剩余能量沿用、手牌移除、即时牌与魔杖牌都进回收区', () => {
  const s = E.createDuel({ seed: 71 });
  s.turn = 4; s.phase = 'mature';
  s.you.energy = 20; s.foe.energy = 20;
  s.you.hp = 30; s.foe.hp = 30; s.you.shield = 0; s.foe.shield = 0;
  s.you.hand = [{ uid: 'q', card: 'scripture' }, { uid: 'a', card: 'shot' }];
  s.you.deck = ['shield', 'pierce'];
  s.you.discard = [];
  s.foe.hand = [{ uid: 'f1', card: 'shield' }];
  const r = E.castInstant(s, 'you', 'q');
  eq(r.drawn, ['pierce', 'shield']);
  eq(s.you.hand.map(h => h.card), ['shot', 'pierce', 'shield']);
  const shot = s.you.hand.find(h => h.card === 'shot');
  const res = E.playTurn(s, [shot], [s.foe.hand[0]]);
  eq(s.you.energy, 20 - 1 - 1); // 经文 1 + 普通子弹 1（v1.1.3 根源卡）
  eq(s.you.hand.map(h => h.card), ['pierce', 'shield']);
  eq(s.you.discard, ['scripture', 'shot']);
  eq(s.stats.you.cardsPlayed, 2);
  eq(res.frames.map(f => f.tick), [1]);
  ok(!res.frames.some(f => f.events && f.events.some(e => e.card === 'scripture')));
  eq(s.foe.hp, 30); eq(s.foe.shield, 7 - 5);
});

test('即时法术只能在编程阶段释放；能量不足时报错且不改动状态', () => {
  const s = E.createDuel({ seed: 72 });
  s.you.energy = 0;
  s.you.hand = [{ uid: 'q', card: 'scripture' }];
  s.you.discard = [];
  assert.throws(() => E.castInstant(s, 'you', 'q'), /能量不足/);
  eq(s.you.hand.length, 1); eq(s.you.energy, 0); eq(s.you.discard, []);
  s.you.energy = 5;
  s.status = 'resolved';
  assert.throws(() => E.castInstant(s, 'you', 'q'), /编程阶段/);
});

console.log('\n[11] v1.1.1：等待、冥想重做、编程上限 2 / 4 / 6');
test('等待不跳过对手同刻的指令；自己的主牌顺延 1 个时刻', () => {
  const s = dmgState(30, 30, 0, 0);
  const r = E.resolveDuel(s, [null, 'shot'], ['shot', 'shot']);
  eq(r.frames.map(f => f.tick), [1, 2]);
  // t1：你等待、对手普通子弹仍命中 → 你 30→25
  eq(r.frames[0].events.map(e => [e.side, e.card, e.outcome.type]), [['you', 'wait', 'wait'], ['foe', 'shot', 'attack']]);
  eq(r.frames[0].after.you.hp, 25);
  eq(r.frames[0].after.foe.hp, 30);
  // t2：你的普通子弹（被等待推迟）与对手第二发同刻，双方各 −5
  eq(r.frames[1].events.map(e => [e.side, e.card]).sort(), [['foe', 'shot'], ['you', 'shot']]);
  eq(r.final.you.hp, 20);
  eq(r.final.foe.hp, 25); // 对手先命中 1 发（少挨你 1 发：你的那发被等待推迟到 t2）
});

test('纯空过（无等待、无卡牌）仍产生零帧；等待产生的帧不算空过', () => {
  const s = dmgState(30, 30, 0, 0);
  eq(E.resolveDuel(s, [], []).frames.length, 0);
  const w = E.resolveDuel(s, [null], []);
  eq(w.frames.length, 1);
  eq(w.frames[0].events[0].outcome.type, 'wait');
  eq(w.final, { you: { hp: 30, shield: 0 }, foe: { hp: 30, shield: 0 } });
});

test('v1.1.1 三阶段编程上限 2 / 4 / 6 会真正限制 playTurn', () => {
  const s = E.createDuel({ seed: 73 });
  s.turn = 1; s.phase = 'develop'; s.you.energy = 10;
  s.you.hand = [{ uid: 'a', card: 'shot' }, { uid: 'b', card: 'shot' }, { uid: 'c', card: 'shot' }];
  s.foe.hand = [{ uid: 'f', card: 'shield' }]; s.foe.energy = 10;
  assert.throws(() => E.playTurn(s, s.you.hand, []), /超过魔杖编程上限 2 格/);
  const ok = E.playTurn(s, s.you.hand.slice(0, 2), []);
  eq(ok.analyses.you.capacityUsed, 2);
  eq(s.status, 'resolved');
  const m = E.createDuel({ seed: 74 });
  m.turn = 4; m.phase = 'mature'; m.you.energy = 20;
  m.you.hand = Array.from({ length: 5 }, (_, i) => ({ uid: 'm' + i, card: 'shot' }));
  m.foe.hand = [{ uid: 'f', card: 'shield' }]; m.foe.energy = 20;
  assert.throws(() => E.playTurn(m, m.you.hand, []), /超过魔杖编程上限 4 格/);
  eq(E.turnCapacity(m, 'you'), 4);
  m.turn = 11; m.phase = 'deathmatch';
  eq(E.turnCapacity(m, 'you'), 6);
  eq(E.turnCapacity(m, 'foe'), 6);
});

test('冥想后的法杖缩短：engine 有效上限、释放后剩余能量，以及下回合恢复', () => {
  const s = E.createDuel({ seed: 75 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 20;
  s.you.hand = [{ uid: 'mm', card: 'meditate' }];
  s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  E.castInstant(s, 'you', 'mm');
  eq(E.turnCapacity(s, 'you'), 2);
  eq(s.you.energy, 19);
  // 缩短后的有效上限参与 appendInfo / analyzeProgram
  eq(E.appendInfo(s, 'you', [], { uid: 'a', card: 'shot' }).ok, true);
  const three = E.analyzeProgram(['shot', 'shot', 'shot'], { capacity: E.turnCapacity(s, 'you'), energy: s.you.energy });
  ok(!three.ok);
  ok(three.errors.some(e => e.code === 'CAPACITY'));
  s.status = 'resolved'; s.you.hand = []; s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  s.foe.hand = [{ uid: 'fs', card: 'shield' }]; s.foe.deck = ['shot']; s.foe.discard = [];
  E.advanceTurn(s);
  eq(E.turnCapacity(s, 'you'), 4);
  eq(s.you.wandPenalty, 0);
  eq(s.turnInfo.handLimitBonus.you, 3);
});

test('等待可被卡牌替换（wait→shot），替换后不再消耗额外时点', () => {
  const board = { cells: [{ type: 'gap' }] };
  const s = E.createDuel({ seed: 76 });
  s.turn = 1; s.you.energy = 10; s.you.hand = [{ uid: 's1', card: 'shot' }];
  const r = E.boardQuickAdd(board, s.you.hand[0], { capacity: E.turnCapacity(s, 'you'), energy: s.you.energy });
  ok(r.ok);
  eq(board.cells.map(c => c.type), ['gap', 'card']);
  const a = E.analyzeProgram(board, { capacity: 2, energy: 10, allowPartialBranch: true });
  eq(a.events.map(e => [e.card, e.tick]), [['wait', 1], ['shot', 2]]);
  eq(a.capacityUsed, 2);
});

console.log('\n[12] v1.1.2：手牌上限 = 魔杖基础长度 + 2（4 / 6 / 8，不算冥想影响）');
test('基础手牌上限按阶段为 4 / 6 / 8，且不受冥想法杖惩罚影响', () => {
  eq(E.HAND_LIMIT_OFFSET, 2);
  eq([E.baseHandLimitForTurn(1), E.baseHandLimitForTurn(3)], [4, 4]);
  eq([E.baseHandLimitForTurn(4), E.baseHandLimitForTurn(10)], [6, 6]);
  eq([E.baseHandLimitForTurn(11), E.baseHandLimitForTurn(99)], [8, 8]);
  eq(E.handLimitForTurn(4, 3), 9);
  const s = E.createDuel({ seed: 801 });
  eq(s.you.handLimit, 4); eq(s.foe.handLimit, 4);
  eq(s.turnInfo.handLimit.you, 4);
  eq(s.you.hand.length, 2); // 常规抽 2，未超上限
  s.turn = 4; s.phase = 'mature'; s.you.energy = 20; s.you.hand = [{ uid: 'm', card: 'meditate' }];
  s.you.handLimit = E.baseHandLimitForTurn(4); // 模拟正常进入成熟期后的手牌上限
  eq(s.you.handLimit, 6);
  E.castInstant(s, 'you', 'm');
  eq(s.you.wandPenalty, 2);
  eq(E.turnCapacity(s, 'you'), 2); // 法杖 4→2
  eq(s.you.handLimit, 6); // 冥想缩短法杖，但手牌上限不受影响
  eq(E.baseHandLimitForTurn(s.turn), 6); // 成熟期基础手牌上限仍是 6
});

test('startTurn：发育 4 / 成熟 6 / 死斗 8；冥想加成在基础值上叠加', () => {
  const s = E.createDuel({ seed: 802 });
  s.status = 'resolved'; s.turn = 3; s.you.hand = []; s.foe.hand = [];
  s.you.deck = Array(20).fill('shot'); s.foe.deck = Array(20).fill('shot'); s.you.discard = []; s.foe.discard = [];
  E.advanceTurn(s); // 第4回合 成熟
  eq(s.you.handLimit, 6); eq(s.turnInfo.handLimit.you, 6);
  eq(s.you.hand.length, 3); // 常规抽 3 ≤ 6
  s.status = 'resolved'; s.turn = 10; s.you.hand = []; s.foe.hand = [];
  s.you.deck = Array(20).fill('shot'); s.foe.deck = Array(20).fill('shot'); s.you.discard = []; s.foe.discard = [];
  E.advanceTurn(s); // 第11回合 死斗
  eq(s.you.handLimit, 8); eq(s.turnInfo.handLimit.you, 8);
  eq(s.you.hand.length, 6); // 常规抽 6 ≤ 8
  // 在成熟期带 3 点加成：下回合手牌上限 6 + 3 = 9，抽牌至 9
  s.status = 'resolved'; s.turn = 5; s.you.hand = []; s.foe.hand = [];
  s.you.nextTurnHandBonus = 3;
  s.you.deck = Array(20).fill('shot'); s.foe.deck = Array(20).fill('shot'); s.you.discard = []; s.foe.discard = [];
  E.advanceTurn(s); // 第6回合 成熟
  eq(s.you.handLimit, 9); eq(s.turnInfo.handLimit.you, 9);
  eq(s.turnInfo.handLimitBonus.you, 3);
  eq(s.you.nextTurnHandBonus, 0); // 加成消耗
  eq(s.you.hand.length, 9);
  eq(s.turnInfo.drawCount.you, 9);
});

test('冥想加成过期后不强制弃牌；手牌仍超上限时新抽牌不进手牌', () => {
  const s = E.createDuel({ seed: 803 });
  s.turn = 5; s.phase = 'mature';
  s.you.hand = Array.from({ length: 9 }, (_, i) => ({ uid: 'h' + i, card: 'shot' }));
  s.you.deck = ['shot', 'shot', 'heal']; s.you.discard = [];
  s.foe.hand = [{ uid: 'f', card: 'shield' }]; s.foe.deck = ['shot'];
  s.status = 'resolved';
  E.advanceTurn(s); // 第6回合：无冥想加成，基础上限回到 6
  eq(s.you.handLimit, 6);
  eq(s.turnInfo.handLimit.you, 6);
  eq(s.turnInfo.handLimitBonus.you, 0);
  eq(s.you.hand.length, 9); // 不强制弃牌
  eq(s.you.hand.every(h => h.card === 'shot'), true);
  eq(s.turnInfo.drawCount.you, 0); // 手牌已高于上限：3 张常规抽牌全部溢出
  eq(s.turnInfo.baseDraw.you, 3);
  eq(s.you.discard.slice().sort(), ['heal', 'shot', 'shot']);
});

console.log('\n[13] 根源卡 1 费、能量上限、喘息');
test('v1.1.4 能量上限 = 魔杖基础长度 +1，死斗 +2（不计冥想）：3 / 5 / 8，每回合回满', () => {
  eq([E.phaseForTurn(1).energy, E.phaseForTurn(4).energy, E.phaseForTurn(11).energy], [3, 5, 8]);
  eq([E.baseEnergyLimitForTurn(1), E.baseEnergyLimitForTurn(4), E.baseEnergyLimitForTurn(11)], [3, 5, 8]);
  const s = E.createDuel({ seed: 901 });
  eq(s.you.energy, 3); eq(s.you.energyCap, 3);
  s.status = 'resolved'; s.turn = 3; s.you.hand = []; s.foe.hand = [];
  s.you.deck = Array(20).fill('shot'); s.foe.deck = Array(20).fill('shot'); s.you.discard = []; s.foe.discard = [];
  E.advanceTurn(s); // 第4回合 成熟
  eq(s.you.energy, 5); eq(s.you.energyCap, 5);
  s.status = 'resolved'; s.turn = 10; s.you.hand = []; s.foe.hand = [];
  s.you.deck = Array(20).fill('shot'); s.foe.deck = Array(20).fill('shot'); s.you.discard = []; s.foe.discard = [];
  E.advanceTurn(s); // 第11回合 死斗
  eq(s.you.energy, 8); eq(s.you.energyCap, 8);
});

test('v1.1.4 喘息：0 耗，抽 1 张牌，+2 当前能量（可超上限），有效法杖 −1；不扣手牌/能量上限', () => {
  const s = E.createDuel({ seed: 902 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 5; s.you.energyCap = 5; s.you.handLimit = 6;
  s.you.hand = [{ uid: 'r', card: 'respite' }];
  s.you.deck = ['shot', 'pierce']; s.you.discard = []; // 牌库顶 pierce
  const r = E.castInstant(s, 'you', 'r');
  eq(r.ok, true); eq(r.energyGain, 2); eq(r.energy, 7); eq(r.respitePenalty, 1); eq(r.capacity, 3);
  eq(r.drawn, ['pierce']); // v1.1.4：喘息抽 1 张牌
  eq(s.you.energy, 7); // 5 + 2，可高于 energyCap 5
  eq(s.you.energyCap, 5); // 能量上限不变
  eq(s.you.handLimit, 6); // 手牌上限不变
  eq(E.turnCapacity(s, 'you'), 3); // 基础 4 − 喘息 1
  eq(s.you.wandPenalty, 0);
  eq(s.you.discard, ['respite']);
  eq(s.you.hand.map(h => h.card), ['pierce']);
  eq(s.you.deck, ['shot']);
  s.status = 'resolved'; s.you.hand = []; s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  s.foe.hand = [{ uid: 'f', card: 'shield' }]; s.foe.deck = ['shot']; s.foe.discard = [];
  E.advanceTurn(s); // 下回合
  eq(s.you.energy, 5); eq(s.you.energyCap, 5);
  eq(s.you.respitePenalty, 0);
  eq(E.turnCapacity(s, 'you'), 4);
});

test('喘息 0 费可在 0 能量时释放；多张叠加；与冥想惩罚叠加', () => {
  const s = E.createDuel({ seed: 903 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 0; s.you.energyCap = 5;
  s.you.hand = [{ uid: 'r1', card: 'respite' }, { uid: 'r2', card: 'respite' }];
  s.you.deck = []; s.you.discard = [];
  const r1 = E.castInstant(s, 'you', 'r1');
  eq(r1.ok, true); eq(s.you.energy, 2); eq(r1.capacity, 3); eq(r1.drawn, []);
  const r2 = E.castInstant(s, 'you', 'r2');
  eq(r2.ok, true); eq(s.you.energy, 4); eq(s.you.respitePenalty, 2); eq(r2.capacity, 2);
  // 再用一张冥想：法杖 4 − 喘息2 − 冥想2 = 0
  s.you.hand = [{ uid: 'm', card: 'meditate' }];
  s.you.energy = 6;
  const mr = E.castInstant(s, 'you', 'm');
  eq(mr.wandPenalty, 2); eq(mr.capacity, 0);
  eq(E.turnCapacity(s, 'you'), 0);
  eq(s.you.respitePenalty, 2); eq(s.you.wandPenalty, 2);
});

test('喘息 / 冥想缩短的只是本回合法杖：下回合恢复；能量上限不随冥想变化', () => {
  const s = E.createDuel({ seed: 904 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 5; s.you.energyCap = 5;
  s.you.hand = [{ uid: 'm', card: 'meditate' }];
  E.castInstant(s, 'you', 'm');
  eq(E.turnCapacity(s, 'you'), 2);
  eq(s.you.energy, 4);
  eq(s.you.energyCap, 5); // 冥想不降低能量上限
  s.status = 'resolved'; s.you.hand = []; s.you.deck = Array(20).fill('shot'); s.you.discard = [];
  s.foe.hand = [{ uid: 'f', card: 'shield' }]; s.foe.deck = ['shot']; s.foe.discard = [];
  E.advanceTurn(s); // 第5回合 成熟
  eq(s.you.energy, 5); eq(s.you.energyCap, 5);
  eq(s.you.wandPenalty, 0); eq(s.you.respitePenalty, 0);
  eq(E.turnCapacity(s, 'you'), 4);
});

test('喘息计入即时法术携带限制：单种最多 2 张', () => {
  const bad = E.validateDeck(Array(22).fill('shot').concat(['respite', 'respite', 'respite']));
  ok(!bad.ok);
  ok(bad.errors.some(e => e.code === 'QUICK_COPIES'));
  eq(bad.quickCount, 3);
  const good = E.validateDeck(E.STANDARD_DECK);
  ok(good.ok);
  eq(good.quickCounts.respite, 1);
  eq(E.QUICK_IDS.length, 5);
});

console.log('\n[14] v1.1.4：支线能耗减 1、喘息抽牌、穿甲破盾溢出 ÷3↑');
test('v1.1.4 支线能耗 −1：支线牌各 0 费（最低 0），分裂本身仍 1 费', () => {
  eq(E.BRANCH_ENERGY_DISCOUNT, 1);
  eq(E.cardEnergyCost('shot', false), 1);
  eq(E.cardEnergyCost('shot', true), 0);
  eq(E.cardEnergyCost('pierce', true), 0);
  eq(E.cardEnergyCost('split', false), 1);
  const a = E.analyzeProgram(['shot', 'split', 'pierce', 'shield', 'heal'], { capacity: 3, energy: 3 });
  ok(a.ok, JSON.stringify(a.errors));
  eq(a.energyUsed, 3); // shot 1 + split 1 + heal 1；支线 pierce/shield 各 0
  const over = E.analyzeProgram(['shot', 'split', 'pierce', 'shield', 'heal'], { capacity: 3, energy: 2 });
  ok(!over.ok);
  ok(over.errors.some(e => e.code === 'ENERGY'));
  eq(over.energyUsed, 3);
});

test('v1.1.4 点击装填：开放支线优先且支线牌 1 费→0 费；支线满后再写主牌仍需付 1 费', () => {
  const board = { cells: [{ type: 'split', uid: 's', card: 'split', branch: [null, null], closed: false }] };
  eq(E.boardEnergyUsed(board), 1);
  eq(E.boardQuickAdd(board, { uid: 'b1', card: 'shot' }, { capacity: 4, energy: 1 }).action, 'branch');
  eq(E.boardEnergyUsed(board), 1);
  eq(E.boardQuickAdd(board, { uid: 'b2', card: 'shield' }, { capacity: 4, energy: 1 }).action, 'branch');
  eq(E.boardEnergyUsed(board), 1);
  const mainTry = E.boardQuickAdd(board, { uid: 'm1', card: 'shot' }, { capacity: 4, energy: 1 });
  eq(mainTry.ok, false); eq(mainTry.code, 'ENERGY'); // 主牌 1 费，已用 1 → 合计 2 > 1
});

test('v1.1.4 喘息抽牌：先移出自身释放手牌位，再抽 1 张（受当前手牌上限约束）', () => {
  const s = E.createDuel({ seed: 905 });
  s.turn = 4; s.phase = 'mature'; s.you.energy = 5; s.you.energyCap = 5;
  s.you.handLimit = 4; // 临时用 4 张上限
  s.you.hand = [{ uid: 'r', card: 'respite' }, { uid: 's1', card: 'shot' }, { uid: 's2', card: 'shot' }, { uid: 's3', card: 'shot' }];
  s.you.deck = ['pierce']; s.you.discard = [];
  const r = E.castInstant(s, 'you', 'r');
  eq(r.drawn, ['pierce']);
  eq(s.you.hand.length, 4); // 移出 1 + 抽入 1，正好回到上限
  eq(s.you.hand.map(h => h.card).slice(-1), ['pierce']);
  // 手牌已满上限时再抽仍溢出：这里用经文验证上限是 4
  s.you.energy = 10;
  s.you.hand = s.you.hand.filter(h => h.uid !== 's3'); // 腾到 3 张，再加经文 = 4
  s.you.hand.push({ uid: 'sc', card: 'scripture' });
  s.you.deck = ['shot', 'shot']; s.you.discard = [];
  const rs = E.castInstant(s, 'you', 'sc');
  eq(rs.drawn, ['shot', 'shot']);
  eq(s.you.hand.length, 4); // 仍为上限 4，经文移出后 3，只进 1 张，另 1 张溢出
  eq(s.you.discard.filter(x => x === 'shot').length, 1);
});

test('v1.1.4 穿甲弹破盾溢出：盾 1 → 溢出 8 ÷3↑=3；盾 9 → 溢出 0；盾 10 未破 → 生命不变', () => {
  let s = dmgState(30, 30, 0, 1);
  let r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe, { hp: 27, shield: 0 });
  let ev = r.frames[0].events[0].outcome;
  eq([ev.shieldAbsorbed, ev.overflowRaw, ev.shieldBroken, ev.hpDamage], [1, 8, true, 3]);

  s = dmgState(30, 30, 0, 9);
  r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe, { hp: 30, shield: 0 });
  ev = r.frames[0].events[0].outcome;
  eq([ev.shieldAbsorbed, ev.overflowRaw, ev.shieldBroken, ev.hpDamage], [9, 0, true, 0]);

  s = dmgState(30, 30, 0, 10);
  r = E.resolveDuel(s, ['pierce'], []);
  eq(r.final.foe, { hp: 30, shield: 1 });
  ev = r.frames[0].events[0].outcome;
  eq([ev.shieldBroken, ev.hpDamage], [false, 0]);
});

console.log('\n[15] v1.1.5：同一时点穿甲弹绝对优先攻击护盾');
test('v1.1.5 穿甲弹绝对优先：时间轴上先显示的普通子弹也要排在穿甲弹之后分配护盾', () => {
  const s = dmgState(30, 30, 0, 6);
  // 主指令 shot 与支线 pierce 同在 t1；时间轴显示顺序是 main shot → branch pierce，
  // 但穿甲弹必须绝对优先：先由 pierce 吸 6 盾（溢出 3÷3↑=1），再由 shot 打 5 生命 → 共 6，生命 24。
  const a = E.analyzeProgram(['split', 'pierce', 'heal', 'shot'], { capacity: 4, energy: 3 });
  ok(a.ok, JSON.stringify(a.errors));
  eq(a.energyUsed, 2); // split 1 + branch pierce/heal 各 0 + main shot 1
  const r = E.resolveDuel(s, ['split', 'pierce', 'heal', 'shot'], []);
  eq(r.final.foe, { hp: 24, shield: 0 });
  const tick1 = r.frames.find(f => f.tick === 1);
  // 显示顺序不变（主指令在前），但护盾分配按穿甲优先
  eq(tick1.events.map(e => e.card), ['shot', 'pierce']);
  eq(tick1.events.find(e => e.card === 'pierce').outcome.hpDamage, 1);
  eq(tick1.events.find(e => e.card === 'shot').outcome.hpDamage, 5);
  eq(tick1.applied.foe, { shieldLost: 6, hpLost: 6 });
});

test('v1.1.5 绝对优先在未破盾时同样生效：盾 10 → 穿甲先吸 9，余盾 1 再被 shot 打掉，溢出 4', () => {
  const s = dmgState(30, 30, 0, 10);
  const r = E.resolveDuel(s, ['split', 'pierce', 'heal', 'shot'], []);
  eq(r.final.foe, { hp: 26, shield: 0 });
  const tick1 = r.frames.find(f => f.tick === 1);
  eq(tick1.events.find(e => e.card === 'pierce').outcome.hpDamage, 0);
  eq(tick1.events.find(e => e.card === 'shot').outcome.hpDamage, 4);
  eq(tick1.applied.foe, { shieldLost: 10, hpLost: 4 });
});

console.log('\n========================================');
console.log(passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exit(1);
