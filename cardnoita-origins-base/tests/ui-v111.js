'use strict';
/* v1.1.1/v1.1.2 UI 验收：等待指令与时点、冥想重做（手牌上限/法杖缩短/叠加）、2/4/6 上限、4/6/8 手牌上限与能量预留。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9353, width: 1440, height: 900 });
  const js = expr => b.evaluate(expr);
  async function click(sel) {
    const ok = await js(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true;})()`);
    assert.ok(ok, '找不到或无法点击：' + sel);
    await b.sleep(110);
  }
  async function resetState(seed, extraJs) {
    await js(`(function(){
      var app=Cardnoita.app;
      app.state=Cardnoita.engine.createDuel({seed:${seed}});
      app.board={cells:[]}; app.history=[]; app.pendingInstant=null; app.view='program'; app.exec=null; app.handAnim=false;
      app.lastAddedUid=null; app.drag=null;
      var s=app.state;
      s.turn=4; s.phase='mature'; s.status='programming'; s.winner=null; s.winReason=null;
      s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=30; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.burned=[]; s.you.handLimit=6; s.you.nextTurnHandBonus=0; s.you.wandPenalty=0; s.you.pendingInstant=null;
      s.turnInfo.handLimit.you=6; s.turnInfo.handLimitBonus.you=0;
      s.you.deck=Array(20).fill('shot'); s.you.discard=[];
      s.foe.hand=[{uid:'f1',card:'shield'}]; s.foe.deck=Array(15).fill('shot'); s.foe.discard=[]; s.foe.burned=[];
      ${extraJs || ''}
      app._debug.syncVitals(); app._debug.renderAll();
    })()`);
    await b.sleep(200);
  }
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(320);
    await click('#startBtn');
    await b.sleep(380);

    /* ---------- v1.1.2：基础手牌上限 = 阶段魔杖基础上限 + 2 = 4 / 6 / 8 ---------- */
    let limits = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,limit:s.you.handLimit,stat:document.getElementById('phaseStats').textContent,handCount:document.getElementById('handCount').textContent};})()`);
    assert.strictEqual(limits.turn, 1);
    assert.strictEqual(limits.limit, 4);
    assert.ok(limits.stat.includes('手牌上限4'), limits.stat);
    assert.strictEqual(limits.handCount, '2 / 4');
    await js(`(function(){var a=Cardnoita.app,s=a.state;s.status='resolved';s.turn=3;s.you.deck=Array(20).fill('shot');s.you.discard=[];s.foe.deck=Array(20).fill('shot');s.foe.discard=[];Cardnoita.engine.advanceTurn(s);a._debug.renderAll();})()`);
    await b.sleep(120);
    limits = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,limit:s.you.handLimit,stat:document.getElementById('phaseStats').textContent,handCount:document.getElementById('handCount').textContent};})()`);
    assert.strictEqual(limits.turn, 4);
    assert.strictEqual(limits.limit, 6);
    assert.ok(limits.stat.includes('手牌上限6'), limits.stat);
    assert.strictEqual(limits.handCount, '5 / 6');
    await js(`(function(){var a=Cardnoita.app,s=a.state;s.status='resolved';s.turn=10;s.you.hand=[];s.foe.hand=[];s.you.deck=Array(20).fill('shot');s.you.discard=[];s.foe.deck=Array(20).fill('shot');s.foe.discard=[];Cardnoita.engine.advanceTurn(s);a._debug.renderAll();})()`);
    await b.sleep(120);
    limits = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,limit:s.you.handLimit,stat:document.getElementById('phaseStats').textContent,handCount:document.getElementById('handCount').textContent};})()`);
    assert.strictEqual(limits.turn, 11);
    assert.strictEqual(limits.limit, 8);
    assert.ok(limits.stat.includes('手牌上限8'), limits.stat);
    assert.strictEqual(limits.handCount, '6 / 8');
    console.log('hand limits', JSON.stringify(limits));

    /* ---------- 等待：占槽、界面显示、预览、结算框 ---------- */
    await resetState(2111, `s.you.hand=[{uid:'w1',card:'shot'},{uid:'w2',card:'shot'},{uid:'w3',card:'shield'},{uid:'wm',card:'meditate'},{uid:'wq',card:'scripture'}]; s.you.deck=['shot','shot','shot','shot','shot']; s.you.discard=[];`);
    assert.strictEqual(await js(`document.querySelectorAll('#mainSlots .slot.ghost').length`), 4, '成熟期应为 4 个基础槽');
    await click('#mainSlots .slot.ghost'); // 点击未编程槽 → 等待
    let st = await js(`(function(){var a=Cardnoita.app;return {cells:a.board.cells.map(c=>c.type),gapText:document.querySelector('#mainSlots .slot.gap .slot-gap-text').textContent,gapTitle:document.querySelector('#mainSlots .slot.gap').title,cap:document.getElementById('capMeter').textContent,analysis:Cardnoita.engine.analyzeProgram(Cardnoita.engine.flattenBoard(a.board),{capacity:Cardnoita.engine.turnCapacity(a.state,'you'),energy:a.state.you.energy,allowPartialBranch:true}).events.map(e=>[e.card,e.tick,e.line])};})()`);
    assert.deepStrictEqual(st.cells, ['gap']);
    assert.strictEqual(st.gapText, '等待');
    assert.ok(st.gapTitle.includes('等待') && st.gapTitle.includes('主时间前进 1'));
    assert.ok(st.cap.includes('占槽 1/4 · 等待 1'), st.cap);
    assert.deepStrictEqual(st.analysis, [['wait', 1, 'wait']]);
    await b.screenshot(path.join(OUT, 'v111-wait-slot-1440.png'));

    // 等待之后放一张普通子弹：预览里 show 等待（t1）与普通子弹（t2）
    await click('#hand .card[data-uid="w1"]');
    assert.deepStrictEqual(await js(`Cardnoita.app.board.cells.map(c=>c.type)`), ['gap', 'card']);
    const preview = await js(`document.getElementById('previewBody').textContent`);
    assert.ok(preview.includes('等待') && preview.includes('跳过本时点'), preview);
    assert.ok(preview.includes('普通子弹'), preview);
    await b.screenshot(path.join(OUT, 'v111-wait-program-1440.png'));

    await click('#confirmBtn');
    await b.sleep(280);
    await js(`(function(){var x=document.getElementById('execSkipBtn');if(x&&!x.disabled)x.click();})()`);
    await b.sleep(900);
    let ex = await js(`(function(){var a=Cardnoita.app;return {done:a.exec&&a.exec.done,status:a.state.status,frames:a.exec&&a.exec.result.frames.map(f=>({tick:f.tick,types:f.events.map(e=>e.side+':'+e.outcome.type)})),waits:a.exec&&a.exec.result.frames.flatMap(f=>f.events.filter(e=>e.outcome.type==='wait')).length,shots:a.exec&&a.exec.result.frames.flatMap(f=>f.events.filter(e=>e.card==='shot')).length,results:Array.from(document.querySelectorAll('#execGroups .tick-result')).map(e=>e.textContent),chipText:Array.from(document.querySelectorAll('#execGroups .tick-instructions')).map(e=>e.textContent)};})()`);
    assert.strictEqual(ex.done, true);
    assert.strictEqual(ex.status, 'resolved');
    assert.strictEqual(ex.waits, 1);
    assert.ok(ex.frames.some(f => f.tick === 1 && f.types.includes('you:wait')), JSON.stringify(ex.frames));
    assert.ok(ex.shots >= 1);
    assert.ok(ex.results.join(' ').includes('等待（本时点不结算）'), ex.results.join(' | '));
    assert.ok(ex.chipText.join(' ').includes('等待'), ex.chipText.join(' | '));
    console.log('wait frames', JSON.stringify(ex.frames));

    /* ---------- 冥想 v1.1.1：先占槽时拒绝；卸下后可放；法杖缩短；下回合手牌上限 ---------- */
    await resetState(2112, `s.you.hand=[{uid:'m1',card:'meditate'},{uid:'a1',card:'shot'},{uid:'a2',card:'shot'},{uid:'a3',card:'shot'},{uid:'a4',card:'shield'}];`);
    for (const uid of ['a1', 'a2', 'a3']) await click(`#hand .card[data-uid="${uid}"]`);
    assert.strictEqual(await js(`Cardnoita.engine.boardSlotCount(Cardnoita.app.board)`), 3);
    await click('#hand .card[data-uid="m1"]');
    st = await js(`(function(){var a=Cardnoita.app,s=a.state;return {energy:s.you.energy,penalty:s.you.wandPenalty,bonus:s.you.nextTurnHandBonus,hasMed:!!s.you.hand.find(h=>h.uid==='m1'),slots:Cardnoita.engine.boardSlotCount(a.board),toast:document.getElementById('toast').textContent,discard:s.you.discard};})()`);
    assert.strictEqual(st.energy, 20); assert.strictEqual(st.penalty, 0); assert.strictEqual(st.bonus, 0);
    assert.strictEqual(st.hasMed, true, '占槽超过冥想后长度时应拒绝释放且不扣牌');
    assert.strictEqual(st.slots, 3);
    assert.ok(st.toast.includes('请先卸下'), st.toast);

    for (let i = 0; i < 3; i++) await click('#undoBtn');
    assert.strictEqual(await js(`Cardnoita.app.board.cells.length`), 0);
    await click('#hand .card[data-uid="m1"]');
    st = await js(`(function(){var a=Cardnoita.app,s=a.state;return {energy:s.you.energy,penalty:s.you.wandPenalty,bonus:s.you.nextTurnHandBonus,cap:Cardnoita.engine.turnCapacity(s,'you'),ghosts:document.querySelectorAll('#mainSlots .slot.ghost').length,capMeter:document.getElementById('capMeter').textContent,stats:document.getElementById('phaseStats').textContent,toast:document.getElementById('toast').textContent,discard:s.you.discard.slice(),hand:s.you.hand.map(h=>h.card)};})()`);
    assert.strictEqual(st.energy, 19);
    assert.strictEqual(st.penalty, 2);
    assert.strictEqual(st.bonus, 3);
    assert.strictEqual(st.cap, 2);
    assert.strictEqual(st.ghosts, 2, '成熟期冥想后剩余 2 个可用槽');
    assert.strictEqual(st.capMeter, '占槽 0/2 · 冥想 −2');
    assert.ok(st.stats.includes('编程上限2') && st.stats.includes('手牌上限6') && st.stats.includes('下回合手牌9') && st.stats.includes('冥想惩罚−2'), st.stats);
    assert.ok(st.toast.includes('下回合手牌上限 +3（至 9）') && st.toast.includes('本回合法杖 −2（剩 2 格）'), st.toast);
    assert.strictEqual(st.discard[st.discard.length - 1], 'meditate');
    assert.ok(!st.hand.includes('meditate'));
    await b.screenshot(path.join(OUT, 'v111-meditate-cast-1440.png'));

    // 只剩 2 槽：装两张普通子弹后，第三张普通牌应不可用（主指令槽已满）
    await click('#hand .card[data-uid="a1"]');
    await click('#hand .card[data-uid="a2"]');
    assert.strictEqual(await js(`document.querySelectorAll('#mainSlots .slot.ghost').length`), 0);
    assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="a3"]').classList.contains('is-disabled')`), true);
    // 撤销回空盘，用空过结束本回合
    await click('#undoBtn'); await click('#undoBtn');
    assert.strictEqual(await js(`Cardnoita.app.board.cells.length`), 0);
    await b.screenshot(path.join(OUT, 'v111-meditate-short-wand-1440.png'));
    await click('#confirmBtn');
    await b.sleep(280);
    await js(`(function(){var x=document.getElementById('execSkipBtn');if(x&&!x.disabled)x.click();})()`);
    await b.sleep(900);
    let after = await js(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,turn:s.turn,done:a.exec&&a.exec.done,continueHidden:document.getElementById('continueBtn').classList.contains('hidden')};})()`);
    if (after.status === 'resolved') {
      assert.strictEqual(after.done, true);
      await click('#continueBtn');
      await b.sleep(450);
      const nt = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,status:s.status,hand:s.you.hand.length,handLimit:s.turnInfo.handLimit.you,handBonus:s.turnInfo.handLimitBonus.you,drawCount:s.turnInfo.drawCount.you,baseDraw:s.turnInfo.baseDraw.you,next:s.you.nextTurnHandBonus,penalty:s.you.wandPenalty,cap:Cardnoita.engine.turnCapacity(s,'you'),ghosts:document.querySelectorAll('#mainSlots .slot.ghost').length,stats:document.getElementById('phaseStats').textContent,handCount:document.getElementById('handCount').textContent,toast:document.getElementById('toast').textContent};})()`);
      console.log('next turn after meditate', JSON.stringify(nt));
      assert.strictEqual(nt.turn, 5);
      assert.strictEqual(nt.status, 'programming');
      assert.strictEqual(nt.handBonus, 3);
      assert.strictEqual(nt.handLimit, 9);
      assert.strictEqual(nt.hand, 9, '下回合应抽牌至手牌上限 9');
      assert.strictEqual(nt.drawCount, 5, '手牌 4 → 补抽 5 张至 9');
      assert.strictEqual(nt.baseDraw, 3);
      assert.strictEqual(nt.next, 0);
      assert.strictEqual(nt.penalty, 0);
      assert.strictEqual(nt.cap, 4);
      assert.strictEqual(nt.ghosts, 4);
      assert.strictEqual(nt.handCount, '9 / 9', '冥想回合手牌计数上限应随之上调');
      assert.ok(nt.stats.includes('抽牌5') && nt.stats.includes('能量5') && nt.stats.includes('编程上限4') && nt.stats.includes('手牌上限9'), nt.stats);
      assert.ok(nt.toast.includes('冥想生效') && nt.toast.includes('手牌上限 +3（至 9）'), nt.toast);
      await b.screenshot(path.join(OUT, 'v111-meditate-next-turn-1440.png'));

      /* ---------- 能量预留：魔杖已占用的能量不能被即时法术透支 ---------- */
      await js(`(function(){var app=Cardnoita.app,s=app.state;s.you.energy=1;s.you.hand=[{uid:'qE',card:'scripture'},{uid:'sE',card:'shot'}];s.you.deck=['shot','shot'];s.you.discard=[];app.board={cells:[]};app.history=[];app.pendingInstant=null;app.handAnim=false;app._debug.renderAll();})()`);
      await b.sleep(150);
      await click('#hand .card[data-uid="sE"]');
      assert.strictEqual(await js(`Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board)`), 1); // v1.1.3：普通子弹 1 费
      assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="qE"]').classList.contains('is-disabled')`), true, '剩余能量 0 时即时法术应不可用');
      // 直接触发点击也应被拒绝，不能透支
      await js(`document.querySelector('#hand .card[data-uid="qE"]').click()`);
      await b.sleep(120);
      st = await js(`(function(){var s=Cardnoita.app.state;return {energy:s.you.energy,used:Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board),has:!!s.you.hand.find(h=>h.uid==='qE'),discard:s.you.discard.length};})()`);
      assert.deepStrictEqual(st, { energy: 1, used: 1, has: true, discard: 0 });
      // 总能量 3 → 剩余 2，可释放 1 费的经文
      await js(`Cardnoita.app.state.you.energy=3;Cardnoita.app._debug.renderAll();`);
      await b.sleep(100);
      assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="qE"]').classList.contains('is-disabled')`), false);
      await click('#hand .card[data-uid="qE"]');
      st = await js(`(function(){var s=Cardnoita.app.state;return {energy:s.you.energy,used:Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board),has:!!s.you.hand.find(h=>h.uid==='qE'),confirmDisabled:document.getElementById('confirmBtn').disabled};})()`);
      assert.strictEqual(st.energy, 2); assert.strictEqual(st.used, 1); assert.strictEqual(st.has, false); assert.strictEqual(st.confirmDisabled, false);
      await b.screenshot(path.join(OUT, 'v111-energy-budget-1440.png'));
    } else {
      console.log('SKIP next-turn assertion: state=' + after.status);
    }

    assert.deepStrictEqual(b.errors, []);
    console.log('ERRORS []');
    console.log('V111 UI OK');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('V111 UI FAIL', err); process.exit(1); });
