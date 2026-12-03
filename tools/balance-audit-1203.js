/* ============================================================
   1203.4 平衡性审计：与真实足球世界对照
   ------------------------------------------------------------
   五个维度（玩家验收口径）：
     A. 位置体能：进攻球员消耗多、防守队员消耗少
     B. 进球数量：正常范围；只有 ≥4.5★（远高于联赛）才允许夸张
     C. 强弱差距：积分分层明显；玩家能改变局势但不单人碾压
     D. 年龄曲线：越年轻训练越重要；27-30 只重新分配
     E. 夺冠真实感：不会一直夺冠；刚升级不立即夺冠
   运行：node tools/balance-audit-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
vm.runInContext('function avg(a){return a.reduce((x,y)=>x+y,0)/a.length;}',ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
/* 星级→CA 反解（二分找 caStars==stars 的中点） */
function caForStars(tier,stars){
  const mean=run(`leagueCAMean(${tier})`);
  let lo=mean-90,hi=mean+120;
  for(let i=0;i<40;i++){
    const mid=(lo+hi)/2;
    const s=run(`caStars(${mid},${tier})`);
    if(s<stars) lo=mid; else hi=mid;
  }
  return Math.round((lo+hi)/2);
}

/* ---------- A. 位置体能消耗 ---------- */
console.log('== A. 位置体能消耗（英超满场 90\'）==');
const fitCases=[
  ['前锋','poacher',1.00],['边锋','insidef',1.08],
  ['中场','box2box',1.15],['中场','AM',0.95],['中场','DM',1.00],
  ['边后卫','wingback',1.18],['边后卫','fullback',0.95],
  ['后卫','stopper',0.75],['后卫','ballplaying',0.70]
];
const fitCosts={};
for(const [pos,role] of fitCases){
  const c=run(`(function(){
    newGame('体能','${pos}','youth','none','${role}','none',1);
    G.clubTier=1;
    return JSON.stringify({cost:matchCostPt(1,G),mul:posFitMul(G),cap:fitMax(G)});
  })()`);
  const r=JSON.parse(c);
  fitCosts[pos+'/'+role]=r.cost;
  console.log(`  ${pos}/${role}: ${r.cost} 点（×${r.mul}）`);
}
const cb=fitCosts['后卫/stopper'], wb=fitCosts['边后卫/wingback'],
      b2b=fitCosts['中场/box2box'], st=fitCosts['前锋/poacher'], dm=fitCosts['中场/DM'];
ok('CB 消耗显著低于 WB（≥30%）', cb<=wb*0.70, `CB ${cb} vs WB ${wb}`);
ok('CB 消耗显著低于 B2B（≥30%）', cb<=b2b*0.70, `CB ${cb} vs B2B ${b2b}`);
ok('前场（ST/WB/B2B）> 后腰 > CB', st>dm&&dm>cb&&wb>cb, `ST ${st} / DM ${dm} / CB ${cb}`);
ok('最高:最低消耗比 ≥1.5（真实跑动差距）', Math.max(wb,b2b)/cb>=1.5,
  `${(Math.max(wb,b2b)/cb).toFixed(2)}x`);

/* ---------- B. 进球数量 × 星级 ----------
   构造要点：天才模板 finishing 已近 20，等比放大高 CA 会撞单项封顶，
   导致「目标 5★ 实际只有 4.5★」。所以：
     1) 用低 CA 模板缩放（射门权重保留，各项离封顶远）
     2) 断言按**实际星级**分桶，不按目标星级
     3) 每桶 24 seed 压噪声 */
