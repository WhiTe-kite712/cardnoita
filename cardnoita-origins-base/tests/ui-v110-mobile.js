'use strict';
/* v1.1.0 窄屏（390×844）：标题、图鉴、卡组构筑与即时手牌不产生横向溢出。 */
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const assert = require('assert');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9352, width: 390, height: 844 });
  try {
    await b.goto(pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await b.sleep(320);
    await b.screenshot(path.join(OUT, 'v110-title-390.png'));
    let m = await b.evaluate(`(function(){var t=document.getElementById('titleScreen');return {sw:t.scrollWidth,cw:t.clientWidth,body:document.documentElement.scrollWidth,iw:innerWidth};})()`);
    assert.ok(m.sw <= m.cw && m.body <= m.iw, JSON.stringify(m));

    await b.evaluate(`document.getElementById('titleCodexBtn').click()`);
    await b.sleep(220);
    m = await b.evaluate(`(function(){var c=document.querySelector('.collection-body'),card=document.querySelector('.collection-card');return {bodySw:c.scrollWidth,bodyCw:c.clientWidth,cardSw:card.scrollWidth,cardCw:card.clientWidth,docSw:document.documentElement.scrollWidth,iw:innerWidth,n:document.querySelectorAll('.codex-card').length};})()`);
    assert.strictEqual(m.n, 10);
    assert.ok(m.bodySw <= m.bodyCw && m.cardSw <= m.cardCw, JSON.stringify(m));
    await b.screenshot(path.join(OUT, 'v110-codex-390.png'));

    await b.evaluate(`document.querySelector('[data-collection-tab="decks"]').click()`);
    await b.sleep(220);
    m = await b.evaluate(`(function(){var c=document.querySelector('.collection-body'),card=document.querySelector('.collection-card'),rows=document.querySelectorAll('.deck-row');return {bodySw:c.scrollWidth,bodyCw:c.clientWidth,cardSw:card.scrollWidth,cardCw:card.clientWidth,rows:rows.length,rowsOverflow:Array.from(rows).some(function(r){return r.scrollWidth>r.clientWidth+1;})};})()`);
    assert.strictEqual(m.rows, 10);
    assert.ok(m.bodySw <= m.bodyCw && m.cardSw <= m.cardCw && !m.rowsOverflow, JSON.stringify(m));
    await b.screenshot(path.join(OUT, 'v110-deckbuilder-390.png'));

    await b.evaluate(`document.getElementById('collectionCloseBtn').click()`);
    await b.sleep(150);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(380);
    await b.evaluate(`(function(){var app=Cardnoita.app,s=app.state;s.turn=4;s.phase='mature';s.you.energy=20;s.you.energyCap=20;s.you.hp=30;s.foe.hp=30;s.you.hand=[{uid:'q1',card:'scripture'},{uid:'q2',card:'meditate'},{uid:'q3',card:'memory'},{uid:'q4',card:'recall'},{uid:'h1',card:'shot'},{uid:'h2',card:'shield'}];s.you.deck=['shot','pierce','shield','heal'];s.you.discard=[];app.handAnim=false;app._debug.renderAll();})()`);
    await b.sleep(250);
    m = await b.evaluate(`(function(){return {docSw:document.documentElement.scrollWidth,iw:innerWidth,quick:document.querySelectorAll('#hand .quick-card').length,handSw:document.getElementById('hand').scrollWidth,handCw:document.getElementById('hand').clientWidth};})()`);
    assert.strictEqual(m.quick, 4);
    assert.ok(m.docSw <= m.iw, JSON.stringify(m));
    await b.screenshot(path.join(OUT, 'v110-instant-hand-390.png'));
    assert.deepStrictEqual(b.errors, []);
    console.log('MOBILE', JSON.stringify(m));
    console.log('ERRORS []');
    console.log('V110 MOBILE OK');
  } finally {
    await b.close();
  }
})().catch(err => { console.error('V110 MOBILE FAIL', err); process.exit(1); });
