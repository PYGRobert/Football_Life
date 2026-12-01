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

/* 升一级所需经验：按「离上限的进度」定价，而不是按绝对等级。
   见 data.js 的 XP_LV_BASE 注释 —— 这是三条训练线能公平的核心。 */
function xpNeed(k, level, capOverride){
  const cap=(typeof capOverride==='number')?capOverride:paAttrCap();
  const span=Math.max(1,cap-1);
  const t=Math.max(0,Math.min(1,(level-1)/span));    /* 进度 0~1 */
  const mul=ATTR_XP_BASE[k]||1;
  return Math.max(1,Math.round(XP_LV_BASE*mul*(1+Math.pow(t,XP_CURVE_P)*XP_CURVE_AMP)));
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

/* 年龄系数：16 岁起步、23~25 岁成熟、26~29 岁仍能小幅提升、30 岁起下滑。
   v1132 重做。旧曲线 24 岁 0.35 / 26 岁 0.15 / 28 岁 -0.15，成长在 24 岁就基本
   停住，实测生涯 CA 峰值只有 186（英冠 3.5★），然后 28 岁开始倒退 ——
   距离「26~28 岁摸到英超 5★（CA 229）」差 43 点，玩家的高潜力（PA 255）
   完全是摆设，也永远走不到「成熟期争冠」。
   新曲线把下滑推迟到 29 岁，并让 24~28 岁保持 0.18~0.42 的持续成长：
   这条尾巴正是「从英冠爬到英超」需要的那 40 多点。 */
/* 年龄系数：只作用于训练，不作用于比赛。
   16 岁练得最凶、26~28 岁还能小步提升、30 岁开始退化。
   设计意图：年轻时训练是主要成长手段；年龄大了训练几乎无效，
   想继续变强只能靠高水平比赛的积累（见 matchGrowth）。 */
function ageFactor(age){
  if(age<=18) return 1.35;
  if(age<=21) return 1.05;
  if(age<=23) return 0.72;
  if(age<=25) return 0.38;
  if(age<=28) return 0.12;   /* 成熟期：训练基本无效，靠比赛 */
  if(age<=30) return -0.10;  // 负值 = 退化
  return -0.30;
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
/* v1134：星级映射的参数经过逆向校准，最终定为 spread=30 / ratio=0.96。

   关键约束不是「谁的尺子好看」，而是下面这三条必须同时成立：
     ① 目标：刚从英冠升上英超时是 3★ 左右（甚至 2.5★），需要沉淀 1~2 季
     ② 目标：26~28 岁能在英超打到 5★
     ③ 数学事实：五星制里 3★→5★ 跨 0.40 分位（z 差 1.81），
        所以 CA 跨度 = 1.81 × spread。而「2 个赛季的成长量」实测约 30~35 CA。

   于是 spread 只能取 30 附近（1.81×30 ≈ 54，再叠加后面的比赛成长才够）。
   旧值 42 会让 3★→5★ 跨 76 CA，等于「要踢 4 个赛季」——事实也是
   旧版玩家到英超就已经 4.2★，却永远摸不到 5★，两头都不对。

   ratio=0.96：星级基准略低于联赛均值。3★ 落在「略低于联赛平均」，
   符合「刚升级的球员还打不上主力」的直觉；5★=228 在属性天花板 285 内可达。

   跨级掉星效果（同样 CA 208）：
     英冠 5★（197 门槛）→ 英超 3.5★（201 门槛）—— 掉 1.5 星，
   这就是「英冠杀疯了，来英超先坐板凳」的数值来源。 */
const PLAYER_SPREAD_CA=30;
const STAR_BASE_RATIO=0.96;

function caPercentile(ca,tier){
  const base=leagueCAMean(tier)*STAR_BASE_RATIO;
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
   每级别 20 队按 CA 在本联赛的排名分 4 档：
   争冠集团(4) / 中上游(5) / 保级无忧(7) / 力争保级(4)
   角色四档（教练沟通确定）→ 决定出场计划：
   · 核心球员：队内核心，几乎每场首发
   · 常规先发：稳定 11 人之一
   · 有用一员：替补深度，固定时间登场
   · 边缘球员：通常坐满替补席
   ============================================================ */
/* 档位定义：name = 档位名；basePos = 该档在 20 队里的预期排名（球迷预期用）
   具体分档由 CA 在本联赛的排名决定：前 4 / 5~8 / 9~15 / 16~19 */
const TEAM_BANDS=[
  {id:'title',   name:'争冠集团', basePos:2,  spread:1.5},
  {id:'upper',   name:'中上游',   basePos:6,  spread:2},
  {id:'safe',    name:'保级无忧', basePos:12, spread:2},
  {id:'releg',   name:'力争保级', basePos:18, spread:2.5}
];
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
   · 申请核心球员需要硬门槛：上一周期均分 ≥6.5；表现挣扎时只能接受推荐
   · 核心球员连续 5 场低于 6.5 会被自动降回常规先发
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
   v1134：门槛整体上调（与 offerRole 同口径），让「刚到队」先拿轮换位。
   ≥4.2★ 核心球员 / ≥3.5★ 常规先发 / ≥2.2★ 有用一员 / 否则边缘球员
   设计意图：3★ 是「联赛平均水平」，平均水平的球员在队里本就该是替补轮换，
   靠表现（周期均分 6.5+ 可申请上一档）挣到主力位置 —— 这就是「沉淀期」。 */
/* 假设球员在某支球队时的定位（用于「归队/转会」的承诺文案） */
function roleAtClub(g, tier, idx){
  const saveT=g.clubTier, saveI=g.clubIdx;
  g.clubTier=tier; g.clubIdx=idx;
  const r=coachRecommend(g);
  g.clubTier=saveT; g.clubIdx=saveI;
  return r;
}

/* 本周期场均评分的唯一取数口径。
   v1201.3：原先 coachRecommend 用 perfAvgOf 兜底、coachOptions 用 0 兜底，
   两处不一致 —— 会出现「推荐是核心球员、但那个选项被锁成灰色」的自相矛盾界面。
   现在统一：有本周期评分就取本周期，没有就退回生涯近期均分。 */
function cycleAvgOf(g_){
  const g=g_||G;
  const rr=Array.isArray(g.cycleRatings)?g.cycleRatings:[];
  return rr.length?rr.reduce((a,b)=>a+b,0)/rr.length:perfAvgOf(g);
}
/* 核心球员的门槛（申请 / 保位共用一个数） */
const KEY_ROLE_MIN_AVG=6.5;

function coachRecommend(G_){
  const g=G_||G;
  const st=caStars(calcCA(g),g.clubTier);
  const band=TIER_BAND_MAP[g.clubTier][g.clubIdx];
  const bandReq={title:0.5, upper:0.25, safe:0, releg:-0.25}[band]||0;
  const s=st-bandReq;
  let roleId;
  if(s>=4.2) roleId='key';
  else if(s>=3.5) roleId='starter';
  else if(s>=2.2) roleId='squad';
  else roleId='fringe';

  /* v1201.3：保住已经拿到手的定位 —— 这是「沉淀」的另一半。
     旧实现每次刷新只按「当前星级」重算，于是玩家靠表现挣到核心球员之后，
     下一周期教练的推荐又退回常规先发（星级没变，推荐就不变）。
     玩家的感受是「我明明已经是核心、场均也达标，教练怎么还让我打常规先发」——
     推荐位和现实身份打架。
     现在的规则分两段：
       · 已经是核心球员，且周期均分 ≥6.5（与申请门槛同口径）
         → 推荐就维持核心球员，不再往回掉
       · 已经是核心球员但表现未达标 → 允许回落到能力对应的档位
         （「连续 5 场低于 6.5 自动降级」是另一条独立通道，这里只管推荐口）
     转会/换队时由调用方置 g.coachRoleStale=true，强制按能力重算。 */
  if(g.roleId==='key' && !g.coachRoleStale && roleId!=='key'
     && cycleAvgOf(g)>=KEY_ROLE_MIN_AVG){
    roleId='key';
  }

  /* 首季承诺：出身的设定就是开档定位，不被能力算法覆盖
     · 家乡 / 青训：常规先发（能力刚好够用，所以是「即战力」）
     · 天才：常规先发（升定位走表现门槛——周期均分 6.5+ 可申请核心球员，
       这比「开局就是核心」更有成长感） */
  if(g.season<=1){
    if(g.origin==='genius') return 'starter';
    if(g.origin==='hometown'||g.origin==='youth') return 'starter';
    if(roleId==='key') roleId='starter';
    if(roleId==='fringe') roleId='squad';
  }
  return roleId;
}
/* 玩家可争取的上限：只看近期表现，不再看精神属性。
   周期均分 ≥6.5 → 可以申请核心球员；表现差（<6.0）则连保底上调都收紧 */
function coachPatience(G_){
  const g=G_||G;
  const ratings=Array.isArray(g.cycleRatings)?g.cycleRatings:[];
  if(!ratings.length) return perfAvgOf(g)>=6.9?1:0;
  const avg=ratings.reduce((a,b)=>a+b,0)/ratings.length;
  if(avg>=KEY_ROLE_MIN_AVG) return 2;  /* 周期均分 6.5+：最多可申请到核心球员 */
  if(avg>=6.0) return 1;               /* 表现尚可：可上调一档 */
  return 0;                            /* 表现挣扎：只推荐档位 */
}
/* 可选定位列表：推荐档位 + 表现允许的上调空间。
   特别规则：常规先发 → 核心球员 需要本周期均分 ≥6.5（hard gate） */
function coachOptions(G_){
  const g=G_||G;
  const rec=coachRecommend(g);
  const ri=ROLE_ORDER.indexOf(rec);
  const up=1+coachPatience(g);
  /* v1201.3：与 coachRecommend 统一取数口径（原先这里用 0 兜底，
     coachRecommend 用 perfAvgOf 兜底 → 会出现「推荐核心球员但选项被锁」）。
     keyOk 用一个布尔量而不是散落的数字比较，保证推荐与锁定永远不打架：
     只要推荐位是核心球员，核心球员选项就必须可选。 */
  const cycleAvg=cycleAvgOf(g);
  const keyOk=(rec==='key')||(cycleAvg>=KEY_ROLE_MIN_AVG);
  const out=[];
  for(let i=0;i<ROLE_ORDER.length;i++){
    const id=ROLE_ORDER[i];
    /* 锁定条件：超出表现允许范围；或目标是核心球员而均分不足 6.5 */
    let locked=i>ri+up;
    if(id==='key' && !keyOk) locked=true;
    /* tag 按情况给出真实理由 */
    let tag;
    if(id===rec) tag='教练建议';
    else if(locked){
      if(id==='key' && !keyOk) tag='需周期均分 6.5+';
      else tag='表现未获认可';
    }
    else if(id==='key') tag=(g.roleId==='key')?'已是你目前的定位':'均分达标 · 可申请';
    else tag=i>ri?'可申请':'可下调';
    out.push({id, name:ROLE_PLAN[id].name, brief:ROLE_PLAN[id].brief,
      recommended:id===rec, locked, tag});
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
  /* CA 权重 = 位置基准 × 角色偏置（开档角色决定「吃饭属性」更重） */
  const w=roleWeights(position, skel.fieldRoleId||null);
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

  /* 位置定位强约束：球员的属性形状必须匹配位置的职能模板。
     按模板给「位置必要属性」一个不低于均值的水位线，「无关属性」压到均值以下：
     · 前锋模板：射门/无球跑动 ≥ 均值，头球型看角色；传球允许低
     · 中场模板：传球/耐力 ≥ 均值，射门允许低
     · 后卫模板（含边后卫）：抢断/防守站位/力量 ≥ 均值，射门允许低
     这样「18 岁中后卫射门 12 传球 5 抢断 7」这种错位形状不会再出现。 */
  const tpl=POS_TEMPLATE[position]||'中场';
  const MUST={
    前锋:['finishing','offball'],
    边锋:['dribbling','pace'],
    中场:['passing','stamina'],
    后卫:['tackling','positioning'],
    边后卫:['tackling','stamina']
  }[tpl]||[];
  const WEAK={
    前锋:['tackling'],
    边锋:['tackling'],
    中场:[],
    后卫:['finishing'],
    边后卫:['finishing']
  }[tpl]||[];
  MUST.forEach(k=>{
    if(attr[k]!=null && attr[k]<vAvg) attr[k]=vAvg*(1+rnd()*0.10);
  });
  WEAK.forEach(k=>{
    if(attr[k]!=null && attr[k]>vAvg*0.85) attr[k]=vAvg*(0.62+rnd()*0.20);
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

function newGame(name, pos, originId, traitId, fieldRoleId, spTaskId){
  const position=pos&&ATTRS_BY_POS[pos]?pos:pick(POSITIONS);
  const origin=ORIGIN_OPTIONS.find(o=>o.id===originId)||ORIGIN_OPTIONS[0];
  const attr={}, xp={};
  ATTRS_BY_POS[position].forEach(k=>{ xp[k]=0; });

  /* 按出身目标 CA 与位置权重生成属性（权重 = 位置基准 × 角色偏置） */
  const fieldRole=(ROLES_BY_POS[position]||[]).find(r=>r.id===fieldRoleId)||null;
  const genAttr=genAttrByCA({position,origin:origin.id,trait:traitId||null,fieldRoleId:fieldRole?fieldRole.id:null});
  ATTRS_BY_POS[position].forEach(k=>{ attr[k]=genAttr[k]; });

  /* 青训的母队只随机一次：parentClub 与 onLoan 必须是同一支球队 */
  const youthParent=origin.id==='youth'?{tier:2, idx:ri(0,5)}:null;

  G={
    seed:Date.now(),
    name: name||pick(FIRST_NAMES)+pick(GIVEN_NAMES),
    position,
    fieldRoleId:fieldRole?fieldRole.id:null,   /* 场上角色（开档选定、固定） */
    spTask:(SETPIECE_TASKS.find(t=>t.id===spTaskId)||SETPIECE_TASKS[2]).id,  /* 定位球任务 */
    duty:origin.name,               /* duty 字段改存出身名（兼容存档展示） */
    origin:origin.id,
    trait:traitId||null,
    age:origin.id==='hometown'?20:origin.id==='genius'?16:18,
    season:1,
    attr, xp,
    attrVersion:5,
    potential:0,
    attrVersionCur:5,
    rep:origin.id==='hometown'?1:2,
    perfAvg:0,
    fitness:0,                       /* 开局在下面按容量置满 */
    seasonMeanMul:1,
    clubIdx: 0, clubTier:origin.tier, clubName:null,
    /* 家乡：第 3 级下游球队（承诺首发才合理）
       青训：母队在第 2 级，首季租借到第 4 级
       天才：第 5 级弱旅，首季常规先发（升核心走表现门槛） */
    ...(origin.id==='hometown'?{clubIdx:ri(12,19)}
      :origin.id==='youth'?{clubIdx:ri(4,9)}
      :{clubIdx:ri(10,19)}),
    parentClub:youthParent,
    /* 青训开局就在第 4 级打主力，注册权属于母队 */
    onLoan:youthParent?{tier:youthParent.tier, idx:youthParent.idx}:null,
    contractYears:2,
    salary:25,
    marketValue:60,
    roleId:null, rolePrev:null,
    idleWeeks:0,    seasonStats:{apps:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0},
    careerStats:{apps:0,goals:0,assists:0,cleanSheets:0,motm:0,ratings:[],seasons:0},
    trophies:[],
    achievements:{},
    eventsLog:[],
    history:[],
    retired:false,
    offers:[],
    matchLog:[],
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
  /* 潜力（PA）：换算成「单属性上限」（PA/15，封顶 20）。
     v1134：整体放宽一档。
       · 天才 18~20（旧 17~19）：天花板 270~300，能练到单项 20
       · 其余 17~19（旧 16~18）：天花板 255~285
     理由：旧值让天才的 PA 常常只有 255（单项 17），
     连「英超 5★」都要靠运气，更别说「成熟期继续变强」。
     现在天才有一条真实的「练到联赛顶级」的路，
     但终点仍要靠在英超打满几个赛季才够得着（经验曲线尾部极陡）。 */
  const ca=calcCA(G);
  /* 潜力上限不按出身压：家乡球员的瓶颈是「20 岁开局 + 3 个赛季窗口」，
     不是天花板低——给他留一条「少打比赛、多训练」的追分路线。 */
  const capBase=origin.id==='genius'?ri(18,20):ri(17,19);
  G.potential=clamp(capBase*15,Math.round(ca/15)*15+30,CA_CEIL);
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
  /* 体能必须在耐力地板之后再置满：先 fitMax 再抬耐力，
     会让 16 岁天才开局只有 40/70（57%），第一场就被换下。 */
  G.fitness=fitMax(G);

  /* 固定球队身份：之后无论升降级，名字都跟着你走 */
  G.clubName=G.clubName||clubName(G.clubTier,G.clubIdx);
  /* 建立本赛季联赛（20 队 × 38 轮），并初始化玩家所属球队 */
  G.league=createLeague(G.clubTier, G.clubIdx, null, calcCA(G));
  if(G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].name=G.clubName;
  G.roleId=coachRecommend(G);
  initMonth();
  return G;
}



/* 球员的 CA 权重表（位置基准 × 开档角色偏置） */
function weightsOf(g){
  const gg=g||G;
  return roleWeights(gg.position, gg.fieldRoleId||null);
}

/* 三条线各自占多少 CA 权重（tech/mind/body 各一个数，合计 ≈ 50%×3）。
   用途：① 训练线效率 ② 面板上「这条线有多重要」的直接依据。
   注意它和「线内有多少个属性」无关 —— 边锋技术线只有 4 个属性，
   但权重总和可能是全队最高，这就是「吃饭线」。 */
function lineShareOf(g){
  const gg=g||G;
  const w=weightsOf(gg);
  const out={tech:0,mind:0,body:0};
  (ATTRS_BY_POS[gg.position]||[]).forEach(k=>{
    out[ATTR_DOMAIN[k]]=(out[ATTR_DOMAIN[k]]||0)+(w[k]||0);
  });
  return out;
}
/* 训练线的效率系数：主导线 ×1.0，最弱线 ×TRAIN_WEAK_LINE_EFF。
   设计意图是「练什么线」在训练端就有明确反馈，而不是练完 CA 才慢慢显形。
   范围压得很窄（0.72~1.0），弱线依然值得练——只是没那么高效。 */
function trainLineEff(g, line){
  const share=lineShareOf(g);
  const vals=[share.tech,share.mind,share.body];
  const mx=Math.max.apply(null,vals)||1;
  const my=share[line]||0;
  const ratio=mx>0?my/mx:1;                       /* 0~1 */
  return TRAIN_WEAK_LINE_EFF+(1-TRAIN_WEAK_LINE_EFF)*Math.pow(ratio,0.75);
}
/* 综合能力（FM 标准 0~200）：
   CA = Σ(attr/20 × 位置权重) × 200；全 20 属性且权重覆盖满 → 200 */
/* 综合能力（虚量 300）：全 20 属性才 300，实际天花板由 PA 决定（见 CA_CEIL）。
   计算只用于「相对联赛的分位」，界面不直接报数字。 */
function calcCA(G_){
  const g=G_||G;
  const w=weightsOf(g), a=g.attr;
  let s=0; for(const k in w) s+=(a[k]||0)/20*w[k];
  return Math.round(s*300);
}
/* 有效能力：体能不再折算发挥，这里只保留「同 CA 但结构不同」的对比用途 */
function calcEffCA(){
  return calcCA(G);
}
/* 单属性上限：由 PA 换算（PA = 上限属性值 × 15），普通上限 19。
   角色关键属性（权重前五）享受「突破通道」：专精训练可突破到 20，
   这是长板唯一的封顶方式——关键属性是放大器，不是免死金牌。 */
/* 单属性上限：由 PA 换算（PA = 上限属性值 × 15）。
   v1134：上限从 19 放开到 20 —— 单项可以练满。
   角色关键属性（权重前五）本来就享受「突破通道」（专精可到 20），
   现在普通属性也能到 20，只是要靠 PA 顶到 300。
   意义：给「26~28 岁成熟期」留出真正的上限空间，
   让 5★ 之后还能继续变强（哪怕很慢），而不是练到 19 就彻底停板。 */
function paAttrCap(){
  return clamp(Math.round((G.potential||CA_CEIL)/15),6,20);
}
/* 角色关键属性（权重前五）：20 级可期 */
/* 角色属性分级：key = 关键属性（权重前二，绿色），strong = 优势属性（三~五，黄色） */
function keyAttrsOf(g){
  const gg=g||G;
  const w=weightsOf(gg);
  const sorted=Object.keys(w).sort((a,b)=>w[b]-w[a]).slice(0,5);
  return { key:sorted.slice(0,2), strong:sorted.slice(2,5) };
}
/* 兼容旧调用（数组形态，前五合并） */
function keyAttrList(g){
  const ka=keyAttrsOf(g);
  return ka.key.concat(ka.strong);
}
function isKeyAttr(k){
  const list=keyAttrList();
  return list.indexOf(k)>=0;
}
/* 逼近潜力上限时的成长折扣。
   cap  = 潜力换算出的属性上限（paAttrCap），这是真正的「墙」。
   beyond = 是否走突破通道（专精训练）。
   v1134 修正：旧实现里 doTraining 传的是 paAttrCap()+2，
   等于把整条衰减窗口上移 2 级 —— PA 300 的球员在 17~18 级还拿满速 1.00，
   结果专精训练 17 岁就把单项练到 20，潜力与成熟期彻底失去意义。
   现在衰减一律锚定真实上限，突破通道只提供「越界后的缓慢递减」，
   让 20 级成为一条「PA 够格 + 熬到成熟期」才走得完的路。 */
function potMul(k, capOverride, beyond){
  const cap=(typeof capOverride==='number')?capOverride:paAttrCap(), lv=G.attr[k];
  /* 关键属性逼近上限时衰减更慢：这条腿值得练到底 */
  const isKey=isKeyAttr(k);
  if(lv>=cap){
    if(!beyond) return 0.08;
    /* 越界：cap→0.22、cap+1→0.12、cap+2 起≈0.05（等于冻结）。
       PA 300 的球员上限就是 20，走 -1 窗口；
       PA 285 能靠专精磨到 20（约 25 岁）；PA 270 以下基本停在 18~19。 */
    return Math.max(0.05, 0.22*Math.pow(0.55,lv-cap));
  }
  /* 最后一级（cap-1 → cap）是「成熟期才拿到的钱」。
     这一格同时受两道约束：
       · 潜力墙 wall（0.35 关键 / 0.25 普通）—— 决定「有多难」
       · 成熟度闸门 —— 决定「什么时候才够格」
     旧实现两者相乘（0.35×0.90=0.32），均衡路线 19→20 一级要 1428 轮，
     物理上不可能完成，于是「PA 300 也只停在 19」，放开上限等于白放。
     现在改为 wall × (0.55 + 0.45×gate)：
       · 26 岁以上 gate=1 → 系数就是 wall（不打折，与旧设计一致）
       · 18 岁以下 gate≈0.10 → 系数≈0.61×wall（仍然能练，但要慢 1.6 倍）
     既保住「年轻时练不动最后一级」，又不再把均衡路线彻底锁死。 */
  const topGate=(lv>=cap-1)?maturityGate(G.age):1;
  if(lv>=cap-1){
    const wall=isKey?0.35:0.25;
    /* 突破通道（专精）放宽 35%：这是「专项砸一项」的回报，
       但不能放到无限 —— 否则 17 岁就能满级，成熟期失去意义。 */
    const bt=beyond?1.35:1;
    return clamp(wall*(0.55+0.45*topGate)*bt,0.05,0.95);
  }
  if(lv>=cap-3) return isKey?0.70:0.55;
  return 1;
}
/* 成熟度闸门：越接近上限，越需要年龄与比赛积累。
   设计坐标：20 级是「成熟期才拿得到的最后那一格」，
   期望落在 26~28 岁（与「英超 5★ 在 26~28 岁达成」同一条曲线）。
   旧曲线 18 岁 0.08 太狠，均衡路线要拖到 29 岁才练满，
   那时的年龄退化已经吃掉了最后一级，等于白练。 */
function maturityGate(age){
  if(age<=18) return 0.10;
  if(age<=20) return 0.22;
  if(age<=22) return 0.42;
  if(age<=24) return 0.68;
  if(age<=26) return 0.90;
  return 1;
}
/* src：成长来源。'train' = 训练，'match' = 比赛。
   月报要靠它统计「这个月的提升，多少来自训练、多少来自比赛」。

   v1201.3 修正统计口径 —— 从「涨了几级」改成「投了多少经验」。
   旧口径的致命缺陷：比赛成长单场只发约 1 点经验到每个属性，
   而升一级要 40~90 点，于是「本月比赛涨了 0 级」是常态，
   哪怕每场踢满 90 分钟，来源条也会显示 100% 训练。
   但玩家真正想知道的是「这段提升是靠练还是靠踢」，
   而经验值才是那个真实投入量：训练一次投 30 点、比赛一场投 1 点，
   比例就直接反映了「你练了多久 / 你踢了多久」。
   同时保留等级口径（lvBy*）供其他位置使用，两者各算各的。 */
function gainXP(k, amount, breakthrough, src){
  if(!G || amount<=0) return [];
  if(!G.xp) G.xp={};
  if(typeof G.xp[k]!=='number') G.xp[k]=0;
  /* 专精训练可以练到潜力上限之上（最多到 20）。
     v1134：不再限制「只有角色关键属性」——任何属性在专精模式下都能推到 20，
     只是关键属性有 potMul 折扣（逼近上限时衰减更慢），所以练得更顺。
     均衡 / 专项到 paAttrCap 为止；突破级经验需求 ×1.25。 */
  const key=isKeyAttr(k);
  const hardCap=20;
  const cap=breakthrough?hardCap:paAttrCap();

  /* 经验口径：只要真的投进去了就记账，满级被丢弃前也算「投过」——
     满级后经验会归零，但这份投入确实发生过，玩家该看见它。 */
  if(G.month && src){
    const bucket=src==='match'?'xpByMatch':'xpByTrain';
    G.month[bucket]=(G.month[bucket]||0)+amount;
  }

  if(G.attr[k]>=cap){ G.xp[k]=0; return []; }
  G.xp[k]+=amount;
  const ups=[];
  const costMul=breakthrough?1.25:1;
  while(G.attr[k]<cap && G.xp[k]>=xpNeed(k,G.attr[k],cap)*costMul){
    G.xp[k]-=xpNeed(k,G.attr[k],cap)*costMul;
    G.attr[k]++;
    ups.push({k,level:G.attr[k],beyond:G.attr[k]>paAttrCap()});
    /* 等级口径（保留）：这一级是训练练出来的，还是比赛踢出来的 */
    if(G.month && src){
      if(src==='match') G.month.lvByMatch=(G.month.lvByMatch||0)+1;
      else G.month.lvByTrain=(G.month.lvByTrain||0)+1;
    }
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
  const w=weightsOf(g);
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
    const w=weightsOf(G);
    const N=all.length;
    /* 线效率：练「本角色的吃饭线」比练「用不上的线」更快练出等级，
       但差距有限（0.72~1.0），不会让弱线变成死线。
       这是「三线侧重」在训练端的唯一体现，也是玩家能直接感知的差异：
       组织核心练精神一周升 2 级，练身体一周升 1.4 级。 */
    const eff=trainLineEff(G,module.line);
    /* 每项属性拿到相同的经验量：成长速度不因位置权重而失衡，
       CA 的提升则自然按权重体现（高权重属性涨 1 级 = 更多 CA）。 */
    const base=TRAIN_DAY_XP*mul*module.xp*lm*eff*Math.max(0,ageFactor(G.age));
    /* 只练选中的属性：均衡=全线，专项=2 项，专精=1 项。
       每个属性拿到同样的经验量，所以「练得少 = 每项涨得快」。 */
    const breakthrough=(module.nature==='intense');   /* 只有专精能突破上限 */
    /* v1134 修正：折扣必须锚定真实潜力上限 paAttrCap()，
       不能再传 paAttrCap()+2（那等于把潜力墙整体上移 2 级，
       PA 300 的球员 17 岁就能把单项练满 20）。
       突破与否只影响「能不能越过上限」，不影响「多快到上限」。 */
    const capX=paAttrCap();
    /* 溢出：某一项已经练到天花板（potMul 只剩 0.08/0.22）之后，
       这份训练量不会凭空消失，而是折算 30% 转投同一位置的其他属性。
       没有这条，专精就是纯亏 —— 一项练满后每轮经验全废，
       CA 峰值只有 223，而均衡能到 235，玩家只会得出「别练专精」。
       注意：只在「真的满了」那一刻才开始溢出（room 用 1 级窗口）。
       曾经用 3 级窗口，结果是「还没满就提前分流」，等于给所有成长
       额外加了一份经验，整条生涯曲线被推快 2 岁（到队星级 4.1~4.6★）。 */
    const OVERFLOW_RATE=TRAIN_OVERFLOW_RATE;
    target.forEach(k=>{
      if(base<=0) return;
      /* 1 级窗口：attr 距上限还有 1 级以上时 room=1（不溢出） */
      const room=clamp(capX-G.attr[k],0,1);
      const sent=base*potMul(k,capX,breakthrough);
      gainXP(k,sent,breakthrough,'train').forEach(u=>ups.push(u));
      if(room<1){
        /* v1134 关键修正：溢出量按「原始 base」算，不是按扣过 potMul 的 sent 算。
           按 sent 算会出现致命的二次衰减 —— 射门练满 20 时 potMul 只剩 0.22，
           溢出量跟着缩到 1/5，等于 83% 的训练经验直接蒸发。
           这就是「专精明明总经验最高、CA 峰值却最低」的真正原因。
           按 base 算 = 「这一项已经练不动了，这份训练量转投别处」，
           也才对得上现实：练不上去的力气不会消失，会流到别的环节。 */
        const spill=base*OVERFLOW_RATE;
        if(spill>0.5){
          /* 溢给「同一位置里权重 × 剩余空间」最大的那一项。
             不能只按权重排序（会让技术一路吃满、传球停在 10），
             也不能只按等级最低（前锋同线最低的是盯人/抢断，权重≈0）。
             「权重 × 剩余空间」= 这份经验能换来多少 CA，
             等价于「射门练满了就补头球」，既符合直觉也真的变成战斗力。
             范围是整个位置的属性（不只本线）：专精只练一项，
             如果溢出也只在本线内流转，精神线与身体线会永远停在 12，
             这就是专精 CA 峰值垫底的根本原因。 */
          const posAll=ATTRS_BY_POS[G.position]||[];
          const recv=posAll.filter(x=>x!==k && G.attr[x]<capX)
            .sort((a,b)=>{
              const va=(w[a]||0)*(capX-G.attr[a]);
              const vb=(w[b]||0)*(capX-G.attr[b]);
              return vb-va;
            })[0];
          if(recv) gainXP(recv,spill*potMul(recv,capX,breakthrough),breakthrough,'train')
            .forEach(u=>ups.push(u));
        }
      }
    });
    /* 24 岁后：强化训练可以把同线低权重属性的点数转移到重点属性上。
       上限仍是真实潜力上限——重分配是「挪点」，不是「造点」，
       不能靠着它绕过潜力墙去够 20 级。 */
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
  if(!G_.league) G_.league=createLeague(G_.clubTier, G_.clubIdx, null, calcCA(G_));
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
  /* 传入权重时按权重算（射门以 finishing 为主），否则等权。
     v1132：关键点总数从 16 降到 10 之后，单个点的分量必须提高，
     否则赛季进球会掉到 6 球（实测 CA185 打英超只有 0.15 球/场）。
     基准 0.19 → 0.26、斜率 0.022 → 0.026：
     中游前锋回到 0.3~0.35 球/场（12~14 球/季），
     顶级前锋（属性 17~18）能到 0.6+ 球/场（25 球左右），
     与「25 球算大杀四方」的标尺对齐。 */
  const w = weights || null;
  let v=0, sum=0;
  keys_.forEach((k,i)=>{
    const wt = w ? (w[i]!=null?w[i]:1) : 1;
    v += (G.attr[k]||0) * wt;
    sum += wt;
  });
  const mean = sum ? v/sum : 10;
  return clamp(0.26+(mean-8)*0.026,0.09,0.56);
}

/* ---------- 单场仿真 ----------
   出场完全由定位决定（不再掷骰）：
   · 核心球员：首发，只有体能跌破 30% 才被换下，评分再差也不换
   · 常规先发：首发，体能跌破 50% 或连续 3 个关键点低于 6.0 换下
   · 有用一员：第 46 分钟替补登场，连续 2 个关键点低于 6.0 换下
   · 边缘球员：不登场
   每个关键点先判断「是否关键处理」（精神线决定比例）：
   关键处理走 big 事件池（进球/助攻/扑救），普通处理走 ordinary 池。 */
function simMatch(G_, opp, isHome, tactic, h1Seed){
  /* 半场战术（只作用于下半场）：
     · tempo    加快节奏：事件 +20%、成功率 ×0.90、体能消耗 +25%
     · cautious 保持耐心：事件 −20%、成功率 ×1.10、体能消耗 −25%
     h1Seed：续场种子——上半场已由战术版播放，切换后从半场状态直接续踢 */
  const tac=tactic==='tempo'?'tempo':tactic==='cautious'?'cautious':'normal';
  /* 事件数量倍率（+20% / −20%）：作用于关键镜头率与事件池总量 */
  const TAC_EV  = tac==='tempo'?1.20  : tac==='cautious'?0.80 : 1;
  /* 事件分布偏置：加快节奏偏进攻/策应，保持耐心偏防守/定位球
     （两组倍率围绕 1 平衡，总量变化仍由 TAC_EV 主导） */
  const TAC_DIR_A = tac==='tempo'?1.35 : tac==='cautious'?0.70 : 1;   /* 进攻策应类 */
  const TAC_DIR_D = tac==='tempo'?0.70 : tac==='cautious'?1.35 : 1;   /* 防守定位球类 */
  /* 战术对体能与成功率的倍率（统一从 data.js 的 TAC_*_RATE 取） */
  const TAC_SUCC = TAC_SUCC_RATE[tac] || 1;
  const TAC_COST = TAC_COST_RATE[tac] || 1;
  const plan=appearancePlan(G_);
  const tier=G_.clubTier;
  const costPerMin=matchCostPt(tier)/90;      /* 每分钟消耗点数 */
  const maxFit=fitMax(G_);
  const fitBefore=G_.fitness;
  const keys=ATTRS_BY_POS[G_.position]||ATTRS_BY_POS['中场'];
  const w=weightsOf(G_);
  let effCA=0; for(const k in w) effCA+=(G_.attr[k]||0)/20*w[k];
  effCA=Math.round(effCA*300);

  const rawCA=calcCA(G_);
  /* 双方强度：直接取联赛表里的 atk/def（与 league.js 的 CA→攻防同一套）。
     旧实现只看「自己的档位 + 级别」，对手是谁完全不影响比分；oppBase 还
     随级别递减（tier1 1.33 → tier5 0.29），导致英乙/全国联赛场均 90+ 分。
     现在玩家这 38 场和其余 19 队使用同一个 leagueMatchLambda。 */
  let myAtk=1, myDef=1, myStyle='balanced';
  let oppAtk=1, oppDef=1, oppStyle='balanced';
  if(G_ && G_.league && G_.league.teams){
    const me=G_.league.teams.find(x=>x.idx===G_.clubIdx);
    const op=G_.league.teams.find(x=>x.name===opp);
    if(me){ myAtk=me.atk||1; myDef=me.def||1; myStyle=me.style||'balanced'; }
    if(op){ oppAtk=op.atk||1; oppDef=op.def||1; oppStyle=op.style||'balanced'; }
  }
  /* 难度系数：对强防守，处理球的成功率下降；对弱防守上升 */
  const oppFactor=clamp(1-(1-oppDef)*0.55,0.70,1.22);

  /* 防守综合能力：只作为「个人对球队失球」的修正，平均值 = 1.0 */
  const defNeed=POS_DEF_NEED[G_.position]||POS_DEF_NEED['中场'];
  let defEff=0, defLm=0, defW=0;
  for(const k in defNeed){
    defEff+=(G_.attr[k]||0)*defNeed[k];
    defLm+=leagueMean(k,tier)*defNeed[k];
    defW+=defNeed[k];
  }
  defEff=defW?defEff/defW:10; defLm=defW?defLm/defW:10;
  const defFactor=clamp(1.0-(defEff-defLm)*0.045,0.55,1.5);
  /* 主客场期望进球：强队打弱队的差距由 atk/def 指数体现，档位只用于文案 */
  const homeSide=isHome?{atk:myAtk,def:myDef,style:myStyle}:{atk:oppAtk,def:oppDef,style:oppStyle};
  const awaySide=isHome?{atk:oppAtk,def:oppDef,style:oppStyle}:{atk:myAtk,def:myDef,style:myStyle};
  const lam=leagueMatchLambda(homeSide,awaySide);
  const teamXG=clamp(isHome?lam.h:lam.a,0.45,3.6);
  /* 不登场的球员不该用自己的防守属性影响比分：场上是另外 11 个人 */
  const oppXG=clamp((isHome?lam.a:lam.h)*(plan.roleId==='fringe'?1:defFactor),0.45,3.6);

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
     先排出全场的关键点（上下半场各 8 个），再据此决定出场时机：
     · 首发：全部参与
     · 有用一员：下半场第 1~3 个关键节点随机一个登场（不是固定位置）
     这样「替补登场」和「换人」用的是同一套时间轴，不会出现 40 分钟上场这种矛盾 */
  /* 关键点数量全级别统一：默认 8 / 加快节奏 10 / 保持耐心 6 */
  const nodesPerHalf=KEY_NODES_BY_TIER[tier]||8;
  /* 上半场关键点：续场版直接复用战术版（播放过的时间轴不能变） */
  const setA=h1Seed?new Set(h1Seed.h1KeyTimes):(()=>{const s=new Set(); while(s.size<nodesPerHalf) s.add(ri(4,44)); return s;})();
  /* ---- 下半场关键点：必须排在「你真正还在场上的那段时间」里 ----
     旧实现把点撒在 47~89 分钟，但体能换人通常发生在 62~73 分钟，后半段的点
     因为 subbed 被 continue 全部作废——实测「加快节奏」设了 10 个点最终只播出
     3.4 个，比「保持现状」的 3.9 个还少：玩家选「压上去」反而看到更少的镜头，
     事件 +20% 的收益被「更早被换下」完全吃掉，成了纯亏损的死选项。
     现在先按体能推算离场时间，把点均分在 [46, 预计离场] 这个窗口里，
     数量才真的等于 TAC_NODES：加快节奏=更多更密的镜头，保持耐心=更少更精的镜头。 */
  const nodesH2=clamp(TAC_NODES[tac]||nodesPerHalf,2,12);
  const fitAt45=fitBefore-45*costPerMin;             /* 半场时的剩余体能点数
                                                         （战术只在 45 分钟后加倍消耗） */
  let stayEnd=90;                                    /* 预计还能踢到第几分钟 */
  if(!benchOn && plan.subByFit){
    const limit=plan.subByFit/100*maxFit;            /* 换人门槛（体能点数） */
    const left=(fitAt45-limit)/(costPerMin*TAC_COST);/* 还能撑多少分钟 */
    /* 下限 62（= FIT_SUB_EARLIEST + 2）：体能换人最早在 60' 发生，
       所以「最早离场」就是 62 上下；窗口再短点会挤成一坨。 */
    stayEnd=clamp(45+left,62,90);
  }
  /* ---- 关键点数量按「实际在场时长」缩放（v1134）----
     旧实现：上半场固定 5 个、下半场固定 5 个，与你能不能踢满毫无关系。
     实测耐力 6（62 分钟被换下）拿到 9.98 个关键点，
     耐力 17（踢满 87 分钟）只有 9.74 个 —— 身体的唯一优势（踢更久）
     在数值上完全无法兑现，身体线因此成了纯劣势。
     现在：下半场点数 = 基准点数 × (你的在场分钟 / 45)，
     踢满 90 分钟的人拿到 2 倍于「60 分钟被换下」的镜头。 */
  const h2Minutes=clamp(stayEnd-45,8,45);
  const nodeScale=clamp(h2Minutes/45,0.30,1.15);
  const nodesH2Scaled=Math.max(2,Math.round(nodesH2*nodeScale));
  const setB=new Set();
  if(nodesH2Scaled>0){
    const winStart=46;
    /* 窗口末端再留 4 分钟的余量：换人发生在「体能刚好见底」那一刻，
       点和换人有随机抖动，必须让点在换人之前排完，否则又会出现
       「设了 10 个只播 8 个」。 */
    const winEnd=Math.max(winStart+nodesH2Scaled-1,stayEnd-3);
    const gap=(winEnd-winStart)/Math.max(1,nodesH2Scaled-1);
    for(let i=0;i<nodesH2Scaled;i++){
      const base=nodesH2Scaled===1?winStart:winStart+gap*i;
      const m=Math.round(base+(rnd()-0.5)*Math.max(2,gap*0.4));
      setB.add(clamp(m,winStart,89));
    }
    /* 抖动撞车时补点，保证数量不缩水 */
    let probe=winStart;
    while(setB.size<nodesH2Scaled && probe<=89){ setB.add(probe); probe++; }
  }
  const allKeyTimes=[...Array.from(setA),...Array.from(setB)].sort((a,b)=>a-b);
  let startMin=0, keyTimes=allKeyTimes;
  if(benchOn){
    const enterAfter=plan.from||45;
    /* 登场节点：下半场第 1~3 个关键点随机选一个（不能早于 enterAfter） */
    const candidates=allKeyTimes.filter(m=>m>=enterAfter).slice(0,3);
    if(candidates.length){
      startMin=candidates[ri(0,candidates.length-1)];
    }else{
      startMin=Math.max(46,enterAfter+1);
    }
    keyTimes=allKeyTimes.filter(m=>m>=startMin);
    if(!keyTimes.length){ startMin=Math.max(46,enterAfter); keyTimes=[startMin]; }
  }
  const bgFrom=2;   /* 比分是整场的，替补没登场时发生的进球也要播 */
  /* 背景进球（不经过你的关键点）占比提高：让比分在「你没上场」的时段也会动，
     而不是所有进球都挤在你出场的那几十分钟里。 */
  /* 背景进球占「球队期望进球」的七成左右，剩下三成由你自己的关键点制造，
     这样比分既会因为你而变，也不会全挤在你出场的那几十分钟。 */
  /* free 版：上半场已由战术版播放过，时间线只保留 46' 以后的事件——
     上半场的进球/关键点绝不能再算一遍（否则比分带幽灵进球、事件凭空出现） */
  const tlFrom=h1Seed?46:1;
  let teamBg=poisson(clamp(teamXG*0.86,0.05,2.8));
  let oppBg=poisson(clamp(oppXG*0.82,0.08,3));
  if(h1Seed){
    /* 下半场背景进球重新随机，量按整场期望的剩余比例折算 */
    teamBg=poisson(clamp(teamXG*0.86*0.5,0.05,1.6));
    oppBg=poisson(clamp(oppXG*0.82*0.5,0.08,1.8));
  }
  const timeline=[];
  keyTimes.forEach(m=>{ if(m>=tlFrom) timeline.push({minute:m,kind:'key'}); });
  /* 计划换人：常规先发的 75' 下场，写进时间线，保证分钟数与界面一致 */
  if(plan.subAt && plan.subAt>=tlFrom) timeline.push({minute:plan.subAt,kind:'planSub'});
  /* 体能检查点：换人判定原本只挂在关键点上，一旦关键点窗口早于体能见底，
     就永远不会被换下（实测「打满 98%」）。这里在「预计体能见底」的时刻插一个
     检查点，让替补登场/被换下仍然按体能发生，不依赖关键点密度。 */
  if(!benchOn && plan.subByFit && stayEnd<90 && stayEnd>=tlFrom){
    timeline.push({minute:Math.round(stayEnd),kind:'fitCheck'});
  }
  for(let i=0;i<teamBg;i++) timeline.push({minute:ri(tlFrom===46?46:bgFrom,90),kind:'bg',side:0});
  for(let i=0;i<oppBg;i++) timeline.push({minute:ri(tlFrom===46?46:bgFrom,90),kind:'bg',side:1});
  /* v1201.2：背景射门未果（near）。
     旧版时间线上只有「进球」，于是每次比分变动都是进球，看多了就成了
     「哦，比分变了」—— 因为没有失败做对照，成功也就没有分量。
     这里按 BG_MISS_RATIO 补一批「起脚但没进」，它们不改比分、不扣评分，
     只提供比赛密度：让玩家在等待进球的过程中真的等了一会儿。
     按（我方 + 对手）进球数分别配比，强弱队各自的进攻次数才是对的。 */
  const teamNear=Math.round(teamBg*BG_MISS_RATIO);
  const oppNear=Math.round(oppBg*BG_MISS_RATIO);
  for(let i=0;i<teamNear;i++) timeline.push({minute:ri(tlFrom===46?46:bgFrom,90),kind:'bg',side:0,near:true});
  for(let i=0;i<oppNear;i++) timeline.push({minute:ri(tlFrom===46?46:bgFrom,90),kind:'bg',side:1,near:true});
  timeline.sort((a,b)=>a.minute-b.minute||(a.kind==='key'?-1:1));

  /* 上半场末比分作为起点：free 版从 tactical 版的半场比分继续累积，
     下半场 beat 的 score 才能与已播放的上半场衔接（否则会比分倒退/跳变） */
  const score=h1Seed?[h1Seed.h1EndScore[0],h1Seed.h1EndScore[1]]:[0,0];
  const beats=[];
  let goals=0,assists=0,keyPasses=0,saves=0,tackles=0;
  let concededPersonal=0;   /* 你的防守失误直接导致的丢球数（用于贡献值扣分） */
  /* free 版从半场状态续踢：上半场的个人统计（进球/助攻/抢断…）用种子带入，
     否则下半场节拍的累计统计与已播放的上半场对不上 */
  if(h1Seed && h1Seed.h1Stats){
    const hs=h1Seed.h1Stats;
    goals=hs.goals||0; assists=hs.assists||0; keyPasses=hs.keyPasses||0;
    saves=hs.saves||0; tackles=hs.tackles||0; concededPersonal=hs.concededPersonal||0;
  }
  /* 三维贡献分项计数器 */
  let m_idx_shotOn=0, m_idx_duelWin=0, m_idx_offballGood=0, m_idx_block=0;
  let minutes=0,subbed=false,subMinute=0;
  if(h1Seed){
    /* 半场时可能已被换下（体能不足/表现不佳，发生在 45' 换人判断）：
       free 版必须继承这个状态，否则下半场会「复活」一个已被换下的人 */
    subbed=!!h1Seed.h1Subbed; subMinute=h1Seed.h1SubMinute||0;
  }
  const startRating=starter?6.5:6.4;
  /* free 版评分曲线直接从战术版上半场末值起步（不另行平移） */
  let rating=(h1Seed&&typeof h1Seed.h1EndRating==='number')?h1Seed.h1EndRating:startRating;
  const keyRatings=(h1Seed&&h1Seed.h1KeyRatings)?h1Seed.h1KeyRatings.slice():[];
  /* 体能：先发球员上半场已消耗（用战术版半场体能）；替补从登场时算 */
  const h1OnPitch=h1Seed&&startMin<=45;
  let fit=(h1OnPitch&&typeof h1Seed.h1Fit==='number')?h1Seed.h1Fit:fitBefore;
  let minuteNow=h1OnPitch?45:startMin, halftimeDone=!!h1Seed, lastScene=-10;
  const scoreTxt=()=>`${score[0]}-${score[1]}`;
  /* 连续 N 个关键点都「低于自己上半场的水平」才换人。
     旧实现用固定 6.0：英超评分基线本来就在 5.8 附近，几乎所有关键点都 <6.0，
     结果常规先发有 50% 因为「表现不佳」被提前换下，下半场镜头被无端截掉。
     改成相对基线（与上半场均分比较，且不低于 5.6 的绝对底线）后，
     只有「真的比平时差」才换人。 */
  const halfBase=(h1Seed&&typeof h1Seed.h1EndRating==='number')?h1Seed.h1EndRating
    :(keyRatings.length?keyRatings.reduce((a,b)=>a+b,0)/keyRatings.length:6.0);
  const streakLine=clamp(Math.min(halfBase-0.15,6.0),5.4,6.3);
  const lowStreak=n=>keyRatings.length>=n && keyRatings.slice(-n).every(r=>r<streakLine);

  /* 每分钟体能消耗：下半场按战术调整（加快节奏更耗、小心谨慎更省） */
  const drainTo=m=>{
    if(subbed) return;
    if(m>minuteNow){
      const tacMul=(minuteNow>=45&&tac!=='normal')?TAC_COST:1;
      fit=clamp(fit-costPerMin*tacMul*(m-minuteNow),0,maxFit); minuteNow=m;
    }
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
  /* 身体线 → 关键点的「密度」
     身体的回报不该只是「多踢 15 分钟」，而该是「在场时也更难被换下、
     镜头更密」。这里给耐力/速度一个正向加成：
     同 CA 下身体型球员每分钟都在跑，关键时刻更容易出现在画面里。
     配合前面「关键点按时长缩放」，身体线才有两条腿：
     踢得久（时长加成）+ 在场时镜头也密（本加成）。 */
  const bodyKeys=keys.filter(k=>ATTR_DOMAIN[k]==='body');
  let bodyAvg=0;
  bodyKeys.forEach(k=>{ bodyAvg+=(G_.attr[k]||0); });
  bodyAvg=bodyKeys.length?bodyAvg/bodyKeys.length:10;
  const bodyLm=leagueMean('stamina',tier);
  const bodyHeat=clamp(1+(bodyAvg-bodyLm)*0.038,0.88,1.22);
  /* 位置/角色差异：前锋/边锋更容易拿到关键处理，后卫低一些
     角色偏置：进攻角色 ↑，防守角色 ↓ */
  const bigBonus={
    前锋:1.30, 边锋:1.25, 中场:1.10, 边后卫:0.95, 后卫:0.90
  }[G_.position]||1.0;
  const roleBigAdj={poacher:.06,target:.03,false9:.06,insidef:.06,winger:.04,wideAM:.08,
    AM:.08,box2box:.02,DM:-.03,
    wingback:.04,fullback:-.04,stopper:-.05,ballplaying:-.02}[G_.fieldRoleId]||0;
  const bigChance=clamp((0.29+(mindAvg-mindLm)*0.028)*bigBonus*bodyHeat+roleBigAdj,0.10,0.62);
  /* 下半场关键处理率与上半场一致（数量增减由节点数负责，成功率由 TAC_SUCC 负责） */
  const bigChanceH2=bigChance;

  const posEvents=MATCH_EVENTS[G_.position]||MATCH_EVENTS['中场'];
  const RR=RATING_RULES[G_.position]||RATING_RULES['中场'];
  /* 定位球事件：主罚手/抢点者才有专属池；比赛里的事件权重占小比例 */
  const spTask=G_.spTask||'none';
  const spPool=(SETPIECE_EVENTS[spTask]&&SETPIECE_EVENTS[spTask].big)||null;
  /* 事件偏置表（位置 + 角色）：决定这个球员的比赛戏份长什么样 */
  const EVENT_BIAS={
    /* 位置基准：前锋吃射门、边锋吃盘带传中、后卫吃抢断头球……
       v1132 调整：射门权重整体调低（前锋 shot 4.2 → 2.5）。
       原来的配比让抢点型前锋一场能拿到 6.5 次打门（真实中锋约 2~3 次），
       赛季进球数虚高到 40+，与「25 球就算大杀四方」的目标完全脱节。
       现在把「形成射门」压缩到合理频次，剩下的事件分给策应/对抗/跑位，
       进球数才落回 15~30 球的现实区间。 */
    pos:{
      前锋:{shot:2.5,keypass:2.0,duel:1.8,offball:1.6},
      边锋:{dribble:2.6,shot:1.9,keypass:2.2,cross:1.6,defend:0.9},
      中场:{keypass:2.4,pass:1.4,tackle:1.8,shot:1.3,defend:1.4},
      边后卫:{tackle:2.4,cross:2.0,defend:1.6,keypass:1.2,shot:0.4},
      后卫:{tackle:2.6,duel:2.2,header:1.8,keypass:1.0,shot:0.3}
    },
    /* 角色偏置：在位置基准上再乘一层 */
    role:{
      /* 前锋 */
      poacher:{shot:1.7,keypass:0.75}, target:{duel:2.2,shot:0.9,keypass:1.2},
      false9:{keypass:2.2,shot:0.6,dribble:1.4,offball:1.4},
      /* 边锋：内锋吃内切射门 / 边锋吃下底传中 / 边前腰吃肋部组织 */
      insidef:{dribble:1.8,shot:1.5},
      winger:{dribble:1.8,shot:1.4,keypass:0.8},
      wideAM:{keypass:2.2,pass:1.4,shot:0.5},
      /* 中场：前腰吃进攻输出 / 后腰吃扫荡 */
      AM:{keypass:2.0,shot:1.3,pass:1.4,tackle:0.6},
      box2box:{tackle:1.6,shot:1.1},
      DM:{tackle:2.4,defend:1.5,keypass:0.5,shot:0.4},
      /* 边后卫 / 后卫 */
      wingback:{cross:2.2,pass:1.3,tackle:0.8},
      fullback:{tackle:1.8,defend:1.6,cross:0.6},
      stopper:{tackle:1.9,duel:1.8,header:1.3},
      ballplaying:{defend:1.6,duel:1.5,tackle:0.9,keypass:1.2}
    }
  };
  const posBias=EVENT_BIAS.pos[G_.position]||{};
  const roleBias=EVENT_BIAS.role[G_.fieldRoleId]||{};

  for(const item of timeline){
    if(subbed && item.kind==='key') continue;

    /* 计划换人：到点先看体能——
       体能还撑得住就继续踢（耐力好的先发能打满），撑不住才按计划换下。
       核心球员 subAt=0，永远走不到这里。 */
    if(item.kind==='planSub'){
      if(!subbed && !benchOn){
        drainTo(item.minute);
        if(fitPctOf(G_,fit)<65) doSub(item.minute,'计划');
      }
      continue;
    }

    /* 体能检查点：到点按体能门槛决定是否换下（不产生关键镜头，只是一次判定）。
       原来换人只挂在关键点上，关键点窗口一压缩，人就永远换不下来了。 */
    if(item.kind==='fitCheck'){
      if(!subbed && !benchOn && item.minute>=(FIT_SUB_EARLIEST||60)){
        drainTo(item.minute);
        if(plan.subByFit && fitPctOf(G_,fit)<=plan.subByFit) doSub(item.minute,'体能不足');
      }
      continue;
    }

    if(!benchOn && !halftimeDone && item.minute>45){
      drainTo(45); halftimeDone=true;
      beats.push({type:'halftime',minute:45,score:[score[0],score[1]],rating,fit,
        fitPct:fitPctOf(G_,fit),
        text:`半场结束，比分 ${scoreTxt()}，你的实时评分 ${rating.toFixed(1)}。`});
      /* 半场只处理「表现太差」的换人。
         体能换人交给后面的 fitCheck（62 分钟后）——体能模型下半场只剩约 49%，
         若半场就按 50% 门槛执行，先发球员 100% 在 46 分钟被换下、下半场
         一个镜头都播不出来；而真实比赛极少仅因体能不足就在中场换人。 */
      if(plan.subByRating && lowStreak(plan.subByRating)){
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

      /* 是否关键处理（下半场吃战术倍率） */
      const isBig=rnd()<(item.minute>45?bigChanceH2:bigChance);
      /* big 池 = 位置事件 + 定位球任务事件（主罚手/抢点者专属） */
      let poolRoot=isBig?posEvents.big:posEvents.ordinary;
      if(isBig && spPool){
        poolRoot={};
        for(const k in (posEvents.big||{})) poolRoot[k]=posEvents.big[k];
        for(const k in spPool) poolRoot[k]=spPool[k];
      }
      if(!poolRoot) continue;
      /* 三条线各占三分之一：这样任何一条线的短板都会在场上立刻现形，
         不会出现「只练技术就能通吃」的局面 */
      /* 事件权重 = 位置基准 × 角色偏置 × 分布偏置；
         数量增减由 nodesH2（下半场节拍数）控制，权重只管分布
         定位球事件（setpiece/setpieceHeader）低权重（真实比赛定位球机会有限） */
      const inH2=item.minute>45 && tac!=='normal';
      const evWeight=(t,e)=>{
        let w=posBias[t]||1;
        w*=roleBias[t]||1;
        if(inH2){
          /* 分布偏置：进攻策应类 vs 防守定位球类 */
          if(t==='shot'||t==='keypass'||t==='cross'||t==='dribble'||t==='header') w*=TAC_DIR_A;
          else w*=TAC_DIR_D;
        }
        if(t==='setpiece') return w*(e.kind==='penalty'?0.22:1.1);
        if(t==='setpieceHeader') return w*1.1;
        if(t==='header') return Math.max(0.4,w);
        return w;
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
      const type0=chosen.type;
      const ev0=chosen.ev;
      /* 主罚手事件：先决定「打门」还是「传球」——两类事件各占一半，
         点球永远是打门，其余在 shoot/pass 分支事件池里随机 */
      let type=type0, ev=ev0;
      if(type0==='setpiece' && spTask==='taker'){
        const pool=(SETPIECE_EVENTS.taker.big.setpiece)||[];
        const shootPool=pool.filter(e=>e.shoot), passPool=pool.filter(e=>e.pass);
        const mode=setpieceShootOrPass();
        const sub=(mode==='shoot'?shootPool:passPool).filter(e=>e.kind!=='penalty');
        /* 点球单独处理：只有打门分支，必为 penalty */
        if(mode==='shoot' && rnd()<0.20){
          ev=pool.find(e=>e.kind==='penalty')||ev0; type='setpiece';
        }else if(sub.length){
          ev=sub[ri(0,sub.length-1)]; type='setpiece';
        }else{
          ev=ev0; type='setpiece';
        }
      }
      /* 面对强防守，处理球更难；面对漏勺防线，机会更多 */
      /* 战术成功率倍率：加快节奏 ×0.90（仓促），保持耐心 ×1.10（稳） */
      const tacFactor=(item.minute>45 && tac!=='normal')?TAC_SUCC:1;
      const p=clamp(eventSuccessProb(ev.need,isBig)*oppFactor*tacFactor,0.05,0.97);
      const good=rnd()<p;
      let delta=0, outcome='', highlight='';
      const ruleKey=type;
      const rules=RR[ruleKey]||RR[type]||{good:.08,bad:-.08};
      const scoredBefore=score[0], concededBefore=score[1];

      if(type==='shot'||type==='setpiece'||type==='header'||type==='setpieceHeader'){
        const kind=ev.kind||'open';
        const isPass=(ev.pass===true);   /* 主罚传球分支：fkpass / corner 走传球逻辑 */
        if(isPass){
          /* 定位球传球：按 keypass 规则结算（助攻/关键传球/被断） */
          const passRules=RR.keypass||{assist:.36,created:.12,bad:0};
          if(good){
            if(rnd()<conversionProb(['passing','technique','vision'],[5,3,2])+0.15){
              assists++; score[0]++; delta=passRules.assist||.36; highlight='assist';
              outcome=pick([
                '你把定位球开进禁区，队友前点甩头攻门得手！',
                '定位球吊到中路，队友包抄推射入网！',
                '你把球送到后点，队友铲射破门！']);
            }else{
              keyPasses++; delta=passRules.created||.12; highlight='good';
              outcome='这脚球的落点极佳，可惜队友包抄慢了半步！';
            }
          }else{
            delta=passRules.bad||0; highlight=delta<0?'bad':'good';
            outcome=pick([
              '定位球被对方前点顶出了禁区。',
              '这脚球开得太靠近门将，直接被摘走。',
              '你的传球意图被看穿，防守球员提前卡住了位置。']);
          }
        }else{
        const convKeys=kind==='header'?['heading','jumping','composure']
          :kind==='penalty'?['finishing','composure','decisions']
          :kind==='fk'?['technique','finishing','composure']
          :['finishing','composure','technique'];
        /* 射门以射术为主：16 岁的天才射手射术 14、冷静只有 4，
           等权算会把转化率压到 13%——等于「5★ 却进不了球」。
           头球以头球技术为主，弹跳辅助 */
        const convW=kind==='penalty'?[3,5,2]:kind==='fk'?[4,3,3]
          :kind==='header'?[5,3,2]:[6,3,1];
        /* 每种射门方式各有自己的说法：点球不会出现「被后卫封堵」这种荒唐描述 */
        /* 每种射门方式各有一套完整说法（v1201.13 重写）。
           旧版的 goal 是「半句话」——'皮球应声入网'、'头球势大力沉，直窜网窝'，
           靠外面拼一个「！」收尾。读起来像解说词被掐掉一半：
           「皮球应声入网」缺主语、「任意球绕过人墙，直挂死角」缺动作的落点。
           现在每条 goal 都是**独立成句**的（自带标点），外面不再拼感叹号。
           同时给每种方式补了「球门位置 / 门将反应」这类具体信息 ——
           点球说门将判断方向、头球说起跳、远射说下坠。 */
        const T={
          penalty:{
            goal:'你把点球推进右下角，门将扑向了另一边！',
            saved:'门将赌对了方向，单掌把你的点球挡出！',
            miss:['点球砸在立柱外侧弹了出来，你抱头站在原地。',
                  '门将横身扑了出去，把你的点球按在门线上。',
                  '这脚点球推得太偏，皮球从门柱边滑出底线。']
          },
          fk:{
            goal:'任意球越过人墙后突然下坠，直挂球门右上角！',
            saved:'门将腾空而起，单掌把任意球托出横梁！',
            miss:['任意球高出横梁，皮球一路飞向了看台。',
                  '球撞在人墙上弹了回来，这个机会就没了。',
                  '任意球擦着立柱外侧飞出，就差了那么一点。']
          },
          header:{
            goal:'你甩开盯防，头球直窜球门死角！',
            saved:'门将反应极快，单掌把球托出横梁！',
            miss:['头球顶偏了方向，皮球从远门柱一侧滑出底线。',
                  '头球高出横梁，你落地时双手抱住了头。',
                  '起跳时机差了半拍，皮球擦着你的发梢飞过去。']
          },
          open:{
            goal:'你大力抽射，皮球窜进球门远角！',
            saved:'门将飞身扑出，把球挡在门线之外！',
            miss:['射门擦着立柱外侧偏出，你自己都不敢相信。',
                  '这脚射门稍稍高出横梁，皮球飞向看台。',
                  '后卫在门线上伸腿把球挡了出来。']
          }
        }[kind]||{goal:'皮球滚进球门！',saved:'门将把球扑出！',
                  miss:['射门偏出了球门，机会就这么过去。','这次机会没能把握住，你摇着头往回走。']};
        if(good){
          if(rnd()<conversionProb(convKeys,convW)+(kind==='penalty'?0.32:0)){
            goals++; score[0]++; delta=(rules.goal||.5); highlight='goal';
            outcome=T.goal;
          }else{
            const big=rnd()<(RR.missBigChance||0);
            if(!big) m_idx_shotOn++;
            delta=big?(rules.missBig!=null?rules.missBig:rules.created):(rules.created!=null?rules.created:rules.good);
            highlight=delta<0?'bad':'good';
            outcome=big?pick(T.miss):T.saved;
          }
        }else{
          delta=rules.bad!=null?rules.bad:-.08; highlight='bad';
          outcome=pick(T.miss);
        }
        }   /* ← end of !isPass branch */
      }else if(type==='keypass'){
        if(good){
          /* 关键传球 = 已经撕开防线的一脚，转化成助攻的概率要高于普通射门转化，
             否则组织核心一个赛季只有 4~5 次助攻 */
          if(rnd()<conversionProb(['passing','vision','technique'])+0.15){
            assists++; score[0]++; delta=rules.assist||.35; highlight='assist';
            outcome=pick([
              '你的直塞撕开了防线，队友单刀推射破门！',
              '队友前点包抄，一脚把球撞进网窝！',
              '队友接球后冷静推射远角，球进了！',
              '你把球挑过防线，队友跟上把球捅进球门！',
              '你的传球落点极佳，队友头球顶进！']);
          }else{
            keyPasses++; delta=rules.created||.12; highlight='good';
            outcome='这脚球从两名后卫之间穿了过去，队友拿到就是单刀！';
          }
        }else{
          delta=rules.bad||0; highlight=delta<0?'bad':'good';
          outcome=pick([
            '传球被对手提前判断，一脚断了下来。',
            '这脚球传得太平，被对方中场截走了。',
            '你和队友跑位没对上，球权交了出去。']);
        }
      }else if(type==='cross'){
        /* 边后卫传中：成功 = 直接形成助攻机会 */
        if(good){
          if(rnd()<conversionProb(['passing','technique','vision'])+0.12){
            assists++; score[0]++; delta=rules.assist||.36; highlight='assist';
            outcome=pick([
              '你的传中落点极佳，队友前点甩头攻门得手！',
              '你下底回敲，队友中路包抄推射入网！',
              '球越过门将飞向后点，队友铲射破门！']);
          }else{
            keyPasses++; delta=rules.created||.14; highlight='good';
            outcome='这脚传中又快又平，可惜队友包抄慢了半步！';
          }
        }else{
          delta=rules.bad||-.10; highlight='bad';
          outcome=pick([
            '传中被对方前点顶了出来。',
            '这脚球传得太靠近门将，被直接摘走。',
            '传中力量大了，球直接飞出底线。']);
        }
      }else if(type==='dribble'){
        if(good){ delta=rules.good||.08; highlight='good';
          outcome=pick([
            '你一个变向摆脱了防守球员，把球带出包围圈。',
            '你护住皮球转身，甩开了贴在你身后的那个人。',
            '球从防守球员两腿之间漏了过去，你继续向前推进。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick([
            '球被对手从侧面捅走，这次进攻就此中断。',
            '你被一路挤出边线，球权易主。',
            '身体对抗中你没站稳，皮球被抢了去。']); }
      }else if(type==='pass'){
        if(good){ keyPasses++; delta=rules.good||.05; highlight='good';
          outcome=pick([
            '球权稳稳转移过去，进攻继续向前推进。',
            '这脚球处理得很干净，队友接得舒服。',
            '队友顺利接应，球队重新把节奏握在手里。']); }
        else{ delta=rules.bad||-.1; highlight='bad';
          outcome=pick([
            '传球被断下，对手就地发起反击。',
            '球出了边线，这次进攻被打断。',
            '你和接应的队友没对上点，球权丢了。']); }
      }else if(type==='offball'){
        if(good) m_idx_offballGood++;
        delta=good?(rules.good||.06):(rules.bad||-.06);
        highlight=good?'good':'bad';
        outcome=good
          ?pick(['你的跑动把一名后卫带走了，队友那边空了出来。',
                 '你突然前插，为持球的队友拉出了传球线路。',
                 '你在边路扯开宽度，球队的进攻有了出口。'])
          :pick(['盯防的球员始终贴着你，你一整段跑动都没拿到球。',
                 '你伸手要球，但队友把球传去了另一边。',
                 '你跑出了空当，可传球慢了半拍，机会过去了。']);
      }else if(type==='defend'||type==='tackle'){
        if(good){
          const keyDef=rnd()<0.6;
          if(keyDef){ tackles++; m_idx_block++; }
          delta=keyDef?(rules.block||.22):(rules.good||.06);
          highlight=keyDef?'block':'good';
          outcome=keyDef
            ?pick(['你抢先一步把球断了下来，对手的进攻就此终止！',
                   '你卡住位置，把球从对方脚下捅走！',
                   '你一次干净的铲断，皮球滚到队友脚下！'])
            :pick(['你贴上去干扰，对方的传球线路被压窄了。',
                   '你补到位置上，对手只能把球回传。',
                   '你封住了正面，对手被迫横传重新组织。']);
        }else{
          if(rnd()<clamp(0.22-(defEff-defLm)*0.02,0.08,0.35)){
            score[1]++; concededPersonal++; delta=rules.concede||-.3;
            outcome=pick([
              '你被对手一步过掉，对方直接把球送进球门。',
              '你伸腿去拦却扑了个空，对手从容推射得分。',
              '你的防区被撕开，对手抓住这次机会攻入一球。']);
          }else{
            delta=rules.bad||-.18;
            outcome=pick([
              '对手抢先一步出脚，好在队友及时补了上来。',
              '你被过了，但队友回追把球破坏出边线。',
              '这次防守没顶住，好在后卫把球挡了出去。']);
          }
        }
      }else if(type==='duel'){
        if(good) m_idx_duelWin++;
        delta=good?(rules.good||.08):(rules.bad||-.12);
        highlight=good?'good':'bad';
        outcome=good
          ?pick(['你顶住对方的冲撞，抢先一步把球控住。',
                 '你在空中赢得这次争顶，把球顶向队友。',
                 '身体对抗里你占了上风，皮球落到了你脚下。'])
          :pick(['对方的重心压得更稳，你被顶开，球权易主。',
                 '这次争顶你起跳晚了，球被对手顶走。',
                 '你在对抗中失去平衡，皮球被对手抢了去。']);
      }else if(type==='claim'){
        if(good){ saves++; delta=rules.save||.1; highlight='save';
          outcome=pick(['你在人群里高高跃起，双手把球稳稳摘下。',
                        '你抢在所有人之前把球抱进怀里，进攻被终结。',
                        '你判断准确，出击一步就把球摘了下来。']); }
        else{
          if(rnd()<0.28){ score[1]++; concededPersonal++; delta=rules.concede||-.25;
            outcome=pick(['你出击到一半停下了脚步，对手抢在你身前把球顶进空门。',
                          '你冲出了门线却没碰到球，对手轻松头球破门。']); }
          else{ delta=rules.bad||-.2;
            outcome=pick(['你出击扑了个空，好在后卫回收到门线上把球解围。',
                          '你判断错了落点，球队门前一片混乱，最后被队友踢出边线。']); }
        }
      }else if(type==='command'){
        delta=good?(rules.good||.06):(rules.bad||-.08);
        highlight=good?'good':'bad';
        outcome=good
          ?pick(['你大声喊着把防线整体前移，对手的进攻撞在越位陷阱上。',
                 '你指挥队友补位，对方的这次推进被化解在中场。',
                 '你挥手让整条防线压上，对手只能把球回传。'])
          :pick(['你的喊声没传到队友耳朵里，防线中间露出了空当。',
                 '你示意队友上抢，但队友慢了半步，对手从缝隙里钻了进来。',
                 '防线前后脱节，对手在你身后找到了空间。']);
      }else if(type==='save'){
        if(good){ saves++; delta=rules.save||.18; highlight='save';
          outcome=pick(['你横身飞了出去，用手指把球捅出立柱！',
                        '你判断准确，倒地一扑把球按在身下！',
                        '你腾空而起，单掌把球托出横梁！']); }
        else{
          if(rnd()<clamp(0.30-(conversionProb(['reflexes','handling','positioning'])-0.12)*0.8,0.12,0.42)){
            score[1]++; concededPersonal++; delta=rules.concede||-.3;
            outcome=pick(['球从你手边窜了过去，你回头看着它撞进网窝。',
                          '你扑到了方向，可这脚射门力量太大，还是进了。',
                          '你倒地太早，对手把球挑过你头顶落入球门。']);
          }else{ delta=rules.bad||-.18;
            outcome=pick(['你的扑救脱手了，皮球在门线上滚，好在后卫一脚踢走。',
                          '球从你手里滑了出去，门前的队友抢先把球解围。']); }
        }
      }else if(type==='setpieceHeader'){
        /* 定位球抢点：good = 抢到点；随后掷头球转化 */
        if(good){
          if(rnd()<conversionProb(['heading','jumping','composure'],[5,3,2])){
            goals++; score[0]++; delta=(rules.goal||rules.header&&rules.header.goal||.5); highlight='goal';
            outcome=pick(['你压着后卫起跳，头球砸进球门！',
                          '你在人群中高高跃起，把球顶进死角！',
                          '你抢在前点甩头，皮球擦着门柱进网！']);
          }else{
            delta=.10; highlight='good';
            outcome=pick(['你抢到了第一点，可惜头球顶偏，球滑出底线。',
                          '你在空中把球顶向球门，可它擦着立柱飞了出去。']);
          }
        }else{
          delta=rules.bad!=null?rules.bad:-.08; highlight='bad';
          outcome=pick(['对手把你卡在身后，你连起跳的空间都没抢到。',
                        '你被两个人夹住，皮球从头顶飞了过去。',
                        '你被推得失去平衡，这次抢点完全没碰到球。']);
        }
      }else{
        delta=good?.05:-.05;
        outcome=good
          ?pick(['你把这次处理做得很干净，球队顺利过渡。',
                 '你做出了正确的选择，进攻继续推进。',
                 '这脚处理得很合理，没有给对手留下机会。'])
          :pick(['这次处理不够果断，机会从你脚下溜走了。',
                 '你犹豫了一下，对手已经贴了上来。',
                 '这脚球处理得有些草率，球权交了出去。']);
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
        goals,assists,keyPasses,saves,tackles,concededPersonal
      });

      /* 换人时间门槛：真实比赛极少在上半场换人
         · 体能不足：FIT_SUB_EARLIEST（60'）之后才考虑
         · 表现不佳：55 分钟之后才考虑（教练会给半场调整的机会） */
      const canFitSub=item.minute>=(FIT_SUB_EARLIEST||60);
      const canRatingSub=item.minute>=55;
      if(!subbed && plan.subByRating && canRatingSub && lowStreak(plan.subByRating)){
        doSub(item.minute,'表现不佳');
      }else if(!benchOn && !subbed && plan.subByFit && canFitSub && fitPctOf(G_,fit)<plan.subByFit){
        doSub(item.minute,'体能不足');
      }
    }else{
      /* 背景事件：队友 / 对手的进攻。
         v1201.2 重做 —— 分两种形态，都用「铺垫 → 结果」两段：

           near=true  射门未果：比分不动、评分不动，只演一次没进的进攻
           near=false 进球：比分 +1，按旧规则调整评分

         为什么要加「未成功」：旧时间线上只有进球，每一次比分变动都是进球，
         于是进球的稀缺感消失了 —— 玩家看到比分跳一下就过去了，
         因为中间没有任何「差点进了」的落差。加上射失之后，
         一次进攻先屏息、再落空，下一次真进了才有情绪。

         离场后（offPitch）仍然要播：比赛不会因为你下场就停。
         但离场后的进球不影响你的评分（你已经不在场上了），
         文案也换成旁观视角（教练在场边皱眉 / 你在替补席上看着）。 */
      const offPitch=subbed;
      if(!offPitch) drainTo(item.minute);

      if(item.near){
        /* ---- 未果：比分不变，评分不变 ---- */
        const pool=item.side===0?BG_EVENTS.teamMiss:BG_EVENTS.oppMiss;
        const ev=pick(pool);
        beats.push({type:'bg',minute:item.minute,side:item.side,offPitch,
          near:true,phase:'open',narrative:ev.narrative,outcome:ev.miss,
          score:[score[0],score[1]],rating});
      }else{
        /* ---- 进球 ---- */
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
        let ev;
        if(offPitch){
          /* 离场后的进球用旁观视角的成对文案 */
          const pool=item.side===0?BG_EVENTS.teamGoalOff:BG_EVENTS.oppGoalOff;
          ev=pick(pool);
        }else{
          const pool=item.side===0?BG_EVENTS.teamGoal:BG_EVENTS.oppGoal;
          ev=pick(pool);
        }
        beats.push({type:'bg',minute:item.minute,side:item.side,offPitch,
          near:false,phase:'open',goal:true,
          narrative:ev.narrative,outcome:ev.goal,
          score:[score[0],score[1]],rating});
      }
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

  /* 进球：多球必须显著跳分。
     真实转播评分里，单球 ≈ 7.5、梅开二度 ≈ 8.3、帽子戏法 ≈ 9.3~9.6，
     而旧实现的 2 球只 +0.22、3 球只 +0.55，配合 10 个关键点的噪声，
     帽子戏法也就 8.7 分 —— 玩家会觉得「我进了三个球，凭什么不是全场最佳」。 */
  if(goals>=5) addBonus(1.30,'五子登科');
  else if(goals===4) addBonus(1.05,'大四喜');
  else if(goals===3) addBonus(0.85,'帽子戏法');
  else if(goals===2) addBonus(0.45,'梅开二度');

  /* 制胜球：赢球且只赢一个，且进球参与了比分 */
  if(win && score[0]-score[1]===1 && goals>0){
    addBonus(score[0]===1?0.60:0.35, score[0]===1?'一球定胜负':'打进制胜球');
  }
  /* 落后时扳平/反超（用进球数粗判：球队进球里有你的份且最终没输） */
  if(!win && draw && goals>0) addBonus(0.20,'扳平比分');

  /* 助攻：多助攻是组织核心的标志 */
  if(assists>=3) addBonus(0.55,'助攻帽子戏法');
  else if(assists>=2) addBonus(0.34,'两次助攻');
  else if(assists===1 && (goals===0)) addBonus(0.12,'送出助攻');

  /* 关键防守：后卫/后腰的价值不在数据栏里 */
  if(tackles>=5) addBonus(0.30,'多次关键防守');
  else if(tackles>=3) addBonus(0.14,'关键防守');

  /* 旧实现在这里统一 -0.18「整体压分」，那是 10 个关键点全盛期留下的补丁，
     目的是压住噪声、避免「什么都做了一点」也能上 7 分。
     现在低杠杆事件已经收窄到 ±0.045，再统一压分只会把整条曲线往下拽，
     让 27 球的赛季也停在 6.7 —— 所以去掉。
     只保留一个极轻的基线修正：无任何产出且球队也没赢，才轻微拉低。 */
  if(goals===0 && assists===0 && !win) rating -= 0.10;

  rating=clamp(Math.round(rating*10)/10,RR.min||4.2,9.9);
  const motm=rating>=8.2 && rnd()<0.75;

  /* 终场修正明细：resultRatingAdj + bonus − 压分。播放层在终场哨拍
     逐条展示，避免「实时评分 → 最终评分」无解释跳变 */
  /* free/cautious 版评分直接从 h1EndRating 起步（初始化时已接），无需平移 */
  const lastLiveBeats=beats.filter(b=>typeof b.rating==='number');
  /* 明细起点 = 曲线末拍原值（不提前取整，保证 preRating+Σadjust 与最终值闭合） */
  const preFullRating=lastLiveBeats.length?lastLiveBeats[lastLiveBeats.length-1].rating:rating;
  const ftAdjust=[];
  const adj=(score[0]-score[1]);
  if(adj!==0){
    const mag=Math.abs(adj)>=3?0.5:0.2;
    ftAdjust.push({v:adj>0?mag:-mag, label:adj>0?(Math.abs(adj)>=3?'大胜加成':'小胜加成'):(Math.abs(adj)>=3?'大败扣分':'小负扣分')});
  }
  bonus.forEach(b=>ftAdjust.push({v:b.v, label:b.label}));
  if(goals===0 && assists===0 && !win) ftAdjust.push({v:-0.10, label:'整体压分'});
  beats.push({
    type:'fulltime',minute:90,score:[score[0],score[1]],rating,motm,
    minutes,goals,assists,keyPasses,saves,tackles,subbed,subMinute,win,draw,
    preRating:preFullRating, adjust:ftAdjust
  });

  /* 三维贡献：进攻（球/助/射正）/ 策应（关键传球/对抗/跑位）/ 防守（抢断/封堵/丢球责任）
     评分本身不再折进贡献——评分已经反映在评分栏，这里只看硬产出与失误 */
  const contribution={
    atk: goals*1.0 + (m_idx_shotOn||0)*0.15,
    org: assists*0.8 + keyPasses*0.25 + (m_idx_duelWin||0)*0.08 + (m_idx_offballGood||0)*0.10,
    def: tackles*0.30 + (m_idx_block||0)*0.20 - concededPersonal*0.45
  };
  contribution.atk=Math.round(contribution.atk*10)/10;
  contribution.org=Math.round(contribution.org*10)/10;
  contribution.def=Math.round(contribution.def*10)/10;
  return {
    played:true,starter,benchOn,onMinute:startMin,goals,assists,keyPasses,saves,tackles,
    concededPersonal,contribution,rating,motm,startRating,score,win,draw,opp,isHome,
    rawCA,effCA,fitBefore,fitAfter:fit,fitCost:Math.max(0,Math.round(fitBefore-fit)),
    minutes,subbed,subMinute,roleId:plan.roleId,beats,bonus
  };
}
function onMinuteText(m){ return m; }

/* ---------- 比赛成长（按三线权重分配） ----------
   v1132：比赛成长不再吃年龄系数。
   设计：训练随年龄而衰减（越老越练不动），比赛收益与年龄无关、
   只由「联赛级别 × 评分 × 出场时间」决定。
   理由：旧实现 `if(ageFactor(age)<=0) return []` 让 27 岁以后比赛成长
   直接归零，球员在最强的时候恰好停止进步 —— 这意味着「26~28 岁在英超
   打到 5★」这条路线在数值上不可能存在。
   现在年龄只影响训练，想继续变强就必须继续打高水平比赛：
   低级别联赛踢到 30 岁也突破不了，英超踢一个赛季抵得上英乙三个赛季。 */
function matchGrowth(m){
  if(!m.played || !(m.minutes>0)) return [];
  const tierMul=MATCH_GROWTH_BY_TIER[G.clubTier]||1;
  const keys=ATTRS_BY_POS[G.position]||ATTRS_BY_POS['中场'];
  /* 评分越高、踢得越久，学得越多；赛季末的退化（30+）由训练模块单独处理 */
  const base=MATCH_GROWTH_BASE
    *(m.rating/(MATCH_RATING_BASE||6.0))
    *(m.minutes/90)
    *tierMul*learnMul(G);
  const ups=[];
  keys.forEach(k=>{
    gainXP(k,base*potMul(k),false,'match').forEach(u=>ups.push(u));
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
  G.seasonStats.keyPasses=(G.seasonStats.keyPasses||0)+(m.keyPasses||0);   /* 赛季打分用：策应贡献 */
  G.seasonStats.tackles=(G.seasonStats.tackles||0)+(m.tackles||0);         /* 赛季打分用：防守贡献 */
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
    /* 周期均分追踪：教练沟通的「申请核心球员」以此为准（本周期场均 ≥6.5 可申请） */
    if(!Array.isArray(G.cycleRatings)) G.cycleRatings=[];
    G.cycleRatings.push(m.rating);
    /* 核心球员表现监督：连续 5 场低于 6.5 → 降为常规先发 */
    if(!Array.isArray(G.lowStreakLog)) G.lowStreakLog=[];
    G.lowStreakLog.push(m.rating);
    if(G.lowStreakLog.length>5) G.lowStreakLog.shift();
    if(G.roleId==='key' && G.lowStreakLog.length>=5 && G.lowStreakLog.every(r=>r<6.5)){
      G.roleId='starter';
      G.lowStreakLog=[];
      G.roleDemoted=true;   /* UI 结算后检测此标记，弹主教练训话 */
      if(!Array.isArray(G.eventsLog)) G.eventsLog=[];
      G.eventsLog.push({type:'coach',season:G.season,round:viewRound,
        text:'连续五场评分低于 6.5，教练把你降回常规先发。'});
    }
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
  /* 三维贡献（进攻/策应/防守）：直接累积各分项，不再折算成单一「积分」。
     · 进攻 = 球×1.0 + 射正×0.15
     · 策应 = 助攻×0.8 + 关键传球×0.25 + 对抗赢×0.08 + 跑位成功×0.10
     · 防守 = 关键防守×0.30 + 干扰×0.05 − 个人失误丢球×0.45（惩罚加重）
     低分比赛的惩罚现在体现在两处：防守失误全额计入 + 评分低意味着
     事件成功少 → 各分项自然少，不再有「评分垫底贡献却中性」的情况。 */
  if(m && m.played && m.contribution){
    const c=m.contribution;
    const S=G.seasonStats;
    S.impactAtk=Math.round(((S.impactAtk||0)+c.atk)*10)/10;
    S.impactOrg=Math.round(((S.impactOrg||0)+c.org)*10)/10;
    S.impactDef=Math.round(((S.impactDef||0)+c.def)*10)/10;
    S.impact=Math.round((S.impactAtk+S.impactOrg+S.impactDef)*10)/10;
    m.impact=Math.round((c.atk+c.org+c.def)*10)/10;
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
  /* v1135 顺序修正：比赛成长必须在「月报结算」之前跑完。
     旧顺序是先 buildMonthReport 再 matchGrowth，导致本月最后一场比赛的
     成长被算进下个月，而月报的来源统计永远看不到「比赛」这一项
     （实测比赛占比恒为 0%）。现在先涨，再结算。 */
  const growthUps=m.played?matchGrowth(m):[];
  if(viewRound>0 && viewRound%4===0){
    const rep=buildMonthReport();
    if(rep && (rep.days>0||rep.apps>0||rep.growth.length)) G.pendingReport=rep;
    initMonth();
  }
  return growthUps;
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
    lvByTrain:0, lvByMatch:0,     /* 本月涨的等级里，训练 / 比赛 各贡献几级 */
    xpByTrain:0, xpByMatch:0,     /* 本月投入的经验量：来源占比以此为准（v1201.3） */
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
  /* 成长来源统计：本月训练投了多少经验、比赛投了多少经验。
     这是玩家最想知道的「我这段时间是靠练还是靠踢」——
     有人整天训练却不上一场，有人一周三赛完全没练，
     两种玩法该有不同的成长曲线，得让玩家看见。

     v1201.3：口径从「涨了几级」改成「投了多少经验」。
     为什么必须换 —— 比赛成长单场只往每个属性投约 1 点经验，
     而升一级要 40~90 点，所以「本月比赛涨了 0 级」是常态。
     结果是：**哪怕每场踢满 75 分钟，来源条也常年显示 100% 训练**，
     玩家看到的和自己实际做的事完全相反。
     经验值才是真实投入量，按它算比例才回答得了那个问题。 */
  const xpTrain=G.month.xpByTrain||0;
  const xpMatch=G.month.xpByMatch||0;
  const xpTotal=xpTrain+xpMatch;
  /* 等级口径保留一份，供「这个月具体涨了几级」的文案用 */
  const lvTrain=G.month.lvByTrain||0;
  const lvMatch=G.month.lvByMatch||0;
  const lvTotal=lvTrain+lvMatch;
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
    down:growth.filter(g=>g.d<0).length,
    /* 来源分解（xpTotal=0 时前端不显示这一段） */
    lvTrain, lvMatch, lvTotal,
    xpTrain:Math.round(xpTrain), xpMatch:Math.round(xpMatch), xpTotal:Math.round(xpTotal),
    trainPct: xpTotal?Math.round(xpTrain/xpTotal*100):0,
    matchPct: xpTotal?Math.round(xpMatch/xpTotal*100):0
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
/* 生成待处理的沟通事件（UI 打开面板读取 G.coach）
   沟通后清空周期评分记录：下一个周期的「申请核心球员」要看新周期的表现 */
function openCoachTalk(){
  if(!G) return null;
  const idx=currentCycleIndex(viewRound);
  const rec=coachRecommend(G);
  const ratings=Array.isArray(G.cycleRatings)?G.cycleRatings:[];
  G.coach={
    cycle:idx, name:cycleName(idx),
    recommend:rec, recommendName:ROLE_PLAN[rec].name,
    options:coachOptions(G),
    caStars:caStars(calcCA(G),G.clubTier),
    pct:pctText(calcCA(G),G.clubTier),
    patience:coachPatience(G),
    cycleAvg:ratings.length?Math.round(ratings.reduce((a,b)=>a+b,0)/ratings.length*10)/10:0,
    rounds:SEASON_CYCLES[idx]
  };
  G.coachCycle=idx;
  G.cycleRatings=[];
  return G.coach;
}
/* 玩家确认定位 */
function chooseRole(roleId){
  if(!G||!G.coach) return {ok:false,msg:'没有待处理的沟通。'};
  const opt=G.coach.options.find(o=>o.id===roleId);
  if(!opt) return {ok:false,msg:'无效的定位。'};
  if(opt.locked) return {ok:false,msg:'教练不接受这个定位：先用场上表现证明自己。'};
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
    position:G_.position,   /* 赛季打分按位置分化贡献满额 */
    apps:G_.seasonStats.apps, goals:G_.seasonStats.goals, assists:G_.seasonStats.assists,
    keyPasses:G_.seasonStats.keyPasses||0, tackles:G_.seasonStats.tackles||0,
    avgRating:G_.seasonStats.ratings.length?
      Math.round(G_.seasonStats.ratings.reduce((a,b)=>a+b,0)/G_.seasonStats.ratings.length*10)/10 : 0,
    /* S 赛季判定：场均评分 ≥7.3（本作标尺下 S 级单季表现） */
    seasonRating:G_.seasonStats.ratings.length?
      Math.round(G_.seasonStats.ratings.reduce((a,b)=>a+b,0)/G_.seasonStats.ratings.length*10)/10 : 0
  };
  /* 三维分项必须一并带入：成绩单「个人影响（攻/策/守）」直接读这三个字段，
     漏带会显示 0.0 而总分正常（数据没有同步上来的根因） */
  seasonSummary.impact=Math.round((G_.seasonStats.impact||0)*10)/10;
  seasonSummary.impactAtk=Math.round((G_.seasonStats.impactAtk||0)*10)/10;
  seasonSummary.impactOrg=Math.round((G_.seasonStats.impactOrg||0)*10)/10;
  seasonSummary.impactDef=Math.round((G_.seasonStats.impactDef||0)*10)/10;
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
    /* 升降级直接由积分榜名次决定：前 3 升、后 3 降。
       边界：tier1（英超）是顶级，前三不再升级；tier5 是最低级别，最后三名不再降级。
       英超前三只拿声望奖励，赛季总结显示「争冠成功/欧战区」而不是「升级成功」。 */
    if(standing<=3 && G_.clubTier>1){
      G_.clubTier--; seasonSummary.promoted=true;
      G_.rep=clamp(G_.rep+5,0,100);
    }else if(standing>=18 && G_.clubTier<5){
      G_.clubTier++; seasonSummary.relegated=true;
    }else if(G_.clubTier===1 && standing<=3){
      /* 英超前三：欧战资格档声望，不触发升级事件 */
      G_.rep=clamp(G_.rep+3,0,100);
    }else if(G_.clubTier===5 && standing>=16){
      /* 第五级别末段保级成功：小幅声望，不触发降级 */
      G_.rep=clamp(G_.rep+1,0,100);
    }
    /* 命运事件：升降级已由积分榜决定，这里只取「挂牌出售 / 上级求购」
       两类报价，不再用 seasonFate 的 promoted/relegated 改写名次。
       用赛季所属级别（seasonSummary.tier），不是升降级后的新级别。 */
    const fate=seasonFate({standing, playerGood, playerBad, clubTier:seasonSummary.tier});
    if(fate.event) seasonSummary.fateEvent=fate.event;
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
     球队名字沿用上一季（升上英甲的巴罗还是那支巴罗），只是换了联赛池子。

     赛季洗牌（v1131）：上季真实排名决定新季的集团归属——
     排名前 4 进争冠集团、5~9 欧战区、10~15 中下游、16~20 保级队。
     这样「保级队翻身」和「豪门崩盘」都会真实发生：打得好下季就变强队。
     升降级时换了联赛池子，旧排名对不上新联赛的 20 支队，所以洗牌只在
     「留在同一级别」时生效；跨级别时按新联赛的 CA 重新分集团。 */
  let groupRanks=null;
  if(!seasonSummary.promoted && !seasonSummary.relegated && G_.league && G_.league.teams){
    /* 上季最终排名：玩家用赛季结算排名，其余队按积分榜 */
    const prevRanks=leagueGroupShuffle(G_.league);
    /* 把上一季排名映射到「下季同一批球队」：
       同一级别池子的球队名字是一致的，按名字对齐即可 */
    const nextNames=(LEAGUE_TIERS.find(t=>t.id===G_.clubTier)||{clubs:[]}).clubs.map(c=>c.name);
    const nameToRank={};
    G_.league.teams.forEach(t=>{
      const r=prevRanks[t.idx];
      if(r!=null) nameToRank[t.name]=r;
    });
    /* 玩家的球队用真实赛季排名（积分榜可能还没记这场） */
    const myName0=G_.clubName||clubName(G_.clubTier,G_.clubIdx);
    if(typeof standing==='number'&&standing>0) nameToRank[myName0]=standing-1;
    groupRanks={};
    nextNames.forEach((nm,i)=>{
      if(nameToRank[nm]!=null) groupRanks[i]=nameToRank[nm];
    });
    if(!Object.keys(groupRanks).length) groupRanks=null;
  }
  G_.league=createLeague(G_.clubTier, G_.clubIdx, groupRanks, calcCA(G_));
  const myName=G_.clubName||clubName(G_.clubTier,G_.clubIdx);
  G_.clubName=myName;
  if(G_.league.teams[G_.clubIdx]){
    G_.league.teams[G_.clubIdx].name=myName;
    G_.league.teams[G_.clubIdx].ca=Math.round(calcCA(G_)*0.95);
  }
  /* newClub 只在真正换队（升降级 = 换了俱乐部实体）时标记，
     一人一城成就靠它区分「原地踏步」和「随队升降级」 */
  if(seasonSummary.promoted||seasonSummary.relegated) seasonSummary.newClub=myName;

  G_.age++; G_.season++;
  /* 新赛季联赛平均水平 ±20% 随机波动 */
  G_.seasonMeanMul=0.97+rnd()*0.06;   /* 联赛水平小幅波动 ±3%（大幅波动会让星级乱跳） */
  G_.seasonStats={apps:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0};
  G_.fitness=fitMax(G_); G_.month=1; G_.roundTrained=-1;
  /* 新赛季：教练沟通重置，首个周期开始前会再次触发 */
  G_.coach=null; G_.coachCycle=-1;
  G_.roleId=coachRecommend(G_);
  G_.promotedThisSeason=false; G_.relegatedThisSeason=false;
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
  /* 报价生成优先级：赛季命运事件 > S 级巨头求购 > 合同到期续约报价。
     S 级求购只在「非升级」赛季触发——升级已有专属命运事件与升级后的
     球队变动叙事，不再叠加争冠队抢人。
     offerUsed 在所有报价生成器间共享：同一休赛期每家俱乐部只出价一次 */
  const offerUsed=new Set();
  const avgR=seasonSummary.apps>=8?seasonSummary.avgRating:0;
  const sGrade=isSGradeSeason(seasonSummary) && !seasonSummary.promoted;
  if(seasonSummary.fateEvent==='upgrade') genUpgradeOffer(G_, offerUsed);
  else if(seasonSummary.fateEvent==='sell') genSellOffers(G_, offerUsed);
  else if(G_.contractYears<=0){
    genOffers(G_, offerUsed);
    /* S 级赛季：争冠队插队抢人（插到报价列表最前） */
    if(sGrade) genChampionBid(G_, seasonSummary, offerUsed);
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
  else if(sGrade) genChampionBid(G_, seasonSummary, offerUsed);   /* S 级：巨头赛季，争冠队直接上门 */
  else if(avgR>=6.6) genOffers(G_, offerUsed);          /* 打得好，自然有人来问 */
  /* 租借请求：只给「有用一员 / 边缘球员」——主力不会被打发出去练级。
     最多 3 家；租借定位不低于常规先发（去低级别球队踢主力才有意义）。 */
  if(!G_.onLoan && (G_.roleId==='squad'||G_.roleId==='fringe')){
    genLoanOffers(G_, offerUsed);
  }
  /* 租借中：额外给出「归队」这一选项 */
  if(G_.onLoan){
    const p=G_.onLoan;
    offerUsed.add(p.tier+':'+p.idx);   /* 归队目标占坑，普通报价不再重复给母队 */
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
    if(tier<5 && rnd()<p) f.relegated=true;
  }else{
    if(good && tier>1) f.event='upgrade';
  }
  return f;
}

/* 转会报价：固定 5 家问价（数量代表市场关注度，不掷骰）。
   定位逻辑：球队按档位（争冠/中上游/中游/保级）对球员能力有不同门槛——
   保级队敢把核心位给新人，争冠队只肯给轮换位置。 */
function genOffers(G_, used){
  G_.offers=[];
  const ca=calcCA(G_);
  /* 5 个报价：1 个可能升一级，1 个可能降一级，其余同级（强弱档随机）。
     高一级的概率按 CA 与身价给 5%~60%：旧公式 (ca-10)/22 在 CA 110~285
     时都大于 4，roll 永远超过 0.9，等于每次必出一家高一级俱乐部。 */
  const tiers=[];
  const upChance=clamp(0.05+(ca-110)/300+Math.min(G_.marketValue,3000)/3000*0.10,0.05,0.60);
  if(rnd()<upChance && G_.clubTier>=2) tiers.push(G_.clubTier-1); else tiers.push(G_.clubTier);
  tiers.push(G_.clubTier);
  tiers.push(G_.clubTier);
  /* 只有第 4 家是「可能低一级」：旧写法这里是 ±1，等于又塞进一个高一级报价，
     把 upChance 的意义抵消掉了。 */
  tiers.push(G_.clubTier+1);
  tiers.push(G_.clubTier);
  tiers.forEach(t0=>{
    let tier=clamp(t0,1,5);
    if(tier>G_.clubTier && rnd()<0.7) tier=G_.clubTier;
    tier=clamp(tier,1,5);
    /* 档位分布：弱队比强队更愿意给核心位，所以 clubIdx 偏向中下游；
       pickClubIdx 保证同一份报价列表里不会出现同一家俱乐部 */
    const clubIdx=pickClubIdx(G_,tier,used,4,19);
    G_.offers.push({
      kind:'contract',
      club:clubName(tier,clubIdx), tier, clubIdx,
      band:bandOf(tier,clubIdx),
      role:ROLE_PLAN[offerRole(G_,tier,clubIdx)].name,
      salary:Math.max(G_.salary+3,Math.round(G_.marketValue*0.012*(0.9+rnd()*0.6))+8),
      years:ri(2,4)
    });
  });
}

/* 报价俱乐部去重：同一休赛期里每家俱乐部只出价一次（含巨头求购/租借/归队）。
   used 是跨所有报价生成器共享的 Set，键为 tier:clubIdx。
   首选区间 [lo,hi] 内拿不到新俱乐部时，放宽到全联赛 [0,19]；
   全部撞车（理论上不会发生：每级联赛 20 支队 > 最大报价数）再放开母队限制。 */
function pickClubIdx(G_,tier,used,lo,hi){
  const myKey=tier+':'+G_.clubIdx;
  const tryPick=(a,b)=>{
    for(let i=0;i<40;i++){
      const idx=ri(a,b);
      const key=tier+':'+idx;
      if(key!==myKey && !used.has(key)){ used.add(key); return idx; }
    }
    return -1;
  };
  let idx=tryPick(lo,hi);
  if(idx<0) idx=tryPick(0,19);
  if(idx<0){ /* 极端兜底：只排除母队 */
    do{ idx=ri(0,19); }while(idx===G_.clubIdx);
    used.add(tier+':'+idx);
  }
  return idx;
}

/* 转会时给出的定位：把「你的星级」放进目标联赛的坐标里估算。
   门槛按球队档位拉开差距——保级队求贤若渴（低门槛），争冠队人才济济（高门槛）。

   v1134 重写：原来的门槛是「3★ 就给常规先发、3.6★ 给核心」，
   等于「刚到队就坐稳主力」。这跟用户要的「升级后要沉淀 1~2 季」正好相反，
   实测转会报价里 8 次有 4 次直接给核心球员。
   现在的原则是：**先证明自己，再谈地位**。
     · 3★（刚到队、联赛平均）      → 有用一员（替补轮换，靠表现上位）
     · 3.5★（略高于平均）          → 常规先发
     · 4.2★（明显强于平均）        → 核心球员
   档位修正：争冠队门槛再抬 0.5★、保级队降 0.3★ ——
   强队不缺口人，弱队求贤若渴，这也符合真实转会。 */
function offerRole(G_,tier,clubIdx){
  const st=caStars(calcCA(G_),tier);
  const band=TIER_BAND_MAP[tier][clamp(clubIdx||0,0,19)];
  const bandReq={title:0.5, upper:0.25, safe:0, releg:-0.3}[band]||0;
  const gap=(st-3)-bandReq;
  if(gap>=1.2) return 'key';        /* 4.2★+ */
  if(gap>=0.5) return 'starter';    /* 3.5★+ */
  if(gap>=-0.8) return 'squad';     /* 2.2★+ → 有用一员，先替补 */
  return 'fringe';
}

/* S 级赛季判定（与成绩单 seasonGrade 同口径：贡献 + 场均评分，不含荣誉/出场）。
   贡献满额表复制 ui.js seasonGrade 的 GRADE_TARGET，两处需同步修改 */
function isSGradeSeason(s){
  if(!s || s.apps===0) return false;
  const GRADE_TARGET={前锋:26, 边锋:24, 中场:22, 边后卫:18, 后卫:16};
  const tgt=GRADE_TARGET[s.position]||22;
  const impScore=clamp(Math.max(0,s.impact||0)/tgt,0,1);
  const ratingScore=clamp(((s.avgRating||5.5)-6.0)/1.6,0,1);
  return (impScore*0.4+ratingScore*0.6)>=0.82;
}

/* 巨头求购：S 级赛季且没有随队升级（升级已有专属命运事件）→
   同级争冠队上门抢人。报价定位按能力正常评估，但队名取同级争冠档 */
function genChampionBid(G_, seasonSummary, used){
  const tier=G_.clubTier;
  /* 找同级争冠档的球队（非玩家母队，且不在已出价列表里） */
  const strength=leagueStrength(tier);
  const taken=used||new Set();
  const titleClubs=strength
    .map((t,i)=>({name:t.name, idx:i, band:bandOf(tier,i)}))
    .filter(c=>c.band==='title' && c.idx!==G_.clubIdx && !taken.has(tier+':'+c.idx));
  const pick0=titleClubs.length?titleClubs[ri(0,titleClubs.length-1)]:null;
  const clubIdx=pick0?pick0.idx:pickClubIdx(G_,tier,taken,0,19);
  if(pick0) taken.add(tier+':'+clubIdx);
  G_.offers.unshift({
    kind:'contract',
    club:pick0?pick0.name:clubName(tier,clubIdx), tier, clubIdx,
    band:'title',
    role:ROLE_PLAN[offerRole(G_,tier,clubIdx)].name,
    salary:Math.max(G_.salary*1.6,Math.round(G_.marketValue*0.016))+12,
    years:ri(3,4)
  });
}

/* 高一级球队求购（成绩一般/冲超失败 + 数据好 → 玩家选择去/不去） */
function genUpgradeOffer(G_, used){
  const tier=clamp(G_.clubTier-1,1,5);
  const clubIdx=pickClubIdx(G_,tier,used||new Set(),0,19);
  const role=ROLE_PLAN[offerRole(G_,tier,clubIdx)].name;
  G_.offers=[{
    kind:'upgrade',
    club:clubName(tier,clubIdx), tier, clubIdx,
    band:bandOf(tier,clubIdx),
    role,
    salary:Math.max(G_.salary+6,Math.round(G_.marketValue*0.014*(1+rnd()*0.6))+10),
    years:ri(2,4)
  }];
}

/* 球队出售 / 租借你（球队成绩好 + 你数据差 → 玩家选择去/不去）
   租借规则统一：定位不低于常规先发 */
function genSellOffers(G_, used){
  G_.offers=[];
  const n=ri(1,2);
  for(let i=0;i<n;i++){
    const loan=rnd()<0.45;
    /* 出售多去同级或略低级别；租借多去低半档争取出场 */
    let tier=G_.clubTier+(loan?(rnd()<0.7?1:-1):(rnd()<0.5?0:1));
    tier=clamp(tier,1,5);
    if(!loan && tier===G_.clubTier && rnd()<0.5) tier=clamp(G_.clubTier+(G_.clubTier>1?-1:1),1,5);
    /* 球队与定位必须用同一个 clubIdx：旧代码两次 ri(0,7) 会「按 A 队评定位、按 B 队发报价」；
       pickClubIdx 保证多份出售/租借报价互不重复 */
    const clubIdx=pickClubIdx(G_,tier,used||new Set(),0,19);
    let r=offerRole(G_,tier,clubIdx);
    if(loan){
      const order=['fringe','squad','starter','key'];
      if(order.indexOf(r)<order.indexOf('starter')) r='starter';
    }
    const role=ROLE_PLAN[r].name;
    G_.offers.push({
      kind:loan?'loan':'sell',
      club:clubName(tier,clubIdx), tier, clubIdx,
      band:bandOf(tier,clubIdx),
      role,
      salary:Math.max(5,Math.round(G_.marketValue*0.01*(0.8+rnd()*0.5))+6),
      years:loan?1:ri(2,3)
    });
  }
}

/* 租借请求（休赛期常规来源）：
   · 只面向「有用一员 / 边缘球员」——主力不需要外租
   · 最多 3 家问价
   · 定位承诺不低于常规先发：租借是为了踢上球，不是去坐板凳 */
function genLoanOffers(G_, used){
  const n=ri(1,3);
  const taken=used||new Set();
  for(let i=0;i<n;i++){
    /* 租借多去低半档的球队（下级联赛更需要即战力） */
    const tier=clamp(G_.clubTier+(rnd()<0.75?1:-1),1,5);
    /* 定位不低于常规先发：直接算，低于 starter 就顶到 starter */
    const clubIdx=pickClubIdx(G_,tier,taken,0,19);
    const r=offerRole(G_,tier,clubIdx);
    const roleOrder=['fringe','squad','starter','key'];
    const fixed=roleOrder.indexOf(r)<roleOrder.indexOf('starter')?'starter':r;
    G_.offers.push({
      kind:'loan',
      club:clubName(tier,clubIdx), tier, clubIdx,
      band:bandOf(tier,clubIdx),
      role:ROLE_PLAN[fixed].name,
      salary:Math.max(5,Math.round(G_.marketValue*0.01*(0.8+rnd()*0.5))+6),
      years:1
    });
  }
}

/* ============================================================
   转会新闻：官方通告 + 主教练 + 球迷 + 球员本人
   ------------------------------------------------------------
   双重决定语气：
   1) 方向（升/平/降）定基调
   2) 合同定位定热度——核心球员 = 官宣即头条（教练极高评价、球迷狂喜）；
      常规先发 = 积极但克制；有用一员 = 补深度（教练平淡、球迷无感）；
      边缘球员 = 纯阵容填充（教练谈未来、球迷冷淡）。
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
/* 定位专属语气：在方向基调之上再叠一层「热度」 */
const ROLE_NEWS={
  key:{
    coach:['他是我们最想要的球员，从第一天起就是首选。','这笔签约会直接改变球队的下限，我们有信心。','他来了，更衣室的标准就要提高了。'],
    fans:['官宣炸了！这就是我们要的人！','新赛季就看他了，票更值了！','管理层终于干了件漂亮事！','他能带队往前走，我说真的。']
  },
  starter:{
    coach:['他会进轮换阵容，位置需要竞争，但我看好他。','我们补了一块重要的拼图。','他会很快适应这里的节奏。'],
    fans:['不错的签约，至少中场/锋线有轮换了。','先别吹，踢几场看看。','这价位能来这样的人，可以。']
  },
  squad:{
    coach:['他给阵容增加了厚度，轮换会有更多选择。','我们需要他在需要的时候顶上来。','每个位置都需要竞争，他懂这个道理。'],
    fans:['签了个轮换球员，正常操作。','板凳厚度+1，没什么好激动的。','希望关键时候能顶上去吧。']
  },
  fringe:{
    coach:['他有潜力，我们愿意给平台和时间。','先跟队训练，未来再看。','年轻球员需要机会，我们这里能给。'],
    fans:['这是谁？青训营挖来的？','凑人数的签约吧。','二队见吧。']
  }
};
/* 球员本人发言按定位调整心态 */
const ROLE_SELF={
  key:['教练把话说到这个份上，我只能用表现回报。','这里需要我，我也需要这里，就这么简单。','我会承担起责任，这是我来这里的原因。'],
  starter:['我会争取一个主力位置，这是我的目标。','能来这里我很高兴，剩下靠训练说话。','竞争?我从来不怕竞争。'],
  squad:['能获得机会我就满足了，我会证明自己值得更多。','一步步来，先站稳脚跟。','哪怕从替补打起，我也没有问题。'],
  fringe:['能站上这个平台已经是机会，我会拼命抓住它。','我知道自己要证明的东西很多。']
};

function buildTransferNews(o, mode){
  const club=o.club, tier=tierName(o.tier);
  const oldTier=G.clubTier;
  const dir = o.kind==='loan' ? 'flat'
    : o.kind==='return' ? 'flat'
    : o.tier<oldTier ? 'up' : o.tier>oldTier ? 'down' : 'flat';
  const pool=NEWS_LINES[dir];
  /* 定位 id：从报价里的定位名反查（key/starter/squad/fringe） */
  const roleId=(Object.keys(ROLE_PLAN).find(k=>ROLE_PLAN[k].name===o.role))||'squad';
  const rolePool=ROLE_NEWS[roleId]||ROLE_NEWS.squad;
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
    /* 主教练与球迷：方向基调 + 定位热度各出一半概率，
       核心球员时热度线必出（极积极），有用一员时基调线本身已平淡 */
    lines.push({who:'主教练', text:pick(roleId==='key'?rolePool.coach:(rnd()<0.5?rolePool.coach:pool.coach))});
    lines.push({who:'球迷', text:pick(roleId==='key'?rolePool.fans:(rnd()<0.5?rolePool.fans:pool.fans))});
    lines.push({who:who, text:pick(ROLE_SELF[roleId]||ROLE_SELF.squad)});
  }
  return {
    kicker:o.kind==='loan'?'租借快讯':o.kind==='return'?'归队快讯':'转会快讯',
    title:`${who}${o.kind==='loan'?'租借加盟':o.kind==='return'?'回归':'加盟'}${club}`,
    sub:`${tier} · 定位 ${o.role||'—'} · 周薪 €${Math.round(o.salary)}k`,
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
    G.clubName=clubName(o.tier,o.clubIdx);   /* 归队后俱乐部名必须同步回母队 */
    G.onLoan=null;
    G.salary=o.salary; G.contractYears=o.years;
    /* 归队同样清「保位」标记：租借期间的核心球员身份不该带回母队 */
    G.coachRoleStale=true;
    G.cycleRatings=[];
    G.roleId=coachRecommend(G);
    /* 归队也要重建联赛：否则积分榜、赛程还停在租借球队 */
    G.league=createLeague(G.clubTier, G.clubIdx, null, calcCA(G));
    if(G.league.teams[G.clubIdx]){
      G.league.teams[G.clubIdx].name=G.clubName;
      G.league.teams[G.clubIdx].ca=Math.round(calcCA(G)*0.95);
    }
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
    /* 记录转会历史：一人一城成就以「生涯零转会」为准 */
    if(!Array.isArray(G.transferHistory)) G.transferHistory=[];
    G.transferHistory.push({season:G.season, from:G.clubName||clubName(G.clubTier,G.clubIdx),
      to:o.club, kind:o.kind});
    G.clubTier=o.tier; G.clubName=o.club;
    G.clubIdx=CLUB_TIERS.find(c=>c.tier===o.tier).clubs.indexOf(o.club);
    if(G.clubIdx<0) G.clubIdx=0;
    G.salary=o.salary; G.contractYears=o.years;
    G.rep=clamp(G.rep+(o.tier<oldTier?8:2),0,100);
  }
  /* 换队（租借/转会）后必须重建联赛：积分榜、赛程、球迷态度、排名都指向新球队；
     否则数据面板的「联赛排名」还在读旧联赛的旧队，赛季结算也会对不上。 */
  G.league=createLeague(G.clubTier, G.clubIdx, null, calcCA(G));
  if(G.league.teams[G.clubIdx]){
    G.league.teams[G.clubIdx].name=G.clubName;
    G.league.teams[G.clubIdx].ca=Math.round(calcCA(G)*0.95);
  }
  if(o.role) G.roleId=Object.keys(ROLE_PLAN).find(k=>ROLE_PLAN[k].name===o.role)||G.roleId;
  /* v1201.3：换队/租借后必须重新证明自己 —— 清掉「保位」标记，
     否则在新球队里，哪怕上家的核心球员身份也会被 coachRecommend 一直抱住。 */
  G.coachRoleStale=true;
  G.cycleRatings=[];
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
    const assists=ctx.seasonAssists!=null?ctx.seasonAssists:(G.seasonStats?G.seasonStats.assists:0);
    if(assists>=15) add('season_15a');
  }
  if(ctx.trophy) add('first_trophy');
  if(ctx.trophy && G.clubTier===1) add('top_tier_champ');
  if(ctx.promoted) add('promoted');
  const st=caStars(calcCA(G));
  if(st>=4) add('star4');
  /* 家喻户晓：5★ + 效力英超（第一级别） */
  if(st>=5 && G.clubTier===1) add('star5');
  if(G.clubTier===1) add('big_club');
  /* 球王附体：生涯 150 球 + 150 助攻 */
  if(G.careerStats.goals>=150 && G.careerStats.assists>=150) add('career_50');
  /* 一人一城：生涯只效力过一支球队（转会历史为空，且没经历过升降级换队） */
  if(G.retired && Array.isArray(G.transferHistory) && G.transferHistory.length===0 && !(G.history||[]).some(h=>h.newClub)){
    add('one_club');
  }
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
  /* 轮次不在 G 的业务字段里，但读档必须知道踢到第几轮；
     不存的话 onSlotPick 会把 viewRound 归零，导致整季重踢。 */
  G.viewRound=viewRound;
  G.savedAt=Date.now();
  try{ localStorage.setItem(slotKey(s), JSON.stringify(G)); return true; }catch(e){ return false; }
}
/* 读档后恢复赛程与轮次：优先用存档里的 viewRound，旧档退回积分榜已踢轮数 */
function restoreSeason(){
  if(!G) return;
  fixtures=genFixture(G);
  const saved=(typeof G.viewRound==='number')?G.viewRound:(G.league?G.league.round:0);
  viewRound=clamp(Math.round(saved),0,fixtures.length);
}
function loadGame(slot){
  try{
    const raw=localStorage.getItem(slotKey(slot));
    if(!raw) return false;
    G=migrateSave(JSON.parse(raw));
    G.saveSlot=slot;
    restoreSeason();
    return true;
  }catch(e){ return false; }
}
function slotInfo(i){
  try{
    const raw=localStorage.getItem(slotKey(i));
    if(!raw) return {idx:i,empty:true};
    const S=JSON.parse(raw);
    /* 位置显示用新名（老档的 前锋/后卫 也映射一下） */
    const pos=(POS_MIGRATE[S.position])?POS_MIGRATE[S.position]:(S.position||'—');
    const tier=(typeof S.clubTier==='number'&&S.clubTier>=1&&S.clubTier<=5)?S.clubTier:3;
    const idx=(typeof S.clubIdx==='number'&&S.clubIdx>=0&&S.clubIdx<=19)?S.clubIdx:0;
    return {
      idx:i, empty:false,
      name:S.name||'—', position:pos,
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
  diving:'reflexes', command:'command', communication:'command',
  positioning:'positioning', offball:'offball', dribbling:'dribbling', technique:'technique',
  passing:'passing', crossing:'passing', vision:'vision', decisions:'decisions',
  composure:'composure', pace:'pace', acceleration:'pace', stamina:'stamina',
  reflexes:'reflexes', handling:'handling', aerial:'heading', kicking:'kicking',
  setpiece:'technique', jumping:'jumping', strength:'strength',
  marking:'marking', heading:'heading', tackling:'tackling'
};
function migrateSave(S){
  if(!S) return S;
  const wasOldSchema=(S.attrVersion||0)<4;
  /* attrVersion < 5 的档来自「3 级 × 8 队」旧世界（中超/中甲/中乙 + 中文队名）。
     这类档需要把 clubTier / clubIdx 映射到新的 5 级 × 20 队；
     attrVersion >= 5 的档已经是新世界，必须原样保留——
     过去这里无条件执行 clubTier>3→3、clubIdx>7→0，会把英冠/英乙/全国联赛
     的存档全部改成「英甲第 1 支球队」，读一次档等于换队 + 跳级。 */
  const oldTierSchema=(S.attrVersion||0)<5;
  if(!S.attr) S.attr={};
  /* 位置迁移：中锋→前锋，中后卫→后卫（v1130.2 五位置体系，含上一版中间态） */
  if(POS_MIGRATE[S.position]) S.position=POS_MIGRATE[S.position];
  if(POSITIONS.indexOf(S.position)<0) S.position='中场';
  if(!S.xp) S.xp={};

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

  /* v5（v1130.2）：位置细分 + 属性扩展 + 精神属性位置分化
     · 位置已迁移（中锋→前锋 / 中后卫→后卫）
     · 新属性（tackling/dribbling/heading/flair/workrate/teamwork/positioning/aggression）按联赛均值补齐
     · setpiece 数值并入 technique
     · 场上角色：老档没有 → 按属性结构推断；旧角色 id 一律重命名
     · 定位球任务：老档没有 → 默认「不参与」 */
  /* 旧角色 id → 新角色 id（角色重命名，所有版本的老档都要跑） */
  const ROLE_RENAME={creator9:'false9',playmaker:'wideAM',defensiveW:'winger',
    orchestrator:'AM',destroyer:'DM'};
  if(S.fieldRoleId && ROLE_RENAME[S.fieldRoleId]) S.fieldRoleId=ROLE_RENAME[S.fieldRoleId];
  if(!S.attrVersion || S.attrVersion<5){
    const avg=(LEAGUE_QUALITY[S.clubTier||3]||LEAGUE_QUALITY[3]).mean/15;
    const keys=ATTRS_BY_POS[S.position]||[];
    keys.forEach(k=>{
      if(typeof S.attr[k]!=='number'){
        /* setpiece → technique：把旧值直接并入技术 */
        if(k==='technique' && typeof S.attr.setpiece==='number'){
          S.attr[k]=clamp(Math.round(Math.max(avg, S.attr.setpiece)),1,20);
        }
        /* vision → 按模板归置：中场保留视野；前锋/后卫档不再有 vision 键 */
        else if(k==='workrate' && typeof S.attr.vision==='number'){
          S.attr[k]=clamp(Math.round(S.attr.vision),3,16);       /* 中场模板：工作投入 ≈ 旧视野 */
        }
        else if(k==='teamwork' && typeof S.attr.vision==='number'){
          S.attr[k]=clamp(Math.round(S.attr.vision),3,16);       /* 团队合作 ≈ 旧视野 */
        }
        else if(k==='positioning' && typeof S.attr.marking==='number'){
          S.attr[k]=clamp(Math.round(S.attr.marking),3,16);      /* 防守站位 ≈ 旧盯人 */
        }
        else if(k==='offball' && typeof S.attr.vision==='number'){
          S.attr[k]=clamp(Math.round((S.attr.vision+S.attr.composure||S.attr.vision)/2),3,16);
        }
        else{
          S.attr[k]=clamp(Math.round(avg+(rnd()*2-1)*1.5),3,16);
        }
      }
      if(typeof S.xp[k]!=='number') S.xp[k]=0;
    });
    delete S.attr.setpiece; delete S.xp.setpiece;
    /* 场上角色推断：找 CA 权重最高的属性 → 对应角色 */
    if(!S.fieldRoleId){
      const w=BASE_WEIGHTS[S.position]||BASE_WEIGHTS['中场'];
      const top=keys.slice().sort((a,b)=>(w[b]||0)-(w[a]||0)).slice(0,3);
      const best=top.reduce((a,b)=>(S.attr[b]||0)>(S.attr[a]||0)?b:a, top[0]);
      const GUESS={
        前锋:{finishing:'poacher',heading:'target',offball:'poacher',passing:'false9',dribbling:'false9',flair:'false9',strength:'target',jumping:'target'},
        边锋:{dribbling:'insidef',pace:'insidef',finishing:'insidef',passing:'wideAM',flair:'wideAM',stamina:'winger'},
        中场:{passing:'AM',finishing:'AM',stamina:'box2box',strength:'box2box',tackling:'DM',decisions:'DM',workrate:'box2box',teamwork:'AM'},
        边后卫:{pace:'wingback',stamina:'wingback',tackling:'fullback',decisions:'fullback',positioning:'fullback'},
        后卫:{passing:'ballplaying',composure:'ballplaying',tackling:'stopper',strength:'stopper',pace:'stopper',jumping:'stopper',positioning:'ballplaying',aggression:'stopper'}
      }[S.position]||{};
      S.fieldRoleId=GUESS[best]||((ROLES_BY_POS[S.position]||[])[0]||{}).id||null;
    }
    if(!S.spTask) S.spTask='none';
    S.attrVersion=5;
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
  /* 旧档（3 级 × 8 队时代）PA 低于 17 的按 17 保底；新档不抬高，
     否则家乡档 240 的潜力会在第一次读档时变成 255。 */
  if(oldTierSchema) S.potential=Math.max(S.potential,17*15);
  if(typeof S.roundTrained!=='number') S.roundTrained=-1;
  if(!Array.isArray(S.matchLog)) S.matchLog=[];
  if(!Array.isArray(S.transferHistory)) S.transferHistory=[];
  if(!Array.isArray(S.cycleRatings)) S.cycleRatings=[];
  if(!Array.isArray(S.lowStreakLog)) S.lowStreakLog=[];
  if(!S.seasonStats) S.seasonStats={apps:0,goals:0,assists:0,keyPasses:0,tackles:0,ratings:[],motm:0,impact:0,impactAtk:0,impactOrg:0,impactDef:0};
  ['impactAtk','impactOrg','impactDef','keyPasses','tackles'].forEach(k=>{ if(typeof S.seasonStats[k]!=='number') S.seasonStats[k]=0; });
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
  if(oldTierSchema){
    /* 旧世界 3 级 / 8 队 → 新世界 5 级 / 20 队：
       级别 1/2/3（中超/中甲/中乙）原样落到英超/英冠/英甲；
       原来的 8 队档位（1 / 2 / 3 / 2）映射到新联赛的对应区间。 */
    const oldTier=clamp(Math.round(Number(S.clubTier)||3),1,3);
    const oldIdx=clamp(Math.round(Number(S.clubIdx)||0),0,7);
    const band=oldIdx<=0?'title':oldIdx<=2?'upper':oldIdx<=5?'safe':'releg';
    const range={title:[0,3],upper:[4,8],safe:[9,15],releg:[16,19]}[band];
    S.clubTier=oldTier;
    S.clubIdx=range[0]+(oldIdx%(range[1]-range[0]+1));
  }else{
    S.clubTier=clamp(Math.round(Number(S.clubTier)||3),1,5);
    S.clubIdx=clamp(Math.round(Number(S.clubIdx)||0),0,19);
  }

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

  /* 联赛对象校验：旧档没有 league，或者还是 8 队旧联赛；换队/降级后
     也可能出现 tier / playerIdx 对不上。只重建「结构不对」的联赛，
     正常存档保留积分榜与已踢轮次。 */
  const L=S.league;
  const badLeague=!L || !Array.isArray(L.teams) || L.teams.length!==20
    || !Array.isArray(L.schedule) || L.schedule.length!==38
    || +L.tier!==S.clubTier || L.playerIdx!==S.clubIdx
    || !L.teams[S.clubIdx];
  if(badLeague){
    S.league=createLeague(S.clubTier,S.clubIdx,null,calcCA(S));
    if(S.league.teams[S.clubIdx]){
      S.league.teams[S.clubIdx].name=S.clubName||clubName(S.clubTier,S.clubIdx);
      S.clubName=S.league.teams[S.clubIdx].name;
    }
  }
  return S;
}