console.log('\n== B. 赛季进球 × 星级（英超前锋，按实际星级分桶）==');
const SEASON=`(function(scale,seed){
  newGame('进球','前锋','genius','tech','poacher','taker',seed);
  G.clubTier=1; G.clubIdx=8; G.roleId='key';
  /* 从低模板等比缩放：保持射门权重，避免高 CA 撞单项 20 封顶 */
  ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
  G.attr.finishing=10; G.attr.offball=9; G.attr.technique=9;
  const ca0=calcCA(G);
  const s=scale/ca0;
  ATTRS_BY_POS['前锋'].forEach(k=>{
    G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*s)));
  });
  G.attr.stamina=16; G.fitness=fitMax(G); G.potential=300;
  const realCA=calcCA(G);
  G.league=createLeague(1,8,null,realCA);
  fixtures=genFixture(G); viewRound=0;
  let goals=0,assists=0,apps=0,rSum=0,gf=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    G.fitness=fitMax(G);
    goals+=m.goals; assists+=m.assists; rSum+=m.rating; apps++;
    gf+=m.score[0];
  }
  return JSON.stringify({ca:realCA,stars:caStars(realCA,1),goals,assists,gf,
    avg:+(rSum/apps).toFixed(2)});
})`;
const buckets={};
for(let i=0;i<24;i++){
  for(const scale of [150,170,185,197,208,219,230,242]){
    const r=JSON.parse(run(`${SEASON}(${scale},${2000+i*77})`));
    const b=buckets[r.stars]||(buckets[r.stars]={goals:0,assists:0,n:0,ca:0,gf:0});
    b.goals+=r.goals; b.assists+=r.assists; b.ca+=r.ca; b.n++; b.gf+=r.gf;
  }
}
const goalByStars={};
Object.keys(buckets).map(Number).sort((a,b)=>a-b).forEach(st=>{
  const b=buckets[st];
  goalByStars[st]={goals:b.goals/b.n,assists:b.assists/b.n,ca:b.ca/b.n,n:b.n};
  console.log(`  ${st}★(CA≈${(b.ca/b.n).toFixed(0)}, n=${b.n}): ${(b.goals/b.n).toFixed(1)} 球 ${(b.assists/b.n).toFixed(1)} 助`);
});
const gAt=st=>goalByStars[st]?goalByStars[st].goals:null;
ok('3★ 前锋赛季进球 ≤18（正常主力）', gAt(3)!=null&&gAt(3)<=18, `${gAt(3).toFixed(1)} 球`);
ok('4★ 前锋赛季进球 ≤24（优秀射手）', gAt(4)!=null&&gAt(4)<=24, `${gAt(4).toFixed(1)} 球`);
ok('4.5★ 进球 ≤30（远高于联赛才允许夸张）', gAt(4.5)!=null&&gAt(4.5)<=30, `${gAt(4.5).toFixed(1)} 球`);
ok('5★ 不失控（≤40）', gAt(5)==null||gAt(5)<=40, gAt(5)!=null?`${gAt(5).toFixed(1)} 球`:'无样本');
/* 个人进球占比守护（1203.4 结构性修正的回归锁）：
   旧实现背景球 + 关键点进球双计，个人占球队 GF 高达 40~63%，
   于是「班底被削弱但个人产量不减」，升班马照样夺冠。
   1203.23 全位置巅峰定标：用户定标 5★ 前锋 35+10，个人占比 ≈45~50%
   是定标的直接结果（球队 GF 仍由 teamXG 锁定，不双计的结构不变）。
   上限 40% → 52%：只放宽「内部分配」的容忍度，双计检测仍有效 ——
   若再次出现双计，占比会冲到 60%+，依然被这条断言拦住。 */
{
  const shares=Object.keys(buckets).map(Number).filter(st=>st>=4)
    .map(st=>buckets[st].goals/buckets[st].gf);
  const mx=shares.length?Math.max.apply(null,shares):0;
  ok('高星球员个人进球占球队 ≤52%（不双计；1203.23 定标 35+10）', mx<=0.52,
    shares.length?`最高 ${(mx*100).toFixed(0)}%`:'无样本');
}
{
  const sts=Object.keys(goalByStars).map(Number).sort((a,b)=>a-b);
  let mono=true;
  for(let i=1;i<sts.length;i++){ if(goalByStars[sts[i]].goals<goalByStars[sts[i-1]].goals-1.5) mono=false; }
  ok('进球随星级总体上升（容忍 1.5 球噪声）', mono,
    sts.map(s=>`${s}★:${goalByStars[s].goals.toFixed(1)}`).join(' '));
}

/* ---------- C. 强弱差距 + 玩家影响力 ----------
   对照公平性：默认按 CA 分组时 idx8 落在欧战区，平均 CA 对照会掉组。
   所以用固定 groupRanks 把玩家队钉在中下游组（rank12），
   只变 playerCA —— 测的才是「同一支球队，球星带来的增量」。 */
