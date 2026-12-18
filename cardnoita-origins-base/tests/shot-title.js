'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('assert');
const { launch } = require('./cdp.js');

(async () => {
  const b = await launch({ port: 9333, width: 1440, height: 900 });
  try {
    const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
    await b.goto(url);
    await b.sleep(600);
    await b.screenshot(path.join(__dirname, '..', 'screenshots', 'title-1440.png'));
    const info = await b.evaluate(`(function(){
      var t=document.getElementById('titleScreen');
      var r=t.getBoundingClientRect();
      var m=document.querySelector('.title-main').getBoundingClientRect();
      var code=document.querySelector('.hero-art').getBoundingClientRect();
      var footer=document.querySelector('.title-footer').getBoundingClientRect();
      return {titleH:t.scrollHeight, innerH:innerHeight, main:{x:m.x,y:m.y,w:m.width,h:m.height}, code:{x:code.x,y:code.y,w:code.width,h:code.height}, footer:{y:footer.y,h:footer.height}, heroZ:getComputedStyle(document.querySelector('.hero')).zIndex, artZ:getComputedStyle(document.querySelector('.hero-art')).zIndex, screen:document.body.dataset.screen, ready:!!window.Cardnoita};
    })()`);
    assert.strictEqual(await b.evaluate(`!!document.querySelector('.hero-code') || !!document.querySelector('.code-window')`), false, '旧时点演示应已移除');
    assert.strictEqual(await b.evaluate(`!!document.querySelector('.hero-art svg')`), true, '新魔杖与卡牌插画应存在');
    assert.ok(info.code.w > 300 && info.code.h > 250, '插画应有可用的视觉尺寸');
    assert.ok(info.titleH <= info.innerH + 1, '1440×900 下标题页不应出现纵向溢出');
    assert.ok(Number(info.heroZ) > Number(info.artZ), 'CARDNOITA / 文字层的 z-index 应高于插画层');
    console.log(JSON.stringify(info, null, 2));
    console.log('ERRORS:', JSON.stringify(b.errors));
  } finally {
    await b.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
