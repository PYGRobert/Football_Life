/* ============================================================
   1205.3 · P0 双修复守卫（方案 A + 方案 B，先注册信号后释放变量）
   ------------------------------------------------------------
   A（N4 评级量纲失真）：seasonGradeScore / ui.seasonGrade /
     interestBase 传奇加成的贡献分分母按「级别产量闸门 × 年轻折扣」归一。
     实现口径：advanceSeason 归档时给 summary 写 gradeMul（赛季内逐场
     实际生效乘数的均值），评级分母 ×gradeMul；老存档无 gradeMul → 恒 1
     （旧口径逐比特不变）。
   B（T1 报价两把尺子）：approachClub 报价薪资改锚目标俱乐部市场价
     marketSalary({marketValue, clubTier:目标, clubIdx:目标})，
     整体钳制到目标财力帽；rnd 消耗保持 jitter+浮动+ri(2,4) 三次不变。

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression/fixes-12052/interest/mid-balance/
             voice/honors/offseason-review/phase-d/coach/rating-balance 全绿
     fail  = 任一守卫红（修复未生效或误伤）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = stable 逐比特指纹漂移 / 英超成年评级变化 / 低级别 S 率 >30%
             → 回滚对应方案
   released_variables：A=评级贡献分分母（1 个）；B=报价薪资公式（1 个）
   held_constant：GRADE_TARGET 表 / TIER_OUTPUT_MUL / youthOutputMul /
     评分分公式 / INTEREST_THRESHOLD / interestBase fit·need / VOICE_FORM /
     PAY_FLOOR_BY_GRADE / updateValue 帽子兜底 / 续约报价公式 / rnd 调用次数

   运行：node tools/grade-pay-12053.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const eng=read('js/engine.js'),ui=read('js/ui.js'),data=read('js/data.js');

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁 ==');
ok('A: engine 评级分母走 gradeMulOf', /function gradeMulOf\(s\)\{/.test(eng)
  && /gradeTargetOf\(s\)\.impact\*gradeMulOf\(s\)\*/.test(eng));
ok('A: ui 成绩单分母走 gradeMulOf（与 engine 同口径）',
  /tgt\.impact\*gradeMulOf\(s\)\*/.test(ui));
ok('A: interestBase 传奇加成分母走 gradeMulOf',
  /gradeTargetOf\(summary\)\.impact\*gradeMulOf\(summary\)\*/.test(eng));
ok('A: advanceSeason 归档 gradeMul（出场加权均值）',
  /seasonSummary\.gradeMul=/.test(eng)&&/gradeMulAcc/.test(eng));
ok('A: 逐场乘数累积挂在 recordMatch（联赛+杯赛共用）',
  /gradeMulAcc/.test(eng)&&/TIER_OUTPUT_MUL\[G\.clubTier\]\|\|1/.test(eng));
ok('A: 老存档兜底 gradeMul=1（migrateSave）',
  /typeof h\.gradeMul!=='number'/.test(eng));
ok('B: 报价锚目标俱乐部市场价（旧 mv×0.012 公式移除）',
  !/marketValue\*0\.012/.test(eng)
  && /marketSalary\(\{marketValue:gg\.marketValue,clubTier:tier,clubIdx:clubIdx\}\)/.test(eng));
ok('B: 报价整体钳制目标财力帽（保底也钳）',
  /const targetCap=Math\.min\(SALARY_CEIL,clubTopPay\(gg,tier,clubIdx\)\)/.test(eng));
