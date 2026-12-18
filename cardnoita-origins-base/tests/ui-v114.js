'use strict';
/* v1.1.4/v1.1.5 UI 验收：支线牌能耗 −1（槽位显示 ⚡0 / 点击装填 / HUD），穿甲弹破盾溢出预览。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9355, width: 1440, height: 900 });
  const js = expr => b.evaluate(expr);
  async function click(sel) {
    const ok = await js(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true;})()`);
    assert.ok(ok, '找不到或无法点击：' + sel);
    await b.sleep(110);
  }
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(320);
    assert.ok((await js(`document.querySelector('.version-tag').textContent`)).includes('基础版'));
    assert.strictEqual(await js(`document.querySelector('.hero-sub-cn').textContent`), '指令魔杖·起源');
    assert.strictEqual(await js(`document.title`), 'Cardnoita · 指令魔杖·起源');
    assert.strictEqual(await js(`document.getElementById('titleDeckName').textContent`), '标准卡组 · 起源');
    await click('#startBtn');
    await b.sleep(360);

    /* ---------- 支线能耗 −1：分裂 1 费，支线 shot/pierce 0 费，主牌 heal 1 费 ---------- */
    await js(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.status='programming'; s.winner=null; s.winReason=null;
      s.you.energy=5; s.you.energyCap=5; s.foe.energy=5; s.foe.energyCap=5;
      s.you.hp=30; s.foe.hp=30; s.you.shield=0; s.foe.shield=6;
      s.you.handLimit=6; s.turnInfo.handLimit.you=6; s.turnInfo.handLimitBonus.you=0;
      s.you.nextTurnHandBonus=0; s.you.wandPenalty=0; s.you.respitePenalty=0; s.you.pendingInstant=null; s.you.burned=[];
      s.you.hand=[{uid:'sp',card:'split'},{uid:'sh1',card:'shot'},{uid:'pi1',card:'pierce'},{uid:'he1',card:'heal'},{uid:'sh2',card:'shield'}];
      s.you.deck=Array(10).fill('shot'); s.you.discard=[];
      s.foe.hand=[]; s.foe.deck=Array(10).fill('shot'); s.foe.discard=[];
      app.board={cells:[]}; app.history=[]; app.view='program'; app.exec=null; app.handAnim=false; app.pendingInstant=null;
      app._debug.syncVitals(); app._debug.renderAll();
    })()`);
    await b.sleep(180);
    await click('#hand .card[data-uid="sp"]');
    let st = await js(`(function(){var s=Cardnoita.app.state;return {used:Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board),energyText:document.getElementById('youEnergy').textContent,stats:document.getElementById('phaseStats').textContent};})()`);
    assert.strictEqual(st.used, 1); // 分裂 1 费
    assert.strictEqual(st.energyText, '4');
    assert.ok(st.stats.includes('能量5'), st.stats);
    await click('#hand .card[data-uid="sh1"]'); // 进入开放支线：1→0 费
    st = await js(`(function(){var s=Cardnoita.app.state;return {used:Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board),energyText:document.getElementById('youEnergy').textContent,branch:[...document.querySelectorAll('#branchArea .bslot-name')].map(e=>e.textContent),costs:[...document.querySelectorAll('#branchArea .bslot-cost')].map(e=>e.textContent)};})()`);
    assert.strictEqual(st.used, 1);
    assert.strictEqual(st.energyText, '4');
    assert.deepStrictEqual(st.branch, ['普通子弹']);
    assert.deepStrictEqual(st.costs, ['⚡0']);
    await click('#hand .card[data-uid="pi1"]'); // 第二条支线，仍 0 费
    // 手里已经没有 sh2，但 boardQuickAdd 仍按支线优先；he 会去主序列
    await click('#hand .card[data-uid="he1"]');
    await click('#hand .card[data-uid="sh2"]');
    st = await js(`(function(){var s=Cardnoita.app.state;return {used:Cardnoita.engine.boardEnergyUsed(Cardnoita.app.board),energyText:document.getElementById('youEnergy').textContent,costs:[...document.querySelectorAll('#branchArea .bslot-cost')].map(e=>e.textContent),main:[...document.querySelectorAll('#mainSlots .slot-name')].map(e=>e.textContent),slots:document.getElementById('capMeter').textContent,preview:document.getElementById('previewSummary').textContent};})()`);
    assert.strictEqual(st.used, 3); // split 1 + heal 1 + shield 1；支线 shot/pierce 各 0
    assert.strictEqual(st.energyText, '2');
    assert.deepStrictEqual(st.costs, ['⚡0', '⚡0']);
    assert.deepStrictEqual(st.main, ['分裂', '治疗 +4', '护盾']);
    assert.ok(st.preview.includes('已用能量') || st.preview.includes('预计') || st.preview.length > 0);
    await b.screenshot(path.join(OUT, 'v114-branch-discount-1440.png'));

    /* ---------- 穿甲弹预览：盾 6 → 9 破盾，溢出 3 ÷3↑=1 ---------- */
    await js(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.you.energy=5; s.foe.shield=6; s.you.shield=0; s.you.hp=30; s.foe.hp=30;
      s.you.hand=[{uid:'pp',card:'pierce'}]; s.you.deck=Array(10).fill('shot'); s.you.discard=[];
      s.you.wandPenalty=0; s.you.respitePenalty=0; s.you.pendingInstant=null;
      app.board={cells:[]}; app.history=[]; app.pendingInstant=null; app.handAnim=false;
      app._debug.syncVitals(); app._debug.renderAll();
    })()`);
    await b.sleep(160);
    await click('#hand .card[data-uid="pp"]');
    st = await js(`(function(){var a=Cardnoita.app,s=a.state;return {used:Cardnoita.engine.boardEnergyUsed(a.board),preview:document.getElementById('previewBody').textContent,summary:document.getElementById('previewSummary').textContent};})()`);
    assert.strictEqual(st.used, 1);
    assert.ok(st.preview.includes('穿甲 ×3') && st.preview.includes('破盾溢出 ÷3↑ = 1'), st.preview);
    assert.ok(st.summary.includes('1 点生命伤害') && st.summary.includes('6 点护盾伤害'), st.summary);
    await b.screenshot(path.join(OUT, 'v114-pierce-preview-1440.png'));

    assert.deepStrictEqual(b.errors, []);
    console.log('V114 UI OK');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('V114 UI FAIL', err); process.exit(1); });