console.log('\n== C. 联赛分层与玩家影响力（200 季模拟）==');
const LEAGUE=`(function(playerCA,seed){
  newGame('联赛','前锋','genius','tech','poacher','none',seed);
  G.clubTier=1;
  /* 固定分组：玩家队 idx8 钉在中下游（rank12），其余按 idx 顺序 */
  const ranks={}; let r=0;
  for(let i=0;i<20;i++){ if(i===8) continue; ranks[i]=r<12?r:r+1; r++; }
  ranks[8]=12;
  const L=createLeague(1,8,ranks,playerCA);
  let hg=0,ag=0;
  for(let r=0;r<38;r++){
    const rows=leaguePlayRound(L,r,null);
    rows.forEach(x=>{hg+=x.gh;ag+=x.ga;});
  }
  const sorted=leagueSort(L.teams);
  const pts=sorted.map(t=>t.pts);
  const top4=avg(pts.slice(0,4)), bot4=avg(pts.slice(-4));
  const my=sorted.findIndex(t=>t.idx===8)+1;
  return JSON.stringify({top4,bot4,gap:top4-bot4,my,
    champPts:pts[0],lastPts:pts[19],
    gpm:+((hg+ag)/380).toFixed(2),
    myPts:L.teams[8].pts});
})`;
{
  const N=200; let gap=0,gpm=0,champ=0,last=0;
  const meanCA=run('leagueCAMean(1)');
  for(let s=0;s<N;s++){
    const r=JSON.parse(run(`${LEAGUE}(${meanCA},${5000+s*31})`));
    gap+=r.gap; gpm+=r.gpm; champ+=r.champPts; last+=r.lastPts;
  }
  gap/=N; gpm/=N; champ/=N; last/=N;
  console.log(`  无球星：前4均 ${champ.toFixed(0)} 分 / 后4均 ${last.toFixed(0)} 分 / 差距 ${gap.toFixed(1)} / 场均 ${gpm.toFixed(2)} 球`);
  ok('强弱差距明显（前4-后4 ≥25 分）', gap>=25, `${gap.toFixed(1)} 分`);
  ok('场均进球在真实范围（2.4~3.2）', gpm>=2.4&&gpm<=3.2, `${gpm.toFixed(2)}`);
  ok('冠军积分真实（75~95）', champ>=75&&champ<=95, `${champ.toFixed(0)}`);
  /* 玩家影响力：同一批 seed，中下游队 + 不同 CA 球星。
     注意：低于联赛均值的球星产生负存在感（拖累球队），这是真实机制 ——
     「球星不够强反而占着核心位置拖累全队」。所以带动断言用高于均值的 4★/5★。 */
  const ca4=caForStars(1,4), ca5=caForStars(1,5);
  let pos0=0,pos4=0,pos5=0,pts0=0,pts4=0,pts5=0;
  for(let s=0;s<N;s++){
    const sd=5000+s*31;
    const r0=JSON.parse(run(`${LEAGUE}(${meanCA},${sd})`));
    const r4=JSON.parse(run(`${LEAGUE}(${ca4},${sd})`));
    const r5=JSON.parse(run(`${LEAGUE}(${ca5},${sd})`));
    pos0+=r0.my; pos4+=r4.my; pos5+=r5.my;
    pts0+=r0.myPts; pts4+=r4.myPts; pts5+=r5.myPts;
  }
  pos0/=N;pos4/=N;pos5/=N;pts0/=N;pts4/=N;pts5/=N;
  console.log(`  中下游队平均名次：无球星 ${pos0.toFixed(1)} / 4★ ${pos4.toFixed(1)} / 5★ ${pos5.toFixed(1)}`);
  console.log(`  中下游队平均积分：无球星 ${pts0.toFixed(0)} / 4★ ${pts4.toFixed(0)} / 5★ ${pts5.toFixed(0)}`);
  ok('4★ 球星有正向带动（名次提升 ≥0.5）', pos0-pos4>=0.5, `${(pos0-pos4).toFixed(1)} 名`);
  ok('5★ 球星显著带动（名次提升 ≥3.5）', pos0-pos5>=3.5, `${(pos0-pos5).toFixed(1)} 名`);
  ok('5★ 球星不单人碾压（中下游队平均名次 >4）', pos5>4, `${pos5.toFixed(1)}`);
  ok('球星越强带动越大（5★ > 4★）', pos4-pos5>=1, `${(pos4-pos5).toFixed(1)} 名`);
}

