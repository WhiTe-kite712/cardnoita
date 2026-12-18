'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');
const OUT = path.join(__dirname, '..', 'screenshots');

(async () => {
  const b = await launch({ port: 9338, width: 1366, height: 768 });
  try {
    const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
    await b.goto(url);
    await b.sleep(500);
    await b.screenshot(path.join(OUT, 'title-1366x768.png'));
    console.log('title 1366', await b.evaluate(`(function(){var t=document.getElementById('titleScreen');return {sw:t.scrollWidth,sh:t.scrollHeight,cw:t.clientWidth,ch:t.clientHeight};})()`));

    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(500);
    await b.screenshot(path.join(OUT, 'duel-start-1366x768.png'));
    const info = await b.evaluate(`(function(){var g=function(id){var e=document.getElementById(id);var r=e.getBoundingClientRect();return {y:Math.round(r.y),h:Math.round(r.height),bottom:Math.round(r.bottom),w:Math.round(r.width)};};return {inner:[innerWidth,innerHeight],foe:g('foeZone'),stage:g('stage'),you:g('youZone'),dock:g('dock'),hand:g('hand'),actions:g('undoBtn'),docSW:document.documentElement.scrollWidth,docSH:document.documentElement.scrollHeight};})()`);
    console.log('duel 1366', JSON.stringify(info));

    // 8 张手牌
    await b.evaluate(`(function(){var app=Cardnoita.app,s=app.state;s.turn=4;s.phase='mature';s.you.energy=20;s.you.energyCap=20;s.you.hp=31;s.foe.hp=27;s.you.shield=6;s.foe.shield=6;s.you.hand=[{uid:'d1',card:'shot'},{uid:'d2',card:'split'},{uid:'d3',card:'pierce'},{uid:'d4',card:'shield'},{uid:'d5',card:'shot'},{uid:'d6',card:'heal'},{uid:'d7',card:'split'},{uid:'d8',card:'shot'}];app.vitals={you:{hp:31,shield:6},foe:{hp:27,shield:6}};app._debug.renderAll();})()`);
    await b.sleep(500);
    await b.screenshot(path.join(OUT, 'duel-mature-hand8-1366x768.png'));
    console.log('1366 hand8', await b.evaluate(`(function(){var g=function(id){var e=document.getElementById(id);var r=e.getBoundingClientRect();return {y:Math.round(r.y),h:Math.round(r.height),bottom:Math.round(r.bottom),w:Math.round(r.width)};};return {foe:g('foeZone'),stage:g('stage'),you:g('youZone'),dock:g('dock'),cards:[...document.querySelectorAll('#hand .card')].map(c=>{var r=c.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),bottom:Math.round(r.bottom)}}),docSH:document.documentElement.scrollHeight,innerH:innerHeight};})()`));

    // 1920x1080
    await b.setViewport(1920, 1080);
    await b.sleep(250);
    await b.screenshot(path.join(OUT, 'duel-mature-hand8-1920x1080.png'));
    await b.setViewport(1024, 768);
    await b.sleep(250);
    await b.screenshot(path.join(OUT, 'duel-mature-hand8-1024x768.png'));
    console.log('1024', await b.evaluate(`(function(){var g=function(id){var e=document.getElementById(id);var r=e.getBoundingClientRect();return {y:Math.round(r.y),h:Math.round(r.height),bottom:Math.round(r.bottom),w:Math.round(r.width)};};return {inner:[innerWidth,innerHeight],stage:g('stage'),dock:g('dock'),hand:g('hand'),docSW:document.documentElement.scrollWidth,docSH:document.documentElement.scrollHeight};})()`));

    // 手机竖屏
    await b.setViewport(390, 844);
    await b.sleep(300);
    await b.screenshot(path.join(OUT, 'duel-mature-hand8-390x844.png'));
    console.log('390', await b.evaluate(`(function(){return {inner:[innerWidth,innerHeight],sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight};})()`));
    await b.evaluate(`window.scrollTo(0,0); document.getElementById('brandHome').click()`);
    await b.sleep(200);
    // 窄屏确认框
    await b.evaluate(`document.getElementById('confirmCancelBtn').click(); window.scrollTo(0,0)`);
    await b.setViewport(390, 844);
    await b.evaluate(`document.getElementById('brandHome').click()`);
    await b.sleep(150);
    await b.evaluate(`document.getElementById('confirmOkBtn').click()`);
    await b.sleep(400);
    await b.screenshot(path.join(OUT, 'title-390x844.png'));
    console.log('title 390', await b.evaluate(`(function(){var t=document.getElementById('titleScreen');return {sw:t.scrollWidth,sh:t.scrollHeight,cw:t.clientWidth,ch:t.clientHeight};})()`));
    console.log('ERRORS:', JSON.stringify(b.errors));
  } finally { await b.close(); }
})().catch(err => { console.error(err); process.exit(1); });
