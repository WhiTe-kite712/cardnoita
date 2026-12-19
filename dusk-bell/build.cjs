'use strict';
// node dusk-bell/build.cjs 在仓库根生成可双击、可独立转发的单文件 HTML。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.resolve(__dirname,file),'utf8');
const raw=read('index.html');
const css=read('style.css').replace(/url\("([\w-]+\.png)"\)/g,(_,name)=>
  'url("data:image/png;base64,'+fs.readFileSync(path.join(__dirname,name)).toString('base64')+'")');
assert.equal((css.match(/data:image\/png/g)||[]).length,3);
const page=raw.replace('<link rel="stylesheet" href="style.css">',()=>'<style>\n'+css+'\n</style>')
 .replace(/<script src="([^"]+)"><\/script>/g,(_,src)=>'<script>\n'+read(src).replace(/<\/script/gi,'<\\/script')+'\n</script>');
assert(!/<script src|<link rel="stylesheet"/.test(page));
assert.equal((page.match(/<script>/g)||[]).length,10);
const out=path.resolve(__dirname,'../指令魔杖·暮钟回廊.html');
fs.writeFileSync(out,page,'utf8');
console.log(path.basename(out),fs.statSync(out).size,'bytes');
