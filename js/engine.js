/* ============================================================
   足球人生 · 核心仿真引擎
   ------------------------------------------------------------
   负责：游戏状态、属性成长、天数制训练、状态(form)、比赛关键点、
   体能、联赛评级(星级)、赛季推进、身价、转会、成就、存档槽。
   本文件不直接操作 DOM。
   ============================================================ */
'use strict';

/* ---------- 随机工具 ---------- */
function rnd(){ return Math.random(); }
function ri(a,b){ return Math.floor(rnd()*(b-a+1))+a; }
function pick(arr){ return arr[ri(0,arr.length-1)]; }
function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }
function poisson(lambda){
  const L=Math.exp(-lambda); let k=0,p=1;
  do{ k++; p*=rnd(); }while(p>L);
  return k-1;
}
function fmt1(v){ return (Math.round(v*10)/10).toFixed(1); }

/* ---------- 全局游戏状态 ---------- */
let G=null;
let viewRound=0;   // 当前赛季轮次（0-based，UI 与引擎共享）
let fixtures=[];   // 当前赛季赛程

/* 不同属性升级经验不同（界面不显示） */
function xpNeed(k,level){
  const base=ATTR_XP_BASE[k]||18;
  const scale=(typeof XP_SCALE==='number')?XP_SCALE:0.2;
  return Math.max(1,Math.round(base*Math.pow(XP_GROWTH,Math.max(0,level-1))*scale));
}

/* ---------- 体能（总量制） ----------
   体能不再影响发挥，只决定「还能踢多久」：
   容量点数由耐力决定，满场消耗由联赛级别决定，恢复按容量百分比。 */
function fitCap(stamina){
  const s=(typeof stamina==='number')?stamina:(G?G.attr.stamina:10);
  return Math.max(20,Math.round(FIT_CAP_PER_STAMINA*s));
}
function fitMax(G_){ return fitCap((G_||G).attr.stamina); }
function fitPctOf(G_, v){
  const g=G_||G, max=fitMax(g);
  return clamp(Math.round((typeof v==='number'?v:g.fitness)/max*100),0,100);
}
/* 满场 90 分钟的消耗点数（与耐力无关，只与联赛级别有关） */
function matchCostPct(tier){
  const t=tier||(G?G.clubTier:3);
  const cap=G?fitMax(G):100;
  return (FIT_MATCH_COST_PT[t]||FIT_MATCH_COST_PT[3])/cap*100;
}
function matchCostPt(tier){
  const t=tier||(G?G.clubTier:3);
  return FIT_MATCH_COST_PT[t]||FIT_MATCH_COST_PT[3];
}

/* 年龄系数：18~23 快速成长，24~28 趋缓（重分配期），29 起下滑 */
/* 年龄系数：16 岁起步、24 岁成熟、23 岁后窗口迅速收窄。
   这样「家乡球员（20 岁开局）」天然只有 3 个赛季的成长窗口，
   而「天才（16 岁）」有 8 个赛季——不靠压低 PA，靠时间。 */
function ageFactor(age){
  if(age<=18) return 1.35;
  if(age<=21) return 1.10;
  if(age<=23) return 0.75;
  if(age<=25) return 0.35;
  if(age<=27) return 0.15;
  if(age<=30) return -0.15;   // 负值 = 退化
  return -0.35;
}
/* 是否处于「重分配期」：练到头了只能转移点数 */
function isRespecAge(age){ return age>=24; }

/* 学习倍率：随「所在联赛水平 vs 自身能力」的差距缩放（FM 式可提升空间）。
   3★（联赛平均）= 1.0 基准；能力越低学得越多（能学的多），能力越高学得越少。 */
function learnMul(G_){
  const st=caStars(calcCA(G_),G_.clubTier);
  return clamp(1+(3-st)*0.18,0.4,1.8);
}

/* ============================================================
   联赛评级（CA 虚量 300 体系）
   · CA = Σ(attr/20 × 位置权重) × 300，全 20 属性才 300（永远到不了）
   · 联赛 CA 中位：中乙 130 / 中甲 165 / 中超 200，sd=25
   · 星级 = CA 在本联赛的百分位：50% = 3★，每 10% 分位 = 半星
   ============================================================ */
