/* ============================================================
   1203 Phase C：杯赛对生涯曲线的影响（带杯赛 vs 不带杯赛）
   ------------------------------------------------------------
   杯赛让一季最多 48 场，多出来的比赛也给比赛成长。
   必须确认两件事：
     1) 27~30 平台期净增在维持预算内（1205.6 M3 重定标：
        原「matchAgeFactor=0 → CA 恒定」硬守改为「净增 ≤6 且单调不降」，
        因为 M3 给平台期释放了 MATCH_PLATEAU_KEEP=0.15 的维持系数）
     2) 17~26 的加速在合理范围内，CA 峰值年龄没有大幅提前
   同时对照「双赛周训练上限 3 天」带来的训练损失 ——
   杯赛不是纯增益，它拿走了训练日，净效果才是玩家真正体验到的。
   运行：node tools/cup-career-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

const CAREER=`(function(seed,withCups){
  newGame('杯赛生涯','前锋','genius','tech','poacher','taker',seed);
  G.attr.stamina=Math.max(G.attr.stamina,10); G.fitness=fitMax(G);
  const rows=[];
  const lines=['tech','mind','body'];
  let cupAppsTotal=0, trainDaysTotal=0;
  for(let season=1;season<=16&&!G.retired;season++){
    G.roleId='key';
    /* 对照组必须是真「无杯赛生涯」：initCups 每季都会重建签表，
       不清空的话双赛周照样命中，训练上限同样缩到 3 天，对照就失真了。 */
    if(!withCups) CUP_ORDER.forEach(id=>{G.cups[id]=null;});
    fixtures=genFixture(G); viewRound=0;
    let goals=0,assists=0,rSum=0,apps=0,cupApps=0,trainDaysSeason=0;
    for(let r=0;r<38;r++){
      /* 注意：时序关键：currentTrainCap 内部按周缓存双赛周判定，而
         cupPlayWeek 结算会推进 roundIdx —— 必须先问上限（锁缓存），
         再踢杯赛。真实 UI 里 renderAll 也是先问后踢，这里对齐。 */
      const days=currentTrainCap(G);
      /* 杯赛：双赛周先踢（出场按定位自动安排） */
      if(withCups && cupWeekPreview(G)){
        const cr=cupPlayWeek(null,G);
        if(cr&&cr.m&&cr.m.played) cupApps++;
      }
      /* 1203.9：双赛周训练上限自动缩到 3 天（恢复日排在杯赛后），
         普通周练满 5 天。这里按当周上限练满，验证上限语义。 */
      doTraining(lines[r%3],'basic',days,[]);
      trainDaysTotal+=days;
      trainDaysSeason+=days;
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++;
      applyWeekResult(m,days);
      if(G.pendingReport)G.pendingReport=null;
      goals+=m.goals;assists+=m.assists;rSum+=m.rating;apps++;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.5);
    }
    cupAppsTotal+=cupApps;
    const ca=calcCA(G);
    rows.push({season,age:G.age,tier:G.clubTier,ca,stars:caStars(ca,G.clubTier),
      goals,assists,cupApps,trainDays:trainDaysSeason,avg:+(rSum/apps).toFixed(2)});
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[];
    G.fitness=fitMax(G);
  }
  return {rows,cupAppsTotal,trainDaysTotal};
})`;

let fail=0;
const ok=(name,cond,detail)=>{
  if(cond) console.log('PASS',name,detail||'');
  else{ fail++; console.log('FAIL',name,detail||''); }
};

for(const seed of [20261203,777]){
  const off=run(`${CAREER}(${seed},false)`);
  const on =run(`${CAREER}(${seed},true)`);
  console.log(`\n== seed ${seed} ==`);
  console.log('年龄  无杯赛CA  有杯赛CA   差   级别  杯赛场次');
  on.rows.forEach((r,i)=>{
    const o=off.rows[i];
    if(!o) return;
    const d=r.ca-o.ca;
    console.log(`${String(r.age).padStart(2)}岁   ${String(o.ca).padStart(3)}      ${String(r.ca).padStart(3)}    ${String(d>=0?'+'+d:d).padStart(4)}   L${r.tier}    ${r.cupApps}`);
  });
  /* 平台期：27~30 CA 净增必须在「维持预算」内（1205.6 M3 重定标）
     ------------------------------------------------------------
     原锁：plat.every(r=>r.ca===plat[0].ca) —— 要求平台期 CA 逐季恒定。
     原意：杯赛多出来的场次不能让平台期涨点（matchAgeFactor=0 硬守）。
     1205.6 M3 释放了 matchAgeFactor 的 27~30 档（0 → MATCH_PLATEAU_KEEP=0.15），
     平台期本身有了明确的维持预算，「恒定」不再是正确不变量。
     重定标为两条：① 净增 ≤6（预算上限）② 逐季单调不降（维持不该造成下滑）。
     归因：tools/_probe-m3c-12056.js Q9 实测 c=0.15 下
       seed 20261203 平台期 248→248→250→250（净增 2）
       seed 777      平台期 255→255→255→255（净增 0）
     阈值 6 取「天才真实生涯 27→30 净增均值 3.67」的约 1.6 倍余量，
     同时低于 c=0.25 的 6.00 —— 系数若被加码到 0.25 以上，此锁会红。
     owner 裁决：M3 单变量释放，本锁随版重定标（非事后放宽：
     阈值与依据在跑前写死于 tools/p1c-12056.js 信号注册段）。
     坏样本证红：系数=1（第二春）时净增远超 6；系数=0.20 时峰值后移
     触发 voice-1204「31岁CA低于峰值」红。 */
  const plat=on.rows.filter(r=>r.age>=27&&r.age<=30);
  const platNet=plat.length>=2?plat[plat.length-1].ca-plat[0].ca:0;
  const platMono=plat.every((r,i)=>i===0||r.ca>=plat[i-1].ca);
  ok(`seed ${seed} · 27~30 平台期净增 ≤6（维持预算，含杯赛）`, plat.length>=2&&platNet<=6,
    plat.map(r=>`${r.age}:${r.ca}`).join(' ')+`（净增 ${platNet}）`);
  ok(`seed ${seed} · 27~30 平台期 CA 单调不降（维持不造成下滑）`, platMono,
    plat.map(r=>r.ca).join('→'));
  /* 峰值年龄不应大幅提前（杯赛加速 ≤2 岁）。
     平台期尾部 CA 可能只差 1~2 点（训练随机路径分岔），这种「峰值」
     是噪声不是真提前 —— 只有峰值 CA 明显更高（>2）时才按年龄差判定。 */
  const peak=rows=>rows.reduce((a,b)=>b.ca>a.ca?b:a);
  const pkO=peak(off.rows), pkN=peak(on.rows);
  const pa=pkO.age, pb=pkN.age;
  const peakShiftOk=(pa-pb<=2)||(pkN.ca-pkO.ca<=2);
  ok(`seed ${seed} · CA 峰值年龄提前不超过 2 岁`, peakShiftOk,
    `无杯赛 ${pa} 岁(${pkO.ca}) / 有杯赛 ${pb} 岁(${pkN.ca})`);
  /* 平台期 CA 允许与无杯赛不同（前期成长路径本就分岔），
     但幅度必须在合理范围内 —— 杯赛不该把巅峰能力顶出一个台阶。 */
  const platOff=off.rows.filter(r=>r.age>=27&&r.age<=30);
  const gap=(plat.length&&platOff.length)?Math.abs(plat[0].ca-platOff[0].ca):0;
  ok(`seed ${seed} · 平台期 CA 与无杯赛差距 ≤15`, gap<=15,
    `无 ${platOff[0]?platOff[0].ca:'—'} / 有 ${plat[0]?plat[0].ca:'—'}（差 ${gap}）`);
  /* 1203.9：双赛周训练上限自动缩到 3 天 —— 每个双赛周少练 2 天。
     两条生涯长度可能不同（退役年龄分岔），总量不可直接比：
     按共同生涯长度（前 N 季）归一后再比。 */
  const nCommon=Math.min(off.rows.length,on.rows.length);
  const sumN=(res,n)=>res.rows.slice(0,n).reduce((a,r)=>a+(r.trainDays||0),0);
  const offN=sumN(off,nCommon), onN=sumN(on,nCommon);
  ok(`seed ${seed} · 双赛周训练上限生效（同长度生涯训练日更少）`, onN<offN,
    `前 ${nCommon} 季：无杯赛 ${offN} 天 / 有杯赛 ${onN} 天`);
  console.log(`     杯赛总出场 ${on.cupAppsTotal} 场`);
}
console.log(`\n== cup-career: ${fail?fail+' failed':'all passed'} ==`);
process.exit(fail?1:0);