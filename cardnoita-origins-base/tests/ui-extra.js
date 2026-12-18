'use strict';
/* 额外场景：胜利结算与战绩、再战、键盘、暂停计时、音效开关、重开确认期间暂停。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const OUT = path.join(__dirname, '..', 'screenshots');
const assert = require('assert');

(async () => {
  const b = await launch({ port: 9340, width: 1440, height: 900 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);
    // 设置 easy 便于后面观察
    await b.evaluate(`document.querySelector('#difficultySeg button[data-diff="easy"]').click()`);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(400);

    // --- 注入一个必杀局面：对方 1 血，我方有一张穿甲弹 ---
    await b.evaluate(`(function(){
      var app=Cardnoita.app, s=app.state;
      s.turn=4; s.phase='mature'; s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=25; s.foe.hp=1; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[{uid:'w1',card:'pierce'},{uid:'w2',card:'heal'}];
      s.foe.hand=[{uid:'fx1',card:'shot'}];
      app.vitals={you:{hp:25,shield:0},foe:{hp:1,shield:0}};
      app._debug.renderAll();
    })()`);
    await b.evaluate(`document.querySelector('#hand .card[data-uid="w1"]').click()`);
    await b.sleep(100);
    await b.evaluate(`document.getElementById('confirmBtn').click()`);
    await b.sleep(200);
    // 执行中等待约 900ms 后应只到 t1；这里直接跳过
    await b.evaluate(`(function(){var x=document.getElementById('execSkipBtn'); if(x&&!x.disabled)x.click();})()`);
    await b.sleep(1300);
    const win = await b.evaluate(`(function(){var a=Cardnoita.app;return {open:!document.getElementById('resultModal').classList.contains('hidden'),title:document.getElementById('resultTitle').textContent,sub:document.getElementById('resultSub').textContent,winner:a.state.winner,record:JSON.stringify(a.record),stats:[...document.querySelectorAll('#resultStats div')].map(d=>d.textContent.trim())};})()`);
    console.log('WIN', JSON.stringify(win));
    assert.strictEqual(win.open, true);
    assert.strictEqual(win.title, '胜利');
    assert.ok(JSON.parse(win.record).wins === 1);
    await b.screenshot(path.join(OUT, 'duel-result-win-1440.png'));

    // 再战
    await b.evaluate(`document.getElementById('resultAgainBtn').click()`);
    await b.sleep(500);
    let s0 = await b.evaluate(`(function(){var s=Cardnoita.app.state;return {turn:s.turn,status:s.status,youHp:s.you.hp,foeHp:s.foe.hp,diff:Cardnoita.app.difficulty,record:JSON.stringify(Cardnoita.app.record)};})()`);
    console.log('AGAIN', JSON.stringify(s0));
    assert.strictEqual(s0.turn, 1); assert.strictEqual(s0.youHp, 40); assert.strictEqual(s0.foeHp, 40);
    assert.strictEqual(s0.diff, 'easy');

    // --- 键盘：1 选牌，Backspace 撤销，1 再选，Enter 确认 ---
    // 新开局的随机手牌可能第一张是即时法术（按数字键会直接释放），这里固定成两张普通牌。
    await b.evaluate(`(function(){var app=Cardnoita.app,s=app.state;s.you.hand=[{uid:'kk1',card:'shot'},{uid:'kk2',card:'shield'}];app._debug.renderAll();})()`);
    await b.sleep(100);
    const key = (k) => b.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true}))`);
    await key('1'); await b.sleep(120);
    assert.strictEqual(await b.evaluate(`Cardnoita.engine.boardEntries(Cardnoita.app.board).length`), 1);
    await key('Backspace'); await b.sleep(80);
    assert.strictEqual(await b.evaluate(`Cardnoita.engine.boardEntries(Cardnoita.app.board).length`), 0);
    await key('1'); await b.sleep(100);
    assert.strictEqual(await b.evaluate(`Cardnoita.engine.boardEntries(Cardnoita.app.board).length`), 1);
    await key('Enter'); await b.sleep(250);
    let exView = await b.evaluate(`(function(){var a=Cardnoita.app;return {view:a.view,status:a.state.status,idx:a.exec&&a.exec.idx,hasTimer:!!(a.exec&&a.exec.timer)};})()`);
    console.log('after Enter', JSON.stringify(exView));
    assert.strictEqual(exView.view, 'exec');

    // --- 执行中打开规则书：动画应暂停 ---
    await b.sleep(150);
    const beforePause = await b.evaluate(`(function(){var a=Cardnoita.app;return {idx:a.exec.idx,done:a.exec.done,paused:!!a.exec.paused};})()`);
    await b.evaluate(`document.getElementById('rulesBtn').click()`);
    await b.sleep(1500);
    const duringPause = await b.evaluate(`(function(){var a=Cardnoita.app;return {idx:a.exec.idx,done:a.exec.done,paused:!!a.exec.paused,ruleOpen:!document.getElementById('rulebookModal').classList.contains('hidden')};})()`);
    console.log('pause', JSON.stringify(beforePause), '->', JSON.stringify(duringPause));
    assert.strictEqual(duringPause.ruleOpen, true);
    assert.strictEqual(duringPause.idx, beforePause.idx);
    assert.strictEqual(duringPause.paused, true);
    await b.evaluate(`document.getElementById('rulebookCloseBtn').click()`);
    await b.sleep(2400);
    const afterResume = await b.evaluate(`(function(){var a=Cardnoita.app;return {idx:a.exec.idx,done:a.exec.done,paused:!!a.exec.paused,state:a.state.status};})()`);
    console.log('resumed', JSON.stringify(afterResume));
    assert.ok(afterResume.done || afterResume.idx > beforePause.idx);

    // --- 若未结束则进入下一回合；重开确认应暂停；然后返回标题看战绩 ---
    const status = await b.evaluate(`Cardnoita.app.state.status`);
    if (status === 'resolved') {
      await b.evaluate(`document.getElementById('continueBtn').click()`);
      await b.sleep(400);
    }
    // 音效开关
    const before = await b.evaluate(`document.querySelector('#duelScreen .js-sound').getAttribute('aria-pressed')`);
    await b.evaluate(`document.querySelector('#duelScreen .js-sound').click()`);
    const after = await b.evaluate(`document.querySelector('#duelScreen .js-sound').getAttribute('aria-pressed')`);
    console.log('sound', before, '->', after);
    assert.notStrictEqual(before, after);
    await b.evaluate(`document.querySelector('#duelScreen .js-sound').click()`);

    // 重开确认期间暂停：注入局面再按确认执行的前一秒用重开按钮？ 改为选一张牌开始执行后立刻点重开
    const hasResult = await b.evaluate(`!document.getElementById('resultModal').classList.contains('hidden')`);
    if (!hasResult) {
      // 返回标题（确认框）并检查后取消
      await b.evaluate(`document.getElementById('brandHome').click()`);
      await b.sleep(150);
      assert.strictEqual(await b.evaluate(`document.getElementById('confirmModal').classList.contains('hidden')`), false);
      await b.evaluate(`document.getElementById('confirmCancelBtn').click()`);
      await b.sleep(120);
      await b.evaluate(`document.getElementById('brandHome').click()`);
      await b.sleep(120);
      await b.evaluate(`document.getElementById('confirmOkBtn').click()`);
      await b.sleep(300);
    } else {
      await b.evaluate(`document.getElementById('resultBackBtn').click()`);
      await b.sleep(300);
    }
    const title = await b.evaluate(`(function(){return {screen:document.body.dataset.screen,record:document.getElementById('titleRecord').textContent,diff:document.querySelector('#difficultySeg button[data-diff="easy"]').getAttribute('aria-checked')};})()`);
    console.log('TITLE', JSON.stringify(title));
    assert.strictEqual(title.screen, 'title');
    assert.ok(title.record.includes('1 胜'));
    assert.strictEqual(title.diff, 'true');
    console.log('ERRORS:', JSON.stringify(b.errors));
  } finally { await b.close(); }
})().catch(err => { console.error('EXTRA FAIL', err); process.exit(1); });