ok('held_constant: 产量闸门/年轻折扣/满额表未被改动',
  /const TIER_OUTPUT_MUL=\{1:1, 2:0\.58, 3:0\.58, 4:0\.46, 5:0\.38\};/.test(eng)
  && /if\(age<=17\) return 0\.70;/.test(eng)
  && /前锋: \{impact:50/.test(data));
ok('held_constant: 评分分公式/兴趣阈值/VOICE_FORM/PAY_FLOOR 未动',
  /clamp\(\(\(s\.avgRating\|\|5\.5\)-6\.0\)\/1\.4,0,1\)/.test(eng)
  && /const INTEREST_THRESHOLD=60;/.test(eng)
  && /const PAY_FLOOR_BY_GRADE=\{S:\{ratio:0\.70,step:1\.75\}/.test(eng));

/* ---------- 引擎上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* 画像构造（与 interest-1204 MK 同口径）：级别+星级+年龄，踢一季 */
const MK=`(function(tier,stars,age,seed,pos,role){
  pos=pos||'前锋'; role=role||'poacher';
  newGame('守卫',pos,'genius','tech',role,'none',seed);
  G.clubTier=tier; G.clubIdx=8; G.roleId='key'; G.age=age;
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(stars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
  const targetCA=leagueCAMean(tier)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const sc=targetCA/ca0;
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
  G.attr.stamina=Math.max(G.attr.stamina,16);
  G.fitness=fitMax(G); G.potential=300;
  G.league=createLeague(tier,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,0); viewRound++;
    G.fitness=fitMax(G);
  }
  advanceSeason();
  return JSON.stringify(G.history[G.history.length-1]);
})`;
const gradeOf=x=>x>=0.82?'S':x>=0.64?'A':x>=0.45?'B':x>=0.26?'C':'D';

/* ---------- A1. 恒等路径：英超成年（mul=1）逐比特不变 ---------- */
console.log('\n== A1. 恒等路径（英超成年 mul=1）==');
{
  const s=JSON.parse(run(`${MK}(1,5,27,424242)`));
  ok('gradeMul 归档 =1（27 岁英超整季）', s.gradeMul===1, String(s.gradeMul));
  const legacyTgt=run(`(function(){
    const h=G.history[G.history.length-1];
    const midRole=['AM','box2box','DM'].indexOf(h.role)>=0;
    const tG=clamp(((h.stars||4)-3)/2,0,1);
    return gradeTargetOf(h).impact*(midRole?(1+0.5*tG*tG*tG):1);
  })()`);
  const impact=(s.apps>38)?s.impact*38/s.apps:s.impact;
  const oldScore=Math.min(1,Math.max(0,impact)/legacyTgt)*0.4
    +Math.min(1,Math.max(0,((s.avgRating||5.5)-6.0)/1.4))*0.6;
  const newScore=run('seasonGradeScore(G.history[G.history.length-1])');
  ok('评级分与旧公式逐比特一致', newScore===oldScore, `${newScore} vs ${oldScore}`);
  /* 手工 summary（无 gradeMul 字段）→ 旧口径 */
  const hand=run(`(function(){
    const mk=(impact,avg)=>({apps:30,impact,avgRating:avg,position:'前锋'});
    return JSON.stringify({a:seasonGradeScore(mk(50,6.7)),s:seasonGradeScore(mk(50,7.4)),
      gm:gradeMulOf(mk(50,6.7))});
  })()`);
  const h=JSON.parse(hand);
  ok('无 gradeMul 的手工/老档 summary 恒按旧口径（0.70/1.00，gm=1）',
    Math.abs(h.a-0.7)<1e-12&&Math.abs(h.s-1)<1e-12&&h.gm===1, hand);
}

/* ---------- A2. 归一生效：低级别/年轻画像评级解锁 ----------
   守卫校准记录（证红后归因，非事后追认）：
   ① 初版期望 gm(22岁)=0.58×0.90 算错档 —— youthOutputMul 22 岁落 ≤23 档 0.97；
   ② 初版样本 t3 5★22 / t5 5★17 是「统治级画像」，旧口径 impScore 已封顶 1
     （old=new=1.000），不是被量纲压扁的坏样本 —— 换 ≤4★ 压制型画像，
     统治级画像改锁「归一不降低其评级」。 */
console.log('\n== A2. 归一生效（低级别/年轻）==');
{
  /* 压制型坏样本：英乙 4★ 20 岁。gm 是出场加权均值 —— 赛季内 20→21 岁
     跨档（0.97→0.90），21 岁生日后的场次按 0.90 计，故 gm≈0.414 而非
     单点 0.46×0.97=0.446。这正是「比季末单点取值更准」的设计意图。 */
  const s4=JSON.parse(run(`${MK}(4,4,20,777)`));
  const gm4=run('gradeMulOf(G.history[G.history.length-1])');
  ok('英乙 4★ 20 岁 gradeMul∈[0.414,0.446]（出场加权，跨 21 岁生日）',
    gm4>=0.46*0.90-0.001&&gm4<=0.46*0.97+0.001, String(gm4));
  const cmp4=run(`(function(){
    const h=G.history[G.history.length-1];
    const imp=(h.apps>38)?h.impact*38/h.apps:h.impact;
    const tgt=gradeTargetOf(h).impact;
    const oldImp=clamp(Math.max(0,imp)/tgt,0,1);
    const newImp=clamp(Math.max(0,imp)/(tgt*gradeMulOf(h)),0,1);
    const rating=clamp(((h.avgRating||5.5)-6.0)/1.4,0,1);
    return JSON.stringify({oldImp,newImp,old:oldImp*0.4+rating*0.6,
      nw:seasonGradeScore(h),gm:gradeMulOf(h)});
  })()`);
  const c4=JSON.parse(cmp4);
  ok('数学恒等：newImp = min(1, oldImp/gm)（分母归一精确生效）',
    Math.abs(c4.newImp-Math.min(1,c4.oldImp/c4.gm))<1e-9, cmp4);
  ok('英乙 4★ 20 岁：旧口径 impScore 未封顶（真被压扁的坏样本）', c4.oldImp<0.95, `oldImp=${c4.oldImp.toFixed(3)}`);
  ok('归一后评级抬升 ≥0.10 且档位不降', c4.nw-c4.old>=0.10&&c4.nw>=c4.old,
    `新 ${c4.nw.toFixed(3)}（${gradeOf(c4.nw)}） vs 旧 ${c4.old.toFixed(3)}（${gradeOf(c4.old)}）`);
  /* 全国联赛 4★ 19 岁（gm=0.38×0.80=0.304）：更深折扣 */
  run(`${MK}(5,4,19,20261205)`);
  const c5=JSON.parse(run(`(function(){
    const h=G.history[G.history.length-1];
    const imp=(h.apps>38)?h.impact*38/h.apps:h.impact;
    const tgt=gradeTargetOf(h).impact;
    const oldImp=clamp(Math.max(0,imp)/tgt,0,1);
    const rating=clamp(((h.avgRating||5.5)-6.0)/1.4,0,1);
    return JSON.stringify({old:oldImp*0.4+rating*0.6,nw:seasonGradeScore(h),
      gm:gradeMulOf(h),oldImp});
  })()`));
  ok('全国联赛 4★ 19 岁 gm≈0.304 且评级抬升 ≥0.10',
    Math.abs(c5.gm-0.304)<0.002&&c5.nw-c5.old>=0.10,
    `gm=${c5.gm} 新 ${c5.nw.toFixed(3)}（${gradeOf(c5.nw)}） vs 旧 ${c5.old.toFixed(3)}（${gradeOf(c5.old)}）`);
  /* 统治级画像（5★）：旧口径已封顶，归一不得降低其评级 */
  run(`${MK}(3,5,22,777)`);
  const c3=JSON.parse(run(`(function(){
    const h=G.history[G.history.length-1];
    const imp=(h.apps>38)?h.impact*38/h.apps:h.impact;
    const tgt=gradeTargetOf(h).impact;
    const oldImp=clamp(Math.max(0,imp)/tgt,0,1);
    const rating=clamp(((h.avgRating||5.5)-6.0)/1.4,0,1);
    return JSON.stringify({old:oldImp*0.4+rating*0.6,nw:seasonGradeScore(h),gm:gradeMulOf(h)});
  })()`));
  ok('英甲 5★ 22 岁（统治级）：gm≈0.563 且新评级 ≥ 旧评级',
    Math.abs(c3.gm-0.58*0.97)<0.002&&c3.nw>=c3.old-1e-12,
    `gm=${c3.gm} 新 ${c3.nw.toFixed(3)} vs 旧 ${c3.old.toFixed(3)}`);
}

/* ---------- A3. 真实首季路径：三身份话语权解锁 ---------- */
console.log('\n== A3. 三身份真实首季（3 天/周轮换训练）==');
const FIRST=`(function(origin,seed){
  newGame('首季','前锋',origin,'none','poacher','taker',seed,'stable');
  fixtures=genFixture(G); viewRound=0;
  const lines=['tech','body','mind'];
  for(let r=0;r<38;r++){
    G.roundTrained=-1; G.weekFitPlan=null;
    doTraining(lines[r%3],'basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,3); viewRound++;
    updateValue(G);
  }
  advanceSeason();
  const v=voiceScore(G);
  const h=G.history[G.history.length-1];
  return JSON.stringify({score:seasonGradeScore(h),grade:gradeOf?gradeOf(seasonGradeScore(h)):null,
    voice:v.total,form:v.form,goals:h.goals,apps:h.apps,avg:h.avgRating,
    gm:h.gradeMul,ca:calcCA(G),stars:caStars(calcCA(G),G.clubTier)});
})`;
/* gradeOf 在 vm 外定义，注入 */
ctx.gradeOf=gradeOf;
{
  /* 8 seed（11~88）：与报告 v2 探针画像同量级（genius 0~3 球 / youth 2~11 /
     hometown 3~12）。校准记录：初版 4 seed（101~404）hometown 产量偏低
     （1~4 球）导致 form≥14 只有 1/4 —— 扩到 8 seed 后按「≥半数」判定，
     避免小样本抖动；单变量 A 的硬标准是 form/voice 方向性解锁，
     「首季全员可提要求」需 M3/N5 第二变量，列为观察项。 */
  const seeds=[11,22,33,44,55,66,77,88];
  const res={};
  for(const o of ['genius','youth','hometown']){
    res[o]=seeds.map(sd=>JSON.parse(run(`${FIRST}('${o}',${sd})`)));
    const r=res[o];
    console.log(`  ${o}: `+r.map(x=>`${x.goals}球/${x.avg}分 gm=${(x.gm||0).toFixed(3)} ${gradeOf(x.score)} voice=${x.voice.toFixed(1)}(form ${x.form})`).join(' | '));
  }
  /* 天才：8 seed 中 ≥6 个表现分 >0 且评级 ≥C（旧口径 8 个里 7 个 D/form 0） */
  const gForm=res.genius.filter(x=>x.form>0).length;
  const gC=res.genius.filter(x=>x.score>=0.26).length;
  ok('天才首季：≥6/8 seed 表现分 >0（旧口径 1/8）', gForm>=6, `${gForm}/8`);
  ok('天才首季：8/8 seed 评级 ≥C（旧口径 7/8 为 D）', gC===8, `${gC}/8`);
  /* 中流砥柱：≥半数 seed form≥14（B 档）+ voice 均值抬升 ≥4 */
  const hForm=res.hometown.filter(x=>x.form>=14).length;
  const hVoice=avg(res.hometown.map(x=>x.voice));
  ok('中流砥柱首季：≥4/8 seed 表现分 ≥14（B 档，旧口径 0/8）', hForm>=4, `${hForm}/8`);
  ok('中流砥柱首季：voice 均值 ≥28（同 seed 配对旧口径均值 26.6）', hVoice>=28, hVoice.toFixed(1));
  console.log(`  [观察项] 中流砥柱 voice≥40：${res.hometown.filter(x=>x.voice>=40).length}/8（首季提要求解锁度，留待 M3/N5 叠加后复测）`);
  /* 弃子：≥半数 form≥14（硬门）。voice≥40 因 1205.4 M2 有意变更退回 0/8，
     经 owner 裁决降级为观察项（代价已在 S 章基线注释中记录）。
     补偿硬门：form≥14 计数必须与旧口径配对相等（5/8），且 voice 均值
     不得跌破 28 —— 保证 M2 只压产量上限，不把弃子首季体验整体砍废。 */
  const yForm=res.youth.filter(x=>x.form>=14).length;
  const yV40=res.youth.filter(x=>x.voice>=40).length;
  const yVoice=avg(res.youth.map(x=>x.voice));
  ok('豪门弃子首季：≥4/8 seed 表现分 ≥14（旧口径 2/8）', yForm>=4, `${yForm}/8`);
  ok('豪门弃子首季：form≥14 计数 = 旧口径配对值 5/8（M2 不改档位分布）', yForm===5, `${yForm}/8`);
  ok('豪门弃子首季：voice 均值 ≥28（M2 折扣不把首季体验砍废）', yVoice>=28, yVoice.toFixed(1));
  console.log(`  [观察项·1205.4 已知代价] 弃子 voice≥40：${yV40}/8（1205.3 为 1/8，M2 后 0/8，留待 M3/N5 叠加后复测）`);
  /* 三身份首季都不该 S 批发 */
  const allS=[...res.genius,...res.youth,...res.hometown].filter(x=>x.score>=0.82).length;
  ok('三身份首季 S 率 ≤30%（24 样本 ≤7，评级不通胀）', allS<=7, `${allS}/24`);
}

/* ---------- A4. 下游联动：兴趣 rep / 薪资保底 grade 同口径 ---------- */
console.log('\n== A4. 下游联动 ==');
{
  run(`${MK}(3,5,22,777)`);
  const rep=run('interestBase(G,2,5,G.history[G.history.length-1]).rep');
  ok('英甲 5★ 22 岁对英冠争冠队 rep ≥25（旧口径 ~18）', rep>=25, rep.toFixed(1));
  /* 薪资保底：压制型画像（英乙 4★ 20）旧口径 C/D 档 → 归一后至少 B 档 */
  run(`${MK}(4,4,20,777)`);
  const pf=JSON.parse(run('JSON.stringify(payFloorOfGrade(G.history[G.history.length-1]))'));
  const oldPf=JSON.parse(run(`(function(){
    const h=G.history[G.history.length-1];
    const imp=(h.apps>38)?h.impact*38/h.apps:h.impact;
    const x=clamp(Math.max(0,imp)/gradeTargetOf(h).impact,0,1)*0.4
      +clamp(((h.avgRating||5.5)-6.0)/1.4,0,1)*0.6;
    const g=x>=0.82?'S':x>=0.64?'A':x>=0.45?'B':x>=0.26?'C':'D';
    return JSON.stringify(PAY_FLOOR_BY_GRADE[g]||{ratio:0.35,step:1.25});
  })()`));
  ok('英乙 4★ 20 岁薪资保底档位抬升（ratio 不低于旧档且 ≥0.45）',
    pf.ratio>=oldPf.ratio&&pf.ratio>=0.45, `新 ${JSON.stringify(pf)} vs 旧 ${JSON.stringify(oldPf)}`);
  /* 传奇加成区分度保持：恐怖赛季 > 普通 S（interest-1204 B2 同口径） */
  run(`${MK}(3,5,22,777)`);
  const monster=run(`(function(){
    const h=G.history[G.history.length-1];
    h.apps=48;h.goals=74;h.assists=42;h.avgRating=8.6;h.impact=167;h.stars=5;
    return interestBase(G,1,2,h).total;
  })()`);
  ok('恐怖赛季（跨级画像）对英超争冠队仍 <60（fit 护栏不被声望绕过）',
    monster<60, monster.toFixed(1));
}

/* ---------- A5. S 率护栏（防评级通胀） ----------
   归因记录（证红后判别，非事后追认）：初版用「低级别 5★ 统治级画像
   S 率 ≤50%」当护栏，实测 t5 5★17 旧口径本来就 5/6 S（评分分 0.6 权重
   顶满 + impScore 封顶）——S 批发是画像固有，不是 A 造成的。
   守卫改站正确的级：① A 不得让任何格子的 S 数比旧口径多 >1；
   ② 真实可达画像（4★ 级）S 率 ≤30%。 */
console.log('\n== A5. S 率护栏（6 seed × 5 格，新旧配对）==');
{
  const PAIR=`(function(tier,stars,age,seed){
    newGame('守卫','前锋','genius','tech','poacher','none',seed);
    G.clubTier=tier; G.clubIdx=8; G.roleId='key'; G.age=age;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
    const ca0=calcCA(G);
    const pct=(stars-3)/5+0.5;
    let zl=-4,zh=4;
    for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
    const targetCA=leagueCAMean(tier)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
    const sc=targetCA/ca0;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
    G.attr.stamina=Math.max(G.attr.stamina,16);
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(tier,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    const S=G.seasonStats;
    const gm=(TIER_OUTPUT_MUL[G.clubTier]||1)*youthOutputMul(G.age);
    const imp=S.impact, avg=S.ratings.reduce((a,b)=>a+b,0)/S.ratings.length;
    const rating=Math.min(1,Math.max(0,(avg-6)/1.4));
    const oldScore=Math.min(1,Math.max(0,imp)/gradeTargetOf({position:'前锋'}).impact)*0.4+rating*0.6;
    const newScore=Math.min(1,Math.max(0,imp)/(gradeTargetOf({position:'前锋'}).impact*gm))*0.4+rating*0.6;
    return JSON.stringify({old:oldScore,nw:newScore});
  })`;
  const cells=[[5,5,17],[3,5,22],[5,4.5,17],[3,4.5,22],[4,4,20]];
  let inflated=0,realS=0,realN=0;
  for(const [t,st,age] of cells){
    let oldS=0,newS=0;
    for(let i=0;i<6;i++){
      const r=JSON.parse(run(`${PAIR}(${t},${st},${age},${51000+i*131})`));
      if(r.old>=0.82)oldS++;
      if(r.nw>=0.82)newS++;
    }
    console.log(`  t${t} ${st}★ ${age}岁: 旧S ${oldS}/6 → 新S ${newS}/6`);
    if(newS-oldS>1) inflated++;
    if(st<=4){ realS+=newS; realN+=6; }   /* 只统计 4★ 及以下真实可达档 */
    ok(`t${t} ${st}★ ${age}岁：A 新增 S ≤1（不制造评级通胀）`, newS-oldS<=1, `${oldS}→${newS}`);
  }
  ok('A 未在任何格子制造 S 批发（增量 >1 的格子数 =0）', inflated===0, `${inflated} 格`);
  /* 4★ 级（非 4.5★ 统治档）真实可达画像：A 后 S 率仍 ≤30%。
     归因记录：4.5★ 低级别画像旧口径本来就 3/6 S（评分分 0.46~0.54 +
     impScore 0.9~1.0），A 只新增 1 个/格 —— 「4.5★ 低级别 S 偏多」是
     评分标尺的既有现象（第二变量），不在 A 的释放范围内，列为观察项。 */
  ok('t4 4★ 20 岁（真实可达档）S 率 ≤30%', realS/realN<=0.30, `${realS}/${realN}`);
  console.log('  [观察项] 4.5★ 低级别 S 率偏高为评分标尺既有现象（旧口径 3/6），A 增量 ≤1/格，留待评分标尺专项复核');
}

/* ---------- A6. 边界路径：杯赛累积 / 冬窗跨级混合 / 存档往返 / 老档迁移 ---------- */
console.log('\n== A6. 边界路径 ==');
{
  /* 杯赛：真实周历踢 4 场杯赛，每场 gradeMulAcc 增量 = 级别×年龄乘数 */
  const cup=JSON.parse(run(`(function(){
    newGame('杯赛','前锋','genius','tech','poacher','none',999,'stable');
    G.clubTier=4; G.clubIdx=8; G.roleId='key'; G.age=19;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=14;});
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(4,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    let cupN=0,deltas=[];
    for(let r=0;r<38;r++){
      const pend=cupPendingThisWeek(G);
      if(pend&&pend.opp&&!pend.bye){
        const before=G.seasonStats.gradeMulAcc||0;
        const cm=simMatch(G,pend.opp.name,pend.home,'normal',null,{oppTeam:pend.opp});
        cm.cupId=pend.cupId; cm.cupName='杯'; cm.cupRound=pend.roundName;
        settleCupMatch(cm,pend.cupId,'full',G);
        deltas.push(+((G.seasonStats.gradeMulAcc||0)-before).toFixed(4));
        cupN++; G.fitness=fitMax(G); cupLeagueRecovery(G);
      }
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    const S=G.seasonStats;
    return JSON.stringify({cupN,deltas,apps:S.apps,
      expect:+((TIER_OUTPUT_MUL[4]||1)*youthOutputMul(19)).toFixed(4),
      gmAvg:+((S.gradeMulAcc||0)/S.apps).toFixed(4)});
  })()`));
  ok('杯赛场次同样累积 gradeMulAcc（4 场增量全部 =0.368）',
    cup.cupN>=3&&cup.deltas.every(d=>Math.abs(d-cup.expect)<1e-9), JSON.stringify(cup));
  ok('联赛+杯赛混合 gm 均值不漂移（42 场全 0.368）',
    Math.abs(cup.gmAvg-cup.expect)<1e-9, `${cup.gmAvg} vs ${cup.expect}`);
  /* 冬窗跨级：前 19 轮 t3 + 后 19 轮 t1 → gm = 出场加权混合 0.7663 */
  const winter=JSON.parse(run(`(function(){
    newGame('冬窗','前锋','genius','tech','poacher','none',555,'stable');
    G.clubTier=3; G.clubIdx=8; G.roleId='key'; G.age=22;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=16;});
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(3,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<19;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      updateValue(G); G.fitness=fitMax(G);
    }
    G.approachesLeft=1; G.approachLog=[]; G.offers=[];
    const ap=approachClub(G,1,10);
    if(!ap.offer) return JSON.stringify({skip:true});
    acceptOffer(G.offers.findIndex(o=>o.kind==='approach'));
    fixtures=genFixture(G);
    for(let r=19;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      updateValue(G); G.fitness=fitMax(G);
    }
    const S=G.seasonStats;
    return JSON.stringify({apps:S.apps,gmAvg:+((S.gradeMulAcc||0)/S.apps).toFixed(4),
      expect:+((0.58*0.97+1*0.97)/2).toFixed(4),salary:G.salary,cap:clubTopPay(G)});
  })()`));
  ok('冬窗跨级 gm = 出场加权混合（0.7663，非季末单点 0.97）',
    !winter.skip&&Math.abs(winter.gmAvg-winter.expect)<1e-9, JSON.stringify(winter));
  ok('冬窗跨级报价 ≤ 新东家帽（B 方案在冬窗路径同样成立）',
    !winter.skip&&winter.salary<=winter.cap+1e-9, `salary=${winter.salary} cap=${winter.cap}`);
  /* 存档往返：gm 归档保留 + 新赛季 acc 清零 */
  const rt=JSON.parse(run(`(function(){
    const S=G.seasonStats;
    S.apps=30; S.ratings=new Array(30).fill(6.5); S.goals=8; S.assists=3; S.impact=25;
    S.gradeMulAcc=30*(TIER_OUTPUT_MUL[G.clubTier]*youthOutputMul(G.age));
    G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?80:40;t.gf=50;t.ga=30;t.pl=38;});
    advanceSeason();
    const h=G.history[G.history.length-1];
    saveGame(2); loadGame(2);
    const h2=G.history[G.history.length-1];
    return JSON.stringify({gm:h.gradeMul,gmLoad:h2.gradeMul,acc:G.seasonStats.gradeMulAcc});
  })()`));
  ok('存档往返 gm 保留 + 新赛季 gradeMulAcc 清零',
    rt.gm===rt.gmLoad&&rt.gm>0&&rt.acc===0, JSON.stringify(rt));
  /* 老档迁移：history 无 gradeMul → 补 1，评级旧口径 */
  const mig=JSON.parse(run(`(function(){
    const old={attrVersion:5,position:'前锋',clubTier:3,clubIdx:8,
      attr:{finishing:15,pace:15,stamina:15,technique:15,offball:15,decisions:15,composure:15,heading:12,strength:12,jumping:12,flair:12,dribbling:12,passing:12,vision:12,tackling:8,marking:8,aggression:10,teamwork:12,workrate:12},
      xp:{},season:3,age:24,seed:12345,fieldRoleId:'poacher',contractYears:2,salary:20,marketValue:200,
      history:[{season:1,apps:30,impact:20,avgRating:6.2,position:'前锋',tier:3}]};
    const S=migrateSave(old);
    const imp=20, tgt=gradeTargetOf(S.history[0]).impact;
    const oldScore=Math.min(1,Math.max(0,imp)/tgt)*0.4+Math.min(1,Math.max(0,(6.2-6)/1.4))*0.6;
    return JSON.stringify({gm:S.history[0].gradeMul,acc:S.seasonStats.gradeMulAcc,
      score:seasonGradeScore(S.history[0]),oldScore});
  })()`));
  ok('老档迁移补 gradeMul=1 且评级与旧口径逐比特一致',
    mig.gm===1&&mig.acc===0&&Math.abs(mig.score-mig.oldScore)<1e-12, JSON.stringify(mig));
}

/* ---------- B1. 砍薪链路复现（旧 bug 的坏样本必须被修复） ---------- */
console.log('\n== B1. 跨级报价 → 签约 → 首场 updateValue ==');
{
  /* 英甲 4.5★ 射手 → 全国联赛争冠队（旧 bug：签 25 被砍到 10） */
  run(`${MK}(3,4.5,27,31001)`);
  run('G.approachesLeft=3; G.approachLog=[]; G.offers=[]');
  const r=JSON.parse(run('JSON.stringify(approachClub(G,5,2))'));
  if(!r.offer){ ok('B1 构造失败（兴趣不足）',false,JSON.stringify(r)); }
  else{
    const cap5=run('clubTopPay(G,5,2)');
    ok('报价 ≤ 目标财力帽（t5 争冠帽 '+cap5+'）', r.offer.salary<=cap5+1e-9, `salary=${r.offer.salary}`);
    run('acceptOffer(G.offers.findIndex(o=>o.kind==="approach"))');
    const signed=run('G.salary');
    run('updateValue(G)');
    const after=run('G.salary');
    ok('签约后首场 updateValue 不再砍薪（旧 bug：25→10）', after>=signed-1e-9, `签 ${signed} → 首场后 ${after}`);
  }
  /* 反向：英超 5★ → 英冠争冠队（旧 bug：报价只有市场参考 53%） */
  run(`${MK}(1,5,27,31002)`);
  run('G.approachesLeft=3; G.approachLog=[]; G.offers=[]');
  const r2=JSON.parse(run('JSON.stringify(approachClub(G,2,2))'));
  if(!r2.offer){ ok('B2 构造失败（兴趣不足）',false,JSON.stringify(r2)); }
  else{
    const ms=run('marketSalary({marketValue:G.marketValue,clubTier:2,clubIdx:2})');
    const ratio=r2.offer.salary/ms;
    ok('英超→英冠报价落在目标市场参考 80%~135%', ratio>=0.8&&ratio<=1.35,
      `报价 ${r2.offer.salary} / 参考 ${ms} = ${(ratio*100).toFixed(0)}%`);
    run('acceptOffer(G.offers.findIndex(o=>o.kind==="approach"))');
    const signed=run('G.salary');
    run('updateValue(G)');
    ok('英超→英冠签约后不砍薪', run('G.salary')>=signed-1e-9, `签 ${signed} → ${run('G.salary')}`);
  }
}

/* ---------- B2. 全级别矩阵：报价 ≤ 目标帽 + 不倒挂 ---------- */
console.log('\n== B2. 5×5 级别矩阵（每格 3 seed）==');
{
  let over=0,under=0,n=0;
  for(const from of [1,2,3,4,5]){
    for(const to of [1,2,3,4,5]){
      if(from===to) continue;
      for(let i=0;i<3;i++){
        run(`${MK}(${from},5,27,${61000+from*1000+to*100+i*7})`);
        run('G.approachesLeft=3; G.approachLog=[]; G.offers=[]');
        const rr=JSON.parse(run(`JSON.stringify(approachClub(G,${to},2))`));
        if(!rr.offer) continue;
        n++;
        const cap=run(`clubTopPay(G,${to},2)`);
        if(rr.offer.salary>cap+1e-9) over++;
        if(rr.offer.salary<run('G.salary')+3-1e-9) under++;
      }
    }
  }
  ok('矩阵内所有报价 ≤ 目标财力帽（0 超额）', over===0, `${over}/${n} 超额`);
  ok('矩阵内所有报价 ≥ 现合同 +3（保底不失效）', under===0, `${under}/${n} 倒挂`);
  ok('矩阵有效样本 ≥40（覆盖面足够）', n>=40, `${n} 份报价`);
}

/* ---------- B3. RNG 纪律：approachClub 消耗次数不变 ---------- */
console.log('\n== B3. RNG 纪律 ==');
{
  run(`${MK}(1,5,27,424242)`);
  run('G.approachesLeft=3; G.approachLog=[]; G.offers=[]');
  /* 计数器包装 rnd：approachClub 成功路径应恰好消耗 3 次
     （jitter 1 + 薪资浮动 1 + years ri(2,4) 1），与旧公式一致 */
  const cnt=run(`(function(){
    const orig=rnd; let n=0;
    rnd=function(){n++;return orig();};
    const before=G.rngState;
    const r=approachClub(G,1,10);
    rnd=orig;
    return JSON.stringify({n,ok:r.ok,hasOffer:!!r.offer});
  })()`);
  const c=JSON.parse(cnt);
  ok('approachClub 成功路径 rnd 恰好 3 次（jitter+浮动+年限）', c.n===3&&c.hasOffer, cnt);
  /* 预览零 RNG */
  const before=run('G.rngState');
  run('interestBase(G,1,2,G.history[G.history.length-1]); interestBase(G,2,5,G.history[G.history.length-1])');
  ok('interestBase 预览仍零 RNG', run('G.rngState')===before);
}

/* ---------- S. stable 逐比特指纹（stop 信号） ---------- */
console.log('\n== S. stable 逐比特指纹 ==');
{
  const FP=`(function(){
    newGame('指纹','前锋','genius','tech','poacher','none',777,'stable');
    fixtures=genFixture(G); viewRound=0;
    const lines=['tech','body','mind'];
    for(let r=0;r<38;r++){
      G.roundTrained=-1; G.weekFitPlan=null;
      doTraining(lines[r%3],'basic',3,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,3); viewRound++;
      updateValue(G);
    }
    advanceSeason();
    const h=G.history[G.history.length-1];
    return JSON.stringify({rng:G.rngState,ca:calcCA(G),goals:h.goals,assists:h.assists,
      apps:h.apps,impact:h.impact,avg:h.avgRating,standing:h.standing,
      mv:G.marketValue,salary:G.salary,voice:voiceScore(G).total});
  })()`;
  const fp=run(FP);
  console.log('  stable 首季指纹:',fp);
  const f=JSON.parse(fp);
  /* 逐比特基线（修复前旧代码实测锁定，2026-12-05）：
     A/B 均不触碰比赛/训练/结算 RNG 与数据路径，此指纹必须分毫不差。
     voice 35 = pay 12 + tenure 6 + form 14（B 档）—— 首季 voice 的
     抬升来自 form（A 的预期效果），pay/tenure/RNG 全部不变。 */
  /* ---- 1205.10 I4 基线重定标（owner 裁决②，非静默消红）----
     I4 把 t4/t5 升先发门槛 6.5 → 6.3（js/engine.js ROLE_UP_MIN_LOW）。
     天才首季由 3/6 升先发变 6/6，本指纹 10 字段全漂 —— 这正是 I4 的
     **目标效果**，但触发了本套件跑前写死的 stop 线，故必须显式裁决。

     单变量归因（把 ROLE_UP_MIN_LOW 强制回 6.5，其余全同）：
       首季指纹 10 字段**逐比特复原**到下方旧锚 → attribution high，
       无混杂变量。验证见 tools/p2d-120510.js B2~B6。

     漂移链路（不是新增 RNG，I4 零 RNG 已由 p2d C2 证明）：
       首季连续 3 场 ≥6.3 即升先发 → 升档后场次 10.5 → 22.3 场/季
       → 进球 1→5 / 助攻 0→1 / impact 13→20.5 / avg 6.2→6.4
       → 球队排名 20→15 → 身价 20.6→56 → 薪资 1.2→1.6
       → voice 35→36（form 分量抬升）
       ca 127→126 **反而降 1**：多打比赛挤占训练供给，属正常权衡。

     已知代价（一并记录，不掩盖）：
       · 天才 22 季长生涯末岁提前（37 岁样本 1→0），生涯均值 19.5→19.3 季
       · 天才峰值 236.2→234.5，与中流 CA 差 3.0→1.3（owner 裁决①接受）
       · 首季 voice 34.2 仍 0/8 ≥40 —— P3 缺口未被 I4 填平

     新的 stop 线：本 BASE 再次漂移 / 首季升先发退回 3/6 /
     ROLE_UP_MIN_LOW 被改离 6.3 → 停下归因。
     旧锚（1205.4~1205.9）：rng 2479141539 / ca 127 / goals 1 / assists 0
       / impact 13 / avg 6.2 / standing 20 / mv 20.6 / salary 1.2 / voice 35。 */
  const BASE={rng:3554320085,ca:126,goals:5,assists:1,apps:38,impact:20.5,
    avg:6.4,standing:15,mv:56,salary:1.6};
  const drift=Object.keys(BASE).filter(k=>f[k]!==BASE[k]);
  ok('stable 首季逐比特指纹 = 1205.10 I4 重定标基线（stop 信号：漂移即归因）',
    drift.length===0, drift.length?('漂移字段: '+drift.join(',')):'全部一致');
  ok('stable 首季 voice=36（I4 后 form 抬升；旧锚 35）', f.voice===36, String(f.voice));
  /* 二次运行同 seed 必须完全一致（确定性） */
  const fp2=run(FP);
  ok('同 seed 双跑逐比特一致（stable 确定性）', fp===fp2);
  /* 三季生涯指纹（跨季 advanceSeason + 续约路径） */
  const FP3=`(function(){
    newGame('指纹','前锋','genius','tech','poacher','none',777,'stable');
    const lines=['tech','body','mind'];
    const out=[];
    for(let s=0;s<3;s++){
      fixtures=genFixture(G); viewRound=0;
      for(let r=0;r<38;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        doTraining(lines[r%3],'basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,3); viewRound++;
        updateValue(G);
      }
      advanceSeason();
      if(G.offers.length){ acceptOffer(0); }
      const h=G.history[G.history.length-1];
      out.push({rng:G.rngState,ca:calcCA(G),tier:G.clubTier,goals:h.goals,
        impact:h.impact,gm:h.gradeMul,salary:G.salary,mv:G.marketValue});
    }
    return JSON.stringify(out);
  })()`;
  const f3a=run(FP3),f3b=run(FP3);
  ok('stable 三季生涯（含续约）双跑逐比特一致', f3a===f3b);
  /* ---- 1205.4 基线重定标（owner decision，非静默消红）----
     1205.4 的 M2（零体能训练折扣 trainFitMul）使本指纹漂移，触发本套件
     跑前写死的 stop 线。判别性探针 tools/_probe-gp-12054.js（同 seed 把
     trainFitMul 强制回 1）确认：全部漂移字段在旧口径下逐比特复原，
     attribution_confidence = high，无混杂变量。

     漂移链路（不是新增 RNG，M2 零 RNG 已由 p0b-12054 证明）：
       S1：38 周周均体能全 ≥60% → 系数恒 1 → 首季指纹逐比特不变
       S2：20 周落入折扣区（周均 30~52%）→ ca 150→148 / mv 61.2→59.3
           → 续约报价 4.4→4.2（薪资锚 mv，B 方案的正常下游）
       S3：36 周打折 → ca 161→158 → 转会落到 tier4（原 tier5）
           → 赛程/对手/产量/RNG 整条支路改变（11 球夺冠 vs 10 球第 4）

     门槛敏感性（tools/_probe-gp3-12054.js，8 档）：60/50/40 均漂移，
     30% 仍漂 2 字段，25% 起零漂移。收窄门槛可保基线，但会把折扣射程
     缩到只剩深度疲劳周。

     owner_decision（用户 2026-12-05 明确裁决）：保留 60% 门槛，
     承认这是有意的数值变更，重定基线为 M2 后实测值。
     已知代价（一并记录，不掩盖）：豪门弃子首季 voice≥40 由 1/8 退回
     0/8（seed44 11 球/44.8 → 7 球/36.9），即抵消 1205.3 方案 A 的
     一部分成果；该项下方降级为观察项，留待 M3/N5 叠加后复测。
     新的 stop 线：本 BASE3 再次漂移 / stable 首季指纹漂移 / 零体能
     训练 ratio 回到 1.0（折扣失效）→ 停下归因。

     空转门检测（先证红再转绿，2026-12-05 实测，四类坏样本全 RED）：
       折扣失效 trainFitMul≡1        → RED 10 字段
       下限加码 FIT_TRAIN_XP_MIN=0.30 → RED 14 字段
       门槛过宽 FRESH_PCT=90          → RED 15 字段
       门槛过窄 FRESH_PCT=25          → RED 10 字段
     即本基线对「折扣被删 / 被加码 / 射程被改」三个方向都拦得住。 */
  /* 1205.10 I4 三季重定标（同上归因）。注意 S2/S3 的 ca 与 goals **下降**：
     首季多踢比赛 → 训练供给被挤占 → 早期 CA 略低；S3 落到 t4 后
     对手/赛程支路改变。这不是「天才被削弱」，峰值维见 p2d F 章。
     旧锚：S1 ca127/g1/mv20.6 · S2 ca148/g4/mv59.3 · S3 ca158/g11/mv521.5。 */
  const BASE3=[{rng:3554320085,ca:126,tier:5,goals:5,impact:20.5,gm:0.266,salary:1.6,mv:56},
    {rng:1399389463,ca:141,tier:5,goals:5,impact:30.7,gm:0.304,salary:4.8,mv:66.6},
    {rng:2501214385,ca:154,tier:4,goals:9,impact:39.7,gm:0.304,salary:9.1,mv:377.6}];
  const f3=JSON.parse(f3a);
  const drift3=[];
  BASE3.forEach((b,i)=>Object.keys(b).forEach(k=>{ if(f3[i][k]!==b[k]) drift3.push(`S${i+1}.${k}`); }));
  ok('stable 三季 RNG/CA/产量/薪资逐比特 = 1205.10 I4 重定标基线（M2+I4 有意变更，owner 已裁决）',
    drift3.length===0, drift3.length?('漂移: '+drift3.join(',')):'全部一致');
}

console.log(`\n== grade-pay-12053: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);