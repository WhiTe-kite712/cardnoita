'use strict';
// 对两副工坊牌组使用相同的种子和位置，汇总每个种子的差值。只用 Node 内置模块。
// node compare.cjs [原码] [新码] [每对种子数] [起始种子] [可选输出路径]
const fs=require('node:fs'),assert=require('node:assert/strict');
const P=require('./practice'),B=require('./rules'),C=require('./circuit');
const before=process.argv[2]||'V1-E3323021210210320';
const after=process.argv[3]||'V1-E2323021210210321';
const a=C.decode(before),b=C.decode(after);
const n=Number(process.argv[4]||800),start=Number(process.argv[5]||1550101);
assert(a&&b&&Number.isSafeInteger(n)&&n>1&&n<=50000&&Number.isSafeInteger(start));
const round=v=>Math.round(1e3*v)/1e3;
function compare(group,count,first){
  const left=P.trial(a,count,first,group),right=P.trial(b,count,first,group);
  const deltas=[];
  for(let i=0;i<count;i++){
    const read=()=>P.summary(right.results).points-P.summary(left.results).points;
    const prev=read();
    const size=Object.keys(group).length*2;
    for(let j=0;j<size;j++){
      assert(left.next());assert(right.next());
    }
    deltas.push((read()-prev)*100/size);
  }
  assert(!left.next()&&!right.next());
  const average=deltas.reduce((n,v)=>n+v,0)/count;
  const error=1.96*Math.sqrt(deltas.reduce((n,v)=>n+(v-average)**2,0)/(count*(count-1)));
  const values=t=>({pct:round(P.summary(t.results).pct),rows:t.results.map(r=>({...r,pct:round(P.summary([r]).pct)}))});
  return {pairs:count,start:first,gamesPerList:left.total,before:values(left),after:values(right),
    change:round(average),interval95:[round(average-error),round(average+error)]};
}
const output={before,after,change:P.difference(a,b),rank:'normal',results:{}};
for(const [name,group] of [['starter',B.lists],['elite',C.elites]]){
  const sample=compare(group,20,354001),check=compare(group,n,start);
  console.log(name,'in workshop',sample.before.pct,sample.after.pct,'retest',check.before.pct,check.after.pct,'difference',check.change,check.interval95);
  output.results[name]={sample,check};
}
if(process.argv[6])fs.writeFileSync(process.argv[6],JSON.stringify(output,null,2)+'\n','utf8');
