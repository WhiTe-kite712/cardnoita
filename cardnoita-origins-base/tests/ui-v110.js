'use strict';
/* v1.1.0/v1.1.1 UI 验收：图鉴、卡组构筑与限制、即时法术点击/拖拽/选牌、新版冥想与等待/法杖上限。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9351, width: 1440, height: 900 });
  const js = expr => b.evaluate(expr);
  async function click(sel) {
    const ok = await js(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true;})()`);
    assert.ok(ok, '找不到或无法点击：' + sel);
    await b.sleep(110);
  }
  async function setDeckName(name) {
    await js(`(function(){var i=document.getElementById('deckNameInput');i.value=${JSON.stringify(name)};i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await b.sleep(40);
  }
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(300);

    /* ---------- 标题、图鉴 ---------- */
    assert.ok((await js(`document.querySelector('.version-tag').textContent`)).includes('基础版'));
    assert.strictEqual(await js(`document.querySelector('.hero-sub-cn').textContent`), '指令魔杖·起源');
    assert.strictEqual(await js(`document.title`), 'Cardnoita · 指令魔杖·起源');
    assert.strictEqual(await js(`document.getElementById('titleDeckName').textContent`), '标准卡组 · 起源');
    assert.strictEqual(await js(`document.getElementById('titleDeckCount').textContent`), '25 张');
    assert.strictEqual(await js(`document.getElementById('titleDeckQuick').textContent`), '即时 6');

    await click('#titleCodexBtn');
    assert.strictEqual(await js(`!document.getElementById('collectionModal').classList.contains('hidden')`), true);
    const codex = await js(`(function(){return Array.from(document.querySelectorAll('#codexGrid .codex-card')).map(function(c){return {id:c.dataset.codexCard,title:c.querySelector('h3').textContent,desc:c.querySelector('.codex-desc').textContent,kind:c.querySelector('.codex-kind').textContent,quick:c.classList.contains('is-quick')};});})()`);
    assert.strictEqual(codex.length, 10);
    assert.deepStrictEqual(codex.map(c => c.id), ['shot', 'pierce', 'split', 'shield', 'heal', 'scripture', 'meditate', 'memory', 'recall', 'respite']);
    const byId = Object.fromEntries(codex.map(c => [c.id, c]));
    assert.ok(byId.scripture.desc.includes('抽 2 张牌'));
    assert.ok(byId.meditate.desc.includes('下回合手牌上限 +2/+3/+4'));
    assert.ok(byId.meditate.desc.includes('本回合法杖长度 −1/−2/−3'));
    assert.ok(byId.memory.desc.includes('牌库顶至多 3 张'));
    assert.ok(byId.recall.desc.includes('回收区最近'));
    assert.ok(byId.respite.desc.includes('抽 1 张牌') && byId.respite.desc.includes('本回合能量额外 +2') && byId.respite.desc.includes('编译长度 −1'));
    assert.ok(byId.respite.desc.includes('0 消耗'));
    assert.strictEqual(byId.scripture.kind, '即时法术');
    assert.strictEqual(byId.recall.quick, true);
    assert.strictEqual(byId.shot.quick, false);
    await b.screenshot(path.join(OUT, 'v110-codex-1440.png'));

    /* ---------- 卡组构筑：限制校验 ---------- */
    await click('[data-collection-tab="decks"]');
    assert.strictEqual(await js(`document.getElementById('deckNameInput').value`), '标准卡组 · 起源');
    assert.ok((await js(`document.getElementById('deckBuilder').textContent`)).includes('25 / 25'));
    // 满 25 张时再加入普通子弹：被阻止
    await click('[data-deck-add="shot"]');
    let draft = await js(`(function(){var d=Cardnoita.app.deckDraft;return {n:d.cards.length,msg:Cardnoita.app.deckMessage,shot:d.cards.filter(x=>x==='shot').length};})()`);
    assert.strictEqual(draft.n, 25); assert.strictEqual(draft.shot, 6); assert.ok(draft.msg.includes('上限 25'));
    // 腾出 1 张后测试「单种即时法术最多 2 张」
    await click('[data-deck-remove="shot"]');
    await click('[data-deck-add="scripture"]');
    draft = await js(`(function(){var d=Cardnoita.app.deckDraft;return {n:d.cards.length,s:d.cards.filter(x=>x==='scripture').length,msg:Cardnoita.app.deckMessage};})()`);
    assert.strictEqual(draft.n, 24); assert.strictEqual(draft.s, 2); assert.ok(draft.msg.includes('最多 2'));
    // 加回 1 张普通子弹后腾出 2 张，再加入记忆 / 冥想，使牌库仍为 25、即时 8（含喘息 1）
    await click('[data-deck-add="shot"]');
    await click('[data-deck-remove="shot"]'); await click('[data-deck-remove="shot"]');
    await click('[data-deck-add="memory"]');
    draft = await js(`(function(){var d=Cardnoita.app.deckDraft;return {n:d.cards.length,mem:d.cards.filter(x=>x==='memory').length,quick:Cardnoita.engine.validateDeck(d.cards).quickCount};})()`);
    assert.deepStrictEqual(draft, { n: 24, mem: 2, quick: 7 });
    await click('[data-deck-add="memory"]');
    draft = await js(`(function(){var d=Cardnoita.app.deckDraft;return {n:d.cards.length,mem:d.cards.filter(x=>x==='memory').length,msg:Cardnoita.app.deckMessage};})()`);
    assert.strictEqual(draft.n, 24); assert.strictEqual(draft.mem, 2); assert.ok(draft.msg.includes('最多 2'));
    await click('[data-deck-add="meditate"]');
    draft = await js(`(function(){var d=Cardnoita.app.deckDraft;return {n:d.cards.length,med:d.cards.filter(x=>x==='meditate').length,quick:Cardnoita.engine.validateDeck(d.cards).quickCount};})()`);
    assert.deepStrictEqual(draft, { n: 25, med: 2, quick: 8 });
    await setDeckName('即时研习');
    await b.screenshot(path.join(OUT, 'v110-deckbuilder-1440.png'));
    await click('[data-deck-action="save"]');
    let store = await js(`JSON.parse(JSON.stringify(Cardnoita.app.deckStore))`);
    assert.strictEqual(store.decks.length, 1);
    assert.strictEqual(store.decks[0].name, '即时研习');
    assert.strictEqual(store.decks[0].cards.length, 25);
    assert.strictEqual(await js(`document.getElementById('titleDeckName').textContent`), '即时研习');
    assert.strictEqual(await js(`document.getElementById('titleDeckQuick').textContent`), '即时 8');

    /* ---------- 图鉴直接加入卡牌 → 新卡组 → 槽位上限 5 ---------- */
    await click('[data-deck-action="new"]');
    assert.strictEqual(await js(`Cardnoita.app.deckDraft.cards.length`), 0);
    await click('[data-collection-tab="codex"]');
    await click('[data-codex-add="scripture"]');
    assert.strictEqual(await js(`document.getElementById('deckPanel').classList.contains('hidden')`), false);
    store = await js(`JSON.parse(JSON.stringify(Cardnoita.app.deckStore))`);
    assert.strictEqual(await js(`Cardnoita.app.deckDraft.cards.join(',')`), 'scripture');
    await setDeckName('经文卡组');
    await click('[data-deck-action="save"]');
    store = await js(`JSON.parse(JSON.stringify(Cardnoita.app.deckStore))`);
    assert.strictEqual(store.decks.length, 2);
    assert.strictEqual(store.activeId, store.decks[1].id, '保存并选用应把新卡组设为出战');
    assert.strictEqual(await js(`document.getElementById('titleDeckCount').textContent`), '1 张');
    assert.strictEqual(await js(`document.getElementById('titleDeckQuick').textContent`), '即时 1');

    for (let i = 1; i <= 3; i++) {
      await click('[data-deck-action="new"]');
      await click('[data-collection-tab="codex"]');
      await click('[data-codex-add="shot"]');
      await setDeckName('测试卡组 ' + i);
      await click('[data-deck-action="save"]');
    }
    store = await js(`JSON.parse(JSON.stringify(Cardnoita.app.deckStore))`);
    assert.strictEqual(store.decks.length, 5);
    await click('[data-deck-action="new"]');
    assert.ok((await js(`Cardnoita.app.deckMessage`)).includes('上限 5'));
    assert.strictEqual(await js(`Cardnoita.app.deckStore.decks.length`), 5);
    // 切回第一副「即时研习」作为出战卡组，再关闭
    const firstId = store.decks[0].id;
    await click(`[data-deck-select="${firstId}"]`);
    assert.strictEqual(await js(`Cardnoita.app.deckStore.activeId`), firstId);
    assert.strictEqual(await js(`document.getElementById('titleDeckName').textContent`), '即时研习');
    await js(`document.getElementById('collectionCloseBtn').click()`);
    await b.sleep(120);
    assert.strictEqual(await js(`document.getElementById('collectionModal').classList.contains('hidden')`), true);
    // 刷新页面后卡组与当前出战选择仍从 localStorage 恢复
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(320);
    assert.strictEqual(await js(`Cardnoita.app.deckStore.decks.length`), 5);
    assert.strictEqual(await js(`Cardnoita.app.deckStore.activeId`), firstId);
    assert.strictEqual(await js(`document.getElementById('titleDeckName').textContent`), '即时研习');
    assert.strictEqual(await js(`document.getElementById('titleDeckCount').textContent`), '25 张');

    /* ---------- 开场：注入含四张即时法术的可控局面 ---------- */
    await click('#startBtn');
    await b.sleep(420);
    await js(`(function(){
      var app=Cardnoita.app,s=app.state;
      s.turn=4; s.phase='mature'; s.status='programming'; s.winner=null; s.winReason=null;
      s.you.energy=20; s.you.energyCap=20; s.foe.energy=20; s.foe.energyCap=20;
      s.you.hp=30; s.foe.hp=30; s.you.shield=0; s.foe.shield=0;
      s.you.hand=[{uid:'qS',card:'scripture'},{uid:'qM',card:'meditate'},{uid:'qMem',card:'memory'},{uid:'qR',card:'recall'},{uid:'hShot',card:'shot'},{uid:'hShield',card:'shield'}];
      s.you.deck=['shot','pierce','shield','heal'];
      s.you.discard=[];
      s.you.burned=[]; s.you.nextTurnHandBonus=0; s.you.wandPenalty=0; s.you.handLimit=8;
      s.turnInfo.handLimit.you=8; s.turnInfo.handLimitBonus.you=0; // 本脚本前半用自定义上限 8 验即时法术；冥想的下回合按 v1.1.2 规则为 6+3=9
      s.foe.hand=[{uid:'fShield',card:'shield'}]; s.foe.deck=Array(15).fill('shot'); s.foe.discard=[]; s.foe.burned=[];
      app.board={cells:[]}; app.history=[]; app.pendingInstant=null; app.handAnim=false;
      app.vitals={you:{hp:30,shield:0},foe:{hp:30,shield:0}};
      app._debug.renderAll();
    })()`);
    await b.sleep(250);
    assert.strictEqual(await js(`document.querySelectorAll('#hand .quick-card').length`), 4);
    assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="qS"]').dataset.quick`), '1');
    assert.ok((await js(`document.querySelector('#hand .card[data-quick="1"] .card-kind').textContent`)).includes('即时法术'));
    assert.ok((await js(`document.getElementById('handHint').textContent`)).includes('即时法术'));
    await b.screenshot(path.join(OUT, 'v110-instant-hand-1440.png'));

    /* ---------- 点击释放：经文抽 2 ---------- */
    await click('#hand .card[data-uid="qS"]');
    await b.sleep(200);
    let st = await js(`(function(){var app=Cardnoita.app,s=app.state;return {energy:s.you.energy,hand:s.you.hand.map(h=>({uid:h.uid,card:h.card,healAmount:h.healAmount,heldTurns:h.heldTurns})),deck:s.you.deck,discard:s.you.discard,toast:document.getElementById('toast').textContent,board:app.board.cells.length,slots:document.getElementById('capMeter').textContent,modal:!document.getElementById('instantChoiceModal').classList.contains('hidden')};})()`);
    assert.strictEqual(st.energy, 19);
    assert.deepStrictEqual(st.deck, ['shot', 'pierce']);
    assert.strictEqual(st.discard[0], 'scripture');
    assert.strictEqual(st.hand.length, 7);
    const drawnHeal = st.hand.find(h => h.card === 'heal');
    assert.ok(drawnHeal); assert.strictEqual(drawnHeal.healAmount, 4); assert.strictEqual(drawnHeal.heldTurns, 0);
    assert.strictEqual(st.board, 0); assert.ok(st.slots.includes('占槽 0/4'));
    assert.ok(st.toast.includes('经文：抽到 治疗、护盾'), 'toast=' + st.toast);
    assert.strictEqual(st.modal, false);

    /* ---------- 记忆：弹窗选牌，选 1 张，其余进回收区 ---------- */
    await click('#hand .card[data-uid="qMem"]');
    await b.sleep(160);
    assert.strictEqual(await js(`!document.getElementById('instantChoiceModal').classList.contains('hidden')`), true);
    const memOpts = await js(`Array.from(document.querySelectorAll('#instantChoiceOptions .instant-option')).map(function(b){return b.querySelector('.instant-option-main b').textContent;})`);
    assert.deepStrictEqual(memOpts, ['穿甲弹', '普通子弹', '经文']);
    assert.ok((await js(`document.getElementById('instantChoiceSub').textContent`)).includes('牌库顶'));
    await b.screenshot(path.join(OUT, 'v110-instant-choice-1440.png'));
    await click('#instantChoiceOptions .instant-option[data-choice-index="0"]');
    await b.sleep(180);
    st = await js(`(function(){var app=Cardnoita.app,s=app.state;return {energy:s.you.energy,hand:s.you.hand.map(h=>h.card),discard:s.you.discard,pending:app.pendingInstant,modal:!document.getElementById('instantChoiceModal').classList.contains('hidden'),toast:document.getElementById('toast').textContent};})()`);
    assert.strictEqual(st.energy, 18);
    assert.ok(st.hand.includes('pierce'));
    assert.strictEqual(st.modal, false); assert.strictEqual(st.pending, null);
    assert.ok(st.toast.includes('记忆：选择 穿甲弹'));
    assert.ok(st.discard.includes('memory'));
    assert.strictEqual(st.discard.filter(x => x === 'pierce').length, 0, '选中的牌不应留在回收区');

    /* ---------- 回流：从回收区最近 3 张选 1 ---------- */
    await click('#hand .card[data-uid="qR"]');
    await b.sleep(160);
    assert.strictEqual(await js(`!document.getElementById('instantChoiceModal').classList.contains('hidden')`), true);
    const recallOpts = await js(`Array.from(document.querySelectorAll('#instantChoiceOptions .instant-option')).map(function(b){return b.querySelector('.instant-option-main b').textContent;})`);
    assert.deepStrictEqual(recallOpts, ['记忆', '经文', '普通子弹']);
    assert.ok((await js(`document.getElementById('instantChoiceSub').textContent`)).includes('回收区最近'));
    await click('#instantChoiceOptions .instant-option[data-choice-index="0"]');
    await b.sleep(180);
    st = await js(`(function(){var app=Cardnoita.app,s=app.state;return {energy:s.you.energy,hand:s.you.hand.map(h=>h.card),discard:s.you.discard.toast,toast:document.getElementById('toast').textContent,pending:app.pendingInstant};})()`);
    assert.strictEqual(st.energy, 17);
    assert.ok(st.hand.includes('memory'));
    assert.ok(st.toast.includes('回流：选择 记忆'));
    assert.strictEqual(st.pending, null);

    /* ---------- 冥想 v1.1.1：下回合手牌上限 +3、本回合法杖 4→2 ---------- */
    await click('#hand .card[data-uid="qM"]');
    await b.sleep(180);
    st = await js(`(function(){var s=Cardnoita.app.state;return {energy:s.you.energy,next:s.you.nextTurnHandBonus,penalty:s.you.wandPenalty,cap:Cardnoita.engine.turnCapacity(s,'you'),discard:s.you.discard,toast:document.getElementById('toast').textContent,stats:document.getElementById('phaseStats').textContent,slots:document.getElementById('capMeter').textContent};})()`);
    assert.strictEqual(st.energy, 16);
    assert.strictEqual(st.next, 3);
    assert.strictEqual(st.penalty, 2);
    assert.strictEqual(st.cap, 2);
    assert.ok(st.stats.includes('下回合手牌9'), 'stats=' + st.stats);
    assert.ok(st.stats.includes('冥想惩罚−2'), 'stats=' + st.stats);
    assert.ok(st.stats.includes('编程上限2'), 'stats=' + st.stats);
    assert.ok(st.toast.includes('下回合手牌上限 +3（至 9）') && st.toast.includes('本回合法杖 −2（剩 2 格）'), 'toast=' + st.toast);
    assert.ok(st.slots.includes('冥想 −2'), 'capMeter=' + st.slots);
    await b.screenshot(path.join(OUT, 'v110-instant-after-1440.png'));

    /* ---------- 拖出手牌区释放 + 拖回取消 ---------- */
    await js(`(function(){var app=Cardnoita.app,s=app.state;s.you.energy=20;s.you.deck=['shot','shield','pierce'];s.you.discard=[];s.you.hand.push({uid:'qDrag',card:'scripture'},{uid:'qCancel',card:'memory'});app._debug.renderAll();})()`);
    await b.sleep(150);
    let dragInfo = await js(`(function(){
      var src=document.querySelector('#hand .card[data-uid="qDrag"]');
      var dt=new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      return {show:document.getElementById('instantDropZone').classList.contains('show'),body:document.body.classList.contains('instant-dragging')};
    })()`);
    assert.deepStrictEqual(dragInfo, { show: true, body: true });
    await b.sleep(220); // 等释放区的淡入动画结束再截图
    await b.screenshot(path.join(OUT, 'v110-instant-drag-1440.png'));
    await js(`(function(){
      var dz=document.getElementById('instantDropZone'),src=document.querySelector('#hand .card[data-uid="qDrag"]');
      var dt=new DataTransfer();
      dz.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
      dz.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
      src.dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dt}));
    })()`);
    await b.sleep(220);
    st = await js(`(function(){var app=Cardnoita.app,s=app.state;return {energy:s.you.energy,hand:s.you.hand.map(h=>h.card),show:document.getElementById('instantDropZone').classList.contains('show'),toast:document.getElementById('toast').textContent};})()`);
    assert.strictEqual(st.energy, 19);
    assert.ok(!st.hand.includes('scripture'));
    assert.strictEqual(st.show, false);
    assert.ok(st.toast.includes('经文'), 'toast=' + st.toast);
    // 拖回底栏：不释放、不耗能
    await js(`(function(){
      var src=document.querySelector('#hand .card[data-uid="qCancel"]');var dt=new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      var dock=document.getElementById('dock');
      dock.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
      dock.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
      src.dispatchEvent(new DragEvent('dragend',{bubbles:true,cancelable:true,dataTransfer:dt}));
    })()`);
    await b.sleep(160);
    st = await js(`(function(){var app=Cardnoita.app,s=app.state;return {energy:s.you.energy,has:!!s.you.hand.find(h=>h.uid==='qCancel'),quickIds:s.you.hand.filter(h=>Cardnoita.engine.isQuickCard(h)).map(h=>h.card),modal:!document.getElementById('instantChoiceModal').classList.contains('hidden'),pending:!!app.pendingInstant};})()`);
    assert.strictEqual(st.energy, 19);
    assert.strictEqual(st.has, true);
    assert.strictEqual(st.modal, false); assert.strictEqual(st.pending, false);
    assert.ok(st.quickIds.includes('memory'));

    /* ---------- 释放即时法术后仍可确认，并进入下一回合：抽 4 ---------- */
    // 先把可能残留的 memory 放回手牌即可；选普通子弹写入魔杖
    await click('#hand .card[data-uid="hShot"]');
    assert.strictEqual(await js(`Cardnoita.app.board.cells.map(c=>c.card).join(',')`), 'shot');
    assert.ok((await js(`document.getElementById('capMeter').textContent`)).includes('占槽 1/2'));
    await click('#confirmBtn');
    await b.sleep(300);
    // 如果弹出了结算后的结果，直接跳出；否则跳过动画
    await js(`(function(){var btn=document.getElementById('execSkipBtn');if(btn&&!btn.disabled)btn.click();})()`);
    await b.sleep(900);
    let after = await js(`(function(){var a=Cardnoita.app,s=a.state;return {status:s.status,turn:s.turn,winner:s.winner,done:a.exec&&a.exec.done,continueHidden:document.getElementById('continueBtn').classList.contains('hidden'),toast:document.getElementById('toast').textContent};})()`);
    assert.ok(after.turn === 4, '应仍为第 4 回合，实际 ' + JSON.stringify(after));
    if (after.status === 'resolved') {
      assert.strictEqual(after.done, true);
      assert.strictEqual(after.continueHidden, false);
      await click('#continueBtn');
      await b.sleep(420);
      after = await js(`(function(){var s=Cardnoita.app.state;return {status:s.status,turn:s.turn,drawCount:s.turnInfo.drawCount.you,baseDraw:s.turnInfo.baseDraw.you,handLimit:s.turnInfo.handLimit.you,handBonus:s.turnInfo.handLimitBonus.you,next:s.you.nextTurnHandBonus,penalty:s.you.wandPenalty,cap:Cardnoita.engine.turnCapacity(s,'you'),hand:s.you.hand.length,toast:document.getElementById('toast').textContent,stats:document.getElementById('phaseStats').textContent};})()`);
      assert.strictEqual(after.turn, 5);
      assert.strictEqual(after.status, 'programming');
      if (after.status === 'programming') {
        assert.strictEqual(after.handLimit, 9);
        assert.strictEqual(after.handBonus, 3);
        assert.strictEqual(after.hand, 9);
        assert.strictEqual(after.drawCount, 2); // 手牌 7 → 补抽至 9
        assert.strictEqual(after.baseDraw, 3);
        assert.strictEqual(after.next, 0);
        assert.strictEqual(after.penalty, 0);
        assert.strictEqual(after.cap, 4);
        assert.ok(after.stats.includes('抽牌2'), after.stats);
        assert.ok(after.stats.includes('手牌上限9'), after.stats);
        assert.ok(after.stats.includes('编程上限4'), after.stats);
        assert.ok(after.toast.includes('冥想生效'), after.toast);
      }
      await b.screenshot(path.join(OUT, 'v110-meditate-next-turn-1440.png'));
    }

    /* ---------- 能量不足时即时卡不可用 ---------- */
    await js(`(function(){var app=Cardnoita.app,s=app.state;if(s.status!=='programming')return;s.you.energy=0;s.you.hand=[{uid:'qPoor',card:'scripture'}];s.you.deck=['shot','shot'];app._debug.renderAll();})()`);
    if ((await js(`Cardnoita.app.state.status`)) === 'programming') {
      assert.strictEqual(await js(`document.querySelector('#hand .card[data-uid="qPoor"]').classList.contains('is-disabled')`), true);
      await js(`document.querySelector('#hand .card[data-uid="qPoor"]').click()`);
      await b.sleep(120);
      assert.strictEqual(await js(`Cardnoita.app.state.you.energy`), 0);
      assert.strictEqual(await js(`Cardnoita.app.state.you.hand.length`), 1);
    }

    console.log('ERRORS', JSON.stringify(b.errors));
    assert.deepStrictEqual(b.errors, []);
    console.log('V110 UI OK');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('V110 UI FAIL', err); process.exit(1); });