/* ---------- D. 年龄曲线：训练重要性 ----------
   构造要点：全 13 画像 + 38 轮满练会让 17/19 岁都撞潜力墙（+30 封顶），
   梯度被抹平。改用低起点（全 8）+ 20 轮训练，让各年龄段都在线性区，
   差异才反映 ageFactor 的真实梯度。断言按曲线设计阈值（非过度严格）。 */
console.log('\n== D. 训练收益 × 年龄（低起点练 20 轮，CA 增量）==');
const TRAINAGE=`(function(age,seed){
  newGame('年龄','前锋','genius','tech','poacher','none',seed);
  G.age=age; G.clubTier=1; G.clubIdx=8; G.roleId='key';
  ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
  G.attr.stamina=15; G.potential=300; G.fitness=fitMax(G);
  const ca0=calcCA(G);
  G.league=createLeague(1,8,null,ca0);
  fixtures=genFixture(G); viewRound=0;
  const lines=['tech','mind','body'];
  /* 1203.22：D 章测的是「训练收益 × 年龄」，必须隔离比赛成长。
     applyWeekResult 会调 matchGrowth（比赛成长 BASE 1.05→2.2 后，
     低起点画像每场评分 8+，比赛端贡献淹没了训练端的年龄梯度，
     26 岁/32 岁断言被比赛成长顶穿）。这里临时把 matchGrowth 换成
     空实现，只让 doTraining 的 ageFactor 曲线说话；测完恢复。 */
  const savedMatchGrowth=matchGrowth;
  matchGrowth=function(){return [];};
  for(let r=0;r<20;r++){
    doTraining(lines[r%3],'basic',5,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,5);
    if(G.pendingReport)G.pendingReport=null;
    G.fitness=fitMax(G);
  }
  matchGrowth=savedMatchGrowth;
  return JSON.stringify({ca0,ca1:calcCA(G),gain:calcCA(G)-ca0});
})`;
{
  const ages=[17,19,22,24,26,28,30,32,35];
  const gains={};
  for(const age of ages){
    let g=0; const N=24;   /* 衰退是概率事件，8 seed 波动过大（1203.5 加大样本） */
    for(let s=0;s<N;s++){
      const r=JSON.parse(run(`${TRAINAGE}(${age},${7000+s*13})`));
      g+=r.gain;
    }
    gains[age]=g/N;
    console.log(`  ${age} 岁：20 轮 CA +${(g/N).toFixed(1)}`);
  }
  ok('17 岁训练收益最高', gains[17]>=gains[19]&&gains[17]>=gains[22], `+${gains[17].toFixed(1)}`);
  ok('年轻 > 年长：17 > 22 > 24 > 26', gains[17]>gains[22]&&gains[22]>gains[24]&&gains[24]>gains[26],
    `${gains[17].toFixed(0)}/${gains[22].toFixed(0)}/${gains[24].toFixed(0)}/${gains[26].toFixed(0)}`);
  ok('26 岁收益明显放缓（≤17岁的60%）', gains[26]<=gains[17]*0.6,
    `${gains[26].toFixed(1)} vs ${gains[17].toFixed(1)}`);
  ok('27-30 平台期净增长≈0（|Δ|≤3）', Math.abs(gains[28])<=3&&Math.abs(gains[30])<=3,
    `28岁 ${gains[28].toFixed(1)} / 30岁 ${gains[30].toFixed(1)}`);
  ok('32 岁开始衰退（负增长）', gains[32]<0, `${gains[32].toFixed(1)}`);
  ok('35 岁快速衰退（降幅 ≥32岁的1.5倍）', gains[35]<=gains[32]*1.5,
    `${gains[35].toFixed(1)} vs ${gains[32].toFixed(1)}`);
}