function normCdf(z){
  const t=1/(1+0.2316419*Math.abs(z));
  const d=0.3989422804014327*Math.exp(-z*z/2);
  const p=d*t*(0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  return z>0?1-p:p;
}
function seasonMeanMul(){
  return (G&&typeof G.seasonMeanMul==='number')?G.seasonMeanMul:1;
}
function leagueQuality(tier){
  const t=tier||(G?G.clubTier:3);
  return LEAGUE_QUALITY[t]||LEAGUE_QUALITY[3];
}
/* 某属性在当前联赛的平均水平（1~20 制）：CA 中位 / 15 = 属性中位 */
function leagueMean(k,tier){
  return leagueQuality(tier).mean/15*seasonMeanMul()*(ATTR_NORM[k]||1);
}
function leagueSD(tier){ return leagueQuality(tier).sd/15; }
function leagueCAMean(tier){ return leagueQuality(tier).mean*seasonMeanMul(); }

function attrPercentile(k,value,tier){
  return normCdf((value-leagueMean(k,tier))/leagueSD(tier));
}
/* 星级用的「球员能力离散度」与「球队强度离散度」是两回事。
   球队 CA 的 sd 只有 8~16（20 支队的实力差距就这么大），
   但一支队里球员之间的差距要大得多——用 8 去算，
   5★ 只比联赛平均高 0.7 个属性点，等于「全队最好的球员和替补差不多」。
   这里固定按 2.8 个属性点（≈42 CA）算：5★ = 联赛前 10%，
   对应属性比平均高 3.5~4 点，这才是「联赛顶级球员」该有的样子。 */
const PLAYER_SPREAD_CA=42;

function caPercentile(ca,tier){
  /* 基准不超过 185：顶级联赛平均 CA 205，若直接用 205 当基准，
     5★ 需要 259 —— 已超过属性天花板（CA 240），顶级联赛里永远出不了 5★。
     把基准压到 185，240 的球员刚刚够到 5★。 */
  const base=Math.min(leagueCAMean(tier),185);
  return normCdf((ca-base)/PLAYER_SPREAD_CA);
}
function starsFromPct(p){
  return clamp(Math.round((3+(p-0.5)*5)*2)/2,0.5,5);
}
function attrStars(k,value,tier){ return starsFromPct(attrPercentile(k,value,tier)); }
function caStars(v,tier){ return starsFromPct(caPercentile(v,tier)); }
function starsText(v){
  const n=Math.round(v*2)/2;
  return (Math.round(n*10)/10)+'★';
}
/* 联赛内百分位文案（代替直接报 CA） */
function pctText(ca,tier){
  const p=caPercentile(ca,tier)*100;
  const top=100-p;
  if(top<1) return '联赛前 1%';
  if(top<5) return '联赛前 '+Math.round(top)+'%';
  if(top<10) return '联赛前 10%';
  if(top<25) return '联赛前 '+Math.round(top/5)*5+'%';
  if(p<50) return '联赛中游偏下';
  if(p<70) return '联赛中游';
  return '联赛后段';
}
/* 声望文案的分层配色（与属性等级色阶同一套逻辑） */
function repClass(rep){
  return rep>=75?'lv-elite':rep>=55?'lv-good':rep>=35?'lv-normal':'lv-poor';
}

/* perfAvg=0 表示尚无出场记录（首秀前显示 —），未首秀时回退 6.3 中性基准 */
function perfAvgOf(G_){ return (typeof G_.perfAvg==='number'&&G_.perfAvg>0)?G_.perfAvg:6.3; }
function perfBoost(G_){ return clamp((perfAvgOf(G_)-6.3)*0.22,-0.12,0.25); }

/* 当前预估排名（赛季进行中按档位基准显示；赛季结算后取实际排名） */
/* 当前排名：直接读实时积分榜 */
function currentStanding(G_){
  if(G_.league) return leaguePos(G_.league, G_.clubIdx);
  const h=G_.history;
  if(h&&h.length) return h[h.length-1].standing;
  return 10;
}
/* 球队档位名 */
function teamBandName(G_){
  const band=TIER_BAND_MAP[G_.clubTier][G_.clubIdx];
  return TEAM_BANDS.find(b=>b.id===band).name;
}

/* ============================================================
   球队档位与角色体系
   每级别 8 队分 4 档：争冠集团(1队) / 中上游(2队) / 保级无忧(3队) / 力争保级(2队)
   每队有预计排名（expectPos），你的发挥使其上下浮动 ±3。
   角色四档（合同约定）→ 决定出场计划：
   · 关键球员：队内核心，几乎每场首发
   · 首发球员：稳定 11 人之一
   · 稳定轮换：部分首发 + 部分替补登场
   · 有用一员：替补深度，偶有登场
   ============================================================ */
/* 档位定义：name = 档位名；basePos = 该档基准排名；spread = 排名浮动 */
const TEAM_BANDS=[
  {id:'title',   name:'争冠集团', basePos:2.5, spread:1.5},
  {id:'upper',   name:'中上游',   basePos:6,   spread:2},
  {id:'safe',    name:'保级无忧', basePos:10,  spread:2},
  {id:'releg',   name:'力争保级', basePos:14,  spread:2.5}
];
/* 8 支球队在每个级别的固定档位分布：争冠1 / 中上游2 / 保级无忧3 / 力争保级2 */
/* 档位不再写死：按该队 CA 在本联赛的排名分四档（20 队版） */
function bandOf(tier, idx){ return leagueBandOf(tier, idx); }
/* 兼容旧代码的取值方式：TIER_BAND_MAP[tier][idx] → bandOf(tier, idx) */
const TIER_BAND_MAP=new Proxy({}, {
  get(_, tier){ return new Proxy({}, { get(__, idx){ return bandOf(+tier, +idx); } }); }
});
/* ============================================================
   教练沟通与定位（四档，确定性出场）
   ------------------------------------------------------------
   赛季分三个周期（8 + 10 + 16 轮）。每个周期开始前触发一次「教练沟通」：
   · 教练按你的 CA（相对本联赛与本队档位）给出推荐定位
   · 你可以申请上调或下调一档；上调需要精神线支撑（教练才敢让你扛）
   · 定位决定首发/替补/换下规则，全部确定性执行，不再掷骰
   ============================================================ */
function currentCycleIndex(round){
  const r=(typeof round==='number')?round:viewRound;
  let acc=0;
  for(let i=0;i<SEASON_CYCLES.length;i++){
    acc+=SEASON_CYCLES[i];
    if(r<acc) return i;
  }
  return SEASON_CYCLES.length-1;
}
function cycleStartRound(i){
  let acc=0;
  for(let k=0;k<i;k++) acc+=SEASON_CYCLES[k];
  return acc;
}
function cycleName(i){ return ['赛季初期','赛季中期','赛季末期'][i]||'赛季末期'; }

/* 教练的推荐定位：以「本联赛星级」为口径，再按球队强弱抬降半档
   3★ = 联赛中位。一支中游球队里：
   ≥3.6★ 关键球员 / ≥3.0★ 常规先发 / ≥2.0★ 有用一员 / 否则边缘球员 */
/* 假设球员在某支球队时的定位（用于「归队/转会」的承诺文案） */
function roleAtClub(g, tier, idx){
  const saveT=g.clubTier, saveI=g.clubIdx;
  g.clubTier=tier; g.clubIdx=idx;
  const r=coachRecommend(g);
  g.clubTier=saveT; g.clubIdx=saveI;
  return r;
}

function coachRecommend(G_){
  const g=G_||G;
  const st=caStars(calcCA(g),g.clubTier);
  const band=TIER_BAND_MAP[g.clubTier][g.clubIdx];
  const bandReq={title:0.5, upper:0.25, safe:0, releg:-0.25}[band]||0;
  const s=st-bandReq;
  let roleId;
  if(s>=3.6) roleId='key';
  else if(s>=3.0) roleId='starter';
  else if(s>=2.0) roleId='squad';
  else roleId='fringe';
  /* 首季承诺：出身的设定就是开档定位，不被能力算法覆盖
     · 家乡 / 青训：常规先发（能力刚好够用，所以是「即战力」）
     · 天才：关键球员（低级别联赛里的核心，用来兑现潜力） */
  if(g.season<=1){
    if(g.origin==='genius') return 'key';
    if(g.origin==='hometown'||g.origin==='youth') return 'starter';
    if(roleId==='key') roleId='starter';
    if(roleId==='fringe') roleId='squad';
  }
  return roleId;
}
/* 玩家可争取的上限：精神线越强，越能要到更高定位（最多比推荐高两档） */
function coachPatience(G_){
  const g=G_||G;
  const mindKeys=Object.keys(ATTR_DOMAIN).filter(k=>ATTR_DOMAIN[k]==='mind')
    .filter(k=>(ATTRS_BY_POS[g.position]||[]).indexOf(k)>=0);
  let m=0; mindKeys.forEach(k=>{ m+=(g.attr[k]||0); });
  const mind=mindKeys.length?m/mindKeys.length:10;
  const lm=leagueMean('decisions',g.clubTier);
  const diff=mind-lm;
  let up=0;
  if(diff>=3) up=2; else if(diff>=0.8) up=1;
  /* 表现好也会被多容忍一档 */
  if(perfAvgOf(g)>=6.9) up+=1;
  return clamp(up,0,2);
}
/* 可选定位列表：推荐档位 ± 1，以及精神线允许的上调空间 */
function coachOptions(G_){
  const g=G_||G;
  const rec=coachRecommend(g);
  const ri=ROLE_ORDER.indexOf(rec);
  /* 保底一档：任何情况下都能主动请缨上调一档（教练会给你机会，但要自己承担表现压力），
     再往上才需要精神线 / 近期表现去说服。这样「边缘球员」不会变成死局。 */
  const up=1+coachPatience(g);
  const out=[];
  for(let i=0;i<ROLE_ORDER.length;i++){
    const id=ROLE_ORDER[i];
    const locked=i>ri+up;
    out.push({id, name:ROLE_PLAN[id].name, brief:ROLE_PLAN[id].brief,
      recommended:id===rec, locked,
      tag:locked?'需说服':(i===ri?'教练建议':(i>ri?'可争取':'可下调'))});
  }
  return out;
}
/* 定位重算（赛季初 / 转会 / 周期开始）：默认回到教练推荐 */
function refreshRole(G_){
  const g=G_||G;
  g.roleId=coachRecommend(g);
  return g.roleId;
}
/* 出场计划：只由定位决定，确定性执行 */
function appearancePlan(G_){
  const g=G_||G;
  const roleId=g.roleId||coachRecommend(g);
  const plan=ROLE_PLAN[roleId]||ROLE_PLAN.squad;
  return {
    role:plan.name, roleId,
    st:caStars(calcCA(g),g.clubTier),
    start:plan.start,
    from:plan.from,                       // 替补登场分钟（首发为 0）
    subAt:plan.subAt||0,                  // 计划下场分钟（0=打满）
    subByFit:plan.subByFit,               // 体能跌破（%）换下，0=不因体能换
    subByRating:plan.subByRating,         // 连续 N 个关键点评分<6 换下，0=不因评分换
    expectMinutes: plan.subAt?plan.subAt : (plan.start?90:(plan.from?90-plan.from:0))
  };
}

/* ---------- 新游戏（FM 式 0~200 CA 体系） ----------
   CA = Σ(attr/20 × 位置权重) × 200（全 20 属性 → 200）
   · 联赛均值：中乙 100 / 中甲 130 / 中超 150（sd 25）
   · 出身初始 CA 区随机（按 FM 星级分位）：
     家乡 中乙 2.5★(40%分位) → 88~100
     青训 中甲 1.5★(20%分位) → 104~116
     天才 中甲 1.0★(10%分位) → 96~108（偏科分布）
   · 属性 = CA 预算按权重分配：attr[k] = 20×CA份额/权重，允许短板 2~9
   · 特点领域属性保底 10~13（特点可辨，身份描述的一部分） */
/* 出身 → 初始 CA 区间（CA 虚量 300 标尺，按联赛分位换算）
   青训：中甲 2★（25% 分位）≈ 165 − 0.67×25 ≈ 148
   天才：中甲 1.5★（16% 分位）≈ 165 − 1.0×25 ≈ 140（偏科，长板更高）
   家乡：中乙 3★（50% 分位）≈ 130 */
/* 起始 CA = 联赛均值 + z × 标准差（z 由目标星级换算：2.5★ → −0.25，4★ → +0.52） */
const ORIGIN_CA={
  hometown:{ca:[149,154], tier:3},   /* League One 2.5★（均值 155） */
  youth:   {ca:[126,132], tier:4},   /* League Two 2.5★（均值 132，母队在第 2 级） */
  genius:  {ca:[114,118], tier:5}    /* National League 4★（均值 112） */
};
/* 三条线的 CA 份额（合计 10）：决定「均衡」还是「有特点」 */
const ORIGIN_RATIO={
  youth:   {special:3.6, others:[3.2,3.2]},              /* 青训：三线接近均衡 */
  genius:  {special:4.5, othersRandom:5.5},              /* 天才：长板突出，但不至于短板崩掉 */
  hometown:{special:[3.0,4.0], othersRandom:[6.0,7.0]}   /* 家乡：随机性大 */
};
/* 出身 → 单属性上限（防止低级别出身出现离谱高值） */
/* 单属性初始范围：三个出身一致，差异只由 CA 与年龄决定 */
function originAttrRange(origin){
  return {min:3,max:15};
}

/* ============================================================
   按「目标 CA + 出身 + 特点」生成初始属性
   ------------------------------------------------------------
   规则（这是玩家第一眼看到的东西，必须和选择一致）：
   1. 先由 CA 换算出平均属性值：CA ≈ 15 × 平均属性值
   2. 三条线各给一个倍率：玩家选的那条线（special）一定最高
      · 青训：special ×1.22，其余 1.00（均衡）
      · 天才：special ×1.45，其余一条 ×1.05、一条 ×0.88（长板突出）
      · 家乡：special ×1.32，其余 0.95~1.08（随机，但一定低于 special）
   3. 线内按权重做小幅差异化（高权重略高），再加 ±1 随机
   4. 最后整体缩放，让 CA 精确落在目标值上
   ============================================================ */
function genAttrByCA(skel){
  const position=skel.position;
  const keys=ATTRS_BY_POS[position];
  const w=ATTR_WEIGHTS[position];
  const origin=skel.origin;
  const trait=TRAIT_OPTIONS.find(t=>t.id===skel.trait)||null;
  const cfg=ORIGIN_CA[origin]||ORIGIN_CA.youth;
  const targetCA=ri(cfg.ca[0],cfg.ca[1]);
  const rng=originAttrRange(origin);
  const VMIN=rng.min, VMAX=rng.max;

  /* 特点所在线；没选特点就按权重最高的属性所在线 */
  const special=trait?trait.line
    :(ATTR_DOMAIN[keys.slice().sort((a,b)=>(w[b]||0)-(w[a]||0))[0]]||'tech');

  /* 三条线的倍率：spread 决定「特点有多突出」
     · 家乡：spread 大 —— 即战力，长板已经成型（14 级左右）
     · 青训：spread 小 —— 均衡底子，靠后天练
     · 天才：spread 大，但均值低 —— 长板只是"比同龄人强"，绝对值仍低于家乡 */
  const spread = origin==='genius'?0.58 : origin==='hometown'?0.46 : 0.22;
  const mult={tech:1,mind:1,body:1};
  const others=['tech','mind','body'].filter(d=>d!==special);
  mult[special]=1+spread;
  /* 弱线不要压太狠：主场球员/天才也要能踢满一场比赛 */
  mult[others[0]]=1-spread*(0.28+rnd()*0.10);
  mult[others[1]]=1-spread*(0.40+rnd()*0.10);

  const vAvg=targetCA/15;
  const attr={};
  keys.forEach(k=>{
    const line=ATTR_DOMAIN[k]||'tech';
    /* 线内差异化：按位置权重把「本行吃饭的本事」拉高、「用不太上的」压低，
       再叠一层个体随机。只在线内做，不会破坏三条线的大形状。
       效果：前锋是「射门 12 / 传球 6」，不是「射门 6 / 传球 6」。 */
    const dKeys=keys.filter(x=>(ATTR_DOMAIN[x]||'tech')===line);
    const avgW=dKeys.reduce((s2,x)=>s2+(w[x]||0.02),0)/dKeys.length;
    const wk=w[k]||0.02;
    const ratio=clamp(1+(wk-avgW)/Math.max(0.04,avgW)*0.42,0.70,1.32);
    const jitter=1+(rnd()*2-1)*0.12;
    const v=vAvg*mult[line]*ratio*jitter;
    attr[k]=clamp(v,VMIN,VMAX);
  });

  /* 整体缩放到目标 CA（保持三条线的相对关系不变） */
  const caOf=()=>keys.reduce((s2,k)=>s2+(attr[k]/20)*(w[k]||0)*300,0);
  const ca1=caOf();
  if(ca1>0){
    const f=targetCA/ca1;
    keys.forEach(k=>{ attr[k]=clamp(attr[k]*f,VMIN,VMAX); });
  }
  /* 个体差异：一个「天赋位」高一截，一个「短板位」低一截，
     让人物一眼有辨识度；但短板有下限——18 岁的职业球员不会弱到没法踢球 */
  const floor=Math.max(3,Math.round(vAvg*0.55));
  keys.forEach(k=>{
    const line=ATTR_DOMAIN[k]||'tech';
    if(line!==special) attr[k]=Math.max(attr[k],floor);
  });
  const byLine=keys.filter(k=>(ATTR_DOMAIN[k]||'tech')===special);
  if(byLine.length){
    const spike=byLine[ri(0,byLine.length-1)];
    attr[spike]=clamp(attr[spike]+2,VMIN,VMAX);
    const weakPool=keys.filter(k=>k!==spike && (ATTR_DOMAIN[k]||'tech')!==special);
    if(weakPool.length){
      const dip=weakPool[ri(0,weakPool.length-1)];
      attr[dip]=clamp(attr[dip]-1,floor,VMAX);
    }
  }

  /* 收尾：整体等比缩放 + 取整。
     不能用「逐点 ±1 补差」——那会把差额全堆到特殊线的高权重属性上，
     把线内形状又拉平了（前锋传球被顶到 14 就是这么来的）。 */
  for(let pass=0;pass<3;pass++){
    const c=caOf();
    if(!c) break;
    const f2=targetCA/c;
    if(Math.abs(f2-1)<0.004) break;
    keys.forEach(k=>{ attr[k]=clamp(attr[k]*f2,VMIN,VMAX); });
  }
  keys.forEach(k=>{ attr[k]=Math.round(attr[k]); });
  return attr;
}

function newGame(name, pos, originId, traitId){
  const position=pos&&ATTRS_BY_POS[pos]?pos:pick(POSITIONS);
  const origin=ORIGIN_OPTIONS.find(o=>o.id===originId)||ORIGIN_OPTIONS[0];
  const attr={}, xp={};
  ATTRS_BY_POS[position].forEach(k=>{ xp[k]=0; });

  /* 按出身目标 CA 与位置权重生成属性 */
  const genAttr=genAttrByCA({position,origin:origin.id,trait:traitId||null});
  ATTRS_BY_POS[position].forEach(k=>{ attr[k]=genAttr[k]; });

  G={
    seed:Date.now(),
    name: name||pick(FIRST_NAMES)+pick(GIVEN_NAMES),
    position,
    duty:origin.name,               /* duty 字段改存出身名（兼容存档展示） */
    origin:origin.id,
    trait:traitId||null,
    age:origin.id==='hometown'?20:origin.id==='genius'?16:18,
    season:1,
    attr, xp,
    attrVersion:4,
    potential:0,
    attrVersionCur:4,
    rep:origin.id==='hometown'?1:2,
    perfAvg:0,
    fitness:0,                       /* 开局在下面按容量置满 */
    seasonMeanMul:1,
    clubIdx: 0, clubTier:origin.tier, clubName:null,
    /* 家乡：第 3 级下游球队（承诺首发才合理）
       青训：母队在第 2 级，首季租借到第 4 级
       天才：第 5 级弱旅，直接给核心 */
    ...(origin.id==='hometown'?{clubIdx:ri(12,19)}
      :origin.id==='youth'?{clubIdx:ri(4,9)}
      :{clubIdx:ri(10,19)}),
    parentClub:origin.id==='youth'?{tier:2, idx:ri(0,5)}:null,
    /* 青训开局就在第 4 级打主力，注册权属于母队 */
    onLoan:origin.id==='youth'?{tier:2, idx:ri(0,5)}:null,
    contractYears:2,
    salary:25,
    marketValue:60,
    roleId:null, rolePrev:null,
    idleWeeks:0,    seasonStats:{apps:0,goals:0,assists:0,ratings:[],motm:0},
    careerStats:{apps:0,goals:0,assists:0,cleanSheets:0,motm:0,ratings:[],seasons:0},
    trophies:[],
    achievements:{},
    eventsLog:[],
    history:[],
    retired:false,
    offers:[],
    matchLog:[],
    month:1,
    trainDays:3,
    trainLine:'tech',
    trainNature:'basic',
    trainPlan:null,        /* 已确认的训练安排（继续时执行） */
    planRound:-1,          /* 已确认到第几轮 */
    month:null,            /* 月度统计（每 4 轮结算一次） */
    pendingReport:null,    /* 待展示的月报 */
    saveSlot:null,
    league:null,
    roundTrained:-1
  };
  /* 潜力（PA）：换算成「单属性上限」。
     青训 15~17 / 天才 16~18 / 家乡 13~15 —— 上限就是「虚量」的天花板，
     到顶之后只能靠重分配改变属性结构，无法三线全满。 */
  const ca=calcCA(G);
  /* 潜力上限不按出身压：家乡球员的瓶颈是「20 岁开局 + 3 个赛季窗口」，
     不是天花板低——给他留一条「少打比赛、多训练」的追分路线。 */
  const capBase=origin.id==='genius'?ri(16,18):ri(15,17);
  G.potential=clamp(capBase*15,Math.round(ca/15)*15+30,CA_CEIL);
  G.fitness=fitMax(G);
  G.roleId=coachRecommend(G);
  G.coach=null;            /* 待处理的教练沟通（周期开始时生成） */
  G.coachCycle=-1;         /* 已沟通到第几个周期 */
  /* 未成年球员的体能地板：16 岁耐力 4 会被 60 分钟就换下，
     等于「5★ 前锋一年只碰几次球」。这里给一个下限，
     保证少年天才至少能踢到 70 分钟，但依然弱于成年球员。 */
  if(G.age<=18){
    G.attr.stamina=Math.max(G.attr.stamina,7);
    G.attr.strength=Math.max(G.attr.strength,6);
  }

  /* 固定球队身份：之后无论升降级，名字都跟着你走 */
  G.clubName=G.clubName||clubName(G.clubTier,G.clubIdx);
  /* 建立本赛季联赛（20 队 × 38 轮），并初始化玩家所属球队 */
  G.league=createLeague(G.clubTier, G.clubIdx);
  if(G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].name=G.clubName;
  G.roleId=coachRecommend(G);
  initMonth();
  return G;
}


/* 综合能力（FM 标准 0~200）：
   CA = Σ(attr/20 × 位置权重) × 200；全 20 属性且权重覆盖满 → 200 */
/* 综合能力（虚量 300）：全 20 属性才 300，实际天花板由 PA 决定（见 CA_CEIL）。
   计算只用于「相对联赛的分位」，界面不直接报数字。 */
function calcCA(G_){
  const g=G_||G;
  const w=ATTR_WEIGHTS[g.position], a=g.attr;
  let s=0; for(const k in w) s+=(a[k]||0)/20*w[k];
  return Math.round(s*300);
}
/* 有效能力：体能不再折算发挥，这里只保留「同 CA 但结构不同」的对比用途 */
function calcEffCA(){
  return calcCA(G);
}
/* 单属性上限：由 PA 换算（PA = 上限属性值 × 15），到顶后只能重分配 */
function paAttrCap(){
  return clamp(Math.round((G.potential||CA_CEIL)/15),6,18);
}
function potMul(k, capOverride){
  const cap=(typeof capOverride==='number')?capOverride:paAttrCap(), lv=G.attr[k];
  if(lv>=cap) return 0.08;
  if(lv>=cap-1) return 0.25;
  if(lv>=cap-3) return 0.55;
  return 1;
}
function gainXP(k, amount, breakthrough){
  if(!G || amount<=0) return [];
  if(!G.xp) G.xp={};
  if(typeof G.xp[k]!=='number') G.xp[k]=0;
  /* 专精训练可以练到潜力上限之上（最多 +2）：这是「长板」唯一能突破天花板的方式，
     代价是每级经验需求更高。均衡 / 专项永远到不了这里。 */
  const cap=paAttrCap()+(breakthrough?2:0);
  if(G.attr[k]>=cap){ G.xp[k]=0; return []; }
  G.xp[k]+=amount;
  const ups=[];
  const costMul=breakthrough?1.15:1;
  while(G.attr[k]<cap && G.xp[k]>=xpNeed(k,G.attr[k])*costMul){
    G.xp[k]-=xpNeed(k,G.attr[k])*costMul;
    G.attr[k]++;
    ups.push({k,level:G.attr[k],beyond:G.attr[k]>paAttrCap()});
  }
  if(G.attr[k]>=cap) G.xp[k]=0;
  return ups;
}

/* 训练 d 天的总成长倍率（递增：练得越多，单日越值钱） */
function dayXpGain(days){
  let s=0;
  for(let i=0;i<days&&i<DAY_XP_GAIN.length;i++) s+=DAY_XP_GAIN[i];
  return s;
}

/* 自动选择训练方向：优先补当前最弱的一条线（模拟用） */
function autoTrainModule(){
  if(!G) return 'tech_basic';
  const keys=ATTRS_BY_POS[G.position]||[];
  const lines=['body','tech','mind'];
  let best='tech', low=Infinity;
  lines.forEach(l=>{
    const ks=keys.filter(k=>ATTR_DOMAIN[k]===l);
    if(!ks.length) return;
    const avg=ks.reduce((a,k)=>a+(G.attr[k]||0),0)/ks.length;
    if(avg<low){ low=avg; best=l; }
  });
  return best+'_basic';
}

/* 该模块实际作用的属性：
   · 均衡：该线全部属性
   · 专项 / 专精：由玩家手动选择（picks），没选就按权重取前 N 项兜底 */
function moduleAttrs(module, G_, picks){
  const g=G_||G;
  const keys=(ATTRS_BY_POS[g.position]||[]).filter(k=>ATTR_DOMAIN[k]===module.line);
  if(module.picks>=keys.length) return keys;
  const chosen=(picks||[]).filter(k=>keys.indexOf(k)>=0);
  if(chosen.length===module.picks) return chosen;
  const w=ATTR_WEIGHTS[g.position]||{};
  const sorted=keys.slice().sort((a,b)=>(w[b]||0)-(w[a]||0));
  return sorted.slice(0,module.picks);
}

/* 本周体能收支（训练结算与面板预览共用同一套公式） */
function weekFitnessPreview(module, days){
  const d=clamp(Math.round(days),0,WEEK_DAYS);
  const restDays=WEEK_DAYS-d;
  const max=fitMax(G);
  const before=G.fitness;
  let rec=0, spend=0;
  for(let i=1;i<=d;i++){
    rec+=max*FIT_RECOVER_TRAIN/100;                 /* 训练日基础恢复 */
    spend+=max*(module.cost*TRAIN_COST_MUL+FIT_TRAIN_DAY_EXTRA*i)/100;
  }
  rec+=max*FIT_RECOVER_REST/100*restDays;           /* 休息日纯恢复 */
  const raw=before+rec-spend;
  const after=clamp(raw,0,max);
  return {
    days:d, restDays, max,
    rec:Math.round(rec), spend:Math.round(spend),
    before, after,
    beforePct:Math.round(before/max*100), afterPct:Math.round(after/max*100),
    overflow:Math.max(0,raw-max),
    /* 训练日净变化（第 1 天）：正=训练也回血，负=训练在掉血 */
    netPerDay:Math.round(max*FIT_RECOVER_TRAIN/100-max*(module.cost*TRAIN_COST_MUL+FIT_TRAIN_DAY_EXTRA)/100)
  };
}

/* ---------- 天数制训练（0~6 天，方向×性质九宫格） ----------
   训练只作用于选定方向的那条线（1~4 个属性），所以无法三线兼顾。
   收益随天数递增（DAY_XP_GAIN），体能消耗也随天数递增（FIT_TRAIN_DAY_EXTRA）。
   24 岁后进入「重分配期」：强化训练会把同线低权重属性的 1 点抽给重点属性。 */
function doTraining(lineId, natureId, days, picks){
  if(!G) return {msg:'游戏尚未开始。',ok:false};
  if(G.retired) return {msg:'你已经退役了。',ok:false};
  if(viewRound>=fixtures.length) return {msg:'本赛季已经结束，先进行赛季结算吧。',ok:false};
  if(G.roundTrained===viewRound) return {msg:'本周已经安排过训练了，先出战比赛或结束赛季吧。',ok:false};

  const module=findTrainModule(lineId,natureId);
  if(!module) return {msg:'训练安排无效。',ok:false};

  days=clamp(Math.round(typeof days==='number'?days:3),0,WEEK_DAYS);
  const prev=weekFitnessPreview(module,days);
  const before=prev.before;
  G.fitness=prev.after;

  const ups=[]; let mul=0, lm=1, respec=false;
  if(days>0){
    mul=dayXpGain(days);
    lm=learnMul(G);
    const target=moduleAttrs(module,G,picks);
    const all=(ATTRS_BY_POS[G.position]||[]).filter(k=>ATTR_DOMAIN[k]===module.line);
    const w=ATTR_WEIGHTS[G.position];
    const N=all.length;
    /* 每项属性拿到相同的经验量：成长速度不因位置权重而失衡，
       CA 的提升则自然按权重体现（高权重属性涨 1 级 = 更多 CA）。 */
    const base=TRAIN_DAY_XP*mul*module.xp*lm*Math.max(0,ageFactor(G.age));
    /* 只练选中的属性：均衡=全线，专项=2 项，专精=1 项。
       每个属性拿到同样的经验量，所以「练得少 = 每项涨得快」。 */
    const breakthrough=(module.nature==='intense');   /* 只有专精能突破上限 */
    const capX=paAttrCap()+(breakthrough?2:0);
    target.forEach(k=>{
      if(base>0) gainXP(k,base*potMul(k,capX),breakthrough).forEach(u=>ups.push(u));
    });
    /* 24 岁后：强化训练可以把同线低权重属性的点数转移到重点属性上 */
    if(isRespecAge(G.age) && module.nature==='intense' && target.length){
      const cap=paAttrCap();
      const donor=all.filter(k=>target.indexOf(k)<0 && G.attr[k]>3)
        .sort((a,b)=>(G.attr[a]-G.attr[b]))[0];
      const tk=target[0];
      if(donor && G.attr[tk]<cap && rnd()<0.5){
        G.attr[donor]=Math.max(1,G.attr[donor]-1);
        G.attr[tk]=Math.min(cap,G.attr[tk]+1);
        respec=true;
        ups.push({k:tk,level:G.attr[tk],respecFrom:donor});
      }
    }
    /* 年龄下滑：29 岁起自然退化（与训练无关，训练只能延缓） */
    if(ageFactor(G.age)<0 && rnd()<0.25){
      const keys=ATTRS_BY_POS[G.position]||[];
      const k=pick(keys);
      if(G.attr[k]>1) G.attr[k]--;
    }
  }
  G.trainDays=days;
  G.trainLine=module.line;
  G.trainNature=module.nature;
  G.roundTrained=viewRound;

  let msg=`${module.name} · 训练 ${days} 天 / 休息 ${prev.restDays} 天`;
  if(days>0){
    msg+=`：体能 ${prev.beforePct}% → ${prev.afterPct}%（恢复 +${prev.rec}、消耗 −${prev.spend}），成长 ×${fmt1(mul)}，学习 ×${fmt1(lm)}。`;
  }else{
    msg+=`：休整一周，体能 ${prev.beforePct}% → ${prev.afterPct}%（+${prev.rec}）。`;
  }
  if(ups.length){
    msg+=' '+ups.map(u=>u.respec
      ?`${ATTR_LABEL[u.k]}重分配至 ${u.level} 级`
      :`${ATTR_LABEL[u.k]}升至 ${u.level} 级${u.beyond?'（突破潜力上限）':''}`).join('，')+'。';
  }else if(days>0) msg+=' 属性稳步积累。';
  if(prev.afterPct<40) msg+='\n体能偏低，这场很可能被提前换下。';
  return {msg,ok:true,ups,days,peek:prev};
}

/* ---------- 赛程 ---------- */
function tierName(t){ return CLUB_TIERS.find(c=>c.tier===t).name; }
function clubName(tier,idx){ return CLUB_TIERS.find(c=>c.tier===tier).clubs[idx]; }

/* 赛程直接取联赛日程：每轮对手与主客场都由赛程表决定（20 队 = 38 轮） */
function genFixture(G_){
  if(!G_.league) G_.league=createLeague(G_.clubTier, G_.clubIdx);
  const L=G_.league;
  const rounds=[];
  for(let r=0;r<L.schedule.length;r++){
    const pm=leaguePlayerMatch(L, r);
    if(!pm) break;
    rounds.push({ opp:L.teams[pm.oppIdx].name, home:pm.home, oppIdx:pm.oppIdx });
  }
  return rounds;
}

/* 满场 90 分钟的体能消耗（点数，与耐力无关，只与联赛级别有关） */
function matchFullCost(){ return matchCostPt(G.clubTier); }

/* 比赛开场前的体能结算：本周没安排训练，就按 6 个休息日纯恢复 */
function prepareMatchFitness(){
  if(!G) return;
  if(G.roundTrained!==viewRound){
    const max=fitMax(G);
    G.fitness=clamp(G.fitness+max*FIT_RECOVER_REST/100*WEEK_DAYS,0,max);
  }
}

function pickWeighted(weights){
  let r=rnd(), acc=0;
  for(const k in weights){ acc+=weights[k]; if(r<acc) return k; }
  return Object.keys(weights)[0];
}

/* 事件成功率：关键属性相对「当前联赛均值」的差值 → 概率。
   斜率 0.075：属性高 4 点 ≈ 成功率 +30%；普通处理（非关键）走同一公式，
   但对关键处理的失败额外惩罚（见 simMatch）。 */
function eventSuccessProb(need,isBig){
  let ab=0, lm=0, tw=0;
  for(const k in need){
    ab+=(G.attr[k]||0)*need[k];
    lm+=leagueMean(k,G.clubTier)*need[k];
    tw+=need[k];
  }
  ab=tw?ab/tw:0; lm=tw?lm/tw:10;
  /* 大机会（射门/关键传球/争顶）对能力的敏感度更高：
     顶级前锋能把「形成机会」这一步也做得更稳 */
  const slope=isBig?0.058:0.055;
  return clamp(0.50+(ab-lm)*slope,0.07,0.96);
}
/* 转化率（射正 → 进球 / 扑救成功）：看具体那几项属性 */
/* 转化率：这里统计的是「已经形成机会的射门」，不是远射乱开火，
   所以基准比现实的总射门转化率（约 11%）要高。
   斜率放大到 0.03，让 5★ 前锋和普通前锋拉开差距（23 球 vs 10 球）。 */
function conversionProb(keys_, weights){
  /* 传入权重时按权重算（射门以 finishing 为主），否则等权 */
  const w = weights || null;
  let v=0, sum=0;
  keys_.forEach((k,i)=>{
    const wt = w ? (w[i]!=null?w[i]:1) : 1;
    v += (G.attr[k]||0) * wt;
    sum += wt;
  });
  const mean = sum ? v/sum : 10;
  return clamp(0.19+(mean-8)*0.022,0.09,0.50);
}

/* ---------- 单场仿真 ----------
   出场完全由定位决定（不再掷骰）：
   · 关键球员：首发，只有体能跌破 30% 才被换下，评分再差也不换
   · 常规先发：首发，体能跌破 50% 或连续 3 个关键点低于 6.0 换下
   · 有用一员：第 46 分钟替补登场，连续 2 个关键点低于 6.0 换下
   · 边缘球员：不登场
   每个关键点先判断「是否关键处理」（精神线决定比例）：
   关键处理走 big 事件池（进球/助攻/扑救），普通处理走 ordinary 池。 */
function simMatch(G_, opp, isHome){
  const plan=appearancePlan(G_);
  const tier=G_.clubTier;
  const costPerMin=matchCostPt(tier)/90;      /* 每分钟消耗点数 */
  const maxFit=fitMax(G_);
  const fitBefore=G_.fitness;
  const keys=ATTRS_BY_POS[G_.position]||ATTRS_BY_POS['中场'];
  const w=ATTR_WEIGHTS[G_.position];
  let effCA=0; for(const k in w) effCA+=(G_.attr[k]||0)/20*w[k];
  effCA=Math.round(effCA*300);

  const rawCA=calcCA(G_);
  const homeF=isHome?1.18:0.94;
  /* 对手防守强度：来自真实联赛表（def 越小防守越好）。
     没有联赛数据时退回 1.0（联赛平均），保证老存档不炸。 */
  let oppDef=1.0, oppAtk=1.0;
  if(G_ && G_.league && G_.league.teams){
    const t=G_.league.teams.find(x=>x.name===opp);
    if(t){ oppDef=t.def||1; oppAtk=t.atk||1; }
  }
  /* 难度系数：对强防守，处理球的成功率下降；对弱防守上升 */
  const oppFactor=clamp(1-(1-oppDef)*0.55,0.70,1.22);
  const oppBase=0.55+(4-tier)*0.26;
  const lmCA=leagueCAMean(tier);
  const relCA=effCA-lmCA;

  /* 防守综合能力（对手进球期望） */
  const defNeed=POS_DEF_NEED[G_.position]||POS_DEF_NEED['中场'];
  let defEff=0, defLm=0, defW=0;
  for(const k in defNeed){
    defEff+=(G_.attr[k]||0)*defNeed[k];
    defLm+=leagueMean(k,tier)*defNeed[k];
    defW+=defNeed[k];
  }
  defEff=defW?defEff/defW:10; defLm=defW?defLm/defW:10;
  const defFactor=clamp(1.15-(defEff-defLm)*0.045,0.55,1.5);
  /* 球队的期望进球与「你个人」无关：你只是队里一个人，
     球队不会因为你 CA 低就从场均 1 球变成 0.4 球。
     myXG 只用于你自己创造机会的密度。 */
  const teamBand=TIER_BAND_MAP[tier][clamp(G_.clubIdx||0,0,7)];
  const bandAtk={title:1.22, upper:1.08, safe:1.0, releg:0.84}[teamBand]||1;
  const teamXG=clamp(1.30*bandAtk*(isHome?1.16:0.88)*(0.90+rnd()*0.28),0.45,3.6);
  const myXG=clamp((1.05+relCA*0.030)*homeF,0.45,3.2);
  /* 强队不只进球多，也更少失球：对手期望进球同样吃档位系数 */
  const oppXG=oppBase*defFactor*(0.8+rnd()*0.55)*(isHome?0.88:1.08)/Math.max(0.7,bandAtk);

  /* ---- 出场判定 ---- */
  if(plan.roleId==='fringe'){
    const tg=poisson(clamp(teamXG,0.1,5)), og=poisson(clamp(oppXG,0.1,5));
    return {
      played:false,starter:false,benchOn:false,onMinute:0,
      goals:0,assists:0,keyPasses:0,saves:0,tackles:0,rating:6.0,motm:false,startRating:6.0,
      score:[tg,og],win:tg>og,draw:tg===og,opp,isHome,
      rawCA,effCA,fitBefore,fitAfter:fitBefore,fitCost:0,minutes:0,subbed:false,
      roleId:plan.roleId,beats:[]
    };
  }
  const starter=plan.start;
  const benchOn=!starter;

  /* ---- 关键点时间 ----
     先排出全场的关键点（上下半场各 5 个），再据此决定出场时机：
     · 首发：全部参与
     · 有用一员：下半场第一个关键节点登场（不是固定分钟）
     这样「替补登场」和「换人」用的是同一套时间轴，不会出现 40 分钟上场这种矛盾 */
  /* 关键点数量按联赛级别递减：顶级联赛节奏紧、戏份多，低级别比赛零碎、关键时刻少 */
  const nodesPerHalf=KEY_NODES_BY_TIER[tier]||5;
  const setA=new Set(); while(setA.size<nodesPerHalf) setA.add(ri(4,44));
  /* 下半场的第一个关键点固定在 47~52 分钟：替补登场不能拖到 60 分钟之后，
     否则「下半场第一个关键节点」这个承诺就变得没意义 */
  const setB=new Set(); setB.add(ri(47,52));
  while(setB.size<nodesPerHalf) setB.add(ri(53,89));
  const allKeyTimes=[...Array.from(setA),...Array.from(setB)].sort((a,b)=>a-b);
  let startMin=0, keyTimes=allKeyTimes;
  if(benchOn){
    const enterAfter=plan.from||45;
    const first=allKeyTimes.find(m=>m>=enterAfter);
    startMin=(first!=null)?first:(enterAfter+1);
    keyTimes=allKeyTimes.filter(m=>m>=startMin);
    if(!keyTimes.length){ startMin=Math.max(46,enterAfter); keyTimes=[startMin]; }
  }
  const bgFrom=2;   /* 比分是整场的，替补没登场时发生的进球也要播 */
  /* 背景进球（不经过你的关键点）占比提高：让比分在「你没上场」的时段也会动，
     而不是所有进球都挤在你出场的那几十分钟里。 */
  /* 背景进球占「球队期望进球」的七成左右，剩下三成由你自己的关键点制造，
     这样比分既会因为你而变，也不会全挤在你出场的那几十分钟。 */
  const teamBg=poisson(clamp(teamXG*0.86,0.05,2.8));
  const oppBg=poisson(clamp(oppXG*0.82,0.08,3));
  const timeline=[];
  keyTimes.forEach(m=>timeline.push({minute:m,kind:'key'}));
  /* 计划换人：常规先发的 75' 下场，写进时间线，保证分钟数与界面一致 */
  if(plan.subAt) timeline.push({minute:plan.subAt,kind:'planSub'});
  for(let i=0;i<teamBg;i++) timeline.push({minute:ri(bgFrom,90),kind:'bg',side:0});
  for(let i=0;i<oppBg;i++) timeline.push({minute:ri(bgFrom,90),kind:'bg',side:1});
  timeline.sort((a,b)=>a.minute-b.minute||(a.kind==='key'?-1:1));

  const score=[0,0], beats=[];
  let goals=0,assists=0,keyPasses=0,saves=0,tackles=0;
  let minutes=0,subbed=false,subMinute=0;
  const startRating=starter?6.5:6.4;
  let rating=startRating;
  const keyRatings=[];
  let fit=fitBefore, minuteNow=startMin, halftimeDone=false, lastScene=-10;
  const scoreTxt=()=>`${score[0]}-${score[1]}`;
  const lowStreak=n=>keyRatings.length>=n && keyRatings.slice(-n).every(r=>r<6);

  const drainTo=m=>{
    if(subbed) return;
    if(m>minuteNow){ fit=clamp(fit-costPerMin*(m-minuteNow),0,maxFit); minuteNow=m; }
  };
  const doSub=(min,why)=>{
    subbed=true; subMinute=min;
    minutes=Math.max(0,min-startMin);   /* 替补登场的人只算他上场后的分钟 */
    const txt= why==='体能不足'
      ? `第 ${min} 分钟，教练做出换人调整：你体能见底，被换下。`
      : why==='计划'
      ? `第 ${min} 分钟，教练按计划把你换下，保存体能。`
      : `第 ${min} 分钟，教练做出换人调整：你连续几次处理不佳，被提前换下。`;
    beats.push({type:'sub',minute:min,text:txt,why});
  };

  beats.push({type:'kickoff',minute:0,
    text:starter?'比赛开始，你首发出场。':'比赛开始，你在替补席上等待机会。'});
  if(benchOn) beats.push({type:'benchOn',minute:onMinuteText(startMin),text:`第 ${startMin} 分钟，教练示意你替补登场。`});

  /* 精神线 → 关键处理比例 */
  const mindKeys=keys.filter(k=>ATTR_DOMAIN[k]==='mind');
  let mindAvg=0;
  mindKeys.forEach(k=>{ mindAvg+=(G_.attr[k]||0); });
  mindAvg=mindKeys.length?mindAvg/mindKeys.length:10;
  const mindLm=leagueMean('decisions',tier);
  /* 前锋更容易拿到「关键处理」——他们的工作就是把机会变成进球 */
  const bigBonus=G_.position==='前锋'?1.30:G_.position==='中场'?1.10:1.0;
  const bigChance=clamp((0.29+(mindAvg-mindLm)*0.036)*bigBonus,0.10,0.62);

  const posEvents=MATCH_EVENTS[G_.position]||MATCH_EVENTS['中场'];
  const RR=RATING_RULES[G_.position]||RATING_RULES['中场'];

  for(const item of timeline){
    if(subbed && item.kind==='key') continue;

    /* 计划换人：到点先看体能——
       体能还撑得住就继续踢（耐力好的先发能打满），撑不住才按计划换下。
       关键球员 subAt=0，永远走不到这里。 */
    if(item.kind==='planSub'){
      if(!subbed && !benchOn){
        drainTo(item.minute);
        if(fitPctOf(G_,fit)<65) doSub(item.minute,'计划');
      }
      continue;
    }

    if(!benchOn && !halftimeDone && item.minute>45){
      drainTo(45); halftimeDone=true;
      beats.push({type:'halftime',minute:45,score:[score[0],score[1]],rating,fit,
        text:`半场结束，比分 ${scoreTxt()}，你的实时评分 ${rating.toFixed(1)}。`});
      if(plan.subByFit && fitPctOf(G_,fit)<plan.subByFit){
        doSub(45,'体能不足');
        if(item.kind==='key') continue;
      }else if(plan.subByRating && lowStreak(plan.subByRating)){
        doSub(45,'表现不佳');
        if(item.kind==='key') continue;
      }
    }

    if(item.kind==='key'){
      if(subbed) continue;
      if(item.minute-lastScene>=5){
        const prevMin=beats.length?(beats[beats.length-1].minute||0):0;
        const sm=clamp(item.minute-ri(1,4),startMin+1,item.minute-1);
        if(sm>prevMin){
          beats.push({type:'scene',minute:sm,text:pick(FILLER_TEXTS)});
          lastScene=item.minute;
        }
      }
      drainTo(item.minute);

      /* 是否关键处理 */
      const isBig=rnd()<bigChance;
      const poolRoot=isBig?posEvents.big:posEvents.ordinary;
      if(!poolRoot) continue;
      /* 三条线各占三分之一：这样任何一条线的短板都会在场上立刻现形，
         不会出现「只练技术就能通吃」的局面 */
      /* 事件权重：
         · 射门：按位置加权（前锋 ×4 / 中场 ×2 / 后卫 ×1），否则前锋一场只有 0.3 次射门
         · 定位球：中等权重
         · 点球：极低权重（真实比赛约 1/20 场一次，不该成为常规戏码） */
      const shotBias={前锋:9,中场:3.5,后卫:1}[G_.position]||1;
      const passBias={前锋:2.4,中场:3.0,后卫:1.6}[G_.position]||1;
      const evWeight=(t,e)=>{
        if(t==='shot') return shotBias;
        if(t==='setpiece') return e.kind==='penalty'?0.22:2;
        /* 关键传球：组织核心的助攻主要靠这个事件，权重给足 */
        if(t==='keypass') return passBias;
        return 1;
      };
      const byLine={tech:[],mind:[],body:[]};
      const flat=[];
      Object.keys(poolRoot).forEach(t=>{
        (poolRoot[t]||[]).forEach(e=>{
          const item={type:t,ev:e,w:evWeight(t,e)};
          flat.push(item);
          const l=(e.line==='mind'||e.line==='body')?e.line:'tech';
          byLine[l].push(item);
        });
      });
      if(!flat.length) continue;
      const pickW=list=>{
        let tot=0; for(const x of list) tot+=x.w;
        let r=rnd()*tot;
        for(const x of list){ r-=x.w; if(r<=0) return x; }
        return list[list.length-1];
      };
      const nz=['tech','mind','body'].filter(l=>byLine[l].length);
      const lineKey=nz.length?pick(nz):null;
      const chosen=lineKey?pickW(byLine[lineKey]):pickW(flat);
      const type=chosen.type;
      const ev=chosen.ev;
      /* 面对强防守，处理球更难；面对漏勺防线，机会更多 */
      const p=clamp(eventSuccessProb(ev.need,isBig)*oppFactor,0.05,0.97);
      const good=rnd()<p;
      let delta=0, outcome='', highlight='';
      const ruleKey=(G_.position==='前锋'&&isBig&&type==='shot')?'shot':type;
      const rules=RR[ruleKey]||RR[type]||{good:.08,bad:-.08};
      const scoredBefore=score[0], concededBefore=score[1];

      if(type==='shot'||type==='setpiece'){
        const kind=ev.kind||'open';
        const convKeys=kind==='header'?['jumping','strength','composure']
          :kind==='penalty'?['setpiece','composure','finishing']
          :kind==='fk'?['setpiece','technique','composure']
          :['finishing','composure','technique'];
        /* 射门以射术为主：16 岁的天才射手射术 14、冷静只有 4，
           等权算会把转化率压到 13%——等于「5★ 却进不了球」。 */
        const convW=kind==='penalty'?[3,4,3]:kind==='fk'?[3,4,3]:[6,3,1];
        /* 每种射门方式各有自己的说法：点球不会出现「被后卫封堵」这种荒唐描述 */
        const T={
          penalty:{
            goal:'你冷静地把点球罚进',
            saved:'门将扑出了你的点球！',
            miss:['点球打在立柱上弹出……','门将判断对了方向，把点球扑出！','你把点球推偏了，球迷一片叹息。']
          },
          fk:{
            goal:'任意球绕过人墙，直挂死角',
            saved:'门将飞身把任意球托出横梁！',
            miss:['任意球高出横梁。','任意球被人墙挡出。','任意球擦着立柱飞出。']
          },
          header:{
            goal:'头球势大力沉，直窜网窝',
            saved:'门将单掌把头球托出！',
            miss:['头球顶偏了……','头球高出横梁。','起跳时机不对，没顶正部位。']
          },
          open:{
            goal:'皮球应声入网',
            saved:'门将飞身把球扑出！',
            miss:['射门擦着立柱偏出。','射门稍稍高出横梁。','后卫在门线前把球解围。']
          }
        }[kind]||{goal:'皮球应声入网',saved:'门将把球扑出！',
                  miss:['射门偏出。','机会没能把握住。']};
        if(good){
          if(rnd()<conversionProb(convKeys,convW)+(kind==='penalty'?0.32:0)){
            goals++; score[0]++; delta=(rules.goal||.5); highlight='goal';
            outcome=`${T.goal}！比分 ${scoreTxt()}！`;
          }else{
            const big=rnd()<(RR.missBigChance||0);
            delta=big?(rules.missBig!=null?rules.missBig:rules.created):(rules.created!=null?rules.created:rules.good);
            highlight=delta<0?'bad':'good';
            outcome=big?pick(T.miss):T.saved;
          }
        }else{
          delta=rules.bad!=null?rules.bad:-.08; highlight='bad';
          outcome=pick(T.miss);
        }
      }else if(type==='keypass'){
        if(good){
          /* 关键传球 = 已经撕开防线的一脚，转化成助攻的概率要高于普通射门转化，
             否则组织核心一个赛季只有 4~5 次助攻 */
          if(rnd()<conversionProb(['passing','vision','technique'])+0.15){
            assists++; score[0]++; delta=rules.assist||.35; highlight='assist';
            outcome=`${pick([
              '队友推射破门','队友前点包抄得手','队友单刀推射入网',
              '队友在门前捅射得分','队友头球顶进'])}！比分 ${scoreTxt()}！`;
          }else{
            keyPasses++; delta=rules.created||.12; highlight='good';
            outcome='这脚传球直接打穿了防线！';
          }
        }else{
          delta=rules.bad||0; highlight=delta<0?'bad':'good';
          outcome='传球被对手识破拦截。';
        }
      }else if(type==='dribble'){
        if(good){ delta=rules.good||.08; highlight='good';
          outcome=pick(['你摆脱了防守球员，把球带出包围圈。','你护住皮球转身，甩开了贴防的人。','球从防守球员两腿之间漏了过去，你继续推进。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick(['球被对手捅走，进攻就此中断。','你被挤出了边线，球权易主。','身体对抗中没站稳，皮球丢了。']); }
      }else if(type==='pass'){
        if(good){ keyPasses++; delta=rules.good||.05; highlight='good';
          outcome=pick(['球权稳稳转移，进攻继续推进。','这脚球处理得很干净。','队友顺利接应，球队把节奏拿回来。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick(['传球被断下，对手就地反击。','球出了边线，进攻被打断。','接应点没对上，球权丢了。']); }
      }else if(type==='offball'){
        delta=good?(rules.good||.06):(rules.bad||-.06);
        highlight=good?'good':'bad';
        outcome=good?'你的跑动为球队拉开了空间。':'盯防球员始终跟着你，你没拿到球。';
      }else if(type==='defend'||type==='tackle'){
        if(good){
          const keyDef=rnd()<0.6;
          if(keyDef) tackles++;
          delta=keyDef?(rules.block||.22):(rules.good||.06);
          highlight=keyDef?'block':'good';
          outcome=keyDef?'你把球干净地断下！':'你干扰了对方的进攻组织。';
        }else{
          if(rnd()<clamp(0.22-(defEff-defLm)*0.02,0.08,0.35)){
            score[1]++; delta=rules.concede||-.3;
            outcome=`防守被突破，对手得手……比分 ${scoreTxt()}。`;
          }else{
            delta=rules.bad||-.18;
            outcome='被对手抢先一步，幸好队友补防。';
          }
        }
      }else if(type==='duel'){
        delta=good?(rules.good||.08):(rules.bad||-.12);
        highlight=good?'good':'bad';
        outcome=good?'你在对抗中占得上风，赢下球权。':'这次对抗你吃了亏。';
      }else if(type==='claim'){
        if(good){ saves++; delta=rules.save||.1; highlight='save'; outcome='你在人群中稳稳把球摘下。'; }
        else{
          if(rnd()<0.28){ score[1]++; delta=rules.concede||-.25; outcome=`出击失误，对手头球破门……比分 ${scoreTxt()}。`; }
          else{ delta=rules.bad||-.2; outcome='出击没有碰到球，幸好后卫补防。'; }
        }
      }else if(type==='command'){
        delta=good?(rules.good||.06):(rules.bad||-.08);
        highlight=good?'good':'bad';
        outcome=good?'你指挥防线站位，对手无功而返。':'防线沟通不畅，出现了空当。';
      }else if(type==='save'){
        if(good){ saves++; delta=rules.save||.18; highlight='save'; outcome='你飞身将球扑出！'; }
        else{
          if(rnd()<clamp(0.30-(conversionProb(['reflexes','handling','positioning'])-0.12)*0.8,0.12,0.42)){
            score[1]++; delta=rules.concede||-.3; outcome=`你没能阻止皮球入网……比分 ${scoreTxt()}。`;
          }else{ delta=rules.bad||-.18; outcome='扑救脱手，幸好后卫及时解围。'; }
        }
      }else{
        delta=good?.05:-.05; outcome=good?'处理得当。':'处理失误。';
      }

      /* 兜底：任何异常数值都不要污染评分 */
      if(!isFinite(delta)) delta=0;
      /* 关键处理失败额外惩罚：这是「精神线」真正值钱的地方 */
      if(isBig && !good && delta<0) delta*=1.25;

      const goalEvent=(score[0]>scoredBefore)||(score[1]>concededBefore);
      if(!goalEvent){
        const diff=score[0]-score[1];
        delta+=clamp(-diff*0.01,-0.03,0.03);
      }
      rating=clamp(rating+delta,RR.min||4.5,9.9);
      keyRatings.push(rating);
      beats.push({
        type:'key',minute:item.minute,kind:type,narrative:ev.txt,outcome,
        highlight,rating,fit,big:isBig,score:[score[0],score[1]],
        goals,assists,keyPasses,saves,tackles
      });

      /* 换人时间门槛：真实比赛极少在上半场换人
         · 体能不足：45 分钟（半场）之后才考虑
         · 表现不佳：55 分钟之后才考虑（教练会给半场调整的机会） */
      const canFitSub=item.minute>=46;
      const canRatingSub=item.minute>=55;
      if(!subbed && plan.subByRating && canRatingSub && lowStreak(plan.subByRating)){
        doSub(item.minute,'表现不佳');
      }else if(!benchOn && !subbed && plan.subByFit && canFitSub && fitPctOf(G_,fit)<plan.subByFit){
        doSub(item.minute,'体能不足');
      }
    }else{
      /* 背景进球：你在场上就照常结算；已经被换下也要播出来，
         否则玩家会以为「我一下场比赛就停了」。
         离场后的进球不影响你的评分（你已经不在场上了）。 */
      const offPitch=subbed;
      if(!offPitch) drainTo(item.minute);
      score[item.side]++;
      const RRbg=RR;
      if(!offPitch){
        if(item.side===1){
          const defRules=RRbg.defend||RRbg.save||{concede:-.15};
          rating=clamp(rating+(defRules.concede!=null?defRules.concede*0.4:-0.10),RRbg.min||4.5,9.9);
        }else{
          rating=clamp(rating+0.05,RRbg.min||4.5,9.9);
        }
      }
      /* 队友/对手进球：写成一个能看见场面的短句，而不是每次都同一句 */
      const TEAM_GOALS=[
        '队友在禁区弧顶起脚，球擦着立柱入网！',
        '边路传中，队友头球攻门得手！',
        '一次快速反击，队友单刀推射破门！',
        '角球混战中，队友在门前捅射入网！',
        '队友远射被门将扑出，跟上补射打进！',
        '二过一配合打穿防线，队友轻松推射得分！'
      ];
      const TEAM_GOALS_OFF=[
        '你已离场，队友在前场再下一城。',
        '替补登场的人补射破门，你在场边鼓掌。',
        '球队在你被换下后扩大了比分。'
      ];
      const OPP_GOALS=[
        '对手一脚直塞打穿防线，前锋单刀推射入网……',
        '对手在禁区外远射，球贴着草皮钻进死角……',
        '角球防守漏人，对手后点包抄顶进……',
        '对手边路突破后倒三角回敲，中路推射得分……',
        '一次反击，对手前锋甩开防守低射破门……',
        '对手在门前混战中把球捅进球门……'
      ];
      const OPP_GOALS_OFF=[
        '你已离场，对手抓住机会攻入一球……',
        '球队换人后防线松动，被对手扳回一城……',
        '你在替补席上看着对手把球送进网窝。'
      ];
      const bgText=item.side===0
        ?(offPitch?pick(TEAM_GOALS_OFF):pick(TEAM_GOALS))
        :(offPitch?pick(OPP_GOALS_OFF):pick(OPP_GOALS));
      beats.push({type:'bg',minute:item.minute,side:item.side,offPitch,
        text:bgText,score:[score[0],score[1]],rating});
    }
  }

  if(!subbed){ drainTo(90); minutes=90-startMin; }
  else minutes=Math.max(0,subMinute-startMin);

  if(!isFinite(rating)) rating=startRating;
  const win=score[0]>score[1], draw=score[0]===score[1];
  rating+=resultRatingAdj(score[0],score[1]);

  /* ------------------------------------------------------------
     决定性表现加成
     普通发挥的细碎加减不再拉开差距，真正让评分跳起来的应该是
     「你改变了比赛」：帽子戏法、制胜球、连续助攻、关键防守。
     ------------------------------------------------------------ */
  const bonus=[];
  const addBonus=(v,label)=>{ if(v){ rating+=v; bonus.push({v,label}); } };

  /* 进球：第 2 球开始加速，帽子戏法额外奖励 */
  if(goals>=3) addBonus(0.55,'帽子戏法');
  else if(goals===2) addBonus(0.22,'梅开二度');

  /* 制胜球：赢球且只赢一个，且进球参与了比分 */
  if(win && score[0]-score[1]===1 && goals>0){
    addBonus(score[0]===1?0.55:0.32, score[0]===1?'一球定胜负':'打进制胜球');
  }
  /* 落后时扳平/反超（用进球数粗判：球队进球里有你的份且最终没输） */
  if(!win && draw && goals>0) addBonus(0.18,'扳平比分');

  /* 助攻：多助攻是组织核心的标志 */
  if(assists>=2) addBonus(0.28,'两次助攻');
  else if(assists===1 && (goals===0)) addBonus(0.10,'送出助攻');

  /* 关键防守：后卫/后腰的价值不在数据栏里 */
  if(tackles>=5) addBonus(0.26,'多次关键防守');
  else if(tackles>=3) addBonus(0.12,'关键防守');

  /* 普通发挥略微压一点：避免「什么都做了一点」也能到 7 分 */
  rating -= 0.18;

  rating=clamp(Math.round(rating*10)/10,RR.min||4.5,10);
  const motm=rating>=8.4 && rnd()<0.65;

  beats.push({
    type:'fulltime',minute:90,score:[score[0],score[1]],rating,motm,
    minutes,goals,assists,keyPasses,saves,tackles,subbed,subMinute,win,draw
  });

  return {
    played:true,starter,benchOn,onMinute:startMin,goals,assists,keyPasses,saves,tackles,
    rating,motm,startRating,score,win,draw,opp,isHome,
    rawCA,effCA,fitBefore,fitAfter:fit,fitCost:Math.max(0,Math.round(fitBefore-fit)),
    minutes,subbed,subMinute,roleId:plan.roleId,beats,bonus
  };
}
function onMinuteText(m){ return m; }

/* ---------- 比赛通用成长（按三线权重分配） ----------
   评分 6.0 / 90 分钟为基准；出场时间越长、评分越高，成长越多。
   24 岁后年龄系数趋近于 0，成长基本停住，只能靠训练重分配。
   高级别联赛的 learnMul 更高（联赛均值高 → 你相对弱 → 学得多）。 */
function matchGrowth(m){
  if(!m.played || !(m.minutes>0)) return [];
  const af=ageFactor(G.age);
  if(af<=0) return [];
  const keys=ATTRS_BY_POS[G.position]||ATTRS_BY_POS['中场'];
  const w=ATTR_WEIGHTS[G.position];
  const base=MATCH_GROWTH_BASE
    *(m.rating/(MATCH_RATING_BASE||6.0))
    *(m.minutes/90)
    *af*learnMul(G);
  const ups=[];
  keys.forEach(k=>{
    gainXP(k,base*potMul(k)).forEach(u=>ups.push(u));
  });
  return ups;
}

/* ---------- 比赛结果写入状态（赛季 + 生涯同步更新） ---------- */
function recordMatch(m){
  const rt=isFinite(m.rating)?m.rating:6.0;
  m.rating=rt;
  G.seasonStats.apps++;
  G.seasonStats.goals+=m.goals;
  G.seasonStats.assists+=m.assists;
  G.seasonStats.ratings.push(m.rating);
  if(m.motm) G.seasonStats.motm=(G.seasonStats.motm||0)+1;
  G.careerStats.apps++;
  G.careerStats.goals+=m.goals;
  G.careerStats.assists+=m.assists;
  if(m.motm) G.careerStats.motm++;
  G.careerStats.ratings.push(m.rating);
}

/* 周结算：只负责记录比赛、写入体能、清空本周训练标记（状态系统已移除） */
function applyWeekResult(m, daysTrained){
  if(m.played){
    recordMatch(m);
    G.perfAvg=(G.perfAvg>0)?perfAvgOf(G)*0.55+m.rating*0.45:m.rating;
    G.idleWeeks=0;
  }else{
    G.idleWeeks=(G.idleWeeks||0)+1;
    if(G.perfAvg>0) G.perfAvg=perfAvgOf(G)*0.85+6.0*0.15;
    /* 连续 3 周没登场：教练给一次替补机会，避免「上不了场 → 不成长 → 永远上不了场」 */
    if(G.roleId==='fringe' && G.idleWeeks>=3){
      G.roleId='squad';
      G.idleWeeks=0;
      if(!Array.isArray(G.eventsLog)) G.eventsLog=[];
      G.eventsLog.push({type:'coach',season:G.season,round:viewRound,
        text:'连续三周没有出场，教练决定给你一次替补机会。'});
    }
  }
  G.fitness=clamp(m.fitAfter,0,fitMax(G));
  G.roundTrained=-1;

  /* 月度累计：训练天数与比赛数据，满 4 轮结算一次 */
  /* 个人影响（积分贡献）：把「我到底帮球队多拿了多少分」量化。
     · 评分部分：(评分 − 6.5) × 0.35 —— 踢得好正向，拖后腿负向
     · 直接参与：每球 0.7 分、每助 0.4 分
     量级与球队总积分（60~90 分）对齐，这样「占全队 X%」才有意义。 */
  if(m && m.played){
    const impact=(m.rating-6.5)*0.35 + (m.goals||0)*0.7 + (m.assists||0)*0.4;
    G.seasonStats.impact=Math.round(((G.seasonStats.impact||0)+impact)*10)/10;
    m.impact=Math.round(impact*10)/10;
  }

  /* 联赛：玩家这场用真实比分，其余 9 场由模型模拟，积分榜随之更新 */
  if(G.league && m && typeof viewRound==='number'){
    const roundIdx=viewRound-1;
    if(roundIdx>=G.league.round) leaguePlayRound(G.league, roundIdx, m.score);
  }
  if(!G.month) initMonth();
  G.month.days+=(typeof daysTrained==='number'?daysTrained:0);
  if(m.played){
    G.month.apps++;
    G.month.goals+=m.goals;
    G.month.assists+=m.assists;
    G.month.ratingSum+=m.rating;
  }
  if(viewRound>0 && viewRound%4===0){
    const rep=buildMonthReport();
    if(rep && (rep.days>0||rep.apps>0||rep.growth.length)) G.pendingReport=rep;
    initMonth();
  }
  return m.played?matchGrowth(m):[];
}

/* ============================================================
   月度成长报告（每 4 轮 = 一个月）
   ------------------------------------------------------------
   训练与比赛的成长不再一条条弹提示，而是攒到月末一次性结算：
   本月练了几天、踢了几场、哪几项属性涨了、涨了多少。
   ============================================================ */
function monthNoOf(round){ return Math.floor(round/4)+1; }

function initMonth(){
  if(!G) return;
  G.month={
    idx:monthNoOf(viewRound),
    startRound:viewRound,
    days:0, apps:0, goals:0, assists:0, ratingSum:0,
    snapshot:Object.assign({},G.attr),
    ca:calcCA(G)
  };
}

function buildMonthReport(){
  if(!G||!G.month) return null;
  const snap=G.month.snapshot||{};
  const growth=[];
  Object.keys(G.attr).forEach(k=>{
    const from=snap[k]||0, to=G.attr[k]||0;
    if(to!==from) growth.push({k, from, to, d:to-from});
  });
  growth.sort((a,b)=>b.d-a.d||(b.to-a.to));
  return {
    idx:G.month.idx,
    fromRound:G.month.startRound+1,
    toRound:viewRound,
    days:G.month.days,
    apps:G.month.apps,
    goals:G.month.goals,
    assists:G.month.assists,
    avg:G.month.apps?G.month.ratingSum/G.month.apps:0,
    growth,
    caFrom:G.month.ca,
    caTo:calcCA(G),
    up:growth.filter(g=>g.d>0).length,
    down:growth.filter(g=>g.d<0).length
  };
}

/* 取出待展示的月报（取出后清空，避免重复弹） */
function takePendingReport(){
  if(!G||!G.pendingReport) return null;
  const r=G.pendingReport;
  G.pendingReport=null;
  return r;
}

/* ---------- 声望与身价 ----------
   身价单位：万欧元（英乙轮换 20~60 万，英冠主力 800~2000 万，
   中超核心 500~1500万，顶级球星 3000万+） */
function updateValue(G_){
  const ca=calcCA(G_);
  const ageF = G_.age<=21?1.4 : G_.age<=24?1.25 : G_.age<=28?1.0 : G_.age<=31?0.6 : 0.3;
  /* 联赛曝光系数：级别越高身价溢价越高 */
  /* 欧洲五级联赛的曝光与购买力：英乙球员几十万欧，英超球员几千万欧 */
  const tierF={5:0.10, 4:0.22, 3:0.45, 2:1.0, 1:3.2}[G_.clubTier]||1;
  const seasonGoals=G_.seasonStats.goals||0;
  /* 单位：万欧元。以 CA 130 为锚点，按联赛定基准价，再按能力做四次方放大。
     英乙主力约 40 万欧，英冠核心约 1200 万欧，英超顶级约 5000 万欧 */
  const base={5:15, 4:40, 3:90, 2:200, 1:500}[G_.clubTier]||40;
  const r=Math.max(ca,80)/130;
  let v=base*Math.pow(r,4)*ageF;
  v+=seasonGoals*seasonGoals*1.5*tierF*10;
  v=clamp(v,3,12000);
  G_.marketValue=Math.round(v*10)/10;
  /* 周薪：单位千欧/周 ≈ 身价(万欧) × 0.08，下限 1 千，上限 250 千 */
  G_.salary=Math.round(clamp(v*0.08,0.8,250)*10)/10;
}

/* ---------- 赛季推进 ---------- */
/* ============================================================
   教练沟通（周期开始前触发）
   · 第 1 轮（及每赛季首个周期）必触发
   · 每个周期只触发一次（G.coachCycle 记录已沟通到第几个周期）
   ============================================================ */
function coachNeeded(){
  if(!G||G.retired) return false;
  if(viewRound>=fixtures.length) return false;
  const idx=currentCycleIndex(viewRound);
  const firstRound=cycleStartRound(idx);
  if(viewRound!==firstRound) return false;         /* 只在周期第一轮前沟通 */
  /* 本周期已经沟通过就不再重复弹（G.coachCycle 在确认时写入） */
  return G.coachCycle!==idx;
}
/* 生成待处理的沟通事件（UI 打开面板读取 G.coach） */
function openCoachTalk(){
  if(!G) return null;
  const idx=currentCycleIndex(viewRound);
  const rec=coachRecommend(G);
  G.coach={
    cycle:idx, name:cycleName(idx),
    recommend:rec, recommendName:ROLE_PLAN[rec].name,
    options:coachOptions(G),
    caStars:caStars(calcCA(G),G.clubTier),
    pct:pctText(calcCA(G),G.clubTier),
    patience:coachPatience(G),
    rounds:SEASON_CYCLES[idx]
  };
  G.coachCycle=idx;
  return G.coach;
}
/* 玩家确认定位 */
function chooseRole(roleId){
  if(!G||!G.coach) return {ok:false,msg:'没有待处理的沟通。'};
  const opt=G.coach.options.find(o=>o.id===roleId);
  if(!opt) return {ok:false,msg:'无效的定位。'};
  if(opt.locked) return {ok:false,msg:'教练不接受这个定位，先用表现或精神属性说服他。'};
  const old=G.roleId;
  G.roleId=roleId;
  G.coach=null;
  const changed=old!==roleId;
  return {ok:true,msg:`已确认本周期定位：${ROLE_PLAN[roleId].name}${changed?'（变更）':''}`};
}

function advanceSeason(){
  const G_=G;
  const seasonSummary={
    season:G_.season, age:G_.age+1,
    club:clubName(G_.clubTier,G_.clubIdx), tier:G_.clubTier,
    apps:G_.seasonStats.apps, goals:G_.seasonStats.goals, assists:G_.seasonStats.assists,
    avgRating:G_.seasonStats.ratings.length?
      Math.round(G_.seasonStats.ratings.reduce((a,b)=>a+b,0)/G_.seasonStats.ratings.length*10)/10 : 0,
    /* S 赛季判定：场均评分 ≥7.3（本作标尺下 S 级单季表现） */
    seasonRating:G_.seasonStats.ratings.length?
      Math.round(G_.seasonStats.ratings.reduce((a,b)=>a+b,0)/G_.seasonStats.ratings.length*10)/10 : 0
  };
  seasonSummary.impact=Math.round((G_.seasonStats.impact||0)*10)/10;
  seasonSummary.teamPts=G_.league?G_.league.teams[G_.clubIdx].pts:0;
  G_.history.push(seasonSummary);
  /* 生涯数据已在每场比赛后同步（recordMatch），此处不再重复累加 */
  G_.careerStats.seasons=G_.history.length;

  const ca=calcCA(G_);
  /* 球队排名：按球队档位基准 ± 浮动，你的发挥是唯一变量（±3）。
     playerImpact = 你的赛季表现换算成排名偏移（好 → 上移，差 → 下移） */
  /* 排名直接取积分榜（联赛已经踢完 38 轮） */
  const playerGood=seasonSummary.apps>=5 && seasonSummary.avgRating>=6.4;
  const playerBad=seasonSummary.apps<5 || seasonSummary.avgRating<5.9;
  let standing=G_.league?leaguePos(G_.league,G_.clubIdx):10;
  standing=clamp(standing,1,20);
  /* 你所属档位的球队不降级则 17/18 名由力争保级档随机一家承担 */
  seasonSummary.standing=standing;
  if(standing===1){
    const trophy={year:2026+G_.season-1, name:tierName(G_.clubTier)+'冠军'};
    G_.trophies.push(trophy);
    G_.rep=clamp(G_.rep+8+ri(0,6),0,100);
  } else if(standing<=3) G_.rep=clamp(G_.rep+4,0,100);
  else G_.rep=clamp(G_.rep+1,0,100);

  /* 命运结算：租借赛季只归队；正常赛季按「球队成绩 × 个人数据」判定 */
  if(G_.onLoan){
    /* 租借到期：不再自动归队，把「归队 / 续租 / 转会」交给玩家选 */
    seasonSummary.loanExpired=true;
    seasonSummary.parentClub=clubName(G_.onLoan.tier,G_.onLoan.idx);
    seasonSummary.parentTier=G_.onLoan.tier;
  }else{
    /* 升降级直接由积分榜名次决定：前 3 升、后 3 降（最高/最低级别不越界） */
    if(standing<=3 && G_.clubTier>1){
      G_.clubTier--; seasonSummary.promoted=true;
      G_.rep=clamp(G_.rep+5,0,100);
    }else if(standing>=18 && G_.clubTier<5){
      G_.clubTier++; seasonSummary.relegated=true;
    }
  }
  /* 升降级后：换成新级别里一支定位相近的球队
     （升班马落在下游、降级队落在上游，符合真实处境） */
  if(seasonSummary.promoted){
    G_.clubIdx=ri(14,19);
  }else if(seasonSummary.relegated){
    G_.clubIdx=ri(0,5);
  }
  G_.clubIdx=clamp(G_.clubIdx,0,19);
  /* 新赛季重建联赛：不重建的话积分榜会一直停在上赛季。
     球队名字沿用上一季（升上英甲的还是那支巴罗），只是换了联赛池子。 */
  G_.league=createLeague(G_.clubTier, G_.clubIdx);
  const myName=G_.clubName||clubName(G_.clubTier,G_.clubIdx);
  G_.clubName=myName;
  if(G_.league.teams[G_.clubIdx]){
    G_.league.teams[G_.clubIdx].name=myName;
    G_.league.teams[G_.clubIdx].ca=Math.round(calcCA(G_)*0.95);
  }
  seasonSummary.newClub=myName;

  G_.age++; G_.season++;
  /* 新赛季联赛平均水平 ±20% 随机波动 */
  G_.seasonMeanMul=0.97+rnd()*0.06;   /* 联赛水平小幅波动 ±3%（大幅波动会让星级乱跳） */
  G_.seasonStats={apps:0,goals:0,assists:0,ratings:[],motm:0,impact:0};
  G_.fitness=fitMax(G_); G_.month=1; G_.roundTrained=-1;
  /* 新赛季：教练沟通重置，首个周期开始前会再次触发 */
  G_.coach=null; G_.coachCycle=-1;
  G_.roleId=coachRecommend(G_);
  G_.trainPlan=null; G_.planRound=-1; G_.pendingReport=null;
  initMonth();
  /* 休赛期：彻底休整 */

  /* 29 岁起自然退化：先掉非核心属性，32 岁后核心属性也开始下滑 */
  if(G_.age>=29){
    const decay=G_.age>=34?ri(1,2):1;
    const keys=ATTRS_BY_POS[G_.position]||ATTRS_BY_POS['中场'];
    const core=POS_CORE_ATTR[G_.position];
    const pool=keys.filter(k=>k!==core);
    const k=pick(pool);
    G_.attr[k]=clamp(G_.attr[k]-decay,1,20); G_.xp[k]=0;
    if(rnd()<0.45 && core){ G_.attr[core]=clamp(G_.attr[core]-1,1,20); G_.xp[core]=0; }
  }
  if(G_.age>=32){
    const rp = G_.age>=38?0.95 : G_.age>=36?0.7 : G_.age>=34?0.4 : 0.18;
    if(rnd()<rp){ retire(G_); return {retired:true, summary:seasonSummary}; }
  }
  G_.contractYears--;
  /* 报价生成优先级：赛季命运事件 > 合同到期续约报价 */
  /* 转会请求：合同到期必给；表现越好，主动上门的越多 */
  const avgR=seasonSummary.apps>=8?seasonSummary.avgRating:0;
  if(seasonSummary.fateEvent==='upgrade') genUpgradeOffer(G_);
  else if(seasonSummary.fateEvent==='sell') genSellOffers(G_);
  else if(G_.contractYears<=0){
    genOffers(G_);
    /* 合同到期：母队先递上一份续约合同，玩家可以签，也可以走 */
    const bandName={title:'争冠',upper:'中上游',safe:'中游',releg:'保级'}[bandOf(G_.clubTier,G_.clubIdx)]||'中游';
    G_.offers.unshift({
      kind:'renew',
      club:G_.clubName||clubName(G_.clubTier,G_.clubIdx),
      tier:G_.clubTier, clubIdx:G_.clubIdx, band:bandName,
      role:ROLE_PLAN[coachRecommend(G_)].name,
      salary:Math.round(G_.salary*1.18*10)/10,
      years:ri(2,3), fee:0, renew:true
    });
  }
  else if(avgR>=6.6) genOffers(G_);          /* 打得好，自然有人来问 */
  /* 租借中：额外给出「归队」这一选项 */
  if(G_.onLoan){
    const p=G_.onLoan;
    G_.offers.unshift({
      kind:'return',
      club:clubName(p.tier,p.idx), tier:p.tier, clubIdx:p.idx,
      band:bandOf(p.tier,p.idx),
      role:ROLE_PLAN[roleAtClub(G_,p.tier,p.idx)].name,
      salary:Math.max(G_.salary,Math.round(G_.salary*1.05)),
      years:Math.max(G_.contractYears,2),
      fee:0
    });
  }
  return {retired:false, summary:seasonSummary};
}

function retire(G_){
  G_.retired=true;
  G_.careerStats.seasons=G_.history.length;
  const ca=calcCA(G_);
  let score=0;
  score+=G_.trophies.length*12;
  score+=Math.min(G_.careerStats.goals,200)*0.5;
  score+=G_.careerStats.apps*0.4;
  score+=ca*3.5;
  score+=G_.rep*0.8;
  let grade;
  if(score>=260) grade='S 传奇巨星';
  else if(score>=190) grade='A 金球候选';
  else if(score>=130) grade='B 知名球星';
  else if(score>=80) grade='C 主力球员';
  else grade='D 平凡生涯';
  G_.legacy={score:Math.round(score),grade};
  /* 传奇退役成就：统计获得 S 级评价的赛季数（>5 个赛季，用 seasonRating 字段） */
  G_.legacy.sSeasons=G_.history.filter(h=>h.seasonRating>=7.3).length;
}

/* ---------- 赛季命运（升降级 + 球队事件） ----------
   规则（纯函数，便于测试）：
   · 球队成绩好（前 3）+ 你数据差 → 球队出售你 / 租借你（事件，玩家自选去留）
   · 球队成绩好 + 你数据不差 → 大概率随队升级（0.8）；冲超失败但你数据好 → 上级俱乐部求购
   · 球队成绩一般（4~14）+ 你数据好（场均评分）→ 高一级球队求购事件
   · 球队成绩差（≥15）+ 你数据差 → 一起降级（17 名起几乎必降）
   · 球队成绩差 + 你数据好 → 你个人扛队，降级概率显著降低
   本作评分标尺偏严（赛季场均中位 ≈5.9~6.4）：数据好 = 场均 ≥6.4 且出场 ≥5；
   数据差 = 场均 <5.9 或出场 <5；其余为中性。 */
function seasonFate(o){
  const standing=o.standing, good=!!o.playerGood, bad=!!o.playerBad, tier=o.clubTier;
  const f={promoted:false,relegated:false,event:null};
  if(standing<=3){
    if(bad){ f.event='sell'; }
    else if(tier>1){
      if(rnd()<0.8) f.promoted=true;
      else if(good) f.event='upgrade';   /* 冲超失败，个人表现吸引上级俱乐部 */
    }
  }else if(standing>=15){
    let p;
    if(bad) p=standing>=17?0.95:0.60;
    else if(good) p=standing>=17?0.55:0.25;
    else p=standing>=17?0.80:0.45;
    if(tier<3 && rnd()<p) f.relegated=true;
  }else{
    if(good && tier>1) f.event='upgrade';
  }
  return f;
}

/* 转会报价 */
function genOffers(G_){
  G_.offers=[];
  const ca=calcCA(G_);
  const n=ri(1,3);
  for(let i=0;i<n;i++){
    let tier;
    const roll=rnd()+(ca-10)/22+Math.min(G_.marketValue,3000)/3000;
    if(roll>0.95 && G_.clubTier>=2) tier=G_.clubTier-1;
    else if(roll>0.75) tier=G_.clubTier;
    else tier=G_.clubTier+(rnd()<0.3?-1:1);
    tier=clamp(tier,1,5);
    if(tier>G_.clubTier && rnd()<0.7) tier=G_.clubTier;
    tier=clamp(tier,1,5);
    const feeScale=0.8+rnd()*0.8+(6-tier)*0.15;
    /* 合同定位：按「你在新球队里大概能排到几档」给一个承诺 */
    const clubIdx=ri(2,19);
    const role=ROLE_PLAN[offerRole(G_,tier,clubIdx)].name;
    G_.offers.push({
      kind:'contract',
      club:clubName(tier,clubIdx), tier, clubIdx,
      band:bandOf(tier,clubIdx),
      role,
      fee:Math.max(10,Math.round(G_.marketValue*feeScale)),
      salary:Math.max(G_.salary+3,Math.round(G_.marketValue*0.012*(0.9+rnd()*0.6))+8),
      years:ri(2,4)
    });
  }
}

/* 转会时给出的定位：把「你的星级」放进目标联赛的坐标里估算 */
function offerRole(G_,tier,clubIdx){
  const st=caStars(calcCA(G_),tier);
  const band=TIER_BAND_MAP[tier][clamp(clubIdx||0,0,7)];
  const bandReq={title:0.7, upper:0.35, safe:0, releg:-0.35}[band]||0;
  const gap=(st-3)-bandReq;
  if(gap>=0.55) return 'key';
  if(gap>=0.05) return 'starter';
  if(gap>=-0.55) return 'squad';
  return 'fringe';
}

/* 高一级球队求购（成绩一般/冲超失败 + 数据好 → 玩家选择去/不去） */
function genUpgradeOffer(G_){
  const tier=clamp(G_.clubTier-1,1,3);
  const role=ROLE_PLAN[offerRole(G_,tier,ri(0,7))].name;
  G_.offers=[{
    kind:'upgrade',
    club:clubName(tier,ri(0,7)), tier,
    role,
    fee:Math.max(10,Math.round(G_.marketValue*(1.2+rnd()*0.8))),
    salary:Math.max(G_.salary+6,Math.round(G_.marketValue*0.014*(1+rnd()*0.6))+10),
    years:ri(2,4)
  }];
}

/* 球队出售 / 租借你（球队成绩好 + 你数据差 → 玩家选择去/不去） */
function genSellOffers(G_){
  G_.offers=[];
  const n=ri(1,2);
  for(let i=0;i<n;i++){
    const loan=rnd()<0.45;
    /* 出售多去同级或略低级别；租借多去低半档争取出场 */
    let tier=G_.clubTier+(loan?(rnd()<0.7?1:-1):(rnd()<0.5?0:1));
    tier=clamp(tier,1,3);
    if(!loan && tier===G_.clubTier && rnd()<0.5) tier=clamp(G_.clubTier+(G_.clubTier>1?-1:1),1,3);
    const role=ROLE_PLAN[offerRole(G_,tier,ri(0,7))].name;
    G_.offers.push({
      kind:loan?'loan':'sell',
      club:clubName(tier,ri(0,7)), tier,
      role,
      fee:loan?0:Math.max(5,Math.round(G_.marketValue*(0.5+rnd()*0.6))),
      salary:Math.max(5,Math.round(G_.marketValue*0.01*(0.8+rnd()*0.5))+6),
      years:loan?1:ri(2,3)
    });
  }
}

/* ============================================================
   转会新闻：官方通告 + 主教练 + 球迷 + 球员本人
   ------------------------------------------------------------
   同一条转会，说法取决于「你是升是降」：
   往上走 → 教练夸、球迷期待；平级/下放 → 教练留余地、球迷质疑。
   ============================================================ */
const NEWS_LINES={
  up:{
    coach:['他的能力和态度我们都考察过，正是这套阵容缺的一环。','我们等了很久才等到他，接下来的比赛会看到原因。','竞争会更激烈，这对球队是好事。'],
    fans:['终于签了个能踢球的！','这笔签约值，至少比上赛季那些强。','看过他的比赛，期待值拉满。','别又是水货就好……不过这次感觉靠谱。']
  },
  flat:{
    coach:['他会得到机会，但位置得靠自己抢。','我们需要更多选择，他带来了其中一种。','先融入，再谈其他。'],
    fans:['不认识，先看看再说。','补个深度而已吧。','希望别是来养老的。','训练里先拿出点东西来。']
  },
  down:{
    coach:['他的经验能帮到更衣室里的年轻人。','我们需要有人立刻做出贡献。','先站稳脚跟，别急着证明什么。'],
    fans:['怎么来了这么个？','是不是没别的地方去了。','能踢就行，别拖后腿。','给他十场时间看看。']
  }
};

function buildTransferNews(o, mode){
  const club=o.club, tier=tierName(o.tier);
  const oldTier=G.clubTier;
  const dir = o.kind==='loan' ? 'flat'
    : o.kind==='return' ? 'flat'
    : o.tier<oldTier ? 'up' : o.tier>oldTier ? 'down' : 'flat';
  const pool=NEWS_LINES[dir];
  const who=G.name;
  const lines=[];

  if(o.kind==='loan'){
    lines.push({who:'俱乐部官方', text:`${who}以租借形式加盟${club}，租期至赛季结束。`});
    lines.push({who:'主教练', text:pick(['他需要稳定的出场时间，这里能给他。','我们先看他能不能适应这个级别。','租借对三方都好，剩下的看他。'])});
    lines.push({who:'球迷', text:pick(['租来的，能有多大心思？','先踢出来再说吧。','希望他别只是来镀金。'])});
    lines.push({who:who, text:pick(['我想踢球，这就够了。','谢谢信任，我会用表现说话。'])});
  }else if(o.kind==='return'){
    lines.push({who:'俱乐部官方', text:`${who}结束租借，回归${club}。`});
    lines.push({who:'主教练', text:pick(['他在外面证明了自己，现在轮到我们看看。','回来就得按这里的标准来。','我们会给他机会，但要自己抓住。'])});
    lines.push({who:'球迷', text:pick(['自家孩子回来了。','希望这次别再被租出去。','先看看训练状态。'])});
    lines.push({who:who, text:pick(['回家的感觉很好。','我准备好了。'])});
  }else{
    lines.push({who:'俱乐部官方', text:`${club}正式宣布签下${who}，合同 ${o.years} 年，周薪 €${Math.round(o.salary)}k。`});
    lines.push({who:'主教练', text:pick(pool.coach)});
    lines.push({who:'球迷', text:pick(pool.fans)});
    lines.push({who:who, text:pick(['很高兴来到这里，我迫不及待想上场。','这是一家有大志向的俱乐部，我想成为其中一部分。','我会用进球/助攻回报这份信任。'])});
  }
  return {
    kicker:o.kind==='loan'?'租借快讯':o.kind==='return'?'归队快讯':'转会快讯',
    title:`${who}${o.kind==='loan'?'租借加盟':o.kind==='return'?'回归':'加盟'}${club}`,
    sub:`${tier} · 定位 ${o.role||'—'}${o.fee?` · 转会费 €${(o.fee/100).toFixed(o.fee>=1000?1:2)}M`:''}`,
    lines
  };
}

function acceptOffer(idx){
  const o=G.offers[idx]; if(!o) return;
  const oldTier=G.clubTier;
  if(o.kind==='renew'){
    /* 续约：留在本队，涨薪，合同年限重置 */
    G.salary=o.salary; G.contractYears=o.years;
    G.roleId=coachRecommend(G);
    G.offers=[];
    G.lastTransferNews={
      kicker:'续约快讯',
      title:`${G.name}与${o.club}续约`,
      sub:`${tierName(o.tier)} · 定位 ${o.role} · 周薪 €${Math.round(o.salary)}k`,
      lines:[
        {who:'俱乐部官方', text:`${o.club}宣布与${G.name}完成续约，新合同 ${o.years} 年。`},
        {who:'主教练', text:pick(['他在这里待得舒服，这是好事。','我们需要他留下来，位置也留给他。'])},
        {who:'球迷', text:pick(['留下就好。','别再传转会了。','这份合同值。'])},
        {who:G.name, text:pick(['我想在这里继续。','还有没打完的仗。'])}
      ]
    };
    return;
  }
  if(o.kind==='return'){
    /* 归队：定位按能力重新评估，不再保留租借身份 */
    G.clubTier=o.tier; G.clubIdx=o.clubIdx;
    G.onLoan=null;
    G.salary=o.salary; G.contractYears=o.years;
    G.roleId=coachRecommend(G);
    G.offers=[];
    return;
  }
  if(o.kind==='loan'){
    /* 租借：记下母队，赛季末归队；合同与薪资随母队保留 */
    G.onLoan={tier:G.clubTier,idx:G.clubIdx};
    G.clubTier=o.tier; G.clubName=o.club;
    G.clubIdx=CLUB_TIERS.find(c=>c.tier===o.tier).clubs.indexOf(o.club);
    if(G.clubIdx<0) G.clubIdx=0;
    G.rep=clamp(G.rep+2,0,100);
  }else{
    /* 永久转会：若正处租借期，接受即中断租借不再归队 */
    G.onLoan=null;
    G.clubTier=o.tier; G.clubName=o.club;
    G.clubIdx=CLUB_TIERS.find(c=>c.tier===o.tier).clubs.indexOf(o.club);
    if(G.clubIdx<0) G.clubIdx=0;
    G.salary=o.salary; G.contractYears=o.years;
    G.rep=clamp(G.rep+(o.tier<oldTier?8:2),0,100);
  }
  if(o.role) G.roleId=Object.keys(ROLE_PLAN).find(k=>ROLE_PLAN[k].name===o.role)||G.roleId;
  G.offers=[];
}

function checkAchievements(ctx){
  const A=G.achievements, unlocked=[];
  /* 只解锁「成就表里真实存在」的 id：避免改名/删表后 push 进 undefined，
     导致比赛结束画面渲染 u.name 时报错。 */
  const add=id=>{
    if(A[id]) return;
    const def=ACHIEVEMENTS.find(a=>a.id===id);
    if(!def) return;
    A[id]=true; unlocked.push(def);
  };
  if(ctx.match){
    const m=ctx.match;
    if(m.played&&m.goals>0){
      add('first_goal');
      if(m.goals>=3) add('hat_trick');
      if(m.goals>=5) add('five_goal');
    }
    if(m.played&&m.rating>=8.5) add('motm_10');
    if(m.played&&m.rating>=9.0) add('rating_9');
  }
  if(ctx.season){
    /* 赛季进球成就：以「达成时快照」为准（调用方传入达成本季成就时的进球数快照），
       因为 advanceSeason 会清空 seasonStats */
    const goals=ctx.seasonGoals!=null?ctx.seasonGoals:(G.seasonStats?G.seasonStats.goals:0);
    if(goals>=20) add('season_20');
    if(goals>=30) add('season_30');
  }
  if(ctx.trophy) add('first_trophy');
  if(ctx.trophy && G.clubTier===1) add('top_tier_champ');
  if(ctx.promoted) add('promoted');
  const st=caStars(calcCA(G));
  if(st>=4) add('star4');
  /* 家喻户晓：5★ + 效力中超（第一级别） */
  if(st>=5 && G.clubTier===1) add('star5');
  if(G.clubTier===1) add('big_club');
  if(G.careerStats.apps>=100) add('career_100');
  /* 球王附体：生涯 100 球 + 100 助攻 */
  if(G.careerStats.goals>=100 && G.careerStats.assists>=100) add('career_50');
  /* 传奇退役：S 级评价持续超过 5 个赛季 */
  if(G.retired && (G.sSeasons>=5||G.legacy&&G.legacy.sSeasons>=5)) add('legend');
  return unlocked;
}

function repLabel(rep){
  if(rep>=90) return '世界巨星';
  if(rep>=75) return '欧洲知名';
  if(rep>=55) return '国内球星';
  if(rep>=35) return '小有名气';
  if(rep>=15) return '初出茅庐';
  return '无名小卒';
}

/* ============================================================
   存档：5 个栏位 + 退出自动保存 + 旧档迁移
   ============================================================ */
const SAVE_PREFIX='football_life_slot_';
const LEGACY_SAVE_KEY='football_life_save_v1';
const SAVE_SLOTS=5;

function slotKey(i){ return SAVE_PREFIX+i; }

function saveGame(slot){
  if(!G) return false;
  const s=(typeof slot==='number')?slot:G.saveSlot;
  if(s==null||s<1||s>SAVE_SLOTS) return false;
  G.saveSlot=s;
  G.savedAt=Date.now();
  try{ localStorage.setItem(slotKey(s), JSON.stringify(G)); return true; }catch(e){ return false; }
}
function loadGame(slot){
  try{
    const raw=localStorage.getItem(slotKey(slot));
    if(!raw) return false;
    G=migrateSave(JSON.parse(raw));
    G.saveSlot=slot;
    return true;
  }catch(e){ return false; }
}
function slotInfo(i){
  try{
    const raw=localStorage.getItem(slotKey(i));
    if(!raw) return {idx:i,empty:true};
    const S=JSON.parse(raw);
    const tier=(typeof S.clubTier==='number'&&S.clubTier>=1&&S.clubTier<=3)?S.clubTier:3;
    const idx=(typeof S.clubIdx==='number'&&S.clubIdx>=0&&S.clubIdx<=7)?S.clubIdx:0;
    return {
      idx:i, empty:false,
      name:S.name||'—', position:S.position||'—',
      season:S.season||1, age:S.age||16,
      club:clubName(tier,idx),
      tier, retired:!!S.retired, savedAt:S.savedAt||0
    };
  }catch(e){ return {idx:i,empty:true}; }
}
function listSlots(){
  const a=[];
  for(let i=1;i<=SAVE_SLOTS;i++) a.push(slotInfo(i));
  return a;
}
function emptySlot(){
  for(let i=1;i<=SAVE_SLOTS;i++){
    try{ if(!localStorage.getItem(slotKey(i))) return i; }catch(e){}
  }
  return null;
}
function hasSave(){
  try{
    for(let i=1;i<=SAVE_SLOTS;i++) if(localStorage.getItem(slotKey(i))) return true;
    if(localStorage.getItem(LEGACY_SAVE_KEY)) return true;
  }catch(e){}
  return false;
}
/* 旧单档 → 槽 1 */
function importLegacySave(){
  try{
    const raw=localStorage.getItem(LEGACY_SAVE_KEY);
    if(!raw) return;
    if(!localStorage.getItem(slotKey(1))) localStorage.setItem(slotKey(1),raw);
    localStorage.removeItem(LEGACY_SAVE_KEY);
  }catch(e){}
}

/* 旧键 → 新键（属性体系第 4 版：身体4/技术4/精神4）
   老档里没有的属性用近义键补，缺失则按 5 兜底 */
const ATTR_KEY_MAP={
  attack:'finishing', finishing:'finishing', defense:'strength', physical:'strength',
  heading:'jumping', diving:'reflexes', command:'command', communication:'command',
  positioning:'positioning', offball:'offball', dribbling:'technique', technique:'technique',
  passing:'passing', crossing:'passing', vision:'vision', decisions:'decisions',
  composure:'composure', pace:'pace', acceleration:'pace', stamina:'stamina',
  reflexes:'reflexes', handling:'handling', aerial:'jumping', kicking:'kicking',
  setpiece:'setpiece', jumping:'jumping', strength:'strength'
};
function migrateSave(S){
  if(!S) return S;
  const wasOldSchema=(S.attrVersion||0)<4;
  if(!S.attr) S.attr={};
  if(POSITIONS.indexOf(S.position)<0) S.position='中场';

  /* 属性值域若还是 20~99 制，先压回 1~20 */
  const vals=Object.values(S.attr).map(Number).filter(v=>!isNaN(v));
  if(vals.length && Math.max.apply(null,vals)>20){
    for(const k in S.attr) S.attr[k]=clamp(Math.round(S.attr[k]/5),1,20);
  }

  /* v4：按新属性表重建（把旧键重映射到三线属性） */
  if(!S.attrVersion || S.attrVersion<4){
    const old=S.attr;
    const val=k=>{
      if(typeof old[k]==='number') return old[k];
      for(const ok in ATTR_KEY_MAP){
        if(ATTR_KEY_MAP[ok]===k && typeof old[ok]==='number') return old[ok];
      }
      return 6;
    };
    const rebuilt={};
    (ATTRS_BY_POS[S.position]||[]).forEach(k=>{
      const v=val(k);
      rebuilt[k]=clamp(Math.round(v),1,20);
    });
    S.attr=rebuilt;
    S.xp={};
    (ATTRS_BY_POS[S.position]||[]).forEach(k=>{ S.xp[k]=0; });
    /* 潜力换算：老 PA 是 0~200 的 CA 口径 → 新 PA = 属性上限 × 15 */
    const oldPot=Number(S.potential)||0;
    let capAttr;
    if(oldPot>20) capAttr=Math.round(oldPot/200*20);      /* CA 口径 */
    else capAttr=Math.round(oldPot)||14;                   /* 属性口径 */
    capAttr=clamp(capAttr+1,10,18);
    S.potential=clamp(capAttr*15,150,CA_CEIL);
    S.attrVersion=4;
  }

  if(!S.xp) S.xp={};
  if(typeof S.perfAvg!=='number') S.perfAvg=0;
  const keys=ATTRS_BY_POS[S.position];
  keys.forEach(k=>{
    if(typeof S.attr[k]!=='number') S.attr[k]=6;
    S.attr[k]=clamp(Math.round(S.attr[k]),1,20);
    if(typeof S.xp[k]!=='number') S.xp[k]=0;
  });
  for(const k in S.attr) if(keys.indexOf(k)<0) delete S.attr[k];
  for(const k in S.xp) if(keys.indexOf(k)<0) delete S.xp[k];

  if(typeof S.potential!=='number' || !S.potential || S.potential<=20)
    S.potential=clamp(Math.round(Math.max.apply(null,keys.map(k=>S.attr[k]))+2)*15,150,CA_CEIL);
  if(typeof S.roundTrained!=='number') S.roundTrained=-1;
  if(!Array.isArray(S.matchLog)) S.matchLog=[];
  if(!S.seasonStats) S.seasonStats={apps:0,goals:0,assists:0,ratings:[],motm:0,impact:0};
  if(!S.careerStats) S.careerStats={apps:0,goals:0,assists:0,cleanSheets:0,motm:0,ratings:[],seasons:0};
  if(!Array.isArray(S.careerStats.ratings)) S.careerStats.ratings=[];

  /* 移除已废弃字段：伤病 / 士气 / 状态 / 训练强度 */
  ['morale','trainInt','form','injuredWeeks','injuryWeeks','injuryName','injuryLevel','injuryRisk','matchInjury']
    .forEach(k=>{ delete S[k]; });

  /* 训练选择：新版是「方向_性质」 */
  if(typeof S.trainLine!=='string') S.trainLine='tech';
  if(typeof S.trainNature!=='string') S.trainNature='basic';
  if(typeof S.trainDays!=='number') S.trainDays=3;
  S.trainDays=clamp(Math.round(S.trainDays),0,WEEK_DAYS);

  if(typeof S.seasonMeanMul!=='number') S.seasonMeanMul=1;
  if(typeof S.clubTier!=='number'||S.clubTier<1) S.clubTier=3;
  if(S.clubTier>3) S.clubTier=3;
  if(typeof S.clubIdx!=='number'||S.clubIdx<0||S.clubIdx>7) S.clubIdx=0;

  /* 体能：旧档存的是 0~100 的百分比，新档存点数 */
  const maxFit=fitCap(S.attr.stamina);
  if(typeof S.fitness!=='number'||!isFinite(S.fitness)) S.fitness=maxFit;
  else if(wasOldSchema) S.fitness=clamp(Math.round(S.fitness/100*maxFit),0,maxFit);
  S.fitness=clamp(S.fitness,0,maxFit);

  /* 定位：旧档的 rotate 已废弃 */
  const roleOrder=['fringe','squad','starter','key'];
  if(roleOrder.indexOf(S.roleId)<0) S.roleId=coachRecommend(S);
  if(typeof S.coachCycle!=='number') S.coachCycle=-1;
  if(!('coach' in S)) S.coach=null;
  /* 训练安排 / 月报（v1129.2 起） */
  if(!('trainPlan' in S)) S.trainPlan=null;
  if(typeof S.planRound!=='number') S.planRound=-1;
  if(!('month' in S)) S.month=null;
  if(!('pendingReport' in S)) S.pendingReport=null;
  if(!S.trainPlan){
    S.trainPlan={line:S.trainLine||'tech',nature:S.trainNature||'basic',
      days:(typeof S.trainDays==='number'?S.trainDays:3),picks:[]};
  }
  return S;
}
