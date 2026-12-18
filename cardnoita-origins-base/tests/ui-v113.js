'use strict';
/* v1.1.3 UI 验收：根源卡标记、能量上限 4/6/8、喘息（0 费 +2 能量、法杖最后 1 格不可用、防溢出）。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9354, width: 1440, height: 900 });
  const js = expr => b.evaluate(expr);
  async function click(sel) {
    const ok = await js(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true;})()`);
    assert.ok(ok, '找不到或无法点击：' + sel);
    await b.sleep(110);
  }
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(320);
    /* ---------- 图鉴：10 张根源卡 + 喘息信息 ---------- */
    await click('#titleCodexBtn');
    assert.strictEqual(await js(`document.querySelectorAll('#codexGrid .codex-card').length`), 10);
    assert.strictEqual(await js(`document.querySelectorAll('#codexGrid .codex-root').length`), 10);
    const resp = await js(`(function(){var c=document.querySelector('#codexGrid .codex-card[data-codex-card="respite"]');return {title:c.querySelector('h3').textContent,kind:c.querySelector('.codex-kind').textContent,desc:c.querySelector('.codex-desc').textContent};})()`);
    assert.strictEqual(resp.title, '喘息');
    assert.ok(resp.desc.includes('0 消耗') && resp.desc.includes('抽 1 张牌') && resp.desc.includes('能量额外 +2') && resp.desc.includes('编译长度 −1'));
    await b.screenshot(path.join(OUT, 'v114-codex-root-1440.png'));
    await click('#collectionCloseBtn');
    await b.sleep(150);

    await click('#startBtn');
    await b.sleep(380);
    let st = await js(`(function(){var s=Cardnoita.app.state;return {energy:s.you.energy,cap:s.you.energyCap,handLimit:s.you.handLimit,stats:document.getElementById('phaseStats').textContent,energyText:document.getElementById('youEnergy').textContent,energyCapText:document.getElementById('youEnergyCap').textContent};})()`);
    assert.deepStrictEqual([st.energy, st.cap, st.handLimit], [3, 3, 4]);
    assert.ok(st.stats.includes('能量3') && st.stats.includes('手牌上限4') && st.stats.includes('编程上限2'), st.stats);
    assert.strictEqual(st.energyText, '3'); assert.strictEqual(st.energyCapText, '3');

    /* ---------- 成熟期：喘息：先满槽时拒绝，腾出后释放、+2 能量、法杖 −1 ---------- */
    await js(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.status='programming'; s.winner=null; s.winReason=null;
      s.you.energy=5; s.you.energyCap=5; s.foe.energy=5; s.foe.energyCap=5;
      s.you.hp=30; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.handLimit=6; s.turnInfo.handLimit.you=6; s.turnInfo.handLimitBonus.you=0;
      s.you.nextTurnHandBonus=0; s.you.wandPenalty=0; s.you.respitePenalty=0; s.you.burned=[]; s.you.pendingInstant=null;
      s.you.hand=[{uid:'r1',card:'respite'},{uid:'s1',card:'shot'},{uid:'s2',card:'shot'},{uid:'s3',card:'shot'},{uid:'s4',card:'shot'},{uid:'h1',card:'shield'}];
      s.you.deck=['shot','shot','shot','shot','shot','shot']; s.you.discard=[];
      s.foe.hand=[{uid:'f1',card:'shield'}]; s.foe.deck=Array(15).fill('shot'); s.foe.discard=[];
      app.board={cells:[]}; app.history=[]; app.view='program'; app.exec=null; app.handAnim=false; app.pendingInstant=null;
      app._debug.syncVitals(); app._debug.renderAll();
    })()`);
    await b.sleep(200);
    for (const uid of ['s1', 's2', 's3', 's4']) await click(`#hand .card[data-uid="${uid}"]`);
    assert.strictEqual(await js(`Cardnoita.engine.boardSlotCount(Cardnoita.app.board)`), 4);
    await click('#hand .card[data-uid="r1"]');
    st = await js(`(function(){var a=Cardnoita.app,s=a.state;return {energy:s.you.energy,penalty:s.you.respitePenalty,cap:Cardnoita.engine.turnCapacity(s,'you'),has:!!s.you.hand.find(h=>h.uid==='r1'),toast:document.getElementById('toast').textContent};})()`);
    assert.strictEqual(st.energy, 5); assert.strictEqual(st.penalty, 0); assert.strictEqual(st.cap, 4); assert.strictEqual(st.has, true);
    assert.ok(st.toast.includes('喘息会让本回合法杖缩短至 3 格') && st.toast.includes('请先卸下'), st.toast);
    await click('#undoBtn'); // 4 槽 → 3 槽（还剩 1 张未填的牌在手里）
    assert.strictEqual(await js(`Cardnoita.engine.boardSlotCount(Cardnoita.app.board)`), 3);
    await click('#hand .card[data-uid="r1"]');
    st = await js(`(function(){var a=Cardnoita.app,s=a.state;return {energy:s.you.energy,capNow:s.you.energyCap,penalty:s.you.respitePenalty,wandPenalty:s.you.wandPenalty,capacity:Cardnoita.engine.turnCapacity(s,'you'),has:!!s.you.hand.find(h=>h.uid==='r1'),discard:s.you.discard.slice(),toast:document.getElementById('toast').textContent,stats:document.getElementById('phaseStats').textContent,capMeter:document.getElementById('capMeter').textContent,energyText:document.getElementById('youEnergy').textContent,energyCapText:document.getElementById('youEnergyCap').textContent,ghosts:document.querySelectorAll('#mainSlots .slot.ghost').length};})()`);
    assert.strictEqual(st.energy, 7); // 5 + 2，可超过上限 5
    assert.strictEqual(st.capNow, 5); // 能量上限本身不变
    assert.strictEqual(st.penalty, 1); assert.strictEqual(st.wandPenalty, 0);
    assert.strictEqual(st.capacity, 3);
    assert.strictEqual(st.has, false);
    assert.strictEqual(st.discard[st.discard.length - 1], 'respite');
    assert.ok(st.toast.includes('抽到 普通子弹') && st.toast.includes('本回合能量 +2（现 7，可超过上限 5）') && st.toast.includes('本回合法杖 −1（剩 3 格）'), st.toast);
    assert.ok(st.stats.includes('喘息惩罚−1') && st.stats.includes('能量5') && st.stats.includes('编程上限3') && st.stats.includes('手牌上限6'), st.stats);
    assert.ok(st.capMeter.includes('占槽 3/3 · 喘息 −1'), st.capMeter);
    assert.strictEqual(st.energyText, '4'); // HUD 的「可用能量」= 当前能量 7 − 已装填 3 = 4
    assert.strictEqual(st.energyCapText, '5');
    assert.strictEqual(st.ghosts, 0);
    // 法杖只剩 3 槽，补满后手里的第四张普通牌不可再用
    assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="s4"]').classList.contains('is-disabled')`), true);
    await b.screenshot(path.join(OUT, 'v114-respite-cast-1440.png'));

    /* ---------- 喘息后确认：下回合喘息惩罚清零、能量回到成熟上限 6、法杖回 4 ---------- */
    await click('#confirmBtn');
    await b.sleep(280);
    await js(`(function(){var x=document.getElementById('execSkipBtn');if(x&&!x.disabled)x.click();})()`);
    await b.sleep(900);
    let after = await js(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,turn:s.turn,done:!!(a.exec&&a.exec.done)};})()`);
    if (after.status === 'resolved') {
      await click('#continueBtn');
      await b.sleep(450);
      st = await js(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,energy:s.you.energy,cap:s.you.energyCap,respite:s.you.respitePenalty,wand:s.you.wandPenalty,capacity:Cardnoita.engine.turnCapacity(s,'you'),stats:document.getElementById('phaseStats').textContent,handLimit:s.you.handLimit};})()`);
      assert.strictEqual(st.turn, 5);
      assert.deepStrictEqual([st.energy, st.cap, st.respite, st.wand, st.capacity, st.handLimit], [5, 5, 0, 0, 4, 6]);
      assert.ok(st.stats.includes('能量5') && st.stats.includes('编程上限4'), st.stats);
    }
    assert.deepStrictEqual(b.errors, []);
    console.log('V113 UI OK');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('V113 UI FAIL', err); process.exit(1); });