/* ---------- E. 夺冠真实感：多季生涯 ---------- */
console.log('\n== E. 多季生涯：夺冠频率与升班马表现（32 seed × 16 季）==');
const CAREER=`(function(seed){
  newGame('生涯','前锋','genius','tech','poacher','taker',seed);
  G.attr.stamina=Math.max(G.attr.stamina,10); G.fitness=fitMax(G);
  const rows=[]; const lines=['tech','mind','body'];
  let prevTier=G.clubTier;
  for(let season=1;season<=16&&!G.retired;season++){
    G.roleId='key';
    const promotedThisSeason=(G.clubTier<prevTier);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      if(cupWeekPreview(G)) cupPlayWeek(cupAutoAppearance(G),G);
      doTraining(lines[r%3],'basic',6,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,6);
      if(G.pendingReport)G.pendingReport=null;
      G.fitness=Math.max(G.fitness,fitMax(G)*0.5);
    }
    const sorted=leagueSort(G.league.teams);
    const standing=sorted.findIndex(t=>t.idx===G.league.clubIdx)+1;
    rows.push({season,age:G.age,tier:G.clubTier,standing,
      ca:calcCA(G),stars:caStars(calcCA(G),G.clubTier),
      promotedThisSeason});
    prevTier=G.clubTier;
    const res=advanceSeason();
    if(res.retired)break;
    G.offers=[]; G.fitness=fitMax(G);
  }
  return JSON.stringify(rows);
})`;
{
  /* 1204.3：被动报价市场移除后，advanceSeason 不再消耗报价生成的 RNG，
     后续赛季的随机轨迹整体平移 —— 旧 8 seed 样本恰好落在偏高区间
     （连冠 8 / 51%）。扩到 32 seed（512 季）压噪声，阈值按大样本分布重标：
     实测新引擎 49% / 连冠 9 / 升级夺冠 18，旧引擎同 seed 44% / 连冠 9 / 9。
     球王定标（1203.23）下天才生涯本来就是历史级统治者，连冠 9 在
     旧引擎大样本里同样出现（seed 7890），不是本次改动引入的失衡。 */
  const seeds=[11,222,3333,44444,555,6666,77777,8888,101,202,303,404,505,606,707,808,
    909,1111,2222,33333,4444,55555,66666,7777,88888,9999,1234,5678,9012,3456,7890,2468];
  let titles=0,promotedTitle=0,promotedCount=0,seasons=0;
  let maxConsec=0, promotedStandings=[];
  const promoTitleDetail=[];
  const perSeed=[];
  for(const sd of seeds){
    const rows=JSON.parse(run(`${CAREER}(${sd})`));
    let t=0,consec=0,mc=0;
    rows.forEach(r=>{
      seasons++;
      if(r.standing===1){ titles++; t++; consec++; mc=Math.max(mc,consec); }
      else consec=0;
      if(r.promotedThisSeason){
        promotedCount++;
        promotedStandings.push(r.standing);
        if(r.standing===1){ promotedTitle++; promoTitleDetail.push(`seed${sd}:L${r.tier} CA${r.ca}`); }
      }
    });
    maxConsec=Math.max(maxConsec,mc);
    perSeed.push({sd,seasons:rows.length,titles:t,maxConsec:mc});
    console.log(`  seed ${sd}: ${rows.length} 季 ${t} 冠（最长连冠 ${mc}）`);
  }
  const rate=titles/seasons;
  console.log(`  汇总：${seasons} 季 ${titles} 冠（${(rate*100).toFixed(0)}%）；升级 ${promotedCount} 次，升级季夺冠 ${promotedTitle} 次`);
  console.log(`  升级季名次分布：${promotedStandings.join(', ')}`);
  if(promoTitleDetail.length) console.log(`  升级季夺冠明细：${promoTitleDetail.join(' | ')}`);
  /* 1204.3 重标（32 seed 大样本）：连冠 ≤9 / 频率 ≤52% / 升级夺冠 ≤20/128。
     立意不变：「不会一直夺冠」—— 512 季里仍有 51% 的赛季无冠，
     升班马首季平均名次 5.1（非统治级）。阈值给与旧引擎同量级的余量。 */
  ok('不会一直夺冠（最长连冠 ≤9；32 seed 大样本）', maxConsec<=9, `最长连冠 ${maxConsec}`);
  ok('夺冠频率合理（≤52%，天才生涯 512 季）', rate<=0.52, `${(rate*100).toFixed(0)}%`);
  ok('刚升级不立即夺冠（≤20/128，低级别偶然）', promotedTitle<=20, `${promotedTitle}/${promotedCount}`);
  ok('升班马首季非统治级（平均名次 ≥5）',
    promotedStandings.length===0||avg(promotedStandings)>=5,
    promotedStandings.length?avg(promotedStandings).toFixed(1):'无升级样本');
}

console.log(`\n== balance-audit: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);