'use strict';
/* 场景验收：规则书、难度、注入指定手牌的多卡编程画面、速度/跳过、重开确认等。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const OUT = path.join(__dirname, '..', 'screenshots');
const assert = require('assert');

(async () => {
  const b = await launch({ port: 9336, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(350);

    // --- 规则书 ---
    await b.evaluate(`document.getElementById('titleRulesBtn').click()`);
    await b.sleep(250);
    assert.strictEqual(await b.evaluate(`document.getElementById('rulebookModal').classList.contains('hidden')`), false);
    await b.screenshot(path.join(OUT, 'rules-top-1440.png'));
    await b.evaluate(`document.querySelector('.rule-nav-btn[data-rule="rule-compile"]').click()`);
    await b.sleep(700);
    const ruleInfo = await b.evaluate(`(function(){var body=document.getElementById('rulebookBody');return {scrollTop:body.scrollTop,nav:document.querySelector('.rule-nav-btn.active')?.dataset.rule,w:document.querySelector('.rulebook-card').getBoundingClientRect().width,h:document.querySelector('.rulebook-card').getBoundingClientRect().height};})()`);
    console.log('rulebook', JSON.stringify(ruleInfo));
    assert.ok(ruleInfo.scrollTop > 100);
    await b.screenshot(path.join(OUT, 'rules-compile-1440.png'));
    await b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await b.sleep(150);
    assert.strictEqual(await b.evaluate(`document.getElementById('rulebookModal').classList.contains('hidden')`), true);

    // --- 难度 ---
    await b.evaluate(`document.querySelector('#difficultySeg button[data-diff="hard"]').click()`);
    assert.strictEqual(await b.evaluate(`document.querySelector('#difficultySeg button[data-diff="hard"]').getAttribute('aria-checked')`), 'true');
    console.log('diff blurb:', await b.evaluate(`document.getElementById('diffBlurb').textContent`));

    // --- 开局 ---
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(500);
    assert.strictEqual(await b.evaluate(`document.getElementById('foeDiffTag').textContent`), '宗师');
    const initial = await b.evaluate(`(function(){var c=document.getElementById('confirmBtn');var cs=getComputedStyle(c);return {confirmDisabled:c.disabled,opacity:cs.opacity,filter:cs.filter,undoDisabled:document.getElementById('undoBtn').disabled,cards:document.querySelectorAll('#hand .card').length,turn:Cardnoita.app.state.turn};})()`);
    console.log('initial', JSON.stringify(initial));
    assert.strictEqual(initial.confirmDisabled, false); // 允许空过：空序列也可直接确认
    assert.strictEqual(initial.cards, 2);
    await b.screenshot(path.join(OUT, 'duel-start-hard-1440.png'));

    // --- 注入一个成熟期的多卡场景（仅验收画面与交互） ---
    await b.evaluate(`(function(){
      var app=window.Cardnoita.app, s=app.state;
      s.turn=4; s.phase='mature';
      s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=31; s.foe.hp=27; s.you.shield=6; s.foe.shield=6;
      s.you.hand=[{uid:'d1',card:'shot'},{uid:'d2',card:'split'},{uid:'d3',card:'pierce'},{uid:'d4',card:'shield'},{uid:'d5',card:'shot'},{uid:'d6',card:'heal'},{uid:'d7',card:'split'},{uid:'d8',card:'shot'}];
      s.you.deck=['shot','shot','shot','pierce','shield','heal','shot','shot','split','heal','pierce','shield'];
      s.you.discard=['shot','pierce'];
      s.foe.hand=s.foe.hand.slice(0,3);
      app.vitals={you:{hp:31,shield:6},foe:{hp:27,shield:6}};
      app._debug.renderAll();
    })()`);
    await b.sleep(450);
    await b.screenshot(path.join(OUT, 'duel-mature-hand8-1440.png'));

    // 通过真实点击写入：shot, split, pierce, shield, shot, shot
    const seq = ['d1', 'd2', 'd3', 'd4', 'd5', 'd8'];
    for (let i = 0; i < seq.length; i++) {
      const uid = seq[i];
      await b.evaluate(`document.querySelector('#hand .card[data-uid="${uid}"]').click()`);
      await b.sleep(130);
      if (i === 3) await b.screenshot(path.join(OUT, 'duel-split-open-1440.png'));
    }
    const prog = await b.evaluate(`(function(){var a=window.Cardnoita.app;return {pending:Cardnoita.engine.boardEntries(a.board).map(t=>t.card),cap:document.getElementById('capMeter').textContent,preview:document.getElementById('previewSummary').textContent,confirmDisabled:document.getElementById('confirmBtn').disabled,energy:document.getElementById('youEnergy').textContent,handCount:document.getElementById('youHandCount').textContent,feed:[...document.querySelectorAll('#mainSlots .slot-name')].map(e=>e.textContent),branch:[...document.querySelectorAll('#branchArea .bslot-name')].map(e=>e.textContent),ticks:[...document.querySelectorAll('#previewBody .pv-tick')].map(e=>e.textContent.replace(/\\s+/g,' '))};})()`);
    console.log('program', JSON.stringify(prog));
    assert.strictEqual(prog.pending.join(','), 'shot,split,pierce,shield,shot,shot');
  assert.strictEqual(prog.cap, '占槽 3/4 · 支线 ×1'); // v1.1.1 成熟期 4 槽
    assert.strictEqual(prog.confirmDisabled, false);
    assert.strictEqual(prog.feed.join(','), '普通子弹,分裂,普通子弹,普通子弹');
    assert.strictEqual(prog.branch.join(','), '穿甲弹,护盾');
    await b.screenshot(path.join(OUT, 'duel-program-full-1440.png'));

    // 键盘：z 撤销一张，再点回去
    await b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',bubbles:true}))`);
    assert.strictEqual(await b.evaluate(`Cardnoita.engine.boardEntries(Cardnoita.app.board).length`), 5);
    await b.evaluate(`document.querySelector('#hand .card[data-uid="d8"]').click()`);
    await b.sleep(120);

    // 确认、执行、速度切换
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(900);
    const ex1 = await b.evaluate(`(function(){var a=window.Cardnoita.app;var st=document.getElementById('youStatus').textContent;var fh=document.getElementById('stageHint').textContent;return {idx:a.exec.idx,youStatus:st,foeStatus:document.getElementById('foeStatus').textContent,hint:fh,title:document.getElementById('execStatusText').textContent,winner:a.state.winner,resultOpen:!document.getElementById('resultModal').classList.contains('hidden')};})()`);
    console.log('exec1', JSON.stringify(ex1));
    await b.screenshot(path.join(OUT, 'duel-exec-tick1-1440.png'));
    await b.evaluate(`document.getElementById('execSpeedBtn').click()`);
    assert.strictEqual(await b.evaluate(`document.getElementById('execSpeedBtn').textContent`), '速度 2×');
    await b.sleep(900);
    await b.screenshot(path.join(OUT, 'duel-exec-mid-2x-1440.png'));
    await b.evaluate(`(function(){var b=document.getElementById('execSkipBtn'); if(b&&!b.disabled) b.click();})()`);
    await b.sleep(900);
    const ex2 = await b.evaluate(`(function(){var a=window.Cardnoita.app;return {status:a.state.status,winner:a.state.winner,youHp:a.state.you.hp,foeHp:a.state.foe.hp,youStatus:document.getElementById('youStatus').textContent,foeStatus:document.getElementById('foeStatus').textContent,continueHidden:document.getElementById('continueBtn').classList.contains('hidden'),resultOpen:!document.getElementById('resultModal').classList.contains('hidden')};})()`);
    console.log('after exec', JSON.stringify(ex2));
    await b.screenshot(path.join(OUT, 'duel-after-1440.png'));

    if (ex2.status === 'resolved') {
      await b.evaluate(`document.getElementById('continueBtn').click()`);
      await b.sleep(500);
      const after = await b.evaluate(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,phase:s.phase,hand:s.you.hand.length,energy:s.you.energy,status:s.status};})()`);
      console.log('after continue', JSON.stringify(after));
    } else {
      // 如果被击杀，此时应出现结算弹窗；直接返回标题需要先处理
      console.log('crafted turn ended game');
    }

    // --- 重开确认（若结算弹窗开着，先返回标题） ---
    const modalOpen = await b.evaluate(`!document.getElementById('resultModal').classList.contains('hidden')`);
    if (modalOpen) await b.evaluate(`document.getElementById('resultBackBtn').click()`);
    else {
      await b.evaluate(`document.getElementById('restartBtn').click()`);
      await b.sleep(150);
      await b.screenshot(path.join(OUT, 'confirm-restart-1440.png'));
      assert.strictEqual(await b.evaluate(`document.getElementById('confirmModal').classList.contains('hidden')`), false);
      await b.evaluate(`document.getElementById('confirmCancelBtn').click()`);
      await b.evaluate(`document.getElementById('brandHome').click()`);
      await b.sleep(150);
      await b.evaluate(`document.getElementById('confirmOkBtn').click()`);
      await b.sleep(200);
    }
    assert.strictEqual(await b.evaluate(`document.body.dataset.screen`), 'title');
    const record = await b.evaluate(`document.getElementById('titleRecord').textContent`);
    console.log('title record:', record, '| errors:', JSON.stringify(b.errors));
  } finally {
    await b.close();
  }
})().catch(err => { console.error('SCENE FAIL', err); process.exit(1); });
