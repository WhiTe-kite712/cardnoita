'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { launch } = require('./cdp.js');

(async () => {
  const b = await launch({ port: 9334, width: 1440, height: 900 });
  try {
    const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
    await b.goto(url);
    await b.sleep(400);
    await b.evaluate(`document.getElementById('startBtn').click()`);
    await b.sleep(700);
    await b.screenshot(path.join(__dirname, '..', 'screenshots', 'duel-start-1440.png'));
    const info = await b.evaluate(`(function(){
      var a=window.Cardnoita.app, s=a.state;
      var st=document.getElementById('stage').getBoundingClientRect();
      var h=document.getElementById('hand').getBoundingClientRect();
      var d=document.getElementById('dock').getBoundingClientRect();
      var f=document.getElementById('foeZone').getBoundingClientRect();
      var y=document.getElementById('youZone').getBoundingClientRect();
      var cs=[].slice.call(document.querySelectorAll('#hand .card')).map(function(c){var r=c.getBoundingClientRect();return {w:r.width,h:r.height,cls:c.className};});
      return {turn:s.turn,status:s.status,hand:s.you.hand.map(h=>h.card),foeHand:s.foe.hand.map(h=>h.card),stage:{y:st.y,h:st.height,bottom:st.bottom},foe:{y:f.y,h:f.height},you:{y:y.y,h:y.height},dock:{y:d.y,h:d.height,bottom:d.bottom},handBox:{w:h.width,h:h.height},cards:cs, scrollH:document.documentElement.scrollHeight, innerH:innerHeight};
    })()`);
    console.log(JSON.stringify(info, null, 2));
    console.log('ERRORS:', JSON.stringify(b.errors));
  } finally {
    await b.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
